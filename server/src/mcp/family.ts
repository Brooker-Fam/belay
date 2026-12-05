/**
 * The whole family's over MCP (docs/mcp.md, "Every action on the parent page, from the chat"):
 * change_family (its timezone, when a phone counts as silent, how long data is kept, the map site,
 * the family's emergency card) and change_stages (making, changing or deleting a stage; a stage's
 * rules are change_screen_time's, with for_stage), each only ever a proposal a parent approves
 * (family/parts); and open_parent_page, for what only a parent does, on the parent page: which
 * data AI apps may read, account and sign-in security, a phone's hardening and the rest. It answers
 * with one of PARENT_PAGES' paths (parent-pages.ts), in code, never a link the model wrote, and
 * Belay's chat shows it as a button under the answer.
 */
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import type { Deps } from "../deps.js";
import { cleanNumbers } from "../family/kidside-changes.js";
import { FamilyPart, KEEP, type KeepKey, familyProblem, keptNow } from "../family/parts/family.js";
import { type StagesPart, stageData } from "../family/parts/stages.js";
import { STAGE_LIMITS } from "../family/screentime/changes.js";
import { NO_RULES, type RuleSet, findStageByName, listStages, phoneRules } from "../family/screentime/rules.js";
import { PARENT_PAGES, PARENT_PAGE_KEYS } from "../parent-pages.js";
import { MAP_SITES, getSettings } from "../settings.js";
import { oneLine } from "../text.js";
import { PROPOSE, applyOrPropose, categoryOff, isRefusal, phoneNamed, refusal, refusedBy, result } from "./parts.js";
import type { Caller } from "./server.js";

const READ = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false } as const;
const reasonParam = z.string().min(1).max(1000).describe("Why, for the parent");
const KEEP_KEYS = Object.keys(KEEP) as [KeepKey, ...KeepKey[]];

export function registerFamilyTools(server: McpServer, deps: Deps, caller: Caller): void {
  const { db } = caller;

  // ── change_family ──────────────────────────────────────────────────

  server.registerTool(
    "change_family",
    {
      title: "Change the family's settings",
      description:
        "Proposes, for a parent to approve, the family's settings: timezone, hours until a quiet phone counts as silent, how long data is kept, the map site, and (with the Calls category) the family's emergency card. What AI apps may read: open_parent_page.",
      inputSchema: {
        change: z.strictObject({
          timezone: z.string().min(1).max(64).optional().describe("Like America/Toronto"),
          silent_hours: z.int().min(1).max(168).optional(),
          keep: z.partialRecord(z.enum(KEEP_KEYS), z.int().min(1).max(366)).optional(),
          map_site: z.enum(Object.keys(MAP_SITES) as [keyof typeof MAP_SITES]).optional(),
          parent_numbers: z
            .array(z.strictObject({ name: z.string().min(1).max(40), number: z.string().min(1).max(40) }))
            .max(4)
            .optional(),
        }),
        reason: reasonParam,
      },
      annotations: PROPOSE,
    },
    ({ change, reason }) => {
      // Before anything looks at the card: the same answer whatever it holds.
      if (change.parent_numbers && !getSettings(db).aiScopes.calls) return refusedBy(deps, caller, "change_family", null, "category", categoryOff("calls"));
      const s = getSettings(db);
      const parts: FamilyPart[] = [];
      if (change.timezone !== undefined) parts.push({ what: "timezone", from: s.timezone, to: change.timezone.trim() });
      if (change.silent_hours !== undefined) parts.push({ what: "silent_hours", from: s.silentHours, to: change.silent_hours });
      for (const [key, to] of Object.entries(change.keep ?? {}) as [KeepKey, number][]) parts.push({ what: "keep", key, from: keptNow(s, key), to });
      if (change.map_site !== undefined) parts.push({ what: "map_site", from: s.mapSite, to: change.map_site });
      if (change.parent_numbers !== undefined) {
        parts.push({ what: "parent_numbers", from: s.parentNumbers.map((n) => ({ name: n.name, number: n.number })), to: cleanNumbers(change.parent_numbers) });
      }
      // What's wrong with what was asked, the same whatever the settings are.
      for (const p of parts) {
        const parsed = FamilyPart.safeParse(p);
        const problem = familyProblem(p) ?? (parsed.success ? null : "Write each number in international form, like +15555550123.");
        if (problem) return refusal(`Nothing changed. ${problem}`);
      }
      if (!parts.length) return refusal("Nothing to change: say what to change.");
      return applyOrPropose(deps, caller, { tool: "change_family", kind: "family", phone: null, parts, reason });
    },
  );

  // ── change_stages ──────────────────────────────────────────────────

  server.registerTool(
    "change_stages",
    {
      title: "Change the stages",
      description:
        "With the Stage and agreement category, proposes, for a parent to approve, a new stage (rules copied from a phone or a stage, or none), a stage's name, number or how-to-reach words (the kid reads them), or deleting one no phone is on. Its rules: change_screen_time's for_stage. Never Off belay.",
      inputSchema: {
        action: z.enum(["add", "change", "delete"]),
        stage: z.string().min(1).max(STAGE_LIMITS.name).describe("Its name; for add, the new one's"),
        new_name: z.string().min(1).max(STAGE_LIMITS.name).optional(),
        number: z.int().min(1).max(99).optional(),
        how: z.string().min(1).max(STAGE_LIMITS.how).nullable().optional(),
        copy_rules_from: z.string().min(1).max(100).optional().describe("add: a phone's or a stage's name"),
        reason: reasonParam,
      },
      annotations: PROPOSE,
    },
    ({ action, stage: named, new_name, number, how, copy_rules_from, reason }) => {
      if (!getSettings(db).aiScopes.agreement) return refusedBy(deps, caller, "change_stages", null, "category", categoryOff("agreement"));
      const stages = listStages(db);
      const clean = (text: string) => oneLine(text.replace(/\s+/g, " "), STAGE_LIMITS.name);
      const words = (text: string | null | undefined) => (text ? oneLine(text, STAGE_LIMITS.how) || null : null);
      let part: StagesPart;
      if (action === "add") {
        const name = clean(named);
        if (!name) return refusal("Nothing changed: name the stage.");
        let rules: RuleSet = structuredClone(NO_RULES);
        if (copy_rules_from !== undefined) {
          const from = findStageByName(db, copy_rules_from);
          if (from) rules = structuredClone(from.rules);
          else {
            const row = phoneNamed(deps, db, copy_rules_from);
            if (isRefusal(row)) return refusal(`Nothing changed: no phone or stage is called "${copy_rules_from}". The stages are: ${stages.map((s) => s.name).join(", ") || "none"}.`);
            rules = structuredClone(phoneRules(db, row.id).rules);
          }
        }
        const offBelay = stages.find((s) => s.offBelay);
        const at = number ?? offBelay?.number ?? (stages.at(-1)?.number ?? 0) + 1;
        part = { what: "stage", id: null, from: null, to: { name, number: at, how: words(how), rules } };
      } else {
        const stage = findStageByName(db, named);
        if (!stage) return refusal(stages.length ? `Nothing changed: no stage is called "${named}". The stages are: ${stages.map((s) => s.name).join(", ")}.` : "Nothing changed: the family has no stages yet.");
        const from = stageData(stage);
        if (action === "delete") part = { what: "stage", id: stage.id, from, to: null };
        else {
          const to = { ...from, ...(new_name !== undefined ? { name: clean(new_name) } : {}), ...(number !== undefined ? { number } : {}), ...(how !== undefined ? { how: words(how) } : {}) };
          if (!to.name) return refusal("Nothing changed: name the stage.");
          part = { what: "stage", id: stage.id, from, to };
        }
      }
      return applyOrPropose(deps, caller, { tool: "change_stages", kind: "stages", phone: null, parts: [part], reason });
    },
  );

  // ── open_parent_page ───────────────────────────────────────────────

  server.registerTool(
    "open_parent_page",
    {
      title: "Open the parent page",
      description:
        "The way to what only a parent does, on the parent page, never a tool, even as a proposal (in Belay's chat, a button): what AI apps may read (ai_categories), tokens (ai_apps), sign-in (account), a caregiver's new link (caregivers), disconnecting (manage_phone), and the rest by name.",
      inputSchema: {
        page: z.enum(PARENT_PAGE_KEYS),
        device: z.string().min(1).max(100).optional().describe("For a phone's page"),
      },
      annotations: READ,
    },
    ({ page, device }) => {
      const p = PARENT_PAGES[page];
      let phone: { id: string; name: string } | null = null;
      if (p.phone) {
        if (device === undefined) return refusal(`${p.title} is on a phone's page: say which phone (device).`);
        const row = phoneNamed(deps, db, device);
        if (isRefusal(row)) return row;
        phone = { id: row.id, name: row.name };
      }
      caller.page?.(page, phone?.id ?? null);
      return result({
        page: p.title,
        ...(phone ? { phone: phone.name } : {}),
        there: p.does,
        where: `${deps.config.publicUrl}${p.path(phone?.id ?? "")}`,
        ...(caller.page ? { button: "Belay's chat shows the parent a button to it under your answer." } : {}),
        reminder: "Only a parent does this, there: tell them what to look for, and never say it's done.",
      });
    },
  );
}
