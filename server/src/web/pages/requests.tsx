/** The kid's requests on every phone, and what AI apps proposed: the two things that wait for a parent. */
import type { Child, FC, PropsWithChildren } from "hono/jsx";
import type { Companion } from "../../companion/store.js";
import { CompanionInbox } from "./companions.js";
import { TEXTS_NOT_ENFORCED } from "../../family/calls/words.js";
import { LIMITS, MORE_TIME_CHOICES } from "../../family/policy.js";
import { changeWords, type Proposal, type ProposalDetail } from "../../family/proposals.js";
import { STATUS_WORDS, type AgreementAnswerView, type AppRequestView, type ContactRequestView, type MoreTimeView, type RequestView, type TalkView, needsHelp } from "../../family/requests.js";
import { Icon, type IconName } from "../icons.js";
import { Csrf, Empty, Layout, Notice, Time, type View } from "../ui.js";
import { FixLine, HelpCard, type Where } from "./help.js";
import { AppRequestRule } from "./rules.js";

const appLink = (r: { deviceId: string; package: string }) => `/devices/${r.deviceId}/apps/${encodeURIComponent(r.package)}`;

/** A limit's name on its phone (the family's words), "every limit" for "*". */
export type LimitNames = (deviceId: string, limitId: string) => string;

const Reason: FC<{ request: RequestView }> = ({ request }) =>
  request.reason ? (
    <>
      <p class="small muted">In their words:</p>
      <blockquote class="kid">{request.reason}</blockquote>
    </>
  ) : (
    <p class="small muted">They didn't say why.</p>
  );

/** The app's name, linked to its page when the server knows the app on that phone. */
const AppName: FC<{ request: AppRequestView; known: ReadonlySet<string> }> = ({ request, known }) =>
  known.has(`${request.deviceId} ${request.package}`) ? (
    <a class="name" href={appLink(request)}>
      {request.label}
    </a>
  ) : (
    <span class="name">{request.label}</span>
  );

/**
 * The top of a waiting request's card: its kind's icon, what it's about, and which phone asked when.
 * They're all waiting for you (their section says so), so no chip says it again.
 */
const AskHead: FC<PropsWithChildren<{ icon: IconName; title: Child }>> = ({ icon, title, children }) => (
  <div class="ask-head">
    <span class="list-icon">
      <Icon name={icon} />
    </span>
    <div>
      {title}
      <p class="small muted">{children}</p>
    </div>
  </div>
);

/** "More time for Games", "More screen time" for every limit. */
const moreTimeTitle = (r: MoreTimeView, limitName: LimitNames) => (r.limitId === "*" ? "More screen time" : `More time for ${limitName(r.deviceId, r.limitId)}`);

/** What it's about, in one line, for the answered list. */
function subject(r: RequestView, limitName: LimitNames): string {
  switch (r.kind) {
    case "app":
      return r.label;
    case "more_time":
      return r.status === "approved" && r.givenMinutes !== null ? `${moreTimeTitle(r, limitName)}: ${r.givenMinutes} minutes given` : moreTimeTitle(r, limitName);
    case "agreement":
      return r.answer === "agree" ? `Agreed to the family agreement (version ${r.version})` : `Wants to talk about the family agreement (version ${r.version})`;
    case "help":
      return r.seenAt !== null ? `Needed help: seen${r.seenBy ? ` by ${r.seenBy}` : ""}` : "Needed help";
    case "talk":
      return "Would like to talk";
    case "contact":
      return `Add ${r.contactName} (${r.contactNumber}) as a contact`;
  }
}

/** Phase 5: what the parent page knows about a contact request's number on its phone. */
export interface ContactFacts {
  /** The contact that has the number already, if one does. */
  existing: (deviceId: string, number: string) => string | null;
  blocked: (deviceId: string, number: string) => boolean;
  callsOn: (deviceId: string) => boolean;
}

/** "Please add this contact": the kid's name for them (editable) and number, with calls and texts to choose. */
const OpenContact: FC<{ view: View; request: ContactRequestView; showDevice: boolean; facts: ContactFacts }> = ({ view, request, showDevice, facts }) => {
  const existing = facts.existing(request.deviceId, request.contactNumber);
  return (
    <div class="card" id={`request-${request.id}`}>
      <AskHead icon="contact" title={<strong>Add a contact</strong>}>
        {showDevice && <>{request.deviceName} · </>}
        Asked <Time ms={Math.min(request.askedAt, request.receivedAt)} tz={view.tz} />
        {request.status === "talk" && " · you said let's talk"}
      </AskHead>
      <p>
        <span class="small muted">The name they gave:</span> <span class="kid">{request.contactName}</span>
        <br />
        <span class="small muted">Number:</span> {request.contactNumber}
      </p>
      <Reason request={request} />
      {existing !== null && <Notice kind="warn">That number is already a contact: {existing}. Approving adds no one else.</Notice>}
      {existing === null && facts.blocked(request.deviceId, request.contactNumber) && <Notice kind="warn">That number is blocked on this phone. Approving unblocks it.</Notice>}
      {!facts.callsOn(request.deviceId) && (
        <p class="small muted">
          Calls are off on this phone: the contact is kept for when you turn them on, on the <a href={`/devices/${request.deviceId}/calls`}>Calls tab</a>.
        </p>
      )}
      <form class="stack" method="post" action={`/devices/${request.deviceId}/requests/${request.id}/answer`}>
        <Csrf view={view} />
        <input type="hidden" name="back" value="requests" />
        {existing === null && (
          <>
            <label for={`name-${request.id}`}>The contact's name, as the kid sees it</label>
            <input id={`name-${request.id}`} type="text" name="contact_name" maxlength={60} value={request.contactName} />
            <div class="row">
              <label class="check">
                <input type="checkbox" name="contact_calls" value="1" checked /> Can call and be called
              </label>
              <label class="check">
                <input type="checkbox" name="contact_texts" value="1" checked /> Can text ({TEXTS_NOT_ENFORCED})
              </label>
            </div>
            <input type="hidden" name="contact_form" value="1" />
          </>
        )}
        <label for={`note-${request.id}`}>Your answer, shown on the phone (optional)</label>
        <textarea id={`note-${request.id}`} name="note" maxlength={LIMITS.answerNote}>
          {request.note ?? ""}
        </textarea>
        <div class="answers">
          <button type="submit" name="answer" value="approved">
            Approve<span class="sr-only"> {request.contactName}</span>
          </button>
          <button type="submit" name="answer" value="talk" class="quiet">
            Let's talk<span class="sr-only"> about {request.contactName}</span>
          </button>
          <button type="submit" name="answer" value="declined" class="quiet">
            Decline<span class="sr-only"> {request.contactName}</span>
          </button>
        </div>
        <p class="muted small">Approving adds them to the phone's contacts. Declining or "let's talk" adds no one.</p>
      </form>
    </div>
  );
};

/** "Talk to my parent": the kid's words, and "Let's talk" or "Got it", with a note. */
const OpenTalk: FC<{ view: View; request: TalkView; showDevice: boolean }> = ({ view, request, showDevice }) => (
  <div class="card" id={`request-${request.id}`}>
    <AskHead icon="chat" title={<strong>Would like to talk</strong>}>
      {showDevice && <>{request.deviceName} · </>}
      Asked <Time ms={Math.min(request.askedAt, request.receivedAt)} tz={view.tz} />
      {request.status === "talk" && " · you said let's talk"}
    </AskHead>
    {request.reason ? (
      <>
        <p class="small muted">What they'd like to talk about, in their words:</p>
        <blockquote class="kid">{request.reason}</blockquote>
      </>
    ) : (
      <p class="small muted">They didn't say what about.</p>
    )}
    <form class="stack" method="post" action={`/devices/${request.deviceId}/requests/${request.id}/answer`}>
      <Csrf view={view} />
      <input type="hidden" name="back" value="requests" />
      <label for={`note-${request.id}`}>Your answer, shown on the phone (optional)</label>
      <textarea id={`note-${request.id}`} name="note" maxlength={LIMITS.answerNote}>
        {request.note ?? ""}
      </textarea>
      <div class="answers">
        <button type="submit" name="answer" value="talk">
          Let's talk
        </button>
        <button type="submit" name="answer" value="approved" class="quiet">
          Got it
        </button>
      </div>
      <p class="muted small">It changes no rule: it's how the kid starts a conversation the app can't have.</p>
    </form>
  </div>
);

/**
 * A "more time" request: 15, 30 or 60 minutes for today, "Let's talk", or "No", with a note. The
 * minutes the kid asked for are the filled button, as Approve is on the other requests. A phone's
 * Screen time tab shows the same card, and an answer there comes back to it.
 */
export const OpenMoreTime: FC<{ view: View; request: MoreTimeView; showDevice: boolean; limitName: LimitNames; back?: "requests" | "screen-time" }> = ({
  view,
  request,
  showDevice,
  limitName,
  back = "requests",
}) => (
  <div class="card" id={`request-${request.id}`}>
    <AskHead icon="time" title={<strong>{moreTimeTitle(request, limitName)}</strong>}>
      {showDevice && <>{request.deviceName} · </>}
      Asked for {request.minutes} minutes{request.label && <> while in {request.label}</>}, <Time ms={Math.min(request.askedAt, request.receivedAt)} tz={view.tz} />
      {request.status === "talk" && " · you said let's talk"}
    </AskHead>
    <Reason request={request} />
    <form class="stack" method="post" action={`/devices/${request.deviceId}/requests/${request.id}/answer`}>
      <Csrf view={view} />
      <input type="hidden" name="back" value={back} />
      <label for={`note-${request.id}`}>Your answer, shown on the phone (optional)</label>
      <textarea id={`note-${request.id}`} name="note" maxlength={LIMITS.answerNote}>
        {request.note ?? ""}
      </textarea>
      <div class="give">
        {MORE_TIME_CHOICES.map((m) => (
          <button type="submit" name="give" value={String(m)} class={m === request.minutes ? undefined : "quiet"}>
            <span class="give-n">{m}</span> minutes
          </button>
        ))}
      </div>
      <div class="answers">
        <button type="submit" name="answer" value="talk" class="quiet">
          Let's talk
        </button>
        <button type="submit" name="answer" value="declined" class="quiet">
          No
        </button>
      </div>
      <p class="muted small">The minutes are for the phone's day today: they end when its day does, like the limit's own.</p>
    </form>
  </div>
);

/** The kid wants to talk about the agreement: "Let's talk", or that you saw it, with a note. */
const OpenAgreement: FC<{ view: View; request: AgreementAnswerView; showDevice: boolean }> = ({ view, request, showDevice }) => (
  <div class="card" id={`request-${request.id}`}>
    <AskHead icon="agreement" title={<strong>Wants to talk about the family agreement</strong>}>
      {showDevice && <>{request.deviceName} · </>}
      <a href={`/devices/${request.deviceId}/agreement`}>Version {request.version}</a>, <Time ms={Math.min(request.askedAt, request.receivedAt)} tz={view.tz} />
      {request.status === "talk" && " · you said let's talk"}
    </AskHead>
    <Reason request={request} />
    <form class="stack" method="post" action={`/devices/${request.deviceId}/requests/${request.id}/answer`}>
      <Csrf view={view} />
      <input type="hidden" name="back" value="requests" />
      <label for={`note-${request.id}`}>Your answer, shown on the phone (optional)</label>
      <textarea id={`note-${request.id}`} name="note" maxlength={LIMITS.answerNote}>
        {request.note ?? ""}
      </textarea>
      <div class="answers">
        <button type="submit" name="answer" value="talk">
          Let's talk
        </button>
        <button type="submit" name="answer" value="approved" class="quiet">
          Got it
        </button>
      </div>
      <p class="muted small">To change the agreement, write a new version on the phone's Agreement page: the kid is asked again.</p>
    </form>
  </div>
);

const OpenRequest: FC<{ view: View; request: AppRequestView; showDevice: boolean; known: ReadonlySet<string> }> = ({ view, request, showDevice, known }) => (
  <div class="card" id={`request-${request.id}`}>
    <AskHead
      icon="app"
      title={
        <>
          <AppName request={request} known={known} />
          <span class="pkg">{request.package}</span>
        </>
      }
    >
      {showDevice && <>{request.deviceName} · </>}
      Asked <Time ms={Math.min(request.askedAt, request.receivedAt)} tz={view.tz} />
      {request.status === "talk" && " · you said let's talk"}
    </AskHead>
    <Reason request={request} />
    <form class="stack" method="post" action={`/devices/${request.deviceId}/requests/${request.id}/answer`}>
      <Csrf view={view} />
      <input type="hidden" name="back" value="requests" />
      <AppRequestRule request={request} />
      <label for={`note-${request.id}`}>Your answer, shown on the phone (optional)</label>
      <textarea id={`note-${request.id}`} name="note" maxlength={LIMITS.answerNote}>
        {request.note ?? ""}
      </textarea>
      <div class="answers">
        <button type="submit" name="answer" value="approved">
          Approve<span class="sr-only"> {request.label}</span>
        </button>
        <button type="submit" name="answer" value="talk" class="quiet">
          Let's talk<span class="sr-only"> about {request.label}</span>
        </button>
        <button type="submit" name="answer" value="declined" class="quiet">
          Decline<span class="sr-only"> {request.label}</span>
        </button>
      </div>
    </form>
  </div>
);

export const RequestsPage: FC<{
  view: View;
  companions: Companion[];
  requests: RequestView[];
  phones: number;
  /** "deviceId package" for the apps the server knows on each phone. */
  known: ReadonlySet<string>;
  limitName: LimitNames;
  /** Phase 7: the kid's own number on each phone, for "Call". */
  kidNumber: (deviceId: string) => string | null;
  /** Phase 4: where a help request's shared fix was, in words. */
  where: Where;
  /** Phase 5: what's known about a contact request's number. */
  contacts: ContactFacts;
  message?: string;
  error?: string;
}> = ({ view, requests, phones, companions, known, limitName, kidNumber, where, contacts, message, error }) => {
  const help = requests.filter(needsHelp);
  const open = requests.filter((r) => r.kind === "app" ? r.appRevision !== null : r.kind !== "help" && (r.status === "pending" || r.status === "talk"));
  const answered = requests.filter((r) => r.kind === "app" ? r.appRevision === null : !needsHelp(r) && (r.status === "approved" || r.status === "declined" || r.status === "withdrawn"));
  // A help request a parent saw is "approved" as it's stored; in words, it was seen.
  const answerWord = (r: RequestView) =>
    r.kind === "help" ? (r.seenAt !== null ? "Seen" : STATUS_WORDS[r.status]) : r.kind === "agreement" && r.answer === "agree" && r.answeredBy === null ? "Agreed" : STATUS_WORDS[r.status];
  const answeredAt = (r: RequestView) => (r.status === "withdrawn" ? Math.min(r.withdrawnAt ?? r.updatedAt, r.updatedAt) : r.kind === "help" ? (r.seenAt ?? r.receivedAt) : (r.answeredAt ?? r.receivedAt));
  return (
    <Layout view={view} title="Requests">
      <h1>Requests</h1>
      <p class="muted">Your child sees your reply in Belay.</p>
      {message && <Notice>{message}</Notice>}
      {error && <Notice kind="error">{error}</Notice>}
      {help.length > 0 && (
        <section id="help">
          <h2 class="bl-eyebrow">Help</h2>
          {help.map((r) => (
            <HelpCard view={view} request={r} showDevice={true} kidNumber={kidNumber(r.deviceId)} where={where} back="requests" />
          ))}
        </section>
      )}
      <CompanionInbox view={view} phones={companions} back="requests" />
      {open.length === 0 && help.length === 0 && !companions.some((p) => p.pending > 0) && <Empty title="Nothing is waiting for you." />}
      {open.length > 0 && (
        <section id="waiting">
          <h2 class="bl-eyebrow">Waiting for you</h2>
          {open.map((r) =>
            r.kind === "app" ? (
              <OpenRequest view={view} request={r} showDevice={phones > 1} known={known} />
            ) : r.kind === "more_time" ? (
              <OpenMoreTime view={view} request={r} showDevice={phones > 1} limitName={limitName} />
            ) : r.kind === "talk" ? (
              <OpenTalk view={view} request={r} showDevice={phones > 1} />
            ) : r.kind === "agreement" ? (
              <OpenAgreement view={view} request={r} showDevice={phones > 1} />
            ) : r.kind === "contact" ? (
              <OpenContact view={view} request={r} showDevice={phones > 1} facts={contacts} />
            ) : null,
          )}
        </section>
      )}
      {answered.length > 0 && (
        <section id="answered">
          <h2 class="bl-eyebrow">Answered in the last 30 days</h2>
          <div class="card answered">
            {answered.map((r) => (
              <div class="change">
                <span>
                  <span class={r.status === "approved" ? "chip allowed" : "chip"}>{answerWord(r)}</span>
                </span>
                <div>
                  {r.kind === "app" ? <AppName request={r} known={known} /> : <span class="name">{subject(r, limitName)}</span>}{" "}
                  <span class="small muted">{r.deviceName}</span>
                  {r.kind === "app" && r.decision && <div class="small">The app rule is set to {r.decision}.</div>}
                  <div class="small muted">
                    {r.status === "withdrawn" ? "withdrawn by the kid, " : r.kind === "help" && r.seenBy ? `seen by ${r.seenBy}, ` : r.answeredBy ? `by ${r.answeredBy}, ` : ""}
                    <Time ms={answeredAt(r)} tz={view.tz} />
                  </div>
                  {r.kind === "help" && r.fix && (
                    <div class="small">
                      Where the phone was: <FixLine view={view} deviceId={r.deviceId} fix={r.fix} where={where} />
                    </div>
                  )}
                  {r.reason && (
                    <>
                      <span class="small muted">In their words:</span>
                      <blockquote class="kid">{r.reason}</blockquote>
                    </>
                  )}
                  {r.note && (
                    <>
                      <span class="small muted">Your answer:</span>
                      <blockquote>{r.note}</blockquote>
                    </>
                  )}
                </div>
              </div>
            ))}
          </div>
        </section>
      )}
    </Layout>
  );
};

export const PROPOSAL_STATUS = { pending: "Waiting for you", approved: "Approved", rejected: "Rejected", outdated: "Out of date" } as const;

/** Each change's effect on its chip: what it does to the kid's phone, or to what Belay collects, or who has access. */
const EFFECT_CHIP: Record<ProposalDetail["effect"], { css: string; words: string }> = {
  tightens: { css: "chip allowed", words: "tightens" },
  loosens: { css: "chip blocked", words: "loosens" },
  neither: { css: "chip", words: "neither" },
  watches: { css: "chip warn", words: "collects more" },
  unwatches: { css: "chip", words: "collects less" },
  access: { css: "chip warn", words: "gives access" },
};

export type ProposalDetails = ProposalDetail[];

/** A proposal in a parent's words (family/proposals.ts's parentWords): its title, and each change it makes. */
export interface ProposalShown {
  title: string;
  details?: ProposalDetails;
  /** What its Approve form carries besides the note (approveFields). */
  fields?: Record<string, string>;
}

/** The phone a proposal is about, or the whole family's. */
export const proposalWhere = (p: Pick<Proposal, "deviceName">): string => p.deviceName ?? "The whole family";

/**
 * A proposal waiting for a parent: what it changes, who proposed it and why, and Approve or
 * Reject. On the Proposals page, under its Waiting for you, and under the chat's answer that made
 * it, with a chip saying it waits, and forms that carry `back` (`/chat?thread=…`) so the parent
 * returns to the conversation.
 */
export const ProposalCard: FC<{ view: View; p: Proposal; stale?: string; shown?: ProposalShown; back?: string }> = ({ view, p, stale, shown, back }) => (
  <div class="card" id={back ? `proposal-${p.id}` : undefined}>
    <div class="ask-head">
      <span class="list-icon">
        <Icon name="proposal" />
      </span>
      <div>
        <strong>{shown?.title ?? changeWords(p.change, p.label).title}</strong>
        <p class="small muted">
          {proposalWhere(p)}
          {p.change.kind === "allow_app" && <span class="pkg"> · {p.change.package}</span>}
        </p>
      </div>
      {back && <span class="chip waiting">{PROPOSAL_STATUS[p.status]}</span>}
    </div>
    <p class="small muted">
      Proposed by {p.clientName}
      {p.parentName && <>, through {p.parentName}'s connection</>}, <Time ms={p.createdAt} tz={view.tz} />. Its reason, in its words:
    </p>
    <blockquote class="ai">{p.reason}</blockquote>
    {shown?.details && (
      <ul class="small">
        {shown.details.map((c) => (
          <li>
            {c.words} <span class={EFFECT_CHIP[c.effect].css}>{EFFECT_CHIP[c.effect].words}</span>
          </li>
        ))}
      </ul>
    )}
    {stale && (
      <Notice kind="warn">
        This is out of date: {stale} Approving it changes nothing; if you still want it, make the change on the phone's page.
      </Notice>
    )}
    <form class="stack" method="post" action={`/proposals/${p.id}/approve`}>
      <Csrf view={view} />
      {back && <input type="hidden" name="back" value={back} />}
      {Object.entries(shown?.fields ?? {}).map(([name, value]) => (
        <input type="hidden" name={name} value={value} />
      ))}
      {p.change.kind === "allow_app" && (
        <>
          <label for={`note-${p.id}`}>A note shown on the phone (optional)</label>
          <textarea id={`note-${p.id}`} name="note" maxlength={LIMITS.answerNote}></textarea>
        </>
      )}
      <div class="answers">
        <button type="submit">Approve</button>
        <button type="submit" class="quiet" formaction={`/proposals/${p.id}/reject`}>
          Reject
        </button>
      </div>
    </form>
  </div>
);

export const ProposalsPage: FC<{
  view: View;
  proposals: Proposal[];
  /** For pending proposals that are out of date now: what changed since (family/proposals.ts, outdatedBecause). */
  stale: ReadonlyMap<string, string>;
  /** Each proposal in a parent's words: its title, and for the waiting ones each change and what the Approve form carries. */
  shown?: ReadonlyMap<string, ProposalShown>;
  message?: string;
  error?: string;
}> = ({ view, proposals, stale, shown, message, error }) => {
  const pending = proposals.filter((p) => p.status === "pending");
  const decided = proposals.filter((p) => p.status !== "pending");
  return (
    <Layout view={view} title="Proposals">
      <h1>Proposals</h1>
      <p class="muted">
        What AI apps you connected, Belay's chat among them, proposed: anything that would loosen a phone's rules, collect more, give someone access,
        answer the kid or change a setting. Nothing changes until a parent approves it here. They only tighten a phone themselves, like blocking an
        app or pausing it; the Activity page shows when they did.
      </p>
      {message && <Notice>{message}</Notice>}
      {error && <Notice kind="error">{error}</Notice>}
      {pending.length === 0 ? (
        <Empty title="Nothing is waiting for you." />
      ) : (
        <section id="waiting">
          <h2 class="bl-eyebrow">Waiting for you</h2>
          {pending.map((p) => (
            <ProposalCard view={view} p={p} stale={stale.get(p.id)} shown={shown?.get(p.id)} />
          ))}
        </section>
      )}
      {decided.length > 0 && (
        <section id="decided">
          <h2 class="bl-eyebrow">Decided</h2>
          <div class="card answered">
            {decided.map((p) => (
              <div class="change">
                <span>
                  <span class={p.status === "approved" ? "chip allowed" : "chip"}>{PROPOSAL_STATUS[p.status]}</span>
                </span>
                <div>
                  {shown?.get(p.id)?.title ?? changeWords(p.change, p.label).title} <span class="small muted">{proposalWhere(p)}</span>
                  <div class="small muted">
                    proposed by {p.clientName}
                    {p.decidedBy && (p.status === "outdated" ? `; not applied when ${p.decidedBy} approved it` : `; ${p.status} by ${p.decidedBy}`)}
                  </div>
                  {p.status === "outdated" && p.outdatedWhy && <div class="small">{p.outdatedWhy}</div>}
                </div>
              </div>
            ))}
          </div>
        </section>
      )}
    </Layout>
  );
};
