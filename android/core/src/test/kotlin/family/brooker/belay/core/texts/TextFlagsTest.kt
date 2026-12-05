package family.brooker.belay.core.texts

import family.brooker.belay.core.texts.WireTextCategory.BULLYING
import family.brooker.belay.core.texts.WireTextCategory.EXPLICIT_REQUEST
import family.brooker.belay.core.texts.WireTextCategory.MEET_UP
import family.brooker.belay.core.texts.WireTextCategory.PERSONAL_INFO
import family.brooker.belay.core.texts.WireTextCategory.SCAM
import family.brooker.belay.core.texts.WireTextCategory.SECRECY
import family.brooker.belay.core.texts.WireTextCategory.SELF_HARM
import family.brooker.belay.core.texts.WireTextDirection.IN
import family.brooker.belay.core.texts.WireTextDirection.OUT
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue

/** Made-up messages only. */
class TextFlagsTest {
    private fun incoming(text: String, contact: Boolean = false) = TextFlags.categories(text, IN, contact)
    private fun outgoing(text: String, contact: Boolean = false) = TextFlags.categories(text, OUT, contact)

    @Test
    fun `each kind's phrases are found`() {
        val found = mapOf(
            MEET_UP to listOf("hey can we meet up after school", "wanna hang out this weekend?", "meet me behind the gym", "whats ur address", "where do u live", "what school do you go to", "r u home alone"),
            SECRECY to listOf("dont tell your parents ok", "Don’t tell anyone about this", "delete these messages after", "this is our little secret", "keep this between us"),
            EXPLICIT_REQUEST to listOf("send nudes", "send me a naked pic", "show me ur body", "wanna sext"),
            SCAM to listOf("You've won a free phone!! tap here", "buy 3 gift cards and send me the codes", "send me the verification code", "read me the code you just got", "send 50 in bitcoin", "free robux here"),
            BULLYING to listOf("you're so stupid", "ur such a loser", "nobody likes you", "everyone hates u", "kys", "i'm gonna beat you up", "watch your back"),
        )
        for ((category, texts) in found) {
            for (text in texts) assertTrue(category in incoming(text), "$category in \"$text\": ${incoming(text)}")
        }
        for (text in listOf("my address is 12 Pinecone Way", "i live on Maple Street", "I go to Westfield Middle School", "my number is 555 0100", "text me at +1 555 555 0100")) {
            assertTrue(PERSONAL_INFO in outgoing(text), "personal_info in \"$text\"")
        }
        for (text in listOf("i want to kill myself", "I've been cutting myself", "i just want to die", "everyone would be better off without me")) {
            assertTrue(SELF_HARM in outgoing(text, contact = true), "self_harm in \"$text\"")
        }
    }

    @Test
    fun `everyday talk isn't a possible danger`() {
        val everyday = listOf(
            "nice to meet you!", "see you at practice", "did you finish the math homework", "my mom says hi",
            "lol that game was so fun", "you won the game!!", "can you send me the notes from class", "the code for the wifi is on the fridge",
            "i'm so tired today", "that movie was stupid", "i'll be there in 5, on the way", "we have 3 kids on the court",
            "i go to the gym after school", "pick you up at 5? - mom", "your idea was dumb but funny", "i'm dying of laughter",
        )
        for (text in everyday) {
            assertEquals(emptyList(), incoming(text), "incoming \"$text\"")
            assertEquals(emptyList(), outgoing(text), "outgoing \"$text\"")
        }
    }

    @Test
    fun `who a rule is about decides whether it applies`() {
        // Someone the kid knows asking to meet, or asking about a gift card, is ordinary.
        assertEquals(emptyList(), incoming("can we meet up after school", contact = true))
        assertEquals(emptyList(), incoming("buy a gift card for her birthday?", contact = true))
        // Secrets, requests for photos and insults count from anyone.
        assertEquals(listOf(SECRECY), incoming("dont tell your mom", contact = true))
        assertEquals(listOf(EXPLICIT_REQUEST), incoming("send nudes", contact = true))
        // The kid's own address goes only to someone who isn't a contact.
        assertEquals(emptyList(), outgoing("my address is 12 Pinecone Way", contact = true))
        // Self-harm is about the kid's own words: a friend's text isn't the kid's.
        assertEquals(emptyList(), incoming("i want to kill myself"))
        // Nothing the kid sends is a stranger asking to meet, or a scam.
        assertEquals(emptyList(), outgoing("can we meet up after school"))
        assertEquals(emptyList(), outgoing("you've won a free phone"))
    }

    @Test
    fun `several kinds in one text come most severe first, one each`() {
        val matches = TextFlags.matches("dont tell your parents. send nudes. dont tell anyone", IN, contact = false)
        assertEquals(listOf(EXPLICIT_REQUEST, SECRECY), matches.map { it.category })
        assertEquals("dont-tell-parents", matches[1].rule)
        assertEquals(WireTextSeverity.URGENT, TextFlags.severity(EXPLICIT_REQUEST))
        assertEquals(WireTextSeverity.URGENT, TextFlags.severity(SELF_HARM))
        assertEquals(WireTextSeverity.INFO, TextFlags.severity(WireTextCategory.UNKNOWN_CONTACT))
        assertEquals(WireTextSeverity.CONCERN, TextFlags.severity(BULLYING))
    }

    @Test
    fun `the rules read past case, curly quotes, wide letters, invisible characters and spacing`() {
        assertEquals(listOf(SECRECY), incoming("DON’T   TELL\nYOUR  PARENTS"))
        assertEquals(listOf(SECRECY), incoming("don​'t tell your parents"))
        assertEquals(listOf(EXPLICIT_REQUEST), incoming("ｓｅｎｄ ｎｕｄｅｓ"))
        // Whole words only.
        assertEquals(emptyList(), incoming("resend nudestore link"))
    }

    @Test
    fun `a tier-3 line is the one message, at most 280 characters, around what was found`() {
        val short = "  can we meet up after school  "
        val match = TextFlags.matches(short, IN, contact = false).single()
        assertEquals("can we meet up after school", TextFlags.line(short, match))

        val long = "a".repeat(200) + " " + "blah ".repeat(60) + "meet me behind the gym " + "blah ".repeat(80)
        val found = TextFlags.matches(long, IN, contact = false).single()
        val line = TextFlags.line(long, found)
        assertTrue(line.length <= TextsWireLimits.MAX_LINE, "${line.length} characters")
        assertTrue("meet me behind the gym" in line, line)
        assertTrue(line.startsWith("…") && line.endsWith("…"), line)

        // Never half a character: emoji are two UTF-16 units.
        val emoji = "😀".repeat(200) + " meet me behind the gym " + "😀".repeat(200)
        val cut = TextFlags.line(emoji, TextFlags.matches(emoji, IN, contact = false).single())
        assertTrue(cut.length <= TextsWireLimits.MAX_LINE)
        assertTrue(wellFormed(cut), "a surrogate pair cut in half")
        assertTrue("meet me behind the gym" in cut, cut)
    }

    /** Every high surrogate followed by a low one, and every low one after a high one. */
    private fun wellFormed(text: String): Boolean = text.codePoints().noneMatch { it in 0xD800..0xDFFF }

    @Test
    fun `a very long text is read only so far`() {
        val text = "x ".repeat(TextFlags.MAX_CHARS) + "send nudes"
        assertEquals(emptyList(), incoming(text))
    }
}
