# Add project specific ProGuard rules here.

# ─── React Native ───────────────────────────────────────────────────────────
-keep class com.facebook.react.** { *; }
-keep class com.facebook.hermes.** { *; }
-keep class com.facebook.jni.** { *; }
-keep class com.facebook.soloader.** { *; }
-keep class com.facebook.yoga.** { *; }
-keep class com.facebook.proguard.annotations.** { *; }

# ─── Reanimated / Gesture / Screens / SafeArea ──────────────────────────────
-keep class com.swmansion.reanimated.** { *; }
-keep class com.swmansion.gesturehandler.** { *; }
-keep class com.swmansion.rnscreens.** { *; }
-keep class com.swmansion.worklets.** { *; }
-keep class com.th3rdwave.safeareacontext.** { *; }

# ─── Expo modules ───────────────────────────────────────────────────────────
-keep class expo.modules.** { *; }
-keep class expo.** { *; }

# ─── youtubedl-android + FFmpeg + aria2c ────────────────────────────────────
-keep class com.yausername.** { *; }
-keep class io.github.junkfood02.** { *; }

# ─── Cactus JNI ─────────────────────────────────────────────────────────────
-keep class expo.modules.mediatranscriber.CactusBridge { *; }

# ─── OkHttp / networking ────────────────────────────────────────────────────
-dontwarn okhttp3.**
-dontwarn okio.**

# ─── Keep all static initializers and companion objects intact ───────────────
# ExceptionInInitializerError means R8 is optimizing a static init that calls
# native code. Prevent R8 from inlining or removing static initializers.
-keepclassmembers class * {
    static <fields>;
    static <methods>;
}

# ─── JNI / Reflection safety ────────────────────────────────────────────────
-keepclassmembers class * {
    @com.facebook.react.bridge.ReactMethod *;
}
-keepclassmembers class * {
    native <methods>;
}

# ─── Prevent R8 from removing classes accessed only via reflection ───────────
-keepattributes *Annotation*
-keepattributes Signature
-keepattributes Exceptions
-keepattributes InnerClasses
-keepattributes EnclosingMethod
