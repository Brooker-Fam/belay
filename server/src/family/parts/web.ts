/**
 * The web, as parts (kind `web`): the web filter (Belay's listed Private DNS filters, or none),
 * whether Belay manages Chrome and each of its settings, the sites Chrome blocks or opens, opening
 * only the listed sites, hiding browsers, and (the Network category's) network logging and the
 * private websites. A filter where there was none, Chrome managed, a stricter Chrome setting, a
 * blocked site, opening only listed sites and hiding browsers tighten: an AI app applies a change
 * made only of those itself (policy.ts's setWeb checks it again). The rest is a parent's to
 * approve. A private website is never named to an AI app, nor is whether a phone has any; nor is
 * whether a site is on Chrome's lists (an AI app reads how many sites each has, not which), so a
 * site's part is never "already" so to an AI app.
 *
 * Chrome holds at most LIMITS.maxUrlPatterns sites a list. The parts are checked together, never
 * cut: as an AI app asks, from the counts it reads (as if every site added is new and every one
 * taken off was there); when a parent approves, against the lists as they are then; and apply
 * refuses a list past it, so no site is reported blocked that isn't.
 */
import { z } from "zod";
import type { DB } from "../../db.js";
import { setNetworkLog, setPrivateWebsite } from "../network/changes.js";
import { networkSettings, privateDomainsOf } from "../network/store.js";
import { type ChromeSettings, LIMITS, type Rules, RuleRefused, SAFE_CHROME, dnsFilterName, getRules, setWeb } from "../policy.js";
import { type Area, type Line, type Reader, capital, sees } from "./core.js";

const site = z.string().min(1).max(LIMITS.urlPattern);
const CHROME_FLAGS = ["incognito", "safe_search", "safe_sites", "allow_downloads"] as const;
type ChromeFlag = (typeof CHROME_FLAGS)[number];
const YOUTUBE = ["off", "moderate", "strict"] as const;

export const WebPart = z.discriminatedUnion("what", [
  z.strictObject({ what: z.literal("filter"), from: z.string().max(253).nullable(), to: z.string().max(253).nullable() }),
  z.strictObject({ what: z.literal("chrome"), from: z.boolean(), to: z.boolean() }),
  z.strictObject({ what: z.literal("chrome_flag"), flag: z.enum(CHROME_FLAGS), from: z.boolean(), to: z.boolean() }),
  z.strictObject({ what: z.literal("youtube"), from: z.enum(YOUTUBE), to: z.enum(YOUTUBE) }),
  z.strictObject({ what: z.literal("site"), list: z.enum(["blocked", "allowed"]), site, from: z.boolean(), to: z.boolean() }),
  z.strictObject({ what: z.literal("only_allowed"), from: z.boolean(), to: z.boolean() }),
  z.strictObject({ what: z.literal("hide_browsers"), from: z.boolean(), to: z.boolean() }),
  z.strictObject({ what: z.literal("logging"), from: z.boolean(), to: z.boolean() }),
  z.strictObject({ what: z.literal("private"), site: z.string().min(1).max(253), from: z.boolean(), to: z.boolean() }),
]);
export type WebPart = z.infer<typeof WebPart>;

/**
 * Chrome's settings while Belay manages Chrome; while it doesn't, Belay's safe settings, which
 * managing starts from (a change to one of them on an unmanaged Chrome comes with managing it).
 */
export const chromeOf = (chrome: ChromeSettings | null): ChromeSettings => chrome ?? { ...SAFE_CHROME };

/** Whether `to` is the stricter value of a Chrome setting. */
const STRICTER: Record<ChromeFlag, boolean> = { incognito: false, safe_search: true, safe_sites: true, allow_downloads: false };

const FLAG_WORDS: Record<ChromeFlag, Record<"true" | "false", string>> = {
  incognito: { false: "no incognito tabs in Chrome", true: "incognito tabs allowed in Chrome" },
  safe_search: { true: "SafeSearch forced in Chrome", false: "SafeSearch no longer forced in Chrome" },
  safe_sites: { true: "adult sites filtered in Chrome", false: "adult sites no longer filtered in Chrome" },
  allow_downloads: { false: "no downloads in Chrome", true: "downloads allowed in Chrome" },
};

const YOUTUBE_WORDS: Record<(typeof YOUTUBE)[number], string> = { off: "unrestricted", moderate: "Restricted Mode (moderate)", strict: "Restricted Mode (strict)" };

const filterName = (host: string | null): string => dnsFilterName(host) ?? "none";

function line(p: WebPart, reader: Reader): Line {
  switch (p.what) {
    case "filter":
      if (p.to === null) return { effect: "loosens", words: `Turn off the web filter (${filterName(p.from)})` };
      if (p.from === null) return { effect: "tightens", words: `Turn on the web filter: ${filterName(p.to)}` };
      return { effect: "neither", words: `Switch the web filter from ${filterName(p.from)} to ${filterName(p.to)}` };
    case "chrome":
      return p.to
        ? { effect: "tightens", words: "Manage Chrome, starting from Belay's safe settings (no incognito tabs, SafeSearch, adult sites filtered, YouTube strict, no downloads)" }
        : { effect: "loosens", words: "Stop managing Chrome: Belay's Chrome settings and sites stop" };
    case "chrome_flag":
      return { effect: p.to === STRICTER[p.flag] ? "tightens" : "loosens", words: capital(FLAG_WORDS[p.flag][p.to ? "true" : "false"]) };
    case "youtube":
      return {
        effect: YOUTUBE.indexOf(p.to) > YOUTUBE.indexOf(p.from) ? "tightens" : "loosens",
        words: `YouTube in Chrome: ${YOUTUBE_WORDS[p.to]} (was ${YOUTUBE_WORDS[p.from]})`,
      };
    case "site":
      if (p.list === "blocked") return p.to ? { effect: "tightens", words: `Block ${p.site} in Chrome` } : { effect: "loosens", words: `Unblock ${p.site} in Chrome` };
      return p.to ? { effect: "loosens", words: `Add ${p.site} to the only sites Chrome opens` } : { effect: "tightens", words: `Take ${p.site} off the only sites Chrome opens` };
    case "only_allowed":
      return p.to ? { effect: "tightens", words: "Chrome opens only the listed sites" } : { effect: "loosens", words: "Chrome opens any site again, not only the listed ones" };
    case "hide_browsers":
      return p.to ? { effect: "tightens", words: "Hide every browser" } : { effect: "loosens", words: "Show browsers again" };
    case "logging":
      if (!sees(reader, "network")) return { effect: p.to ? "watches" : "unwatches", words: "A change to network logging" };
      return p.to
        ? { effect: "watches", words: "Turn network logging on: Belay notes which websites and online services each app looks up" }
        : { effect: "unwatches", words: "Turn network logging off" };
    case "private":
      // Never named to an AI app, whatever the categories: nor whether the phone has any.
      if (reader.ai !== null) return { effect: "neither", words: "A change to the private websites" };
      return p.to
        ? { effect: "unwatches", words: `Make ${p.site} private: Belay never notes it, or a name under it` }
        : { effect: "watches", words: `Note ${p.site} again: take it off the private websites` };
  }
}

function now(db: DB, deviceId: string, p: WebPart): unknown {
  const rules = getRules(db, deviceId);
  const chrome = chromeOf(rules.chrome);
  switch (p.what) {
    case "filter":
      return rules.privateDns;
    case "chrome":
      return rules.chrome !== null;
    case "chrome_flag":
      return chrome[p.flag];
    case "youtube":
      return chrome.youtube_restrict;
    case "site":
      return (p.list === "blocked" ? chrome.url_blocklist : (chrome.url_allowlist ?? [])).includes(p.site);
    case "only_allowed":
      return chrome.url_allowlist !== null;
    case "hide_browsers":
      return rules.hideBrowsers;
    case "logging":
      return networkSettings(db, deviceId)?.enabled ?? false;
    case "private":
      return privateDomainsOf(db, deviceId).includes(p.site);
  }
}

const SUBJECTS: Record<WebPart["what"], string> = {
  filter: "the web filter",
  chrome: "whether Belay manages Chrome",
  chrome_flag: "a Chrome setting",
  youtube: "YouTube's setting in Chrome",
  site: "Chrome's sites",
  only_allowed: "whether Chrome opens only the listed sites",
  hide_browsers: "whether browsers are hidden",
  logging: "network logging",
  private: "the private websites",
};

/** Managing Chrome, then opening only the listed sites, before the sites: a site joins the list they make. */
const first = (p: WebPart) => (p.what === "chrome" ? 0 : p.what === "only_allowed" ? 1 : 2);
/** Stopping managing Chrome ends its settings and sites: a part about them changes nothing then. */
const stopsChrome = (parts: WebPart[]) => parts.some((p) => p.what === "chrome" && !p.to);
const CHROME_PARTS: readonly WebPart["what"][] = ["chrome_flag", "youtube", "site", "only_allowed"];

/**
 * The phone's web settings as the parts leave them, in the order apply makes them. Chrome's lists
 * come whole, however long: one past what Chrome holds is refused (overfull), never cut.
 */
function webAfter(rules: Rules, parts: WebPart[]): { privateDns: string | null; chrome: ChromeSettings | null; hideBrowsers: boolean; web: boolean } {
  let privateDns = rules.privateDns;
  let chrome: ChromeSettings | null = rules.chrome ? structuredClone(rules.chrome) : null;
  let hideBrowsers = rules.hideBrowsers;
  let web = false;
  const managed = (): ChromeSettings => (chrome ??= structuredClone(SAFE_CHROME));
  const stops = stopsChrome(parts);
  for (const p of [...parts].sort((x, y) => first(x) - first(y))) {
    if (stops && CHROME_PARTS.includes(p.what)) continue;
    switch (p.what) {
      case "filter":
        privateDns = p.to;
        web = true;
        break;
      case "chrome":
        chrome = p.to ? managed() : null;
        web = true;
        break;
      case "chrome_flag":
        managed()[p.flag] = p.to;
        web = true;
        break;
      case "youtube":
        managed().youtube_restrict = p.to;
        web = true;
        break;
      case "site": {
        const c = managed();
        if (p.list === "blocked") c.url_blocklist = p.to ? [...new Set([...c.url_blocklist, p.site])] : c.url_blocklist.filter((s) => s !== p.site);
        // While Chrome opens any site there's no list to add to: it opens this one already.
        else if (c.url_allowlist !== null) c.url_allowlist = p.to ? [...new Set([...c.url_allowlist, p.site])] : c.url_allowlist.filter((s) => s !== p.site);
        web = true;
        break;
      }
      case "only_allowed": {
        const c = managed();
        c.url_allowlist = p.to ? (c.url_allowlist ?? []) : null;
        web = true;
        break;
      }
      case "hide_browsers":
        hideBrowsers = p.to;
        web = true;
        break;
      case "logging":
      case "private":
        break;
    }
  }
  return { privateDns, chrome, hideBrowsers, web };
}

/** Why Chrome can't take a list the parts make longer, or null. */
function overfull(before: ChromeSettings | null, after: ChromeSettings | null): string | null {
  if (!after) return null;
  const was = chromeOf(before);
  const lists = [
    ["blocked", was.url_blocklist.length, after.url_blocklist.length],
    ["allowed", was.url_allowlist?.length ?? 0, after.url_allowlist?.length ?? 0],
  ] as const;
  for (const [list, had, n] of lists) {
    if (n > had && n > LIMITS.maxUrlPatterns) return `Chrome's list of ${list} sites would have ${n}: it holds at most ${LIMITS.maxUrlPatterns}.`;
  }
  return null;
}

/**
 * Why Chrome couldn't take the lists, from what an AI app reads of them (how many sites each has,
 * never which): as if every site added is new and every site taken off was there. Its answer is
 * the same whichever sites are on them; a parent's approval checks the lists themselves.
 */
function overfullAsAsked(rules: Rules, parts: WebPart[]): string | null {
  if (stopsChrome(parts)) return null;
  const chrome = chromeOf(rules.chrome);
  const lists = { blocked: { has: chrome.url_blocklist.length, add: 0, remove: 0 }, allowed: { has: chrome.url_allowlist?.length ?? 0, add: 0, remove: 0 } };
  let open = chrome.url_allowlist !== null;
  for (const p of parts) if (p.what === "only_allowed") open = p.to;
  for (const p of parts) {
    // While Chrome opens any site, the listed sites change nothing (apply leaves them out).
    if (p.what !== "site" || (p.list === "allowed" && !open)) continue;
    lists[p.list][p.to ? "add" : "remove"] += 1;
  }
  for (const list of ["blocked", "allowed"] as const) {
    const { has, add, remove } = lists[list];
    if (add > remove && has + add - remove > LIMITS.maxUrlPatterns) {
      return `Chrome's list of ${list} sites holds at most ${LIMITS.maxUrlPatterns}: it has ${has}, and this asks to add ${add}${remove ? ` and take off ${remove}` : ""}.`;
    }
  }
  return null;
}

export const webArea: Area<WebPart> = {
  kind: "web",
  family: false,
  part: WebPart,
  lines: (_db, _deviceId, p, reader) => [line(p, reader)],
  subject: (_db, _deviceId, p) => SUBJECTS[p.what],
  now: (db, deviceId, p) => now(db, deviceId ?? "", p),
  together(db, deviceId, parts, _at, asked) {
    const rules = getRules(db, deviceId ?? "");
    return asked ? overfullAsAsked(rules, parts) : overfull(rules.chrome, webAfter(rules, parts).chrome);
  },
  quiet: (p) => p.what === "private" || p.what === "site",
  apply(ctx, deviceId, parts, who) {
    const id = deviceId ?? "";
    const rules = getRules(ctx.db, id);
    const { privateDns, chrome, hideBrowsers, web } = webAfter(rules, parts);
    const full = overfull(rules.chrome, chrome);
    if (full) throw new RuleRefused(full);
    if (web) setWeb(ctx, id, { privateDns, chrome, hideBrowsers }, who);
    for (const p of parts) {
      if (who.kind === "ai") continue;
      if (p.what === "logging") setNetworkLog(ctx, id, p.to, who);
      if (p.what === "private") setPrivateWebsite(ctx, id, p.site, p.to, who);
    }
    return {};
  },
};
