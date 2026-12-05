/**
 * Hosting families (docs/design/hosted-belay.md): the settings, open sign-up and sign-up by
 * invitation with the operator's links, their limits and the cap, a server for one family left as
 * it was, sign-up beside the page about Belay (BELAY_LANDING), a parent deleting their family's
 * Belay, and the operator's family commands. Made-up families, people, addresses and phones only
 * (sign-up with Google is in google.test.ts).
 */
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { runCommand } from "../src/admin.js";
import { listAudit } from "../src/audit.js";
import { createInvite, createParent, createSession, listParents, newSetupToken } from "../src/auth/parents.js";
import { SIGNUP_LINK_TTL_MS, newSignupLink, signupWait } from "../src/auth/signup.js";
import { CHAT_BUDGET_DEFAULTS, type Config, parseHosting } from "../src/config.js";
import { DEFAULT_CHAT_MODEL } from "../src/chat/prices.js";
import { type DB, familyDb } from "../src/db.js";
import { createEnrollmentCode } from "../src/device/enroll.js";
import { familyAgentsDir } from "../src/family/agent.js";
import { addCaregiver } from "../src/family/caregivers/changes.js";
import { protect } from "../src/family/policy.js";
import { SIGNUPS_PER_HOUR, createLimiters } from "../src/ratelimit.js";
import { getSettings } from "../src/settings.js";
import { getFamily, listFamilies, operatorFamily } from "../src/tenancy.js";
import { structureProblems } from "./html.js";
import { ORIGIN, PASSWORD, device, enrollPhone, get, post, postForm, signIn, testServer, type TestServer } from "./helpers.js";

const CHROME = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Safari/537.36";
const HOUR = 3_600_000;

/** A made-up operator, with a privacy policy and terms at made-up addresses. */
const HOSTING: Partial<Config> = {
  operator: "the Quill family",
  privacyUrl: "https://example.org/belay/privacy",
  termsUrl: "https://example.org/belay/terms",
};

/** A server that hosts families, its operator's family set up with Wren as its parent (unless `setUp` is false). */
async function hosted(opts: { signup?: "open" | "invite"; maxFamilies?: number; setUp?: boolean; agentsDir?: string } = {}) {
  const t = testServer({
    config: { ...HOSTING, signup: opts.signup ?? "open", maxFamilies: opts.maxFamilies ?? null, ...(opts.agentsDir ? { agentsDir: opts.agentsDir } : {}) },
  });
  const wren = opts.setUp === false ? null : await signIn(t, "wren", "Wren");
  return { t, wren };
}

/** A visitor's browser: its cookies, and its address. */
function visitor(t: TestServer, address = "203.0.113.60") {
  const cookies = new Map<string, string>();
  const take = (res: Response) => {
    for (const line of res.headers.getSetCookie()) {
      const [pair = ""] = line.split(";");
      const name = pair.slice(0, pair.indexOf("=")).trim();
      const value = pair.slice(pair.indexOf("=") + 1).trim();
      if (!value || /max-age=0/i.test(line)) cookies.delete(name);
      else cookies.set(name, value);
    }
    return res;
  };
  const headers = (more: Record<string, string> = {}) => {
    const cookie = [...cookies].map(([k, v]) => `${k}=${v}`).join("; ");
    return { "user-agent": CHROME, "x-forwarded-for": address, ...(cookie ? { cookie } : {}), ...more };
  };
  return {
    cookies,
    get: async (path: string) => take(await t.app.request(path, { headers: headers() })),
    post: async (path: string, fields: Record<string, string>) =>
      take(await t.app.request(path, { method: "POST", headers: headers({ "content-type": "application/x-www-form-urlencoded", origin: ORIGIN }), body: new URLSearchParams(fields) })),
  };
}
type Visitor = ReturnType<typeof visitor>;

/** Robin's sign-up form, filled in. */
const ROBIN = { name: "Robin", username: "robin", password: PASSWORD, repeat: PASSWORD, timezone: "America/Chicago" };

/** A page's words, with Hono's entities read back ("didn&#39;t" is "didn't"). */
const words = async (res: Response) =>
  (await res.text()).replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");

const count = (t: TestServer, table: string) => (t.deps.server.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get() as { n: number }).n;
const familyIds = (t: TestServer) => listFamilies(t.deps.server).map((f) => f.id);

/** Every row of a family, in every table that has a family_id. */
function rowsOf(t: TestServer, familyId: string): Record<string, number> {
  const tables = t.deps.server
    .prepare<[], { name: string }>("SELECT m.name FROM sqlite_master m WHERE m.type = 'table' AND EXISTS (SELECT 1 FROM pragma_table_info(m.name) c WHERE c.name = 'family_id') ORDER BY m.name")
    .all();
  return Object.fromEntries(tables.map(({ name }) => [name, (t.deps.server.prepare(`SELECT COUNT(*) AS n FROM "${name}" WHERE family_id = ?`).get(familyId) as { n: number }).n]));
}

async function cli(t: TestServer, argv: string[], io: { interactive?: boolean; readLine?: (prompt: string) => Promise<string> } = {}) {
  const out: string[] = [];
  const err: string[] = [];
  const code = await runCommand(argv, {
    server: t.deps.server,
    config: t.deps.config,
    now: t.now(),
    out: (line) => out.push(line),
    err: (line) => err.push(line),
    readSecret: () => Promise.resolve(""),
    interactive: io.interactive ?? false,
    ...(io.readLine ? { readLine: io.readLine } : {}),
  });
  return { code, out: out.join("\n"), err: err.join("\n") };
}

/** Signs Robin's family up from `b`, and the new family's id. */
async function signUpRobin(t: TestServer, b: Visitor, fields: Record<string, string> = ROBIN, path = "/signup") {
  const before = new Set(familyIds(t));
  const res = await b.post(path, fields);
  expect(res.status, await res.clone().text()).toBe(302);
  expect(res.headers.get("location")).toBe("/");
  const made = familyIds(t).find((id) => !before.has(id));
  if (!made) throw new Error("no family was made");
  return made;
}

describe("the hosting settings", () => {
  const read = (env: Record<string, string>) => {
    const warnings: string[] = [];
    return { ...parseHosting(env, (m) => warnings.push(m)), warnings };
  };
  const all = { BELAY_OPERATOR: "the Quill family", BELAY_PRIVACY_URL: "https://example.org/belay/privacy", BELAY_TERMS_URL: "https://example.org/belay/terms" };

  it("leave sign-up closed unless BELAY_SIGNUP says open or invite", () => {
    expect(read({})).toEqual({ signup: "closed", maxFamilies: null, operator: null, privacyUrl: null, termsUrl: null, warnings: [] });
    expect(read({ BELAY_SIGNUP: "closed" })).toMatchObject({ signup: "closed", warnings: [] });
    expect(read({ BELAY_SIGNUP: " Closed ", ...all })).toMatchObject({ signup: "closed", operator: "the Quill family", warnings: [] });
    expect(read({ BELAY_SIGNUP: "open", ...all, BELAY_MAX_FAMILIES: "10" })).toEqual({
      signup: "open",
      maxFamilies: 10,
      operator: "the Quill family",
      privacyUrl: "https://example.org/belay/privacy",
      termsUrl: "https://example.org/belay/terms",
      warnings: [],
    });
    expect(read({ BELAY_SIGNUP: "INVITE", ...all })).toMatchObject({ signup: "invite", maxFamilies: null, warnings: [] });
  });

  it("keep it closed, and say why, with anything set wrong: the server still runs for its families", () => {
    const yes = read({ BELAY_SIGNUP: "yes", ...all });
    expect(yes).toMatchObject({ signup: "closed" });
    expect(yes.warnings).toEqual(["Sign-up is closed. BELAY_SIGNUP must be open, invite or closed, not: yes."]);
    const bare = read({ BELAY_SIGNUP: "open" });
    expect(bare).toMatchObject({ signup: "closed" });
    expect(bare.warnings[0]).toContain("BELAY_SIGNUP=open needs BELAY_OPERATOR, BELAY_PRIVACY_URL, BELAY_TERMS_URL too");
    expect(read({ BELAY_SIGNUP: "invite", ...all, BELAY_TERMS_URL: "" }).warnings[0]).toContain("needs BELAY_TERMS_URL too");
    const plain = read({ BELAY_SIGNUP: "open", ...all, BELAY_PRIVACY_URL: "http://example.org/belay/privacy" });
    expect(plain).toMatchObject({ signup: "closed", privacyUrl: null });
    expect(plain.warnings[0]).toContain("BELAY_PRIVACY_URL must be an https address");
    expect(read({ BELAY_SIGNUP: "open", ...all, BELAY_TERMS_URL: "https://someone:secret@example.org/terms" })).toMatchObject({ signup: "closed", termsUrl: null });
    const cap = read({ BELAY_SIGNUP: "open", ...all, BELAY_MAX_FAMILIES: "ten" });
    expect(cap).toMatchObject({ signup: "closed", maxFamilies: null });
    expect(cap.warnings[0]).toContain("BELAY_MAX_FAMILIES must be a whole number of families, like 10, not: ten");
    expect(read({ BELAY_SIGNUP: "open", ...all, BELAY_MAX_FAMILIES: "0" }).signup).toBe("closed");
    const lines = read({ BELAY_SIGNUP: "open", ...all, BELAY_OPERATOR: "the Quill\nfamily" });
    expect(lines).toMatchObject({ signup: "closed", operator: null });
    expect(lines.warnings[0]).toContain("BELAY_OPERATOR must be a name on one line");
    expect(read({ BELAY_SIGNUP: "open", ...all, BELAY_OPERATOR: "x".repeat(81) }).signup).toBe("closed");
    // Closed anyway, a setting set wrong is still said.
    expect(read({ BELAY_MAX_FAMILIES: "-1" }).warnings).toEqual(["Sign-up is closed. BELAY_MAX_FAMILIES must be a whole number of families, like 10, not: -1."]);
  });
});

describe("a server for one family (sign-up closed, the default)", () => {
  it("is today's server: no landing page, no sign-up paths, no family made", async () => {
    const t = testServer();
    const sam = await signIn(t);
    expect(t.deps.config.signup).toBe("closed");
    const b = visitor(t);
    expect((await b.get("/")).headers.get("location")).toBe("/login?next=%2F");
    expect((await b.get("/signup")).headers.get("location")).toBe("/login?next=%2Fsignup");
    expect((await b.get("/signup/made-up-link")).headers.get("location")).toBe("/login?next=%2Fsignup%2Fmade-up-link");
    expect((await b.post("/signup", ROBIN)).status).toBe(401);
    expect((await b.post(`/signup/${newSignupLink(t.deps.server, t.now())}`, ROBIN)).status).toBe(401);
    expect(familyIds(t)).toEqual([t.db.familyId]);
    const login = await words(await b.get("/login"));
    expect(login).not.toContain("Start your family's Belay");
    expect(login).not.toContain("Privacy policy");
    expect(await words(await get(t, "/settings", sam.cookie))).not.toContain("Privacy policy");
    // signup-link says why not.
    const link = await cli(t, ["signup-link"]);
    expect(link.code).toBe(1);
    expect(link.err).toContain("Sign-up is closed on this server");
  });

  it("links a privacy policy and terms in every page's footer when they're set", async () => {
    const t = testServer({ config: HOSTING });
    const sam = await signIn(t);
    for (const html of [await words(await get(t, "/login")), await words(await get(t, "/settings", sam.cookie)), await words(await get(t, "/care/login"))]) {
      expect(html).toContain('<a href="https://example.org/belay/privacy">Privacy policy</a>');
      expect(html).toContain('<a href="https://example.org/belay/terms">Terms</a>');
    }
  });
});

describe("the policies for belaykids.com", () => {
  it("lets a visitor read both documents before creating an account, and leaves other installations' routes alone", async () => {
    const publicUrl = "https://belaykids.com";
    const t = testServer({ config: { ...HOSTING, publicUrl, privacyUrl: `${publicUrl}/privacy`, termsUrl: `${publicUrl}/terms`, signup: "open", landing: true } });
    await signIn(t, "wren", "Wren");
    const signup = await words(await get(t, "/signup"));
    expect(signup).toMatch(/new phones share a GPS location every 30 minutes, day and night/i);
    expect(signup).toMatch(/seven days by default/i);
    expect(signup).toContain("Location and help");
    const privacy = await words(await get(t, "/privacy"));
    expect(privacy).toMatch(/location history starts when a new phone enrolls/i);
    const elsewhere = testServer({ config: HOSTING });
    for (const [path, title] of [["/privacy", "Privacy policy"], ["/terms", "Terms of use"]] as const) {
      expect(signup).toContain(`href="${publicUrl}${path}"`);
      const res = await get(t, path);
      expect(res.status).toBe(200);
      const html = await res.text();
      expect(html).toContain(`<title>${title} · Belay</title>`);
      expect(html).toContain('<a href="/">Back to Belay</a>');
      expect(structureProblems(html)).toEqual([]);
      expect(res.headers.get("set-cookie")).toBeNull();
      const other = await get(elsewhere, path);
      expect(other.headers.get("location")).toBe(`/login?next=${encodeURIComponent(path)}`);
    }
  });
});

describe("open sign-up", () => {
  it("the sign-up page identifies the host, links the privacy policy and terms, then shows the form", async () => {
    const { t } = await hosted();
    const res = await visitor(t).get("/");
    expect(res.status).toBe(200);
    const html = await words(res);
    expect(html).toContain("<h1>Belay</h1>");
    // BELAY_OPERATOR is "the Quill family": a capital where it starts a sentence, as written in one.
    expect(html).toContain("<strong>The Quill family</strong> hosts this service and stores your family's account and phone records.");
    expect(html).toContain('By signing up, you agree to the <a href="https://example.org/belay/privacy">privacy policy</a> and <a href="https://example.org/belay/terms">terms</a>.');
    expect(html).toContain("run a server of your own");
    expect(html).toContain("If you connect an AI app, it can read phone status and rules");
    expect(html).not.toContain("Vercel's AI Gateway");
    // The two ways to sign up: here, without a Google client, only the password.
    expect(html).toContain('<form class="stack card" method="post" action="/signup">');
    expect(html).not.toContain("Google");
    // Who runs the server comes before the form.
    expect(html.indexOf("hosts this service")).toBeLessThan(html.indexOf('action="/signup"'));
    expect(html).toContain('<a href="/login">Sign in</a>');
    expect(await words(await visitor(t).get("/login"))).toContain('<a href="/">Start your family\'s Belay</a>');
  });

  it("explains optional chat processing before sign-up when this server offers chat", async () => {
    const chat = { apiKey: "made-up-key", model: DEFAULT_CHAT_MODEL, budgets: { ...CHAT_BUDGET_DEFAULTS } };
    const t = testServer({ config: { ...HOSTING, signup: "open", chat } });
    await signIn(t, "wren", "Wren");
    const html = await words(await get(t, "/"));
    const disclosure = "After you consent, it sends your messages and the family data it reads to a model provider through Vercel's AI Gateway.";
    expect(html).toContain(disclosure);
    expect(html).toContain("The same AI access settings apply.");
    expect(html.indexOf(disclosure)).toBeLessThan(html.indexOf('action="/signup"'));
  });

  it("makes a family with its first parent, its Off belay stage and timezone, signs them in, and opens Getting started", async () => {
    const { t, wren } = await hosted();
    const b = visitor(t);
    const robinFamily = await signUpRobin(t, b);
    expect(getFamily(t.deps.server, robinFamily)).toMatchObject({ how: "signup", operator: false, disabledAt: null, createdAt: t.now() });
    const db = familyDb(t.deps.server, robinFamily);
    expect(db.prepare("SELECT name, username, has_password FROM parents WHERE parents.family_id = @family").all()).toEqual([{ name: "Robin", username: "robin", has_password: 1 }]);
    expect(db.prepare("SELECT id, number, off_belay FROM stages WHERE stages.family_id = @family").all()).toEqual([{ id: "off-belay", number: 1, off_belay: 1 }]);
    expect(getSettings(db).timezone).toBe("America/Chicago");
    // Signed in, on the new family's Phones page: Getting started, and none of the Quill family's.
    const phones = await words(await b.get("/"));
    expect(phones).toContain("Getting started");
    expect(phones).toContain("Sign out Robin");
    expect(phones).not.toContain("Wren");
    // The server's backups and health are the operator's: on their family's Phones page only.
    expect(phones).not.toContain("This server");
    expect(await words(await get(t, "/", wren?.cookie))).toContain("<h2>This server</h2>");
    expect(listAudit(db, { limit: 5, includeReads: false })).toMatchObject([{ action: "parent.setup", detail: { browser: "Chrome on Linux" } }]);
    expect(t.logs).toContain("A family signed up: 2 families now.");
    // Robin's password signs in, into Robin's family only.
    const login = await postForm(t, "/login", { username: "robin", password: PASSWORD });
    expect(login.status).toBe(302);
    // Nothing of the operator's family changed; Wren still signs in to it.
    expect(rowsOf(t, t.db.familyId).parents).toBe(1);
    expect(await words(await get(t, "/", wren?.cookie))).toContain("Sign out Wren");
    // A parent signed in gets their Phones page at /, not the landing page.
    expect(await words(await get(t, "/", wren?.cookie))).not.toContain("Start your family's Belay");
  });

  it("lets an invited parent manage their existing family's phone when the server is full", async () => {
    const { t } = await hosted({ maxFamilies: 2 });
    const otherPhone = await enrollPhone(t, "Kit's phone");
    const robin = visitor(t);
    const db = familyDb(t.deps.server, await signUpRobin(t, robin));
    const phone = await enrollIn(t, db, "Sky's phone", listParents(db)[0]!.id);
    const settings = await words(await robin.get("/settings"));
    expect(settings).toContain("Each parent can manage every phone in this family");
    const invite = await words(await robin.post("/settings/invite", { _csrf: csrfOf(settings) }));
    const path = /\/invite\/[A-Za-z0-9_-]{43}/.exec(invite)?.[0];
    if (!path) throw new Error("Missing parent invite");

    const jules = visitor(t, "203.0.113.65");
    expect((await jules.post(path, { name: "Jules", username: "jules", password: PASSWORD, repeat: PASSWORD })).status).toBe(302);
    const phones = await words(await jules.get("/"));
    expect(phones).toContain("Sky's phone");
    expect(phones).not.toContain("Kit's phone");
    const form = { _csrf: csrfOf(phones), minutes: "30" };
    expect((await jules.post(`/devices/${phone.deviceId}/pause`, form)).status).toBe(302);
    expect(listAudit(db, { limit: 5, includeReads: false })).toContainEqual(expect.objectContaining({ action: "phone.paused", parentName: "Jules", deviceId: phone.deviceId }));
    expect((await jules.post(`/devices/${otherPhone.deviceId}/pause`, form)).status).toBe(404);
    expect(familyIds(t)).toHaveLength(2);
  });

  it("keeps the second invite usable when two families' new parents choose the same username together", async () => {
    const { t } = await hosted();
    const robinFamily = familyDb(t.deps.server, await signUpRobin(t, visitor(t)));
    const invites = [t.db, robinFamily].map((db) => {
      const token = createInvite(db, t.now(), listParents(db)[0]!.id);
      return { browser: visitor(t), path: `/invite/${token}` };
    });
    const fields = { name: "Jules", username: "jules", password: PASSWORD, repeat: PASSWORD };
    const results = await Promise.all(invites.map(({ browser, path }) => browser.post(path, fields)));
    expect(results.map((res) => res.status).sort()).toEqual([302, 400]);
    const retry = results.findIndex((res) => res.status === 400);
    expect(await words(results[retry]!)).toContain("That username is taken");
    const { browser, path } = invites[retry]!;
    expect((await browser.post(path, { ...fields, username: "jules2" })).status).toBe(302);
    expect(listParents(t.db)).toHaveLength(2);
    expect(listParents(robinFamily)).toHaveLength(2);
  });

  it("checks the form as the setup page does, and a username is the whole server's", async () => {
    const { t } = await hosted();
    const b = visitor(t);
    const tries: [Record<string, string>, string][] = [
      [{ ...ROBIN, name: "" }, "Enter your name."],
      [{ ...ROBIN, username: "robin smith" }, "Use 1 to 64 letters, digits"],
      [{ ...ROBIN, username: "WREN" }, "That username is taken. Choose another."],
      [{ ...ROBIN, repeat: "something else entirely" }, "The two passwords don't match."],
      [{ ...ROBIN, password: "too short", repeat: "too short" }, "Use at least 15 characters"],
      [{ ...ROBIN, timezone: "Mars/Olympus_Mons" }, "Pick a timezone from the list"],
    ];
    for (const [fields, problem] of tries) {
      const res = await b.post("/signup", fields);
      expect(res.status).toBe(400);
      const html = await words(res);
      expect(html).toContain(problem);
      // What they typed stays, but the password.
      expect(html).toContain(`value="${fields.username ?? ""}"`);
      expect(html).not.toContain(PASSWORD);
    }
    expect(familyIds(t)).toHaveLength(1);
    // None of those counted against the limits.
    expect(t.deps.limits.signupsServer.remaining("server")).toBe(SIGNUPS_PER_HOUR.server);
  });

  it("says a username is taken only so often from one address: each counts as a wrong sign-in", async () => {
    const { t } = await hosted();
    const b = visitor(t, "203.0.113.70");
    for (let i = 0; i < 10; i++) expect((await b.post("/signup", { ...ROBIN, username: "wren" })).status).toBe(400);
    const limited = await b.post("/signup", { ...ROBIN, username: "wren" });
    expect(limited.status).toBe(429);
    expect(Number(limited.headers.get("retry-after"))).toBeGreaterThan(0);
    expect(await words(limited)).toContain("Too many tries. Wait 15 minutes, then try again.");
    // From there, nothing more for now, a free username or a sign-in; from another address, as before.
    expect((await b.post("/signup", ROBIN)).status).toBe(429);
    expect((await b.post("/login", { username: "wren", password: PASSWORD })).status).toBe(429);
    await signUpRobin(t, visitor(t, "203.0.113.71"));
    t.advance(15 * 60_000);
    await signUpRobin(t, b, { ...ROBIN, username: "robin2" });
  });

  it("an invite, or a caregiver's link, of a family of one's own says a username is taken only so often from one address too", async () => {
    const { t, wren } = await hosted();
    if (!wren) throw new Error("no operator");
    // Wren's family has a caregiver who joined as nana.
    const kit = await enrollPhone(t, "Kit's phone");
    const can = { status: true, pause: false, help: false, locate: false };
    const nana = addCaregiver({ db: t.db, now: t.now() }, { name: "Nana", phones: [kit.deviceId], can, endsAt: t.now() + 2 * HOUR }, { kind: "parent", parentId: wren.parent.id });
    expect((await postForm(t, `/care/join/${nana.link}`, { username: "nana", password: PASSWORD, repeat: PASSWORD })).status).toBe(302);
    // Someone signs a family up, and makes an invite and a caregiver's link of their own.
    const b = visitor(t, "203.0.113.72");
    const robin = familyDb(t.deps.server, await signUpRobin(t, b));
    const robinId = robin.prepare<[], { id: string }>("SELECT id FROM parents WHERE parents.family_id = @family").get()?.id ?? "";
    const invite = createInvite(robin, t.now(), robinId);
    const { code } = createEnrollmentCode(robin, t.now(), { deviceName: "Robin's phone", createdBy: robinId });
    const enrolled = (await (await post(t, "/api/v1/enroll", { code, device: device() })).json()) as { device_id: string };
    const coach = addCaregiver({ db: robin, now: t.now() }, { name: "Coach", phones: [enrolled.device_id], can, endsAt: t.now() + 2 * HOUR }, { kind: "parent", parentId: robinId });
    const asParent = (username: string) => b.post(`/invite/${invite}`, { name: "Pat", username, password: PASSWORD, repeat: PASSWORD });
    const asCaregiver = (username: string) => b.post(`/care/join/${coach.link}`, { username, password: PASSWORD, repeat: PASSWORD });

    // Each "taken" counts as a wrong sign-in from the address, as on sign-up's form.
    for (let i = 0; i < 5; i++) expect(await words(await asParent("wren"))).toContain("That username is taken.");
    for (let i = 0; i < 5; i++) expect(await words(await asCaregiver("nana"))).toContain("Another caregiver has that username.");
    const limited = await asParent("wren");
    expect(limited.status).toBe(429);
    expect(Number(limited.headers.get("retry-after"))).toBeGreaterThan(0);
    expect(await words(limited)).toContain("Too many tries. Wait 15 minutes, then try again.");
    expect((await asCaregiver("nana")).status).toBe(429);
    expect((await b.post("/login", { username: "wren", password: PASSWORD })).status).toBe(429);
    // Neither was used up: 15 minutes on, each works with a free username.
    t.advance(15 * 60_000);
    expect((await asParent("pat")).status).toBe(302);
    expect((await asCaregiver("coach")).status).toBe(302);
  });

  it("limits sign-ups: 3 an hour from one address, 20 an hour on the whole server", async () => {
    const { t } = await hosted();
    const b = visitor(t, "203.0.113.61");
    for (const n of [1, 2, 3]) await signUpRobin(t, b, { ...ROBIN, username: `robin${n}` });
    const fourth = await b.post("/signup", { ...ROBIN, username: "robin4" });
    expect(fourth.status).toBe(429);
    expect(Number(fourth.headers.get("retry-after"))).toBe(3600);
    expect(await words(fourth)).toContain("Too many families signed up from here, or on this server, in the last hour. Try again in 60 minutes.");
    expect(familyIds(t)).toHaveLength(4);
    // Another address may; an hour on, this one may again.
    await signUpRobin(t, visitor(t, "203.0.113.62"), { ...ROBIN, username: "robin5" });
    t.advance(HOUR);
    await signUpRobin(t, b, { ...ROBIN, username: "robin6" });
    // From anywhere, 20 an hour: as if the rest of this hour's came from other addresses.
    t.deps.limits.signupsServer.hit("server", t.deps.limits.signupsServer.remaining("server"));
    expect(t.deps.limits.signupsServer.remaining("server")).toBe(0);
    const anywhere = await visitor(t, "203.0.113.63").post("/signup", { ...ROBIN, username: "robin7" });
    expect(anywhere.status).toBe(429);
    expect(familyIds(t)).toHaveLength(6);
  });

  it("counts a sign-up per address and on the whole server, and only asks without counting", () => {
    let now = 0;
    const limits = createLimiters(() => now);
    expect(signupWait(limits, "203.0.113.64", false)).toBeNull();
    expect(limits.signupsPerClient.remaining("203.0.113.64")).toBe(3);
    for (let i = 0; i < 3; i++) expect(signupWait(limits, "203.0.113.64", true)).toBeNull();
    expect(signupWait(limits, "203.0.113.64", false)).toBe(3600);
    for (let i = 0; i < 17; i++) expect(signupWait(limits, `198.51.100.${i}`, true)).toBeNull();
    expect(signupWait(limits, "198.51.100.200", true)).toBe(3600);
    now += HOUR;
    expect(signupWait(limits, "198.51.100.200", true)).toBeNull();
  });

  it("stops at BELAY_MAX_FAMILIES, the operator's own counted, says so, and logs it once a day", async () => {
    const { t } = await hosted({ maxFamilies: 2 });
    await signUpRobin(t, visitor(t, "203.0.113.65"));
    const full = await visitor(t, "203.0.113.66").post("/signup", { ...ROBIN, username: "jules", name: "Jules" });
    expect(full.status).toBe(503);
    const html = await words(full);
    expect(html).toContain("This server has as many families as the Quill family can take right now, so sign-up is closed.");
    expect(html).not.toContain('action="/signup"');
    expect(familyIds(t)).toHaveLength(2);
    // Refused before anything's counted.
    expect(t.deps.limits.signupsPerClient.remaining("203.0.113.66")).toBe(SIGNUPS_PER_HOUR.perAddress);
    const fullLine = "Sign-up is full: the server has 2 families, and BELAY_MAX_FAMILIES is 2. Raise it to let more families sign up.";
    expect(t.logs.filter((l) => l === fullLine)).toHaveLength(1);
    // The landing page says so too; the log, once a day.
    expect(await words(await visitor(t).get("/"))).toContain("so sign-up is closed");
    expect(t.logs.filter((l) => l === fullLine)).toHaveLength(1);
    t.advance(24 * HOUR);
    await visitor(t).get("/");
    expect(t.logs.filter((l) => l === fullLine)).toHaveLength(2);
  });

  it("waits for the operator's own family: the setup link comes first", async () => {
    const { t } = await hosted({ setUp: false });
    const landing = await words(await visitor(t).get("/"));
    expect(landing).toContain("Sign-up opens once the Quill family has set this server up.");
    expect(landing).not.toContain('action="/signup"');
    expect((await visitor(t).post("/signup", ROBIN)).status).toBe(503);
    expect(familyIds(t)).toEqual([t.db.familyId]);
    expect(count(t, "parents")).toBe(0);
    // The setup link makes the operator's parent, in the operator's family; then sign-up opens.
    const token = newSetupToken(t.deps.server, t.now());
    const setup = await postForm(t, "/setup", { token, name: "Wren", username: "wren", password: PASSWORD, repeat: PASSWORD, timezone: "America/New_York" });
    expect(setup.status).toBe(302);
    expect(operatorFamily(t.deps.server)?.id).toBe(t.db.familyId);
    expect(rowsOf(t, t.db.familyId).parents).toBe(1);
    await signUpRobin(t, visitor(t));
    // The setup link is for the operator's family only: once it has a parent, it doesn't work.
    expect((await get(t, `/setup?token=${newSetupToken(t.deps.server, t.now())}`)).headers.get("location")).toBe("/login");
  });
});

describe("sign-up by invitation", () => {
  it("the landing page has no form; an operator's link starts one family, once, for 7 days", async () => {
    const { t } = await hosted({ signup: "invite" });
    const landing = await words(await visitor(t).get("/"));
    expect(landing).toContain("Sign-up on this server is by invitation: ask the Quill family for a sign-up link.");
    expect(landing).not.toContain('action="/signup"');
    expect((await visitor(t).post("/signup", ROBIN)).status).toBe(403);
    expect(familyIds(t)).toHaveLength(1);

    const made = await cli(t, ["signup-link"]);
    expect(made.code).toBe(0);
    const url = made.out.split("\n")[0] ?? "";
    expect(url).toMatch(/^https:\/\/belay\.example\.org\/signup\/[A-Za-z0-9_-]{43}$/);
    expect(made.out).toContain("It works once, for 7 days, to start one new family.");
    const path = new URL(url).pathname;
    const token = path.split("/")[2] ?? "";
    // The server keeps its hash only.
    expect(JSON.stringify(t.deps.server.prepare("SELECT * FROM signup_links").all())).not.toContain(token);
    const b = visitor(t);
    const page = await words(await b.get(path));
    expect(page).toContain(`action="${path}"`);
    expect(page).toContain("hosts this service and stores your family's account and phone records.");
    const robinFamily = await signUpRobin(t, b, ROBIN, path);
    expect(getFamily(t.deps.server, robinFamily)?.how).toBe("signup");
    expect(t.logs).toContain("A family signed up, with a sign-up link: 2 families now.");
    // Once.
    expect(count(t, "signup_links")).toBe(0);
    const again = await visitor(t, "203.0.113.67").get(path);
    expect(again.status).toBe(400);
    expect(await words(again)).toContain("This sign-up link doesn't work");
    expect((await visitor(t, "203.0.113.67").post(path, { ...ROBIN, username: "jules" })).status).toBe(400);
    // For 7 days.
    const later = newSignupLink(t.deps.server, t.now());
    t.advance(SIGNUP_LINK_TTL_MS);
    expect((await visitor(t, "203.0.113.68").get(`/signup/${later}`)).status).toBe(400);
    expect((await visitor(t, "203.0.113.68").post(`/signup/${later}`, { ...ROBIN, username: "jules" })).status).toBe(400);
    expect(familyIds(t)).toHaveLength(2);
  });

  it("a form with a problem doesn't use the link up, and a username taken meanwhile doesn't either", async () => {
    const { t } = await hosted({ signup: "invite" });
    const token = newSignupLink(t.deps.server, t.now());
    const b = visitor(t);
    const short = await b.post(`/signup/${token}`, { ...ROBIN, password: "too short", repeat: "too short" });
    expect(short.status).toBe(400);
    // The page with the problem posts to the link again.
    expect(await words(short)).toContain(`action="/signup/${token}"`);
    expect((await b.post(`/signup/${token}`, { ...ROBIN, username: "wren" })).status).toBe(400);
    expect(count(t, "signup_links")).toBe(1);
    await signUpRobin(t, b, ROBIN, `/signup/${token}`);
    expect(count(t, "signup_links")).toBe(0);
  });

  it("signup-link waits for the server's own family, and takes no --family", async () => {
    const { t } = await hosted({ signup: "invite", setUp: false });
    const early = await cli(t, ["signup-link"]);
    expect(early.code).toBe(1);
    expect(early.err).toContain("Set up the server's own family first, with setup-link");
    await signIn(t, "wren", "Wren");
    expect((await cli(t, ["signup-link", "--family", t.db.familyId])).code).toBe(1);
    expect((await cli(t, ["signup-link"])).code).toBe(0);
  });
});

describe("sign-up beside the page about Belay (BELAY_LANDING)", () => {
  /** Every way the two settings go together. */
  const SETUPS = [
    { signup: "closed", landing: false },
    { signup: "open", landing: false },
    { signup: "invite", landing: false },
    { signup: "closed", landing: true },
    { signup: "open", landing: true },
    { signup: "invite", landing: true },
  ] as const;

  it.each(SETUPS)("sign-up $signup, page about Belay $landing: what / and /signup are, for a visitor and for a parent", async ({ signup, landing }) => {
    const t = testServer({ config: { ...HOSTING, signup, landing } });
    const wren = await signIn(t, "wren", "Wren");
    const b = visitor(t);
    const home = await b.get("/");
    const signupPage = await b.get("/signup");
    const login = await words(await b.get("/login"));
    // A parent signed in has their Phones page at /, however it's set.
    expect(await words(await get(t, "/", wren.cookie))).toContain("Sign out Wren");
    const hosting = signup !== "closed";
    if (landing) {
      // The page about Belay, whatever sign-up is; its main buttons go where there's something.
      expect(home.status).toBe(200);
      const html = await words(home);
      expect(html).toContain('id="hero-title"');
      expect(html).not.toContain('method="post"');
      const main = {
        open: '<a class="bl-btn bl-btn-primary" href="/signup">Create a family account</a>',
        invite: '<a class="bl-btn bl-btn-primary" href="/signup">How to join</a>',
        closed: '<a class="bl-btn bl-btn-primary" href="/login">Parent sign-in</a>',
      }[signup];
      expect(html.split(main)).toHaveLength(3);
      expect(html.includes('href="/signup"')).toBe(hosting);
      expect(html).toContain('href="/login">Sign in</a>');
      expect(html).toContain('<a href="https://example.org/belay/privacy">Privacy policy</a>');
      expect(html).toContain('<a href="https://example.org/belay/terms">Terms</a>');
      // Show who can join, and where to find the hosting policy and terms.
      const note = {
        closed: "New family sign-ups are closed here. If your family already has an account, you can sign in.",
        open: '<a href="#setup">What you’ll need to set up a phone</a>',
        invite: "Ask the Quill family for a link to start a new family.",
      }[signup];
      expect(html).toContain(`<p class="ld-note">${note}</p>`);
      expect(html.indexOf(note)).toBeGreaterThan(html.indexOf(main));
    }
    if (!hosting) {
      // A server for one family: no sign-up anywhere, with or without the page.
      if (!landing) expect(home.headers.get("location")).toBe("/login?next=%2F");
      expect(signupPage.headers.get("location")).toBe("/login?next=%2Fsignup");
      expect(login).not.toContain("Start your family's Belay");
      return;
    }
    const here = landing ? "/signup" : "/";
    // Sign-up's page: at /signup beside the page about Belay, else at / as before.
    const page = await words(landing ? signupPage : home);
    expect(page).toContain("<strong>The Quill family</strong> hosts this service and stores your family's account and phone records.");
    expect(page.indexOf("hosts this service")).toBeLessThan(page.indexOf("Start your family's Belay"));
    if (signup === "open") expect(page).toContain('<form class="stack card" method="post" action="/signup">');
    else expect(page).toContain("Sign-up on this server is by invitation: ask the Quill family for a sign-up link.");
    if (!landing) expect(signupPage.headers.get("location")).toBe("/");
    expect(login).toContain(`<a href="${here}">Start your family's Belay</a>`);
    // A parent signed in who opens sign-up goes to their Phones page.
    const signedIn = await get(t, "/signup", wren.cookie);
    expect(signedIn.status).toBe(302);
    expect(signedIn.headers.get("location")).toBe("/");
  });

  it("with the page about Belay, signing up at /signup works as before: the same form and target, its problems shown there", async () => {
    const t = testServer({ config: { ...HOSTING, signup: "open", landing: true } });
    await signIn(t, "wren", "Wren");
    const b = visitor(t);
    const wrong = await b.post("/signup", { ...ROBIN, repeat: "not the same password at all" });
    expect(wrong.status).toBe(400);
    const again = await words(wrong);
    expect(again).toContain("hosts this service and stores your family's account and phone records.");
    expect(again).toContain('<form class="stack card" method="post" action="/signup">');
    expect(again).toContain('value="Robin"');
    const robinFamily = await signUpRobin(t, b);
    expect(getFamily(t.deps.server, robinFamily)?.how).toBe("signup");
    // Signed in now: / is Robin's Phones page, with Getting started, not the page about Belay.
    const phones = await words(await b.get("/"));
    expect(phones).toContain("Getting started");
    expect(phones).not.toContain('id="hero-title"');
    // Signed out, the page about Belay is back at /.
    expect((await b.post("/logout", { _csrf: csrfOf(phones) })).status).toBe(302);
    expect(await words(await b.get("/"))).toContain('id="hero-title"');
  });

  it("with the page about Belay, an operator's link still opens its own sign-up page, and the page says sign-up is by invitation", async () => {
    const t = testServer({ config: { ...HOSTING, signup: "invite", landing: true } });
    await signIn(t, "wren", "Wren");
    const about = await words(await visitor(t).get("/"));
    expect(about).toContain("Ask the Quill family for a link to start a new family.");
    const token = newSignupLink(t.deps.server, t.now());
    const page = await words(await visitor(t).get(`/signup/${token}`));
    expect(page).toContain(`<form class="stack card" method="post" action="/signup/${token}">`);
    const robinFamily = await signUpRobin(t, visitor(t, "203.0.113.61"), ROBIN, `/signup/${token}`);
    expect(getFamily(t.deps.server, robinFamily)?.how).toBe("signup");
  });

  it("the page about Belay says so when the server is full or not set up yet, with no sign-up button: there's no sign-up behind one", async () => {
    const full = testServer({ config: { ...HOSTING, signup: "open", landing: true, maxFamilies: 1 } });
    await signIn(full, "wren", "Wren");
    const about = await words(await visitor(full).get("/"));
    expect(about).toContain("This server is full. Families with an account can still sign in.");
    expect(about.split('<a class="bl-btn bl-btn-primary" href="/login">Parent sign-in</a>')).toHaveLength(3);
    expect(about).not.toContain('href="/signup"');
    // The sign-up page, for anyone who finds it, says the same.
    expect(await words(await visitor(full).get("/signup"))).toContain("This server has as many families as the Quill family can take right now");
    const early = testServer({ config: { ...HOSTING, signup: "invite", landing: true } });
    const waiting = await words(await visitor(early).get("/"));
    expect(waiting).toContain("This server is still being set up by the Quill family.");
    expect(waiting.split('<a class="bl-btn bl-btn-primary" href="#setup">See the setup steps</a>')).toHaveLength(3);
    expect(waiting).not.toContain('href="/signup"');
    expect(await words(await visitor(early).get("/signup"))).toContain("Sign-up opens once the Quill family has set this server up.");
  });
});

describe("Delete our family's Belay", () => {
  let store: string | null = null;
  afterEach(() => {
    if (store) rmSync(store, { recursive: true, force: true });
    store = null;
  });

  it("Settings links it; its page says what goes, what doesn't, and which phones to hand over first", async () => {
    const { t } = await hosted();
    const b = visitor(t);
    const robinFamily = await signUpRobin(t, b);
    const db = familyDb(t.deps.server, robinFamily);
    const settings = await words(await b.get("/settings"));
    expect(settings).toContain('<h2 id="leave">Delete our family\'s Belay</h2>');
    expect(settings).toContain('href="/settings/delete-family"');
    const robinId = db.prepare<[], { id: string }>("SELECT id FROM parents WHERE parents.family_id = @family").get()?.id ?? "";
    // A phone of Robin's family (made in that family, as Add a phone makes one).
    const phone = await enrollIn(t, db, "Sky's phone", robinId);
    const page = await words(await b.get("/settings/delete-family"));
    expect(page).toContain("Every parent's account, yours too. Everyone is signed out.");
    expect(page).toContain("Each phone keeps the last rules it got, locks included,");
    expect(page).toContain("The server's daily backups keep a copy of everything until they age out, in 14 days.");
    expect(page).toContain(`<a href="/devices/${phone.deviceId}#handover">Sky's phone</a>: not handed over yet`);
    // Robin's family isn't the server's own: no word of the server's notices.
    expect(page).not.toContain("gets the server's own notices");
    expect(page).toContain("To delete it, type: <strong>delete our family</strong>");
  });

  it("needs the words; then the family and everything it owns goes at once, and the other family's stays", async () => {
    store = mkdtempSync(join(tmpdir(), "belay-delete-"));
    const { t, wren } = await hosted({ agentsDir: store });
    const quill = t.db.familyId;
    const b = visitor(t);
    const robinFamily = await signUpRobin(t, b);
    const db = familyDb(t.deps.server, robinFamily);
    const robinId = db.prepare<[], { id: string }>("SELECT id FROM parents WHERE parents.family_id = @family").get()?.id ?? "";
    // A second parent, a phone that's protected and waiting on its long-poll, and a version of Belay on the disk.
    const second = createSession(db, t.now(), (await addParent(t, db)).id);
    const phone = await enrollIn(t, db, "Sky's phone", robinId);
    protect({ db, now: t.now() }, phone.deviceId, { kind: "parent", parentId: robinId });
    mkdirSync(familyAgentsDir(store, robinFamily), { recursive: true });
    writeFileSync(join(familyAgentsDir(store, robinFamily), `${"a".repeat(64)}.apk`), "made-up");
    const quillPhone = await enrollPhone(t, "Quill phone");
    const quillBefore = rowsOf(t, quill);

    const wrong = await b.post("/settings/delete-family", { _csrf: csrfOf(await words(await b.get("/settings/delete-family"))), confirm: "delete it" });
    expect(wrong.status).toBe(400);
    expect(await words(wrong)).toContain("To delete it, type: delete our family");
    expect(getFamily(t.deps.server, robinFamily)).not.toBeNull();

    const waiting = t.app.request("/api/v1/policy?have=1&wait=30", { headers: { authorization: `Bearer ${phone.token}` } });
    await vi.waitFor(() => {
      expect(t.deps.waiters.size).toBe(1);
    });
    // Capitals and spaces don't count, as when a phone's name is typed.
    const done = await b.post("/settings/delete-family", { _csrf: csrfOf(await words(await b.get("/settings"))), confirm: "  Delete  our FAMILY " });
    expect(done.status).toBe(200);
    expect(await words(done)).toContain("Your family's Belay is deleted");
    // The phone waiting on its long-poll is answered as disconnected, never with a policy built from nothing.
    const answered = await waiting;
    expect(answered.status).toBe(401);
    expect(await answered.json()).toMatchObject({ error: "invalid_token" });
    expect(getFamily(t.deps.server, robinFamily)).toBeNull();
    expect(Object.values(rowsOf(t, robinFamily)).every((n) => n === 0)).toBe(true);
    expect(existsSync(familyAgentsDir(store, robinFamily))).toBe(false);
    expect(t.logs).toContain("A family deleted its Belay: 1 family now.");
    // Everyone's signed out, and the phone's token stopped working.
    expect(b.cookies.has("__Host-belay")).toBe(false);
    expect((await get(t, "/settings", `__Host-belay=${second.cookie}`)).headers.get("location")).toBe("/login?next=%2Fsettings");
    expect((await t.app.request("/api/v1/policy", { headers: { authorization: `Bearer ${phone.token}` } })).status).toBe(401);
    expect((await postForm(t, "/login", { username: "robin", password: PASSWORD })).status).toBe(401);
    // The Quill family's rows are all there, unchanged, and its phone and parent work.
    expect(rowsOf(t, quill)).toEqual(quillBefore);
    expect((await t.app.request("/api/v1/policy", { headers: { authorization: `Bearer ${quillPhone.token}` } })).status).toBe(200);
    expect((await get(t, "/settings", wren?.cookie)).status).toBe(200);
    expect(t.deps.server.pragma("foreign_key_check")).toEqual([]);
  });

  it("warns the server's own family, and on a server for one family the setup link works again after", async () => {
    const t = testServer();
    const sam = await signIn(t);
    const page = await words(await get(t, "/settings/delete-family", sam.cookie));
    expect(page).toContain("This family gets the server's own notices: its backups, its disk and its health.");
    const done = await postForm(t, "/settings/delete-family", { _csrf: sam.csrf, confirm: "delete our family" }, { cookie: sam.cookie });
    expect(done.status).toBe(200);
    // No link back to a landing page on a server for one family.
    expect(await words(done)).not.toContain("Back to the start");
    expect(listFamilies(t.deps.server)).toEqual([]);
    const link = await cli(t, ["setup-link"]);
    expect(link.code).toBe(0);
    const token = new URL(link.out.split("\n")[0] ?? "").searchParams.get("token") ?? "";
    const setup = await postForm(t, "/setup", { token, name: "Sam", username: "sam", password: PASSWORD, repeat: PASSWORD, timezone: "UTC" });
    expect(setup.status).toBe(302);
    expect(operatorFamily(t.deps.server)).toMatchObject({ how: "setup", operator: true });
  });
});

describe("the operator's family commands", () => {
  it("families lists each family's id, how it began and counts: never a name, a username or a phone's name", async () => {
    const { t } = await hosted();
    await enrollPhone(t, "Quill phone");
    const robinFamily = await signUpRobin(t, visitor(t));
    const text = await cli(t, ["families"]);
    expect(text.code).toBe(0);
    expect(text.out).toContain(`${t.db.familyId}  began 2026-11-16T15:00:00.000Z (the setup link)  the operator's`);
    expect(text.out).toContain("  1 parent, 1 phone, 0 caregivers, 0 AI connections,");
    expect(text.out).toContain(`${robinFamily}  began 2026-11-16T15:00:00.000Z (sign-up)`);
    expect(text.out).toContain("Sign-up: open.");
    const json = await cli(t, ["families", "--json"]);
    const listed = JSON.parse(json.out) as { families: Record<string, unknown>[]; signup: string; max_families: number | null };
    expect(listed).toMatchObject({ signup: "open", max_families: null });
    expect(listed.families).toEqual([
      expect.objectContaining({ id: t.db.familyId, how: "setup", operator: true, disabled_at: null, parents: 1, phones: 1, caregivers: 0, ai_connections: 0 }),
      expect.objectContaining({ id: robinFamily, how: "signup", operator: false, disabled_at: null, parents: 1, phones: 0 }),
    ]);
    for (const secret of ["Wren", "wren", "Robin", "robin", "Quill phone", "America/Chicago"]) {
      expect(text.out).not.toContain(secret);
      expect(json.out).not.toContain(secret);
    }
  });

  it("disable-family turns a family off and enable-family back on, each in that family's activity log", async () => {
    const { t } = await hosted();
    const b = visitor(t);
    const robinFamily = await signUpRobin(t, b);
    const off = await cli(t, ["disable-family", robinFamily]);
    expect(off).toMatchObject({ code: 0, err: "" });
    expect(off.out).toContain("Turned off.");
    expect(getFamily(t.deps.server, robinFamily)?.disabledAt).toBe(t.now());
    // Its session doesn't work, and its password says why.
    expect((await b.get("/settings")).headers.get("location")).toBe("/login?next=%2Fsettings");
    expect((await postForm(t, "/login", { username: "robin", password: PASSWORD })).status).toBe(403);
    expect((await cli(t, ["disable-family", robinFamily])).out).toBe("That family is turned off already.");
    expect((await cli(t, ["enable-family", "--family", robinFamily])).out).toContain("Turned back on.");
    expect((await postForm(t, "/login", { username: "robin", password: PASSWORD })).status).toBe(302);
    const log = listAudit(familyDb(t.deps.server, robinFamily), { limit: 10, includeReads: false }).filter((e) => e.actor === "server");
    expect(log.map((e) => e.action)).toEqual(["family.enabled", "family.disabled"]);
    // Its parents read it once they're back.
    const activity = await words(await b.get("/activity"));
    expect(activity).toContain("turned this family's Belay off (from the command line): no one could sign in, and the phones waited, keeping their rules");
    expect(activity).toContain("turned this family's Belay back on (from the command line)");
    const nobody = await cli(t, ["disable-family", "no-such-family"]);
    expect(nobody).toMatchObject({ code: 1, err: "No family has the id no-such-family." });
    expect((await cli(t, ["disable-family"])).err).toContain("Usage: disable-family <family id>");
  });

  it("delete-family asks for the id again, or --yes, and deletes every row of that family only", async () => {
    const { t } = await hosted();
    const robinFamily = await signUpRobin(t, visitor(t));
    const quillRows = rowsOf(t, t.db.familyId);
    const piped = await cli(t, ["delete-family", robinFamily]);
    expect(piped.code).toBe(1);
    expect(piped.err).toContain("run it again with --yes");
    const typo = await cli(t, ["delete-family", robinFamily], { interactive: true, readLine: () => Promise.resolve("not-the-id") });
    expect(typo).toMatchObject({ code: 1, err: "That isn't the same id, so nothing was deleted." });
    expect(getFamily(t.deps.server, robinFamily)).not.toBeNull();
    const prompts: string[] = [];
    const typed = await cli(t, ["delete-family", robinFamily], {
      interactive: true,
      readLine: (prompt) => {
        prompts.push(prompt);
        return Promise.resolve(` ${robinFamily} `);
      },
    });
    expect(typed.code).toBe(0);
    expect(prompts[0]).toContain(`This deletes the family ${robinFamily} and everything it owns, at once.`);
    expect(typed.out).toContain("Deleted, with everything it owned");
    expect(getFamily(t.deps.server, robinFamily)).toBeNull();
    expect(Object.values(rowsOf(t, robinFamily)).every((n) => n === 0)).toBe(true);
    expect(rowsOf(t, t.db.familyId)).toEqual(quillRows);
    // --yes, either side of the id.
    const jules = await signUpRobin(t, visitor(t, "203.0.113.69"), { ...ROBIN, username: "jules", name: "Jules" });
    expect((await cli(t, ["delete-family", "--yes", jules])).code).toBe(0);
    expect(getFamily(t.deps.server, jules)).toBeNull();
    // The operator's own: deleted only when asked, and then setup-link sets one up again.
    const own = await cli(t, ["delete-family", t.db.familyId, "--yes"]);
    expect(own.out).toContain("It was the operator's own family");
    expect(listFamilies(t.deps.server)).toEqual([]);
    expect((await cli(t, ["setup-link"])).code).toBe(0);
  });
});

/** The CSRF token on a page. */
const csrfOf = (html: string) => /name="_csrf" value="([^"]+)"/.exec(html)?.[1] ?? "";

/** A second parent in a family, as an invite would make one. */
const addParent = (t: TestServer, db: DB) => createParent(db, t.now(), { name: "Jules", username: "jules-second", password: PASSWORD });

/** A phone enrolled in the family `db` is, with a code made there, as Add a phone makes one. */
async function enrollIn(t: TestServer, db: DB, name: string, parentId: string) {
  const { code } = createEnrollmentCode(db, t.now(), { deviceName: name, createdBy: parentId });
  const res = await post(t, "/api/v1/enroll", { code, device: device() });
  expect(res.status).toBe(200);
  const body = (await res.json()) as { token: string; device_id: string };
  return { token: body.token, deviceId: body.device_id };
}
