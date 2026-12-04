/** Starts the Belay server. Configuration comes from the environment (docs/server.md). */
import { serve } from "@hono/node-server";
import { createApp } from "./app.js";
import { googleRedirectUri } from "./auth/google.js";
import { newSetupToken } from "./auth/parents.js";
import { dollars } from "./chat/prices.js";
import { ConfigError, loadConfig } from "./config.js";
import { type ServerDb, openDatabase } from "./db.js";
import { makeDeps } from "./deps.js";
import { adoptAgentFiles, cleanAgentTemp } from "./family/agent.js";
import { cleanUp } from "./maintenance.js";
import { serveDegraded } from "./ops/degraded.js";
import { startOps } from "./ops/jobs.js";
import { familyCount, googleOnlyParentCount, needsSetup, operatorFamily } from "./tenancy.js";

function main(): void {
  let config;
  try {
    // A setting that's off because it's set wrong (Sign in with Google's, the chat's) is said, and the server runs.
    config = loadConfig(process.env, (message) => {
      console.warn(message);
    });
  } catch (error) {
    if (error instanceof ConfigError) {
      console.error(error.message);
      process.exit(1);
    }
    throw error;
  }
  let db: ServerDb;
  try {
    db = openDatabase(config.dataDir);
  } catch (error) {
    // Say why on every page and on /healthz, instead of crashing in a loop, and keep trying (ops/degraded.ts).
    serveDegraded(config, error, main, { handleSignals: true });
    return;
  }
  const deps = makeDeps(config, db);
  const app = createApp(deps);

  // Until the server's own family has a parent: on a server that hosts families, sign-up waits for it.
  if (needsSetup(db)) {
    const token = newSetupToken(db, Date.now());
    console.log(`No parent account yet. Open this link within 24 hours to create the first one:\n\n  ${config.publicUrl}/setup?token=${token}\n`);
  }
  if (config.signup !== "closed") {
    const cap = config.maxFamilies === null ? "no cap on families" : `at most ${config.maxFamilies} families`;
    console.log(`This server hosts families: sign-up is ${config.signup === "open" ? "open to anyone" : "by invitation (the signup-link command)"}, ${cap}; ${familyCount(db)} now.`);
  }
  if (config.publicUrl.startsWith("http:")) {
    console.warn("BELAY_PUBLIC_URL is plain http: fine for testing on your own network, but phones and claude.ai need https.");
  }
  if (config.google) {
    console.log(`Sign in with Google is on. Its client's authorized redirect URI in Google Cloud Console must be exactly ${googleRedirectUri(config.publicUrl)}`);
  } else {
    const googleOnly = googleOnlyParentCount(db);
    if (googleOnly > 0) {
      console.warn(
        `${googleOnly} parent${googleOnly === 1 ? " signs" : "s sign"} in only with Google, and Sign in with Google is off: set BELAY_GOOGLE_CLIENT_ID and BELAY_GOOGLE_CLIENT_SECRET, or give them a password with the reset-password command (docs/server.md).`,
      );
    }
  }

  if (config.chat) {
    const b = config.chat.budgets;
    console.log(
      `Belay's chat is on, with ${config.chat.model} through Vercel's AI Gateway: at most ${dollars(b.familyDaily)} a day and ${dollars(b.familyMonthly)} a month for each family, and ${dollars(b.serverMonthly)} a month for the server.`,
    );
  }

  // A caregiver's access that ended gives their phones new policies: each phone's long-poll wakes.
  const changed = (deviceId: string) => {
    deps.waiters.changed(deviceId);
  };
  // The hourly clean-up never throws (maintenance.ts): a throw from a timer would end the server.
  const cleanTemp = () => {
    try {
      cleanAgentTemp(config.agentsDir, Date.now());
    } catch (error) {
      deps.log(`Clearing unfinished uploads of Belay's versions failed: ${error instanceof Error ? error.message : "error"}`);
    }
  };
  cleanUp(db, Date.now(), changed, deps.log);
  // A server from before families kept its versions of Belay in agents/: they're its family's.
  const first = operatorFamily(db);
  if (first) adoptAgentFiles(config.agentsDir, first.id);
  cleanTemp();
  const timer = setInterval(() => {
    cleanUp(db, Date.now(), changed, deps.log);
    cleanTemp();
  }, 3_600_000);
  timer.unref();
  // Daily backups, the server's own health, and telling the parents about it (ops/jobs.ts).
  const stopOps = startOps(deps);

  const server = serve({ fetch: app.fetch, hostname: config.host, port: config.port }, (info) => {
    console.log(`Belay is listening on ${info.address}:${info.port} for ${config.publicUrl}`);
  });
  const stop = () => {
    clearInterval(timer);
    stopOps();
    // Phones holding a long-poll are answered now; they ask again when the server is back.
    deps.waiters.close();
    deps.fixWaiters.close();
    server.close(() => {
      db.close();
      process.exit(0);
    });
  };
  process.on("SIGTERM", stop);
  process.on("SIGINT", stop);
}

main();
