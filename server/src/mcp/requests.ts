/**
 * answer_request over MCP (docs/mcp.md, "Every action on the parent page, from the chat"): an
 * answer to one of the kid's requests, yes, no or let's talk, with the words the kid reads, or
 * "I've seen it" on a help request. The kid reads it, and yes loosens a rule (an app runs, more
 * time, a contact added), so it's only ever a proposal a parent approves (family/parts/answer.ts),
 * its Approve card showing the words exactly. It needs the Requests category, like list_requests.
 */
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import type { Deps } from "../deps.js";
import { type AnswerPart, answerState } from "../family/parts/answer.js";
import { LIMITS, MORE_TIME_CHOICES } from "../family/policy.js";
import { getRequest } from "../family/requests.js";
import { phoneRules } from "../family/screentime/rules.js";
import { getSettings } from "../settings.js";
import { oneLine } from "../text.js";
import { PROPOSE, applyOrPropose, categoryOff, isRefusal, phoneNamed, refusal, refusedBy } from "./parts.js";
import type { Caller } from "./server.js";

const ANSWERS = { yes: "approved", no: "declined", talk: "talk" } as const;

export function registerRequestTools(server: McpServer, deps: Deps, caller: Caller): void {
  const { db } = caller;

  server.registerTool(
    "answer_request",
    {
      title: "Answer the kid's request",
      description:
        "With the Requests category, proposes, for a parent to approve, an answer to a request (id from list_requests): yes, no or talk, with words the kid reads, and minutes for more time; or seen, for help. Yes allows the app, gives the time or adds the contact.",
      inputSchema: {
        device: z.string().min(1).max(100).describe("The phone's name, as list_devices shows it"),
        request: z.string().min(1).max(100),
        answer: z.enum(["yes", "no", "talk", "seen"]),
        words: z.string().min(1).max(LIMITS.answerNote).nullable().describe("For the kid; null: none"),
        minutes: z.literal(MORE_TIME_CHOICES).optional().describe("For more time; default: what the kid asked"),
        reason: z.string().min(1).max(1000).describe("Why, for the parent"),
      },
      annotations: PROPOSE,
    },
    ({ device, request, answer, words, minutes, reason }) => {
      const row = phoneNamed(deps, db, device);
      if (isRefusal(row)) return row;
      // Before anything looks at the phone's requests: the same answer whatever they are.
      if (!getSettings(db).aiScopes.requests) return refusedBy(deps, caller, "answer_request", row.id, "category", categoryOff("requests"));
      const r = getRequest(db, row.id, request);
      if (!r || r.status === "superseded" || (r.kind === "agreement" && !getSettings(db).aiScopes.agreement)) {
        return refusal(`Nothing changed: ${row.name} has no request with the id ${request} waiting. list_requests lists them.`);
      }
      if (r.status === "withdrawn" && answer !== "seen") return refusal("Nothing changed: the kid withdrew that request, so there's nothing to answer.");
      if (r.kind === "app" && !r.appRevision) {
        return refusal("That request has already been answered. To change access, open Apps on the phone's page.");
      }
      const note = words === null ? null : oneLine(words, LIMITS.answerNote) || null;
      let part: AnswerPart;
      if (answer === "seen") {
        if (r.kind !== "help") return refusal('Nothing changed: only a help request is marked seen. Answer this one yes, no or talk.');
        part = { what: "seen", request: r.id, note, from: r.seenAt !== null, to: true };
      } else {
        if (r.kind === "help") return refusal('Nothing changed: a help request isn\'t answered: propose "seen", and tell the parent now.');
        // The parent page's choices: by default the kid's ask, when it's one of them.
        let given: number | null = null;
        if (r.kind === "more_time" && answer === "yes") {
          given = minutes ?? ((MORE_TIME_CHOICES as readonly number[]).includes(r.minutes) ? r.minutes : null);
          if (given === null) return refusal(`Nothing changed: the kid asked for ${r.minutes} minutes; say how many to give: ${MORE_TIME_CHOICES.join(", ")}.`);
        }
        const about =
          r.kind === "app"
            ? r.label || r.package
            : r.kind === "more_time"
              ? r.limitId === "*"
                ? "every limit"
                : (phoneRules(db, row.id).rules.limits.find((l) => l.id === r.limitId)?.name ?? "a limit")
              : r.kind === "contact"
                ? r.contactName
                : "";
        part = {
          what: "answer",
          request: r.id,
          kind: r.kind,
          about: oneLine(about, 200),
          from: answerState(r),
          to: { answer: ANSWERS[answer], note, minutes: given },
        };
      }
      return applyOrPropose(deps, caller, { tool: "answer_request", kind: "answer", phone: row, parts: [part], reason });
    },
  );
}
