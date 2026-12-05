package family.brooker.belay.texts

import android.content.Context
import android.database.ContentObserver
import android.provider.Telephony
import android.util.Log
import family.brooker.belay.Agent
import family.brooker.belay.BuildConfig
import family.brooker.belay.Trigger
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicInteger

/**
 * What wakes texts' part of a step (Phase 5's texts), while the policy has texts on ([want], after
 * every step): Android's message store changing (a ContentObserver on `content://sms`, `content://mms`
 * and `content://mms-sms`, whose providers tell each change: platform notes T8), Google Messages'
 * archival update (TextsArchivalService), and a step that left texts waiting. Each only asks for a
 * step: changes that come together (a text is written, then marked sent) bring one step, [SETTLE_MS]
 * after the first, through Agent.handle, so steps stay on the agent thread, one at a time. Nothing a
 * change says is read here: the step reads the store past where Belay got to. An archival update is
 * also kept as when it came ([heardAt]), for core's ArchivalCheck, which notices when Google Messages
 * writes texts and sends none.
 */
object TextsWatcher {
    /** Changes that come within this long of the first bring one step. */
    const val SETTLE_MS = 2_000L

    /** How many archival updates' times debug builds keep. */
    const val RECENT = 10

    private val timer = Executors.newSingleThreadScheduledExecutor { r -> Thread(r, "belay-texts") }
    private val due = AtomicBoolean(false)

    /** How an archival update came. */
    enum class How { SERVICE, BROADCAST }

    /** When the latest archival update came, by the phone's clock; null since Belay's process started (the step keeps it). */
    @Volatile
    var heardAt: Long? = null
        private set
    private val services = AtomicInteger()
    private val broadcasts = AtomicInteger()

    /** Archival updates since Belay's process started, by how they came: debug builds' state dump shows them. */
    fun updates(): Map<How, Int> = mapOf(How.SERVICE to services.get(), How.BROADCAST to broadcasts.get())

    /** Debug builds only: when the latest [RECENT] updates came, for the emulator test (platform notes T8). */
    private val recent = ArrayDeque<Long>()

    /** When the latest [RECENT] archival updates came, oldest first: debug builds only, empty in release builds. */
    fun recent(): List<Long> = synchronized(recent) { recent.toList() }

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

    /**
     * An archival update came ([how]): from Google Messages, or from any app that holds WRITE_SMS (T8),
     * so it's kept only as a time and a count, and asks for a step like any change. Nothing goes in
     * Belay's log: Google Messages' docs say it sends one for every message, so for texts Belay never
     * reads too (988's), and a line at that time with no counts after it would hint at one.
     */
    fun heard(context: Context, how: How) {
        val now = System.currentTimeMillis()
        heardAt = now
        (if (how == How.SERVICE) services else broadcasts).incrementAndGet()
        if (BuildConfig.DEBUG) {
            synchronized(recent) {
                recent.addLast(now)
                while (recent.size > RECENT) recent.removeFirst()
            }
        }
        changed(context)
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
