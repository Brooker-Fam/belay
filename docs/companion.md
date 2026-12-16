# Belay Kids with Family Link

Use the **Belay Kids** preview for requests, replies and a shared family agreement.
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

## What gets shared

Parents see the phone name, last sync, agreement and requests with replies.
The companion doesn't monitor texts, calls, searches, location, installed apps or
screen time. It doesn't enforce rules or read Family Link settings. See
[privacy](privacy.md#belay-kids-companion) for retention.

To disconnect, open the phone on the parent page, expand **What Belay can see**,
confirm deletion and select **Disconnect phone**. This revokes access and deletes
its agreement and messages on the server. Uninstalling the app alone leaves the
server records in place. Family Link stays on.
