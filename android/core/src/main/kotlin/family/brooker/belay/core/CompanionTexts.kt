package family.brooker.belay.core

import family.brooker.belay.core.calls.EmergencyNumbers
import family.brooker.belay.core.texts.TextFlags
import family.brooker.belay.core.texts.TextReading
import family.brooker.belay.core.texts.TextRow
import family.brooker.belay.core.texts.TextStoreKind
import family.brooker.belay.core.texts.TextsState
import family.brooker.belay.core.texts.TextsWork
import family.brooker.belay.core.texts.WireTextCategory
import family.brooker.belay.core.texts.WireTexts
import java.util.UUID

object CompanionTexts {
    data class Batch(val state: TextsState, val alerts: List<CompanionTextAlert>)

    fun authorized(consent: String?, requested: String?): Boolean = consent != null && consent == requested

    fun scan(
        state: TextsState,
        rows: List<TextRow>,
        android: EmergencyNumbers,
        now: Long,
        read: (TextRow) -> String?,
    ): Batch {
        val since = state.since ?: return Batch(state, emptyList())
        if (!state.started) return Batch(state, emptyList())
        val taken = rows.filter {
            val cursor = if (it.store == TextStoreKind.SMS) state.sms else state.mms
            it.id > cursor.last || cursor.gaps.any { gap -> gap.id == it.id }
        }.distinctBy { it.store to it.id }.take(TextsWork.MAX_ROWS)
        val alerts = mutableListOf<CompanionTextAlert>()
        val policy = WireTexts(tier = 2, selfHarmAlerts = true)
        for (row in taken) {
            val direction = row.direction ?: continue
            if (row.at < since) continue
            if (TextReading.decide(row.others, policy, emptySet(), android) != TextReading.Decision.READ) continue
            val words = read(row) ?: continue
            val matches = TextFlags.categories(words, direction, contact = false)
            for (kind in matches.take(TextsWork.MAX_ALERTS_PER_TEXT)) {
                alerts += CompanionTextAlert(UUID.randomUUID().toString(), kind, direction, row.at)
            }
        }
        val waiting = taken.filter { it.direction == null }
        val support = alerts.any { it.category == WireTextCategory.SELF_HARM }
        val next = TextsState(
            since = since,
            sms = TextsWork.advance(state.sms, taken.filter { it.store == TextStoreKind.SMS }, waiting, now),
            mms = TextsWork.advance(state.mms, taken.filter { it.store == TextStoreKind.MMS }, waiting, now),
            card988At = if (support) now else state.card988At,
        )
        return Batch(next, alerts)
    }
}
