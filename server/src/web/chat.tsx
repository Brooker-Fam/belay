/**
 * The Chat tab's routes (web/pages/chat.tsx), on a server with an AI Gateway key: the page, the
 * consent card's form, and sending a message. Mounted inside the parent pages (web/routes.tsx),
 * after the sign-in, same-origin and CSRF checks, so every one is a signed-in parent's, and each
 * reads and writes only their family's rows and their own conversations. Deleting a parent's chat
 * history is there with or without a key, so a server that turned the chat off can still clear it.
 *
 * A message sent by the form waits for the answer, then shows the page again; static/chat.js
 * sends `stream=1` and reads the answer as it's written, one JSON object a line. Either way the
 * answer runs to the end and is saved, even if the browser goes away.
 */
import { type Context, Hono } from "hono";
import type { HtmlEscapedString } from "hono/utils/html";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import { z } from "zod";
import { audit } from "../audit.js";
import { CHAT_BUSY, CHAT_CONCURRENT, CHAT_PER_MINUTE, readUsage } from "../chat/budget.js";
import { kidNames, mentionsCrisis } from "../chat/crisis.js";
import { dollars } from "../chat/prices.js";
import {
  CHAT_CONSENT_VERSION,
  CHAT_TEXT_MAX,
  addMessage,
  consentOf,
  deleteHistory,
  getThread,
  giveConsent,
  hasConsent,
  listThreads,
  messageCount,
  newThread,
  threadMessages,
} from "../chat/store.js";
import { type TurnEvent, runTurn } from "../chat/turn.js";
import type { DB } from "../db.js";
import type { Deps } from "../deps.js";
import { getApp } from "../family/apps.js";
import { listDevices } from "../family/devices.js";
import { currentDecision } from "../family/policy.js";
import { approveFields, getProposal, outdatedBecause, parentWords } from "../family/proposals.js";
import { RateLimiter, hitTogether } from "../ratelimit.js";
import { AI_SCOPES, type AiScope, getSettings } from "../settings.js";
import { getFamily } from "../tenancy.js";
import { formatDateTime } from "../time.js";
import { type ChatPhone, type ChatProposal, ChatActionCard, ChatHelpCard, ChatPage, ChatPageCard, ChatProposalCard, ChatSettingsCard, phoneFor } from "./pages/chat.js";
import { fam, first, render, type WebEnv } from "./routes.js";
import type { View } from "./ui.js";

type WebContext = Context<WebEnv>;

export interface ChatWebHelpers {
  view: (c: WebContext) => View;
  message: (c: WebContext, title: string, text: string, status?: ContentfulStatusCode, link?: { href: string; label: string }) => Promise<Response>;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** Where an Approve or Reject card in the chat returns to: one conversation, exactly, or null. */
export function chatBack(raw: string): string | null {
  const thread = /^\/chat\?thread=(.+)$/.exec(raw)?.[1];
  return thread && UUID.test(thread) ? raw : null;
}

const SAVED: Record<string, string> = {
  proposal_approved: "Approved. The change is on its way to the phone.",
  proposal_rejected: "Rejected. Nothing changed.",
  chat_deleted: "Your chat history is deleted.",
};

const sendForm = z.object({
  text: z.string().min(1, "Write a message first.").max(CHAT_TEXT_MAX, `Keep a message under ${CHAT_TEXT_MAX} characters.`),
  thread: z.string().regex(UUID).optional(),
});

/** A proposal's card's data: what it changes, in a parent's words, and whether it's out of date now. */
function proposalOf(db: DB, id: string, now: number): ChatProposal | null {
  const p = getProposal(db, id);
  if (!p) return null;
  const words = parentWords(db, p, now);
  const pending = p.status === "pending";
  const stale = pending ? (outdatedBecause(db, p, now) ?? undefined) : undefined;
  const fields = pending ? approveFields(db, p, now) : undefined;
  return { p, shown: { title: words.title, ...(words.details ? { details: words.details } : {}), ...(fields ? { fields } : {}) }, ...(stale ? { stale } : {}) };
}

function phonesOf(db: DB, now: number): Map<string, ChatPhone> {
  const phones = new Map<string, ChatPhone>();
  for (const { id, name } of listDevices(db, getSettings(db), now)) {
    phones.set(id, {
      id,
      name,
      preinstallTarget(pkg) {
        if (getApp(db, id, pkg)) return "app";
        return currentDecision(db, id, pkg) ? "before-install" : "apps";
      },
    });
  }
  return phones;
}

/** Settings' card for the chat: when the server has the chat, or the parent still has conversations from when it did. */
export function chatSettingsCard(deps: Deps, db: DB, view: View, parentId: string) {
  const messages = messageCount(db, parentId);
  const chat = deps.config.chat;
  if (!chat && messages === 0) return undefined;
  let spent: { month: string; budget: string } | undefined;
  if (chat) {
    const usage = readUsage(deps.server, db, parentId, deps.now(), getSettings(db).timezone);
    spent = { month: dollars(usage.familyMonth), budget: dollars(chat.budgets.familyMonthly) };
  }
  return <ChatSettingsCard view={view} on={chat !== null} messages={messages} spent={spent} />;
}

export function chatWebRoutes(deps: Deps, h: ChatWebHelpers): Hono<WebEnv> {
  const app = new Hono<WebEnv>();
  const chat = deps.config.chat;
  /** Each parent's answer in progress: one at a time. */
  const answering = new Map<string, string>();
  const familyStarts = new RateLimiter(CHAT_PER_MINUTE.family, 60_000, deps.now);
  const serverStarts = new RateLimiter(CHAT_PER_MINUTE.server, 60_000, deps.now);

  const parentOf = (c: WebContext) => {
    const session = c.var.session;
    if (!session) throw new Error("no session");
    return session.parent;
  };

  app.post("/chat/delete", async (c) => {
    const db = fam(c);
    const parent = parentOf(c);
    const n = deleteHistory(db, parent.id);
    audit(db, deps.now(), { kind: "parent", parentId: parent.id }, "chat.deleted", { detail: { messages: n } });
    const from = first(await c.req.parseBody({ all: true }), "from");
    return c.redirect(from === "settings" || !chat ? "/settings?saved=chat_deleted#chat" : "/chat?saved=chat_deleted");
  });

  if (!chat) return app;

  const page = (c: WebContext, extra: { error?: string; draft?: string; threadId?: string | null } = {}, status: ContentfulStatusCode = 200) => {
    const db = fam(c);
    const parent = parentOf(c);
    const now = deps.now();
    const view = h.view(c);
    if (!hasConsent(db, parent.id)) {
      const scopes = getSettings(db).aiScopes;
      const on = (Object.keys(AI_SCOPES) as AiScope[]).filter((s) => scopes[s]).map((s) => AI_SCOPES[s]);
      return render(
        c,
        <ChatPage
          view={view}
          model={chat.model}
          consent={{ ok: false, again: consentOf(db, parent.id) !== null, scopes: on, companion: c.req.query("guide") === "companion" }}
          thread={null}
          messages={[]}
          threads={[]}
          proposals={new Map()}
          error={extra.error}
        />,
        status,
      );
    }
    const threads = listThreads(db, parent.id);
    const asked = extra.threadId !== undefined ? extra.threadId : (c.req.query("thread") ?? null);
    const fresh = extra.threadId === undefined && c.req.query("new") === "1";
    const thread = asked ? getThread(db, parent.id, asked) : fresh ? null : (threads[0] ?? null);
    if (asked && !thread) return h.message(c, "No such conversation", "It may have been deleted.", 404, { href: "/chat", label: "Chat" });
    const messages = thread ? threadMessages(db, thread.id) : [];
    const proposals = new Map<string, ChatProposal>();
    for (const m of messages) {
      for (const card of m.cards) {
        if (card.kind !== "proposal" || proposals.has(card.id)) continue;
        const p = proposalOf(db, card.id, now);
        if (p) proposals.set(card.id, p);
      }
    }
    return render(
      c,
      <ChatPage
        view={view}
        model={chat.model}
        consent={{ ok: true }}
        thread={thread}
        messages={messages}
        threads={threads}
        proposals={proposals}
        phones={phonesOf(db, now)}
        draft={extra.draft ?? (fresh && !thread && c.req.query("guide") === "companion"
          ? "Help us write a short family agreement for Belay Kids alongside Family Link. Ask me one question at a time about app downloads, bedtime and when to ask for help."
          : undefined)}
        message={extra.error ? undefined : SAVED[c.req.query("saved") ?? ""]}
        error={extra.error}
      />,
      status,
    );
  };

  app.get("/chat", (c) => page(c));

  app.post("/chat/consent", async (c) => {
    const db = fam(c);
    const parent = parentOf(c);
    const form = await c.req.parseBody({ all: true });
    if (first(form, "version") !== String(CHAT_CONSENT_VERSION)) {
      return page(c, { error: "That card was out of date. Read it again, then accept it." }, 400);
    }
    giveConsent(db, deps.now(), parent.id);
    audit(db, deps.now(), { kind: "parent", parentId: parent.id }, "chat.consented", { detail: { version: CHAT_CONSENT_VERSION } });
    return c.redirect(first(form, "guide") === "companion" ? "/chat?new=1&guide=companion" : "/chat");
  });

  app.post("/chat/send", async (c) => {
    const db = fam(c);
    const parent = parentOf(c);
    const body = await c.req.parseBody({ all: true });
    const streaming = first(body, "stream") === "1";
    const draft = first(body, "text");
    const asked = first(body, "thread");
    const refuse = (status: ContentfulStatusCode, text: string) =>
      streaming ? c.json({ error: text }, status) : page(c, { error: text, draft, ...(asked && UUID.test(asked) ? { threadId: asked } : {}) }, status);
    if (!hasConsent(db, parent.id)) return refuse(403, "Read the card about what the chat sends, and accept it, before your first message.");
    const parsed = sendForm.safeParse({ text: draft, ...(asked ? { thread: asked } : {}) });
    if (!parsed.success) return refuse(400, parsed.error.issues[0]?.message ?? "That message can't be sent.");
    const existing = parsed.data.thread ? getThread(db, parent.id, parsed.data.thread) : null;
    if (parsed.data.thread && !existing) return refuse(404, "That conversation isn't there any more. Start a new one.");
    const key = `${db.familyId} ${parent.id}`;
    if (answering.has(key)) return refuse(409, CHAT_BUSY);
    const familyBusy = [...answering.values()].filter((family) => family === db.familyId).length;
    if (answering.size >= CHAT_CONCURRENT.server || familyBusy >= CHAT_CONCURRENT.family) {
      c.header("Retry-After", "10");
      return refuse(429, "The chat is answering other messages. Try again in a few seconds.");
    }
    const burst = hitTogether([[familyStarts, db.familyId], [serverStarts, "server"]]);
    if (!burst.ok) {
      const wait = burst.retryAfterSeconds;
      c.header("Retry-After", String(wait));
      return refuse(429, `Too many chat messages just now. Try again in ${wait} second${wait === 1 ? "" : "s"}.`);
    }
    answering.set(key, db.familyId);

    let threadId: string;
    let crisis: boolean;
    let view: View;
    let tz: string;
    let sentAt: number;
    try {
      const now = deps.now();
      sentAt = now;
      tz = getSettings(db).timezone;
      threadId = existing?.id ?? newThread(db, now, parent.id);
      addMessage(db, now, threadId, { role: "parent", text: parsed.data.text });
      crisis = mentionsCrisis(parsed.data.text, kidNames(listDevices(db, getSettings(db), now).map((d) => d.name)));
      view = h.view(c);
    } catch (error) {
      answering.delete(key);
      throw error;
    }
    const back = `/chat?thread=${threadId}`;
    const answer = (emit: (event: TurnEvent) => void) =>
      runTurn({
        deps,
        chat,
        db,
        parent: { id: parent.id, name: parent.name },
        operatorFamily: getFamily(deps.server, db.familyId)?.operator ?? false,
        threadId,
        tz,
        crisis,
        emit,
      }).finally(() => answering.delete(key));

    if (!streaming) {
      await answer(() => undefined);
      return c.redirect(`${back}#latest`);
    }

    const encoder = new TextEncoder();
    const { readable, writable } = new TransformStream<Uint8Array, Uint8Array>();
    const writer = writable.getWriter();
    // Lines go out in the order the answer made them; a card's HTML is rendered on the way.
    let open = true;
    let queue: Promise<void> = Promise.resolve();
    const send = (value: Record<string, unknown> | Promise<Record<string, unknown> | null>) => {
      queue = queue
        .then(async () => {
          const line = await value;
          if (open && line) await writer.write(encoder.encode(`${JSON.stringify(line)}\n`));
        })
        .catch(() => {
          // The browser left: the answer is still saved.
          open = false;
        });
    };
    const html = async (element: HtmlEscapedString | Promise<HtmlEscapedString>) => (await element).toString();
    const wire = (event: TurnEvent) => {
      if (event.t === "help") send(html(<ChatHelpCard />).then((card) => ({ t: "card", place: "above", html: card })));
      else if (event.t === "proposal") {
        const proposal = proposalOf(db, event.id, deps.now());
        if (proposal) send(html(<ChatProposalCard view={view} proposal={proposal} back={back} />).then((card) => ({ t: "card", place: "below", html: card })));
      } else if (event.t === "action") {
        send(html(<ChatActionCard receipt={event.receipt} phones={phonesOf(db, deps.now())} />).then((card) => (card ? { t: "card", place: "below", html: card } : null)));
      } else if (event.t === "page") {
        const phone = phoneFor(phonesOf(db, deps.now()), event.device);
        send(html(<ChatPageCard page={event.page} phone={phone} />).then((card) => (card ? { t: "card", place: "below", html: card } : null)));
      } else if (event.t === "done") send({ ...event, when: formatDateTime(deps.now(), tz) });
      else send(event);
    };
    // The conversation (a new one has its id now), and when the parent's message was sent, as the page shows times.
    send({ t: "thread", id: threadId, when: formatDateTime(sentAt, tz) });
    void answer(wire).finally(async () => {
      await queue;
      open = false;
      await writer.close().catch(() => undefined);
    });
    return new Response(readable, {
      headers: { "content-type": "application/x-ndjson; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff" },
    });
  });

  return app;
}
