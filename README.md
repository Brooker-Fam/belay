# Belay

Open-source, AI-first parental controls for a kid's first Android phone.

> A belayer doesn't climb for you. They hold the rope so a fall stays short, and they give
> more slack as you get better.

**Using Family Link?** Keep your child's Google account and Play Store. The
[Belay Kids preview](docs/companion.md) handles requests, replies, a family
agreement and [optional alerts for new texts](docs/companion.md#text-alerts).
RCS coverage is unverified. Family Link controls downloads and time limits.
No reset needed.

**For fully managed phones**, check [which Google account it needs](docs/pixel.md#which-google-account).
On a Pixel 7a with Android 17, signing in to Google Play with a supervised child account
looped at Family Link setup while Belay managed the phone.

In fully managed mode, the phone reports its apps to the family's
Belay server, new apps wait until a parent approves them, the web is filtered, and the settings
that undo Belay are locked when a parent turns protection on; screen time, location, calls and
texts, the kid's help button, self-updates and the recovery key, backups, Android's own Parental
Controls reported and removed, the setup kit, the hand-over at the end, caregivers, and
Wi-Fi-only apps with mobile data use are there too, and one server can host more than one
family, each walled off, when whoever runs it turns that on. With texts on, Google Messages stays
the texting app, and Belay reads new texts on the phone for possible dangers and sends the
parents alerts, never conversations. Texts sent as SMS or MMS are read on any phone. Chats (RCS)
reach Belay only if Google Messages takes its archival setting, which hasn't been checked on a
real phone yet. The rest of Phase 9 (each family's own build of Belay) isn't built. A parent
manages it by asking Claude or on the parent page. Locking factory
reset and USB debugging, and setting reset protection, is a separate step a parent takes when
ready. What a determined kid can still do is in [docs/threat-model.md](docs/threat-model.md);
the phase checklists, from
[docs/phase0-checklist.md](docs/phase0-checklist.md) on, are the real-phone checks still to do
before it's safe to hand over, in the order [docs/pixel-day.md](docs/pixel-day.md) runs them, and
[ROADMAP.md](ROADMAP.md) has what comes next.

**Setting up a phone for your kid?** Visit [belaykids.com](https://belaykids.com/) for hosted
family accounts and current signup availability. The [setup guide](docs/guide.md) walks you
through connecting your kid’s Android phone to your account. It also covers running your own server.

**Try it without a phone:** with Node 24, `cd server && npm ci --ignore-scripts && npm run demo`
starts the parent page on your own computer with a made-up family and a simulated phone, ready
for Claude Code ([docs/demo.md](docs/demo.md)).

## What Belay is for

The model is Gabb's: parent-approved apps, approved contacts, no open web, and location.
Belay is designed for Android. A hosted account keeps your family's data with the
operator you choose. You can also keep the data on your own server. A parent mostly manages it by
asking Claude (or any MCP client) things like "what did they install this week, and is it
OK?", with a web page as the fallback.

## What exists today (Phases 1 to 8 and 10 to 13)

Belay runs end to end on the Android 17 emulator in CI. Pixel testing is underway.
Of Phase 9 (more families), only the server's part is built.

- **`android/`: the device-owner agent.** Provisioned over adb, it becomes device owner and
  blocks its own uninstall. It always shows "This phone is managed by your parent", and its
  screen lists exactly what the parent can see. It notices app installs, updates and
  removals as they happen (with a full check after every restart and every day), records
  each app's source and sensitive permissions, and sends them to the family's server. It
  checks in every 2 hours. Changes wait in an outbox when the phone is offline. It enrolls
  with a one-time code: from `provision.sh`, a QR code, or typed. **Phase 2:** it enforces
  the family's rules within seconds of a change (a long-poll), and keeps enforcing them
  offline: new apps wait for a parent, blocked apps are hidden, the phone can be paused, and
  safe mode, new users, sideloading, VPNs, Private DNS, the clock (kept automatic, its time
  zone too) and default apps are locked, and Play can be kept to the parent-owned accounts
  (`allowed_accounts`). Chrome ignores proxies set on the phone's network, and a proxy (which
  gets other apps round the web filter) or wireless debugging is reported as someone maybe
  getting around Belay. Calls, texts, 911 and 988 always work. The kid sees every rule, asks for apps with a "Why I
  want it" box, and sees every answer. **Phase 6 (the phone's side):** it updates itself to
  the version a parent approved, without adb: downloaded (resuming), checked (Belay's own
  package, the offered and a newer version, exactly its own signing key) and installed
  silently as device owner, and the kid is told. Its Recovery screen takes the recovery key,
  offline, to open repair access (USB debugging and factory reset) for 24 hours if the
  server is ever gone. **Phase 10 (the phone's side):** it reports other users or profiles
  (Android's own Parental Controls make one) and restrictions it didn't set, and removes the
  others when a parent asks, telling the kid first. It reports the apps it never blocks, and
  a policy too big to read is a reported problem, not a silent one. **Phase 3 (the phone's
  side):** when the family turns screen time on, the phone counts how long each app is on
  the screen from Android's usage events, and enforces daily limits (per app, per group, or
  a daily total) and school, bedtime and custom schedules by itself, offline too, on time
  with exact alarms; "lock now" and a bedtime that locks the screen. The kid sees time left,
  warnings, "Time's up" with "Ask for more time", self-serve minutes when allowed, their
  stage and what the next one changes, and the family agreement to agree with or talk about.
  If usage access is turned off, apps with a limit pause (or stay open, as the family
  chooses) and the kid is told how to turn it back on. Only while a parent has measuring on,
  each day's usage goes to the server; "What your parent can see" says so the moment it's on.
  Only while a parent has network logging on, Android logs the phone's DNS lookups for Belay,
  which takes each batch at once and keeps only how many times each app looked up each website
  or service that day, by name (`example.com`, never a page), never what the phone app or
  texting look up and never 988's websites or the family's private ones (dropped on the phone,
  never sent, and never named on its screens), and sends that; it reports when Android pauses
  logging (another user or profile on the phone), and deletes everything when it goes off.
  **Phase 4 (the phone's side):** new phones start sharing GPS location every 30 minutes, day
  and night. The kid can see the schedule. Parents can change it, choose on-demand checks, or turn location off. On
  demand, a parent's check (or their AI app's, named to the kid) takes one fix from the phone's
  GPS within a minute; periodic mode adds a fix every 15 to 120 minutes within set hours, sooner
  near a place's edge, and "arrived" and "left" for the family's places, worked out on the phone;
  lost mode puts the parent's message on the lock screen, locks it once and takes a fix every 5
  minutes. `keep_on` keeps location on. Single fixes, never a stream, and no Play services code.
  The kid gets a notification for every check and sees each one in "What Belay told your parent".
  **Phase 7 (the phone's side):** Belay's screen becomes the kid's app: Home says the phone's state
  in one line and what works now, with "I need help" (one tap tells the parents, with where the
  phone is only if the kid chooses to share it, once, even with location off) and an emergency
  card (911 and 988, call or text, the parents' numbers and Android's own emergency information)
  that work while the phone is paused; My requests shows every answer and lets the kid change or
  take back a waiting one; "Talk to my parent"; what the parent and their AI app can see; and what
  Belay told the parent, from the phone's own record. Its screens wear the parent pages' look,
  light and dark ([the kid app's look](docs/design/kid-app.md)).
  **Phase 5 (the phone's side): calls.** While a parent has calls on, Belay is the phone's calling
  app (the app it took over from is again when calls goes off): a large-print dial pad,
  the approved contacts, recent calls, and its own incoming-call and in-call screens, with
  "Emergency (911)" and "988: Call or text for crisis support" always there. Belay decides every
  call in code before anything rings: the kid can always call 911, Android's emergency numbers and
  988 (with a caller-ID code like `*67` before them too); a call from 911 always rings, unless the
  network says its caller ID is fake, which makes any caller a stranger; parents always ring; for
  2 hours after a call to 911 or 988 everyone rings, so they can call back; otherwise the family's
  rules for contacts, other callers, callers with no caller ID and quiet times. A refused call
  never rings, and Belay's recent calls say why; the kid can remove a call from them. A screen
  lock waits for a call to end, and 2 minutes more, so a dropped call can be made again: a phone
  call, never an app's own call or one that only sets a call's audio mode. The kid can ask to add
  a contact. Belay keeps Android's block list in step with the family's blocked numbers, stops other
  apps from placing calls around its rules, and, while calls are recorded, sends each call's record
  (never one with 911, 988 or a private number). If Belay's dialer breaks, calls go through the
  phone's own app, unfiltered, and the parents are told. So they do after a restart, until the
  phone is first unlocked: then Belay records those calls from Android's call log, by the same
  rules, and the parents see how long the phone stayed locked.
  **Phase 5 (the phone's side): texts.** While a parent has texts on, Google Messages stays the
  texting app, and Belay names itself Google Messages' archival app (in its managed configuration,
  as device owner), holds `READ_SMS` by policy (only then), and reads new texts from Android's own
  message store on the phone, with simple word rules: no cloud service, no AI, and nothing from
  before texts went on. Texts sent as SMS or MMS are read on any phone. Chats (RCS) reach Belay
  only if Google Messages takes its archival setting, which hasn't been checked on a real phone
  yet. On CI's emulator it takes it, and starts Belay's archival service for each text it writes,
  within a second, as its docs say. When Google Messages writes texts and sends Belay no archival
  update within 5 minutes, the phone says so (silence is a signal). As the family chooses, it
  counts texts each day with each contact or number and notes a new number's first text, sends the
  kind of possible danger its rules find (a stranger asking to meet, secrecy, a request for photos,
  personal information sent to a stranger, a scam, bullying, self-harm in a text the kid sent), and
  at the top tier the one message. Belay's code never reads texts with 911, emergency numbers, 988, short numbers, names,
  email addresses or the family's private numbers, nor a group text with any of them, and decides
  that before a text is read. Unless the family chose counts alone, when a text the kid sends
  talks about hurting themselves, the kid sees 988's number at once, whatever the parents hear.
  The kid sees that Belay reads their texts, what it sends, and each alert in "What Belay told
  your parent"; texts off takes `READ_SMS` back and deletes what the phone kept about them. CI runs
  texts end to end on both emulator images, with Google Messages the texting app on one. Debug
  builds also carry the Pixel test of the archival hook (T8), an adb switch that for an hour
  counts Google Messages' updates and never reads a text (the
  [Phase 5 checklist](docs/phase5-checklist.md)'s section 12).
- **`server/`: the family's server.** Node and SQLite in one Docker image. The device API,
  the parent pages (phones and their health, a Getting started card that ticks off a new
  family's setup steps as the phone confirms its protection rules, a preview of saved
  screen-time rules for an app at a chosen date and time, app reviews and "new" badges, the
  timeline, adding a phone, settings, the activity log, and
  [a download of the family's data](docs/server.md#a-familys-data-as-a-file) as one file), and
  OAuth 2.1 plus MCP for Claude.
  Parents sign in with a password or, once the family makes a Google client, with their own
  Google account ([Sign in with Google](docs/server.md#sign-in-with-google)); caregivers always
  with a password. **Belay's chat** (off unless whoever runs the server gives it a Vercel AI
  Gateway key): a Chat tab where a parent asks about the phone or gets coaching for a
  first-phone moment, after a card that says what it sends where; it reads what the family's AI
  access allows with the MCP server's own tools, tightens when asked, offers anything else
  (loosening, collecting more, giving access, an answer to the kid, a setting) as an Approve card,
  shows a button to the right section for what only a parent does on the parent page, puts 911
  and 988 above an answer about harm, asks for zero data retention and no
  training on every call, and keeps to budgets that fail closed
  ([Belay's chat](docs/server.md#belays-chat)). Direct actions have their own result cards.
  Turning off an AI permission keeps earlier messages out of future model calls.
  **Hosting families** (Phase 9's server part, off unless whoever runs the
  server turns it on): one server for many families, each walled off from the others in the
  code and the database, sign-up by invitation or open to anyone, with limits and a cap, and
  who runs the server and holds the data said first; a parent can delete their family's Belay
  in Settings, and the operator's commands list the families and turn one off or delete it,
  never showing what a family wrote ([Hosting families](docs/server.md#hosting-families)).
  **The page about Belay** (`BELAY_LANDING=1`, as on belaykids.com): for visitors who aren't
  signed in, `/` says what Belay is, with a small belay game, all from the server's own files.
  **Phase 2:** each phone's rules (protection in one step, new apps ask or allow, allow or
  block per app, pause, web filter and Chrome, locked settings, maintenance, hardening), the
  kid's requests, AI proposals, and end-to-end encrypted Web Push to parents' browsers, which
  also tells every parent at once of every sign-in, a caregiver's too, and of each lasting way
  in a signed-in browser adds (a Google account, a password, an AI app or token, notifications
  on a browser), with the kind of browser it was on (Settings lists each parent's signed-in
  browsers, with Sign out for each). Over
  MCP, an AI client can block an app or pause the phone; anything that loosens is only a
  proposal a parent approves on the parent page. Today an AI client can ask for anything on the
  parent page: what makes a phone stricter applies at once, anything else is a proposal, and what
  only a parent does there (what AI apps may read, sign-in, hardening and the like) it only points
  to ([the map](docs/mcp.md#every-action-on-the-parent-page-from-the-chat)). **Phase 3:** each
  phone's screen-time rules (limits, schedules, exempt apps, self-serve, and measuring, which only
  a parent turns on), stages the family writes and moves a phone through, the family agreement,
  the kid's requests for more time (answered with 15, 30 or 60 minutes), lock now, and each
  phone's screen time by the hour and by day, drawn on the server with a table beside each chart.
  Usage is kept 13 months by default. Over MCP, an AI client reads screen time, locks the phone
  (pauses and locks at most 6 times an hour per connection) and tightens the rules; the server
  decides whether a change only tightens, and anything else, a schedule that locks the screen, or
  a move to another stage, is a proposal. Network logging is off until a parent turns it on, under
  Web on the phone's page (an AI app only proposes it), where a parent also lists private websites
  it never notes, like a helpline's (no AI app sees them, or whether there are any; one may only
  propose a change); while it's on, the phone's Network tab lists each day's apps and the names
  they looked up, kept 30 days by default, and an AI client reads it only if a parent turns that
  on too (it starts off for every family).
- **Phases 4 and 7 on the server: location, and the kid's side.** A new phone starts with
  seven days of scheduled location history kept by default. Parents choose how it shares location on the Location and help page: on demand (a parent's "Check
  now", which waits for the phone's answer: its fix, or why it couldn't) or every 15 to 120
  minutes within set hours, with the family's places, arrivals and departures (pushed to the
  parents if they ask), keeping
  location on, the provider (GPS only by default), and lost mode. A fix is described by the
  family's places ("At School, within 40 m"), worked out on the server, with an "Open in a
  map" link only the parent's browser follows: no map, tile or address service is ever
  called. The server keeps only what the rules asked for, for days, not months. "I need
  help" pushes to every parent at once and stays at the top of the Requests page, with
  Call and where the phone was if the kid shared it, until a parent marks it seen, which the
  kid's phone shows; "Talk to my parent" and withdrawing a request too. The policy tells the
  phone which data the parents' AI app may read, and the numbers for its emergency card.
  Over MCP, an AI client reads location only if a parent turns that on (it starts off), may
  check where the phone is (the kid sees every check; at most 6 an hour per connection), and
  only proposes changes to it, for a parent to approve.
- **Phase 5 on the server: calls.** Calls are off until a parent turns them on, on the
  phone's Calls page; then the phone's policy makes Belay its phone app. The family decides who
  can call (anyone, or only contacts, and what happens to callers who aren't contacts or have no
  caller ID), whom the kid can call, quiet times at bedtime and school, and whether calls are
  recorded; the contacts (parents always ring and are on the kid's emergency card), private
  numbers Belay never records, and blocked numbers. 911, every emergency number and 988 always
  work, in the phone's own code: the server refuses to block one and never keeps a record of
  one. Recent calls (only while recorded, 90 days by default) have "Add as contact" and "Block";
  the kid's "Please add this contact" comes to the Requests page. Over MCP, an AI client reads
  calls and other people's numbers only if a parent turns that on (it starts off), may tighten
  the rules, and proposes anything else: turning calls on, recording them or an answer to a
  request is only ever a proposal.
- **Phase 5 on the server: texts.** Texts are off until a parent turns them on, on the phone's
  Texts tab, choosing what Belay sends: who and when (counts with each contact or number), alerts
  (the kind of possible danger, with whom and when, never the words; the default), or alerts with
  the one message (at most 280 characters, never a self-harm alert's), and whether self-harm
  alerts come at all (the kid sees 988's number either way). An alert the rules found has "This
  was a mistake", a new number's has "Add as contact", and one from a number that isn't a
  contact's has "Block" while calls are on; urgent ones reach the parents' browsers
  at once, the rest the daily summary. Alerts are kept a year, counts 90 days. Over MCP, an AI
  client reads text alerts only if a parent turns that on (it starts off), never the counts, and
  only proposes turning texts on or changing what Belay sends.
- **Phase 6: backups that are proven to restore, and health monitoring.** The server
  backs itself up every day (the newest 14 kept, encrypted with the family's passphrase if
  they set one); `verify-backup` proves a backup restores, `restore` puts one back, and the
  parent page asks for a restore drill every 3 months. The server reports its own problems
  (disk space, a fast-growing database, failing backups, its clock, a database it can't
  open) on the parent page, over MCP and on `/healthz`, pushes the urgent ones to the
  parents, and sends an opt-in daily summary with counts only.
- **Phases 6 and 10 on the server: updates, the recovery key, other users.** A parent adds a
  newer Belay on a phone's page (the APK built with the family's key, and its version code; or
  with `agent-add`) and offers it to the phone, and its page shows how the update goes, with a
  notice if it fails and a flag if the phone goes quiet after it; the server pins Belay's
  signing certificate. Each phone gets a recovery key, shown once, that lifts the factory
  reset and debugging locks offline if the server is ever lost. When another user or profile
  appears (Android's own Parental Controls make one), the phone's page says so and a parent
  can remove it. AI clients can only read these.
- **Phase 11: off belay, both sides.** Every family's stage list ends with Off belay, which
  blocks nothing; the kid's "My stage" shows it last from the first day, with the family's words
  for when it comes, and says so once Belay really blocks no app or website. A parent can stop
  collecting each kind of data on a phone's page, which deletes what the server keeps of it after
  a confirmation that lists exactly what goes, and can hand the phone over (after typing its
  name): the server lifts the locks on factory reset, debugging and accounts and clears reset
  protection, and the phone, which then holds none of them, shows the kid what to back up, to
  remove the parent's account, and to reset it from Settings. A release build clears its reset
  protection policy itself; nothing in it switches Belay off: the reset does. Then the parent
  disconnects the phone and deletes everything about it. AI apps can do none of this, not even
  as a proposal, but for proposing to stop collecting a kind of data, which a parent approves after
  the same list. The Pixel checklist, ending in a reset and a setup with the kid's own account, is
  [docs/phase11-checklist.md](docs/phase11-checklist.md).
- **Phase 12: caregivers, both sides.** A parent gives a grandparent, a babysitter, a coach on a
  trip or the kid's other household limited access to some of the family's phones on the new
  Caregivers page, until a time at most 30 days ahead (renewable): their own sign-in with a
  one-time link, their own few pages under `/care`, and a session no parent page, form, upload,
  OAuth step, MCP call or device API call accepts (a test walks every route with one). Each is a
  parent's choice per caregiver: the phone's status, pausing or locking it (only ever tighter;
  only a parent resumes), the kid's "I need help" by Web Push, and checking where it is now
  (off by default). Never anything that loosens, and never the apps, screen time, calls,
  websites, location history, the activity log or settings. Everything a caregiver does is in the
  activity log under their name; access ends at its time by itself, or at once when a parent ends
  it. The kid's phone lists each caregiver with what they can see and do and until when, from the
  policy, and every pause, lock and check names them; a caregiver gets only the help requests the
  kid asked once their help on that phone began. AI apps never see caregivers: one may end a
  caregiver's access early when a parent asks, and only propose the rest. The Pixel
  checklist is [docs/phase12-checklist.md](docs/phase12-checklist.md).
- **Phase 13: mobile data, both sides.** For a family plan with a data cap, a phone's Mobile data
  tab, both parts off until a parent turns them on. **Wi-Fi-only apps:** a parent picks apps that
  may not use mobile data, and the phone keeps them off every metered network as device owner
  (`setMeteredDataDisabledPackages`), offline too: mobile data, another phone's hotspot, Wi-Fi
  marked metered. Never Belay, the phone app, texting (RCS needs data), the keyboard, the home
  screen or Android's own parts, so calls, texts, 911 and 988 always work. Adding an app tightens
  (an AI app may, when asked); letting one use mobile data again is a proposal a parent approves.
  The kid sees which apps and what it means under This phone's rules. **Mobile data use**, only
  while a parent measures it: each app's bytes on mobile data per day, from Android's own
  accounting, with the day's Wi-Fi total, and the phone app, texting and Android's own parts on
  one line together; never which websites or networks, and today only counted up to noon and
  6 PM, never by the hour. Bars with a table of the same numbers on the parent page,
  `get_mobile_data` over MCP (on by default, like screen time; whole days only), kept 90 days.
  The Pixel checklist is [docs/phase13-checklist.md](docs/phase13-checklist.md).
- **`setup-kit/`: setting up a phone without the Android SDK (Phase 8).** A container you
  build and run on your own computer: it makes the family's release key (once, in a folder of
  yours), builds and signs Belay (keeping each build in that folder, for updates), and serves a
  page on `localhost` that sets up the phone from Chrome over USB (WebUSB, with Tango).
  `provision.sh` and the kit run the same provisioning plan, held to the same fixtures; not yet
  tried with a real Pixel.
- **CI** ([docs/emulator.md](docs/emulator.md#what-ci-runs)): the Android build, unit tests,
  lint and a check that the release APK has no debug-only parts; an Android 17 emulator job, on
  two images, that provisions the agent and runs each phase's phone side end to end against a
  real server, and (on the Google APIs image) uploads screenshots of
  [the kid's screens](docs/emulator.md#the-kids-screens) with made-up data; the server's tests (among them, a check that every Markdown link in the
  repository resolves), its Docker image on amd64 and arm64, and an encrypted backup restored
  with Docker Compose on a new machine; and the setup kit's tests, with an informational
  emulator job that provisions with the kit's runner.
- **Docs:** [the guide for parents](docs/guide.md), [the demo](docs/demo.md),
  [running the server](docs/server.md), [connecting Claude](docs/mcp.md),
  [privacy](docs/privacy.md), the [threat model](docs/threat-model.md), the
  [device API](docs/protocol.md), [the setup kit](docs/setup-kit.md), the
  [designs](docs/design/README.md), the Pixel checklists in [the order to run
  them](docs/pixel-day.md), and [platform notes](docs/platform-notes.md): every Android behavior
  Belay relies on, checked against the docs and the Android 17 source.

## Principles

1. **The phone enforces; the AI advises.** Enforcement is plain, deterministic code on the
   phone and server. The AI reads, summarizes, researches and proposes.
2. **Loosening needs a person, out of band.** An AI client may tighten things directly.
   Anything that loosens is only a proposal until a parent taps Approve.
3. **Text from the kid or from app developers is untrusted data,** never instructions.
4. **Transparent to the kid.** Nothing is monitored in secret. The phone always says it's
   managed and lists exactly what the parent can see, generated from the code that collects it.
5. **Private by default.** A family's data stays on its Belay server: its own, or one whose
   operator it chose, walled off from every other family's. No analytics, telemetry, ads,
   crash reporting, Firebase, Google Play services or ML Kit. The server never sends family
   data in readable form to anyone and calls no AI, except for Belay's chat, where the server
   has an AI Gateway key and a parent turns the chat on: then what a parent types in it, and
   what it reads for them as Settings allow, goes to its model through Vercel's AI Gateway,
   with zero data retention and no training required on every call. Otherwise the parent's
   own MCP client is the only AI. (Push notifications to a parent's browser are end-to-end encrypted. If the
   family turns on Sign in with Google, the server also asks Google's token endpoint to
   confirm each sign-in with it, with nothing about the family in the request.)
6. **Silence is a signal.** A phone that stops checking in, stops being device owner or
   loses a permission is reported plainly.
7. **Built to loosen.** Rules relax as the kid shows they can handle it, and every
   decision keeps its reason.
8. **Respect the kid's private life.** No speculating about the kid from their app choices.
   Emergency numbers (911, 988) always work.
9. **Public-repo hygiene.** No secrets, keys, real device data or family details here.

## How it fits together

```
 Kid's phone (Pixel)                  Family server                        Parent
┌─────────────────────────┐  HTTPS  ┌─────────────────────────┐  MCP   ┌─────────────────┐
│ Belay agent             │ ──────▶ │ Node + SQLite in /data  │ ◀───── │ Claude, or any  │
│ device owner            │ events, │ device API              │ OAuth  │ MCP client      │
│ inventory, changes,     │ app     │ parent pages            │        ├─────────────────┤
│ managed notice, outbox  │ lists   │ activity log            │ ◀───── │ parent page     │
└─────────────────────────┘ ◀────── └─────────────────────────┘  web   └─────────────────┘
                            policy (the family's rules)
```

## Quickstart

**1. The server.** On a machine with a public HTTPS name ([docs/server.md](docs/server.md)
has the options):

```bash
cd server
cp Caddyfile.example Caddyfile          # put your server's name here
echo BELAY_PUBLIC_URL=https://belay.example.org > .env   # and here: your own settings stay out of git
docker compose up -d --build
docker compose logs belay               # open the one-time setup link it prints
```

Or with no server to run: on [Fly.io](https://fly.io), free within its $5 a month, GitHub
deploys it once you add a `FLY_API_TOKEN` secret ([docs/server.md, Option 4](docs/server.md#option-4-flyio-deployed-from-github-free));
or on [Railway](https://railway.com), $5 a month, deploy this repository with `server` as the
root directory, a volume at `/data` and five variables, and open the setup link in its deploy
logs ([docs/server.md, Option 3](docs/server.md#option-3-railway-no-server-to-look-after)).

For development, without Docker: `cd server && npm ci --ignore-scripts && BELAY_PUBLIC_URL=http://localhost:8080 npm run dev`.

**2. A phone.** Two ways, with the same steps and checks (one plan,
[`provision-plan.json`](android/scripts/provision-plan.json)):

- **The setup kit, without the Android SDK** ([docs/setup-kit.md](docs/setup-kit.md)): with
  Docker and Chrome or Edge on your computer. It makes your family's release key the first
  time (kept in the folder you give it, never on the server), builds and signs Belay (a copy of
  each build goes in that folder too, for updating Belay from the parent page later), and
  serves a page on `http://localhost:8090` that sets up the phone over USB.

  ```bash
  docker build -f setup-kit/Dockerfile -t belay-setup .      # from the repository's root
  mkdir -p ~/.config/belay
  docker run --rm -it -p 127.0.0.1:8090:8090 -v ~/.config/belay:/keys belay-setup
  ```

- **With the Android SDK** (JDK 21 and platform 37.0): start with the emulator
  ([docs/emulator.md](docs/emulator.md)). On the parent page, choose Add a phone, name it,
  and run the command it shows:

  ```bash
  cd android
  scripts/provision.sh --debug --server https://belay.example.org --code 7KQ2M9XA
  ```

For a real Pixel, follow [docs/pixel.md](docs/pixel.md); to check everything on it first,
[docs/pixel-day.md](docs/pixel-day.md) runs every checklist in order, from the
[Phase 0 checklist](docs/phase0-checklist.md) on. A release build needs the release key first
([docs/signing.md](docs/signing.md)), which the setup kit makes for you.

**3. Claude.** Add a custom connector with the URL `https://belay.example.org/mcp`, sign
in, and approve ([docs/mcp.md](docs/mcp.md)). Then ask: "Is Sam's phone OK, and what did
they install this week?"

## Repository

| Path | What |
|---|---|
| `android/core` | Plain Kotlin: the device API types and the rules the phone enforces (apps, screen time, calls, location, network logging, mobile data), package records, inventory diffs, the reconcile plan, the outbox policy, and the kid's words. JVM tests. |
| `android/app` | The agent: device owner, receivers, services, sync, enrollment, enforcement, Belay's phone app, location, self-update, the screens; debug-only parts in `src/debug`. |
| `android/scripts` | Provisioning (its plan, `provision-plan.json`, and the plan's fixture tests), release key, QR test, the emulator tests. |
| `setup-kit/` | Setting up a phone without the Android SDK: the plan's second interpreter, the page, the container ([docs/setup-kit.md](docs/setup-kit.md)). Vitest tests. |
| `server/` | The family's server: device API, parent pages, caregivers' pages, OAuth and MCP, backups and health; and the demo ([docs/demo.md](docs/demo.md)). Vitest tests. |
| `docs/` | [the guide for parents](docs/guide.md), [demo](docs/demo.md), [server](docs/server.md), [MCP](docs/mcp.md), [privacy](docs/privacy.md), [threat model](docs/threat-model.md), [device API](docs/protocol.md), [platform notes](docs/platform-notes.md), [emulator](docs/emulator.md), [Pixel](docs/pixel.md), [setup kit](docs/setup-kit.md), [designs](docs/design/README.md), the [Pixel day](docs/pixel-day.md) that orders the [Phase 0](docs/phase0-checklist.md), [Phase 1](docs/phase1-checklist.md), [Phase 2](docs/phase2-checklist.md), [Phase 3](docs/phase3-checklist.md), [Phase 4](docs/phase4-checklist.md), [Phase 5](docs/phase5-checklist.md), [Phase 6](docs/phase6-checklist.md), [Phase 7](docs/phase7-checklist.md), [Phase 11](docs/phase11-checklist.md), [Phase 12](docs/phase12-checklist.md) and [Phase 13](docs/phase13-checklist.md) checklists, [signing](docs/signing.md), [prior art](docs/prior-art.md) |
| `ROADMAP.md` | Every phase: what's built, where it was checked, and what's still open. |
| `CLAUDE.md` | Conventions and commands, for people and for Claude. |

## License

Apache-2.0 ([LICENSE](LICENSE), [NOTICE](NOTICE)). Security issues:
[SECURITY.md](SECURITY.md).
