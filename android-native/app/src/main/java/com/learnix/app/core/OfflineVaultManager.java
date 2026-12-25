package com.learnix.app.core;

import android.content.Context;
import android.content.SharedPreferences;

import com.google.gson.Gson;
import com.google.gson.reflect.TypeToken;

import java.io.ByteArrayOutputStream;
import java.io.DataInputStream;
import java.io.DataOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.lang.reflect.Type;
import java.net.URI;
import java.security.SecureRandom;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;

import javax.crypto.Cipher;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;
import javax.crypto.spec.IvParameterSpec;
import javax.crypto.spec.SecretKeySpec;

import okhttp3.OkHttpClient;
import okhttp3.Request;
import okhttp3.Response;

/**
 * Android-only hardware-verified encrypted Offline Vault (LXV2 Envelope Format).
 *
 * Security & Reliability Architecture:
 * - Per-file random 256-bit DEK is wrapped with Android Hardware KeyStore AES-256-GCM (TEE/StrongBox bound).
 * - Video stream payload is encrypted/decrypted with fast streaming AES-256-CTR using explicit
 *   cipher.update()/doFinal() buffers (avoiding Android KeyStore CipherInputStream/CipherOutputStream
 *   IPC truncation & GCM tag stream bugs on large multi-MB videos).
 * - Automatically downloads and persists lesson thumbnails inside app-private vault storage so
 *   YouTube-style thumbnails render even completely offline in Airplane Mode.
 * - Sniffs container magic bytes (.mp4, .ts, .mkv) during playback decryption so Media3 ExoPlayer
 *   always selects the exact extractor.
 */
public final class OfflineVaultManager {
    private static final String PREFS = "learnix_offline_vault_index";
    private static final String KEY_ENTRIES = "entries";
    private static final byte[] MAGIC_LXV2 = new byte[]{'L', 'X', 'V', '2'};
    private static final Gson GSON = new Gson();
    private static final SecureRandom RNG = new SecureRandom();
    private static final ConcurrentHashMap<String, Lxv2PlaybackMeta> LXV2_META_CACHE =
            new ConcurrentHashMap<>();

    public static final class Lxv2PlaybackMeta {
        public final SecretKeySpec dekKeySpec;
        public final byte[] ctrIv;
        public final long payloadOffset;
        public final long plaintextLength;
        public final String containerExt;
        public final String mimeType;

        Lxv2PlaybackMeta(
                SecretKeySpec dekKeySpec,
                byte[] ctrIv,
                long payloadOffset,
                long plaintextLength,
                String containerExt,
                String mimeType
        ) {
            this.dekKeySpec = dekKeySpec;
            this.ctrIv = ctrIv;
            this.payloadOffset = payloadOffset;
            this.plaintextLength = plaintextLength;
            this.containerExt = containerExt;
            this.mimeType = mimeType;
        }
    }

    public static class VaultEntry {
        public String lessonId;
        public String lessonTitle;
        public String courseTitle;
        public String courseSlug;
        public String thumbnailUrl;
        public String thumbFileName;
        public String containerExt;
        public String qualityLabel;
        public int durationSec;
        public String fileName;
        public long fileSizeBytes;
        public long savedAtMs;
        public long expiresAtMs;
        public long trialExpiresAtMs;
        public boolean adsEnabled;
        public int paidPriceCents;
    }

    public interface ProgressCallback {
        void onProgress(int percent);
        void onSuccess(VaultEntry entry);
        void onError(String message);
    }

    public interface StreamBytesCallback {
        void onProgress(long downloadedBytes, long totalBytes, int percent);
    }

    private static final class EnvelopeCipherSession {
        final byte[] gcmIv;
        final byte[] wrappedDek;
        final byte[] ctrIv;
        final Cipher streamCipher;

        EnvelopeCipherSession(byte[] gcmIv, byte[] wrappedDek, byte[] ctrIv, Cipher streamCipher) {
            this.gcmIv = gcmIv;
            this.wrappedDek = wrappedDek;
            this.ctrIv = ctrIv;
            this.streamCipher = streamCipher;
        }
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

    public static File getThumbnailFile(Context context, VaultEntry entry) {
        if (context == null || entry == null) return null;
        File dir = getVaultDir(context);
        if (entry.thumbFileName != null && !entry.thumbFileName.isEmpty()) {
            File f = new File(dir, entry.thumbFileName);
            if (f.exists() && f.length() > 64) {
                return f;
            }
        }
        if (entry.lessonId != null && !entry.lessonId.isEmpty()) {
            File fallback = new File(dir, "thumb_" + sanitizeId(entry.lessonId) + ".img");
            if (fallback.exists() && fallback.length() > 64) {
                return fallback;
            }
        }
        return null;
    }

    private static String sanitizeId(String id) {
        if (id == null) return "unknown";
        return id.replaceAll("[^a-zA-Z0-9._-]", "_");
    }

    /**
     * Downloads the lesson/course thumbnail image into private vault storage so it renders
     * instantaneously in YouTube Downloads style even when the phone has zero internet connection.
     */
    public static String downloadThumbnailToVault(Context context, String lessonId, String rawThumbUrl) {
        if (context == null || lessonId == null || rawThumbUrl == null || rawThumbUrl.trim().isEmpty()) {
            return null;
        }
        String resolvedUrl = ApiClient.resolveUrl(rawThumbUrl.trim());
        if (resolvedUrl.isEmpty()) return null;

        String fileName = "thumb_" + sanitizeId(lessonId) + ".img";
        File out = new File(getVaultDir(context), fileName);
        File tmp = new File(getVaultDir(context), fileName + ".part");

        boolean isOrigin = resolvedUrl.startsWith(ApiClient.getOriginUrl());
        OkHttpClient http = isOrigin
                ? ApiClient.getOkHttpClient()
                : new OkHttpClient.Builder()
                    .connectTimeout(15, TimeUnit.SECONDS)
                    .readTimeout(20, TimeUnit.SECONDS)
                    .followRedirects(true)
                    .build();

        Request req = new Request.Builder().url(resolvedUrl).get().build();
        try (Response resp = http.newCall(req).execute()) {
            if (!resp.isSuccessful() || resp.body() == null) {
                return out.exists() && out.length() > 64 ? fileName : null;
            }
            try (InputStream in = resp.body().byteStream();
                 FileOutputStream fos = new FileOutputStream(tmp)) {
                byte[] buf = new byte[16384];
                long total = 0;
                int n;
                while ((n = in.read(buf)) != -1) {
                    total += n;
                    if (total > 8L * 1024L * 1024L) break; // 8 MB safety cap for thumbnails
                    fos.write(buf, 0, n);
                }
                fos.flush();
            }
            if (tmp.length() > 64) {
                if (out.exists()) {
                    //noinspection ResultOfMethodCallIgnored
                    out.delete();
                }
                if (tmp.renameTo(out)) {
                    return fileName;
                }
            }
        } catch (Exception ignored) {
        }
        if (tmp.exists()) {
            //noinspection ResultOfMethodCallIgnored
            tmp.delete();
        }
        return out.exists() && out.length() > 64 ? fileName : null;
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
            if (e != null && e.fileName != null) {
                File f = new File(dir, e.fileName);
                if (f.exists() && f.length() > 128) {
                    valid.add(e);
                }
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

    /**
     * Marks all downloaded lessons belonging to a course as Ad-Free immediately after TK purchase/upgrade.
     */
    public static synchronized void markCourseAdFree(Context context, String courseSlug) {
        if (context == null || courseSlug == null || courseSlug.isEmpty()) return;
        List<VaultEntry> list = listEntries(context);
        boolean changed = false;
        for (VaultEntry e : list) {
            if (courseSlug.equalsIgnoreCase(e.courseSlug) && (e.adsEnabled || e.trialExpiresAtMs > 0)) {
                e.adsEnabled = false;
                e.trialExpiresAtMs = 0L;
                changed = true;
            }
        }
        if (changed) {
            context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
                    .edit()
                    .putString(KEY_ENTRIES, GSON.toJson(list))
                    .apply();
        }
    }

    public static synchronized void deleteEntry(Context context, String lessonId) {
        List<VaultEntry> list = listEntries(context);
        File dir = getVaultDir(context);
        for (VaultEntry e : list) {
            if (lessonId.equals(e.lessonId)) {
                if (e.fileName != null) {
                    //noinspection ResultOfMethodCallIgnored
                    new File(dir, e.fileName).delete();
                }
                if (e.thumbFileName != null) {
                    //noinspection ResultOfMethodCallIgnored
                    new File(dir, e.thumbFileName).delete();
                }
            }
        }
        File strayThumb = new File(dir, "thumb_" + sanitizeId(lessonId) + ".img");
        if (strayThumb.exists()) {
            //noinspection ResultOfMethodCallIgnored
            strayThumb.delete();
        }
        File strayPart = new File(dir, "lx_" + sanitizeId(lessonId) + ".enc.part");
        if (strayPart.exists()) {
            //noinspection ResultOfMethodCallIgnored
            strayPart.delete();
        }
        cleanupCachedPlaybackFiles(context, lessonId);

        list.removeIf(e -> lessonId.equals(e.lessonId));
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
                .edit()
                .putString(KEY_ENTRIES, GSON.toJson(list))
                .apply();
    }

    private static void cleanupCachedPlaybackFiles(Context context, String lessonId) {
        File cacheDir = context.getCacheDir();
        if (cacheDir == null || lessonId == null) return;
        String prefix = "lx_play_" + sanitizeId(lessonId);
        File[] files = cacheDir.listFiles();
        if (files == null) return;
        for (File f : files) {
            if (f.getName().startsWith(prefix)) {
                //noinspection ResultOfMethodCallIgnored
                f.delete();
            }
        }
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

    private static EnvelopeCipherSession createEnvelopeEncryptionSession() throws Exception {
        byte[] dek = new byte[32];
        byte[] ctrIv = new byte[16];
        RNG.nextBytes(dek);
        RNG.nextBytes(ctrIv);

        SecretKey hardwareMasterKey = DeviceCrypto.getVaultAesKey();
        Cipher wrapCipher = Cipher.getInstance("AES/GCM/NoPadding");
        wrapCipher.init(Cipher.ENCRYPT_MODE, hardwareMasterKey);
        byte[] gcmIv = wrapCipher.getIV();
        byte[] wrappedDek = wrapCipher.doFinal(dek);

        Cipher streamCipher = Cipher.getInstance("AES/CTR/NoPadding");
        streamCipher.init(Cipher.ENCRYPT_MODE, new SecretKeySpec(dek, "AES"), new IvParameterSpec(ctrIv));
        return new EnvelopeCipherSession(gcmIv, wrappedDek, ctrIv, streamCipher);
    }

    private static void writeEnvelopeHeader(DataOutputStream dos, EnvelopeCipherSession session) throws Exception {
        dos.write(MAGIC_LXV2);
        dos.writeByte(session.gcmIv.length);
        dos.write(session.gcmIv);
        dos.writeShort(session.wrappedDek.length);
        dos.write(session.wrappedDek);
        dos.writeByte(session.ctrIv.length);
        dos.write(session.ctrIv);
    }

    public static File encryptStreamToVault(
            Context context,
            String lessonId,
            InputStream in,
            long totalBytes,
            AtomicBoolean cancelFlag,
            StreamBytesCallback cb
    ) throws Exception {
        String safeId = sanitizeId(lessonId);
        File out = new File(getVaultDir(context), "lx_" + safeId + ".enc");
        File tmpEnc = new File(getVaultDir(context), "lx_" + safeId + ".enc.part");
        EnvelopeCipherSession session = createEnvelopeEncryptionSession();

        long written = 0;
        long lastNotifyMs = 0;
        int lastPercent = -1;
        try (FileOutputStream fos = new FileOutputStream(tmpEnc);
             DataOutputStream dos = new DataOutputStream(fos)) {
            writeEnvelopeHeader(dos, session);

            byte[] buf = new byte[65536];
            int n;
            while ((n = in.read(buf)) != -1) {
                if (cancelFlag != null && cancelFlag.get()) {
                    throw new InterruptedException("Download cancelled");
                }
                if (n > 0) {
                    byte[] encChunk = session.streamCipher.update(buf, 0, n);
                    if (encChunk != null && encChunk.length > 0) {
                        dos.write(encChunk);
                    }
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
            byte[] tail = session.streamCipher.doFinal();
            if (tail != null && tail.length > 0) {
                dos.write(tail);
            }
            dos.flush();
        } catch (Exception e) {
            //noinspection ResultOfMethodCallIgnored
            tmpEnc.delete();
            throw e;
        }

        if (written < 1024) {
            //noinspection ResultOfMethodCallIgnored
            tmpEnc.delete();
            throw new IllegalStateException("Downloaded video stream was empty or incomplete");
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
            int qMark = baseUrl.indexOf('?');
            String cleanBase = qMark > 0 ? baseUrl.substring(0, qMark) : baseUrl;
            int slash = cleanBase.lastIndexOf('/');
            if (slash > 8) {
                return cleanBase.substring(0, slash + 1) + ref;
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
     * and encrypts the contiguous media stream into a single LXV2 hardware-wrapped vault container.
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
                        int xIdx = resPart.toLowerCase(Locale.US).indexOf('x');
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

        String safeId = sanitizeId(lessonId);
        File out = new File(getVaultDir(context), "lx_" + safeId + ".enc");
        File tmpEnc = new File(getVaultDir(context), "lx_" + safeId + ".enc.part");
        EnvelopeCipherSession session = createEnvelopeEncryptionSession();

        Map<String, byte[]> keyCache = new HashMap<>();
        long writtenBytes = 0;

        try (FileOutputStream fos = new FileOutputStream(tmpEnc);
             DataOutputStream dos = new DataOutputStream(fos)) {
            writeEnvelopeHeader(dos, session);

            if (initMapUrl != null) {
                if (cancelFlag != null && cancelFlag.get()) throw new InterruptedException("Download cancelled");
                byte[] initBytes = fetchBytesSync(httpClient, initMapUrl);
                if (initBytes.length > 0) {
                    byte[] encInit = session.streamCipher.update(initBytes);
                    if (encInit != null && encInit.length > 0) {
                        dos.write(encInit);
                    }
                    writtenBytes += initBytes.length;
                }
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

                // Strip leading ID3 metadata tags on raw TS segments after segment 0 so concatenated TS parses cleanly
                if (initMapUrl == null && idx > 0 && segBytes.length > 10
                        && segBytes[0] == 'I' && segBytes[1] == 'D' && segBytes[2] == '3') {
                    int id3Size = ((segBytes[6] & 0x7F) << 21)
                            | ((segBytes[7] & 0x7F) << 14)
                            | ((segBytes[8] & 0x7F) << 7)
                            | (segBytes[9] & 0x7F);
                    int skip = 10 + id3Size;
                    if (skip > 0 && skip < segBytes.length && segBytes[skip] == 0x47) {
                        byte[] trimmed = new byte[segBytes.length - skip];
                        System.arraycopy(segBytes, skip, trimmed, 0, trimmed.length);
                        segBytes = trimmed;
                    }
                }

                if (segBytes.length > 0) {
                    byte[] encSeg = session.streamCipher.update(segBytes);
                    if (encSeg != null && encSeg.length > 0) {
                        dos.write(encSeg);
                    }
                    writtenBytes += segBytes.length;
                }

                if (cb != null) {
                    int pct = Math.min(99, Math.max(1, ((idx + 1) * 100) / totalSegs));
                    long dynamicEstTotal = totalSegs > 0
                            ? Math.max(writtenBytes, (writtenBytes * totalSegs) / (idx + 1))
                            : Math.max(writtenBytes, estimatedTotalBytes);
                    cb.onProgress(writtenBytes, dynamicEstTotal, pct);
                }
            }

            byte[] tail = session.streamCipher.doFinal();
            if (tail != null && tail.length > 0) {
                dos.write(tail);
            }
            dos.flush();
        } catch (Exception e) {
            //noinspection ResultOfMethodCallIgnored
            tmpEnc.delete();
            throw e;
        }

        if (writtenBytes < 1024) {
            //noinspection ResultOfMethodCallIgnored
            tmpEnc.delete();
            throw new IllegalStateException("Downloaded HLS stream was empty or incomplete");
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

    public static void downloadLessonEncrypted(
            Context context,
            String lessonId,
            String fallbackTitle,
            ProgressCallback cb
    ) {
        OfflineDownloadService.enqueueDownload(context, lessonId, fallbackTitle, null, null, 0, "720p", 0L);
        if (cb != null) {
            cb.onProgress(1);
        }
    }

    /**
     * Sniffs the container format from the first up-to-512 plaintext bytes so ExoPlayer gets
     * the exact file extension (.mp4, .ts, or .mkv).
     */
    private static String sniffContainerExtension(byte[] header, int len) {
        if (header == null || len < 12) return ".mp4";

        // 1. ISO BMFF / MP4 / CMAF fMP4: box type at bytes 4..7 is ftyp, styp, moov, moof, free, mdat
        String box = new String(header, 4, 4);
        if ("ftyp".equals(box) || "styp".equals(box) || "moov".equals(box)
                || "moof".equals(box) || "mdat".equals(box) || "free".equals(box)) {
            return ".mp4";
        }

        // 2. Matroska / WebM: 0x1A 0x45 0xDF 0xA3
        if ((header[0] & 0xFF) == 0x1A
                && (header[1] & 0xFF) == 0x45
                && (header[2] & 0xFF) == 0xDF
                && (header[3] & 0xFF) == 0xA3) {
            return ".mkv";
        }

        // 3. MPEG-TS: 0x47 sync byte repeating at +188 bytes (also handles leading ID3v2 header)
        for (int offset = 0; offset + 188 < len; offset++) {
            if ((header[offset] & 0xFF) == 0x47 && (header[offset + 188] & 0xFF) == 0x47) {
                return ".ts";
            }
        }
        if ((header[0] & 0xFF) == 0x47 || (header[0] == 'I' && header[1] == 'D' && header[2] == '3')) {
            return ".ts";
        }

        return ".mp4";
    }

    private static void readFullyOrThrow(InputStream in, byte[] target) throws Exception {
        int off = 0;
        while (off < target.length) {
            int r = in.read(target, off, target.length - off);
            if (r < 0) throw new IllegalStateException("Unexpected EOF reading encrypted vault header");
            off += r;
        }
    }

    /**
     * Fast-path O(1) header inspection & KeyStore DEK unwrap for LXV2 files (~2-4ms, cached in RAM).
     * Returns null only if the file is legacy LXV1 format (which falls back to decryptToTempCache).
     */
    public static Lxv2PlaybackMeta openLxv2PlaybackMeta(Context context, VaultEntry entry) throws Exception {
        if (entry == null || entry.fileName == null || entry.fileName.isEmpty()) {
            throw new IllegalArgumentException("Missing offline vault file reference");
        }
        File encFile = new File(getVaultDir(context), entry.fileName);
        if (!encFile.exists() || encFile.length() < 48) {
            throw new IllegalStateException("Offline video file is missing or incomplete");
        }

        String cacheKey = encFile.getAbsolutePath() + ":" + encFile.length() + ":" + encFile.lastModified();
        Lxv2PlaybackMeta cached = LXV2_META_CACHE.get(cacheKey);
        if (cached != null) {
            return cached;
        }

        try (FileInputStream fis = new FileInputStream(encFile);
             DataInputStream dis = new DataInputStream(fis)) {
            byte[] first4 = new byte[4];
            readFullyOrThrow(dis, first4);
            boolean isLxv2 = first4[0] == MAGIC_LXV2[0]
                    && first4[1] == MAGIC_LXV2[1]
                    && first4[2] == MAGIC_LXV2[2]
                    && first4[3] == MAGIC_LXV2[3];
            if (!isLxv2) {
                return null; // Legacy LXV1 file
            }

            int gcmIvLen = dis.readUnsignedByte();
            if (gcmIvLen <= 0 || gcmIvLen > 32) {
                throw new IllegalStateException("Invalid LXV2 GCM IV length");
            }
            byte[] gcmIv = new byte[gcmIvLen];
            readFullyOrThrow(dis, gcmIv);

            int wrappedLen = dis.readUnsignedShort();
            if (wrappedLen < 32 || wrappedLen > 256) {
                throw new IllegalStateException("Invalid LXV2 wrapped key length");
            }
            byte[] wrappedDek = new byte[wrappedLen];
            readFullyOrThrow(dis, wrappedDek);

            int ctrIvLen = dis.readUnsignedByte();
            if (ctrIvLen != 16) {
                throw new IllegalStateException("Invalid LXV2 CTR IV length");
            }
            byte[] ctrIv = new byte[16];
            readFullyOrThrow(dis, ctrIv);

            long headerSize = 4L + 1L + gcmIvLen + 2L + wrappedLen + 1L + 16L;
            long plaintextLen = encFile.length() - headerSize;
            if (plaintextLen < 512L) {
                throw new IllegalStateException("Offline video payload is empty");
            }

            SecretKey hardwareMasterKey = DeviceCrypto.getVaultAesKey();
            Cipher unwrapCipher = Cipher.getInstance("AES/GCM/NoPadding");
            unwrapCipher.init(Cipher.DECRYPT_MODE, hardwareMasterKey, new GCMParameterSpec(128, gcmIv));
            byte[] dek = unwrapCipher.doFinal(wrappedDek);
            SecretKeySpec dekSpec = new SecretKeySpec(dek, "AES");

            int sniffRead = (int) Math.min(512L, plaintextLen);
            byte[] encSniff = new byte[sniffRead];
            readFullyOrThrow(dis, encSniff);
            Cipher sniffCipher = Cipher.getInstance("AES/CTR/NoPadding");
            sniffCipher.init(Cipher.DECRYPT_MODE, dekSpec, new IvParameterSpec(ctrIv));
            byte[] plainSniff = sniffCipher.doFinal(encSniff);

            String ext = sniffContainerExtension(plainSniff, plainSniff.length);
            String mimeType;
            if (".ts".equals(ext)) {
                mimeType = "video/mp2t";
            } else if (".mkv".equals(ext)) {
                mimeType = "video/x-matroska";
            } else {
                mimeType = "video/mp4";
            }

            Lxv2PlaybackMeta meta = new Lxv2PlaybackMeta(
                    dekSpec,
                    ctrIv,
                    headerSize,
                    plaintextLen,
                    ext,
                    mimeType
            );
            if (LXV2_META_CACHE.size() > 48) {
                LXV2_META_CACHE.clear();
            }
            LXV2_META_CACHE.put(cacheKey, meta);
            return meta;
        }
    }

    /**
     * Decrypts an encrypted vault lesson into a temporary app-private cache file with its exact
     * detected container extension (.mp4 / .ts / .mkv) for smooth offline ExoPlayer playback.
     * Supports both LXV2 (envelope AES-CTR + hardware KeyStore GCM wrap) and legacy LXV1 files.
     */
    public static File decryptToTempCache(Context context, VaultEntry entry) throws Exception {
        if (entry == null || entry.fileName == null || entry.fileName.isEmpty()) {
            throw new IllegalArgumentException("Missing offline vault file reference");
        }
        File encFile = new File(getVaultDir(context), entry.fileName);
        if (!encFile.exists() || encFile.length() < 32) {
            throw new IllegalStateException("Offline video file is missing or incomplete");
        }

        String safeId = sanitizeId(entry.lessonId != null ? entry.lessonId : entry.fileName);
        cleanupCachedPlaybackFiles(context, safeId);
        File stagingOut = new File(context.getCacheDir(), "lx_play_" + safeId + ".part");

        SecretKey hardwareMasterKey = DeviceCrypto.getVaultAesKey();
        ByteArrayOutputStream sniffBuf = new ByteArrayOutputStream(512);
        long plaintextTotal = 0;

        try (FileInputStream fis = new FileInputStream(encFile);
             DataInputStream dis = new DataInputStream(fis);
             FileOutputStream fos = new FileOutputStream(stagingOut)) {

            byte[] first4 = new byte[4];
            readFullyOrThrow(dis, first4);

            Cipher payloadCipher;
            boolean isLxv2 = first4[0] == MAGIC_LXV2[0]
                    && first4[1] == MAGIC_LXV2[1]
                    && first4[2] == MAGIC_LXV2[2]
                    && first4[3] == MAGIC_LXV2[3];

            if (isLxv2) {
                int gcmIvLen = dis.readUnsignedByte();
                if (gcmIvLen <= 0 || gcmIvLen > 32) {
                    throw new IllegalStateException("Invalid LXV2 GCM IV length");
                }
                byte[] gcmIv = new byte[gcmIvLen];
                readFullyOrThrow(dis, gcmIv);

                int wrappedLen = dis.readUnsignedShort();
                if (wrappedLen < 32 || wrappedLen > 256) {
                    throw new IllegalStateException("Invalid LXV2 wrapped key length");
                }
                byte[] wrappedDek = new byte[wrappedLen];
                readFullyOrThrow(dis, wrappedDek);

                int ctrIvLen = dis.readUnsignedByte();
                if (ctrIvLen != 16) {
                    throw new IllegalStateException("Invalid LXV2 CTR IV length");
                }
                byte[] ctrIv = new byte[ctrIvLen];
                readFullyOrThrow(dis, ctrIv);

                Cipher unwrapCipher = Cipher.getInstance("AES/GCM/NoPadding");
                unwrapCipher.init(Cipher.DECRYPT_MODE, hardwareMasterKey, new GCMParameterSpec(128, gcmIv));
                byte[] dek = unwrapCipher.doFinal(wrappedDek);

                payloadCipher = Cipher.getInstance("AES/CTR/NoPadding");
                payloadCipher.init(Cipher.DECRYPT_MODE, new SecretKeySpec(dek, "AES"), new IvParameterSpec(ctrIv));
            } else {
                // Backward-compatible legacy LXV1 format: [ivLen (1 byte)][iv][AES-GCM ciphertext]
                int ivLen = first4[0] & 0xFF;
                if (ivLen <= 0 || ivLen > 32) {
                    throw new IllegalStateException("Corrupted legacy vault header");
                }
                byte[] iv = new byte[ivLen];
                int preRead = Math.min(3, ivLen);
                System.arraycopy(first4, 1, iv, 0, preRead);
                if (ivLen > preRead) {
                    int rem = ivLen - preRead;
                    byte[] restIv = new byte[rem];
                    readFullyOrThrow(dis, restIv);
                    System.arraycopy(restIv, 0, iv, preRead, rem);
                }
                payloadCipher = Cipher.getInstance("AES/GCM/NoPadding");
                payloadCipher.init(Cipher.DECRYPT_MODE, hardwareMasterKey, new GCMParameterSpec(128, iv));
            }

            byte[] inBuf = new byte[65536];
            int n;
            while ((n = dis.read(inBuf)) != -1) {
                if (n > 0) {
                    byte[] plain = payloadCipher.update(inBuf, 0, n);
                    if (plain != null && plain.length > 0) {
                        fos.write(plain);
                        plaintextTotal += plain.length;
                        if (sniffBuf.size() < 512) {
                            int copyLen = Math.min(plain.length, 512 - sniffBuf.size());
                            sniffBuf.write(plain, 0, copyLen);
                        }
                    }
                }
            }
            byte[] finalPlain = payloadCipher.doFinal();
            if (finalPlain != null && finalPlain.length > 0) {
                fos.write(finalPlain);
                plaintextTotal += finalPlain.length;
                if (sniffBuf.size() < 512) {
                    int copyLen = Math.min(finalPlain.length, 512 - sniffBuf.size());
                    sniffBuf.write(finalPlain, 0, copyLen);
                }
            }
            fos.flush();
        } catch (Exception e) {
            //noinspection ResultOfMethodCallIgnored
            stagingOut.delete();
            throw e;
        }

        if (plaintextTotal < 512) {
            //noinspection ResultOfMethodCallIgnored
            stagingOut.delete();
            throw new IllegalStateException("Decrypted offline video is empty");
        }

        byte[] headerBytes = sniffBuf.toByteArray();
        String ext = sniffContainerExtension(headerBytes, headerBytes.length);
        File finalOut = new File(context.getCacheDir(), "lx_play_" + safeId + ext);
        if (finalOut.exists()) {
            //noinspection ResultOfMethodCallIgnored
            finalOut.delete();
        }
        if (!stagingOut.renameTo(finalOut)) {
            return stagingOut;
        }
        return finalOut;
    }
}
