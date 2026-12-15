/**
 * What the newer tools share (docs/mcp.md, "Every action on the parent page, from the chat"):
 * each turns what an AI app asked for into parts (family/parts), and then either applies them, when
 * its tool lets it and every part only tightens, or records a proposal a parent approves, its
 * Approve card listing every part. Nothing loosens, collects more, gives someone access, answers
 * the kid or changes a setting without a parent.
 *
 * What an AI app is told names nothing from a category a parent keeps from AI apps (the area's
 * words, with the categories), and is under `untrusted`: it can hold the family's words and a
 * site's or an app's. For a part whose state an AI app can't read (`quiet`: a private number or
 * website, the emergency cards, the kid's number, a caregiver, what's kept), the answer is the same
 * whatever it is: never "already like that", and never why it can't be done; a parent's approval
 * checks it (an out-of-date proposal changes nothing). The parts are also checked together, from
 * what the AI app reads (how many sites Chrome's lists have, never which): a change that would
 * overfill a list is refused whole, never cut.
 */
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import type { DB } from "../db.js";
import type { Deps } from "../deps.js";
import { type DeviceRow, findDeviceByName, listDevices } from "../family/devices.js";
import { type PartBase, type Reader, onlyTightens, partDone, partsLines } from "../family/parts/core.js";
import { AREAS, type PartsKind, partsTitle } from "../family/parts/index.js";
import { type Changer, type PolicyContext, RuleRefused } from "../family/policy.js";
import { MAX_PENDING_PROPOSALS, createProposal, pendingFor } from "../family/proposals.js";
import { notifyParents, proposalNotice } from "../push.js";
import { type AiScope, AI_SCOPES, getSettings } from "../settings.js";
import { type RefusedWhy, type RefusingTool, aiRefused } from "./limits.js";
import type { Caller } from "./server.js";

export const TIGHTEN = { readOnlyHint: false, destructiveHint: true, openWorldHint: false } as const;
/** Only ever a proposal: nothing changes until a parent approves it. */
export const PROPOSE = { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false } as const;

export const result = (value: unknown): CallToolResult => ({ content: [{ type: "text", text: JSON.stringify(value) }] });
export const refusal = (message: string): CallToolResult => ({ content: [{ type: "text", text: message }], isError: true });
export const isRefusal = (v: unknown): v is CallToolResult => typeof v === "object" && v !== null && "content" in v;

/** A category's name in Settings, lowercased as a sentence says it. */
export const categoryWords = (scope: AiScope): string => AI_SCOPES[scope].split(":")[0]?.toLowerCase() ?? scope;

/** The one refusal for a category a parent keeps from AI apps: the same whatever was asked. */
export const categoryOff = (scope: AiScope): string => `A parent turned off AI access to ${categoryWords(scope)} in Belay's settings, so this isn't available.`;

export const ai = (caller: Caller): Changer => ({ kind: "ai", parentId: caller.parentId, clientName: caller.clientName });

export const policyContext = (deps: Deps, db: DB): PolicyContext => ({
  db,
  now: deps.now(),
  changed: (id) => {
    deps.waiters.changed(id);
  },
});

/** The phone by its name, or the refusal naming the phones. */
export function phoneNamed(deps: Deps, db: DB, name: string): DeviceRow | CallToolResult {
  const row = findDeviceByName(db, name);
  if (row) return row;
  const names = listDevices(db, getSettings(db), deps.now()).map((d) => d.name);
  return refusal(names.length ? `No phone is called "${name}". The phones are: ${names.join(", ")}.` : "No phones are enrolled yet.");
}

export interface PartsAsk {
  /** For the activity log's refusals. */
  tool: RefusingTool;
  kind: PartsKind;
  /** The phone it's about; null for the whole family's. */
  phone: { id: string; name: string } | null;
  parts: PartBase[];
  reason: string;
  /** Whether an AI app applies it itself when every part only tightens. */
  direct?: boolean;
}

/** A refusal in the activity log too (once an hour per reason), so a parent sees what an AI app tried. */
export function refusedBy(deps: Deps, caller: Caller, tool: RefusingTool, deviceId: string | null, why: RefusedWhy, text: string): CallToolResult {
  aiRefused(deps, caller, tool, deviceId, why);
  return refusal(text);
}

/**
 * Applies the parts (`direct`, every one tightening) or proposes them. Parts already as asked are
 * left out and said so, unless quiet; with none left, nothing changes.
 */
export function applyOrPropose(deps: Deps, caller: Caller, ask: PartsAsk): CallToolResult {
  const { db } = caller;
  const now = deps.now();
  const settings = getSettings(db);
  const reader: Reader = { tz: settings.timezone, now, ai: settings.aiScopes };
  const area = AREAS[ask.kind];
  const id = ask.phone?.id ?? null;
  const about = ask.phone ? { phone: ask.phone.name } : { about: "the whole family" };
  const quiet = (p: PartBase) => area.quiet?.(p) ?? false;
  const done = ask.parts.filter((p) => !quiet(p) && partDone(area, db, id, p, now));
  const parts = ask.parts.filter((p) => !done.includes(p));
  if (!parts.length) return refusal(`Nothing to change: ${ask.phone ? `${ask.phone.name} is` : "the family's settings are"} already like that.`);
  for (const p of parts) {
    if (quiet(p)) continue;
    const why = area.blocked?.(db, id, p, now);
    if (why) return refusedBy(deps, caller, ask.tool, id, "other", `Nothing changed. ${why}`);
  }
  // All the parts together, quiet ones too, from what the AI app may read: a list they'd overfill.
  const together = area.together?.(db, id, parts, now, true);
  if (together) return refusedBy(deps, caller, ask.tool, id, "other", `Nothing changed. ${together}`);
  const lines = partsLines(area, db, id, parts, reader);
  const changes = lines.map((l) => ({ effect: l.effect, untrusted: { change: l.words } }));
  const already = done.length ? { already: partsLines(area, db, id, done, reader).map((l) => ({ untrusted: { change: l.words } })) } : {};
  if (ask.direct && onlyTightens(lines)) {
    try {
      area.apply(policyContext(deps, db), id, parts, ai(caller), {});
    } catch (error) {
      if (error instanceof RuleRefused) return refusedBy(deps, caller, ask.tool, id, "other", `Nothing changed. ${error.message}`);
      throw error;
    }
    if (ask.tool === "change_web_filter" || ask.tool === "change_phone") caller.receipt?.({ tool: ask.tool, device: id, outcome: "recorded" });
    return result({
      ...about,
      status: "done: it only tightens, so it applies at once",
      changes,
      ...already,
      what_happens: "The phone gets it within seconds if it's online, or as soon as it's back online.",
      reminder: "Only a parent can loosen it again, on the parent page. To suggest that, ask with the same tool: it becomes a proposal.",
    });
  }
  if (pendingFor(db, id) >= MAX_PENDING_PROPOSALS) {
    return refusedBy(
      deps,
      caller,
      ask.tool,
      id,
      "other",
      `${MAX_PENDING_PROPOSALS} proposals for ${ask.phone ? ask.phone.name : "the whole family"} are already waiting. Ask the parent to look at them on the Proposals page first.`,
    );
  }
  const made = createProposal(db, now, id, { kind: ask.kind, parts }, ask.reason, { parentId: caller.parentId, clientName: caller.clientName });
  caller.proposed?.(made.proposal);
  if (!made.duplicate && deps.limits.noticesPerPhone.hit(id ?? `family ${db.familyId}`).ok) {
    notifyParents(deps, db, proposalNotice(ask.phone?.name ?? "The family", caller.clientName, partsTitle(ask.kind, parts.length).gerund));
  }
  const effects = new Set(lines.map((l) => l.effect));
  // A change that mixes tightening with the rest is proposed whole: say so, so no part is taken as done.
  const mixed = ask.direct && effects.has("tightens") ? { tightening_parts: "They wait for Approve too: nothing in this change has happened yet. To tighten now, ask for only those parts." } : {};
  return result({
    ...about,
    status: "proposed: waiting for a parent to approve or reject it",
    why: effects.has("loosens")
      ? "Part of it loosens the rules, so a parent decides."
      : effects.has("watches")
        ? "Part of it has Belay collect more about the kid, so a parent decides."
        : effects.has("access")
          ? "It gives someone access to the kid's phone, or changes who always gets through, so a parent decides."
          : "It's a change only a parent makes, so a parent decides.",
    changes,
    ...mixed,
    ...already,
    ...(made.duplicate ? { note: "The same change was already proposed, and is still waiting." } : {}),
    where: `${deps.config.publicUrl}/proposals`,
    reminder: "Nothing has changed yet. Tell the parent it's waiting for them on the Proposals page, or on its card under your answer in Belay's chat; don't say it's done.",
  });
}
