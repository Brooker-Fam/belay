package family.brooker.belay.companion

import android.app.Application
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import family.brooker.belay.core.CompanionDraft
import family.brooker.belay.core.CompanionRules
import family.brooker.belay.core.CompanionState
import family.brooker.belay.core.texts.TextsWork
import java.io.IOException
import java.util.UUID
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import kotlinx.serialization.Serializable

@Serializable
internal class Link(val server: String, val token: String, val pending: CompanionDraft? = null)

internal class CompanionModel(application: Application) : AndroidViewModel(application) {
    private val monitor = TextMonitor.get(application)
    val textSession get() = state?.textSession
    val textsActive get() = monitor.current?.active == true
    val textProblem get() = monitor.current?.status in setOf("permission_needed", "unavailable")
    val showSupport get() = TextsWork.card988Showing(monitor.current?.cursor, System.currentTimeMillis())

    fun startTexts(session: String) {
        if (session != textSession || textsActive) return
        val before = monitor.current
        viewModelScope.launch {
            val selection = withContext(Dispatchers.IO) { monitor.baseline(session) }
            if (session == textSession && monitor.current === before) monitor.choose(selection)
        }
    }

    fun stopTexts() {
        val session = monitor.current?.session ?: textSession ?: return
        monitor.choose(TextCheck(session, "paused"))
    }

    fun permissionDenied(session: String) {
        if (session == textSession) monitor.choose(TextCheck(session, "permission_needed"))
    }

    private var link by mutableStateOf<Link?>(null)
    val origin get() = link?.server
    val pending get() = link?.pending
    var ready by mutableStateOf(false)
        private set
    var state by mutableStateOf<CompanionState?>(null)
        private set
    var checkedAt by mutableStateOf<Long?>(null)
        private set
    var busy by mutableStateOf(false)
        private set
    var error by mutableStateOf<Int?>(null)
        private set

    fun refresh() = runRequest {
        if (!ready) {
            link = withContext(Dispatchers.IO) {
                LinkStorage.read(getApplication())
            }
            ready = true
        }
        link?.let { read(it) }
    }

    fun pair(rawServer: String, rawCode: String) = runRequest {
        if (link != null) return@runRequest
        val server = CompanionRules.server(rawServer, BuildConfig.DEBUG)
        val code = CompanionRules.code(rawCode)
        when {
            server == null -> error = R.string.bad_server
            code == null -> error = R.string.short_code
            else -> {
                val token = withContext(Dispatchers.IO) { CompanionApi.pair(server, code) }
                val paired = Link(server, token)
                save(paired)
                read(paired)
            }
        }
    }

    fun send(kind: String, message: String) {
        if (pending != null || !CompanionRules.validMessage(kind, message)) return
        submit(CompanionDraft(UUID.randomUUID().toString(), kind, message.trim()))
    }

    fun retry() = pending?.let(::submit)

    fun discard() = runRequest {
        val active = link ?: return@runRequest
        save(Link(active.server, active.token))
    }

    private fun submit(draft: CompanionDraft) = runRequest {
        val active = link ?: return@runRequest
        // Preserve the same ID even if the server saved the request and its response was lost.
        if (pending == null) save(Link(active.server, active.token, draft))
        val result = withContext(Dispatchers.IO) { CompanionApi.send(active, draft) }
        update(result)
        save(Link(active.server, active.token))
    }

    private suspend fun read(active: Link) {
        update(withContext(Dispatchers.IO) { CompanionApi.state(active) })
        if (active.pending != null && state?.requests?.any { it.id == active.pending.id } == true) {
            save(Link(active.server, active.token))
        }
    }

    private fun update(result: CompanionState) {
        state = result
        monitor.reconcile(result.textSession)
        checkedAt = System.currentTimeMillis()
    }

    private suspend fun save(next: Link) {
        withContext(Dispatchers.IO) { LinkStorage.save(getApplication(), next) }
        link = next
    }

    private fun runRequest(block: suspend () -> Unit) {
        if (busy) return
        busy = true
        error = null
        viewModelScope.launch {
            try {
                block()
            } catch (failure: Refused) {
                error = when (failure.status) {
                    400 -> if (origin == null) R.string.bad_code else R.string.bad_request
                    401 -> {
                        link = null
                        checkedAt = null
                        state = null
                        monitor.reconcile(null)
                        withContext(Dispatchers.IO) { LinkStorage.clear(getApplication()) }
                        R.string.revoked
                    }
                    409 -> if (failure.reason == "request_limit") R.string.full else R.string.conflict
                    429 -> R.string.slow_down
                    503 -> R.string.unavailable
                    else -> R.string.bad_server_reply
                }
            } catch (_: IOException) {
                error = R.string.offline
            } catch (_: IllegalArgumentException) {
                error = R.string.bad_server_reply
            } catch (_: SecurityException) {
                error = R.string.offline
            } finally {
                busy = false
            }
        }
    }
}
