package family.brooker.belay.core.texts

import family.brooker.belay.core.calls.AlwaysAllowed
import family.brooker.belay.core.calls.CallRecords
import family.brooker.belay.core.calls.EmergencyNumbers
import family.brooker.belay.core.calls.PhoneNumbers

/**
 * What Belay may read of a text, decided from who it's with, before anything in it is read
 * (docs/protocol.md, "Texts"). Never read, counted or reported:
 * - a text with 911, a number Android reports as an emergency number, or 988 (and its older
 *   number), in code here, never from the policy, so no policy or server bug can change it;
 * - a text with one of the family's private numbers (the policy's `private_numbers`, the same as
 *   calls');
 * - a text with anything that isn't a phone number written in full: a short number (a crisis text
 *   line's, like 741741, can't be a private number, which is E.164), a name or an email address;
 * - a group text with any of those among the people in it.
 * Everything else: at tier 1 only who and when (counts, and a number that texts the kid for the
 * first time); at tiers 2 and 3 also the text itself, which the rules (TextFlags) read on the phone.
 */
object TextReading {
    /** What Belay does with one text. */
    enum class Decision {
        /** Never looked at again: not read, not counted, not reported. */
        NEVER,

        /** Counted (who and when) without reading it: tier 1. */
        COUNT,

        /** Counted, and read by the rules on the phone: tiers 2 and 3. */
        READ,
    }

    /** A placeholder MMS gives the phone's own number in a message it sends (PduHeaders' FROM_INSERT_ADDRESS_TOKEN). */
    const val SELF_TOKEN = "insert-address-token"

    /** A sender's address that is written like a phone number: digits, a leading +, spaces and ( ) - . only. */
    private val NUMBER_LIKE = Regex("^\\+?[0-9 ()\\-.]{3,32}$")

    /**
     * [address] in E.164 when it's a phone number written in full: as it is, or as the phone's
     * Android writes it ([android]); null for anything else (a short number, a name, an email address).
     */
    fun e164(address: String?, android: EmergencyNumbers): String? {
        val raw = address?.trim().orEmpty()
        if (!NUMBER_LIKE.matches(raw)) return null
        PhoneNumbers.e164(raw)?.let { return it }
        val dialable = PhoneNumbers.dialable(raw)
        return try {
            android.e164(dialable)?.takeIf(PhoneNumbers::isE164)
        } catch (e: RuntimeException) {
            null
        }
    }

    /** Whether a text with [address] may be looked at at all: never 911, an emergency number, 988, a private number, or anything but a full phone number. */
    fun mayLookAt(address: String?, privateNumbers: Set<String>, android: EmergencyNumbers): Boolean {
        val raw = address?.trim().orEmpty()
        if (raw.isEmpty()) return false
        if (AlwaysAllowed.dialed(raw, android) != null) return false
        if (CallRecords.isPrivate(raw, privateNumbers, android)) return false
        val number = e164(raw, android) ?: return false
        // Written in full, it may still be one of them ("+1 988" isn't, but a private number written nationally is).
        return AlwaysAllowed.kind(number, android) == null && number !in privateNumbers
    }

    /**
     * The decision for a text with [addresses] (everyone in it but the kid; an MMS's [SELF_TOKEN] is
     * left out), under [texts]: NEVER when there's nobody, or anybody it must never read; else COUNT at
     * tier 1 and READ at tiers 2 and 3.
     */
    fun decide(addresses: List<String?>, texts: WireTexts, privateNumbers: Set<String>, android: EmergencyNumbers): Decision {
        val people = addresses.filterNot { it?.trim() == SELF_TOKEN }
        if (people.isEmpty()) return Decision.NEVER
        if (!people.all { mayLookAt(it, privateNumbers, android) }) return Decision.NEVER
        return if (texts.level >= 2) Decision.READ else Decision.COUNT
    }
}
