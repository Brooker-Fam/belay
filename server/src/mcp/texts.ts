/**
 * Phase 5's texts over MCP (docs/design/phase5-calls-texts.md, "Texts"): get_text_alerts, the
 * possible dangers Belay's rules found in a phone's texts (the kind, with whom and when, and at
 * tier 3 the one message), under the `text_alerts` scope, which is off for every family until a
 * parent turns it on. Never the conversations (the server has none), and never the day's counts of
 * who the kid texts: those are for the parents' page alone. A contact's name and a tier-3 message
 * are the family's, the kid's or someone else's words: they sit under `untrusted`. change_texts
 * proposes turning texts on or off, the tier, the self-harm alerts, or marking alerts a mistake,
 * under the same scope: what Belay reads is a parent's choice, so each is a proposal a parent
 * approves (mcp/parts.ts), never applied by an AI app. Every read is in the activity log.
 */
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";
import { audit } from "../audit.js";
import type { Deps } from "../deps.js";
import { listContacts } from "../family/calls/store.js";
import { type DeviceRow, findDeviceByName, listDevices } from "../family/devices.js";
import type { Changer } from "../family/policy.js";
import { listTextAlerts, textSettings } from "../family/texts/store.js";
import { CATEGORY_ABOUT, CATEGORY_NAMES, NEVER_READ, textsSummary } from "../family/texts/words.js";
import type { TextsPart } from "../family/parts/texts.js";
import { DEFAULT_TEXTS, getTextAlert } from "../family/texts/store.js";
import { AI_SCOPES, getSettings } from "../settings.js";
import { durations, isoInZone, parseWhen } from "../time.js";
import { PROPOSE, applyOrPropose, refusedBy } from "./parts.js";
import type { Caller } from "./server.js";

const READ = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false } as const;

const result = (value: unknown): CallToolResult => ({ content: [{ type: "text", text: JSON.stringify(value) }] });
const refusal = (message: string): CallToolResult => ({ content: [{ type: "text", text: message }], isError: true });

const deviceParam = z.string().min(1).max(100).describe("The phone's name, as list_devices shows it");
/** The most days get_text_alerts reads at once, and alerts it lists. */
const MAX_DAYS = 92;
const MAX_ALERTS = 200;

/** The design's sentence (docs/design/phase5-calls-texts.md, "MCP"), with every answer get_text_alerts gives. */
export const TEXT_ALERTS_REMINDER =
  "A text alert is a possible concern found by simple rules on the phone, not a fact about the kid. Never quote a flagged line back as if it were the kid's whole conversation, and never guess at what the kid meant. 988 conversations are private: Belay never sees them.";

/** The Text alerts category's name in Settings. */
const TEXT_ALERTS = AI_SCOPES.text_alerts.split(":")[0] ?? "Text alerts";

export function registerTextsTools(server: McpServer, deps: Deps, caller: Caller): void {
  const { db } = caller;
  const ai: Changer = { kind: "ai", parentId: caller.parentId, clientName: caller.clientName };
  const tz = () => getSettings(db).timezone;
  const iso = (ms: number) => isoInZone(ms, tz());
  const offWords = `A parent turned off AI access to text alerts in Belay's settings (it starts off), so this isn't available. To change it, a parent ticks "${TEXT_ALERTS}" in Settings.`;
  const scopeOff = (): CallToolResult | null => (getSettings(db).aiScopes.text_alerts ? null : refusal(offWords));
  const phone = (name: string): DeviceRow | CallToolResult => {
    const row = findDeviceByName(db, name);
    if (row) return row;
    const names = listDevices(db, getSettings(db), deps.now()).map((d) => d.name);
    return refusal(names.length ? `No phone is called "${name}". The phones are: ${names.join(", ")}.` : "No phones are enrolled yet.");
  };
  const isRefusal = (v: DeviceRow | CallToolResult): v is CallToolResult => "content" in v;

  server.registerTool(
    "get_text_alerts",
    {
      title: "Text alerts",
      description:
        "A phone's text alerts, newest first: possible dangers Belay's simple rules found in the kid's texts, on the phone (what kind, sent or received, with whom and when; at the tier a parent chose, the one message). Never a conversation, and never texts with 911, 988, an emergency, short or private number. Only while a parent has texts on. Times as get_calls takes them; the last 7 days by default, at most 92. Needs the Text alerts category, which starts off.",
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
      const s = textSettings(db, row.id);
      const alerts = listTextAlerts(db, row.id, { from: start, to: end, limit: MAX_ALERTS });
      const names = new Map(listContacts(db, row.id).map((c) => [c.id, c.name]));
      audit(db, now, ai, "ai.read", { deviceId: row.id, detail: { what: `text alerts from ${iso(start)} to ${iso(end)}` } });
      return result({
        phone: row.name,
        from: iso(start),
        to: iso(end),
        texts: textsSummary(s),
        alerts: alerts.map((a) => {
          const contact = a.contactId !== null ? (names.get(a.contactId) ?? a.contactName) : null;
          return {
            id: a.id,
            when: iso(a.at),
            kind: CATEGORY_NAMES[a.category],
            about: CATEGORY_ABOUT[a.category],
            severity: a.severity,
            direction: a.direction === "in" ? "received" : "sent",
            ...(a.contactId !== null
              ? { who: names.has(a.contactId) ? "a contact" : "a contact who has been removed since" }
              : { who: "someone who isn't a contact", number: a.number }),
            ...(a.mistakeAt !== null ? { mistake: "A parent marked this alert a mistake: the rules found it wrongly." } : {}),
            rules_version: a.rulesVersion,
            ...(contact !== null || a.line !== null ? { untrusted: { ...(contact !== null ? { contact } : {}), ...(a.line !== null ? { message: a.line } : {}) } } : {}),
          };
        }),
        ...(alerts.length === MAX_ALERTS ? { note: `Only the newest ${MAX_ALERTS}: ask for a shorter time for the rest.` } : {}),
        ...(alerts.length === 0 ? { note: s?.enabled ? "No text alerts in that time." : "Belay reads texts only while a parent has turned texts on, on the phone's Texts tab; then alerts show here." } : {}),
        never_read: NEVER_READ,
        how_to_change:
          "Turning texts on or off, what Belay sends, the self-harm alerts and marking an alert a mistake (by its id) are a parent's: change_texts proposes them, for a parent to approve. Belay can't stop a text from arriving; blocking a number (change_calls, on a phone whose calls are on, if the parent asks) stops its texts and calls.",
        reminder: TEXT_ALERTS_REMINDER,
      });
    },
  );

  // ── change_texts ───────────────────────────────────────────────────

  server.registerTool(
    "change_texts",
    {
      title: "Change texts",
      description:
        "With the Text alerts category, proposes, for a parent to approve: texts on or off, what Belay sends (tier 1: who and when; 2: alerts; 3: alerts with the message), self-harm alerts, or alerts marked a mistake (ids from get_text_alerts; that deletes a kept message). Never at once: what Belay reads is a parent's choice.",
      inputSchema: {
        device: deviceParam,
        change: z.strictObject({
          on: z.boolean().optional(),
          tier: z.literal([1, 2, 3]).optional(),
          self_harm_alerts: z.boolean().optional(),
          mistakes: z.array(z.string().min(1).max(100)).max(20).optional(),
        }),
        reason: z.string().min(1).max(1000).describe("Why, for the parent"),
      },
      annotations: PROPOSE,
    },
    ({ device, change, reason }) => {
      const row = phone(device);
      if (isRefusal(row)) return row;
      // Before anything looks at the phone: the same answer whatever it has.
      if (scopeOff()) return refusedBy(deps, caller, "change_texts", row.id, "category", offWords);
      if (row.revoked_at !== null) return refusal(`${row.name} is disconnected, so Belay can't change anything on it.`);
      const s = textSettings(db, row.id);
      const parts: TextsPart[] = [];
      if (change.on !== undefined) parts.push({ what: "on", from: s?.enabled ?? false, to: change.on });
      if (change.tier !== undefined) parts.push({ what: "tier", from: s?.tier ?? DEFAULT_TEXTS.tier, to: change.tier });
      if (change.self_harm_alerts !== undefined) parts.push({ what: "self_harm", from: s?.selfHarmAlerts ?? DEFAULT_TEXTS.selfHarmAlerts, to: change.self_harm_alerts });
      for (const id of new Set(change.mistakes)) {
        const alert = getTextAlert(db, row.id, id);
        if (!alert) return refusal(`Nothing changed: ${row.name} has no text alert with the id ${id}. get_text_alerts lists them.`);
        parts.push({ what: "mistake", alert: alert.id, category: alert.category, at: alert.at, from: alert.mistakeAt !== null, to: true });
      }
      if (!parts.length) return refusal("Nothing to change: say what to change.");
      return applyOrPropose(deps, caller, { tool: "change_texts", kind: "texts", phone: row, parts, reason });
    },
  );
}
