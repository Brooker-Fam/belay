import type { FC } from "hono/jsx";
import type { Companion, CompanionRequest, createCompanionCode, pendingCompanionCodes } from "../../companion/store.js";
import { formatDuration } from "../../time.js";
import { Csrf, Layout, Notice, PostButton, Time, type View } from "../ui.js";
import { CompanionTexts, TextSummary } from "./companion-texts.js";

const inbox = "https://familylink.google.com/notifications";
const title = {
  help: "I need help",
  talk: "Can we talk?",
  time: "More time",
  app: "App request",
  agreement: "Family agreement",
};
const starter = "We’ll ask before downloading an app. At bedtime we’ll put our phones away. If something feels wrong, we can talk about it together.";

export const NewCompanionPage: FC<{ view: View; pending: ReturnType<typeof pendingCompanionCodes> }> = ({ view, pending }) => (
  <Layout view={view} title="Pair Belay Kids">
    <h1>Pair Belay Kids</h1>
    <p>Keep Family Link and the same Google account. This preview needs a separate Android install. <a href="https://github.com/Brooker-Fam/belay/blob/main/docs/companion.md">Installation instructions</a></p>
    <form class="stack card" method="post" action="/companions">
      <Csrf view={view} />
      <label for="name">Phone name</label>
      <input id="name" type="text" name="name" maxlength={60} required placeholder="Sam’s phone" />
      <div><button type="submit">Get pairing code</button></div>
    </form>
    {pending.map((p) => (
      <div class="card row spread">
        <span>{p.name} · Code expires in {formatDuration(p.expiresAt - view.now)}</span>
        <PostButton view={view} action="/companions/cancel" kind="quiet" fields={{ hash: p.codeHash }}>Cancel code</PostButton>
      </div>
    ))}
    <p class="muted small">Share requests, replies and your agreement. Text alerts are optional. Family Link handles downloads and screen time.</p>
  </Layout>
);

export const CompanionCodePage: FC<{
  view: View; name: string; code: ReturnType<typeof createCompanionCode>; server: string;
}> = ({ view, name, code, server }) => (
  <Layout view={view} title="Pair Belay Kids">
    <h1>Pair {name}</h1>
    <div class="card">
      <p>Enter this code in Belay Kids.</p>
      <p class="code" id="companion-code">{code.display}</p>
      <p class="muted small">One use · Expires <Time ms={code.expiresAt} tz={view.tz} /></p>
      {server !== "https://belaykids.com" && <p>Choose your own server on the phone and enter <bdi>{server}</bdi>.</p>}
    </div>
    <a class="button" href="/">Check connection</a>
  </Layout>
);

type Pair = { phone: Companion; request: CompanionRequest };

export const CompanionSummary: FC<{ phone: Companion; view: View }> = ({ phone, view }) => (
  <section class="card">
    <h2 class="in-card"><a href={`/companions/${phone.id}`}><bdi>{phone.name}</bdi></a></h2>
    <p class="small muted">Belay Kids · Last sync <Time ms={phone.lastSync} tz={view.tz} /></p>
    {phone.pending > 0 && <p><a href="/requests">{phone.requests.some(r => r.kind === "help" && r.reply === null) ? "Help requested" : `${phone.pending} waiting for you`}</a></p>}
    <TextSummary phone={phone} view={view} />
    <a href={`/companions/${phone.id}`}>{phone.agreement ? "View agreement and replies" : "Set a family agreement"}</a>
  </section>
);

function pairs(phones: Companion[]) {
  return phones.flatMap((phone) => phone.requests.map((request) => ({ phone, request })));
}

const Reply: FC<Pair & { view: View; back: string }> = ({ phone, request, view, back }) => {
  const key = `reply-${phone.id}-${request.id}`;
  return (
    <article class="card">
      <h3 class="in-card">{title[request.kind]}</h3>
      <p class="small muted"><bdi>{phone.name}</bdi> · Belay Kids · <Time ms={request.created_at} tz={view.tz} /></p>
      {request.message && <p dir="auto">{request.message}</p>}
      {request.kind === "app" && <p><a href={inbox}>Review in Family Link</a> · A reply here won’t approve a download.</p>}
      {request.kind === "time" && <p>Change the time limit in Family Link.</p>}
      {request.kind === "help" && <p>Contact your child directly. They may only see this reply when they open Belay Kids.</p>}
      <form class="stack" method="post" action={`/companions/${phone.id}/requests/${request.id}/reply`}>
        <Csrf view={view} />
        <input type="hidden" name="back" value={back} />
        <label for={key}>Reply to <bdi>{phone.name}</bdi></label>
        <textarea name="reply" id={key} required maxlength={500} rows={2} />
        <div><button type="submit">Send reply</button></div>
      </form>
    </article>
  );
};

export const CompanionInbox: FC<{ phones: Companion[]; view: View; back: "requests" | "phone" }> = ({ phones, view, back }) => {
  const all = pairs(phones);
  const open = all.filter(({ request: r }) => r.reply === null)
    .sort((a, b) => Number(b.request.kind === "help") - Number(a.request.kind === "help") || b.request.created_at - a.request.created_at);
  const answered = all.filter(({ request: r }) => r.reply !== null)
    .sort((a, b) => (b.request.replied_at ?? 0) - (a.request.replied_at ?? 0));
  return (
    <>
      {open[0]?.request.kind === "help" && <h2 id="companion-help">Help requested</h2>}
      {open.map((pair) => <Reply {...pair} view={view} back={back} />)}
      {answered.length > 0 && (
        <details class="card">
          <summary>Belay Kids replies ({answered.length})</summary>
          {answered.map(({ phone, request: r }) => (
            <article>
              <p><bdi>{phone.name}</bdi> · {title[r.kind]} · <Time ms={r.created_at} tz={view.tz} /></p>
              {r.message && <p dir="auto">{r.message}</p>}
              <p><strong>Reply</strong> · <bdi>{r.reply}</bdi></p>
            </article>
          ))}
        </details>
      )}
    </>
  );
};

export const CompanionPage: FC<{ phone: Companion; view: View; saved?: string }> = ({ phone, view, saved }) => (
  <Layout view={view} title={phone.name}>
    <a href="/">Phones</a>
    <h1><bdi>{phone.name}</bdi></h1>
    <p class="small muted">Belay Kids · Last sync <Time ms={phone.lastSync} tz={view.tz} /></p>
    {saved === "agreement" && <Notice>Saved. The phone will see the agreement on its next sync.</Notice>}
    {saved === "reply" && <Notice>Reply saved for the next sync.</Notice>}
    <CompanionInbox phones={[phone]} view={view} back="phone" />
    <CompanionTexts phone={phone} view={view} />
    <form class="stack card" method="post" action={`/companions/${phone.id}/agreement`}>
      <Csrf view={view} />
      <label for="agreement">Family agreement</label>
      <p class="small">These are words you agree on together. Set app limits and bedtime in <a href="https://familylink.google.com/">Family Link</a>.</p>
      {!phone.agreement && <p class="muted small">Edit this suggestion before sharing it.</p>}
      <textarea id="agreement" name="agreement" rows={5} maxlength={2000}>{phone.agreement || starter}</textarea>
      <div class="row">
        <button type="submit">Save and share</button>
        {view.chat && <a href={"/chat?new=1&guide=companion"}>Draft with Belay chat</a>}
      </div>
    </form>
    <p><a href={inbox}>Play approvals</a> · <a href="/settings#notifications">Notification settings</a></p>
    <details class="card">
      <summary>What Belay can see</summary>
      <p>
        This phone shares its name, last sync, agreement and messages sent inside Belay Kids. Optional text alerts share the type of concern,
        direction and time. SMS and MMS content, contacts, location, installed apps and browsing history stay private.
      </p>
      <p>Disconnecting deletes this agreement, request history and any text alerts from Belay. Family Link stays on.</p>
      <form method="post" action={`/companions/${phone.id}/disconnect`} class="stack">
        <Csrf view={view} />
        <label><input type="checkbox" name="confirm" value="remove" required /> Delete this phone’s Belay Kids history</label>
        <div><button type="submit" class="danger">Disconnect phone</button></div>
      </form>
    </details>
  </Layout>
);
