package expo.modules.mediatranscriber

import android.app.Activity
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.provider.OpenableColumns
import android.util.Log
import com.yausername.aria2c.Aria2c
import com.yausername.ffmpeg.FFmpeg
import com.yausername.youtubedl_android.YoutubeDL
import com.yausername.youtubedl_android.YoutubeDL.UpdateChannel
import expo.modules.kotlin.Promise
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import java.io.File
import java.io.FileOutputStream
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

object YoutubeDLInitializer {
    private var initialized = false

    /**
     * Whether the aria2c external downloader is available. Set after [init].
     * The download service only uses aria2c when this is true, so a failure to
     * initialize it cannot break existing downloads — they fall back to the
     * default downloader automatically.
     */
    @Volatile
    var aria2cAvailable: Boolean = false
        private set

    fun init(context: Context) {
        if (!initialized) {
            synchronized(this) {
                if (!initialized) {
                    val appContext = context.applicationContext
                    try {
                        appContext.filesDir.mkdirs()
                        LogWriter.log(appContext, "Initializing YoutubeDL library...")
                        YoutubeDL.getInstance().init(appContext)
                        LogWriter.log(appContext, "YoutubeDL initialized successfully.")
                        // Log the running yt-dlp version so we can detect a stale install
                        // (the updater sometimes reports ALREADY_UP_TO_DATE on a bad install).
                        try {
                            val ver = YoutubeDL.getInstance().version(appContext)
                            LogWriter.log(appContext, "[yt-dlp] Running version: ${ver ?: "null/unknown"}")
                        } catch (e: Exception) {
                            LogWriter.log(appContext, "[yt-dlp] Could not read version: ${e.message}", "WARN")
                        }
                        LogWriter.log(appContext, "Initializing FFmpeg library...")
                        FFmpeg.getInstance().init(appContext)
                        LogWriter.log(appContext, "FFmpeg initialized successfully.")

                        // aria2c is optional — wrap in its own try/catch so a
                        // missing/damaged native lib can never block the app or
                        // prevent YoutubeDL/FFmpeg from being used.
                        try {
                            LogWriter.log(appContext, "Initializing Aria2c native downloader...")
                            Aria2c.getInstance().init(appContext)
                            aria2cAvailable = true
                            LogWriter.log(appContext, "[Aria2c] ✅ Initialized successfully — external native downloads are ENABLED.")
                        } catch (e: UnsatisfiedLinkError) {
                            // The .so was missing or wrong ABI — the most common failure.
                            aria2cAvailable = false
                            LogWriter.log(appContext, "[Aria2c] ❌ Native library failed to load (UnsatisfiedLinkError: ${e.message}). Downloads will use the default downloader.", "WARN")
                        } catch (e: Throwable) {
                            aria2cAvailable = false
                            LogWriter.log(appContext, "[Aria2c] ❌ Init failed (${e.javaClass.simpleName}: ${e.message}). Downloads will use the default downloader.", "WARN")
                        }

                        initialized = true
                        LogWriter.log(appContext, "[Init Summary] YoutubeDL ✅ | FFmpeg ✅ | Aria2c ${if (aria2cAvailable) "✅" else "⚠️ FALLBACK"}")
                    } catch (e: Exception) {
                        Log.e("YoutubeDLInitializer", "Failed to initialize YoutubeDL/FFmpeg", e)
                        LogWriter.log(appContext, "Failed to initialize YoutubeDL/FFmpeg: ${e.message}", "ERROR")
                    }
                }
            }
        }
    }
}

object LogWriter {
    fun log(context: Context, message: String, level: String = "INFO") {
        try {
            val timestamp = SimpleDateFormat("yyyy-MM-dd HH:mm:ss", Locale.US).format(Date())
            val logLine = "[$timestamp] [$level] [Native] $message\n"
            val file = File(context.filesDir, "logs.txt")

            // Append and cap at 300 lines
            var lines = if (file.exists()) file.readLines().toMutableList() else mutableListOf()
            lines.add(logLine.trim())
            if (lines.size > 300) {
                lines = lines.subList(lines.size - 300, lines.size).toMutableList()
            }
            file.writeText(lines.joinToString("\n") + "\n")
            Log.d("NativeLogger", logLine.trim())
        } catch (e: Exception) {
            Log.e("NativeLogger", "Failed to write log to file", e)
        }
    }
}

/**
 * Timestamp helpers for the 1-day yt-dlp auto-update cadence. Persisted to a
 * plain file under filesDir so no extra storage dependency is required.
 */
object YtDlpUpdateScheduler {
    private const val UPDATE_INTERVAL_MS = 24L * 60 * 60 * 1000 // 1 day
    private const val TIMESTAMP_FILE = "ytdlp_last_update.txt"

    fun recordUpdateTime(context: Context) {
        try {
            File(context.filesDir, TIMESTAMP_FILE)
                .writeText(System.currentTimeMillis().toString())
        } catch (e: Exception) {
            Log.e("YtDlpUpdateScheduler", "Failed to record update time", e)
        }
    }

    fun isUpdateDue(context: Context): Boolean {
        return try {
            val file = File(context.filesDir, TIMESTAMP_FILE)
            if (!file.exists()) {
                LogWriter.log(context, "[YtDlp Update] No last-update timestamp found — update is due.")
                return true
            }
            val last = file.readText().trim().toLongOrNull()
            if (last == null) {
                LogWriter.log(context, "[YtDlp Update] Corrupt timestamp file — update is due.", "WARN")
                return true
            }
            val elapsedMs = System.currentTimeMillis() - last
            val elapsedHours = elapsedMs / (1000 * 60 * 60)
            val due = elapsedMs >= UPDATE_INTERVAL_MS
            LogWriter.log(context, "[YtDlp Update] Last update was ${elapsedHours}h ago — ${if (due) "UPDATE DUE" else "not yet (24h threshold)"}")
            due
        } catch (e: Exception) {
            true // On any read error, allow an update attempt.
        }
    }
}

class ExpoMediaTranscriberModule : Module() {
  private var pendingFilePickPromise: Promise? = null
  private var pendingModelPickPromise: Promise? = null

  companion object {
    private const val PICK_MEDIA_REQUEST_CODE = 42091
    private const val PICK_MODEL_REQUEST_CODE = 42092
    private const val MAX_CUSTOM_MODEL_BYTES = 300L * 1024L * 1024L
  }

  private fun registerServiceListener() {
    MediaTranscriberService.serviceListener = object : MediaTranscriberService.ServiceListener {
      override fun onDownloadProgress(progress: Float, eta: String) {
        sendEvent("onDownloadProgress", mapOf(
          "progress" to progress,
          "eta" to eta
        ))
      }

      override fun onDownloadComplete(audioFilePath: String?, subtitleText: String?) {
        sendEvent("onDownloadComplete", mapOf(
          "audioFilePath" to audioFilePath,
          "subtitleText" to subtitleText
        ))
      }

      override fun onError(error: String) {
        sendEvent("onError", mapOf("error" to error))
      }

      override fun onCancelled() {
        sendEvent("onCancelled")
      }
    }
  }

  override fun definition() = ModuleDefinition {
    Name("ExpoMediaTranscriber")

    Events("onDownloadProgress", "onDownloadComplete", "onError", "onCancelled")

    OnCreate {
      val context = appContext.reactContext?.applicationContext ?: return@OnCreate
      YoutubeDLInitializer.init(context)
    }

    OnActivityResult { _, payload ->
      if (payload.requestCode == PICK_MODEL_REQUEST_CODE) {
        val promise = pendingModelPickPromise ?: return@OnActivityResult
        pendingModelPickPromise = null

        val uri = payload.data?.data
        if (payload.resultCode != Activity.RESULT_OK || uri == null) {
          promise.resolve(null)
          return@OnActivityResult
        }

        val context = appContext.reactContext ?: run {
          promise.reject("ERR_NO_CONTEXT", "React context is null", null)
          return@OnActivityResult
        }

        var rawDisplayName = uri.lastPathSegment ?: "custom_model.cact"
        try {
          context.contentResolver.query(
            uri,
            arrayOf(OpenableColumns.DISPLAY_NAME),
            null,
            null,
            null
          )?.use { cursor ->
            if (cursor.moveToFirst()) {
              val nameIdx = cursor.getColumnIndex(OpenableColumns.DISPLAY_NAME)
              if (nameIdx >= 0) {
                cursor.getString(nameIdx)?.let { if (it.isNotBlank()) rawDisplayName = it }
              }
            }
          }
        } catch (e: Exception) {
          Log.w("ExpoMediaTranscriber", "Could not query model metadata: ${e.message}")
        }

        val baseFileName = File(rawDisplayName).name
        if (!baseFileName.lowercase(Locale.US).endsWith(".cact")) {
          promise.reject("ERR_INVALID_MODEL", "Please select a .cact model file.", null)
          return@OnActivityResult
        }

        CoroutineScope(Dispatchers.IO).launch {
          val modelsDir = File(context.filesDir, "custom_models").apply { mkdirs() }
          val cleanStem = baseFileName
            .removeSuffix(".cact")
            .replace(Regex("\\.cact$", RegexOption.IGNORE_CASE), "")
            .replace(Regex("[^a-zA-Z0-9._-]"), "_")
            .trim('_')
            .ifEmpty { "custom_model" }

          val candidate = File(modelsDir, "$cleanStem.cact")
          val destFile = if (candidate.exists()) {
            File(modelsDir, "${cleanStem}_${System.currentTimeMillis()}.cact")
          } else {
            candidate
          }

          try {
            val inputStream = context.contentResolver.openInputStream(uri)
              ?: throw IllegalStateException("Could not open selected .cact file.")

            var totalBytes = 0L
            inputStream.use { input ->
              FileOutputStream(destFile).use { output ->
                val buffer = ByteArray(64 * 1024)
                while (true) {
                  val read = input.read(buffer)
                  if (read <= 0) break
                  totalBytes += read
                  if (totalBytes > MAX_CUSTOM_MODEL_BYTES) {
                    throw IllegalArgumentException("Model file exceeds 300 MB limit.")
                  }
                  output.write(buffer, 0, read)
                }
              }
            }

            if (totalBytes <= 0L) {
              throw IllegalArgumentException("Selected .cact file is empty.")
            }

            // Validate immediately against Cactus v4.2.x runtime before accepting
            CactusBridge.ensureLoadedFromFile(context.applicationContext, destFile.absolutePath)

            val cleanDisplayName = baseFileName.replace(Regex("\\.cact$", RegexOption.IGNORE_CASE), "")
            promise.resolve(
              mapOf(
                "id" to "custom_${System.currentTimeMillis()}",
                "name" to cleanDisplayName,
                "fileName" to destFile.name,
                "filePath" to destFile.absolutePath,
                "sizeBytes" to totalBytes
              )
            )
          } catch (e: Throwable) {
            destFile.delete()
            LogWriter.log(context, "[Cactus] importCustomCactModel failed: ${e.message}", "ERROR")
            promise.reject("ERR_INVALID_MODEL", e.message ?: "Failed to import .cact model.", e)
          }
        }
        return@OnActivityResult
      }

      if (payload.requestCode != PICK_MEDIA_REQUEST_CODE) return@OnActivityResult
      val promise = pendingFilePickPromise ?: return@OnActivityResult
      pendingFilePickPromise = null

      val uri = payload.data?.data
      if (payload.resultCode != Activity.RESULT_OK || uri == null) {
        promise.resolve(null)
        return@OnActivityResult
      }

      val context = appContext.reactContext
      var displayName = uri.lastPathSegment ?: "media_file"
      var fileSize = 0L

      if (context != null) {
        try {
          context.contentResolver.query(
            uri,
            arrayOf(OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE),
            null,
            null,
            null
          )?.use { cursor ->
            if (cursor.moveToFirst()) {
              val nameIdx = cursor.getColumnIndex(OpenableColumns.DISPLAY_NAME)
              val sizeIdx = cursor.getColumnIndex(OpenableColumns.SIZE)
              if (nameIdx >= 0) {
                cursor.getString(nameIdx)?.let { if (it.isNotBlank()) displayName = it }
              }
              if (sizeIdx >= 0 && !cursor.isNull(sizeIdx)) {
                fileSize = cursor.getLong(sizeIdx)
              }
            }
          }
        } catch (e: Exception) {
          Log.w("ExpoMediaTranscriber", "Could not query file metadata: ${e.message}")
        }
      }

      promise.resolve(
        mapOf(
          "uri" to uri.toString(),
          "name" to displayName,
          "size" to fileSize
        )
      )
    }

    AsyncFunction("pickLocalMedia") { promise: Promise ->
      val activity = appContext.currentActivity ?: run {
        promise.reject("ERR_NO_ACTIVITY", "Current activity is null", null)
        return@AsyncFunction null
      }

      pendingFilePickPromise?.reject("ERR_CANCELLED", "File picker replaced by a new request", null)
      pendingFilePickPromise = promise

      val intent = Intent(Intent.ACTION_OPEN_DOCUMENT).apply {
        addCategory(Intent.CATEGORY_OPENABLE)
        type = "*/*"
        putExtra(Intent.EXTRA_MIME_TYPES, arrayOf("audio/*", "video/*"))
      }

      activity.runOnUiThread {
        try {
          activity.startActivityForResult(intent, PICK_MEDIA_REQUEST_CODE)
        } catch (e: Exception) {
          pendingFilePickPromise = null
          promise.reject("ERR_PICKER_FAILED", e.message ?: "Failed to open file picker", e)
        }
      }
      return@AsyncFunction null
    }

    Function("startLocalTranscription") { uriString: String, displayName: String ->
      val context = appContext.reactContext ?: return@Function null

      YoutubeDLInitializer.init(context)
      LogWriter.log(context, "startLocalTranscription requested for: $displayName")
      registerServiceListener()

      val intent = Intent(context, MediaTranscriberService::class.java).apply {
        action = MediaTranscriberService.ACTION_START_LOCAL
        data = Uri.parse(uriString)
        addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        putExtra(MediaTranscriberService.EXTRA_LOCAL_URI, uriString)
        putExtra(MediaTranscriberService.EXTRA_DISPLAY_NAME, displayName)
      }

      if (android.os.Build.VERSION.SDK_INT >= android.os.Build.VERSION_CODES.O) {
        context.startForegroundService(intent)
      } else {
        context.startService(intent)
      }
      return@Function null
    }

    Function("startTranscription") { url: String ->
      val context = appContext.reactContext ?: return@Function null
      
      YoutubeDLInitializer.init(context)
      LogWriter.log(context, "startTranscription requested for URL: $url")
      registerServiceListener()

      val intent = Intent(context, MediaTranscriberService::class.java).apply {
        action = MediaTranscriberService.ACTION_START
        putExtra(MediaTranscriberService.EXTRA_URL, url)
      }

      if (android.os.Build.VERSION.SDK_INT >= android.os.Build.VERSION_CODES.O) {
        context.startForegroundService(intent)
      } else {
        context.startService(intent)
      }
      return@Function null
    }

    Function("stopTranscription") {
      val context = appContext.reactContext ?: return@Function null
      LogWriter.log(context, "stopTranscription requested")
      val intent = Intent(context, MediaTranscriberService::class.java).apply {
        action = MediaTranscriberService.ACTION_STOP
      }
      context.startService(intent)
      return@Function null
    }

    Function("updateTranscriptionProgress") { progress: Int ->
      MediaTranscriberService.activeInstance?.updateTranscriptionProgress(progress)
      return@Function null
    }

    Function("showFinishedNotification") { resultText: String ->
      MediaTranscriberService.activeInstance?.showFinishedNotification(resultText)
      return@Function null
    }

    AsyncFunction("updateYtDlp") { promise: Promise ->
      val context = appContext.reactContext ?: run {
        promise.reject("ERR_NO_CONTEXT", "React context is null", null)
        return@AsyncFunction null
      }

      YoutubeDLInitializer.init(context)
      LogWriter.log(context, "updateYtDlp requested")
      try {
        val currentVer = YoutubeDL.getInstance().version(context)
        LogWriter.log(context, "[yt-dlp] Current (pre-update) version: ${currentVer ?: "null/unknown"}")
      } catch (e: Exception) {
        LogWriter.log(context, "[yt-dlp] Could not read pre-update version: ${e.message}", "WARN")
      }

      CoroutineScope(Dispatchers.IO).launch {
        try {
          Log.d("YTDLP", "Checking/updating scrapers (nightly channel)...")
          LogWriter.log(context, "Calling YoutubeDL.updateYoutubeDL (nightly)...")
          val result = YoutubeDL.getInstance()
            .updateYoutubeDL(context, UpdateChannel.NIGHTLY)
          val status = result?.name ?: "DONE"
          YtDlpUpdateScheduler.recordUpdateTime(context)
          // Log the post-update version so we can confirm whether the update
          // actually changed the code (not just reported DONE/UP_TO_DATE).
          try {
            val postVer = YoutubeDL.getInstance().version(context)
            LogWriter.log(context, "[yt-dlp] Post-update version: ${postVer ?: "null/unknown"}")
          } catch (e: Exception) {
            LogWriter.log(context, "[yt-dlp] Could not read post-update version: ${e.message}", "WARN")
          }
          LogWriter.log(context, "Scraper update finished with status: $status")
          promise.resolve(status)
        } catch (e: Exception) {
          LogWriter.log(context, "Failed to update scrapers: ${e.message}", "ERROR")
          promise.reject("ERR_UPDATE_FAILED", e.message, e)
        }
      }
      return@AsyncFunction null
    }

    // Called from JS on app start. Triggers a nightly yt-dlp update at most once
    // per day so users always have fresh scrapers without a manual settings visit.
    // Never rejects — a failed background update is silent and non-fatal.
    AsyncFunction("autoUpdateYtDlpIfDue") { promise: Promise ->
      val context = appContext.reactContext ?: run {
        promise.resolve("NO_CONTEXT")
        return@AsyncFunction null
      }

      CoroutineScope(Dispatchers.IO).launch {
        try {
          YoutubeDLInitializer.init(context)
          if (!YtDlpUpdateScheduler.isUpdateDue(context)) {
            promise.resolve("NOT_DUE")
            return@launch
          }
          LogWriter.log(context, "Auto-update due (1d elapsed), updating yt-dlp nightly...")
          val result = YoutubeDL.getInstance()
            .updateYoutubeDL(context, UpdateChannel.NIGHTLY)
          YtDlpUpdateScheduler.recordUpdateTime(context)
          val status = result?.name ?: "DONE"
          LogWriter.log(context, "Auto-update finished with status: $status")
          promise.resolve(status)
        } catch (e: Exception) {
          // Background update failure must never surface to the user as an error.
          LogWriter.log(context, "Auto-update skipped/failed: ${e.message}", "WARN")
          promise.resolve("SKIPPED")
        }
      }
      return@AsyncFunction null
    }

    // Sends text directly to a specific app by package name using ACTION_SEND intent.
    // Called from JS for the Quick Send shortcut button. Package visibility is handled
    // by the <queries> block in AndroidManifest.xml — no getPackageInfo() pre-check
    // needed or wanted. Let startActivity() throw ActivityNotFoundException naturally
    // if the app isn't present; the old getPackageInfo() check was throwing
    // NameNotFoundException even for installed apps on Android 11+ due to visibility
    // filtering, which made every app appear "not installed".
    // Returns "sent" on success, "not_installed" if no activity handles the intent.
    AsyncFunction("sendTextToApp") { packageName: String, text: String, promise: Promise ->
      val context = appContext.reactContext ?: run {
        promise.reject("ERR_NO_CONTEXT", "React context is null", null)
        return@AsyncFunction null
      }
      try {
        val shareIntent = Intent(Intent.ACTION_SEND).apply {
          type = "text/plain"
          putExtra(Intent.EXTRA_TEXT, text)
          setPackage(packageName)
          addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        context.startActivity(shareIntent)
        promise.resolve("sent")
      } catch (e: android.content.ActivityNotFoundException) {
        promise.resolve("not_installed")
      } catch (e: Exception) {
        LogWriter.log(context, "sendTextToApp failed for $packageName: ${e.message}", "ERROR")
        promise.reject("ERR_SEND_FAILED", e.message, e)
      }
      return@AsyncFunction null
    }

    AsyncFunction("cactusInitBundled") { promise: Promise ->
      val context = appContext.reactContext ?: run {
        promise.reject("ERR_NO_CONTEXT", "React context is null", null)
        return@AsyncFunction null
      }
      CoroutineScope(Dispatchers.IO).launch {
        try {
          CactusBridge.ensureLoaded(context.applicationContext)
          promise.resolve(true)
        } catch (e: Throwable) {
          LogWriter.log(context, "[Cactus] cactusInitBundled failed: ${e.message}", "ERROR")
          promise.reject("ERR_CACTUS_INIT", e.message, e)
        }
      }
      return@AsyncFunction null
    }

    AsyncFunction("importCustomCactModel") { promise: Promise ->
      val activity = appContext.currentActivity ?: run {
        promise.reject("ERR_NO_ACTIVITY", "Current activity is null", null)
        return@AsyncFunction null
      }

      pendingModelPickPromise?.reject("ERR_CANCELLED", "Model picker replaced by a new request", null)
      pendingModelPickPromise = promise

      val intent = Intent(Intent.ACTION_OPEN_DOCUMENT).apply {
        addCategory(Intent.CATEGORY_OPENABLE)
        type = "*/*"
      }

      activity.runOnUiThread {
        try {
          activity.startActivityForResult(intent, PICK_MODEL_REQUEST_CODE)
        } catch (e: Exception) {
          pendingModelPickPromise = null
          promise.reject("ERR_PICKER_FAILED", e.message ?: "Failed to open file picker", e)
        }
      }
      return@AsyncFunction null
    }

    AsyncFunction("cactusInitFromFile") { filePath: String, promise: Promise ->
      val context = appContext.reactContext ?: run {
        promise.reject("ERR_NO_CONTEXT", "React context is null", null)
        return@AsyncFunction null
      }
      CoroutineScope(Dispatchers.IO).launch {
        try {
          CactusBridge.ensureLoadedFromFile(context.applicationContext, filePath)
          promise.resolve(true)
        } catch (e: Throwable) {
          LogWriter.log(context, "[Cactus] cactusInitFromFile failed: ${e.message}", "ERROR")
          promise.reject("ERR_CACTUS_INIT", e.message, e)
        }
      }
      return@AsyncFunction null
    }

    AsyncFunction("deleteCustomModelFile") { filePath: String, promise: Promise ->
      val context = appContext.reactContext ?: run {
        promise.reject("ERR_NO_CONTEXT", "React context is null", null)
        return@AsyncFunction null
      }
      try {
        val modelsRoot = File(context.filesDir, "custom_models").canonicalFile
        val target = File(filePath).canonicalFile
        val insideRoot = target.path.startsWith(modelsRoot.path + File.separator)
        if (insideRoot && target.exists()) {
          target.delete()
        }
        promise.resolve(true)
      } catch (e: Throwable) {
        promise.reject("ERR_DELETE_MODEL", e.message, e)
      }
      return@AsyncFunction null
    }

    AsyncFunction("cactusTranscribeWav") { wavPath: String, language: String?, promise: Promise ->
      val context = appContext.reactContext ?: run {
        promise.reject("ERR_NO_CONTEXT", "React context is null", null)
        return@AsyncFunction null
      }
      CoroutineScope(Dispatchers.IO).launch {
        try {
          val text = CactusBridge.transcribeWav(context.applicationContext, wavPath, language)
          promise.resolve(text)
        } catch (e: Throwable) {
          LogWriter.log(context, "[Cactus] cactusTranscribeWav failed: ${e.message}", "ERROR")
          promise.reject("ERR_CACTUS_TRANSCRIBE", e.message, e)
        }
      }
      return@AsyncFunction null
    }

    AsyncFunction("cactusTranscribeWavDetailed") { wavPath: String, language: String?, promise: Promise ->
      val context = appContext.reactContext ?: run {
        promise.reject("ERR_NO_CONTEXT", "React context is null", null)
        return@AsyncFunction null
      }
      CoroutineScope(Dispatchers.IO).launch {
        try {
          val rawJson = CactusBridge.transcribeWavDetailed(context.applicationContext, wavPath, language)
          promise.resolve(rawJson)
        } catch (e: Throwable) {
          LogWriter.log(context, "[Cactus] cactusTranscribeWavDetailed failed: ${e.message}", "ERROR")
          promise.reject("ERR_CACTUS_TRANSCRIBE", e.message, e)
        }
      }
      return@AsyncFunction null
    }

    AsyncFunction("cactusRelease") { promise: Promise ->
      try {
        CactusBridge.release()
        promise.resolve(null)
      } catch (e: Throwable) {
        promise.reject("ERR_CACTUS_RELEASE", e.message, e)
      }
      return@AsyncFunction null
    }

    AsyncFunction("splitWavToChunks") { wavPath: String, chunkSeconds: Int, promise: Promise ->
      val context = appContext.reactContext ?: run {
        promise.reject("ERR_NO_CONTEXT", "React context is null", null)
        return@AsyncFunction null
      }
      CoroutineScope(Dispatchers.IO).launch {
        try {
          val chunks = WavChunker.splitWav(File(wavPath), chunkSeconds, context.cacheDir)
          promise.resolve(chunks)
        } catch (e: Throwable) {
          LogWriter.log(context, "[WavChunker] splitWavToChunks failed: ${e.message}", "ERROR")
          promise.reject("ERR_WAV_SPLIT", e.message, e)
        }
      }
      return@AsyncFunction null
    }
  }
}
