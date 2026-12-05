# Hosted Belay: one server, many families

**Status: built,** and off unless the operator turns it on ([server.md, "Hosting
families"](../server.md#hosting-families)). Phase 9's "one server for a few families"
([phase9-more-families.md](phase9-more-families.md)), made for a server anyone can sign up on: the
family who owns this project runs one, at `https://belay-1460498554.fly.dev` on Fly.io's free
plan, where other families could sign up, with a username and password or with Google, once its
operator opens sign-up. Self-hosting for one family stays exactly as it is, and stays the
default: a server with `BELAY_SIGNUP` unset is today's server, with its setup link and its one
family. Still open: the questions at the end, and a quota for each family's versions of Belay
(below, "Threat model changes").

## Goals

1. **Many families on one server, each walled off.** Nothing a parent, caregiver, AI app or phone
   of one family does can read or change anything of another family's, and the walls are in the
   code's structure (types, the database, tests that walk every route), not in each handler's care.
2. **Open sign-up, with limits.** Anyone can start a family, with a username and password or, if
   they choose, with Google; the operator chooses open, invite-only or closed, and caps how many
   families the server holds. Belay works fully without Google.
3. **Plain about who holds the data.** Sign-up says who runs the server and that they hold the
   family's data, and links their privacy policy and terms.
4. **A family can leave.** A parent deletes the whole family, everything, after a confirmation.
5. **The operator runs the server, not the families.** Command-line tools list families (counts
   only), disable and delete them; no web page shows the operator any family's data.

Not goals: a web page for the operator; billing; moving a family between servers (backups are
whole-server files); one person in two families with one account; per-family encryption the
operator can't read (the server must read the data to enforce the rules and serve the pages).

## What changes, and what doesn't

| | Self-hosted (`BELAY_SIGNUP` unset or `closed`) | Hosted (`open` or `invite`) |
|---|---|---|
| Families | One, made by the setup link | Many, made by sign-up |
| The first parent | The setup link in the server's log | Sign-up on the landing page: a username and password, or Google |
| Pages, MCP, the device API, the phone | As today | As today, for each family |
| "This server" (backups, disk, health) on the Phones page, and its notices | The family's | The operator's own family's only, if it has one |
| Deleting the family | Settings, or the server's data dir | Settings |

The device API doesn't change at all: a phone's token already names the phone, and through it the
family. Nothing on the phone changes, so android/ doesn't either.

## The tenant model

A `families` table, and a `family_id` on every row of every family's table (migration 020):

- **The family's:** parents and their sessions, sign-ins with Google, invites, the family's
  settings, phones and everything kept per phone (apps, app changes, app lists, reviews,
  decisions, policies, requests, proposals, commands, recovery keys, the update offered, screen
  time and its rules, stages, phone stages, extra time, the agreement, location settings, places,
  fixes, arrivals and departures, help numbers, call settings, contacts and their numbers, private
  and blocked numbers, call records, hand-overs, network settings, days, lookups and private
  websites, mobile data settings, days and apps, Wi-Fi-only apps), enrollment codes, caregivers,
  their phones, links, sessions and browsers, parents' browsers for notifications, OAuth codes,
  grants and tokens, personal access tokens, the versions of Belay added, and the activity log.
- **The operator's:** the families themselves, the server's own settings (its Web Push key, the
  setup link, alerts already sent, the demo and restore-drill marks), the AI clients that
  registered (Dynamic Client Registration has no family), backups, backup checks, and the
  database's size over time.

`family_id` is `NOT NULL REFERENCES families(id) ON DELETE CASCADE` on every family table, so
deleting a family's row deletes every row it owns, in one statement, and a row can't name a
family that doesn't exist. A row's family never changes. On the tables kept per phone, a trigger
refuses a row whose family isn't its phone's.

**Settings split.** The family's settings (timezone, the silent threshold, AI scopes, retention,
the map site, the emergency card's numbers, the daily summary's hour and who gets it) move to
`family_settings (family_id, key, value)`. `settings` keeps the operator's: the Web Push key pair
(one per server: a push service sees one key for the server, which says nothing about families),
the setup link, server alerts, the demo and restore-drill marks.

**Names unique per family, not per server.** Two families may each have a "Grandma" caregiver, a
stage numbered 1, an Off belay stage and a phone called "Alex's phone", and a browser that two
families' parents use keeps a subscription in each. Usernames stay unique on the whole server: the
sign-in page doesn't know the family before the username.

## How every request gets its family

From a secret the request carries, never from a request parameter:

| Request | Carries | Family |
|---|---|---|
| A parent's page or form | the session cookie | its parent's |
| A caregiver's page or form (`/care`) | the caregiver's cookie | its caregiver's |
| The device API | the phone's token | its phone's |
| `/mcp` | an OAuth access token or a personal access token | its grant's |
| OAuth's token endpoint | the authorization code, or the refresh token | its grant's |
| OAuth's sign-in and consent screens | the parent's session, made there | the parent's |
| `POST /api/v1/enroll` | the enrollment code | the code's |
| `/invite/<token>` | the invite | the inviting parent's |
| `/care/join/<token>` | the caregiver's link | the caregiver's |
| `/setup`, sign-up | nothing yet: they make the family | a new one |
| `/login`, the OAuth sign-in screen | a username and password | the parent's |
| Sign-in with Google | Google's `sub` | the linked parent's |

The lookup from a secret to its family is the only code that reads family tables without a family:
it lives in a few functions (`src/tenancy.ts`, and the token and session lookups that return a
family with what they found), each one indexed lookup by a hash of the secret. Everything after it
is handed the family.

A disabled family's secrets resolve to nothing a person or AI app can use: sign-in, pages, MCP,
OAuth, caregivers, invites and enrollment answer that the family's Belay is turned off by the
server's operator. Its phones' device API calls are answered `503` with `Retry-After`, so a phone
keeps its token and its last rules (the phone enforces, offline too), and picks up again if the
operator turns the family back on; a `401` would disconnect it for good.

## Isolation, structurally

1. **A family's database handle.** Every data function in Belay takes `db: DB`, and `DB` is now a
   family's handle: the database plus its family's id, made only by `familyDb(server, familyId)`.
   The whole database is another type (`ServerDb`), which no data function accepts: passing it, or
   forgetting the family, fails to compile.
2. **Every statement filters by the family.** A statement prepared through a family's handle must
   name `@family`, which the handle binds to its own family's id: the code never passes a family id
   to SQL, so it can't pass the wrong one, and a statement without `@family` throws when it's
   prepared (in every test that runs it). Inserts write `family_id` from `@family` too.
3. **The database refuses the rest.** `family_id` is `NOT NULL` with a foreign key; triggers
   refuse a per-phone row in another family than its phone's; uniqueness that used to be per
   server is per family.
4. **Only a few files hold the whole database:** the tenancy lookups, the operator's tools
   (families, backups, health), migrations, and the jobs that loop over the families (each turn
   with that family's handle). A test lists them, so a new one is a decision someone reviews.
5. **A test walks every route as each of two families** with made-up data: every parent page and
   form, every caregiver page, the device API, every MCP tool and prompt, and OAuth; with each
   family's credentials and the other family's ids (a phone, a request, a proposal, a command, a
   caregiver, an app, a stage, a version of Belay, a browser, a sign-in, an AI connection), and
   checks that nothing of the other family's appears in any answer and nothing of theirs changed.
   The route list comes from the app, so a new route can't skip it.

## The first family

Migration 020 makes today's family the first family: if the database has any family data (a
parent, a phone, an enrollment code, a caregiver, a stage beyond Off belay, an AI connection, an
activity log entry), it makes one family, marks it the operator's own, and gives every row to it.
A new, empty database gets no family: the setup link makes the first one, the operator's, and on
a server that hosts families sign-up waits for it (the server's notices need a family to go to). Off belay, which migration 008 put in every database, is now made
with each family, and migration 020 gives the existing one to the first family or removes it.

The operator's own family is the one that sees "This server" on its Phones page (backups, disk,
the restore drill, health) and gets the server's urgent notices and their lines in the daily
summary. On a self-hosted server that's the only family, so nothing changes; on a hosted server
families who signed up don't get the operator's problems, and the operator's family is walled
off from them like any other.

## Sign-up

`BELAY_SIGNUP`:

- **`closed`** (the default, and unset): today's server. The setup link in the log (and `belay
  setup-link`) makes the first family and its first parent, once. There's no landing page.
- **`invite`:** `belay signup-link` makes a one-time link, valid 7 days, that starts one new family.
  The landing page says sign-up is by invitation.
- **`open`:** anyone can start a family from the landing page.

The landing page (`/` for someone not signed in, on a hosted server) says what Belay is, who runs
this server (`BELAY_OPERATOR`, like "the Brooker family"), that they hold every family's data on
it and can read it, and links `BELAY_PRIVACY_URL` and `BELAY_TERMS_URL`, with **two ways to sign
up, side by side**, and "Sign in":

- **A username and password,** the way parents sign in today (the setup page's form: name,
  username, a password of 15 characters or more, the family's timezone). Belay works fully without
  Google: Google's API Services User Data Policy says that in an app with a mixed audience (and an
  app about a kid's phone is one) Google Sign-In must be optional, and the whole app usable without
  it.
- **Google,** optional: Google's OpenID Connect code flow with PKCE (the same flow as "Sign in with
  Google"), asking only for `openid`, `email` and `profile`. A Google account already linked to a
  parent signs that parent in instead: one family per Google account.

Either way, one transaction makes the family, its first parent (with the Google account linked,
for Google), the family's Off belay stage and settings (the timezone), and a session, then opens
the Phones page, where Getting started walks them through the rest. Before either button, the page
says plainly who runs the server and holds the data, and that signing up means agreeing to the
privacy policy and terms. The footer of every page links the privacy policy and terms when they're
set.

As built, this landing page is the sign-up page. A server can also show a page about Belay at `/`
(`BELAY_LANDING=1`, as belaykids.com does), whatever sign-up is; the sign-up page is then at
`/signup`, and the page's buttons lead there ([server.md](../server.md#signing-up)).

**Limits:**

- **Sign-ups per address:** 3 an hour (in memory, like every other limit), and 20 an hour from
  anywhere, so a flood from many addresses still runs out. Both ways count together.
- **Families:** `BELAY_MAX_FAMILIES` (unset: no limit; on Fly's free plan, 5). At the cap the
  landing page says the server is full, and the server's log says so (at most once a day).
- **One family per Google account,** above. A username, like today, is one parent's on the whole
  server, so "that username is taken" says someone on the server has it: each one counts as a
  wrong sign-in from the address (10 in 15 minutes), so names can't be tried by the thousand.
- **Passwords:** hashing a password takes 19 MiB of memory for a moment; the server hashes at most
  4 at once, so a flood of sign-ins or sign-ups can't run a 512 MB machine out of memory.

Invites to a family's second parent work as today (a username and password), and "Join with
Google" links the Google account to the new parent in that family.

## Disabling and deleting a family

- **The operator** (`belay families`, `belay disable-family <id>`, `belay enable-family <id>`,
  `belay delete-family <id> --yes`): the list has each family's id, when it began and how, whether
  it's the operator's or disabled, and counts (parents, phones, caregivers, AI connections, rows):
  never a name, a username, a phone's name or anything a family wrote. Deleting asks for the
  family's id again, typed in a terminal (or `--yes`). Turning a family off or on goes in its own
  activity log, as the server's; deleting leaves no log of the family, since its log goes with it.
- **A parent** (Settings, "Delete our family's Belay"): a page that lists what goes (every phone's
  data, the parents, caregivers, AI connections, the activity log) and what doesn't (each phone
  keeps the last rules it got, locks included, until it's reset or handed over: hand phones over
  first), and asks them to type "delete our family". Then the family's row goes, and every row it
  owns with it, at once; the phones' tokens stop working, so the phones disconnect. The server's
  log says only that a family deleted its Belay, and how many families there are now.
- **Backups** keep a deleted family's data until they age out (14 days), and the operator's
  off-site copies until they're deleted: the privacy policy should say so.

## Backups

The daily backup is still the whole database, the operator's: one file, every family. A family
can't restore its own data alone; restoring puts every family back to that day. What a family
can do is download its own data: **Download our family's data** in Settings gives a parent the
family's rows as one JSON file, with nothing in it that lets anyone in, and is in the activity
log and told to every parent ([server.md](../server.md#a-familys-data-as-a-file)). Reading that
file into another server, the way to move a family to its own, is the next step.

## What the operator can and can't see

- **Can:** everything in the database and the backups, by holding the machine: every family's
  phones, apps, requests, where the phones were, calls, network activity, the activity log. The
  docs and the sign-up page say so plainly. Self-hosting is the answer for a family that wants no
  one else to hold its data.
- **The software gives the operator** counts per family and the families' ids, health and backups,
  and the command line. The family commands (`status`, `protect`, …) need `--family <id>` on a
  server with more than one family. Each one that changes something is in that family's activity
  log as the server's, as every CLI change is today; `status` and `caregivers` only read, and
  leave no line there, like anything else the operator reads on the machine.
- **Can't, through Belay:** browse a family's data on a page, sign in as a parent, or get an AI
  connection to a family. The server's log never has family data (docs/server.md, "What it
  logs").

## Other families' phones

A family that isn't the operator's runs Belay on its phone like anyone else, but the build is a
question this design notes and doesn't solve:

- **The operator's signed build** (`family.brooker.belay`, the operator's key): the family needs
  the APK, and every update comes from the operator's key. Google's limited-distribution developer
  account covers 20 or 50 phones (D1), counted across every family that uses the operator's build.
- **Their own build** (Phase 9's configurable application id and their own key): the server doesn't
  care about the application id, so this works with a hosted server once Phase 9's first part is
  built.
- **Updates** ("Add a version of Belay") stay per family. On a 1 GB volume, ten versions of a 20 MB
  APK per family is 200 MB a family: the operator should expect to ask families to remove old ones,
  or to run updates for them (a decision below).

## Privacy and transparency

- privacy.md: on a hosted server the data is on the operator's machine, with other families' data,
  kept apart by the code; the operator can read it; deleting the family deletes it, and the backups
  keep it 14 days.
- The kid's phone says "your parent's Belay server at <address>". On a hosted server that's the
  server the parent uses, but not one the parent runs. A later, additive policy field (the server's
  operator, when it isn't the family) would let the phone say so; until then the parent tells the
  kid, and guide.md says to.
- Nothing new is collected. Sign-up keeps the Google account's `sub`, email and name (the same as
  "Sign in with Google"), and the family's creation time and how it began.
- The kid always knows they're monitored: the phone always says it's managed and lists what the
  parent can see (principle 4). California's Age-Appropriate Design Code, now partly in effect,
  reportedly expects an obvious signal to a child who is monitored; Belay's managed notice is one,
  on every phone, whoever's server it reports to.

## The law: COPPA, and the operator's duties

Not legal advice: what a lawyer should look at before sign-up opens. COPPA, as amended in 2025 and
fully in force since April 22, 2026, very likely covers a hosted service that collects data from a
child's phone, which hosted Belay does; a self-hosted server is the family's own. The parent's
account is where notice and consent happen. For the operator that means, at least:

- **A written information-security program,** and **a written retention policy.** Belay's
  retention settings help (each kind of data has a default and a range, docs/server.md and
  docs/privacy.md, "How long it's kept"; backups 14 days; a deleted family goes at once, and from
  backups as they age out): the policy can cite them.
- **A privacy notice that names the third parties that receive data:** Google, for signing in with
  Google (only for parents who choose it); the push services of the parents' and caregivers'
  browsers (Apple, Google, Mozilla, Microsoft), which carry end-to-end encrypted notices; the host
  (Fly.io), which holds the disk and sees the traffic; the AI app a parent connects, which
  reads what the parent's AI scopes allow; and, where the operator turns on Belay's chat
  (docs/server.md, "Belay's chat"), Vercel's AI Gateway and the chat model's providers, which get
  what a parent types in the chat and what it looks up, within the same scopes. The server itself
  sends a child's data to no one else.
- **Separate parental consent before sharing a child's data with any third party.** Belay hands a
  child's data to a third party in two places: the parent's own AI app, which the parent connects
  and scopes in Settings (each category off-able, location, calls and network off by default), and
  Belay's chat, which reads within the same scopes only after the parent accepts its card. Whether
  that connection screen, or the chat's card, is the separate consent COPPA asks for is a question
  for the lawyer.
- **No use of children's data to train AI.** Belay trains nothing. The server calls an AI only for
  Belay's chat, where the operator turns it on, and asks on every call for no training and zero
  data retention, which the AI Gateway either honors by its choice of provider or refuses the call;
  otherwise it sends nothing to an AI app but answers to the parent's own app's questions. What the
  parent's AI provider does with a conversation is between the parent and that provider: the
  privacy notice should say so, and the guide should point parents at their provider's training
  settings.
- **Verifiable parental consent at sign-up.** Signing in with Google is probably not a valid way to
  verify that the person consenting is the child's parent, and neither is a username and password.
  Belay doesn't build a legal consent mechanism: the operator's lawyer decides what sign-up needs
  (a decision below), and the landing page has room for the operator's own words and link.

## Threat model changes

| Who, what | With hosted Belay |
|---|---|
| Another family on the server | Walled off: the family handle, the database's constraints, and the route walk. A guessed id from another family finds nothing. |
| The operator | Can read everything. Said plainly at sign-up and in the docs; self-hosting stays the default. |
| Someone signing up to abuse the server (filling the disk, many families) | Sign-up limits per address and server-wide, `BELAY_MAX_FAMILIES`, one family per Google account, the operator's disable and delete. Not yet: a quota for each family's versions of Belay (it keeps 10, of up to 100 MB each), so one family can still fill a 1 GB disk; the operator watches it, as the health checks do. |
| Someone trying usernames on the sign-up page, or on an invite or a caregiver's link of their own family's | "That username is taken" counts as a wrong sign-in from the address, and never says which family has it. |
| A flood of sign-ins to run the machine out of memory | Password hashing limited to 4 at once; the existing per-address and per-username limits. |
| Guessing an enrollment code to add a phone to some family | 40-bit codes for 30 minutes, 100 wrong codes per 15 minutes server-wide: with 100 families each with a code open, about 1 in 10^8 a window. |
| One family's wrong codes or sign-ins slowing another's | The server-wide enrollment limit is shared: a flood of wrong codes holds every family's enrollment for 15 minutes. Accepted, as today. |
| A family's data left behind after it's deleted | `ON DELETE CASCADE` from the family's row, tested table by table; backups for 14 days. |
| A phone waiting for its rules, or checking in, when its family is deleted | Answered as disconnected (401), never with a policy built from nothing, which would lift its rules: a phone takes any version other than its own. |

## Test plan

- Migration: a database from before families, with made-up data in every table, migrates into one
  family with every row given to it; an empty one gets no family; the foreign key check passes.
- The two-family route walk (above), and guessed ids across families.
- A statement without `@family` through a family's handle throws; the files that hold the whole
  database are the listed ones.
- Deleting a family leaves no row of it in any table, and every row of the other family.
- Sign-up: open, invite and closed; the limits; a second sign-up with the same Google account
  signs in; the cap.
- Every existing test, with one family.

## Decisions for the operator

Each with the recommended default:

1. **Sign-up:** `open` for the project's hosted server, as the family chose, once the lawyer's
   review below is done; `invite` until then, which also shows how the server copes; `closed`
   (unset) for everyone else.
2. **`BELAY_MAX_FAMILIES`:** 5 on Fly's free plan. Memory isn't the limit (about 125 MB, under
   200 MB while passwords are checked); the 1 GB volume is, since it also holds 14 daily backups
   of the whole database, so the database has to stay under about 50 MB, and a family with one
   phone adds very roughly 10 MB a year: 5 families last about a year, 10 about half that
   (docs/server.md, "On Fly.io's free plan"). Raise it with the volume.
3. **Who you are:** `BELAY_OPERATOR` (a name families see at sign-up), and a privacy policy and
   terms at `BELAY_PRIVACY_URL` and `BELAY_TERMS_URL`. Recommended: have both before turning sign-up
   on; the server refuses `open` or `invite` without them.
4. **Consent at sign-up, and COPPA** (above): have a lawyer review sign-up before it opens:
   verifiable parental consent (Google sign-in alone is probably not a valid method), the privacy
   notice and the third parties it names, separate consent before a child's data goes to a third
   party (the parent's AI app), the written information-security program and retention policy, and
   no use of children's data to train AI. Recommended: `invite` until that review is done.
5. **Google sign-in:** optional, never required (Google's own policy for mixed-audience apps):
   recommended on, beside a username and password, with only `openid`, `email` and `profile`.
6. **Your own family on the server:** the migrated family is the operator's, and sees the server's
   health. Recommended: keep it so.
7. **Updates for other families:** recommended for now: each family adds versions itself; watch the
   disk.
8. **Disabled families' phones:** answered `503`, keeping their tokens (above). The alternative,
   disconnecting them, can't be undone without each family re-adding its phones.
9. **Backups:** 14 daily copies of every family, on the same volume. Recommended: copy them off the
   machine, encrypted, and say in the privacy policy how long they're kept.

## Open questions

- Should the kid's phone say whose server it is (an additive policy field), on a hosted server?
- Moving a family to another server: a parent can download the family's data as a file
  (Settings); importing it into another server is next. The file has no way in, so parents,
  caregivers, AI apps and phones would connect again there.
- Should the operator's family be able to see the other families' counts on a page? (Recommended
  no: the command line is enough, and keeps the parent pages family-only.)
