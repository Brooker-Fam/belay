package family.brooker.belay.core.texts

import family.brooker.belay.core.Wire
import family.brooker.belay.core.calls.EmergencyNumbers
import family.brooker.belay.core.calls.PhoneNumbers
import family.brooker.belay.core.calls.WireContact
import family.brooker.belay.core.location.ToldKind
import family.brooker.belay.core.texts.WireTextCategory.MEET_UP
import family.brooker.belay.core.texts.WireTextCategory.PERSONAL_INFO
import family.brooker.belay.core.texts.WireTextCategory.SECRECY
import family.brooker.belay.core.texts.WireTextCategory.SELF_HARM
import family.brooker.belay.core.texts.WireTextCategory.UNKNOWN_CONTACT
import family.brooker.belay.core.texts.WireTextDirection.IN
import family.brooker.belay.core.texts.WireTextDirection.OUT
import java.time.Instant
import java.time.ZoneId
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue

/** Made-up numbers (555-01xx), names and messages only. */
class TextsWorkTest {
    private val zone = ZoneId.of("America/Chicago")
    private val now = Instant.parse("2026-12-05T18:00:00Z").toEpochMilli()
    private val today = "2026-12-05"
    /** Android on a US phone: 911 and 112, and a 10-digit number written in E.164 with its +1. */
    private val android = object : EmergencyNumbers {
        override fun isEmergency(number: String) = number in setOf("911", "112")

        override fun e164(number: String): String? =
            PhoneNumbers.e164(number) ?: number.takeIf { it.length == 10 && it.all(Char::isDigit) }?.let { "+1$it" }
    }
    private val friendNumber = "+15555550101"
    private val friend = WireContact("c-sam", "Sam", listOf(friendNumber))
    private val stranger = "+15555550123"
    private val privateNumber = "+15555550150"
    private val tier1 = WireTexts(tier = 1)
    private val tier2 = WireTexts(tier = 2)
    private val tier3 = WireTexts(tier = 3)

    /** Texts went on an hour ago, with 100 texts and 10 MMS in the store then. */
    private val started = TextsWork.start(null, smsMax = 100, mmsMax = 10, now = now - HOUR)

    /** Every message whose words Belay read, by id. */
    private val read = mutableListOf<Long>()
    private var ids = 0

    private fun sms(
        id: Long,
        direction: WireTextDirection?,
        from: String? = null,
        to: List<String> = emptyList(),
        at: Long = now - MINUTE,
        creator: String? = null,
    ) = TextRow(TextStoreKind.SMS, id, at, direction, from, to, creator)

    private fun look(
        state: TextsState,
        rows: List<TextRow>,
        texts: WireTexts,
        words: Map<Long, String> = emptyMap(),
        at: Long = now,
    ): TextsWork.Outcome =
        TextsWork.look(state, rows, texts, listOf(friend), setOf(privateNumber), android, at, zone, newId = { "alert-${++ids}" }) { row ->
            read += row.id
            words[row.id]
        }

    @Test
    fun `nothing from before texts went on is read`() {
        val words = mapOf(99L to "dont tell your parents", 100L to "dont tell your parents", 101L to "dont tell your parents")
        val before = look(started, listOf(sms(99, IN, stranger), sms(100, IN, stranger)), tier3, words)
        assertEquals(emptyList(), before.alerts)
        assertEquals(emptyList(), before.stats)
        // A new id with an old date: a restored backup, or a chat the texting app writes to the store late.
        val old = look(started, listOf(sms(101, IN, stranger, at = now - 2 * HOUR)), tier3, words)
        assertEquals(emptyList(), old.alerts)
        assertEquals(emptyList(), old.stats)
        assertEquals(emptyList(), read)
        assertEquals(101, old.state.sms.last)
        // Not started: nothing at all. Started again: the same place.
        assertEquals(TextsState(), look(TextsState(), listOf(sms(1, IN, stranger)), tier3, words).state)
        assertEquals(started, TextsWork.start(started, smsMax = 500, mmsMax = 500, now = now))
    }

    @Test
    fun `texts with 911, 988, an emergency number, a short number or a private number are never read, counted or reported`() {
        val rows = listOf(
            sms(101, IN, "988"),
            sms(102, OUT, to = listOf("911")),
            sms(103, IN, "112"),
            sms(104, IN, "741741"),
            sms(105, IN, privateNumber),
            sms(106, OUT, to = listOf("+1 (555) 555-0150")),
            sms(107, OUT, to = listOf(friendNumber, "988")),
            sms(108, IN, "+1-800-273-8255"),
        )
        val words = rows.associate { it.id to "dont tell your parents. can we meet up? i want to kill myself" }
        for (texts in listOf(tier1, tier2, tier3, WireTexts(tier = 3, selfHarmAlerts = true))) {
            val out = look(started, rows, texts, words)
            assertEquals(emptyList(), out.alerts)
            assertEquals(emptyList(), out.stats)
            assertEquals(emptyList(), out.told)
            assertFalse(out.card988)
            assertEquals(108, out.state.sms.last)
            assertEquals(emptyList(), out.state.known)
        }
        assertEquals(emptyList(), read)
    }

    @Test
    fun `tier 1 counts who and when, and a number that's new, without reading a word`() {
        val rows = listOf(
            sms(101, IN, stranger),
            sms(102, IN, "(555) 555-0123"),
            sms(103, OUT, to = listOf(stranger)),
            sms(104, IN, friendNumber),
            sms(105, OUT, to = listOf(friendNumber, stranger)),
        )
        val out = look(started, rows, tier1, rows.associate { it.id to "dont tell your parents" })
        assertEquals(emptyList(), read)
        assertEquals(
            setOf(WireTextStat(today, contactId = "c-sam", sent = 1, received = 1), WireTextStat(today, number = stranger, sent = 2, received = 2)),
            out.stats.toSet(),
        )
        val alert = out.alerts.single()
        assertEquals(UNKNOWN_CONTACT, alert.category)
        assertEquals(WireTextSeverity.INFO, alert.severity)
        assertEquals(stranger, alert.number)
        assertNull(alert.contactId)
        assertNull(alert.line)
        assertEquals(TextFlags.RULES_VERSION, alert.rulesVersion)
        assertEquals(listOf("text:${alert.id}"), out.told.map { it.id })
        assertEquals(ToldKind.TEXT, out.told.single().kind)
        assertEquals(UNKNOWN_CONTACT, out.told.single().text)

        // The next text from that number isn't new; the day's totals carry on.
        val next = look(out.state, listOf(sms(106, IN, stranger)), tier1)
        assertEquals(emptyList(), next.alerts)
        assertEquals(listOf(WireTextStat(today, number = stranger, sent = 2, received = 3)), next.stats)
    }

    @Test
    fun `tier 2 tells the kind and never the words, and tier 3 adds the one message`() {
        val words = mapOf(101L to "  hey can we meet up after school? dont tell your parents ")
        val rows = listOf(sms(101, IN, stranger))
        val two = look(started, rows, tier2, words)
        assertEquals(listOf(UNKNOWN_CONTACT, MEET_UP, SECRECY), two.alerts.map { it.category })
        assertTrue(two.alerts.all { it.line == null && it.number == stranger && it.direction == IN && it.at == now - MINUTE })
        assertEquals(3, two.told.size)

        val three = look(started, rows, tier3, words)
        assertEquals(
            listOf(null, "hey can we meet up after school? dont tell your parents", "hey can we meet up after school? dont tell your parents"),
            three.alerts.map { it.line },
        )
        assertEquals(listOf(false, true, true), three.told.map { it.withLine })
        assertEquals(listOf(false, false, false), two.told.map { it.withLine })
        assertEquals(listOf(101L, 101L), read)
    }

    @Test
    fun `a contact's text counts only what counts from anyone`() {
        val words = mapOf(101L to "can we meet up after school? dont tell your parents")
        val out = look(started, listOf(sms(101, IN, friendNumber)), tier2, words)
        val alert = out.alerts.single()
        assertEquals(SECRECY, alert.category)
        assertEquals("c-sam", alert.contactId)
        assertNull(alert.number)
    }

    @Test
    fun `a group text counts with each person, and the rules see a stranger in it`() {
        val words = mapOf(101L to "my address is 12 Pinecone Way")
        val out = look(started, listOf(sms(101, OUT, to = listOf(friendNumber, stranger))), tier2, words)
        assertEquals(setOf(WireTextStat(today, contactId = "c-sam", sent = 1), WireTextStat(today, number = stranger, sent = 1)), out.stats.toSet())
        val alert = out.alerts.single()
        assertEquals(PERSONAL_INFO, alert.category)
        assertEquals(stranger, alert.number)
        assertEquals(OUT, alert.direction)
    }

    @Test
    fun `self-harm shows the kid 988's card at once, and a parent hears only if the family chose it, never the words`() {
        val words = mapOf(101L to "i want to kill myself", 102L to "i just want to die", 103L to "i want to kill myself")
        val toFriend = { id: Long -> sms(id, OUT, to = listOf(friendNumber)) }

        val quiet = look(started, listOf(toFriend(101)), tier3, words)
        assertTrue(quiet.card988)
        assertEquals(emptyList(), quiet.alerts)
        assertEquals(emptyList(), quiet.told)
        assertTrue(TextsWork.card988Showing(quiet.state, now + MINUTE))
        assertFalse(TextsWork.card988Showing(quiet.state, now + TextsWork.CARD_988_SHOWS_MS))

        val told = WireTexts(tier = 3, selfHarmAlerts = true)
        val first = look(started, listOf(toFriend(101)), told, words)
        val alert = first.alerts.single()
        assertEquals(SELF_HARM, alert.category)
        assertEquals(WireTextSeverity.URGENT, alert.severity)
        assertNull(alert.line)
        assertEquals("c-sam", alert.contactId)
        assertEquals(SELF_HARM, first.told.single().text)

        // The card shows at most once an hour; the alerts don't wait.
        val again = look(first.state, listOf(toFriend(102)), told, words, at = now + 10 * MINUTE)
        assertFalse(again.card988)
        assertEquals(listOf(SELF_HARM), again.alerts.map { it.category })
        val later = look(again.state, listOf(toFriend(103)), told, words, at = now + 2 * HOUR)
        assertTrue(later.card988)

        // Tier 1 reads nothing, so it finds nothing.
        read.clear()
        val tierOne = look(started, listOf(toFriend(101)), WireTexts(tier = 1, selfHarmAlerts = true), words)
        assertFalse(tierOne.card988)
        assertEquals(emptyList(), read)
    }

    @Test
    fun `a text not sent yet is read once it is, and an id that never shows is let go after a day`() {
        // 101 is still sending; 102 isn't listed (the store hides it from Belay); 103 came in.
        val first = look(started, listOf(sms(101, null, to = listOf(stranger)), sms(103, IN, friendNumber)), tier2)
        assertEquals(103, first.state.sms.last)
        assertEquals(listOf(101L, 102L), first.state.sms.gaps.map { it.id })
        assertEquals(listOf(103L), read)

        val words = mapOf(101L to "my address is 12 Pinecone Way")
        val sent = look(first.state, listOf(sms(101, OUT, to = listOf(stranger))), tier2, words)
        assertEquals(listOf(PERSONAL_INFO), sent.alerts.map { it.category })
        assertEquals(listOf(102L), sent.state.sms.gaps.map { it.id })

        // Read once: listed again, it's nothing new.
        val again = look(sent.state, listOf(sms(101, OUT, to = listOf(stranger))), tier2, words)
        assertEquals(emptyList(), again.alerts)
        assertEquals(listOf(103L, 101L), read)

        val dayLater = look(again.state, emptyList(), tier2, at = now + TextsWork.GAP_MS)
        assertEquals(emptyList(), dayLater.state.sms.gaps)
    }

    @Test
    fun `each store has its own place`() {
        val mms = TextRow(TextStoreKind.MMS, 11, now - MINUTE, IN, stranger, listOf(friendNumber))
        val out = look(started, listOf(mms, sms(101, IN, stranger)), tier1)
        assertEquals(101, out.state.sms.last)
        assertEquals(11, out.state.mms.last)
        assertEquals(listOf(WireTextStat(today, number = stranger, received = 2)), out.stats)
    }

    @Test
    fun `at most so many texts a step, the rest the next`() {
        val count = TextsWork.MAX_ROWS + 5
        val rows = (101L until 101L + count).map { sms(it, IN, friendNumber) }
        val first = look(started, rows, tier1)
        assertTrue(first.more)
        assertEquals(100L + TextsWork.MAX_ROWS, first.state.sms.last)
        val second = look(first.state, rows, tier1)
        assertFalse(second.more)
        assertEquals(listOf(WireTextStat(today, contactId = "c-sam", received = count)), second.stats)
    }

    @Test
    fun `at most so many alerts a day, and counting goes on`() {
        val rows = (101L..160L).map { sms(it, IN, friendNumber) }
        val out = look(started, rows, tier2, rows.associate { it.id to "dont tell your parents" })
        assertEquals(TextsWork.MAX_ALERTS_PER_DAY, out.alerts.size)
        assertEquals(listOf(WireTextStat(today, contactId = "c-sam", received = 60)), out.stats)
        val tomorrow = look(out.state, listOf(sms(161, IN, friendNumber, at = now + DAY)), tier2, mapOf(161L to "dont tell your parents"), at = now + DAY)
        assertEquals(1, tomorrow.alerts.size)
    }

    @Test
    fun `the phone keeps a week of counts`() {
        val out = look(started, listOf(sms(101, IN, friendNumber)), tier1)
        val weekLater = look(out.state, listOf(sms(102, IN, friendNumber, at = now + 7 * DAY)), tier1, at = now + 7 * DAY)
        assertEquals(listOf("2026-12-12"), weekLater.state.counts.map { it.day })
    }

    @Test
    fun `what may still go once the family changes its mind`() {
        val alert = WireTextAlert("alert-1", now, MEET_UP, WireTextSeverity.CONCERN, IN, number = stranger, rulesVersion = 1, line = "can we meet up")
        assertNull(TextsWork.sendable(alert, null, emptySet()))
        assertNull(TextsWork.sendable(alert, tier3, setOf(stranger)))
        assertNull(TextsWork.sendable(alert, tier1, emptySet()))
        assertEquals(alert.copy(line = null), TextsWork.sendable(alert, tier2, emptySet()))
        assertEquals(alert, TextsWork.sendable(alert, tier3, emptySet()))
        val unknown = alert.copy(category = UNKNOWN_CONTACT, severity = WireTextSeverity.INFO, line = null)
        assertEquals(unknown, TextsWork.sendable(unknown, tier1, emptySet()))
        val selfHarm = alert.copy(category = SELF_HARM, severity = WireTextSeverity.URGENT, direction = OUT, line = null)
        assertNull(TextsWork.sendable(selfHarm, tier3, emptySet()))
        assertEquals(selfHarm, TextsWork.sendable(selfHarm, WireTexts(tier = 2, selfHarmAlerts = true), emptySet()))

        val stat = WireTextStat(today, number = stranger, sent = 1)
        assertNull(TextsWork.sendable(stat, null, emptySet()))
        assertNull(TextsWork.sendable(stat, tier1, setOf(stranger)))
        assertEquals(stat, TextsWork.sendable(stat, tier1, emptySet()))
    }

    @Test
    fun `what the outbox kept goes as the policy allows when it's sent`() {
        val alert = WireTextAlert("alert-1", now, MEET_UP, WireTextSeverity.CONCERN, IN, number = stranger, rulesVersion = 1, line = "can we meet up")
        val queued = Wire.json.encodeToString(WireTextAlert.serializer(), alert)
        assertEquals(queued, TextsWork.sendableAlert(queued, tier3, emptySet()), "as it was made")
        val lineless = TextsWork.sendableAlert(queued, tier2, emptySet())
        assertEquals(alert.copy(line = null), lineless?.let { Wire.json.decodeFromString(WireTextAlert.serializer(), it) })
        assertFalse("can we meet up" in lineless.orEmpty(), "the message never goes below tier 3")
        assertNull(TextsWork.sendableAlert(queued, null, emptySet()))
        assertNull(TextsWork.sendableAlert(queued, tier3, setOf(stranger)))
        assertNull(TextsWork.sendableAlert("{not json", tier3, emptySet()), "never as anything else")

        val stat = Wire.json.encodeToString(WireTextStat.serializer(), WireTextStat(today, number = stranger, received = 2))
        assertEquals(stat, TextsWork.sendableStat(stat, tier1, emptySet()))
        assertNull(TextsWork.sendableStat(stat, null, emptySet()))
        assertNull(TextsWork.sendableStat(stat, tier1, setOf(stranger)))
        assertNull(TextsWork.sendableStat(queued, tier1, emptySet()), "an alert isn't a count")
    }

    @Test
    fun `who wrote the texts looked at, for ArchivalCheck, never one Belay never reads`() {
        val messages = "com.google.android.apps.messaging"
        val rows = listOf(
            sms(101, IN, stranger, creator = messages),
            sms(102, IN, "988", creator = "com.example.never"),
            sms(103, OUT, to = listOf(friendNumber, privateNumber), creator = "com.example.never"),
            sms(104, null, to = listOf(stranger), creator = "com.example.drafts"),
            sms(105, IN, stranger, at = now - 2 * HOUR, creator = "com.example.before"),
            sms(106, OUT, to = listOf(friendNumber), creator = "com.example.sender"),
            sms(107, IN, friendNumber),
        )
        for (texts in listOf(tier1, tier2, tier3)) {
            assertEquals(setOf(messages, "com.example.sender"), look(started, rows, texts).creators, "tier ${texts.tier}")
        }
        // Nothing new: nobody.
        assertEquals(emptySet(), look(started, listOf(sms(99, IN, stranger, creator = messages)), tier2).creators)
        assertEquals(emptySet(), look(TextsState(), rows, tier2).creators)
    }

    private companion object {
        const val MINUTE = 60_000L
        const val HOUR = 60 * MINUTE
        const val DAY = 24 * HOUR
    }
}
