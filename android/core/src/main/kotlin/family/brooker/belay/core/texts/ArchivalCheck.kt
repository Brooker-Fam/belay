package family.brooker.belay.core.texts

/**
 * Whether Google Messages tells Belay about the texts it writes (CLAUDE.md principle 6, silence is a
 * signal; docs/platform-notes.md T8). Google Messages' docs say that, once a device owner names an
 * app its archival app, it writes every message to Android's message store, SMS and MMS as well as
 * chats (RCS), and tells that app with an update. Texts sent as SMS or MMS are in the store whatever
 * Google Messages does, so Belay reads them anyway; chats reach the store only through archival. So
 * when Google Messages writes texts Belay counts, and no update comes within [WAIT_MS] of the first,
 * Google Messages likely hasn't taken the setting, and Belay says so ([PROBLEM], in
 * `enforcement.texts.problem`) until the next update.
 *
 * What counts as a text Google Messages wrote: one TextsWork looked at (never one with 988, a private
 * number or anyone else Belay never reads, so the problem can't hint at one; never one from before
 * texts went on) whose row in the store names Google Messages as its `creator` (Android's provider
 * sets that to whichever app wrote the row: platform notes T8). An update is anything that started
 * Belay's archival service or reached its receiver: any app can send one, and Android doesn't say
 * which did (T8), so an app the parents allowed could keep this problem quiet. It can't make the
 * problem appear: no other app can write a row as Google Messages (only Android itself could).
 *
 * Pure, and idempotent: a step with nothing new heard or written changes nothing.
 */
object ArchivalCheck {
    /**
     * How long Belay waits for an update after a text Google Messages wrote, and how long an update
     * counts for a text either side of it (Google Messages may tell Belay just before Belay sees the
     * row). Updates come within seconds; a few minutes keeps a slow one from being reported.
     */
    const val WAIT_MS = 5L * 60 * 1000

    const val PROBLEM =
        "Google Messages hasn't told Belay about a new text, so chats (RCS) may not reach Belay. Texts sent as SMS or MMS are still read."

    /**
     * Texts' state after a step: [heardAt] (the latest update since Belay's process started, or null)
     * kept as the latest one heard; and the wait for an update started at [now], if this step looked at
     * a text Google Messages wrote ([wrote]) with no update within [WAIT_MS] before, ended by an update
     * since, or dropped when [watching] is false: texts off, Belay not reading the store, Google
     * Messages not installed or not the texting app, or Belay not named its archival app (each a
     * problem of its own).
     */
    fun next(state: TextsState, watching: Boolean, wrote: Boolean, heardAt: Long?, now: Long): TextsState {
        val heard = listOfNotNull(state.archivalAt, heardAt).maxOrNull()
        val waiting = state.archivalWaitingSince
        val since = when {
            !watching -> null
            waiting != null -> waiting.takeUnless { heardAround(heard, it) }
            wrote && !heardAround(heard, now) -> now
            else -> null
        }
        return state.copy(archivalAt = heard, archivalWaitingSince = since)
    }

    /** [PROBLEM] once Belay has waited [WAIT_MS] for an update; else null. */
    fun problem(state: TextsState, now: Long): String? =
        state.archivalWaitingSince?.takeIf { now - it >= WAIT_MS }?.let { PROBLEM }

    /** When a step should look again, so the problem shows on time: when the wait ends, if it hasn't. */
    fun dueAt(state: TextsState, now: Long): Long? =
        state.archivalWaitingSince?.plus(WAIT_MS)?.takeIf { it > now }

    /** An update at [heard] tells of a text Belay saw at [at]: one after it, or up to [WAIT_MS] before. */
    private fun heardAround(heard: Long?, at: Long): Boolean = heard != null && heard >= at - WAIT_MS
}
