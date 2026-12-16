/**
 * Phase 5's texts on the parent pages: a phone's Texts tab. Mounted inside the parent pages
 * (web/routes.tsx), after the sign-in and CSRF checks, so every form here is a signed-in parent's,
 * with the session's CSRF token. Turning texts on or off, the tier and the self-harm alerts go
 * through family/texts/changes.ts, "This was a mistake" too; "Add as contact" and "Block" through
 * family/calls/changes.ts's saveContact and blockNumber, as the Calls tab's do: each checks it, logs
 * it in the activity log and bumps the policy. A refused one shows the tab again with why.
 */
import { type Context, Hono } from "hono";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import type { Deps } from "../deps.js";
import { blockNumber, saveContact } from "../family/calls/changes.js";
import { callSettings, listContacts, listNumbers, numbersOf } from "../family/calls/store.js";
import { getDevice } from "../family/devices.js";
import { type PolicyContext, RuleRefused } from "../family/policy.js";
import { addDays, dateIn } from "../family/screentime/days.js";
import { markTextMistake, setTexts } from "../family/texts/changes.js";
import { listTextAlerts, textCounts, textSettings, textsKept } from "../family/texts/store.js";
import { getSettings } from "../settings.js";
import { TextsPage } from "./pages/texts.js";
import { fam, first, render, type WebEnv } from "./routes.js";
import type { View } from "./ui.js";

type WebContext = Context<WebEnv>;
type Form = Record<string, string | File | (string | File)[]>;

export interface TextsWebHelpers {
  view: (c: WebContext) => View;
  message: (c: WebContext, title: string, text: string, status?: ContentfulStatusCode, link?: { href: string; label: string }) => Promise<Response>;
}

/** How many alerts the tab shows. */
const SHOWN_ALERTS = 100;

const SAVED: Record<string, string> = {
  texts_on: "Text monitoring is on. Belay starts reading new texts when the phone gets this update. Earlier texts stay private.",
  texts_off: "Text monitoring is off. Belay stops reading texts and gives up access when the phone gets this update.",
  saved: "Saved. The phone gets it within seconds if it's online.",
  mistake: "Marked as a mistake. If Belay kept the message, it's deleted.",
  contact: "Added as a contact. Once the phone has it, Belay counts their texts by name, and no longer treats them as someone who isn't a contact.",
  blocked: "Blocked: Android blocks their calls and texts once the phone gets this, within seconds if it's online. Unblock them on the Calls tab.",
};

class FormProblem extends Error {}

export function textsWebRoutes(deps: Deps, h: TextsWebHelpers): Hono<WebEnv> {
  const app = new Hono<WebEnv>();
  const ctx = (c: WebContext): PolicyContext => ({
    db: fam(c),
    now: deps.now(),
    changed: (id) => {
      deps.waiters.changed(id);
    },
  });
  const asParent = (c: WebContext) => {
    const session = c.var.session;
    if (!session) throw new Error("no session");
    return { kind: "parent", parentId: session.parent.id } as const;
  };
  const deviceOf = (c: WebContext) => {
    const db = fam(c);
    return getDevice(db, c.req.param("id") ?? "", getSettings(db), deps.now());
  };
  const noPhone = (c: WebContext) => h.message(c, "No such phone", "It may have been deleted.", 404, { href: "/", label: "Back to phones" });

  const page = (c: WebContext, deviceId: string, extra: { error?: string } = {}, status: ContentfulStatusCode = 200) => {
    const db = fam(c);
    const now = deps.now();
    const settings = getSettings(db);
    const device = getDevice(db, deviceId, settings, now);
    if (!device) return noPhone(c);
    return render(
      c,
      <TextsPage
        view={h.view(c)}
        data={{
          device,
          settings: textSettings(db, device.id),
          aiAlerts: settings.aiScopes.text_alerts,
          report: device.enforcement?.texts ?? null,
          alerts: listTextAlerts(db, device.id, { limit: SHOWN_ALERTS }),
          // The phone's days: the family's last 7, today's included.
          counts: textCounts(db, device.id, addDays(dateIn(now, settings.timezone), -6)),
          contacts: listContacts(db, device.id),
          privateNumbers: listNumbers(db, device.id, "private").length,
          kept: textsKept(db, device.id),
          calls: { on: callSettings(db, device.id)?.enabled === true, blocked: numbersOf(db, device.id, "blocked") },
        }}
        message={extra.error ? undefined : SAVED[c.req.query("saved") ?? ""]}
        error={extra.error}
      />,
      status,
    );
  };

  /** A change from a form: saved and back to the tab, or the tab again with why not. */
  const change = async (c: WebContext, apply: (body: Form, deviceId: string) => string, section: string) => {
    const device = deviceOf(c);
    if (!device) return noPhone(c);
    const body = await c.req.parseBody({ all: true });
    let saved: string;
    try {
      saved = apply(body, device.id);
    } catch (error) {
      if (error instanceof FormProblem || error instanceof RuleRefused) return page(c, device.id, { error: error.message }, 400);
      throw error;
    }
    return c.redirect(`/devices/${device.id}/texts?saved=${saved}#${section}`);
  };

  app.get("/devices/:id/texts", (c) => {
    const device = deviceOf(c);
    if (!device) return noPhone(c);
    return page(c, device.id);
  });

  /** The tier and the self-harm alerts (a box left unticked is off); with enabled=1, texts are turned on too. */
  app.post("/devices/:id/texts", (c) =>
    change(
      c,
      (body, deviceId) => {
        const tier = first(body, "tier");
        if (tier !== "1" && tier !== "2" && tier !== "3") throw new FormProblem("Choose what Belay sends: who and when, alerts, or alerts with the message.");
        const turningOn = first(body, "enabled") === "1";
        const done = setTexts(ctx(c), deviceId, { ...(turningOn ? { enabled: true } : {}), tier: Number(tier), selfHarmAlerts: first(body, "self_harm") === "1" }, asParent(c));
        return turningOn && !done.result.already ? "texts_on" : "saved";
      },
      "texts",
    ),
  );

  app.post("/devices/:id/texts/off", (c) =>
    change(
      c,
      (_body, deviceId) => {
        setTexts(ctx(c), deviceId, { enabled: false }, asParent(c));
        return "texts_off";
      },
      "texts",
    ),
  );

  app.post("/devices/:id/texts/alerts/:aid/mistake", (c) =>
    change(
      c,
      (_body, deviceId) => {
        markTextMistake(ctx(c), deviceId, c.req.param("aid"), asParent(c));
        return "mistake";
      },
      "alerts",
    ),
  );

  /**
   * "Block", from an alert: the calls' block list (blocks texts too), as the Calls tab's "Block".
   * Tightening, but the form is a parent's like the rest of the tab; refused in words for a contact's
   * number, 911, 988 or a private number (calls/changes.ts).
   */
  app.post("/devices/:id/texts/blocked", (c) =>
    change(
      c,
      (body, deviceId) => {
        blockNumber(ctx(c), deviceId, first(body, "number").trim(), asParent(c));
        return "blocked";
      },
      "alerts",
    ),
  );

  /**
   * "Add as contact", from an alert or a count: the number, the name the kid sees, texts allowed and
   * calls unless unticked. Adding a contact loosens who may call (while calls are on), so it's a
   * parent's alone, as on the Calls tab, and in the activity log.
   */
  app.post("/devices/:id/texts/contacts", (c) =>
    change(
      c,
      (body, deviceId) => {
        const number = first(body, "number").trim();
        if (!number) throw new FormProblem("Give the contact a number, in international form, like +15555550100.");
        saveContact(ctx(c), deviceId, { name: first(body, "name"), numbers: [number], calls: first(body, "calls") === "1", texts: true, parent: false }, asParent(c));
        return "contact";
      },
      "alerts",
    ),
  );

  return app;
}
