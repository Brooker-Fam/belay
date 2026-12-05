/**
 * Every parent page, and the states a form leaves it in, checked for the structure a screen reader
 * and a phone rely on: lang and a viewport, one h1 and no skipped heading level, no duplicate id, a
 * label for every field, a name for every button and link, words for every image (test/html.ts).
 * And the stylesheet's rules for phones and dark mode that once broke. Made-up apps and names only.
 */
import { readFileSync } from "node:fs";
import { beforeAll, describe, expect, it } from "vitest";
import { createInvite, newSetupToken } from "../src/auth/parents.js";
import { newSignupLink } from "../src/auth/signup.js";
import { addCaregiver } from "../src/family/caregivers/changes.js";
import { createProposal } from "../src/family/proposals.js";
import { listStages, phoneRules } from "../src/family/screentime/rules.js";
import { updateSettings } from "../src/settings.js";
import { browserFor, device, deviceCall, enrollPhone, event, fix, get, north, PASSWORD, pkg, postForm, signIn, snapshot, SPOT, testServer, T0, type TestServer } from "./helpers.js";
import { elements, parseHtml, structureProblems, textOf, type El } from "./html.js";

let t: TestServer;
let cookie: string;
let form: (path: string, fields: Record<string, string | string[]>) => Response | Promise<Response>;
let base: string;
let stageId: string;
let invite: string;
/** Phase 12: a caregiver's link to join with, one who joined (their cookie), and their id. */
let careLink: string;
let careCookie: string;
let caregiverId: string;

beforeAll(async () => {
  t = testServer();
  const db = t.db;
  updateSettings(db, { timezone: "America/New_York" });
  const sam = await signIn(t);
  cookie = sam.cookie;
  form = (path, fields) => postForm(t, path, { _csrf: sam.csrf, ...fields }, { cookie: sam.cookie });
  const phone = await enrollPhone(t, "Alex's phone");
  base = `/devices/${phone.deviceId}`;
  const call = (path: string, body: unknown) => deviceCall(t, phone.token, path, body);
  await call("inventory", snapshot([pkg("com.example.blocks", { label: "Block Party", permissions: ["camera"] }), pkg("com.example.chat", { label: "Chatter" }), pkg("com.example.busmap", { label: "Bus Map" })], T0));
  await form(`${base}/protect`, {});
  await call("events", { events: [event("installed", "com.example.racers", { label: "Space Racers", app: pkg("com.example.racers", { label: "Space Racers" }) })] });
  // Screen time: a limit, a schedule, measuring and a day of it.
  await form(`${base}/screen-time/rules/settings`, { measure: "1", zone: "phone", day_starts: "00:00" });
  await form(`${base}/screen-time/rules/limits`, { scope: "apps", name: "Games", app: "com.example.blocks", minutes: "45" });
  await form(`${base}/screen-time/rules/schedules`, { kind: "bedtime", name: "Bedtime", days: ["sun", "mon"], start: "21:00", end: "07:00", lock: "1" });
  const games = phoneRules(db, phone.deviceId).rules.limits[0]?.id ?? "";
  const byHour = Array.from({ length: 24 }, (_, h) => (h >= 7 && h < 10 ? 20 : 0));
  await call("usage", {
    days: [{ day: "2026-11-16", zone: "America/New_York", as_of: T0, complete: false, screen_minutes: 60, unlocks: 9, by_hour: byHour, apps: [{ package: "com.example.blocks", minutes: 40, opens: 3 }], gaps: [] }],
  });
  await form("/stages", { name: "Starter", how: "", from: `phone:${phone.deviceId}` });
  stageId = listStages(db).find((s) => s.name === "Starter")?.id ?? "";
  await form(`${base}/agreement`, { title: ["Bedtime"], text: ["The phone sleeps in the kitchen."] });
  // Location: periodic, a place, a fix.
  await form(`${base}/location`, { mode: "periodic", every: "20", hours_start: "07:00", hours_end: "21:00", provider: "gps", keep_on: "1" });
  await form(`${base}/location/places`, { name: "School", center: "40.10000, -73.20000", radius: "150", notify: ["arrive", "leave"] });
  await call("locations", { fixes: [fix({ ...north(SPOT, 500) })], place_events: [] });
  await form(`${base}/numbers/kid`, { number: "+15555550123" });
  // Calls: on, a contact, a call from someone who isn't one.
  await form(`${base}/calls`, { mode: "contacts", unknown: "voicemail", withheld: "reject", outgoing: "any", quiet: "1", log: "1", enabled: "1" });
  await form(`${base}/calls/contacts`, { name: "Grandma", number: ["+15555550110", "", ""], calls: "1", texts: "1" });
  await form(`${base}/calls/blocked`, { number: "+15555550199" });
  await call("calls", { calls: [{ id: "call-00000001", at: T0 - 600_000, direction: "in", number: "+15555550188", duration_s: 0, outcome: "voicemail", reason: "unknown" }] });
  // Network logging, and a day of it.
  await form(`${base}/network`, { on: "1" });
  await call("network", { days: [{ day: "2026-11-16", zone: "America/New_York", as_of: T0, entries: [{ package: "com.example.chat", domain: "chat.example.com", lookups: 12 }], dropped: 0 }] });
  // Phase 13: a Wi-Fi-only app, measuring, and a day of mobile data use.
  await form(`${base}/mobile-data/wifi-only`, { package: "com.example.chat" });
  await form(`${base}/mobile-data/measure`, { on: "1" });
  await call("mobile-data", {
    days: [
      {
        day: "2026-11-16",
        zone: "America/New_York",
        from: T0 - 3_600_000,
        as_of: T0,
        complete: false,
        mobile_bytes: 25_000_000,
        wifi_bytes: 900_000_000,
        apps: [{ package: "com.example.chat", bytes: 20_000_000 }],
        android_bytes: 5_000_000,
        removed_bytes: 0,
        hotspot_bytes: 0,
      },
    ],
  });
  // The kid's requests, one of each, and an AI app's proposal.
  await call("requests", {
    requests: [
      { id: "request-0001", kind: "app", package: "com.example.racers", label: "Space Racers", reason: "My homework's done", asked_at: T0 },
      { id: "request-0002", kind: "more_time", limit_id: games, minutes: 15, package: "com.example.blocks", reason: "One more level", asked_at: T0 },
      { id: "request-0003", kind: "talk", reason: "About my bedtime", asked_at: T0 },
      { id: "request-0004", kind: "contact", contact_name: "Coach Lee", contact_number: "+15555550142", asked_at: T0 },
      { id: "request-0005", kind: "help", reason: "I missed the bus", location: fix({ reason: "help" }), asked_at: T0 },
      { id: "request-0006", kind: "agreement", version: 1, answer: "talk", reason: "Can it be later on Fridays?", asked_at: T0 },
    ],
  });
  createProposal(db, t.now(), phone.deviceId, { kind: "allow_app", package: "com.example.racers" }, "A racing game the kid asked for.", { parentId: sam.parent.id, clientName: "Claude" });
  browserFor(t, sam.parent.id, () => []);
  invite = createInvite(db, t.now(), sam.parent.id);
  // Phase 12: two caregivers, one who joined (every choice on) and one who hasn't yet.
  const parent = { kind: "parent", parentId: sam.parent.id } as const;
  const all = { status: true, pause: true, help: true, locate: true };
  const grandma = addCaregiver({ db, now: t.now() }, { name: "Grandma", phones: [phone.deviceId], can: all, endsAt: t.now() + 3 * 86_400_000 }, parent);
  caregiverId = grandma.caregiver.id;
  careLink = addCaregiver({ db, now: t.now() }, { name: "Coach Lee", phones: [phone.deviceId], can: { ...all, locate: false }, endsAt: t.now() + 86_400_000 }, parent).link;
  const joined = await postForm(t, `/care/join/${grandma.link}`, { username: "grandma", password: PASSWORD, repeat: PASSWORD });
  careCookie = (joined.headers.get("set-cookie") ?? "").split(";")[0] ?? "";
});

const page = async (path: string, withCookie = true) => {
  const res = await get(t, path, withCookie ? cookie : undefined);
  expect(res.status, path).toBeLessThan(500);
  return res.text();
};
const after = async (path: string, fields: Record<string, string | string[]>) => {
  const res = await form(path, fields);
  expect(res.status, path).toBeLessThan(500);
  expect(res.headers.get("location"), `${path} should show a page, not redirect`).toBeNull();
  return res.text();
};

const PAGES: [string, () => Promise<string>][] = [
  [
    "Phones",
    async () => {
      const html = await page("/");
      // Getting started is there too: the backup passphrase is a step left.
      expect(html).toContain('<ol class="start-steps" role="list">');
      return html;
    },
  ],
  [
    "Phones, for a new family: Getting started, and no phone yet",
    async () => {
      const fresh = testServer();
      const parent = await signIn(fresh);
      const res = await get(fresh, "/", parent.cookie);
      expect(res.status).toBe(200);
      return res.text();
    },
  ],
  [
    "Settings, with Getting started hidden",
    async () => {
      const fresh = testServer();
      const parent = await signIn(fresh);
      await postForm(fresh, "/start/hide", { _csrf: parent.csrf }, { cookie: parent.cookie });
      const html = await (await get(fresh, "/settings", parent.cookie)).text();
      expect(html).toContain("Show Getting started again");
      return html;
    },
  ],
  ["a phone", () => page(base)],
  ["an app waiting, with the kid's request", () => page(`${base}/apps/com.example.racers`)],
  ["an app", () => page(`${base}/apps/com.example.blocks`)],
  ["Screen time", () => page(`${base}/screen-time`)],
  ["Screen-time rules", () => page(`${base}/screen-time/rules`)],
  ["Agreement", () => page(`${base}/agreement`)],
  ["Location and help", () => page(`${base}/location`)],
  ["Calls", () => page(`${base}/calls`)],
  ["Network", () => page(`${base}/network`)],
  ["Mobile data", () => page(`${base}/mobile-data`)],
  ["Stop collecting", () => page(`${base}/collection/location`)],
  ["Requests", () => page("/requests")],
  ["Proposals", () => page("/proposals")],
  ["Stages", () => page("/stages")],
  ["a stage", () => page(`/stages/${stageId}`)],
  ["Off belay", () => page("/stages/off-belay")],
  ["Timeline", () => page("/timeline")],
  ["Add a phone", () => page("/add")],
  ["Settings", () => page("/settings")],
  ["Activity", () => page("/activity?reads=1")],
  ["no such phone", () => page("/devices/no-such-phone")],
  ["an enrollment code", () => after("/add", { name: "Jamie's tablet" })],
  ["Add a phone, with a problem", () => after("/add", { name: "" })],
  ["a phone, with a problem", () => after(`${base}/hardening`, { factory_reset: "1", confirm: "" })],
  ["a recovery key", () => after(`${base}/recovery-key`, {})],
  ["an invite to show once", () => after("/settings/invite", {})],
  ["Sign in", () => page("/login", false)],
  ["Join", () => page(`/invite/${invite}`, false)],
  ["Caregivers", () => page("/caregivers")],
  ["a caregiver", () => page(`/caregivers/${caregiverId}`)],
  ["a caregiver's link to show once", () => after(`/caregivers/${caregiverId}/link`, {})],
  ["Caregivers, with a problem", () => after("/caregivers", { name: "", until: "" })],
  ["a caregiver's sign-in", () => page("/care/login", false)],
  ["a caregiver joining", () => page(`/care/join/${careLink}`, false)],
  [
    "a caregiver's own page",
    async () => {
      const res = await get(t, "/care", careCookie);
      expect(res.status).toBe(200);
      return res.text();
    },
  ],
  [
    "Sign in, with a problem",
    async () => {
      const res = await postForm(t, "/login", { username: "sam", password: "not the right password" });
      return res.text();
    },
  ],
  [
    "Set up, and a link that doesn't work",
    async () => {
      const fresh = testServer();
      const token = newSetupToken(fresh.deps.server, fresh.now());
      const setup = await (await get(fresh, `/setup?token=${token}`)).text();
      const broken = await (await get(fresh, "/setup?token=wrong")).text();
      expect(structureProblems(broken)).toEqual([]);
      return setup;
    },
  ],
  // A server that hosts families (auth/signup.ts): its landing page, as sign-up stands.
  ["Sign up, open, with Google", async () => (await get(await hostingFamilies("open", true), "/")).text()],
  [
    "Sign up, with a problem",
    async () => {
      const fresh = await hostingFamilies("open", false);
      const res = await postForm(fresh, "/signup", { name: "Robin", username: "robin", password: "short", repeat: "short", timezone: "UTC" });
      expect(res.status).toBe(400);
      return res.text();
    },
  ],
  ["Sign up, by invitation", async () => (await get(await hostingFamilies("invite", true), "/")).text()],
  [
    "Sign up, with a sign-up link",
    async () => {
      const fresh = await hostingFamilies("invite", false);
      return (await get(fresh, `/signup/${newSignupLink(fresh.deps.server, fresh.now())}`)).text();
    },
  ],
  ["Sign in, where sign-up is open", async () => (await get(await hostingFamilies("open", false), "/login")).text()],
  ["Delete our family's Belay", () => page("/settings/delete-family")],
  ["Delete our family's Belay, with a problem", () => after("/settings/delete-family", { confirm: "no" })],
  // Sign in with Google's buttons, on a server with a Google client (web/google.tsx).
  ["Sign in, with Google", async () => (await get(await withGoogle(), "/login")).text()],
  [
    "Set up, with Google and the password form folded",
    async () => {
      const fresh = withGoogle(false);
      return (await get(fresh, `/setup?token=${newSetupToken(fresh.deps.server, fresh.now())}`)).text();
    },
  ],
  [
    "Set up, with Google, and the password form open with a problem",
    async () => {
      const fresh = withGoogle(false);
      const token = newSetupToken(fresh.deps.server, fresh.now());
      const html = await (await postForm(fresh, "/setup", { token, name: "Sam", username: "sam", password: "short", repeat: "short", timezone: "UTC" })).text();
      expect(html).toContain('<details class="other-way" open="">');
      return html;
    },
  ],
  [
    "Join, with Google",
    async () => {
      const fresh = await withGoogle();
      const inviter = fresh.deps.server.prepare<[], { id: string }>("SELECT id FROM parents").get()?.id ?? "";
      return (await get(fresh, `/invite/${createInvite(fresh.db, fresh.now(), inviter)}`)).text();
    },
  ],
  [
    "Settings, with Google to connect",
    async () => {
      const fresh = withGoogle(false);
      const sam = await signIn(fresh);
      const html = await (await get(fresh, "/settings", sam.cookie)).text();
      expect(html).toContain("Connect Google");
      return html;
    },
  ],
  [
    "Settings, signed in only with Google: no password yet",
    async () => {
      const fresh = withGoogle(false);
      const sam = await signIn(fresh);
      fresh.deps.server.prepare("UPDATE parents SET has_password = 0 WHERE id = ?").run(sam.parent.id);
      fresh.db.prepare("INSERT INTO google_accounts (family_id, parent_id, sub, email, linked_at) VALUES (@family, ?, '100000000000000000009', 'sam@example.com', ?)").run(sam.parent.id, fresh.now());
      const html = await (await get(fresh, "/settings", sam.cookie)).text();
      expect(html).toContain("Choose this password");
      return html;
    },
  ],
  [
    "Connect an AI app, with Google",
    async () => {
      const fresh = await withGoogle();
      const reg = await fresh.app.request("/oauth/register", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ client_name: "Inspector", redirect_uris: ["http://localhost:6274/oauth/callback"], token_endpoint_auth_method: "none" }),
      });
      const params = new URLSearchParams({
        client_id: ((await reg.json()) as { client_id: string }).client_id,
        redirect_uri: "http://localhost:6274/oauth/callback",
        response_type: "code",
        state: "s",
        code_challenge: "c".repeat(43),
        code_challenge_method: "S256",
        scope: "belay",
      });
      const res = await get(fresh, `/oauth/authorize?${params.toString()}`);
      expect(res.status).toBe(200);
      const html = await res.text();
      expect(html).toContain("Sign in with Google");
      return html;
    },
  ],
];

/** A server that hosts families, its operator's set up, with a Google client (made up) or without. */
async function hostingFamilies(signup: "open" | "invite", google: boolean): Promise<TestServer> {
  const fresh = testServer({
    config: {
      signup,
      operator: "the Quill family",
      privacyUrl: "https://example.org/belay/privacy",
      termsUrl: "https://example.org/belay/terms",
      google: google ? { clientId: "100000000001-madeup.apps.googleusercontent.com", clientSecret: "made-up-secret" } : null,
    },
  });
  await signIn(fresh, "wren", "Wren");
  return fresh;
}

/** A server with a Google client (made up), and a parent unless `withParent` is false. */
function withGoogle(withParent?: true): Promise<TestServer>;
function withGoogle(withParent: false): TestServer;
function withGoogle(withParent = true): TestServer | Promise<TestServer> {
  const fresh = testServer({ config: { google: { clientId: "100000000001-madeup.apps.googleusercontent.com", clientSecret: "made-up-secret" } } });
  return withParent ? signIn(fresh).then(() => fresh) : fresh;
}

describe("every parent page's structure", () => {
  it.each(PAGES)("%s", async (_name, render) => {
    expect(structureProblems(await render())).toEqual([]);
  });

  it("signed in, a page starts with a way past the menu, to its main part", async () => {
    const all = elements(parseHtml(await page("/requests")));
    const skip = all.find((e) => e.tag === "a" && e.attrs.get("class") === "skip");
    expect(skip?.attrs.get("href")).toBe("#main");
    expect(all.find((e) => e.tag === "main")?.attrs.get("id")).toBe("main");
    expect(all.indexOf(skip ?? all[0]!)).toBeLessThan(all.findIndex((e) => e.tag === "header"));
  });

  it("loads brand.css's tokens and art.css's drawings before app.css, which is built on them, signed in or not, and on a caregiver's page", async () => {
    for (const html of [await page("/requests"), await page("/login", false), await (await get(t, "/care", careCookie)).text()]) {
      const sheets = elements(parseHtml(html))
        .filter((e) => e.tag === "link" && e.attrs.get("rel") === "stylesheet")
        .map((e) => (e.attrs.get("href") ?? "").replace(/\?.*$/, ""));
      expect(sheets).toEqual(["/static/brand.css", "/static/art.css", "/static/app.css"]);
    }
    // The page about Belay's own stylesheet stays its own.
    expect(await page("/")).not.toContain("/static/landing.css");
  });

  it("has one menu, with every page in it once, and More that works without app.js", async () => {
    const all = elements(parseHtml(await page("/settings")));
    const menus = all.filter((e) => e.tag === "nav" && e.attrs.get("aria-label") === "Main");
    expect(menus).toHaveLength(1);
    const inMenu = elements(menus[0]!);
    const hrefs = inMenu.filter((e) => e.tag === "a").map((e) => e.attrs.get("href"));
    for (const href of ["/", "/requests", "/proposals", "/activity", "/timeline", "/stages", "/caregivers", "/add", "/settings"]) {
      expect(hrefs.filter((h) => h === href), href).toHaveLength(1);
    }
    expect(inMenu.find((e) => e.attrs.get("aria-current") === "page")?.attrs.get("href")).toBe("/settings");
    // More is a link to its sheet, and the sheet's Close goes back to it: no script needed.
    const more = inMenu.find((e) => e.attrs.get("id") === "more-link");
    expect(more?.tag).toBe("a");
    expect(more?.attrs.get("href")).toBe("#more");
    const sheet = inMenu.find((e) => e.attrs.get("id") === "more");
    const close = elements(sheet!).filter((e) => e.tag === "a" && e.attrs.get("href") === "#more-link");
    expect(close.some((e) => e.attrs.get("aria-hidden") !== "true" && textOf(e).trim() === "Close More")).toBe(true);
    // Signing out is in the menu too, posted with the page's token.
    const signOut = elements(sheet!).find((e) => e.tag === "form" && e.attrs.get("action") === "/logout");
    expect(signOut?.attrs.get("method")).toBe("post");
    expect(elements(signOut!).some((e) => e.attrs.get("name") === "_csrf")).toBe(true);
  });

  it("the Phones page starts with what waits for a parent, each a link to where it's done, then a card for each phone, its name the link", async () => {
    const all = elements(parseHtml(await page("/")));
    const words = (e: (typeof all)[number]) => textOf(e).replace(/\s+/g, " ").trim();
    const waiting = all.find((e) => e.tag === "ul" && e.attrs.get("class") === "list-card");
    expect(words(all.find((e) => e.tag === "h2" && e.attrs.get("class") === "bl-eyebrow")!)).toBe("Waiting for you");
    expect(elements(waiting!).filter((e) => e.tag === "a").map((a) => [a.attrs.get("href"), words(a)])).toEqual([
      ["/requests", "6 requests from Alex's phone"],
      ["/proposals", "1 proposal from an AI app"],
      [`${base}#apps`, "4 apps to review on Alex's phone"],
    ]);
    const card = all.find((e) => e.attrs.get("class") === "card phone-card");
    const links = elements(card!).filter((e) => e.tag === "a");
    expect(links.map((a) => [a.attrs.get("href"), words(a)])).toEqual([[base, "Alex's phone"]]);
    expect(elements(card!).find((e) => e.tag === "h2")?.children).toContain(links[0]);
    expect(all.indexOf(waiting!)).toBeLessThan(all.indexOf(card!));
    // The icons and the drawings only decorate the words: a screen reader skips them.
    for (const svg of all.filter((e) => e.tag === "svg")) expect(svg.attrs.get("aria-hidden"), words(svg)).toBe("true");

    // A family with nothing waiting has no list.
    const fresh = testServer();
    const parent = await signIn(fresh);
    const empty = await (await get(fresh, "/", parent.cookie)).text();
    expect(structureProblems(empty)).toEqual([]);
    expect(empty).not.toContain("Waiting for you");
  });

  it("typing the phone's name to confirm gets no capitals or corrections from a phone's keyboard", async () => {
    const all = elements(parseHtml(await page(base)));
    for (const id of ["confirm", "handover-confirm"]) {
      const box = all.find((e) => e.attrs.get("id") === id);
      expect(box?.attrs.get("autocapitalize"), id).toBe("off");
      expect(box?.attrs.get("autocorrect"), id).toBe("off");
      expect(box?.attrs.get("spellcheck"), id).toBe("false");
      expect(box?.attrs.get("inputmode"), id).toBe("text");
    }
  });

  it("Settings is its sections, each folded under its heading, and On this page goes once they're folded", async () => {
    const all = elements(parseHtml(await page("/settings")));
    const folds = all.filter((e) => e.tag === "section" && e.attrs.get("class") === "fold").map((s) => s.children.find((c): c is El => typeof c !== "string")?.attrs.get("id"));
    expect(folds).toEqual(["family", "numbers", "notifications", "ai", "parents", "account", "download", "leave"]);
    expect(all.find((e) => e.tag === "details" && e.attrs.get("class") === "jump")?.attrs.has("data-folded")).toBe(true);
    // Every How long is a number beside its words.
    for (const name of ["silent_hours", "usage_months", "days_periodic", "days_checks", "days_placeEvents", "days_lostAfter", "call_days", "network_days", "mobile_data_days", "activity_days"]) {
      const box = all.find((e) => e.tag === "input" && e.attrs.get("name") === name);
      expect(box?.parent?.attrs.get("class"), name).toBe("num");
    }
  });

  it("each waiting request has one filled answer, what the kid asked for, under Waiting for you, and help comes first", async () => {
    const all = elements(parseHtml(await page("/requests")));
    const words = (e: El) => textOf(e).replace(/\s+/g, " ").trim();
    const sections = all.filter((e) => e.tag === "section").map((s) => [s.attrs.get("id"), words(s.children.find((c): c is El => typeof c !== "string")!)]);
    expect(sections).toEqual([
      ["help", "Help"],
      ["waiting", "Waiting for you"],
    ]);
    const waiting = all.find((e) => e.tag === "section" && e.attrs.get("id") === "waiting");
    const cards = elements(waiting!).filter((e) => e.attrs.get("class") === "card");
    const filled = cards.map((card) => elements(card).filter((e) => e.tag === "button" && e.attrs.get("class") !== "quiet").map(words));
    // The app, the contact: Approve. A talk, the agreement: Let's talk. More time: the 15 minutes asked for.
    expect(filled.map((f) => f.join(" | ")).sort()).toEqual(["15 minutes", "Approve Coach Lee", "Approve Space Racers", "Let's talk", "Let's talk"]);
  });

  it("a phone's page folds its less-used sections under their headings, and keeps one with a problem in it open", async () => {
    // Each is its heading, then the rest (structureProblems checks it): its heading's id, and whether it starts open.
    const isFold = (e: El) => e.tag === "section" && e.attrs.get("class") === "fold";
    const folds = (html: string) =>
      elements(parseHtml(html))
        .filter(isFold)
        .map((section) => [section.children.find((c): c is El => typeof c !== "string")?.attrs.get("id"), section.attrs.has("data-open")] as const);
    const html = await page(base);
    expect(structureProblems(html)).toEqual([]);
    expect(folds(html).map(([id]) => id)).toEqual(["web", "network-logging", "locks", "maintenance", "hardening", "update", "facts", "off-belay", "manage"]);
    // What a parent opens most isn't folded.
    const every = elements(parseHtml(html));
    for (const id of ["rules", "apps"]) {
      const heading = every.find((e) => e.attrs.get("id") === id);
      expect(heading?.tag, id).toBe("h2");
      for (let p = heading?.parent; p; p = p.parent) expect(isFold(p), id).toBe(false);
    }

    const fresh = testServer();
    const sam = await signIn(fresh);
    const phone = await enrollPhone(fresh, "Kit's phone");
    const at = `/devices/${phone.deviceId}`;
    await postForm(fresh, `${at}/network`, { _csrf: sam.csrf, on: "1" }, { cookie: sam.cookie });
    const open = async () => folds(await (await get(fresh, at, sam.cookie)).text()).filter(([, isOpen]) => isOpen).map(([id]) => id);
    expect(await open()).toEqual([]);
    await deviceCall(fresh, phone.token, "checkin", { status: device({ enforcement: { policy_version: 1, network_log: { enabled: true, paused: true } } }) });
    expect(await open()).toEqual(["web", "network-logging"]);
    // Disconnected, the next step is deleting it, under Manage.
    expect((await postForm(fresh, `${at}/disconnect`, { _csrf: sam.csrf }, { cookie: sam.cookie })).status).toBe(302);
    expect(await open()).toContain("manage");
  });

  it("before signing in, a page is a way in: Belay's mark above its title, hidden from a screen reader, and its form in a card", async () => {
    const inCard = (el: El | undefined) => {
      for (let p = el?.parent; p; p = p.parent) if ((p.attrs.get("class") ?? "").split(" ").includes("card")) return true;
      return false;
    };
    const ways = [page("/login", false), page(`/invite/${invite}`, false), page("/care/login", false), page(`/care/join/${careLink}`, false)];
    for (const html of await Promise.all(ways)) {
      const all = elements(parseHtml(html));
      expect(all.find((e) => e.tag === "body")?.attrs.get("class")).toBe("door");
      const main = all.find((e) => e.tag === "main");
      const [mark, title] = (main?.children ?? []).filter((c): c is El => typeof c !== "string");
      expect(mark?.attrs.get("class")).toBe("door-mark");
      expect(textOf(mark!).trim()).toBe("");
      expect(elements(mark!).find((e) => e.tag === "svg")?.attrs.get("aria-hidden")).toBe("true");
      expect(title?.tag).toBe("h1");
      expect(inCard(all.find((e) => e.tag === "input" && e.attrs.get("type") === "password"))).toBe(true);
    }
    // Signed in, the menu is the way around, with no mark of its own above the title.
    const signedIn = elements(parseHtml(await page("/requests")));
    expect(signedIn.find((e) => e.tag === "body")?.attrs.get("class")).toBe("shell");
    expect(signedIn.some((e) => e.attrs.get("class") === "door-mark")).toBe(false);
    const caring = elements(parseHtml(await (await get(t, "/care", careCookie)).text()));
    expect(caring.some((e) => e.attrs.get("class") === "door-mark")).toBe(false);
  });

  it("a footer says which timezone times are in only where a family is known: not before signing in", async () => {
    const footer = (html: string) => textOf(elements(parseHtml(html)).find((e) => e.tag === "footer") ?? parseHtml("")).replace(/\s+/g, " ").trim();
    for (const html of await Promise.all([page("/login", false), page(`/invite/${invite}`, false), page("/care/login", false), page(`/care/join/${careLink}`, false)])) {
      expect(footer(html)).not.toContain("Times are in");
    }
    expect(footer(await page("/login", false))).toBe("Belay keeps each family's data on this server only.");
    expect(footer(await page("/requests"))).toMatch(/^Times are in America\/New_York \(UTC-05:00\)\. Belay keeps this family's data on this server only\.$/);
    expect(footer(await (await get(t, "/care", careCookie)).text())).toContain("Times are in America/New_York (UTC-05:00). A parent chose what you can see and do here.");
  });

  it("a form's error is an alert, and the warnings that stand don't take the focus from it", async () => {
    const all = elements(parseHtml(await after(`${base}/hardening`, { factory_reset: "1", confirm: "" })));
    const error = all.find((e) => e.attrs.get("class") === "notice error");
    expect(error?.attrs.get("role")).toBe("alert");
    expect(error?.attrs.has("data-standing")).toBe(false);
  });

  it("draws the stages as a route: a list with one link for each stage, Off belay last, the drawings hidden", async () => {
    const route = elements(parseHtml(await page("/stages"))).find((e) => e.tag === "ol" && (e.attrs.get("class") ?? "").split(" ").includes("route"));
    // A list for VoiceOver too, which drops the role of one without list-style.
    expect(route?.attrs.get("role")).toBe("list");
    const inRoute = route ? elements(route) : [];
    const stops = inRoute.filter((e) => e.tag === "li");
    expect(stops.length).toBeGreaterThan(1);
    for (const li of stops) expect(elements(li).filter((e) => e.tag === "a").length).toBe(1);
    const last = stops.at(-1);
    expect((last ? elements(last).find((e) => e.tag === "a") : undefined)?.attrs.get("href")).toBe("/stages/off-belay");
    for (const svg of inRoute.filter((e) => e.tag === "svg")) expect(svg.attrs.get("aria-hidden")).toBe("true");
  });

  it("Activity: each line has who did it as a drawing beside their name, hidden from a screen reader, and its entry's anchor", async () => {
    const lines = elements(parseHtml(await page("/activity?reads=1"))).filter((e) => e.attrs.get("class") === "change event");
    expect(lines.length).toBeGreaterThan(5);
    const kinds = new Set<string>();
    for (const line of lines) {
      const inLine = elements(line);
      const actors = inLine.filter((e) => /^actor by-/.test(e.attrs.get("class") ?? ""));
      expect(actors).toHaveLength(1);
      kinds.add(actors[0]?.attrs.get("class") ?? "");
      expect((actors[0] ? elements(actors[0]) : []).map((e) => [e.tag, e.attrs.get("aria-hidden")])[0]).toEqual(["svg", "true"]);
      // On the line, or, where sign-ins share a line, on each one's time.
      expect(line.attrs.get("id") ?? inLine.find((e) => e.tag === "time")?.attrs.get("id")).toMatch(/^entry-\d+$/);
    }
    expect([...kinds].sort()).toEqual(["actor by-ai", "actor by-caregiver", "actor by-parent", "actor by-phone"]);
  });
});

/**
 * The stylesheet's custom properties, light and dark: a colour each, as app.css names it, either
 * itself or brand.css's token (`var(--bl-…)`, the pages' one set of colours), resolved.
 */
function themes(css: string, brand: string): { light: Record<string, string>; dark: Record<string, string> } {
  const vars = (block: string) => Object.fromEntries([...block.matchAll(/(--[\w-]+):\s*([^;]+);/g)].map((m) => [m[1] ?? "", (m[2] ?? "").trim().toLowerCase()]));
  const root = (sheet: string) => vars(/:root\s*\{([^}]*)\}/.exec(sheet)?.[1] ?? "");
  const darkRoot = (sheet: string) => vars(/@media \(prefers-color-scheme: dark\)\s*\{\s*:root\s*\{([^}]*)\}/.exec(sheet)?.[1] ?? "");
  const tokens = { light: root(brand), dark: { ...root(brand), ...darkRoot(brand) } };
  const ours = { light: root(css), dark: { ...root(css), ...darkRoot(css) } };
  const resolve = (theme: "light" | "dark") =>
    Object.fromEntries(
      Object.entries(ours[theme]).map(([name, value]) => {
        const token = /^var\((--bl-[\w-]+)\)$/.exec(value)?.[1];
        return [name, token ? (tokens[theme][token] ?? "") : value];
      }),
    );
  return { light: resolve("light"), dark: resolve("dark") };
}

/** A stylesheet's style rules: each one's selector and declarations, and the @media rules it's inside. */
function styleRules(sheet: string): { selector: string; body: string; media: string }[] {
  const out: { selector: string; body: string; media: string }[] = [];
  const open: string[] = [];
  let text = "";
  for (const ch of sheet.replace(/\/\*[\s\S]*?\*\//g, "")) {
    if (ch === "{") {
      open.push(text.trim());
      text = "";
    } else if (ch === "}") {
      const prelude = open.pop() ?? "";
      if (!prelude.startsWith("@")) out.push({ selector: prelude, body: text, media: open.filter((p) => p.startsWith("@media")).join(" ") });
      text = "";
    } else {
      text += ch;
    }
  }
  return out;
}

function contrast(a: string, b: string): number {
  const lum = (hex: string) => {
    const [r, g, b2] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
    return 0.2126 * (r ?? 0) + 0.7152 * (g ?? 0) + 0.0722 * (b2 ?? 0);
  };
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
  return ((hi ?? 0) + 0.05) / ((lo ?? 0) + 0.05);
}

describe("the stylesheet", () => {
  const css = readFileSync(new URL("../src/static/app.css", import.meta.url), "utf8");
  const brand = readFileSync(new URL("../src/static/brand.css", import.meta.url), "utf8");

  it("follows the reader's text size: the root's isn't in px", () => {
    const root = /:root\s*\{([^}]*)\}/.exec(css)?.[1] ?? "";
    expect(root).toMatch(/font-size:\s*100%/);
  });

  it("keeps the screen-time chart's bar height off the header's inner .bar", () => {
    // A bare `.bar { … height … }` squeezed the header on every page. Every rule, one after another.
    for (const rule of styleRules(css)) {
      if (/\.bar\b/.test(rule.selector) && /height/.test(rule.body)) expect(rule.selector, "a .bar rule with a height").toMatch(/\.barrow > \.bar/);
    }
  });

  it("lets the hidden attribute hide a button", () => {
    expect(css).toMatch(/\[hidden\]\s*\{\s*display:\s*none\s*!important;\s*\}/);
  });

  it("keeps the chat's conversation inside the page: a message's column doesn't grow to fit a card", () => {
    // An `auto` column grew to the help card's three buttons side by side, past a 320px phone's edge.
    const msg = styleRules(css).find((r) => r.selector === ".msg" && r.media === "");
    expect(msg?.body).toMatch(/grid-template-columns:\s*minmax\(0,\s*1fr\)/);
  });

  it("on a wide screen, puts the page beside the sidebar, and keeps lines of words and a form's fields to a width that reads", () => {
    const rules = styleRules(css);
    const main = rules.filter((r) => r.media.includes("min-width: 60em") && r.selector.split(",").map((s) => s.trim()).includes("body.shell > main"));
    expect(main.map((r) => r.body).join(";")).toMatch(/margin-inline:\s*0(;|\s|$)/);
    expect(rules.find((r) => r.selector === "form.stack > *" && r.media === "")?.body).toMatch(/max-width:\s*\d+(\.\d+)?rem/);
    expect(rules.find((r) => r.selector.startsWith("main p,") && r.media === "")?.body).toMatch(/max-width:\s*\d+(\.\d+)?rem/);
  });

  it("keeps a list's rows inside their card on a 320px phone: a row's column doesn't grow to fit its form", () => {
    // A caller's "Their name" and "Add as contact", in a `1fr` column, pushed past the card's edge.
    const rules = styleRules(css);
    const change = rules.filter((r) => r.selector === ".change" && /grid-template-columns/.test(r.body));
    expect(change.map((r) => r.media)).toEqual(["", expect.stringContaining("max-width")]);
    for (const rule of change) expect(rule.body, rule.media).toMatch(/grid-template-columns:[^;]*minmax\(0,\s*1fr\)\s*(;|$)/);
    expect(rules.find((r) => r.selector === "form.row.inline")?.body).toMatch(/min-width:\s*0/);
  });

  it("stops everything it animates for a reader who asks for less motion", () => {
    const all = styleRules(css);
    const reduced = (r: { media: string }) => r.media.includes("prefers-reduced-motion: reduce");
    const selectors = (r: { selector: string }) => r.selector.split(",").map((s) => s.trim());
    const stopped = new Set(all.filter((r) => reduced(r) && /(^|;)\s*animation:\s*none\b/.test(r.body)).flatMap(selectors));
    const moving = all.filter((r) => !reduced(r) && /(^|;)\s*animation:(?!\s*none\b)/.test(r.body)).flatMap(selectors);
    // The More sheet sliding up, the chat's dots, a sign-in page rising in.
    expect(moving).toEqual(expect.arrayContaining([".more-sheet", ".working .dots i", "body.door main.narrow"]));
    for (const selector of moving) expect(stopped.has(selector), selector).toBe(true);
  });

  it.each(["light", "dark"] as const)("has the contrast WCAG asks for, %s", (theme) => {
    const c = themes(css, brand)[theme];
    const need = (fg: string, bg: string, min: number) => {
      expect(c[fg], fg).toMatch(/^#[0-9a-f]{6}$/);
      expect(c[bg], bg).toMatch(/^#[0-9a-f]{6}$/);
      expect(contrast(c[fg] ?? "", c[bg] ?? ""), `${fg} on ${bg}`).toBeGreaterThanOrEqual(min);
    };
    for (const bg of ["--bg", "--card"]) {
      need("--text", bg, 4.5);
      need("--muted", bg, 4.5);
      need("--accent", bg, 4.5);
      need("--link", bg, 4.5);
      need("--bad", bg, 4.5);
      need("--warn", bg, 4.5);
      need("--ok", bg, 4.5);
      need("--off", bg, 4.5);
      // A field's border, and a focus ring, against what's around them (WCAG 1.4.11).
      need("--field", bg, 3);
      need("--focus", bg, 3);
      // Screen time's chart: its bars, and the hatch for times Belay couldn't count.
      need("--bar", bg, 3);
      need("--gap", bg, 3);
    }
    need("--text", "--chip", 4.5);
    need("--muted", "--chip", 4.5);
    need("--link", "--chip", 4.5);
    need("--accent-text", "--accent", 4.5);
    // A quiet button's words on its teal wash; a notice's, a chip's and a quote's words on theirs.
    need("--link", "--accent-soft", 4.5);
    for (const wash of ["--accent-soft", "--tint-ok", "--tint-warn", "--tint-bad", "--tint-kid", "--tint-ai"]) need("--text", wash, 4.5);
    // A phone's state, in its colour on its own wash.
    need("--ok", "--tint-ok", 4.5);
    need("--warn", "--tint-warn", 4.5);
    need("--bad", "--tint-bad", 4.5);
    expect(contrast("#ffffff", c["--bad-fill"] ?? ""), "white on --bad-fill").toBeGreaterThanOrEqual(4.5);
  });
});
