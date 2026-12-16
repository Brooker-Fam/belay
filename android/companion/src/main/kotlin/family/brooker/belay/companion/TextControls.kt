package family.brooker.belay.companion

import android.Manifest
import android.os.Build
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import family.brooker.belay.ui.BelayTheme

@Composable
internal fun rememberTextApproval(model: CompanionModel): (String) -> Unit {
    var requested by rememberSaveable { mutableStateOf<String?>(null) }
    val permissions = remember {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            arrayOf(Manifest.permission.POST_NOTIFICATIONS, Manifest.permission.READ_SMS)
        } else {
            arrayOf(Manifest.permission.READ_SMS)
        }
    }
    val launcher = rememberLauncherForActivityResult(ActivityResultContracts.RequestMultiplePermissions()) { grants ->
        val session = requested
        requested = null
        if (session != null && session == model.textSession && !model.textsActive) {
            if (permissions.all { grants[it] == true }) model.startTexts(session) else model.permissionDenied(session)
        }
    }
    return { session ->
        if (requested == null && session == model.textSession && !model.textsActive) {
            requested = session
            launcher.launch(permissions)
        }
    }
}

@Composable
internal fun TextControls(model: CompanionModel, askPermission: (String) -> Unit) {
    val session = model.textSession
    val active = model.textsActive
    var review by remember(session, active) { mutableStateOf(false) }
    val colors = BelayTheme.colors
    val status = if (active) R.string.texts_on else R.string.texts_off
    val description = when {
        model.textProblem -> R.string.texts_problem
        active -> R.string.texts_active_note
        else -> R.string.texts_invite
    }
    Surface(color = if (model.textProblem) colors.butter else colors.accentSoft, shape = MaterialTheme.shapes.large) {
        Column(Modifier.fillMaxWidth().padding(16.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
            Text(
                stringResource(status),
                style = MaterialTheme.typography.titleMedium,
                modifier = Modifier.semantics { liveRegion = LiveRegionMode.Polite },
            )
            Text(stringResource(description), style = MaterialTheme.typography.bodyMedium)
            FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                TextButton(onClick = { review = true }) {
                    Text(stringResource(if (active) R.string.texts_details else R.string.texts_review))
                }
                if (active) {
                    TextButton(onClick = model::stopTexts) { Text(stringResource(R.string.texts_stop), color = colors.danger) }
                }
            }
        }
    }
    if (review) {
        AlertDialog(
            onDismissRequest = { review = false },
            title = { Text(stringResource(if (active) R.string.texts_on else R.string.texts_consent)) },
            text = {
                Column(Modifier.verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                    Text(stringResource(R.string.texts_read))
                    Text(stringResource(R.string.texts_shared))
                    Text(stringResource(R.string.texts_limits))
                    Text(stringResource(R.string.texts_permissions))
                }
            },
            confirmButton = {
                if (session != null && !active) {
                    Button(onClick = {
                        review = false
                        askPermission(session)
                    }) { Text(stringResource(R.string.texts_start)) }
                } else {
                    TextButton(onClick = { review = false }) { Text(stringResource(R.string.close)) }
                }
            },
            dismissButton = {
                if (!active && session != null) {
                    TextButton(onClick = {
                        review = false
                        if (session == model.textSession) model.stopTexts()
                    }) { Text(stringResource(R.string.texts_decline)) }
                }
            },
        )
    }
}

@Composable
internal fun SupportCard(openSupport: () -> Unit) {
    Surface(color = BelayTheme.colors.sage, shape = MaterialTheme.shapes.large) {
        Column(Modifier.fillMaxWidth().padding(16.dp)) {
            Text(stringResource(R.string.support_title), style = MaterialTheme.typography.titleMedium)
            Text(stringResource(R.string.support_note), style = MaterialTheme.typography.bodyMedium)
            TextButton(onClick = openSupport) { Text(stringResource(R.string.support_dial)) }
        }
    }
}
