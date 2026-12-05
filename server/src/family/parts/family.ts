/**
 * The family's settings, as parts (kind `family`, about the whole family): its timezone, when a
 * phone counts as silent, how long each kind of data is kept, the map site, and the family's
 * emergency card. Each is a parent's to approve. What AI apps and the chat may read is never a
 * part: an AI app must never widen its own access, so that stays on the parent page. Only with the
 * Calls category does an AI app propose the emergency card, and it's never told its numbers.
 */
import { z } from "zod";
import { e164 } from "../../device/schemas.js";
import { changeFamilySettings, cleanNumbers } from "../kidside-changes.js";
import { ACTIVITY_DAYS, CALL_DAYS, LOCATION_DAYS, MAP_SITES, MOBILE_DATA_DAYS, NETWORK_DAYS, type SettingsChange, USAGE_MONTHS, getSettings, parentNumbersProblem, type Settings } from "../../settings.js";
import { isValidTimeZone } from "../../time.js";
import { type Area, type Line, type Reader, sees } from "./core.js";

/** How long each kind of data is kept, as Settings has it, in the unit it's kept in. */
export const KEEP = {
  screen_time_months: { range: USAGE_MONTHS, unit: "months", words: "screen time" },
  call_days: { range: CALL_DAYS, unit: "days", words: "call records" },
  network_days: { range: NETWORK_DAYS, unit: "days", words: "network activity" },
  mobile_data_days: { range: MOBILE_DATA_DAYS, unit: "days", words: "mobile data use" },
  activity_days: { range: ACTIVITY_DAYS, unit: "days", words: "the activity log" },
  location_periodic_days: { range: LOCATION_DAYS.periodic, unit: "days", words: "where the phone was, from its regular updates" },
  location_check_days: { range: LOCATION_DAYS.checks, unit: "days", words: "where the phone was when a parent checked" },
  place_event_days: { range: LOCATION_DAYS.placeEvents, unit: "days", words: "arrivals and departures" },
  lost_after_days: { range: LOCATION_DAYS.lostAfter, unit: "days", words: "lost mode's updates, after it ends" },
} as const;
export type KeepKey = keyof typeof KEEP;
const KEEP_KEYS = Object.keys(KEEP) as [KeepKey, ...KeepKey[]];

const card = z.array(z.strictObject({ name: z.string().min(1).max(40), number: e164 })).max(4);

export const FamilyPart = z.discriminatedUnion("what", [
  z.strictObject({ what: z.literal("timezone"), from: z.string(), to: z.string().min(1).max(64) }),
  z.strictObject({ what: z.literal("silent_hours"), from: z.int(), to: z.int().min(1).max(168) }),
  z.strictObject({ what: z.literal("keep"), key: z.enum(KEEP_KEYS), from: z.int(), to: z.int() }),
  z.strictObject({ what: z.literal("map_site"), from: z.string(), to: z.enum(Object.keys(MAP_SITES) as [keyof typeof MAP_SITES]) }),
  z.strictObject({ what: z.literal("parent_numbers"), from: card, to: card }),
]);
export type FamilyPart = z.infer<typeof FamilyPart>;

export function keptNow(s: Settings, key: KeepKey): number {
  switch (key) {
    case "screen_time_months":
      return s.usageMonths;
    case "call_days":
      return s.callDays;
    case "network_days":
      return s.networkDays;
    case "mobile_data_days":
      return s.mobileDataDays;
    case "activity_days":
      return s.activityDays;
    case "location_periodic_days":
      return s.locationDays.periodic;
    case "location_check_days":
      return s.locationDays.checks;
    case "place_event_days":
      return s.locationDays.placeEvents;
    case "lost_after_days":
      return s.locationDays.lostAfter;
  }
}

const cardWords = (list: { name: string; number: string }[]): string => (list.length ? list.map((p) => `${p.name} ${p.number}`).join(", ") : "no numbers");

function line(p: FamilyPart, reader: Reader): Line {
  switch (p.what) {
    case "timezone":
      return { effect: "neither", words: `The family's timezone: ${p.to} (was ${p.from})` };
    case "silent_hours":
      return { effect: "neither", words: `A phone counts as silent after ${p.to} hours without checking in${reader.ai === null ? ` (was ${p.from})` : ""}` };
    case "keep": {
      const k = KEEP[p.key];
      // An AI app reads how long some data is kept, not all: never what it was.
      if (reader.ai !== null) return { effect: "neither", words: `Keep ${k.words} ${p.to} ${k.unit}` };
      return {
        effect: p.to > p.from ? "watches" : "unwatches",
        words: `Keep ${k.words} ${p.to} ${k.unit} (was ${p.from})${p.to < p.from ? ": older ones are deleted at the next clean-up" : ""}`,
      };
    }
    case "map_site":
      return { effect: "neither", words: `"Open in a map" goes to ${MAP_SITES[p.to]}` };
    case "parent_numbers":
      if (reader.ai !== null || !sees(reader, "calls")) return { effect: "access", words: "A change to the family's emergency card" };
      return { effect: "access", words: `The family's emergency card, numbers that always ring on each phone without its own: ${cardWords(p.to)} (was ${cardWords(p.from)})` };
  }
}

/** What's wrong with a part, in the parent page's words, or null. */
export function familyProblem(p: FamilyPart): string | null {
  switch (p.what) {
    case "timezone":
      return isValidTimeZone(p.to) ? null : `${p.to} isn't a timezone Belay knows: use a name like America/Toronto.`;
    case "keep": {
      const k = KEEP[p.key];
      return Number.isInteger(p.to) && p.to >= k.range.min && p.to <= k.range.max ? null : `Keep ${k.words} ${k.range.min} to ${k.range.max} ${k.unit}.`;
    }
    case "parent_numbers":
      return parentNumbersProblem(cleanNumbers(p.to));
    default:
      return null;
  }
}

function now(s: Settings, p: FamilyPart): unknown {
  switch (p.what) {
    case "timezone":
      return s.timezone;
    case "silent_hours":
      return s.silentHours;
    case "keep":
      return keptNow(s, p.key);
    case "map_site":
      return s.mapSite;
    case "parent_numbers":
      return s.parentNumbers.map((n) => ({ name: n.name, number: n.number }));
  }
}

export const familyArea: Area<FamilyPart> = {
  kind: "family",
  family: true,
  part: FamilyPart,
  lines: (_db, _deviceId, p, reader) => [line(p, reader)],
  subject: (_db, _deviceId, p) =>
    p.what === "keep" ? `how long ${KEEP[p.key].words} is kept` : { timezone: "the family's timezone", silent_hours: "when a phone counts as silent", map_site: "the map site", parent_numbers: "the family's emergency card" }[p.what],
  now: (db, _deviceId, p) => now(getSettings(db), p),
  blocked: (_db, _deviceId, p) => familyProblem(p),
  // An AI app reads the family's timezone (list_devices), not the rest: what it's told about them is the same whatever they are.
  quiet: (p) => p.what !== "timezone",
  apply(ctx, _deviceId, parts, who) {
    if (who.kind === "ai") throw new Error("An AI app only proposes a change to the family's settings");
    const change: SettingsChange = {};
    const location: NonNullable<SettingsChange["locationDays"]> = {};
    for (const p of parts) {
      if (p.what === "timezone") change.timezone = p.to;
      if (p.what === "silent_hours") change.silentHours = p.to;
      if (p.what === "map_site") change.mapSite = p.to;
      if (p.what === "parent_numbers") change.parentNumbers = p.to;
      if (p.what === "keep") {
        if (p.key === "screen_time_months") change.usageMonths = p.to;
        if (p.key === "call_days") change.callDays = p.to;
        if (p.key === "network_days") change.networkDays = p.to;
        if (p.key === "mobile_data_days") change.mobileDataDays = p.to;
        if (p.key === "activity_days") change.activityDays = p.to;
        if (p.key === "location_periodic_days") location.periodic = p.to;
        if (p.key === "location_check_days") location.checks = p.to;
        if (p.key === "place_event_days") location.placeEvents = p.to;
        if (p.key === "lost_after_days") location.lostAfter = p.to;
      }
    }
    if (Object.keys(location).length) change.locationDays = location;
    changeFamilySettings(ctx, change, who);
    return {};
  },
};
