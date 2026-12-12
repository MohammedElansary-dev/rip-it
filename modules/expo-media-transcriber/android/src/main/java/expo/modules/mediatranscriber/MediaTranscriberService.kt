package expo.modules.mediatranscriber

import android.app.*
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Binder
import android.os.Build
import android.os.IBinder
import android.util.Log
import androidx.core.app.NotificationCompat
import com.yausername.ffmpeg.FFmpeg
import com.yausername.youtubedl_android.YoutubeDL
import com.yausername.youtubedl_android.YoutubeDLRequest
import kotlinx.coroutines.*
import java.io.BufferedReader
import java.io.File
import java.io.FileOutputStream
import java.io.InputStreamReader
import java.util.concurrent.atomic.AtomicBoolean

class MediaTranscriberService : Service() {

    private val binder = LocalBinder()
    private val serviceScope = CoroutineScope(Dispatchers.IO + SupervisorJob())
    private val isRunning = AtomicBoolean(false)
    @Volatile
    private var activeFfmpegProcess: Process? = null

    companion object {
        private const val TAG = "MediaTranscriberService"
        private const val NOTIFICATION_ID = 9876
        private const val CHANNEL_ID = "media_transcriber_channel"
        private const val CHANNEL_ID_DONE = "media_transcriber_done_channel"

        // Actions
        const val ACTION_START = "expo.modules.mediatranscriber.START"
        const val ACTION_START_LOCAL = "expo.modules.mediatranscriber.START_LOCAL"
        const val ACTION_STOP = "expo.modules.mediatranscriber.STOP"
        const val ACTION_COPY = "expo.modules.mediatranscriber.COPY"
        const val ACTION_SHARE = "expo.modules.mediatranscriber.SHARE"

        // Extra keys
        const val EXTRA_URL = "extra_url"
        const val EXTRA_LOCAL_URI = "extra_local_uri"
        const val EXTRA_DISPLAY_NAME = "extra_display_name"
        const val EXTRA_TEXT = "extra_text"

        // Global listener for the module to receive service events
        var serviceListener: ServiceListener? = null
        var activeInstance: MediaTranscriberService? = null
    }

    interface ServiceListener {
        fun onDownloadProgress(progress: Float, eta: String)
        fun onDownloadComplete(audioFilePath: String?, subtitleText: String?)
        fun onError(error: String)
        fun onCancelled()
    }

    inner class LocalBinder : Binder() {
        fun getService(): MediaTranscriberService = this@MediaTranscriberService
    }

    override fun onCreate() {
        super.onCreate()
        activeInstance = this
        createNotificationChannel()
    }

    override fun onBind(intent: Intent?): IBinder = binder

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        if (intent == null) return START_NOT_STICKY

        LogWriter.log(this, "Service received action: ${intent.action}")
        when (intent.action) {
            ACTION_START -> {
                val url = intent.getStringExtra(EXTRA_URL)
                if (url != null) {
                    startJob(url)
                } else {
                    stopSelf()
                }
            }
            ACTION_START_LOCAL -> {
                val uriString = intent.getStringExtra(EXTRA_LOCAL_URI) ?: intent.data?.toString()
                val displayName = intent.getStringExtra(EXTRA_DISPLAY_NAME) ?: "Local media"
                if (uriString != null) {
                    startLocalJob(uriString, displayName)
                } else {
                    stopSelf()
                }
            }
            ACTION_STOP -> {
                cancelJob()
            }
            ACTION_COPY -> {
                val text = intent.getStringExtra(EXTRA_TEXT) ?: ""
                copyToClipboard(text)
                stopForeground(true)
                stopSelf()
            }
            ACTION_SHARE -> {
                val text = intent.getStringExtra(EXTRA_TEXT) ?: ""
                shareText(text)
                stopForeground(true)
                stopSelf()
            }
        }
        return START_NOT_STICKY
    }

    private fun createNotificationChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val notificationManager =
                getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager

            // Silent channel — used during download/transcription progress updates
            val processingChannel = NotificationChannel(
                CHANNEL_ID,
                "Media Transcriber Processing",
                NotificationManager.IMPORTANCE_LOW
            ).apply {
                description = "Shows progress of downloader and audio transcription"
                setSound(null, null)
                enableVibration(false)
            }

            // Audible channel — used only for the completion notification
            val doneChannel = NotificationChannel(
                CHANNEL_ID_DONE,
                "Transcription Complete",
                NotificationManager.IMPORTANCE_DEFAULT
            ).apply {
                description = "Plays a sound when transcription finishes"
            }

            notificationManager.createNotificationChannel(processingChannel)
            notificationManager.createNotificationChannel(doneChannel)
        }
    }

    private fun getPendingIntent(action: String, extraText: String? = null): PendingIntent {
        val intent = Intent(this, MediaTranscriberService::class.java).apply {
            this.action = action
            if (extraText != null) {
                putExtra(EXTRA_TEXT, extraText)
            }
        }
        val flags = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        } else {
            PendingIntent.FLAG_UPDATE_CURRENT
        }
        return PendingIntent.getService(this, action.hashCode(), intent, flags)
    }

    private fun buildNotification(title: String, content: String, progress: Int = -1, finishedText: String? = null): Notification {
        val stopIntent = getPendingIntent(ACTION_STOP)

        val builder = NotificationCompat.Builder(this, CHANNEL_ID)
            .setContentTitle(title)
            .setContentText(content)
            .setSmallIcon(android.R.drawable.stat_sys_download)
            .setPriority(NotificationCompat.PRIORITY_LOW)
            .setOngoing(finishedText == null)

        if (finishedText != null) {
            builder.setSmallIcon(android.R.drawable.stat_sys_download_done)
                .addAction(
                    android.R.drawable.ic_menu_save,
                    "Copy Text",
                    getPendingIntent(ACTION_COPY, finishedText)
                )
                .addAction(
                    android.R.drawable.ic_menu_share,
                    "Share Text",
                    getPendingIntent(ACTION_SHARE, finishedText)
                )
        } else {
            builder.addAction(android.R.drawable.ic_menu_close_clear_cancel, "Cancel", stopIntent)
        }

        if (progress in 0..100) {
            builder.setProgress(100, progress, false)
        } else if (progress == -2) {
            // Indeterminate
            builder.setProgress(0, 0, true)
        }

        return builder.build()
    }

    private fun startJob(url: String) {
        if (!isRunning.compareAndSet(false, true)) {
            LogWriter.log(this, "Service job is already running, ignoring duplicate start request", "WARN")
            return
        }

        LogWriter.log(this, "Starting download and processing job for: $url")
        val initialNotification = buildNotification("Processing link", "Checking URL and formats...", -2)
        startForeground(NOTIFICATION_ID, initialNotification)

        serviceScope.launch {
            try {
                // For Instagram URLs, resolve the direct CDN URL via the embed endpoint.
                // This bypasses Instagram's bot detection entirely — the embed endpoint
                // has no impersonation requirement because it's designed for third-party
                // website embeds. We extract the og:video URL from the HTML, then pass
                // that plain CDN URL to yt-dlp which treats it as a direct file download
                // with no Instagram extractor involved.
                val downloadUrl = if (isInstagramUrl(url)) {
                    LogWriter.log(this@MediaTranscriberService, "Instagram URL detected — resolving CDN URL via embed endpoint...")
                    updateNotification("Processing link", "Resolving media URL...", -2)
                    val resolved = resolveInstagramCdnUrl(url)
                    LogWriter.log(this@MediaTranscriberService, "Resolved CDN URL: $resolved")
                    resolved
                } else {
                    url
                }

                LogWriter.log(this@MediaTranscriberService, "Downloading audio stream...")
                updateNotification("Downloading Audio", "Connecting to stream...", -2)
                val tempWavFile = File(cacheDir, "temp_transcription_${System.currentTimeMillis()}.wav")
                downloadAudio(downloadUrl, tempWavFile)

                if (tempWavFile.exists() && tempWavFile.length() > 0) {
                    LogWriter.log(this@MediaTranscriberService, "Audio download complete. Path: ${tempWavFile.absolutePath}, Size: ${tempWavFile.length()} bytes")
                    updateNotification("Inference Ready", "Starting local transcription...", -2)
                    serviceListener?.onDownloadComplete(tempWavFile.absolutePath, null)
                } else {
                    throw Exception("Downloaded audio file is missing or empty")
                }

            } catch (e: CancellationException) {
                LogWriter.log(this@MediaTranscriberService, "Download job was cancelled.")
                serviceListener?.onCancelled()
                stopForeground(true)
                stopSelf()
            } catch (e: Exception) {
                LogWriter.log(this@MediaTranscriberService, "Job failed with exception: ${e.message}", "ERROR")
                serviceListener?.onError(e.message ?: "Unknown download error")
                stopForeground(true)
                stopSelf()
            } finally {
                isRunning.set(false)
            }
        }
    }

    private fun startLocalJob(uriString: String, displayName: String) {
        if (!isRunning.compareAndSet(false, true)) {
            LogWriter.log(this, "Service job is already running, ignoring duplicate local start request", "WARN")
            return
        }

        LogWriter.log(this, "Starting local media extraction job: $displayName")
        val initialNotification = buildNotification("Processing Local File", displayName, -2)
        startForeground(NOTIFICATION_ID, initialNotification)

        serviceScope.launch {
            val tempInputFile = File(cacheDir, "temp_local_in_${System.currentTimeMillis()}.tmp")
            val tempWavFile = File(cacheDir, "temp_transcription_${System.currentTimeMillis()}.wav")
            try {
                FFmpeg.getInstance().init(applicationContext)

                val uri = Uri.parse(uriString)
                updateNotification("Reading Local File", displayName, 15)
                serviceListener?.onDownloadProgress(15f, "")

                val inputStream = contentResolver.openInputStream(uri)
                    ?: throw Exception("Could not open selected file.")
                inputStream.use { input ->
                    FileOutputStream(tempInputFile).use { output ->
                        val buffer = ByteArray(64 * 1024)
                        while (true) {
                            if (!isActive) throw CancellationException("Cancelled during file read")
                            val read = input.read(buffer)
                            if (read <= 0) break
                            output.write(buffer, 0, read)
                        }
                    }
                }

                if (!isActive) throw CancellationException("Cancelled before FFmpeg")
                if (!tempInputFile.exists() || tempInputFile.length() == 0L) {
                    throw Exception("Selected file is empty or unreadable.")
                }

                val ffmpegBin = File(applicationInfo.nativeLibraryDir, "libffmpeg.so")
                if (!ffmpegBin.exists()) {
                    throw Exception("Bundled FFmpeg binary was not found.")
                }
                val baseDir = File(noBackupFilesDir, "youtubedl-android/packages")
                val ldLibraryPath = listOf(
                    File(baseDir, "ffmpeg/usr/lib").absolutePath,
                    File(baseDir, "python/usr/lib").absolutePath
                ).joinToString(":")

                updateNotification("Extracting Audio", displayName, 55)
                serviceListener?.onDownloadProgress(55f, "")

                val pb = ProcessBuilder(
                    ffmpegBin.absolutePath,
                    "-y",
                    "-i", tempInputFile.absolutePath,
                    "-vn",
                    "-ar", "16000",
                    "-ac", "1",
                    "-c:a", "pcm_s16le",
                    tempWavFile.absolutePath
                ).apply {
                    redirectErrorStream(true)
                    environment()["LD_LIBRARY_PATH"] = ldLibraryPath
                }

                val process = pb.start()
                activeFfmpegProcess = process

                val tailLines = ArrayDeque<String>(25)
                BufferedReader(InputStreamReader(process.inputStream)).use { reader ->
                    while (true) {
                        val line = reader.readLine() ?: break
                        if (tailLines.size >= 25) tailLines.removeFirst()
                        tailLines.addLast(line)
                    }
                }

                val exitCode = process.waitFor()
                if (!isActive) throw CancellationException("Cancelled during audio extraction")

                if (exitCode != 0 || !tempWavFile.exists() || tempWavFile.length() == 0L) {
                    val ffmpegTail = tailLines.joinToString("\n")
                    LogWriter.log(this@MediaTranscriberService, "[LocalFFmpeg] exit=$exitCode\n$ffmpegTail", "ERROR")
                    if (ffmpegTail.contains("does not contain any stream", ignoreCase = true) ||
                        ffmpegTail.contains("Output file #0 does not contain", ignoreCase = true)
                    ) {
                        throw Exception("This file does not contain an audio track.")
                    }
                    throw Exception("Failed to extract audio from the selected file (FFmpeg exit $exitCode).")
                }

                LogWriter.log(
                    this@MediaTranscriberService,
                    "[LocalFFmpeg] ✅ Extracted ${tempWavFile.length()} bytes to ${tempWavFile.absolutePath}"
                )
                serviceListener?.onDownloadProgress(100f, "")
                updateNotification("Inference Ready", "Starting local transcription...", -2)
                serviceListener?.onDownloadComplete(tempWavFile.absolutePath, null)
            } catch (e: CancellationException) {
                LogWriter.log(this@MediaTranscriberService, "Local extraction job was cancelled.")
                tempWavFile.delete()
                serviceListener?.onCancelled()
                stopForeground(true)
                stopSelf()
            } catch (e: Exception) {
                LogWriter.log(this@MediaTranscriberService, "Local job failed: ${e.message}", "ERROR")
                tempWavFile.delete()
                serviceListener?.onError(e.message ?: "Failed to process local media file")
                stopForeground(true)
                stopSelf()
            } finally {
                try {
                    activeFfmpegProcess?.destroy()
                } catch (_: Exception) {}
                activeFfmpegProcess = null
                tempInputFile.delete()
                isRunning.set(false)
            }
        }
    }

    private fun cancelJob() {
        LogWriter.log(this, "cancelJob requested")
        try {
            activeFfmpegProcess?.destroy()
        } catch (_: Exception) {}
        activeFfmpegProcess = null
        serviceScope.coroutineContext.cancelChildren()
        serviceListener?.onCancelled()
        stopForeground(true)
        stopSelf()
    }

    private fun isInstagramUrl(url: String): Boolean {
        val lower = url.lowercase()
        return lower.contains("instagram.com/reel/") || lower.contains("instagram.com/p/")
    }

    /**
     * Extracts the direct CDN video URL from an Instagram reel/post.
     *
     * Uses the same approach as cobalt (imputnet/cobalt): fetches the
     * captioned embed page and parses the JSON media data from the embedded
     * JavaScript init call. This endpoint requires no authentication and
     * carries no bot/impersonation protection since it powers third-party
     * website embeds.
     */
    private fun resolveInstagramCdnUrl(instagramUrl: String): String {
        // Extract the shortcode from URLs like:
        //   https://www.instagram.com/reel/EXAMPLE_SHORTCODE/?igsh=...
        //   https://www.instagram.com/p/EXAMPLE_SHORTCODE/
        val shortcodeRegex = Regex("""instagram\.com/(?:reel|p)/([A-Za-z0-9_\-]+)""")
        val shortcode = shortcodeRegex.find(instagramUrl)?.groupValues?.get(1)
            ?: throw Exception("Could not extract Instagram shortcode from URL: $instagramUrl")

        // Use the captioned embed endpoint — same as cobalt's requestHTML strategy
        val embedUrl = "https://www.instagram.com/p/$shortcode/embed/captioned/"
        LogWriter.log(this, "Fetching Instagram embed page: $embedUrl")

        val connection = java.net.URL(embedUrl).openConnection() as java.net.HttpURLConnection
        connection.apply {
            requestMethod = "GET"
            connectTimeout = 15_000
            readTimeout = 15_000
            // Match cobalt's embedHeaders exactly for best compatibility
            setRequestProperty("User-Agent", "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36")
            setRequestProperty("Accept", "text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,image/apng,*/*;q=0.8,application/signed-exchange;v=b3;q=0.7")
            setRequestProperty("Accept-Language", "en-GB,en;q=0.9")
            setRequestProperty("Cache-Control", "max-age=0")
            setRequestProperty("Dnt", "1")
            setRequestProperty("Sec-Ch-Ua", "\"Chromium\";v=\"124\", \"Google Chrome\";v=\"124\", \"Not-A.Brand\";v=\"99\"")
            setRequestProperty("Sec-Ch-Ua-Mobile", "?0")
            setRequestProperty("Sec-Ch-Ua-Platform", "\"macOS\"")
            setRequestProperty("Sec-Fetch-Dest", "document")
            setRequestProperty("Sec-Fetch-Mode", "navigate")
            setRequestProperty("Sec-Fetch-Site", "none")
            setRequestProperty("Sec-Fetch-User", "?1")
            setRequestProperty("Upgrade-Insecure-Requests", "1")
            instanceFollowRedirects = true
        }

        val responseCode = connection.responseCode
        if (responseCode != 200) {
            throw Exception("Instagram embed page returned HTTP $responseCode for shortcode: $shortcode")
        }

        val html = connection.inputStream.bufferedReader().readText()
        connection.disconnect()

        LogWriter.log(this, "Embed page fetched (${html.length} chars), parsing video URL...")

        // ── Comprehensive debug: log every relevant pattern present in the HTML ──
        // This runs on every Instagram attempt so we can diagnose parse failures
        // without needing a second build cycle.
        val hasInit           = html.contains("\"init\",[]")
        val hasVideoVersions  = html.contains("video_versions")
        val hasPlayableUrl    = html.contains("playable_url")
        val hasOgVideo        = html.contains("og:video")
        val hasContextJSON    = html.contains("contextJSON")
        val hasWatchOnIG      = html.contains("Watch on Instagram") || html.contains("watch_on_instagram")
        val hasMediaId        = html.contains("media_id")
        val hasDashInfo       = html.contains("dash_info") || html.contains("dash_manifest") || html.contains("video_dash_manifest")
        val hasVideoUrl       = html.contains("video_url")
        val hasScontent       = html.contains("scontent")
        val hasFbcdn          = html.contains("fbcdn.net")
        val hasMp4            = html.contains(".mp4")
        LogWriter.log(this, "[IG-DEBUG] Patterns — init:$hasInit video_versions:$hasVideoVersions playable_url:$hasPlayableUrl og:video:$hasOgVideo contextJSON:$hasContextJSON watchOnIG:$hasWatchOnIG media_id:$hasMediaId dash_info:$hasDashInfo video_url:$hasVideoUrl scontent:$hasScontent fbcdn:$hasFbcdn mp4:$hasMp4")

        // Dump the first 2000 chars of the HTML to see the page structure
        val htmlPreview = html.take(2000).replace("\n", " ").replace("\r", "")
        LogWriter.log(this, "[IG-DEBUG] HTML start: $htmlPreview")

        // If there's a .mp4 URL anywhere in the page, extract and log the first one
        val anyMp4Regex = Regex("""https?://[^\s"'<>]*\.mp4[^\s"'<>]*""")
        val firstMp4 = anyMp4Regex.find(html)
        if (firstMp4 != null) {
            LogWriter.log(this, "[IG-DEBUG] First .mp4 URL found in raw HTML: ${firstMp4.value.take(300)}")
        } else {
            LogWriter.log(this, "[IG-DEBUG] No .mp4 URL found anywhere in the HTML")
        }

        // Log the first occurrence of each key field with surrounding context (100 chars each side)
        listOf("video_versions", "playable_url", "video_url", "contextJSON").forEach { key ->
            val idx = html.indexOf(key)
            if (idx >= 0) {
                val start = maxOf(0, idx - 50)
                val end   = minOf(html.length, idx + 200)
                LogWriter.log(this, "[IG-DEBUG] Context around '$key': ...${html.substring(start, end).replace("\n", " ")}...")
            }
        }

        // Strategy 1: Parse the contextJSON string — contains GraphQL media data
        // Structure: contextJSON="{\"gql_data\":{\"shortcode_media\":{...\"video_url\":\"...\"}}}
        val contextJsonStrMatch = Regex(""""contextJSON"\s*:\s*"((?:[^"\\]|\\.)*)"""").find(html)
        if (contextJsonStrMatch != null) {
            try {
                // Unescape the JSON string value (\" → ", \/ → /)
                val contextJsonStr = contextJsonStrMatch.groupValues[1]
                    .replace("\\\"", "\"")
                    .replace("\\/", "/")
                    .replace("\\\\", "\\")
                val contextObj = org.json.JSONObject(contextJsonStr)
                // Path: gql_data → shortcode_media → video_url
                val videoUrl = contextObj
                    .optJSONObject("gql_data")
                    ?.optJSONObject("shortcode_media")
                    ?.optString("video_url")
                if (!videoUrl.isNullOrBlank()) {
                    LogWriter.log(this, "Video URL extracted from contextJSON.gql_data.shortcode_media.video_url (strategy 1)")
                    return videoUrl
                }
                // Alternate path: context → video_url directly
                val directUrl = contextObj
                    .optJSONObject("context")
                    ?.optString("video_url")
                if (!directUrl.isNullOrBlank()) {
                    LogWriter.log(this, "Video URL extracted from contextJSON.context.video_url (strategy 1b)")
                    return directUrl
                }
            } catch (e: Exception) {
                LogWriter.log(this, "Strategy 1 contextJSON parse failed: ${e.message}", "WARN")
            }
        }

        // Strategy 2: Parse the JS init blob — older embed format
        // cobalt pattern: "init",[],[(contextJSON data)]]
        val initPattern = Regex(""""init",\[\],\[(.*?)\]\],""")
        val initMatch = initPattern.find(html)
        if (initMatch != null) {
            try {
                val initJson = org.json.JSONObject(initMatch.groupValues[1])
                val contextJsonInner = initJson.optString("contextJSON")
                if (contextJsonInner.isNotBlank()) {
                    val context = org.json.JSONObject(contextJsonInner)
                    val media = context.optJSONObject("media")
                    val videoVersions = media?.optJSONArray("video_versions")
                    val videoUrl = videoVersions?.optJSONObject(0)?.optString("url")
                    if (!videoUrl.isNullOrBlank()) {
                        LogWriter.log(this, "Video URL extracted from init JSON video_versions (strategy 2)")
                        return videoUrl
                    }
                }
            } catch (e: Exception) {
                LogWriter.log(this, "Strategy 2 init JSON parse failed: ${e.message}", "WARN")
            }
        }

        // Strategy 3: Direct regex scan for video_url with escaped slashes
        val videoUrlPattern = Regex(""""video_url"\s*:\s*"((?:[^"\\]|\\.)*)"""")
        val videoUrlMatch = videoUrlPattern.find(html)
        if (videoUrlMatch != null) {
            val rawUrl = videoUrlMatch.groupValues[1]
                .replace("\\/", "/")
                .replace("\\\"", "\"")
            if (rawUrl.startsWith("http")) {
                LogWriter.log(this, "Video URL extracted via video_url regex scan (strategy 3)")
                return rawUrl
            }
        }

        // Strategy 4: video_versions array scan
        val videoVersionsPattern = Regex(""""video_versions":\s*\[\s*\{[^}]*?"url"\s*:\s*"([^"]+)""")
        val videoVersionsMatch = videoVersionsPattern.find(html)
        if (videoVersionsMatch != null) {
            val rawUrl = videoVersionsMatch.groupValues[1].replace("\\/", "/")
            LogWriter.log(this, "Video URL extracted via video_versions scan (strategy 4)")
            return rawUrl
        }

        // Strategy 5: playable_url field
        val playableUrlPattern = Regex(""""playable_url"\s*:\s*"((?:[^"\\]|\\.)*)"""")
        val playableUrlMatch = playableUrlPattern.find(html)
        if (playableUrlMatch != null) {
            val rawUrl = playableUrlMatch.groupValues[1].replace("\\/", "/")
            if (rawUrl.startsWith("http")) {
                LogWriter.log(this, "Video URL extracted via playable_url (strategy 5)")
                return rawUrl
            }
        }

        // Strategy 6: og:video meta tag (oldest format)
        val ogVideoRegex = Regex("""<meta\s+property="og:video(?::secure_url)?"\s+content="([^"]+)"""")
        val ogUrl = ogVideoRegex.find(html)?.groupValues?.get(1)
        if (!ogUrl.isNullOrBlank()) {
            LogWriter.log(this, "Video URL extracted from og:video meta tag (strategy 6)")
            return ogUrl
        }

        // Pick a human-readable error based on what the embed page actually contained.
        val friendlyError = when {
            // Embed page explicitly shows "Watch on Instagram" — licensed music or region-locked
            hasWatchOnIG ->
                "This reel uses licensed music from Instagram's library, which can't be downloaded. " +
                "Try a reel that uses the creator's own audio."

            // Page has a DASH manifest but no direct video_url — music reels split into separate streams
            hasDashInfo && !hasVideoUrl ->
                "This reel streams its audio separately (DASH format), which usually means it has " +
                "licensed music attached. It can't be extracted with the current method."

            // Page came back almost empty — likely a deleted or private post
            html.length < 5000 ->
                "This reel appears to be private, deleted, or unavailable in your region."

            // contextJSON was present but null — Instagram withheld the media data
            hasContextJSON && !hasVideoUrl ->
                "Instagram didn't include video data for this reel. It may use licensed music " +
                "or have restricted playback outside the app."

            // Page loaded fine but no video data at all
            else ->
                "Couldn't find a downloadable video in this reel. It may be private, " +
                "region-restricted, or use licensed music that Instagram blocks from downloading."
        }
        LogWriter.log(this, "[IG-DEBUG] Throwing friendly error: $friendlyError")
        throw Exception(friendlyError)
    }

    private fun downloadAudio(url: String, outputFile: File) {
        val useAria2c = YoutubeDLInitializer.aria2cAvailable
        // If this is a direct CDN URL (already resolved from Instagram embed page),
        // skip the extractor entirely and use yt-dlp purely as a downloader.
        val isDirectCdnUrl = url.contains("cdninstagram.com") || url.contains("fbcdn.net")
        val verbose = false

        LogWriter.log(this@MediaTranscriberService, "[Download] Downloader: ${if (useAria2c) "aria2c (libaria2c.so)" else "default (yt-dlp built-in)"}")
        LogWriter.log(this@MediaTranscriberService, "[Download] URL: $url")

        val request = YoutubeDLRequest(url).apply {
            addOption("-f", "bestaudio/best")
            addOption("--extract-audio")
            addOption("--audio-format", "wav")
            addOption("--postprocessor-args", "ffmpeg:-ar 16000 -ac 1 -c:a pcm_s16le")
            addOption("--no-check-certificates")
            if (!isDirectCdnUrl) {
                // Only apply TikTok extractor args for non-CDN URLs
                addOption("--extractor-args", "tiktok:impersonate=")
            }
            if (useAria2c && !isDirectCdnUrl) {
                // aria2c is useful for extractors but unnecessary for plain CDN downloads
                addOption("--downloader", "libaria2c.so")
            }
            if (verbose) {
                addOption("-v")
            }
            addOption("-o", outputFile.absolutePath)
        }

        // Log the full command so you can reproduce/debug in a terminal
        val cmd = request.buildCommand()
        LogWriter.log(this@MediaTranscriberService, "[Download] yt-dlp command: ${cmd.joinToString(" ")}")

        // Execute download with progress updates
        try {
            YoutubeDL.getInstance().execute(request) { progress, etaInSeconds, line ->
                val etaStr = if (etaInSeconds > 0) "${etaInSeconds}s" else "calculating..."
                serviceListener?.onDownloadProgress(progress, etaStr)
                updateNotification(
                    "Downloading Audio",
                    "Progress: ${progress.toInt()}% · ETA: $etaStr",
                    progress.toInt()
                )
                // In verbose mode, log EVERY line so we catch the one-shot capability
                // messages (e.g. "No module named 'xyz'") that only appear once.
                // Otherwise throttle to every ~20% + always-on for ERROR/WARNING.
                if (verbose ||
                    progress.toInt() % 20 == 0 ||
                    line.contains("ERROR", ignoreCase = true) ||
                    line.contains("WARNING", ignoreCase = true)
                ) {
                    LogWriter.log(this@MediaTranscriberService, "[Download] progress=${progress.toInt()}% | $line")
                }
            }
            LogWriter.log(this@MediaTranscriberService, "[Download] ✅ Download completed successfully (downloader: ${if (useAria2c) "aria2c" else "default"})")
        } catch (e: Exception) {
            LogWriter.log(this@MediaTranscriberService, "[Download] ❌ Failed (downloader was ${if (useAria2c) "aria2c" else "default"}): ${e.javaClass.simpleName}: ${e.message}", "ERROR")
            throw e
        }
    }

    private fun updateNotification(title: String, content: String, progress: Int) {
        val notification = buildNotification(title, content, progress)
        val notificationManager = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        notificationManager.notify(NOTIFICATION_ID, notification)
    }

    fun updateTranscriptionProgress(progress: Int) {
        updateNotification("Transcribing Audio", "Transcribing locally: $progress%", progress)
    }

    fun showFinishedNotification(resultText: String) {
        // Capped display in notification body, full text goes to clipboard/intent
        val preview = if (resultText.length > 120) resultText.substring(0, 117) + "..." else resultText
        val notification = NotificationCompat.Builder(this, CHANNEL_ID_DONE)
            .setContentTitle("Transcription Finished")
            .setContentText(preview)
            .setSmallIcon(android.R.drawable.stat_sys_download_done)
            .setPriority(NotificationCompat.PRIORITY_DEFAULT)
            .setOngoing(false)
            .addAction(
                android.R.drawable.ic_menu_save,
                "Copy Text",
                getPendingIntent(ACTION_COPY, resultText)
            )
            .addAction(
                android.R.drawable.ic_menu_share,
                "Share Text",
                getPendingIntent(ACTION_SHARE, resultText)
            )
            .build()
        val notificationManager = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        notificationManager.notify(NOTIFICATION_ID, notification)
    }

    private fun copyToClipboard(text: String) {
        val clipboard = getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
        val clip = ClipData.newPlainText("Transcription", text)
        clipboard.setPrimaryClip(clip)
        LogWriter.log(this, "Copied transcription text to clipboard (${text.length} chars)")
    }

    private fun shareText(text: String) {
        LogWriter.log(this, "Sharing transcription text (${text.length} chars)")
        val shareIntent = Intent(Intent.ACTION_SEND).apply {
            type = "text/plain"
            putExtra(Intent.EXTRA_TEXT, text)
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        val chooser = Intent.createChooser(shareIntent, "Share Transcription").apply {
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        startActivity(chooser)
    }

    override fun onDestroy() {
        serviceScope.cancel()
        super.onDestroy()
    }
}
