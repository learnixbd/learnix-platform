package com.learnix.app.core;

import android.app.Activity;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ActivityInfo;
import android.content.pm.PackageManager;
import android.content.pm.ResolveInfo;
import android.net.Uri;
import android.os.Process;

import java.util.Arrays;
import java.util.List;
import java.util.Locale;

/**
 * Resolves and launches the primary user's main/default browser directly by explicit ComponentName,
 * bypassing Dual App / App Cloner / Parallel Space choosers and cloned Dual Browser instances
 * (e.g. MIUI/HyperOS user 999, vivo/OriginOS, ColorOS/Realme, Samsung Dual Messenger/Browser).
 */
public final class BrowserLauncher {

    private static final List<String> PRIORITY_BROWSERS = Arrays.asList(
            "com.android.chrome",
            "com.brave.browser",
            "com.sec.android.app.sbrowser",
            "com.microsoft.emmx",
            "org.mozilla.firefox",
            "com.opera.browser",
            "com.opera.mini.native",
            "com.vivaldi.browser",
            "com.duckduckgo.mobile.android",
            "com.mi.globalbrowser",
            "com.android.browser",
            "com.heytap.browser",
            "com.coloros.browser",
            "com.vivo.browser"
    );

    private BrowserLauncher() {}

    public static void openInDefaultBrowser(Context context, String rawUrl) {
        if (context == null || rawUrl == null || rawUrl.trim().isEmpty()) return;
        Uri targetUri;
        try {
            targetUri = Uri.parse(rawUrl.trim());
        } catch (Exception e) {
            return;
        }

        PackageManager pm = context.getPackageManager();
        String selfPkg = context.getPackageName();
        int myUserId = Process.myUid() / 100000;

        ComponentName chosenComponent = resolveMainDefaultBrowserComponent(pm, selfPkg, myUserId);

        Intent launch = new Intent(Intent.ACTION_VIEW, targetUri);
        launch.addCategory(Intent.CATEGORY_BROWSABLE);
        if (!(context instanceof Activity)) {
            launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        } else {
            launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        }

        if (chosenComponent != null) {
            Intent explicitIntent = new Intent(launch);
            explicitIntent.setComponent(chosenComponent);
            try {
                context.startActivity(explicitIntent);
                return;
            } catch (Exception ignored) {
                // Fallback to package-scoped launch if activity alias changed
                Intent pkgIntent = new Intent(launch);
                pkgIntent.setPackage(chosenComponent.getPackageName());
                try {
                    context.startActivity(pkgIntent);
                    return;
                } catch (Exception ignored2) {
                }
            }
        }

        // Final fallback if device reports zero browser packages
        try {
            context.startActivity(launch);
        } catch (Exception ignored) {
        }
    }

    private static ComponentName resolveMainDefaultBrowserComponent(
            PackageManager pm,
            String selfPkg,
            int myUserId
    ) {
        if (pm == null) return null;

        // Use a neutral HTTPS probe URL so App Links don't hijack default browser resolution
        Intent probe = new Intent(Intent.ACTION_VIEW, Uri.parse("https://www.google.com"));
        probe.addCategory(Intent.CATEGORY_BROWSABLE);

        // 1. Check user's configured system default browser first
        try {
            ResolveInfo defaultRi = pm.resolveActivity(probe, PackageManager.MATCH_DEFAULT_ONLY);
            if (isValidPrimaryBrowserActivity(defaultRi, selfPkg, myUserId)) {
                return new ComponentName(
                        defaultRi.activityInfo.packageName,
                        defaultRi.activityInfo.name
                );
            }
        } catch (Exception ignored) {
        }

        // 2. Query all installed BROWSABLE handlers and filter strictly to primary user profile (excluding Dual/Clone)
        List<ResolveInfo> candidates = null;
        try {
            candidates = pm.queryIntentActivities(probe, PackageManager.MATCH_DEFAULT_ONLY);
            if (candidates == null || candidates.isEmpty()) {
                candidates = pm.queryIntentActivities(probe, PackageManager.MATCH_ALL);
            } else {
                List<ResolveInfo> all = pm.queryIntentActivities(probe, PackageManager.MATCH_ALL);
                if (all != null && all.size() > candidates.size()) {
                    candidates = all;
                }
            }
        } catch (Exception ignored) {
        }

        if (candidates == null || candidates.isEmpty()) {
            return null;
        }

        // Match against prioritized mainstream browsers in the primary user profile
        for (String preferredPkg : PRIORITY_BROWSERS) {
            for (ResolveInfo ri : candidates) {
                if (!isValidPrimaryBrowserActivity(ri, selfPkg, myUserId)) continue;
                if (preferredPkg.equalsIgnoreCase(ri.activityInfo.packageName)) {
                    return new ComponentName(ri.activityInfo.packageName, ri.activityInfo.name);
                }
            }
        }

        // Otherwise return the first genuine primary-profile browser activity
        for (ResolveInfo ri : candidates) {
            if (isValidPrimaryBrowserActivity(ri, selfPkg, myUserId)) {
                return new ComponentName(ri.activityInfo.packageName, ri.activityInfo.name);
            }
        }

        return null;
    }

    private static boolean isValidPrimaryBrowserActivity(
            ResolveInfo ri,
            String selfPkg,
            int myUserId
    ) {
        if (ri == null || ri.activityInfo == null || !ri.activityInfo.exported) {
            return false;
        }
        ActivityInfo ai = ri.activityInfo;
        String pkg = ai.packageName != null ? ai.packageName : "";
        String cls = ai.name != null ? ai.name : "";
        if (pkg.isEmpty() || cls.isEmpty() || pkg.equals(selfPkg)) {
            return false;
        }

        // Exclude cloned / dual-app user profiles (e.g. MIUI Dual App userId 999, Vivo 999, Samsung Dual 95)
        if (ai.applicationInfo != null) {
            int targetUserId = ai.applicationInfo.uid / 100000;
            if (targetUserId != myUserId) {
                return false;
            }
        }

        String pkgLower = pkg.toLowerCase(Locale.US);
        String clsLower = cls.toLowerCase(Locale.US);

        // Exclude Android system resolvers, choosers, and OEM Dual-App / Clone interceptors
        if ("android".equals(pkgLower)
                || "com.android.internal.app".equals(pkgLower)
                || "com.android.intentresolver".equals(pkgLower)
                || pkgLower.contains("securitycore")
                || pkgLower.contains("dualapp")
                || pkgLower.contains("multiapp")
                || pkgLower.contains("appclone")
                || pkgLower.contains("parallel")
                || pkgLower.contains("xspace")
                || clsLower.contains("resolveractivity")
                || clsLower.contains("chooseractivity")
                || clsLower.contains("dual")
                || clsLower.contains("clone")
                || clsLower.contains("multiapp")) {
            return false;
        }

        return true;
    }
}
