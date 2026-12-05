package family.brooker.belay.enforce

import android.content.Context
import android.os.SystemClock
import android.provider.Settings
import android.util.Log
import family.brooker.belay.Agent
import family.brooker.belay.BuildConfig
import family.brooker.belay.DebugTools
import family.brooker.belay.DeviceOwnerSetup
import family.brooker.belay.R
import family.brooker.belay.calls.CallsStep
import family.brooker.belay.calls.InCall
import family.brooker.belay.core.ActualState
import family.brooker.belay.core.AnsweredRequest
import family.brooker.belay.core.Applied
import family.brooker.belay.core.ApplyOutcome
import family.brooker.belay.core.Boots
import family.brooker.belay.core.CategoryPermissions
import family.brooker.belay.core.Commands
import family.brooker.belay.core.DataCategories
import family.brooker.belay.core.Enforcement
import family.brooker.belay.core.EnforcementChanges
import family.brooker.belay.core.EnforcementPlan
import family.brooker.belay.core.HandoverDone
import family.brooker.belay.core.HandoverFrp
import family.brooker.belay.core.KidRequest
import family.brooker.belay.core.KidRules
import family.brooker.belay.core.NeverBlocked
import family.brooker.belay.core.PackageRecord
import family.brooker.belay.core.PolicyTooLarge
import family.brooker.belay.core.RecoveryRules
import family.brooker.belay.core.Requests
import family.brooker.belay.core.ScreenLocks
import family.brooker.belay.core.SimRules
import family.brooker.belay.core.StepCause
import family.brooker.belay.core.WireCommand
import family.brooker.belay.core.WireEnforcement
import family.brooker.belay.core.WirePolicy
import family.brooker.belay.core.WireRequestKind
import family.brooker.belay.core.Workarounds
import family.brooker.belay.core.kid.Caregivers
import family.brooker.belay.core.location.WireLocationStatus
import family.brooker.belay.core.mobiledata.WifiOnly
import family.brooker.belay.core.screentime.Decision
import family.brooker.belay.core.screentime.KidArg
import family.brooker.belay.core.screentime.LocalTimes
import family.brooker.belay.core.screentime.Notices
import family.brooker.belay.core.screentime.ScreenTimeEnforcement
import family.brooker.belay.core.screentime.ScreenTimeState
import family.brooker.belay.core.screentime.Stages
import family.brooker.belay.core.screentime.UsageLog
import family.brooker.belay.core.screentime.WireScreenTime
import family.brooker.belay.location.LocationStep
import family.brooker.belay.mobiledata.MobileDataStep
import family.brooker.belay.network.NetworkLogStep
import family.brooker.belay.screentime.ScreenTimeStep
import family.brooker.belay.service.ManagedNotice
import family.brooker.belay.service.PauseNotice
import family.brooker.belay.service.ScreenTimeNotice
import family.brooker.belay.service.WaitingNotice
import family.brooker.belay.store.AgentStore
import family.brooker.belay.texts.TextsNotice
import family.brooker.belay.texts.TextsStep
import family.brooker.belay.ui.KidWords
import java.time.ZoneId
import java.util.UUID

/** What the kid's screens show, from the agent's last step. */
data class KidView(
    /** Null before the first policy: Belay enforces nothing yet. */
    val policy: WirePolicy?,
    val plan: EnforcementPlan?,
    val applied: Applied,
    /** Newest first, with the parent's answers: every kind (app, more time, the agreement, help, talk). */
    val requests: List<AnsweredRequest>,
    /** The Private DNS host Belay has set, if any. */
    val privateDns: String?,
    /** Names of the apps the screens mention: from their developers, so untrusted. */
    val labels: Map<String, String>,
    /** Phase 3: screen time today; null while the policy has none. */
    val screenTime: ScreenTimeView? = null,
    /** Phase 4: location as the last step left it (`enforcement.location`); null while location is off. */
    val location: WireLocationStatus? = null,
    /** Phase 13: the apps Android keeps off mobile data for Belay now, as the policy asks (core's WifiOnly.forKid). */
    val wifiOnly: List<String> = emptyList(),
    /** Phase 5's texts: when the kid last needed 988's card (core's TextsWork.card988Showing); null while texts are off. */
    val card988At: Long? = null,
) {
    val rules: List<KidRules.Rule> get() = KidRules.of(policy, plan, applied, privateDns, wifiOnly)
}

/** Phase 3: what the kid's Today screen shows, as the last step decided it. */
data class ScreenTimeView(
    val policy: WireScreenTime,
    val decision: Decision,
    /** What Belay counted, up to the step's read. */
    val usage: UsageLog,
    /** When today began, as the policy counts days. */
    val todayStart: Long,
)

/**
 * The enforcement part of an agent step, on the agent thread, after the inventory is
 * reconciled: run the policy's new one-shot commands (Phase 10), plan from the stored policy
 * (with the recovery key's repair access, Phase 6), count and decide screen time on top
 * (Phase 3), apply only what changed since Belay's record, lock the screen if a command or a
 * schedule says so, make a request for each new waiting app, and record it all in one
 * transaction. Idempotent: a second run with nothing new changes nothing (a command runs once
 * per id, a notice shows once, a lock happens once).
 */
class EnforcementStep(context: Context, private val store: AgentStore) {
    private val app = context.applicationContext

    /**
     * [reportChanged]: the enforcement report the server sees has changed (a check-in tells it).
     * [revoke]: Phase 4, Belay holds a location permission it no longer should (Phase 5: or a call
     * permission, calls being off); the agent step denies it last (Android then restarts Belay).
     * [calls]: Phase 5, what calls' part does after the step is stored (CallsStep.after).
     * [textsMore]: Phase 5's texts, more texts wait than one step reads: another step soon.
     */
    data class Result(
        val view: KidView,
        val reportChanged: Boolean,
        val revoke: Boolean = false,
        val calls: CallsStep.Done? = null,
        val textsMore: Boolean = false,
    )

    /**
     * [inventory] is everything installed, hidden apps included. Every step checks that what
     * Belay holds is still in effect (a reinstall clears a suspension, and Android's own
     * Parental Controls can lift one), so it is applied again. After a boot, a full scan or
     * a change of users ([recheckAll]) the restrictions are checked too, and Private DNS. [cause]:
     * what brought the step (the agent's Trigger), for what only some steps read (core's StepCause).
     */
    fun run(inventory: Map<String, PackageRecord>, recheckAll: Boolean, recheckDns: Boolean, cause: StepCause = StepCause.OTHER): Result {
        val now = System.currentTimeMillis()
        val before = store.applied()
        val reportBefore = lastReport ?: EnforcementReport.of(store, before)
        // The server's last policy answer was too big to read: Belay keeps the last one it read.
        val tooLarge = store.policyTooLarge()
        // With no policy, Belay enforces nothing; if it applied something before (a debug
        // build's test policy), a policy that enforces nothing takes it back. A first policy
        // too big to read is reported the same way: nothing is enforced yet.
        val policy = DebugTools.policyOverride ?: store.policy() ?: WirePolicy(version = 0).takeIf { before.policyVersion != null || tooLarge != null }
        val requests = store.requests()
        val dnsRow = store.privateDns()
        if (policy == null) {
            stopScreenTime()?.let { store.commitEnforcement(null, emptyList(), now, screenTime = it) }
            return Result(KidView(null, null, before, Requests.answered(requests, null), dnsRow?.setHost, labels(inventory, requests, null, null)), false)
        }

        val owner = DeviceOwnerSetup.isDeviceOwner(app)
        // Phase 10: one-shot commands first, once per id: removing another user changes the plan.
        // Phase 3's lock_now waits until the rest is applied.
        val log = store.commandLog()
        val commandPlan = Commands.plan(policy.commands, log.doneIds, now, CommandRunner.RUNS)
        val runner = CommandRunner(app)
        val results = runner.run(commandPlan, owner, now)
        val enforcer = Enforcer(app)
        val actual = if (owner) {
            enforcer.actual(
                suspended = before.suspended.filterTo(HashSet()) { it in inventory },
                hidden = before.hidden.filterTo(HashSet()) { it in inventory },
                locks = if (recheckAll) before.locks else emptySet(),
            )
        } else {
            ActualState()
        }
        val (applied, gone) = Enforcement.reconcile(before, inventory.keys, actual)
        if (owner) enforcer.forget(gone)
        lost(before, applied, gone)

        val roles = PhoneFacts.roles(app)
        val otherUsers = PhoneFacts.otherUsers(app)
        val phase2 = Enforcement.plan(
            Enforcement.Input(
                policy, inventory, roles, applied, BuildConfig.DEBUG, Enforcer.sdkFull(), now,
                otherUsers = otherUsers,
                // Phase 6: the recovery key's repair access lifts debugging and factory reset.
                recoveryUntil = RecoveryRules.openUntil(store.recovery(), now),
            ),
        )
        // Phase 3: screen time counted and decided on top, so one diff applies both. If that
        // fails, Phase 2's rules still apply, and the problem is reported.
        val screenTimeStep = policy.screenTime?.let { ScreenTimeStep(app, store) }
        var screenTimeProblem: String? = null
        val read = policy.screenTime?.let { screenTime ->
            try {
                screenTimeStep?.read(screenTime, inventory, roles, applied, phase2)
            } catch (e: RuntimeException) {
                Log.e(Agent.TAG, "screen time couldn't be worked out", e)
                screenTimeProblem = "Belay couldn't work out screen time: ${e.javaClass.simpleName}."
                null
            }
        }
        val plan = when {
            read != null -> ScreenTimeEnforcement.merge(phase2, read.decision)
            // It failed: what screen time held stays held until a step works it out again.
            policy.screenTime != null -> ScreenTimeEnforcement.keep(phase2, applied)
            else -> phase2
        }
        val changes = Enforcement.changes(plan, applied)
        val outcome = if (owner) enforcer.apply(changes) else notDeviceOwner(changes)
        var next = Enforcement.after(applied, plan, changes, outcome, now)
        if (owner) {
            val message = plan.supportMessage ?: app.getString(R.string.support_message_default)
            next = next.copy(supportMessage = enforcer.supportMessage(message, applied.supportMessage))
            PrivateDns.want(app, plan.privateDns, dnsRow, now, recheck = recheckDns || recheckAll)
        }

        // Phase 3: lock the screen for lock_now commands and for a schedule that locks as it
        // starts, now that the rest is applied; then the notices, and the usage to send. Nothing
        // here may stop what was applied from being recorded below. Every lock waits while a call
        // is on (core's ScreenLocks), asked only when one is due: a lock_now's and a schedule's for
        // a call Telecom has, or one only the audio mode shows for at most 30 minutes; lost mode's
        // only for a call Telecom has. A lock_now is reported when the phone has it, a call on or
        // not, and its lock stays due until a step with no call on (core's ScreenLocks.lockNow).
        // Each lock a call held off waits 2 minutes more once none is on (core's
        // ScreenLocks.waits: the sixth review's I1, so a 988 call that dropped can be made again).
        // Whether Belay can lock at all comes first, from what a call doesn't change (the sixth
        // review's G2): when it can't, no lock waits for a call, a lock_now is failed and a
        // schedule's lock problem is recorded as it comes, call or not, and the phone reports it
        // all the while (below), so neither a result nor a problem says when a call was on.
        val cannotLock = ScreenLock.cannotLock(app, owner)
        val bootCount = bootCount()
        val bootAt = now - SystemClock.elapsedRealtime()
        val lockNowDue = log.lockDue?.takeIf { Boots.same(it.bootCount, it.bootAt, bootCount, bootAt) } != null
        val callWaits by lazy { InCall.waits(app, now, heldOff = lockNowDue) }
        val lockWaitsForCall by lazy { cannotLock == null && callWaits.lock }
        val lostLockWaits by lazy { cannotLock == null && callWaits.lost }
        val locking = runner.lockNow(commandPlan, owner, log.lockDue, bootCount, bootAt, cannotLock) { lockWaitsForCall }
        val lockResults = locking.results
        val lockNowWaits = locking.due != null
        // Phase 4: location's part: the fixes the collector took, locate_now, the periodic and lost
        // mode fixes due, keep_on and lost mode. If it fails, the rest is still recorded.
        val locationStep = LocationStep(app, store)
        val located = try {
            locationStep.run(policy, commandPlan.run.filter { it.kind == WireCommand.LOCATE_NOW }, owner, requests, now) { lostLockWaits }
        } catch (e: RuntimeException) {
            Log.e(Agent.TAG, "location's part of the step failed", e)
            null
        }
        // Phase 5: calls' part: Belay as the dialer, the block list, CALL_PHONE for other apps, the
        // report; with calls off, undoing what Belay did. If it fails, the rest is still recorded.
        val calling = try {
            CallsStep(app, store).run(
                policy = policy,
                owner = owner,
                protected = NeverBlocked.of(roles, inventory, applied.hidden).keys,
                inventory = inventory,
                newPolicy = before.policyVersion != policy.version,
                now = now,
            )
        } catch (e: RuntimeException) {
            Log.e(Agent.TAG, "calls' part of the step failed", e)
            null
        }
        // Phase 3, network logging: Android's on exactly while the policy's is, and its report. If it
        // fails, the rest is still recorded.
        val networking = try {
            NetworkLogStep(app, store).run(policy, owner, otherUsers, now)
        } catch (e: RuntimeException) {
            Log.e(Agent.TAG, "network logging's part of the step failed", e)
            null
        }
        // Phase 13: the Wi-Fi-only apps, as Android keeps them off mobile data, and mobile data use
        // while the policy measures it. If it fails, the rest is still recorded.
        val mobileData = try {
            MobileDataStep(app, store).run(policy, owner, inventory, next.hidden, NeverBlocked.of(roles, inventory, next.hidden), now, cause = cause)
        } catch (e: RuntimeException) {
            Log.e(Agent.TAG, "mobile data's part of the step failed", e)
            null
        }
        // Phase 5's texts: Google Messages' archival setup, and the texts Belay reads past where it got
        // to, as core's TextsWork decides. If it fails, the rest is still recorded.
        val texting = try {
            TextsStep(app, store).run(policy, owner, now)
        } catch (e: RuntimeException) {
            Log.e(Agent.TAG, "texts' part of the step failed", e)
            null
        }
        val done = read?.let {
            try {
                screenTimeStep?.after(it) { lockWaitsForCall }
            } catch (e: RuntimeException) {
                Log.e(Agent.TAG, "screen time's notices and uploads failed", e)
                screenTimeProblem = "Belay couldn't finish screen time's step: ${e.javaClass.simpleName}."
                null
            }
        }
        var screenTimeState: ScreenTimeState? = done?.state
        // Belay can lock again (the phone restarted): a schedule's lock problem that was S5's is over.
        if (cannotLock == null && screenTimeState?.lockProblem == ScreenLock.NEEDS_RESTART) screenTimeState = screenTimeState.copy(lockProblem = null)
        if (done != null && done.locks.isNotEmpty()) {
            Log.i(Agent.TAG, "screen time: locking the screen as ${done.locks.joinToString { it.scheduleId }} starts")
            screenTimeState = screenTimeState?.copy(lockProblem = ScreenLock.lock(app, owner))
        }

        // A swapped SIM card (DISALLOW_SIM_GLOBALLY only stops new eSIMs) is reported for a week.
        val sim = SimRules.next(next.sim, PhoneFacts.sim(app), now)
        val extra = listOfNotNull(
            PrivateDns.problem(plan.privateDns, dnsRow),
            SimRules.problem(sim, now),
            tooLarge?.let { PolicyTooLarge.problem(it.tooLargeBytes) },
            // The device owner that can't lock the screen until the phone restarts (platform notes S5).
            cannotLock.takeIf { owner },
            screenTimeState?.lockProblem,
            screenTimeProblem,
        ) + calling?.problems.orEmpty() + networking?.problems.orEmpty() + mobileData?.problems.orEmpty() +
            // A proxy on the network, or wireless debugging: they get around the rules, so they're reported.
            Workarounds.problems(plan, proxy = PhoneFacts.proxy(app), wirelessDebugging = PhoneFacts.wirelessDebugging(app))
        next = next.copy(sim = sim, problems = (next.problems + extra).distinct().take(Enforcement.MAX_PROBLEMS))

        // Belay asks for each new waiting app at once, so the parent sees it even if the kid
        // never opens Belay. The request goes behind the event that reported the install.
        val made = Requests.toMake(plan.waiting, requests) { inventory[it]?.firstInstallTime }.mapNotNull { name ->
            inventory[name]?.let { KidRequest(UUID.randomUUID().toString(), name, it.label, null, now) }
        }
        val ran = results + lockResults + located?.results.orEmpty()
        val screenTimeWrite = when {
            done != null && screenTimeState != null -> AgentStore.ScreenTimeWrite.Save(done.ledger, screenTimeState)
            // Screen time failed this step: its record stays as it was.
            policy.screenTime != null -> null
            else -> stopScreenTime()
        }
        // Phase 7: a help request's shared fix goes in the request, sent again.
        val sentAgain = located?.requests.orEmpty()
        store.commitEnforcement(
            applied = next,
            requests = made + sentAgain,
            at = now,
            commands = log.record(ran).due(locking.due).takeIf { it != log },
            screenTime = screenTimeWrite,
            usage = done?.usage.orEmpty(),
            dropUsage = policy.screenTime?.measure == false && store.pendingUsageCount() > 0,
            location = located?.write,
            calls = calling?.write,
            network = networking?.write,
            mobileData = mobileData?.write,
            texts = texting?.write,
        )
        // Phase 5's texts: 988's card at once, never waiting for anything else; and the managed
        // notice says while texts are on.
        try {
            if (texting?.card988 == true) TextsNotice.show988(app)
            ManagedNotice.updateTexts(app, ManagedNotice.textsLine(app, policy.texts))
        } catch (e: RuntimeException) {
            Log.w(Agent.TAG, "texts: 988's notice or the managed notice's line not shown", e)
        }
        // A lock that waits for a call: Belay looks again when Android's audio mode changes, and
        // every minute anyway. With none waiting, a later wait for the audio mode starts afresh.
        val lockWaits = lockNowWaits || done?.lockWaits == true || located?.lockWaits == true
        if (lockWaits) InCall.listenForTheEnd(app) else InCall.noLockWaits()
        // Phase 5's texts: when Belay has waited long enough for Google Messages' archival update (core's ArchivalCheck).
        PolicyTimer.schedule(app, listOfNotNull(plan.nextChangeAt, calling?.nextAt, ScreenLocks.recheckAt(lockWaits, now), texting?.checkAt).minOrNull())
        log(plan, changes, made)
        next.handover?.takeIf { it != applied.handover }?.let(::logHandover)
        // Android's screen for a held-back app can't name it: Belay's notice does.
        if (owner && made.isNotEmpty()) WaitingNotice.show(app, made.map { it.label })
        if (plan.waiting.isEmpty()) WaitingNotice.cancel(app)
        if (done != null) {
            try {
                ScreenTimeNotice.apply(app, done.notices, words(inventory), read.now)
            } catch (e: RuntimeException) {
                Log.w(Agent.TAG, "screen time's notices not shown", e)
            }
        }
        try {
            located?.let(locationStep::after)
            PauseNotice.apply(app, plan.pause, plan.pause?.until?.let { words(inventory).until(it, now) }, now)
            // Phase 12: each lock a caregiver sent names them, once, whoever's pause it came with
            // (core's kid.Caregivers.locks, the seventh review's H2).
            Caregivers.locks(commandPlan.lockNow, lockResults, waits = lockNowWaits).forEach { lock ->
                PauseNotice.locked(app, lock, words(inventory).time(LocalTimes.local(lock.at, ZoneId.systemDefault()).toLocalTime()))
            }
        } catch (e: RuntimeException) {
            Log.w(Agent.TAG, "location's, the pause's or a lock's notices not shown", e)
        }

        val sent = sentAgain.associateBy { it.id }
        val all = made + requests.map { sent[it.id] ?: it }
        val screenTime = read?.let { ScreenTimeView(it.policy, it.decision, it.update.usage, it.decision.days.startOf(it.decision.day)) }
        val locationStatus = located?.report ?: store.locationState()?.report
        // Phase 13: only what Android keeps off mobile data for Belay now, as the last step left it if this one failed.
        val wifiOnly = WifiOnly.forKid(policy.mobileData.wifiOnly, if (mobileData != null) mobileData.report else store.mobileDataState()?.report)
        // Phase 5's texts: as the last step left them if this one failed.
        val card988At = (if (texting != null) texting.state else store.textsState())?.card988At
        val view = KidView(
            policy, plan, next, Requests.answered(all, policy), dnsRow?.setHost, labels(inventory, all, plan, policy) + labels(inventory, wifiOnly),
            screenTime, locationStatus, wifiOnly, card988At,
        )
        // Anything in the report may have changed, here or on another thread since the last step
        // (the update, the recovery key): compare all of it but the count of apps held back, and
        // screen time's minutes, which change every minute the phone is used.
        val report = EnforcementReport.of(store, next)
        lastReport = report
        // Phase 5: with calls off, a call permission Belay still holds is denied last, like location's;
        // and READ_SMS with texts off.
        val unwanted = if (policy.calls == null || policy.texts == null) {
            DeviceOwnerSetup.unwanted(app, CategoryPermissions.categoriesOn(policy, store.locationState()?.help != null)).map { CategoryPermissions.CATEGORY[it] }
        } else {
            emptyList()
        }
        val callsRevoke = policy.calls == null && DataCategories.CALLS_ID in unwanted
        val textsRevoke = policy.texts == null && DataCategories.TEXT_ALERTS_ID in unwanted
        return Result(
            view,
            reportChanged = comparable(report) != comparable(reportBefore),
            revoke = located?.revoke == true || callsRevoke || textsRevoke,
            calls = calling,
            textsMore = texting?.more == true,
        )
    }

    /**
     * The policy no longer has screen time: what Belay showed for it goes, and its record (the
     * count and the takes) is deleted. Null when there's nothing to stop.
     */
    private fun stopScreenTime(): AgentStore.ScreenTimeWrite? {
        if (!store.hasScreenTime()) return null
        ScreenTimeNotice.cancel(app, Notices.clear(store.screenTime()?.state ?: ScreenTimeState()))
        Log.i(Agent.TAG, "screen time: off, so Belay stops counting and deletes its count")
        return AgentStore.ScreenTimeWrite.Clear
    }

    private fun words(inventory: Map<String, PackageRecord>) = KidWords(app) { inventory[it]?.label ?: it }

    /** Settings.Global.BOOT_COUNT, when Android has it: which restart this is (a lock due from before one is dropped). */
    private fun bootCount(): Int? = Settings.Global.getInt(app.contentResolver, Settings.Global.BOOT_COUNT, -1).takeIf { it >= 0 }

    private fun notDeviceOwner(changes: EnforcementChanges) = ApplyOutcome(
        failedSuspend = changes.suspend,
        failedUnsuspend = changes.unsuspend,
        failedHide = changes.hide,
        failedUnhide = changes.unhide,
        failedLock = changes.lock,
        failedUnlock = changes.unlock,
        autoTimeFailed = changes.autoTime != null,
        autoTimeZoneFailed = changes.autoTimeZone != null,
        chromeFailed = changes.chrome != null,
        frpFailed = changes.frpAccounts != null,
        playFailed = changes.playAccounts != null,
        problems = listOf("Belay isn't the device owner, so it can't apply any rules."),
    )

    /** Logs what something other than Belay undid, which this step applies again. */
    private fun lost(before: Applied, after: Applied, gone: Set<String>) {
        val unsuspended = before.suspended - after.suspended - gone
        val shown = before.hidden - after.hidden - gone
        val unlocked = before.locks - after.locks
        if (unsuspended.isEmpty() && shown.isEmpty() && unlocked.isEmpty()) return
        Log.w(Agent.TAG, "enforce: no longer in effect, applying again: suspended $unsuspended, hidden $shown, locks $unlocked")
    }

    private fun labels(
        inventory: Map<String, PackageRecord>,
        requests: List<KidRequest>,
        plan: EnforcementPlan?,
        policy: WirePolicy?,
    ): Map<String, String> {
        val labels = HashMap<String, String>()
        requests.filter { it.kind == WireRequestKind.APP || it.label.isNotEmpty() }.forEach { labels[it.packageName] = it.label }
        val named = requests.map { it.packageName } + plan?.waiting.orEmpty() + plan?.blocked.orEmpty() + plan?.hiddenBrowsers.orEmpty() +
            screenTimeApps(policy)
        named.forEach { name -> inventory[name]?.let { labels[name] = it.label } }
        return labels
    }

    /** Phase 13: the Wi-Fi-only apps' names, for the kid's rules screen (from their developers, so untrusted). */
    private fun labels(inventory: Map<String, PackageRecord>, packages: List<String>): Map<String, String> =
        packages.mapNotNull { name -> inventory[name]?.let { name to it.label } }.toMap()

    /** Phase 3: every app the screen time rules (and the next stage's) name, for the kid's screens. */
    private fun screenTimeApps(policy: WirePolicy?): List<String> {
        val rules = listOfNotNull(policy?.screenTime, policy?.stage?.next?.screenTime)
        return rules.flatMap { st -> st.limits.flatMap { it.packages } + st.schedules.flatMap { it.allow } + st.exempt } +
            policy?.let { Stages.next(it) }.orEmpty().flatMap { change ->
                change.kidText.args.filterIsInstance<KidArg.Apps>().flatMap { it.packages }
            }
    }

    /** Phase 11: a hand-over carried out, and what a debug build would have done about reset protection. */
    private fun logHandover(done: HandoverDone) {
        val frp = when (done.frp) {
            HandoverFrp.CLEARED -> "reset protection cleared (setFactoryResetProtectionPolicy(null), then FRP_CONFIG_CHANGED)"
            HandoverFrp.SKIPPED_DEBUG ->
                "a test build never touches reset protection, so it left it alone; a release build clears it now " +
                    "(setFactoryResetProtectionPolicy(null), then FRP_CONFIG_CHANGED)"
        }
        Log.i(Agent.TAG, "handover ${done.at}: factory reset, debugging and accounts unlocked; $frp")
    }

    private fun log(plan: EnforcementPlan, changes: EnforcementChanges, made: List<KidRequest>) {
        if (changes.none && made.isEmpty()) return
        val parts = listOfNotNull(
            changes.suspend.takeIf { it.isNotEmpty() }?.let { "suspend ${it.sorted()}" },
            changes.hide.takeIf { it.isNotEmpty() }?.let { "hide ${it.sorted()}" },
            changes.unhide.takeIf { it.isNotEmpty() }?.let { "unhide ${it.sorted()}" },
            changes.unsuspend.takeIf { it.isNotEmpty() }?.let { "unsuspend ${it.sorted()}" },
            changes.lock.takeIf { it.isNotEmpty() }?.let { "lock $it" },
            changes.unlock.takeIf { it.isNotEmpty() }?.let { "unlock $it" },
            changes.autoTime?.let { "auto time $it" },
            changes.autoTimeZone?.let { "auto time zone $it" },
            changes.chrome?.let { "Chrome ${it.javaClass.simpleName.lowercase()}" },
            changes.frpAccounts?.let { "reset protection ${it.javaClass.simpleName.lowercase()}" },
            changes.playAccounts?.let { "Play's accounts ${it.javaClass.simpleName.lowercase()}" },
            made.takeIf { it.isNotEmpty() }?.let { list -> "asked for ${list.map { it.packageName }}" },
        )
        val why = changes.suspend.sorted().joinToString { "$it: ${plan.reasons[it].orEmpty().joinToString("+")}" }
        Log.i(Agent.TAG, "enforce: policy ${plan.version}: ${parts.joinToString("; ")}" + if (why.isEmpty()) "" else " (why: $why)")
    }

    private companion object {
        /**
         * The report the last step in this process made. The first step after a start compares
         * with the report from the stored state instead, so starting alone isn't a change.
         */
        @Volatile
        var lastReport: WireEnforcement? = null

        /**
         * The report without what changes by itself: the count of apps held back, screen time's
         * minutes, and (Phase 4) the last fix's time: the fix itself goes in `POST /locations`.
         */
        fun comparable(report: WireEnforcement?): WireEnforcement? = report?.copy(
            suspendedCount = 0,
            screenTime = report.screenTime?.let { st -> st.copy(usedMinutes = null, limits = st.limits.map { it.copy(used = null, left = null) }) },
            location = report.location?.copy(lastFixAt = null),
        )
    }
}
