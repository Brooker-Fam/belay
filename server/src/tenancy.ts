/**
 * Families (docs/design/hosted-belay.md): one server, many families, each walled off. This file
 * makes, lists, disables and deletes them, and is the one place that reads a family's tables
 * without a family: to find which family a request's secret belongs to (a session cookie, a phone's
 * token, an AI app's token, a code, an invite or link, a username). Each lookup is one indexed
 * lookup by the secret (or its hash), and gives back only the family's id: everything the request
 * then reads or changes goes through that family's handle (db.ts's familyDb), never through here.
 */
import { newId, sha256 } from "./crypto.js";
import { type DB, type ServerDb, familyDb } from "./db.js";
import { NO_RULES } from "./family/screentime/rules.js";
import { getSettings } from "./settings.js";

/** How a family began: migrated from a server from before families, the setup link, or sign-up. */
export type FamilyHow = "before_families" | "setup" | "signup";

export interface Family {
  id: string;
  createdAt: number;
  how: FamilyHow;
  /** The server's operator's own family: it sees "This server" and gets the server's notices. */
  operator: boolean;
  /** When the operator turned it off: no one signs in, and its phones wait (503). */
  disabledAt: number | null;
}

interface FamilyRow {
  id: string;
  created_at: number;
  how: FamilyHow;
  operator: number;
  disabled_at: number | null;
}

const toFamily = (r: FamilyRow): Family => ({ id: r.id, createdAt: r.created_at, how: r.how, operator: r.operator === 1, disabledAt: r.disabled_at });

export function getFamily(server: ServerDb, id: string): Family | null {
  const row = server.prepare<[string], FamilyRow>("SELECT * FROM families WHERE id = ?").get(id);
  return row ? toFamily(row) : null;
}

/** Every family, oldest first. */
export function listFamilies(server: ServerDb): Family[] {
  return server.prepare<[], FamilyRow>("SELECT * FROM families ORDER BY created_at, rowid").all().map(toFamily);
}

export function familyCount(server: ServerDb): number {
  return (server.prepare("SELECT COUNT(*) AS n FROM families").get() as { n: number }).n;
}

/** The operator's own family, if the server has one. */
export function operatorFamily(server: ServerDb): Family | null {
  const row = server.prepare<[], FamilyRow>("SELECT * FROM families WHERE operator = 1").get();
  return row ? toFamily(row) : null;
}

/** The server's family when it has exactly one (a self-hosted server), else null. */
export function onlyFamily(server: ServerDb): Family | null {
  const rows = server.prepare<[], FamilyRow>("SELECT * FROM families ORDER BY created_at LIMIT 2").all();
  return rows.length === 1 && rows[0] ? toFamily(rows[0]) : null;
}

/**
 * The family that hears about the server itself (its health, its backups, a restore): its
 * operator's own. A server from before families has one, as does one set up with its setup link; a
 * family that signed up never is it.
 */
export function serverFamilyDb(server: ServerDb): DB | null {
  const family = operatorFamily(server);
  return family ? familyDb(server, family.id) : null;
}

/**
 * The timezone the server's own schedule keeps (the daily backup's hour, the server's words about
 * itself): its operator's family's, else UTC.
 */
export function serverTimezone(server: ServerDb): string {
  const family = serverFamilyDb(server);
  return family ? getSettings(family).timezone : "UTC";
}

/** The Off belay stage's rules: it blocks nothing (Phase 11, family/offbelay). */
const OFF_BELAY_RULES = JSON.stringify(NO_RULES);

/**
 * Makes a family, with what every family has from the start: its Off belay stage, last of its
 * stages. Call it inside the transaction that makes its first parent. Its handle, to go on with.
 */
export function createFamily(server: ServerDb, now: number, how: FamilyHow, opts: { operator?: boolean } = {}): DB {
  const id = newId();
  server.prepare("INSERT INTO families (id, created_at, how, operator) VALUES (?, ?, ?, ?)").run(id, now, how, opts.operator ? 1 : 0);
  const db = familyDb(server, id);
  db.prepare(
    `INSERT INTO stages (family_id, id, number, name, how, rules, created_at, updated_at, updated_by, off_belay)
     VALUES (@family, 'off-belay', 1, 'Off belay', NULL, ?, ?, ?, NULL, 1)`,
  ).run(OFF_BELAY_RULES, now, now);
  return db;
}

/** The operator turns a family off (or on again): no one signs in, and its phones wait. */
export function setFamilyDisabled(server: ServerDb, id: string, disabled: boolean, now: number): boolean {
  return server.prepare("UPDATE families SET disabled_at = ? WHERE id = ?").run(disabled ? now : null, id).changes === 1;
}

/**
 * Deletes a family and every row it owns: each family table's `family_id` cascades from the
 * family's row (migration 020). Its phones' tokens stop working with it. Files kept per family
 * (versions of Belay) are the caller's to remove.
 */
export function deleteFamily(server: ServerDb, id: string): boolean {
  return server.transaction(() => server.prepare("DELETE FROM families WHERE id = ?").run(id).changes === 1).immediate();
}

/** What a disabled family's parents, caregivers and AI apps are told. */
export const FAMILY_OFF = "This family's Belay is turned off by the server's operator. Ask them why, or to turn it back on.";

// ── Which family a request's secret belongs to ────────────────────────────

/** A family found from a secret, and whether the operator turned it off. */
export interface FamilyRef {
  id: string;
  disabled: boolean;
}

type RefRow = { family_id: string; disabled_at: number | null };
const ref = (row: RefRow | undefined): FamilyRef | null => (row ? { id: row.family_id, disabled: row.disabled_at !== null } : null);

/** The family of the row with this value in `column` of `table`: one indexed lookup. */
function lookup(server: ServerDb, table: string, column: string, value: string, extra = ""): FamilyRef | null {
  return ref(
    server
      .prepare<[string], RefRow>(`SELECT x.family_id, f.disabled_at FROM ${table} x JOIN families f ON f.id = x.family_id WHERE x.${column} = ? ${extra} LIMIT 1`)
      .get(value),
  );
}

/** A secret too long to be one of Belay's isn't looked up at all. */
const usable = (secret: string | null | undefined): secret is string => typeof secret === "string" && secret.length > 0 && secret.length <= 200;

export const familyOf = {
  /** A parent's session cookie. */
  session: (server: ServerDb, cookie: string | null | undefined) => (usable(cookie) ? lookup(server, "sessions", "id_hash", sha256(cookie)) : null),
  /** A phone's device token (a disconnected phone's is gone). */
  phone: (server: ServerDb, token: string | null | undefined) => (usable(token) ? lookup(server, "devices", "token_hash", sha256(token)) : null),
  companionToken: (server: ServerDb, token: string | null | undefined) => (usable(token) ? lookup(server, "companions", "token_hash", sha256(token)) : null),
  companionCode: (server: ServerDb, code: string) => lookup(server, "companion_codes", "code_hash", sha256(code)),
  /** An AI app's access, refresh or personal access token. */
  accessToken: (server: ServerDb, token: string | null | undefined) => (usable(token) ? lookup(server, "access_tokens", "token_hash", sha256(token)) : null),
  /** An OAuth authorization code. */
  oauthCode: (server: ServerDb, code: string | null | undefined) => (usable(code) ? lookup(server, "oauth_codes", "code_hash", sha256(code)) : null),
  /** An invite for another parent. */
  invite: (server: ServerDb, token: string | null | undefined) => (usable(token) ? lookup(server, "invites", "token_hash", sha256(token)) : null),
  /** An invite, by its token's hash: what joining with Google keeps while the browser is at Google (auth/google.ts). */
  inviteHash: (server: ServerDb, tokenHash: string) => (/^[0-9a-f]{64}$/.test(tokenHash) ? lookup(server, "invites", "token_hash", tokenHash) : null),
  /** A Google account, by `sub`: one account is one parent's on the whole server (auth/google.ts). */
  googleAccount: (server: ServerDb, sub: string) => (usable(sub) ? lookup(server, "google_accounts", "sub", sub) : null),
  /** An enrollment code, normalized (crypto.ts). */
  enrollmentCode: (server: ServerDb, code: string | null | undefined) => (usable(code) ? lookup(server, "enrollment_codes", "code_hash", sha256(code)) : null),
  /** A parent's username, for the sign-in page (usernames are unique on the whole server). */
  parentUsername: (server: ServerDb, username: string) => (usable(username.trim()) ? lookup(server, "parents", "username", username.trim()) : null),
  /** A caregiver's session cookie. */
  caregiverSession: (server: ServerDb, cookie: string | null | undefined) => (usable(cookie) ? lookup(server, "caregiver_sessions", "id_hash", sha256(cookie)) : null),
  /** A caregiver's one-time link. */
  caregiverLink: (server: ServerDb, token: string | null | undefined) => (usable(token) ? lookup(server, "caregiver_links", "token_hash", sha256(token)) : null),
  /** A caregiver's username, for their sign-in page. */
  caregiverUsername: (server: ServerDb, username: string) => (usable(username.trim()) ? lookup(server, "caregivers", "username", username.trim()) : null),
  /**
   * A connected phone, by its id: for the server's own work on a phone it already knows (waking its
   * long-poll after a change), never for a request that names a phone.
   */
  phoneId: (server: ServerDb, deviceId: string) => lookup(server, "devices", "id", deviceId, "AND x.revoked_at IS NULL"),
};

/** Whether a parent already has this username, in any family: usernames are the whole server's. */
export function parentUsernameTaken(server: ServerDb, username: string): boolean {
  return !!server.prepare("SELECT 1 FROM parents WHERE username = ?").get(username.trim());
}

/** Whether another caregiver already has this username, in any family: a caregiver's username is the whole server's too. */
export function caregiverUsernameTaken(server: ServerDb, username: string, exceptId = ""): boolean {
  return !!server.prepare("SELECT 1 FROM caregivers WHERE username = ? COLLATE NOCASE AND id != ?").get(username.trim(), exceptId);
}

/** How many parents the server has, in every family. */
export function serverParentCount(server: ServerDb): number {
  return (server.prepare("SELECT COUNT(*) AS n FROM parents").get() as { n: number }).n;
}

/**
 * Whether the setup link is for now: until the operator's own family has a parent. On a server for
 * one family that's until anyone has signed in (a server from before families has its family, and
 * a new one none yet); on a hosted server, sign-up waits for it too, since the server's own notices
 * (its backups, its health) go to its operator's family.
 */
export function needsSetup(server: ServerDb): boolean {
  const family = operatorFamily(server);
  return !family || !server.prepare("SELECT 1 FROM parents WHERE family_id = ? LIMIT 1").get(family.id);
}

/** What the operator's families command shows of a family: how many of each, never a name or anything a family wrote. */
export interface FamilyCounts {
  parents: number;
  /** Connected: a disconnected phone's rows stay until a parent deletes it. */
  phones: number;
  /** Whose access hasn't ended. */
  caregivers: number;
  aiConnections: number;
  /** Rows in every table: the family's size in the database. */
  rows: number;
}

export function familyCounts(server: ServerDb, id: string): FamilyCounts {
  const count = (sql: string): number => server.prepare<[string], { n: number }>(sql).get(id)?.n ?? 0;
  const tables = server
    .prepare<[], { name: string }>(
      "SELECT m.name FROM sqlite_master m WHERE m.type = 'table' AND EXISTS (SELECT 1 FROM pragma_table_info(m.name) c WHERE c.name = 'family_id') ORDER BY m.name",
    )
    .all();
  return {
    parents: count("SELECT COUNT(*) AS n FROM parents WHERE family_id = ?"),
    phones: count("SELECT COUNT(*) AS n FROM devices WHERE family_id = ? AND revoked_at IS NULL"),
    caregivers: count("SELECT COUNT(*) AS n FROM caregivers WHERE family_id = ? AND ended_at IS NULL"),
    aiConnections: count("SELECT COUNT(*) AS n FROM oauth_grants WHERE family_id = ? AND revoked_at IS NULL"),
    rows: tables.reduce((sum, t) => sum + count(`SELECT COUNT(*) AS n FROM "${t.name}" WHERE family_id = ?`), 0),
  };
}

/** How many parents, in every family, sign in only with Google (no password of their own): for the operator's warning when Google is off. */
export function googleOnlyParentCount(server: ServerDb): number {
  return (server.prepare("SELECT COUNT(*) AS n FROM parents p JOIN google_accounts g ON g.family_id = p.family_id AND g.parent_id = p.id WHERE p.has_password = 0").get() as { n: number }).n;
}

/** A family's handle, for the server's own work on every family (the hourly clean-up, the daily summary). */
export function eachFamily(server: ServerDb): { family: Family; db: DB }[] {
  return listFamilies(server).map((family) => ({ family, db: familyDb(server, family.id) }));
}
