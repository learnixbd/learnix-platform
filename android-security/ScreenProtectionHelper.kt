package io.learnix.security

import android.app.Activity
import android.os.Build
import android.os.Debug
import android.view.WindowManager
import java.io.File

/**
 * Multi-layered Android playback hardening utilities:
 * 1. Applies WindowManager.LayoutParams.FLAG_SECURE to block screenshots, recents previews,
 *    and non-secure display capture on compliant Android devices.
 * 2. Collects root, debugger, and instrumentation risk signals to send alongside
 *    `/api/video/lessons/:lessonId/authorize` requests for backend audit & policy enforcement.
 *
 * Note: No client-side control makes extraction 100% impossible; these signals work as
 * defense-in-depth alongside server-side signed URLs, short TTLs, and Widevine DRM.
 */
object ScreenProtectionHelper {

    data class RiskSignals(
        val isRooted: Boolean,
        val isDebuggerAttached: Boolean,
        val isEmulator: Boolean
    )

    fun enableScreenProtection(activity: Activity) {
        activity.window.setFlags(
            WindowManager.LayoutParams.FLAG_SECURE,
            WindowManager.LayoutParams.FLAG_SECURE
        )
    }

    fun disableScreenProtection(activity: Activity) {
        activity.window.clearFlags(WindowManager.LayoutParams.FLAG_SECURE)
    }

    fun collectRiskSignals(): RiskSignals {
        return RiskSignals(
            isRooted = checkRootIndicators(),
            isDebuggerAttached = Debug.isDebuggerConnected() || Debug.waitingForDebugger(),
            isEmulator = checkEmulatorIndicators()
        )
    }

    private fun checkRootIndicators(): Boolean {
        val buildTags = Build.TAGS
        if (buildTags != null && buildTags.contains("test-keys")) return true

        val suspiciousPaths = listOf(
            "/system/app/Superuser.apk",
            "/sbin/su",
            "/system/bin/su",
            "/system/xbin/su",
            "/data/local/xbin/su",
            "/data/local/bin/su",
            "/su/bin/su"
        )
        return suspiciousPaths.any { File(it).exists() }
    }

    private fun checkEmulatorIndicators(): Boolean {
        return Build.FINGERPRINT.startsWith("generic") ||
            Build.MODEL.contains("Emulator") ||
            Build.MODEL.contains("Android SDK built for x86") ||
            Build.HARDWARE.contains("goldfish") ||
            Build.HARDWARE.contains("ranchu")
    }
}
