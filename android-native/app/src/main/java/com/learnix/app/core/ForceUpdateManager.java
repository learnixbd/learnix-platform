package com.learnix.app.core;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.app.Dialog;
import android.content.Intent;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.graphics.drawable.ColorDrawable;
import android.graphics.drawable.GradientDrawable;
import android.net.Uri;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.provider.Settings;
import android.util.DisplayMetrics;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.KeyEvent;
import android.view.LayoutInflater;
import android.view.MotionEvent;
import android.view.View;
import android.view.Window;
import android.view.WindowManager;
import android.view.animation.OvershootInterpolator;
import android.widget.LinearLayout;
import android.widget.TextView;
import android.widget.Toast;

import androidx.core.content.FileProvider;

import com.learnix.app.BuildConfig;
import com.learnix.app.R;
import com.learnix.app.data.Models;
import com.learnix.app.ui.widget.AnimatedUpdateBarView;
import com.learnix.app.ui.widget.AnimatedUpdateOrbView;

import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.lang.ref.WeakReference;
import java.security.MessageDigest;
import java.util.Locale;
import java.util.concurrent.TimeUnit;
import java.util.zip.ZipEntry;
import java.util.zip.ZipFile;

import okhttp3.ConnectionPool;
import okhttp3.OkHttpClient;
import okhttp3.Request;
import okhttp3.Response;
import okhttp3.ResponseBody;

/**
 * Unclosable mandatory in-app APK updater matching Learnix_update_popup.html 1:1,
 * with HTTP Byte-Range resume & 3-layer SHA-256 / Zip / PackageManager integrity verification.
 */
public final class ForceUpdateManager {
    private static final Handler MAIN_HANDLER = new Handler(Looper.getMainLooper());
    private static final int MAX_RESUME_ATTEMPTS = 5;
    private static WeakReference<Activity> currentActivityRef = new WeakReference<>(null);
    private static Dialog activeDialog;
    private static volatile boolean downloadInFlight = false;
    private static volatile File pendingPermissionApkFile = null;
    private static OkHttpClient apkDownloadClient;

    private static final class DialogUi {
        final AnimatedUpdateOrbView orbView;
        final TextView tvTitle;
        final TextView tvSubtitle;
        final LinearLayout layoutProgress;
        final TextView tvProgressStatus;
        final TextView tvProgressPercent;
        final AnimatedUpdateBarView barDownload;
        final TextView tvProgressBytes;
        final View btnUpdateNow;
        final TextView tvBtnLabel;

        DialogUi(
                AnimatedUpdateOrbView orbView,
                TextView tvTitle,
                TextView tvSubtitle,
                LinearLayout layoutProgress,
                TextView tvProgressStatus,
                TextView tvProgressPercent,
                AnimatedUpdateBarView barDownload,
                TextView tvProgressBytes,
                View btnUpdateNow,
                TextView tvBtnLabel
        ) {
            this.orbView = orbView;
            this.tvTitle = tvTitle;
            this.tvSubtitle = tvSubtitle;
            this.layoutProgress = layoutProgress;
            this.tvProgressStatus = tvProgressStatus;
            this.tvProgressPercent = tvProgressPercent;
            this.barDownload = barDownload;
            this.tvProgressBytes = tvProgressBytes;
            this.btnUpdateNow = btnUpdateNow;
            this.tvBtnLabel = tvBtnLabel;
        }
    }

    private ForceUpdateManager() {}

    public static void setCurrentActivity(Activity activity) {
        currentActivityRef = new WeakReference<>(activity);
    }

    public static Activity getCurrentActivity() {
        return currentActivityRef != null ? currentActivityRef.get() : null;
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
                    .readTimeout(120, TimeUnit.SECONDS)
                    .connectionPool(new ConnectionPool(4, 3, TimeUnit.MINUTES))
                    .build();
        }
        return apkDownloadClient;
    }

    private static float dp(Activity activity, float value) {
        return TypedValue.applyDimension(
                TypedValue.COMPLEX_UNIT_DIP, value, activity.getResources().getDisplayMetrics());
    }

    @SuppressLint("ClickableViewAccessibility")
    public static void showUnclosableDialog(Activity activity, Models.AppReleaseInfo release) {
        MAIN_HANDLER.post(() -> {
            if (activity == null || activity.isFinishing() || activity.isDestroyed()) return;
            if (activeDialog != null && activeDialog.isShowing()) return;

            String rawVersion = (release != null && release.latestVersionName != null && !release.latestVersionName.trim().isEmpty())
                    ? release.latestVersionName.trim() : "Latest";
            String cleanVersion = rawVersion.replaceFirst("^[vV]", "");
            String versionTag = "v" + cleanVersion;

            int targetCode = (release != null && release.latestVersionCode > 0)
                    ? release.latestVersionCode
                    : (BuildConfig.VERSION_CODE + 1);
            double expectedMb = (release != null && release.fileSizeMb != null && release.fileSizeMb > 0.5)
                    ? release.fileSizeMb
                    : 8.15;
            final String expectedSha256 = (release != null && release.apkSha256 != null)
                    ? release.apkSha256.trim().toLowerCase(Locale.US)
                    : "";

            String rawApkUrl = (release != null && release.apkDownloadUrl != null && !release.apkDownloadUrl.trim().isEmpty())
                    ? release.apkDownloadUrl.trim()
                    : ("/api/app/download/Learnix-v" + cleanVersion + "-signed.apk");
            final String resolvedDownloadUrl = resolveApkDownloadUrl(rawApkUrl, cleanVersion);

            View content = LayoutInflater.from(activity).inflate(R.layout.dialog_force_update, null);
            View cardView = content.findViewById(R.id.updateDialogCard);
            AnimatedUpdateBarView topStrip = content.findViewById(R.id.viewUpdateTopStrip);
            AnimatedUpdateOrbView orbView = content.findViewById(R.id.orbUpdateProgress);
            TextView tvPill = content.findViewById(R.id.tvUpdateVersionPill);
            TextView tvTitle = content.findViewById(R.id.tvUpdateTitle);
            TextView tvSubtitle = content.findViewById(R.id.tvUpdateSubtitle);
            LinearLayout layoutProgress = content.findViewById(R.id.layoutUpdateProgress);
            TextView tvProgressStatus = content.findViewById(R.id.tvUpdateProgressStatus);
            TextView tvProgressPercent = content.findViewById(R.id.tvUpdateProgressPercent);
            AnimatedUpdateBarView barDownload = content.findViewById(R.id.barUpdateDownload);
            TextView tvProgressBytes = content.findViewById(R.id.tvUpdateProgressBytes);
            View btnUpdateNow = content.findViewById(R.id.btnUpdateNow);
            AnimatedUpdateBarView btnBg = content.findViewById(R.id.viewUpdateBtnBg);
            TextView tvBtnLabel = content.findViewById(R.id.tvUpdateBtnLabel);

            // Force crisp 34dp pure-white card surface (#FFFFFF) regardless of system dark/light theme
            GradientDrawable cardBg = new GradientDrawable();
            cardBg.setColor(Color.WHITE);
            cardBg.setCornerRadius(dp(activity, 34f));
            cardView.setBackground(cardBg);

            // Version pill (#F0E9FF bg, 30dp radius)
            GradientDrawable pillBg = new GradientDrawable();
            pillBg.setColor(0xFFF0E9FF);
            pillBg.setCornerRadius(dp(activity, 30f));
            tvPill.setBackground(pillBg);
            tvPill.setText("NEW · " + versionTag);

            topStrip.configureMode(AnimatedUpdateBarView.MODE_TOP_STRIP, 0f);
            barDownload.configureMode(AnimatedUpdateBarView.MODE_PROGRESS_BAR, dp(activity, 10f));
            btnBg.configureMode(AnimatedUpdateBarView.MODE_CTA_BUTTON, dp(activity, 20f));

            // Tactile scale(.97) feedback on button press
            btnUpdateNow.setOnTouchListener((v, ev) -> {
                if (!v.isEnabled()) return false;
                int act = ev.getActionMasked();
                if (act == MotionEvent.ACTION_DOWN) {
                    v.animate().scaleX(0.97f).scaleY(0.97f).setDuration(90L).start();
                } else if (act == MotionEvent.ACTION_UP || act == MotionEvent.ACTION_CANCEL) {
                    v.animate().scaleX(1f).scaleY(1f).setDuration(110L).start();
                }
                return false;
            });

            final DialogUi ui = new DialogUi(
                    orbView,
                    tvTitle,
                    tvSubtitle,
                    layoutProgress,
                    tvProgressStatus,
                    tvProgressPercent,
                    barDownload,
                    tvProgressBytes,
                    btnUpdateNow,
                    tvBtnLabel
            );

            final File cachedApk = getTargetApkFile(activity, targetCode, versionTag);
            if (verifyCompleteApkIntegrity(activity, cachedApk, expectedSha256)) {
                double mb = cachedApk.length() / (1024.0 * 1024.0);
                applyDoneState(ui, mb, false);
            } else {
                applyIdleState(ui, versionTag, expectedMb);
            }

            btnUpdateNow.setOnClickListener(v -> {
                if (downloadInFlight) return;
                File readyApk = getTargetApkFile(activity, targetCode, versionTag);
                if (verifyCompleteApkIntegrity(activity, readyApk, expectedSha256)) {
                    promptInstallApk(activity, readyApk, expectedSha256, ui);
                } else {
                    if (readyApk.exists()) {
                        //noinspection ResultOfMethodCallIgnored
                        readyApk.delete();
                    }
                    startInAppApkDownload(activity, resolvedDownloadUrl, targetCode, versionTag, expectedMb, expectedSha256, ui);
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
                window.setDimAmount(0.74f);
                DisplayMetrics dm = activity.getResources().getDisplayMetrics();
                int maxPx = Math.round(dp(activity, 384f)); // 360dp card + 24dp outer frame padding
                int targetWidth = Math.min(Math.round(dm.widthPixels * 0.94f), maxPx);
                WindowManager.LayoutParams lp = window.getAttributes();
                lp.width = targetWidth;
                lp.height = WindowManager.LayoutParams.WRAP_CONTENT;
                lp.gravity = Gravity.CENTER;
                window.setAttributes(lp);

                window.getDecorView().getViewTreeObserver().addOnWindowFocusChangeListener(hasFocus -> {
                    if (hasFocus && pendingPermissionApkFile != null
                            && verifyCompleteApkIntegrity(activity, pendingPermissionApkFile, expectedSha256)) {
                        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O
                                || activity.getPackageManager().canRequestPackageInstalls()) {
                            File toInstall = pendingPermissionApkFile;
                            pendingPermissionApkFile = null;
                            promptInstallApk(activity, toInstall, expectedSha256, ui);
                        }
                    }
                });
            }

            // @keyframes pop: from { opacity: 0; transform: scale(.8) translateY(40px) } cubic-bezier(.2,1.4,.4,1)
            cardView.setAlpha(0f);
            cardView.setScaleX(0.8f);
            cardView.setScaleY(0.8f);
            cardView.setTranslationY(dp(activity, 40f));
            cardView.animate()
                    .alpha(1f)
                    .scaleX(1f)
                    .scaleY(1f)
                    .translationY(0f)
                    .setDuration(550L)
                    .setInterpolator(new OvershootInterpolator(1.35f))
                    .start();

            activeDialog = dialog;
            dialog.show();
        });
    }

    private static void applyIdleState(DialogUi ui, String versionTag, double expectedMb) {
        ui.orbView.setProgress(0f);
        ui.orbView.setState(AnimatedUpdateOrbView.STATE_IDLE, false);
        ui.barDownload.setProgress(0f);
        ui.layoutProgress.setVisibility(View.INVISIBLE);
        ui.tvTitle.setText("নতুন ভার্সন এসেছে");
        ui.tvSubtitle.setText("অ্যাপের ভেতরেই সর্বশেষ ভার্সনটি আপডেট করো।");
        ui.tvProgressStatus.setText("Downloading " + versionTag);
        ui.tvProgressPercent.setText("0%");
        ui.tvProgressBytes.setText(String.format(Locale.US, "0.00 MB / %.2f MB", expectedMb));
        ui.btnUpdateNow.setEnabled(true);
        ui.btnUpdateNow.setAlpha(1f);
        ui.tvBtnLabel.setText("এখনই আপডেট করো");
    }

    private static void applyDoneState(DialogUi ui, double finalMb, boolean burst) {
        ui.orbView.setProgress(100f);
        ui.orbView.setState(AnimatedUpdateOrbView.STATE_DONE, burst);
        ui.barDownload.setProgress(100f);
        ui.layoutProgress.setVisibility(View.VISIBLE);
        ui.tvTitle.setText("আপডেট প্রস্তুত!");
        ui.tvSubtitle.setText("ডাউনলোড শেষ। এখন ইনস্টল করো।");
        ui.tvProgressStatus.setText("Download complete");
        ui.tvProgressPercent.setText("100%");
        ui.tvProgressBytes.setText(String.format(Locale.US, "%.2f MB / %.2f MB", finalMb, finalMb));
        ui.btnUpdateNow.setEnabled(true);
        ui.btnUpdateNow.setAlpha(1f);
        ui.tvBtnLabel.setText("ইনস্টল করো");
    }

    private static String resolveApkDownloadUrl(String rawUrl, String cleanVersion) {
        String canonicalPath = "/api/app/download/Learnix-v" + cleanVersion + "-signed.apk";
        if (rawUrl == null || rawUrl.isEmpty()) {
            return ApiClient.resolveUrl(canonicalPath);
        }
        if (rawUrl.startsWith("http://") || rawUrl.startsWith("https://")) {
            if (rawUrl.endsWith("/download-app") || rawUrl.endsWith("/download-app/")) {
                return rawUrl.replaceAll("/download-app/?$", canonicalPath);
            }
            if (rawUrl.endsWith("/api/app/download")) {
                return rawUrl + "/Learnix-v" + cleanVersion + "-signed.apk";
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

    private static void cleanOldCachedApks(File updatesDir, File keepFileA, File keepFileB) {
        File[] files = updatesDir.listFiles();
        if (files == null) return;
        for (File f : files) {
            if (keepFileA != null && f.getAbsolutePath().equals(keepFileA.getAbsolutePath())) continue;
            if (keepFileB != null && f.getAbsolutePath().equals(keepFileB.getAbsolutePath())) continue;
            //noinspection ResultOfMethodCallIgnored
            f.delete();
        }
    }

    private static String computeSha256Hex(File file) {
        try (FileInputStream fis = new FileInputStream(file)) {
            MessageDigest md = MessageDigest.getInstance("SHA-256");
            byte[] buf = new byte[64 * 1024];
            int n;
            while ((n = fis.read(buf)) != -1) {
                md.update(buf, 0, n);
            }
            byte[] digest = md.digest();
            StringBuilder sb = new StringBuilder(digest.length * 2);
            for (byte b : digest) {
                sb.append(String.format(Locale.US, "%02x", b & 0xFF));
            }
            return sb.toString();
        } catch (Exception e) {
            return "";
        }
    }

    private static boolean verifyCompleteApkIntegrity(Activity activity, File file, String expectedSha256) {
        if (file == null || !file.exists() || file.length() < 1024 * 1024L) {
            return false;
        }
        if (expectedSha256 != null && expectedSha256.length() == 64) {
            String actualSha = computeSha256Hex(file);
            if (!expectedSha256.equalsIgnoreCase(actualSha)) {
                return false;
            }
        }
        try (ZipFile zip = new ZipFile(file)) {
            ZipEntry manifest = zip.getEntry("AndroidManifest.xml");
            ZipEntry dex = zip.getEntry("classes.dex");
            ZipEntry arsc = zip.getEntry("resources.arsc");
            if (manifest == null || dex == null || arsc == null) {
                return false;
            }
            byte[] drain = new byte[16 * 1024];
            try (InputStream is = zip.getInputStream(manifest)) {
                while (is.read(drain) != -1) {
                    // verify AndroidManifest.xml stream decompresses cleanly
                }
            }
            try (InputStream is = zip.getInputStream(dex)) {
                if (is.read(drain) <= 0) return false;
            }
        } catch (Exception e) {
            return false;
        }

        if (activity != null) {
            try {
                PackageManager pm = activity.getPackageManager();
                PackageInfo info = pm.getPackageArchiveInfo(file.getAbsolutePath(), 0);
                if (info == null || !activity.getPackageName().equals(info.packageName)) {
                    return false;
                }
            } catch (Exception e) {
                return false;
            }
        }
        return true;
    }

    private static void startInAppApkDownload(
            Activity activity,
            String downloadUrl,
            int targetCode,
            String versionTag,
            double expectedMb,
            String initialExpectedSha256,
            DialogUi ui
    ) {
        downloadInFlight = true;
        pendingPermissionApkFile = null;

        ui.orbView.setState(AnimatedUpdateOrbView.STATE_BUSY, false);
        ui.tvTitle.setText("নতুন ভার্সন এসেছে");
        ui.tvSubtitle.setText("অ্যাপের ভেতরেই সর্বশেষ ভার্সনটি আপডেট করো।");
        ui.layoutProgress.setVisibility(View.VISIBLE);
        ui.barDownload.setProgress(0f);
        ui.orbView.setProgress(0f);
        ui.tvProgressStatus.setText("Downloading " + versionTag);
        ui.tvProgressPercent.setText("0%");
        ui.tvProgressBytes.setText(String.format(Locale.US, "0.00 MB / %.2f MB", expectedMb));
        ui.btnUpdateNow.setEnabled(false);
        ui.btnUpdateNow.setAlpha(0.7f);
        ui.tvBtnLabel.setText("ডাউনলোড হচ্ছে...");

        final File updatesDir = getUpdatesDir(activity);
        final File finalApk = getTargetApkFile(activity, targetCode, versionTag);
        final File partApk = new File(updatesDir, finalApk.getName() + ".part");
        cleanOldCachedApks(updatesDir, finalApk, partApk);

        new Thread(() -> {
            String serverSha256 = initialExpectedSha256;
            long totalExpectedBytes = Math.round(expectedMb * 1024.0 * 1024.0);
            Exception lastException = null;

            for (int attempt = 1; attempt <= MAX_RESUME_ATTEMPTS; attempt++) {
                try {
                    long existingBytes = partApk.exists() ? partApk.length() : 0L;
                    String userAgent = "LearnixAndroid/" + BuildConfig.VERSION_NAME
                            + " (Android " + Build.VERSION.RELEASE + ")";

                    Request.Builder reqBuilder = new Request.Builder()
                            .url(downloadUrl)
                            .header("User-Agent", userAgent)
                            .header("Accept", "application/vnd.android.package-archive,application/octet-stream,*/*")
                            .header("Accept-Encoding", "identity")
                            .get();

                    if (existingBytes > 0) {
                        reqBuilder.header("Range", "bytes=" + existingBytes + "-");
                    }

                    try (Response response = getApkDownloadClient().newCall(reqBuilder.build()).execute()) {
                        int code = response.code();
                        if (code == 416) {
                            if (verifyCompleteApkIntegrity(activity, partApk, serverSha256)) {
                                break;
                            }
                            //noinspection ResultOfMethodCallIgnored
                            partApk.delete();
                            continue;
                        }
                        if (!response.isSuccessful() || response.body() == null) {
                            throw new RuntimeException("Server returned HTTP " + code);
                        }

                        String hdrSha = response.header("X-Learnix-Apk-Sha256");
                        if (hdrSha != null && hdrSha.trim().length() == 64) {
                            serverSha256 = hdrSha.trim().toLowerCase(Locale.US);
                        }

                        boolean appending = (code == 206 && existingBytes > 0);
                        if (!appending) {
                            existingBytes = 0L;
                        }

                        ResponseBody body = response.body();
                        long bodyLen = body.contentLength();
                        if (bodyLen > 0) {
                            totalExpectedBytes = existingBytes + bodyLen;
                        }

                        byte[] buffer = new byte[64 * 1024];
                        long downloaded = existingBytes;
                        long lastUiTick = 0L;

                        try (InputStream in = body.byteStream();
                             FileOutputStream out = new FileOutputStream(partApk, appending)) {
                            int read;
                            while ((read = in.read(buffer)) != -1) {
                                out.write(buffer, 0, read);
                                downloaded += read;

                                long now = System.currentTimeMillis();
                                if (now - lastUiTick >= 55L) {
                                    lastUiTick = now;
                                    final long dlSnap = downloaded;
                                    final long totSnap = totalExpectedBytes;
                                    MAIN_HANDLER.post(() -> {
                                        if (activity.isFinishing() || activity.isDestroyed()) return;
                                        float exactPct = totSnap > 0
                                                ? Math.min(99.4f, (dlSnap * 100f) / (float) totSnap)
                                                : 0f;
                                        int floorPct = (int) Math.floor(exactPct);
                                        ui.orbView.setProgress(exactPct);
                                        ui.barDownload.setProgress(exactPct);
                                        ui.tvProgressStatus.setText("Downloading " + versionTag);
                                        ui.tvProgressPercent.setText(floorPct + "%");
                                        ui.tvProgressBytes.setText(String.format(
                                                Locale.US,
                                                "%.2f MB / %.2f MB",
                                                dlSnap / (1024.0 * 1024.0),
                                                Math.max(dlSnap, totSnap) / (1024.0 * 1024.0)
                                        ));
                                    });
                                }
                            }
                            out.flush();
                            out.getFD().sync();
                        }
                    }

                    if (verifyCompleteApkIntegrity(activity, partApk, serverSha256)) {
                        lastException = null;
                        break;
                    } else {
                        //noinspection ResultOfMethodCallIgnored
                        partApk.delete();
                        lastException = new RuntimeException("Package integrity verification failed");
                    }
                } catch (Exception err) {
                    lastException = err;
                    if (attempt < MAX_RESUME_ATTEMPTS) {
                        try {
                            Thread.sleep(600L * attempt);
                        } catch (InterruptedException ignored) {
                        }
                    }
                }
            }

            if (lastException != null || !verifyCompleteApkIntegrity(activity, partApk, serverSha256)) {
                MAIN_HANDLER.post(() -> {
                    downloadInFlight = false;
                    if (activity.isFinishing() || activity.isDestroyed()) return;
                    ui.orbView.setState(AnimatedUpdateOrbView.STATE_IDLE, false);
                    ui.tvSubtitle.setText("নেটওয়ার্ক ধীর গতির কারণে ডাউনলোড থেমে গেছে। আবার চাপলে এখান থেকেই শুরু হবে।");
                    ui.btnUpdateNow.setEnabled(true);
                    ui.btnUpdateNow.setAlpha(1f);
                    ui.tvBtnLabel.setText("এখনই আপডেট করো");
                });
                return;
            }

            if (finalApk.exists()) {
                //noinspection ResultOfMethodCallIgnored
                finalApk.delete();
            }
            if (!partApk.renameTo(finalApk)) {
                MAIN_HANDLER.post(() -> {
                    downloadInFlight = false;
                    ui.orbView.setState(AnimatedUpdateOrbView.STATE_IDLE, false);
                    ui.btnUpdateNow.setEnabled(true);
                    ui.btnUpdateNow.setAlpha(1f);
                    ui.tvBtnLabel.setText("এখনই আপডেট করো");
                });
                return;
            }

            final double finalMb = finalApk.length() / (1024.0 * 1024.0);
            final String verifiedSha = serverSha256;
            MAIN_HANDLER.post(() -> {
                downloadInFlight = false;
                if (activity.isFinishing() || activity.isDestroyed()) return;

                applyDoneState(ui, finalMb, true);

                // Let the self-drawing checkmark + 22-dot confetti burst play smoothly, then launch installer
                MAIN_HANDLER.postDelayed(() -> {
                    if (!activity.isFinishing() && !activity.isDestroyed()) {
                        promptInstallApk(activity, finalApk, verifiedSha, ui);
                    }
                }, 650L);
            });
        }, "LearnixInAppUpdater").start();
    }

    private static void promptInstallApk(Activity activity, File apkFile, String expectedSha256, DialogUi ui) {
        if (activity == null || activity.isFinishing() || activity.isDestroyed()) return;
        if (!verifyCompleteApkIntegrity(activity, apkFile, expectedSha256)) {
            //noinspection ResultOfMethodCallIgnored
            apkFile.delete();
            ui.orbView.setState(AnimatedUpdateOrbView.STATE_IDLE, false);
            ui.orbView.setProgress(0f);
            ui.barDownload.setProgress(0f);
            ui.tvTitle.setText("নতুন ভার্সন এসেছে");
            ui.tvSubtitle.setText("অ্যাপের ভেতরেই সর্বশেষ ভার্সনটি আপডেট করো।");
            ui.tvBtnLabel.setText("এখনই আপডেট করো");
            return;
        }

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
                && !activity.getPackageManager().canRequestPackageInstalls()) {
            pendingPermissionApkFile = apkFile;
            ui.tvSubtitle.setText("ইনস্টল করতে পরের স্ক্রিনে 'Allow from this source' চালু করে ব্যাক করো।");
            ui.tvBtnLabel.setText("ইনস্টল করো");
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
            ui.tvTitle.setText("আপডেট প্রস্তুত!");
            ui.tvSubtitle.setText("ডাউনলোড শেষ। এখন ইনস্টল করো।");
            ui.tvBtnLabel.setText("ইনস্টল করো");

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
            Toast.makeText(activity, "Unable to launch package installer. Tap ইনস্টল করো again.", Toast.LENGTH_LONG).show();
        }
    }
}
