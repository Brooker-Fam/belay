package family.brooker.belay.companion

import android.content.Context
import androidx.work.Worker
import androidx.work.WorkerParameters
import family.brooker.belay.calls.AndroidNumbers
import family.brooker.belay.core.CompanionTextReport
import family.brooker.belay.core.CompanionTexts
import family.brooker.belay.core.texts.TextsWork
import family.brooker.belay.texts.TextsReader
import java.io.IOException
import java.util.concurrent.locks.ReentrantLock
import kotlin.concurrent.withLock

class TextCheckWorker(context: Context, params: WorkerParameters) : Worker(context, params) {
    private val monitor = TextMonitor.get(applicationContext)

    override fun doWork(): Result = lock.withLock {
        val check = monitor.current ?: return Result.success()
        try {
            val link = LinkStorage.read(applicationContext)
            if (link == null || !CompanionTexts.authorized(check.session, CompanionApi.state(link).textSession)) {
                monitor.replace(check, null)
                return Result.success()
            }
            if (isStopped || monitor.current !== check) return Result.success()
            val ready = if (check.pending.isNotEmpty()) deliver(link, check) ?: return Result.success() else check
            if (isStopped || monitor.current !== ready) return Result.success()
            val next = if (ready.active) collect(ready) else ready
            if (next !== ready && !monitor.replace(ready, next)) return Result.success()
            deliver(link, next)
            Result.success()
        } catch (e: Refused) {
            if (e.status != 401 && e.status != 409) return Result.retry()
            monitor.current?.takeIf { it.session == check.session }?.let { monitor.replace(it, null) }
            Result.success()
        } catch (_: IOException) {
            Result.retry()
        } catch (_: IllegalArgumentException) {
            Result.retry()
        }
    }

    private fun collect(check: TextCheck): TextCheck {
        return try {
            if (!monitor.visible(check)) return TextCheck(check.session, "permission_needed")
            val reader = TextsReader(applicationContext)
            val cursor = check.cursor ?: return TextCheck(check.session, "unavailable")
            val now = System.currentTimeMillis()
            val rows = reader.rows(cursor, TextsWork.MAX_ROWS)
            val numbers = AndroidNumbers.emergencyNumbers(applicationContext)
            val batch = CompanionTexts.scan(cursor, rows, numbers, now) {
                if (!monitor.available(check)) throw SecurityException()
                reader.body(it)
            }
            check.copy(cursor = batch.state, pending = batch.alerts)
        } catch (_: SecurityException) {
            TextCheck(check.session, "permission_needed")
        } catch (_: RuntimeException) {
            TextCheck(check.session, "unavailable")
        }
    }

    private fun deliver(link: Link, start: TextCheck): TextCheck? {
        var check = start
        do {
            if (isStopped || monitor.current !== check) return null
            if (check.active && !monitor.available(check)) {
                val paused = TextCheck(check.session, "permission_needed")
                if (!monitor.replace(check, paused)) return null
                check = paused
            }
            val alerts = check.pending.take(16)
            CompanionApi.report(link, CompanionTextReport(check.session, check.status, alerts))
            if (alerts.isEmpty()) {
                monitor.pauseSchedule(check)
                return null
            }
            val remaining = check.copy(pending = check.pending.drop(alerts.size))
            if (!monitor.replace(check, remaining)) return null
            check = remaining
        } while (check.pending.isNotEmpty())
        return check
    }

    private companion object {
        val lock = ReentrantLock()
    }
}
