package family.brooker.belay.companion

import android.Manifest
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build

internal class TextNotice(private val context: Context) {
    private val manager = context.getSystemService(NotificationManager::class.java)

    private fun allowed(permission: String) = context.checkSelfPermission(permission) == PackageManager.PERMISSION_GRANTED

    fun available(): Boolean {
        if (!allowed(Manifest.permission.READ_SMS)) return false
        if (Build.VERSION.SDK_INT >= 33 && !allowed(Manifest.permission.POST_NOTIFICATIONS)) return false
        return manager.areNotificationsEnabled() && manager.getNotificationChannel(CHANNEL)?.importance != NotificationManager.IMPORTANCE_NONE
    }

    fun show(): Boolean {
        if (!available()) return false
        val name = context.getString(R.string.text_notice_channel)
        manager.createNotificationChannel(NotificationChannel(CHANNEL, name, NotificationManager.IMPORTANCE_LOW))
        val open = PendingIntent.getActivity(context, 0, Intent(context, MainActivity::class.java), PendingIntent.FLAG_IMMUTABLE)
        val notification = Notification.Builder(context, CHANNEL)
            .setSmallIcon(R.drawable.ic_notification)
            .setContentTitle(context.getString(R.string.text_notice_title))
            .setContentText(context.getString(R.string.text_notice_body))
            .setContentIntent(open)
            .setVisibility(Notification.VISIBILITY_PRIVATE)
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .build()
        return try {
            manager.notify(ID, notification)
            true
        } catch (_: SecurityException) {
            false
        }
    }

    fun hide() = manager.cancel(ID)

    private companion object {
        const val CHANNEL = "text_alerts"
        const val ID = 24
    }
}
