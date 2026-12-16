package family.brooker.belay.core

import family.brooker.belay.core.calls.EmergencyNumbers
import family.brooker.belay.core.texts.TextRow
import family.brooker.belay.core.texts.TextStoreKind
import family.brooker.belay.core.texts.TextsWork
import family.brooker.belay.core.texts.WireTextCategory
import family.brooker.belay.core.texts.WireTextDirection
import kotlinx.serialization.json.Json
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue

class CompanionTextsTest {
    private val now = 1_787_000_000_000L
    private val android = EmergencyNumbers { it == "+12025550143" }
    private val started = TextsWork.start(null, 42, 7, now)
    private val row = TextRow(TextStoreKind.SMS, 43, now + 100, WireTextDirection.IN, sender = "+12025550145")

    @Test
    fun `never opens earlier or protected messages even with new row ids`() {
        val rows = listOf(
            row.copy(id = 42),
            row.copy(at = now - 1),
            row.copy(id = 44, sender = "988"),
            row.copy(id = 45, sender = "911"),
            row.copy(id = 46, sender = "741741"),
            row.copy(id = 47, sender = "+12025550143"),
            row.copy(id = 8, store = TextStoreKind.MMS, recipients = listOf("988")),
        )
        val batch = CompanionTexts.scan(started, rows, android, now + 1000) { error("Unexpected body access") }
        assertTrue(batch.alerts.isEmpty())
        assertEquals(47L, batch.state.sms.last)
        assertEquals(8L, batch.state.mms.last)
    }

    @Test
    fun `serializes only the kind direction time and id of a match`() {
        val rows = listOf(row, row.copy(id = 44))
        val batch = CompanionTexts.scan(started, rows, android, now + 1000) {
            if (it.id == 43L) "Free robux here" else "See you after lunch"
        }
        val report = CompanionTextReport("session", "active", batch.alerts)
        val payload = Json.encodeToString(report)
        val alert = batch.alerts.single()
        assertEquals(WireTextCategory.SCAM, alert.category)
        assertEquals(WireTextDirection.IN, alert.direction)
        assertEquals(row.at, alert.at)
        for (word in listOf("robux", "lunch", "2025550145", "number", "line", "sender", "body")) {
            assertFalse(word in payload || word in Json.encodeToString(batch.state))
        }
        assertTrue(CompanionTexts.scan(batch.state, rows, android, now + 2000) { error("duplicate") }.alerts.isEmpty())
    }

    @Test
    fun `processes late outgoing MMS once and keeps the support card local`() {
        val sending = row.copy(store = TextStoreKind.MMS, id = 8, direction = null, sender = null, recipients = listOf("+12025550146"))
        val first = CompanionTexts.scan(started, listOf(sending), android, now + 1000) { error("draft") }
        val sent = sending.copy(direction = WireTextDirection.OUT)
        val next = CompanionTexts.scan(first.state, listOf(sent), android, now + 2000) { "I want to hurt myself" }
        assertEquals(WireTextCategory.SELF_HARM, next.alerts.single().category)
        assertTrue(TextsWork.card988Showing(next.state, now + 2100))
        assertTrue(next.state.mms.gaps.isEmpty())
    }

    @Test
    fun `a new session requires fresh consent`() {
        assertFalse(CompanionTexts.authorized(null, null))
        assertFalse(CompanionTexts.authorized("first", null))
        assertFalse(CompanionTexts.authorized("first", "second"))
        assertTrue(CompanionTexts.authorized("first", "first"))
    }
}
