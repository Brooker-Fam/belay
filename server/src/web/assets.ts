import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import type { Env, Hono } from "hono";

/** Under /static/, with a content hash in the URL so browsers can cache them for good. */
const FILES = {
  "app.css": "text/css; charset=utf-8",
  "app.js": "text/javascript; charset=utf-8",
  // The chat page's: sending a message and showing the answer as it's written (web/chat.tsx).
  "chat.js": "text/javascript; charset=utf-8",
  "icon.svg": "image/svg+xml",
  // The same mark for a Home Screen, where an SVG won't do: iPhone's (it rounds the corners
  // itself), and the manifests' maskable one, which Android crops to its own shape.
  "touch-icon.png": "image/png",
  "maskable-icon.png": "image/png",
  // Belay's visual language (tokens, type, motion, components) and its drawings, for any page.
  "brand.css": "text/css; charset=utf-8",
  "art.css": "text/css; charset=utf-8",
  // The page about Belay at / (BELAY_LANDING, web/landing.tsx) and its game.
  "landing.css": "text/css; charset=utf-8",
  "landing.js": "text/javascript; charset=utf-8",
} as const;

/**
 * At the site's root and never cached: a service worker controls the pages under its own path,
 * and browsers check both of these for updates.
 */
const ROOT_FILES = {
  "sw.js": "text/javascript; charset=utf-8",
  "manifest.webmanifest": "application/manifest+json",
  // Phase 12: the caregiver pages' own, opening /care from a Home Screen.
  "care.webmanifest": "application/manifest+json",
} as const;

export interface Assets {
  /** URLs with a content hash, so browsers can cache them. */
  urls: { css: string; js: string; icon: string; touchIcon: string; chat: string; brand: string; art: string; landing: { brand: string; art: string; css: string; js: string } };
  mount<E extends Env>(app: Hono<E>): void;
}

function read(name: string): Buffer<ArrayBuffer> {
  return readFileSync(new URL(`../static/${name}`, import.meta.url));
}

export function loadAssets(): Assets {
  const files = Object.entries(FILES).map(([name, type]) => {
    const body = read(name);
    return { name, type, body, version: createHash("sha256").update(body).digest("hex").slice(0, 12) };
  });
  const url = (name: string) => `/static/${name}?v=${files.find((f) => f.name === name)?.version ?? "0"}`;
  // A manifest names its icons by path: they get their versions too, or a Home Screen could keep
  // an old icon for a year (what's under /static/ is cached for good).
  const versioned = (text: string) => text.replace(/"\/static\/([^"?]+)"/g, (path, name: string) => (files.some((f) => f.name === name) ? `"${url(name)}"` : path));
  const rootFiles = Object.entries(ROOT_FILES).map(([name, type]) => ({ name, type, body: versioned(read(name).toString("utf8")) }));
  return {
    urls: {
      css: url("app.css"),
      js: url("app.js"),
      icon: url("icon.svg"),
      touchIcon: url("touch-icon.png"),
      chat: url("chat.js"),
      // The parent and caregiver pages build on brand.css's tokens, and draw with art.css (holds on
      // Getting started, a bare wall where there's nothing yet): both come before app.css.
      brand: url("brand.css"),
      art: url("art.css"),
      landing: { brand: url("brand.css"), art: url("art.css"), css: url("landing.css"), js: url("landing.js") },
    },
    mount(app) {
      for (const f of files) {
        app.get(`/static/${f.name}`, (c) => {
          c.header("Content-Type", f.type);
          c.header("Cache-Control", "public, max-age=31536000, immutable");
          c.header("X-Content-Type-Options", "nosniff");
          return c.body(f.body);
        });
      }
      for (const f of rootFiles) {
        app.get(`/${f.name}`, (c) => {
          c.header("Content-Type", f.type);
          c.header("Cache-Control", "no-cache");
          c.header("X-Content-Type-Options", "nosniff");
          // The service worker needs nothing: it fetches nothing and shows text only.
          if (f.name === "sw.js") c.header("Content-Security-Policy", "default-src 'none'");
          return c.body(f.body);
        });
      }
    },
  };
}
