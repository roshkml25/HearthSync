package com.hearthsync.app.data.remote

import android.app.DownloadManager
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.Environment
import androidx.core.content.FileProvider
import com.google.firebase.firestore.FirebaseFirestore
import com.hearthsync.app.BuildConfig
import dagger.hilt.android.qualifiers.ApplicationContext
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.tasks.await
import kotlinx.coroutines.withContext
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

    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private var activePollJob: Job? = null

    /**
     * Downloads the APK via Android DownloadManager and polls progress reliably on all Android versions
     * (avoids Android 13+ RECEIVER_NOT_EXPORTED silently blocking ACTION_DOWNLOAD_COMPLETE).
     */
    fun downloadAndInstall(release: AppReleaseInfo, onStatus: (String) -> Unit) {
        activePollJob?.cancel()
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
            onStatus("Starting download for ${release.versionName}...")

            activePollJob = scope.launch {
                val query = DownloadManager.Query().setFilterById(downloadId)
                while (true) {
                    delay(600L)
                    val cursor = runCatching { dm.query(query) }.getOrNull()
                    var done = false
                    cursor?.use { c ->
                        if (!c.moveToFirst()) {
                            done = true
                            withContext(Dispatchers.Main) {
                                onStatus("Download was cancelled. Tap Update Now to retry.")
                            }
                            return@use
                        }
                        val statusIdx = c.getColumnIndex(DownloadManager.COLUMN_STATUS)
                        val bytesIdx = c.getColumnIndex(DownloadManager.COLUMN_BYTES_DOWNLOADED_SO_FAR)
                        val totalIdx = c.getColumnIndex(DownloadManager.COLUMN_TOTAL_SIZE_BYTES)
                        val reasonIdx = c.getColumnIndex(DownloadManager.COLUMN_REASON)

                        val status = if (statusIdx >= 0) c.getInt(statusIdx) else DownloadManager.STATUS_PENDING
                        val downloaded = if (bytesIdx >= 0) c.getLong(bytesIdx) else 0L
                        val total = if (totalIdx >= 0) c.getLong(totalIdx) else -1L
                        val reason = if (reasonIdx >= 0) c.getInt(reasonIdx) else 0

                        when (status) {
                            DownloadManager.STATUS_RUNNING -> {
                                val msg = if (total > 0L) {
                                    val pct = ((downloaded * 100L) / total).coerceIn(0L, 100L)
                                    "Downloading ${release.versionName}... $pct%"
                                } else {
                                    val kb = downloaded / 1024L
                                    "Downloading ${release.versionName}... ${kb} KB"
                                }
                                withContext(Dispatchers.Main) { onStatus(msg) }
                            }
                            DownloadManager.STATUS_PAUSED -> {
                                withContext(Dispatchers.Main) {
                                    onStatus("Download paused (waiting for network)...")
                                }
                            }
                            DownloadManager.STATUS_PENDING -> {
                                withContext(Dispatchers.Main) {
                                    onStatus("Queued download for ${release.versionName}...")
                                }
                            }
                            DownloadManager.STATUS_SUCCESSFUL -> {
                                done = true
                                withContext(Dispatchers.Main) {
                                    if (targetFile.exists() && targetFile.length() < 100_000L) {
                                        onStatus("Invalid APK file (check that the GitHub Release URL is public and direct).")
                                    } else {
                                        launchInstaller(targetFile, release.versionName, onStatus)
                                    }
                                }
                            }
                            DownloadManager.STATUS_FAILED -> {
                                done = true
                                withContext(Dispatchers.Main) {
                                    onStatus("Download failed (code $reason). Make sure the GitHub repo is Public and the APK link is direct.")
                                }
                            }
                        }
                    }
                    if (done) break
                }
            }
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
