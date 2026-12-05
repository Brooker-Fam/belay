/**
 * Phase 5's texts on the server (docs/design/phase5-calls-texts.md, "Texts"; docs/protocol.md,
 * "Texts rules"): each phone's texts setting (the policy's `texts`, off until a parent turns it on),
 * and what the phone sends while it's on (POST /api/v1/texts, records.ts): possible dangers its
 * rules found in texts (alerts, kept a year) and how many texts the kid sent and got each day with
 * each contact or number (counts, kept 90 days), then deleted by the hourly clean-up. Never anything
 * about texts with 911, an emergency number, 988, a short number or a private number. A tier-3
 * alert's line is the kid's or the other person's words: untrusted, under `untrusted` over MCP.
 */
import type { DB } from "../../db.js";
import type { Policy, TextCategory, TextSeverity } from "../../device/schemas.js";
import { addDays, dateIn } from "../screentime/days.js";
import type { Tier } from "./words.js";

const DAY = 86_400_000;

/** How long the server keeps alerts, and counts (docs/design/phase5-calls-texts.md, "On the server"). */
export const TEXT_ALERT_DAYS = 365;
export const TEXT_STAT_DAYS = 90;

/** A phone keeps at most this many new alerts a day, and counts for this many contacts and numbers a day: a stuck phone can't fill the disk. */
export const MAX_ALERTS_PER_DAY = 500;
export const MAX_STAT_ROWS_PER_DAY = 500;

export type TextsVia = "archival" | "sms_app";

export interface TextSettings {
  enabled: boolean;
  via: TextsVia;
  tier: Tier;
  selfHarmAlerts: boolean;
  /** When texts were last turned on. */
  enabledAt: number | null;
  changedAt: number;
  /** Counts and alerts the phone sent that the setting didn't ask for: not kept. */
  dropped: number;
  droppedAt: number | null;
}

/** What the parent page offers first: alerts without the words, and self-harm alerts on (the design's suggestion). */
export const DEFAULT_TEXTS = { via: "archival", tier: 2, selfHarmAlerts: true } as const satisfies Pick<TextSettings, "via" | "tier" | "selfHarmAlerts">;

interface SettingsRow {
  enabled: number;
  via: TextsVia;
  tier: number;
  self_harm_alerts: number;
  enabled_at: number | null;
  changed_at: number;
  dropped: number;
  dropped_at: number | null;
}

const tierOf = (n: number): Tier => (n === 3 ? 3 : n === 2 ? 2 : 1);

/** The phone's texts setting; null when no parent ever turned texts on (off). */
export function textSettings(db: DB, deviceId: string): TextSettings | null {
  const row = db
    .prepare<[string], SettingsRow>(
      "SELECT enabled, via, tier, self_harm_alerts, enabled_at, changed_at, dropped, dropped_at FROM text_settings WHERE text_settings.family_id = @family AND device_id = ?",
    )
    .get(deviceId);
  if (!row) return null;
  return {
    enabled: row.enabled === 1,
    via: row.via,
    tier: tierOf(row.tier),
    selfHarmAlerts: row.self_harm_alerts === 1,
    enabledAt: row.enabled_at,
    changedAt: row.changed_at,
    dropped: row.dropped,
    droppedAt: row.dropped_at,
  };
}

/** The policy's `texts`: null while texts are off. */
export function textsFor(db: DB, deviceId: string): Policy["texts"] {
  const s = textSettings(db, deviceId);
  return s?.enabled ? { via: s.via, tier: s.tier, self_harm_alerts: s.selfHarmAlerts } : null;
}

// ── Alerts ───────────────────────────────────────────────────────────

export interface TextAlertView {
  id: string;
  /** When the text was sent or received (the phone's clock). */
  at: number;
  category: TextCategory;
  severity: TextSeverity;
  direction: "in" | "out";
  contactId: string | null;
  /** The contact's name when the alert arrived. */
  contactName: string | null;
  number: string | null;
  rulesVersion: number;
  /** Tier 3 only: the one message, the kid's or the other person's words. Untrusted. */
  line: string | null;
  receivedAt: number;
  mistakeAt: number | null;
  /** The parent who marked it a mistake; null from the server's CLI, or a parent since removed. */
  mistakeBy: string | null;
}

interface AlertRow {
  id: string;
  at: number;
  category: TextCategory;
  severity: TextSeverity;
  direction: "in" | "out";
  contact_id: string | null;
  contact_name: string | null;
  number: string | null;
  rules_version: number;
  line: string | null;
  received_at: number;
  mistake_at: number | null;
  mistake_by_name: string | null;
}

const ALERT_SELECT = `SELECT a.id, a.at, a.category, a.severity, a.direction, a.contact_id, a.contact_name, a.number, a.rules_version, a.line,
    a.received_at, a.mistake_at, p.name AS mistake_by_name
  FROM text_alerts a LEFT JOIN parents p ON p.family_id = a.family_id AND p.id = a.mistake_by`;

function toAlert(r: AlertRow): TextAlertView {
  return {
    id: r.id,
    at: r.at,
    category: r.category,
    severity: r.severity,
    direction: r.direction,
    contactId: r.contact_id,
    contactName: r.contact_name,
    number: r.number,
    rulesVersion: r.rules_version,
    line: r.line,
    receivedAt: r.received_at,
    mistakeAt: r.mistake_at,
    mistakeBy: r.mistake_by_name,
  };
}

/** The phone's alerts, newest first: those whose text was in [from, to). */
export function listTextAlerts(db: DB, deviceId: string, opts: { from?: number; to?: number; limit?: number } = {}): TextAlertView[] {
  return db
    .prepare<[string, number, number, number], AlertRow>(`${ALERT_SELECT} WHERE a.family_id = @family AND a.device_id = ? AND a.at >= ? AND a.at < ? ORDER BY a.at DESC, a.id LIMIT ?`)
    .all(deviceId, opts.from ?? 0, opts.to ?? Number.MAX_SAFE_INTEGER, opts.limit ?? 200)
    .map(toAlert);
}

export function getTextAlert(db: DB, deviceId: string, id: string): TextAlertView | null {
  const row = db.prepare<[string, string], AlertRow>(`${ALERT_SELECT} WHERE a.family_id = @family AND a.device_id = ? AND a.id = ?`).get(deviceId, id);
  return row ? toAlert(row) : null;
}

/**
 * The family's alerts received in [since, now), not marked as mistakes, for the daily summary:
 * possible dangers, and new numbers (a first text from someone who isn't a contact).
 */
export function alertCountsSince(db: DB, since: number): { concerns: number; newNumbers: number } {
  const row = db
    .prepare<[number], { concerns: number | null; new_numbers: number | null }>(
      `SELECT SUM(a.category != 'unknown_contact') AS concerns, SUM(a.category = 'unknown_contact') AS new_numbers
       FROM text_alerts a JOIN devices d ON d.family_id = a.family_id AND d.id = a.device_id
       WHERE a.family_id = @family AND a.received_at >= ? AND a.mistake_at IS NULL AND d.revoked_at IS NULL`,
    )
    .get(since);
  return { concerns: row?.concerns ?? 0, newNumbers: row?.new_numbers ?? 0 };
}

// ── Counts ───────────────────────────────────────────────────────────

export interface TextCountView {
  contactId: string | null;
  /** The contact's name when the counts last arrived. */
  contactName: string | null;
  number: string | null;
  sent: number;
  received: number;
  /** Days with any. */
  days: number;
  lastDay: string;
}

/** Each contact's and number's texts from `fromDay` on, together: most texts first. */
export function textCounts(db: DB, deviceId: string, fromDay: string): TextCountView[] {
  return db
    .prepare<
      [string, string],
      { contact_id: string | null; contact_name: string | null; number: string | null; sent: number; received: number; days: number; last_day: string }
    >(
      `SELECT s.contact_id, MAX(s.contact_name) AS contact_name, s.number, SUM(s.sent) AS sent, SUM(s.received) AS received, COUNT(*) AS days, MAX(s.day) AS last_day
       FROM text_stats s WHERE s.family_id = @family AND s.device_id = ? AND s.day >= ?
       GROUP BY s.who ORDER BY SUM(s.sent) + SUM(s.received) DESC, s.who`,
    )
    .all(deviceId, fromDay)
    .map((r) => ({ contactId: r.contact_id, contactName: r.contact_name, number: r.number, sent: r.sent, received: r.received, days: r.days, lastDay: r.last_day }));
}

export interface TextStatView {
  day: string;
  contactId: string | null;
  number: string | null;
  sent: number;
  received: number;
}

/** The phone's counts as it sent them, newest day first (the CLI's status --json). */
export function listTextStats(db: DB, deviceId: string, limit = 200): TextStatView[] {
  return db
    .prepare<[string, number], { day: string; contact_id: string | null; number: string | null; sent: number; received: number }>(
      "SELECT day, contact_id, number, sent, received FROM text_stats WHERE text_stats.family_id = @family AND device_id = ? ORDER BY day DESC, who LIMIT ?",
    )
    .all(deviceId, limit)
    .map((r) => ({ day: r.day, contactId: r.contact_id, number: r.number, sent: r.sent, received: r.received }));
}

/** What the server keeps about the phone's texts: alerts, and days with counts. */
export function textsKept(db: DB, deviceId: string): { alerts: number; days: number } {
  const alerts = db.prepare<[string], { n: number }>("SELECT COUNT(*) AS n FROM text_alerts WHERE text_alerts.family_id = @family AND device_id = ?").get(deviceId)?.n ?? 0;
  const days = db.prepare<[string], { n: number }>("SELECT COUNT(DISTINCT day) AS n FROM text_stats WHERE text_stats.family_id = @family AND device_id = ?").get(deviceId)?.n ?? 0;
  return { alerts, days };
}

// ── Keeping ──────────────────────────────────────────────────────────

/** The oldest day of counts kept: older ones are deleted. */
export function textStatsCutoff(now: number): string {
  return addDays(dateIn(now, "UTC"), -TEXT_STAT_DAYS);
}

/** The latest day a phone can be on now, in any time zone (the phone's day can be ahead of UTC's). */
export function latestTextDay(now: number): string {
  return addDays(dateIn(now, "UTC"), 1);
}

/** Deletes alerts a year old, and counts 90 days old (or for a day that can't have come yet). */
export function pruneTexts(db: DB, now: number): number {
  const alerts = db.prepare("DELETE FROM text_alerts WHERE text_alerts.family_id = @family AND MIN(at, received_at) <= ?").run(now - TEXT_ALERT_DAYS * DAY).changes;
  const stats = db.prepare("DELETE FROM text_stats WHERE text_stats.family_id = @family AND (day < ? OR day > ?)").run(textStatsCutoff(now), latestTextDay(now)).changes;
  return alerts + stats;
}
