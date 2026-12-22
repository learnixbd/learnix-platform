package com.learnix.app.core;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.Intent;
import android.net.Uri;
import android.os.Handler;
import android.os.Looper;
import android.view.KeyEvent;
import android.widget.Button;

import com.learnix.app.BuildConfig;
import com.learnix.app.LearnixNativeCore;
import com.learnix.app.data.Models;

import java.lang.ref.WeakReference;

/**
 * Unclosable mandatory APK update guard.
 * Back button, outside touch, and search/escape keys are permanently blocked.
 * Clicking "Update Now" opens the Learnix website /download-app page without dismissing the popup.
 */
public final class ForceUpdateManager {
    private static WeakReference<Activity> currentActivityRef = new WeakReference<>(null);
    private static AlertDialog activeDialog;

    private ForceUpdateManager() {}

    public static void setCurrentActivity(Activity activity) {
        currentActivityRef = new WeakReference<>(activity);
    }

    public static boolean isUpdateRequired(Models.AppReleaseInfo release) {
        if (release == null) return false;
        int current = BuildConfig.VERSION_CODE;
        return current < release.minSupportedVersionCode
                || (release.forceUpdate && current < release.latestVersionCode);
    }

    public static void showUnclosableDialogOnCurrentActivity(Models.AppReleaseInfo release) {
        Activity activity = currentActivityRef.get();
        if (activity != null && !activity.isFinishing() && !activity.isDestroyed()) {
            showUnclosableDialog(activity, release);
        }
    }

    public static void showUnclosableDialog(Activity activity, Models.AppReleaseInfo release) {
        new Handler(Looper.getMainLooper()).post(() -> {
            if (activity == null || activity.isFinishing() || activity.isDestroyed()) return;
            if (activeDialog != null && activeDialog.isShowing()) return;

            String versionName = (release != null && release.latestVersionName != null)
                    ? release.latestVersionName : "Latest";
            String notes = (release != null && release.releaseNotes != null && !release.releaseNotes.isEmpty())
                    ? release.releaseNotes
                    : "A mandatory security and feature update is available. Please download and install the latest Learnix APK.";
            String websiteUrl = (release != null && release.websiteDownloadUrl != null && !release.websiteDownloadUrl.isEmpty())
                    ? release.websiteDownloadUrl
                    : LearnixNativeCore.getUpdateWebsiteUrl();

            AlertDialog dialog = new AlertDialog.Builder(activity, android.R.style.Theme_DeviceDefault_Dialog_Alert)
                    .setTitle("Mandatory Update Required (v" + versionName + ")")
                    .setMessage(notes + "\n\nTap 'Update Now' to open the Learnix website and download the new APK.")
                    .setCancelable(false)
                    .setPositiveButton("Update Now", null)
                    .create();

            dialog.setCanceledOnTouchOutside(false);
            dialog.setOnKeyListener((d, keyCode, event) ->
                    keyCode == KeyEvent.KEYCODE_BACK
                            || keyCode == KeyEvent.KEYCODE_SEARCH
                            || keyCode == KeyEvent.KEYCODE_ESCAPE
            );

            dialog.setOnShowListener(d -> {
                Button btn = dialog.getButton(AlertDialog.BUTTON_POSITIVE);
                if (btn != null) {
                    btn.setOnClickListener(v -> {
                        try {
                            Intent intent = new Intent(Intent.ACTION_VIEW, Uri.parse(websiteUrl));
                            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                            activity.startActivity(intent);
                        } catch (Exception ignored) {
                        }
                    });
                }
            });

            activeDialog = dialog;
            dialog.show();
        });
    }
}
