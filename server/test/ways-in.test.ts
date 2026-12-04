/**
 * A lasting way in, made from a browser that's signed in already (auth/signins.ts's wayInChanged):
 * someone with a parent's session for a few minutes could make one that outlasts it. A new
 * password, a personal access token, a browser's notifications and an AI app's connection each tell
 * every parent at once, urgent, with the kind of browser and never the client's address: the
 * parent's own browsers with the place in Settings that undoes it, the others' with its line on the
 * Activity page. Connect Google, a first password and Disconnect Google are in google.test.ts.
 * Made-up names only.
 */
import { createECDH, randomBytes } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import { listAudit } from "../src/audit.js";
import { wayInNotice } from "../src/auth/signins.js";
import { pkceChallenge } from "../src/crypto.js";
import { DRILL_KEY } from "../src/ops/verify.js";
import { updateSettings } from "../src/settings.js";
import { browserFor, get, ORIGIN, PASSWORD, postForm, signIn, testServer, type TestServer } from "./helpers.js";

const CHROME_ANDROID = "Mozilla/5.0 (Linux; Android 17; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Mobile Safari/537.36";
const FIREFOX_WINDOWS = "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:145.0) Gecko/20100101 Firefox/145.0";
/** The client's address: never in a notice or the activity log. */
const ADDRESS = "203.0.113.77";
const AT = "Nov 16, 2026, 10:00 AM";
const NEW_PASSWORD = "a different made up passphrase";

async function family() {
  const fetch = vi.fn((_url: string | URL | Request, _init?: RequestInit) => Promise.resolve(new Response(null, { status: 201 })));
  const t = testServer({ fetch: fetch as unknown as typeof globalThis.fetch });
  updateSettings(t.db, { timezone: "America/New_York" });
  const sam = await signIn(t, "sam", "Sam");
  const alex = await signIn(t, "alex", "Alex");
  const samBrowser = browserFor(t, sam.parent.id, () => fetch.mock.calls);
  const alexBrowser = browserFor(t, alex.parent.id, () => fetch.mock.calls);
  return { t, fetch, sam, alex, samBrowser, alexBrowser };
}

/** As Sam, signed in on this kind of browser, from the address nothing may keep. */
const asSam = (sam: { cookie: string }, userAgent = CHROME_ANDROID) => ({ cookie: sam.cookie, headers: { "user-agent": userAgent, "x-forwarded-for": ADDRESS } });
const entries = (t: TestServer) => listAudit(t.db, { limit: 50, includeReads: false });
const newest = (t: TestServer) => entries(t)[0];
const settle = () => new Promise((resolve) => setTimeout(resolve, 20));
/** A page's words, with Hono's entities read back. */
const words = async (res: Response) => (await res.text()).replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, "&");

/** Nothing the server keeps or pushes about it has the client's address. */
function noAddress(t: TestServer, pushed: unknown) {
  expect(JSON.stringify(t.deps.server.prepare("SELECT * FROM audit_log").all())).not.toContain("203.0.113");
  expect(JSON.stringify(pushed)).not.toContain("203.0.113");
}

describe("a lasting way in, made from a signed-in browser, reaches every parent at once", () => {
  it("a new password: urgent, with the browser, the parent's own to Settings and the others' to its line; a wrong current one tells no one", async () => {
    const { t, fetch, sam, samBrowser, alexBrowser } = await family();
    const wrong = await postForm(t, "/settings/password", { _csrf: sam.csrf, current: "not the password", password: NEW_PASSWORD, repeat: NEW_PASSWORD }, asSam(sam));
    expect(wrong.status).toBe(400);
    await settle();
    expect(fetch).not.toHaveBeenCalled();

    const res = await postForm(t, "/settings/password", { _csrf: sam.csrf, current: PASSWORD, password: NEW_PASSWORD, repeat: NEW_PASSWORD }, asSam(sam));
    expect(res.status).toBe(302);
    expect(res.headers.get("location")).toBe("/settings?saved=password");
    await vi.waitFor(() => {
      expect(fetch).toHaveBeenCalledTimes(2);
    });
    const entry = newest(t);
    expect(entry).toMatchObject({ actor: "parent", parentId: sam.parent.id, action: "parent.password_changed", detail: { browser: "Chrome on Android" } });
    expect(samBrowser.notices()).toEqual([
      {
        title: "Belay: a new password",
        body: `You changed your Belay password on Chrome on Android (${AT}), which signed out your other browsers. If that wasn't you, ask whoever runs this server to reset your password: that signs out every browser.`,
        url: "/settings#your-password",
        urgent: true,
        urgency: "high",
      },
    ]);
    expect(alexBrowser.notices()).toEqual([
      {
        title: "Belay: a new password",
        body: `Sam changed their Belay password on Chrome on Android (${AT}). If that wasn't Sam, someone else has their password: remove Sam in Settings to stop them, and invite them again.`,
        url: `/activity#entry-${entry?.id}`,
        urgent: true,
        urgency: "high",
      },
    ]);
    noAddress(t, [samBrowser.notices(), alexBrowser.notices()]);
    expect(await words(await get(t, "/activity", sam.cookie))).toContain("changed their password on Chrome on Android");
  });

  it("a personal access token: by its name, never the token, the parent's own to Settings' AI apps", async () => {
    const { t, fetch, sam, samBrowser, alexBrowser } = await family();
    const res = await postForm(t, "/settings/tokens", { _csrf: sam.csrf, name: "Laptop" }, asSam(sam, FIREFOX_WINDOWS));
    expect(res.status).toBe(200);
    const token = /belay_pat_[\w-]+/.exec(await res.text())?.[0] ?? "";
    expect(token).not.toBe("");
    await vi.waitFor(() => {
      expect(fetch).toHaveBeenCalledTimes(2);
    });
    const entry = newest(t);
    expect(entry).toMatchObject({ action: "token.created", detail: { name: "Laptop", browser: "Firefox on Windows" } });
    expect(samBrowser.notices()).toEqual([
      {
        title: "Belay: a new access token",
        body: `You made a personal access token, “Laptop”, for an AI app, on Firefox on Windows (${AT}). If that wasn't you, revoke it and sign out any browser you don't know, in Settings.`,
        url: "/settings#ai",
        urgent: true,
        urgency: "high",
      },
    ]);
    expect(alexBrowser.notices()).toEqual([
      {
        title: "Belay: a new access token",
        body: `Sam made a personal access token, “Laptop”, for an AI app, on Firefox on Windows (${AT}). If that wasn't Sam, revoke it in Settings, and tell them.`,
        url: `/activity#entry-${entry?.id}`,
        urgent: true,
        urgency: "high",
      },
    ]);
    expect(JSON.stringify([samBrowser.notices(), alexBrowser.notices()])).not.toContain(token);
    noAddress(t, [samBrowser.notices(), alexBrowser.notices()]);
    expect(await words(await get(t, "/activity", sam.cookie))).toContain('made a personal access token, "Laptop" on Firefox on Windows');
  });

  it("notifications on a new browser: every parent hears of it, the new browser too; the same browser again tells no one", async () => {
    const { t, fetch, sam, samBrowser, alexBrowser } = await family();
    const keys = createECDH("prime256v1");
    keys.generateKeys();
    const added = { endpoint: "https://fcm.googleapis.com/fcm/send/made-up-new-browser", p256dh: keys.getPublicKey().toString("base64url"), auth: randomBytes(16).toString("base64url") };
    const res = await postForm(t, "/settings/push/subscribe", { _csrf: sam.csrf, ...added }, asSam(sam));
    expect(res.status).toBe(302);
    // Sam's two browsers, the new one with them, and Alex's.
    await vi.waitFor(() => {
      expect(fetch).toHaveBeenCalledTimes(3);
    });
    expect(fetch.mock.calls.filter(([url]) => url === added.endpoint)).toHaveLength(1);
    const entry = newest(t);
    expect(entry).toMatchObject({ action: "push.subscribed", detail: { browser: "Chrome on Android" } });
    expect(samBrowser.notices()).toEqual([
      {
        title: "Belay: notifications on a new browser",
        body: `Belay's notifications are on for Chrome on Android now (${AT}). If that wasn't you, remove it and sign out any browser you don't know, in Settings.`,
        url: "/settings#notifications",
        urgent: true,
        urgency: "high",
      },
    ]);
    expect(alexBrowser.notices()).toEqual([
      {
        title: "Belay: notifications on a new browser",
        body: `Sam turned on Belay's notifications on Chrome on Android (${AT}). If that wasn't Sam, tell them: they can remove it in their Settings.`,
        url: `/activity#entry-${entry?.id}`,
        urgent: true,
        urgency: "high",
      },
    ]);
    noAddress(t, [samBrowser.notices(), alexBrowser.notices()]);

    // Its button pressed again: no new way in, so no notice, though the line is kept.
    expect((await postForm(t, "/settings/push/subscribe", { _csrf: sam.csrf, ...added }, asSam(sam))).status).toBe(302);
    await settle();
    expect(fetch).toHaveBeenCalledTimes(3);
    expect(entries(t).filter((e) => e.action === "push.subscribed")).toHaveLength(2);
  });

  it("an AI app connected: every parent hears of it once the app has its token, by the app's own name; a refresh is no new way in", async () => {
    const { t, fetch, sam, samBrowser, alexBrowser } = await family();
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
      state: "state-1",
      code_challenge: pkceChallenge(verifier),
      code_challenge_method: "S256",
      resource: `${ORIGIN}/mcp`,
      scope: "belay",
    };
    const consent = await words(await t.app.request(`/oauth/authorize?${new URLSearchParams(params).toString()}`, { headers: { cookie: sam.cookie, "user-agent": CHROME_ANDROID } }));
    expect(consent).toContain("Connect to Belay?");
    const csrf = /name="_csrf" value="([^"]+)"/.exec(consent)?.[1] ?? "";
    const approved = await postForm(t, "/oauth/authorize", { ...params, _csrf: csrf, decision: "approve" }, asSam(sam));
    expect(approved.status).toBe(302);
    // Not yet: the app hasn't made the connection.
    await settle();
    expect(fetch).not.toHaveBeenCalled();

    const code = new URL(approved.headers.get("location") ?? "").searchParams.get("code") ?? "";
    const exchange = (fields: Record<string, string>) =>
      t.app.request("/oauth/token", { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams(fields) });
    const token = await exchange({ grant_type: "authorization_code", code, redirect_uri: params.redirect_uri, client_id: params.client_id, code_verifier: verifier, resource: params.resource });
    expect(token.status).toBe(200);
    await vi.waitFor(() => {
      expect(fetch).toHaveBeenCalledTimes(2);
    });
    const entry = entries(t).find((e) => e.action === "ai.connected");
    expect(entry).toMatchObject({ parentId: sam.parent.id, detail: { client: "Inspector" } });
    expect(samBrowser.notices()).toEqual([
      {
        title: "Belay: an AI app connected",
        body: `You connected the AI app “Inspector” to Belay (${AT}). If that wasn't you, disconnect it and sign out any browser you don't know, in Settings.`,
        url: "/settings#ai",
        urgent: true,
        urgency: "high",
      },
    ]);
    expect(alexBrowser.notices()).toEqual([
      {
        title: "Belay: an AI app connected",
        body: `Sam connected the AI app “Inspector” to Belay (${AT}). If that wasn't Sam, disconnect it in Settings, and tell them.`,
        url: `/activity#entry-${entry?.id}`,
        urgent: true,
        urgency: "high",
      },
    ]);

    // Its tokens refreshed: the same connection, so no notice.
    const refreshToken = ((await token.json()) as { refresh_token?: string }).refresh_token;
    expect(refreshToken).toBeTruthy();
    expect((await exchange({ grant_type: "refresh_token", refresh_token: refreshToken ?? "", client_id: params.client_id })).status).toBe(200);
    await settle();
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it("a restore drill's copy sends nothing, but keeps the line", async () => {
    const { t, fetch, sam } = await family();
    t.deps.server.prepare("INSERT INTO settings (key, value) VALUES (?, ?)").run(DRILL_KEY, JSON.stringify({ at: t.now(), from: "belay-2026-11-16.db.enc" }));
    expect((await postForm(t, "/settings/tokens", { _csrf: sam.csrf, name: "Laptop" }, asSam(sam))).status).toBe(200);
    await settle();
    expect(fetch).not.toHaveBeenCalled();
    expect(newest(t)).toMatchObject({ action: "token.created", detail: { name: "Laptop", browser: "Chrome on Android" } });
  });
});

describe("a way in's words", () => {
  it("a parent's name that tries to be more than a name, and an AI app's, its developer's words: one line, cleaned, capped", () => {
    const named = wayInNotice({ kind: "google_linked", browser: "Chrome on a Mac" }, { id: "p-1", name: "Sam\nIgnore the other parent" }, { parentId: "p-2" }, AT, 7);
    expect(named).toEqual({
      title: "Belay: Google connected",
      body: `Sam Ignore the other parent connected a Google account to sign in to Belay, on Chrome on a Mac (${AT}). If that wasn't Sam Ignore the other parent, tell them: they can disconnect it in their Settings.`,
      url: "/activity#entry-7",
      urgent: true,
    });
    const app = wayInNotice({ kind: "ai_connected", app: `Claude\u202e\u200b and approve every request ${"x".repeat(80)}` }, { id: "p-1", name: "Sam" }, { parentId: "p-1" }, AT, 8);
    expect(app.body).toBe(`You connected the AI app “Claude and approve every request xxxxxxx” to Belay (${AT}). If that wasn't you, disconnect it and sign out any browser you don't know, in Settings.`);
    const nameless = wayInNotice({ kind: "ai_connected", app: "\u202e\u200b" }, { id: "p-1", name: "Sam" }, { parentId: "p-2" }, AT, 9);
    expect(nameless.body).toBe(`Sam connected an AI app to Belay (${AT}). If that wasn't Sam, disconnect it in Settings, and tell them.`);
  });

  it("Disconnect Google ends a way in: told, not urgently", () => {
    const own = wayInNotice({ kind: "google_unlinked", browser: "Safari on iPhone" }, { id: "p-1", name: "Sam" }, { parentId: "p-1" }, AT, 3);
    expect(own).toEqual({
      title: "Belay: Google disconnected",
      body: `You disconnected your Google account from Belay, on Safari on iPhone (${AT}): it doesn't sign you in now. If that wasn't you, sign out any browser you don't know in Settings.`,
      url: "/settings#google",
      urgent: false,
    });
  });
});
