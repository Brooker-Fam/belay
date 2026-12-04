/** Upgrading a database from version 2 (Phase 2) or 4 (Phase 6) keeps what it holds. Made-up data only. */
import Database from "better-sqlite3";
import { describe, expect, it } from "vitest";
import { type ServerDb, inOrder, loadMigrations, migrate } from "../src/db.js";
import { createFamily } from "../src/tenancy.js";

const T = Date.UTC(2026, 10, 16, 15, 0, 0);

/** A database as a Phase 2 server left it, with a parent and a phone. */
function phase2(): ServerDb {
  const db = new Database(":memory:");
  db.pragma("foreign_keys = ON");
  migrate(
    db,
    loadMigrations().filter((m) => m.version <= 2),
  );
  db.prepare("INSERT INTO parents (id, name, username, password_hash, created_at) VALUES ('parent-1', 'Sam', 'sam', 'x', ?)").run(T);
  db.prepare("INSERT INTO devices (id, name, token_hash, enrolled_at) VALUES ('phone-1', 'Sam''s phone', 'h', ?)").run(T);
  return db;
}

describe("migration 3", () => {
  it("keeps every proposal, and the waiting ones still wait", () => {
    const db = phase2();
    const insert = db.prepare(
      "INSERT INTO proposals (id, device_id, kind, package, reason, client_name, parent_id, created_at, status, decided_by, decided_at) VALUES (?, 'phone-1', ?, ?, 'x', 'Claude', 'parent-1', ?, ?, ?, ?)",
    );
    insert.run("p-1", "allow_app", "com.example.chat", T, "pending", null, null);
    insert.run("p-2", "resume", null, T + 1, "approved", "parent-1", T + 2);
    migrate(db);
    expect(db.pragma("user_version", { simple: true })).toBe(loadMigrations().at(-1)?.version);
    expect(db.prepare("SELECT id, kind, package, status, decided_by, context, outdated_why FROM proposals ORDER BY id").all()).toEqual([
      { id: "p-1", kind: "allow_app", package: "com.example.chat", status: "pending", decided_by: null, context: null, outdated_why: null },
      { id: "p-2", kind: "resume", package: null, status: "approved", decided_by: "parent-1", context: null, outdated_why: null },
    ]);
    db.prepare("UPDATE proposals SET status = 'outdated' WHERE id = 'p-1'").run();
    expect(() => db.prepare("UPDATE proposals SET status = 'maybe' WHERE id = 'p-1'").run()).toThrow(/CHECK/);
    // A phone's deletion still takes its proposals with it.
    db.prepare("DELETE FROM devices WHERE id = 'phone-1'").run();
    expect(db.prepare("SELECT COUNT(*) AS n FROM proposals").get()).toEqual({ n: 0 });
  });

  it("keeps the kid's requests, and of several waiting for one app keeps the newest", () => {
    const db = phase2();
    const insert = db.prepare(
      "INSERT INTO requests (device_id, id, kind, package, label, reason, asked_at, received_at, updated_at, status) VALUES ('phone-1', ?, 'app', ?, 'Chatter Box', ?, ?, ?, ?, ?)",
    );
    insert.run("request-0001", "com.example.chat", "Please", T, T, T, "pending");
    insert.run("request-0002", "com.example.chat", null, T + 1, T + 1, T + 1, "pending");
    insert.run("request-0003", "com.example.chat", null, T + 2, T + 2, T + 2, "pending");
    insert.run("request-0004", "com.example.maps", null, T, T, T, "pending");
    insert.run("request-0005", "com.example.chat", null, T - 5, T - 5, T - 5, "declined");
    migrate(db);
    expect(db.prepare("SELECT id, status, superseded_by, reason FROM requests ORDER BY id").all()).toEqual([
      { id: "request-0001", status: "superseded", superseded_by: "request-0003", reason: "Please" },
      { id: "request-0002", status: "superseded", superseded_by: "request-0003", reason: null },
      { id: "request-0003", status: "pending", superseded_by: null, reason: null },
      { id: "request-0004", status: "pending", superseded_by: null, reason: null },
      { id: "request-0005", status: "declined", superseded_by: null, reason: null },
    ]);
    expect(db.prepare("SELECT name FROM sqlite_master WHERE type = 'index' AND tbl_name = 'requests' ORDER BY name").all()).toEqual([
      { name: "requests_contact" },
      { name: "requests_family" },
      { name: "requests_kind" },
      { name: "requests_package" },
      { name: "requests_received" },
      { name: "requests_status" },
      { name: "sqlite_autoindex_requests_1" },
    ]);
  });

  it("learns from the activity log when new apps first asked, and when they last changed", () => {
    const db = phase2();
    db.prepare("INSERT INTO devices (id, name, token_hash, enrolled_at) VALUES ('phone-2', 'Alex''s phone', 'h2', ?)").run(T);
    db.prepare("INSERT INTO policies (device_id, version, changed_at, new_apps) VALUES ('phone-1', 3, ?, 'allow')").run(T + 30);
    db.prepare("INSERT INTO policies (device_id, version, changed_at, new_apps) VALUES ('phone-2', 1, ?, 'allow')").run(T + 5);
    const log = db.prepare("INSERT INTO audit_log (at, actor, parent_id, device_id, action, detail) VALUES (?, 'parent', 'parent-1', ?, ?, ?)");
    log.run(T + 10, "phone-1", "policy.protected", JSON.stringify({ grandfathered: 2, version: 1 }));
    log.run(T + 20, "phone-1", "policy.new_apps", JSON.stringify({ mode: "allow", grandfathered: 0, version: 2 }));
    log.run(T + 5, "phone-2", "policy.support_message", JSON.stringify({ version: 1 }));
    migrate(db);
    expect(db.prepare("SELECT device_id, ask_first_at, new_apps_at, pause_set_at FROM policies ORDER BY device_id").all()).toEqual([
      { device_id: "phone-1", ask_first_at: T + 10, new_apps_at: T + 20, pause_set_at: null },
      // New apps never asked on this one: the first time will allow what's on the phone.
      { device_id: "phone-2", ask_first_at: null, new_apps_at: null, pause_set_at: null },
    ]);
  });
});

/** A database as a Phase 6 server left it (schema 4), with a parent and a phone. */
function phase6(): ServerDb {
  const db = new Database(":memory:");
  db.pragma("foreign_keys = ON");
  migrate(
    db,
    loadMigrations().filter((m) => m.version <= 4),
  );
  db.prepare("INSERT INTO parents (id, name, username, password_hash, created_at) VALUES ('parent-1', 'Sam', 'sam', 'x', ?)").run(T);
  db.prepare("INSERT INTO devices (id, name, token_hash, enrolled_at) VALUES ('phone-1', 'Sam''s phone', 'h', ?)").run(T);
  return db;
}

describe("migration 5 (screen time)", () => {
  it("keeps requests, proposals and commands, and takes Phase 3's kinds", () => {
    const db = phase6();
    db.prepare(
      "INSERT INTO requests (device_id, id, kind, package, label, reason, asked_at, received_at, updated_at, status, note, answered_by, answered_at) VALUES ('phone-1', 'request-0001', 'app', 'com.example.chat', 'Chatter Box', 'Please', ?, ?, ?, 'approved', 'OK', 'parent-1', ?)",
    ).run(T, T, T, T + 1);
    db.prepare("INSERT INTO proposals (id, device_id, kind, reason, client_name, parent_id, created_at) VALUES ('p-1', 'phone-1', 'resume', 'x', 'Claude', 'parent-1', ?)").run(T);
    db.prepare("INSERT INTO commands (id, device_id, kind, issued_at, expires_at, issued_by) VALUES ('c-1', 'phone-1', 'remove_other_users', ?, ?, 'parent-1')").run(T, T + 1);
    migrate(
      db,
      loadMigrations().filter((m) => m.version <= 5),
    );
    expect(db.pragma("user_version", { simple: true })).toBe(5);
    expect(db.prepare("SELECT id, kind, package, label, reason, status, note, answered_by, answered_at, limit_id, minutes FROM requests").all()).toEqual([
      { id: "request-0001", kind: "app", package: "com.example.chat", label: "Chatter Box", reason: "Please", status: "approved", note: "OK", answered_by: "parent-1", answered_at: T + 1, limit_id: null, minutes: null },
    ]);
    expect(db.prepare("SELECT id, kind, status, payload FROM proposals").all()).toEqual([{ id: "p-1", kind: "resume", status: "pending", payload: null }]);
    expect(db.prepare("SELECT id, kind, expires_at, client_name FROM commands").all()).toEqual([{ id: "c-1", kind: "remove_other_users", expires_at: T + 1, client_name: null }]);

    // Phase 3's kinds, each with what it needs.
    const request = db.prepare(
      "INSERT INTO requests (device_id, id, kind, package, label, limit_id, minutes, agreement_version, agreement_answer, asked_at, received_at, updated_at) VALUES ('phone-1', ?, ?, ?, ?, ?, ?, ?, ?, 0, 0, 0)",
    );
    request.run("request-0002", "more_time", null, null, "l-games", 15, null, null);
    request.run("request-0003", "agreement", null, null, null, null, 2, "talk");
    expect(() => request.run("request-0004", "app", null, null, null, null, null, null)).toThrow(/CHECK/);
    expect(() => request.run("request-0005", "more_time", null, null, null, 15, null, null)).toThrow(/CHECK/);
    expect(() => request.run("request-0006", "agreement", null, null, null, null, 2, "maybe")).toThrow(/CHECK/);
    expect(() => request.run("request-0007", "time", null, null, null, null, null, null)).toThrow(/CHECK/);
    db.prepare("INSERT INTO proposals (id, device_id, kind, payload, reason, client_name, created_at) VALUES ('p-2', 'phone-1', 'screen_time', '{}', 'x', 'Claude', 0)").run();
    db.prepare("INSERT INTO commands (id, device_id, kind, issued_at) VALUES ('c-2', 'phone-1', 'lock_now', 0)").run();

    // A stage with a phone on it can't be deleted; deleting the phone takes everything of it.
    db.prepare("INSERT INTO stages (id, number, name, rules, created_at, updated_at) VALUES ('stage-1', 1, 'Starter', '{}', 0, 0)").run();
    db.prepare("INSERT INTO phone_stages (device_id, stage_id, since) VALUES ('phone-1', 'stage-1', 0)").run();
    expect(() => db.prepare("DELETE FROM stages WHERE id = 'stage-1'").run()).toThrow(/FOREIGN KEY/);
    db.prepare(
      "INSERT INTO usage_days (device_id, day, zone, as_of, complete, screen_minutes, unlocks, by_hour, gaps, received_at) VALUES ('phone-1', '2026-11-16', 'America/New_York', 0, 0, 0, 0, '[]', '[]', 0)",
    ).run();
    db.prepare("INSERT INTO usage_apps (device_id, day, zone, package, minutes, opens) VALUES ('phone-1', '2026-11-16', 'America/New_York', 'com.example.blocks', 5, 1)").run();
    db.prepare("DELETE FROM devices WHERE id = 'phone-1'").run();
    for (const table of ["requests", "proposals", "commands", "phone_stages", "usage_days", "usage_apps"]) {
      expect(db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get(), table).toEqual({ n: 0 });
    }
    db.prepare("DELETE FROM stages WHERE id = 'stage-1'").run();
  });
});

/** A database as a Phase 3 server left it (schema 5), with a parent and a phone. */
function phase3(): ServerDb {
  const db = phase6();
  migrate(
    db,
    loadMigrations().filter((m) => m.version <= 5),
  );
  return db;
}

describe("migration 6 (location and the kid's side)", () => {
  it("keeps requests and commands, and takes Phase 4's and 7's kinds", () => {
    const db = phase3();
    db.prepare(
      "INSERT INTO requests (device_id, id, kind, limit_id, minutes, given_minutes, extra_id, reason, asked_at, received_at, updated_at, status, answered_by, answered_at) VALUES ('phone-1', 'request-0001', 'more_time', 'l-games', 15, 15, 'x-1', 'Please', ?, ?, ?, 'approved', 'parent-1', ?)",
    ).run(T, T, T, T + 1);
    db.prepare("INSERT INTO commands (id, device_id, kind, issued_at, expires_at, issued_by, client_name) VALUES ('c-1', 'phone-1', 'lock_now', ?, ?, 'parent-1', 'Claude')").run(T, T + 1);
    migrate(
      db,
      loadMigrations().filter((m) => m.version <= 6),
    );
    expect(db.pragma("user_version", { simple: true })).toBe(6);
    expect(db.prepare("SELECT id, kind, limit_id, given_minutes, extra_id, reason, status, answered_by, withdrawn_at, seen_at FROM requests").all()).toEqual([
      { id: "request-0001", kind: "more_time", limit_id: "l-games", given_minutes: 15, extra_id: "x-1", reason: "Please", status: "approved", answered_by: "parent-1", withdrawn_at: null, seen_at: null },
    ]);
    expect(db.prepare("SELECT id, kind, client_name FROM commands").all()).toEqual([{ id: "c-1", kind: "lock_now", client_name: "Claude" }]);

    const request = db.prepare("INSERT INTO requests (device_id, id, kind, reason, status, withdrawn_at, seen_at, asked_at, received_at, updated_at) VALUES ('phone-1', ?, ?, ?, ?, ?, ?, 0, 0, 0)");
    request.run("request-0002", "help", null, "pending", null, null);
    request.run("request-0003", "talk", "My curfew", "withdrawn", 5, null);
    request.run("request-0004", "help", "Lost", "approved", null, 7);
    expect(() => request.run("request-0005", "talk", "x", "withdrawn", null, null)).toThrow(/CHECK/);
    expect(() => request.run("request-0006", "talk", "x", "pending", null, 7)).toThrow(/CHECK/);
    expect(() => request.run("request-0007", "chat", "x", "pending", null, null)).toThrow(/CHECK/);
    db.prepare("INSERT INTO commands (id, device_id, kind, issued_at) VALUES ('c-2', 'phone-1', 'locate_now', 0)").run();
    expect(() => db.prepare("INSERT INTO commands (id, device_id, kind, issued_at) VALUES ('c-3', 'phone-1', 'find', 0)").run()).toThrow(/CHECK/);

    // Everything of Phase 4 and 7 goes with its phone.
    db.prepare("INSERT INTO location_settings (device_id, mode, changed_at) VALUES ('phone-1', 'periodic', 0)").run();
    expect(() => db.prepare("UPDATE location_settings SET every_minutes = 5").run()).toThrow(/CHECK/);
    expect(() => db.prepare("UPDATE location_settings SET hours_start = '07:00'").run()).toThrow(/CHECK/);
    db.prepare("INSERT INTO places (device_id, id, name, lat, lng, radius_m, created_at, updated_at) VALUES ('phone-1', 'p-1', 'School', 40.1, -73.2, 100, 0, 0)").run();
    expect(() => db.prepare("UPDATE places SET radius_m = 20").run()).toThrow(/CHECK/);
    db.prepare("INSERT INTO fixes (device_id, id, at, lat, lng, accuracy_m, provider, reason, mock, received_at) VALUES ('phone-1', 'fix-00001', 0, 40.1, -73.2, 20, 'gps', 'periodic', 0, 0)").run();
    expect(() =>
      db.prepare("INSERT INTO fixes (device_id, id, at, lat, lng, accuracy_m, provider, reason, mock, received_at) VALUES ('phone-1', 'fix-00002', 0, 91, 0, 20, 'gps', 'periodic', 0, 0)").run(),
    ).toThrow(/CHECK/);
    db.prepare("INSERT INTO place_events (device_id, id, place_id, place_name, kind, at, fix_id, received_at) VALUES ('phone-1', 'event-0001', 'p-1', 'School', 'arrived', 0, 'fix-00001', 0)").run();
    db.prepare("INSERT INTO phone_help (device_id, kid_number, changed_at) VALUES ('phone-1', '+15555550123', 0)").run();
    db.prepare("DELETE FROM devices WHERE id = 'phone-1'").run();
    for (const table of ["requests", "commands", "location_settings", "places", "fixes", "place_events", "phone_help"]) {
      expect(db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get(), table).toEqual({ n: 0 });
    }
  });
});

describe("migration 7 (calls)", () => {
  it("keeps requests and proposals, takes the contact request and calls proposals, and everything of calls goes with its phone", () => {
    const db = phase3();
    migrate(
      db,
      loadMigrations().filter((m) => m.version <= 6),
    );
    db.prepare("INSERT INTO requests (device_id, id, kind, reason, status, seen_at, seen_by, asked_at, received_at, updated_at) VALUES ('phone-1', 'request-0001', 'help', 'Lost', 'approved', ?, 'parent-1', 0, 0, 0)").run(T);
    db.prepare("INSERT INTO requests (device_id, id, kind, reason, status, withdrawn_at, asked_at, received_at, updated_at) VALUES ('phone-1', 'request-0002', 'talk', 'Curfew', 'withdrawn', 5, 0, 0, 0)").run();
    db.prepare("INSERT INTO proposals (id, device_id, kind, payload, reason, client_name, created_at, status, outdated_why) VALUES ('p-1', 'phone-1', 'screen_time', '{}', 'x', 'Claude', 0, 'outdated', 'It changed')").run();
    migrate(
      db,
      loadMigrations().filter((m) => m.version <= 7),
    );
    expect(db.pragma("user_version", { simple: true })).toBe(7);
    expect(db.prepare("SELECT id, kind, reason, status, seen_at, seen_by, withdrawn_at, contact_name, contact_number, contact_id FROM requests ORDER BY id").all()).toEqual([
      { id: "request-0001", kind: "help", reason: "Lost", status: "approved", seen_at: T, seen_by: "parent-1", withdrawn_at: null, contact_name: null, contact_number: null, contact_id: null },
      { id: "request-0002", kind: "talk", reason: "Curfew", status: "withdrawn", seen_at: null, seen_by: null, withdrawn_at: 5, contact_name: null, contact_number: null, contact_id: null },
    ]);
    expect(db.prepare("SELECT id, kind, status, outdated_why FROM proposals").all()).toEqual([{ id: "p-1", kind: "screen_time", status: "outdated", outdated_why: "It changed" }]);

    const request = db.prepare("INSERT INTO requests (device_id, id, kind, contact_name, contact_number, asked_at, received_at, updated_at) VALUES ('phone-1', ?, 'contact', ?, ?, 0, 0, 0)");
    request.run("request-0003", "Coach Lee", "+15555550142");
    expect(() => request.run("request-0004", null, "+15555550142")).toThrow(/CHECK/);
    expect(() => request.run("request-0005", "Coach", null)).toThrow(/CHECK/);
    db.prepare("INSERT INTO proposals (id, device_id, kind, payload, reason, client_name, created_at) VALUES ('p-2', 'phone-1', 'calls', '{}', 'x', 'Claude', 0)").run();
    expect(() => db.prepare("INSERT INTO proposals (id, device_id, kind, reason, client_name, created_at) VALUES ('p-3', 'phone-1', 'texts', 'x', 'Claude', 0)").run()).toThrow(/CHECK/);

    db.prepare("INSERT INTO call_settings (device_id, enabled, mode, changed_at) VALUES ('phone-1', 1, 'contacts', 0)").run();
    expect(() => db.prepare("UPDATE call_settings SET unknown = 'maybe'").run()).toThrow(/CHECK/);
    db.prepare("INSERT INTO contacts (device_id, id, name, created_at, updated_at) VALUES ('phone-1', 'c-1', 'Mom', 0, 0)").run();
    db.prepare("INSERT INTO contact_numbers (device_id, contact_id, number, position) VALUES ('phone-1', 'c-1', '+15555550100', 0)").run();
    // A number is one contact's; removing a contact takes its numbers.
    db.prepare("INSERT INTO contacts (device_id, id, name, created_at, updated_at) VALUES ('phone-1', 'c-2', 'Dad', 0, 0)").run();
    expect(() => db.prepare("INSERT INTO contact_numbers (device_id, contact_id, number, position) VALUES ('phone-1', 'c-2', '+15555550100', 0)").run()).toThrow(/UNIQUE|PRIMARY/);
    db.prepare("INSERT INTO contact_numbers (device_id, contact_id, number, position) VALUES ('phone-1', 'c-2', '+15555550101', 0)").run();
    db.prepare("DELETE FROM contacts WHERE id = 'c-2'").run();
    expect(db.prepare("SELECT number FROM contact_numbers").all()).toEqual([{ number: "+15555550100" }]);
    db.prepare("INSERT INTO call_numbers (device_id, kind, number, added_at) VALUES ('phone-1', 'blocked', '+15555550199', 0)").run();
    expect(() => db.prepare("INSERT INTO call_numbers (device_id, kind, number, added_at) VALUES ('phone-1', 'allowed', '+15555550199', 0)").run()).toThrow(/CHECK/);
    db.prepare("INSERT INTO call_records (device_id, id, at, direction, number, duration_s, outcome, reason, received_at) VALUES ('phone-1', 'call-00000001', 0, 'in', '+15555550199', 0, 'rejected', 'unknown', 0)").run();
    expect(() =>
      db.prepare("INSERT INTO call_records (device_id, id, at, direction, contact_id, number, duration_s, outcome, received_at) VALUES ('phone-1', 'call-00000002', 0, 'in', 'c-1', '+15555550100', 0, 'answered', 0)").run(),
    ).toThrow(/CHECK/);
    db.prepare("DELETE FROM devices WHERE id = 'phone-1'").run();
    for (const table of ["requests", "proposals", "call_settings", "contacts", "contact_numbers", "call_numbers", "call_records"]) {
      expect(db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get(), table).toEqual({ n: 0 });
    }
  });
});

describe("migration 10 (Play's accounts)", () => {
  it("keeps each phone's rules, with no Play accounts: the phone leaves Play's configuration alone", () => {
    const db = phase6();
    migrate(
      db,
      loadMigrations().filter((m) => m.version < 10),
    );
    db.prepare("INSERT INTO policies (device_id, version, changed_at, frp_accounts, restrictions) VALUES ('phone-1', 4, 0, '[\"112233445566778899000\"]', '{\"factory_reset\":true}')").run();
    migrate(
      db,
      loadMigrations().filter((m) => m.version <= 10),
    );
    expect(db.pragma("user_version", { simple: true })).toBe(10);
    expect(db.prepare("SELECT version, frp_accounts, restrictions, play_accounts FROM policies").all()).toEqual([
      { version: 4, frp_accounts: '["112233445566778899000"]', restrictions: '{"factory_reset":true}', play_accounts: "[]" },
    ]);
  });
});

describe("migration 13 (no lock tells of a call)", () => {
  it("drops whether a lock waited for a call, and keeps every command and its result", () => {
    const db = phase2();
    migrate(
      db,
      loadMigrations().filter((m) => m.version <= 12),
    );
    db.prepare("INSERT INTO commands (id, device_id, kind, issued_at, expires_at, result, result_at, waited_for_call) VALUES ('c-1', 'phone-1', 'lock_now', ?, ?, 'expired', ?, 1)").run(T, T + 600_000, T + 660_000);
    db.prepare("INSERT INTO commands (id, device_id, kind, issued_at, expires_at, result, result_at) VALUES ('c-2', 'phone-1', 'lock_now', ?, ?, 'done', ?)").run(T + 1, T + 600_001, T + 2);
    migrate(db);
    expect(db.pragma("user_version", { simple: true })).toBe(loadMigrations().at(-1)?.version);
    const columns = (db.prepare("PRAGMA table_info(commands)").all() as { name: string }[]).map((c) => c.name);
    expect(columns).not.toContain("waited_for_call");
    expect(db.prepare("SELECT id, kind, result, result_at FROM commands ORDER BY id").all()).toEqual([
      { id: "c-1", kind: "lock_now", result: "expired", result_at: T + 660_000 },
      { id: "c-2", kind: "lock_now", result: "done", result_at: T + 2 },
    ]);
  });
});

describe("migration 14 (caregivers)", () => {
  it("keeps every activity entry, with who did it, and every pause and command; a caregiver's entry keeps their name", () => {
    const db = phase2();
    migrate(
      db,
      loadMigrations().filter((m) => m.version <= 13),
    );
    const entry = db.prepare("INSERT INTO audit_log (at, actor, parent_id, client_name, device_id, action, detail) VALUES (?, ?, ?, ?, ?, ?, ?)");
    entry.run(T, "parent", "parent-1", null, "phone-1", "phone.paused", '{"minutes":30}');
    entry.run(T + 1, "ai", "parent-1", "Claude", "phone-1", "app.blocked", null);
    entry.run(T + 2, "phone", null, null, "phone-1", "request.made", '{"kind":"help"}');
    entry.run(T + 3, "server", null, null, null, "caregiver.access_ended", null);
    db.prepare("INSERT INTO policies (device_id, version, changed_at, paused, pause_until, pause_note) VALUES ('phone-1', 3, ?, 1, ?, 'Dinner')").run(T, T + 3_600_000);
    db.prepare("INSERT INTO commands (id, device_id, kind, issued_at, expires_at, issued_by, client_name) VALUES ('c-1', 'phone-1', 'lock_now', ?, ?, 'parent-1', 'Claude')").run(T, T + 600_000);
    migrate(db);
    expect(db.pragma("user_version", { simple: true })).toBe(loadMigrations().at(-1)?.version);
    expect(db.prepare("SELECT id, at, actor, parent_id, client_name, device_id, action, detail, caregiver_id, caregiver_name FROM audit_log ORDER BY id").all()).toEqual([
      { id: 1, at: T, actor: "parent", parent_id: "parent-1", client_name: null, device_id: "phone-1", action: "phone.paused", detail: '{"minutes":30}', caregiver_id: null, caregiver_name: null },
      { id: 2, at: T + 1, actor: "ai", parent_id: "parent-1", client_name: "Claude", device_id: "phone-1", action: "app.blocked", detail: null, caregiver_id: null, caregiver_name: null },
      { id: 3, at: T + 2, actor: "phone", parent_id: null, client_name: null, device_id: "phone-1", action: "request.made", detail: '{"kind":"help"}', caregiver_id: null, caregiver_name: null },
      { id: 4, at: T + 3, actor: "server", parent_id: null, client_name: null, device_id: null, action: "caregiver.access_ended", detail: null, caregiver_id: null, caregiver_name: null },
    ]);
    expect(db.prepare("SELECT paused, pause_until, pause_note, pause_caregiver FROM policies").get()).toEqual({ paused: 1, pause_until: T + 3_600_000, pause_note: "Dinner", pause_caregiver: null });
    expect(db.prepare("SELECT id, client_name, caregiver_id, caregiver_name FROM commands").all()).toEqual([{ id: "c-1", client_name: "Claude", caregiver_id: null, caregiver_name: null }]);
    // A caregiver's entry outlives their account, under their name (in the family migration 020 made).
    const family = (db.prepare("SELECT id FROM families").get() as { id: string }).id;
    db.prepare("INSERT INTO caregivers (family_id, id, name, can_status, can_pause, can_help, can_locate, access_from, ends_at, created_at, updated_at) VALUES (?, 'cg-1', 'Grandma', 1, 1, 1, 0, ?, ?, ?, ?)").run(family, T, T + 86_400_000, T, T);
    db.prepare("INSERT INTO audit_log (family_id, at, actor, device_id, action, caregiver_id, caregiver_name) VALUES (?, ?, 'caregiver', 'phone-1', 'phone.paused', 'cg-1', 'Grandma')").run(family, T + 4);
    db.prepare("DELETE FROM caregivers WHERE id = 'cg-1'").run();
    expect(db.prepare("SELECT actor, caregiver_id, caregiver_name FROM audit_log WHERE id = 5").get()).toEqual({ actor: "caregiver", caregiver_id: null, caregiver_name: "Grandma" });
    // The index the activity page and the clean-up use is there again.
    expect(db.prepare("SELECT name FROM sqlite_master WHERE type = 'index' AND tbl_name = 'audit_log' ORDER BY name").all()).toEqual([{ name: "audit_log_at" }, { name: "audit_log_family" }]);
  });
});

describe("migration 18 (each session's browser: the second bypass audit's B1)", () => {
  it("keeps every session signed in, each with an id of its own and no browser, and new ones take both", () => {
    const db = phase2();
    migrate(
      db,
      loadMigrations().filter((m) => m.version <= 17),
    );
    const insert = db.prepare("INSERT INTO sessions (id_hash, parent_id, csrf, created_at, expires_at) VALUES (?, 'parent-1', 'csrf', ?, ?)");
    insert.run("hash-1", T, T + 86_400_000);
    insert.run("hash-2", T + 1, T + 86_400_000);
    migrate(db);
    expect(db.pragma("user_version", { simple: true })).toBe(loadMigrations().at(-1)?.version);
    const rows = db.prepare<[], { id_hash: string; id: string; browser: string | null }>("SELECT id_hash, id, browser FROM sessions ORDER BY id_hash").all();
    expect(rows.map((r) => [r.id_hash, r.browser])).toEqual([
      ["hash-1", null],
      ["hash-2", null],
    ]);
    expect(rows.every((r) => /^[0-9a-f]{32}$/.test(r.id))).toBe(true);
    expect(new Set(rows.map((r) => r.id)).size).toBe(2);
    // An id is one session's only.
    const family = (db.prepare("SELECT id FROM families").get() as { id: string }).id;
    expect(() =>
      db.prepare("INSERT INTO sessions (family_id, id_hash, id, parent_id, csrf, created_at, expires_at) VALUES (?, 'hash-3', ?, 'parent-1', 'csrf', ?, ?)").run(family, rows[0]?.id, T, T + 1),
    ).toThrow(/UNIQUE/);
  });
});

describe("migration 19 (Sign in with Google)", () => {
  it("keeps every parent, with their password and sessions; a Google account is one parent's, by its sub, and goes with them", () => {
    const db = phase2();
    migrate(
      db,
      loadMigrations().filter((m) => m.version <= 18),
    );
    db.prepare("INSERT INTO sessions (id_hash, id, parent_id, csrf, browser, created_at, expires_at) VALUES ('hash-1', 'session-1', 'parent-1', 'csrf', 'Chrome on Android', ?, ?)").run(T, T + 86_400_000);
    // Migration 19 alone: 020 puts every row in a family (its own tests, below).
    migrate(
      db,
      loadMigrations().filter((m) => m.version <= 19),
    );
    expect(db.pragma("user_version", { simple: true })).toBe(19);
    // Every parent from before has a password of their own.
    expect(db.prepare("SELECT id, password_hash, has_password FROM parents").all()).toEqual([{ id: "parent-1", password_hash: "x", has_password: 1 }]);
    expect(db.prepare("SELECT id, browser FROM sessions").all()).toEqual([{ id: "session-1", browser: "Chrome on Android" }]);
    // A parent made with Google has none, until they choose one.
    db.prepare("INSERT INTO parents (id, name, username, password_hash, has_password, created_at) VALUES ('parent-2', 'Robin', 'robin', 'y', 0, ?)").run(T);
    expect(() => db.prepare("UPDATE parents SET has_password = 2 WHERE id = 'parent-2'").run()).toThrow(/CHECK/);
    const link = db.prepare("INSERT INTO google_accounts (parent_id, sub, email, linked_at) VALUES (?, ?, ?, ?)");
    link.run("parent-1", "100000000000000000001", "sam@example.com", T);
    // A Google account is one parent's, and a parent has one.
    expect(() => link.run("parent-2", "100000000000000000001", "robin@example.com", T)).toThrow(/UNIQUE/);
    expect(() => link.run("parent-1", "100000000000000000002", "sam.two@example.com", T)).toThrow(/UNIQUE|PRIMARY KEY/);
    const flow = db.prepare("INSERT INTO google_flows (state_hash, nonce_hash, purpose, parent_id, detail, created_at, expires_at) VALUES (?, 'n', ?, ?, '{}', ?, ?)");
    flow.run("state-1", "connect", "parent-1", T, T + 600_000);
    flow.run("state-2", "sign_in", null, T, T + 600_000);
    expect(() => flow.run("state-3", "make_an_account", null, T, T + 600_000)).toThrow(/CHECK/);
    // A parent removed takes their Google account and the Connect Google they started.
    db.prepare("DELETE FROM parents WHERE id = 'parent-1'").run();
    expect(db.prepare("SELECT COUNT(*) AS n FROM google_accounts").get()).toEqual({ n: 0 });
    expect(db.prepare("SELECT state_hash FROM google_flows").all()).toEqual([{ state_hash: "state-2" }]);
  });
});

/** A database as version 19 left it: before families. */
function version19(): ServerDb {
  const db = new Database(":memory:");
  db.pragma("foreign_keys = ON");
  migrate(
    db,
    loadMigrations().filter((m) => m.version <= 19),
  );
  return db;
}

interface Reference {
  table: string;
  from: string;
  to: string | null;
}

const tableSql = (db: ServerDb) => db.prepare<[], { name: string; sql: string }>("SELECT name, sql FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all();
const columnNames = (db: ServerDb, table: string) => db.prepare<[string], { name: string }>("SELECT name FROM pragma_table_info(?)").all(table).map((c) => c.name);

/**
 * A row in every table, with every column filled: by the first choice its CHECK allows, else by its
 * type; a reference names the row it refers to (each table's tables first). `given` sets columns.
 */
function fillEveryTable(db: ServerDb, given: Record<string, Record<string, unknown>>): void {
  const tables = tableSql(db);
  const refs = (table: string) => db.prepare<[string], Reference>('SELECT "table", "from", "to" FROM pragma_foreign_key_list(?) ORDER BY id, seq').all(table);
  const order: typeof tables = [];
  const visit = (t: (typeof tables)[number], seen: Set<string>) => {
    if (order.includes(t) || seen.has(t.name)) return;
    seen.add(t.name);
    for (const r of refs(t.name)) {
      const target = tables.find((x) => x.name === r.table);
      if (target && target !== t) visit(target, seen);
    }
    order.push(t);
  };
  for (const t of tables) visit(t, new Set());
  for (const { name: table, sql } of order) {
    const row: Record<string, unknown> = {};
    for (const c of db.prepare<[string], { name: string; type: string }>("SELECT name, type FROM pragma_table_info(?)").all(table)) {
      const choice =
        new RegExp(`\\b${c.name}\\s+IN\\s*\\(\\s*('[^']*'|-?\\d+)`).exec(sql)?.[1] ??
        new RegExp(`\\b${c.name}\\s+BETWEEN\\s+(-?\\d+)`).exec(sql)?.[1] ??
        new RegExp(`\\b${c.name}\\s*>=\\s*(-?\\d+)`).exec(sql)?.[1];
      if (choice !== undefined) row[c.name] = choice.startsWith("'") ? choice.slice(1, -1) : Number(choice);
      else row[c.name] = c.type === "INTEGER" ? T : c.type === "REAL" ? 1.5 : `${table}.${c.name}`;
    }
    for (const r of refs(table)) {
      const to = r.to ?? db.prepare<[string], { name: string }>("SELECT name FROM pragma_table_info(?) WHERE pk = 1").get(r.table)?.name;
      row[r.from] = r.table === table ? null : (db.prepare(`SELECT "${to}" AS v FROM "${r.table}" LIMIT 1`).get() as { v: unknown } | undefined)?.v;
    }
    Object.assign(row, given[table]);
    const names = Object.keys(row);
    db.prepare(`INSERT INTO "${table}" (${names.map((n) => `"${n}"`).join(", ")}) VALUES (${names.map(() => "?").join(", ")})`).run(...Object.values(row));
  }
}

/** Each table's rows, as text, with only these columns (each table's own, by default). */
function contents(db: ServerDb, columns: Record<string, string[]> = {}): Record<string, string[]> {
  return Object.fromEntries(
    tableSql(db).map(({ name }) => {
      const cols = columns[name] ?? columnNames(db, name);
      const rows = db.prepare(`SELECT ${cols.map((c) => `"${c}"`).join(", ")} FROM "${name}"`).all();
      return [name, rows.map((r) => JSON.stringify(r)).sort()];
    }),
  );
}

/** The settings that are a family's (020 moves them to family_settings); the rest are the operator's. */
const FAMILY_KEYS = ["timezone", "ai_scopes", "digest_sent"];

describe("migration 20 (families)", () => {
  it("puts every row of a server from before families in its one family, the operator's own, each row as it was", () => {
    const db = version19();
    // Every table has a row: the server's parent, phone, apps, rules, caregiver, AI connection, backups…
    const nextStage = (db.prepare("SELECT COALESCE(MAX(number), 0) + 1 AS n FROM stages").get() as { n: number }).n;
    fillEveryTable(db, {
      parents: { created_at: T - 1000 },
      stages: { id: "stage-1", number: nextStage },
      requests: { kind: "help" },
      call_records: { number: null },
    });
    const setting = db.prepare("INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value");
    setting.run("timezone", '"America/New_York"');
    setting.run("ai_scopes", '{"apps":true}');
    setting.run("digest_sent", '"2026-11-15"');
    setting.run("vapid", '{"jwk":{}}');
    const before = contents(db);
    const columns = Object.fromEntries(Object.keys(before).map((t) => [t, columnNames(db, t)]));
    const empty = Object.entries(before).filter(([, rows]) => rows.length === 0);
    expect(empty).toEqual([]);

    migrate(db);
    expect(db.pragma("user_version", { simple: true })).toBe(loadMigrations().at(-1)?.version);
    // One family, the operator's own, begun when its first parent was made.
    const families = db.prepare("SELECT id, created_at, how, operator, disabled_at FROM families").all() as { id: string }[];
    expect(families).toEqual([{ id: expect.stringMatching(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/), created_at: T - 1000, how: "before_families", operator: 1, disabled_at: null }]);
    const family = families[0]?.id;
    // Every row is in it, as it was; the family's settings are its own, and the operator's stay the server's.
    const now = contents(db, columns);
    const after = Object.fromEntries(Object.keys(before).map((t) => [t, now[t]]));
    const settings = (rows: string[] | undefined, family: boolean) => (rows ?? []).filter((r) => FAMILY_KEYS.includes((JSON.parse(r) as { key: string }).key) === family);
    expect(after.settings).toEqual(settings(before.settings, false));
    expect({ ...after, settings: [] }).toEqual({ ...before, settings: [] });
    expect(db.prepare("SELECT family_id, key, value FROM family_settings ORDER BY key").all()).toEqual([
      { family_id: family, key: "ai_scopes", value: '{"apps":true}' },
      { family_id: family, key: "digest_sent", value: '"2026-11-15"' },
      { family_id: family, key: "timezone", value: '"America/New_York"' },
    ]);
    for (const { name } of tableSql(db)) {
      if (!columnNames(db, name).includes("family_id")) continue;
      expect(db.prepare(`SELECT COUNT(*) AS n FROM "${name}" WHERE family_id IS NOT ?`).get(family), name).toEqual({ n: 0 });
    }
    expect(db.pragma("foreign_key_check")).toEqual([]);
    expect(db.pragma("integrity_check", { simple: true })).toBe("ok");
  });

  it("gives a new, empty database no family and no stage: the setup link or a sign-up makes the first, with its own Off belay", () => {
    const db = version19();
    db.prepare("INSERT INTO settings (key, value) VALUES ('timezone', '\"Europe/Paris\"'), ('vapid', '{\"jwk\":{}}')").run();
    migrate(db);
    expect(db.prepare("SELECT COUNT(*) AS n FROM families").get()).toEqual({ n: 0 });
    expect(db.prepare("SELECT COUNT(*) AS n FROM stages").get()).toEqual({ n: 0 });
    expect(db.prepare("SELECT COUNT(*) AS n FROM family_settings").get()).toEqual({ n: 0 });
    expect(db.prepare("SELECT key FROM settings").all()).toEqual([{ key: "vapid" }]);
    const first = createFamily(db, T, "setup", { operator: true });
    expect(db.prepare("SELECT family_id, id, number, off_belay FROM stages").all()).toEqual([{ family_id: first.familyId, id: "off-belay", number: 1, off_belay: 1 }]);
  });
});

describe("the migrations", () => {
  it("are numbered once each: two with one number are refused, as parallel work merged would make them", () => {
    const versions = loadMigrations().map((m) => m.version);
    expect(new Set(versions).size).toBe(versions.length);
    const m = (version: number, name: string) => ({ version, name, sql: "" });
    expect(inOrder([m(2, "b"), m(1, "a")]).map((x) => x.name)).toEqual(["a", "b"]);
    expect(() => inOrder([m(8, "off_belay"), m(9, "one_side"), m(9, "other_side")])).toThrow(
      "Two migrations are number 9 (one_side and other_side): give the newer one the next free number.",
    );
  });
});
