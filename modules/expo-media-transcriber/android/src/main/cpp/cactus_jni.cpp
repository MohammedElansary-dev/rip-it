#include <jni.h>
#include <algorithm>
#include <cstring>
#include <mutex>
#include <string>
#include <vector>

#include "cactus.h"

namespace {
std::mutex g_cactus_mutex;
// Retain loaded model bytes so cactus_load has valid backing memory for the session.
std::vector<unsigned char> g_model_buffer;

void throwRuntimeException(JNIEnv* env, const char* message) {
    jclass exClass = env->FindClass("java/lang/RuntimeException");
    if (exClass != nullptr) {
        env->ThrowNew(exClass, message ? message : "Unknown Cactus error");
    }
}
} // namespace

extern "C" {

JNIEXPORT jstring JNICALL
Java_expo_modules_mediatranscriber_CactusBridge_nativeLoad(
    JNIEnv* env,
    jobject /* thiz */,
    jbyteArray cactBytes,
    jint threads
) {
    if (cactBytes == nullptr) {
        return env->NewStringUTF("Model byte array is null");
    }

    jsize len = env->GetArrayLength(cactBytes);
    if (len <= 0) {
        return env->NewStringUTF("Model byte array is empty");
    }

    std::lock_guard<std::mutex> lock(g_cactus_mutex);

    g_model_buffer.resize(static_cast<size_t>(len));
    env->GetByteArrayRegion(
        cactBytes,
        0,
        len,
        reinterpret_cast<jbyte*>(g_model_buffer.data())
    );

    if (env->ExceptionCheck()) {
        g_model_buffer.clear();
        return env->NewStringUTF("Failed to copy model bytes from JVM");
    }

    int rc = cactus_load(
        g_model_buffer.data(),
        static_cast<unsigned long long>(g_model_buffer.size())
    );
    if (rc < 0) {
        const char* err = cactus_last_error();
        g_model_buffer.clear();
        return env->NewStringUTF(err && err[0] ? err : "cactus_load failed");
    }

    if (threads > 0) {
        cactus_set_threads(static_cast<int>(threads));
    }

    return nullptr;
}

JNIEXPORT jstring JNICALL
Java_expo_modules_mediatranscriber_CactusBridge_nativeTranscribe(
    JNIEnv* env,
    jobject /* thiz */,
    jfloatArray pcmArray,
    jstring language,
    jint wordTimestamps
) {
    if (pcmArray == nullptr) {
        throwRuntimeException(env, "PCM array is null");
        return nullptr;
    }

    jsize numSamples = env->GetArrayLength(pcmArray);
    if (numSamples <= 0) {
        return env->NewStringUTF("{\"text\":\"\"}");
    }

    const char* langPtr = nullptr;
    std::string langCopy;
    if (language != nullptr) {
        const char* utf = env->GetStringUTFChars(language, nullptr);
        if (utf != nullptr) {
            if (utf[0] != '\0') {
                langCopy = utf;
                langPtr = langCopy.c_str();
            }
            env->ReleaseStringUTFChars(language, utf);
        }
    }

    std::lock_guard<std::mutex> lock(g_cactus_mutex);

    jfloat* pcmPtr = env->GetFloatArrayElements(pcmArray, nullptr);
    if (pcmPtr == nullptr) {
        throwRuntimeException(env, "Failed to access PCM float array");
        return nullptr;
    }

    // Allow plenty of headroom for word-level timestamp JSON (~8 KB/s, minimum 128 KB).
    size_t seconds = static_cast<size_t>(numSamples) / 16000 + 2;
    size_t outCapacity = std::max<size_t>(131072, seconds * 8192);
    std::vector<char> outBuf(outCapacity, 0);

    int rc = cactus_transcribe(
        pcmPtr,
        static_cast<int>(numSamples),
        langPtr,
        nullptr,
        static_cast<int>(wordTimestamps),
        outBuf.data(),
        static_cast<int>(outBuf.size())
    );

    env->ReleaseFloatArrayElements(pcmArray, pcmPtr, JNI_ABORT);

    if (rc < 0) {
        const char* err = cactus_last_error();
        throwRuntimeException(env, (err && err[0]) ? err : "cactus_transcribe failed");
        return nullptr;
    }

    return env->NewStringUTF(outBuf.data());
}

JNIEXPORT void JNICALL
Java_expo_modules_mediatranscriber_CactusBridge_nativeReset(
    JNIEnv* /* env */,
    jobject /* thiz */
) {
    std::lock_guard<std::mutex> lock(g_cactus_mutex);
    cactus_reset();
}

} // extern "C"
