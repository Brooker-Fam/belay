# Roadmap

Each phase stops with a short report: what works, what was verified on which Android
version, and what's still unproven. Verified platform facts live in
[docs/platform-notes.md](docs/platform-notes.md).

## Phase 0: prove the real-phone path

Built: the device-owner agent (adb provisioning, the managed notice, the installed-app
inventory and change detection, kept on the phone), `provision.sh` / `unprovision.sh`,
the platform notes, and CI that provisions it on the Android 17 emulator. Verified on the
Android 17 emulator (two images).

**Still open:** [docs/phase0-checklist.md](docs/phase0-checklist.md) on the Pixel. If an
adb-provisioned device owner is blocked on the real phone, the plan changes.

## Phase 1: foundation and monitoring, no blocking (built)

Built as described below, and checked end to end on the Android 17 emulator against a
real server in CI. **Still open:** [docs/phase1-checklist.md](docs/phase1-checklist.md) on
the Pixel, over cellular, with Claude.

The plumbing and the AI interface. **Not safe to hand to a kid:** they could still reset
the phone from Settings, install anything, or browse anything.

**Agent**
- Inventory per package: label, versions, install and update times, source, system or
  user app, enabled, launcher icon, targetSdk, category, and the sensitive permissions it
  holds (camera, microphone, location, contacts, SMS, call log, photos and media, nearby
  devices, notification access, accessibility, device admin).
- Device facts: model, Android version, security patch, agent version; still device
  owner, uninstall blocked, battery exemption, usage access; battery, storage, last boot,
  boot count, timezone, clock skew against the server. No location, no content.
- Change detection as in Phase 0, with the events written to an outbox (Room) and sent
  right away; the last snapshot in Room; settings in DataStore.
- Sync with OkHttp and kotlinx.serialization: retries and backoff from the service,
  WorkManager as the backstop; check-in every 2 hours, full inventory daily; every call
  idempotent.
- Enrollment: scan the server's QR code (ZXing), type it, or receive it from
  `provision.sh --server --code` (through a receiver only the adb shell can reach, the
  pattern kidctl uses).
- The device token encrypted with an AES key in Android Keystore.
- Instrumented test: a tiny fixture APK installed, updated and removed gives those three events.

**Server** (`/server`): Node 24, TypeScript (strict), Hono, SQLite (WAL) with versioned
migrations, Zod on every input, Vitest; server-rendered Hono JSX pages, no SPA or external
CDNs. One Docker image, non-root, all state in `/data`; `docker-compose.yml` with a Caddy
example. One family per server.
- Device API (`/api/v1`): `enroll`, `checkin`, `inventory` (diffed against the previous
  snapshot to backfill missed events), `events`; size limits, unknown fields rejected, no CORS.
- Parent login (argon2id, sessions, CSRF, rate limits, sign out everywhere); pages for
  devices, a device's apps, the timeline, adding a phone, settings, and the activity log.
- MCP at `/mcp` (Streamable HTTP, official SDK) behind OAuth 2.1: RFC 9728 and 8414
  metadata, PKCE S256, Client ID Metadata Documents with DCR as the fallback, allowlisted
  redirects, resource-bound tokens; personal access tokens for Claude Code. Tools:
  `list_devices`, `get_device_status`, `get_installed_apps`, `get_app_changes`,
  `list_unreviewed_apps`, `mark_apps_reviewed` (the only write). Prompts: `weekly_review`,
  `review_app`. AI data scopes per category.

**Docs:** server, MCP, privacy, threat model; emulator and Pixel docs updated.

## Phase 2: safe to hand over (built)

Built, and on `main`. CI runs it end to end on the Android 17 emulator against a real server
(both images): a new app is suspended on install, approved from the server and unsuspended
within seconds, then blocked. **Still open:** [docs/phase2-checklist.md](docs/phase2-checklist.md)
on the Pixel: Private DNS, Chrome's settings, the hardening locks and reset protection only
work on the real phone with a release build.

The contract is in [docs/protocol.md](docs/protocol.md) (Policy, long-poll, requests,
enforcement rules); the Pixel checklist is [docs/phase2-checklist.md](docs/phase2-checklist.md).
Factory reset, debugging and reset-protection locks are built off by default: only a parent
turns them on, on the parent page, and debug builds never apply them. Parents hear about
requests through end-to-end encrypted Web Push.

- **Apps:** each new app is suspended the moment it installs ("Waiting for your parent"),
  and the kid can say why they want it. The parent is notified (Web Push), can ask
  the AI for a review, and approves on the parent page. Every request gets an answer the
  kid sees (approved, declined, or "let's talk") with the parent's note. Hard blocks use
  `setApplicationHidden`. There is no pre-install hook, so a short window right after an
  install remains (threat model).
- **Play:** stays signed in with the parent-owned account, and `DISALLOW_MODIFY_ACCOUNTS` keeps
  the kid from adding their own; Play's own parental controls behind a PIN, and authentication for
  every purchase. With the parent-owned accounts listed on the phone's page (hardening), Play's
  `allowed_accounts` managed configuration (platform notes A4) keeps Play to them even if another
  account is on the phone; the hand-over clears it. Built; the Phase 2 checklist tries it on the
  Pixel.
- **Hardening:**
  - `DISALLOW_FACTORY_RESET`, plus a factory-reset-protection policy with the parent's
    Google ID (`people/me`), then the `FRP_CONFIG_CHANGED` broadcast to Play services.
    New accounts can take 72 hours. Test a recovery-mode reset.
  - `DISALLOW_SAFE_BOOT`, `DISALLOW_ADD_USER`, `DISALLOW_USER_SWITCH`.
  - `DISALLOW_INSTALL_UNKNOWN_SOURCES_GLOBALLY`, and from 37.2
    `DISALLOW_INSTALL_UNKNOWN_SOURCES_INCLUDING_REGISTERED_APP_STORES` (that's its exact
    name; gate on `SDK_INT_FULL >= 3700002`, since 37.0 rejects the key). From 37.2 the
    older restrictions don't cover registered app stores.
  - `DISALLOW_DEBUGGING_FEATURES` (also keeps OEM unlocking off, which FRP needs).
  - `DISALLOW_CONFIG_DATE_TIME` and `setAutoTimePolicy`.
  - `DISALLOW_CONFIG_VPN`, `DISALLOW_CONFIG_PRIVATE_DNS`, `DISALLOW_CONFIG_DEFAULT_APPS`,
    `DISALLOW_SIM_GLOBALLY`. Private Space is already blocked on device-owner phones.
  - A parent-only maintenance mode lifts the debugging restriction for a set time, so adb
    works for repairs.
- **Web:** Private DNS with `setGlobalPrivateDnsModeSpecifiedHost`, off the main thread
  (default CleanBrowsing Family, `family-filter-dns.cleanbrowsing.org`; AdGuard Family,
  NextDNS or our own resolver as options). Chrome managed configuration through
  `setApplicationRestrictions`: `IncognitoModeAvailability=1`, `ForceGoogleSafeSearch`,
  `ForceYouTubeRestrict`, `DnsOverHttpsMode=off`, `BrowserSignin`,
  `SafeSitesFilterBehavior`, `DownloadRestrictions`, an optional allowlist-only mode. Or no
  browser at all.
- **Commands in seconds:** a long-poll from the service (a process with a foreground
  service keeps network access in Doze), with the policy version in every check-in as the
  fallback. **Offline:** the phone keeps enforcing its last policy.
- **MCP writes:** `block_app` and `pause_phone` act directly; `propose_change` only creates
  a proposal for the parent page. Every write is logged with the client's name.

## Later phases

Each has a design in [docs/design/](docs/design/README.md) with what Android 17 allows
(checked against AOSP and the docs), the protocol, privacy, threat model changes, tests and the
family's decisions. The designs' build order was Phase 2; then Phase 10's detection and Phase
6's self-update and recovery key; then Phase 3 with Phase 7's core; Phase 4; Phase 5 (calls,
then texts); Phases 8, 9 and 11 when they're needed. All of it is built but Phase 9, and Phases
12 and 13 came after.

**Built since Phase 2** (on `main`, run end to end in CI on two Android 17 emulator images; none
of it yet on a real Pixel). The contracts are in [docs/protocol.md](docs/protocol.md), and each
phase's Pixel checklist is in `docs/`.

- **Phase 3:** screen time (limits, schedules, lock now, measuring, more time, stages and the
  agreement), and opt-in network logging, which never notes 988's websites or the ones a parent
  makes private.
- **Phase 4:** scheduled location history for newly enrolled phones, with on-demand checks.
- **Phase 5:** calls, with Belay as the phone app when a parent turns calls on: approved
  contacts, who rings, call records. 911, emergency numbers and 988 are always allowed, in code.
  And texts, off until a parent turns them on: Google Messages stays the texting app, and Belay,
  named its archival app, reads new texts on the phone with simple rules and sends counts and
  alerts, never conversations; where it reads messages (tiers 2 and 3), it shows the kid 988's
  card when a text they send talks about hurting themselves. Texts with 911, emergency numbers,
  988, short numbers or private numbers are never read. Texts sent as SMS or MMS are read on any phone; chats (RCS) reach Belay only if Google
  Messages takes its archival setting, which hasn't been checked on a real phone yet.
- **Phase 6:** self-update (a parent adds a new version on the parent page and offers it, and
  the phone installs it by itself), the recovery key, encrypted backups and health checks. CI restores an
  encrypted backup onto a new machine, and builds and runs the server's image on amd64 and arm64.
- **Phase 7:** the kid's side: Home, "I need help", the emergency card, "talk to my parent".
- **Phase 8:** the setup kit. One provisioning plan runs in `provision.sh` and in the kit, and CI
  provisions the emulator with the kit's runner.
- **Phase 10:** another user or profile is reported, and removed when a parent asks.
- **Phase 11:** off belay: the last stage, stopping collection with deletion, the hand-over.
- **Phase 12:** caregivers: limited, time-boxed access a parent gives a grandparent, a babysitter
  or a coach, which the kid's phone always lists (on the emulator: a caregiver added from the
  CLI, listed by the phone, pausing it over HTTP, then ended).
- **Phase 13:** mobile data: Wi-Fi-only apps the phone keeps off every metered network, and
  opt-in mobile data use per app per day, never which websites or networks.
- **Across phases:**
  - three security reviews and five checks of their fixes, the fourth of the new phases too
    (caregivers, mobile data and the demo) and the fifth of the work since (the texts test,
    Getting started, checks that stop waiting, caregivers on the command line), with their fixes
    in (the third's on the phone too: a spoofed caller ID is a stranger's, 911 and 988 go through
    with a caller-ID code, the callback window opens before the first unlock, and screen locks
    wait for a call to end; the first check's on the phone too: calls before the first unlock
    after a restart are recorded afterwards, only a call an app can't make up holds a screen lock
    off, a parent's number whose caller-ID check fails goes to voicemail, and only the codes that hide or show
    the number come off; the second's: a 911 or 988 callback still on at the unlock is never
    sent, a lock now's result never tells of a call, and an app's own call holds no lock; the
    third's: every 911 call before the unlock keeps its own callback window, a phone that can't
    lock says so for every lock, the clock and calls never bring a check-in early, the kid's
    phone says what the AI app always reads, and a lock waits 2 minutes after a call; the
    fourth's: a caregiver gets only the help requests the kid asked once their help on that
    phone began, a caregiver's lock names them on the kid's phone, an AI app needs the Apps
    category to make an app Wi-Fi only, today's mobile data goes only at noon and 6 PM and AI
    apps get only whole days, and a caregiver's name keeps no invisible characters; the fifth's:
    with the Apps category off an AI app's change to screen time takes no apps, so its answers
    name none, the texts test reads only one message's URI and `unprovision.sh` stops it first, a
    check is answered only by itself or a check that took its place, and a caregiver's page says
    a lock names them only if the phone can lock);
  - two audits of how a kid could get around Belay on Android 17. The first's: a proxy and
    wireless debugging are reported, Chrome ignores proxies, and the time zone stays automatic.
    The second found no way for the kid alone to loosen a rule on the phone, but a parent's
    password typed into the kid's phone signed in unseen: now every sign-in, a caregiver's too,
    goes to every parent at once with the kind of browser, the activity log says it, and Settings
    lists each parent's signed-in browsers with Sign out. The Network tab marks the day of a restart
    (Android loses the lookups it hadn't handed over), `unprovision.sh` checks an unanswered stop
    of the texts test, and the docs say what Belay can't close: Gemini inside Google Messages
    (no setting Google documents turns it off), the callback window lifting blocked numbers for
    its 2 hours, the captive portal during a pause, and Wi-Fi only's edges;
  - limits on what an AI app can do to the kid's phone (checks, pauses, locks, and schedules
    that lock);
  - Play's `allowed_accounts`;
  - the parent page reworked for phones and screen readers;
  - a Getting started card on the Phones page, its steps ticked off from what the server sees;
  - MCP prompts (`weekly_review`, `family_check_in`) that cover every phase, each part only when
    the family lets AI apps read it;
  - [docs/guide.md](docs/guide.md), one guide for parents;
  - `npm run demo` ([docs/demo.md](docs/demo.md)): a made-up family and a simulated phone, to try
    the parent page and Claude over MCP without an Android phone.

**Next:**
- the Pixel checklists, in the order of [docs/pixel-day.md](docs/pixel-day.md), starting with
  [Phase 0's](docs/phase0-checklist.md); Phase 5's section 12 says whether chats (RCS) reach Belay
  (T8);
- texts' Option B, Belay as the default SMS app (SMS and MMS only), for a family that wants only
  approved contacts to text, or if Google Messages doesn't call Belay;
- Phase 9, when another family needs it.

### Phase 3: screen time, schedules and stages ([design](docs/design/phase3-screen-time.md)) (built)

Built and run end to end in CI, opt-in network logging included. **Still open:**
[docs/phase3-checklist.md](docs/phase3-checklist.md) on the Pixel (network logging's step 7 is
Pixel-only: Android's own notice, and a real browser's lookups). A phone updated from before
Phase 3 needs one restart before lock now works (platform notes, S5); the family's Pixel, first
set up with a later build, has what lock now needs from the start.


- Per-app time counted on the phone from usage events (the system's usage-limit observers are
  closed to Belay); daily limits and school, bedtime and custom schedules as a pure function in
  `:core`, enforced by suspension; "lock now"; the kid asks for more time.
- If usage access is turned off, apps with a limit pause, and the parent page says why.
- **Stages and a family agreement:** named levels bundle the rules, the phone shows what the next
  stage changes, and an MCP prompt, `family_check_in`, supports a monthly talk.
- Opt-in network logging, reduced on the phone to domains per app per day; AI can't read it
  unless allowed. Never 988's websites, nor the private websites a parent lists (a helpline's, a
  counselor's), which no AI app sees. Open family decision: a built-in list of child-safety
  helplines' websites too ([threat model](docs/threat-model.md#the-kid-and-network-logging-phase-3)).

### Phase 4: location ([design](docs/design/phase4-location.md)) (built)

Built and run end to end in CI (an emulator GPS fix answers "locate now"; turning location off
takes the permission away). **Still open:** [docs/phase4-checklist.md](docs/phase4-checklist.md)
on the Pixel, including the battery cost per mode.


- New phones start with a GPS reading every 30 minutes, day and night. Parents can change the
  schedule, switch to on-demand checks or turn location off. The phone can report arrivals at
  and departures from named places, and parents can turn on lost mode.
- The kid sees every check, from the phone's own record. AI access is off by default; the server
  never calls a map or geocoding service.

### Phase 5: calls and texts ([design](docs/design/phase5-calls-texts.md)) (built)

Calls are built and run end to end in CI (a contact's call rings Belay's screen, a stranger's
is refused and recorded, Belay becomes and stops being the phone app, and a call before the
first unlock after a restart is recorded from Android's call log). Texts are built on the design's
Option A, and run end to end in CI too (made-up texts from Android's message store, 988's never
read, a stranger's alerts, 988's card, and texts off; on the Google APIs image, Google Messages is
the texting app and writes the texts that come over the modem). **Still open:**
[docs/phase5-checklist.md](docs/phase5-checklist.md) on the Pixel: Google Messages' archival hook
(T8), which debug builds carry (the checklist's section 12) and which decides whether chats (RCS)
reach Belay, and texts with the release build (section 14). Then Option B, if a family needs it.


- **Calls:** Belay as the default dialer, so the family decides who rings, including withheld
  numbers. 911 always goes to the phone's own dialer; 988 is allowed in Belay's code; neither is
  ever recorded.
- **Texts:** keep Google Messages and use its archival hook for fully managed phones, so Belay
  reads new texts on the phone and sends alerts, not transcripts, in tiers the family picks (built;
  whether RCS chats come through is T8, to be tested on the Pixel). Being the default SMS app
  (SMS/MMS only, Option B) remains the option for approved-contacts-only texting.

### Phase 6: reliability and operations ([design](docs/design/phase6-reliability.md)) (built)

Built, and run end to end in CI: a parent offers a newer Belay with `agent-add` and `agent-offer`,
and the phone downloads, checks and installs it by itself; the recovery key opens repair access
with no server; daily backups, encryption, `verify-backup`, `restore` and a restore drill; server
health problems, `/healthz?strict=1` and an opt-in daily summary. **Still open:**
[docs/phase6-checklist.md](docs/phase6-checklist.md) on the Pixel, with a release build (CI's
self-update uses a non-test-only debug build: platform notes, I5).


- Self-update from the family's server: the parent uploads an APK signed on their own computer and
  approves it; the phone checks the hash, version and its own signing certificate before a silent
  install. (Developer verification in 2027 may still apply: register first.)
- A recovery key kept offline lifts the debugging and factory-reset locks for 24 hours if the
  server is ever lost.
- Daily backups with a verify command and restore drills; health monitoring of phones and server.

### Phase 7: the kid's side ([design](docs/design/phase7-kid-side.md)) (built)

Built and run end to end in CI (a help request with a shared fix, even with location off; a
parent's "seen" reaching the phone). **Still open:** [docs/phase7-checklist.md](docs/phase7-checklist.md)
on the Pixel, including the emergency card while paused.


- Belay as the kid's own app: requests and answers, their stage and agreement, what the parents
  can see and what Belay told them, an "I need help" button and an emergency card that work even
  while the phone is paused, and "talk to my parent".

### Phase 8: setup without the Android SDK ([design](docs/design/phase8-setup-without-sdk.md)) (built)

Built ([docs/setup-kit.md](docs/setup-kit.md)): `provision.sh`'s steps are a plan,
`android/scripts/provision-plan.json`, run by lib.sh and by the kit, both held to the same
fixtures; the kit's container, page and command-line runner; CI's informational emulator job with
the kit's runner. **Still open:** a factory-fresh Pixel with desktop Chrome on Linux, macOS and
Windows (and Windows' USB driver).

- A setup kit on the parent's computer that makes the key, builds and signs the APK, and provisions
  the phone from a local page in desktop Chrome over WebUSB (Tango, MIT). One provisioning plan
  drives both the page and `provision.sh`. The key never touches the family's server.

### Phase 9: more families ([design](docs/design/phase9-more-families.md))

- A configurable application id per family, each signed by its own family's key and registered by
  its own developer account; `family.brooker.belay` itself never changes.
- **Built:** a server for many families who trust its operator, every query scoped to one family,
  with sign-up by invitation or open, off unless the operator turns it on
  ([design](docs/design/hosted-belay.md), [server.md](docs/server.md#hosting-families)); a
  quota for each family's versions of Belay on the shared disk; and
  [a download of a family's data](docs/server.md#a-familys-data-as-a-file) as one file. **Still
  open:** reading that file into another server, so a family can move to its own; and the phone
  saying whose server it reports to.

### Phase 10: living with Android's own parental controls ([design](docs/design/phase10-android-parental-controls.md)) (built)

Built: Belay reports other users and restrictions it didn't set, puts lifted suspensions back,
and a parent can remove another user or profile from the phone's page (`remove_other_users`).
Run in CI: a user made with `pm create-user` is counted and removed. **Still open:** setting up
Android's own Parental Controls on the real Pixel ([docs/phase6-checklist.md](docs/phase6-checklist.md),
sections 4 and 5).


- Android 17's built-in Parental Controls create a hidden supervising profile even when adding
  users is blocked; while it exists, Belay can't change Private DNS or read network logs, and its
  app rules can lift Belay's suspensions. Belay detects other users, re-applies its rules, and lets
  a parent remove the profile.

### Phase 11: off belay ([design](docs/design/phase11-off-belay.md)) (built)

Built and run end to end in CI (the hand-over reaches the phone, which lifts its locks and shows
the kid what comes next). **Still open:** [docs/phase11-checklist.md](docs/phase11-checklist.md)
with a release build, ending in a reset from Settings.


- The last stage, visible from the start: blocking stops, then collection stops, then the parent
  hands the phone over: restrictions and reset protection lifted, data backed up to the kid's own
  account, a reset from Settings, and the server's data deleted.

### Phase 13: mobile data ([design](docs/design/phase13-mobile-data.md)) (built)

Built, both off until a parent turns them on: Wi-Fi-only apps (the phone keeps them off every
metered network with `setMeteredDataDisabledPackages`, never the apps it never blocks; adding one
tightens, taking one off is a proposal), and mobile data use per app per day from
`NetworkStatsManager`, with the day's Wi-Fi total, on a phone's Mobile data tab and over MCP
(`get_mobile_data`, `change_wifi_only`). Run in CI's emulator job: the fixture app reaches
Android's list for Belay and leaves it, and a day reaches the server. **Still open:**
[docs/phase13-checklist.md](docs/phase13-checklist.md) on the Pixel, with a real SIM (an app
actually losing mobile data, a parent's hotspot, Wi-Fi marked metered, an iPhone's hotspot, the
download manager, the battery); the design's open questions (a kid's request for mobile data for
one app, totals per billing cycle, a tethering lock).

- A parent marks apps that may not use mobile data; the phone enforces it by itself, and the kid
  sees which and why. Measuring shows where a capped plan's data goes, so the family can loosen
  again later.

### Phase 12: caregivers ([design](docs/design/phase12-caregivers.md)) (built)

Built: the server's side (the Caregivers page, the caregiver's own pages under `/care`, a test that
walks every other route with a caregiver's session, access that ends by itself, help notices to
caregivers) and the kid's side (each caregiver on What your parent can see, Home and Help, and a
caregiver's pause and check named), with the policy's `caregivers`, and the server's command line
(`caregiver-add`, `caregivers`, `caregiver-renew`, `caregiver-end`). The phone's words are tested on
the JVM; CI's emulator job adds a caregiver from the command line, sees the phone list them with
what they may do and until when, joins with the link and pauses the phone from their page over
HTTP, sees the pause as theirs on the phone, and ends their access. **Still open:**
[docs/phase12-checklist.md](docs/phase12-checklist.md) on the Pixel, with a caregiver on another
phone and an iPhone; the design's open questions (a caregiver marking help seen, access that
starts later, naming caregivers in Android's managed notice).


- A parent gives someone who looks after the kid for a while their own sign-in, for some phones,
  until a time at most 30 days ahead: the phone's status, pausing or locking it (only ever
  tighter), the kid's "I need help", and checking where it is now (off by default). Never anything
  that loosens; the kid always sees who has access, with what, until when.
