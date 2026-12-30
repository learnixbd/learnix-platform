-optimizationpasses 5
-dontusemixedcaseclassnames
-repackageclasses 'o'
-allowaccessmodification
-keepattributes *Annotation*,Signature,InnerClasses,EnclosingMethod

# Strip debug logs in release
-assumenosideeffects class android.util.Log {
    public static boolean isLoggable(java.lang.String, int);
    public static int v(...);
    public static int d(...);
    public static int i(...);
    public static int w(...);
    public static int e(...);
}

# Preserve Application class name (checked in liblearnix_core.so against KillerApplication/PmsHook)
-keep class com.learnix.app.LearnixApplication { *; }

# Preserve JNI native bridge
-keep class com.learnix.app.LearnixNativeCore {
    native <methods>;
    public static *** *(...);
}

# Keep Gson models
-keep class com.learnix.app.data.Models** { *; }
-keep class com.learnix.app.core.OfflineVaultManager$VaultEntry { *; }
-keep class com.learnix.app.core.OfflineDownloadService$DownloadTaskState { *; }
-keep class com.learnix.app.core.OfflineDownloadService$Status { *; }

# Keep OkHttp / Glide / AVIF JNI / Media3 / CredentialManager
-dontwarn okhttp3.**
-dontwarn okio.**
-dontwarn com.bumptech.glide.**
-keep public class * implements com.bumptech.glide.module.GlideModule
-keep class * extends com.bumptech.glide.module.AppGlideModule {
    <init>(...);
}
-keep class * extends com.bumptech.glide.module.LibraryGlideModule {
    <init>(...);
}
-keep class org.aomedia.avif.android.** { *; }
-keep class androidx.media3.** { *; }
-keep class androidx.credentials.** { *; }
-keep class com.google.android.libraries.identity.googleid.** { *; }
-keep class com.google.android.play.core.integrity.** { *; }
-dontwarn com.google.android.play.core.integrity.**

# Keep WebView JavascriptInterface methods on AuthActivity & OnboardingActivity
-keepclassmembers class * {
    @android.webkit.JavascriptInterface <methods>;
}
-keep class com.learnix.app.ui.auth.AuthActivity$LearnixAuthBridge { *; }
-keep class com.learnix.app.ui.auth.OnboardingActivity$LearnixOnboardingBridge { *; }
