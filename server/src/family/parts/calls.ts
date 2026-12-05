/**
 * Phase 5's calls settings and Phase 7's numbers, as parts (kind `call_settings`): calls on or off,
 * recording them, the private numbers, the kid's own number (for "Call" on the parent page) and the
 * phone's emergency card. Each is a parent's to approve, never applied by an AI app: they decide
 * what Belay collects, or who always rings. Only with the Calls category does an AI app propose a
 * number, and what it's told never names one: a private number, the card's numbers and the kid's
 * are never an AI app's to read, whatever the categories.
 */
import { z } from "zod";
import type { DB } from "../../db.js";
import { e164 } from "../../device/schemas.js";
import { setCalls, setPrivateNumber } from "../calls/changes.js";
import { sideOf } from "../calls/patch.js";
import { callSettings } from "../calls/store.js";
import { setKidNumber, setPhoneParentNumbers } from "../kidside-changes.js";
import { phoneHelp } from "../kidside.js";
import { type Area, type Line, type Reader, sees } from "./core.js";

const card = z.array(z.strictObject({ name: z.string().min(1).max(40), number: e164 })).max(4);

export const CallSettingsPart = z.discriminatedUnion("what", [
  z.strictObject({ what: z.literal("on"), from: z.boolean(), to: z.boolean() }),
  z.strictObject({ what: z.literal("log"), from: z.boolean(), to: z.boolean() }),
  z.strictObject({ what: z.literal("private"), number: e164, from: z.boolean(), to: z.boolean() }),
  z.strictObject({ what: z.literal("kid_number"), from: e164.nullable(), to: e164.nullable() }),
  /** Null: the family's numbers, from Settings. */
  z.strictObject({ what: z.literal("parent_numbers"), from: card.nullable(), to: card.nullable() }),
]);
export type CallSettingsPart = z.infer<typeof CallSettingsPart>;

const cardWords = (list: { name: string; number: string }[] | null): string =>
  list === null ? "the family's numbers, from Settings" : list.length ? list.map((p) => `${p.name} ${p.number}`).join(", ") : "no numbers";

function line(p: CallSettingsPart, reader: Reader): Line {
  switch (p.what) {
    case "on":
      return p.to
        ? { effect: "watches", words: "Turn calls on: Belay becomes the phone app, and the call rules apply" }
        : { effect: "loosens", words: "Turn calls off: the call rules stop, and Belay stops being the phone app" };
    case "log":
      return p.to ? { effect: "watches", words: "Record calls: Belay keeps who called and when" } : { effect: "unwatches", words: "Stop recording calls" };
    case "private":
      // Never named to an AI app, whatever the categories: nor whether the phone has any.
      if (reader.ai !== null) return { effect: "neither", words: "A change to the private numbers" };
      return p.to
        ? { effect: "unwatches", words: `Make ${p.number} private: Belay never records or reads it` }
        : { effect: "watches", words: `Take ${p.number} off the private numbers: Belay records it like any other` };
    case "kid_number":
      if (reader.ai !== null) return { effect: "neither", words: "A change to the kid's own number" };
      return { effect: "neither", words: p.to === null ? "Forget the kid's own number" : `The kid's own number, for Call on the parent page: ${p.to}${p.from ? ` (was ${p.from})` : ""}` };
    case "parent_numbers":
      if (reader.ai !== null || !sees(reader, "calls")) return { effect: "access", words: "A change to the phone's emergency card" };
      return { effect: "access", words: `The phone's emergency card, numbers that always ring: ${cardWords(p.to)} (was ${cardWords(p.from)})` };
  }
}

function now(db: DB, deviceId: string, p: CallSettingsPart): unknown {
  switch (p.what) {
    case "on":
      return callSettings(db, deviceId)?.enabled ?? false;
    case "log":
      return callSettings(db, deviceId)?.log ?? false;
    case "private":
      return sideOf(db, deviceId).privateNumbers.includes(p.number);
    case "kid_number":
      return phoneHelp(db, deviceId).kidNumber;
    case "parent_numbers":
      return phoneHelp(db, deviceId).ownParentNumbers?.map((n) => ({ name: n.name, number: n.number })) ?? null;
  }
}

export const callSettingsArea: Area<CallSettingsPart> = {
  kind: "call_settings",
  family: false,
  part: CallSettingsPart,
  lines: (_db, _deviceId, p, reader) => [line(p, reader)],
  subject: (_db, _deviceId, p) =>
    ({ on: "whether calls are on", log: "whether calls are recorded", private: "the private numbers", kid_number: "the kid's own number", parent_numbers: "the phone's emergency card" })[p.what],
  now: (db, deviceId, p) => now(db, deviceId ?? "", p),
  quiet: (p) => p.what === "private" || p.what === "kid_number" || p.what === "parent_numbers",
  apply(ctx, deviceId, parts, who) {
    const id = deviceId ?? "";
    if (who.kind === "ai") throw new Error("An AI app only proposes a change to calls' settings or numbers");
    const on = parts.find((p) => p.what === "on");
    const log = parts.find((p) => p.what === "log");
    if (on || log) setCalls(ctx, id, { ...(on ? { enabled: on.to } : {}), ...(log ? { log: log.to } : {}) }, who);
    for (const p of parts) {
      if (p.what === "private") setPrivateNumber(ctx, id, p.number, p.to, who);
      if (p.what === "kid_number") setKidNumber(ctx, id, p.to, who);
      if (p.what === "parent_numbers") setPhoneParentNumbers(ctx, id, p.to, who);
    }
    return {};
  },
};
