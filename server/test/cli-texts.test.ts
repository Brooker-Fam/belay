/**
 * The CLI's texts command (Phase 5's texts), in the exact shapes CI's emulator test reads: texts
 * "<phone>" --on|--off [--tier 1|2|3] [--self-harm-alerts on|off], or --tier alone, and status
 * --json's texts, text_alerts and text_stats. It acts as a person (the server), in the activity
 * log, and bumps the policy. Made-up 555-01xx numbers and messages only.
 */
import { describe, expect, it } from "vitest";
import { runCommand } from "../src/admin.js";
import { listAudit } from "../src/audit.js";
import { Policy } from "../src/device/schemas.js";
import { buildPolicy } from "../src/family/policy.js";
import { updateSettings } from "../src/settings.js";
import { deviceCall, enrollPhone, testServer, T0, type TestServer } from "./helpers.js";

const STRANGER = "+15555550199";

async function family() {
  const t = testServer();
  updateSettings(t.db, { timezone: "America/New_York" });
  const phone = await enrollPhone(t, "CI phone");
  const policy = () => Policy.parse(buildPolicy(t.db, phone.deviceId, t.now()));
  return { t, phone, policy };
}

async function cli(t: TestServer, ...argv: string[]) {
  const out: string[] = [];
  const err: string[] = [];
  const code = await runCommand(argv, {
    server: t.deps.server,
    config: t.deps.config,
    now: t.now(),
    out: (line) => out.push(line),
    err: (line) => err.push(line),
    readSecret: () => Promise.resolve(""),
    interactive: false,
  });
  return { code, out: out.join("\n"), err: err.join("\n") };
}

const status = async (t: TestServer) => (JSON.parse((await cli(t, "status", "--json")).out) as { phones: Record<string, any>[] }).phones[0] ?? {};

describe("the CLI's texts command", () => {
  it('texts "<phone>" --on [--tier] [--self-harm-alerts]: turns texts on; --tier alone changes it; --off turns them off', async () => {
    const { t, policy } = await family();
    const on = await cli(t, "texts", "CI phone", "--on", "--tier", "3", "--self-harm-alerts", "off");
    expect(on.code).toBe(0);
    expect(on.out).toBe("CI phone: Texts are on: alerts with the message (tier 3), self-harm alerts off. Rules version 1.");
    expect(policy()).toMatchObject({ version: 1, texts: { via: "archival", tier: 3, self_harm_alerts: false } });
    expect((await cli(t, "texts", "CI phone", "--tier", "2")).out).toBe("CI phone: Texts are on: alerts (tier 2), self-harm alerts off. Rules version 2.");
    expect((await cli(t, "texts", "CI phone", "--tier", "2")).out).toBe("CI phone: nothing changed. Texts are on: alerts (tier 2), self-harm alerts off.");
    expect(policy().version).toBe(2);
    const off = await cli(t, "texts", "CI phone", "--off");
    expect(off.out).toBe(
      "CI phone: Texts are off: Belay reads no texts on this phone. Rules version 3.\n" +
        "Belay stops reading texts, and gives up permission to read them. What the server kept stays a year (alerts) or 90 days (counts); Stop collecting, on the phone's page, deletes it now.",
    );
    expect(policy().texts).toBeNull();
    expect(listAudit(t.db, { limit: 3, includeReads: false }).map((e) => [e.actor, e.action])).toEqual([
      ["server", "texts.off"],
      ["server", "texts.changed"],
      ["server", "texts.on"],
    ]);
    for (const bad of [
      ["texts", "CI phone"],
      ["texts", "CI phone", "--on", "--off"],
      ["texts", "CI phone", "--on", "yes"],
      ["texts", "CI phone", "--tier", "4"],
      ["texts", "CI phone", "--tier"],
      ["texts", "CI phone", "--self-harm-alerts", "maybe"],
      ["texts", "CI phone", "--on", "--words", "all"],
      ["texts", "No phone", "--on"],
    ]) {
      const res = await cli(t, ...bad);
      expect(res.code, bad.join(" ")).toBe(1);
      expect(res.out, bad.join(" ")).toBe("");
    }
    expect(policy().version).toBe(3);
  });

  it("status: the policy's texts, the alerts kept (a message only at tier 3) and the day's counts", async () => {
    const { t, phone } = await family();
    expect(await status(t)).toMatchObject({ texts: null, text_alerts: [], text_stats: [] });
    await cli(t, "texts", "CI phone", "--on");
    const alert = { id: "text-00000001", at: T0, category: "meet_up", severity: "concern", direction: "in", number: STRANGER, rules_version: 1, line: "made-up test words: wanna meet up?" };
    expect((await deviceCall(t, phone.token, "texts", { alerts: [alert], stats: [{ day: "2026-11-16", number: STRANGER, sent: 0, received: 3 }] })).status).toBe(200);
    const p = await status(t);
    expect(p.texts).toEqual({ via: "archival", tier: 2, self_harm_alerts: true });
    expect(p.text_alerts).toEqual([
      { id: "text-00000001", at: T0, category: "meet_up", severity: "concern", direction: "in", contact_id: null, number: STRANGER, rules_version: 1, line: null, mistake: false },
    ]);
    expect(p.text_stats).toEqual([{ day: "2026-11-16", contact_id: null, number: STRANGER, sent: 0, received: 3 }]);
    expect((await cli(t, "status")).out).toContain("  Texts are on: alerts (tier 2), self-harm alerts on. 1 alert and 1 day of counts kept; newest alert: Asking to meet, ");
  });
});
