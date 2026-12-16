# Belay Kids with Family Link

Use the **Belay Kids** preview for requests, replies, a family agreement and optional text alerts.
Keep the child's existing Google account, supervision and Google Play. Skip the factory reset,
device owner setup and managed enrollment code. The preview needs Android 12 or newer.

## Install the preview

This is a separate test app. It isn't published on Google Play. Use a trusted build
of `companion-debug.apk` for testing. If supervision blocks installation, leave the
controls in place. The preview hasn't been verified on a supervised Pixel yet.

Developers can build it from this checkout with the [Android prerequisites](../README.md)
and install on an already authorized test device.

```sh
cd android
./gradlew :companion:assembleDebug
adb -s <serial> install -r companion/build/outputs/apk/debug/companion-debug.apk
```

Use the same signing key for updates. The package is `family.brooker.belay.companion`.
Installing it doesn't remove or convert a fully managed installation. If Belay already
manages this phone, read [which Google account](pixel.md#which-google-account) first.

## Pair and try it

1. On the parent page open **Add a phone → Pair Belay Kids**. Name the phone and choose
   **Get pairing code**. The eight characters work once for 30 minutes.
2. In Belay Kids enter the code and tap **Connect**. For a self-hosted family choose
   **Use another server** first and enter its HTTPS address.
3. Tap **Ask my parent → Can we talk?** and send. On the parent page open **Requests**
   and reply. Open Belay Kids again or tap **Refresh** to see the reply.
4. On the parent page open the phone, edit the suggested family agreement and select
   **Save and share**. The child can read it and send feedback. If chat is available,
   **Draft with Belay chat** opens a draft prompt for the parent to review.
5. Try **Open Google Play**. Request downloads in Google Play and handle
   [approvals in Family Link](https://support.google.com/families/answer/7039872?hl=en).
   Belay replies don't approve downloads or adjust bedtime. Set limits in Family Link.

**Help can be delayed.** A parent can enable browser notifications in Settings. An
offline draft needs a retry. For immediate help, use **Open Phone** to call someone
you trust. This preview doesn't place a call or share location.

## Text alerts

1. Update Belay Kids to 0.2.0 or later. On the parent page open the paired phone
   and select **Set up text alerts**. This invites your child to review the feature.
2. Open Belay Kids together. Tap **Refresh**, then **Review text alerts**. Read
   what goes to the parent. If your child agrees, tap **Start text alerts** and
   grant both notifications and SMS access. If Android blocks access, keep Family
   Link on. The companion doesn't need to become the default texting app.
3. Look for the ongoing notification and **Active at last check** on the parent
   page. The phone checks on sync and requests periodic work every 15 minutes.
   Android can delay it. A phone that hasn't checked in an hour shows **Check overdue**.
4. For a supervised test, use only invented messages between consenting testers.
   Check the transport in Google Messages. A regular SMS saying “free robux” should
   trigger a possible scam after sync. A routine message should produce no alert.
   Test both directions, text-only MMS and RCS separately. An SMS fallback doesn't
   demonstrate RCS coverage.
5. **Stop alerts** on the phone stops scanning locally and discards unsent alerts.
   To clear the saved alerts, use **Turn off text alerts** on the parent page.
   Re-enabling from the parent page requires a new choice on the phone.

The phone checks accessible new SMS and MMS text against built-in phrase rules.
It skips old messages, short codes, 911, 988 and recognized emergency numbers.
A risk can be flagged in error or missed. It does not analyze pictures or read
TextNow's app inbox. RCS chats may be missing, including encrypted conversations.
There is no guaranteed alert delivery. For urgent concerns contact your child directly.

## What gets shared

Parents see the phone name, last sync, agreement and requests with replies.
Optional text alerts report status, possible risks, direction and time. Names,
message bodies and numbers stay on the phone. The companion doesn't monitor calls,
searches, location, installed apps or screen time. It doesn't enforce rules
or read Family Link settings. See
[privacy](privacy.md#belay-kids-companion) for retention.

To disconnect, open the phone on the parent page, expand **What Belay can see**,
confirm deletion and select **Disconnect phone**. This revokes access and deletes
its agreement, messages and text alerts on the server. Uninstalling the app alone leaves the
server records in place. Family Link stays on.
