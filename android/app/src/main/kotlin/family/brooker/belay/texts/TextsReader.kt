package family.brooker.belay.texts

import android.content.ContentUris
import android.content.Context
import android.database.Cursor
import android.net.Uri
import android.provider.BaseColumns
import android.provider.Telephony
import family.brooker.belay.core.texts.TextCursor
import family.brooker.belay.core.texts.TextFlags
import family.brooker.belay.core.texts.TextRow
import family.brooker.belay.core.texts.TextStoreKind
import family.brooker.belay.core.texts.TextsState
import family.brooker.belay.core.texts.WireTextDirection

/**
 * Android's message store as Phase 5's texts read it (docs/platform-notes.md T8): who a message is
 * with and when; what it says only through [body], which core's TextsWork calls only for a message it
 * may read. Belay isn't the texting app, so the providers give it their restricted view: messages sent
 * or received only (no drafts, nothing still sending, no MMS download notices), and a restricted (chat)
 * message only while Android allows Belay's restricted-messages app-op, which it does for Google
 * Messages' archival app. Each query asks for the columns it needs, by id, and writes nothing. Throws
 * what the provider throws (SecurityException without READ_SMS): the step reports it. A row's
 * `creator` (the app that wrote it, which the provider sets) is for core's ArchivalCheck.
 */
class TextsReader(context: Context) {
    private val resolver = context.applicationContext.contentResolver

    /** The highest id in each store now (0 when it's empty): where Belay starts, so it never reads what came before. */
    fun newest(): Pair<Long, Long> = newest(Telephony.Sms.CONTENT_URI) to newest(Telephony.Mms.CONTENT_URI)

    /**
     * Each store's messages past its cursor in [state] and the ones in its gaps, in the order TextsWork
     * takes them (every SMS, then the MMS, each by id), at most [limit] + 1 in all, so TextsWork knows
     * when more wait. An MMS's people are read only for the ones listed.
     */
    fun rows(state: TextsState, limit: Int): List<TextRow> {
        val sms = listed(state.sms, limit + 1) { selection, args, sort ->
            query(Telephony.Sms.CONTENT_URI, SMS_COLUMNS, selection, args, sort) { smsRow(it) }
        }
        if (sms.size > limit) return sms
        val mms = listed(state.mms, limit + 1 - sms.size) { selection, args, sort ->
            query(Telephony.Mms.CONTENT_URI, MMS_COLUMNS, "$MMS_MESSAGES AND ($selection)", args, sort) { mmsRow(it) }
        }
        return sms + mms.map(::withPeople)
    }

    /**
     * What [row] says: an SMS's body, or an MMS's text parts (never a picture, a file or anything else
     * in it), at most TextFlags.MAX_CHARS. Null when there are no words.
     */
    fun body(row: TextRow): String? {
        val words = when (row.store) {
            TextStoreKind.SMS -> query(ContentUris.withAppendedId(Telephony.Sms.CONTENT_URI, row.id), arrayOf(Telephony.Sms.BODY), null, null, null) {
                it.getString(0)
            }.firstOrNull()
            TextStoreKind.MMS -> query(Telephony.Mms.Part.getPartUriForMessage(row.id.toString()), PART_COLUMNS, null, null, null) {
                if (it.getString(0).equals(TEXT_PLAIN, ignoreCase = true)) it.getString(1) else null
            }.filterNotNull().joinToString("\n").takeIf { it.isNotEmpty() }
        }
        return words?.take(TextFlags.MAX_CHARS)
    }

    /**
     * One store's rows: past [cursor] (the query's own limit), and its gaps, by id, at most [max]. Every
     * row with an id below the last one listed is listed, as TextsWork's cursor needs.
     */
    private fun listed(cursor: TextCursor, max: Int, ask: (String, Array<String>, String?) -> List<TextRow>): List<TextRow> {
        val rows = ask("${BaseColumns._ID} > ?", arrayOf(cursor.last.toString()), "${BaseColumns._ID} ASC LIMIT $max").toMutableList()
        cursor.gaps.map { it.id }.chunked(GAP_CHUNK).forEach { ids ->
            rows += ask("${BaseColumns._ID} IN (${ids.joinToString(",") { "?" }})", ids.map(Long::toString).toTypedArray(), null)
        }
        return rows.distinctBy { it.id }.sortedBy { it.id }.take(max)
    }

    private fun smsRow(c: Cursor): TextRow {
        val direction = when (c.getInt(2)) {
            Telephony.Sms.MESSAGE_TYPE_INBOX -> WireTextDirection.IN
            Telephony.Sms.MESSAGE_TYPE_SENT -> WireTextDirection.OUT
            else -> null
        }
        val address = c.getString(3)
        return TextRow(
            store = TextStoreKind.SMS,
            id = c.getLong(0),
            at = c.getLong(1),
            direction = direction,
            sender = address.takeIf { direction == WireTextDirection.IN },
            recipients = if (direction == WireTextDirection.OUT) listOfNotNull(address) else emptyList(),
            creator = c.getString(4),
        )
    }

    /** An MMS without its people yet ([withPeople]); its `date` is in seconds. */
    private fun mmsRow(c: Cursor): TextRow {
        val direction = when (c.getInt(2)) {
            Telephony.Mms.MESSAGE_BOX_INBOX -> WireTextDirection.IN
            Telephony.Mms.MESSAGE_BOX_SENT -> WireTextDirection.OUT
            else -> null
        }
        return TextRow(TextStoreKind.MMS, id = c.getLong(0), at = c.getLong(1) * 1000, direction = direction, creator = c.getString(3))
    }

    /**
     * An MMS's people, from its addresses: who sent it ([FROM]) and who it went to ([TO], [CC], [BCC]).
     * One the kid sends names the phone's own number with a placeholder (TextReading.SELF_TOKEN), so
     * only the others count; one the kid gets lists the kid's own number among the others it went to.
     */
    private fun withPeople(row: TextRow): TextRow {
        if (row.direction == null) return row
        val addresses = query(Telephony.Mms.Addr.getAddrUriForMessage(row.id.toString()), ADDR_COLUMNS, null, null, null) {
            it.getInt(1) to it.getString(0)
        }
        val from = addresses.firstOrNull { it.first == FROM }?.second
        val to = addresses.filter { it.first == TO || it.first == CC || it.first == BCC }.mapNotNull { it.second }.distinct()
        return if (row.direction == WireTextDirection.IN) row.copy(sender = from, recipients = to) else row.copy(recipients = to)
    }

    /** Any row, a report too: one with a lower id would be looked for as a gap for a day. */
    private fun newest(uri: Uri): Long =
        query(uri, arrayOf(BaseColumns._ID), null, null, "${BaseColumns._ID} DESC LIMIT 1") { it.getLong(0) }.firstOrNull() ?: 0

    private fun <T> query(uri: Uri, columns: Array<String>, selection: String?, args: Array<String>?, sort: String?, row: (Cursor) -> T): List<T> {
        val cursor = resolver.query(uri, columns, selection, args, sort) ?: throw IllegalStateException("the message store answered nothing")
        return cursor.use { c -> buildList { while (c.moveToNext()) add(row(c)) } }
    }

    private companion object {
        val SMS_COLUMNS = arrayOf(BaseColumns._ID, Telephony.Sms.DATE, Telephony.Sms.TYPE, Telephony.Sms.ADDRESS, Telephony.Sms.CREATOR)
        val MMS_COLUMNS = arrayOf(BaseColumns._ID, Telephony.Mms.DATE, Telephony.Mms.MESSAGE_BOX, Telephony.Mms.CREATOR)
        val ADDR_COLUMNS = arrayOf(Telephony.Mms.Addr.ADDRESS, Telephony.Mms.Addr.TYPE)
        val PART_COLUMNS = arrayOf(Telephony.Mms.Part.CONTENT_TYPE, Telephony.Mms.Part.TEXT)

        /**
         * Messages only: one sent (m-send-req, 0x80) or received (m-retrieve-conf, 0x84), or a row
         * without a type. Never a delivery or read report, which Android files with the received ones.
         */
        const val MMS_MESSAGES = "(${Telephony.Mms.MESSAGE_TYPE} IS NULL OR ${Telephony.Mms.MESSAGE_TYPE} IN (128, 132))"

        /** PduHeaders' address types. */
        const val FROM = 0x89
        const val TO = 0x97
        const val CC = 0x82
        const val BCC = 0x81

        const val TEXT_PLAIN = "text/plain"

        /** Ids in one `IN (…)`, well under SQLite's limit on arguments. */
        const val GAP_CHUNK = 100
    }
}
