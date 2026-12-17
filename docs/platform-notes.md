# Platform notes

Every Android behavior Belay relies on, checked against current documentation and
the Android 17 source code, with the Android version it applies to. When Belay starts
relying on something new, it goes here first, with a source.

- **Checked:** 2026-11-16, unless noted. Doc dates in [brackets] are the page's
  "Last updated".
- **AOSP:** tag `android-17.0.0_r1` (API 37.0) on android.googlesource.com. Paths are in
  `platform/frameworks/base` unless another project is named.
- **Verified on:**
  - *Docs/AOSP*: read in documentation or source code, not yet seen on a device.
  - *Emulator*: checked by CI on the API 37.0 emulator (`android/scripts/ci-emulator-test.sh`).
  - *Pixel*: checked on the real phone with the Pixel checklists, in the order of
    [pixel-day.md](pixel-day.md). Record the phone's model and Android build with each result.
    Record Phase 0 checks in [Phase 0 results](#phase-0-results). A1 and K4 record
    separate checks on a Pixel 7a.

## Summary

| # | What Belay relies on | Verdict | Verified on |
|---|---|---|---|
| P1 | Google blocks QR provisioning of unapproved device-owner apps | Confirmed | Docs; Pixel pending (step 4) |
| P2 | `adb shell dpm set-device-owner` still works for an unapproved app | Not stated by Google; works in practice | Emulator; Pixel pending (step 1) |
| P3 | `dpm set-device-owner` needs no accounts, no other users or profiles | Confirmed, plus a new Android 17 condition | AOSP (the refusals); Emulator (the clean case) |
| P4 | `dpm remove-active-admin` only for test-only admins; otherwise factory reset | Confirmed, with nuance | AOSP; Emulator (debug) |
| P5 | What `dpm set-device-owner` broadcasts, and what starts Belay | Confirmed; the broadcasts miss a never-run app | AOSP; Emulator |
| A1 | Google Play sign-in with a Family Link account while Belay manages the phone | Sign-in loop observed, ownership conflict likely | Pixel 7a, Android 17 and AOSP |
| A2 | A parent-owned regular Google account works with Play on a fully managed phone | Third-party sources only | Pixel pending (step 3) |
| A3 | The Android Management API isn't open to parental control | Confirmed | Docs |
| A4 | Play's `allowed_accounts` managed configuration keeps Play to the accounts listed | Confirmed in the docs; Android stores it whether Play is there or not | Docs; AOSP; Emulator (Phase 2 CI: set and taken back, on images without Play); Pixel pending (Phase 2 checklist) |
| K1 | Manifest receivers only get `PACKAGE_FULLY_REMOVED` and `PACKAGE_DATA_CLEARED` | Confirmed | Docs; AOSP; Emulator |
| K2 | `getChangedPackages` resets every boot; key it to `BOOT_COUNT` | Confirmed | Docs; AOSP |
| K3 | Seeing every package needs `QUERY_ALL_PACKAGES`, no device-owner exemption | Confirmed | Docs; AOSP; Emulator |
| K4 | Install source for Play, adb, sideloads and preinstalled apps | Play installer and initiator checked for two services | AOSP, Pixel |
| B1 | Device owners may start a foreground service from the background, type `systemExempted` | Confirmed; the docs get two details wrong | Docs; AOSP; Emulator |
| B2 | The managed notice can't be dismissed (Android 14+) | Confirmed, needs `setOngoing(true)` | Docs; AOSP; Emulator |
| B3 | The notice can't be turned off once `POST_NOTIFICATIONS` is granted by policy | Partly: the channel only locks after the next boot | AOSP |
| B4 | Active device admins are in the exempt standby bucket | Confirmed | AOSP; Emulator |
| B5 | Settings can't force-stop or clear the storage of a device owner | Confirmed, enforced below Settings too | AOSP |
| B6 | Doze still applies; `dumpsys deviceidle whitelist +pkg` exempts it | Confirmed | AOSP; Emulator |
| B7 | Android keeps a device owner's `DeviceAdminService` bound | Confirmed | Docs; Emulator |
| R1 | Usage access can't be self-granted, can be revoked; grant it over adb | Confirmed | Docs; AOSP; Emulator |
| R2 | A device owner can pre-grant its runtime permissions, unrevocably | Confirmed | Docs; AOSP; Emulator |
| R3 | targetSdk 37: a home-network server needs `ACCESS_LOCAL_NETWORK` | Confirmed | Docs |
| R4 | targetSdk 37: Certificate Transparency on by default | Confirmed, with an exception | Docs |
| D1 | Developer verification: dates, ADB exemption, limited-distribution account | Partly; important details below | Docs |
| M1 | Declaring a monitoring tool: `android:isMonitoringTool="parental_control"` | **Contradicted**: it's a meta-data entry | SDK; Play docs |
| M2 | 37.2 adds `…_INCLUDING_REGISTERED_APP_STORES` | Confirmed; exact name differs from the brief | SDK |
| K5 | Which apps have special access, read without special permissions | Confirmed | AOSP |
| R5 | CAMERA only while the enrollment screen is open: the grant states, and revoking kills the app | Confirmed | AOSP |
| N1 | HTTPS only, the system's CAs; plain http only in debug builds, to the emulator's host | Confirmed; CT through OkHttp unproven | Docs; Emulator (cleartext path) |
| N2 | Compose's EmojiCompat would ask Play services for a font; Belay turns it off | Confirmed | androidx source |
| E1 | Enrolling over adb: a receiver only the shell can reach, and its answer | Confirmed | AOSP; Emulator (Phase 1 CI) |
| C1 | Suspending apps: who can't be suspended, and what suspension does | Confirmed | AOSP; Emulator (Phase 2 CI) |
| C2 | What a suspended app shows the kid | Confirmed; check the title on the Pixel | AOSP |
| C3 | Hiding apps: killed, "removed" broadcast, invisible to plain queries | Confirmed | AOSP; Emulator (Phase 2 CI: hidden, and listed only with `-u`) |
| C4 | User restrictions: API levels, unknown keys, what debugging and SIM locks really do | Confirmed; corrects M2 | AOSP; SDK |
| C5 | The unknown-sources restrictions don't block `adb install` | Confirmed for 37.0; 37.2's new key unverified | AOSP |
| C6 | Private DNS: device owner only, check in Belay's process, offline and other-user traps | Confirmed | AOSP |
| C7 | Chrome's managed configuration: names and types | Confirmed | Chromium source |
| C8 | Factory reset protection: who's notified, and when it can't apply | Confirmed | AOSP |
| C9 | Network in Doze for a foreground-service process; exact alarms | Confirmed | AOSP |
| C10 | Reading the phone, SMS, emergency, browser and keyboard apps without permissions | Confirmed | AOSP |
| C11 | Android's own Parental Controls profile: detectable, not identifiable | Confirmed | AOSP |
| H1 | Settings' network reset and "Reset app preferences" get around no lock Belay holds | Confirmed; the second turns usage access off | AOSP |
| H2 | A proxy (Wi-Fi, APN, global) gets around Private DNS; Chrome's `ProxySettings` direct ignores it; Belay can read it | Confirmed | AOSP; Chromium; Emulator (Phase 2 CI: Belay sees a global proxy come and go); Pixel pending |
| H3 | Approved apps as accessibility services, keyboards, listeners or device admins can't undo Belay; profiles can't be made | Confirmed | AOSP; Docs |
| H4 | Chrome's configuration survives clearing its storage and "Uninstall updates" | Confirmed in AOSP; the factory Chrome's version to check | AOSP; Chromium; Pixel pending |
| H5 | What browses without being a browser, and what the DNS filter covers | Partly: the captive-portal login bypasses Private DNS by design | AOSP; Docs; Pixel pending |
| H6 | Wireless debugging is adb without a computer; apps can read whether it's on, not USB debugging | Confirmed | AOSP |
| H7 | Google Play Instant | Gone since December 2025 | Docs |
| H8 | The date and time lock covers the time zone but keeps the current one; Belay keeps it automatic | Confirmed | AOSP; Emulator (Phase 2 CI) |
| H9 | Guest mode, the lock screen's dialer, pinning and picture-in-picture, the assistant while suspended | Confirmed, except the assistant, which may still answer | AOSP; Pixel pending |
| H10 | Offline, nothing in the policy expires | Confirmed | Belay's code |
| H11 | Bluetooth, Quick Share, USB transfer and drives: no APK installs | Confirmed | AOSP; SDK |
| H12 | Belay's own settings a device owner doesn't lock | Confirmed: only usage access can be turned off | AOSP |
| U1 | Foreground time comes from `queryEvents`, fresh, kept about 10 days | Confirmed | AOSP; Docs |
| U2 | Android's daily buckets aren't local days | Contradicted | AOSP |
| U3 | The usage-limit observers aren't open to Belay | Contradicted | AOSP |
| U4 | The kid can turn usage access off, and back on | Confirmed | AOSP |
| U5 | How usage events behave at boots, clock changes and query edges | Confirmed in source | AOSP |
| U6 | Screen on, off and unlocked reach registered receivers only; clock and zone changes reach manifest ones | Confirmed | AOSP; Docs; not checked on its own on the emulator; Pixel pending (Phase 3 checklist, 1.4) |
| U7 | Watching Belay's own usage access with `startWatchingMode` | Confirmed | AOSP; Emulator (Phase 3 CI, `ScreenTimeInstrumentedTest`) |
| U8 | `queryEvents(UsageEventsQuery)`: its period check, and where keyguard events come from | Confirmed | AOSP; SDK |
| U9 | Settings opens Belay's own usage access switch for a `package:` address | Confirmed in AOSP Settings; not documented | AOSP |
| S5 | `lockNow` needs `<force-lock/>` on Android 17's first release; an update gets it at the next boot | Confirmed | AOSP; Emulator (Phase 3 CI: listed, and lock now locks; an update's restart unchecked) |
| S6 | Exact alarms: the Doze allowlist exempts Belay; `USE_EXACT_ALARM` as the backup | Confirmed | AOSP |
| S7 | Telling from a shell whether the screen is off or locked | Confirmed | AOSP |
| W1 | Network logging for a device owner: what's logged, batches, Android's notice | Confirmed, with limits | AOSP; Docs; Emulator (Phase 3 CI: on, a batch, off; the notice is the Pixel's) |
| W6 | `dpm force-network-logs` closes a batch now, from the shell | Confirmed: throttled to 10 s, refused while logging is off | AOSP; Docs; Emulator (Phase 3 CI: a batch now, and the refusal) |
| W7 | What a DNS event says: the hostname as the app asked, the uid's name, reverse lookups | Confirmed | AOSP (DnsResolver, libcore); Docs |
| W8 | Another user or profile pauses logging; any of the last 5 batches can be taken by token | Confirmed | AOSP; Docs |
| W9 | `onNetworkLogsAvailable` is an explicit foreground broadcast to the admin receiver | Confirmed | AOSP |
| I2 | A device owner's PackageInstaller session installs with nobody confirming; no downgrades | Confirmed | AOSP; Docs; Emulator (Phase 6 CI) |
| I3 | Developer verification has no device-owner bypass | Confirmed in AOSP; Google's wording doesn't settle Belay's case | AOSP; Docs (drafts) |
| I4 | An install allowlists the restricted permissions an app asks for: adb's, the setup kit's and Belay's own update session alike | Confirmed in AOSP; an update that first asks for one not yet seen on a phone | AOSP; Pixel pending (Phase 5 checklist) |
| I5 | Only the shell can install a test-only APK | Confirmed: `INSTALL_FAILED_TEST_ONLY` for every app | AOSP |
| I6 | An APK's package, version code and signing certificates, read before installing | Confirmed | AOSP |
| I7 | Updating itself kills Belay; `MY_PACKAGE_REPLACED` starts the new one | Confirmed | AOSP; Emulator (Phase 6 CI) |
| V1 | Android's own Parental Controls profile shows as `type=profile.SUPERVISING` | Confirmed (the shell's format) | AOSP |
| V2 | A device owner can list and remove other users and profiles | Confirmed, with one exception | AOSP; Docs; Emulator (Phase 10 CI, `OtherUsersInstrumentedTest`) |
| V4 | Telling the restrictions Belay set from everyone else's | Confirmed | AOSP; Docs |
| E2 | `pm create-user` on the CI emulators | Confirmed: up to 4 users on both images | AOSP (goldfish) |
| X1 | Tango (ya-webadb) runs adb over WebUSB in Chromium, from `localhost`; one program at a time holds the ADB interface | Confirmed; Windows' driver unverified | Docs; package source; the kit's tests; Pixel pending |
| X2 | `adb install` is a streamed `package install`, and Tango's is the same | Confirmed | AOSP; package source |
| X3 | An APK's signing certificate, read without apksigner, as apksigner prints it | Confirmed | apksigner 37.0.0; the kit's tests |
| X4 | The SDK packages AGP 9.5.1 builds Belay with | Confirmed | AGP 9.5.1; Google's SDK repository |
| L1 | An adb-provisioned device owner grants itself location, background included; Android tells the kid | Confirmed | AOSP; Emulator (Phase 4 CI: granted by policy; the notice is the Pixel's) |
| L2 | `setLocationEnabled` and `DISALLOW_CONFIG_LOCATION` for a device owner | Confirmed; Android posts its own notice when location goes on | AOSP; Docs; Emulator (Phase 4 CI; the notice is the Pixel's) |
| L3 | "gps", "network" and "fused" with the platform API only | Partly: on a Pixel, "network" and "fused" are (expected to be) Play services | AOSP |
| L4 | Platform geofencing | Partly: it uses the fused provider; Belay computes places itself | AOSP |
| L5 | No `location` foreground service needed | Confirmed | AOSP; Docs |
| L6 | The kid sees when location is used | Confirmed for GPS-level requests (the status bar icon) | AOSP |
| L7 | Losing a granted permission stops and restarts the app | Confirmed: every runtime permission but notifications | AOSP; Emulator (Phase 4 CI) |
| L8 | `getCurrentLocation` with a 60-second timeout | **Contradicted**: Android caps one call at 30 s; Belay makes two | AOSP |
| L9 | A test can set a known GPS point on the emulator | Only with a mock provider; CI sets it with `adb emu geo fix` | AOSP (goldfish) |
| L10 | `setDeviceOwnerLockScreenInfo` for lost mode | Confirmed | AOSP; Docs |
| G1 | Calling and texting 911, 988 and a parent while every other app is suspended | Confirmed: ACTION_DIAL and ACTION_SENDTO to the default apps, which Belay never suspends | AOSP; Docs; Emulator (Phase 7 CI: the apps stay open; nothing is called) |
| G2 | Android's own emergency information has an intent on Android 17 | Confirmed: `android.telephony.action.EMERGENCY_ASSISTANCE`, the emergency role's activity | AOSP |
| T1 | Belay as the default dialer (`setDefaultDialerApplication`) | Confirmed: requirements listed; does nothing without telephony | AOSP; Docs; Emulator (Phase 5 CI) |
| T2 | 911 works when Belay is the dialer | Confirmed: the preloaded dialer takes every emergency call | AOSP; Docs |
| T3 | Android treats 988 like 911 | **Contradicted**: 988 is an ordinary number to Android | AOSP |
| T4 | Call screening sees every incoming call | **Contradicted**: not withheld callers, and a screening app the kid picks replaces the dialer's | AOSP; Docs; not on the emulator (its calls all show a number); Pixel pending (Phase 5 checklist, 4) |
| T5 | The dialer decides whether a call rings | Confirmed with `IN_CALL_SERVICE_RINGING`; Do Not Disturb's verdict needs `READ_CONTACTS` | AOSP; Docs; Emulator (Phase 5 CI: who rings; Do Not Disturb is the Pixel's) |
| T6 | Blocked numbers, and blocking after an emergency call | Confirmed: the default dialer may write the list; blocking pauses 2 h | AOSP; Docs; Emulator (Phase 5 CI: on and off the list) |
| T10 | Giving the dialer role back, without being killed | Confirmed: a dialer that stops qualifying is dropped; policy-fixed grants stay | AOSP; Emulator (Phase 5 CI) |
| T11 | Seeing a 911 or 988 call Belay's dialer didn't place | Partly: `NEW_OUTGOING_CALL` always; the call log for 988, for 911 only if the carrier allows | AOSP; Docs |
| T12 | Missed-call notifications for the calls Belay lets ring | Confirmed: Android posts them; a refused call isn't "missed" | AOSP |
| T13 | `isEmergencyNumber` without permissions | Confirmed; it throws while the phone process is down | AOSP |
| T14 | Denying `CALL_PHONE` to other apps leaves emergency calls working | Confirmed | AOSP; Emulator (Phase 5 CI: denied; no emergency call is made) |
| T15 | CI: no preloaded dialer on ATD; the emulator console simulates incoming calls | Confirmed | AOSP; Docs; Emulator (Phase 5 CI) |
| T16 | Call audio routes and the SIM choice for an in-call app | Confirmed: the endpoint API from API 34 | AOSP; Pixel pending |
| T17 | What Android counts as an emergency call: the whole number, so "*67911" isn't one, and a caller ID showing 911 is | Confirmed: Belay takes the caller-ID codes Android knows (`*67`, `*82`, `#31#`, `*31#`) off itself; the network decides what "*67911" reaches | AOSP; Pixel pending (Phase 5 checklist, a test number) |
| T18 | What Telecom tells an in-call service about an emergency | Confirmed: emergency callback mode and a network-identified emergency call, both skip filtering; emergency SMS mode can't be read | AOSP; Pixel pending (the carrier's setting) |
| T19 | A call to 911 before the first unlock reaches a direct-boot-aware receiver | Confirmed; before that unlock Telecom finds no service of Belay's | AOSP; Emulator (the storage); Pixel pending (a test number) |
| T20 | Whether a call is on: Telecom's `isInManagedCall` for the dialer, and the audio mode | Confirmed: neither needs a permission; an app's self-managed call isn't a managed one, and only `MODE_IN_CALL` can't be set by an app | AOSP; Emulator (Phase 5 CI); Pixel pending |
| T21 | `WRITE_SECURE_SETTINGS` granted over adb outlives the debugging lock | Confirmed; it can't turn adb back on | AOSP |
| T22 | Calls before the first unlock are in Android's call log after it | Confirmed: its direct-boot copy is moved in before the first read | AOSP; Emulator (Phase 5 CI, a restart with a PIN); Pixel pending |
| T8 | Google Messages' RCS archival for a device owner set up over adb, with no managed Google Play | Confirmed in AOSP for any device owner (both flags on in Android 17); Google Messages' side untested; `WRITE_SMS` keeps no app out, and an update can't show who sent it; releasing device owner or uninstalling leaves the archival tracker naming Belay | Docs; AOSP; Emulator (the debug switch sets nothing without Google Messages; texts' own test passes on both images, with Google Messages the texting app on Google APIs'); Pixel pending (Phase 5 checklist, 12 and 14) |
| O1 | Handing over: clearing reset protection, and what a reset from Settings does on a fully managed phone | Confirmed in AOSP; Pixel pending (Phase 11 checklist) | AOSP |
| Q1 | A device owner keeps apps off metered networks with `setMeteredDataDisabledPackages`; it refuses admins and apps not installed or hidden | Confirmed | AOSP; Docs; Emulator (Phase 13 CI) |
| Q2 | Android enforces it per uid on every metered network; being in front, Data Saver's exemption and the app's switches don't lift it | Confirmed: uids resolved at each call and at boot | AOSP |
| Q3 | Metered: mobile data, Wi-Fi marked metered, another Android phone's hotspot, Bluetooth tethering; "Treat as unmetered" wins; a wired link is unmetered | Confirmed; an iPhone's hotspot unknown | AOSP; Pixel pending (Phase 13 checklist) |
| Q4 | The app sees no network; Settings shows its data switches "Disabled by admin" | Confirmed | AOSP; Pixel pending |
| Q5 | Resetting network settings or app preferences, Data Saver and Background data don't undo it | Confirmed | AOSP |
| Q6 | A device owner reads every app's mobile data from `NetworkStatsManager`, without usage access | Confirmed | AOSP; Docs; Emulator (Phase 13 CI) |
| Q7 | Per-app stats in 2-hour buckets, kept 90 days, polled every 30 minutes; a query polls first, rate-limited | Confirmed | AOSP |
| Q8 | Removed apps, the phone's hotspot, Android's own and shared uids, the SDK sandbox | Confirmed | AOSP |
| Q9 | Downloads through Android's download manager, Play's updates and pushes through FCM's shared connection aren't the app's traffic | Partly: to check on the Pixel | AOSP; Docs |

"Emulator" entries were seen in CI: `ci-emulator-test.sh` passed end to end on the API 37.0
Automated Test Device image (`aosp_atd`, required) from run 8, and on the API 37.0 Google
APIs image (`google_apis`, informational for now) in run 11 (2026-11-16). The job logs are
the record. The Google APIs image differed in three small ways: an account for a few
seconds after boot (P3), which detection layer reported an install first (K2), and
`BOOT_COMPLETED` arriving later, after the `DeviceAdminService` had already started Belay (P5).

From Phase 1 the same job runs end to end against a real Belay server on the runner
(docs/emulator.md). Run 14 (2026-11-17) on the Google APIs image: `provision.sh --server
--code` enrolled the phone, the server had its app list with the phone as OK, the 14
instrumented tests passed, and the server received the fixture app's install, update and
removal, each "noticed right away". The ATD image's enrollment failed on timing (E1);
with the retry, run 15 passed the same end-to-end path on the ATD image (required).

Every phase's part of the job ([emulator.md](emulator.md#what-ci-runs)) passed on both images in
run 87 (2026-11-18); the entries marked "Emulator (Phase N CI …)" say what that part shows, and
what it leaves to the Pixel.

---

## Provisioning

### P1. Google blocks QR provisioning of unapproved device-owner apps

**Confirmed** for the Android Enterprise enrollment methods.

- support.google.com/work/android/answer/16694822 [no date]: "Only DPCs verified and
  approved by Android Enterprise are permitted to install apps during enterprise device
  enrollment provisioning." It excludes "Solutions developed exclusively for the purpose
  of device monitoring or eavesdropping independent of enterprise device management".
- developers.google.com/android/play-protect/warning-dev-guidance [2026-08-18]: "You can
  only provision new devices with Android Enterprise methods using an approved Device
  Policy Controller (DPC)."
- Neither page names QR, NFC, zero-touch or `afw#`, and neither mentions adb.
- Every report found is of 6-tap QR provisioning. The earliest community threads are from
  7 Dec 2025. Google's own TestDPC 9.0.12 was blocked from 19 Sep 2026
  (github.com/googlesamples/android-testdpc issue #283).
- Headwind MDM's open-source page says the same of custom builds: "currently blocked by
  Play Protect" at enrollment (h-mdm.com/open-source/).
- Approval goes through the Play Protect appeal form, with no response promised. Google's
  stated criteria include "The application is being used strictly for enterprise
  purposes", so a parental-control app shouldn't expect approval.

Belay's consequence: provision with adb. The QR path is tried once in Phase 0 (step 4),
only to record what happens.

### P2. `dpm set-device-owner` over adb works for an unapproved app

**Not stated by Google either way; works in practice.**

- No Google page mentions adb provisioning in the context of the block.
- In AOSP, `DevicePolicyManagerService.setDeviceOwner` never consults Play Protect. This
  is an inference from the code, not a promise.
- kidctl reports a release build provisioned this way on a Pixel 8 with Android 17,
  in daily use since October 2026 (its README).
- A developer reports adb `dpm set-device-owner` working after QR was blocked
  (Android Enterprise Community thread 1569, March 2026).
- Play Protect may still scan an adb install ("Verify apps over USB" in Developer options).
  Phase 0 step 1 records any prompt word for word.

**If the Pixel blocks this too, the plan changes** (Phase 0 stop condition).

### P3. Preconditions for `dpm set-device-owner`

**Confirmed**, from the Android 17 code (`DevicePolicyManagerService.checkDeviceOwnerProvisioningPreConditionLocked`):

- No device owner yet, and no profile owner on the user.
- Over adb, once setup is complete: no users beyond the system user, except users marked
  for testing (`nonTestNonPrecreatedUsersExist`, error `STATUS_NONSYSTEM_USER_EXISTS`).
  A guest, a work profile and Private Space all count.
- No accounts that aren't explicitly compatible with a device owner, of any type, on any
  user (error `STATUS_ACCOUNTS_NOT_EMPTY`).
- **New in Android 17**, behind the flag `secureAdbRoleBypassing`: a non-test-only app
  can't become device owner while a non-default Device Policy Management Role Holder is
  installed (`STATUS_NON_DEFAULT_DEVICE_POLICY_MANAGEMENT_ROLE_HOLDER_EXISTS`). On a stock
  Pixel, the role holder is Google's default one, so this shouldn't fire. Worth knowing if
  `dpm` ever refuses a release build for no visible reason.
- source.android.com/docs/devices/admin/testing-setup [2026-09-22] only says "Ensure the
  device does not contain any user accounts".

`provision.sh` checks the accounts (`dumpsys account`) and users (`pm list users`)
before trying, and names the problem.

Seen on the API 37.0 Google APIs emulator (CI run 3): `dpm set-device-owner` refused with
"Not allowed to set the device owner because there are already some accounts on the
device" seconds after `provision.sh` had counted none. The image has an account for a short
while after boot; 45 seconds later there was none. If this happens on a phone,
`provision.sh` now prints the account types and says what to do.

### P4. Removing the device owner

**Confirmed, with nuance.**

- `dpm remove-active-admin` calls `forceRemoveActiveAdmin`, which throws
  "Attempt to remove non-test admin" unless the admin is test-only
  (`forceRemoveActiveAdminUnchecked`).
- `DevicePolicyManager.clearDeviceOwnerApp` is deprecated since API 26 and "expected to be
  used for testing purposes only" [2026-09-16], but it still works on API 37 for any device
  owner, test-only or not: `DevicePolicyManagerService.clearDeviceOwner` only checks that the
  caller is the device owner. Belay only includes it in debug builds (`src/debug`).
- Both paths run `clearDeviceOwnerLocked`, which ends with
  `mDevicePolicyEngine.removePoliciesForAdmin(...)`. That drops every policy the admin set,
  including Belay's uninstall block on itself. So debug builds can block their own
  uninstall and still be removed by `unprovision.sh`.
- So for a release build, the only way out is a factory reset. Phase 2 adds a
  parent-controlled path (lifting `DISALLOW_FACTORY_RESET`); see ROADMAP.md.

### P5. What `dpm set-device-owner` does, in order

**Confirmed** in `DevicePolicyManagerServiceShellCommand.runSetDeviceOwner`:

1. `setActiveAdmin`. This sends `DEVICE_ADMIN_ENABLED` to the admin receiver, which can
   arrive before step 2 finishes. So Belay's `onEnabled` never assumes device ownership.
2. `setDeviceOwner`. On success the service sends `DEVICE_OWNER_CHANGED` with
   `FLAG_RECEIVER_INCLUDE_BACKGROUND`, so it reaches manifest receivers. It is a protected
   broadcast (`core/res/AndroidManifest.xml`), so only the system can send it.
3. `setUserProvisioningState(STATE_USER_SETUP_FINALIZED)`.

What actually starts Belay: on the API 37.0 emulator, Belay's heartbeat log after
`provision.sh` showed `DEVICE_ADMIN_ENABLED` (sent to the admin component directly) but no
`DEVICE_OWNER_CHANGED`. The likely reason: an app fresh from `adb install` is in the
*stopped state*, and implicit broadcasts skip stopped apps unless the sender adds
`FLAG_INCLUDE_STOPPED_PACKAGES`, which DevicePolicyManagerService doesn't. Right after that
broadcast, `setDeviceOwner` calls
`DeviceAdminServiceController.startServiceForAdmin(…, "set-device-owner")`, which binds
Belay's `DeviceAdminService` (B7) and so starts Belay without anyone opening it. The system
binds it again at every boot and user unlock. `provision.sh` also opens Belay. The
broadcast receivers stay, for a Belay that is already running when ownership changes.

`dpm list-owners` changed in Android 17 (`DeviceAdmins.printAllOwners`): it prints
**nothing** when there are no owners (older versions printed "no owners"), and one line
per owner, like `User 0: admin=family.brooker.belay/.AdminReceiver,DeviceOwner`. The
scripts look for `admin=`. Seen on the API 37.0 emulator in CI.

### P6. The Android 12+ provisioning activities

From the `DevicePolicyManager` reference and TestDPC: managed provisioning (QR, NFC,
zero-touch) asks the DPC's `GET_PROVISIONING_MODE` activity which mode to use, then starts
its `ADMIN_POLICY_COMPLIANCE` activity. Both must be protected by `BIND_DEVICE_ADMIN`.
`dpm` doesn't use them. Belay's return fully managed, or cancel when only a work profile
is offered. They exist so the QR test in Phase 0 step 4 is a fair one.

---

## Google accounts

### A1. Family Link child account next to a device owner

**Observed on a Pixel 7a, Android 17 (API 37), 2026-12-15.** Signing in to Google Play
with a [Family Link account](https://support.google.com/families/answer/7158477?hl=en)
started supervision setup. Each tap on **Allow** returned to **Setting up supervision**.
Google Play services waited for profile owner activation. On retries, Android reported that
the supervision receiver was already an active administrator. `dpm list-owners` showed only
Belay as device owner.

**Likely cause.** Android 17's
[DevicePolicyManagerService](https://android.googlesource.com/platform/frameworks/base/+/refs/tags/android-17.0.0_r1/services/devicepolicy/java/com/android/server/devicepolicy/DevicePolicyManagerService.java#10539)
rejects a profile owner on the same user as a device owner. The
[reverse order](https://android.googlesource.com/platform/frameworks/base/+/refs/tags/android-17.0.0_r1/services/devicepolicy/java/com/android/server/devicepolicy/DevicePolicyManagerService.java#16984)
also fails when a profile owner already manages that user.
[DeviceAdminAdd](https://android.googlesource.com/platform/packages/apps/Settings/+/refs/tags/android-17.0.0_r1/src/com/android/settings/applications/specialaccess/deviceadmin/DeviceAdminAdd.java#545)
tries to assign profile ownership separately after activating the administrator. If that
assignment throws, Settings returns a cancellation. This fits the loop we saw. We didn't
observe the underlying exception or establish that every version of Family Link requires
profile ownership.

After the debug device owner was released and the managed app removed, supervised
sign-in completed on the Pixel without a reset. See [Which Google account](pixel.md#which-google-account).

#### Belay Kids companion

**Android 16 emulator, 2026-12-15.** We paired the [companion](companion.md), sent
a request, received a reply and agreement, and opened Google Play at its sign-in
screen. Android reported no owners. This test didn't sign in or verify supervised
downloads. Physical testing of this app remains open.

The app launches the Play package with a launcher intent. The help shortcut uses
[Android's dial intent](https://developer.android.com/reference/android/content/Intent#ACTION_DIAL)
to open the dialer without making a call. See the Android 17
[Intent source](https://android.googlesource.com/platform/frameworks/base/+/refs/tags/android-17.0.0_r1/core/java/android/content/Intent.java).
Both paths handle unavailable apps. The token and optional pending send use Android's
[no-backup directory](https://developer.android.com/reference/android/content/Context#getNoBackupFilesDir()).

#### Companion text alerts

**Android 16, Google Play emulator, 2026-12-16.** Google Messages remained the
default and Android reported no owners. The developer-installed 0.2.0 preview
started without access, showed an on-phone explanation, and requested
[notification permission](https://developer.android.com/develop/ui/views/notifications/notification-permission)
and [SMS permission](https://developer.android.com/reference/android/Manifest.permission#READ_SMS).
An incoming synthetic SMS produced a category, direction and time on the local
parent server. A routine text, a simulated incoming text from 988 and messages
before consent or during pause didn't add alerts. Stopping on the phone paused
reporting. Disabling and re-enabling on the parent page cleared history and
required a new choice on the phone. The offline opt-in test included a new
message received before reconnecting. Revoking SMS access changed both screens
to **Permission needed**.

Google Messages also recorded outgoing SMS in the emulator. An invented school
name triggered a sent personal information alert with a full international
number. The same text to the emulator's placeholder number without a leading
plus was skipped. Belay skips addresses it cannot identify as full phone numbers.

The preview uses [WorkManager periodic work](https://developer.android.com/develop/background-work/background-tasks/persistent/getting-started/define-work)
with a network constraint plus a check at app sync. Delivery can be delayed.
It checks the current session before opening message content. Android's SMS
permission is hard restricted and installer-dependent. This emulator test
doesn't establish permission eligibility on a supervised Android 17 phone,
carrier delivery, MMS or RCS coverage, or eligibility for
[Google Play distribution](https://support.google.com/googleplay/android-developer/answer/10208820?hl=en).

On Android 17, [ProviderUtil](https://android.googlesource.com/platform/packages/providers/TelephonyProvider/+/refs/tags/android-17.0.0_r1/src/com/android/providers/telephony/ProviderUtil.java#97)
can exclude restricted rows from ordinary readers. The preview doesn't use
[managed RCS archival](https://developer.android.com/work/dpc/rcs-messages-archival).
A message in a provider is insufficient evidence of its transport. Confirm
RCS versus SMS fallback in Google Messages with synthetic test pairs.
The [monitoring app declaration](https://support.google.com/googleplay/android-developer/answer/12955211?hl=en)
identifies a parental control app. It grants no permissions.

### A2. A parent-owned regular Google account with Play on a fully managed phone

**Third-party sources only** (bayton.org's Android Enterprise FAQ; Cortado's support
site): on a fully managed device that allows accounts, users can add a personal Google
account and use the Play Store. kidctl uses a Google Workspace account this way. Phase 0
step 3 tests it on the Pixel.

### A3. The Android Management API is not for parental control

**Confirmed.** developers.google.com/android/management/permissible-usage [2026-03-30]:
the API is "restricted solely to commercial Enterprise Mobility Management (EMM)
developers…". Not allowed: "Solutions developed exclusively for the purpose of device or
user monitoring… independent of enterprise management." A parental-control developer was
told "Google does not see parental controls as a valid business case for amapi"
(Android Enterprise Community thread 1434, May 2026). So no managed Google Play either.

### A4. Play's `allowed_accounts`

**Confirmed in the docs and AOSP; untested on a phone.** Verified on: Docs; AOSP; Emulator (Phase 2
CI: `EnforcementInstrumentedTest` sets the configuration and takes it back, with made-up accounts,
on images without Play). Read on 2026-11-17.

- developer.android.com/work/dpc/security, "Restrict accounts in Google Play": "Your DPC can set a
  list of accounts people can use in Google Play", for fully managed devices and work profiles,
  "when the installed Google Play app is version 80970100 or higher". Set "a managed
  configuration bundle for the Google Play package `com.android.vending`", and "put the
  comma-separated email addresses as a string value for the `allowed_accounts` key". Its sample
  copies Play's existing configuration (`getApplicationRestrictions`), puts the key and sets it
  back (`setApplicationRestrictions`). "An empty string prevents people using any account in
  Google Play."
- AOSP `android-17.0.0_r1`, `services/devicepolicy/.../DevicePolicyManagerService.java`:
  `setApplicationRestrictions` checks only that the package name is well formed
  (`FrameworkParsingPackageUtils.validateName`), never that the app is installed. With the
  `app_restrictions_coexistence` flag it's the admin's local policy in the policy engine
  (`BundlePolicyValue.createIfNotNullOrEmpty`: an empty bundle removes it), whose callback,
  `PolicyEnforcerCallbacks.setApplicationRestrictions`, only sends
  `ACTION_APPLICATION_RESTRICTIONS_CHANGED` to the package's registered receivers; without the
  flag, `UserManagerService.setApplicationRestrictions` writes it (cleans it for an empty bundle)
  and sends the same. `getApplicationRestrictions` returns this admin's own bundle, or an empty
  one.

Belay's consequence: the policy's `play_accounts` (a parent lists them on the phone's page) become
`allowed_accounts`, comma-separated, with any other key in Play's configuration kept; an empty list
removes the key, so Belay never sends the empty string that would keep every account out. Play
needn't be installed, so `EnforcementInstrumentedTest` sets it and takes it back on the CI emulator
images, which have none; debug builds set it too: it can't lock anyone out of the phone. A hand-over empties it, so Play may use the kid's own
account. Whether Play on the Pixel honours it, with the parent's account listed and another account
added, is in [phase2-checklist.md](phase2-checklist.md).

---

## Packages

### K1. Package broadcasts

**Confirmed.**

- developer.android.com/develop/background-work/background-tasks/broadcasts/broadcast-exceptions [2026-02-26]:
  the only exempt package broadcasts are `ACTION_PACKAGE_DATA_CLEARED` and
  `ACTION_PACKAGE_FULLY_REMOVED`. "Other package-related broadcasts (such as
  ACTION_PACKAGE_REPLACED) are *not* exempted."
- No device-owner exemption: AOSP delivery code (`BroadcastSkipPolicy`) has no owner check.
- Runtime receivers only get added/replaced/removed for packages they can see (package
  visibility applies).
- `MY_PACKAGE_REPLACED` (sent only to the replaced app) and `BOOT_COMPLETED` still reach
  manifest receivers.

Belay: a runtime receiver registered once per process (`PackageWatcher`), plus
`PACKAGE_FULLY_REMOVED` in the manifest. What keeps the process alive: B1 and B7.

### K2. `getChangedPackages` and `BOOT_COUNT`

**Confirmed.**

- PackageManager reference [2026-08-28]: "If no packages have been changed, returns null.
  The sequence number starts at 0 and is reset every boot." It points to
  `Settings.Global.BOOT_COUNT`.
- `BOOT_COUNT` is `@Readable` in AOSP: any app targeting 37 can read it without permission.
- AOSP: results are filtered by package visibility; packages that are already gone are
  still listed; enabling or disabling an app or component also advances the sequence; the
  tracker lives only in memory.

Belay stores the cursor as (`BOOT_COUNT`, sequence). A changed boot count means a full
scan (`Reconcile.plan` in `:core`, with tests). Removed packages and enable/disable
changes simply produce no diff when nothing changed.

Seen on the API 37.0 emulators: on the ATD image, installs, updates and removals were each
logged "by BROADCAST" within a second. On the slower Google APIs image, an install that
landed while Belay was still busy with its post-boot full scan (264 packages, 5.6 s) was
logged "by CHANGED_PACKAGES": the next queued step's `getChangedPackages` saw it before the
broadcast's step ran, which then found nothing new. The layers overlap as designed: no
miss, no duplicate.

### K3. `QUERY_ALL_PACKAGES`

**Confirmed: no device-owner exemption.**

- developer.android.com/training/package-visibility [2026-11-16]: "you can use the
  QUERY_ALL_PACKAGES permission. If you publish your app on Google Play, your app's use of
  this permission is subject to approval." The automatic-visibility page has no
  device-owner or admin category.
- AOSP's package filter (`AppsFilterBase`, `AppsFilterImpl`, `AppsFilterUtils`) has no
  device-owner or DPC code. The permission is a "normal" one.
- Play's policy (support.google.com/googleplay/android-developer/answer/10158779)
  only applies to apps on Play.

### K4. Install source

**Fields confirmed.** Play's installer and initiator were checked for two system services.

`getInstallSourceInfo` (API 30), `getPackageSource()` (API 33), `getUpdateOwnerPackageName()` (API 34).

| Case | initiating | installing | package source |
|---|---|---|---|
| `adb install` | `com.android.shell` ("adb installs can override the installingPackageName, but not the initiatingPackageName") | null, unless `-i` | OTHER ("Set package source to other by default") |
| Preinstalled, never updated | null | null | UNSPECIFIED |
| An APK opened from Files or a browser | the system package installer | same | DOWNLOADED_FILE with a referrer, else LOCAL_FILE |
| Play Store | `com.android.vending` (observed, not guaranteed) | same | to measure on the Pixel |

- The originating package needs `INSTALL_PACKAGES`, so Belay always sees null.
- The update owner is hidden on organization-managed devices, which includes ours.
- The mapping is `InstallSources.classify` in `:core`, with tests. Belay's screen shows
  the raw fields for itself, and the result for each change, so step 3 can check them.

On a Pixel 7a running Android 17 (2026-12-15), Play installed
[Android System Key Verifier](https://play.google.com/store/apps/details?id=com.google.android.contactkeys)
and [Android System SafetyCore](https://play.google.com/store/apps/details?id=com.google.android.safetycore).
Both had Play as [initiator and installer](https://developer.android.com/reference/android/content/pm/InstallSourceInfo),
no launcher activity and neither [system flag](https://developer.android.com/reference/android/content/pm/ApplicationInfo#FLAG_SYSTEM).
The installer alone says nothing about whether a package is a system service.

`PlaySystemServices` pins the sole current signing certificate for each exact package
(I6, verified with `apksigner verify --print-certs`, using the app signer, not the source stamp).
It also checks both installer fields, the system flags and launcher status. A different key,
missing evidence or a launcher icon sends a user app through normal approval.

---

## Staying alive

### B1. Foreground service started from the background, type `systemExempted`

**Confirmed. The docs get two details wrong.**

- …/fgs/restrictions-bg-start [2026-11-16]: exempt are "Apps with certain system roles or
  permission, such as device owners and profile owners". In AOSP
  `services/core/java/com/android/server/am/ActiveServices.java`, the while-in-use check
  returns `REASON_DEVICE_DPC` for the device owner, and the background-start check starts
  from that result.
- …/fgs/service-types [2026-11-16] lists a device owner among the apps that may use
  `systemExempted`. What the code checks (`core/java/android/app/ForegroundServiceTypePolicy.java`,
  `FGS_TYPE_POLICY_SYSTEM_EXEMPTED`, and `SystemExemptedFgsTypePermission` in
  `ActiveServices`): `FOREGROUND_SERVICE_SYSTEM_EXEMPTED`, plus an exact-alarm permission,
  the VPN app-op, or a reason such as device owner, profile owner or active device admin.
- Wrong in the docs: the failure is a `SecurityException` from `startForeground()`, not a
  `ForegroundServiceTypeNotAllowedException`. And if `startForeground()` never succeeds
  after `startForegroundService()`, the app crashes after about 30 s. So Belay only
  starts the service once it is device owner, and passes the type explicitly.
- Android lint only knows the exact-alarm route, so the manifest suppresses
  `ForegroundServicePermission` with a comment.
- No time limit: Android 15's limits only cover `dataSync` and `mediaProcessing`. The
  `BOOT_COMPLETED` restrictions on starting some types don't include `systemExempted`.
- `specialUse` would work too (kidctl uses it); once device owner, AOSP gives
  `systemExempted` no runtime advantage. `systemExempted` was the brief's choice.

### B2. The managed notice can't be dismissed

**Confirmed.**

- Android 14 behavior changes [2026-10-28]: the dismissible-ongoing change "doesn't apply
  to notifications in the following use cases: CallStyle notifications; Device policy
  controller (DPC) and supporting packages for enterprise; Media notifications…"
- AOSP `NotificationManagerService`: `FLAG_NO_DISMISS` is added when the notification has
  `FLAG_ONGOING_EVENT` and the app is the active device or profile owner.
- So the notice must be built with `setOngoing(true)` (it is). A plain device admin isn't
  exempt.
- Seen on the API 37.0 emulator: the posted notice has
  `flags=ONGOING_EVENT|NO_CLEAR|FOREGROUND_SERVICE|NO_DISMISS`. CI checks it on every run.

### B3. The notice can't be switched off

**Partly true: it locks only after the next boot.**

- `setPermissionGrantState(POST_NOTIFICATIONS, GRANTED)` marks the permission
  policy-fixed (packages/modules/Permission `PermissionControllerServiceImpl`).
- App-level switch: `PermissionHelper.setNotificationPermission` returns early for a
  fixed permission, so the kid can't actually turn notifications off. (Settings may briefly
  show the switch as off.)
- Channel-level: `PreferencesHelper.updateFixedImportance()` only runs during boot. Until
  the first boot after the grant, the channel can still be blocked in Settings; after it,
  Settings disables the app and channel switches, and the long-press "Turn off" is gone.
- Exceptions: a channel that is already blocked stays blocked; a channel marked
  `setBlockable(true)` stays blockable; before that boot, a channel group can be blocked.
  Belay's channel has no group and isn't blockable.
- A device owner permission policy other than `PROMPT` disables every app's notification
  switch (Settings `BlockPreferenceController`). Belay doesn't set one.

That's why `provision.sh` ends with a restart.

### B4. Standby bucket

**Confirmed.** AOSP
`apex/jobscheduler/service/java/com/android/server/usage/AppStandbyController.java`:
`if (isActiveDeviceAdmin(packageName, userId)) { return STANDBY_BUCKET_EXEMPTED; }`
(bucket 5). Packages in `setUserControlDisabledPackages` are exempted too. The appstandby
docs [2026-10-28] only say owners "are exempt from entering the restricted bucket". Check:
`adb shell am get-standby-bucket family.brooker.belay` prints 5. CI checks it.

### B5. Force stop and clear storage

**Confirmed, and enforced below the Settings UI.**

- Settings (`packages/apps/Settings`): `AppButtonsPreferenceController.updateForceStopButton`
  ("User can't force stop device admin"); `AppStorageSettings` disables Clear storage when
  the app has active admins, unless it declares `android:manageSpaceActivity` (Belay
  doesn't, and mustn't). Clear cache isn't blocked.
- ActivityManagerService ignores force-stop requests for protected packages; this also
  covers `cmd activity stop-app`. PackageManagerService refuses to clear their data.
  "Protected" includes the device owner.
- Quick Settings "Active apps" (SystemUI `FgsManagerController`) hides the Stop button for
  reasons including `DEVICE_DPC`. So Belay is listed there with no Stop button. kidctl
  measured a Stop button for *other* apps under `DISALLOW_APPS_CONTROL`, which AOSP doesn't
  predict; irrelevant to Belay itself, but worth re-measuring before Phase 2 relies on it.

### B6. Doze and the battery exemption

**Confirmed.**

- `DevicePolicyManager.java` source: "DPC apps themselves are not automatically exempted
  from Doze mode either." There is no device-owner API to add itself to the allowlist (the
  APIs need `DEVICE_POWER` or a role).
- `adb shell dumpsys deviceidle whitelist +<pkg>` writes `/data/system/deviceidle.xml`,
  read back at boot; the entry survives reboots and updates and is removed on uninstall.
  **But the file is written 5 seconds after the change** (`DeviceIdleController.writeConfigFileLocked`
  posts `MSG_WRITE_CONFIG` with a 5000 ms delay). Seen on the API 37.0 emulator:
  `provision.sh` restarted the phone about 2 seconds after the grant, and the exemption
  was gone after the boot. `provision.sh` now waits 8 seconds before its restart, checks
  again afterwards, and grants again if needed.
- `ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS` (needs `REQUEST_IGNORE_BATTERY_OPTIMIZATIONS`)
  shows "Let app always run in background?"; Allow adds the same allowlist entry. It's the
  fallback: Belay's Setup checks show an Allow button if the exemption is missing.
- Settings' battery page shows a device owner as "Unrestricted" and greyed out even when it
  isn't allowlisted (SettingsLib `PowerAllowlistBackend.isDefaultActiveApp`). Check with
  `PowerManager.isIgnoringBatteryOptimizations()` (what Belay shows) or `dumpsys deviceidle`.
- A process with a running foreground service keeps network access during Doze
  (`NetworkPolicyManagerService`, `FOREGROUND_THRESHOLD_STATE`); alarms and jobs are still
  deferred. Phase 2's long-poll relies on this.
- But not the jobs of an app on that allowlist (read on 2026-11-18 for the sixth review's G3):
  `apex/jobscheduler/.../controllers/DeviceIdleJobsController` ("When device is dozing, set
  constraint for all jobs, except whitelisted apps, as not satisfied") satisfies the not-dozing
  constraint for a job whose app is in `getPowerSaveWhitelistUserAppIds`. So WorkManager runs
  Belay's check-in worker every 2 hours and its hourly check overnight too, and the steps the clock
  or a call brings (the policy timer, every minute while a lock waits for a call) leave due
  check-ins to them.

### B7. `DeviceAdminService`

**Confirmed.** DeviceAdminService reference [2026-09-16]: the system "tries to keep a bound
connection … so that the device/profile owner is always considered to be in the
foreground. This is useful to receive implicit broadcasts that can no longer be received
by manifest receivers." It is bound with `BIND_FOREGROUND_SERVICE` and re-bound if the
process dies. TestDPC registers its package receiver there. Belay has one
(`BelayAdminService`) in addition to the foreground service. CI checks it is bound.

- **A force stop that gets past B5 isn't undone for an hour.** `am instrument` force-stops
  its target when the tests start and again when they finish (AOSP 17
  `ActivityManagerService.startInstrumentation`, "start instr", and
  `finishInstrumentationLocked`, "finished inst"; `--no-restart` skips both). That call is
  internal, so the protected-package check in B5 doesn't apply. Belay's jobs and alarms go
  with it, and the dead DeviceAdminService binding is rebound only after a backoff
  (`DevicePolicyConstants`: 1 hour, doubling up to a day). Seen on the API 37.0 emulator:
  after the instrumented tests nothing ran Belay or its long-poll until it was opened, so
  `ci-emulator-test.sh` opens it. Only adb can do this on a real phone, which the
  debugging lock closes.

---

## Permissions and targetSdk 37

### R1. Usage access

**Confirmed.**

- `PACKAGE_USAGE_STATS` is "signature|privileged|development|appop|retailDemo";
  `setPermissionGrantState` only takes runtime ("dangerous") permissions, so a device owner
  can't grant it to itself. The UsageStatsManager reference [2026-08-28]: the user "still
  needs to grant permission through the Settings application."
- The user can revoke it in Settings > Special app access > Usage access. A device owner
  can't pin an app-op; the best is to notice (`AppOpsManager.startWatchingMode`) and tell
  the parent (Phase 3).
- `adb shell appops set <pkg> GET_USAGE_STATS allow` works; `provision.sh` does it and
  checks it.
- New in Android 17: "restricted settings" can grey out the Usage access switch for apps
  installed from a file. `appops set` bypasses that.

### R2. Pre-granting runtime permissions

**Confirmed.** DevicePolicyManager reference [2026-09-16]: a permission granted by policy
can't be managed by the user in the UI, and the lock covers "other permissions in the
affected group". Any runtime permission the app declares can be granted, sensor ones
included: AOSP sets `mAdminCanGrantSensorsPermissions = true` for a device owner set over
adb. Belay grants itself the runtime permissions it needs (`POST_NOTIFICATIONS` and
`ACCESS_LOCAL_NETWORK`); the whole Nearby devices group is then locked in Settings.
Device-owner apps are also never hibernated. CAMERA is the exception: Belay declares it
for the enrollment QR code but never grants it to itself (R5).

### R3. `ACCESS_LOCAL_NETWORK`

**Confirmed.** developer.android.com/privacy-and-security/local-network-permission [2026-11-03]:

- A runtime permission added in API 37, in the `NEARBY_DEVICES` group, enforced for apps
  targeting 37. It's "implemented deep in the networking stack", so it applies to OkHttp too.
  Blocked TCP times out; blocked UDP fails with EPERM; `.local` resolution is gated.
- Local means RFC 1918 ranges, 100.64/10, link-local, directly connected routes and
  multicast; it "excludes cellular (WWAN) or VPN connections"
  (…/local-network-definition [2026-03-06]). A public hostname that resolves to a home IP
  on Wi-Fi still counts as local.
- "IT administrators can pre-grant this permission using setPermissionGrantState()"
  (developer.android.com/work/versions/android-17 [2026-10-28]). Belay does.

### R4. Certificate Transparency

**Confirmed, with an exception.** Android 17 behavior changes [2026-11-11]: "If an app
targets Android 17 (API level 37) or higher, certificate transparency (CT) is enabled by
default." But "Certificate transparency verification isn't performed on connections that
use custom trust anchors" (…/security-config [2026-08-28]). Belay's plan stays a publicly
trusted certificate: claude.ai needs a public HTTPS URL for the server anyway, and it
keeps the agent's network config simple.

### R5. CAMERA, only for the enrollment QR code

**Confirmed** in AOSP 17 (not yet seen on a device). Belay uses the camera only to scan the
server's QR code, and only if the person scanning allows it; typing the code works without it.

- Grant states (`PermissionControllerServiceImpl`, packages/modules/Permission): DENIED
  sets the permission policy-fixed and revoked, without USER_FIXED, so going back to
  DEFAULT lets the system dialog appear again; DEFAULT only clears POLICY_FIXED.
- Revoking a granted runtime permission kills the app's uid (`PermissionService.kt`;
  notification permissions are the exception). So Belay can't deny the camera the moment
  enrollment succeeds without killing itself mid-flow.
- What Belay does (`enroll/CameraGate.kt`): DEFAULT just before scanning; DENIED again at
  the first agent step after the enrollment screen closes. If the camera had been allowed,
  Belay restarts once at that moment. CAMERA is left out of the self-grant (R2) and is
  listed in the health report.

### Other Android 17 changes that touch Belay

For apps targeting 37: Encrypted Client Hello; audio from the background needs a
foreground service with while-in-use capability; background activity starts through an
`IntentSender` are tightened (AOSP still exempts the device owner). For all apps on 17: a
memory limiter kills outlier processes. Nothing new for foreground services, package
broadcasts, package visibility or notifications.

---

## Developer verification

### D1. What applies, and when

**Partly as the brief says; some details matter.**

- Since 30 Sep 2026, enforced only for installs from seven participating app stores in
  Brazil, Indonesia, Singapore and Thailand. FAQ [2026-09-30]: "if users sideload your app
  directly, these new verification requirements won't apply to your app yet". In 2027 it
  widens to "all apps on certified Android devices" worldwide (guides [2026-08-18]).
- ADB is exempt: "you are free to install apps without verification with ADB". In AOSP 17
  that's a policy flag (`verification_service_adb`), not a platform guarantee.
- Registration: verify your identity, then register the package name and "the SHA-256
  certificate fingerprint" of the release key. A package that already has installs also
  needs a signed APK containing `assets/adi-registration.properties`.
- **Limited-distribution account** (support.google.com/android-developer-console/answer/17131204):
  free, no ID, but a Google account with 2-Step Verification, a payments profile and a
  contact email. Devices are registered one at a time (a code from the phone). "Any
  devices not authorized won't be able to install or receive updates". The device cap is
  20 or 50: Google's pages disagree.
- **"You can only register new package names that have never been seen before on
  Android."** Installing a release build on a Play-certified phone may let Google see the
  package (Play Protect scans installs). To keep the free path open, register
  `family.brooker.belay` before the release build goes on the Pixel. That's a decision for
  the parent; see docs/phase0-checklist.md, "Before you start".
- Updates a device owner installs itself (the later self-update) go through the verifier
  too: AOSP 17 has no device-owner bypass. Google says apps on fully managed devices are
  exempt; an Android Enterprise Community update says device-owner phones are exempt only
  "until September 2027". Whether an adb-provisioned, unapproved DPC counts isn't stated.
- kidctl measured: on a Pixel 8 with the package and key registered, its over-the-air
  updates installed with no Play Protect dialog.
- Other families can't share Belay's package name: each needs its own, with its own key
  (ROADMAP.md, "Later").

---

## Declarations

### M1. Declaring a monitoring tool

**Contradicted as written in the brief.** There is no `android:isMonitoringTool`
attribute: it's absent from the platform's `attrs_manifest.xml`, `public-final.xml` and
`android.R.attr` in both 37.0 and 37.2, so `aapt2` would reject it. Google Play's
declaration (support.google.com/googleplay/android-developer/answer/12955211) is a
meta-data entry:
`<meta-data android:name="isMonitoringTool" android:value="child_monitoring"/>`. The
allowed values are `child_monitoring`, `enterprise_management` and `other`
(`parental_control` isn't one). Play's example puts it under `<manifest>`, but Android only
reads `<meta-data>` inside `<application>` or a component, so Belay puts it in
`<application>`. Play's stalkerware policy also asks for "a persistent notification at all
times when the app is running" (answer/9888380). Belay has one.

### M2. The 37.2 unknown-sources restriction

**Confirmed; the name differs from the brief.** 37.2 adds
`UserManager.DISALLOW_INSTALL_UNKNOWN_SOURCES_INCLUDING_REGISTERED_APP_STORES`
(`"no_install_unknown_sources_including_registered_app_stores"`). There is no
`…_GLOBALLY_INCLUDING_…`. From 37.2, `DISALLOW_INSTALL_UNKNOWN_SOURCES` and its
`_GLOBALLY` variant "do not apply to installations initiated or performed by registered app
stores" (apps holding `INSTALL_PACKAGES_AS_REGISTERED_APP_STORE`). The new key isn't in
37.0. Phase 2 gates it on `Build.VERSION.SDK_INT_FULL >= 3700002`. (Corrected in C4: for a
device owner, an unknown key is silently ignored; "Invalid restriction key" is only thrown to
permission-based callers.)

---

## Screen time (Phase 3)

### U1. Reading foreground time: `queryEvents`

**Confirmed.** Android 17 (API 37.0). Verified on: AOSP; Docs.

- UsageStatsManager reference [2026-08-28]: `queryEvents(long, long)` (API 21): "Events are only
  kept by the system for a few days"; `queryEvents(UsageEventsQuery)` (API 35) filters by event
  type and package. Both need usage access, and return nothing while the user is locked.
- In AOSP 17 the older `queryEvents(long, long)` is `@Deprecated` behind the flag
  `deprecate_old_query_events_api`: "Future Android versions may no longer support this API due to
  performance and memory concerns" (`core/java/android/app/usage/UsageStatsManager.java`). The
  reference page doesn't show the deprecation yet.
- Fresh: `services/usage/.../UserUsageStatsService.queryStats` reads older intervals from disk and
  appends the in-memory current interval, so an event is visible as soon as the system has
  recorded it. The 20-minute flush to disk (`UsageStatsService.FLUSH_INTERVAL`) doesn't delay it.
- Kept: `UsageStatsDatabase.prune` deletes daily files older than 10 days (weekly: 4 weeks,
  monthly: 6 months, yearly: 2 years).
- Without usage access, `UsageStatsService.hasQueryPermission` fails and the service returns
  null; the client turns that into an empty result. No exception (U4).

Belay's consequence: poll `queryEvents(UsageEventsQuery)` with a stored cursor, compute time in
`:core`, keep its own copy of recent intervals, and never read an empty result as "no use"
without checking usage access. To check on the emulator: a fixture app's `ACTIVITY_RESUMED`
appears within a second of `am start`.

### U2. Daily buckets aren't local days

**Contradicted.** Verified on: AOSP.

- `UserUsageStatsService.updateRolloverDeadline` schedules the next daily rollover 24 hours after
  the current daily bucket began (`UnixCalendar.addDays(1)`), not at local midnight.
- The reference [2026-08-28] warns that for `queryUsageStats` "the begin and end times of the time
  range may be expanded to the nearest whole interval period".

Belay's consequence: never use `INTERVAL_DAILY` buckets for "today". Compute days from events, in
the zone the policy names.

### U3. Usage observers aren't available to Belay

**Contradicted** for an app like Belay. Verified on: AOSP.

- `registerAppUsageObserver` and `registerUsageSessionObserver` are `@SystemApi` and `@hide`. The
  service would accept an active device owner (`UsageStatsService.hasObserverPermission`, with
  "TODO(b/169395065) Figure out if this flow makes sense in Device Owner mode"), but the client
  methods aren't in the SDK. Reaching them means reflection on non-SDK interfaces, which Belay
  doesn't do (developer.android.com/guide/app-compatibility/restrictions-non-sdk-interfaces
  [2026-10-28]).
- `registerAppUsageLimitObserver` needs `SUSPEND_APPS` (`signature|role|verifier`) and
  `OBSERVE_APP_USAGE` (`signature|privileged|role`), or the caller must be the active supervision
  app (`SupervisionManagerInternal.isActiveSupervisionApp`), a system-only role (V3).

Belay's consequence: Belay polls `queryEvents` and enforces its own limits.

### U4. The kid can turn usage access off, and back on

**Confirmed.** Verified on: AOSP.

- Settings (`packages/apps/Settings`, `applications/UsageAccessDetails.java`) enables the switch
  for any app that declares `PACKAGE_USAGE_STATS`. It only warns for a profile owner and has no
  device-owner check. The switch sets the app-op to IGNORED or ALLOWED, so the kid can also turn it
  back on there (Android 17's restricted-settings check can grey out turning it *on* for some
  installs: `checkEcmRestrictionAndSetDisabled`).
- R1 still holds: a device owner can't set the app-op itself; `appops set` over adb works.
- Queries then return nothing (U1).

Belay's consequence: watch it (`AppOpsManager.startWatchingMode`), report it, apply the family's
rule for "can't count", and show the kid how to turn it back on.

### U5. How usage events behave, for counting

**Confirmed in AOSP 17 source; not yet seen on a device.** Checked in `android-17.0.0_r1` while
writing `core/screentime` (UsageStatsService, UserUsageStatsService, UsageStatsDatabase):

- `queryEvents` returns events from `begin` (included) to `end` (not included).
- `UsageEvents.Event.getInstanceId()` is a system API, so an app can tell activities apart only by
  package and class name.
- A destroyed activity is recorded as stopped, and a pause that arrives after the stop still
  counts as the end of its use.
- Every boot records a shutdown event stamped with the last time the stats were saved (stale
  after a crash), then a startup event.
- Events queued while the phone is still locked after a boot are stamped at or after the startup.
- A change of the wall clock of more than 2 seconds shifts all of Android's stored usage history
  by the change (on by default), so Belay keeps its own ledger and re-sends recent days when it
  sees the clock move.

Belay's consequence: `core/screentime/ScreenTime.kt` counts from these rules, keyed by package and
class, keeps its own ledger instead of trusting the history, and treats a boot's shutdown time as
a guess. To check on the emulator: open and close a fixture activity, reboot, and change the clock
by an hour; the ledger's minutes match a stopwatch.

### On the phone (Phase 3's app wiring)

Read in AOSP `android-17.0.0_r1` (and the 37.0 `android.jar`) and on developer.android.com on
2026-11-17 while wiring `core/screentime` into the app. Paths are in `platform/frameworks/base`
unless another project is named. The emulator checks are in `ScreenTimeInstrumentedTest` and
`ci-emulator-test.sh`'s Phase 3 block; the Pixel's in [phase3-checklist.md](phase3-checklist.md).

### U6. What wakes screen time: screen on and off, unlocking, clock and zone changes

**Confirmed.** Verified on: AOSP; Docs. Not checked on its own on the emulator: CI's screen time
counts from usage events with the screen kept on. Pixel pending (Phase 3 checklist, 1.4).

- `core/java/android/content/Intent.java`: `ACTION_SCREEN_ON` and `ACTION_SCREEN_OFF` "You cannot
  receive this through components declared in manifests, only by explicitly registering for it
  with Context.registerReceiver()". Both, and `ACTION_USER_PRESENT`, are protected broadcasts
  (`core/res/AndroidManifest.xml`).
- The implicit broadcast exceptions (developer.android.com/develop/background-work/background-tasks/broadcasts/broadcast-exceptions,
  no date shown) list `TIME_SET` and `ACTION_TIMEZONE_CHANGED` ("Clock apps might need to receive
  these broadcasts"); `USER_PRESENT` and the screen broadcasts aren't on it.

Belay's consequence: `screentime/ScreenWatcher.kt` registers for screen on, off and unlocked once
per process (BelayApp, like PackageWatcher; the DeviceAdminService binding keeps the process,
B7), and runs a step every 60 s while the screen is on and the policy has screen time. The clock
and zone changes go to a manifest receiver (`ClockChangedReceiver`).

### U7. Watching Belay's own usage access

**Confirmed.** Verified on: AOSP; Emulator (Phase 3 CI, `ScreenTimeInstrumentedTest`: turning usage
access off is noticed, and back on too).

- `core/java/android/app/AppOpsManager.java` `startWatchingMode(String op, String packageName,
  OnOpChangedListener)`: "Monitor for changes to the operating mode for the given op in the given
  app package. You can watch op changes only for your UID." No permission is needed for one's own
  package.
- The listener is called from an `IAppOpsCallback.Stub`, so on a binder thread, not the main one.
- Settings' switch and `appops set` both set the package's mode (U4), which this reports.

Belay's consequence: the watcher runs a step at once (`USAGE_ACCESS_CHANGED`, which posts to the
agent thread), so "can't count" applies within a second, and the step reads usage access before
and after its query anyway.

### U8. `queryEvents(UsageEventsQuery)`, and where the keyguard events come from

**Confirmed.** Verified on: AOSP; SDK.

- `core/java/android/app/usage/UsageEventsQuery.java`: `Builder(beginTimeMillis, endTimeMillis)`
  throws `IllegalArgumentException("Invalid period")` when the end is before the begin;
  `setEventTypes` throws for a type outside `NONE..MAX_EVENT_TYPE`. Belay's reader skips an empty
  period and asks only for core's types.
- `UsageStatsManager.queryEvents(UsageEventsQuery)` is `@Nullable` and returns the empty result
  when the service gives none; the older `queryEvents(long, long)` is `@Deprecated` behind
  `FLAG_DEPRECATE_OLD_QUERY_EVENTS_API` (U1). Belay uses the new one from API 35 and the old one
  below it (its minSdk is 31).
- `KEYGUARD_SHOWN` and `KEYGUARD_HIDDEN` come from `ActivityManagerService.reportCurKeyguardUsageEvent`,
  which `ActivityTaskManagerService.setLockScreenShownLocked` posts whenever System UI reports the
  lock screen shown or gone. So dismissing a swipe lock screen (`wm dismiss-keyguard` in the
  tests) records `KEYGUARD_HIDDEN`, and the count starts.

### U9. Settings' usage access switch for Belay

**Confirmed in AOSP Settings; not documented.** Verified on: AOSP.

- `Settings.ACTION_USAGE_ACCESS_SETTINGS` documents "Input: Nothing" and "a matching Activity may
  not exist" (`core/java/android/provider/Settings.java`).
- `platform/packages/apps/Settings` `AndroidManifest.xml`: `Settings$AppUsageAccessSettingsActivity`
  takes the same action with `<data android:scheme="package"/>` and opens
  `applications.UsageAccessDetails`, the one app's switch.

Belay's consequence: "Turn usage access back on" asks for Belay's own page with its `package:`
address, and falls back to the list where nothing handles that (`screentime/UsageAccess.kt`).
Check the button on the Pixel.

### S5. `lockNow` and `<force-lock/>`, and what an update changes

**Confirmed; moved from the drafts with the flag's value and the update question.** Verified on:
AOSP; Emulator (Phase 3 CI: `force-lock` is listed after provisioning, and lock now locks the
screen; what an update's restart changes isn't checked there).

- `services/devicepolicy/.../DevicePolicyManagerService.lockNow`: with the flag
  `lock_now_coexistence` the check is `mPermissions.enforce({MANAGE_DEVICE_POLICY_LOCK,
  LOCK_DEVICE}, USES_POLICY_FORCE_LOCK, …)`, and `PermissionChecker` gives a device owner
  `MANAGE_DEVICE_POLICY_LOCK` (`DEVICE_OWNER_PERMISSIONS`). Without the flag it's
  `DeviceAdmins.getActiveAdminOrCheckPermissionForCaller(caller, USES_POLICY_FORCE_LOCK, …,
  LOCK_DEVICE)`, which needs the admin's `usesPolicy(USES_POLICY_FORCE_LOCK)` and otherwise
  throws "Admin … did not specify uses-policy for: force-lock". Being device owner doesn't skip it
  (`isActiveAdminWithPolicyForUser`: `allowedToUsePolicy && admin.info.usesPolicy(reqPolicy)`).
- The flag (`core/java/android/app/admin/flags/flags.aconfig`) isn't set in `platform/build/release`'s
  `cp1a` (Android 17's first release, which inherits `bp4a` and earlier, none of which set it), so
  it's off unless switched on at run time (it isn't read-only there). `cp2a` sets it `ENABLED`,
  read-only; `trunk_staging` too. So the Pixel's Android 17 may need `<force-lock/>`, and the
  emulator's may.
- **An update doesn't refresh an admin's policies until the next boot.** On `PACKAGE_ADDED` with
  `EXTRA_REPLACING`, `handlePackagesChanged` only checks that the admin is still valid
  (`isActiveAdminPackageValid` parses a new `DeviceAdminInfo` and throws it away); the in-memory
  `ActiveAdmin.info` stays as it was. When the user's data is loaded again, at the next boot
  (`loadSettingsLocked` → `DevicePolicyData.load`), the info comes from the package's meta-data,
  and the stored `<policies>` overwrite it only for an admin that isn't the device or profile
  owner (`overwritePolicies = !dai.getComponent().equals(ownerComponent)`, b/123415062). So a
  provisioned Belay picks up `<force-lock/>` after its first restart with the new version: no
  re-provisioning. Until then (with the flag off) `lockNow` fails, and Belay reports it.
- `ActiveAdmin.dump` prints each admin's `policies:` (`force-lock` among them) in `adb shell
  dumpsys device_policy`; CI checks it.
- **Belay can ask beforehand** (read on 2026-11-18 for the sixth review's G2):
  `DevicePolicyManager.hasGrantedPolicy(admin, USES_POLICY_FORCE_LOCK)` ("whether the
  administrator was activated under an earlier set of policies, but requires additional policies
  after an upgrade"; it throws only for an admin that isn't active) returns
  `administrator.info.usesPolicy(policyId)` for `DeviceAdmins.getActiveAdminUnchecked`'s admin,
  the same in-memory `ActiveAdmin` whose `info` lockNow's check reads without the flag
  (`getActiveAdminWithPolicyForUid` → `isActiveAdminWithPolicyForUser`). So it's false exactly
  while that lockNow throws for force-lock. With the flag on, `PermissionChecker.enforce`
  passes a device owner on `MANAGE_DEVICE_POLICY_LOCK` whatever the admin's policies, so lockNow
  would work while `hasGrantedPolicy` still says no.
- DPM reference [2026-09-16]: "If there's no lock type set, this method forces the device to go to
  sleep but doesn't lock the device." `lockNow` calls `goToSleep` and `IWindowManager.lockNow`.

Belay's consequence: `res/xml/device_admin.xml` declares `<force-lock/>`. A `lock_now` command or
a schedule with `lock` calls `lockNow` once (core's `Commands.plan`, `Upkeep.locks`); a refusal
is reported, for "force-lock" in plain words: "Android lets Belay lock the screen only after the
phone restarts once with this version of Belay." A phone provisioned before Phase 3 needs one
restart after the update; one first set up with a later build, as the family's Pixel will be, has
`<force-lock/>` by the end of `provision.sh`, whose restart reads it (Phase 3 checklist, 0.1). The
kid knows their own PIN, so it's a nudge. Every step asks `hasGrantedPolicy` first
(`enforce/ScreenLock.cannotLock`, and Belay also remembers a force-lock refusal until it
restarts), so while the answer is no, no lock waits for a call, every
`lock_now` is failed in those words without a try, call or not, a schedule's or lost mode's lock
is recorded as it comes, and the phone reports the same words among its problems the whole time
(the sixth review's G2: a lock that waited for a call used to be reported done, and never
locked). With the flag on, Belay goes by `hasGrantedPolicy` all the same, so it doesn't lock
until the restart, though Android would let it.

### S6. Exact alarms for screen time's boundaries

**Confirmed; moved from the drafts.** Verified on: AOSP.

- `apex/jobscheduler/service/.../alarm/AlarmManagerService.isExemptFromExactAlarmPermissionNoLock`:
  System UI, core uids, no DeviceIdleController, or an app on the Doze allowlist
  (`isAppOnWhitelist`). There's no device-owner exemption. Without one of these, `USE_EXACT_ALARM`
  or `SCHEDULE_EXACT_ALARM`, `setExactAndAllowWhileIdle` throws `SecurityException` ("needs to hold
  SCHEDULE_EXACT_ALARM or USE_EXACT_ALARM to set exact alarms").
- An app on the user's power allowlist (`dumpsys deviceidle whitelist +`, B6) gets
  `FLAG_ALLOW_WHILE_IDLE_UNRESTRICTED`: no Doze limit on how often.
- `USE_EXACT_ALARM` is `normal` (`core/res/AndroidManifest.xml`, granted at install) and makes
  `canScheduleExactAlarms()` true by itself (`hasUseExactAlarmInternal`, for targetSdk 33 and up).
  Its holders "always stay in the WORKING_SET or lower standby bucket", but
  `AppStandbyController.getAppMinBucket` returns `STANDBY_BUCKET_EXEMPTED` for an active device
  admin before it looks at exact alarms, so Belay stays exempted (B4; CI checks bucket 5).

Belay's consequence: `PolicyTimer` sets one exact alarm, at the sooner of Phase 2's next change and
screen time's `Decision.nextAt` (a day starting, a schedule starting or ending, a limit running out
while its app is in front, a warning); Belay declares `USE_EXACT_ALARM` in case the allowlist
entry is ever lost. Play's limit on `USE_EXACT_ALARM` doesn't apply: Belay isn't on Play.

### S7. From a shell: is the screen off, or the lock screen up?

**Confirmed.** Verified on: AOSP. For `ci-emulator-test.sh`'s lock-now check.

- `services/core/.../power/PowerManagerService` dumps `  mWakefulness=` with
  `PowerManagerInternal.wakefulnessToString`: `Asleep`, `Awake`, `Dreaming` or `Dozing`.
- `services/core/.../wm/KeyguardController` dumps `  mKeyguardShowing=` (in `dumpsys window`).


### Network logging (Phase 3's last part)

Read in AOSP `android-17.0.0_r1` on 2026-11-17 while building network logging
(`platform/frameworks/base` unless named; `platform/packages/modules/DnsResolver` and
`platform/libcore` for W7), with developer.android.com's network logging guide (W1). W1 moved
here from [the drafts](design/platform-notes-drafts.md), checked again with the source. The
emulator checks are `NetworkLogInstrumentedTest` and `ci-emulator-test.sh`'s network logging
block; the Pixel's in [phase3-checklist.md](phase3-checklist.md) §7.

### W1. Network logging for a device owner

**Confirmed, with limits.** Verified on: AOSP; Docs; Emulator (Phase 3 CI: logging turned on and
off, and an app's lookup in a batch; Android's notice is the Pixel's to show).

- `core/java/android/app/admin/DevicePolicyManager.java`, `setNetworkLoggingEnabled`: for a device
  owner from Android 8 (also a managed profile's owner, and a delegate); "Network logs contain DNS
  lookup and connect() library call events": `getaddrinfo()`, `gethostbyname()`, `connect()`.
  "Events from applications using alternative implementations of libc, making direct kernel
  calls, or deliberately obfuscating traffic may not be recorded"; nor hardcoded IP addresses, an
  app's own name resolution, or datagram sockets that never call `connect()`. "The device owner
  won't be able to retrieve network logs if there are unaffiliated secondary users or profiles on
  the device… Logs will be discarded if the internal buffer fills up while waiting".
- `services/devicepolicy/.../NetworkLoggingHandler`: a batch closes at 1200 events
  (`MAX_EVENTS_PER_BATCH`) or after 90 minutes (an `ELAPSED_REALTIME_WAKEUP` window alarm with a
  30-minute window); a batch with no events isn't closed and nobody is told. At most 5 batches are
  kept (`MAX_BATCHES`), the oldest dropped; 5 minutes after a batch is taken, it and every older
  one are discarded.
- `DevicePolicyManagerService.setNetworkLoggingEnabled` returns at once when logging is already in
  that state; turning it on makes a new `NetworkLogger` (batch tokens and event ids from 0 again),
  turning it off discards everything not taken (`stopNetworkLogging` → `discardLogs`).
- The log is kept only in memory: `NetworkLoggingHandler`'s open batch (`mNetworkEvents`, an
  `ArrayList`) and its closed ones (`mBatches`, a `LongSparseArray`), and `NetworkLogger` writes no
  file. At boot nothing comes back: DPMS starts logging again at `ACTION_USER_STARTED` for the
  system user (its receiver calls `setNetworkLoggingActiveInternal(true)`, which makes a new
  `NetworkLogger`). So a restart loses every lookup Android hadn't handed to Belay yet: the open
  batch, which closes 90 to 120 minutes after the last one (`setWindow` with a 30-minute window)
  or at 1200 events, and a closed batch Belay hadn't taken (it takes each at once, W9). Read for
  the second bypass audit's B4, 2026-11-18. Belay's consequence: a restart can drop up to 2 hours of
  lookups from the record; the phone reports the restart (`last_boot_at`, the newest only), and the
  Network tab says, on the day of the last one while logging was on, that lookups from before it
  may be missing. A record, not a guard: nothing on the phone can keep what Android threw away.
- What the kid sees: DPMS posts "Device is managed" / "Your organization manages this device and
  may monitor network traffic. Tap for details." (`core/res/res/values/strings.xml`,
  `network_logging_notification_title` and `_text`; a device-management resource can replace
  them), at most twice (`ActiveAdmin.DEF_MAXIMUM_NETWORK_LOGGING_NOTIFICATIONS_SHOWN = 2`) and at
  most once a day; turning logging off cancels it and resets the count.
- `isNetworkLoggingEnabled(admin)` reads the admin's flag, which `adb shell dumpsys device_policy`
  prints as `isNetworkLoggingEnabled=<bool>` (`ActiveAdmin.dump`). The client caches it
  (`IpcDataCache`); `saveSettingsLocked`, after every change, invalidates the cache.
- developer.android.com, [Network activity logging](https://developer.android.com/work/dpc/logging)
  (last updated 2026-11-15, read 2026-11-17), agrees: DNS lookups and TCP connections from the
  system's networking calls ("UDP transfers aren't recorded"), and not "Communicating directly
  with a DNS name server", "Calling a Java DNS library to make DNS queries" or "connecting to a
  fixed IP address". Event ids restart "whenever a DPC enables logging or when the device
  restarts"; "When an IT admin turns off network logging, the system deletes any collected and
  unreported logs." The kid sees a section in Quick Settings' device management dialog, and a
  dismissible notification "while the user is new to network logging".

Belay's consequence: `network/NetworkLogStep.kt` sets logging on exactly while the policy's
`network_log` is (a parent's choice), and says so in the report; "What your parent can see" lists
it, and explains Android's "your organization" (Belay can't change Android's words). Apps with
their own DNS aren't logged: the parent page says it's a record, not a filter.

### W6. `dpm force-network-logs`

**Confirmed.** Verified on: AOSP; Docs; Emulator (Phase 3 CI: a batch at once with logging on,
and the refusal with it off). For CI, which can't wait 90 minutes.

- `cmds/dpm/dpm.sh` is `cmd device_policy "$@"`. `DevicePolicyManagerServiceShellCommand` has
  `force-network-logs` ("Makes all network logs available to the DPC and triggers
  DeviceAdminReceiver.onNetworkLogsAvailable() if needed"): it calls `forceNetworkLogs()` until it
  returns 0, sleeping as long as it's told, then prints "Success".
- `DevicePolicyManagerService.forceNetworkLogs`: only the shell or root (`isAdb`), or a holder of
  `FORCE_DEVICE_POLICY_MANAGER_LOGS`; while logging is off it throws `IllegalStateException`
  ("logging is not available"), which the shell prints.
  `NetworkLoggingHandler.forceBatchFinalization` closes a batch at most once every 10 seconds (it
  returns how long to wait), and only one with events in it, and tells Belay only while logging
  isn't paused.
- The guide (W1) gives the command for testing: "The system limits how frequently you can use the
  tool and reports any intentional slowing in the terminal output. If there aren't any logs to
  retrieve, your DPC doesn't receive a callback."

Belay's consequence: `ci-emulator-test.sh` has the fixture app look a name up, waits a few seconds
(Android hears of a lookup after answering it, W7), then forces a batch, and tries again if nothing
came; with logging off, "logging is not available" shows Android's is off too.

### W7. What a DNS event says

**Confirmed.** Verified on: AOSP (DnsResolver, `services/devicepolicy`, `services/core/.../pm`,
libcore); Docs.

- `NetworkLogger`'s netd callback makes a `DnsEvent` of every DNS event of every uid (for a device
  owner on the system user, every user's), named by `PackageManagerInternal.getNameForUid`
  (`ComputerEngine.getNameForUid`): the package name; `<shared user name>:<app id>` for a shared
  user id (like `android.uid.system:1000`, or the shell's `android.uid.shell:2000`); null for a uid
  without one. A `ConnectEvent` is an IP address, a port, the same name and the time.
- `DnsProxyListener.cpp`: `getaddrinfo`, `gethostbyname`, `gethostbyaddr` and `res_nsend` (A and
  AAAA queries only) report the event after answering the app, with the name as the app gave it
  (any case, a trailing dot, an IP address as typed), the answer's addresses (none when it failed)
  and the uid, a uid whose networking is blocked too. A reverse lookup (`gethostbyaddr`) reports
  the name it found, or "null", with no addresses.
- The event's time is `System.currentTimeMillis()` in system_server when it came
  (`NetdEventListenerService.onDnsEvent`).
- `platform/libcore`: `InetAddress.getAllByName` is not the guide's "Java DNS library" (one that
  sends its own queries): it calls `getaddrinfo` (`Inet6AddressImpl.lookupHostByName` →
  `Libcore.os.android_getaddrinfo`), after a cache of its own (`AddressCache`: 16 names for 2
  seconds), so a name the same app asks for again within 2 seconds isn't looked up, or logged,
  again. Without `INTERNET` the lookup fails before the resolver (libcore turns `EACCES` or
  `EPERM` into "missing INTERNET permission?").

Belay's consequence: core's `NetworkDigest` reads only `DnsEvent`s, keeps a lookup only for a plain
package name (never a shared user id, where Belay can't tell which app it was), and reduces the
name itself: lowercase, Punycode, a trailing dot dropped, checked like a hostname, IP addresses,
`arpa` names (reverse lookups) and "null" dropped (`network/Domains.kt`). The fixture app asks for
`INTERNET` and looks up a new name each try, so CI's lookups reach Android's log.

### W8. Another user or profile pauses logging; batches by token

**Confirmed.** Verified on: AOSP; Docs.

- `DevicePolicyManagerService.maybePauseDeviceWideLoggingLocked` (at `ACTION_USER_ADDED`, and
  when logging is turned on): with a device owner, while `areAllUsersAffiliatedWithDevice()` fails
  (any alive user other than the device owner's without an affiliated profile owner, V2),
  `NetworkLogger.pause()`: Android keeps logging and closing batches, but tells the admin nothing,
  and `retrieveNetworkLogs` throws `SecurityException` (`checkAllUsersAreAffiliatedWithDevice`).
- At `ACTION_USER_REMOVED` of an unaffiliated user, Android first **discards** every log it has
  ("so that the device owner cannot retrieve data about that user after it's gone"), then resumes
  if every remaining user is affiliated: what was logged during the pause is gone, and the next
  notice is for a batch closed after it.
- `NetworkLoggingHandler.retrieveFullLogBatch(token)` finds any batch still kept by its token (they
  count up from 1, and Belay is told the newest), "without interfering with the admin's ability to
  collect logs out-of-order"; one discarded or never made is null.
- The guide (W1) says the same, and names who can't be affiliated, so pauses logging while there:
  guest users, clone profiles and private space profiles. "Fully managed devices block managed,
  clone, and private space profiles by default"; "Full buffers discard logs while paused, and
  removing an unaffiliated user or profile clears buffered logs before logging resumes."

Belay's consequence: the report says `paused` while the phone counts another user or profile
(`getSecondaryUsers`, V2) or Android refused the last batch, and the parent page says Belay notes
nothing then; days during a pause are simply missing, not zero. When told of batch N, Belay takes
the ones since the last it took too, at most 5 back (core's `NetworkLog.tokens`), so a notice it
missed loses nothing.

### W9. The notice reaches the admin receiver

**Confirmed.** Verified on: AOSP.

- `NetworkLoggingHandler` calls `DevicePolicyManagerService.sendDeviceOwnerOrProfileOwnerCommand(
  ACTION_NETWORK_LOGS_AVAILABLE, …)`: an explicit broadcast to the device owner's admin component
  (or a network-logging delegate's), with `FLAG_RECEIVER_FOREGROUND`, so a manifest receiver gets
  it with no intent filter, like `onUserAdded`. `DeviceAdminReceiver.onReceive` calls
  `onNetworkLogsAvailable(context, intent, batchToken, networkLogsCount)`, whose reference says
  "the app should ensure that any long-running work is not executed synchronously inside the
  callback".

Belay's consequence: `AdminReceiver.onNetworkLogsAvailable` holds the broadcast open (`goAsync`)
and takes the batch on the agent thread, at once (it's discarded 5 minutes after it's taken), then
runs a step for the report.

---

## Emulator images

- Android 17 x86_64 images with 4 KB pages exist only for 37.0
  (`system-images;android-37.0;google_apis;x86_64` and `google_apis_playstore`); 37.1 and
  37.2 only come as `_ps16k` (16 KB pages). Most Pixels use 4 KB pages, so CI uses 37.0:
  developer.android.com/guide/practices/page-sizes [2026-11-30] lists a developer option for
  16 KB pages on the Pixel 8, 8 Pro, 8a, 9, 9 Pro, 9 Pro XL and 9a; it doesn't mention newer
  Pixels (checked 2026-12-05).
- CI uses the Google APIs image (no Play Store, so no Play Protect prompts). The Play
  Store image is closer to the Pixel for Play Protect behavior.
- This sandbox has no `/dev/kvm`; the emulator runs only in CI (GitHub's Linux runners
  have KVM).

## Talking to the server (Phase 1)

### K5. Which apps have special access

**Confirmed** in AOSP 17 (`core/java/android/provider/Settings.java`,
`DevicePolicyManagerService`):

- `Settings.Secure.ENABLED_NOTIFICATION_LISTENERS` (`@hide`) and
  `ENABLED_ACCESSIBILITY_SERVICES` are marked `@Readable`: any app can read them, as
  colon-separated component names. Belay reads each once per scan to report
  "reads notifications" and "accessibility" per app.
- `DevicePolicyManager.getActiveAdmins()` needs no permission for the caller's own user:
  Belay reports "device admin" from it.

### N1. HTTPS only, with the system's CAs

**Confirmed** (developer.android.com/privacy-and-security/security-config [2026-08-28]; the
Android 17 behavior changes [2026-11-11]).

- The agent's network security config (`res/xml/network_security_config.xml`) allows no
  cleartext and trusts only the system's CAs: no user CAs, no pinning. OkHttp follows the
  config's cleartext rule on Android. Release builds also use OkHttp's `MODERN_TLS` only
  and follow no redirects.
- Debug builds replace the file (`src/debug/res/xml`) to allow plain http to `10.0.2.2`,
  the emulator's alias for the host computer's loopback, and `127.0.0.1`. CI's end-to-end
  test uses it to reach a server on the runner.
- Certificate Transparency: on by default for apps targeting 37 (R4). OkHttp uses the
  platform's TrustManager, so it should apply; **unproven** until a phone talks to a
  server with a non-CT certificate.

### N2. EmojiCompat and Google Play services

**Confirmed** in the androidx source (`emoji2/.../DefaultEmojiCompatConfig.java`,
androidx-main): "The default config will use downloadable fonts to fetch the emoji compat
font file", from a system `ContentProvider` with the `androidx.content.action.LOAD_EMOJI_FONT`
intent filter. On a Pixel that's Google Play services' font provider. Compose starts it
through `androidx.emoji2.text.EmojiCompatInitializer` (androidx.startup). Belay removes
that initializer in its manifest (`tools:node="remove"`), so it never asks Play services
for anything; the phone's own emoji font still renders.

### E1. Enrolling over adb

**Confirmed** in AOSP 17; seen in CI from Phase 1.

- `provision.sh --server --code` sends `am broadcast -a family.brooker.belay.ENROLL` to
  `EnrollReceiver`, which is exported but protected by `WRITE_SECURE_SETTINGS`
  (`signature|privileged|development|role|installer`). The shell package holds it;
  ordinary apps can't get it, except by `pm grant` over adb, and an app keeps that grant
  after the debugging lock turns adb off (T21). So this path may replace an existing
  connection only while Belay doesn't hold the debugging lock, or while a parent opened
  repair access (maintenance, or the recovery key); otherwise it answers `failed: locked`.
  (The idea is kidctl's; the code is Belay's.)
- `am broadcast` sends an ordered broadcast and waits, printing
  `Broadcast completed: result=…, data="…"` (`ActivityManagerShellCommand`). Belay answers
  `enrolled: "<name>" on <host>` or `failed: <problem>`, never the token.
- A background broadcast gets 60 s (`BROADCAST_BG_TIMEOUT`); enrolling allows itself 40.
- Right after a restart the phone may not be online for a few seconds. In CI run 14, the
  ATD image's enrollment 2 s after `provision.sh`'s restart failed with
  `ConnectException: Failed to connect to /10.0.2.2:8080`, while the Google APIs image's,
  2.5 s after boot, worked. `provision.sh` now tries again every 5 s for a minute while the
  server can't be reached; the code is only used once the server answers. In run 15 the
  ATD image needed one retry and enrolled about 6 s after boot.

## Enforcing (Phase 2)

All read in AOSP `android-17.0.0_r1` (and the 37.0 and 37.2 `android.jar`), the
DevicePolicyManager [2026-09-16], UserManager [2026-08-28] and Doze [2026-10-22] reference
pages, and Chromium's policy definitions, on 2026-11-17. Emulator checks run in Phase 2 CI;
the rest needs the Pixel ([phase2-checklist.md](phase2-checklist.md)).

### C1. Suspending apps

**Confirmed.** `setPackagesSuspended`: the policy engine keeps each admin's set, and
PackageManager attributes the suspension to "android". Android refuses to suspend device
admins, the active launcher, the required installer, uninstaller and verifier, the default
dialer, the permission controller, protected and required system packages, libraries, apps
with `OP_SYSTEM_EXEMPT_FROM_SUSPENSION`, and DevicePolicyManager's `policy_exempt_apps`. A
suspended app's activities stop and can't start, its notifications are hidden, and it can't
show toasts or dialogs or play audio, so a suspended clock can't ring: Belay leaves the clock
out of a pause. Its process keeps running. From a shell, the `User 0: … suspended=…` line of
`dumpsys package <pkg>`.

### C2. What a suspended app shows

**Confirmed in AOSP; check the title on the Pixel.** The launch is intercepted and Settings'
`ActionDisabledByAdminDialog` opens. On a fully managed phone its title is "Blocked by work
policy" and its text is the device owner's short support message (otherwise "For more info,
contact your IT admin"). Belay sets that message to "Your parent manages this phone with
Belay…", or the parent's own words. `getSuspendPackagesTitle` ("Can't open this app") exists,
but no AOSP 17 controller calls it. With Android's own supervision on, the dialog shows "Ask
for help" instead. Belay's own notification names the waiting app.

### C3. Hiding apps

**Confirmed.** `setApplicationHidden(true)` kills the app and sends `PACKAGE_REMOVED` (not
`FULLY_REMOVED`); showing it again sends `PACKAGE_ADDED`. A hidden app is invisible to
queries without `MATCH_UNINSTALLED_PACKAGES`, keeps `FLAG_INSTALLED`, and still matches intent
queries with that flag. Belay reads its inventory with that flag, so blocked apps stay
present (no "removed" or "installed" events). The policy engine only acts when its stored
value changes, so after a reinstall Belay sets "not hidden" and then "hidden" again.
`pm list packages <pkg>` leaves a hidden app out; `-u` lists it.

### C4. User restrictions

**Confirmed; corrects M2.**

- API levels: `DISALLOW_CONFIG_DEFAULT_APPS` 34, `DISALLOW_SIM_GLOBALLY` 35,
  `…_INCLUDING_REGISTERED_APP_STORES` 37.2; every other one Belay uses is at or below its
  minSdk 31. `setAutoTimePolicy` exists from 36.
- For a device owner, an unknown key is silently ignored.
- `DISALLOW_DEBUGGING_FEATURES` turns `ADB_ENABLED` and `ADB_WIFI_ENABLED` off.
- `DISALLOW_ADD_USER` is a base restriction only after full managed provisioning, not after
  `dpm set-device-owner`, so Belay sets it itself.
- **`DISALLOW_SIM_GLOBALLY` only blocks downloading eSIMs.** A physical SIM swap isn't
  blocked; Belay reports a changed SIM instead (opaque ids, never the number).
- `UserManager` declares 85 restriction keys (`DISALLOW_`, `ENSURE_` and `ALLOW_` constants,
  hidden ones included; 73 in the public API 37 stubs), in
  `core/java/android/os/UserManager.java`. The server knows them all
  (`server/src/family/android.ts`), so a key the phone reports in
  `health.foreign_restrictions` that isn't one of them reaches an AI only as untrusted text.

### C5. The unknown-sources restrictions and adb

**Confirmed for 37.0.** Creating an install session only checks `DISALLOW_INSTALL_APPS`, and
the shell holds `INSTALL_PACKAGES`, so the unknown-sources check is never reached: `adb install`
and `provision.sh` keep working. **37.2's `…_INCLUDING_REGISTERED_APP_STORES` is unverified:**
its documentation says only privileged installers "explicitly allowed as trusted sources" may
install, and 37.2's source isn't published. Test `provision.sh`'s update on the Pixel.

### C6. Private DNS

**Confirmed.** `setGlobalPrivateDnsModeSpecifiedHost` is device owner only. Android checks the
host over TLS (port 853) **inside the caller's process**, with no connect timeout, so Belay
calls it on its own thread with its own timeout. It answers "host not serving" whenever the
phone is offline (Belay tries again later and doesn't report it while offline), and throws
`SecurityException` while any other user or profile exists (C11). Afterwards the whole phone
looks names up at that host.

### C7. Chrome's managed configuration

**Names and types confirmed** (Chromium's policy definitions and `PolicyConverter.java`), all
supported on Android: `IncognitoModeAvailability` int, `ForceGoogleSafeSearch` bool,
`ForceYouTubeRestrict` int, `SafeSitesFilterBehavior` int (Chrome 116+), `DownloadRestrictions`
int (3 blocks all; Chrome 131+), `URLBlocklist` and `URLAllowlist` as `String[]`,
`DnsOverHttpsMode` string, and `ProxySettings`, a dictionary given as a JSON string (H2). An
empty bundle clears Belay's settings. Whether Chrome applies them without managed Google Play
is checked on the Pixel.

### C8. Factory reset protection

**Confirmed in AOSP; release builds only.** `setFactoryResetProtectionPolicy` notifies the
reset-protection agent itself; without one (emulators) it throws
`UnsupportedOperationException`. Belay also sends `FRP_CONFIG_CHANGED` to Play services, as
Google's guide says. Reset protection doesn't apply while OEM unlocking is on, and Belay can't
read that state.

### C9. Network in Doze, and exact alarms

**Confirmed in AOSP.** A process at or above bound-foreground-service state keeps network
access in Doze, so Belay's long-poll works while the phone idles (the Doze page doesn't list
this exception). Apps on the battery allowlist may set exact alarms without
`SCHEDULE_EXACT_ALARM`, which Belay uses for when a pause or maintenance ends.

### C10. What Belay reads without permissions

**Confirmed.** The default and system dialer, the default SMS app, the browsers (by the browser
role's own test), the current keyboard (`DEFAULT_INPUT_METHOD` is `@Readable`), and the SIM's
state, carrier id and default subscription id. Reading the emergency role holder needs a
privileged permission, so Belay finds emergency apps by resolving `EMERGENCY_ASSISTANCE` among
system apps. These make up the never-blocked list, with the keyboard that came with the phone
(texting 988 needs one).

### C11. Android's own Parental Controls profile

**Detectable, not identifiable.** The supervising profile's type and `SupervisionManager` are
system APIs. `getSecondaryUsers` counts it with any other user, and `onUserAdded` /
`onUserRemoved` tell Belay when one appears. Belay reports "another user or profile" plainly,
re-applies its suspensions (which the profile's app rules can lift), and doesn't remove it:
public APIs can't tell it apart from another user ([design](design/phase10-android-parental-controls.md)).
From Phase 10 a parent can ask Belay to remove it (V2).

## Getting around Belay (the Phase 2 audit)

What a kid with Settings, quick settings, the approved apps, Chrome, Play, a friend's phone or
laptop and a café's Wi-Fi can do against Phase 2's rules on Android 17. All read on
2026-11-17 in AOSP `android-17.0.0_r1` (`platform/frameworks/base` unless another project is
named), Chromium's `main` branch, and the pages named. None of it is seen on the Pixel yet
([phase2-checklist.md](phase2-checklist.md) §7); what CI shows is said. The threat model has
what each means for the kid ([threat-model.md](threat-model.md#getting-around-belay-the-phase-2-audit)).

### H1. Settings' reset options

**Neither reset gets around a lock Belay holds.** Verified on: AOSP.

- Settings' Reset options (`packages/apps/Settings` `res/xml/reset_dashboard_fragment.xml`):
  "Reset mobile network settings" is a `RestrictedPreference` for `no_network_reset`, and
  "Reset Bluetooth & Wi-Fi" checks `DISALLOW_NETWORK_RESET` too
  (`network/BluetoothWiFiResetPreferenceController.kt`); "Reset app preferences" is one for
  `no_control_apps` (`DISALLOW_APPS_CONTROL`), and so is the same item in the app list's menu
  (`applications/manageapplications/ManageApplications.java`). "Erase eSIMs" only needs
  `DISALLOW_CONFIG_MOBILE_NETWORKS` off (`network/EraseEuiccDataController.java`).
- A network reset (`network/ResetNetworkOperationBuilder.java`) calls ConnectivityManager's,
  VpnManager's, Wi-Fi's, Wi-Fi Direct's and NetworkPolicyManager's `factoryReset`, clears
  Bluetooth, the APNs and IMS, and can erase eSIMs. `ConnectivityService.factoryReset`
  (`packages/modules/Connectivity` `service/src/com/android/server/ConnectivityService.java`)
  turns airplane mode off and sets Private DNS back to Automatic **unless
  `DISALLOW_CONFIG_PRIVATE_DNS` is set**, which Belay's Private DNS lock is.
  `VpnManagerService.factoryReset` does nothing under `DISALLOW_CONFIG_VPN`. Nothing in it
  touches suspended or hidden apps, user restrictions or managed configurations (Chrome's,
  Play's). It does forget the saved Wi-Fi networks, so the phone can go quiet until the kid
  joins one again.
- "Reset app preferences" (`ResetAppsHelper.resetApps`): resets each app's notification
  settings, re-enables apps the user turned off (`COMPONENT_ENABLED_STATE_DISABLED_USER`;
  Belay never disables, it hides), clears default-app choices
  (`PreferredActivityHelper.resetApplicationPreferences`, which also resets runtime
  permissions, but `AppIdPermissionPolicy.resetRuntimePermissions`, in
  `services/permission`, skips any granted or denied by policy), resets battery optimization
  for apps that aren't system, default or active device admins (`BatteryOptimizeUtils`,
  SettingsLib's `PowerAllowlistBackend.isDefaultActiveApp`: Belay is skipped), clears data
  restrictions, and calls `AppOpsManager.resetAllModes`, which puts every app-op that allows a
  reset back to its default (`AppOpsService.resetAllModes`). `GET_USAGE_STATS` allows a reset
  (`AppOpsManager`'s table), so **Belay's usage access, granted with `appops set`, goes**: the
  same as the kid turning it off in Settings (R1, U4), and reported the same way.
- No user restriction covers Settings' usage access switch for an app that has it
  (`applications/UsageAccessDetails.java`: only "restricted settings" when turning it on).

Belay's consequence: no lock for either reset. `DISALLOW_NETWORK_RESET` would add nothing
while Private DNS is locked, and `DISALLOW_APPS_CONTROL` wouldn't keep usage access on (the
switch stays) but would stop the kid uninstalling, force-stopping or clearing any app.

### H2. Proxies: Wi-Fi, the APN, and a global one

**A proxy gets around Private DNS; Chrome can be told to ignore it, and Belay reports one.**
Verified on: AOSP; Chromium source; Emulator (Phase 2 CI: `EnforcementInstrumentedTest` sets a
global proxy, which Belay sees come and go, and Chrome's configuration); Pixel pending.

- An HTTP proxy resolves the names it's asked for itself, so an app that uses one doesn't look
  them up on the phone, and Private DNS never sees them. A proxy given by IP address needs no
  lookup at all; CleanBrowsing's Family filter "blocks proxy and VPN domains", which doesn't
  cover an address (cleanbrowsing.org/filters, read 2026-11-17).
- Where a proxy comes from: a Wi-Fi network's Advanced options (manual, or a proxy script's
  URL), only blocked by `DISALLOW_CONFIG_WIFI`, which also stops adding networks; an APN's
  proxy on mobile data (Settings' `network/apn/ApnSettings.java` is a restricted fragment for
  `DISALLOW_CONFIG_MOBILE_NETWORKS`; carriers can also make APNs read-only); or a global proxy:
  `settings put global http_proxy host:port` over adb (`ProxyTracker.loadDeprecatedGlobalHttpProxy`;
  `:0` clears it, but only once ConnectivityService handles the change: it reads the setting
  then, and an empty one changes nothing, so deleting the setting right after `:0` can leave the
  proxy on; seen on the google_apis emulator, 2026-11-18), or a device owner's
  `setRecommendedGlobalProxy`.
- Reading it: `ConnectivityManager.getDefaultProxy()` is `ConnectivityService.getProxyForNetwork`
  for the caller's default network: the global proxy if there is one, otherwise the network's
  own (`LinkProperties.getHttpProxy`), with no permission needed. A network callback's
  `onLinkPropertiesChanged` sees a Wi-Fi or APN proxy change; a global one doesn't change link
  properties.
- Chrome's `ProxySettings` policy (`components/policy/resources/templates/policy_definitions/
  Miscellaneous/ProxySettings.yaml`): a dictionary, supported on Android from Chrome 30, whose
  `ProxyMode` "direct" means "Never use a proxy server and always connect directly". The older
  `ProxyMode` policy (`Proxy/ProxyMode.yaml`, also Android 30+) is deprecated in its favor.
  Chrome on Android parses a string given for a dictionary policy as JSON
  (`components/policy/core/common/android/policy_converter.cc`, `ConvertValueToSchema`).
- WebView (in-app browsers) and other apps' HTTP stacks follow the system proxy; Chrome's
  managed configuration doesn't reach them.

Belay's consequence: Chrome's configuration carries `ProxySettings` `{"ProxyMode":"direct"}`
(core's `ChromeConfig.PROXY_DIRECT`). On a network that only works through a proxy, Chrome then
can't open pages. Belay reports a proxy on the default network while the policy has a web
filter (core's `Workarounds`), at every step and at once when link properties change, without
its address; the server shows it as someone maybe getting around Belay. Belay's own connection
to the server goes direct too (OkHttp's `Proxy.NO_PROXY`; by default OkHttp follows the
system's proxy), so a proxy can't hold that report back; on a proxy-only network the phone shows
as silent. Locking Wi-Fi's or the mobile network's settings is the family's choice (threat
model).

### H3. Apps a parent approved, in special roles

**Nothing an approved app does in these roles undoes Belay; profiles can't be made.**
Verified on: AOSP; Docs.

- Work, clone and private profiles: `DevicePolicyManagerService.setDeviceOwner` sets
  `DISALLOW_ADD_MANAGED_PROFILE`, `DISALLOW_ADD_CLONE_PROFILE` and `DISALLOW_ADD_PRIVATE_PROFILE`
  on every user ("to prevent the co-existence of a managed profile and a device owner"), and
  `applyProfileRestrictionsIfDeviceOwnerLocked` sets them again; `UserManagerService.createUserInternal`
  checks each type's own restriction. Settings' cloned apps use `createProfile`
  (`applications/manageapplications/CloneBackend.java`), so they're refused. The UserManager
  reference: `DISALLOW_ADD_MANAGED_PROFILE` is "silently ignored when applied by the device
  owner" (deprecated since API 30). They show in `foreign_restrictions` (V4).
- `DISALLOW_GRANT_ADMIN` (API 34) is about admin *users* ("only effective in environments where
  multiple admins are allowed"), not device admin apps. Nothing stops an app becoming a device
  admin; one can't wipe the phone while `DISALLOW_FACTORY_RESET` holds
  (`DevicePolicyManagerService.wipeDataNoLock`: `isAdminAffectedByRestriction`), and without
  that lock the kid can reset from Settings anyway.
- An accessibility service or a notification listener acts as the kid could: it can't change a
  locked setting, a policy-fixed permission, a suspension or a managed configuration. A
  listener can snooze notifications, Belay's ongoing notice too
  (`NotificationManagerService.snoozeNotificationInt` has no ongoing check), which only hides it
  from the kid. A keyboard sees everything typed.
- `setPermittedAccessibilityServices` and `setPermittedInputMethods` (API 21): "System
  accessibility services are always available to the user", and "System input methods are
  always available" (the DevicePolicyManager javadoc), so the phone's own (on a Pixel, Gboard and
  the Accessibility Suite) stay whatever the list; a list must include every non-system one
  that's on, or the call fails. Android 17's UserManager also has a hidden
  `DISALLOW_NON_TOOL_ACCESSIBILITY_SERVICE`, for Advanced Protection.

Belay's consequence: no default change. Belay already reports, per app, an enabled
accessibility service or notification listener and an active device admin (core's
`SensitivePermissions`); keyboards aren't listed yet.

### H4. Chrome itself

**Its configuration survives what the kid can do to Chrome.** Verified on: AOSP; Chromium
source; Pixel pending.

- Managed configurations live in the user's system directory (`UserManagerService.setApplicationRestrictions`:
  `res_<package>.xml` under `/data/system/users/<user>`), so clearing Chrome's storage, or
  "Uninstall updates" on the factory Chrome, keeps them. Belay's policies need at most Chrome
  131 on Android (`DownloadRestrictions`; `SafeSitesFilterBehavior` 116, `DnsOverHttpsMode` 85,
  `ProxySettings` 30), from late 2024; which Chrome a Pixel's Android 17 image has is to check.
  `policy_converter.cc` passes a key outside Chrome's schema on as given; chrome://policy shows
  what Chrome applied.
- `DnsOverHttpsMode` "off" (`Miscellaneous/DnsOverHttpsMode.yaml`, Android 85+) keeps Chrome on
  the phone's resolver (C7). A Custom Tab another app opens is Chrome's, under the same
  configuration (to check on the Pixel). "Request desktop site" changes what a site is told,
  not a policy; Lens opens the Google app (H5).

### H5. Browsing without a browser

**Everything that looks names up on the phone gets the filter, except the captive portal.**
Verified on: AOSP; Docs.

- An app that looks names up through Android's resolver gets the filter: WebView (in-app
  browsers) does, and the Google app, Play and YouTube are expected to (to check on the Pixel:
  a filtered site should show the filter's block page in each). CleanBrowsing's Family filter
  "sets Google, Bing and Youtube to SafeSearch" at the DNS level (cleanbrowsing.org/filters,
  read 2026-11-17), so SafeSearch holds there too. Only Chrome gets Chrome's policies. "No
  browsers" hides only apps that pass the browser role's test (C10), which the Google app,
  Gemini, Files, Play and YouTube don't.
- Gemini and the Google app's AI answers fetch and summarize pages on Google's servers: the
  phone's filter never sees those pages.
- The captive-portal login (`packages/modules/CaptivePortalLogin`,
  `CaptivePortalLoginActivity.java`) binds to the network with `getPrivateDnsBypassingCopy()`, on
  purpose: a portal can't be reached through Private DNS. Its web view opens any http or https
  address (`shouldOverrideUrlLoading`) until the network validates. From Android 16 it may use a
  Custom Tab of the default browser instead, with Private DNS bypassed for that browser on that
  network (`bypassVpnAndPrivateDnsForCustomTabsProvider`). A network the kid makes that never
  validates (a laptop's hotspot with a portal) keeps it open.

### H6. Developer options without USB debugging

**Wireless debugging is adb without a computer; Belay reports it.** Verified on: AOSP.

- `Settings.Global.ADB_WIFI_ENABLED` ("adb_wifi_enabled") is `@Readable` for apps;
  `ADB_ENABLED` is `@Readable(redactedValue = "0")`, "always 0 for all third-party apps"
  (`core/java/android/provider/Settings.java`; `SettingsProvider.getEffectiveValue`). Wireless
  debugging pairs with a code from another phone, or from an app on the same phone (an
  on-device adb client), so it needs no computer.
- What adb's shell can't do under Belay's locks (`UserRestrictionsUtils.isSettingRestrictedForUser`):
  write Private DNS's mode or host, automatic time or time zone, or turn adb on again while the
  debugging lock holds; nor lift a suspension Android attributes to "android" (C1), force-stop
  the device owner (B5) or uninstall it. What it can: turn usage access off, set a global proxy
  (H2), install apps (C5; they still wait for a parent), and crash Belay (it comes back).
- Mock locations need a mock-location app chosen in Developer options; Belay marks a fix with
  `Location.isMock()` (L1, the protocol's `mock`). "Background process limit" only kills cached
  processes (`ActivityManagerService.setProcessLimit` → `psc/OomAdjuster`); Belay's isn't one.
  "Standby apps" can't move an app out of the exempted bucket
  (`AppStandbyController.setAppStandbyBucket`: "Don't allow changing bucket if higher than
  ACTIVE"). "Don't keep activities" only closes screens; "Force allow apps on external" moves
  storage.

Belay's consequence: wireless debugging on is reported (core's `Workarounds`) except in
maintenance or repair access; the debugging lock (hardening, release builds) is what closes it.

### H7. Instant apps

**Gone.** developer.android.com/topic/google-play-instant [2026-06-24]: "Starting December 2025,
Instant Apps cannot be published through Google Play, and all Google Play services Instant
APIs will no longer work. Users will no longer be served Instant Apps by Play using any
mechanism." An instant app could still be installed over adb (`pm install --instant`), which is
H6's.

### H8. The time zone

**The date and time lock covers the zone, but keeps the zone the phone has; Belay keeps it
automatic.** Verified on: AOSP; Emulator (Phase 2 CI: `EnforcementInstrumentedTest`).

- The time zone detector refuses user configuration (manual zone, and the automatic switch)
  while `DISALLOW_CONFIG_DATE_TIME` holds
  (`services/core/java/com/android/server/timezonedetector/ServiceConfigAccessorImpl.isUserConfigAllowed`),
  and SettingsProvider refuses writes of `AUTO_TIME_ZONE` under it, from adb too.
- `DevicePolicyManager.setAutoTimeZonePolicy` (API 36) sets the automatic time zone through the
  policy engine (`AUTO_TIME_ZONE_ENABLED`, or `…_NOT_CONTROLLED_BY_POLICY` to hand it back);
  `setAutoTimeZoneEnabled(admin, true)` (API 30) only writes the setting. Both check
  `SET_TIME_ZONE`, which DevicePolicyManager's own checks give the device owner
  (`services/devicepolicy` `PermissionChecker`, with `SET_TIME` for `setAutoTimePolicy`).

Belay's consequence: with the date and time locked, Belay sets the automatic time zone as it
sets automatic time, so a zone set by hand before the lock can't shift a schedule (screen
time's zone is the phone's by default).

### H9. Other screens and modes

**Verified on: AOSP; Pixel pending.**

- Guest mode: `UserManagerService.createUserInternal` checks `DISALLOW_ADD_USER` for a guest
  (and `DISALLOW_ADD_GUEST` when that flag is on), and Belay also sets `DISALLOW_USER_SWITCH`.
- The lock screen's emergency dialer (`packages/services/Telephony` `EmergencyDialer.placeCall`)
  calls only numbers `TelephonyManager.isEmergencyNumber` accepts; 988 isn't one (T3), so 988
  needs the phone unlocked, which the kid can.
- Screen pinning, split screen and picture-in-picture: when packages are suspended,
  `RecentTasks.onPackagesSuspendedChanged` removes the tasks whose root activity is theirs
  (`ActivityTaskSupervisor.removeTask`, which also ends screen pinning: `clearLockedTask`), and
  their overlay windows hide (`WindowState.setHiddenWhileSuspended`, overlays and toasts only).
  An activity of a suspended app inside another app's task (a Custom Tab) isn't removed.
- The assistant: the voice-interaction service has no suspension check
  (`services/voiceinteraction`), and an assistant's session window isn't an overlay, so the
  assistant may still answer while its app is suspended by a pause or bedtime. What it can open
  is suspended; its own answers aren't.

### H10. Offline

**Nothing in the policy expires.** Verified on: Belay's code (core). The phone keeps enforcing the
last policy it stored; `issued_at` isn't used to stop. Only what's meant to end does: a pause's
`until`, maintenance, the recovery key's 24 hours, screen time's days and extra minutes, and
commands past `expires_at`. Suspensions and restrictions are Android's own state, kept across
restarts (C1, C4).

### H11. Bluetooth, Quick Share, USB file transfer and USB drives

**No way round the rules.** Verified on: AOSP; SDK. An APK received any of these ways can't be
installed (`DISALLOW_INSTALL_UNKNOWN_SOURCES_GLOBALLY`, C5); apps shared from Play install
through Play and wait for a parent. Photos, videos and files can arrive, which Belay doesn't
filter. `DISALLOW_USB_FILE_TRANSFER` (API 18), `DISALLOW_MOUNT_PHYSICAL_MEDIA` (21) and
`DISALLOW_BLUETOOTH_SHARING` (26) stop those ways, and the parent's own copying too.

### H12. Belay's own settings that a device owner doesn't lock

**Verified on: AOSP.**

- Belay's runtime permissions are fixed by policy (R2), and survive "Reset app preferences" (H1).
- Battery: Settings shows a device owner as Unrestricted and greyed (B6), and the reset skips it.
- Exact alarms: the battery allowlist exempts Belay, with `USE_EXACT_ALARM` behind it (S6).
- Its foreground service: quick settings' active-apps list shows no Stop button for a device
  owner or active admin (SystemUI `qs/FgsManagerController.kt`: `REASON_DEVICE_DPC`,
  `REASON_ACTIVE_DEVICE_ADMIN` → `HIDE_BUTTON`); force stop is ignored (B5).
- Usage access: the kid can turn it off (U4), and "Reset app preferences" does (H1); Belay
  notices within a second (U7) and reports it.

## Updating Belay, other users (Phases 6 and 10)

All read in AOSP `android-17.0.0_r1` on 2026-11-17 (`platform/frameworks/base` unless named;
`device/generic/goldfish` for the emulator). Moved here from
[the drafts](design/platform-notes-drafts.md) as they were checked again (I2, I3, V1, V2), with
new entries. The emulator checks run in CI (`SelfUpdateInstrumentedTest`,
`OtherUsersInstrumentedTest`, `ci-emulator-test.sh`); the Pixel's in
[phase6-checklist.md](phase6-checklist.md).

### I2. Silent installs by the device owner

**Confirmed.** Verified on: AOSP; Docs; Emulator (Phase 6 CI: Belay's own update, and
`SelfUpdateInstrumentedTest`'s session on the fixture app).

- `services/core/.../pm/PackageInstallerSession.computeUserActionRequirement`: "Device owners and
  affiliated profile owners are allowed to silently install packages": when
  `isInstallerDeviceOwnerOrAffiliatedProfileOwner()` (DevicePolicyManagerInternal
  `canSilentlyInstallPackage`: the default device owner, on a user affiliated with the device;
  the system user always is, `DeviceAdmins.isUserAffiliatedWithDeviceLocked`), no user action is
  needed unless the session forces one. `REQUEST_INSTALL_PACKAGES` is read only for metrics, so
  Belay doesn't declare it.
- Downgrades: `PackageInstallerService.createSessionInternal` sets `INSTALL_ALLOW_DOWNGRADE` only
  for debuggable Android builds or system and root callers, and
  `PackageManagerServiceUtils.isDowngradePermitted` also needs `INSTALL_REQUEST_DOWNGRADE`, which
  an app's session can't ask for. A phone's user build refuses an older Belay. Belay's own check
  refuses anything not newer anyway (core's `AgentUpdates.check`).
- The answer: `sendOnPackageInstalled` fills `EXTRA_STATUS` and `EXTRA_STATUS_MESSAGE`
  (`PackageManager.installStatusToString`: "INSTALL_FAILED_…: <detail>") into the session's
  IntentSender, so its PendingIntent must be mutable (Belay's is explicit, to its own receiver).
  For a device owner's success it posts "Updated by your admin.\nGo to settings to view granted
  permissions" (`core/res` `package_updated_device_owner`).
- Belay's session: `MODE_FULL_INSTALL`, `setRequireUserAction(USER_ACTION_NOT_REQUIRED)`,
  `setInstallReason(INSTALL_REASON_POLICY)`, `setAppPackageName`, `setSize`, as the
  PackageInstaller.SessionParams reference [2026-08-03] describes them (the same words as the
  AOSP 17 javadoc). On a `STATUS_PENDING_USER_ACTION` (never for a device owner) Belay abandons
  the session rather than ask the kid.

### I3. Developer verification and the device owner's own installs

**No device-owner bypass in AOSP 17; Google's wording doesn't settle Belay's case.** Verified on:
AOSP (re-checked); Docs (as quoted in the drafts, 2026-11-17).

- `PackageInstallerSession.shouldUseVerificationService`: verification applies when the service
  is enabled and the system names a verifier package; the only exemption in the platform is adb
  installs while the flag `verification_service_adb` is off. Nothing for a device owner. The
  AOSP emulator images name no verifier, so CI can't see it.
- Google's FAQ, as the drafts quote it: "Apps distributed through your organization store, on
  managed devices, won't need to complete the verification requirements", and "Unregistered apps
  can only be installed or updated when the advanced flow is enabled or by using ADB." Whether an
  adb-provisioned Belay counts as "your organization store" isn't stated.

Belay's consequence: a refusal is reported word for word (I2's status message) and tried again
after a wait (a verifier's block isn't final); the way out is `provision.sh` over adb in
maintenance mode. Measure on the Pixel ([phase6-checklist.md](phase6-checklist.md) §2).

### I4. Restricted permissions: what an install allowlists

**Confirmed in AOSP; an update that first asks for one not yet seen on a phone.** Verified on:
AOSP (`android-17.0.0_r1`, read 2026-12-05).

A hard-restricted permission (`READ_SMS`, `READ_CALL_LOG`, `PROCESS_OUTGOING_CALLS`: their
`permissionFlags` in `core/res/AndroidManifest.xml`) can be granted only while an allowlist exempts
it for the app.

- `core/java/android/content/pm/PackageInstaller.java`: `SessionParams.installFlags` starts as
  `INSTALL_ALL_WHITELIST_RESTRICTED_PERMISSIONS` ("Initially, all restricted permissions are
  allowlisted", `setWhitelistedRestrictedPermissions`' javadoc); only that method changes it. None
  of the setters Belay's session uses (I2) touch `installFlags`.
- `PackageInstallerService.createSessionInternal` doesn't clear that flag for an app's session: for
  a caller other than the shell or root it clears `INSTALL_FROM_ADB`, `INSTALL_ALL_USERS`,
  `INSTALL_ARCHIVED`, `INSTALL_VIRTUAL_PRELOAD` (but for the verifier), `INSTALL_ALLOW_TEST` (I5)
  and the development flags, and only trims an explicit list to the platform's restricted
  permissions. `PackageInstallerSession` and `InstallRequest` pass the flag on unchanged.
- `InstallPackageHelper`: with the flag, every permission the package requests goes to
  `PermissionManagerServiceInternal.onPackageInstalled` as allowlisted, on an update as on a first
  install; `services/permission/.../access/permission/PermissionService.kt` (`onPackageInstalled`,
  `addAllowlistedRestrictedPermissionsUnchecked`) adds them to the installer allowlist
  (`INSTALLER_EXEMPT`), keeping what it had.
- `PackageManagerShellCommand.makeInstallParams` sets the same flag for `pm install` (so for
  `adb install` and the setup kit's `package install`, X2) unless `--restrict-permissions`.
- Without an exemption a grant is refused with only a log line (`PermissionService.kt`,
  `setRuntimePermissionGranted`: "Cannot grant hard-restricted non-exempt permission"), so a device
  owner's `setPermissionGrantState` just leaves it ungranted.
- The installer of record (Belay itself, after its own update) may also add to the installer
  allowlist later with `PackageManager.addWhitelistedRestrictedPermission`
  (`FLAG_PERMISSION_WHITELIST_INSTALLER`): `PermissionService.kt` asks for
  `WHITELIST_RESTRICTED_PERMISSIONS` only to add to the upgrade allowlist, or for an immutably
  restricted permission. `READ_SMS` is `hardRestricted|allowedInPrivateComputeCore`, not immutably
  restricted.

Belay's consequence: Belay's update session keeps the default, so an update that asks for a
restricted permission for the first time has it allowlisted as `adb install` does: a phone first
set up before Phase 5's texts gets `READ_SMS` exempt with the update that brings texts, and before
that the calls' `READ_CALL_LOG` and `PROCESS_OUTGOING_CALLS`. Belay doesn't call
`addWhitelistedRestrictedPermission`. If a phone's build differed, texts would say "Belay doesn't
have permission to read texts" in the enforcement report. The Pixel check, after an update from a
build without `READ_SMS`: `dumpsys package family.brooker.belay` shows `READ_SMS` with
`RESTRICTION_INSTALLER_EXEMPT` ([phase5-checklist.md](phase5-checklist.md)).

### I5. Only the shell can install a test-only APK

**Confirmed.** Verified on: AOSP.

- `PackageInstallerService.createSessionInternal`: for any caller but the shell and root,
  `INSTALL_ALLOW_TEST` is cleared unless the caller holds `INSTALL_TEST_ONLY_PACKAGE`, which is
  `signature` (`core/res/AndroidManifest.xml`: only the platform's own apps).
  `SessionParams.setInstallFlagAllowTest` is a hidden `@TestApi`.
- `InstallPackageHelper` then refuses a test-only package without that flag:
  `INSTALL_FAILED_TEST_ONLY`, "Failed to install test-only apk. Did you forget to add -t?",
  which `installStatusToPublicStatus` makes `STATUS_FAILURE_INVALID`.

Belay's consequence: debug builds are test-only (so `unprovision.sh` can release them), so a
debug Belay can't install another debug Belay; it reports Android's words and doesn't try that
file again. CI's update is a second debug build that isn't test-only (`-PbelayTestOnly=false`),
and afterwards CI puts the test-only build back with `adb install -t -d`:
`isDowngradePermitted` allows a requested downgrade over a debuggable app.

### I6. What Belay reads from an APK before installing it

**Confirmed.** Verified on: AOSP.

- `core/java/android/content/pm/PackageManager.getPackageArchiveInfo(path, PackageInfoFlags)`:
  with `GET_SIGNING_CERTIFICATES` (or `GET_SIGNATURES`) it parses with
  `PARSE_COLLECT_CERTIFICATES`, which collects and verifies the APK's signatures; on any parse
  failure it returns null.
- `SigningInfo` (`core/java/android/content/pm/SigningInfo.java`): `getApkContentsSigners` is the
  set that signs the APK now, without past certificates; `getSigningCertificateHistory` adds a
  rotated key's past certificates (current last), and is null with several signers.
- `Signature.toByteArray()` is the certificate's encoding; its SHA-256 is what `apksigner verify
  --print-certs` prints as "certificate SHA-256 digest" (CI compares them when it can).

Belay's consequence: Belay pins exactly the set from `getApkContentsSigners`, its own and the
APK's, and reports its own as `agent_signing_sha256`. A rotated key is refused; that update goes
over adb in maintenance mode.

### I7. An update kills Belay, and `MY_PACKAGE_REPLACED` starts the new one

**Confirmed.** Verified on: AOSP; Emulator (Phase 6 CI: the new version records the update as its
own and starts its service).

- `PackageInstaller.SessionParams.setDontKillApp` only applies to `MODE_INHERIT_EXISTING`
  sessions that add splits: "By default, all installs will result in the package's running
  processes being killed before the install completes."
- `services/core/.../pm/BroadcastHelper` sends `ACTION_MY_PACKAGE_REPLACED` to the updated
  package itself after every update, as it does after `adb install -r`.

Belay's consequence: Belay records "installing" before it commits, and the new Belay (started by
`MY_PACKAGE_REPLACED`, the agent's `AGENT_UPDATED` step) sees by its version code that it's
done. The session's answer may reach the new Belay, or nobody; ten minutes without one is a
failure, tried again later.

### V1. Android's Parental Controls on a Belay phone

**Confirmed for the shell's view; Settings' part from the drafts.** Verified on: AOSP.

- `services/core/.../pm/UserManagerServiceShellCommand.runList`: `cmd user list -v` prints one
  line per user, `<n>: id=<id>, name=<name>, type=<type>, flags=…`, where the type is the user
  type without its `android.os.usertype.` prefix. `UserManager.USER_TYPE_PROFILE_SUPERVISING` is
  `android.os.usertype.profile.SUPERVISING`, so the supervising profile shows as
  `type=profile.SUPERVISING`. `pm list users` is the same listing without `-v`, so the profile
  also counts there.
- From the drafts, not re-checked: Settings creates the profile with
  `createProfileForUserEvenWhenDisallowed`, so `DISALLOW_ADD_USER` doesn't stop it; with no
  supervision role holder, `SupervisionService` sets `DISALLOW_FACTORY_RESET` as its own system
  entity (which Belay reports as a foreign restriction, V4).

Belay's consequence: `provision.sh` stops with "Android's own Parental Controls are set up on
this phone. Turn them off in Settings > Parental controls, then run this again." The entry's
name on the Pixel is to check ([phase6-checklist.md](phase6-checklist.md) §5).

### V2. Other users or profiles on a device-owner phone

**Confirmed, with one exception.** Verified on: AOSP; Docs; Emulator (Phase 10 CI,
`OtherUsersInstrumentedTest`: a user made with `pm create-user` is counted, and removed).

- DevicePolicyManager reference [2026-09-16]: `getSecondaryUsers` "Called by a device owner to
  list all secondary users on the device. Managed profiles are not considered as secondary
  users"; `removeUser` "Called by a device owner to remove a user/profile and all associated
  data", returning "true if the user was removed, false otherwise".
- `services/devicepolicy/.../DevicePolicyManagerService.getSecondaryUsers` (device owner only):
  every alive user but the system user and managed profiles, so a supervising profile, a guest,
  a clone or a private profile is listed.
- `removeUser` (device owner only; `checkCanExecuteOrThrowUnsafe`, which only matters where
  removing users can be unsafe, like cars): it returns false, without removing, when
  `DISALLOW_REMOVE_USER` (or `…_MANAGED_PROFILE`) was set by someone other than the device owner
  (`isAdminAffectedByRestriction`); otherwise `UserManagerService.removeUserEvenWhenDisallowed`.
  That marks the user partial and disabled at once and stops it, so the next
  `getSecondaryUsers` no longer lists it (`getAliveUsers`).
- `DeviceAdmins.areAllUsersAffiliatedWithDevice` still fails while one exists: Private DNS
  changes and network logs refuse (C6, W2 in the drafts).

Belay's consequence: `health.other_users` is that count, and `remove_other_users` removes each
and is done only when none is left; otherwise the parent sees why ("Something other than Belay
may stop users from being removed").

### V4. Telling the restrictions Belay set from everyone else's

**Confirmed.** Verified on: AOSP; Docs.

- DevicePolicyManager reference [2026-09-16], `getUserRestrictions(admin)`: "Called by an admin
  to get user restrictions set by themselves … The target user may have more restrictions set by
  the system or other admin. To get all the user restrictions currently set, use
  UserManager.getUserRestrictions()."
- `UserManager.getUserRestrictions()` (`UserManagerService.getEffectiveUserRestrictions`): the
  base restrictions merged with every admin's global and local ones, system entities such as
  Android's supervision included.
- `DevicePolicyManager.getUserRestrictions(admin)`, for a device owner: what that admin set,
  local and global, from the policy engine (`getUserRestrictionsFromPolicyEngine`).
- A device owner gets no default restrictions in AOSP 17: `maybeSetDefaultRestrictionsForAdminLocked`
  only runs for managed profiles (`DISALLOW_BLUETOOTH_SHARING`, `DISALLOW_DEBUGGING_FEATURES`).

Belay's consequence: `health.foreign_restrictions` is the first less the second, so a restriction
Belay itself set (via the engine) never shows as foreign; if Belay can't read its own, it reports
none.

### E2. `pm create-user` on the CI emulators

**Confirmed.** Verified on: AOSP (`device/generic/goldfish`).

- `phone/overlay/frameworks/base/core/res/res/values/config.xml` sets
  `config_multiuserMaximumUsers` to 4 (the framework's default is 1), and the ATD image's product
  (`sdk_slim_x86_64`, `product/slim_handheld.mk`) uses the same overlay.
- `pm create-user <name>` (`PackageManagerShellCommand.runCreateUser`) makes a full secondary user
  and prints "Success: created user id <id>"; `UserManagerService.createUserInternal` refuses it
  while `DISALLOW_ADD_USER` holds for the calling user.

Belay's consequence: `OtherUsersInstrumentedTest` (emulators only) turns Belay's add-user lock off
in its own test policy, makes a user, and has `remove_other_users` remove it.

## Setting up without the Android SDK (Phase 8)

Checked on 2026-11-17 for the setup kit ([setup-kit.md](setup-kit.md)). X1 was drafted in
[the drafts](design/platform-notes-drafts.md) and re-checked here. "The kit's tests" are
`setup-kit/test`: the plan's fixtures through Tango's adb-server client and a fake adb server,
and the APK reader against apksigner.

### X1. adb over WebUSB: Tango (ya-webadb)

**Confirmed; the Windows driver is unverified.** Verified on: Docs; package source; the kit's
tests (Tango's adb-server client); headless Chromium (the page loads, with `navigator.usb`);
Pixel pending.

- npm registry: `@yume-chan/adb` 2.6.4, `@yume-chan/adb-daemon-webusb` 2.3.2,
  `@yume-chan/adb-credential-web` 2.1.0, `@yume-chan/adb-server-node-tcp` 2.5.2,
  `@yume-chan/android-bin` 2.1.0, `@yume-chan/stream-extra` 2.6.1 (with `struct` 2.3.2, `event`
  2.0.0, `no-data-view` 2.0.0 and `async` 4.2.2); MIT; github.com/yume-chan/ya-webadb, last
  published 2026-11-06. The kit pins these exactly.
- tangoadb.dev/tango/daemon/usb/ (version 2.6.2, last updated 29 Aug 2025): "Chromium-based
  browsers support WebUSB natively." "If Google ADB has already claimed the ADB interface, WebUSB
  API in Chrome or `usb` package can't claim it again." "Windows doesn't allow opening multiple
  handles to the same interface at all." The page doesn't mention WinUSB or Google's USB driver.
- tangoadb.dev/tango/server/ (2.6.2): in Node, Tango "connects to Google ADB Server using TCP
  sockets"; "Google ADB server must already be running".
- MDN, WebUSB API [12 Jul 2025]: "available only in secure contexts (HTTPS)". MDN, Secure
  contexts [14 Sep 2026]: `http://localhost` and hosts in 127.0.0.0/8 are potentially trustworthy,
  so `http://localhost:8090` is a secure context. Headless Chromium (Playwright's build 1243)
  reported `isSecureContext` and `navigator.usb` for the kit's page there.
- In `@yume-chan/adb` 2.6.4: a shell command is the service `shell,v2,raw:<words joined by
  spaces>` when the device has `shell_v2` (output, errors and exit status come back separately),
  else `exec:` (output only); `power.reboot()` is `reboot:`; the server client switches to a phone
  with `host:tport:serial:<serial>` and waits with `wait-for-any-device`. The words are joined by
  spaces, as adb's own client joins `adb shell`'s arguments, so quoting reaches the phone's shell
  the same way.
- developer.android.com/studio/run/win-usb (no date shown): "The Google USB Driver is required to
  perform adb debugging on Windows with Google devices." It doesn't say which Windows driver that
  binds the ADB interface to, or whether WebUSB (which needs WinUSB on Windows) can open a Pixel
  without it.

Belay's consequence: the kit's page runs in Chromium browsers only, from `localhost`, and tells
the parent to stop adb first. To check by hand: a factory-fresh Pixel with Chrome on Linux (with
the udev rule), macOS and Windows (with and without Google's driver), including the restart.

### X2. `adb install` is a streamed `package install`

**Confirmed.** Verified on: AOSP; package source.

- `packages/modules/adb/client/adb_install.cpp` (`install_app_streamed`): adb prints "Performing
  Streamed Install", sends `package install <options> -S <size>` over `abb_exec` (or
  `exec:cmd package install …` without it), streams the APK, and reads one status line; anything
  but "Success" becomes "failed to install <file>: <status>", which adb prints after "adb: ".
- `@yume-chan/android-bin` 2.1.0 (`PackageManager.installStream`) sends
  `abb_exec:package install <options> -r -S <size>` (or `cmd package install …`), streams the APK,
  and throws the status line when it isn't "Success".

Belay's consequence: the kit installs through the same `package` shell command as `adb install`,
so restricted permissions are allowlisted the same way (I4). The runners print the same, but for
adb's two additions around the status line.

### X3. An APK's signing certificate, read without apksigner

**Confirmed.** Verified on: apksigner 37.0.0; the kit's tests.

- source.android.com/docs/security/features/apksigning/v2 and v3: the APK Signing Block sits right
  before the ZIP central directory; its v2 (`0x7109871a`), v3 (`0xf05368c0`) and v3.1
  (`0x1b93ad61`) blocks list signers, each with signed data whose second part is the
  certificates, X.509 DER.
- apksigner 37.0.0 `verify --print-certs` prints "V3.0 Signer: certificate DN: …" or "V2 Signer:
  …" (lib.sh reads both forms) and the certificate's SHA-256, lowercase hex. The DN lists the
  subject's parts in the reverse of their order in the certificate (Java's `X500Name`): Belay's
  debug build, signed with AGP's debug key, prints "C=US, O=Android, CN=Android Debug", and a key
  made with `keytool -dname "CN=Android Debug,O=Android,C=US"` prints "CN=Android Debug,
  O=Android, C=US". The kit's reader gave the same SHA-256 and DN for both, and for made-up v2
  and v3 APKs.
- apksigner also verifies the signature; the kit's reader doesn't. Android verifies it when it
  installs.

Belay's consequence: the kit's page shows the certificate SHA-256 that `make-release-key.sh` and
`build-release.sh` print, and the plan's debug-key check ("CN=Android Debug") works with either
order.

### X4. The SDK packages AGP 9.5.1 builds Belay with

**Confirmed.** Verified on: AGP 9.5.1; Google's SDK repository (`repository2-3.xml`, read
2026-11-17).

- AGP 9.5.1's `com.android.builder.core.ToolsRevisionUtils`: `DEFAULT_BUILD_TOOLS_REVISION` is
  `MIN_BUILD_TOOLS_REV`, 36.0.0. `compileSdk = 37` needs `platforms;android-37.0`, now revision 2
  (`platform-37.0_r02.zip`).
- `cmdline-tools;22.0` is `commandlinetools-linux-15859902_latest.zip`, SHA-256
  `4e4c464f145a7512b57d088ac6c278c03c9eea610886b35a5e0804e74eedf583` as
  developer.android.com/studio lists it; the download matched it and the repository's SHA-1.

Belay's consequence: the kit's image installs exactly `platforms;android-37.0` (revision 2) and
`build-tools;36.0.0`, and stops if Google ships another revision, until it's pinned again.

---

## Location and the kid's side (Phases 4 and 7)

All read in AOSP `android-17.0.0_r1` on 2026-11-17 (`platform/frameworks/base` unless named; the
PermissionController is `packages/modules/Permission`), and in the 37.0 `android.jar`. L1 to L6
moved here from [the drafts](design/platform-notes-drafts.md), checked again where Belay now
relies on them; the rest are new. The emulator checks run in CI (`LocationInstrumentedTest`,
`KidSideInstrumentedTest` and `ci-emulator-test.sh`'s Phase 4 and 7 block); the Pixel's in
[phase4-checklist.md](phase4-checklist.md) and [phase7-checklist.md](phase7-checklist.md).

### L1. Location, granted by policy

**Confirmed.** Verified on: AOSP; Emulator (Phase 4 CI: granted by policy, and fixed; Android's
notice is the Pixel's to show).

- `services/devicepolicy/.../DevicePolicyManagerService.setDeviceOwner`: `if (isAdb(caller)) {
  activeAdmin.mAdminCanGrantSensorsPermissions = true; mPolicyCache.setAdminCanGrantSensorsPermissions(true); … }`.
  `setPermissionGrantState` refuses to grant a `SENSOR_PERMISSIONS` member without it (by default
  it answers as if it worked, `callback.sendResult(Bundle.EMPTY)`, unless the change
  `THROW_SECURITY_EXCEPTION_FOR_SENSOR_PERMISSIONS` is on for the caller).
- `PermissionController/.../utils/v31/AdminRestrictedPermissionsUtils`: `ACCESS_FINE_LOCATION`,
  `ACCESS_BACKGROUND_LOCATION` and `ACCESS_COARSE_LOCATION` are admin-restricted sensor
  permissions, which an admin may grant only with `canAdminGrantSensorsPermissions`.
- `PermissionControllerServiceImpl.onSetRuntimePermissionGrantStateByDeviceAdmin` expands split
  permissions, and per permission: GRANTED sets it policy-fixed and grants it (or, when the admin
  may not grant it, only clears policy-fixed); DENIED sets it policy-fixed and revokes it.
  `AutoGrantPermissionsNotifier` (only for the three location permissions) then posts, in the
  PermissionController's own words, "%1$s has location access" and "Your organization allows %1$s
  to access your location" (`res/values/strings.xml`, `auto_granted_location_permission_notification_title`
  and `auto_granted_permission_notification_body`). A device owner can't change "Your organization":
  that needs `UPDATE_DEVICE_MANAGEMENT_RESOURCES` (`signature|role`).

Belay's consequence: location is declared but granted by policy only while the policy has it on (a
mode, lost mode, or the one fix a kid shares with a help request), and denied by policy otherwise,
so Settings shows Belay without it and the kid can't grant it (core's `CategoryPermissions`,
`DeviceOwnerSetup`). A grant that silently didn't happen shows: Belay reads `checkSelfPermission`
before taking a fix, and reports "Android didn't let Belay use location." The kid's Location card
explains Android's "your organization" wording.

### L2. `setLocationEnabled` and `DISALLOW_CONFIG_LOCATION`

**Confirmed.** Verified on: AOSP; Docs; Emulator (Phase 4 CI: `keep_on` turns location on and sets
`no_config_location`, and location off clears it).

- `DevicePolicyManagerService.setLocationEnabled`: the default device owner only
  (`checkCallAuthorization(isDefaultDeviceOwner)`); it calls `LocationManager.setLocationEnabledForUser`,
  and when it turns location on (it was off) posts Android's own notice, "Apps can access your
  location" / "Contact your IT admin to learn more" (`core/res` `location_changed_notification_title`
  and `_text`). On automotive builds turning it off is ignored.
- `core/java/android/os/UserManager.java`, `DISALLOW_CONFIG_LOCATION` ("no_config_location"):
  "When it is set by a device owner … it disallows the primary user from turning location on or
  off", and "a device owner or a profile owner can still enable or disable location mode via
  DevicePolicyManager#setLocationEnabled when this restriction is on". It differs from
  `DISALLOW_SHARE_LOCATION`, which keeps apps from location. `dumpsys user` lists it under each
  user's "Effective restrictions:" (`UserRestrictionsUtils.dumpRestrictions`), which CI reads.

Belay's consequence: `keep_on` (with a mode on) and lost mode are Phase 2's lock `CONFIG_LOCATION`
plus `setLocationEnabled(true)`. Belay turns location back off only when it turned it on itself
for lost mode or a help fix; when `keep_on` ends, the kid decides.

### L3. "network" and "fused" without Play services code

**Partly.** Verified on: AOSP (from the drafts, not re-checked).
`location/LocationManagerService.onSystemThirdPartyAppsCanStart` binds "network" and "fused" to
the system package that serves `ACTION_NETWORK_PROVIDER` or `ACTION_FUSED_PROVIDER` (AOSP's own
`com.android.location.fused` is the fallback); "gps" is the GNSS hardware. On a Pixel those are
expected to be Google Play services, under Google's own location settings (`dumpsys location` names
them: the Pixel checklist records it).

Belay's consequence: `provider: "gps"` by default; "fused" only when the family chose it or as
`fallback_fused`. No Play services code in Belay either way.

### L4. Platform geofencing

**Partly.** Verified on: AOSP (from the drafts). `location/geofence/GeofenceManager`, behind
`addProximityAlert`, asks the fused provider. Belay computes places itself from its own fixes, in
`:core` (`Places.evaluate`, with two-fix hysteresis).

### L5. No `location` foreground service needed

**Confirmed.** Verified on: AOSP; Docs (from the drafts). A device owner may start a foreground
service from the background, and with `ACCESS_BACKGROUND_LOCATION` granted by policy Belay may
read location at any time; Belay's `systemExempted` service keeps it out of the background
throttle (`location/injector/SystemAppForegroundHelper`).

### L6. What the kid sees while location is used

**Confirmed for GPS-level requests.** Verified on: AOSP (from the drafts). System UI shows the
status bar's location icon while an app holds `OP_MONITOR_HIGH_POWER_LOCATION`; a low-power
request may show nothing.

Belay's consequence: its own notice for every check a parent asked for ("Your parent checked where
this phone is (8:15 PM)", "…, using Claude"), an ongoing one in lost mode, and periodic mode in the
managed notice ("Shares where this phone is every 30 minutes, 7:00 AM to 9:00 PM").

### L7. Losing a granted permission stops and restarts the app

**Confirmed.** Verified on: AOSP; Emulator (Phase 4 CI: location off takes the permission away,
and Android restarts Belay).

- `services/permission/.../permission/PermissionService.kt`, `onPermissionFlagsChanged`: a runtime
  permission going from granted to not granted adds the uid to `runtimePermissionRevokedUids`;
  `onStateMutated` then posts `killUid(uid, KILL_APP_REASON_PERMISSIONS_REVOKED)`
  (`ActivityManager.killUidForPermissionChange`), unless only `POST_NOTIFICATIONS` was revoked and a
  backup is running, or the caller asked to skip it (an internal path only). R5 relies on the same.
- `PermissionControllerServiceImpl.onSetRuntimePermissionGrantStateByDeviceAdmin` persists a
  DENIED change with `mayKillBecauseOfAppOpsChange` true.
- Expected, not re-read here: the killed process's services come back by themselves (Belay's
  foreground service is sticky, and the system keeps its `DeviceAdminService` bound, B7), as R5's
  camera gate already relies on; a visible activity without saved state goes. CI checks it.

Belay's consequence: turning location off (or lost mode, or a help fix, ending) restarts Belay once.
The agent step denies the permission last, after storing what it did; the sync after the restart
sends what waits. A help fix's grant waits until Belay's screens are closed, so the help screen
with "call 911" never vanishes under the kid; until then Belay holds location but takes no other
fix. CI turns location off and checks the permission goes and Belay comes back. An instrumented
test can't deny it: the instrumentation runs in Belay's process.

### L8. `getCurrentLocation` and its timeout

**Contradicted for a 60-second timeout.** Verified on: AOSP; SDK.

- `services/core/.../location/provider/LocationProviderManager.getCurrentLocation`: a request's
  duration over `MAX_GET_CURRENT_LOCATION_TIMEOUT_MS` (30 s) is cut to 30 s. A registration that
  never activates (the provider off, location off, no permission) delivers null at once; one that
  activates delivers a last location no older than `MAX_CURRENT_LOCATION_AGE_MS` (30 s) if there is
  one, else the next fix, else null at the end.
- `LocationManager.getCurrentLocation(String, LocationRequest, CancellationSignal, Executor,
  Consumer<Location>)` (API 31), `Location.isMock()` (API 31) and `LocationManager.FUSED_PROVIDER`
  (API 31) are public in the 37.0 SDK.

Belay's consequence: a fix is two calls of 30 s (GPS twice, or GPS then "fused" with
`fallback_fused`; "fused" twice if the family chose it), one at a time, under a 75-second partial
wake lock (`location/LocationCollector.kt`). A null that comes back within 5 seconds isn't waited
on again. The failures read "No GPS fix in 60 seconds." and so on, word for word on the parent page.

### L9. A known GPS point on the emulator

**Only with a mock provider.** Verified on: AOSP (`device/generic/goldfish`).
The emulator's GNSS HAL gets its fixes from the emulator console (`adb emu geo fix <longitude>
<latitude>`); from inside the phone only a test provider (`LocationManager.addTestProvider`, or the
shell's `cmd location providers set-test-provider-location`) can set a point, and its fixes are
mock fixes (`isMock()`), which Belay reports as such and never counts for places.

Belay's consequence: CI sets the point with `adb emu geo fix -122.08 37.42` and passes it to
`LocationInstrumentedTest` as instrumentation arguments; the server's fix for `locate-now` must
match it to about 4 decimals and not be a mock.

### L10. `setDeviceOwnerLockScreenInfo`

**Confirmed.** Verified on: AOSP; Docs. `DevicePolicyManagerService.setDeviceOwnerLockScreenInfo`:
the default device owner (or the profile owner of an organization-owned phone); without the flag
`lockscreen_info_coexistence` it calls `LockPatternUtils.setDeviceOwnerInfo`, with it the policy
engine's `LOCKSCREEN_MESSAGE` (permission `MANAGE_DEVICE_POLICY_LOCKSCREEN_MESSAGE`, which a device
owner holds). Null or empty takes it away.

Belay's consequence: lost mode shows the parent's message (at most 120 characters) on the lock
screen and takes it away when lost mode ends. The Pixel checklist records where it shows.

### G1. Calls and texts to 911, 988 and a parent while apps are suspended

**Confirmed.** Verified on: AOSP; Docs; Emulator (Phase 7 CI, `KidSideInstrumentedTest`: the
dialer, the texting app and emergency information stay open while a pause holds the rest; nothing
is called).

- `Intent.ACTION_DIAL` with a `tel:` number needs no permission and opens the dialer with the
  number filled in. T2: an emergency call always goes through the preloaded dialer, and
  an `ACTION_CALL` (which needs `CALL_PHONE`) to 911 from another app is raised to it as ACTION_DIAL.
- `Intent.ACTION_SENDTO` with `smsto:` opens the texting app (the SMS role holder takes it).
- `TelecomManager.getDefaultDialerPackage()` and `Telephony.Sms.getDefaultSmsPackage()` need no
  permission (C10). Belay never suspends the default and preloaded dialers, `com.android.phone`,
  the default SMS app or the emergency apps (core's `NeverBlocked`), so a pause, a schedule or a
  limit never closes them.

Belay's consequence: the emergency card's buttons start ACTION_DIAL and ACTION_SENDTO in those
packages by name (so no chooser, and no other app that may be paused, comes up), falling back to
Android's choice; the kid taps Call in the dialer. Text 911 says it only works in some places.

### G2. Android's own emergency information

**Confirmed on Android 17.** Verified on: AOSP.

- `telephony/java/android/telephony/TelephonyManager.ACTION_EMERGENCY_ASSISTANCE`,
  `"android.telephony.action.EMERGENCY_ASSISTANCE"`, is `@SystemApi` (not in the public SDK), but
  it's the one activity the emergency role requires (`PermissionController/res/xml/roles.xml`,
  `android.app.role.EMERGENCY`, `systemOnly="true"`).
- `packages/apps/EmergencyInfo` (`com.android.emergency`): `.view.ViewInfoActivity` takes it,
  exported, without a permission, `showWhenLocked`. `android.settings.EDIT_EMERGENCY_INFO`
  (its editor) isn't a public Settings constant.
- On a Pixel the role holder is expected to be the Personal Safety app (package unverified: the
  Phase 7 checklist records it).

Belay's consequence: "Medical information and emergency contacts" starts that action in the system
app that takes it (`ui/Emergency.kt`), and isn't shown when none does. Belay never copies medical
details. The emergency apps are never suspended.

## Calls (Phase 5)

All read in AOSP `android-17.0.0_r1` on 2026-11-17 (`platform/frameworks/base` unless named; Telecom
is `packages/services/Telecomm`, the role controller `packages/modules/Permission`), and in the
InCallService, CallScreeningService and BlockedNumberContract references. T1 to T6 moved here from
[the drafts](design/platform-notes-drafts.md) and were checked again where Belay now relies on them;
T10 to T16 are new, T17 to T21 came with the third security review (read on 2026-11-18,
with `frameworks/opt/telephony` and `packages/services/Telephony`), and T22 with the fourth (with
`packages/providers/ContactsProvider`); T7 and T9, about texts, stay in
the drafts, and T8 is under [Texts](#texts-phase-5s-second-half), with its Pixel test. The emulator checks run in CI (`CallFlowInstrumentedTest`, `CallsInstrumentedTest`,
`LockedCallsInstrumentedTest` and `ci-emulator-test.sh`'s Phase 5 block); the Pixel's are in
[phase5-checklist.md](phase5-checklist.md). No test calls or texts 911 or 988, on the emulator or
anywhere else: those paths are JVM tests (`AlwaysAllowedTest`, `CallRulesTest`, `CallRecordsTest`,
`PhoneNumbersTest`, `ThirdReviewCallsTest`, `FourthReviewCallsTest`, `CallsAfterRestartTest`) and
checks that don't dial; the Pixel checklist's one
emergency call is to a test number Android routes as a normal call (T19).

### T1. Belay as the default dialer

**Confirmed.** Verified on: AOSP; Docs; Emulator (Phase 5 CI).

- `services/devicepolicy/.../DevicePolicyManagerService.setDefaultDialerApplication` (API 34; the
  device owner, or the profile owner of an organization-owned phone): returns without doing anything
  when the phone lacks `FEATURE_TELEPHONY`; otherwise calls `RoleManager.addRoleHolderAsUser(ROLE_DIALER, …)`
  and waits up to 20 s, throwing `IllegalArgumentException` ("… cannot be set as the dialer", or
  "Timeout when setting the app as the dialer") when that fails.
- `PermissionController/res/xml/roles.xml`, `android.app.role.DIALER`: requires an activity for
  `ACTION_DIAL`, one for `ACTION_DIAL` with `tel:`, and (target 33 and up) an `InCallService`
  protected by `BIND_INCALL_SERVICE` with meta-data `android.telecom.IN_CALL_SERVICE_UI = true` and
  no car-mode UI. It grants its holder the phone, contacts, SMS, microphone, camera and notification
  permissions it requests, and `SYSTEM_ALERT_WINDOW`; it's exclusive, with
  `fallBackToDefaultHolder="true"` (T10).
- InCallService reference [2026-09-16]: the app must "fully implement the InCallService API and
  provide both an incoming call UI, as well as an ongoing call UI"; don't mark the service
  `exported="false"`. The default dialer can't be suspended (C1).

Belay's consequence: Belay's dialer (`BelayInCallService`, `BelayCallScreeningService`,
`DialerActivity`, its launcher alias and `OutgoingCallReceiver`) is disabled in the manifest and
enabled only while the policy has `calls`, so with calls off Belay isn't in Settings' list of phone
apps and Telecom never binds it. The agent step makes Belay the dialer on the agent thread (the call
blocks), checks `getDefaultDialerPackage()` afterwards, and after a refusal asks again only every 15
minutes or at a new policy. While it isn't the dialer, the report says "Calls are going through the
phone's own app" (`enforcement.calls.problem`).

### T2. 911 when Belay is the dialer

**Confirmed.** Verified on: AOSP; Docs. Never tried on a device: no test calls 911.

- InCallService reference [2026-09-16]: "The preloaded dialer will ALWAYS be used when the user
  places an emergency call, even if your app fills the ROLE_DIALER role"; place every call with
  `TelecomManager.placeCall`.
- Telecom `TelecomServiceImpl.placeCall`: "the default/system dialer is always allowed to attempt to
  place a call (regardless of permission state), in case it turns out to be an emergency call"; a
  call to another number without `CALL_PHONE` is refused later, by `UserCallIntentProcessor`.
- `NewOutgoingCallIntentBroadcaster`: an `ACTION_CALL` to an emergency number from an app that isn't
  the default or system dialer is cancelled and opened in the system dialer as `ACTION_DIAL`
  (`launchSystemDialer`); from the default dialer it's placed at once, with no redirection.
- `InCallController.EmergencyInCallServiceConnection` proxies to the default dialer until there's an
  emergency call (`setHasEmergency` → `takeControl`) or the dialer's connection fails or dies ("the
  sub-connection just died so we need to stop proxying and connect to the system in-call service
  instead"), then binds the system dialer. Telecom makes a new one each time it binds for calls.

Belay's consequence: Belay places 911, Android's emergency numbers and 988 with `placeCall` like any
other call. The preloaded dialer (on a Pixel, Google's Phone app; the checklist records the
package) takes the emergency calls, and is never hidden, suspended or disabled, and keeps
`CALL_PHONE` (T14). If Belay's in-call service crashes or won't bind, Telecom uses the preloaded
dialer, with no filtering: on purpose, since a phone that can't take calls is worse.

### T3. 988 is an ordinary number to Android

**Contradicted.** Verified on: AOSP.

- `packages/services/Telephony`, `ecc/input/eccdata.txt`: the US entry lists only 911 (police,
  ambulance, fire; fallback 911). Carriers and SIMs can add numbers. 988 goes through the default
  dialer like any other call.
- `core/res/res/xml/sms_short_codes.xml`: US short codes match `\d{5,6}`, so 988 isn't treated as a
  short code, and texting it shows no premium-SMS warning.

Belay's consequence: 988 is on Belay's always-allowed list in code (`:core` `AlwaysAllowed`), with
the Lifeline's older number, 1-800-273-8255, which still reaches it (the server treats it as 988
too), next to 911 and whatever Android reports as an emergency number (T13).

### T4. Call screening and withheld numbers

**Contradicted** (that screening sees every incoming call). Verified on: AOSP; Docs. Not on the
emulator: its calls all show a number. Pixel pending (Phase 5 checklist, 4).

- CallScreeningService reference [2026-09-16]: only `tel:` calls; "Calls with a …
  PRESENTATION_RESTRICTED, PRESENTATION_UNKNOWN, PRESENTATION_UNAVAILABLE or PRESENTATION_PAYPHONE
  presentation are not provided"; the service must answer within 5 seconds
  (`CallScreeningServiceFilter.CALL_SCREENING_FILTER_TIMEOUT = 5000`); it also sees outgoing calls,
  for caller id; blocked calls are logged as `BLOCKED_TYPE`.
- Only calls from numbers not in Android's contacts go to a screening app without `READ_CONTACTS`,
  but `CallScreeningServiceFilter.hasReadContactsPermission` is true for the default dialer: it's
  asked about every call with a number.
- `CallsManager.setUpCallFilterGraph`: a screening app the user chose (`ROLE_CALL_SCREENING`) that
  isn't the default dialer replaces the default dialer's screening; Telecom asks one or the other.

Belay's consequence: Belay decides every incoming call in its `InCallService.onCallAdded` (withheld
callers, and every call when another app holds the screening role), refusing it before anything
rings. Its screening service only decides sooner: it answers within 2 seconds (core's
`CallRules.DECIDE_WITHIN_MS`), letting the call through when it can't, and asks Android to post no
notification for a call it refuses. Two kinds of call are the exception: one from a caller ID
showing 911 reaches only screening (Telecom gives it to the preloaded dialer, T17), and one in
emergency callback mode skips screening and always rings (T18).

### T5. The dialer decides whether a call rings

**Confirmed.** Verified on: AOSP; Docs; Emulator (Phase 5 CI: a contact's call rings Belay's
screen, and another number's never rings; Do Not Disturb is the Pixel's to show).

- InCallService reference: with the meta-data `android.telecom.IN_CALL_SERVICE_RINGING`, the app "is
  responsible for playing the ringtone for incoming calls".
- Telecom `Ringer.startRinging`: while the bound dialer handles ringing
  (`doesConnectedDialerSupportRinging`), Telecom plays no ringtone and no vibration ("Dialer
  handles"), and only takes audio focus for it when the ringer would be audible.
- `Call.EXTRA_SILENT_RINGING_REQUESTED`: a screening app asked to silence the call, so a dialer
  that rings shouldn't. `Call.EXTRA_IS_SUPPRESSED_BY_DO_NOT_DISTURB` "will be removed from the Call
  object for InCallServices that do not hold the READ_CONTACTS permission".
- `InCallController` binds in-call services with `BIND_FOREGROUND_SERVICE |
  BIND_ALLOW_BACKGROUND_ACTIVITY_STARTS`, so the dialer can open its call screen from the background.
- `core/res/AndroidManifest.xml`: `USE_FULL_SCREEN_INTENT` is `normal|appop`: granted at install, but
  an app op, which can be switched off.

Belay's consequence: a call the rules refuse never rings. Belay rings once it has decided, or after
2 seconds without a decision (a slow first read of its store or the call log: calls fail open, and
the late decision only names the call), with
its own looping ringtone (`USAGE_NOTIFICATION_RINGTONE`) and vibration, following the ringer mode,
and only vibrates when another call is on or a screening app asked. The incoming call is a
`CallStyle` notification with a full-screen intent to Belay's call screen. Belay holds no
`READ_CONTACTS`, so it doesn't get Do Not Disturb's verdict: what Do Not Disturb does to Belay's
ringtone is on the Pixel checklist.

### T6. Blocked numbers

**Confirmed.** Verified on: AOSP; Docs; Emulator (Phase 5 CI: a number goes on Android's list and
comes off it).

- BlockedNumberContract [2026-08-03]: "Only the system, the default SMS application, and the default
  phone app … and carrier apps can read, and write"; "The platform blocks calls, and messages from
  an address if it is present".
- `packages/providers/BlockedNumberProvider`, `checkForPrivilegedApplications`: root, the default
  and the system dialer, an app allowed the `WRITE_SMS` app op (the default SMS app), or one with
  carrier privileges; anyone else needs `READ_BLOCKED_NUMBERS` or `WRITE_BLOCKED_NUMBERS`
  (signature), which the shell holds (`packages/Shell/AndroidManifest.xml`). Blocking works for the
  phone's system user (and a main user or managed profile).
- `CarrierConfigManager.KEY_DURATION_BLOCKING_DISABLED_AFTER_EMERGENCY_INT`: "The duration in
  seconds that platform call and message blocking is disabled after the user contacts emergency
  services", default 7200.

Belay's consequence: while it's the dialer, Belay keeps Android's block list in step with the
policy's `blocked_numbers`, adding and removing only its own entries (it remembers which), never an
always-allowed number. It takes them off during its own 2-hour callback window and puts them back
after, and takes them all off before it gives the role back, since afterwards it can't. CI reads the
list as the shell, with `content query`.

### T10. Giving the dialer role back

**Confirmed.** Verified on: AOSP; Emulator (Phase 5 CI: `calls --off`, and
`CallsInstrumentedTest` giving the role away and taking it back).

- `services/core/.../role/RoleServicePlatformHelperImpl.computePackageStateHash` covers every
  package's enabled and disabled components, and `RoleService` (`packages/modules/Permission`)
  re-checks the default roles on `PACKAGE_CHANGED` when that hash changes.
  `RoleControllerServiceImpl` then drops a "package that no longer qualifies for the role", and with
  `fallBackToDefaultHolder` gives the role to the default holder (`config_defaultDialer`) if that
  one qualifies.
- The role controller's `Permissions.revokeSingleAsUser` revokes only what the role granted, and
  stops at a permission "fixed to granted" (`FLAG_PERMISSION_POLICY_FIXED`): a device owner's grant
  outlives the role, and since nothing is revoked, the app isn't killed (L7).
- `TelecomServiceImpl`: `ACTION_DEFAULT_DIALER_CHANGED`, with the new package, goes out when the
  dialer changes, but not when there's none ("We are replacing the dialer, just wait for the
  upcoming callback").

Belay's consequence: when calls goes off, Belay gives the role back with
`setDefaultDialerApplication` to the dialer it recorded when it took over, then disables its dialer
without stopping itself (`DONT_KILL_APP`), which also drops it from the role where there was no
dialer to give back (the ATD image, T15). Its call permissions go last, denied by policy, which
restarts Belay once (L7). Belay listens for `ACTION_DEFAULT_DIALER_CHANGED`, and each agent step (at
least hourly) checks the dialer, for a change with no broadcast.

### T11. Seeing a call to 911 or 988 that Belay's dialer didn't place

**Partly.** Verified on: AOSP; Docs.

- `NewOutgoingCallIntentBroadcaster`: "Calls to emergency numbers are still broadcast for
  informative purposes. The call is placed prior to sending ACTION_NEW_OUTGOING_CALL and cannot be
  redirected nor prevented." Only voicemail and self-managed calls skip it. It goes to holders of
  `PROCESS_OUTGOING_CALLS` with `FLAG_RECEIVER_INCLUDE_BACKGROUND`, so a manifest receiver gets it.
- `CallLogManager.okayToLogCall`: an emergency call goes in Android's call log only when the
  carrier sets `KEY_ALLOW_EMERGENCY_NUMBERS_IN_CALL_LOG_BOOL` (`CarrierConfigManager`: `false` by
  default). 988 is an ordinary number to Android (T3), so its calls are logged.
- `READ_CALL_LOG` and `PROCESS_OUTGOING_CALLS` are hard-restricted (`core/res/AndroidManifest.xml`),
  which an install allowlists, adb's or Belay's own update's (I4).
- Telecom adds `Call.EXTRA_LAST_EMERGENCY_CALLBACK_TIME_MILLIS` to an incoming call only when it
  connects the system dialer itself (`EmergencyInCallServiceConnection.connect`), not while it hands
  calls to the default dialer: Belay will rarely see it.

Belay's consequence: the 2-hour callback window opens on a call Belay places to an always-allowed
number, a tap on one of Belay's buttons to text 911 or 988, `NEW_OUTGOING_CALL` to one of those
numbers (from the preloaded dialer or the lock screen's emergency dialer, also with a caller-ID code
before it, T17, and before the first unlock after a restart, T19), an outgoing one in Android's call
log, or Telecom's extra. A text sent from the texting app opens nothing: Android gives Belay no sign
of it (T18). Belay keeps the time only on the phone, and forgets it once the window is over (after
a restart, the times around it only until Belay's last read of the call log for the calls before
the unlock, T22). A call that rings only because of the window is never sent (its record would
tell a parent).

### T12. Missed-call notifications

**Confirmed.** Verified on: AOSP.

- Telecom `ui/MissedCallNotifierImpl`: when the default dialer has a receiver for
  `ACTION_SHOW_MISSED_CALLS_NOTIFICATION`, Telecom sends it there (to holders of `READ_PHONE_STATE`
  only); otherwise Telecom posts its own missed-call notification.
- `CallLogManager`: an incoming call that ends as `MISSED` is logged `MISSED_TYPE` and notified; one
  the dialer rejected is `REJECTED_TYPE`, with no notification; one call screening blocked is
  `BLOCKED_TYPE`, notified only if the screening response asks.

Belay's consequence: Belay has no such receiver (it doesn't hold `READ_PHONE_STATE`), so Android
shows its own notification for a call that rang and was missed. A call the rules refuse is
rejected, never left to ring out, so Android doesn't call it missed; Belay's recent calls say why it
didn't ring.

### T13. `isEmergencyNumber`

**Confirmed.** Verified on: AOSP.

- `telephony/.../TelephonyManager.isEmergencyNumber(String)`: no permission (the phone process's
  `PhoneInterfaceManager` checks one only for the old "potential" match). It throws
  `IllegalStateException` when the phone process isn't there, and `UnsupportedOperationException`
  without `FEATURE_TELEPHONY_CALLING` or `FEATURE_TELEPHONY_MESSAGING`. It asks every phone's
  `EmergencyNumberTracker` (the SIM's, the network's, the modem's and Android's own numbers for the
  country).
- `frameworks/opt/telephony`, `EmergencyNumberTracker`: "According spec 3GPP TS22.101", 112 and 911,
  and with no SIM also 000, 08, 110, 118, 119 and 999.

Belay's consequence: `AlwaysAllowed` asks Android about every number that isn't 911 or 988; when
Android can't say (it throws, or the phone has no telephony), the no-SIM list counts, so a phone
process that's down never stops an emergency number working.

### T14. `CALL_PHONE` for other apps

**Confirmed.** Verified on: AOSP; Emulator (Phase 5 CI: other apps are denied `CALL_PHONE`; no
emergency call is ever made).

- `core/res/AndroidManifest.xml`: `CALL_PHONE` is a dangerous permission (`costsMoney`); a device
  owner can deny it to another app with `setPermissionGrantState` (R2).
- `TelecomServiceImpl.canCallPhone`: `placeCall` needs `CALL_PHONE` and its app op, except for the
  default and system dialers and holders of `CALL_PRIVILEGED` (the phone process's emergency dialer).
  `UserCallIntentProcessor` refuses a call without it only when the number isn't an emergency
  number, and T2's `ACTION_CALL` to an emergency number goes to the system dialer whatever the app
  holds.

Belay's consequence: while calls is on, Belay denies `CALL_PHONE` to every app that requests it,
except itself and the apps it never blocks (core's `NeverBlocked`: the dialers, the texting app,
Android's telephony and emergency apps…), and gives it back (to its default state) when calls goes
off. Emergency calls don't depend on it. A call another app starts anyway still reaches Belay's
`onCallAdded`, which ends it before it connects if the rules don't allow it.

### T15. The CI emulator: no preloaded dialer, and calls from the console

**Confirmed.** Verified on: AOSP; Docs; Emulator (Phase 5 CI).

- The ATD image's product (`device/generic/goldfish`, `product/slim_handheld.mk`) inherits
  `telephony_system_ext.mk` but not `telephony_product.mk` (`platform/build`, `target/product/`),
  the makefile that adds `Dialer`: there's no preloaded dialer, and there may be no default dialer
  before Belay. The Google APIs image is expected to have AOSP's Dialer (`com.android.dialer`; not
  checked).
- Emulator console reference [2026-11-13]: `gsm call <phonenumber>` "Simulates an inbound phone call
  from phonenumber", `gsm cancel <phonenumber>` ends it, and "The Android system handles simulated
  calls exactly as it would actual calls. The emulator doesn't support call audio."

Belay's consequence: CI's Phase 5 block calls the emulator from made-up 555-01xx numbers and checks
that a contact rings Belay's screen, a stranger is rejected without ringing and reported, a blocked
number reaches Android's block list, and calls off gives the dialer back (on ATD: to nobody). It
never calls or simulates 911 or 988, which only JVM tests cover.

### T16. Call audio and the SIM choice in an in-call app

**Confirmed.** Verified on: AOSP; Pixel pending (Phase 5 checklist).

- `telecomm/.../InCallService`: `onCallAudioStateChanged` is deprecated for `onCallEndpointChanged`,
  `onAvailableCallEndpointsChanged` and `requestCallEndpointChange` (API 34): earpiece, speaker,
  Bluetooth and wired headsets as endpoints.
- `Call.STATE_SELECT_PHONE_ACCOUNT`: an outgoing call waits for the dialer to pick a SIM
  (`phoneAccountSelected`) when the phone has two and no default, with
  `Call.EXTRA_SUGGESTED_PHONE_ACCOUNTS`.

Belay's consequence: Belay's call screen routes audio with the endpoint API from Android 14 (the
older `CallAudioState` before), and picks the first suggested SIM, only once the call is allowed.

### T17. What Android counts as an emergency call: the whole number

**Confirmed.** Verified on: AOSP; Pixel pending (Phase 5 checklist, with a test number). Never tried
with 911.

- Telecom's `NewOutgoingCallIntentBroadcaster.evaluateCall` (outgoing) and `Call.setHandle` (every
  call, incoming too) ask `TelephonyManager.isEmergencyNumber` about the number as dialed or shown,
  separators stripped and `*` and `#` kept. `frameworks/opt/telephony`'s
  `EmergencyNumberTracker.isEmergencyNumber` compares `PhoneNumberUtils.extractNetworkPortionAlt`
  of it (digits, `*`, `#`, `+`, up to a pause) with its list, exactly; a prefixed form is on the
  list only for a prefix the carrier names in `emergency_number_prefix_string_array`
  (`CarrierConfigManager`, empty by default). So "*67911", "*82911", "#31#911" and "*31#911" aren't
  emergency numbers to Android: Telecom doesn't hand the call to the preloaded dialer, the default
  dialer's in-call service gets it like any other, and `NEW_OUTGOING_CALL` carries it as dialed.
- `packages/services/Telephony`'s `TelephonyConnectionService.onCreateOutgoingConnection` asks the
  same and places a normal call. GSM and IMS then read TS 22.030's codes, which end in `#`
  (`GsmMmiCode`, `ImsPhoneMmiCode`): "#31#911" and "*31#911" hide or show the caller ID for one
  call, and Android dials 911 itself, still as a normal call (`GsmCdmaPhone.dialInternal` →
  `GsmCdmaCallTracker.dialGsm` with no `isEmergency`; `ImsPhone.dialInternal` with Telecom's
  arguments). "*67911" and "*82911" match no such code, so the network gets "*67911" and decides,
  as for any vertical service code. The two code readers turn `*67` and `*82` into `#31#` and
  `*31#` only with `carrier_supports_caller_id_vertical_service_codes_bool` (false by default), and
  then only for a dial string that's itself an emergency number, or while roaming on a network that
  needs it.
- With AOSP's domain selection, an IMS network that answers such a normal call with SIP 380
  Alternative Service (`ImsReasonInfo.CODE_SIP_ALTERNATE_EMERGENCY_CALL`) has Android dial it again
  as an emergency call (`TelephonyConnectionService.maybeReselectDomain` → `onEmergencyRedial`).
- Incoming, `Call.setHandle` makes a call whose caller ID Android lists (911, 112…) an emergency
  call too, and `InCallController` then binds the preloaded dialer in place of the default one
  (`adjustServiceBindingsForEmergency`, `EmergencyInCallServiceConnection.setHasEmergency` →
  `takeControl`). Call screening (`CallsManager.setUpCallFilterGraph`) is still asked first. 988
  isn't on the list (T3), so a caller ID showing it stays with the default dialer.
- The caller-ID codes Android itself knows (read 2026-11-18): `frameworks/opt/telephony`'s
  `MmiCode.sPatternCdmaMmiCodeWhileRoaming` (`\*(\d{2})(\+{0,1})(\d{0,})`) and
  `GsmMmiCode.convertCdmaMmiCodesTo3gppMmiCodes` (the same in `ImsPhoneMmiCode`) turn exactly
  `*67` into `#31#` and `*82` into `*31#`, CLIR's service code (`GsmMmiCode.SC_CLIR = "31"`);
  no other `*NN`. `GsmMmiCode.sPatternSuppService` (TS 22.030 6.5.2: an action, a two- or
  three-digit service code, up to four `*` parts, then `#`) reads any dial string that starts so
  as a supplementary service request, not a number: "*67#911" is call forwarding on busy's code
  (service code 67) to a GSM network, then "911".
- `*70`, North America's vertical service code to cancel call waiting for one call (read
  2026-11-18 for the fifth review's I7): `convertCdmaMmiCodesTo3gppMmiCodes` converts only `67`
  and `82`, and GSM's call waiting is service code 43 (`GsmMmiCode.SC_WAIT`, `*43#` and `#43#`),
  so "*70911" isn't an emergency number to Android (above), matches no MMI code, and goes to the
  network as a normal call to "*70911". Verizon's call waiting FAQ (verizon.com, read
  2026-11-18) documents `*70` only before a 10-digit number ("enter *70 + the 10-digit number you
  are calling + Send"), and no carrier's page we found says "*70911" reaches 911. Not tried:
  it would mean calling 911.

Belay's consequence: Belay takes only the codes that hide or show the caller's number off a number
itself, `*67`, `*82`, `#31#` and `*31#`, one or more of them in front (core's
`PhoneNumbers.withoutCodes`), before it decides whether the number always works or is private, and
never to match a contact: a call the kid dials so to 911 or 988 always goes through, opens the
2-hour window and is never recorded, and whatever the network does with it is the network's. No
other code comes off, a three-digit one or one followed by what makes the string a supplementary
service code (`*67#`, `*67*31#`), so "*67 1911", "*27 2911" and "*67 9112" are ordinary numbers,
never 911 or 112 (the fourth review's N8). Nor does `*70`: Android doesn't read it, and nothing
says a network takes "*70911" for 911, so with only contacts Belay ends it like any number that
isn't a contact's (the fifth review's I7: it would come off only once a network is known to
connect it to 911). Caller-ID codes outside North America (the UK's `141`, Australia's `1831`)
never came off either, so with only contacts "141 999" is ended too; the kid dials 999 or 000
as it is. A caller ID showing 911 is Belay's to refuse only in
screening, so one that failed the network's check (spoofed) is refused there or not at all: with
another screening app chosen (T4), or when screening takes too long, it rings in the preloaded
dialer.

### T18. What Telecom tells an in-call service about an emergency

**Confirmed.** Verified on: AOSP; Pixel pending (Phase 5 checklist: the carrier's setting).

- Telecom's `CallsManager.onSuccessfulIncomingCall` skips call filtering (Android's block list,
  call screening, Do Not Disturb's filter) for an incoming call with
  `Connection.PROPERTY_EMERGENCY_CALLBACK_MODE` or `PROPERTY_NETWORK_IDENTIFIED_EMERGENCY_CALL`, and
  for every call while `TelephonyManager.isInEmergencySmsMode()` ("Skipping call filtering for …").
- Telephony's `TelephonyConnection.buildConnectionProperties` puts
  `PROPERTY_EMERGENCY_CALLBACK_MODE` on every connection while the phone is in emergency callback
  mode, and `ParcelableCallUtils` passes it to in-call services as
  `Call.Details.PROPERTY_EMERGENCY_CALLBACK_MODE`. `EmergencyStateTracker` enters that mode after an
  emergency call only when the carrier sets `imsemergency.emergency_callback_mode_supported_bool`
  (`CarrierConfigManager.ImsEmergency`, false by default), for `ecm_exit_timer` (5 minutes by
  default).
- Telecom's `Call.setConnectionProperties`: a call with `PROPERTY_NETWORK_IDENTIFIED_EMERGENCY_CALL`
  becomes an emergency call, so the preloaded dialer takes it (T17).
- Emergency SMS mode (`isInEmergencySmsMode`), `TelephonyCallback.EmergencyCallbackModeListener` and
  `TelecomManager.isInEmergencyCall` are `@SystemApi`, behind privileged permissions: no ordinary
  app reads them. Besides the two properties, an in-call service sometimes gets
  `Call.EXTRA_LAST_EMERGENCY_CALLBACK_TIME_MILLIS` (T11).

Belay's consequence: an incoming call with either property always rings (core's
`IncomingCall.emergency`, read by the in-call service and by screening), like a call in the 2-hour
window, and is never sent. Emergency callback mode is short and up to the carrier, so Belay's own
window (T11, T19) stays the main path. A text to 911 sent from the texting app (Android's emergency
SMS mode) gives Belay nothing to read, and a text to 988 is an ordinary text to Android: neither
opens the window.

### T19. A call to 911 before the first unlock after a restart

**Confirmed in AOSP.** Verified on: AOSP; Emulator (`LockedCallsInstrumentedTest`: the storage
only); Pixel pending (Phase 5 checklist, with a test number).

- Telecom's `NewOutgoingCallIntentBroadcaster` sends `ACTION_NEW_OUTGOING_CALL` for every managed
  call, emergency calls included (`CallDisposition.sendBroadcast`), after placing it: a non-ordered
  `sendBroadcastAsUser` to holders of `PROCESS_OUTGOING_CALLS`, with
  `FLAG_RECEIVER_INCLUDE_BACKGROUND` and the number as dialed.
- `services/core/.../pm/ComputerEngine.updateFlags`: a query that states neither direct-boot flag
  matches only direct-boot-aware components while the user is locked (both kinds once unlocked);
  `am`'s `BroadcastController.collectReceiverComponents` states neither.
  `ComputerEngine.getPackageStartability`: before credential-encrypted storage unlocks, a package
  may start only if it's direct-boot aware or partly so (`AndroidPackageUtils.isEncryptionAware`:
  one component marked `directBootAware` is enough).
- Telecom's `InCallController.getInCallServiceComponents` states neither flag either, so before the
  first unlock it can't find a dialer's in-call service that isn't direct-boot aware.
- Device-protected storage (`Context.createDeviceProtectedStorageContext`) is open from boot;
  credential-protected storage, where Belay's store is, from the first unlock
  (`UserManager.isUserUnlocked`).
- To try it without 911: `packages/services/Telephony`'s `TelephonyShellCommand` takes
  `cmd phone emergency-number-test-mode -a <number>:normal`, a test emergency number with normal
  routing (`-p` prints the list, with `routing=`; `-c` clears it). `EmergencyNumberTracker` keeps
  it in memory only, so a restart clears it. Telephony tells the modem a call to it is a test
  (`RadioVoiceProxy.emergencyDial`'s `isTesting`, `ImsCallProfile.setEmergencyCallTesting`; the
  radio HAL's `IRadioVoice.emergencyDial`: such a request "must not be sent to a real emergency
  service"), and a normal-routed one goes as a normal call while the phone has normal service
  (emergency routing only "if service cannot support normal routing"). Otherwise Android treats it
  like 911: Telecom gives it to the preloaded dialer, `NEW_OUTGOING_CALL` carries it, and a call
  from it is an emergency call (T17).
- What only Belay keeps of those calls (read again on 2026-11-18 for the sixth review's G1): the
  lock screen's `EmergencyDialer.placeCall` (`packages/services/Telephony`) calls only a number
  `TelephonyManager.isEmergencyNumber` (or one of its shortcuts) accepts, and shows
  `BAD_EMERGENCY_NUMBER_DIALOG` for any other, so before the unlock the kid can call 911 (or
  another emergency number) but not 988; and Telecom's `CallLogManager.okayToLogCall` logs an
  emergency call only when the carrier sets `KEY_ALLOW_EMERGENCY_NUMBERS_IN_CALL_LOG_BOOL`, which
  `CarrierConfigManager` defaults to `false`. So the call log usually has no trace of them.

Belay's consequence: `OutgoingCallReceiver` is Belay's only direct-boot-aware component. A call to
911 from the lock screen before the first unlock reaches it, and Belay keeps only the time, in
device-protected storage (`calls/LockedCalls.kt`): every such call's, at most 20 (the sixth
review's G1: a dispatcher's callback to the first of two 911 calls hours apart is decided by the
first one's window, so keeping only the newest sent it with its number). Its watchers wait for the
unlock. Once the phone is unlocked, the calls step reads them all into the restart's reads of the
call log (T22), and CallsGate the newest into the 2-hour window; once that step is stored, each
goes when its window is over, and all of them when calls goes off. Before that unlock Belay's in-call and
screening services can't run, so Telecom gives every call to the preloaded dialer, unfiltered
(calls fail open; the Pixel checklist looks): Telecom's `InCallController.getDefaultDialerComponent`
finds no in-call service of Belay's, and `bindToServices` makes an
`EmergencyInCallServiceConnection` with only the system dialer. Android logs those calls, and
Belay takes them from its call log after the unlock (T22).

### T20. Whether a call is on

**Confirmed.** Verified on: AOSP; Emulator (a call on Belay's screen, Phase 5 CI); Pixel pending
(Phase 3 checklist: a call in Google's Phone app, and an app's call). Read again on 2026-11-18
for the fourth review's N5, and for the fifth review's F3 (`isInManagedCall`, in place of
`isInCall`).

- Telecom's `TelecomServiceImpl.isInManagedCall` and `isInCall` both start with
  `canReadPhoneState`: "The system/default dialer can always read phone state - so that emergency
  calls will still work" (`isPrivilegedDialerCalling`: `DefaultDialerCache.isDefaultOrSystemDialer`);
  any other app needs `READ_PRIVILEGED_PHONE_STATE`, or `READ_PHONE_STATE` and its app op, and
  without either `enforceCallingOrSelfPermission` throws (`isInManagedCall` also throws "Only the
  default dialer or caller with READ_PHONE_STATE permission can use this method." where `isInCall`
  returns false for a denied app op). Belay holds neither, so it asks only while it's the default
  dialer. The reference [2026-08-28] lists `isInManagedCall` from API 26: "an ongoing call
  originating from a managed `ConnectionService` … If you also need to know if there are ongoing
  self-managed calls, use `isInCall()` instead."
- `isInManagedCall`'s answer is `CallsManager.hasOngoingManagedCalls(…)`: `CALL_FILTER_MANAGED`,
  which `getNumCallsWithState` filters with `!call.isSelfManaged()` (external calls are left out
  by every filter but `CALL_FILTER_EXTERNAL`), in `ONGOING_CALL_STATES` (choosing a SIM, dialing,
  ringing, answered, active, on hold…). That's every carrier call, an emergency call in the
  preloaded dialer included, and calls through a calling account the user turned on: a
  `PhoneAccount` with `CAPABILITY_CALL_PROVIDER` starts disabled whatever the app says
  (`PhoneAccountRegistrar.addOrReplacePhoneAccount`: "we do not read the enabled state that the
  source app provides or else an third party app could enable itself"), and Telecom hands its
  calls to the default dialer's in-call service, Belay's. `isInCall`'s answer,
  `hasOngoingCalls(…)`, is `CALL_FILTER_ALL`, "both managed and self-managed calls".
- A self-managed call is any app's to make: `MANAGE_OWN_CALLS` is `protectionLevel="normal"`
  (`core/res/AndroidManifest.xml`), registering a self-managed account needs only it
  (`TelecomServiceImpl.registerPhoneAccount` → `enforceRegisterSelfManaged`), such an account is
  enabled at once, a transactional call (`TelecomManager.addCall`) is made self-managed
  (`hasTransactionalCallCapabilities`), and the app sets its own calls active. Telecom doesn't end
  a suspended app's calls (nothing in `CallsManager` or `TelecomServiceImpl` handles suspension).
- `AudioService.getMode` and `AudioManager.addOnModeChangedListener` need no permission.
  `AudioService.setMode` takes `MODE_IN_CALL`, `MODE_CALL_REDIRECT` and
  `MODE_COMMUNICATION_REDIRECT` only from a holder of `MODIFY_PHONE_STATE` ("MODIFY_PHONE_STATE
  Permission Denial"), which `core/res/AndroidManifest.xml` makes `signature|privileged|role`;
  the roles that grant it (`PermissionController`'s `roles.xml`) are `SYSTEM_AUDIO_INTELLIGENCE`
  and `SYSTEM_CALL_STREAMING`, both `systemOnly`, and `RETAIL_DEMO`, `static`. Every other mode,
  `MODE_RINGTONE`, `MODE_IN_COMMUNICATION` and `MODE_CALL_SCREENING` among them, takes only
  `MODIFY_AUDIO_SETTINGS`, a normal permission. `getMode` is the mode of
  `getAudioModeOwnerHandler`: the newest privileged requester (one with `MODIFY_PHONE_STATE`)
  first, else the newest active one, so an app can't hide a carrier call's `MODE_IN_CALL`. An app
  that set `MODE_IN_COMMUNICATION` stays the owner while it plays or records
  (`SetModeDeathHandler.isActive`); suspending it only takes audio focus
  (`MediaFocusControl.noFocusForSuspendedApp`), so a paused app can keep the mode.

Belay's consequence: every screen lock Belay makes waits while a call is on, and only for a call
an app can't make up (the fourth review's N5). While Belay is the dialer, a lock_now and a
schedule's lock wait for a managed call Telecom has (`isInManagedCall`, or a call on Belay's own
screen), as long as it lasts, and never for an app's self-managed call, which an app can hold
open all night, paused or not (the fifth review's F3: Belay asked `isInCall` before, which counts
them). A call through a calling account the kid turned on in Settings rings on Belay's own
screen, by the family's rules, but it isn't a call an app can't make up (read on 2026-11-18 for
the sixth review's I8): that account's app says which number its call shows (a contact's, so
the rules let it ring) and keeps it on as long as it likes, since Telecom's
`CallAnomalyWatchdog` times out only a call stuck in a transitory or intermediate state
(`CallState.isTransitoryState`: NEW, CONNECTING, DISCONNECTING, ANSWERED;
`isIntermediateState`: DIALING, RINGING), never an ACTIVE one. So while the kid leaves such an
account on (a parent approved its app), the app can hold a lock off; Belay records the call, and
the apps still pause. While Belay isn't the dialer,
Telecom won't answer it, so they wait only while the audio mode is `MODE_IN_CALL` (a carrier
call), for at most 30 minutes from the step the wait began; then the screen locks, and the call
goes on. Lost mode's one lock waits only for a managed call Telecom has. No other audio mode
holds a lock off. A lock still due waits 2 minutes more from the first step with no call on, then
happens at the next step (core's `ScreenLocks.waits`, the sixth review's I1: a call to 988 that
dropped can be made again before the lock screen asks for the PIN, H9); a call in those 2 minutes
holds it off again. Belay takes a step when the audio mode goes into a call's or leaves it, and
looks again every minute. A `lock_now` is reported `done` at the step that first has it, a call on or not,
and its lock stays due until a step with no call on, however long the call lasts (a restart drops
it): so its result never says a call was on, or when one ended (the fifth review's F2).

### T21. `WRITE_SECURE_SETTINGS` granted over adb outlives the debugging lock

**Confirmed.** Verified on: AOSP.

- `core/res/AndroidManifest.xml`: `WRITE_SECURE_SETTINGS` is
  `signature|privileged|development|role|installer`; the shell holds it
  (`packages/Shell/AndroidManifest.xml`).
- `services/permission/.../permission/PermissionService.kt`, `setRuntimePermissionGranted`: a
  `development` permission is granted and revoked like a runtime one (`pm grant`, `pm revoke`), for
  an app that requests it.
- `services/core/.../pm/UserRestrictionsUtils`: `DISALLOW_DEBUGGING_FEATURES` turns `adb_enabled`
  and `adb_wifi_enabled` off and revokes nothing; while it holds, `isSettingRestrictedForUser`
  refuses to set either to anything but 0, whoever holds the permission.

Belay's consequence: an app that adb granted the permission before the debugging lock keeps it, and
can reach what's guarded by it, such as Belay's adb enrollment receiver (E1). So that receiver won't
move a connected phone to another server while Belay holds the debugging lock, unless a parent
opened repair access (maintenance, or the recovery key), and the phone reports every app holding the
permission as a sensitive one (`secure_settings`, Android's own apps included). Such an app can't
turn adb back on.

### T22. Android's call log before the first unlock

**Confirmed in AOSP.** Verified on: AOSP (read 2026-11-18 for the fourth review's N1, and again
for the fifth review's F1, P1 and P2); Emulator
(`ci-emulator-test.sh`, a call before the unlock, with a PIN; `CallsInstrumentedTest`, the read);
Pixel pending (Phase 5 checklist, 11.2 and 11.5).

- Telecom's `util/CallLogUtils.addCall` → `addEntryAndRemoveExpiredEntries` writes each call to
  `content://call_log/calls` once the user is unlocked, and to the shadow,
  `content://call_log_shadow/calls`, before ("The 'shadow' provider stores calllog when the real
  calllog provider is encrypted"); a withheld caller is written with no number
  (`PRESENTATION_RESTRICTED` clears it). `CallLogManager` logs a call when it ends, with
  `getCreationTimeMillis` as its `DATE` (or an earlier connect time).
- `packages/providers/ContactsProvider`'s manifest: `ShadowCallLogProvider` (`call_log_shadow`)
  is `directBootAware`, behind `INTERACT_ACROSS_USERS`, which Belay doesn't hold;
  `CallLogDatabaseHelper.getInstanceForShadow` keeps its `calllog_shadow.db` in device-protected
  storage. `CallLogProvider` (`call_log`, `READ_CALL_LOG`) isn't direct-boot aware.
- `CallLogProvider.onCreate` schedules `BACKGROUND_TASK_INITIALIZE`: `syncEntries` →
  `syncEntriesFrom(USER_SYSTEM, sourceIsShadow = true, …)` copies every shadow entry newer than
  the last sync (voicemails left out; number, presentation, type, date, duration…), skips one
  already there by date and number, and deletes the copied ones from the shadow. Every `query`
  first `waitForAccess(mReadAccessLatch)`, which that task counts down, so the first read after
  the unlock already has the calls from before it. `Calls.shouldHaveSharedCallLogEntries` is
  false only with `DISALLOW_OUTGOING_CALLS` (Belay never sets it) or for a profile.
- Telecom has nothing for the unlock (`InCallController`, `CallsManager`): a call that rang
  before it stays with the dialer that had it, and is logged when it ends.
- And the calls after it, while it's on (read 2026-11-18 for the fifth review's plausible P1):
  `InCallController.bindToServices` makes the user's one connection when its first call comes,
  with the default dialer's in-call service only if `getDefaultDialerComponent` finds one (before
  the unlock it finds none of Belay's, T19: `EmergencyInCallServiceConnection(systemInCallInfo,
  null)`); `onCallAdded` hands every later call to that connection while it's bound
  (`addCallToConnectedServices`), and only `unbindFromServices`, once no call is left, drops it.
  So while a call that rang before the unlock is still on, every new call, in or out, goes to
  the preloaded dialer, unfiltered, as before the unlock.
- The call log can be changed. An app holding `WRITE_CALL_LOG` can add, change or delete entries
  (`core/res/AndroidManifest.xml`: `dangerous`, `hardRestricted`, so it's held only once the
  installer allowlists it; Play does for backup-and-restore apps), with any number, type, date
  and duration, dated ahead too, and the preloaded dialer's call history deletes them.
- `UserManager.getUserUnlockRealtime` would say when the unlock was, but it's `@hide`
  (`maxTargetSdk = R`).

Belay's consequence: the first agent step after a restart records it (core's `AfterRestart`: the
boot count, when the phone started, and about when it was unlocked: that step, or the creation
time of the first call Belay's own in-call service had since, if sooner). With calls on through
the restart, Belay then reads Android's call log from the restart to that unlock time and keeps
each call it didn't decide like one of its own, by the same rules (core's
`CallRecords.whileLocked`: never 911, an emergency number, 988, a private number, or a call that
rang only because of the 2-hour window), with what happened and no reason. For that window it
reads from 2 hours before the restart, so a call to 988 just before it counts even when Belay's
own record missed it (the fifth review's F1). A call Belay has
itself, or one read before, isn't taken again. If Telecom had a call Belay didn't (one answered
on the lock screen and still on), Belay reads once more after it, since Android logs it only at
its end; that read decides by the emergency times the first one had (core's
`AfterRestart.emergencyAt`, kept with the restart only until then), since the steps in between
forget Belay's own record once its 2 hours are over. Calls made while that call is still on go
to the preloaded dialer and aren't read: the Phase 5 checklist looks (step 11.9). Belay takes the log
as Android keeps it: an app with `WRITE_CALL_LOG` could add a made-up call to 988 that makes
the next 2 hours' strangers callbacks, never sent, or a made-up call from a contact, and the
kid can delete an entry before Belay reads it. Belay reports that permission as "call history"
(core's `SensitivePermissions`), so a parent sees it when deciding on such an app (threat model).
While calls is on, `enforcement.calls.problem` says how long the phone stayed locked, for
a day after an unlock 10 minutes or more after the restart.

## Texts (Phase 5's second half)

Read on 2026-11-18 in AOSP `android-17.0.0_r1` (`platform/frameworks/base` unless named;
`platform/build/release` for the flags, `packages/providers/TelephonyProvider`,
`packages/modules/Permission`) and on developer.android.com. Texts are built on it (Option A):
while a parent has texts on, Belay holds `READ_SMS` by policy, names itself Google Messages'
archival app and reads the message store (`texts/`). CI's emulator test runs them end to end
with made-up texts (`ci-emulator-test.sh`), on both images since 2026-12-05; the Pixel's checks
are the [Phase 5 checklist](phase5-checklist.md)'s sections 12 (the archival hook, with a debug
build) and 14 (texts, with a release build). T7 and T9 are still [drafts](design/platform-notes-drafts.md).

### T8. Google Messages' RCS archival, for a device owner set up over adb

**Confirmed in the docs and in AOSP; seen on the emulator for SMS; untested on a real phone and
with chats.** Verified on: Docs; AOSP; Emulator (that the debug build's switch sets nothing where
Google Messages isn't installed; and texts' own test in `ci-emulator-test.sh`, which passed on both
CI images on 2026-12-05: Belay holds `READ_SMS` by policy and reads made-up SMS rows, never 988's.
On the Google APIs image Google Messages is the texting app: Belay's `messages_archival` reads back
as set, and Google Messages wrote the texts that came over the modem to the store, where Belay read
them. With Google Messages `messages.android_20260306_02_RC09.phone_dynamic` (Android runs
47476818444 at 0179bf7, 47477684589 at 20e68f4 and 47479184523 at 8747970), the store's `creator`
named Google Messages for those 3 texts and the shell for the 2 the kid sent, and in each run
Belay's archival service was started 6 times, with no broadcast: Android doesn't say who started
it, but nothing else on the image has a reason to. So Google Messages took the setting from Belay,
a device owner set up over adb with no managed Google Play, and told Belay through the service, as
its docs say. By the phone's clock (the last run logs each start's time and each row's `date`),
each of the 3 texts brought two starts, the first 59 to 151 ms after the row's `date` and the
second within 323 ms; the shell's texts brought none. So the silence check never waited. (A first
reading that the third text brought none compared the emulator's clock with CI's log, which were
about 3 s apart.) On the ATD image the texting app is a stand-in, `com.android.fakesystemapp`,
which writes nothing, so the shell writes the texts); Pixel pending (Phase 5 checklist, sections 12
and 14).

- developer.android.com/work/dpc/rcs-messages-archival [2026-10-23]: "available only on fully
  managed devices", with Google Messages the default messaging app. Its managed configuration key
  `messages_archival` takes the archival app's package name ("If the value is empty, null, or the key
  is not present, archival is disabled"). Then "Google Messages writes message data to Android on
  message events" (sent, received, edited, deleted), "for both RCS and SMS/MMS messages", and tells the
  archival app with `GOOGLE_MESSAGES_ARCHIVAL_UPDATE`, "in some cases" with the extra
  `com.google.android.apps.messaging.EXTRA_ARCHIVAL_URI`. The page calls that "an explicit broadcast",
  yet asks for a foreground service for it: exported, `foregroundServiceType="shortService"`,
  `android:permission="android.permission.WRITE_SMS"` ("to assure only Google Messages can start the
  service"). The archival app "needs READ_SMS permission". The page names no managed Google Play; its
  Testing section says "use TestDPC or your preferred EMM client" (TestDPC is often made device owner
  over adb, as Belay is: a hint, not a confirmation).
- `services/devicepolicy/.../RcsArchivalAppTracker` (new in 17) reads `messages_archival` from the
  application restrictions admins set, in the policy engine, on whichever app holds the SMS role (no
  fixed package), preferring a device policy controller's (`DPC_AUTHORITY`, which a device owner
  has however it was set up: `DevicePolicyManagerService.getEnforcingAdmin`). It sets
  `OP_READ_RESTRICTED_MESSAGES` to allowed, as the named package's own mode, and puts the package it
  named before back to `MODE_DEFAULT`. It looks again when the SMS role changes, when the named
  package is installed, and when restrictions change through `setApplicationRestrictions`; nothing
  else tells it: releasing device owner drops Belay's policies (`removePoliciesForAdmin`) without it.
- Two flags gate it. `DevicePolicyManagerService` starts the tracker, and tells it of a change, only
  with `com.android.internal.telephony.flags.secure_access_to_restricted_rcs_messages`; and a device
  owner's `setApplicationRestrictions` reaches the policy engine only with
  `android.app.admin.flags.app_restrictions_coexistence` (without it, `UserManager`'s own file, which
  the tracker never reads). `platform/build/release`: Android 17's release configuration is `cp2a`
  (the tag's `aosp_current`; the names count quarters, and 26Q2 is the first flag's target), where both
  are `ENABLED` and `READ_ONLY`: the first set in `cp2a`, the second since `bp4a`. A Pixel's build
  could differ; the Pixel test shows it.
- Google Messages reads its configuration from the same place: with coexistence,
  `UserManagerService.getApplicationRestrictionsForUser` (behind `RestrictionsManager`) returns the
  policy engine's bundles, a device policy controller's first.
- `WRITE_SMS` keeps no app out. `core/res/AndroidManifest.xml`: `protectionLevel="normal"`,
  `permissionFlags="removed"`; `attrs_manifest.xml`: "Removed permissions are kept as normal
  permissions for backwards compatibility"; `AppIdPermissionPolicy` grants a normal permission at
  install to any app that asks for it. So any app that declares `WRITE_SMS` can start the archival
  service, with any extras.
- `READ_SMS` is dangerous and hard-restricted, and an install allowlists it, adb's or Belay's own
  update's (I4). A device owner's `setPermissionGrantState` grants it: the PermissionController
  (`AdminRestrictedPermissionsUtils`) limits it only for a managed profile, and the permission
  service refuses only a hard-restricted permission that isn't allowlisted ("Cannot grant
  hard-restricted non-exempt permission").
- `packages/providers/TelephonyProvider`: `sms`, `mms` and `mms-sms` need `READ_SMS`. A row marked
  restricted (by `read_restriction`, which the app that writes the message sets; writing needs the
  SMS app's access, and `ProviderUtil.canWriteRestrictedMessages` asks nothing more) is left out of
  every query unless the caller is the system or the phone process, or is allowed
  `OP_READ_RESTRICTED_MESSAGES` (`ProviderUtil.canReadRestrictedMessages`), so a restricted message
  Belay may not read counts as no row at all. `SqlQueryChecker` refuses only `read_restriction`
  itself in a query, so asking for `_id` alone is fine. The
  one-time-code filter (T7) is off on a fully managed phone (`Telephony.Sms.isOtpRedactionEnabled`
  is false while `isDeviceManaged()`). An app that isn't the SMS app reads through the restricted
  view (`sms_restricted`: sent and received messages only, no drafts). Writes are gated by the
  `WRITE_SMS` app-op (`setAppOps(OP_READ_SMS, OP_WRITE_SMS)`): with any app's default mode but the
  SMS app's, an insert is turned away without an error. Each insert notifies `content://sms/<id>`
  (or `mms`) and `content://mms-sms/`, which Belay's observer hears. Each insert also records
  which app wrote the row, `creator`: `SmsProvider.insert` and `MmsProvider.insert` set it to the
  calling package whenever `ProviderUtil.shouldSetCreator` holds (any caller but the system and the
  phone process, which may name another app); an update by anyone else can't change it
  (`shouldRemoveCreator`); and both restricted views include it (`SMS_SELECTION_COLUMNS`,
  `PDU_SELECTION_COLUMNS`). An SMS that comes in reaches the store only through the texting app:
  `InboundSmsHandler` hands it to the SMS role's holder (`SMS_DELIVER`) and writes no inbox row
  itself. The emulator test leans on
  these: the shell, allowed its `WRITE_SMS` app-op only for the test, writes the texts the kid
  sends (an emulator sends none) and, when no texting app writes what comes over the modem, the
  ones the kid gets; it says `restricted` is false where the provider takes that, and counts rows
  by `_id` in the same restricted view as Belay.
- `PermissionController/res/xml/roles.xml`: the SMS role grants both restricted-messages app-ops, and
  the DIALER role `read_restricted_messages`, as the uid's mode (`AppOp.grantAsUser`), behind the same
  flag: Belay as the phone app holds it anyway. `appops get` tells the two apart: a role's line starts
  with `Uid mode:`.
- An app reads its own mode of that op with no permission (`AppOpsService.checkOperation`; the op
  doesn't restrict reads), and another app's configuration schema with
  `RestrictionsManager.getManifestRestrictions`.
- The foreground service types page [2026-11-16]: a short service needs only `FOREGROUND_SERVICE`,
  runs "about 3 minutes", and must stop before its timeout or Android calls it not responding;
  `Service.callOnTimeout` calls `onTimeout(startId)` and then `onTimeout(startId, fgsType)`.
- Nothing tells the archival app who sent an update (read 2026-11-18 for the eighth security review,
  K1): `Service` has no way to learn who started it, and a receiver's `getSentFromUid` and
  `getSentFromPackage` are `INVALID_UID` and null unless the sender shared its identity
  (`BroadcastQueueImpl` passes them only when `BroadcastRecord.shareIdentity`, which only the
  sender's `BroadcastOptions.setShareIdentityEnabled` sets). The developer page says only that the
  extra is "the message URI", "which can be used to fetch the message that triggered the broadcast".
- What a URI under those authorities does when queried (`SmsProvider`, `MmsProvider`,
  `MmsSmsProvider`, K1). One message's: `SmsProvider.insert` returns `content://sms/<id>` for every
  box, `MmsProvider.insert` `content://mms/<id>`, and a query of either (`SMS_ALL_ID`, `MMS_ALL_ID`)
  reads that row by its id with the columns asked for, writing nothing. Others don't stay reads, or
  bring more than was asked for: `content://mms-sms/threadID?recipient=…` adds a canonical address
  for a recipient it doesn't know (`getSingleAddressId`, for any caller with `READ_SMS`) and, for a
  caller allowed restricted messages, an empty conversation (`insertThread`); `canonical-addresses`
  returns every address whatever columns were asked for, and a provider's cursor reaches the caller
  with its first window of rows filled (`CursorToBulkCursorAdaptor.getBulkCursorDescriptor` sends it
  with the count); `sms/icc` reads the SIM; `sms/raw` purges old rows when the SMS app asks. Each
  authority needs `READ_SMS` (TelephonyProvider's manifest).
- The app-op after the test, and across installs (K3). `RcsArchivalAppTracker` listens only for
  `ACTION_PACKAGE_ADDED`, never `PACKAGE_REMOVED`: when the package it names in memory
  (`mArchivalPackages`) is installed, it sets that package's `OP_READ_RESTRICTED_MESSAGES` to
  allowed. `AppOpsService` removes a package's modes when it's uninstalled (`ACTION_PACKAGE_REMOVED`
  without `EXTRA_REPLACING`: `packageRemovedLocked`, `removePackage`), and keeps them over an
  update. Releasing device owner drops the configuration from the policy engine
  (`removePoliciesForAdmin`) and an uninstall tells the tracker nothing, so until system_server
  restarts, the SMS role changes or an admin sets the SMS app's restrictions again, the tracker still
  names `family.brooker.belay`, and the next install of that package, a release build too, is
  allowed the op as it's installed. That mode is kept past a restart, since the tracker's rebuilt
  memory names no package to put back to default. A release build declares `READ_SMS` since Phase
  5's texts, but holds it only while the family has texts on (granted by policy then, denied by
  policy otherwise), when Google Messages' configuration names it and the tracker allows it the op
  anyway: the stale op gives it nothing it wouldn't have. A phone released while the test was
  on is clean again after uninstalling Belay and restarting before the next install, or a factory
  reset.

Untested on a real phone: whether Google Messages honors `messages_archival` from a device owner set
up over adb with no managed Google Play (Android's side reads exactly what
`setApplicationRestrictions` stores; on the emulator it does, for SMS); whether it starts the service
or sends a broadcast (on the emulator, the service); whether each text it writes brings an update,
and how soon (the silence check's 5 minutes rest on it; on the emulator, two each, the first within
151 ms); whether its updates carry a URI, RCS ones too;
what it shows the kid; how the rows it writes for chats look in the store (marked restricted, and
an MMS's `m_type`: Belay reads one sent, 128, received, 132, or with none, never a report); and,
on a phone first set up before texts, `READ_SMS` allowlisted by Belay's own update (I4). The Phase
5 checklist's sections 12 and 14 answer them.

Belay's consequence: debug builds carry the Pixel test (`ArchivalTest`, switched over adb by
`DebugArchivalReceiver`; release builds contain none of it, and CI checks the release APK's manifest
and classes). For a time box, an hour unless asked, and never while texts are on, it names Belay in Google Messages' configuration
(keeping any other key), holds `READ_SMS` by policy (DeviceOwnerSetup plans it like a tied permission:
denied by policy otherwise, so the dialer role can't grant it), and enables the service the docs
describe and a receiver for the same action. Each update keeps only when it came, how, its extras'
names and, for one message's URI, its row count, never a value. It reads only `content://sms/<id>`
or `content://mms/<id>`, exactly, through a URI it builds from the store and the id, never the one it
was sent, for the row's id alone (`_id`), to count it, so nothing in a message reaches Belay's
process; any other URI is refused before the store is asked (the eighth review's K1: it read any URI
under the three authorities, and some of those write or ignore the columns). Since an update can't
show who sent it, the record says so first, and any app can fill it only so far: 8 names of 64
printable ASCII characters an update, the last 20 updates, and past 100 only counted, nothing read.
Stopping takes the configuration back first, through `setApplicationRestrictions` so the tracker hears
of it, then the service, then `READ_SMS`, last (that restarts Belay, L7). "Release this phone" and
`unprovision.sh` stop it before device owner goes, `unprovision.sh` waiting for the switch's answer
(K3). An answer of `result=0` is Android's default, both for a build with no switch and for a switch
whose process died before it answered (`goAsync`), so the script then asks for `status`: only no
answer again means no switch; otherwise it goes on only if the test says it's off with
`messages_archival` not set (the second bypass audit's C1). The test runs with calls off, since the dialer role would hold the app-op anyway. Texts
themselves, built since, take an update as only a hint, since any app can start the service:
Belay reads nothing an update carries, and each step reads the store past where it got to
(`TextsStep`, `TextsReader`). They keep when the latest update came, as a time, for a silence check
(`:core`'s `ArchivalCheck`, principle 6): when Google Messages, the texting app with Belay named its
archival app, writes a text Belay counts (by the row's `creator`; never one Belay never reads, like
988's) and no update comes within 5 minutes, `enforcement.texts.problem` says "Google Messages
hasn't told Belay about a new text, so chats (RCS) may not reach Belay. Texts sent as SMS or MMS are
still read." until the next update. Any app's update counts, so an app could keep that quiet (the
threat model); none can raise it, since no other app can write a row as Google Messages (only
Android itself could).

## Off belay (Phase 11)

Read in AOSP `android-17.0.0_r1` on 2026-11-17 (`platform/frameworks/base`, and
`platform/packages/apps/Settings`). CI runs the debug build's side on the emulator
(`HandoverInstrumentedTest`, `ci-emulator-test.sh`); the Pixel's is in
[phase11-checklist.md](phase11-checklist.md), with a release build.

### O1. Handing over: clearing reset protection, and a reset from Settings

**Confirmed in AOSP; Pixel pending.** Verified on: AOSP.

- `DevicePolicyManagerService.setFactoryResetProtectionPolicy` with a null policy: the default
  device owner (or the profile owner of an organization-owned phone) only; it sets the admin's
  `mFactoryResetProtectionPolicy` to null, saves, and sends
  `ACTION_RESET_PROTECTION_POLICY_CHANGED` to the reset-protection agent (the persistent data
  block's allowed uid: Play services on a Pixel). Without a persistent data block it throws
  `UnsupportedOperationException` (emulators), as C8 says. Clearing a policy that isn't there is
  harmless: the same call, the same broadcast.
- Settings' `MainClearConfirm` (System > Reset options > Erase all data (factory reset), its strings
  `reset_dashboard_title` and `main_clear_title`) wipes the persistent data block, where reset
  protection's data lives, before the reset, unless reset protection is active, the phone is still
  being set up, the phone has no reset protection support, or it's an organization-owned phone with
  a managed profile and a reset protection policy. A fully managed phone (a device owner) is none of
  those, so a reset from Settings leaves no reset protection behind, whatever the policy was. It
  needs `DISALLOW_FACTORY_RESET` lifted first.
- The accounts page's title in Settings depends on flags (`account_dashboard_title`, "Passwords &
  accounts", `account_dashboard_title_with_passkeys`, or "Accounts and backup" with
  `enable_accounts_and_backup_screen`); "Remove account" (`remove_account_label`) is the same in
  each.

Belay's consequence: while the policy has `handover`, the phone holds no `DISALLOW_FACTORY_RESET`,
`DISALLOW_DEBUGGING_FEATURES` or `DISALLOW_MODIFY_ACCOUNTS`, and a release build clears the reset
protection policy once per hand-over, record or not, then sends `FRP_CONFIG_CHANGED` as Phase 2
does. Clearing it matters for a reset that isn't from Settings (recovery mode): without the policy,
the phone is back to consumer reset protection, which asks for an account that was on the phone
([drafts](design/platform-notes-drafts.md) F1, from Google's guide; Play services decides it, not
AOSP), and after the hand-over that's the kid's, if they added it. The kid's screen names no
accounts path. The Pixel checklist records the paths and what the setup wizard asks after the
reset.

## Mobile data (Phase 13)

Read in AOSP `android-17.0.0_r1` on 2026-11-18 while designing and building Phase 13
([design](design/phase13-mobile-data.md)): `platform/frameworks/base` unless named, and
`platform/packages/modules/Connectivity` (NetworkStats, ConnectivityService, tethering),
`platform/packages/modules/Wifi`, `platform/packages/modules/NetworkStack`,
`platform/packages/apps/Settings` and `platform/packages/providers/DownloadProvider`. With
developer.android.com's references for `DevicePolicyManager` (last updated 2026-09-16) and
`NetworkStatsManager` (2026-08-03), read 2026-11-18. None of it ran on a device yet: CI's emulator
steps check that Belay's list reaches Android (`ci-emulator-test.sh`'s mobile data block), and the
Pixel's checks are in [phase13-checklist.md](phase13-checklist.md).

### Q1. `setMeteredDataDisabledPackages` for a device owner

**Confirmed.** Verified on: AOSP; Docs; Emulator (Phase 13 CI: on Android's list for Belay, and
off it).

- `DevicePolicyManager.setMeteredDataDisabledPackages(admin, packageNames)`, API 28: "Called by a
  device or profile owner to restrict packages from using metered data", returning "a list of
  package names which could not be restricted"; `SecurityException` for anyone else.
  `getMeteredDataDisabledPackages(admin)` returns "the list of restricted package names".
  `isMeteredDataDisabledPackageForUser` is hidden, for the system (Settings).
- `DevicePolicyManagerService.setMeteredDataDisabledPackages`: the default device owner or a
  profile owner (`checkCallAuthorization`). `removeInvalidPkgsForMeteredDataRestriction` takes out,
  and returns, every package that is an active device admin (Belay itself, and any other admin),
  holds one of `METERED_DATA_RESTRICTION_EXEMPT_ROLES` (the financed-device controller and kiosk),
  or isn't `isPackageAvailable` for the user; the admin keeps only the rest
  (`admin.meteredDisabledPackages`), saves it, and pushes it to NetworkPolicyManagerService
  (`pushMeteredDisabledPackages`).
- `ComputerEngine.isPackageAvailable` uses `PackageUserStateUtils.isAvailable(state, 0)`: installed
  and not hidden. So a hidden app (Belay's block, `setApplicationHidden`) and an app that isn't
  installed are refused, and not kept: one installed or unhidden later needs another call.
- `ActiveAdmin` writes the list to the device policy XML (`metered_data_disabled_packages`) and
  `dumpsys device_policy` prints it under the admin as `meteredDisabledPackages=[…]`. At boot,
  `loadAdminDataAsync` pushes every user's list again (`pushAllMeteredRestrictedPackages`), and so
  does removing an admin. A package's removal changes nothing in the admin's list.

Belay's consequence: core's `WifiOnly` asks only for installed, unhidden packages, compares with
`getMeteredDataDisabledPackages` at every step, calls again after an install or an unhide, and
reports a refusal as a problem. Belay can't restrict itself (it's an admin), and never asks to.

### Q2. How Android enforces it

**Confirmed.** Verified on: AOSP.

- `NetworkPolicyManagerService.setMeteredRestrictedPackagesInternal` resolves each package to its
  uid with `getPackageUidAsUser(…, MATCH_KNOWN_PACKAGES)` when it's pushed (a package with no uid is
  skipped) and keeps the uids per user (`mMeteredRestrictedUids`); `dumpsys netpolicy` prints them
  under "Admin restricted uids for metered data". The set is only recomputed at a push: a package
  removed and installed again (a new uid, perhaps) isn't covered until Belay calls again, and
  `onUidDeletedUL` doesn't take a removed uid out of it.
- `updateRulesForDataUsageRestrictionsULInner`: a restricted uid gets
  `BLOCKED_METERED_REASON_ADMIN_DISABLED`, and the uid goes on the metered deny chain
  (`FIREWALL_CHAIN_METERED_DENY_ADMIN`, or the older metered denylist). `getEffectiveBlockedReasons`:
  being in front (`ALLOWED_METERED_REASON_FOREGROUND`) clears only Data Saver's and the user's
  reasons, and Data Saver's "Unrestricted data" (`ALLOWED_METERED_REASON_USER_EXEMPTED`) only Data
  Saver's: nothing a user or the app does clears the admin's. Only system uids are exempt
  (`ALLOWED_METERED_REASON_SYSTEM`, uids under 10000).
- `isUidValidForRulesUL`: rules apply only to app uids (`UserHandle.isApp`) that hold `INTERNET`.
  `setMeteredNetworkDenylist` and `setUidFirewallRuleUL` give the app's SDK sandbox uid
  (`Process.toSdkSandboxUid`) the same rule.

Belay's consequence: Belay keeps each restricted package's uid and calls again when one changes
(a reinstall), or when a package on the list was removed, so Android never holds a stale uid
another app could get.

### Q3. Which networks are metered

**Confirmed, except another phone's hotspot that isn't Android's.** Verified on: AOSP; Pixel pending.

- NetworkPolicyManagerService treats as metered every network without
  `NET_CAPABILITY_NOT_METERED` (`updateNetworkRulesNL`'s last pass, `mNetworkCallback`), and
  `ConnectivityService.isNetworkWithCapabilitiesBlocked` asks with `nc.isMetered()`: mobile data,
  roaming too. A 5G network a carrier marks `TEMPORARILY_NOT_METERED` still has no `NOT_METERED`,
  so it counts as metered.
- Wi-Fi (`packages/modules/Wifi`): `ClientModeImpl` adds `NOT_METERED` unless
  `WifiConfiguration.isMetered(config, wifiInfo)`, which is true for a metered hint from DHCP (the
  vendor option `ANDROID_METERED`, `DhcpPacket.VENDOR_INFO_ANDROID_METERED`), a "chargeable public"
  hotspot (`NetworkDetail.Ant.ChargeablePublic`), the network's own `meteredHint`, or the user's
  "Treat as metered" (`METERED_OVERRIDE_METERED`); and false whatever else says so when the user
  picked "Treat as unmetered" (`METERED_OVERRIDE_NOT_METERED`, checked last). Changing it on the
  network in use updates its capabilities at once.
- Android's own hotspot always offers `ANDROID_METERED`: Tethering's `IpServer` builds its DHCP
  server with `setMetered(true)`. Whether an iPhone's hotspot sends it is outside AOSP: the Pixel
  checklist checks.
- A wired link is unmetered: `packages/modules/Connectivity`'s `EthernetTracker.DEFAULT_CAPABILITIES`
  adds `NET_CAPABILITY_NOT_METERED` (a USB-C Ethernet adapter or a dock). Bluetooth tethering from
  another phone (`packages/modules/Bluetooth`'s `BluetoothTetheringNetworkFactory`, reverse
  tethering over PAN) adds `NOT_ROAMING` and others, never `NOT_METERED`, so it's metered. Read for
  the second bypass audit's B6, 2026-11-18.

Belay's consequence: Wi-Fi-only apps are kept off mobile data, another Android phone's hotspot,
Bluetooth tethering, and any Wi-Fi marked metered; they work over a wired link, as on home Wi-Fi. The kid can mark a Wi-Fi network unmetered in its settings, and then
they aren't (threat model). The kid's words say "on some Wi-Fi, like another phone's hotspot, they
may not work either", not more.

### Q4. What the app and the kid see

**Confirmed.** Verified on: AOSP; Pixel pending.

- `ConnectivityService.getActiveNetworkForUidInternal`: for a uid blocked on its default network,
  `getActiveNetwork()` returns null; `isNetworkWithCapabilitiesBlocked` decides from the uid's rules
  and the network's meteredness. Its packets on metered networks are dropped by the deny chain. To
  the app it's being offline. Android posts no notice of its own.
- Settings' app page "Mobile data & Wi-Fi" (`AppDataUsage`, `res/xml/app_data_usage.xml`): its
  "Background data" and "Unrestricted data usage" switches are `RestrictedSwitchPreference`s that
  `updatePrefs` disables by admin when
  `RestrictedLockUtilsInternal.checkIfMeteredDataUsageUserControlDisabled` finds the package
  restricted (it asks DevicePolicyManager), with the summary "Disabled by admin"; tapping one shows
  Android's admin dialog (with Belay's short support message, Phase 2).

Belay's consequence: Belay's own screens say which apps are Wi-Fi only and why: Android says
nothing, and the app only seems to lose its connection.

### Q5. What the kid can't undo

**Confirmed.** Verified on: AOSP.

- Data Saver (`setRestrictBackground`) and an app's "Background data" off only add
  `BLOCKED_METERED_REASON_DATA_SAVER` or `…_USER_RESTRICTED` (Q2); neither removes the admin's.
- `NetworkPolicyManagerService.factoryReset` (Settings' reset of mobile network settings) turns off
  data limits and Data Saver and clears the users' background restrictions; not the admin's list.
  Resetting app preferences (`removeUserStateUL`) leaves `mMeteredRestrictedUids` alone: the
  receiver for added and removed users clears it, saying so, "outside removeUserStateUL since that
  can also be called when user resets app preferences".
- The admin's list is the device owner's: Settings has no way to change it.

### Q6. Reading per-app mobile data as device owner

**Confirmed.** Verified on: AOSP; Docs; Emulator (Phase 13 CI: read as device owner, and a day
sent).

- `NetworkStatsAccess.checkAccessLevel`: a device owner (`isDeviceOwnerApp`), a carrier-privileged
  app and the network stack get `Level.DEVICE` ("can access usage for any uid"); usage access
  (`OPSTR_GET_USAGE_STATS`) or `READ_NETWORK_USAGE_HISTORY` gives `DEVICESUMMARY`. So Belay reads
  every app's use as device owner, with or without the usage access the kid can turn off (U4). The
  reference agrees: "Device owner apps and carrier-privileged apps likewise get access to usage
  data for all users on the device… usage by removed users and apps, and usage by the system is
  also included".
- `NetworkStatsManager.createTemplate`: `TYPE_MOBILE` with a null subscriber id is every mobile
  network, metered ones only (`MATCH_MOBILE` with `METERED_YES`); `TYPE_WIFI` with none is all
  Wi-Fi. The reference: a null `subscriberId` "for the mobile network type to receive usage for all
  mobile networks", for apps that can't read it (Belay can't: no `READ_PHONE_STATE`). A template with
  Wi-Fi network keys needs fine location (`enforceTemplatePermissions`): Belay never asks per network.
- `querySummary` (per uid, state, metered and roaming, over the interval) and
  `querySummaryForDevice` (one bucket); `@WorkerThread`, "may take a long time".

### Q7. Buckets, polling and delay

**Confirmed.** Verified on: AOSP.

- `NetworkStatsService.DefaultNetworkStatsSettings`: per-uid stats in 2-hour buckets
  (`getUidConfig`: 2 h, rotated at 15 days, deleted at 90), the device's in 1-hour buckets
  (`getXtConfig`), polled every 30 minutes (`getPollInterval`).
- `NetworkStatsHistory.getValues`: a bucket only partly inside the interval adds its share by time
  (`multiplySafeByRational(bytes, overlap, bucketSpan)`), and the bucket still open counts up to now.
  Buckets start on multiples of their length since the epoch, so in a zone an odd number of hours
  from UTC each day's edge falls inside a uid bucket.
- `NetworkStatsManager` sets `FLAG_POLL_ON_OPEN` by default, and `openSessionInternal` polls before
  answering, except that `isRateLimitedForPoll` skips the poll for a caller that isn't the system
  uid when any such caller opened a session in the last 15 s (`POLL_RATE_LIMIT_MS`).

Belay's consequence: a day's numbers are Android's: at its edges, an hour's worth can be split
between two days by time, and so can today's so far at noon or 6 PM. Belay sends today so far
counted up to noon and up to 6 PM (the seventh security review's M3: never by the hour), and a
day as complete 2.5 hours after it ends, when its last bucket has closed and been polled.

### Q8. Removed apps, the hotspot, Android's own uids

**Confirmed.** Verified on: AOSP.

- `NetworkStatsService`'s `ACTION_UID_REMOVED` receiver polls once more, then
  `NetworkStatsCollection.removeUids` moves the uid's untagged history to `UID_REMOVED`
  (`TrafficStats.UID_REMOVED`, -4; `NetworkStats.Bucket.UID_REMOVED` to apps): a removed app's
  past use stays, as "removed apps", in days read after the removal.
- `getNetworkStatsTethering`: what other devices use through the phone's own hotspot is
  `UID_TETHERING` (`NetworkStats.Bucket.UID_TETHERING`).
- Uids under 10000 are Android's (`Process.FIRST_APPLICATION_UID`), like `system` (1000) and
  `radio` (1001). A shared uid (`getPackagesForUid` gives several packages) is one identity to the
  network rules, so restricting one package restricts them all (Q2). An SDK sandbox uid belongs to
  its app (`Process.getAppUidForSdkSandboxUid` and `isSdkSandboxUid`, public from API 35 by the SDK's
  API database, which lint checks).
- `DownloadThread` accounts a download to the app that asked for it
  (`TrafficStats.setThreadStatsUid`).

Belay's consequence: core's `DataUse` puts Android's own uids, shared uids, other users' uids and
the never-blocked apps in one line, removed apps and the hotspot in lines of their own, and an SDK
sandbox's bytes with its app; `WifiOnly` never restricts a package with a shared uid.

### Q9. What Wi-Fi only doesn't cover

**Partly: to check on the Pixel.** Verified on: AOSP; Docs.

- `DownloadProvider`'s `Helpers.scheduleJob` runs each download as the download manager's own
  job (user-initiated, or a foreground job, while its notification shows), and `DownloadThread`
  takes the job's network (`mSystemFacade.getNetwork(mParams)`): the download manager's, not the
  app's, so a Wi-Fi-only app's download handed to it may use mobile data. It's still accounted to
  the app (Q8).
- App updates are Play's (`com.android.vending`) downloads, under Play's uid.
- Push messages: developer.android.com's [Doze and App Standby](https://developer.android.com/training/monitoring-device-state/doze-standby)
  page (read 2026-11-18): "FCM provides a single, persistent connection to the cloud. All apps
  needing real-time messaging can share this connection." That connection isn't the app's: it's
  Google Play services', one of Android's own parts, which Belay never restricts. So a Wi-Fi-only
  app's pushes, and the notifications they carry, can still arrive on mobile data; whatever the
  app then loads itself waits for Wi-Fi (the second bypass audit's B6).

Belay's consequence: the parent page says the first two, flags a Wi-Fi-only app that used mobile
data on a day after it was added, and suggests making Play Wi-Fi only too, or Play's own download
setting. The threat model says the third: Wi-Fi only quiets an app's own traffic, not its pushes.

---

## Phase 0 results

Fill this in from docs/phase0-checklist.md on the Pixel. Write what you saw, word for
word where Android shows a message. No screenshots, no account names, no serial numbers.

| Step | Check | Result | Model and Android build (Settings > About phone) |
|---|---|---|---|
| 1 | Play Protect prompt during `provision.sh` (exact words, or none) | pending | |
| 1 | `dpm set-device-owner` with the release build: Success? | pending | |
| 2 | Setup checks all ✓; standby bucket "exempted" | pending | |
| 2 | Notice visible; can't swipe it away; can't turn it off after the restart | pending | |
| 2 | Quick Settings > Active apps: Belay without a Stop button | pending | |
| 2 | Settings > Apps > Belay: Force stop, Uninstall, Clear storage greyed out | pending | |
| 2 | What Android itself says about management (Quick Settings footer, Settings) | pending | |
| 2 | After a day: Play Protect warnings about Belay (exact words, or none) | pending | |
| 2 | After a day: still device owner; service running; Background checks pattern overnight | pending | |
| 3 | Adding the parent-owned Google account: any message | pending | |
| 3 | Play install seen: "Installed · <app>", "noticed right away", "from Play Store" | pending | |
| 3 | Raw install source of the Play app (`dumpsys package`) | pending | |
| 3 | Uninstall seen: "Removed · <app>", "noticed right away" | pending | |
| 3 | After restart: Belay back by itself; both changes still listed; "phone started" | pending | |
| 4 | QR provisioning with the same release APK: blocked? (exact words) | pending | |
