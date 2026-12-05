package family.brooker.belay.ui

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.combinedClickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyListScope
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import family.brooker.belay.R
import family.brooker.belay.calls.CallPlacer
import family.brooker.belay.calls.CallsView
import family.brooker.belay.core.WireLimits
import family.brooker.belay.core.calls.AlwaysAllowedKind
import family.brooker.belay.core.calls.CallContacts
import family.brooker.belay.core.calls.CallEntry
import family.brooker.belay.core.calls.CallsWireLimits
import family.brooker.belay.core.calls.PrivateCall
import family.brooker.belay.core.calls.WireCallAction
import family.brooker.belay.core.calls.WireCallDirection
import family.brooker.belay.core.calls.WireCallMode
import family.brooker.belay.core.calls.WireCallOutcome
import family.brooker.belay.core.calls.WireCallReason
import family.brooker.belay.core.calls.WireCalls
import family.brooker.belay.core.calls.WireOutgoing

/** What the dialer can do, each through Belay's own code (calls/CallPlacer.kt, the agent thread). */
class DialerActions(
    val call: (number: String, done: (CallPlacer.Result) -> Unit) -> Unit,
    val emergency: () -> Unit,
    val call988: () -> Unit,
    val text988: () -> Boolean,
    /** "Ask to add a contact": [done] gets whether it was sent. */
    val askContact: (name: String, number: String, reason: String?, done: (Boolean) -> Unit) -> Unit,
    /** A number formatted for the phone's country. */
    val display: (String?) -> String?,
    /** Removes a call from Belay's own recent calls (only the phone's copy). */
    val removeCall: (id: String) -> Unit = {},
)

private enum class DialerTab { KEYPAD, CONTACTS, RECENT }

/**
 * Belay's dialer, in large print: "Emergency (911)" and "988: Call or text for crisis support"
 * always at the top, then the dial pad, the approved contacts with "Ask to add a contact", and the
 * recent calls. Contact names are the family's words, shown as text. On Belay's page, as its other
 * screens: 911 in urgent red, the keys white with an edge at 3:1, Call in green.
 */
@Composable
fun DialerScreen(
    calls: CallsView?,
    privateCalls: List<PrivateCall>,
    typed: String,
    onTyped: (String) -> Unit,
    actions: DialerActions,
    onClose: () -> Unit,
) {
    var tab by rememberSaveable { mutableStateOf(DialerTab.KEYPAD) }
    var asking by rememberSaveable { mutableStateOf<String?>(null) }
    var refused by rememberSaveable { mutableStateOf<String?>(null) }
    var crisis by rememberSaveable { mutableStateOf(false) }
    val call: (String) -> Unit = { number ->
        refused = null
        actions.call(number) { result -> if (result is CallPlacer.Result.NotAllowed) refused = number }
    }
    Surface(Modifier.fillMaxSize(), color = MaterialTheme.colorScheme.background) {
        BelayList(rememberLazyListState()) {
            card("title") {
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                    BelayMark(32.dp)
                    Text(stringResource(R.string.calls_title), style = MaterialTheme.typography.headlineMedium, modifier = Modifier.weight(1f))
                    QuietButton(stringResource(R.string.calls_close), onClose)
                }
            }
            card("always") { AlwaysButtons(onEmergency = actions.emergency, onCrisis = { crisis = true }) }
            if (calls == null) {
                card("off") { Text(stringResource(R.string.calls_off_now), style = MaterialTheme.typography.bodyLarge) }
                card("loading") {
                    LinearProgressIndicator(Modifier.fillMaxWidth(), color = BelayTheme.colors.accent, trackColor = BelayTheme.colors.sunken)
                }
                return@BelayList
            }
            if (!calls.isDialer) card("not-dialer") { Text(stringResource(R.string.calls_not_dialer), style = MaterialTheme.typography.bodyMedium) }
            card("tabs") { Tabs(tab) { tab = it } }
            refused?.let { number ->
                card("refused") {
                    NotAllowedCard(calls, number, actions) {
                        asking = number
                        tab = DialerTab.CONTACTS
                        refused = null
                    }
                }
            }
            when (tab) {
                DialerTab.KEYPAD -> card("keypad") { Keypad(typed, onTyped, actions, calls, onCall = call) }
                DialerTab.CONTACTS -> {
                    card("rules") { BelayCard { RulesText(calls) } }
                    val callable = CallContacts.callable(calls.contacts)
                    if (callable.isEmpty()) card("no-contacts") { EmptyState(stringResource(R.string.calls_contacts_none)) }
                    callable.forEach { contact ->
                        item {
                            BelayCard {
                                Text(contact.name, style = MaterialTheme.typography.headlineSmall)
                                if (contact.parent) Text(stringResource(R.string.calls_parent), style = MaterialTheme.typography.labelLarge, color = BelayTheme.colors.accentFg)
                                contact.numbers.forEach { number ->
                                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                                        Text(actions.display(number) ?: number, style = MaterialTheme.typography.bodyLarge, modifier = Modifier.weight(1f))
                                        CallButton { call(number) }
                                    }
                                }
                            }
                        }
                    }
                    card("ask") { AskToAdd(asking, actions) { asking = null } }
                }
                DialerTab.RECENT -> recentItems(this, calls, privateCalls, actions, call)
            }
        }
    }
    if (crisis) {
        AlertDialog(
            onDismissRequest = { crisis = false },
            title = { Text(stringResource(R.string.calls_988_title)) },
            text = { Text(stringResource(R.string.calls_988_text)) },
            confirmButton = {
                QuietButton(stringResource(R.string.emergency_call_988), {
                    crisis = false
                    actions.call988()
                })
            },
            dismissButton = {
                QuietButton(stringResource(R.string.emergency_text_988), {
                    crisis = false
                    actions.text988()
                })
            },
        )
    }
}

/** The two buttons that are always there: 911 in urgent red, then 988. */
@Composable
private fun AlwaysButtons(onEmergency: () -> Unit, onCrisis: () -> Unit) {
    Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
        UrgentButton(stringResource(R.string.calls_emergency_911), onEmergency, Modifier.fillMaxWidth(), big = true)
        SecondaryButton(
            stringResource(R.string.calls_988),
            onCrisis,
            Modifier.fillMaxWidth().heightIn(min = 56.dp),
            style = MaterialTheme.typography.titleMedium,
        )
    }
}

/** Keypad, Contacts and Recent: the one showing in teal, the others white. */
@Composable
private fun Tabs(tab: DialerTab, onTab: (DialerTab) -> Unit) {
    Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.fillMaxWidth()) {
        DialerTab.entries.forEach { t ->
            val label = stringResource(
                when (t) {
                    DialerTab.KEYPAD -> R.string.calls_tab_keypad
                    DialerTab.CONTACTS -> R.string.calls_tab_contacts
                    DialerTab.RECENT -> R.string.calls_tab_recent
                },
            )
            if (t == tab) {
                PrimaryButton(label, {}, Modifier.weight(1f), contentPadding = TightPadding)
            } else {
                SecondaryButton(label, { onTab(t) }, Modifier.weight(1f), contentPadding = TightPadding)
            }
        }
    }
}

@Composable
private fun RulesText(calls: CallsView) = CallRulesText(calls.calls)

/** The family's call rules in the kid's words (the Contacts tab, and This phone's rules). */
@Composable
internal fun CallRulesText(rules: WireCalls) {
    Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
        Text(
            stringResource(if (rules.mode == WireCallMode.OPEN) R.string.calls_rule_anyone_rings else R.string.calls_rule_contacts_ring),
            style = MaterialTheme.typography.bodyLarge,
        )
        if (rules.mode == WireCallMode.CONTACTS) {
            if (rules.unknown != WireCallAction.RING) Text(stringResource(R.string.calls_rule_others_dont_ring), style = MaterialTheme.typography.bodyMedium)
            if (rules.withheld != WireCallAction.RING) Text(stringResource(R.string.calls_rule_hidden_dont_ring), style = MaterialTheme.typography.bodyMedium)
        }
        Text(
            stringResource(if (rules.outgoing == WireOutgoing.ANY) R.string.calls_rule_call_anyone else R.string.calls_rule_call_contacts),
            style = MaterialTheme.typography.bodyLarge,
        )
        if (rules.quiet) Text(stringResource(R.string.calls_rule_quiet), style = MaterialTheme.typography.bodyMedium)
        if (rules.log) Text(stringResource(R.string.calls_rule_log), style = MaterialTheme.typography.bodyMedium)
        Text(stringResource(R.string.calls_rule_always), style = MaterialTheme.typography.bodyMedium, fontWeight = FontWeight.SemiBold)
    }
}

/** The dial pad: big white keys with an edge at 3:1, Delete, and Call in green. */
@OptIn(ExperimentalFoundationApi::class)
@Composable
private fun Keypad(typed: String, onTyped: (String) -> Unit, actions: DialerActions, calls: CallsView, onCall: (String) -> Unit) {
    val c = BelayTheme.colors
    Column(verticalArrangement = Arrangement.spacedBy(10.dp), horizontalAlignment = Alignment.CenterHorizontally, modifier = Modifier.fillMaxWidth()) {
        Text(
            if (typed.isEmpty()) stringResource(R.string.calls_type_number) else typed,
            style = MaterialTheme.typography.headlineLarge,
            color = if (typed.isEmpty()) c.ink2 else c.ink,
            textAlign = TextAlign.Center,
            modifier = Modifier.fillMaxWidth(),
        )
        KEYS.forEach { row ->
            Row(horizontalArrangement = Arrangement.spacedBy(10.dp), modifier = Modifier.fillMaxWidth()) {
                row.forEach { (digit, letters) ->
                    val shape = MaterialTheme.shapes.large
                    Surface(
                        shape = shape,
                        color = c.surface,
                        contentColor = c.ink,
                        border = BorderStroke(1.5.dp, c.control),
                        modifier = Modifier.weight(1f).heightIn(min = 64.dp).clip(shape).combinedClickable(
                            onClick = { if (typed.length < MAX_TYPED) onTyped(typed + digit) },
                            // A long press on 0 types +, as on any phone.
                            onLongClick = { if (digit == '0' && typed.length < MAX_TYPED) onTyped("$typed+") },
                        ),
                    ) {
                        Column(horizontalAlignment = Alignment.CenterHorizontally, modifier = Modifier.padding(8.dp)) {
                            Text(digit.toString(), style = MaterialTheme.typography.headlineMedium)
                            Text(letters, style = MaterialTheme.typography.labelSmall, color = c.ink2)
                        }
                    }
                }
            }
        }
        Row(horizontalArrangement = Arrangement.spacedBy(10.dp), modifier = Modifier.fillMaxWidth()) {
            SecondaryButton(
                stringResource(R.string.calls_delete),
                { onTyped(typed.dropLast(1)) },
                Modifier.weight(1f).heightIn(min = BigButtonHeight),
                enabled = typed.isNotEmpty(),
                contentPadding = TightPadding,
            )
            CallGreenButton(stringResource(R.string.calls_call), { onCall(typed) }, Modifier.weight(2f), enabled = typed.isNotEmpty(), big = true)
        }
        if (calls.calls.outgoing == WireOutgoing.CONTACTS) {
            Text(stringResource(R.string.calls_rule_call_contacts), style = MaterialTheme.typography.bodyMedium, textAlign = TextAlign.Center)
        }
        // So the kid sees what was typed, the way it'll be dialed.
        actions.display(typed)?.takeIf { it != typed }?.let { Text(it, style = MaterialTheme.typography.bodyMedium, color = c.ink2) }
    }
}

@Composable
private fun CallButton(onClick: () -> Unit) {
    CallGreenButton(stringResource(R.string.calls_call), onClick)
}

/** A call a parent hasn't allowed: butter, something to look at, with a way to ask. */
@Composable
private fun NotAllowedCard(calls: CallsView, number: String, actions: DialerActions, onAsk: () -> Unit) {
    BelayCard(tint = Tint.BUTTER) {
        Text(stringResource(R.string.calls_not_allowed, actions.display(number) ?: number), style = MaterialTheme.typography.bodyLarge)
        if (calls.calls.outgoing == WireOutgoing.CONTACTS) Text(stringResource(R.string.calls_rule_call_contacts), style = MaterialTheme.typography.bodyMedium)
        SecondaryButton(stringResource(R.string.calls_ask_this_one), onAsk)
    }
}

/** "Ask to add a contact": a name, a number and why, sent to a parent as a `contact` request. */
@Composable
private fun AskToAdd(prefill: String?, actions: DialerActions, onSent: () -> Unit) {
    var name by rememberSaveable { mutableStateOf("") }
    var number by rememberSaveable(prefill) { mutableStateOf(prefill.orEmpty()) }
    var why by rememberSaveable { mutableStateOf("") }
    var sent by rememberSaveable { mutableStateOf<Boolean?>(null) }
    KidCard(stringResource(R.string.calls_ask_title)) {
        Text(stringResource(R.string.calls_ask_intro), style = MaterialTheme.typography.bodyMedium)
        OutlinedTextField(
            value = name,
            onValueChange = { name = it.take(CallsWireLimits.MAX_CONTACT_NAME); sent = null },
            label = { Text(stringResource(R.string.calls_ask_name)) },
            singleLine = true,
            modifier = Modifier.fillMaxWidth(),
            colors = fieldColors(),
        )
        OutlinedTextField(
            value = number,
            onValueChange = { number = it.take(MAX_TYPED); sent = null },
            label = { Text(stringResource(R.string.calls_ask_number)) },
            singleLine = true,
            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Phone),
            modifier = Modifier.fillMaxWidth(),
            colors = fieldColors(),
        )
        OutlinedTextField(
            value = why,
            onValueChange = { why = it.take(WireLimits.MAX_REASON); sent = null },
            label = { Text(stringResource(R.string.calls_ask_why)) },
            supportingText = { Text(stringResource(R.string.why_counter, why.length, WireLimits.MAX_REASON)) },
            minLines = 2,
            modifier = Modifier.fillMaxWidth(),
            colors = fieldColors(),
        )
        PrimaryButton(
            stringResource(R.string.calls_ask_send),
            onClick = {
                actions.askContact(name.trim(), number.trim(), why.trim().ifEmpty { null }) { ok ->
                    sent = ok
                    if (ok) {
                        name = ""
                        number = ""
                        why = ""
                        onSent()
                    }
                }
            },
            enabled = name.isNotBlank() && number.isNotBlank(),
        )
        Appear(sent == true) { Confirm(stringResource(R.string.calls_ask_sent)) }
        if (sent == false) Text(stringResource(R.string.calls_ask_failed), color = BelayTheme.colors.danger, style = MaterialTheme.typography.bodyMedium)
    }
}

/** Belay's recent calls and, while Android's own call log has them, the calls with 911, 988 and private numbers: a white card each. */
private fun recentItems(
    scope: LazyListScope,
    calls: CallsView,
    privateCalls: List<PrivateCall>,
    actions: DialerActions,
    call: (String) -> Unit,
) {
    scope.item { Note(stringResource(R.string.calls_recent_private_note)) }
    val rows = calls.recents.map { it.at to RecentRow.Belay(it) } + privateCalls.map { it.at to RecentRow.Private(it) }
    if (rows.isEmpty()) scope.item { EmptyState(stringResource(R.string.calls_recent_none)) }
    rows.sortedByDescending { it.first }.forEach { (_, row) ->
        scope.item {
            CardSurface(BelayTheme.colors.surface, contentPadding = PaddingValues(16.dp)) {
                when (row) {
                    is RecentRow.Belay -> BelayRecent(row.entry, calls, actions, call)
                    is RecentRow.Private -> PrivateRecent(row.call, actions, call)
                }
            }
        }
    }
}

private sealed interface RecentRow {
    data class Belay(val entry: CallEntry) : RecentRow

    data class Private(val call: PrivateCall) : RecentRow
}

@Composable
private fun BelayRecent(entry: CallEntry, calls: CallsView, actions: DialerActions, call: (String) -> Unit) {
    val context = LocalContext.current
    val now = System.currentTimeMillis()
    var removing by rememberSaveable(entry.id) { mutableStateOf(false) }
    val contact = calls.contacts.firstOrNull { it.id == entry.contactId }
    val name = contact?.name ?: actions.display(entry.number) ?: stringResource(R.string.calls_number_hidden)
    // A caller id that failed the network's check but showed a contact's number (a parent's goes to
    // voicemail): "not in your contacts" wouldn't be true, and the line below says why it didn't ring.
    val shownContact = entry.unverified && calls.contacts.any { entry.number != null && entry.number in it.numbers }
    val what = stringResource(if (shownContact) R.string.calls_recent_missed else recentWords(entry))
    val callBack = contact?.numbers?.firstOrNull() ?: entry.number
    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp), modifier = Modifier.fillMaxWidth()) {
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
            Text(name, style = MaterialTheme.typography.titleLarge)
            val duration = if (entry.durationS > 0) " · " + KidWords(context) { it }.duration(maxOf(1, (entry.durationS + 59) / 60)) else ""
            Text("$what$duration", style = MaterialTheme.typography.bodyMedium)
            if (entry.unverified) Text(stringResource(R.string.calls_recent_unverified), style = MaterialTheme.typography.bodyMedium)
            Note(KidWords(context) { it }.at(entry.at, now))
            QuietButton(stringResource(R.string.calls_recent_remove), { removing = true }, QuietEdge)
        }
        if (callBack != null) CallButton { call(callBack) }
    }
    if (removing) {
        AlertDialog(
            onDismissRequest = { removing = false },
            title = { Text(stringResource(R.string.calls_recent_remove_title)) },
            text = { Text(stringResource(if (calls.calls.log) R.string.calls_recent_remove_text_log else R.string.calls_recent_remove_text)) },
            confirmButton = {
                QuietButton(stringResource(R.string.calls_recent_remove), {
                    removing = false
                    actions.removeCall(entry.id)
                })
            },
            dismissButton = { QuietButton(stringResource(R.string.calls_recent_remove_keep), { removing = false }) },
        )
    }
}

@Composable
private fun PrivateRecent(entry: PrivateCall, actions: DialerActions, call: (String) -> Unit) {
    val context = LocalContext.current
    val now = System.currentTimeMillis()
    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp), modifier = Modifier.fillMaxWidth()) {
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
            Text(
                when (entry.kind) {
                    AlwaysAllowedKind.EMERGENCY, AlwaysAllowedKind.CRISIS_988 -> entry.number
                    null -> actions.display(entry.number) ?: entry.number
                },
                style = MaterialTheme.typography.titleLarge,
            )
            Text(
                stringResource(if (entry.direction == WireCallDirection.OUT) R.string.calls_recent_out else R.string.calls_recent_in) + " · " +
                    stringResource(R.string.calls_recent_only_here),
                style = MaterialTheme.typography.bodyMedium,
            )
            Note(KidWords(context) { it }.at(entry.at, now))
        }
        CallButton { call(entry.number) }
    }
}

/** What happened to a call, in the kid's words ("Missed: number not in your contacts"). */
private fun recentWords(entry: CallEntry): Int = when (entry.direction) {
    WireCallDirection.IN -> when (entry.outcome) {
        WireCallOutcome.ANSWERED -> R.string.calls_recent_in
        WireCallOutcome.MISSED -> R.string.calls_recent_missed
        WireCallOutcome.REJECTED, WireCallOutcome.VOICEMAIL, WireCallOutcome.NOT_PLACED -> when (entry.reason) {
            WireCallReason.UNKNOWN -> R.string.calls_recent_refused_unknown
            WireCallReason.WITHHELD -> R.string.calls_recent_refused_withheld
            WireCallReason.QUIET -> R.string.calls_recent_refused_quiet
            WireCallReason.NOT_ALLOWED -> R.string.calls_recent_refused_not_allowed
            null -> R.string.calls_recent_declined
        }
    }
    WireCallDirection.OUT -> when (entry.outcome) {
        WireCallOutcome.ANSWERED -> R.string.calls_recent_out
        WireCallOutcome.NOT_PLACED -> R.string.calls_recent_not_placed
        else -> R.string.calls_recent_no_answer
    }
}

private val KEYS = listOf(
    listOf('1' to " ", '2' to "ABC", '3' to "DEF"),
    listOf('4' to "GHI", '5' to "JKL", '6' to "MNO"),
    listOf('7' to "PQRS", '8' to "TUV", '9' to "WXYZ"),
    listOf('*' to " ", '0' to "+", '#' to " "),
)

private const val MAX_TYPED = 40
