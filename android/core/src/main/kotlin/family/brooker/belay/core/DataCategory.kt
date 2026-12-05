package family.brooker.belay.core

import family.brooker.belay.core.kid.CaregiverCan
import family.brooker.belay.core.kid.ShownCaregiver
import family.brooker.belay.core.location.LocationRules
import family.brooker.belay.core.location.WireLocation
import family.brooker.belay.core.location.WireLocationMode
import family.brooker.belay.core.location.WireLocationProvider
import family.brooker.belay.core.texts.WireTexts

/**
 * A kind of data the agent collects. The kid-facing list "What your parent can see" is
 * built from the categories of the collectors that actually run, so it can't drift from
 * what is collected. The same ids become the AI data scopes on the server.
 */
data class DataCategory(
    val id: String,
    /** Plain words for a 12-year-old. */
    val title: String,
    val details: List<String>,
)

object DataCategories {
    val APPS = DataCategory(
        id = "apps",
        title = "The apps on this phone",
        details = listOf(
            "Each app's name, version and kind (like game or social), when it was installed " +
                "or last updated, and whether it came with the phone",
            "Where each app came from, like the Play Store or a computer",
            // SensitivePermissions.categories, in words.
            "What each app is allowed to use: the camera, microphone, location, contacts, " +
                "texts, call history, photos and media, or nearby devices, and whether it can " +
                "read notifications, use accessibility controls, act as a device admin or change " +
                "protected system settings",
            "When an app is installed, updated or removed",
        ),
    )

    val DEVICE_STATUS = DataCategory(
        id = "device_status",
        title = "How Belay and the phone are doing",
        details = listOf(
            "The phone's model, Android version and security update date, and Belay's version " +
                "and which key it's signed with",
            "Whether Belay is still set up and has the permissions it needs",
            "When the phone last restarted, and how many times it has started",
            "The battery level and whether it's charging, and how much storage is free",
            "The phone's time zone, and its clock, to check that the time is right",
            "Which of your parent's rules Belay is using, how many apps it's holding back, " +
                "which apps it never blocks (like the phone and texting apps), and anything it couldn't do",
            "Whether Belay is the phone's calling app, when your parent turned calls on, and how " +
                "long the phone stayed locked after it restarted, if that was 10 minutes or more " +
                "(Belay can't decide calls until the phone is unlocked)",
            "Whether the SIM card was changed, how many other users or profiles are on the phone, " +
                "and which settings something other than Belay has locked (not the phone number, " +
                "and nothing about what's on them)",
            // Workarounds: reported only while they matter to the rules.
            "Whether this phone's Wi-Fi or mobile network uses a proxy, while your parent has a " +
                "website filter, and whether wireless debugging is on, since both can get around " +
                "your parent's rules (not the proxy's address)",
            "How an update of Belay that your parent chose is going, when the recovery key was " +
                "last used, and whether Belay did what your parent asked, like removing another user",
            // CommandLog and ScreenLocks.lockNow: reported when the phone has it, during a call too.
            "Whether the phone got a screen lock your parent sent in time, and whether it could lock. " +
                "During a call, the screen locks about 2 minutes after the call ends, and Belay doesn't say when that was.",
        ),
    )

    /**
     * Phase 2: what the kid asks a parent for, from Belay's screen; Phase 3 adds more time and the
     * agreement; Phase 7 "I need help" (with where the phone is, only when the kid shares it),
     * "Talk to my parent", and changing or taking back a request.
     */
    val REQUESTS = DataCategory(
        id = "requests",
        title = "What you ask for, and what you write about why",
        details = listOf(
            "Which apps you ask your parent for, and when. When a new app waits for your " +
                "parent, Belay asks for it right away.",
            "What you write in \"Why I want it\", if you write something",
            "When you ask for more time: how many minutes, for which time limit and app, and " +
                "what you write about why",
            "Your answer to your family agreement, and what you write with it",
            "When you tap \"I need help\": that you need help, what you write with it, and where " +
                "this phone is, only if you choose to share it",
            "What you write in \"Talk to my parent\"",
            "When you ask to add a contact: the name and number you give, and what you write about why",
            "When you change what you wrote, or take a request back",
        ),
    )

    /** Phase 5: the calls category's id, which is also the server's AI scope. */
    const val CALLS_ID = "calls"

    /**
     * Phase 5, while the policy's calls has `log` on: the call records Belay sends
     * (POST /api/v1/calls). Calls with 911, Android's emergency numbers, 988 and the family's
     * private numbers are never recorded or sent (core's CallRecords).
     */
    val CALLS = DataCategory(
        id = CALLS_ID,
        title = "Your calls",
        details = listOf(
            "Who you call and who calls you, when, and for how long: the contact's name, or the " +
                "number of someone who isn't one of your contacts (not the number when you call a " +
                "short number, like 211, or a number without its area code)",
            "Calls Belay didn't let through, and why, like a number that isn't in your contacts",
            "Calls that come in after the phone restarts and before you unlock it, from the phone's " +
                "own call history",
            "Never what anyone says. Calls with 911, 988 and the numbers your parent made private " +
                "are never recorded or sent.",
        ),
    )

    /** Phase 5's texts: the category's id, which is also the server's AI scope. */
    const val TEXT_ALERTS_ID = "text_alerts"

    // Phase 5's texts: the category's sentences, each one whole, since the parent page shows the kid's
    // words exactly (server/src/family/texts/words.ts; a server test finds each of its sentences here).
    private const val TEXTS_COUNTED = "How many texts you send and get each day with each contact (or the number, for " +
        "someone who isn't one), and when a number that isn't a contact texts you for the first time."
    private const val TEXTS_NOT_READ = "Belay doesn't read what your texts say."
    private const val TEXTS_KINDS = "Belay reads new texts on this phone with simple rules, looking for possible dangers, " +
        "like a stranger asking to meet. When it finds one, it tells your parent what kind it was. Not your messages."
    private const val TEXTS_KINDS_AND_LINE = "Belay reads new texts on this phone with simple rules, looking for possible " +
        "dangers, like a stranger asking to meet. When it finds one, it tells your parent what kind it was, and sends the " +
        "one message where it found it. Never the rest of the conversation."
    private const val TEXTS_SELF_HARM_TOLD = "If a text you send talks about hurting yourself, Belay shows you 988's " +
        "number, and tells your parent it found that, without the message."
    private const val TEXTS_SELF_HARM_NOT_TOLD = "If a text you send talks about hurting yourself, Belay shows you 988's " +
        "number. It doesn't tell your parent."
    private const val TEXTS_NEVER_READ = "Texts with 988 are never read. Neither are texts with 911 and other emergency " +
        "numbers, short numbers (like a crisis text line's), or the numbers your parent made private."

    /**
     * Phase 5's texts, while the policy's texts is set (Option A): what Belay sends about the kid's
     * texts, by tier (texts.TextsWork), and what it never reads (texts.TextReading). Every sentence
     * says only what the code does: tier 1 reads no text; tiers 2 and 3 read them on the phone, and
     * only tier 3 sends one message, never a self-harm alert's.
     */
    fun textAlerts(texts: WireTexts): DataCategory = DataCategory(
        id = TEXT_ALERTS_ID,
        title = if (texts.level == 1) "Who you text" else "Possible dangers in texts",
        details = if (texts.level == 1) {
            listOf(TEXTS_COUNTED, TEXTS_NOT_READ, TEXTS_NEVER_READ)
        } else {
            listOf(
                TEXTS_COUNTED,
                if (texts.level >= 3) TEXTS_KINDS_AND_LINE else TEXTS_KINDS,
                if (texts.selfHarmAlerts) TEXTS_SELF_HARM_TOLD else TEXTS_SELF_HARM_NOT_TOLD,
                TEXTS_NEVER_READ,
            )
        },
    )

    /** Phase 4: the location category's id, which is also the server's AI scope. */
    const val LOCATION_ID = "location"

    /**
     * Phase 4, while the policy's location is on ([LocationRules.collecting]): where the phone is,
     * as the mode takes it. [clock] shows a policy's "HH:MM" the way the kid's phone shows times.
     */
    fun location(location: WireLocation, clock: (String) -> String): DataCategory {
        val details = mutableListOf<String>()
        val checks = "Where this phone is when your parent checks. You get a notification every time."
        when (location.mode) {
            WireLocationMode.OFF -> {}
            WireLocationMode.ON_DEMAND -> details += checks
            WireLocationMode.PERIODIC -> {
                val every = LocationRules.everyMinutes(location)
                val hours = location.hours
                details += if (hours == null || hours.start == hours.end) {
                    "Where this phone is, every $every minutes, all day"
                } else {
                    "Where this phone is, every $every minutes, between ${clock(hours.start)} and ${clock(hours.end)}"
                }
                val names = LocationRules.places(location).map { it.name.trim() }.filter { it.isNotEmpty() }
                if (names.isNotEmpty()) details += "When you arrive at or leave: ${list(names)}"
                details += checks
            }
        }
        if (location.lost != null) {
            details += "Lost mode: where this phone is every 5 minutes, until your parent turns lost mode off"
        }
        val source = when {
            location.provider == WireLocationProvider.FUSED -> "Android's location service"
            location.fallbackFused -> "the phone's GPS or Android's location service"
            else -> "the phone's GPS"
        }
        details += "How close each check is (like \"within 20 meters\"), that it came from $source, " +
            "and whether an app was faking the location"
        details += "Whether location is on, and whether Belay can use it"
        details += "Where this phone is when you choose to share it with \"I need help\""
        return DataCategory(LOCATION_ID, "Where this phone is", details)
    }

    /** "a", "a and b", "a, b and c". */
    private fun list(parts: List<String>): String = when (parts.size) {
        0 -> ""
        1 -> parts.single()
        else -> parts.dropLast(1).joinToString(", ") + " and " + parts.last()
    }

    /**
     * Phase 3, while the policy's screen_time measures (`measure` on): the usage days Belay
     * sends (POST /api/v1/usage) and the minutes in its report. Its id is the server's AI scope.
     */
    val SCREEN_TIME = DataCategory(
        id = "screen_time",
        title = "How long you use apps",
        details = listOf(
            "How many minutes each app is on your screen each day, and how many times you open it " +
                "(not the phone app, your texting app or the other apps that always work)",
            "How long the screen is on in each hour, and how many times you unlock the phone",
            "When Belay couldn't count, like when usage access was off",
            "How many minutes are used and left on each of your time limits, and when you take " +
                "extra minutes yourself",
        ),
    )

    /**
     * Phase 3, while the policy has screen_time but doesn't measure: Belay counts on the phone to
     * keep the limits, and reports only where each one stands.
     */
    val SCREEN_TIME_LIMITS = DataCategory(
        id = "screen_time",
        title = "Whether your time limits are used up",
        details = listOf(
            "Belay counts how long you use apps, on this phone, to keep your time limits. It " +
                "doesn't send the minutes.",
            "Whether each time limit is open, used up or running on extra time today, and which " +
                "schedule is on",
            "When you take extra minutes yourself, and whether Belay can count (usage access is on)",
        ),
    )

    /** What screen time collects under a policy that [measures] or doesn't. */
    fun screenTime(measures: Boolean): DataCategory = if (measures) SCREEN_TIME else SCREEN_TIME_LIMITS

    /** Phase 13: the mobile data category's id, which is also the server's AI scope. */
    const val MOBILE_DATA_ID = "mobile_data"

    /**
     * Phase 13, while the policy's `mobile_data.measure` is on: how much mobile data each app used
     * each day, and the day's Wi-Fi total, that Belay sends (POST /api/v1/mobile-data), from
     * Android's own accounting (core's DataUse). Wi-Fi-only apps are a rule, not data: they're on
     * the rules screen. Today goes counted up to noon and up to 6 PM, then whole once it's over
     * (mobiledata.DataUseUploads, the seventh review's M3); the parent's AI app reads only whole
     * days (the app's "What your parent can see" says so under this card).
     */
    val MOBILE_DATA = DataCategory(
        id = MOBILE_DATA_ID,
        title = "How much mobile data apps use",
        details = listOf(
            "How much mobile data each app uses each day, like 120 MB",
            "How much the phone uses on Wi-Fi each day, all apps together",
            "Today's so far at noon and at 6 PM, then the whole day once it's over, never hour by hour",
            "How much the phone app, your texting app and Android's own parts use, together and not one by one, " +
                "and how much other devices use through this phone's hotspot",
            "Not which websites or Wi-Fi networks, and nothing you send or get",
        ),
    )

    /** Phase 3: the network category's id, which is also the server's AI scope. */
    const val NETWORK_ID = "network"

    /**
     * Phase 3, while the policy's `network_log` is on: the domains each app looks up, per day, that
     * Belay sends (POST /api/v1/network), reduced on the phone to counts (core's NetworkDigest).
     * With [privateSites] (the family made some websites private, never noted like 988's), it says
     * so, and never which: a parent, or anyone holding the phone, may see this screen, and the kid
     * may use one of them, like a helpline's, privately. It's given no names, so it can't show one.
     */
    fun network(privateSites: Boolean): DataCategory = DataCategory(
        id = NETWORK_ID,
        title = "Which websites and services apps look up, per day",
        details = listOfNotNull(
            "The names of the websites and online services each app looks up, like example.com, and how " +
                "many times a day. Not the pages, messages, searches or anything you type.",
            "Not what the phone app, your texting app or the other apps that always work look up, and " +
                "never 988's websites",
            if (privateSites) {
                "Never the other websites your parent made private. Belay doesn't name them here, so no one " +
                    "who sees this screen can tell which they are. Ask your parent if you want to know."
            } else {
                null
            },
        ),
    )

    /** Phase 12: a caregiver's card isn't a kind of data Belay collects, and no AI scope has this id. */
    const val CAREGIVER_ID = "caregiver"

    /**
     * Phase 12: someone a parent gave some access to this phone for a while (the policy's
     * `caregivers`, kid.Caregivers), for "Caregivers your parent added": their name and until when
     * ([until], in the kid's words, like "Sunday at 6:00 PM"), what they can see and do, each as
     * the server lets them (family/caregivers), and what they never can. With help, whether they
     * get the kid's phone number too ([ShownCaregiver.number], the seventh review's J1).
     */
    fun caregiver(caregiver: ShownCaregiver, until: String): DataCategory = DataCategory(
        id = CAREGIVER_ID,
        title = "${caregiver.name}, until $until",
        details = caregiver.can.map { if (it == CaregiverCan.HELP && caregiver.number) CAREGIVER_HELP_NUMBER else CAREGIVER_CAN.getValue(it) } + CAREGIVER_CANT,
    )

    private const val CAREGIVER_HELP_NUMBER =
        "Gets your \"I need help\" requests, with what you write, where this phone is if you share it, and your phone number, to call you back"

    private val CAREGIVER_CAN = mapOf(
        CaregiverCan.STATUS to "Can see whether this phone is online and when it last connected, its battery, and " +
            "whether it's paused or on a schedule",
        CaregiverCan.PAUSE to "Can pause this phone, or pause it and lock the screen, for up to 4 hours at a time. " +
            "Only your parent can end a pause early.",
        CaregiverCan.HELP to "Gets your \"I need help\" requests, with what you write, and where this phone is if you share it",
        CaregiverCan.LOCATE to "Can check where this phone is right now. You get a notification every time.",
    )

    private val CAREGIVER_CANT = listOf(
        "Can't see your apps, your screen time, your calls, the websites apps look up, or where this phone has been",
        "Can't give you more time or let an app through. Only your parent can.",
    )
}
