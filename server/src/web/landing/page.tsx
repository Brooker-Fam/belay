/**
 * The page about Belay (web/landing.tsx serves it): what Belay is, in plain words that claim
 * nothing the code doesn't do, laid out as a climbing route, one pitch per section, with the
 * game at the top. Every sentence about Belay rests on README.md, docs/guide.md, docs/privacy.md
 * or the phone's own strings; the jokes are only jokes.
 */
import type { FC } from "hono/jsx";
import type { SignupState } from "../../auth/signup.js";
import { Mark } from "../art/phone.js";
import { DOCS } from "../pages/add.js";
import { Game } from "./game.js";
import { BedtimeScreen, BigJug, CanSeeScreen, Ledge, Summit, WaitingScreen } from "./pictures.js";
import type { Route } from "./route.js";

export const REPO = "https://github.com/brooker-fam/belay";

export interface LandingView {
  publicUrl: string;
  route: Route;
  assets: { brand: string; art: string; css: string; js: string; icon: string; touchIcon: string };
  /** Sign-up on this server now (auth/signup.ts's signupState), and who runs it (BELAY_OPERATOR). */
  signup: { state: SignupState; operator: string | null };
  /** The operator's privacy policy and terms (BELAY_PRIVACY_URL, BELAY_TERMS_URL), when they're set. */
  legal: { privacy: string | null; terms: string | null };
  /** Whether this server has Belay's chat (an AI Gateway key, config.ts): the page says what it sends only then. */
  chat: boolean;
}

/**
 * Whether a family can sign up here now: sign-up is open, or by invitation (the sign-up page says
 * whom to ask). Closed, full or not set up yet, there's nothing behind a sign-up button.
 */
const canJoin = (view: LandingView) => view.signup.state === "open" || view.signup.state === "invite";

const capital = (words: string) => words.charAt(0).toUpperCase() + words.slice(1);

/**
 * The page's main button: sign-up where a family can sign up now (web/routes.tsx serves it at
 * /signup when this page has `/`), else sign in. Never a sign-up button with no sign-up behind it.
 */
const MainButton: FC<{ view: LandingView }> = ({ view }) =>
  canJoin(view) ? (
    <a class="bl-btn bl-btn-primary" href="/signup">
      Sign up
    </a>
  ) : (
    <a class="bl-btn bl-btn-primary" href="/login">
      Sign in
    </a>
  );

const RUN_YOUR_OWN = "You can run your own Belay server instead: it's free and open source.";

/** What sign-up is like here, in a sentence or three, in the sign-up page's own words (web/pages/auth.tsx). */
const SignupNote: FC<{ view: LandingView }> = ({ view }) => {
  const host = new URL(view.publicUrl).host;
  const operator = view.signup.operator ?? "whoever runs it";
  const canRead = "they can read it all, as whoever runs a server can.";
  switch (view.signup.state) {
    case "closed":
      return (
        <p class="ld-note">
          Hosted accounts at {host} are in early testing, so sign-up isn't open. You can run your own Belay server today: it's free and open source.
        </p>
      );
    case "open":
      return (
        <p class="ld-note">
          {capital(operator)} runs {host}, and holds every family's data on it: {canRead} Hosted accounts are new, in early testing. {RUN_YOUR_OWN}
        </p>
      );
    case "invite":
      return (
        <p class="ld-note">
          Sign-up at {host} is by invitation: ask {operator} for a sign-up link. They run the server and hold every family's data on it: {canRead}{" "}
          Hosted accounts are new, in early testing. {RUN_YOUR_OWN}
        </p>
      );
    case "full":
      return (
        <p class="ld-note">
          {host} has as many families as {operator} can take right now, so sign-up is closed. {RUN_YOUR_OWN}
        </p>
      );
    case "not_set_up":
      return (
        <p class="ld-note">
          Sign-up at {host} opens once {operator} has set it up. {RUN_YOUR_OWN}
        </p>
      );
  }
};

export const TITLE = "Belay: parental controls your kid can see";
export const DESCRIPTION =
  "Open-source parental controls for a kid's first Android phone. New apps wait for a parent, bedtimes keep themselves, 911 and 988 always work, and your kid can always see what you can see. Rules that loosen as they grow.";

/** The route down the page: id, pitch, name, grade, and what the section is about. */
export const PITCHES = [
  ["how", "P1", "The Three-Move Problem", "V0", "How it works"],
  ["apps", "P2", "The App Store Chimney", "5.8", "New apps wait for a parent"],
  ["time", "P3", "The Bedtime Overhang", "5.10b", "Bedtimes and school time"],
  ["stages", "P4", "The Slack Line", "5.9", "Freedom in stages"],
  ["help", "P5", "The 988 Jug", "5.0", "911 and 988 always work"],
  ["ai", "P6", "Beta Spray Traverse", "5.9+", "Your own AI app, or none"],
  ["kid", "P7", "Permission Slab", "5.7", "What your kid sees"],
  ["privacy", "P8", "The Private Ledge", "bivy", "Private, and open source"],
  ["faq", "P9", "The Crux", "5.11a", "Questions"],
] as const;

type PitchId = (typeof PITCHES)[number][0];

const PitchLabel: FC<{ id: PitchId; tape: string }> = ({ id, tape }) => {
  const pitch = PITCHES.find((p) => p[0] === id);
  if (!pitch) return null;
  return (
    <div class="ld-pitch-label">
      <span class="ld-bolt" aria-hidden="true">
        {pitch[1]}
      </span>
      <span class={`bl-tape ld-tape-${tape}`}>
        <span class="bl-visually-hidden">Pitch {pitch[1].slice(1)}: </span>
        {pitch[2]} · {pitch[3]}
      </span>
    </div>
  );
};

const Beta: FC<{ children: string }> = ({ children }) => (
  <p class="ld-beta">
    <span class="ld-beta-word">Beta:</span> {children}
  </p>
);

const Header: FC = () => (
  <header class="ld-top">
    <a class="ld-brand" href="/">
      <Mark size={34} />
      <span>Belay</span>
    </a>
    <nav class="ld-nav" aria-label="On this page">
      <a href="#how">How it works</a>
      <a href="#kid">What kids see</a>
      <a href="#privacy">Privacy</a>
      <a href="#faq">Questions</a>
    </nav>
    <a class="bl-btn bl-btn-small bl-btn-secondary ld-top-signin" href="/login">
      Sign in
    </a>
  </header>
);

const Hero: FC<{ view: LandingView }> = ({ view }) => (
  <section class="ld-hero" aria-labelledby="hero-title">
    <div class="ld-hero-copy">
      <p class="bl-eyebrow">Open-source parental controls for a kid's first Android phone</p>
      <h1 id="hero-title">
        Belay holds the rope <span class="ld-nowrap">while your kid climbs.</span>
      </h1>
      <p class="ld-hero-sub">Parental controls your kid can see, that loosen as they grow.</p>
      <p class="ld-hero-lede">
        Rules the phone keeps by itself, that your kid can always see, and more freedom as they show they're ready. You run it from your parent page.
        Works with your own AI app, like Claude, or none.
      </p>
      <div class="bl-actions ld-hero-actions">
        <MainButton view={view} />
        <a class="bl-btn bl-btn-secondary" href={`${DOCS}/server.md`}>
          Run it yourself
        </a>
      </div>
      <p class="ld-hero-links ld-links">
        <a href={REPO}>The code, on GitHub</a>
        <a href={`${DOCS}/demo.md`}>Try the demo on your computer</a>
      </p>
      <SignupNote view={view} />
      <p class="ld-status">
        <span class="ld-status-grade">Route status: project</span> Built, and running end to end on the Android 17 emulator in CI. Not yet checked on a
        real Pixel.
      </p>
    </div>
    <Game route={view.route} />
  </section>
);

const Topo: FC = () => (
  <nav class="ld-topo" aria-labelledby="topo-title">
    <h2 id="topo-title" class="ld-topo-title">
      The route: nine pitches to the top
    </h2>
    <ol>
      {PITCHES.map(([id, p, name, grade, what]) => (
        <li>
          <a href={`#${id}`}>
            <span class="ld-topo-p" aria-hidden="true">
              {p}
            </span>
            <span class="ld-topo-name">
              {name} <span class="ld-grade">{grade}</span>
            </span>
            <span class="ld-topo-what">{what}</span>
          </a>
        </li>
      ))}
    </ol>
  </nav>
);

const SERVER_WHERE = "one Docker image, on Fly.io, Railway, a small server you rent, or a computer at home";

/** How it works' first move: an account here where a family can sign up now (open, or with an operator's link), else a server of their own. */
const FirstMove: FC<{ view: LandingView }> = ({ view }) => {
  if (!canJoin(view)) {
    return (
      <>
        <h3>Run your Belay server</h3>
        <p>It keeps your family's data and serves your parent page: {SERVER_WHERE}.</p>
      </>
    );
  }
  const host = new URL(view.publicUrl).host;
  const operator = view.signup.operator ?? "whoever runs it";
  const here =
    view.signup.state === "invite"
      ? `With a sign-up link from ${operator}, make your family's account here, at ${host}. They run it, and keep each family's data walled off from the others'.`
      : `Make your family's account here, at ${host}. ${capital(operator)} runs it, and keeps each family's data walled off from the others'.`;
  return (
    <>
      <h3>Sign up, or run your own</h3>
      <p>
        {here} Or run your own Belay server: {SERVER_WHERE}.
      </p>
    </>
  );
};

/** How it works: where a family can sign up here, the first move is that, or running their own server. */
const How: FC<{ view: LandingView }> = ({ view }) => (
  <section class="ld-pitch" id="how" aria-labelledby="how-title">
    <PitchLabel id="how" tape="sun" />
    <h2 id="how-title">How it works</h2>
    <p class="bl-lede ld-pitch-lede">Three moves, and the phone keeps your family's rules by itself.</p>
    <ol class="ld-steps">
      <li class="bl-card ld-step">
        <span class="ld-step-hold" aria-hidden="true">
          1
        </span>
        <FirstMove view={view} />
      </li>
      <li class="bl-card ld-step">
        <span class="ld-step-hold ld-step-hold-2" aria-hidden="true">
          2
        </span>
        <h3>Set up the phone</h3>
        <p>
          Reset a used Pixel 8, plug it into your computer with a USB-C cable, and make Belay the phone's manager, its “device owner”, with the setup kit
          or the Android SDK.
        </p>
      </li>
      <li class="bl-card ld-step">
        <span class="ld-step-hold ld-step-hold-3" aria-hidden="true">
          3
        </span>
        <h3>Belay on</h3>
        <p>
          The phone keeps the rules, offline too. You answer requests and change the rules on your parent page, or by asking{" "}
          {view.chat ? "Belay's chat or your own AI app" : "your AI app"}.
        </p>
      </li>
    </ol>
    <div class="bl-card bl-tint-butter ld-rack">
      <h3>The rack: what you need</h3>
      <ul>
        <li>A used Pixel 8, updated to Android 17</li>
        <li>A computer with Docker and Chrome or Edge, or with the Android SDK</li>
        <li>A USB-C cable that carries data (some only charge)</li>
        <li>{canJoin(view) ? "An account here, or somewhere to run your own server: Fly.io, Railway, a small VPS or a computer at home" : "Somewhere to run the server: Fly.io, Railway, a small VPS or a computer at home"}</li>
        <li>A first day together, to show your kid what they see</li>
      </ul>
      <p>
        <a href={`${DOCS}/guide.md`}>The guide</a> walks a parent who has never used adb through all of it, from a used Pixel 8 to a phone your kid
        uses.
      </p>
    </div>
  </section>
);

const Apps: FC<{ kid: string }> = ({ kid }) => (
  <section class="ld-pitch ld-split" id="apps" aria-labelledby="apps-title">
    <div class="ld-split-text">
      <PitchLabel id="apps" tape="pink" />
      <h2 id="apps-title">New apps wait for a parent</h2>
      <p class="bl-lede">
        When your kid installs something new, it stays paused until a parent says yes. They can tell you why they want it in a “Why I want it” box, and
        they see every answer.
      </p>
      <p>
        On your parent page, each app shows where it came from and the sensitive permissions it asks for, with “new” badges, your notes and its review
        history. When you're ready, new apps can run without asking.
      </p>
      <Beta>stem the chimney, wait at the top for a yes. Snacks help.</Beta>
    </div>
    <figure class="ld-split-art">
      <WaitingScreen kid={kid} />
      <figcaption>A new app, waiting, with {kid}'s reason. Drawn, with a made-up app.</figcaption>
    </figure>
  </section>
);

const Time: FC<{ kid: string }> = ({ kid }) => (
  <section class="ld-pitch ld-split is-flipped" id="time" aria-labelledby="time-title">
    <div class="ld-split-text">
      <PitchLabel id="time" tape="lilac" />
      <h2 id="time-title">Bedtimes, school time and daily limits</h2>
      <p class="bl-lede">
        Turn screen time on, and the phone keeps the schedule by itself, offline too: bedtime, school hours, your own times, and daily limits per app,
        per group of apps or in total.
      </p>
      <p>
        Your kid sees the time they have left, and a warning before it runs out. When time's up, they can ask for more, and you answer with 15, 30 or 60
        minutes. At bedtime they can still call and text you, 911 and 988.
      </p>
      <Beta>the overhang gets steeper after 9 pm. Rest on the jug marked “Bedtime”.</Beta>
    </div>
    <figure class="ld-split-art">
      <BedtimeScreen kid={kid} />
      <figcaption>Bedtime on {kid}'s phone, kept by the phone itself.</figcaption>
    </figure>
  </section>
);

const Stages: FC = () => (
  <section class="ld-pitch ld-split" id="stages" aria-labelledby="stages-title">
    <div class="ld-split-text">
      <PitchLabel id="stages" tape="sky" />
      <h2 id="stages-title">More freedom, in stages you write</h2>
      <p class="bl-lede">
        Write your family's stages, each with its rules and, in your words, how to reach it, like “A month of keeping to the limits”. Your kid's phone
        shows their stage and what the next one changes.
      </p>
      <p>Moving up is always a parent's tap: an AI app can only suggest it.</p>
      <p>
        The last stage is <b>Off belay</b>. It blocks nothing, and your kid can see it from the first day, with your words for when it comes, like
        “When you turn 16”. When it's time, Belay hands the phone over: it lifts its locks, and after a reset the phone is simply theirs.
      </p>
    </div>
    <figure class="ld-split-art ld-stages-art">
      <ol class="ld-stage-steps" aria-label="Stages one family might write">
        <li class="ld-stage-step">
          <b>First phone</b>
          <span>2 hours a day, bedtime at 8:30</span>
        </li>
        <li class="ld-stage-step">
          <b>A month of keeping to the limits</b>
          <span>3 hours a day, bedtime at 9</span>
        </li>
        <li class="ld-stage-step">
          <b>Middle school</b>
          <span>No daily total, bedtime at 9:30</span>
        </li>
        <li class="ld-stage-step is-summit">
          <b>Off belay</b>
          <span>When you turn 16</span>
        </li>
      </ol>
      <figcaption>Made-up stages. Each family writes its own.</figcaption>
    </figure>
  </section>
);

const Help: FC = () => (
  <section class="ld-pitch ld-split is-flipped" id="help" aria-labelledby="help-title">
    <div class="ld-split-text">
      <PitchLabel id="help" tape="teal" />
      <h2 id="help-title">911 and 988 always work</h2>
      <p class="bl-lede">Whatever the rules and whatever the time, your kid can call or text 911 and 988.</p>
      <p>
        Their phone has an “I need help” button: one tap tells you right away, and shares where the phone is only if your kid chooses to. Their emergency
        card has 911, 988 and your numbers, and works while the phone is paused.
      </p>
      <Beta>the biggest jug on the wall. Always there, never chipped.</Beta>
    </div>
    <div class="ld-split-art">
      <BigJug />
    </div>
  </section>
);

const Ai: FC<{ kid: string; chat: boolean }> = ({ kid, chat }) => (
  <section class="ld-pitch ld-split" id="ai" aria-labelledby="ai-title">
    <div class="ld-split-text">
      <PitchLabel id="ai" tape="orange" />
      <h2 id="ai-title">{chat ? "Ask Belay's chat, your own AI app, or neither" : "Works with your own AI app, like Claude, or none"}</h2>
      <p class="bl-lede">
        {chat
          ? "Everything is on your parent page. If you like, turn on Belay's chat there, or connect your own AI app, like Claude, and ask things like “what did they install this week, and is it OK?”"
          : "Everything is on your parent page. If you like, connect your own AI app, like Claude, and ask it things like “what did they install this week, and is it OK?”"}
      </p>
      <p>
        It reads only the kinds of data you allow. It can tighten a rule, like blocking an app or pausing the phone, but anything that loosens a rule waits
        until a parent taps Approve.{" "}
        {chat
          ? "The chat is off until a parent turns it on: then what you type, and what it reads for you, goes to its AI model through Vercel's AI Gateway, which must keep none of it and train on none of it. It has a small budget a day and a month, and stops there."
          : "Belay's server never calls an AI itself."}
      </p>
      <p class="ld-aside">In climbing, beta is advice about a route. Your AI app can spray all the beta it likes. It never holds the rope.</p>
    </div>
    <figure class="ld-split-art">
      <div class="ld-chat">
        <p class="ld-chat-me">What did {kid} install this week?</p>
        <p class="ld-chat-ai">
          One new app is waiting: Fraction Forest, a maths game. {kid} wrote: “Our class uses it for fractions homework.” If it looks right to you,
          approve it on your parent page.
        </p>
      </div>
      <figcaption>A made-up conversation. Approving stays on the parent page.</figcaption>
    </figure>
  </section>
);

const Rack: FC = () => (
  <section class="ld-pitch" id="rack" aria-labelledby="rack-title">
    <div class="ld-pitch-label">
      <span class="ld-bolt ld-bolt-gear" aria-hidden="true">
        +
      </span>
      <span class="bl-tape ld-tape-lime">Gear check</span>
    </div>
    <h2 id="rack-title">Also on the rack</h2>
    <ul class="ld-cards">
      <li class="bl-card bl-tint-sage">
        <h3>Silence is a signal</h3>
        <p>A phone that stops checking in, stops being Belay's to manage, or loses a permission shows up plainly: “silent for 14 hours”.</p>
      </li>
      <li class="bl-card bl-tint-sky">
        <h3>Web filtering</h3>
        <p>
          A filtering Private DNS service every app on the phone uses, so adult sites don't load, and lists of sites to allow or block. The service you
          pick sees the names of the sites the phone looks up.
        </p>
      </li>
      <li class="bl-card bl-tint-peach">
        <h3>Locked settings</h3>
        <p>
          With protection on, the settings that would undo Belay are locked: safe mode, new users, sideloading, VPNs, Private DNS and the clock. Factory
          reset and USB debugging are a separate step, for when you're ready.
        </p>
      </li>
      <li class="bl-card bl-tint-lilac">
        <h3>Caregivers</h3>
        <p>A grandparent or a babysitter gets a sign-in of their own, with the phones and the things you choose, until a date you set. Your kid sees their name.</p>
      </li>
      <li class="bl-card bl-tint-butter">
        <h3>Location, off by default</h3>
        <p>Off until you turn it on. Your kid gets a notification every time you check, and their phone says when it shares on a schedule.</p>
      </li>
      <li class="bl-card bl-tint-rose">
        <h3>Calls, if you want them</h3>
        <p>Belay can be the phone app, with approved contacts and quiet times. A record of calls, if you turn it on, says who and when, never what's said.</p>
      </li>
    </ul>
  </section>
);

const Kid: FC<{ kid: string }> = ({ kid }) => (
  <section class="ld-pitch ld-split is-flipped" id="kid" aria-labelledby="kid-title">
    <div class="ld-split-text">
      <PitchLabel id="kid" tape="yellow" />
      <h2 id="kid-title">What your kid sees</h2>
      <p class="bl-lede">
        Belay is never a secret. The phone always says it's managed by a parent, and lists exactly what you can see, made from the same code that collects
        it.
      </p>
      <p>Your kid sees every rule, every request and every answer, and what Belay told you. Their phone's Belay screens:</p>
      <ul class="ld-screens">
        <li>Home: the phone's state in one line, and what works now</li>
        <li>My requests</li>
        <li>My stage</li>
        <li>This phone's rules</li>
        <li>What your parent can see</li>
        <li>What Belay told your parent</li>
        <li>Help, with “I need help”</li>
      </ul>
    </div>
    <figure class="ld-split-art">
      <CanSeeScreen kid={kid} />
      <figcaption>“What your parent can see”, on {kid}'s phone.</figcaption>
    </figure>
  </section>
);

const Privacy: FC<{ chat: boolean }> = ({ chat }) => (
  <section class="ld-pitch" id="privacy" aria-labelledby="privacy-title">
    <div class="ld-split ld-split-tight">
      <div class="ld-split-text">
        <PitchLabel id="privacy" tape="sage" />
        <h2 id="privacy-title">Private by default, and open source</h2>
        <p class="bl-lede">
          Your family's data stays on its Belay server: your own, or one you sign up on. No ads, no trackers, no analytics and no crash-reporting tools, on
          the phone or the server.
        </p>
      </div>
      <div class="ld-split-art">
        <Ledge />
      </div>
    </div>
    <ul class="ld-cards ld-cards-2">
      <li class="bl-card">
        <h3>Nothing goes out readable</h3>
        <p>
          {chat
            ? "The server never sends your family's data anywhere in readable form, except to the chat's AI model once a parent turns the chat on. Otherwise it only reaches out for an AI app's public details, when you connect one; for end-to-end encrypted notifications to your own browser; and, if you sign in with Google, to Google, to confirm each sign-in."
            : "The server never calls an AI and never sends your family's data anywhere in readable form. It only reaches out for an AI app's public details, when you connect one; for end-to-end encrypted notifications to your own browser; and, if you sign in with Google, to Google, to confirm each sign-in."}
        </p>
      </li>
      <li class="bl-card">
        <h3>You choose what AI reads</h3>
        <p>
          {chat
            ? "Settings decide which kinds of data an AI app, or the chat, may read. What it reads goes to its model's maker (Anthropic, for Claude), for those kinds only. Without either, nothing does."
            : "Settings decide which kinds of data an AI app may read. What it reads goes to its maker (Anthropic, for Claude), for those kinds only. Without one, nothing does."}
        </p>
      </li>
      <li class="bl-card">
        <h3>Where the server runs matters</h3>
        <p>
          Run it yourself, and the data stays on a machine you choose. On a server someone else runs, like this one, whoever runs it can read what's stored
          there, and so can the company whose machines it runs on, like Fly.io or Railway.
        </p>
      </li>
      <li class="bl-card">
        <h3>Read every line</h3>
        <p>
          Belay is open source, under the Apache-2.0 license. What a determined kid can still do is written down too, in{" "}
          <a href={`${DOCS}/threat-model.md`}>the threat model</a>.
        </p>
      </li>
    </ul>
    <p class="ld-more ld-links">
      <a href={`${DOCS}/privacy.md`}>Everything Belay keeps, and for how long</a>
      <a href={REPO}>The code</a>
    </p>
  </section>
);

/** "Can I sign up here?", as sign-up is on this server now. */
function canSignUp(view: LandingView): string {
  const operator = view.signup.operator ?? "whoever runs it";
  const yourOwn = "You can run your own Belay server instead: the guide walks you through it, from a used Pixel 8 to a phone your kid uses.";
  switch (view.signup.state) {
    case "closed":
      return "Not yet. Hosted accounts are in early testing. You can run your own Belay server today: the guide walks you through it, from a used Pixel 8 to a phone your kid uses.";
    case "open":
      return `Yes, with Sign up. ${capital(operator)} runs this server and holds every family's data on it, so read their privacy policy and terms first. Hosted accounts are new, in early testing. ${yourOwn}`;
    case "invite":
      return `With an invitation: ask ${operator} for a sign-up link. They run this server and hold every family's data on it. ${yourOwn}`;
    case "full":
      return `Not right now: this server has as many families as ${operator} can take. ${yourOwn}`;
    case "not_set_up":
      return `Not yet: sign-up opens once ${operator} has set this server up. ${yourOwn}`;
  }
}

const faqs = (view: LandingView): [string, string][] => [
  [
    "Which phones does it work on?",
    "Android only: Belay is made for a used Pixel 8 on Android 17. It refuses anything older than Android 12, and so far only Android 17 has been checked, on the emulator. No iPhones.",
  ],
  [
    "Is it ready to use?",
    "It's built, and it runs end to end on the Android 17 emulator in CI. It hasn't been checked on a real Pixel yet: those checks come before it's safe to hand a phone over, and their checklists are in the repository.",
  ],
  [
    "Does Belay read my kid's messages?",
    "No. Belay never collects messages, what's said on calls, photos, or what's on the screen. Texting isn't managed yet, so the texting app works with anyone. If you turn on a record of calls, it keeps who called and when, and for how long, never what was said, and never calls with 911 or 988.",
  ],
  [
    "Do I need an AI app?",
    "No. Everything is on the parent page. An AI app, like Claude, is optional: it reads what you allow, can tighten a rule, and can suggest loosening one, which waits for your tap.",
  ],
  ["Can I sign up here?", canSignUp(view)],
  [
    "Who can see my family's data?",
    "You and the other parents you add; caregivers, only what you give them; whoever runs your Belay server, and the company whose machines it runs on; and, if you connect an AI app, its maker, for the kinds of data you allow. Your kid's phone lists what you can see.",
  ],
  [
    "Can my kid get around it?",
    "A determined kid can try, and there are things Android can't stop. The threat model lists them plainly. Belay tells you when something looks off, like a proxy or wireless debugging turned on, or a phone that's gone quiet.",
  ],
  [
    "What does it cost?",
    "Belay itself is free. Running the server costs what the place you run it charges: Fly.io's free allowance (with a card on file), Railway at $5 a month, a small VPS, or a computer you already have. And a used Pixel 8.",
  ],
  [
    "Why “Belay”?",
    "A belayer doesn't climb for you. They hold the rope so a fall stays short, and they give more slack as you get better. Also, it's shorter than “Parental Controls That Loosen Over Time”.",
  ],
];

const Faq: FC<{ view: LandingView }> = ({ view }) => (
  <section class="ld-pitch" id="faq" aria-labelledby="faq-title">
    <PitchLabel id="faq" tape="rose" />
    <h2 id="faq-title">Questions</h2>
    <div class="ld-faq">
      {faqs(view).map(([q, a]) => (
        <details class="ld-faq-item">
          <summary>{q}</summary>
          <p>{a}</p>
        </details>
      ))}
    </div>
    <p class="ld-more">
      More in <a href={`${DOCS}/guide.md`}>the guide</a>, <a href={`${DOCS}/threat-model.md`}>the threat model</a> and{" "}
      <a href={`${REPO}#readme`}>the README</a>.
    </p>
  </section>
);

const Footer: FC<{ view: LandingView }> = ({ view }) => (
  <footer class="ld-summit" id="summit">
    <Summit />
    <p class="ld-summit-kicker" data-summit>
      Summit · You topped out
    </p>
    <h2 class="ld-summit-title">Off belay. Nice climbing.</h2>
    <div class="bl-actions ld-summit-actions">
      <MainButton view={view} />
      <a class="bl-btn bl-btn-secondary" href={`${DOCS}/server.md`}>
        Run it yourself
      </a>
    </div>
    {canJoin(view) && (
      <p class="ld-summit-signin">
        Signed up already? <a href="/login">Sign in</a>.
      </p>
    )}
    <nav class="ld-footer-nav" aria-label="More about Belay">
      <a href={`${DOCS}/guide.md`}>The setup guide</a>
      <a href={`${DOCS}/server.md`}>Running a server</a>
      <a href={`${DOCS}/demo.md`}>The demo</a>
      <a href={`${DOCS}/privacy.md`}>What Belay keeps</a>
      <a href={`${DOCS}/threat-model.md`}>Threat model</a>
      <a href={`${DOCS}/mcp.md`}>AI apps and MCP</a>
      <a href={REPO}>The code</a>
      <a href="/care/login">Caregiver sign-in</a>
    </nav>
    {(view.legal.privacy || view.legal.terms) && (
      <p class="ld-legal ld-links">
        {view.legal.privacy && <a href={view.legal.privacy}>Privacy policy</a>}
        {view.legal.terms && <a href={view.legal.terms}>Terms</a>}
      </p>
    )}
    <p class="ld-fine">
      This page sets no cookies, loads nothing from other sites, and forgets your score when you leave. The kids, grown-ups, dogs and apps on it are made
      up. Belay is open source, under the Apache-2.0 license.
    </p>
  </footer>
);

export const LandingPage: FC<{ view: LandingView }> = ({ view }) => {
  const kid = view.route.kid.name;
  const canonical = `${view.publicUrl}/`;
  return (
    <html lang="en">
      <head>
        <meta charset="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <meta name="color-scheme" content="light dark" />
        <meta name="theme-color" content="#f7f1e6" media="(prefers-color-scheme: light)" />
        <meta name="theme-color" content="#131722" media="(prefers-color-scheme: dark)" />
        <title>{TITLE}</title>
        <meta name="description" content={DESCRIPTION} />
        <link rel="canonical" href={canonical} />
        <meta property="og:type" content="website" />
        <meta property="og:site_name" content="Belay" />
        <meta property="og:title" content="Belay holds the rope while your kid climbs" />
        <meta property="og:description" content={DESCRIPTION} />
        <meta property="og:url" content={canonical} />
        <link rel="icon" href={view.assets.icon} type="image/svg+xml" />
        <link rel="apple-touch-icon" href={view.assets.touchIcon} />
        <link rel="stylesheet" href={view.assets.brand} />
        <link rel="stylesheet" href={view.assets.art} />
        <link rel="stylesheet" href={view.assets.css} />
        <script src={view.assets.js} defer></script>
      </head>
      <body class="bl-page ld">
        <a class="bl-skip" href="#main">
          Skip to the page
        </a>
        <Header />
        <main id="main">
          <Hero view={view} />
          <Topo />
          <div class="ld-route">
            <How view={view} />
            <Apps kid={kid} />
            <Time kid={kid} />
            <Stages />
            <Help />
            <Ai kid={kid} chat={view.chat} />
            <Rack />
            <Kid kid={kid} />
            <Privacy chat={view.chat} />
            <Faq view={view} />
          </div>
        </main>
        <Footer view={view} />
        <div class="ld-altimeter" aria-hidden="true" hidden>
          <span class="ld-alt-m">0 m</span>
          <span class="ld-alt-p">The Warm-Up</span>
        </div>
        <div class="bl-toasts" aria-hidden="true" />
      </body>
    </html>
  );
};
