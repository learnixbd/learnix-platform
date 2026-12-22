package com.learnix.app.core;

import android.app.Activity;
import android.app.Dialog;
import android.content.Intent;
import android.graphics.Color;
import android.graphics.drawable.ColorDrawable;
import android.net.Uri;
import android.os.Handler;
import android.os.Looper;
import android.util.DisplayMetrics;
import android.view.Gravity;
import android.view.KeyEvent;
import android.view.LayoutInflater;
import android.view.View;
import android.view.Window;
import android.view.WindowManager;
import android.view.animation.DecelerateInterpolator;
import android.widget.TextView;

import com.learnix.app.BuildConfig;
import com.learnix.app.LearnixNativeCore;
import com.learnix.app.R;
import com.learnix.app.data.Models;

import java.lang.ref.WeakReference;

/**
 * Unclosable mandatory APK update guard with a clean premium card UI.
 * Back button, outside touch, and search/escape keys are permanently blocked.
 * Clicking "Update Now" opens the Learnix website /download-app page without dismissing the popup.
 */
public final class ForceUpdateManager {
    private static WeakReference<Activity> currentActivityRef = new WeakReference<>(null);
    private static Dialog activeDialog;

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

            String rawVersion = (release != null && release.latestVersionName != null && !release.latestVersionName.trim().isEmpty())
                    ? release.latestVersionName.trim() : "Latest";
            String versionTag = rawVersion.startsWith("v") || rawVersion.startsWith("V")
                    ? rawVersion
                    : "v" + rawVersion;

            String websiteUrl = (release != null && release.websiteDownloadUrl != null && !release.websiteDownloadUrl.isEmpty())
                    ? release.websiteDownloadUrl
                    : LearnixNativeCore.getUpdateWebsiteUrl();

            View content = LayoutInflater.from(activity).inflate(R.layout.dialog_force_update, null);
            TextView tvPill = content.findViewById(R.id.tvUpdateVersionPill);
            TextView tvTitle = content.findViewById(R.id.tvUpdateTitle);
            TextView tvSubtitle = content.findViewById(R.id.tvUpdateSubtitle);
            View btnUpdateNow = content.findViewById(R.id.btnUpdateNow);
            View cardView = content.findViewById(R.id.updateDialogCard);

            tvPill.setText("NEW · " + versionTag);
            tvTitle.setText("New Version " + versionTag + " Available");
            tvSubtitle.setText("অনুগ্রহ করে সর্বশেষ ভার্সনটি আপডেট করুন।");

            btnUpdateNow.setOnClickListener(v -> {
                try {
                    Intent intent = new Intent(Intent.ACTION_VIEW, Uri.parse(websiteUrl));
                    intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    activity.startActivity(intent);
                } catch (Exception ignored) {
                }
            });

            Dialog dialog = new Dialog(activity);
            dialog.requestWindowFeature(Window.FEATURE_NO_TITLE);
            dialog.setContentView(content);
            dialog.setCancelable(false);
            dialog.setCanceledOnTouchOutside(false);
            dialog.setOnKeyListener((d, keyCode, event) ->
                    keyCode == KeyEvent.KEYCODE_BACK
                            || keyCode == KeyEvent.KEYCODE_SEARCH
                            || keyCode == KeyEvent.KEYCODE_ESCAPE
            );

            Window window = dialog.getWindow();
            if (window != null) {
                window.setBackgroundDrawable(new ColorDrawable(Color.TRANSPARENT));
                window.setDimAmount(0.68f);
                DisplayMetrics dm = activity.getResources().getDisplayMetrics();
                int maxPx = (int) (420 * dm.density);
                int targetWidth = Math.min((int) (dm.widthPixels * 0.92f), maxPx);
                WindowManager.LayoutParams lp = window.getAttributes();
                lp.width = targetWidth;
                lp.height = WindowManager.LayoutParams.WRAP_CONTENT;
                lp.gravity = Gravity.CENTER;
                window.setAttributes(lp);
            }

            if (cardView != null) {
                cardView.setAlpha(0f);
                cardView.setScaleX(0.92f);
                cardView.setScaleY(0.92f);
                cardView.animate()
                        .alpha(1f)
                        .scaleX(1f)
                        .scaleY(1f)
                        .setDuration(240)
                        .setInterpolator(new DecelerateInterpolator())
                        .start();
            }

            activeDialog = dialog;
            dialog.show();
        });
    }
}
