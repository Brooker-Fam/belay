/**
 * Small line icons for the parent pages' menu and buttons: drawn here, 24 units square, in the
 * text's colour. They only decorate words that are always beside them, so screen readers skip them.
 */
import type { FC } from "hono/jsx";

const PATHS = {
  phone: () => (
    <>
      <rect x="6.5" y="2.75" width="11" height="18.5" rx="2.75" />
      <path d="M10.5 18h3" />
    </>
  ),
  inbox: () => (
    <>
      <path d="M4 13.5 6.3 6.2A2.5 2.5 0 0 1 8.7 4.5h6.6a2.5 2.5 0 0 1 2.4 1.7l2.3 7.3V18a2.5 2.5 0 0 1-2.5 2.5h-11A2.5 2.5 0 0 1 4 18z" />
      <path d="M4 13.5h4.2l1.3 2.25h5l1.3-2.25H20" />
    </>
  ),
  proposal: () => (
    <>
      <path d="M9 4.5H7.5A2.5 2.5 0 0 0 5 7v11.5A2.5 2.5 0 0 0 7.5 21h9a2.5 2.5 0 0 0 2.5-2.5V7a2.5 2.5 0 0 0-2.5-2.5H15" />
      <rect x="9" y="3" width="6" height="3.5" rx="1.25" />
      <path d="m9 13.5 2.2 2.2L15.5 11" />
    </>
  ),
  chat: () => <path d="M7 4h10a2.5 2.5 0 0 1 2.5 2.5v8A2.5 2.5 0 0 1 17 17h-5.5l-4.5 3.5V17a2.5 2.5 0 0 1-2.5-2.5v-8A2.5 2.5 0 0 1 7 4z" />,
  more: () => (
    <>
      <circle cx="5.5" cy="12" r="1.6" class="icon-fill" />
      <circle cx="12" cy="12" r="1.6" class="icon-fill" />
      <circle cx="18.5" cy="12" r="1.6" class="icon-fill" />
    </>
  ),
  activity: () => <path d="M3 12.5h3.8l2.4-6.5 5 13 2.6-6.5H21" />,
  timeline: () => (
    <>
      <circle cx="6.5" cy="6" r="2" />
      <circle cx="6.5" cy="18" r="2" />
      <path d="M6.5 8v8M11.5 6h8M11.5 12h6M11.5 18h8" />
    </>
  ),
  /* A peak with a flag on it: a stage reached. */
  stages: () => (
    <>
      <path d="m2.5 20 6.8-11 3.7 6 2.2-3.2L21.5 20z" />
      <path d="M9.3 9V3.5l4.2 1.6-4.2 1.6" />
    </>
  ),
  people: () => (
    <>
      <circle cx="9" cy="8" r="3.25" />
      <path d="M3 20a6 6 0 0 1 12 0" />
      <circle cx="17" cy="9" r="2.5" />
      <path d="M15.8 14.2A4.8 4.8 0 0 1 21.5 19" />
    </>
  ),
  add: () => (
    <>
      <circle cx="12" cy="12" r="8.75" />
      <path d="M12 8v8M8 12h8" />
    </>
  ),
  settings: () => (
    <>
      <path d="M4 7h8.5M18.5 7H20M4 17h1.5M11.5 17H20" />
      <circle cx="15.5" cy="7" r="2.5" />
      <circle cx="8.5" cy="17" r="2.5" />
    </>
  ),
  signout: () => (
    <>
      <path d="M13.5 4.5h-6A2.5 2.5 0 0 0 5 7v10a2.5 2.5 0 0 0 2.5 2.5h6" />
      <path d="M10 12h10.5M17 8.5l3.5 3.5-3.5 3.5" />
    </>
  ),
  close: () => <path d="M6.5 6.5l11 11M17.5 6.5l-11 11" />,
  chevron: () => <path d="m9.5 6 6 6-6 6" />,
  /* The kinds of request: an app, more time, the family agreement, a contact (a talk is chat's bubble). */
  app: () => (
    <>
      <rect x="4" y="4" width="7" height="7" rx="2" />
      <rect x="13" y="4" width="7" height="7" rx="2" />
      <rect x="4" y="13" width="7" height="7" rx="2" />
      <rect x="13" y="13" width="7" height="7" rx="3.5" />
    </>
  ),
  time: () => (
    <>
      <circle cx="12" cy="12.5" r="8.25" />
      <path d="M12 8v4.75l3 2" />
    </>
  ),
  agreement: () => (
    <>
      <path d="M7.5 3.5h6.5l4.5 4.5v10A2.5 2.5 0 0 1 16 20.5H7.5A2.5 2.5 0 0 1 5 18V6a2.5 2.5 0 0 1 2.5-2.5z" />
      <path d="M13.5 3.5V8h5M8.5 12.5h7M8.5 16h5" />
    </>
  ),
  contact: () => (
    <>
      <circle cx="10" cy="8" r="3.25" />
      <path d="M4 20a6 6 0 0 1 10.5-4" />
      <path d="M18 13.5v6M15 16.5h6" />
    </>
  ),
  /* The kinds of schedule: school (an open book), bedtime (a moon), any other (a calendar). */
  school: () => (
    <>
      <path d="M12 6.5C10.3 5 7.6 4.5 4 4.75v13.5c3.6-.25 6.3.25 8 1.75 1.7-1.5 4.4-2 8-1.75V4.75c-3.6-.25-6.3.25-8 1.75z" />
      <path d="M12 6.5V20" />
    </>
  ),
  moon: () => <path d="M19.5 14.6A8 8 0 0 1 9.4 4.5a8 8 0 1 0 10.1 10.1z" />,
  /* Where the phone is, and the family's places. */
  pin: () => (
    <>
      <path d="M12 21.25s-6.75-5.9-6.75-11.25a6.75 6.75 0 0 1 13.5 0c0 5.35-6.75 11.25-6.75 11.25z" />
      <circle cx="12" cy="10" r="2.4" />
    </>
  ),
  calendar: () => (
    <>
      <rect x="4" y="5.5" width="16" height="14.5" rx="2.5" />
      <path d="M4 10h16M8.5 3.5v4M15.5 3.5v4" />
    </>
  ),
  /* An app's rule: allowed (a tick), blocked (struck through). */
  allowed: () => (
    <>
      <circle cx="12" cy="12" r="8.75" />
      <path d="m8.25 12.25 2.5 2.5 5-5.25" />
    </>
  ),
  blocked: () => (
    <>
      <circle cx="12" cy="12" r="8.75" />
      <path d="M5.8 5.8 18.2 18.2" />
    </>
  ),
  /* The Calls tab: a handset, and one of the kid's contacts. */
  call: () => (
    <path d="M6.6 3.75h2.3l1.45 4.1-1.95 1.5c1.05 2.4 2.85 4.2 5.25 5.25l1.5-1.95 4.1 1.45v2.3a2.4 2.4 0 0 1-2.55 2.4C10.2 18.3 5.7 13.8 4.2 6.3a2.4 2.4 0 0 1 2.4-2.55z" />
  ),
  person: () => (
    <>
      <circle cx="12" cy="8" r="3.5" />
      <path d="M5 20.25a7 7 0 0 1 14 0" />
    </>
  ),
  /* Activity's AI apps: a spark, and a small one. */
  spark: () => (
    <>
      <path d="M10 5c.7 4.3 2.7 6.3 7 7-4.3.7-6.3 2.7-7 7-.7-4.3-2.7-6.3-7-7 4.3-.7 6.3-2.7 7-7z" />
      <path d="M18.5 2.75c.25 1.5.95 2.25 2.5 2.5-1.55.25-2.25.95-2.5 2.5-.25-1.55-.95-2.25-2.5-2.5 1.55-.25 2.25-.95 2.5-2.5z" />
    </>
  ),
  /* Activity's server: two boxes, one over the other, each with a light. */
  server: () => (
    <>
      <rect x="4" y="3.75" width="16" height="7" rx="2" />
      <rect x="4" y="13.25" width="16" height="7" rx="2" />
      <circle cx="8" cy="7.25" r="1.1" class="icon-fill" />
      <circle cx="8" cy="16.75" r="1.1" class="icon-fill" />
      <path d="M12 7.25h4.5M12 16.75h4.5" />
    </>
  ),
} as const;

export type IconName = keyof typeof PATHS;

export const Icon: FC<{ name: IconName; class?: string }> = ({ name, class: extra }) => (
  <svg class={extra ? `icon ${extra}` : "icon"} viewBox="0 0 24 24" width="24" height="24" aria-hidden="true" focusable="false">
    {PATHS[name]()}
  </svg>
);
