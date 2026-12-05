/**
 * Phase 4's location settings, as parts (kind `location`): whether and how often the phone shares
 * where it is, its hours, the provider, keeping location on, the places, and lost mode. Each
 * decides what Belay collects, so each is a parent's to approve, never applied by an AI app. An AI
 * app reads whether a phone shares where it is and whether it's in lost mode with every category
 * off; a place, and lost mode's words, only with the Location category.
 */
import { z } from "zod";
import type { DB } from "../../db.js";
import { setLocation, setLost, savePlace, removePlace, MODE_WORDS, type LocationChange } from "../location/changes.js";
import { DEFAULT_LOCATION, LOCATION_LIMITS, listPlaces, locationSettings } from "../location/store.js";
import { type Area, type Line, type Reader, onOff, sees } from "./core.js";

const clock = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const mode = z.enum(["off", "on_demand", "periodic"]);
const placeData = z.strictObject({
  name: z.string().min(1).max(LOCATION_LIMITS.placeName),
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
  radius_m: z.int().min(LOCATION_LIMITS.minRadius).max(LOCATION_LIMITS.maxRadius),
  notify: z.array(z.enum(["arrive", "leave"])).max(2),
});
type PlaceData = z.infer<typeof placeData>;
const lostData = z.strictObject({ message: z.string().min(1).max(LOCATION_LIMITS.lostMessage), number: z.string().max(LOCATION_LIMITS.lostNumber).nullable() });

export const LocationPart = z.discriminatedUnion("what", [
  z.strictObject({ what: z.literal("mode"), from: mode, to: mode }),
  z.strictObject({ what: z.literal("every"), from: z.int(), to: z.int().min(LOCATION_LIMITS.minEvery).max(LOCATION_LIMITS.maxEvery) }),
  z.strictObject({ what: z.literal("hours"), from: z.strictObject({ start: clock, end: clock }).nullable(), to: z.strictObject({ start: clock, end: clock }).nullable() }),
  z.strictObject({ what: z.literal("provider"), from: z.enum(["gps", "fused"]), to: z.enum(["gps", "fused"]) }),
  z.strictObject({ what: z.literal("fallback"), from: z.boolean(), to: z.boolean() }),
  z.strictObject({ what: z.literal("keep_on"), from: z.boolean(), to: z.boolean() }),
  /** A place by its name when it was proposed: added (from null), changed, or removed (to null). */
  z.strictObject({ what: z.literal("place"), name: z.string().min(1).max(LOCATION_LIMITS.placeName), from: placeData.nullable(), to: placeData.nullable() }),
  z.strictObject({ what: z.literal("lost"), from: lostData.nullable(), to: lostData.nullable() }),
]);
export type LocationPart = z.infer<typeof LocationPart>;

const RANK = { off: 0, on_demand: 1, periodic: 2 } as const;
const notifyWords = (n: PlaceData["notify"]): string => (n.length === 2 ? "tell you on arriving and leaving" : n[0] === "arrive" ? "tell you on arriving" : n[0] === "leave" ? "tell you on leaving" : "no notices");
const placeWords = (p: PlaceData): string => `${p.name}, within ${p.radius_m} m of ${p.lat.toFixed(5)}, ${p.lng.toFixed(5)}: ${notifyWords(p.notify)}`;

function line(p: LocationPart, reader: Reader): Line {
  switch (p.what) {
    case "mode":
      return { effect: RANK[p.to] > RANK[p.from] ? "watches" : "unwatches", words: `Share where the phone is: ${MODE_WORDS[p.to]} (was ${MODE_WORDS[p.from]})` };
    case "every":
      return { effect: p.to < p.from ? "watches" : "unwatches", words: `Share where the phone is every ${p.to} minutes (was every ${p.from})` };
    case "hours":
      return p.to === null
        ? { effect: "watches", words: "Share where the phone is all day" }
        : { effect: p.from === null ? "unwatches" : "neither", words: `Share where the phone is only from ${p.to.start} to ${p.to.end}, the phone's time` };
    case "provider":
      return { effect: "neither", words: p.to === "gps" ? "Find where the phone is with GPS only" : "Find where the phone is with Android's combined provider (GPS, Wi-Fi and cell towers)" };
    case "fallback":
      return { effect: "neither", words: `When GPS can't find the phone, try Android's combined provider: ${onOff(p.to)}` };
    case "keep_on":
      return p.to ? { effect: "watches", words: "Keep location on: the kid can't turn it off" } : { effect: "unwatches", words: "Stop keeping location on: the kid can turn it off" };
    case "place":
      if (!sees(reader, "location")) return { effect: p.to === null ? "unwatches" : p.from === null ? "watches" : "neither", words: "A change to the places" };
      if (p.to === null) return { effect: "unwatches", words: `Remove the place ${p.name}` };
      return p.from === null ? { effect: "watches", words: `Add the place ${placeWords(p.to)}` } : { effect: "neither", words: `Change the place ${p.name} to ${placeWords(p.to)}` };
    case "lost":
      if (p.to === null) return { effect: "unwatches", words: "Turn lost mode off" };
      if (!sees(reader, "location")) return { effect: "watches", words: p.from === null ? "Turn lost mode on" : "Change lost mode's lock screen" };
      return {
        effect: "watches",
        words: `${p.from === null ? "Turn lost mode on" : "Change lost mode"}: the lock screen says "${p.to.message}${p.to.number ? ` ${p.to.number}` : ""}", and the phone shares where it is often`,
      };
  }
}

function settingsNow(db: DB, deviceId: string) {
  return locationSettings(db, deviceId) ?? { ...DEFAULT_LOCATION, changedAt: 0 };
}

const placeNow = (db: DB, deviceId: string, name: string): PlaceData | null => {
  const place = listPlaces(db, deviceId).find((x) => x.name.toLowerCase() === name.toLowerCase());
  return place ? { name: place.name, lat: place.lat, lng: place.lng, radius_m: place.radiusM, notify: [...place.notify].sort() } : null;
};

function now(db: DB, deviceId: string, p: LocationPart): unknown {
  const s = settingsNow(db, deviceId);
  switch (p.what) {
    case "mode":
      return s.mode;
    case "every":
      return s.everyMinutes;
    case "hours":
      return s.hours;
    case "provider":
      return s.provider;
    case "fallback":
      return s.fallbackFused;
    case "keep_on":
      return s.keepOn;
    case "place":
      return placeNow(db, deviceId, p.name);
    case "lost":
      return s.lost ? { message: s.lost.message, number: s.lost.number } : null;
  }
}

export const locationArea: Area<LocationPart> = {
  kind: "location",
  family: false,
  part: LocationPart,
  lines: (_db, _deviceId, p, reader) => [line(p, reader)],
  subject: (_db, _deviceId, p) =>
    p.what === "place" ? `the place ${p.name}` : p.what === "lost" ? "lost mode" : p.what === "keep_on" ? "keeping location on" : "where the phone shares its location",
  now: (db, deviceId, p) => now(db, deviceId ?? "", p),
  // An AI app reads whether and how often a phone shares where it is, and keeping it on, never how it finds it.
  quiet: (p) => p.what === "provider" || p.what === "fallback",
  apply(ctx, deviceId, parts, who) {
    const id = deviceId ?? "";
    if (who.kind === "ai") throw new Error("An AI app only proposes a change to location");
    const change: LocationChange = {};
    for (const p of parts) {
      if (p.what === "mode") change.mode = p.to;
      if (p.what === "every") change.everyMinutes = p.to;
      if (p.what === "hours") change.hours = p.to;
      if (p.what === "provider") change.provider = p.to;
      if (p.what === "fallback") change.fallbackFused = p.to;
      if (p.what === "keep_on") change.keepOn = p.to;
    }
    if (Object.keys(change).length) setLocation(ctx, id, change, who);
    for (const p of parts) {
      if (p.what === "place") {
        const existing = listPlaces(ctx.db, id).find((x) => x.name.toLowerCase() === p.name.toLowerCase());
        if (p.to === null) {
          if (existing) removePlace(ctx, id, existing.id, who);
        } else {
          savePlace(ctx, id, { ...(existing ? { id: existing.id } : {}), name: p.to.name, lat: p.to.lat, lng: p.to.lng, radiusM: p.to.radius_m, notify: p.to.notify }, who);
        }
      }
      if (p.what === "lost") setLost(ctx, id, p.to, who);
    }
    return {};
  },
};
