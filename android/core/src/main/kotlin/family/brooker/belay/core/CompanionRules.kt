package family.brooker.belay.core

import java.net.URI

object CompanionRules {
    private val kinds = setOf("talk", "help", "app", "time", "agreement")
    private const val LAB = "http://10.0.2.2:18762"

    fun server(raw: String, debug: Boolean): String? {
        if (debug && raw.trim().removeSuffix("/") == LAB) return LAB
        val origin = Enrollment.normalizeServer(raw) ?: return null
        val port = URI(origin).port
        return origin.takeIf { port == -1 || port in 1..65535 }
    }

    fun code(raw: String): String? = Enrollment.normalizeCode(raw)

    fun validMessage(kind: String, message: String): Boolean =
        kind in kinds && message.length <= 500 && (message.isNotBlank() || kind == "help" || kind == "talk")
}
