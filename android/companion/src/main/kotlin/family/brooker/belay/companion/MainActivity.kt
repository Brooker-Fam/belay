package family.brooker.belay.companion

import android.content.ActivityNotFoundException
import android.content.Intent
import android.net.Uri
import android.os.Bundle
import android.widget.Toast
import androidx.activity.ComponentActivity
import androidx.activity.compose.BackHandler
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.viewModels
import androidx.compose.foundation.Image
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawing
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import family.brooker.belay.ui.BelayTheme

private const val DEFAULT_SERVER = "https://belaykids.com"

class MainActivity : ComponentActivity() {
    private val model by viewModels<CompanionModel>()

    override fun onCreate(savedInstanceState: Bundle?) {
        enableEdgeToEdge()
        super.onCreate(savedInstanceState)
        setContent {
            BelayTheme {
                Surface(color = BelayTheme.colors.bg) {
                    Box(
                        Modifier.fillMaxSize().windowInsetsPadding(WindowInsets.safeDrawing).imePadding(),
                        contentAlignment = Alignment.Center,
                    ) {
                        when {
                            !model.ready -> Loading(model)
                            model.origin == null -> Pair(model)
                            else -> Paired(model, ::openPlay, ::openPhone, ::openSupport)
                        }
                    }
                }
            }
        }
    }

    override fun onResume() {
        super.onResume()
        model.refresh()
    }

    private fun openPlay() {
        val play = Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER).setPackage("com.android.vending")
        open(play, R.string.no_play)
    }

    private fun openPhone() = open(Intent(Intent.ACTION_DIAL), R.string.no_phone)

    private fun openSupport() = open(Intent(Intent.ACTION_DIAL, Uri.fromParts("tel", "988", null)), R.string.no_phone)

    private fun open(intent: Intent, error: Int) {
        try {
            startActivity(intent)
        } catch (_: ActivityNotFoundException) {
            Toast.makeText(this, error, Toast.LENGTH_LONG).show()
        } catch (_: SecurityException) {
            Toast.makeText(this, error, Toast.LENGTH_LONG).show()
        }
    }
}

@Composable
private fun Loading(model: CompanionModel) {
    if (model.busy) {
        CircularProgressIndicator()
    } else {
        Column(Modifier.padding(20.dp)) {
            Problem(model.error)
            TextButton(onClick = model::refresh) { Text(stringResource(R.string.try_again)) }
        }
    }
}

@Composable
private fun Pair(model: CompanionModel) {
    var custom by rememberSaveable { mutableStateOf(false) }
    var server by rememberSaveable { mutableStateOf("") }
    var code by remember { mutableStateOf("") }
    Column(
        Modifier.widthIn(max = 460.dp).verticalScroll(rememberScrollState()).padding(24.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(16.dp),
    ) {
        Image(painterResource(R.drawable.art_holds), contentDescription = null)
        Text(stringResource(R.string.pair_title), style = MaterialTheme.typography.headlineMedium, textAlign = TextAlign.Center)
        Text(stringResource(R.string.pair_hint), color = BelayTheme.colors.ink2, textAlign = TextAlign.Center)
        if (custom) {
            OutlinedTextField(
                value = server,
                onValueChange = { server = it.take(512) },
                label = { Text(stringResource(R.string.server)) },
                singleLine = true,
                enabled = !model.busy,
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Uri),
                modifier = Modifier.fillMaxWidth(),
            )
        }
        OutlinedTextField(
            value = code,
            onValueChange = { code = it.take(24) },
            label = { Text(stringResource(R.string.code)) },
            enabled = !model.busy,
            singleLine = true,
            keyboardOptions = KeyboardOptions(
                capitalization = KeyboardCapitalization.Characters,
                autoCorrectEnabled = false,
                keyboardType = KeyboardType.Ascii,
            ),
            modifier = Modifier.fillMaxWidth(),
        )
        Problem(model.error)
        Button(
            onClick = { model.pair(if (custom) server else DEFAULT_SERVER, code) },
            enabled = !model.busy && code.isNotBlank(),
            modifier = Modifier.fillMaxWidth().heightIn(min = 54.dp),
        ) {
            Text(stringResource(if (model.busy) R.string.connecting else R.string.connect))
        }
        TextButton(enabled = !model.busy, onClick = { custom = !custom }) {
            Text(stringResource(if (custom) R.string.server_default else R.string.other_server))
        }
        Privacy(null, if (custom) server else DEFAULT_SERVER)
    }
}

@Composable
private fun Paired(model: CompanionModel, openPlay: () -> Unit, openPhone: () -> Unit, openSupport: () -> Unit) {
    var form by rememberSaveable { mutableStateOf<String?>(null) }
    val kind = form
    if (kind == null) {
        Home(model, openPlay, openSupport, onAsk = { form = it })
    } else {
        BackHandler { form = null }
        Ask(kind, model, openPlay, openPhone, cancel = { form = null }) { type, message ->
            model.send(type, message)
            form = null
        }
    }
}

@Composable
internal fun Problem(error: Int?) {
    if (error != null) {
        Text(
            stringResource(error),
            style = MaterialTheme.typography.bodyMedium,
            color = BelayTheme.colors.danger,
            modifier = Modifier.semantics { liveRegion = LiveRegionMode.Polite },
        )
    }
}

@Composable
internal fun Privacy(name: String?, server: String?) {
    var open by remember { mutableStateOf(false) }
    TextButton(onClick = { open = true }) { Text(stringResource(R.string.privacy)) }
    if (open) {
        AlertDialog(
            onDismissRequest = { open = false },
            title = { Text(stringResource(R.string.privacy)) },
            text = {
                Column(Modifier.verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                    name?.let { Text(it, style = MaterialTheme.typography.titleMedium) }
                    if (!server.isNullOrBlank()) Text(server, color = BelayTheme.colors.accentFg)
                    Text(stringResource(R.string.privacy_note))
                    Text(stringResource(R.string.privacy_more))
                }
            },
            confirmButton = {
                TextButton(onClick = { open = false }) { Text(stringResource(R.string.close)) }
            },
        )
    }
}
