/**
 * A phone's web and its other settings over MCP, the chat's among them (docs/mcp.md, "Every action
 * on the parent page, from the chat"): change_web_filter and change_phone. Each applies a change
 * at once only when every part of it tightens (a filter where there was none, Chrome managed or
 * stricter, a blocked site, only listed sites, browsers hidden; new apps waiting for a parent again,
 * a setting locked that protection locks), and otherwise records a proposal a parent approves
 * (mcp/parts.ts). Hardening, a custom Private DNS host, maintenance, protection in one step and the
 * rest of the parent page's own are never here: open_parent_page has a button to them.
 */
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import type { Deps } from "../deps.js";
import { packageName, ruleId } from "../device/schemas.js";
import { COLLECTED, keptFor } from "../family/collection.js";
import { mobileDataSettings } from "../family/mobiledata/store.js";
import { networkSettings, privateDomainsOf } from "../family/network/store.js";
import { typedWebsite } from "../family/network/domains.js";
import { LOCKABLE, PHONE_NAME_MAX, type PhonePart, screenTimeZone } from "../family/parts/phone.js";
import { type WebPart, chromeOf } from "../family/parts/web.js";
import { DNS_FILTERS, LIMITS, MORE_TIME_CHOICES, getRules, preDecisions } from "../family/policy.js";
import { AGREEMENT_LIMITS, currentAgreement } from "../family/screentime/agreement.js";
import { extraSince, phoneDay, phoneRules } from "../family/screentime/rules.js";
import { getSettings } from "../settings.js";
import { oneLine } from "../text.js";
import { TIGHTEN, applyOrPropose, categoryOff, isRefusal, phoneNamed, refusal, refusedBy } from "./parts.js";
import type { Caller } from "./server.js";

const deviceParam = z.string().min(1).max(100).describe("The phone's name, as list_devices shows it");
const reasonParam = z.string().min(1).max(1000).describe("Why, for the parent");
const site = z
  .string()
  .min(1)
  .max(LIMITS.urlPattern)
  .regex(/^\S+$/, "a site without spaces, like example.com");
const sites = z.array(site).max(50);
const domains = z.array(z.string().min(1).max(253)).max(20);
const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "a time like 04:00");

export function registerPhoneTools(server: McpServer, deps: Deps, caller: Caller): void {
  const { db } = caller;
  const scopeOn = (scope: "network" | "apps" | "agreement") => getSettings(db).aiScopes[scope];

  // ── change_web_filter ──────────────────────────────────────────────

  server.registerTool(
    "change_web_filter",
    {
      title: "Change the web filter",
      description:
        "A phone's web: Belay's filter, Chrome (Belay manages it: settings, blocked sites, only listed sites), hiding browsers; with the Network category, network logging and private websites. A change that only tightens applies at once: only when the parent asks. The rest is a proposal a parent approves.",
      inputSchema: {
        device: deviceParam,
        change: z.strictObject({
          filter: z.enum(["cleanbrowsing", "adguard", "off"]).optional(),
          manage_chrome: z.boolean().optional(),
          incognito: z.boolean().optional(),
          safe_search: z.boolean().optional(),
          safe_sites: z.boolean().optional().describe("Chrome's adult-site filter"),
          downloads: z.boolean().optional(),
          youtube: z.enum(["off", "moderate", "strict"]).optional().describe("Restricted Mode"),
          block_sites: sites.optional().describe("Like example.com"),
          unblock_sites: sites.optional(),
          only_listed_sites: z.boolean().optional(),
          list_sites: sites.optional(),
          unlist_sites: sites.optional(),
          hide_browsers: z.boolean().optional(),
          network_logging: z.boolean().optional(),
          private_websites: z.strictObject({ add: domains.optional(), remove: domains.optional() }).optional().describe("Sites logging never notes"),
        }),
        reason: reasonParam,
      },
      annotations: { ...TIGHTEN, idempotentHint: false },
    },
    ({ device, change, reason }) => {
      const row = phoneNamed(deps, db, device);
      if (isRefusal(row)) return row;
      if (row.revoked_at !== null) return refusal(`${row.name} is disconnected, so Belay can't change anything on it.`);
      // Before anything looks at the phone: the same answer whatever its network settings are.
      if ((change.network_logging !== undefined || change.private_websites !== undefined) && !scopeOn("network")) {
        return refusedBy(deps, caller, "change_web_filter", row.id, "category", categoryOff("network"));
      }
      const rules = getRules(db, row.id);
      const chrome = chromeOf(rules.chrome);
      const chromeAsked =
        [change.incognito, change.safe_search, change.safe_sites, change.downloads, change.youtube, change.only_listed_sites].some((v) => v !== undefined) ||
        [change.block_sites, change.unblock_sites, change.list_sites, change.unlist_sites].some((v) => v?.length);
      if (change.manage_chrome === false && chromeAsked) return refusal("Nothing changed: Chrome's settings and sites stop with managing it. Ask for one or the other.");
      if (change.list_sites?.length && chrome.url_allowlist === null && change.only_listed_sites !== true) {
        return refusal("Nothing changed: Chrome opens any site now, so there's no list of the only sites it opens. Add only_listed_sites: true to start one.");
      }
      const parts: WebPart[] = [];
      if (change.filter !== undefined) parts.push({ what: "filter", from: rules.privateDns, to: change.filter === "off" ? null : DNS_FILTERS[change.filter].host });
      // A setting of a Chrome Belay doesn't manage comes with managing it.
      const manage = change.manage_chrome ?? (chromeAsked && rules.chrome === null ? true : undefined);
      if (manage !== undefined) parts.push({ what: "chrome", from: rules.chrome !== null, to: manage });
      const flags = { incognito: change.incognito, safe_search: change.safe_search, safe_sites: change.safe_sites, allow_downloads: change.downloads };
      for (const [flag, to] of Object.entries(flags) as [keyof typeof flags, boolean | undefined][]) {
        if (to !== undefined) parts.push({ what: "chrome_flag", flag, from: chrome[flag], to });
      }
      if (change.youtube !== undefined) parts.push({ what: "youtube", from: chrome.youtube_restrict, to: change.youtube });
      if (change.only_listed_sites !== undefined) parts.push({ what: "only_allowed", from: chrome.url_allowlist !== null, to: change.only_listed_sites });
      const listed = (list: "blocked" | "allowed", s: string) => (list === "blocked" ? chrome.url_blocklist : (chrome.url_allowlist ?? [])).includes(s);
      const sitePart = (list: "blocked" | "allowed", to: boolean) => (s: string) => parts.push({ what: "site", list, site: s, from: listed(list, s), to });
      [...new Set(change.block_sites)].forEach(sitePart("blocked", true));
      [...new Set(change.unblock_sites)].forEach(sitePart("blocked", false));
      [...new Set(change.list_sites)].forEach(sitePart("allowed", true));
      [...new Set(change.unlist_sites)].forEach(sitePart("allowed", false));
      if (change.hide_browsers !== undefined) parts.push({ what: "hide_browsers", from: rules.hideBrowsers, to: change.hide_browsers });
      if (change.network_logging !== undefined) parts.push({ what: "logging", from: networkSettings(db, row.id)?.enabled ?? false, to: change.network_logging });
      const privateNow = change.private_websites ? privateDomainsOf(db, row.id) : [];
      for (const [typed, to] of [...(change.private_websites?.add ?? []).map((s) => [s, true] as const), ...(change.private_websites?.remove ?? []).map((s) => [s, false] as const)]) {
        // The name as a parent would type it: what's wrong with it is the same whatever the phone has.
        const name = typedWebsite(typed);
        if ("problem" in name) return refusal(`Nothing changed. ${name.problem}`);
        parts.push({ what: "private", site: name.domain, from: privateNow.includes(name.domain), to });
      }
      if (!parts.length) return refusal("Nothing to change: say what to change.");
      return applyOrPropose(deps, caller, { tool: "change_web_filter", kind: "web", phone: row, parts, reason, direct: true });
    },
  );

  // ── change_phone ───────────────────────────────────────────────────

  server.registerTool(
    "change_phone",
    {
      title: "Change a phone's settings",
      description:
        "A phone's other settings. new_apps ask and locking a setting apply at once: only when the parent asks. The rest is a proposal a parent approves. The kid reads blocked_screen_message and agreement (with the Stage and agreement category); clear_before_install (rules of apps not installed) needs the Apps category; stop_collecting deletes what's kept.",
      inputSchema: {
        device: deviceParam,
        change: z.strictObject({
          name: z.string().min(1).max(PHONE_NAME_MAX).optional(),
          new_apps: z.enum(["ask", "allow"]).optional().describe("ask: new apps wait for a parent"),
          locks: z.partialRecord(z.enum(LOCKABLE), z.boolean()).optional().describe("true locks a setting, false unlocks it"),
          blocked_screen_message: z.string().min(1).max(LIMITS.supportMessage).nullable().optional(),
          measure_screen_time: z.boolean().optional(),
          screen_time_zone: z.string().min(1).max(64).optional().describe('"phone", or a timezone like America/Toronto'),
          day_starts: hhmm.optional(),
          extra_time: z.strictObject({ minutes: z.literal(MORE_TIME_CHOICES), limit: ruleId.or(z.literal("*")).optional().describe('From get_rules; "*" or none: all') }).optional(),
          agreement: z
            .array(z.strictObject({ title: z.string().min(1).max(AGREEMENT_LIMITS.title), text: z.string().max(AGREEMENT_LIMITS.text) }))
            .min(1)
            .max(AGREEMENT_LIMITS.sections)
            .optional()
            .describe("Every section"),
          clear_before_install: z.array(packageName).max(50).optional(),
          measure_mobile_data: z.boolean().optional(),
          stop_collecting: z.enum(COLLECTED).optional(),
        }),
        reason: reasonParam,
      },
      annotations: { ...TIGHTEN, idempotentHint: false },
    },
    ({ device, change, reason }) => {
      const row = phoneNamed(deps, db, device);
      if (isRefusal(row)) return row;
      if (row.revoked_at !== null) return refusal(`${row.name} is disconnected, so Belay can't change anything on it.`);
      // Before anything looks at the phone: the same answer whatever it has.
      if (change.agreement && !scopeOn("agreement")) return refusedBy(deps, caller, "change_phone", row.id, "category", categoryOff("agreement"));
      if (change.clear_before_install?.length && !scopeOn("apps")) return refusedBy(deps, caller, "change_phone", row.id, "apps", categoryOff("apps"));
      const now = deps.now();
      const rules = getRules(db, row.id);
      const screen = phoneRules(db, row.id);
      const parts: PhonePart[] = [];
      if (change.name !== undefined) {
        const name = oneLine(change.name, PHONE_NAME_MAX);
        if (!name) return refusal("Nothing changed: name the phone.");
        parts.push({ what: "name", from: row.name, to: name });
      }
      if (change.new_apps !== undefined) parts.push({ what: "new_apps", from: rules.newApps, to: change.new_apps });
      for (const [r, to] of Object.entries(change.locks ?? {}) as [(typeof LOCKABLE)[number], boolean][]) parts.push({ what: "lock", restriction: r, from: rules.restrictions[r], to });
      if (change.blocked_screen_message !== undefined) parts.push({ what: "blocked_message", from: rules.supportMessage, to: change.blocked_screen_message });
      if (change.measure_screen_time !== undefined) parts.push({ what: "measure_screen_time", from: screen.settings.measure, to: change.measure_screen_time });
      if (change.screen_time_zone !== undefined) {
        if (!screenTimeZone(change.screen_time_zone)) return refusal('Nothing changed: screen_time_zone is "phone" (the phone\'s own) or a time zone like America/Toronto.');
        parts.push({ what: "screen_time_zone", from: screen.settings.zone, to: change.screen_time_zone });
      }
      if (change.day_starts !== undefined) parts.push({ what: "day_starts", from: screen.settings.day_starts, to: change.day_starts });
      if (change.extra_time) {
        const limit = change.extra_time.limit ?? "*";
        const named = limit === "*" ? null : screen.rules.limits.find((l) => l.id === limit);
        if (limit !== "*" && !named) return refusal(`Nothing changed: no limit on ${row.name} has the id ${limit}. get_rules lists them.`);
        const day = phoneDay(db, row.id, now);
        const given = extraSince(db, row.id, day)
          .filter((e) => e.day === day && e.limit_id === limit)
          .reduce((n, e) => n + e.minutes, 0);
        parts.push({ what: "extra_time", limit, limit_name: named?.name ?? "every limit", minutes: change.extra_time.minutes, day, from: given, to: given + change.extra_time.minutes });
      }
      if (change.agreement) parts.push({ what: "agreement", from: currentAgreement(db, row.id)?.version ?? null, to: change.agreement });
      const before = change.clear_before_install?.length ? preDecisions(db, row.id) : [];
      for (const pkg of new Set(change.clear_before_install)) {
        const d = before.find((x) => x.package === pkg);
        if (!d) return refusal(`Nothing changed: ${row.name} has no rule for ${pkg} waiting for it to be installed.`);
        parts.push({ what: "before_install", package: pkg, from: d.state === "blocked" ? "blocked" : "allowed", to: null });
      }
      if (change.measure_mobile_data !== undefined) parts.push({ what: "measure_mobile_data", from: mobileDataSettings(db, row.id)?.measure ?? false, to: change.measure_mobile_data });
      if (change.stop_collecting !== undefined) parts.push({ what: "stop_collecting", category: change.stop_collecting, from: keptFor(db, row.id, change.stop_collecting, now).anything, to: false });
      if (!parts.length) return refusal("Nothing to change: say what to change.");
      return applyOrPropose(deps, caller, { tool: "change_phone", kind: "phone", phone: row, parts, reason, direct: true });
    },
  );
}

