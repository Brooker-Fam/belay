/**
 * The parent page's sections for what only a parent does there (docs/mcp.md, "Every action on the
 * parent page, from the chat"): which data AI apps may read, account and sign-in security, the
 * hardening locks, maintenance, protection, removing other users, updates, the hand-over, a phone's
 * connection, adding a phone, the export, notifications and deleting the family. The chat's
 * open_parent_page answers with a button to one of them, and any other AI app with its address.
 *
 * A fixed list, in code: the button goes to one of these paths, the server's own, never to a link
 * the model wrote or one from the family's data. A phone's section takes the phone's id, from the
 * family's own rows.
 */

export interface ParentPage {
  /** The button's words. */
  title: string;
  /** What a parent does there, for the model and under the button. */
  does: string;
  /** Whether it's a section of one phone's page. */
  phone: boolean;
  /** The path, with the phone's id when `phone`. */
  path: (deviceId: string) => string;
}

const onPhone = (section: string) => (deviceId: string) => `/devices/${encodeURIComponent(deviceId)}#${section}`;
const at = (path: string) => () => path;

export const PARENT_PAGES = {
  ai_categories: { title: "What AI apps may read", does: "Choose which kinds of data AI apps and the chat may read.", phone: false, path: at("/settings#ai-reads") },
  ai_apps: { title: "AI access", does: "See the connected AI apps and personal access tokens, make a token, or disconnect one.", phone: false, path: at("/settings#ai") },
  account: { title: "Your account", does: "Change your password, connect or disconnect Google sign-in, and sign out of other browsers or everywhere.", phone: false, path: at("/settings#account") },
  parents: { title: "Parents", does: "Invite another parent, or remove one.", phone: false, path: at("/settings#parents") },
  notifications: { title: "Notifications", does: "Turn this browser's notifications on or off, send a test, or choose the daily digest.", phone: false, path: at("/settings#notifications") },
  download: { title: "Download the family's data", does: "Download everything Belay keeps about the family.", phone: false, path: at("/settings#download") },
  delete_family: { title: "Delete the family's Belay", does: "Delete the family's Belay and everything it keeps.", phone: false, path: at("/settings/delete-family") },
  caregivers: { title: "Caregivers", does: "See the caregivers, and make a new one-time link for one: a link is shown once, only to the parent who makes it.", phone: false, path: at("/caregivers") },
  add_phone: { title: "Add a phone", does: "Make a one-time code to add a phone.", phone: false, path: at("/add") },
  hardening: { title: "Hardening", does: "Lock factory reset and debugging, set reset protection and Play's accounts, and make a recovery key.", phone: true, path: onPhone("hardening") },
  maintenance: { title: "Maintenance mode", does: "Turn maintenance mode on, so USB debugging works for repairs, or end it.", phone: true, path: onPhone("maintenance") },
  protection: { title: "Protection", does: "Turn protection on or off in one step.", phone: true, path: onPhone("rules") },
  other_users: { title: "Other users and profiles", does: "Remove every other user and profile from the phone.", phone: true, path: onPhone("users") },
  update: { title: "Updating Belay", does: "Offer the phone a new version of Belay, or withdraw one.", phone: true, path: onPhone("update") },
  off_belay: { title: "Off belay", does: "Stop collecting, and hand the phone over to the kid.", phone: true, path: onPhone("off-belay") },
  manage_phone: { title: "Manage the phone", does: "Disconnect or reconnect the phone, or delete what Belay recorded about it.", phone: true, path: onPhone("manage") },
} as const satisfies Record<string, ParentPage>;

export type ParentPageKey = keyof typeof PARENT_PAGES;
export const PARENT_PAGE_KEYS = Object.keys(PARENT_PAGES) as [ParentPageKey, ...ParentPageKey[]];

export const isParentPage = (key: unknown): key is ParentPageKey => typeof key === "string" && Object.hasOwn(PARENT_PAGES, key);
