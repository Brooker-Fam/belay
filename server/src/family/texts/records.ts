/**
 * Phase 5's texts: what the phone sends (POST /api/v1/texts), checked against what the family
 * chose before anything is kept. The server keeps counts and alerts only while the phone's texts
 * are on; otherwise they're dropped, counted, and answered as accepted, so the phone stops sending
 * them. Below tier 2 only first texts from new numbers are kept as alerts; a self-harm alert only
 * while the parents chose to hear of them; a line only at tier 3, never a self-harm alert's. All of
 * it idempotent: an alert by the phone's id, a day's counts by the larger count.
 *
 * Never kept, whatever the phone sends: anything about a text with 911, an emergency number, 988
 * (its older number too), a short number, a name or an email address (taken out before the body is
 * checked, since none of them is E.164), or one of the phone's private numbers; nor anything about a
 * contact who has a private number (a text with them may have been with it). The server's log says
 * only that it happened, never the number or the phone (`neverKept`).
 */
import type { DB } from "../../db.js";
import type { TextAlert, TextStat } from "../../device/schemas.js";
import { alwaysAllowed, isE164 } from "../calls/numbers.js";
import { listContacts, numbersOf } from "../calls/store.js";
import { MAX_ALERTS_PER_DAY, MAX_STAT_ROWS_PER_DAY, latestTextDay, textSettings, textStatsCutoff } from "./store.js";

const DAY = 86_400_000;

export interface SavedTexts {
  /** Every count and alert in the call, kept, already kept or dropped: the phone can stop sending them. */
  accepted: number;
  /** New alerts kept, and counts stored or raised. */
  stored: number;
  /** What the setting didn't ask for (texts off, a tier or a kind it leaves out), or past a day's limit: not kept, counted for the parent page. */
  dropped: number;
  /** Anything about a text Belay never reads (a private number, here; the rest is taken out before): not kept, counted for no one. */
  neverKept: number;
  /** The urgent alerts kept just now, for the parents' notice. */
  urgent: { id: string; category: TextAlert["category"] }[];
}

/** A text Belay never reads: with 911, an emergency number, 988, or anything that isn't a phone number written in full. */
const neverRead = (number: string): boolean => alwaysAllowed(number) !== null || !isE164(number);

/**
 * Takes out of a body, before it's checked, every count and alert naming a number Belay never reads
 * (neverRead): one the phone shouldn't have sent mustn't cost the rest. How many it took out.
 */
export function withoutNeverRead(body: unknown): { body: unknown; neverKept: number } {
  if (!body || typeof body !== "object") return { body, neverKept: 0 };
  let neverKept = 0;
  const keep = (items: unknown): unknown => {
    if (!Array.isArray(items)) return items;
    const kept = items.filter((item) => {
      const number = item && typeof item === "object" ? (item as { number?: unknown }).number : undefined;
      return !(typeof number === "string" && neverRead(number));
    });
    neverKept += items.length - kept.length;
    return kept;
  };
  const b = body as { stats?: unknown; alerts?: unknown };
  return { body: { ...b, ...(b.stats === undefined ? {} : { stats: keep(b.stats) }), ...(b.alerts === undefined ? {} : { alerts: keep(b.alerts) }) }, neverKept };
}

/** Saves what the phone sent (checked), as the phone's texts setting allows. */
export function saveTexts(db: DB, deviceId: string, input: { stats: TextStat[]; alerts: TextAlert[] }, now: number): SavedTexts {
  return db.transaction(() => {
    const s = textSettings(db, deviceId);
    const on = s?.enabled === true;
    const privateNumbers = new Set(numbersOf(db, deviceId, "private"));
    const contacts = listContacts(db, deviceId);
    const names = new Map(contacts.map((c) => [c.id, c.name]));
    const privateContacts = new Set(contacts.filter((c) => c.numbers.some((n) => privateNumbers.has(n))).map((c) => c.id));
    const out: SavedTexts = { accepted: input.stats.length + input.alerts.length, stored: 0, dropped: 0, neverKept: 0, urgent: [] };
    /** Whom an item is about: a contact (its number isn't kept), or a number; null when it's never kept. */
    const whom = (item: { contact_id?: string | null; number?: string | null }): { contactId: string | null; number: string | null } | null => {
      const contactId = item.contact_id ?? null;
      const number = contactId === null ? (item.number ?? null) : null;
      if (number !== null && privateNumbers.has(number)) {
        out.neverKept++;
        return null;
      }
      if (contactId !== null && privateContacts.has(contactId)) return null;
      if (contactId === null && number === null) {
        out.dropped++;
        return null;
      }
      return { contactId, number };
    };

    // Alerts: idempotent by the phone's id.
    const known = db.prepare("SELECT 1 FROM text_alerts WHERE text_alerts.family_id = @family AND device_id = ? AND id = ?");
    const insertAlert = db.prepare(
      `INSERT INTO text_alerts (family_id, device_id, id, at, category, severity, direction, contact_id, contact_name, number, rules_version, line, received_at)
       VALUES (@family, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT (device_id, id) DO NOTHING`,
    );
    let alertsToday =
      db.prepare<[string, number], { n: number }>("SELECT COUNT(*) AS n FROM text_alerts WHERE text_alerts.family_id = @family AND device_id = ? AND received_at > ?").get(deviceId, now - DAY)?.n ?? 0;
    for (const a of input.alerts) {
      const who = whom(a);
      if (who === null) continue;
      if (known.get(deviceId, a.id)) continue;
      const allowed = on && (a.category === "unknown_contact" || s.tier >= 2) && (a.category !== "self_harm" || s.selfHarmAlerts);
      if (!allowed || alertsToday >= MAX_ALERTS_PER_DAY) {
        out.dropped++;
        continue;
      }
      const line = s.tier === 3 && a.category !== "self_harm" ? (a.line ?? null) : null;
      const name = who.contactId === null ? null : (names.get(who.contactId) ?? null);
      if (insertAlert.run(deviceId, a.id, a.at, a.category, a.severity, a.direction, who.contactId, name, who.number, a.rules_version, line, now).changes === 1) {
        out.stored++;
        alertsToday++;
        if (a.severity === "urgent") out.urgent.push({ id: a.id, category: a.category });
      }
    }

    // Counts: a day's totals so far, the larger count staying, so a day sent again changes nothing.
    const oldest = textStatsCutoff(now);
    const latest = latestTextDay(now);
    const rowsOn = db.prepare<[string, string], { n: number }>("SELECT COUNT(*) AS n FROM text_stats WHERE text_stats.family_id = @family AND device_id = ? AND day = ?");
    const exists = db.prepare("SELECT 1 FROM text_stats WHERE text_stats.family_id = @family AND device_id = ? AND day = ? AND who = ?");
    const upsert = db.prepare(
      `INSERT INTO text_stats (family_id, device_id, day, who, contact_id, contact_name, number, sent, received, received_at) VALUES (@family, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (device_id, day, who) DO UPDATE SET sent = MAX(text_stats.sent, excluded.sent), received = MAX(text_stats.received, excluded.received),
         contact_name = COALESCE(excluded.contact_name, text_stats.contact_name), received_at = excluded.received_at
       WHERE excluded.sent > text_stats.sent OR excluded.received > text_stats.received`,
    );
    for (const st of input.stats) {
      const who = whom(st);
      if (who === null) continue;
      if (!on || st.day < oldest || st.day > latest) {
        out.dropped++;
        continue;
      }
      const key = who.contactId ?? who.number ?? "";
      if (!exists.get(deviceId, st.day, key) && (rowsOn.get(deviceId, st.day)?.n ?? 0) >= MAX_STAT_ROWS_PER_DAY) {
        out.dropped++;
        continue;
      }
      const name = who.contactId === null ? null : (names.get(who.contactId) ?? null);
      if (upsert.run(deviceId, st.day, key, who.contactId, name, who.number, st.sent, st.received, now).changes === 1) out.stored++;
    }
    if (out.dropped > 0 && s) db.prepare("UPDATE text_settings SET dropped = dropped + ?, dropped_at = ? WHERE text_settings.family_id = @family AND device_id = ?").run(out.dropped, now, deviceId);
    return out;
  }).immediate();
}

/** Deletes what the server kept about texts with this number, and with the contacts who have a private number (a number just made private: calls/patch.ts). */
export function forgetPrivateTexts(db: DB, deviceId: string, number: string | null): void {
  if (number !== null) {
    db.prepare("DELETE FROM text_alerts WHERE text_alerts.family_id = @family AND device_id = ? AND number = ?").run(deviceId, number);
    db.prepare("DELETE FROM text_stats WHERE text_stats.family_id = @family AND device_id = ? AND number = ?").run(deviceId, number);
  }
  db.prepare(
    `DELETE FROM text_alerts WHERE text_alerts.family_id = @family AND device_id = ? AND contact_id IN (
       SELECT n.contact_id FROM contact_numbers n JOIN call_numbers p ON p.family_id = n.family_id AND p.device_id = n.device_id AND p.number = n.number AND p.kind = 'private'
       WHERE n.family_id = @family AND n.device_id = ?)`,
  ).run(deviceId, deviceId);
  db.prepare(
    `DELETE FROM text_stats WHERE text_stats.family_id = @family AND device_id = ? AND contact_id IN (
       SELECT n.contact_id FROM contact_numbers n JOIN call_numbers p ON p.family_id = n.family_id AND p.device_id = n.device_id AND p.number = n.number AND p.kind = 'private'
       WHERE n.family_id = @family AND n.device_id = ?)`,
  ).run(deviceId, deviceId);
}
