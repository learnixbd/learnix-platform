package com.learnix.app;

import android.content.Context;

/**
 * Thin JNI bridge into liblearnix_core.so.
 * All integrity checks, disk APK Signing Block v2/v3 SHA-256 pinning, anti-SignatureKiller,
 * anti-Frida/Xposed/debug watchdogs, multi-user profile UID slot detection, kernel VPN checks,
 * chip-level AES-256-CTR hardware identity sealing, and v2 request proofs execute in C++.
 */
public final class LearnixNativeCore {
    static {
        System.loadLibrary("learnix_core");
    }

    private LearnixNativeCore() {}

    public static native boolean nativeVerifyAndLock(Context context, boolean isDebugBuild);

    public static native int nativeGetThreatFlags();

    public static native int nativeGetAndroidUserSlot();

    public static native boolean nativeIsVpnOrProxyActive(Context context);

    public static native String nativeGetApiBaseUrl();

    public static native String nativeGetUpdateWebsiteUrl();

    public static native String nativeComputeRequestProof(String payload);

    public static native String nativeSealRequestV2(
            Context context,
            String method,
            String path,
            String ts,
            String nonce,
            int versionCode
    );

    public static native String nativeBuildChipEnvelope(
            Context context,
            byte[] widevineDeviceId,
            String challenge,
            String deviceKeyHash
    );

    public static void verifyOrDie(Context context, boolean isDebugBuild) {
        if (!nativeVerifyAndLock(context.getApplicationContext(), isDebugBuild)) {
            android.os.Process.killProcess(android.os.Process.myPid());
            System.exit(137);
        }
    }

    public static String getApiBaseUrl() {
        return nativeGetApiBaseUrl();
    }

    public static String getUpdateWebsiteUrl() {
        return nativeGetUpdateWebsiteUrl();
    }

    public static String computeRequestProof(String payload) {
        return nativeComputeRequestProof(payload);
    }

    public static int getAndroidUserSlot() {
        return nativeGetAndroidUserSlot();
    }

    public static boolean isVpnOrProxyActive(Context context) {
        return nativeIsVpnOrProxyActive(context != null ? context.getApplicationContext() : null);
    }

    public static String sealRequestV2(
            Context context,
            String method,
            String path,
            String ts,
            String nonce,
            int versionCode
    ) {
        return nativeSealRequestV2(
                context != null ? context.getApplicationContext() : null,
                method,
                path,
                ts,
                nonce,
                versionCode
        );
    }

    public static String buildChipEnvelope(
            Context context,
            byte[] widevineDeviceId,
            String challenge,
            String deviceKeyHash
    ) {
        return nativeBuildChipEnvelope(
                context != null ? context.getApplicationContext() : null,
                widevineDeviceId,
                challenge,
                deviceKeyHash
        );
    }
}
