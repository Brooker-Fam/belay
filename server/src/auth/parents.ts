/** Parent accounts: first-run setup, sign-in, invites for a second parent, sessions. */
import { hash, verify } from "@node-rs/argon2";
import { newId, randomToken, safeEqual, sha256 } from "../crypto.js";
import type { DB, ServerDb } from "../db.js";
import { serverSetting, setServerSetting } from "../settings.js";
import { needsSetup, parentUsernameTaken } from "../tenancy.js";

/** OWASP's argon2id baseline: 19 MiB, 2 passes, 1 lane. (`algorithm: 2` is Algorithm.Argon2id, a const enum.) */
const ARGON2 = { algorithm: 2, memoryCost: 19_456, timeCost: 2, parallelism: 1 } as const;

export const PASSWORD_MIN = 15;
export const PASSWORD_MAX = 256;
export const SESSION_TTL_MS = 30 * 24 * 3_600_000;
export const INVITE_TTL_MS = 7 * 24 * 3_600_000;
export const SETUP_TTL_MS = 24 * 3_600_000;

export interface Parent {
  id: string;
  name: string;
  username: string;
  createdAt: number;
}

export interface Session {
  parent: Parent;
  csrf: string;
  idHash: string;
  /** The session's name on its parent's Settings page, for its Sign out (never the cookie or its hash). */
  id: string;
}

/** One of a parent's signed-in browsers, as Settings lists it. */
export interface SignedInBrowser {
  id: string;
  /** "Chrome on Android" (auth/browsers.ts), or null for a sign-in from before Belay noted it. */
  browser: string | null;
  createdAt: number;
  expiresAt: number;
}

/** Why a new password won't do, or null. Long is what matters (NIST SP 800-63B): no composition rules. */
export function passwordProblem(password: string, repeat: string): string | null {
  if (password !== repeat) return "The two passwords don't match.";
  if (Array.from(password).length < PASSWORD_MIN) return `Use at least ${PASSWORD_MIN} characters. A few words together works well.`;
  if (password.length > PASSWORD_MAX) return `Use at most ${PASSWORD_MAX} characters.`;
  return null;
}

export function usernameProblem(username: string): string | null {
  if (!/^[A-Za-z0-9._@-]{1,64}$/.test(username)) return "Use 1 to 64 letters, digits, or . _ @ -";
  return null;
}

/**
 * How many passwords the server hashes or checks at once. Each takes 19 MiB for a moment, so on a
 * small machine (Fly's free one has 512 MB) a flood of sign-ins or sign-ups waits its turn here
 * instead of running it out of memory (hosted-belay.md, "Limits").
 */
export const ARGON2_AT_ONCE = 4;
let running = 0;
const queue: (() => void)[] = [];

async function oneAtATime<T>(work: () => Promise<T>): Promise<T> {
  // A finished one hands its place straight to the next in line.
  if (running >= ARGON2_AT_ONCE) await new Promise<void>((go) => queue.push(go));
  else running++;
  try {
    return await work();
  } finally {
    const next = queue.shift();
    if (next) next();
    else running--;
  }
}

export function hashPassword(password: string): Promise<string> {
  return oneAtATime(() => hash(password, ARGON2));
}

/** Checks a password against its argon2id hash (false for a hash that can't be read). */
export function passwordMatches(passwordHash: string, password: string): Promise<boolean> {
  return oneAtATime(() => verify(passwordHash, password).catch(() => false));
}

let dummyHash: Promise<string> | undefined;

/**
 * Checks a password, in the family the username is in (tenancy.ts's familyOf.parentUsername; null
 * when no family has it). For an unknown username it still does the work, so timing says nothing.
 */
export async function checkPassword(db: DB | null, username: string, password: string): Promise<Parent | null> {
  const row = db
    ?.prepare<[string], { id: string; name: string; username: string; password_hash: string; created_at: number }>(
      "SELECT id, name, username, password_hash, created_at FROM parents WHERE parents.family_id = @family AND username = ?",
    )
    .get(username.trim());
  if (!row) {
    dummyHash ??= hashPassword(randomToken(16));
    await passwordMatches(await dummyHash, password);
    return null;
  }
  const ok = await passwordMatches(row.password_hash, password);
  return ok ? { id: row.id, name: row.name, username: row.username, createdAt: row.created_at } : null;
}

export function parentCount(db: DB): number {
  return (db.prepare("SELECT COUNT(*) AS n FROM parents WHERE parents.family_id = @family").get() as { n: number }).n;
}

export function listParents(db: DB): Parent[] {
  return db
    .prepare<[], { id: string; name: string; username: string; created_at: number }>(
      "SELECT id, name, username, created_at FROM parents WHERE parents.family_id = @family ORDER BY created_at",
    )
    .all()
    .map((r) => ({ id: r.id, name: r.name, username: r.username, createdAt: r.created_at }));
}

export function getParent(db: DB, id: string): Parent | null {
  const r = db
    .prepare<[string], { id: string; name: string; username: string; created_at: number }>("SELECT id, name, username, created_at FROM parents WHERE parents.family_id = @family AND id = ?")
    .get(id);
  return r ? { id: r.id, name: r.name, username: r.username, createdAt: r.created_at } : null;
}

/** Whether a parent already has this username: usernames are the whole server's, since the sign-in page doesn't know the family first. */
export function usernameTaken(server: ServerDb, username: string): boolean {
  return parentUsernameTaken(server, username);
}

export async function createParent(db: DB, now: number, input: { name: string; username: string; password: string }): Promise<Parent> {
  const passwordHash = await hashPassword(input.password);
  const parent = { id: newId(), name: input.name.trim(), username: input.username.trim(), createdAt: now };
  db.prepare("INSERT INTO parents (family_id, id, name, username, password_hash, created_at) VALUES (@family, ?, ?, ?, ?, ?)").run(
    parent.id,
    parent.name,
    parent.username,
    passwordHash,
    now,
  );
  return parent;
}

/** Sets a parent's password (Settings, or the reset-password command): a parent made with Google has one from then on. */
export async function setPassword(db: DB, parentId: string, password: string): Promise<void> {
  db.prepare("UPDATE parents SET password_hash = ?, has_password = 1 WHERE parents.family_id = @family AND id = ?").run(await hashPassword(password), parentId);
}

/**
 * Whether a parent has a password of their own. One made with Google (auth/google.ts) has none
 * until they choose one: their hash is of random bytes nobody kept, so no password signs them in.
 */
export function hasPassword(db: DB, parentId: string): boolean {
  return db.prepare<[string], { has_password: number }>("SELECT has_password FROM parents WHERE parents.family_id = @family AND id = ?").get(parentId)?.has_password === 1;
}

/**
 * The password hash for a parent made with Google: argon2id, like every other, of 32 random bytes
 * that are never kept. No password matches it, and checking one against it takes as long as for
 * any parent, so the sign-in page's timing doesn't say which parents have no password.
 */
export function unusablePasswordHash(): Promise<string> {
  return hashPassword(randomToken(32));
}

/** Removes a parent, their sessions and their AI connections. Refuses to remove the last one. */
export function removeParent(db: DB, parentId: string): boolean {
  return db.transaction(() => {
    if (parentCount(db) <= 1) return false;
    return db.prepare("DELETE FROM parents WHERE parents.family_id = @family AND id = ?").run(parentId).changes === 1;
  }).immediate();
}

// ── First-run setup ─────────────────────────────────────────────────────

/**
 * Until the server's own family has a parent (tenancy.ts's needsSetup), the first one is created
 * with a one-time link printed in the server's log (or by `belay-server setup-link`). There is no
 * default password, and someone who finds a new server on the internet can't claim it.
 */
export function newSetupToken(server: ServerDb, now: number): string {
  const token = randomToken(32);
  setServerSetting(server, "setup_token", { hash: sha256(token), expires_at: now + SETUP_TTL_MS });
  return token;
}

/** The setup link works until the server's own family, its operator's, has a parent (hosted-belay.md: it makes that family). */
export function setupTokenValid(server: ServerDb, token: string, now: number): boolean {
  return !!token && setupTokenHashValid(server, sha256(token), now);
}

/** The same, by the token's hash: what a setup with Google keeps while the browser is at Google (auth/google.ts). */
export function setupTokenHashValid(server: ServerDb, tokenHash: string, now: number): boolean {
  if (!needsSetup(server) || !tokenHash) return false;
  const saved = serverSetting(server, "setup_token") as { hash?: unknown; expires_at?: unknown } | undefined;
  if (typeof saved?.hash !== "string" || typeof saved.expires_at !== "number") return false;
  return saved.expires_at > now && safeEqual(saved.hash, tokenHash);
}

export function clearSetupToken(server: ServerDb): void {
  server.prepare("DELETE FROM settings WHERE key = 'setup_token'").run();
}

// ── Invites ─────────────────────────────────────────────────────────────

export function createInvite(db: DB, now: number, createdBy: string): string {
  const token = randomToken(32);
  db.prepare("INSERT INTO invites (family_id, token_hash, created_by, created_at, expires_at) VALUES (@family, ?, ?, ?, ?)").run(sha256(token), createdBy, now, now + INVITE_TTL_MS);
  return token;
}

export function inviteValid(db: DB, token: string, now: number): boolean {
  return !!db.prepare("SELECT 1 FROM invites WHERE invites.family_id = @family AND token_hash = ? AND used_at IS NULL AND expires_at > ?").get(sha256(token), now);
}

export function useInvite(db: DB, token: string, now: number): boolean {
  return useInviteHash(db, sha256(token), now);
}

/** Uses an invite up by its token's hash: what joining with Google keeps while the browser is at Google (auth/google.ts). */
export function useInviteHash(db: DB, tokenHash: string, now: number): boolean {
  return db.prepare("UPDATE invites SET used_at = ? WHERE invites.family_id = @family AND token_hash = ? AND used_at IS NULL AND expires_at > ?").run(now, tokenHash, now).changes === 1;
}

// ── Sessions ────────────────────────────────────────────────────────────

/**
 * A new session: the cookie value goes to the browser; only its hash is kept, with the kind of
 * browser it was signed in on ("Chrome on Android", auth/browsers.ts), for Settings' list. A
 * sign-in route tells the parents of it (auth/signins.ts).
 */
export function createSession(db: DB, now: number, parentId: string, browser: string | null = null): { cookie: string; csrf: string; id: string } {
  const cookie = randomToken(32);
  const csrf = randomToken(32);
  const id = newId();
  db.prepare("INSERT INTO sessions (family_id, id_hash, id, parent_id, csrf, browser, created_at, expires_at) VALUES (@family, ?, ?, ?, ?, ?, ?, ?)").run(
    sha256(cookie),
    id,
    parentId,
    csrf,
    browser,
    now,
    now + SESSION_TTL_MS,
  );
  db.prepare("DELETE FROM sessions WHERE sessions.family_id = @family AND expires_at <= ?").run(now);
  return { cookie, csrf, id };
}

export function loadSession(db: DB, cookie: string | undefined, now: number): Session | null {
  if (!cookie || cookie.length > 100) return null;
  const idHash = sha256(cookie);
  const row = db
    .prepare<[string, number], { csrf: string; session_id: string; id: string; name: string; username: string; created_at: number }>(
      `SELECT s.csrf, s.id AS session_id, p.id, p.name, p.username, p.created_at FROM sessions s JOIN parents p ON p.family_id = s.family_id AND p.id = s.parent_id
       WHERE s.family_id = @family AND s.id_hash = ? AND s.expires_at > ?`,
    )
    .get(idHash, now);
  if (!row) return null;
  return { parent: { id: row.id, name: row.name, username: row.username, createdAt: row.created_at }, csrf: row.csrf, idHash, id: row.session_id };
}

export function endSession(db: DB, idHash: string): void {
  db.prepare("DELETE FROM sessions WHERE sessions.family_id = @family AND id_hash = ?").run(idHash);
}

/** A parent's signed-in browsers, newest first: their sessions that haven't expired. */
export function listSessions(db: DB, parentId: string, now: number): SignedInBrowser[] {
  return db
    .prepare<[string, number], { id: string; browser: string | null; created_at: number; expires_at: number }>(
      "SELECT id, browser, created_at, expires_at FROM sessions WHERE sessions.family_id = @family AND parent_id = ? AND expires_at > ? ORDER BY created_at DESC, rowid DESC",
    )
    .all(parentId, now)
    .map((r) => ({ id: r.id, browser: r.browser, createdAt: r.created_at, expiresAt: r.expires_at }));
}

/** Signs one of a parent's browsers out, by its id: only that parent's own. The browser it was, or null. */
export function endSessionById(db: DB, parentId: string, id: string): SignedInBrowser | null {
  const row = db
    .prepare<[string, string], { id: string; browser: string | null; created_at: number; expires_at: number }>(
      "SELECT id, browser, created_at, expires_at FROM sessions WHERE sessions.family_id = @family AND id = ? AND parent_id = ?",
    )
    .get(id, parentId);
  if (!row) return null;
  db.prepare("DELETE FROM sessions WHERE sessions.family_id = @family AND id = ? AND parent_id = ?").run(id, parentId);
  return { id: row.id, browser: row.browser, createdAt: row.created_at, expiresAt: row.expires_at };
}

/** Signs a parent out on every browser, except `keep` when given. */
export function endAllSessions(db: DB, parentId: string, keep?: string): number {
  return db.prepare("DELETE FROM sessions WHERE sessions.family_id = @family AND parent_id = ? AND id_hash != ?").run(parentId, keep ?? "").changes;
}
