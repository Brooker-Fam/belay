package family.brooker.belay.core.texts

import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable

// Phase 5's texts half of the device API (docs/protocol.md, "Texts"), with core/Protocol.kt's
// conventions: snake_case names, and every policy field defaults to collecting the least. Protocol.kt's
// WirePolicy (`texts`) and WireEnforcement (`texts`) carry these; server/src/device/schemas.ts mirrors
// them. 911, Android's emergency numbers and 988 are never read, in code (TextReading), never in the
// policy, so no policy or server bug can make Belay read them.

/** How Belay reads texts. */
@Serializable
enum class WireTextsVia {
    /**
     * Option A: Google Messages stays the texting app and names Belay its archival app (platform
     * notes T8); Belay reads the phone's message store, SMS and MMS, and the chat (RCS) messages
     * Google Messages writes there for it.
     */
    @SerialName("archival") ARCHIVAL,

    /** Option B, not built yet: Belay as the texting app (SMS and MMS only). This version reads as with archival, and says so. */
    @SerialName("sms_app") SMS_APP,
}

/**
 * The policy's `texts`. Null: Belay reads no texts, holds no permission for them, and Google
 * Messages' configuration doesn't name it. [tier]: 1, counts per contact per day and new numbers
 * that text the kid, no content (Belay doesn't read what a text says); 2, also each possible danger's
 * kind, never the words; 3, also the one message where Belay found it, at most 280 characters (never
 * a self-harm alert's). [selfHarmAlerts]: a parent hears that Belay found a possible self-harm phrase
 * (its kind only); the kid sees 988's card whatever this says.
 */
@Serializable
data class WireTexts(
    val via: WireTextsVia = WireTextsVia.ARCHIVAL,
    val tier: Int = 1,
    @SerialName("self_harm_alerts") val selfHarmAlerts: Boolean = false,
) {
    /** The tier as Belay uses it: 1 to 3, the least for anything else. */
    val level: Int get() = tier.takeIf { it in 1..3 } ?: 1
}

/**
 * `enforcement.texts`: whether Belay can read the phone's texts, how, and Belay's own words for a
 * problem (no permission; Google Messages missing or not the texting app; its archival not taken).
 */
@Serializable
data class WireTextsStatus(
    val reading: Boolean,
    val via: WireTextsVia,
    val problem: String? = null,
)

/** The kinds of possible danger (docs/design/phase5-calls-texts.md, "Texts"). */
@Serializable
enum class WireTextCategory {
    /** The first text from a number that isn't an approved contact (no content read). */
    @SerialName("unknown_contact") UNKNOWN_CONTACT,

    /** Someone who isn't a contact asking to meet, or where the kid lives or goes to school. */
    @SerialName("meet_up") MEET_UP,

    /** "Don't tell your parents", "delete this". */
    @SerialName("secrecy") SECRECY,

    /** A request for photos or sexual content. */
    @SerialName("explicit_request") EXPLICIT_REQUEST,

    /** The kid sending an address, a school or a phone number to someone who isn't a contact. */
    @SerialName("personal_info") PERSONAL_INFO,

    /** Gift cards, codes, crypto, "you won". */
    @SerialName("scam") SCAM,

    /** Insults and threats aimed at the kid. */
    @SerialName("bullying") BULLYING,

    /** The kid writing about hurting themselves. */
    @SerialName("self_harm") SELF_HARM,
}

@Serializable
enum class WireTextSeverity {
    @SerialName("info") INFO,
    @SerialName("concern") CONCERN,
    @SerialName("urgent") URGENT,
}

@Serializable
enum class WireTextDirection {
    @SerialName("in") IN,
    @SerialName("out") OUT,
}

/**
 * One day's counts with one contact, or one number that isn't a contact's (POST /api/v1/texts). The
 * phone sends the day's totals so far: a newer one replaces the server's, so it's idempotent. Never
 * texts with 911, an emergency number, 988, a short number or a private number: Belay never reads them.
 */
@Serializable
data class WireTextStat(
    /** The phone's local day, YYYY-MM-DD. */
    val day: String,
    @SerialName("contact_id") val contactId: String? = null,
    /** E.164, only when [contactId] is null. */
    val number: String? = null,
    val sent: Int = 0,
    val received: Int = 0,
)

/**
 * A possible danger Belay found in one text (POST /api/v1/texts, idempotent by [id]). [line] only at
 * tier 3, at most 280 characters of that one message (never a self-harm alert's): the kid's or the
 * other person's words, so the server and MCP treat it as untrusted.
 */
@Serializable
data class WireTextAlert(
    /** UUID made on the phone. */
    val id: String,
    /** When the text was sent or received, by the phone's clock. */
    val at: Long,
    val category: WireTextCategory,
    val severity: WireTextSeverity,
    val direction: WireTextDirection,
    @SerialName("contact_id") val contactId: String? = null,
    /** E.164, only when [contactId] is null. */
    val number: String? = null,
    @SerialName("rules_version") val rulesVersion: Int,
    val line: String? = null,
)

@Serializable
data class TextsRequest(
    val stats: List<WireTextStat> = emptyList(),
    val alerts: List<WireTextAlert> = emptyList(),
)

@Serializable
data class TextsResponse(
    @SerialName("server_time") val serverTime: Long,
    val accepted: Int,
)

object TextsWireLimits {
    const val MAX_BODY_BYTES = 128 * 1024

    /** A tier-3 line, at most. */
    const val MAX_LINE = 280

    /** The server takes at most this many of each in one request. */
    const val MAX_STATS_PER_REQUEST = 500
    const val MAX_ALERTS_PER_REQUEST = 200

    /** A day's count with one contact, at most (the server's limit). */
    const val MAX_COUNT = 100_000
}
