import { audit } from "../audit.js";
import { formatCode, newEnrollmentCode, newId, randomToken, sha256 } from "../crypto.js";
import type { DB } from "../db.js";
import { CODE_TTL_MS } from "../device/enroll.js";
import type { CompanionRequestInput, CompanionTextAlert, CompanionTextReport } from "../device/schemas.js";
import { cleanText, nameLine } from "../text.js";
import { companionTextAlerts } from "./texts.js";

export { setCompanionTexts } from "./texts.js";

export interface CompanionRequest extends CompanionRequestInput {
  created_at: number;
  reply: string | null;
  replied_at: number | null;
}

interface Pairing {
  id: string;
  name: string;
  lastSync: number;
  agreement: string;
  text_session: string | null;
  text_status: CompanionTextReport["status"] | null;
  text_checked_at: number | null;
}

export interface Companion extends Pairing {
  pending: number;
  requests: CompanionRequest[];
  text_alerts: CompanionTextAlert[];
}

interface PendingCode {
  codeHash: string;
  name: string;
  expiresAt: number;
}

export function createCompanionCode(db: DB, now: number, parentId: string, name: string) {
  const code = newEnrollmentCode();
  const codeHash = sha256(code);
  const expiresAt = now + CODE_TTL_MS;
  const label = nameLine(name, 60);
  if (!label || name.trim().length > 60) throw new Error("Use a name of 1 to 60 characters.");
  db.transaction(() => {
    db.prepare("INSERT INTO companion_codes (family_id, code_hash, name, expires_at) VALUES (@family, ?, ?, ?)").run(codeHash, label, expiresAt);
    audit(db, now, { kind: "parent", parentId }, "companion.code_created");
  }).immediate();
  return { code, display: formatCode(code), codeHash, expiresAt };
}

export function pendingCompanionCodes(db: DB, now: number): PendingCode[] {
  return db.prepare<[number], PendingCode>(
    "SELECT code_hash AS codeHash, name, expires_at AS expiresAt FROM companion_codes WHERE family_id = @family AND expires_at > ? ORDER BY expires_at DESC, rowid DESC",
  ).all(now);
}

export function cancelCompanionCode(db: DB, now: number, parentId: string, codeHash: string): boolean {
  return db.transaction(() => {
    if (!db.prepare("DELETE FROM companion_codes WHERE family_id = @family AND code_hash = ?").run(codeHash).changes) return false;
    audit(db, now, { kind: "parent", parentId }, "companion.code_cancelled");
    return true;
  }).immediate();
}

export function pairCompanion(db: DB, now: number, code: string): string | null {
  const issued = db.prepare<[string, number], { name: string }>(
    "DELETE FROM companion_codes WHERE family_id = @family AND code_hash = ? AND expires_at > ? RETURNING name",
  ).get(sha256(code), now);
  if (!issued) return null;
  const token = randomToken();
  const id = newId();
  db.prepare("INSERT INTO companions (family_id, id, name, token_hash, last_sync) VALUES (@family, ?, ?, ?, ?)").run(id, issued.name, sha256(token), now);
  audit(db, now, { kind: "server" }, "companion.paired", { detail: { companionId: id } });
  return token;
}

function requests(db: DB, id: string): CompanionRequest[] {
  return db.prepare<[string], CompanionRequest>(
    `SELECT id, kind, message, created_at, reply, replied_at FROM companion_requests
     WHERE family_id = @family AND companion_id = ? ORDER BY created_at DESC, rowid DESC`,
  ).all(id);
}

const selectPairing = "SELECT id, name, last_sync AS lastSync, agreement, text_session, text_status, text_checked_at FROM companions";

export function listCompanions(db: DB): Companion[] {
  const rows = db.prepare<[], Pairing>(
    `${selectPairing} WHERE family_id = @family ORDER BY name, id`,
  ).all();
  return rows.map((row) => {
    const history = requests(db, row.id);
    return {
      ...row,
      pending: history.filter((r) => r.replied_at === null).length,
      requests: history,
      text_alerts: row.text_session ? companionTextAlerts(db, row.id) : [],
    };
  });
}

export function pendingCompanionCount(db: DB): number {
  return db.prepare<[], { count: number }>(
    "SELECT count(*) AS count FROM companion_requests WHERE family_id = @family AND replied_at IS NULL",
  ).get()?.count ?? 0;
}

export function revokeCompanion(db: DB, now: number, parentId: string, id: string): boolean {
  return db.transaction(() => {
    if (!db.prepare("DELETE FROM companions WHERE family_id = @family AND id = ?").run(id).changes) return false;
    audit(db, now, { kind: "parent", parentId }, "companion.revoked", { detail: { companionId: id } });
    return true;
  }).immediate();
}

export function setCompanionAgreement(db: DB, now: number, parentId: string, id: string, agreement: string): boolean {
  if (agreement.length > 2000) return false;
  return db.transaction(() => {
    const text = cleanText(agreement, 2000);
    if (!db.prepare("UPDATE companions SET agreement = ? WHERE family_id = @family AND id = ?").run(text, id).changes) return false;
    audit(db, now, { kind: "parent", parentId }, "companion.agreement", { detail: { companionId: id } });
    return true;
  }).immediate();
}

export function replyToCompanion(db: DB, now: number, parentId: string, id: string, requestId: string, reply: string): boolean {
  const text = cleanText(reply, 500);
  if (!text || reply.length > 500) return false;
  return db.transaction(() => {
    const result = db.prepare(
      `UPDATE companion_requests SET reply = ?, replied_at = ?
       WHERE family_id = @family AND companion_id = ? AND id = ? AND replied_at IS NULL`,
    ).run(text, now, id, requestId);
    if (!result.changes) return false;
    db.prepare(
      `DELETE FROM companion_requests WHERE companion_requests.family_id = @family AND rowid IN (
         SELECT rowid FROM companion_requests WHERE companion_requests.family_id = @family AND companion_id = ? AND replied_at IS NOT NULL
         ORDER BY replied_at DESC, rowid DESC LIMIT -1 OFFSET 50
       )`,
    ).run(id);
    audit(db, now, { kind: "parent", parentId }, "companion.replied", { detail: { companionId: id, requestId } });
    return true;
  }).immediate();
}

export function pairing(db: DB, token: string) {
  return db.prepare<[string], Pairing>(
    `${selectPairing} WHERE family_id = @family AND token_hash = ?`,
  ).get(sha256(token));
}

export function companionState(db: DB, now: number, row: Pairing) {
  db.prepare("UPDATE companions SET last_sync = ? WHERE family_id = @family AND id = ?").run(now, row.id);
  return { name: row.name, agreement: row.agreement, requests: requests(db, row.id), text_session: row.text_session };
}

export function saveRequest(db: DB, now: number, id: string, request: CompanionRequestInput) {
  const previous = db.prepare<[string, string], { kind: string; message: string }>(
    "SELECT kind, message FROM companion_requests WHERE family_id = @family AND companion_id = ? AND id = ?",
  ).get(id, request.id);
  if (previous) return previous.kind === request.kind && previous.message === request.message ? "duplicate" : "request_conflict";
  const pending = db.prepare<[string], { count: number; urgent: number }>(
    "SELECT count(*) AS count, count(*) FILTER (WHERE kind = 'help') AS urgent FROM companion_requests WHERE family_id = @family AND companion_id = ? AND replied_at IS NULL",
  ).get(id);
  if (pending && (pending.count >= 50 || (pending.count === 49 && !pending.urgent && request.kind !== "help"))) return "request_limit";
  db.prepare(
    "INSERT INTO companion_requests (family_id, companion_id, id, kind, message, created_at) VALUES (@family, ?, ?, ?, ?, ?)",
  ).run(id, request.id, request.kind, request.message, now);
  return "created";
}
