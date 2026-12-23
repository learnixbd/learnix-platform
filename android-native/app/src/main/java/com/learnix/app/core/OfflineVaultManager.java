package com.learnix.app.core;

import android.content.Context;
import android.content.SharedPreferences;

import com.google.gson.Gson;
import com.google.gson.reflect.TypeToken;

import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.lang.reflect.Type;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

import javax.crypto.Cipher;
import javax.crypto.CipherInputStream;
import javax.crypto.CipherOutputStream;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

import com.learnix.app.data.Models;

import okhttp3.OkHttpClient;
import okhttp3.Request;
import okhttp3.Response;
import okhttp3.ResponseBody;

/**
 * Android-only hardware-verified encrypted Offline Vault.
 * Stores lessons encrypted with Android KeyStore AES-256-GCM inside app-private storage
 * (Context.getFilesDir()/learnix_vault). Never writes plaintext MP4 to public Downloads.
 */
public final class OfflineVaultManager {
    private static final String PREFS = "learnix_offline_vault_index";
    private static final String KEY_ENTRIES = "entries";
    private static final Gson GSON = new Gson();

    public static class VaultEntry {
        public String lessonId;
        public String lessonTitle;
        public String courseTitle;
        public String courseSlug;
        public String fileName;
        public long fileSizeBytes;
        public long savedAtMs;
        public long expiresAtMs;
    }

    private OfflineVaultManager() {}

    public static File getVaultDir(Context context) {
        File dir = new File(context.getFilesDir(), "learnix_vault");
        if (!dir.exists()) {
            //noinspection ResultOfMethodCallIgnored
            dir.mkdirs();
        }
        return dir;
    }

    public static List<VaultEntry> listEntries(Context context) {
        SharedPreferences prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        String raw = prefs.getString(KEY_ENTRIES, "[]");
        Type t = new TypeToken<List<VaultEntry>>() {}.getType();
        List<VaultEntry> list = GSON.fromJson(raw, t);
        if (list == null) return new ArrayList<>();
        // Filter out missing files
        File dir = getVaultDir(context);
        List<VaultEntry> valid = new ArrayList<>();
        for (VaultEntry e : list) {
            if (e != null && e.fileName != null && new File(dir, e.fileName).exists()) {
                valid.add(e);
            }
        }
        return valid;
    }

    public static void saveEntryMeta(Context context, VaultEntry entry) {
        List<VaultEntry> list = listEntries(context);
        list.removeIf(e -> e.lessonId.equals(entry.lessonId));
        list.add(0, entry);
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
                .edit()
                .putString(KEY_ENTRIES, GSON.toJson(list))
                .apply();
    }

    public static void deleteEntry(Context context, String lessonId) {
        List<VaultEntry> list = listEntries(context);
        File dir = getVaultDir(context);
        for (VaultEntry e : list) {
            if (e.lessonId.equals(lessonId) && e.fileName != null) {
                //noinspection ResultOfMethodCallIgnored
                new File(dir, e.fileName).delete();
            }
        }
        list.removeIf(e -> e.lessonId.equals(lessonId));
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
                .edit()
                .putString(KEY_ENTRIES, GSON.toJson(list))
                .apply();
    }

    public static long getTotalVaultBytes(Context context) {
        long total = 0;
        for (VaultEntry e : listEntries(context)) {
            total += e.fileSizeBytes;
        }
        return total;
    }

    public interface ProgressCallback {
        void onProgress(int percent);
        void onSuccess(VaultEntry entry);
        void onError(String message);
    }

    public static boolean isDownloaded(Context context, String lessonId) {
        if (lessonId == null || lessonId.isEmpty()) return false;
        for (VaultEntry e : listEntries(context)) {
            if (lessonId.equals(e.lessonId)) {
                return true;
            }
        }
        return false;
    }

    public static File encryptStreamToVault(
            Context context,
            String lessonId,
            InputStream in,
            long totalBytes,
            ProgressCallback cb
    ) throws Exception {
        File out = new File(getVaultDir(context), "lx_" + lessonId + ".enc");
        File tmpEnc = new File(getVaultDir(context), "lx_" + lessonId + ".enc.part");
        SecretKey key = DeviceCrypto.getVaultAesKey();
        Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
        cipher.init(Cipher.ENCRYPT_MODE, key);
        byte[] iv = cipher.getIV();

        long written = 0;
        int lastPercent = -1;
        try (FileOutputStream fos = new FileOutputStream(tmpEnc)) {
            fos.write(iv.length);
            fos.write(iv);
            try (CipherOutputStream cos = new CipherOutputStream(fos, cipher)) {
                byte[] buf = new byte[16384];
                int n;
                while ((n = in.read(buf)) != -1) {
                    cos.write(buf, 0, n);
                    written += n;
                    if (cb != null && totalBytes > 0) {
                        int pct = (int) Math.min(99, (written * 100L) / totalBytes);
                        if (pct != lastPercent) {
                            lastPercent = pct;
                            final int reportPct = pct;
                            ApiClient.runMain(() -> cb.onProgress(reportPct));
                        }
                    }
                }
            }
        } catch (Exception e) {
            //noinspection ResultOfMethodCallIgnored
            tmpEnc.delete();
            throw e;
        }

        if (out.exists()) {
            //noinspection ResultOfMethodCallIgnored
            out.delete();
        }
        if (!tmpEnc.renameTo(out)) {
            throw new IllegalStateException("Failed to finalize encrypted offline video");
        }
        return out;
    }

    public static void downloadLessonEncrypted(
            Context context,
            String lessonId,
            String fallbackTitle,
            ProgressCallback cb
    ) {
        Context appCtx = context.getApplicationContext();
        Map<String, Object> body = new HashMap<>();
        try {
            body.put("deviceId", "apk-" + DeviceCrypto.getDeviceKeyHash().substring(0, 24));
        } catch (Exception e) {
            body.put("deviceId", "android-native");
        }

        ApiClient.post(
                "/video/lessons/" + lessonId + "/native-download",
                body,
                Models.NativeDownloadResponse.class,
                new ApiClient.Callback<Models.NativeDownloadResponse>() {
                    @Override
                    public void onSuccess(Models.NativeDownloadResponse resp) {
                        if (resp == null || resp.downloadUrl == null || resp.downloadUrl.isEmpty()) {
                            if (cb != null) cb.onError("Download link is not available for this lesson.");
                            return;
                        }
                        ApiClient.runBackground(() -> {
                            try {
                                String targetUrl = ApiClient.resolveUrl(resp.downloadUrl);
                                OkHttpClient dlClient = new OkHttpClient.Builder()
                                        .connectTimeout(20, java.util.concurrent.TimeUnit.SECONDS)
                                        .readTimeout(120, java.util.concurrent.TimeUnit.SECONDS)
                                        .followRedirects(true)
                                        .build();
                                Request req = new Request.Builder()
                                        .url(targetUrl)
                                        .get()
                                        .build();
                                try (Response httpResp = dlClient.newCall(req).execute()) {
                                    if (!httpResp.isSuccessful() || httpResp.body() == null) {
                                        ApiClient.runMain(() -> {
                                            if (cb != null) cb.onError("Download failed (HTTP " + httpResp.code() + ")");
                                        });
                                        return;
                                    }
                                    ResponseBody rb = httpResp.body();
                                    long total = rb.contentLength();
                                    if (total <= 0 && resp.fileSizeBytes > 0) {
                                        total = resp.fileSizeBytes;
                                    }
                                    File encFile = encryptStreamToVault(
                                            appCtx,
                                            lessonId,
                                            rb.byteStream(),
                                            total,
                                            cb
                                    );
                                    VaultEntry entry = new VaultEntry();
                                    entry.lessonId = lessonId;
                                    entry.lessonTitle = resp.lessonTitle != null && !resp.lessonTitle.isEmpty()
                                            ? resp.lessonTitle
                                            : (fallbackTitle != null ? fallbackTitle : "Lesson");
                                    entry.courseTitle = resp.courseTitle != null ? resp.courseTitle : "Learnix";
                                    entry.courseSlug = resp.courseSlug != null ? resp.courseSlug : "";
                                    entry.fileName = encFile.getName();
                                    entry.fileSizeBytes = encFile.length();
                                    entry.savedAtMs = System.currentTimeMillis();
                                    entry.expiresAtMs = resp.expiresAtMs > 0
                                            ? resp.expiresAtMs
                                            : (System.currentTimeMillis() + 30L * 24 * 60 * 60 * 1000);
                                    saveEntryMeta(appCtx, entry);
                                    ApiClient.runMain(() -> {
                                        if (cb != null) {
                                            cb.onProgress(100);
                                            cb.onSuccess(entry);
                                        }
                                    });
                                }
                            } catch (Exception e) {
                                String msg = e.getMessage() != null ? e.getMessage() : "Download failed";
                                ApiClient.runMain(() -> {
                                    if (cb != null) cb.onError(msg);
                                });
                            }
                        });
                    }

                    @Override
                    public void onError(String message, int statusCode) {
                        if (cb != null) cb.onError(message != null ? message : "Unable to start download");
                    }
                }
        );
    }

    public static File encryptBytesToVault(Context context, String lessonId, byte[] plaintext) throws Exception {
        File out = new File(getVaultDir(context), "lx_" + lessonId + ".enc");
        SecretKey key = DeviceCrypto.getVaultAesKey();
        Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
        cipher.init(Cipher.ENCRYPT_MODE, key);
        byte[] iv = cipher.getIV();

        try (FileOutputStream fos = new FileOutputStream(out)) {
            fos.write(iv.length);
            fos.write(iv);
            try (CipherOutputStream cos = new CipherOutputStream(fos, cipher)) {
                cos.write(plaintext);
            }
        }
        return out;
    }

    public static File decryptToTempCache(Context context, VaultEntry entry) throws Exception {
        File encFile = new File(getVaultDir(context), entry.fileName);
        File tmpOut = new File(context.getCacheDir(), "lx_play_" + entry.lessonId + ".tmp");
        SecretKey key = DeviceCrypto.getVaultAesKey();

        try (FileInputStream fis = new FileInputStream(encFile)) {
            int ivLen = fis.read();
            if (ivLen <= 0 || ivLen > 32) throw new IllegalStateException("Corrupted vault header");
            byte[] iv = new byte[ivLen];
            int read = fis.read(iv);
            if (read != ivLen) throw new IllegalStateException("Corrupted vault IV");

            Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.DECRYPT_MODE, key, new GCMParameterSpec(128, iv));

            try (CipherInputStream cis = new CipherInputStream(fis, cipher);
                 FileOutputStream fos = new FileOutputStream(tmpOut)) {
                byte[] buf = new byte[8192];
                int n;
                while ((n = cis.read(buf)) != -1) {
                    fos.write(buf, 0, n);
                }
            }
        }
        return tmpOut;
    }
}
