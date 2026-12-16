package family.brooker.belay.core

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue

class CompanionRulesTest {
    @Test
    fun `only the debug emulator can pair over cleartext`() {
        val lab = "http://10.0.2.2:18762"
        assertEquals(lab, CompanionRules.server("$lab/", true))
        assertNull(CompanionRules.server(lab, false))
        for (address in listOf("http://10.0.2.2:18763", "$lab/other", "https://token@example.org", "https://example.org:65536")) {
            assertNull(CompanionRules.server(address, true))
        }
        assertEquals("https://test.invalid", CompanionRules.server("Test.invalid/", false))
        assertEquals("671P3T98", CompanionRules.code("67lp-3t98"))
    }

    @Test
    fun `shortcuts work without a note but an app or agreement needs words`() {
        for (kind in listOf("talk", "help")) assertTrue(CompanionRules.validMessage(kind, ""))
        for (kind in listOf("agreement", "app", "time")) {
            assertFalse(CompanionRules.validMessage(kind, "  "))
            assertTrue(CompanionRules.validMessage(kind, "a".repeat(500)))
        }
        assertFalse(CompanionRules.validMessage("help", "a".repeat(501)))
        assertFalse(CompanionRules.validMessage("policy", "open"))
    }

    @Test
    fun `the standalone contract carries requests and replies without a device policy`() {
        val draft = CompanionDraft("d", "talk", "")
        assertEquals("""{"id":"d","kind":"talk","message":""}""", Wire.json.encodeToString(draft))
        val reply = """{"id":"d","kind":"talk","message":"","created_at":15,"reply":"Yes","replied_at":18}"""
        val state = Wire.json.decodeFromString<CompanionState>("""{"name":"Test","agreement":"","requests":[$reply]}""")
        assertEquals(CompanionRequest("d", "talk", "", 15, "Yes", 18), state.requests.single())
    }
}
