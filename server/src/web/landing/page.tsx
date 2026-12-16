/**
 * The page about Belay (web/landing.tsx serves it): what Belay is, in short plain words that
 * claim nothing the code doesn't do, with an optional climbing game after the FAQ. The details live in the
 * docs, a link away. Every sentence about Belay rests on README.md, docs/guide.md,
 * docs/privacy.md or the phone's own strings; the climbing is only in the drawings, the game and
 * the jokes.
 */
import type { Child, FC } from "hono/jsx";
import type { SignupState } from "../../auth/signup.js";
import { Mark } from "../art/phone.js";
import { DOCS } from "../pages/add.js";
import { Game } from "./game.js";
import { AskChat, BedtimeScreen, BigJug, CanSeeScreen, ExtraIcon, LadderBelayer, Summit, WaitingScreen } from "./pictures.js";
import type { Route } from "./route.js";

export const REPO = "https://github.com/brooker-fam/belay";
const GUIDE = `${DOCS}/guide.md`;

export interface LandingView {
  publicUrl: string;
  route: Route;
  assets: { brand: string; art: string; css: string; js: string; icon: string; touchIcon: string };
  /** Sign-up on this server now (auth/signup.ts's signupState), and who runs it (BELAY_OPERATOR). */
  signup: { state: SignupState; operator: string | null };
  /** The operator's privacy policy and terms (BELAY_PRIVACY_URL, BELAY_TERMS_URL), when they're set. */
  legal: { privacy: string | null; terms: string | null };
  /** Whether this server has Belay's chat (an AI Gateway key, config.ts): the page mentions the chat only then. */
  chat: boolean;
}

/** The best next step on this server, given its current sign-up policy and capacity. */
const parentSignIn = { href: "/login", label: "Parent sign-in" };
const mainActions = {
  open: { href: "/signup", label: "Create a family account" },
  invite: { href: "/signup", label: "How to join" },
  closed: parentSignIn,
  full: parentSignIn,
  not_set_up: { href: "#setup", label: "See the setup steps" },
} satisfies Record<SignupState, { href: string; label: string }>;

const MainButton: FC<{ view: LandingView }> = ({ view }) => {
  const { href, label } = mainActions[view.signup.state];
  return <a class="bl-btn bl-btn-primary" href={href}>{label}</a>;
};

const SignupNote: FC<{ view: LandingView }> = ({ view }) => {
  const operator = view.signup.operator ?? "the server operator";
  const notes = {
    open: <a href="#setup">What you’ll need to set up a phone</a>,
    invite: `Ask ${operator} for a link to start a new family.`,
    closed: "New family sign-ups are closed here. If your family already has an account, you can sign in.",
    full: "This server is full. Families with an account can still sign in.",
    not_set_up: `This server is still being set up by ${operator}. Check back for family accounts.`,
  };
  return <p class="ld-note">{notes[view.signup.state]}</p>;
};

export const TITLE = "Belay: parental controls your kid can see";
export const DESCRIPTION =
  "Open-source parental controls for a kid's first Android phone. Approve apps, set bedtime and see when your kid asks for help. Your kid can see the rules you set.";

const Header: FC = () => (
  <header class="ld-top">
    <a class="ld-brand" href="/">
      <Mark size={34} />
      <span>Belay</span>
    </a>
    <nav class="ld-nav" aria-label="On this page">
      <a href="#kid">What kids see</a>
      <a href="#phone">What it does</a>
      <a href="#privacy">Privacy</a>
      <a href="#compare">Compare</a>
      <a href="#setup">Setup</a>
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
      <h1 id="hero-title">
        Phone rules <span class="ld-nowrap">your kid can see.</span>
      </h1>
      <p class="ld-hero-sub">
        Manage your kid's first Android phone at {new URL(view.publicUrl).host}. Choose their apps and set a bedtime.
        Your kid can ask you for a new app or more time right from their phone.
      </p>
      <div class="ld-hero-actions">
        <MainButton view={view} />
      </div>
      <SignupNote view={view} />
    </div>
    <KidSees kid={view.route.kid.name} />
  </section>
);

const KidSees: FC<{ kid: string }> = ({ kid }) => (
  <section class="ld-kid-preview" id="kid" aria-labelledby="kid-title">
    <h2 id="kid-title">What your kid sees</h2>
    <figure class="ld-art ld-panel-art bl-art">
      <CanSeeScreen kid={kid} />
      <figcaption>Your kid can open this screen any time. The list updates when you change what their phone shares.</figcaption>
    </figure>
  </section>
);

/** The six smaller things the phone does, each a drawing, a name and one line (guide §6 and §7). */
const EXTRAS = [
  ["lock", "Protect your settings", "You can lock settings on the phone so your kid can’t remove Belay or change the rules there."],
  ["filter", "Block adult websites", "Web filtering helps keep known adult sites from loading. You can also block specific sites in Chrome."],
  ["quiet", "See when the phone last connected", "If the battery dies or the phone loses internet access, your dashboard shows when it last checked in."],
  ["key", "Share access with a caregiver", "Give a grandparent or sitter their own sign-in. Choose which phones they can manage, what they can do and when access ends."],
  ["pin", "See location history", "In fully managed mode, new phones check their location every 30 minutes. Open Location and help to see recent locations, change the schedule or turn sharing off."],
  ["call", "Manage calls and text alerts", "Choose who can call your kid. You can also get alerts about texts that might need your attention."],
] as const;

const PhoneDoes: FC<{ kid: string }> = ({ kid }) => (
  <section class="ld-sec" id="phone" aria-labelledby="phone-title">
    <h2 id="phone-title">What the phone does</h2>
    <p>Once you set the rules, the phone follows them even when it’s offline.</p>
    <ul class="ld-shots">
      <li>
        <div class="ld-shot-art bl-art">
          <WaitingScreen kid={kid} />
        </div>
        <h3>Approve new apps</h3>
        <p>Your kid can tell you why they want an app. You can read their note before you decide.</p>
      </li>
      <li>
        <div class="ld-shot-art bl-art">
          <BedtimeScreen kid={kid} />
        </div>
        <h3>Set a bedtime</h3>
        <p>Set bedtime, school hours and daily limits. Your kid can ask you for more time.</p>
      </li>
      <li>
        <div class="ld-shot-art ld-shot-jug bl-art">
          <BigJug />
        </div>
        <h3>Ask a parent for help</h3>
        <p>
          When your kid taps “I need help,” their message appears under Requests as soon as their phone is online. Turn on browser notifications for an alert.
          The emergency card lets them make a call, even at bedtime.
        </p>
      </li>
    </ul>
    <ul class="ld-icons">
      {EXTRAS.map(([icon, name, line]) => (
        <li>
          <ExtraIcon kind={icon} />
          <h3>{name}</h3>
          <p>{line}</p>
        </li>
      ))}
    </ul>
    <p class="ld-more">
      <a href={`${GUIDE}#6-the-first-day`}>Explore the phone settings</a>
    </p>
  </section>
);

const Stages: FC<{ route: Route }> = ({ route }) => (
  <section class="ld-sec ld-two" id="stages" aria-labelledby="stages-title">
    <div class="ld-text">
      <h2 id="stages-title">Give your kid more freedom over time</h2>
      <p>You decide when bedtime gets later or a daily limit comes off. Describe each stage in your own words so your kid can see what comes next.</p>
      <p>The last stage, “Off belay”, ends screen-time limits and schedules. When you're ready to hand over the phone, you remove the remaining
        restrictions, stop data collection and reset it together.</p>
    </div>
    <figure class="ld-art ld-ladder-art bl-art">
      <ol class="ld-ladder" aria-label="Example stages">
        <li>
          <b>First phone</b>
          <span>2 hours a day, bedtime at 8:30</span>
        </li>
        <li>
          <b>A month of keeping to the limits</b>
          <span>3 hours a day, bedtime at 9</span>
        </li>
        <li>
          <b>Middle school</b>
          <span>No daily total, bedtime at 9:30</span>
        </li>
        <li class="is-top">
          <b>Off belay</b>
          <span>When you turn 16</span>
        </li>
      </ol>
      <LadderBelayer look={route.adult} />
      <figcaption class="ld-chalk">One family's example</figcaption>
    </figure>
  </section>
);

/** What a family's data is, who else can see it, and what an AI may do: privacy.md, guide §1 and §5. */
const Privacy: FC<{ kid: string; chat: boolean; privacyUrl: string | null }> = ({ kid, chat, privacyUrl }) => (
  <section class="ld-sec ld-two ld-privacy" id="privacy" aria-labelledby="privacy-title">
    <div class="ld-text">
      <h2 id="privacy-title">Who can see your family's data?</h2>
      <ul class="ld-checks">
        <li>Your family has its own account. You choose which adults can help manage your kid’s phone.</li>
        <li>You can turn location sharing and text alerts on or off for each phone. If you use a web filter, its provider sees the names of sites the phone looks up.</li>
        <li>If you connect an AI app, its provider can see the phone’s status and rules. In Settings, you choose what else it can read, such as app usage.</li>
        {chat && <li>Before your first message, Belay's chat asks your permission to send your words and the data it reads through
          Vercel's AI Gateway to its model. Belay requires the model provider to discard the data and keep it out of training.</li>}
        <li>An AI app can pause the phone. To loosen a rule, it needs a parent's approval.</li>
      </ul>
      <p class="ld-more">
        {privacyUrl ? <a href={privacyUrl}>Read the privacy policy</a> : <a href={`${DOCS}/privacy.md`}>What Belay collects</a>}
      </p>
    </div>
    <figure class="ld-art ld-chat-art bl-art">
      <AskChat kid={kid} />
      <figcaption class="ld-chalk">An example of what a parent can ask</figcaption>
    </figure>
  </section>
);

const Comparison: FC = () => (
  <section class="ld-sec" id="fit" aria-labelledby="compare">
    <h2 id="compare">Which first phone fits your family?</h2>
    <div class="ld-fit">
      <div class="ld-fit-card">
        <h3>Start with calls and texts</h3>
        <p>
          <strong>Gabb Phone 4</strong> comes with calls, texts and GPS, and leaves out the web browser and social media. You can limit calls
          and texts to contacts you approve. The phone requires a Gabb service plan.
        </p>
        <a href="https://gabb.com/gabb-phone/">Explore the Gabb Phone</a>
      </div>
      <div class="ld-fit-card">
        <h3>Hand down an Android you already own</h3>
        <p>
          <strong>Google Family Link</strong> works with your kid’s Google Account on a compatible Android phone. You can set a bedtime,
          approve Google Play downloads and see which apps your kid spends the most time on.
        </p>
        <a href="https://support.google.com/families/answer/7101025?hl=en">Check Family Link’s requirements</a>
      </div>
      <div class="ld-fit-card">
        <h3>Get a heads-up about bullying</h3>
        <p>
          <strong>Bark Phone</strong> can alert you to signs of bullying in your kid’s texts. On the Starter plan, your kid can call and text
          contacts you approve. An Advanced plan lets you add apps like Discord, where Bark can also flag concerning text chats.
        </p>
        <a href="https://www.bark.us/bark-phone/">Compare Bark Phone plans</a>
      </div>
      <div class="ld-fit-card">
        <h3>Let your kid see what changes next</h3>
        <p>
          With <strong>Belay</strong> on Android, your kid can see the rules you set. If bedtime moves from 8:30 to 9 at the next stage,
          they can see what it takes to get there. People outside your approved contacts can still text them.
        </p>
        <a href={GUIDE}>Read the Belay setup guide</a>
      </div>
    </div>
  </section>
);

const Setup: FC = () => (
  <section class="ld-sec" id="setup" aria-labelledby="setup-title">
    <h2 id="setup-title">How to set up a phone</h2>
    <p>Using Family Link? Keep your Google account. Choose Belay Kids in Add a phone for requests and a shared agreement.
      Family Link handles downloads and screen time. The steps below are for fully managed phones only.</p>
    <p>We tested fully managed setup on a simulated Android 17 phone. Testing on physical phones is still underway. Check the <a href={`${GUIDE}#the-phone`}>phone requirements</a> before you start.</p>
    <ol class="ld-steps">
      <li>
        <span class="ld-step-hold" aria-hidden="true">
          1
        </span>
        <h3>Prepare the phone</h3>
        <p>You'll need a computer, a USB data cable and a phone running Android 12 or newer. Back up anything you want to keep before you factory-reset the phone.</p>
      </li>
      <li>
        <span class="ld-step-hold ld-step-hold-2" aria-hidden="true">
          2
        </span>
        <h3>Connect it to your family account</h3>
        <p>On your parent page, choose <strong>Add a phone</strong> to get a one-time code. Follow the <a href={`${GUIDE}#4-get-belay-onto-the-phone`}>phone setup guide</a> to install Belay over USB and enter the code.</p>
      </li>
      <li>
        <span class="ld-step-hold ld-step-hold-3" aria-hidden="true">
          3
        </span>
        <h3>Set your family's rules</h3>
        <p>Choose the apps your kid can use, set a bedtime and answer their requests from your parent page.</p>
      </li>
    </ol>
    <div class="ld-after-steps">
      <p>
        Using a hosted account? Your server is already set up. If you prefer, you can <a href={`${DOCS}/server.md`}>run your own server</a>.
      </p>
    </div>
  </section>
);

const Faq: FC = () => {
  const items: [string, Child][] = [
    [
      "Does my kid get an alert when I look at location history?",
      <p>No. Their phone shows the sharing schedule. You can open saved locations without sending an alert.
        If you choose “Check now,” your kid gets a notice when the phone shares its current location.</p>,
    ],
    [
      "Does Belay read my kid's messages?",
      <p>
        Only if you turn on text alerts. Your kid’s phone can flag messages, like a stranger asking to meet. You choose whether alerts include
        the flagged message. Belay skips texts with the 988 crisis line.
      </p>,
    ],
    [
      "Can my kid get around the controls?",
      <p>
        Yes. For example, your kid can factory-reset the phone from Settings until you lock that option.
        Read more about <a href={`${DOCS}/threat-model.md`}>what the controls can and can’t prevent</a>.
      </p>,
    ],
    [
      "Can two parents manage the same phone?",
      <p>
        Yes. In Settings, under Parents, choose “Invite another parent” and share the link. They make their own account and can manage every phone in your family.
      </p>,
    ],
    [
      "Why “Belay”?",
      <p>
        In climbing, the belayer holds the rope while someone else climbs. We named Belay for that role. You set the first phone rules together and can give your kid more freedom over time.
      </p>,
    ],
  ];
  return (
    <section class="ld-sec" id="faq" aria-labelledby="faq-title">
      <h2 id="faq-title">Questions</h2>
      <div class="ld-faq">
        {items.map(([q, a]) => (
          <details class="ld-faq-item">
            <summary>{q}</summary>
            {a}
          </details>
        ))}
      </div>
    </section>
  );
};

const Footer: FC<{ view: LandingView }> = ({ view }) => (
  <footer class="ld-summit" id="summit">
    <Summit fur={view.route.fur} />
    <h2 class="ld-summit-title">Get started with Belay</h2>
    <div class="bl-actions ld-summit-actions">
      <MainButton view={view} />
    </div>
    <nav class="ld-footer-nav" aria-label="More about Belay">
      <a href={GUIDE}>Parent setup guide</a>
      <a href={`${DOCS}/demo.md`}>Run a demo on your computer</a>
      <a href={REPO}>Belay's source code on GitHub</a>
      <a href={`${DOCS}/privacy.md`}>Data Belay collects</a>
      <a href={`${DOCS}/threat-model.md`}>What Belay can protect against</a>
      <a href={`${DOCS}/mcp.md`}>Connect an AI app</a>
      <a href="/care/login">Caregiver sign-in</a>
    </nav>
    {(view.legal.privacy || view.legal.terms) && (
      <p class="ld-legal ld-links">
        {view.legal.privacy && <a href={view.legal.privacy}>Privacy policy</a>}
        {view.legal.terms && <a href={view.legal.terms}>Terms</a>}
      </p>
    )}
    <p class="ld-fine">
      This page sets no cookies. The example phones and families are fictional.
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
        <meta property="og:title" content="Belay: phone rules your kid can see" />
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
          <PhoneDoes kid={kid} />
          <Stages route={view.route} />
          <Privacy kid={kid} chat={view.chat} privacyUrl={view.legal.privacy} />
          <Comparison />
          <Setup />
          <Faq />
          <Game route={view.route} />
        </main>
        <Footer view={view} />
        <div class="ld-altimeter" aria-hidden="true" hidden>
          <span class="ld-alt-m">0 m</span>
          <span class="ld-alt-p" />
        </div>
        <div class="bl-toasts" aria-hidden="true" />
      </body>
    </html>
  );
};
