/**
 * What AI apps may read: a category added in an upgrade starts off for a family that turned any
 * off, and the settings page marks it new until the family saves (the security review's "new AI
 * scope defaults on after upgrade").
 */
import { describe, expect, it } from "vitest";
import { audit, listAudit } from "../src/audit.js";
import { cleanUp } from "../src/maintenance.js";
import { ACTIVITY_DAYS, getSettings, updateSettings } from "../src/settings.js";
import { saveAi } from "./ai-settings.js";
import { get, postForm, signIn, testServer, type TestServer } from "./helpers.js";
import { closest, elements, parseHtml } from "./html.js";

const DAY = 86_400_000;

/** What an older server stored when a parent saved the Settings page. */
const stored = (t: TestServer, scopes: Record<string, boolean>) =>
  t.db.prepare("INSERT INTO family_settings (family_id, key, value) VALUES (@family, 'ai_scopes', ?)").run(JSON.stringify(scopes));

describe("AI scopes after an upgrade", () => {
  it("a family that turned every earlier one off gets the new one off too", () => {
    const t = testServer();
    stored(t, { apps: false, device_status: false });
    expect(getSettings(t.db)).toMatchObject({
      aiScopes: { apps: false, device_status: false, requests: false, screen_time: false, agreement: false },
      newAiScopes: ["requests", "screen_time", "agreement", "location", "calls", "text_alerts", "network", "mobile_data"],
    });
  });

  it("so does a family that turned only one off", () => {
    const t = testServer();
    stored(t, { apps: true, device_status: false });
    expect(getSettings(t.db).aiScopes).toEqual({
      apps: true,
      device_status: false,
      requests: false,
      screen_time: false,
      agreement: false,
      location: false,
      calls: false,
      text_alerts: false,
      network: false,
      mobile_data: false,
    });
  });

  it("a family that left them all on gets the new one on, marked new", () => {
    const t = testServer();
    stored(t, { apps: true, device_status: true });
    expect(getSettings(t.db)).toMatchObject({
      aiScopes: { apps: true, device_status: true, requests: true, screen_time: true, agreement: true },
      newAiScopes: ["requests", "screen_time", "agreement", "location", "calls", "text_alerts", "network", "mobile_data"],
    });
  });

  it("Phase 3's screen time and agreement start off for a Phase 2 family that turned requests off", () => {
    const t = testServer();
    stored(t, { apps: true, device_status: true, requests: false });
    expect(getSettings(t.db)).toMatchObject({
      aiScopes: { apps: true, device_status: true, requests: false, screen_time: false, agreement: false },
      newAiScopes: ["screen_time", "agreement", "location", "calls", "text_alerts", "network", "mobile_data"],
    });
  });

  it("location starts off for every family: one that left everything on, and one that never saved", async () => {
    const t = testServer();
    expect(getSettings(t.db).aiScopes.location).toBe(false);
    stored(t, { apps: true, device_status: true, requests: true, screen_time: true, agreement: true });
    expect(getSettings(t.db)).toMatchObject({
      aiScopes: { apps: true, location: false, calls: false, text_alerts: false, network: false },
      newAiScopes: ["location", "calls", "text_alerts", "network", "mobile_data"],
    });
    const sam = await signIn(t);
    // Phase 13's mobile data is new too, and on (the family left everything on): the page says which is which.
    const mixed = await (await get(t, "/settings", sam.cookie)).text();
    expect(mixed).toContain("The ones ticked are on, like the others you left on: save to keep them, or untick them. The others start off: tick them to let AI apps read them.");
    t.db.prepare("DELETE FROM family_settings WHERE family_id = @family AND key = 'ai_scopes'").run();
    stored(t, { apps: true, device_status: true, requests: true, screen_time: true, agreement: true, mobile_data: true });
    const html = await (await get(t, "/settings", sam.cookie)).text();
    expect(html).toContain("It starts off for every family: tick it to let AI apps read it.");
    expect(html).toContain('value="location"/> Location: where the phone is');
    expect(updateSettings(t.db, { aiScopes: { location: true } }).aiScopes.location).toBe(true);
  });

  it("Phase 13's mobile data starts on, like screen time, unless the family turned something off", () => {
    const t = testServer();
    // Never saved: on, with nothing marked new.
    expect(getSettings(t.db)).toMatchObject({ aiScopes: { mobile_data: true, screen_time: true, network: false }, newAiScopes: [] });
    // Saved before Phase 13 with everything on: on, marked new.
    stored(t, { apps: true, device_status: true, requests: true, screen_time: true, agreement: true });
    expect(getSettings(t.db)).toMatchObject({ aiScopes: { mobile_data: true, location: false } });
    expect(getSettings(t.db).newAiScopes).toContain("mobile_data");
    // A family that turned one off (location's own default counts too): off, marked new, until they tick it.
    t.db.prepare("DELETE FROM family_settings WHERE family_id = @family AND key = 'ai_scopes'").run();
    stored(t, { apps: true, device_status: true, requests: true, screen_time: true, agreement: true, location: false, calls: false, network: false });
    // Phase 5's texts came later still: Text alerts is new too, and off for every family.
    expect(getSettings(t.db)).toMatchObject({ aiScopes: { mobile_data: false, text_alerts: false }, newAiScopes: ["text_alerts", "mobile_data"] });
    expect(updateSettings(t.db, { aiScopes: { mobile_data: true } })).toMatchObject({ aiScopes: { mobile_data: true }, newAiScopes: [] });
  });

  it("keeps 90 days of mobile data use unless the family chooses 1 to 400", () => {
    const t = testServer();
    expect(getSettings(t.db).mobileDataDays).toBe(90);
    expect(updateSettings(t.db, { mobileDataDays: 31 }).mobileDataDays).toBe(31);
    expect(() => updateSettings(t.db, { mobileDataDays: 0 })).toThrow();
    expect(() => updateSettings(t.db, { mobileDataDays: 401 })).toThrow();
    t.db.prepare("UPDATE family_settings SET value = '\"lots\"' WHERE family_id = @family AND key = 'mobile_data_days'").run();
    expect(getSettings(t.db).mobileDataDays).toBe(90);
  });

  it("a family that never saved them gets the defaults, with nothing marked new", () => {
    const t = testServer();
    expect(getSettings(t.db)).toMatchObject({ aiScopes: { apps: true, device_status: true, requests: true, screen_time: true, agreement: true }, newAiScopes: [] });
    updateSettings(t.db, { aiScopes: { requests: false } });
    expect(getSettings(t.db)).toMatchObject({ aiScopes: { apps: true, device_status: true, requests: false, screen_time: true, agreement: true }, newAiScopes: [] });
  });

  it("keeps 13 months of screen time unless the family chooses 1 to 36", () => {
    const t = testServer();
    expect(getSettings(t.db).usageMonths).toBe(13);
    expect(updateSettings(t.db, { usageMonths: 6 }).usageMonths).toBe(6);
    expect(() => updateSettings(t.db, { usageMonths: 0 })).toThrow();
    expect(() => updateSettings(t.db, { usageMonths: 37 })).toThrow();
    t.db.prepare("UPDATE family_settings SET value = '\"lots\"' WHERE family_id = @family AND key = 'usage_months'").run();
    expect(getSettings(t.db).usageMonths).toBe(13);
  });

  it("saving a stale silence threshold cannot re-enable AI location access", async () => {
    const t = testServer();
    const a = await signIn(t);
    const b = await signIn(t, "riley", "Riley");
    updateSettings(t.db, { aiScopes: { location: true } });
    const page = await (await get(t, "/settings", b.cookie)).text();
    const silent = elements(parseHtml(page)).find((e) => e.attrs.get("name") === "silent_hours")!;
    const form = closest(silent, "form")!;
    const checked = elements(form).filter((e) => e.attrs.get("name") === "ai_scope" && e.attrs.has("checked"));
    const scopes = checked.map((e) => e.attrs.get("value")!);
    const changed = await saveAi(t, a, ["apps"]);
    expect(changed.status).toBe(302);
    expect(getSettings(t.db).aiScopes.location).toBe(false);
    const saved = await postForm(t, form.attrs.get("action")!, { _csrf: b.csrf, timezone: "UTC", silent_hours: "4", ai_scope: scopes }, { cookie: b.cookie });
    expect(saved.status).toBe(302);
    expect(getSettings(t.db)).toMatchObject({ silentHours: 4, aiScopes: { location: false } });
    expect(scopes).toEqual([]);
  });

  it("refuses an old AI permission form after another parent revokes access", async () => {
    const t = testServer();
    const a = await signIn(t);
    const b = await signIn(t, "riley", "Riley");
    updateSettings(t.db, { aiScopes: { location: true } });
    const stale = await (await get(t, "/settings", b.cookie)).text();
    expect((await saveAi(t, a, [])).status).toBe(302);
    const conflict = await saveAi(t, b, ["location", "apps"], stale);
    expect(conflict.status).toBe(409);
    expect(getSettings(t.db).aiScopes).toMatchObject({ location: false, apps: false });
    expect((await saveAi(t, b, ["apps"])).status).toBe(302);
    expect(getSettings(t.db).aiScopes).toMatchObject({ location: false, apps: true });
  });

  it("the Settings page marks the new one until the family saves", async () => {
    const t = testServer();
    const sam = await signIn(t);
    stored(t, { apps: false, device_status: true });
    let html = await (await get(t, "/settings", sam.cookie)).text();
    expect(html).toContain("Because you turned something off before, it starts off: tick it to let AI apps read it.");
    expect(html).toContain('<input type="checkbox" name="ai_scope" value="requests"/> Requests: what the kid asks for, and why, in their words, including &quot;I need help&quot; and &quot;Talk to my parent&quot;<span class="chip new">new</span>');
    const res = await saveAi(t, sam, ["device_status", "requests"]);
    expect(res.status).toBe(302);
    expect(getSettings(t.db)).toMatchObject({ aiScopes: { apps: false, device_status: true, requests: true }, newAiScopes: [] });
    html = await (await get(t, "/settings", sam.cookie)).text();
    expect(html).not.toContain('<span class="chip new">new</span>');
  });
});

describe("the activity log", () => {
  it(`is kept ${ACTIVITY_DAYS.default} days unless the family chooses ${ACTIVITY_DAYS.min} to ${ACTIVITY_DAYS.max}`, () => {
    const t = testServer();
    expect(getSettings(t.db).activityDays).toBe(400);
    expect(updateSettings(t.db, { activityDays: 90 }).activityDays).toBe(90);
    // Never less than a month: what a parent did can't vanish before the other parent could see it.
    expect(() => updateSettings(t.db, { activityDays: 29 })).toThrow();
    expect(() => updateSettings(t.db, { activityDays: 3651 })).toThrow();
    expect(() => updateSettings(t.db, { activityDays: 45.5 })).toThrow();
    t.db.prepare("UPDATE family_settings SET value = '7' WHERE family_id = @family AND key = 'activity_days'").run();
    expect(getSettings(t.db).activityDays).toBe(400);
  });

  it("the hourly clean-up deletes the entries older than the family keeps it, and keeps the rest", () => {
    const t = testServer();
    const server = { kind: "server" } as const;
    audit(t.db, t.now() - 401 * DAY, server, "backup.verified", { detail: { ok: true, file: "old" } });
    audit(t.db, t.now() - 399 * DAY, server, "backup.verified", { detail: { ok: true, file: "kept" } });
    audit(t.db, t.now() - 5 * DAY, server, "backup.verified", { detail: { ok: true, file: "recent" } });
    const files = () => listAudit(t.db, { limit: 10, includeReads: true }).map((e) => e.detail?.file);
    cleanUp(t.deps.server, t.now());
    expect(files()).toEqual(["recent", "kept"]);
    updateSettings(t.db, { activityDays: 30 });
    cleanUp(t.deps.server, t.now());
    expect(files()).toEqual(["recent"]);
  });

  it("the Settings page shows and saves how long it's kept, and refuses less than a month", async () => {
    const t = testServer();
    const sam = await signIn(t);
    const html = await (await get(t, "/settings", sam.cookie)).text();
    expect(html).toContain('<label for="activity-days">Activity log, in days</label>');
    expect(html).toContain('<p class="hint small muted" id="activity-days-hint">Older entries are deleted. 30 days at least.</p>');
    expect(html).toContain('name="activity_days" min="30" max="3650" required="" value="400"');
    const save = (days: string) => postForm(t, "/settings", { _csrf: sam.csrf, timezone: "UTC", silent_hours: "12", activity_days: days }, { cookie: sam.cookie });
    expect((await save("731")).status).toBe(302);
    expect(getSettings(t.db).activityDays).toBe(731);
    const refused = await save("7");
    expect(refused.status).toBe(400);
    expect(await refused.text()).toContain("Keep the activity log 30 to 3650 days.");
    expect(getSettings(t.db).activityDays).toBe(731);
    // The change itself is in the log, with what it was before.
    expect(listAudit(t.db, { limit: 5, includeReads: false }).find((e) => e.action === "settings.changed")?.detail).toMatchObject({ before: { activityDays: 400 }, after: { activityDays: 731 } });
  });
});
