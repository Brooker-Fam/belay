package family.brooker.belay.texts

import android.Manifest
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.telecom.TelecomManager
import android.util.Log
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import family.brooker.belay.Agent
import family.brooker.belay.R
import family.brooker.belay.ui.NUMBER_988
import family.brooker.belay.ui.Screen
import family.brooker.belay.ui.Screens

/**
 * Phase 5's texts: 988's card as a notification, the moment a text the kid sends talks about hurting
 * themselves (core's TextsWork, at most once an hour), whatever the family chose about telling a
 * parent: it never waits for one. It opens Belay's Home, where the card shows for a day, with 988 to
 * call or text. Its words never quote the text.
 */
object TextsNotice {
    const val CHANNEL_ID = "texts"
    private const val CARD_988_ID = 11

    fun ensureChannel(context: Context) {
        val channel = NotificationChannel(
            CHANNEL_ID,
            context.getString(R.string.texts_channel_name),
            NotificationManager.IMPORTANCE_DEFAULT,
        ).apply { description = context.getString(R.string.texts_channel_description) }
        context.getSystemService(NotificationManager::class.java).createNotificationChannel(channel)
    }

    fun show988(context: Context) {
        if (context.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) return
        ensureChannel(context)
        val open = PendingIntent.getActivity(
            context,
            CARD_988_ID,
            Screens.open(context, Screen.HOME),
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
        )
        // The default dialer with 988 filled in; the kid taps Call (Emergency.kt does the same).
        val dialer = runCatching { context.getSystemService(TelecomManager::class.java)?.defaultDialerPackage }.getOrNull()
        val dial = Intent(Intent.ACTION_DIAL, Uri.fromParts("tel", NUMBER_988, null)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        val call = PendingIntent.getActivity(
            context,
            CARD_988_ID + 1,
            if (dialer != null) dial.setPackage(dialer) else dial,
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
        )
        val text = context.getString(R.string.texts_988_notice)
        val notice = NotificationCompat.Builder(context, CHANNEL_ID)
            .setSmallIcon(R.drawable.ic_notification)
            .setContentTitle(context.getString(R.string.texts_988_title))
            .setContentText(text)
            .setStyle(NotificationCompat.BigTextStyle().bigText(text))
            .setContentIntent(open)
            .addAction(0, context.getString(R.string.emergency_call_988), call)
            .setAutoCancel(true)
            // On a lock screen set to hide private notifications' words, only that Belay has one.
            .setVisibility(NotificationCompat.VISIBILITY_PRIVATE)
            .build()
        try {
            NotificationManagerCompat.from(context).notify(CARD_988_ID, notice)
        } catch (e: SecurityException) {
            Log.w(Agent.TAG, "texts: 988's notice not shown", e)
        }
    }

    /** Texts went off: a 988 notice still up goes (the card goes with what Belay kept). */
    fun cancel(context: Context) = NotificationManagerCompat.from(context).cancel(CARD_988_ID)
}
