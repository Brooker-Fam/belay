/**
 * Phase 5's texts, as parts (kind `texts`): whether Belay reads the phone's texts, what it sends
 * (the tier), the self-harm alerts, and "This was a mistake" on an alert. Each decides what Belay
 * collects, so each is a parent's to approve, never applied by an AI app; and only with the Text
 * alerts category does an AI app propose one, or read its words.
 */
import { z } from "zod";
import { formatDateTime } from "../../time.js";
import { setTexts, markTextMistake, type TextsChange } from "../texts/changes.js";
import { DEFAULT_TEXTS, getTextAlert, textSettings } from "../texts/store.js";
import { CATEGORY_NAMES, TIER_WORDS, type Tier } from "../texts/words.js";
import { type Area, type Line, type Reader, sees } from "./core.js";

const tier = z.union([z.literal(1), z.literal(2), z.literal(3)]);

export const TextsPart = z.discriminatedUnion("what", [
  z.strictObject({ what: z.literal("on"), from: z.boolean(), to: z.boolean() }),
  z.strictObject({ what: z.literal("tier"), from: tier, to: tier }),
  z.strictObject({ what: z.literal("self_harm"), from: z.boolean(), to: z.boolean() }),
  z.strictObject({
    what: z.literal("mistake"),
    alert: z.string().min(1).max(100),
    /** For the words: what kind, and when, as the alert said when it was proposed. */
    category: z.string().max(40),
    at: z.number(),
    from: z.boolean(),
    to: z.literal(true),
  }),
]);
export type TextsPart = z.infer<typeof TextsPart>;

const tierName = (t: number): string => TIER_WORDS[t as Tier].name.toLowerCase();

function line(p: TextsPart, reader: Reader): Line {
  if (!sees(reader, "text_alerts")) return { effect: p.what === "mistake" ? "neither" : p.to === false ? "unwatches" : "watches", words: "A change to texts" };
  switch (p.what) {
    case "on":
      return p.to
        ? { effect: "watches", words: "Turn texts on: Belay reads new texts on the phone with simple rules, and sends you what the tier says" }
        : { effect: "unwatches", words: "Turn texts off: Belay stops reading the phone's texts" };
    case "tier":
      return { effect: p.to > p.from ? "watches" : "unwatches", words: `What Belay sends about texts: ${tierName(p.to)} (was ${tierName(p.from)})` };
    case "self_harm":
      return p.to ? { effect: "watches", words: "Self-harm alerts on" } : { effect: "unwatches", words: "Self-harm alerts off" };
    case "mistake": {
      const kind = Object.hasOwn(CATEGORY_NAMES, p.category) ? CATEGORY_NAMES[p.category as keyof typeof CATEGORY_NAMES] : "text";
      return { effect: "neither", words: `Mark the ${kind.toLowerCase()} alert of ${formatDateTime(p.at, reader.tz)} a mistake: Belay deletes the message kept with it, if any` };
    }
  }
}

function settings(db: Parameters<Area<TextsPart>["now"]>[0], deviceId: string) {
  const s = textSettings(db, deviceId);
  return { on: s?.enabled ?? false, tier: s?.tier ?? DEFAULT_TEXTS.tier, selfHarm: s?.selfHarmAlerts ?? DEFAULT_TEXTS.selfHarmAlerts };
}

export const textsArea: Area<TextsPart> = {
  kind: "texts",
  family: false,
  part: TextsPart,
  lines: (_db, _deviceId, p, reader) => [line(p, reader)],
  subject: (_db, _deviceId, p) => (p.what === "mistake" ? "that text alert" : p.what === "on" ? "whether texts are on" : p.what === "tier" ? "what Belay sends about texts" : "the self-harm alerts"),
  now(db, deviceId, p) {
    const id = deviceId ?? "";
    if (p.what === "mistake") {
      const alert = getTextAlert(db, id, p.alert);
      return alert ? alert.mistakeAt !== null : null;
    }
    const s = settings(db, id);
    return p.what === "on" ? s.on : p.what === "tier" ? s.tier : s.selfHarm;
  },
  apply(ctx, deviceId, parts, who) {
    const id = deviceId ?? "";
    if (who.kind === "ai") throw new Error("An AI app only proposes a change to texts");
    const change: TextsChange = {};
    for (const p of parts) {
      if (p.what === "on") change.enabled = p.to;
      if (p.what === "tier") change.tier = p.to;
      if (p.what === "self_harm") change.selfHarmAlerts = p.to;
    }
    if (Object.keys(change).length) setTexts(ctx, id, change, who);
    for (const p of parts) if (p.what === "mistake") markTextMistake(ctx, id, p.alert, who);
    return {};
  },
};
