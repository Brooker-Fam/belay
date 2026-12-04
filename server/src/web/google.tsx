/**
 * Sign in with Google's routes (auth/google.ts has the flow and docs/server.md the setup): the
 * buttons on the sign-in, setup and invite pages, and on the landing page where sign-up is open,
 * Google's way back, and Settings' Connect Google and Disconnect Google. Mounted only when the
 * server has a Google client (config.ts), but for Disconnect, so a parent can still let go of an
 * account after Google sign-in is turned off.
 */
import { type Context, Hono } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import { z } from "zod";
import { browserKind } from "../auth/browsers.js";
import {
  CALLBACK_PATH,
  FLOW_TTL_MS,
  type FlowStart,
  GOOGLE_FORM_ACTION,
  type GoogleIdentity,
  type TokenProblem,
  checkIdToken,
  connectGoogle,
  disconnectGoogle,
  exchangeCode,
  joinWithGoogle,
  noteEmail,
  onAPhone,
  parentWithGoogle,
  readFlowCookie,
  setUpWithGoogle,
  signUpWithGoogle,
  startFlow,
  takeFlow,
} from "../auth/google.js";
import { createSession, inviteValid, setupTokenValid } from "../auth/parents.js";
import { signedIn, wayInChanged } from "../auth/signins.js";
import { familiesNow, signupPath, signupState, signupWait, signupWaitWords } from "../auth/signup.js";
import { safeEqual, sha256 } from "../crypto.js";
import { type DB, familyDb } from "../db.js";
import type { Deps } from "../deps.js";
import { type Bindings, clientAddress } from "../http.js";
import { updateSettings } from "../settings.js";
import { FAMILY_OFF, familyOf, needsSetup, operatorFamily } from "../tenancy.js";
import { isValidTimeZone } from "../time.js";
import { InvitePage, SetupPage } from "./pages/auth.js";
import { fam, first, pageHeaders, render, safeNext, sessionCookie, type WebEnv } from "./routes.js";
import type { View } from "./ui.js";

type WebContext = Context<WebEnv>;
type Link = { href: string; label: string };

const NAME_MAX = 60;

/**
 * What Google's way back carries (it adds scope, authuser and prompt, which Belay doesn't read): a
 * state, and a code or an error. A code is printable ASCII, a couple of hundred characters.
 */
const CALLBACK = z.object({
  state: z.string().max(256).optional(),
  code: z.string().max(4096).optional(),
  error: z.string().max(256).optional(),
});
const CODE = /^[\x21-\x7e]{1,2048}$/;

/** Why an ID token was refused, for the server's log. */
const TOKEN_PROBLEMS: Record<TokenProblem, string> = {
  malformed: "its ID token didn't read as one",
  issuer: "its ID token's issuer isn't Google",
  audience: "its ID token is for another client",
  expired: "its ID token had expired",
  nonce: "its ID token's nonce isn't this sign-in's",
  email: "Google hasn't verified the account's email",
};

/** The cookie that ties a sign-in with Google to the browser that started it: its state and PKCE verifier. */
function flowCookie(deps: Deps) {
  const name = "belay_google";
  const prefix = deps.config.secureCookies ? ("host" as const) : undefined;
  return {
    get: (c: Context) => getCookie(c, name, prefix),
    set: (c: Context, value: string) => {
      setCookie(c, name, value, { httpOnly: true, sameSite: "Lax", secure: deps.config.secureCookies, path: "/", maxAge: FLOW_TTL_MS / 1000, prefix });
    },
    clear: (c: Context) => {
      deleteCookie(c, name, { path: "/", secure: deps.config.secureCookies, prefix });
    },
  };
}

/** No page after one of these keeps it in a cache, or says where it came from: the URL can hold Google's code. */
function noTraces(c: Context): void {
  c.header("Referrer-Policy", "no-referrer");
  c.header("Cache-Control", "no-store");
}

/**
 * Sends the browser to Google for `start`, with its cookie, within the limits: a few starts per
 * address (each is a row for 10 minutes), and MAX_FLOWS under way at once. `refuse` shows why not.
 */
export function beginGoogle<E extends { Bindings: Bindings }>(
  deps: Deps,
  c: Context<E>,
  start: FlowStart,
  refuse: (status: ContentfulStatusCode, title: string, text: string) => Response | Promise<Response>,
): Response | Promise<Response> {
  const google = deps.config.google;
  if (!google) return refuse(404, "Sign in with Google is off", "This server doesn't have Sign in with Google turned on.");
  const verdict = deps.limits.googleStarts.hit(clientAddress(c, deps.config.trustProxy));
  if (!verdict.ok) {
    c.header("Retry-After", String(verdict.retryAfterSeconds));
    return refuse(429, "Too many tries", "Wait 15 minutes, then try again.");
  }
  // A sign-in under way is the server's until Google says whose account it is (auth/google.ts).
  const started = startFlow(deps.server, deps.now(), google, deps.config.publicUrl, start);
  if (!started) return refuse(503, "Too many sign-ins at once", "Too many sign-ins with Google are under way on this server. Try again in 10 minutes.");
  flowCookie(deps).set(c, started.cookie);
  noTraces(c);
  return c.redirect(started.url, 303);
}

export interface GoogleWebHelpers {
  view: (c: WebContext) => View;
  message: (c: WebContext, title: string, text: string, status?: ContentfulStatusCode, link?: Link) => Promise<Response>;
  /** The landing page, where sign-up is open (web/routes.tsx): as it stands now, or again with a problem. */
  signup: (c: WebContext, opts?: { error?: string; values?: Record<string, string>; status?: ContentfulStatusCode }) => Promise<Response>;
}

/** The setup link's and an invite's own checks on the name and timezone, as their password forms make them. */
const nameProblem = (name: string): string | null => (!name || name.length > NAME_MAX ? "Enter your name." : null);

/** Signing in, setting up and joining with Google, and Google's way back. Before the parent pages' sign-in check: these need no session. */
export function googleWebRoutes(deps: Deps, h: GoogleWebHelpers): Hono<WebEnv> {
  const { config } = deps;
  const app = new Hono<WebEnv>();
  const session = sessionCookie(deps);
  const cookie = flowCookie(deps);
  const refuse = (c: WebContext) => (status: ContentfulStatusCode, title: string, text: string) => h.message(c, title, text, status);
  const page = (c: WebContext) => {
    pageHeaders(c, GOOGLE_FORM_ACTION);
    return c;
  };

  // ── Leaving for Google ───────────────────────────────────────────────

  app.post("/login/google", async (c) => {
    const form = await c.req.parseBody({ all: true });
    return beginGoogle(deps, c, { purpose: "sign_in", next: safeNext(first(form, "next")) }, refuse(c));
  });

  app.post("/setup/google", async (c) => {
    if (!needsSetup(deps.server)) return c.redirect("/login");
    const form = await c.req.parseBody({ all: true });
    const token = first(form, "token");
    const values = { name: first(form, "name"), timezone: first(form, "timezone") };
    if (!setupTokenValid(deps.server, token, deps.now())) {
      return h.message(c, "This setup link doesn't work", "It may have expired. Restart the server, or run the setup-link command (docs/server.md), for a new one.", 400);
    }
    const problem = nameProblem(values.name) ?? (isValidTimeZone(values.timezone) ? null : "Pick a timezone from the list, like America/New_York.");
    if (problem) return render(page(c), <SetupPage view={h.view(c)} token={token} error={problem} values={values} google />, 400);
    return beginGoogle(deps, c, { purpose: "setup", tokenHash: sha256(token), name: values.name, timezone: values.timezone }, refuse(c));
  });

  app.post("/invite/:token/google", async (c) => {
    const token = c.req.param("token");
    // The invite's family (tenancy.ts): the new parent joins that family, and only it.
    const family = familyOf.invite(deps.server, token);
    if (family?.disabled) return h.message(c, "Belay is turned off", FAMILY_OFF, 403);
    const db = family ? familyDb(deps.server, family.id) : null;
    if (!db || !inviteValid(db, token, deps.now())) return h.message(c, "This invite doesn't work", "It was used already or expired. Ask for a new one.", 400);
    const form = await c.req.parseBody({ all: true });
    const values = { name: first(form, "name") };
    const problem = nameProblem(values.name);
    if (problem) return render(page(c), <InvitePage view={h.view(c)} token={token} error={problem} values={values} google />, 400);
    return beginGoogle(deps, c, { purpose: "invite", tokenHash: sha256(token), name: values.name }, refuse(c));
  });

  // Signing up with Google, only where sign-up is open (BELAY_SIGNUP=open): the one way Google
  // starts an account by itself, a new family's first parent's (auth/google.ts's signUpWithGoogle).
  if (config.signup === "open") {
    app.post("/signup/google", async (c) => {
      if (signupState(deps.server, config) !== "open") return h.signup(c, { status: 503 });
      const form = await c.req.parseBody({ all: true });
      const values = { name: first(form, "name"), timezone: first(form, "timezone") };
      const problem = nameProblem(values.name) ?? (isValidTimeZone(values.timezone) ? null : "Pick a timezone from the list, like America/New_York.");
      if (problem) return h.signup(c, { error: problem, values, status: 400 });
      // Asked, not counted: the family is counted when it's made, after Google.
      const wait = signupWait(deps.limits, clientAddress(c, config.trustProxy), false);
      if (wait !== null) {
        c.header("Retry-After", String(wait));
        return h.signup(c, { error: signupWaitWords(wait), values, status: 429 });
      }
      return beginGoogle(deps, c, { purpose: "signup", name: values.name, timezone: values.timezone }, refuse(c));
    });
  }

  /** Where to start again after a sign-in that didn't work, by what it was for. */
  const startAgain = (flow: FlowStart): Link => {
    switch (flow.purpose) {
      case "sign_in":
        return { href: `/login?next=${encodeURIComponent(safeNext(flow.next))}`, label: "Sign in" };
      case "ai_app":
        return { href: `/oauth/authorize?${new URLSearchParams(flow.params).toString()}`, label: "Back to connecting the app" };
      case "setup":
        return { href: "/login", label: "Open the setup link again, or sign in" };
      case "invite":
        return { href: "/login", label: "Open your invite link again, or sign in" };
      case "signup":
        return { href: signupPath(config), label: "Back to sign-up" };
      case "connect":
        return { href: "/settings#google", label: "Back to Settings" };
    }
  };

  /** A new session for a parent of the family `db` is, as every sign-in makes one, told to every parent (auth/signins.ts). */
  const signIn = (c: WebContext, db: DB, parent: { id: string; name: string }, how: "password" | "ai_app" | "setup" | "invite") => {
    const browser = browserKind(c.req.header("user-agent"));
    const made = createSession(db, deps.now(), parent.id, browser);
    session.set(c, made.cookie);
    signedIn(deps, db, { kind: "parent", parent, how, google: true, sessionId: made.id }, browser);
  };

  const finish = async (
    c: WebContext,
    flow: FlowStart,
    account: GoogleIdentity,
    fail: (why: string, title: string, text: string, status: ContentfulStatusCode, link?: Link) => Promise<Response>,
  ): Promise<Response> => {
    const now = deps.now();
    // The account on the kid's phone signs no one in to that family's Belay: whoever holds the phone
    // can sign in to Google with it. Each purpose checks the family it would sign in to or join.
    const onThePhone = (db: DB | null) =>
      db !== null && onAPhone(db, account.email)
        ? fail(
            "that Google account is on a phone",
            "That Google account is on your kid's phone",
            "A phone's Play Store uses it (it's listed under Hardening), so whoever has the phone can sign in to Google with it. Belay never signs anyone in with it. Use your own Google account, or your username and password.",
            403,
            startAgain(flow),
          )
        : null;
    switch (flow.purpose) {
      case "sign_in":
      case "ai_app": {
        // Only a Google account a parent linked signs in: Google never makes an account. Its family
        // is the parent's (tenancy.ts).
        const family = familyOf.googleAccount(deps.server, account.sub);
        const db = family ? familyDb(deps.server, family.id) : null;
        const parent = db ? parentWithGoogle(db, account.sub) : null;
        if (!parent || !db) {
          return fail(
            "that Google account isn't a parent's here",
            "That Google account isn't connected",
            "Only a Google account a parent connected to this family's Belay can sign in. Choose another, or sign in with your username and password and connect this one in Settings, under Your account.",
            403,
            startAgain(flow),
          );
        }
        const refused = onThePhone(db);
        if (refused) return refused;
        // Only someone Google signed in learns that the operator turned the family off.
        if (family?.disabled) return h.message(c, "Belay is turned off", FAMILY_OFF, 403);
        noteEmail(db, account);
        signIn(c, db, parent, flow.purpose === "ai_app" ? "ai_app" : "password");
        // An AI app's sign-in goes back to its request, where the consent screen asks.
        return c.redirect(flow.purpose === "ai_app" ? `/oauth/authorize?${new URLSearchParams(flow.params).toString()}` : safeNext(flow.next));
      }
      case "setup": {
        const first = operatorFamily(deps.server);
        const refused = onThePhone(first ? familyDb(deps.server, first.id) : null);
        if (refused) return refused;
        const made = await setUpWithGoogle(deps.server, now, flow, account);
        if (!made) return h.message(c, "This setup link doesn't work", "Belay may already be set up.", 400, { href: "/login", label: "Sign in" });
        const { db, parent } = made;
        updateSettings(db, { timezone: flow.timezone });
        signIn(c, db, parent, "setup");
        deps.log("The first parent account was created, with Google.");
        return c.redirect("/");
      }
      case "invite": {
        // The invite's family, as when the browser left for Google: it may have been used or turned off since.
        const family = familyOf.inviteHash(deps.server, flow.tokenHash);
        if (family?.disabled) return h.message(c, "Belay is turned off", FAMILY_OFF, 403);
        const db = family ? familyDb(deps.server, family.id) : null;
        if (!db) return h.message(c, "This invite doesn't work", "It was used already or expired. Ask for a new one.", 400);
        const refused = onThePhone(db);
        if (refused) return refused;
        const joined = await joinWithGoogle(deps.server, db, now, flow, account);
        if (!joined.ok) {
          return joined.why === "linked"
            ? h.message(c, "That Google account is connected already", "It's a parent's in this family's Belay already: sign in with it instead. Your invite still works for another account.", 409, { href: "/login", label: "Sign in" })
            : h.message(c, "This invite doesn't work", "It was used already or expired. Ask for a new one.", 400);
        }
        signIn(c, db, joined.parent, "invite");
        return c.redirect("/");
      }
      case "signup": {
        // A Google account that's a parent's already signs that parent in instead, as Sign in with
        // Google would: one family per Google account.
        const family = familyOf.googleAccount(deps.server, account.sub);
        const db = family ? familyDb(deps.server, family.id) : null;
        const parent = db ? parentWithGoogle(db, account.sub) : null;
        if (db && parent) {
          const refused = onThePhone(db);
          if (refused) return refused;
          if (family?.disabled) return h.message(c, "Belay is turned off", FAMILY_OFF, 403);
          noteEmail(db, account);
          signIn(c, db, parent, "password");
          return c.redirect("/");
        }
        // A new family, only while sign-up is open and has room, within the limits, counted now.
        const state = signupState(deps.server, config);
        if (state === "closed" || state === "invite") {
          return fail("sign-up isn't open any more", "Sign-up with Google is off", "This server doesn't take new families with Google now.", 403, { href: "/login", label: "Sign in" });
        }
        if (state !== "open") return h.signup(c, { status: 503 });
        const values = { name: flow.name, timezone: flow.timezone };
        const wait = signupWait(deps.limits, clientAddress(c, config.trustProxy), true);
        if (wait !== null) {
          c.header("Retry-After", String(wait));
          return h.signup(c, { error: signupWaitWords(wait), values, status: 429 });
        }
        const made = await signUpWithGoogle(deps.server, now, flow, account, config.maxFamilies);
        if (made === "full") return h.signup(c, { status: 503 });
        if (made === "linked") {
          return h.message(c, "That Google account is connected already", "It's a parent's on this server already: sign in with it instead.", 409, { href: "/login", label: "Sign in" });
        }
        signIn(c, made.db, made.parent, "setup");
        deps.log(`A family signed up, with Google: ${familiesNow(deps.server)}.`);
        return c.redirect("/");
      }
      case "connect": {
        // Connect Google ends where it began: signed in, in this browser, as the parent who asked.
        const me = c.var.session;
        const db = c.var.db;
        if (me?.parent.id !== flow.parentId || !db) {
          return fail("the parent who started it isn't signed in here", "Sign in first", "Connect Google from Settings while you're signed in, in the same browser.", 403, { href: "/login?next=%2Fsettings%23google", label: "Sign in" });
        }
        const refused = onThePhone(db);
        if (refused) return refused;
        const browser = browserKind(c.req.header("user-agent"));
        const result = connectGoogle(deps.server, db, now, me.parent.id, account, browser);
        if (typeof result === "object") {
          // A way in that outlasts the session it was made from: every parent hears of it (auth/signins.ts).
          wayInChanged(deps, db, { kind: "google_linked", browser }, me.parent, result.entryId);
          return c.redirect("/settings?saved=google_connected#google");
        }
        if (result === "already") return c.redirect("/settings?saved=google_already#google");
        return h.message(
          c,
          result === "theirs" ? "That Google account is another parent's" : "You have a Google account connected",
          result === "theirs" ? "Another parent signs in with that Google account. Choose a different one." : "Disconnect the one you have in Settings first.",
          409,
          { href: "/settings#google", label: "Back to Settings" },
        );
      }
    }
  };

  // ── Google's way back ────────────────────────────────────────────────

  app.get(CALLBACK_PATH, async (c) => {
    const google = config.google;
    if (!google) return c.notFound();
    noTraces(c);
    const client = clientAddress(c, config.trustProxy);
    // Limited like a password's sign-in: the failures count, per address.
    const limited = deps.limits.loginPerClient.check(client);
    if (!limited.ok) {
      c.header("Retry-After", String(limited.retryAfterSeconds));
      return h.message(c, "Too many tries", "Wait 15 minutes, then try again.", 429);
    }
    const held = readFlowCookie(cookie.get(c));
    cookie.clear(c);
    const fail = (why: string, title: string, text: string, status: ContentfulStatusCode, link?: Link) => {
      deps.limits.loginPerClient.hit(client);
      deps.log(`A sign-in with Google was refused: ${why}.`);
      return h.message(c, title, text, status, link);
    };
    const query = CALLBACK.safeParse({ state: c.req.query("state"), code: c.req.query("code"), error: c.req.query("error") });
    const { state = "", code = "", error = "" } = query.success ? query.data : {};
    // Only the browser that left for Google comes back: the state in its cookie is the one Google returns.
    if (!held || !query.success || !safeEqual(state, held.state)) {
      return fail("its state isn't this browser's", "That sign-in didn't work", "It started in another browser, or was used already. Start again.", 400, { href: "/login", label: "Sign in" });
    }
    const taken = takeFlow(deps.server, deps.now(), held.state);
    if (!taken) return fail("it was used already, or took longer than 10 minutes", "That sign-in didn't work", "It took longer than 10 minutes, or was used already. Start again.", 400, { href: "/login", label: "Sign in" });
    const { flow } = taken;
    const back = startAgain(flow);
    if (error) {
      const cancelled = error === "access_denied";
      return fail(cancelled ? "it was cancelled at Google" : "Google answered with an error", "Google didn't sign you in", cancelled ? "You cancelled at Google, so nothing changed." : "Google didn't sign you in. Try again.", 400, back);
    }
    if (!CODE.test(code)) return fail("Google sent no code", "Google didn't sign you in", "Google didn't sign you in. Try again.", 400, back);
    const exchanged = await exchangeCode(deps, google, code, held.verifier);
    if (!exchanged.ok) return fail(exchanged.why, "Google didn't confirm it", "Belay couldn't confirm the sign-in with Google. Try again in a minute.", 502, back);
    const checked = checkIdToken(exchanged.idToken, { clientId: google.clientId, nonceHash: taken.nonceHash, now: deps.now() });
    if (!checked.ok) {
      const unverified = checked.why === "email";
      return fail(
        TOKEN_PROBLEMS[checked.why],
        unverified ? "That Google account's email isn't verified" : "Google's answer didn't check out",
        unverified ? "Google hasn't verified that account's email address. Verify it with Google, then try again." : "Belay couldn't confirm the sign-in with Google, so it didn't sign you in. Try again.",
        403,
        back,
      );
    }
    return finish(c, flow, checked.account, fail);
  });

  return app;
}

/**
 * Settings → Your account: Connect Google (with a Google client) and Disconnect Google. Behind the
 * parent pages' sign-in and CSRF checks; `problem` shows Settings with an error.
 */
export function googleAccountRoutes(deps: Deps, problem: (c: WebContext, error: string) => Promise<Response>): Hono<WebEnv> {
  const app = new Hono<WebEnv>();
  const me = (c: WebContext) => {
    const session = c.var.session;
    if (!session) throw new Error("no session");
    return session;
  };

  if (deps.config.google) {
    app.post("/settings/google/connect", (c) =>
      beginGoogle(deps, c, { purpose: "connect", parentId: me(c).parent.id }, (_status, _title, text) => problem(c, text)),
    );
  }

  app.post("/settings/google/disconnect", (c) => {
    const db = fam(c);
    const parent = me(c).parent;
    const browser = browserKind(c.req.header("user-agent"));
    const result = disconnectGoogle(db, deps.now(), parent.id, browser);
    if (result === "no_password") return problem(c, "Choose a password first (below), so you can still sign in without Google. Then disconnect it.");
    if (!result) return c.redirect("/settings#account");
    wayInChanged(deps, db, { kind: "google_unlinked", browser }, parent, result.entryId);
    return c.redirect("/settings?saved=google_disconnected#google");
  });

  return app;
}
