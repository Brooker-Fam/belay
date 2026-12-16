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
  aiAlerts: boolean;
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
  if (!report) return <p class="small muted">Waiting for the phone to confirm access.</p>;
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

const Recommended: FC<{ view: View; device: DeviceView }> = ({ view, device }) => (
  <div class="stack">
    <div>
      <strong>Alerts without message text</strong> <span class="chip protected">Recommended</span>
    </div>
    <p class="small">
      See daily counts by contact or number. Get alerts for new numbers and possible risks like scams. Self-harm alerts included.
    </p>
    <div>
      <PostButton
        view={view}
        action={`/devices/${device.id}/texts`}
        fields={{ enabled: "1", tier: String(DEFAULT_TEXTS.tier), self_harm: String(Number(DEFAULT_TEXTS.selfHarmAlerts)) }}
        confirm="Turn on text alerts? Belay checks new texts on the phone. Your child sees what you receive."
      >
        Turn on text alerts
      </PostButton>
    </div>
  </div>
);

const TierForm: FC<{ view: View; device: DeviceView; settings: TextSettings | null }> = ({ view, device, settings }) => {
  const on = settings?.enabled === true;
  const tier = settings?.tier ?? DEFAULT_TEXTS.tier;
  const selfHarm = settings?.selfHarmAlerts ?? DEFAULT_TEXTS.selfHarmAlerts;
  return (
    <form
      class="stack"
      method="post"
      action={`/devices/${device.id}/texts`}
      data-confirm={on ? undefined : "Turn on text monitoring with these settings? Your child sees what you receive."}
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
        With either alert option, Belay shows your child 988 if it detects possible self-harm in an outgoing text. Check this box to get an alert without the message.
      </p>
      <div>
        <button type="submit">{on ? "Save" : settings ? "Turn on text monitoring" : "Turn on with these settings"}</button>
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

interface TextProps {
  view: View;
  data: TextsPageData;
}

const TextStatus: FC<TextProps> = ({ view, data }) => {
  const { device, settings } = data;
  const on = settings?.enabled === true;

  return (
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
                <strong>Text monitoring is on</strong>{settings.enabledAt !== null && <> since <Time ms={settings.enabledAt} tz={view.tz} /></>}.
                Belay sends you {TIER_WORDS[settings.tier].name.toLowerCase()}.
              </p>
            ) : (
              <p><strong>Text monitoring is off</strong>. Texting still works. Belay reads no texts on this phone.</p>
            )}
          </div>
        </div>
        <PhoneReport settings={settings} report={data.report} />
        <details class="about" {...(on ? {} : { open: true })}>
          <summary>How monitoring works</summary>
          <p class="small">When enabled, Belay checks new SMS and MMS on the phone. It may miss RCS chats. Your child sees what you receive.</p>
        </details>
        <p class="small">
          <a href="/settings#ai-reads">{data.aiAlerts ? "AI apps can read alerts and any included message text" : "AI access to text alerts is off"}</a>.
        </p>
        {!settings && <Recommended view={view} device={device} />}
        {on && (
          <PostButton
            view={view}
            action={`/devices/${device.id}/texts/off`}
            kind="quiet"
            confirm="Turn off text monitoring? Belay gives up permission to read texts. Texting still works."
          >
            Turn off text monitoring
          </PostButton>
        )}
      </div>
    </>
  );
};

const TextOptions: FC<TextProps & { error?: string }> = ({ view, data, error }) => {
  const { device, settings } = data;
  const review = settings?.enabled === false;

  return (
    <div class="card">
      <details id="choose" {...(error || review ? { open: true } : {})}>
        <summary>{review ? "Review saved settings" : "Customize text alerts"}</summary>
        <TierForm view={view} device={device} settings={settings} />
      </details>
      <details>
        <summary>Privacy and coverage</summary>
        <p class="small">{ARCHIVAL_WORDS}</p>
        <p class="small">{NEVER_READ}</p>
        <p class="small">
          You have{" "}
          <a href={`/devices/${device.id}/calls#private`}>
            {data.privateNumbers === 0 ? "no numbers" : data.privateNumbers === 1 ? "1 number" : `${data.privateNumbers} numbers`}
          </a>
          {" "}on your private list. Belay never records calls or reads texts with them or with a contact who has one.
        </p>
        <p class="small">
          On-device rules look for risks like threats, requests for photos and strangers asking to meet. They can miss things or flag harmless texts.
          Adding a contact stops new-number and stranger alerts for them.
        </p>
        <p class="small">
          Belay keeps alerts for {TEXT_ALERT_DAYS} days and counts for {TEXT_STAT_DAYS} days. AI apps never see counts. Only a parent can change text monitoring.
        </p>
        {settings?.enabled && <p class="small muted">{GOOGLE_MESSAGES_NOTICE}</p>}
      </details>
    </div>
  );
};

const TextHistory: FC<TextProps> = ({ view, data }) => {
  const { device } = data;
  const on = data.settings?.enabled === true;
  const names = new Map(data.contacts.map((c) => [c.id, c.name]));
  const byNumber = new Map(data.contacts.flatMap((c) => c.numbers.map((n) => [n, c.name] as const)));

  return (
    <>
      <h2 id="alerts">Alerts</h2>
      <div class="card">
        <p class="muted small">
          {data.kept.alerts > data.alerts.length && <>Showing the newest {data.alerts.length} of {data.kept.alerts}. </>}
          {on && <><a href="/settings#notifications">Manage notifications</a> for urgent alerts. </>}
          Alerts expire after {TEXT_ALERT_DAYS} days.
        </p>
        {data.alerts.length === 0 && <p class="muted">{on ? "No alerts yet." : "Text monitoring is off."}</p>}
        {data.alerts.map((a) => (
          <AlertRow view={view} device={device} alert={a} names={names} byNumber={byNumber} calls={data.calls} />
        ))}
      </div>
      <h2 id="counts">Who the kid texts</h2>
      <div class="card">
        <p class="muted small">
          Texts sent and received in the last 7 days. Counts expire after {TEXT_STAT_DAYS} days.
        </p>
        {data.counts.length === 0 && <p class="muted">{on ? "No texts counted in the last 7 days." : "Text monitoring is off."}</p>}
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
};

export const TextsPage: FC<TextProps & { message?: string; error?: string }> = ({ view, data, message, error }) => {
  const { device, settings } = data;
  const on = settings?.enabled === true;
  const kept = on || data.alerts.length > 0 || data.counts.length > 0;
  const selected = settings ?? DEFAULT_TEXTS;
  const options = <TextOptions view={view} data={data} error={error} />;
  const kid = (
    <details class="card" id="kid">
      <summary>What your child {on ? "sees" : "would see"}</summary>
      <p class="small muted">{settings ? "For the saved settings" : "For the recommended settings"}</p>
      <KidSees tier={selected.tier} selfHarmAlerts={selected.selfHarmAlerts} />
      <p class="small muted">The phone lists the alerts Belay sent you and says when it included the message.</p>
    </details>
  );

  const choose = ["#choose", "What Belay sends"] as const;
  const history = [["#alerts", "Alerts"], ["#counts", "Who the kid texts"]] as const;
  const sections = on ? [...history, choose] : [choose, ...history];
  return (
    <Layout view={view} title={`${device.name}: texts`}>
      <h1>{device.name}</h1>
      <PhoneTabs view={view} device={device} current="texts" />
      {message && <Notice>{message}</Notice>}
      {error && <Notice kind="error">{error}</Notice>}
      {kept && <OnThisPage links={[["#texts", "Texts"], ...sections, ["#kid", "What your child sees"]]} />}
      <TextStatus view={view} data={data} />
      {!on && options}
      {kept && <TextHistory view={view} data={data} />}
      {on && options}
      {kid}
    </Layout>
  );
};
