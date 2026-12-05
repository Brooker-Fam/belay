/**
 * Phase 5's texts on the parent pages (Option A): a phone's Texts tab. Turning texts on or off
 * (Google Messages stays the texting app, and Belay reads new texts on the phone for possible
 * dangers), what Belay sends (the tier, and self-harm alerts), what's never read and the private
 * numbers, the alerts (a possible danger with "This was a mistake"; a new number with "Add as
 * contact"; a number that isn't a contact's with "Block" while calls are on), the week's counts,
 * and exactly what the kid sees about it. With texts on, the alerts and counts come first and the
 * explanation folds away. A tier-3 message is the kid's or someone else's words, and contact names
 * the family's: escaped like everything in JSX.
 */
import type { FC } from "hono/jsx";
import type { Enforcement } from "../../device/schemas.js";
import { CALL_LIMITS } from "../../family/calls/numbers.js";
import type { Contact } from "../../family/calls/store.js";
import type { DeviceView } from "../../family/devices.js";
import { DEFAULT_TEXTS, TEXT_ALERT_DAYS, TEXT_STAT_DAYS, type TextAlertView, type TextCountView, type TextSettings } from "../../family/texts/store.js";
import {
  ARCHIVAL_WORDS,
  CATEGORY_ABOUT,
  CATEGORY_NAMES,
  DIRECTION_WORDS,
  GOOGLE_MESSAGES_NOTICE,
  NEVER_READ,
  TIER_WORDS,
  type Tier,
  kidTextWords,
} from "../../family/texts/words.js";
import { Icon } from "../icons.js";
import { Csrf, Layout, Notice, OnThisPage, PostButton, Time, type View } from "../ui.js";
import { PhoneTabs } from "./screentime.js";

export interface TextsPageData {
  device: DeviceView;
  settings: TextSettings | null;
  /** What Belay on the phone says about texts (enforcement.texts). */
  report: Enforcement["texts"] | null;
  /** The newest alerts, newest first. */
  alerts: TextAlertView[];
  /** The last 7 days' counts, by contact or number. */
  counts: TextCountView[];
  contacts: Contact[];
  privateNumbers: number;
  /** How many alerts, and days of counts, the server keeps. */
  kept: { alerts: number; days: number };
  /** Calls' block list, which blocks texts too: Belay keeps it only while calls are on (it's the phone app then). */
  calls: { on: boolean; blocked: string[] };
}

/** What Belay on the phone says about texts: the server's own words, and the phone's, quoted. */
const PhoneReport: FC<{ settings: TextSettings | null; report: Enforcement["texts"] | null }> = ({ settings, report }) => {
  if (!settings?.enabled) return null;
  if (!report) return <p class="small muted">The phone hasn't said yet whether Belay can read texts: it does with its next check-in.</p>;
  return (
    <>
      {report.reading ? (
        <p class="small">
          On the phone: Belay reads new texts{report.via === "archival" && !report.problem ? ", and has named itself Google Messages' archival app" : ""}.
        </p>
      ) : (
        <Notice kind="warn">Belay can't read texts on the phone, so it can't count them or find possible dangers. Texting still works.</Notice>
      )}
      {report.problem && (
        <>
          <p class="small muted">Belay on the phone says:</p>
          <blockquote>{report.problem}</blockquote>
        </>
      )}
    </>
  );
};

const TierForm: FC<{ view: View; device: DeviceView; settings: TextSettings | null }> = ({ view, device, settings }) => {
  const on = settings?.enabled === true;
  const tier = settings?.tier ?? DEFAULT_TEXTS.tier;
  const selfHarm = settings?.selfHarmAlerts ?? DEFAULT_TEXTS.selfHarmAlerts;
  return (
    <form
      class="stack card"
      method="post"
      action={`/devices/${device.id}/texts`}
      id="choose"
      data-confirm={on ? undefined : "Turn texts on? Belay reads new texts on this phone with simple rules, and the kid sees that it does."}
    >
      <Csrf view={view} />
      {!on && <input type="hidden" name="enabled" value="1" />}
      <fieldset>
        <legend>
          <strong>What Belay sends you</strong>
        </legend>
        {([1, 2, 3] as const).map((t) => (
          <>
            <label class="check">
              <input type="radio" name="tier" value={`${t}`} checked={tier === t} aria-describedby={`tier-${t}-hint`} /> {TIER_WORDS[t].name}
            </label>
            <p class="hint small muted" id={`tier-${t}-hint`}>
              {TIER_WORDS[t].about}
            </p>
          </>
        ))}
      </fieldset>
      <label class="check">
        <input type="checkbox" name="self_harm" value="1" checked={selfHarm} aria-describedby="self-harm-hint" /> Self-harm alerts
      </label>
      <p class="hint small muted" id="self-harm-hint">
        With alerts: when a text the kid sends talks about hurting themselves, Belay tells you at once, without the message. Either way, the kid sees 988's
        number on the phone at once, and the kid's phone says which you chose.
      </p>
      <p class="muted small">
        The kid sees on the phone that Belay reads their texts, and what it sends you. Only a parent turns texts on or off, or chooses what Belay sends: AI
        apps only propose it, for you to approve. AI apps see alerts, and propose changes here, only if you allow Text alerts in Settings (it starts
        off), and never see the counts.
      </p>
      <div>
        <button type="submit">{on ? "Save" : "Turn texts on"}</button>
      </div>
    </form>
  );
};

/** "Add as contact": the number, a name the kid sees, texts allowed (and calls, unless unticked); a parent's alone. */
const AddContact: FC<{ view: View; device: DeviceView; number: string }> = ({ view, device, number }) => (
  <form class="row inline" method="post" action={`/devices/${device.id}/texts/contacts`}>
    <Csrf view={view} />
    <input type="hidden" name="number" value={number} />
    <input type="text" name="name" maxlength={CALL_LIMITS.contactName} required placeholder="Their name" aria-label={`A name for ${number}`} />
    <label class="check small">
      <input type="checkbox" name="calls" value="1" checked /> Can call too
    </label>
    <button type="submit" class="quiet">
      Add as contact
    </button>
  </form>
);

/**
 * One alert: when, what kind, which way and with whom, the message at tier 3, and what a parent can
 * do. "This was a mistake" is for a possible danger the rules found, not a new number (a fact);
 * "Add as contact" is for a new number; "Block" for any number that isn't a contact's, while calls
 * are on.
 */
const AlertRow: FC<{
  view: View;
  device: DeviceView;
  alert: TextAlertView;
  names: ReadonlyMap<string, string>;
  byNumber: ReadonlyMap<string, string>;
  calls: TextsPageData["calls"];
}> = ({ view, device, alert: a, names, byNumber, calls }) => {
  const contact = a.contactId === null ? null : (names.get(a.contactId) ?? a.contactName);
  const nowContact = a.number !== null ? byNumber.get(a.number) : undefined;
  return (
    <div class="change" id={`alert-${a.id}`}>
      <Time ms={a.at} tz={view.tz} />
      <div>
        <span>
          <strong>{CATEGORY_NAMES[a.category]}</strong>
          {a.severity === "urgent" && <span class="chip warn">urgent</span>}
          {a.mistakeAt !== null && <span class="chip">a mistake</span>}
        </span>
        <div class="small">
          {DIRECTION_WORDS[a.direction]} · {a.direction === "in" ? "from " : "to "}
          {contact !== null ? <strong>{contact}</strong> : <strong class="pkg">{a.number ?? ""}</strong>}
          {a.contactId !== null && !names.has(a.contactId) && <span class="muted"> (a contact since removed)</span>}
          {nowContact !== undefined && <span class="muted"> (now a contact: {nowContact})</span>}
        </div>
        <p class="small muted">{CATEGORY_ABOUT[a.category]}</p>
        {a.line !== null && (
          <>
            <p class="small muted">The message where the rules found it ({a.direction === "out" ? "the kid's words" : "the other person's words"}):</p>
            <blockquote class={a.direction === "out" ? "kid" : undefined}>{a.line}</blockquote>
          </>
        )}
        {a.mistakeAt !== null ? (
          <p class="small muted">
            Marked a mistake <Time ms={a.mistakeAt} tz={view.tz} />
            {a.mistakeBy ? ` by ${a.mistakeBy}` : ""}.
          </p>
        ) : (
          a.category !== "unknown_contact" && (
            <PostButton
              view={view}
              action={`/devices/${device.id}/texts/alerts/${a.id}/mistake`}
              kind="quiet"
              confirm="Mark this alert as a mistake? Simple rules found it, and they get it wrong sometimes. Its message, if Belay kept one, is deleted."
            >
              This was a mistake
            </PostButton>
          )
        )}
        {a.number !== null && nowContact === undefined && (
          <>
            {a.category === "unknown_contact" && <AddContact view={view} device={device} number={a.number} />}
            {calls.blocked.includes(a.number) ? (
              <p class="small muted">Blocked: Android blocks their calls and texts to this phone.</p>
            ) : (
              calls.on && (
                <PostButton
                  view={view}
                  action={`/devices/${device.id}/texts/blocked`}
                  fields={{ number: a.number }}
                  kind="danger"
                  confirm={`Block ${a.number}? Android blocks their calls and texts to this phone. You can unblock them on the Calls tab.`}
                >
                  Block
                </PostButton>
              )
            )}
          </>
        )}
      </div>
    </div>
  );
};

/** What the kid sees under "What your parent can see": the phone's own words, from the same place (core's DataCategory.kt). */
const KidSees: FC<{ tier: Tier; selfHarmAlerts: boolean }> = ({ tier, selfHarmAlerts }) => {
  const words = kidTextWords(tier, selfHarmAlerts);
  return (
    <>
      <p class="small">
        <strong>{words.title}</strong>
      </p>
      <ul class="small">
        {words.details.map((line) => (
          <li>{line}</li>
        ))}
      </ul>
    </>
  );
};

export const TextsPage: FC<{ view: View; data: TextsPageData; message?: string; error?: string }> = ({ view, data, message, error }) => {
  const { device, settings: s } = data;
  const on = s?.enabled === true;
  const names = new Map(data.contacts.map((c) => [c.id, c.name]));
  const byNumber = new Map(data.contacts.flatMap((c) => c.numbers.map((n) => [n, c.name] as const)));
  const tier = s?.tier ?? DEFAULT_TEXTS.tier;
  const selfHarm = s?.selfHarmAlerts ?? DEFAULT_TEXTS.selfHarmAlerts;
  // With texts off, alerts and counts show only if some are kept from before.
  const kept = on || data.alerts.length > 0 || data.counts.length > 0;

  const status = (
    <>
      <h2 id="texts">Texts</h2>
      <div class="card">
        <div class="ask-head">
          <span class="list-icon">
            <Icon name="chat" />
          </span>
          <div>
            {on ? (
              <p>
                Texts are on, since {s.enabledAt !== null ? <Time ms={s.enabledAt} tz={view.tz} /> : "a while"}: Belay reads new texts on this phone and
                sends you {TIER_WORDS[s.tier].name.toLowerCase()}.
              </p>
            ) : (
              <p>Texts are off: Belay reads no texts on this phone. Turn them on below to hear about possible dangers in the kid's texts.</p>
            )}
          </div>
        </div>
        <PhoneReport settings={s} report={data.report} />
        <details class="about" {...(on ? {} : { open: true })}>
          <summary>How texts work</summary>
          <p class="small">{ARCHIVAL_WORDS}</p>
          <p class="small">
            <strong>Never read</strong>: {NEVER_READ}
          </p>
          <p class="small">
            Private numbers:{" "}
            <a href={`/devices/${device.id}/calls#private`}>
              {data.privateNumbers === 0 ? "none yet" : data.privateNumbers === 1 ? "1 number" : `${data.privateNumbers} numbers`}
            </a>
            , on the Calls tab. Belay never records calls or reads texts with them, or with a contact who has one: a helpline the kid might text, say.
          </p>
          <p class="small">
            <strong>How Belay finds possible dangers</strong>: simple word and phrase rules, on the phone: a stranger asking to meet or for the kid's
            address, someone asking for photos or to keep a secret, what scams ask for, insults and threats, and, in texts the kid sends, words about hurting
            themselves or their address sent to someone who isn't a contact. Rules miss things and sometimes find what isn't there: every alert is a possible
            danger, never a fact about the kid. Contacts count as known, so adding the kid's friends as contacts keeps alerts about new numbers and strangers
            quiet.
          </p>
          {on && <p class="small muted">{GOOGLE_MESSAGES_NOTICE}</p>}
        </details>
        {on && (
          <PostButton
            view={view}
            action={`/devices/${device.id}/texts/off`}
            kind="quiet"
            confirm="Turn texts off? Belay stops reading texts on this phone, and gives up permission to read them. Texting works as before."
          >
            Turn texts off
          </PostButton>
        )}
      </div>
    </>
  );

  const choose = (
    <>
      <h2>What Belay sends</h2>
      <TierForm view={view} device={device} settings={s} />
    </>
  );

  const alerts = (
    <>
      <h2 id="alerts">Alerts</h2>
      <div class="card">
        <p class="muted small">
          Newest first{data.kept.alerts > data.alerts.length ? `, the newest ${data.alerts.length} of ${data.kept.alerts}` : ""}. Alerts are kept {TEXT_ALERT_DAYS} days.
          Urgent ones reach your browser at once, if you turned notices on; the rest are in the daily summary.
        </p>
        {data.alerts.length === 0 && <p class="muted">{on ? "No alerts yet." : "None: texts are off."}</p>}
        {data.alerts.map((a) => (
          <AlertRow view={view} device={device} alert={a} names={names} byNumber={byNumber} calls={data.calls} />
        ))}
      </div>
    </>
  );

  const counts = (
    <>
      <h2 id="counts">Who the kid texts</h2>
      <div class="card">
        <p class="muted small">
          The last 7 days: texts sent and received with each contact, and each number that isn't a contact. Counts are kept {TEXT_STAT_DAYS} days. Never what
          the texts say.
        </p>
        {data.counts.length === 0 && <p class="muted">{on ? "No texts counted in the last 7 days." : "None: texts are off."}</p>}
        {data.counts.map((t) => {
          const contact = t.contactId !== null ? (names.get(t.contactId) ?? t.contactName) : null;
          const nowContact = t.number !== null ? byNumber.get(t.number) : undefined;
          const total = t.sent + t.received;
          return (
            <div class="change">
              <span class="small">
                <strong>{total}</strong> {total === 1 ? "text" : "texts"}
              </span>
              <div>
                <span>
                  {contact !== null ? <strong>{contact}</strong> : <strong class="pkg">{t.number ?? ""}</strong>}
                  {nowContact !== undefined && <span class="small muted"> (now a contact: {nowContact})</span>}
                </span>
                <div class="small">
                  {t.sent} sent · {t.received} received, on {t.days === 1 ? "1 day" : `${t.days} days`}
                </div>
                {t.number !== null && nowContact === undefined && <AddContact view={view} device={device} number={t.number} />}
              </div>
            </div>
          );
        })}
      </div>
    </>
  );

  const kid = (
    <>
      <h2 id="kid">What the kid sees</h2>
      <div class="card">
        <p class="small muted">
          {on ? "Under \"What your parent can see\" on the phone, word for word:" : "Once texts are on, the phone shows this under \"What your parent can see\", word for word:"}
        </p>
        <KidSees tier={tier} selfHarmAlerts={selfHarm} />
        <p class="small muted">
          The phone also lists each alert Belay sent you, by kind, and says when it sent the message too. When a text the kid sends talks about hurting
          themselves, it shows them 988's number at once.
        </p>
      </div>
    </>
  );

  // On: what happened first, the choices after. Off: the choice first.
  const links: [string, string][] = on
    ? [
        ["#texts", "Texts"],
        ["#alerts", "Alerts"],
        ["#counts", "Who the kid texts"],
        ["#choose", "What Belay sends"],
        ["#kid", "What the kid sees"],
      ]
    : [["#texts", "Texts"], ["#choose", "What Belay sends"], ...(kept ? ([["#alerts", "Alerts"], ["#counts", "Who the kid texts"]] as [string, string][]) : []), ["#kid", "What the kid sees"]];
  return (
    <Layout view={view} title={`${device.name}: texts`}>
      <h1>{device.name}</h1>
      <PhoneTabs view={view} device={device} current="texts" />
      {message && <Notice>{message}</Notice>}
      {error && <Notice kind="error">{error}</Notice>}
      <OnThisPage links={links} />
      {status}
      {on ? (
        <>
          {alerts}
          {counts}
          {choose}
        </>
      ) : (
        <>
          {choose}
          {kept && alerts}
          {kept && counts}
        </>
      )}
      {kid}
    </Layout>
  );
};
