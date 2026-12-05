/**
 * The pictures on the page's sections: the kid's screens, drawn (made-up kid, made-up app, words
 * from the phone's own strings.xml), the game's grown-up and dog, a made-up chat, and small
 * drawings. Every picture with words has them in an aria-label; nothing here is a screenshot.
 */
import type { FC } from "hono/jsx";
import { type AdultLook, Belayer } from "../art/belayer.js";
import { CragDog, type FURS } from "../art/gear.js";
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

/** The summit: a peak with a flag, and the crag dog at the bottom, waiting. */
export const Summit: FC<{ fur: (typeof FURS)[number] }> = ({ fur }) => (
  <svg class="ld-summit-pic bl-art" viewBox="0 0 360 150" aria-hidden="true" focusable="false">
    <path class="ld-peak art-stroke" d="M10 146L118 34L150 66L176 40L310 146Z" />
    <path class="ld-snow" d="M118 34L96 57L110 54L122 64L134 52L150 66Z" />
    <path class="anchor-pole" d="M176 40V2" />
    <path class="anchor-pennant art-stroke" d="M176 2L212 11L176 20Z" />
    <CragDog at={{ x: 336, y: 146 }} fur={fur} />
  </svg>
);

/** The grown-up at the bottom of the stages, looking up the rope. */
export const LadderBelayer: FC<{ look: AdultLook }> = ({ look }) => (
  <svg class="ld-ladder-belayer" viewBox="-34 -154 74 158" aria-hidden="true" focusable="false">
    <Belayer look={look} at={{ x: 0, y: 0 }} />
  </svg>
);

/** A made-up chat with an AI app about the kid's phone: a picture, with its words in the label. */
export const AskChat: FC<{ kid: string }> = ({ kid }) => {
  const asked = `What did ${kid} install this week?`;
  const answer = `One new app: Fraction Forest, a math game. ${kid} says their class uses it for homework. It's waiting for your yes.`;
  return (
    <div class="ld-chat" role="img" aria-label={`A made-up chat. A parent asks: “${asked}” The AI app answers: “${answer}”`}>
      <span class="ld-chat-me">{asked}</span>
      <span class="ld-chat-ai">{answer}</span>
    </div>
  );
};

/**
 * Small drawings for the phone's other rules, in the game's style: one dark outline, flat
 * colour. Decoration: the words beside each say what it is.
 */
export const ExtraIcon: FC<{ kind: "lock" | "filter" | "quiet" | "key" | "pin" | "call" }> = ({ kind }) => (
  <svg class={`ld-ico ld-ico-${kind}`} viewBox="0 0 48 48" aria-hidden="true" focusable="false">
    {kind === "lock" && (
      <>
        <path class="ld-ico-line ld-ico-free" d="M16 22v-6a8 8 0 0 1 16 0v6" />
        <rect class="ld-ico-shape" x="10" y="21" width="28" height="21" rx="6" />
        <circle class="ld-ico-ink" cx="24" cy="30" r="3" />
        <path class="ld-ico-line" d="M24 31v5" />
      </>
    )}
    {kind === "filter" && (
      <>
        <circle class="ld-ico-drop" cx="15" cy="4" r="2.5" />
        <circle class="ld-ico-drop ld-ico-drop-2" cx="25" cy="3" r="2.5" />
        <circle class="ld-ico-drop" cx="34" cy="5" r="2.5" />
        <path class="ld-ico-shape" d="M6 11h36l-13 15v11l-10 6V26z" />
      </>
    )}
    {kind === "quiet" && (
      <>
        <rect class="ld-ico-shape" x="9" y="9" width="21" height="35" rx="5" />
        <rect class="ld-ico-screen" x="12.5" y="13" width="14" height="25" rx="2" />
        <path class="ld-ico-line ld-ico-free" d="M33 5h7l-7 8h7" />
        <path class="ld-ico-line ld-ico-free ld-ico-thin" d="M37 18h5l-5 6h5" />
      </>
    )}
    {kind === "key" && (
      <>
        <path class="ld-ico-shape" d="M22 21H43V27H41V32H37V27H35V33H31V27H22Z" />
        <circle class="ld-ico-shape" cx="15" cy="24" r="10" />
        <circle class="ld-ico-hole" cx="12" cy="24" r="3.2" />
      </>
    )}
    {kind === "pin" && (
      <>
        <path class="ld-ico-shape" d="M24 44C24 44 11 31 11 20a13 13 0 0 1 26 0c0 11-13 24-13 24z" />
        <circle class="ld-ico-hole" cx="24" cy="20" r="5" />
        <path class="ld-ico-cut" d="M9 41L39 7" />
        <path class="ld-ico-line ld-ico-free" d="M9 41L39 7" />
      </>
    )}
    {kind === "call" && (
      <path
        class="ld-ico-shape"
        d="M14 6C9.5 6 6 9.5 6 14C6 29 19 42 34 42C38.5 42 42 38.5 42 34V32C42 30.2 41 29 39.4 28.4L33.6 26.2C32 25.6 30.4 26.1 29.4 27.4L27.6 29.6C23.4 27.6 20.4 24.6 18.4 20.4L20.6 18.6C21.9 17.6 22.4 16 21.8 14.4L19.6 8.6C19 7 17.8 6 16 6Z"
      />
    )}
  </svg>
);
