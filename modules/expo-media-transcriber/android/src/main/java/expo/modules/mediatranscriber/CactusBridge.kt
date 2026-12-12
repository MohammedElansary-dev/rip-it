package expo.modules.mediatranscriber

import android.content.Context
import org.json.JSONObject
import java.io.File
import java.io.RandomAccessFile
import java.nio.ByteBuffer
import java.nio.ByteOrder

object CactusBridge {
    private const val BUNDLED_ASSET_PATH = "models/whistle.cact"

    init {
        System.loadLibrary("ripit_cactus")
    }

    @Volatile
    private var isLoaded = false
    private val loadLock = Any()

    private external fun nativeLoad(cactBytes: ByteArray, threads: Int): String?
    private external fun nativeTranscribe(pcm: FloatArray, language: String?, wordTimestamps: Int): String
    private external fun nativeReset()

    /**
     * Loads the bundled whistle.cact model into the Cactus runtime if not already loaded.
     */
    fun ensureLoaded(context: Context) {
        if (isLoaded) return
        synchronized(loadLock) {
            if (isLoaded) return
            val modelBytes = context.assets.open(BUNDLED_ASSET_PATH).use { it.readBytes() }
            val threads = Runtime.getRuntime().availableProcessors().coerceIn(2, 4)
            val error = nativeLoad(modelBytes, threads)
            if (error != null) {
                throw IllegalStateException("Failed to load Whistle model: $error")
            }
            isLoaded = true
            LogWriter.log(context, "[Cactus] Loaded bundled whistle.cact (${modelBytes.size} bytes, threads=$threads)")
        }
    }

    /**
     * Transcribes a 16 kHz PCM WAV file (<=30s) using Whistle and returns the recognized text.
     */
    fun transcribeWav(context: Context, wavPath: String, language: String?): String {
        ensureLoaded(context)
        val pcm = readWavAsMono16kFloat(File(wavPath))
        if (pcm.isEmpty()) {
            return ""
        }
        val langArg = language?.trim()?.takeIf { it.isNotEmpty() && it != "auto" }
        val jsonResult = nativeTranscribe(pcm, langArg, 0)
        return JSONObject(jsonResult).optString("text", "").trim()
    }

    /**
     * Transcribes a 16 kHz PCM WAV file (<=30s) using Whistle with word-level timestamps enabled
     * and returns the raw JSON payload ({"text": "...", "words": [{"word": "...", "start": 0.0, "end": 0.0}]}).
     */
    fun transcribeWavDetailed(context: Context, wavPath: String, language: String?): String {
        ensureLoaded(context)
        val pcm = readWavAsMono16kFloat(File(wavPath))
        if (pcm.isEmpty()) {
            return """{"text":"","words":[]}"""
        }
        val langArg = language?.trim()?.takeIf { it.isNotEmpty() && it != "auto" }
        return nativeTranscribe(pcm, langArg, 1)
    }

    fun release() {
        synchronized(loadLock) {
            if (isLoaded) {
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
