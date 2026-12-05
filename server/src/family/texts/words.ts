/**
 * Phase 5's texts in words: the kinds of possible danger as parents read them, the tiers, and the
 * kid's own words for what Belay reads (core's DataCategory.kt, word for word: a test finds each of
 * these sentences there), for the parent page, the notices, MCP and the CLI. Every alert is a
 * possible danger, found by simple rules on the phone: never a fact about the kid.
 */
import type { TextCategory } from "../../device/schemas.js";
import { oneLine } from "../../text.js";

export type Tier = 1 | 2 | 3;

/** Each kind, as a short name: "Asking to meet". */
export const CATEGORY_NAMES: Record<TextCategory, string> = {
  unknown_contact: "A new number",
  meet_up: "Asking to meet",
  secrecy: "Secrecy",
  explicit_request: "A request for photos",
  personal_info: "Personal information",
  scam: "A possible scam",
  bullying: "Bullying",
  self_harm: "Self-harm",
};

/** Each kind, as what Belay's rules look for (docs/design/phase5-calls-texts.md, "Flagging on the phone"). */
export const CATEGORY_ABOUT: Record<TextCategory, string> = {
  unknown_contact: "A number that isn't a contact texted the kid for the first time. Belay didn't read the text.",
  meet_up: "Someone who isn't a contact asking to meet, or where the kid lives or goes to school.",
  secrecy: "Someone asking the kid to keep something from their parents, or to delete messages.",
  explicit_request: "Someone asking for photos or sexual content.",
  personal_info: "The kid sending an address, a school or a phone number to someone who isn't a contact.",
  scam: "What scams ask for: gift cards, codes, crypto, or a prize.",
  bullying: "Insults or threats aimed at the kid.",
  self_harm: "Words about hurting oneself, in a text the kid sent. Belay showed the kid 988's number at once.",
};

/** Each kind in a sentence's middle: "Belay found possible …" */
const CATEGORY_PHRASES: Record<TextCategory, string> = {
  unknown_contact: "a first text from a number that isn't a contact",
  meet_up: "someone who isn't a contact asking to meet",
  secrecy: "someone asking the kid to keep a secret",
  explicit_request: "a request for photos or sexual content",
  personal_info: "the kid sending personal information to someone who isn't a contact",
  scam: "a scam",
  bullying: "bullying",
  self_harm: "words about self-harm in a text the kid sent",
};

export const DIRECTION_WORDS = { in: "Received", out: "Sent" } as const;

/** The tiers, for the parent page's choice and the CLI. */
export const TIER_WORDS: Record<Tier, { name: string; about: string }> = {
  1: {
    name: "Who and when",
    about:
      "How many texts the kid sends and gets each day with each contact or number, and when a number that isn't a contact texts for the first time. Belay doesn't read what texts say.",
  },
  2: {
    name: "Alerts",
    about: "Who and when, and when Belay's rules find a possible danger in a text: what kind it was, with whom, and when. Never the words.",
  },
  3: {
    name: "Alerts with the message",
    about: "Alerts, and the one message where Belay found the possible danger, at most 280 characters. Never the rest of the conversation, and never a self-harm alert's message.",
  },
};

/** Never read, whatever the settings say: Belay's own code on the phone decides it, before a text is read. */
export const NEVER_READ =
  "Belay never reads, counts or reports texts with 911, emergency numbers, 988 (and its older number), short numbers (like a crisis text line's), names or email addresses, or the private numbers, nor a group text with any of them in it. Nor texts from before texts were turned on.";

/**
 * Which texts reach Belay, plainly: SMS and MMS through Android's own message store; chats (RCS) only
 * if Google Messages honors the archival setting Belay gives it, untested on a phone
 * (docs/platform-notes.md T8). The README, the guide and privacy.md say it in these same words (a test
 * holds them together).
 */
export const RCS_WORDS =
  "Texts sent as SMS or MMS are read on any phone. Chats (RCS) reach Belay only if Google Messages takes its archival setting, which hasn't been checked on a real phone yet.";

/** What Option A is, for the parent page and the CLI. */
export const ARCHIVAL_WORDS = `Google Messages stays the kid's texting app, with its chats (RCS), group texts and spam protection. Belay names itself Google Messages' archival app and reads new texts on the phone with simple rules: no cloud service, no AI. ${RCS_WORDS} It sends you counts and alerts, never conversations, and it can't stop a text from arriving: block a number for that.`;

/** The kid sees this on Google Messages' side, so the parents know what it means. */
export const GOOGLE_MESSAGES_NOTICE =
  "Google Messages may tell the kid that their messages are archived: that's Belay. Belay reads them on the phone and keeps no copy of the conversations, on the phone or here.";

/**
 * The kid's words for what Belay reads and sends about texts, exactly as the phone shows them under
 * "What your parent can see" (core's DataCategories.textAlerts).
 */
export const KID_WORDS = {
  counted:
    "How many texts you send and get each day with each contact (or the number, for someone who isn't one), and when a number that isn't a contact texts you for the first time.",
  notRead: "Belay doesn't read what your texts say.",
  kinds:
    "Belay reads new texts on this phone with simple rules, looking for possible dangers, like a stranger asking to meet. When it finds one, it tells your parent what kind it was. Not your messages.",
  kindsAndLine:
    "Belay reads new texts on this phone with simple rules, looking for possible dangers, like a stranger asking to meet. When it finds one, it tells your parent what kind it was, and sends the one message where it found it. Never the rest of the conversation.",
  selfHarmTold: "If a text you send talks about hurting yourself, Belay shows you 988's number, and tells your parent it found that, without the message.",
  selfHarmNotTold: "If a text you send talks about hurting yourself, Belay shows you 988's number. It doesn't tell your parent.",
  neverRead:
    "Texts with 988 are never read. Neither are texts with 911 and other emergency numbers, short numbers (like a crisis text line's), or the numbers your parent made private.",
} as const;

export const KID_TITLES = { 1: "Who you text", more: "Possible dangers in texts" } as const;

/** The kid's "What your parent can see" entry for texts, at this tier. */
export function kidTextWords(tier: Tier, selfHarmAlerts: boolean): { title: string; details: string[] } {
  if (tier === 1) return { title: KID_TITLES[1], details: [KID_WORDS.counted, KID_WORDS.notRead, KID_WORDS.neverRead] };
  return {
    title: KID_TITLES.more,
    details: [KID_WORDS.counted, tier === 3 ? KID_WORDS.kindsAndLine : KID_WORDS.kinds, selfHarmAlerts ? KID_WORDS.selfHarmTold : KID_WORDS.selfHarmNotTold, KID_WORDS.neverRead],
  };
}

/** "Texts are on: alerts (tier 2), self-harm alerts on", for the CLI and MCP. */
export function textsSummary(s: { enabled: boolean; tier: Tier; selfHarmAlerts: boolean } | null): string {
  if (!s?.enabled) return "Texts are off: Belay reads no texts on this phone.";
  return `Texts are on: ${TIER_WORDS[s.tier].name.toLowerCase()} (tier ${s.tier})${s.tier === 1 ? "" : `, self-harm alerts ${s.selfHarmAlerts ? "on" : "off"}`}.`;
}

/**
 * The urgent alerts that just arrived, as one notice to the parents' browsers: the kind, never the
 * message or the number (a lock screen shows it), and that the rules may be wrong.
 */
export function textAlertNotice(phone: { id: string; name: string }, categories: TextCategory[]): { title: string; body: string; url: `/devices/${string}`; urgent: true } {
  const name = oneLine(phone.name, 60);
  const [only] = categories;
  const what =
    categories.length === 1 && only !== undefined
      ? `Belay found possible ${CATEGORY_PHRASES[only]}`
      : `Belay found ${categories.length} possible dangers in texts, like ${CATEGORY_PHRASES[categories[0] ?? "explicit_request"]}`;
  const care = categories.includes("self_harm") ? " Belay showed the kid 988's number." : "";
  return { title: "Belay: a text alert", body: `${name}: ${what}.${care} Simple rules found it, so it may be a mistake.`, url: `/devices/${phone.id}/texts`, urgent: true };
}

/** "a possible danger in a text" with a count, for the daily summary. */
export function digestWords(counts: { concerns: number; newNumbers: number }): string[] {
  return [
    ...(counts.concerns ? [counts.concerns === 1 ? "a possible danger in a text" : `possible dangers in ${counts.concerns} texts`] : []),
    ...(counts.newNumbers ? [counts.newNumbers === 1 ? "a new number texted" : `${counts.newNumbers} new numbers texted`] : []),
  ];
}
