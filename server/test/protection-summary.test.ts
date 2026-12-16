import { expect, it } from "vitest";
import { device, deviceCall, enrollPhone, get, postForm, signIn, testServer } from "./helpers.js";

async function setup() {
  const t = testServer();
  const parent = await signIn(t);
  const phone = await enrollPhone(t);
  const path = `/devices/${phone.deviceId}`;
  const res = await postForm(t, path + "/protect", { _csrf: parent.csrf }, { cookie: parent.cookie });
  expect(res.status).toBe(302);
  const summary = async () => {
    const page = await get(t, path, parent.cookie);
    expect(page.status).toBe(200);
    const rules = (await page.text()).split('id="rules"')[1]?.split('id="pause"')[0];
    return { label: rules?.match(/<strong>(.*?)<\/strong>/)?.[1], applied: rules?.includes("The phone applied them") };
  };
  const report = async (health: Parameters<typeof device>[1] = {}) => {
    const status = device({ enforcement: { policy_version: 1 } }, health);
    expect((await deviceCall(t, phone.token, "checkin", { status })).status).toBe(200);
  };
  return { t, summary, report };
}

it("waits for the phone to confirm the rules before claiming protection", async () => {
  const { summary, report } = await setup();
  expect(await summary()).toEqual({ label: "Waiting for confirmation", applied: false });
  await report();
  expect(await summary()).toEqual({ label: "Protection is on", applied: true });
});

it("stops claiming protection if management is lost even with matching rule versions", async () => {
  const { summary, report } = await setup();
  await report();
  expect(await summary()).toEqual({ label: "Protection is on", applied: true });
  await report({ device_owner: false, service_running: false });
  expect(await summary()).toEqual({ label: "Management lost", applied: false });
});

it("stops claiming protection when a previously confirmed phone goes silent", async () => {
  const { t, summary, report } = await setup();
  await report();
  expect(await summary()).toEqual({ label: "Protection is on", applied: true });
  t.advance(14 * 3_600_000);
  expect(await summary()).toEqual({ label: "Last status unknown", applied: false });
});
