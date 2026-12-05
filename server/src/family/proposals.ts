/**
 * What AI apps propose for a parent to approve: whatever would loosen a rule (docs/protocol.md:
 * "anything that loosens is only a proposal until a parent approves it on the parent page"),
 * collect more, give someone access, answer the kid or change a setting. Approving applies the
 * change in the approving parent's name; rejecting changes nothing.
 *
 * There is no kind of proposal for hardening (factory reset, debugging, reset protection) or
 * maintenance mode, and lift_restriction never covers factory_reset or debugging: AI apps
 * can't touch them, even as a proposal. A calls proposal's patch never holds turning calls on or
 * off, recording them or the private numbers (Phase 5), and a mobile_data proposal only changes
 * the Wi-Fi-only apps (Phase 13): those, and the rest of the parent page's changes that aren't a
 * parent's alone, are the newer kinds, each a list of parts (family/parts, docs/mcp.md's "Every
 * action on the parent page, from the chat"). A proposal about the whole family (caregivers,
 * stages, the family's settings) is about no one phone: its deviceId is null.
 */
import { audit } from "../audit.js";
import { newId } from "../crypto.js";
import type { DB } from "../db.js";
import { oneLine } from "../text.js";
import {
  LOCK_RESTRICTIONS,
  RESTRICTION_NAMES,
  RuleRefused,
  SAFE_RESTRICTIONS,
  activePause,
  currentDecision,
  decideApp,
  getRules,
  neverBlockedReason,
  resumePhone,
  setNewApps,
  setRestrictions,
  setWeb,
  type PolicyContext,
} from "./policy.js";
import { applyCallsPatch } from "./calls/changes.js";
import { classifyCallsChange } from "./calls/classify.js";
import {
  type CallsPatch,
  alreadyApplied as callsAlreadyApplied,
  applyPatch as applyCallsPatchTo,
  emptyPatch as emptyCallsPatch,
  patchSides as callsPatchSides,
  sideOf as callsSideOf,
} from "./calls/patch.js";
import { callChangeSentence } from "./calls/words.js";
import { type WifiOnlyPatch, changeWifiOnly } from "./mobiledata/changes.js";
import { wifiOnlyPackages } from "./mobiledata/store.js";
import { wifiOnlyTitle, wifiOnlyWords } from "./mobiledata/words.js";
import { moveToStage, setPhoneRules } from "./screentime/changes.js";
import { classifyScreenTimeChange, type RuleChange } from "./screentime/classify.js";
import { type RulesPatch, applyPatch, emptyPatch, patchSides } from "./screentime/patch.js";
import { canonical, getStage, phoneLabels, phoneRules } from "./screentime/rules.js";
import { type Labels, changeSentence, packageNames } from "./screentime/words.js";
import { type Collected, keptFor } from "./collection.js";
import { type Applied, type PartBase, type Reader, parentReader, partDone, partsOutdated, readParts } from "./parts/core.js";
import { AREAS, PARTS_KINDS, type PartsKind, isPartsKind, partsTitle, partsWords } from "./parts/index.js";
import { getSettings } from "../settings.js";

/** Proposals waiting for a parent, per phone, before an AI app must wait for the parent to look. */
export const MAX_PENDING_PROPOSALS = 20;

/** What propose_change takes. Screen time's proposals come from change_screen_time instead, and calls' from change_calls. */
export const PROPOSAL_KINDS = ["allow_app", "resume", "lift_restriction", "web_filter_off", "new_apps_allow"] as const;
export type ProposalKind = (typeof PROPOSAL_KINDS)[number] | "screen_time" | "move_stage" | "calls" | "mobile_data" | PartsKind;

/**
 * Every kind, for the proposals table's CHECK (test/mobiledata-api.test.ts checks the latest
 * migration takes each one): a kind added to ProposalKind and not here doesn't compile.
 */
export const ALL_PROPOSAL_KINDS = [...PROPOSAL_KINDS, "screen_time", "move_stage", "calls", "mobile_data", ...PARTS_KINDS] as const satisfies readonly ProposalKind[];
type EveryKindListed = [Exclude<ProposalKind, (typeof ALL_PROPOSAL_KINDS)[number]>] extends [never] ? true : never;
export const EVERY_KIND_LISTED: EveryKindListed = true;

/** The locks an AI app may propose lifting: never factory reset or debugging. */
export const LIFTABLE = [...SAFE_RESTRICTIONS, ...LOCK_RESTRICTIONS] as const;
export type Liftable = (typeof LIFTABLE)[number];

export type ProposalChange =
  | { kind: "allow_app"; package: string }
  | { kind: "resume" }
  | { kind: "lift_restriction"; restriction: Liftable }
  | { kind: "web_filter_off" }
  | { kind: "new_apps_allow" }
  /** Phase 3: a change to a phone's screen-time rules that doesn't only tighten. */
  | { kind: "screen_time"; patch: RulesPatch }
  /** Phase 3: moving a phone to another stage, which is always a parent's. */
  | { kind: "move_stage"; stageId: string; stageName: string }
  /** Phase 5: a change to a phone's calls that doesn't only tighten (never on or off, recording or private numbers). */
  | { kind: "calls"; patch: CallsPatch }
  /** Phase 13: a change to a phone's Wi-Fi-only apps that takes one off (never measuring). */
  | { kind: "mobile_data"; patch: WifiOnlyPatch }
  /** The newer kinds: parts, each with what it was when proposed (family/parts). */
  | { kind: PartsKind; parts: PartBase[] };

/** "outdated": a parent tried to approve it, but what it was about had changed since, so nothing was applied. */
export type ProposalStatus = "pending" | "approved" | "rejected" | "outdated";

/**
 * What a proposal was about when it was made, to tell when a parent approves it whether that
 * changed since: the app's latest decision, the pause in force, the web filter, the phone's stage.
 * A screen-time change keeps what each part was in its patch.
 */
type Context =
  | { kind: "allow_app"; decision: number }
  | { kind: "resume"; until: number | null; note: string | null; set_at: number | null }
  | { kind: "web_filter_off"; private_dns: string | null }
  | { kind: "move_stage"; stage_id: string | null; since: number | null };

export interface Proposal {
  id: string;
  /** Null: about the whole family (caregivers, stages, the family's settings). */
  deviceId: string | null;
  deviceName: string | null;
  change: ProposalChange;
  /** For allow_app: the app's name, from its developer (untrusted), when the server knows it. */
  label: string | null;
  /** The AI app's words. */
  reason: string;
  clientName: string;
  /** Whose connection the AI app used. */
  parentName: string | null;
  createdAt: number;
  status: ProposalStatus;
  decidedBy: string | null;
  decidedAt: number | null;
  /** For "outdated": what changed, in words. */
  outdatedWhy: string | null;
  context: Context | null;
}

interface ProposalRow {
  id: string;
  device_id: string | null;
  device_name: string | null;
  kind: ProposalKind;
  package: string | null;
  restriction: string | null;
  payload: string | null;
  label: string | null;
  reason: string;
  client_name: string;
  parent_name: string | null;
  created_at: number;
  status: ProposalStatus;
  decided_by_name: string | null;
  decided_at: number | null;
  outdated_why: string | null;
  context: string | null;
}

function parseContext(json: string | null): Context | null {
  if (!json) return null;
  try {
    return JSON.parse(json) as Context;
  } catch {
    return null;
  }
}

const isLiftable = (value: string | null): value is Liftable => (LIFTABLE as readonly (string | null)[]).includes(value);

function payloadOf(json: string | null): Record<string, unknown> {
  try {
    const value = json ? (JSON.parse(json) as unknown) : null;
    return value && typeof value === "object" ? (value as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

function changeOf(r: Pick<ProposalRow, "kind" | "package" | "restriction" | "payload">): ProposalChange {
  // The stored parts, read leniently: a part that doesn't read is left out, so it changes nothing.
  if (isPartsKind(r.kind)) return { kind: r.kind, parts: readParts(AREAS[r.kind], payloadOf(r.payload).parts) };
  switch (r.kind) {
    case "allow_app":
      return { kind: "allow_app", package: r.package ?? "" };
    case "lift_restriction":
      return { kind: "lift_restriction", restriction: isLiftable(r.restriction) ? r.restriction : "safe_boot" };
    case "screen_time": {
      const patch = payloadOf(r.payload).patch as RulesPatch | undefined;
      return { kind: "screen_time", patch: patch && Array.isArray(patch.limits) && Array.isArray(patch.schedules) ? patch : { limits: [], schedules: [] } };
    }
    case "move_stage": {
      const p = payloadOf(r.payload);
      return { kind: "move_stage", stageId: typeof p.stage_id === "string" ? p.stage_id : "", stageName: typeof p.stage_name === "string" ? p.stage_name : "" };
    }
    case "calls": {
      // The stored JSON, read leniently: a patch that doesn't read changes nothing.
      const patch = payloadOf(r.payload).patch as Record<string, unknown> | undefined;
      const ok = !!patch && typeof patch.rules === "object" && patch.rules !== null && Array.isArray(patch.contacts) && Array.isArray(patch.blocked);
      return { kind: "calls", patch: ok ? (patch as unknown as CallsPatch) : { rules: {}, contacts: [], blocked: [] } };
    }
    case "mobile_data": {
      // The stored JSON, read leniently: a patch that doesn't read changes nothing.
      const patch = payloadOf(r.payload).patch as Record<string, unknown> | undefined;
      const strings = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);
      return { kind: "mobile_data", patch: { add: strings(patch?.add), remove: strings(patch?.remove) } };
    }
    case "resume":
    case "web_filter_off":
    case "new_apps_allow":
      return { kind: r.kind };
  }
}

export const hasParts = (change: ProposalChange): change is Extract<ProposalChange, { parts: PartBase[] }> => isPartsKind(change.kind);

/** What the change stores in its row besides its kind. */
function payloadFor(change: ProposalChange): string | null {
  if (hasParts(change)) return canonical({ parts: change.parts });
  if (change.kind === "screen_time" || change.kind === "calls" || change.kind === "mobile_data") return canonical({ patch: change.patch });
  if (change.kind === "move_stage") return canonical({ stage_id: change.stageId, stage_name: change.stageName });
  return null;
}

/**
 * Phase 5: a calls proposal's changes in the parents' words, with their effect. With `numbers`
 * false (an AI app without the Calls category), they name no number and no contact.
 */
export function callsWords(change: Extract<ProposalChange, { kind: "calls" }>, opts: { numbers?: boolean } = {}): { effect: "tightens" | "loosens" | "neither"; words: string }[] {
  const { before, after } = callsPatchSides(change.patch);
  return classifyCallsChange(before, after).changes.map((c) => ({ effect: c.effect, words: callChangeSentence(c, opts) }));
}

/** Phase 13: a Wi-Fi-only proposal's changes in the parents' words, with their effect (`labels` null names no app). */
export function mobileDataWords(change: Extract<ProposalChange, { kind: "mobile_data" }>, labels: Labels | null = packageNames): { effect: "tightens" | "loosens"; words: string }[] {
  return wifiOnlyWords(change.patch, labels).map((c) => ({ effect: c.effect, words: c.words }));
}

/** A screen-time proposal's changes, as classifyScreenTimeChange finds them in its parts. */
export function screenTimeChanges(change: Extract<ProposalChange, { kind: "screen_time" }>): RuleChange[] {
  const { before, after } = patchSides(change.patch);
  return classifyScreenTimeChange(before, after).changes;
}

/** A screen-time proposal's changes in the parents' words, with their effect. */
export function screenTimeWords(change: Extract<ProposalChange, { kind: "screen_time" }>, labels: Labels | null = packageNames): { effect: RuleChange["effect"]; words: string }[] {
  return screenTimeChanges(change).map((c) => ({ effect: c.effect, words: changeSentence(c, { for: "parent", label: labels }) }));
}

function toProposal(r: ProposalRow): Proposal {
  return {
    id: r.id,
    deviceId: r.device_id,
    deviceName: r.device_name,
    change: changeOf(r),
    label: r.label,
    reason: r.reason,
    clientName: r.client_name,
    parentName: r.parent_name,
    createdAt: r.created_at,
    status: r.status,
    decidedBy: r.decided_by_name,
    decidedAt: r.decided_at,
    outdatedWhy: r.outdated_why,
    context: parseContext(r.context),
  };
}

const SELECT = `SELECT x.id, x.device_id, d.name AS device_name, x.kind, x.package, x.restriction, x.payload,
    COALESCE((SELECT a.label FROM apps a WHERE a.family_id = x.family_id AND a.device_id = x.device_id AND a.package = x.package),
             (SELECT r.label FROM requests r WHERE r.family_id = x.family_id AND r.device_id = x.device_id AND r.package = x.package AND r.kind = 'app' ORDER BY r.received_at DESC LIMIT 1)) AS label,
    x.reason, x.client_name, p.name AS parent_name, x.created_at, x.status, q.name AS decided_by_name, x.decided_at, x.outdated_why, x.context
  FROM proposals x LEFT JOIN devices d ON d.family_id = x.family_id AND d.id = x.device_id
  LEFT JOIN parents p ON p.family_id = x.family_id AND p.id = x.parent_id LEFT JOIN parents q ON q.family_id = x.family_id AND q.id = x.decided_by`;

/**
 * "Allow "Chatter Box"", and "allowing "Chatter Box"" for a sentence. For an AI app, the words
 * follow what a parent lets AI apps read: `labels` null names no app (the Apps category off: "Allow
 * an app", and screen time's apps counted), and `numbers` false no number or contact (the Calls
 * category off).
 */
export function changeWords(
  change: ProposalChange,
  label: string | null,
  labels: Labels | null = packageNames,
  opts: { numbers?: boolean } = {},
): { title: string; gerund: string } {
  // Without the family's data at hand: proposalWords has each part in words.
  if (hasParts(change)) return partsTitle(change.kind, change.parts.length);
  switch (change.kind) {
    case "screen_time": {
      const words = screenTimeWords(change, labels).map((c) => c.words);
      const first = oneLine(words[0] ?? "a change", 120);
      const more = words.length > 1 ? ` (and ${words.length - 1} more change${words.length === 2 ? "" : "s"})` : "";
      return { title: `Change screen time: ${first}${more}`, gerund: `changing screen time: ${first}${more}` };
    }
    case "move_stage": {
      const name = `"${oneLine(change.stageName, 60)}"`;
      return { title: `Move to the stage ${name}`, gerund: `moving the phone to the stage ${name}` };
    }
    case "calls": {
      const words = callsWords(change, opts).map((c) => c.words);
      const first = oneLine(words[0] ?? "a change", 120);
      const lower = first.charAt(0).toLowerCase() + first.slice(1);
      const more = words.length > 1 ? ` (and ${words.length - 1} more change${words.length === 2 ? "" : "s"})` : "";
      return { title: `Change calls: ${lower}${more}`, gerund: `changing calls: ${lower}${more}` };
    }
    case "mobile_data":
      return wifiOnlyTitle(change.patch, labels);
    case "allow_app": {
      const name = labels === null ? "an app" : label ? `"${oneLine(label, 60)}"` : change.package;
      return { title: `Allow ${name}`, gerund: `allowing ${name}` };
    }
    case "resume":
      return { title: "Resume the paused phone", gerund: "resuming the paused phone" };
    case "lift_restriction": {
      // "Safe mode" reads "safe mode" mid-sentence; "VPN settings" keeps its capitals.
      const name = RESTRICTION_NAMES[change.restriction];
      const what = /^[A-Z]{2}/.test(name) ? name : name.charAt(0).toLowerCase() + name.slice(1);
      return { title: `Lift the lock on ${what}`, gerund: `lifting the lock on ${what}` };
    }
    case "web_filter_off":
      return { title: "Turn off the web filter", gerund: "turning off the web filter" };
    case "new_apps_allow":
      return { title: "Let new apps run without asking", gerund: "letting new apps run without asking" };
  }
}

export type ProposalDetail = { effect: "tightens" | "loosens" | "neither" | "watches" | "unwatches" | "access"; words: string };

/**
 * A proposal in words, with each change it makes where it has several: a parent's (the Approve
 * card, the Proposals page, the activity log), or with `reader.ai`, an AI app's, naming nothing
 * from a category a parent keeps from AI apps.
 */
export function proposalWords(db: DB, p: Pick<Proposal, "deviceId" | "change" | "label">, reader: Reader): { title: string; gerund: string; details?: ProposalDetail[] } {
  const change = p.change;
  if (hasParts(change)) {
    const words = partsWords(db, p.deviceId, change.kind, change.parts, reader);
    return { title: words.title, gerund: words.gerund, details: words.lines };
  }
  const apps = reader.ai === null || reader.ai.apps;
  const labels = apps ? (p.deviceId ? phoneLabels(db, p.deviceId) : packageNames) : null;
  const opts = { numbers: reader.ai === null || reader.ai.calls };
  const words = changeWords(change, apps ? p.label : null, labels, opts);
  const details =
    change.kind === "screen_time" ? screenTimeWords(change, labels) : change.kind === "calls" ? callsWords(change, opts) : change.kind === "mobile_data" ? mobileDataWords(change, labels) : undefined;
  return { ...words, ...(details ? { details } : {}) };
}

/** A parent's words, as of `now`, in the family's timezone. */
export const parentWords = (db: DB, p: Pick<Proposal, "deviceId" | "change" | "label">, now: number) => proposalWords(db, p, parentReader(getSettings(db).timezone, now));

/** What a proposal's Approve form carries besides the note: for stopping a kind of data, the fingerprint of what goes (family/collection.ts). */
export function approveFields(db: DB, p: Proposal, now: number): Record<string, string> {
  if (p.change.kind !== "phone" || !p.deviceId) return {};
  const stop = (p.change.parts as { what: string; category?: string }[]).find((x) => x.what === "stop_collecting");
  if (!stop?.category) return {};
  return { fingerprint: keptFor(db, p.deviceId, stop.category as Collected, now).fingerprint };
}

/** Why there's nothing to propose (the change wouldn't loosen anything now), or null. */
export function nothingToLoosen(db: DB, deviceId: string | null, change: ProposalChange, now: number): string | null {
  if (hasParts(change)) {
    if (!change.parts.length) return "It changes nothing.";
    const area = AREAS[change.kind];
    return change.parts.every((x) => partDone(area, db, deviceId, x, now)) ? "It changes nothing now: it's like that already." : null;
  }
  if (deviceId === null) return "It's about no phone.";
  const rules = getRules(db, deviceId);
  switch (change.kind) {
    case "allow_app":
      if (neverBlockedReason(db, deviceId, change.package)) return `${change.package} always runs: Belay never blocks it.`;
      return currentDecision(db, deviceId, change.package)?.state === "allowed" ? "That app is already allowed." : null;
    case "resume":
      return activePause(rules, now) ? null : "The phone isn't paused.";
    case "lift_restriction":
      return rules.restrictions[change.restriction] ? null : `${RESTRICTION_NAMES[change.restriction]} isn't locked.`;
    case "web_filter_off":
      return rules.privateDns ? null : "There's no web filter to turn off.";
    case "new_apps_allow":
      return rules.newApps === "ask" ? null : "New apps already run without asking.";
    case "screen_time": {
      if (emptyPatch(change.patch)) return "It changes nothing.";
      const applied = applyPatch(phoneRules(db, deviceId).rules, change.patch);
      return "rules" in applied && canonical(applied.rules) === canonical(phoneRules(db, deviceId).rules) ? "The phone's screen time is already like that." : null;
    }
    case "move_stage": {
      if (!getStage(db, change.stageId)) return "That stage was deleted.";
      return phoneRules(db, deviceId).stage?.stage.id === change.stageId ? "The phone is already on that stage." : null;
    }
    case "calls":
      if (emptyCallsPatch(change.patch)) return "It changes nothing.";
      return callsAlreadyApplied(callsSideOf(db, deviceId), change.patch) ? "The phone's calls are already like that." : null;
    case "mobile_data": {
      if (!change.patch.remove.length) return change.patch.add.length ? "It only tightens: an AI app applies that itself." : "It changes nothing.";
      const list = new Set(wifiOnlyPackages(db, deviceId));
      return change.patch.remove.some((p) => list.has(p)) ? null : "Those apps can use mobile data already: none of them is Wi-Fi only any more.";
    }
  }
}

/** The newest decision about one app on the phone (0: none). */
function latestDecisionId(db: DB, deviceId: string, pkg: string): number {
  return db.prepare<[string, string], { id: number | null }>("SELECT MAX(id) AS id FROM app_decisions WHERE app_decisions.family_id = @family AND device_id = ? AND package = ?").get(deviceId, pkg)?.id ?? 0;
}

/** What the change is about, now. */
function contextOf(db: DB, deviceId: string | null, change: ProposalChange, now: number): Context | null {
  if (deviceId === null) return null;
  switch (change.kind) {
    case "allow_app":
      return { kind: "allow_app", decision: latestDecisionId(db, deviceId, change.package) };
    case "resume": {
      const pause = activePause(getRules(db, deviceId), now);
      return pause ? { kind: "resume", until: pause.until, note: pause.note, set_at: pause.setAt } : null;
    }
    case "web_filter_off":
      return { kind: "web_filter_off", private_dns: getRules(db, deviceId).privateDns };
    case "move_stage": {
      const stage = phoneRules(db, deviceId).stage;
      return { kind: "move_stage", stage_id: stage?.stage.id ?? null, since: stage?.since ?? null };
    }
    default:
      return null;
  }
}

/**
 * Why approving the proposal now wouldn't do what it said when it was made, or null: it
 * wouldn't loosen anything any more, or what it was about changed since (a different pause, the
 * app's rule decided again, the kid's request for it answered, another web filter).
 */
export function outdatedBecause(db: DB, proposal: Proposal, now: number): string | null {
  const change = proposal.change;
  // Each part must still be as it was, and not be like that already; the rest may have changed.
  if (hasParts(change)) return partsOutdated(AREAS[change.kind], db, proposal.deviceId, change.parts, now);
  const nothing = nothingToLoosen(db, proposal.deviceId, change, now);
  if (nothing || proposal.deviceId === null) return nothing ?? "It's about no phone.";
  const deviceId = proposal.deviceId;
  const then = proposal.context;
  if (then?.kind === "allow_app" && change.kind === "allow_app") {
    if (latestDecisionId(db, deviceId, change.package) !== then.decision) return "The app's rule changed after this was proposed.";
    const answered = db
      .prepare<[string, string, number], { n: number }>(
        "SELECT COUNT(*) AS n FROM requests WHERE requests.family_id = @family AND device_id = ? AND package = ? AND answered_at > ? AND status IN ('declined', 'talk')",
      )
      .get(deviceId, change.package, proposal.createdAt);
    if (answered?.n) return "A parent answered the kid's request for this app after this was proposed.";
  }
  if (then?.kind === "resume" && change.kind === "resume") {
    const current = contextOf(db, deviceId, change, now);
    if (current?.kind === "resume" && (current.until !== then.until || current.note !== then.note || current.set_at !== then.set_at)) {
      return "The phone was paused again after this was proposed: it's a different pause now.";
    }
  }
  if (then?.kind === "web_filter_off" && change.kind === "web_filter_off" && getRules(db, deviceId).privateDns !== then.private_dns) {
    return "The web filter changed after this was proposed.";
  }
  // Screen time: each part it changes must still be as it was; the rest may have changed.
  if (change.kind === "screen_time") {
    const applied = applyPatch(phoneRules(db, deviceId).rules, change.patch);
    if ("outdated" in applied) return applied.outdated;
  }
  if (then?.kind === "move_stage" && change.kind === "move_stage") {
    const stage = phoneRules(db, deviceId).stage;
    if ((stage?.stage.id ?? null) !== then.stage_id || (stage?.since ?? null) !== then.since) return "The phone's stage changed after this was proposed.";
  }
  // Calls: each part it changes must still be as it was; the rest may have changed.
  if (change.kind === "calls") {
    const applied = applyCallsPatchTo(callsSideOf(db, deviceId), change.patch);
    if ("outdated" in applied) return applied.outdated;
  }
  return null;
}

/**
 * Records an AI app's proposal, in the activity log too. The same change still waiting is
 * returned instead of a second one.
 */
export function createProposal(
  db: DB,
  now: number,
  deviceId: string | null,
  change: ProposalChange,
  reason: string,
  by: { parentId: string; clientName: string },
): { proposal: Proposal; duplicate: boolean } {
  // Phase 11: Off belay is a parent's step on the parent page, never an AI app's, not even as a proposal.
  if (change.kind === "move_stage" && getStage(db, change.stageId)?.offBelay) {
    throw new RuleRefused("Only a parent moves a phone to Off belay, on the parent page: an AI app can't propose it.");
  }
  // A family's proposal is about no phone; every other kind names one.
  if ((deviceId === null) !== (hasParts(change) && AREAS[change.kind].family)) throw new Error("A proposal names a phone exactly when its kind is about one");
  return db.transaction(() => {
    const pkg = change.kind === "allow_app" ? change.package : null;
    const restriction = change.kind === "lift_restriction" ? change.restriction : null;
    const payload = payloadFor(change);
    // The same parts still waiting, whatever each was when proposed: what an AI app is told mustn't depend on that.
    const asked = (json: string | null) => (hasParts(change) ? canonical(readParts(AREAS[change.kind], payloadOf(json).parts).map(({ from: _from, ...rest }) => rest)) : json);
    const same = db
      .prepare<[string | null, string, string | null, string | null], { id: string; payload: string | null }>(
        "SELECT id, payload FROM proposals WHERE proposals.family_id = @family AND device_id IS ? AND kind = ? AND package IS ? AND restriction IS ? AND status = 'pending' ORDER BY created_at",
      )
      .all(deviceId, change.kind, pkg, restriction)
      .find((r) => asked(r.payload) === asked(payload));
    const id = same?.id ?? newId();
    if (!same) {
      const context = contextOf(db, deviceId, change, now);
      db.prepare(
        `INSERT INTO proposals (family_id, id, device_id, kind, package, restriction, payload, reason, client_name, parent_id, created_at, context)
         VALUES (@family, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(id, deviceId, change.kind, pkg, restriction, payload, reason.trim().slice(0, 1000), by.clientName, by.parentId, now, context ? JSON.stringify(context) : null);
    }
    const proposal = getProposal(db, id);
    if (!proposal) throw new Error("proposal vanished");
    if (!same) {
      audit(db, now, { kind: "ai", parentId: by.parentId, clientName: by.clientName }, "proposal.created", {
        deviceId,
        detail: { change: parentWords(db, proposal, now).title, package: pkg ?? undefined },
      });
    }
    return { proposal, duplicate: !!same };
  }).immediate();
}

/** How many proposals wait for a parent about one phone, or (null) about the whole family. */
export function pendingFor(db: DB, deviceId: string | null): number {
  return db.prepare<[string | null], { n: number }>("SELECT COUNT(*) AS n FROM proposals WHERE proposals.family_id = @family AND device_id IS ? AND status = 'pending'").get(deviceId)?.n ?? 0;
}

export function getProposal(db: DB, id: string): Proposal | null {
  const row = db.prepare<[string], ProposalRow>(`${SELECT} WHERE x.family_id = @family AND x.id = ?`).get(id);
  return row ? toProposal(row) : null;
}

/** Waiting ones first, then newest first. */
/** `deviceId` null: only the ones about the whole family. */
export function listProposals(db: DB, filter: { status?: ProposalStatus; deviceId?: string | null; limit?: number } = {}): Proposal[] {
  const where: string[] = [];
  const args: (string | number | null)[] = [];
  if (filter.status) {
    where.push("x.status = ?");
    args.push(filter.status);
  }
  if (filter.deviceId !== undefined) {
    where.push("x.device_id IS ?");
    args.push(filter.deviceId);
  }
  return db
    .prepare<(string | number | null)[], ProposalRow>(
      `${SELECT} WHERE x.family_id = @family${where.map((w) => ` AND ${w}`).join("")} ORDER BY x.status = 'pending' DESC, x.created_at DESC, x.rowid DESC LIMIT ?`,
    )
    .all(...args, filter.limit ?? 200)
    .map(toProposal);
}

export function pendingProposalCount(db: DB): number {
  return db.prepare<[], { n: number }>("SELECT COUNT(*) AS n FROM proposals WHERE proposals.family_id = @family AND status = 'pending'").get()?.n ?? 0;
}

export type Decided = { ok: true; proposal: Proposal; applied?: Applied } | { ok: false; reason: string; outdated?: boolean };

/**
 * A parent approves a proposal: the change is applied in their name, with their note (for an
 * app, the note goes with the kid's request's answer too). One that's out of date
 * (outdatedBecause) is marked so instead, and nothing changes. Stopping a kind of data needs the
 * fingerprint the Approve card showed (approveFields): what goes must be what the parent saw.
 */
export function approveProposal(ctx: PolicyContext, id: string, parentId: string, note: string | null = null, opts: { fingerprint?: string } = {}): Decided {
  const { db, now } = ctx;
  return db.transaction((): Decided => {
    const proposal = getProposal(db, id);
    if (!proposal) return { ok: false, reason: "There's no such proposal." };
    if (proposal.status !== "pending") return { ok: false, reason: `It was already ${proposal.status === "outdated" ? "out of date" : proposal.status}.` };
    const parent = { kind: "parent", parentId } as const;
    const change = proposal.change;
    const title = parentWords(db, proposal, now).title;
    const why = outdatedBecause(db, proposal, now);
    if (why) {
      db.prepare("UPDATE proposals SET status = 'outdated', decided_by = ?, decided_at = ?, outdated_why = ? WHERE proposals.family_id = @family AND id = ?").run(parentId, now, why, id);
      audit(db, now, parent, "proposal.outdated", {
        deviceId: proposal.deviceId,
        detail: { change: title, client: proposal.clientName, why },
      });
      return { ok: false, outdated: true, reason: why };
    }
    if (hasParts(change)) {
      const applied = AREAS[change.kind].apply(ctx, proposal.deviceId, change.parts, parent, { proposalId: proposal.id, fingerprint: opts.fingerprint });
      db.prepare("UPDATE proposals SET status = 'approved', decided_by = ?, decided_at = ? WHERE proposals.family_id = @family AND id = ?").run(parentId, now, id);
      audit(db, now, parent, "proposal.approved", { deviceId: proposal.deviceId, detail: { change: title, client: proposal.clientName } });
      return { ok: true, proposal: { ...proposal, status: "approved", decidedAt: now }, applied };
    }
    if (proposal.deviceId === null) throw new Error("This kind of proposal is about a phone");
    const deviceId = proposal.deviceId;
    switch (change.kind) {
      case "allow_app":
        decideApp(ctx, deviceId, change.package, "allowed", parent, { note, proposalId: proposal.id });
        break;
      case "resume":
        resumePhone(ctx, deviceId, parent);
        break;
      case "lift_restriction":
        setRestrictions(ctx, deviceId, { [change.restriction]: false }, parent);
        break;
      case "web_filter_off":
        setWeb(ctx, deviceId, { privateDns: null }, parent);
        break;
      case "new_apps_allow":
        setNewApps(ctx, deviceId, "allow", parent);
        break;
      case "screen_time": {
        const current = phoneRules(db, deviceId);
        const patched = applyPatch(current.rules, change.patch);
        // outdatedBecause checked it; this keeps it true.
        if ("outdated" in patched) throw new Error(patched.outdated);
        setPhoneRules(ctx, deviceId, patched.rules, parent, { proposalId: proposal.id });
        break;
      }
      case "move_stage":
        moveToStage(ctx, deviceId, change.stageId, parent, { proposalId: proposal.id });
        break;
      case "calls":
        applyCallsPatch(ctx, deviceId, change.patch, parent, { proposalId: proposal.id });
        break;
      case "mobile_data":
        changeWifiOnly(ctx, deviceId, change.patch, parent, { proposalId: proposal.id });
        break;
    }
    db.prepare("UPDATE proposals SET status = 'approved', decided_by = ?, decided_at = ? WHERE proposals.family_id = @family AND id = ?").run(parentId, now, id);
    audit(db, now, parent, "proposal.approved", { deviceId, detail: { change: title, client: proposal.clientName } });
    return { ok: true, proposal: { ...proposal, status: "approved", decidedAt: now } };
  }).immediate();
}

/** A parent rejects a proposal: nothing changes on the phone. */
export function rejectProposal(db: DB, now: number, id: string, parentId: string): Decided {
  return db.transaction((): Decided => {
    const proposal = getProposal(db, id);
    if (!proposal) return { ok: false, reason: "There's no such proposal." };
    if (proposal.status !== "pending") return { ok: false, reason: `It was already ${proposal.status}.` };
    db.prepare("UPDATE proposals SET status = 'rejected', decided_by = ?, decided_at = ? WHERE proposals.family_id = @family AND id = ?").run(parentId, now, id);
    audit(db, now, { kind: "parent", parentId }, "proposal.rejected", {
      deviceId: proposal.deviceId,
      detail: { change: parentWords(db, proposal, now).title, client: proposal.clientName },
    });
    return { ok: true, proposal: { ...proposal, status: "rejected", decidedAt: now } };
  }).immediate();
}
