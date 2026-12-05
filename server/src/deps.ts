import type { Config } from "./config.js";
import { type ServerDb, familyDb } from "./db.js";
import { createFixWaiters, type FixWaiters } from "./device/fixwaiters.js";
import { createWaiters, type Waiters } from "./device/waiters.js";
import { policyVersion } from "./family/policy.js";
import { createLimiters, type Limiters } from "./ratelimit.js";
import { familyOf } from "./tenancy.js";

/** How long a parent's "Check now" (a caregiver's check, and MCP's locate_now) waits for the phone's answer: its fix, or that it couldn't. */
export const LOCATE_WAIT_MS = 60_000;

/** What every part of the server is handed, so tests can swap the clock and the network. */
export interface Deps {
  config: Config;
  /**
   * The whole database, every family's (docs/design/hosted-belay.md). A request gets its family's
   * handle from the secret it carries (tenancy.ts); no data function takes this one.
   */
  server: ServerDb;
  now: () => number;
  limits: Limiters;
  /** Phones waiting for a new policy (the long-poll). */
  waiters: Waiters;
  /** Phase 4: checks waiting for the phone's answer: the fix, or that it couldn't. */
  fixWaiters: FixWaiters;
  /** How long a check waits for the phone's answer (60 seconds; tests make it short). */
  locateWaitMs: number;
  /**
   * The server's outbound requests: reading the Client ID Metadata Document of an allowlisted
   * AI client (claude.ai's), which carries no family data; sending Web Push notices to the
   * parents' own browsers, end-to-end encrypted, at the push services those browsers use; and,
   * when a parent signs in with Google, Google's token endpoint (auth/google.ts), with the code
   * and the family's own OAuth client, and no family data; and, on a server with an AI Gateway
   * key, the chat's model calls to Vercel's AI Gateway (chat/gateway.ts): what a parent who
   * accepted the chat's consent card types, and the family data the chat reads for them, as the
   * family's AI access in Settings allows, with zero data retention asked for on every call.
   */
  fetch: typeof fetch;
  log: (message: string) => void;
}

export function makeDeps(config: Config, server: ServerDb, overrides: Partial<Omit<Deps, "config" | "server">> = {}): Deps {
  const now = overrides.now ?? Date.now;
  // A phone's version, in its own family: the long-poll wakes a phone the server already knows.
  const versionOf = (deviceId: string) => {
    const family = familyOf.phoneId(server, deviceId);
    return family && !family.disabled ? policyVersion(familyDb(server, family.id), deviceId) : null;
  };
  return {
    config,
    server,
    now,
    limits: overrides.limits ?? createLimiters(now),
    waiters: overrides.waiters ?? createWaiters(versionOf),
    fixWaiters: overrides.fixWaiters ?? createFixWaiters(),
    locateWaitMs: overrides.locateWaitMs ?? LOCATE_WAIT_MS,
    fetch: overrides.fetch ?? ((input, init) => fetch(input, init)),
    log:
      overrides.log ??
      ((message) => {
        console.log(message);
      }),
  };
}
