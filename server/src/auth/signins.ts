/**
 * Every sign-in, told to every parent at once (the second bypass audit's B1). The kid's phone
 * shows the server's address and its browser reaches the parent pages, so a parent's password
 * seen over a shoulder and typed there loosens everything a parent can. Belay can't stop a correct
 * password, so it makes each use of one plain to every parent, as it happens. Each way a sign-in
 * makes a session goes through here: the sign-in page, the OAuth sign-in screen an AI app opens,
 * the first-run setup link, a parent's invite, and (Phase 12) a caregiver's sign-in and link. Each
 * of a parent's ways can be with Google instead of a password (auth/google.ts): the notice and the
 * activity line say "with Google".
 *
 * - The activity log gets the line, with the kind of browser it was on ("signed in on Chrome on
 *   Android", auth/browsers.ts: what the browser says it is).
 * - Every parent's browsers get a notice, urgent (Web Push's high urgency, so a phone in Doze gets
 *   it at once; it stays on the screen until they act on it): who, on what kind of browser, and
 *   when, and what to do if it wasn't them. A parent's own browsers get "If that wasn't you"; the
 *   other parents', "If that wasn't Sam". Each opens a page of its own (the sign-in's browser in
 *   Settings, or its line on the Activity page), so no later notice takes its place on the screen
 *   (sw.js keeps one per page).
 * - No limit holds one back, not the per-phone limits and not one of its own: making one takes a
 *   parent's (or caregiver's) password, a setup link or an invite, and a flood of them is itself
 *   the alarm. A push service that fails or is unreachable is logged, as for every notice; the
 *   activity log keeps the line either way.
 * - Never the client's address: not in the notice, not in the activity log, not in the session
 *   (docs/privacy.md). It's used for the sign-in limits only, in memory (http.ts).
 * - A caregiver's sign-in tells the parents too, on the same terms: their access can check where
 *   the phone is and read the kid's help requests, so a parent should know at once when it's used,
 *   by them or by anyone with their password; and they sign in rarely (a session lasts 7 days).
 * - A restore drill's scratch copy sends nothing (ops/verify.ts), as it sends no notice at all:
 *   its browsers are the family's real ones.
 *
 * And every lasting way in that a signed-in browser makes, or ends, told the same way (wayInChanged,
 * below): Connect Google, a password, an AI app, a personal access token, notifications on a browser.
 */
import { audit, type Actor } from "../audit.js";
import type { DB } from "../db.js";
import type { Deps } from "../deps.js";
import type { Caregiver } from "../family/caregivers/store.js";
import { drillCopy } from "../ops/verify.js";
import { type Notice, sendNotice } from "../push.js";
import { getSettings } from "../settings.js";
import { oneLine } from "../text.js";
import { formatDateTime } from "../time.js";
import { listParents } from "./parents.js";

/** How a session came to be. */
export type SignIn =
  | {
      kind: "parent";
      parent: { id: string; name: string };
      /** The sign-in page; the OAuth sign-in screen, for an AI app; the first-run setup link; an invite. */
      how: "password" | "ai_app" | "setup" | "invite";
      /** With a Google account linked to the parent instead of a password (auth/google.ts). */
      google?: boolean;
      /** The new session's id: its row in the parent's Settings. */
      sessionId: string;
    }
  | {
      kind: "caregiver";
      caregiver: Pick<Caregiver, "id" | "name">;
      /** Their caregiver sign-in page; their one-time link, first or again (a new password). */
      how: "password" | "join" | "join_again";
    };

const ACTIONS: Record<SignIn["how"], string> = {
  password: "signed_in",
  ai_app: "signed_in",
  setup: "setup",
  invite: "joined",
  join: "joined",
  join_again: "joined",
};

/** The activity log's line for a sign-in, with the kind of browser: its entry's id. */
function logged(deps: Deps, db: DB, signIn: SignIn, browser: string): number {
  const now = deps.now();
  if (signIn.kind === "parent") {
    const actor: Actor = { kind: "parent", parentId: signIn.parent.id };
    return audit(db, now, actor, `parent.${ACTIONS[signIn.how]}`, {
      detail: { browser, ...(signIn.google === true ? { with: "google" } : {}), ...(signIn.how === "ai_app" ? { to: "connect_ai" } : {}) },
    });
  }
  const actor: Actor = { kind: "caregiver", caregiverId: signIn.caregiver.id, name: signIn.caregiver.name };
  return audit(db, now, actor, `caregiver.${ACTIONS[signIn.how]}`, { detail: { browser, ...(signIn.how === "join_again" ? { again: true } : {}) } });
}

/**
 * The notice for one parent's browsers: `Sam signed in on Chrome on Android (Nov 18, 2026, 3:41
 * PM). If that wasn't you, …`, or `Sam signed in with Google on …`. Names are the family's own
 * words, cleaned and capped; the browser, Belay's own few words. A sign-in with Google that wasn't
 * them means someone has their Google account, so that's the password to change.
 */
export function signInNotice(signIn: SignIn, to: { parentId: string }, browser: string, when: string, entryId: number): Notice {
  const title = "Belay: a new sign-in";
  const activity: Notice["url"] = `/activity#entry-${entryId}`;
  if (signIn.kind === "caregiver") {
    const name = oneLine(signIn.caregiver.name, 40) || "A caregiver";
    const did =
      signIn.how === "password"
        ? `${name} signed in to their caregiver page on ${browser}`
        : signIn.how === "join"
          ? `${name} joined as a caregiver, on ${browser}`
          : `${name} chose a new password with a sign-in link, on ${browser}`;
    return { title, body: `${did} (${when}). If that wasn't them, end their access on the Caregivers page.`, url: activity, urgent: true };
  }
  const name = oneLine(signIn.parent.name, 60) || "A parent";
  const own = to.parentId === signIn.parent.id;
  const google = signIn.google === true ? " with Google" : "";
  if (signIn.how === "invite") {
    const body = own
      ? `You joined Belay as a parent${google}, on ${browser} (${when}).`
      : `${name} joined Belay as a parent${google}, on ${browser} (${when}). If you didn't invite them, remove them in Settings.`;
    return { title, body, url: own ? `/settings#browser-${signIn.sessionId}` : activity, urgent: true };
  }
  const did =
    signIn.how === "setup"
      ? `${name} set up Belay${google} on ${browser}`
      : `${name} signed in${google} on ${browser}${signIn.how === "ai_app" ? " to connect an AI app" : ""}`;
  const password = signIn.google === true ? "Google account's password" : "password";
  const advice = own
    ? `If that wasn't you, sign that browser out in Settings${signIn.how === "ai_app" ? ", disconnect any AI app you don't know," : ""} and change your ${password}.`
    : `If that wasn't ${name}, tell them: they can sign it out in their Settings and change their ${password}.`;
  return { title, body: `${did} (${when}). ${advice}`, url: own ? `/settings#browser-${signIn.sessionId}` : activity, urgent: true };
}

/**
 * Records a sign-in that made a session, and tells every parent at once (above). `browser` is the
 * request's kind of browser (auth/browsers.ts), the same words the session keeps. Sends without
 * waiting: the sign-in never waits for a push service.
 */
export function signedIn(deps: Deps, db: DB, signIn: SignIn, browser: string): void {
  const entryId = logged(deps, db, signIn, browser);
  const when = formatDateTime(deps.now(), getSettings(db).timezone);
  tellEveryParent(deps, db, (to) => signInNotice(signIn, to, browser, when, entryId), "A sign-in");
}

/** Each parent's notice to their own browsers, without waiting; none from a restore drill's scratch copy (above). */
/** Each parent's notice, to their browsers, without waiting; none from a restore drill's copy. Also a download's (web/export.ts). */
export function tellEveryParent(deps: Deps, db: DB, notice: (to: { parentId: string }) => Notice, what: string): void {
  if (drillCopy(deps.server)) return;
  for (const parent of listParents(db)) {
    void sendNotice(deps, db, notice({ parentId: parent.id }), { parentId: parent.id }).catch((error: unknown) => {
      deps.log(`${what}'s notices didn't go out: ${error instanceof Error ? error.message : "error"}.`);
    });
  }
}

// ── A lasting way in, made from a browser that's signed in ─────────────

/**
 * A change to a parent's lasting ways in, made from a browser that's signed in already. Someone
 * with a parent's session for a few minutes (a laptop left open; the kid's own phone, after a
 * password seen over a shoulder, whose sign-in told every parent, above) could make a way in that
 * outlasts it, and the session's Sign out wouldn't end it: their own Google account to sign in with
 * (Connect Google); a password, for a parent who signs in only with Google; a new password, which
 * signs the parent out everywhere else; an AI app connected, or a personal access token made, each
 * reading what Settings let AI apps read; or a browser of their own getting Belay's notifications.
 * So each one tells every parent at once, as a sign-in does and on its terms (above): urgent, past
 * every limit, the kind of browser and never the client's address, "If that wasn't you" with the
 * way to undo it to the parent's own browsers, "If that wasn't Sam" to the others'. Disconnect
 * Google ends a way in rather than making one: it tells them too, not urgently.
 */
export type WayIn =
  | { kind: "google_linked" | "google_unlinked" | "password_set" | "password_changed"; browser: string }
  /** The AI app's own name, from its registration: its developer's words (cleaned and capped, in quotes). */
  | { kind: "ai_connected"; app: string }
  /** The token's name: a parent's words. */
  | { kind: "token_made"; token: string; browser: string }
  /** The browser as Settings' list of a parent's browsers names it (push.ts's browserName). */
  | { kind: "notifications_on"; browser: string };

/**
 * The notice for one parent's browsers about a change to a parent's ways in (above). The parent's
 * own open the place in Settings that undoes it; the other parents', its line on the Activity page.
 * No Google account's address: the activity line has it, behind the parent's sign-in.
 */
export function wayInNotice(change: WayIn, parent: { id: string; name: string }, to: { parentId: string }, when: string, entryId: number): Notice {
  const own = to.parentId === parent.id;
  const name = oneLine(parent.name, 60) || "A parent";
  const page = (anchor: "google" | "your-password" | "ai" | "notifications"): Notice["url"] => (own ? `/settings#${anchor}` : `/activity#entry-${entryId}`);
  switch (change.kind) {
    case "google_linked":
      return {
        title: "Belay: Google connected",
        body: own
          ? `You connected a Google account to sign in to Belay, on ${change.browser} (${when}). If that wasn't you, disconnect it and sign out any browser you don't know, in Settings.`
          : `${name} connected a Google account to sign in to Belay, on ${change.browser} (${when}). If that wasn't ${name}, tell them: they can disconnect it in their Settings.`,
        url: page("google"),
        urgent: true,
      };
    case "google_unlinked":
      return {
        title: "Belay: Google disconnected",
        body: own
          ? `You disconnected your Google account from Belay, on ${change.browser} (${when}): it doesn't sign you in now. If that wasn't you, sign out any browser you don't know in Settings.`
          : `${name} disconnected their Google account from Belay, on ${change.browser} (${when}). If that wasn't ${name}, tell them: someone else is signed in as them.`,
        url: page("google"),
        urgent: false,
      };
    case "password_set":
      // Changing a password takes the one before: someone else's, chosen here, the parent can't change.
      return {
        title: "Belay: a new password",
        body: own
          ? `You chose a password for Belay, on ${change.browser} (${when}): it signs you in, as Google does. If that wasn't you, sign out any browser you don't know in Settings, and ask whoever runs this server to reset your password.`
          : `${name} chose a password for Belay, on ${change.browser} (${when}). If that wasn't ${name}, tell them: someone else can sign in as them.`,
        url: page("your-password"),
        urgent: true,
      };
    case "password_changed":
      // It took the password before: whoever it was had that one, and signed the parent out everywhere else.
      return {
        title: "Belay: a new password",
        body: own
          ? `You changed your Belay password on ${change.browser} (${when}), which signed out your other browsers. If that wasn't you, ask whoever runs this server to reset your password: that signs out every browser.`
          : `${name} changed their Belay password on ${change.browser} (${when}). If that wasn't ${name}, someone else has their password: remove ${name} in Settings to stop them, and invite them again.`,
        url: page("your-password"),
        urgent: true,
      };
    case "ai_connected": {
      const app = oneLine(change.app, 40);
      const which = app ? `the AI app “${app}”` : "an AI app";
      return {
        title: "Belay: an AI app connected",
        body: own
          ? `You connected ${which} to Belay (${when}). If that wasn't you, disconnect it and sign out any browser you don't know, in Settings.`
          : `${name} connected ${which} to Belay (${when}). If that wasn't ${name}, disconnect it in Settings, and tell them.`,
        url: page("ai"),
        urgent: true,
      };
    }
    case "token_made": {
      const token = oneLine(change.token, 40);
      const which = token ? `a personal access token, “${token}”,` : "a personal access token";
      return {
        title: "Belay: a new access token",
        body: own
          ? `You made ${which} for an AI app, on ${change.browser} (${when}). If that wasn't you, revoke it and sign out any browser you don't know, in Settings.`
          : `${name} made ${which} for an AI app, on ${change.browser} (${when}). If that wasn't ${name}, revoke it in Settings, and tell them.`,
        url: page("ai"),
        urgent: true,
      };
    }
    case "notifications_on":
      return {
        title: "Belay: notifications on a new browser",
        body: own
          ? `Belay's notifications are on for ${change.browser} now (${when}). If that wasn't you, remove it and sign out any browser you don't know, in Settings.`
          : `${name} turned on Belay's notifications on ${change.browser} (${when}). If that wasn't ${name}, tell them: they can remove it in their Settings.`,
        url: page("notifications"),
        urgent: true,
      };
  }
}

/**
 * Tells every parent at once of a change to a parent's ways in (above), after the activity log has
 * its line (`entryId`). Sends without waiting, as a sign-in does.
 */
export function wayInChanged(deps: Deps, db: DB, change: WayIn, parent: { id: string; name: string }, entryId: number): void {
  const when = formatDateTime(deps.now(), getSettings(db).timezone);
  tellEveryParent(deps, db, (to) => wayInNotice(change, parent, to, when, entryId), "A change to a way in");
}
