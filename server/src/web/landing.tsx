/**
 * The page about Belay at `/`, for a visitor without a parent's session cookie, as
 * belaykids.com shows it (BELAY_LANDING=1, docs/server.md). app.ts mounts this only with the
 * setting on, ahead of the parent pages: a request with a session cookie (valid or not) goes on
 * to them exactly as before, so a signed-in parent gets the Phones page and a stale cookie is
 * still sent to sign in. Nothing else changes: /login, /setup, invites, /care, OAuth, MCP and the
 * device API never come here.
 *
 * Where the server hosts families (BELAY_SIGNUP open or invite), the sign-up page moves to
 * /signup (web/routes.tsx), and this page's main button leads there for sign-up or invitation
 * details. Closed or full, it leads existing families to sign in. Before the operator sets up the
 * server, it leads to the steps on the page. Like every page, it links the operator's privacy
 * policy and terms when they're set.
 *
 * Its own CSS and JavaScript come from /static (brand.css, art.css, landing.css, landing.js),
 * under the same headers as every page. Unlike the parent pages it has no noindex: it's meant
 * to be found.
 */
import { Hono } from "hono";
import { signupState } from "../auth/signup.js";
import type { Deps } from "../deps.js";
import type { Assets } from "./assets.js";
import { LandingPage } from "./landing/page.js";
import { newRoute } from "./landing/route.js";
import { type WebEnv, render, sessionCookie } from "./routes.js";

/** Crawlers may read the page about Belay; the device API, MCP and OAuth aren't pages at all. */
export const ROBOTS = ["User-agent: *", "Disallow: /api/", "Disallow: /mcp", "Disallow: /oauth/", ""].join("\n");

export function landingRoutes(deps: Deps, assets: Assets): Hono<WebEnv> {
  const app = new Hono<WebEnv>();
  const cookie = sessionCookie(deps);

  app.get("/", (c, next) => {
    if (cookie.get(c) !== undefined) return next();
    const { config } = deps;
    const view = {
      publicUrl: config.publicUrl,
      route: newRoute(),
      assets: { ...assets.urls.landing, icon: assets.urls.icon, touchIcon: assets.urls.touchIcon },
      signup: { state: signupState(deps.server, config), operator: config.operator },
      legal: { privacy: config.privacyUrl, terms: config.termsUrl },
      chat: config.chat !== null,
    };
    return render(c, <LandingPage view={view} />);
  });

  app.get("/robots.txt", (c) => {
    c.header("Cache-Control", "public, max-age=3600");
    c.header("X-Content-Type-Options", "nosniff");
    return c.text(ROBOTS);
  });

  return app;
}
