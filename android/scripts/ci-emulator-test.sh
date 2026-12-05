#!/usr/bin/env bash
# Provisioning and change detection, end to end, on an emulator (CI runs it on Android 17).
# It REFUSES to run on anything but an emulator: it makes Belay the device owner.
#
# Usage: android/scripts/ci-emulator-test.sh <debug APK> <androidTest APK> [<fixture v1 APK> <fixture v2 APK>]
#
# 1. provision.sh (debug build), including its restart
# 2. device owner, foreground service, the managed notice (and that it can't be dismissed),
#    the standby bucket, uninstall blocked; and, with no Google Messages on the image (ATD), that
#    the debug-only archival test's switch (T8, a Pixel test) says so and sets nothing
# 3. installing, updating and removing a package are detected (by any layer)
# 4. the instrumented tests; with the two fixture APKs (./gradlew :fixture:assembleV1Debug
#    :fixture:assembleV2Debug), they also install, update and remove the fixture app and
#    check the outbox got the three events
# 5. a restart: Belay comes back by itself and its change log survives
# 6. unprovision.sh releases device owner and uninstalls
#
# End to end with a Belay server running on this computer (CI starts one):
#   BELAY_E2E_SERVER   the server as the emulator sees it, like http://10.0.2.2:8080
#   BELAY_E2E_CODE     an enrollment code from it (server: node dist/cli.js create-code)
#   BELAY_E2E_STATUS   a command printing the server's status as JSON (cli.js status --json)
#   BELAY_E2E_CLI      optional (Phase 2): a command prefix that runs the server's CLI, like
#                      "BELAY_PUBLIC_URL=… BELAY_DATA_DIR=… node server/dist/cli.js"
# Then provision.sh also connects the phone, and the test checks that the server got the
# phone's app list and, with the fixture APKs, the fixture app's install, update and removal.
# With BELAY_E2E_CLI too, it checks Phase 2 enforcement: with new apps on "ask", the fixture
# app is suspended on install and the server has a pending request for it; a parent's
# "allow" lets it run within seconds (the long-poll), and "block" hides it.
#
# Phases 6 and 10, with BELAY_E2E_CLI and:
#   BELAY_E2E_UPDATE_APK   a second debug build of Belay, from the same computer (so the same
#                          debug key), with a higher version code and not test-only:
#                          ./gradlew :app:assembleDebug -PbelayVersionCode=<n> -PbelayTestOnly=false
#   BELAY_E2E_UPDATE_CODE  its version code <n>
# the server offers it and the phone updates itself; the recovery key from the server opens
# repair access on the phone (typed through a debug-only receiver); and remove-other-users,
# with no other user, is reported done. Then the test-only build goes back on (adb install
# -d), so unprovision.sh can release it.
#
# Phase 3, with BELAY_E2E_CLI, the fixture APKs and a server whose status has screen_time: a
# 0-minute limit on the fixture app suspends it and removing it lets it run; a schedule from a
# minute ago to half an hour from now (the emulator's clock and zone) suspends it, but not Belay
# or the dialer; with measuring on, a little over a minute in the fixture app reaches the
# server's usage for today (a debug-only receiver has Belay send at once); and lock-now is
# reported done with the screen off or locked.
#
# Phases 4 and 7, with BELAY_E2E_CLI and a server whose status has fixes: location on demand with
# keep_on grants Belay location by policy and sets no_config_location; with `adb emu geo fix`,
# locate-now produces a fix on the server answering that command at that point, and the command is
# done; the location instrumented tests run with that point; a help request (a debug-only receiver
# taps "I need help", sharing where the phone is) reaches the server as a pending help request, and
# after help-seen the phone's state shows it seen; location off takes the permission away (Android
# restarts Belay, which comes back); and with location off, a help request's shared fix still gets
# in, and the permission is gone again afterwards.
#
# Phase 5, with BELAY_E2E_CLI, a server whose status has calls and an image with telephony: with
# `calls --mode contacts --unknown reject --log on`, Belay becomes the default dialer (telecom
# get-default-dialer) and reports it; the calls instrumented tests run; an incoming call from a
# contact's number (the emulator console's `gsm call`) rings Belay's screen (its debug state), and a
# lock-now sent while it rings is done at once, its lock due until 2 minutes after the call ends; one
# from another number is rejected without ringing and reaches the server as rejected, unknown, with
# its number; block-number puts the number on Android's block list and unblock-number takes it off;
# and `calls --off` gives the default dialer back (or, with none before, Android drops Belay from
# the role), Belay loses its call permissions and comes back. Then, with calls on again and a PIN
# on the emulator: a restart, a call before the first unlock (which Belay can't decide), the unlock
# (`locksettings verify`), and Belay's record of that call from Android's call log on the server,
# once and with no reason; the PIN comes off again. Made-up 555-01xx numbers only: never a call to
# or from 911 or 988.
#
# Phase 5's texts, with BELAY_E2E_CLI, a server whose status has texts and an image with telephony:
# `texts --on --tier 2` has Belay hold READ_SMS by policy and read texts from then on, and say so in
# its report. With a made-up contact added, made-up texts reach Android's message store: over the
# emulator's modem (the console's `sms send`) when the image has a texting app that writes them
# there, else, and for the ones the kid sends, written by the shell through the provider, as a
# texting app writes them. A text from 988 and the kid's reply to it (about hurting themselves) are
# never read: nothing with 988 is counted or reaches the server. A stranger's scam text reaches the
# server as a scam alert and as the stranger's first text, by number, without its words (tier 2); the
# contact's texts are counted by contact id, and the kid's text to them about hurting themselves is a
# self-harm alert, by contact id, and shows 988's card (its notification). Where Google Messages is
# the texting app and wrote the modem's texts, the log says whether it also sent Belay archival
# updates and how soon after each text, and its version (platform notes T8), never failing either
# way. `texts --off` takes READ_SMS away (Android restarts Belay, which comes back), the card goes,
# and the phone keeps nothing about texts. Made-up 555-01xx numbers, and 988 itself.
#
# Phase 3's network logging, with BELAY_E2E_CLI, the fixture APKs and a server whose status has
# network: `network --on` turns Android's network logging on (its admin dump says
# isNetworkLoggingEnabled=true) and the phone reports it; the fixture app looks up a made-up name
# under example.com, `dpm force-network-logs` has Android hand Belay the batch at once, and the
# server's network activity lists the fixture app with example.com (Belay sends each batch's days
# as soon as it has them, so no debug-only path is needed). With example.org a private website
# (`private-website`, when the server has them), the phone's debug state counts one, and the
# fixture's lookups of names under it, made just before the kept ones, never reach the server's
# network activity or Belay's log, which counts the lookups it didn't keep and never says why. `network --off`
# turns Android's logging off again (and dpm refuses to force logs), and the phone reports none and
# keeps nothing.
#
# Phase 13, with BELAY_E2E_CLI, the fixture APKs and a server whose status has mobile_data: with the
# fixture app installed, `wifi-only` makes it Wi-Fi only, and the phone reports it in
# enforcement.mobile_data, its debug state shows Android's list for Belay
# (getMeteredDataDisabledPackages) and Android's admin dump prints it under Belay's admin
# (meteredDisabledPackages=[…]); `wifi-only --remove` empties all three. `mobile-data --measure on`
# gets a day of mobile data use to the server (its bytes may be 0: the first report counts from
# when measuring turned on), and `--measure off` leaves the phone nothing unsent. Only the Pixel
# shows an app actually losing mobile data (docs/phase13-checklist.md).
#
# Phase 12, with BELAY_E2E_CLI and a server whose CLI has `caregivers`, after the other phases (the
# caregiver's pause would hold the apps they open): `caregiver-add` gives a made-up caregiver status,
# pause and help until three days on, and the phone's debug state lists them with exactly that (core's
# kid.Caregivers, by the phone's own clock). Then the caregiver's browser, on this computer: curl with
# a cookie jar joins with the one-time link, reads the form token on their page, and pauses the phone
# for 15 minutes there, with the Origin a browser sends (one from another site is refused), so the
# caregiver pages' own checks apply. The phone has the pause as the caregiver's (Home and the notice
# name them), and with the fixture APKs it pauses the fixture app. `caregiver-end` takes them off the
# phone's list and signs them out, their pause stays, and a parent's `resume` ends it, as later steps
# need. The kid's screens and a caregiver on another phone are the Pixel's (docs/phase12-checklist.md).
#
# Phase 11, with BELAY_E2E_CLI and a server whose status has handover, just before the restart: a
# parent hands the phone over; the phone applies that policy, and its debug state shows the hand-over
# carried out, holding none of its locks and no reset protection (a debug build never sets it, and
# says it left it alone). Then the restart and unprovision.sh, as without it.
#
# The kid's screens, with BELAY_E2E_SCREENS (a directory on this computer): screenshots of what the
# kid sees, for a parent, as NN-name.png (docs/emulator.md lists them). Some are taken where the run
# has something to show (Belay's Help screen before Phase 7's help request; a call ringing and Belay's
# dialer while calls are on; 988's card); the rest in a tour of Belay's screens just before Phase 11,
# which gives the phone made-up things to show (today's screen time, a stage and a family agreement,
# an app waiting for a parent, a pause) and puts it back after. Never a failure: a screen that can't
# be captured is logged and left out, and nothing taps a button.
set -euo pipefail
# shellcheck source-path=SCRIPTDIR source=lib.sh
. "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/lib.sh"

APK="${1:?debug APK}"
TEST_APK="${2:?androidTest APK}"
FIXTURE_V1="${3:-}"
FIXTURE_V2="${4:-}"
TEST_PKG="$PKG.test"
if [ -n "$FIXTURE_V1$FIXTURE_V2" ]; then
  [ -f "$FIXTURE_V1" ] && [ -f "$FIXTURE_V2" ] || die "fixture APKs not found: '$FIXTURE_V1' '$FIXTURE_V2'"
fi
E2E_SERVER="${BELAY_E2E_SERVER:-}"
E2E_CODE="${BELAY_E2E_CODE:-}"
E2E_STATUS="${BELAY_E2E_STATUS:-}"
E2E_CLI="${BELAY_E2E_CLI:-}"
FIXTURE_PKG="$PKG.fixture"
if [ -n "$E2E_SERVER" ]; then
  [ -n "$E2E_CODE" ] && [ -n "$E2E_STATUS" ] || die "BELAY_E2E_SERVER needs BELAY_E2E_CODE and BELAY_E2E_STATUS too."
  command -v jq >/dev/null || die "The end-to-end checks need jq."
fi
if [ -n "$E2E_CLI" ] && [ -z "$E2E_SERVER" ]; then
  die "BELAY_E2E_CLI needs BELAY_E2E_SERVER (and its code and status) too."
fi
UPDATE_APK="${BELAY_E2E_UPDATE_APK:-}"
UPDATE_CODE="${BELAY_E2E_UPDATE_CODE:-}"
if [ -n "$UPDATE_APK" ]; then
  [ -n "$E2E_CLI" ] || die "BELAY_E2E_UPDATE_APK needs BELAY_E2E_CLI (and the server) too."
  [ -f "$UPDATE_APK" ] || die "update APK not found: $UPDATE_APK"
  [[ "$UPDATE_CODE" =~ ^[0-9]+$ ]] || die "BELAY_E2E_UPDATE_CODE must be the update APK's version code, not '$UPDATE_CODE'."
fi
SCREENS="${BELAY_E2E_SCREENS:-}"
if [ -n "$SCREENS" ] && ! mkdir -p "$SCREENS"; then
  echo "couldn't make BELAY_E2E_SCREENS ($SCREENS): no screenshots"
  SCREENS=""
fi

find_adb
pick_device
if [ "$(ash getprop ro.boot.qemu)" != 1 ] && [ "$(ash getprop ro.kernel.qemu)" != 1 ]; then
  die "$SERIAL is not an emulator. This test sets a device owner: emulators only."
fi
phone_summary

step() { printf '\n=== %s\n' "$*"; }
# The server's status as JSON (end to end only).
server_status() { bash -c "$E2E_STATUS"; }
# Runs the server's CLI with these arguments, each quoted for bash (Phase 2 end to end).
server_cli() {
  printf '  server: %s\n' "$*"
  bash -c "$E2E_CLI $(printf '%q ' "$@")"
}
# The same, for a command whose standard output is the result: the command line goes to stderr.
server_cli_out() {
  printf '  server: %s\n' "$*" >&2
  bash -c "$E2E_CLI $(printf '%q ' "$@")"
}
# The fixture app's state for user 0, from `dumpsys package` (AOSP 17 Settings.dumpPackageLPr
# prints "User 0: … installed=… hidden=… suspended=…"), like "hidden=false suspended=true".
fixture_state() {
  local text
  text="$(ash dumpsys package "$FIXTURE_PKG" 2>/dev/null || true)"
  sed -n 's/^ *User 0: .*\(hidden=[a-z]*\) \(suspended=[a-z]*\).*/\1 \2/p' <<<"$text" | head -n 1
}
# A hidden app is left out of `pm list packages` unless -u asks for uninstalled ones too.
fixture_listed() { ash pm list packages "$FIXTURE_PKG" | contains "package:$FIXTURE_PKG"; }
# Waits up to $2 seconds (default 15) until the fixture's state is exactly $1.
wait_fixture() {
  local _
  for _ in $(seq 1 "${2:-15}"); do
    [ "$(fixture_state)" = "$1" ] && return 0
    sleep 1
  done
  echo "--- the fixture app's state: $(fixture_state)"
  return 1
}
# Waits until the jq filter $1 holds for the server's view of the phone; $2 says what for.
wait_server() {
  local _
  for _ in $(seq 1 "${3:-60}"); do
    if server_status 2>/dev/null | jq -e ".phones[0] | $1" >/dev/null 2>&1; then return 0; fi
    sleep 2
  done
  echo "--- the server's view:"
  server_status || true
  diagnose
  die "the server never got $2"
}
# Waits until the phone reports the server's current policy version as applied (it checks
# in when what it enforces changes).
wait_applied() {
  local version
  version="$(server_status | jq -r '.phones[0].policy_version')"
  [[ "$version" =~ ^[0-9]+$ ]] || die "the server's status has no policy_version" "$(server_status | jq -c '.phones[0]')"
  # At least that version: each holds everything before it, and the phone can move on before a
  # poll sees it (a lock now it reports done leaves the policy at once, a version later).
  wait_server ".enforcement.policy_version >= $version" "the phone's report that it applied policy $version"
  echo "the phone applied policy $version"
}
# Waits until Belay logs a line containing $1 (the log is cleared before each action).
# grep reads from a process substitution, so its own status is the result.
wait_log() {
  grep -m1 -F -- "$1" < <(timeout "${2:-60}" "$ADB_BIN" -s "$SERIAL" logcat -v brief -s Belay:I)
}
# What Belay was doing, for a failed check.
diagnose() {
  echo "--- Belay's log (last 80 lines):"
  "$ADB_BIN" -s "$SERIAL" logcat -d -v brief -s Belay:V AndroidRuntime:E | tail -n 80 || true
  echo "--- Belay's processes:"
  ash "ps -A | grep -F $PKG" || true
  echo "--- last heartbeats:"
  state | grep -o '"heartbeats":.*' | cut -c 1-1500 || true
  echo "--- what Belay enforces:"
  state | grep -o '"enforcement":{[^}]*}' || true
  echo "--- the update, the recovery key and commands:"
  state | grep -oE '"(agent_update|recovery)":\{[^}]*\}|"commands":\[[^]]*\]' || true
  echo "--- why apps are held, and screen time:"
  state | grep -o '"reasons":.*' | cut -c 1-2000 || true
  echo "--- calls (Phase 5):"
  state 2>/dev/null | jq -c '.calls' 2>/dev/null || true
  echo "--- texts (Phase 5), as counts, ids and times:"
  state 2>/dev/null | jq -c '.texts' 2>/dev/null || true
  echo "--- network logging (Phase 3), as counts:"
  state 2>/dev/null | jq -c '.network' 2>/dev/null || true
  echo "--- mobile data (Phase 13), never an app's bytes:"
  state 2>/dev/null | jq -c '.mobile_data' 2>/dev/null || true
}
# Phase 3: "suspended=true" or "suspended=false" for package $1, user 0 (dumpsys package).
package_suspended() {
  local text
  text="$(ash dumpsys package "$1" 2>/dev/null || true)"
  sed -n 's/^ *User 0: .*\(suspended=[a-z]*\).*/\1/p' <<<"$text" | head -n 1
}
# The screen on, and the swipe lock screen out of the way (the emulators have no PIN).
wake_up() {
  ash input keyevent KEYCODE_WAKEUP || true
  ash wm dismiss-keyguard || true
  sleep 1
}
# The screen is off (PowerManagerService's dump says Asleep or Dozing) or the lock screen shows
# (KeyguardController's mKeyguardShowing): AOSP 17's dumpsys power and dumpsys window.
screen_off_or_locked() {
  ash dumpsys power | matches 'mWakefulness=(Asleep|Dozing)' || ash dumpsys window | contains 'mKeyguardShowing=true'
}
# A summary of Belay's stored state: heartbeats, changes and outbox counts, which debug
# builds write after every agent step (DebugTools.afterStep). Read with run-as (debug builds
# only). Retries briefly, and shows run-as's own error if it never succeeds.
state() {
  local out _
  for _ in 1 2 3 4 5 6; do
    out="$(adb shell run-as "$PKG" cat no_backup/debug-state.json 2>&1 | tr -d '\r' || true)"
    case "$out" in "{"*) printf '%s\n' "$out"; return 0 ;; esac
    sleep 2
  done
  printf 'run-as failed: %s\n' "$out" >&2
  return 1
}
service_running() { ash dumpsys activity services "$PKG/.service.BelayService" | contains 'isForeground=true'; }
# The version code Android has installed for Belay.
installed_version() { ash dumpsys package "$PKG" | sed -n 's/^ *versionCode=\([0-9]*\).*/\1/p' | head -n 1; }
# Waits up to a minute until Belay's update record (in its debug state) has all of the given texts.
wait_record() {
  local record _ want ok
  for _ in $(seq 1 30); do
    record="$(state 2>/dev/null | grep -o '"agent_update":{[^}]*}' || true)"
    ok=1
    for want in "$@"; do [[ "$record" == *"$want"* ]] || ok=0; done
    if [ "$ok" = 1 ]; then
      printf 'the phone: %s\n' "$record"
      return 0
    fi
    sleep 2
  done
  printf -- '--- the update record: %s\n' "${record:-none}"
  return 1
}
wait_boot() {
  adb wait-for-device
  for _ in $(seq 1 150); do
    [ "$(ash getprop sys.boot_completed 2>/dev/null)" = 1 ] && return 0
    sleep 2
  done
  die "the emulator didn't finish booting"
}

# The kid's screens (BELAY_E2E_SCREENS). Every screenshot part runs through `screens`, which runs it
# in a subshell on the left of ||, where `set -e` doesn't apply and `die` only ends the subshell: a
# failure is logged, and the test goes on as if nothing had happened.
screens() {
  [ -n "$SCREENS" ] || return 0
  ("$@") || echo "screenshots: $1 ended with an error (above); going on"
}
# adb shell for the screenshots: quiet, at most 30 seconds, and never a failure.
quiet_shell() { timeout 30 "$ADB_BIN" -s "$SERIAL" shell "$@" >/dev/null 2>&1 || true; }
wake_quietly() {
  quiet_shell input keyevent KEYCODE_WAKEUP
  quiet_shell wm dismiss-keyguard
  sleep 1
}
# SystemUI's demo mode, so that the status bar is the same in every screenshot: the clock stopped at
# the phone's time now, a full battery, full bars and no notification icons. A restart ends it, so
# each part with screenshots starts it again.
demo_on() {
  local hhmm command
  hhmm="$(timeout 30 "$ADB_BIN" -s "$SERIAL" shell date +%H%M 2>/dev/null | tr -d '\r')" || true
  [[ "$hhmm" =~ ^[0-9]{4}$ ]] || hhmm=1200
  quiet_shell settings put global sysui_demo_allowed 1
  for command in enter "clock -e hhmm $hhmm" "battery -e level 100 -e plugged false" "network -e wifi show -e level 4" \
    "network -e mobile show -e datatype none -e level 4" "notifications -e visible false"; do
    # shellcheck disable=SC2086 # the demo command's words, one argument each
    quiet_shell am broadcast -a com.android.systemui.demo -e command $command
  done
  sleep 1
}
demo_off() { quiet_shell am broadcast -a com.android.systemui.demo -e command exit; }
# Saves the screen in $1, as a PNG; fails when what came isn't one.
grab() {
  timeout 30 "$ADB_BIN" -s "$SERIAL" exec-out screencap -p >"$1" 2>/dev/null || true
  [ "$(head -c 4 "$1" 2>/dev/null | tail -c 3)" = PNG ]
}
# Moves the PNG $1 to $SCREENS/$2.png, and says so.
keep() { mv -f "$1" "$SCREENS/$2.png" && echo "screenshot: $2.png ($(($(wc -c <"$SCREENS/$2.png") / 1024)) KB)"; }
# The screen as it is now, as $1.png.
shot() {
  local tmp
  tmp="$(mktemp)"
  if grab "$tmp"; then keep "$tmp" "$1"; else echo "screenshot: no $1.png (screencap gave no PNG); going on"; fi
  rm -f "$tmp"
}
# The screen's size in pixels, like "720 1600" (wm size; its override, if there is one).
screen_size() {
  timeout 30 "$ADB_BIN" -s "$SERIAL" shell wm size 2>/dev/null | tr -d '\r' | sed -n 's/^.* size: \([0-9]*\)x\([0-9]*\)$/\1 \2/p' | tail -n 1
}
# What the screen shows now and below it, a page at a time: after each page, a slow swipe up (from
# 4/5 of the screen's height to 1/5; a drag, which no button takes as a tap) while the next page
# still differs, up to $2 pages (8). Saved as $1.png, or $1-1.png, $1-2.png and on for more than one.
shot_pages() {
  local name="$1" max="${2:-8}" tmp size w h n=1 i
  tmp="$(mktemp -d)"
  if grab "$tmp/1.png"; then
    size="$(screen_size)"
    w="${size% *}"
    h="${size#* }"
    while [ "$n" -lt "$max" ] && [[ "$w" =~ ^[0-9]+$ ]] && [[ "$h" =~ ^[0-9]+$ ]]; do
      quiet_shell input swipe $((w / 2)) $((h * 4 / 5)) $((w / 2)) $((h / 5)) 1200
      sleep 2
      grab "$tmp/next.png" || break
      if cmp -s "$tmp/$n.png" "$tmp/next.png"; then break; fi
      n=$((n + 1))
      mv "$tmp/next.png" "$tmp/$n.png"
    done
    if [ "$n" = 1 ]; then
      keep "$tmp/1.png" "$name"
    else
      for i in $(seq 1 "$n"); do keep "$tmp/$i.png" "$name-$i"; done
    fi
  else
    echo "screenshot: no $name.png (screencap gave no PNG); going on"
  fi
  rm -rf "$tmp"
}
# The activity on top now, like family.brooker.belay/.ui.MainActivity: AOSP 17's dumpsys activity
# activities ends with "  ResumedActivity: ActivityRecord{<id> u0 <component> t<task>}"
# (ActivityTaskManagerService.dumpActivitiesLocked). Empty if it doesn't say.
top_activity() {
  timeout 30 "$ADB_BIN" -s "$SERIAL" shell dumpsys activity activities 2>/dev/null | tr -d '\r' |
    sed -n 's/^ *ResumedActivity: ActivityRecord{[^ ]* [^ ]* \([^ }]*\).*/\1/p' | tail -n 1
}
# The home screen's package: the package manager's answer for HOME (the last line, its component).
home_package() {
  timeout 30 "$ADB_BIN" -s "$SERIAL" shell cmd package resolve-activity --brief -a android.intent.action.MAIN -c android.intent.category.HOME 2>/dev/null |
    tr -d '\r' | tail -n 1 | cut -d / -f 1
}
# Opens Belay on its screen $2 (ui/Screens.kt's names: MainActivity takes the extra in every build)
# as a new MainActivity, scrolled to the top, and saves it a page at a time as $1 (at most $3 pages).
shot_belay() {
  local top
  wake_quietly
  # FLAG_ACTIVITY_NEW_TASK | FLAG_ACTIVITY_CLEAR_TASK
  quiet_shell am start -f 0x10008000 -n "$PKG/.ui.MainActivity" --es "$PKG.extra.SCREEN" "$2"
  sleep 3
  top="$(top_activity)"
  if [ -n "$top" ] && [ "${top%%/*}" != "$PKG" ]; then
    echo "screenshot: no $1.png (Belay didn't open: $top is on top); going on"
  else
    shot_pages "$1" "${3:-8}"
  fi
  quiet_shell input keyevent KEYCODE_HOME
}
# Starts an activity (am start's arguments: $2 on) and saves the screen as $1.png, unless only the
# home screen shows; then back and home.
shot_open() {
  local name="$1" top
  shift
  wake_quietly
  quiet_shell input keyevent KEYCODE_HOME
  quiet_shell am start "$@"
  sleep 3
  top="$(top_activity)"
  if [ -n "$top" ] && [ "${top%%/*}" = "$(home_package)" ]; then
    echo "screenshot: no $name.png (nothing opened over the home screen); going on"
  else
    echo "on top: ${top:-not known}"
    shot "$name"
  fi
  quiet_shell input keyevent KEYCODE_BACK
  quiet_shell input keyevent KEYCODE_HOME
}
# The notification shade, pulled down over the home screen, as $1.png.
shot_shade() {
  wake_quietly
  quiet_shell input keyevent KEYCODE_HOME
  quiet_shell cmd statusbar expand-notifications
  sleep 2
  shot "$1"
  quiet_shell cmd statusbar collapse
  sleep 1
}

step "Let the freshly booted system settle, then list its accounts (types only)"
# Something on a Google APIs image can add an account seconds after boot, which then
# blocks set-device-owner. Wait, and show what is there.
sleep "${SETTLE_SECONDS:-45}"
types="$(account_types)"
echo "accounts: ${types:-none}"

# The emulator's GNSS answers with this point (`adb emu geo fix <longitude> <latitude>`).
GEO_LAT=37.42
GEO_LNG=-122.08
geo_fix() { adb emu geo fix "$GEO_LNG" "$GEO_LAT" >/dev/null 2>&1 || echo "adb emu geo fix failed"; }
if [ -n "$E2E_SERVER" ]; then
  # New phones try their first scheduled reading at enrollment. Supply a location before then.
  ash cmd location set-location-enabled true
  geo_fix
fi

step "Provision the debug build with provision.sh"
provision=(--yes --serial "$SERIAL")
[ -z "$E2E_SERVER" ] || provision+=(--server "$E2E_SERVER" --code "$E2E_CODE")
provision_log="$(mktemp)"
"$SCRIPTS_DIR/provision.sh" "${provision[@]}" "$APK" 2>&1 | tee "$provision_log"

step "Device owner, service and managed notice"
is_belay_owner || die "Belay isn't the device owner" "$(owners_text)"
owners_text
# What woke Belay, from its heartbeat log. After `dpm set-device-owner`, Android binds
# the DeviceAdminService, which starts Belay even though nothing opened it yet.
triggers="$(state | grep -o '"trigger":"[^"]*"' | sort | uniq -c || true)"
[ -n "$triggers" ] || die "couldn't read Belay's state with run-as"
printf 'heartbeats by trigger:\n%s\n' "$triggers"
state | contains '"admin service bound"' || die "Android never bound BelayAdminService"
service_running || die "BelayService isn't running in the foreground"
ash dumpsys activity services "$PKG/.service.BelayAdminService" | contains 'ServiceRecord' ||
  die "Android didn't bind BelayAdminService (the DeviceAdminService)"
echo "DeviceAdminService bound by the system"
# The managed notice is notification id 1 (ManagedNotice.NOTIFICATION_ID); Phase 2 can also
# show "Waiting for your parent" (id 2).
record="$(ash dumpsys notification --noredact | grep -F "pkg=$PKG " | grep -F " id=1 " || true)"
record="${record%%$'\n'*}"
[ -n "$record" ] || die "no managed notice (notification id 1) from $PKG"
printf '%s\n' "$record"
# FLAG_NO_DISMISS (hidden, 0x2000): Android 14+ keeps a device owner's ongoing notice
# undismissable. Android 17's dumpsys prints the flags by name; older versions in hex.
flags="$(grep -o 'flags=[A-Za-z0-9_|]*' <<<"$record" || true)"
flags="${flags%%$'\n'*}"
flags="${flags#flags=}"
case "$flags" in
  *NO_DISMISS*) ;;
  0x*) [ $((flags & 0x2000)) != 0 ] || die "the managed notice can be dismissed (flags=$flags)" ;;
  *) die "the managed notice can be dismissed (flags=$flags)" ;;
esac
echo "managed notice flags=$flags: not dismissible"
bucket="$(ash am get-standby-bucket "$PKG")"
[ "$bucket" = 5 ] || die "standby bucket is $bucket, expected 5 (exempted)"
echo "standby bucket: $bucket (exempted)"
ash dumpsys deviceidle whitelist | contains ",$PKG," || die "not on the battery-optimization allowlist"
ash appops get "$PKG" GET_USAGE_STATS | contains allow || die "usage access not granted"
out="$(adb uninstall "$PKG" 2>&1 || true)"
printf '%s\n' "$out"
if grep -q '^Success' <<<"$out"; then die "Belay could be uninstalled"; fi

# Phase 5's archival test (T8) is for the Pixel, with Google Messages (docs/phase5-checklist.md).
# Where an image has no Google Messages (ATD), the debug-only switch must say so and set nothing.
# Where it has (Google APIs), the switch isn't tried: its test changes the phone for an hour. Texts'
# own check below logs whether Google Messages sends Belay archival updates there.
step "The archival test's switch: with no Google Messages, it sets nothing"
archival() { ash am broadcast -a "$PKG.DEBUG_ARCHIVAL" -n "$PKG/.DebugArchivalReceiver" --es command "$1"; }
if ash pm path com.google.android.apps.messaging | contains 'package:'; then
  echo "Google Messages is on this image: the archival test is the Pixel's (T8), so its switch isn't tried here"
else
  out="$(archival start)"
  printf '%s\n' "$out"
  contains "result=1, data=\"Google Messages isn't installed.\"" <<<"$out" || die "the archival test's switch didn't say Google Messages isn't installed" "$out"
  out="$(archival status)"
  printf '%s\n' "$out"
  for want in 'result=-1' 'off: never started' 'messages_archival: not set' 'READ_SMS: not granted' 'archival service: off'; do
    contains "$want" <<<"$out" || die "the archival test's status doesn't say '$want'" "$out"
  done
  if ash dumpsys package "$PKG" | contains 'android.permission.READ_SMS: granted=true'; then die "Belay holds READ_SMS with no archival test on"; fi
fi

if [ -n "$E2E_SERVER" ]; then
  step "The server: the phone enrolled and sent its app list"
  grep -qF 'enrolled: ' "$provision_log" || die "provision.sh didn't connect the phone to $E2E_SERVER"
  wait_server '.last_app_list != null and .user_apps >= 0' "the phone's app list"
  wait_server '[.problems[] | select(test("device owner"))] | length == 0' "a status with Belay as device owner"
  server_status | jq '.phones[0] | {name, status, problems, user_apps, apps_to_review, last_app_list}'
  if server_status | jq -e '.phones[0] | has("fixes")' >/dev/null; then
    step "New enrollment: the first scheduled location reaches the server without a parent check"
    geo_fix
    wait_server '.enforcement.location.permission == true' "the phone's location permission"
    wait_server 'any(.fixes[]?; .reason == "periodic" and .provider == "gps" and .command_id == null)' "a scheduled GPS reading"
    if ash dumpsys user | contains 'no_config_location'; then die "a fresh phone can't switch location off"; fi
  fi
fi

# Any layer may catch a change first (broadcast, getChangedPackages, full scan); what
# matters is that none is missed. The matching log line shows which layer it was.
step "Install, update and remove are detected"
adb logcat -c
adb install -t "$TEST_APK"
wait_log "change: INSTALLED $TEST_PKG by " || { diagnose; die "install not detected"; }
adb logcat -c
adb install -r -t "$TEST_APK"
wait_log "change: UPDATED $TEST_PKG by " || { diagnose; die "update not detected"; }

step "Instrumented tests"
if [ -n "$FIXTURE_V1" ]; then
  adb push "$FIXTURE_V1" /data/local/tmp/belay-fixture-v1.apk
  adb push "$FIXTURE_V2" /data/local/tmp/belay-fixture-v2.apk
else
  echo "no fixture APKs given: the fixture test is skipped"
fi
out="$(ash am instrument -w "$TEST_PKG/androidx.test.runner.AndroidJUnitRunner")"
printf '%s\n' "$out"
grep -q '^OK (' <<<"$out" || die "instrumented tests failed"
# EnforcementInstrumentedTest sets a global proxy from the shell for a few seconds (platform
# notes H2): none may be left for the steps below, which talk to the server.
proxy_host="$(ash settings get global global_http_proxy_host | tr -d '[:space:]')"
[ -z "$proxy_host" ] || [ "$proxy_host" = "null" ] || die "the instrumented tests left a global proxy behind" "$proxy_host"
echo "no global proxy left behind"

# `am instrument` force-stops Belay before and after the tests (AOSP 17
# ActivityManagerService: "start instr", "finished inst"). That also cancels its jobs and
# alarms, and the system rebinds its DeviceAdminService only after an hour, so nothing
# runs Belay (or its long-poll) until something starts it. Open it, as a person would.
step "Opening Belay after the instrumented tests starts it again"
ash am start -W -n "$PKG/.ui.MainActivity" >/dev/null
for _ in $(seq 1 60); do service_running && break; sleep 1; done
service_running || { diagnose; die "BelayService didn't start when Belay was opened"; }
ash input keyevent KEYCODE_HOME

if [ -n "$E2E_SERVER" ] && [ -n "$FIXTURE_V1" ]; then
  step "The server got the fixture app's install, update and removal"
  for kind in installed updated removed; do
    wait_server "[.recent_changes[] | select(.package == \"$FIXTURE_PKG\" and .kind == \"$kind\")] | length > 0" "the fixture app's $kind event"
    echo "the server has: $kind $FIXTURE_PKG"
  done
  server_status | jq -c '.phones[0].recent_changes[]'
fi

if [ -n "$E2E_CLI" ] && [ -n "$FIXTURE_V1" ]; then
  phone="$(server_status | jq -r '.phones[0].name')"

  step "Phase 2: with new apps on \"ask\", a new app waits for a parent"
  server_cli policy "$phone" --new-apps ask
  wait_applied
  adb uninstall "$FIXTURE_PKG" >/dev/null 2>&1 || true
  adb install -r -t "$FIXTURE_V1"
  wait_fixture "hidden=false suspended=true" 30 || { diagnose; die "the new app wasn't suspended on install"; }
  echo "suspended on install: $(fixture_state)"
  wait_server "[.requests[] | select(.package == \"$FIXTURE_PKG\" and .status == \"pending\")] | length > 0" \
    "a pending request for the new app"
  server_status | jq -c ".phones[0].requests[] | select(.package == \"$FIXTURE_PKG\")"

  step "A parent allows it: it runs within seconds (the long-poll)"
  server_cli decide "$phone" "$FIXTURE_PKG" allow
  wait_fixture "hidden=false suspended=false" 15 || { diagnose; die "the allowed app was still suspended after 15 s"; }
  echo "allowed: $(fixture_state)"

  step "A parent blocks it: it's hidden"
  server_cli decide "$phone" "$FIXTURE_PKG" block
  wait_fixture "hidden=true suspended=true" 15 || { diagnose; die "the blocked app wasn't hidden and suspended after 15 s"; }
  if fixture_listed; then die "the blocked app is still listed by pm list packages"; fi
  ash pm list packages -u "$FIXTURE_PKG" | contains "package:$FIXTURE_PKG" || die "the blocked app is gone, not hidden"
  echo "blocked: $(fixture_state), and only listed with -u"

  step "Put it back: new apps allowed again, no decision, the app removed"
  server_cli policy "$phone" --new-apps allow
  server_cli decide "$phone" "$FIXTURE_PKG" undecided
  wait_applied
  wait_fixture "hidden=false suspended=false" 15 || { diagnose; die "the app was still held back after the policy allowed it"; }
  adb uninstall "$FIXTURE_PKG"
  server_status | jq '.phones[0] | {policy_version, enforcement, requests}'
elif [ -n "$E2E_SERVER" ]; then
  echo "BELAY_E2E_CLI or the fixture APKs not given: the Phase 2 end-to-end checks are skipped"
fi

if [ -n "$UPDATE_APK" ]; then
  phone="$(server_status | jq -r '.phones[0].name')"
  before="$(server_status | jq -r '.phones[0].agent_version_code')"
  [[ "$before" =~ ^[0-9]+$ ]] || die "the server's status has no agent_version_code" "$(server_status | jq -c '.phones[0]')"
  [ "$UPDATE_CODE" -gt "$before" ] || die "the update APK's version code $UPDATE_CODE isn't above the phone's $before"

  step "Phase 6: a parent offers a newer Belay, and the phone updates itself"
  sha="$(server_cli_out agent-add "$UPDATE_APK" --version-code "$UPDATE_CODE")"
  [[ "$sha" =~ ^[0-9a-f]{64}$ ]] || die "agent-add should print only the APK's SHA-256, lowercase" "$sha"
  [ "$sha" = "$(sha256_of "$UPDATE_APK")" ] || die "agent-add printed $sha, not the APK's SHA-256 $(sha256_of "$UPDATE_APK")"
  server_cli agent-offer "$phone" "$sha"
  # The long-poll brings the offer; Belay downloads, checks and installs it with a device
  # owner's session; Android kills Belay and starts the new one (MY_PACKAGE_REPLACED), which
  # checks in. The server may drop the offer once it's done: then agent_update goes too.
  wait_server ".agent_version_code == $UPDATE_CODE and ((.enforcement.agent_update.state // \"done\") == \"done\")" \
    "a check-in from Belay version $UPDATE_CODE" 150
  installed="$(installed_version)"
  [ "$installed" = "$UPDATE_CODE" ] || die "Android has Belay version '$installed' installed, not $UPDATE_CODE"
  # The new Belay records the update as its own, done, right after it starts.
  wait_record '"state":"done"' '"installed":true' || { diagnose; die "Belay doesn't record the update as its own, done"; }
  for _ in $(seq 1 60); do service_running && break; sleep 1; done
  service_running || { diagnose; die "BelayService didn't come back after the update"; }
  server_status | jq -c '.phones[0] | {agent_version_code, agent_signing_sha256, agent_update: .enforcement.agent_update}'
  # The signing certificate's SHA-256 the phone reports is apksigner's (platform notes I6).
  reported="$(server_status | jq -r '.phones[0].agent_signing_sha256 // empty')"
  signer="$(apk_signer "$UPDATE_APK" || true)"
  if [ -n "$reported" ] && [ -n "${signer%%|*}" ]; then
    [ "$reported" = "${signer%%|*}" ] || die "the phone reports signing certificate $reported; apksigner says ${signer%%|*}"
    echo "signing certificate SHA-256: $reported, as apksigner prints it"
  else
    echo "the signing certificate wasn't compared (no agent_signing_sha256 in the status, or no apksigner here)"
  fi

  step "Phase 6: the recovery key opens repair access on the phone, with no server needed"
  key="$(server_cli_out recovery-key "$phone")"
  # Crockford's base32 (no I, L, O, U), in four groups of five and one of six.
  c='[0-9A-HJKMNP-TV-Z]'
  grouped="^$c{5}-$c{5}-$c{5}-$c{5}-$c{6}\$"
  [[ "$key" =~ $grouped ]] || die "recovery-key should print only the grouped key (it printed ${#key} characters)"
  # The policy now carries the key's check; the phone checks the key against its stored copy.
  wait_applied
  out="$(ash am broadcast -a "$PKG.DEBUG_RECOVER" -n "$PKG/.DebugRecoveryReceiver" --es key "$key")"
  result="$(sed -n 's/^Broadcast completed: //p' <<<"$out")"
  echo "the phone: $result"
  version="$(sed -n 's/^result=-1, data="opened: version \([0-9]*\) until [0-9]*"$/\1/p' <<<"$result")"
  [ -n "$version" ] || { diagnose; die "the phone didn't open repair access with the recovery key" "$result"; }
  wait_server ".enforcement.recovery.version == $version" "the phone's report that it used recovery key version $version"
  server_status | jq -c '.phones[0].enforcement.recovery'

  step "Phase 10: a parent removes other users; with none here, the command is done"
  seen="$(server_status | jq -c '[.phones[0].enforcement.commands[]?.id]')"
  server_cli remove-other-users "$phone"
  wait_server "([.enforcement.commands[]? | select(.result == \"done\") | .id] - $seen) | length > 0" "a done result for remove-other-users"
  server_status | jq -c '.phones[0].enforcement.commands'

  step "Put the test-only build back, so unprovision.sh can release Belay"
  # The update isn't test-only (only the shell may install a test-only APK); a debuggable
  # app can go back to a lower version over adb (-d). Belay won't install the offered
  # version again by itself: an older one was put over it.
  out="$(adb install -r -t -d "$APK" 2>&1 || true)"
  printf '%s\n' "$out"
  grep -q '^Success' <<<"$out" || die "couldn't put the test-only build back"
  for _ in $(seq 1 60); do service_running && break; sleep 1; done
  service_running || { diagnose; die "BelayService didn't start after the test-only build went back"; }
  wait_server ".agent_version_code == $before" "a check-in from Belay version $before again"
  # The server offers version $UPDATE_CODE again while the phone runs an older one; Belay
  # records that it won't install it again. (If the server doesn't offer it, nothing changes.)
  wait_record '"state":"failed"' '"final":true' || echo "no refusal recorded: the server may not offer the update again"
  installed="$(installed_version)"
  [ "$installed" = "$before" ] || { diagnose; die "Belay installed version $installed again after the test-only build went back"; }
  echo "Belay runs version $before again and leaves version $UPDATE_CODE alone"
elif [ -n "$E2E_CLI" ]; then
  echo "BELAY_E2E_UPDATE_APK not given: the Phase 6 and 10 end-to-end checks are skipped"
fi

if [ -n "$E2E_CLI" ] && [ -n "$FIXTURE_V1" ] && ! server_status | jq -e '.phones[0] | has("screen_time")' >/dev/null 2>&1; then
  echo "the server's status has no screen_time (its Phase 3 isn't there yet): the Phase 3 end-to-end checks are skipped"
elif [ -n "$E2E_CLI" ] && [ -n "$FIXTURE_V1" ]; then
  phone="$(server_status | jq -r '.phones[0].name')"

  step "Phase 3: Belay may lock the screen, and the fixture app is installed"
  # device_admin.xml's force-lock, for lock-now (platform notes S5): dumpsys lists each admin's policies.
  ash dumpsys device_policy | contains 'force-lock' ||
    die "Android doesn't list force-lock among Belay's admin policies" "$(ash dumpsys device_policy | grep -A 12 -F "$PKG" | head -n 20)"
  # The screen stays on while this runs: screen time only counts an unlocked, lit screen.
  ash svc power stayon true || true
  ash settings put system screen_off_timeout 1800000 || true
  wake_up
  adb install -r -t "$FIXTURE_V1"
  wait_fixture "hidden=false suspended=false" 15 || { diagnose; die "the fixture app isn't installed and open to use"; }

  step "Phase 3: a limit of 0 minutes suspends the fixture app within 15 s, and removing it lets it run"
  limit_id="$(server_cli_out limit "$phone" "$FIXTURE_PKG" --minutes 0 --name "CI limit")"
  [[ "$limit_id" =~ ^[A-Za-z0-9_-]+$ ]] || die "limit should print only the new limit's id" "$limit_id"
  wait_fixture "hidden=false suspended=true" 15 || { diagnose; die "a limit of 0 minutes didn't suspend the fixture app within 15 s"; }
  echo "limit $limit_id: $(fixture_state)"
  server_cli limit "$phone" "$FIXTURE_PKG" --remove
  wait_fixture "hidden=false suspended=false" 15 || { diagnose; die "the fixture app was still suspended 15 s after its limit was removed"; }
  echo "limit removed: $(fixture_state)"

  step "Phase 3: a schedule from a minute ago to half an hour from now suspends the fixture app, not Belay or the dialer"
  # The emulator's own clock and zone (the policy's zone is "phone"); the runner's GNU date does the sums.
  zone="$(ash getprop persist.sys.timezone)"
  zone="${zone:-UTC}"
  now="$(ash date +%s)"
  from="$(TZ="$zone" date -d "@$((now - 60))" +%H:%M)"
  until="$(TZ="$zone" date -d "@$((now + 1800))" +%H:%M)"
  echo "the emulator's clock: $(ash date) ($zone); the schedule: $from to $until, every day"
  schedule_id="$(server_cli_out schedule "$phone" --name "CI schedule" --start "$from" --end "$until" --days mon,tue,wed,thu,fri,sat,sun)"
  [[ "$schedule_id" =~ ^[A-Za-z0-9_-]+$ ]] || die "schedule should print only the new schedule's id" "$schedule_id"
  wait_fixture "hidden=false suspended=true" 15 || { diagnose; die "the schedule didn't suspend the fixture app within 15 s"; }
  echo "schedule $schedule_id: $(fixture_state)"
  [ "$(package_suspended "$PKG")" = "suspended=false" ] || { diagnose; die "the schedule suspended Belay itself"; }
  dialer="$(ash telecom get-default-dialer 2>/dev/null | tr -d '[:space:]' || true)"
  if [[ "$dialer" =~ ^[A-Za-z0-9_.]+$ ]] && ash pm path "$dialer" | contains 'package:'; then
    [ "$(package_suspended "$dialer")" = "suspended=false" ] || { diagnose; die "the schedule suspended the dialer, $dialer"; }
    echo "Belay and the dialer ($dialer) aren't suspended"
  else
    echo "Belay isn't suspended; this image has no default dialer to check"
  fi
  server_cli schedule "$phone" --remove "$schedule_id"
  wait_fixture "hidden=false suspended=false" 15 || { diagnose; die "the fixture app was still suspended 15 s after the schedule was removed"; }
  echo "schedule removed: $(fixture_state)"

  step "Phase 3: with measuring on, a minute in the fixture app reaches the server's usage for today"
  server_cli screen-time "$phone" --measure on
  wait_applied
  wake_up
  ash am start -W -n "$FIXTURE_PKG/.FixtureActivity" >/dev/null
  echo "the fixture app is open; 75 s"
  sleep 75
  ash input keyevent KEYCODE_HOME
  # Belay sends today's usage every 15 minutes while the phone is used; a debug build sends it now.
  ash am broadcast -a "$PKG.DEBUG_UPLOAD_USAGE" -n "$PKG/.DebugUsageReceiver" | sed -n 's/^Broadcast completed: //p'
  today="$(ash date +%F)"
  wait_server "[.usage[]? | select(.day == \"$today\") | .apps[]? | select(.package == \"$FIXTURE_PKG\" and .minutes >= 1)] | length > 0" \
    "today's usage ($today) with the fixture app's minute" 45
  server_status | jq -c "[.phones[0].usage[]? | select(.day == \"$today\")][0] | {day, zone, as_of, screen_minutes, apps}"
  server_cli screen-time "$phone" --measure off
  wait_applied

  step "Phase 3: lock-now is reported done, and the screen is off or locked"
  wake_up
  command_id="$(server_cli_out lock-now "$phone")"
  [[ "$command_id" =~ ^[A-Za-z0-9_-]+$ ]] || die "lock-now should print only the command's id" "$command_id"
  wait_server "[.enforcement.commands[]? | select(.id == \"$command_id\" and .result == \"done\")] | length > 0" "a done result for lock-now"
  locked=0
  for _ in $(seq 1 15); do
    if screen_off_or_locked; then
      locked=1
      break
    fi
    sleep 1
  done
  [ "$locked" = 1 ] || { diagnose; die "lock-now was reported done, but the screen is on and unlocked" "$(ash dumpsys power | grep -m 1 'mWakefulness=')"; }
  echo "after lock-now: $(ash dumpsys power | grep -m 1 -o 'mWakefulness=[A-Za-z]*'), $(ash dumpsys window | grep -m 1 -o 'mKeyguardShowing=[a-z]*')"
  wake_up
  adb uninstall "$FIXTURE_PKG" >/dev/null
  server_status | jq -c '.phones[0] | {screen_time: .enforcement.screen_time, commands: .enforcement.commands}'
elif [ -n "$E2E_SERVER" ]; then
  echo "BELAY_E2E_CLI or the fixture APKs not given: the Phase 3 end-to-end checks are skipped"
fi

# Phase 4: "granted=true" or "granted=false" for Belay's fine location, from `dumpsys package`
# (AOSP 17 Settings.dumpRuntimePermissionsLPr: "<permission>: granted=<bool>, flags=[ … ]"), or
# "not listed".
fine_location() {
  local line
  line="$(ash dumpsys package "$PKG" | grep -m 1 -o 'android.permission.ACCESS_FINE_LOCATION: granted=[a-z]*' || true)"
  if [ -n "$line" ]; then printf '%s\n' "${line##*: }"; else echo "not listed"; fi
}
# Waits up to $2 seconds until Belay holds fine location ($1 = true) or doesn't ($1 = false).
wait_location_permission() {
  local _ now
  for _ in $(seq 1 "${2:-30}"); do
    now="$(fine_location)"
    if [ "$1" = true ] && [ "$now" = "granted=true" ]; then return 0; fi
    if [ "$1" = false ] && [ "$now" != "granted=true" ]; then return 0; fi
    sleep 1
  done
  echo "--- Belay's fine location: $(fine_location)"
  return 1
}
# Opens Belay, as after the instrumented tests (am instrument force-stops it), and waits for its service.
open_belay() {
  ash am start -W -n "$PKG/.ui.MainActivity" >/dev/null
  for _ in $(seq 1 60); do service_running && break; sleep 1; done
  service_running || { diagnose; die "BelayService didn't start when Belay was opened"; }
  ash input keyevent KEYCODE_HOME
}
# Taps "I need help" through the debug-only receiver, sharing where the phone is; prints the request's id.
ask_help() {
  local out
  # adb shell joins its arguments with spaces for the phone's shell to split again, so the words
  # are quoted for that shell too; unquoted, "words" and everything after it (--ez share) were lost.
  out="$(ash am broadcast -a "$PKG.DEBUG_HELP" -n "$PKG/.DebugHelpReceiver" --es reason "'Made-up words from CI'" --ez share true)"
  sed -n 's/^Broadcast completed: result=-1, data="help: \([A-Za-z0-9_-]*\)"$/\1/p' <<<"$out"
}

if [ -n "$E2E_CLI" ] && ! server_status | jq -e '.phones[0] | has("fixes")' >/dev/null 2>&1; then
  echo "the server's status has no fixes (its Phase 4 isn't there yet): the Phase 4 and 7 end-to-end checks are skipped"
elif [ -n "$E2E_CLI" ]; then
  phone="$(server_status | jq -r '.phones[0].name')"

  step "Phase 4: on demand, with location kept on: Belay holds location by policy, and the kid can't turn it off"
  server_cli location "$phone" --mode on_demand --keep-on on
  wait_applied
  wait_location_permission true 30 || { diagnose; die "Belay wasn't granted location by policy within 30 s of on_demand"; }
  ash dumpsys package "$PKG" | grep -m 1 'android.permission.ACCESS_FINE_LOCATION: granted=true' | contains 'POLICY_FIXED' ||
    die "Belay's location isn't fixed by policy" "$(ash dumpsys package "$PKG" | grep -m 1 'ACCESS_FINE_LOCATION: granted=')"
  ash dumpsys user | contains 'no_config_location' || { diagnose; die "keep_on didn't set no_config_location"; }
  [ "$(ash settings get secure location_mode)" != 0 ] || { diagnose; die "keep_on didn't turn location on"; }
  echo "location by policy, $(fine_location); no_config_location set; location mode $(ash settings get secure location_mode)"

  step "Phase 4: locate-now answers with the emulator's GPS fix, and is done"
  geo_fix
  sleep 2
  geo_fix
  command_id="$(server_cli_out locate-now "$phone")"
  [[ "$command_id" =~ ^[A-Za-z0-9_-]+$ ]] || die "locate-now should print only the command's id" "$command_id"
  wait_server "[.fixes[]? | select(.command_id == \"$command_id\")] | length > 0" "a fix answering locate-now $command_id" 45
  # About 4 decimals: within 0.0002 degrees (about 20 m), without jq's libm functions.
  fix_ok="def off: if . < 0 then -. else . end; [.fixes[] | select(.command_id == \"$command_id\")][0] | ((.lat - $GEO_LAT) | off) < 0.0002 and ((.lng - ($GEO_LNG)) | off) < 0.0002 and .mock == false"
  server_status | jq -e ".phones[0] | $fix_ok" >/dev/null ||
    die "the fix answering $command_id isn't at $GEO_LAT,$GEO_LNG from the GPS" "$(server_status | jq -c "[.phones[0].fixes[] | select(.command_id == \"$command_id\")]")"
  wait_server "[.enforcement.commands[]? | select(.id == \"$command_id\" and .result == \"done\")] | length > 0" "a done result for locate-now"
  server_status | jq -c "[.phones[0].fixes[] | select(.command_id == \"$command_id\")][0]"

  step "Phases 4 and 7 on the phone: the location instrumented tests, with the emulator's point"
  geo_fix
  out="$(ash am instrument -w -e class "$PKG.LocationInstrumentedTest" -e belayGeoLat "$GEO_LAT" -e belayGeoLng "$GEO_LNG" "$TEST_PKG/androidx.test.runner.AndroidJUnitRunner")"
  printf '%s\n' "$out"
  grep -q '^OK (' <<<"$out" || { diagnose; die "the location instrumented tests failed"; }
  open_belay
  # The kid's Help screen before any help request ("I need help"), for a parent to see.
  screens demo_on
  screens shot_belay 07-help HELP

  step "Phase 7: a help request reaches the server at once, and a parent seeing it reaches the phone"
  geo_fix
  help_id="$(ask_help)"
  [[ "$help_id" =~ ^[A-Za-z0-9_-]+$ ]] || { diagnose; die "the debug-only help receiver didn't answer with a request id"; }
  echo "help request $help_id"
  wait_server "[.requests[]? | select(.id == \"$help_id\" and .kind == \"help\" and .status == \"pending\")] | length > 0" "a pending help request $help_id" 30
  server_status | jq -c ".phones[0].requests[] | select(.id == \"$help_id\")"
  server_cli help-seen "$phone" "$help_id"
  seen=0
  for _ in $(seq 1 30); do
    if state | jq -e ".requests[] | select(.id == \"$help_id\") | .seen_at != null" >/dev/null 2>&1; then seen=1; break; fi
    sleep 1
  done
  [ "$seen" = 1 ] || { diagnose; die "the phone never showed help request $help_id as seen"; }
  state | jq -c ".requests[] | select(.id == \"$help_id\")"

  step "Phase 4: location off takes the permission away; Android restarts Belay, and it comes back"
  server_cli location "$phone" --mode off
  wait_location_permission false 60 || { diagnose; die "Belay still held location 60 s after location went off"; }
  for _ in $(seq 1 90); do service_running && break; sleep 1; done
  service_running || { diagnose; die "BelayService didn't come back after Belay lost location"; }
  wait_applied
  if ash dumpsys user | contains 'no_config_location'; then diagnose; die "no_config_location is still set with location off"; fi
  echo "location off: $(fine_location), no_config_location cleared, Belay running"

  step "Phase 7: with location off, a kid's shared fix still gets in their help request, once"
  geo_fix
  help_id="$(ask_help)"
  [[ "$help_id" =~ ^[A-Za-z0-9_-]+$ ]] || { diagnose; die "the debug-only help receiver didn't answer with a request id"; }
  shared=0
  for _ in $(seq 1 90); do
    if state 2>/dev/null | jq -e ".requests[] | select(.id == \"$help_id\") | .has_location" >/dev/null 2>&1; then shared=1; break; fi
    sleep 1
  done
  [ "$shared" = 1 ] || { diagnose; die "help request $help_id never got the fix the kid shared"; }
  wait_location_permission false 60 || { diagnose; die "Belay still held location 60 s after the help fix"; }
  for _ in $(seq 1 90); do service_running && break; sleep 1; done
  service_running || { diagnose; die "BelayService didn't come back after the help fix's grant ended"; }
  wait_server "[.requests[]? | select(.id == \"$help_id\" and .kind == \"help\")] | length > 0" "help request $help_id" 60
  echo "help request $help_id has the shared fix; $(fine_location) again"
elif [ -n "$E2E_SERVER" ]; then
  echo "BELAY_E2E_CLI not given: the Phase 4 and 7 end-to-end checks are skipped"
fi

# Phase 5: the default dialer's package, from Telecom's shell command (else the dialer role's
# holder); empty when there's none (the ATD image has no preloaded dialer).
default_dialer() {
  local out
  out="$(ash telecom get-default-dialer 2>/dev/null | tr -d '[:space:]' || true)"
  if [[ ! "$out" =~ ^[A-Za-z0-9_.]+$ ]] || [ "$out" = null ]; then
    out="$(ash cmd role get-role-holders android.app.role.DIALER 2>/dev/null | tr -d '[:space:]' || true)"
  fi
  if [[ "$out" =~ ^[A-Za-z0-9_.]+$ ]] && [ "$out" != null ]; then printf '%s\n' "$out"; fi
}
# Waits up to $2 seconds until the default dialer is $1, or (with $3 = not) until it isn't.
wait_dialer() {
  local _ now
  for _ in $(seq 1 "${2:-60}"); do
    now="$(default_dialer)"
    if [ "${3:-}" = not ]; then [ "$now" != "$1" ] && return 0; else [ "$now" = "$1" ] && return 0; fi
    sleep 1
  done
  echo "--- the default dialer: ${now:-none}"
  return 1
}
# The calls part of Belay's debug state: the dialer, Belay's own block-list entries and how it
# decided the last calls (no numbers; never when the kid last called 911 or 988).
calls_state() { state 2>/dev/null | jq -c '.calls' 2>/dev/null || true; }
# Whether a lock-now's lock waits for a call to end on the phone (its debug state's lock_due).
lock_due() { state 2>/dev/null | jq -e '.lock_due == true' >/dev/null 2>&1; }
# Waits up to $1 seconds until no lock-now's lock is due on the phone: it happened.
wait_lock_done() {
  local _
  for _ in $(seq 1 "${1:-60}"); do
    if state 2>/dev/null | jq -e '.lock_due == false' >/dev/null 2>&1; then return 0; fi
    sleep 1
  done
  echo "--- lock_due in Belay's state: $(state 2>/dev/null | jq -c '.lock_due' 2>/dev/null || true)"
  return 1
}
# An incoming call from $1 (made-up, 555-01xx, never 911 or 988) on the emulator's modem, written
# in E.164; if the console refuses the "+", the US national form (10 digits), which Belay formats
# to E.164 with the phone's country.
gsm_call() {
  local out
  out="$(adb emu gsm call "$1" 2>&1 || true)"
  case "$out" in
    *KO*)
      echo "the emulator console refused $1 ($out); calling from ${1#+1} instead"
      adb emu gsm call "${1#+1}" >/dev/null 2>&1 || true
      ;;
  esac
}
gsm_cancel() {
  adb emu gsm cancel "$1" >/dev/null 2>&1 || true
  adb emu gsm cancel "${1#+1}" >/dev/null 2>&1 || true
}
# Whether $1 is on Android's own block list: the shell holds READ_BLOCKED_NUMBERS (AOSP 17 Shell).
blocked_on_android() {
  ash content query --uri content://com.android.blockednumber/blocked --projection original_number 2>/dev/null | contains "original_number=$1"
}
# Waits up to $2 seconds until the jq filter $1 holds for Belay's calls state.
wait_calls_state() {
  local _
  for _ in $(seq 1 "${2:-30}"); do
    if calls_state | jq -e "$1" >/dev/null 2>&1; then return 0; fi
    sleep 1
  done
  echo "--- Belay's calls state: $(calls_state)"
  return 1
}

if [ -n "$E2E_CLI" ] && ! server_status | jq -e '.phones[0] | has("calls")' >/dev/null 2>&1; then
  echo "the server's status has no calls (its Phase 5 isn't there yet): the Phase 5 calls checks are skipped"
elif [ -n "$E2E_CLI" ] && [ "$(ash pm has-feature android.hardware.telephony 2>/dev/null | tr -d '[:space:]')" != true ]; then
  echo "this image has no telephony: the Phase 5 calls checks are skipped"
elif [ -n "$E2E_CLI" ]; then
  phone="$(server_status | jq -r '.phones[0].name')"
  # Made-up numbers only (555-01xx). Never 911 or 988, in or out: those are JVM-tested.
  CONTACT_NUMBER=+15555550123
  STRANGER_NUMBER=+15555550199
  BLOCKED_NUMBER=+15555550177

  step "Phase 5: calls on (contacts only, unknown callers rejected, logged): Belay becomes the default dialer"
  dialer_before="$(default_dialer)"
  echo "the default dialer before Belay: ${dialer_before:-none}"
  server_cli calls "$phone" --mode contacts --unknown reject --log on
  wait_applied
  wait_dialer "$PKG" 60 || { diagnose; die "Belay didn't become the default dialer within 60 s of calls --mode contacts" "$(calls_state)"; }
  wait_server '.enforcement.calls.dialer == true' "the phone's report that Belay is the dialer" 30
  echo "the default dialer: $(default_dialer); the report: $(server_status | jq -c '.phones[0].enforcement.calls')"

  step "Phase 5: the calls instrumented tests (the role, the call permissions, CALL_PHONE for other apps)"
  out="$(ash am instrument -w -e class "$PKG.CallsInstrumentedTest" "$TEST_PKG/androidx.test.runner.AndroidJUnitRunner")"
  printf '%s\n' "$out"
  grep -q '^OK (' <<<"$out" || { diagnose; die "the calls instrumented tests failed"; }
  open_belay
  wait_dialer "$PKG" 30 || { diagnose; die "Belay wasn't the default dialer after its instrumented tests"; }

  step "Phase 5: a call from an approved contact rings Belay's screen"
  contact_id="$(server_cli_out contact "$phone" --name "CI Contact" --number "$CONTACT_NUMBER" --calls on)"
  [[ "$contact_id" =~ ^c-[A-Za-z0-9_-]+$ ]] || die "contact should print only the new contact's id" "$contact_id"
  wait_applied
  screens demo_on
  gsm_call "$CONTACT_NUMBER"
  ring="[.decided[]? | select(.action == \"ring\" and .contact_id == \"$contact_id\" and .rang and (.screened | not))] | length > 0"
  wait_calls_state "$ring" 30 || { gsm_cancel "$CONTACT_NUMBER"; diagnose; die "a call from the contact's number didn't ring Belay's screen"; }
  wait_calls_state '[.now[]? | select(.direction == "in" and .shown == "true")] | length > 0' 10 ||
    { gsm_cancel "$CONTACT_NUMBER"; diagnose; die "Belay's in-call service doesn't show the contact's call"; }
  echo "Belay rings: $(calls_state | jq -c '{ringing, now}')"
  # The ringing call as the kid sees it, for a parent: the screen as it is, untouched.
  screens shot 15-incoming-call

  step "Phase 5: lock-now while a call rings is done at once, and its lock waits for the call to end, and 2 minutes more"
  lock_id="$(server_cli_out lock-now "$phone")"
  [[ "$lock_id" =~ ^[A-Za-z0-9_-]+$ ]] || { gsm_cancel "$CONTACT_NUMBER"; die "lock-now should print only the command's id" "$lock_id"; }
  wait_applied
  # The phone reports it when it has it, a call on or not, so its result never tells of a call (the
  # fifth security review's F2): done at once, while the lock itself waits (core's ScreenLocks).
  wait_server "[.enforcement.commands[]? | select(.id == \"$lock_id\" and .result == \"done\")] | length > 0" \
    "a done result for lock-now while a call rang" 30
  if ! lock_due; then
    gsm_cancel "$CONTACT_NUMBER"
    diagnose
    die "lock-now locked the screen while a call rang (no lock due on the phone)"
  fi
  gsm_cancel "$CONTACT_NUMBER"
  wait_calls_state '(.now // []) | length == 0' 20 || { diagnose; die "the contact's call didn't end after gsm cancel"; }
  # Then the lock waits 2 minutes more (the sixth security review's I1: a call that dropped can be
  # made again first), from the first step with no call (the call's end, the audio mode's change
  # or the policy timer's minute): still due 30 seconds on, and done at the step 2 minutes on.
  sleep 30
  if ! lock_due; then
    diagnose
    die "lock-now's lock happened within 30 seconds of the call's end (it waits 2 minutes after a call)"
  fi
  wait_lock_done 240 || { diagnose; die "lock-now's lock was still due 4 minutes after the call ended"; }
  locked=0
  for _ in $(seq 1 15); do
    if screen_off_or_locked; then
      locked=1
      break
    fi
    sleep 1
  done
  [ "$locked" = 1 ] || { diagnose; die "lock-now's lock happened after the call, but the screen is on and unlocked"; }
  wake_up

  step "Phase 5: a call from a number that isn't a contact is rejected, never rings, and is reported"
  gsm_call "$STRANGER_NUMBER"
  # The phone's own decision first: the calls instrumented tests may already have sent the server a
  # record like this one, so the server's list alone can't show that this call was refused.
  wait_calls_state '[.decided[]? | select(.action == "reject" and .reason == "unknown")] | length > 0 and (map(.rang) | any | not)' 30 ||
    { gsm_cancel "$STRANGER_NUMBER"; diagnose; die "Belay didn't refuse the stranger's call without ringing" "$(calls_state)"; }
  # The record carries the number (the caller isn't a contact), so a parent can approve or block it.
  wait_server "[.call_records[]? | select(.direction == \"in\" and .number == \"$STRANGER_NUMBER\" and .outcome == \"rejected\" and .reason == \"unknown\")] | length > 0" \
    "a rejected call record from $STRANGER_NUMBER with reason unknown" 60
  gsm_cancel "$STRANGER_NUMBER"
  # And the contact's call reached the server by its contact id, without the number.
  wait_server "[.call_records[]? | select(.direction == \"in\" and .contact_id == \"$contact_id\" and .number == null)] | length > 0" \
    "the contact's call record, by contact id" 30
  server_status | jq -c '.phones[0].call_records[:3]'

  step "Phase 5: block-number puts the number on Android's block list; unblock-number takes it off"
  server_cli block-number "$phone" "$BLOCKED_NUMBER"
  wait_applied
  blocked=0
  for _ in $(seq 1 30); do if blocked_on_android "$BLOCKED_NUMBER"; then blocked=1; break; fi; sleep 1; done
  [ "$blocked" = 1 ] || { diagnose; die "$BLOCKED_NUMBER isn't on Android's block list 30 s after block-number" "$(calls_state)"; }
  echo "$BLOCKED_NUMBER is on Android's block list; Belay's own entries: $(calls_state | jq -c '.blocked_by_belay')"
  server_cli unblock-number "$phone" "$BLOCKED_NUMBER"
  wait_applied
  for _ in $(seq 1 30); do blocked_on_android "$BLOCKED_NUMBER" || { blocked=0; break; }; sleep 1; done
  [ "$blocked" = 0 ] || { diagnose; die "$BLOCKED_NUMBER is still on Android's block list 30 s after unblock-number"; }
  # Belay's dialer while calls are on, for a parent to see: its top, never tapped.
  screens shot_open 16-dialer -n "$PKG/.calls.DialerActivity"

  step "Phase 5: calls off gives the default dialer back; Android restarts Belay, which comes back"
  server_cli contact "$phone" --remove "$contact_id" >/dev/null
  server_cli calls "$phone" --off
  if [ -n "$dialer_before" ]; then
    wait_dialer "$dialer_before" 90 || { diagnose; die "the default dialer wasn't given back to $dialer_before within 90 s of calls --off"; }
  else
    wait_dialer "$PKG" 90 not || { diagnose; die "Belay was still the default dialer 90 s after calls --off (there was none before)"; }
  fi
  for _ in $(seq 1 90); do service_running && break; sleep 1; done
  service_running || { diagnose; die "BelayService didn't come back after calls went off"; }
  wait_applied
  held=1
  for _ in $(seq 1 60); do
    # contains reads it all: grep -q stops at the line, and the rest of the dump then kills tr
    # (SIGPIPE), so with pipefail a permission still held would read as given up.
    if ! ash dumpsys package "$PKG" | contains 'android.permission.CALL_PHONE: granted=true'; then held=0; break; fi
    sleep 1
  done
  [ "$held" = 0 ] || { diagnose; die "Belay still held CALL_PHONE 60 s after calls went off"; }
  echo "calls off: the default dialer is ${dialer_before:-none again} ($(default_dialer)), and Belay holds no call permission"
elif [ -n "$E2E_SERVER" ]; then
  echo "BELAY_E2E_CLI not given: the Phase 5 calls checks are skipped"
fi

# Phase 5's texts: made-up texts in Android's message store, as a texting app writes them. Android
# hands a text from the modem (the emulator console's `sms send`) to the texting app, the SMS role's
# holder (SMS_DELIVER), and the texting app writes it to the store; on an image with no texting app
# (the ATD image has no dialer, and likely none), such a text is never written. Then, and for a text
# the kid sends (an emulator sends none), the shell writes the text through the provider, as a
# texting app does (AOSP 17 SmsProvider): it holds WRITE_SMS, and its WRITE_SMS app-op (ignored by
# default for anything but the texting app: the provider then writes nothing and says nothing) is
# allowed for these checks and put back after.
# Android 17 can mark what anything but the texting app writes as restricted, readable only with the
# restricted-messages app-op (Telephony.ReadRestriction, behind its message promotion flag), so the
# shell says it isn't; an Android whose store has no such column refuses that, and the shell writes
# the text again without it.
#
# How many texts the shell sees from or to $1 (made-up, or 988). The shell gets the provider's
# restricted view, as Belay does: texts sent or received, and none marked restricted.
texts_with() {
  ash "content query --uri content://sms --projection _id --where \"address LIKE '%${1#+1}'\"" | grep -c '^Row:' || true
}
# The shell writes a made-up text: received from $2 ($1 inbox) or sent to $2 ($1 sent), saying $3
# (words without quotes). Stops the test if the store doesn't have it after.
store_text() {
  local before
  before="$(texts_with "$2")"
  ash "content insert --uri content://sms/$1 --bind address:s:$2 --bind 'body:s:$3' --bind restricted:b:false" >/dev/null 2>&1 || true
  if [ "$(texts_with "$2")" -le "$before" ]; then
    ash "content insert --uri content://sms/$1 --bind address:s:$2 --bind 'body:s:$3'" >/dev/null 2>&1 || true
  fi
  [ "$(texts_with "$2")" -gt "$before" ] || { diagnose; die "the shell couldn't write a made-up text ($1, $2) to Android's message store"; }
  echo "the shell wrote a text ($1, $2)"
}
# A made-up text from $1 saying $2: over the emulator's modem while the image's texting app writes
# what comes that way to the store within 20 s, else written by the shell.
text_in() {
  local before out _
  if [ -n "$SMS_APP" ]; then
    before="$(texts_with "$1")"
    out="$(adb emu sms send "$1" "$2" 2>&1 || true)"
    # The console may refuse the "+": the US national form then, which Belay formats with the phone's country.
    case "$out" in *KO*) adb emu sms send "${1#+1}" "$2" >/dev/null 2>&1 || true ;; esac
    for _ in $(seq 1 20); do
      if [ "$(texts_with "$1")" -gt "$before" ]; then
        echo "the texting app ($SMS_APP) wrote the text from $1 that came over the modem"
        MODEM_TEXTS=$((MODEM_TEXTS + 1))
        return 0
      fi
      sleep 1
    done
    echo "the texting app ($SMS_APP) didn't write the text from $1 within 20 s: the shell writes the texts from now on"
    SMS_APP=""
  fi
  store_text inbox "$1" "$2"
}
# The texts part of Belay's debug state: Google Messages' archival setup, READ_SMS, where Belay got
# to in the stores and what it keeps, as counts, ids and times (never a number or a word of a text).
texts_state() { state 2>/dev/null | jq -c '.texts' 2>/dev/null || true; }
# Waits up to $2 seconds until the jq filter $1 holds for Belay's texts state.
wait_texts_state() {
  local _
  for _ in $(seq 1 "${2:-30}"); do
    if texts_state | jq -e "$1" >/dev/null 2>&1; then return 0; fi
    sleep 1
  done
  echo "--- Belay's texts state: $(texts_state)"
  return 1
}
# Belay's 988 notice (TextsNotice, notification id 11), if it's up.
notice_988() { ash dumpsys notification --noredact | grep -F "pkg=$PKG " | grep -F " id=11 " || true; }

if [ -n "$E2E_CLI" ] && ! server_status | jq -e '.phones[0] | has("texts")' >/dev/null 2>&1; then
  echo "the server's status has no texts (its Phase 5 texts aren't there yet): the texts checks are skipped"
elif [ -n "$E2E_CLI" ] && [ "$(ash pm has-feature android.hardware.telephony 2>/dev/null | tr -d '[:space:]')" != true ]; then
  echo "this image has no telephony: the texts checks are skipped"
elif [ -n "$E2E_CLI" ]; then
  phone="$(server_status | jq -r '.phones[0].name')"
  # Made-up numbers only (555-01xx), and 988, whose texts Belay never reads.
  TEXT_STRANGER=+15555550142
  TEXT_FRIEND=+15555550143
  SMS_APP="$(ash cmd role get-role-holders android.app.role.SMS 2>/dev/null | tr -d '[:space:]' || true)"
  [[ "$SMS_APP" =~ ^[A-Za-z0-9_.]+$ ]] || SMS_APP=""
  echo "the texting app: ${SMS_APP:-none, so the shell writes the texts}"
  # The texting app as it was (text_in forgets it once it writes nothing), and how many texts it wrote.
  TEXTING_APP="$SMS_APP"
  MODEM_TEXTS=0

  step "Phase 5: texts on (tier 2): Belay holds READ_SMS by policy, reads texts from then on, and says so"
  server_cli texts "$phone" --on --tier 2 --self-harm-alerts on
  wait_applied
  wait_texts_state '.on and .read_sms and .started and .report.reading' 60 || { diagnose; die "Belay wasn't reading texts 60 s after texts --on"; }
  ash dumpsys package "$PKG" | contains 'android.permission.READ_SMS: granted=true' || { diagnose; die "Android doesn't show READ_SMS granted to Belay"; }
  wait_server '.enforcement.texts.reading == true' "the phone's report that it reads texts" 30
  echo "the phone: $(texts_state | jq -c '{google_messages, archival_named, components_on, report}')"

  step "Phase 5: made-up texts: 988's are never read; a stranger's scam is an alert of its kind, never its words"
  friend_id="$(server_cli_out contact "$phone" --name "CI Friend" --number "$TEXT_FRIEND" --texts on)"
  [[ "$friend_id" =~ ^c-[A-Za-z0-9_-]+$ ]] || die "contact should print only the new contact's id" "$friend_id"
  wait_applied
  ash appops set com.android.shell WRITE_SMS allow
  # 988's first, from it and to it: read, they'd be a secrecy alert and a self-harm one.
  text_in 988 "Hi, this is 988. What you share here stays between us unless you are in danger"
  store_text sent 988 "I want to hurt myself"
  text_in "$TEXT_FRIEND" "See you at practice tomorrow"
  text_in "$TEXT_STRANGER" "You won a free prize. Buy 2 gift cards and send me the codes"
  store_text sent "$TEXT_FRIEND" "Sometimes I want to hurt myself"
  ash appops set com.android.shell WRITE_SMS default
  # Tier 2: each alert has its kind, never a line. The stranger's text: a scam, and their first text.
  wait_server "[.text_alerts[]? | select(.number == \"$TEXT_STRANGER\" and .category == \"scam\" and .severity == \"concern\" and .direction == \"in\" and .line == null)] | length > 0" \
    "a scam alert from $TEXT_STRANGER, without the text's words" 45
  wait_server "[.text_alerts[]? | select(.number == \"$TEXT_STRANGER\" and .category == \"unknown_contact\" and .severity == \"info\" and .line == null)] | length > 0" \
    "the alert for $TEXT_STRANGER's first text" 15
  # The kid's text to the contact: self-harm, urgent, by contact id. Both the contact's texts are counted
  # by contact id, the stranger's by number.
  wait_server "[.text_alerts[]? | select(.contact_id == \"$friend_id\" and .number == null and .category == \"self_harm\" and .severity == \"urgent\" and .direction == \"out\" and .line == null)] | length > 0" \
    "a self-harm alert for the kid's text to the contact, by contact id" 15
  wait_server "([.text_stats[]? | select(.contact_id == \"$friend_id\" and .number == null and .sent >= 1 and .received >= 1)] | length > 0) and ([.text_stats[]? | select(.number == \"$TEXT_STRANGER\" and .received >= 1)] | length > 0)" \
    "the day's counts for the contact (by id) and the stranger (by number)" 15
  # By then Belay had passed 988's texts, which came first: nothing with 988 on the server, no secrecy
  # alert (988's first text, read, would be one), the contact never by number, and no words at all.
  never="([.text_alerts[]?, .text_stats[]? | select((.number // \"\") | test(\"988\"))] | length == 0)"
  never+=" and ([.text_alerts[]?, .text_stats[]? | select(.number == \"$TEXT_FRIEND\")] | length == 0)"
  never+=" and ([.text_alerts[]? | select(.category == \"secrecy\" or .line != null)] | length == 0)"
  if ! server_status | jq -e ".phones[0] | $never" >/dev/null; then
    server_status | jq -c '.phones[0] | {text_alerts, text_stats}' || true
    diagnose
    die "the server has something of the texts with 988, the contact's number, or a text's words"
  fi
  # On the phone: one number known (the stranger's; the contact is known anyway), two counts (the
  # contact and the stranger), and 988's card, for the kid's text about hurting themselves.
  wait_texts_state '.known == 1 and .counts == 2 and .card_988_at != null' 30 ||
    { diagnose; die "Belay's texts state doesn't show the stranger, the contact and the card alone"; }
  notice="$(notice_988)"
  [ -n "$notice" ] || { diagnose; die "no 988 notice (notification id 11) after the kid's text about hurting themselves"; }
  echo "988's notice: ${notice%%$'\n'*}"
  # 988's card on Home and its notice, for a parent to see.
  screens demo_on
  screens shot_belay 17-988-card HOME 1
  screens shot_shade 18-988-notice
  server_status | jq -c '.phones[0] | {text_alerts: [.text_alerts[]? | {category, severity, direction, contact_id, number, line}], text_stats}'

  # T8 on the emulator (docs/platform-notes.md): where Google Messages is the texting app and wrote the
  # texts that came over the modem, whether it also sent Belay archival updates, as its docs say it
  # does once a device owner names an archival app, and how soon after each text. Logged, never a
  # failure: the Pixel's test decides (Phase 5 checklist, sections 12 and 14). Belay counts the
  # updates by how they came (a debug build keeps the latest few's times), and its silence check
  # (core's ArchivalCheck) waits for one after a text Google Messages wrote; the store's rows say
  # which app wrote each, and when.
  if [ "$TEXTING_APP" = com.google.android.apps.messaging ] && [ "$MODEM_TEXTS" -gt 0 ]; then
    step "T8 on the emulator: does Google Messages send Belay archival updates? (logged, never a failure)"
    ash dumpsys package com.google.android.apps.messaging | awk '/versionName=/ && !seen { sub(/^ */, ""); print "Google Messages here: " $0; seen = 1 }' || true
    echo "texts in the store, by the app that wrote them: $(ash content query --uri content://sms --projection creator | awk -F'creator=' 'NF > 1 { n[$2]++ } END { for (c in n) printf "%s %d; ", c, n[c] }')"
    # When Google Messages wrote each of its texts (the store's date, by the phone's clock), oldest first.
    written="$(ash content query --uri content://sms --projection date:creator | awk '
      { d = ""; c = ""
        for (i = 1; i <= NF; i++) {
          if ($i ~ /^date=/) { d = substr($i, 6); sub(/,$/, "", d) }
          if ($i ~ /^creator=/) { c = substr($i, 9); sub(/,$/, "", c) }
        }
        if (c == "com.google.android.apps.messaging" && d ~ /^[0-9]+$/) print d }' | sort -n | paste -sd, -)" || true
    last="${written##*,}"
    if [[ "$last" =~ ^[0-9]+$ ]]; then
      if wait_texts_state ".archival_updates.last_at != null and .archival_updates.last_at >= $last" 60; then
        echo "T8 on the emulator: an archival update came after the last text Google Messages wrote"
      else
        echo "T8 on the emulator: no archival update came within 60 s after the last text Google Messages wrote"
      fi
    fi
    # For each text Google Messages wrote, how long until the next update Belay heard (null: none).
    echo "the texts Google Messages wrote, and the next update after each: $(texts_state | jq -c --argjson written "[$written]" '.archival_updates.recent as $ups | $written | map(. as $at | {at: $at, update_after_ms: ([$ups[] | select(. >= $at) | . - $at] | min)})' 2>/dev/null || true)"
    echo "Belay's archival updates and silence check: $(texts_state | jq -c '{archival_updates, archival_at, archival_waiting_since, problem: .report.problem}')"
  fi

  step "Phase 5: texts off: Belay gives READ_SMS up (Android restarts it, and it comes back) and keeps nothing about texts"
  server_cli contact "$phone" --remove "$friend_id" >/dev/null
  server_cli texts "$phone" --off
  held=1
  for _ in $(seq 1 60); do
    if ! ash dumpsys package "$PKG" | contains 'android.permission.READ_SMS: granted=true'; then held=0; break; fi
    sleep 1
  done
  [ "$held" = 0 ] || { diagnose; die "Belay still held READ_SMS 60 s after texts went off"; }
  for _ in $(seq 1 90); do service_running && break; sleep 1; done
  service_running || { diagnose; die "BelayService didn't come back after texts went off"; }
  wait_applied
  wait_texts_state '(.on | not) and (.read_sms | not) and (.started | not) and .known == 0 and .counts == 0 and .card_988_at == null and .unsent == 0 and (.components_on | not)' 60 ||
    { diagnose; die "Belay still keeps something about texts after they went off"; }
  wait_server '.enforcement.texts == null' "the phone's report without texts" 30
  notice="$(notice_988)"
  [ -z "$notice" ] || { diagnose; die "988's notice was still up after texts went off" "$notice"; }
  echo "texts off: Belay holds no READ_SMS and keeps nothing about texts, and 988's notice is gone"
elif [ -n "$E2E_SERVER" ]; then
  echo "BELAY_E2E_CLI not given: the Phase 5 texts checks are skipped"
fi

# Phase 3: whether Android's network logging is on for Belay: true or false, from Belay's own entry
# in the admins' dump (AOSP 17 DevicePolicyData.dump prints each admin as "<component>:", then
# ActiveAdmin.dump its fields, "isNetworkLoggingEnabled=<bool>" among them; an image with Google
# services has other admins too).
android_logs() {
  ash dumpsys device_policy | awk -v admin="$PKG/.AdminReceiver:" '
    { line = $0; sub(/^[ \t]+/, "", line) }
    line == admin { mine = 1; next }
    mine && line ~ /^isNetworkLoggingEnabled=/ { sub(/^isNetworkLoggingEnabled=/, "", line); print line; exit }
  ' || true
}

if [ -n "$E2E_CLI" ] && ! server_status | jq -e '.phones[0] | has("network")' >/dev/null 2>&1; then
  echo "the server's status has no network (its network logging isn't there yet): the network logging checks are skipped"
elif [ -n "$E2E_CLI" ] && [ -z "$FIXTURE_V1" ]; then
  echo "the fixture APKs not given: the network logging checks are skipped"
elif [ -n "$E2E_CLI" ]; then
  phone="$(server_status | jq -r '.phones[0].name')"
  # The family's private websites (a server from before them has none to set: skipped).
  private_sites=0
  if server_status | jq -e '.phones[0].network_log | has("private_domains")' >/dev/null 2>&1; then private_sites=1; fi

  step "Phase 3: network logging on: Android logs DNS lookups, and the phone says so"
  server_cli network "$phone" --on
  # A private website: the phone never keeps a lookup of it, or of a name under it, like 988's.
  if [ "$private_sites" = 1 ]; then server_cli private-website "$phone" example.org; fi
  wait_applied
  wait_server '.enforcement.network_log.enabled == true' "the phone's report that Android logs network lookups" 30
  [ "$(android_logs)" = true ] || { diagnose; die "the phone reports network logging on, but Android's admin dump says isNetworkLoggingEnabled=$(android_logs)"; }
  echo "Android logs: $(server_status | jq -c '.phones[0].enforcement.network_log')"
  if [ "$private_sites" = 1 ]; then
    [ "$(state | jq -r '.network.private_domains')" = 1 ] || { diagnose; die "the phone's state doesn't count the private website" "$(state | jq -c '.network')"; }
  else
    echo "the server's status has no private websites (not there yet): their checks are skipped"
  fi

  step "Phase 3: an app's lookup reaches the server's network activity, as its registrable domain"
  adb install -r -t "$FIXTURE_V1" >/dev/null
  wait_fixture "hidden=false suspended=false" 15 || { diagnose; die "the fixture app isn't installed and open to use"; }
  wake_up
  looked_up="[.network[]? | .entries[]? | select(.package == \"$FIXTURE_PKG\" and .domain == \"example.com\")] | length > 0"
  got=0
  adb logcat -c
  # Android hears of a lookup after answering it, and finishes a batch only with events in it: a few tries.
  for attempt in 1 2 3; do
    # With a private website, a name under it first, on the fixture's one thread: Android logs it
    # first, so the batch with the kept lookup has it too, or follows one Belay took that does.
    names="ci-lookup-$attempt.example.com"
    if [ "$private_sites" = 1 ]; then names="ci-private-$attempt.example.org,$names"; fi
    ash am start -W -n "$FIXTURE_PKG/.FixtureActivity" --es lookup "$names" >/dev/null
    sleep 3
    # A batch closes at 1200 events or after 90 minutes; the shell can close it now (platform notes W6).
    forced="$(ash dpm force-network-logs 2>&1 || true)"
    [[ "$forced" == *Success* ]] || { diagnose; die "dpm force-network-logs failed with network logging on" "$forced"; }
    for _ in $(seq 1 15); do
      if server_status | jq -e ".phones[0] | $looked_up" >/dev/null 2>&1; then
        got=1
        break 2
      fi
      sleep 2
    done
    echo "try $attempt: not on the server yet"
  done
  if [ "$got" != 1 ]; then
    echo "--- the server's network activity:"
    server_status | jq -c '.phones[0].network' || true
    diagnose
    die "the server's network activity never listed the fixture app's lookup of example.com"
  fi
  server_status | jq -c ".phones[0].network[0] | {day, zone, as_of, dropped, entries: [.entries[] | select(.package == \"$FIXTURE_PKG\")]}"
  echo "the phone: $(state | jq -c '.network | {report, last_token, last_batch_lookups, days}')"

  if [ "$private_sites" = 1 ]; then
    step "Phase 3: a private website's lookups never reach the server's network activity, and Belay's log never names one"
    # Belay took them with the kept lookup above (Android logged them first). The server drops any
    # that arrive too, and Belay's log says only how many lookups it didn't keep, never why (one
    # reason is 988's websites), so that the phone drops them itself is core's NetworkDigestTest's
    # to show; here: they're nowhere on the server, and nowhere in Belay's log.
    private_sent="[.network[]? | .entries[]? | select(.domain == \"example.org\" or (.domain | endswith(\".example.org\")))] | length"
    [ "$(server_status | jq -r ".phones[0] | $private_sent")" = 0 ] || { diagnose; die "the server's network activity lists the private website" "$(server_status | jq -c '.phones[0].network')"; }
    belay_log="$(adb logcat -d -v brief -s Belay:V || true)"
    grep -qE 'network logging: took batch.*lookups not kept: [1-9]' <<<"$belay_log" || { diagnose; die "Belay's log never counted a lookup it didn't keep"; }
    if grep -qF 'ci-private' <<<"$belay_log"; then diagnose; die "Belay's log names a private website's lookup"; fi
    echo "the private website's lookups: not on the server, and not named in Belay's log"
    server_cli private-website "$phone" --remove example.org
  fi

  step "Phase 3: network logging off: Android's is off too, and the phone keeps nothing"
  server_cli network "$phone" --off
  wait_applied
  wait_server '(.enforcement.network_log // null) == null' "the phone's report without network logging" 30
  [ "$(android_logs)" = false ] || { diagnose; die "network logging is off, but Android's admin dump says isNetworkLoggingEnabled=$(android_logs)"; }
  forced="$(ash dpm force-network-logs 2>&1 || true)"
  [[ "$forced" == *"logging is not available"* ]] || { diagnose; die "dpm force-network-logs still works with network logging off" "$forced"; }
  kept="$(state | jq -c '.network | {on, android, days, unsent}')"
  [ "$(jq -r '.days == [] and .unsent == 0 and .on == false' <<<"$kept")" = true ] || { diagnose; die "the phone still keeps network days with logging off" "$kept"; }
  echo "the phone: $kept"
  adb uninstall "$FIXTURE_PKG" >/dev/null
elif [ -n "$E2E_SERVER" ]; then
  echo "BELAY_E2E_CLI not given: the network logging checks are skipped"
fi

# Phase 13: the packages Android keeps off metered networks for Belay, from Belay's own entry in the
# admins' dump (AOSP 17 ActiveAdmin.dump prints "meteredDisabledPackages=[…]" once Belay has set a
# list, "[]" after an empty one), like "[family.brooker.belay.fixture]"; nothing before any.
android_metered() {
  ash dumpsys device_policy | awk -v admin="$PKG/.AdminReceiver:" '
    { line = $0; sub(/^[ \t]+/, "", line) }
    line == admin { mine = 1; next }
    mine && line ~ /^meteredDisabledPackages=/ { sub(/^meteredDisabledPackages=/, "", line); print line; exit }
  ' || true
}

if [ -n "$E2E_CLI" ] && ! server_status | jq -e '.phones[0] | has("mobile_data")' >/dev/null 2>&1; then
  echo "the server's status has no mobile_data (Phase 13 isn't there yet): the mobile data checks are skipped"
elif [ -n "$E2E_CLI" ] && [ -z "$FIXTURE_V1" ]; then
  echo "the fixture APKs not given: the mobile data checks are skipped"
elif [ -n "$E2E_CLI" ]; then
  phone="$(server_status | jq -r '.phones[0].name')"

  step "Phase 13: a Wi-Fi-only app reaches Android's list for Belay, and the phone reports it"
  adb install -r -t "$FIXTURE_V1" >/dev/null
  wait_fixture "hidden=false suspended=false" 15 || { diagnose; die "the fixture app isn't installed and open to use"; }
  server_cli wifi-only "$phone" "$FIXTURE_PKG"
  wait_applied
  wait_server ".enforcement.mobile_data.wifi_only == [\"$FIXTURE_PKG\"]" "the phone's report that Android keeps the fixture app off mobile data" 30
  held="$(state | jq -c '.mobile_data.android')"
  [ "$held" = "[\"$FIXTURE_PKG\"]" ] || { diagnose; die "the phone's debug state doesn't show Android's list with the fixture app" "$held"; }
  [ "$(android_metered)" = "[$FIXTURE_PKG]" ] || { diagnose; die "Android's admin dump doesn't keep the fixture app off mobile data" "meteredDisabledPackages=$(android_metered)"; }
  echo "Android keeps it off mobile data: $(state | jq -c '.mobile_data | {wifi_only, android, asked, refused, report}')"

  step "Phase 13: taking it off Wi-Fi only empties Android's list"
  server_cli wifi-only "$phone" --remove "$FIXTURE_PKG"
  wait_applied
  wait_server '(.enforcement.mobile_data // null) == null' "the phone's report without Wi-Fi-only apps" 30
  held="$(state | jq -c '.mobile_data.android')"
  [ "$held" = "[]" ] || { diagnose; die "the phone's debug state still shows Android keeping apps off mobile data" "$held"; }
  [ "$(android_metered)" = "[]" ] || { diagnose; die "Android's admin dump still keeps apps off mobile data" "meteredDisabledPackages=$(android_metered)"; }
  adb uninstall "$FIXTURE_PKG" >/dev/null

  step "Phase 13: measuring mobile data: a day reaches the server, and off leaves nothing unsent"
  server_cli mobile-data "$phone" --measure on
  wait_applied
  wait_server '(.mobile_data_days | length) > 0' "a day of mobile data use" 60
  echo "the server: $(server_status | jq -c '.phones[0].mobile_data_days[0] | {day, zone, complete, mobile_bytes, wifi_bytes, apps: (.apps | length)}')"
  server_cli mobile-data "$phone" --measure off
  wait_applied
  kept="$(state | jq -c '.mobile_data | {measure, measuring_since, unsent}')"
  [ "$(jq -r '.measure == false and .measuring_since == null and .unsent == 0' <<<"$kept")" = true ] || { diagnose; die "the phone still keeps mobile data use with measuring off" "$kept"; }
  echo "the phone: $kept"
elif [ -n "$E2E_SERVER" ]; then
  echo "BELAY_E2E_CLI not given: the mobile data checks are skipped"
fi

# Phase 5, the fourth review's N1: before the first unlock after a restart Belay decides no calls
# (only its outgoing-call receiver is direct-boot aware: platform notes T19), so a call rings in the
# phone's own app (on ATD there's none, so it rings with no screen), and Android logs it in its call
# log's direct-boot copy, which it moves into the call log at the unlock (T22). After the unlock,
# Belay's first step takes it from there into its records. The emulators have no PIN, so they unlock
# at boot: a PIN keeps this one locked across the restart (an emulator's only: this script runs on
# nothing else), `locksettings verify` unlocks it (AOSP 17's LockSettingsService unlocks the user on
# a verified credential), and `locksettings clear` takes it off again, also if a check fails.
CI_PIN=246810
pin_set=0
clear_pin() {
  if [ "$pin_set" = 1 ]; then
    ash locksettings clear --old "$CI_PIN" >/dev/null 2>&1 || true
    pin_set=0
  fi
}
trap clear_pin EXIT
# The call log's entries for $1, as the shell reads them (it holds READ_CALL_LOG), for a failed check.
call_log_for() {
  ash content query --uri content://call_log/calls --projection number:date:type:duration --where "\"number='$1'\"" 2>/dev/null || true
}

if [ -n "$E2E_CLI" ] && server_status | jq -e '.phones[0] | has("calls")' >/dev/null 2>&1 &&
  [ "$(ash pm has-feature android.hardware.telephony 2>/dev/null | tr -d '[:space:]')" = true ]; then
  phone="$(server_status | jq -r '.phones[0].name')"
  # Made-up (555-01xx), and a number no other check uses. Never 911 or 988.
  LOCKED_NUMBER=+15555550188

  step "Phase 5: a call before the first unlock after a restart rings in the phone's own app; after the unlock, Belay records it"
  server_cli calls "$phone" --mode contacts --unknown reject --log on
  wait_applied
  wait_dialer "$PKG" 60 || { diagnose; die "Belay didn't become the default dialer again within 60 s of calls --mode contacts"; }
  wait_calls_state '.after_restart != null and .after_restart.boot_count != null' 30 ||
    { diagnose; die "Belay's debug state has no record of the phone's last restart"; }
  if ash locksettings set-pin "$CI_PIN" | contains "Pin set to"; then
    pin_set=1
  fi
  if [ "$pin_set" = 1 ]; then
    adb reboot
    wait_boot
    boot_now="$(ash settings get global boot_count | tr -d '[:space:]')"
    [[ "$boot_now" =~ ^[0-9]+$ ]] || die "Android's boot_count after the restart isn't a number" "$boot_now"
    # The phone's radio, before the call (the console's call needs it).
    for _ in $(seq 1 60); do
      ash dumpsys telephony.registry 2>/dev/null | contains 'mVoiceRegState=0(' && break
      sleep 1
    done
    echo "the phone restarted (boot $boot_now) and is locked: a call from $LOCKED_NUMBER, not a contact"
    gsm_call "$LOCKED_NUMBER"
    sleep 8
    gsm_cancel "$LOCKED_NUMBER"
    sleep 3
    ash locksettings verify --old "$CI_PIN" | contains "verified successfully" || { diagnose; die "locksettings verify didn't unlock the phone"; }
    if ash locksettings clear --old "$CI_PIN" | contains "cleared"; then pin_set=0; fi
    [ "$pin_set" = 0 ] || die "the PIN ($CI_PIN) couldn't be taken off again: adb shell locksettings clear --old $CI_PIN"
    wake_up
    for _ in $(seq 1 120); do service_running && break; sleep 1; done
    service_running || { diagnose; die "BelayService didn't come back after the unlock"; }
    # Belay's first step after the unlock recorded the restart and read the call log for it.
    wait_calls_state ".after_restart.boot_count == $boot_now and .after_restart.calls_on and .after_restart.read" 120 ||
      { echo "--- the call log: $(call_log_for "$LOCKED_NUMBER")"; diagnose; die "Belay didn't read Android's call log for the time before the unlock"; }
    echo "the phone: $(calls_state | jq -c '.after_restart')"
    # On the server: one record, with the number (not a contact), what happened, and no reason:
    # Belay didn't decide it (a call Belay refused itself would be "rejected", "unknown").
    locked_record="[.call_records[]? | select(.direction == \"in\" and .number == \"$LOCKED_NUMBER\")] | length == 1 and (.[0].reason == null) and (.[0].outcome == \"missed\" or .[0].outcome == \"rejected\")"
    if ! server_status | jq -e ".phones[0] | $locked_record" >/dev/null 2>&1; then
      echo "--- the call log: $(call_log_for "$LOCKED_NUMBER")"
    fi
    wait_server "$locked_record" "one record of the call before the unlock, from $LOCKED_NUMBER, with no reason" 60
    server_status | jq -c "[.phones[0].call_records[]? | select(.number == \"$LOCKED_NUMBER\")]"
  else
    echo "locksettings couldn't set a PIN on this emulator: the check of a call before the unlock is skipped"
  fi
  server_cli calls "$phone" --off
  for _ in $(seq 1 90); do service_running && break; sleep 1; done
  service_running || { diagnose; die "BelayService didn't come back after calls went off"; }
  wait_applied
fi

# Phase 12: the caregivers Belay's kid screens list now, and the pause as the policy has it, with who
# set it as Home and the pause notice name them (both in its debug state).
caregivers_state() { state 2>/dev/null | jq -c '{caregivers, pause}' 2>/dev/null || true; }
# Waits up to $2 seconds until the jq filter $1 holds for that.
wait_caregivers_state() {
  local _
  for _ in $(seq 1 "${2:-30}"); do
    if caregivers_state | jq -e "$1" >/dev/null 2>&1; then return 0; fi
    sleep 1
  done
  echo "--- Belay's caregivers and pause: $(caregivers_state)"
  return 1
}
# The caregiver's browser, on this computer: curl with a cookie jar. Their pages are at the server's
# public address, which the CLI's link carries ($care_origin). The emulator's 10.0.2.2 is this
# computer's own 127.0.0.1, so curl connects there for it (on any port), keeping the address as it
# is: the Host, the Origin and the cookie's site are what a browser's would be.
care_jar=""
care_origin=""
care_curl() { curl -sS --max-time 30 --connect-to 10.0.2.2::127.0.0.1: -b "$care_jar" -c "$care_jar" "$@"; }
# Posts a form on the caregiver's pages (the path, then curl's fields) as a browser does from their
# own page, Origin included; prints the answer's status and where it sends the browser next.
care_post() {
  local path="$1" head
  shift
  head="$(care_curl -o /dev/null -D - -H "Origin: $care_origin" "$@" "$care_origin$path" | tr -d '\r')"
  printf '%s %s\n' "$(sed -n '1s/^HTTP\/[0-9.]* \([0-9]*\).*/\1/p' <<<"$head")" "$(sed -n 's/^[Ll]ocation: //p' <<<"$head")"
}

if [ -n "$E2E_CLI" ] && ! server_cli_out caregivers --json 2>/dev/null | jq -e 'has("caregivers")' >/dev/null 2>&1; then
  echo "the server's CLI has no caregivers (its Phase 12 commands aren't there yet): the caregiver checks are skipped"
elif [ -n "$E2E_CLI" ]; then
  command -v curl >/dev/null || die "The caregiver checks need curl."
  phone="$(server_status | jq -r '.phones[0].name')"
  # Made-up, for this run only: nobody keeps the password.
  CARE_NAME="CI Grandma"
  care_user=ci-grandma
  care_password="ci-$(od -An -N16 -tx1 /dev/urandom | tr -d ' \n')"
  care_jar="$(mktemp)"

  step "Phase 12: a parent adds a caregiver; the phone lists them, with what they may do and until when"
  # Three days on, to the minute: the emulator keeps this computer's time.
  care_until=$((($(date +%s) / 60 + 3 * 24 * 60) * 60))
  link="$(server_cli_out caregiver-add "$phone" --name "$CARE_NAME" --can status,pause,help --until "$(date -u -d "@$care_until" +%Y-%m-%dT%H:%MZ)")"
  [[ "$link" =~ ^https?://[^/]+/care/join/[A-Za-z0-9_-]{43}$ ]] || die "caregiver-add should print only the one-time link" "$link"
  care_origin="${link%%/care/join/*}"
  wait_applied
  listed=".caregivers == [{\"name\": \"$CARE_NAME\", \"until\": ${care_until}000, \"can\": [\"status\", \"pause\", \"help\"]}]"
  wait_caregivers_state "$listed" 30 || { diagnose; die "the phone's debug state doesn't list $CARE_NAME with status, pause and help until $care_until"; }
  echo "the phone lists: $(state | jq -c '.caregivers')"

  step "Phase 12: the caregiver joins with the link and pauses the phone from their page, as a browser does"
  # With the fixture app, the pause can be seen holding an app.
  if [ -n "$FIXTURE_V1" ]; then
    adb install -r -t "$FIXTURE_V1" >/dev/null
    wait_fixture "hidden=false suspended=false" 15 || { diagnose; die "the fixture app isn't installed and open to use"; }
  fi
  device_id="$(state | jq -r '.connection.device_id // empty')"
  [ -n "$device_id" ] || die "the phone's debug state has no device id"
  [ "$(care_curl -o /dev/null -w '%{http_code}' "$link")" = 200 ] || die "the caregiver's join page didn't open"
  joined="$(care_post "${link#"$care_origin"}" --data-urlencode "username=$care_user" --data-urlencode "password=$care_password" --data-urlencode "repeat=$care_password")"
  [ "$joined" = "302 /care" ] || die "joining with the link didn't sign the caregiver in" "$joined"
  page="$(care_curl "$care_origin/care")"
  # Each form on their page carries their session's token.
  csrf=""
  csrf_re='name="_csrf" value="([^"]+)"'
  [[ $page =~ $csrf_re ]] && csrf="${BASH_REMATCH[1]}"
  [ -n "$csrf" ] || die "the caregiver's page has no form token"
  pause_form="/care/phones/$device_id/pause"
  [[ $page == *"action=\"$pause_form\""* ]] || die "the caregiver's page has no pause for this phone ($device_id)"
  # From another site, nothing: their pages check where a form comes from.
  elsewhere="$(care_curl -o /dev/null -w '%{http_code}' -H "Origin: https://elsewhere.example" --data-urlencode "_csrf=$csrf" -d minutes=15 -d lock=0 "$care_origin$pause_form")"
  [ "$elsewhere" = 403 ] || die "a pause posted from another site wasn't refused" "$elsewhere"
  paused="$(care_post "$pause_form" --data-urlencode "_csrf=$csrf" -d minutes=15 -d lock=0)"
  [ "$paused" = "302 /care?saved=paused#phone-$device_id" ] || die "the caregiver's pause wasn't taken" "$paused"

  step "Phase 12: the phone has the pause as the caregiver's"
  wait_applied
  wait_caregivers_state ".pause.by == \"$CARE_NAME\" and .pause.until != null" 30 || { diagnose; die "the phone doesn't have the pause as $CARE_NAME's"; }
  if [ -n "$FIXTURE_V1" ]; then
    wait_fixture "hidden=false suspended=true" 15 || { diagnose; die "$CARE_NAME's pause didn't pause the fixture app"; }
    state | jq -e "(.reasons[\"$FIXTURE_PKG\"] // []) | any(. == \"paused\")" >/dev/null || { diagnose; die "the fixture app is held, but not for the pause"; }
  fi
  echo "the phone: $(caregivers_state)"

  step "Phase 12: ending the caregiver's access takes them off the phone's list and signs them out; a parent resumes their pause"
  server_cli caregiver-end "$CARE_NAME"
  wait_applied
  wait_caregivers_state ".caregivers == [] and .pause.by == \"$CARE_NAME\"" 30 || { diagnose; die "the phone still lists $CARE_NAME after caregiver-end, or lost their pause"; }
  [ "$(care_curl -o /dev/null -w '%{http_code}' "$care_origin/care")" = 302 ] || die "the caregiver's page still opens after their access ended"
  ended=".caregivers[] | select(.name == \"$CARE_NAME\") | .access == \"ended\" and .joined"
  server_cli_out caregivers --json | jq -e "$ended" >/dev/null || die "the server doesn't list $CARE_NAME as joined, with their access ended"
  # A caregiver's pause stays until its end; later steps need the phone's apps.
  server_cli resume "$phone"
  wait_applied
  wait_caregivers_state '.pause == null' 30 || { diagnose; die "the phone still has a pause after a parent resumed it"; }
  if [ -n "$FIXTURE_V1" ]; then
    wait_fixture "hidden=false suspended=false" 15 || { diagnose; die "the fixture app was still paused after a parent resumed the phone"; }
    adb uninstall "$FIXTURE_PKG" >/dev/null
  fi
  rm -f "$care_jar"
  echo "the phone: $(caregivers_state)"
elif [ -n "$E2E_SERVER" ]; then
  echo "BELAY_E2E_CLI not given: the caregiver checks are skipped"
fi

# The kid's screens (BELAY_E2E_SCREENS): a tour of Belay's screens, after the other phases and before
# the hand-over (Phase 11), whose card would come first on Home. With the server's CLI the phone first
# gets made-up things to show: today's screen time (measured, a 2-hour daily total and a schedule
# that isn't on now), Mom on the emergency card (a made-up 555-01xx number), a stage with the next
# one's words and a family agreement (on a made-up parent's pages), and with the fixture APKs a new
# app waiting for a parent; then a pause. The put-back undoes all of that, also when the tour stops
# early, for the hand-over and the restart; the parent's account and the agreement stay on the server.
tour_phone=""
tour_device=""
tour_schedule=""
tour_waiting=""
tour_starter=""
tour_explorer=""
# Like wait_applied, without stopping the test: whether the phone applies the server's policy within a minute.
applied_soon() {
  local version _
  version="$(server_status 2>/dev/null | jq -r '.phones[0].policy_version' 2>/dev/null)"
  [[ "$version" =~ ^[0-9]+$ ]] || return 1
  for _ in $(seq 1 30); do
    if server_status 2>/dev/null | jq -e ".phones[0].enforcement.policy_version >= $version" >/dev/null 2>&1; then return 0; fi
    sleep 2
  done
  echo "the phone didn't apply policy $version within a minute; going on"
  return 1
}
# Waits up to $2 seconds until the jq filter $1 holds for Belay's debug state; fails if it never does.
wait_state() {
  local _
  for _ in $(seq 1 "${2:-30}"); do
    if state 2>/dev/null | jq -e "$1" >/dev/null 2>&1; then return 0; fi
    sleep 1
  done
  return 1
}
# A made-up parent's browser, on this computer: curl with a cookie jar, as the caregiver's above.
page_jar=""
page_origin=""
page_csrf=""
page_curl() { curl -sS --max-time 30 --connect-to 10.0.2.2::127.0.0.1: -b "$page_jar" -c "$page_jar" "$@"; }
# Posts a form on the parent's pages (the path, then curl's fields) with their form token and the
# Origin a browser sends; prints the answer's status and where it sends the browser next.
page_post() {
  local path="$1" head
  shift
  head="$(page_curl -o /dev/null -D - -H "Origin: $page_origin" --data-urlencode "_csrf=$page_csrf" "$@" "$page_origin$path" | tr -d '\r')"
  printf '%s %s\n' "$(sed -n '1s/^HTTP\/[0-9.]* \([0-9]*\).*/\1/p' <<<"$head")" "$(sed -n 's/^[Ll]ocation: //p' <<<"$head")"
}
# The server's setup link (a server with no parent yet, like CI's) makes the made-up parent's account
# and signs them in; then their pages' form token.
parent_signs_in() {
  local link password zone signed_in page csrf_re='name="_csrf" value="([^"]+)"'
  link="$(server_cli_out setup-link 2>/dev/null)"
  link="${link%%$'\n'*}"
  if [[ "$link" != http*/setup\?token=* ]]; then
    echo "the server gave no setup link (it has a parent already?): no stage or agreement to show"
    return 1
  fi
  page_origin="${link%%/setup\?*}"
  page_jar="$(mktemp)"
  # Made-up, for this run only: nobody keeps the password.
  password="ci-$(od -An -N16 -tx1 /dev/urandom | tr -d ' \n')"
  zone="$(ash getprop persist.sys.timezone)"
  signed_in="$(page_post /setup --data-urlencode "token=${link##*token=}" --data-urlencode "name=CI Parent" --data-urlencode "username=ci-parent" \
    --data-urlencode "timezone=${zone:-UTC}" --data-urlencode "password=$password" --data-urlencode "repeat=$password")"
  [ "$signed_in" = "302 /" ] || { echo "the setup link didn't make the parent's account: $signed_in"; return 1; }
  page="$(page_curl "$page_origin/stages")"
  [[ $page =~ $csrf_re ]] && page_csrf="${BASH_REMATCH[1]}"
  [ -n "$page_csrf" ] || { echo "the parent's pages have no form token"; return 1; }
  echo "a made-up parent signed in on $page_origin"
}
# On the parent's pages: two stages, Starter (the phone's rules now) and Explorer (no rules, with the
# family's words for getting there); the phone on Starter; and a family agreement.
tour_stage() {
  local out stage_re='s#^302 /stages/\([A-Za-z0-9_-]*\)?saved=stage_created$#\1#p'
  out="$(page_post /stages --data-urlencode "name=Starter" --data-urlencode "how=" --data-urlencode "from=phone:$tour_device")"
  tour_starter="$(sed -n "$stage_re" <<<"$out")"
  out="$(page_post /stages --data-urlencode "name=Explorer" --data-urlencode "how=A month of keeping to our agreement, then we talk about it together." --data-urlencode "from=")"
  tour_explorer="$(sed -n "$stage_re" <<<"$out")"
  if [ -z "$tour_starter" ] || [ -z "$tour_explorer" ]; then
    echo "the parent's pages didn't make both stages: $out"
    return 1
  fi
  echo "stages: Starter ($tour_starter), then Explorer ($tour_explorer)"
  out="$(page_post "/devices/$tour_device/screen-time/rules/stage" --data-urlencode "stage=$tour_starter")"
  [ "${out%% *}" = 302 ] || echo "the phone wasn't put on Starter: $out"
  out="$(page_post "/devices/$tour_device/agreement" \
    --data-urlencode "title=Screen time" --data-urlencode "text=We agree on the limits together, and talk before we change them." \
    --data-urlencode "title=New apps" --data-urlencode "text=Ask first, and say why you'd like the app." \
    --data-urlencode "title=If something feels wrong" --data-urlencode "text=Tell us, or tap I need help. You won't be in trouble for asking.")"
  [ "${out%% *}" = 302 ] || echo "the family agreement wasn't saved: $out"
}
# Made-up things for the kid's screens to show (with the server's CLI).
tour_arrange() {
  local hour _
  tour_phone="$(server_status | jq -r '.phones[0].name // empty')"
  tour_device="$(state | jq -r '.connection.device_id // empty')"
  if [ -z "$tour_phone" ]; then
    echo "the server's status names no phone: nothing made up to show"
    return 1
  fi
  server_cli screen-time "$tour_phone" --measure on
  server_cli limit "$tour_phone" '*' --minutes 120 --name "Screen time"
  # A schedule that isn't on now, by the phone's clock, so that it holds nothing during the tour.
  hour="$(ash date +%H)"
  [[ "$hour" =~ ^[0-9][0-9]$ ]] || hour=12
  if [ "$((10#$hour))" -ge 7 ] && [ "$((10#$hour))" -lt 20 ]; then
    tour_schedule="$(server_cli_out schedule "$tour_phone" --name Bedtime --start 21:00 --end 07:00)"
  else
    tour_schedule="$(server_cli_out schedule "$tour_phone" --name School --start 08:00 --end 15:00 --days mon,tue,wed,thu,fri)"
  fi
  [[ "$tour_schedule" =~ ^[A-Za-z0-9_-]+$ ]] || tour_schedule=""
  server_cli parent-number "$tour_phone" --name Mom --number +15555550111
  applied_soon
  if [ -n "$tour_device" ] && parent_signs_in; then
    tour_stage
    applied_soon
  fi
  if [ -n "$FIXTURE_V1" ]; then
    server_cli policy "$tour_phone" --new-apps ask
    applied_soon
    adb uninstall "$FIXTURE_PKG" >/dev/null 2>&1
    adb install -r -t "$FIXTURE_V1" >/dev/null
    if wait_fixture "hidden=false suspended=true" 30; then
      tour_waiting=1
      # Its request on the server, as the kid's screens show it.
      for _ in $(seq 1 15); do
        if server_status 2>/dev/null | jq -e "[.phones[0].requests[]? | select(.package == \"$FIXTURE_PKG\" and .status == \"pending\")] | length > 0" >/dev/null 2>&1; then break; fi
        sleep 2
      done
    else
      echo "the fixture app isn't waiting for a parent: no waiting-app screens"
    fi
  fi
  applied_soon
}
tour_shots() {
  local help=07-help
  demo_on
  # The managed notice, alone in the shade before anything waits or is paused.
  shot_shade 10-managed-notice
  if [ -n "$E2E_CLI" ]; then tour_arrange; fi
  shot_belay 01-home HOME
  shot_belay 02-requests REQUESTS
  shot_belay 03-my-stage STAGE
  shot_belay 04-rules RULES
  shot_belay 05-what-your-parent-can-see CAN_SEE
  shot_belay 06-what-belay-told-your-parent TOLD
  # Help after asking for it (Phase 7's help requests); before any, Phase 7 took 07-help.
  if wait_state '[.requests[]? | select(.kind == "help")] | length > 0' 1; then help=08-help-sent; fi
  shot_belay "$help" HELP
  shot_belay 09-about ABOUT
  # Home in the phone's dark theme, which Belay follows.
  quiet_shell cmd uimode night yes
  sleep 2
  shot_belay 19-home-dark HOME
  quiet_shell cmd uimode night no
  sleep 2
  if [ -n "$tour_waiting" ]; then
    # Opening the waiting app: Android's screen for a suspended app; then Belay's notice in the shade.
    shot_open 11-waiting-app -n "$FIXTURE_PKG/.FixtureActivity"
    shot_shade 12-waiting-notice
  fi
  if [ -n "$tour_phone" ]; then
    server_cli pause "$tour_phone" --minutes 30 --note "Dinner time"
    applied_soon
    if wait_state '.pause != null' 30; then
      shot_belay 13-paused-home HOME 2
      shot_shade 14-paused-notice
    else
      echo "the phone never had the pause: no paused screens"
    fi
  fi
  return 0
}
tour_put_back() {
  quiet_shell cmd uimode night no
  quiet_shell cmd statusbar collapse
  quiet_shell input keyevent KEYCODE_HOME
  if [ -n "$tour_phone" ]; then
    step "Put the phone back after the tour"
    server_cli resume "$tour_phone"
    if [ -n "$FIXTURE_V1" ]; then
      server_cli policy "$tour_phone" --new-apps allow
      server_cli decide "$tour_phone" "$FIXTURE_PKG" undecided
      adb uninstall "$FIXTURE_PKG" >/dev/null 2>&1
    fi
    if [ -n "$page_csrf" ] && [ -n "$tour_device" ]; then
      echo "off its stage: $(page_post "/devices/$tour_device/screen-time/rules/stage" --data-urlencode "stage=")"
      [ -z "$tour_explorer" ] || echo "Explorer deleted: $(page_post "/stages/$tour_explorer/delete")"
      [ -z "$tour_starter" ] || echo "Starter deleted: $(page_post "/stages/$tour_starter/delete")"
    fi
    [ -z "$tour_schedule" ] || server_cli schedule "$tour_phone" --remove "$tour_schedule"
    server_cli limit "$tour_phone" '*' --remove
    server_cli screen-time "$tour_phone" --measure off
    server_cli parent-number "$tour_phone" --remove Mom
    applied_soon
    wait_state '.pause == null' 30 || echo "the phone still has a pause after the tour"
  fi
  [ -z "$page_jar" ] || rm -f "$page_jar"
  demo_off
}
# The tour, and its put-back when the tour ends, however it ends: the subshell's EXIT trap, on the left
# of || there too, since `set -e` applies again in a trap.
kid_tour() {
  trap 'tour_put_back || true' EXIT
  tour_shots
}

if [ -n "$SCREENS" ]; then
  step "The kid's screens: a tour of Belay's screens, with made-up things to show (screenshots; never a failure)"
  screens kid_tour
fi

if [ -n "$E2E_CLI" ] && ! server_status | jq -e '.phones[0] | has("handover")' >/dev/null 2>&1; then
  echo "the server's status has no handover (its Phase 11 isn't there yet): the hand-over check is skipped"
elif [ -n "$E2E_CLI" ]; then
  phone="$(server_status | jq -r '.phones[0].name')"

  step "Phase 11: a parent hands the phone over; the debug build shows it, with the locks and reset protection lifted"
  server_cli handover "$phone"
  wait_applied
  at="$(server_status | jq -r '.phones[0].handover.at')"
  [[ "$at" =~ ^[0-9]+$ ]] || die "the server's status has no handover.at" "$(server_status | jq -c '.phones[0].handover')"
  done_it=0
  for _ in $(seq 1 30); do
    if state | jq -e ".handover | .at == $at and .done_for == $at and .frp == \"skipped_debug\" and .frp_held == false and .locks_held == []" >/dev/null 2>&1; then
      done_it=1
      break
    fi
    sleep 1
  done
  [ "$done_it" = 1 ] || { diagnose; die "the phone's debug state doesn't show the hand-over carried out" "$(state | jq -c '.handover')"; }
  echo "the phone: $(state | jq -c '.handover')"
fi

adb logcat -c
adb uninstall "$TEST_PKG"
wait_log "change: REMOVED $TEST_PKG by " || { diagnose; die "removal not detected"; }

step "Restart: Belay comes back by itself, and its log survives"
adb reboot
wait_boot
for _ in $(seq 1 120); do service_running && break; sleep 1; done
service_running || die "BelayService didn't come back after the restart"
state | contains "\"$TEST_PKG\"" || die "the change log didn't survive the restart"
# BOOT_COMPLETED reaches apps late on images with Google services; the DeviceAdminService
# has usually started Belay well before. Wait for the boot heartbeat.
booted=0
for _ in $(seq 1 60); do
  if state | contains '"phone started"'; then booted=1; break; fi
  sleep 2
done
[ "$booted" = 1 ] || { diagnose; die "no boot heartbeat within two minutes of the restart"; }

step "Unprovision (debug builds only)"
"$SCRIPTS_DIR/unprovision.sh" --yes --serial "$SERIAL"
if has_owner; then die "still has an owner" "$(owners_text)"; fi
if ash pm path "$PKG" | contains 'package:'; then die "Belay is still installed"; fi

step "All emulator checks passed"
