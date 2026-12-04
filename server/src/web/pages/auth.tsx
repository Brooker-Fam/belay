import type { FC } from "hono/jsx";
import { PASSWORD_MIN } from "../../auth/parents.js";
import { timeZones } from "../../time.js";
import { Csrf, Layout, Notice, type View } from "../ui.js";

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
    <form class="stack" method="post" action="/setup">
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
          <form class="stack" method="post" action="/setup/google">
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

export const LoginPage: FC<{ view: View; error?: string; username?: string; next?: string; google?: boolean }> = ({ view, error, username, next, google = false }) => (
  <Layout view={view} title="Sign in" narrow>
    <h1>Sign in to Belay</h1>
    {error && <Notice kind="error">{error}</Notice>}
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
    <p class="muted small">Forgot your password? Whoever runs the server can reset it (see docs/server.md).</p>
    <p class="muted small">
      Looking after a phone for a while, as a caregiver? <a href="/care/login">Sign in here</a>.
    </p>
  </Layout>
);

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
    <form class="stack" method="post" action={`/invite/${token}`}>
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
          <form class="stack" method="post" action={`/invite/${token}/google`}>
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
