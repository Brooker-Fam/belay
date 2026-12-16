/** The parent pages: server-rendered, no SPA, working without JavaScript. */
import { type Context, Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import { createMiddleware } from "hono/factory";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import type { HtmlEscapedString } from "hono/utils/html";
import QRCode from "qrcode";
import { listCompanions, pendingCompanionCodes, pendingCompanionCount } from "../companion/store.js";
import { companionWebRoutes } from "./companions.js";
import { audit } from "../audit.js";
import { listAudit } from "../audit.js";
import { GOOGLE_FORM_ACTION, googleAccountOf } from "../auth/google.js";
import {
  SESSION_TTL_MS,
  type Session,
  checkPassword,
  clearSetupToken,
  createInvite,
  createSession,
  endAllSessions,
  endSession,
  endSessionById,
  getParent,
  hasPassword,
  hashPassword,
  inviteValid,
  listParents,
  listSessions,
  loadSession,
  passwordProblem,
  removeParent,
  setPassword,
  setupTokenValid,
  useInvite,
  usernameProblem,
  usernameTaken,
} from "../auth/parents.js";
import { browserKind } from "../auth/browsers.js";
import { signedIn, wayInChanged } from "../auth/signins.js";
import { familiesNow, logFull, signUp, signupFormWait, signupLinkValid, signupPath, signupState, signupWait, signupWaitWords } from "../auth/signup.js";
import { newId } from "../crypto.js";
import { type DB, familyDb } from "../db.js";
import type { Deps } from "../deps.js";
import { cancelCode, createEnrollmentCode, pendingCodes } from "../device/enroll.js";
import { LIMITS as DEVICE_LIMITS, packageName } from "../device/schemas.js";
import { type App, getApp, isSystemApp, listApps, listChanges, markReviewed, reviewHistory, appCounts } from "../family/apps.js";
import { AgentFileError, AgentQuotaError, addAgentFile, getAgentFile, listAgentFiles, offerAgent, removeFamilyAgentFiles, withdrawOffer } from "../family/agent.js";
import { handoverOf } from "../family/offbelay/store.js";
import { makePhoneRecoveryKey, recoveryState, usableKey } from "../family/recovery.js";
import { issueCommand, listCommands } from "../family/commands.js";
import { type DeviceView, deleteDevice, getDevice, listDevices, nameTaken, renameDevice, revokeDevice } from "../family/devices.js";
import {
  type ChromeSettings,
  DNS_FILTERS,
  LIMITS,
  LOCK_RESTRICTIONS,
  MORE_TIME_CHOICES,
  RuleRefused,
  StaleRequest,
  SAFE_RESTRICTIONS,
  answerRequest,
  appDecisionRevisions,
  askAgainSummary,
  clearPreDecisions,
  currentDecisions,
  decideApp,
  decisionHistory,
  getRules,
  neverBlockedOn,
  pausePhone,
  playAccountsOf,
  preDecisions,
  protect,
  resumePhone,
  setHardening,
  setMaintenance,
  setNewApps,
  setRestrictions,
  setSupportMessage,
  setWeb,
  unprotect,
  validHostname,
  type PolicyContext,
} from "../family/policy.js";
import { approveFields, approveProposal, listProposals, outdatedBecause, parentWords, pendingProposalCount, rejectProposal } from "../family/proposals.js";
import { LINK_TTL_MS, getCaregiver } from "../family/caregivers/store.js";
import { CaregiverLinkPage } from "./pages/caregivers.js";
import { callSettings, contactWithNumber, hasNumber } from "../family/calls/store.js";
import { listAppRequests, pendingRequestCount, recentAppRequests, recentRequests, unseenHelp } from "../family/requests.js";
import { phoneHelp } from "../family/kidside.js";
import { changeFamilySettings } from "../family/kidside-changes.js";
import { gettingStarted } from "../family/start.js";
import { phoneRules as screenRules } from "../family/screentime/rules.js";
import { clientAddress, type Bindings } from "../http.js";
import { notTheChat } from "../oauth/clients.js";
import { createPersonalToken, getGrant, listGrants, revokeAllGrants, revokeGrant } from "../oauth/store.js";
import { BACKUPS_KEPT } from "../ops/backups.js";
import { serverHealth } from "../ops/health.js";
import { getDigest } from "../ops/notify.js";
import { opsWebRoutes } from "../ops/web.js";
import { browserName, listSubscriptions, removeSubscription, saveSubscription, sendNotice, subscriptionProblem, vapidKeys } from "../push.js";
import { testNoticeLimited } from "../ratelimit.js";
import {
  ACTIVITY_DAYS,
  AI_SCOPES,
  type AiScope,
  aiScopeRevision,
  CALL_DAYS,
  LOCATION_DAYS,
  type LocationRetention,
  MAP_SITES,
  MOBILE_DATA_DAYS,
  type MapSite,
  NETWORK_DAYS,
  USAGE_MONTHS,
  getSettings,
  isDemoDatabase,
  updateSettings,
} from "../settings.js";
import { FAMILY_OFF, createFamily, deleteFamily, familyOf, getFamily, needsSetup, operatorFamily, serverParentCount, serverTimezone } from "../tenancy.js";
import { sameName } from "../text.js";
import { isValidTimeZone } from "../time.js";
import type { Assets } from "./assets.js";
import { callsWebRoutes } from "./calls.js";
import { textsWebRoutes } from "./texts.js";
import { caregiverWebRoutes } from "./caregivers.js";
import { chatBack, chatSettingsCard, chatWebRoutes } from "./chat.js";
import { exportWebRoutes } from "./export.js";
import { googleAccountRoutes, googleWebRoutes } from "./google.js";
import { locationWebRoutes, whereFor } from "./location.js";
import { networkCardData, networkWebRoutes } from "./network.js";
import { mobileDataWebRoutes } from "./mobiledata.js";
import { offBelayData, offBelayWebRoutes } from "./offbelay.js";
import { NetworkCard } from "./pages/network.js";
import { OffBelaySection } from "./pages/offbelay.js";
import { screenTimeWebRoutes } from "./screentime.js";
import { ActivityPage } from "./pages/activity.js";
import { AddPage, CodePage } from "./pages/add.js";
import { InvitePage, LoginPage, MessagePage, SetupPage, SignUpPage } from "./pages/auth.js";
import { RecoveryKeyPage, VersionPage } from "./pages/belay.js";
import { type AppRule, AppPage, DevicePage, DevicesPage, type PhoneRules } from "./pages/devices.js";
import { ProposalsPage, RequestsPage } from "./pages/requests.js";
import { AskAgainPage, MAINTENANCE_HOURS, PAUSE_MINUTES } from "./pages/rules.js";
import { DigestCard, ServerCard } from "./pages/server.js";
import { HelpBanner } from "./pages/help.js";
import { HostedPrivacy, HostedTerms } from "./pages/hosted-legal.js";
import { DELETE_WORDS, DeleteFamilyPage, SettingsPage, ShownOncePage } from "./pages/settings.js";
import { GettingStartedCard, StartHiddenCard } from "./pages/start.js";
import { TimelinePage } from "./pages/timeline.js";
import { startWebRoutes } from "./start.js";
import { Layout, type View } from "./ui.js";
import { FormReader, UploadError, type UploadProblem } from "./upload.js";

/** `db`: the signed-in parent's family's handle (fam, below); null before sign-in. */
export type WebEnv = { Bindings: Bindings; Variables: { session: Session | null; db: DB | null } };
type WebContext = Context<WebEnv>;
type Form = Record<string, string | File | (string | File)[]>;

/**
 * The signed-in parent's family's handle (tenancy.ts): every page below sign-in reads and changes
 * only that family, and nothing of another family is reachable from it.
 */
export function fam(c: Context<WebEnv>): DB {
  const db = c.var.db;
  if (!db) throw new Error("A page needs a signed-in parent's family");
  return db;
}

const COOKIE = "belay";
const NAME_MAX = 60;

/**
 * "Add a version of Belay", on a phone's page: the one form with a file, an APK. Its route reads
 * its own body as it arrives (web/upload.ts), within a limit of its own, and checks its CSRF token
 * itself, before the file: the 64 KB limit and the token check every other form gets would read
 * the whole body into memory first.
 */
const isAddVersion = (c: Context) => c.req.method === "POST" && /^\/devices\/[^/]+\/update\/add$/.test(c.req.path);
/** The APK, and 64 KB for the form's other fields and its multipart framing. */
const ADD_VERSION_LIMIT = DEVICE_LIMITS.maxAgentBytes + 64 * 1024;
const ADD_VERSION_WORDS: Record<UploadProblem, string> = {
  not_multipart: "That form didn't send a file. Choose Belay's APK file, then add it.",
  too_large: `That file is larger than ${DEVICE_LIMITS.maxAgentBytes / 1024 / 1024} MB, the most the server keeps, so nothing was kept.`,
  ended: "The upload stopped before all of the file arrived, so nothing was kept. Choose the file and add it again.",
  malformed: "That form didn't arrive the way this page sends it, so nothing was kept. Reload the page and try again.",
};
const VERSION_CODE_WORDS = "The version code is a whole number, 1 or more, like 7: the setup kit and build-release.sh print it when they build Belay.";
/** After "Add a version of Belay", on the version's page. */
const VERSION_SAVED: Record<string, string> = {
  added: "Added.",
  already: "That file was on the server already, so it's kept once.",
};

const SAVED: Record<string, string> = {
  companion_reply: "Reply saved for the next sync.",
  settings: "Family settings saved. AI permissions are unchanged.",
  ai_scopes: "AI permissions saved.",
  password: "Password changed. You were signed out on your other browsers.",
  signed_out: "Signed out. That browser has to sign in again, with your password.",
  revoked: "Disconnected. Its tokens stopped working.",
  removed: "Removed.",
  renamed: "Renamed.",
  disconnected: "Disconnected. The phone's access stopped.",
  push_on: "Notifications are on for this browser.",
  push_off: "Notifications are off for this browser.",
  push_removed: "Removed. That browser gets no more notices.",
  protected: "Protection requested. Check the phone’s status below for confirmation.",
  unprotected: "Requested to turn off protection. Check the phone’s status below for confirmation.",
  new_apps_ask: "New apps now wait for your approval. The apps already on the phone are allowed.",
  new_apps_ask_again: "New apps wait for your approval again. The apps you chose are allowed; the others wait for you below.",
  new_apps_allow: "New apps now run without asking.",
  allowed: "Allowed.",
  blocked: "Blocked. The phone hides it within seconds if it's online.",
  cleared: "Cleared: those apps have no decision now.",
  update_offered: "Offered. The phone gets it with its next rules, within seconds if it's online.",
  update_not_newer: "Offered, but the phone runs that version or a newer one already, so it won't install it.",
  update_withdrawn: "The update isn't offered any more.",
  command_sent: "Sent. The phone removes them when it gets this, within seconds if it's online.",
  command_waiting: "That's already waiting for the phone.",
  paused: "Paused. The phone gets it within seconds if it's online.",
  resumed: "Resumed.",
  rules: "Saved. The phone gets it within seconds if it's online.",
  maintenance_on: "Maintenance mode is on: USB debugging works until it ends.",
  maintenance_off: "Maintenance mode is off.",
  answer_approved: "Approved, and the app is allowed. They'll see your answer on the phone.",
  answer_declined: "Declined. They'll see your answer on the phone.",
  answer_talk: "They'll see on the phone that you want to talk about it.",
  answer_more_time: "Given. The phone gets the extra time within seconds if it's online, and they'll see your answer there.",
  answer_other_approved: "Answered. They'll see your answer on the phone.",
  answer_other_declined: "Declined. They'll see your answer on the phone.",
  answer_other_talk: "They'll see on the phone that you want to talk about it.",
  answer_contact: "Approved, and they're a contact now. The phone gets it within seconds if it's online, and they'll see your answer there.",
  answer_contact_existing: "Approved. That number was a contact already, so no one else was added. They'll see your answer on the phone.",
  proposal_approved: "Approved. The change is on its way to the phone.",
  proposal_rejected: "Rejected. Nothing changed.",
  chat_deleted: "Your chat history is deleted.",
  digest: "Daily summary saved.",
  seen: "Marked seen. The kid's phone shows that you saw it.",
  parent_numbers: "Saved. Each phone that uses the family's numbers gets them within seconds if it's online.",
  collection_stopped: "Stopped and deleted. The phone gets the change within seconds if it's online.",
  handed_over: "Handed over. The phone shows the kid what happens next within seconds if it's online.",
  handover_cancelled: "The hand-over is taken back. The phone stops showing it within seconds if it's online.",
  network_on: "Network logging is on. The phone starts noting which websites and services its apps look up when it gets this, within seconds if it's online.",
  network_off: "Network logging is off. The phone stops noting them when it gets this, within seconds if it's online.",
  private_website:
    "Saved: Belay never notes that website, or any name under it, and the server deleted what it kept of it. The phone gets it within seconds if it's online.",
  private_website_removed: "Taken off the private websites: while network logging is on, the phone notes it again.",
  password_set: "Password saved. You can sign in with it, or with Google.",
  google_connected: "Connected. You can sign in with that Google account now.",
  google_already: "That Google account was connected already.",
  google_disconnected: "Disconnected. You sign in with your password now.",
};

/** Google account ids for reset protection: long numbers, one per line ("people/" before one is fine). */
function accountIds(text: string): { ok: true; ids: string[] } | { ok: false; error: string } {
  const ids = [
    ...new Set(
      text
        .split(/[\s,]+/)
        .map((s) => s.replace(/^people\//i, ""))
        .filter(Boolean),
    ),
  ];
  if (ids.some((id) => !/^\d{1,64}$/.test(id))) return { ok: false, error: "A Google account id is a long number, like 112233445566778899000. Paste only the number after people/." };
  if (ids.length > LIMITS.maxFrpAccounts) return { ok: false, error: `List at most ${LIMITS.maxFrpAccounts} accounts.` };
  return { ok: true, ids };
}

/** Sites for Chrome's lists, one per line, as Chrome takes them (example.com, *.example.com). */
function urlPatterns(text: string): { ok: true; list: string[] } | { ok: false } {
  const list = [
    ...new Set(
      text
        .split(/\r?\n/)
        .map((s) => s.trim())
        .filter(Boolean),
    ),
  ];
  if (list.length > LIMITS.maxUrlPatterns || list.some((p) => p.length > LIMITS.urlPattern || /\s/.test(p))) return { ok: false };
  return { ok: true, list };
}

/**
 * Security headers for every page. `formAction` widens form-action for the OAuth consent page.
 * Scripts, the service worker (/sw.js) and the web app manifest are all same-origin files.
 */
export function pageHeaders(c: Context, formAction = "'self'"): void {
  c.header(
    "Content-Security-Policy",
    `default-src 'none'; style-src 'self'; script-src 'self'; img-src 'self' data:; connect-src 'self'; manifest-src 'self'; worker-src 'self'; form-action ${formAction}; frame-ancestors 'none'; base-uri 'none'`,
  );
  c.header("X-Content-Type-Options", "nosniff");
  c.header("X-Frame-Options", "DENY");
  c.header("Referrer-Policy", "same-origin");
  c.header("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
  c.header("Cache-Control", "no-store");
}

export async function render(c: Context, element: HtmlEscapedString | Promise<HtmlEscapedString>, status: ContentfulStatusCode = 200): Promise<Response> {
  if (!c.res.headers.has("Content-Security-Policy")) pageHeaders(c);
  return c.html(`<!doctype html>${(await element).toString()}`, status);
}

export function first(form: Form, name: string): string {
  const value = form[name];
  const one = Array.isArray(value) ? value[0] : value;
  return typeof one === "string" ? one.trim() : "";
}

export function all(form: Form, name: string): string[] {
  const value = form[name];
  return (Array.isArray(value) ? value : value === undefined ? [] : [value]).filter((v): v is string => typeof v === "string");
}

/** A same-origin request, judged by the browser's own headers: a cross-site form can't fake them. */
export function sameOrigin(c: Context, publicUrl: string): boolean {
  const origin = c.req.header("origin");
  if (origin !== undefined) return origin === publicUrl;
  const site = c.req.header("sec-fetch-site");
  return site === undefined || site === "same-origin" || site === "none";
}

/** Only paths on this site: never another host after signing in. */
export function safeNext(next: string | undefined): string {
  return next && /^\/(?![/\\])[^\s]*$/.test(next) ? next : "/";
}

export function sessionCookie(deps: Deps) {
  const prefix = deps.config.secureCookies ? ("host" as const) : undefined;
  return {
    get: (c: Context) => getCookie(c, COOKIE, prefix),
    set: (c: Context, value: string) => {
      setCookie(c, COOKIE, value, { httpOnly: true, sameSite: "Lax", secure: deps.config.secureCookies, path: "/", maxAge: SESSION_TTL_MS / 1000, prefix });
    },
    clear: (c: Context) => {
      deleteCookie(c, COOKIE, { path: "/", secure: deps.config.secureCookies, prefix });
    },
  };
}

export function webRoutes(deps: Deps, assets: Assets): Hono<WebEnv> {
  const { config } = deps;
  const app = new Hono<WebEnv>();
  const cookie = sessionCookie(deps);

  const view = (c: WebContext): View => {
    const db = c.var.db;
    const session = c.var.session;
    return {
      parentName: session?.parent.name ?? null,
      csrf: session?.csrf ?? "",
      // Before sign-in there's no family yet: the server's own timezone.
      tz: db ? getSettings(db).timezone : serverTimezone(deps.server),
      now: deps.now(),
      path: c.req.path,
      assets: assets.urls,
      waiting: session && db ? { requests: pendingRequestCount(db) + pendingCompanionCount(db), proposals: pendingProposalCount(db) } : undefined,
      demo: config.demoBanner && isDemoDatabase(deps.server),
      legal: { privacy: config.privacyUrl, terms: config.termsUrl },
      chat: config.chat !== null,
    };
  };
  const message = (c: WebContext, title: string, text: string, status: ContentfulStatusCode = 200, link?: { href: string; label: string }) =>
    render(c, <MessagePage view={view(c)} title={title} message={text} link={link} />, status);
  /** Sign in with Google's buttons, on the pages that have them, when the server has a Google client (web/google.tsx). */
  const google = config.google !== null;
  /** A page with a Google button: its form goes on to Google's sign-in page, which form-action has to allow. */
  const googlePage = (c: WebContext): WebContext => {
    if (google) pageHeaders(c, GOOGLE_FORM_ACTION);
    return c;
  };

  const formLimit = bodyLimit({ maxSize: 64 * 1024, onError: (c) => c.text("That form is too large.", 413) });
  app.use("*", createMiddleware<WebEnv>((c, next) => (isAddVersion(c) ? next() : formLimit(c, next))));
  app.use(
    "*",
    createMiddleware<WebEnv>(async (c, next) => {
      // The cookie's family (tenancy.ts), then the session within that family only. A family the
      // operator turned off has no sessions that work: signing in again says why.
      const family = familyOf.session(deps.server, cookie.get(c));
      const db = family && !family.disabled ? familyDb(deps.server, family.id) : null;
      const session = db ? loadSession(db, cookie.get(c), deps.now()) : null;
      c.set("session", session);
      c.set("db", session ? db : null);
      if (c.req.method === "POST" && !sameOrigin(c, config.publicUrl)) {
        return message(c, "That didn't come from here", `For safety, use Belay's pages at ${config.publicUrl}.`, 403);
      }
      return next();
    }),
  );

  // These policies belong to this operator. Other installations supply their own policy URLs.
  if (config.publicUrl === "https://belaykids.com") {
    const policies = [["/privacy", "Privacy policy", HostedPrivacy], ["/terms", "Terms of use", HostedTerms]] as const;
    for (const [path, title, Policy] of policies) {
      app.get(path, (c) => render(c,
        <Layout view={view(c)} title={title}>
          <p><a href="/">Back to Belay</a></p>
          <Policy />
        </Layout>,
      ));
    }
  }

  // ── Setup, sign-in, invites ──────────────────────────────────────────

  /** An invite's family (tenancy.ts), "off" when the operator turned it off, or null for no such invite. */
  const inviteFamily = (c: WebContext): DB | "off" | null => {
    const family = familyOf.invite(deps.server, c.req.param("token"));
    if (!family) return null;
    return family.disabled ? "off" : familyDb(deps.server, family.id);
  };

  app.get("/setup", (c) => {
    if (!needsSetup(deps.server)) return c.redirect("/login");
    const token = c.req.query("token") ?? "";
    if (!setupTokenValid(deps.server, token, deps.now())) {
      return message(c, "This setup link doesn't work", "It may have expired. Restart the server, or run the setup-link command (docs/server.md), for a new one.", 400);
    }
    return render(googlePage(c), <SetupPage view={view(c)} token={token} google={google} />);
  });

  app.post("/setup", async (c) => {
    const form = await c.req.parseBody({ all: true });
    const token = first(form, "token");
    const values = { name: first(form, "name"), username: first(form, "username"), timezone: first(form, "timezone") };
    const password = typeof form.password === "string" ? form.password : "";
    const problem =
      (!values.name || values.name.length > NAME_MAX ? "Enter your name." : null) ??
      usernameProblem(values.username) ??
      passwordProblem(password, typeof form.repeat === "string" ? form.repeat : "") ??
      (isValidTimeZone(values.timezone) ? null : "Pick a timezone from the list, like America/New_York.");
    if (problem) return render(googlePage(c), <SetupPage view={view(c)} token={token} error={problem} values={values} google={google} passwordForm />, 400);
    const passwordHash = await hashPassword(password);
    const now = deps.now();
    const made = deps.server.transaction(() => {
      if (!setupTokenValid(deps.server, token, now)) return null;
      // The server's first family, its operator's: the one made before anyone signed in (a server
      // from before families, or create-code on the command line), or a new one.
      const first = operatorFamily(deps.server);
      const db = first ? familyDb(deps.server, first.id) : createFamily(deps.server, now, "setup", { operator: true });
      const id = newId();
      db.prepare("INSERT INTO parents (family_id, id, name, username, password_hash, created_at) VALUES (@family, ?, ?, ?, ?, ?)").run(id, values.name, values.username, passwordHash, now);
      clearSetupToken(deps.server);
      return { db, id };
    }).immediate();
    if (!made) return message(c, "This setup link doesn't work", "Belay may already be set up.", 400, { href: "/login", label: "Sign in" });
    const { db, id: parentId } = made;
    updateSettings(db, { timezone: values.timezone });
    const browser = browserKind(c.req.header("user-agent"));
    const session = createSession(db, now, parentId, browser);
    cookie.set(c, session.cookie);
    signedIn(deps, db, { kind: "parent", parent: { id: parentId, name: values.name }, how: "setup", sessionId: session.id }, browser);
    deps.log("The first parent account was created.");
    // The Phones page, where Getting started walks the new family through the rest.
    return c.redirect("/");
  });

  /** Whether the landing page has sign-up (BELAY_SIGNUP open or invite): the sign-in page links it. */
  const hosting = config.signup !== "closed";
  /** The sign-in page's link to sign-up, where there is one. */
  const signupLink = hosting ? signupPath(config) : null;

  app.get("/login", (c) => {
    if (c.var.session) return c.redirect(safeNext(c.req.query("next")));
    if (serverParentCount(deps.server) === 0) return message(c, "Belay isn't set up yet", "Open the setup link from the server's log to create the first parent account.");
    return render(googlePage(c), <LoginPage view={view(c)} next={safeNext(c.req.query("next"))} google={google} signup={signupLink} />);
  });

  app.post("/login", async (c) => {
    const form = await c.req.parseBody({ all: true });
    const username = first(form, "username");
    const password = typeof form.password === "string" ? form.password : "";
    const next = safeNext(first(form, "next"));
    const client = clientAddress(c, config.trustProxy);
    const limited = [deps.limits.loginPerClient.check(client), deps.limits.loginPerUser.check(username.toLowerCase())].find(
      (v): v is { ok: false; retryAfterSeconds: number } => !v.ok,
    );
    if (limited) {
      c.header("Retry-After", String(limited.retryAfterSeconds));
      return render(googlePage(c), <LoginPage view={view(c)} username={username} next={next} google={google} signup={signupLink} error="Too many tries. Wait 15 minutes, then try again." />, 429);
    }
    // The username's family (usernames are the whole server's, tenancy.ts), and the password
    // checked within it. An unknown username takes as long as a wrong password.
    const family = familyOf.parentUsername(deps.server, username);
    const db = family ? familyDb(deps.server, family.id) : null;
    const parent = await checkPassword(db, username, password);
    if (!parent || !db) {
      deps.limits.loginPerClient.hit(client);
      deps.limits.loginPerUser.hit(username.toLowerCase());
      return render(googlePage(c), <LoginPage view={view(c)} username={username} next={next} google={google} signup={signupLink} error="That username and password don't match." />, 401);
    }
    // Only someone who knows the password learns that the operator turned the family off.
    if (family?.disabled) return message(c, "Belay is turned off", FAMILY_OFF, 403);
    // Every parent hears of it at once, with the kind of browser (auth/signins.ts: the second bypass audit's B1).
    const browser = browserKind(c.req.header("user-agent"));
    const session = createSession(db, deps.now(), parent.id, browser);
    cookie.set(c, session.cookie);
    signedIn(deps, db, { kind: "parent", parent, how: "password", sessionId: session.id }, browser);
    return c.redirect(next);
  });

  app.get("/invite/:token", (c) => {
    const db = inviteFamily(c);
    if (db === "off") return message(c, "Belay is turned off", FAMILY_OFF, 403);
    if (!db || !inviteValid(db, c.req.param("token"), deps.now())) return message(c, "This invite doesn't work", "It was used already or expired. Ask for a new one.", 400);
    return render(googlePage(c), <InvitePage view={view(c)} token={c.req.param("token")} google={google} />);
  });

  app.post("/invite/:token", async (c) => {
    const db = inviteFamily(c);
    if (db === "off") return message(c, "Belay is turned off", FAMILY_OFF, 403);
    const token = c.req.param("token");
    if (!db || !inviteValid(db, token, deps.now())) return message(c, "This invite doesn't work", "It was used already or expired. Ask for a new one.", 400);
    const form = await c.req.parseBody({ all: true });
    const values = { name: first(form, "name"), username: first(form, "username") };
    const password = typeof form.password === "string" ? form.password : "";
    const again = (error: string, status: ContentfulStatusCode) =>
      render(googlePage(c), <InvitePage view={view(c)} token={token} error={error} values={values} google={google} passwordForm />, status);
    const problem =
      (!values.name || values.name.length > NAME_MAX ? "Enter your name." : null) ??
      usernameProblem(values.username) ??
      passwordProblem(password, typeof form.repeat === "string" ? form.repeat : "");
    if (problem) return again(problem, 400);
    // A username is the whole server's, and anyone with a family of their own can make an invite:
    // "taken" counts as a wrong sign-in from the address, as on sign-up's form.
    const client = clientAddress(c, config.trustProxy);
    const tries = deps.limits.loginPerClient.check(client);
    if (!tries.ok) {
      c.header("Retry-After", String(tries.retryAfterSeconds));
      return again("Too many tries. Wait 15 minutes, then try again.", 429);
    }
    const taken = () => {
      deps.limits.loginPerClient.hit(client);
      return again("That username is taken.", 400);
    };
    if (usernameTaken(deps.server, values.username)) return taken();
    const passwordHash = await hashPassword(password);
    const now = deps.now();
    const parentId = db.transaction(() => {
      if (usernameTaken(deps.server, values.username)) return "taken";
      if (!useInvite(db, token, now)) return null;
      const id = newId();
      db.prepare("INSERT INTO parents (family_id, id, name, username, password_hash, created_at) VALUES (@family, ?, ?, ?, ?, ?)").run(id, values.name, values.username, passwordHash, now);
      return id;
    }).immediate();
    if (parentId === "taken") return taken();
    if (!parentId) return message(c, "This invite doesn't work", "It was used already or expired. Ask for a new one.", 400);
    const browser = browserKind(c.req.header("user-agent"));
    const session = createSession(db, now, parentId, browser);
    cookie.set(c, session.cookie);
    signedIn(deps, db, { kind: "parent", parent: { id: parentId, name: values.name }, how: "invite", sessionId: session.id }, browser);
    return c.redirect("/");
  });

  /**
   * The landing page, on a server that hosts families (auth/signup.ts): who runs the server, and
   * sign-up as it stands now (open, by invitation, full, or not set up yet), with its forms; again
   * with a problem, or with an operator's sign-up link.
   */
  const signupPage = (c: WebContext, opts: { link?: string; error?: string; values?: Record<string, string>; status?: ContentfulStatusCode } = {}) => {
    const state = signupState(deps.server, config);
    if (state === "full") logFull(deps, config.maxFamilies);
    const offer = { state, operator: config.operator ?? "", privacy: config.privacyUrl, terms: config.termsUrl, link: opts.link ?? null, google: google && config.signup === "open" };
    return render(googlePage(c), <SignUpPage view={view(c)} offer={offer} error={opts.error} values={opts.values} />, opts.status ?? 200);
  };

  if (hosting) {
    // Before either sign-up handler reads the form or looks up a username, invitation or Google flow.
    app.post("/signup/:token?", (c, next) => {
      const wait = signupFormWait(deps.limits, clientAddress(c, config.trustProxy));
      if (wait === null) return next();
      c.header("Retry-After", String(wait));
      const minutes = Math.ceil(wait / 60);
      return message(c, "Too many sign-up attempts", `Try signing up again in ${minutes} minute${minutes === 1 ? "" : "s"}.`, 429);
    });
  }

  // Sign in with Google: the buttons on the pages above, and Google's way back (web/google.tsx).
  // Without a Google client the paths don't exist, as before.
  if (google) app.route("/", googleWebRoutes(deps, { view, message, signup: signupPage }));

  // ── Sign-up (BELAY_SIGNUP open or invite; auth/signup.ts) ──────────────
  // On a server for one family (closed, the default) none of these paths exist, as before. After
  // Google's routes, so /signup/google is theirs, not a sign-up link's.

  if (hosting && config.landing) {
    // The page about Belay has `/` (BELAY_LANDING, web/landing.tsx), so sign-up is a page of its
    // own, where that page's buttons lead; a parent signed in goes to their Phones page.
    app.get("/signup", (c) => (c.var.session ? c.redirect("/") : signupPage(c)));
  } else if (hosting) {
    // The landing page is `/` for someone not signed in; a parent signed in gets their Phones page.
    app.get(
      "/",
      createMiddleware<WebEnv>(async (c, next) => {
        if (c.var.session) {
          await next();
          return;
        }
        return signupPage(c);
      }),
    );
    app.get("/signup", (c) => c.redirect("/"));
  }

  if (hosting) {
    const linkGone = (c: WebContext) =>
      message(c, "This sign-up link doesn't work", "It was used already, or it expired. Ask whoever runs this server for a new one.", 400, { href: "/login", label: "Sign in" });

    /**
     * Signing up with a username and password: a new family, its first parent and a session, then
     * the Phones page, where Getting started takes over. `link`: an operator's sign-up link, used up.
     */
    const signUpWithPassword = async (c: WebContext, link: string | null): Promise<Response> => {
      const form = await c.req.parseBody({ all: true });
      const values = { name: first(form, "name"), username: first(form, "username"), timezone: first(form, "timezone") };
      const password = typeof form.password === "string" ? form.password : "";
      const again = (error: string, status: ContentfulStatusCode) => signupPage(c, { link: link ?? undefined, error, values, status });
      const problem =
        (!values.name || values.name.length > NAME_MAX ? "Enter your name." : null) ??
        usernameProblem(values.username) ??
        passwordProblem(password, typeof form.repeat === "string" ? form.repeat : "") ??
        (isValidTimeZone(values.timezone) ? null : "Pick a timezone from the list, like America/New_York.");
      if (problem) return again(problem, 400);
      const client = clientAddress(c, config.trustProxy);
      // A username is the whole server's, so "taken" says someone here has it, on a page anyone can
      // open: each one counts as a wrong sign-in from the address, so names can't be tried by the
      // thousand.
      const tries = deps.limits.loginPerClient.check(client);
      if (!tries.ok) {
        c.header("Retry-After", String(tries.retryAfterSeconds));
        return again("Too many tries. Wait 15 minutes, then try again.", 429);
      }
      const taken = () => {
        deps.limits.loginPerClient.hit(client);
        return again("That username is taken. Choose another.", 400);
      };
      if (usernameTaken(deps.server, values.username)) return taken();
      // Counted before the password is hashed: a few an hour from one address, and on the whole server.
      const wait = signupWait(deps.limits, client, true);
      if (wait !== null) {
        c.header("Retry-After", String(wait));
        return again(signupWaitWords(wait), 429);
      }
      const passwordHash = await hashPassword(password);
      const now = deps.now();
      const made = signUp(deps.server, now, { name: values.name, username: values.username, passwordHash, timezone: values.timezone, link }, config.maxFamilies);
      // Full: the page says so, and the server's log.
      if (made === "full") return signupPage(c, { status: 503 });
      if (made === "taken") return taken();
      if (made === "link") return linkGone(c);
      const browser = browserKind(c.req.header("user-agent"));
      const session = createSession(made.db, now, made.parentId, browser);
      cookie.set(c, session.cookie);
      signedIn(deps, made.db, { kind: "parent", parent: { id: made.parentId, name: values.name }, how: "setup", sessionId: session.id }, browser);
      deps.log(`A family signed up${link ? ", with a sign-up link" : ""}: ${familiesNow(deps.server)}.`);
      return c.redirect("/");
    };

    app.post("/signup", (c) => {
      const state = signupState(deps.server, config);
      if (state !== "open") return signupPage(c, { status: state === "invite" ? 403 : 503 });
      return signUpWithPassword(c, null);
    });

    app.get("/signup/:token", (c) => {
      const token = c.req.param("token");
      if (!signupLinkValid(deps.server, token, deps.now())) return linkGone(c);
      return signupPage(c, { link: token });
    });

    app.post("/signup/:token", (c) => {
      const token = c.req.param("token");
      const state = signupState(deps.server, config);
      if (state !== "open" && state !== "invite") return signupPage(c, { link: token, status: 503 });
      if (!signupLinkValid(deps.server, token, deps.now())) return linkGone(c);
      return signUpWithPassword(c, token);
    });
  }

  // ── Everything below needs a signed-in parent ─────────────────────────

  app.use(
    "*",
    createMiddleware<WebEnv>(async (c, next) => {
      const session = c.var.session;
      if (!session) {
        if (c.req.method === "GET") return c.redirect(`/login?next=${encodeURIComponent(c.req.path + (new URL(c.req.url).search || ""))}`);
        return message(c, "Signed out", "Sign in again, then try that once more.", 401, { href: "/login", label: "Sign in" });
      }
      if (c.req.method === "POST" && !isAddVersion(c)) {
        const form = await c.req.parseBody({ all: true });
        if (first(form, "_csrf") !== session.csrf) return message(c, "That form expired", "Go back, reload the page, and try again.", 403);
      }
      return next();
    }),
  );

  const me = (c: WebContext): Session => {
    const session = c.var.session;
    if (!session) throw new Error("no session");
    return session;
  };
  const form = (c: WebContext) => c.req.parseBody({ all: true });

  app.post("/logout", (c) => {
    const db = fam(c);
    endSession(db, me(c).idHash);
    cookie.clear(c);
    return c.redirect("/login");
  });

  app.get("/", (c) => {
    const db = fam(c);
    const now = deps.now();
    const settings = getSettings(db);
    const devices = listDevices(db, settings, now).map((device) => ({
      device,
      ...appCounts(db, device.id),
      requests: pendingRequestCount(db, device.id),
      protectedOn: getRules(db, device.id).protectedAt !== null,
    }));
    const pending = pendingCodes(db, now).filter((p) => !p.deviceId);
    const companions = listCompanions(db);
    const pairing = pendingCompanionCodes(db, now);
    const start = gettingStarted(deps, db, me(c).parent.id);
    // The server's backups and health are its operator's, shown to their own family only (tenancy.ts),
    // as their notices and the ops pages are: another family's can't act on them.
    const operator = getFamily(deps.server, db.familyId)?.operator === true;
    return render(
      c,
      <DevicesPage
        companions={companions}
        pairing={pairing}
        view={view(c)}
        devices={devices}
        pending={pending}
        help={<HelpBanner requests={unseenHelp(db)} showDevice={true} />}
        start={start.shown && ((companions.length === 0 && pairing.length === 0) || start.phone || pending.length > 0) ? <GettingStartedCard view={view(c)} start={start} /> : undefined}
        server={operator ? <ServerCard view={view(c)} health={serverHealth(deps)} /> : undefined}
      />,
    );
  });

  const deviceOr404 = (c: WebContext) => {
    const db = fam(c);
    return getDevice(db, c.req.param("id") ?? "", getSettings(db), deps.now());
  };

  /** A phone's rules, as its page shows them. */
  const phoneRules = (db: DB, deviceId: string): PhoneRules => {
    const rules = getRules(db, deviceId);
    const decisions = currentDecisions(db, deviceId);
    const revisions = appDecisionRevisions(db, deviceId);
    const never = neverBlockedOn(db, deviceId);
    const ruleOf = (app: App): AppRule => {
      const decision = decisions.get(app.package) ?? null;
      const neverWhy = never(app.package);
      const canBlock = neverWhy === null;
      const state = decision?.state ?? (isSystemApp(app) || !canBlock || rules.newApps !== "ask" ? "runs" : "waiting");
      return { state, decision, canBlock, neverWhy, revision: revisions.get(app.package) ?? "" };
    };
    const present = new Set(
      db
        .prepare<[string], { package: string }>("SELECT package FROM apps WHERE apps.family_id = @family AND device_id = ? AND present = 1")
        .all(deviceId)
        .map((r) => r.package),
    );
    // The newest open request per app.
    const seen = new Set<string>();
    const openRequests = recentAppRequests(db, deps.now(), { deviceId }).filter((r) => {
      if (!r.appRevision || seen.has(r.package)) return false;
      seen.add(r.package);
      return true;
    });
    return {
      rules,
      undecidedApps: listApps(db, deviceId).filter((a) => !decisions.has(a.package)).length,
      ruleOf,
      openRequests,
      requestsForUnknownApps: openRequests.filter((r) => !present.has(r.package)),
      beforeInstall: preDecisions(db, deviceId),
      askAgain: askAgainSummary(db, deviceId),
      agentFiles: listAgentFiles(db),
      versionsRoom: config.familyVersionsBytes,
      recovery: recoveryState(db, deviceId),
      commands: listCommands(db, deviceId, deps.now(), { kind: "remove_other_users" }),
    };
  };

  const showDevice = (c: WebContext, device: DeviceView, extra: { message?: string; error?: string } = {}, status: ContentfulStatusCode = 200) => {
    const db = fam(c);
    const filter = { q: c.req.query("q") ?? "", system: c.req.query("system") === "1", permission: c.req.query("permission") ?? "" };
    const apps = listApps(db, device.id, { query: filter.q, includeSystem: filter.system, permission: filter.permission || undefined });
    const phone = phoneRules(db, device.id);
    // The kid's requests first, then apps waiting for a decision, then apps to review.
    const requested = new Set(phone.openRequests.map((r) => r.package));
    const rank = (a: App) => (requested.has(a.package) ? 0 : phone.ruleOf(a).state === "waiting" ? 1 : a.unreviewed ? 2 : 3);
    apps.sort((a, b) => rank(a) - rank(b));
    return render(
      c,
      <DevicePage
        view={view(c)}
        device={device}
        apps={apps}
        phone={phone}
        filter={filter}
        help={<HelpBanner requests={unseenHelp(db, device.id)} showDevice={false} />}
        offBelay={<OffBelaySection view={view(c)} data={offBelayData(db, device, deps.now())} />}
        network={<NetworkCard view={view(c)} data={networkCardData(db, device)} />}
        message={extra.message}
        error={extra.error}
      />,
      status,
    );
  };

  app.get("/devices/:id", (c) => {
    const device = deviceOr404(c);
    if (!device) return message(c, "No such phone", "It may have been deleted.", 404, { href: "/", label: "Back to phones" });
    const reviewed = Number(c.req.query("reviewed") ?? "");
    const saved = c.req.query("saved");
    const note = Number.isInteger(reviewed) && reviewed > 0 ? `Marked ${reviewed} app${reviewed === 1 ? "" : "s"} reviewed.` : saved ? SAVED[saved] : undefined;
    return showDevice(c, device, { message: note });
  });

  app.get("/devices/:id/apps/:package", (c) => {
    const db = fam(c);
    const device = deviceOr404(c);
    const app = device && getApp(db, device.id, c.req.param("package"));
    if (!device || !app) return message(c, "No such app", "This phone has never had it.", 404, { href: "/", label: "Back to phones" });
    const changes = listChanges(db, { deviceId: device.id, package: app.package, includeSystem: true, limit: 50 });
    return render(
      c,
      <AppPage
        view={view(c)}
        device={device}
        app={app}
        reviews={reviewHistory(db, device.id, app.package)}
        changes={changes}
        rule={phoneRules(db, device.id).ruleOf(app)}
        history={decisionHistory(db, device.id, app.package)}
        requests={listAppRequests(db, { deviceId: device.id, package: app.package, limit: 20 })}
        message={SAVED[c.req.query("saved") ?? ""]}
      />,
    );
  });

  // ── Rules ──────────────────────────────────────────────────────────

  const policyContext = (c: WebContext): PolicyContext => ({
    db: fam(c),
    now: deps.now(),
    changed: (id) => {
      deps.waiters.changed(id);
    },
  });
  const asParent = (c: WebContext) => ({ kind: "parent", parentId: me(c).parent.id }) as const;
  const backTo = (c: WebContext, device: DeviceView, saved: string, section: string) => c.redirect(`/devices/${device.id}?saved=${saved}#${section}`);
  const noPhone = (c: WebContext) => message(c, "No such phone", "It may have been deleted.", 404, { href: "/", label: "Back to phones" });

  app.post("/devices/:id/protect", (c) => {
    const device = deviceOr404(c);
    if (!device) return noPhone(c);
    protect(policyContext(c), device.id, asParent(c));
    return backTo(c, device, "protected", "rules");
  });

  app.post("/devices/:id/unprotect", (c) => {
    const device = deviceOr404(c);
    if (!device) return noPhone(c);
    unprotect(policyContext(c), device.id, asParent(c));
    return backTo(c, device, "unprotected", "rules");
  });

  app.post("/devices/:id/new-apps", async (c) => {
    const db = fam(c);
    const device = deviceOr404(c);
    if (!device) return noPhone(c);
    const body = await form(c);
    const mode = first(body, "mode");
    if (mode !== "ask" && mode !== "allow") return showDevice(c, device, { error: "Choose Ask or Allow for new apps." }, 400);
    // Back to Ask after Allow: the parent chooses which of the apps without a decision keep working.
    const confirmed = first(body, "confirm") === "1";
    if (mode === "ask" && !confirmed) {
      const again = askAgainSummary(db, device.id);
      if (again && (again.installedMeanwhile.length || again.waitingBefore.length)) return render(c, <AskAgainPage view={view(c)} device={device} again={again} />);
    }
    const done = setNewApps(policyContext(c), device.id, mode, asParent(c), confirmed ? { allow: all(body, "allow") } : {});
    return backTo(c, device, mode === "allow" ? "new_apps_allow" : done.result.firstTime || !done.changed ? "new_apps_ask" : "new_apps_ask_again", "new-apps");
  });

  // ── Updating Belay (Phase 6): a parent's action only ────────────────

  /**
   * "Add a version of Belay", on a phone's page: the APK goes to addAgentFile as it arrives
   * (web/upload.ts), as the CLI's agent-add's does, and the page after it shows its SHA-256 and
   * version, with the button to offer it to this phone. The server never parses the APK: the
   * phone checks it before installing. A refusal reads the rest of the upload first, so the
   * browser, which shows an answer once it has sent the file, shows the words.
   */
  app.post("/devices/:id/update/add", async (c) => {
    const db = fam(c);
    const device = deviceOr404(c);
    if (!device) return noPhone(c);
    const session = me(c);
    const form = FormReader.open(c.req.raw, ADD_VERSION_LIMIT);
    const refuse = async (error: string, status: ContentfulStatusCode) => {
      await form.discard();
      return showDevice(c, device, { error }, status);
    };
    try {
      if (device.revokedAt !== null) return await refuse("This phone is disconnected, so it can't be updated.", 400);
      // The fields before the file: the CSRF token first, then the version code and name.
      const fields = new Map<string, string>();
      let part = await form.next();
      for (let n = 0; part !== null && part.filename === null; n++, part = await form.next()) {
        if (n === 10) throw new UploadError("malformed");
        fields.set(part.name, (await form.text(1024)).trim());
      }
      if (fields.get("_csrf") !== session.csrf) {
        await form.discard();
        return await message(c, "That form expired", "Go back, reload the page, and try again.", 403);
      }
      const code = fields.get("version_code") ?? "";
      if (!/^[0-9]{1,10}$/.test(code) || Number(code) < 1) return await refuse(VERSION_CODE_WORDS, 400);
      if (part?.name !== "apk" || part.filename === "") return await refuse("Choose Belay's APK file, then add it.", 400);
      const now = deps.now();
      const version = { code: Number(code), name: fields.get("version_name") || null };
      const { file, existed } = await addAgentFile(db, config.agentsDir, now, form.file(), version, { parentId: session.parent.id }, DEVICE_LIMITS.maxAgentBytes, config.familyVersionsBytes);
      if (!existed) {
        audit(db, now, asParent(c), "agent.added", { detail: { version_code: file.versionCode, version_name: file.versionName ?? undefined, sha256: file.sha256, size: file.size } });
      }
      await form.discard();
      return c.redirect(`/devices/${device.id}/versions/${file.sha256}?saved=${existed ? "already" : "added"}`);
    } catch (error) {
      if (error instanceof UploadError) return refuse(ADD_VERSION_WORDS[error.problem], error.problem === "too_large" ? 413 : 400);
      // No room beside the versions offered to phones (507), or a file larger than the family's
      // whole room (413): BELAY_FAMILY_VERSIONS_MB.
      if (error instanceof AgentQuotaError) return refuse(error.message, form.partBytes > config.familyVersionsBytes ? 413 : 507);
      // Not a version name, not an APK, larger than the most the server keeps (the file alone),
      // or a file added before with another version code.
      if (error instanceof AgentFileError) return refuse(error.message, form.partBytes > DEVICE_LIMITS.maxAgentBytes ? 413 : 400);
      if ((error as NodeJS.ErrnoException).code === "ENOSPC") return refuse("The server's disk is full, so it couldn't keep that file, and nothing was kept.", 507);
      throw error;
    }
  });

  /** A version of Belay on the server, from a phone's page: what it is, and the button to offer it to that phone. */
  app.get("/devices/:id/versions/:sha256", (c) => {
    const db = fam(c);
    const device = deviceOr404(c);
    if (!device) return noPhone(c);
    const file = getAgentFile(db, c.req.param("sha256"));
    if (!file) return message(c, "No such version", "That version of Belay isn't on this server.", 404, { href: `/devices/${device.id}#update`, label: `Back to ${device.name}` });
    return render(c, <VersionPage view={view(c)} device={device} file={file} message={VERSION_SAVED[c.req.query("saved") ?? ""]} />);
  });

  app.post("/devices/:id/update", async (c) => {
    const db = fam(c);
    const device = deviceOr404(c);
    if (!device) return noPhone(c);
    if (device.revokedAt !== null) return showDevice(c, device, { error: "This phone is disconnected, so it can't be updated." }, 400);
    const sha256 = first(await form(c), "sha256");
    if (!getAgentFile(db, sha256)) return showDevice(c, device, { error: "Choose a version of Belay that's on the server." }, 400);
    const done = offerAgent(policyContext(c), device.id, sha256, asParent(c));
    return backTo(c, device, done.result.notNewerThan === null ? "update_offered" : "update_not_newer", "update");
  });

  app.post("/devices/:id/update/withdraw", (c) => {
    const device = deviceOr404(c);
    if (!device) return noPhone(c);
    withdrawOffer(policyContext(c), device.id, asParent(c));
    return backTo(c, device, "update_withdrawn", "update");
  });

  // ── Phase 10: removing other users and profiles, a parent's action only ─

  app.post("/devices/:id/remove-other-users", (c) => {
    const device = deviceOr404(c);
    if (!device) return noPhone(c);
    if (device.revokedAt !== null) return showDevice(c, device, { error: "This phone is disconnected, so it wouldn't get that." }, 400);
    const done = issueCommand(policyContext(c), device.id, "remove_other_users", asParent(c));
    return backTo(c, device, done.result.already ? "command_waiting" : "command_sent", "users");
  });

  app.post("/devices/:id/before-install/clear", async (c) => {
    const device = deviceOr404(c);
    if (!device) return noPhone(c);
    const body = await form(c);
    const pkg = first(body, "package");
    const byAi = first(body, "ai") === "1";
    if (!byAi && !packageName.safeParse(pkg).success) return showDevice(c, device, { error: "Choose an app to clear." }, 400);
    clearPreDecisions(policyContext(c), device.id, byAi ? { byAi: true } : { package: pkg }, asParent(c));
    return backTo(c, device, "cleared", "before-install");
  });

  app.post("/devices/:id/decide", async (c) => {
    const device = deviceOr404(c);
    if (!device) return noPhone(c);
    const body = await form(c);
    const allow = first(body, "allow");
    const block = first(body, "block");
    const pkg = allow || block;
    if (!pkg || (allow && block) || !packageName.safeParse(pkg).success) return showDevice(c, device, { error: "Choose Allow or Block on one app." }, 400);
    const state = allow ? "allowed" : "blocked";
    const note = first(body, "note");
    if (note.length > LIMITS.decisionNote) return showDevice(c, device, { error: `Keep the note under ${LIMITS.decisionNote} characters.` }, 400);
    try {
      decideApp(policyContext(c), device.id, pkg, state, asParent(c), { note: note || null, decisionRevision: first(body, "decision_revision") });
    } catch (error) {
      if (error instanceof StaleRequest) return showDevice(c, device, { error: error.message }, 409);
      throw error;
    }
    if (first(body, "back") === "app") return c.redirect(`/devices/${device.id}/apps/${encodeURIComponent(pkg)}?saved=${state}`);
    return backTo(c, device, state, "apps");
  });

  app.post("/devices/:id/pause", async (c) => {
    const device = deviceOr404(c);
    if (!device) return noPhone(c);
    const body = await form(c);
    const minutes = first(body, "minutes");
    const note = first(body, "note");
    if (minutes !== "until" && !PAUSE_MINUTES.has(minutes)) return showDevice(c, device, { error: "Choose how long to pause the phone." }, 400);
    if (note.length > LIMITS.pauseNote) return showDevice(c, device, { error: `Keep the note under ${LIMITS.pauseNote} characters.` }, 400);
    pausePhone(policyContext(c), device.id, { minutes: minutes === "until" ? null : Number(minutes), note: note || null }, asParent(c));
    return backTo(c, device, "paused", "pause");
  });

  app.post("/devices/:id/resume", (c) => {
    const device = deviceOr404(c);
    if (!device) return noPhone(c);
    resumePhone(policyContext(c), device.id, asParent(c));
    return backTo(c, device, "resumed", "pause");
  });

  app.post("/devices/:id/restrictions", async (c) => {
    const db = fam(c);
    const device = deviceOr404(c);
    if (!device) return noPhone(c);
    const body = await form(c);
    const locks = new Set(all(body, "lock"));
    const rules = getRules(db, device.id);
    if (locks.has("modify_accounts") && !rules.restrictions.modify_accounts && first(body, "accounts_ready") !== "1") {
      return showDevice(c, device, { error: "Add the parent-owned Google account to the phone first, and tick that it's there: once accounts are locked, none can be added." }, 400);
    }
    if (locks.has("sim") && !rules.restrictions.sim && first(body, "sim_ready") !== "1") {
      return showDevice(c, device, { error: "Activate the phone's line first, and tick that it works: once eSIMs are locked, none can be added or downloaded." }, 400);
    }
    const changes = Object.fromEntries([...SAFE_RESTRICTIONS, ...LOCK_RESTRICTIONS].map((r) => [r, locks.has(r)]));
    setRestrictions(policyContext(c), device.id, changes, asParent(c));
    return backTo(c, device, "rules", "locks");
  });

  app.post("/devices/:id/hardening", async (c) => {
    const db = fam(c);
    const device = deviceOr404(c);
    if (!device) return noPhone(c);
    const body = await form(c);
    const factoryReset = first(body, "factory_reset") === "1";
    const debugging = first(body, "debugging") === "1";
    const accounts = accountIds(first(body, "frp_accounts"));
    if (!accounts.ok) return showDevice(c, device, { error: accounts.error }, 400);
    // Play's allowed accounts, email addresses (one per line, or commas); a form without the field leaves them as they are.
    const play = "play_accounts" in body ? playAccountsOf(first(body, "play_accounts").split(/[\s,;]+/)) : undefined;
    const rules = getRules(db, device.id);
    const tightens =
      (factoryReset && !rules.restrictions.factory_reset) ||
      (debugging && !rules.restrictions.debugging) ||
      (accounts.ids.length > 0 && JSON.stringify(accounts.ids) !== JSON.stringify(rules.frpAccounts));
    if (tightens && !sameName(first(body, "confirm"), device.name)) {
      return showDevice(c, device, { error: `These can lock the phone for good. To turn them on, type the phone's name, ${device.name}, in the box.` }, 400);
    }
    // Phase 6: turning on a lock that can strand the phone makes its recovery key, in the same request, if it has none to use.
    const locking = (factoryReset && !rules.restrictions.factory_reset) || (debugging && !rules.restrictions.debugging);
    const made = db.transaction(() => {
      setHardening(policyContext(c), device.id, { factoryReset, debugging, frpAccounts: accounts.ids, ...(play ? { playAccounts: play } : {}) }, asParent(c));
      return locking && !usableKey(recoveryState(db, device.id)) ? makePhoneRecoveryKey(policyContext(c), device.id, asParent(c)).result : null;
    }).immediate();
    if (made) return render(c, <RecoveryKeyPage view={view(c)} device={device} grouped={made.grouped} replaced={made.replaced} because="hardening" />);
    return backTo(c, device, "rules", "hardening");
  });

  app.post("/devices/:id/recovery-key", (c) => {
    const device = deviceOr404(c);
    if (!device) return noPhone(c);
    if (device.revokedAt !== null) return showDevice(c, device, { error: "This phone is disconnected, so a new key wouldn't reach it." }, 400);
    const made = makePhoneRecoveryKey(policyContext(c), device.id, asParent(c)).result;
    return render(c, <RecoveryKeyPage view={view(c)} device={device} grouped={made.grouped} replaced={made.replaced} because="asked" />);
  });

  app.post("/devices/:id/maintenance", async (c) => {
    const device = deviceOr404(c);
    if (!device) return noPhone(c);
    const body = await form(c);
    if (first(body, "end") === "1") {
      setMaintenance(policyContext(c), device.id, null, asParent(c));
      return backTo(c, device, "maintenance_off", "maintenance");
    }
    const hours = first(body, "hours");
    if (!MAINTENANCE_HOURS.has(hours)) return showDevice(c, device, { error: "Choose 1, 4 or 24 hours." }, 400);
    setMaintenance(policyContext(c), device.id, deps.now() + Number(hours) * 3_600_000, asParent(c));
    return backTo(c, device, "maintenance_on", "maintenance");
  });

  app.post("/devices/:id/web", async (c) => {
    const device = deviceOr404(c);
    if (!device) return noPhone(c);
    const body = await form(c);
    const checked = (name: string) => first(body, name) === "1";
    const filter = first(body, "filter");
    let privateDns: string | null;
    if (filter === "cleanbrowsing" || filter === "adguard") privateDns = DNS_FILTERS[filter].host;
    else if (filter === "off") privateDns = null;
    else if (filter === "custom") {
      privateDns = first(body, "custom_host").toLowerCase().replace(/\.$/, "");
      if (!validHostname(privateDns)) return showDevice(c, device, { error: "Enter the Private DNS host name, like dns.example.org." }, 400);
    } else return showDevice(c, device, { error: "Choose a web filter, or Off." }, 400);
    let chrome: ChromeSettings | null = null;
    if (checked("chrome")) {
      const youtube = first(body, "youtube");
      const allowed = urlPatterns(first(body, "allowlist"));
      const blocked = urlPatterns(first(body, "blocklist"));
      if (youtube !== "off" && youtube !== "moderate" && youtube !== "strict") return showDevice(c, device, { error: "Choose a YouTube setting." }, 400);
      if (!allowed.ok || !blocked.ok) {
        return showDevice(c, device, { error: `List one site per line, without spaces, at most ${LIMITS.maxUrlPatterns} of them.` }, 400);
      }
      chrome = {
        incognito: checked("incognito"),
        safe_search: checked("safe_search"),
        youtube_restrict: youtube,
        safe_sites: checked("safe_sites"),
        allow_downloads: checked("allow_downloads"),
        url_allowlist: checked("allowlist_mode") ? allowed.list : null,
        url_blocklist: blocked.list,
      };
    }
    setWeb(policyContext(c), device.id, { privateDns, chrome, hideBrowsers: checked("hide_browsers") }, asParent(c));
    return backTo(c, device, "rules", "web");
  });

  app.post("/devices/:id/support", async (c) => {
    const device = deviceOr404(c);
    if (!device) return noPhone(c);
    const text = first(await form(c), "message");
    if (text.length > LIMITS.supportMessage) return showDevice(c, device, { error: `Keep it under ${LIMITS.supportMessage} characters.` }, 400);
    setSupportMessage(policyContext(c), device.id, text || null, asParent(c));
    return backTo(c, device, "rules", "support");
  });

  // ── Requests and proposals ─────────────────────────────────────────

  app.post("/devices/:id/requests/:requestId/answer", async (c) => {
    const device = deviceOr404(c);
    if (!device) return noPhone(c);
    const body = await form(c);
    // "More time": the minutes buttons (15, 30, 60) approve with that many.
    const give = first(body, "give");
    const answer = give ? "approved" : first(body, "answer");
    const note = first(body, "note");
    if (answer !== "approved" && answer !== "declined" && answer !== "talk") return message(c, "Choose an answer", "Approve, Decline or Let's talk.", 400);
    if (give && !(MORE_TIME_CHOICES as readonly number[]).includes(Number(give))) return message(c, "Choose how much time", "15, 30 or 60 minutes.", 400);
    if (note.length > LIMITS.answerNote) return message(c, "That note is too long", `Keep it under ${LIMITS.answerNote} characters.`, 400);
    // Phase 5: a contact request's form says the name and what the contact may do (a box left unticked is off).
    const contact = first(body, "contact_form") === "1" ? { name: first(body, "contact_name"), calls: first(body, "contact_calls") === "1", texts: first(body, "contact_texts") === "1" } : undefined;
    let done: ReturnType<typeof answerRequest>;
    try {
      done = answerRequest(policyContext(c), device.id, c.req.param("requestId"), answer, asParent(c), note || null, {
        appRevision: first(body, "app_revision"),
        ...(give ? { minutes: Number(give) } : {}),
        ...(contact ? { contact } : {}),
      });
    } catch (error) {
      if (error instanceof StaleRequest) return requestsPage(c, { error: error.message }, 409);
      if (error instanceof RuleRefused && first(body, "back") === "requests") return requestsPage(c, { error: `Nothing changed. ${error.message}` }, 400);
      throw error;
    }
    if (!done.result) return message(c, "No such request", "It may have been deleted with its phone.", 404, { href: "/requests", label: "Back to requests" });
    const saved =
      done.result.kind === "app"
        ? `answer_${answer}`
        : done.result.kind === "more_time" && answer === "approved"
          ? "answer_more_time"
          : done.result.kind === "contact" && answer === "approved" && done.result.contact
            ? done.result.contact.existing
              ? "answer_contact_existing"
              : "answer_contact"
            : `answer_other_${answer}`;
    const back = first(body, "back");
    if (back === "requests") return c.redirect(`/requests?saved=${saved}`);
    if (back === "app" && done.result.package) return c.redirect(`/devices/${device.id}/apps/${encodeURIComponent(done.result.package)}?saved=${saved}`);
    if (back === "screen-time") return c.redirect(`/devices/${device.id}/screen-time?saved=${saved}`);
    if (back === "calls") return c.redirect(`/devices/${device.id}/calls?saved=${saved}#requests`);
    return backTo(c, device, saved, "apps");
  });

  const requestsPage = (c: WebContext, extra: { error?: string } = {}, status: ContentfulStatusCode = 200) => {
    const db = fam(c);
    const now = deps.now();
    const phones = listDevices(db, getSettings(db), now).length;
    const known = new Set(
      db
        .prepare<[], { key: string }>("SELECT DISTINCT a.device_id || ' ' || a.package AS key FROM apps a JOIN requests r ON r.family_id = a.family_id AND r.device_id = a.device_id AND r.package = a.package WHERE a.family_id = @family")
        .all()
        .map((r) => r.key),
    );
    const limits = new Map<string, Map<string, string>>();
    const limitName = (deviceId: string, limitId: string): string => {
      if (limitId === "*") return "every limit";
      let names = limits.get(deviceId);
      if (!names) {
        names = new Map(screenRules(db, deviceId).rules.limits.map((l) => [l.id, l.name]));
        limits.set(deviceId, names);
      }
      return names.get(limitId) ?? "a limit that's gone";
    };
    return render(
      c,
      <RequestsPage
        companions={listCompanions(db)}
        view={view(c)}
        requests={recentRequests(db, now, { limit: 200 })}
        phones={phones}
        known={known}
        limitName={limitName}
        kidNumber={(deviceId) => phoneHelp(db, deviceId).kidNumber}
        where={whereFor(db)}
        contacts={{
          existing: (deviceId, number) => contactWithNumber(db, deviceId, number)?.name ?? null,
          blocked: (deviceId, number) => hasNumber(db, deviceId, "blocked", number),
          callsOn: (deviceId) => callSettings(db, deviceId)?.enabled === true,
        }}
        message={extra.error ? undefined : SAVED[c.req.query("saved") ?? ""]}
        error={extra.error}
      />,
      status,
    );
  };

  app.get("/requests", (c) => requestsPage(c));

  const proposalsPage = (c: WebContext, extra: { message?: string; error?: string } = {}, status: ContentfulStatusCode = 200) => {
    const db = fam(c);
    const now = deps.now();
    const proposals = listProposals(db, { limit: 200 });
    const stale = new Map(
      proposals.flatMap((p) => {
        const why = p.status === "pending" ? outdatedBecause(db, p, now) : null;
        return why ? [[p.id, why] as const] : [];
      }),
    );
    // Each one in a parent's words, with the apps' names on its phone; a waiting one's every change, and what its Approve form carries.
    const shown = new Map(
      proposals.map((p) => {
        const words = parentWords(db, p, now);
        return [p.id, p.status === "pending" ? { title: words.title, details: words.details, fields: approveFields(db, p, now) } : { title: words.title }] as const;
      }),
    );
    return render(
      c,
      <ProposalsPage view={view(c)} proposals={proposals} stale={stale} shown={shown} message={extra.message ?? SAVED[c.req.query("saved") ?? ""]} error={extra.error} />,
      status,
    );
  };

  app.get("/proposals", (c) => proposalsPage(c));

  /** Where a decided proposal's form returns: the chat's conversation it came from (`back`), or Proposals. */
  const decided = (c: WebContext, body: Awaited<ReturnType<typeof form>>, saved: string) => {
    const back = chatBack(first(body, "back"));
    return c.redirect(back ? `${back}&saved=${saved}#proposal-${c.req.param("id") ?? ""}` : `/proposals?saved=${saved}`);
  };

  app.post("/proposals/:id/approve", async (c) => {
    const body = await form(c);
    const note = first(body, "note");
    if (note.length > LIMITS.answerNote) return proposalsPage(c, { error: `Keep the note under ${LIMITS.answerNote} characters.` }, 400);
    let done: ReturnType<typeof approveProposal>;
    try {
      done = approveProposal(policyContext(c), c.req.param("id"), me(c).parent.id, note || null, { fingerprint: first(body, "fingerprint") });
    } catch (error) {
      if (error instanceof RuleRefused) return proposalsPage(c, { error: `Nothing changed. ${error.message}` }, 400);
      throw error;
    }
    if (!done.ok && done.outdated) return proposalsPage(c, { error: `Nothing changed: that proposal was out of date. ${done.reason}` }, 409);
    if (!done.ok) return proposalsPage(c, { error: done.reason }, 400);
    // A caregiver added: their one-time link, shown once, to this parent only (never to the AI app that proposed it).
    const link = done.applied?.caregiverLink;
    const caregiver = link && getCaregiver(fam(c), link.caregiverId);
    if (link && caregiver) {
      return render(
        c,
        <CaregiverLinkPage view={view(c)} caregiver={caregiver} link={`${deps.config.publicUrl}/care/join/${link.link}`} expiresAt={Math.min(deps.now() + LINK_TTL_MS, caregiver.endsAt)} />,
      );
    }
    return decided(c, body, "proposal_approved");
  });

  app.post("/proposals/:id/reject", async (c) => {
    const db = fam(c);
    const body = await form(c);
    const done = rejectProposal(db, deps.now(), c.req.param("id"), me(c).parent.id);
    if (!done.ok) return proposalsPage(c, { error: done.reason }, 400);
    return decided(c, body, "proposal_rejected");
  });

  app.post("/devices/:id/review", async (c) => {
    const db = fam(c);
    const device = deviceOr404(c);
    if (!device) return message(c, "No such phone", "It may have been deleted.", 404);
    const body = await form(c);
    const packages = all(body, "package").slice(0, 500);
    const note = first(body, "note");
    const now = deps.now();
    const parentId = me(c).parent.id;
    const result = markReviewed(db, now, { deviceId: device.id, packages, note, parentId, via: "web" });
    if (result.marked.length) {
      audit(db, now, { kind: "parent", parentId }, "apps.reviewed", { deviceId: device.id, detail: { apps: result.marked.map((a) => a.label), note: note || undefined } });
    }
    if (first(body, "back") === "app" && packages[0]) return c.redirect(`/devices/${device.id}/apps/${encodeURIComponent(packages[0])}`);
    return c.redirect(`/devices/${device.id}?reviewed=${result.marked.length}`);
  });

  app.post("/devices/:id/rename", async (c) => {
    const db = fam(c);
    const device = deviceOr404(c);
    if (!device) return message(c, "No such phone", "It may have been deleted.", 404);
    const name = first(await form(c), "name");
    if (!name || name.length > NAME_MAX) return message(c, "Pick a name", `Use 1 to ${NAME_MAX} characters.`, 400);
    if (nameTaken(db, name, device.id)) return message(c, "Pick another name", "Another phone already has that name.", 400);
    renameDevice(db, device.id, name);
    audit(db, deps.now(), { kind: "parent", parentId: me(c).parent.id }, "device.renamed", { deviceId: device.id, detail: { from: device.name, to: name } });
    return c.redirect(`/devices/${device.id}?saved=renamed`);
  });

  app.post("/devices/:id/disconnect", (c) => {
    const db = fam(c);
    const device = deviceOr404(c);
    if (!device) return message(c, "No such phone", "It may have been deleted.", 404);
    const now = deps.now();
    if (revokeDevice(db, device.id, now)) {
      audit(db, now, { kind: "parent", parentId: me(c).parent.id }, "device.disconnected", { deviceId: device.id, detail: { name: device.name } });
    }
    return c.redirect(`/devices/${device.id}?saved=disconnected`);
  });

  app.post("/devices/:id/delete", (c) => {
    const db = fam(c);
    const device = deviceOr404(c);
    if (!device) return c.redirect("/");
    if (!deleteDevice(db, device.id)) return message(c, "Disconnect it first", "Only a disconnected phone can be deleted.", 400);
    audit(db, deps.now(), { kind: "parent", parentId: me(c).parent.id }, "device.deleted", { detail: { name: device.name } });
    return c.redirect("/");
  });

  const codePage = async (c: WebContext, deviceName: string, deviceId: string | null) => {
    const db = fam(c);
    const now = deps.now();
    const parentId = me(c).parent.id;
    const made = createEnrollmentCode(db, now, { deviceName, createdBy: parentId, deviceId });
    audit(db, now, { kind: "parent", parentId }, "code.created", { deviceId, detail: { name: deviceName } });
    const link = `belay://enroll?server=${encodeURIComponent(config.publicUrl)}&code=${made.code}`;
    const qrSvg = await QRCode.toString(link, { type: "svg", errorCorrectionLevel: "M", margin: 1 });
    return render(
      c,
      <CodePage view={view(c)} deviceName={deviceName} code={made.code} display={made.display} expiresAt={made.expiresAt} server={config.publicUrl} link={link} qrSvg={qrSvg} reconnect={deviceId !== null} />,
    );
  };

  app.post("/devices/:id/reconnect", (c) => {
    const device = deviceOr404(c);
    if (!device) return message(c, "No such phone", "It may have been deleted.", 404);
    return codePage(c, device.name, device.id);
  });

  app.get("/timeline", (c) => {
    const db = fam(c);
    const settings = getSettings(db);
    const devices = listDevices(db, settings, deps.now()).map((d) => ({ id: d.id, name: d.name }));
    const filter = { device: c.req.query("device") ?? "", system: c.req.query("system") === "1" };
    const limit = 100;
    const changes = listChanges(db, { deviceId: filter.device || undefined, includeSystem: filter.system, before: c.req.query("before"), limit: limit + 1 });
    const next = changes.length > limit ? (changes[limit - 1]?.cursor ?? null) : null;
    return render(c, <TimelinePage view={view(c)} changes={changes.slice(0, limit)} devices={devices} filter={filter} next={next} />);
  });

  app.get("/add", (c) => {
    const db = fam(c);
    return render(c, <AddPage view={view(c)} pending={pendingCodes(db, deps.now())} />);
  });

  app.post("/add", async (c) => {
    const db = fam(c);
    const name = first(await form(c), "name");
    if (!name || name.length > NAME_MAX) {
      return render(c, <AddPage view={view(c)} pending={pendingCodes(db, deps.now())} error={`Name the phone, in 1 to ${NAME_MAX} characters.`} />, 400);
    }
    if (nameTaken(db, name)) {
      return render(c, <AddPage view={view(c)} pending={pendingCodes(db, deps.now())} error="Another phone already has that name. To reconnect it, use Reconnect on its page." />, 400);
    }
    return codePage(c, name, null);
  });

  app.post("/add/cancel", async (c) => {
    const db = fam(c);
    if (cancelCode(db, first(await form(c), "code"))) audit(db, deps.now(), { kind: "parent", parentId: me(c).parent.id }, "code.cancelled");
    return c.redirect("/add");
  });

  const settingsPage = (c: WebContext, extra: { message?: string; error?: string } = {}, status: ContentfulStatusCode = 200) => {
    const db = fam(c);
    const start = gettingStarted(deps, db, me(c).parent.id);
    const parent = me(c).parent;
    return render(
      googlePage(c),
      <SettingsPage
        view={view(c)}
        settings={getSettings(db)}
        parents={listParents(db)}
        meId={parent.id}
        account={{ username: parent.username, hasPassword: hasPassword(db, parent.id), googleOn: google, google: googleAccountOf(db, parent.id) }}
        grants={listGrants(db)}
        mcpUrl={`${config.publicUrl}/mcp`}
        push={{ publicKey: vapidKeys(deps.server).publicKey, browsers: listSubscriptions(db, me(c).parent.id) }}
        signedIn={{ browsers: listSessions(db, me(c).parent.id, deps.now()), current: me(c).id }}
        digest={<DigestCard view={view(c)} digest={getDigest(db)} meId={me(c).parent.id} browsers={listSubscriptions(db, me(c).parent.id).length} />}
        chat={chatSettingsCard(deps, db, view(c), parent.id)}
        start={start.hiddenAt !== null && start.essential.done < start.essential.of ? <StartHiddenCard view={view(c)} /> : undefined}
        message={extra.message ?? SAVED[c.req.query("saved") ?? ""]}
        error={extra.error}
      />,
      status,
    );
  };

  app.get("/settings", (c) => settingsPage(c));

  app.post("/settings", async (c) => {
    const body = await form(c);
    const timezone = first(body, "timezone");
    const silentHours = Number(first(body, "silent_hours"));
    if (!isValidTimeZone(timezone)) return settingsPage(c, { error: "Pick a timezone from the list, like America/New_York." }, 400);
    if (!Number.isInteger(silentHours) || silentHours < 1 || silentHours > 168) return settingsPage(c, { error: "Use 1 to 168 hours for the silent threshold." }, 400);
    // Phase 3: how long screen time is kept (left out: as it is).
    const monthsText = first(body, "usage_months");
    const usageMonths = monthsText === "" ? undefined : Number(monthsText);
    if (usageMonths !== undefined && (!Number.isInteger(usageMonths) || usageMonths < USAGE_MONTHS.min || usageMonths > USAGE_MONTHS.max)) {
      return settingsPage(c, { error: `Keep screen time ${USAGE_MONTHS.min} to ${USAGE_MONTHS.max} months.` }, 400);
    }
    // Phase 4: how long where the phone was is kept, and where "Open in a map" goes (left out: as they are).
    const locationDays: Partial<LocationRetention> = {};
    for (const [key, range] of Object.entries(LOCATION_DAYS) as [keyof LocationRetention, (typeof LOCATION_DAYS)[keyof LocationRetention]][]) {
      const text = first(body, `days_${key}`);
      if (text === "") continue;
      const n = Number(text);
      if (!Number.isInteger(n) || n < range.min || n > range.max) return settingsPage(c, { error: `Keep each kind of location ${range.min} to ${range.max} days.` }, 400);
      locationDays[key] = n;
    }
    const site = first(body, "map_site");
    if (site !== "" && !(site in MAP_SITES)) return settingsPage(c, { error: "Choose OpenStreetMap or Google Maps for map links." }, 400);
    // Phase 5: how long call records are kept (left out: as it is).
    const callDaysText = first(body, "call_days");
    const callDays = callDaysText === "" ? undefined : Number(callDaysText);
    if (callDays !== undefined && (!Number.isInteger(callDays) || callDays < CALL_DAYS.min || callDays > CALL_DAYS.max)) {
      return settingsPage(c, { error: `Keep call records ${CALL_DAYS.min} to ${CALL_DAYS.max} days.` }, 400);
    }
    // Phase 3: how long network activity is kept (left out: as it is).
    const networkDaysText = first(body, "network_days");
    const networkDays = networkDaysText === "" ? undefined : Number(networkDaysText);
    if (networkDays !== undefined && (!Number.isInteger(networkDays) || networkDays < NETWORK_DAYS.min || networkDays > NETWORK_DAYS.max)) {
      return settingsPage(c, { error: `Keep network activity ${NETWORK_DAYS.min} to ${NETWORK_DAYS.max} days.` }, 400);
    }
    // Phase 13: how long mobile data use is kept (left out: as it is).
    const mobileDataDaysText = first(body, "mobile_data_days");
    const mobileDataDays = mobileDataDaysText === "" ? undefined : Number(mobileDataDaysText);
    if (mobileDataDays !== undefined && (!Number.isInteger(mobileDataDays) || mobileDataDays < MOBILE_DATA_DAYS.min || mobileDataDays > MOBILE_DATA_DAYS.max)) {
      return settingsPage(c, { error: `Keep mobile data use ${MOBILE_DATA_DAYS.min} to ${MOBILE_DATA_DAYS.max} days.` }, 400);
    }
    // How long the activity log is kept (left out: as it is).
    const activityText = first(body, "activity_days");
    const activityDays = activityText === "" ? undefined : Number(activityText);
    if (activityDays !== undefined && (!Number.isInteger(activityDays) || activityDays < ACTIVITY_DAYS.min || activityDays > ACTIVITY_DAYS.max)) {
      return settingsPage(c, { error: `Keep the activity log ${ACTIVITY_DAYS.min} to ${ACTIVITY_DAYS.max} days.` }, 400);
    }
    if ("ai_scope" in body) return settingsPage(c, { error: "This form has changed. Review family settings and AI permissions separately." }, 409);
    changeFamilySettings(
      policyContext(c),
      {
        timezone,
        silentHours,
        locationDays,
        ...(usageMonths !== undefined ? { usageMonths } : {}),
        ...(site !== "" ? { mapSite: site as MapSite } : {}),
        ...(callDays !== undefined ? { callDays } : {}),
        ...(networkDays !== undefined ? { networkDays } : {}),
        ...(mobileDataDays !== undefined ? { mobileDataDays } : {}),
        ...(activityDays !== undefined ? { activityDays } : {}),
      },
      asParent(c),
    );
    return c.redirect("/settings?saved=settings");
  });

  app.post("/settings/ai-scopes", async (c) => {
    const body = await form(c);
    const chosen = new Set(all(body, "ai_scope"));
    if ([...chosen].some((key) => !Object.hasOwn(AI_SCOPES, key))) return settingsPage(c, { error: "Choose a listed AI permission." }, 400);
    const aiScopes = Object.fromEntries(Object.keys(AI_SCOPES).map((key) => [key, chosen.has(key)])) as Record<AiScope, boolean>;
    const db = fam(c);
    const saved = db.transaction(() => {
      if (first(body, "ai_revision") !== aiScopeRevision(getSettings(db))) return false;
      changeFamilySettings(policyContext(c), { aiScopes }, asParent(c));
      return true;
    }).immediate();
    if (!saved) return settingsPage(c, { error: "AI permissions changed since you opened this page. Nothing was saved. Review the current choices and try again." }, 409);
    return c.redirect("/settings?saved=ai_scopes#ai-reads");
  });

  /** Phase 7: the family's numbers for the emergency card, on every phone that doesn't have its own. */
  app.post("/settings/parent-numbers", async (c) => {
    const body = await form(c);
    const names = all(body, "name");
    const numbers = all(body, "number");
    const list = names.map((name, i) => ({ name: name.trim(), number: (numbers[i] ?? "").trim() })).filter((p) => p.name || p.number);
    if (list.some((p) => !p.name || !p.number)) return settingsPage(c, { error: "Give each number a name, and each name a number." }, 400);
    try {
      changeFamilySettings(policyContext(c), { parentNumbers: list }, asParent(c));
    } catch (error) {
      if (error instanceof RuleRefused) return settingsPage(c, { error: error.message }, 400);
      throw error;
    }
    return c.redirect("/settings?saved=parent_numbers#numbers");
  });

  app.post("/settings/password", async (c) => {
    const db = fam(c);
    const body = await form(c);
    const session = me(c);
    const current = typeof body.current === "string" ? body.current : "";
    const password = typeof body.password === "string" ? body.password : "";
    const repeat = typeof body.repeat === "string" ? body.repeat : "";
    // A parent made with Google has no password to give (auth/google.ts): they choose their first.
    const changing = hasPassword(db, session.parent.id);
    if (changing) {
      const client = clientAddress(c, config.trustProxy);
      if (!deps.limits.loginPerClient.check(client).ok) return settingsPage(c, { error: "Too many tries. Wait 15 minutes, then try again." }, 429);
      if (!(await checkPassword(db, session.parent.username, current))) {
        deps.limits.loginPerClient.hit(client);
        return settingsPage(c, { error: "Your current password isn't right." }, 400);
      }
    }
    const problem = passwordProblem(password, repeat);
    if (problem) return settingsPage(c, { error: problem }, 400);
    await setPassword(db, session.parent.id, password);
    // A way in that outlasts this session: every parent hears of it (auth/signins.ts).
    const browser = browserKind(c.req.header("user-agent"));
    if (!changing) {
      const entryId = audit(db, deps.now(), { kind: "parent", parentId: session.parent.id }, "parent.password_set", { detail: { browser } });
      wayInChanged(deps, db, { kind: "password_set", browser }, session.parent, entryId);
      return c.redirect("/settings?saved=password_set#your-password");
    }
    endAllSessions(db, session.parent.id, session.idHash);
    const entryId = audit(db, deps.now(), { kind: "parent", parentId: session.parent.id }, "parent.password_changed", { detail: { browser } });
    wayInChanged(deps, db, { kind: "password_changed", browser }, session.parent, entryId);
    return c.redirect("/settings?saved=password");
  });

  app.post("/settings/sign-out-everywhere", (c) => {
    const db = fam(c);
    const session = me(c);
    endAllSessions(db, session.parent.id);
    cookie.clear(c);
    audit(db, deps.now(), { kind: "parent", parentId: session.parent.id }, "parent.signed_out_everywhere");
    return c.redirect("/login");
  });

  /** Signs one of this parent's own browsers out, from Settings → Your account (the second bypass audit's B1); never another parent's. */
  app.post("/settings/browsers/:id/sign-out", (c) => {
    const db = fam(c);
    const session = me(c);
    const id = c.req.param("id");
    const ended = endSessionById(db, session.parent.id, id);
    if (!ended) return c.redirect("/settings#browsers");
    audit(db, deps.now(), { kind: "parent", parentId: session.parent.id }, "parent.signed_out_browser", { detail: { browser: ended.browser } });
    if (id === session.id) {
      cookie.clear(c);
      return c.redirect("/login");
    }
    return c.redirect("/settings?saved=signed_out#browsers");
  });

  app.post("/settings/invite", (c) => {
    const db = fam(c);
    const now = deps.now();
    const parentId = me(c).parent.id;
    const token = createInvite(db, now, parentId);
    audit(db, now, { kind: "parent", parentId }, "parent.invited");
    return render(
      c,
      <ShownOncePage view={view(c)} title="Invite a parent" intro="Send this link to the other parent. It works once, for 7 days." secret={`${config.publicUrl}/invite/${token}`} />,
    );
  });

  app.post("/settings/parents/:id/remove", (c) => {
    const db = fam(c);
    const session = me(c);
    const target = getParent(db, c.req.param("id"));
    if (!target || target.id === session.parent.id) return c.redirect("/settings");
    const now = deps.now();
    revokeAllGrants(db, target.id, now);
    if (removeParent(db, target.id)) audit(db, now, { kind: "parent", parentId: session.parent.id }, "parent.removed", { detail: { name: target.name } });
    return c.redirect("/settings?saved=removed");
  });

  // ── Delete our family's Belay (hosted-belay.md, "Disabling and deleting a family") ──

  const deleteFamilyPage = (c: WebContext, error?: string, status: ContentfulStatusCode = 200) => {
    const db = fam(c);
    const phones = listDevices(db, getSettings(db), deps.now())
      .filter((d) => d.revokedAt === null)
      .map((d) => ({ id: d.id, name: d.name, handedOver: handoverOf(db, d.id) !== null }));
    const serverFamily = getFamily(deps.server, db.familyId)?.operator === true;
    return render(c, <DeleteFamilyPage view={view(c)} phones={phones} serverFamily={serverFamily} backupDays={BACKUPS_KEPT} error={error} />, status);
  };

  app.get("/settings/delete-family", (c) => deleteFamilyPage(c));

  /**
   * Deletes the family and every row it owns, at once (tenancy.ts's deleteFamily), for the parent
   * who typed the words: its phones' tokens stop working with it, so a phone waiting on its
   * long-poll is answered now (device/routes.ts), and its versions of Belay go from the disk. The
   * activity log goes with the family; the server's log says only that a family was deleted.
   */
  app.post("/settings/delete-family", async (c) => {
    const db = fam(c);
    if (!sameName(first(await form(c), "confirm"), DELETE_WORDS)) return deleteFamilyPage(c, `To delete it, type: ${DELETE_WORDS}`, 400);
    const familyId = db.familyId;
    const phones = db.prepare<[], { id: string }>("SELECT id FROM devices WHERE devices.family_id = @family").all();
    if (deleteFamily(deps.server, familyId)) {
      for (const phone of phones) deps.waiters.changed(phone.id);
      removeFamilyAgentFiles(config.agentsDir, familyId);
      deps.log(`A family deleted its Belay: ${familiesNow(deps.server)}.`);
    }
    cookie.clear(c);
    // Signed out with it: the page that says so has no family behind it.
    c.set("session", null);
    c.set("db", null);
    return message(
      c,
      "Your family's Belay is deleted",
      `Everything this server kept about your family is gone, and everyone is signed out. The server's daily backups keep a copy until they age out, in ${BACKUPS_KEPT} days. Each phone keeps the last rules it got until it's reset.`,
      200,
      hosting ? { href: "/", label: "Back to the start" } : undefined,
    );
  });

  app.post("/settings/tokens", async (c) => {
    const db = fam(c);
    const typed = first(await form(c), "name");
    if (!typed || typed.length > NAME_MAX) return settingsPage(c, { error: `Name the token, in 1 to ${NAME_MAX} characters.` }, 400);
    const name = notTheChat(typed);
    const now = deps.now();
    const parentId = me(c).parent.id;
    const { token } = createPersonalToken(db, now, parentId, name, `${config.publicUrl}/mcp`);
    const browser = browserKind(c.req.header("user-agent"));
    const entryId = audit(db, now, { kind: "parent", parentId }, "token.created", { detail: { name, browser } });
    wayInChanged(deps, db, { kind: "token_made", token: name, browser }, me(c).parent, entryId);
    return render(
      c,
      <ShownOncePage
        view={view(c)}
        title="Personal access token"
        intro={`Use it as a Bearer token for ${config.publicUrl}/mcp.`}
        secret={token}
        command={`claude mcp add --transport http belay ${config.publicUrl}/mcp --header "Authorization: Bearer ${token}"`}
        after="Belay keeps only a hash of it. Revoke it in Settings when you no longer need it."
      />,
    );
  });

  // ── Notifications (Web Push) ───────────────────────────────────────

  app.post("/settings/push/subscribe", async (c) => {
    const db = fam(c);
    const body = await form(c);
    const input = { endpoint: first(body, "endpoint"), p256dh: first(body, "p256dh"), auth: first(body, "auth") };
    const problem = subscriptionProblem(input);
    if (problem) return settingsPage(c, { error: problem }, 400);
    const now = deps.now();
    const parentId = me(c).parent.id;
    // The same browser again (its button pressed twice) is no new way in; one another parent had moves to this one.
    const again = listSubscriptions(db, parentId).some((b) => b.endpoint === input.endpoint);
    const saved = saveSubscription(db, now, parentId, input, browserName(c.req.header("user-agent"), input.endpoint));
    const entryId = audit(db, now, { kind: "parent", parentId }, "push.subscribed", { detail: { browser: saved.name } });
    if (!again) wayInChanged(deps, db, { kind: "notifications_on", browser: saved.name }, me(c).parent, entryId);
    return c.redirect("/settings?saved=push_on#notifications");
  });

  app.post("/settings/push/unsubscribe", async (c) => {
    const db = fam(c);
    const endpoint = first(await form(c), "endpoint");
    const parentId = me(c).parent.id;
    const removed = endpoint ? removeSubscription(db, parentId, { endpoint }) : null;
    if (removed) audit(db, deps.now(), { kind: "parent", parentId }, "push.unsubscribed", { detail: { browser: removed.name } });
    return c.redirect("/settings?saved=push_off#notifications");
  });

  app.post("/settings/push/:id/remove", (c) => {
    const db = fam(c);
    const parentId = me(c).parent.id;
    const removed = removeSubscription(db, parentId, { id: c.req.param("id") });
    if (removed) audit(db, deps.now(), { kind: "parent", parentId }, "push.unsubscribed", { detail: { browser: removed.name } });
    return c.redirect("/settings?saved=push_removed#notifications");
  });

  app.post("/settings/push/test", async (c) => {
    // A few an hour, as a caregiver's (the seventh review's J9).
    const limited = testNoticeLimited(deps.limits, `parent:${me(c).parent.id}`);
    if (limited) return settingsPage(c, { error: limited }, 429);
    const result = await sendNotice(deps, fam(c), { title: "Belay", body: "A test notice from Belay's Settings page.", url: "/settings" }, { parentId: me(c).parent.id });
    const message =
      result.sent > 0
        ? `Sent a test notice to ${result.sent} browser${result.sent === 1 ? "" : "s"}.`
        : result.removed > 0
          ? "That browser's push service no longer knows it, so it was removed. Turn notifications on again there."
          : "The test notice didn't go out. Try again in a minute.";
    return settingsPage(c, result.sent > 0 ? { message } : { error: message }, result.sent > 0 ? 200 : 502);
  });

  app.post("/settings/ai/:id/revoke", (c) => {
    const db = fam(c);
    const grant = getGrant(db, c.req.param("id"));
    const now = deps.now();
    if (grant && revokeGrant(db, grant.id, now)) {
      audit(db, now, { kind: "parent", parentId: me(c).parent.id }, grant.kind === "pat" ? "token.revoked" : "ai.disconnected", {
        detail: grant.kind === "pat" ? { name: grant.clientName } : { client: grant.clientName },
      });
    }
    return c.redirect("/settings?saved=revoked");
  });

  // Settings → Your account: Connect Google and Disconnect Google (web/google.tsx).
  app.route("/", googleAccountRoutes(deps, (c, error) => settingsPage(c, { error }, 400)));
  // Recording a restore drill, and the daily summary's settings (ops/web.ts).
  app.route("/", opsWebRoutes(deps, (c, error) => settingsPage(c, { error }, 400)));
  // Settings → Download our family's data (web/export.ts).
  app.route("/", exportWebRoutes(deps, (c, error, status) => settingsPage(c, { error }, status)));
  // Phase 3: screen time, its rules, stages and the family agreement (web/screentime.tsx).
  app.route("/", screenTimeWebRoutes(deps, { view, message }));
  // Phases 4 and 7: a phone's Location and help tab, and marking a help request seen (web/location.tsx).
  app.route("/", locationWebRoutes(deps, { view, message }));
  // Phase 5: a phone's Calls tab (web/calls.tsx).
  app.route("/", callsWebRoutes(deps, { view, message }));
  // Phase 5's texts: a phone's Texts tab (web/texts.tsx).
  app.route("/", textsWebRoutes(deps, { view, message }));
  // Phase 11: stopping collecting, and handing a phone over (web/offbelay.tsx).
  app.route("/", offBelayWebRoutes(deps, { view, message }));
  // Phase 3: network logging's switch and a phone's Network tab (web/network.tsx).
  app.route("/", networkWebRoutes(deps, { view, message }));
  // Phase 12: the Caregivers page (web/caregivers.tsx).
  app.route("/", caregiverWebRoutes(deps, { view, message }));
  // Phase 13: a phone's Mobile data tab (web/mobiledata.tsx).
  app.route("/", mobileDataWebRoutes(deps, { view, message }));
  // The Phones page's Getting started card: hiding it, and bringing it back (web/start.ts).
  app.route("/", companionWebRoutes(deps, view));
  app.route("/", startWebRoutes(deps));
  // The chat, with an AI Gateway key; deleting a parent's chat history, always (web/chat.tsx).
  app.route("/", chatWebRoutes(deps, { view, message }));

  app.get("/activity", (c) => {
    const db = fam(c);
    const includeReads = c.req.query("reads") === "1";
    const before = Number(c.req.query("before") ?? "");
    const limit = 200;
    const entries = listAudit(db, { before: Number.isInteger(before) && before > 0 ? before : undefined, limit: limit + 1, includeReads });
    const next = entries.length > limit ? (entries[limit - 1]?.id ?? null) : null;
    return render(c, <ActivityPage view={view(c)} entries={entries.slice(0, limit)} includeReads={includeReads} next={next} />);
  });

  // A change the server refuses (rules too large to send, an app the phone never blocks…) is
  // shown with its reason, on the phone's page when it was one; nothing of it was saved.
  app.onError((err, c) => {
    if (!(err instanceof RuleRefused)) throw err;
    const id = /^\/devices\/([^/]+)\//.exec(c.req.path)?.[1];
    const db = c.var.db;
    const device = id && db ? getDevice(db, decodeURIComponent(id), getSettings(db), deps.now()) : null;
    if (device) return showDevice(c, device, { error: err.message }, 400);
    return message(c, "That wasn't saved", err.message, 400);
  });

  return app;
}
