import type { Companion, pendingCompanionCodes } from "../../companion/store.js";
import { CompanionSummary } from "./companions.js";
import type { Child, FC } from "hono/jsx";
import type { PendingCode } from "../../device/enroll.js";
import type { AgentFile } from "../../family/agent.js";
import type { RecoveryState } from "../../family/recovery.js";
import type { Command } from "../../family/commands.js";
import { RESTRICTION_WORDS } from "../../family/android.js";
import { type App, type Change, type Review, PERMISSION_NAMES, SOURCE_NAMES, isSystemApp, playStoreUrl, versionText } from "../../family/apps.js";
import { type DeviceView, type Problem, patchAgeDays } from "../../family/devices.js";
import { type AskAgain, type Decision, LIMITS, type Rules } from "../../family/policy.js";
import type { AppRequestView as RequestView } from "../../family/requests.js";
import { formatAgo, formatDate, formatDuration } from "../../time.js";
import { Icon, type IconName } from "../icons.js";
import { Csrf, Empty, Fold, Layout, Notice, OnThisPage, PermissionChips, PostButton, Problems, StatusBadge, Time, type View } from "../ui.js";
import {
  HardeningCard,
  MaintenanceCard,
  NewAppsCard,
  PauseCard,
  ProtectionCard,
  RequestAnswer,
  RestrictionsCard,
  RulesStatus,
  SupportCard,
  WebCard,
  decidedByWords,
  protectionLabel,
} from "./rules.js";
import { OtherUsersCard, RecoveryCard, UpdateCard } from "./belay.js";
import { ChangeLine } from "./timeline.js";
import { PhoneTabs } from "./screentime.js";

export interface DeviceSummary {
  device: DeviceView;
  userApps: number;
  unreviewed: number;
  /** The kid's requests waiting for a parent. */
  requests: number;
  protectedOn: boolean;
}

/** One app's rule on the phone, for the app list. */
export interface AppRule {
  state: "allowed" | "blocked" | "waiting" | "runs";
  revision: string;
  decision: Decision | null;
  /** False for the apps Belay never blocks (the phone app, texting, Belay...). */
  canBlock: boolean;
  /** Why the phone never blocks it, when it doesn't. */
  neverWhy: string | null;
}

export interface PhoneRules {
  rules: Rules;
  /** User apps on the phone without a decision: what turning protection on allows. */
  undecidedApps: number;
  ruleOf: (app: App) => AppRule;
  /** The kid's requests a parent hasn't settled (waiting, or "let's talk"). */
  openRequests: RequestView[];
  /** Of those, the ones for apps the server doesn't know on the phone yet. */
  requestsForUnknownApps: RequestView[];
  /** Decisions about apps the phone has never reported: blocked (or allowed) before install. */
  beforeInstall: (Decision & { state: "allowed" | "blocked" })[];
  /** When new apps run without asking now, but asked before: what switching back leaves to choose. */
  askAgain: AskAgain | null;
  /** Phase 6: the versions of Belay on the server, newest first, to offer the phone. */
  agentFiles: AgentFile[];
  /** The most they may take on the server's disk together (BELAY_FAMILY_VERSIONS_MB), in bytes. */
  versionsRoom: number;
  /** Phase 6: the phone's recovery key, and its last use. */
  recovery: RecoveryState;
  /** Phase 10: the commands sent to the phone, newest first. */
  commands: Command[];
}

/** Apps decided before the phone ever had them: each one clearable, and the AI apps' all at once. */
const BeforeInstall: FC<{ view: View; device: DeviceView; decisions: PhoneRules["beforeInstall"] }> = ({ view, device, decisions }) => {
  const byAi = decisions.filter((d) => d.decidedBy === "ai").length;
  const action = `/devices/${device.id}/before-install/clear`;
  return (
    <>
      <h3 id="before-install">Blocked before install</h3>
      <div class="card">
        <p class="muted small">
          Apps that aren't on the phone, decided ahead of time: if one is installed, the phone {decisions.some((d) => d.state === "allowed") ? "blocks it, or lets it run" : "blocks it"}.
          Each one is part of the rules the phone gets, so Belay keeps at most {LIMITS.maxPreDecisions}, and AI apps may add at most {LIMITS.maxPreBlocksByAi}.
          Clearing one removes its decision.
        </p>
        {byAi > 0 && (
          <p>
            <PostButton view={view} action={action} fields={{ ai: "1" }} kind="quiet" confirm={`Clear the ${byAi} app${byAi === 1 ? "" : "s"} AI apps blocked before install?`}>
              Clear the ones AI apps added ({byAi})
            </PostButton>
          </p>
        )}
        {decisions.map((d) => (
          <div class="row spread">
            <span>
              <span class="pkg">{d.package}</span>
              <br />
              <span class="small muted">
                {d.state} {decidedByWords(d)}, <Time ms={d.decidedAt} tz={view.tz} />
              </span>
              {d.note && <blockquote>{d.note}</blockquote>}
            </span>
            <PostButton view={view} action={action} fields={{ package: d.package }} kind="quiet">
              Clear
            </PostButton>
          </div>
        ))}
      </div>
    </>
  );
};

const RuleChip: FC<{ rule: AppRule }> = ({ rule }) =>
  rule.state === "allowed" ? (
    <span class="chip allowed">Allowed</span>
  ) : rule.state === "blocked" ? (
    <span class="chip blocked">Blocked</span>
  ) : rule.state === "waiting" ? (
    <span class="chip waiting">Waiting for you</span>
  ) : null;

/**
 * Allow or block, for the page's "decide" form (forms can't nest in the review form). Each button
 * names its app to a screen reader: the list has dozens of them.
 */
const DecideButtons: FC<{ app: App; rule: AppRule }> = ({ app, rule }) => (
  <div class="row decide">
    {rule.state === "blocked" ? (
      <button type="submit" form={`decide-${app.package}`} name="allow" value={app.package} class="quiet">
        Unblock<span class="sr-only"> {app.label}</span>
      </button>
    ) : (
      <>
        {rule.state !== "allowed" && !isSystemApp(app) && (
          <button type="submit" form={`decide-${app.package}`} name="allow" value={app.package} class="quiet">
            Allow<span class="sr-only"> {app.label}</span>
          </button>
        )}
        {rule.canBlock && (
          <button type="submit" form={`decide-${app.package}`} name="block" value={app.package} class="quiet">
            Block<span class="sr-only"> {app.label}</span>
          </button>
        )}
      </>
    )}
  </div>
);

const Facts: FC<{ device: DeviceView; view: View }> = ({ device, view }) => {
  const f = device.facts;
  if (!f) return <p class="muted">No facts from the phone yet.</p>;
  const age = patchAgeDays(f, view.now);
  const storage =
    f.storage_free_bytes != null && f.storage_total_bytes != null
      ? `${(f.storage_free_bytes / 1e9).toFixed(1)} GB free of ${(f.storage_total_bytes / 1e9).toFixed(0)} GB`
      : "unknown";
  const h = f.health;
  return (
    <dl class="facts">
      <dt>Phone</dt>
      <dd>
        {f.manufacturer} {f.model}
      </dd>
      <dt>Android</dt>
      <dd>
        {f.android_release} (SDK {f.sdk_full}), security patch {f.security_patch}
        {age !== null && ` (${age} days old)`}
      </dd>
      <dt>Battery</dt>
      <dd>{f.battery_percent != null ? `${f.battery_percent}%${f.charging ? ", charging" : ""}` : "unknown"}</dd>
      <dt>Storage</dt>
      <dd>{storage}</dd>
      <dt>Last restart</dt>
      <dd>
        <Time ms={f.last_boot_at} tz={view.tz} />
      </dd>
      <dt>Belay on the phone</dt>
      <dd>
        version {f.agent_version_name}
        {h.test_only && " (debug build)"}; device owner: {h.device_owner ? "yes" : "no"}; can't be uninstalled:{" "}
        {h.uninstall_blocked == null ? "unknown" : h.uninstall_blocked ? "yes" : "no"}; battery exemption: {h.battery_exempt ? "yes" : "no"}; usage
        access: {h.usage_access ? "yes" : "no"}
      </dd>
      {h.other_users != null && (
        <>
          <dt>Other users and profiles</dt>
          <dd>{h.other_users === 0 ? "none" : h.other_users}</dd>
        </>
      )}
      {h.foreign_restrictions && h.foreign_restrictions.length > 0 && (
        <>
          <dt>Restrictions Belay didn't set</dt>
          <dd>
            {h.foreign_restrictions.map((key) => (RESTRICTION_WORDS[key] ? `${RESTRICTION_WORDS[key]} (${key})` : key)).join(", ")}
            <br />
            <span class="small muted">Something else on the phone set these, such as Android's own Parental Controls or another admin app.</span>
          </dd>
        </>
      )}
      <dt>Last heard from</dt>
      <dd>{device.lastSeenAt ? formatAgo(device.lastSeenAt, view.now) : "never"}</dd>
      <dt>Last app list</dt>
      <dd>{device.lastInventoryAt ? formatAgo(device.lastInventoryAt, view.now) : "not yet"}</dd>
      <dt>Enrolled</dt>
      <dd>
        <Time ms={device.enrolledAt} tz={view.tz} />
      </dd>
    </dl>
  );
};

/** "Sam's phone", "Sam's phone and Robin's phone", "a, b and c". */
const andList = (items: string[]): string => (items.length <= 2 ? items.join(" and ") : `${items.slice(0, -1).join(", ")} and ${items.at(-1) ?? ""}`);

/**
 * What needs a parent, before the phones: the kid's requests and AI apps' proposals (the counts
 * the menu's badges show), and apps to review on each phone. Each row is a link to where it's
 * done; with nothing waiting, there's no list.
 */
const WaitingForYou: FC<{ view: View; devices: DeviceSummary[]; companions: Companion[] }> = ({ view, devices, companions }) => {
  const rows: { href: string; icon: IconName; what: string; from: string }[] = [];
  const requests = view.waiting?.requests ?? 0;
  const proposals = view.waiting?.proposals ?? 0;
  if (requests > 0) {
    const phones = devices.filter((d) => d.requests > 0).map((d) => d.device.name);
    phones.push(...companions.filter(p => p.pending > 0).map(p => p.name + " (Belay Kids)"));
    rows.push({ href: "/requests", icon: "inbox", what: requests === 1 ? "1 request" : `${requests} requests`, from: phones.length ? `from ${andList(phones)}` : "from the kid" });
  }
  if (proposals > 0) {
    rows.push({ href: "/proposals", icon: "proposal", what: proposals === 1 ? "1 proposal" : `${proposals} proposals`, from: proposals === 1 ? "from an AI app" : "from AI apps" });
  }
  for (const { device, unreviewed } of devices) {
    if (unreviewed > 0) rows.push({ href: `/devices/${device.id}#apps`, icon: "app", what: `${unreviewed} ${unreviewed === 1 ? "app" : "apps"} to review`, from: `on ${device.name}` });
  }
  if (rows.length === 0) return null;
  return (
    <section class="waiting">
      <h2 class="bl-eyebrow">Waiting for you</h2>
      <ul class="list-card" role="list">
        {rows.map((r) => (
          <li>
            <a href={r.href}>
              <span class="list-icon">
                <Icon name={r.icon} />
              </span>
              <span class="list-words">
                <strong>{r.what}</strong> <span class="small muted">{r.from}</span>
              </span>
              <Icon name="chevron" class="list-go" />
            </a>
          </li>
        ))}
      </ul>
    </section>
  );
};

const ProtectionBadge: FC<{ device: DeviceView; on: boolean }> = ({ device, on }) => {
  const label = protectionLabel(device, on);
  return <span class={label === "Protected" ? "chip protected" : "chip"}>{label}</span>;
};

/** A phone's card: its name (the link to its page, though the whole card can be tapped), its state, and anything wrong. */
const PhoneCard: FC<{ view: View; phone: DeviceSummary }> = ({ view, phone: { device, userApps, protectedOn } }) => (
  <div class="card phone-card">
    <div class="phone-head">
      <span class="list-icon">
        <Icon name="phone" />
      </span>
      <div>
        <h2>
          <a href={`/devices/${device.id}`}>{device.name}</a>
        </h2>
        {device.facts && (
          <p class="muted small">
            {device.facts.model}, Android {device.facts.android_release}
          </p>
        )}
      </div>
    </div>
    <p class="phone-state">
      <StatusBadge status={device.status} /> <span class="small muted">Last heard from {device.lastSeenAt ? formatAgo(device.lastSeenAt, view.now) : "never"}</span>
    </p>
    <p class="small">
      Managed · {userApps} apps <ProtectionBadge device={device} on={protectedOn} />
    </p>
    <Problems problems={device.problems.filter((p) => p.code !== "disconnected")} />
  </div>
);

/** No phone, no code waiting, and Getting started hidden: a bare wall, and the way to the first phone. */
const NoPhones: FC = () => (
  <Empty title="No phones yet.">
    <p>Choose Belay Kids for Family Link or set up a fully managed phone.</p>
    <a class="button" href="/add">
      Add a phone
    </a>
  </Empty>
);

/**
 * The Phones page: help no parent has seen first, then what's waiting for a parent, then the
 * phones, then Getting started while this parent has it (web/pages/start.tsx: for a new family,
 * all there is), then the server's health.
 */
export const DevicesPage: FC<{ view: View; devices: DeviceSummary[]; pending: PendingCode[]; companions: Companion[]; pairing: ReturnType<typeof pendingCompanionCodes>; server?: Child; help?: Child; start?: Child }> = ({
  view,
  devices,
  pending,
  companions,
  pairing,
  server,
  help,
  start,
}) => (
  <Layout view={view} title="Phones">
    <h1>Phones</h1>
    {help}
    {companions.map((phone) => <CompanionSummary view={view} phone={phone} />)}
    {pairing.map((code) => (
      <div class="card">
        <h2>{code.name}</h2>
        <p>Waiting for Belay Kids · <a href="/">Refresh</a> · <a href="/companions/new">Manage pairing</a></p>
      </div>
    ))}
    <WaitingForYou view={view} devices={devices} companions={companions} />
    {devices.length === 0 && pending.length === 0 && !start && companions.length === 0 && pairing.length === 0 && <NoPhones />}
    {(devices.length > 0 || pending.length > 0) && (
      <div class="cards phones">
        {devices.map((phone) => (
          <PhoneCard view={view} phone={phone} />
        ))}
        {pending.map((code) => (
          <div class="card phone-card">
            <div class="phone-head">
              <span class="list-icon">
                <Icon name="phone" />
              </span>
              <h2>{code.deviceName}</h2>
            </div>
            <p class="phone-state">
              <StatusBadge status="waiting" />
            </p>
            <p class="small muted">The enrollment code expires in {formatDuration(code.expiresAt - view.now)}.</p>
          </div>
        ))}
        {devices.length > 0 && (
          <a class="card add-tile" href="/add">
            <Icon name="add" />
            Add a phone
          </a>
        )}
      </div>
    )}
    {start}
    {server}
  </Layout>
);

const unreviewedText = (app: App): string | null => {
  if (!app.unreviewed) return null;
  if (app.unreviewed.kind === "new") return "New: not reviewed yet";
  if (app.unreviewed.kind === "reinstalled") return "Installed again since it was reviewed";
  return `Now has ${app.unreviewed.gained.map((p) => PERMISSION_NAMES[p] ?? p).join(", ")} since it was reviewed`;
};

const AppItem: FC<{ app: App; deviceId: string; view: View; rule: AppRule; request?: RequestView }> = ({ app, deviceId, view, rule, request }) => (
  <div class="app">
    <div>
      {app.unreviewed && (
        <label class="pick">
          <input type="checkbox" name="package" value={app.package} aria-label={`Select ${app.label}`} />
        </label>
      )}
    </div>
    <div class="app-main">
      <div class="row">
        <a class="name" href={`/devices/${deviceId}/apps/${encodeURIComponent(app.package)}`}>
          {app.label}
        </a>
        <RuleChip rule={rule} />
        {app.unreviewed && <span class="chip new">new</span>}
        {app.system && <span class="chip">system</span>}
        {app.playSystemService && <span class="chip">system service</span>}
        {!app.enabled && <span class="chip">turned off</span>}
      </div>
      <div class="pkg">{app.package}</div>
      <div class="small">
        {versionText(app.versionName, app.versionCode)} · from {SOURCE_NAMES[app.source] ?? app.source}
        {app.firstInstallTime !== null && (
          <>
            {" "}
            · installed <Time ms={app.firstInstallTime} tz={view.tz}>{formatDate(app.firstInstallTime, view.tz)}</Time>
          </>
        )}
      </div>
      {unreviewedText(app) && <div class="small">{unreviewedText(app)}</div>}
      <div>
        <PermissionChips permissions={app.permissions} highlight={app.unreviewed?.kind === "permissions" ? app.unreviewed.gained : []} />
        {!app.detailsKnown && <span class="small muted">Details arrive with the phone's next app list.</span>}
      </div>
      {request ? <RequestAnswer view={view} request={request} /> : <DecideButtons app={app} rule={rule} />}
    </div>
  </div>
);

/** A request for an app the server doesn't know on the phone yet (its app list hasn't caught up). */
const RequestItem: FC<{ request: RequestView; view: View }> = ({ request, view }) => (
  <div class="app">
    <div></div>
    <div class="app-main">
      <div class="row">
        <span class="name">{request.label}</span>
        <span class="chip waiting">Waiting for you</span>
      </div>
      <div class="pkg">{request.package}</div>
      <div class="small muted">Not in the phone's app list yet.</div>
      <RequestAnswer view={view} request={request} />
    </div>
  </div>
);

export const DevicePage: FC<{
  view: View;
  device: DeviceView;
  apps: App[];
  phone: PhoneRules;
  filter: { q: string; system: boolean; permission: string };
  /** Phase 7: a help request no parent has seen, above everything. */
  help?: Child;
  /** Phase 11: what the server keeps about the phone, and handing it over (web/pages/offbelay.tsx). */
  offBelay?: Child;
  /** Phase 3: the network logging switch (web/pages/network.tsx). */
  network?: Child;
  message?: string;
  error?: string;
}> = ({ view, device, apps, phone, filter, help, offBelay, network, message, error }) => {
  const unreviewed = apps.filter((a) => a.unreviewed).length;
  const requestFor = new Map(phone.openRequests.map((r) => [r.package, r]));
  const tampering = device.problems.filter((p) => p.code === "tampering");
  const problem = (code: Problem["code"]) => device.problems.some((p) => p.code === code);
  return (
    <Layout view={view} title={device.name}>
      <div class="row spread">
        <h1>{device.name}</h1>
        <StatusBadge status={device.status} />
      </div>
      <PhoneTabs view={view} device={device} current="apps" />
      {help}
      {message && <Notice>{message}</Notice>}
      {error && <Notice kind="error">{error}</Notice>}
      {tampering.length > 0 && (
        <Notice kind="error" standing>
          <p>
            <strong>Someone may be getting around Belay on this phone.</strong> Android's own Parental Controls, in Settings, can add a hidden
            profile and lift Belay's suspensions, and Belay can't stop the phone's Settings opening. Have a look at the phone's Settings together.
          </p>
          <p class="small">Belay on the phone says:</p>
          <ul class="problems">
            {tampering.map((p) => (
              <li>{p.fromPhone}</li>
            ))}
          </ul>
        </Notice>
      )}
      <OtherUsersCard view={view} device={device} commands={phone.commands} />
      <Problems problems={device.problems.filter((p) => p.code !== "tampering" && p.code !== "other_users")} />
      <OnThisPage
        links={[
          ["#rules", "Rules"],
          ["#pause", "Pause"],
          ["#apps", "Apps"],
          ["#web", "Web"],
          ["#locks", "Settings the kid can't change"],
          ["#maintenance", "Maintenance mode"],
          ["#hardening", "Hardening"],
          ["#update", "Updating Belay"],
          ["#facts", "This phone"],
          ...(offBelay ? [["#off-belay", "Off belay"] as const] : []),
          ["#manage", "Manage"],
        ]}
      />

      <h2 id="rules">Rules</h2>
      <RulesStatus view={view} device={device} />
      <ProtectionCard view={view} device={device} rules={phone.rules} undecidedApps={phone.undecidedApps} askAgain={phone.askAgain} />
      <h3 id="pause">Pause</h3>
      <PauseCard view={view} device={device} rules={phone.rules} />
      <h3 id="new-apps">New apps</h3>
      <NewAppsCard view={view} device={device} rules={phone.rules} />

      <h2 id="apps">Apps</h2>
      <p class="muted small">
        Waiting apps first. A blocked app is hidden and suspended, but stays installed, so it stays in this list. Belay never blocks the phone app,
        texting, Settings or itself, so 911 and 988 always work.
      </p>
      <form class="filters pills" method="get" action={`/devices/${device.id}`}>
        <label class="sr-only" for="q">
          Search apps
        </label>
        <input id="q" type="search" name="q" value={filter.q} placeholder="Search apps" />
        <select name="permission" aria-label="Only apps with this permission">
          <option value="">Any permission</option>
          {Object.entries(PERMISSION_NAMES).map(([value, label]) => (
            <option value={value} selected={filter.permission === value}>
              {label}
            </option>
          ))}
        </select>
        <label class="check">
          <input type="checkbox" name="system" value="1" checked={filter.system} /> System apps
        </label>
        <button type="submit" class="quiet">
          Show
        </button>
      </form>
      {/* The app list sits in the review form, so its allow, block and answer buttons submit these forms instead. */}
      {apps.filter((app) => !requestFor.has(app.package)).map((app) => (
        <form id={`decide-${app.package}`} method="post" action={`/devices/${device.id}/decide`}>
          <Csrf view={view} />
          <input type="hidden" name="decision_revision" value={phone.ruleOf(app).revision} />
        </form>
      ))}
      {phone.openRequests.map((r) => (
        <form id={`answer-${r.id}`} method="post" action={`/devices/${device.id}/requests/${r.id}/answer`}>
          <Csrf view={view} />
        </form>
      ))}
      <form method="post" action={`/devices/${device.id}/review`}>
        <Csrf view={view} />
        <div class="card applist">
          {phone.requestsForUnknownApps.map((r) => (
            <RequestItem request={r} view={view} />
          ))}
          {apps.length === 0 && <p class="muted">No apps match.</p>}
          {apps.map((app) => (
            <AppItem app={app} deviceId={device.id} view={view} rule={phone.ruleOf(app)} request={requestFor.get(app.package)} />
          ))}
        </div>
        {unreviewed > 0 && (
          <div class="card">
            <label class="check">
              <input type="checkbox" data-select-all="package" /> Select all {unreviewed} new
            </label>
            <label for="note">Note (optional): what you decided and why</label>
            <textarea id="note" name="note" maxlength={2000}></textarea>
            <p>
              <button type="submit">Mark selected reviewed</button>
            </p>
            <p class="muted small">Marking an app reviewed only records that you looked at it. It doesn't allow or block anything.</p>
          </div>
        )}
      </form>
      {phone.beforeInstall.length > 0 && <BeforeInstall view={view} device={device} decisions={phone.beforeInstall} />}

      {/* The rest is set once and looked at now and then: each section folds under its heading (Fold),
          and stays open while one of the phone's problems is about it, or it's the next step (Delete,
          for a disconnected phone). */}
      <Fold heading={<h2 id="web">Web</h2>} open={problem("network_log_paused")}>
        <WebCard view={view} device={device} rules={phone.rules} />
        {network && (
          <Fold heading={<h3 id="network-logging">Network logging</h3>} open={problem("network_log_paused")}>
            {network}
          </Fold>
        )}
      </Fold>

      <Fold heading={<h2 id="locks">Settings the kid can't change</h2>}>
        <RestrictionsCard view={view} device={device} rules={phone.rules} />
        <h3 id="support">Message on blocked-app screens</h3>
        <SupportCard view={view} device={device} rules={phone.rules} />
      </Fold>

      <Fold heading={<h2 id="maintenance">Maintenance mode</h2>}>
        <MaintenanceCard view={view} device={device} rules={phone.rules} />
      </Fold>

      <Fold heading={<h2 id="hardening">Hardening</h2>} open={problem("recovery_used")}>
        <HardeningCard view={view} device={device} rules={phone.rules} />
        <RecoveryCard view={view} device={device} rules={phone.rules} recovery={phone.recovery} />
      </Fold>

      <Fold heading={<h2 id="update">Updating Belay</h2>} open={problem("update_failed") || problem("update_silent")}>
        <UpdateCard view={view} device={device} files={phone.agentFiles} room={phone.versionsRoom} />
      </Fold>

      <Fold heading={<h2 id="facts">This phone</h2>}>
        <div class="card">
          <Facts device={device} view={view} />
        </div>
      </Fold>

      {offBelay}

      <Fold heading={<h2 id="manage">Manage</h2>} open={device.revokedAt !== null}>
        <div class="card">
          <form class="row" method="post" action={`/devices/${device.id}/rename`}>
            <Csrf view={view} />
            <label for="name">Name</label>
            <input id="name" type="text" name="name" value={device.name} maxlength={60} required />
            <button type="submit" class="quiet">
              Rename
            </button>
          </form>
        </div>
        <div class="card">
          <p>
            <strong>Reconnect</strong>: after a factory reset, or if the phone says it's disconnected. Makes a new enrollment code for this phone and
            keeps its history.
          </p>
          <PostButton view={view} action={`/devices/${device.id}/reconnect`} kind="quiet">
            Make a reconnect code
          </PostButton>
        </div>
        <div class="card danger-zone">
          {device.revokedAt === null ? (
            <>
              <p>
                <strong>Disconnect</strong>: the phone's access stops at once. Belay stays on the phone until it's reset. Its history stays here.
              </p>
              <PostButton view={view} action={`/devices/${device.id}/disconnect`} kind="danger" confirm={`Disconnect ${device.name}?`}>
                Disconnect this phone
              </PostButton>
            </>
          ) : (
            <>
              <p>
                <strong>Delete</strong> everything recorded about this phone: its apps, changes and reviews.
              </p>
              <PostButton view={view} action={`/devices/${device.id}/delete`} kind="danger" confirm={`Delete ${device.name} and its history? This can't be undone.`}>
                Delete this phone
              </PostButton>
            </>
          )}
        </div>
      </Fold>
    </Layout>
  );
};

const ReviewLine: FC<{ review: Review; view: View }> = ({ review, view }) => (
  <li>
    <Time ms={review.reviewedAt} tz={view.tz} /> by {review.parentName ?? "a former parent account"}
    {review.via === "web" ? " on the web" : ` via ${review.via}`}
    {review.note && <blockquote>{review.note}</blockquote>}
  </li>
);

const STATE_WORDS: Record<AppRule["state"], string> = {
  allowed: "Allowed",
  blocked: "Blocked: hidden and suspended on the phone, and still installed",
  waiting: "Waiting for your approval: suspended on the phone",
  runs: "Runs: there's no decision, and new apps run without asking",
};

function ruleWords(app: App, state: AppRule["state"]): string {
  if (state === "runs" && app.playSystemService) return "Runs without approval as a verified system service from Google Play";
  if (state === "runs" && app.system) return "Runs: it's a system app";
  return STATE_WORDS[state];
}

/** An app's rule beside its icon: allowed, blocked, waiting for a parent, or no decision. */
const RULE_ICONS: Record<AppRule["state"], IconName> = { allowed: "allowed", blocked: "blocked", waiting: "time", runs: "app" };

const ANSWER_WORDS: Record<RequestView["status"], string> = {
  pending: "Waiting for you",
  approved: "Approved",
  declined: "Declined",
  talk: "Let's talk",
  superseded: "Asked again",
  withdrawn: "Withdrawn by the kid",
};

/** The app's rule, its history, and the kid's requests for it. */
const AppRuleCard: FC<{ view: View; device: DeviceView; app: App; rule: AppRule; history: Decision[]; requests: RequestView[] }> = ({
  view,
  device,
  app,
  rule,
  history,
  requests,
}) => {
  const open = requests.find((r) => r.appRevision !== null);
  return (
    <>
      <h2>Rule</h2>
      <div class="card">
        <div class="ask-head">
          <span class="list-icon">
            <Icon name={RULE_ICONS[rule.state]} />
          </span>
          <div>
            <strong>{ruleWords(app, rule.state)}</strong>
            {rule.decision && (
              <p class="small muted">
                {decidedByWords(rule.decision)}, <Time ms={rule.decision.decidedAt} tz={view.tz} />
              </p>
            )}
          </div>
        </div>
        {rule.decision?.note && <blockquote>{rule.decision.note}</blockquote>}
        {rule.neverWhy !== null && <p class="muted small">{rule.neverWhy}</p>}
        {open && (
          <>
            <form id={`answer-${open.id}`} method="post" action={`/devices/${device.id}/requests/${open.id}/answer`}>
              <Csrf view={view} />
              <input type="hidden" name="back" value="app" />
            </form>
            <RequestAnswer view={view} request={open} />
          </>
        )}
        {!open && (
          <form class="stack" method="post" action={`/devices/${device.id}/decide`}>
            <Csrf view={view} />
            <input type="hidden" name="decision_revision" value={rule.revision} />
            <input type="hidden" name="back" value="app" />
            <label for="decide-note">Note (optional): why</label>
            <textarea id="decide-note" name="note" maxlength={LIMITS.decisionNote}></textarea>
            <div class="row">
              {rule.state !== "allowed" && (rule.state === "blocked" || !app.playSystemService) && (
                <button type="submit" name="allow" value={app.package}>
                  {rule.state === "blocked" ? "Unblock" : "Allow"}
                </button>
              )}
              {rule.state !== "blocked" && rule.canBlock && (
                <button type="submit" name="block" value={app.package} class="quiet">
                  Block
                </button>
              )}
            </div>
          </form>
        )}
        {history.length > 1 && (
          <>
            <h3>Earlier</h3>
            <ul>
              {history.slice(1).map((d) => (
                <li>
                  <Time ms={d.decidedAt} tz={view.tz} />: {d.state === "undecided" ? "decision cleared" : d.state} {decidedByWords(d)}
                  {d.note && <blockquote>{d.note}</blockquote>}
                </li>
              ))}
            </ul>
          </>
        )}
        {requests.filter((r) => r !== open).length > 0 && (
          <>
            <h3>The kid's requests for it</h3>
            <ul>
              {requests
                .filter((r) => r !== open)
                .map((r) => (
                  <li>
                    <Time ms={Math.min(r.askedAt, r.receivedAt)} tz={view.tz} />: {ANSWER_WORDS[r.status]}
                    {r.answeredBy && ` by ${r.answeredBy}`}
                    {r.reason && (
                      <>
                        <span class="small muted"> In their words:</span>
                        <blockquote class="kid">{r.reason}</blockquote>
                      </>
                    )}
                    {r.note && (
                      <>
                        <span class="small muted"> Your answer:</span>
                        <blockquote>{r.note}</blockquote>
                      </>
                    )}
                  </li>
                ))}
            </ul>
          </>
        )}
      </div>
    </>
  );
};

export const AppPage: FC<{
  view: View;
  device: DeviceView;
  app: App;
  reviews: Review[];
  changes: Change[];
  rule: AppRule;
  history: Decision[];
  requests: RequestView[];
  message?: string;
}> = ({ view, device, app, reviews, changes, rule, history, requests, message }) => (
  <Layout view={view} title={app.label}>
    <p class="small">
      <a href={`/devices/${device.id}`}>← {device.name}</a>
    </p>
    <h1>{app.label}</h1>
    <p class="pkg">{app.package}</p>
    {message && <Notice>{message}</Notice>}
    {!app.present && <Notice kind="warn">This app isn't on the phone any more.</Notice>}
    {app.unreviewed && <Notice>{unreviewedText(app)}</Notice>}
    <AppRuleCard view={view} device={device} app={app} rule={rule} history={history} requests={requests} />
    <h2>Details</h2>
    <div class="card">
      <dl class="facts pairs">
        <dt>Version</dt>
        <dd>{versionText(app.versionName, app.versionCode)}</dd>
        <dt>Came from</dt>
        <dd>{SOURCE_NAMES[app.source] ?? app.source}</dd>
        <dt>Permissions</dt>
        <dd>{app.permissions.length ? <PermissionChips permissions={app.permissions} /> : "none of the sensitive ones"}</dd>
        {app.firstInstallTime !== null && (
          <>
            <dt>Installed</dt>
            <dd>
              <Time ms={app.firstInstallTime} tz={view.tz} />
            </dd>
          </>
        )}
        {app.lastUpdateTime !== null && app.lastUpdateTime !== app.firstInstallTime && (
          <>
            <dt>Updated</dt>
            <dd>
              <Time ms={app.lastUpdateTime} tz={view.tz} />
            </dd>
          </>
        )}
        <dt>Store page</dt>
        <dd>
          <a href={playStoreUrl(app.package)} rel="noreferrer noopener" target="_blank">
            Google Play
          </a>{" "}
          <span class="muted small">(if it's listed there)</span>
        </dd>
      </dl>
      <p class="muted small">The app's name and version come from its developer.</p>
    </div>

    <h2>Reviews</h2>
    <div class="card">
      {reviews.length ? (
        <ul class="reviews">
          {reviews.map((r) => (
            <ReviewLine review={r} view={view} />
          ))}
        </ul>
      ) : (
        <p class="muted">Not reviewed yet.</p>
      )}
      {app.present && (
        <form class="stack" method="post" action={`/devices/${device.id}/review`}>
          <Csrf view={view} />
          <input type="hidden" name="package" value={app.package} />
          <input type="hidden" name="back" value="app" />
          <label for="note">Note (optional): what you decided and why</label>
          <textarea id="note" name="note" maxlength={2000}></textarea>
          <div>
            <button type="submit">Mark reviewed</button>
          </div>
        </form>
      )}
    </div>

    <h2>Changes</h2>
    <div class="card">
      {changes.length ? (
        changes.map((c) => <ChangeLine change={c} view={view} showDevice={false} withDate />)
      ) : (
        <p class="muted">None recorded since Belay started watching.</p>
      )}
    </div>
  </Layout>
);
