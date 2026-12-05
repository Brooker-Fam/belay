/**
 * Settings' "Download our family's data" (family/export.ts, web/export.ts). Two families on one
 * server, each with something in most tables: each parent's file has their own family's rows,
 * exactly, and nothing of the other family's; no secret, nor its check, is in it; only the
 * downloading parent's own chat. Every family table and column, after every migration, is said to
 * be in the file or left out. Only a signed-in parent's POST, from this origin, with its CSRF token,
 * downloads it: not a GET, a caregiver, an AI app, a phone or a family turned off. Each download is
 * in the activity log and told to every parent (none from a restore drill's copy), a few an hour.
 * Made-up names, apps and numbers only.
 */
import { createECDH, createHash, randomBytes } from "node:crypto";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { describe, expect, it, vi } from "vitest";
import { listAudit } from "../src/audit.js";
import { createInvite, createParent, createSession, type Parent } from "../src/auth/parents.js";
import { addMessage, giveConsent, newThread, startTurn } from "../src/chat/store.js";
import { type DB, type ServerDb, openDatabase } from "../src/db.js";
import { createEnrollmentCode } from "../src/device/enroll.js";
import { addCaregiver } from "../src/family/caregivers/changes.js";
import { saveCareSubscription } from "../src/family/caregivers/push.js";
import { EXPORT, EXPORT_FORMAT, type Exported } from "../src/family/export.js";
import { lockPhone } from "../src/family/policy.js";
import { createProposal } from "../src/family/proposals.js";
import { makePhoneRecoveryKey } from "../src/family/recovery.js";
import { createPersonalToken } from "../src/oauth/store.js";
import { DRILL_KEY, serverSchema } from "../src/ops/verify.js";
import { saveSubscription } from "../src/push.js";
import { FAMILY_EXPORTS_PER_HOUR } from "../src/ratelimit.js";
import { SENDING_AT_ONCE } from "../src/web/export.js";
import { updateSettings } from "../src/settings.js";
import { createFamily, setFamilyDisabled } from "../src/tenancy.js";
import {
  ORIGIN,
  PASSWORD,
  SPOT,
  T0,
  browserFor,
  device,
  deviceCall,
  event,
  fix,
  get,
  north,
  pkg,
  post,
  postForm,
  signIn,
  snapshot,
  testServer,
  type TestServer,
} from "./helpers.js";

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
const CHROME_ANDROID = "Mozilla/5.0 (Linux; Android 17; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Mobile Safari/537.36";
const PARTNER_PASSWORD = "purple tractor under moonlight";
const CARE_PASSWORD = "grandma knits warm scarves";
/** A made-up model id for the chat's turns: the file keeps what the server keeps. */
const MODEL = "madeup/chat-model";

/** A push service that takes every notice. */
const pushFetch = () => vi.fn((_input: string | URL | Request, _init?: RequestInit) => Promise.resolve(new Response(null, { status: 201 })));

function pushKeys(endpoint: string) {
  const keys = createECDH("prime256v1");
  keys.generateKeys();
  return { endpoint, p256dh: keys.getPublicKey().toString("base64url"), auth: randomBytes(16).toString("base64url") };
}

/** A page's text with Hono's entities read back ("didn&#39;t" is "didn't"). */
const words = async (res: Response) =>
  (await res.text()).replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");

interface ExportFile {
  format: string;
  version: number;
  exportedAt: number;
  server: string;
  timezone: string;
  schema: number;
  readme: string;
  leftOut: { tables: Record<string, string>; columns: Record<string, string>; rows: Record<string, string> };
  tables: Record<string, Record<string, unknown>[]>;
}

/** Downloads the family's data as a signed-in parent would, from Chrome on Android. */
function download(t: TestServer, as: { cookie: string; csrf: string }, opts: { origin?: string | null; fields?: Record<string, string>; headers?: Record<string, string> } = {}) {
  return postForm(t, "/settings/export", opts.fields ?? { _csrf: as.csrf }, { cookie: as.cookie, origin: opts.origin, headers: { "user-agent": CHROME_ANDROID, ...opts.headers } });
}

const downloads = (server: ServerDb, familyId: string) =>
  (server.prepare("SELECT COUNT(*) AS n FROM audit_log WHERE family_id = ? AND action = 'family.exported'").get(familyId) as { n: number }).n;

// ── Two families, each with something in most tables ───────────────────

interface Family {
  mark: string;
  db: DB;
  parent: Parent;
  partner: Parent;
  /** The parent's and the partner's signed-in browsers. */
  me: { cookie: string; csrf: string };
  partnerMe: { cookie: string; csrf: string };
  careCookie: string;
  phoneToken: string;
  aiToken: string;
  /** What the family's chats say: the parent's and the partner's. */
  chat: { mine: string; partners: string };
  /** Every secret made for the family, as it was handed out. */
  secrets: string[];
}

async function seed(t: TestServer, db: DB, mark: string): Promise<Family> {
  const now = t.now();
  const lower = mark.toLowerCase();
  const ctx = { db, now };
  updateSettings(db, { timezone: "America/New_York" });
  const parent = await createParent(db, now, { name: `${mark} Parent`, username: `${lower}parent`, password: PASSWORD });
  const partner = await createParent(db, now, { name: `${mark} Partner`, username: `${lower}partner`, password: PARTNER_PASSWORD });
  const who = { kind: "parent" as const, parentId: parent.id };
  const session = createSession(db, now, parent.id, "Firefox on Linux");
  const partnerSession = createSession(db, now, partner.id, "Safari on iPhone");
  const me = { cookie: `__Host-belay=${session.cookie}`, csrf: session.csrf };
  const ok = async (res: Response | Promise<Response>, what: string) => {
    const done = await res;
    expect(done.status, `${mark}: ${what}`).toBeLessThan(400);
    return done;
  };
  const form = (path: string, fields: Record<string, string | string[]>) => ok(postForm(t, path, { _csrf: me.csrf, ...fields }, { cookie: me.cookie }), path);

  // A phone, connected with a code: its apps, an app it installed, and the kid's requests.
  const { code } = createEnrollmentCode(db, now, { deviceName: `${mark}'s phone`, createdBy: parent.id });
  const enrolled = await ok(post(t, "/api/v1/enroll", { code, device: device() }), "enroll");
  const { token: phoneToken, device_id: deviceId } = (await enrolled.json()) as { token: string; device_id: string };
  const call = (path: string, body: unknown) => ok(deviceCall(t, phoneToken, path, body), path);
  const base = `/devices/${deviceId}`;
  const app = `com.example.${lower}`;
  await call("inventory", snapshot([pkg(app, { label: `${mark} Quest`, permissions: ["camera"] }), pkg("com.example.blocks", { label: "Block Party" })], T0));
  await form(`${base}/protect`, {});
  await form(`${base}/review`, { package: app, note: `${mark} looked at it` });
  await call("events", { events: [event("installed", `${app}.racers`, { label: `${mark} Racers`, app: pkg(`${app}.racers`, { label: `${mark} Racers` }) })] });
  await call("requests", {
    requests: [
      { id: "request-0001", kind: "help", reason: `${mark} missed the bus`, location: fix({ reason: "help" }), asked_at: T0 },
      { id: `request-${lower}`, kind: "app", package: `${app}.racers`, label: `${mark} Racers`, reason: `${mark} wants it`, asked_at: T0 },
    ],
  });
  // Screen time: measuring, a limit, a day of it, a stage and the family agreement.
  await form(`${base}/screen-time/rules/settings`, { measure: "1", zone: "phone", day_starts: "00:00" });
  await form(`${base}/screen-time/rules/limits`, { scope: "apps", name: `${mark} games`, app, minutes: "45" });
  await call("usage", {
    days: [{ day: "2026-11-16", zone: "America/New_York", as_of: T0, complete: false, screen_minutes: 60, unlocks: 9, by_hour: Array.from({ length: 24 }, () => 2), apps: [{ package: app, minutes: 40, opens: 3 }], gaps: [] }],
  });
  await form("/stages", { name: `${mark} stage`, how: "", from: `phone:${deviceId}` });
  const stage = db.prepare<[], { id: string }>("SELECT id FROM stages WHERE family_id = @family").get();
  await form(`${base}/screen-time/rules/stage`, { stage: stage?.id ?? "" });
  await form(`${base}/agreement`, { title: ["Bedtime"], text: [`${mark}'s phone sleeps in the kitchen.`] });
  // Location: periodic, a place, a fix; the kid's number on the emergency card.
  await form(`${base}/location`, { mode: "periodic", every: "20", hours_start: "07:00", hours_end: "21:00", provider: "gps", keep_on: "1" });
  await form(`${base}/location/places`, { name: `${mark} Park`, center: "40.10000, -73.20000", radius: "150", notify: ["arrive", "leave"] });
  const place = db.prepare<[], { id: string }>("SELECT id FROM places WHERE family_id = @family").get();
  const there = fix({ ...SPOT });
  await call("locations", { fixes: [fix({ ...north(SPOT, 500) }), there], place_events: [{ id: "event-0001", place_id: place?.id ?? "", kind: "arrived", at: there.at, fix_id: there.id }] });
  await form(`${base}/numbers/kid`, { number: "+15555550123" });
  // Calls: on, a contact, a blocked number, a call.
  await form(`${base}/calls`, { mode: "contacts", unknown: "voicemail", withheld: "reject", outgoing: "any", quiet: "1", log: "1", enabled: "1" });
  await form(`${base}/calls/contacts`, { name: `${mark} Pal`, number: ["+15555550110", "", ""], calls: "1", texts: "1" });
  await form(`${base}/calls/blocked`, { number: "+15555550199" });
  await call("calls", { calls: [{ id: "call-00000001", at: T0 - 600_000, direction: "in", number: "+15555550188", duration_s: 0, outcome: "voicemail", reason: "unknown" }] });
  // Network logging, a private website and a day of lookups.
  await form(`${base}/network`, { on: "1" });
  await form(`${base}/network/private`, { website: `bank-${lower}.example.net` });
  await call("network", { days: [{ day: "2026-11-16", zone: "America/New_York", as_of: T0, entries: [{ package: app, domain: `chat.${lower}.example.com`, lookups: 12 }], dropped: 0 }] });
  // Mobile data: a Wi-Fi-only app, measuring, a day.
  await form(`${base}/mobile-data/wifi-only`, { package: app });
  await form(`${base}/mobile-data/measure`, { on: "1" });
  await call("mobile-data", {
    days: [
      {
        day: "2026-11-16",
        zone: "America/New_York",
        from: T0 - HOUR,
        as_of: T0,
        complete: false,
        mobile_bytes: 25_000_000,
        wifi_bytes: 900_000_000,
        apps: [{ package: app, bytes: 20_000_000 }],
        android_bytes: 5_000_000,
        removed_bytes: 0,
        hotspot_bytes: 0,
      },
    ],
  });
  // An AI app's proposal, a lock, the phone's recovery key.
  createProposal(db, now, deviceId, { kind: "allow_app", package: `${app}.racers` }, `${mark} asked for it.`, { parentId: parent.id, clientName: "Claude" });
  lockPhone(ctx, deviceId, { minutes: 30, note: `${mark} dinner` }, who);
  const recoveryKey = makePhoneRecoveryKey(ctx, deviceId, who).result.grouped;
  // A caregiver who joined (a password, a session, a browser for notices), and a link not used yet.
  const can = { status: true, pause: true, help: true, locate: true };
  const nana = addCaregiver(ctx, { name: `${mark} Nana`, phones: [deviceId], can, endsAt: now + 3 * DAY }, who);
  const joined = await ok(postForm(t, `/care/join/${nana.link}`, { username: `${lower}nana`, password: CARE_PASSWORD, repeat: CARE_PASSWORD }), "join");
  const careCookie = (joined.headers.get("set-cookie") ?? "").split(";")[0] ?? "";
  expect(careCookie).toMatch(/^__Host-belay_care=./);
  const careKeys = pushKeys(`https://fcm.googleapis.com/fcm/send/${lower}-nana`);
  saveCareSubscription(db, now, nana.caregiver.id, careKeys, "Chrome on Android");
  const coachLink = addCaregiver(ctx, { name: `${mark} Coach`, phones: [deviceId], can: { ...can, locate: false }, endsAt: now + DAY }, who).link;
  // Ways in: an AI app's token, a browser for notices, an invite, a code for another phone, Sign in with Google.
  const aiToken = createPersonalToken(db, now, parent.id, "Claude", `${ORIGIN}/mcp`).token;
  const pushed = pushKeys(`https://fcm.googleapis.com/fcm/send/${lower}`);
  saveSubscription(db, now, parent.id, pushed, "Chrome on Android");
  const invite = createInvite(db, now, parent.id);
  const tablet = createEnrollmentCode(db, now, { deviceName: `${mark}'s tablet`, createdBy: parent.id }).code;
  const googleSub = `10${String(lower.length).padStart(2, "0")}${"7".repeat(17)}`;
  db.prepare("INSERT INTO google_accounts (family_id, parent_id, sub, email, linked_at) VALUES (@family, ?, ?, ?, ?)").run(parent.id, googleSub, `${lower}.parent@example.com`, now);
  // A version of Belay added, as its checksum.
  const sha256 = createHash("sha256").update(mark).digest("hex");
  db.prepare("INSERT INTO agent_files (family_id, sha256, size, version_code, version_name, added_at, added_by) VALUES (@family, ?, ?, ?, ?, ?, ?)").run(sha256, 1000, 9, "0.9", now, parent.id);
  // Each parent's chat with Belay: their own.
  const chat = { mine: `${mark} Parent asks about bedtime`, partners: `${mark} Partner asks something of their own` };
  for (const [p, text] of [
    [parent, chat.mine],
    [partner, chat.partners],
  ] as const) {
    giveConsent(db, now, p.id);
    const thread = newThread(db, now, p.id);
    addMessage(db, now, thread, { role: "parent", text });
    addMessage(db, now, thread, { role: "belay", text: `An answer for ${p.name}` });
    startTurn(db, now, p.id, MODEL);
  }
  return {
    mark,
    db,
    parent,
    partner,
    me,
    partnerMe: { cookie: `__Host-belay=${partnerSession.cookie}`, csrf: partnerSession.csrf },
    careCookie,
    phoneToken,
    aiToken,
    chat,
    secrets: [
      PASSWORD,
      PARTNER_PASSWORD,
      CARE_PASSWORD,
      session.cookie,
      session.csrf,
      partnerSession.cookie,
      partnerSession.csrf,
      careCookie.slice(careCookie.indexOf("=") + 1),
      code,
      tablet,
      phoneToken,
      aiToken,
      invite,
      nana.link,
      coachLink,
      recoveryKey,
      recoveryKey.replaceAll("-", ""),
      pushed.endpoint,
      pushed.p256dh,
      pushed.auth,
      careKeys.endpoint,
      careKeys.p256dh,
      careKeys.auth,
      googleSub,
      `${lower}.parent@example.com`,
    ],
  };
}

async function twoFamilies() {
  const fetch = pushFetch();
  const t = testServer({ fetch });
  const quill = await seed(t, t.db, "Quill");
  const kestrel = await seed(t, createFamily(t.deps.server, t.now(), "signup"), "Kestrel");
  return { t, fetch, quill, kestrel };
}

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

/** What a parent's file should hold, read the other way: through the whole database, by family_id, and for the chat, by parent. */
function expectedTables(server: ServerDb, familyId: string, parentId: string): Record<string, unknown[]> {
  return Object.fromEntries(
    exported.map(([table, how]) => {
      const own = !how.own ? "" : table === "chat_messages" ? " AND thread_id IN (SELECT id FROM chat_threads WHERE family_id = @f AND parent_id = @p)" : " AND parent_id = @p";
      const columns = how.columns.map((c) => `"${c}"`).join(", ");
      return [table, server.prepare(`SELECT ${columns} FROM ${table} WHERE family_id = @f${own} ORDER BY rowid`).all({ f: familyId, p: parentId })];
    }),
  );
}

/** Every text a family's rows hold, in every family table. */
function textsOf(server: ServerDb, familyId: string): string[] {
  const texts = new Set<string>();
  for (const table of Object.keys(familyTables(server))) {
    for (const row of server.prepare(`SELECT * FROM ${table} WHERE family_id = ?`).all(familyId) as Record<string, unknown>[]) {
      for (const value of Object.values(row)) if (typeof value === "string") texts.add(value);
    }
  }
  return [...texts];
}

/** The secrets' checks and the browsers' push addresses and keys a family's rows hold. */
const SECRET_COLUMNS: Record<string, string[]> = {
  access_tokens: ["token_hash"],
  caregiver_links: ["token_hash"],
  caregiver_push: ["endpoint", "p256dh", "auth"],
  caregiver_sessions: ["id_hash", "csrf"],
  caregivers: ["password_hash"],
  devices: ["token_hash"],
  enrollment_codes: ["code_hash"],
  google_accounts: ["sub", "email"],
  invites: ["token_hash"],
  parents: ["password_hash"],
  push_subscriptions: ["endpoint", "p256dh", "auth"],
  recovery_keys: ["salt", "hash"],
  sessions: ["id_hash", "csrf"],
};

function storedSecrets(server: ServerDb, familyId: string): string[] {
  return Object.entries(SECRET_COLUMNS).flatMap(([table, columns]) => {
    const rows = server.prepare(`SELECT ${columns.join(", ")} FROM ${table} WHERE family_id = ?`).all(familyId) as Record<string, unknown>[];
    expect(rows.length, `${table}: the test made one`).toBeGreaterThan(0);
    // A caregiver who hasn't joined has no password yet.
    return rows.flatMap((row) => Object.values(row)).filter((value): value is string => typeof value === "string" && value !== "");
  });
}

/** A text as it reads inside a JSON string. */
const inJson = (text: string) => JSON.stringify(text).slice(1, -1);

// ── The file ────────────────────────────────────────────────────────────

describe("a parent's file of their family's data", () => {
  it("holds their family's rows, exactly, both ways, and nothing of the other family", { timeout: 60_000 }, async () => {
    const { t, quill, kestrel } = await twoFamilies();
    const server = t.deps.server;
    for (const [mine, theirs] of [
      [quill, kestrel],
      [kestrel, quill],
    ] as const) {
      const expected = expectedTables(server, mine.db.familyId, mine.parent.id);
      const res = await download(t, mine.me);
      expect(res.status).toBe(200);
      const text = await res.text();
      const file = JSON.parse(text) as ExportFile;
      expect(file.tables).toEqual(expected);
      // Most tables have something, so the comparison above means something.
      expect(Object.values(file.tables).filter((rows) => rows.length > 0).length, mine.mark).toBeGreaterThanOrEqual(46);
      // No row has family_id, and neither family's id is anywhere in it.
      for (const [table, rows] of Object.entries(file.tables)) for (const row of rows) expect(Object.keys(row), table).not.toContain("family_id");
      expect(text).not.toContain(mine.db.familyId);
      expect(text).not.toContain(theirs.db.familyId);
      // Nothing of the other family: its name, and each text its rows hold that none of this family's rows has a part of.
      expect(text).not.toContain(theirs.mark);
      const ours = textsOf(server, mine.db.familyId);
      const only = textsOf(server, theirs.db.familyId).filter((v) => v.length >= 6 && !ours.some((o) => o.includes(v)));
      expect(only.length).toBeGreaterThan(50);
      for (const value of only) expect(text.includes(inJson(value)), `${mine.mark}'s file has ${theirs.mark}'s ${value}`).toBe(false);
    }
  });

  it("has no secret, nor its check: passwords, sessions, tokens, codes, links, the recovery key, push addresses and keys, Google's account", { timeout: 60_000 }, async () => {
    const { t, quill, kestrel } = await twoFamilies();
    const server = t.deps.server;
    const secrets = [...quill.secrets, ...kestrel.secrets, ...storedSecrets(server, quill.db.familyId), ...storedSecrets(server, kestrel.db.familyId)];
    expect(secrets.length).toBeGreaterThan(60);
    for (const family of [quill, kestrel]) {
      const text = await (await download(t, family.me)).text();
      for (const secret of secrets) expect(text.includes(inJson(secret)), `${family.mark}'s file has a secret: ${secret.slice(0, 12)}…`).toBe(false);
      // The tables that are ways in aren't in it at all; the rest are, with their other columns.
      const file = JSON.parse(text) as ExportFile;
      for (const table of Object.keys(SECRET_COLUMNS)) {
        const how = EXPORT[table];
        if (how && "leftOut" in how) expect(file.tables[table], table).toBeUndefined();
        else expect(file.tables[table]?.length, table).toBeGreaterThan(0);
      }
      expect(file.tables.parents?.map((p) => Object.keys(p).sort())[0]).toEqual(["created_at", "has_password", "id", "name", "start_hidden_at", "username"]);
    }
  });

  it("has only the downloading parent's own chat with Belay", async () => {
    const { t, quill } = await twoFamilies();
    const texts = (file: ExportFile) => (file.tables.chat_messages ?? []).map((m) => m.text);
    const mine = JSON.parse(await (await download(t, quill.me)).text()) as ExportFile;
    expect(texts(mine)).toEqual([quill.chat.mine, `An answer for ${quill.parent.name}`]);
    expect(JSON.stringify(mine)).not.toContain(quill.chat.partners);
    for (const table of ["chat_consents", "chat_threads", "chat_turns"]) expect(mine.tables[table]?.map((r) => r.parent_id), table).toEqual([quill.parent.id]);
    expect(mine.tables.chat_turns?.[0]?.model).toBe(MODEL);
    // Both parents are in it, and the partner's file has the partner's chat, not the other's.
    expect(mine.tables.parents?.map((p) => p.name)).toEqual([quill.parent.name, quill.partner.name]);
    const partners = JSON.parse(await (await download(t, quill.partnerMe)).text()) as ExportFile;
    expect(texts(partners)).toEqual([quill.chat.partners, `An answer for ${quill.partner.name}`]);
    expect(JSON.stringify(partners)).not.toContain(quill.chat.mine);
  });

  it("says what it is: its format, when, from where, the family's timezone, the schema, what it leaves out and why; a row to a line", async () => {
    const fetch = pushFetch();
    const t = testServer({ fetch });
    updateSettings(t.db, { timezone: "America/New_York" });
    const sam = await signIn(t);
    // 9 PM in New York, 2 AM the next day in UTC: the file is named for the family's day.
    t.advance(11 * HOUR);
    const res = await download(t, sam);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("application/json; charset=utf-8");
    expect(res.headers.get("content-disposition")).toBe('attachment; filename="belay-family-2026-11-16.json"');
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(res.headers.get("x-content-type-options")).toBe("nosniff");
    const text = await res.text();
    const file = JSON.parse(text) as ExportFile;
    expect(file).toMatchObject({ format: EXPORT_FORMAT, version: 1, exportedAt: T0 + 11 * HOUR, server: ORIGIN, timezone: "America/New_York", schema: serverSchema() });
    expect(file.format).toBe("belay-family-export");
    expect(file.readme).toContain("milliseconds since January 1, 1970 (epoch millis)");
    expect(file.readme).toContain("leftOut");
    // Every table EXPORT keeps is there, empty or not; the others aren't, and each is in leftOut with why.
    expect(Object.keys(file.tables).sort()).toEqual(exported.map(([table]) => table).sort());
    expect(Object.keys(file.leftOut.tables).sort()).toEqual(
      Object.entries(EXPORT)
        .filter(([, how]) => "leftOut" in how)
        .map(([table]) => table)
        .sort(),
    );
    expect(file.leftOut.columns).toMatchObject({
      family_id: expect.any(String),
      "parents.password_hash": expect.any(String),
      "caregivers.password_hash": expect.any(String),
      "devices.token_hash": expect.any(String),
      "recovery_keys.salt": expect.any(String),
      "recovery_keys.hash": expect.any(String),
    });
    expect(Object.keys(file.leftOut.rows).sort()).toEqual(["chat_consents", "chat_messages", "chat_threads", "chat_turns"]);
    // One row to a line: each line in a table is a whole row of JSON.
    const rowLines = text.split("\n").filter((line) => line.startsWith("      {"));
    const rows = Object.values(file.tables).reduce((n, list) => n + list.length, 0);
    expect(rowLines.length).toBe(rows);
    expect(rows).toBeGreaterThan(0);
    for (const line of rowLines) expect(() => JSON.parse(line.trim().replace(/,$/, "")) as unknown).not.toThrow();
  });
});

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

// ── Who can download it ─────────────────────────────────────────────────

describe("who can download it", () => {
  it("only a signed-in parent: not a caregiver, an AI app, a phone, someone signed out, or a family the operator turned off", { timeout: 60_000 }, async () => {
    const { t, quill } = await twoFamilies();
    const server = t.deps.server;
    const refused = async (res: Response, status: number, said: string) => {
      expect(res.status).toBe(status);
      expect(res.headers.get("content-disposition")).toBeNull();
      expect(await words(res)).toContain(said);
    };
    const asBearer = (token: string) =>
      t.app.request("/settings/export", {
        method: "POST",
        headers: { authorization: `Bearer ${token}`, origin: ORIGIN, "content-type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({ _csrf: quill.me.csrf }),
      });
    await refused(await postForm(t, "/settings/export", { _csrf: quill.me.csrf }, { cookie: quill.careCookie }), 401, "Signed out");
    await refused(await asBearer(quill.aiToken), 401, "Signed out");
    await refused(await asBearer(quill.phoneToken), 401, "Signed out");
    await refused(await postForm(t, "/settings/export", { _csrf: quill.me.csrf }), 401, "Signed out");
    // MCP has no tool for it.
    const client = new Client({ name: "belay-test", version: "1.0.0" });
    await client.connect(
      new StreamableHTTPClientTransport(new URL(`${ORIGIN}/mcp`), {
        fetch: (url, init) => Promise.resolve(t.app.request(String(url), init)),
        requestInit: { headers: { authorization: `Bearer ${quill.aiToken}` } },
      }),
    );
    const tools = (await client.listTools()).tools.map((tool) => tool.name);
    await client.close();
    expect(tools.length).toBeGreaterThan(20);
    expect(tools.filter((name) => /export|download|dump/i.test(name))).toEqual([]);
    expect(downloads(server, quill.db.familyId)).toBe(0);
    // A family the operator turned off: its parents' sessions no longer work.
    setFamilyDisabled(server, quill.db.familyId, true, t.now());
    await refused(await download(t, quill.me), 401, "Signed out");
    setFamilyDisabled(server, quill.db.familyId, false, t.now());
    expect((await download(t, quill.me)).status).toBe(200);
    expect(downloads(server, quill.db.familyId)).toBe(1);
  });

  it("only with a POST, from this origin, with the form's token", async () => {
    const t = testServer({ fetch: pushFetch() });
    const sam = await signIn(t);
    const page = await get(t, "/settings/export", sam.cookie);
    expect(page.status).toBe(404);
    expect(page.headers.get("content-disposition")).toBeNull();
    const signedOut = await get(t, "/settings/export");
    expect(signedOut.status).toBe(302);
    expect(signedOut.headers.get("location")).toBe("/login?next=%2Fsettings%2Fexport");
    const noToken = await download(t, sam, { fields: {} });
    expect(noToken.status).toBe(403);
    expect(await words(noToken)).toContain("That form expired");
    const wrongToken = await download(t, sam, { fields: { _csrf: "x".repeat(43) } });
    expect(wrongToken.status).toBe(403);
    const elsewhere = await download(t, sam, { origin: "https://elsewhere.example" });
    expect(elsewhere.status).toBe(403);
    expect(await words(elsewhere)).toContain("That didn't come from here");
    const crossSite = await download(t, sam, { origin: null, headers: { "sec-fetch-site": "cross-site" } });
    expect(crossSite.status).toBe(403);
    expect(downloads(t.deps.server, t.db.familyId)).toBe(0);
    // The button on Settings is that form.
    const settings = await words(await get(t, "/settings", sam.cookie));
    expect(settings).toContain('action="/settings/export"');
    expect(settings).toContain("Download our family's data");
    expect((await download(t, sam)).status).toBe(200);
  });
});

// ── Told, and limited ───────────────────────────────────────────────────

describe("a download, in the activity log and told to every parent", () => {
  it("logs it with the kind of browser, and tells the parent who did it and every other parent, not urgently", async () => {
    const fetch = pushFetch();
    const t = testServer({ fetch });
    updateSettings(t.db, { timezone: "America/New_York" });
    const sam = await signIn(t);
    const robin = await createParent(t.db, t.now(), { name: "Robin", username: "robin", password: PASSWORD });
    const samBrowser = browserFor(t, sam.parent.id, () => fetch.mock.calls);
    const robinBrowser = browserFor(t, robin.id, () => fetch.mock.calls);
    t.advance(11 * HOUR);
    expect((await download(t, sam)).status).toBe(200);
    const entry = listAudit(t.db, { limit: 10, includeReads: false })[0];
    expect(entry).toMatchObject({ action: "family.exported", actor: "parent", parentId: sam.parent.id, detail: { browser: "Chrome on Android" } });
    await vi.waitFor(() => {
      expect(samBrowser.notices()).toHaveLength(1);
      expect(robinBrowser.notices()).toHaveLength(1);
    });
    const title = "Belay: a download of your family's data";
    expect(samBrowser.notices()[0]).toEqual({
      title,
      body: "You downloaded your family's data from Belay, on Chrome on Android (Nov 16, 2026, 9:00 PM). If that wasn't you, sign out any browser you don't know in Settings.",
      url: "/settings#browsers",
      urgent: false,
      urgency: "normal",
    });
    expect(robinBrowser.notices()[0]).toEqual({
      title,
      body: "Sam downloaded the family's data from Belay, on Chrome on Android (Nov 16, 2026, 9:00 PM). If that wasn't Sam, tell them: someone else is signed in as them.",
      url: `/activity#entry-${entry?.id}`,
      urgent: false,
      urgency: "normal",
    });
    // The Activity page has the line, where Robin's notice opens it; the notice to Sam opens their signed-in browsers.
    const activity = await words(await get(t, "/activity", sam.cookie));
    expect(activity).toContain(`id="entry-${entry?.id}"`);
    expect(activity).toContain("<strong>Sam on the web</strong> downloaded the family's data on Chrome on Android");
    expect(await words(await get(t, "/settings", sam.cookie))).toContain('id="browsers"');
  });

  it("tells no one from a restore drill's copy, whose browsers are the family's real ones, and still logs it", async () => {
    const fetch = pushFetch();
    const t = testServer({ fetch });
    const sam = await signIn(t);
    browserFor(t, sam.parent.id, () => fetch.mock.calls);
    t.deps.server.prepare("INSERT INTO settings (key, value) VALUES (?, ?)").run(DRILL_KEY, JSON.stringify({ at: T0, from: "belay-2026-11-16.db.enc" }));
    expect((await download(t, sam)).status).toBe(200);
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(fetch).not.toHaveBeenCalled();
    expect(downloads(t.deps.server, t.db.familyId)).toBe(1);
  });

  it(`is ${FAMILY_EXPORTS_PER_HOUR} an hour per family, all its parents together`, async () => {
    const t = testServer({ fetch: pushFetch() });
    const sam = await signIn(t);
    const robin = await signIn(t, "robin", "Robin");
    for (let i = 0; i < FAMILY_EXPORTS_PER_HOUR; i++) {
      const res = await download(t, i === 1 ? robin : sam);
      expect(res.status).toBe(200);
      await res.arrayBuffer();
    }
    t.advance(10 * MIN);
    for (const who of [sam, robin]) {
      const res = await download(t, who);
      expect(res.status).toBe(429);
      expect(res.headers.get("retry-after")).toBe(String(50 * 60));
      expect(res.headers.get("content-disposition")).toBeNull();
      expect(await words(res)).toContain(`Your family's data can be downloaded ${FAMILY_EXPORTS_PER_HOUR} times an hour, by all of you together. Try again in 50 minutes.`);
    }
    expect(downloads(t.deps.server, t.db.familyId)).toBe(FAMILY_EXPORTS_PER_HOUR);
    // Another family isn't held back by it.
    const other = createFamily(t.deps.server, t.now(), "signup");
    const kit = await createParent(other, t.now(), { name: "Kit", username: "kit", password: PASSWORD });
    const kitSession = createSession(other, t.now(), kit.id);
    const kits = await download(t, { cookie: `__Host-belay=${kitSession.cookie}`, csrf: kitSession.csrf });
    expect(kits.status).toBe(200);
    await kits.arrayBuffer();
    // An hour after the first, one more.
    t.advance(50 * MIN);
    expect((await download(t, sam)).status).toBe(200);
  });

  it(`sends at most ${SENDING_AT_ONCE} at once on the server: the next waits a minute, and one the browser stops reading lets go`, async () => {
    const t = testServer({ fetch: pushFetch() });
    const sam = await signIn(t);
    const robin = await signIn(t, "robin", "Robin");
    const other = createFamily(t.deps.server, t.now(), "signup");
    const kit = await createParent(other, t.now(), { name: "Kit", username: "kit", password: PASSWORD });
    const kitSession = createSession(other, t.now(), kit.id);
    const kitMe = { cookie: `__Host-belay=${kitSession.cookie}`, csrf: kitSession.csrf };
    // Two on their way, not read yet.
    const first = await download(t, sam);
    const second = await download(t, kitMe);
    expect([first.status, second.status]).toEqual([200, 200]);
    const third = await download(t, robin);
    expect(third.status).toBe(503);
    expect(third.headers.get("retry-after")).toBe("60");
    expect(third.headers.get("content-disposition")).toBeNull();
    expect(await words(third)).toContain("Another family's download is on its way from this server right now. Try again in a minute.");
    // Neither logged nor counted against the family's hour.
    expect(downloads(t.deps.server, t.db.familyId)).toBe(1);
    // One read to the end lets go; so does one the browser stops reading.
    await first.arrayBuffer();
    const fourth = await download(t, robin);
    expect(fourth.status).toBe(200);
    await second.body?.cancel();
    const fifth = await download(t, kitMe);
    expect(fifth.status).toBe(200);
    expect(JSON.parse(await fifth.text())).toMatchObject({ format: "belay-family-export" });
    // Two on their way again, unread: one gone without a word stops counting after 10 minutes.
    expect((await download(t, kitMe)).status).toBe(200);
    expect((await download(t, sam)).status).toBe(503);
    t.advance(11 * MIN);
    expect((await download(t, sam)).status).toBe(200);
  });
});
