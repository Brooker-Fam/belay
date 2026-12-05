/**
 * Proposals in parts (docs/mcp.md, "Every action on the parent page, from the chat"). Each of the
 * newer kinds of proposal is a list of parts, and each part says what it changes, what that was
 * when the AI app asked (`from`) and what it would be (`to`). When a parent approves, every part's
 * subject must still be as it was, or the proposal is out of date and nothing changes; a proposal
 * whose every part is already as it would be changes nothing either. One area per kind
 * (family/parts/*.ts) knows its parts: their words, their subject now, and how to apply them,
 * through the same family/* functions the parent page calls, in the approving parent's name.
 *
 * Words come two ways: a parent's (the Approve card, the Proposals page), and an AI app's (what
 * get_policy lists as waiting), which name nothing from a category a parent keeps from AI apps,
 * and never a private number or website or the emergency card's numbers, whatever the categories.
 */
import type { z } from "zod";
import type { DB } from "../../db.js";
import type { AiScope } from "../../settings.js";
import { canonical } from "../screentime/rules.js";
import type { Changer, PolicyContext } from "../policy.js";

/**
 * What a part does to the kid's phone, for its chip on the Approve card: the rules tighten or
 * loosen; Belay collects more (`watches`: texts, location, recording calls, measuring…) or less
 * (`unwatches`); a person gets access (`access`: a caregiver, a number that always rings); or none
 * of these (`neither`: a name, a zone, an answer that changes no rule).
 */
export type Effect = "tightens" | "loosens" | "neither" | "watches" | "unwatches" | "access";

export interface Line {
  effect: Effect;
  words: string;
}

/** Whose words: a parent's (`ai` null), or an AI app's, with the categories it may read; times in `tz`, as of `now`. */
export interface Reader {
  tz: string;
  now: number;
  ai: Record<AiScope, boolean> | null;
}

export const parentReader = (tz: string, now: number): Reader => ({ tz, now, ai: null });

/** Whether the reader may see a category's data: a parent always may. */
export const sees = (reader: Reader, scope: AiScope): boolean => reader.ai === null || reader.ai[scope];

/** Every part has these: the rest is its own. */
export interface PartBase {
  what: string;
  from: unknown;
  to: unknown;
}

/** What applying gives back: a caregiver's one-time link, shown once to the parent who approved. */
export interface Applied {
  caregiverLink?: { caregiverId: string; name: string; link: string };
}

export interface ApplyOpts {
  proposalId?: string;
  /** For stopping a kind of data: the Approve card's fingerprint of what goes (family/collection.ts). */
  fingerprint?: string;
}

export interface Area<P extends PartBase> {
  kind: string;
  /** About the whole family: a proposal of this kind has no phone. */
  family: boolean;
  /** One part as it's stored: a part that doesn't read is left out, so it changes nothing. */
  part: z.ZodType<P>;
  /** The part in words, each line with its effect (a stage's rules can take several lines). */
  lines(db: DB, deviceId: string | null, p: P, reader: Reader): Line[];
  /** What it's about, for "… changed after this was proposed." */
  subject(db: DB, deviceId: string | null, p: P): string;
  /** Its subject now, to hold to `from` (out of date) and `to` (nothing to do). */
  now(db: DB, deviceId: string | null, p: P, at: number): unknown;
  /** Why the part can't be done now though its subject is as it was, or null. */
  blocked?(db: DB, deviceId: string | null, p: P, at: number): string | null;
  /**
   * Why the parts can't all be done together, quiet ones too (a list they'd make longer than it
   * holds), or null. `asked`: as an AI app asks, from what it may read, so the answer is the same
   * whatever a quiet part's subject is; otherwise as things are, when a parent approves.
   */
  together?(db: DB, deviceId: string | null, parts: P[], at: number, asked: boolean): string | null;
  /** Whether the part changes nothing now; by default, its subject is already `to`. */
  done?(db: DB, deviceId: string | null, p: P, at: number): boolean;
  /**
   * Whether what an AI app is told about the part must not depend on its subject (a private number
   * or website, the emergency card, the kid's number, a caregiver, what's kept): the tool then
   * never says it's done already, and always proposes it.
   */
  quiet?(p: P): boolean;
  /** Applies the parts, in one go where it can; inside the approval's transaction. */
  apply(ctx: PolicyContext, deviceId: string | null, parts: P[], who: Changer, opts: ApplyOpts): Applied;
}

export const same = (a: unknown, b: unknown): boolean => canonical(a) === canonical(b);

/** "Turn it on", as a sentence starts. */
export const capital = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);

/** Parts as they're stored, read leniently with their area's schema. */
export function readParts<P extends PartBase>(area: Area<P>, value: unknown): P[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((v) => {
    const parsed = area.part.safeParse(v);
    return parsed.success ? [parsed.data] : [];
  });
}

/** Whether the part changes nothing now. */
export function partDone<P extends PartBase>(area: Area<P>, db: DB, deviceId: string | null, p: P, at: number): boolean {
  return area.done ? area.done(db, deviceId, p, at) : same(area.now(db, deviceId, p, at), p.to);
}

/**
 * Why approving the parts now wouldn't do what they said, or null: every one is already as it
 * would be ("It changes nothing now"), one's subject changed since it was proposed, one can't be
 * done now (a name another caregiver took since, a request the kid withdrew), or they can't all be
 * done together (a list they'd make longer than it holds): all of it or none of it.
 */
export function partsOutdated<P extends PartBase>(area: Area<P>, db: DB, deviceId: string | null, parts: P[], at: number): string | null {
  if (!parts.length) return "It changes nothing.";
  if (parts.every((p) => partDone(area, db, deviceId, p, at))) return "It changes nothing now: it's like that already.";
  for (const p of parts) {
    if (!same(area.now(db, deviceId, p, at), p.from)) return `${capital(area.subject(db, deviceId, p))} changed after this was proposed.`;
    const why = area.blocked?.(db, deviceId, p, at);
    if (why) return why;
  }
  return area.together?.(db, deviceId, parts, at, false) ?? null;
}

/** Every part's lines. */
export function partsLines<P extends PartBase>(area: Area<P>, db: DB, deviceId: string | null, parts: P[], reader: Reader): Line[] {
  return parts.flatMap((p) => area.lines(db, deviceId, p, reader));
}

/** Whether every part only tightens: an AI app applies those itself. */
export function onlyTightens(lines: Line[]): boolean {
  return lines.length > 0 && lines.every((l) => l.effect === "tightens");
}

/** On/off words: "on" or "off". */
export const onOff = (on: boolean): string => (on ? "on" : "off");
