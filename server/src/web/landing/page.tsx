/**
 * The page about Belay (web/landing.tsx serves it): what Belay is, in short plain words that
 * claim nothing the code doesn't do, with the belay game at the top. The details live in the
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

/**
 * Whether a family can sign up here now: sign-up is open, or by invitation (the sign-up page says
 * whom to ask). Closed, full or not set up yet, there's nothing behind a sign-up button.
 */
const canJoin = (view: LandingView) => view.signup.state === "open" || view.signup.state === "invite";

const capital = (words: string) => words.charAt(0).toUpperCase() + words.slice(1);

const operatorOf = (view: LandingView) => view.signup.operator ?? "whoever runs it";

/**
 * The page's main button: sign-up where a family can sign up now (web/routes.tsx serves it at
 * /signup when this page has `/`), else the guide, which starts a family on a server of its own.
 * Never a sign-up button with no sign-up behind it. Sign in is in the header.
 */
const MainButton: FC<{ view: LandingView }> = ({ view }) =>
  canJoin(view) ? (
    <a class="bl-btn bl-btn-primary" href="/signup">
      Sign up
    </a>
  ) : (
    <a class="bl-btn bl-btn-primary" href={GUIDE}>
      Start here
    </a>
  );

/**
 * Who runs this server and that they can read what's on it, under the Sign up button, before
 * anyone signs up (the sign-up page says it at length). With no sign-up button there's no note:
 * the questions say why.
 */
const SignupNote: FC<{ view: LandingView }> = ({ view }) => {
  const operator = operatorOf(view);
  const canRead = "can read your family's data on it, as anyone running a server can.";
  if (view.signup.state === "open") {
    return (
      <p class="ld-note">
        {capital(operator)} runs this server and {canRead}
      </p>
    );
  }
  if (view.signup.state === "invite") {
    return (
      <p class="ld-note">
        Sign-up here is by invitation, so ask {operator} for a link. They run this server and {canRead}
      </p>
    );
  }
  return null;
};

export const TITLE = "Belay: parental controls your kid can see";
export const DESCRIPTION =
  "Open-source parental controls for a kid's first Android phone. New apps wait for your yes, bedtime keeps itself, and 911 and 988 always work. Your kid's phone shows everything you can see, and the rules loosen as they grow.";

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
        Belay holds the rope <span class="ld-nowrap">while your kid climbs.</span>
      </h1>
      <p class="ld-hero-sub">Parental controls for a kid's first Android phone, with rules your kid can see and more freedom as they grow.</p>
      <div class="ld-hero-actions">
        <MainButton view={view} />
      </div>
      <SignupNote view={view} />
      <p class="ld-status">
        <b>Still in testing.</b> Belay is free and open source, and made for a used Pixel. It runs end to end on the Android 17 emulator but hasn't
        been tried on a real phone yet.
      </p>
    </div>
    <Game route={view.route} />
  </section>
);

const KidSees: FC<{ kid: string }> = ({ kid }) => (
  <section class="ld-sec ld-two" id="kid" aria-labelledby="kid-title">
    <figure class="ld-art ld-panel-art bl-art">
      <CanSeeScreen kid={kid} />
      <figcaption class="ld-chalk">On {kid}'s phone</figcaption>
    </figure>
    <div class="ld-text">
      <h2 id="kid-title">What your kid sees</h2>
      <p>Belay is never a secret. Their phone says a parent manages it, and lists exactly what you can see.</p>
      <p>They see every rule too, and each time you check where the phone is.</p>
    </div>
  </section>
);

/** The six smaller things the phone does, each a drawing, a name and one line (guide §6 and §7). */
const EXTRAS = [
  ["lock", "Can't be uninstalled", "Turn protection on, and the settings that could undo it lock too."],
  ["filter", "Web filter", "Pick a filter, and adult sites are blocked in the browser and in most apps."],
  ["quiet", "Quiet phones get noticed", "A phone that stops checking in shows up as “Silent for 14 hours.”"],
  ["key", "Caregivers", "A grandparent gets their own sign-in, for up to 30 days."],
  ["pin", "Location, off by default", "When it's on, your kid gets a notification each time you check."],
  ["call", "Calls and texts, if you want them", "Contacts you approve for calls, and alerts when a text looks dangerous."],
] as const;

const PhoneDoes: FC<{ kid: string }> = ({ kid }) => (
  <section class="ld-sec" id="phone" aria-labelledby="phone-title">
    <h2 id="phone-title">What the phone does</h2>
    <p>It keeps your rules by itself, even offline.</p>
    <ul class="ld-shots">
      <li>
        <div class="ld-shot-art bl-art">
          <WaitingScreen kid={kid} />
        </div>
        <h3>New apps wait for your yes</h3>
        <p>Your kid can say why they want one, and sees your answer.</p>
      </li>
      <li>
        <div class="ld-shot-art bl-art">
          <BedtimeScreen kid={kid} />
        </div>
        <h3>Bedtime keeps itself</h3>
        <p>Set bedtime, school hours and daily limits. Your kid can ask you for more time.</p>
      </li>
      <li>
        <div class="ld-shot-art ld-shot-jug bl-art">
          <BigJug />
          <p class="ld-chalk">988 is the crisis line</p>
        </div>
        <h3>911 and 988 always work</h3>
        <p>Calls and texts get through, whatever the rules. One tap on “I need help” tells you.</p>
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
      <a href={`${GUIDE}#6-the-first-day`}>Every setting, step by step, in the guide</a>
    </p>
  </section>
);

const Stages: FC<{ route: Route }> = ({ route }) => (
  <section class="ld-sec ld-two" id="stages" aria-labelledby="stages-title">
    <div class="ld-text">
      <h2 id="stages-title">More freedom, in stages you write</h2>
      <p>Each stage has its own rules and a goal in your words. Your kid sees what the next one changes.</p>
      <p>The last one, Off belay, blocks nothing. Then you hand the phone over, and after a reset it's simply theirs.</p>
    </div>
    <figure class="ld-art ld-ladder-art bl-art">
      <ol class="ld-ladder" aria-label="Stages one family might write, from the first">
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
      <figcaption class="ld-chalk">Each family writes its own</figcaption>
    </figure>
  </section>
);

/** What a family's data is, who else can see it, and what an AI may do: privacy.md, guide §1 and §5. */
const Privacy: FC<{ kid: string; chat: boolean }> = ({ kid, chat }) => (
  <section class="ld-sec ld-two ld-privacy" id="privacy" aria-labelledby="privacy-title">
    <div class="ld-text">
      <h2 id="privacy-title">Private, with AI only if you want it</h2>
      <ul class="ld-checks">
        <li>Your family's data stays on the Belay server you choose.</li>
        <li>Whoever runs that server can read it. Run your own, and that's you, plus the company hosting it.</li>
        <li>Belay has no ads and no trackers. Your web filter does see which sites the phone looks up.</li>
        {chat ? (
          <>
            <li>Ask Belay's chat or Claude, if you like. You choose what they can read, and the company running the model sees that.</li>
            <li>The chat is off until a parent turns it on. Its providers agreed not to keep what it reads or train on it.</li>
          </>
        ) : (
          <>
            <li>Ask Claude, if you like. You choose what it can read, and its maker sees that.</li>
            <li>Belay's server never calls an AI itself.</li>
          </>
        )}
        <li>AI can tighten a rule, like pausing the phone. Loosening one waits for your tap.</li>
      </ul>
      <p class="ld-more">
        <a href={`${DOCS}/privacy.md`}>Everything Belay keeps, and who can see it</a>
      </p>
    </div>
    <figure class="ld-art ld-chat-art bl-art">
      <AskChat kid={kid} />
      <figcaption class="ld-chalk">Ask in your own words</figcaption>
    </figure>
  </section>
);

const Fit: FC = () => (
  <section class="ld-sec" id="fit" aria-labelledby="fit-title">
    <h2 id="fit-title">Is it right for us?</h2>
    <div class="ld-fit">
      <div class="ld-fit-card">
        <h3>Not yet, if</h3>
        <ul>
          <li>your family uses iPhones</li>
          <li>you need to choose who can text your kid (for now, anyone can, and Belay alerts you)</li>
          <li>you need something proven on real phones</li>
        </ul>
      </div>
      <div class="ld-fit-card">
        <h3>How it's different</h3>
        <ul>
          <li>No company runs it. You do, or someone you choose.</li>
          <li>Your kid sees every rule, and the rules are built to loosen.</li>
          <li>
            It's honest about its limits. <a href={`${DOCS}/threat-model.md`}>The threat model</a> lists what a determined kid can still do.
          </li>
        </ul>
      </div>
    </div>
  </section>
);

/** Step one: an account here where a family can sign up now (the note under Sign up says how), else a server of their own. */
const FirstStep: FC<{ view: LandingView }> = ({ view }) =>
  canJoin(view) ? (
    <>
      <h3>Sign up, or run your own</h3>
      <p>Make your family's account here, or start a server of your own.</p>
    </>
  ) : (
    <>
      <h3>Start your server</h3>
      <p>It keeps your family's data and runs your parent website.</p>
    </>
  );

const Setup: FC<{ view: LandingView }> = ({ view }) => (
  <section class="ld-sec" id="setup" aria-labelledby="setup-title">
    <h2 id="setup-title">Three steps to set up</h2>
    <ol class="ld-steps">
      <li>
        <span class="ld-step-hold" aria-hidden="true">
          1
        </span>
        <FirstStep view={view} />
      </li>
      <li>
        <span class="ld-step-hold ld-step-hold-2" aria-hidden="true">
          2
        </span>
        <h3>Set up the phone</h3>
        <p>Reset a used Pixel and plug it into your computer. The setup kit makes Belay its manager.</p>
      </li>
      <li>
        <span class="ld-step-hold ld-step-hold-3" aria-hidden="true">
          3
        </span>
        <h3>Manage it from your parent website</h3>
        <p>The phone keeps the rules. You answer its requests there.</p>
      </li>
    </ol>
    <div class="ld-after-steps">
      <p>
        Plan a few hours the first time. You'll copy commands from <a href={GUIDE}>the guide</a>, but you don't need to know servers.
      </p>
      <p>The server is free on Fly.io with a card on file, or $5 a month on Railway. A computer at home works too.</p>
    </div>
  </section>
);

/** "Can I sign up here?", as sign-up is on this server now. */
const CanSignUp: FC<{ view: LandingView }> = ({ view }) => {
  const operator = operatorOf(view);
  const yourOwn = (
    <>
      You can run your own Belay server today, and <a href={GUIDE}>the guide</a> walks you through it.
    </>
  );
  const orYourOwn = (
    <>
      Or run your own Belay server, and <a href={GUIDE}>the guide</a> walks you through it.
    </>
  );
  switch (view.signup.state) {
    case "closed":
      return <p>Not yet. Accounts here are still in testing. {yourOwn}</p>;
    case "open":
      return <p>Yes, with Sign up. {orYourOwn}</p>;
    case "invite":
      return (
        <p>
          Yes, with a sign-up link from {operator}. {orYourOwn}
        </p>
      );
    case "full":
      return (
        <p>
          Not right now. {capital(operator)} can't take more families here. {yourOwn}
        </p>
      );
    case "not_set_up":
      return (
        <p>
          Not yet. Sign-up here opens once {operator} sets it up. {yourOwn}
        </p>
      );
  }
};

const Faq: FC<{ view: LandingView }> = ({ view }) => {
  const items: [string, Child][] = [
    ["Is it ready to use?", <p>Not for your kid yet. Until someone checks it on a real Pixel, your first Belay phone is a test phone. The guide has the checklists.</p>],
    ["Which phones does it work on?", <p>A Pixel on Android 17 that still gets Google's updates. Belay refuses anything older than Android 12, and only Android 17 has been checked so far.</p>],
    [
      "Does Belay read my kid's messages?",
      <p>
        Only if you turn texts on. Then you see who they text and how often, and simple rules on the phone look for possible dangers, like a stranger
        asking to meet. Never whole conversations. Texts with 988 are never read.
      </p>,
    ],
    [
      "Can my kid get around it?",
      <p>
        Some ways, yes. They can use a friend's phone, or reset this one from Settings until you lock that. Belay tells you when something looks off, and{" "}
        <a href={`${DOCS}/threat-model.md`}>the threat model</a> lists the rest.
      </p>,
    ],
    ["Can I sign up here?", <CanSignUp view={view} />],
    [
      "Why “Belay”?",
      <p>
        A belayer doesn't climb for you. They hold the rope so a fall stays short, and give more slack as you get better. Also, it's shorter than
        “Parental Controls That Loosen Over Time”.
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
    <p class="ld-summit-kicker" data-summit>
      You topped out
    </p>
    <h2 class="ld-summit-title">Off belay. Nice climbing.</h2>
    <div class="bl-actions ld-summit-actions">
      <MainButton view={view} />
    </div>
    <nav class="ld-footer-nav" aria-label="More about Belay">
      <a href={GUIDE}>The setup guide</a>
      <a href={`${DOCS}/demo.md`}>Try the demo</a>
      <a href={REPO}>The code on GitHub</a>
      <a href={`${DOCS}/privacy.md`}>What Belay keeps</a>
      <a href={`${DOCS}/threat-model.md`}>Threat model</a>
      <a href={`${DOCS}/mcp.md`}>AI apps and MCP</a>
      <a href={`${DOCS}/server.md`}>Running a server</a>
      <a href="/care/login">Caregiver sign-in</a>
    </nav>
    {(view.legal.privacy || view.legal.terms) && (
      <p class="ld-legal ld-links">
        {view.legal.privacy && <a href={view.legal.privacy}>Privacy policy</a>}
        {view.legal.terms && <a href={view.legal.terms}>Terms</a>}
      </p>
    )}
    <p class="ld-fine">
      This page sets no cookies and loads nothing from other sites. The kids, grown-ups, dogs and apps on it are made up.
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
          <KidSees kid={kid} />
          <PhoneDoes kid={kid} />
          <Stages route={view.route} />
          <Privacy kid={kid} chat={view.chat} />
          <Fit />
          <Setup view={view} />
          <Faq view={view} />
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
