/**
 * Phase 6: updating Belay from the family's server (docs/design/phase6-reliability.md).
 *
 * A parent adds an APK of Belay on a phone's page ("Add a version of Belay", which streams the
 * upload here: web/upload.ts), or a person with the CLI (agent-add): the server keeps the file as
 * agents/<family id>/<sha256>.apk in its data directory, with the version code and name the person
 * gives it: each family's in a folder of its own, so one family's clean-up never removes a file
 * another family keeps (hosted-belay.md). It doesn't parse the APK; the phone checks the package, the version and the signing
 * certificate before installing (docs/protocol.md, "Updates"). A parent then offers one version
 * to a phone, on the parent page or with the CLI: that's a parent's action, never an AI
 * client's. The policy carries the offer (agent_update) while the phone runs an older version.
 */
import { createHash, randomBytes } from "node:crypto";
import { createReadStream, createWriteStream, mkdirSync, readdirSync, renameSync, rmSync, statSync } from "node:fs";
import { mkdir, rename, rm, stat } from "node:fs/promises";
import { join } from "node:path";
import { Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import type { DB } from "../db.js";
import { LIMITS, sha256Hex } from "../device/schemas.js";
import { deviceFacts } from "./devices.js";
import { changePolicy, type Changed, type Person, type PolicyContext } from "./policy.js";

export interface AgentFile {
  sha256: string;
  size: number;
  versionCode: number;
  versionName: string | null;
  addedAt: number;
}

interface FileRow {
  sha256: string;
  size: number;
  version_code: number;
  version_name: string | null;
  added_at: number;
}

const toFile = (r: FileRow): AgentFile => ({ sha256: r.sha256, size: r.size, versionCode: r.version_code, versionName: r.version_name, addedAt: r.added_at });

/** Why a file can't be added or offered, in words for the CLI and the parent page. */
export class AgentFileError extends Error {
  override name = "AgentFileError";
}

/** The file would take the family past what the server keeps for its versions (BELAY_FAMILY_VERSIONS_MB). */
export class AgentQuotaError extends AgentFileError {
  override name = "AgentQuotaError";
}

/** Bytes as whole MB, rounded up: what a parent reads about sizes and room. */
const mb = (bytes: number): number => Math.ceil(bytes / 1024 / 1024);

/** "0.4.0" or "0.4.0-beta.1": what the kid's screen shows ("Belay was updated to version …"). */
export const VERSION_NAME = /^[0-9A-Za-z][0-9A-Za-z.+_-]{0,49}$/;

/** Where a stored file is, by its SHA-256 (already checked to be hex, so it can't name another path). */
export function agentPath(dir: string, sha256: string): string {
  if (!sha256Hex.safeParse(sha256).success) throw new AgentFileError("Not a SHA-256.");
  return join(dir, `${sha256}.apk`);
}

/** A family's id is a UUID (crypto.ts's newId, or migration 020's): it can't name another path. */
const FAMILY_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** A family's own folder in the server's agents folder (config.ts's agentsDir). */
export function familyAgentsDir(agentsDir: string, familyId: string): string {
  if (!FAMILY_ID.test(familyId)) throw new AgentFileError("Not a family.");
  return join(agentsDir, familyId);
}

/**
 * The files a server kept before families (agents/<sha256>.apk) were its one family's: they move
 * into that family's folder, now the operator's. At start; a file already moved stays put.
 */
export function adoptAgentFiles(agentsDir: string, familyId: string): number {
  let names: string[];
  try {
    names = readdirSync(agentsDir);
  } catch {
    return 0;
  }
  const dir = familyAgentsDir(agentsDir, familyId);
  let moved = 0;
  for (const name of names.filter((n) => /^[0-9a-f]{64}\.apk$/.test(n))) {
    mkdirSync(dir, { recursive: true, mode: 0o700 });
    renameSync(join(agentsDir, name), join(dir, name));
    moved++;
  }
  return moved;
}

/** A deleted family's versions of Belay go with it (tenancy.ts's deleteFamily deletes its rows). */
export function removeFamilyAgentFiles(agentsDir: string, familyId: string): void {
  rmSync(familyAgentsDir(agentsDir, familyId), { recursive: true, force: true });
}

/**
 * Adds a version of Belay to the family's folder in `agentsDir`: the file (a path, or a stream such
 * as stdin or a parent's upload) is written to a temporary file there while it's hashed, at most
 * LIMITS.maxAgentBytes, then renamed to <sha256>.apk. The same file added again keeps one copy.
 * `familyBytes` is the most the family's versions take together (config.familyVersionsBytes,
 * which the server and the CLI pass): the oldest go to make room, never one on its way to a phone
 * (offered, and not yet running there), and a file that doesn't fit beside those isn't kept
 * (AgentQuotaError).
 */
export function addAgentFile(
  db: DB,
  agentsDir: string,
  now: number,
  source: string | NodeJS.ReadableStream,
  version: { code: number; name: string | null },
  by: { parentId: string | null },
  maxBytes: number = LIMITS.maxAgentBytes,
  familyBytes: number = Number.POSITIVE_INFINITY,
): Promise<{ file: AgentFile; existed: boolean }> {
  // One at a time, each waiting its turn: each holds up to maxBytes on disk while it's written,
  // and an add prunes. A stalled upload ends at the server's request timeout, and the next goes.
  const run = queue.then(() => addOne(db, familyAgentsDir(agentsDir, db.familyId), now, source, version, by, maxBytes, familyBytes));
  queue = run.catch(() => undefined);
  return run;
}

/** The adds in this process (the server's, or the CLI's own), one after another. */
let queue: Promise<unknown> = Promise.resolve();

async function addOne(
  db: DB,
  dir: string,
  now: number,
  source: string | NodeJS.ReadableStream,
  version: { code: number; name: string | null },
  by: { parentId: string | null },
  maxBytes: number,
  familyBytes: number,
): Promise<{ file: AgentFile; existed: boolean }> {
  if (!Number.isSafeInteger(version.code) || version.code < 1) throw new AgentFileError("The version code is a whole number, 1 or more: Belay's versionCode in android/app/build.gradle.kts.");
  if (version.name !== null && !VERSION_NAME.test(version.name)) {
    throw new AgentFileError("A version name is up to 50 letters, digits and . + _ -, like 0.4.0.");
  }
  await mkdir(dir, { recursive: true, mode: 0o700 });
  const temporary = join(dir, `.adding-${randomBytes(8).toString("hex")}.tmp`);
  const hash = createHash("sha256");
  let size = 0;
  let head = Buffer.alloc(0);
  // A file larger than the family's whole room can't be kept either: it stops there too.
  const most = Math.min(maxBytes, familyBytes);
  const tooLarge =
    most < maxBytes
      ? new AgentQuotaError(`That file is larger than ${mb(most)} MB, the most this server keeps for each family's versions of Belay together.`)
      : new AgentFileError(`That file is larger than ${Math.round(maxBytes / 1024 / 1024)} MB, the most the server keeps.`);
  const counted = new Transform({
    transform(chunk: Buffer, _encoding, done) {
      size += chunk.length;
      if (size > most) {
        done(tooLarge);
        return;
      }
      if (head.length < 4) head = Buffer.concat([head, chunk.subarray(0, 4 - head.length)]);
      hash.update(chunk);
      done(null, chunk);
    },
  });
  try {
    const input = typeof source === "string" ? createReadStream(source) : source;
    await pipeline(input, counted, createWriteStream(temporary, { mode: 0o600 }));
  } catch (error) {
    await rm(temporary, { force: true });
    if (error instanceof AgentFileError) throw error;
    const code = (error as NodeJS.ErrnoException).code;
    if (code === "ENOENT" || code === "EISDIR" || code === "EACCES") throw new AgentFileError(`Can't read that file (${code}).`);
    throw error;
  }
  // An APK is a zip file. That much is checked; the phone checks the rest.
  if (size === 0 || !head.equals(Buffer.from("PK\x03\x04", "latin1"))) {
    await rm(temporary, { force: true });
    throw new AgentFileError(size === 0 ? "That file is empty." : "That isn't an APK: an APK is a zip file, and this one doesn't start like one.");
  }
  const sha256 = hash.digest("hex");
  const known = getAgentFile(db, sha256);
  if (known && known.versionCode !== version.code) {
    await rm(temporary, { force: true });
    throw new AgentFileError(`That file was added before as version ${known.versionCode}. One file has one version code.`);
  }
  // A new file has to fit beside the ones on their way to phones, which stay: the others make
  // room. (A file added again is there already.) The adds go one at a time, so nothing comes between.
  const delivering = known ? 0 : deliveringBytes(db);
  if (!known && delivering + size > familyBytes) {
    await rm(temporary, { force: true });
    throw new AgentQuotaError(
      `There's no room for that file: the versions of Belay offered to your phones and not installed yet take ${mb(delivering)} MB, and this one ${mb(size)} MB, ` +
        `more than the ${mb(familyBytes)} MB this server keeps for each family. Stop offering one on its phone's page to make room, or ask whoever runs this server.`,
    );
  }
  await rename(temporary, agentPath(dir, sha256));
  try {
    db.prepare(
      `INSERT INTO agent_files (family_id, sha256, size, version_code, version_name, added_at, added_by) VALUES (@family, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (family_id, sha256) DO UPDATE SET version_name = COALESCE(excluded.version_name, agent_files.version_name)`,
    ).run(sha256, size, version.code, version.name, now, by.parentId);
  } catch (error) {
    // The family was deleted while its add came, or waited its turn, after its folder went: this
    // add made the folder again. Nothing of a deleted family's stays, file or folder.
    if (!db.prepare("SELECT 1 FROM families WHERE id = @family").get()) await rm(dir, { recursive: true, force: true });
    throw error;
  }
  const file = getAgentFile(db, sha256);
  if (!file) throw new Error("agent file vanished");
  // The file just added stays, even one first added long ago and added again now.
  pruneFamilyFiles(db, dir, KEEP_AGENT_FILES, sha256, familyBytes);
  return { file, existed: known !== null };
}

/**
 * What the family's versions on their way to phones take on the disk: offered, and the phone
 * hasn't run them yet. They stay, whatever else goes. One a phone runs already is kept like any
 * other, while there's room: it's only needed again if an older Belay goes back on over adb.
 */
function deliveringBytes(db: DB): number {
  const row = db
    .prepare<[], { total: number }>(
      `SELECT COALESCE(SUM(size), 0) AS total FROM agent_files f
       WHERE f.family_id = @family AND EXISTS (SELECT 1 FROM agent_offers o WHERE o.family_id = f.family_id AND o.sha256 = f.sha256 AND o.done_at IS NULL)`,
    )
    .get();
  return row?.total ?? 0;
}

/** How many versions of Belay the server keeps, besides any offered to a phone. */
export const KEEP_AGENT_FILES = 10;

/**
 * Keeps the store to the KEEP_AGENT_FILES versions added last, as many of them as fit in
 * `familyBytes` (BELAY_FAMILY_VERSIONS_MB) beside the ones on their way to a phone, and every
 * version on its way to a phone, whatever its age: however many a parent (or someone with a
 * parent's password) adds. The older ones' files and rows go; the phones already installed them,
 * or never will. One a phone runs already goes with its finished offer: the phone's page then
 * shows no update, and the phone the version it runs.
 */
export function pruneAgentFiles(
  db: DB,
  agentsDir: string,
  keep: number = KEEP_AGENT_FILES,
  except: string | null = null,
  familyBytes: number = Number.POSITIVE_INFINITY,
): string[] {
  return pruneFamilyFiles(db, familyAgentsDir(agentsDir, db.familyId), keep, except, familyBytes);
}

/** The same, in the family's own folder. */
function pruneFamilyFiles(db: DB, dir: string, keep: number, except: string | null, familyBytes: number): string[] {
  // Newest first, with `except` (the file just added) first of all: it's one of the ones kept,
  // whatever room is left (an add checked that it fits). The rest stay while they're fewer than
  // `keep` and fit; the first that doesn't, and every one older, go.
  const rest = db
    .prepare<[string], { sha256: string; size: number }>(
      `SELECT sha256, size FROM agent_files f
       WHERE f.family_id = @family AND NOT EXISTS (SELECT 1 FROM agent_offers o WHERE o.family_id = f.family_id AND o.sha256 = f.sha256 AND o.done_at IS NULL)
       ORDER BY f.sha256 = ? DESC, added_at DESC, version_code DESC`,
    )
    .all(except ?? "");
  let used = deliveringBytes(db);
  let kept = 0;
  const old: string[] = [];
  for (const file of rest) {
    const stays = old.length === 0 && kept < keep && (file.sha256 === except || used + file.size <= familyBytes);
    if (stays) {
      kept += 1;
      used += file.size;
    } else old.push(file.sha256);
  }
  // The rows go in one transaction (an offer made meanwhile keeps its row), a file's finished
  // offers first, and each file goes only if its row did, at once, with nothing in between: never
  // a file whose row is still there.
  const finished = db.prepare("DELETE FROM agent_offers WHERE agent_offers.family_id = @family AND sha256 = ? AND done_at IS NOT NULL");
  const remove = db.prepare("DELETE FROM agent_files WHERE agent_files.family_id = @family AND sha256 = ? AND NOT EXISTS (SELECT 1 FROM agent_offers o WHERE o.family_id = @family AND o.sha256 = ?)");
  const deleted = db
    .transaction(() =>
      old.filter((sha256) => {
        finished.run(sha256);
        return remove.run(sha256, sha256).changes === 1;
      }),
    )
    .immediate();
  for (const sha256 of deleted) {
    if (!getAgentFile(db, sha256)) rmSync(agentPath(dir, sha256), { force: true });
  }
  return deleted;
}

/**
 * The temporary files of adds that never finished (the server stopped mid-upload: a restart, a
 * crash, the power): removed once they're older than any upload can take, in every family's
 * folder (and the agents folder itself, as a server before families kept them). At start and hourly.
 */
export function cleanAgentTemp(agentsDir: string, now: number, olderThanMs = 3_600_000): number {
  let removed = cleanTempIn(agentsDir, now, olderThanMs);
  let names: string[];
  try {
    names = readdirSync(agentsDir);
  } catch {
    return removed;
  }
  for (const name of names.filter((n) => FAMILY_ID.test(n))) removed += cleanTempIn(join(agentsDir, name), now, olderThanMs);
  return removed;
}

function cleanTempIn(dir: string, now: number, olderThanMs: number): number {
  let removed = 0;
  let names: string[];
  try {
    names = readdirSync(dir);
  } catch {
    return 0;
  }
  for (const name of names) {
    if (!/^\.adding-[0-9a-f]+\.tmp$/.test(name)) continue;
    const path = join(dir, name);
    try {
      if (now - statSync(path).mtimeMs > olderThanMs) {
        rmSync(path, { force: true });
        removed++;
      }
    } catch {
      // Gone already, or being written: the next clean-up looks again.
    }
  }
  return removed;
}

export function getAgentFile(db: DB, sha256: string): AgentFile | null {
  const row = db.prepare<[string], FileRow>("SELECT sha256, size, version_code, version_name, added_at FROM agent_files WHERE agent_files.family_id = @family AND sha256 = ?").get(sha256);
  return row ? toFile(row) : null;
}

/** Newest version first. */
export function listAgentFiles(db: DB): AgentFile[] {
  return db
    .prepare<[], FileRow>("SELECT sha256, size, version_code, version_name, added_at FROM agent_files WHERE agent_files.family_id = @family ORDER BY version_code DESC, added_at DESC")
    .all()
    .map(toFile);
}

/** "0.4.0 (version 4)" */
export function versionWords(file: Pick<AgentFile, "versionCode" | "versionName">): string {
  return file.versionName ? `${file.versionName} (version ${file.versionCode})` : `version ${file.versionCode}`;
}

/** What the phone last said about the update offered to it (enforcement.agent_update). */
export type UpdateState = "downloading" | "checking" | "installing" | "failed" | "done";

export interface Offer {
  file: AgentFile;
  offeredAt: number;
  offeredBy: string | null;
  /** The phone's last report about this version, if any. */
  state: UpdateState | null;
  /** The phone's words when it failed: untrusted. */
  problem: string | null;
  stateAt: number | null;
  reportedAt: number | null;
  installingAt: number | null;
  /** When the phone first ran this version or a newer one. */
  doneAt: number | null;
  /** Whether the policy offers it now: the phone runs an older version. */
  sent: boolean;
}

interface OfferRow extends FileRow {
  offered_at: number;
  offered_by_name: string | null;
  state: UpdateState | null;
  problem: string | null;
  state_at: number | null;
  reported_at: number | null;
  installing_at: number | null;
  done_at: number | null;
}

export function currentOffer(db: DB, deviceId: string): Offer | null {
  const row = db
    .prepare<[string], OfferRow>(
      `SELECT f.sha256, f.size, f.version_code, f.version_name, f.added_at, o.offered_at, p.name AS offered_by_name, o.state, o.problem, o.state_at,
              o.reported_at, o.installing_at, o.done_at
       FROM agent_offers o JOIN agent_files f ON f.family_id = o.family_id AND f.sha256 = o.sha256 LEFT JOIN parents p ON p.family_id = o.family_id AND p.id = o.offered_by WHERE o.family_id = @family AND o.device_id = ?`,
    )
    .get(deviceId);
  if (!row) return null;
  const running = deviceFacts(db, deviceId)?.agent_version_code;
  return {
    file: toFile(row),
    offeredAt: row.offered_at,
    offeredBy: row.offered_by_name,
    state: row.state,
    problem: row.problem,
    stateAt: row.state_at,
    reportedAt: row.reported_at,
    installingAt: row.installing_at,
    doneAt: row.done_at,
    sent: running === undefined || running < row.version_code,
  };
}

/** Whether a version can't replace what the phone runs: Android refuses an older or equal version code. */
export function notNewer(db: DB, deviceId: string, file: Pick<AgentFile, "versionCode">): number | null {
  const running = deviceFacts(db, deviceId)?.agent_version_code;
  return running !== undefined && running >= file.versionCode ? running : null;
}

/**
 * Offers a version of Belay to one phone: the next policy it gets carries it, and the phone
 * downloads, checks and installs it. A parent's action, or the CLI's as a person: never an AI
 * client's. `notNewerThan`: the version the phone runs, when it isn't older than this one.
 */
export function offerAgent(ctx: PolicyContext, deviceId: string, sha256: string, who: Person): Changed<{ file: AgentFile; notNewerThan: number | null }> {
  if ((who as { kind: string }).kind === "ai") throw new Error("Only a person offers an update of Belay");
  const file = getAgentFile(ctx.db, sha256);
  if (!file) throw new AgentFileError("There's no such version of Belay on the server. Add it with agent-add first.");
  return changePolicy(ctx, deviceId, who, (log) => {
    ctx.db
      .prepare(
        `INSERT INTO agent_offers (family_id, device_id, sha256, offered_at, offered_by) VALUES (@family, ?, ?, ?, ?)
         ON CONFLICT (device_id) DO UPDATE SET sha256 = excluded.sha256, offered_at = excluded.offered_at, offered_by = excluded.offered_by,
           state = NULL, problem = NULL, state_at = NULL, reported_at = NULL, installing_at = NULL, done_at = NULL, failure_told_at = NULL`,
      )
      .run(deviceId, sha256, ctx.now, who.kind === "parent" ? who.parentId : null);
    log("agent.offered", { version_code: file.versionCode, version_name: file.versionName ?? undefined, sha256 });
    return { file, notNewerThan: notNewer(ctx.db, deviceId, file) };
  });
}

/** Stops offering the update: the phone's next policy has none. A person's action. */
export function withdrawOffer(ctx: PolicyContext, deviceId: string, who: Person): Changed<{ withdrawn: boolean }> {
  if ((who as { kind: string }).kind === "ai") throw new Error("Only a person changes an update of Belay");
  return changePolicy(ctx, deviceId, who, (log) => {
    const offer = currentOffer(ctx.db, deviceId);
    if (!offer) return { withdrawn: false };
    ctx.db.prepare("DELETE FROM agent_offers WHERE agent_offers.family_id = @family AND device_id = ?").run(deviceId);
    log("agent.withdrawn", { version_code: offer.file.versionCode, version_name: offer.file.versionName ?? undefined });
    return { withdrawn: true };
  });
}

/**
 * The file the policy offers this phone right now, for its download (GET /api/v1/agent/<sha256>.apk),
 * or null: then it's a 404, whatever the file.
 */
export async function offeredFile(db: DB, agentsDir: string, deviceId: string, sha256: string): Promise<{ path: string; size: number } | null> {
  const offer = currentOffer(db, deviceId);
  if (!offer?.sent || offer.file.sha256 !== sha256) return null;
  const path = agentPath(familyAgentsDir(agentsDir, db.familyId), sha256);
  try {
    const info = await stat(path);
    return info.isFile() && info.size === offer.file.size ? { path, size: info.size } : null;
  } catch {
    return null;
  }
}
