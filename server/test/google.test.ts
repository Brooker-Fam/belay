/**
 * Sign in with Google (auth/google.ts, web/google.tsx), with a stand-in for Google: its sign-in page
 * is a function that hands back a code, and its token endpoint checks the client, the redirect URI
 * and PKCE as Google does, and answers with an ID token (unsigned: Belay doesn't check the
 * signature of one that comes straight from the token endpoint). Setting up, joining, signing in,
 * connecting an AI app, Connect and Disconnect Google; the refusals; the notices and the activity
 * log; and nothing at all without a Google client. Made-up people, accounts and addresses only.
 */
import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { listAudit } from "../src/audit.js";
import { checkIdToken, googleAccountOf, usernameFor } from "../src/auth/google.js";
import { createInvite, createParent, hasPassword, inviteValid, listSessions, newSetupToken } from "../src/auth/parents.js";
import { newSignupLink } from "../src/auth/signup.js";
import { type Config, parseGoogle } from "../src/config.js";
import { pkceChallenge, sha256 } from "../src/crypto.js";
import { familyDb } from "../src/db.js";
import { createEnrollmentCode } from "../src/device/enroll.js";
import { setHardening } from "../src/family/policy.js";
import { cleanUp } from "../src/maintenance.js";
import { SIGNUP_FORMS_PER_15_MIN } from "../src/ratelimit.js";
import { getSettings } from "../src/settings.js";
import { getFamily, listFamilies } from "../src/tenancy.js";
import { browserFor, device, enrollPhone, get, ORIGIN, PASSWORD, post, postForm, signIn, testServer, type TestServer } from "./helpers.js";

const CLIENT_ID = "100000000001-madeupbelaytest.apps.googleusercontent.com";
const CLIENT_SECRET = "GOCSPX-made-up-secret-for-tests";
const GOOGLE = { clientId: CLIENT_ID, clientSecret: CLIENT_SECRET };
const TOKEN_URL = "https://oauth2.googleapis.com/token";
const CALLBACK = `${ORIGIN}/auth/google/callback`;
const CHROME_ANDROID = "Mozilla/5.0 (Linux; Android 17; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Mobile Safari/537.36";
const SAFARI_IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 19_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/19.1 Mobile/15E148 Safari/604.1";
const AT = "Nov 16, 2026, 10:00 AM";

/** Made-up Google accounts. */
const SAM = { sub: "109876543210987654321", email: "sam.parent@example.com" };
const ROBIN = { sub: "108765432109876543210", email: "robin+family@example.org" };
const ALEX = { sub: "107654321098765432109", email: "alex@example.net" };
const STRANGER = { sub: "106543210987654321098", email: "someone.else@example.com" };
type Account = typeof SAM;
type Claims = Record<string, unknown>;

const b64url = (value: unknown) => Buffer.from(typeof value === "string" ? value : JSON.stringify(value)).toString("base64url");
/** An ID token as Google's token endpoint sends one; its signature is made up, and Belay never reads it. */
const idToken = (claims: Claims) => `${b64url({ alg: "RS256", kid: "made-up", typ: "JWT" })}.${b64url(claims)}.${b64url("not a real signature")}`;

/** Google, as far as Belay meets it: the page where a person picks an account, and the token endpoint. */
function fakeGoogle(now: () => number) {
  const codes = new Map<string, { challenge: string; redirectUri: string; claims: Claims }>();
  const tokenRequests: URLSearchParams[] = [];
  let answer: ((form: URLSearchParams) => Response | Promise<Response>) | null = null;
  const fetch = vi.fn((input: string | URL | Request, init?: RequestInit): Promise<Response> => {
    const href = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    if (href === TOKEN_URL) {
      const form = new URLSearchParams(typeof init?.body === "string" ? init.body : "");
      tokenRequests.push(form);
      if (answer) return Promise.resolve(answer(form));
      const code = form.get("code") ?? "";
      const grant = codes.get(code);
      const valid =
        grant &&
        init?.method === "POST" &&
        form.get("grant_type") === "authorization_code" &&
        form.get("client_id") === CLIENT_ID &&
        form.get("client_secret") === CLIENT_SECRET &&
        form.get("redirect_uri") === grant.redirectUri &&
        pkceChallenge(form.get("code_verifier") ?? "") === grant.challenge;
      if (!valid) return Promise.resolve(Response.json({ error: "invalid_grant", error_description: "Bad Request" }, { status: 400 }));
      // A code works once at Google too.
      codes.delete(code);
      return Promise.resolve(
        Response.json({ access_token: "ya29.made-up-access-token", expires_in: 3599, scope: "openid email profile", token_type: "Bearer", id_token: idToken(grant.claims) }),
      );
    }
    // The parents' browsers' push services, for the sign-in notices.
    if (href.startsWith("https://fcm.googleapis.com/")) return Promise.resolve(new Response(null, { status: 201 }));
    return Promise.reject(new Error(`unexpected fetch of ${href}`));
  });
  return {
    fetch,
    tokenRequests,
    /** Answers the token endpoint's next requests this way instead. */
    answerTokens(fn: (form: URLSearchParams) => Response | Promise<Response>) {
      answer = fn;
    },
    /** A person picks `account` on Google's page for this request: Google keeps what it asked, and sends back a code. */
    choose(request: URL, account: Account, claims: Claims = {}): string {
      const code = `4/0Ab-made-up-${randomUUID()}`;
      const p = request.searchParams;
      const seconds = Math.floor(now() / 1000);
      codes.set(code, {
        challenge: p.get("code_challenge") ?? "",
        redirectUri: p.get("redirect_uri") ?? "",
        claims: {
          iss: "https://accounts.google.com",
          azp: CLIENT_ID,
          aud: CLIENT_ID,
          sub: account.sub,
          email: account.email,
          email_verified: true,
          at_hash: "made-up",
          nonce: p.get("nonce"),
          name: "A Made-Up Name",
          picture: "https://example.com/made-up.png",
          iat: seconds,
          exp: seconds + 3600,
          ...claims,
        },
      });
      return code;
    },
  };
}

type FakeGoogle = ReturnType<typeof fakeGoogle>;

/** A browser: its cookies, its kind and its address. */
function browser(t: TestServer, userAgent = CHROME_ANDROID, address = "203.0.113.40") {
  const cookies = new Map<string, string>();
  const take = (res: Response) => {
    for (const line of res.headers.getSetCookie()) {
      const [pair = "", ...attributes] = line.split(";");
      const name = pair.slice(0, pair.indexOf("=")).trim();
      const value = pair.slice(pair.indexOf("=") + 1).trim();
      if (!value || attributes.some((a) => /^\s*max-age=0\s*$/i.test(a))) cookies.delete(name);
      else cookies.set(name, value);
    }
    return res;
  };
  const headers = (more: Record<string, string> = {}) => {
    const cookie = [...cookies].map(([k, v]) => `${k}=${v}`).join("; ");
    return { "user-agent": userAgent, "x-forwarded-for": address, ...(cookie ? { cookie } : {}), ...more };
  };
  return {
    cookies,
    get: async (path: string) => take(await t.app.request(path, { headers: headers() })),
    post: async (path: string, fields: Record<string, string>) =>
      take(await t.app.request(path, { method: "POST", headers: headers({ "content-type": "application/x-www-form-urlencoded", origin: ORIGIN }), body: new URLSearchParams(fields) })),
  };
}
type Browser = ReturnType<typeof browser>;

/** A server with a Google client, and Google. */
function family(opts: { publicUrl?: string } = {}) {
  // Google's clock is the server's, once there is one.
  let clock = (): number => 0;
  const google = fakeGoogle(() => clock());
  const t = testServer({
    config: { google: GOOGLE, ...(opts.publicUrl ? { publicUrl: opts.publicUrl, secureCookies: opts.publicUrl.startsWith("https:") } : {}) },
    fetch: google.fetch as unknown as typeof fetch,
  });
  clock = () => t.now();
  return { t, google };
}

/** Google's sign-in page for a sign-in this response started. */
function googlePage(res: Response): URL {
  expect(res.status).toBe(303);
  const to = new URL(res.headers.get("location") ?? "");
  expect(`${to.origin}${to.pathname}`).toBe("https://accounts.google.com/o/oauth2/v2/auth");
  return to;
}

/** The person picks `account` at Google, and Google sends the browser back with a code. */
async function throughGoogle(google: FakeGoogle, b: Browser, started: Response, account: Account, claims: Claims = {}) {
  const request = googlePage(started);
  const code = google.choose(request, account, claims);
  const back = new URLSearchParams({ state: request.searchParams.get("state") ?? "", code, scope: "email profile openid", authuser: "0", prompt: "consent" });
  return b.get(`/auth/google/callback?${back.toString()}`);
}

/** Sam sets up Belay with Google, the first parent: their browser, and their id. */
async function setUpAsSam(t: TestServer, google: FakeGoogle) {
  const b = browser(t);
  const token = newSetupToken(t.deps.server, t.now());
  const done = await throughGoogle(google, b, await b.post("/setup/google", { token, name: "Sam", timezone: "America/New_York" }), SAM);
  expect(done.status).toBe(302);
  expect(done.headers.get("location")).toBe("/");
  const id = t.deps.server.prepare<[], { id: string }>("SELECT id FROM parents").get()?.id ?? "";
  return { b, id };
}

const csrfOf = (html: string) => /name="_csrf" value="([^"]+)"/.exec(html)?.[1] ?? "";
/** A page's HTML with Hono's entities read back ("didn&#39;t" is "didn't"), to look for its words. */
const words = async (res: Response) =>
  (await res.text()).replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
const entries = (t: TestServer) => listAudit(t.db, { limit: 50, includeReads: false });
const linkOf = (t: TestServer, sub: string) => t.deps.server.prepare("SELECT parent_id, sub, email FROM google_accounts WHERE sub = ?").get(sub);
const sessionCookie = (b: Browser) => b.cookies.get("__Host-belay");

/** Nothing the server logged has a code, a token, the client secret, or an account's address or id. */
function cleanLogs(t: TestServer, ...more: string[]) {
  const logged = t.logs.join("\n");
  for (const secret of [CLIENT_SECRET, "4/0Ab-made-up", "ya29.", "eyJ", SAM.email, SAM.sub, ROBIN.sub, ALEX.sub, STRANGER.sub, STRANGER.email, ...more]) expect(logged).not.toContain(secret);
}

describe("setting Belay up with Google", () => {
  it("makes the first parent with the Google account and no password, with the name and timezone carried through Google", async () => {
    const { t, google } = family();
    const b = browser(t);
    const token = newSetupToken(t.deps.server, t.now());
    const setup = await b.get(`/setup?token=${token}`);
    const html = await words(setup);
    expect(html).toContain("Sign up with Google");
    expect(html).toContain('action="/setup/google"');
    // Its form goes on to Google's sign-in page: form-action allows exactly that.
    expect(setup.headers.get("content-security-policy")).toContain("form-action 'self' https://accounts.google.com;");

    const started = await b.post("/setup/google", { token, name: "Sam", timezone: "America/New_York" });
    const request = googlePage(started);
    const p = request.searchParams;
    expect(Object.fromEntries(p)).toMatchObject({
      client_id: CLIENT_ID,
      redirect_uri: CALLBACK,
      response_type: "code",
      scope: "openid email profile",
      code_challenge_method: "S256",
      prompt: "select_account",
    });
    expect(p.get("state")).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(p.get("nonce")).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(p.get("code_challenge")).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(new Set([p.get("state"), p.get("nonce"), p.get("code_challenge")]).size).toBe(3);
    // The state and verifier are in this browser's cookie only: HttpOnly, Secure, SameSite=Lax, 10 minutes.
    const set = started.headers.getSetCookie().find((c) => c.startsWith("__Host-belay_google="));
    expect(set).toMatch(/; Max-Age=600/);
    expect(set).toMatch(/; Path=\//);
    expect(set).toMatch(/; HttpOnly/);
    expect(set).toMatch(/; Secure/);
    expect(set).toMatch(/; SameSite=Lax/);
    expect(started.headers.get("referrer-policy")).toBe("no-referrer");
    // The server keeps hashes only: never the state, the nonce or the verifier.
    const kept = JSON.stringify(t.deps.server.prepare("SELECT * FROM google_flows").all());
    expect(kept).toContain(sha256(p.get("state") ?? ""));
    expect(kept).not.toContain(p.get("state"));
    expect(kept).not.toContain(p.get("nonce"));
    const verifier = b.cookies.get("__Host-belay_google")?.split(".")[1] ?? "";
    expect(pkceChallenge(verifier)).toBe(p.get("code_challenge"));
    expect(kept).not.toContain(verifier);
    expect(kept).not.toContain(token);

    const code = google.choose(request, SAM);
    const done = await b.get(`/auth/google/callback?state=${p.get("state") ?? ""}&code=${encodeURIComponent(code)}&scope=openid&authuser=0`);
    expect(done.status).toBe(302);
    expect(done.headers.get("location")).toBe("/");
    // The code was traded at Google's token endpoint, with the client and the verifier.
    expect(google.tokenRequests).toHaveLength(1);
    expect(Object.fromEntries(google.tokenRequests[0] ?? [])).toMatchObject({ grant_type: "authorization_code", code, redirect_uri: CALLBACK, client_id: CLIENT_ID, client_secret: CLIENT_SECRET });
    // The flow's cookie is gone; the parent's session is there, and works.
    expect(b.cookies.has("__Host-belay_google")).toBe(false);
    expect(sessionCookie(b)).toBeTruthy();
    expect((await b.get("/")).status).toBe(200);

    const db = t.deps.server;
    const parent = db.prepare<[], { id: string; name: string; username: string; has_password: number }>("SELECT id, name, username, has_password FROM parents").get();
    expect(parent).toMatchObject({ name: "Sam", username: "sam.parent", has_password: 0 });
    expect(linkOf(t, SAM.sub)).toEqual({ parent_id: parent?.id, sub: SAM.sub, email: SAM.email });
    expect(db.prepare("SELECT value FROM settings WHERE key = 'setup_token'").get()).toBeUndefined();
    expect(db.prepare("SELECT COUNT(*) AS n FROM google_flows").get()).toEqual({ n: 0 });
    expect(getSettings(t.db).timezone).toBe("America/New_York");
    // No password signs in as Sam: the hash is of random bytes nobody kept.
    expect((await postForm(t, "/login", { username: "sam.parent", password: PASSWORD })).status).toBe(401);
    expect((await postForm(t, "/login", { username: "sam.parent", password: "" })).status).toBe(401);

    // The activity log: the link, then the setup, with Google, and the kind of browser.
    const [setupLine, linked] = entries(t);
    expect(setupLine).toMatchObject({ action: "parent.setup", parentId: parent?.id, detail: { browser: "Chrome on Android", with: "google" } });
    expect(linked).toMatchObject({ action: "parent.google_linked", parentId: parent?.id, detail: { email: SAM.email } });
    const activity = await words(await b.get("/activity"));
    expect(activity).toContain("set up Belay with Google, signed in on Chrome on Android");
    expect(activity).toContain(`connected the Google account ${SAM.email}, to sign in with`);
    expect(t.logs).toContain("The first parent account was created, with Google.");
    cleanLogs(t, token);
  });

  it("checks the name and timezone before leaving for Google, and needs a setup link that works", async () => {
    const { t, google } = family();
    const b = browser(t);
    const token = newSetupToken(t.deps.server, t.now());
    const noName = await b.post("/setup/google", { token, name: "", timezone: "America/New_York" });
    expect(noName.status).toBe(400);
    expect(await words(noName)).toContain("Enter your name.");
    const noZone = await b.post("/setup/google", { token, name: "Sam", timezone: "Mars/Olympus_Mons" });
    expect(noZone.status).toBe(400);
    expect(await words(noZone)).toContain("Pick a timezone from the list");
    expect((await b.post("/setup/google", { token: "not-the-token", name: "Sam", timezone: "UTC" })).status).toBe(400);
    expect(t.deps.server.prepare("SELECT COUNT(*) AS n FROM google_flows").get()).toEqual({ n: 0 });
    // The link stops working while the browser is at Google: nothing is made.
    const started = await b.post("/setup/google", { token, name: "Sam", timezone: "UTC" });
    newSetupToken(t.deps.server, t.now());
    const late = await throughGoogle(google, b, started, SAM);
    expect(late.status).toBe(400);
    expect(await words(late)).toContain("This setup link doesn't work");
    expect(t.deps.server.prepare("SELECT COUNT(*) AS n FROM parents").get()).toEqual({ n: 0 });
    expect(t.deps.server.prepare("SELECT COUNT(*) AS n FROM google_accounts").get()).toEqual({ n: 0 });
  });
});

describe("joining with Google, with an invite", () => {
  it("makes the second parent with their Google account, uses the invite up, and tells the first parent", async () => {
    const { t, google } = family();
    const sam = await setUpAsSam(t, google);
    const samBrowser = browserFor(t, sam.id, () => google.fetch.mock.calls);
    const invite = createInvite(t.db, t.now(), sam.id);
    const robin = browser(t, SAFARI_IPHONE, "203.0.113.41");
    const page = await robin.get(`/invite/${invite}`);
    expect(await words(page)).toContain(`action="/invite/${invite}/google"`);
    expect(page.headers.get("content-security-policy")).toContain("form-action 'self' https://accounts.google.com;");
    const done = await throughGoogle(google, robin, await robin.post(`/invite/${invite}/google`, { name: "Robin" }), ROBIN);
    expect(done.status).toBe(302);
    expect(done.headers.get("location")).toBe("/");
    expect(inviteValid(t.db, invite, t.now())).toBe(false);
    const made = t.deps.server.prepare<[], { id: string; name: string; username: string; has_password: number }>("SELECT id, name, username, has_password FROM parents WHERE name = 'Robin'").get();
    // The username is the address's part before the @, without its +tag.
    expect(made).toMatchObject({ name: "Robin", username: "robin", has_password: 0 });
    expect(linkOf(t, ROBIN.sub)).toMatchObject({ parent_id: made?.id, email: ROBIN.email });
    await vi.waitFor(() => {
      expect(samBrowser.notices()).toHaveLength(1);
    });
    expect(samBrowser.notices()[0]).toMatchObject({
      title: "Belay: a new sign-in",
      body: `Robin joined Belay as a parent with Google, on Safari on iPhone (${AT}). If you didn't invite them, remove them in Settings.`,
      urgent: true,
      urgency: "high",
    });
    expect(entries(t)[0]).toMatchObject({ action: "parent.joined", parentId: made?.id, detail: { browser: "Safari on iPhone", with: "google" } });
    expect(await words(await sam.b.get("/activity"))).toContain("joined as a parent with Google, signed in on Safari on iPhone");
    cleanLogs(t, invite);
  });

  it("refuses a Google account that's a parent's already, and leaves the invite working", async () => {
    const { t, google } = family();
    const sam = await setUpAsSam(t, google);
    const invite = createInvite(t.db, t.now(), sam.id);
    const robin = browser(t, SAFARI_IPHONE, "203.0.113.41");
    const refused = await throughGoogle(google, robin, await robin.post(`/invite/${invite}/google`, { name: "Robin" }), SAM);
    expect(refused.status).toBe(409);
    expect(await words(refused)).toContain("That Google account is connected already");
    expect(inviteValid(t.db, invite, t.now())).toBe(true);
    expect(t.deps.server.prepare("SELECT COUNT(*) AS n FROM parents").get()).toEqual({ n: 1 });
    expect(sessionCookie(robin)).toBeUndefined();
  });
});

describe("signing in with Google", () => {
  it("signs in a linked account, to where it was going, and tells every parent at once, with Google", async () => {
    const { t, google } = family();
    const sam = await setUpAsSam(t, google);
    const alex = await createParent(t.db, t.now(), { name: "Alex", username: "alex", password: PASSWORD });
    const samBrowser = browserFor(t, sam.id, () => google.fetch.mock.calls);
    const alexBrowser = browserFor(t, alex.id, () => google.fetch.mock.calls);
    const b = browser(t, CHROME_ANDROID, "203.0.113.42");
    const login = await b.get("/login?next=%2Fsettings");
    const html = await words(login);
    expect(html).toContain("Sign in with Google");
    expect(html).toContain('action="/login/google"');
    expect(login.headers.get("content-security-policy")).toContain("form-action 'self' https://accounts.google.com;");
    // Google says the account's address changed: it's still Sam's, by its sub.
    const done = await throughGoogle(google, b, await b.post("/login/google", { next: "/settings" }), SAM, { email: "sam.new.address@example.com" });
    expect(done.status).toBe(302);
    expect(done.headers.get("location")).toBe("/settings");
    expect((await b.get("/settings")).status).toBe(200);
    expect(linkOf(t, SAM.sub)).toMatchObject({ parent_id: sam.id, email: "sam.new.address@example.com" });
    const session = listSessions(t.db, sam.id, t.now())[0];
    expect(session?.browser).toBe("Chrome on Android");
    await vi.waitFor(() => {
      expect(samBrowser.notices()).toHaveLength(1);
      expect(alexBrowser.notices()).toHaveLength(1);
    });
    const entry = entries(t)[0];
    expect(entry).toMatchObject({ action: "parent.signed_in", parentId: sam.id, detail: { browser: "Chrome on Android", with: "google" } });
    expect(samBrowser.notices()[0]).toEqual({
      title: "Belay: a new sign-in",
      body: `Sam signed in with Google on Chrome on Android (${AT}). If that wasn't you, sign that browser out in Settings and change your Google account's password.`,
      url: `/settings#browser-${session?.id}`,
      urgent: true,
      urgency: "high",
    });
    expect(alexBrowser.notices()[0]).toEqual({
      title: "Belay: a new sign-in",
      body: `Sam signed in with Google on Chrome on Android (${AT}). If that wasn't Sam, tell them: they can sign it out in their Settings and change their Google account's password.`,
      url: `/activity#entry-${entry?.id}`,
      urgent: true,
      urgency: "high",
    });
    expect(await words(await b.get("/activity"))).toContain("signed in with Google on Chrome on Android");
    cleanLogs(t, "sam.new.address");
  });

  it("accepts Google's issuer written without https, as Google's documentation allows", async () => {
    const { t, google } = family();
    await setUpAsSam(t, google);
    const b = browser(t, CHROME_ANDROID, "203.0.113.43");
    const done = await throughGoogle(google, b, await b.post("/login/google", { next: "/" }), SAM, { iss: "accounts.google.com" });
    expect(done.status).toBe(302);
    expect(sessionCookie(b)).toBeTruthy();
  });

  it("refuses a Google account no parent connected: no session, no notice, nothing made", async () => {
    const { t, google } = family();
    const sam = await setUpAsSam(t, google);
    const samBrowser = browserFor(t, sam.id, () => google.fetch.mock.calls);
    const before = entries(t).length;
    const b = browser(t, CHROME_ANDROID, "203.0.113.44");
    const refused = await throughGoogle(google, b, await b.post("/login/google", { next: "/" }), STRANGER);
    expect(refused.status).toBe(403);
    const html = await words(refused);
    expect(html).toContain("That Google account isn't connected");
    expect(html).not.toContain(STRANGER.email);
    expect(sessionCookie(b)).toBeUndefined();
    expect(entries(t)).toHaveLength(before);
    expect(t.deps.server.prepare("SELECT COUNT(*) AS n FROM parents").get()).toEqual({ n: 1 });
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(samBrowser.notices()).toEqual([]);
    expect(t.logs.at(-1)).toBe("A sign-in with Google was refused: that Google account isn't a parent's here.");
    cleanLogs(t);
  });

  it("refuses the account a phone's Play Store uses, a parent's too, and won't connect it: whoever holds the phone could sign in", async () => {
    const { t, google } = family();
    const sam = await setUpAsSam(t, google);
    const alex = await signIn(t, "alex", "Alex");
    const phone = await enrollPhone(t, "Kid's phone");
    // Against the guide, Sam's own account is on the kid's phone, with the phone's own (Gmail ignores dots, and so does Belay).
    const onPhone = { sub: "105432109876543210987", email: "kid.phone.madeup@gmail.com" };
    setHardening({ db: t.db, now: t.now() }, phone.deviceId, { factoryReset: false, debugging: false, frpAccounts: [], playAccounts: ["Sam.Parent@example.com", "kidphonemadeup@gmail.com"] }, { kind: "parent", parentId: sam.id });
    const b = browser(t, CHROME_ANDROID, "203.0.113.48");
    const refused = await throughGoogle(google, b, await b.post("/login/google", { next: "/" }), SAM);
    expect(refused.status).toBe(403);
    const html = await words(refused);
    expect(html).toContain("That Google account is on your kid's phone");
    expect(html).toContain("Use your own Google account, or your username and password.");
    expect(sessionCookie(b)).toBeUndefined();
    expect(t.logs.at(-1)).toBe("A sign-in with Google was refused: that Google account is on a phone.");
    // Still Sam's: a parent disconnects it in Settings.
    expect(linkOf(t, SAM.sub)).toMatchObject({ parent_id: sam.id });

    const ab = browser(t, SAFARI_IPHONE, "203.0.113.49");
    ab.cookies.set("__Host-belay", alex.cookie.split("=")[1] ?? "");
    const connect = await throughGoogle(google, ab, await ab.post("/settings/google/connect", { _csrf: alex.csrf }), onPhone);
    expect(connect.status).toBe(403);
    expect(await words(connect)).toContain("That Google account is on your kid's phone");
    expect(linkOf(t, onPhone.sub)).toBeUndefined();
    expect(entries(t).some((e) => e.action === "parent.google_linked" && e.parentId === alex.parent.id)).toBe(false);
    cleanLogs(t, onPhone.email, onPhone.sub);
  });
});

describe("connecting an AI app, signed in with Google", () => {
  it("comes back to the same request, asks for consent, and the app gets its token", async () => {
    const { t, google } = family();
    const sam = await setUpAsSam(t, google);
    const samBrowser = browserFor(t, sam.id, () => google.fetch.mock.calls);
    const reg = await t.app.request("/oauth/register", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ client_name: "Inspector", redirect_uris: ["http://localhost:6274/oauth/callback"], token_endpoint_auth_method: "none" }),
    });
    const client = (await reg.json()) as { client_id: string };
    const verifier = "v".repeat(50);
    const params = {
      client_id: client.client_id,
      redirect_uri: "http://localhost:6274/oauth/callback",
      response_type: "code",
      state: "app-state-1",
      code_challenge: pkceChallenge(verifier),
      code_challenge_method: "S256",
      resource: `${ORIGIN}/mcp`,
      scope: "belay",
    };
    const b = browser(t, CHROME_ANDROID, "203.0.113.45");
    const signInPage = await b.get(`/oauth/authorize?${new URLSearchParams(params).toString()}`);
    expect(signInPage.status).toBe(200);
    expect(await words(signInPage)).toContain('action="/oauth/authorize/google"');
    expect(signInPage.headers.get("content-security-policy")).toContain("form-action 'self' http://localhost:6274 https://accounts.google.com;");

    const back = await throughGoogle(google, b, await b.post("/oauth/authorize/google", params), SAM);
    expect(back.status).toBe(302);
    const to = new URL(back.headers.get("location") ?? "", ORIGIN);
    expect(to.pathname).toBe("/oauth/authorize");
    expect(Object.fromEntries(to.searchParams)).toEqual(params);
    const consent = await b.get(`${to.pathname}${to.search}`);
    const html = await words(consent);
    expect(html).toContain("Connect to Belay?");
    const approved = await b.post("/oauth/authorize", { ...params, _csrf: csrfOf(html), decision: "approve" });
    expect(approved.status).toBe(302);
    const code = new URL(approved.headers.get("location") ?? "").searchParams.get("code") ?? "";
    const token = await t.app.request("/oauth/token", {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded", "x-forwarded-for": "203.0.113.45" },
      body: new URLSearchParams({ grant_type: "authorization_code", code, redirect_uri: params.redirect_uri, client_id: params.client_id, code_verifier: verifier, resource: params.resource }),
    });
    expect(token.status).toBe(200);
    expect(((await token.json()) as { access_token: string }).access_token).toMatch(/^belay_at_/);
    // The sign-in was to connect an AI app, with Google: the notice and the activity log say so;
    // then the connection itself, made (auth/signins.ts's wayInChanged).
    await vi.waitFor(() => {
      expect(samBrowser.notices()).toHaveLength(2);
    });
    expect(samBrowser.notices().map((n) => n.body)).toEqual([
      `Sam signed in with Google on Chrome on Android to connect an AI app (${AT}). If that wasn't you, sign that browser out in Settings, disconnect any AI app you don't know, and change your Google account's password.`,
      `You connected the AI app “Inspector” to Belay (${AT}). If that wasn't you, disconnect it and sign out any browser you don't know, in Settings.`,
    ]);
    expect(entries(t).find((e) => e.action === "parent.signed_in")).toMatchObject({ detail: { browser: "Chrome on Android", with: "google", to: "connect_ai" } });
    expect(await words(await b.get("/activity"))).toContain("signed in with Google on Chrome on Android, to connect an AI app");
  });
});

describe("Settings: Connect Google and Disconnect Google", () => {
  /** Alex, a parent with a password, signed in in a browser of their own. */
  async function alexSignedIn(t: TestServer) {
    const alex = await signIn(t, "alex", "Alex");
    const b = browser(t, CHROME_ANDROID, "203.0.113.46");
    b.cookies.set("__Host-belay", alex.cookie.split("=")[1] ?? "");
    return { ...alex, b };
  }

  it("connects a signed-in parent's Google account, which then signs them in", async () => {
    const { t, google } = family();
    const alex = await alexSignedIn(t);
    const settings = await alex.b.get("/settings");
    const html = await words(settings);
    expect(html).toContain("Connect Google");
    expect(settings.headers.get("content-security-policy")).toContain("form-action 'self' https://accounts.google.com;");
    const done = await throughGoogle(google, alex.b, await alex.b.post("/settings/google/connect", { _csrf: alex.csrf }), ALEX);
    expect(done.status).toBe(302);
    expect(done.headers.get("location")).toBe("/settings?saved=google_connected#google");
    expect(linkOf(t, ALEX.sub)).toMatchObject({ parent_id: alex.parent.id, email: ALEX.email });
    expect(entries(t)[0]).toMatchObject({ action: "parent.google_linked", parentId: alex.parent.id, detail: { email: ALEX.email } });
    const after = await words(await alex.b.get("/settings?saved=google_connected"));
    expect(after).toContain(`<strong>${ALEX.email}</strong>`);
    expect(after).toContain("Disconnect Google");
    expect(after).toContain("Connected. You can sign in with that Google account now.");
    // It signs Alex in, in a new browser.
    const other = browser(t, SAFARI_IPHONE, "203.0.113.47");
    const signedIn = await throughGoogle(google, other, await other.post("/login/google", { next: "/" }), ALEX);
    expect(signedIn.status).toBe(302);
    expect(sessionCookie(other)).toBeTruthy();
    expect(listSessions(t.db, alex.parent.id, t.now()).map((s) => s.browser)).toContain("Safari on iPhone");
  });

  it("refuses another parent's Google account, a second one, and a way back to a browser that isn't the parent's", async () => {
    const { t, google } = family();
    const sam = await setUpAsSam(t, google);
    const alex = await alexSignedIn(t);
    const theirs = await throughGoogle(google, alex.b, await alex.b.post("/settings/google/connect", { _csrf: alex.csrf }), SAM);
    expect(theirs.status).toBe(409);
    expect(await words(theirs)).toContain("That Google account is another parent's");
    expect(linkOf(t, SAM.sub)).toMatchObject({ parent_id: sam.id });
    expect(googleAccountOf(t.db, alex.parent.id)).toBeNull();

    await throughGoogle(google, alex.b, await alex.b.post("/settings/google/connect", { _csrf: alex.csrf }), ALEX);
    const second = await throughGoogle(google, alex.b, await alex.b.post("/settings/google/connect", { _csrf: alex.csrf }), STRANGER);
    expect(second.status).toBe(409);
    expect(await words(second)).toContain("You have a Google account connected");
    expect(linkOf(t, STRANGER.sub)).toBeUndefined();

    // Signed out while at Google: the way back links nothing.
    const started = await alex.b.post("/settings/google/connect", { _csrf: alex.csrf });
    alex.b.cookies.delete("__Host-belay");
    t.deps.server.prepare("DELETE FROM google_accounts WHERE parent_id = ?").run(alex.parent.id);
    const signedOut = await throughGoogle(google, alex.b, started, STRANGER);
    expect(signedOut.status).toBe(403);
    expect(linkOf(t, STRANGER.sub)).toBeUndefined();
    // Connect Google needs the session's CSRF token, like every form.
    const forged = await alex.b.post("/settings/google/connect", {});
    expect(forged.status).not.toBe(303);
  });

  it("tells every parent at once: Connect Google and a first password urgently, Disconnect Google not, never the account's address", async () => {
    const { t, google } = family();
    const sam = await setUpAsSam(t, google);
    const alex = await alexSignedIn(t);
    const samBrowser = browserFor(t, sam.id, () => google.fetch.mock.calls);
    const alexBrowser = browserFor(t, alex.parent.id, () => google.fetch.mock.calls);
    const pushed = () => [...samBrowser.notices(), ...alexBrowser.notices()];

    // Alex connects their Google account: a way in that outlasts the session it was made from.
    expect((await throughGoogle(google, alex.b, await alex.b.post("/settings/google/connect", { _csrf: alex.csrf }), ALEX)).status).toBe(302);
    const linked = entries(t)[0];
    expect(linked).toMatchObject({ action: "parent.google_linked", detail: { email: ALEX.email, browser: "Chrome on Android" } });
    await vi.waitFor(() => {
      expect(pushed()).toHaveLength(2);
    });
    expect(alexBrowser.notices()).toEqual([
      {
        title: "Belay: Google connected",
        body: `You connected a Google account to sign in to Belay, on Chrome on Android (${AT}). If that wasn't you, disconnect it and sign out any browser you don't know, in Settings.`,
        url: "/settings#google",
        urgent: true,
        urgency: "high",
      },
    ]);
    expect(samBrowser.notices()).toEqual([
      {
        title: "Belay: Google connected",
        body: `Alex connected a Google account to sign in to Belay, on Chrome on Android (${AT}). If that wasn't Alex, tell them: they can disconnect it in their Settings.`,
        url: `/activity#entry-${linked?.id}`,
        urgent: true,
        urgency: "high",
      },
    ]);

    // Sam, who signs in only with Google, chooses a password: one someone else chose, Sam couldn't change.
    const csrf = csrfOf(await words(await sam.b.get("/settings")));
    expect((await sam.b.post("/settings/password", { _csrf: csrf, password: PASSWORD, repeat: PASSWORD })).status).toBe(302);
    const set = entries(t)[0];
    expect(set).toMatchObject({ action: "parent.password_set", detail: { browser: "Chrome on Android" } });
    await vi.waitFor(() => {
      expect(pushed()).toHaveLength(4);
    });
    expect(samBrowser.notices()[1]).toEqual({
      title: "Belay: a new password",
      body: `You chose a password for Belay, on Chrome on Android (${AT}): it signs you in, as Google does. If that wasn't you, sign out any browser you don't know in Settings, and ask whoever runs this server to reset your password.`,
      url: "/settings#your-password",
      urgent: true,
      urgency: "high",
    });
    expect(alexBrowser.notices()[1]).toEqual({
      title: "Belay: a new password",
      body: `Sam chose a password for Belay, on Chrome on Android (${AT}). If that wasn't Sam, tell them: someone else can sign in as them.`,
      url: `/activity#entry-${set?.id}`,
      urgent: true,
      urgency: "high",
    });

    // Then disconnects Google: it ends a way in, so it's told too, not urgently.
    expect((await sam.b.post("/settings/google/disconnect", { _csrf: csrf })).status).toBe(302);
    const unlinked = entries(t)[0];
    expect(unlinked).toMatchObject({ action: "parent.google_unlinked", detail: { email: SAM.email, browser: "Chrome on Android" } });
    await vi.waitFor(() => {
      expect(pushed()).toHaveLength(6);
    });
    expect(samBrowser.notices()[2]).toMatchObject({ title: "Belay: Google disconnected", url: "/settings#google", urgent: false, urgency: "normal" });
    expect(alexBrowser.notices()[2]).toEqual({
      title: "Belay: Google disconnected",
      body: `Sam disconnected their Google account from Belay, on Chrome on Android (${AT}). If that wasn't Sam, tell them: someone else is signed in as them.`,
      url: `/activity#entry-${unlinked?.id}`,
      urgent: false,
      urgency: "normal",
    });
    // No account's address in a notice (a lock screen shows it): the activity line has it, behind a sign-in.
    expect(JSON.stringify(pushed())).not.toContain("@example");
    expect(await words(await sam.b.get("/activity"))).toContain(`connected the Google account ${ALEX.email} on Chrome on Android, to sign in with`);
    cleanLogs(t, ALEX.email);
  });

  it("won't disconnect a parent's only way in: they choose a password first, then it disconnects", async () => {
    const { t, google } = family();
    const sam = await setUpAsSam(t, google);
    const settings = await words(await sam.b.get("/settings"));
    expect(settings).toContain("To disconnect it, choose a password below first");
    expect(settings).not.toContain('action="/settings/google/disconnect"');
    expect(settings).toContain("Choose this password");
    expect(settings).toContain("<strong>sam.parent</strong>");
    expect(settings).toContain("reset-password");
    const csrf = csrfOf(settings);

    // Asked anyway: refused, and the account stays.
    const refused = await sam.b.post("/settings/google/disconnect", { _csrf: csrf });
    expect(refused.status).toBe(400);
    expect(await words(refused)).toContain("Choose a password first");
    expect(linkOf(t, SAM.sub)).toBeTruthy();

    // A first password needs no current one, and signs no one out.
    const chosen = await sam.b.post("/settings/password", { _csrf: csrf, password: PASSWORD, repeat: PASSWORD });
    expect(chosen.status).toBe(302);
    expect(chosen.headers.get("location")).toBe("/settings?saved=password_set#your-password");
    expect(hasPassword(t.db, sam.id)).toBe(true);
    expect(entries(t)[0]).toMatchObject({ action: "parent.password_set", parentId: sam.id });
    expect((await sam.b.get("/settings")).status).toBe(200);
    expect((await postForm(t, "/login", { username: "sam.parent", password: PASSWORD })).status).toBe(302);
    // From now on changing it asks for the current one, as for everyone.
    const page = await words(await sam.b.get("/settings"));
    expect(page).toContain("Current password");
    expect((await sam.b.post("/settings/password", { _csrf: csrf, password: "another long made up password", repeat: "another long made up password" })).status).toBe(400);

    const disconnected = await sam.b.post("/settings/google/disconnect", { _csrf: csrf });
    expect(disconnected.status).toBe(302);
    expect(disconnected.headers.get("location")).toBe("/settings?saved=google_disconnected#google");
    expect(linkOf(t, SAM.sub)).toBeUndefined();
    expect(entries(t)[0]).toMatchObject({ action: "parent.google_unlinked", parentId: sam.id, detail: { email: SAM.email } });
    expect(await words(await sam.b.get("/activity"))).toContain(`disconnected the Google account ${SAM.email} on Chrome on Android: it no longer signs in`);
    // The account no longer signs anyone in.
    const b = browser(t, CHROME_ANDROID, "203.0.113.48");
    expect((await throughGoogle(google, b, await b.post("/login/google", { next: "/" }), SAM)).status).toBe(403);
  });
});

describe("what a sign-in with Google refuses", () => {
  /** Sam, set up with Google; a new browser starting to sign in; Google's page for it. */
  async function signingIn() {
    const { t, google } = family();
    await setUpAsSam(t, google);
    const b = browser(t, CHROME_ANDROID, "203.0.113.50");
    const request = googlePage(await b.post("/login/google", { next: "/" }));
    const state = request.searchParams.get("state") ?? "";
    const callback = (code: string, s = state) => b.get(`/auth/google/callback?${new URLSearchParams({ state: s, code }).toString()}`);
    google.tokenRequests.length = 0;
    return { t, google, b, request, state, callback };
  }

  const refusedWith = async (res: Response, status: number, expected: string, b: Browser) => {
    expect(res.status).toBe(status);
    expect(await words(res)).toContain(expected);
    expect(sessionCookie(b)).toBeUndefined();
  };

  it("a state that isn't this browser's: nothing reaches Google", async () => {
    const { t, google, b, request, callback } = await signingIn();
    const code = google.choose(request, SAM);
    await refusedWith(await callback(code, "x".repeat(43)), 400, "That sign-in didn't work", b);
    expect(google.tokenRequests).toEqual([]);
    // Nor a browser without the cookie.
    const other = browser(t, CHROME_ANDROID, "203.0.113.51");
    await refusedWith(await other.get(`/auth/google/callback?state=${request.searchParams.get("state") ?? ""}&code=${encodeURIComponent(code)}`), 400, "That sign-in didn't work", other);
    expect(google.tokenRequests).toEqual([]);
    expect(t.logs.at(-1)).toBe("A sign-in with Google was refused: its state isn't this browser's.");
  });

  it("a state used once already: replayed, with its cookie, it's refused before Google", async () => {
    const { t, google, b, request, state, callback } = await signingIn();
    const cookie = b.cookies.get("__Host-belay_google") ?? "";
    const code = google.choose(request, SAM);
    expect((await callback(code)).status).toBe(302);
    const sessions = listSessions(t.db, t.deps.server.prepare<[], { id: string }>("SELECT id FROM parents").get()?.id ?? "", t.now()).length;
    // The same way back again, cookie and all.
    const again = browser(t, CHROME_ANDROID, "203.0.113.50");
    again.cookies.set("__Host-belay_google", cookie);
    await refusedWith(await again.get(`/auth/google/callback?${new URLSearchParams({ state, code }).toString()}`), 400, "used already", again);
    expect(google.tokenRequests).toHaveLength(1);
    expect(listSessions(t.db, t.deps.server.prepare<[], { id: string }>("SELECT id FROM parents").get()?.id ?? "", t.now())).toHaveLength(sessions);
  });

  it("an ID token with another sign-in's nonce", async () => {
    const { t, google, b, request, callback } = await signingIn();
    await refusedWith(await callback(google.choose(request, SAM, { nonce: "a-nonce-from-some-other-sign-in" })), 403, "Google's answer didn't check out", b);
    expect(t.logs.at(-1)).toBe("A sign-in with Google was refused: its ID token's nonce isn't this sign-in's.");
  });

  it("an ID token with no nonce", async () => {
    const { google, b, request, callback } = await signingIn();
    await refusedWith(await callback(google.choose(request, SAM, { nonce: undefined })), 403, "Google's answer didn't check out", b);
  });

  it("an ID token for another client (aud), or handed to one (azp)", async () => {
    const one = await signingIn();
    await refusedWith(await one.callback(one.google.choose(one.request, SAM, { aud: "someone-elses-client.apps.googleusercontent.com" })), 403, "Google's answer didn't check out", one.b);
    expect(one.t.logs.at(-1)).toBe("A sign-in with Google was refused: its ID token is for another client.");
    const two = await signingIn();
    await refusedWith(await two.callback(two.google.choose(two.request, SAM, { azp: "someone-elses-client.apps.googleusercontent.com" })), 403, "Google's answer didn't check out", two.b);
  });

  it("an ID token from another issuer", async () => {
    const { t, google, b, request, callback } = await signingIn();
    await refusedWith(await callback(google.choose(request, SAM, { iss: "https://accounts.example.com" })), 403, "Google's answer didn't check out", b);
    expect(t.logs.at(-1)).toBe("A sign-in with Google was refused: its ID token's issuer isn't Google.");
  });

  it("an expired ID token", async () => {
    const { t, google, b, request, callback } = await signingIn();
    const now = Math.floor(t.now() / 1000);
    await refusedWith(await callback(google.choose(request, SAM, { iat: now - 7200, exp: now - 1 })), 403, "Google's answer didn't check out", b);
    expect(t.logs.at(-1)).toBe("A sign-in with Google was refused: its ID token had expired.");
  });

  it("an account whose email Google hasn't verified", async () => {
    const { google, b, request, callback } = await signingIn();
    await refusedWith(await callback(google.choose(request, SAM, { email_verified: false })), 403, "Google hasn't verified that account's email address", b);
  });

  it("an error from Google's token endpoint, or no answer from it", async () => {
    const one = await signingIn();
    one.google.answerTokens(() => Response.json({ error: "invalid_grant", error_description: "Malformed auth code." }, { status: 400 }));
    await refusedWith(await one.callback(one.google.choose(one.request, SAM)), 502, "Belay couldn't confirm the sign-in with Google", one.b);
    expect(one.t.logs.at(-1)).toBe("A sign-in with Google was refused: Google's token endpoint answered 400 (invalid_grant).");
    const two = await signingIn();
    two.google.answerTokens(() => {
      throw new TypeError("fetch failed");
    });
    await refusedWith(await two.callback(two.google.choose(two.request, SAM)), 502, "Belay couldn't confirm the sign-in with Google", two.b);
    expect(two.t.logs.at(-1)).toBe("A sign-in with Google was refused: Google's token endpoint couldn't be reached (TypeError).");
    const three = await signingIn();
    three.google.answerTokens(() => Response.json({ access_token: "ya29.made-up", token_type: "Bearer" }));
    await refusedWith(await three.callback(three.google.choose(three.request, SAM)), 502, "Belay couldn't confirm the sign-in with Google", three.b);
    const four = await signingIn();
    four.google.answerTokens(() => new Response("x".repeat(70 * 1024), { headers: { "content-type": "application/json" } }));
    await refusedWith(await four.callback(four.google.choose(four.request, SAM)), 502, "Belay couldn't confirm the sign-in with Google", four.b);
    for (const each of [one, two, three, four]) cleanLogs(each.t);
  });

  it("a malformed ID token", async () => {
    const { google, b, request, callback } = await signingIn();
    google.answerTokens(() => Response.json({ id_token: "not.a-jwt-at-all" }));
    await refusedWith(await callback(google.choose(request, SAM)), 403, "Google's answer didn't check out", b);
  });

  it("cancelled at Google, or no code", async () => {
    const { google, b, state } = await signingIn();
    await refusedWith(await b.get(`/auth/google/callback?state=${state}&error=access_denied`), 400, "You cancelled at Google", b);
    expect(google.tokenRequests).toEqual([]);
    const two = await signingIn();
    await refusedWith(await two.b.get(`/auth/google/callback?state=${two.state}`), 400, "Google didn't sign you in", two.b);
  });

  it("a way back after 10 minutes", async () => {
    const { t, google, b, request, callback } = await signingIn();
    t.advance(10 * 60_000 + 1);
    await refusedWith(await callback(google.choose(request, SAM)), 400, "took longer than 10 minutes", b);
    expect(google.tokenRequests).toEqual([]);
    // The hourly clean-up deletes what never came back.
    googlePage(await b.post("/login/google", { next: "/" }));
    t.advance(10 * 60_000 + 1);
    cleanUp(t.deps.server, t.now());
    expect(t.deps.server.prepare("SELECT COUNT(*) AS n FROM google_flows").get()).toEqual({ n: 0 });
  });

  it("too many ways back that fail, like a password's sign-ins; and too many starts", async () => {
    const { t, google, request, callback } = await signingIn();
    const code = google.choose(request, SAM);
    for (let i = 0; i < 10; i++) expect((await callback(code, `wrong-${i}`)).status).toBe(400);
    const limited = await callback(code);
    expect(limited.status).toBe(429);
    expect(limited.headers.get("retry-after")).toBeTruthy();
    expect(google.tokenRequests).toEqual([]);
    // Starting: 20 every 15 minutes from one address.
    const c = browser(t, CHROME_ANDROID, "203.0.113.52");
    for (let i = 0; i < 20; i++) expect((await c.post("/login/google", { next: "/" })).status).toBe(303);
    expect((await c.post("/login/google", { next: "/" })).status).toBe(429);
  });

  it("only from one of Belay's own pages: a form posted from elsewhere doesn't go to Google", async () => {
    const { t } = family();
    newSetupToken(t.deps.server, t.now());
    await createParent(t.db, t.now(), { name: "Sam", username: "sam", password: PASSWORD });
    const res = await postForm(t, "/login/google", { next: "/" }, { origin: "https://evil.example" });
    expect(res.status).toBe(403);
    expect(t.deps.server.prepare("SELECT COUNT(*) AS n FROM google_flows").get()).toEqual({ n: 0 });
  });
});

describe("the ID token's audience", () => {
  const nonce = "made-up-nonce";
  const now = Date.UTC(2026, 10, 16, 15, 0, 0);
  const claims = (more: Claims) =>
    idToken({ iss: "https://accounts.google.com", aud: CLIENT_ID, sub: SAM.sub, email: SAM.email, email_verified: true, nonce, exp: now / 1000 + 600, ...more });
  const check = (more: Claims) => checkIdToken(claims(more), { clientId: CLIENT_ID, nonceHash: sha256(nonce), now });

  it("takes this client among several only with azp naming it", () => {
    expect(check({}).ok).toBe(true);
    expect(check({ aud: [CLIENT_ID, "another"], azp: CLIENT_ID }).ok).toBe(true);
    expect(check({ aud: [CLIENT_ID, "another"] })).toEqual({ ok: false, why: "audience" });
    expect(check({ aud: ["another"] })).toEqual({ ok: false, why: "audience" });
    expect(check({ email_verified: "true" })).toEqual({ ok: false, why: "malformed" });
    expect(check({ email: "sam‮@example.com" })).toEqual({ ok: false, why: "email" });
    expect(check({ exp: now / 1000 })).toEqual({ ok: false, why: "expired" });
  });
});

describe("a new parent's username, from their address", () => {
  it("is the part before the @, in a username's letters, and unique", async () => {
    const t = testServer();
    expect(usernameFor(t.deps.server, "Sam.Parent+belay@example.com")).toBe("sam.parent");
    expect(usernameFor(t.deps.server, "ünïcode@example.com")).toBe("ncode");
    expect(usernameFor(t.deps.server, "+@example.com")).toBe("parent");
    await createParent(t.db, t.now(), { name: "Sam", username: "sam", password: PASSWORD });
    await createParent(t.db, t.now(), { name: "Sam too", username: "sam-2", password: PASSWORD });
    expect(usernameFor(t.deps.server, "sam@example.org")).toBe("sam-3");
  });
});

describe("without a Google client", () => {
  it("nothing changes: no button, no paths, no request to Google", async () => {
    const fetch = vi.fn(() => Promise.reject(new Error("no network")));
    const t = testServer({ fetch: fetch as unknown as typeof globalThis.fetch });
    const token = newSetupToken(t.deps.server, t.now());
    const setup = await get(t, `/setup?token=${token}`);
    expect(await words(setup)).not.toContain("Google");
    expect(setup.headers.get("content-security-policy")).toContain("form-action 'self';");
    const sam = await signIn(t, "sam", "Sam");
    const login = await get(t, "/login");
    expect(await words(login)).not.toContain("Google");
    expect(login.headers.get("content-security-policy")).toContain("form-action 'self';");
    expect(await words(await get(t, `/invite/${createInvite(t.db, t.now(), sam.parent.id)}`))).not.toContain("Google");
    const settings = await get(t, "/settings", sam.cookie);
    expect(await words(settings)).not.toContain("Sign in with Google");
    expect(settings.headers.get("content-security-policy")).toContain("form-action 'self';");
    // The paths are any unknown page's: signed out, to the sign-in page.
    expect((await get(t, "/auth/google/callback?state=x&code=y")).headers.get("location")).toBe("/login?next=%2Fauth%2Fgoogle%2Fcallback%3Fstate%3Dx%26code%3Dy");
    expect((await postForm(t, "/login/google", { next: "/" })).status).toBe(401);
    expect((await postForm(t, "/settings/google/connect", { _csrf: sam.csrf }, { cookie: sam.cookie })).status).toBe(404);
    expect((await postForm(t, "/oauth/authorize/google", { client_id: "x", redirect_uri: "http://localhost:6274/cb" })).status).toBe(401);
    expect(fetch).not.toHaveBeenCalled();
    expect(t.deps.server.prepare("SELECT COUNT(*) AS n FROM google_flows").get()).toEqual({ n: 0 });
  });

  it("a parent who signs in only with Google is told why it's off, with the way back", async () => {
    const { t, google } = family();
    const sam = await setUpAsSam(t, google);
    t.deps.config.google = null;
    const { createApp } = await import("../src/app.js");
    const off = createApp(t.deps);
    const html = await words(await off.request("/settings", { headers: { cookie: `__Host-belay=${sessionCookie(sam.b) ?? ""}` } }));
    expect(html).toContain("Sign in with Google is off on this server now");
    expect(html).toContain("reset-password");
    expect(html).not.toContain("Connect Google");
  });
});

describe("the settings", () => {
  const warned = () => {
    const lines: string[] = [];
    return { lines, warn: (line: string) => lines.push(line) };
  };

  it("turn it on with both, and leave it off, saying why, with one, both forms of the secret, or a file that can't be read", () => {
    const w = warned();
    expect(parseGoogle({}, w.warn)).toBeNull();
    expect(parseGoogle({ BELAY_GOOGLE_CLIENT_ID: " ", BELAY_GOOGLE_CLIENT_SECRET: "" }, w.warn)).toBeNull();
    expect(w.lines).toEqual([]);
    expect(parseGoogle({ BELAY_GOOGLE_CLIENT_ID: ` ${CLIENT_ID} `, BELAY_GOOGLE_CLIENT_SECRET: CLIENT_SECRET }, w.warn)).toEqual(GOOGLE);
    expect(parseGoogle({ BELAY_GOOGLE_CLIENT_ID: CLIENT_ID }, w.warn)).toBeNull();
    expect(parseGoogle({ BELAY_GOOGLE_CLIENT_SECRET: CLIENT_SECRET }, w.warn)).toBeNull();
    expect(parseGoogle({ BELAY_GOOGLE_CLIENT_ID: CLIENT_ID, BELAY_GOOGLE_CLIENT_SECRET: CLIENT_SECRET, BELAY_GOOGLE_CLIENT_SECRET_FILE: "/run/secrets/x" }, w.warn)).toBeNull();
    expect(parseGoogle({ BELAY_GOOGLE_CLIENT_ID: "has spaces in it", BELAY_GOOGLE_CLIENT_SECRET: CLIENT_SECRET }, w.warn)).toBeNull();
    expect(parseGoogle({ BELAY_GOOGLE_CLIENT_ID: CLIENT_ID, BELAY_GOOGLE_CLIENT_SECRET_FILE: "/no/such/belay/secret" }, w.warn)).toBeNull();
    expect(w.lines).toEqual([
      "Sign in with Google is off: BELAY_GOOGLE_CLIENT_ID is set, but BELAY_GOOGLE_CLIENT_SECRET isn't. Set both, or neither.",
      "Sign in with Google is off: Google's client secret is set, but BELAY_GOOGLE_CLIENT_ID isn't. Set both, or neither.",
      "Sign in with Google is off: both BELAY_GOOGLE_CLIENT_SECRET and BELAY_GOOGLE_CLIENT_SECRET_FILE are set. Keep one.",
      "Sign in with Google is off: BELAY_GOOGLE_CLIENT_ID has spaces or characters a Google client ID doesn't. Copy it again from Google Cloud Console.",
      "Sign in with Google is off: couldn't read BELAY_GOOGLE_CLIENT_SECRET_FILE (/no/such/belay/secret): ENOENT.",
    ]);
    expect(w.lines.join("\n")).not.toContain(CLIENT_SECRET);
  });

  it("read the secret from a file, a Docker secret's, without its final new line", () => {
    const dir = mkdtempSync(join(tmpdir(), "belay-google-"));
    try {
      const file = join(dir, "secret");
      writeFileSync(file, `${CLIENT_SECRET}\n`);
      expect(parseGoogle({ BELAY_GOOGLE_CLIENT_ID: CLIENT_ID, BELAY_GOOGLE_CLIENT_SECRET_FILE: file })).toEqual(GOOGLE);
      writeFileSync(file, "\n");
      const w = warned();
      expect(parseGoogle({ BELAY_GOOGLE_CLIENT_ID: CLIENT_ID, BELAY_GOOGLE_CLIENT_SECRET_FILE: file }, w.warn)).toBeNull();
      expect(w.lines).toEqual([`Sign in with Google is off: the file BELAY_GOOGLE_CLIENT_SECRET_FILE names (${file}) is empty.`]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("on plain http, for testing, the cookie isn't Secure and has no __Host- prefix", async () => {
    const { t } = family({ publicUrl: "http://localhost:8080" });
    await createParent(t.db, t.now(), { name: "Sam", username: "sam", password: PASSWORD });
    const res = await t.app.request("/login/google", {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded", origin: "http://localhost:8080", "x-forwarded-for": "203.0.113.60" },
      body: new URLSearchParams({ next: "/" }),
    });
    expect(new URL(res.headers.get("location") ?? "").searchParams.get("redirect_uri")).toBe("http://localhost:8080/auth/google/callback");
    const set = res.headers.getSetCookie().find((c) => c.startsWith("belay_google="));
    expect(set).toMatch(/; HttpOnly/);
    expect(set).not.toMatch(/; Secure/);
  });
});

/** A server that hosts families (docs/design/hosted-belay.md), with a Google client and Google, its operator's family set up with Wren as its parent. */
async function hostedFamilies(signup: "open" | "invite" = "open", more: Partial<Config> = {}) {
  let clock = (): number => 0;
  const google = fakeGoogle(() => clock());
  const t = testServer({
    config: { google: GOOGLE, signup, operator: "the Quill family", privacyUrl: "https://example.org/belay/privacy", termsUrl: "https://example.org/belay/terms", ...more },
    fetch: google.fetch as unknown as typeof fetch,
  });
  clock = () => t.now();
  const wren = await signIn(t, "wren", "Wren");
  return { t, google, wren };
}

/** Robin signs up with Google from `b`: the new family's id. */
async function signUpWithGoogle(t: TestServer, google: FakeGoogle, b: Browser, account: Account = ROBIN) {
  const before = new Set(listFamilies(t.deps.server).map((f) => f.id));
  const done = await throughGoogle(google, b, await b.post("/signup/google", { name: "Robin", timezone: "America/Chicago" }), account);
  expect(done.status).toBe(302);
  expect(done.headers.get("location")).toBe("/");
  return listFamilies(t.deps.server).find((f) => !before.has(f.id))?.id ?? null;
}

describe("signing up with Google, where sign-up is open", () => {
  it("shares the form-attempt limit with password sign-up, before validation or starting a Google flow", async () => {
    const { t } = await hostedFamilies();
    const first = browser(t, CHROME_ANDROID, "203.0.113.70");
    const second = browser(t, SAFARI_IPHONE, "203.0.113.71");
    for (let i = 0; i < SIGNUP_FORMS_PER_15_MIN.perAddress; i++) {
      expect((await first.post(i % 2 ? "/signup" : "/signup/google", {})).status).toBe(400);
    }
    const values = { name: "Robin", timezone: "UTC" };
    const limited = await first.post("/signup/google", values);
    expect([limited.status, limited.headers.get("retry-after")]).toEqual([429, "900"]);
    expect(t.deps.server.prepare("SELECT COUNT(*) AS n FROM google_flows").get()).toEqual({ n: 0 });
    expect(listFamilies(t.deps.server)).toHaveLength(1);
    // Another address can correct its form. A burst across addresses then stops both methods.
    const site = t.deps.limits.signupFormsServer;
    site.hit("server", site.remaining("server") - 1);
    googlePage(await second.post("/signup/google", values));
    expect((await second.post("/signup", {})).status).toBe(429);
    expect((await second.post("/signup/google", values)).status).toBe(429);
    // Existing parents can still sign in. After the window this address can start a family again.
    googlePage(await first.post("/login/google", { next: "/" }));
    t.advance(15 * 60_000);
    googlePage(await first.post("/signup/google", values));
  });

  it("starts a family whose first parent has the Google account and no password, with the name and timezone carried through Google", async () => {
    const { t, google } = await hostedFamilies();
    const b = browser(t, CHROME_ANDROID, "203.0.113.70");
    const landing = await b.get("/");
    const html = await words(landing);
    expect(html).toContain('<form class="stack card" method="post" action="/signup/google">');
    expect(html).toContain("Sign up with Google");
    // Beside the password's form, not instead of it.
    expect(html).toContain('<form class="stack card" method="post" action="/signup">');
    expect(landing.headers.get("content-security-policy")).toContain("form-action 'self' https://accounts.google.com;");
    const started = await b.post("/signup/google", { name: "Robin", timezone: "America/Chicago" });
    googlePage(started);
    expect(t.deps.server.prepare("SELECT purpose, detail FROM google_flows").all()).toEqual([{ purpose: "signup", detail: JSON.stringify({ purpose: "signup", name: "Robin", timezone: "America/Chicago" }) }]);
    const done = await throughGoogle(google, b, started, ROBIN);
    expect(done.status).toBe(302);
    expect(done.headers.get("location")).toBe("/");
    const robinFamily = listFamilies(t.deps.server).find((f) => f.how === "signup");
    expect(robinFamily).toMatchObject({ operator: false, disabledAt: null });
    const db = familyDb(t.deps.server, robinFamily?.id ?? "");
    const parent = db.prepare<[], { id: string; name: string; username: string; has_password: number }>("SELECT id, name, username, has_password FROM parents WHERE parents.family_id = @family").get();
    expect(parent).toMatchObject({ name: "Robin", username: "robin", has_password: 0 });
    expect(linkOf(t, ROBIN.sub)).toEqual({ parent_id: parent?.id, sub: ROBIN.sub, email: ROBIN.email });
    expect(getSettings(db).timezone).toBe("America/Chicago");
    expect(await words(await b.get("/"))).toContain("Getting started");
    expect(listAudit(db, { limit: 5, includeReads: false }).map((e) => [e.action, e.detail])).toEqual([
      ["parent.setup", { browser: "Chrome on Android", with: "google" }],
      ["parent.google_linked", { email: ROBIN.email }],
    ]);
    expect(t.logs).toContain("A family signed up, with Google: 2 families now.");
    cleanLogs(t, ROBIN.email);
  });

  it("signs in a Google account that's a parent's already instead: one family per Google account, and never the phone's", async () => {
    const { t, google } = await hostedFamilies();
    const robinFamily = await signUpWithGoogle(t, google, browser(t, CHROME_ANDROID, "203.0.113.71"));
    const again = browser(t, SAFARI_IPHONE, "203.0.113.72");
    expect(await signUpWithGoogle(t, google, again)).toBeNull();
    expect(listFamilies(t.deps.server)).toHaveLength(2);
    const db = familyDb(t.deps.server, robinFamily ?? "");
    expect(listAudit(db, { limit: 1, includeReads: false })[0]).toMatchObject({ action: "parent.signed_in", detail: { browser: "Safari on iPhone", with: "google" } });
    expect(await words(await again.get("/"))).toContain("Sign out Robin");
    // Robin's account on the family's phone, for its Play Store: it signs no one in, this way either.
    const robinId = db.prepare<[], { id: string }>("SELECT id FROM parents WHERE parents.family_id = @family").get()?.id ?? "";
    const { code } = createEnrollmentCode(db, t.now(), { deviceName: "Sky's phone", createdBy: robinId });
    const enrolled = (await (await post(t, "/api/v1/enroll", { code, device: device() })).json()) as { device_id: string };
    setHardening({ db, now: t.now() }, enrolled.device_id, { factoryReset: false, debugging: false, frpAccounts: [], playAccounts: [ROBIN.email] }, { kind: "parent", parentId: robinId });
    const third = browser(t, CHROME_ANDROID, "203.0.113.73");
    const refused = await throughGoogle(google, third, await third.post("/signup/google", { name: "Robin", timezone: "UTC" }), ROBIN);
    expect(refused.status).toBe(403);
    expect(await words(refused)).toContain("That Google account is on your kid's phone");
    expect(sessionCookie(third)).toBeUndefined();
    expect(listFamilies(t.deps.server)).toHaveLength(2);
  });

  it("counts against the sign-up limits and stops at the cap: asked before Google, checked again when Google sends the browser back", async () => {
    const { t, google } = await hostedFamilies("open", { maxFamilies: 2 });
    const b = browser(t, CHROME_ANDROID, "203.0.113.74");
    t.deps.limits.signupsPerClient.hit("203.0.113.74", 3);
    const limited = await b.post("/signup/google", { name: "Robin", timezone: "America/Chicago" });
    expect(limited.status).toBe(429);
    expect(await words(limited)).toContain("Too many families signed up from here");
    expect(t.deps.server.prepare("SELECT COUNT(*) AS n FROM google_flows").get()).toEqual({ n: 0 });
    // Another address leaves for Google; meanwhile the last place goes to a family with a password.
    const c = browser(t, CHROME_ANDROID, "203.0.113.75");
    const started = await c.post("/signup/google", { name: "Robin", timezone: "America/Chicago" });
    const jules = await postForm(t, "/signup", { name: "Jules", username: "jules", password: PASSWORD, repeat: PASSWORD, timezone: "UTC" });
    expect(jules.status).toBe(302);
    const full = await throughGoogle(google, c, started, ROBIN);
    expect(full.status).toBe(503);
    expect(await words(full)).toContain("This server has as many families as the Quill family can take right now");
    expect(listFamilies(t.deps.server)).toHaveLength(2);
    expect(linkOf(t, ROBIN.sub)).toBeUndefined();
    expect(sessionCookie(c)).toBeUndefined();
  });

  it("cancelled at Google, goes back to sign-up: at /, or at /signup beside the page about Belay (BELAY_LANDING)", async () => {
    for (const landing of [false, true]) {
      const { t } = await hostedFamilies("open", { landing });
      const b = browser(t, CHROME_ANDROID, "203.0.113.77");
      const state = googlePage(await b.post("/signup/google", { name: "Robin", timezone: "UTC" })).searchParams.get("state") ?? "";
      const back = await b.get(`/auth/google/callback?state=${state}&error=access_denied`);
      expect(back.status).toBe(400);
      const html = await words(back);
      expect(html).toContain("You cancelled at Google, so nothing changed.");
      expect(html).toContain(`<a class="go" href="${landing ? "/signup" : "/"}">Back to sign-up</a>`);
      cleanLogs(t);
    }
  });

  it("isn't there where sign-up is by invitation or closed: Google never starts an account by itself there", async () => {
    const { t, google } = await hostedFamilies("invite");
    const landing = await words(await get(t, "/"));
    expect(landing).not.toContain("Sign up with Google");
    const link = newSignupLink(t.deps.server, t.now());
    const linked = await words(await get(t, `/signup/${link}`));
    expect(linked).toContain(`action="/signup/${link}"`);
    expect(linked).not.toContain("Google");
    const b = browser(t, CHROME_ANDROID, "203.0.113.76");
    expect((await b.post("/signup/google", { name: "Robin", timezone: "UTC" })).status).toBe(400);
    // A Google account no parent connected still signs no one in, and makes nothing.
    const stranger = await throughGoogle(google, b, await b.post("/login/google", { next: "/" }), STRANGER);
    expect(stranger.status).toBe(403);
    expect(listFamilies(t.deps.server)).toHaveLength(1);
    expect(google.tokenRequests).toHaveLength(1);

    const closed = family();
    await signIn(closed.t, "sam", "Sam");
    expect((await browser(closed.t).post("/signup/google", { name: "Robin", timezone: "UTC" })).status).toBe(401);
    expect(closed.t.deps.server.prepare("SELECT COUNT(*) AS n FROM google_flows").get()).toEqual({ n: 0 });
    expect(getFamily(closed.t.deps.server, closed.t.db.familyId)).toMatchObject({ operator: true });
    expect(listFamilies(closed.t.deps.server)).toHaveLength(1);
  });
});
