import { Hono, type Context } from "hono";
import { nameLine, sameName } from "../text.js";
import { z } from "zod";
import {
  cancelCompanionCode, createCompanionCode, listCompanions, pendingCompanionCodes,
  replyToCompanion, revokeCompanion, setCompanionAgreement, setCompanionTexts,
} from "../companion/store.js";
import type { Deps } from "../deps.js";
import { fam, render, type WebEnv } from "./routes.js";
import { CompanionCodePage, CompanionPage, NewCompanionPage } from "./pages/companions.js";
import type { View } from "./ui.js";
import { MessagePage } from "./pages/auth.js";

type WebContext = Context<WebEnv>;
const text = (max: number) => z.string().trim().min(1).max(max);
const code = z.object({ name: text(60).transform((s) => nameLine(s, 60)).pipe(z.string().min(1)) });
const cancel = z.object({ hash: z.string().regex(/^[0-9a-f]{64}$/) });
const texts = z.discriminatedUnion("enabled", [
  z.strictObject({ _csrf: z.string(), enabled: z.literal("1") }),
  z.strictObject({ _csrf: z.string(), enabled: z.literal("0"), confirm: z.literal("delete") }),
]);
const disconnect = z.object({ confirm: z.literal("remove") });
const agreement = z.object({ agreement: z.string().trim().max(2000) });
const answer = z.object({ reply: text(500), back: z.enum(["requests", "phone"]).optional() });

function parent(c: WebContext) {
  if (!c.var.session) throw new Error("Parent session required");
  return c.var.session.parent.id;
}

export function companionWebRoutes(deps: Deps, view: (c: WebContext) => View) {
  const app = new Hono<WebEnv>();
  const invalid = (c: WebContext, message: string, status: 400 | 404 | 409 = 400) =>
    render(c, <MessagePage view={view(c)} title="Nothing changed" message={message} link={{ href: "/", label: "Back to phones" }} />, status);
  const gone = (c: WebContext) => invalid(c, "This phone has been disconnected or isn’t available.", 404);

  app.get("/companions/new", (c) =>
    render(c, <NewCompanionPage view={view(c)} pending={pendingCompanionCodes(fam(c), deps.now())} />));
  app.post("/companions", async (c) => {
    const form = code.safeParse(await c.req.parseBody({ all: true }));
    if (!form.success) return invalid(c, "Give the phone a name between 1 and 60 characters.");
    const db = fam(c);
    const now = deps.now();
    const taken = (p: { name: string }) => sameName(form.data.name, p.name);
    if (pendingCompanionCodes(db, now).some(taken) || listCompanions(db).some(taken)) {
      return invalid(c, "That name is in use. Choose a different name or cancel the waiting code.", 409);
    }
    const made = createCompanionCode(db, now, parent(c), form.data.name);
    return render(c, <CompanionCodePage view={view(c)} name={form.data.name} code={made} server={deps.config.publicUrl} />);
  });
  app.post("/companions/cancel", async (c) => {
    const form = cancel.safeParse(await c.req.parseBody({ all: true }));
    if (!form.success) return invalid(c, "Choose a pairing code.");
    if (!cancelCompanionCode(fam(c), deps.now(), parent(c), form.data.hash)) return invalid(c, "That code is no longer waiting.", 409);
    return c.redirect("/companions/new");
  });
  app.get("/companions/:id", (c) => {
    const phone = listCompanions(fam(c)).find((p) => p.id === c.req.param("id"));
    if (!phone) return gone(c);
    return render(c, <CompanionPage view={view(c)} phone={phone} saved={c.req.query("saved")} />);
  });
  app.post("/companions/:id/texts", async (c) => {
    const form = texts.safeParse(await c.req.parseBody({ all: true }));
    if (!form.success) return invalid(c, "Choose whether to enable alerts or confirm their deletion.");
    const id = c.req.param("id");
    if (!setCompanionTexts(fam(c), deps.now(), parent(c), id, form.data.enabled === "1")) return gone(c);
    return c.redirect(`/companions/${id}#texts`);
  });
  app.post("/companions/:id/agreement", async (c) => {
    const form = agreement.safeParse(await c.req.parseBody({ all: true }));
    if (!form.success) return invalid(c, "Use up to 2,000 characters for the agreement.");
    const id = c.req.param("id");
    if (!setCompanionAgreement(fam(c), deps.now(), parent(c), id, form.data.agreement)) return gone(c);
    return c.redirect(`/companions/${id}?saved=agreement`);
  });
  app.post("/companions/:id/requests/:request/reply", async (c) => {
    const form = answer.safeParse(await c.req.parseBody({ all: true }));
    if (!form.success) return invalid(c, "Write a reply between 1 and 500 characters.");
    const { id, request } = c.req.param();
    if (!replyToCompanion(fam(c), deps.now(), parent(c), id, request, form.data.reply)) {
      return invalid(c, "That request was already answered or removed. Refresh your inbox.", 409);
    }
    return c.redirect(form.data.back === "requests" ? "/requests?saved=companion_reply" : `/companions/${id}?saved=reply`);
  });
  app.post("/companions/:id/disconnect", async (c) => {
    if (!disconnect.safeParse(await c.req.parseBody({ all: true })).success) return invalid(c, "Confirm that you want to remove this phone.");
    if (!revokeCompanion(fam(c), deps.now(), parent(c), c.req.param("id"))) return gone(c);
    return c.redirect("/");
  });
  return app;
}
