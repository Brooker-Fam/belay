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
import { elements, parseHtml, structureProblems, textOf, type El } from "./html.js";
import { ORIGIN, get, postForm, signIn, testServer } from "./helpers.js";

const on = (config: Partial<Config> = {}) => testServer({ config: { landing: true, ...config } });

/** A page's words, with Hono's entities read back. */
const words = async (res: Response) =>
  (await res.text()).replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");

const STATIC = ["brand.css", "art.css", "landing.css", "landing.js"] as const;
const GUIDE = `${REPO}/blob/main/docs/guide.md`;
const staticFile = (name: string) => readFileSync(new URL(`../src/static/${name}`, import.meta.url), "utf8");

function byId(all: El[], id: string): El {
  const el = all.find((node) => node.attrs.get("id") === id);
  if (!el) throw new Error(`Missing #${id}`);
  return el;
}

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
  it("explains what connected AI apps can read, and describes hosted chat consent only where chat is enabled", async () => {
    const privacy = async (t: ReturnType<typeof on>) => textOf(byId(elements(parseHtml(await (await get(t, "/")).text())), "privacy"));
    const without = await privacy(on());
    expect(without).not.toContain("Belay's chat");
    const chat = { apiKey: "made-up-key", model: DEFAULT_CHAT_MODEL, budgets: { ...CHAT_BUDGET_DEFAULTS } };
    const enabled = on({ chat });
    const withChat = await privacy(enabled);
    for (const disclosure of [/permission/i, /Vercel's AI Gateway/, /discard the data/i, /out of training/i]) expect(withChat).toMatch(disclosure);
    expect(await words(await get(enabled, "/"))).not.toContain("made-up-key");
    for (const page of [without, withChat]) {
      expect(page).toMatch(/family has its own account/i);
      expect(page).toMatch(/choose which adults/i);
      expect(page).toMatch(/provider can see the phone.s status and rules/i);
      expect(page).toMatch(/choose what else it can read/i);
      expect(page).toMatch(/loosen a rule[^.]*parent's approval/i);
    }
  });

  it("explains hosted setup, Android preparation and the optional self-hosted path", async () => {
    const t = on({ signup: "open", operator: "the Quill family", publicUrl: "https://belaykids.com" });
    await signIn(t, "wren", "Wren");
    const all = elements(parseHtml(await (await get(t, "/")).text()));
    const setup = byId(all, "setup");
    const steps = textOf(setup);
    for (const prerequisite of [/computer/i, /USB data cable/i, /Android 12 or (newer|later)/i, /back up/i, /factory[- ]reset/i, /one-time code/i]) expect(steps).toMatch(prerequisite);
    expect(steps).toMatch(/simulated Android 17/i);
    const setupLinks = elements(setup).filter((el) => el.tag === "a").map((el) => el.attrs.get("href"));
    expect(setupLinks).toContain(`${GUIDE}#the-phone`);
    expect(setupLinks).toContain(`${GUIDE}#4-get-belay-onto-the-phone`);
    expect(setupLinks).toContain(`${REPO}/blob/main/docs/server.md`);
    expect(steps).toMatch(/hosted account.*server is already set up/i);
    expect(textOf(byId(all, "main"))).toContain("belaykids.com");
    const faq = textOf(byId(all, "faq"));
    expect(faq).toContain("Invite another parent");
    expect(faq).toContain("every phone in your family");
    expect(faq).toMatch(/saved locations without sending an alert/i);
    expect(faq).toMatch(/Check now.*notice.*current location/i);
    // Other installations name their own parent page.
    const elsewhere = elements(parseHtml(await (await get(on(), "/")).text()));
    expect(textOf(byId(elsewhere, "main"))).toContain(new URL(ORIGIN).host);
  });

  it("shows a kid's example phone beside the headline at /, for a visitor without a session", async () => {
    const t = on();
    const res = await get(t, "/");
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("text/html; charset=UTF-8");
    const all = elements(parseHtml(await res.text()));
    const hero = all.find((el) => el.attrs.get("aria-labelledby") === "hero-title");
    expect(hero).toBeDefined();
    const example = byId(all, "kid");
    expect(elements(hero!)).toContain(example);
    expect(textOf(example)).toContain("What your parent can see");
    expect(elements(example).some((el) => el.attrs.get("role") === "img" && el.attrs.get("aria-label")?.includes("What your parent can see"))).toBe(true);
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
    expect(html).not.toContain('id="hero-title"');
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
    // Comparison links open the providers' own pages only when a visitor follows one.
    const away = all.filter((el) => el.tag === "a" && /^https?:/.test(el.attrs.get("href") ?? "")).map((el) => el.attrs.get("href") ?? "");
    expect(away.length).toBeGreaterThan(5);
    expect(away.filter((href) => !href.startsWith(REPO))).toEqual([
      "https://gabb.com/gabb-phone/",
      "https://support.google.com/families/answer/7101025?hl=en",
      "https://www.bark.us/bark-phone/",
    ]);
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

  it("keeps its questions few and closed, each answered in 40 words or fewer", async () => {
    const all = elements(parseHtml(await (await get(on(), "/")).text()));
    const items = all.filter((el) => el.tag === "details" && el.attrs.get("class") === "ld-faq-item");
    expect(items.length).toBeGreaterThanOrEqual(4);
    expect(items.length).toBeLessThanOrEqual(6);
    for (const item of items) {
      expect(item.attrs.has("open")).toBe(false);
      const answer = item.children.flatMap((c) => (typeof c === "string" ? [c] : c.tag === "summary" ? [] : [textOf(c)])).join(" ");
      expect(answer.split(/\s+/).filter(Boolean).length).toBeLessThanOrEqual(40);
    }
  });

  it("explains how emergency calls and online help requests work at bedtime", async () => {
    const all = elements(parseHtml(await (await get(on(), "/")).text()));
    const phone = elements(byId(all, "phone"));
    const bedtime = phone.find((el) => el.attrs.get("role") === "img" && /bedtime/i.test(el.attrs.get("aria-label") ?? ""));
    expect(bedtime && textOf(bedtime)).toMatch(/I need help.*Emergency card/i);
    const emergency = phone.find((el) => el.tag === "p" && /emergency card/i.test(textOf(el)));
    expect(emergency).toBeDefined();
    const help = textOf(emergency!);
    for (const feature of [/call/i, /bedtime/i, /I need help/i, /Requests/, /online/i]) expect(help).toMatch(feature);
  });

  it("describes what the site filter covers and what parents can tell when a phone stops reporting", async () => {
    const all = elements(parseHtml(await (await get(on(), "/")).text()));
    const features = elements(byId(all, "phone")).filter((el) => el.tag === "li").map(textOf);
    expect(features.some((feature) => /known adult sites/i.test(feature) && /Chrome/.test(feature))).toBe(true);
    expect(features.some((feature) => /battery/i.test(feature) && /internet/i.test(feature) && /last checked in/i.test(feature))).toBe(true);
    expect(features.some((feature) => /new phones.*every 30 minutes/i.test(feature) && /turn sharing off/i.test(feature))).toBe(true);
  });

  it("pairs each first-phone comparison with its provider's source or Belay's setup guide", async () => {
    const all = elements(parseHtml(await (await get(on(), "/")).text()));
    const cards = elements(byId(all, "fit")).filter((el) => el.tag === "a");
    const sources = [
      { name: "Gabb Phone", host: "gabb.com" },
      { name: "Google Family Link", host: "support.google.com" },
      { name: "Bark Phone", host: "www.bark.us" },
      { name: "Belay", host: new URL(GUIDE).host },
    ];
    for (const { name, host } of sources) {
      const link = cards.find((el) => new URL(el.attrs.get("href") ?? "", ORIGIN).host === host);
      expect(link?.parent && textOf(link.parent), name).toContain(name);
    }
  });

  it("says what it is to search engines and link previews, at this server's address", async () => {
    const t = on();
    const html = await words(await get(t, "/"));
    expect(html).toContain("<title>Belay: parental controls your kid can see</title>");
    expect(html).toMatch(/<meta name="description" content="Open-source parental controls for a kid's first Android phone\./);
    expect(html).toContain(`<link rel="canonical" href="${ORIGIN}/"/>`);
    expect(html).toContain(`<meta property="og:url" content="${ORIGIN}/"/>`);
    expect(html).toMatch(/<meta property="og:title" content="[^"]*Belay[^"]*"/);
  });

  it("has every section, the game, and a sign-in for existing families where sign-up is closed", async () => {
    const t = on();
    const html = await words(await get(t, "/"));
    const ids = ["kid", "phone", "stages", "privacy", "fit", "compare", "setup", "faq", "climb", "summit"];
    for (const id of ids) expect(html).toContain(`id="${id}"`);
    // Families can read the setup and FAQ before coming to the optional game.
    const at = ids.map((id) => html.indexOf(`id="${id}"`));
    expect(at).toEqual([...at].sort((a, b) => a - b));
    expect(html.split('<a class="bl-btn bl-btn-primary" href="/login">Parent sign-in</a>')).toHaveLength(3);
    expect(html).toContain('<a class="bl-btn bl-btn-small bl-btn-secondary ld-top-signin" href="/login">Sign in</a>');
    expect(html).toContain("New family sign-ups are closed here. If your family already has an account, you can sign in.");
    expect(html).not.toContain('href="/signup"');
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
    expect(without).toContain(`<a href="${REPO}/blob/main/docs/privacy.md">What Belay collects</a>`);
    const t = on({ privacyUrl: "https://example.org/belay/privacy", termsUrl: "https://example.org/belay/terms" });
    const html = await words(await get(t, "/"));
    expect(html).toContain('<a href="https://example.org/belay/privacy">Read the privacy policy</a>');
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
      for (const always of ["New apps wait for you", "Emergency card", "What your parent can see"]) expect(titles).toContain(always);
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
    expect(html).toContain('<h2 id="game-title">Play the climbing game</h2>');
    const name = /You hold the rope while (\w+) climbs to the bell\./.exec(html)?.[1] ?? "";
    expect(html).toContain("Each numbered hold shows one thing Belay can do for your kid's phone.");
    expect(html).toContain(`Wait for ${name} to call. “Slack!” means give them more rope. “Take!” means pull the rope snug.`);
    expect(html).toContain('data-act="start">Start the climb</button>');
    expect(KID_NAMES).toContain(name);
    expect(html).toContain('data-scene="');
    // Cropped before the climb (landing.css, landing.js), the wall keeps its bottom, where the people are.
    expect(html).toContain('preserveAspectRatio="xMidYMax slice"');
  });
});
