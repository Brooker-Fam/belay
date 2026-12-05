package family.brooker.belay.texts

import android.Manifest
import android.content.Context
import android.content.pm.PackageManager
import android.util.Log
import family.brooker.belay.Agent
import family.brooker.belay.DebugTools
import family.brooker.belay.calls.AndroidCalls
import family.brooker.belay.core.WirePolicy
import family.brooker.belay.core.calls.CallContacts
import family.brooker.belay.core.texts.ArchivalCheck
import family.brooker.belay.core.texts.TextsState
import family.brooker.belay.core.texts.TextsWork
import family.brooker.belay.core.texts.WireTextsStatus
import family.brooker.belay.core.texts.WireTextsVia
import family.brooker.belay.store.AgentStore
import java.time.ZoneId
import java.util.UUID

/**
 * Phase 5's texts on the phone, Option A (docs/protocol.md, "Texts rules"; platform notes T8), in
 * every enforcement step, on the agent thread, with core's TextsWork deciding:
 *
 * - Texts on (the policy's `texts`): Belay's archival service enabled, then, as device owner with
 *   Google Messages installed, Google Messages' configuration naming Belay its archival app
 *   (TextsArchival), so that the chats it handles reach Android's message store too, if Google
 *   Messages takes the setting (untested on a real phone: platform notes T8). READ_SMS is granted by
 *   policy (DeviceOwnerSetup). Then Belay reads the store past where it got to (TextsReader), starting
 *   after the newest message the first time, so nothing from before texts went on is read; TextsWork
 *   says what's counted, what the parents hear, the kid's lines of "What Belay told your parent", and
 *   whether the kid sees 988's card. Without Google Messages, or with another texting app, Belay still
 *   reads the texts sent as SMS or MMS, and says so in `enforcement.texts`; and core's ArchivalCheck
 *   says so when Google Messages writes texts Belay counts but sends no update for them.
 * - Texts off: Google Messages' configuration no longer names Belay, the archival service is disabled,
 *   and what Belay kept about texts (where it got to, the week's counts) goes with every unsent count
 *   and alert; READ_SMS is denied by policy last (the agent step: Android then restarts Belay).
 *
 * Idempotent: a step with nothing new reads nothing new and stores nothing.
 */
class TextsStep(context: Context, private val store: AgentStore) {
    private val app = context.applicationContext

    class Done(
        /** Null: nothing to store. */
        val write: AgentStore.TextsWrite?,
        /** Texts' state after the step (null: texts are off). */
        val state: TextsState?,
        val report: WireTextsStatus?,
        /** Show 988's card's notification now. */
        val card988: Boolean,
        /** More messages wait than one step takes: another step soon. */
        val more: Boolean,
        /** When a step should look again for ArchivalCheck (the policy timer), or null. */
        val checkAt: Long? = null,
    )

    fun run(policy: WirePolicy, owner: Boolean, now: Long): Done {
        val texts = policy.texts
        val stored = store.textsState()
        // A debug build's archival test names Belay with its own service (ArchivalTest): Belay's waits.
        val testing = DebugTools.archivalTestOn(app)
        if (texts == null) return off(stored, owner, testing)

        // The service first: Google Messages names Belay only once it's there (T8).
        TextsArchival.components(app, on = !testing)
        val googleMessages = TextsArchival.installed(app)
        val named = if (owner && googleMessages) TextsArchival.name(app, on = true) else null
        val problems = mutableListOf<String>()
        if (texts.via == WireTextsVia.SMS_APP) problems += SMS_APP_NOT_BUILT
        // What keeps chats from reaching Belay through Google Messages' archival, if anything.
        val notArchival = when {
            !googleMessages -> "Google Messages isn't installed, so Belay reads only texts sent as SMS or MMS, not chats."
            !owner -> "Belay isn't the device owner, so it can't be Google Messages' archival app: it reads only texts sent as SMS or MMS, not chats."
            named != null -> "$named, so Belay isn't Google Messages' archival app: it reads only texts sent as SMS or MMS, not chats."
            !TextsArchival.isTextingApp(app) -> "Google Messages isn't the texting app, so Belay reads only texts sent as SMS or MMS, not chats."
            else -> null
        }
        notArchival?.let { problems += it }

        var state = stored ?: TextsState()
        var outcome: TextsWork.Outcome? = null
        val reading = if (app.checkSelfPermission(Manifest.permission.READ_SMS) != PackageManager.PERMISSION_GRANTED) {
            problems += "Belay doesn't have permission to read texts" + if (owner) "." else ": it isn't the device owner."
            false
        } else {
            try {
                val reader = TextsReader(app)
                if (!state.started) {
                    val (sms, mms) = reader.newest()
                    state = TextsWork.start(state, sms, mms, now)
                    Log.i(Agent.TAG, "texts: on, so Belay reads texts from now on, never the ones before")
                }
                val looked = TextsWork.look(
                    state = state,
                    rows = reader.rows(state, TextsWork.MAX_ROWS),
                    texts = texts,
                    contacts = CallContacts.of(policy),
                    privateNumbers = CallContacts.private(policy),
                    android = AndroidCalls.emergencyNumbers(app),
                    now = now,
                    zone = ZoneId.systemDefault(),
                    newId = { UUID.randomUUID().toString() },
                    read = reader::body,
                )
                outcome = looked
                state = looked.state
                // Totals only: never a number, a name or a word in Belay's log.
                if (looked.stats.isNotEmpty() || looked.alerts.isNotEmpty()) {
                    Log.i(Agent.TAG, "texts: ${looked.stats.size} counts changed, ${looked.alerts.size} alerts")
                }
                true
            } catch (e: RuntimeException) {
                // Nothing is stored but the report: the same texts are read at the next step.
                Log.w(Agent.TAG, "texts: the message store couldn't be read", e)
                problems += "Belay couldn't read the phone's texts (${e.javaClass.simpleName})."
                outcome = null
                state = stored ?: TextsState()
                false
            }
        }
        // Silence is a signal: Google Messages, the texting app and told to name Belay, wrote texts Belay
        // counted and sent no update for them (core's ArchivalCheck). Not while a debug build's archival
        // test has the updates.
        val waited = state.archivalWaitingSince
        state = ArchivalCheck.next(
            state = state,
            watching = reading && notArchival == null && !testing,
            wrote = outcome?.creators?.contains(TextsArchival.GOOGLE_MESSAGES) == true,
            heardAt = TextsWatcher.heardAt,
            now = now,
        )
        // Only when a wait starts, which only a text Belay counts does: an update that ends one may be
        // for a text Belay never reads (988's), so its time stays out of Belay's log.
        if (waited == null && state.archivalWaitingSince != null) {
            Log.i(Agent.TAG, "texts: Google Messages wrote a text: waiting for its archival update")
        }
        ArchivalCheck.problem(state, now)?.let { problems += it }
        val report = WireTextsStatus(reading = reading, via = WireTextsVia.ARCHIVAL, problem = problems.takeIf { it.isNotEmpty() }?.joinToString(" "))
        val next = state.copy(report = report)
        val stats = outcome?.stats.orEmpty()
        val alerts = outcome?.alerts.orEmpty()
        val write = if (next != stored || stats.isNotEmpty() || alerts.isNotEmpty()) {
            AgentStore.TextsWrite(next, stats, alerts, outcome?.told.orEmpty())
        } else {
            null
        }
        // Another step only when this one got somewhere, so a store that lists what TextsWork can't take never loops.
        val more = outcome?.more == true && outcome.state != stored
        return Done(write, next, report, card988 = outcome?.card988 == true, more = more, checkAt = ArchivalCheck.dueAt(state, now))
    }

    /**
     * Texts are off: Belay's archival service is disabled, Google Messages no longer names Belay (unless a
     * debug build's archival test names it), and what Belay kept about texts goes, unsent counts and
     * alerts too. A 988 card still up goes with it.
     */
    private fun off(stored: TextsState?, owner: Boolean, testing: Boolean): Done {
        TextsArchival.components(app, on = false)
        if (owner && !testing) TextsArchival.name(app, on = false)
        val unsent = store.pendingTextsCount() > 0
        if (stored == null && !unsent) return Done(null, null, null, card988 = false, more = false)
        Log.i(Agent.TAG, "texts: off, so Belay stops reading texts and deletes what it kept about them")
        TextsNotice.cancel(app)
        return Done(AgentStore.TextsWrite(null, dropUnsent = true), null, null, card988 = false, more = false)
    }

    private companion object {
        const val SMS_APP_NOT_BUILT = "Belay can't be the texting app yet, so it reads texts the way it does with Google Messages."
    }
}
