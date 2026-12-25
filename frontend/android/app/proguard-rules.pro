# ============================================================
# Learnix Release R8 / ProGuard Hardening & Obfuscation Rules
# ============================================================

-optimizationpasses 5
-allowaccessmodification
-repackageclasses 'o'
-overloadaggressively
-renamesourcefileattribute SourceFile

# Strip all Android logging calls in release builds
-assumenosideeffects class android.util.Log {
    public static boolean isLoggable(java.lang.String, int);
    public static int v(...);
    public static int d(...);
    public static int i(...);
    public static int w(...);
    public static int e(...);
}

# Keep JNI native bridge class & native method signatures intact for liblearnix_core.so
-keep class com.learnix.app.LearnixNativeCore {
    public static native <methods>;
}

# Keep Capacitor bridge, plugins, and WebView JS interfaces
-keep class com.learnix.app.MainActivity { *; }
-keep class com.learnix.app.LearnixSecurityPlugin { *; }
-keep @com.getcapacitor.annotation.CapacitorPlugin class * { *; }
-keepclassmembers class * {
    @com.getcapacitor.PluginMethod <methods>;
    @android.webkit.JavascriptInterface <methods>;
}
-keep class com.getcapacitor.** { *; }
-keep class org.apache.cordova.** { *; }
-dontwarn com.getcapacitor.**
-dontwarn org.apache.cordova.**
-dontwarn com.google.firebase.**
