/**
 * A phone's other settings, as parts (kind `phone`): its name, whether new apps wait for a parent,
 * the locked settings (never factory reset or debugging: hardening is the parent page's alone),
 * the message on blocked-app screens, measuring screen time with its zone and when days start,
 * extra time today, the family agreement, blocks of apps the phone never reported, measuring
 * mobile data, and stopping a kind of data (which deletes what's kept of it). New apps waiting for
 * a parent again, and a lock on a setting protection locks, tighten: an AI app applies those
 * itself. The rest is a parent's to approve.
 */
import { z } from "zod";
import { audit } from "../../audit.js";
import type { DB } from "../../db.js";
import { packageName } from "../../device/schemas.js";
import { COLLECTED, COLLECTED_TITLES, keptFor, stopCollecting } from "../collection.js";
import { getDevice, nameTaken, renameDevice } from "../devices.js";
import { setMobileDataMeasure } from "../mobiledata/changes.js";
import { mobileDataSettings } from "../mobiledata/store.js";
import {
  LIMITS,
  LOCK_RESTRICTIONS,
  RESTRICTION_NAMES,
  SAFE_RESTRICTIONS,
  clearPreDecisions,
  getRules,
  preDecisions,
  setNewApps,
  setRestrictions,
  setSupportMessage,
} from "../policy.js";
import { AGREEMENT_LIMITS, currentAgreement, cleanSections } from "../screentime/agreement.js";
import { giveExtraTime, saveAgreement, setPhoneSettings } from "../screentime/changes.js";
import { extraSince, phoneDay, phoneRules } from "../screentime/rules.js";
import { getSettings } from "../../settings.js";
import { oneLine } from "../../text.js";
import { isValidTimeZone } from "../../time.js";
import { type Area, type Line, type Reader, sees } from "./core.js";

/** A phone's name: as the parent page takes it. */
export const PHONE_NAME_MAX = 60;

/** A zone screen time's days may follow, as the parent page takes it: the phone's own, or a time zone. */
export const screenTimeZone = (zone: string): boolean => zone === "phone" || isValidTimeZone(zone);

export const LOCKABLE = [...SAFE_RESTRICTIONS, ...LOCK_RESTRICTIONS] as const;
const clock = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const section = z.strictObject({ title: z.string().max(AGREEMENT_LIMITS.title), text: z.string().max(AGREEMENT_LIMITS.text) });

export const PhonePart = z.discriminatedUnion("what", [
  z.strictObject({ what: z.literal("name"), from: z.string(), to: z.string().min(1).max(PHONE_NAME_MAX) }),
  z.strictObject({ what: z.literal("new_apps"), from: z.enum(["ask", "allow"]), to: z.enum(["ask", "allow"]) }),
  z.strictObject({ what: z.literal("lock"), restriction: z.enum(LOCKABLE), from: z.boolean(), to: z.boolean() }),
  z.strictObject({ what: z.literal("blocked_message"), from: z.string().nullable(), to: z.string().max(LIMITS.supportMessage).nullable() }),
  z.strictObject({ what: z.literal("measure_screen_time"), from: z.boolean(), to: z.boolean() }),
  z.strictObject({ what: z.literal("screen_time_zone"), from: z.string(), to: z.string().min(1).max(64) }),
  z.strictObject({ what: z.literal("day_starts"), from: z.string(), to: clock }),
  /** Extra time for one of the phone's limits ("*": every one) on the phone's day `day`: `from` is what was given that day already. */
  z.strictObject({ what: z.literal("extra_time"), limit: z.string().min(1).max(100), limit_name: z.string().max(200), minutes: z.int().min(1).max(240), day: z.string(), from: z.int(), to: z.int() }),
  /** A new version of the agreement (`from`: the one it replaces, by its number). */
  z.strictObject({ what: z.literal("agreement"), from: z.int().nullable(), to: z.array(section).min(1).max(AGREEMENT_LIMITS.sections) }),
  /** A block (or allow) of an app the phone never reported, cleared. */
  z.strictObject({ what: z.literal("before_install"), package: packageName, from: z.enum(["blocked", "allowed"]), to: z.null() }),
  z.strictObject({ what: z.literal("measure_mobile_data"), from: z.boolean(), to: z.boolean() }),
  /** Stop collecting a kind of data and delete what's kept: `from` is whether anything was kept or collected. */
  z.strictObject({ what: z.literal("stop_collecting"), category: z.enum(COLLECTED), from: z.boolean(), to: z.literal(false) }),
]);
export type PhonePart = z.infer<typeof PhonePart>;

const lower = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);

function lines(db: DB, deviceId: string, p: PhonePart, reader: Reader): Line[] {
  switch (p.what) {
    case "name":
      return [{ effect: "neither", words: `Rename the phone ${p.to} (was ${p.from})` }];
    case "new_apps":
      return p.to === "ask"
        ? [{ effect: "tightens", words: "New apps wait for a parent again (the apps installed meanwhile keep running)" }]
        : [{ effect: "loosens", words: "Let new apps run without asking" }];
    case "lock":
      if (!p.to) return [{ effect: "loosens", words: `Unlock ${lower(RESTRICTION_NAMES[p.restriction])}` }];
      // Each of these needs something done first, or it locks the family out of it: a parent checks.
      if (p.restriction === "modify_accounts") return [{ effect: "neither", words: "Lock adding or removing accounts: add your own Google account to the phone first" }];
      if (p.restriction === "sim") return [{ effect: "neither", words: "Lock adding or downloading eSIMs: activate the phone's line first" }];
      return [{ effect: "tightens", words: `Lock ${lower(RESTRICTION_NAMES[p.restriction])}` }];
    case "blocked_message":
      return [{ effect: "neither", words: p.to === null ? "No message on blocked-app screens" : `The message on blocked-app screens, which the kid reads: "${p.to}"` }];
    case "measure_screen_time":
      return [p.to ? { effect: "watches", words: "Measure screen time: the phone sends how long apps are used" } : { effect: "unwatches", words: "Stop measuring screen time" }];
    case "screen_time_zone":
      return [{ effect: "neither", words: `Screen time's days follow ${p.to === "phone" ? "the phone's own time zone" : p.to} (was ${p.from === "phone" ? "the phone's own" : p.from})` }];
    case "day_starts":
      return [{ effect: "neither", words: `Screen time's days start at ${p.to} (was ${p.from})` }];
    case "extra_time":
      return [{ effect: "loosens", words: `${p.minutes} minutes of extra time on ${p.day} for ${p.limit === "*" ? "every limit" : p.limit_name}` }];
    case "agreement":
      if (!sees(reader, "agreement")) return [{ effect: "neither", words: "A new family agreement" }];
      return [
        { effect: "neither", words: `A new family agreement, for the kid to agree to: ${p.to.map((s, i) => `${i + 1}. ${s.title}${s.text ? `: ${s.text}` : ""}`).join(" ")}` },
      ];
    case "before_install":
      if (!sees(reader, "apps")) return [{ effect: p.from === "blocked" ? "loosens" : "neither", words: "Clear the rule of an app the phone never reported" }];
      return [{ effect: p.from === "blocked" ? "loosens" : "neither", words: `Clear the ${p.from === "blocked" ? "block" : "allow"} of ${p.package}, which isn't on the phone` }];
    case "measure_mobile_data":
      return [p.to ? { effect: "watches", words: "Measure mobile data: the phone sends how much each app uses" } : { effect: "unwatches", words: "Stop measuring mobile data" }];
    case "stop_collecting": {
      const title = COLLECTED_TITLES[p.category];
      if (reader.ai !== null) return [{ effect: "unwatches", words: `Stop collecting ${lower(title)}, and delete what's kept of it` }];
      const kept = keptFor(db, deviceId, p.category, reader.now);
      return [
        {
          effect: "unwatches",
          words: `Stop collecting ${lower(title)}: ${kept.stopping}${kept.goes.length ? ` Deletes now: ${kept.goes.join("; ")}` : " Nothing is kept to delete."}`,
        },
      ];
    }
  }
}

function now(db: DB, deviceId: string, p: PhonePart, at: number): unknown {
  switch (p.what) {
    case "name":
      return db.prepare<[string], { name: string }>("SELECT name FROM devices WHERE devices.family_id = @family AND id = ?").get(deviceId)?.name ?? null;
    case "new_apps":
      return getRules(db, deviceId).newApps;
    case "lock":
      return getRules(db, deviceId).restrictions[p.restriction];
    case "blocked_message":
      return getRules(db, deviceId).supportMessage;
    case "measure_screen_time":
      return phoneRules(db, deviceId).settings.measure;
    case "screen_time_zone":
      return phoneRules(db, deviceId).settings.zone;
    case "day_starts":
      return phoneRules(db, deviceId).settings.day_starts;
    case "extra_time":
      return extraSince(db, deviceId, p.day)
        .filter((e) => e.day === p.day && e.limit_id === p.limit)
        .reduce((n, e) => n + e.minutes, 0);
    case "agreement":
      return currentAgreement(db, deviceId)?.version ?? null;
    case "before_install":
      return preDecisions(db, deviceId).find((d) => d.package === p.package)?.state ?? null;
    case "measure_mobile_data":
      return mobileDataSettings(db, deviceId)?.measure ?? false;
    case "stop_collecting":
      return keptFor(db, deviceId, p.category, at).anything;
  }
}

const SUBJECTS: Record<PhonePart["what"], string> = {
  name: "the phone's name",
  new_apps: "whether new apps wait for a parent",
  lock: "the locked settings",
  blocked_message: "the message on blocked-app screens",
  measure_screen_time: "measuring screen time",
  screen_time_zone: "screen time's time zone",
  day_starts: "when screen time's days start",
  extra_time: "the extra time given that day",
  agreement: "the family agreement",
  before_install: "that app's rule",
  measure_mobile_data: "measuring mobile data",
  stop_collecting: "what's kept",
};

export const phoneArea: Area<PhonePart> = {
  kind: "phone",
  family: false,
  part: PhonePart,
  lines: (db, deviceId, p, reader) => lines(db, deviceId ?? "", p, reader),
  subject: (_db, _deviceId, p) => SUBJECTS[p.what],
  now: (db, deviceId, p, at) => now(db, deviceId ?? "", p, at),
  done(db, deviceId, p, at) {
    const id = deviceId ?? "";
    if (p.what === "extra_time") return false;
    if (p.what === "agreement") {
      const current = currentAgreement(db, id);
      return !!current && JSON.stringify(current.sections) === JSON.stringify(cleanSections(p.to));
    }
    if (p.what === "stop_collecting") return !keptFor(db, id, p.category, at).anything;
    if (p.what === "name") return now(db, id, p, at) === p.to;
    return JSON.stringify(now(db, id, p, at)) === JSON.stringify(p.to);
  },
  blocked(db, deviceId, p, at) {
    const id = deviceId ?? "";
    if (p.what === "name" && nameTaken(db, p.to, id)) return `Another phone is called ${p.to} now.`;
    if (p.what === "screen_time_zone" && !screenTimeZone(p.to)) return "Pick a time zone from the list, or the phone's own.";
    if (p.what === "extra_time") {
      if (phoneDay(db, id, at) !== p.day) return `It was extra time for ${p.day}, and that day is over on the phone.`;
      if (p.limit !== "*" && !phoneRules(db, id).rules.limits.some((l) => l.id === p.limit)) return "That limit isn't in the phone's rules any more.";
    }
    return null;
  },
  quiet: (p) => p.what === "stop_collecting",
  apply(ctx, deviceId, parts, who, opts) {
    const id = deviceId ?? "";
    const { db } = ctx;
    // An AI app applies only what tightens (the MCP tools check it first; policy.ts checks it again).
    if (who.kind === "ai" && parts.some((p) => !((p.what === "new_apps" && p.to === "ask") || (p.what === "lock" && p.to && (SAFE_RESTRICTIONS as readonly string[]).includes(p.restriction))))) {
      throw new Error("An AI app applies only a change that tightens: the rest is a proposal");
    }
    const locks: Partial<Record<(typeof LOCKABLE)[number], boolean>> = {};
    const settings: { measure?: boolean; zone?: string; day_starts?: string } = {};
    for (const p of parts) {
      switch (p.what) {
        case "name": {
          const before = getDevice(db, id, getSettings(db), ctx.now)?.name ?? p.from;
          const name = oneLine(p.to, PHONE_NAME_MAX);
          if (who.kind === "ai") break;
          renameDevice(db, id, name);
          audit(db, ctx.now, who, "device.renamed", { deviceId: id, detail: { from: before, to: name, ...(opts.proposalId ? { proposal: opts.proposalId } : {}) } });
          break;
        }
        case "new_apps":
          setNewApps(ctx, id, p.to, who);
          break;
        case "lock":
          locks[p.restriction] = p.to;
          break;
        case "blocked_message":
          if (who.kind !== "ai") setSupportMessage(ctx, id, p.to, who);
          break;
        case "measure_screen_time":
          settings.measure = p.to;
          break;
        case "screen_time_zone":
          settings.zone = p.to;
          break;
        case "day_starts":
          settings.day_starts = p.to;
          break;
        case "extra_time":
          if (who.kind !== "ai") giveExtraTime(ctx, id, { limitId: p.limit, minutes: p.minutes }, who);
          break;
        case "agreement":
          if (who.kind !== "ai") saveAgreement(ctx, id, p.to, who);
          break;
        case "before_install":
          if (who.kind !== "ai") clearPreDecisions(ctx, id, { package: p.package }, who);
          break;
        case "measure_mobile_data":
          if (who.kind !== "ai") setMobileDataMeasure(ctx, id, p.to, who);
          break;
        case "stop_collecting":
          if (who.kind !== "ai") stopCollecting(ctx, id, p.category, who, opts.fingerprint ?? "");
          break;
      }
    }
    if (Object.keys(locks).length) setRestrictions(ctx, id, locks, who);
    if (Object.keys(settings).length && who.kind !== "ai") setPhoneSettings(ctx, id, settings, who);
    return {};
  },
};
