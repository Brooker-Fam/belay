package family.brooker.belay.core

object PlaySystemServices {
    private val signers = mapOf(
        "com.google.android.contactkeys" to "d9e1735b2a3951273a8735b7669ef19ef53af1c1275cba31393c18408b0379d0",
        "com.google.android.safetycore" to "133e1925a9b992d327fa1f6c4ba8d57c3b2ebd1f1da4de6b0bfa0bd0411a7ca4",
    )

    fun classify(app: PackageRecord, signedBy: (String) -> Boolean): PackageRecord {
        val signer = signers[app.packageName]
        val verified = signer != null && !app.system && !app.updatedSystem && !app.launchable &&
            app.installer.installing == InstallSources.PLAY_STORE_PACKAGE &&
            app.installer.initiating == InstallSources.PLAY_STORE_PACKAGE && signedBy(signer)
        return if (verified == app.playSystemService) app else app.copy(playSystemService = verified)
    }
}
