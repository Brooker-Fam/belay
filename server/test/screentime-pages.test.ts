/**
 * Phase 3's parent pages: a phone's Screen time and Screen-time rules tabs, stages, the family
 * agreement and locking now. Server-rendered, CSRF on every form. Made-up apps and names only.
 */
import { describe, expect, it } from "vitest";
import { Policy } from "../src/device/schemas.js";
import { buildPolicy } from "../src/family/policy.js";
import { listStages } from "../src/family/screentime/rules.js";
import { updateSettings } from "../src/settings.js";
import { device, deviceCall, enrollPhone, get, pkg, postForm, signIn, snapshot, testServer, T0 } from "./helpers.js";

const HOUR = 3_600_000;

async function family(now = T0) {
  const t = testServer();
  t.advance(now - T0);
  updateSettings(t.db, { timezone: "America/New_York" });
  const sam = await signIn(t);
  const phone = await enrollPhone(t, "Alex's phone");
  await deviceCall(t, phone.token, "inventory", snapshot([pkg("com.example.blocks", { label: "Block <b>Party</b>" }), pkg("com.example.chat", { label: "Chatter" })], T0));
  const base = `/devices/${phone.deviceId}/screen-time`;
  const form = (path: string, fields: Record<string, string | string[]>, csrf = true) => postForm(t, path, { ...(csrf ? { _csrf: sam.csrf } : {}), ...fields }, { cookie: sam.cookie });
  const page = async (path: string) => {
    const res = await get(t, path, sam.cookie);
    return { status: res.status, html: await res.text() };
  };
  const policy = () => Policy.parse(buildPolicy(t.db, phone.deviceId, t.now()));
  return { t, sam, phone, base, form, page, policy };
}

const LIMIT = { scope: "apps", app: "com.example.blocks", name: "Games", minutes: "45" };

describe("the Screen-time rules tab", () => {
  it("needs a parent signed in, and every form needs the CSRF token", async () => {
    const { t, base, form } = await family();
    const res = await get(t, `${base}/rules`);
    expect(res.status).toBe(302);
    expect(res.headers.get("location")).toContain("/login");
    for (const path of [`${base}/rules/limits`, `${base}/rules/schedules`, `${base}/rules/other`, `${base}/rules/settings`, `${base}/rules/stage`, `${base}/extra`, "/stages"]) {
      expect((await form(path, LIMIT, false)).status, path).toBe(403);
    }
  });

  it("adds, changes and removes a limit; the phone gets each within seconds", async () => {
    const { base, form, page, policy } = await family();
    const added = await form(`${base}/rules/limits`, LIMIT);
    expect(added.status).toBe(302);
    expect(added.headers.get("location")).toBe(`${base}/rules?saved=limit#limits`);
    const [limit] = policy().screen_time?.limits ?? [];
    expect(limit).toMatchObject({ name: "Games", packages: ["com.example.blocks"], minutes: 45, by_day: null });
    // Weekends get more.
    await form(`${base}/rules/limits`, { ...LIMIT, id: limit?.id ?? "", minutes: "60", day_sat: "120", day_sun: "120" });
    expect(policy().screen_time?.limits[0]).toMatchObject({ minutes: 60, by_day: { sat: 120, sun: 120 } });
    const { html } = await page(`${base}/rules`);
    expect(html).toContain("1 h a day; 2 h on Saturday and Sunday");
    expect(html).toContain("Block &lt;b&gt;Party&lt;/b&gt;");
    expect(html).toContain("With these rules, a day (Monday) has apps open all day. Within that: 1 h of Games.");
    // A daily total, and an app the phone never pauses refused.
    await form(`${base}/rules/limits`, { scope: "total", minutes: "180" });
    expect(policy().screen_time?.limits[1]).toMatchObject({ name: "Screen time", packages: ["*"], minutes: 180 });
    const dialer = await form(`${base}/rules/limits`, { scope: "apps", app_more: "com.google.android.dialer", minutes: "30" });
    expect(dialer.status).toBe(400);
    expect(await dialer.text()).toContain("can&#39;t have a time limit");
    expect((await form(`${base}/rules/limits`, { ...LIMIT, minutes: "1441" })).status).toBe(400);
    expect((await form(`${base}/rules/limits`, { ...LIMIT, app: "not a package" })).status).toBe(400);
    await form(`${base}/rules/limits/${limit?.id ?? ""}/remove`, {});
    expect(policy().screen_time?.limits.map((l) => l.name)).toEqual(["Screen time"]);
  });

  it("schedules with a weekday picker, the other rules, and measuring and days", async () => {
    const { base, form, page, policy } = await family();
    const res = await form(`${base}/rules/schedules`, { kind: "bedtime", name: "", days: ["sun", "mon", "tue", "wed", "thu"], start: "21:00", end: "07:00", lock: "1", allow: "com.example.chat", skip: "2026-11-26" });
    expect(res.status).toBe(302);
    expect(policy().screen_time?.schedules).toMatchObject([
      { kind: "bedtime", name: "Bedtime", days: ["mon", "tue", "wed", "thu", "sun"], start: "21:00", end: "07:00", lock: true, allow: ["com.example.chat"], skip: ["2026-11-26"] },
    ]);
    expect((await form(`${base}/rules/schedules`, { kind: "custom", days: [], start: "21:00", end: "07:00" })).status).toBe(400);
    expect((await form(`${base}/rules/schedules`, { kind: "custom", days: ["mon"], start: "9pm", end: "07:00" })).status).toBe(400);
    await form(`${base}/rules/other`, { exempt: "com.example.chat", self_serve: "1", self_minutes: "10", self_times: "2", if_unmeasured: "keep_open", warn_before: "3" });
    expect(policy().screen_time).toMatchObject({ exempt: ["com.example.chat"], self_serve: { minutes: 10, times: 2 }, if_unmeasured: "keep_open", warn_before: 3 });
    await form(`${base}/rules/settings`, { measure: "1", zone: "phone", day_starts: "04:00" });
    expect(policy().screen_time).toMatchObject({ measure: true, zone: "phone", day_starts: "04:00" });
    expect((await form(`${base}/rules/settings`, { zone: "Mars/Olympus", day_starts: "04:00" })).status).toBe(400);
    const { html } = await page(`${base}/rules`);
    expect(html).toContain("9:00 pm to 7:00 am the next day, Sunday to Thursday; locks the screen; Chatter stays open; not on 2026-11-26");
    expect(html).toContain('<input type="checkbox" name="days" value="sat"/>');
  });

  it("extra time today, for a limit or every one", async () => {
    const { base, form, policy } = await family();
    await form(`${base}/rules/limits`, LIMIT);
    const id = policy().screen_time?.limits[0]?.id ?? "";
    expect((await form(`${base}/extra`, { limit: id, minutes: "15" })).status).toBe(302);
    expect(policy().screen_time?.extra).toMatchObject([{ limit_id: id, minutes: 15, day: "2026-11-16", request_id: null }]);
    expect((await form(`${base}/extra`, { limit: "l-nope", minutes: "15" })).status).toBe(400);
    expect((await form(`${base}/extra`, { limit: "*", minutes: "999" })).status).toBe(400);
  });
});

describe("previewing a specific app", () => {
  const study = { kind: "school", name: "Study", days: ["mon"], start: "08:00", end: "15:00", allow: "com.example.chat", skip: "2026-11-23" };
  const when = { app: "com.example.blocks", date: "2026-11-16", time: "10:00" };

  async function preview({ base, form }: Awaited<ReturnType<typeof family>>, changes: Partial<typeof when> = {}) {
    const res = await form(`${base}/rules/preview`, { ...when, ...changes });
    expect(res.status).toBe(200);
    const html = await res.text();
    return html.split('id="preview-result"')[1]?.split("</section>")[0] ?? "";
  }

  it("distinguishes a school day, the allowed app and a skipped Monday without updating the policy", async () => {
    const f = await family();
    await f.form(`${f.base}/rules/schedules`, study);
    const before = f.policy();
    const school = await preview(f);
    expect(school).toContain("Block &lt;b&gt;Party&lt;/b&gt;");
    expect(school).toContain("Study pauses this app");
    expect(school).toContain("America/New_York");
    expect(school).toContain("Minutes already used");
    expect(school).toContain("Rules version");
    const allowed = await preview(f, { app: "com.example.chat" });
    expect(allowed).toContain("Study allows this app");
    expect(allowed).toContain("No schedule pauses this app");
    const holiday = await preview(f, { date: "2026-11-23" });
    expect(holiday).toContain("Study skips 2026-11-23");
    expect(holiday).toContain("No schedule pauses this app");
    expect(f.policy()).toEqual(before);
  });

  it("checks every overlapping schedule, including the previous night's start date and exclusive end", async () => {
    const f = await family();
    await f.form(`${f.base}/rules/schedules`, study);
    await f.form(`${f.base}/rules/schedules`, { kind: "custom", name: "Rest", days: ["sun"], start: "22:00", end: "11:00", skip: "2026-11-22" });
    const chat = { app: "com.example.chat" };
    const overlap = await preview(f, chat);
    expect(overlap).toContain("Rest pauses this app");
    expect(overlap).toContain("Study allows this app");
    expect(overlap).not.toContain("No schedule pauses this app");
    expect(await preview(f, { ...chat, time: "11:00" })).toContain("No schedule pauses this app");
    expect(await preview(f, { ...chat, date: "2026-11-23" })).toContain("Rest skips 2026-11-22");
  });

  it("uses the phone's chosen time zone and budget reset even when the calendar day differs", async () => {
    const f = await family();
    await f.form(`${f.base}/rules/settings`, { zone: "Europe/Paris", day_starts: "04:00" });
    await f.form(`${f.base}/rules/limits`, { ...LIMIT, day_sun: "20" });
    const night = await preview(f, { time: "03:59" });
    expect(night).toContain("Europe/Paris");
    expect(night).toContain("Games · 20 min");
    expect(night).toContain("2026-11-15");
    expect(await preview(f, { time: "04:00" })).toContain("Games · 45 min");
  });

  it("distinguishes a global screen time exemption from a separate app block", async () => {
    const f = await family();
    await f.form(`${f.base}/rules/schedules`, study);
    await f.form(`${f.base}/rules/other`, { exempt: when.app, if_unmeasured: "pause_limited", warn_before: "5" });
    expect(await preview(f)).toContain("Exempt from screen time");
    const { html } = await f.page(`/devices/${f.phone.deviceId}/apps/${when.app}`);
    const revision = /name="decision_revision" value="([^"]+)"/.exec(html)?.[1] ?? "";
    const response = await f.form(`/devices/${f.phone.deviceId}/decide`, { block: when.app, decision_revision: revision });
    expect(response.status).toBe(302);
    expect(await preview(f)).toContain("Blocked in Apps");
  });

  it("keeps the selected app and local time in a form parents can submit again", async () => {
    const { base, page, form } = await family();
    const { html } = await page(`${base}/rules`);
    expect(html).toContain(`action="${base}/rules/preview#preview"`);
    expect(html).toContain('name="date" value="2026-11-16"');
    expect(html).toContain('name="time" value="10:00"');
    const result = await (await form(`${base}/rules/preview`, { ...when, time: "17:17", date: "2026-11-17" })).text();
    expect(result).toContain('value="com.example.blocks" selected');
    expect(result).toContain('name="date" value="2026-11-17"');
    expect(result).toContain('name="time" value="17:17"');
    expect(result).not.toContain("Block <b>Party</b>");
  });

  it("respects the phone’s protected apps, a timed pause and parent-granted minutes", async () => {
    const f = await family();
    const dialer = "com.google.android.dialer";
    const clock = "com.example.clock";
    await deviceCall(f.t, f.phone.token, "inventory", snapshot([pkg(when.app), pkg(dialer, { system: true }), pkg(clock, { system: true })], T0 + 1));
    await f.form(`${f.base}/rules/limits`, { scope: "total", minutes: "30" });
    await f.form(`${f.base}/extra`, { limit: "*", minutes: "15" });
    await f.form(`/devices/${f.phone.deviceId}/pause`, { minutes: "30" });
    const held = await preview(f);
    expect(held).toContain("Screen time · 45 min including 15 min extra");
    expect(held).toContain("parent’s pause applies");
    expect(await preview(f, { time: "10:30" })).not.toContain("parent’s pause applies");
    await deviceCall(f.t, f.phone.token, "checkin", {
      status: device({ enforcement: { policy_version: f.policy().version, never_blocked: [dialer] } }),
    });
    const protectedApp = await preview(f, { app: dialer });
    expect(protectedApp).toContain("phone reported this app as protected");
    expect(protectedApp).not.toContain("parent’s pause applies");
    expect(protectedApp).not.toContain("45 min");
    expect(await preview(f, { app: clock })).toContain("Only the phone knows which app handles alarms");
  });

  it("uses the current instant for the default minute, including a pause's exact start and end", async () => {
    const f = await family();
    f.t.advance(32_100);
    await f.form(`/devices/${f.phone.deviceId}/pause`, { minutes: "30" });
    const { html } = await f.page(`${f.base}/rules`);
    expect(html).toContain('name="time" value="10:00"');
    expect(await preview(f, { time: "09:59" })).not.toContain("parent’s pause applies");
    const start = await preview(f);
    expect(start).toContain("parent’s pause applies");
    expect(start).toContain('datetime="2026-11-16T10:00:32-05:00"');
    expect(start).toContain('datetime="2026-11-16T10:30:32-05:00"');
    f.t.advance(30 * 60_000 - 1);
    expect(await preview(f, { time: "10:30" })).toContain("parent’s pause applies");
    f.t.advance(1);
    expect(await preview(f, { time: "10:30" })).not.toContain("parent’s pause applies");
  });

  it("keeps the current offset during the second occurrence of a repeated hour", async () => {
    const f = await family(Date.UTC(2026, 10, 1, 6, 30, 32));
    await f.form(`/devices/${f.phone.deviceId}/pause`, { minutes: "30" });
    const current = await preview(f, { date: "2026-11-01", time: "01:30" });
    expect(current).toContain("UTC-05:00");
    expect(current).toContain("parent’s pause applies");
  });

  it("shows a conditional prediction for a possible texting app and exempts the one the phone reports", async () => {
    const f = await family();
    const app = "com.google.android.apps.messaging";
    const texts = "com.example.texts";
    await deviceCall(f.t, f.phone.token, "inventory", snapshot([pkg(app, { system: true }), pkg(texts)], T0 + 1));
    await f.form(`${f.base}/rules/schedules`, study);
    expect(await preview(f, { app })).toContain("If the phone protects this app");
    await deviceCall(f.t, f.phone.token, "checkin", {
      status: device({ enforcement: { policy_version: f.policy().version, never_blocked: [texts] } }),
    });
    const possible = await preview(f, { app });
    expect(possible).toContain("Study pauses this app");
    expect(possible).toContain("If the phone protects this app");
    expect(possible).not.toContain("never blocks its texting app");
    const confirmed = await preview(f, { app: texts });
    expect(confirmed).toContain("phone reported this app as protected");
    expect(confirmed).not.toContain("Study pauses this app");
  });

  it("explains the last missing measurement and whether a limit pauses the app when the phone cannot count", async () => {
    const f = await family();
    await f.form(`${f.base}/rules/limits`, LIMIT);
    const policy = f.policy();
    const id = policy.screen_time?.limits[0]?.id ?? "";
    await deviceCall(f.t, f.phone.token, "checkin", {
      status: device({ enforcement: { policy_version: policy.version, screen_time: { day: when.date, measured: false, limits: [{ id, state: "open" }] } } }, { usage_access: false }),
    });
    const held = await preview(f);
    expect(held).toContain("The phone last reported it couldn’t count screen time");
    expect(held).toContain("this app pauses even with minutes left");
    expect(await preview(f, { app: "com.example.chat" })).not.toContain("this app pauses even with minutes left");
    await f.form(`${f.base}/rules/other`, { if_unmeasured: "keep_open", warn_before: "5" });
    expect(await preview(f)).not.toContain("this app pauses even with minutes left");
  });

  it("moves a spring-forward boundary past a clock gap and picks the earlier repeated fall hour", async () => {
    const f = await family();
    await f.form(`${f.base}/rules/schedules`, { kind: "custom", name: "Nap", days: ["sun"], start: "01:00", end: "02:30" });
    const date = "2027-03-14";
    expect(await preview(f, { date, time: "03:29" })).toContain("Nap pauses this app");
    expect(await preview(f, { date, time: "03:30" })).toContain("No schedule pauses this app");
    expect(await preview(f, { date: "2026-11-01", time: "01:30" })).toContain("UTC-04:00");
  });

  it("rejects missing CSRF, unknown apps, invalid dates and nonexistent local times", async () => {
    const { form, base } = await family();
    const path = `${base}/rules/preview`;
    expect((await form(path, when, false)).status).toBe(403);
    for (const change of [{ app: "com.example.missing" }, { date: "2026-02-30" }, { time: "26:00" }, { date: "2027-03-14", time: "02:30" }]) {
      expect((await form(path, { ...when, ...change })).status).toBe(400);
    }
  });
});

describe("the Screen time tab", () => {
  it("today and the last 7 days as bars, each app, and gaps shown as gaps", async () => {
    const { t, phone, base, form, page } = await family();
    await form(`${base}/rules/settings`, { measure: "1", zone: "phone", day_starts: "00:00" });
    const usage = (day: string, minutes: number, over: Record<string, unknown> = {}) => ({
      day,
      zone: "America/New_York",
      as_of: T0,
      complete: day !== "2026-11-16",
      screen_minutes: minutes,
      unlocks: 9,
      by_hour: Array.from({ length: 24 }, (_, h) => (h === 9 ? Math.min(minutes, 60) : 0)),
      apps: [
        { package: "com.example.blocks", minutes: 40, opens: 3 },
        { package: "com.example.chat", minutes: 10, opens: 1 },
      ],
      gaps: [],
      ...over,
    });
    await deviceCall(t, phone.token, "usage", {
      days: [usage("2026-11-16", 50, { gaps: [{ from: T0 - 3 * HOUR, to: T0 - 2 * HOUR, reason: "no_usage_access" }] }), usage("2026-11-14", 100)],
    });
    const { status, html } = await page(base);
    expect(status).toBe(200);
    // The busiest day fills the bar; a day the phone sent nothing for is unknown, not zero.
    expect(html).toContain('<i class="w100"></i>');
    expect(html).toContain('<i class="w50"></i>');
    expect(html).toContain("Not sent: unknown, not zero");
    expect(html).toContain("50 min so far");
    // The hours: one column, the hour Belay couldn't count hatched, and a table besides.
    expect(html).toContain('<path class="col"');
    expect(html).toContain('<rect class="gap-band"');
    expect(html).toContain("<title>7 am: 0 min. Belay couldn&#39;t count part of this hour</title>");
    expect(html).toContain("<summary>As a table</summary>");
    expect(html).toContain("Belay couldn&#39;t count 1 h");
    expect(html).toContain("usage access for Belay was off");
    // Apps, most used first, their names escaped.
    expect(html.indexOf("Block &lt;b&gt;Party&lt;/b&gt;")).toBeLessThan(html.indexOf("Chatter"));
    expect(html).toContain("40 min · 3 opens");
    // Another day's apps.
    const other = await page(`${base}?day=2026-11-14`);
    expect(other.html).toContain("1 h 40 min, 9 unlocks");
    expect((await page(`${base}?day=2026-11-15`)).html).toContain("The phone sent nothing for this day");
  });

  it("says when measuring is off, and shows the phone's report for today", async () => {
    const { t, phone, base, page } = await family();
    expect((await page(base)).html).toContain("Measuring is off");
    await deviceCall(t, phone.token, "checkin", {
      status: device({ enforcement: { policy_version: 1, screen_time: { day: "2026-11-16", measured: false, limits: [{ id: "l-games", state: "used_up" }] } } }),
    });
    expect((await page(base)).html).toContain("Usage access for Belay is turned off on the phone");
  });

  it("locks the phone now, and shows a failed lock in the phone's words", async () => {
    const { t, phone, sam, base, form, page, policy } = await family();
    expect((await form(`/devices/${phone.deviceId}/lock`, { minutes: "30" }, false)).status).toBe(403);
    expect((await form(`/devices/${phone.deviceId}/lock`, { minutes: "7" })).status).toBe(400);
    expect((await form(`/devices/${phone.deviceId}/lock`, { minutes: "30", note: "Dinner" })).status).toBe(302);
    const p = policy();
    expect(p.pause).toEqual({ until: t.now() + 30 * 60_000, note: "Dinner" });
    expect(p.commands).toMatchObject([{ kind: "lock_now", expires_at: t.now() + 10 * 60_000 }]);
    await deviceCall(t, phone.token, "checkin", {
      status: device({ enforcement: { policy_version: p.version, commands: [{ id: p.commands[0]?.id ?? "", result: "failed", at: t.now(), problem: "Android lets Belay lock the screen only after the phone restarts once with this version of Belay." }] } }),
    });
    const { html } = await page(base);
    expect(html).toContain("the phone couldn&#39;t lock its screen");
    expect(html).toContain("<blockquote>Android lets Belay lock the screen only after the phone restarts once with this version of Belay.</blockquote>");
    expect(sam.parent.name).toBe("Sam");
  });

  it("words every lock the same, with no time beside it, and nothing a phone sends says a call was on", async () => {
    const { t, phone, base, form, page, policy } = await family();
    const send = async (result: "done" | "expired", extra: Record<string, unknown> = {}) => {
      expect((await form(`/devices/${phone.deviceId}/lock`, { minutes: "30" })).status).toBe(302);
      const p = policy();
      if (result === "expired") t.advance(11 * 60_000);
      const commands = [{ id: p.commands[0]?.id ?? "", result, at: t.now(), ...extra }];
      return deviceCall(t, phone.token, "checkin", { status: device({ enforcement: { policy_version: p.version, commands } }) });
    };
    // Done when the phone has it, during a call too: the words say both, and no time follows them.
    expect((await send("done")).status).toBe(200);
    expect((await page(base)).html).toContain("the phone has it: its screen locks at once, or about 2 minutes after a call ends.</p>");
    // The device API has no word for a lock that waited for a call: a phone that sends one is refused whole.
    expect((await send("expired", { waited_for_call: true })).status).toBe(400);
    // Expired only when it reached the phone too late.
    expect((await send("expired")).status).toBe(200);
    const expired = (await page(base)).html;
    expect(expired).toContain("the phone got it too late, so it didn&#39;t lock.</p>");
    expect(expired).not.toContain("a call was on");
    // The activity log says the same, and keeps nothing about a call.
    const log = (await page("/activity")).html;
    expect(log).toContain("got a request to lock its screen: it locks at once, or about 2 minutes after a call ends");
    expect(log).toContain("got a request to lock its screen too late");
    expect(log).not.toContain("a call was on");
  });
});

describe("stages", () => {
  it("are made, edited and put on a phone, which then shows what the next one changes", async () => {
    const { t, phone, base, form, page, policy } = await family();
    await form(`${base}/rules/limits`, LIMIT);
    // A stage from the phone's rules now, and another after it.
    expect((await form("/stages", { name: "Starter", from: `phone:${phone.deviceId}` })).status).toBe(302);
    await form("/stages", { name: "Explorer", how: "A month of kept limits", from: "" });
    const [starter, explorer] = listStages(t.db);
    expect([starter?.name, explorer?.name]).toEqual(["Starter", "Explorer"]);
    expect(starter?.rules.limits).toMatchObject([{ name: "Games", minutes: 45 }]);
    // Explorer gets Games at 90 minutes.
    await form(`/stages/${explorer?.id ?? ""}/limits`, { scope: "apps", app_more: "com.example.blocks", name: "Games", minutes: "90" });
    expect((await page(`/stages/${explorer?.id ?? ""}`)).html).toContain("Games: 1 h 30 min a day instead of 45 min, every day");
    // The phone moves onto Starter.
    expect((await form(`${base}/rules/stage`, { stage: starter?.id ?? "" })).status).toBe(302);
    expect(policy().stage).toMatchObject({ name: "Starter", next: { name: "Explorer", how: "A month of kept limits" } });
    const rules = await page(`${base}/rules`);
    expect(rules.html).toContain("What the next stage, <strong>Explorer</strong>, changes, as the kid sees it:");
    expect(rules.html).toContain("Games: 1 h 30 min a day instead of 45 min, every day");
    // A stage with a phone on it can't be deleted.
    const refused = await form(`/stages/${starter?.id ?? ""}/delete`, {});
    expect(refused.status).toBe(400);
    expect(await refused.text()).toContain("Alex&#39;s phone is on this stage");
    expect((await page("/stages")).html).toContain("On it: Alex&#39;s phone");
    await form(`/stages/${starter?.id ?? ""}`, { name: "Starter", number: "2", how: "" });
    // Every family's list ends with Off belay (Phase 11).
    expect(listStages(t.db).map((s) => s.name)).toEqual(["Explorer", "Starter", "Off belay"]);
  });
});

describe("an AI app's screen-time proposal on the Proposals page", () => {
  it("lists every change with whether it tightens or loosens, and approving applies it", async () => {
    const { t, sam, phone, base, form, page, policy } = await family();
    await form(`${base}/rules/limits`, LIMIT);
    const current = policy().screen_time?.limits[0];
    if (!current) throw new Error("no limit");
    const { createProposal } = await import("../src/family/proposals.js");
    const made = createProposal(
      t.db,
      t.now(),
      phone.deviceId,
      { kind: "screen_time", patch: { limits: [{ id: current.id, before: current, after: { ...current, minutes: 90 } }], schedules: [], exempt: { before: [], after: ["com.example.chat"] } } },
      "They finished the project.",
      { parentId: sam.parent.id, clientName: "Claude" },
    );
    const { html } = await page("/proposals");
    expect(html).toContain("Change screen time: Games: 1 h 30 min a day instead of 45 min, every day (and 1 more change)");
    expect(html).toContain('Chatter never counts toward a limit <span class="chip blocked">loosens</span>');
    const res = await form(`/proposals/${made.proposal.id}/approve`, {});
    expect(res.headers.get("location")).toBe("/proposals?saved=proposal_approved");
    expect(policy().screen_time).toMatchObject({ limits: [{ minutes: 90 }], exempt: ["com.example.chat"] });
  });
});

describe("the family agreement", () => {
  it("is written in sections, and a new version asks the kid again", async () => {
    const { phone, form, page, policy } = await family();
    const path = `/devices/${phone.deviceId}/agreement`;
    expect((await form(path, { title: ["Phones at dinner"], text: ["In the basket."] }, false)).status).toBe(403);
    expect((await form(path, { title: ["Phones at dinner", ""], text: ["In the basket.", ""] })).status).toBe(302);
    expect(policy().agreement).toMatchObject({ version: 1, sections: [{ title: "Phones at dinner", text: "In the basket." }], kid_agreed_at: null });
    const { html } = await page(path);
    expect(html).toContain("Version 1");
    expect(html).toContain("The kid hasn&#39;t answered yet.");
    await form(path, { title: ["Phones at dinner", "Bedtime"], text: ["In the basket.", "Phones charge in the kitchen."] });
    expect(policy().agreement).toMatchObject({ version: 2, sections: [{ title: "Phones at dinner" }, { title: "Bedtime" }] });
    expect((await page(path)).html).toContain("Earlier versions");
    // The activity log names the agreement's own version, not the rules' version beside it.
    const activity = (await page("/activity")).html;
    expect(activity).toContain("wrote version 2 of the family agreement");
    expect(activity).toContain("wrote version 1 of the family agreement");
    expect((await form(path, { title: [""], text: [""] })).status).toBe(400);
  });
});
