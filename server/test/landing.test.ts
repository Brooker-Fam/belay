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
import { PITCHES, REPO } from "../src/web/landing/page.js";
import { ROBOTS } from "../src/web/landing.js";
import { elements, parseHtml, structureProblems } from "./html.js";
import { ORIGIN, get, postForm, signIn, testServer } from "./helpers.js";

const on = (config: Partial<Config> = {}) => testServer({ config: { landing: true, ...config } });

/** A page's words, with Hono's entities read back. */
const words = async (res: Response) =>
  (await res.text()).replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");

const STATIC = ["brand.css", "art.css", "landing.css", "landing.js"] as const;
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
    expect(without).toContain("Belay's server never calls an AI itself.");
    expect(without).toContain("The server never calls an AI and never sends your family's data anywhere in readable form.");
    expect(without).not.toContain("AI Gateway");
    const chat = { apiKey: "made-up-key", model: DEFAULT_CHAT_MODEL, budgets: { ...CHAT_BUDGET_DEFAULTS } };
    const withChat = await words(await get(on({ chat }), "/"));
    expect(withChat).toContain("Ask Belay's chat, your own AI app, or neither");
    expect(withChat).toContain("goes to its AI model through Vercel's AI Gateway, which must keep none of it and train on none of it.");
    expect(withChat).toContain("except to the chat's AI model once a parent turns the chat on.");
    expect(withChat).not.toContain("never calls an AI");
    expect(withChat).not.toContain("made-up-key");
    // How it works' last move names the chat only where there is one.
    expect(without).toContain("change the rules on your parent page, or by asking your AI app.");
    expect(withChat).toContain("change the rules on your parent page, or by asking Belay's chat or your own AI app.");
  });

  it("starts How it works with an account here where a family can sign up, and with a server of their own where it can't", async () => {
    const closed = await words(await get(on(), "/"));
    expect(closed).toContain("<h3>Run your Belay server</h3>");
    expect(closed).toContain("<li>Somewhere to run the server: Fly.io, Railway, a small VPS or a computer at home</li>");
    expect(closed).not.toContain("Sign up, or run your own");
    const open = on({ signup: "open", operator: "the Quill family" });
    await signIn(open, "wren", "Wren");
    const opened = await words(await get(open, "/"));
    expect(opened).toContain("<h3>Sign up, or run your own</h3>");
    expect(opened).toContain(
      "Make your family's account here, at belay.example.org. The Quill family runs it, and keeps each family's data walled off from the others'. Or run your own Belay server: one Docker image, on Fly.io, Railway, a small server you rent, or a computer at home.",
    );
    expect(opened).toContain("<li>An account here, or somewhere to run your own server: Fly.io, Railway, a small VPS or a computer at home</li>");
    const invite = on({ signup: "invite", operator: "the Quill family" });
    await signIn(invite, "wren", "Wren");
    expect(await words(await get(invite, "/"))).toContain("With a sign-up link from the Quill family, make your family's account here, at belay.example.org. They run it,");
    // Full, the first move is a server of their own again: there's no sign-up behind an account here.
    const full = on({ signup: "open", operator: "the Quill family", maxFamilies: 1 });
    await signIn(full, "wren", "Wren");
    expect(await words(await get(full, "/"))).toContain("<h3>Run your Belay server</h3>");
  });

  it("is / for GET and HEAD without a session cookie", async () => {
    const t = on();
    const res = await get(t, "/");
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("text/html; charset=UTF-8");
    const html = await words(res);
    expect(html).toContain("Belay holds the rope <span class=\"ld-nowrap\">while your kid climbs.</span>");
    expect(html).toContain("Parental controls your kid can see, that loosen as they grow.");
    expect(html).toContain("Works with your own AI app, like Claude, or none.");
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

  it("says what it is to search engines and link previews, at this server's address", async () => {
    const t = on();
    const html = await words(await get(t, "/"));
    expect(html).toContain("<title>Belay: parental controls your kid can see</title>");
    expect(html).toMatch(/<meta name="description" content="Open-source parental controls for a kid's first Android phone\./);
    expect(html).toContain(`<link rel="canonical" href="${ORIGIN}/"/>`);
    expect(html).toContain(`<meta property="og:url" content="${ORIGIN}/"/>`);
    expect(html).toContain('<meta property="og:title" content="Belay holds the rope while your kid climbs"/>');
  });

  it("has every pitch, the game, and its buttons: sign in and run it yourself, where sign-up is closed", async () => {
    const t = on();
    const html = await words(await get(t, "/"));
    for (const [id] of PITCHES) expect(html).toContain(`id="${id}"`);
    expect(html).toContain('id="climb"');
    expect(html).toContain('<a class="bl-btn bl-btn-primary" href="/login">Sign in</a>');
    expect(html).toContain('<a class="bl-btn bl-btn-secondary" href="https://github.com/brooker-fam/belay/blob/main/docs/server.md">Run it yourself</a>');
    expect(html).toContain("Hosted accounts at belay.example.org are in early testing, so sign-up isn't open.");
    expect(html).not.toContain('href="/signup"');
    expect(html).not.toContain("Sign up");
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
    const name = /<p class="ld-game-intro">\s*(\w+) climbs; you hold the rope\./.exec(html)?.[1] ?? "";
    expect(KID_NAMES).toContain(name);
    expect(html).toContain('data-scene="');
  });
});
