/** Shared pieces of the parent pages (Hono JSX: every string is escaped). */
import type { Child, FC, PropsWithChildren } from "hono/jsx";
import type { DeviceStatus, Problem } from "../family/devices.js";
import { PERMISSION_NAMES } from "../family/apps.js";
import { formatDateTime, isoInZone, offsetLabel } from "../time.js";
import { Hold } from "./art/holds.js";
import { Mark } from "./art/phone.js";
import { Icon, type IconName } from "./icons.js";

/** What every page needs to know about the request. */
export interface View {
  /** Null on the sign-in, setup and invite pages. */
  parentName: string | null;
  csrf: string;
  tz: string;
  now: number;
  path: string;
  /** `chat`: the chat page's own script (web/chat.tsx), on that page alone. `brand` and `art`: brand.css and art.css, under app.css. */
  assets: { css: string; js: string; icon: string; touchIcon: string; brand: string; art: string; chat?: string };
  /** What waits for a parent, for the menu: the kid's requests and AI apps' proposals. */
  waiting?: { requests: number; proposals: number };
  /** `npm run demo`'s server (config's demoBanner): every page says it's a made-up family. */
  demo?: boolean;
  /** The server operator's privacy policy and terms (BELAY_PRIVACY_URL, BELAY_TERMS_URL), for every page's footer. */
  legal?: { privacy: string | null; terms: string | null };
  /** The server has an AI Gateway key, so the menu has Chat (web/chat.tsx). */
  chat?: boolean;
}

/** The footer's links to the operator's privacy policy and terms, when the server has them. */
export const LegalLinks: FC<{ view: View }> = ({ view }) =>
  view.legal?.privacy || view.legal?.terms ? (
    <span class="legal">
      {view.legal.privacy && (
        <>
          {" "}
          <a href={view.legal.privacy}>Privacy policy</a>
        </>
      )}
      {view.legal.terms && (
        <>
          {" "}
          <a href={view.legal.terms}>Terms</a>
        </>
      )}
    </span>
  ) : null;

type MenuItem = readonly [href: string, label: string, count: "requests" | "proposals" | null, icon: IconName];

/** What a parent opens most: a phone's tab bar, and the top of the sidebar on a wide screen. */
const MENU: readonly MenuItem[] = [
  ["/", "Phones", null, "phone"],
  ["/requests", "Requests", "requests", "inbox"],
  ["/proposals", "Proposals", "proposals", "proposal"],
  ["/chat", "Chat", null, "chat"],
];

/** The rest: under More on a phone, below the others on a wide screen. */
const MORE: readonly MenuItem[] = [
  ["/activity", "Activity", null, "activity"],
  ["/timeline", "Timeline", null, "timeline"],
  ["/stages", "Stages", null, "stages"],
  ["/caregivers", "Caregivers", null, "people"],
  ["/add", "Add a phone", null, "add"],
  ["/settings", "Settings", null, "settings"],
];

function current(path: string, href: string): boolean {
  return href === "/" ? path === "/" || path.startsWith("/devices") || path.startsWith("/companions") : path.startsWith(href);
}

const MenuLink: FC<{ view: View; item: MenuItem }> = ({ view, item: [href, label, count, icon] }) => {
  const n = count ? (view.waiting?.[count] ?? 0) : 0;
  return (
    <li>
      <a href={href} aria-current={current(view.path, href) ? "page" : undefined}>
        <Icon name={icon} />
        {label}
        {n > 0 && (
          <span class="badge" aria-label={`${n} waiting`}>
            {n}
          </span>
        )}
      </a>
    </li>
  );
};

/**
 * The menu. On a phone, a tab bar at the bottom with what a parent opens most, and More for the
 * rest: a sheet that #more opens (:target) and its Close link shuts, so it works without app.js,
 * which makes More a button and keeps the focus in the open sheet. On a wide screen, all of it in
 * a sidebar.
 */
const Menu: FC<{ view: View }> = ({ view }) => {
  const menu = MENU.filter(([href]) => href !== "/chat" || view.chat === true);
  const inMore = MORE.some(([href]) => current(view.path, href));
  return (
    <nav aria-label="Main" class="menu">
      <ul class="menu-tabs" role="list">
        {menu.map((item) => (
          <MenuLink view={view} item={item} />
        ))}
        <li class="more-tab">
          <a href="#more" id="more-link" class={inMore ? "here" : undefined}>
            <Icon name="more" />
            More
          </a>
        </li>
      </ul>
      <div class="more" id="more">
        <a class="more-scrim" href="#more-link" data-close="" tabindex={-1} aria-hidden="true" aria-label="Close More"></a>
        <div class="more-sheet">
          <div class="more-head">
            <p class="more-title">More</p>
            <a class="more-close" href="#more-link" data-close="">
              <Icon name="close" />
              <span class="sr-only">Close More</span>
            </a>
          </div>
          <ul class="more-list" role="list">
            {MORE.map((item) => (
              <MenuLink view={view} item={item} />
            ))}
          </ul>
          <form class="menu-signout" method="post" action="/logout">
            <Csrf view={view} />
            <button type="submit">
              <Icon name="signout" />
              Sign out {view.parentName}
            </button>
          </form>
        </div>
      </div>
    </nav>
  );
};

/** "Requests · Belay", or "Requests · Belay demo" on `npm run demo`'s server. */
export const pageTitle = (title: string, view: View): string => `${title} · Belay${view.demo ? " demo" : ""}`;

/** `npm run demo`'s banner (docs/demo.md), first on every page of its server, the caregivers' too; on no other server. */
export const DemoBanner: FC<{ view: View }> = ({ view }) =>
  view.demo ? (
    <div class="demo-banner" role="note">
      Demo: a made-up family. Nothing here is real.
    </div>
  ) : null;

/**
 * Belay's mark above a page's title before anyone's signed in (sign-in, setup, an invite, sign-up,
 * connecting an AI app, a caregiver's sign-in): the page's way in. Decoration: the title says
 * which page it is.
 */
export const DoorMark: FC = () => (
  <div class="door-mark">
    <Mark size={56} />
  </div>
);

/**
 * A page. Signed in (`view.parentName`): the menu and the page in the shell. Signed out: the
 * `door`, Belay's mark and the page, `narrow` for a form on its own.
 */
export const Layout: FC<PropsWithChildren<{ view: View; title: string; narrow?: boolean; script?: string }>> = ({ view, title, narrow, script, children }) => (
  <html lang="en">
    <head>
      <meta charset="utf-8" />
      <meta name="viewport" content="width=device-width, initial-scale=1" />
      <meta name="color-scheme" content="light dark" />
      <meta name="robots" content="noindex" />
      <meta name="theme-color" content="#1f6f5c" />
      <meta name="apple-mobile-web-app-title" content="Belay" />
      <title>{pageTitle(title, view)}</title>
      <link rel="manifest" href="/manifest.webmanifest" />
      <link rel="icon" href={view.assets.icon} type="image/svg+xml" />
      <link rel="apple-touch-icon" href={view.assets.touchIcon} />
      <link rel="stylesheet" href={view.assets.brand} />
      <link rel="stylesheet" href={view.assets.art} />
      <link rel="stylesheet" href={view.assets.css} />
      <script src={view.assets.js} defer></script>
      {script && <script src={script} defer></script>}
    </head>
    <body class={view.parentName !== null ? "shell" : "door"}>
      <DemoBanner view={view} />
      {view.parentName !== null && (
        <a class="skip" href="#main">
          Skip the menu
        </a>
      )}
      {view.parentName !== null && (
        <header class="top">
          <div class="bar">
            <a class="brand" href="/">
              <Mark size={28} />
              Belay
            </a>
            <Menu view={view} />
          </div>
        </header>
      )}
      <main id="main" class={narrow ? "narrow" : undefined}>
        {view.parentName === null && <DoorMark />}
        {children}
      </main>
      {/* Before signing in, no family is known: no timezone of theirs, and no times to read in it. */}
      <footer class={narrow ? "narrow" : undefined}>
        {view.parentName !== null ? (
          <>
            Times are in {view.tz} ({offsetLabel(view.now, view.tz)}). Belay keeps this family's data on this server only.
          </>
        ) : (
          "Belay keeps each family's data on this server only."
        )}
        <LegalLinks view={view} />
      </footer>
    </body>
  </html>
);

export const Csrf: FC<{ view: View }> = ({ view }) => <input type="hidden" name="_csrf" value={view.csrf} />;

/** A time, in the family's timezone; `id` makes it a place to link to (Activity's `#entry-<id>`). */
export const Time: FC<{ ms: number; tz: string; id?: string; children?: Child }> = ({ ms, tz, id, children }) => (
  <time id={id} datetime={isoInZone(ms, tz)} title={isoInZone(ms, tz)}>
    {children ?? formatDateTime(ms, tz)}
  </time>
);

const STATUS_WORDS: Record<DeviceStatus | "waiting", string> = {
  ok: "OK",
  attention: "Needs attention",
  silent: "Silent",
  disconnected: "Disconnected",
  waiting: "Waiting to enroll",
};

export const StatusBadge: FC<{ status: DeviceStatus | "waiting" }> = ({ status }) => <span class={`status ${status}`}>{STATUS_WORDS[status]}</span>;

export const Problems: FC<{ problems: Problem[] }> = ({ problems }) =>
  problems.length ? (
    <ul class="problems">
      {problems.map((p) => (
        <li class={p.code === "tampering" || p.code === "signing_changed" || p.code === "other_users" ? "tamper" : undefined}>{p.text}</li>
      ))}
    </ul>
  ) : null;

/**
 * A message at the top of a page. An error that a form came back with gets the focus (app.js), so
 * a screen reader reads it first; one that stands while something's wrong on a phone is `standing`.
 */
export const Notice: FC<PropsWithChildren<{ kind?: "error" | "warn"; standing?: boolean }>> = ({ kind, standing, children }) => (
  <div class={kind ? `notice ${kind}` : "notice"} role={kind === "error" ? "alert" : "status"} data-standing={standing ? "" : undefined}>
    {children}
  </div>
);

export const PermissionChips: FC<{ permissions: string[]; highlight?: string[] }> = ({ permissions, highlight = [] }) => (
  <>
    {permissions.map((p) => (
      <span class={highlight.includes(p) ? "chip warn" : "chip"}>{PERMISSION_NAMES[p] ?? p}</span>
    ))}
  </>
);

/**
 * A long page's less-used section: its heading, then the rest. app.js folds the rest away under
 * the heading, which it makes a button (a row to tap), and keeps it open when it's `open` (it has
 * something wrong in it), when the address points into it, or when a form on the page came back
 * with a problem. Without app.js it's open, as any section.
 */
export const Fold: FC<PropsWithChildren<{ heading: Child; open?: boolean }>> = ({ heading, open, children }) => (
  <section class="fold" data-open={open ? "" : undefined}>
    {heading}
    <div class="fold-body">{children}</div>
  </section>
);

/** Nothing here (yet): a few holds on the wall, the words, and what to do, if anything. */
export const Empty: FC<PropsWithChildren<{ title: string; id?: string }>> = ({ title, id, children }) => (
  <div class="card empty" id={id}>
    <svg class="bl-art empty-art" viewBox="0 0 176 80" width="176" height="80" aria-hidden="true" focusable="false">
      <Hold x={30} y={50} shape="jug" tape="teal" turn={-8} scale={1.3} />
      <Hold x={88} y={24} shape="crimp" tape="yellow" turn={10} scale={1.3} />
      <Hold x={146} y={48} shape="pinch" tape="pink" turn={24} scale={1.3} />
    </svg>
    <p class="empty-title">{title}</p>
    {children}
  </div>
);

/**
 * For a long page: its sections, folded away until wanted, so a phone needn't scroll past the rest.
 * `folded`: every section is a Fold, whose headings are the list already once app.js folds them,
 * so it hides this then.
 */
export const OnThisPage: FC<{ links: (readonly [href: string, label: string])[]; folded?: boolean }> = ({ links, folded }) => (
  <details class="jump" data-folded={folded ? "" : undefined}>
    <summary>On this page</summary>
    <nav aria-label="On this page">
      {links.map(([href, label]) => (
        <a href={href}>{label}</a>
      ))}
    </nav>
  </details>
);

/** A POST button with the CSRF token, optionally asking first. */
export const PostButton: FC<PropsWithChildren<{ view: View; action: string; confirm?: string; kind?: "quiet" | "danger" | "link"; fields?: Record<string, string> }>> = ({
  view,
  action,
  confirm,
  kind,
  fields = {},
  children,
}) => (
  <form method="post" action={action} data-confirm={confirm} class="inline">
    <Csrf view={view} />
    {Object.entries(fields).map(([name, value]) => (
      <input type="hidden" name={name} value={value} />
    ))}
    <button type="submit" class={kind}>
      {children}
    </button>
  </form>
);

/**
 * Something in a list a parent can change (a limit, a schedule, a place, a contact): its icon, its
 * name with its chips, and what it is or does under them. Its form folds under "Change or
 * remove", with Remove after the form's Save, out of the way of a tap meant for something else.
 * Both name it for a screen reader, which hears every row's.
 */
export const EditRow: FC<PropsWithChildren<{ view: View; icon: IconName; name: string; chips?: Child; about: Child; remove: { action: string; confirm: string } }>> = ({
  view,
  icon,
  name,
  chips,
  about,
  remove,
  children,
}) => (
  <div class="rule">
    <div class="ask-head">
      <span class="list-icon">
        <Icon name={icon} />
      </span>
      <div>
        <strong>{name}</strong> {chips}
        {about}
      </div>
    </div>
    <details class="rule-edit">
      <summary>
        Change or remove<span class="sr-only"> {name}</span>
      </summary>
      {children}
      <PostButton view={view} action={remove.action} kind="danger" confirm={remove.confirm}>
        Remove<span class="sr-only"> {name}</span>
      </PostButton>
    </details>
  </div>
);
