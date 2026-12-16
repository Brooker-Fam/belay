# The Pixel

Belay targets a Pixel on Android 17 that still gets Google's updates. Before your kid has
it, [pixel-day.md](pixel-day.md) runs every Pixel checklist on it, in order, from a
factory-fresh phone.

## Choosing one

- **Years of Google updates left.** Google updates the Pixel 8 and later for 7 years from the
  month the Google Store in the US first sold them: a Pixel 9 until August 2031, a Pixel 10
  until August 2032, a Pixel 11 until August 2033. Check the model's end date before you buy
  ([Google's page](https://support.google.com/pixelphone/answer/4457705), and
  [each model's month](https://support.google.com/pixelphone/answer/15738422)).
- **The seller must remove their Google account** before handing it over, and ideally
  factory reset it in front of you. Otherwise factory reset protection asks for their
  account after any reset, and the phone is useless.
- **Not carrier-locked and not finance-locked.** A phone still being paid off can be
  locked by the carrier or lender later. Check the IMEI with the carrier, and ask whether
  it was bought outright. On a Pixel, Settings > System > Developer options > "OEM
  unlocking" greyed out usually means a carrier lock (Belay doesn't need it unlocked;
  Phase 2 keeps it off).
- It boots, updates to the current Android 17, and the battery holds a charge.

## The phone line

Activate the line (SIM or eSIM) **before Phase 2**: once a parent turns on the eSIM lock, no eSIM
can be added, the phone's own included. A physical SIM swap isn't blocked; Belay reports it.
When you factory reset, keep the eSIM: don't tick the option to erase eSIMs.

## Setting it up

**Before you reset the phone**, decide which account you need in Google Play. If your kid
needs their own Play library or Family Link approvals, keep Family Link and use
[Google's setup](https://support.google.com/families/answer/7158477?hl=en). Follow the
[Belay Kids preview guide](companion.md) and skip the steps below.
[Why sign-in can get stuck](#which-google-account).

For **fully managed phones without Family Link** only

1. Factory reset: Settings > System > Reset options > Erase all data.
2. Setup wizard: Wi-Fi, **skip the Google account**, screen lock as you like.
3. USB debugging on (Settings > About phone > tap Build number 7 times; Settings > System >
   Developer options > USB debugging).
4. On the parent page, Add a phone: name it and make an enrollment code (it works once,
   for 30 minutes).
5. `android/scripts/build-release.sh`, then
   `android/scripts/provision.sh --server https://belay.example.org --code <code>`
   ([phase0-checklist.md](phase0-checklist.md) step 1 walks through provisioning). The
   phone must be online at the end, when it connects to the server. Without `--server`,
   connect it later from Belay's own screen: scan the QR code on the Add a phone page, or
   type the server and the code.
6. **Add the parent-owned Google account** for the Play Store: Settings > Passwords &
   accounts > Add account > Google.
7. Check the parent page: the phone shows as OK, with its apps listed as new to review.

### Which Google account

Signing in to Google Play with a Family Link account can start supervision setup for the phone.
On a Pixel 7a running Android 17 with Belay already managing it, tapping **Allow** returned to
**Setting up supervision** every time ([what we observed](platform-notes.md#a1-family-link-child-account-next-to-a-device-owner)).

**If you're in that loop**, press Back. If a dialog asks **Quit device setup?** and says you'll
need to sign in again, confirm you want to quit Google sign-in. If you're already back at
sign-in, you're out of the loop. Leave your kid's account supervised. You can keep testing
Belay with Play signed out.

The [Belay Kids companion](companion.md) leaves Family Link in charge. Adding it
to a phone that Belay already manages won't undo the existing management.

For a fully managed phone without Family Link, the plan is a separate Google account you own just for this phone.
We haven't verified that setup on a Pixel yet. Your main account would put your mail,
photos, contacts and passwords on the phone. A separate account has its own Play library
and doesn't inherit your kid's Family Link approvals.

With the accounts lock on, no other account can be added, and with this account listed on the
phone's page (hardening's "Play Store: the parent-owned Google accounts Play may use"), Play's `allowed_accounts`
keeps Play to it. Review [Play content restrictions and purchase verification](guide.md#play-with-the-parent-owned-account)
before handing over the phone. Belay doesn't set them.

## Returning the phone to normal

- **Release build:** factory reset from Settings (Settings > System > Reset options > Erase
  all data). That's the only way: Android has no other way to remove a release device
  owner. If a parent turned on "Lock factory reset", turn it off first on the phone's page
  (maintenance mode lifts only the debugging lock, not this one).
- **Debug build:** `android/scripts/unprovision.sh`, no reset needed. It stops the texts test
  first, if it's on, so Google Messages' archival setting and the app-op that came with it don't
  outlive Belay ([phase5-checklist.md](phase5-checklist.md), section 12; platform notes T8). If
  the stop gets no answer, it asks the test how it is, and goes on only if the test says it's off
  (or nothing answers that either: a debug build from before the test has no test).
- **Reset from Settings, not from recovery mode,** while the parent account is on the
  phone: a recovery reset triggers factory reset protection and asks for that account.
