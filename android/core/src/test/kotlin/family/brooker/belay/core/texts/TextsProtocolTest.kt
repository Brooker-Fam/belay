package family.brooker.belay.core.texts

import family.brooker.belay.core.DataCategories
import family.brooker.belay.core.PolicyResponse
import family.brooker.belay.core.Wire
import family.brooker.belay.core.WireEnforcement
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.jsonObject
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue

class TextsProtocolTest {
    private fun obj(json: String): JsonObject = Json.parseToJsonElement(json).jsonObject

    @Test
    fun `a policy without texts reads none`() {
        val policy = Wire.json.decodeFromString(PolicyResponse.serializer(), """{"server_time":1,"policy":{"version":0}}""").policy
        assertNull(policy.texts)
        val texts = Wire.json.decodeFromString(WireTexts.serializer(), "{}")
        assertEquals(WireTexts(via = WireTextsVia.ARCHIVAL, tier = 1, selfHarmAlerts = false), texts)
    }

    @Test
    fun `a texts policy parses with the server's names`() {
        val json = """{"server_time":5,"policy":{"version":21,"private_numbers":["+15555550150"],
            "texts":{"via":"archival","tier":3,"self_harm_alerts":true}}}"""
        val policy = Wire.json.decodeFromString(PolicyResponse.serializer(), json).policy
        assertEquals(WireTexts(WireTextsVia.ARCHIVAL, 3, selfHarmAlerts = true), policy.texts)
        assertEquals(listOf("+15555550150"), policy.privateNumbers)
        // Option B's value parses too; this version reads as with archival, and says so.
        val later = Wire.json.decodeFromString(WireTexts.serializer(), """{"via":"sms_app","tier":2}""")
        assertEquals(WireTextsVia.SMS_APP, later.via)
        assertEquals(1, WireTexts(tier = 0).level)
        assertEquals(1, WireTexts(tier = 4).level)
    }

    @Test
    fun `counts, alerts and the report use the server's names`() {
        val stat = WireTextStat("2026-12-05", contactId = "c-sam", sent = 2, received = 3)
        val alert = WireTextAlert(
            "8e0c5a4e-2f7b-4b8e-9d3c-000000000001", 7, WireTextCategory.EXPLICIT_REQUEST, WireTextSeverity.URGENT,
            WireTextDirection.IN, number = "+15555550123", rulesVersion = TextFlags.RULES_VERSION,
        )
        val sent = obj(Wire.json.encodeToString(TextsRequest.serializer(), TextsRequest(listOf(stat), listOf(alert))))
        assertEquals(setOf("stats", "alerts"), sent.keys)
        assertEquals(setOf("day", "contact_id", "sent", "received"), (sent["stats"] as JsonArray).single().jsonObject.keys)
        val wired = (sent["alerts"] as JsonArray).single().jsonObject
        assertEquals(setOf("id", "at", "category", "severity", "direction", "number", "rules_version"), wired.keys)
        assertEquals("\"explicit_request\"", wired["category"].toString())
        assertEquals("\"urgent\"", wired["severity"].toString())
        assertEquals("\"in\"", wired["direction"].toString())
        val withLine = obj(Wire.json.encodeToString(WireTextAlert.serializer(), alert.copy(line = "the one message")))
        assertTrue("line" in withLine.keys)

        val report = obj(
            Wire.json.encodeToString(
                WireEnforcement.serializer(),
                WireEnforcement(policyVersion = 21, texts = WireTextsStatus(reading = false, via = WireTextsVia.ARCHIVAL, problem = "Belay can't read texts")),
            ),
        )
        assertEquals(setOf("reading", "via", "problem"), (report["texts"] as JsonObject).keys)
        val answer = Wire.json.decodeFromString(TextsResponse.serializer(), """{"server_time":9,"accepted":2}""")
        assertEquals(TextsResponse(9, 2), answer)
    }

    @Test
    fun `the kid's words say what each tier sends, and that 988 is never read`() {
        fun words(texts: WireTexts) = DataCategories.textAlerts(texts).details.joinToString(" ")
        val one = words(WireTexts(tier = 1))
        val two = words(WireTexts(tier = 2))
        val three = words(WireTexts(tier = 3, selfHarmAlerts = true))
        assertEquals(DataCategories.TEXT_ALERTS_ID, DataCategories.textAlerts(WireTexts()).id)
        for (details in listOf(one, two, three)) assertTrue(details.contains("Texts with 988 are never read"), details)
        assertTrue(one.contains("doesn't read what your texts say"))
        assertFalse(one.contains("possible danger"))
        assertTrue(two.contains("Not your messages"))
        assertTrue(two.contains("doesn't tell your parent"), "self-harm alerts are off")
        assertTrue(three.contains("the one message"))
        assertTrue(three.contains("without the message"), "a self-harm alert never has the words")
    }
}
