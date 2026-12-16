package family.brooker.belay.companion

import family.brooker.belay.core.CompanionDraft
import family.brooker.belay.core.CompanionPair
import family.brooker.belay.core.CompanionState
import family.brooker.belay.core.CompanionTextReceipt
import family.brooker.belay.core.CompanionTextReport
import family.brooker.belay.core.CompanionToken
import java.io.IOException
import java.util.concurrent.TimeUnit
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody

internal class Refused(val status: Int, val reason: String?) : IOException()

internal object CompanionApi {
    private val client = OkHttpClient.Builder()
        .followRedirects(false)
        .followSslRedirects(false)
        .callTimeout(20, TimeUnit.SECONDS)
        .build()
    private val pairingClient = client.newBuilder().retryOnConnectionFailure(false).build()
    private val json = Json { ignoreUnknownKeys = true }
    private val mediaType = "application/json".toMediaType()
    private const val LIMIT = 1024L * 1024

    fun pair(server: String, code: String): String {
        val request = json.encodeToString(CompanionPair(code))
        val answer = call<CompanionToken>(server, "pair", body = request)
        if (!answer.token.matches(Regex("[A-Za-z0-9_-]{32,128}"))) throw IOException()
        return answer.token
    }

    fun state(link: Link): CompanionState = call(link.server, "state", link.token)

    fun send(link: Link, draft: CompanionDraft): CompanionState =
        call(link.server, "requests", link.token, json.encodeToString(draft))

    fun report(link: Link, report: CompanionTextReport) {
        val ack = call<CompanionTextReceipt>(link.server, "texts", link.token, json.encodeToString(report))
        if (!ack.ok) throw IOException()
    }

    private inline fun <reified T> call(
        server: String,
        path: String,
        token: String? = null,
        body: String? = null,
    ): T {
        val request = Request.Builder().url("$server/api/v1/companion/$path")
            .apply {
                if (token != null) header("Authorization", "Bearer $token")
                if (body != null) post(body.toRequestBody(mediaType))
            }
            .build()
        val transport = if (token == null) pairingClient else client
        return transport.newCall(request).execute().use { response ->
            val source = response.body.source()
            if (source.request(LIMIT + 1)) throw IOException()
            val text = source.readUtf8()
            if (response.code != 200) {
                val error = runCatching { json.parseToJsonElement(text) as? JsonObject }.getOrNull()
                throw Refused(response.code, (error?.get("error") as? JsonPrimitive)?.content)
            }
            json.decodeFromString<T>(text)
        }
    }
}
