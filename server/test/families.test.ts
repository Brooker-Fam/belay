/**
 * One server, many families, each walled off (docs/design/hosted-belay.md). Made-up names only.
 *
 * Structurally: every table is a family's (its family_id cascades from its family's row) or the
 * server operator's; a row names only rows of its own family (migration 020's triggers, as a row is
 * written and as it changes); every statement in src that names a family's table holds it to its
 * family (a check of the source, below); and a family's handle refuses a statement without @family.
 *
 * By walking: every page and form (Belay's chat's among them), the caregiver pages, every MCP tool
 * and prompt, OAuth and the device API, as each of two families, given the other family's ids (its
 * phone's, request's, proposal's, command's, caregiver's, stage's, contact's, place's, text
 * alert's, AI connection's, browser's, parent's, chat conversation's): each answers exactly as it does for ids
 * no family has, shows nothing of the other family, and changes none of its rows. Twin servers,
 * built alike, make the comparison: one is given the other family's ids, its twin made-up ids of
 * the same shape.
 *
 * And a family the operator turned off, and one deleted.
 */
import { createECDH, createHash, randomBytes, randomUUID } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import ts from "typescript";
import { describe, expect, it, vi } from "vitest";
import { createCareSession } from "../src/auth/caregivers.js";
import { DEFAULT_CHAT_MODEL } from "../src/chat/prices.js";
import { addMessage, giveConsent, newThread } from "../src/chat/store.js";
import { CHAT_BUDGET_DEFAULTS } from "../src/config.js";
import { createInvite, createParent, createSession } from "../src/auth/parents.js";
import { pkceChallenge } from "../src/crypto.js";
import { type DB, type ServerDb, familyDb, openDatabase } from "../src/db.js";
import { createEnrollmentCode } from "../src/device/enroll.js";
import { saveContact, setCalls } from "../src/family/calls/changes.js";
import { addCaregiver } from "../src/family/caregivers/changes.js";
import { savePlace, setLocation } from "../src/family/location/changes.js";
import { setTexts } from "../src/family/texts/changes.js";
import { lockPhone, policyVersion } from "../src/family/policy.js";
import { createProposal } from "../src/family/proposals.js";
import { saveStage, setPhoneRules } from "../src/family/screentime/changes.js";
import { NO_RULES } from "../src/family/screentime/rules.js";
import { createPersonalToken, listGrants } from "../src/oauth/store.js";
import { saveSubscription } from "../src/push.js";
import { AI_SCOPES, type AiScope, updateSettings } from "../src/settings.js";
import { FAMILY_OFF, createFamily, deleteFamily, familyOf, setFamilyDisabled } from "../src/tenancy.js";
import { ORIGIN, PASSWORD, T0, device, deviceCall, pkg, post, snapshot, testServer, type TestServer } from "./helpers.js";

const MCP = `${ORIGIN}/mcp`;
const DAY = 86_400_000;
const CLAUDE_METADATA = "https://claude.ai/oauth/mcp-oauth-client-metadata";
const CLAUDE_CALLBACK = "https://claude.ai/api/mcp/auth_callback";
const VERIFIER = "v".repeat(50);
/** Every AI category on, so each tool has something to show, and to refuse. */
const ALL_SCOPES = Object.fromEntries(Object.keys(AI_SCOPES).map((key) => [key, true])) as Record<AiScope, boolean>;

/** The operator's tables: the server's own, holding no family's rows (docs/design/hosted-belay.md). */
const OPERATOR_TABLES = ["backup_checks", "backups", "chat_spend", "db_sizes", "families", "google_flows", "oauth_clients", "settings", "signup_links"];

const tablesOf = (server: ServerDb) =>
  server
    .prepare<[], { name: string }>("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name")
    .all()
    .map((r) => r.name);
const familyTables = (server: ServerDb) => tablesOf(server).filter((t) => !OPERATOR_TABLES.includes(t));
const columnsOf = (server: ServerDb, table: string) => server.prepare<[string], { name: string; notnull: number }>('SELECT name, "notnull" FROM pragma_table_info(?)').all(table);

interface ForeignKey {
  id: number;
  from: string;
  table: string;
  to: string;
  on_delete: string;
}
const foreignKeys = (server: ServerDb, table: string) =>
  server.prepare<[string], ForeignKey>('SELECT id, "from", "table", "to", on_delete FROM pragma_foreign_key_list(?) ORDER BY id, seq').all(table);

/** A family table's references to another family table's rows, each its columns: those without family_id in them, which the triggers check. */
function references(server: ServerDb, table: string): string[][] {
  const family = new Set(familyTables(server));
  const byKey = new Map<number, ForeignKey[]>();
  for (const k of foreignKeys(server, table)) byKey.set(k.id, [...(byKey.get(k.id) ?? []), k]);
  return [...byKey.values()].filter((ks) => family.has(ks[0]?.table ?? "") && !ks.some((k) => k.from === "family_id")).map((ks) => ks.map((k) => k.from));
}

const triggerSql = (server: ServerDb, name: string) =>
  server.prepare<[string], { sql: string }>("SELECT sql FROM sqlite_master WHERE type = 'trigger' AND name = ?").get(name)?.sql;

/** Every row a family has, in every table, as text: what must stay as it was. */
function rowsOf(server: ServerDb, familyId: string): Record<string, string[]> {
  return Object.fromEntries(
    familyTables(server).map((t) => [
      t,
      server
        .prepare(`SELECT * FROM ${t} WHERE family_id = ?`)
        .all(familyId)
        .map((r) => JSON.stringify(r))
        .sort(),
    ]),
  );
}

// ── Structure ───────────────────────────────────────────────────────────

describe("every table is a family's or the server's", () => {
  it("each family table's family_id is never empty and goes with its family; the operator's tables have none", () => {
    const server = openDatabase(":memory:");
    expect(tablesOf(server)).toEqual(expect.arrayContaining(OPERATOR_TABLES));
    for (const t of OPERATOR_TABLES) expect(columnsOf(server, t).map((c) => c.name), t).not.toContain("family_id");
    const family = familyTables(server);
    expect(family.length).toBeGreaterThan(50);
    for (const t of family) {
      expect(columnsOf(server, t).find((c) => c.name === "family_id")?.notnull, `${t}.family_id`).toBe(1);
      expect(
        foreignKeys(server, t).some((k) => k.from === "family_id" && k.table === "families" && k.to === "id" && k.on_delete === "CASCADE"),
        `${t}.family_id REFERENCES families(id) ON DELETE CASCADE`,
      ).toBe(true);
    }
  });

  it("a row names only rows of its own family: a trigger checks every reference, as a row is written and as it changes", () => {
    const server = openDatabase(":memory:");
    for (const t of familyTables(server)) {
      const refs = references(server, t);
      const insert = triggerSql(server, `${t}_family`) ?? "";
      const update = triggerSql(server, `${t}_family_update`) ?? "";
      // A row never moves to another family.
      expect(update, `${t}_family_update`).toContain("NEW.family_id IS NOT OLD.family_id");
      const updateOf = /BEFORE UPDATE OF ([^]*?) ON /.exec(update)?.[1]?.split(", ") ?? [];
      expect(updateOf, t).toContain("family_id");
      for (const column of refs.flat()) {
        expect(insert, `${t}_family checks ${column}`).toMatch(new RegExp(`NEW\\.${column}\\b`));
        expect(update, `${t}_family_update checks ${column}`).toMatch(new RegExp(`NEW\\.${column}\\b`));
        expect(updateOf, `${t}_family_update runs when ${column} changes`).toContain(column);
      }
      if (refs.length === 0) expect(insert, `${t} names no other row`).toBe("");
    }
  });

  it("refuses a row naming another family's phone, parent or caregiver, and a row moved to another family", async () => {
    const server = openDatabase(":memory:");
    const a = createFamily(server, T0, "setup", { operator: true });
    const b = createFamily(server, T0, "signup");
    const robin = await createParent(a, T0, { name: "Robin", username: "robin", password: PASSWORD });
    const kit = await createParent(b, T0, { name: "Kit", username: "kit", password: PASSWORD });
    const phoneOf = (db: DB, id: string) => db.prepare("INSERT INTO devices (family_id, id, name, token_hash, enrolled_at) VALUES (@family, ?, ?, ?, ?)").run(id, `Phone ${id}`, `hash-${id}`, T0);
    phoneOf(a, "phone-a");
    phoneOf(b, "phone-b");
    const refused = /stays in its family, and names only its family's rows/;
    // Written through B's own handle, naming A's rows.
    expect(() => b.prepare("INSERT INTO policies (family_id, device_id, version, changed_at) VALUES (@family, ?, 1, ?)").run("phone-a", T0)).toThrow(refused);
    expect(() => createSession(b, T0, robin.id)).toThrow(refused);
    b.prepare("INSERT INTO requests (family_id, device_id, id, kind, asked_at, received_at, updated_at) VALUES (@family, 'phone-b', 'request-0001', 'help', ?, ?, ?)").run(T0, T0, T0);
    expect(() => b.prepare("UPDATE requests SET seen_by = ? WHERE requests.family_id = @family AND id = 'request-0001'").run(robin.id)).toThrow(refused);
    b.prepare("UPDATE requests SET seen_by = ? WHERE requests.family_id = @family AND id = 'request-0001'").run(kit.id);
    // Moved, by any statement at all.
    expect(() => server.prepare("UPDATE devices SET family_id = ? WHERE id = 'phone-b'").run(a.familyId)).toThrow(refused);
    expect(() => server.prepare("UPDATE requests SET family_id = ?").run(a.familyId)).toThrow(refused);
    // A parent removed leaves the rows that named them, as before.
    b.prepare("DELETE FROM parents WHERE parents.family_id = @family AND id = ?").run(kit.id);
    expect(b.prepare("SELECT seen_by FROM requests WHERE requests.family_id = @family").all()).toEqual([{ seen_by: null }]);
    expect(server.pragma("foreign_key_check")).toEqual([]);
  });
});

describe("a family's handle", () => {
  it("runs only statements that filter by @family, always for its own family, and never hands out the whole database", () => {
    const server = openDatabase(":memory:");
    const a = createFamily(server, T0, "setup", { operator: true });
    const b = createFamily(server, T0, "signup");
    expect(() => a.prepare("SELECT * FROM devices")).toThrow("A family's statement must filter by @family: SELECT * FROM devices");
    expect(() => a.prepare("SELECT * FROM devices WHERE family_id = @familyx")).toThrow(/must filter by @family/);
    const stages = a.prepare<[{ family?: string }?], { family_id: string; id: string }>("SELECT family_id, id FROM stages WHERE stages.family_id = @family");
    // Its own family's, whatever family a caller names.
    expect(stages.all()).toEqual([{ family_id: a.familyId, id: "off-belay" }]);
    expect(stages.all({ family: b.familyId })).toEqual([{ family_id: a.familyId, id: "off-belay" }]);
    expect(stages.pluck().all()).toEqual([a.familyId]);
    expect(() => Reflect.get(stages, "bind")).toThrow("A family's statement has no bind");
    expect(() => Reflect.get(stages, "database")).toThrow("A family's statement has no database");
    expect(Object.isFrozen(a)).toBe(true);
    expect(() => familyDb(server, "")).toThrow("No family");
  });
});

// ── The source: every statement holds a family table to its family ──────

const SRC = fileURLToPath(new URL("../src/", import.meta.url));

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? sourceFiles(join(dir, e.name)) : /\.tsx?$/.test(e.name) ? [join(dir, e.name)] : []));
}

/** Whether a string is what a `prepare(...)` call is given: a whole statement, not a part of one. */
const prepared = (node: ts.Node) =>
  ts.isCallExpression(node.parent) && node.parent.arguments[0] === node && ts.isPropertyAccessExpression(node.parent.expression) && node.parent.expression.name.text === "prepare";

/**
 * Every string in a file that may hold SQL (its keywords are in capitals, by the code's custom),
 * with its line and whether it's a whole statement. A template's ${...} is \u0001.
 */
function sqlStrings(path: string): { line: number; sql: string; whole: boolean }[] {
  const file = ts.createSourceFile(path, readFileSync(path, "utf8"), ts.ScriptTarget.Latest, true, path.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const out: { line: number; sql: string; whole: boolean }[] = [];
  const visit = (node: ts.Node): void => {
    let sql: string | null = null;
    if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) sql = node.text;
    else if (ts.isTemplateExpression(node)) sql = node.head.text + node.templateSpans.map((s) => `\u0001${s.literal.text}`).join("");
    if (sql !== null && /\b(SELECT|INSERT|UPDATE|DELETE|WHERE)\b/.test(sql)) out.push({ line: file.getLineAndCharacterOfPosition(node.getStart(file)).line + 1, sql, whole: prepared(node) });
    if (sql === null || ts.isTemplateExpression(node)) ts.forEachChild(node, visit);
  };
  visit(file);
  return out;
}

const IDENT = "[a-z_][a-z0-9_]*";

/**
 * The family tables a statement names without holding them to the family: each is held by
 * `alias.family_id = @family` (a lone table by `family_id = @family`), or by a join on family_id
 * to one that is; a row is written with family_id first, as @family. A part of a statement, put
 * together with the rest elsewhere ("SELECT ... FROM devices d LEFT JOIN policies p ON p.family_id
 * = d.family_id ...", whose user adds "WHERE d.family_id = @family"), without @family of its own,
 * holds each table to its first one's family; the handle refuses the whole without @family.
 */
function unheld(sql: string, family: Set<string>, whole: boolean): string[] {
  const refs: { table: string; alias: string; insert: boolean }[] = [];
  // A fragment that goes after FROM elsewhere: "apps AS a WHERE ...".
  const [, table, alias] = new RegExp(`^\\s*(${IDENT})(?:\\s+(?:AS\\s+)?(${IDENT}))?\\s+WHERE\\b`).exec(sql) ?? [];
  if (table && family.has(table)) refs.push({ table, alias: alias ?? table, insert: false });
  for (const [, keyword, table, alias] of sql.matchAll(new RegExp(`\\b(FROM|JOIN|INTO|UPDATE)\\s+(${IDENT})(?:\\s+(?:AS\\s+)?(${IDENT}))?`, "g"))) {
    if (table && family.has(table)) refs.push({ table, alias: alias ?? table, insert: keyword === "INTO" });
  }
  const reads = refs.filter((r) => !r.insert);
  const held = new Set([...sql.matchAll(new RegExp(`\\b(${IDENT})\\.family_id\\s*=\\s*@family\\b`, "g"))].map((m) => m[1] ?? ""));
  if (reads.length === 1 && reads[0] && /(^|[^.\w])family_id\s*=\s*@family\b/.test(sql)) held.add(reads[0].alias);
  if (!whole && !/@family\b/.test(sql) && reads[0]) held.add(reads[0].alias);
  const joins = [...sql.matchAll(new RegExp(`\\b(${IDENT})\\.family_id\\s*=\\s*(${IDENT})\\.family_id\\b`, "g"))];
  for (let grew = true; grew; ) {
    grew = false;
    for (const [, x = "", y = ""] of joins) {
      if (held.has(x) !== held.has(y)) {
        held.add(x);
        held.add(y);
        grew = true;
      }
    }
  }
  return refs.flatMap((r) =>
    (r.insert ? new RegExp(`\\bINTO\\s+${r.table}\\s*\\(\\s*family_id\\b[^)]*\\)\\s*VALUES\\s*\\(\\s*@family\\b`).test(sql) : held.has(r.alias)) ? [] : [r.table],
  );
}

/**
 * Statements that read every family's rows on purpose: the server's own work, which shows no
 * family's data to another. (tenancy.ts is the other place: it finds a request's family from the
 * secret it carries, and makes, lists and deletes families.)
 */
const SERVER_WIDE: Record<string, { tables: string[]; why: string }> = {
  "maintenance.ts": { tables: ["oauth_grants"], why: "the hourly clean-up removes registered AI clients no family's connection uses" },
  "oauth/clients.ts": { tables: ["oauth_grants"], why: "the cap on registered AI clients keeps those a connection uses" },
  "ops/health.ts": { tables: ["devices", "parents"], why: "the server's health: how far its clock is from the phones' (a number), and since when it has data" },
  "ops/verify.ts": { tables: ["app_events", "audit_log", "devices", "snapshots"], why: "a backup's newest moment, to check a restored copy is whole" },
};

describe("every statement in the server's code", () => {
  it("holds each family table it names to the family: by @family, or a join on family_id to one that is", () => {
    const family = new Set(familyTables(openDatabase(":memory:")));
    const found: string[] = [];
    const serverWide = new Map<string, Set<string>>();
    let statements = 0;
    for (const path of sourceFiles(SRC)) {
      const file = relative(SRC, path).replaceAll("\\", "/");
      if (file === "tenancy.ts") continue;
      for (const { line, sql, whole } of sqlStrings(path)) {
        statements++;
        for (const table of unheld(sql, family, whole)) {
          if (SERVER_WIDE[file]?.tables.includes(table)) serverWide.set(file, (serverWide.get(file) ?? new Set()).add(table));
          else found.push(`${file}:${line}: ${table} in ${sql.replace(/\s+/g, " ").slice(0, 160)}`);
        }
      }
    }
    expect(found).toEqual([]);
    expect(statements).toBeGreaterThan(400);
    // Each server-wide read is still there (else take it off the list).
    expect(Object.fromEntries([...serverWide].map(([file, tables]) => [file, [...tables].sort()]))).toEqual(
      Object.fromEntries(Object.entries(SERVER_WIDE).map(([file, { tables }]) => [file, [...tables].sort()])),
    );
  });

  it("the check finds a table left unheld, in a join, a subquery or a fragment", () => {
    const family = new Set(["devices", "policies", "apps"]);
    expect(unheld("SELECT * FROM devices WHERE devices.family_id = @family AND id = ?", family, true)).toEqual([]);
    expect(unheld("SELECT * FROM devices WHERE family_id = @family", family, true)).toEqual([]);
    expect(unheld("SELECT * FROM devices d JOIN policies p ON p.family_id = d.family_id AND p.device_id = d.id WHERE d.family_id = @family", family, true)).toEqual([]);
    expect(unheld("SELECT * FROM devices d JOIN policies p ON p.device_id = d.id WHERE d.family_id = @family", family, true)).toEqual(["policies"]);
    expect(unheld("SELECT * FROM devices d WHERE d.family_id = @family AND d.id IN (SELECT device_id FROM policies WHERE paused = 1)", family, true)).toEqual(["policies"]);
    // A part of a statement, for a statement put together elsewhere: its tables joined to its first one.
    expect(unheld("SELECT * FROM devices d JOIN policies p ON p.family_id = d.family_id", family, false)).toEqual([]);
    expect(unheld("SELECT * FROM devices d JOIN policies p ON p.family_id = d.family_id", family, true)).toEqual(["devices", "policies"]);
    expect(unheld("apps AS a WHERE a.device_id = ? AND a.package IN (SELECT p.package FROM policies p WHERE p.family_id = a.family_id)", family, false)).toEqual([]);
    expect(unheld("apps AS a WHERE a.device_id = ? AND a.package IN (SELECT package FROM policies WHERE device_id = ?)", family, false)).toEqual(["policies"]);
    expect(unheld("apps AS a WHERE a.family_id = @family AND a.package IN (SELECT package FROM policies WHERE device_id = ?)", family, false)).toEqual(["policies"]);
    expect(unheld("INSERT INTO devices (family_id, id) VALUES (@family, ?)", family, true)).toEqual([]);
    expect(unheld("INSERT INTO devices (id, family_id) VALUES (?, @family)", family, true)).toEqual(["devices"]);
    expect(unheld("UPDATE policies SET paused = 1 WHERE device_id = ?", family, true)).toEqual(["policies"]);
    expect(unheld("DELETE FROM policies WHERE policies.family_id = @family AND device_id = ?", family, true)).toEqual([]);
  });
});

// ── Two families on one server ──────────────────────────────────────────

/** What a family's things are called: the ids another family is given in the walks below. */
interface Ids {
  device: string;
  phoneName: string;
  caregiver: string;
  proposal: string;
  grant: string;
  session: string;
  parent: string;
  push: string;
  stage: string;
  contact: string;
  place: string;
  command: string;
  request: string;
  package: string;
  sha256: string;
  item: string;
  /** A conversation in Belay's chat. */
  thread: string;
  /** A text alert, as the family's phone named it (Phase 5's texts). */
  alert: string;
}

interface Family {
  /** In every name the family's data has: another family's answers never hold it. */
  mark: string;
  db: DB;
  token: string;
  aiToken: string;
  ids: Ids;
}

function pushKeys(endpoint: string) {
  const keys = createECDH("prime256v1");
  keys.generateKeys();
  return { endpoint, p256dh: keys.getPublicKey().toString("base64url"), auth: randomBytes(16).toString("base64url") };
}

/** A family with something of every kind: a parent, a phone with apps and requests, rules, a stage, a contact, a place, text alerts and counts, a caregiver, a proposal, a lock, an AI app, a browser, an invite, a version of Belay, a chat conversation. */
async function makeFamily(t: TestServer, db: DB, mark: string): Promise<Family> {
  const now = t.now();
  const lower = mark.toLowerCase();
  const parent = await createParent(db, now, { name: `${mark} Parent`, username: `${lower}parent`, password: PASSWORD });
  const who = { kind: "parent" as const, parentId: parent.id };
  const ctx = { db, now };
  const phoneName = `${mark}'s phone`;
  const { code } = createEnrollmentCode(db, now, { deviceName: phoneName, createdBy: parent.id });
  const enrolled = await post(t, "/api/v1/enroll", { code, device: device() });
  expect(enrolled.status).toBe(200);
  const { token, device_id: deviceId } = (await enrolled.json()) as { token: string; device_id: string };
  const app = `com.example.${lower}`;
  expect((await deviceCall(t, token, "inventory", snapshot([pkg(app, { label: `${mark} Quest` }), pkg("com.example.blocks", { label: "Block Party" })], T0))).status).toBe(200);
  const request = `request-${lower}`;
  const requests = [
    // The same id in both families: a phone's ids are its own.
    { id: "request-0001", kind: "help", reason: `${mark} missed the bus`, asked_at: T0 },
    { id: request, kind: "app", package: app, label: `${mark} Quest`, reason: `${mark} wants it`, asked_at: T0 },
  ];
  expect((await deviceCall(t, token, "requests", { requests })).status).toBe(200);
  const item = `l-${lower}`;
  const rules = { ...NO_RULES, limits: [{ id: item, name: `${mark} limit`, packages: [app], minutes: 60, by_day: null }] };
  setPhoneRules(ctx, deviceId, rules, who);
  // Location, calls and texts on, and every AI category: each page and tool has something to show, and to refuse.
  setLocation(ctx, deviceId, { mode: "periodic", everyMinutes: 15 }, who);
  setCalls(ctx, deviceId, { enabled: true, mode: "contacts", log: true }, who);
  setTexts(ctx, deviceId, { enabled: true, tier: 3 }, who);
  updateSettings(db, { aiScopes: ALL_SCOPES });
  const { stage } = saveStage(ctx, null, { name: `${mark} stage`, how: null, rules }, who);
  const contact = saveContact(ctx, deviceId, { name: `${mark} Pal`, numbers: ["+12025550123"], calls: true, texts: true, parent: false }, who).result.contact.id;
  const place = savePlace(ctx, deviceId, { name: `${mark} Park`, lat: 40.1, lng: -73.2, radiusM: 100, notify: ["arrive"] }, who).result.place.id;
  // Ids differ between the families, so a page given the other family's alert finds none of its own.
  const alert = `text-${lower}-0001`;
  const texts = {
    alerts: [
      { id: alert, at: T0, category: "meet_up", severity: "concern", direction: "in", number: "+12025550144", rules_version: 1, line: `${mark} made-up test words: wanna meet up?` },
      { id: `text-${lower}-0002`, at: T0 + 60_000, category: "secrecy", severity: "concern", direction: "in", contact_id: contact, rules_version: 1, line: `${mark} made-up test words: our secret` },
    ],
    stats: [
      { day: "2026-11-16", contact_id: contact, sent: 3, received: 4 },
      { day: "2026-11-16", number: "+12025550144", sent: 1, received: 2 },
    ],
  };
  expect((await deviceCall(t, token, "texts", texts)).status).toBe(200);
  const { caregiver } = addCaregiver(ctx, { name: `${mark} Nana`, phones: [deviceId], can: { status: true, pause: true, help: true, locate: true }, endsAt: now + 2 * DAY }, who);
  const proposal = createProposal(db, now, deviceId, { kind: "resume" }, `${mark} finished homework`, { parentId: parent.id, clientName: "Claude" }).proposal.id;
  const command = lockPhone(ctx, deviceId, { minutes: 30, note: `${mark} dinner` }, who).result.command;
  const ai = createPersonalToken(db, now, parent.id, "Claude", MCP);
  const push = saveSubscription(db, now, parent.id, pushKeys(`https://fcm.googleapis.com/fcm/send/${lower}`), "Chrome on Android").id;
  const session = createSession(db, now, parent.id, "Firefox on Linux").id;
  createInvite(db, now, parent.id);
  createEnrollmentCode(db, now, { deviceName: `${mark}'s tablet`, createdBy: parent.id });
  const sha256 = createHash("sha256").update(mark).digest("hex");
  db.prepare("INSERT INTO agent_files (family_id, sha256, size, version_code, version_name, added_at, added_by) VALUES (@family, ?, ?, ?, ?, ?, ?)").run(sha256, 1000, 9, "0.9", now, parent.id);
  giveConsent(db, now, parent.id);
  const thread = newThread(db, now, parent.id);
  addMessage(db, now, thread, { role: "parent", text: `${mark} asked about bedtime` });
  addMessage(db, now, thread, { role: "belay", text: `${mark} could charge the phone outside the bedroom.` });
  return {
    mark,
    db,
    token,
    aiToken: ai.token,
    ids: { device: deviceId, phoneName, caregiver: caregiver.id, proposal, grant: ai.grantId, session, parent: parent.id, push, stage: stage.id, contact, place, command, request, package: app, sha256, item, thread, alert },
  };
}

/** Claude's client metadata for OAuth; anything else (a browser's push service, the chat's AI Gateway) takes the notice and answers nothing more. */
function quietFetch() {
  return vi.fn((url: string | URL | Request) => {
    const href = url instanceof Request ? url.url : url.toString();
    if (href !== CLAUDE_METADATA) return Promise.resolve(new Response(null, { status: 201 }));
    const body = { client_id: CLAUDE_METADATA, client_name: "Claude", redirect_uris: [CLAUDE_CALLBACK], grant_types: ["authorization_code", "refresh_token"], response_types: ["code"], token_endpoint_auth_method: "none" };
    return Promise.resolve(new Response(JSON.stringify(body), { headers: { "content-type": "application/json", "cache-control": "max-age=300" } }));
  });
}

/** A made-up key, shaped like one: the chat is on, so its pages are walked too. */
const CHAT = { apiKey: "vck_madeup_7Qx2Lm9Pz4Rt6Wy8Bv3Nc5Df", model: DEFAULT_CHAT_MODEL, budgets: { ...CHAT_BUDGET_DEFAULTS } };

/** A server with two families: the operator's own (Quill) and one that signed up (Kestrel). */
async function twoFamilies() {
  const t = testServer({ config: { chat: CHAT }, fetch: quietFetch() as unknown as typeof fetch });
  const quill = await makeFamily(t, t.db, "Quill");
  const kestrel = await makeFamily(t, createFamily(t.deps.server, t.now(), "signup"), "Kestrel");
  return { t, quill, kestrel };
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const shift = (text: string) =>
  text.replace(/[a-z]/g, (c) => String.fromCharCode(((c.charCodeAt(0) - 97 + 7) % 26) + 97)).replace(/[A-Z]/g, (c) => String.fromCharCode(((c.charCodeAt(0) - 65 + 7) % 26) + 65)).replace(/[0-9]/g, (c) => String((Number(c) + 3) % 10));

/** An id of the same shape that no family has: a UUID for a UUID, the same prefix with other letters for the rest. */
function madeUpLike(id: string): string {
  if (UUID.test(id)) return randomUUID();
  if (/^[0-9a-f]{64}$/.test(id)) return randomBytes(32).toString("hex");
  const [, prefix = "", rest = id] = /^(com\.example\.|request-|[a-z]-)?(.*)$/s.exec(id) ?? [];
  return prefix + shift(rest);
}

function madeUp(ids: Ids): Ids {
  return Object.fromEntries(Object.entries(ids).map(([k, v]) => [k, madeUpLike(v)])) as unknown as Ids;
}

/**
 * An answer's text with every family's ids in it as placeholders: the other family's (or the
 * made-up ones in their place) as <other.key>, the viewer's own as <own.key>, and any other id or
 * token as its kind, so twin servers' answers compare.
 */
function placeholders(text: string, own: Ids, other: Ids): string {
  const pairs = [
    ...Object.entries(other).map(([k, v]) => [v, `<other.${k}>`] as const),
    ...Object.entries(own).map(([k, v]) => [v, `<own.${k}>`] as const),
  ].sort((x, y) => y[0].length - x[0].length);
  let out = text;
  for (const [value, name] of pairs) out = out.replaceAll(value, name).replaceAll(encodeURIComponent(value), name);
  return out
    .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g, "<uuid>")
    .replace(/\b[a-z]-[A-Za-z0-9_-]{12}(?![A-Za-z0-9_-])/g, "<rule id>")
    .replace(/[A-Za-z0-9_-]{43}/g, "<token>");
}

/** The two servers of a walk: alike, but one is given the other family's ids, its twin made-up ones. */
async function twins() {
  const real = await twoFamilies();
  const twin = await twoFamilies();
  return [
    { ...real, given: (other: Family) => other.ids },
    { ...twin, given: (other: Family) => madeUp(other.ids) },
  ] as const;
}

type Server = Awaited<ReturnType<typeof twins>>[number];

/** Both ways: the family that signed up given the operator's family's ids, then the other way round. */
const WAYS = [
  { viewer: "kestrel", other: "quill" },
  { viewer: "quill", other: "kestrel" },
] as const;

// ── Pages, forms and the caregiver pages ────────────────────────────────

/** Routes a step ends or deletes something of the viewer's own: walked last, the phone's deletion last of all. */
const LAST = /\/(delete|disconnect|remove|end|logout|revoke|unprotect|withdraw|cancel|sign-out[a-z-]*)$/;

function pageRoutes(t: TestServer): { method: string; path: string }[] {
  const routes = [
    ...new Map(
      t.app.routes
        .filter((r) => !r.path.includes("*") && !r.path.startsWith("/api/") && r.path !== "/mcp")
        .flatMap((r) => (r.method === "ALL" ? ["GET", "POST"] : [r.method]).map((method) => [`${method} ${r.path}`, { method, path: r.path }] as const)),
    ).values(),
  ];
  const rank = (path: string) => (/^\/care(\/|$)/.test(path) ? 0 : path === "/devices/:id/delete" ? 4 : path === "/devices/:id/disconnect" ? 3 : LAST.test(path) ? 2 : 1);
  return routes.sort((x, y) => rank(x.path) - rank(y.path));
}

/** A route's path with its parameters: a phone, caregiver or stage from `top` (the viewer's own, or as `ids`), the rest from `ids`. */
function fill(path: string, top: Ids, ids: Ids): string {
  return path
    .replace(/^\/caregivers\/:id/, `/caregivers/${top.caregiver}`)
    .replace(/^\/proposals\/:id/, `/proposals/${ids.proposal}`)
    .replace(/^\/settings\/ai\/:id/, `/settings/ai/${ids.grant}`)
    .replace(/^\/settings\/browsers\/:id/, `/settings/browsers/${ids.session}`)
    .replace(/^\/settings\/parents\/:id/, `/settings/parents/${ids.parent}`)
    .replace(/^\/settings\/push\/:id/, `/settings/push/${ids.push}`)
    .replace(/^\/(devices|care\/phones)\/:id/, (_m, base: string) => `/${base}/${top.device}`)
    .replace(/^\/chat$/, `/chat?thread=${top.thread}`)
    .replace(/:sid\b/, top.stage)
    .replace(/:requestId\b/, ids.request)
    .replace(/:package\b/, encodeURIComponent(ids.package))
    .replace(/:sha256\b/, ids.sha256)
    .replace(/:command\b/, ids.command)
    .replace(/:cid\b/, ids.contact)
    .replace(/:pid\b/, ids.place)
    .replace(/:item\b/, ids.item)
    .replace(/:aid\b/, ids.alert)
    .replace(/:token\b/, "x".repeat(43))
    .replace(/:category\b/, "location")
    .replace(/:[A-Za-z]+(\{[^}]*\})?/g, "x");
}

interface Answer {
  status: number;
  location: string | null;
  text: string;
}

/** Every page and form, as the viewer's parent (or caregiver, under /care), with the other family's ids in the path and the form. */
async function walkPages(s: Server, viewer: Family, other: Family): Promise<Map<string, Answer>> {
  const ids = s.given(other);
  const answers = new Map<string, Answer>();
  let n = 0;
  for (const { method, path } of pageRoutes(s.t)) {
    const paths = new Set([fill(path, ids, ids), fill(path, viewer.ids, ids)]);
    for (const [i, concrete] of [...paths].entries()) {
      n++;
      const care = /^\/care(\/|$)/.test(concrete);
      const signedIn = care ? createCareSession(viewer.db, s.t.now(), viewer.ids.caregiver) : createSession(viewer.db, s.t.now(), viewer.ids.parent);
      const headers: Record<string, string> = {
        "x-forwarded-for": `198.51.100.${n % 250}`,
        origin: ORIGIN,
        cookie: care ? `__Host-belay_care=${signedIn.cookie}` : `__Host-belay=${signedIn.cookie}`,
      };
      let res: Response;
      if (method === "GET") res = await s.t.app.request(concrete, { headers });
      else {
        const form = new URLSearchParams({ _csrf: signedIn.csrf, minutes: "30", lock: "1", name: `${viewer.mark} Coach`, can: "status", until: "2026-11-19T18:00" });
        for (const [k, v] of Object.entries({ answer: "approved", give: "15", id: ids.place, stage: ids.stage, package: ids.package, phone: ids.device, thread: ids.thread, text: "Is bedtime going well?" })) form.append(k, v);
        res = await s.t.app.request(concrete, { method, headers: { ...headers, "content-type": "application/x-www-form-urlencoded" }, body: form });
      }
      const location = res.headers.get("location");
      answers.set(`${method} ${path} ${i === 0 ? "theirs" : "in my own"}`, {
        status: res.status,
        location: location === null ? null : placeholders(location, viewer.ids, ids),
        text: await res.text(),
      });
    }
  }
  return answers;
}

describe("two families on one server: each page, form and caregiver page", () => {
  it("answers another family's ids exactly as ids no family has, shows nothing of it and changes none of its rows", { timeout: 300_000 }, async () => {
    const servers = await twins();
    for (const way of WAYS) {
      const results = [];
      for (const s of servers) {
        const viewer = s[way.viewer];
        const other = s[way.other];
        const before = rowsOf(s.t.deps.server, other.db.familyId);
        const answers = await walkPages(s, viewer, other);
        // None of the other family's rows changed, and nothing the viewer saw names it.
        expect(rowsOf(s.t.deps.server, other.db.familyId), `${way.viewer} walking ${way.other}'s ids`).toEqual(before);
        for (const [call, answer] of answers) {
          expect(answer.status, call).not.toBe(500);
          expect(answer.text.includes(other.mark), `${call} shows ${other.mark}`).toBe(false);
        }
        results.push(answers);
      }
      const [theirs, madeUpIds] = results;
      expect(theirs?.size).toBeGreaterThan(150);
      for (const [call, answer] of theirs ?? []) {
        const twin = madeUpIds?.get(call);
        expect({ status: answer.status, location: answer.location }, `${way.viewer}: ${call}`).toEqual({ status: twin?.status, location: twin?.location });
      }
    }
  });
});

/** The twin servers' answers to the same calls, word for word once each one's ids are placeholders. */
function sameAnswers(viewer: string, theirs: Map<string, string> | undefined, madeUpIds: Map<string, string> | undefined, atLeast: number) {
  expect(theirs?.size ?? 0).toBeGreaterThanOrEqual(atLeast);
  expect([...(theirs?.keys() ?? [])]).toEqual([...(madeUpIds?.keys() ?? [])]);
  for (const [call, answer] of theirs ?? []) expect(answer, `${viewer}: ${call}`).toBe(madeUpIds?.get(call));
}

// ── MCP: every tool and prompt ──────────────────────────────────────────

async function mcpClient(t: TestServer, token: string): Promise<Client> {
  const client = new Client({ name: "belay-test", version: "1.0.0" });
  await client.connect(
    new StreamableHTTPClientTransport(new URL(MCP), {
      fetch: (url, init) => Promise.resolve(t.app.request(String(url), init)),
      requestInit: { headers: { authorization: `Bearer ${token}` } },
    }),
  );
  return client;
}

/** What a tool takes besides the phone: the other family's app, where it names one. A tool not here takes only the phone. */
const TOOL_ARGS: Record<string, (ids: Ids) => Record<string, unknown>> = {
  get_installed_apps: (ids) => ({ query: ids.package }),
  get_app_changes: () => ({ include_system: true }),
  mark_apps_reviewed: (ids) => ({ packages: [ids.package] }),
  block_app: (ids) => ({ package: ids.package }),
  pause_phone: () => ({ minutes: 30 }),
  lock_phone: () => ({ minutes: 30 }),
  propose_change: (ids) => ({ change: { kind: "allow_app", package: ids.package }, reason: "They asked for it." }),
  change_screen_time: (ids) => ({ change: { limits: [{ packages: [ids.package], minutes: 60 }] }, reason: "A daily cap." }),
  change_calls: () => ({ change: { quiet: true }, reason: "Quiet at bedtime." }),
  change_wifi_only: (ids) => ({ change: { add: [ids.package] }, reason: "It uses most of the data plan." }),
  change_web_filter: () => ({ change: { block_sites: ["example.com"] }, reason: "A site the parent named." }),
  change_phone: (ids) => ({ change: { clear_before_install: [ids.package] }, reason: "It isn't on the phone." }),
  change_texts: () => ({ change: { on: true }, reason: "The parent asked." }),
  change_location: () => ({ change: { share: "on_demand" }, reason: "The parent asked." }),
  answer_request: (ids) => ({ request: ids.request, answer: "yes", words: null, reason: "The parent said yes." }),
  change_caregivers: (ids) => ({ action: "add", name: "Grandma", phones: [ids.phoneName, ids.device], may: ["status"], until: "2026-11-20T18:00", reason: "Visiting." }),
  change_family: () => ({ change: { silent_hours: 12 }, reason: "The parent asked." }),
  change_stages: (ids) => ({ action: "delete", stage: ids.stage, reason: "The parent asked." }),
  open_parent_page: () => ({ page: "hardening" }),
};

/** Every tool, given the other family's phone by its name and by its id, and the viewer's own phone with the other's app; every prompt alike. */
async function walkMcp(s: Server, viewer: Family, other: Family): Promise<Map<string, string>> {
  const ids = s.given(other);
  const said = (text: string) => placeholders(text, viewer.ids, ids);
  const answers = new Map<string, string>();
  const client = await mcpClient(s.t, viewer.aiToken);
  try {
    for (const tool of (await client.listTools()).tools) {
      const schema = tool.inputSchema as { properties?: Record<string, unknown>; required?: string[] };
      const extra = TOOL_ARGS[tool.name]?.(ids) ?? {};
      expect((schema.required ?? []).filter((k) => k !== "device" && !(k in extra)), `${tool.name}: say in TOOL_ARGS what it takes`).toEqual([]);
      const phones: [string, string | null][] =
        "device" in (schema.properties ?? {})
          ? [
              ["theirs", ids.phoneName],
              ["their id", ids.device],
              ["my own", viewer.ids.phoneName],
            ]
          : [["", null]];
      for (const [variant, phone] of phones) {
        const res = await client.callTool({ name: tool.name, arguments: { ...(phone === null ? {} : { device: phone }), ...extra } });
        const text = (res.content as { text?: string }[]).map((c) => c.text ?? "").join("\n");
        answers.set(`${tool.name} ${variant}`.trim(), `${res.isError === true ? "refused" : "answered"}: ${said(text)}`);
      }
    }
    for (const prompt of (await client.listPrompts()).prompts) {
      for (const [variant, phone] of [
        ["theirs", ids.phoneName],
        ["my own", viewer.ids.phoneName],
      ] as const) {
        const args = Object.fromEntries((prompt.arguments ?? []).map((a) => [a.name, a.name === "device" ? phone : a.name === "package" ? ids.package : "x"]));
        let answer: string;
        try {
          answer = `answered: ${said(JSON.stringify((await client.getPrompt({ name: prompt.name, arguments: args })).messages))}`;
        } catch (error) {
          answer = `refused: ${said(String(error))}`;
        }
        answers.set(`prompt ${prompt.name} ${variant}`, answer);
      }
    }
  } finally {
    await client.close();
  }
  return answers;
}

describe("two families on one server: MCP", () => {
  it("every tool and prompt answers another family's phone (by name or id) and app exactly as ones no family has, and changes nothing of it", { timeout: 300_000 }, async () => {
    const servers = await twins();
    for (const way of WAYS) {
      const results: Map<string, string>[] = [];
      for (const s of servers) {
        const viewer = s[way.viewer];
        const other = s[way.other];
        const before = rowsOf(s.t.deps.server, other.db.familyId);
        const answers = await walkMcp(s, viewer, other);
        expect(rowsOf(s.t.deps.server, other.db.familyId), `${way.viewer}'s AI app given ${way.other}'s phone and app`).toEqual(before);
        // What the AI app named is a placeholder now: nothing else an answer says is the other family's.
        for (const [call, answer] of answers) expect(answer.includes(other.mark), `${call} says ${other.mark}`).toBe(false);
        results.push(answers);
      }
      sameAnswers(way.viewer, results[0], results[1], 60);
      const [theirs] = results;
      expect(theirs?.get("list_devices")).toContain("<own.phoneName>");
      expect(theirs?.get("get_device_status theirs")).toMatch(/^refused: No phone is called "<other\.phoneName>"\. The phones are: <own\.phoneName>\.$/);
      expect(theirs?.get("get_device_status their id")).toMatch(/^refused: No phone is called "<other\.device>"/);
      expect(theirs?.get("get_device_status my own")).toMatch(/^answered: /);
    }
  });
});

// ── The device API ──────────────────────────────────────────────────────

/** A phone's calls that name the other family's things: its lock, its limit, its place, its contact, its text alert, its request, its app, its version of Belay. */
async function walkPhone(s: Server, viewer: Family, other: Family): Promise<Map<string, string>> {
  const ids = s.given(other);
  const answers = new Map<string, string>();
  const keep = async (call: string, res: Response) => {
    answers.set(call, `${res.status} ${placeholders(await res.text(), viewer.ids, ids)}`);
  };
  const auth = { authorization: `Bearer ${viewer.token}` };
  const now = s.t.now();
  const policy = await s.t.app.request("/api/v1/policy", { headers: auth });
  const { version } = ((await policy.clone().json()) as { policy: { version: number } }).policy;
  await keep("its policy", policy);
  const enforcement = {
    policy_version: version,
    applied_at: now,
    commands: [{ id: ids.command, result: "done" as const, at: now }],
    screen_time: {
      day: "2026-11-16",
      measured: true,
      used_minutes: 20,
      limits: [{ id: ids.item, used: 10, left: 50, state: "open" as const }],
      self_serve: [{ limit_id: ids.item, package: ids.package, minutes: 15, at: now }],
    },
  };
  await keep("a check-in with their lock's result and their limit", await deviceCall(s.t, viewer.token, "checkin", { status: device({ enforcement }) }));
  await keep("help, with their request's id", await deviceCall(s.t, viewer.token, "requests", { requests: [{ id: ids.request, kind: "help", reason: "Lost my bag", asked_at: now }] }));
  await keep(
    "more time on their limit",
    await deviceCall(s.t, viewer.token, "requests", { requests: [{ id: "more-time-0001", kind: "more_time", limit_id: ids.item, minutes: 15, asked_at: now }] }),
  );
  const fix = { id: "fix-00000001", at: now, lat: 40.1, lng: -73.2, accuracy_m: 10, provider: "gps", reason: "periodic", mock: false };
  const answer = { ...fix, id: "fix-00000002", reason: "on_demand", command_id: ids.command };
  await keep(
    "a fix answering their lock, and one at their place",
    await deviceCall(s.t, viewer.token, "locations", { fixes: [fix, answer], place_events: [{ id: "place-event-0001", place_id: ids.place, kind: "arrived", at: now, fix_id: fix.id }] }),
  );
  await keep(
    "a call from their contact",
    await deviceCall(s.t, viewer.token, "calls", { calls: [{ id: "call-00000001", at: now, direction: "in", contact_id: ids.contact, duration_s: 60, outcome: "answered" }] }),
  );
  await keep(
    "texts with their contact, under their alert's id",
    await deviceCall(s.t, viewer.token, "texts", {
      alerts: [{ id: ids.alert, at: now, category: "secrecy", severity: "concern", direction: "in", contact_id: ids.contact, rules_version: 1, line: "made-up test words: keep it quiet" }],
      stats: [{ day: new Date(now).toISOString().slice(0, 10), contact_id: ids.contact, sent: 1, received: 2 }],
    }),
  );
  await keep("their app", await deviceCall(s.t, viewer.token, "inventory", snapshot([pkg(ids.package, { label: "Copy Cat" })], now + 60_000)));
  await keep("their version of Belay", await s.t.app.request(`/api/v1/agent/${ids.sha256}.apk`, { headers: auth }));
  await keep("its policy after", await s.t.app.request("/api/v1/policy", { headers: auth }));
  return answers;
}

describe("two families on one server: the device API", () => {
  it("a phone naming another family's lock, limit, place, contact, text alert, request, app or version of Belay is answered as for ones no family has, and changes nothing of it", async () => {
    const servers = await twins();
    for (const way of WAYS) {
      const results: Map<string, string>[] = [];
      for (const s of servers) {
        const viewer = s[way.viewer];
        const other = s[way.other];
        const before = rowsOf(s.t.deps.server, other.db.familyId);
        const answers = await walkPhone(s, viewer, other);
        expect(rowsOf(s.t.deps.server, other.db.familyId), `${way.viewer}'s phone naming ${way.other}'s things`).toEqual(before);
        for (const [call, answer] of answers) {
          expect(answer, call).not.toMatch(/^5/);
          expect(answer.includes(other.mark), `${call} says ${other.mark}`).toBe(false);
        }
        results.push(answers);
      }
      sameAnswers(way.viewer, results[0], results[1], 10);
      expect(results[0]?.get("their version of Belay")).toMatch(/^404 /);
    }
  });
});

// ── OAuth ───────────────────────────────────────────────────────────────

function submit(t: TestServer, path: string, fields: Record<string, string>, cookie?: string) {
  return t.app.request(path, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded", origin: ORIGIN, "x-forwarded-for": "203.0.113.5", ...(cookie ? { cookie } : {}) },
    body: new URLSearchParams(fields),
  });
}

/** A parent of the family connects Claude with OAuth: the consent page, Approve, then the token endpoint. */
async function connectClaude(t: TestServer, family: Family) {
  const session = createSession(family.db, t.now(), family.ids.parent);
  const cookie = `__Host-belay=${session.cookie}`;
  const params = {
    client_id: CLAUDE_METADATA,
    redirect_uri: CLAUDE_CALLBACK,
    response_type: "code",
    state: "state-123",
    code_challenge: pkceChallenge(VERIFIER),
    code_challenge_method: "S256",
    resource: MCP,
    scope: "belay",
  };
  const consent = await (await t.app.request(`/oauth/authorize?${new URLSearchParams(params).toString()}`, { headers: { cookie } })).text();
  const approved = await submit(t, "/oauth/authorize", { ...params, _csrf: session.csrf, decision: "approve" }, cookie);
  expect(approved.status).toBe(302);
  const code = new URL(approved.headers.get("location") ?? "").searchParams.get("code") ?? "";
  const res = await submit(t, "/oauth/token", { grant_type: "authorization_code", code, redirect_uri: CLAUDE_CALLBACK, client_id: CLAUDE_METADATA, code_verifier: VERIFIER, resource: MCP });
  expect(res.status).toBe(200);
  return { consent, ...((await res.json()) as { access_token: string; refresh_token: string }) };
}

const refresh = (t: TestServer, token: string) => submit(t, "/oauth/token", { grant_type: "refresh_token", refresh_token: token, client_id: CLAUDE_METADATA, resource: MCP });

/** An MCP request straight to /mcp, as an AI app with this token. */
const listTools = (t: TestServer, token: string) =>
  t.app.request("/mcp", {
    method: "POST",
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json", accept: "application/json, text/event-stream" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
  });

describe("two families on one server: OAuth", () => {
  it("connects an AI app to the family of the parent who approved it, and only to theirs", async () => {
    const { t, quill, kestrel } = await twoFamilies();
    const theirGrants = listGrants(quill.db);
    const connected = await connectClaude(t, kestrel);
    expect(connected.consent).toContain("Connect to Belay?");
    expect(connected.consent).not.toContain("Quill");
    expect(listGrants(quill.db)).toEqual(theirGrants);
    expect(listGrants(kestrel.db).map((g) => g.clientName)).toEqual(["Claude", "Claude"]);
    const client = await mcpClient(t, connected.access_token);
    const listed = JSON.stringify(await client.callTool({ name: "list_devices", arguments: {} }));
    await client.close();
    expect(listed).toContain("Kestrel's phone");
    expect(listed).not.toContain("Quill");
    // A refresh stays in the family.
    const refreshed = await refresh(t, connected.refresh_token);
    expect(refreshed.status).toBe(200);
    expect(familyOf.accessToken(t.deps.server, ((await refreshed.json()) as { access_token: string }).access_token)?.id).toBe(kestrel.db.familyId);
  });
});

// ── A family turned off, and one deleted ────────────────────────────────

describe("a family the operator turned off", () => {
  it("signs no one in and its phones wait, saying why; every other family goes on; turned on again, it all works", async () => {
    const { t, quill, kestrel } = await twoFamilies();
    const connected = await connectClaude(t, kestrel);
    const cookieOf = (f: Family) => `__Host-belay=${createSession(f.db, t.now(), f.ids.parent).cookie}`;
    const kestrelCookie = cookieOf(kestrel);
    const care = createCareSession(kestrel.db, t.now(), kestrel.ids.caregiver);
    const { code } = createEnrollmentCode(kestrel.db, t.now(), { deviceName: "Kestrel's laptop", createdBy: null });
    const invite = createInvite(kestrel.db, t.now(), kestrel.ids.parent);
    const waiting = t.app.request(`/api/v1/policy?have=${policyVersion(kestrel.db, kestrel.ids.device)}&wait=30`, { headers: { authorization: `Bearer ${kestrel.token}` } });
    await expect.poll(() => t.deps.waiters.size).toBe(1);
    expect(setFamilyDisabled(t.deps.server, kestrel.db.familyId, true, t.now())).toBe(true);
    t.deps.waiters.changed(kestrel.ids.device);
    const suspended = await waiting;
    expect([suspended.status, suspended.headers.get("retry-after")]).toEqual([503, "3600"]);

    // Its parents: no session works, and the right password hears why (a wrong one hears nothing more).
    expect((await t.app.request("/", { headers: { cookie: kestrelCookie } })).headers.get("location")).toBe("/login?next=%2F");
    const signIn = await submit(t, "/login", { username: "kestrelparent", password: PASSWORD });
    expect(signIn.status).toBe(403);
    expect(await signIn.text()).toContain(FAMILY_OFF.replaceAll("'", "&#39;"));
    expect((await submit(t, "/login", { username: "kestrelparent", password: "not the password at all" })).status).toBe(401);
    expect((await t.app.request(`/invite/${invite}`)).status).toBe(403);
    // Its caregiver.
    expect((await t.app.request("/care", { headers: { cookie: `__Host-belay_care=${care.cookie}` } })).headers.get("location")).toBe("/care/login?next=%2Fcare");
    // Its phone keeps its rules and tries again in an hour; a new phone can't join.
    const checkin = await deviceCall(t, kestrel.token, "checkin", { status: device() });
    expect([checkin.status, checkin.headers.get("retry-after"), ((await checkin.json()) as { error: string }).error]).toEqual([503, "3600", "unavailable"]);
    const enroll = await post(t, "/api/v1/enroll", { code, device: device() });
    expect([enroll.status, ((await enroll.json()) as { error: string }).error]).toEqual([400, "invalid_code"]);
    // Its AI apps.
    expect((await listTools(t, kestrel.aiToken)).status).toBe(403);
    const refused = await refresh(t, connected.refresh_token);
    expect([refused.status, ((await refused.json()) as { error: string }).error]).toEqual([400, "invalid_grant"]);

    // The other family goes on.
    expect((await t.app.request("/", { headers: { cookie: cookieOf(quill) } })).status).toBe(200);
    expect((await deviceCall(t, quill.token, "checkin", { status: device() })).status).toBe(200);
    expect((await listTools(t, quill.aiToken)).status).toBe(200);

    // On again: the same browser, phone and AI apps work.
    expect(setFamilyDisabled(t.deps.server, kestrel.db.familyId, false, t.now())).toBe(true);
    expect((await t.app.request("/", { headers: { cookie: kestrelCookie } })).status).toBe(200);
    expect((await deviceCall(t, kestrel.token, "checkin", { status: device() })).status).toBe(200);
    expect((await listTools(t, kestrel.aiToken)).status).toBe(200);
    expect((await refresh(t, connected.refresh_token)).status).toBe(200);
  });
});

describe("a family deleted", () => {
  it("leaves no row of its own anywhere, and every other family's as it was", async () => {
    const { t, quill, kestrel } = await twoFamilies();
    await connectClaude(t, kestrel);
    const server = t.deps.server;
    const counts = () => Object.fromEntries(OPERATOR_TABLES.filter((x) => x !== "families").map((x) => [x, server.prepare(`SELECT COUNT(*) AS n FROM ${x}`).get()]));
    const theirs = rowsOf(server, quill.db.familyId);
    const serverWide = counts();
    expect(Object.values(rowsOf(server, kestrel.db.familyId)).flat().length).toBeGreaterThan(40);
    const cookie = `__Host-belay=${createSession(kestrel.db, t.now(), kestrel.ids.parent).cookie}`;

    expect(deleteFamily(server, kestrel.db.familyId)).toBe(true);
    expect(deleteFamily(server, kestrel.db.familyId)).toBe(false);
    expect(Object.entries(rowsOf(server, kestrel.db.familyId)).filter(([, rows]) => rows.length > 0)).toEqual([]);
    expect(server.prepare("SELECT id FROM families").all()).toEqual([{ id: quill.db.familyId }]);
    expect(rowsOf(server, quill.db.familyId)).toEqual(theirs);
    expect(counts()).toEqual(serverWide);
    expect(server.pragma("foreign_key_check")).toEqual([]);
    // Nothing of it works any more: its parents' sessions and passwords, its phone, its AI app.
    expect((await t.app.request("/", { headers: { cookie } })).headers.get("location")).toBe("/login?next=%2F");
    expect((await submit(t, "/login", { username: "kestrelparent", password: PASSWORD })).status).toBe(401);
    expect((await deviceCall(t, kestrel.token, "checkin", { status: device() })).status).toBe(401);
    expect((await listTools(t, kestrel.aiToken)).status).toBe(401);
  });

  it("answers its phone waiting on the long-poll as disconnected, never with a policy built from nothing", async () => {
    const { t, quill, kestrel } = await twoFamilies();
    const poll = (family: Family) =>
      t.app.request(`/api/v1/policy?have=${policyVersion(family.db, family.ids.device)}&wait=30`, { headers: { authorization: `Bearer ${family.token}` } });
    expect(policyVersion(kestrel.db, kestrel.ids.device)).toBeGreaterThan(0);
    const waiting = poll(kestrel);
    const theirs = poll(quill);
    // A newly enrolled phone has version zero, even when another family's phone has the same name.
    const { code } = createEnrollmentCode(kestrel.db, t.now(), { deviceName: quill.ids.phoneName, createdBy: null });
    const enrolled = await post(t, "/api/v1/enroll", { code, device: device() });
    const newPhone = (await enrolled.json()) as { token: string; device_name: string };
    expect(newPhone.device_name).toBe(quill.ids.phoneName);
    const waitingAtZero = t.app.request("/api/v1/policy?have=0&wait=30", { headers: { authorization: `Bearer ${newPhone.token}` } });
    await vi.waitFor(() => {
      expect(t.deps.waiters.size).toBe(3);
    });
    expect(deleteFamily(t.deps.server, kestrel.db.familyId)).toBe(true);
    // The check on waiting phones each second (for changes made elsewhere, like the command line)
    // finds its version gone: a phone takes any other version, so rules from nothing would lift its own.
    const answered = await waiting;
    expect(answered.status).toBe(401);
    expect(await answered.json()).toMatchObject({ error: "invalid_token" });
    expect((await waitingAtZero).status).toBe(401);
    // The other family's phone waits on.
    expect(t.deps.waiters.size).toBe(1);
    t.deps.waiters.close();
    expect((await theirs).status).toBe(204);
  });

  it("answers its phone's check-in, still arriving as it was deleted, as disconnected, never with a policy built from nothing", async () => {
    const { t, quill, kestrel } = await twoFamilies();
    expect(policyVersion(kestrel.db, kestrel.ids.device)).toBeGreaterThan(0);
    // A body that arrives only once the family is gone: the token was checked before it came.
    let reading!: () => void;
    const read = new Promise<void>((resolve) => (reading = resolve));
    let arrive!: () => void;
    const arrived = new Promise<void>((resolve) => (arrive = resolve));
    const body = new ReadableStream<Uint8Array>(
      {
        async pull(controller) {
          reading();
          await arrived;
          controller.enqueue(new TextEncoder().encode(JSON.stringify({ status: device() })));
          controller.close();
        },
      },
      { highWaterMark: 0 },
    );
    const checkin = t.app.request("/api/v1/checkin", {
      method: "POST",
      headers: { authorization: `Bearer ${kestrel.token}`, "content-type": "application/json" },
      body,
      duplex: "half",
    });
    await read;
    expect(deleteFamily(t.deps.server, kestrel.db.familyId)).toBe(true);
    arrive();
    const answered = await checkin;
    expect(answered.status).toBe(401);
    expect(await answered.json()).toMatchObject({ error: "invalid_token" });
    // The other family's phone checks in as ever.
    expect((await deviceCall(t, quill.token, "checkin", { status: device() })).status).toBe(200);
  });
});
