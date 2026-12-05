/**
 * What a parent's download of their family's data holds (family/export.ts): every family table and
 * column, after every migration, is said to be in the file or left out, with why, and every way in
 * is left out.
 */
import { describe, expect, it } from "vitest";
import { type ServerDb, openDatabase } from "../src/db.js";
import { EXPORT, type Exported } from "../src/family/export.js";

/** The family tables (each with family_id, after every migration) and their columns. */
function familyTables(server: ServerDb): Record<string, string[]> {
  const tables = server
    .prepare<[], { name: string }>(
      "SELECT m.name FROM sqlite_master m WHERE m.type = 'table' AND EXISTS (SELECT 1 FROM pragma_table_info(m.name) c WHERE c.name = 'family_id') ORDER BY m.name",
    )
    .all();
  return Object.fromEntries(tables.map(({ name }) => [name, server.prepare<[string], { name: string }>("SELECT name FROM pragma_table_info(?)").all(name).map((c) => c.name)]));
}

const exported = Object.entries(EXPORT).filter((entry): entry is [string, Exported] => "columns" in entry[1]);

// ── What's in it, and what isn't ────────────────────────────────────────

describe("EXPORT, what the file holds", () => {
  it("says of every family table, after every migration, and every column, whether it's in the file, or why not", () => {
    const live = familyTables(openDatabase(":memory:"));
    expect(Object.keys(live).length).toBeGreaterThan(50);
    expect(Object.keys(EXPORT).sort()).toEqual(Object.keys(live).sort());
    for (const [table, columns] of Object.entries(live)) {
      const how = EXPORT[table];
      if (!how) throw new Error(`${table} isn't in EXPORT`);
      if ("leftOut" in how) {
        expect(how.leftOut.length, table).toBeGreaterThan(20);
        continue;
      }
      const said = [...how.columns, ...Object.keys(how.without ?? {}), "family_id"];
      expect(new Set(said).size, `${table}: a column said twice`).toBe(said.length);
      expect([...said].sort(), table).toEqual([...columns].sort());
      // In the table's own order, as the rows read.
      expect(how.columns, table).toEqual(columns.filter((c) => how.columns.includes(c)));
      for (const why of Object.values(how.without ?? {})) expect(why.length, table).toBeGreaterThan(20);
      if (how.own) expect(how.own.where, table).toContain("@parent");
    }
  });

  it("leaves out every way in, and the state of signing in", () => {
    for (const table of ["access_tokens", "caregiver_links", "caregiver_push", "caregiver_sessions", "enrollment_codes", "google_accounts", "invites", "oauth_codes", "push_subscriptions", "sessions"]) {
      expect(EXPORT[table] && "leftOut" in EXPORT[table], table).toBe(true);
    }
    const without = (table: string) => {
      const how = EXPORT[table];
      return how && "without" in how ? Object.keys(how.without ?? {}).sort() : [];
    };
    expect(without("parents")).toEqual(["password_hash"]);
    expect(without("caregivers")).toEqual(["password_hash"]);
    expect(without("devices")).toEqual(["token_hash"]);
    expect(without("recovery_keys")).toEqual(["hash", "salt"]);
    // No column in the file sounds like a secret (the chat's *_tokens are counts of the model's tokens).
    const secretish = /hash|secret|^password|csrf|salt|endpoint|p256dh|^auth$|challenge|(^|_)token(_|$)/;
    expect(exported.flatMap(([table, how]) => how.columns.filter((c) => secretish.test(c)).map((c) => `${table}.${c}`))).toEqual([]);
    // Each parent's chat is their own.
    expect(exported.filter(([, how]) => how.own).map(([table]) => table)).toEqual(["chat_consents", "chat_messages", "chat_threads", "chat_turns"]);
  });
});
