import { pruneChat } from "./chat/store.js";
import { pruneCompanionTexts } from "./companion/texts.js";
import type { DB, ServerDb } from "./db.js";
import { endExpiredCaregivers } from "./family/caregivers/changes.js";
import { pruneCallRecords } from "./family/calls/records.js";
import { pruneLocations } from "./family/location/fixes.js";
import { pruneMobileData } from "./family/mobiledata/store.js";
import { pruneNetwork } from "./family/network/store.js";
import { pruneRequests } from "./family/requests.js";
import { pruneUsage } from "./family/screentime/usage.js";
import { pruneTexts } from "./family/texts/store.js";
import { getSettings } from "./settings.js";
import { eachFamily } from "./tenancy.js";

const DAY = 24 * 3_600_000;

/**
 * Deletes what has expired: sessions, codes, tokens; screen time older than the family keeps it
 * (13 months by default), with the extra time given that long ago; lock_now commands a month
 * old; and where the phone was, as the family keeps it (Phase 4: periodic fixes 7 days, checks 30,
 * arrivals and departures 90, lost-mode fixes until 7 days after lost mode ends, a help request's
 * fix with its request); call records, as the family keeps them (Phase 5: 90 days by default);
 * text alerts after a year, and texts' daily counts after 90 days (Phase 5's texts); network days, as the family keeps them (Phase 3's network logging: 30 days by default); mobile
 * data days, as the family keeps them (Phase 13: 90 days by default); the chat's messages, and
 * what each cost, after 90 days;
 * the kid's requests that wait for no one any more a year after they last changed (help
 * requests stay until the phone is deleted); and the activity log's entries older than the family
 * keeps it (400 days by default). Phase 12: a caregiver's access whose time came ends (their
 * sessions, browsers and link go, and their phones get policies without them: `changed` wakes
 * each phone's long-poll), and their expired sessions and links go. Run hourly; safe to run any time.
 *
 * Each family by itself, with its own settings (hosted-belay.md), then the server's own part:
 * registered AI clients that never completed a connection, in any family. One family's failure
 * (its part rolls back) stops neither the other families' nor the server's part, and nothing here
 * throws: it runs from a timer, where a throw would end the server. A failure goes to the log, by
 * family id, and onto the operator's Server card until a run works (ops/health.ts).
 */
export function cleanUp(server: ServerDb, now: number, changed?: (deviceId: string) => void, log: (message: string) => void = console.error): CleanUpRecord {
  let families = 0;
  let failed = 0;
  let serverPart = false;
  try {
    const all = eachFamily(server);
    families = all.length;
    for (const { family, db } of all) {
      try {
        cleanUpFamily(db, now, changed);
      } catch (error) {
        failed++;
        log(`The hourly clean-up failed for family ${family.id}, and went on with the others: ${reason(error)}`);
      }
    }
  } catch (error) {
    serverPart = true;
    log(`The hourly clean-up couldn't list the families: ${reason(error)}`);
  }
  try {
    // Registered clients that never completed a connection, and sign-ins with Google that never came
    // back from Google (auth/google.ts: 10 minutes each). Both the server's, from before a family is known.
    server.prepare("DELETE FROM oauth_clients WHERE created_at <= ? AND client_id NOT IN (SELECT client_id FROM oauth_grants WHERE client_id IS NOT NULL)").run(now - DAY);
    server.prepare("DELETE FROM google_flows WHERE expires_at <= ?").run(now);
    server.pragma("optimize");
  } catch (error) {
    serverPart = true;
    log(`The hourly clean-up's server part failed: ${reason(error)}`);
  }
  const record: CleanUpRecord = { at: now, families, failed, serverPart };
  lastRuns.set(server, record);
  return record;
}

/** How the last hourly clean-up went: the operator's Server card shows a failure (ops/health.ts). */
export interface CleanUpRecord {
  at: number;
  /** The families it cleaned up, and how many of them failed (each rolled back). */
  families: number;
  failed: number;
  /** Listing the families, or the server's own part, failed. */
  serverPart: boolean;
}

/** Each server's last run: in memory, since the run that comes after a restart says the same. */
const lastRuns = new WeakMap<ServerDb, CleanUpRecord>();

export function lastCleanUp(server: ServerDb): CleanUpRecord | null {
  return lastRuns.get(server) ?? null;
}

/** An error's message for the log: SQLite's and ours name tables and rules, never a row's values. */
function reason(error: unknown): string {
  return error instanceof Error ? error.message : "error";
}

/**
 * One family's part of the hourly clean-up (above), by its own settings. Ending caregivers' access
 * and the deleting each go on if the other fails; then the first failure is thrown.
 */
export function cleanUpFamily(db: DB, now: number, changed?: (deviceId: string) => void): void {
  let failure: { error: unknown } | null = null;
  try {
    endExpiredCaregivers({ db, now, ...(changed ? { changed } : {}) });
  } catch (error) {
    failure = { error };
  }
  deleteExpired(db, now);
  if (failure) throw failure.error;
}

function deleteExpired(db: DB, now: number): void {
  db.transaction(() => {
    db.prepare("DELETE FROM sessions WHERE sessions.family_id = @family AND expires_at <= ?").run(now);
    db.prepare("DELETE FROM oauth_codes WHERE oauth_codes.family_id = @family AND expires_at <= ?").run(now - DAY);
    db.prepare("DELETE FROM access_tokens WHERE access_tokens.family_id = @family AND expires_at IS NOT NULL AND expires_at <= ?").run(now);
    db.prepare("DELETE FROM companion_codes WHERE family_id = @family AND expires_at <= ?").run(now);
    db.prepare("DELETE FROM enrollment_codes WHERE enrollment_codes.family_id = @family AND expires_at <= ? AND (used_at IS NULL OR used_at <= ?)").run(now - 7 * DAY, now - 7 * DAY);
    db.prepare("DELETE FROM invites WHERE invites.family_id = @family AND expires_at <= ?").run(now - 7 * DAY);
    db.prepare("DELETE FROM caregiver_sessions WHERE caregiver_sessions.family_id = @family AND expires_at <= ?").run(now);
    db.prepare("DELETE FROM caregiver_links WHERE caregiver_links.family_id = @family AND (expires_at <= ? OR (used_at IS NOT NULL AND used_at <= ?))").run(now - DAY, now - DAY);
    // Phase 3. A lock_now lasts minutes: a month on, its row says nothing the activity log doesn't.
    const settings = getSettings(db);
    pruneUsage(db, now, settings.usageMonths);
    db.prepare("DELETE FROM commands WHERE commands.family_id = @family AND kind = 'lock_now' AND issued_at <= ? AND (result IS NOT NULL OR replaced_at IS NOT NULL OR expires_at <= ?)").run(now - 30 * DAY, now - 30 * DAY);
    pruneLocations(db, now, settings.locationDays);
    pruneRequests(db, now);
    pruneCallRecords(db, now, settings.callDays);
    pruneTexts(db, now);
    pruneCompanionTexts(db, now);
    pruneNetwork(db, now, settings.networkDays);
    pruneMobileData(db, now, settings.mobileDataDays);
    // The chat's messages, and what each cost, after 90 days (chat/store.ts).
    pruneChat(db, now);
    db.prepare("DELETE FROM audit_log WHERE audit_log.family_id = @family AND at <= ?").run(now - settings.activityDays * DAY);
  }).immediate();
}
