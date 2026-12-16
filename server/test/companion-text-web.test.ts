import { expect, it } from "vitest";
import { createCompanionCode, listCompanions } from "../src/companion/store.js";
import { newId } from "../src/crypto.js";
import { deviceCall, get, post, postForm, testServer } from "./helpers.js";
import { family } from "./start-helpers.js";

it("describes the companion’s separate privacy limits on the hosted service", async () => {
  const server = testServer({ config: { publicUrl: "https://belaykids.com" } });
  const privacy = await (await get(server, "/privacy")).text();
  expect(privacy).toContain("50 text alerts");
  expect(privacy).toContain("seven days");
  expect(privacy).not.toContain("doesn’t read apps, texts");
});

async function paired() {
  const f = await family();
  const { code } = createCompanionCode(f.t.db, f.t.now(), f.sam.parent.id, "Elm");
  const pair = await post(f.t, "/api/v1/companion/pair", { code });
  const { token } = await pair.json() as { token: string };
  const phone = () => listCompanions(f.t.db)[0]!;
  const path = `/companions/${phone().id}`;
  const action = `${path}/texts`;
  const detail = async () => (await f.page(path)).html;
  const enable = async () => {
    const response = await f.form(action, { enabled: "1" });
    expect(response.headers.get("location")).toBe(`${path}#texts`);
  };
  const report = async (status: "active" | "paused" | "permission_needed" | "unavailable") => {
    const response = await deviceCall(f.t, token, "companion/texts", {
      session: phone().text_session,
      status,
      alerts: status === "active" ? [{ id: newId(), at: f.t.now(), category: "scam", direction: "in" }] : [],
    });
    expect(response.status).toBe(200);
  };
  return { ...f, path, action, detail, enable, report, phone };
}

it("keeps alerts off by default and distinguishes a parent request from on-phone consent", async () => {
  const f = await paired();
  const before = await f.detail();
  expect(before).toContain('id="texts"');
  expect(before).toContain(`action="${f.action}"`);
  expect(before).toContain("Set up text alerts");
  expect(before).toContain("SMS and MMS");
  expect(before).toContain("RCS");
  expect(before).toContain("TextNow");
  expect(before).toContain("No message text, numbers or contact names");
  expect((await f.page()).html).toContain(`href="${f.path}#texts"`);
  await f.enable();
  expect(await f.detail()).toContain("Finish setup on the phone");
  expect((await f.page()).html).not.toContain("Active at last check");
});

it("requires a parent session, CSRF, a single choice and confirmation before deleting alerts", async () => {
  const f = await paired();
  expect((await postForm(f.t, f.action, { enabled: "1" })).status).toBe(401);
  expect((await postForm(f.t, f.action, { enabled: "1" }, { cookie: f.sam.cookie })).status).toBe(403);
  expect((await f.form(f.action, { enabled: ["0", "1"] })).status).toBe(400);
  expect((await f.form(f.action, { enabled: "1", body: "1" })).status).toBe(400);
  expect((await f.form(`/companions/${newId()}/texts`, { enabled: "1" })).status).toBe(404);
  await f.enable();
  await f.report("active");
  expect((await f.form(f.action, { enabled: "0" })).status).toBe(400);
  expect(await f.detail()).toContain("A possible scam");
  const off = await f.form(f.action, { enabled: "0", confirm: "delete" }, f.alex);
  expect(off.headers.get("location")).toBe(`${f.path}#texts`);
  const after = await f.detail();
  expect(after).toContain("Set up text alerts");
  expect(after).not.toContain("A possible scam");
  expect(f.phone().text_alerts).toEqual([]);
});

it("records a setup request separately from turning off and deleting alerts in Activity", async () => {
  const f = await paired();
  await f.enable();
  await f.form(f.action, { enabled: "0", confirm: "delete" });
  const activity = (await f.page("/activity")).html;
  expect(activity).toContain("requested text alerts in Belay Kids");
  expect(activity).toContain("turned off text alerts in Belay Kids and deleted saved alerts");
});

it("shows a count on Phones and limits alert details to the companion, with a separate freshness check", async () => {
  const f = await paired();
  await f.enable();
  await f.report("active");
  const home = (await f.page()).html;
  expect(home).toContain("1 text alert");
  expect(home).not.toContain("A possible scam");
  const detail = await f.detail();
  expect(detail).toContain("Active at last check");
  expect(detail).toContain("A possible scam");
  expect(detail).toContain("Received");
  expect(detail).toContain('datetime="2026-11-16T10:00:00-05:00"');
  expect(detail.includes(f.phone().text_session!)).toBe(false);
  f.t.advance(61 * 60_000);
  expect((await f.page()).html).toContain("Check overdue");
  expect(await f.detail()).not.toContain("Active at last check");
  await f.report("permission_needed");
  expect(await f.detail()).toContain("Permission needed");
  await f.report("paused");
  expect(await f.detail()).toContain("Paused on the phone");
  await f.report("unavailable");
  expect((await f.page()).html).toContain("Unavailable");
});
