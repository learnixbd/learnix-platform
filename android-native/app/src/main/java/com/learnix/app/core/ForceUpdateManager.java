package com.learnix.app.core;

import android.app.Activity;
import android.app.Dialog;
import android.content.Intent;
import android.graphics.Color;
import android.graphics.drawable.ColorDrawable;
import android.net.Uri;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.provider.Settings;
import android.util.DisplayMetrics;
import android.view.Gravity;
import android.view.KeyEvent;
import android.view.LayoutInflater;
import android.view.View;
import android.view.Window;
import android.view.WindowManager;
import android.view.animation.DecelerateInterpolator;
import android.widget.LinearLayout;
import android.widget.ProgressBar;
import android.widget.TextView;
import android.widget.Toast;

import androidx.core.content.FileProvider;

import com.learnix.app.BuildConfig;
import com.learnix.app.R;
import com.learnix.app.data.Models;

import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.lang.ref.WeakReference;
import java.util.Locale;
import java.util.concurrent.TimeUnit;

import okhttp3.ConnectionPool;
import okhttp3.OkHttpClient;
import okhttp3.Request;
import okhttp3.Response;
import okhttp3.ResponseBody;

/**
 * Unclosable mandatory in-app APK updater with live download progress & direct system package installer.
 * - Tapping "Update Now" downloads the signed APK directly inside the app (never opens an external browser).
 * - Streams from `/api/app/download` (following R2 signed URL redirects) with real-time % and MB counter.
 * - Verifies APK ZIP magic bytes (`PK\x03\x04`) and launches Android's native Package Installer via FileProvider.
 * - Handles Android 8.0+ `REQUEST_INSTALL_PACKAGES` permission seamlessly and auto-resumes installation on return.
 */
public final class ForceUpdateManager {
    private static final Handler MAIN_HANDLER = new Handler(Looper.getMainLooper());
    private static WeakReference<Activity> currentActivityRef = new WeakReference<>(null);
    private static Dialog activeDialog;
    private static volatile boolean downloadInFlight = false;
    private static volatile File pendingPermissionApkFile = null;
    private static OkHttpClient apkDownloadClient;

    private static final class DialogUi {
        final TextView tvSubtitle;
        final LinearLayout layoutProgress;
        final TextView tvProgressStatus;
        final TextView tvProgressPercent;
        final ProgressBar pbDownload;
        final TextView tvProgressBytes;
        final View btnUpdateNow;
        final TextView tvBtnLabel;

        DialogUi(
                TextView tvSubtitle,
                LinearLayout layoutProgress,
                TextView tvProgressStatus,
                TextView tvProgressPercent,
                ProgressBar pbDownload,
                TextView tvProgressBytes,
                View btnUpdateNow,
                TextView tvBtnLabel
        ) {
            this.tvSubtitle = tvSubtitle;
            this.layoutProgress = layoutProgress;
            this.tvProgressStatus = tvProgressStatus;
            this.tvProgressPercent = tvProgressPercent;
            this.pbDownload = pbDownload;
            this.tvProgressBytes = tvProgressBytes;
            this.btnUpdateNow = btnUpdateNow;
            this.tvBtnLabel = tvBtnLabel;
        }
    }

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

    private static synchronized OkHttpClient getApkDownloadClient() {
        if (apkDownloadClient == null) {
            apkDownloadClient = new OkHttpClient.Builder()
                    .followRedirects(true)
                    .followSslRedirects(true)
                    .retryOnConnectionFailure(true)
                    .connectTimeout(25, TimeUnit.SECONDS)
                    .readTimeout(180, TimeUnit.SECONDS)
                    .connectionPool(new ConnectionPool(4, 3, TimeUnit.MINUTES))
                    .build();
        }
        return apkDownloadClient;
    }

    public static void showUnclosableDialog(Activity activity, Models.AppReleaseInfo release) {
        MAIN_HANDLER.post(() -> {
            if (activity == null || activity.isFinishing() || activity.isDestroyed()) return;
            if (activeDialog != null && activeDialog.isShowing()) return;

            String rawVersion = (release != null && release.latestVersionName != null && !release.latestVersionName.trim().isEmpty())
                    ? release.latestVersionName.trim() : "Latest";
            String versionTag = rawVersion.startsWith("v") || rawVersion.startsWith("V")
                    ? rawVersion
                    : "v" + rawVersion;

            int targetCode = (release != null && release.latestVersionCode > 0)
                    ? release.latestVersionCode
                    : (BuildConfig.VERSION_CODE + 1);
            double expectedMb = (release != null && release.fileSizeMb != null && release.fileSizeMb > 0.5)
                    ? release.fileSizeMb
                    : 5.25;
            String rawApkUrl = (release != null && release.apkDownloadUrl != null && !release.apkDownloadUrl.trim().isEmpty())
                    ? release.apkDownloadUrl.trim()
                    : "/api/app/download";
            final String resolvedDownloadUrl = resolveApkDownloadUrl(rawApkUrl);

            View content = LayoutInflater.from(activity).inflate(R.layout.dialog_force_update, null);
            TextView tvPill = content.findViewById(R.id.tvUpdateVersionPill);
            TextView tvTitle = content.findViewById(R.id.tvUpdateTitle);
            TextView tvSubtitle = content.findViewById(R.id.tvUpdateSubtitle);
            LinearLayout layoutProgress = content.findViewById(R.id.layoutUpdateProgress);
            TextView tvProgressStatus = content.findViewById(R.id.tvUpdateProgressStatus);
            TextView tvProgressPercent = content.findViewById(R.id.tvUpdateProgressPercent);
            ProgressBar pbDownload = content.findViewById(R.id.pbUpdateDownload);
            TextView tvProgressBytes = content.findViewById(R.id.tvUpdateProgressBytes);
            View btnUpdateNow = content.findViewById(R.id.btnUpdateNow);
            TextView tvBtnLabel = content.findViewById(R.id.tvUpdateBtnLabel);
            View cardView = content.findViewById(R.id.updateDialogCard);

            tvPill.setText("NEW · " + versionTag);
            tvTitle.setText("New Version " + versionTag + " Available");
            tvSubtitle.setText("অনুগ্রহ করে অ্যাপের ভেতরেই সর্বশেষ ভার্সনটি আপডেট করুন।");

            final DialogUi ui = new DialogUi(
                    tvSubtitle,
                    layoutProgress,
                    tvProgressStatus,
                    tvProgressPercent,
                    pbDownload,
                    tvProgressBytes,
                    btnUpdateNow,
                    tvBtnLabel
            );

            // Check if this target version APK is already downloaded and verified in cache
            final File cachedApk = getTargetApkFile(activity, targetCode, versionTag);
            if (isValidApkFile(cachedApk)) {
                tvBtnLabel.setText("Install Update");
            }

            btnUpdateNow.setOnClickListener(v -> {
                if (downloadInFlight) return;
                File readyApk = getTargetApkFile(activity, targetCode, versionTag);
                if (isValidApkFile(readyApk)) {
                    promptInstallApk(activity, readyApk, ui);
                } else {
                    startInAppApkDownload(activity, resolvedDownloadUrl, targetCode, versionTag, expectedMb, ui);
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

                // Auto-resume package installation as soon as user returns from "Allow from this source" settings
                window.getDecorView().getViewTreeObserver().addOnWindowFocusChangeListener(hasFocus -> {
                    if (hasFocus && pendingPermissionApkFile != null && isValidApkFile(pendingPermissionApkFile)) {
                        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O
                                || activity.getPackageManager().canRequestPackageInstalls()) {
                            File toInstall = pendingPermissionApkFile;
                            pendingPermissionApkFile = null;
                            promptInstallApk(activity, toInstall, ui);
                        }
                    }
                });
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

    private static String resolveApkDownloadUrl(String rawUrl) {
        if (rawUrl == null || rawUrl.isEmpty()) {
            return ApiClient.resolveUrl("/api/app/download");
        }
        if (rawUrl.startsWith("http://") || rawUrl.startsWith("https://")) {
            // If URL accidentally points to the HTML /download-app page, redirect to direct binary endpoint
            if (rawUrl.endsWith("/download-app") || rawUrl.endsWith("/download-app/")) {
                return rawUrl.replaceAll("/download-app/?$", "/api/app/download");
            }
            return rawUrl;
        }
        return ApiClient.resolveUrl(rawUrl);
    }

    private static File getUpdatesDir(Activity activity) {
        File dir = new File(activity.getCacheDir(), "updates");
        if (!dir.exists()) {
            //noinspection ResultOfMethodCallIgnored
            dir.mkdirs();
        }
        return dir;
    }

    private static File getTargetApkFile(Activity activity, int versionCode, String versionTag) {
        String safeTag = versionTag.replaceAll("[^a-zA-Z0-9._-]", "");
        return new File(getUpdatesDir(activity), "Learnix-" + safeTag + "-" + versionCode + ".apk");
    }

    private static void cleanOldCachedApks(File updatesDir, File keepFile) {
        File[] files = updatesDir.listFiles();
        if (files == null) return;
        for (File f : files) {
            if (keepFile != null && f.getAbsolutePath().equals(keepFile.getAbsolutePath())) continue;
            //noinspection ResultOfMethodCallIgnored
            f.delete();
        }
    }

    private static boolean isValidApkFile(File file) {
        if (file == null || !file.exists() || file.length() < 512 * 1024L) {
            return false;
        }
        try (FileInputStream fis = new FileInputStream(file)) {
            byte[] hdr = new byte[4];
            if (fis.read(hdr) != 4) return false;
            // ZIP / APK local file header magic: 0x50 0x4B 0x03 0x04 ("PK\x03\x04")
            return hdr[0] == 0x50 && hdr[1] == 0x4B && hdr[2] == 0x03 && hdr[3] == 0x04;
        } catch (Exception e) {
            return false;
        }
    }

    private static void startInAppApkDownload(
            Activity activity,
            String downloadUrl,
            int targetCode,
            String versionTag,
            double expectedMb,
            DialogUi ui
    ) {
        downloadInFlight = true;
        pendingPermissionApkFile = null;

        ui.layoutProgress.setVisibility(View.VISIBLE);
        ui.pbDownload.setIndeterminate(true);
        ui.pbDownload.setProgress(0);
        ui.tvProgressStatus.setText("Connecting to update server...");
        ui.tvProgressPercent.setText("0%");
        ui.tvProgressBytes.setText("Starting download...");
        ui.btnUpdateNow.setEnabled(false);
        ui.btnUpdateNow.setAlpha(0.72f);
        ui.tvBtnLabel.setText("Downloading...");

        final File updatesDir = getUpdatesDir(activity);
        final File finalApk = getTargetApkFile(activity, targetCode, versionTag);
        final File partApk = new File(updatesDir, finalApk.getName() + ".part");
        cleanOldCachedApks(updatesDir, null);

        new Thread(() -> {
            try {
                String userAgent = "LearnixAndroid/" + BuildConfig.VERSION_NAME
                        + " (Android " + Build.VERSION.RELEASE + ")";
                Request request = new Request.Builder()
                        .url(downloadUrl)
                        .header("User-Agent", userAgent)
                        .header("Accept", "application/vnd.android.package-archive,application/octet-stream,*/*")
                        .get()
                        .build();

                try (Response response = getApkDownloadClient().newCall(request).execute()) {
                    if (!response.isSuccessful() || response.body() == null) {
                        throw new RuntimeException("Server returned HTTP " + response.code());
                    }

                    ResponseBody body = response.body();
                    long contentLength = body.contentLength();
                    long estimatedTotal = contentLength > 0
                            ? contentLength
                            : Math.round(expectedMb * 1024.0 * 1024.0);

                    byte[] buffer = new byte[64 * 1024];
                    long downloaded = 0L;
                    long lastUiTick = 0L;

                    try (InputStream in = body.byteStream();
                         FileOutputStream out = new FileOutputStream(partApk, false)) {
                        int read;
                        while ((read = in.read(buffer)) != -1) {
                            out.write(buffer, 0, read);
                            downloaded += read;

                            long now = System.currentTimeMillis();
                            if (now - lastUiTick >= 65L) {
                                lastUiTick = now;
                                final long dlSnap = downloaded;
                                final long totSnap = estimatedTotal;
                                final boolean knownTotal = contentLength > 0;
                                MAIN_HANDLER.post(() -> {
                                    if (activity.isFinishing() || activity.isDestroyed()) return;
                                    int pct = totSnap > 0
                                            ? (int) Math.min(99L, (dlSnap * 100L) / totSnap)
                                            : 0;
                                    ui.pbDownload.setIndeterminate(false);
                                    ui.pbDownload.setProgress(pct);
                                    ui.tvProgressStatus.setText("Downloading " + versionTag + "...");
                                    ui.tvProgressPercent.setText(pct + "%");
                                    ui.tvBtnLabel.setText("Downloading " + pct + "%");
                                    if (knownTotal || totSnap > 0) {
                                        ui.tvProgressBytes.setText(String.format(
                                                Locale.US,
                                                "%.2f MB / %.2f MB",
                                                dlSnap / (1024.0 * 1024.0),
                                                Math.max(dlSnap, totSnap) / (1024.0 * 1024.0)
                                        ));
                                    } else {
                                        ui.tvProgressBytes.setText(String.format(
                                                Locale.US,
                                                "%.2f MB downloaded",
                                                dlSnap / (1024.0 * 1024.0)
                                        ));
                                    }
                                });
                            }
                        }
                        out.flush();
                    }
                }

                if (!isValidApkFile(partApk)) {
                    //noinspection ResultOfMethodCallIgnored
                    partApk.delete();
                    throw new RuntimeException("Downloaded update package was incomplete.");
                }

                if (finalApk.exists()) {
                    //noinspection ResultOfMethodCallIgnored
                    finalApk.delete();
                }
                if (!partApk.renameTo(finalApk)) {
                    throw new RuntimeException("Unable to finalize update package.");
                }

                final long finalBytes = finalApk.length();
                MAIN_HANDLER.post(() -> {
                    downloadInFlight = false;
                    if (activity.isFinishing() || activity.isDestroyed()) return;

                    ui.pbDownload.setIndeterminate(false);
                    ui.pbDownload.setProgress(100);
                    ui.tvProgressPercent.setText("100%");
                    ui.tvProgressStatus.setText("Download complete · Ready to install");
                    ui.tvProgressBytes.setText(String.format(
                            Locale.US,
                            "%.2f MB / %.2f MB",
                            finalBytes / (1024.0 * 1024.0),
                            finalBytes / (1024.0 * 1024.0)
                    ));
                    ui.btnUpdateNow.setEnabled(true);
                    ui.btnUpdateNow.setAlpha(1f);
                    ui.tvBtnLabel.setText("Install Update");

                    promptInstallApk(activity, finalApk, ui);
                });
            } catch (Exception err) {
                //noinspection ResultOfMethodCallIgnored
                partApk.delete();
                MAIN_HANDLER.post(() -> {
                    downloadInFlight = false;
                    if (activity.isFinishing() || activity.isDestroyed()) return;

                    ui.pbDownload.setIndeterminate(false);
                    ui.tvProgressStatus.setText("Download interrupted — tap Retry");
                    ui.tvSubtitle.setText("নেটওয়ার্ক সমস্যার কারণে ডাউনলোড সম্পন্ন হয়নি। আবার চেষ্টা করুন।");
                    ui.btnUpdateNow.setEnabled(true);
                    ui.btnUpdateNow.setAlpha(1f);
                    ui.tvBtnLabel.setText("Retry Update");
                });
            }
        }, "LearnixInAppUpdater").start();
    }

    private static void promptInstallApk(Activity activity, File apkFile, DialogUi ui) {
        if (activity == null || activity.isFinishing() || activity.isDestroyed()) return;
        if (!isValidApkFile(apkFile)) return;

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
                && !activity.getPackageManager().canRequestPackageInstalls()) {
            pendingPermissionApkFile = apkFile;
            ui.tvSubtitle.setText("আপডেট ইনস্টল করতে পরের স্ক্রিনে 'Allow from this source' চালু করে ব্যাক করুন।");
            ui.tvProgressStatus.setText("Permission required to install update");
            ui.tvBtnLabel.setText("Allow & Install");
            try {
                Intent permIntent = new Intent(
                        Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                        Uri.parse("package:" + activity.getPackageName())
                );
                permIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                activity.startActivity(permIntent);
            } catch (Exception e) {
                Toast.makeText(activity, "Please allow 'Install unknown apps' for Learnix in Settings.", Toast.LENGTH_LONG).show();
            }
            return;
        }

        try {
            pendingPermissionApkFile = null;
            ui.tvSubtitle.setText("ইনস্টলার চালু হয়েছে — এখন 'Update / Install' চাপুন।");
            ui.tvProgressStatus.setText("Launching Android package installer...");
            ui.tvBtnLabel.setText("Install Update");

            Uri apkUri = FileProvider.getUriForFile(
                    activity,
                    activity.getPackageName() + ".fileprovider",
                    apkFile
            );
            Intent installIntent = new Intent(Intent.ACTION_VIEW);
            installIntent.setDataAndType(apkUri, "application/vnd.android.package-archive");
            installIntent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            installIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            installIntent.putExtra(Intent.EXTRA_NOT_UNKNOWN_SOURCE, true);
            installIntent.putExtra(Intent.EXTRA_INSTALLER_PACKAGE_NAME, activity.getPackageName());
            activity.startActivity(installIntent);
        } catch (Exception e) {
            Toast.makeText(activity, "Unable to launch package installer. Tap Install Update again.", Toast.LENGTH_LONG).show();
        }
    }
}
