/**
 * Phase 5's texts, Option A, on the server (docs/protocol.md, "POST /api/v1/texts" and "Texts
 * rules"): the policy's texts, a parent's alone; POST /api/v1/texts (the device token, 128 KB,
 * strict fields, idempotent), kept only as the setting asks (the tier, self-harm alerts); never
 * anything about a number Belay never reads (taken out before the body is checked) or a private
 * number; urgent alerts pushed at once, by kind only; the phone's report; what's kept, for how long;
 * and "This was a mistake". Made-up 555-01xx numbers and made-up messages only.
 */
import { describe, expect, it, vi } from "vitest";
import { listAudit } from "../src/audit.js";
import { Policy } from "../src/device/schemas.js";
import { saveContact, setPrivateNumber } from "../src/family/calls/changes.js";
import { getDevice } from "../src/family/devices.js";
import { type PolicyContext, buildPolicy } from "../src/family/policy.js";
import { markTextMistake, setTexts } from "../src/family/texts/changes.js";
import { MAX_ALERTS_PER_DAY, alertCountsSince, listTextAlerts, listTextStats, textSettings } from "../src/family/texts/store.js";
import { cleanUp } from "../src/maintenance.js";
import { digestItems } from "../src/ops/notify.js";
import { getSettings, updateSettings } from "../src/settings.js";
import { T0, browserFor, device, deviceCall, enrollPhone, signIn, testServer } from "./helpers.js";

const FRIEND = "+15555550142";
const STRANGER = "+15555550199";
const PRIVATE = "+15555550177";
const DAY = 86_400_000;
/** A made-up message a rule would find: never a real one. */
const LINE = "made-up test words: wanna meet up after school?";

let counter = 0;
const alert = (over: Record<string, unknown> = {}) => {
  counter++;
  return { id: `text-${String(counter).padStart(8, "0")}`, at: T0, category: "meet_up", severity: "concern", direction: "in", number: STRANGER, rules_version: 1, line: LINE, ...over };
};
const stat = (over: Record<string, unknown> = {}) => ({ day: "2026-11-16", number: STRANGER, sent: 1, received: 2, ...over });

async function family(opts: { tier?: 1 | 2 | 3; selfHarmAlerts?: boolean } = {}) {
  const fetch = vi.fn((_url: string | URL | Request, _init?: RequestInit) => Promise.resolve(new Response(null, { status: 201 })));
  const t = testServer({ fetch: fetch as unknown as typeof globalThis.fetch });
  updateSettings(t.db, { timezone: "America/New_York" });
  const sam = await signIn(t);
  const phone = await enrollPhone(t, "Alex's phone");
  const ctx = (): PolicyContext => ({ db: t.db, now: t.now() });
  const parent = { kind: "parent", parentId: sam.parent.id } as const;
  if (opts.tier) setTexts(ctx(), phone.deviceId, { enabled: true, tier: opts.tier, ...(opts.selfHarmAlerts === undefined ? {} : { selfHarmAlerts: opts.selfHarmAlerts }) }, parent);
  const texts = (body: unknown, token = phone.token) => deviceCall(t, token, "texts", body);
  const policy = () => Policy.parse(buildPolicy(t.db, phone.deviceId, t.now()));
  const alerts = () => listTextAlerts(t.db, phone.deviceId, { limit: 5000 });
  const view = () => getDevice(t.db, phone.deviceId, getSettings(t.db), t.now());
  return { t, sam, phone, ctx, parent, texts, policy, alerts, view, fetch };
}

describe("the policy's texts", () => {
  it("is null until a parent turns texts on; then the tier and self-harm alerts, each change in the activity log", async () => {
    const { t, phone, ctx, parent, policy } = await family();
    expect(policy().texts).toBeNull();
    const v0 = policy().version;
    // Off and never on: nothing to do, nothing kept.
    expect(setTexts(ctx(), phone.deviceId, { enabled: false }, parent).result.already).toBe(true);
    expect(textSettings(t.db, phone.deviceId)).toBeNull();
    // On: alerts without the words, and self-harm alerts, unless the parent chooses otherwise.
    setTexts(ctx(), phone.deviceId, { enabled: true }, parent);
    expect(policy()).toMatchObject({ version: v0 + 1, texts: { via: "archival", tier: 2, self_harm_alerts: true } });
    setTexts(ctx(), phone.deviceId, { tier: 3, selfHarmAlerts: false }, parent);
    expect(policy()).toMatchObject({ version: v0 + 2, texts: { via: "archival", tier: 3, self_harm_alerts: false } });
    expect(setTexts(ctx(), phone.deviceId, { tier: 3 }, parent).result.already).toBe(true);
    expect(policy().version).toBe(v0 + 2);
    // Off: null again, the choices kept for next time.
    setTexts(ctx(), phone.deviceId, { enabled: false }, parent);
    expect(policy().texts).toBeNull();
    setTexts(ctx(), phone.deviceId, { enabled: true }, parent);
    expect(policy().texts).toEqual({ via: "archival", tier: 3, self_harm_alerts: false });
    expect(
      listAudit(t.db, { limit: 10, includeReads: false })
        .filter((e) => e.action.startsWith("texts."))
        .map((e) => [e.action, e.detail])
        .reverse(),
    ).toEqual([
      ["texts.on", { tier: 2, self_harm_alerts: true, version: v0 + 1 }],
      ["texts.changed", { tier: 3, self_harm_alerts: false, version: v0 + 2 }],
      ["texts.off", { tier: 3, self_harm_alerts: false, version: v0 + 3 }],
      ["texts.on", { tier: 3, self_harm_alerts: false, version: v0 + 4 }],
    ]);
    // A tier that isn't one is refused in words.
    expect(() => setTexts(ctx(), phone.deviceId, { tier: 4 }, parent)).toThrow("Choose what Belay sends: who and when, alerts, or alerts with the message.");
  });

  it("is a parent's alone: never an AI app's itself (it only proposes) or a caregiver's", async () => {
    const { phone, ctx, sam } = await family();
    const ai = { kind: "ai", parentId: sam.parent.id, clientName: "Claude" } as unknown as { kind: "parent"; parentId: string };
    expect(() => setTexts(ctx(), phone.deviceId, { enabled: true }, ai)).toThrow("Only a parent turns texts on or off");
    const caregiver = { kind: "caregiver", caregiverId: "c1" } as unknown as { kind: "parent"; parentId: string };
    expect(() => setTexts(ctx(), phone.deviceId, { enabled: false }, caregiver)).toThrow("Only a parent");
    expect(() => markTextMistake(ctx(), phone.deviceId, "text-00000001", ai)).toThrow("Only a parent marks a text alert as a mistake");
  });
});

describe("POST /api/v1/texts", () => {
  it("needs the phone's token and checks the body: strict fields, at most 500 counts and 200 alerts, lines of 280, 128 KB", async () => {
    const { texts } = await family({ tier: 2 });
    expect((await texts({ alerts: [alert()] }, "not-a-token")).status).toBe(401);
    for (const bad of [
      { alerts: [alert()], extra: 1 },
      { alerts: [{ ...alert(), words: "hello" }] },
      { alerts: [alert({ category: "gossip" })] },
      { alerts: [alert({ severity: "loud" })] },
      { alerts: [alert({ direction: "sideways" })] },
      { alerts: [alert({ id: "short" })] },
      { alerts: [alert({ rules_version: 0 })] },
      { alerts: [alert({ line: "x".repeat(281) })] },
      { stats: [stat({ day: "Nov 16" })] },
      { stats: [stat({ sent: -1 })] },
      { stats: [stat({ received: 100_001 })] },
      { stats: [{ ...stat(), words: "hello" }] },
      { stats: Array.from({ length: 501 }, (_, i) => stat({ number: `+1555555${String(1000 + i)}` })) },
      { alerts: Array.from({ length: 201 }, () => alert()) },
    ]) {
      const res = await texts(bad);
      expect(res.status, JSON.stringify(bad).slice(0, 80)).toBe(400);
      expect(((await res.json()) as { error: string }).error).toBe("invalid_request");
    }
    // The error names the field, never what was in it.
    const res = await texts({ alerts: [alert({ line: `my secret ${"x".repeat(280)}` })] });
    expect(await res.text()).not.toContain("secret");
    expect((await texts({})).status).toBe(200);
    expect((await texts({ alerts: [alert()], pad: "x".repeat(128 * 1024) })).status).toBe(413);
  });

  it("keeps nothing while texts are off: accepts, drops and counts it, so the phone stops sending", async () => {
    const { t, phone, ctx, parent, texts, alerts } = await family();
    expect(await (await texts({ alerts: [alert()], stats: [stat()] })).json()).toEqual({ server_time: t.now(), accepted: 2 });
    expect(alerts()).toEqual([]);
    expect(listTextStats(t.db, phone.deviceId)).toEqual([]);
    setTexts(ctx(), phone.deviceId, { enabled: true }, parent);
    setTexts(ctx(), phone.deviceId, { enabled: false }, parent);
    await texts({ alerts: [alert()], stats: [stat()] });
    expect(alerts()).toEqual([]);
    expect(textSettings(t.db, phone.deviceId)).toMatchObject({ enabled: false, dropped: 2, droppedAt: t.now() });
    expect(t.logs).toContain("A phone sent 2 text counts or alerts its texts setting didn't ask for: not kept.");
  });

  it("tier 2: the kind, with whom and when, never the words; idempotent by id", async () => {
    const { t, texts, alerts } = await family({ tier: 2 });
    const first = alert();
    expect(await (await texts({ alerts: [first, first] })).json()).toMatchObject({ accepted: 2 });
    expect(await (await texts({ alerts: [first] })).json()).toMatchObject({ accepted: 1 });
    expect(alerts()).toEqual([
      {
        id: first.id,
        at: T0,
        category: "meet_up",
        severity: "concern",
        direction: "in",
        contactId: null,
        contactName: null,
        number: STRANGER,
        rulesVersion: 1,
        line: null,
        receivedAt: t.now(),
        mistakeAt: null,
        mistakeBy: null,
      },
    ]);
    expect(JSON.stringify(t.deps.server.prepare("SELECT * FROM text_alerts").all())).not.toContain("meet up after school");
  });

  it("tier 3: the one message too, never a self-harm alert's; tier 1: only first texts from new numbers", async () => {
    const three = await family({ tier: 3 });
    const meet = alert();
    const hurt = alert({ category: "self_harm", severity: "urgent", direction: "out", line: "made-up test words about feeling low" });
    await three.texts({ alerts: [meet, hurt] });
    expect(three.alerts().map((a) => [a.category, a.line])).toEqual([
      ["meet_up", LINE],
      ["self_harm", null],
    ]);
    const one = await family({ tier: 1 });
    const fresh = alert({ category: "unknown_contact", severity: "info", line: null });
    await one.texts({ alerts: [alert(), fresh] });
    expect(one.alerts().map((a) => a.category)).toEqual(["unknown_contact"]);
    expect(textSettings(one.t.db, one.phone.deviceId)?.dropped).toBe(1);
  });

  it("self-harm alerts only while the parents chose to hear of them", async () => {
    const { texts, alerts } = await family({ tier: 2, selfHarmAlerts: false });
    await texts({ alerts: [alert({ category: "self_harm", severity: "urgent", direction: "out", line: null })] });
    expect(alerts()).toEqual([]);
  });

  it("a contact's alert and counts keep their name, never a number beside them", async () => {
    const { t, phone, ctx, parent, texts, alerts } = await family({ tier: 2 });
    const friend = saveContact(ctx(), phone.deviceId, { name: "Jordan", numbers: [FRIEND], calls: true, texts: true, parent: false }, parent).result.contact;
    await texts({ alerts: [alert({ category: "secrecy", contact_id: friend.id, number: FRIEND })], stats: [stat({ contact_id: friend.id, number: FRIEND })] });
    expect(alerts()[0]).toMatchObject({ contactId: friend.id, contactName: "Jordan", number: null });
    expect(listTextStats(t.db, phone.deviceId)).toEqual([{ day: "2026-11-16", contactId: friend.id, number: null, sent: 1, received: 2 }]);
  });

  it("counts: the day's totals so far, the larger count staying; only days that can be now, or the last 90", async () => {
    const { t, phone, texts } = await family({ tier: 1 });
    await texts({ stats: [stat({ sent: 3, received: 1 })] });
    await texts({ stats: [stat({ sent: 2, received: 5 })] });
    expect(listTextStats(t.db, phone.deviceId)).toEqual([{ day: "2026-11-16", contactId: null, number: STRANGER, sent: 3, received: 5 }]);
    await texts({ stats: [stat({ day: "2026-08-01" }), stat({ day: "2026-11-19" }), stat({ day: "2026-11-17", number: FRIEND })] });
    expect(listTextStats(t.db, phone.deviceId).map((s) => s.day)).toEqual(["2026-11-17", "2026-11-16"]);
  });

  it("never keeps anything about 911, an emergency number, 988, a short number or a private number, and says so without the number", async () => {
    const { t, phone, ctx, parent, texts, alerts } = await family({ tier: 3 });
    setPrivateNumber(ctx(), phone.deviceId, PRIVATE, true, parent);
    const helpline = saveContact(ctx(), phone.deviceId, { name: "Helpline", numbers: [PRIVATE], calls: true, texts: true, parent: false }, parent);
    expect(helpline.version).toBeGreaterThan(0);
    const contactWithPrivate = helpline.result.contact;
    const ok = alert();
    const res = await texts({
      alerts: [
        ok,
        alert({ number: "911" }),
        alert({ number: "988", category: "self_harm", direction: "out" }),
        alert({ number: "+18002738255" }),
        alert({ number: "741741" }),
        alert({ number: PRIVATE }),
        alert({ contact_id: contactWithPrivate.id, number: null }),
        // Not E.164 and naming 988: taken out before the body is checked, so the others still count.
        { id: "text-zzzz0001", number: "988", whatever: true },
      ],
      stats: [stat({ number: "988" }), stat({ number: "12345" }), stat({ number: PRIVATE }), stat({ contact_id: contactWithPrivate.id, number: null })],
    });
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ accepted: 12 });
    expect(alerts().map((a) => a.id)).toEqual([ok.id]);
    expect(listTextStats(t.db, phone.deviceId)).toEqual([]);
    expect(t.logs).toContain(
      "A phone sent 9 text counts or alerts Belay never keeps (an emergency number, 988, a short number or a private number): not kept. Belay on the phone shouldn't send them.",
    );
    // Never a number, nor the phone.
    expect(t.logs.join("\n").replaceAll("an emergency number, 988, a short number", "")).not.toMatch(/988|911|741741|12345|5555550177|8002738255|Alex/);
  });

  it("making a number private deletes what was kept of its texts", async () => {
    const { t, phone, ctx, parent, texts, alerts } = await family({ tier: 2 });
    await texts({ alerts: [alert({ number: PRIVATE }), alert()], stats: [stat({ number: PRIVATE }), stat()] });
    expect(alerts()).toHaveLength(2);
    setPrivateNumber(ctx(), phone.deviceId, PRIVATE, true, parent);
    expect(alerts().map((a) => a.number)).toEqual([STRANGER]);
    expect(listTextStats(t.db, phone.deviceId).map((s) => s.number)).toEqual([STRANGER]);
  });

  it("keeps at most 500 new alerts a phone a day", async () => {
    const { t, phone, texts, alerts } = await family({ tier: 2 });
    for (let i = 0; i < 3; i++) await texts({ alerts: Array.from({ length: 200 }, () => alert()) });
    expect(alerts()).toHaveLength(MAX_ALERTS_PER_DAY);
    t.advance(DAY + 1);
    await texts({ alerts: [alert()] });
    expect(alerts()).toHaveLength(MAX_ALERTS_PER_DAY + 1);
    expect(textSettings(t.db, phone.deviceId)?.dropped).toBe(100);
  });
});

describe("telling the parents", () => {
  it("urgent alerts reach every parent's browsers at once, by kind only: never the message or the number", async () => {
    const { t, phone, texts, fetch, sam, alerts } = await family({ tier: 3 });
    const browser = browserFor(t, sam.parent.id, () => fetch.mock.calls);
    const nudes = alert({ category: "explicit_request", severity: "urgent", line: "made-up test words asking for photos" });
    await texts({ alerts: [alert(), nudes] });
    await vi.waitFor(() => {
      expect(fetch).toHaveBeenCalledTimes(1);
    });
    expect(browser.notices()).toEqual([
      {
        title: "Belay: a text alert",
        body: "Alex's phone: Belay found possible a request for photos or sexual content. Simple rules found it, so it may be a mistake.",
        url: `/devices/${phone.deviceId}/texts`,
        urgent: true,
        urgency: "high",
      },
    ]);
    expect(alerts().find((a) => a.id === nudes.id)).toBeDefined();
    expect(t.deps.server.prepare("SELECT notified_at FROM text_alerts WHERE id = ?").get(nudes.id)).toEqual({ notified_at: t.now() });
    // A concern waits for the parent page and the daily summary.
    await texts({ alerts: [alert({ category: "secrecy" })] });
    await texts({ alerts: [alert({ category: "self_harm", severity: "urgent", direction: "out", line: null })] });
    await vi.waitFor(() => {
      expect(fetch).toHaveBeenCalledTimes(2);
    });
    expect(browser.notices()[1]?.body).toBe("Alex's phone: Belay found possible words about self-harm in a text the kid sent. Belay showed the kid 988's number. Simple rules found it, so it may be a mistake.");
  });

  it("the daily summary counts the last day's alerts by kind: never who, never the words", async () => {
    const { t, texts, view } = await family({ tier: 2 });
    await texts({ alerts: [alert(), alert({ category: "scam" }), alert({ category: "unknown_contact", severity: "info", line: null }), alert({ category: "bullying" })] });
    const counts = alertCountsSince(t.db, t.now() - DAY);
    expect(counts).toEqual({ concerns: 3, newNumbers: 1 });
    const items = digestItems({ phones: [view()!], requests: 0, proposals: 0, server: [], now: t.now(), texts: counts });
    expect(items).toEqual(["possible dangers in 3 texts", "a new number texted"]);
    // A day later, they're the day before's.
    t.advance(DAY + 1);
    expect(alertCountsSince(t.db, t.now() - DAY)).toEqual({ concerns: 0, newNumbers: 0 });
  });
});

describe("what the phone says about texts", () => {
  it("with texts on: the server's own words when it can't read them, and the phone's kept apart", async () => {
    const { t, phone, ctx, parent, view } = await family();
    const report = (texts: { reading: boolean; via: "archival" | "sms_app"; problem?: string }) =>
      deviceCall(t, phone.token, "checkin", { status: device({ enforcement: { policy_version: 0, texts } }) });
    await report({ reading: false, via: "archival", problem: "Belay doesn't have permission to read texts" });
    // Texts off: the phone's report means nothing.
    expect(view()?.problems.map((p) => p.code)).not.toContain("texts_not_reading");
    setTexts(ctx(), phone.deviceId, { enabled: true }, parent);
    expect(view()?.problems).toEqual(
      expect.arrayContaining([
        { code: "texts_not_reading", text: "Belay can't read texts on the phone, so it can't count them or find possible dangers. Texting still works" },
        { code: "phone_reported", text: "Belay on the phone says: Belay doesn't have permission to read texts", fromPhone: "Belay doesn't have permission to read texts" },
      ]),
    );
    expect(digestItems({ phones: [view()!], requests: 0, proposals: 0, server: [], now: t.now() })).toContain("Belay can't read texts on a phone");
    await report({ reading: true, via: "archival" });
    expect(view()?.problems.map((p) => p.code)).not.toContain("texts_not_reading");
  });
});

describe("what's kept", () => {
  it("alerts a year, counts 90 days, then the hourly clean-up deletes them", async () => {
    const { t, phone, texts, alerts } = await family({ tier: 2 });
    await texts({ alerts: [alert()], stats: [stat()] });
    t.advance(91 * DAY);
    cleanUp(t.deps.server, t.now());
    expect(alerts()).toHaveLength(1);
    expect(listTextStats(t.db, phone.deviceId)).toEqual([]);
    t.advance(275 * DAY);
    cleanUp(t.deps.server, t.now());
    expect(alerts()).toEqual([]);
  });

  it("\"This was a mistake\" marks the alert and deletes its message, in the activity log without it", async () => {
    const { t, phone, ctx, parent, texts, alerts } = await family({ tier: 3 });
    const meet = alert();
    await texts({ alerts: [meet] });
    expect(alerts()[0]?.line).toBe(LINE);
    t.advance(60_000);
    expect(markTextMistake(ctx(), phone.deviceId, meet.id, parent).result.already).toBe(false);
    expect(alerts()[0]).toMatchObject({ line: null, mistakeAt: t.now(), mistakeBy: "Sam" });
    expect(markTextMistake(ctx(), phone.deviceId, meet.id, parent).result.already).toBe(true);
    const entry = listAudit(t.db, { limit: 5, includeReads: false }).find((e) => e.action === "texts.mistake");
    expect(entry?.detail).toEqual({ category: "meet_up", rules_version: 1 });
    expect(JSON.stringify(listAudit(t.db, { limit: 50, includeReads: false }))).not.toContain("meet up after school");
    expect(alertCountsSince(t.db, t.now() - DAY)).toEqual({ concerns: 0, newNumbers: 0 });
    expect(() => markTextMistake(ctx(), phone.deviceId, "text-nothere1", parent)).toThrow("That alert isn't there any more");
  });
});
