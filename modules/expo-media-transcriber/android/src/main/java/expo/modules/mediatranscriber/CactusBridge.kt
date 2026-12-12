package expo.modules.mediatranscriber

import android.content.Context
import org.json.JSONObject
import java.io.File
import java.io.RandomAccessFile
import java.nio.ByteBuffer
import java.nio.ByteOrder

object CactusBridge {
    private const val BUNDLED_ASSET_PATH = "models/whistle.cact"
    private const val BUNDLED_SOURCE = "asset:models/whistle.cact"

    init {
        System.loadLibrary("ripit_cactus")
    }

    @Volatile
    private var loadedSource: String? = null
    private val loadLock = Any()

    private external fun nativeLoad(cactBytes: ByteArray, threads: Int): String?
    private external fun nativeTranscribe(pcm: FloatArray, language: String?, wordTimestamps: Int): String
    private external fun nativeReset()

    /**
     * Loads the bundled whistle.cact model into the Cactus runtime if not already active.
     */
    fun ensureLoaded(context: Context) {
        if (loadedSource == BUNDLED_SOURCE) return
        synchronized(loadLock) {
            if (loadedSource == BUNDLED_SOURCE) return
            val modelBytes = context.assets.open(BUNDLED_ASSET_PATH).use { it.readBytes() }
            val threads = Runtime.getRuntime().availableProcessors().coerceIn(2, 4)
            val error = nativeLoad(modelBytes, threads)
            if (error != null) {
                throw IllegalStateException("Failed to load Whistle model: $error")
            }
            loadedSource = BUNDLED_SOURCE
            LogWriter.log(context, "[Cactus] Loaded bundled whistle.cact (${modelBytes.size} bytes, threads=$threads)")
        }
    }

    /**
     * Loads a user-imported `.cact` model file into the Cactus runtime if not already active.
     */
    fun ensureLoadedFromFile(context: Context, filePath: String) {
        val file = File(filePath)
        if (!file.exists() || file.length() <= 0L) {
            throw IllegalArgumentException("Custom model file not found or empty: $filePath")
        }
        val key = "file:${file.absolutePath}"
        if (loadedSource == key) return
        synchronized(loadLock) {
            if (loadedSource == key) return
            val modelBytes = file.readBytes()
            val threads = Runtime.getRuntime().availableProcessors().coerceIn(2, 4)
            val error = nativeLoad(modelBytes, threads)
            if (error != null) {
                throw IllegalStateException("Failed to load custom model ${file.name}: $error")
            }
            loadedSource = key
            LogWriter.log(context, "[Cactus] Loaded custom model ${file.name} (${modelBytes.size} bytes, threads=$threads)")
        }
    }

    /**
     * Transcribes a 16 kHz PCM WAV file (<=30s) using the currently loaded Cactus model.
     */
    fun transcribeWav(context: Context, wavPath: String, language: String?): String {
        if (loadedSource == null) ensureLoaded(context)
        val pcm = readWavAsMono16kFloat(File(wavPath))
        if (pcm.isEmpty()) {
            return ""
        }
        val langArg = language?.trim()?.takeIf { it.isNotEmpty() && it != "auto" }
        val jsonResult = nativeTranscribe(pcm, langArg, 0)
        return JSONObject(jsonResult).optString("text", "").trim()
    }

    /**
     * Transcribes a 16 kHz PCM WAV file (<=30s) using the currently loaded Cactus model with word-level
     * timestamps enabled and returns the raw JSON payload.
     */
    fun transcribeWavDetailed(context: Context, wavPath: String, language: String?): String {
        if (loadedSource == null) ensureLoaded(context)
        val pcm = readWavAsMono16kFloat(File(wavPath))
        if (pcm.isEmpty()) {
            return """{"text":"","words":[]}"""
        }
        val langArg = language?.trim()?.takeIf { it.isNotEmpty() && it != "auto" }
        return nativeTranscribe(pcm, langArg, 1)
    }

    fun release() {
        synchronized(loadLock) {
            if (loadedSource != null) {
                nativeReset()
            }
        }
    }

    private fun readWavAsMono16kFloat(file: File): FloatArray {
        if (!file.exists()) {
            throw IllegalArgumentException("WAV file not found: ${file.absolutePath}")
        }

        RandomAccessFile(file, "r").use { raf ->
            val fileLen = raf.length()
            if (fileLen < 44) return FloatArray(0)

            val header = ByteArray(12)
            raf.readFully(header)
            if (String(header, 0, 4, Charsets.US_ASCII) != "RIFF" ||
                String(header, 8, 4, Charsets.US_ASCII) != "WAVE"
            ) {
                throw IllegalArgumentException("Invalid WAV file header: ${file.absolutePath}")
            }

            var audioFormat = 1
            var numChannels = 1
            var bitsPerSample = 16
            var dataOffset = -1L
            var dataSize = 0L

            val chunkHeader = ByteArray(8)
            while (raf.filePointer + 8 <= fileLen) {
                raf.readFully(chunkHeader)
                val chunkId = String(chunkHeader, 0, 4, Charsets.US_ASCII)
                val chunkSize = ByteBuffer.wrap(chunkHeader, 4, 4)
                    .order(ByteOrder.LITTLE_ENDIAN)
                    .int.toLong() and 0xFFFFFFFFL

                if (chunkId == "fmt ") {
                    if (chunkSize >= 16 && raf.filePointer + 16 <= fileLen) {
                        val fmtBytes = ByteArray(16)
                        raf.readFully(fmtBytes)
                        val bb = ByteBuffer.wrap(fmtBytes).order(ByteOrder.LITTLE_ENDIAN)
                        audioFormat = bb.short.toInt() and 0xFFFF
                        numChannels = bb.short.toInt() and 0xFFFF
                        bb.int // sampleRate
                        bb.int // byteRate
                        bb.short // blockAlign
                        bitsPerSample = bb.short.toInt() and 0xFFFF
                        val extra = chunkSize - 16
                        if (extra > 0) raf.seek(raf.filePointer + extra)
                    } else {
                        raf.seek(raf.filePointer + chunkSize)
                    }
                } else if (chunkId == "data") {
                    dataOffset = raf.filePointer
                    dataSize = minOf(chunkSize, fileLen - dataOffset)
                    break
                } else {
                    // RIFF chunks are word-aligned (padded to even byte boundary)
                    val skip = chunkSize + (chunkSize and 1L)
                    raf.seek(minOf(fileLen, raf.filePointer + skip))
                }
            }

            if (dataOffset < 0 || dataSize <= 0) return FloatArray(0)
            if (audioFormat != 1 || bitsPerSample != 16 || numChannels < 1) {
                throw IllegalArgumentException(
                    "Unsupported WAV format (audioFormat=$audioFormat, bits=$bitsPerSample, ch=$numChannels)"
                )
            }

            val bytesPerFrame = numChannels * 2
            val totalFrames = (dataSize / bytesPerFrame).toInt()
            if (totalFrames <= 0) return FloatArray(0)

            val pcmBytes = ByteArray(totalFrames * bytesPerFrame)
            raf.seek(dataOffset)
            raf.readFully(pcmBytes)

            val bb = ByteBuffer.wrap(pcmBytes).order(ByteOrder.LITTLE_ENDIAN)
            val out = FloatArray(totalFrames)
            if (numChannels == 1) {
                for (i in 0 until totalFrames) {
                    out[i] = bb.short / 32768.0f
                }
            } else {
                for (i in 0 until totalFrames) {
                    var sum = 0f
                    for (c in 0 until numChannels) {
                        sum += bb.short / 32768.0f
                    }
                    out[i] = sum / numChannels
                }
            }
            return out
        }
    }
}
