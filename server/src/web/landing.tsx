/**
 * The page about Belay at `/`, for a visitor without a parent's session cookie, as
 * belaykids.com shows it (BELAY_LANDING=1, docs/server.md). app.ts mounts this only with the
 * setting on, ahead of the parent pages: a request with a session cookie (valid or not) goes on
 * to them exactly as before, so a signed-in parent gets the Phones page and a stale cookie is
 * still sent to sign in. Nothing else changes: /login, /setup, invites, /care, OAuth, MCP and the
 * device API never come here.
 *
 * Its own CSS and JavaScript come from /static (brand.css, art.css, landing.css, landing.js),
 * under the same headers as every page. Unlike the parent pages it has no noindex: it's meant
 * to be found.
 */
import { Hono } from "hono";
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
    const view = {
      publicUrl: deps.config.publicUrl,
      route: newRoute(),
      assets: { ...assets.urls.landing, icon: assets.urls.icon },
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
