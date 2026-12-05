/**
 * Every kind of proposal made of parts (core.ts), with its area: what the chat and AI apps propose
 * besides propose_change's, screen time's, calls' and Wi-Fi only's own kinds (family/proposals.ts).
 */
import type { DB } from "../../db.js";
import { oneLine } from "../../text.js";
import { answerArea } from "./answer.js";
import { callSettingsArea } from "./calls.js";
import { caregiversArea } from "./caregivers.js";
import { type Area, type Line, type PartBase, type Reader, partsLines } from "./core.js";
import { familyArea } from "./family.js";
import { locationArea } from "./location.js";
import { phoneArea } from "./phone.js";
import { stagesArea } from "./stages.js";
import { textsArea } from "./texts.js";
import { webArea } from "./web.js";

export const PARTS_KINDS = ["web", "texts", "call_settings", "location", "phone", "answer", "caregivers", "stages", "family"] as const;
export type PartsKind = (typeof PARTS_KINDS)[number];

// Each area's parts are its own type; here they're any part, and each area reads its own (readParts).
type AnyArea = Area<PartBase>;

export const AREAS: Record<PartsKind, AnyArea> = {
  web: webArea,
  texts: textsArea,
  call_settings: callSettingsArea,
  location: locationArea,
  phone: phoneArea,
  answer: answerArea,
  caregivers: caregiversArea,
  stages: stagesArea,
  family: familyArea,
};

export const isPartsKind = (kind: string): kind is PartsKind => (PARTS_KINDS as readonly string[]).includes(kind);

/** Each kind in a title, and for a sentence ("Belay chat proposes changing texts: …"). */
export const KIND_WORDS: Record<PartsKind, { title: string; gerund: string }> = {
  web: { title: "Change the web filter", gerund: "changing the web filter" },
  texts: { title: "Change texts", gerund: "changing texts" },
  call_settings: { title: "Change calls", gerund: "changing calls" },
  location: { title: "Change location", gerund: "changing location" },
  phone: { title: "Change the phone's settings", gerund: "changing the phone's settings" },
  answer: { title: "Answer the kid", gerund: "answering the kid" },
  caregivers: { title: "Change caregivers", gerund: "changing caregivers" },
  stages: { title: "Change the stages", gerund: "changing the stages" },
  family: { title: "Change the family's settings", gerund: "changing the family's settings" },
};

/** A line for a title: whole, or cut at a word, with "…". */
function short(words: string, max: number): string {
  const line = oneLine(words, 2000);
  if (line.length <= max) return line;
  const cut = line.slice(0, max - 1);
  const space = cut.lastIndexOf(" ");
  return `${(space > max / 2 ? cut.slice(0, space) : cut).replace(/[\s,;:.]+$/, "")}…`;
}

/** A proposal of parts in words: its title (its first change, and how many more), for a sentence too, and every line. */
export function partsWords(db: DB, deviceId: string | null, kind: PartsKind, parts: PartBase[], reader: Reader): { title: string; gerund: string; lines: Line[] } {
  const lines = partsLines(AREAS[kind], db, deviceId, parts, reader);
  const first = short(lines[0]?.words ?? "a change", 120);
  const lower = first.charAt(0).toLowerCase() + first.slice(1);
  const more = lines.length > 1 ? ` (and ${lines.length - 1} more change${lines.length === 2 ? "" : "s"})` : "";
  const k = KIND_WORDS[kind];
  return { title: `${k.title}: ${lower}${more}`, gerund: `${k.gerund}: ${lower}${more}`, lines };
}

/** Without the family's data at hand (a page that only has the proposal): the kind, and how many changes. */
export function partsTitle(kind: PartsKind, count: number): { title: string; gerund: string } {
  const k = KIND_WORDS[kind];
  const n = count === 1 ? "" : ` (${count} changes)`;
  return { title: `${k.title}${n}`, gerund: `${k.gerund}${n}` };
}
