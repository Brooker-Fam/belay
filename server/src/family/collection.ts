/**
 * Phase 11's "stop collecting" (docs/design/phase11-off-belay.md, "Winding down"): what the server
 * keeps about one phone, data category by data category (the AI scopes' ids, settings.ts, and the
 * phone's core/DataCategory.kt), and a parent's choice to stop collecting one and delete what's
 * kept of it, after a confirmation that lists exactly what goes. Only a person does it (the parent
 * page, or a parent approving an AI app's proposal, whose Approve card lists the same:
 * family/parts/phone.ts), never an AI app itself, and it's in the activity log with what went.
 *
 * Stopping is a switch where the phone has one: screen time's measuring, location (with lost mode
 * and keeping location on), recording calls (Phase 5), reading texts (Phase 5's texts), network
 * logging (Phase 3's last part) and measuring mobile data (Phase 13). The phone always sends its app list and app changes while Belay
 * is on it (its rules work from them), and the kid can always ask for things ("I need help" must
 * always reach a parent), so for those two what goes is what's kept now. A request the kid's phone
 * still shows keeps a bare record (that it was asked, and the answer, without anyone's words), so
 * the phone doesn't show it as waiting again. Requests waiting for a parent, and help requests no
 * parent has seen, stay as they are.
 *
 * Every table with a phone's rows belongs to one of these, or to RECORDS (tested), so a new kind
 * of data can't be left out.
 */
import { createHash } from "node:crypto";
import type { DB } from "../db.js";
import { setCalls } from "./calls/changes.js";
import { callSettings, listContacts, listNumbers } from "./calls/store.js";
import { setLocation, setLost } from "./location/changes.js";
import { listPlaces, locationSettings } from "./location/store.js";
import { setMobileDataMeasure } from "./mobiledata/changes.js";
import { mobileDataSettings, wifiOnlyPackages } from "./mobiledata/store.js";
import { setNetworkLog } from "./network/changes.js";
import { networkSettings } from "./network/store.js";
import { type Changed, type Person, type PolicyContext, RuleRefused, changePolicy } from "./policy.js";
import { setPhoneSettings } from "./screentime/changes.js";
import { phoneRules } from "./screentime/rules.js";
import { setTexts } from "./texts/changes.js";
import { textSettings, textsKept } from "./texts/store.js";

export const COLLECTED = ["apps", "screen_time", "location", "calls", "text_alerts", "network", "mobile_data", "requests"] as const;
export type Collected = (typeof COLLECTED)[number];

/** The tables each category's rows are in (location's checks are the phone's locate_now commands). */
export const COLLECTED_TABLES: Record<Collected, readonly string[]> = {
  apps: ["apps", "app_events", "snapshots", "reviews"],
  screen_time: ["usage_days", "usage_apps"],
  location: ["fixes", "place_events", "places"],
  calls: ["call_records"],
  text_alerts: ["text_alerts", "text_stats"],
  network: ["network_days", "network_lookups"],
  mobile_data: ["mobile_data_days", "mobile_data_apps"],
  requests: ["requests"],
};

/**
 * A phone's rows that aren't collected data: its rules and settings, and records of what parents,
 * AI apps and the phone did. Kept until the phone is deleted (the activity log beyond that, for
 * as long as the family keeps it: maintenance.ts).
 */
export const RECORDS: readonly string[] = [
  "policies",
  "app_decisions",
  "proposals",
  "agent_offers",
  "recovery_keys",
  "commands",
  "phone_stages",
  "screen_time_rules",
  "extra_time",
  "agreements",
  "location_settings",
  "phone_help",
  // Phase 5: the calls rules, the contacts a parent approved, and the private and blocked numbers.
  "call_settings",
  "contacts",
  "contact_numbers",
  "call_numbers",
  // Phase 5's texts: whether Belay reads the kid's texts, and how much it sends.
  "text_settings",
  // Phase 3: the network logging switch, and the private websites it never notes.
  "network_settings",
  "network_private_domains",
  // Phase 13: measuring mobile data's switch, and the Wi-Fi-only apps.
  "mobile_data_settings",
  "wifi_only_apps",
  "handovers",
  // Phase 12: which phones a caregiver's access covers (a parent's choice, not collected data).
  "caregiver_phones",
  "enrollment_codes",
  "audit_log",
];

/**
 * How long the kid's phone keeps its own requests (core's Requests.KEEP_MS, 60 days), with a day
 * to spare: for these, a bare record stays, so the phone still shows the answer.
 */
export const PHONE_KEEPS_REQUESTS_MS = 61 * 86_400_000;

export const COLLECTED_TITLES: Record<Collected, string> = {
  apps: "Apps",
  screen_time: "Screen time",
  location: "Where the phone is",
  calls: "Calls",
  text_alerts: "Texts: alerts and counts",
  network: "Websites and services apps look up",
  mobile_data: "Mobile data use",
  requests: "Requests",
};

export interface Kept {
  category: Collected;
  title: string;
  /** Exactly what deleting removes now, in words with counts; empty when nothing is kept. */
  goes: string[];
  /** What stopping does to what the phone collects. */
  stopping: string;
  /** What stays, and why. */
  stays: string[];
  /** Whether stopping changes anything: something to delete, or a switch to turn off. */
  anything: boolean;
  /** Changes when what goes changes: the confirmation's form carries it, so what's deleted is what was listed. */
  fingerprint: string;
}

const count = (db: DB, sql: string, ...params: (string | number)[]): number =>
  db.prepare<(string | number)[], { n: number }>(`SELECT COUNT(*) AS n FROM ${sql}`).get(...params)?.n ?? 0;

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** Removed apps without a parent's allow or block now: a decision keeps its app's row, which says what it's about. */
const REMOVED_APPS = `apps AS a WHERE a.family_id = @family AND a.device_id = ? AND a.present = 0 AND NOT EXISTS (
  SELECT 1 FROM app_decisions d WHERE d.family_id = a.family_id AND d.device_id = a.device_id AND d.package = a.package AND d.state != 'undecided'
    AND d.id = (SELECT MAX(m.id) FROM app_decisions m WHERE m.family_id = a.family_id AND m.device_id = a.device_id AND m.package = a.package))`;

/** A request with the kid's own words: why they asked, or (Phase 5) the name they gave a contact. */
const KID_WORDS = "(reason IS NOT NULL OR (kind = 'contact' AND contact_name IS NOT contact_number))";

/** Requests that stay as they are: waiting for a parent, or a help request no parent has seen. */
const KEPT_REQUEST = "(status = 'pending' OR (kind = 'help' AND seen_at IS NULL AND status IN ('pending', 'withdrawn')))";

function appsKept(db: DB, deviceId: string): Omit<Kept, "fingerprint"> {
  const changes = count(db, "app_events WHERE family_id = @family AND device_id = ?", deviceId);
  const reviews = count(db, "reviews WHERE family_id = @family AND device_id = ?", deviceId);
  const removed = count(db, REMOVED_APPS, deviceId);
  const lists = count(db, "snapshots WHERE family_id = @family AND device_id = ?", deviceId);
  const present = count(db, "apps WHERE family_id = @family AND device_id = ? AND present = 1", deviceId);
  const goes = [
    ...(changes ? [`${plural(changes, "app change")} (installs, updates and removals)`] : []),
    ...(reviews ? [`${plural(reviews, "review")} of apps, with their notes`] : []),
    ...(removed ? [`${plural(removed, "app")} that ${removed === 1 ? "isn't" : "aren't"} on the phone any more`] : []),
    ...(lists ? [`the record of ${plural(lists, "app list")} the phone sent (when, and how many apps)`] : []),
  ];
  return {
    category: "apps",
    title: COLLECTED_TITLES.apps,
    goes,
    stopping: "Belay on the phone keeps sending its app list and its app changes while it's on the phone: its rules work from them. What's kept now goes.",
    stays: [
      `The ${plural(present, "app")} on the phone now, and your allow and block decisions. New app changes arrive as they happen.`,
    ],
    anything: goes.length > 0,
  };
}

function screenTimeKept(db: DB, deviceId: string): Omit<Kept, "fingerprint"> {
  const days = count(db, "usage_days WHERE family_id = @family AND device_id = ?", deviceId);
  const phone = phoneRules(db, deviceId);
  const rules = phone.rules.limits.length + phone.rules.schedules.length;
  return {
    category: "screen_time",
    title: COLLECTED_TITLES.screen_time,
    goes: days ? [`${plural(days, "day")} of screen time: minutes in each app, opens, the hours the phone was used, and unlocks`] : [],
    stopping: phone.settings.measure ? "Measuring turns off: the phone stops sending how long apps are used." : "Measuring is off: the phone doesn't send how long apps are used.",
    stays: rules
      ? [
          `This phone's ${plural(phone.rules.limits.length, "time limit")} and ${plural(phone.rules.schedules.length, "schedule")}: while it has them, its check-ins still say whether each limit is used up today and which schedule is on (Off belay has none).`,
        ]
      : [],
    anything: days > 0 || phone.settings.measure,
  };
}

function locationKept(db: DB, deviceId: string): Omit<Kept, "fingerprint"> {
  const fixes = count(db, "fixes WHERE family_id = @family AND device_id = ?", deviceId);
  const events = count(db, "place_events WHERE family_id = @family AND device_id = ?", deviceId);
  const places = listPlaces(db, deviceId);
  const checks = count(db, "commands WHERE family_id = @family AND device_id = ? AND kind = 'locate_now'", deviceId);
  const s = locationSettings(db, deviceId);
  const on = s !== null && (s.mode !== "off" || s.keepOn || s.lost !== null);
  const goes = [
    ...(fixes ? [`${plural(fixes, "fix", "fixes")} (where the phone was), including any shared with a help request`] : []),
    ...(events ? [plural(events, "arrival or departure", "arrivals and departures")] : []),
    ...(places.length ? [`${plural(places.length, "place")}: ${places.map((p) => p.name).join(", ")}`] : []),
    ...(checks ? [`the record of ${plural(checks, "check")} of where the phone was`] : []),
  ];
  return {
    category: "location",
    title: COLLECTED_TITLES.location,
    goes,
    stopping: on
      ? "Location turns off, with lost mode and keeping location on: Belay stops taking fixes, and gives up the location permission."
      : "Location is off: Belay takes no fixes.",
    stays: ["A help request still carries where the phone is if the kid chooses to share it, once, as it always can."],
    anything: goes.length > 0 || on,
  };
}

function callsKept(db: DB, deviceId: string): Omit<Kept, "fingerprint"> {
  const records = count(db, "call_records WHERE family_id = @family AND device_id = ?", deviceId);
  const s = callSettings(db, deviceId);
  const rules = listContacts(db, deviceId).length + listNumbers(db, deviceId, "private").length + listNumbers(db, deviceId, "blocked").length;
  return {
    category: "calls",
    title: COLLECTED_TITLES.calls,
    goes: records ? [`${plural(records, "call record")}: who called whom, when, for how long, and what happened`] : [],
    stopping: s?.log
      ? "Recording calls turns off: the phone stops sending who calls and who is called."
      : "Calls aren't recorded: the phone doesn't send who calls and who is called.",
    stays: [
      ...(s?.enabled ? ["Calls stay on, with their rules: Belay as the phone app still decides who rings."] : []),
      ...(rules ? ["The contacts, and the private and blocked numbers: they're this phone's rules."] : []),
    ],
    anything: records > 0 || s?.log === true,
  };
}

function textAlertsKept(db: DB, deviceId: string): Omit<Kept, "fingerprint"> {
  const { alerts, days } = textsKept(db, deviceId);
  const on = textSettings(db, deviceId)?.enabled === true;
  const goes = [
    ...(alerts ? [`${plural(alerts, "text alert")}: the kind of possible danger, with whom and when, and any message kept with one`] : []),
    ...(days ? [`${plural(days, "day")} of text counts: how many texts the kid sent and got with each contact or number`] : []),
  ];
  return {
    category: "text_alerts",
    title: COLLECTED_TITLES.text_alerts,
    goes,
    stopping: on
      ? "Texts turn off: Belay stops reading texts on the phone, and gives up permission to read them."
      : "Texts are off: Belay doesn't read texts on the phone.",
    stays: on ? ["Google Messages stays the texting app: texting works as it did."] : [],
    anything: goes.length > 0 || on,
  };
}

function networkKept(db: DB, deviceId: string): Omit<Kept, "fingerprint"> {
  const days = count(db, "network_days WHERE family_id = @family AND device_id = ?", deviceId);
  const on = networkSettings(db, deviceId)?.enabled === true;
  const privateSites = count(db, "network_private_domains WHERE family_id = @family AND device_id = ?", deviceId);
  return {
    category: "network",
    title: COLLECTED_TITLES.network,
    goes: days ? [`${plural(days, "day")} of network activity: which websites and online services each app looked up, and how many times`] : [],
    stopping: on
      ? "Network logging turns off: the phone stops noting which websites and services its apps look up."
      : "Network logging is off: the phone doesn't note which websites and services its apps look up.",
    stays: privateSites ? ["The private websites, which network logging never notes: they're this phone's rules."] : [],
    anything: days > 0 || on,
  };
}

function mobileDataKept(db: DB, deviceId: string): Omit<Kept, "fingerprint"> {
  const days = count(db, "mobile_data_days WHERE family_id = @family AND device_id = ?", deviceId);
  const on = mobileDataSettings(db, deviceId)?.measure === true;
  const wifiOnly = wifiOnlyPackages(db, deviceId).length;
  return {
    category: "mobile_data",
    title: COLLECTED_TITLES.mobile_data,
    goes: days ? [`${plural(days, "day")} of mobile data use: how much mobile data each app used, and how much the phone used on Wi-Fi`] : [],
    stopping: on
      ? "Measuring mobile data turns off: the phone stops sending how much mobile data each app uses."
      : "Measuring mobile data is off: the phone doesn't send how much mobile data apps use.",
    stays: wifiOnly
      ? [`The ${plural(wifiOnly, "Wi-Fi-only app")}: ${wifiOnly === 1 ? "it's one of this phone's rules, and collects" : "they're this phone's rules, and collect"} nothing.`]
      : [],
    anything: days > 0 || on,
  };
}

function requestsKept(db: DB, deviceId: string, now: number): Omit<Kept, "fingerprint"> {
  const recent = now - PHONE_KEEPS_REQUESTS_MS;
  const closed = `requests WHERE family_id = @family AND device_id = ? AND NOT ${KEPT_REQUEST}`;
  const words = count(db, `${closed} AND ${KID_WORDS}`, deviceId);
  const notes = count(db, `${closed} AND note IS NOT NULL`, deviceId);
  const old = count(db, `${closed} AND received_at < ? AND asked_at < ?`, deviceId, recent, recent);
  const bare = count(db, `${closed} AND (received_at >= ? OR asked_at >= ?)`, deviceId, recent, recent);
  const shared = count(db, `fixes WHERE family_id = @family AND device_id = ? AND reason = 'help' AND request_id IN (SELECT id FROM ${closed})`, deviceId, deviceId);
  const waiting = count(db, `requests WHERE family_id = @family AND device_id = ? AND ${KEPT_REQUEST}`, deviceId);
  const goes = [
    ...(words ? [`what the kid wrote in ${plural(words, "request")}`] : []),
    ...(notes ? [`your notes on ${plural(notes, "answer")} (they go from the kid's phone too)`] : []),
    ...(shared ? [`where the phone was, shared with ${plural(shared, "help request")}`] : []),
    ...(old ? [`${plural(old, "request")} from more than 60 days ago, entirely`] : []),
  ];
  return {
    category: "requests",
    title: COLLECTED_TITLES.requests,
    goes,
    stopping: "The kid can always ask for things, so new requests still reach you, and \"I need help\" always does.",
    stays: [
      ...(waiting ? [`${plural(waiting, "request")} waiting for you (or a help request nobody has seen), as ${waiting === 1 ? "it is" : "they are"}.`] : []),
      ...(bare
        ? [`For ${plural(bare, "request")} of the last 60 days, that the kid asked (for which app, or what) and your answer, without anyone's words: the kid's phone keeps its own list that long, and still shows your answers.`]
        : []),
    ],
    anything: goes.length > 0,
  };
}

const fingerprintOf = (kept: Omit<Kept, "fingerprint">): string =>
  createHash("sha256").update(JSON.stringify([kept.category, kept.goes, kept.stopping])).digest("base64url").slice(0, 22);

/** What the server keeps about the phone in one category, and what stopping it would do. */
export function keptFor(db: DB, deviceId: string, category: Collected, now: number): Kept {
  const kept =
    category === "apps"
      ? appsKept(db, deviceId)
      : category === "screen_time"
        ? screenTimeKept(db, deviceId)
        : category === "location"
          ? locationKept(db, deviceId)
          : category === "calls"
            ? callsKept(db, deviceId)
            : category === "text_alerts"
              ? textAlertsKept(db, deviceId)
              : category === "network"
                ? networkKept(db, deviceId)
                : category === "mobile_data"
                  ? mobileDataKept(db, deviceId)
                  : requestsKept(db, deviceId, now);
  return { ...kept, fingerprint: fingerprintOf(kept) };
}

/** Every category, for the phone's page. */
export function keptAbout(db: DB, deviceId: string, now: number): Kept[] {
  return COLLECTED.map((category) => keptFor(db, deviceId, category, now));
}

export const isCollected = (value: string): value is Collected => (COLLECTED as readonly string[]).includes(value);

/** The rows it deleted (or erased), by kind, for the activity log. */
export type Deleted = Record<string, number>;

function deleteApps(db: DB, deviceId: string): Deleted {
  return {
    app_changes: db.prepare("DELETE FROM app_events WHERE app_events.family_id = @family AND device_id = ?").run(deviceId).changes,
    reviews: db.prepare("DELETE FROM reviews WHERE reviews.family_id = @family AND device_id = ?").run(deviceId).changes,
    removed_apps: db.prepare(`DELETE FROM ${REMOVED_APPS}`).run(deviceId).changes,
    app_lists: db.prepare("DELETE FROM snapshots WHERE snapshots.family_id = @family AND device_id = ?").run(deviceId).changes,
  };
}

function deleteScreenTime(db: DB, deviceId: string): Deleted {
  // usage_apps goes with its day.
  return { days: db.prepare("DELETE FROM usage_days WHERE usage_days.family_id = @family AND device_id = ?").run(deviceId).changes };
}

function deleteLocation(db: DB, deviceId: string): Deleted {
  return {
    fixes: db.prepare("DELETE FROM fixes WHERE fixes.family_id = @family AND device_id = ?").run(deviceId).changes,
    place_events: db.prepare("DELETE FROM place_events WHERE place_events.family_id = @family AND device_id = ?").run(deviceId).changes,
    places: db.prepare("DELETE FROM places WHERE places.family_id = @family AND device_id = ?").run(deviceId).changes,
    checks: db.prepare("DELETE FROM commands WHERE commands.family_id = @family AND device_id = ? AND kind = 'locate_now'").run(deviceId).changes,
  };
}

function deleteCalls(db: DB, deviceId: string): Deleted {
  return { call_records: db.prepare("DELETE FROM call_records WHERE call_records.family_id = @family AND device_id = ?").run(deviceId).changes };
}

function deleteTexts(db: DB, deviceId: string): Deleted {
  return {
    text_alerts: db.prepare("DELETE FROM text_alerts WHERE text_alerts.family_id = @family AND device_id = ?").run(deviceId).changes,
    text_counts: db.prepare("DELETE FROM text_stats WHERE text_stats.family_id = @family AND device_id = ?").run(deviceId).changes,
  };
}

function deleteNetwork(db: DB, deviceId: string): Deleted {
  // network_lookups go with their day.
  return { network_days: db.prepare("DELETE FROM network_days WHERE network_days.family_id = @family AND device_id = ?").run(deviceId).changes };
}

function deleteMobileData(db: DB, deviceId: string): Deleted {
  // mobile_data_apps go with their day.
  return { mobile_data_days: db.prepare("DELETE FROM mobile_data_days WHERE mobile_data_days.family_id = @family AND device_id = ?").run(deviceId).changes };
}

function deleteRequests(db: DB, deviceId: string, now: number): Deleted {
  const recent = now - PHONE_KEEPS_REQUESTS_MS;
  const closed = `family_id = @family AND device_id = ? AND NOT ${KEPT_REQUEST}`;
  const words = count(db, `requests WHERE ${closed} AND ${KID_WORDS}`, deviceId);
  const notes = count(db, `requests WHERE ${closed} AND note IS NOT NULL`, deviceId);
  const shared = db.prepare(`DELETE FROM fixes WHERE fixes.family_id = @family AND device_id = ? AND reason = 'help' AND request_id IN (SELECT id FROM requests WHERE requests.family_id = @family AND ${closed})`).run(deviceId, deviceId).changes;
  const old = db.prepare(`DELETE FROM requests WHERE requests.family_id = @family AND ${closed} AND received_at < ? AND asked_at < ?`).run(deviceId, recent, recent).changes;
  // The rest the kid's phone still shows: a bare record (what was asked, when, and the answer), so
  // it still shows the answer and doesn't offer it as waiting again. A contact request needs a
  // name: its number, which (like an app's package) is what was asked, not the kid's words.
  db.prepare(
    `UPDATE requests SET reason = NULL, note = NULL, contact_name = CASE WHEN kind = 'contact' THEN contact_number ELSE contact_name END WHERE requests.family_id = @family AND ${closed}`,
  ).run(deviceId);
  return { words, notes, shared_fixes: shared, old_requests: old };
}

/**
 * Stops collecting one category on the phone and deletes what's kept of it, in one transaction:
 * the switch first (a change of the phone's rules, logged as itself), then the rows. `fingerprint`
 * is the confirmation's: if what goes changed since the parent looked, nothing happens and the
 * caller shows the list again.
 */
export function stopCollecting(ctx: PolicyContext, deviceId: string, category: Collected, who: Person, fingerprint: string): Changed<{ deleted: Deleted }> {
  if ((who as { kind: string }).kind === "ai") throw new Error("Only a parent stops collecting and deletes a phone's data: an AI app can't");
  const { db, now } = ctx;
  return db.transaction(() => {
    if (keptFor(db, deviceId, category, now).fingerprint !== fingerprint) {
      throw new RuleRefused("Nothing was deleted: what the server keeps changed since you looked. Check the list again.");
    }
    if (category === "screen_time" && phoneRules(db, deviceId).settings.measure) setPhoneSettings(ctx, deviceId, { measure: false }, who);
    if (category === "location") {
      const s = locationSettings(db, deviceId);
      if (s?.lost) setLost(ctx, deviceId, null, who);
      if (s && (s.mode !== "off" || s.keepOn)) setLocation(ctx, deviceId, { mode: "off", keepOn: false }, who);
    }
    if (category === "calls" && callSettings(db, deviceId)?.log) setCalls(ctx, deviceId, { log: false }, who);
    if (category === "text_alerts" && textSettings(db, deviceId)?.enabled) setTexts(ctx, deviceId, { enabled: false }, who);
    if (category === "network" && networkSettings(db, deviceId)?.enabled) setNetworkLog(ctx, deviceId, false, who);
    if (category === "mobile_data" && mobileDataSettings(db, deviceId)?.measure) setMobileDataMeasure(ctx, deviceId, false, who);
    return changePolicy(ctx, deviceId, who, (log) => {
      const deleted =
        category === "apps"
          ? deleteApps(db, deviceId)
          : category === "screen_time"
            ? deleteScreenTime(db, deviceId)
            : category === "location"
              ? deleteLocation(db, deviceId)
              : category === "calls"
                ? deleteCalls(db, deviceId)
                : category === "text_alerts"
                  ? deleteTexts(db, deviceId)
                  : category === "network"
                    ? deleteNetwork(db, deviceId)
                    : category === "mobile_data"
                      ? deleteMobileData(db, deviceId)
                      : deleteRequests(db, deviceId, now);
      log("collection.stopped", { category, deleted });
      return { deleted };
    });
  }).immediate();
}
