/**
 * The page about Belay at `/` (BELAY_LANDING=1, web/landing.tsx): only with the setting on, only
 * for GET and HEAD `/` without a session cookie; everything else on the server as it was; its own
 * files from /static and nothing from other sites; the same headers as every page; its sections,
 * buttons and game; and its route, new each visit. How it and sign-up share `/` is in
 * signup.test.ts. Made-up names only.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { CHAT_BUDGET_DEFAULTS, type Config, loadConfig } from "../src/config.js";
import { DEFAULT_CHAT_MODEL } from "../src/chat/prices.js";
import { KID_NAMES, newRoute } from "../src/web/landing/route.js";
import { REPO } from "../src/web/landing/page.js";
import { ROBOTS } from "../src/web/landing.js";
import { elements, parseHtml, structureProblems, textOf } from "./html.js";
import { ORIGIN, get, postForm, signIn, testServer } from "./helpers.js";

const on = (config: Partial<Config> = {}) => testServer({ config: { landing: true, ...config } });

/** A page's words, with Hono's entities read back. */
const words = async (res: Response) =>
  (await res.text()).replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");

const STATIC = ["brand.css", "art.css", "landing.css", "landing.js"] as const;
const GUIDE = `${REPO}/blob/main/docs/guide.md`;
const staticFile = (name: string) => readFileSync(new URL(`../src/static/${name}`, import.meta.url), "utf8");

describe("BELAY_LANDING", () => {
  it("is on only when it's 1", () => {
    const landing = (value?: string) => loadConfig({ BELAY_PUBLIC_URL: "http://localhost:8080", ...(value === undefined ? {} : { BELAY_LANDING: value }) }).landing;
    expect(landing()).toBe(false);
    expect(landing("1")).toBe(true);
    for (const value of ["", "0", "true", "yes", "on", " 1"]) expect(landing(value)).toBe(false);
  });

  it("off, the default: / sends a visitor to sign in, as before, and there's no page about Belay or robots.txt", async () => {
    const t = testServer();
    expect(t.deps.config.landing).toBe(false);
    const res = await get(t, "/");
    expect(res.status).toBe(302);
    expect(res.headers.get("location")).toBe("/login?next=%2F");
    expect((await get(t, "/robots.txt")).headers.get("location")).toBe("/login?next=%2Frobots.txt");
  });
});

describe("the page about Belay", () => {
  it("says what Belay's chat sends only on a server that has it, and otherwise that the server calls no AI", async () => {
    const without = await words(await get(on(), "/"));
    expect(without).toContain("<li>Ask Claude, if you like. You choose what it can read, and its maker sees that.</li>");
    expect(without).toContain("<li>Belay's server never calls an AI itself.</li>");
    expect(without).not.toContain("Belay's chat");
    const chat = { apiKey: "made-up-key", model: DEFAULT_CHAT_MODEL, budgets: { ...CHAT_BUDGET_DEFAULTS } };
    const withChat = await words(await get(on({ chat }), "/"));
    expect(withChat).toContain("<li>Ask Belay's chat or Claude, if you like. You choose what they can read, and the company running the model sees that.</li>");
    expect(withChat).toContain("<li>The chat is off until a parent turns it on. Its providers agreed not to keep what it reads or train on it.</li>");
    expect(withChat).not.toContain("never calls an AI");
    expect(withChat).not.toContain("made-up-key");
    // Either way, an AI only tightens: loosening waits for a parent.
    for (const page of [without, withChat]) expect(page).toContain("<li>AI can tighten a rule, like pausing the phone. Loosening one waits for your tap.</li>");
  });

  it("starts setup with an account here where a family can sign up, and with a server of their own where it can't", async () => {
    const closed = await words(await get(on(), "/"));
    expect(closed).toContain("<h3>Start your server</h3>");
    expect(closed).not.toContain("Sign up, or run your own");
    const open = on({ signup: "open", operator: "the Quill family" });
    await signIn(open, "wren", "Wren");
    const opened = await words(await get(open, "/"));
    expect(opened).toContain("<h3>Sign up, or run your own</h3>");
    expect(opened).toContain("<p>Make your family's account here, or start a server of your own.</p>");
    expect(opened).not.toContain("Start your server");
    const invite = on({ signup: "invite", operator: "the Quill family" });
    await signIn(invite, "wren", "Wren");
    expect(await words(await get(invite, "/"))).toContain("<h3>Sign up, or run your own</h3>");
    // Full, the first step is a server of their own again: there's no sign-up behind an account here.
    const full = on({ signup: "open", operator: "the Quill family", maxFamilies: 1 });
    await signIn(full, "wren", "Wren");
    expect(await words(await get(full, "/"))).toContain("<h3>Start your server</h3>");
  });

  it("is / for GET and HEAD without a session cookie", async () => {
    const t = on();
    const res = await get(t, "/");
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("text/html; charset=UTF-8");
    const html = await words(res);
    expect(html).toContain("Belay holds the rope <span class=\"ld-nowrap\">while your kid climbs.</span>");
    expect(html).toContain("Parental controls for a kid's first Android phone, with rules your kid can see and more freedom as they grow.");
    // Where it stands, said once and plainly, before anything else.
    expect(html).toContain(
      "<b>Still in testing.</b> Belay is free and open source, and made for a used Pixel 8. It runs end to end on the Android 17 emulator but hasn't been tried on a real phone yet.",
    );
    const head = await t.app.request("/", { method: "HEAD" });
    expect(head.status).toBe(200);
    expect(head.headers.get("content-type")).toBe("text/html; charset=UTF-8");
  });

  it("leaves a signed-in parent's / as their Phones page, and sends a stale cookie to sign in, as before", async () => {
    const t = on();
    const before = testServer();
    const sam = await signIn(t);
    const samBefore = await signIn(before);
    const phones = await get(t, "/", sam.cookie);
    expect(phones.status).toBe(200);
    const html = await phones.text();
    expect(html).not.toContain("Belay holds the rope");
    const h1 = (page: string) => /<h1[^>]*>(.*?)<\/h1>/s.exec(page)?.[1];
    expect(h1(html)).toBe(h1(await (await get(before, "/", samBefore.cookie)).text()));
    const stale = await get(t, "/", "__Host-belay=made-up-and-stale");
    expect(stale.status).toBe(302);
    expect(stale.headers.get("location")).toBe("/login?next=%2F");
  });

  it("changes nothing else on the server: every other path answers as it did with the setting off", async () => {
    const t = on();
    const before = testServer();
    const paths = [
      "/login",
      "/setup",
      "/setup?token=made-up",
      "/signup",
      "/invite/made-up",
      "/requests",
      "/settings",
      "/care",
      "/care/login",
      "/static/app.css",
      "/healthz",
      "/.well-known/oauth-authorization-server",
      "/oauth/authorize",
      "/mcp",
      "/api/v1/policy",
    ];
    for (const path of paths) {
      const [now, then] = [await get(t, path), await get(before, path)];
      expect([path, now.status, now.headers.get("location")]).toEqual([path, then.status, then.headers.get("location")]);
    }
    // `/?next=…` is still `/`: the page, with the query ignored.
    expect((await get(t, "/?next=%2Fsettings")).status).toBe(200);
    // Forms to / are the parent pages' as before.
    const [posted, postedBefore] = [await postForm(t, "/", { a: "b" }), await postForm(before, "/", { a: "b" })];
    expect(posted.status).toBe(postedBefore.status);
  });

  it("has the same security headers as every page, and no noindex: it's meant to be found", async () => {
    const t = on();
    const page = await get(t, "/");
    const login = await get(t, "/login");
    for (const name of ["content-security-policy", "x-content-type-options", "x-frame-options", "referrer-policy", "permissions-policy", "cache-control"]) {
      expect([name, page.headers.get(name)]).toEqual([name, login.headers.get(name)]);
    }
    expect(page.headers.get("content-security-policy")).toContain("script-src 'self'");
    expect(page.headers.get("set-cookie")).toBeNull();
    expect(await page.text()).not.toContain("noindex");
    expect(await login.text()).toContain('<meta name="robots" content="noindex"/>');
  });

  it("loads nothing from other sites: its scripts, styles and icon are this server's, and only links go elsewhere", async () => {
    const t = on();
    const html = await (await get(t, "/")).text();
    const all = elements(parseHtml(html));
    const loaded = all.flatMap((el) => {
      if (el.tag === "script") return [el.attrs.get("src") ?? ""];
      if (el.tag === "link" && el.attrs.get("rel") !== "canonical") return [el.attrs.get("href") ?? ""];
      if (["img", "iframe", "source", "video", "audio", "embed", "object"].includes(el.tag)) return [el.attrs.get("src") ?? el.attrs.get("data") ?? ""];
      return [];
    });
    expect(loaded.length).toBeGreaterThanOrEqual(5);
    for (const url of loaded) expect(url).toMatch(/^\/static\/[a-z-]+\.(css|js|svg|png)\?v=[0-9a-f]+$/);
    expect(all.filter((el) => el.tag === "script" && !el.attrs.get("src"))).toEqual([]);
    expect(html).not.toContain(" style=");
    expect(html).not.toMatch(/\son[a-z]+=/);
    // Links out go to Belay's code and docs on GitHub, and nowhere else.
    const away = all.filter((el) => el.tag === "a" && /^https?:/.test(el.attrs.get("href") ?? "")).map((el) => el.attrs.get("href") ?? "");
    expect(away.length).toBeGreaterThan(5);
    for (const href of away) expect(href.startsWith(REPO)).toBe(true);
    // The files fetch nothing either: no web fonts, imports, or addresses but the SVG namespace.
    for (const name of STATIC) {
      const body = staticFile(name).replaceAll("http://www.w3.org/2000/svg", "");
      expect([name, body.match(/https?:\/\/[^\s"')]+/g)]).toEqual([name, null]);
      expect(body).not.toMatch(/@import|@font-face|fetch\(|XMLHttpRequest|sendBeacon|WebSocket|localStorage|document\.cookie/);
    }
  });

  it("serves its files from /static with their types and a version", async () => {
    const t = on();
    const html = await (await get(t, "/")).text();
    for (const name of STATIC) {
      const url = new RegExp(`/static/${name.replace(".", "\\.")}\\?v=[0-9a-f]+`).exec(html)?.[0];
      expect(url, name).toBeDefined();
      const res = await get(t, url ?? "");
      expect(res.status).toBe(200);
      expect(res.headers.get("content-type")).toBe(name.endsWith(".js") ? "text/javascript; charset=utf-8" : "text/css; charset=utf-8");
      expect(await res.text()).toBe(staticFile(name));
    }
  });

  it("is a well-made page: landmarks, one h1, headings in order, names for every control", async () => {
    const t = on();
    const html = await (await get(t, "/")).text();
    expect(structureProblems(html)).toEqual([]);
    for (const landmark of ["<header", "<main id=\"main\"", "<footer", "<nav class=\"ld-nav\" aria-label=\"On this page\""]) expect(html).toContain(landmark);
    expect(html).toContain('<a class="bl-skip" href="#main">');
  });

  it("keeps its questions few and closed, each answered in 40 words or fewer, whatever sign-up is", async () => {
    const open = on({ signup: "open", operator: "the Quill family" });
    const invite = on({ signup: "invite", operator: "the Quill family" });
    await signIn(open, "wren", "Wren");
    await signIn(invite, "wren", "Wren");
    // Closed, open, by invitation, and not set up yet (no family here).
    for (const t of [on(), open, invite, on({ signup: "open", operator: "the Quill family" })]) {
      const all = elements(parseHtml(await (await get(t, "/")).text()));
      const items = all.filter((el) => el.tag === "details" && el.attrs.get("class") === "ld-faq-item");
      expect(items.length).toBeGreaterThanOrEqual(4);
      expect(items.length).toBeLessThanOrEqual(6);
      for (const item of items) {
        expect(item.attrs.has("open")).toBe(false);
        const answer = item.children.flatMap((c) => (typeof c === "string" ? [c] : c.tag === "summary" ? [] : [textOf(c)])).join(" ");
        expect(answer.split(/\s+/).filter(Boolean).length).toBeLessThanOrEqual(40);
      }
    }
  });

  it("says what it is to search engines and link previews, at this server's address", async () => {
    const t = on();
    const html = await words(await get(t, "/"));
    expect(html).toContain("<title>Belay: parental controls your kid can see</title>");
    expect(html).toMatch(/<meta name="description" content="Open-source parental controls for a kid's first Android phone\./);
    expect(html).toContain(`<link rel="canonical" href="${ORIGIN}/"/>`);
    expect(html).toContain(`<meta property="og:url" content="${ORIGIN}/"/>`);
    expect(html).toContain('<meta property="og:title" content="Belay holds the rope while your kid climbs"/>');
  });

  it("has every section, the game, and its buttons: Start here to the guide where sign-up is closed, and Sign in in the header", async () => {
    const t = on();
    const html = await words(await get(t, "/"));
    const ids = ["climb", "kid", "phone", "stages", "privacy", "fit", "setup", "faq", "summit"];
    for (const id of ids) expect(html).toContain(`id="${id}"`);
    // In this order, from the game at the top to the summit at the bottom.
    const at = ids.map((id) => html.indexOf(`id="${id}"`));
    expect(at).toEqual([...at].sort((a, b) => a - b));
    expect(html.split(`<a class="bl-btn bl-btn-primary" href="${GUIDE}">Start here</a>`)).toHaveLength(3);
    expect(html.split('href="/login"')).toHaveLength(2);
    expect(html).toContain('<a class="bl-btn bl-btn-small bl-btn-secondary ld-top-signin" href="/login">Sign in</a>');
    expect(html).toContain(`<p>Not yet. Accounts here are still in testing. You can run your own Belay server today, and <a href="${GUIDE}">the guide</a> walks you through it.</p>`);
    expect(html).not.toContain('href="/signup"');
    expect(html).not.toContain("Sign up");
    expect(html).not.toContain('class="ld-note"');
    // The game's buttons work by script; the words around it carry everything without it.
    for (const act of ["start", "slack", "take", "again", "chalk", "sound", "logbook"]) expect(html).toContain(`data-act="${act}"`);
    expect(html).toContain('<div class="ld-panel" hidden="">');
    expect(html).toContain('aria-pressed="false"');
    expect(html).toContain("<noscript>");
    expect(html).toContain('role="status"');
  });

  it("links the server's privacy policy and terms when they're set, as every page's footer does", async () => {
    const without = await words(await get(on(), "/"));
    expect(without).not.toContain("Privacy policy");
    const t = on({ privacyUrl: "https://example.org/belay/privacy", termsUrl: "https://example.org/belay/terms" });
    const html = await words(await get(t, "/"));
    expect(html).toContain('<a href="https://example.org/belay/privacy">Privacy policy</a>');
    expect(html).toContain('<a href="https://example.org/belay/terms">Terms</a>');
  });

  it("serves a robots.txt that lets crawlers read it, but not the device API, MCP or OAuth", async () => {
    const t = on();
    const res = await get(t, "/robots.txt");
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("text/plain; charset=UTF-8");
    expect(await res.text()).toBe(ROBOTS);
    expect(ROBOTS).toContain("Disallow: /api/");
    expect(ROBOTS).not.toMatch(/Disallow: \/$/m);
  });
});

describe("the route up the wall", () => {
  it("is new each visit, from made-up names and Belay's real features, and always has the three that matter most", () => {
    const routes = Array.from({ length: 40 }, () => newRoute());
    expect(new Set(routes.map((r) => JSON.stringify(r.holds))).size).toBe(40);
    for (const route of routes) {
      expect(KID_NAMES).toContain(route.kid.name);
      expect(route.holds).toHaveLength(8);
      expect(route.stances).toHaveLength(route.holds.length + 1);
      const titles = route.holds.map((h) => h.feature.title);
      expect(new Set(titles).size).toBe(8);
      for (const always of ["New apps wait for you", "911 and 988 always work", "What your parent can see"]) expect(titles).toContain(always);
      // Up the wall, inside it.
      for (let i = 1; i < route.holds.length; i++) expect(route.holds[i]?.y ?? 0).toBeLessThan(route.holds[i - 1]?.y ?? 0);
      for (const p of [...route.holds, ...route.others, ...route.volumes, route.anchor]) {
        expect(p.x).toBeGreaterThan(0);
        expect(p.x).toBeLessThan(400);
        expect(p.y).toBeGreaterThan(0);
        expect(p.y).toBeLessThan(470);
      }
    }
  });

  it("is the same route for the same dice", () => {
    const dice = () => {
      let seed = 7;
      return () => {
        seed = (seed * 16807) % 2147483647;
        return seed / 2147483647;
      };
    };
    expect(newRoute(dice())).toEqual(newRoute(dice()));
  });

  it("draws in the page with the kid's name and nothing from a family", async () => {
    const t = on();
    const html = await words(await get(t, "/"));
    const name = /<p class="ld-game-intro">\s*(\w+) climbs\. You hold the rope\./.exec(html)?.[1] ?? "";
    expect(KID_NAMES).toContain(name);
    expect(html).toContain('data-scene="');
    // Cropped before the climb (landing.css, landing.js), the wall keeps its bottom, where the people are.
    expect(html).toContain('preserveAspectRatio="xMidYMax slice"');
  });
});
