/**
 * The pictures beside the page's sections: the kid's screens, drawn (made-up kid, made-up app,
 * words from the phone's own strings.xml), and a few cartoons. Every picture has its words in an
 * aria-label; nothing here is a screenshot.
 */
import type { FC } from "hono/jsx";
import { Hold } from "../art/holds.js";
import { Phone } from "../art/phone.js";

/** A new app waiting, with the kid's reason (strings.xml: section_waiting, waiting_intro, why_label). */
export const WaitingScreen: FC<{ kid: string }> = ({ kid }) => (
  <Phone
    label={`A drawn phone, ${kid}'s, showing “Waiting for your parent”: a new app, Fraction Forest, is paused until their parent says yes. Under “Why I want it”, ${kid} wrote: “Our class uses it for fractions homework.”`}
  >
    <span class="ks-title">Waiting for your parent</span>
    <span class="ks-note">These apps are new, so they stay paused until your parent says yes.</span>
    <div class="ks-card ks-app">
      <span class="ks-icon" />
      <span>
        <b>Fraction Forest</b>
        <span class="ks-note">Paused until your parent says yes</span>
      </span>
    </div>
    <div>
      <span class="ks-label">Why I want it</span>
      <div class="ks-quote">Our class uses it for fractions homework.</div>
    </div>
    <span class="ks-note">Sent. You can change it and send it again.</span>
    <span class="ks-spacer" />
    <span class="ks-note">Your parent hasn't answered yet.</span>
  </Phone>
);

/** Bedtime on the kid's Home (strings.xml: kid_home_bedtime_until, kid_bedtime_until, help_button). */
export const BedtimeScreen: FC<{ kid: string }> = ({ kid }) => (
  <Phone
    class="ks-night"
    time="9:12"
    label={`A drawn phone, ${kid}'s, at night: “Bedtime until 7:00 AM. Apps are paused. You can still call and text your parents, 911 and 988.” Below it, an “I need help” button.`}
  >
    <span class="ks-icon ks-icon-moon" />
    <span class="ks-big">Bedtime until 7:00{"\u00a0"}AM</span>
    <span class="ks-note">Apps are paused. You can still call and text your parents, 911 and 988.</span>
    <span class="ks-spacer" />
    <span class="ks-button">I need help</span>
    <span class="ks-button ks-button-quiet">Emergency card</span>
  </Phone>
);

/** "What your parent can see" (strings.xml: screen_can_see, can_see_ai, data_sent_to_server; DataCategory.kt's titles). */
export const CanSeeScreen: FC<{ kid: string }> = ({ kid }) => (
  <Phone
    label={`A drawn phone, ${kid}'s, showing “What your parent can see”: the apps on this phone; how Belay and the phone are doing; what you ask for, and what you write about why. Belay sends this to your parent's Belay server, and nowhere else.`}
  >
    <span class="ks-title">What your parent can see</span>
    <ul class="ks-list">
      <li>
        The apps on this phone<span class="ks-ai">Your parent's AI app can read this.</span>
      </li>
      <li>How Belay and the phone are doing</li>
      <li>What you ask for, and what you write about why</li>
    </ul>
    <span class="ks-spacer" />
    <span class="ks-note">Belay sends this to your parent's Belay server, and nowhere else. It doesn't send anything that isn't on this list.</span>
  </Phone>
);

/** The 988 Jug: the biggest, friendliest hold on the wall. */
export const BigJug: FC = () => (
  <svg class="ld-pic bl-art" viewBox="0 0 240 200" role="img" aria-label="A giant, friendly climbing hold with 911 and 988 written on it.">
    <ellipse class="ld-pic-shadow" cx="120" cy="178" rx="84" ry="10" />
    <Hold x={120} y={104} shape="jug" tape="teal" scale={5.4} />
    <g class="ld-jug-label" transform="translate(120 112) rotate(-6)">
      <rect class="art-stroke" x="-54" y="-17" width="108" height="34" rx="17" />
      <text y="7">911 · 988</text>
    </g>
    <path class="ld-spark" d="M30 40l4 10 10 4-10 4-4 10-4-10-10-4 10-4z" />
    <path class="ld-spark" d="M206 30l3 7 7 3-7 3-3 7-3-7-7-3 7-3z" />
    <path class="ld-spark" d="M214 132l3 7 7 3-7 3-3 7-3-7-7-3 7-3z" />
  </svg>
);

/** The Private Ledge: a tent on a hanging portaledge, zipped shut. */
export const Ledge: FC = () => (
  <svg class="ld-pic bl-art" viewBox="0 0 240 200" role="img" aria-label="A little tent on a ledge hanging from the wall, zipped shut, with a padlock on the zip.">
    <rect class="ld-rock art-stroke" x="8" y="8" width="224" height="184" rx="28" />
    <path class="ld-rock-crack" d="M40 30l14 22-8 18 16 26M190 40l-10 30 12 20" />
    <path class="ld-ledge-strap" d="M120 26L42 118M120 26L198 118" />
    <circle class="qd-hanger art-stroke" cx="120" cy="26" r="6" />
    <path class="ld-tent art-stroke" d="M60 118L120 52L180 118Z" />
    <path class="ld-tent-door" d="M120 60V118" />
    <g transform="translate(132 96)">
      <path class="ld-lock-shackle" d="M-6 0V-6a6 6 0 0 1 12 0V0" />
      <rect class="ld-lock art-stroke" x="-9" y="-1" width="18" height="15" rx="3" />
    </g>
    <rect class="ld-ledge art-stroke" x="34" y="116" width="172" height="14" rx="6" />
    <text class="ld-zzz" x="168" y="58">z</text>
    <text class="ld-zzz ld-zzz-2" x="182" y="44">z</text>
  </svg>
);

/** The summit: a peak with a flag. */
export const Summit: FC = () => (
  <svg class="ld-summit-pic bl-art" viewBox="0 0 320 150" aria-hidden="true" focusable="false">
    <path class="ld-peak art-stroke" d="M10 146L118 34L150 66L176 40L310 146Z" />
    <path class="ld-snow" d="M118 34L96 57L110 54L122 64L134 52L150 66Z" />
    <path class="anchor-pole" d="M176 40V2" />
    <path class="anchor-pennant art-stroke" d="M176 2L212 11L176 20Z" />
  </svg>
);
