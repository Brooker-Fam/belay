/**
 * Phase 4 over MCP (docs/design/phase4-location.md, "MCP"): get_location, locate_now and
 * get_place_events, all under the `location` scope, which is off for every family until a parent
 * turns it on. While it's off, an AI app sees that a phone has location on (get_policy says so),
 * never a fix or a place event. change_location proposes a change to how the phone shares where it
 * is, keeping location on, the places or lost mode: each decides what Belay collects, so each is a
 * parent's to approve (mcp/parts.ts), never applied by an AI app; the places and lost mode's words
 * need the scope. The places' names are the family's words: they're under `untrusted`, and so is
 * every sentence that holds one. Every call is in the activity log; a check is a command the kid's
 * phone shows a notice for, naming the AI app.
 */
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";
import { audit } from "../audit.js";
import type { Deps } from "../deps.js";
import { LOCATE_NOW_MS } from "../family/commands.js";
import { type DeviceRow, findDeviceByName, listDevices } from "../family/devices.js";
import { locateNow } from "../family/location/changes.js";
import { describeFix, distanceWords } from "../family/location/describe.js";
import { checkOutcome, latestFix, listPlaceEvents } from "../family/location/fixes.js";
import { DEFAULT_LOCATION, type FixView, LOCATION_LIMITS, type LocationSettings, listPlaces, locationSettings } from "../family/location/store.js";
import { placeProblem } from "../family/location/changes.js";
import type { LocationPart } from "../family/parts/location.js";
import { type Changer, type PolicyContext, RuleRefused } from "../family/policy.js";
import { AI_PER_HOUR } from "../ratelimit.js";
import { AI_SCOPES, getSettings } from "../settings.js";
import { oneLine } from "../text.js";
import { durations, formatAgo, isoInZone, parseWhen } from "../time.js";
import { aiCounted, aiLimited } from "./limits.js";
import { PROPOSE, applyOrPropose, refusedBy } from "./parts.js";
import type { Caller } from "./server.js";

const READ = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false } as const;

const result = (value: unknown): CallToolResult => ({ content: [{ type: "text", text: JSON.stringify(value) }] });
const refusal = (message: string): CallToolResult => ({ content: [{ type: "text", text: message }], isError: true });

const deviceParam = z.string().min(1).max(100).describe("The phone's name, as list_devices shows it");
const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "a time like 08:00");
const notify = z.array(z.enum(["arrive", "leave"])).max(2);
const placeInput = z.strictObject({
  name: z.string().min(1).max(LOCATION_LIMITS.placeName),
  lat: z.number().min(-90).max(90).optional(),
  lng: z.number().min(-180).max(180).optional(),
  radius_m: z.int().min(LOCATION_LIMITS.minRadius).max(LOCATION_LIMITS.maxRadius).optional(),
  notify: notify.optional().describe("Tell the parents"),
});

/** The most days get_place_events reads at once. */
const MAX_DAYS = 92;

const REASON_WORDS: Record<FixView["reason"], string> = {
  on_demand: "a check: a parent (or you) asked where the phone is",
  periodic: "shared on the schedule the parents set",
  place: "shared on the schedule, sooner because the phone was near the edge of a place",
  lost: "lost mode: the phone shares where it is every 5 minutes",
  help: "the kid shared it with \"I need help\"",
};

/** The mode in words, for any AI app: whether a phone has location on is never hidden. */
export function locationWords(s: LocationSettings | null): string {
  if (!s || s.mode === "off") return s?.lost ? "off, but the phone is in lost mode" : "off: Belay doesn't share where the phone is";
  const lost = s.lost ? "; the phone is in lost mode" : "";
  if (s.mode === "on_demand") return `on demand: Belay shares where the phone is only when a parent checks${lost}`;
  const hours = s.hours ? `, from ${s.hours.start} to ${s.hours.end} in the phone's time` : "";
  return `every ${s.everyMinutes} minutes${hours}, with arrivals and departures for the family's places${lost}`;
}

export function registerLocationTools(server: McpServer, deps: Deps, caller: Caller): void {
  const { db } = caller;
  const ai: Changer = { kind: "ai", parentId: caller.parentId, clientName: caller.clientName };
  const ctx = (): PolicyContext => ({
    db,
    now: deps.now(),
    changed: (id) => {
      deps.waiters.changed(id);
    },
  });
  const tz = () => getSettings(db).timezone;
  const iso = (ms: number | null | undefined) => (ms == null ? null : isoInZone(ms, tz()));
  const offWords = `A parent turned off AI access to location in Belay's settings (it starts off), so this isn't available. You can still see whether a phone has location on, with get_policy. To change it, a parent ticks "${AI_SCOPES.location.split(":")[0] ?? "Location"}" in Settings.`;
  const scopeOff = (): CallToolResult | null => (getSettings(db).aiScopes.location ? null : refusal(offWords));
  const logRead = (what: string, deviceId: string) => {
    audit(db, deps.now(), ai, "ai.read", { deviceId, detail: { what } });
  };
  const phone = (name: string): DeviceRow | CallToolResult => {
    const row = findDeviceByName(db, name);
    if (row) return row;
    const names = listDevices(db, getSettings(db), deps.now()).map((d) => d.name);
    return refusal(names.length ? `No phone is called "${name}". The phones are: ${names.join(", ")}.` : "No phones are enrolled yet.");
  };
  const isRefusal = (v: DeviceRow | CallToolResult): v is CallToolResult => "content" in v;

  /** One fix: when, how old, how accurate, where relative to the family's places (their names untrusted), and the coordinates. */
  const fixEntry = (deviceId: string, fix: FixView) => {
    const now = deps.now();
    const places = listPlaces(db, deviceId);
    const { where, words } = describeFix(fix, places);
    return {
      at: iso(fix.at),
      age: formatAgo(fix.at, now),
      why: REASON_WORDS[fix.reason],
      accuracy_m: fix.accuracyM,
      coordinates: { lat: fix.lat, lng: fix.lng },
      provider: fix.provider === "gps" ? "the phone's GPS" : "Android's combined provider (Google's on a Pixel)",
      ...(fix.mock ? { mock: "Android says an app made this location up: it may not be where the phone is." } : {}),
      ...(where.relation === "none"
        ? { places: "The family hasn't named any places for this phone, so there's nothing to describe it by." }
        : {
            place: where.relation === "at" ? "inside" : "outside every place; nearest",
            ...(where.relation === "from" ? { distance_from_its_center: distanceWords(where.distanceM) } : {}),
            untrusted: { place: where.place.name, ...(words ? { description: words } : {}) },
          }),
    };
  };

  server.registerTool(
    "get_location",
    {
      title: "Where the phone is",
      description:
        "The latest fix a phone sent: when and how long ago, how accurate, where it is relative to the family's places (inside one, or how far from the nearest), and its coordinates. Needs the Location category, which is off until a parent turns it on. It doesn't ask the phone for a new fix: locate_now does.",
      inputSchema: { device: deviceParam },
      annotations: READ,
    },
    ({ device }) => {
      const off = scopeOff();
      if (off) return off;
      const row = phone(device);
      if (isRefusal(row)) return row;
      const s = locationSettings(db, row.id);
      const fix = latestFix(db, row.id);
      logRead("where the phone is", row.id);
      return result({
        phone: row.name,
        location: locationWords(s),
        latest: fix ? fixEntry(row.id, fix) : null,
        ...(fix ? {} : { note: s && s.mode !== "off" ? "The phone hasn't sent a fix that Belay keeps yet." : "Belay has no fix for this phone." }),
        ...(s?.lost ? { lost_mode: { since: iso(s.lost.since), untrusted: { lock_screen_message: s.lost.message, ...(s.lost.number ? { number: s.lost.number } : {}) } } } : {}),
        reminder: "Only a parent changes whether and how the phone shares where it is, its places and lost mode, on the parent page. Where a kid is is private: share it only with the parent who asked.",
      });
    },
  );

  server.registerTool(
    "locate_now",
    {
      title: "Check where the phone is now",
      description:
        `Asks a phone for a fresh fix and waits up to a minute for it. Only while the phone shares where it is when a parent checks (on demand) or periodically, and only with the Location category on. The kid's phone shows a notice for every check, naming you ("Your parent checked where this phone is, using …"), and the activity log has it. Use it only when the parent asks. At most ${AI_PER_HOUR.checks} checks an hour per phone through this connection: past that it says when to try again (get_location still shows the latest fix).`,
      inputSchema: { device: deviceParam },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    },
    async ({ device }, extra) => {
      const off = scopeOff();
      if (off) return off;
      const row = phone(device);
      if (isRefusal(row)) return row;
      if (row.revoked_at !== null) return refusal(`${row.name} is disconnected, so it can't answer.`);
      const s = locationSettings(db, row.id);
      if (!s || s.mode === "off") {
        return refusal(`Location is off for ${row.name}, so it doesn't answer a check. Only a parent turns it on; change_location can propose it.`);
      }
      const limited = aiLimited(deps, caller, "locate_now", row);
      if (limited) return limited;
      let command: string;
      try {
        command = locateNow(ctx(), row.id, ai).result.command;
      } catch (error) {
        if (error instanceof RuleRefused) return refusal(error.message);
        throw error;
      }
      // Counted as soon as the check is sent, before waiting for its answer: the kid's phone shows it either way.
      caller.receipt?.({ tool: "locate_now", device: row.id, outcome: "recorded" });
      aiCounted(deps, caller, "locate_now", row.id);
      // The phone's answer, either way: its fix, or its word that it couldn't (or got the check too late). Whichever comes first ends the wait.
      // Only this check's answer, or one of a check that took its place in its 2 minutes (the eighth review's K6).
      const answer = () => checkOutcome(db, row.id, command, { withinMs: LOCATE_NOW_MS });
      await deps.fixWaiters.wait(row.id, () => answer() !== null, deps.locateWaitMs, extra.signal);
      const revoked = scopeOff();
      if (revoked) return revoked;
      const outcome = answer();
      const via = oneLine(caller.clientName, 60) || "an AI app";
      const notice = `The kid's phone shows: "Your parent checked where this phone is, using ${via}."`;
      if (outcome?.kind === "failed") {
        return result({
          phone: row.name,
          asked: iso(deps.now()),
          answer: "The phone answered: it couldn't find where it is, so there's no fix. get_location still shows the latest fix Belay has.",
          ...(outcome.problem ? { untrusted: { why_belay_on_the_phone_says: outcome.problem } } : {}),
          kid_notice: notice,
        });
      }
      if (outcome?.kind === "expired") {
        return result({
          phone: row.name,
          asked: iso(deps.now()),
          answer: "The phone answered: it got the check too late, by its own clock, so it didn't check where it is. Check again only if the parent still wants to know.",
          kid_notice: notice,
        });
      }
      if (outcome?.kind !== "fix") {
        return result({
          phone: row.name,
          asked: iso(deps.now()),
          answer: `No fix yet: the phone hasn't answered within ${Math.round(deps.locateWaitMs / 1000)} seconds. It may be offline, or GPS needs longer indoors. The check stays open for 2 minutes; get_location shows the fix if it comes.`,
          kid_notice: notice,
        });
      }
      logRead("where the phone is (a check)", row.id);
      return result({ phone: row.name, answer: "The phone answered.", fix: fixEntry(row.id, outcome.fix), kid_notice: notice });
    },
  );

  server.registerTool(
    "get_place_events",
    {
      title: "Arrivals and departures",
      description:
        "When a phone arrived at or left the family's places, newest first (only while it shares where it is periodically). Times may be a date (2026-11-10, midnight in the family's timezone) or a date and time; the last 7 days by default, at most 92. Needs the Location category.",
      inputSchema: {
        device: deviceParam,
        from: z.string().max(40).optional().describe("Start, like 2026-11-10 or 2026-11-10T15:00. Default: 7 days ago."),
        to: z.string().max(40).optional().describe("End (exclusive). Default: now."),
      },
      annotations: READ,
    },
    ({ device, from, to }) => {
      const off = scopeOff();
      if (off) return off;
      const row = phone(device);
      if (isRefusal(row)) return row;
      const zone = tz();
      const now = deps.now();
      const start = from ? parseWhen(from, zone) : now - 7 * durations.DAY;
      const end = to ? parseWhen(to, zone) : now;
      if (start === null) return refusal("from must be a date like 2026-11-10 or a date and time like 2026-11-10T15:00.");
      if (end === null) return refusal("to must be a date like 2026-11-10 or a date and time like 2026-11-10T15:00.");
      if (end <= start) return refusal("to must be after from.");
      if (end - start > MAX_DAYS * durations.DAY) return refusal(`Ask for at most ${MAX_DAYS} days at a time.`);
      // Up to now: with no `to`, also the few minutes a phone's clock may be ahead (an event's time is never later than that).
      const events = listPlaceEvents(db, row.id, { from: start, ...(to ? { to: end } : {}), limit: 500 });
      logRead(`arrivals and departures from ${iso(start) ?? ""} to ${iso(end) ?? ""}`, row.id);
      const s = locationSettings(db, row.id);
      return result({
        phone: row.name,
        from: iso(start),
        to: iso(end),
        location: locationWords(s),
        events: events.map((e) => ({ when: iso(e.at), event: e.kind === "arrived" ? "arrived" : "left", untrusted: { place: e.placeName } })),
        ...(events.length === 0 ? { note: s?.mode === "periodic" ? "No arrivals or departures in that time." : "Arrivals and departures need the phone to share where it is periodically." } : {}),
      });
    },
  );

  // ── change_location ────────────────────────────────────────────────

  server.registerTool(
    "change_location",
    {
      title: "Change location",
      description:
        "Proposes, for a parent to approve, how a phone shares where it is (on_demand: when a parent checks), and with the Location category, the places and lost mode. Never at once: what Belay collects is a parent's choice.",
      inputSchema: {
        device: deviceParam,
        change: z.strictObject({
          share: z.enum(["off", "on_demand", "periodic"]).optional(),
          every_minutes: z.int().min(LOCATION_LIMITS.minEvery).max(LOCATION_LIMITS.maxEvery).optional(),
          hours: z.strictObject({ start: hhmm, end: hhmm }).nullable().optional().describe("Periodic only then; null: all day"),
          provider: z.enum(["gps", "fused"]).optional(),
          fallback: z.boolean().optional().describe("Combined provider when GPS fails"),
          keep_on: z.boolean().optional(),
          places: z.array(placeInput).max(LOCATION_LIMITS.maxPlaces).optional().describe("Add, or change by name"),
          remove_places: z.array(z.string().min(1).max(LOCATION_LIMITS.placeName)).max(LOCATION_LIMITS.maxPlaces).optional(),
          lost: z
            .strictObject({ message: z.string().min(1).max(LOCATION_LIMITS.lostMessage), number: z.string().min(1).max(LOCATION_LIMITS.lostNumber).nullable() })
            .nullable()
            .optional()
            .describe("Lost mode's lock screen; null: off"),
        }),
        reason: z.string().min(1).max(1000).describe("Why, for the parent"),
      },
      annotations: PROPOSE,
    },
    ({ device, change, reason }) => {
      const row = phone(device);
      if (isRefusal(row)) return row;
      // Before anything looks at the phone's places or lost mode: the same answer whatever they are.
      const needsScope = !!(change.places?.length || change.remove_places?.length || change.lost);
      if (needsScope && scopeOff()) return refusedBy(deps, caller, "change_location", row.id, "category", offWords);
      if (row.revoked_at !== null) return refusal(`${row.name} is disconnected, so Belay can't change anything on it.`);
      const s = locationSettings(db, row.id) ?? { ...DEFAULT_LOCATION, changedAt: 0 };
      const parts: LocationPart[] = [];
      if (change.share !== undefined) parts.push({ what: "mode", from: s.mode, to: change.share });
      if (change.every_minutes !== undefined) parts.push({ what: "every", from: s.everyMinutes, to: change.every_minutes });
      if (change.hours !== undefined) parts.push({ what: "hours", from: s.hours, to: change.hours });
      if (change.provider !== undefined) parts.push({ what: "provider", from: s.provider, to: change.provider });
      if (change.fallback !== undefined) parts.push({ what: "fallback", from: s.fallbackFused, to: change.fallback });
      if (change.keep_on !== undefined) parts.push({ what: "keep_on", from: s.keepOn, to: change.keep_on });
      const places = listPlaces(db, row.id);
      const placeNow = (name: string) => {
        const p = places.find((x) => x.name.toLowerCase() === oneLine(name, LOCATION_LIMITS.placeName).toLowerCase());
        return p ? { name: p.name, lat: p.lat, lng: p.lng, radius_m: p.radiusM, notify: [...p.notify].sort() } : null;
      };
      for (const input of change.places ?? []) {
        const was = placeNow(input.name);
        const lat = input.lat ?? was?.lat;
        const lng = input.lng ?? was?.lng;
        if (lat === undefined || lng === undefined) return refusal(`Nothing changed: a new place needs its center, lat and lng, like 40.10000 and -73.20000.`);
        const to = { name: oneLine(input.name, LOCATION_LIMITS.placeName), lat, lng, radius_m: input.radius_m ?? was?.radius_m ?? 150, notify: [...new Set(input.notify ?? was?.notify ?? [])].sort() };
        const problem = placeProblem({ name: to.name, lat: to.lat, lng: to.lng, radiusM: to.radius_m, notify: to.notify });
        if (problem) return refusal(`Nothing changed. ${problem}`);
        parts.push({ what: "place", name: was?.name ?? to.name, from: was, to });
      }
      for (const name of new Set(change.remove_places)) {
        const was = placeNow(name);
        if (!was) return refusal(`Nothing changed: ${row.name} has no place called ${oneLine(name, LOCATION_LIMITS.placeName)}. get_location lists them.`);
        parts.push({ what: "place", name: was.name, from: was, to: null });
      }
      if (change.lost !== undefined) {
        parts.push({ what: "lost", from: s.lost ? { message: s.lost.message, number: s.lost.number } : null, to: change.lost && { message: oneLine(change.lost.message, LOCATION_LIMITS.lostMessage), number: change.lost.number?.trim() || null } });
      }
      if (!parts.length) return refusal("Nothing to change: say what to change.");
      return applyOrPropose(deps, caller, { tool: "change_location", kind: "location", phone: row, parts, reason });
    },
  );
}
