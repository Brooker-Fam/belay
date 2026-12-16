import { audit } from "../audit.js";
import { newId } from "../crypto.js";
import type { DB } from "../db.js";
import type { CompanionTextAlert, CompanionTextReport } from "../device/schemas.js";

const KEEP_MS = 7 * 86_400_000;
const CLOCK_SKEW_MS = 5 * 60_000;

export function setCompanionTexts(db: DB, now: number, parentId: string, id: string, enabled: boolean): boolean {
  return db.transaction(() => {
    const row = db.prepare<[string], { text_session: string | null }>(
      "SELECT text_session FROM companions WHERE family_id = @family AND id = ?",
    ).get(id);
    if (!row) return false;
    if ((row.text_session !== null) === enabled) return true;
    db.prepare(
      `UPDATE companions SET text_session = ?, text_enabled_at = ?, text_status = NULL, text_checked_at = NULL
       WHERE family_id = @family AND id = ?`,
    ).run(enabled ? newId() : null, enabled ? now : null, id);
    if (!enabled) db.prepare("DELETE FROM companion_text_alerts WHERE family_id = @family AND companion_id = ?").run(id);
    audit(db, now, { kind: "parent", parentId }, enabled ? "companion.texts_enabled" : "companion.texts_disabled", { detail: { companionId: id } });
    return true;
  }).immediate();
}

export function companionTextAlerts(db: DB, id: string): CompanionTextAlert[] {
  return db.prepare<[string], CompanionTextAlert>(
    `SELECT id, category, direction, at FROM companion_text_alerts
     WHERE family_id = @family AND companion_id = ? ORDER BY at DESC, id DESC`,
  ).all(id);
}

export function pruneCompanionTexts(db: DB, now: number) {
  db.prepare("DELETE FROM companion_text_alerts WHERE family_id = @family AND at <= ?").run(now - KEEP_MS);
}

export function saveCompanionTextReport(db: DB, now: number, id: string, report: CompanionTextReport) {
  const session = db.prepare<[number, string, number, string, string], { text_enabled_at: number }>(
    `UPDATE companions SET last_sync = ?, text_status = ?, text_checked_at = ?
     WHERE family_id = @family AND id = ? AND text_session = ? RETURNING text_enabled_at`,
  ).get(now, report.status, now, id, report.session);
  if (!session) return "session_changed";
  if (!report.alerts.length) return "checked";
  const inserted = new Set<string>();
  const save = db.prepare(
    `INSERT INTO companion_text_alerts (family_id, companion_id, id, category, direction, at) VALUES (@family, ?, ?, ?, ?, ?)
     ON CONFLICT (family_id, companion_id, id) DO NOTHING`,
  );
  for (const alert of report.alerts) {
    if (alert.at <= now - KEEP_MS || alert.at < session.text_enabled_at - CLOCK_SKEW_MS || alert.at > now + CLOCK_SKEW_MS) continue;
    if (save.run(id, alert.id, alert.category, alert.direction, alert.at).changes) inserted.add(alert.id);
  }
  if (!inserted.size) return "checked";
  db.prepare(
    `DELETE FROM companion_text_alerts WHERE companion_text_alerts.family_id = @family AND rowid IN (
       SELECT rowid FROM companion_text_alerts WHERE companion_text_alerts.family_id = @family AND companion_id = ?
       ORDER BY at DESC, id DESC LIMIT -1 OFFSET 50
     )`,
  ).run(id);
  return companionTextAlerts(db, id).some(a => inserted.has(a.id)) ? "created" : "checked";
}
