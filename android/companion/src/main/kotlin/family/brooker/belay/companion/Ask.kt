package family.brooker.belay.companion

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.FilterChip
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import family.brooker.belay.core.CompanionRules
import family.brooker.belay.ui.BelayTheme

@Composable
internal fun Ask(
    initial: String,
    model: CompanionModel,
    openPlay: () -> Unit,
    openPhone: () -> Unit,
    cancel: () -> Unit,
    send: (String, String) -> Unit,
) {
    var kind by rememberSaveable { mutableStateOf(initial) }
    var message by rememberSaveable { mutableStateOf("") }
    Column(
        Modifier.widthIn(max = 560.dp).verticalScroll(rememberScrollState()).padding(20.dp),
        verticalArrangement = Arrangement.spacedBy(16.dp),
    ) {
        TextButton(onClick = cancel) { Text(stringResource(R.string.back)) }
        Text(
            stringResource(if (initial == "talk") R.string.ask else kindLabel(initial)),
            style = MaterialTheme.typography.headlineMedium,
        )
        if (initial == "talk") {
            FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                for (type in listOf("talk", "app", "time")) {
                    FilterChip(
                        selected = kind == type,
                        onClick = { kind = type },
                        label = { Text(stringResource(kindLabel(type))) },
                    )
                }
            }
        }
        when (kind) {
            "help" -> {
                Text(stringResource(R.string.help_note))
                Button(onClick = openPhone) { Text(stringResource(R.string.open_phone)) }
                if (model.pending != null) Text(stringResource(R.string.pending_help))
            }
            "agreement" -> Surface(color = BelayTheme.colors.sage, shape = MaterialTheme.shapes.large) {
                Text(model.state?.agreement.orEmpty(), Modifier.fillMaxWidth().padding(20.dp))
            }
            "time" -> Text(stringResource(R.string.time_note))
            "app" -> {
                Text(stringResource(R.string.play_hint))
                TextButton(onClick = openPlay) { Text(stringResource(R.string.play)) }
            }
        }
        if (model.pending == null) {
            val label = when (kind) {
                "app" -> R.string.app_hint
                "time" -> R.string.more_time_hint
                "agreement" -> R.string.agreement_hint
                else -> R.string.optional
            }
            OutlinedTextField(
                value = message,
                onValueChange = { if (it.length <= 500) message = it },
                label = { Text(stringResource(label)) },
                minLines = 3,
                maxLines = 6,
                supportingText = { Text(stringResource(R.string.length, message.length)) },
                modifier = Modifier.fillMaxWidth(),
            )
            Button(
                onClick = { send(kind, message) },
                enabled = !model.busy && CompanionRules.validMessage(kind, message),
                modifier = Modifier.fillMaxWidth().heightIn(min = 54.dp),
            ) { Text(stringResource(R.string.send)) }
        }
    }
}
