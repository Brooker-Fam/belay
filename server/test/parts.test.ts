/**
 * Proposals in parts (family/parts, docs/mcp.md's "Every action on the parent page, from the
 * chat"): the kinds an AI app proposes besides propose_change's, screen time's, calls' and Wi-Fi
 * only's. Each part says what it was when proposed and what it would be: the Approve card says
 * exactly what changes, on which phone (or the whole family); approving applies it through the
 * parent page's own functions, in the approving parent's name; a part whose subject changed since
 * makes the proposal out of date, and nothing changes. Made-up names and 555-01xx numbers only.
 */
import { describe, expect, it } from "vitest";
import { listAudit } from "../src/audit.js";
import { Policy } from "../src/device/schemas.js";
import { callSettings } from "../src/family/calls/store.js";
import { addCaregiver, endCaregiver } from "../src/family/caregivers/changes.js";
import { listCaregivers } from "../src/family/caregivers/store.js";
import { keptFor } from "../src/family/collection.js";
import { findDeviceByName } from "../src/family/devices.js";
import { locationSettings } from "../src/family/location/store.js";
import { setLocation } from "../src/family/location/changes.js";
import { answerState } from "../src/family/parts/answer.js";
import { type CaregiversPart, caregiverNamed } from "../src/family/parts/caregivers.js";
import { type PartBase, parentReader } from "../src/family/parts/core.js";
import { type PartsKind } from "../src/family/parts/index.js";
import { type WebPart, webArea } from "../src/family/parts/web.js";
import { DNS_FILTERS, RuleRefused, SAFE_CHROME, answerRequest, buildPolicy, setWeb, type PolicyContext } from "../src/family/policy.js";
import { approveFields, approveProposal, createProposal, getProposal, listProposals, parentWords, pendingFor, proposalWords, rejectProposal } from "../src/family/proposals.js";
import { getRequest } from "../src/family/requests.js";
import { moveToStage, saveStage } from "../src/family/screentime/changes.js";
import { NO_RULES, findStageByName, offBelayStage, phoneRules } from "../src/family/screentime/rules.js";
import { setTexts } from "../src/family/texts/changes.js";
import { textSettings } from "../src/family/texts/store.js";
import { getSettings, updateSettings } from "../src/settings.js";
import { T0, deviceCall, enrollPhone, get, pkg, postForm, signIn, snapshot, testServer } from "./helpers.js";

const MIN = 60_000;
const DAY = 24 * 60 * MIN;
const CLEAN = DNS_FILTERS.cleanbrowsing.host;

async function family() {
  const t = testServer();
  updateSettings(t.db, { timezone: "America/New_York" });
  const sam = await signIn(t);
  const phone = await enrollPhone(t, "Alex's phone");
  await deviceCall(t, phone.token, "inventory", snapshot([pkg("com.example.maps", { label: "Trail Maps" })], T0));
  const ctx = (): PolicyContext => ({ db: t.db, now: t.now() });
  const parent = { kind: "parent", parentId: sam.parent.id } as const;
  /** As an AI app proposes: parts, each with what it was. */
  const propose = (kind: PartsKind, parts: (PartBase & Record<string, unknown>)[], deviceId: string | null = phone.deviceId, reason = "The parent asked.") =>
    createProposal(t.db, t.now(), deviceId, { kind, parts }, reason, { parentId: sam.parent.id, clientName: "Claude" });
  const approve = (id: string, opts: { fingerprint?: string } = {}) => approveProposal(ctx(), id, sam.parent.id, null, opts);
  const policy = () => Policy.parse(buildPolicy(t.db, phone.deviceId, t.now()));
  const page = async (path: string) => (await get(t, path, sam.cookie)).text();
  const form = (path: string, fields: Record<string, string> = {}) => postForm(t, path, { _csrf: sam.csrf, ...fields }, { cookie: sam.cookie });
  const words = (id: string) => {
    const p = getProposal(t.db, id);
    if (!p) throw new Error("no such proposal");
    return parentWords(t.db, p, t.now());
  };
  return { t, sam, phone, ctx, parent, propose, approve, policy, page, form, words };
}

/** A page's words as a parent reads them. */
const plain = (html: string) => html.replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, "&");

describe("a proposal in parts", () => {
  it("says on its Approve card what changes, on which phone, with each change's effect, and approving applies it in the parent's name", async () => {
    const { t, phone, ctx, parent, propose, approve, policy, page } = await family();
    setWeb(ctx(), phone.deviceId, { privateDns: CLEAN }, parent);
    const { proposal } = propose("web", [
      { what: "filter", from: CLEAN, to: null },
      { what: "hide_browsers", from: false, to: true },
    ]);
    const html = plain(await page("/proposals"));
    expect(html).toContain("Change the web filter: turn off the web filter (CleanBrowsing Family) (and 1 more change)");
    expect(html).toContain("Alex's phone");
    expect(html).toContain('Turn off the web filter (CleanBrowsing Family) <span class="chip blocked">loosens</span>');
    expect(html).toContain('Hide every browser <span class="chip allowed">tightens</span>');
    expect(html).toContain(`action="/proposals/${proposal.id}/approve"`);
    expect(policy().web).toMatchObject({ private_dns: CLEAN, hide_browsers: false });
    expect(approve(proposal.id)).toMatchObject({ ok: true });
    expect(policy().web).toMatchObject({ private_dns: null, hide_browsers: true });
    const log = listAudit(t.db, { limit: 5, includeReads: false });
    expect(log.find((e) => e.action === "policy.web")).toMatchObject({ actor: "parent", parentId: parent.parentId });
    expect(log.find((e) => e.action === "proposal.approved")).toMatchObject({
      actor: "parent",
      detail: { change: "Change the web filter: turn off the web filter (CleanBrowsing Family) (and 1 more change)", client: "Claude" },
    });
    expect(listAudit(t.db, { limit: 20, includeReads: false }).find((e) => e.action === "proposal.created")).toMatchObject({ actor: "ai", clientName: "Claude" });
  });

  it("is out of date when what a part was about changed since, and nothing changes", async () => {
    const { t, phone, ctx, parent, propose, approve, policy, page, form } = await family();
    setWeb(ctx(), phone.deviceId, { privateDns: CLEAN }, parent);
    const { proposal } = propose("web", [{ what: "filter", from: CLEAN, to: null }]);
    t.advance(MIN);
    setWeb(ctx(), phone.deviceId, { privateDns: DNS_FILTERS.adguard.host }, parent);
    expect(plain(await page("/proposals"))).toContain("The web filter changed after this was proposed.");
    const res = await form(`/proposals/${proposal.id}/approve`);
    expect(res.status).toBe(409);
    expect(plain(await res.text())).toContain("Nothing changed: that proposal was out of date. The web filter changed after this was proposed.");
    expect(policy().web.private_dns).toBe(DNS_FILTERS.adguard.host);
    expect(getProposal(t.db, proposal.id)).toMatchObject({ status: "outdated", outdatedWhy: "The web filter changed after this was proposed." });
    // One that would change nothing now is out of date too.
    const { proposal: again } = propose("texts", [{ what: "on", from: false, to: true }]);
    setTexts(ctx(), phone.deviceId, { enabled: true }, parent);
    expect(approve(again.id)).toEqual({ ok: false, outdated: true, reason: "It changes nothing now: it's like that already." });
  });

  it("the same parts again are the same proposal, whatever each was when proposed; a rejected one changes nothing", async () => {
    const { t, phone, ctx, parent, propose, sam } = await family();
    const first = propose("texts", [{ what: "on", from: false, to: true }]);
    setTexts(ctx(), phone.deviceId, { enabled: true }, parent);
    setTexts(ctx(), phone.deviceId, { enabled: false }, parent);
    const second = propose("texts", [{ what: "on", from: true, to: true }], phone.deviceId, "Again");
    expect(second).toMatchObject({ duplicate: true, proposal: { id: first.proposal.id } });
    expect(rejectProposal(t.db, t.now(), first.proposal.id, sam.parent.id)).toMatchObject({ ok: true });
    expect(textSettings(t.db, phone.deviceId)?.enabled).toBe(false);
  });

  it("texts, calls' settings, location and a phone's settings apply through the parent page's own functions", async () => {
    const { t, phone, propose, approve } = await family();
    const ids = [
      propose("texts", [
        { what: "on", from: false, to: true },
        { what: "tier", from: 2, to: 1 },
        { what: "self_harm", from: true, to: true },
      ]).proposal.id,
      propose("call_settings", [{ what: "log", from: false, to: true }]).proposal.id,
      propose("location", [
        // A new phone shares where it is periodically.
        { what: "mode", from: "periodic", to: "on_demand" },
        { what: "keep_on", from: false, to: true },
      ]).proposal.id,
      propose("phone", [
        { what: "name", from: "Alex's phone", to: "Alex's tablet" },
        { what: "new_apps", from: "allow", to: "ask" },
      ]).proposal.id,
    ];
    for (const id of ids) expect(approve(id), id).toMatchObject({ ok: true });
    expect(textSettings(t.db, phone.deviceId)).toMatchObject({ enabled: true, tier: 1 });
    expect(callSettings(t.db, phone.deviceId)).toMatchObject({ log: true });
    expect(locationSettings(t.db, phone.deviceId)).toMatchObject({ mode: "on_demand", keepOn: true });
    expect(findDeviceByName(t.db, "Alex's tablet")?.id).toBe(phone.deviceId);
    expect(Policy.parse(buildPolicy(t.db, phone.deviceId, t.now())).apps.new_apps).toBe("ask");
    expect(listAudit(t.db, { limit: 30, includeReads: false }).find((e) => e.action === "device.renamed")).toMatchObject({ actor: "parent", detail: { from: "Alex's phone", to: "Alex's tablet" } });
  });

  it("a screen-time zone the phone can't follow is out of date at Approve, so it doesn't wait for ever", async () => {
    const { t, phone, propose, approve } = await family();
    // change_phone refuses one; a proposal that has one anyway (made before it checked) can't be approved.
    const { proposal } = propose("phone", [{ what: "screen_time_zone", from: "phone", to: "Not/AZone" }]);
    expect(approve(proposal.id)).toEqual({ ok: false, outdated: true, reason: "Pick a time zone from the list, or the phone's own." });
    expect(pendingFor(t.db, phone.deviceId)).toBe(0);
    const { proposal: real } = propose("phone", [{ what: "screen_time_zone", from: "phone", to: "America/Toronto" }]);
    expect(approve(real.id)).toMatchObject({ ok: true });
    expect(phoneRules(t.db, phone.deviceId).settings.zone).toBe("America/Toronto");
  });

  it("an AI app's words name nothing a parent keeps from it, and never what a private number, website or caregiver is", async () => {
    const { t, propose } = await family();
    const proposals = [
      propose("call_settings", [{ what: "private", number: "+15555550150", from: false, to: true }]).proposal,
      propose("web", [{ what: "private", site: "counselor.example.org", from: false, to: true }]).proposal,
      propose("texts", [{ what: "on", from: false, to: true }]).proposal,
      propose("caregivers", [{ what: "renew", name: "Grandma Jo", from: null, to: { ends_at: T0 + 2 * DAY } }], null).proposal,
      propose("family", [{ what: "silent_hours", from: 24, to: 12 }], null).proposal,
    ];
    const ai = { tz: "America/New_York", now: t.now(), ai: getSettings(t.db).aiScopes };
    const told = proposals.map((p) => proposalWords(t.db, p, ai).title);
    expect(told).toEqual([
      "Change calls: a change to the private numbers",
      "Change the web filter: a change to the private websites",
      "Change texts: a change to texts",
      "Change caregivers: renew a caregiver's access",
      "Change the family's settings: a phone counts as silent after 12 hours without checking in",
    ]);
    // A parent reads each in full.
    const parent = proposals.map((p) => proposalWords(t.db, p, parentReader("America/New_York", t.now())).title);
    expect(parent[0]).toContain("+15555550150");
    expect(parent[1]).toContain("counselor.example.org");
    expect(parent[3]).toContain("Grandma Jo");
    expect(parent[4]).toContain("(was 24)");
  });
});

describe("an answer to the kid, in parts", () => {
  it("treats an answer proposed without an app revision as out of date", async () => {
    const { t, phone, propose, approve, policy } = await family();
    await deviceCall(t, phone.token, "requests", {
      requests: [{ id: "request-0001", kind: "app", package: "com.example.maps", label: "Trail Maps", asked_at: t.now() }],
    });
    const old = propose("answer", [{
      what: "answer",
      request: "request-0001",
      kind: "app",
      about: "Trail Maps",
      from: { status: "pending", answered_at: null },
      to: { answer: "approved", note: null, minutes: null },
    }]).proposal;
    const before = policy();
    expect(approve(old.id)).toMatchObject({ ok: false, outdated: true });
    expect(policy()).toEqual(before);
  });

  it("shows the words the kid reads, answers the request as the parent page does, and is out of date once it's answered", async () => {
    const { t, phone, ctx, parent, propose, approve, policy, page } = await family();
    await deviceCall(t, phone.token, "requests", {
      requests: [
        { id: "request-0001", kind: "app", package: "com.example.maps", label: "Trail Maps", reason: "For the hike", asked_at: t.now() },
        { id: "request-0002", kind: "app", package: "com.example.game", label: "Block Party", reason: "Please", asked_at: t.now() },
      ],
    });
    const answer = (request: string) => {
      const r = getRequest(t.db, phone.deviceId, request);
      if (r?.kind !== "app") throw new Error("Missing app request");
      return {
        what: "answer",
        request,
        kind: r.kind,
        about: r.label,
        from: answerState(r),
        to: { answer: "approved", note: "Yes, for the hike.", minutes: null },
      };
    };
    const yes = propose("answer", [answer("request-0001")]).proposal;
    expect(plain(await page("/proposals"))).toContain('Answer the kid\'s request for Trail Maps: yes, with the words the kid reads: "Yes, for the hike." <span class="chip blocked">loosens</span>');
    expect(approve(yes.id)).toMatchObject({ ok: true });
    expect(getRequest(t.db, phone.deviceId, "request-0001")).toMatchObject({ status: "approved", note: "Yes, for the hike." });
    expect(policy().apps.decisions).toContainEqual({ package: "com.example.maps", state: "allowed" });
    // A parent answered the other one meanwhile: the proposal is out of date.
    const stale = propose("answer", [answer("request-0002")]).proposal;
    answerRequest(ctx(), phone.deviceId, "request-0002", "talk", parent, "Let's talk at dinner");
    expect(approve(stale.id)).toMatchObject({ ok: false, outdated: true, reason: "The request or app rule changed after this was proposed." });
    expect(getRequest(t.db, phone.deviceId, "request-0002")).toMatchObject({ status: "talk", note: "Let's talk at dinner" });
  });
});

describe("the whole family's proposals: caregivers, stages and the family's settings", () => {
  const grandma = (phone: { deviceId: string }, endsAt: number): CaregiversPart => ({
    what: "add",
    to: { name: "Grandma Jo", phones: [{ id: phone.deviceId, name: "Alex's phone" }], can: { status: true, pause: true, help: false, locate: false }, ends_at: endsAt },
    from: null,
  });

  it("are about no one phone: listed as the whole family's, and counted apart from a phone's", async () => {
    const { t, phone, propose, page } = await family();
    propose("family", [{ what: "timezone", from: "America/New_York", to: "America/Chicago" }], null);
    propose("texts", [{ what: "on", from: false, to: true }]);
    expect(pendingFor(t.db, null)).toBe(1);
    expect(pendingFor(t.db, phone.deviceId)).toBe(1);
    expect(listProposals(t.db, { deviceId: null }).map((p) => p.change.kind)).toEqual(["family"]);
    expect(plain(await page("/proposals"))).toContain("The whole family");
    // A family's kind names no phone, and a phone's kind always names one.
    expect(() => propose("family", [{ what: "silent_hours", from: 24, to: 12 }])).toThrow("A proposal names a phone exactly when its kind is about one");
    expect(() => propose("texts", [{ what: "on", from: false, to: true }], null)).toThrow("A proposal names a phone exactly when its kind is about one");
  });

  it("renewing a caregiver's access says what comes back: every phone they had, and everything they may do", async () => {
    const { t, ctx, parent, phone, propose, approve, page } = await family();
    const can = { status: true, pause: false, help: false, locate: true };
    const jo = addCaregiver(ctx(), { name: "Grandma Jo", phones: [phone.deviceId], can, endsAt: t.now() + DAY }, parent);
    const renew = (days: number) => ({ what: "renew", name: "Grandma Jo", from: caregiverNamed(t.db, "Grandma Jo"), to: { ends_at: t.now() + days * DAY } });
    propose("caregivers", [renew(2)], null);
    endCaregiver(ctx(), jo.caregiver.id, parent);
    const { proposal } = propose("caregivers", [renew(3)], null);
    const html = plain(await page("/proposals"));
    expect(html).toContain("Renew Grandma Jo's access until Nov 18, 2026, 10:00 AM: for Alex's phone, who may see whether the phone is on; check where the phone is now");
    expect(html).toContain("Give Grandma Jo access again until Nov 19, 2026, 10:00 AM: for Alex's phone, who may see whether the phone is on; check where the phone is now");
    expect(approve(proposal.id)).toMatchObject({ ok: true });
    expect(listCaregivers(t.db)[0]).toMatchObject({ endedAt: null, phones: [phone.deviceId], can });
  });

  it("adding a caregiver shows the approving parent their one-time link, once; a name taken since makes it out of date", async () => {
    const { t, ctx, parent, phone, propose, approve, page, form } = await family();
    const { proposal } = propose("caregivers", [grandma(phone, t.now() + 3 * DAY)], null, "Grandma picks Alex up from school this week.");
    const html = plain(await page("/proposals"));
    expect(html).toContain(
      'Add a caregiver: Grandma Jo, for Alex\'s phone, who may see whether the phone is on; pause it, or lock it now, until Nov 19, 2026, 10:00 AM. You get a one-time link for them when you approve <span class="chip warn">gives access</span>',
    );
    // The title is the first change, cut at a word.
    expect(html).toContain("<strong>Change caregivers: add a caregiver: Grandma Jo, for Alex's phone, who may see whether the phone is on; pause it, or lock it now, until…</strong>");
    const res = await form(`/proposals/${proposal.id}/approve`);
    expect(res.status).toBe(200);
    const shown = plain(await res.text());
    expect(shown).toMatch(/https:\/\/belay\.example\.org\/care\/join\/[A-Za-z0-9_-]{20,}/);
    expect(listCaregivers(t.db).map((c) => c.name)).toEqual(["Grandma Jo"]);
    expect(listAudit(t.db, { limit: 10, includeReads: false }).find((e) => e.action === "caregiver.added")).toMatchObject({ actor: "parent", parentId: parent.parentId });
    // The proposals page doesn't show the link again.
    expect(await page("/proposals")).not.toContain("/care/join/");
    // Another with the same name, made before a parent added one by hand, is out of date.
    const { proposal: second } = propose("caregivers", [{ ...grandma(phone, t.now() + 2 * DAY), to: { ...grandma(phone, t.now() + 2 * DAY).to, name: "Uncle Max" } }], null);
    addCaregiver(ctx(), { name: "Uncle Max", phones: [phone.deviceId], can: { status: true, pause: false, help: false, locate: false }, endsAt: t.now() + DAY }, parent);
    const outdated = approve(second.id);
    expect(outdated).toMatchObject({ ok: false, outdated: true });
    expect(listCaregivers(t.db).map((c) => c.name).sort()).toEqual(["Grandma Jo", "Uncle Max"]);
  });

  it("a stage: added and changed as the stages page does; deleting one a phone is on, or touching Off belay, is out of date", async () => {
    const { t, ctx, parent, phone, propose, approve } = await family();
    const added = propose("stages", [{ what: "stage", id: null, from: null, to: { name: "Base camp", number: 1, how: "Show us you can put the phone down at dinner.", rules: NO_RULES } }], null);
    expect(approve(added.proposal.id)).toMatchObject({ ok: true });
    const base = findStageByName(t.db, "Base camp");
    expect(base).toMatchObject({ number: 1, how: "Show us you can put the phone down at dinner." });
    if (!base) throw new Error("no stage");
    moveToStage(ctx(), phone.deviceId, base.id, parent);
    const data = { name: base.name, number: base.number, how: base.how, rules: base.rules };
    const remove = propose("stages", [{ what: "stage", id: base.id, from: data, to: null }], null);
    expect(approve(remove.proposal.id)).toMatchObject({ ok: false, outdated: true, reason: "Alex's phone is on that stage now." });
    const off = offBelayStage(t.db);
    if (!off) throw new Error("every family has Off belay");
    const offData = { name: off.name, number: off.number, how: off.how, rules: off.rules };
    const offChange = propose("stages", [{ what: "stage", id: off.id, from: offData, to: { ...offData, how: "Whenever." } }], null);
    expect(approve(offChange.proposal.id)).toMatchObject({ ok: false, outdated: true, reason: "Only a parent changes Off belay, on the parent page." });
    // Renamed as the stages page renames it: the phone on it keeps it.
    const renamed = propose("stages", [{ what: "stage", id: base.id, from: data, to: { ...data, name: "Trailhead" } }], null);
    const newWords = propose("stages", [{ what: "stage", id: base.id, from: data, to: { ...data, how: "Two weeks of homework first." } }], null);
    expect(approve(renamed.proposal.id)).toMatchObject({ ok: true });
    expect(findStageByName(t.db, "Trailhead")?.id).toBe(base.id);
    expect(Policy.parse(buildPolicy(t.db, phone.deviceId, t.now())).stage?.name).toBe("Trailhead");
    // The other, made before the rename, would undo it: out of date.
    expect(approve(newWords.proposal.id)).toMatchObject({ ok: false, outdated: true, reason: "The stage Base camp changed after this was proposed." });
    saveStage(ctx(), base.id, { name: "Trailhead", how: "Dinner without the phone.", rules: NO_RULES }, parent);
    expect(findStageByName(t.db, "Trailhead")?.how).toBe("Dinner without the phone.");
  });

  it("the family's settings apply through Settings' own function; one a parent changed since is out of date", async () => {
    const { t, propose, approve } = await family();
    const tz = propose("family", [{ what: "timezone", from: "America/New_York", to: "America/Chicago" }], null);
    expect(approve(tz.proposal.id)).toMatchObject({ ok: true });
    expect(getSettings(t.db).timezone).toBe("America/Chicago");
    const silent = propose("family", [{ what: "silent_hours", from: getSettings(t.db).silentHours, to: 12 }], null);
    updateSettings(t.db, { silentHours: 48 });
    expect(approve(silent.proposal.id)).toMatchObject({ ok: false, outdated: true, reason: "When a phone counts as silent changed after this was proposed." });
    expect(getSettings(t.db).silentHours).toBe(48);
  });
});

describe("stopping a kind of data, in parts", () => {
  it("the Approve card lists what goes, and approving deletes only what the parent saw", async () => {
    const { t, phone, ctx, parent, propose, approve, page } = await family();
    setLocation(ctx(), phone.deviceId, { mode: "on_demand" }, parent);
    const { proposal } = propose("phone", [{ what: "stop_collecting", category: "location", from: true, to: false }]);
    const html = plain(await page("/proposals"));
    expect(html).toContain("Stop collecting");
    const p = getProposal(t.db, proposal.id);
    if (!p) throw new Error("no proposal");
    const fields = approveFields(t.db, p, t.now());
    expect(fields.fingerprint).toBe(keptFor(t.db, phone.deviceId, "location", t.now()).fingerprint);
    expect(html).toContain(`name="fingerprint" value="${fields.fingerprint ?? ""}"`);
    // A fingerprint of something else changes nothing.
    expect(() => approve(proposal.id, { fingerprint: "not-what-the-parent-saw" })).toThrow("Nothing was deleted");
    expect(locationSettings(t.db, phone.deviceId)?.mode).toBe("on_demand");
    expect(approve(proposal.id, fields)).toMatchObject({ ok: true });
    expect(locationSettings(t.db, phone.deviceId)?.mode).toBe("off");
  });
});

describe("Chrome's lists, when a parent approves", () => {
  const sites = (n: number, name = "site") => Array.from({ length: n }, (_, i) => `${name}${i}.example.com`);
  const site = (s: string, from: boolean, to: boolean): WebPart => ({ what: "site", list: "blocked", site: s, from, to });

  it("are checked together, as they are then: one that would overfill a list is out of date, and nothing is cut", async () => {
    const { phone, ctx, parent, propose, approve, policy, page } = await family();
    setWeb(ctx(), phone.deviceId, { chrome: { ...SAFE_CHROME, url_blocklist: sites(199) } }, parent);
    // One off and two on: 200, as it was asked.
    const { proposal } = propose("web", [site("site0.example.com", true, false), site("new0.example.com", false, true), site("new1.example.com", false, true)]);
    // A parent blocks one more meanwhile: each part is still as it was, but together they'd make 201.
    setWeb(ctx(), phone.deviceId, { chrome: { ...SAFE_CHROME, url_blocklist: [...sites(199), "parent.example.com"] } }, parent);
    const why = "Chrome's list of blocked sites would have 201: it holds at most 200.";
    expect(plain(await page("/proposals"))).toContain(why);
    expect(approve(proposal.id)).toEqual({ ok: false, outdated: true, reason: why });
    expect(policy().web.chrome?.url_blocklist).toEqual([...sites(199), "parent.example.com"]);
    // One that fits applies whole.
    const { proposal: fits } = propose("web", [site("site0.example.com", true, false), site("new0.example.com", false, true)]);
    expect(approve(fits.id)).toMatchObject({ ok: true });
    expect(policy().web.chrome?.url_blocklist).toEqual([...sites(199).slice(1), "parent.example.com", "new0.example.com"]);
  });

  it("applying never cuts a list: past what Chrome holds, it's refused and nothing changes", async () => {
    const { phone, ctx, parent, policy } = await family();
    setWeb(ctx(), phone.deviceId, { chrome: { ...SAFE_CHROME, url_blocklist: sites(200) } }, parent);
    const apply = () => webArea.apply(ctx(), phone.deviceId, [site("new0.example.com", false, true)], parent, {});
    expect(apply).toThrow(RuleRefused);
    expect(apply).toThrow("Chrome's list of blocked sites would have 201: it holds at most 200.");
    expect(policy().web.chrome?.url_blocklist).toEqual(sites(200));
  });
});
