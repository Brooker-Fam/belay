import type { FC } from "hono/jsx";
import { PASSWORD_MIN } from "../../auth/parents.js";
import type { SignupState } from "../../auth/signup.js";
import { timeZones } from "../../time.js";
import { Csrf, Layout, Notice, type View } from "../ui.js";
import { DOCS } from "./add.js";

const PasswordFields: FC<{ label?: string }> = ({ label = "Password" }) => (
  <>
    <label for="password">{label}</label>
    <input id="password" type="password" name="password" autocomplete="new-password" minlength={PASSWORD_MIN} maxlength={256} required />
    <p class="muted small">At least {PASSWORD_MIN} characters. A few unrelated words together works well.</p>
    <label for="repeat">The same password again</label>
    <input id="repeat" type="password" name="repeat" autocomplete="new-password" required />
  </>
);

/**
 * Google's "G", in Google's colors, as Google's sign-in branding guidelines give it. It's Google's
 * trademark (NOTICE), used only on the buttons below, as those guidelines allow. Drawn here, so no
 * page loads a script, an image or a font from Google, and the Content Security Policy stays as
 * strict as ever.
 */
const GoogleMark: FC = () => (
  <svg class="g-mark" viewBox="0 0 48 48" aria-hidden="true" focusable="false">
    <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
    <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
    <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
    <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
  </svg>
);

/**
 * Sign in with Google's button, with the words Google's guidelines allow on it and their light
 * theme (app.css's button.google): a form's submit button, so it works without JavaScript.
 */
export const GoogleButton: FC<{ label: "Sign in with Google" | "Sign up with Google" | "Continue with Google" }> = ({ label }) => (
  <button type="submit" class="google">
    <GoogleMark />
    <span>{label}</span>
  </button>
);

/** Between Sign in with Google and the form with a password. */
const Or: FC<{ words: string }> = ({ words }) => (
  <p class="or">
    <span>{words}</span>
  </p>
);

const ZONES_LIST = "zones";

const TimeZoneList: FC = () => (
  <datalist id={ZONES_LIST}>
    {timeZones().map((tz) => (
      <option value={tz} />
    ))}
  </datalist>
);

const NameField: FC<{ id: string; value?: string; placeholder?: string }> = ({ id, value, placeholder }) => (
  <>
    <label for={id}>Your name</label>
    <input id={id} type="text" name="name" maxlength={60} required value={value} placeholder={placeholder} />
  </>
);

const TimeZoneField: FC<{ id: string; value?: string }> = ({ id, value }) => (
  <>
    <label for={id}>Your family's timezone</label>
    <input id={id} type="text" name="timezone" list={ZONES_LIST} required value={value ?? "UTC"} data-browser-timezone />
  </>
);

const UsernameField: FC<{ value?: string }> = ({ value }) => (
  <>
    <label for="username">Username, for signing in</label>
    <input id="username" type="text" name="username" autocomplete="username" autocapitalize="none" autocorrect="off" spellcheck={false} maxlength={64} required value={value} />
  </>
);

/**
 * The first-run setup page. With Sign in with Google (`google`), the parent's name and timezone go
 * with them to Google and back, and the form with a username and password is folded below it,
 * opened when it's the one that came back with a problem (`passwordForm`).
 */
export const SetupPage: FC<{ view: View; token: string; error?: string; values?: Record<string, string>; google?: boolean; passwordForm?: boolean }> = ({
  view,
  token,
  error,
  values = {},
  google = false,
  passwordForm = false,
}) => {
  const withPassword = (prefix: string) => (
    <form class="stack card" method="post" action="/setup">
      <input type="hidden" name="token" value={token} />
      <NameField id={`${prefix}name`} value={values.name} placeholder="Sam" />
      <UsernameField value={values.username} />
      <PasswordFields />
      <TimeZoneField id={`${prefix}timezone`} value={values.timezone} />
      <button type="submit">Create account</button>
    </form>
  );
  return (
    <Layout view={view} title="Set up Belay" narrow>
      <h1>Set up Belay</h1>
      <p>Create the first parent account. You can add a second parent later, in Settings.</p>
      {error && <Notice kind="error">{error}</Notice>}
      {google ? (
        <>
          <form class="stack card" method="post" action="/setup/google">
            <input type="hidden" name="token" value={token} />
            <NameField id="name" value={values.name} placeholder="Sam" />
            <TimeZoneField id="timezone" value={values.timezone} />
            <GoogleButton label="Sign up with Google" />
            <p class="muted small">
              Google asks which of your accounts to use: your own, never one that's on your kid's phone. From then on you sign in with it, with no
              password to remember. Belay keeps that account's email address and Google's id for it, nothing else from Google.
            </p>
          </form>
          <details class="other-way" open={passwordForm}>
            <summary>Or set up with a username and password</summary>
            {withPassword("pw-")}
          </details>
        </>
      ) : (
        withPassword("")
      )}
      <TimeZoneList />
    </Layout>
  );
};

/** `signup`: where sign-up is (auth/signup.ts's signupPath), on a server that hosts families (BELAY_SIGNUP open or invite). */
export const LoginPage: FC<{ view: View; error?: string; username?: string; next?: string; google?: boolean; signup?: string | null }> = ({
  view,
  error,
  username,
  next,
  google = false,
  signup = null,
}) => (
  <Layout view={view} title="Sign in" narrow>
    <h1>Sign in to Belay</h1>
    {error && <Notice kind="error">{error}</Notice>}
    <div class="card">
      {google && (
        <>
          <form class="google-way" method="post" action="/login/google">
            <input type="hidden" name="next" value={next ?? "/"} />
            <GoogleButton label="Sign in with Google" />
          </form>
          <Or words="or with your username and password" />
        </>
      )}
      <form class="stack" method="post" action="/login">
        <input type="hidden" name="next" value={next ?? "/"} />
        <label for="username">Username</label>
        <input id="username" type="text" name="username" autocomplete="username" autocapitalize="none" autocorrect="off" spellcheck={false} required value={username} />
        <label for="password">Password</label>
        <input id="password" type="password" name="password" autocomplete="current-password" required />
        <button type="submit">Sign in</button>
      </form>
    </div>
    {signup && (
      <p class="small">
        New here? <a href={signup}>Start your family's Belay</a>.
      </p>
    )}
    <p class="muted small">Forgot your password? Whoever runs the server can reset it (see docs/server.md).</p>
    <p class="muted small">
      Looking after a phone for a while, as a caregiver? <a href="/care/login">Sign in here</a>.
    </p>
  </Layout>
);

/** What the landing page offers (auth/signup.ts), from the server's settings (config.ts's hosting). */
export interface SignUpOffer {
  state: SignupState;
  /** BELAY_OPERATOR: who runs the server. */
  operator: string;
  privacy: string | null;
  terms: string | null;
  /** An operator's one-time sign-up link this visitor opened, where sign-up is by invitation. */
  link: string | null;
  /** Sign up with Google's form: only where sign-up is open, on a server with a Google client. */
  google: boolean;
}

/** BELAY_OPERATOR as it's written ("the Quill family"), with a capital to start a sentence, as on the page about Belay. */
const capital = (words: string) => words.charAt(0).toUpperCase() + words.slice(1);

/** Why a visitor can't sign up now, by the landing page's state. */
const NO_SIGNUP: Record<Exclude<SignupState, "open" | "closed">, (operator: string) => string> = {
  invite: (operator) => `Sign-up on this server is by invitation: ask ${operator} for a sign-up link.`,
  full: (operator) => `This server has as many families as ${operator} can take right now, so sign-up is closed. Try again later, or run a server of your own.`,
  not_set_up: (operator) => `Sign-up opens once ${operator} has set this server up. Try again later.`,
};

/**
 * The landing page, for a visitor on a server that hosts families (docs/design/hosted-belay.md,
 * "Sign-up"): what Belay is, who runs this server and that they hold every family's data, their
 * privacy policy and terms, then the two ways to start a family, side by side: a username and
 * password (Belay works fully without Google), and Google, where sign-up is open.
 */
export const SignUpPage: FC<{ view: View; offer: SignUpOffer; error?: string; values?: Record<string, string> }> = ({ view, offer, error, values = {} }) => {
  const { operator, privacy, terms, link, state } = offer;
  const canSignUp = state === "open" || (state === "invite" && link !== null);
  return (
    <Layout view={view} title="Sign up">
      <h1>Belay</h1>
      <p>
        Parental controls for a kid's first Android phone. New apps can wait for a parent's OK, websites can be filtered, and the settings that would
        undo Belay are locked. You manage it on these pages, or by asking your own AI app, like Claude. The phone always tells your kid that it's
        managed, and exactly what you can see.
      </p>

      <h2>Who runs this server</h2>
      <div class="card">
        <p>
          <strong>{capital(operator)}</strong> runs this server, and holds every family's data on it: your kid's phone and its apps, what your kid
          asks you for, and, if you turn them on, where the phone is, its calls, its screen time and the websites its apps look up.{" "}
          {capital(operator)} can read it all, as whoever runs a server can.
        </p>
        <p>
          Belay keeps each family's data separate. Notifications to your browser are end-to-end encrypted.
          If you connect an AI app, it can read phone status and rules, plus the data categories you allow in Settings.
        </p>
        {view.chat && (
          <p>
            Belay's chat is optional. After you consent, it sends your messages and the family data it reads to a model provider through Vercel's AI Gateway.
            The same AI access settings apply. Belay requires zero data retention and prohibits training on this data.
          </p>
        )}
        <p>
          Would you rather no one else held your family's data? Belay is free and open source: you can <a href={`${DOCS}/server.md`}>run a server of
          your own</a>.
        </p>
        {(privacy || terms) && (
          <p>
            Read {operator}'s {privacy && <a href={privacy}>privacy policy</a>}
            {privacy && terms && " and "}
            {terms && <a href={terms}>terms</a>} first: signing up means you agree to {privacy && terms ? "them" : "it"}.
          </p>
        )}
      </div>

      <h2>Start your family's Belay</h2>
      {error && <Notice kind="error">{error}</Notice>}
      {!canSignUp && state !== "closed" && <Notice kind="warn">{NO_SIGNUP[state](operator)}</Notice>}
      {canSignUp && (
        <>
          <p>You'll be the family's first parent. Add a second parent later, in Settings. Then Getting started walks you through adding your kid's phone.</p>
          <div class="cards">
            <form class="stack card" method="post" action={link ? `/signup/${link}` : "/signup"}>
              <h3>With a username and password</h3>
              <NameField id="name" value={values.name} placeholder="Sam" />
              <UsernameField value={values.username} />
              <PasswordFields />
              <TimeZoneField id="timezone" value={values.timezone} />
              <button type="submit">Sign up</button>
            </form>
            {offer.google && state === "open" && (
              <form class="stack card" method="post" action="/signup/google">
                <h3>With Google</h3>
                <NameField id="g-name" value={values.name} placeholder="Sam" />
                <TimeZoneField id="g-timezone" value={values.timezone} />
                <GoogleButton label="Sign up with Google" />
                <p class="muted small">
                  Google asks which of your accounts to use: your own, never one that's on your kid's phone. From then on you sign in with it, with no
                  password to remember. Belay keeps that account's email address and Google's id for it, nothing else from Google. A Google account
                  that's a parent's here already signs that parent in instead.
                </p>
              </form>
            )}
          </div>
          <TimeZoneList />
        </>
      )}
      <p class="small">
        Signed up already? <a href="/login">Sign in</a>.
      </p>
      <p class="muted small">
        Looking after a phone for a while, as a caregiver? <a href="/care/login">Sign in here</a>.
      </p>
    </Layout>
  );
};

/** A second parent's invite. With Sign in with Google (`google`), as the setup page: their name goes with them to Google. */
export const InvitePage: FC<{ view: View; token: string; error?: string; values?: Record<string, string>; google?: boolean; passwordForm?: boolean }> = ({
  view,
  token,
  error,
  values = {},
  google = false,
  passwordForm = false,
}) => {
  const withPassword = (prefix: string) => (
    <form class="stack card" method="post" action={`/invite/${token}`}>
      <NameField id={`${prefix}name`} value={values.name} />
      <UsernameField value={values.username} />
      <PasswordFields />
      <button type="submit">Create account</button>
    </form>
  );
  return (
    <Layout view={view} title="Join Belay" narrow>
      <h1>Join your family's Belay</h1>
      <p>Another parent invited you. Create your account to see and manage the family's phones.</p>
      {error && <Notice kind="error">{error}</Notice>}
      {google ? (
        <>
          <form class="stack card" method="post" action={`/invite/${token}/google`}>
            <NameField id="name" value={values.name} />
            <GoogleButton label="Sign up with Google" />
            <p class="muted small">
              Google asks which of your accounts to use: your own, never one that's on your kid's phone. From then on you sign in with it, with no
              password to remember. Belay keeps that account's email address and Google's id for it, nothing else from Google.
            </p>
          </form>
          <details class="other-way" open={passwordForm}>
            <summary>Or join with a username and password</summary>
            {withPassword("pw-")}
          </details>
        </>
      ) : (
        withPassword("")
      )}
    </Layout>
  );
};

export const MessagePage: FC<{ view: View; title: string; message: string; link?: { href: string; label: string } }> = ({ view, title, message, link }) => (
  <Layout view={view} title={title} narrow={view.parentName === null}>
    <h1>{title}</h1>
    <p>{message}</p>
    {link && (
      <p>
        <a class="go" href={link.href}>
          {link.label}
        </a>
      </p>
    )}
  </Layout>
);

export const ChangePasswordForm: FC<{ view: View }> = ({ view }) => (
  <form class="stack" method="post" action="/settings/password">
    <Csrf view={view} />
    <label for="current">Current password</label>
    <input id="current" type="password" name="current" autocomplete="current-password" required />
    <PasswordFields label="New password" />
    <button type="submit">Change password</button>
  </form>
);

/** For a parent made with Google, who has no password of their own yet (auth/google.ts). */
export const ChoosePasswordForm: FC<{ view: View; username: string }> = ({ view, username }) => (
  <form class="stack" method="post" action="/settings/password">
    <Csrf view={view} />
    <p class="small">
      You sign in with Google, and have no Belay password. One is a second way in, with your username, <strong>{username}</strong>, if you
      lose that Google account, and you need one before you can disconnect Google.
    </p>
    <input type="hidden" name="username" value={username} autocomplete="username" />
    <PasswordFields label="Password" />
    <button type="submit">Choose this password</button>
  </form>
);
