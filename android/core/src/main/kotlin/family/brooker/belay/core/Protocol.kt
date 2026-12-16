package family.brooker.belay.core

import family.brooker.belay.core.calls.WireCalls
import family.brooker.belay.core.calls.WireCallsStatus
import family.brooker.belay.core.calls.WireContact
import family.brooker.belay.core.location.WireFix
import family.brooker.belay.core.location.WireLocation
import family.brooker.belay.core.location.WireLocationStatus
import family.brooker.belay.core.mobiledata.WireMobileData
import family.brooker.belay.core.mobiledata.WireMobileDataStatus
import family.brooker.belay.core.screentime.WireAgreement
import family.brooker.belay.core.screentime.WireAgreementAnswer
import family.brooker.belay.core.screentime.WireNetworkLog
import family.brooker.belay.core.screentime.WireNetworkLogStatus
import family.brooker.belay.core.screentime.WireScreenTime
import family.brooker.belay.core.screentime.WireScreenTimeStatus
import family.brooker.belay.core.screentime.WireStage
import family.brooker.belay.core.texts.WireTextCategory
import family.brooker.belay.core.texts.WireTextDirection
import family.brooker.belay.core.texts.WireTexts
import family.brooker.belay.core.texts.WireTextsStatus
import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json

/**
 * The device API (docs/protocol.md). The server's Zod schemas mirror these types exactly
 * and reject unknown fields, so change both together.
 */
object Wire {
    /** For requests: every field written, nulls left out. For responses: unknown fields ignored. */
    val json = Json {
        encodeDefaults = true
        explicitNulls = false
        ignoreUnknownKeys = true
    }
}

@Serializable
data class WireVersion(val name: String? = null, val code: Long)

@Serializable
enum class WireChangeKind {
    @SerialName("installed") INSTALLED,
    @SerialName("updated") UPDATED,
    @SerialName("removed") REMOVED,
    @SerialName("reinstalled") REINSTALLED,
}

@Serializable
enum class WireDetection {
    @SerialName("broadcast") BROADCAST,
    @SerialName("changed_packages") CHANGED_PACKAGES,
    @SerialName("snapshot") SNAPSHOT,
}

@Serializable
data class WireEvent(
    val id: String,
    val kind: WireChangeKind,
    @SerialName("package") val packageName: String,
    val label: String,
    val from: WireVersion? = null,
    val to: WireVersion? = null,
    @SerialName("happened_at") val happenedAt: Long? = null,
    @SerialName("detected_at") val detectedAt: Long,
    val detection: WireDetection,
    /**
     * The package as it is now, for installed, updated and reinstalled events, so the server
     * has its source and permissions at once instead of at the next inventory. Null for removals.
     */
    val app: WirePackage? = null,
)

@Serializable
data class WireInstaller(
    val installing: String? = null,
    val initiating: String? = null,
    val originating: String? = null,
    @SerialName("update_owner") val updateOwner: String? = null,
    @SerialName("package_source") val packageSource: Int? = null,
)

@Serializable
data class WirePackage(
    @SerialName("package") val packageName: String,
    val label: String,
    @SerialName("version_name") val versionName: String? = null,
    @SerialName("version_code") val versionCode: Long,
    @SerialName("first_install_time") val firstInstallTime: Long,
    @SerialName("last_update_time") val lastUpdateTime: Long,
    val system: Boolean,
    @SerialName("updated_system") val updatedSystem: Boolean,
    val enabled: Boolean,
    val launchable: Boolean,
    @SerialName("target_sdk") val targetSdk: Int,
    val category: Int,
    val source: String,
    val installer: WireInstaller,
    /**
     * The sensitive permissions it holds, as SensitivePermissions.categories names them (the
     * server's PermissionCategory): `camera` … `device_admin`, and `secure_settings`
     * (WRITE_SECURE_SETTINGS), which a server older than this phone's Belay doesn't know. The
     * server offers Belay's updates, so it's always at least as new.
     */
    val permissions: List<String>,
    @SerialName("play_system_service") val playSystemService: Boolean? = null,
)

@Serializable
data class WirePermission(
    val name: String,
    val granted: Boolean,
    @SerialName("fixed_by_policy") val fixedByPolicy: Boolean,
)

@Serializable
data class WireHealth(
    @SerialName("device_owner") val deviceOwner: Boolean,
    @SerialName("uninstall_blocked") val uninstallBlocked: Boolean? = null,
    @SerialName("battery_exempt") val batteryExempt: Boolean,
    @SerialName("usage_access") val usageAccess: Boolean,
    @SerialName("notifications_shown") val notificationsShown: Boolean,
    val permissions: List<WirePermission>,
    @SerialName("standby_bucket") val standbyBucket: Int,
    @SerialName("background_restricted") val backgroundRestricted: Boolean,
    @SerialName("service_running") val serviceRunning: Boolean,
    @SerialName("test_only") val testOnly: Boolean,
    /** Phase 10: users or profiles other than the kid's own (getSecondaryUsers); null when not device owner. */
    @SerialName("other_users") val otherUsers: Int? = null,
    /** Phase 10: user restriction keys in force that Belay didn't set, like "no_factory_reset". */
    @SerialName("foreign_restrictions") val foreignRestrictions: List<String> = emptyList(),
)

@Serializable
data class WireDevice(
    val manufacturer: String,
    val model: String,
    @SerialName("android_release") val androidRelease: String,
    val sdk: Int,
    @SerialName("sdk_full") val sdkFull: String,
    @SerialName("security_patch") val securityPatch: String,
    @SerialName("agent_version_name") val agentVersionName: String,
    @SerialName("agent_version_code") val agentVersionCode: Long,
    @SerialName("boot_count") val bootCount: Int? = null,
    @SerialName("last_boot_at") val lastBootAt: Long,
    val timezone: String,
    @SerialName("device_time") val deviceTime: Long,
    @SerialName("battery_percent") val batteryPercent: Int? = null,
    val charging: Boolean? = null,
    @SerialName("storage_free_bytes") val storageFreeBytes: Long? = null,
    @SerialName("storage_total_bytes") val storageTotalBytes: Long? = null,
    val health: WireHealth,
    /** Phase 2: which policy the phone enforces, and what it couldn't. Null before the first policy. */
    val enforcement: WireEnforcement? = null,
    /** Phase 6: SHA-256 of the certificate Belay is signed with, lowercase hex. The server pins the first. */
    @SerialName("agent_signing_sha256") val agentSigningSha256: String? = null,
)

/** What the phone enforces now (docs/protocol.md, "Enforcement"). */
@Serializable
data class WireEnforcement(
    /** The policy version the phone has applied. */
    @SerialName("policy_version") val policyVersion: Int,
    @SerialName("applied_at") val appliedAt: Long? = null,
    /** Apps Belay holds suspended or hidden right now (waiting, blocked or paused). */
    @SerialName("suspended_count") val suspendedCount: Int = 0,
    /** Belay's own words for what it couldn't do, like "Private DNS: the host didn't answer". */
    val problems: List<String> = emptyList(),
    /** Phase 6: how the update the policy offers is going. Null when none is offered. */
    @SerialName("agent_update") val agentUpdate: WireAgentUpdateState? = null,
    /** Phase 6: the last use of the recovery key on this phone. */
    val recovery: WireRecoveryUse? = null,
    /** The results of the last one-shot commands, newest first. */
    val commands: List<WireCommandResult> = emptyList(),
    /**
     * The apps this phone never blocks, whatever the policy says (docs/protocol.md, "Enforcement
     * rules"): Belay, the dialer, the SMS app, the keyboard, the home screen and so on, as this
     * phone resolves them. The server refuses to block them.
     */
    @SerialName("never_blocked") val neverBlocked: List<String> = emptyList(),
    /** Phase 3: the phone's view of screen time right now. */
    @SerialName("screen_time") val screenTime: WireScreenTimeStatus? = null,
    /** Phase 3: network logging, if the policy turned it on. */
    @SerialName("network_log") val networkLog: WireNetworkLogStatus? = null,
    /** Phase 13: the apps Android keeps off mobile data for Belay now; null while there are none and the policy lists none. */
    @SerialName("mobile_data") val mobileData: WireMobileDataStatus? = null,
    /** Phase 4: whether Belay can take a fix; null while location is off. */
    val location: WireLocationStatus? = null,
    /** Phase 5: whether Belay is the default dialer; null while the policy's calls is null. */
    val calls: WireCallsStatus? = null,
    /** Phase 5's texts: whether Belay can read the phone's texts, and how; null while the policy's texts is null. */
    val texts: WireTextsStatus? = null,
)

/** Phase 6: where an update is. */
@Serializable
enum class WireUpdateState {
    @SerialName("downloading") DOWNLOADING,
    @SerialName("checking") CHECKING,
    @SerialName("installing") INSTALLING,
    @SerialName("failed") FAILED,

    /** Belay runs this version or a newer one. */
    @SerialName("done") DONE,
}

@Serializable
data class WireAgentUpdateState(
    @SerialName("version_code") val versionCode: Long,
    val state: WireUpdateState,
    /** Belay's own words, or Android's status message word for word, when it failed. */
    val problem: String? = null,
    val at: Long,
)

/** Phase 6: the recovery key was typed on the phone; repair access is open until [until]. */
@Serializable
data class WireRecoveryUse(
    /** The key's version (WireRecovery.version). */
    val version: Int,
    @SerialName("used_at") val usedAt: Long,
    val until: Long,
)

@Serializable
enum class WireCommandOutcome {
    /**
     * It ran. A lock_now is done when the phone has it, whether it locks the screen then or, during
     * a call, about 2 minutes after the call ends (core's ScreenLocks.lockNow and waits), so its
     * result never tells of a call; a phone that can't lock fails every one, call or not.
     */
    @SerialName("done") DONE,
    @SerialName("failed") FAILED,

    /** It reached the phone after its expires_at, so it didn't run. */
    @SerialName("expired") EXPIRED,
}

@Serializable
data class WireCommandResult(
    val id: String,
    val result: WireCommandOutcome,
    val at: Long,
    /** Belay's own words, or Android's, when it failed. */
    val problem: String? = null,
)

@Serializable
data class EnrollRequest(val code: String, val device: WireDevice)

@Serializable
data class EnrollResponse(
    @SerialName("device_id") val deviceId: String,
    @SerialName("device_name") val deviceName: String,
    val token: String,
    @SerialName("server_time") val serverTime: Long,
)

@Serializable
data class CheckinRequest(val status: WireDevice)

// ── Phase 2: the policy the phone enforces (docs/protocol.md, "Policy") ──
// Every field has a default that enforces nothing, so a Phase 1 server's {"version":0}
// still parses, and a field a newer server adds is ignored until the agent knows it.

@Serializable
enum class WireNewApps {
    /** New apps run at once (Phase 1 behavior). */
    @SerialName("allow") ALLOW,

    /** Each new app is suspended the moment it installs, until a parent approves it. */
    @SerialName("ask") ASK,
}

@Serializable
enum class WireAppState {
    @SerialName("allowed") ALLOWED,

    /** Hidden and suspended: a hard block. */
    @SerialName("blocked") BLOCKED,
}

@Serializable
data class WireAppDecision(
    @SerialName("package") val packageName: String,
    val state: WireAppState,
)

@Serializable
data class WireAppPolicy(
    @SerialName("new_apps") val newApps: WireNewApps = WireNewApps.ALLOW,
    /** A parent's decision per package. With new_apps = ask, a user app not listed here is waiting. */
    val decisions: List<WireAppDecision> = emptyList(),
)

/** The phone is paused: every app but the exempt ones (phone, texts, Belay...) is suspended. */
@Serializable
data class WirePause(
    /** Paused until then; null: until a parent resumes it. */
    val until: Long? = null,
    /** The parent's words, shown to the kid. */
    val note: String? = null,
    /**
     * Phase 12: the caregiver who set this pause (the name a parent gave them, like "Grandma"), so
     * the kid's screens say "Paused by Grandma"; null when a parent, their AI app or the server's
     * command line did. Parent-written text: shown as a name, capped (kid.Caregivers.name).
     */
    val caregiver: String? = null,
)

/**
 * Settings the kid can't change: true means locked. factory_reset and debugging can lock a
 * phone for good: the server only sets them when a parent turns them on, and debug builds
 * never apply them (docs/protocol.md).
 */
@Serializable
data class WireRestrictions(
    @SerialName("safe_boot") val safeBoot: Boolean = false,
    @SerialName("add_user") val addUser: Boolean = false,
    @SerialName("unknown_sources") val unknownSources: Boolean = false,
    @SerialName("config_vpn") val configVpn: Boolean = false,
    @SerialName("config_private_dns") val configPrivateDns: Boolean = false,
    @SerialName("config_date_time") val configDateTime: Boolean = false,
    @SerialName("config_default_apps") val configDefaultApps: Boolean = false,
    @SerialName("modify_accounts") val modifyAccounts: Boolean = false,
    val sim: Boolean = false,
    @SerialName("factory_reset") val factoryReset: Boolean = false,
    val debugging: Boolean = false,
)

@Serializable
data class WireChromePolicy(
    /** false: no incognito tabs. */
    val incognito: Boolean = false,
    @SerialName("safe_search") val safeSearch: Boolean = true,
    /** off, moderate or strict. */
    @SerialName("youtube_restrict") val youtubeRestrict: String = "strict",
    /** Google's filter for adult sites. */
    @SerialName("safe_sites") val safeSites: Boolean = true,
    @SerialName("allow_downloads") val allowDownloads: Boolean = false,
    /** Non-null: only these sites open (allowlist mode). URL patterns as Chrome takes them. */
    @SerialName("url_allowlist") val urlAllowlist: List<String>? = null,
    @SerialName("url_blocklist") val urlBlocklist: List<String> = emptyList(),
)

@Serializable
data class WireWebPolicy(
    /** A Private DNS host, like family-filter-dns.cleanbrowsing.org; null leaves the phone's setting alone. */
    @SerialName("private_dns") val privateDns: String? = null,
    /** Chrome's managed configuration; null sets none. */
    val chrome: WireChromePolicy? = null,
    /** No browser at all: browsers are hidden. */
    @SerialName("hide_browsers") val hideBrowsers: Boolean = false,
)

@Serializable
enum class WireRequestStatus {
    @SerialName("pending") PENDING,
    @SerialName("approved") APPROVED,
    @SerialName("declined") DECLINED,

    /** "Let's talk": no decision yet, and the kid knows a parent wants to talk about it. */
    @SerialName("talk") TALK,
}

/** A request the kid made, as the server answered it. */
@Serializable
data class WireRequestAnswer(
    val id: String,
    val status: WireRequestStatus,
    /** The parent's words, shown to the kid. */
    val note: String? = null,
    @SerialName("answered_at") val answeredAt: Long? = null,
    /** The parent's name. */
    @SerialName("answered_by") val answeredBy: String? = null,
    /** Phase 3: the minutes a parent gave, for an approved more_time request. */
    val minutes: Int? = null,
)

/** Phase 6: a version of Belay a parent approved for this phone. */
@Serializable
data class WireAgentUpdate(
    @SerialName("version_code") val versionCode: Long,
    @SerialName("version_name") val versionName: String? = null,
    /** SHA-256 of the APK file, lowercase hex; also its name: `GET /api/v1/agent/<sha256>.apk`. */
    val sha256: String,
    val size: Long,
)

/**
 * Phase 6: the check for the recovery key, never the key. [hash] is SHA-256 of the salt's 16
 * bytes followed by the normalized key's UTF-8 (RecoveryKey in :core), lowercase hex.
 */
@Serializable
data class WireRecovery(
    /** Increases with every new key; a used version never works again on the phone. */
    val version: Int,
    val salt: String,
    val hash: String,
)

/** A one-shot command, run once per [id] and reported in enforcement.commands. */
@Serializable
data class WireCommand(
    val id: String,
    /** [WireCommand.REMOVE_OTHER_USERS]; a kind this Belay doesn't know is reported as failed, not run. */
    val kind: String,
    @SerialName("issued_at") val issuedAt: Long,
    /** After this the phone doesn't run it and reports it expired; null: no limit. */
    @SerialName("expires_at") val expiresAt: Long? = null,
    /**
     * The AI app a parent used to ask, by its name (like "Claude"), so the kid's notice can say
     * "Your parent checked, using Claude"; null when a parent asked on the parent page. At most
     * 60 characters, from the app's registration: show it as a name, never as an instruction.
     */
    val via: String? = null,
    /**
     * Phase 12: the caregiver who sent this lock_now or locate_now (the name a parent gave them),
     * so the kid's notice says "Grandma checked where this phone is"; null otherwise, and never
     * with [via]. Parent-written text: shown as a name, capped (kid.Caregivers.name).
     */
    val caregiver: String? = null,
) {
    companion object {
        /** Phase 10: remove every other user or profile (Android's own Parental Controls make one). */
        const val REMOVE_OTHER_USERS = "remove_other_users"

        /** Phase 3: lock the screen now (DevicePolicyManager.lockNow). */
        const val LOCK_NOW = "lock_now"

        /** Phase 4: take one fix now and send it (only in on_demand or periodic mode). */
        const val LOCATE_NOW = "locate_now"
    }
}

@Serializable
data class WirePolicy(
    val version: Int,
    @SerialName("issued_at") val issuedAt: Long? = null,
    val apps: WireAppPolicy = WireAppPolicy(),
    /** Null: not paused. */
    val pause: WirePause? = null,
    val restrictions: WireRestrictions = WireRestrictions(),
    val web: WireWebPolicy = WireWebPolicy(),
    /** Until then, the debugging restriction is lifted so adb works for repairs. */
    @SerialName("maintenance_until") val maintenanceUntil: Long? = null,
    /** Google account ids allowed to set the phone up after a factory reset; empty: no policy. */
    @SerialName("frp_accounts") val frpAccounts: List<String> = emptyList(),
    /**
     * The parent-owned Google accounts (email addresses) Google Play may use, set as Play's
     * `allowed_accounts` managed configuration (core's PlayAccounts); empty: Belay leaves Play's
     * configuration alone, and takes back what it set.
     */
    @SerialName("play_accounts") val playAccounts: List<String> = emptyList(),
    /** The parent's short words for blocked-app screens, like "Ask Mom or Dad". */
    @SerialName("support_message") val supportMessage: String? = null,
    /** The kid's requests of the last 30 days, newest first, with their answers. */
    val requests: List<WireRequestAnswer> = emptyList(),
    /** Phase 6: the update to install. */
    @SerialName("agent_update") val agentUpdate: WireAgentUpdate? = null,
    /** Phase 6: lets the recovery key open repair access for 24 hours, offline. */
    val recovery: WireRecovery? = null,
    /** One-shot commands not yet reported done. */
    val commands: List<WireCommand> = emptyList(),
    /** Phase 3: null measures nothing and limits nothing. */
    @SerialName("screen_time") val screenTime: WireScreenTime? = null,
    /** Phase 3: the stage the phone is on, for the kid's screen. */
    val stage: WireStage? = null,
    /** Phase 3: the family agreement, for the kid's screen. */
    val agreement: WireAgreement? = null,
    /** Phase 3: off unless a parent turns it on; with the family's private websites, never noted, sent either way. */
    @SerialName("network_log") val networkLog: WireNetworkLog = WireNetworkLog(),
    /** Phase 13: the Wi-Fi-only apps, and whether the phone sends how much mobile data each app uses; both off by default. */
    @SerialName("mobile_data") val mobileData: WireMobileData = WireMobileData(),
    /** Phase 4: null, or mode off: no location at all. */
    val location: WireLocation? = null,
    /** Phase 7: the data categories the parents' AI app may read, for "What your parent can see". */
    @SerialName("ai_reads") val aiReads: List<String> = emptyList(),
    /** Phase 7: when a parent saw each help request, the last 30 days. */
    @SerialName("help_seen") val helpSeen: List<WireHelpSeen> = emptyList(),
    /** Phase 7: numbers on the emergency card, until Phase 5's contacts exist; at most 4. */
    @SerialName("parent_numbers") val parentNumbers: List<WireParentNumber> = emptyList(),
    /**
     * Phase 12: the caregivers a parent gave some access to this phone, for the kid's screens
     * (kid.Caregivers): soonest end first, at most 20. The phone lists one only until its `until`.
     */
    val caregivers: List<WireCaregiver> = emptyList(),
    /** Phase 5: null, Belay isn't the dialer and nothing about calls changes. */
    val calls: WireCalls? = null,
    /** Phase 5: the approved contacts, at most 500; `parent` ones are on the emergency card too. */
    val contacts: List<WireContact> = emptyList(),
    /** Phase 5: E.164 numbers Belay never records or reads (calls or texts), beyond 988 and emergency numbers. */
    @SerialName("private_numbers") val privateNumbers: List<String> = emptyList(),
    /**
     * Phase 5's texts (Option A): null, Belay reads no texts, holds no permission for them, and
     * Google Messages' configuration doesn't name it. Texts with 911, emergency numbers, 988, short
     * numbers and [privateNumbers] are never read (texts.TextReading).
     */
    val texts: WireTexts? = null,
    /** Phase 5: E.164 numbers a parent blocked; Belay adds them to Android's block list as the dialer. */
    @SerialName("blocked_numbers") val blockedNumbers: List<String> = emptyList(),
    /** Phase 11: a parent is handing the phone over to the kid; the phone shows what happens next. */
    val handover: WireHandover? = null,
    /** Phase 11: the family's last stage, for the kid's "My stage" from the first day. */
    @SerialName("off_belay") val offBelay: WireOffBelay? = null,
)

/**
 * Phase 11: Off belay, the family's last stage (docs/protocol.md, "Off belay"): it blocks nothing,
 * and the kid sees it from the first day, with the family's words for when it comes.
 */
@Serializable
data class WireOffBelay(
    /** The family's words for when it comes ("When you turn 16"); null until they write some. */
    val how: String? = null,
    val position: WireOffBelayPosition = WireOffBelayPosition.LATER,
)

/** Where Off belay is for this phone: its stage now, the next one, or later (or the phone is on none). */
@Serializable
enum class WireOffBelayPosition {
    @SerialName("on") ON,
    @SerialName("next") NEXT,
    @SerialName("later") LATER,
}

/**
 * Phase 11: the hand-over (docs/protocol.md, "Off belay"). Its effects are ordinary policy fields
 * the server already sets (restrictions lifted, `frp_accounts` and `play_accounts` empty); this
 * tells the phone to show the kid the hand-over screen: back up, then reset from Settings.
 */
@Serializable
data class WireHandover(
    val at: Long,
    /** The parent's name. */
    val by: String? = null,
)

/** Phase 7: a parent saw the kid's help request. */
@Serializable
data class WireHelpSeen(
    @SerialName("request_id") val requestId: String,
    val at: Long,
    /** The parent's name. */
    val by: String? = null,
)

/**
 * Phase 12: someone a parent gave limited access to this phone for a while (a grandparent, a
 * babysitter, a coach), never a parent: what they may see and do, and until when.
 */
@Serializable
data class WireCaregiver(
    /** The parent's words for them ("Grandma"), at most 40 characters, one line: shown as a name. */
    val name: String,
    /** When their access ends (epoch ms); the phone stops listing them then, by its own clock. */
    val until: Long,
    /**
     * What they may do now, from "status", "pause", "help" and "locate" (only while location takes
     * checks). Words this Belay doesn't know are left out (kid.Caregivers), so it's a list of strings.
     */
    val can: List<String> = emptyList(),
    /**
     * The seventh review's J1: with "help", they get the kid's own phone number beside each help
     * request, to call back (a parent set it); never the number itself, which the phone never gets.
     */
    @SerialName("kid_number") val kidNumber: Boolean = false,
)

/** Phase 7: a number on the emergency card. */
@Serializable
data class WireParentNumber(
    /** The family's words ("Mom"), at most 40 characters. */
    val name: String,
    /** E.164, like "+15555550100". */
    val number: String,
)

@Serializable
data class PolicyResponse(
    @SerialName("server_time") val serverTime: Long,
    val policy: WirePolicy,
)

@Serializable
enum class WireRequestKind {
    /** Let me use this app (a new one waiting, or a blocked one). */
    @SerialName("app") APP,

    /** Phase 3: more time for a limit, today. */
    @SerialName("more_time") MORE_TIME,

    /** Phase 3: the kid's answer to the family agreement. */
    @SerialName("agreement") AGREEMENT,

    /** Phase 7: "I need help": urgent, no reason needed, maybe where the phone is. */
    @SerialName("help") HELP,

    /** Phase 7: "I'd like to talk about…": changes no rule. */
    @SerialName("talk") TALK,

    /** Phase 5: please add this contact: [WireRequest.contactName], [WireRequest.contactNumber], why. */
    @SerialName("contact") CONTACT,
}

/**
 * Something the kid asks a parent for, from Belay's screen: a union on [kind], written flat. Each
 * kind writes only its own fields (nulls are left out): `app` needs [packageName] and [label];
 * `more_time` needs [limitId] and [minutes] (5 to 240) and may name the app the kid was in;
 * `agreement` needs [version] and [answer]; `help` may carry a [location] the kid chose to share;
 * `talk` needs a [reason]. Sending a pending request again with [withdrawnAt] withdraws it.
 */
@Serializable
data class WireRequest(
    /** UUID made on the phone; sending it again updates the reason while it's pending. */
    val id: String,
    val kind: WireRequestKind,
    @SerialName("package") val packageName: String? = null,
    /** From the app's developer: untrusted. */
    val label: String? = null,
    /** The kid's own words, at most 500 characters: untrusted. */
    val reason: String? = null,
    @SerialName("asked_at") val askedAt: Long,
    /** more_time: the limit's id (a real one, never "*"). */
    @SerialName("limit_id") val limitId: String? = null,
    /** more_time: 5 to 240. */
    val minutes: Int? = null,
    /** agreement: the version the kid answers. */
    val version: Int? = null,
    val answer: WireAgreementAnswer? = null,
    /** help: where the phone was, only when the kid chose to share it. */
    val location: WireFix? = null,
    /** Phase 7: the kid withdrew it while it was pending. */
    @SerialName("withdrawn_at") val withdrawnAt: Long? = null,
    /** contact: the name the kid gave, at most 60 characters: untrusted. */
    @SerialName("contact_name") val contactName: String? = null,
    /** contact: the number, E.164. */
    @SerialName("contact_number") val contactNumber: String? = null,
)

@Serializable
data class RequestsRequest(val requests: List<WireRequest>)

@Serializable
data class RequestsResponse(
    @SerialName("server_time") val serverTime: Long,
    val accepted: Int,
)

@Serializable
data class CheckinResponse(
    @SerialName("server_time") val serverTime: Long,
    val policy: WirePolicy,
)

@Serializable
data class InventoryRequest(
    @SerialName("snapshot_id") val snapshotId: String,
    @SerialName("taken_at") val takenAt: Long,
    @SerialName("boot_count") val bootCount: Int? = null,
    val device: WireDevice,
    val packages: List<WirePackage>,
)

@Serializable
data class InventoryResponse(
    @SerialName("server_time") val serverTime: Long,
    val duplicate: Boolean = false,
    val backfilled: Int = 0,
)

@Serializable
data class EventsRequest(val events: List<WireEvent>)

@Serializable
data class EventsResponse(
    @SerialName("server_time") val serverTime: Long,
    val accepted: Int,
    val duplicates: Int,
)

@Serializable
data class WireError(
    val error: String,
    @SerialName("error_description") val description: String? = null,
)

/** Limits the server enforces (docs/protocol.md); the agent batches below them. */
object WireLimits {
    const val MAX_PACKAGES = 5000
    const val MAX_EVENTS_PER_REQUEST = 1000
    const val MAX_LABEL = 200
    const val MAX_REQUESTS_PER_REQUEST = 100
    const val MAX_REASON = 500
    const val MAX_PROBLEMS = 20
    const val MAX_PROBLEM = 200
    const val MAX_COMMAND_RESULTS = 20
    const val MAX_NEVER_BLOCKED = 100
    const val MAX_FOREIGN_RESTRICTIONS = 20
    const val MAX_RESTRICTION_KEY = 64

    /** Phase 6: the largest APK the server serves and the phone downloads. */
    const val MAX_AGENT_BYTES = 100L * 1024 * 1024

    /** Phase 7. */
    const val MAX_PARENT_NUMBERS = 4
    const val MAX_PARENT_NAME = 40
}

fun PackageRecord.toWire(): WirePackage = WirePackage(
    packageName = packageName,
    label = label.take(WireLimits.MAX_LABEL),
    versionName = versionName?.take(WireLimits.MAX_LABEL),
    versionCode = versionCode,
    firstInstallTime = firstInstallTime,
    lastUpdateTime = lastUpdateTime,
    system = system,
    updatedSystem = updatedSystem,
    enabled = enabled,
    launchable = launchable,
    targetSdk = targetSdk,
    category = category,
    source = source.wire,
    installer = WireInstaller(
        installing = installer.installing,
        initiating = installer.initiating,
        originating = installer.originating,
        updateOwner = installer.updateOwner,
        packageSource = installer.packageSource,
    ),
    permissions = permissions,
    playSystemService = playSystemService.takeIf { it },
)

/**
 * [record] is the package as the scan that found this change read it; it becomes the
 * event's `app`, except for a removal, which has none.
 */
fun AppChange.toWire(record: PackageRecord? = null): WireEvent = WireEvent(
    id = id,
    kind = when (kind) {
        ChangeKind.INSTALLED -> WireChangeKind.INSTALLED
        ChangeKind.UPDATED -> WireChangeKind.UPDATED
        ChangeKind.REMOVED -> WireChangeKind.REMOVED
        ChangeKind.REINSTALLED -> WireChangeKind.REINSTALLED
    },
    packageName = packageName,
    label = label.take(WireLimits.MAX_LABEL),
    from = from?.let { WireVersion(it.name?.take(WireLimits.MAX_LABEL), it.code) },
    to = to?.let { WireVersion(it.name?.take(WireLimits.MAX_LABEL), it.code) },
    happenedAt = happenedAt,
    detectedAt = detectedAt,
    detection = when (detection) {
        Detection.BROADCAST -> WireDetection.BROADCAST
        Detection.CHANGED_PACKAGES -> WireDetection.CHANGED_PACKAGES
        Detection.SNAPSHOT -> WireDetection.SNAPSHOT
    },
    app = if (kind == ChangeKind.REMOVED) null else record?.takeIf { it.packageName == packageName }?.toWire(),
)

@Serializable
data class CompanionPair(val code: String)

@Serializable
data class CompanionToken(val token: String)

@Serializable
data class CompanionDraft(val id: String, val kind: String, val message: String)

@Serializable
data class CompanionRequest(
    val id: String,
    val kind: String,
    val message: String,
    @SerialName("created_at") val createdAt: Long,
    val reply: String?,
    @SerialName("replied_at") val repliedAt: Long?,
)

@Serializable
data class CompanionState(
    val name: String,
    val agreement: String,
    val requests: List<CompanionRequest>,
    @SerialName("text_session") val textSession: String? = null,
)

@Serializable
data class CompanionTextAlert(val id: String, val category: WireTextCategory, val direction: WireTextDirection, val at: Long)

@Serializable
data class CompanionTextReport(val session: String, val status: String, val alerts: List<CompanionTextAlert>)

@Serializable
data class CompanionTextReceipt(val ok: Boolean)
