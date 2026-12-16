/**
 * The Chat page (web/chat.tsx): the consent card first, then one conversation, the parent's words
 * on the right and Belay's on the left, with the cards that go with an answer: the help card
 * above it, an Approve card under it for each proposal it made, and a button to each part of the
 * parent page it sent the parent to (open_parent_page), for what only a parent does there.
 * Without JavaScript the form posts and the page comes back with the answer; static/chat.js shows
 * the answer as it's written.
 */
import type { FC } from "hono/jsx";
import type { Proposal } from "../../family/proposals.js";
import type { ActionReceipt } from "../../mcp/actions.js";
import { CHAT_CONSENT_VERSION, CHAT_KEEP_DAYS, CHAT_TEXT_MAX, type ChatMessage, type ChatThread } from "../../chat/store.js";
import { PARENT_PAGES, type ParentPageKey } from "../../parent-pages.js";
import { formatDateTime } from "../../time.js";
import { Icon } from "../icons.js";
import { Csrf, Empty, Layout, Notice, PostButton, Time, type View } from "../ui.js";
import { PROPOSAL_STATUS, ProposalCard, type ProposalShown, proposalWhere } from "./requests.js";

export interface ChatProposal {
  p: Proposal;
  stale?: string;
  /** In a parent's words (family/proposals.ts's parentWords). */
  shown: ProposalShown;
}

/**
 * A button to a part of the parent page, under the answer that sent the parent there: its path
 * is one of PARENT_PAGES' (parent-pages.ts), in code, with the phone's id from the family's rows.
 * Never a link the model wrote. `phone` is the phone it's about, when the page is a phone's.
 */
export const ChatPageCard: FC<{ page: ParentPageKey; phone: { id: string; name: string } | null }> = ({ page, phone }) => {
  const p = PARENT_PAGES[page];
  if (p.phone && !phone) return null;
  return (
    <div class="card chat-page-link">
      <p class="small muted">
        Only a parent does this, on the parent page{p.phone && phone ? `, on ${phone.name}'s page` : ""}: {p.does}
      </p>
      <a class="button" href={p.path(phone?.id ?? "")}>
        {p.title}
      </a>
    </div>
  );
};

/** Above an answer whose question spoke of someone being harmed, or that the model wouldn't give. */
export const ChatHelpCard: FC = () => (
  <div class="card chat-help" role="note">
    <p>
      <strong>If someone is in danger now, call 911.</strong>
    </p>
    <p>For you or your kid: call or text 988, the Suicide and Crisis Lifeline, any time.</p>
    <p class="calls">
      <a class="button" href="tel:911">
        Call 911
      </a>
      <a class="button quiet" href="tel:988">
        Call 988
      </a>
      <a class="button quiet" href="sms:988">
        Text 988
      </a>
    </p>
  </div>
);

/** A proposal under the answer that made it: Approve or Reject while it waits, then how it was decided. */
export const ChatProposalCard: FC<{ view: View; proposal: ChatProposal; back: string }> = ({ view, proposal, back }) => {
  const { p } = proposal;
  if (p.status === "pending") return <ProposalCard view={view} p={p} stale={proposal.stale} shown={proposal.shown} back={back} />;
  // As the card that waited (requests.tsx's ProposalCard), its answer in the chip, as Proposals' Decided lists it.
  return (
    <div class="card" id={`proposal-${p.id}`}>
      <div class="ask-head">
        <span class="list-icon">
          <Icon name="proposal" />
        </span>
        <div>
          <strong>{proposal.shown.title}</strong>
          <p class="small muted">
            {proposalWhere(p)}
            {p.decidedBy && (p.status === "outdated" ? `; not applied when ${p.decidedBy} approved it` : `; ${p.status} by ${p.decidedBy}`)}
          </p>
        </div>
        <span class={p.status === "approved" ? "chip allowed" : "chip"}>{PROPOSAL_STATUS[p.status]}</span>
      </div>
    </div>
  );
};

/** What the chat may read: always the phones themselves, and each category the family's Settings let AI apps read. */
const ALWAYS = "The phones' names, status, problems and rules";

export const ChatConsentCard: FC<{ view: View; model: string; scopes: string[]; again: boolean; companion?: boolean }> = ({ view, model, scopes, again, companion }) => (
  <div class="card chat-consent">
    <h2>Before you start</h2>
    {again && <Notice kind="warn">What the chat does has changed since you last agreed. Read this again before you go on.</Notice>}
    <p>
      Belay's chat sends what you type here, and the family's Belay data it looks up to answer you, to an AI model (<code>{model}</code>) through
      Vercel's AI Gateway. Belay asks the gateway to use only providers that keep none of it (zero data retention) and don't train on it.
    </p>
    <p>What it may look up, as your family's AI access in Settings allows:</p>
    <ul>
      <li>{ALWAYS}</li>
      {scopes.map((s) => (
        <li>{s}</li>
      ))}
    </ul>
    <p class="small">
      Change what AI apps and the chat may read under <a href="/settings#ai">AI access in Settings</a>.
    </p>
    <p>
      It isn't a doctor, a counselor or a lawyer. It doesn't diagnose anyone, and it can be wrong. When you ask, it can make a phone stricter (block an
      app or a website, pause or lock it, tighten screen time or calls). Anything else you ask it to change waits for a parent to tap Approve: loosening
      a rule, collecting more, giving someone access, an answer to your kid, or a setting. What it may read, your account and sign-in, and a few other
      things only you change, on the parent page: for those it shows you a button to the right place.
    </p>
    <p>
      <strong>In an emergency, call 911.</strong> In a crisis, call or text 988, any time.
    </p>
    <p>
      Your conversations stay on this server for {CHAT_KEEP_DAYS} days, and only you can see them. You can delete them here or in Settings whenever you
      like.
    </p>
    <form method="post" action="/chat/consent">
      <Csrf view={view} />
      <input type="hidden" name="version" value={String(CHAT_CONSENT_VERSION)} />
      {companion && <input type="hidden" name="guide" value="companion" />}
      <button type="submit">I understand, start the chat</button>
    </form>
  </div>
);

export interface ChatPhone {
  id: string;
  name: string;
  preinstallTarget: (pkg: string) => "app" | "before-install" | "apps";
}

type ChatPhones = ReadonlyMap<string, ChatPhone>;
export const phoneFor = (phones: ChatPhones, id: string | null): ChatPhone | null => (id === null ? null : phones.get(id) ?? null);

function blockControls(phone: ChatPhone, app: { package: string; beforeInstall: boolean }): [string, string] {
  if (app.beforeInstall) {
    const target = phone.preinstallTarget(app.package);
    if (target === "before-install") return ["Review or clear this block", "#before-install"];
    if (target === "apps") return ["Review apps", "#apps"];
  }
  return ["Review or unblock", `/apps/${encodeURIComponent(app.package)}`];
}

const ACTIONS = {
  block_app: ["App block", "Saved an app block", "Review apps", "#apps"],
  pause_phone: ["Pause", "Saved a pause", "Review or resume", "#pause"],
  lock_phone: ["Screen lock", "Requested a screen lock", "Review or resume", "#pause"],
  change_screen_time: ["Screen time change", "Saved screen time rules", "Edit screen time", "/screen-time/rules"],
  change_calls: ["Call rules", "Saved call rules", "Edit calls", "/calls"],
  change_wifi_only: ["Wi-Fi rules", "Saved Wi-Fi only rules", "Edit Wi-Fi only apps", "/mobile-data#wifi-only"],
  change_web_filter: ["Web filter change", "Saved web filter rules", "Edit the web filter", "#web"],
  change_phone: ["Phone settings", "Saved phone settings", "Edit phone settings", "#rules"],
  mark_apps_reviewed: ["App review", "Recorded an app review", "Review apps", "#apps"],
  locate_now: ["Location check", "Requested a location check", "Check location", "/location"],
  change_caregivers: ["Caregiver change", "Requested an end to caregiver access", "Review caregivers", "/caregivers"],
} satisfies Record<ActionReceipt["tool"], [string, string, string, string]>;

export const ChatActionCard: FC<{ receipt: ActionReceipt; phones: ChatPhones }> = ({ receipt, phones }) => {
  const [action, recorded, controls, path] = ACTIONS[receipt.tool];
  if (receipt.outcome === "unconfirmed") return (
    <div class="card chat-page-link">
      <strong>{action} unconfirmed</strong>
      <p class="small">Check what happened before trying again.</p>
      <a class="button" href="/activity">Check activity</a>
    </div>
  );
  const phone = phoneFor(phones, receipt.device);
  if (!phone && receipt.tool !== "change_caregivers") return null;
  const base = phone ? `/devices/${encodeURIComponent(phone.id)}` : "";
  const [label, target] = receipt.app && phone ? blockControls(phone, receipt.app) : [controls, path];
  const unchanged = receipt.outcome === "unchanged";
  const status = receipt.tool === "lock_phone" ? "/screen-time#lock" : "#rules";
  const checkPhone = !unchanged && phone && receipt.tool !== "mark_apps_reviewed" && receipt.tool !== "locate_now";
  return (
    <div class="card chat-page-link">
      <strong>{unchanged ? (receipt.app ? "Already blocked" : `${action} unchanged`) : recorded}</strong>
      {phone && (
        <p class="small">
          {phone.name}
          {receipt.app && <> · <code class="pkg">{receipt.app.package}</code></>}
          {receipt.version !== undefined && ` · Rules version ${receipt.version}`}
        </p>
      )}
      {checkPhone && <p class="small muted"><a href={base + status}>Check whether the phone applied it</a></p>}
      <a class="button" href={base + target}>{label}</a>
    </div>
  );
};

const ChatEntry: FC<{
  view: View;
  m: ChatMessage;
  latest: boolean;
  proposals: ReadonlyMap<string, ChatProposal>;
  phones: ChatPhones;
  back: string;
}> = ({ view, m, latest, proposals, phones, back }) => (
  <li class={`msg ${m.role}`} id={latest ? "latest" : undefined}>
    <span class="sr-only">{m.role === "parent" ? "You:" : "Belay:"}</span>
    {m.cards.some((c) => c.kind === "help") && <ChatHelpCard />}
    {m.text && <div class="bubble">{m.text}</div>}
    {m.cards.map((c) => {
      if (c.kind === "action") return <ChatActionCard receipt={c.receipt} phones={phones} />;
      if (c.kind === "page") return <ChatPageCard page={c.page} phone={phoneFor(phones, c.device)} />;
      const proposal = c.kind === "proposal" ? proposals.get(c.id) : undefined;
      return proposal ? <ChatProposalCard view={view} proposal={proposal} back={back} /> : null;
    })}
    <Time ms={m.at} tz={view.tz}>
      <span class="small muted">{formatDateTime(m.at, view.tz)}</span>
    </Time>
  </li>
);

export const ChatPage: FC<{
  view: View;
  model: string;
  /** null: the parent hasn't accepted this version of the consent card; `again`: they accepted an earlier one. */
  consent: { ok: true } | { ok: false; again: boolean; scopes: string[]; companion?: boolean };
  thread: ChatThread | null;
  messages: ChatMessage[];
  threads: ChatThread[];
  proposals: ReadonlyMap<string, ChatProposal>;
  phones?: ChatPhones;
  draft?: string;
  message?: string;
  error?: string;
}> = ({ view, model, consent, thread, messages, threads, proposals, phones = new Map(), draft, message, error }) => {
  const back = thread ? `/chat?thread=${thread.id}` : "/chat";
  const earlier = threads.filter((t) => t.id !== thread?.id);
  return (
    <Layout view={view} title="Chat" script={consent.ok ? view.assets.chat : undefined}>
      <div class="chat-page">
        <h1>Chat</h1>
        <p class="muted small">
          Ask about your kid's phone, or for help with a first-phone moment. Belay's chat answers from what your family's Belay shows, and can be wrong.
        </p>
        {message && <Notice>{message}</Notice>}
        {error && <Notice kind="error">{error}</Notice>}
        {!consent.ok && <ChatConsentCard view={view} model={model} scopes={consent.scopes} again={consent.again} companion={consent.companion} />}
        {consent.ok && (
          <>
            <div class="chat-actions">
              {thread && (
                <a class="button quiet" href="/chat?new=1">
                  <Icon name="add" />
                  New conversation
                </a>
              )}
              {threads.length > 0 && (
                <PostButton view={view} action="/chat/delete" kind="link" confirm="Delete all your chat conversations? This can't be undone.">
                  Delete my chat history
                </PostButton>
              )}
              {earlier.length > 0 && (
                <details class="chat-earlier">
                  <summary>Earlier conversations</summary>
                  <ul>
                    {earlier.map((t) => (
                      <li>
                        <a href={`/chat?thread=${t.id}`}>{t.title || "A conversation"}</a> <Time ms={t.updatedAt} tz={view.tz} />
                      </li>
                    ))}
                  </ul>
                </details>
              )}
            </div>
            <ol class="chat-log" id="chat-log" aria-label="Conversation">
              {messages.map((m, i) => (
                <>
                  <ChatEntry view={view} m={m} latest={i === messages.length - 1} proposals={proposals} phones={phones} back={back} />
                  {!m.inContext && (messages[i + 1]?.inContext ?? true) && (
                    <li class="small muted">Messages above this line stay visible to you. Belay won’t send them back to the AI after an access restriction or a privacy upgrade.</li>
                  )}
                </>
              ))}
            </ol>
            {messages.length === 0 && !draft && (
              <Empty title="Try asking" id="chat-empty">
                <ul class="suggestions">
                  <li>"What new apps are waiting for me?"</li>
                  <li>"How did screen time go this week?"</li>
                  <li>"How do I set up bedtime with my kid?"</li>
                </ul>
              </Empty>
            )}
            <p class="sr-only" role="status" id="chat-status"></p>
            <form class="composer" id="composer" method="post" action="/chat/send">
              <Csrf view={view} />
              {thread && <input type="hidden" name="thread" value={thread.id} />}
              <label for="chat-text" class="sr-only">
                Your message
              </label>
              <textarea id="chat-text" name="text" rows={2} maxlength={CHAT_TEXT_MAX} required placeholder="Ask Belay's chat">
                {draft ?? ""}
              </textarea>
              <button type="submit">Send</button>
            </form>
          </>
        )}
      </div>
    </Layout>
  );
};

/** On Settings, under AI access: this parent's chat history, and deleting it. */
export const ChatSettingsCard: FC<{ view: View; on: boolean; messages: number; spent?: { month: string; budget: string } }> = ({ view, on, messages, spent }) => (
  <div class="card" id="chat">
    <h3>Belay's chat</h3>
    <p>
      {on ? <a href="/chat">The chat</a> : "The chat, off on this server now,"} keeps your conversations {CHAT_KEEP_DAYS} days, and only you can see them. You
      have {messages === 1 ? "1 message" : `${messages} messages`} in it.
    </p>
    {spent && (
      <p class="small muted">
        This month the family's chat has cost {spent.month} of its {spent.budget} budget.
      </p>
    )}
    {messages > 0 && (
      <PostButton view={view} action="/chat/delete" kind="danger" fields={{ from: "settings" }} confirm="Delete all your chat conversations? This can't be undone.">
        Delete my chat history
      </PostButton>
    )}
  </div>
);
