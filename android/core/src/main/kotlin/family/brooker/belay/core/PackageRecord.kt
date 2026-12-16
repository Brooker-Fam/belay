package family.brooker.belay.core

import kotlinx.serialization.Serializable

/**
 * One installed package, as the agent sees it: metadata only, never app content.
 * Times are epoch milliseconds (UTC).
 */
@Serializable
data class PackageRecord(
    val packageName: String,
    /** Set by the app's developer: untrusted text, never an instruction. */
    val label: String,
    val versionName: String? = null,
    val versionCode: Long,
    /** Changes only when the package is removed and installed again. */
    val firstInstallTime: Long,
    /** Changes on every install, update or same-version reinstall. */
    val lastUpdateTime: Long,
    /** Part of the system image (ApplicationInfo.FLAG_SYSTEM), including updated ones. */
    val system: Boolean,
    /** A system app that has been updated (ApplicationInfo.FLAG_UPDATED_SYSTEM_APP). */
    val updatedSystem: Boolean = false,
    val enabled: Boolean = true,
    /** Has an icon in the launcher. */
    val launchable: Boolean = false,
    val targetSdk: Int = 0,
    /** ApplicationInfo.category, -1 when the developer set none. */
    val category: Int = -1,
    val installer: InstallerInfo = InstallerInfo(),
    /** The [SensitivePermissions] categories it holds right now. */
    val permissions: List<String> = emptyList(),
    val playSystemService: Boolean = false,
) {
    val source: InstallSource get() = InstallSources.classify(system, installer)
    val version: VersionRef get() = VersionRef(versionName, versionCode)
}

/**
 * Which packages the inventory counts as installed. Apps Belay hides (blocked apps) are
 * still installed, but PackageManager treats a hidden package as uninstalled unless asked
 * with MATCH_UNINSTALLED_PACKAGES, and that flag also returns packages uninstalled with
 * their data kept. ApplicationInfo.FLAG_INSTALLED tells the two apart (AOSP 17
 * `PackageUserStateUtils.isAvailable`, `PackageInfoUtils`). So the reader asks with the
 * flag and keeps what [installed] says: hiding an app never reads as removing it.
 */
object PackagePresence {
    /** ApplicationInfo.FLAG_INSTALLED (1 << 23), mirrored so :core stays free of Android classes. */
    const val FLAG_INSTALLED = 0x00800000

    /** [appFlags] is ApplicationInfo.flags from a read with MATCH_UNINSTALLED_PACKAGES. */
    fun installed(appFlags: Int): Boolean = appFlags and FLAG_INSTALLED != 0
}

/** The raw fields of InstallSourceInfo. Kept so the mapping can be checked on a real phone. */
@Serializable
data class InstallerInfo(
    val installing: String? = null,
    val initiating: String? = null,
    val originating: String? = null,
    /** API 34+. */
    val updateOwner: String? = null,
    /** PackageInstaller.PACKAGE_SOURCE_*, API 33+. */
    val packageSource: Int? = null,
)

@Serializable
data class VersionRef(val name: String?, val code: Long) {
    override fun toString(): String = if (name.isNullOrBlank()) "$code" else "$name ($code)"
}
