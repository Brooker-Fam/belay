package family.brooker.belay.companion

import android.content.Context
import android.util.AtomicFile
import androidx.core.util.writeBytes
import kotlinx.serialization.json.Json

internal object LinkStorage {
    private fun file(context: Context) = AtomicFile(context.noBackupFilesDir.resolve("companion.json"))

    @Synchronized
    fun read(context: Context): Link? {
        val file = file(context)
        if (!file.baseFile.exists()) return null
        return Json.decodeFromString<Link>(file.readFully().decodeToString())
    }

    @Synchronized
    fun save(context: Context, link: Link) = file(context).writeBytes(Json.encodeToString(link).encodeToByteArray())

    @Synchronized
    fun clear(context: Context) = file(context).delete()
}
