package com.hearthsync.app.data.remote

import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.provider.Settings
import androidx.core.content.FileProvider
import com.google.firebase.firestore.FirebaseFirestore
import com.hearthsync.app.BuildConfig
import dagger.hilt.android.qualifiers.ApplicationContext
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.tasks.await
import kotlinx.coroutines.withContext
import java.io.BufferedInputStream
import java.io.File
import java.io.FileInputStream
import java.io.FileOutputStream
import java.net.HttpURLConnection
import java.net.URL
import java.net.UnknownHostException
import java.util.Locale
import javax.inject.Inject
import javax.inject.Singleton
import kotlin.coroutines.coroutineContext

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

sealed interface UpdateProgressEvent {
    data class Downloading(val progress: Float, val message: String) : UpdateProgressEvent
    data class ReadyToInstall(val apkFile: File, val versionName: String, val needsPermission: Boolean) : UpdateProgressEvent
    data class Failed(val message: String) : UpdateProgressEvent
    data object Cancelled : UpdateProgressEvent
}

@Singleton
class AppUpdateManager @Inject constructor(
    @ApplicationContext private val context: Context,
    private val firestore: FirebaseFirestore
) {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private var activeDownloadJob: Job? = null
    @Volatile private var activeConnection: HttpURLConnection? = null

    fun canRequestPackageInstalls(): Boolean =
        Build.VERSION.SDK_INT < Build.VERSION_CODES.O || context.packageManager.canRequestPackageInstalls()

    suspend fun checkForUpdate(): UpdateCheckResult = runCatching {
        val doc = firestore.collection("appUpdates").document("latest").get().await()
        if (!doc.exists()) return@runCatching UpdateCheckResult.UpToDate

        val remoteCode = (doc.getLong("versionCode") ?: 0L).toInt()
        val remoteName = doc.getString("versionName").orEmpty().trim()
        val downloadUrl = doc.getString("downloadUrl").orEmpty().trim()
        val notes = doc.getString("releaseNotes").orEmpty().trim()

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
    }.getOrElse { ex ->
        val detail = ex.localizedMessage?.takeIf { it.isNotBlank() } ?: "Check your internet connection."
        UpdateCheckResult.Error("Could not check for updates: $detail")
    }

    fun cancelDownload() {
        activeDownloadJob?.cancel()
        activeDownloadJob = null
        val conn = activeConnection
        activeConnection = null
        if (conn != null) {
            scope.launch { runCatching { conn.disconnect() } }
        }
    }

    /**
     * Streams the APK directly via HttpURLConnection with manual cross-host redirect handling
     * (github.com -> objects.githubusercontent.com), exact % + MB progress, HTTP status reporting,
     * and APK magic-byte verification (never hangs silently like DownloadManager!).
     */
    fun downloadAndInstall(release: AppReleaseInfo, onEvent: (UpdateProgressEvent) -> Unit) {
        activeDownloadJob?.cancel()
        activeDownloadJob = scope.launch {
            val cleanUrl = release.downloadUrl.trim()
            if (!cleanUrl.startsWith("https://")) {
                emitMain(onEvent, UpdateProgressEvent.Failed("Update URL must start with https://"))
                return@launch
            }

            val updatesDir = File(context.cacheDir, "updates").apply { mkdirs() }
            val safeName = "HearthSync-${release.versionName}.apk".replace(Regex("[^a-zA-Z0-9._-]"), "_")
            val finalFile = File(updatesDir, safeName)
            val tempFile = File(updatesDir, "$safeName.tmp")
            if (tempFile.exists()) tempFile.delete()

            var connection: HttpURLConnection? = null
            try {
                emitMain(onEvent, UpdateProgressEvent.Downloading(0f, "Connecting to server..."))

                connection = openWithRedirects(cleanUrl, maxRedirects = 8)
                activeConnection = connection
                val code = connection.responseCode
                if (code !in 200..299) {
                    val hint = when (code) {
                        401, 403 -> "Access denied (HTTP $code). Make sure your GitHub repo or release link is Public."
                        404 -> "File not found (HTTP 404). Make sure the repo is Public and the direct .apk URL in Firestore is exact."
                        in 500..599 -> "Server error (HTTP $code). Please try again in a minute."
                        else -> "Download failed with HTTP $code."
                    }
                    emitMain(onEvent, UpdateProgressEvent.Failed(hint))
                    return@launch
                }

                val contentType = connection.contentType.orEmpty().lowercase(Locale.US)
                if (contentType.contains("text/html")) {
                    emitMain(
                        onEvent,
                        UpdateProgressEvent.Failed("Link returned a web page instead of an APK file. Use the direct GitHub Release .apk asset link.")
                    )
                    return@launch
                }

                val totalBytes = connection.contentLengthLong
                var downloadedBytes = 0L
                var lastEmitMs = 0L

                BufferedInputStream(connection.inputStream, 16 * 1024).use { input ->
                    FileOutputStream(tempFile).use { output ->
                        val buffer = ByteArray(16 * 1024)
                        while (true) {
                            coroutineContext.ensureActive()
                            val read = input.read(buffer)
                            if (read == -1) break
                            output.write(buffer, 0, read)
                            downloadedBytes += read

                            val now = System.currentTimeMillis()
                            if (now - lastEmitMs >= 100L || (totalBytes > 0L && downloadedBytes >= totalBytes)) {
                                lastEmitMs = now
                                val progress = if (totalBytes > 0L) {
                                    (downloadedBytes.toFloat() / totalBytes.toFloat()).coerceIn(0f, 1f)
                                } else 0f
                                val msg = if (totalBytes > 0L) {
                                    val pct = (progress * 100f).toInt()
                                    "Downloading ${release.versionName} · $pct% (${formatMb(downloadedBytes)} / ${formatMb(totalBytes)})"
                                } else {
                                    "Downloading ${release.versionName} · ${formatMb(downloadedBytes)}"
                                }
                                emitMain(onEvent, UpdateProgressEvent.Downloading(progress, msg))
                            }
                        }
                        output.flush()
                    }
                }

                if (!isValidApkFile(tempFile)) {
                    tempFile.delete()
                    emitMain(
                        onEvent,
                        UpdateProgressEvent.Failed("Downloaded file is not a valid APK (verify the GitHub Release link is public and direct).")
                    )
                    return@launch
                }

                if (finalFile.exists()) finalFile.delete()
                if (!tempFile.renameTo(finalFile)) {
                    tempFile.copyTo(finalFile, overwrite = true)
                    tempFile.delete()
                }

                withContext(Dispatchers.Main) {
                    val needsPerm = !canRequestPackageInstalls()
                    onEvent(UpdateProgressEvent.ReadyToInstall(finalFile, release.versionName, needsPerm))
                    launchInstaller(finalFile, release.versionName, onEvent)
                }
            } catch (_: CancellationException) {
                if (tempFile.exists()) tempFile.delete()
                emitMain(onEvent, UpdateProgressEvent.Cancelled)
            } catch (_: UnknownHostException) {
                if (tempFile.exists()) tempFile.delete()
                if (!coroutineContext.isActive) {
                    emitMain(onEvent, UpdateProgressEvent.Cancelled)
                } else {
                    emitMain(onEvent, UpdateProgressEvent.Failed("No internet connection or host unreachable. Check Wi-Fi / mobile data and retry."))
                }
            } catch (ex: Exception) {
                if (tempFile.exists()) tempFile.delete()
                if (!coroutineContext.isActive) {
                    emitMain(onEvent, UpdateProgressEvent.Cancelled)
                } else {
                    val detail = ex.localizedMessage?.takeIf { it.isNotBlank() } ?: ex.javaClass.simpleName
                    emitMain(onEvent, UpdateProgressEvent.Failed("Download error: $detail"))
                }
            } finally {
                if (activeConnection === connection) activeConnection = null
                runCatching { connection?.disconnect() }
            }
        }
    }

    /** Opens the Android package installer (or Unknown App Sources toggle if needed). */
    fun launchInstaller(apkFile: File, versionName: String, onEvent: (UpdateProgressEvent) -> Unit) {
        if (!apkFile.exists()) {
            onEvent(UpdateProgressEvent.Failed("Downloaded APK is missing. Tap Retry to download again."))
            return
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && !context.packageManager.canRequestPackageInstalls()) {
            onEvent(UpdateProgressEvent.ReadyToInstall(apkFile, versionName, needsPermission = true))
            val permIntent = Intent(
                Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                Uri.parse("package:${context.packageName}")
            ).apply { addFlags(Intent.FLAG_ACTIVITY_NEW_TASK) }
            runCatching { context.startActivity(permIntent) }
            return
        }
        runCatching {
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
            onEvent(UpdateProgressEvent.ReadyToInstall(apkFile, versionName, needsPermission = false))
            context.startActivity(installIntent)
        }.onFailure { ex ->
            onEvent(UpdateProgressEvent.Failed("Could not open installer: ${ex.localizedMessage ?: "unknown error"}"))
        }
    }

    private fun openWithRedirects(startUrl: String, maxRedirects: Int): HttpURLConnection {
        var currentUrl = startUrl
        repeat(maxRedirects + 1) {
            val conn = (URL(currentUrl).openConnection() as HttpURLConnection).apply {
                instanceFollowRedirects = false
                connectTimeout = 15_000
                readTimeout = 30_000
                requestMethod = "GET"
                setRequestProperty("User-Agent", "HearthSync-Android/${BuildConfig.VERSION_NAME}")
                setRequestProperty("Accept", "application/vnd.android.package-archive, application/octet-stream, */*")
            }
            val code = conn.responseCode
            if (code in listOf(301, 302, 303, 307, 308)) {
                val location = conn.getHeaderField("Location")
                conn.disconnect()
                if (location.isNullOrBlank()) {
                    throw IllegalStateException("Server redirected (HTTP $code) without a Location header.")
                }
                currentUrl = URL(URL(currentUrl), location).toString()
            } else {
                return conn
            }
        }
        throw IllegalStateException("Too many redirects while downloading APK.")
    }

    private fun isValidApkFile(file: File): Boolean {
        if (!file.exists() || file.length() < 50_000L) return false
        return runCatching {
            FileInputStream(file).use { fis ->
                val magic = ByteArray(4)
                val read = fis.read(magic)
                // Every APK is a ZIP archive starting with PK
                read == 4 && magic[0] == 0x50.toByte() && magic[1] == 0x4B.toByte() &&
                    magic[2] == 0x03.toByte() && magic[3] == 0x04.toByte()
            }
        }.getOrDefault(false)
    }

    private fun formatMb(bytes: Long): String =
        String.format(Locale.US, "%.1f MB", bytes.toDouble() / (1024.0 * 1024.0))

    private suspend fun emitMain(onEvent: (UpdateProgressEvent) -> Unit, event: UpdateProgressEvent) {
        withContext(Dispatchers.Main) { onEvent(event) }
    }
}
