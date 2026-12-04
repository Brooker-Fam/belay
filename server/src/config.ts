import { readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DEFAULT_CHAT_MODEL, priceFor } from "./chat/prices.js";

/** Settings that come from the environment (docs/server.md lists them). */
export interface Config {
  /** The server's public origin, e.g. https://belay.example.org. Phones, QR codes and OAuth use it. */
  publicUrl: string;
  /** Where the SQLite database lives. */
  dataDir: string;
  /** Phase 6: where the versions of Belay a parent may offer the phones are kept, as <sha256>.apk (in the data directory). */
  agentsDir: string;
  host: string;
  port: number;
  /**
   * Behind one reverse proxy, where client addresses for rate limits come from: the last
   * X-Forwarded-For entry (Caddy, a tunnel), or X-Real-IP (Railway's edge sets it). False: the
   * connection's own address.
   */
  trustProxy: TrustProxy;
  /** Extra OAuth redirect URIs to allow, exactly as written. They get no refresh tokens. */
  extraRedirectUris: string[];
  /**
   * Other names that reach this server (BELAY_REDIRECT_FROM), like a www name or the host's own
   * address: a visit to one goes on to the same page at the public URL. Lowercase host names.
   */
  redirectFrom: string[];
  /** Cookies get the Secure flag (and the __Host- prefix) when the public URL is https. */
  secureCookies: boolean;
  /**
   * "Demo: a made-up family. Nothing here is real." on every page (BELAY_DEMO_BANNER=1), and
   * only on a database the demo marked as its own (settings.ts's isDemoDatabase). Only
   * `npm run demo` sets it (docs/demo.md), and it changes nothing else.
   */
  demoBanner: boolean;
  /**
   * A page about Belay at `/` for a visitor without a parent's session cookie (BELAY_LANDING=1,
   * web/landing.tsx), as belaykids.com shows it. Off by default: a family's own server sends that
   * visitor on to sign in, as before.
   */
  landing: boolean;
  /**
   * Sign in with Google for parents (auth/google.ts): the family's own OAuth client, a "Web
   * application" in Google Cloud Console (docs/server.md). Null without one: no page shows it.
   */
  google: GoogleConfig | null;
  /**
   * Who may start a family on this server (BELAY_SIGNUP; docs/server.md, "Hosting families"):
   * `closed`, the default, is a server for one family, made with the setup link; `invite`, a
   * one-time sign-up link from the command line starts each new family; `open`, anyone can, on the
   * landing page. Open or invite only with `operator`, `privacyUrl` and `termsUrl` set.
   */
  signup: Signup;
  /** BELAY_MAX_FAMILIES: sign-up stops at this many families, the operator's own counted. Null: no cap. */
  maxFamilies: number | null;
  /**
   * BELAY_FAMILY_VERSIONS_MB, in bytes: the most each family's versions of Belay take on the
   * server's disk together (family/agent.ts). Adding one removes the oldest to make room, never
   * one offered to a phone that hasn't installed it yet.
   */
  familyVersionsBytes: number;
  /** BELAY_OPERATOR: who runs the server, in the words families see at sign-up, like "the Brooker family". */
  operator: string | null;
  /** BELAY_PRIVACY_URL: the operator's privacy policy, at sign-up and in every page's footer. */
  privacyUrl: string | null;
  /** BELAY_TERMS_URL: the operator's terms, alike. */
  termsUrl: string | null;
  /**
   * The chat on the parent pages (chat/): an AI model through Vercel's AI Gateway, with the
   * server's own key. Null without one: no Chat tab, no chat route, nothing sent anywhere.
   */
  chat: ChatConfig | null;
}

/** BELAY_AI_GATEWAY_API_KEY (or _KEY_FILE), BELAY_CHAT_MODEL and the chat's budgets (docs/server.md). */
export interface ChatConfig {
  /** Sent only to the AI Gateway (chat/gateway.ts); never logged, never on a page. */
  apiKey: string;
  /** Always one with a price (chat/prices.ts), so the budgets can count what it costs. */
  model: string;
  /** In micro-dollars: each family's per day and per month (in its timezone), and the whole server's per calendar month (UTC). */
  budgets: { familyDaily: bigint; familyMonthly: bigint; serverMonthly: bigint };
}

/** BELAY_SIGNUP's choices. */
export type Signup = "closed" | "invite" | "open";

/** BELAY_GOOGLE_CLIENT_ID and BELAY_GOOGLE_CLIENT_SECRET (or _SECRET_FILE). */
export interface GoogleConfig {
  clientId: string;
  /** Sent only to Google's token endpoint; never logged, never on a page. */
  clientSecret: string;
}

export class ConfigError extends Error {
  override name = "ConfigError";
}

/** Which header the one reverse proxy in front writes the client's address to (BELAY_TRUST_PROXY). */
export type TrustProxy = false | "x-forwarded-for" | "x-real-ip" | "fly-client-ip";

/**
 * BELAY_TRUST_PROXY: `1` or `true` (the last X-Forwarded-For entry, as Caddy and the tunnels
 * write it), `x-real-ip` (Railway), `fly-client-ip` (Fly.io, whose last X-Forwarded-For entry is
 * the app's own address), or unset, `0` or `false` (no proxy). Anything else stops the server,
 * since a mistyped value would quietly give every client one shared rate limit.
 */
export function parseTrustProxy(value: string | undefined): TrustProxy {
  const v = value?.trim().toLowerCase() ?? "";
  if (v === "" || v === "0" || v === "false") return false;
  if (v === "1" || v === "true" || v === "x-forwarded-for") return "x-forwarded-for";
  if (v === "x-real-ip" || v === "fly-client-ip") return v;
  throw new ConfigError(`BELAY_TRUST_PROXY must be 1, x-real-ip, fly-client-ip or unset, not: ${value}`);
}

const PRIVATE_V4 = [/^127\./, /^10\./, /^192\.168\./, /^172\.(1[6-9]|2\d|3[01])\./];

/** Loopback or a private address: plain http is allowed there, for testing. */
export function isLocalHost(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, "");
  return host === "localhost" || host.endsWith(".localhost") || host === "::1" || PRIVATE_V4.some((re) => re.test(host));
}

export function parsePublicUrl(value: string | undefined): string {
  if (!value?.trim()) {
    throw new ConfigError("BELAY_PUBLIC_URL is not set. Set it to the server's public address, like https://belay.example.org");
  }
  let url: URL;
  try {
    url = new URL(value.trim());
  } catch {
    throw new ConfigError(`BELAY_PUBLIC_URL isn't a URL: ${value}`);
  }
  if (url.username || url.password || url.search || url.hash || (url.pathname !== "/" && url.pathname !== "")) {
    throw new ConfigError("BELAY_PUBLIC_URL must be just the origin, like https://belay.example.org (no path or query)");
  }
  if (url.protocol === "http:" && !isLocalHost(url.hostname)) {
    throw new ConfigError("BELAY_PUBLIC_URL must use https. Plain http is only for localhost and private addresses, for testing");
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") {
    throw new ConfigError("BELAY_PUBLIC_URL must use https");
  }
  return url.origin;
}

function parseRedirects(value: string | undefined): string[] {
  if (!value?.trim()) return [];
  return value.split(",").map((entry) => {
    const uri = entry.trim();
    let url: URL;
    try {
      url = new URL(uri);
    } catch {
      throw new ConfigError(`BELAY_EXTRA_REDIRECT_URIS has an entry that isn't a URL: ${uri}`);
    }
    if (url.protocol !== "https:" || url.hash || url.username || url.password) {
      throw new ConfigError(`BELAY_EXTRA_REDIRECT_URIS entries must be https URLs without a fragment: ${uri}`);
    }
    return uri;
  });
}

const HOST_NAME = /^(?=.{1,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)*[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/;

/**
 * BELAY_REDIRECT_FROM: other host names that reach this server, comma-separated, like
 * www.belay.example.org or the host's own address (docs/server.md). Never the public URL's own
 * name, which would send every visit round in a loop.
 */
export function parseRedirectFrom(value: string | undefined, publicUrl: string): string[] {
  if (!value?.trim()) return [];
  const own = new URL(publicUrl).hostname;
  return value
    .split(",")
    .map((entry) => entry.trim().toLowerCase())
    .filter((host) => host !== "")
    .map((host) => {
      if (!HOST_NAME.test(host)) throw new ConfigError(`BELAY_REDIRECT_FROM must list host names, like www.belay.example.org, not: ${host}`);
      if (host === own) throw new ConfigError(`BELAY_REDIRECT_FROM can't include the public URL's own name (${host}): every visit would go round in a loop`);
      return host;
    });
}

/** A Google client ID or secret: printable ASCII, no spaces, as Google makes them. */
const GOOGLE_VALUE = /^[\x21-\x7e]{1,512}$/;

/**
 * Sign in with Google's client: BELAY_GOOGLE_CLIENT_ID with BELAY_GOOGLE_CLIENT_SECRET, or with
 * the file BELAY_GOOGLE_CLIENT_SECRET_FILE names (a Docker secret; one final new line is
 * ignored). Neither set: null, and nothing changes. Set wrong (one without the other, both forms
 * of the secret, a file that can't be read), Sign in with Google stays off and `warn` says why, in
 * words: the server still runs, for the phones and for every password, where stopping it would
 * take the whole family's Belay down over one optional setting. The secret's value is never in a
 * message.
 */
export function parseGoogle(env: NodeJS.ProcessEnv, warn: (message: string) => void = () => undefined): GoogleConfig | null {
  const off = (why: string): null => {
    warn(`Sign in with Google is off: ${why}`);
    return null;
  };
  const clientId = env.BELAY_GOOGLE_CLIENT_ID?.trim() ?? "";
  const direct = env.BELAY_GOOGLE_CLIENT_SECRET?.trim() ?? "";
  const path = env.BELAY_GOOGLE_CLIENT_SECRET_FILE?.trim() ?? "";
  if (direct && path) return off("both BELAY_GOOGLE_CLIENT_SECRET and BELAY_GOOGLE_CLIENT_SECRET_FILE are set. Keep one.");
  let clientSecret = direct;
  if (path) {
    try {
      clientSecret = readFileSync(path, "utf8").replace(/\r?\n$/, "").trim();
    } catch (error) {
      return off(`couldn't read BELAY_GOOGLE_CLIENT_SECRET_FILE (${path}): ${error instanceof Error && "code" in error ? String(error.code) : "error"}.`);
    }
    if (!clientSecret) return off(`the file BELAY_GOOGLE_CLIENT_SECRET_FILE names (${path}) is empty.`);
  }
  if (!clientId && !clientSecret) return null;
  if (!clientId) return off("Google's client secret is set, but BELAY_GOOGLE_CLIENT_ID isn't. Set both, or neither.");
  if (!clientSecret) return off("BELAY_GOOGLE_CLIENT_ID is set, but BELAY_GOOGLE_CLIENT_SECRET isn't. Set both, or neither.");
  if (!GOOGLE_VALUE.test(clientId)) return off("BELAY_GOOGLE_CLIENT_ID has spaces or characters a Google client ID doesn't. Copy it again from Google Cloud Console.");
  if (!GOOGLE_VALUE.test(clientSecret)) return off("Google's client secret has spaces or characters one doesn't. Copy it again.");
  return { clientId, clientSecret };
}

/** $0.50 a day and $5 a month for each family; $10 a month for the whole server. */
export const CHAT_BUDGET_DEFAULTS = { familyDaily: 500_000n, familyMonthly: 5_000_000n, serverMonthly: 10_000_000n } as const;

/** An AI Gateway key: printable ASCII, no spaces. */
const GATEWAY_KEY = /^[\x21-\x7e]{1,512}$/;

/**
 * A budget in micro-dollars: unset is the default; anything but a whole number is 0, so a typo
 * closes the chat rather than leaving it without a limit, and `warn` says which.
 */
export function budgetFrom(raw: string | undefined, fallback: bigint, name: string, warn: (message: string) => void = () => undefined): bigint {
  const value = raw?.trim();
  if (!value) return fallback;
  if (/^\d{1,15}$/.test(value)) return BigInt(value);
  warn(`${name} isn't a whole number of micro-dollars, so that budget is 0 and the chat says no until it's fixed.`);
  return 0n;
}

/**
 * The chat: on only with BELAY_AI_GATEWAY_API_KEY, or the file BELAY_AI_GATEWAY_API_KEY_FILE
 * names (a Docker secret; one final new line is ignored). Set wrong (both forms, a file that
 * can't be read, a key with spaces, a model Belay has no price for), it stays off and `warn` says
 * why, never with the key's value. Its budgets fail closed (budgetFrom).
 */
export function parseChat(env: NodeJS.ProcessEnv, warn: (message: string) => void = () => undefined): ChatConfig | null {
  const off = (why: string): null => {
    warn(`The chat is off: ${why}`);
    return null;
  };
  const direct = env.BELAY_AI_GATEWAY_API_KEY?.trim() ?? "";
  const path = env.BELAY_AI_GATEWAY_API_KEY_FILE?.trim() ?? "";
  if (!direct && !path) return null;
  if (direct && path) return off("both BELAY_AI_GATEWAY_API_KEY and BELAY_AI_GATEWAY_API_KEY_FILE are set. Keep one.");
  let apiKey = direct;
  if (path) {
    try {
      apiKey = readFileSync(path, "utf8").replace(/\r?\n$/, "").trim();
    } catch (error) {
      return off(`couldn't read BELAY_AI_GATEWAY_API_KEY_FILE (${path}): ${error instanceof Error && "code" in error ? String(error.code) : "error"}.`);
    }
    if (!apiKey) return off(`the file BELAY_AI_GATEWAY_API_KEY_FILE names (${path}) is empty.`);
  }
  if (!GATEWAY_KEY.test(apiKey)) return off("the AI Gateway key has spaces or characters a key doesn't. Copy it again.");
  const model = env.BELAY_CHAT_MODEL?.trim() || DEFAULT_CHAT_MODEL;
  if (!priceFor(model)) return off(`Belay has no price for BELAY_CHAT_MODEL (${model.slice(0, 100)}), so it couldn't keep to the budgets. Leave it unset, or use a model in server/src/chat/prices.ts.`);
  return {
    apiKey,
    model,
    budgets: {
      familyDaily: budgetFrom(env.BELAY_CHAT_FAMILY_DAILY_BUDGET_MICRO, CHAT_BUDGET_DEFAULTS.familyDaily, "BELAY_CHAT_FAMILY_DAILY_BUDGET_MICRO", warn),
      familyMonthly: budgetFrom(env.BELAY_CHAT_FAMILY_MONTHLY_BUDGET_MICRO, CHAT_BUDGET_DEFAULTS.familyMonthly, "BELAY_CHAT_FAMILY_MONTHLY_BUDGET_MICRO", warn),
      serverMonthly: budgetFrom(env.BELAY_CHAT_SERVER_MONTHLY_BUDGET_MICRO, CHAT_BUDGET_DEFAULTS.serverMonthly, "BELAY_CHAT_SERVER_MONTHLY_BUDGET_MICRO", warn),
    },
  };
}

/** A name on one line, as families see it: no control characters. */
const OPERATOR_NAME = /^\P{Cc}{1,80}$/u;

/** How much each family's versions of Belay may take on the disk, in MB, unless BELAY_FAMILY_VERSIONS_MB says. */
export const FAMILY_VERSIONS_MB = 300;

/**
 * BELAY_FAMILY_VERSIONS_MB: a whole number of MB, 10 or more. Anything else keeps the default,
 * and the log says why: a quota is never off by mistake.
 */
function parseFamilyVersions(env: NodeJS.ProcessEnv, warn: (message: string) => void): number {
  const asked = env.BELAY_FAMILY_VERSIONS_MB?.trim() ?? "";
  if (/^[0-9]{1,7}$/.test(asked) && Number(asked) >= 10) return Number(asked) * 1024 * 1024;
  if (asked) warn(`BELAY_FAMILY_VERSIONS_MB must be a whole number of MB, 10 or more, like 150, not: ${asked}. Each family keeps up to ${FAMILY_VERSIONS_MB} MB.`);
  return FAMILY_VERSIONS_MB * 1024 * 1024;
}

type Hosting = Pick<Config, "signup" | "maxFamilies" | "operator" | "privacyUrl" | "termsUrl">;

/**
 * Hosting families (docs/server.md): BELAY_SIGNUP, BELAY_MAX_FAMILIES, BELAY_OPERATOR,
 * BELAY_PRIVACY_URL and BELAY_TERMS_URL. Sign-up opens only when BELAY_SIGNUP says so, and only
 * with who runs the server, its privacy policy and its terms, which families read before they sign
 * up. Anything set wrong keeps sign-up closed and `warn` says why: the server still runs for the
 * families it has, where stopping it would take their Belay down over a setting for new ones.
 */
export function parseHosting(env: NodeJS.ProcessEnv, warn: (message: string) => void = () => undefined): Hosting {
  const problems: string[] = [];
  const address = (name: "BELAY_PRIVACY_URL" | "BELAY_TERMS_URL"): string | null => {
    const value = env[name]?.trim() ?? "";
    if (!value) return null;
    try {
      const url = new URL(value);
      if (url.protocol === "https:" && !url.username && !url.password) return url.href;
    } catch {
      // Said below.
    }
    problems.push(`${name} must be an https address, like https://example.org/${name === "BELAY_PRIVACY_URL" ? "privacy" : "terms"}`);
    return null;
  };
  const privacyUrl = address("BELAY_PRIVACY_URL");
  const termsUrl = address("BELAY_TERMS_URL");
  const name = env.BELAY_OPERATOR?.trim() ?? "";
  const operator = OPERATOR_NAME.test(name) ? name : null;
  if (name && !operator) problems.push("BELAY_OPERATOR must be a name on one line, at most 80 characters, like: the Brooker family");
  const cap = env.BELAY_MAX_FAMILIES?.trim() ?? "";
  const capNumber = Number(cap);
  const maxFamilies = cap && Number.isInteger(capNumber) && capNumber >= 1 && capNumber <= 1_000_000 ? capNumber : null;
  if (cap && maxFamilies === null) problems.push(`BELAY_MAX_FAMILIES must be a whole number of families, like 10, not: ${cap}`);

  const asked = env.BELAY_SIGNUP?.trim().toLowerCase() ?? "";
  const settings = { maxFamilies, operator, privacyUrl, termsUrl };
  if (asked !== "open" && asked !== "invite") {
    if (asked && asked !== "closed") problems.unshift(`BELAY_SIGNUP must be open, invite or closed, not: ${env.BELAY_SIGNUP?.trim() ?? ""}`);
    if (problems.length) warn(`Sign-up is closed. ${problems.join(". ")}.`);
    return { signup: "closed", ...settings };
  }
  const missing = [operator ? null : "BELAY_OPERATOR", privacyUrl ? null : "BELAY_PRIVACY_URL", termsUrl ? null : "BELAY_TERMS_URL"].filter((m) => m !== null);
  if (missing.length && !problems.length) {
    problems.push(`BELAY_SIGNUP=${asked} needs ${missing.join(", ")} too: families read who runs the server, its privacy policy and its terms before they sign up`);
  }
  if (problems.length) {
    warn(`Sign-up stays closed. ${problems.join(". ")}.`);
    return { signup: "closed", ...settings };
  }
  return { signup: asked, ...settings };
}

function parsePort(value: string | undefined): number {
  if (!value) return 8080;
  const port = Number(value);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new ConfigError(`BELAY_PORT isn't a port: ${value}`);
  return port;
}

/** The settings from the environment. `warn` hears of a setting that's off because it's set wrong (Sign in with Google's, sign-up's, the chat's). */
export function loadConfig(env: NodeJS.ProcessEnv = process.env, warn: (message: string) => void = () => undefined): Config {
  const publicUrl = parsePublicUrl(env.BELAY_PUBLIC_URL);
  const dataDir = env.BELAY_DATA_DIR?.trim() || "./data";
  return {
    publicUrl,
    dataDir,
    agentsDir: join(dataDir, "agents"),
    host: env.BELAY_HOST?.trim() || "127.0.0.1",
    port: parsePort(env.BELAY_PORT),
    trustProxy: parseTrustProxy(env.BELAY_TRUST_PROXY),
    extraRedirectUris: parseRedirects(env.BELAY_EXTRA_REDIRECT_URIS),
    redirectFrom: parseRedirectFrom(env.BELAY_REDIRECT_FROM, publicUrl),
    secureCookies: publicUrl.startsWith("https:"),
    demoBanner: env.BELAY_DEMO_BANNER === "1",
    landing: env.BELAY_LANDING === "1",
    google: parseGoogle(env, warn),
    ...parseHosting(env, warn),
    familyVersionsBytes: parseFamilyVersions(env, warn),
    chat: parseChat(env, warn),
  };
}

/** A config for tests and tools. Tests that store APKs pass an `agentsDir` of their own. */
export function testConfig(overrides: Partial<Config> = {}): Config {
  return {
    publicUrl: "https://belay.example.org",
    dataDir: ":memory:",
    agentsDir: join(tmpdir(), `belay-test-agents-${process.pid}`),
    host: "127.0.0.1",
    port: 8080,
    trustProxy: "x-forwarded-for",
    extraRedirectUris: [],
    redirectFrom: [],
    secureCookies: true,
    demoBanner: false,
    landing: false,
    google: null,
    signup: "closed",
    maxFamilies: null,
    familyVersionsBytes: FAMILY_VERSIONS_MB * 1024 * 1024,
    operator: null,
    privacyUrl: null,
    termsUrl: null,
    chat: null,
    ...overrides,
  };
}
