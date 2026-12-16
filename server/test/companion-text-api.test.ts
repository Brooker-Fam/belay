import { expect, it, vi } from "vitest";
import { listAudit } from "../src/audit.js";
import { createCompanionCode, listCompanions, revokeCompanion, setCompanionTexts } from "../src/companion/store.js";
import { newId } from "../src/crypto.js";
import { familyExport } from "../src/family/export.js";
import { cleanUpFamily } from "../src/maintenance.js";
import { createFamily, setFamilyDisabled } from "../src/tenancy.js";
import { browserFor, deviceCall, enrollPhone, post, signIn, testServer, type TestServer } from "./helpers.js";

const day = 86_400_000;
const sample = (at: number) => ({ id: newId(), at, category: "scam", direction: "in" });
const report = (session: string, alerts: unknown[] = [], status = "active") => ({ session, alerts, status });

async function paired(t: TestServer, parentId: string, name = "Clover") {
  const { code } = createCompanionCode(t.db, t.now(), parentId, name);
  const { token } = await (await post(t, "/api/v1/companion/pair", { code })).json() as { token: string };
  const phone = () => listCompanions(t.db).find(p => p.name === name)!;
  const id = phone().id;
  const enable = (enabled = true) => setCompanionTexts(t.db, t.now(), parentId, id, enabled);
  const send = (body: unknown) => deviceCall(t, token, "companion/texts", body);
  const state = async () => (await t.app.request("/api/v1/companion/state", { headers: { authorization: `Bearer ${token}` } })).json();
  return { token, phone, id, enable, send, state };
}

it("only accepts text reports for the active session, erases them on opt-out and discards delayed retries", async () => {
  const t = testServer();
  const { parent } = await signIn(t);
  const c = await paired(t, parent.id);
  expect(await c.state()).toEqual({ name: "Clover", agreement: "", requests: [], text_session: null });
  expect((await c.send(report(newId()))).status).toBe(409);
  expect(c.enable()).toBe(true);
  const session = c.phone().text_session!;
  expect(await c.state()).toMatchObject({ text_session: session });
  expect(c.enable()).toBe(true);
  const alert = sample(t.now());
  const body = report(session, [alert]);
  const response = await c.send(body);
  expect(response.status).toBe(200);
  expect(response.headers.get("cache-control")).toBe("no-store");
  expect(await response.json()).toEqual({ ok: true });
  expect(c.phone()).toMatchObject({ text_status: "active", text_checked_at: t.now(), text_alerts: [alert] });
  expect(await c.state()).toEqual({ name: "Clover", agreement: "", requests: [], text_session: session });
  const ask = await deviceCall(t, c.token, "companion/requests", { id: newId(), kind: "talk", message: "" });
  expect(await ask.json()).toMatchObject({ text_session: session });
  const exported = Buffer.concat(familyExport(t.db, { now: t.now(), publicUrl: "https://example.org", parentId: parent.id })).toString();
  expect(exported).toContain(alert.id);
  expect(exported).not.toContain(session);
  expect(c.enable(false)).toBe(true);
  expect(c.phone()).toMatchObject({ text_session: null, text_status: null, text_checked_at: null, text_alerts: [] });
  expect((await c.send(body)).status).toBe(409);
  expect(c.enable()).toBe(true);
  expect(c.phone().text_session).not.toBe(session);
  const stale = await c.send(body);
  expect(stale.status).toBe(409);
  expect(await stale.json()).toEqual({ error: "session_changed" });
  expect(c.phone().text_alerts).toEqual([]);
  const history = listAudit(t.db, { limit: 50, includeReads: true });
  expect(history.filter(e => e.action === "companion.texts_enabled")).toHaveLength(2);
  expect(history.filter(e => e.action === "companion.texts_disabled")).toHaveLength(1);
  expect(JSON.stringify(history)).not.toContain(session);
});

it("refuses message data, invalid categories, malformed batches and alerts from a paused phone", async () => {
  const t = testServer();
  const { parent } = await signIn(t);
  const c = await paired(t, parent.id);
  c.enable();
  const session = c.phone().text_session!;
  const alert = sample(t.now());
  for (const extra of [
    { line: "made up message" }, { number: "+15555550100" }, { contact_id: "fiction" }, { category: "unknown_contact" },
    { category: "other" }, { direction: "both" }, { at: -1 }, { id: "invalid" },
  ]) {
    expect((await c.send(report(session, [alert, { ...alert, ...extra }]))).status).toBe(400);
  }
  for (const invalid of [
    report("a"), { ...report(session), contacts: [] }, report(session, [], "allowed"),
    report(session, [alert], "paused"), report(session, Array.from({ length: 17 }, () => sample(t.now()))),
  ]) {
    expect((await c.send(invalid)).status).toBe(400);
  }
  expect(c.phone()).toMatchObject({ text_status: null, text_checked_at: null, text_alerts: [] });
  for (const status of ["permission_needed", "paused", "unavailable", "active"]) {
    t.advance(5);
    expect((await c.send(report(session, [], status))).status).toBe(200);
    expect(c.phone()).toMatchObject({ text_status: status, text_checked_at: t.now(), lastSync: t.now(), text_alerts: [] });
  }
});

it("keeps companion reports scoped by family, phone and token and deletes them on disconnection", async () => {
  const t = testServer();
  const { parent } = await signIn(t);
  const c = await paired(t, parent.id);
  const other = await paired(t, parent.id, "Poppy");
  const unrelated = createFamily(t.deps.server, t.now(), "signup");
  expect(setCompanionTexts(unrelated, t.now(), parent.id, c.id, true)).toBe(false);
  c.enable();
  other.enable();
  const managed = await enrollPhone(t);
  const body = report(c.phone().text_session!, [sample(t.now())]);
  expect((await deviceCall(t, managed.token, "companion/texts", body)).status).toBe(401);
  expect((await other.send(body)).status).toBe(409);
  expect(other.phone().text_alerts).toEqual([]);
  setFamilyDisabled(t.deps.server, t.db.familyId, true, t.now());
  expect((await c.send(body)).status).toBe(503);
  setFamilyDisabled(t.deps.server, t.db.familyId, false, t.now());
  expect((await c.send(body)).status).toBe(200);
  expect(revokeCompanion(t.db, t.now(), parent.id, c.id)).toBe(true);
  expect((await c.send(body)).status).toBe(401);
  expect(t.db.prepare("SELECT 1 FROM companion_text_alerts WHERE family_id = @family").get()).toBeUndefined();
});

it("notifies once per new batch, excludes alert details and keeps help notifications separate", async () => {
  const push = vi.fn((_url: string | URL | Request, _init?: RequestInit) => Promise.resolve(new Response(null, { status: 201 })));
  const t = testServer({ fetch: push });
  const { parent } = await signIn(t);
  const c = await paired(t, parent.id);
  c.enable();
  const browser = browserFor(t, parent.id, () => push.mock.calls);
  const alert = { ...sample(t.now()), category: "self_harm", direction: "out" };
  const body = report(c.phone().text_session!, [alert, sample(t.now())]);
  expect((await c.send(body)).status).toBe(200);
  expect((await c.send(body)).status).toBe(200);
  expect(c.phone().text_alerts).toHaveLength(2);
  expect(browser.notices()).toEqual([{ title: "Belay", body: "A new text alert is ready. Open Belay.", url: `/companions/${c.id}#texts`, urgency: "normal" }]);
  expect((await deviceCall(t, c.token, "companion/requests", { id: newId(), kind: "help", message: "" })).status).toBe(200);
  expect(browser.notices()[1]).toMatchObject({ urgent: true, url: "/requests#companion-help" });
});

it("keeps only the newest 50 alerts for seven days and does not notify again for evicted retries", async () => {
  const push = vi.fn((_url: string | URL | Request, _init?: RequestInit) => Promise.resolve(new Response(null, { status: 201 })));
  const t = testServer({ fetch: push });
  const { parent } = await signIn(t);
  const c = await paired(t, parent.id);
  c.enable();
  const browser = browserFor(t, parent.id, () => push.mock.calls);
  const session = c.phone().text_session!;
  const alerts = Array.from({ length: 64 }, () => {
    t.advance(1);
    return sample(t.now());
  });
  for (let i = 0; i < alerts.length; i += 16) {
    expect((await c.send(report(session, alerts.slice(i, i + 16)))).status).toBe(200);
  }
  expect((await c.send(report(session, [alerts[0], sample(t.now() - 8 * day), sample(t.now() + day)]))).status).toBe(200);
  expect(c.phone().text_alerts).toEqual(alerts.slice(-50).reverse());
  expect(browser.notices()).toHaveLength(4);
  t.advance(7 * day);
  cleanUpFamily(t.db, t.now());
  expect(c.phone().text_alerts).toEqual([]);
  expect((await c.send(report(session, [alerts.at(-1)]))).status).toBe(200);
  expect(c.phone().text_alerts).toEqual([]);
  expect(browser.notices()).toHaveLength(4);
});
