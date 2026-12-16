import { expect, it, vi } from "vitest";
import { listAudit } from "../src/audit.js";
import {
  cancelCompanionCode,
  createCompanionCode,
  listCompanions,
  pendingCompanionCodes,
  pendingCompanionCount,
  replyToCompanion,
  revokeCompanion,
  setCompanionAgreement,
} from "../src/companion/store.js";
import { newId } from "../src/crypto.js";
import { createEnrollmentCode } from "../src/device/enroll.js";
import { createFamily, deleteFamily, setFamilyDisabled } from "../src/tenancy.js";
import { browserFor, device, deviceCall, enrollPhone, post, signIn, testServer, type TestServer } from "./helpers.js";

const path = "/api/v1/companion";
const pair = (t: TestServer, code: string) => post(t, path + "/pair", { code });
const read = (t: TestServer, token: string) => t.app.request(path + "/state", { headers: { authorization: `Bearer ${token}` } });
const ask = (t: TestServer, token: string, request: unknown) => deviceCall(t, token, "companion/requests", request);

async function connect(t: TestServer, parentId: string, name = "Harbor") {
  const { display } = createCompanionCode(t.db, t.now(), parentId, name);
  const res = await pair(t, display.toLowerCase());
  expect(res.status).toBe(200);
  expect(res.headers.get("cache-control")).toBe("no-store");
  const { token } = (await res.json()) as { token: string };
  expect((await pair(t, display)).status).toBe(400);
  return token;
}

it("rejects a companion pairing attempt with device facts before spending a code", async () => {
  const t = testServer();
  const res = await post(t, path + "/pair", { code: "0RZ22ZCK", device: {} });
  expect(res.status).toBe(400);
  expect(res.headers.get("cache-control")).toBe("no-store");
});

it("keeps pairing codes, credentials and data separate from managed phones", async () => {
  const t = testServer();
  const { parent } = await signIn(t);
  const managedCode = createEnrollmentCode(t.db, t.now(), { deviceName: "Arrow", createdBy: parent.id });
  expect((await pair(t, managedCode.code)).status).toBe(400);
  const issued = createCompanionCode(t.db, t.now(), parent.id, "Harbor");
  expect((await post(t, "/api/v1/enroll", { code: issued.code, device: device() })).status).toBe(400);
  expect(pendingCompanionCodes(t.db, t.now())).toEqual([{ codeHash: issued.codeHash, expiresAt: issued.expiresAt, name: "Harbor" }]);
  const token = await connect(t, parent.id);
  expect((await deviceCall(t, token, "inventory", {})).status).toBe(401);
  expect((await deviceCall(t, token, "checkin", {})).status).toBe(401);
  expect(t.db.prepare("SELECT 1 FROM devices WHERE family_id = @family").get()).toBeUndefined();
  const managed = await enrollPhone(t);
  expect((await read(t, managed.token)).status).toBe(401);
  const res = await read(t, token);
  expect(res.headers.get("cache-control")).toBe("no-store");
  expect(await res.json()).toEqual({ name: "Harbor", agreement: "", requests: [], text_session: null });
});

it("rejects cancelled, expired and guessed codes with a retry delay", async () => {
  const t = testServer();
  const { parent } = await signIn(t);
  const issue = () => createCompanionCode(t.db, t.now(), parent.id, "Harbor");
  const cancelled = issue();
  expect(cancelCompanionCode(t.db, t.now(), parent.id, cancelled.codeHash)).toBe(true);
  expect((await pair(t, cancelled.display)).status).toBe(400);
  const expired = issue();
  t.advance(expired.expiresAt - t.now());
  expect((await pair(t, expired.display)).status).toBe(400);
  expect(pendingCompanionCodes(t.db, t.now())).toEqual([]);
  for (let i = 1; i < t.deps.limits.enrollPerClient.limit; i++) expect((await pair(t, expired.display)).status).toBe(400);
  const throttled = await pair(t, issue().display);
  expect(throttled.status).toBe(429);
  expect(Number(throttled.headers.get("retry-after"))).toBeGreaterThan(0);
});

it("keeps replies and agreements within one pairing, sanitizes text, and refuses conflicting retries", async () => {
  const t = testServer();
  const { parent } = await signIn(t);
  const first = await connect(t, parent.id);
  const second = await connect(t, parent.id, "Violet");
  const companion = listCompanions(t.db).find((p) => p.name === "Harbor")!;
  expect(setCompanionAgreement(t.db, t.now(), parent.id, companion.id, "Dinner together")).toBe(true);
  const message = { id: newId(), kind: "time", message: "  Five\u202e more minutes? " };
  t.advance(500);
  const asked = t.now();
  const state = await ask(t, first, message);
  expect(state.status).toBe(200);
  expect(await state.json()).toEqual({
    name: "Harbor", agreement: "Dinner together", text_session: null,
    requests: [{ ...message, message: "Five more minutes?", created_at: asked, reply: null, replied_at: null }],
  });
  expect((await ask(t, first, message)).status).toBe(200);
  expect((await ask(t, first, { ...message, kind: "app" })).status).toBe(409);
  expect((await ask(t, first, { ...message, message: "Edited" })).status).toBe(409);
  expect(pendingCompanionCount(t.db)).toBe(1);
  expect(listCompanions(t.db).find((p) => p.id === companion.id)).toMatchObject({ pending: 1, lastSync: asked });
  t.advance(1500);
  expect(replyToCompanion(t.db, t.now(), parent.id, companion.id, message.id, "After dinner")).toBe(true);
  expect(replyToCompanion(t.db, t.now(), parent.id, companion.id, message.id, "Second reply")).toBe(false);
  expect(pendingCompanionCount(t.db)).toBe(0);
  expect(await (await read(t, first)).json()).toMatchObject({ requests: [{ id: message.id, reply: "After dinner", replied_at: t.now() }] });
  expect(await (await read(t, second)).json()).toEqual({ name: "Violet", agreement: "", requests: [], text_session: null });
  const history = listAudit(t.db, { limit: 50, includeReads: true });
  expect(history.map((event) => event.action)).toEqual(expect.arrayContaining(["companion.paired", "companion.agreement", "companion.replied"]));
  expect(JSON.stringify(history)).not.toMatch(/Five more minutes|After dinner|Dinner together/);
});

it("cross-family writes fail, disabled families wait, and revoking access removes stored requests", async () => {
  const t = testServer();
  const { parent } = await signIn(t);
  const token = await connect(t, parent.id);
  const { id } = listCompanions(t.db)[0]!;
  const message = { id: newId(), kind: "app", message: "Sketch pad" };
  expect((await ask(t, token, message)).status).toBe(200);
  const other = createFamily(t.deps.server, t.now(), "signup");
  expect(listCompanions(other)).toEqual([]);
  expect(pendingCompanionCount(other)).toBe(0);
  expect(setCompanionAgreement(other, t.now(), parent.id, id, "Other rules")).toBe(false);
  expect(replyToCompanion(other, t.now(), parent.id, id, message.id, "Unexpected reply")).toBe(false);
  expect(revokeCompanion(other, t.now(), parent.id, id)).toBe(false);
  setFamilyDisabled(t.deps.server, t.db.familyId, true, t.now());
  expect((await read(t, token)).status).toBe(503);
  expect((await ask(t, token, message)).status).toBe(503);
  setFamilyDisabled(t.deps.server, t.db.familyId, false, t.now());
  expect((await read(t, token)).status).toBe(200);
  expect(revokeCompanion(t.db, t.now(), parent.id, id)).toBe(true);
  expect((await read(t, token)).status).toBe(401);
  expect((await ask(t, token, message)).status).toBe(401);
  expect(pendingCompanionCount(t.db)).toBe(0);
  const fresh = await connect(t, parent.id);
  expect(await (await read(t, fresh)).json()).toEqual({ name: "Harbor", agreement: "", requests: [], text_session: null });
  deleteFamily(t.deps.server, t.db.familyId);
  expect((await read(t, fresh)).status).toBe(401);
});

it("limits form fields, whether the caller supplies blank text, an unknown kind, a reply, or extra data", async () => {
  const t = testServer();
  const { parent } = await signIn(t);
  const token = await connect(t, parent.id);
  const q = { id: newId(), kind: "app", message: "Puzzle" };
  for (const invalid of [{ kind: "unknown" }, { id: "abc" }, { message: " \u202e " }, { message: "x".repeat(501) }, { reply: "yes" }, { location: {} }]) {
    expect((await ask(t, token, { ...q, ...invalid })).status).toBe(400);
  }
  expect((await ask(t, token, { ...q, message: "x".repeat(65536) })).status).toBe(413);
  expect(pendingCompanionCount(t.db)).toBe(0);
});

it("reserves room for help, keeps pending requests, and retains only the most recent 50 replies", async () => {
  const t = testServer();
  const { parent } = await signIn(t);
  const token = await connect(t, parent.id);
  const { id } = listCompanions(t.db)[0]!;
  const send = (kind: string) => ask(t, token, { id: newId(), kind, message: "" });
  for (let i = 0; i < 49; i++) expect((await send("talk")).status).toBe(200);
  expect((await send("talk")).status).toBe(409);
  expect((await send("help")).status).toBe(200);
  expect((await send("help")).status).toBe(409);
  const waiting = listCompanions(t.db)[0]!.requests;
  expect(waiting[0]?.kind).toBe("help");
  for (const request of waiting) {
    t.advance(1);
    expect(replyToCompanion(t.db, t.now(), parent.id, id, request.id, "Talk soon")).toBe(true);
  }
  const request = { id: newId(), kind: "agreement", message: "I agree" };
  expect((await ask(t, token, request)).status).toBe(200);
  expect(replyToCompanion(t.db, t.now(), parent.id, id, request.id, "Thank you")).toBe(true);
  expect((await send("help")).status).toBe(200);
  const remaining = listCompanions(t.db)[0]!.requests;
  expect(remaining).toHaveLength(51);
  expect(remaining.find((r) => r.id === waiting[0]?.id)).toBeUndefined();
  expect(remaining.find((r) => r.id === request.id)?.reply).toBe("Thank you");
});

it("sends an urgent, text-free notice only once per help request to subscribed parents", async () => {
  const push = vi.fn((_url: string | URL | Request, _init?: RequestInit) => Promise.resolve(new Response(null, { status: 201 })));
  const t = testServer({ fetch: push });
  const { parent } = await signIn(t);
  const token = await connect(t, parent.id);
  const browser = browserFor(t, parent.id, () => push.mock.calls);
  const request = { id: newId(), kind: "help", message: "Read this only in the app" };
  expect((await ask(t, token, request)).status).toBe(200);
  expect((await ask(t, token, request)).status).toBe(200);
  expect(browser.notices()).toEqual([{ title: "Belay", body: "A child asked for help. Open Belay.", urgent: true, urgency: "high", url: "/requests#companion-help" }]);
});
