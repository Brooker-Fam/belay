package family.brooker.belay.core.texts

import java.time.Instant
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull

class ArchivalCheckTest {
    private val now = Instant.parse("2026-12-05T18:00:00Z").toEpochMilli()
    private val wait = ArchivalCheck.WAIT_MS
    private val on = TextsWork.start(null, smsMax = 100, mmsMax = 10, now = now - HOUR)

    /** One step: [wrote] whether it looked at a text Google Messages wrote; [heard] the latest update in memory. */
    private fun step(state: TextsState, at: Long, wrote: Boolean = false, heard: Long? = null, watching: Boolean = true) =
        ArchivalCheck.next(state, watching, wrote, heard, at)

    @Test
    fun `a text Google Messages wrote with no update is a problem once Belay has waited, and only then`() {
        val seen = step(on, now, wrote = true)
        assertEquals(now, seen.archivalWaitingSince)
        assertNull(ArchivalCheck.problem(seen, now))
        assertEquals(now + wait, ArchivalCheck.dueAt(seen, now), "a step when the wait ends")
        assertNull(ArchivalCheck.problem(seen, now + wait - 1))

        // More texts, still no update: the wait runs from the first.
        val more = step(seen, now + MINUTE, wrote = true)
        assertEquals(now, more.archivalWaitingSince)
        assertEquals(ArchivalCheck.PROBLEM, ArchivalCheck.problem(more, now + wait))
        assertNull(ArchivalCheck.dueAt(more, now + wait), "nothing more to wait for")
        assertEquals(
            "Google Messages hasn't told Belay about a new text, so chats (RCS) may not reach Belay. Texts sent as SMS or MMS are still read.",
            ArchivalCheck.problem(step(more, now + HOUR), now + HOUR),
        )
    }

    @Test
    fun `the first update clears it, and is kept as the latest`() {
        val waiting = step(on, now, wrote = true)
        val late = step(waiting, now + HOUR, heard = now + HOUR - 1)
        assertNull(late.archivalWaitingSince)
        assertNull(ArchivalCheck.problem(late, now + HOUR))
        assertNull(ArchivalCheck.dueAt(late, now + HOUR))
        assertEquals(now + HOUR - 1, late.archivalAt)

        // Before the problem showed, too.
        val soon = step(waiting, now + 10_000, heard = now + 3_000)
        assertNull(soon.archivalWaitingSince)
        assertEquals(now + 3_000, soon.archivalAt)
    }

    @Test
    fun `an update just before Belay saw the text is the text's`() {
        val heard = step(on, now - 30_000, heard = now - 30_000)
        val seen = step(heard, now, wrote = true, heard = now - 30_000)
        assertNull(seen.archivalWaitingSince)
        // After a restart, the update kept in the state still counts.
        assertNull(step(heard, now, wrote = true, heard = null).archivalWaitingSince)
        assertEquals(now - 30_000, step(heard, now, heard = null).archivalAt)
        // One from long before doesn't.
        assertEquals(now + wait + 1, step(heard, now + wait + 1, wrote = true).archivalWaitingSince)
    }

    @Test
    fun `only while Belay could hear, with texts on, reading, and Google Messages the texting app naming Belay`() {
        val waiting = step(on, now, wrote = true)
        val stopped = step(waiting, now + wait, wrote = true, watching = false)
        assertNull(stopped.archivalWaitingSince)
        assertNull(ArchivalCheck.problem(stopped, now + wait))
        assertNull(step(on, now, wrote = true, watching = false).archivalWaitingSince)
        // An update still counts as heard.
        assertEquals(now, step(on, now, heard = now, watching = false).archivalAt)
    }

    @Test
    fun `nothing new written or heard, nothing changes`() {
        assertEquals(on, step(on, now))
        val waiting = step(on, now, wrote = true, heard = now - wait - 1)
        assertEquals(now, waiting.archivalWaitingSince)
        assertEquals(waiting, step(waiting, now + MINUTE))
        assertEquals(waiting, step(waiting, now + MINUTE, wrote = true, heard = now - wait - 1))
        val heard = step(on, now, heard = now)
        assertEquals(heard, step(heard, now + MINUTE, heard = now))
    }

    @Test
    fun `a clock set back neither shows the problem early nor loses the latest update`() {
        val waiting = step(on, now, wrote = true)
        assertNull(ArchivalCheck.problem(waiting, now - HOUR))
        assertEquals(now, step(on, now - HOUR, heard = now).let { step(it, now - HOUR, heard = now - HOUR) }.archivalAt)
    }

    private companion object {
        const val MINUTE = 60_000L
        const val HOUR = 60 * MINUTE
    }
}
