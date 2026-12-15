/**
 * change_caregivers over MCP (docs/mcp.md, "Every action on the parent page, from the chat"):
 * Phase 12's caregivers. Ending a caregiver's access early only tightens, so an AI app does it at
 * once; adding one, changing one, renewing one's access and removing one whose access ended are
 * proposals a parent approves (family/parts/caregivers.ts): each gives a person access to the
 * kid's phone, or is a parent's to decide. The one-time link a new caregiver joins with is shown
 * once, to the parent who approves, never to an AI app.
 *
 * An AI app reads nothing about caregivers: every answer here is the same whether or not there's
 * a caregiver by that name, and whatever they may do. What it checks is only what it was given (a
 * name's length, the phones' names, an end within 30 days); a parent's approval checks the rest.
 */
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import type { Deps } from "../deps.js";
import { cleanCaregiverName, endCaregiver, endProblem } from "../family/caregivers/changes.js";
import { CAREGIVER_CAN, NAME_MAX } from "../family/caregivers/store.js";
import { type CaregiversPart, caregiverNamed } from "../family/parts/caregivers.js";
import { getSettings } from "../settings.js";
import { parseWhen } from "../time.js";
import { TIGHTEN, ai, applyOrPropose, isRefusal, phoneNamed, policyContext, refusal, result } from "./parts.js";
import type { Caller } from "./server.js";

export function registerCaregiverTools(server: McpServer, deps: Deps, caller: Caller): void {
  const { db } = caller;

  server.registerTool(
    "change_caregivers",
    {
      title: "Change caregivers",
      description:
        "A caregiver (a grandparent, a sitter) sees or does a few things for some phones, until a set time. end stops their access at once, when the parent asks. add, change (phones and may, all of each), renew and remove (after access ended) are proposals a parent approves. You can't read caregivers: answers are the same whether or not one has the name.",
      inputSchema: {
        action: z.enum(["add", "change", "renew", "end", "remove"]),
        name: z.string().min(1).max(NAME_MAX).describe("The kid sees it"),
        new_name: z.string().min(1).max(NAME_MAX).optional(),
        phones: z.array(z.string().min(1).max(100)).min(1).max(20).optional().describe("Phones' names"),
        may: z.array(z.enum(CAREGIVER_CAN)).min(1).max(CAREGIVER_CAN.length).optional(),
        until: z.string().min(1).max(40).optional().describe("Like 2026-12-08T18:00; within 30 days"),
        reason: z.string().min(1).max(1000).describe("Why, for the parent"),
      },
      annotations: { ...TIGHTEN, idempotentHint: false },
    },
    ({ action, name: given, new_name, phones, may, until, reason }) => {
      const now = deps.now();
      const name = cleanCaregiverName(given);
      if (!name) return refusal("Nothing changed: name the caregiver.");
      if (action === "end") {
        // At once, as a parent's tap would: the answer is the same whether there was such a caregiver.
        const c = caregiverNamed(db, name);
        if (c && !c.ended) endCaregiver(policyContext(deps, db), c.id, ai(caller));
        caller.receipt?.({ tool: "change_caregivers", device: null, outcome: "recorded" });
        return result({
          status: "done: ending access only tightens, so it applies at once",
          untrusted: { caregiver: name },
          what_happens: "If a caregiver has that name, their access has ended: they're signed out, their notifications stopped, and the kid's phones stop listing them within seconds.",
          reminder: "Only a parent gives access again, on the Caregivers page. To suggest that, use renew: it becomes a proposal.",
        });
      }
      const ends = (): number | string => {
        const at = until === undefined ? null : parseWhen(until, getSettings(db).timezone);
        return endProblem(at, now) ?? (at as number);
      };
      let part: CaregiversPart;
      if (action === "add" || action === "change") {
        if (!phones?.length || !may?.length) return refusal(`Nothing changed: ${action === "add" ? "a new caregiver" : "a change"} needs phones and may, all of each.`);
        const rows = [];
        for (const p of new Set(phones)) {
          const row = phoneNamed(deps, db, p);
          if (isRefusal(row)) return row;
          rows.push({ id: row.id, name: row.name });
        }
        const can = Object.fromEntries(CAREGIVER_CAN.map((k) => [k, may.includes(k)])) as Record<(typeof CAREGIVER_CAN)[number], boolean>;
        const to = { name: action === "change" && new_name ? cleanCaregiverName(new_name) : name, phones: rows, can };
        if (!to.name) return refusal("Nothing changed: name the caregiver.");
        if (action === "add") {
          const endsAt = ends();
          if (typeof endsAt === "string") return refusal(`Nothing changed. ${endsAt}`);
          part = { what: "add", to: { ...to, ends_at: endsAt }, from: null };
        } else {
          part = { what: "change", name, from: caregiverNamed(db, name), to };
        }
      } else if (action === "renew") {
        const endsAt = ends();
        if (typeof endsAt === "string") return refusal(`Nothing changed. ${endsAt}`);
        part = { what: "renew", name, from: caregiverNamed(db, name), to: { ends_at: endsAt } };
      } else {
        part = { what: "remove", name, from: caregiverNamed(db, name), to: null };
      }
      return applyOrPropose(deps, caller, { tool: "change_caregivers", kind: "caregivers", phone: null, parts: [part], reason });
    },
  );
}
