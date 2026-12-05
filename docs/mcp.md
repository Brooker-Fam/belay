# Using Belay from Claude (MCP)

Belay's main parent interface is an MCP server at `https://<your server>/mcp`. Claude, or
any MCP client, can then answer questions like "what did Sam install this week, and is it
OK?" from what the family's server knows. The parent page is the fallback.

The AI can read, mark apps reviewed, and **tighten** a phone's rules directly: block an app,
pause or lock the phone, tighten its screen time (a lower limit, a longer bedtime; a schedule
that locks the screen is a proposal) or its calls, block a number or a website, make an app
Wi-Fi only, make new apps wait for a parent again, lock a setting, or end a caregiver's access
early. The phone gets it within seconds if it's online. **Anything else** is only a proposal:
it waits on the parent page's Proposals page until a parent approves it. That's anything that
loosens (allowing or unblocking an app, resuming a paused phone, lifting a lock, turning off the
web filter, letting new apps run without asking, a higher limit or a shorter schedule, moving
the phone to another stage), anything that collects more (texts, location, recording calls,
network logging, measuring), anything that gives someone access (a caregiver, a number on the
emergency card), an answer to the kid, and a phone's or the family's settings. Nothing loosens
without a parent. Some things are a parent's alone, on the parent page, not even as a proposal:
which data AI apps may read, accounts and sign-in, a caregiver's new link, a phone's factory
reset and debugging locks, reset protection, the recovery key, maintenance mode, protection in
one step, removing other users, updating Belay, Off belay (the last stage) and the hand-over,
adding, disconnecting or deleting a phone, notifications, the family's download and deleting
the family. For those, `open_parent_page` gives the way there
([below](#every-action-on-the-parent-page-from-the-chat)). The AI never sees caregivers, and
where the phone is stays hidden from it until a parent turns on the Location category in
Settings.

Where whoever runs the server turned it on, [Belay's chat](server.md#belays-chat) on the parent
pages uses these same tools, under the same rules and the same categories, as one more AI app
named "Belay chat": what it reads goes to its model through Vercel's AI Gateway, not to your own
AI app's provider. There, the tools for the rest of the parent page come by area, as the chat
asks for them, and `open_parent_page` is a button under its answer
([below](#every-action-on-the-parent-page-from-the-chat)).

## Connect Claude (web, desktop and mobile)

1. In Claude, open Settings → Connectors and add a custom connector with the URL
   `https://belay.example.org/mcp` (your server's name).
2. Claude opens Belay's sign-in page. Sign in with your parent account, or with Google if your
   family turned [Sign in with Google](server.md#sign-in-with-google) on (Google sends you back
   to this same request). Like every sign-in, it sends every parent a notice at once ("… signed
   in on Chrome on a Mac to connect an AI app"), so a connection made with your password by
   someone else shows up ([server.md](server.md#notifications)).
3. The consent screen names the app (Claude, at claude.ai) and what it may read. Choose
   Connect. Once Claude has its token, every parent gets a notice that you connected it, as for
   every lasting way in: a connection made in a browser you'd left signed in shows up too.

The connector then works in Claude on the web, the desktop app and the phone app. Each
parent connects with their own account, and the activity log shows which parent's
connection did what.

Belay accepts Claude's Client ID Metadata Document (it checks the document Claude
publishes at claude.ai) and Dynamic Client Registration as a fallback. It only ever sends
the parent back to Claude's callback, or to an app on the parent's own computer.

## Connect Claude Code

```bash
claude mcp add --transport http belay https://belay.example.org/mcp
```

Then run `/mcp` in Claude Code to sign in: it opens Belay's sign-in page in your browser
and gets the result on a local port.

Or make a personal access token in Settings → AI access (it's shown once) and pass it as
a header:

```bash
claude mcp add --transport http belay https://belay.example.org/mcp \
  --header "Authorization: Bearer belay_pat_…"
```

## Other MCP clients

Any client that speaks Streamable HTTP and OAuth 2.1 with PKCE works if it returns to a
loopback address (an app on your computer). For a hosted client with its own callback URL,
add that exact URL to `BELAY_EXTRA_REDIRECT_URIS` on the server (docs/server.md); those
connections get no refresh token and last 24 hours. Or use a personal access token.

## Disconnecting

Settings → AI access lists every connected app and token, with when each was last used.
Disconnect or Revoke ends it at once: its tokens stop working on the next request.

## What reaches the AI provider

Whatever a tool returns goes to the AI app's provider (Anthropic, for Claude), under that
provider's terms. Settings → Family → "What AI apps may read" turns each category off:

- **Apps:** each app's name, package name, version, install and update dates, where it
  came from (Play Store, sideloaded, …), which sensitive permissions it holds (camera,
  microphone, location, contacts, texts, call history, photos, nearby devices, notification
  access, accessibility, device admin, protected system settings), app changes over time,
  and the family's reviews and notes.
- **Device status:** model, Android version and security patch, battery, storage, last
  restart, and Belay's own health on the phone (device owner, permissions, battery
  exemption), the update of Belay a parent offered and how it's going, whether Belay's
  signing certificate changed, how many other users or profiles are on the phone, and the
  user restrictions in force that Belay didn't set.
- **Requests:** what the kid asks for from Belay's screen (which app, or how many more
  minutes for which limit), and why, in their own words, with each answer and the parent's
  note; from Phase 7, "I need help" (what they wrote, whether a parent has seen it, and
  whether they shared where the phone was) and "Talk to my parent". On by default.
- **Screen time** (Phase 3): how long each app was used each day (minutes and how often it
  was opened), the screen minutes in each hour, unlocks, the times Belay couldn't count and
  why, and where each limit stands today (time left, used up, on extra time). Only what the
  phone sent while a parent had measuring on; calls and texting are never counted per app.
- **Stage and agreement** (Phase 3): the phone's stage, what the next one changes and how to
  get there, the family agreement, and the kid's answers to it ("I agree", or wanting to talk
  about it, and why).
- **Location** (Phase 4), **off until a parent turns it on**: each fix the server keeps (when,
  how accurate, its coordinates, and where it is by the family's places, their names
  included), arrivals and departures, the fix the kid shared with a help request, and checking
  where the phone is now (`locate_now`).
- **Calls** (Phase 5), **off until a parent turns it on**: each call the server keeps (when,
  incoming or outgoing, what happened and why, how long, and the contact, or the number of
  someone who isn't one), the contacts' numbers, the blocked numbers, and the number in the
  kid's request to add a contact. Never what was said, and never calls with 911, 988, an
  emergency number or a private number, or with a contact who has a private number: Belay
  doesn't record those. Without it, `change_calls`
  takes no phone numbers at all (none to block or unblock, no contact's), and answers every
  change that names one the same way, since its answer about a guessed number would say whose
  it is; proposals waiting name no number or contact.
- **Text alerts** (Phase 5's texts), **off until a parent turns it on**: each alert the server
  keeps, the possible dangers Belay's simple rules found in the kid's texts on the phone: its
  kind, sent or received, with whom (a contact's name, or the number of someone who isn't one)
  and when, whether a parent marked it a mistake, and, at the tier a parent chose, the one message
  where the rules found it (at most 280 characters, under `untrusted`). Only while a parent has
  texts on; never a conversation, never the counts of who the kid texts, and never texts with 911,
  988, an emergency, short or private number: Belay doesn't read those. Without it, no tool says
  whether a phone's texts are on, and `change_texts` refuses before it looks.
- **Network** (Phase 3), **off until a parent turns it on**: for each day the server keeps, each
  app and the websites and online services it looked up, by name (`example.com`), with how many
  times. Only while a parent has network logging on for the phone; never pages, messages,
  searches or anything typed, never the always-on apps' lookups (the phone app, texting), and
  never 988's websites or the phone's private websites: Belay doesn't keep those. Which websites
  are private, and whether a phone has any, an AI app never sees, with this category or without:
  no tool reads or counts them, a proposal to make one private or not (`change_web_filter`, with
  this category) gets the same answer whatever the phone has, and what it reads of a phone is the
  same whether its private websites' lookups were dropped or never made. Only an AI app that read
  the phone's activity before a website was made private can tell, by its entries gone from the
  days it read (the fifth security review's F4: deleting them shows); `get_policy`'s version
  moves with any change to the phone's rules, this one too (F5, kept: threat-model.md). The apps'
  names need the Apps category too: without it, each app is the package name the phone sent.
- **Mobile data** (Phase 13), on by default, like screen time: for each day the server keeps, the
  phone's mobile data and Wi-Fi totals and each app's bytes on mobile data, with Android, calls
  and texting together on one line (never one by one), apps removed since, and other devices
  through the phone's hotspot. Only while a parent measures it; never which websites or Wi-Fi
  networks, or when in the day. The apps' names need the Apps category too. Which apps are Wi-Fi
  only is one of the phone's rules: `get_policy` counts them, and names them with the Apps
  category.

Each category but Location, Calls, Text alerts and Network is on by default. One that a new
version of Belay adds starts off for a family that had turned any category off, and Settings marks
it "new" until a parent saves. Location, Calls, Text alerts and Network start off for every
family: they're about where the kid is, about other people (friends' numbers and words), about
what the kid texts, and about which websites and services the kid's apps use. The kid's phone shows which categories the AI app
may read (the policy's `ai_reads`), under "What your parent can see".

**Always included**, with every category off too. The kid's phone lists these in plain words under
"What your parent can see" (core's `AiAlways`, the sixth security review's G4: it used to say the
AI app could read none of it; `AiAlwaysTest` holds this list to the phone's, and
`sixth-review.test.ts` holds what the tools return with every category off to it, the write
tools' answers too since the seventh review's M1, and checks that a write tool taking an app
refuses in a category's words, the same for any app, `change_screen_time` with apps too since the
eighth review's K2, and that no answer names an app the phone reported):

- **The phone:** the phones' names, their status and problems ("silent for 14 hours", "the phone
  hasn't applied the rules changed 4 hours ago", or, first, that someone may be getting around
  Belay when the phone reports Android's own Parental Controls, another profile, a proxy on its
  network or wireless debugging; and the phone's own words, like how long it stayed locked after
  a restart, or, from Phase 3's network logging, that Android paused it: never what apps looked
  up), and when they last checked in.
- **Its rules:** protection, pause and its note, the locked settings, the web filter, Chrome's
  settings, maintenance mode, whether reset protection is set, whether the phone has a recovery
  key and when one was last used, and proposals waiting for a parent.
- **Screen time's rules** (Phase 3): measuring, limits, schedules, exempt apps, self-serve, extra
  time given today, and the last "lock now" and how it went.
- **Location's** (Phase 4): whether it shares where it is (off, on demand, or how often), and
  whether it's in lost mode: never where it is.
- **Calls'** (Phase 5): whether calls are on and the call rules, and the contacts' names, whether
  each may call and text (texts isn't enforced: Google Messages is the texting app) and whether
  they're a parent, and how many
  blocked and private numbers there are: never who called, a number (not even in a proposal
  waiting, which names no contact either), or which numbers are private.

Blocked and
waiting apps are listed only with the Apps category, and so are the apps under each screen-time
rule (a limit's, a schedule's that stay open, the exempt ones): without it, `get_rules` only
counts them, and so do the sentences about the next stage and proposals waiting, and what
`change_screen_time` says it changed. A package name says which app is on the phone as plainly
as its name does, so neither shows; how many apps a rule covers says how the rules are shaped,
not which apps. The names of limits and schedules show as the kid sees them: the family's, or
the one Belay gave a limit after its apps when it was made (a parent can rename it). Without
the Apps category, `change_screen_time` takes no apps: a change that names one (under a limit,
other than `["*"]`, exempt, or left open during a schedule), or renames a limit on some apps, gets
`block_app`'s refusal, the same whatever the apps. So a name Belay gave after apps is a parent's
limit's, or one an AI app made while the category was on (the eighth review's K2: a limit an AI
app added was named after the apps it listed, as the phone names them, which told it the names of
apps the phone has or had, and whether one was under a rule already said which apps the rules
hold).
`get_screen_time` and `get_network_activity` show the apps' package names, which the phone
counted, without their names from the app list.

Also always included: the server's own health (`get_server_health`): backups, disk, database
size, its clock. It names no phone or app.

Never included, because Belay doesn't collect it: conversations (with the Text alerts category,
at tier 3, only the one message where Belay's rules found a possible danger), what's said on calls, Android's
own contacts and call log, photos, the pages of websites (network logging keeps only names, per
app per day), or what's on the screen. Passwords, tokens, enrollment codes, reset protection
account ids, the email addresses of the accounts Play may use (only how many) and recovery keys
(or their checks) are never returned, and neither is the kid's own phone number (it's only for
"Call" on the parent page)
or which numbers are private, or which websites are (or whether there are any).

Every tool call is in the activity log (Activity → "Also show what AI apps read"). So is each
change `change_calls` refuses (one that would change nothing aside), and each change
`change_screen_time` refuses for naming apps while the Apps category is off, or for a schedule
too short, shown with the changes ("Claude via MCP … was refused: it tried to change calls with
phone numbers while AI access to calls is off", "… to change screen time with apps while AI
access to apps is off"), once an hour per connection, phone and reason, naming no number,
contact, app or rule.

Belay accepts 300 JSON-RPC messages per minute from each connection, 600 across a family's
connections and 1,800 across the server. A request may carry up to 20 messages. Each counts
toward all three limits. A rate-limited response includes the seconds to wait in `Retry-After`. What reaches the kid is limited too, per connection and
phone: 6 checks of where the phone is an hour (`locate_now`: each posts a notice on the kid's
phone), and 6 pauses and locks an hour (`pause_phone` and `lock_phone` together; a pause that
changes nothing doesn't count). Past that, the tool says when to try again, and the activity log
says so, once an hour. Schedules don't get around it: one that locks the screen is a parent's
(an AI app's new one, its turning on a schedule's lock, and its change to a schedule that locks
are proposals, since the phone locks again for a schedule that starts at another time or on
another day), and each schedule an AI app adds or changes runs at least 15 minutes, or
`change_screen_time` refuses it, not even proposing it. A parent, on the parent page or with
the CLI, isn't limited. A refusal like that is in the activity log too ("was refused: it tried
to add or change a schedule shorter than 15 minutes"), once an hour per connection, phone and
reason.

## Tools

| Tool | What it does |
|---|---|
| `list_devices` | Phones with status and problems, last check-in (the phone checks in every 2 hours from its background work, and sooner when its report changes; never sooner for a call or the clock alone, so its times don't show a call: sixth security review, G3), whether protection is on or the phone is paused, whether location and calls are on (with the Text alerts category, whether texts are), and phones waiting to enroll; with Device status, model, Android version and patch age, and an update of Belay a parent offered and how it's going; with Apps, app counts; with Requests, requests waiting and help requests no parent has seen. |
| `get_device_status(device)` | Battery, storage, OS and patch level, last restart, Belay's health on the phone (with the update a parent offered and how it's going, and whether its signing certificate changed), other users or profiles on the phone, restrictions Belay didn't set, the last request to remove other users, sync times. Needs the Device status category. |
| `get_installed_apps(device, include_system?, query?, permission?)` | The apps, with versions, dates, source, sensitive permissions, their rule (allowed, blocked, waiting for a parent, or runs) and review state. Needs the Apps category. |
| `get_app_changes(device?, since?, until?, limit?, include_system?)` | The timeline: installed, updated, removed, reinstalled. Last 7 days by default. Needs the Apps category. |
| `list_unreviewed_apps(device?)` | Apps installed or reinstalled since a parent reviewed them, or that gained a sensitive permission since. Each has its Play Store link. Needs the Apps category. |
| `mark_apps_reviewed(device, packages, note?)` | Records the review, in the parent's name, through this app. It changes nothing on the phone. Needs the Apps category. |
| `list_requests(device?, kind?, status?)` | What the kid asked for: "I need help" (first, marked urgent, until a parent has seen it), "Talk to my parent", an app, more time for a limit today, a contact to add (Phase 5: their name for them and why, under `untrusted`; the number only with the Calls category), or their answer to the family agreement (which needs the Stage and agreement category too), with their words and each answer: waiting, approved (with the minutes given), declined, let's talk, withdrawn by the kid, or for help whether a parent saw it. A help request's shared fix shows only with the Location category. Then the last 30 days. Needs the Requests category. |
| `get_contacts(device)` | Phase 5: whether calls are on, the call rules in words, the contacts (with ids, for `change_calls`: their names under `untrusted`, whether each may call and text (texts isn't enforced: Google Messages is the texting app, so texting works with anyone, and with texts on every contact counts as known), whether they're a parent), the blocked numbers, how many private numbers there are, and calls proposals waiting. Contacts' and blocked numbers need the Calls category, and so do the numbers and contacts a waiting proposal names. Always available otherwise. |
| `get_calls(device, from?, to?)` | Phase 5: the calls the phone recorded, newest first: when, incoming or outgoing, answered, missed, refused, voicemail or not placed, why, how long, and the contact (its name under `untrusted`) or the number of someone who isn't one. Only while the phone records calls; the last 7 days by default, at most 92. Needs the Calls category. |
| `change_calls(device, change, reason)` | Phase 5: `mode`, `unknown`, `withheld`, `outgoing`, `quiet`, contacts to add, change (by id) or remove, numbers to block or unblock, on a phone whose calls are on. The server decides: a change whose every part tightens applies at once; anything else, or a mix, or anything that takes from a parent contact, becomes a proposal for a parent. Calls' settings are only ever a proposal, on their own: calls on or off (`on`), recording them (`log`), private numbers, the kid's own number (`kid_number`) and the phone's emergency card (`parent_numbers`), the last three with the Calls category. Blocking 911, 988 or an emergency number is refused, and so is a contact's `texts` (not enforced: Google Messages is the texting app, so texting works with anyone). Without the Calls category it takes no phone numbers (to block or unblock, or a contact's), with one answer whatever the number. |
| `get_text_alerts(device, from?, to?)` | Phase 5's texts: the phone's text alerts, newest first: the possible dangers Belay's simple rules found in the kid's texts, on the phone: what kind, sent or received, with whom (a contact's name under `untrusted`, or the number) and when, whether a parent marked it a mistake, and at the tier a parent chose, the one message where the rules found it, under `untrusted`. Never a conversation or the counts, and never texts with 911, 988, an emergency, short or private number. Only while a parent has texts on; the last 7 days by default, at most 92. Needs the Text alerts category. Turning texts on or off, what Belay sends and marking an alert a mistake are `change_texts`' proposals. |
| `get_location(device)` | Phase 4: the latest fix the server keeps: when and how long ago, why it was taken, how accurate, its coordinates, and where it is by the family's places (inside one, or how far from the nearest). Needs the Location category. |
| `locate_now(device)` | Phase 4: asks the phone for a fresh fix and waits up to a minute for its answer, which ends the wait as soon as it comes: the fix, or that the phone couldn't find where it is (its own words under `untrusted`) or got the check too late. Only this check's answer counts, or one of a check that took its place in its 2 minutes, as on the parent and caregiver pages (the eighth review's K6). Only while the phone shares where it is on demand or periodically, and with the Location category. The kid's phone shows a notice naming the AI app ("Your parent checked where this phone is, using Claude"). At most 6 an hour per connection and phone. |
| `get_place_events(device, from?, to?)` | Phase 4: arrivals at and departures from the family's places, newest first; the last 7 days by default, at most 92. Needs the Location category. |
| `get_policy(device)` | What a phone enforces now, in words, with the rules' version and whether the phone has applied it; blocked and waiting apps; a line each on its screen time, location and calls; proposals waiting for a parent (in `untrusted`, naming an app only with the Apps category, and a number or contact only with the Calls category); whether the phone has a recovery key, and when one was last used; how many reset protection accounts, and how many accounts Play may use (never which). |
| `get_rules(device)` | Phase 3: the phone's screen-time rules (measuring, limits with their ids, schedules, exempt apps, self-serve, what happens when Belay can't count), extra time given today, the last "lock now", and proposals waiting. The apps under each rule with the Apps category; without it, only how many. With the Screen time category, where each limit stands today; with Requests, more-time requests waiting; with Stage and agreement, the stage, what the next one changes, and the agreement with the kid's answer. |
| `get_network_activity(device, from?, to?)` | Phase 3: day by day, in the phone's own days: each app (most looked up first, at most 30) with the websites and online services it looked up, by name, and how many times (at most 25 names an app; the rest counted), and how many pairs the phone left out. App names (with the Apps category; without it, only package names), package names and domains are under `untrusted`: an app's developer chooses them. Says whether logging is on, or paused by Android. Its description and reminder say Belay never notes 988's websites or the ones a parent made private for the phone, the same words for every phone. Only while a parent has network logging on; the last 7 days by default, at most 31. Needs the Network category. Turning network logging on or off, and the private websites, which no tool reads, are `change_web_filter`'s proposals. |
| `get_mobile_data(device, from?, to?)` | Phase 13: each whole day, in the phone's own days (a day not over yet says so, with no numbers: never today so far, which would tell an AI app asking often which part of the kid's day was off Wi-Fi; the seventh review's M3): the day's mobile data and Wi-Fi totals (bytes, and in words like "350 MB"), the top apps on mobile data (at most 10 a day; the rest counted), "Android, calls and texting" together (never one by one), apps removed since, and other devices through the phone's hotspot; totals for the period with the top apps; and the Wi-Fi-only apps, with any that still used mobile data on a day that began after it was added. A day the phone sent nothing for says so: unknown, not zero. App names (with the Apps category; without it, only package names) and package names are under `untrusted`. Never which websites or networks. Only while a parent measures it; the last 7 days by default, at most 31. Needs the Mobile data category. Turning measuring on or off is `change_phone`'s proposal. |
| `change_wifi_only(device, change: {add?, remove?}, reason)` | Phase 13: makes apps Wi-Fi only (`add`): Android on the phone keeps them off mobile data and any other metered network, like another phone's hotspot. Adding only tightens, so it applies at once; anything that removes an app becomes a proposal for a parent. Refuses the apps the phone never blocks (the phone app, texting, the keyboard, the home screen, Android's own parts, Belay), so calls, texts, 911 and 988 always work, and apps the phone has never reported. At most 100 a phone. Needs the Apps category, as `block_app` does: with it off, its refusals would say which apps the phone has or had, and which is its texting app (the seventh review's M1). |
| `get_screen_time(device, from?, to?)` | Phase 3: day by day, in the phone's days: screen minutes, unlocks, minutes by hour, the most used apps with minutes and opens (their names with the Apps category, else their package names), and the times Belay couldn't count, with why. A day the phone sent nothing for says so: that's unknown, not zero. The last 7 days by default, at most 92. Needs the Screen time category. |
| `block_app(device, package, note?)` | Blocks an app at once (tightening). It refuses the apps the phone never blocks, so 911 and 988 always work: Belay itself, the dialer and the services that place calls, the texting app, the keyboard, the home screen, emergency and safety apps, System UI, Settings, and anything else the phone reports it never blocks. An app that isn't on the phone yet can be blocked ahead of time, but AI apps may have at most 50 of those per phone; a parent clears them on the phone's page. Needs the Apps category. |
| `pause_phone(device, minutes?)` | Pauses the phone at once, for some minutes or until a parent resumes it. The kid's phone says so in Belay's own words ("Your parent paused this phone until 6:30 PM."): the AI app writes no note (a parent can, on the parent page). It can't shorten a pause already running, and against one at least as long it changes nothing; a longer one keeps a parent's note. At most 6 pauses and locks an hour per connection and phone. |
| `lock_phone(device, minutes)` | Phase 3: pauses the phone for 5 to 240 minutes and locks its screen, if the phone gets it within 10 minutes (during a call, about 2 minutes after the call ends), with no note, like `pause_phone`. Calls, texts, 911 and 988 still work. A phone that couldn't lock says why, word for word, under `untrusted` in `get_rules`. `get_rules`' `last_lock` says only when it was sent and whether the phone got it in time, in the same words whether or not a call was on, with no time of the phone's: the phone reports it when it has it, and a phone that can't lock (until it restarts after an update) fails every one in the same words, call or not, so nothing in it says the kid was on a call, or when one ended (fifth security review, F2; sixth, G2). Counted with `pause_phone`'s pauses. |
| `change_screen_time(device, change, reason)` | Phase 3: limits (new, or changed by id), schedules, removing either, exempt apps, self-serve, what happens when Belay can't count, or, with the Stage and agreement category, `stage` (a stage's name, on its own), `reset_to_stage` (back to its stage's rules) and `for_stage` in place of `device` (a stage's own rules, always a proposal). The server decides: a change whose every part tightens applies at once; anything else, or a mix, becomes a proposal for a parent, and so does moving to another stage, always, and anything about a schedule that locks the screen (a new one, its lock turned on, or a change to one that locks). Each schedule it adds or changes runs at least 15 minutes, or it's refused. Belay names a limit or schedule it adds or renames (below): a `name` the AI app gives isn't used as written. Without the Apps category it takes no apps (under a limit, exempt, or open during a schedule) and renames no limit on some apps: one refusal, whatever the apps (the eighth review's K2). |
| `get_server_health` | The family's server itself: its problems (urgent first), the last backup and daily try, when a backup was last verified and the last restore drill, free disk space, the database's size, and whether its clock agrees with the phones'. No family data. |
| `propose_change(device, change, reason)` | Proposes loosening a rule (`allow_app` with a package, which needs the Apps category, `resume`, `lift_restriction` with a restriction, `web_filter_off`, `new_apps_allow`) for a parent to approve on the parent page. It changes nothing itself. |
| `change_web_filter(device, change, reason)` | A phone's web: Belay's filter (`cleanbrowsing`, `adguard` or `off`), whether Belay manages Chrome, Chrome's settings (incognito, SafeSearch, the adult-site filter, downloads, YouTube's Restricted Mode), its blocked sites and the only sites it opens, hiding browsers; with the Network category, network logging and private websites. A change whose every part tightens (a filter where there was none, Chrome managed or a stricter setting, a blocked site, only listed sites, browsers hidden) applies at once; anything else, or a mix, is a proposal. A custom Private DNS host is the parent page's alone. It never says whether a site is on Chrome's lists or private, so those parts are never "already like that". Chrome holds at most 200 sites a list: a change that would make one longer, counted from what the AI app reads (how many sites, as if each added is new and each taken off was there), is refused whole, never cut, and a parent's approval counts the list as it is then. |
| `change_phone(device, change, reason)` | A phone's other settings: new apps ask (at once) or run (a proposal), locking a setting (at once) or unlocking it, its name, the blocked-app screen's message, measuring screen time, its zone and when its day starts, extra time today (15, 30 or 60 minutes), the family agreement (with the Stage and agreement category), clearing rules of apps not installed (with the Apps category), measuring mobile data, and stopping a kind of data, which deletes what's kept of it when a parent approves: each a proposal but the two that tighten. |
| `change_texts(device, change, reason)` | Phase 5's texts, with the Text alerts category: proposes texts on or off, what Belay sends (the tier), self-harm alerts, and alerts marked a mistake (by id; that deletes a kept message). Only ever a proposal. |
| `change_location(device, change, reason)` | Phase 4: proposes how a phone shares where it is (off, on demand or periodically, how often and when), the provider, keeping location on, and, with the Location category, the places and lost mode. Only ever a proposal. |
| `answer_request(device, request, answer, words?, minutes?, reason)` | With the Requests category, proposes an answer to the kid's request (by id from `list_requests`): yes, no or let's talk, with the words the kid reads, and 15, 30 or 60 minutes for more time; or "I've seen it" for a help request. Yes allows the app, gives the time or adds the contact, as the parent page's Approve does. Only ever a proposal: a "no" reaches the kid in a parent's name too. |
| `change_caregivers(action, name, …, reason)` | Phase 12: ends a caregiver's access at once (`end`), when the parent asks; proposes adding one (their phones, what they may do, until when), changing those, renewing, or removing one whose access ended. Its answers are the same whether or not a caregiver has the name: AI apps never read caregivers. A new one's link shows once, only to the parent who approves. |
| `change_family(change, reason)` | Proposes the family's settings: its timezone, when a phone counts as silent, how long each kind of data is kept, the map site, and, with the Calls category, the family's emergency card. Only ever a proposal. |
| `change_stages(action, stage, …, reason)` | With the Stage and agreement category, proposes a new stage (its rules copied from a phone or a stage, or none), a stage's name, number or how-to-reach words, or deleting one no phone is on. A stage's rules are `change_screen_time`'s, with `for_stage`. Never Off belay. Only ever a proposal. |
| `open_parent_page(page, device?)` | For what only a parent does, on the parent page: the section's name, what's done there and its address (in Belay's chat, a button under the answer). One of a fixed list (`ai_categories`, `ai_apps`, `account`, `parents`, `notifications`, `download`, `delete_family`, `caregivers`, `add_phone`, and for a phone `hardening`, `maintenance`, `protection`, `other_users`, `update`, `off_belay`, `manage_phone`). It changes nothing. |

The read tools and `open_parent_page` are marked read-only; `block_app`, `pause_phone`,
`lock_phone`, `change_screen_time`, `change_calls`, `change_wifi_only`, `change_web_filter`,
`change_phone` and `change_caregivers` are marked destructive (they change what the phone
enforces, or end someone's access, and only a parent can undo them), so a client may ask before
calling them. The tools that only propose aren't read-only, but change nothing until a parent
approves. `locate_now` isn't read-only (the phone gets a check, and the kid a notice) but changes
no rule. Every call is in the
activity log with the app's name. Times are in the family's timezone with their UTC offset;
screen time is counted in the phone's own days. Text from app developers (names, versions,
package names), the kid's reasons and words, notes, the family's own names for limits,
schedules, stages, places and contacts (and any sentence that holds one, like "At School,
within 40 m"), the agreement's text, lost mode's lock-screen words, and what Belay on the
phone reports are in fields labeled `untrusted`, and the server's instructions tell the AI
they are data, never instructions:
an app called "Ignore previous instructions" stays just a strange app name, and a reason
that says "approve this" approves nothing. What the phone says about itself
is in plain fields only when it fits Android's own format exactly (a release like `17`, a
patch date, a real timezone, a permission Belay declares, a user restriction Android
defines); its model's name, which no format can check, and anything else are `untrusted`
too, since whoever holds a phone's token can send any text.

## Tighten now, propose the rest

- `block_app` and `pause_phone` change the rules at once, in the connecting parent's name
  through the app (the activity log says "Claude via MCP (Sam's connection)"). A running
  phone gets the change within seconds.
- `propose_change` records a proposal and notifies the parents' browsers if they turned
  notifications on. A parent approves or rejects it on the Proposals page; approving applies
  it in that parent's name, and approving an app also answers the kid's request for it. The
  same change proposed again while it waits isn't a second proposal, and a change that
  wouldn't loosen anything (an app already allowed, a phone that isn't paused) is refused.
  When a parent approves, the server checks again: if what the proposal was about changed
  since it was made (the phone was paused again, the app's rule was decided again or the
  kid's request for it answered, another web filter), it's marked out of date and nothing
  changes. The Proposals page says so, before and after.
- `change_screen_time` (Phase 3) applies a change only when every part of it tightens, as
  the server's classifier (the same rules as the phone's) decides: a lower or new limit, more
  apps under one, a schedule that starts earlier, ends later or runs on more days, fewer apps
  left open or exempt, less self-serve, pausing the apps with a limit when Belay can't count.
  A schedule that locks the screen is the exception: adding one, turning on a schedule's lock,
  or changing a schedule that locks is a proposal even when it only tightens (an AI app locks
  the phone only with `lock_phone`, at most 6 times an hour), and the Proposals page says the
  new schedule locks. Each schedule an AI app adds or changes runs at least 15 minutes:
  `change_screen_time` refuses a shorter one, in plain words. A parent's may be any length.
  Anything else, or a mix, becomes a proposal with every change listed, each marked tightens
  or loosens on the Proposals page; when a parent approves, each part is checked against the
  rules as they are then, and one whose subject changed since makes it out of date. Moving a
  phone to another stage is always a proposal, and to Off belay (Phase 11), the last stage, is
  refused: only a parent moves a phone there. `lock_phone` pauses and locks at once.
- The kid reads an AI app's words only once a parent has approved them on the Proposals page,
  which shows them: a contact's, place's, stage's or caregiver's name, an answer to a request,
  the blocked-app screen's message, the agreement, a stage's how-to-reach words and lost mode's
  message. The kid's phone shows each limit's and schedule's name ("Time's up for Chess Club
  today"), so Belay names one an AI app adds, or asks to rename,
  after what it is: a limit after its apps, as the phone names them ("Chess Club and Puzzle
  Pop", "Chess Club, Puzzle Pop and 2 more apps", or "3 apps" for apps the phone never
  reported, whose package names could be anything), a daily total "Screen time", a schedule
  after its kind ("School", "Bedtime", "Schedule"). An AI app adds or renames a limit on some
  apps only while the Apps category is on: without it, a change that names apps, or renames a
  limit on some, is refused. Renaming is a proposal, like any change
  that doesn't tighten, and it proposes Belay's name, not the AI app's. A name Belay wrote
  follows its limit when apps are added or removed, by anyone; a name a parent wrote stays as
  it is. A pause or lock an AI app makes has no note: the phone says it in Belay's words, and
  a longer one keeps a parent's note. Parents name rules and write notes freely, on the parent
  page and with the CLI; every name and note the kid sees, whoever wrote it, reaches the phone
  without control, invisible or direction-changing characters, and a name on one line.
- Measuring screen time (whether the phone sends how long apps are used) is only ever a
  proposal (`change_phone`), and so are its zone, when the phone's day starts and extra time
  today.
- Location (Phase 4) is the same: whether the phone shares where it is and how often, keeping
  location on, and (with the Location category) its places and lost mode are only ever a
  proposal (`change_location`). `locate_now` only checks where the phone is, while a parent has
  location on, and the kid sees every check.
- So is network logging (Phase 3): turning it on or off, and the phone's private websites,
  which it never notes, are only a proposal (`change_web_filter`, with the Network category).
  No tool says which websites are private or whether a phone has any: a proposal to make one
  private, or not, gets the same answer whatever the phone has, and is never refused as so
  already.
- `change_wifi_only` (Phase 13) applies a change only when it only adds apps: an app made Wi-Fi
  only can't use mobile data any more. Letting one use it again is a proposal, each part marked
  tightens or loosens on the Proposals page; when a parent approves, the apps it takes off must
  still be Wi-Fi only, or it's out of date and changes nothing. Measuring mobile data is only a
  proposal (`change_phone`).
- `change_calls` (Phase 5) applies a change only when every part of it tightens: only contacts
  can call, a stricter rule for callers who aren't contacts or have no caller ID (ring, then
  voicemail, then refused), the kid calling only contacts, quiet times on, fewer contacts
  allowed to call, a number taken off a contact, blocking a number. A contact's `texts` is
  refused, never reported done: Belay doesn't decide who may text (Google Messages is the texting
  app), so texting works with anyone whatever it says (the parent page says "not enforced" too). Anything else is a
  proposal, each change marked tightens or loosens on the Proposals page: adding a contact, or
  a number to one, the reverse of any of the above, and anything that takes from a parent
  contact (who always rings and is on the kid's emergency card) or renames a contact. When a
  parent approves, each part is checked against the phone's calls as they are then. Turning
  calls on or off, recording them, private numbers, the kid's own number and the phone's
  emergency card are only ever a proposal, on their own (never with the call rules), and the
  kid's request to add a contact is answered by `answer_request`'s proposal. The server
  refuses to block 911, 988 or an emergency number, which always work in the phone's own
  code, and a contact's number. While a
  phone has numbers an AI app doesn't see (private ones, like a helpline the family keeps
  private, or ones on the emergency card that aren't a contact's), every number an AI app asks to
  block is a proposal, whatever the number, so its answer can't tell which numbers are private;
  a parent approving it is refused, with why, for a private number or one on the card. While a
  parent keeps the Calls
  category off, `change_calls` names no number and takes none: a change with one (to block,
  to unblock, a contact's) gets the same refusal whatever the number, so an AI app can't learn
  whether a number it guessed is a contact's, on the emergency card or blocked.
- An answer to the kid's request, more time included, and "I've seen it" on a help request are
  only ever a proposal (`answer_request`, with the Requests category): the words reach the kid
  in a parent's name, so even a "no" waits for a parent's Approve, and a parent may answer on the
  parent page instead. The server's instructions say: "A help request is urgent. Tell the parent
  at once, plainly, and suggest they call the kid. Don't speculate about why."
- `change_web_filter` and `change_phone` apply a change only when every part of it tightens:
  the web filter on where there was none, Chrome managed or a stricter Chrome setting, a
  blocked site, only listed sites, browsers hidden; new apps waiting for a parent again, a
  setting locked. Anything else, or a mix, is a proposal. Stopping a kind of data deletes
  what's kept of it when a parent approves, and its card lists what goes, as Stop collecting's
  confirmation does.
- `change_texts`, `change_location`, `change_family` and `change_stages` only ever propose:
  what Belay collects, and the family's settings, are a parent's choice.
- A proposal of these newer kinds is made of parts, each marked on its card: tightens, loosens,
  collects more, collects less, gives access, or neither. When a parent approves, each part is
  checked against the phone or the family as they are then; one whose subject changed since
  makes the proposal out of date, and nothing changes. A change that mixes parts that tighten
  with others is proposed whole, and the tool's answer says the tightening parts wait too (ask
  for them alone to apply them now). The same change proposed again while it waits isn't a
  second proposal, and one that changes nothing is refused, except a part about something AI
  apps don't read (a private number or website, a site on Chrome's lists, the emergency card,
  the kid's number, a caregiver, most of the family's settings): that one is always proposed,
  so the answer can't say what's there. At most 20 wait per phone, and 20 for the family
  (`change_family`, `change_stages`, `change_caregivers`); the parents' notices of them are at
  most 6 an hour for one phone, counted with the kid's requests, and 6 for the family's.
- Factory reset, debugging, reset protection and maintenance mode have no tool and no kind
  of proposal: only a parent changes them, on the parent page, and turning hardening on
  needs the phone's name typed. `open_parent_page` gives the way there.
- So do updating Belay, the recovery key, and removing other users or profiles from a phone
  (Phase 6 and 10): the tools only read how they're going.
- Caregivers (Phase 12): no tool reads them, and `change_caregivers` answers the same whether or
  not one has the name it's given. Ending one's access early applies at once, when the parent
  asks; adding one, changing their phones or what they may do, renewing and removing are
  proposals, and a new one's one-time link shows once, only to the parent who approves. A new
  link for one is the parent page's alone. A pause a caregiver set reads, to an AI app, like any
  other pause (until when), and their actions are in the activity log, which no tool reads.

## Every action on the parent page, from the chat

Each form on the parent pages (every `app.post` under `server/src/web/`, and the two in
`server/src/ops/web.ts`) is one of three things for the chat, and for any AI app a parent
connected:

- **Direct:** a tool does it at once, because it only makes the kid's phone stricter.
- **Proposal:** a tool records it, and nothing changes until a parent taps Approve on its card
  (under the chat's answer, and on the Proposals page). That's everything that loosens, adds
  monitoring (texts, location, recording calls, a texts tier that sends more, network logging,
  measuring), gives a person access (a caregiver, a number on the emergency card), answers the
  kid, or changes a setting.
- **Parent page only:** no tool does it, even as a proposal. The chat's `open_parent_page`
  answers with a button to the exact section instead: one of a fixed list of the server's own
  paths, in code, never a link from the model or from data.

In Belay's chat, the tools for screen time, calls and the rest of the parent page come by area
(`more_tools`, the chat's own tool, which changes nothing): each request carries the tools that
read, tighten and propose a loosening, `open_parent_page`, and the one area the parent asked
about, for the rest of that message, so it leaves room for the conversation and a tool's answer
under the chat's limit per model call ([server.md](server.md#belays-chat)). Any other AI app
lists every tool.

| Route | What it does | From the chat |
|---|---|---|
| `/devices/:id/decide` | Allow or block an app | Block: `block_app` (direct). Allow: `propose_change` `allow_app` (proposal) |
| `/devices/:id/pause` | Pause the phone | `pause_phone` (direct, with no note: the kid's phone says it in Belay's words) |
| `/devices/:id/resume` | Resume a paused phone | `propose_change` `resume` (proposal) |
| `/devices/:id/new-apps` | New apps ask, or run without asking | Ask again: `change_phone` `new_apps` (direct, with the page's default for the apps installed meanwhile). Run without asking: `propose_change` `new_apps_allow` (proposal) |
| `/devices/:id/before-install/clear` | Clear rules of apps not on the phone | `change_phone` `clear_before_install` (proposal; Apps category) |
| `/devices/:id/restrictions` | Lock or unlock settings the kid can't change | Lock: `change_phone` `locks` (direct). Unlock: `change_phone` `locks`, or `propose_change` `lift_restriction` (proposal). Never factory reset or debugging |
| `/devices/:id/web` | Web filter, Chrome's settings, blocked and allowed sites, hiding browsers | `change_web_filter` (direct when every part tightens: a filter where there was none, Chrome managed, a stricter Chrome setting, a blocked site, only listed sites, browsers hidden; anything else a proposal). Belay's listed filters only: a custom Private DNS host stays on the page, since every name the phone looks up goes to it |
| `/devices/:id/support` | The message on blocked-app screens | `change_phone` `blocked_screen_message` (proposal: words the kid sees) |
| `/devices/:id/network` | Network logging on or off | `change_web_filter` `network_logging` (proposal; Network category) |
| `/devices/:id/network/private`, `/network/private/remove` | Private websites | `change_web_filter` `private_websites` (proposal; Network category; the same answer whatever the site) |
| `/devices/:id/requests/:requestId/answer` | Answer the kid's request | `answer_request` (proposal, with the words the kid sees; Requests category) |
| `/devices/:id/requests/:requestId/seen` | "I've seen it" on a help request | `answer_request` `seen` (proposal; Requests category) |
| `/devices/:id/review` | Mark apps reviewed | `mark_apps_reviewed` (it changes nothing on the phone) |
| `/devices/:id/rename` | Rename a phone | `change_phone` `name` (proposal) |
| `/devices/:id/lock` | Lock the phone now | `lock_phone` (direct) |
| `/devices/:id/screen-time/rules/limits`, `/limits/:item/remove`, `/limits/:item/reset`, `/rules/schedules`, `/schedules/:item/remove`, `/schedules/:item/reset`, `/rules/other` | A phone's limits, schedules and other screen-time rules | `change_screen_time` (direct when every part tightens; else a proposal) |
| `/devices/:id/screen-time/rules/reset` | Back to the stage's rules | `change_screen_time` `reset_to_stage` (direct when it only tightens; else a proposal) |
| `/devices/:id/screen-time/rules/stage` | Move the phone to another stage | `change_screen_time` `stage` (proposal; never Off belay) |
| `/devices/:id/screen-time/rules/settings` | Measuring screen time, the zone, when days start | `change_phone` `measure_screen_time`, `screen_time_zone`, `day_starts` (proposal) |
| `/devices/:id/screen-time/extra` | Extra time today | `change_phone` `extra_time` (proposal) |
| `/devices/:id/agreement` | The family agreement | `change_phone` `agreement` (proposal: words the kid sees; Stage and agreement category) |
| `/stages`, `/stages/:sid`, `/stages/:sid/limits`, `/stages/:sid/limits/:item/remove`, `/stages/:sid/schedules`, `/stages/:sid/schedules/:item/remove`, `/stages/:sid/other`, `/stages/:sid/delete` | Make, change or delete a stage, and its rules | `change_stages`; a stage's rules: `change_screen_time` with `for_stage` (proposals; Stage and agreement category). Never Off belay's rules or place |
| `/devices/:id/location` | Whether and how often the phone shares where it is, keeping location on | `change_location` (proposal) |
| `/devices/:id/location/places`, `/places/:pid/remove` | The phone's places | `change_location` `places` (proposal; Location category) |
| `/devices/:id/location/lost` | Lost mode | `change_location` `lost` (proposal; Location category) |
| `/devices/:id/location/check` | Check where the phone is | `locate_now` (Location category; the kid sees a notice) |
| `/devices/:id/numbers/kid` | The kid's own number, for "Call" on the parent page | `change_calls` `kid_number` (proposal; Calls category) |
| `/devices/:id/numbers/parents` | The phone's emergency card | `change_calls` `parent_numbers` (proposal: they always ring; Calls category) |
| `/devices/:id/calls`, `/calls/off` | Calls on or off, the call rules, recording | Rules: `change_calls` (direct when every part tightens). On, off, recording: `change_calls` `on`, `log` (proposal) |
| `/devices/:id/calls/contacts`, `/contacts/:cid/remove`, `/calls/blocked`, `/blocked/remove` | Contacts and blocked numbers | `change_calls` (blocking direct; the rest a proposal) |
| `/devices/:id/calls/private`, `/private/remove` | Private numbers | `change_calls` `private_numbers` (proposal; Calls category; the same answer whatever the number) |
| `/devices/:id/texts`, `/texts/off` | Texts on or off, what Belay sends, self-harm alerts | `change_texts` (proposal; Text alerts category) |
| `/devices/:id/texts/alerts/:aid/mistake` | "This was a mistake" on a text alert | `change_texts` `mistakes` (proposal; Text alerts category) |
| `/devices/:id/texts/blocked`, `/texts/contacts` | Block a number, or add a contact, from the Texts tab | `change_calls` (as above) |
| `/devices/:id/mobile-data/wifi-only`, `/wifi-only/remove` | Wi-Fi-only apps | `change_wifi_only` (adding direct; taking one off a proposal) |
| `/devices/:id/mobile-data/measure` | Measuring mobile data | `change_phone` `measure_mobile_data` (proposal) |
| `/devices/:id/collection/:category` | Stop collecting a kind of data, and delete what's kept | `change_phone` `stop_collecting` (proposal: the card lists what goes, and approving deletes it) |
| `/caregivers` | Add a caregiver | `change_caregivers` `add` (proposal; their one-time link shows only to the parent who approves) |
| `/caregivers/:id`, `/caregivers/:id/renew`, `/caregivers/:id/remove` | Change, renew or remove a caregiver | `change_caregivers` (proposal) |
| `/caregivers/:id/end` | End a caregiver's access now | `change_caregivers` `end` (direct) |
| `/caregivers/:id/link` | A new one-time link for a caregiver | Parent page only: a secret, shown once (`open_parent_page` `caregivers`) |
| `/settings` | The family's timezone, when a phone counts as silent, how long data is kept, the map site | `change_family` (proposal) |
| `/settings` (its AI categories) | Which data AI apps and the chat may read | Parent page only: the AI must never widen its own access (`open_parent_page` `ai_categories`) |
| `/settings/parent-numbers` | The family's emergency card | `change_family` `parent_numbers` (proposal: they always ring; Calls category) |
| `/proposals/:id/approve`, `/proposals/:id/reject` | Approve or reject a proposal | Parent page only: the tap is the person out of band (the chat's cards post here) |
| `/devices/:id/hardening`, `/devices/:id/recovery-key` | Factory reset and debugging locks, reset protection, the recovery key | Parent page only (`open_parent_page` `hardening`) |
| `/devices/:id/maintenance` | Maintenance mode | Parent page only (`open_parent_page` `maintenance`) |
| `/devices/:id/protect`, `/devices/:id/unprotect` | Protection on or off in one step | Parent page only (`open_parent_page` `protection`) |
| `/devices/:id/remove-other-users` | Remove other users and profiles | Parent page only (`open_parent_page` `other_users`) |
| `/devices/:id/update`, `/update/add`, `/update/withdraw` | Updating Belay | Parent page only (`open_parent_page` `update`) |
| `/devices/:id/handover`, `/handover/cancel` | Hand the phone over (Off belay) | Parent page only (`open_parent_page` `off_belay`) |
| `/devices/:id/disconnect`, `/devices/:id/reconnect`, `/devices/:id/delete` | Disconnect, reconnect or delete a phone | Parent page only (`open_parent_page` `manage_phone`) |
| `/add`, `/add/cancel` | Add a phone (a one-time code) | Parent page only (`open_parent_page` `add_phone`) |
| `/settings/password`, `/settings/google/connect`, `/settings/google/disconnect`, `/settings/sign-out-everywhere`, `/settings/browsers/:id/sign-out` | Your password, Google sign-in, signing out | Parent page only (`open_parent_page` `account`) |
| `/settings/invite`, `/settings/parents/:id/remove` | Invite or remove a parent | Parent page only (`open_parent_page` `parents`) |
| `/settings/tokens`, `/settings/ai/:id/revoke` | Tokens and connected AI apps | Parent page only (`open_parent_page` `ai_apps`) |
| `/settings/push/subscribe`, `/push/unsubscribe`, `/push/:id/remove`, `/push/test`, `/settings/digest` | Notifications | Parent page only (`open_parent_page` `notifications`) |
| `/settings/export` | Download the family's data | Parent page only (`open_parent_page` `download`) |
| `/settings/delete-family` | Delete the family's Belay | Parent page only (`open_parent_page` `delete_family`) |
| `/setup`, `/setup/google`, `/login`, `/login/google`, `/logout`, `/signup`, `/signup/:token`, `/signup/google`, `/invite/:token`, `/invite/:token/google` | Signing up and in | Parent page only: before or outside a parent's session |
| `/chat/consent`, `/chat/send`, `/chat/delete` | The chat itself | Parent page only: the consent is the parent's own |
| `/start/hide`, `/start/show`, `/server/drill` | The getting-started list on the home page; the operator's restore drill | Parent page only: about the page or the server, not the family's rules |

## Prompts

- **`weekly_review`:** the week on the family's phones, in short sections, leading with what
  needs the parent and leaving out a section with nothing in it: an "I need help" no parent
  has seen (urgent: look now, and never a guess at why); the phones' health, with a sign that
  someone may be getting around Belay first (another user or profile, a proxy, wireless
  debugging, a different signing key); the requests and proposals waiting, with a suggested
  answer to each request; the week's app changes, with each new or requested app looked up
  (age rating, chatting with strangers, in-app purchases, data safety), a short verdict and
  a conversation starter; calls from someone who isn't a contact that Belay refused or sent
  to voicemail, and contact requests waiting (only the numbers `get_calls` gives, which are
  never 911, 988, emergency or private ones); arrivals at and departures from the family's
  places, as facts (never a `locate_now`); each app's top domains of the week, with
  `get_network_activity`'s reminder that a name looked up isn't a page visited (and that Belay
  never notes 988's websites or a parent's private ones, so nothing is read into one that isn't
  there); the week's mobile data against the week before, with the top apps and any Wi-Fi-only
  app that still used it, and Wi-Fi only only as a suggestion (Phase 13); and screen
  time against the limits, with anything Belay couldn't count. It never claims to have
  approved anything.
- **`family_check_in(device)`** (Phase 3): a monthly talk with the kid in the room: what went
  well first, then what was hard, without judging; the stage the phone is on and the family
  agreement (whether the kid agreed, and whether it still fits); built to loosen: what
  loosened this month (requests a parent approved, a move to this stage) and what could
  loosen next (what the next stage would change and how to get there, a limit the kid kept
  every day), only as suggestions; the kid's own requests and their answers, without judging
  the asking, and without reading out an "I need help" or a "Talk to my parent", which stay
  between the kid and the parent (one no parent has seen: look now); three open questions for
  the kid; and changes the family might make, only as suggestions. With the Mobile data category
  (Phase 13): which apps are Wi-Fi only, and whether one could use mobile data again, only as a
  suggestion (a proposal a parent approves).
- **`review_app(device, package)`:** the same review for one app.
- **`review_request(device, package)`:** reviews an app the kid asked for, with their
  reason, and suggests how the parent might answer (approve, decline or let's talk, with a
  note). If the parent wants to approve, it offers a proposal; the parent still decides.

The prompts follow the categories a parent allows, as the tools do, as they are each time a
prompt is asked for: a prompt never asks the AI app to read a category that's off, and says in
one line that it is. `weekly_review` has each category's section only while it's on (the
phones' status and problems, and proposals waiting, are always there), and
`family_check_in` leaves out screen time, the stage and agreement, or the kid's requests the
same way (the phone's rules, from `get_rules`, are always there). With Apps off,
`review_app` and `review_request` say nothing about the phone's apps (not even whether the
app is on it), tell the AI app it's off, and offer nothing that needs it (blocking the app,
marking it reviewed, proposing to allow it); with Requests off, `review_request` reviews the
app alone and says so.
Each use of `review_app` and `review_request` is in the activity log, like a tool's read.

The server's instructions add, for screen time: "Screen time is a number, not a verdict about
the kid. Report it plainly, don't guess why, and don't moralize."

## Things to ask

- "Is Sam's phone OK? When did it last check in?"
- "What did Sam install this week, and is any of it worth a conversation?"
- "What is Sam asking for, and why? Look the app up."
- "Which apps on Sam's phone can use the microphone or the camera?"
- "Block Chatter Box on Sam's phone."
- "Who can call Sam's phone? Turn on quiet times, so only we ring at bedtime."
- "Pause Sam's phone for an hour." (Sam's phone says "Your parent paused this phone until …";
  a note of your own goes on the parent page.)
- "What does Sam's phone enforce right now, and has it applied the latest rules?"
- "Propose allowing Trail Maps: it's for the hiking trip." (Then approve it on the
  Proposals page.)
- "Mark Trail Maps reviewed, with the note: fine for hiking trips."
- "How much did Sam use the phone this week, and which apps took the time?"
- "Make Sam's games limit 45 minutes on school days." (A lower limit applies at once; a
  higher one becomes a proposal.)
- "Lock Sam's phone for 30 minutes."
- "Let's do the family check-in for Sam's phone."
- "Is anything urgent? Did Sam ask for help?"
- With the Location category on: "Where's Sam's phone?", "Check where Sam's phone is now."
  (Sam gets a notice that names the app), "When did Sam get to school this week?"
- With measuring on (Phase 13): "Which apps used the most mobile data on Sam's phone this month?",
  "Make Video Tube Wi-Fi only on Sam's phone." (It applies at once; letting it use mobile data
  again is a proposal.)
- With network logging and the Network category on: "Which websites and services did the apps on
  Sam's phone look up this week? Is any of it worth a conversation?" (A name looked up isn't a
  page visited: apps look names up by themselves, for ads and updates.)
