import type { Child, FC } from "hono/jsx";
import type { GoogleAccount } from "../../auth/google.js";
import type { Parent, SignedInBrowser } from "../../auth/parents.js";
import type { Grant } from "../../oauth/store.js";
import type { PushSubscription } from "../../push.js";
import { ACTIVITY_DAYS, AI_SCOPES, aiScopeRevision, CALL_DAYS, LOCATION_DAYS, MAP_SITES, MAX_PARENT_NUMBERS, MOBILE_DATA_DAYS, NETWORK_DAYS, OFF_BY_DEFAULT, type Settings, USAGE_MONTHS } from "../../settings.js";
import { formatAgo, timeZones } from "../../time.js";
import { ChangePasswordForm, ChoosePasswordForm } from "./auth.js";
import { DownloadCard } from "./export.js";
import { NumberRows } from "./help.js";
import { Csrf, Fold, Layout, Notice, OnThisPage, PostButton, Time, type View } from "../ui.js";

/** Web Push on this browser: the buttons only show once app.js finds the browser can do it. */
const Notifications: FC<{ view: View; publicKey: string; browsers: PushSubscription[] }> = ({ view, publicKey, browsers }) => (
  <div class="card">
    <p>
      Belay can tell you on your phone or computer when a phone has a request waiting, an AI app proposes a change, or anyone signs in to Belay, a
      parent or a caregiver, so a sign-in with your password that wasn't you shows up at once. Each notice is end-to-end encrypted to your browser:
      its push service (Apple, Google, Mozilla or Microsoft) carries it but can't read it.
    </p>
    <p class="muted small" data-push-unsupported hidden>
      This browser can't get notifications from Belay. On an iPhone or iPad, add Belay to your Home Screen first (Share, then Add to Home Screen),
      open it from there, and turn notifications on in its Settings.
    </p>
    <noscript>
      <p class="muted small">Turning notifications on needs JavaScript.</p>
    </noscript>
    <div class="row">
      <form method="post" action="/settings/push/subscribe" id="push-on" data-vapid-key={publicKey} class="inline">
        <Csrf view={view} />
        <input type="hidden" name="endpoint" value="" />
        <input type="hidden" name="p256dh" value="" />
        <input type="hidden" name="auth" value="" />
        <button type="button" hidden>
          Turn on notifications on this browser
        </button>
      </form>
      <form method="post" action="/settings/push/unsubscribe" id="push-off" class="inline">
        <Csrf view={view} />
        <input type="hidden" name="endpoint" value="" />
        <button type="button" class="quiet" hidden>
          Turn off on this browser
        </button>
      </form>
    </div>
    <p class="small" data-push-status role="status"></p>
    <h3>Your browsers</h3>
    {browsers.length === 0 && <p class="muted">None yet.</p>}
    {browsers.map((b) => (
      <div class="row spread">
        <span>
          <strong>{b.name}</strong>
          <br />
          <span class="small muted">
            turned on <Time ms={b.createdAt} tz={view.tz} />; last notice {b.lastSentAt ? formatAgo(b.lastSentAt, view.now) : "never"}
          </span>
        </span>
        <PostButton view={view} action={`/settings/push/${b.id}/remove`} kind="danger" confirm={`Stop notices to ${b.name}?`}>
          Remove
        </PostButton>
      </div>
    ))}
    {browsers.length > 0 && (
      <p>
        <PostButton view={view} action="/settings/push/test" kind="quiet">
          Send a test notice
        </PostButton>
      </p>
    )}
  </div>
);

/**
 * Settings → Your account: where this parent is signed in, the kind of browser each says it is,
 * and Sign out for each (the second bypass audit's B1). Every new sign-in is pushed to every
 * parent at once (auth/signins.ts); its notice opens its own row here.
 */
const SignedInBrowsers: FC<{ view: View; browsers: SignedInBrowser[]; current: string }> = ({ view, browsers, current }) => (
  <div class="card" id="browsers">
    <h3>Where you're signed in</h3>
    <p class="small">
      Each browser signed in as you, with the kind of browser it says it is. Belay tells every parent about each new sign-in at once, on the browsers
      where notifications are on. One you don't know: sign it out here, then change your password below.
    </p>
    {browsers.map((b) => (
      <div class="row spread" id={`browser-${b.id}`}>
        <span>
          <strong>{b.browser ?? "A browser from before Belay noted which"}</strong>
          {b.id === current && <span class="chip">this browser</span>}
          <br />
          <span class="small muted">
            signed in <Time ms={b.createdAt} tz={view.tz} />, until <Time ms={b.expiresAt} tz={view.tz} />
          </span>
        </span>
        {b.id === current ? (
          <PostButton view={view} action="/logout" kind="quiet">
            Sign out<span class="sr-only"> this browser</span>
          </PostButton>
        ) : (
          <PostButton view={view} action={`/settings/browsers/${b.id}/sign-out`} kind="danger" confirm={`Sign out ${b.browser ?? "that browser"}?`}>
            Sign out<span class="sr-only"> {b.browser ?? "that browser"}</span>
          </PostButton>
        )}
      </div>
    ))}
  </div>
);

/** What Settings → Your account shows of Sign in with Google, and of this parent's password. */
export interface AccountView {
  username: string;
  /** False for a parent made with Google who hasn't chosen a password (auth/google.ts). */
  hasPassword: boolean;
  /** Whether the server has a Google client: Connect Google needs one. */
  googleOn: boolean;
  /** The Google account this parent signs in with, or null. */
  google: GoogleAccount | null;
}

/**
 * Settings → Your account: the Google account this parent signs in with, and Connect Google or
 * Disconnect Google. A parent with no password of their own can't disconnect it: they'd have no
 * way in. The reset-password command is the way back for one who loses their Google account.
 */
const GoogleSignIn: FC<{ view: View; account: AccountView }> = ({ view, account }) => (
  <div class="card" id="google">
    <h3>Sign in with Google</h3>
    {account.google ? (
      <>
        <p>
          You can sign in with the Google account <strong>{account.google.email}</strong>, connected <Time ms={account.google.linkedAt} tz={view.tz} />.
          {!account.googleOn && " Sign in with Google is off on this server now: whoever runs it can turn it back on (docs/server.md)."}
        </p>
        {account.hasPassword ? (
          <PostButton view={view} action="/settings/google/disconnect" kind="danger" confirm={`Disconnect ${account.google.email}? You'll sign in with your password.`}>
            Disconnect Google
          </PostButton>
        ) : (
          <p class="small">To disconnect it, choose a password below first, so you can still sign in.</p>
        )}
        <p class="muted small">
          Disconnecting doesn't sign out the browsers signed in already: sign those out above. Lost that Google account? Whoever runs the server
          can give you a password with the reset-password command (docs/server.md).
        </p>
      </>
    ) : (
      <>
        <p>
          Sign in with your own Google account instead of your password: never one that's on your kid's phone. Google asks which account; Belay
          keeps its email address and Google's id for it.
        </p>
        <PostButton view={view} action="/settings/google/connect" kind="quiet">
          Connect Google
        </PostButton>
      </>
    )}
  </div>
);

export const SettingsPage: FC<{
  view: View;
  settings: Settings;
  parents: Parent[];
  meId: string;
  /** Your account's Google sign-in and password. */
  account: AccountView;
  grants: Grant[];
  mcpUrl: string;
  push: { publicKey: string; browsers: PushSubscription[] };
  /** This parent's signed-in browsers, and which one this is. */
  signedIn: { browsers: SignedInBrowser[]; current: string };
  /** The daily summary's form (web/pages/server.tsx). */
  digest?: Child;
  /** Bringing back Getting started, once this parent hid it (web/pages/start.tsx). */
  start?: Child;
  /** This parent's chat history, and deleting it (web/chat.tsx), when the server has the chat or they have one. */
  chat?: Child;
  message?: string;
  error?: string;
}> = ({ view, settings, parents, meId, account, grants, mcpUrl, push, signedIn, digest, start, chat, message, error }) => {
  const apps = grants.filter((g) => g.kind === "oauth");
  const tokens = grants.filter((g) => g.kind === "pat");
  return (
    <Layout view={view} title="Settings">
      <h1>Settings</h1>
      {message && <Notice>{message}</Notice>}
      {error && <Notice kind="error">{error}</Notice>}
      <OnThisPage
        folded
        links={[
          ["#family", "Family"],
          ["#numbers", "The emergency card"],
          ["#notifications", "Notifications"],
          ["#ai", "AI access"],
          ["#parents", "Parents"],
          ["#account", "Your account"],
          ["#download", "Download your family's data"],
          ["#leave", "Delete our family's Belay"],
        ]}
      />

      {/* Each section folds under its heading (Fold): a parent comes here for one thing. */}
      <Fold heading={<h2 id="family">Family</h2>}>
        <form class="stack card" method="post" action="/settings">
          <Csrf view={view} />
          <label for="timezone">Timezone</label>
          <input id="timezone" type="text" name="timezone" list="zones" required value={settings.timezone} />
          <datalist id="zones">
            {timeZones().map((tz) => (
              <option value={tz} />
            ))}
          </datalist>
          <div class="num">
            <label for="silent">Silent after, in hours</label>
            <input id="silent" type="number" name="silent_hours" min={1} max={168} required value={String(settings.silentHours)} aria-describedby="silent-hint" />
            <p class="hint small muted" id="silent-hint">
              Belay reports a phone as silent when it's been this long without contact.
            </p>
          </div>
          <fieldset>
            <legend>
              <strong>How long Belay keeps records, then deletes them</strong>
            </legend>
            <div class="num">
              <label for="usage-months">Screen time, in months</label>
              <input
                id="usage-months"
                type="number"
                name="usage_months"
                min={USAGE_MONTHS.min}
                max={USAGE_MONTHS.max}
                required
                value={String(settings.usageMonths)}
                aria-describedby="usage-months-hint"
              />
              <p class="hint small muted" id="usage-months-hint">
                Extra time given that long ago is deleted too.
              </p>
            </div>
            <div class="num">
              <label for="call-days">Calls, in days</label>
              <input id="call-days" type="number" name="call_days" min={CALL_DAYS.min} max={CALL_DAYS.max} required value={String(settings.callDays)} aria-describedby="call-days-hint" />
              <p class="hint small muted" id="call-days-hint">
                The record of calls, for phones that record them.
              </p>
            </div>
            <div class="num">
              <label for="network-days">Network activity, in days</label>
              <input
                id="network-days"
                type="number"
                name="network_days"
                min={NETWORK_DAYS.min}
                max={NETWORK_DAYS.max}
                required
                value={String(settings.networkDays)}
                aria-describedby="network-days-hint"
              />
              <p class="hint small muted" id="network-days-hint">
                Which websites and services apps looked up, for phones with network logging on.
              </p>
            </div>
            <div class="num">
              <label for="mobile-data-days">Mobile data use, in days</label>
              <input
                id="mobile-data-days"
                type="number"
                name="mobile_data_days"
                min={MOBILE_DATA_DAYS.min}
                max={MOBILE_DATA_DAYS.max}
                required
                value={String(settings.mobileDataDays)}
                aria-describedby="mobile-data-days-hint"
              />
              <p class="hint small muted" id="mobile-data-days-hint">
                How much mobile data each app used, for phones that measure it.
              </p>
            </div>
            <div class="num">
              <label for="activity-days">Activity log, in days</label>
              <input
                id="activity-days"
                type="number"
                name="activity_days"
                min={ACTIVITY_DAYS.min}
                max={ACTIVITY_DAYS.max}
                required
                value={String(settings.activityDays)}
                aria-describedby="activity-days-hint"
              />
              <p class="hint small muted" id="activity-days-hint">
                Older entries are deleted. {ACTIVITY_DAYS.min} days at least.
              </p>
            </div>
          </fieldset>
          <fieldset>
            <legend>
              <strong>How long Belay keeps where the phone was, in days</strong>
            </legend>
            <div class="num">
              <label for="days-periodic">Shared on a schedule</label>
              <input id="days-periodic" type="number" name="days_periodic" min={LOCATION_DAYS.periodic.min} max={LOCATION_DAYS.periodic.max} required value={String(settings.locationDays.periodic)} />
            </div>
            <div class="num">
              <label for="days-checks">Your checks</label>
              <input id="days-checks" type="number" name="days_checks" min={LOCATION_DAYS.checks.min} max={LOCATION_DAYS.checks.max} required value={String(settings.locationDays.checks)} />
            </div>
            <div class="num">
              <label for="days-events">Arrivals and departures</label>
              <input
                id="days-events"
                type="number"
                name="days_placeEvents"
                min={LOCATION_DAYS.placeEvents.min}
                max={LOCATION_DAYS.placeEvents.max}
                required
                value={String(settings.locationDays.placeEvents)}
              />
            </div>
            <div class="num">
              <label for="days-lost">Lost mode, after it ends</label>
              <input id="days-lost" type="number" name="days_lostAfter" min={LOCATION_DAYS.lostAfter.min} max={LOCATION_DAYS.lostAfter.max} required value={String(settings.locationDays.lostAfter)} />
            </div>
            <p class="muted small">Where the phone was when the kid asked for help is kept with their request. The hourly clean-up deletes the rest.</p>
            <label for="map-site">"Open in a map" goes to</label>
            <select id="map-site" name="map_site">
              {Object.entries(MAP_SITES).map(([key, name]) => (
                <option value={key} selected={settings.mapSite === key}>
                  {name}
                </option>
              ))}
            </select>
            <p class="muted small">Only your browser follows that link, when you click it. Belay's server never asks a map site anything, and shows no map.</p>
          </fieldset>
          <div>
            <button type="submit">Save family settings</button>
          </div>
        </form>
        <form class="stack card" method="post" action="/settings/ai-scopes">
          <Csrf view={view} />
          <input type="hidden" name="ai_revision" value={aiScopeRevision(settings)} />
          <fieldset id="ai-reads">
            <legend>
              <strong>What AI apps may read</strong>
            </legend>
            <p class="muted small">Connected AI apps (like Claude) send what they read to their provider. Turn off what they shouldn't see. The kid's phone shows which ones are on.</p>
            <p class="muted small">
              Turn off a category and Belay’s chat starts fresh for every parent. You can still read your earlier messages. Other AI apps keep their own history.
            </p>
            {settings.newAiScopes.length > 0 && (
              <p class="small">
                <span class="chip new">new</span> marks what Belay added since you last saved these.{" "}
                {settings.newAiScopes.some((s) => settings.aiScopes[s]) && settings.newAiScopes.some((s) => !settings.aiScopes[s])
                  ? "The ones ticked are on, like the others you left on: save to keep them, or untick them. The others start off: tick them to let AI apps read them."
                  : settings.newAiScopes.some((s) => settings.aiScopes[s])
                  ? "It's on, like the others you left on: save to keep it, or untick it."
                  : settings.newAiScopes.every((s) => OFF_BY_DEFAULT.includes(s))
                    ? "It starts off for every family: tick it to let AI apps read it."
                    : "Because you turned something off before, it starts off: tick it to let AI apps read it."}
              </p>
            )}
            {Object.entries(AI_SCOPES).map(([key, label]) => (
              <label class="check">
                <input type="checkbox" name="ai_scope" value={key} checked={settings.aiScopes[key as keyof typeof AI_SCOPES]} /> {label}
                {OFF_BY_DEFAULT.includes(key as keyof typeof AI_SCOPES) && <span class="small muted"> (off until you turn it on)</span>}
                {settings.newAiScopes.includes(key as keyof typeof AI_SCOPES) && <span class="chip new">new</span>}
              </label>
            ))}
          </fieldset>
          <div>
            <button type="submit">Save AI permissions</button>
          </div>
        </form>
      </Fold>

      <Fold heading={<h2 id="numbers">The emergency card</h2>}>
        <form class="stack card numbers" method="post" action="/settings/parent-numbers">
          <Csrf view={view} />
          <p class="small">
            The kid's emergency card, on Belay's screen even while the phone is paused, always has 911 and 988, call or text. It also lists these
            numbers, on every phone that doesn't have its own (a phone's Location and help tab can give it its own), and the contacts marked parent on a
            phone's Calls tab.
          </p>
          <NumberRows rows={Array.from({ length: MAX_PARENT_NUMBERS }, (_, i) => settings.parentNumbers[i] ?? { name: "", number: "" })} />
          <p class="muted small">In international form: + and the country code, like +15555550100.</p>
          <div>
            <button type="submit">Save numbers</button>
          </div>
        </form>
      </Fold>

      <Fold heading={<h2 id="notifications">Notifications</h2>}>
        <Notifications view={view} publicKey={push.publicKey} browsers={push.browsers} />
        {digest}
      </Fold>

      <Fold heading={<h2 id="ai">AI access</h2>}>
        <div class="card">
          <p>
            Connect Claude or another MCP client to <code>{mcpUrl}</code>. It can read what you allow above, mark apps reviewed, block an app, pause
            or lock a phone, and tighten its screen time. Anything that loosens a rule is only a proposal until a parent approves it on the Proposals
            page, and only a parent answers the kid's requests or turns measuring screen time on or off.
          </p>
          <h3>Connected apps</h3>
          {apps.length === 0 && <p class="muted">None.</p>}
          {apps.map((g) => (
            <div class="row spread">
              <span>
                <strong>{g.clientName}</strong> {g.clientHost && <span class="muted small">({g.clientHost})</span>}
                <br />
                <span class="small muted">
                  connected by {g.parentName} <Time ms={g.createdAt} tz={view.tz} />; last used {g.lastUsedAt ? formatAgo(g.lastUsedAt, view.now) : "never"}
                </span>
              </span>
              <PostButton view={view} action={`/settings/ai/${g.id}/revoke`} kind="danger" confirm={`Disconnect ${g.clientName}?`}>
                Disconnect
              </PostButton>
            </div>
          ))}
          <h3>Personal access tokens</h3>
          <p class="muted small">For Claude Code and other clients that send a header. Each one works until you revoke it.</p>
          {tokens.map((g) => (
            <div class="row spread">
              <span>
                <strong>{g.clientName}</strong>
                <br />
                <span class="small muted">
                  made by {g.parentName} <Time ms={g.createdAt} tz={view.tz} />; last used {g.lastUsedAt ? formatAgo(g.lastUsedAt, view.now) : "never"}
                </span>
              </span>
              <PostButton view={view} action={`/settings/ai/${g.id}/revoke`} kind="danger" confirm={`Revoke ${g.clientName}?`}>
                Revoke
              </PostButton>
            </div>
          ))}
          <form class="row" method="post" action="/settings/tokens">
            <Csrf view={view} />
            <label for="token-name" class="sr-only">
              Token name
            </label>
            <input id="token-name" type="text" name="name" maxlength={60} required placeholder="Claude Code on my laptop" />
            <button type="submit" class="quiet">
              Make a token
            </button>
          </form>
        </div>
        {chat}
      </Fold>

      <Fold heading={<h2 id="parents">Parents</h2>}>
        <div class="card">
          <p>
            Each parent can manage every phone in this family and change family settings. For temporary access to selected phones,{" "}
            <a href="/caregivers#add">add a caregiver</a>.
          </p>
          {parents.map((p) => (
            <div class="row spread">
              <span>
                {p.name} <span class="muted small">({p.username})</span>
                {p.id === meId && <span class="chip">you</span>}
              </span>
              {p.id !== meId && (
                <PostButton view={view} action={`/settings/parents/${p.id}/remove`} kind="danger" confirm={`Remove ${p.name}? Their sign-ins and AI connections end.`}>
                  Remove
                </PostButton>
              )}
            </div>
          ))}
          <p>
            <PostButton view={view} action="/settings/invite" kind="quiet">
              Invite another parent
            </PostButton>
          </p>
        </div>
      </Fold>

      <Fold heading={<h2 id="account">Your account</h2>}>
        {start}
        <SignedInBrowsers view={view} browsers={signedIn.browsers} current={signedIn.current} />
        {(account.googleOn || account.google) && <GoogleSignIn view={view} account={account} />}
        <div class="card" id="your-password">
          {account.hasPassword ? <ChangePasswordForm view={view} /> : <ChoosePasswordForm view={view} username={account.username} />}
        </div>
        <div class="card">
          <p>Signed in somewhere you shouldn't be? This signs you out on every browser, including this one.</p>
          <PostButton view={view} action="/settings/sign-out-everywhere" kind="danger" confirm="Sign out on every browser?">
            Sign out everywhere
          </PostButton>
        </div>
      </Fold>

      <Fold heading={<h2 id="download">Download your family's data</h2>}>
        <DownloadCard view={view} />
      </Fold>

      <Fold heading={<h2 id="leave">Delete our family's Belay</h2>}>
        <div class="card">
          <p>
            Done with Belay? This deletes everything this server keeps about your family, for every parent, at once. The next page says what goes and
            what doesn't, and asks you to confirm. Want a copy first? Download it just above.
          </p>
          <a class="button quiet" href="/settings/delete-family">
            Delete our family's Belay…
          </a>
        </div>
      </Fold>
    </Layout>
  );
};

/** What "Delete our family's Belay" types to confirm (web/routes.tsx checks it as sameName does). */
export const DELETE_WORDS = "delete our family";

/** A connected phone, on the page that deletes the family: hand it over first. */
export interface PhoneToHandOver {
  id: string;
  name: string;
  /** Handed over already (family/offbelay): its locks are lifted once it gets it. */
  handedOver: boolean;
}

/**
 * Settings → Delete our family's Belay (docs/design/hosted-belay.md, "Disabling and deleting a
 * family"): what goes, what doesn't (a phone keeps its last rules), the phones to hand over first,
 * and the typed confirmation. `serverFamily`: this family gets the server's own notices (its
 * operator's, tenancy.ts).
 */
export const DeleteFamilyPage: FC<{ view: View; phones: PhoneToHandOver[]; serverFamily: boolean; backupDays: number; error?: string }> = ({
  view,
  phones,
  serverFamily,
  backupDays,
  error,
}) => (
  <Layout view={view} title="Delete our family's Belay">
    <h1>Delete our family's Belay</h1>
    {error && <Notice kind="error">{error}</Notice>}
    <p>This deletes everything this server keeps about your family, for every parent, at once. It can't be undone.</p>
    <h2>What goes</h2>
    <ul>
      <li>Every phone's records: its apps and rules, what your kid asked for, screen time, where it was, calls, network and mobile data use, and the versions of Belay you added.</li>
      <li>Every parent's account, yours too. Everyone is signed out.</li>
      <li>Caregivers and their access.</li>
      <li>AI apps' connections and personal access tokens: they stop working.</li>
      <li>Stages, settings and the activity log.</li>
    </ul>
    <h2>What doesn't</h2>
    <ul>
      <li>
        <strong>Each phone keeps the last rules it got, locks included,</strong> until it's reset or handed over. Belay stays on it, but can't reach
        this server any more, so no one can change those rules from here. Hand each phone over first, and wait until it has the hand-over.
      </li>
      <li>
        The server's daily backups keep a copy of everything until they age out, in {backupDays} days. Whoever runs the server may keep copies
        elsewhere too: their privacy policy says for how long.
      </li>
    </ul>
    {phones.length > 0 && (
      <Notice kind="warn">
        <p>{phones.length === 1 ? "A phone is still connected:" : `${phones.length} phones are still connected:`}</p>
        <ul>
          {phones.map((p) => (
            <li>
              <a href={`/devices/${p.id}#handover`}>{p.name}</a>
              {p.handedOver ? ": handed over" : ": not handed over yet"}
            </li>
          ))}
        </ul>
      </Notice>
    )}
    {serverFamily && (
      <Notice kind="warn">
        This family gets the server's own notices: its backups, its disk and its health. Deleting it stops them until whoever runs the server sets it up
        again, with a new setup link.
      </Notice>
    )}
    <form class="stack card danger-zone" method="post" action="/settings/delete-family">
      <Csrf view={view} />
      <label for="confirm">
        To delete it, type: <strong>{DELETE_WORDS}</strong>
      </label>
      <input id="confirm" type="text" name="confirm" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck={false} inputmode="text" maxlength={60} />
      <div>
        <button type="submit" class="danger">
          Delete our family's Belay
        </button>
      </div>
    </form>
    <p>
      <a class="go" href="/settings">
        Back to Settings
      </a>
    </p>
  </Layout>
);

/** For a secret shown once: an invite link or a personal access token. */
export const ShownOncePage: FC<{ view: View; title: string; intro: string; secret: string; after?: string; command?: string }> = ({
  view,
  title,
  intro,
  secret,
  after,
  command,
}) => (
  <Layout view={view} title={title}>
    <h1>{title}</h1>
    <Notice kind="warn">This is shown only once. Copy it now.</Notice>
    <p>{intro}</p>
    <pre id="secret">{secret}</pre>
    <p>
      <button type="button" class="quiet" data-copy="secret" hidden>
        Copy
      </button>
    </p>
    {command && (
      <>
        <p>For Claude Code:</p>
        <pre>{command}</pre>
      </>
    )}
    {after && <p class="muted">{after}</p>}
    <p>
      <a class="go" href="/settings">
        Back to Settings
      </a>
    </p>
  </Layout>
);
