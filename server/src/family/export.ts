/**
 * A family's data as one file a parent downloads from Settings (docs/server.md, "A family's data,
 * as a file"): the family's rows, table by table, as JSON. EXPORT below is the one place that
 * says what each family table and column is: in the file, or left out and why. A test reads the
 * live schema against it (test/export.test.ts), so a new table or column fails it until someone
 * decides; nothing is in the file by default.
 *
 * Left out: whatever would let someone sign in, act as a phone or push to a browser (passwords',
 * tokens', links' and codes' checks, and where to push), sign-in state that lasts minutes or days,
 * every row's family_id, and the other parents' chats, which are each parent's own.
 *
 * Read through the family's handle only, in one transaction: each statement names @family, its
 * table and columns come from EXPORT, never from a request, and a parent's own rows are held to
 * them by @parent. Built in memory, as UTF-8, before it's sent: a year of one phone's data is a few
 * megabytes, and network logging can make it tens (docs/server.md).
 */
import type { DB } from "../db.js";
import { serverSchema } from "../ops/verify.js";
import { getSettings } from "../settings.js";
import { dayKey } from "../time.js";

/** A family table in the file: its columns, each in it or left out with why. */
export interface Exported {
  /** The columns in the file, as the table orders them. Not family_id, in any table: the file is one family's. */
  columns: readonly string[];
  /** Columns left out, each with why. */
  without?: Readonly<Record<string, string>>;
  /** Only the exporting parent's rows: how a row is theirs (`@parent`), and why the others aren't in it. */
  own?: { where: string; why: string };
}

/** A family table none of which is in the file, and why. */
export interface LeftOut {
  leftOut: string;
}

export type TableExport = Exported | LeftOut;

/** Why no row's family_id is in the file. */
export const FAMILY_ID = "In every table: the file is one family's.";

const CHAT = "Each parent's chat with Belay is their own: only the rows of the parent who downloaded this file.";
const RECOVERY_CHECK = "With its salt, the check of a phone's recovery key: guesses at the key could be tried against it.";

/** Every family table (each with family_id), alphabetically. */
export const EXPORT: Readonly<Record<string, TableExport>> = {
  access_tokens: { leftOut: "AI apps' tokens and personal access tokens (their checks): what lets an AI app in." },
  agent_files: { columns: ["sha256", "size", "version_code", "version_name", "added_at", "added_by"] },
  agent_offers: {
    columns: ["device_id", "sha256", "offered_at", "offered_by", "state", "problem", "state_at", "reported_at", "installing_at", "done_at", "failure_told_at"],
  },
  agreements: { columns: ["device_id", "version", "sections", "created_at", "created_by", "parents_agreed_at", "kid_answer", "kid_answered_at"] },
  app_decisions: { columns: ["id", "device_id", "package", "state", "decided_by", "parent_id", "client_name", "proposal_id", "decided_at", "note"] },
  app_events: {
    columns: ["device_id", "id", "kind", "package", "label", "from_name", "from_code", "to_name", "to_code", "happened_at", "detected_at", "detection", "backfilled", "received_at", "at"],
  },
  apps: {
    columns: [
      "device_id",
      "package",
      "label",
      "version_name",
      "version_code",
      "first_install_time",
      "last_update_time",
      "system",
      "updated_system",
      "enabled",
      "launchable",
      "target_sdk",
      "category",
      "source",
      "installer",
      "permissions",
      "details_known",
      "present",
      "first_seen_at",
      "install_seen_at",
      "removed_at",
      "play_system_service",
    ],
  },
  audit_log: { columns: ["id", "at", "actor", "parent_id", "client_name", "device_id", "action", "detail", "caregiver_id", "caregiver_name"] },
  call_numbers: { columns: ["device_id", "kind", "number", "added_at", "added_by", "client_name"] },
  call_records: { columns: ["device_id", "id", "at", "direction", "contact_id", "contact_name", "number", "duration_s", "outcome", "reason", "received_at"] },
  call_settings: { columns: ["device_id", "enabled", "mode", "unknown", "withheld", "outgoing", "quiet", "log", "enabled_at", "dropped", "dropped_at", "changed_at"] },
  caregiver_links: { leftOut: "Caregivers' sign-in links (their checks): each lets someone in, for 7 days at most." },
  caregiver_phones: { columns: ["caregiver_id", "device_id", "help_from"] },
  caregiver_push: { leftOut: "Where to send notices to caregivers' browsers, with their keys: what lets someone push to a browser." },
  caregiver_sessions: { leftOut: "Caregivers' signed-in browsers (their cookies' checks): what lets a browser in." },
  caregivers: {
    columns: [
      "id",
      "name",
      "username",
      "can_status",
      "can_pause",
      "can_help",
      "can_locate",
      "access_from",
      "ends_at",
      "ended_at",
      "ended_by",
      "created_by",
      "created_at",
      "updated_at",
      "joined_at",
      "last_signed_in_at",
    ],
    without: { password_hash: "The check of a caregiver's password." },
  },
  chat_consents: { columns: ["parent_id", "version", "accepted_at"], own: { where: "chat_consents.parent_id = @parent", why: CHAT } },
  chat_messages: {
    columns: ["id", "thread_id", "role", "text", "cards", "at", "in_context"],
    own: { where: "chat_messages.thread_id IN (SELECT t.id FROM chat_threads t WHERE t.family_id = @family AND t.parent_id = @parent)", why: CHAT },
  },
  chat_threads: { columns: ["id", "parent_id", "created_at", "updated_at"], own: { where: "chat_threads.parent_id = @parent", why: CHAT } },
  chat_turns: {
    columns: ["id", "parent_id", "at", "model", "steps", "fresh_tokens", "cache_read_tokens", "cache_write_tokens", "output_tokens", "cost_micro"],
    own: { where: "chat_turns.parent_id = @parent", why: CHAT },
  },
  commands: {
    columns: ["id", "device_id", "kind", "issued_at", "expires_at", "issued_by", "client_name", "result", "result_at", "problem", "reported_at", "replaced_at", "caregiver_id", "caregiver_name"],
  },
  companion_codes: { leftOut: "Single-use codes for linking a companion and their checks." },
  companion_requests: { columns: ["companion_id", "id", "kind", "message", "created_at", "reply", "replied_at"] },
  companion_text_alerts: { columns: ["companion_id", "id", "category", "direction", "at"] },
  companions: {
    columns: ["id", "name", "last_sync", "agreement", "text_enabled_at", "text_status", "text_checked_at"],
    without: {
      token_hash: "The check of the token that lets a companion in.",
      text_session: "The identifier used to accept reports only for the latest opt-in.",
    },
  },
  contact_numbers: { columns: ["device_id", "contact_id", "number", "position"] },
  contacts: { columns: ["device_id", "id", "name", "calls", "texts", "parent", "request_id", "created_at", "updated_at"] },
  devices: {
    columns: [
      "id",
      "name",
      "enrolled_at",
      "revoked_at",
      "last_seen_at",
      "last_checkin_at",
      "last_inventory_at",
      "facts",
      "facts_at",
      "policy_have",
      "policy_asked_at",
      "agent_signing_sha256",
      "agent_signing_at",
    ],
    without: { token_hash: "The check of a phone's token: what lets a phone reach the server as itself." },
  },
  enrollment_codes: { leftOut: "Codes that connect a phone (their checks): each lets a phone in, for 30 minutes." },
  extra_time: { columns: ["id", "device_id", "limit_id", "package", "minutes", "day", "request_id", "given_at", "given_by"] },
  family_settings: { columns: ["key", "value"] },
  fixes: { columns: ["device_id", "id", "at", "lat", "lng", "accuracy_m", "provider", "reason", "command_id", "request_id", "mock", "received_at", "lost_ended_at"] },
  google_accounts: { leftOut: "Each parent's Sign in with Google: a way in, and their own." },
  handovers: { columns: ["device_id", "at", "by_parent", "version"] },
  invites: { leftOut: "Invites to join as a parent (their checks): each lets someone in, for 7 days." },
  location_settings: {
    columns: [
      "device_id",
      "mode",
      "every_minutes",
      "hours_start",
      "hours_end",
      "provider",
      "fallback_fused",
      "keep_on",
      "lost_since",
      "lost_message",
      "lost_number",
      "lost_ended_at",
      "dropped",
      "dropped_at",
      "changed_at",
    ],
  },
  mobile_data_apps: { columns: ["device_id", "day", "package", "bytes"] },
  mobile_data_days: {
    columns: ["device_id", "day", "zone", "from_at", "as_of", "complete", "mobile_bytes", "wifi_bytes", "android_bytes", "removed_bytes", "hotspot_bytes", "received_at"],
  },
  mobile_data_settings: { columns: ["device_id", "measure", "measure_since", "changed_at", "changed_by", "dropped", "dropped_at"] },
  network_days: { columns: ["device_id", "day", "zone", "as_of", "dropped", "received_at"] },
  network_lookups: { columns: ["device_id", "day", "package", "domain", "lookups"] },
  network_private_domains: { columns: ["device_id", "domain", "added_at", "added_by"] },
  network_settings: { columns: ["device_id", "enabled", "enabled_at", "changed_at", "changed_by", "dropped", "dropped_at"] },
  oauth_codes: { leftOut: "AI apps' one-time sign-in codes (their checks), each for 10 minutes." },
  oauth_grants: {
    columns: ["id", "kind", "parent_id", "client_id", "client_name", "client_host", "redirect_uri", "resource", "scope", "refresh_allowed", "created_at", "last_used_at", "revoked_at"],
  },
  parents: {
    columns: ["id", "name", "username", "created_at", "start_hidden_at", "has_password"],
    without: { password_hash: "The check of a parent's password." },
  },
  phone_help: { columns: ["device_id", "kid_number", "parent_numbers", "changed_at"] },
  phone_stages: { columns: ["device_id", "stage_id", "since", "set_by"] },
  place_events: { columns: ["device_id", "id", "place_id", "place_name", "kind", "at", "fix_id", "received_at", "notified_at"] },
  places: { columns: ["device_id", "id", "name", "lat", "lng", "radius_m", "notify_arrive", "notify_leave", "created_at", "updated_at"] },
  policies: {
    columns: [
      "device_id",
      "version",
      "changed_at",
      "protected_at",
      "new_apps",
      "paused",
      "pause_until",
      "pause_note",
      "restrictions",
      "private_dns",
      "chrome",
      "hide_browsers",
      "maintenance_until",
      "frp_accounts",
      "support_message",
      "pause_set_at",
      "ask_first_at",
      "new_apps_at",
      "play_accounts",
      "pause_caregiver",
    ],
  },
  proposals: {
    columns: ["id", "device_id", "kind", "package", "restriction", "payload", "reason", "client_name", "parent_id", "created_at", "status", "decided_by", "decided_at", "context", "outdated_why"],
  },
  push_subscriptions: { leftOut: "Where to send notices to parents' browsers, with their keys: what lets someone push to a browser." },
  recovery_keys: {
    columns: ["device_id", "version", "created_at", "created_by", "used_at", "open_until", "use_reported_at"],
    without: { salt: RECOVERY_CHECK, hash: RECOVERY_CHECK },
  },
  requests: {
    columns: [
      "device_id",
      "id",
      "kind",
      "package",
      "label",
      "reason",
      "limit_id",
      "minutes",
      "given_minutes",
      "extra_id",
      "agreement_version",
      "agreement_answer",
      "contact_name",
      "contact_number",
      "contact_id",
      "asked_at",
      "received_at",
      "updated_at",
      "status",
      "note",
      "answered_by",
      "answered_at",
      "superseded_by",
      "withdrawn_at",
      "seen_at",
      "seen_by",
    ],
  },
  reviews: { columns: ["id", "device_id", "package", "reviewed_at", "parent_id", "via", "note", "version_code", "permissions"] },
  screen_time_rules: { columns: ["device_id", "measure", "zone", "day_starts", "limits", "schedules", "exempt", "if_unmeasured", "self_serve", "warn_before", "changed_at"] },
  sessions: { leftOut: "Parents' signed-in browsers (their cookies' checks): what lets a browser in." },
  snapshots: { columns: ["device_id", "snapshot_id", "taken_at", "boot_count", "package_count", "received_at", "backfilled"] },
  stages: { columns: ["id", "number", "name", "how", "rules", "created_at", "updated_at", "updated_by", "off_belay"] },
  text_alerts: {
    columns: ["device_id", "id", "at", "category", "severity", "direction", "contact_id", "contact_name", "number", "rules_version", "line", "received_at", "notified_at", "mistake_at", "mistake_by"],
  },
  text_settings: { columns: ["device_id", "enabled", "via", "tier", "self_harm_alerts", "enabled_at", "changed_at", "changed_by", "dropped", "dropped_at"] },
  text_stats: { columns: ["device_id", "day", "who", "contact_id", "contact_name", "number", "sent", "received", "received_at"] },
  usage_apps: { columns: ["device_id", "day", "zone", "package", "minutes", "opens"] },
  usage_days: { columns: ["device_id", "day", "zone", "as_of", "complete", "screen_minutes", "unlocks", "by_hour", "gaps", "received_at"] },
  wifi_only_apps: { columns: ["device_id", "package", "added_at", "added_by", "parent_id", "client_name"] },
};

/** What the file says it is. */
export const EXPORT_FORMAT = "belay-family-export";
export const EXPORT_VERSION = 1;

const README =
  "Your family's data from a Belay server, as it was at exportedAt. Under tables, each table's rows, one object per row; ids match " +
  "across tables (a row's device_id is a phone's id in devices, its parent_id a parent's in parents). Times are UTC, in milliseconds " +
  'since January 1, 1970 (epoch millis); a day ("2026-11-16") or a time of day ("07:00") is local, as the phone counts it; timezone ' +
  "is the family's. Some columns hold JSON as text, as the server keeps it. Left out, " +
  "each with why under leftOut: whatever would let someone sign in, act as a phone or send notices to a browser; sign-in state that " +
  "lasts minutes or days; and the other parents' chats with Belay, which are each parent's own. The versions of Belay you added are " +
  "files of their own, not in it: agent_files has their checksums. Keep this file somewhere safe: what's in it is as private as the " +
  "parent pages.";

/** The file's name: `belay-family-2026-11-16.json`, the day in the family's timezone. */
export function exportFileName(db: DB, now: number): string {
  return `belay-family-${dayKey(now, getSettings(db).timezone)}.json`;
}

/** What the file leaves out, and why, from EXPORT: whole tables, columns, and the other parents' rows. */
function leftOut(): { tables: Record<string, string>; columns: Record<string, string>; rows: Record<string, string> } {
  const tables: Record<string, string> = {};
  const columns: Record<string, string> = { family_id: FAMILY_ID };
  const rows: Record<string, string> = {};
  for (const [table, how] of Object.entries(EXPORT)) {
    if ("leftOut" in how) tables[table] = how.leftOut;
    else {
      for (const [column, why] of Object.entries(how.without ?? {})) columns[`${table}.${column}`] = why;
      if (how.own) rows[table] = how.own.why;
    }
  }
  return { tables, columns, rows };
}

/** About how much text the file is turned into UTF-8 at a time. */
const CHUNK_CHARS = 1 << 20;

/** Text written in pieces, kept as UTF-8 a megabyte or so at a time: the file is held about once, not as strings too. */
function chunked() {
  const chunks: Uint8Array[] = [];
  let pending: string[] = [];
  let size = 0;
  const flush = () => {
    if (pending.length > 0) chunks.push(Buffer.from(pending.join(""), "utf8"));
    pending = [];
    size = 0;
  };
  return {
    write(text: string): void {
      pending.push(text);
      size += text.length;
      if (size >= CHUNK_CHARS) flush();
    },
    end(): Uint8Array[] {
      flush();
      return chunks;
    },
  };
}

/**
 * The family's data, as the file: UTF-8 in pieces to send one after another. Its fields one to a
 * line, then each table's rows, one to a line, oldest first, so it reads in a text editor and
 * splits by line. `parentId` is the parent downloading it: their own chat is in it, and no other
 * parent's. A year of one phone's data is a few megabytes; network logging can make it tens.
 */
export function familyExport(db: DB, opts: { now: number; publicUrl: string; parentId: string }): Uint8Array[] {
  const head = {
    format: EXPORT_FORMAT,
    version: EXPORT_VERSION,
    exportedAt: opts.now,
    server: opts.publicUrl,
    timezone: getSettings(db).timezone,
    schema: serverSchema(),
    readme: README,
    leftOut: leftOut(),
  };
  const fields = Object.entries(head).map(([key, value]) => `  ${JSON.stringify(key)}: ${JSON.stringify(value, null, 2).replaceAll("\n", "\n  ")}`);
  const out = chunked();
  out.write(`{\n${fields.join(",\n")},\n  "tables": {`);
  const tables = Object.entries(EXPORT).filter((entry): entry is [string, Exported] => "columns" in entry[1]);
  // One transaction, so every table is as it was at the same moment. Immediate, as every one is
  // (db.ts): it only reads, and holds the CLI's writes back for the moment it takes.
  db.transaction(() => {
    for (const [i, [table, how]] of tables.entries()) {
      const columns = how.columns.map((c) => `"${c}"`).join(", ");
      const statement = db.prepare(`SELECT ${columns} FROM ${table} WHERE ${table}.family_id = @family${how.own ? ` AND ${how.own.where}` : ""} ORDER BY rowid`);
      out.write(`${i === 0 ? "" : ","}\n    ${JSON.stringify(table)}: [`);
      let rows = 0;
      for (const row of statement.iterate(...(how.own ? [{ parent: opts.parentId }] : []))) out.write(`${rows++ === 0 ? "" : ","}\n      ${JSON.stringify(row)}`);
      out.write(rows === 0 ? "]" : "\n    ]");
    }
  }).immediate();
  out.write("\n  }\n}\n");
  return out.end();
}
