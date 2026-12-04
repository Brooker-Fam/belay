import { tmpdir } from "node:os";
import { join } from "node:path";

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

function parsePort(value: string | undefined): number {
  if (!value) return 8080;
  const port = Number(value);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new ConfigError(`BELAY_PORT isn't a port: ${value}`);
  return port;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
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
    ...overrides,
  };
}
