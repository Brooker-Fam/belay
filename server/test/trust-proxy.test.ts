/**
 * BELAY_TRUST_PROXY: where client addresses for rate limits come from behind one reverse proxy.
 * Caddy and the tunnels write X-Forwarded-For; Railway's edge sets X-Real-IP (docs/server.md,
 * "Option 3: Railway"). Each mode reads only its own header, so a client can't pick its address
 * by sending the other one.
 */
import { Hono } from "hono";
import { describe, expect, it } from "vitest";
import { ConfigError, parseTrustProxy, type TrustProxy } from "../src/config.js";
import { type Bindings, clientAddress } from "../src/http.js";

describe("BELAY_TRUST_PROXY", () => {
  it("reads 1 and true as X-Forwarded-For, x-real-ip as Railway's header, and unset, 0 and false as no proxy", () => {
    expect(parseTrustProxy("1")).toBe("x-forwarded-for");
    expect(parseTrustProxy("true")).toBe("x-forwarded-for");
    expect(parseTrustProxy("x-forwarded-for")).toBe("x-forwarded-for");
    expect(parseTrustProxy(" X-Real-IP ")).toBe("x-real-ip");
    expect(parseTrustProxy("Fly-Client-IP")).toBe("fly-client-ip");
    expect(parseTrustProxy(undefined)).toBe(false);
    expect(parseTrustProxy("")).toBe(false);
    expect(parseTrustProxy("0")).toBe(false);
    expect(parseTrustProxy("false")).toBe(false);
  });

  it("refuses anything else, so a mistyped value can't give every client one shared rate limit", () => {
    expect(() => parseTrustProxy("yes")).toThrow(ConfigError);
    expect(() => parseTrustProxy("x-realip")).toThrow(ConfigError);
  });
});

describe("clientAddress", () => {
  const app = new Hono<{ Bindings: Bindings }>();
  const modes: Record<string, TrustProxy> = { xff: "x-forwarded-for", real: "x-real-ip", fly: "fly-client-ip", none: false };
  app.get("/:mode", (c) => c.text(clientAddress(c, modes[c.req.param("mode")] ?? false)));
  const ask = async (mode: string, headers: Record<string, string>) => (await app.request(`/${mode}`, { headers })).text();

  it("behind Caddy or a tunnel, takes the last X-Forwarded-For entry, the one the proxy added", async () => {
    expect(await ask("xff", { "x-forwarded-for": "203.0.113.9, 198.51.100.7" })).toBe("198.51.100.7");
  });

  it("behind Railway, takes X-Real-IP, whatever X-Forwarded-For says", async () => {
    expect(await ask("real", { "x-real-ip": "203.0.113.9", "x-forwarded-for": "192.0.2.1" })).toBe("203.0.113.9");
  });

  it("behind Fly.io, takes Fly-Client-IP: Fly's last X-Forwarded-For entry is the app's own address", async () => {
    expect(await ask("fly", { "fly-client-ip": "203.0.113.9", "x-forwarded-for": "203.0.113.9, 66.241.124.1" })).toBe("203.0.113.9");
  });

  it("reads only its own header: the other one, which a client could send itself, is ignored", async () => {
    // With no socket in a test, the connection's own address reads as "unknown".
    expect(await ask("xff", { "x-real-ip": "203.0.113.9" })).toBe("unknown");
    expect(await ask("real", { "x-forwarded-for": "203.0.113.9" })).toBe("unknown");
    expect(await ask("none", { "x-real-ip": "203.0.113.9", "x-forwarded-for": "198.51.100.7" })).toBe("unknown");
  });
});
