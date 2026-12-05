package family.brooker.belay.texts

import android.content.Context
import android.database.ContentObserver
import android.provider.Telephony
import android.util.Log
import family.brooker.belay.Agent
import family.brooker.belay.Trigger
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean

/**
 * What wakes texts' part of a step (Phase 5's texts), while the policy has texts on ([want], after
 * every step): Android's message store changing (a ContentObserver on `content://sms`, `content://mms`
 * and `content://mms-sms`, whose providers tell each change: platform notes T8), Google Messages'
 * archival update (TextsArchivalService), and a step that left texts waiting. Each only asks for a
 * step: changes that come together (a text is written, then marked sent) bring one step, [SETTLE_MS]
 * after the first, through Agent.handle, so steps stay on the agent thread, one at a time. Nothing a
 * change says is read here: the step reads the store past where Belay got to.
 */
object TextsWatcher {
    /** Changes that come within this long of the first bring one step. */
    const val SETTLE_MS = 2_000L

    private val timer = Executors.newSingleThreadScheduledExecutor { r -> Thread(r, "belay-texts") }
    private val due = AtomicBoolean(false)

    @Volatile
    private var observer: ContentObserver? = null

    /** After every step: watch the message store while the policy has texts on. */
    @Synchronized
    fun want(context: Context, on: Boolean) {
        val app = context.applicationContext
        val watching = observer
        if (on && watching == null) {
            val next = object : ContentObserver(null) {
                override fun onChange(selfChange: Boolean) = changed(app)
            }
            try {
                for (uri in listOf(Telephony.Sms.CONTENT_URI, Telephony.Mms.CONTENT_URI, Telephony.MmsSms.CONTENT_URI)) {
                    app.contentResolver.registerContentObserver(uri, true, next)
                }
                observer = next
            } catch (e: RuntimeException) {
                // A phone without the message store (no telephony): the hourly check still reads.
                Log.w(Agent.TAG, "texts: can't watch the message store", e)
                app.contentResolver.unregisterContentObserver(next)
            }
        } else if (!on && watching != null) {
            app.contentResolver.unregisterContentObserver(watching)
            observer = null
        }
    }

    /** Something changed: a step in [SETTLE_MS], unless one is due already. */
    fun changed(context: Context) {
        val app = context.applicationContext
        if (!due.compareAndSet(false, true)) return
        timer.schedule({
            due.set(false)
            Agent.handle(app, Trigger.TEXTS)
        }, SETTLE_MS, TimeUnit.MILLISECONDS)
    }
}
