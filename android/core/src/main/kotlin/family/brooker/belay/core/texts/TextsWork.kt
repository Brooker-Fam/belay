package family.brooker.belay.core.texts

import family.brooker.belay.core.Wire
import family.brooker.belay.core.calls.CallContacts
import family.brooker.belay.core.calls.EmergencyNumbers
import family.brooker.belay.core.calls.WireContact
import family.brooker.belay.core.location.ToldEntry
import family.brooker.belay.core.location.ToldKind
import kotlinx.serialization.KSerializer
import kotlinx.serialization.Serializable
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId

/** Where a message is in the phone's store: `content://sms` or `content://mms`. */
enum class TextStoreKind { SMS, MMS }

/**
 * One message in the phone's store, as Belay lists it: who it's with and when, never what it says
 * (TextsWork reads that, through `read`, only once TextReading allows it).
 */
data class TextRow(
    val store: TextStoreKind,
    /** Its `_id` in that store. */
    val id: Long,
    /** Its `date`, by the phone's clock. */
    val at: Long,
    /** Null for one that isn't sent or received yet, or never will be (a draft, an outbox, a download notice): looked at again later. */
    val direction: WireTextDirection?,
    /** Incoming: who sent it. */
    val sender: String? = null,
    /** Outgoing: who it went to; incoming group texts: the others it went to (the kid's own number among them). */
    val recipients: List<String> = emptyList(),
    /** Which app wrote the row, as Android's provider records it (`creator`), for ArchivalCheck. */
    val creator: String? = null,
) {
    /** Everyone in it but the kid, as far as the store says. */
    val others: List<String?> get() = if (direction == WireTextDirection.IN) listOf(sender) + recipients else recipients
}

/** Where Belay got to in one store: the highest id it looked at, and lower ids it couldn't see yet. */
@Serializable
data class TextCursor(
    /** -1: not started (TextsWork.start sets the store's highest id, so older texts are never read). */
    val last: Long = -1,
    val gaps: List<TextGap> = emptyList(),
)

/** An id below [TextCursor.last] that wasn't there to read (an outgoing text still sending, say), and since when. */
@Serializable
data class TextGap(val id: Long, val since: Long)

/** One day's counts with one contact or number, kept on the phone a week so a later count adds to them. */
@Serializable
data class TextCount(
    val day: String,
    val contactId: String? = null,
    val number: String? = null,
    val sent: Int = 0,
    val received: Int = 0,
)

/**
 * Texts' state on the phone (deleted when texts go off): when texts went on, where Belay got to in
 * each store, the numbers that aren't contacts and texted before (for "someone new texted you"), the
 * week's counts, how many alerts today (at most [TextsWork.MAX_ALERTS_PER_DAY]), when the kid last
 * saw 988's card, when Google Messages' last update came and since when Belay has waited for one
 * (ArchivalCheck), and the report. Never a text's words.
 */
@Serializable
data class TextsState(
    /** When texts went on: a message dated before that is never read (TextsWork.look). */
    val since: Long? = null,
    val sms: TextCursor = TextCursor(),
    val mms: TextCursor = TextCursor(),
    val known: List<String> = emptyList(),
    val counts: List<TextCount> = emptyList(),
    val alertsDay: String? = null,
    val alertsToday: Int = 0,
    val card988At: Long? = null,
    /** The latest archival update Belay heard, by the phone's clock (ArchivalCheck). */
    val archivalAt: Long? = null,
    /** Since when Belay has waited for an update after a text Google Messages wrote; null when it isn't waiting (ArchivalCheck). */
    val archivalWaitingSince: Long? = null,
    val report: WireTextsStatus? = null,
) {
    val started: Boolean get() = sms.last >= 0 && mms.last >= 0
}

/**
 * Texts' work on the phone, pure: from the messages the store lists, what Belay counts, which
 * possible dangers it tells the parents about (per the tier), what the kid's "What Belay told your
 * parent" says, and whether the kid sees 988's card. Each message is looked at once: by id, past
 * where Belay got to, and ids it couldn't see yet (still sending, say) again for a day. A text's
 * words are read only for a message TextReading lets Belay read, and only at tier 2 or 3.
 */
object TextsWork {
    /** An id Belay couldn't see is looked for this long. */
    const val GAP_MS = 24L * 60 * 60 * 1000
    const val MAX_GAPS = 500

    /** At most this many messages a step: more wait for the next. */
    const val MAX_ROWS = 200

    /** Counts are kept for this many days, today included: a message older than that isn't counted. */
    const val KEEP_DAYS = 7L

    /** Numbers that aren't contacts and texted before, at most (the oldest give way). */
    const val MAX_KNOWN = 1000

    /** Alerts a day, at most: past that, Belay still counts. */
    const val MAX_ALERTS_PER_DAY = 50

    /** One message gives at most this many alerts (one per kind). */
    const val MAX_ALERTS_PER_TEXT = 3

    /** 988's card shows at once, at most once in this long. */
    const val CARD_988_EVERY_MS = 60L * 60 * 1000

    /** The kid's screen shows 988's card this long after a text that needed it. */
    const val CARD_988_SHOWS_MS = 24L * 60 * 60 * 1000

    data class Outcome(
        val state: TextsState,
        /** The days and people whose counts changed, with their totals so far. */
        val stats: List<WireTextStat>,
        val alerts: List<WireTextAlert>,
        /** One line for each alert, for "What Belay told your parent". */
        val told: List<ToldEntry>,
        /** Show 988's card now. */
        val card988: Boolean,
        /** More messages wait than one step takes. */
        val more: Boolean,
        /**
         * Which apps wrote the messages looked at (their `creator`), for ArchivalCheck: never a message
         * Belay never reads, one from before texts went on, or one not sent or received yet.
         */
        val creators: Set<String> = emptySet(),
    )

    /**
     * A message dated up to this long before texts went on is still new: one the kid wrote just
     * before and that was sent just after, say.
     */
    const val START_SLACK_MS = 10L * 60 * 1000

    /**
     * Texts just went on ([now]): Belay starts after the newest message in each store ([smsMax],
     * [mmsMax]; 0 when empty), and never reads a message dated before, so it reads nothing from
     * before texts went on (also not one the store gets later with a new id: a restored backup, or
     * chats the texting app writes there late). Started already, it changes nothing.
     */
    fun start(state: TextsState?, smsMax: Long, mmsMax: Long, now: Long): TextsState {
        val was = state ?: TextsState()
        return was.copy(
            since = was.since ?: now,
            sms = if (was.sms.last >= 0) was.sms else TextCursor(last = smsMax.coerceAtLeast(0)),
            mms = if (was.mms.last >= 0) was.mms else TextCursor(last = mmsMax.coerceAtLeast(0)),
        )
    }

    /** Whether the kid's screen shows 988's card now. */
    fun card988Showing(state: TextsState?, now: Long): Boolean = card988Showing(state?.card988At, now)

    /** Whether the kid's screen shows 988's card now, when it last showed at [at] (TextsState.card988At). */
    fun card988Showing(at: Long?, now: Long): Boolean = at?.let { now - it in 0 until CARD_988_SHOWS_MS } == true

    /**
     * Looks at [rows] (each store's messages past its cursor, and the ones in its gaps, as the store
     * lists them) under [texts]. [read] gives a message's words; it's called only for one Belay may
     * read (TextReading.Decision.READ). [newId] makes an alert's id.
     */
    fun look(
        state: TextsState,
        rows: List<TextRow>,
        texts: WireTexts,
        contacts: List<WireContact>,
        privateNumbers: Set<String>,
        android: EmergencyNumbers,
        now: Long,
        zone: ZoneId,
        newId: () -> String,
        read: (TextRow) -> String?,
    ): Outcome {
        if (!state.started) return Outcome(state, emptyList(), emptyList(), emptyList(), card988 = false, more = false)
        val wanted = rows.filter { row ->
            val cursor = cursorOf(state, row.store)
            row.id > cursor.last || cursor.gaps.any { it.id == row.id }
        }.distinctBy { it.store to it.id }.sortedWith(compareBy({ it.store }, { it.id }))
        val taken = wanted.take(MAX_ROWS)
        val today = dayOf(now, zone)
        val keepFrom = today.minusDays(KEEP_DAYS - 1).toString()
        val counts = LinkedHashMap<Pair<String, String>, TextCount>()
        state.counts.filter { it.day >= keepFrom }.forEach { counts[it.day to keyOf(it.contactId, it.number)] = it }
        val changed = LinkedHashSet<Pair<String, String>>()
        val known = LinkedHashSet(state.known)
        val alerts = mutableListOf<WireTextAlert>()
        var alertsDay = state.alertsDay
        var alertsToday = state.alertsToday
        if (alertsDay != today.toString()) {
            alertsDay = today.toString()
            alertsToday = 0
        }
        var card = false
        val notReady = mutableListOf<TextRow>()
        val creators = LinkedHashSet<String>()
        for (row in taken) {
            val direction = row.direction
            if (direction == null) {
                notReady += row
                continue
            }
            // From before texts went on: never read, counted or reported.
            if (state.since != null && row.at < state.since - START_SLACK_MS) continue
            val decision = TextReading.decide(row.others, texts, privateNumbers, android)
            if (decision == TextReading.Decision.NEVER) continue
            row.creator?.let { creators += it }
            val day = dayOf(row.at, zone).toString()
            // Who it's with, as Belay reports them: a contact by id, anyone else by number.
            val people = (if (direction == WireTextDirection.IN) listOf(row.sender) else row.recipients)
                .mapNotNull { TextReading.e164(it, android) }.distinct().take(MAX_PEOPLE)
            if (day >= keepFrom) {
                for (number in people) {
                    val contact = CallContacts.find(number, contacts)
                    val key = day to keyOf(contact?.id, number)
                    val count = counts[key] ?: TextCount(day, contact?.id, if (contact == null) number else null)
                    counts[key] = if (direction == WireTextDirection.IN) {
                        count.copy(received = (count.received + 1).coerceAtMost(TextsWireLimits.MAX_COUNT))
                    } else {
                        count.copy(sent = (count.sent + 1).coerceAtMost(TextsWireLimits.MAX_COUNT))
                    }
                    changed += key
                }
            }
            val other = people.firstOrNull { CallContacts.find(it, contacts) == null } ?: people.firstOrNull()
            val otherContact = other?.let { CallContacts.find(it, contacts) }
            fun alert(category: WireTextCategory, line: String?): WireTextAlert? {
                if (alertsToday >= MAX_ALERTS_PER_DAY) return null
                alertsToday++
                return WireTextAlert(
                    id = newId(),
                    at = row.at,
                    category = category,
                    severity = TextFlags.severity(category),
                    direction = direction,
                    contactId = otherContact?.id,
                    number = if (otherContact == null) other else null,
                    rulesVersion = TextFlags.RULES_VERSION,
                    line = line,
                )
            }
            // Someone new: the first text from a number that isn't a contact's (every tier).
            val sender = if (direction == WireTextDirection.IN) people.firstOrNull() else null
            if (sender != null && CallContacts.find(sender, contacts) == null && known.add(sender)) {
                alert(WireTextCategory.UNKNOWN_CONTACT, null)?.let { alerts += it }
            }
            if (decision != TextReading.Decision.READ) continue
            val words = read(row) ?: continue
            val contact = otherContact != null && people.all { CallContacts.find(it, contacts) != null }
            val matches = TextFlags.matches(words, direction, contact)
            if (matches.any { it.category == WireTextCategory.SELF_HARM }) card = true
            matches.filter { it.category != WireTextCategory.SELF_HARM || texts.selfHarmAlerts }
                .take(MAX_ALERTS_PER_TEXT)
                .forEach { match ->
                    // Tier 3: the one message, never a self-harm alert's (category only).
                    val line = if (texts.level >= 3 && match.category != WireTextCategory.SELF_HARM) TextFlags.line(words, match) else null
                    alert(match.category, line)?.let { alerts += it }
                }
        }
        val showCard = card && state.card988At?.let { now - it !in 0 until CARD_988_EVERY_MS } != false
        val next = state.copy(
            sms = advance(state.sms, taken.filter { it.store == TextStoreKind.SMS }, notReady, now),
            mms = advance(state.mms, taken.filter { it.store == TextStoreKind.MMS }, notReady, now),
            known = known.toList().takeLast(MAX_KNOWN),
            counts = counts.values.filter { it.day >= keepFrom }.sortedWith(compareBy({ it.day }, { keyOf(it.contactId, it.number) })),
            alertsDay = alertsDay,
            alertsToday = alertsToday,
            card988At = if (showCard) now else state.card988At,
        )
        val stats = changed.mapNotNull { counts[it] }.map { WireTextStat(it.day, it.contactId, it.number, it.sent, it.received) }
        val told = alerts.map { ToldEntry("text:${it.id}", ToldKind.TEXT, it.at, sent = true, text = it.category, withLine = it.line != null) }
        return Outcome(next, stats, alerts, told, card988 = showCard, more = wanted.size > taken.size, creators = creators)
    }

    /** A group text counts with at most this many people. */
    const val MAX_PEOPLE = 10

    /** The phone's local day of [at] (Instant.atZone: LocalDate.ofInstant needs Android 14). */
    private fun dayOf(at: Long, zone: ZoneId): LocalDate = Instant.ofEpochMilli(at).atZone(zone).toLocalDate()

    private fun keyOf(contactId: String?, number: String?): String = contactId?.let { "c:$it" } ?: number.orEmpty()

    private fun cursorOf(state: TextsState, store: TextStoreKind): TextCursor = if (store == TextStoreKind.SMS) state.sms else state.mms

    /**
     * The cursor after looking at [taken] (this store's, in id order): past the highest id looked at,
     * with the ids below it that weren't there, or weren't ready ([notReady]), as gaps for a day.
     */
    internal fun advance(cursor: TextCursor, taken: List<TextRow>, notReady: List<TextRow>, now: Long): TextCursor {
        if (taken.isEmpty()) return cursor.copy(gaps = cursor.gaps.filter { now - it.since in 0 until GAP_MS })
        val done = taken.filter { row -> notReady.none { it.store == row.store && it.id == row.id } }.map { it.id }.toSet()
        val waiting = notReady.filter { it.store == taken.first().store }.map { it.id }.toSet()
        val last = maxOf(cursor.last, taken.maxOf { it.id })
        val gaps = LinkedHashMap<Long, Long>()
        cursor.gaps.forEach { if (it.id !in done) gaps[it.id] = it.since }
        // The ids between the old cursor and the new one that weren't listed, or weren't ready.
        val seen = taken.map { it.id }.toSet()
        var id = cursor.last + 1
        while (id <= last) {
            if ((id !in seen || id in waiting) && id !in gaps) gaps[id] = now
            id++
            if (gaps.size > MAX_GAPS * 2) break
        }
        waiting.forEach { if (it !in gaps) gaps[it] = now }
        val kept = gaps.entries.filter { now - it.value in 0 until GAP_MS }
            .sortedBy { it.key }
            .takeLast(MAX_GAPS)
            .map { TextGap(it.key, it.value) }
        return TextCursor(last, kept)
    }

    /**
     * An alert as it may go now, under the policy's [texts] (it was made under the policy then): none
     * once texts are off, or when the tier or the self-harm choice no longer allows it, or it names a
     * number made private since; without its line below tier 3.
     */
    fun sendable(alert: WireTextAlert, texts: WireTexts?, privateNumbers: Set<String>): WireTextAlert? {
        if (texts == null) return null
        if (alert.number != null && alert.number in privateNumbers) return null
        if (alert.category != WireTextCategory.UNKNOWN_CONTACT && texts.level < 2) return null
        if (alert.category == WireTextCategory.SELF_HARM && !texts.selfHarmAlerts) return null
        val line = alert.line?.takeIf { texts.level >= 3 && alert.category != WireTextCategory.SELF_HARM }
        return if (line == alert.line) alert else alert.copy(line = line)
    }

    /** A day's counts as they may go now: none once texts are off, or for a number made private since. */
    fun sendable(stat: WireTextStat, texts: WireTexts?, privateNumbers: Set<String>): WireTextStat? =
        stat.takeIf { texts != null && (it.number == null || it.number !in privateNumbers) }

    /**
     * A queued count's JSON (the outbox keeps what was made then) as it may go now ([sendable]); null
     * for one that may not go, or that can't be read.
     */
    fun sendableStat(payload: String, texts: WireTexts?, privateNumbers: Set<String>): String? {
        val stat = decode(payload, WireTextStat.serializer()) ?: return null
        val now = sendable(stat, texts, privateNumbers) ?: return null
        return if (now == stat) payload else Wire.json.encodeToString(WireTextStat.serializer(), now)
    }

    /** A queued alert's JSON as it may go now ([sendable]): without its line below tier 3; null for one that may not go, or that can't be read. */
    fun sendableAlert(payload: String, texts: WireTexts?, privateNumbers: Set<String>): String? {
        val alert = decode(payload, WireTextAlert.serializer()) ?: return null
        val now = sendable(alert, texts, privateNumbers) ?: return null
        return if (now == alert) payload else Wire.json.encodeToString(WireTextAlert.serializer(), now)
    }

    private fun <T> decode(payload: String, serializer: KSerializer<T>): T? = try {
        Wire.json.decodeFromString(serializer, payload)
    } catch (e: IllegalArgumentException) {
        // kotlinx's SerializationException is one: Belay wrote it, so it never goes rather than as something else.
        null
    }
}
