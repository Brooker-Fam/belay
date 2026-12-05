package family.brooker.belay.texts

import android.app.Service
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.IBinder
import android.util.Log
import androidx.core.app.NotificationCompat
import androidx.core.app.ServiceCompat
import family.brooker.belay.Agent
import family.brooker.belay.R
import family.brooker.belay.service.ManagedNotice

/**
 * Phase 5's texts: the archival service Google Messages' docs describe for its archival app
 * (docs/platform-notes.md T8): exported, a short foreground service, protected by WRITE_SMS, for
 * GOOGLE_MESSAGES_ARCHIVAL_UPDATE. Disabled in the manifest; enabled only while the policy has texts
 * on (TextsArchival.components).
 *
 * WRITE_SMS keeps no app out (any app that asks for it holds it, T8), and a start can't show who sent
 * it, so a start is only a hint: Belay reads nothing it's given (not the extras, not the message's
 * URI) and only runs a step soon (TextsWatcher.heard), which reads Android's message store past
 * where Belay got to, as it would anyway. Any app starting it again and again only brings steps,
 * at most one every few seconds. That an update came at all is kept, as a time: core's ArchivalCheck
 * reports Google Messages writing texts and sending none (so an app sending them could keep that
 * quiet: the threat model).
 */
class TextsArchivalService : Service() {
    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        // First, within Android's few seconds: Google Messages starts it as a foreground service. The
        // notice is deferred, so it shows only if the service were still running seconds later.
        try {
            ManagedNotice.ensureChannel(this)
            val notice = NotificationCompat.Builder(this, ManagedNotice.CHANNEL_ID)
                .setSmallIcon(R.drawable.ic_notification)
                .setContentTitle(getString(R.string.notice_title))
                .setContentText(getString(R.string.texts_checking))
                .setCategory(NotificationCompat.CATEGORY_SERVICE)
                .setSilent(true)
                .setForegroundServiceBehavior(NotificationCompat.FOREGROUND_SERVICE_DEFERRED)
                .build()
            val type = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) ServiceInfo.FOREGROUND_SERVICE_TYPE_SHORT_SERVICE else 0
            ServiceCompat.startForeground(this, NOTICE_ID, notice, type)
        } catch (e: RuntimeException) {
            Log.w(Agent.TAG, "texts: the archival service didn't start in the foreground", e)
        }
        TextsWatcher.heard(this, TextsWatcher.How.SERVICE)
        stopSelf(startId)
        return START_NOT_STICKY
    }

    /** A short service's time is up (it never lasts that long): it stops, or Android calls it not responding. */
    override fun onTimeout(startId: Int) {
        stopSelf(startId)
    }

    companion object {
        /** Its own notification id: the managed notice (1) stays when this service stops. */
        const val NOTICE_ID = 10
    }
}

/**
 * The same update as a broadcast, since the docs also call it "an explicit broadcast": protected by
 * WRITE_SMS like the service, enabled and disabled with it, and only a hint the same way.
 */
class TextsArchivalReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        TextsWatcher.heard(context, TextsWatcher.How.BROADCAST)
    }
}
