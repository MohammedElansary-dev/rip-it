package expo.modules.mediatranscriber

import java.io.File
import java.io.FileOutputStream
import java.io.RandomAccessFile
import java.nio.ByteBuffer
import java.nio.ByteOrder

object WavChunker {

    /**
     * Splits a PCM WAV file into valid WAV chunks of at most [chunkSeconds] seconds each.
     * If the audio fits within a single chunk, returns [wavFile.absolutePath] without copying.
     */
    fun splitWav(wavFile: File, chunkSeconds: Int, outputDir: File): List<String> {
        if (!wavFile.exists()) {
            throw IllegalArgumentException("Audio WAV file does not exist: ${wavFile.absolutePath}")
        }
        val safeChunkSeconds = chunkSeconds.coerceAtLeast(5)

        RandomAccessFile(wavFile, "r").use { raf ->
            val fileLen = raf.length()
            if (fileLen < 44) {
                return listOf(wavFile.absolutePath)
            }

            val header = ByteArray(12)
            raf.readFully(header)
            if (String(header, 0, 4, Charsets.US_ASCII) != "RIFF" ||
                String(header, 8, 4, Charsets.US_ASCII) != "WAVE"
            ) {
                throw IllegalArgumentException("Invalid WAV file: ${wavFile.absolutePath}")
            }

            var audioFormat = 1
            var numChannels = 1
            var sampleRate = 16000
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
                        sampleRate = bb.int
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
                    val skip = chunkSize + (chunkSize and 1L)
                    raf.seek(minOf(fileLen, raf.filePointer + skip))
                }
            }

            if (dataOffset < 0 || dataSize <= 0) {
                return listOf(wavFile.absolutePath)
            }

            val blockAlign = (numChannels * (bitsPerSample / 8)).coerceAtLeast(2)
            val bytesPerSecond = sampleRate.toLong() * blockAlign
            val rawChunkBytes = bytesPerSecond * safeChunkSeconds
            val maxChunkBytes = (rawChunkBytes / blockAlign) * blockAlign

            if (dataSize <= maxChunkBytes || maxChunkBytes <= 0) {
                return listOf(wavFile.absolutePath)
            }

            val prefix = "chunk_${System.currentTimeMillis()}"
            val chunkPaths = mutableListOf<String>()
            val copyBuffer = ByteArray(64 * 1024)
            var remaining = dataSize
            var chunkIndex = 0

            raf.seek(dataOffset)
            while (remaining > 0) {
                val thisChunkSize = minOf(remaining, maxChunkBytes).toInt()
                val outFile = File(outputDir, "${prefix}_${chunkIndex.toString().padStart(3, '0')}.wav")
                FileOutputStream(outFile).use { fos ->
                    fos.write(
                        buildWavHeader(
                            dataSize = thisChunkSize,
                            audioFormat = audioFormat,
                            numChannels = numChannels,
                            sampleRate = sampleRate,
                            bitsPerSample = bitsPerSample
                        )
                    )
                    var leftInChunk = thisChunkSize
                    while (leftInChunk > 0) {
                        val toRead = minOf(leftInChunk, copyBuffer.size)
                        val read = raf.read(copyBuffer, 0, toRead)
                        if (read <= 0) break
                        fos.write(copyBuffer, 0, read)
                        leftInChunk -= read
                    }
                }
                chunkPaths.add(outFile.absolutePath)
                remaining -= thisChunkSize
                chunkIndex++
            }

            return chunkPaths
        }
    }

    private fun buildWavHeader(
        dataSize: Int,
        audioFormat: Int,
        numChannels: Int,
        sampleRate: Int,
        bitsPerSample: Int
    ): ByteArray {
        val byteRate = sampleRate * numChannels * (bitsPerSample / 8)
        val blockAlign = numChannels * (bitsPerSample / 8)
        val bb = ByteBuffer.allocate(44).order(ByteOrder.LITTLE_ENDIAN)
        bb.put("RIFF".toByteArray(Charsets.US_ASCII))
        bb.putInt(36 + dataSize)
        bb.put("WAVE".toByteArray(Charsets.US_ASCII))
        bb.put("fmt ".toByteArray(Charsets.US_ASCII))
        bb.putInt(16)
        bb.putShort(audioFormat.toShort())
        bb.putShort(numChannels.toShort())
        bb.putInt(sampleRate)
        bb.putInt(byteRate)
        bb.putShort(blockAlign.toShort())
        bb.putShort(bitsPerSample.toShort())
        bb.put("data".toByteArray(Charsets.US_ASCII))
        bb.putInt(dataSize)
        return bb.array()
    }
}
