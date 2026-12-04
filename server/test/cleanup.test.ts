/**
 * The hourly clean-up (maintenance.ts) on a server with families: one family's failure stops
 * neither the others' part nor the server's, nothing throws (it runs from a timer), the log names
 * the family by id, and the operator's Server card says so until a run works. Made-up names only.
 */
import { describe, expect, it } from "vitest";
import { createParent, createSession } from "../src/auth/parents.js";
import type { DB } from "../src/db.js";
import { cleanUp, lastCleanUp } from "../src/maintenance.js";
import { healthFacts, serverProblems, type HealthFacts } from "../src/ops/health.js";
import { createFamily } from "../src/tenancy.js";
import { PASSWORD, T0, testServer } from "./helpers.js";
import { ROOMY_DISK } from "./ops-helpers.js";

const DAY = 86_400_000;

const sessions = (db: DB) => db.prepare<[], { n: number }>("SELECT COUNT(*) AS n FROM sessions WHERE sessions.family_id = @family").get()?.n;

/** Two families, each with a parent whose session has expired. */
async function twoFamilies() {
  const t = testServer();
  const kestrel = t.db;
  const osprey = createFamily(t.deps.server, t.now(), "signup");
  for (const [db, username] of [
    [kestrel, "robin"],
    [osprey, "sky"],
  ] as const) {
    const parent = await createParent(db, t.now(), { name: username, username, password: PASSWORD });
    createSession(db, t.now(), parent.id);
  }
  t.advance(60 * DAY);
  const logs: string[] = [];
  const log = (m: string) => {
    logs.push(m);
  };
  const cleanupProblems = () => serverProblems(healthFacts(t.deps)).filter((p) => p.code === "cleanup_failed");
  return { t, kestrel, osprey, logs, log, cleanupProblems };
}

describe("the hourly clean-up", () => {
  it("goes on past a family whose part fails, names it in the log, and shows on the Server card until a run works", async () => {
    const { t, kestrel, osprey, logs, log, cleanupProblems } = await twoFamilies();
    // A made-up failure in the first family's part only: deleting its expired session.
    t.deps.server.exec(`CREATE TEMP TRIGGER made_up_failure BEFORE DELETE ON sessions WHEN OLD.family_id = '${kestrel.familyId}' BEGIN SELECT RAISE(ABORT, 'made-up failure'); END`);

    expect(() => cleanUp(t.deps.server, t.now(), undefined, log)).not.toThrow();
    expect(lastCleanUp(t.deps.server)).toEqual({ at: t.now(), families: 2, failed: 1, serverPart: false });
    // Its part rolled back; the other family's went ahead.
    expect(sessions(kestrel)).toBe(1);
    expect(sessions(osprey)).toBe(0);
    expect(logs).toEqual([`The hourly clean-up failed for family ${kestrel.familyId}, and went on with the others: made-up failure`]);
    const [problem, ...more] = cleanupProblems();
    expect(more).toEqual([]);
    expect(problem).toMatchObject({ urgent: false, short: "the hourly clean-up failed" });
    expect(problem?.text).toMatch(/^The hourly clean-up failed for 1 of 2 families \(today, .+\): what's past the time it's kept may not have been deleted\. It tries again every hour; the server's log says why\.$/);

    // Fixed: the next run works, and the card no longer says so.
    t.deps.server.exec("DROP TRIGGER made_up_failure");
    t.advance(3_600_000);
    expect(cleanUp(t.deps.server, t.now(), undefined, log)).toEqual({ at: t.now(), families: 2, failed: 0, serverPart: false });
    expect(sessions(kestrel)).toBe(0);
    expect(cleanupProblems()).toEqual([]);
    expect(logs).toHaveLength(1);
  });

  it("goes on with every family when the server's own part fails, and says which part", async () => {
    const { t, kestrel, osprey, logs, log, cleanupProblems } = await twoFamilies();
    t.deps.server.exec("ALTER TABLE google_flows RENAME TO google_flows_made_up");

    expect(cleanUp(t.deps.server, t.now(), undefined, log)).toEqual({ at: t.now(), families: 2, failed: 0, serverPart: true });
    expect(sessions(kestrel)).toBe(0);
    expect(sessions(osprey)).toBe(0);
    expect(logs).toEqual(["The hourly clean-up's server part failed: no such table: google_flows"]);
    expect(cleanupProblems().map((p) => p.text)).toEqual([
      expect.stringMatching(/^The hourly clean-up's own part \(AI apps that never finished connecting, sign-ins with Google that never came back\) failed \(today, .+\): /),
    ]);
  });

  it("says nothing before its first run, and leaves out the count on a server with one family", () => {
    const facts = (cleanUp: HealthFacts["cleanUp"]): HealthFacts => ({
      now: T0,
      tz: "America/New_York",
      disk: ROOMY_DISK,
      db: { bytes: 1, samples: [] },
      backups: null,
      phoneSkews: [],
      database: null,
      cleanUp,
    });
    expect(serverProblems(facts(null))).toEqual([]);
    expect(serverProblems(facts({ at: T0, families: 1, failed: 0, serverPart: false }))).toEqual([]);
    expect(serverProblems(facts({ at: T0, families: 1, failed: 1, serverPart: false })).map((p) => p.text)).toEqual([
      expect.stringMatching(/^The hourly clean-up failed \(today, .+\): what's past/),
    ]);
  });
});
