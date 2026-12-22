package com.learnix.app.ui.player;

import android.app.AlertDialog;
import android.content.pm.ActivityInfo;
import android.content.res.Configuration;
import android.net.Uri;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.view.View;
import android.view.ViewGroup;
import android.widget.Button;
import android.widget.FrameLayout;
import android.widget.ImageButton;
import android.widget.ProgressBar;
import android.widget.ScrollView;
import android.widget.TextView;

import androidx.annotation.NonNull;
import androidx.annotation.OptIn;
import androidx.appcompat.app.AppCompatActivity;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import androidx.media3.common.MediaItem;
import androidx.media3.common.PlaybackException;
import androidx.media3.common.PlaybackParameters;
import androidx.media3.common.Player;
import androidx.media3.common.util.UnstableApi;
import androidx.media3.datasource.okhttp.OkHttpDataSource;
import androidx.media3.exoplayer.DefaultLoadControl;
import androidx.media3.exoplayer.ExoPlayer;
import androidx.media3.exoplayer.source.DefaultMediaSourceFactory;
import androidx.media3.exoplayer.trackselection.DefaultTrackSelector;
import androidx.media3.ui.PlayerView;

import com.learnix.app.BuildConfig;
import com.learnix.app.LearnixNativeCore;
import com.learnix.app.R;
import com.learnix.app.core.ApiClient;
import com.learnix.app.core.DeviceCrypto;
import com.learnix.app.core.ForceUpdateManager;
import com.learnix.app.core.OfflineVaultManager;
import com.learnix.app.core.UiInsets;
import com.learnix.app.data.Models;

import java.io.File;
import java.util.HashMap;
import java.util.Map;

import okhttp3.OkHttpClient;

/**
 * Native Media3 ExoPlayer with BSA Encrypted Stream Unlock, Playback Speed (0.25x-2.0x),
 * Resume & Progress Sync, Fullscreen Landscape toggle, and FLAG_SECURE screenshot block.
 */
@OptIn(markerClass = UnstableApi.class)
public class VideoPlayerActivity extends AppCompatActivity {
    private static final float[] SPEEDS = {0.25f, 0.5f, 0.75f, 1.0f, 1.25f, 1.5f, 1.75f, 2.0f};
    private static final String[] SPEED_LABELS = {"0.25x", "0.5x", "0.75x", "1.0x (Normal)", "1.25x", "1.5x", "1.75x", "2.0x"};

    private String lessonId;
    private String offlineFileName;
    private float currentSpeed = 1.0f;
    private boolean isMuted = false;
    private boolean isFullscreen = false;
    private File tempDecryptedFile;

    private ExoPlayer player;
    private PlayerView playerView;
    private ProgressBar loader;
    private View playerTopBar;
    private FrameLayout videoContainer;
    private ScrollView infoScroll;
    private TextView tvTitle, tvSub, tvWatermark, tvError, tvFullTitle, tvFullDesc, btnSpeed;
    private Button btnPrev, btnNext, btnFullscreen;

    private Models.NavLesson prevLesson;
    private Models.NavLesson nextLesson;

    private final Handler progressHandler = new Handler(Looper.getMainLooper());
    private final Runnable progressSyncTask = new Runnable() {
        @Override
        public void run() {
            syncProgress(false);
            progressHandler.postDelayed(this, 12000);
        }
    };

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        UiInsets.setupEdgeToEdge(this);
        UiInsets.enableScreenProtection(this);
        LearnixNativeCore.verifyOrDie(this, BuildConfig.DEBUG);
        ForceUpdateManager.setCurrentActivity(this);

        setContentView(R.layout.activity_video_player);
        playerTopBar = findViewById(R.id.playerTopBar);
        UiInsets.applyTopInset(playerTopBar);

        videoContainer = findViewById(R.id.videoContainer);
        playerView = findViewById(R.id.playerView);
        loader = findViewById(R.id.playerLoader);
        infoScroll = findViewById(R.id.playerInfoScroll);
        tvTitle = findViewById(R.id.tvPlayerTitle);
        tvSub = findViewById(R.id.tvPlayerSub);
        tvWatermark = findViewById(R.id.tvWatermark);
        tvError = findViewById(R.id.tvPlayerError);
        tvFullTitle = findViewById(R.id.tvLessonFullTitle);
        tvFullDesc = findViewById(R.id.tvLessonFullDesc);
        btnSpeed = findViewById(R.id.btnSpeed);
        btnPrev = findViewById(R.id.btnPrevLesson);
        btnNext = findViewById(R.id.btnNextLesson);
        btnFullscreen = findViewById(R.id.btnFullscreen);

        ImageButton btnBack = findViewById(R.id.btnPlayerBack);
        ImageButton btnMute = findViewById(R.id.btnMuteToggle);
        ImageButton btnSettings = findViewById(R.id.btnPlayerSettings);
        btnBack.setOnClickListener(v -> finish());
        btnSpeed.setOnClickListener(v -> showSpeedPicker());
        if (btnSettings != null) btnSettings.setOnClickListener(v -> showSpeedPicker());
        if (btnMute != null) {
            btnMute.setOnClickListener(v -> {
                isMuted = !isMuted;
                if (player != null) {
                    player.setVolume(isMuted ? 0f : 1f);
                }
                btnMute.setAlpha(isMuted ? 0.45f : 1.0f);
            });
        }
        btnFullscreen.setOnClickListener(v -> toggleFullscreen());

        btnPrev.setOnClickListener(v -> {
            if (prevLesson != null) loadLesson(prevLesson.id, prevLesson.title);
        });
        btnNext.setOnClickListener(v -> {
            if (nextLesson != null) loadLesson(nextLesson.id, nextLesson.title);
        });

        lessonId = getIntent().getStringExtra("lessonId");
        String title = getIntent().getStringExtra("lessonTitle");
        offlineFileName = getIntent().getStringExtra("offlineFileName");

        if (title != null) {
            tvTitle.setText(title);
            tvFullTitle.setText(title);
        }

        if (offlineFileName != null && !offlineFileName.isEmpty()) {
            playOfflineVaultLesson();
        } else if (lessonId != null && !lessonId.isEmpty()) {
            loadLesson(lessonId, title);
        } else {
            finish();
        }
    }

    private void playOfflineVaultLesson() {
        tvSub.setText("Downloaded Lesson");
        btnPrev.setEnabled(false);
        btnNext.setEnabled(false);
        loader.setVisibility(View.VISIBLE);

        ApiClient.runBackground(() -> {
            try {
                OfflineVaultManager.VaultEntry entry = new OfflineVaultManager.VaultEntry();
                entry.lessonId = lessonId;
                entry.fileName = offlineFileName;
                tempDecryptedFile = OfflineVaultManager.decryptToTempCache(this, entry);
                ApiClient.runMain(() -> {
                    releasePlayer();
                    player = new ExoPlayer.Builder(this).build();
                    playerView.setPlayer(player);
                    player.setMediaItem(MediaItem.fromUri(Uri.fromFile(tempDecryptedFile)));
                    player.prepare();
                    player.setPlayWhenReady(true);
                    loader.setVisibility(View.GONE);
                });
            } catch (Exception e) {
                ApiClient.runMain(() -> showError("Unable to play this downloaded lesson. Please re-download it."));
            }
        });
    }

    private void loadLesson(String targetLessonId, String fallbackTitle) {
        this.lessonId = targetLessonId;
        releasePlayer();
        tvError.setVisibility(View.GONE);
        loader.setVisibility(View.VISIBLE);
        if (fallbackTitle != null) {
            tvTitle.setText(fallbackTitle);
            tvFullTitle.setText(fallbackTitle);
        }

        Map<String, Object> reqBody = new HashMap<>();
        try {
            reqBody.put("deviceId", "apk-" + DeviceCrypto.getDeviceKeyHash().substring(0, 24));
        } catch (Exception e) {
            reqBody.put("deviceId", "android-native");
        }
        Map<String, Object> risk = new HashMap<>();
        risk.put("isDebuggerAttached", false);
        risk.put("screenCaptureActive", false);
        reqBody.put("riskSignals", risk);

        // Step 1: Authorize lesson & receive opaque BSA hash + proofSeed
        ApiClient.post("/video/lessons/" + targetLessonId + "/authorize", reqBody, Models.VideoAuthorizeResponse.class,
                new ApiClient.Callback<Models.VideoAuthorizeResponse>() {
                    @Override
                    public void onSuccess(Models.VideoAuthorizeResponse auth) {
                        if (auth == null || auth.playback == null) {
                            showError("Unable to authorize video stream.");
                            return;
                        }
                        if (auth.lesson != null) {
                            tvTitle.setText(auth.lesson.title);
                            tvSub.setText(auth.lesson.courseTitle + " · " + auth.lesson.chapterTitle);
                            tvFullTitle.setText(auth.lesson.title);
                            tvFullDesc.setText(auth.lesson.description != null ? auth.lesson.description : "Watch this lesson in HD.");
                        }
                        if (auth.playback.protectionPolicy != null && auth.playback.protectionPolicy.watermarkText != null) {
                            tvWatermark.setText(auth.playback.protectionPolicy.watermarkText);
                        }
                        prevLesson = auth.navigation != null ? auth.navigation.prevLesson : null;
                        nextLesson = auth.navigation != null ? auth.navigation.nextLesson : null;
                        btnPrev.setEnabled(prevLesson != null);
                        btnNext.setEnabled(nextLesson != null);

                        if (auth.savedPlaybackRate >= 0.25f && auth.savedPlaybackRate <= 2.0f) {
                            currentSpeed = auth.savedPlaybackRate;
                            btnSpeed.setText(currentSpeed + "x");
                        }

                        unlockBsaAndPlay(auth);
                    }

                    @Override
                    public void onError(String message, int statusCode) {
                        showError(message);
                    }
                });
    }

    private void unlockBsaAndPlay(Models.VideoAuthorizeResponse auth) {
        String proofSeed = auth.playback.proofSeed;
        String bsaHash = auth.playback.bsaHash;
        OkHttpClient bsaClient = ApiClient.createBsaStreamClient(proofSeed);

        // Step 2: Unlock BSA ticket using HMAC proof + HttpOnly __lx_bsa cookie
        ApiClient.runBackground(() -> {
            try {
                Map<String, String> unlockPayload = new HashMap<>();
                unlockPayload.put("bsaHash", bsaHash);
                String json = ApiClient.gson().toJson(unlockPayload);

                okhttp3.Request req = new okhttp3.Request.Builder()
                        .url(ApiClient.getApiBaseUrl() + "/video/bsa/unlock")
                        .post(okhttp3.RequestBody.create(json, ApiClient.JSON))
                        .build();

                try (okhttp3.Response resp = bsaClient.newCall(req).execute()) {
                    String bodyStr = resp.body() != null ? resp.body().string() : "";
                    if (!resp.isSuccessful()) {
                        ApiClient.runMain(() -> showError("Unable to load video right now. Please try again."));
                        return;
                    }
                    Models.BsaUnlockResponse unlocked = ApiClient.gson().fromJson(bodyStr, Models.BsaUnlockResponse.class);
                    if (unlocked == null || (unlocked.gatewayPath == null && unlocked.cdnStreamUrl == null)) {
                        ApiClient.runMain(() -> showError("Video is currently unavailable. Please try again."));
                        return;
                    }
                    boolean isCdnEdge = "CDN_EDGE".equalsIgnoreCase(unlocked.deliveryMode)
                            && unlocked.cdnStreamUrl != null && !unlocked.cdnStreamUrl.isEmpty();
                    String streamUrl = isCdnEdge
                            ? unlocked.cdnStreamUrl
                            : ApiClient.resolveUrl(unlocked.gatewayPath);
                    OkHttpClient streamClient = isCdnEdge
                            ? new OkHttpClient.Builder()
                                .connectTimeout(10, java.util.concurrent.TimeUnit.SECONDS)
                                .readTimeout(25, java.util.concurrent.TimeUnit.SECONDS)
                                .connectionPool(new okhttp3.ConnectionPool(8, 5, java.util.concurrent.TimeUnit.MINUTES))
                                .cache(new okhttp3.Cache(new File(getCacheDir(), "learnix_edge_stream_cache"), 120L * 1024L * 1024L))
                                .retryOnConnectionFailure(true)
                                .build()
                            : bsaClient;
                    ApiClient.runMain(() -> startExoPlayer(streamClient, streamUrl, auth.resumePositionSec));
                }
            } catch (Exception e) {
                ApiClient.runMain(() -> showError("Unable to load video. Please check your connection and try again."));
            }
        });
    }

    private void startExoPlayer(OkHttpClient streamClient, String streamUrl, int resumeSec) {
        releasePlayer();
        OkHttpDataSource.Factory dataSourceFactory = new OkHttpDataSource.Factory(streamClient);
        DefaultMediaSourceFactory mediaSourceFactory = new DefaultMediaSourceFactory(this)
                .setDataSourceFactory(dataSourceFactory);

        // YouTube-smooth instant startup + aggressive ahead/back buffer profile
        DefaultLoadControl loadControl = new DefaultLoadControl.Builder()
                .setBufferDurationsMs(
                        20_000, // minBufferMs (keeps smooth cushion ahead)
                        90_000, // maxBufferMs (pre-buffers up to 90s for zero-stall playback)
                        800,    // bufferForPlaybackMs (sub-second Time-to-First-Frame)
                        1_500   // bufferForPlaybackAfterRebufferMs (instant recovery)
                )
                .setBackBuffer(30_000, true) // 30s instant backward seek with 0 network fetch
                .setPrioritizeTimeOverSizeThresholds(true)
                .build();

        DefaultTrackSelector trackSelector = new DefaultTrackSelector(this);
        trackSelector.setParameters(
                trackSelector.buildUponParameters()
                        .setMaxVideoSizeSd()
                        .clearVideoSizeConstraints()
                        .setForceHighestSupportedBitrate(false)
        );

        player = new ExoPlayer.Builder(this)
                .setMediaSourceFactory(mediaSourceFactory)
                .setLoadControl(loadControl)
                .setTrackSelector(trackSelector)
                .build();
        playerView.setPlayer(player);

        final int[] retryCount = {0};
        player.addListener(new Player.Listener() {
            @Override
            public void onPlaybackStateChanged(int playbackState) {
                if (playbackState == Player.STATE_READY) {
                    retryCount[0] = 0;
                    loader.setVisibility(View.GONE);
                } else if (playbackState == Player.STATE_BUFFERING) {
                    loader.setVisibility(View.VISIBLE);
                } else if (playbackState == Player.STATE_ENDED) {
                    syncProgress(true);
                    if (nextLesson != null) {
                        loadLesson(nextLesson.id, nextLesson.title);
                    }
                }
            }

            @Override
            public void onPlayerError(@NonNull PlaybackException error) {
                if (retryCount[0] < 3) {
                    retryCount[0]++;
                    loader.setVisibility(View.VISIBLE);
                    progressHandler.postDelayed(() -> {
                        if (player != null) {
                            player.prepare();
                            player.play();
                        }
                    }, 1200L * retryCount[0]);
                    return;
                }
                showError("Playback error: " + error.getMessage());
            }
        });

        MediaItem mediaItem = MediaItem.fromUri(Uri.parse(streamUrl));
        player.setMediaItem(mediaItem);
        player.setPlaybackParameters(new PlaybackParameters(currentSpeed));
        player.prepare();
        if (resumeSec > 3) {
            player.seekTo(resumeSec * 1000L);
        }
        player.setPlayWhenReady(true);

        progressHandler.removeCallbacks(progressSyncTask);
        progressHandler.postDelayed(progressSyncTask, 12000);
    }

    private void showSpeedPicker() {
        new AlertDialog.Builder(this)
                .setTitle("Playback Speed")
                .setItems(SPEED_LABELS, (d, which) -> {
                    currentSpeed = SPEEDS[which];
                    btnSpeed.setText(currentSpeed + "x");
                    if (player != null) {
                        player.setPlaybackParameters(new PlaybackParameters(currentSpeed));
                    }
                })
                .show();
    }

    private void toggleFullscreen() {
        if (!isFullscreen) {
            setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE);
        } else {
            setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_PORTRAIT);
        }
    }

    @Override
    public void onConfigurationChanged(@NonNull Configuration newConfig) {
        super.onConfigurationChanged(newConfig);
        isFullscreen = newConfig.orientation == Configuration.ORIENTATION_LANDSCAPE;
        WindowInsetsControllerCompat controller = WindowCompat.getInsetsController(getWindow(), getWindow().getDecorView());

        if (isFullscreen) {
            playerTopBar.setVisibility(View.GONE);
            infoScroll.setVisibility(View.GONE);
            ViewGroup.LayoutParams lp = videoContainer.getLayoutParams();
            lp.height = ViewGroup.LayoutParams.MATCH_PARENT;
            videoContainer.setLayoutParams(lp);
            if (controller != null) {
                controller.hide(WindowInsetsCompat.Type.systemBars());
                controller.setSystemBarsBehavior(WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
            }
        } else {
            playerTopBar.setVisibility(View.VISIBLE);
            infoScroll.setVisibility(View.VISIBLE);
            ViewGroup.LayoutParams lp = videoContainer.getLayoutParams();
            lp.height = (int) (240 * getResources().getDisplayMetrics().density);
            videoContainer.setLayoutParams(lp);
            if (controller != null) {
                controller.show(WindowInsetsCompat.Type.systemBars());
            }
        }
    }

    private void syncProgress(boolean completed) {
        if (player == null || lessonId == null || !ApiClient.isLoggedIn() || offlineFileName != null) return;
        int posSec = (int) (player.getCurrentPosition() / 1000L);
        int durSec = (int) Math.max(1, player.getDuration() / 1000L);
        Map<String, Object> body = new HashMap<>();
        body.put("positionSec", posSec);
        body.put("durationSec", durSec);
        body.put("playbackRate", currentSpeed);
        body.put("completed", completed || (durSec > 10 && posSec >= durSec * 0.92));

        ApiClient.post("/video/lessons/" + lessonId + "/progress", body, Void.class, new ApiClient.Callback<Void>() {
            @Override public void onSuccess(Void data) {}
            @Override public void onError(String message, int statusCode) {}
        });
    }

    private void showError(String msg) {
        loader.setVisibility(View.GONE);
        tvError.setText(msg);
        tvError.setVisibility(View.VISIBLE);
    }

    private void releasePlayer() {
        progressHandler.removeCallbacks(progressSyncTask);
        if (player != null) {
            syncProgress(false);
            player.release();
            player = null;
        }
    }

    @Override
    protected void onStop() {
        super.onStop();
        if (player != null) {
            player.pause();
            syncProgress(false);
        }
    }

    @Override
    protected void onDestroy() {
        super.onDestroy();
        releasePlayer();
        if (tempDecryptedFile != null && tempDecryptedFile.exists()) {
            //noinspection ResultOfMethodCallIgnored
            tempDecryptedFile.delete();
        }
    }
}
