/**
 * Settings' "Download our family's data" (family/export.ts): a signed-in parent's POST, after the
 * parent pages' sign-in, same-origin and CSRF checks (web/routes.tsx). Never a GET, and never a
 * caregiver, an AI app or a phone: none of them has a parent's session, and MCP has no such tool.
 *
 * A stolen session could already read the parent pages one by one; this takes everything at once,
 * so each download is made plain, as a sign-in is (auth/signins.ts): a line in the activity log
 * with the kind of browser, and a notice to every parent's browsers, not urgent (nothing changed).
 * The parent who downloaded it is told it was them, and where to sign out a browser they don't
 * know; the others, who it was. A restore drill's copy sends none (ops/verify.ts). A few an hour,
 * per family (Limiters.familyExports), and at most SENDING_AT_ONCE being sent on the whole server:
 * each is held in memory until it's sent, and a server for many families has 512 MB, or less.
 */
import { type Context, Hono } from "hono";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import { audit } from "../audit.js";
import { browserKind } from "../auth/browsers.js";
import { tellEveryParent } from "../auth/signins.js";
import type { DB } from "../db.js";
import type { Deps } from "../deps.js";
import { exportFileName, familyExport } from "../family/export.js";
import type { Notice } from "../push.js";
import { FAMILY_EXPORTS_PER_HOUR } from "../ratelimit.js";
import { getSettings } from "../settings.js";
import { oneLine } from "../text.js";
import { formatDateTime } from "../time.js";
import { fam, type WebEnv } from "./routes.js";

/** Downloads being sent at once, on the whole server: the next waits a minute (503). */
export const SENDING_AT_ONCE = 2;

/**
 * When each download being sent began. The Node server cancels a download's stream when its
 * browser goes away, which ends it here; one still counted after 10 minutes, past any request's
 * time, has gone without saying so, and stops counting.
 */
const sendingBy = new WeakMap<Deps, Set<{ since: number }>>();
const GONE_AFTER_MS = 10 * 60_000;

/** This server's downloads on their way now, after letting go of any gone without saying so. */
function sendingNow(deps: Deps): Set<{ since: number }> {
  let sending = sendingBy.get(deps);
  if (!sending) sendingBy.set(deps, (sending = new Set()));
  const now = deps.now();
  for (const download of sending) if (now - download.since > GONE_AFTER_MS) sending.delete(download);
  return sending;
}

/**
 * The notice for one parent's browsers: `You downloaded your family's data from Belay, on Chrome
 * on Android (Nov 18, 2026, 3:41 PM). If that wasn't you, …`, or `Sam downloaded …` for the other
 * parents. Names are the family's own words, cleaned and capped; the browser, Belay's own few words.
 */
export function exportNotice(by: { id: string; name: string }, to: { parentId: string }, browser: string, when: string, entryId: number): Notice {
  const title = "Belay: a download of your family's data";
  if (to.parentId === by.id) {
    const body = `You downloaded your family's data from Belay, on ${browser} (${when}). If that wasn't you, sign out any browser you don't know in Settings.`;
    return { title, body, url: "/settings#browsers", urgent: false };
  }
  const name = oneLine(by.name, 60) || "A parent";
  const body = `${name} downloaded the family's data from Belay, on ${browser} (${when}). If that wasn't ${name}, tell them: someone else is signed in as them.`;
  return { title, body, url: `/activity#entry-${entryId}`, urgent: false };
}

/** Tells every parent, without waiting: the download never waits for a push service. */
function tellParents(deps: Deps, db: DB, by: { id: string; name: string }, browser: string, now: number, entryId: number): void {
  const when = formatDateTime(now, getSettings(db).timezone);
  tellEveryParent(deps, db, (to) => exportNotice(by, to, browser, when, entryId), "A download");
}

/** `refused` shows the Settings page again with why, as the other settings forms do: here, the limit. */
export function exportWebRoutes(deps: Deps, refused: (c: Context<WebEnv>, error: string, status: ContentfulStatusCode) => Response | Promise<Response>): Hono<WebEnv> {
  const app = new Hono<WebEnv>();

  app.post("/settings/export", (c) => {
    const db = fam(c);
    const session = c.var.session;
    if (!session) throw new Error("no session");
    const sending = sendingNow(deps);
    if (sending.size >= SENDING_AT_ONCE) {
      c.header("Retry-After", "60");
      return refused(c, "Another family's download is on its way from this server right now. Try again in a minute.", 503);
    }
    const verdict = deps.limits.familyExports.hit(db.familyId);
    if (!verdict.ok) {
      const minutes = Math.max(1, Math.ceil(verdict.retryAfterSeconds / 60));
      c.header("Retry-After", String(verdict.retryAfterSeconds));
      return refused(
        c,
        `Your family's data can be downloaded ${FAMILY_EXPORTS_PER_HOUR} times an hour, by all of you together. Try again in ${minutes} minute${minutes === 1 ? "" : "s"}.`,
        429,
      );
    }
    const now = deps.now();
    const chunks = familyExport(db, { now, publicUrl: deps.config.publicUrl, parentId: session.parent.id });
    const browser = browserKind(c.req.header("user-agent"));
    const entryId = audit(db, now, { kind: "parent", parentId: session.parent.id }, "family.exported", { detail: { browser } });
    tellParents(deps, db, session.parent, browser, now, entryId);
    const length = chunks.reduce((n, chunk) => n + chunk.byteLength, 0);
    // Sent a piece at a time, each let go once it's sent; counted until the last piece goes or
    // the browser stops reading.
    const download = { since: now };
    sending.add(download);
    const finish = () => {
      sending.delete(download);
      chunks.length = 0;
    };
    const body = new ReadableStream<Uint8Array>({
      pull(controller) {
        const next = chunks.shift();
        if (next) controller.enqueue(next);
        else {
          controller.close();
          finish();
        }
      },
      cancel() {
        finish();
      },
    });
    return c.body(body, 200, {
      "content-type": "application/json; charset=utf-8",
      "content-length": String(length),
      "content-disposition": `attachment; filename="${exportFileName(db, now)}"`,
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
    });
  });

  return app;
}
