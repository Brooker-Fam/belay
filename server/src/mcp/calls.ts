/**
 * Phase 5 over MCP (docs/design/phase5-calls-texts.md, "MCP"): get_contacts, the call rules and
 * the contacts, always (names under `untrusted`; other people's numbers only with the `calls`
 * scope); get_calls, the call records, under the `calls` scope, which is off for every family until
 * a parent turns it on; and change_calls, which applies a change to the call rules only when every
 * part of it tightens, and otherwise records a proposal a parent approves. Calls' settings (on or
 * off, recording, the private numbers, the kid's own number and the phone's emergency card) are
 * only ever a proposal (family/parts/calls.ts): they decide what Belay collects, or who always
 * rings. The kid's contact requests are answered with answer_request. Every call is in the activity
 * log, and so is each change refused (once an hour per reason).
 *
 * With the scope off, nothing here says anything about a number: change_calls takes none (its
 * answer about a guessed number would say whose it is: a contact's, on the emergency card, blocked),
 * and the proposals waiting name no number or contact. A private number, the kid's own and the
 * emergency card's are never an AI app's to read, whatever the scope: proposing one gets the same
 * answer whatever the phone has.
 */
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";
import { audit } from "../audit.js";
import type { Deps } from "../deps.js";
import { e164, ruleId } from "../device/schemas.js";
import { type CallsOps, applyCallsPatch, applyOps } from "../family/calls/changes.js";
import { classifyCallsChange } from "../family/calls/classify.js";
import { CALL_LIMITS, cleanNumber, numberProblem } from "../family/calls/numbers.js";
import { patchOf, settle, sideOf, sideProblem } from "../family/calls/patch.js";
import { listCallRecords } from "../family/calls/records.js";
import { callSettings, listContacts, listNumbers, proposedContactId } from "../family/calls/store.js";
import { NO_NUMBER_OUT, OUTCOME_WORDS, REASON_WORDS, callChangeSentence, callsSummary, rulesInWords } from "../family/calls/words.js";
import { type DeviceRow, findDeviceByName, listDevices } from "../family/devices.js";
import { parentNumbersFor, phoneHelp } from "../family/kidside.js";
import { cleanNumbers } from "../family/kidside-changes.js";
import type { CallSettingsPart } from "../family/parts/calls.js";
import { type Changer, type PolicyContext, RuleRefused } from "../family/policy.js";
import { MAX_PENDING_PROPOSALS, changeWords, createProposal, listProposals } from "../family/proposals.js";
import { recentRequests } from "../family/requests.js";
import { notifyParents, proposalNotice } from "../push.js";
import { AI_SCOPES, getSettings, parentNumbersProblem } from "../settings.js";
import { durations, formatDuration, isoInZone, parseWhen } from "../time.js";
import { type RefusedWhy, aiRefused } from "./limits.js";
import { applyOrPropose } from "./parts.js";
import type { Caller } from "./server.js";

const READ = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false } as const;
const TIGHTEN = { readOnlyHint: false, destructiveHint: true, openWorldHint: false } as const;

const result = (value: unknown): CallToolResult => ({ content: [{ type: "text", text: JSON.stringify(value) }] });
const refusal = (message: string): CallToolResult => ({ content: [{ type: "text", text: message }], isError: true });

const deviceParam = z.string().min(1).max(100).describe("The phone's name, as list_devices shows it");
const action = z.enum(["reject", "voicemail", "ring"]);
/** The most days get_calls reads at once. */
const MAX_DAYS = 92;

export const ALWAYS =
  "911, 988 and every emergency number always work, in Belay's own code on the phone, whatever these rules say: the kid can always call them, and a call from 911 or another emergency number always rings unless the phone network says its caller ID is fake. For 2 hours after the kid calls one of them, or taps Belay's button to text 911 or 988, every caller rings. Belay never records calls with them.";

/** The Calls category's name in Settings. */
const CALLS = AI_SCOPES.calls.split(":")[0] ?? "Calls";

/**
 * A contact's `texts`, over MCP: Belay doesn't decide who may text (Phase 5's texts, Option A:
 * Google Messages is the texting app), so the phone ignores it; it's kept for when Belay is the
 * texting app.
 */
const TEXTS = `Not enforced: Google Messages is the kid's texting app, and Belay doesn't decide who may text, so texting works with anyone but a blocked number, whatever each contact's can_text says. Any contact counts as known to text alerts.`;
const TEXTS_REFUSED =
  "Nothing changed: Belay doesn't decide who may text (Google Messages is the texting app, so texting works with anyone, whatever a contact's texts says), so leave texts out. Blocking a number stops both its calls and its texts.";

/**
 * change_calls' one answer to a change that names a number while the Calls category is off: the
 * same whatever the number, since anything else (whose it is, on the emergency card, blocked or
 * not) would tell an AI app what a parent keeps from it.
 */
const NUMBERS_OFF = `Not done: a parent turned off AI access to calls in Belay's settings (it starts off), so change_calls takes no phone numbers: none to block, unblock or make private, no contact's numbers, and not the kid's own number or the emergency card's. You can still change the call rules, and change or remove contacts by id without their numbers. A parent can block a number or add a contact on the phone's Calls tab, or tick "${CALLS}" in Settings to let AI apps see calls.`;

/** change_calls' settings, each only ever a proposal (family/parts/calls.ts), and never with the call rules. */
const SETTINGS = ["on", "log", "private_numbers", "kid_number", "parent_numbers"] as const;

export function registerCallsTools(server: McpServer, deps: Deps, caller: Caller): void {
  const { db } = caller;
  const ai: Changer = { kind: "ai", parentId: caller.parentId, clientName: caller.clientName };
  const ctx = (): PolicyContext => ({
    db,
    now: deps.now(),
    changed: (id) => {
      deps.waiters.changed(id);
    },
  });
  const tz = () => getSettings(db).timezone;
  const iso = (ms: number | null | undefined) => (ms == null ? null : isoInZone(ms, tz()));
  const scopeOn = () => getSettings(db).aiScopes.calls;
  const scopeOff = (): CallToolResult | null =>
    scopeOn()
      ? null
      : refusal(
          `A parent turned off AI access to calls in Belay's settings (it starts off), so this isn't available. You can still see a phone's call rules and contacts' names, with get_contacts. To change it, a parent ticks "${CALLS}" in Settings.`,
        );
  const logRead = (what: string, deviceId: string) => {
    audit(db, deps.now(), ai, "ai.read", { deviceId, detail: { what } });
  };
  const phone = (name: string): DeviceRow | CallToolResult => {
    const row = findDeviceByName(db, name);
    if (row) return row;
    const names = listDevices(db, getSettings(db), deps.now()).map((d) => d.name);
    return refusal(names.length ? `No phone is called "${name}". The phones are: ${names.join(", ")}.` : "No phones are enrolled yet.");
  };
  const isRefusal = (v: DeviceRow | CallToolResult): v is CallToolResult => "content" in v;
  const parentsPage = (path: string) => `${deps.config.publicUrl}${path}`;

  // ── get_contacts ───────────────────────────────────────────────────

  server.registerTool(
    "get_contacts",
    {
      title: "A phone's call rules and contacts",
      description:
        "One phone's calls: whether Belay is its phone app (calls on or off), who may call the kid and whom the kid may call, quiet times, whether calls are recorded, the approved contacts (with ids, for change_calls: each one's name, whether they may call, whether they may text (not enforced: Google Messages is the texting app, so texting works with anyone), and whether they're a parent, who always rings and is on the kid's emergency card), the blocked numbers, how many private numbers there are, and changes AI apps proposed that wait for a parent. Contacts' and blocked numbers need the Calls category. 911, 988 and emergency numbers always work, whatever the rules.",
      inputSchema: { device: deviceParam },
      annotations: READ,
    },
    ({ device }) => {
      const row = phone(device);
      if (isRefusal(row)) return row;
      const s = callSettings(db, row.id);
      const numbers = scopeOn();
      logRead("the phone's call rules and contacts", row.id);
      const contacts = listContacts(db, row.id);
      const blocked = listNumbers(db, row.id, "blocked");
      const requests = getSettings(db).aiScopes.requests ? recentRequests(db, deps.now(), { deviceId: row.id, kind: "contact", status: "pending" }).length : null;
      const card = parentNumbersFor(db, row.id);
      return result({
        phone: row.name,
        calls: callsSummary(s),
        ...(s?.enabled ? { rules: rulesInWords(s) } : { rules: "Calls are off: Belay isn't the phone app on this phone, so it doesn't decide who rings. Turning them on is a parent's to approve: change_calls with on proposes it." }),
        always: ALWAYS,
        texts: TEXTS,
        contacts: contacts.map((c) => ({
          id: c.id,
          can_call: c.calls,
          can_text: c.texts,
          ...(c.parent ? { parent: "always rings, even at quiet times, and is on the kid's emergency card" } : {}),
          ...(numbers ? {} : { numbers: c.numbers.length }),
          untrusted: { name: c.name, ...(numbers ? { numbers: c.numbers } : {}) },
        })),
        ...(numbers
          ? {}
          : {
              note: "Contacts' numbers and blocked numbers are hidden: a parent turned off AI access to calls (it starts off). So are the numbers and contacts in proposals waiting, and change_calls takes no numbers.",
            }),
        blocked_numbers: numbers ? blocked.map((b) => ({ number: b.number, blocked: iso(b.addedAt), by: b.clientName ? `${b.clientName}, through ${b.addedBy ?? "a parent"}'s connection` : (b.addedBy ?? "the server's admin command") })) : blocked.length,
        private_numbers: `${listNumbers(db, row.id, "private").length} (Belay never records them; only a parent sees which)`,
        ...(card.length ? { emergency_card: `${card.length} number${card.length === 1 ? "" : "s"} from the family's emergency card, besides the parent contacts` } : {}),
        ...(requests !== null ? { contact_requests_waiting: requests } : {}),
        proposals_waiting: listProposals(db, { deviceId: row.id, status: "pending" })
          .filter((p) => p.change.kind === "calls")
          .map((p) => ({ proposed: iso(p.createdAt), by: p.clientName, untrusted: { change: changeWords(p.change, p.label, undefined, { numbers }).title } })),
        how_to_change: `change_calls applies a change at once only when it only tightens; anything else becomes a proposal a parent approves on the parent page (${parentsPage("/proposals")}). Calls on or off, recording, private numbers, the kid's own number and the emergency card are proposals too, on their own; answer_request proposes an answer to the kid's contact requests.`,
      });
    },
  );

  // ── get_calls ──────────────────────────────────────────────────────

  server.registerTool(
    "get_calls",
    {
      title: "Calls",
      description:
        "A phone's calls, newest first: when, incoming or outgoing, what happened (answered, missed, refused, voicemail, or not placed because Belay didn't allow it) and why, how long, and the contact (or the number, for someone who isn't one). Never what was said, and never calls with 911, 988, an emergency number or a private number, or with a contact who has a private number: Belay doesn't record those. Only while the phone records calls. Times may be a date (2026-11-10, midnight in the family's timezone) or a date and time; the last 7 days by default, at most 92. Needs the Calls category, which is off until a parent turns it on.",
      inputSchema: {
        device: deviceParam,
        from: z.string().max(40).optional().describe("Start, like 2026-11-10 or 2026-11-10T15:00. Default: 7 days ago."),
        to: z.string().max(40).optional().describe("End (exclusive). Default: now."),
      },
      annotations: READ,
    },
    ({ device, from, to }) => {
      const off = scopeOff();
      if (off) return off;
      const row = phone(device);
      if (isRefusal(row)) return row;
      const zone = tz();
      const now = deps.now();
      const start = from ? parseWhen(from, zone) : now - 7 * durations.DAY;
      const end = to ? parseWhen(to, zone) : now;
      if (start === null) return refusal("from must be a date like 2026-11-10 or a date and time like 2026-11-10T15:00.");
      if (end === null) return refusal("to must be a date like 2026-11-10 or a date and time like 2026-11-10T15:00.");
      if (end <= start) return refusal("to must be after from.");
      if (end - start > MAX_DAYS * durations.DAY) return refusal(`Ask for at most ${MAX_DAYS} days at a time.`);
      const s = callSettings(db, row.id);
      const records = listCallRecords(db, row.id, { from: start, to: end, limit: 500 });
      const names = new Map(listContacts(db, row.id).map((c) => [c.id, c.name]));
      logRead(`calls from ${iso(start) ?? ""} to ${iso(end) ?? ""}`, row.id);
      return result({
        phone: row.name,
        from: iso(start),
        to: iso(end),
        calls: callsSummary(s),
        records: records.map((r) => ({
          when: iso(r.at),
          direction: r.direction === "in" ? "incoming" : "outgoing",
          outcome: OUTCOME_WORDS[r.outcome],
          ...(r.reason ? { why: REASON_WORDS[r.reason] } : {}),
          ...(r.durationS > 0 ? { duration: formatDuration(r.durationS * 1000) } : {}),
          ...(r.contactId !== null
            ? { who: names.has(r.contactId) ? "a contact" : "a contact who has been removed since", untrusted: { contact: names.get(r.contactId) ?? r.contactName ?? "" } }
            : r.number !== null
              ? { who: "someone who isn't a contact", number: r.number }
              : { who: r.direction === "out" ? NO_NUMBER_OUT : "no caller ID" }),
        })),
        ...(records.length === 0 ? { note: s?.enabled && s.log ? "No calls in that time." : "The phone records calls only while a parent has turned that on; then calls show here." } : {}),
        reminder: "A call is a fact, not a verdict about the kid: report it plainly, and don't guess who someone is or why they called. Other people's numbers are private: share them only with the parent who asked.",
      });
    },
  );

  // ── change_calls ───────────────────────────────────────────────────

  const contactInput = z.strictObject({
    name: z.string().min(1).max(CALL_LIMITS.contactName).describe("The family's name for them, like Grandma: the kid sees it"),
    numbers: z.array(e164).min(1).max(CALL_LIMITS.numbersPerContact).describe("E.164, like +15555550100"),
    calls: z.boolean().optional().describe("May call and be called. Default true."),
    texts: z.boolean().optional().describe("Leave it out: Belay doesn't decide who may text (Google Messages is the texting app), so it's refused"),
    parent: z.boolean().optional().describe("A parent: always rings, and on the kid's emergency card. Default false."),
  });
  const numbers = z.array(z.string().min(1).max(40)).max(20);
  const contactChange = z.strictObject({
    id: ruleId.describe("The contact's id, as get_contacts shows it"),
    name: z.string().min(1).max(CALL_LIMITS.contactName).optional(),
    numbers: z.array(e164).min(1).max(CALL_LIMITS.numbersPerContact).optional().describe("The whole list"),
    calls: z.boolean().optional(),
    texts: z.boolean().optional().describe("Leave it out: Belay doesn't decide who may text (Google Messages is the texting app), so it's refused"),
    parent: z.boolean().optional(),
  });

  server.registerTool(
    "change_calls",
    {
      title: "Change calls",
      description:
        "Changes who may call the kid and whom the kid may call, on a phone whose calls are on: the call rules (mode, unknown, withheld, outgoing, quiet), contacts (add, or change or remove by id from get_contacts) and blocked numbers. A change that only tightens (like only contacts, quiet on, blocking a number) applies at once; use it only when the parent asks. Anything else, or a mix, or anything that takes from a parent contact, becomes a proposal a parent approves. Calls' settings, on their own, are always a proposal: calls on or off, recording, private numbers, the kid's own number and the phone's emergency card. It can't block 911, 988 or an emergency number (they always work) or a contact's number; while the phone has numbers Belay doesn't show AI apps (private ones, or the emergency card's), every block is a proposal a parent checks. With the Calls category off (it starts off), it takes no phone numbers; the rules, and contacts by id without their numbers, don't need it. Belay doesn't decide who may text (Google Messages is the texting app, so texting works with anyone), so a contact's texts isn't something it changes; blocking a number stops its texts too.",
      inputSchema: {
        device: deviceParam,
        change: z
          .strictObject({
            mode: z.enum(["open", "contacts"]).optional().describe("open: anyone can call; contacts: only contacts who may call"),
            unknown: action.optional().describe("With only contacts: callers who aren't contacts"),
            withheld: action.optional().describe("Callers with no caller ID"),
            outgoing: z.enum(["contacts", "any"]).optional().describe("Whom the kid can call: only contacts, or any number"),
            quiet: z.boolean().optional().describe("At bedtime and school times, only parents (and emergency numbers) ring"),
            add_contacts: z.array(contactInput).max(50).optional().describe("Needs the Calls category: their numbers"),
            change_contacts: z.array(contactChange).max(50).optional().describe("A contact's numbers need the Calls category"),
            remove_contacts: z.array(ruleId).max(50).optional().describe("Ids of contacts to remove"),
            block_numbers: z.array(z.string().min(1).max(40)).max(50).optional().describe("Numbers to block, E.164; needs the Calls category"),
            unblock_numbers: z.array(z.string().min(1).max(40)).max(50).optional().describe("Numbers to unblock; needs the Calls category"),
            on: z.boolean().optional(),
            log: z.boolean().optional().describe("Record calls"),
            private_numbers: z.strictObject({ add: numbers.optional(), remove: numbers.optional() }).optional(),
            kid_number: z.string().min(1).max(40).nullable().optional(),
            parent_numbers: z
              .array(z.strictObject({ name: z.string().min(1).max(40), number: z.string().min(1).max(40) }))
              .max(4)
              .nullable()
              .optional()
              .describe("Emergency card; null: the family's"),
          })
          .describe("What to change"),
        reason: z.string().min(1).max(1000).describe("Why, in a sentence or two, for the parent"),
      },
      annotations: { ...TIGHTEN, idempotentHint: false },
    },
    ({ device, change, reason }) => {
      const row = phone(device);
      if (isRefusal(row)) return row;
      // What the server refuses is in the activity log, once an hour per reason: a parent sees what an AI app tried.
      const refused = (why: RefusedWhy, text: string): CallToolResult => {
        aiRefused(deps, caller, "change_calls", row.id, why);
        return refusal(text);
      };
      if (row.revoked_at !== null) return refused("other", `${row.name} is disconnected, so Belay can't change anything on it.`);
      const asked = Object.keys(change);
      const settings = asked.filter((k) => (SETTINGS as readonly string[]).includes(k));
      if (settings.length && settings.length < asked.length) {
        return refused("other", "Nothing changed: propose calls' settings (on or off, recording, private numbers, the kid's number, the emergency card) on their own, without the call rules.");
      }
      // Before anything looks at a number: the answer is the same whatever it is.
      const namesNumbers = !!(
        change.block_numbers?.length ||
        change.unblock_numbers?.length ||
        change.add_contacts?.length ||
        change.change_contacts?.some((c) => c.numbers !== undefined) ||
        change.private_numbers ||
        change.kid_number !== undefined ||
        change.parent_numbers !== undefined
      );
      if (namesNumbers && !scopeOn()) return refused("numbers", NUMBERS_OFF);
      if (settings.length) {
        // A number's problem is about the number alone (its form, 911's), never about what the phone has.
        const parts: CallSettingsPart[] = [];
        const s = callSettings(db, row.id);
        if (change.on !== undefined) parts.push({ what: "on", from: s?.enabled ?? false, to: change.on });
        if (change.log !== undefined) parts.push({ what: "log", from: s?.log ?? false, to: change.log });
        const current = change.private_numbers ? sideOf(db, row.id).privateNumbers : [];
        for (const [typed, to] of [...(change.private_numbers?.add ?? []).map((n) => [n, true] as const), ...(change.private_numbers?.remove ?? []).map((n) => [n, false] as const)]) {
          const problem = to ? numberProblem(typed, "private") : null;
          const number = cleanNumber(typed);
          if (problem || !e164.safeParse(number).success) return refused("other", `Nothing changed. ${problem ?? "Write each number in international form, like +15555550123."}`);
          parts.push({ what: "private", number, from: current.includes(number), to });
        }
        const help = change.kid_number !== undefined || change.parent_numbers !== undefined ? phoneHelp(db, row.id) : null;
        if (change.kid_number !== undefined) {
          const number = change.kid_number === null ? null : cleanNumber(change.kid_number);
          if (number !== null && !e164.safeParse(number).success) return refused("other", "Nothing changed. Write the kid's number in international form, like +15555550123.");
          parts.push({ what: "kid_number", from: help?.kidNumber ?? null, to: number });
        }
        if (change.parent_numbers !== undefined) {
          const card = change.parent_numbers === null ? null : cleanNumbers(change.parent_numbers);
          const problem = card === null ? null : parentNumbersProblem(card);
          if (problem) return refused("other", `Nothing changed. ${problem}`);
          parts.push({ what: "parent_numbers", from: help?.ownParentNumbers?.map((n) => ({ name: n.name, number: n.number })) ?? null, to: card });
        }
        return applyOrPropose(deps, caller, { tool: "change_calls", kind: "call_settings", phone: row, parts, reason });
      }
      // Never "done" for something the phone ignores: Belay doesn't decide who may text.
      if ([...(change.add_contacts ?? []), ...(change.change_contacts ?? [])].some((c) => c.texts !== undefined)) return refused("texts", TEXTS_REFUSED);
      const s = callSettings(db, row.id);
      if (!s?.enabled) {
        return refused(
          "other",
          `Calls are off for ${row.name}: Belay isn't its phone app, so it doesn't decide who rings or block numbers. Turning calls on is a parent's to approve: propose it with on, on its own.`,
        );
      }
      const now = deps.now();
      const current = sideOf(db, row.id);
      const ops: CallsOps = change;
      const wanted = applyOps(current, ops, (contact) => proposedContactId(row.id, contact.name, contact.numbers));
      if ("problem" in wanted) return refused("other", wanted.problem);
      const { side } = settle(current, wanted.side);
      const card = parentNumbersFor(db, row.id).map((p) => p.number);
      // Numbers an AI app doesn't see: the private ones, and the card's that aren't a contact's. While a
      // phone has any, every block an AI app asks for is a proposal, so its answer is the same whatever
      // the number (a refusal would tell which numbers are private); a parent's approval checks them.
      const contactNumbers = new Set(current.contacts.flatMap((c) => c.numbers));
      const hidden = current.privateNumbers.length > 0 || card.some((n) => !contactNumbers.has(n));
      const askParent = hidden && side.blockedNumbers.some((n) => !current.blockedNumbers.includes(n));
      const problem = sideProblem(current, side, { emergencyCard: card, ai: true, askParent });
      if (problem) return refused("other", `Nothing changed. ${problem}`);
      const classification = classifyCallsChange(current, side);
      const patch = patchOf(current, side);
      if (classification.none) return refusal(`Nothing to change: ${row.name}'s calls are already like that.`);
      const changes = classification.changes.map((c) => ({ effect: c.effect, untrusted: { change: callChangeSentence(c) } }));
      if (classification.onlyTightens && !askParent) {
        try {
          const done = applyCallsPatch(ctx(), row.id, patch, ai);
          caller.receipt?.({ tool: "change_calls", device: row.id, outcome: "recorded", version: done.version });
          return result({
            phone: row.name,
            status: "done: it only tightens, so it applies at once",
            changes,
            version: done.version,
            what_happens: "The phone gets it within seconds if it's online, or as soon as it's back online.",
            always: ALWAYS,
            reminder: "Only a parent can loosen it again, on the parent page. To suggest that, use change_calls: it becomes a proposal.",
          });
        } catch (error) {
          if (error instanceof RuleRefused) return refused("other", error.message);
          throw error;
        }
      }
      if (listProposals(db, { deviceId: row.id, status: "pending", limit: MAX_PENDING_PROPOSALS }).length >= MAX_PENDING_PROPOSALS) {
        return refused("other", `${MAX_PENDING_PROPOSALS} proposals for ${row.name} are already waiting. Ask the parent to look at them on the Proposals page first.`);
      }
      const made = createProposal(db, now, row.id, { kind: "calls", patch }, reason, { parentId: caller.parentId, clientName: caller.clientName });
      caller.proposed?.(made.proposal);
      const words = changeWords(made.proposal.change, null);
      if (!made.duplicate && deps.limits.noticesPerPhone.hit(row.id).ok) notifyParents(deps, db, proposalNotice(row.name, caller.clientName, words.gerund));
      return result({
        phone: row.name,
        status: "proposed: waiting for a parent to approve or reject it",
        why:
          classification.effect === "loosens"
            ? "Part of it loosens who may call the kid or whom they may call, so a parent decides."
            : askParent && classification.onlyTightens
              ? "On this phone a parent decides about every number an AI app asks to block: it has numbers Belay doesn't show AI apps (private ones, or ones on the kid's emergency card), and a parent checks the number against them."
              : "It doesn't only tighten the rules (a new name, or something about a parent contact), so a parent decides.",
        changes,
        ...(made.duplicate ? { note: "The same change was already proposed, and is still waiting." } : {}),
        where: parentsPage("/proposals"),
        reminder: "Nothing has changed yet. Tell the parent it's waiting for them on the Proposals page; don't say it's done.",
      });
    },
  );
}
