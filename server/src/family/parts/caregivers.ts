/**
 * Phase 12's caregivers, as parts (kind `caregivers`, about the whole family): adding one, changing
 * one's name, phones or what they may do, renewing their access, and removing one whose access
 * ended. Each gives a person access to the kid's phone, so each is a parent's to approve; ending
 * access early only tightens, and an AI app does that itself (mcp/caregivers.ts), not as a part.
 *
 * An AI app reads nothing about caregivers (core's AiAlways): what it's told about a part is the
 * same whether or not there's such a caregiver, and the parts' `from`, what a caregiver was when
 * the proposal was made, is only ever a parent's to read. The one-time link a caregiver joins with
 * is shown once, to the parent who approves, never to an AI app.
 */
import { z } from "zod";
import type { DB } from "../../db.js";
import { formatDateTime } from "../../time.js";
import { addCaregiver, caregiverProblem, changeCaregiver, cleanCaregiverName, endProblem, phoneNames, removeCaregiver, renewCaregiver } from "../caregivers/changes.js";
import { CAREGIVER_CAN, CAN_WORDS, MAX_CAREGIVERS, NAME_MAX, accessCurrent, caregiverCount, listCaregivers } from "../caregivers/store.js";
import { type Applied, type Area, type Line, type Reader } from "./core.js";

const can = z.strictObject({ status: z.boolean(), pause: z.boolean(), help: z.boolean(), locate: z.boolean() });
const phone = z.strictObject({ id: z.string().min(1).max(100), name: z.string().max(200) });
const who = z.strictObject({ name: z.string().min(1).max(NAME_MAX), phones: z.array(phone).min(1).max(20), can });
type Who = z.infer<typeof who>;
/** What a caregiver was when it was proposed: null when no caregiver had the name. */
const was = z.strictObject({ id: z.string(), name: z.string(), phones: z.array(z.string()), can, ends_at: z.number(), ended: z.boolean() }).nullable();

export const CaregiversPart = z.discriminatedUnion("what", [
  z.strictObject({ what: z.literal("add"), to: who.extend({ ends_at: z.number() }), from: z.null() }),
  z.strictObject({ what: z.literal("change"), name: z.string().min(1).max(200), from: was, to: who }),
  z.strictObject({ what: z.literal("renew"), name: z.string().min(1).max(200), from: was, to: z.strictObject({ ends_at: z.number() }) }),
  z.strictObject({ what: z.literal("remove"), name: z.string().min(1).max(200), from: was, to: z.null() }),
]);
export type CaregiversPart = z.infer<typeof CaregiversPart>;

/** A caregiver by name, as a part keeps them; null when none has it. */
export function caregiverNamed(db: DB, name: string): z.infer<typeof was> {
  const clean = cleanCaregiverName(name).toLowerCase();
  const c = listCaregivers(db).find((x) => x.name.toLowerCase() === clean);
  return c ? { id: c.id, name: c.name, phones: [...c.phones].sort(), can: { ...c.can }, ends_at: c.endsAt, ended: c.endedAt !== null } : null;
}

const canWords = (c: Who["can"]): string =>
  CAREGIVER_CAN.filter((k) => c[k])
    .map((k) => CAN_WORDS[k].title.charAt(0).toLowerCase() + CAN_WORDS[k].title.slice(1))
    .join("; ") || "nothing";
const whoWords = (w: Who): string => `${w.name}, for ${w.phones.map((p) => p.name).join(" and ")}, who may ${canWords(w.can)}`;

function line(db: DB, p: CaregiversPart, reader: Reader): Line {
  // An AI app reads nothing about caregivers: not even its own proposal's names, which a parent may have written since.
  if (reader.ai !== null) return { effect: p.what === "remove" ? "neither" : "access", words: { add: "Add a caregiver", change: "Change a caregiver", renew: "Renew a caregiver's access", remove: "Remove a caregiver" }[p.what] };
  const until = (ms: number) => formatDateTime(ms, reader.tz);
  switch (p.what) {
    case "add":
      return { effect: "access", words: `Add a caregiver: ${whoWords(p.to)}, until ${until(p.to.ends_at)}. You get a one-time link for them when you approve` };
    case "change":
      return { effect: "access", words: `Change the caregiver ${p.name}: ${whoWords(p.to)}` };
    case "renew": {
      // Renewing gives back every phone and everything they may do, as they had them: say which.
      const c = p.from;
      if (!c) return { effect: "access", words: `Renew ${p.name}'s access until ${until(p.to.ends_at)}` };
      const again = !accessCurrent({ endedAt: c.ended ? c.ends_at : null, endsAt: c.ends_at }, reader.now);
      const phones = phoneNames(db, c.phones).join(" and ") || "no phone";
      return { effect: "access", words: `${again ? `Give ${p.name} access again` : `Renew ${p.name}'s access`} until ${until(p.to.ends_at)}: for ${phones}, who may ${canWords(c.can)}` };
    }
    case "remove":
      return { effect: "neither", words: `Remove the caregiver ${p.name}, whose access ended` };
  }
}

const inputOf = (w: Who) => ({ name: w.name, phones: w.phones.map((p) => p.id), can: w.can });

export const caregiversArea: Area<CaregiversPart> = {
  kind: "caregivers",
  family: true,
  part: CaregiversPart,
  lines: (db, _deviceId, p, reader) => [line(db, p, reader)],
  subject: (_db, _deviceId, p) => (p.what === "add" ? "the caregivers" : `the caregiver ${p.name}`),
  now: (db, _deviceId, p) => (p.what === "add" ? null : caregiverNamed(db, p.name)),
  done(db, _deviceId, p, at) {
    if (p.what === "add") return false;
    const c = caregiverNamed(db, p.name);
    if (p.what === "remove") return c === null;
    if (!c) return false;
    if (p.what === "renew") return !c.ended && c.ends_at === p.to.ends_at && accessCurrent({ endedAt: null, endsAt: c.ends_at }, at);
    return c.name === p.to.name && JSON.stringify(c.phones) === JSON.stringify(p.to.phones.map((x) => x.id).sort()) && JSON.stringify(c.can) === JSON.stringify(p.to.can);
  },
  blocked(db, _deviceId, p, at) {
    const c = p.what === "add" ? null : caregiverNamed(db, p.name);
    if (p.what !== "add" && !c) return `There's no caregiver called ${p.name}.`;
    switch (p.what) {
      case "add":
        return caregiverProblem(db, inputOf(p.to)) ?? endProblem(p.to.ends_at, at) ?? (caregiverCount(db) >= MAX_CAREGIVERS ? `Belay keeps at most ${MAX_CAREGIVERS} caregivers.` : null);
      case "change":
        return caregiverProblem(db, inputOf(p.to), c?.id);
      case "renew":
        return endProblem(p.to.ends_at, at);
      case "remove":
        return c && accessCurrent({ endedAt: c.ended ? at : null, endsAt: c.ends_at }, at) ? `${c.name}'s access hasn't ended: end it first, then remove them.` : null;
    }
  },
  quiet: () => true,
  apply(ctx, _deviceId, parts, who): Applied {
    if (who.kind !== "parent") throw new Error("Only a parent approves a change to caregivers");
    let applied: Applied = {};
    for (const p of parts) {
      const c = p.what === "add" ? null : caregiverNamed(ctx.db, p.name);
      switch (p.what) {
        case "add": {
          const made = addCaregiver(ctx, { ...inputOf(p.to), endsAt: p.to.ends_at }, who);
          applied = { caregiverLink: { caregiverId: made.caregiver.id, name: made.caregiver.name, link: made.link } };
          break;
        }
        case "change":
          if (c) changeCaregiver(ctx, c.id, inputOf(p.to), who);
          break;
        case "renew":
          if (c) renewCaregiver(ctx, c.id, p.to.ends_at, who);
          break;
        case "remove":
          if (c) removeCaregiver(ctx, c.id, who);
          break;
      }
    }
    return applied;
  },
};
