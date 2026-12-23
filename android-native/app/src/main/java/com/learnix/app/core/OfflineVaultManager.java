package com.learnix.app.core;

import android.content.Context;
import android.content.SharedPreferences;

import com.google.gson.Gson;
import com.google.gson.reflect.TypeToken;
import com.learnix.app.data.Models;

import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.lang.reflect.Type;
import java.net.URI;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;

import javax.crypto.Cipher;
import javax.crypto.CipherInputStream;
import javax.crypto.CipherOutputStream;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;
import javax.crypto.spec.IvParameterSpec;
import javax.crypto.spec.SecretKeySpec;

import okhttp3.OkHttpClient;
import okhttp3.Request;
import okhttp3.Response;
import okhttp3.ResponseBody;

/**
 * Android-only hardware-verified encrypted Offline Vault.
 * Stores lessons encrypted with Android KeyStore AES-256-GCM inside app-private storage
 * (Context.getFilesDir()/learnix_vault). Never writes plaintext MP4/TS to public Downloads.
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
        public String thumbnailUrl;
        public String qualityLabel;
        public int durationSec;
        public String fileName;
        public long fileSizeBytes;
        public long savedAtMs;
        public long expiresAtMs;
    }

    public interface ProgressCallback {
        void onProgress(int percent);
        void onSuccess(VaultEntry entry);
        void onError(String message);
    }

    public interface StreamBytesCallback {
        void onProgress(long downloadedBytes, long totalBytes, int percent);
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

    public static synchronized List<VaultEntry> listEntries(Context context) {
        SharedPreferences prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        String raw = prefs.getString(KEY_ENTRIES, "[]");
        Type t = new TypeToken<List<VaultEntry>>() {}.getType();
        List<VaultEntry> list = GSON.fromJson(raw, t);
        if (list == null) return new ArrayList<>();
        File dir = getVaultDir(context);
        List<VaultEntry> valid = new ArrayList<>();
        for (VaultEntry e : list) {
            if (e != null && e.fileName != null && new File(dir, e.fileName).exists()) {
                valid.add(e);
            }
        }
        return valid;
    }

    public static synchronized VaultEntry getEntry(Context context, String lessonId) {
        if (lessonId == null || lessonId.isEmpty()) return null;
        for (VaultEntry e : listEntries(context)) {
            if (lessonId.equals(e.lessonId)) {
                return e;
            }
        }
        return null;
    }

    public static synchronized void saveEntryMeta(Context context, VaultEntry entry) {
        List<VaultEntry> list = listEntries(context);
        list.removeIf(e -> e.lessonId != null && e.lessonId.equals(entry.lessonId));
        list.add(0, entry);
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
                .edit()
                .putString(KEY_ENTRIES, GSON.toJson(list))
                .apply();
    }

    public static synchronized void deleteEntry(Context context, String lessonId) {
        List<VaultEntry> list = listEntries(context);
        File dir = getVaultDir(context);
        for (VaultEntry e : list) {
            if (lessonId.equals(e.lessonId) && e.fileName != null) {
                //noinspection ResultOfMethodCallIgnored
                new File(dir, e.fileName).delete();
            }
        }
        File strayPart = new File(dir, "lx_" + lessonId + ".enc.part");
        if (strayPart.exists()) {
            //noinspection ResultOfMethodCallIgnored
            strayPart.delete();
        }
        list.removeIf(e -> lessonId.equals(e.lessonId));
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

    public static boolean isDownloaded(Context context, String lessonId) {
        return getEntry(context, lessonId) != null;
    }

    public static File encryptStreamToVault(
            Context context,
            String lessonId,
            InputStream in,
            long totalBytes,
            AtomicBoolean cancelFlag,
            StreamBytesCallback cb
    ) throws Exception {
        File out = new File(getVaultDir(context), "lx_" + lessonId + ".enc");
        File tmpEnc = new File(getVaultDir(context), "lx_" + lessonId + ".enc.part");
        SecretKey key = DeviceCrypto.getVaultAesKey();
        Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
        cipher.init(Cipher.ENCRYPT_MODE, key);
        byte[] iv = cipher.getIV();

        long written = 0;
        long lastNotifyMs = 0;
        int lastPercent = -1;
        try (FileOutputStream fos = new FileOutputStream(tmpEnc)) {
            fos.write(iv.length);
            fos.write(iv);
            try (CipherOutputStream cos = new CipherOutputStream(fos, cipher)) {
                byte[] buf = new byte[32768];
                int n;
                while ((n = in.read(buf)) != -1) {
                    if (cancelFlag != null && cancelFlag.get()) {
                        throw new InterruptedException("Download cancelled");
                    }
                    cos.write(buf, 0, n);
                    written += n;
                    if (cb != null) {
                        int pct = totalBytes > 0
                                ? (int) Math.min(99, (written * 100L) / totalBytes)
                                : (int) Math.min(95, written / (512L * 1024L));
                        long now = System.currentTimeMillis();
                        if (pct != lastPercent || (now - lastNotifyMs) >= 300L) {
                            lastPercent = pct;
                            lastNotifyMs = now;
                            cb.onProgress(written, totalBytes, Math.max(1, pct));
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

    private static final class HlsVariant {
        final int height;
        final long bandwidth;
        final String url;

        HlsVariant(int height, long bandwidth, String url) {
            this.height = height;
            this.bandwidth = bandwidth;
            this.url = url;
        }
    }

    private static final class HlsSegment {
        final String url;
        final String keyUrl;
        final byte[] explicitIv;
        final int sequence;

        HlsSegment(String url, String keyUrl, byte[] explicitIv, int sequence) {
            this.url = url;
            this.keyUrl = keyUrl;
            this.explicitIv = explicitIv;
            this.sequence = sequence;
        }
    }

    private static String resolveRelativeUrl(String baseUrl, String ref) {
        if (ref == null || ref.isEmpty()) return baseUrl;
        if (ref.startsWith("http://") || ref.startsWith("https://")) return ref;
        if (ref.startsWith("/")) {
            return ApiClient.resolveUrl(ref);
        }
        try {
            URI base = URI.create(baseUrl);
            return base.resolve(ref).toString();
        } catch (Exception e) {
            int slash = baseUrl.lastIndexOf('/');
            if (slash > 8) {
                return baseUrl.substring(0, slash + 1) + ref;
            }
            return ref;
        }
    }

    private static int parseTargetHeight(String qualityLabel) {
        if (qualityLabel == null) return 720;
        String digits = qualityLabel.replaceAll("[^0-9]", "");
        if (digits.isEmpty()) return 720;
        try {
            int h = Integer.parseInt(digits);
            return h > 0 ? h : 720;
        } catch (Exception e) {
            return 720;
        }
    }

    private static String fetchTextSync(OkHttpClient client, String url) throws Exception {
        Request req = new Request.Builder().url(url).get().build();
        try (Response resp = client.newCall(req).execute()) {
            if (!resp.isSuccessful() || resp.body() == null) {
                throw new IllegalStateException("Playlist download failed (HTTP " + resp.code() + ")");
            }
            return resp.body().string();
        }
    }

    private static byte[] fetchBytesSync(OkHttpClient client, String url) throws Exception {
        Request req = new Request.Builder().url(url).get().build();
        try (Response resp = client.newCall(req).execute()) {
            if (!resp.isSuccessful() || resp.body() == null) {
                throw new IllegalStateException("Segment download failed (HTTP " + resp.code() + ")");
            }
            return resp.body().bytes();
        }
    }

    private static byte[] parseHexIv(String hexRaw) {
        String clean = hexRaw.trim();
        if (clean.startsWith("0x") || clean.startsWith("0X")) {
            clean = clean.substring(2);
        }
        if (clean.length() != 32) return null;
        byte[] out = new byte[16];
        for (int i = 0; i < 16; i++) {
            int hi = Character.digit(clean.charAt(i * 2), 16);
            int lo = Character.digit(clean.charAt(i * 2 + 1), 16);
            if (hi < 0 || lo < 0) return null;
            out[i] = (byte) ((hi << 4) + lo);
        }
        return out;
    }

    /**
     * Downloads an HLS (.m3u8) stream at the requested quality rendition (e.g. 1080p/720p/480p/360p)
     * and encrypts the contiguous media stream into a single AES-256-GCM vault container.
     */
    public static File encryptHlsToVault(
            Context context,
            OkHttpClient httpClient,
            String lessonId,
            String masterOrMediaUrl,
            String qualityLabel,
            long estimatedTotalBytes,
            AtomicBoolean cancelFlag,
            StreamBytesCallback cb
    ) throws Exception {
        String playlistText = fetchTextSync(httpClient, masterOrMediaUrl);
        String mediaPlaylistUrl = masterOrMediaUrl;

        // If master playlist, pick rendition closest to selected quality height
        if (playlistText.contains("#EXT-X-STREAM-INF")) {
            int targetHeight = parseTargetHeight(qualityLabel);
            List<HlsVariant> variants = new ArrayList<>();
            String[] lines = playlistText.split("\\r?\\n");
            for (int i = 0; i < lines.length; i++) {
                String line = lines[i].trim();
                if (line.startsWith("#EXT-X-STREAM-INF:")) {
                    int height = 0;
                    long bw = 0;
                    int resIdx = line.indexOf("RESOLUTION=");
                    if (resIdx >= 0) {
                        String sub = line.substring(resIdx + 11);
                        int comma = sub.indexOf(',');
                        String resPart = (comma >= 0 ? sub.substring(0, comma) : sub).trim();
                        int xIdx = resPart.toLowerCase().indexOf('x');
                        if (xIdx > 0) {
                            try {
                                height = Integer.parseInt(resPart.substring(xIdx + 1).replaceAll("[^0-9]", ""));
                            } catch (Exception ignored) {}
                        }
                    }
                    int bwIdx = line.indexOf("BANDWIDTH=");
                    if (bwIdx >= 0) {
                        String sub = line.substring(bwIdx + 10);
                        int comma = sub.indexOf(',');
                        String bwPart = (comma >= 0 ? sub.substring(0, comma) : sub).trim();
                        try {
                            bw = Long.parseLong(bwPart.replaceAll("[^0-9]", ""));
                        } catch (Exception ignored) {}
                    }
                    // Next non-empty non-comment line is the variant URI
                    for (int j = i + 1; j < lines.length; j++) {
                        String next = lines[j].trim();
                        if (next.isEmpty()) continue;
                        if (!next.startsWith("#")) {
                            variants.add(new HlsVariant(height, bw, resolveRelativeUrl(masterOrMediaUrl, next)));
                        }
                        i = j;
                        break;
                    }
                }
            }

            if (!variants.isEmpty()) {
                HlsVariant best = variants.get(0);
                int bestDiff = Integer.MAX_VALUE;
                for (HlsVariant v : variants) {
                    int h = v.height > 0 ? v.height : 720;
                    int diff = Math.abs(h - targetHeight);
                    if (diff < bestDiff || (diff == bestDiff && v.bandwidth > best.bandwidth)) {
                        bestDiff = diff;
                        best = v;
                    }
                }
                mediaPlaylistUrl = best.url;
                playlistText = fetchTextSync(httpClient, mediaPlaylistUrl);
            }
        }

        // Parse media playlist init map, AES-128 keys, and media segments
        String initMapUrl = null;
        String currentKeyUrl = null;
        byte[] currentKeyIv = null;
        int mediaSequence = 0;
        List<HlsSegment> segments = new ArrayList<>();

        String[] mLines = playlistText.split("\\r?\\n");
        for (String rawLine : mLines) {
            String line = rawLine.trim();
            if (line.isEmpty()) continue;
            if (line.startsWith("#EXT-X-MEDIA-SEQUENCE:")) {
                try {
                    mediaSequence = Integer.parseInt(line.substring(22).trim());
                } catch (Exception ignored) {}
            } else if (line.startsWith("#EXT-X-MAP:")) {
                int uriIdx = line.indexOf("URI=\"");
                if (uriIdx >= 0) {
                    int endQ = line.indexOf('"', uriIdx + 5);
                    if (endQ > uriIdx + 5) {
                        initMapUrl = resolveRelativeUrl(mediaPlaylistUrl, line.substring(uriIdx + 5, endQ));
                    }
                }
            } else if (line.startsWith("#EXT-X-KEY:")) {
                if (line.contains("METHOD=NONE")) {
                    currentKeyUrl = null;
                    currentKeyIv = null;
                } else if (line.contains("METHOD=AES-128")) {
                    int uriIdx = line.indexOf("URI=\"");
                    if (uriIdx >= 0) {
                        int endQ = line.indexOf('"', uriIdx + 5);
                        if (endQ > uriIdx + 5) {
                            currentKeyUrl = resolveRelativeUrl(mediaPlaylistUrl, line.substring(uriIdx + 5, endQ));
                        }
                    }
                    int ivIdx = line.indexOf("IV=");
                    if (ivIdx >= 0) {
                        String sub = line.substring(ivIdx + 3);
                        int comma = sub.indexOf(',');
                        currentKeyIv = parseHexIv(comma >= 0 ? sub.substring(0, comma) : sub);
                    } else {
                        currentKeyIv = null;
                    }
                }
            } else if (!line.startsWith("#")) {
                segments.add(new HlsSegment(
                        resolveRelativeUrl(mediaPlaylistUrl, line),
                        currentKeyUrl,
                        currentKeyIv,
                        mediaSequence + segments.size()
                ));
            }
        }

        if (segments.isEmpty()) {
            throw new IllegalStateException("No downloadable video segments found in stream");
        }

        File out = new File(getVaultDir(context), "lx_" + lessonId + ".enc");
        File tmpEnc = new File(getVaultDir(context), "lx_" + lessonId + ".enc.part");
        SecretKey vaultKey = DeviceCrypto.getVaultAesKey();
        Cipher vaultCipher = Cipher.getInstance("AES/GCM/NoPadding");
        vaultCipher.init(Cipher.ENCRYPT_MODE, vaultKey);
        byte[] vaultIv = vaultCipher.getIV();

        Map<String, byte[]> keyCache = new HashMap<>();
        long writtenBytes = 0;

        try (FileOutputStream fos = new FileOutputStream(tmpEnc)) {
            fos.write(vaultIv.length);
            fos.write(vaultIv);
            try (CipherOutputStream cos = new CipherOutputStream(fos, vaultCipher)) {
                if (initMapUrl != null) {
                    if (cancelFlag != null && cancelFlag.get()) throw new InterruptedException("Download cancelled");
                    byte[] initBytes = fetchBytesSync(httpClient, initMapUrl);
                    cos.write(initBytes);
                    writtenBytes += initBytes.length;
                }

                int totalSegs = segments.size();
                for (int idx = 0; idx < totalSegs; idx++) {
                    if (cancelFlag != null && cancelFlag.get()) {
                        throw new InterruptedException("Download cancelled");
                    }
                    HlsSegment seg = segments.get(idx);
                    byte[] segBytes = fetchBytesSync(httpClient, seg.url);

                    if (seg.keyUrl != null) {
                        byte[] aesKeyBytes = keyCache.get(seg.keyUrl);
                        if (aesKeyBytes == null) {
                            aesKeyBytes = fetchBytesSync(httpClient, seg.keyUrl);
                            keyCache.put(seg.keyUrl, aesKeyBytes);
                        }
                        if (aesKeyBytes != null && aesKeyBytes.length == 16) {
                            byte[] segIv = seg.explicitIv;
                            if (segIv == null) {
                                segIv = new byte[16];
                                int seq = seg.sequence;
                                segIv[12] = (byte) ((seq >>> 24) & 0xFF);
                                segIv[13] = (byte) ((seq >>> 16) & 0xFF);
                                segIv[14] = (byte) ((seq >>> 8) & 0xFF);
                                segIv[15] = (byte) (seq & 0xFF);
                            }
                            Cipher hlsDec = Cipher.getInstance("AES/CBC/PKCS5Padding");
                            hlsDec.init(Cipher.DECRYPT_MODE, new SecretKeySpec(aesKeyBytes, "AES"), new IvParameterSpec(segIv));
                            segBytes = hlsDec.doFinal(segBytes);
                        }
                    }

                    cos.write(segBytes);
                    writtenBytes += segBytes.length;

                    if (cb != null) {
                        int pct = Math.min(99, Math.max(1, ((idx + 1) * 100) / totalSegs));
                        long dynamicEstTotal = totalSegs > 0
                                ? Math.max(writtenBytes, (writtenBytes * totalSegs) / (idx + 1))
                                : Math.max(writtenBytes, estimatedTotalBytes);
                        cb.onProgress(writtenBytes, dynamicEstTotal, pct);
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
            throw new IllegalStateException("Failed to finalize encrypted offline stream");
        }
        return out;
    }

    /**
     * Convenience wrapper that delegates directly to the resilient Foreground OfflineDownloadService
     * so downloads continue even when screen is off or app is minimized.
     */
    public static void downloadLessonEncrypted(
            Context context,
            String lessonId,
            String fallbackTitle,
            ProgressCallback cb
    ) {
        OfflineDownloadService.enqueueDownload(context, lessonId, fallbackTitle, null, "720p", 0L);
        if (cb != null) {
            cb.onProgress(1);
        }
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
                byte[] buf = new byte[16384];
                int n;
                while ((n = cis.read(buf)) != -1) {
                    fos.write(buf, 0, n);
                }
            }
        }
        return tmpOut;
    }
}
