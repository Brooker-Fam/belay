import { expect, it } from "vitest";
import { textSettings } from "../src/family/texts/store.js";
import { getSettings, updateSettings } from "../src/settings.js";
import { enrollPhone, get, postForm, signIn, testServer } from "./helpers.js";

async function setup() {
  const server = testServer();
  const parent = await signIn(server);
  const { deviceId } = await enrollPhone(server);
  const path = `/devices/${deviceId}/texts`;
  const page = async () => (await get(server, path, parent.cookie)).text();
  const submit = (fields: Record<string, string>, suffix = "") => postForm(server, path + suffix, fields, { cookie: parent.cookie });
  return { server, parent, deviceId, page, submit };
}

it("offers a single initial action that enables alerts without snippets or AI sharing", async () => {
  const { server, deviceId, page, submit } = await setup();
  const body = await page();
  const choice = body.match(/<details id="choose"><summary>Customize text alerts<\/summary>(.*?)<\/details>/s)?.[1];
  expect(choice).toBeDefined();
  expect(choice).toContain('type="radio" name="tier" value="3"');
  const before = body.slice(body.indexOf('id="texts"'), body.indexOf('id="choose"'));
  expect(before).toContain("Texting still works.");
  expect(before).toContain("Alerts without message text");
  expect(before).toContain("Self-harm alerts included");
  expect(before).toContain("AI access to text alerts is off");
  expect(before).not.toContain('type="radio"');
  const quick = before.match(/<form [^>]*data-confirm="[^"]+"[^>]*>(.*?)<\/form>/s)?.[1];
  expect(quick).toContain("Turn on text alerts");
  const fields: Record<string, string> = {};
  for (const [, name, value] of (quick ?? "").matchAll(/<input type="hidden" name="([^"]+)" value="([^"]+)"/g)) {
    if (name && value) fields[name] = value;
  }
  expect(textSettings(server.db, deviceId)).toBeNull();
  expect((await submit(fields)).status).toBe(302);
  expect(textSettings(server.db, deviceId)).toMatchObject({ enabled: true, tier: 2, selfHarmAlerts: true });
  expect(getSettings(server.db).aiScopes.text_alerts).toBe(false);
});

it("shows previously saved choices and AI access before turning text monitoring back on", async () => {
  const { server, parent, page, submit } = await setup();
  updateSettings(server.db, { aiScopes: { text_alerts: true } });
  await submit({ _csrf: parent.csrf, tier: "3", enabled: "1" });
  await submit({ _csrf: parent.csrf }, "/off");
  const body = await page();
  expect(body).toContain("AI apps can read alerts and any included message text");
  expect(body).not.toContain("Turn on with these settings");
  expect(body).toContain('<input type="radio" name="tier" value="3" checked=""');
  expect(body).not.toContain('name="self_harm" value="1" checked=""');
  expect(body).toContain('<details id="choose" open=""><summary>Review saved settings</summary>');
});
