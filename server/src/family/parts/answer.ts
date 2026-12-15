/**
 * An answer to the kid's request, as parts (kind `answer`): yes, no or let's talk, with the words
 * the kid reads (and for more time, the minutes), or "I've seen it" on a help request. The kid
 * reads it, and yes loosens a rule (an app runs, more time, a contact added), so each is a
 * parent's to approve, with the words on the card. An AI app proposes one only with the Requests
 * category; it names the app only with the Apps category too.
 */
import { z } from "zod";
import { LIMITS, answerRequest } from "../policy.js";
import { markHelpSeen } from "../kidside-changes.js";
import { getRequest, type RequestView } from "../requests.js";
import { type Area, type Line, type Reader, sees } from "./core.js";

const state = z.strictObject({ status: z.string().max(20), answered_at: z.number().nullable(), app_revision: z.string().length(64).optional() });

export function answerState(r: RequestView): z.infer<typeof state> {
  return { status: r.status, answered_at: r.answeredAt, ...(r.kind === "app" && r.appRevision ? { app_revision: r.appRevision } : {}) };
}

const ANSWERS = ["approved", "declined", "talk"] as const;
const KINDS = ["app", "more_time", "agreement", "talk", "contact", "help"] as const;

export const AnswerPart = z.discriminatedUnion("what", [
  z.strictObject({
    what: z.literal("answer"),
    request: z.string().min(1).max(100),
    kind: z.enum(KINDS),
    /** What it was about when it was proposed, for the words: the app's name, the limit's, the contact's (untrusted). */
    about: z.string().max(200),
    from: state,
    to: z.strictObject({ answer: z.enum(ANSWERS), note: z.string().max(LIMITS.answerNote).nullable(), minutes: z.int().min(1).max(240).nullable() }),
  }),
  z.strictObject({ what: z.literal("seen"), request: z.string().min(1).max(100), note: z.string().max(LIMITS.answerNote).nullable(), from: z.boolean(), to: z.literal(true) }),
]);
export type AnswerPart = z.infer<typeof AnswerPart>;

const ANSWER_WORDS = { approved: "yes", declined: "no", talk: "let's talk" } as const;

function what(p: Extract<AnswerPart, { what: "answer" }>, reader: Reader): string {
  switch (p.kind) {
    case "app":
      return sees(reader, "apps") ? `the kid's request for ${p.about}` : "the kid's request for an app";
    case "more_time":
      return `the kid's request for more time (${p.about})`;
    case "contact":
      return `the kid's request to add ${p.about} as a contact`;
    case "agreement":
      return "the kid's answer to the family agreement";
    case "talk":
      return "the kid's \"Talk to my parent\"";
    case "help":
      return "the kid's help request";
  }
}

function line(p: AnswerPart, reader: Reader): Line {
  if (!sees(reader, "requests")) return { effect: "neither", words: p.what === "seen" ? "Mark a help request seen" : "Answer one of the kid's requests" };
  const said = (note: string | null) => (note ? `, with the words the kid reads: "${note}"` : ", with no words for the kid");
  if (p.what === "seen") return { effect: "neither", words: `"I've seen it" on the kid's help request${said(p.note)}` };
  const loosens = p.to.answer === "approved" && (p.kind === "app" || p.kind === "more_time" || p.kind === "contact");
  const minutes = p.kind === "more_time" && p.to.answer === "approved" && p.to.minutes ? `, giving ${p.to.minutes} minutes` : "";
  return { effect: loosens ? "loosens" : "neither", words: `Answer ${what(p, reader)}: ${ANSWER_WORDS[p.to.answer]}${minutes}${said(p.to.note)}` };
}

export const answerArea: Area<AnswerPart> = {
  kind: "answer",
  family: false,
  part: AnswerPart,
  lines: (_db, _deviceId, p, reader) => [line(p, reader)],
  subject: (_db, _deviceId, p) => p.what === "answer" && p.kind === "app" ? "the request or app rule" : "the kid's request",
  now(db, deviceId, p) {
    const r = getRequest(db, deviceId ?? "", p.request);
    if (!r || (r.kind === "app" && !r.appRevision)) return null;
    if (p.what === "seen") return r.kind === "help" ? r.seenAt !== null : null;
    return answerState(r);
  },
  done: (db, deviceId, p) => p.what === "seen" && getRequest(db, deviceId ?? "", p.request)?.kind === "help" && (getRequest(db, deviceId ?? "", p.request) as { seenAt: number | null }).seenAt !== null,
  apply(ctx, deviceId, parts, who) {
    const id = deviceId ?? "";
    if (who.kind === "ai") throw new Error("An AI app only proposes an answer to the kid");
    for (const p of parts) {
      if (p.what === "seen") markHelpSeen(ctx, id, p.request, who, p.note);
      else answerRequest(ctx, id, p.request, p.to.answer, who, p.to.note, {
        appRevision: p.from.app_revision ?? "",
        ...(p.to.minutes ? { minutes: p.to.minutes } : {}),
      });
    }
    return {};
  },
};
