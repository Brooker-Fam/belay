/**
 * Sign-up (docs/design/hosted-belay.md, "Sign-up"): on a server whose operator chose BELAY_SIGNUP
 * open or invite, a new family with its first parent, made in one transaction with what every
 * family has from the start (its Off belay stage, tenancy.ts's createFamily) and its timezone. The
 * setup link makes a server's first family, its operator's; sign-up makes the others.
 *
 * Invite-only sign-up uses the operator's one-time links (the signup-link command), each good for
 * one new family for 7 days. Signing up with Google is auth/google.ts's signUpWithGoogle, only where
 * sign-up is open.
 */
import type { Config } from "../config.js";
import { newId, randomToken, sha256 } from "../crypto.js";
import type { DB, ServerDb } from "../db.js";
import type { Limiters, RateLimiter } from "../ratelimit.js";
import { updateSettings } from "../settings.js";
import { createFamily, familyCount, needsSetup, parentUsernameTaken } from "../tenancy.js";

/** How long an operator's sign-up link works. */
export const SIGNUP_LINK_TTL_MS = 7 * 24 * 3_600_000;

/** A link's token: 32 random bytes, base64url. */
const TOKEN = /^[A-Za-z0-9_-]{43}$/;

/** A one-time link that starts one new family, for the operator to send (the signup-link command). */
export function newSignupLink(server: ServerDb, now: number): string {
  const token = randomToken(32);
  server.transaction(() => {
    server.prepare("DELETE FROM signup_links WHERE expires_at <= ?").run(now);
    server.prepare("INSERT INTO signup_links (token_hash, created_at, expires_at) VALUES (?, ?, ?)").run(sha256(token), now, now + SIGNUP_LINK_TTL_MS);
  }).immediate();
  return token;
}

export function signupLinkValid(server: ServerDb, token: string, now: number): boolean {
  return TOKEN.test(token) && !!server.prepare("SELECT 1 FROM signup_links WHERE token_hash = ? AND expires_at > ?").get(sha256(token), now);
}

/**
 * Where the sign-up page is: `/` for someone not signed in, or `/signup` on a server that shows
 * the page about Belay there (BELAY_LANDING, web/landing.tsx), whose buttons lead to it.
 */
export function signupPath(config: Pick<Config, "landing">): "/" | "/signup" {
  return config.landing ? "/signup" : "/";
}

/**
 * What a visitor can do on the landing page now: sign up (`open`, or `invite` with a link), or
 * not: sign-up is `closed` (a server for one family), the operator's own family isn't set up yet
 * (`not_set_up`), or the server has as many families as its operator allows (`full`).
 */
export type SignupState = "closed" | "not_set_up" | "full" | "invite" | "open";

export function signupState(server: ServerDb, config: Pick<Config, "signup" | "maxFamilies">): SignupState {
  if (config.signup === "closed") return "closed";
  if (needsSetup(server)) return "not_set_up";
  if (isFull(server, config.maxFamilies)) return "full";
  return config.signup;
}

/** Whether the server has as many families as BELAY_MAX_FAMILIES allows, its operator's own counted. */
export function isFull(server: ServerDb, maxFamilies: number | null): boolean {
  return maxFamilies !== null && familyCount(server) >= maxFamilies;
}

/**
 * The sign-up limits (ratelimit.ts's SIGNUPS_PER_HOUR), per address and on the whole server, with
 * a password or with Google alike: null when a sign-up from `client` may go, else the seconds to
 * wait. `count` counts it, where a family is about to be made (or a password hashed for one);
 * without, it's only asked, before leaving for Google.
 */
export function signupWait(limits: Pick<Limiters, "signupsPerClient" | "signupsServer">, client: string, count: boolean): number | null {
  return waitForSlot(limits.signupsPerClient, limits.signupsServer, client, count);
}

/** Password forms, sign-up links and Google starts share this budget, including incomplete forms. */
export function signupFormWait(limits: Limiters, client: string): number | null {
  return waitForSlot(limits.signupFormsPerClient, limits.signupFormsServer, client, true);
}

function waitForSlot(perClient: RateLimiter, server: RateLimiter, client: string, count: boolean): number | null {
  const over = [perClient.check(client), server.check("server")].flatMap((v) => (v.ok ? [] : [v.retryAfterSeconds]));
  if (over.length) return Math.max(...over);
  if (count) {
    perClient.hit(client);
    server.hit("server");
  }
  return null;
}

/** Why a sign-up waits (signupWait's seconds), for the landing page. */
export function signupWaitWords(seconds: number): string {
  const minutes = Math.max(1, Math.ceil(seconds / 60));
  return `Too many families signed up from here, or on this server, in the last hour. Try again in ${minutes} minute${minutes === 1 ? "" : "s"}.`;
}

/** "3 families now", for the server's log when a family signs up or leaves: a count, never a family's data. */
export function familiesNow(server: ServerDb): string {
  const n = familyCount(server);
  return `${n} ${n === 1 ? "family" : "families"} now`;
}

/** That sign-up is full, in the server's log: at most once a day, with no family's data. */
export function logFull(deps: { server: ServerDb; limits: Pick<Limiters, "signupFullLog">; log: (message: string) => void }, maxFamilies: number | null): void {
  if (!deps.limits.signupFullLog.hit("full").ok) return;
  deps.log(`Sign-up is full: the server has ${familyCount(deps.server)} families, and BELAY_MAX_FAMILIES is ${maxFamilies ?? "unset"}. Raise it to let more families sign up.`);
}

export interface NewFamily {
  name: string;
  username: string;
  /** argon2id, made before the transaction. */
  passwordHash: string;
  timezone: string;
  /** An operator's sign-up link, used up with the sign-up; null where sign-up is open. */
  link: string | null;
}

/**
 * Makes a family and its first parent, with a username and password, in one transaction. Refused,
 * with nothing made or used up: the server is `full`, the username is `taken` (usernames are the
 * whole server's), or the sign-up `link` doesn't work any more.
 */
export function signUp(server: ServerDb, now: number, input: NewFamily, maxFamilies: number | null): { db: DB; parentId: string } | "full" | "taken" | "link" {
  return server.transaction((): { db: DB; parentId: string } | "full" | "taken" | "link" => {
    if (isFull(server, maxFamilies)) return "full";
    if (parentUsernameTaken(server, input.username)) return "taken";
    if (input.link !== null) {
      const used = server.prepare("DELETE FROM signup_links WHERE token_hash = ? AND expires_at > ?").run(sha256(input.link), now).changes === 1;
      if (!used) return "link";
    }
    const db = createFamily(server, now, "signup");
    const parentId = newId();
    db.prepare("INSERT INTO parents (family_id, id, name, username, password_hash, created_at) VALUES (@family, ?, ?, ?, ?, ?)").run(
      parentId,
      input.name,
      input.username.trim(),
      input.passwordHash,
      now,
    );
    updateSettings(db, { timezone: input.timezone });
    return { db, parentId };
  }).immediate();
}
