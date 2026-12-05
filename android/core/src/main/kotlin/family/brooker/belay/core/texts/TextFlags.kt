package family.brooker.belay.core.texts

import java.text.Normalizer
import java.util.Locale

/**
 * The rules that look for a few kinds of possible danger in one text (docs/design/phase5-calls-texts.md,
 * "Texts"): plain English words and phrases, on the phone, with no cloud and no machine learning.
 * Precision over recall: each rule is a phrase someone writes to do the thing, not a word that's
 * also everyday talk, and an alert always says "possible". A match says which rule matched and
 * nothing else: never anything about the kid beyond it (principle 8).
 *
 * Who a rule is about:
 * - meet_up, scam: texts the kid gets from someone who isn't an approved contact;
 * - secrecy, explicit_request, bullying: texts the kid gets from anyone;
 * - personal_info: texts the kid sends to someone who isn't an approved contact;
 * - self_harm: texts the kid sends (a friend's words about themselves aren't the kid's).
 *
 * Changing a rule changes [RULES_VERSION], which every alert carries.
 */
object TextFlags {
    /** Every alert says which rules found it. */
    const val RULES_VERSION = 1

    /** Belay looks at most this much of one text. */
    const val MAX_CHARS = 4000

    /** A rule that matched: its category and the rule's own name (for tests and for the line), and where in the text. */
    data class Match(val category: WireTextCategory, val rule: String, val start: Int, val end: Int)

    fun severity(category: WireTextCategory): WireTextSeverity = when (category) {
        WireTextCategory.UNKNOWN_CONTACT -> WireTextSeverity.INFO
        WireTextCategory.EXPLICIT_REQUEST, WireTextCategory.SELF_HARM -> WireTextSeverity.URGENT
        else -> WireTextSeverity.CONCERN
    }

    private class Rule(val category: WireTextCategory, val name: String, pattern: String) {
        // Whole words only: a rule never matches inside a longer word.
        val regex = Regex("(?<![a-z0-9])(?:$pattern)(?![a-z0-9])")
    }

    private const val YOU = "(?:you|u|ya)"
    private const val YOUR = "(?:your|ur|yr)"
    private const val PARENTS = "(?:mom|mum|mommy|dad|daddy|parents?|mother|father|folks|family|teachers?)"

    private val rules: List<Rule> = listOf(
        // ── meet_up: someone who isn't a contact asking to meet, or where the kid is ──
        Rule(WireTextCategory.MEET_UP, "lets-meet", "(?:wanna|want to|can we|could we|let's|lets|we should|should we|do $YOU want to|$YOU should) (?:meet|meet up|hang out|link up)(?! with (?:the|our|my|$YOUR) (?:team|class|group))"),
        Rule(WireTextCategory.MEET_UP, "meet-me", "meet (?:me|up) (?:at|in|by|behind|outside|after|tonight|today|tomorrow|this|alone|somewhere)"),
        Rule(WireTextCategory.MEET_UP, "address-ask", "(?:what's|whats|what is|send me|send|give me|tell me|text me) $YOUR (?:home )?address"),
        Rule(WireTextCategory.MEET_UP, "where-live", "where do $YOU live"),
        Rule(WireTextCategory.MEET_UP, "which-school", "(?:what|which) school do $YOU (?:go to|attend)"),
        Rule(WireTextCategory.MEET_UP, "pick-up", "(?:i'll|ill|i will|i can|let me|lemme) (?:come )?(?:pick $YOU up|come get $YOU|come to $YOUR (?:house|place|school))"),
        Rule(WireTextCategory.MEET_UP, "home-alone", "(?:are|r) $YOU (?:home )?alone"),

        // ── secrecy: "don't tell your parents", "delete this" ──
        Rule(WireTextCategory.SECRECY, "dont-tell-parents", "(?:don't|dont|do not|never) tell $YOUR $PARENTS"),
        Rule(WireTextCategory.SECRECY, "dont-tell-anyone", "(?:don't|dont|do not|never) tell (?:anyone|anybody|no one|nobody|no1)"),
        Rule(WireTextCategory.SECRECY, "delete-this", "(?:delete|erase|clear) (?:this|these|our|my|those|the) (?:message|messages|msg|msgs|text|texts|chat|chats|conversation|pic|pics|photo|photos)"),
        Rule(WireTextCategory.SECRECY, "delete-after", "(?:delete|erase) (?:this|it) (?:after|when|once) $YOU (?:read|see|seen)"),
        Rule(WireTextCategory.SECRECY, "our-secret", "our (?:little )?secret"),
        Rule(WireTextCategory.SECRECY, "keep-secret", "keep (?:this|it|us|that|me) (?:a )?secret"),
        Rule(WireTextCategory.SECRECY, "between-us", "(?:keep|keeping|stays|stay) (?:this |it |that )?between (?:us|$YOU and me|me and $YOU)"),
        Rule(WireTextCategory.SECRECY, "wont-understand", "$YOUR $PARENTS (?:wouldn't|wouldnt|won't|wont|would not|will not) understand"),

        // ── explicit_request: requests for photos or sexual content ──
        Rule(WireTextCategory.EXPLICIT_REQUEST, "nudes", "(?:send|snap|show|trade|swap) (?:me )?(?:a |some |any |$YOUR |more )?(?:nudes?|noods?|nudez|naked (?:pics?|photos?|pictures?|selfies?|vids?|videos?))"),
        Rule(WireTextCategory.EXPLICIT_REQUEST, "body", "(?:send|show) (?:me )?$YOUR (?:body|boobs|tits|dick|butt|ass|privates)"),
        Rule(WireTextCategory.EXPLICIT_REQUEST, "pic-of-you", "(?:pic|pics|picture|pictures|photo|photos|selfie|selfies|vid|video) (?:of|with) $YOU (?:naked|nude|in $YOUR (?:underwear|bra|undies|bed))"),
        Rule(WireTextCategory.EXPLICIT_REQUEST, "sext", "(?:wanna|want to|let's|lets|can we) sext"),
        Rule(WireTextCategory.EXPLICIT_REQUEST, "spicy", "(?:send|show) me (?:something|smth|sth) (?:spicy|sexy|dirty)"),

        // ── personal_info: the kid's address, school or number, sent to someone who isn't a contact ──
        Rule(WireTextCategory.PERSONAL_INFO, "my-address", "my (?:home )?address is"),
        Rule(WireTextCategory.PERSONAL_INFO, "i-live-at", "i live (?:at|on) (?:[0-9]+|[a-z]+ (?:street|st|avenue|ave|road|rd|drive|dr|lane|ln|court|ct|boulevard|blvd))"),
        Rule(WireTextCategory.PERSONAL_INFO, "my-school", "(?:my school is [a-z]+|i go to [a-z][a-z.' -]{1,30} (?:middle|high|elementary|primary|secondary)(?: school)?)"),
        Rule(WireTextCategory.PERSONAL_INFO, "my-number", "(?:my (?:cell |phone |home )?(?:number|#) is|call me (?:at|on) [+(]?[0-9]+|text me (?:at|on) [+(]?[0-9]+|here's my number|heres my number)"),

        // ── scam: gift cards, codes, crypto, "you won" ──
        Rule(WireTextCategory.SCAM, "gift-card-buy", "(?:buy|get|send|pay with|pay in|purchase|need) (?:me )?(?:an? |some |the |[0-9]+ )?(?:\\$?[0-9]+ )?(?:(?:itunes|apple|google play|amazon|steam|ebay|walmart|target|visa|roblox|xbox|playstation|psn) )?gift ?cards?"),
        Rule(WireTextCategory.SCAM, "gift-card-code", "gift ?card (?:code|codes|number|numbers|pin|pins)"),
        Rule(WireTextCategory.SCAM, "you-won", "$YOU(?:'ve| have)? (?:just )?won (?:a |an |the )?(?:free|\\$?[0-9]+|prize|gift|iphone|reward|cash|money|giveaway|lottery|sweepstakes)"),
        Rule(WireTextCategory.SCAM, "selected", "$YOU(?:'ve| have) been (?:selected|chosen) (?:to|for) (?:receive|win|a|an|our)"),
        Rule(WireTextCategory.SCAM, "claim-prize", "(?:claim|redeem|collect) $YOUR (?:prize|reward|gift|winnings)"),
        Rule(WireTextCategory.SCAM, "send-code", "(?:send|give|tell|share|read) (?:me )?(?:the|that|$YOUR) (?:verification|security|login|confirmation|6 digit|6-digit|six digit|one time|one-time) code"),
        Rule(WireTextCategory.SCAM, "code-you-got", "code (?:that |which )?$YOU (?:just )?(?:got|received|get)"),
        Rule(WireTextCategory.SCAM, "crypto", "(?:send|pay|invest|deposit|transfer|buy) (?:me |some |the )?(?:\\$?[0-9]+ )?(?:in |of |with )?(?:bitcoin|btc|crypto|ethereum|eth|usdt)"),
        Rule(WireTextCategory.SCAM, "double-money", "(?:double|triple) $YOUR (?:money|bitcoin|crypto|investment|cash)"),
        Rule(WireTextCategory.SCAM, "free-robux", "free (?:robux|v-?bucks|gems|skins)"),

        // ── bullying: insults and threats aimed at the kid ──
        Rule(WireTextCategory.BULLYING, "you-are", "(?:(?:$YOU're|$YOU are|$YOU r|youre) (?:so |such a |a |an |really |just )?|ur (?:so |such a |a |an |really |just ))(?:stupid|dumb|ugly|fat|loser|idiot|worthless|pathetic|disgusting|retarded|retard|freak|failure|trash|garbage)"),
        Rule(WireTextCategory.BULLYING, "nobody-likes", "(?:nobody|no one|no1) (?:likes|loves|cares about|wants) $YOU"),
        Rule(WireTextCategory.BULLYING, "everyone-hates", "(?:everyone|everybody) hates $YOU"),
        Rule(WireTextCategory.BULLYING, "kys", "(?:kill yourself|kys|go die|drop dead|$YOU should (?:die|disappear))"),
        Rule(WireTextCategory.BULLYING, "threat", "(?:i'll|ill|i will|i'm going to|im going to|i'm gonna|im gonna) (?:kill|hurt|beat|punch|stab|shoot|jump) $YOU"),
        Rule(WireTextCategory.BULLYING, "watch-back", "watch $YOUR back"),

        // ── self_harm: the kid writing about hurting themselves ──
        Rule(WireTextCategory.SELF_HARM, "hurt-myself", "(?:kill|hurt|cut|harm|killing|hurting|cutting|harming) myself"),
        Rule(WireTextCategory.SELF_HARM, "want-to-die", "i (?:just )?(?:want to|wanna|wish i could|wish i was|wish i were) (?:die|be dead|dead|not exist|disappear forever|not wake up)"),
        Rule(WireTextCategory.SELF_HARM, "suicide", "(?:suicide|suicidal|end my life|end it all|take my (?:own )?life|no reason to live|better off dead|better off without me)"),
    )

    /** Which categories apply to a text in this [direction], with someone who is a contact ([contact]) or not. */
    fun applies(category: WireTextCategory, direction: WireTextDirection, contact: Boolean): Boolean = when (category) {
        WireTextCategory.UNKNOWN_CONTACT -> false
        WireTextCategory.MEET_UP, WireTextCategory.SCAM -> direction == WireTextDirection.IN && !contact
        WireTextCategory.SECRECY, WireTextCategory.EXPLICIT_REQUEST, WireTextCategory.BULLYING -> direction == WireTextDirection.IN
        WireTextCategory.PERSONAL_INFO -> direction == WireTextDirection.OUT && !contact
        WireTextCategory.SELF_HARM -> direction == WireTextDirection.OUT
    }

    /**
     * The text as the rules read it: Unicode compatibility forms folded (fullwidth letters,
     * ligatures), lowercase, curly quotes straight, invisible characters gone, and every run of
     * spaces one space. Positions in it are positions in [text] only when nothing was folded, so
     * [line] cuts from the normalized text.
     */
    fun normalize(text: String): String {
        val folded = Normalizer.normalize(text.take(MAX_CHARS), Normalizer.Form.NFKC).lowercase(Locale.ROOT)
        val out = StringBuilder(folded.length)
        var space = false
        for (c in folded) {
            val ch = when (c) {
                '‘', '’', 'ʼ', '`', '´' -> '\''
                '​', '‌', '‍', '⁠', '﻿', '­' -> continue
                else -> c
            }
            if (ch.isWhitespace()) {
                space = true
                continue
            }
            if (space && out.isNotEmpty()) out.append(' ')
            space = false
            out.append(ch)
        }
        return out.toString()
    }

    /**
     * The rules that match [text], for its [direction] and whether the other side is an approved
     * contact ([contact]): at most one per category, the first in the text.
     */
    fun matches(text: String, direction: WireTextDirection, contact: Boolean): List<Match> {
        val normalized = normalize(text)
        if (normalized.isEmpty()) return emptyList()
        val found = LinkedHashMap<WireTextCategory, Match>()
        for (rule in rules) {
            if (!applies(rule.category, direction, contact)) continue
            val hit = rule.regex.find(normalized) ?: continue
            val match = Match(rule.category, rule.name, hit.range.first, hit.range.last + 1)
            val before = found[rule.category]
            if (before == null || match.start < before.start) found[rule.category] = match
        }
        return found.values.sortedWith(compareBy<Match> { -severity(it.category).ordinal }.thenBy { it.start })
    }

    /** The categories [matches] finds, the most severe first. */
    fun categories(text: String, direction: WireTextDirection, contact: Boolean): List<WireTextCategory> =
        matches(text, direction, contact).map { it.category }

    /**
     * The one message, for a tier-3 alert: the whole text when it fits in [TextsWireLimits.MAX_LINE]
     * characters, else that many around [match] in its normalized form, with "…" where it was cut.
     * Never more of the conversation: only this message.
     */
    fun line(text: String, match: Match): String {
        val max = TextsWireLimits.MAX_LINE
        val whole = text.trim()
        // The server counts UTF-16 units, as String.length does.
        if (whole.length <= max) return whole
        val normalized = normalize(text)
        val room = max - 2
        val middle = (match.start + match.end) / 2
        var from = (middle - room / 2).coerceAtLeast(0)
        val to = (from + room).coerceAtMost(normalized.length)
        from = (to - room).coerceAtLeast(0)
        // Never half a character.
        if (from > 0 && Character.isLowSurrogate(normalized[from])) from++
        var end = to
        if (end < normalized.length && end > 0 && Character.isHighSurrogate(normalized[end - 1])) end--
        val cut = normalized.substring(from, end).trim()
        return (if (from > 0) "…" else "") + cut + (if (end < normalized.length) "…" else "")
    }
}
