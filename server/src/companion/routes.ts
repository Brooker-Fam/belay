import { Hono, type Context } from "hono";
import { bodyLimit } from "hono/body-limit";
import { normalizeCode } from "../crypto.js";
import { familyDb } from "../db.js";
import type { Deps } from "../deps.js";
import { CompanionPair, CompanionRequestInput, CompanionTextReport } from "../device/schemas.js";
import { bearerToken, clientAddress, readJson, type Bindings } from "../http.js";
import { notifyParents } from "../push.js";
import { familyOf } from "../tenancy.js";
import { companionState, pairCompanion, pairing, saveRequest } from "./store.js";
import { saveCompanionTextReport } from "./texts.js";

type Env = { Bindings: Bindings };

function fail(status: 400 | 401 | 404 | 409 | 413 | 429 | 503, error: string, seconds?: number) {
  const headers = new Headers({ "cache-control": "no-store" });
  if (seconds) headers.set("retry-after", String(seconds));
  if (status === 401) headers.set("www-authenticate", 'Bearer error="invalid_token"');
  return Response.json({ error }, { status, headers });
}

async function sync(c: Context<Env>, deps: Deps, operation: "state" | "requests" | "texts"): Promise<Response> {
  const token = bearerToken(c.req.header("authorization"));
  if (!token) return fail(401, "invalid_token");
  const body = operation === "texts" ? await readJson(c, CompanionTextReport)
    : operation === "requests" ? await readJson(c, CompanionRequestInput) : null;
  const result = deps.server.transaction(() => {
    const family = familyOf.companionToken(deps.server, token);
    if (!family) return fail(401, "invalid_token");
    if (family.disabled) return fail(503, "unavailable", 3600);
    const db = familyDb(deps.server, family.id);
    const row = pairing(db, token);
    if (!row) return fail(401, "invalid_token");
    const verdict = deps.limits.devicePerPhone.hit(row.id);
    if (!verdict.ok) return fail(429, "rate_limited", verdict.retryAfterSeconds);
    if (body && !body.ok) return fail(400, "invalid_request");
    const request = body?.value;
    const now = deps.now();
    if (request && "session" in request) {
      const outcome = saveCompanionTextReport(db, now, row.id, request);
      if (outcome === "session_changed") return fail(409, outcome);
      return { db, id: row.id, notifyTexts: outcome === "created", state: { ok: true } };
    }
    const outcome = request && saveRequest(db, now, row.id, request);
    if (outcome === "request_limit" || outcome === "request_conflict") return fail(409, outcome);
    const urgent = outcome === "created" && request?.kind === "help";
    return { db, id: row.id, urgent, state: companionState(db, now, row) };
  }).immediate();
  if (result instanceof Response) return result;
  if (result.urgent && deps.limits.helpNoticesPerPhone.hit(result.id).ok) {
    notifyParents(deps, result.db, { title: "Belay", body: "A child asked for help. Open Belay.", urgent: true, url: "/requests#companion-help" });
  }
  if (result.notifyTexts && deps.limits.textNoticesPerPhone.hit(result.id).ok) {
    notifyParents(deps, result.db, { title: "Belay", body: "A new text alert is ready. Open Belay.", url: `/companions/${result.id}#texts` });
  }
  return c.json(result.state);
}

export function companionRoutes(deps: Deps): Hono<Env> {
  const app = new Hono<Env>();
  const { limits } = deps;
  app.use("*", async (c, next) => {
    c.header("Cache-Control", "no-store");
    await next();
  });
  app.use("*", bodyLimit({ maxSize: 4096, onError: () => fail(413, "too_large") }));

  app.post("/pair", async (c) => {
    if (c.req.header("authorization") !== undefined) return fail(401, "invalid_token");
    const body = await readJson(c, CompanionPair);
    if (!body.ok) return fail(400, "invalid_request");
    const client = clientAddress(c, deps.config.trustProxy);
    const local = limits.enrollPerClient.check(client);
    const global = limits.enrollGlobal.check("all");
    const wait = Math.max(local.ok ? 0 : local.retryAfterSeconds, global.ok ? 0 : global.retryAfterSeconds);
    if (wait) return fail(429, "rate_limited", wait);
    const code = normalizeCode(body.value.code);
    const token = code && deps.server.transaction(() => {
      const family = familyOf.companionCode(deps.server, code);
      if (!family || family.disabled) return null;
      return pairCompanion(familyDb(deps.server, family.id), deps.now(), code);
    }).immediate();
    if (!token) {
      limits.enrollPerClient.hit(client);
      limits.enrollGlobal.hit("all");
      return fail(400, "invalid_code");
    }
    return c.json({ token });
  });

  app.get("/state", (c) => sync(c, deps, "state"));
  app.post("/requests", (c) => sync(c, deps, "requests"));
  app.post("/texts", (c) => sync(c, deps, "texts"));
  app.all("*", () => fail(404, "not_found"));
  return app;
}
