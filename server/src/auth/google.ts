/**
 * Sign in with Google, for parents (docs/server.md, "Sign in with Google"): OpenID Connect's
 * authorization code flow, with the family's own OAuth client (config.ts's `google`). The parent's
 * browser loads Google's sign-in pages and nothing else of Google's; the server makes one request,
 * to Google's token endpoint.
 *
 * - A browser leaves for Google with a new state, nonce and PKCE verifier (S256), each 32 random
 *   bytes. The server keeps only the state's and the nonce's hashes, with what the sign-in is for;
 *   the state and the verifier go in that browser's own cookie (HttpOnly, SameSite=Lax, and Secure
 *   with the __Host- prefix on https). So it finishes only in the browser that started it, only
 *   once, and within 10 minutes.
 * - Google sends the browser back to `${BELAY_PUBLIC_URL}/auth/google/callback` with a code. The
 *   server exchanges it at Google's token endpoint with the client secret and the verifier, and
 *   checks the ID token that comes back: `iss` is Google, `aud` is this client, `exp` is still
 *   ahead, `nonce` is this sign-in's, and `email_verified` is true. That ID token comes straight
 *   from Google's token endpoint over TLS, so OpenID Connect Core 1.0, section 3.1.3.7, item 6
 *   lets the server trust TLS for who sent it instead of checking its signature: no Google keys
 *   (JWKS) to fetch. Belay never reads an ID token from anywhere else.
 * - A Google account is a parent's by `sub`, Google's id for it, never by its email: an address can
 *   change, and could one day be someone else's. One account is one parent's on the whole server:
 *   its `sub` finds the parent's family (tenancy.ts), as a username does.
 * - A sign-in under way (google_flows) is the server's, like a registered AI client: it's made
 *   before anyone knows which family it's for. A linked account (google_accounts) is its parent's
 *   family's, and goes with it.
 * - Google never makes an account by itself: only the setup link, an invite, or a signed-in
 *   parent's Connect Google links one, and only a linked one signs in. Every link and unlink is in
 *   the activity log (here, so none can be made without it); every sign-in goes through
 *   auth/signins.ts, like a password's.
 * - An account a phone's Play Store uses (`onAPhone`) neither signs in nor gets linked: it's on the
 *   kid's phone, where whoever holds the phone can sign in to Google with it.
 * - Nothing here logs or shows a code, a token, the client secret, or an account's email or id.
 *
 * The token request carries the code, the verifier, the redirect URI and the client's own id and
 * secret: nothing of the family's.
 */
import { z } from "zod";
import { audit } from "../audit.js";
import type { GoogleConfig } from "../config.js";
import { newId, pkceChallenge, randomToken, safeEqual, sha256 } from "../crypto.js";
import { type DB, type ServerDb, familyDb } from "../db.js";
import type { Deps } from "../deps.js";
import { updateSettings } from "../settings.js";
import { createFamily, familyOf, operatorFamily } from "../tenancy.js";
import { isValidTimeZone } from "../time.js";
import { type Parent, clearSetupToken, getParent, hasPassword, setupTokenHashValid, unusablePasswordHash, useInviteHash, usernameTaken } from "./parents.js";
import { isFull } from "./signup.js";

export const GOOGLE_AUTHORIZE = "https://accounts.google.com/o/oauth2/v2/auth";
export const GOOGLE_TOKEN = "https://oauth2.googleapis.com/token";
/** Google's sign-in pages: a page with a Google button sends its form to Belay, which sends the browser on there. */
export const GOOGLE_ORIGIN = "https://accounts.google.com";
/**
 * The Content Security Policy's form-action for a page with a Google button. Browsers check a
 * form's redirects against it too, so the redirect to Google's sign-in page has to be allowed;
 * nothing else is added.
 */
export const GOOGLE_FORM_ACTION = `'self' ${GOOGLE_ORIGIN}`;
/** What Google's ID tokens name as their issuer (Google's OpenID Connect documentation). */
const ISSUERS: ReadonlySet<string> = new Set(["https://accounts.google.com", "accounts.google.com"]);
export const GOOGLE_SCOPE = "openid email profile";
export const CALLBACK_PATH = "/auth/google/callback";
/** How long a browser has at Google before its sign-in stops working. */
export const FLOW_TTL_MS = 10 * 60_000;
/** Sign-ins with Google under way at once, from everyone: each is a row for 10 minutes at most. */
export const MAX_FLOWS = 1_000;
const TOKEN_TIMEOUT_MS = 10_000;
/** Google's token response is a few kilobytes. */
const MAX_TOKEN_RESPONSE = 64 * 1024;

/** Exactly what's registered with Google as the client's redirect URI. */
export function googleRedirectUri(publicUrl: string): string {
  return `${publicUrl}${CALLBACK_PATH}`;
}

// ── A sign-in under way ─────────────────────────────────────────────────

const HASH = z.string().regex(/^[0-9a-f]{64}$/);
const NAME = z.string().min(1).max(60);

/**
 * What a sign-in with Google is for, and what it carries from the page that started it to the
 * callback: the sign-in page (where to go next), the sign-in screen an AI app opens (its whole
 * request, to come back to its consent screen), the setup link and an invite (by their hashes,
 * with the name and timezone the parent typed), open sign-up (the name and timezone), or Connect
 * Google (whose account).
 */
const FLOW = z.discriminatedUnion("purpose", [
  z.object({ purpose: z.literal("sign_in"), next: z.string().max(2048) }),
  z.object({ purpose: z.literal("ai_app"), params: z.record(z.string().max(64), z.string().max(2000)) }),
  z.object({ purpose: z.literal("setup"), tokenHash: HASH, name: NAME, timezone: z.string().max(64).refine(isValidTimeZone) }),
  z.object({ purpose: z.literal("invite"), tokenHash: HASH, name: NAME }),
  z.object({ purpose: z.literal("signup"), name: NAME, timezone: z.string().max(64).refine(isValidTimeZone) }),
  z.object({ purpose: z.literal("connect"), parentId: z.string().min(1).max(64) }),
]);
export type FlowStart = z.infer<typeof FLOW>;

export interface Started {
  /** For the browser's cookie: the state and the PKCE verifier. */
  cookie: string;
  /** Google's sign-in page for this sign-in. */
  url: string;
}

/**
 * Starts a sign-in with Google: keeps the state's and nonce's hashes and what it's for, and gives
 * the cookie and Google's address. Null when MAX_FLOWS are under way already, on the whole server.
 */
export function startFlow(db: ServerDb, now: number, google: GoogleConfig, publicUrl: string, start: FlowStart): Started | null {
  const state = randomToken(32);
  const nonce = randomToken(32);
  // 32 random bytes are 43 characters of base64url: an RFC 7636 code_verifier.
  const verifier = randomToken(32);
  const made = db.transaction(() => {
    db.prepare("DELETE FROM google_flows WHERE expires_at <= ?").run(now);
    if ((db.prepare("SELECT COUNT(*) AS n FROM google_flows").get() as { n: number }).n >= MAX_FLOWS) return false;
    db.prepare("INSERT INTO google_flows (state_hash, nonce_hash, purpose, parent_id, detail, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?)").run(
      sha256(state),
      sha256(nonce),
      start.purpose,
      start.purpose === "connect" ? start.parentId : null,
      JSON.stringify(start),
      now,
      now + FLOW_TTL_MS,
    );
    return true;
  }).immediate();
  if (!made) return null;
  const url = new URL(GOOGLE_AUTHORIZE);
  url.search = new URLSearchParams({
    client_id: google.clientId,
    redirect_uri: googleRedirectUri(publicUrl),
    response_type: "code",
    scope: GOOGLE_SCOPE,
    state,
    nonce,
    code_challenge: pkceChallenge(verifier),
    code_challenge_method: "S256",
    prompt: "select_account",
  }).toString();
  return { cookie: `${state}.${verifier}`, url: url.toString() };
}

/** The state and the verifier from the browser's cookie, or null for anything else. */
export function readFlowCookie(value: string | undefined): { state: string; verifier: string } | null {
  const match = /^([A-Za-z0-9_-]{43})\.([A-Za-z0-9_-]{43})$/.exec(value ?? "");
  return match?.[1] && match[2] ? { state: match[1], verifier: match[2] } : null;
}

/**
 * The sign-in this state started, used up: a second try with the same state finds nothing. Null
 * when there's none, it's past its 10 minutes, or what it carries doesn't read back.
 */
export function takeFlow(db: ServerDb, now: number, state: string): { flow: FlowStart; nonceHash: string } | null {
  const row = db
    .prepare<[string], { nonce_hash: string; purpose: string; parent_id: string | null; detail: string; expires_at: number }>(
      "DELETE FROM google_flows WHERE state_hash = ? RETURNING nonce_hash, purpose, parent_id, detail, expires_at",
    )
    .get(sha256(state));
  if (!row || row.expires_at <= now) return null;
  let detail: unknown;
  try {
    detail = JSON.parse(row.detail);
  } catch {
    return null;
  }
  const parsed = FLOW.safeParse(detail);
  if (!parsed.success || parsed.data.purpose !== row.purpose) return null;
  if (parsed.data.purpose === "connect" && parsed.data.parentId !== row.parent_id) return null;
  return { flow: parsed.data, nonceHash: row.nonce_hash };
}

// ── Google's answer ─────────────────────────────────────────────────────

const TOKEN_RESPONSE = z.object({ id_token: z.string().min(1).max(16_384) });
const TOKEN_ERROR = z.object({ error: z.string().regex(/^[\w.-]{1,64}$/) });

/** Reads a JSON body of at most MAX_TOKEN_RESPONSE bytes; null for a larger one, or one that isn't JSON. */
async function readJson(response: Response): Promise<unknown> {
  if (Number(response.headers.get("content-length") ?? 0) > MAX_TOKEN_RESPONSE || !response.body) {
    void response.body?.cancel().catch(() => undefined);
    return null;
  }
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const chunk = (await reader.read()) as { done: boolean; value: Uint8Array | undefined };
      if (chunk.done || !chunk.value) break;
      size += chunk.value.byteLength;
      if (size > MAX_TOKEN_RESPONSE) return null;
      chunks.push(chunk.value);
    }
    // Never the parse error's own words: they quote the body, and it has tokens in it.
    return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(Buffer.concat(chunks))) as unknown;
  } catch {
    return null;
  } finally {
    void reader.cancel().catch(() => undefined);
  }
}

export type Exchanged = { ok: true; idToken: string } | { ok: false; why: string };

/**
 * Trades the code for Google's ID token at the token endpoint: the server's one request to Google.
 * `why` is for the server's log: the endpoint's status and error code, never its body.
 */
export async function exchangeCode(deps: Deps, google: GoogleConfig, code: string, verifier: string): Promise<Exchanged> {
  let response: Response;
  try {
    response = await deps.fetch(GOOGLE_TOKEN, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded", accept: "application/json" },
      body: new URLSearchParams({
        grant_type: "authorization_code",
        code,
        redirect_uri: googleRedirectUri(deps.config.publicUrl),
        client_id: google.clientId,
        client_secret: google.clientSecret,
        code_verifier: verifier,
      }).toString(),
      redirect: "error",
      credentials: "omit",
      cache: "no-store",
      signal: AbortSignal.timeout(TOKEN_TIMEOUT_MS),
    });
  } catch (error) {
    return { ok: false, why: `Google's token endpoint couldn't be reached (${error instanceof Error ? error.name : "error"})` };
  }
  const body = await readJson(response);
  if (!response.ok) {
    const failed = TOKEN_ERROR.safeParse(body);
    return { ok: false, why: `Google's token endpoint answered ${response.status}${failed.success ? ` (${failed.data.error})` : ""}` };
  }
  const answer = TOKEN_RESPONSE.safeParse(body);
  return answer.success ? { ok: true, idToken: answer.data.id_token } : { ok: false, why: "Google's token endpoint answered without an ID token" };
}

/** The ID token's claims Belay reads; the rest (the profile's name and picture among them) are ignored and never kept. */
const CLAIMS = z.object({
  iss: z.string().max(256),
  aud: z.union([z.string().max(512), z.array(z.string().max(512)).min(1).max(16)]),
  azp: z.string().max(512).optional(),
  // OpenID Connect Core 1.0, 2: at most 255 ASCII characters.
  sub: z.string().regex(/^[\x21-\x7e]{1,255}$/),
  exp: z.number(),
  nonce: z.string().max(512).optional(),
  email: z.string().max(320).optional(),
  email_verified: z.boolean().optional(),
});

/** An address as Settings shows it: one line, no control or invisible characters. */
const EMAIL = /^[^\s@\p{Cc}\p{Cf}]+@[^\s@\p{Cc}\p{Cf}]+$/u;

/** A Google account, as its ID token names it. */
export interface GoogleIdentity {
  sub: string;
  email: string;
}

/** Why an ID token was refused, for the log and for the page's words. */
export type TokenProblem = "malformed" | "issuer" | "audience" | "expired" | "nonce" | "email";

/**
 * Checks the ID token from Google's token endpoint (OpenID Connect Core 1.0, 3.1.3.7): `iss` is
 * Google, `aud` is this client (and `azp`, when there, too), `exp` is still ahead, `nonce` is this
 * sign-in's, and the email is verified. Not its signature: it came straight from Google over TLS
 * (item 6; the module comment says why).
 */
export function checkIdToken(idToken: string, expected: { clientId: string; nonceHash: string; now: number }): { ok: true; account: GoogleIdentity } | { ok: false; why: TokenProblem } {
  const payload = idToken.split(".");
  if (payload.length !== 3 || !payload[1] || !/^[A-Za-z0-9_-]+$/.test(payload[1])) return { ok: false, why: "malformed" };
  let decoded: unknown;
  try {
    decoded = JSON.parse(Buffer.from(payload[1], "base64url").toString("utf8"));
  } catch {
    return { ok: false, why: "malformed" };
  }
  const parsed = CLAIMS.safeParse(decoded);
  if (!parsed.success) return { ok: false, why: "malformed" };
  const claims = parsed.data;
  if (!ISSUERS.has(claims.iss)) return { ok: false, why: "issuer" };
  const audiences = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
  if (!audiences.includes(expected.clientId)) return { ok: false, why: "audience" };
  if ((audiences.length > 1 && claims.azp === undefined) || (claims.azp !== undefined && claims.azp !== expected.clientId)) return { ok: false, why: "audience" };
  if (!(claims.exp * 1000 > expected.now)) return { ok: false, why: "expired" };
  if (claims.nonce === undefined || !safeEqual(sha256(claims.nonce), expected.nonceHash)) return { ok: false, why: "nonce" };
  if (claims.email_verified !== true || claims.email === undefined || !EMAIL.test(claims.email)) return { ok: false, why: "email" };
  return { ok: true, account: { sub: claims.sub, email: claims.email } };
}

// ── Linked accounts ─────────────────────────────────────────────────────

export interface GoogleAccount {
  email: string;
  linkedAt: number;
}

/** The Google account a parent signs in with, or null. */
export function googleAccountOf(db: DB, parentId: string): GoogleAccount | null {
  const row = db.prepare<[string], { email: string; linked_at: number }>("SELECT email, linked_at FROM google_accounts WHERE family_id = @family AND parent_id = ?").get(parentId);
  return row ? { email: row.email, linkedAt: row.linked_at } : null;
}

/** The parent in this family this Google account is linked to, by its `sub`, or null (familyOf.googleAccount finds the family). */
export function parentWithGoogle(db: DB, sub: string): Parent | null {
  const row = db.prepare<[string], { parent_id: string }>("SELECT parent_id FROM google_accounts WHERE family_id = @family AND sub = ?").get(sub);
  return row ? getParent(db, row.parent_id) : null;
}

/** An email address as Google tells its accounts apart: lowercase, and a Gmail address without its dots. */
function sameAddress(email: string): string {
  const lower = email.toLowerCase();
  const at = lower.lastIndexOf("@");
  const domain = lower.slice(at + 1);
  return domain === "gmail.com" || domain === "googlemail.com" ? `${lower.slice(0, at).replaceAll(".", "")}@gmail.com` : lower;
}

const ADDRESSES = z.array(z.string());

/**
 * Whether one of this family's phones' Play Store uses this Google account: one of the accounts a
 * parent listed for Play under Hardening (policy.ts's `playAccounts`). Such an account is signed
 * in on the kid's phone, where whoever holds the phone can sign in to Google with it, so it signs
 * no one in to the family's Belay and is never connected. A parent's own account is never on the
 * kid's phone (the guide). Another family's phones are that family's to know about.
 */
export function onAPhone(db: DB, email: string): boolean {
  const mine = sameAddress(email);
  return db
    .prepare<[], { play_accounts: string }>("SELECT play_accounts FROM policies WHERE family_id = @family")
    .all()
    .some((row) => {
      let listed: unknown;
      try {
        listed = JSON.parse(row.play_accounts);
      } catch {
        return false;
      }
      const addresses = ADDRESSES.safeParse(listed);
      return addresses.success && addresses.data.some((address) => sameAddress(address) === mine);
    });
}

/** Links a Google account to a parent, in the activity log as theirs. Inside the caller's transaction. */
function link(db: DB, now: number, parentId: string, account: GoogleIdentity, browser?: string): number {
  db.prepare("INSERT INTO google_accounts (family_id, parent_id, sub, email, linked_at) VALUES (@family, ?, ?, ?, ?)").run(parentId, account.sub, account.email, now);
  return audit(db, now, { kind: "parent", parentId }, "parent.google_linked", { detail: { email: account.email, ...(browser ? { browser } : {}) } });
}

/** After a sign-in: the account's address as Google says it now, for Settings. */
export function noteEmail(db: DB, account: GoogleIdentity): void {
  db.prepare("UPDATE google_accounts SET email = ? WHERE family_id = @family AND sub = ? AND email != ?").run(account.email, account.sub, account.email);
}

/**
 * A new parent's username, from their Google address: its part before the @ (without a +tag), in
 * the letters a username takes, and -2, -3… when another parent, in any family, has it (usernames
 * are the whole server's). "parent" when nothing's left.
 */
export function usernameFor(db: ServerDb, email: string): string {
  const local = (email.split("@")[0] ?? "").split("+")[0] ?? "";
  const base =
    local
      .toLowerCase()
      .replace(/[^a-z0-9._-]/g, "")
      .slice(0, 40) || "parent";
  if (!usernameTaken(db, base)) return base;
  for (let n = 2; ; n++) if (!usernameTaken(db, `${base}-${n}`)) return `${base}-${n}`;
}

/** A parent made with Google, in this family: no password of their own (parents.ts's unusablePasswordHash). Inside the caller's transaction. */
function insertGoogleParent(server: ServerDb, db: DB, now: number, name: string, account: GoogleIdentity, passwordHash: string): Parent {
  const parent: Parent = { id: newId(), name: name.trim(), username: usernameFor(server, account.email), createdAt: now };
  db.prepare("INSERT INTO parents (family_id, id, name, username, password_hash, has_password, created_at) VALUES (@family, ?, ?, ?, ?, 0, ?)").run(
    parent.id,
    parent.name,
    parent.username,
    passwordHash,
    now,
  );
  link(db, now, parent.id, account);
  return parent;
}

/**
 * Setup with Google: the first parent, with this Google account and no password, while the setup
 * link still works (it's used up), in the server's first family, its operator's (as the setup
 * link's password form makes it, web/routes.tsx). Null when it doesn't any more. The hash is made
 * before the transaction.
 */
export async function setUpWithGoogle(
  server: ServerDb,
  now: number,
  setup: Extract<FlowStart, { purpose: "setup" }>,
  account: GoogleIdentity,
): Promise<{ db: DB; parent: Parent } | null> {
  const passwordHash = await unusablePasswordHash();
  return server.transaction((): { db: DB; parent: Parent } | null => {
    if (!setupTokenHashValid(server, setup.tokenHash, now)) return null;
    const first = operatorFamily(server);
    const db = first ? familyDb(server, first.id) : createFamily(server, now, "setup", { operator: true });
    const parent = insertGoogleParent(server, db, now, setup.name, account, passwordHash);
    clearSetupToken(server);
    return { db, parent };
  }).immediate();
}

/**
 * Open sign-up with Google (auth/signup.ts): a new family, its first parent with this Google
 * account and no password, and its timezone, in one transaction. The one place Google makes an
 * account by itself, and only where the caller checked sign-up is open. Refused, with nothing made:
 * the account is a parent's already, in any family (`linked`: one family per Google account), or
 * the server is `full`. The hash is made before the transaction.
 */
export async function signUpWithGoogle(
  server: ServerDb,
  now: number,
  signup: Extract<FlowStart, { purpose: "signup" }>,
  account: GoogleIdentity,
  maxFamilies: number | null,
): Promise<{ db: DB; parent: Parent } | "linked" | "full"> {
  const passwordHash = await unusablePasswordHash();
  return server.transaction((): { db: DB; parent: Parent } | "linked" | "full" => {
    if (familyOf.googleAccount(server, account.sub)) return "linked";
    if (isFull(server, maxFamilies)) return "full";
    const db = createFamily(server, now, "signup");
    const parent = insertGoogleParent(server, db, now, signup.name, account, passwordHash);
    updateSettings(db, { timezone: signup.timezone });
    return { db, parent };
  }).immediate();
}

/**
 * Joining with Google, with an invite to the family `db` is: a new parent with this Google account
 * and no password. A Google account that's a parent's already, in any family, is refused before the
 * invite is used, so it still works.
 */
export async function joinWithGoogle(
  server: ServerDb,
  db: DB,
  now: number,
  invite: Extract<FlowStart, { purpose: "invite" }>,
  account: GoogleIdentity,
): Promise<{ ok: true; parent: Parent } | { ok: false; why: "linked" | "invite" }> {
  const passwordHash = await unusablePasswordHash();
  return db.transaction((): { ok: true; parent: Parent } | { ok: false; why: "linked" | "invite" } => {
    if (familyOf.googleAccount(server, account.sub)) return { ok: false, why: "linked" };
    if (!useInviteHash(db, invite.tokenHash, now)) return { ok: false, why: "invite" };
    return { ok: true, parent: insertGoogleParent(server, db, now, invite.name, account, passwordHash) };
  }).immediate();
}

/**
 * Connect Google, from a signed-in parent's Settings, on `browser` (auth/browsers.ts): the activity
 * log's entry once it's linked (every parent hears of it, auth/signins.ts), or why not: the account
 * is linked to this parent already ("already") or to another, in any family ("theirs"), or this
 * parent has one ("has_one").
 */
export function connectGoogle(server: ServerDb, db: DB, now: number, parentId: string, account: GoogleIdentity, browser: string): { entryId: number } | "already" | "theirs" | "has_one" {
  return db.transaction(() => {
    const family = familyOf.googleAccount(server, account.sub);
    if (family) return family.id === db.familyId && parentWithGoogle(db, account.sub)?.id === parentId ? "already" : "theirs";
    if (googleAccountOf(db, parentId)) return "has_one";
    return { entryId: link(db, now, parentId, account, browser) };
  }).immediate();
}

/**
 * Disconnect Google, from a parent's Settings, on `browser`: the account it was and its line in the
 * activity log, or null when there was none. Refused ("no_password") for a parent with no password
 * of their own, who would have no way to sign in.
 */
export function disconnectGoogle(db: DB, now: number, parentId: string, browser: string): { account: GoogleAccount; entryId: number } | "no_password" | null {
  return db.transaction(() => {
    const account = googleAccountOf(db, parentId);
    if (!account) return null;
    if (!hasPassword(db, parentId)) return "no_password";
    db.prepare("DELETE FROM google_accounts WHERE family_id = @family AND parent_id = ?").run(parentId);
    const entryId = audit(db, now, { kind: "parent", parentId }, "parent.google_unlinked", { detail: { email: account.email, browser } });
    return { account, entryId };
  }).immediate();
}
