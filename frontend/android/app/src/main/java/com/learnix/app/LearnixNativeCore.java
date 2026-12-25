package com.learnix.app;

import android.content.Context;

/**
 * Thin JNI bridge into liblearnix_core.so.
 * All integrity checks, certificate SHA-256 pinning, anti-Frida/Xposed/debug watchdogs,
 * obfuscated API/Update URLs, and native HMAC sealing execute inside C++ native code.
 */
public final class LearnixNativeCore {
    static {
        System.loadLibrary("learnix_core");
    }

    private LearnixNativeCore() {}

    public static native boolean nativeVerifyAndLock(Context context, boolean isDebugBuild);

    public static native int nativeGetThreatFlags();

    public static native String nativeGetApiBaseUrl();

    public static native String nativeGetUpdateWebsiteUrl();

    public static native String nativeComputeRequestProof(String payload);
}
