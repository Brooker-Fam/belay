/**
 * BELAY_REDIRECT_FROM: the server's other names (a www name, the host's own address, like an
 * app's fly.dev name once the family's domain works) send a visitor on to BELAY_PUBLIC_URL,
 * where sign-in and every form work. /healthz and the device API answer on every name.
 */
import { describe, expect, it } from "vitest";
import { ConfigError, loadConfig, parseRedirectFrom } from "../src/config.js";
import { deviceCall, enrollPhone, testServer } from "./helpers.js";

const PUBLIC = "https://belay.example.org";

describe("parseRedirectFrom", () => {
  it("reads comma-separated host names, lowercased, and none when unset", () => {
    expect(parseRedirectFrom(" WWW.belay.example.org, belay-123.fly.dev ,", PUBLIC)).toEqual(["www.belay.example.org", "belay-123.fly.dev"]);
    expect(parseRedirectFrom(undefined, PUBLIC)).toEqual([]);
    expect(parseRedirectFrom("  ", PUBLIC)).toEqual([]);
  });

  it("refuses anything but a host name: a URL, a path, a port, a wildcard", () => {
    for (const bad of ["https://www.belay.example.org", "www.belay.example.org/", "www.belay.example.org:443", "*.belay.example.org", "-bad.example.org"]) {
      expect(() => parseRedirectFrom(bad, PUBLIC), bad).toThrow(ConfigError);
    }
  });

  it("refuses the public URL's own name, which would send every visit round in a loop", () => {
    expect(() => parseRedirectFrom("belay.example.org", PUBLIC)).toThrow(/loop/);
    expect(() => loadConfig({ BELAY_PUBLIC_URL: PUBLIC, BELAY_REDIRECT_FROM: "Belay.Example.Org" })).toThrow(ConfigError);
  });

  it("is loaded from the environment", () => {
    expect(loadConfig({ BELAY_PUBLIC_URL: PUBLIC, BELAY_REDIRECT_FROM: "www.belay.example.org" }).redirectFrom).toEqual(["www.belay.example.org"]);
    expect(loadConfig({ BELAY_PUBLIC_URL: PUBLIC }).redirectFrom).toEqual([]);
  });
});

describe("a visit to one of the server's other names", () => {
  const t = testServer({ config: { publicUrl: PUBLIC, redirectFrom: ["www.belay.example.org", "belay-123.fly.dev"] } });

  it("goes on to the same page, query and all, at the public URL", async () => {
    const res = await t.app.request("https://belay-123.fly.dev/login?next=%2Fphones");
    expect(res.status).toBe(307);
    expect(res.headers.get("location")).toBe(`${PUBLIC}/login?next=%2Fphones`);
    const www = await t.app.request("https://WWW.belay.example.org/");
    expect(www.status).toBe(307);
    expect(www.headers.get("location")).toBe(`${PUBLIC}/`);
  });

  it("keeps its method: a form sent to the old name is sent on, not turned into a GET", async () => {
    const res = await t.app.request("https://belay-123.fly.dev/login", { method: "POST", body: new URLSearchParams({ username: "sam" }) });
    expect(res.status).toBe(307);
    expect(res.headers.get("location")).toBe(`${PUBLIC}/login`);
  });

  it("can't be steered to another site: the redirect always lands on the public URL", async () => {
    const res = await t.app.request("https://belay-123.fly.dev//evil.example/path");
    expect(res.headers.get("location")).toBe(`${PUBLIC}//evil.example/path`);
    expect(new URL(res.headers.get("location") ?? "").origin).toBe(PUBLIC);
  });

  it("leaves the public URL itself, and names it doesn't list, alone", async () => {
    expect((await t.app.request(`${PUBLIC}/login`)).status).toBe(200);
    expect((await t.app.request("https://other.example.org/login")).status).toBe(200);
  });

  it("still answers /healthz on every name, for the host's own checks", async () => {
    const res = await t.app.request("https://belay-123.fly.dev/healthz");
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ ok: true });
  });

  it("still answers the device API on every name: a phone keeps the address it enrolled with", async () => {
    const { token } = await enrollPhone(t);
    const res = await deviceCall(t, token, "checkin", { status: {} });
    expect(res.status).not.toBe(307);
    const old = await t.app.request("https://belay-123.fly.dev/api/v1/policy?have=-1", { headers: { authorization: `Bearer ${token}` } });
    expect(old.status).toBe(200);
  });
});

describe("with BELAY_REDIRECT_FROM unset", () => {
  it("answers on every name, as before", async () => {
    const t = testServer({ config: { publicUrl: PUBLIC } });
    expect((await t.app.request("https://belay-123.fly.dev/login")).status).toBe(200);
  });
});
