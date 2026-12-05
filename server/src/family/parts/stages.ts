/**
 * Phase 3's stages, as parts (kind `stages`, about the whole family): a new stage, a change to one
 * (its name, place, words for how to reach it, or rules: every phone on it gets them), or deleting
 * one no phone is on. Each is a parent's to approve, even one that only tightens: a stage's rules
 * reach every phone on it. Off belay (Phase 11), the last stage, is never a part: only a parent
 * changes its words, on the parent page. An AI app proposes one only with the Stage and agreement
 * category; it names apps in the words only with the Apps category too.
 */
import { z } from "zod";
import type { DB } from "../../db.js";
import { STAGE_LIMITS, deleteStage, saveStage } from "../screentime/changes.js";
import { classifyScreenTimeChange } from "../screentime/classify.js";
import { type RuleSet, familyLabels, findStageByName, getStage, phonesOnStage } from "../screentime/rules.js";
import { changeSentence } from "../screentime/words.js";
import { type Area, type Line, type Reader, sees } from "./core.js";

/** A stage's rules as they're stored: read leniently, checked again by saveStage. */
const rules = z.custom<RuleSet>((v) => typeof v === "object" && v !== null && Array.isArray((v as RuleSet).limits) && Array.isArray((v as RuleSet).schedules));
const data = z.strictObject({ name: z.string().min(1).max(STAGE_LIMITS.name), number: z.int().min(1).max(99), how: z.string().max(STAGE_LIMITS.how).nullable(), rules });
type StageData = z.infer<typeof data>;

export const StagesPart = z.strictObject({
  what: z.literal("stage"),
  /** The stage's id; null for a new one, named by `to`. */
  id: z.string().max(100).nullable(),
  from: data.nullable(),
  to: data.nullable(),
});
export type StagesPart = z.infer<typeof StagesPart>;

export const stageData = (s: { name: string; number: number; how: string | null; rules: RuleSet }): StageData => ({ name: s.name, number: s.number, how: s.how, rules: s.rules });

function lines(db: DB, p: StagesPart, reader: Reader): Line[] {
  if (!sees(reader, "agreement")) return [{ effect: "neither", words: "A change to the stages" }];
  const label = sees(reader, "apps") ? familyLabels(db) : null;
  const ruleLines = (before: RuleSet | null, after: RuleSet | null): Line[] =>
    classifyScreenTimeChange(before, after).changes.map((c) => ({ effect: c.effect, words: changeSentence(c, { for: "parent", label }) }));
  if (p.to === null) return [{ effect: "neither", words: `Delete the stage ${p.from?.name ?? ""}` }];
  if (p.from === null) {
    return [{ effect: "neither", words: `Add the stage ${p.to.name}, number ${p.to.number}${p.to.how ? `, reached by: ${p.to.how}` : ""}` }, ...ruleLines(null, p.to.rules)];
  }
  const out: Line[] = [];
  if (p.to.name !== p.from.name) out.push({ effect: "neither", words: `Rename the stage ${p.from.name} ${p.to.name}` });
  if (p.to.number !== p.from.number) out.push({ effect: "neither", words: `Make ${p.to.name} stage number ${p.to.number} (was ${p.from.number})` });
  if (p.to.how !== p.from.how) out.push({ effect: "neither", words: p.to.how ? `How to reach ${p.to.name}: ${p.to.how}` : `No words on how to reach ${p.to.name}` });
  const rulesChanged = ruleLines(p.from.rules, p.to.rules);
  const on = p.id ? phonesOnStage(db, p.id).length : 0;
  return [...out, ...rulesChanged.map((l) => ({ ...l, words: `${p.to?.name}: ${l.words}${on ? ` (${on === 1 ? "the phone" : `the ${on} phones`} on it get${on === 1 ? "s" : ""} it)` : ""}` }))];
}

export const stagesArea: Area<StagesPart> = {
  kind: "stages",
  family: true,
  part: StagesPart,
  lines: (db, _deviceId, p, reader) => lines(db, p, reader),
  subject: (_db, _deviceId, p) => `the stage ${p.from?.name ?? p.to?.name ?? ""}`,
  now(db, _deviceId, p) {
    const stage = p.id ? getStage(db, p.id) : p.to ? findStageByName(db, p.to.name) : null;
    return stage ? stageData(stage) : null;
  },
  blocked(db, _deviceId, p) {
    const stage = p.id ? getStage(db, p.id) : null;
    if (stage?.offBelay) return `Only a parent changes ${stage.name}, on the parent page.`;
    if (p.to === null && p.id) {
      const on = phonesOnStage(db, p.id);
      if (on.length) return `${on.map((x) => x.name).join(" and ")} ${on.length === 1 ? "is" : "are"} on that stage now.`;
    }
    return null;
  },
  apply(ctx, _deviceId, parts, who) {
    if (who.kind === "ai") throw new Error("An AI app only proposes a change to the stages");
    for (const p of parts) {
      if (p.to === null) {
        if (p.id) deleteStage(ctx, p.id, who);
      } else {
        saveStage(ctx, p.id, { name: p.to.name, number: p.to.number, how: p.to.how, rules: p.to.rules }, who);
      }
    }
    return {};
  },
};
