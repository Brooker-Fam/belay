package family.brooker.belay.companion

import android.app.Application
import android.content.Context
import android.util.AtomicFile
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.referentialEqualityPolicy
import androidx.compose.runtime.setValue
import androidx.core.util.writeBytes
import androidx.work.Constraints
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.ExistingWorkPolicy
import androidx.work.NetworkType
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import family.brooker.belay.core.CompanionTextAlert
import family.brooker.belay.core.CompanionTexts
import family.brooker.belay.core.texts.TextsState
import family.brooker.belay.core.texts.TextsWork
import family.brooker.belay.texts.TextsReader
import java.io.IOException
import java.util.concurrent.TimeUnit
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json

@Serializable
internal data class TextCheck(
    val session: String,
    val status: String,
    val cursor: TextsState? = null,
    val pending: List<CompanionTextAlert> = emptyList(),
) {
    val active get() = status == "active"
}

internal class TextMonitor private constructor(private val app: Application) {
    private val file = AtomicFile(app.noBackupFilesDir.resolve("text-check.json"))
    private val notice = TextNotice(app)
    private val work get() = WorkManager.getInstance(app)
    private val online = Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build()
    var current by mutableStateOf(load(), referentialEqualityPolicy())
        private set

    private fun load(): TextCheck? = try {
        if (file.baseFile.exists()) Json.decodeFromString<TextCheck>(file.readFully().decodeToString()) else null
    } catch (_: IOException) {
        null
    } catch (_: IllegalArgumentException) {
        null
    }

    @Synchronized
    fun replace(expected: TextCheck?, next: TextCheck?): Boolean {
        if (current !== expected) return false
        try {
            if (next == null) file.delete() else file.writeBytes(Json.encodeToString(next).encodeToByteArray())
        } catch (_: IOException) {
            file.delete()
            current = null
            notice.hide()
            work.cancelUniqueWork(PERIODIC)
            return false
        }
        current = next
        if (next?.active != true) {
            notice.hide()
            if (next == null) work.cancelUniqueWork(PERIODIC)
        }
        return true
    }

    fun baseline(session: String): TextCheck {
        if (!notice.available()) return TextCheck(session, "permission_needed")
        return try {
            val (sms, mms) = TextsReader(app).newest()
            val state = TextsWork.start(null, sms, mms, System.currentTimeMillis())
            TextCheck(session, "active", state)
        } catch (_: SecurityException) {
            TextCheck(session, "permission_needed")
        } catch (_: RuntimeException) {
            TextCheck(session, "unavailable")
        }
    }

    @Synchronized
    fun choose(selected: TextCheck) {
        val next = if (selected.active && !notice.show()) TextCheck(selected.session, "permission_needed") else selected
        if (replace(current, next)) schedule()
    }

    @Synchronized
    fun reconcile(request: String?) {
        val check = current ?: return
        if (!CompanionTexts.authorized(check.session, request)) {
            replace(check, null)
        } else if (check.active && !notice.show()) {
            choose(TextCheck(check.session, "permission_needed"))
        } else if (check.active) {
            schedule()
        }
    }

    @Synchronized
    fun visible(check: TextCheck) = current === check && check.active && notice.show()

    fun available(check: TextCheck) = current === check && check.active && notice.available()

    @Synchronized
    fun pauseSchedule(check: TextCheck) {
        if (current === check && !check.active) work.cancelUniqueWork(PERIODIC)
    }

    private fun schedule() {
        if (current?.active == true) {
            val periodic = PeriodicWorkRequestBuilder<TextCheckWorker>(15, TimeUnit.MINUTES)
                .setInitialDelay(15, TimeUnit.MINUTES).setConstraints(online).build()
            work.enqueueUniquePeriodicWork(PERIODIC, ExistingPeriodicWorkPolicy.KEEP, periodic)
        }
        val once = OneTimeWorkRequestBuilder<TextCheckWorker>().setConstraints(online).build()
        work.enqueueUniqueWork("text-refresh", ExistingWorkPolicy.REPLACE, once)
    }

    companion object {
        private const val PERIODIC = "text-checks"
        private var instance: TextMonitor? = null

        @Synchronized
        fun get(context: Context) = instance ?: TextMonitor(context.applicationContext as Application).also { instance = it }
    }
}
