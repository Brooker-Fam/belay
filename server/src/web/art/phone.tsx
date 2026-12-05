/**
 * A drawn phone, in HTML and CSS (art.css's .bl-phone), with made-up content on its screen.
 * Never a screenshot. It's one image to a screen reader: `label` says what the screen shows,
 * and what's drawn inside is decoration.
 */
import { readFileSync } from "node:fs";
import { raw } from "hono/html";
import type { FC, PropsWithChildren } from "hono/jsx";

export const Phone: FC<PropsWithChildren<{ label: string; time?: string; class?: string }>> = ({ label, time = "4:05", class: extra, children }) => (
  <div class={`bl-phone${extra ? ` ${extra}` : ""}`} role="img" aria-label={label}>
    <div class="bl-phone-screen">
      <div class="bl-phone-status">
        <span>{time}</span>
        <span class="bl-phone-icons">
          <i />
          <i />
          <i />
        </span>
      </div>
      <div class="bl-phone-body">{children}</div>
      <span class="bl-phone-home" />
    </div>
  </div>
);

/**
 * What's inside static/icon.svg (the tab's icon and a Home Screen's), drawn as it is so the two
 * never differ: Belay's own file, with no ids to clash when a page shows the mark twice.
 */
const MARK = readFileSync(new URL("../../static/icon.svg", import.meta.url), "utf8")
  .trim()
  .replace(/^<svg[^>]*>|<\/svg>$/g, "");

/**
 * Belay's mark, the rope B: one orange rope tied into a B on Belay's teal, its bottom strand over
 * the stem's end and out as a tail of slack, the end taped.
 */
export const Mark: FC<{ size?: number }> = ({ size = 32 }) => (
  <svg class="bl-mark" viewBox="0 0 64 64" width={size} height={size} aria-hidden="true" focusable="false">
    {raw(MARK)}
  </svg>
);
