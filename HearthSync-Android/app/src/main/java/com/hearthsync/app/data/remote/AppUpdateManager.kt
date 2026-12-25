package com.hearthsync.app.data.remote

import android.app.DownloadManager
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.net.Uri
import android.os.Build
import android.os.Environment
import androidx.core.content.ContextCompat
import androidx.core.content.FileProvider
import com.google.firebase.firestore.FirebaseFirestore
import com.hearthsync.app.BuildConfig
import dagger.hilt.android.qualifiers.ApplicationContext
import kotlinx.coroutines.tasks.await
import java.io.File
import javax.inject.Inject
import javax.inject.Singleton

data class AppReleaseInfo(
    val versionCode: Int,
    val versionName: String,
    val downloadUrl: String,
    val releaseNotes: String
)

sealed interface UpdateCheckResult {
    data object UpToDate : UpdateCheckResult
    data class UpdateAvailable(val release: AppReleaseInfo) : UpdateCheckResult
    data class Error(val message: String) : UpdateCheckResult
}

@Singleton
class AppUpdateManager @Inject constructor(
    @ApplicationContext private val context: Context,
    private val firestore: FirebaseFirestore
) {
    /**
     * Checks free Firestore document: appUpdates/latest
     * Fields: versionCode (number), versionName (string), downloadUrl (direct HTTPS APK link), releaseNotes (string)
     */
    suspend fun checkForUpdate(): UpdateCheckResult = runCatching {
        val doc = firestore.collection("appUpdates").document("latest").get().await()
        if (!doc.exists()) return@runCatching UpdateCheckResult.UpToDate

        val remoteCode = (doc.getLong("versionCode") ?: 0L).toInt()
        val remoteName = doc.getString("versionName").orEmpty()
        val downloadUrl = doc.getString("downloadUrl").orEmpty()
        val notes = doc.getString("releaseNotes").orEmpty()

        if (remoteCode > BuildConfig.VERSION_CODE && downloadUrl.startsWith("https://")) {
            UpdateCheckResult.UpdateAvailable(
                AppReleaseInfo(
                    versionCode = remoteCode,
                    versionName = remoteName.ifBlank { "v$remoteCode" },
                    downloadUrl = downloadUrl,
                    releaseNotes = notes
                )
            )
        } else {
            UpdateCheckResult.UpToDate
        }
    }.getOrElse {
        UpdateCheckResult.Error("Could not check for updates right now. Check your internet connection.")
    }

    /** Downloads the APK via Android DownloadManager and launches the system installer once complete. */
    fun downloadAndInstall(release: AppReleaseInfo, onStatus: (String) -> Unit) {
        runCatching {
            val fileName = "HearthSync-${release.versionName}.apk".replace(Regex("[^a-zA-Z0-9._-]"), "_")
            val targetFile = File(context.getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS), fileName)
            if (targetFile.exists()) targetFile.delete()

            val dm = context.getSystemService(Context.DOWNLOAD_SERVICE) as DownloadManager
            val request = DownloadManager.Request(Uri.parse(release.downloadUrl))
                .setTitle("HearthSync update ${release.versionName}")
                .setDescription("Downloading newest version...")
                .setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED)
                .setDestinationInExternalFilesDir(context, Environment.DIRECTORY_DOWNLOADS, fileName)
                .setMimeType("application/vnd.android.package-archive")

            val downloadId = dm.enqueue(request)
            onStatus("Downloading ${release.versionName}...")

            val receiver = object : BroadcastReceiver() {
                override fun onReceive(ctx: Context?, intent: Intent?) {
                    val id = intent?.getLongExtra(DownloadManager.EXTRA_DOWNLOAD_ID, -1L) ?: -1L
                    if (id == downloadId) {
                        runCatching { context.unregisterReceiver(this) }
                        val query = DownloadManager.Query().setFilterById(downloadId)
                        val cursor = dm.query(query)
                        val succeeded = cursor?.use { c ->
                            if (c.moveToFirst()) {
                                val statusIdx = c.getColumnIndex(DownloadManager.COLUMN_STATUS)
                                statusIdx >= 0 && c.getInt(statusIdx) == DownloadManager.STATUS_SUCCESSFUL
                            } else false
                        } ?: false
                        if (!succeeded) {
                            onStatus("Download failed. Verify the APK URL is a direct HTTPS file link.")
                            return
                        }
                        launchInstaller(targetFile, release.versionName, onStatus)
                    }
                }
            }

            ContextCompat.registerReceiver(
                context,
                receiver,
                IntentFilter(DownloadManager.ACTION_DOWNLOAD_COMPLETE),
                ContextCompat.RECEIVER_NOT_EXPORTED
            )
        }.onFailure {
            onStatus("Download failed: ${it.localizedMessage ?: "unknown error"}")
        }
    }

    private fun launchInstaller(apkFile: File, versionName: String, onStatus: (String) -> Unit) {
        if (!apkFile.exists()) {
            onStatus("Downloaded APK not found. Please tap Update Now again.")
            return
        }
        val contentUri = FileProvider.getUriForFile(
            context,
            "${context.packageName}.fileprovider",
            apkFile
        )
        val installIntent = Intent(Intent.ACTION_VIEW).apply {
            setDataAndType(contentUri, "application/vnd.android.package-archive")
            addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && !context.packageManager.canRequestPackageInstalls()) {
            val permIntent = Intent(
                android.provider.Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                Uri.parse("package:${context.packageName}")
            ).apply { addFlags(Intent.FLAG_ACTIVITY_NEW_TASK) }
            onStatus("Allow 'Install unknown apps' for HearthSync, then tap Update Now again.")
            runCatching { context.startActivity(permIntent) }
            return
        }
        onStatus("Installer opened for $versionName. Tap Update to finish.")
        runCatching { context.startActivity(installIntent) }
    }
}
