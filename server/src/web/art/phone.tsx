/**
 * A drawn phone, in HTML and CSS (art.css's .bl-phone), with made-up content on its screen.
 * Never a screenshot. It's one image to a screen reader: `label` says what the screen shows,
 * and what's drawn inside is decoration.
 */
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

/** Belay's mark: the B on a teal tile, as in static/icon.svg. */
export const Mark: FC<{ size?: number }> = ({ size = 32 }) => (
  <svg class="bl-mark" viewBox="0 0 64 64" width={size} height={size} aria-hidden="true" focusable="false">
    <rect width="64" height="64" rx="16" class="bl-mark-tile" />
    <path d="M21 13V51H36a9.5 9.5 0 0 0 0-19H21M21 32H34a9.5 9.5 0 0 0 0-19H21" class="bl-mark-b" />
  </svg>
);
