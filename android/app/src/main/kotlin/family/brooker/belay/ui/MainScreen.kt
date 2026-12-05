package family.brooker.belay.ui

import android.content.Context
import android.text.format.DateUtils
import android.text.format.Formatter
import androidx.compose.animation.Crossfade
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import family.brooker.belay.AgentView
import family.brooker.belay.BuildConfig
import family.brooker.belay.DebugTools
import family.brooker.belay.R
import family.brooker.belay.core.AppChange
import family.brooker.belay.core.ChangeKind
import family.brooker.belay.core.Detection
import family.brooker.belay.core.Heartbeat
import family.brooker.belay.core.PackageRecord
import family.brooker.belay.core.UpdateRecord
import family.brooker.belay.core.WireAgentUpdate
import family.brooker.belay.core.WireDevice
import family.brooker.belay.core.WireUpdateState
import family.brooker.belay.core.calls.CallContacts
import family.brooker.belay.core.kid.Caregivers
import family.brooker.belay.core.kid.Home
import family.brooker.belay.core.kid.HomeInput
import family.brooker.belay.core.kid.HomeState
import family.brooker.belay.core.kid.OffBelay
import family.brooker.belay.core.screentime.LocalTimes
import family.brooker.belay.core.screentime.WireIfUnmeasured
import family.brooker.belay.core.texts.TextsWork
import family.brooker.belay.enforce.KidView
import family.brooker.belay.health.Health
import family.brooker.belay.health.HealthReader
import family.brooker.belay.inventory.Collectors
import family.brooker.belay.settings.Connection
import java.time.ZoneId

/** Where a screen is shown (ui/Screens.kt), and what moves between screens. */
class Navigation(
    val screen: Screen,
    val go: (Screen) -> Unit,
    /** The help request the kid just sent, for the Help screen; null before one. */
    val helpId: String?,
    val onHelpSent: (String) -> Unit,
)

/**
 * [connection] is null while it loads; [waiting] is how many outbox items wait to be sent;
 * [unsentRequests] the requests with a send still waiting. Phase 7 makes the cards screens:
 * - Home: the phone's state in one line and what works now (Phase 5's texts: 988's card, for a day
 *   after a text that needed it), "I need help", the emergency card,
 *   today's screen time (Phase 3), where this phone is (Phase 4), the apps waiting for a parent,
 *   and the other screens;
 * - My requests: "Talk to my parent", apps a parent blocked, and every request with its answer;
 * - My stage: the stage and the family agreement (Phase 3);
 * - This phone's rules; What your parent can see (with where it goes, and the recent app
 *   changes); What Belay told your parent; Help; and About Belay, with the setup checks, the phone,
 *   Belay's version and Recovery, and the background checks.
 * [askFor]: a limit to ask more time for at once (a time's-up notification's "Ask for more time").
 *
 * Each screen is a list of cards under Belay's mark (ui/Kit.kt), and one screen cross-fades into
 * the next. Home keeps its place while another screen is open; another screen opens at its top.
 */
@Composable
fun MainScreen(
    view: AgentView?,
    connection: Connection?,
    waiting: Int,
    unsentRequests: Set<String>,
    onAsk: Ask,
    screenTime: ScreenTimeActions,
    kidActions: KidActions,
    navigation: Navigation,
    askFor: String?,
    onAsked: () -> Unit,
    onConnect: () -> Unit,
    onAllowBattery: () -> Unit,
    onRelease: (() -> Unit)?,
    onRecovery: () -> Unit,
) {
    val context = LocalContext.current
    // Debug builds only: a test that's on is in "What your parent can see" too (DebugTools; none in release builds).
    val testing = DebugTools.canSee(context).collectAsStateWithLifecycle().value
    val homeList = rememberLazyListState()
    Surface(Modifier.fillMaxSize(), color = MaterialTheme.colorScheme.background) {
        Crossfade(navigation.screen, Modifier.fillMaxSize(), animationSpec = BelayTheme.motion.fade(), label = "screen") { screen ->
            BelayList(if (screen == Screen.HOME) homeList else rememberLazyListState()) {
                card("header") { Header(screen, onBack = { navigation.go(Screen.HOME) }) }
                if (view == null || connection == null) {
                    card("loading") { Loading() }
                    return@BelayList
                }
                val kid = view.kid
                val words = KidWords(context) { kid.labels[it] ?: it }
                val helpSent: (String) -> Unit = { id ->
                    navigation.onHelpSent(id)
                    navigation.go(Screen.HELP)
                }
                // Phase 11: Off belay, last on My stage from the first day.
                val offBelay = OffBelay.line(kid.policy, kid.plan)
                // Phase 12: who else a parent gave some access to this phone, until when (by this phone's clock).
                val caregivers = Caregivers.current(kid.policy, System.currentTimeMillis())
                when (screen) {
                    Screen.HOME -> {
                        // Phase 11: while a parent hands the phone over, what happens next comes first.
                        kid.policy?.handover?.let { handover -> card("handover") { HandoverCard(handover) } }
                        card("now") { HomeStateCard(home(kid), words) }
                        // Phase 5's texts: 988's card, for a day after a text the kid sent needed it.
                        if (TextsWork.card988Showing(kid.card988At, System.currentTimeMillis())) {
                            card("988") { Card988(kid.policy?.texts?.selfHarmAlerts == true, kidActions) }
                        }
                        kid.plan?.pause?.let { pause -> card("paused") { PausedBanner(pause) } }
                        card("help") { HelpButton { kidActions.askHelp(null, false) { id -> if (id != null) helpSent(id) } } }
                        card("emergency") { EmergencyCard(CallContacts.emergencyCard(kid.policy), kidActions) }
                        // Phase 5: Belay's dialer, while the family has calls on.
                        if (kid.policy?.calls != null) card("calls") { NavRow(stringResource(R.string.calls_open)) { kidActions.openCalls() } }
                        if (kid.screenTime != null) card("today") { TodayCard(kid, unsentRequests, screenTime, askFor, onAsked) }
                        if (showsLocation(kid)) card("location") { LocationCard(kid, view.told, words) { navigation.go(Screen.TOLD) } }
                        if (caregivers.isNotEmpty()) card("caregivers") { CaregiversHomeCard(caregivers, words) { navigation.go(Screen.CAN_SEE) } }
                        if (kid.plan?.waiting.orEmpty().isNotEmpty()) card("waiting") { WaitingCard(kid, unsentRequests, onAsk) }
                        val stage = kid.policy?.stage != null || kid.policy?.agreement != null || offBelay != null
                        card("more") { MoreInBelay(stage, navigation.go) }
                    }
                    Screen.REQUESTS -> {
                        card("talk") { TalkCard(kidActions) }
                        if (kid.plan?.waiting.orEmpty().isNotEmpty()) card("waiting") { WaitingCard(kid, unsentRequests, onAsk) }
                        if (kid.plan?.blocked.orEmpty().isNotEmpty()) card("blocked") { BlockedCard(kid, unsentRequests, onAsk) }
                        card("requests") { RequestsCard(kid, unsentRequests, words, kidActions) }
                    }
                    Screen.STAGE -> {
                        if (kid.policy?.stage != null) card("stage") { StageCard(kid) }
                        offBelay?.let { line -> card("off-belay") { OffBelayCard(line) } }
                        if (kid.policy?.agreement != null) card("agreement") { AgreementCard(kid, unsentRequests, screenTime) }
                    }
                    Screen.RULES -> {
                        card("rules") { RulesCard(kid) }
                        // Phase 13: the apps that work only on Wi-Fi, each by name.
                        if (kid.wifiOnly.isNotEmpty()) card("wifi-only") { WifiOnlyCard(kid) }
                    }
                    Screen.CAN_SEE -> {
                        card("can-see") {
                            CanSeeCard(Collectors.categories(kid.policy) { hhmm -> clock(words, hhmm) } + testing, connection, kid.policy?.aiReads.orEmpty())
                        }
                        if (caregivers.isNotEmpty()) card("caregivers") { CaregiversCard(caregivers, words) }
                        card("connection") { ConnectionCard(connection, waiting, onConnect) }
                        card("changes") { ChangesCard(view.changes, view.inventory) }
                    }
                    Screen.TOLD -> {
                        if (showsLocation(kid)) card("location") { LocationCard(kid, view.told, words) { navigation.go(Screen.TOLD) } }
                        card("told") { ToldCard(view.told, words) }
                    }
                    Screen.HELP -> card("help") { HelpScreen(kid, unsentRequests, navigation.helpId, words, kidActions, helpSent) }
                    Screen.ABOUT -> {
                        card("status") { StatusCard(view) }
                        card("connection") { ConnectionCard(connection, waiting, onConnect) }
                        card("checks") { ChecksCard(view.health, onAllowBattery) }
                        card("phone") { PhoneCard(view.health, view.device) }
                        card("self") { SelfCard(view.health, view.inventory[context.packageName], view.update, kid.policy?.agentUpdate, onRecovery) }
                        card("background") { HeartbeatsCard(view.heartbeats) }
                        if (onRelease != null && view.health.deviceOwner) card("release") { ReleaseButton(onRelease) }
                    }
                }
            }
        }
    }
}

/** Home's one line and what works now, from the last step (core's kid.Home). */
private fun home(kid: KidView): HomeState {
    val decision = kid.screenTime?.decision
    val screenTime = kid.policy?.screenTime
    return Home.of(
        HomeInput(
            pause = kid.plan?.pause,
            schedules = decision?.schedules.orEmpty(),
            limits = decision?.limits.orEmpty(),
            unmeasured = decision?.measured == false,
            unmeasuredPauses = screenTime?.ifUnmeasured == WireIfUnmeasured.PAUSE_LIMITED,
            lost = kid.policy?.location?.lost != null,
            held = kid.plan?.waiting.orEmpty().size + kid.plan?.blocked.orEmpty().size,
            exempt = screenTime?.exempt.orEmpty(),
            now = System.currentTimeMillis(),
            zone = ZoneId.systemDefault(),
        ),
    )
}

/** A policy's "HH:MM" the way the kid's phone shows times. */
private fun clock(words: KidWords, hhmm: String): String = LocalTimes.clock(hhmm)?.let(words::time) ?: hhmm

/**
 * The top of each screen. Home: Belay's mark beside "This phone is managed by your parent.", which
 * stays the first thing on it, and what Belay is. Every other screen: Back, the mark, and its name.
 */
@Composable
private fun Header(screen: Screen, onBack: () -> Unit) {
    if (screen == Screen.HOME) {
        Column(Modifier.padding(top = 12.dp, bottom = 4.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(14.dp)) {
                BelayMark(44.dp)
                Text(stringResource(R.string.main_title), style = MaterialTheme.typography.headlineSmall, modifier = Modifier.weight(1f))
            }
            Text(stringResource(R.string.main_intro), style = MaterialTheme.typography.bodyLarge, color = BelayTheme.colors.ink2)
        }
    } else {
        Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                QuietButton("‹ " + stringResource(R.string.back), onBack, QuietEdge)
                Spacer(Modifier.weight(1f))
                BelayMark(32.dp)
            }
            Text(stringResource(screenTitle(screen)), style = MaterialTheme.typography.headlineMedium)
        }
    }
}

private fun screenTitle(screen: Screen): Int = when (screen) {
    Screen.HOME -> R.string.main_title
    Screen.REQUESTS -> R.string.screen_requests
    Screen.STAGE -> R.string.screen_stage
    Screen.RULES -> R.string.screen_rules
    Screen.CAN_SEE -> R.string.screen_can_see
    Screen.TOLD -> R.string.screen_told
    Screen.HELP -> R.string.screen_help
    Screen.ABOUT -> R.string.screen_about
}

/** While Belay's state loads. */
@Composable
private fun Loading() {
    val c = BelayTheme.colors
    LinearProgressIndicator(Modifier.fillMaxWidth().padding(vertical = 8.dp), color = c.accent, trackColor = c.sunken)
}

/** "More in Belay": Home's way to the other screens, in one card. */
@Composable
private fun MoreInBelay(stage: Boolean, go: (Screen) -> Unit) {
    Column(Modifier.padding(top = 8.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
        Text(stringResource(R.string.home_more), style = MaterialTheme.typography.titleMedium, modifier = Modifier.padding(horizontal = 4.dp))
        val screens = listOfNotNull(
            Screen.REQUESTS,
            Screen.STAGE.takeIf { stage },
            Screen.RULES,
            Screen.CAN_SEE,
            Screen.TOLD,
            Screen.HELP,
            Screen.ABOUT,
        )
        NavList(screens.map { screen -> stringResource(screenTitle(screen)) to { go(screen) } })
    }
}

@Composable
private fun StatusCard(view: AgentView) {
    val apps = view.inventory.values
    BelayCard(tint = if (view.health.deviceOwner) Tint.SAGE else Tint.BUTTER) {
        if (view.health.deviceOwner) {
            CardTitle(stringResource(R.string.status_set_up))
        } else {
            CardTitle(stringResource(R.string.status_not_set_up))
            Text(stringResource(R.string.status_not_set_up_detail), style = MaterialTheme.typography.bodyMedium)
        }
        val launchable = apps.count { it.launchable }
        Text(
            pluralStringResource(R.plurals.apps_launchable, launchable, launchable),
            style = MaterialTheme.typography.bodyMedium,
        )
        Note(pluralStringResource(R.plurals.packages_total, apps.size, apps.size))
    }
}

/** Which server, if any; what was sent and what waits. */
@Composable
private fun ConnectionCard(connection: Connection, waiting: Int, onConnect: () -> Unit) {
    KidCard(stringResource(R.string.section_connection)) {
        when {
            connection.connected -> {
                Text(stringResource(R.string.connection_connected, connection.host.orEmpty()), style = MaterialTheme.typography.bodyLarge)
                connection.deviceName?.let {
                    Text(stringResource(R.string.connection_device_name, it), style = MaterialTheme.typography.bodyMedium)
                }
                Text(
                    connection.lastSyncAt?.let { stringResource(R.string.connection_last_sync, formatTime(it)) }
                        ?: stringResource(R.string.connection_never_synced),
                    style = MaterialTheme.typography.bodyMedium,
                )
                Text(
                    if (waiting == 0) {
                        stringResource(R.string.connection_nothing_waiting)
                    } else {
                        pluralStringResource(R.plurals.connection_waiting, waiting, waiting)
                    },
                    style = MaterialTheme.typography.bodyMedium,
                )
                if (connection.lastFailureAt != null) Note(stringResource(R.string.connection_trouble))
            }
            connection.enrolled -> {
                Text(stringResource(R.string.connection_disconnected), style = MaterialTheme.typography.bodyLarge)
                Text(stringResource(R.string.connection_disconnected_detail), style = MaterialTheme.typography.bodyMedium)
                SecondaryButton(stringResource(R.string.connection_connect_again), onConnect)
            }
            else -> {
                Text(stringResource(R.string.connection_none), style = MaterialTheme.typography.bodyLarge)
                Text(stringResource(R.string.connection_none_detail), style = MaterialTheme.typography.bodyMedium)
                PrimaryButton(stringResource(R.string.connection_connect), onConnect)
            }
        }
        Note(stringResource(R.string.connection_version, BuildConfig.VERSION_NAME))
    }
}

@Composable
private fun ChangesCard(changes: List<AppChange>, inventory: Map<String, PackageRecord>) {
    KidCard(stringResource(R.string.section_changes)) {
        if (changes.isEmpty()) Text(stringResource(R.string.no_changes), style = MaterialTheme.typography.bodyMedium)
        changes.forEachIndexed { i, change ->
            if (i > 0) Hairline()
            Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
                Text("${kindLabel(change.kind)} · ${change.label}", style = MaterialTheme.typography.bodyLarge)
                val version = when {
                    change.from != null && change.to != null && change.from != change.to -> "${change.from} → ${change.to}"
                    else -> (change.to ?: change.from)?.toString().orEmpty()
                }
                // Where it came from, while it's still installed (removed apps have no source).
                val source = inventory[change.packageName]?.takeIf { change.kind != ChangeKind.REMOVED }?.source
                Note(
                    listOf(formatTime(change.happenedAt ?: change.detectedAt), detectionLabel(change.detection), version)
                        .filter { it.isNotBlank() }.joinToString(" · "),
                )
                if (source != null) Note("from ${source.description}")
                Code(change.packageName)
            }
        }
    }
}

@Composable
private fun ChecksCard(health: Health, onAllowBattery: () -> Unit) {
    KidCard(stringResource(R.string.section_checks)) {
        Check(stringResource(R.string.check_device_owner), health.deviceOwner)
        Check(stringResource(R.string.check_uninstall_blocked), health.uninstallBlocked == true)
        Check(stringResource(R.string.check_notifications), health.notificationsShown)
        health.permissions.forEach { p ->
            // A permission Belay's own policy denies (texts, calls or location while they're off) is
            // as it should be, so its cross is grey, not red.
            Check(
                stringResource(R.string.check_permission, p.name) + if (p.fixedByPolicy) " (locked by policy)" else "",
                p.granted,
                expected = p.fixedByPolicy,
            )
        }
        Check(stringResource(R.string.check_battery), health.batteryExempt) {
            if (!health.batteryExempt) QuietButton(stringResource(R.string.fix_battery), onAllowBattery)
        }
        Check(stringResource(R.string.check_usage_access), health.usageAccess)
        Check(
            stringResource(R.string.check_service) + (health.serviceRunningSince?.let { " since ${formatTime(it)}" } ?: ""),
            health.serviceRunningSince != null,
        )
        Hairline()
        Fact("Standby bucket", HealthReader.bucketName(health.standbyBucket))
        Fact("Background restricted", if (health.backgroundRestricted) "yes" else "no")
        Fact(stringResource(R.string.check_other_users), health.otherUsers?.toString() ?: stringResource(R.string.unknown))
        Fact(
            stringResource(R.string.check_foreign_restrictions),
            health.foreignRestrictions.joinToString(", ").ifEmpty { stringResource(R.string.none) },
        )
    }
}

@Composable
private fun PhoneCard(health: Health, device: WireDevice) {
    KidCard(stringResource(R.string.section_phone)) {
        val phone = health.phone
        val context = LocalContext.current
        Fact("Model", "${phone.manufacturer} ${phone.model}")
        Fact("Android", "${phone.androidRelease} (API ${phone.sdk})")
        Fact("Security update", phone.securityPatch)
        Fact("Boot count", health.bootCount?.toString() ?: "unavailable")
        Fact("Last restart", formatTime(health.lastBootAt))
        val percent = device.batteryPercent
        Fact(
            stringResource(R.string.phone_battery),
            when {
                percent == null -> stringResource(R.string.unknown)
                device.charging == true -> stringResource(R.string.phone_battery_charging, percent)
                else -> stringResource(R.string.phone_battery_value, percent)
            },
        )
        val free = device.storageFreeBytes
        val total = device.storageTotalBytes
        Fact(
            stringResource(R.string.phone_storage),
            if (free == null || total == null) {
                stringResource(R.string.unknown)
            } else {
                stringResource(R.string.phone_storage_value, Formatter.formatShortFileSize(context, free), Formatter.formatShortFileSize(context, total))
            },
        )
        Fact(stringResource(R.string.phone_time_zone), device.timezone)
    }
}

/**
 * About Belay: its version and where it came from, how an update a parent chose is going
 * (Phase 6), and Recovery, for a parent whose Belay server is gone.
 */
@Composable
private fun SelfCard(health: Health, self: PackageRecord?, update: UpdateRecord?, offer: WireAgentUpdate?, onRecovery: () -> Unit) {
    KidCard(stringResource(R.string.section_self)) {
        Fact("Version", health.agentVersion + if (health.testOnly) ", debug (test-only)" else ", release")
        if (self != null) {
            Fact("Came from", self.source.description)
            Fact("installing", self.installer.installing ?: "none")
            Fact("initiating", self.installer.initiating ?: "none")
            Fact("update owner", self.installer.updateOwner ?: "none")
            Fact("package source", self.installer.packageSource?.toString() ?: "n/a")
        }
        UpdateLine(update, offer)
        SecondaryButton(stringResource(R.string.recovery_button), onRecovery)
        Note(stringResource(R.string.recovery_button_hint))
    }
}

/** Only what Belay did: an update it installed, or one the policy still offers. */
@Composable
private fun UpdateLine(update: UpdateRecord?, offer: WireAgentUpdate?) {
    if (update == null) return
    val offered = offer?.sha256 == update.sha256
    val words = when {
        update.state == WireUpdateState.DONE && update.installed && update.versionCode == BuildConfig.VERSION_CODE.toLong() ->
            stringResource(R.string.parent_updated, BuildConfig.VERSION_NAME)
        !offered -> return
        update.state == WireUpdateState.DOWNLOADING -> stringResource(R.string.about_update_downloading)
        update.state == WireUpdateState.CHECKING -> stringResource(R.string.about_update_checking)
        update.state == WireUpdateState.INSTALLING -> stringResource(R.string.about_update_installing)
        update.state == WireUpdateState.FAILED -> stringResource(R.string.about_update_failed)
        else -> return
    }
    Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
        Text(words, style = MaterialTheme.typography.bodyMedium)
        Note(formatTime(update.at))
    }
}

@Composable
private fun HeartbeatsCard(heartbeats: List<Heartbeat>) {
    KidCard(stringResource(R.string.section_background)) {
        Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
            heartbeats.forEach { beat ->
                Note("${formatTime(beat.at)} · ${beat.trigger}" + (beat.note?.let { ": $it" } ?: ""))
            }
        }
    }
}

@Composable
private fun ReleaseButton(onRelease: () -> Unit) {
    var confirming by remember { mutableStateOf(false) }
    SecondaryButton(stringResource(R.string.release_button), { confirming = true }, Modifier.fillMaxWidth())
    if (confirming) {
        AlertDialog(
            onDismissRequest = { confirming = false },
            title = { Text(stringResource(R.string.release_confirm_title)) },
            text = { Text(stringResource(R.string.release_confirm_text)) },
            confirmButton = {
                QuietButton(stringResource(R.string.release_confirm_yes), { confirming = false; onRelease() })
            },
            dismissButton = { QuietButton(stringResource(R.string.cancel), { confirming = false }) },
        )
    }
}

/**
 * A setup check: a green tick or a red cross (as words, for TalkBack), what it checks, and a fix. A
 * cross that's [expected] (Belay's own policy holds it that way) is grey.
 */
@Composable
private fun Check(label: String, ok: Boolean, expected: Boolean = false, action: @Composable () -> Unit = {}) {
    val c = BelayTheme.colors
    Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.fillMaxWidth()) {
        Text(
            if (ok) "✓" else "✗",
            color = if (ok) c.ok else if (expected) c.ink3 else c.danger,
            fontWeight = FontWeight.Bold,
            modifier = Modifier.widthIn(min = 24.dp),
        )
        Text(label, style = MaterialTheme.typography.bodyMedium, modifier = Modifier.weight(1f))
        action()
    }
}

@Composable
private fun Fact(label: String, value: String) {
    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(12.dp)) {
        Text(label, style = MaterialTheme.typography.bodyMedium, color = BelayTheme.colors.ink2, modifier = Modifier.weight(1f))
        Text(value, style = MaterialTheme.typography.bodyMedium, fontFamily = FontFamily.Monospace, modifier = Modifier.weight(1f, fill = false))
    }
}

@Composable
private fun kindLabel(kind: ChangeKind): String = stringResource(
    when (kind) {
        ChangeKind.INSTALLED -> R.string.kind_installed
        ChangeKind.UPDATED -> R.string.kind_updated
        ChangeKind.REMOVED -> R.string.kind_removed
        ChangeKind.REINSTALLED -> R.string.kind_reinstalled
    },
)

@Composable
private fun detectionLabel(detection: Detection): String = stringResource(
    when (detection) {
        Detection.BROADCAST -> R.string.detected_broadcast
        Detection.CHANGED_PACKAGES -> R.string.detected_changed_packages
        Detection.SNAPSHOT -> R.string.detected_snapshot
    },
)

@Composable
internal fun formatTime(millis: Long): String = formatTime(LocalContext.current, millis)

internal fun formatTime(context: Context, millis: Long): String = DateUtils.formatDateTime(
    context,
    millis,
    DateUtils.FORMAT_SHOW_DATE or DateUtils.FORMAT_SHOW_TIME or DateUtils.FORMAT_ABBREV_MONTH,
)
