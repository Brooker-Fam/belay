import { expect, it } from "vitest";
import { family } from "./start-helpers.js";
import { device, deviceCall, enrollPhone, get, post, postForm } from "./helpers.js";

it("never shows a protected badge for a phone that lost management", async () => {
  const f = await family();
  const phone = await enrollPhone(f.t, "Pine");
  await f.form(`/devices/${phone.deviceId}/protect`);
  await deviceCall(f.t, phone.token, "checkin", { status: device({}, { device_owner: false, service_running: false }) });
  const { html } = await f.page();
  expect(html).toContain("Belay is no longer the device owner");
  expect(html).not.toContain(">Protected<");
  expect(html).toContain(">Management lost<");
});

it("keeps phones that lost management out of a companion family's setup steps", async () => {
  const f = await family();
  const old = await enrollPhone(f.t, "Birch");
  await deviceCall(f.t, old.token, "checkin", { status: device({}, { device_owner: false, service_running: false }) });
  const res = await f.form("/companions", { name: "Birch" });
  const code = /id="companion-code">([A-Z0-9-]+)</.exec(await res.text())?.[1]?.replace("-", "");
  expect((await post(f.t, "/api/v1/companion/pair", { code })).status).toBe(200);
  const { html } = await f.page();
  expect(html).toContain(">Management lost<");
  expect(html).not.toContain("Review protection for Birch");
  expect(html).not.toContain("Getting started");
  await enrollPhone(f.t, "Spruce");
  const mixed = (await f.page()).html;
  expect(mixed).toContain("Review protection for Spruce");
  expect(mixed).not.toContain("Turn protection on for Birch");
});

it("offers Family Link before destructive setup and keeps managed steps optional", async () => {
  const f = await family();
  const { html } = await f.page("/add");
  expect(html).toContain('href="/companions/new"');
  expect(html.indexOf("Family Link")).toBeLessThan(html.indexOf("Factory reset"));
  expect(html).toContain('<details class="about"><summary>Set up a fully managed phone</summary>');
  expect((await f.page("/companions/new")).html).not.toContain("Factory reset");
  expect((await get(f.t, "/companions/new")).status).toBe(302);
  expect((await postForm(f.t, "/companions", { name: "Breeze" }, { cookie: f.sam.cookie })).status).toBe(403);
  expect((await f.form("/companions", { name: " " })).status).toBe(400);
});

it("keeps a companion separate from managed phones and shows a single answer in both inboxes", async () => {
  const f = await family();
  const res = await f.form("/companions", { name: "Juniper" });
  expect(res.status).toBe(200);
  const page = await res.text();
  const code = /id="companion-code">([A-Z0-9-]+)</.exec(page)?.[1]?.replace("-", "");
  expect(code).toBeTruthy();
  const pair = await post(f.t, "/api/v1/companion/pair", { code });
  const { token } = await pair.json() as { token: string };
  const home = (await f.page()).html;
  expect(home).not.toContain("No phones yet");
  expect(home).not.toContain("Getting started");
  expect(home).not.toContain("Turn on protection");
  const path = /href="(\/companions\/[a-f0-9-]+)"/.exec(home)?.[1];
  expect(path).toBeTruthy();
  expect((await f.form(`${path}/agreement`, { agreement: "Evenings <together>" })).status).toBe(302);
  const id = "8f142776-ccef-42d3-a529-fdbeee855c23";
  const ask = await deviceCall(f.t, token, "companion/requests", { id, kind: "app", message: "<script>new game</script>" });
  expect(ask.status).toBe(200);
  expect((await ask.json() as {agreement:string}).agreement).toBe("Evenings <together>");
  const inbox = (await f.page("/requests")).html;
  expect(inbox).toContain("&lt;script&gt;new game&lt;/script&gt;");
  expect(inbox).not.toContain("Nothing is waiting");
  expect(inbox).toContain("https://familylink.google.com/notifications");
  expect(inbox).toContain('aria-label="1 waiting"');
  const replyPath = `${path}/requests/${id}/reply`;
  expect(inbox).toContain(`action="${replyPath}"`);
  expect((await f.form(replyPath, { reply: "Ready" })).status).toBe(302);
  expect((await f.form(replyPath, { reply: "Override" }, f.alex)).status).toBe(409);
  expect((await f.page(path)).html).toContain("Ready");
  expect((await f.page("/requests")).html).toContain("Ready");
  expect((await f.form(`${path}/disconnect`)).status).toBe(400);
  expect((await f.form(`${path}/disconnect`, { confirm: "remove" })).status).toBe(302);
  expect((await f.page(path)).status).toBe(404);
});

it("does not give two Belay Kids phones the same name in the inbox", async () => {
  const f = await family();
  const res = await f.form("/companions", { name: "Lake’s phone" });
  const code = /id="companion-code">([A-Z0-9-]+)</.exec(await res.text())?.[1]?.replace("-", "");
  expect((await f.form("/companions", { name: "LAKE's   phone" })).status).toBe(409);
  expect((await post(f.t, "/api/v1/companion/pair", { code })).status).toBe(200);
  expect((await f.form("/companions", { name: "Lake's phone" })).status).toBe(409);
});
