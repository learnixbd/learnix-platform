package com.learnix.app.core;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.ServiceInfo;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.net.wifi.WifiManager;
import android.os.Build;
import android.os.IBinder;
import android.os.PowerManager;

import androidx.annotation.Nullable;
import androidx.core.app.NotificationCompat;
import androidx.core.content.ContextCompat;

import com.google.gson.Gson;
import com.google.gson.JsonObject;
import com.google.gson.JsonParser;
import com.google.gson.reflect.TypeToken;
import com.learnix.app.R;
import com.learnix.app.data.Models;
import com.learnix.app.ui.MainActivity;

import java.io.File;
import java.lang.reflect.Type;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Comparator;
import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;

import okhttp3.OkHttpClient;
import okhttp3.Request;
import okhttp3.RequestBody;
import okhttp3.Response;
import okhttp3.ResponseBody;

/**
 * YouTube-style Resilient Foreground Offline Download Service:
 * - Continues downloading reliably when the phone screen is turned off, app is minimized,
 *   or player/main activity is closed (WakeLock + WifiLock + Foreground Service DataSync).
 * - Displays live download progress, quality badge, MB downloaded, and Cancel action in the top Notification Bar.
 * - Broadcasts 60fps-ready state snapshots to VideoPlayerActivity and VaultFragment (Downloads page).
 */
public class OfflineDownloadService extends Service {
    public static final String ACTION_ENQUEUE = "com.learnix.app.action.DOWNLOAD_ENQUEUE";
    public static final String ACTION_CANCEL = "com.learnix.app.action.DOWNLOAD_CANCEL";
    public static final String ACTION_RESUME_PENDING = "com.learnix.app.action.DOWNLOAD_RESUME_PENDING";

    public static final String EXTRA_LESSON_ID = "lesson_id";
    public static final String EXTRA_LESSON_TITLE = "lesson_title";
    public static final String EXTRA_COURSE_TITLE = "course_title";
    public static final String EXTRA_THUMBNAIL_URL = "thumbnail_url";
    public static final String EXTRA_DURATION_SEC = "duration_sec";
    public static final String EXTRA_QUALITY_LABEL = "quality_label";
    public static final String EXTRA_ESTIMATED_BYTES = "estimated_bytes";

    private static final String CHANNEL_PROGRESS = "learnix_offline_dl_progress";
    private static final String CHANNEL_COMPLETE = "learnix_offline_dl_complete";
    private static final int FOREGROUND_NOTIF_ID = 4401;

    private static final String PREFS_QUEUE = "learnix_pending_dl_queue";
    private static final String KEY_PENDING_JSON = "pending_items";
    private static final Gson GSON = new Gson();

    public enum Status {
        QUEUED,
        STARTING,
        DOWNLOADING,
        COMPLETED,
        FAILED
    }

    public static final class DownloadTaskState {
        public String lessonId;
        public String lessonTitle;
        public String courseTitle;
        public String thumbnailUrl;
        public String thumbFileName;
        public int durationSec;
        public String qualityLabel;
        public int progressPercent;
        public long downloadedBytes;
        public long totalBytes;
        public long speedBytesPerSec;
        public Status status;
        public String errorMessage;
        public long enqueuedAtMs;

        public DownloadTaskState copy() {
            DownloadTaskState c = new DownloadTaskState();
            c.lessonId = lessonId;
            c.lessonTitle = lessonTitle;
            c.courseTitle = courseTitle;
            c.thumbnailUrl = thumbnailUrl;
            c.thumbFileName = thumbFileName;
            c.durationSec = durationSec;
            c.qualityLabel = qualityLabel;
            c.progressPercent = progressPercent;
            c.downloadedBytes = downloadedBytes;
            c.totalBytes = totalBytes;
            c.speedBytesPerSec = speedBytesPerSec;
            c.status = status;
            c.errorMessage = errorMessage;
            c.enqueuedAtMs = enqueuedAtMs;
            return c;
        }
    }

    public interface Observer {
        void onDownloadsChanged(List<DownloadTaskState> activeTasks);
        default void onTaskCompleted(String lessonId, OfflineVaultManager.VaultEntry entry) {}
        default void onTaskFailed(String lessonId, String message) {}
    }

    private static final ConcurrentHashMap<String, DownloadTaskState> ACTIVE_TASKS = new ConcurrentHashMap<>();
    private static final ConcurrentHashMap<String, AtomicBoolean> CANCEL_FLAGS = new ConcurrentHashMap<>();
    private static final CopyOnWriteArrayList<Observer> OBSERVERS = new CopyOnWriteArrayList<>();

    private ExecutorService workerPool;
    private PowerManager.WakeLock wakeLock;
    private WifiManager.WifiLock wifiLock;
    private NotificationManager notificationManager;

    public static void addObserver(Observer observer) {
        if (observer != null && !OBSERVERS.contains(observer)) {
            OBSERVERS.add(observer);
        }
    }

    public static void removeObserver(Observer observer) {
        if (observer != null) {
            OBSERVERS.remove(observer);
        }
    }

    public static List<DownloadTaskState> getActiveTasksSnapshot() {
        List<DownloadTaskState> list = new ArrayList<>();
        for (DownloadTaskState s : ACTIVE_TASKS.values()) {
            list.add(s.copy());
        }
        Collections.sort(list, Comparator.comparingLong(a -> a.enqueuedAtMs));
        return list;
    }

    public static DownloadTaskState getTaskState(String lessonId) {
        if (lessonId == null) return null;
        DownloadTaskState s = ACTIVE_TASKS.get(lessonId);
        return s != null ? s.copy() : null;
    }

    public static boolean isActivelyDownloading(String lessonId) {
        DownloadTaskState s = lessonId != null ? ACTIVE_TASKS.get(lessonId) : null;
        return s != null && (s.status == Status.QUEUED || s.status == Status.STARTING || s.status == Status.DOWNLOADING);
    }

    private static void notifyObserversOnMain() {
        List<DownloadTaskState> snapshot = getActiveTasksSnapshot();
        ApiClient.runMain(() -> {
            for (Observer obs : OBSERVERS) {
                try {
                    obs.onDownloadsChanged(snapshot);
                } catch (Exception ignored) {}
            }
        });
    }

    public static void enqueueDownload(
            Context context,
            String lessonId,
            String lessonTitle,
            String courseTitle,
            String qualityLabel,
            long estimatedBytes
    ) {
        enqueueDownload(context, lessonId, lessonTitle, courseTitle, null, 0, qualityLabel, estimatedBytes);
    }

    public static void enqueueDownload(
            Context context,
            String lessonId,
            String lessonTitle,
            String courseTitle,
            String thumbnailUrl,
            int durationSec,
            String qualityLabel,
            long estimatedBytes
    ) {
        if (context == null || lessonId == null || lessonId.isEmpty()) return;
        Context appCtx = context.getApplicationContext();

        if (isActivelyDownloading(lessonId)) {
            return;
        }

        DownloadTaskState state = new DownloadTaskState();
        state.lessonId = lessonId;
        state.lessonTitle = (lessonTitle != null && !lessonTitle.trim().isEmpty()) ? lessonTitle.trim() : "Lesson";
        state.courseTitle = (courseTitle != null && !courseTitle.trim().isEmpty()) ? courseTitle.trim() : "Learnix";
        state.thumbnailUrl = (thumbnailUrl != null && !thumbnailUrl.trim().isEmpty()) ? thumbnailUrl.trim() : null;
        state.durationSec = Math.max(0, durationSec);
        state.qualityLabel = (qualityLabel != null && !qualityLabel.trim().isEmpty()) ? qualityLabel.trim() : "720p";
        state.totalBytes = Math.max(0L, estimatedBytes);
        state.progressPercent = 0;
        state.status = Status.QUEUED;
        state.enqueuedAtMs = System.currentTimeMillis();

        ACTIVE_TASKS.put(lessonId, state);
        CANCEL_FLAGS.put(lessonId, new AtomicBoolean(false));
        persistPendingQueue(appCtx);
        notifyObserversOnMain();

        Intent intent = new Intent(appCtx, OfflineDownloadService.class);
        intent.setAction(ACTION_ENQUEUE);
        intent.putExtra(EXTRA_LESSON_ID, lessonId);
        intent.putExtra(EXTRA_LESSON_TITLE, state.lessonTitle);
        intent.putExtra(EXTRA_COURSE_TITLE, state.courseTitle);
        if (state.thumbnailUrl != null) {
            intent.putExtra(EXTRA_THUMBNAIL_URL, state.thumbnailUrl);
        }
        intent.putExtra(EXTRA_DURATION_SEC, state.durationSec);
        intent.putExtra(EXTRA_QUALITY_LABEL, state.qualityLabel);
        intent.putExtra(EXTRA_ESTIMATED_BYTES, state.totalBytes);

        try {
            ContextCompat.startForegroundService(appCtx, intent);
        } catch (Exception e) {
            appCtx.startService(intent);
        }
    }

    public static void cancelDownload(Context context, String lessonId) {
        if (context == null || lessonId == null) return;
        AtomicBoolean flag = CANCEL_FLAGS.get(lessonId);
        if (flag != null) {
            flag.set(true);
        }
        ACTIVE_TASKS.remove(lessonId);
        CANCEL_FLAGS.remove(lessonId);
        persistPendingQueue(context.getApplicationContext());
        notifyObserversOnMain();

        Intent intent = new Intent(context.getApplicationContext(), OfflineDownloadService.class);
        intent.setAction(ACTION_CANCEL);
        intent.putExtra(EXTRA_LESSON_ID, lessonId);
        try {
            context.getApplicationContext().startService(intent);
        } catch (Exception ignored) {}
    }

    private static synchronized void persistPendingQueue(Context appCtx) {
        try {
            List<DownloadTaskState> pending = new ArrayList<>();
            for (DownloadTaskState s : ACTIVE_TASKS.values()) {
                if (s.status == Status.QUEUED || s.status == Status.STARTING || s.status == Status.DOWNLOADING) {
                    pending.add(s.copy());
                }
            }
            SharedPreferences prefs = appCtx.getSharedPreferences(PREFS_QUEUE, Context.MODE_PRIVATE);
            prefs.edit().putString(KEY_PENDING_JSON, GSON.toJson(pending)).apply();
        } catch (Exception ignored) {}
    }

    private static synchronized List<DownloadTaskState> loadPersistedPendingQueue(Context appCtx) {
        try {
            SharedPreferences prefs = appCtx.getSharedPreferences(PREFS_QUEUE, Context.MODE_PRIVATE);
            String raw = prefs.getString(KEY_PENDING_JSON, "[]");
            Type t = new TypeToken<List<DownloadTaskState>>() {}.getType();
            List<DownloadTaskState> list = GSON.fromJson(raw, t);
            return list != null ? list : new ArrayList<>();
        } catch (Exception e) {
            return new ArrayList<>();
        }
    }

    @Override
    public void onCreate() {
        super.onCreate();
        ApiClient.init(getApplicationContext());
        DeviceCrypto.init(getApplicationContext());
        notificationManager = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
        ensureNotificationChannels();
        workerPool = Executors.newSingleThreadExecutor();
        acquireLocks();
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        String action = intent != null ? intent.getAction() : ACTION_RESUME_PENDING;

        if (ACTION_CANCEL.equals(action) && intent != null) {
            String cancelId = intent.getStringExtra(EXTRA_LESSON_ID);
            if (cancelId != null) {
                AtomicBoolean flag = CANCEL_FLAGS.get(cancelId);
                if (flag != null) flag.set(true);
                ACTIVE_TASKS.remove(cancelId);
                CANCEL_FLAGS.remove(cancelId);
                persistPendingQueue(getApplicationContext());
                notifyObserversOnMain();
            }
            if (ACTIVE_TASKS.isEmpty()) {
                stopForegroundCompat();
                releaseLocks();
                stopSelf();
            } else {
                updateForegroundNotification();
            }
            return START_NOT_STICKY;
        }

        // Restore any persisted tasks if process restarted while screen was off / app swiped
        if (ACTIVE_TASKS.isEmpty()) {
            List<DownloadTaskState> restored = loadPersistedPendingQueue(getApplicationContext());
            for (DownloadTaskState s : restored) {
                if (s != null && s.lessonId != null && !OfflineVaultManager.isDownloaded(this, s.lessonId)) {
                    s.status = Status.QUEUED;
                    ACTIVE_TASKS.put(s.lessonId, s);
                    CANCEL_FLAGS.put(s.lessonId, new AtomicBoolean(false));
                }
            }
        }

        if (ACTION_ENQUEUE.equals(action) && intent != null) {
            String lid = intent.getStringExtra(EXTRA_LESSON_ID);
            if (lid != null && !ACTIVE_TASKS.containsKey(lid)) {
                DownloadTaskState s = new DownloadTaskState();
                s.lessonId = lid;
                s.lessonTitle = intent.getStringExtra(EXTRA_LESSON_TITLE);
                s.courseTitle = intent.getStringExtra(EXTRA_COURSE_TITLE);
                s.thumbnailUrl = intent.getStringExtra(EXTRA_THUMBNAIL_URL);
                s.durationSec = intent.getIntExtra(EXTRA_DURATION_SEC, 0);
                s.qualityLabel = intent.getStringExtra(EXTRA_QUALITY_LABEL);
                s.totalBytes = intent.getLongExtra(EXTRA_ESTIMATED_BYTES, 0L);
                s.status = Status.QUEUED;
                s.enqueuedAtMs = System.currentTimeMillis();
                ACTIVE_TASKS.put(lid, s);
                CANCEL_FLAGS.put(lid, new AtomicBoolean(false));
            }
        }

        if (ACTIVE_TASKS.isEmpty()) {
            stopForegroundCompat();
            releaseLocks();
            stopSelf();
            return START_NOT_STICKY;
        }

        acquireLocks();
        startAsForeground(buildProgressNotification());

        for (DownloadTaskState task : getActiveTasksSnapshot()) {
            if (task.status == Status.QUEUED) {
                DownloadTaskState live = ACTIVE_TASKS.get(task.lessonId);
                if (live != null) {
                    live.status = Status.STARTING;
                    notifyObserversOnMain();
                    final String targetLessonId = task.lessonId;
                    workerPool.execute(() -> executeDownloadJob(targetLessonId));
                }
            }
        }

        return START_REDELIVER_INTENT;
    }

    @Override
    public void onTaskRemoved(Intent rootIntent) {
        // Keep Foreground Service alive even if user swipes the app away from Recents
        if (!ACTIVE_TASKS.isEmpty()) {
            persistPendingQueue(getApplicationContext());
            updateForegroundNotification();
        }
        super.onTaskRemoved(rootIntent);
    }

    private void executeDownloadJob(String lessonId) {
        DownloadTaskState task = ACTIVE_TASKS.get(lessonId);
        AtomicBoolean cancelFlag = CANCEL_FLAGS.get(lessonId);
        if (task == null || (cancelFlag != null && cancelFlag.get())) {
            checkQueueDrain();
            return;
        }

        Exception lastError = null;
        for (int attempt = 1; attempt <= 3; attempt++) {
            if (cancelFlag != null && cancelFlag.get()) {
                ACTIVE_TASKS.remove(lessonId);
                CANCEL_FLAGS.remove(lessonId);
                persistPendingQueue(getApplicationContext());
                notifyObserversOnMain();
                checkQueueDrain();
                return;
            }

            try {
                task.status = Status.STARTING;
                notifyObserversOnMain();
                updateForegroundNotification();

                // 1. Request single-use 90s server hardware attestation challenge for this enrolled lesson
                String deviceIdStr;
                try {
                    deviceIdStr = "apk-" + DeviceCrypto.getDeviceKeyHash().substring(0, 24);
                } catch (Exception e) {
                    deviceIdStr = "android-native";
                }

                Map<String, Object> chReqMap = new HashMap<>();
                chReqMap.put("lessonId", lessonId);
                chReqMap.put("deviceId", deviceIdStr);

                Request chReq = new Request.Builder()
                        .url(ApiClient.getApiBaseUrl() + "/video/hardware/challenge")
                        .post(RequestBody.create(ApiClient.gson().toJson(chReqMap), ApiClient.JSON))
                        .build();

                Models.TrialChallengeResponse hwChallenge;
                try (Response chResp = ApiClient.getOkHttpClient().newCall(chReq).execute()) {
                    String chRaw = chResp.body() != null ? chResp.body().string() : "";
                    if (!chResp.isSuccessful()) {
                        String serverErr = extractApiErrorMessage(chRaw, "Download authorization denied (HTTP " + chResp.code() + ")");
                        if (chResp.code() >= 400 && chResp.code() < 500) {
                            throw new SecurityException(serverErr);
                        }
                        throw new IllegalStateException(serverErr);
                    }
                    hwChallenge = ApiClient.gson().fromJson(chRaw, Models.TrialChallengeResponse.class);
                }
                if (hwChallenge == null || hwChallenge.challengeId == null || hwChallenge.challenge == null) {
                    throw new IllegalStateException("Unable to obtain hardware security challenge");
                }
                if (hwChallenge.serverTimeMs > 0) {
                    ApiClient.syncServerClock(hwChallenge.serverTimeMs);
                }

                // 2. Generate TEE/StrongBox Hardware Keystore X.509 Attestation Chain + C++ LXCHIP1 envelope
                Map<String, Object> hwAttest = DeviceCrypto.buildHardwareIntegrityAttestation(
                        getApplicationContext(),
                        hwChallenge.challengeId,
                        hwChallenge.challenge,
                        "VIDEO_DOWNLOAD:" + lessonId,
                        true
                );

                // 3. Submit hardware proof to unlock opaque BSA offline vault stream
                Map<String, Object> reqMap = new HashMap<>();
                reqMap.put("deviceId", deviceIdStr);
                reqMap.put("quality", task.qualityLabel != null ? task.qualityLabel : "720p");
                reqMap.put("hardwareAttestation", hwAttest);

                Request apiReq = new Request.Builder()
                        .url(ApiClient.getApiBaseUrl() + "/video/lessons/" + lessonId + "/native-download")
                        .post(RequestBody.create(ApiClient.gson().toJson(reqMap), ApiClient.JSON))
                        .build();

                Models.NativeDownloadResponse meta;
                try (Response apiResp = ApiClient.getOkHttpClient().newCall(apiReq).execute()) {
                    String raw = apiResp.body() != null ? apiResp.body().string() : "";
                    if (!apiResp.isSuccessful()) {
                        String serverErr = extractApiErrorMessage(raw, "Hardware verification failed (HTTP " + apiResp.code() + ")");
                        if (apiResp.code() >= 400 && apiResp.code() < 500) {
                            throw new SecurityException(serverErr);
                        }
                        throw new IllegalStateException(serverErr);
                    }
                    meta = ApiClient.gson().fromJson(raw, Models.NativeDownloadResponse.class);
                }

                if (meta == null || meta.downloadUrl == null || meta.downloadUrl.isEmpty()) {
                    throw new IllegalStateException("Download stream is unavailable for this lesson");
                }

                if (meta.lessonTitle != null && !meta.lessonTitle.isEmpty()) {
                    task.lessonTitle = meta.lessonTitle;
                }
                if (meta.courseTitle != null && !meta.courseTitle.isEmpty()) {
                    task.courseTitle = meta.courseTitle;
                }
                if (meta.thumbnailUrl != null && !meta.thumbnailUrl.isEmpty()) {
                    task.thumbnailUrl = meta.thumbnailUrl;
                }
                if (meta.durationSec > 0) {
                    task.durationSec = meta.durationSec;
                }
                if (task.totalBytes <= 0 && meta.fileSizeBytes > 0) {
                    task.totalBytes = meta.fileSizeBytes;
                }
                // Download & persist thumbnail locally right away so YouTube-style thumbnail renders live & offline
                if (task.thumbFileName == null && task.thumbnailUrl != null && !task.thumbnailUrl.isEmpty()) {
                    task.thumbFileName = OfflineVaultManager.downloadThumbnailToVault(
                            getApplicationContext(),
                            lessonId,
                            task.thumbnailUrl
                    );
                }
                task.status = Status.DOWNLOADING;
                notifyObserversOnMain();
                updateForegroundNotification();

                String resolvedUrl = ApiClient.resolveUrl(meta.downloadUrl);
                boolean isLocalApiGateway = resolvedUrl.startsWith(ApiClient.getOriginUrl());

                OkHttpClient baseTransferClient = (isLocalApiGateway && meta.proofSeed != null && !meta.proofSeed.isEmpty())
                        ? ApiClient.createBsaStreamClient(meta.proofSeed)
                        : ApiClient.getOkHttpClient();

                OkHttpClient transferClient = isLocalApiGateway
                        ? baseTransferClient.newBuilder()
                            .connectTimeout(30, TimeUnit.SECONDS)
                            .readTimeout(180, TimeUnit.SECONDS)
                            .retryOnConnectionFailure(true)
                            .build()
                        : new OkHttpClient.Builder()
                            .connectTimeout(30, TimeUnit.SECONDS)
                            .readTimeout(180, TimeUnit.SECONDS)
                            .followRedirects(true)
                            .retryOnConnectionFailure(true)
                            .build();

                final long[] speedSampleTimeMs = {System.currentTimeMillis()};
                final long[] speedSampleBytes = {0L};
                final long[] lastNotifUpdateMs = {0L};

                OfflineVaultManager.StreamBytesCallback progressCb = (downloaded, total, pct) -> {
                    long now = System.currentTimeMillis();
                    long dt = now - speedSampleTimeMs[0];
                    if (dt >= 500L) {
                        long db = Math.max(0L, downloaded - speedSampleBytes[0]);
                        long instantSpeed = (db * 1000L) / Math.max(1L, dt);
                        task.speedBytesPerSec = task.speedBytesPerSec > 0
                                ? (task.speedBytesPerSec * 3L + instantSpeed * 2L) / 5L
                                : instantSpeed;
                        speedSampleTimeMs[0] = now;
                        speedSampleBytes[0] = downloaded;
                    }
                    task.downloadedBytes = downloaded;
                    if (total > 0) task.totalBytes = total;
                    task.progressPercent = pct;
                    task.status = Status.DOWNLOADING;
                    notifyObserversOnMain();

                    if (now - lastNotifUpdateMs[0] >= 450L) {
                        lastNotifUpdateMs[0] = now;
                        updateForegroundNotification();
                    }
                };

                boolean isHlsStream = "HLS".equalsIgnoreCase(meta.streamType)
                        || resolvedUrl.toLowerCase().contains(".m3u8")
                        || resolvedUrl.contains("/api/video/bsa/m/");

                File encFile;
                if (isHlsStream) {
                    encFile = OfflineVaultManager.encryptHlsToVault(
                            getApplicationContext(),
                            transferClient,
                            lessonId,
                            resolvedUrl,
                            task.qualityLabel,
                            task.totalBytes,
                            cancelFlag,
                            progressCb
                    );
                } else {
                    Request dlReq = new Request.Builder().url(resolvedUrl).get().build();
                    try (Response dlResp = transferClient.newCall(dlReq).execute()) {
                        if (!dlResp.isSuccessful() || dlResp.body() == null) {
                            throw new IllegalStateException("Media transfer failed (HTTP " + dlResp.code() + ")");
                        }
                        ResponseBody rb = dlResp.body();
                        long contentLen = rb.contentLength();
                        if (contentLen <= 0) contentLen = task.totalBytes;
                        encFile = OfflineVaultManager.encryptStreamToVault(
                                getApplicationContext(),
                                lessonId,
                                rb.byteStream(),
                                contentLen,
                                cancelFlag,
                                progressCb
                        );
                    }
                }

                if (task.thumbFileName == null && task.thumbnailUrl != null && !task.thumbnailUrl.isEmpty()) {
                    task.thumbFileName = OfflineVaultManager.downloadThumbnailToVault(
                            getApplicationContext(),
                            lessonId,
                            task.thumbnailUrl
                    );
                }

                // Save metadata into encrypted Offline Vault index
                OfflineVaultManager.VaultEntry entry = new OfflineVaultManager.VaultEntry();
                entry.lessonId = lessonId;
                entry.lessonTitle = task.lessonTitle;
                entry.courseTitle = task.courseTitle;
                entry.courseSlug = meta.courseSlug != null ? meta.courseSlug : "";
                entry.thumbnailUrl = task.thumbnailUrl;
                entry.thumbFileName = task.thumbFileName;
                entry.qualityLabel = task.qualityLabel;
                entry.durationSec = task.durationSec > 0 ? task.durationSec : meta.durationSec;
                entry.fileName = encFile.getName();
                entry.fileSizeBytes = encFile.length();
                entry.savedAtMs = System.currentTimeMillis();
                entry.expiresAtMs = meta.expiresAtMs > 0
                        ? meta.expiresAtMs
                        : (System.currentTimeMillis() + 30L * 24 * 60 * 60 * 1000);
                entry.trialExpiresAtMs = meta.trialExpiresAtMs;
                entry.adsEnabled = meta.adsEnabled;
                entry.paidPriceCents = meta.paidPriceCents > 0 ? meta.paidPriceCents : 49900;
                OfflineVaultManager.saveEntryMeta(getApplicationContext(), entry);

                task.progressPercent = 100;
                task.downloadedBytes = entry.fileSizeBytes;
                task.totalBytes = entry.fileSizeBytes;
                task.status = Status.COMPLETED;

                ACTIVE_TASKS.remove(lessonId);
                CANCEL_FLAGS.remove(lessonId);
                persistPendingQueue(getApplicationContext());
                notifyObserversOnMain();

                ApiClient.runMain(() -> {
                    for (Observer obs : OBSERVERS) {
                        try {
                            obs.onTaskCompleted(lessonId, entry);
                        } catch (Exception ignored) {}
                    }
                });

                postCompletionNotification(entry);
                checkQueueDrain();
                return;
            } catch (InterruptedException cancelled) {
                ACTIVE_TASKS.remove(lessonId);
                CANCEL_FLAGS.remove(lessonId);
                persistPendingQueue(getApplicationContext());
                notifyObserversOnMain();
                checkQueueDrain();
                return;
            } catch (SecurityException hardDenied) {
                // Definitive hardware / root / enrollment rejection — do not retry
                lastError = hardDenied;
                break;
            } catch (Exception err) {
                lastError = err;
                if (attempt < 3 && (cancelFlag == null || !cancelFlag.get())) {
                    try {
                        Thread.sleep(1500L * attempt);
                    } catch (InterruptedException ie) {
                        break;
                    }
                }
            }
        }

        // All retries exhausted
        String errMsg = (lastError != null && lastError.getMessage() != null)
                ? lastError.getMessage()
                : "Network interrupted during download";
        ACTIVE_TASKS.remove(lessonId);
        CANCEL_FLAGS.remove(lessonId);
        persistPendingQueue(getApplicationContext());
        notifyObserversOnMain();

        ApiClient.runMain(() -> {
            for (Observer obs : OBSERVERS) {
                try {
                    obs.onTaskFailed(lessonId, errMsg);
                } catch (Exception ignored) {}
            }
        });

        postFailureNotification(task != null ? task.lessonTitle : "Lesson", errMsg);
        checkQueueDrain();
    }

    private void checkQueueDrain() {
        for (DownloadTaskState s : ACTIVE_TASKS.values()) {
            if (s.status == Status.QUEUED || s.status == Status.STARTING || s.status == Status.DOWNLOADING) {
                updateForegroundNotification();
                return;
            }
        }
        ApiClient.runMain(() -> {
            if (ACTIVE_TASKS.isEmpty()) {
                stopForegroundCompat();
                releaseLocks();
                stopSelf();
            }
        });
    }

    private void ensureNotificationChannels() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && notificationManager != null) {
            NotificationChannel progressCh = new NotificationChannel(
                    CHANNEL_PROGRESS,
                    "Video Downloads",
                    NotificationManager.IMPORTANCE_LOW
            );
            progressCh.setDescription("Shows live background video download progress");
            progressCh.setShowBadge(false);
            notificationManager.createNotificationChannel(progressCh);

            NotificationChannel doneCh = new NotificationChannel(
                    CHANNEL_COMPLETE,
                    "Download Alerts",
                    NotificationManager.IMPORTANCE_DEFAULT
            );
            doneCh.setDescription("Alerts when offline lesson downloads finish");
            notificationManager.createNotificationChannel(doneCh);
        }
    }

    private PendingIntent buildOpenDownloadsPendingIntent(int requestCode) {
        Intent openIntent = new Intent(this, MainActivity.class);
        openIntent.putExtra(MainActivity.EXTRA_OPEN_TAB, "downloads");
        openIntent.addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        int flags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            flags |= PendingIntent.FLAG_IMMUTABLE;
        }
        return PendingIntent.getActivity(this, requestCode, openIntent, flags);
    }

    private Notification buildProgressNotification() {
        List<DownloadTaskState> tasks = getActiveTasksSnapshot();
        DownloadTaskState active = tasks.isEmpty() ? null : tasks.get(0);

        String title;
        String subText;
        int pct = 0;
        boolean indeterminate = true;

        if (active != null) {
            pct = Math.max(0, Math.min(100, active.progressPercent));
            indeterminate = active.status == Status.QUEUED || active.status == Status.STARTING || pct <= 0;
            String qBadge = active.qualityLabel != null ? active.qualityLabel : "HD";
            title = "Downloading · " + qBadge + (indeterminate ? "" : " (" + pct + "%)");
            if (tasks.size() > 1) {
                title += "  +" + (tasks.size() - 1) + " more";
            }

            StringBuilder sb = new StringBuilder();
            sb.append(active.lessonTitle != null ? active.lessonTitle : "Lesson");
            if (active.downloadedBytes > 0) {
                sb.append(" · ").append(formatBytes(active.downloadedBytes));
                if (active.totalBytes >= active.downloadedBytes && active.totalBytes > 0) {
                    sb.append(" / ").append(formatBytes(active.totalBytes));
                }
            }
            if (active.speedBytesPerSec > 10_000L) {
                sb.append(" · ").append(formatBytes(active.speedBytesPerSec)).append("/s");
            }
            subText = sb.toString();
        } else {
            title = "Preparing offline download...";
            subText = "Learnix background downloader";
        }

        NotificationCompat.Builder builder = new NotificationCompat.Builder(this, CHANNEL_PROGRESS)
                .setSmallIcon(R.drawable.ic_nav_download)
                .setContentTitle(title)
                .setContentText(subText)
                .setStyle(new NotificationCompat.BigTextStyle().bigText(subText))
                .setOngoing(true)
                .setOnlyAlertOnce(true)
                .setProgress(100, pct, indeterminate)
                .setContentIntent(buildOpenDownloadsPendingIntent(9100))
                .setForegroundServiceBehavior(NotificationCompat.FOREGROUND_SERVICE_IMMEDIATE);

        if (active != null && active.thumbFileName != null) {
            try {
                File tf = new File(OfflineVaultManager.getVaultDir(this), active.thumbFileName);
                if (tf.exists()) {
                    Bitmap bmp = BitmapFactory.decodeFile(tf.getAbsolutePath());
                    if (bmp != null) {
                        builder.setLargeIcon(bmp);
                    }
                }
            } catch (Exception ignored) {}
        }

        if (active != null && active.lessonId != null) {
            Intent cancelIntent = new Intent(this, OfflineDownloadService.class);
            cancelIntent.setAction(ACTION_CANCEL);
            cancelIntent.putExtra(EXTRA_LESSON_ID, active.lessonId);
            int pFlags = PendingIntent.FLAG_UPDATE_CURRENT;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                pFlags |= PendingIntent.FLAG_IMMUTABLE;
            }
            PendingIntent cancelPi = PendingIntent.getService(this, active.lessonId.hashCode(), cancelIntent, pFlags);
            builder.addAction(0, "Cancel", cancelPi);
        }

        return builder.build();
    }

    private void startAsForeground(Notification notification) {
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                startForeground(
                        FOREGROUND_NOTIF_ID,
                        notification,
                        ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC
                );
            } else {
                startForeground(FOREGROUND_NOTIF_ID, notification);
            }
        } catch (Exception e) {
            if (notificationManager != null) {
                notificationManager.notify(FOREGROUND_NOTIF_ID, notification);
            }
        }
    }

    private void updateForegroundNotification() {
        if (notificationManager != null && !ACTIVE_TASKS.isEmpty()) {
            try {
                notificationManager.notify(FOREGROUND_NOTIF_ID, buildProgressNotification());
            } catch (Exception ignored) {}
        }
    }

    private void postCompletionNotification(OfflineVaultManager.VaultEntry entry) {
        if (notificationManager == null || entry == null) return;
        try {
            String q = entry.qualityLabel != null ? entry.qualityLabel : "HD";
            String desc = entry.lessonTitle + " (" + q + " · " + formatBytes(entry.fileSizeBytes) + ") saved for offline viewing.";
            NotificationCompat.Builder doneBuilder = new NotificationCompat.Builder(this, CHANNEL_COMPLETE)
                    .setSmallIcon(R.drawable.ic_check_green)
                    .setContentTitle("Download complete")
                    .setContentText(desc)
                    .setStyle(new NotificationCompat.BigTextStyle().bigText(desc))
                    .setAutoCancel(true)
                    .setContentIntent(buildOpenDownloadsPendingIntent(Math.abs(entry.lessonId.hashCode())));
            File tf = OfflineVaultManager.getThumbnailFile(this, entry);
            if (tf != null && tf.exists()) {
                Bitmap bmp = BitmapFactory.decodeFile(tf.getAbsolutePath());
                if (bmp != null) {
                    doneBuilder.setLargeIcon(bmp);
                }
            }
            Notification n = doneBuilder.build();
            notificationManager.notify(4500 + (Math.abs(entry.lessonId.hashCode()) % 4000), n);
        } catch (Exception ignored) {}
    }

    private void postFailureNotification(String lessonTitle, String reason) {
        if (notificationManager == null) return;
        try {
            Notification n = new NotificationCompat.Builder(this, CHANNEL_COMPLETE)
                    .setSmallIcon(R.drawable.ic_nav_download)
                    .setContentTitle("Download interrupted")
                    .setContentText(lessonTitle + " · " + reason)
                    .setAutoCancel(true)
                    .setContentIntent(buildOpenDownloadsPendingIntent(9199))
                    .build();
            notificationManager.notify(4499, n);
        } catch (Exception ignored) {}
    }

    private void stopForegroundCompat() {
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
                stopForeground(STOP_FOREGROUND_REMOVE);
            } else {
                stopForeground(true);
            }
        } catch (Exception ignored) {}
    }

    private void acquireLocks() {
        try {
            if (wakeLock == null) {
                PowerManager pm = (PowerManager) getSystemService(Context.POWER_SERVICE);
                if (pm != null) {
                    wakeLock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "Learnix:OfflineDownloadLock");
                    wakeLock.setReferenceCounted(false);
                }
            }
            if (wakeLock != null && !wakeLock.isHeld()) {
                wakeLock.acquire(2L * 60L * 60L * 1000L); // up to 2 hours safety cap
            }
        } catch (Exception ignored) {}

        try {
            if (wifiLock == null) {
                WifiManager wm = (WifiManager) getApplicationContext().getSystemService(Context.WIFI_SERVICE);
                if (wm != null) {
                    int mode = Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q
                            ? WifiManager.WIFI_MODE_FULL_LOW_LATENCY
                            : WifiManager.WIFI_MODE_FULL_HIGH_PERF;
                    wifiLock = wm.createWifiLock(mode, "Learnix:OfflineWifiLock");
                    wifiLock.setReferenceCounted(false);
                }
            }
            if (wifiLock != null && !wifiLock.isHeld()) {
                wifiLock.acquire();
            }
        } catch (Exception ignored) {}
    }

    private void releaseLocks() {
        try {
            if (wakeLock != null && wakeLock.isHeld()) {
                wakeLock.release();
            }
        } catch (Exception ignored) {}
        try {
            if (wifiLock != null && wifiLock.isHeld()) {
                wifiLock.release();
            }
        } catch (Exception ignored) {}
    }

    private static String extractApiErrorMessage(String rawJson, String fallback) {
        if (rawJson != null && !rawJson.isEmpty()) {
            try {
                JsonObject obj = JsonParser.parseString(rawJson).getAsJsonObject();
                if (obj.has("error") && !obj.get("error").isJsonNull()) {
                    return obj.get("error").getAsString();
                }
            } catch (Exception ignored) {
            }
        }
        return fallback;
    }

    public static String formatBytes(long bytes) {
        if (bytes <= 0) return "0 MB";
        double mb = bytes / (1024.0 * 1024.0);
        if (mb >= 1024.0) {
            return String.format(Locale.US, "%.2f GB", mb / 1024.0);
        }
        if (mb >= 1.0) {
            return String.format(Locale.US, "%.1f MB", mb);
        }
        double kb = bytes / 1024.0;
        return String.format(Locale.US, "%.0f KB", Math.max(1.0, kb));
    }

    @Override
    public void onDestroy() {
        releaseLocks();
        if (workerPool != null) {
            workerPool.shutdownNow();
        }
        super.onDestroy();
    }

    @Nullable
    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }
}
