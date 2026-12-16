package family.brooker.belay.companion

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Image
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material3.Button
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import family.brooker.belay.core.CompanionRequest
import family.brooker.belay.ui.BelayTheme
import java.text.DateFormat
import java.util.Date

@Composable
internal fun Home(model: CompanionModel, openPlay: () -> Unit, openSupport: () -> Unit, onAsk: (String) -> Unit) {
    val askPermission = rememberTextApproval(model)
    val state = model.state
    val pending = model.pending
    LazyColumn(
        modifier = Modifier.widthIn(max = 560.dp).fillMaxWidth().fillMaxHeight(),
        contentPadding = PaddingValues(20.dp),
        verticalArrangement = Arrangement.spacedBy(16.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        item {
            Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                Column(Modifier.weight(1f)) {
                    Text(stringResource(R.string.app_name), style = MaterialTheme.typography.headlineMedium)
                    model.checkedAt?.let {
                        Text(stringResource(R.string.checked, timestamp(it)), style = MaterialTheme.typography.bodySmall)
                    }
                }
                TextButton(onClick = model::refresh, enabled = !model.busy) {
                    Text(stringResource(if (model.busy) R.string.checking else R.string.refresh))
                }
            }
            Problem(model.error ?: R.string.offline.takeIf { state == null && !model.busy })
        }
        item {
            if (pending == null) {
                Button(
                    onClick = { onAsk("talk") },
                    enabled = !model.busy,
                    modifier = Modifier.fillMaxWidth().heightIn(min = 54.dp),
                ) { Text(stringResource(R.string.ask)) }
            }
            OutlinedButton(
                onClick = { onAsk("help") },
                border = BorderStroke(1.5.dp, BelayTheme.colors.danger),
                modifier = Modifier.fillMaxWidth().padding(top = 12.dp).heightIn(min = 54.dp),
            ) { Text(stringResource(R.string.help), color = BelayTheme.colors.danger) }
        }
        if (model.showSupport) item { SupportCard(openSupport) }
        if (model.textSession != null || model.textsActive) item { TextControls(model, askPermission) }
        if (pending != null) item { Retry(model) }
        item {
            FlowRow(horizontalArrangement = Arrangement.Center) {
                if (state?.agreement?.isNotBlank() == true) {
                    TextButton(onClick = { onAsk("agreement") }) { Text(stringResource(R.string.agreement)) }
                }
                TextButton(onClick = openPlay) { Text(stringResource(R.string.play)) }
            }
        }
        if (state != null) {
            item {
                Text(
                    stringResource(R.string.messages),
                    style = MaterialTheme.typography.titleLarge,
                    modifier = Modifier.fillMaxWidth(),
                )
            }
            if (state.requests.isEmpty()) item {
                Image(painterResource(R.drawable.art_holds), contentDescription = null)
                Text(
                    stringResource(R.string.empty),
                    color = BelayTheme.colors.ink2,
                    textAlign = TextAlign.Center,
                    modifier = Modifier.padding(12.dp),
                )
            }
            items(state.requests, key = { it.id }) { Message(it) }
        }
        item { Privacy(state?.name, model.origin) }
    }
}

@Composable
private fun Retry(model: CompanionModel) {
    val pending = model.pending ?: return
    Surface(color = BelayTheme.colors.butter, shape = MaterialTheme.shapes.large) {
        Column(Modifier.fillMaxWidth().padding(20.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Text(stringResource(if (model.busy) R.string.checking else R.string.uncertain), style = MaterialTheme.typography.titleMedium)
            Text(stringResource(kindLabel(pending.kind)))
            if (pending.message.isNotEmpty()) Text(pending.message)
            if (pending.kind == "help") Text(stringResource(R.string.help_note))
            if (!model.busy) {
                FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    Button(onClick = { model.retry() }) { Text(stringResource(R.string.try_again)) }
                    TextButton(onClick = model::discard) { Text(stringResource(R.string.discard)) }
                }
                Text(stringResource(R.string.discard_note), style = MaterialTheme.typography.bodySmall)
            }
        }
    }
}

@Composable
private fun Message(request: CompanionRequest) {
    Surface(color = BelayTheme.colors.surface, shape = MaterialTheme.shapes.large) {
        Column(Modifier.fillMaxWidth().padding(20.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Text(stringResource(kindLabel(request.kind)), style = MaterialTheme.typography.titleMedium)
            Text(timestamp(request.createdAt), style = MaterialTheme.typography.bodySmall, color = BelayTheme.colors.ink2)
            if (request.message.isNotEmpty()) Text(request.message)
            val reply = request.reply
            if (reply == null) {
                Text(stringResource(R.string.pending), style = MaterialTheme.typography.bodyMedium, color = BelayTheme.colors.warn)
                if (request.kind == "help") Text(stringResource(R.string.help_note))
            } else {
                Surface(color = BelayTheme.colors.accentSoft, shape = MaterialTheme.shapes.medium) {
                    Column(Modifier.fillMaxWidth().padding(16.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                        Text(
                            stringResource(R.string.parent, timestamp(request.repliedAt ?: request.createdAt)),
                            style = MaterialTheme.typography.labelMedium,
                            color = BelayTheme.colors.accentFg,
                        )
                        Text(reply)
                    }
                }
            }
        }
    }
}

private fun timestamp(ms: Long): String =
    DateFormat.getDateTimeInstance(DateFormat.SHORT, DateFormat.SHORT).format(Date(ms))

internal fun kindLabel(kind: String) = when (kind) {
    "talk" -> R.string.talk
    "time" -> R.string.time
    "app" -> R.string.app
    "agreement" -> R.string.agreement
    "help" -> R.string.help
    else -> R.string.message
}
