# Privacy

Belay is built so a parent can see what they need to keep a first phone safe, the kid
knows exactly what that is, and nobody else sees any of it.

## Belay Kids companion

The [companion](companion.md) shares the phone name, last sync, family agreement
and the requests and replies sent inside Belay Kids. The server holds at most 50
open and the last 50 answered requests per phone. Disconnecting revokes the token
and deletes that phone's agreement and requests from the live database. Audit
events and existing backups have their own retention. The app keeps its server
address, token and any pending send in private storage excluded from backup.

Companion records aren't exposed to AI tools. A parent can choose to type information
into chat after consent. Help alerts can reach a subscribed parent's browser without
the child's message text.

[Optional text alerts](companion.md#text-alerts) start only after parent setup,
on-phone consent and permission. An ongoing notification identifies checks. Built-in
rules scan newly accessible SMS and MMS text locally. No AI service gets these alerts.
The server receives check status and time, plus a random ID, risk category, direction
and timestamp for each match. Message content, phone numbers and contacts aren't
uploaded. The phone keeps its place in the message store, the time for a local
support card and any pending alerts in private storage excluded from backup.
Stopping locally discards its saved progress and pending alerts. The server keeps
up to 50 alerts per phone, expires them at seven days during cleanup, and deletes
them when a parent turns alerts off or disconnects the phone. Existing backups
have their own retention.

The companion uses no device administrator and collects no location, installed apps,
calls, searches or usage. The sections below describe the fully managed app.

## What the phone collects (Phase 1)

Only these two kinds of data, the same two the kid sees on the phone under "What your
parent can see" (built from the code that collects them: `inventory/Collectors.kt` and
`core/DataCategory.kt`):

**The apps on the phone**

- each app's name, package name and version, when it was installed and last updated, and
  whether it's a system app, turned off, or has an icon in the launcher;
- where it came from (the Play Store, another store, a downloaded file, a computer) and
  which app installed it;
- which sensitive permissions it holds: camera, microphone, location, contacts, texts,
  call history, photos and media, nearby devices, and special access (reading
  notifications, accessibility, device admin, changing protected system settings);
- when an app is installed, updated or removed, and how Belay noticed.

**How the phone and Belay are doing**

- the phone's model, Android version and security update date;
- battery level, whether it's charging, free storage;
- when it last restarted, its timezone and clock (to spot a wrong clock);
- whether Belay is still device owner and has the permissions and battery exemption it
  needs;
- with calls on (Phase 5), for a day after the phone stayed locked 10 minutes or more after a
  restart: how long it stayed locked, since Belay can't decide calls until it's unlocked. How
  long only, never when, and nothing about the calls.

**What the kid asks for (Phase 2)**

- which apps they ask for and when: Belay asks by itself for each new app that waits for a
  parent;
- what they write in "Why I want it", up to 500 characters, in their own words.

**What Belay enforces (Phase 2)**

- the rules version the phone applied, how many apps it holds back, and what it couldn't do;
- a changed SIM card (opaque ids, never the phone number), and another user or profile on the
  phone, such as Android's own Parental Controls;
- that the phone's network uses a proxy, while the family has a web filter (only that it does:
  never the proxy's address or the network's name), and that wireless debugging is on, since
  both can get around the rules.

**Belay itself (Phases 6 and 10)**, all part of "How Belay and the phone are doing":

- the SHA-256 fingerprint of the key Belay is signed with (the server pins the first one it
  sees, so it can tell a different Belay);
- how an update the parent chose is going (downloading, checking, installing, done, or
  Android's own words when it refused), when the recovery key was last used and until when it
  opened repair access, and the result of each thing the parent asked Belay to do (like
  removing another user);
- (Phase 3) whether the phone got a screen lock a parent or an AI app sent in time, and whether
  it could lock. The phone reports one when it gets it, during a call too: the screen then locks
  about 2 minutes after the call ends, and nothing says when, so a lock's result never says whether the kid was
  on a call, or when one ended (fifth security review, F2). A phone that can't lock (until it
  restarts after an update, say) fails every one in the same words, call or not, and says so in
  its status the whole time (sixth review, G2);
- which apps the phone never blocks (Belay, the phone and texting apps, the keyboard, the
  home screen and Android's own parts), so the parent page doesn't offer to block them;
- how many other users or profiles there are (a count: nothing about what's on them), and the
  names of phone settings something other than Belay has locked, like `no_factory_reset`.

Nothing new about the kid's own use of the phone: no content, no names, no accounts.

**How long apps are used (Phase 3), only while the family has screen time on.** The phone
counts it itself, from Android's usage events, to keep the limits and schedules: which app
is on the screen, from when to when, and when the screen is on and unlocked. What it *sends*
depends on the policy's `measure`, which only a parent sets (an AI app only proposes it):

- With `measure` on (the kid sees "How long you use apps"): each day's minutes per app and how
  many times each was opened, the screen minutes in each hour and the number of unlocks, and
  the times Belay couldn't count (usage access off, the phone off). The phone app, the texting
  app, the home screen, Settings, the keyboard, Belay and Android's own parts are left out of
  the per-app list, so a call or text to 988 never shows (their time still counts in the
  screen minutes). Only what was counted after a parent turned it on is sent: the part of that
  first day before is sent as "couldn't count". Turning it off drops what's still waiting.
- Always, while screen time is on (the kid sees "Whether your time limits are used up" when
  `measure` is off): whether each limit is open, used up or running on extra time today,
  which schedule is on, whether Belay can count, and the self-serve minutes the kid took and
  when. With `measure` on, the minutes used and left on each limit and today's screen minutes
  too.
- The kid's requests gain two kinds: more time (how many minutes, for which limit and app,
  and their own words if they write some) and their answer to the family agreement ("I agree"
  or "I want to talk about it", and their words).
- On the server: a usage day sent while measuring is off isn't kept, and the time of the
  apps the phone never blocks isn't kept even if a phone sends it. AI apps read usage only
  with Settings' "Screen time" category on, and the stage, the family agreement and the kid's
  answers to it only with "Stage and agreement"; the more-time requests are under "Requests".

Not collected: what's on the screen, what's typed, the pages of websites, notifications, or
anything inside an app.

**Which websites and services apps look up (Phase 3), only while a parent has network logging
on.** Off by default, for every phone. Only a parent turns it on, on the phone's page under Web (or
the server's CLI, acting as one), never an AI app, which only proposes it, with the Network
category. While it's on, Android logs the phone's DNS lookups for Belay (its device-owner network
logging), and Belay keeps, on the phone, only this:

- For each app, each day: the names of the websites and online services it looked up, reduced to
  their registrable part (`chat-7.cdn.example.com` is noted as `example.com`), and how many times.
  Belay sends each day's list to the family's server, at most 5000 app-and-name pairs a day (the
  most looked up; the rest are only counted).
- Never: the pages, addresses after the name, messages, searches, or anything typed; the IP
  addresses Android logs with a lookup, and the connections it logs (an address and a port),
  which Belay never reads; the time of each lookup (only the day); what the apps Belay never
  blocks look up (the phone app, texting, the keyboard, the home screen, Belay, Android's own
  packages), and lookups Android can't tie to one app (a shared user id: Android's own
  processes, Play services); 988's websites (the 988 Lifeline's sites, its chat included,
  Canada's 9-8-8 and the Veterans Crisis Line), which Belay never keeps, like a call to 988, and
  the server drops if one arrives anyway; and the family's private websites, the same way (below).
  IP addresses, reverse lookups and the home network's own names aren't kept either.
- It's a record, not a guard: an app with its own way of looking names up (its own DNS over
  HTTPS, a DNS library, a fixed address) isn't noted, and Android doesn't log UDP. While another
  user or profile is on the phone, Android pauses logging and hands Belay nothing; the parent
  page says so.

**Private websites.** A parent can list websites Belay never notes on a phone, with any name
under them, like 988's: a helpline's or a counselor's site the kid might use privately (at most
100, under the switch on the phone's page; or the server's CLI). Belay notes a website by its
main name, so a parent's `www.example.org/help` makes all of `example.org` private. The phone
drops their lookups before it counts anything (checked against the whole name), and takes what
it counted of one before it was private out of the days it keeps; Belay's own log says only how
many lookups it didn't keep, for every reason together, never why or which, and nothing the
phone sends counts them. The server drops any that arrive anyway, says nothing about it in its log (an
older Belay sends them, and the log's time would say when one was used), and adding one deletes
what it kept of it (the daily backups hold it until they age out, as for anything deleted). Only
a parent sees which websites they are: the kid's "What your parent can
see" says other websites your parent made private are never noted, without naming them, since a
parent or anyone holding the phone may see that screen (the parent page suggests telling the kid
which); the activity log says a website was made private, never which; and AI apps never see
them, or whether there are any. One thing can't be hidden: an AI app that read the phone's
network activity before a website was made private can see that website's entries gone at its
next read, since making it private deletes them (the fifth security review's F4), so the parent
page says to add private websites before turning logging or the Network category on. They're
the phone's rules, not collected data: they stay until a parent removes them, and Stop collecting keeps them. Whether Belay should carry a built-in list
of child-safety helplines' websites too is an open family decision, with a recommendation, in
[threat-model.md](threat-model.md#the-kid-and-network-logging-phase-3).

On the server: a day sent while network logging is off isn't kept, and the lookups of the apps the
phone never blocks aren't kept even if a phone sends them. AI apps read it only with Settings'
"Network" category on, which starts off for every family.

**How much mobile data apps use (Phase 13), only while a parent measures it.** Off by default,
for every phone. Only a parent turns it on, on the phone's Mobile data page (or the server's CLI,
acting as one), never an AI app, which only proposes it. While it's on, Belay reads
Android's own accounting (`NetworkStatsManager`, which a device owner reads for every app) and
sends, for each local day:

- each app's bytes on mobile data, received and sent together (at most 500 apps, the most first);
- the phone's total on Wi-Fi that day: one number for every app together;
- one line for the phone app, the texting app, the keyboard, the home screen, Belay and Android's
  own parts together (with apps that share a connection, and other users' apps), never one by
  one, so a call or a text to 988 never shows by itself; one for apps removed since; and one for
  what other devices used through this phone's own hotspot.
- Never: which websites or online services, which Wi-Fi networks (asking per network would need
  location, and Belay never does), when in the day, or anything inside the traffic. Android
  doesn't count those, and Belay never asks.
- Today so far only counted up to noon and up to 6 PM (the phone's own time), once each, and
  then the whole day once it's over: never by the hour, whenever the phone reads and sends it.
  Sent about hourly, today's numbers told whoever read them every hour which hours the kid was
  off every Wi-Fi the phone knows (the seventh security review's M3).
- Nothing from before measuring turned on: Android keeps 90 days of history, and Belay sends none
  of it from before the kid's screen said so.

**Wi-Fi-only apps (Phase 13)** collect nothing: they're a rule (an app that may not use mobile
data), not data, so they're on the kid's This phone's rules, not under "What your parent can
see". The phone reports which apps Android keeps off mobile data, which the parent set anyway.

On the server: a day sent while measuring is off isn't kept, and a never-blocked app's own line
isn't kept even if a phone sends one (its bytes go with Android's). The parent page shows today
so far as the phone sent it. AI apps read it with Settings' "Mobile data" category, only each day
once it's over, never today so far, which would tell an AI app asking often which part of the
kid's day was off Wi-Fi (that's the Location category's to tell). The category starts on, like
screen time: it's the same kind of data (how much each app is used) with less in it (whole days
only, no hours of the day, no opens, no unlocks), far less than network activity (which names
the services the kid uses, so it starts off), and its point is the AI app's job here: finding the
apps that use the family's data plan, and suggesting Wi-Fi only. A family that turned any
category off before gets it off, marked new in Settings.

**Where this phone is.** A newly enrolled phone tries for a GPS reading every 30 minutes, day
and night, and sends it to the family's server. The server keeps scheduled readings for seven
days by default. The kid's Location card shows the schedule. Parents can view the saved
readings under **Location and help** without starting another check. Earlier enrollments keep their
existing settings. On **Location and help**, a parent can limit sharing to certain hours in
the phone's time zone, switch to manual checks, or turn off location.

- *On demand:* a parent can choose **Check now** to request one fix. A caregiver can check only
  with permission for that phone. An AI app needs the family's Location scope. The phone records
  the check for the kid, and a successful check shows a notification naming who asked.
- *Periodic:* also a fix every 15 to 120 minutes (the family's choice), only within the hours they
  set, sooner near the edge of a place they named; and "arrived" and "left" for those places,
  worked out on the phone (the places' names are on the kid's screen). No continuous tracking,
  no trail between fixes.
- *Lost mode* (any mode): a fix every 5 minutes until a parent ends it.
- Each fix is the time, the coordinates to 5 decimals (about 1 m), how close it is (accuracy),
  which provider answered ("gps", the phone's own receiver, by default; "fused", Android's
  combined provider, which on a Pixel is Google's service, only if the family chose it or allowed
  it as a fallback), why it was taken, and whether it came from an app that fakes locations.
- With it, whether Belay can use location and whether location is turned on, in the check-in.
- Coordinates go only to the family's server. The server keeps only what the rules asked for
  and drops the rest; the parent page shows the last fix, each check, and arrivals and
  departures. The server never sends them to a map or address service; a parent's "Open in a
  map" link is followed only by the parent's own browser.

**"I need help" and "Talk to my parent" (Phase 7).** The kid's own choice, from Belay's screen:

- "I need help": that the kid needs help, when, and what they write with it, if anything. Only if
  the kid taps "Share where this phone is, this once": one fix, in the help request, even with
  location off. Belay grants itself location for that one fix (and turns location on for it if it
  was off), then denies it again (and turns location back off) once Belay's screens are closed.
- "Talk to my parent": the kid's words. It changes no rule.
- When the kid changes what they wrote in a request that's still waiting, or takes one back.

**Calls (Phase 5).** Nothing until a parent turns calls on for the phone; then Belay is its phone
app. Call records only while a parent also turns on "Keep a record of calls" (`log`), each one:

- when, incoming or outgoing, how long, and what happened (answered, missed, refused, voicemail,
  or not placed because the rules didn't allow it) and why (not a contact, no caller ID, a quiet
  time, a number the kid may not call);
- the contact's id, or the number of someone who isn't a contact, so a parent can add or block
  them. Nothing for a caller with no caller ID;
- a caller whose caller ID the phone network says may be fake (it failed STIR/SHAKEN) is a
  stranger's call, whatever number it showed: recorded with that number, or with none when it
  showed 911, 988 or a private number (it says nothing about who called, and would read as the
  kid being in touch with one). An outgoing call is recorded with its contact or the number it
  reached; a call to a number the phone can't write in full (a short number like 211, or one
  dialed without its area code) is recorded with no number at all, and the phone keeps the
  digits dialed only in Belay's own recent calls. A number dialed without its area code that's
  the end of a private number counts as that private number, so it's never recorded.

Never what anyone says, and never a call with 911, an emergency number, 988 or one of the
family's private numbers, also when the kid dials a caller-ID code before it (`*67 988`): the
phone doesn't record those at all, and the server drops any record of one it gets (it also
treats 988's full number, 1-800-273-8255, as 988). Nor does the server
keep a record about a contact who has a private number, since a call with them may have been
with it. For 2 hours after the
kid calls 911 or 988 (or taps one of Belay's buttons to text them), every caller rings, so they
can call back; a call that rings only because of that is never sent either, since its record
would tell. "Please add this contact": the name the kid gives, the number and why. The contacts
themselves, and the private and blocked numbers, are the family's own choices, on the server and
in Belay's own storage on the phone (the blocked ones also on Android's own block list while
Belay is the phone app); Belay never writes them into Android's Contacts. While calls is on,
Belay reads Android's call log on the phone, and never keeps or sends what it reads there: to
notice a call to 911 or 988 made without Belay (which starts those 2 hours), and to show the kid
their calls with 911, 988 and the private numbers in Belay's recent calls, for as long as
Android's own log has them. The one exception is a restart: until the phone is first unlocked
after one, its own phone app takes every call, and afterwards Belay takes those calls from
Android's call log into its recent calls, and into the records while calls are recorded, by the
same rules as its own: never one with 911, 988, an emergency or a private number, and one in the
2 hours after the kid contacted 911 or 988 only on the phone.

**Texts (Phase 5).** Nothing until a parent turns texts on for the phone. Then Google Messages
stays the texting app, and Belay, which holds `READ_SMS` only while texts are on, reads new texts
on the phone from Android's own message store, with simple word rules: no cloud service, no AI,
and nothing from before texts went on. Texts sent as SMS or MMS are read on any phone. Chats (RCS)
reach Belay only if Google Messages takes its archival setting, which hasn't been checked on a
real phone yet. What it sends depends on the tier the parent chose:

- **Every tier:** how many texts the kid sent and got each day with each contact (by the
  contact's id) or each number that isn't a contact's, and when a number that isn't a contact's
  texts the kid for the first time, with that number. At tier 1 Belay doesn't read what texts say.
- **Tier 2,** the default: also each possible danger the rules find in a text: its kind, which
  way, with whom (a contact's id, or the number) and when. Never the words.
- **Tier 3:** also the one message where the rules found it, at most 280 characters around what
  they found. Never the rest of the conversation, and never a self-harm alert's message.
- **Self-harm alerts,** on unless the parent turns them off, at tiers 2 and 3: that a text the kid
  sent may be about hurting themselves, without its words. Either way, the kid sees 988's number on
  the phone at once.

Never read, counted or sent, decided by Belay's code on the phone before a text is read: texts
with 911, an emergency number, 988 (and its older number), a short number (like a crisis text
line's), a name or an email address, or one of the family's private numbers, and a group text with
any of them in it. The server drops any count or alert it gets that names one, or a private
number, or a contact who has one. Belay reads a text's words only on the phone and keeps none of
them there; its log on the phone has totals only (how many counts changed, how many alerts), never
a number, a name or a word.

**Not collected in Phase 1:** messages, calls, contacts, photos, files, browsing, searches,
location, what's on the screen, or how long apps are used. The phases since, all built, add some
of these, only as this page says and only while a parent has each on: how long apps are used
(Phase 3), the websites apps look up (Phase 3's network logging), location (Phase 4), calls and
possible dangers in texts (Phase 5, never conversations) and mobile data use (Phase 13). Each is
shown to the kid on the phone first, and location, calls, text alerts and network activity are
off by default for AI.

## When it's sent

- An app change: as soon as Belay notices it (it waits in an outbox while the phone is
  offline, and goes out in order when it's back).
- A check-in with the phone's status: every 2 hours, from the phone's background work (a step
  that only a call or the clock brought never sends one just because one is due, so when the
  phone last checked in doesn't show a call: sixth security review, G3); sooner when what it
  reports changes.
- The whole app list: once a day, after every restart, and right after the phone connects
  to the server.
- Changes Belay noticed before the phone was connected to a server are sent when it
  connects, and the phone's screen says so.
- Phase 3, with `measure` on: today's usage every 15 minutes or so while the phone is used
  (nothing while it isn't), each day once more when it's over, and yesterday and today again
  if the phone's clock moves. Where the limits stand goes with each check-in, and a check-in
  goes early when a limit runs out, a schedule starts or ends, or usage access changes.
- Phase 4: each fix and place event as soon as it's taken (it waits in the outbox while the phone
  is offline). When a parent turns location off, the ones not sent yet are dropped.
- Phase 7: a help or talk request at once; a shared fix as soon as Belay has it.
- Phase 5: each call record after the call, only while the phone's rules record calls; a contact
  request at once. When a parent turns recording or calls off, the phone drops the records it
  hasn't sent yet. Records the server gets while it doesn't record calls are dropped, and only
  counted.
- Phase 5's texts: counts and alerts within seconds of a text reaching Android's message store
  (they wait in the outbox, in a lane of their own, while the phone is offline). What waits goes
  as the policy allows then: nothing once texts are off, nothing about a number made private
  since, and below tier 3 an alert without its message. When a parent turns texts off, the phone
  drops what it hasn't sent; what the server gets while texts are off is dropped, and only
  counted.
- Phase 3, network logging: each day's list as soon as Android hands Belay a batch of lookups
  (every 90 minutes at most, sooner on a busy phone). When a parent turns it off, the phone drops
  the days it hasn't sent yet. Days the server gets while it's off are dropped, and only counted.
- Phase 13, while measuring mobile data: today so far after noon and after 6 PM, counted up to
  those times, and each day once more 2.5 hours after it ends; at most a week back after a phone
  was off. Only at a step something on the phone or the hourly check brought, never one a time
  passing or a call brought (so when a day goes says nothing of a call: the seventh review's M2).
  When a parent turns it off, the phone drops the days it hasn't sent yet. Days the server gets
  while it's off are dropped, and only counted.

The camera is used only to scan the enrollment QR code, only if the person scanning
allows it, and only while that screen is open. Camera frames are never stored or sent.

## Where it lives

- **On the phone:** Belay's own private storage: its app list, its recent changes (the
  last 300), the changes waiting to be sent (sent ones are kept 7 days), and its device
  token, encrypted with an AES key in Android Keystore. Phase 3 adds Belay's own count of
  screen time, for yesterday and today only (the minutes each app was on the screen, not what
  was on it), and the kid's self-serve minutes of the last 3 days; both are deleted when the
  family turns screen time off. A usage day that was sent is deleted from the phone at once.
  Phase 4 keeps no history of where the phone was: only the last fix (for the next one near a
  place's edge), whether it's inside each place, and what it still has to send; a fix or place
  event that was sent is deleted from the phone at once, and all of it goes when location is
  turned off. Phase 7's "What Belay told your parent" is the phone's own list of the checks it
  ran for the last 30 days (when, and the AI app's name if one was used; no coordinates).
  Phase 5 keeps Belay's own recent calls, the last 30 days (at most 500): when, which way, how
  long, what happened and why, and the contact or the number; never a call with 911, an
  emergency number, 988 or a private number. They're the kid's recent calls, kept whether or not
  calls are recorded, and deleted, with any records not sent yet, when calls is turned off; the
  kid can remove any of them (only the phone's copy: a record sent, or waiting to be, stays the
  parents'). When the kid last called 911 or 988 (or tapped a button to text them) is kept only
  for the 2 hours every caller rings, and never sent (after a restart, until Belay has read
  Android's call log for the calls from before the unlock: at the first step after the unlock,
  or, when a call that rang before it was still on then, at the first step after that call ends,
  which nothing brings at once for a call in the phone's own app (the hourly check does); if
  Android won't let Belay read its call log, until calls goes off or the phone restarts again:
  the sixth review's I9); a call to 911 from the lock screen before the
  phone's first unlock after a restart keeps only its time (each such call's, at most 20), in the
  part of the phone's storage Android opens at boot, until Belay's own storage opens and the
  call's 2 hours are over. Belay's log on the phone (readable only
  with USB debugging) says what it did with each call, never why: nothing in it tells a call or
  text with 911, 988 or a private number from any other. It does say when a screen lock began to
  wait for a call, its steps every minute while it waits, and when the screen locked, so it shows
  how long a call lasted, though not which call it was (the sixth review's I7). Phase 5's texts
  keep where Belay got to in Android's message store (message ids, and ones it couldn't see yet,
  for a day), the week's counts, the numbers that aren't contacts' and texted before (at most
  1,000, so a new one is noticed), how many alerts today, when the kid last saw 988's card, when
  Google Messages' last archival update came and since when Belay has waited for one (times only,
  for the check that Google Messages tells Belay about texts), and the counts and alerts not sent
  yet: never a text's words. All of it goes when texts are turned off.
  Network logging (Phase 3) keeps the
  counts of today and the two days before (which app looked up which name, how many times), and
  where Android's batches stand; all of it goes, with the days not sent yet, when a parent turns
  it off. Mobile data use (Phase 13) keeps only which days it sent; Android keeps its own
  accounting (90 days), as it does on every phone. The Wi-Fi-only apps are kept as Belay last
  gave them to Android.
- **On the family's server:** one SQLite database in `/data`, on a machine the family
  controls ([server.md](server.md)). Nothing goes to Belay's authors or anyone else. There
  are no analytics, telemetry, ads or crash-reporting SDKs, in the agent or the server.
- **On a server that hosts families** ([server.md](server.md#hosting-families)), if the family
  signed up on one: the same database, on its operator's machine, with other families' data in
  it. Belay keeps each family's apart, in its code and in the database's own checks, and the
  operator holds it all and can read it, as whoever runs a server can: the sign-up page says so,
  by name, before anyone signs up, and links the operator's privacy policy and terms. Signing up
  keeps nothing new: the family's first parent, as the setup page makes one (or as Sign in with
  Google does, below), and the family's own record, which has when it began, how (the setup
  link or sign-up) and whether the operator turned it off. The operator's `families` command
  shows that record and counts (parents, phones, caregivers, AI connections and rows): never a
  name or anything a family wrote.
- **In backups:** the server's own daily backups in `/data/backups` (the newest 14), and any
  copies the family makes ([server.md](server.md#backups)). A backup holds everything in the
  database. With a backup passphrase the family sets, they're encrypted (AES-256-GCM, a key
  made from the passphrase): a copy kept off the machine can't be read without it, so it's
  safe on its own. Unencrypted ones are as private as the server.

The phone only talks to the family's server. The server never sends family data in readable
form to anyone but the model of [Belay's chat](server.md#belays-chat), where whoever runs the
server turned the chat on, and makes only four kinds of outbound request:

- reading the public client metadata document of an allowlisted AI client (claude.ai's)
  when a parent connects it, with no family data in the request;
- from Phase 2, push notifications to a parent's own browser, if that parent turned them
  on. They're end-to-end encrypted (Web Push): the browser's push service (Google, Apple or
  Mozilla) carries them but can't read them. It only sees that a notification was sent.
  Notices about the server itself, and the daily summary a parent can turn on, carry only
  counts and kinds of problems ("2 things need you: a phone has been silent 14 hours, the
  last backup failed"): no phone's or app's name, and nothing the kid wrote. A help request's
  notice carries the kid's words, and an arrival's the place's name, encrypted like the rest;
  never coordinates. A sign-in's notice carries who signed in, the kind of browser and the time,
  never the address it came from; so does a new way in's (a Google account connected, a
  password, an AI app's name, a personal access token's name, notifications on a browser), never
  a Google account's address;
- only if the family turned on [Sign in with Google](server.md#sign-in-with-google), and only
  when a parent signs in with it: a request to Google's token endpoint to confirm the sign-in,
  carrying the one-time code Google gave the parent's browser, the family's own Google client and
  that sign-in's PKCE verifier, and nothing about the family. Google learns what any website's
  Sign in with Google tells it: which Google account signed in, when, and to which site (the
  family's server, which its client names); never anything about the kid, the phones, the rules
  or what Belay keeps. Belay keeps Google's id for the account, its email address and when it
  was connected: never a token, nor the name and picture Google's answer also carries;
- only if whoever runs the server turned on [Belay's chat](server.md#belays-chat), and only for
  a parent who accepted its card: each step of the chat's answers to that parent, a request
  through Vercel's AI Gateway to the chat's AI model (Anthropic's, run by Anthropic, Amazon
  Bedrock, Claude Platform on AWS or Google Vertex AI). It carries Belay's instructions with the
  parent's name, the conversation's recent messages with when each was sent, and what the chat
  looked up to answer: family data, no more than Settings' AI access lets any AI app read
  (location, calls and network are off unless a parent turns them on). This is the one place
  the server sends family data in readable form. Every request asks for zero data retention and
  no training on it, and the Gateway sends it only to a provider that agreed to both, or refuses
  it. Vercel says the Gateway keeps no prompts or answers, only each request's model, provider,
  token counts, cost and duration; the provider holds the start of a conversation's prompt in a
  cache for a few minutes, so the next step costs less.

Where the phone is never leaves the family's server either. The server describes a fix by the
family's own places, by itself, and calls no map, tile or address service. "Open in a map" is a
plain link on the parent page: only the parent's browser follows it, when the parent clicks,
and then the map site the family picked (OpenStreetMap by default, or Google Maps) sees those
coordinates, as it would if the parent typed them in.

From Phase 2, when a parent turns protection on, the phone uses a filtering DNS service so
adult sites don't load: CleanBrowsing Family by default (AdGuard Family, a host of your
own, or none are the alternatives). Filtering works by sending the phone's DNS lookups,
the names of the sites it opens, to that service. That's the one thing the phone itself
sends outside the family's server, and the parent page says so where you choose the filter.

## Who can see it

- **Parents,** on the parent page, with their own accounts. Each sign-in, a parent's or a
  caregiver's, is in the activity log with the kind of browser it was on, as the browser says
  ("Chrome on Android": a few of Belay's own words from its User-Agent, never the User-Agent
  itself), and goes to every parent's browsers at once, as a notice with who, that kind of
  browser and the time; so does each lasting way in a signed-in browser adds (a Google account,
  a password, an AI app, a personal access token, notifications on a browser). A parent's
  sessions keep that kind too, for the list of where they're
  signed in in Settings. The address a request comes from (its IP address) is used only for the
  server's rate limits (sign-in attempts, enrollment codes, AI apps' registrations and tokens), in
  its memory, and is never kept: not in the activity log, not in a session, not in a notice (the
  second bypass audit's B1). It would rarely tell a parent anything (at home, the kid's phone and
  the parents' devices share one), and it would say where each parent signs in from, for as long
  as the log is kept. Any parent can also download what the server keeps about the family as one
  file (Settings, **Download our family's data**): every phone's records, rules and settings, the
  stages, caregivers, AI apps' connections and the activity log, with that parent's own chat with
  Belay and no other parent's, and nothing that would let someone sign in, act as a phone or send
  notices to a browser ([server.md](server.md#a-familys-data-as-a-file) lists what's left out).
  Since a stolen session could take everything at once that way, each download is in the
  activity log with the kind of browser, and goes to every parent's browsers as a notice. A
  caregiver, an AI app or a phone can't download it.
- **AI apps a parent connects** (like Claude), through MCP, and only the categories the
  parents allow in Settings: apps, device status, (from Phase 2) requests, the kid's own
  words, and (from Phase 3) screen time, and the stage and agreement, all on by default (a
  category added in an upgrade starts off for a family that had turned one off, and Settings
  marks it new). **Location** (Phase 4) is the exception: off for every family until a parent
  turns it on; until then an AI app sees whether a phone shares where it is, never where. The
  server's own health (its backups, disk and clock) is open to them too; it holds no family
  data. What an AI app reads goes to its provider under that provider's terms.
  [mcp.md](mcp.md#what-reaches-the-ai-provider) lists exactly what that is. Every read is in
  the activity log, and every check of where the phone is, a parent's or an AI app's, is on
  the kid's phone too. The kid's own phone number (for "Call") is only on the parent page.
  **Calls** (Phase 5) are off for every family too, until a parent turns them on: call records
  and other people's numbers (contacts', blocked ones, and the one in a contact request) are
  about the kid's relationships, and about people who never agreed to Belay. Until then an AI
  app sees the call rules and the contacts' names, never who called or a number. Which numbers
  are private is never shown to an AI app, only how many. **Text alerts** (Phase 5) are off for
  every family too, until a parent turns them on: the possible dangers Belay's rules found in the
  kid's texts, by kind, with whom (a contact's name, or the number) and when, and at tier 3 the one
  message, as untrusted text. Never the counts, with it or without; without it, an AI app doesn't
  see whether a phone's texts are on. **Network activity** (Phase 3) is off
  for every family too, until a parent turns the "Network" category on: which websites and
  services apps look up says much about a kid. With it on, an AI app reads each day's apps and the
  names they looked up (as untrusted text), never more than the server keeps; the apps' own names
  only with the Apps category on too (without it, their package names, as the phone sent them).
  Which websites are private is never shown to an AI app, nor whether there are any, nor how many
  lookups were dropped (though one that read the network activity before a website was made
  private can see its entries go: above). **Mobile data use** (Phase 13) is on for AI apps by
  default, like screen time (above for why): each day's mobile data and Wi-Fi totals and each
  app's bytes, only once the day is over (never today so far: the seventh review's M3), the apps'
  own names only with the Apps category too. Which apps are Wi-Fi only is a rule, shown with the
  phone's rules (by name only with Apps); making one Wi-Fi only needs the Apps category, as
  blocking one does, since its answers name which apps the phone has (the seventh review's M1).
  What an AI app asks to change is held to the same categories: a proposal's words, as an AI app
  reads them, name nothing from a category a parent keeps from it, and never a private number or
  website, the emergency card's numbers or a caregiver; a change that would name such data is
  refused the same way whatever the data is; and a part about something it doesn't read is always
  proposed, never answered "it's like that already".
- **Caregivers a parent adds** (Phase 12: a grandparent for a weekend, a babysitter, a coach on
  a trip), on their own pages, only while their access lasts (at most 30 days, until a parent
  renews it), and only for the phones and the things a parent chose for each: whether a phone is
  online, when it was last heard from, its battery, whether it's paused and the schedule on now;
  the kid's "I need help" requests that the kid asked once their help on that phone began (the
  later of the phone being added to their access and help being turned on for them, when the
  kid's Help screen started naming them: never one from before, however late it arrives; the
  seventh review's H1), with the kid's words, where the phone was if the kid shared it, whether a
  parent has seen it, and the kid's number for "Call" if a parent set one (the kid's card for
  that caregiver says so), as a notice to their own browsers too; and, if a parent allows it, where the phone is
  at the moment they check, one fix per check. Nothing is collected for them: they see a small
  part of what the server already keeps, live. Never the apps, screen time, calls, network
  activity, earlier fixes or the places, lost mode, the activity log, settings, stages, the
  agreement or other caregivers. A help notice to a caregiver's browser carries what a parent's
  does (the phone's name and the kid's words), encrypted end to end. AI apps never see caregivers
  (one may end a caregiver's access early when a parent asks, and propose the rest, with answers
  that are the same whether or not a caregiver has the name).
- **Belay's chat**, only where whoever runs the server turned it on, and only for a parent who
  accepted its card: what that parent types, and what the chat looks up for them (what an AI app
  could read, no more), goes to the chat's model through Vercel's AI Gateway, which see it while
  they answer and are asked on every request to keep none of it (above). Its reads and changes
  are in the activity log, as "Belay chat, for" the parent, and anything but making a phone stricter
  (loosening a rule, collecting more, giving someone access, an answer to the kid, a setting) is a
  proposal a parent approves. What it may read is the parent page's alone. Each parent's
  conversations are theirs alone: the other parents (not even in a download of the family's data),
  caregivers, AI apps and the kid never see them (whoever runs the server can, as everything in the
  database).
- **Google**, only for a parent who signs in with Google: that their Google account signed in to
  the family's Belay, and when (above). The activity log says which Google account a parent
  connected or disconnected, and when, for every parent to see. An account a phone's Play Store
  uses never signs in.
- **Whoever runs the server:** on the family's own server, the family. On a server that hosts
  families, its operator: everything, by holding the machine and its backups (above). Belay gives
  them no page with a family's data and no AI connection to one; the commands that change a
  family's Belay, and a password they set for a parent, are in the family's activity log, as
  the server's, though a command that only reads (`status`) isn't. Other families see nothing of
  yours.

## What the kid sees (Phase 2)

- When a new app waits: a quiet notification naming it, and on Belay's screen a "Why I want
  it" box.
- Every answer, with the parent's note, who answered and when.
- While the phone is paused: the parent's note and until when.
- Which apps are blocked, and "This phone's rules": only the locks Belay actually applied,
  each with why, and that calling or texting 911 and 988 always works. With the accounts Play
  may use set, "The Play Store is set to use only the Google accounts your parent chose", never
  the accounts themselves: the server keeps their email addresses for the phone's policy, and AI
  apps see only how many.

## What the kid sees (Phases 6 and 10)

- **Updates:** Android's own "Updated by your admin" notice, and Belay's: "Belay was updated
  to version … by your parent." Under About Belay, how an update the parent chose is going.
  Belay never asks the kid to confirm one, and installs nothing but Belay itself.
- **The recovery key:** a "Recovery" screen under About Belay, for the parent: "For your
  parent, if Belay's server is gone. It opens repair access for 24 hours." It sends nothing
  and stores nothing typed there: the key is checked on the phone against the check the
  server sent (never the key itself), and only the count of wrong tries and the last use are
  kept. While the key's repair access is open, "This phone's rules" say so.
- **Commands:** before Belay removes another user or profile, the kid sees: "Your parent is
  removing Android's own Parental Controls from this phone, because Belay does that job."
  Only a parent can ask for that, or for an update (on the parent page or the server's
  command line), never an AI app.

## What the kid sees (Phase 3)

- **What your parent can see** gains "How long you use apps" the moment a parent turns
  measuring on (or "Whether your time limits are used up" while screen time only keeps the
  limits), generated from the collectors that are on, and loses it when it's off.
- **Today:** the time left for each limit ("20 minutes left today for Games"), the schedule on
  now ("School time until 3:00 PM"), every schedule with its days, "Ask for more time" (15, 30
  or 60 minutes, and why if they want to say) with the parent's answer, self-serve minutes when
  the family allows them, and that the phone app, the texting app, Belay, 911 and 988 always
  work. If usage access is off: why apps with a limit are paused, and "Turn usage access back
  on".
- **Notifications:** a warning before a limit runs out or a schedule starts, "Time's up for
  Games today. It comes back tomorrow at 12:00 AM." with "Ask for more time", bedtime with what
  still works ("You can still call and text your parents, 911 and 988."), and Belay can't
  count.
- **Your stage** and what the next one changes (in Belay's words from the two sets of rules, or
  the family's), and how to get there; **your family agreement**, in full, with "I agree" and
  "I want to talk about it".
- **What your parent can see** gains "Which websites and services apps look up, per day" the
  moment a parent turns network logging on ("The names of the websites and online services each
  app looks up, like example.com, and how many times a day. Not the pages, messages, searches or
  anything you type." and that the always-on apps and 988's websites are never noted; while the
  family has private websites, also "Never the other websites your parent made private. Belay
  doesn't name them here, so no one who sees this screen can tell which they are. Ask your parent
  if you want to know."), and loses it when it's off. Android shows its own notice too, at most twice ("Your organization manages
  this device and may monitor network traffic"), and Belay's list explains that "your
  organization" means the parent, through Belay.

## What the kid sees (Phase 13)

- **What your parent can see** gains "How much mobile data apps use" the moment a parent turns
  measuring on ("How much mobile data each app uses each day, like 120 MB"; the day's Wi-Fi total,
  all apps together; "Today's so far at noon and at 6 PM, then the whole day once it's over, never
  hour by hour"; that the phone app, texting and Android's own parts are counted together, not
  one by one, with what devices use through the phone's hotspot; and "Not which websites or
  Wi-Fi networks, and nothing you send or get"), and loses it when it's off. With the Mobile data
  category on for AI apps, it says the parent's AI app reads it only each day once it's over,
  never today's so far.
- **This phone's rules** gains "Some apps work only on Wi-Fi" while Android keeps an app off
  mobile data for Belay, naming them, with what it means: they act offline on mobile data, may
  not work on some Wi-Fi like another phone's hotspot, and this never stops calls or texts: calls
  and texts to 911 and 988 always work (a Wi-Fi-only browser stops 988's web chat on mobile data,
  so the words say calls and texts: the seventh review's J4). A Wi-Fi only card lists each app,
  "Wi-Fi only: your parent chose this".
  Only what Android restricts now: an app the policy lists that isn't installed, or that Belay
  can't restrict, isn't listed. Off belay's "Belay blocks nothing now" waits until no app is
  Wi-Fi only.

## What the kid sees (Phase 4)

- **What your parent can see** gains "Where this phone is" the moment location is on, with the
  mode in plain words (and the interval, hours and place names), and loses it when it's off.
- **The Location card:** "Your parent can check where this phone is. You get a notification every
  time they do.", or "Belay shares where this phone is every 30 minutes, between 7:00 AM and 9:00
  PM.", the places' names, whether location is locked on ("Location is locked on. Your parent
  decides this."), how many checks in the last 30 days, and what Android's own "your organization
  allows Belay to access your location" means ("your parent, through Belay").
- **A notification for every check:** "Your parent checked where this phone is (8:15 PM).", or
  "…, using Claude." when a parent asked their AI app; an ongoing one in lost mode ("This phone is
  in lost mode. Your parent can see where it is every 5 minutes until they turn lost mode off.");
  and periodic mode in the managed notice ("Shares where this phone is every 30 minutes, 7:00 AM
  to 9:00 PM."). Android adds its own: the location icon while GPS is used, "Belay has location
  access" when it's granted, and "Apps can access your location" when Belay turns location on.
- In lost mode, the parent's message on the lock screen.

## What the kid sees (Phase 7)

- **Home:** the phone's state in one line ("Everything's normal", "Bedtime until 7:00 AM",
  "Paused by your parent until 5:30 PM"), what works now (always ending with "You can always call
  or text 911 and 988."), "I need help", and the emergency card.
- **The emergency card**, also while the phone is paused: 911 and 988 (call or text), the numbers
  the parents put on it, and Android's own emergency information. Belay opens the phone app or the
  texting app with the number filled in; it doesn't place calls or send texts itself, and it
  doesn't see them.
- **"I need help":** one tap sends it. The confirmation always says "If you're in danger right
  now, call 911." with a button, and "988: call or text for crisis support, any time. It's free
  and private." Then "Your parent saw this at 4:05 PM." once a parent marks it seen.
- **My requests:** every request with the answer, the parent's note and who answered; one that's
  still waiting can be changed or taken back.
- **What your parent can see:** each kind of data, where it goes ("your parent's Belay server at …,
  and nowhere else"), and for each one the parents' AI app may read, "Your parent's AI app can read
  this." (the policy's `ai_reads`, which follows Settings' "What AI apps may read"). Then what the
  AI app can always read, with every category off too: the phone's name, how it's doing, its
  problems and last check-in, the rules, and how the last screen lock went ([mcp.md](mcp.md)'s
  "Always included", in plain words; the sixth security review's G4), and "Your parent hasn't let
  their AI app read anything else here." when no category is on. Then that the same goes for
  [Belay's chat](server.md#belays-chat), if a parent turns it on: it reads what their AI app can,
  and Belay sends it only to AI that keeps none of it and doesn't learn from it.
- **What Belay told your parent:** every check of the last 30 days, each lost mode, and each fix
  the kid shared, from the phone's own record, so none is left out.

## What the kid sees (Phase 5)

- **Belay as the phone app** once a parent turns calls on: a dial pad, the contacts the parents
  approved, recent calls, and Belay's own screens for a call that rings and a call going on, with
  two buttons that are always there: "Emergency (911)", and "988: Call or text for crisis
  support", which says that 988 is free and private and that Belay never tells anyone the kid
  called or texted.
- **Who can call them and whom they can call**, in plain words from the policy's rules and
  contacts ("Calls from other numbers don't ring.", "911 and 988 always work. For 2 hours after
  you call 911 or 988, anyone can call you back."), and "Ask to add a contact" (a name, the number
  and why), with the parent's answer under My requests.
- **What your parent can see** gains "Your calls" only while calls are recorded: who they call and
  who calls them, when, and for how long; not what anyone says; never 911 or 988. It loses it when
  recording stops. "How the phone and Belay are doing" adds whether Belay is the phone's calling
  app.
- A call the rules refused never rings; Belay's recent calls say why ("Missed: number not in your
  contacts"). Calls with 911, 988 and the private numbers show there, marked "only on this phone",
  only while the phone's own call history has them. A caller whose number the phone network
  couldn't confirm says "The phone network couldn't confirm this number. It may be fake." Every
  call has Remove, which takes it off Belay's list on this phone; while calls are recorded, the
  screen says the parent's list stays as it is.
- When Belay isn't the phone's calling app (it broke, or Android refused), its screen says so:
  "calls go through the phone's own app. Your parent can see this."
- **Texts,** once a parent turns them on: the notice that the phone is managed adds "Belay reads
  new texts on this phone for possible dangers, as your parent chose." (at tier 1, "Belay counts
  who you text, as your parent chose. It doesn't read your texts."). **What your parent can see**
  gains "Possible dangers in texts" (at tier 1, "Who you text"), in the words the parent page shows
  word for word: what's counted, what's read and sent, whether a self-harm alert goes to the
  parent, and "Texts with 988 are never read. Neither are texts with 911 and other emergency
  numbers, short numbers (like a crisis text line's), or the numbers your parent made private." It
  loses it the moment texts go off.
- **988, at once:** when a text the kid sends may be about hurting themselves, a notification, "988
  is here for you" (call or text 988, free and private, with a Call 988 button; its words stay off
  the lock screen), at most once an hour, and a card on Home for a day that says why it's there and
  whether Belay told the parent ("but not what your text said"). It never waits for a parent.
- **What Belay told your parent** lists each text alert Belay sent, by kind, from the phone's own
  record: "Belay told your parent about a possible danger in a text: a possible scam, like gift
  cards, codes or a prize. Not what the text said.", or that it sent the one message too, never
  the rest of the conversation.
- Google Messages may tell the kid that their messages are archived: that's Belay, which keeps no
  copy of the conversations.
- Debug builds only, for the Pixel test of Google Messages' archival hook (T8, an adb switch,
  refused while texts are on): while it's on, an hour
  unless asked, the managed notice says "Belay is testing whether it can tell when a text comes or
  goes. It counts them and never reads them.", and What your parent can see lists "A test about
  texts". It keeps, on the phone only, when Google Messages told Belay of a message event (or any
  app: Android doesn't say which), the names of what came with it and, for one message's URI, how
  many rows Android's message store has for it, counted from the row's id alone: never a message's
  text, sender, recipient or anything else in it, and nothing is sent. Release builds have none of
  it.

These are the phone's words and screens ([protocol.md](protocol.md), "Calls rules"); the server
sends the rules and contacts they're built from, and nothing else about calls.

## What the kid sees (Phase 11)

- **My stage** lists the last stage, Off belay, at the end from the first day, with the family's
  words for when it comes ("Last stage: Off belay. When you turn 16"), and what it means: after
  it, the parent can hand the phone over, and it's simply the kid's. On a phone with no stage it
  shows once the family has written those words.
- **On Off belay:** "Belay isn't blocking any apps or websites on this phone any more.", only when
  that's so: nothing held back, paused, filtered or limited, and nothing kept from installing.
  Settings still locked are listed under "This phone's rules".
- **When a parent stops collecting** screen time, location, calls or texts, "What your parent can see"
  loses it at once (it follows the policy). The app list and the kid's requests stay listed: the phone keeps
  sending them while Belay is on it.
- **The hand-over,** first on Home: "This phone is becoming yours. Your parent is handing this phone
  over to you.", who started it and when, then: back up photos and anything else to your own
  account; remove your parent's Google account; then Settings > System > Reset options > Erase all
  data. "After the reset, this phone is yours. Belay won't be on it."

## What the kid sees (Phase 12)

Every caregiver with access to the phone is on it, from the policy (there's no hidden one), until
their access ends, by the phone's own clock:

- **What your parent can see** gains "Caregivers your parent added": each one by name, until when,
  what they can see and do ("Can see whether this phone is online and when it last connected, its
  battery, and whether it's paused or on a schedule", "Can pause this phone, or pause it and lock
  the screen, for up to 4 hours at a time. Only your parent can end a pause early.", "Gets your "I
  need help" requests, with what you write, and where this phone is if you share it", with "and
  your phone number, to call you back" when a parent set the kid's number (the seventh review's
  J1), "Can check where this phone is right now. You get a notification every time."), and what
  they can't: your apps, your screen time, your calls, the websites apps look up, where this phone
  has been, more time or letting an app through. Each name as the parent wrote it, without
  control or format characters (the seventh review's J5).
- **Home:** "Your parent gave Grandma some access to this phone until Sunday at 6:00 PM.", one line
  each, with a button to that card.
- **Help:** "Grandma gets your help requests too, with what you write, and where this phone is if
  you share it." They get only what the kid asks from then on (the seventh review's H1).
- **A caregiver's pause** reads "Paused by Grandma until 5:30 PM" on Home, the pause banner (which
  adds "Only your parent can end it early.") and the pause notice, and in the words for paused
  apps. **A caregiver's lock** posts "Grandma locked the screen (8:15 PM).", or during a call
  that it locks about 2 minutes after the call ends, whoever's pause it came with: under a
  parent's longer pause, which stays the parent's, it's what names them (the seventh review's
  H2). **A caregiver's check** reads "Grandma checked where this phone is (8:15 PM)." in its
  notice and in "What Belay told your parent".

## What the kid sees

- A notification that never goes away: "This phone is managed by your parent".
- In the Belay app: that the phone is managed, the list of what the parent can see (above,
  in plain words), whether it's connected to the family's server, and when it last sent
  its app list.
- Nothing is collected in secret, and there is no hidden mode.

## How long it's kept

Until a parent deletes it. Deleting a disconnected phone on its page deletes everything
recorded about it: its apps, changes and reviews, from Phase 3 its screen time, rules,
requests and agreement, from Phase 4 where it was and its places, from Phase 5 its contacts,
private and blocked numbers, call records, text alerts and text counts, and from Phase 11 its
hand-over. One kind at a
time, a parent can also stop collecting it and delete it sooner (below). **Delete our family's
Belay**, at the end of Settings, deletes everything the server keeps about the family at once,
for every parent: every phone's records, the parents' accounts, caregivers, AI apps'
connections, stages, settings and the activity log (each phone keeps the last rules it got
until it's reset, so the page says to hand the phones over first). The server's daily
backups still hold it until they age out, 14 days
later, as do any copies the family made, and, on a server that hosts families, any its operator
made (their privacy policy says for how long). Expired sessions (with the kind of browser each was
signed in on), codes and tokens are deleted automatically. The activity log (who did what: parents, AI apps and what they read, the phones)
is kept so parents can see what happened, 400 days by default (the family chooses 30 to 3,650 in
Settings; never less than a month, so what one parent did doesn't vanish before the other could
see it, and changing it is in the log too); then the hourly clean-up deletes older entries, a
deleted phone's too. So that no phone can
fill the server, a phone's app changes are kept up to the newest 20,000, the apps that aren't on
it any more up to the 2,000 removed last (one a parent decided on or reviewed always stays, with
its decisions and reviews), and the record of its app lists up to the newest 1,000: years of an
ordinary phone's changes ([server.md](server.md#what-a-phone-can-make-the-server-keep)).

Screen time (Phase 3) doesn't wait for a parent: the server keeps each day 13 months by
default (the family chooses 1 to 36 in Settings), then deletes it, with the extra time given
that day. Turning measuring off stops new days; the ones kept stay until they age out.

Where the phone was (Phase 4) doesn't wait either, and is kept much less: fixes shared on a
schedule 7 days, a parent's checks 30 days, arrivals and departures 90 days, lost-mode fixes
until 7 days after lost mode ends (the family chooses each in Settings, within limits), then
deleted by the hourly clean-up ([server.md](server.md) has the details). The one fix a kid
shares with "I need help" is kept with that request, which stays until the phone is deleted.
Turning location off stops new fixes; the ones kept stay until they age out.

The kid's other requests stay while they wait for a parent. Once they wait for no one any more
(answered, withdrawn, or asked again), the server keeps them a year after they last changed, and
at most the newest 1,000 per phone; then the hourly clean-up deletes them.
The AI scope "location" is off by default: while it's off, AI apps see that a phone has location
on, never a fix or a place event.

Call records (Phase 5) are kept 90 days by default (the family chooses 1 to 365 in Settings),
then deleted by the hourly clean-up; a record counts from its own time, or from when it arrived
if the phone's clock was ahead. Making a number private deletes the records already kept of it,
and of the contact who has it (records about a contact name the contact, not the number); so
does giving a contact a number that's private.
Turning recording or calls off stops new records; the ones kept stay until they age out.
Contacts, private and blocked numbers stay until a parent removes them, or deletes the phone.
The AI scope "calls" is off by default for every family.

Text alerts (Phase 5) are kept a year, and text counts 90 days, then deleted by the hourly
clean-up. "This was a mistake" deletes an alert's message at once, keeping that it was a mistake.
Making a number private deletes what was kept about its texts, and about the texts of a contact
who has it. Turning texts off stops new ones; the ones kept stay until they age out. The AI scope
"text_alerts" is off by default for every family.

Sign in with Google: a parent's connected Google account (Google's id for it, its email address,
and when it was connected) stays until they disconnect it, or their account is removed. A
sign-in with Google under way is kept as hashes only, for 10 minutes at most.

Belay's chat: each parent's conversations (what they typed, and the chat's answers with their
cards) are kept 90 days, then deleted by the hourly clean-up; the parent can delete them sooner,
in the chat or in Settings, and removing the parent or deleting the family deletes them too.
Never what the chat looked up: it reads the family's data again when it needs it. What each
message cost (the model, the token counts and the money, never its words) is kept 90 days too,
for the budgets, even after its conversation is deleted. That a parent accepted the chat's card,
and which version, stays with their account. The server keeps one total a month of what the chat
cost, every family's together, with nothing about any family in it.

Caregivers (Phase 12): a caregiver's account (their name, the parent's choices, their username and
password hash, when they joined and last signed in) stays until a parent removes it; one whose
access ended stays listed so a parent can give access again. Their sessions last 7 days and never
past their access, and their browsers (for notices) and an unused link go when access ends. The
activity log keeps what each caregiver did, under their name, as long as it keeps everything else.

Network activity (Phase 3) is kept 30 days by default (the family chooses 1 to 90 in Settings),
then deleted by the hourly clean-up. Turning network logging off stops new days; the ones kept
stay until they age out (the phone page says how many). The private websites stay until a parent
removes them, or deletes the phone. The AI scope "network" is off by default for every family.

Mobile data use (Phase 13) is kept 90 days by default, three billing cycles (the family chooses 1
to 400 in Settings), then deleted by the hourly clean-up. Turning measuring off stops new days;
the ones kept stay until they age out (the Mobile data page says how many). The Wi-Fi-only apps
stay until a parent takes them off, or deletes the phone. The AI scope "mobile_data" is on by
default (above).

**Stopping collecting (Phase 11).** A parent can stop one kind of data for a phone, on its page,
at any time, and the server deletes what it keeps of it at once, after a confirmation that lists
exactly what goes (counted then: if more arrives before the parent confirms, the list is shown
again). It's in the activity log, with what went. Only a parent does it: an AI app may propose it,
and the parent approving it sees the same list of what goes.

- **Screen time:** measuring turns off, and every usage day goes (minutes per app, opens, the hours
  the phone was used, unlocks). While the phone still has time limits, its check-ins still say
  whether each one is used up; Off belay has none.
- **Where the phone is:** location turns off, with lost mode and keeping location on (Belay gives
  up the permission), and every fix goes, the ones shared with help requests too, with arrivals and
  departures, the family's places, and the record of each check.
- **Calls (Phase 5):** recording calls turns off, and every call record goes (who called whom,
  when, for how long, and what happened). Calls stay on with their rules if they were, and the
  contacts and the private and blocked numbers stay: they're the phone's rules.
- **Texts (Phase 5):** texts turn off (Belay stops reading texts on the phone and gives up
  permission to read them, deleting what it kept about them), and every text alert and day of
  counts goes. Google Messages stays the texting app: texting works as it did.
- **Websites and services apps look up (Phase 3):** network logging turns off (the phone turns
  Android's off and deletes what it counted), and every day of network activity goes. The private
  websites stay: they're the phone's rules.
- **Mobile data use (Phase 13):** measuring turns off, and every day of mobile data use goes. The
  Wi-Fi-only apps stay: they're the phone's rules, and collect nothing.
- **Apps:** every app change, every review and its notes, the apps that aren't on the phone any
  more (but one a parent blocked or allowed, which its decision names), and the record of the app
  lists the phone sent. The phone keeps sending its app list and changes while Belay is on it (its
  rules work from them), so the apps on it now, and new changes, are still kept.
- **Requests:** what the kid wrote in every request (the name they gave a contact they asked for
  too), the parents' notes on their answers, where the phone was in a help request, and requests
  from more than 60 days ago. A request of the last 60
  days keeps a bare record (that it was asked, for which app or what, and the answer), because
  the kid's phone keeps its own list that long and would otherwise show it as waiting again.
  Requests still waiting for a parent, and help requests no parent has seen, stay as they are. The
  kid can always ask: new requests, "I need help" first, still arrive.

The daily backups still hold what went until they age out (the newest 14 are kept). Handing a
phone over deletes nothing by itself: once the phone is reset, a parent disconnects it and deletes
everything about it, as for any phone.

## Respecting the kid

Some apps are private for good reasons: health, identity, crisis support. Belay's
instructions to AI apps say not to speculate about the kid from their app choices: describe
what an app does and its risks, not what it says about the kid. Belay's chat follows them too,
and its own instructions say never to score, diagnose or label the kid, guess at their state of
mind, or guess why they asked for help. Emergency numbers (911 and
988) always work, in every phase.
