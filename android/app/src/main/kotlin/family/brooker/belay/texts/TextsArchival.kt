package family.brooker.belay.texts

import android.app.admin.DevicePolicyManager
import android.content.ComponentName
import android.content.Context
import android.content.pm.PackageManager
import android.os.Bundle
import android.provider.Telephony
import android.util.Log
import family.brooker.belay.Agent
import family.brooker.belay.DeviceOwnerSetup

/**
 * Phase 5's texts, Option A: Belay as Google Messages' archival app (docs/platform-notes.md T8;
 * developer.android.com/work/dpc/rcs-messages-archival). While the policy has texts on, Google
 * Messages' managed configuration names Belay (`messages_archival`, keeping any other key), so that
 * Google Messages writes the messages it handles, chats (RCS) too, to Android's message store, where
 * Belay reads them, as its docs say; whether it does for a device owner set up over adb is untested
 * on a real phone (T8), and core's ArchivalCheck reports it when Google Messages writes texts and
 * sends no update. Belay's archival service and receiver are enabled for its updates. With texts off,
 * the configuration no longer names Belay (through setApplicationRestrictions, so Android's archival
 * tracker hears of it), and they're disabled. Each call changes something only when it differs.
 *
 * A debug build's archival test (ArchivalTest, the Pixel test) names Belay the same way, with a service
 * of its own: Belay's stays disabled while the test is on, so Google Messages' updates go to one.
 */
object TextsArchival {
    const val GOOGLE_MESSAGES = "com.google.android.apps.messaging"
    const val KEY = "messages_archival"
    const val ACTION = "GOOGLE_MESSAGES_ARCHIVAL_UPDATE"

    fun installed(context: Context): Boolean = try {
        context.packageManager.getPackageInfo(GOOGLE_MESSAGES, 0)
        true
    } catch (e: PackageManager.NameNotFoundException) {
        false
    }

    /** Whether Google Messages is the phone's texting app (the SMS role). */
    fun isTextingApp(context: Context): Boolean = Telephony.Sms.getDefaultSmsPackage(context) == GOOGLE_MESSAGES

    /**
     * Google Messages' configuration names Belay ([on]), or doesn't, keeping any other key. Device owner
     * only. Taking it back removes the key only while it names Belay. Returns a problem, or null.
     */
    fun name(context: Context, on: Boolean): String? {
        val dpm = context.getSystemService(DevicePolicyManager::class.java)
        val pkg = context.packageName
        if (!dpm.isDeviceOwnerApp(pkg)) return "Belay isn't the device owner"
        return try {
            val admin = DeviceOwnerSetup.admin(context)
            val config = Bundle(dpm.getApplicationRestrictions(admin, GOOGLE_MESSAGES))
            val named = config.getString(KEY) == pkg
            if (named == on) return null
            if (on) config.putString(KEY, pkg) else config.remove(KEY)
            dpm.setApplicationRestrictions(admin, GOOGLE_MESSAGES, config)
            Log.i(Agent.TAG, "texts: Google Messages' configuration " + if (on) "names Belay its archival app" else "no longer names Belay")
            null
        } catch (e: RuntimeException) {
            Log.w(Agent.TAG, "texts: Google Messages' configuration refused", e)
            "Android refused Google Messages' configuration (${e.javaClass.simpleName})"
        }
    }

    /** Whether Google Messages' configuration names Belay now; null when Belay can't tell (not device owner). */
    fun named(context: Context): Boolean? {
        val dpm = context.getSystemService(DevicePolicyManager::class.java)
        if (!dpm.isDeviceOwnerApp(context.packageName)) return null
        return try {
            dpm.getApplicationRestrictions(DeviceOwnerSetup.admin(context), GOOGLE_MESSAGES).getString(KEY) == context.packageName
        } catch (e: RuntimeException) {
            null
        }
    }

    /** Belay's archival service and receiver: enabled when [on], as the manifest has them (disabled) otherwise. */
    fun components(context: Context, on: Boolean) {
        val pm = context.packageManager
        val wanted = if (on) PackageManager.COMPONENT_ENABLED_STATE_ENABLED else PackageManager.COMPONENT_ENABLED_STATE_DEFAULT
        for (component in components(context)) {
            if (pm.getComponentEnabledSetting(component) != wanted) pm.setComponentEnabledSetting(component, wanted, PackageManager.DONT_KILL_APP)
        }
    }

    /** Whether they're enabled now. */
    fun componentsOn(context: Context): Boolean =
        components(context).all { context.packageManager.getComponentEnabledSetting(it) == PackageManager.COMPONENT_ENABLED_STATE_ENABLED }

    private fun components(context: Context) = listOf(
        ComponentName(context, TextsArchivalService::class.java),
        ComponentName(context, TextsArchivalReceiver::class.java),
    )
}
