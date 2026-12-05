package family.brooker.belay.core.texts

import family.brooker.belay.core.calls.EmergencyNumbers
import family.brooker.belay.core.calls.PhoneNumbers
import family.brooker.belay.core.texts.TextReading.Decision.COUNT
import family.brooker.belay.core.texts.TextReading.Decision.NEVER
import family.brooker.belay.core.texts.TextReading.Decision.READ
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull

/** Made-up numbers only (555-01xx); 911, 988 and the emergency numbers are never texted, only decided. */
class TextReadingTest {
    /** Android on a US phone: 911 and 112, and a national number written in E.164 with its +1. */
    private val us = object : EmergencyNumbers {
        override fun isEmergency(number: String) = number in setOf("911", "112")

        override fun e164(number: String): String? = when {
            PhoneNumbers.isE164(number) -> number
            number.length == 10 && number.all(Char::isDigit) -> "+1$number"
            number.length == 11 && number.startsWith('1') && number.all(Char::isDigit) -> "+$number"
            else -> null
        }
    }
    private val cantSay = EmergencyNumbers { null }
    private val private = setOf("+15555550150")
    private val tier1 = WireTexts(tier = 1)
    private val tier2 = WireTexts(tier = 2)
    private val tier3 = WireTexts(tier = 3)

    private fun decide(vararg addresses: String?, texts: WireTexts = tier2, android: EmergencyNumbers = us) =
        TextReading.decide(addresses.toList(), texts, private, android)

    @Test
    fun `911, every emergency number and 988 are never read, in every form`() {
        for (number in listOf("911", "112", "988", "+18002738255", "1-800-273-8255", "(800) 273-8255", "*67 988", "#31#911")) {
            for (texts in listOf(tier1, tier2, tier3)) assertEquals(NEVER, decide(number, texts = texts), number)
        }
        // When Android can't say, its own list for a phone without a SIM counts.
        for (number in listOf("112", "999", "000", "110")) assertEquals(NEVER, decide(number, android = cantSay), number)
    }

    @Test
    fun `a private number is never read, however it's written`() {
        for (number in listOf("+15555550150", "+1 (555) 555-0150", "5555550150", "555 0150")) {
            assertEquals(NEVER, decide(number), number)
        }
    }

    @Test
    fun `only a phone number written in full is read, never a short number, a name or an email address`() {
        for (address in listOf("741741", "22395", "GOOGLE", "Pharmacy", "someone@example.com", "+15555550123@example.com", "", " ", null)) {
            assertEquals(NEVER, decide(address), "$address")
        }
        assertNull(TextReading.e164("741741", us))
        assertEquals("+15555550123", TextReading.e164("(555) 555-0123", us))
    }

    @Test
    fun `everyone else is counted at tier 1 and read at tiers 2 and 3`() {
        assertEquals(COUNT, decide("+15555550123", texts = tier1))
        assertEquals(READ, decide("+15555550123", texts = tier2))
        assertEquals(READ, decide("5555550123", texts = tier3))
        // A tier the phone doesn't know reads the least.
        assertEquals(COUNT, decide("+15555550123", texts = WireTexts(tier = 7)))
    }

    @Test
    fun `a group text is never read when anybody in it must not be`() {
        assertEquals(READ, decide("+15555550123", "+15555550124"))
        assertEquals(NEVER, decide("+15555550123", "+15555550150"))
        assertEquals(NEVER, decide("+15555550123", "988"))
        assertEquals(NEVER, decide("+15555550123", "741741"))
        // The phone's own place in a text it sends isn't anybody.
        assertEquals(READ, decide(TextReading.SELF_TOKEN, "+15555550123"))
        assertEquals(NEVER, decide(TextReading.SELF_TOKEN))
        assertEquals(NEVER, decide())
    }
}
