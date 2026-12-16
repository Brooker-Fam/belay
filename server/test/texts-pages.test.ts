/**
 * Phase 5's texts on the parent pages: a phone's Texts tab. Turning texts on and off, the tier and
 * self-harm alerts, what's never read and the private numbers, alerts with "This was a mistake" (a
 * possible danger's), "Add as contact" (a new number's alert, or its counts) and "Block" (while
 * calls are on), what the phone says it can do, and the kid's own words for it, as the phone shows
 * them. Server-rendered, CSRF on every form, a parent's alone, each change in the
 * activity log. Made-up names, 555-01xx numbers and messages only.
 */
import { describe, expect, it } from "vitest";
import { listAudit } from "../src/audit.js";
import { Policy } from "../src/device/schemas.js";
import { saveContact, setCalls, setPrivateNumber } from "../src/family/calls/changes.js";
import { listContacts } from "../src/family/calls/store.js";
import { buildPolicy } from "../src/family/policy.js";
import { listTextAlerts } from "../src/family/texts/store.js";
import { KID_WORDS, NEVER_READ } from "../src/family/texts/words.js";
import { updateSettings } from "../src/settings.js";
import { T0, device, deviceCall, enrollPhone, get, postForm, signIn, testServer } from "./helpers.js";

const FRIEND = "+15555550142";
const STRANGER = "+15555550199";
const PRIVATE = "+15555550177";

/** What the escaping turns these into in the page's HTML. */
const html = (text: string) => text.replaceAll("&", "&amp;").replaceAll("'", "&#39;").replaceAll('"', "&quot;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");

async function family() {
  const t = testServer();
  updateSettings(t.db, { timezone: "America/New_York" });
  const sam = await signIn(t);
  const phone = await enrollPhone(t, "Alex's phone");
  const base = `/devices/${phone.deviceId}`;
  const form = (path: string, fields: Record<string, string | string[]>, csrf = true) => postForm(t, path, { ...(csrf ? { _csrf: sam.csrf } : {}), ...fields }, { cookie: sam.cookie });
  const page = async (path = `${base}/texts`) => {
    const res = await get(t, path, sam.cookie);
    return { status: res.status, html: await res.text() };
  };
  const policy = () => Policy.parse(buildPolicy(t.db, phone.deviceId, t.now()));
  const parent = { kind: "parent", parentId: sam.parent.id } as const;
  const ctx = () => ({ db: t.db, now: t.now() });
  const texts = (body: unknown) => deviceCall(t, phone.token, "texts", body);
  return { t, sam, phone, base, form, page, policy, parent, ctx, texts };
}

let counter = 0;
const alert = (over: Record<string, unknown> = {}) => {
  counter++;
  return { id: `text-${String(counter).padStart(8, "0")}`, at: T0, category: "meet_up", severity: "concern", direction: "in", number: STRANGER, rules_version: 1, ...over };
};

describe("the Texts tab", () => {
  it("needs a parent signed in, and every form needs the CSRF token", async () => {
    const { t, base, form } = await family();
    const res = await get(t, `${base}/texts`);
    expect(res.status).toBe(302);
    expect(res.headers.get("location")).toContain("/login");
    for (const path of [`${base}/texts`, `${base}/texts/off`, `${base}/texts/alerts/text-00000001/mistake`, `${base}/texts/contacts`, `${base}/texts/blocked`]) {
      expect((await form(path, { enabled: "1", tier: "2", name: "X", number: STRANGER }, false)).status, path).toBe(403);
      expect((await postForm(t, path, { enabled: "1", tier: "2" })).status, path).toBe(401);
    }
  });

  it("off: says so, what Option A is, what's never read, and what the kid would see; every phone has the tab", async () => {
    const { base, page } = await family();
    const { status, html: body } = await page();
    expect(status).toBe(200);
    expect(body).toContain(`<a href="${base}/texts" aria-current="page">Texts</a>`);
    expect(body).toContain("Text monitoring is off</strong>. Texting still works. Belay reads no texts on this phone.");
    expect(body).toContain(html("Google Messages stays the kid's texting app"));
    expect(body).toContain(html(NEVER_READ));
    expect(body).toContain("Turn on text alerts");
    // The default choice: alerts without the words, and self-harm alerts.
    expect(body).toMatch(/<input type="radio" name="tier" value="2" checked=""/);
    expect(body).toMatch(/<input type="checkbox" name="self_harm" value="1" checked=""/);
    expect(body).toContain(html(KID_WORDS.kinds));
    expect(body).toContain(html(KID_WORDS.selfHarmTold));
    // Off: how texts work is open, then the choice; no alerts or counts, since none are kept.
    expect(body).toContain('<details class="about" open=""><summary>How monitoring works</summary>');
    expect(body.indexOf('id="texts"')).toBeLessThan(body.indexOf('id="choose"'));
    expect(body.indexOf('id="choose"')).toBeLessThan(body.indexOf('id="kid"'));
    expect(body).not.toContain('id="alerts"');
    expect(body).not.toContain('id="counts"');
    // The other tabs link to it too.
    expect((await page(`${base}/calls`)).html).toContain(`<a href="${base}/texts">Texts</a>`);
  });

  it("turning texts on, choosing what Belay sends, and off: each a parent's change, in the activity log", async () => {
    const { t, base, form, page, policy } = await family();
    let res = await form(`${base}/texts`, { enabled: "1", tier: "2", self_harm: "1" });
    expect(res.status).toBe(302);
    expect(res.headers.get("location")).toBe(`${base}/texts?saved=texts_on#texts`);
    expect(policy().texts).toEqual({ via: "archival", tier: 2, self_harm_alerts: true });
    expect((await page(`${base}/texts?saved=texts_on`)).html).toContain("Text monitoring is on. Belay starts reading new texts when the phone gets this");
    // Tier 3, self-harm alerts off (the box left unticked).
    res = await form(`${base}/texts`, { tier: "3" });
    expect(res.headers.get("location")).toBe(`${base}/texts?saved=saved#texts`);
    expect(policy().texts).toEqual({ via: "archival", tier: 3, self_harm_alerts: false });
    const on = (await page()).html;
    expect(on).toContain("sends you alerts with the message.");
    expect(on).toContain(html(KID_WORDS.kindsAndLine));
    expect(on).toContain(html(KID_WORDS.selfHarmNotTold));
    expect(on).toContain("Turn off text monitoring");
    // On: the alerts and counts first, then the choice; how texts work folded away.
    expect(on).toContain('<details class="about"><summary>How monitoring works</summary>');
    const at = ['id="texts"', 'id="alerts"', 'id="counts"', 'id="choose"', 'id="kid"'].map((id) => on.indexOf(id));
    expect(at.every((i) => i > 0)).toBe(true);
    expect(at).toEqual([...at].sort((a, b) => a - b));
    // A tier that isn't one: the tab again, with why, nothing saved.
    res = await form(`${base}/texts`, { tier: "9" });
    expect(res.status).toBe(400);
    expect(await res.text()).toContain("Choose what Belay sends: who and when, alerts, or alerts with the message.");
    res = await form(`${base}/texts/off`, {});
    expect(res.headers.get("location")).toBe(`${base}/texts?saved=texts_off#texts`);
    expect(policy().texts).toBeNull();
    expect(
      listAudit(t.db, { limit: 10, includeReads: false })
        .filter((e) => e.action.startsWith("texts."))
        .map((e) => [e.action, e.actor, e.parentName])
        .reverse(),
    ).toEqual([
      ["texts.on", "parent", "Sam"],
      ["texts.changed", "parent", "Sam"],
      ["texts.off", "parent", "Sam"],
    ]);
    // In the activity log's words.
    const activity = (await page("/activity")).html;
    expect(activity).toContain("turned texts on");
  });

  it("alerts: the kind, with whom and when, the message at tier 3 escaped, \"This was a mistake\" and \"Add as contact\"", async () => {
    const { t, phone, base, form, page, ctx, parent, texts, policy } = await family();
    await form(`${base}/texts`, { enabled: "1", tier: "3", self_harm: "1" });
    const friend = saveContact(ctx(), phone.deviceId, { name: "Jordan <b>", numbers: [FRIEND], calls: true, texts: true, parent: false }, parent).result.contact;
    const meet = alert({ line: "made-up <script>alert(1)</script> wanna meet up?" });
    const secret = alert({ category: "secrecy", contact_id: friend.id, number: null, at: T0 + 60_000, line: null });
    expect((await texts({ alerts: [meet, secret], stats: [{ day: "2026-11-16", number: STRANGER, sent: 2, received: 3 }] })).status).toBe(200);
    let body = (await page()).html;
    expect(body).toContain("Asking to meet");
    expect(body).toContain("Secrecy");
    expect(body).toContain("Jordan &lt;b&gt;");
    expect(body).not.toContain("<script>alert(1)</script>");
    expect(body).toContain("made-up &lt;script&gt;alert(1)&lt;/script&gt; wanna meet up?");
    expect(body).toContain("The message where the rules found it (the other person&#39;s words):");
    expect(body).toContain(`action="${base}/texts/alerts/${meet.id}/mistake"`);
    // The week's counts, with "Add as contact" beside the number (a possible danger's alert offers it
    // only on the counts: a new number's alert has its own).
    expect(body).toContain("<strong>5</strong> texts");
    expect(body).toContain("2 sent · 3 received, on 1 day");
    expect(body.match(/Add as contact/g)?.length).toBe(1);
    // This was a mistake: the message goes.
    let res = await form(`${base}/texts/alerts/${meet.id}/mistake`, {});
    expect(res.headers.get("location")).toBe(`${base}/texts?saved=mistake#alerts`);
    expect(listTextAlerts(t.db, phone.deviceId).find((a) => a.id === meet.id)).toMatchObject({ line: null, mistakeBy: "Sam" });
    body = (await page()).html;
    expect(body).not.toContain("wanna meet up?");
    expect(body).toContain("Marked a mistake");
    res = await form(`${base}/texts/alerts/text-nothere1/mistake`, {});
    expect(res.status).toBe(400);
    expect(await res.text()).toContain("That alert isn&#39;t there any more");
    // Add as contact, in one step: texts allowed, calls too unless unticked; the phone gets it.
    const v = policy().version;
    res = await form(`${base}/texts/contacts`, { number: STRANGER, name: "Riley" });
    expect(res.headers.get("location")).toBe(`${base}/texts?saved=contact#alerts`);
    expect(listContacts(t.db, phone.deviceId).find((c) => c.name === "Riley")).toMatchObject({ numbers: [STRANGER], calls: false, texts: true, parent: false });
    expect(policy().version).toBe(v + 1);
    expect(listAudit(t.db, { limit: 1, includeReads: false })[0]).toMatchObject({ actor: "parent", action: "calls.changed" });
    body = (await page()).html;
    expect(body).toContain("(now a contact: Riley)");
    expect(body).not.toContain("Add as contact");
    // A number that's already a contact's is refused in words.
    res = await form(`${base}/texts/contacts`, { number: STRANGER, name: "Riley again", calls: "1" });
    expect(res.status).toBe(400);
  });

  it("a new number's alert: Add as contact, never This was a mistake; Block from any alert while calls are on, and it blocks", async () => {
    const { t, phone, base, form, page, ctx, parent, texts, policy } = await family();
    await form(`${base}/texts`, { enabled: "1", tier: "2", self_harm: "1" });
    const fresh = alert({ category: "unknown_contact", severity: "info" });
    const scam = alert({ category: "scam", at: T0 + 60_000 });
    expect((await texts({ alerts: [fresh, scam] })).status).toBe(200);
    let body = (await page()).html;
    expect(body).toContain("A new number");
    expect(body).not.toContain(`action="${base}/texts/alerts/${fresh.id}/mistake"`);
    expect(body).toContain(`action="${base}/texts/alerts/${scam.id}/mistake"`);
    expect(body.match(/Add as contact/g)?.length).toBe(1);
    // Calls off: no Block, since Belay keeps the block list only as the phone app.
    expect(body).not.toContain(`action="${base}/texts/blocked"`);
    setCalls(ctx(), phone.deviceId, { enabled: true }, parent);
    body = (await page()).html;
    expect(body.split(`action="${base}/texts/blocked"`)).toHaveLength(3);
    const v = policy().version;
    const res = await form(`${base}/texts/blocked`, { number: STRANGER });
    expect(res.headers.get("location")).toBe(`${base}/texts?saved=blocked#alerts`);
    expect(policy().blocked_numbers).toEqual([STRANGER]);
    expect(policy().version).toBe(v + 1);
    expect(listAudit(t.db, { limit: 1, includeReads: false })[0]).toMatchObject({ actor: "parent", action: "calls.changed" });
    body = (await page(`${base}/texts?saved=blocked`)).html;
    expect(body).toContain("Blocked: Android blocks their calls and texts once the phone gets this");
    expect(body).not.toContain(`action="${base}/texts/blocked"`);
    expect(body.match(/Blocked: Android blocks their calls and texts to this phone\./g)?.length).toBe(2);
    // A contact's number is refused in words, nothing saved.
    saveContact(ctx(), phone.deviceId, { name: "Jordan", numbers: [FRIEND], calls: true, texts: true, parent: false }, parent);
    const refused = await form(`${base}/texts/blocked`, { number: FRIEND });
    expect(refused.status).toBe(400);
    expect(policy().blocked_numbers).toEqual([STRANGER]);
  });

  it("what the phone says: that it named itself Google Messages' archival app only when it reports no problem", async () => {
    const { t, phone, base, form, page } = await family();
    await form(`${base}/texts`, { enabled: "1", tier: "2", self_harm: "1" });
    const report = (texts: { reading: boolean; via: "archival"; problem?: string }) =>
      deviceCall(t, phone.token, "checkin", { status: device({ enforcement: { policy_version: 0, texts } }) });
    await report({ reading: true, via: "archival" });
    expect((await page()).html).toContain(html("On the phone: Belay reads new texts, and has named itself Google Messages' archival app."));
    await report({ reading: true, via: "archival", problem: "Google Messages isn't the texting app, so Belay reads only texts sent as SMS or MMS, not chats." });
    const body = (await page()).html;
    expect(body).toContain("On the phone: Belay reads new texts.");
    expect(body).not.toContain("archival app.");
    expect(body).toContain(html("Google Messages isn't the texting app, so Belay reads only texts sent as SMS or MMS, not chats."));
  });

  it("the private numbers: linked from the tab, and never read", async () => {
    const { phone, base, page, ctx, parent } = await family();
    setPrivateNumber(ctx(), phone.deviceId, PRIVATE, true, parent);
    const body = (await page()).html;
    expect(body).toContain(`<a href="${base}/calls#private">1 number</a>`);
    expect(body).toContain("Belay never records calls or reads texts with them");
    expect((await page(`${base}/calls`)).html).toContain("Belay never records calls with these numbers, or reads texts with them");
  });

  it("an unknown phone is a 404", async () => {
    const { form, page } = await family();
    expect((await page("/devices/no-such-phone/texts")).status).toBe(404);
    expect((await form("/devices/no-such-phone/texts", { tier: "2" })).status).toBe(404);
  });
});
