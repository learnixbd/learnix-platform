package com.learnix.app.ui.player;

import android.annotation.SuppressLint;
import android.app.AlertDialog;
import android.content.pm.ActivityInfo;
import android.content.res.Configuration;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.net.Uri;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.text.TextUtils;
import android.view.GestureDetector;
import android.view.Gravity;
import android.view.MotionEvent;
import android.view.View;
import android.view.ViewGroup;
import android.widget.Button;
import android.widget.FrameLayout;
import android.widget.ImageButton;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.ProgressBar;
import android.widget.ScrollView;
import android.widget.SeekBar;
import android.widget.TextView;
import android.widget.Toast;

import androidx.annotation.NonNull;
import androidx.annotation.OptIn;
import androidx.appcompat.app.AppCompatActivity;
import androidx.appcompat.widget.SwitchCompat;
import com.bumptech.glide.Glide;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import androidx.media3.common.C;
import androidx.media3.common.Format;
import androidx.media3.common.MediaItem;
import androidx.media3.common.PlaybackException;
import androidx.media3.common.PlaybackParameters;
import androidx.media3.common.Player;
import androidx.media3.common.Tracks;
import androidx.media3.common.VideoSize;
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
import java.util.ArrayList;
import java.util.Collections;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;

import okhttp3.OkHttpClient;

/**
 * Minimal YouTube-style Native Media3 ExoPlayer:
 * - Completely clean top area (no clutter overlays)
 * - Single center circular Play/Pause button
 * - Double-tap left/right 10s rewind/forward with cumulative feedback
 * - Frosted bottom control bar: Play/Pause, Mute, Current Time, Cyan SeekBar, Remaining Time,
 *   YouTube-style Settings (Quality Auto + available video qualities, Playback Speed), Fullscreen toggle
 */
@OptIn(markerClass = UnstableApi.class)
public class VideoPlayerActivity extends AppCompatActivity {
    private static final float[] SPEEDS = {0.25f, 0.5f, 0.75f, 1.0f, 1.25f, 1.5f, 1.75f, 2.0f};
    private static final String[] SPEED_LABELS = {
            "0.25x", "0.5x", "0.75x", "Normal", "1.25x", "1.5x", "1.75x", "2x"
    };

    private static final class QualityOption {
        final int width;
        final int height;
        final String label;

        QualityOption(int width, int height, String label) {
            this.width = width;
            this.height = height;
            this.label = label;
        }
    }

    private String lessonId;
    private String offlineFileName;
    private float currentSpeed = 1.0f;
    private boolean isMuted = false;
    private boolean isFullscreen = false;
    private boolean showRemainingTime = true;
    private boolean controlsVisible = true;
    private boolean isUserSeeking = false;
    private int selectedQualityHeight = -1; // -1 = Auto
    private int activeAutoHeight = 0;
    private final List<QualityOption> availableQualities = new ArrayList<>();
    private File tempDecryptedFile;

    private int cumulativeLeftSeekSec = 0;
    private int cumulativeRightSeekSec = 0;

    private ExoPlayer player;
    private DefaultTrackSelector trackSelector;
    private PlayerView playerView;
    private ProgressBar loader;
    private View playerStatusSpacer;
    private View playerTouchOverlay;
    private FrameLayout videoContainer;
    private ScrollView infoScroll;
    private LinearLayout playerBottomBar;
    private LinearLayout seekLeftFeedback, seekRightFeedback;
    private TextView tvSeekLeftLabel, tvSeekRightLabel;
    private ImageButton btnCenterPlayPause, btnBarPlayPause, btnBarMute, btnBarSettings, btnBarFullscreen;
    private SeekBar playerSeekBar;
    private TextView tvCurrentTime, tvRemainingTime;
    private TextView tvSub, tvError, tvFullTitle, tvFullDesc;
    private Button btnPrev, btnNext, btnDownloadVideo;
    private boolean isDownloadingVideo = false;
    private LinearLayout playlistCard, playlistContainer;
    private TextView tvPlaylistTitle, tvPlaylistCount;
    private SwitchCompat switchAutoplay;
    private boolean autoplayEnabled = true;

    private Models.NavLesson prevLesson;
    private Models.NavLesson nextLesson;

    private final Handler uiHandler = new Handler(Looper.getMainLooper());
    private final Runnable hideControlsTask = () -> {
        if (player != null && player.isPlaying()) {
            setControlsVisible(false);
        }
    };
    private final Runnable clearLeftSeekTask = () -> {
        cumulativeLeftSeekSec = 0;
        seekLeftFeedback.setVisibility(View.GONE);
    };
    private final Runnable clearRightSeekTask = () -> {
        cumulativeRightSeekSec = 0;
        seekRightFeedback.setVisibility(View.GONE);
    };
    private final Runnable uiTickTask = new Runnable() {
        @Override
        public void run() {
            updatePlaybackUi();
            uiHandler.postDelayed(this, 350);
        }
    };
    private final Runnable progressSyncTask = new Runnable() {
        @Override
        public void run() {
            syncProgress(false);
            uiHandler.postDelayed(this, 12000);
        }
    };

    @SuppressLint("ClickableViewAccessibility")
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        UiInsets.setupEdgeToEdge(this);
        UiInsets.enableScreenProtection(this);
        LearnixNativeCore.verifyOrDie(this, BuildConfig.DEBUG);
        ForceUpdateManager.setCurrentActivity(this);

        setContentView(R.layout.activity_video_player);

        playerStatusSpacer = findViewById(R.id.playerStatusSpacer);
        videoContainer = findViewById(R.id.videoContainer);
        playerView = findViewById(R.id.playerView);
        playerTouchOverlay = findViewById(R.id.playerTouchOverlay);
        loader = findViewById(R.id.playerLoader);
        infoScroll = findViewById(R.id.playerInfoScroll);

        playerBottomBar = findViewById(R.id.playerBottomBar);
        seekLeftFeedback = findViewById(R.id.seekLeftFeedback);
        seekRightFeedback = findViewById(R.id.seekRightFeedback);
        tvSeekLeftLabel = findViewById(R.id.tvSeekLeftLabel);
        tvSeekRightLabel = findViewById(R.id.tvSeekRightLabel);

        btnCenterPlayPause = findViewById(R.id.btnCenterPlayPause);
        btnBarPlayPause = findViewById(R.id.btnBarPlayPause);
        btnBarMute = findViewById(R.id.btnBarMute);
        btnBarSettings = findViewById(R.id.btnBarSettings);
        btnBarFullscreen = findViewById(R.id.btnBarFullscreen);
        playerSeekBar = findViewById(R.id.playerSeekBar);
        tvCurrentTime = findViewById(R.id.tvCurrentTime);
        tvRemainingTime = findViewById(R.id.tvRemainingTime);

        tvSub = findViewById(R.id.tvPlayerSub);
        tvError = findViewById(R.id.tvPlayerError);
        tvFullTitle = findViewById(R.id.tvLessonFullTitle);
        tvFullDesc = findViewById(R.id.tvLessonFullDesc);
        btnPrev = findViewById(R.id.btnPrevLesson);
        btnNext = findViewById(R.id.btnNextLesson);
        btnDownloadVideo = findViewById(R.id.btnDownloadVideo);
        if (btnDownloadVideo != null) {
            btnDownloadVideo.setOnClickListener(v -> startLessonDownload());
        }
        playlistCard = findViewById(R.id.playlistCard);
        playlistContainer = findViewById(R.id.playlistContainer);
        tvPlaylistTitle = findViewById(R.id.tvPlaylistTitle);
        tvPlaylistCount = findViewById(R.id.tvPlaylistCount);
        switchAutoplay = findViewById(R.id.switchAutoplay);

        if (playlistCard != null) {
            GradientDrawable cardBg = new GradientDrawable();
            cardBg.setColor(Color.parseColor("#141519"));
            cardBg.setCornerRadius(dp(16));
            cardBg.setStroke(dp(1), Color.parseColor("#1FFFFFFF"));
            playlistCard.setBackground(cardBg);
        }
        if (switchAutoplay != null) {
            switchAutoplay.setChecked(autoplayEnabled);
            switchAutoplay.setOnCheckedChangeListener((buttonView, isChecked) -> autoplayEnabled = isChecked);
        }

        // Apply status bar height cleanly to black spacer in portrait
        ViewCompat.setOnApplyWindowInsetsListener(playerStatusSpacer, (v, insets) -> {
            Insets bars = insets.getInsets(WindowInsetsCompat.Type.statusBars());
            ViewGroup.LayoutParams lp = v.getLayoutParams();
            lp.height = isFullscreen ? 0 : bars.top;
            v.setLayoutParams(lp);
            return insets;
        });

        // Double-tap left/right 10s seek & single-tap control toggle
        GestureDetector gestureDetector = new GestureDetector(this, new GestureDetector.SimpleOnGestureListener() {
            @Override
            public boolean onDown(@NonNull MotionEvent e) {
                return true;
            }

            @Override
            public boolean onSingleTapConfirmed(@NonNull MotionEvent e) {
                if (controlsVisible && player != null && player.isPlaying()) {
                    setControlsVisible(false);
                } else {
                    showControlsTemporarily();
                }
                return true;
            }

            @Override
            public boolean onDoubleTap(@NonNull MotionEvent e) {
                int w = playerTouchOverlay.getWidth();
                if (w <= 0) return true;
                if (e.getX() < w / 2f) {
                    seekBySeconds(-10);
                } else {
                    seekBySeconds(10);
                }
                return true;
            }
        });
        playerTouchOverlay.setOnTouchListener((v, event) -> gestureDetector.onTouchEvent(event));

        btnCenterPlayPause.setOnClickListener(v -> togglePlayPause());
        btnBarPlayPause.setOnClickListener(v -> togglePlayPause());
        btnBarMute.setOnClickListener(v -> toggleMute());
        btnBarSettings.setOnClickListener(v -> showSettingsMenu());
        btnBarFullscreen.setOnClickListener(v -> toggleFullscreen());
        tvRemainingTime.setOnClickListener(v -> {
            showRemainingTime = !showRemainingTime;
            updatePlaybackUi();
            showControlsTemporarily();
        });

        playerSeekBar.setOnSeekBarChangeListener(new SeekBar.OnSeekBarChangeListener() {
            @Override
            public void onProgressChanged(SeekBar seekBar, int progress, boolean fromUser) {
                if (fromUser && player != null) {
                    long dur = Math.max(0, player.getDuration());
                    long targetMs = (dur * progress) / 1000L;
                    tvCurrentTime.setText(formatTimeMs(targetMs));
                    tvRemainingTime.setText(showRemainingTime
                            ? "-" + formatTimeMs(Math.max(0, dur - targetMs))
                            : formatTimeMs(dur));
                }
            }

            @Override
            public void onStartTrackingTouch(SeekBar seekBar) {
                isUserSeeking = true;
                uiHandler.removeCallbacks(hideControlsTask);
            }

            @Override
            public void onStopTrackingTouch(SeekBar seekBar) {
                isUserSeeking = false;
                if (player != null) {
                    long dur = Math.max(0, player.getDuration());
                    long targetMs = (dur * seekBar.getProgress()) / 1000L;
                    player.seekTo(targetMs);
                }
                showControlsTemporarily();
            }
        });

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
            tvFullTitle.setText(title);
        }

        if (offlineFileName != null && !offlineFileName.isEmpty()) {
            if (btnDownloadVideo != null) btnDownloadVideo.setVisibility(View.GONE);
            playOfflineVaultLesson();
        } else if (lessonId != null && !lessonId.isEmpty()) {
            updateDownloadButtonState();
            loadLesson(lessonId, title);
        } else {
            finish();
        }
    }

    private void updateDownloadButtonState() {
        if (btnDownloadVideo == null) return;
        if (offlineFileName != null && !offlineFileName.isEmpty()) {
            btnDownloadVideo.setVisibility(View.GONE);
            return;
        }
        btnDownloadVideo.setVisibility(View.VISIBLE);
        if (isDownloadingVideo) return;
        if (lessonId != null && OfflineVaultManager.isDownloaded(this, lessonId)) {
            btnDownloadVideo.setText("Downloaded · Saved Offline");
            btnDownloadVideo.setEnabled(true);
        } else {
            btnDownloadVideo.setText("Download Video (Offline)");
            btnDownloadVideo.setEnabled(true);
        }
    }

    private void startLessonDownload() {
        if (lessonId == null || lessonId.isEmpty() || isDownloadingVideo) return;
        if (!ApiClient.isLoggedIn()) {
            Toast.makeText(this, "Please sign in to download videos for offline viewing.", Toast.LENGTH_SHORT).show();
            return;
        }
        if (OfflineVaultManager.isDownloaded(this, lessonId)) {
            Toast.makeText(this, "Already saved in Offline Downloads.", Toast.LENGTH_SHORT).show();
            return;
        }
        isDownloadingVideo = true;
        if (btnDownloadVideo != null) {
            btnDownloadVideo.setEnabled(false);
            btnDownloadVideo.setText("Starting download...");
        }
        String currentTitle = tvFullTitle != null && tvFullTitle.getText() != null
                ? tvFullTitle.getText().toString()
                : "Lesson";
        OfflineVaultManager.downloadLessonEncrypted(this, lessonId, currentTitle, new OfflineVaultManager.ProgressCallback() {
            @Override
            public void onProgress(int percent) {
                if (btnDownloadVideo != null) {
                    btnDownloadVideo.setText("Downloading " + percent + "%...");
                }
            }

            @Override
            public void onSuccess(OfflineVaultManager.VaultEntry entry) {
                isDownloadingVideo = false;
                updateDownloadButtonState();
                Toast.makeText(VideoPlayerActivity.this, "Video saved for offline playback!", Toast.LENGTH_LONG).show();
            }

            @Override
            public void onError(String message) {
                isDownloadingVideo = false;
                updateDownloadButtonState();
                Toast.makeText(VideoPlayerActivity.this, message != null ? message : "Download failed", Toast.LENGTH_LONG).show();
            }
        });
    }

    private void setControlsVisible(boolean visible) {
        controlsVisible = visible;
        int vis = visible ? View.VISIBLE : View.GONE;
        playerBottomBar.setVisibility(vis);
        if (loader.getVisibility() == View.VISIBLE) {
            btnCenterPlayPause.setVisibility(View.GONE);
        } else {
            btnCenterPlayPause.setVisibility(vis);
        }
    }

    private void showControlsTemporarily() {
        setControlsVisible(true);
        uiHandler.removeCallbacks(hideControlsTask);
        if (player != null && player.isPlaying()) {
            uiHandler.postDelayed(hideControlsTask, 3000);
        }
    }

    private void togglePlayPause() {
        if (player == null) return;
        if (player.isPlaying()) {
            player.pause();
            uiHandler.removeCallbacks(hideControlsTask);
            setControlsVisible(true);
        } else {
            if (player.getPlaybackState() == Player.STATE_ENDED) {
                player.seekTo(0);
            }
            player.play();
            showControlsTemporarily();
        }
        updatePlayPauseIcons();
    }

    private void seekBySeconds(int deltaSec) {
        if (player == null) return;
        long dur = Math.max(0, player.getDuration());
        long target = Math.max(0, Math.min(dur > 0 ? dur : Long.MAX_VALUE, player.getCurrentPosition() + deltaSec * 1000L));
        player.seekTo(target);
        updatePlaybackUi();

        if (deltaSec < 0) {
            cumulativeLeftSeekSec += Math.abs(deltaSec);
            tvSeekLeftLabel.setText("« " + cumulativeLeftSeekSec + "s");
            seekLeftFeedback.setVisibility(View.VISIBLE);
            uiHandler.removeCallbacks(clearLeftSeekTask);
            uiHandler.postDelayed(clearLeftSeekTask, 750);
        } else {
            cumulativeRightSeekSec += deltaSec;
            tvSeekRightLabel.setText(cumulativeRightSeekSec + "s »");
            seekRightFeedback.setVisibility(View.VISIBLE);
            uiHandler.removeCallbacks(clearRightSeekTask);
            uiHandler.postDelayed(clearRightSeekTask, 750);
        }
    }

    private void toggleMute() {
        isMuted = !isMuted;
        if (player != null) {
            player.setVolume(isMuted ? 0f : 1f);
        }
        btnBarMute.setImageResource(isMuted ? R.drawable.ic_volume_off : R.drawable.ic_volume);
        showControlsTemporarily();
    }

    private void updatePlayPauseIcons() {
        boolean playing = player != null && player.isPlaying();
        int iconRes = playing ? R.drawable.ic_pause : R.drawable.ic_play;
        btnCenterPlayPause.setImageResource(iconRes);
        btnBarPlayPause.setImageResource(iconRes);
    }

    private void updatePlaybackUi() {
        if (player == null) return;
        updatePlayPauseIcons();
        if (isUserSeeking) return;

        long dur = Math.max(0, player.getDuration());
        long pos = Math.max(0, player.getCurrentPosition());
        long buf = Math.max(0, player.getBufferedPosition());

        tvCurrentTime.setText(formatTimeMs(pos));
        if (dur > 0) {
            tvRemainingTime.setText(showRemainingTime
                    ? "-" + formatTimeMs(Math.max(0, dur - pos))
                    : formatTimeMs(dur));
            playerSeekBar.setProgress((int) Math.min(1000, (pos * 1000L) / dur));
            playerSeekBar.setSecondaryProgress((int) Math.min(1000, (buf * 1000L) / dur));
        } else {
            tvRemainingTime.setText(showRemainingTime ? "-0:00" : "0:00");
            playerSeekBar.setProgress(0);
            playerSeekBar.setSecondaryProgress(0);
        }
    }

    private static String formatTimeMs(long ms) {
        if (ms <= 0) return "0:00";
        long totalSec = ms / 1000L;
        long h = totalSec / 3600L;
        long m = (totalSec % 3600L) / 60L;
        long s = totalSec % 60L;
        if (h > 0) {
            return String.format(Locale.US, "%d:%02d:%02d", h, m, s);
        }
        return String.format(Locale.US, "%d:%02d", m, s);
    }

    private void extractAvailableQualities() {
        if (player == null) return;
        Map<Integer, QualityOption> byHeight = new LinkedHashMap<>();
        Tracks tracks = player.getCurrentTracks();
        for (Tracks.Group group : tracks.getGroups()) {
            if (group.getType() != C.TRACK_TYPE_VIDEO) continue;
            for (int i = 0; i < group.length; i++) {
                if (!group.isTrackSupported(i)) continue;
                Format f = group.getTrackFormat(i);
                if (f.height > 0 && !byHeight.containsKey(f.height)) {
                    byHeight.put(f.height, new QualityOption(f.width, f.height, f.height + "p"));
                }
            }
        }
        List<QualityOption> sorted = new ArrayList<>(byHeight.values());
        Collections.sort(sorted, (a, b) -> Integer.compare(b.height, a.height));
        availableQualities.clear();
        availableQualities.addAll(sorted);
    }

    private String getCurrentQualityDisplay() {
        if (selectedQualityHeight <= 0) {
            return activeAutoHeight > 0 ? "Auto (" + activeAutoHeight + "p)" : "Auto";
        }
        return selectedQualityHeight + "p";
    }

    private String getCurrentSpeedDisplay() {
        if (Math.abs(currentSpeed - 1.0f) < 0.01f) return "Normal";
        return currentSpeed + "x";
    }

    private void showSettingsMenu() {
        uiHandler.removeCallbacks(hideControlsTask);
        extractAvailableQualities();
        String[] items = new String[]{
                "Quality   ·   " + getCurrentQualityDisplay(),
                "Playback speed   ·   " + getCurrentSpeedDisplay()
        };
        new AlertDialog.Builder(this)
                .setTitle("Settings")
                .setItems(items, (dialog, which) -> {
                    if (which == 0) {
                        showQualityPicker();
                    } else {
                        showSpeedPicker();
                    }
                })
                .setOnDismissListener(d -> showControlsTemporarily())
                .show();
    }

    private void showQualityPicker() {
        extractAvailableQualities();
        List<String> labels = new ArrayList<>();
        String autoLabel = activeAutoHeight > 0 ? "Auto (" + activeAutoHeight + "p)" : "Auto";
        labels.add((selectedQualityHeight <= 0 ? "✓  " : "    ") + autoLabel);

        for (QualityOption q : availableQualities) {
            boolean selected = selectedQualityHeight == q.height;
            labels.add((selected ? "✓  " : "    ") + q.label);
        }

        new AlertDialog.Builder(this)
                .setTitle("Video Quality")
                .setItems(labels.toArray(new String[0]), (d, which) -> {
                    if (which == 0) {
                        selectedQualityHeight = -1;
                        if (trackSelector != null) {
                            trackSelector.setParameters(
                                    trackSelector.buildUponParameters()
                                            .clearVideoSizeConstraints()
                                            .setForceHighestSupportedBitrate(false)
                            );
                        }
                    } else {
                        QualityOption chosen = availableQualities.get(which - 1);
                        selectedQualityHeight = chosen.height;
                        if (trackSelector != null) {
                            trackSelector.setParameters(
                                    trackSelector.buildUponParameters()
                                            .setMaxVideoSize(chosen.width > 0 ? chosen.width : Integer.MAX_VALUE, chosen.height)
                                            .setMinVideoSize(0, chosen.height)
                            );
                        }
                    }
                    showControlsTemporarily();
                })
                .setNegativeButton("Back", (d, w) -> showSettingsMenu())
                .show();
    }

    private void showSpeedPicker() {
        String[] labels = new String[SPEED_LABELS.length];
        for (int i = 0; i < SPEED_LABELS.length; i++) {
            boolean selected = Math.abs(currentSpeed - SPEEDS[i]) < 0.01f;
            labels[i] = (selected ? "✓  " : "    ") + SPEED_LABELS[i];
        }
        new AlertDialog.Builder(this)
                .setTitle("Playback Speed")
                .setItems(labels, (d, which) -> {
                    currentSpeed = SPEEDS[which];
                    if (player != null) {
                        player.setPlaybackParameters(new PlaybackParameters(currentSpeed));
                    }
                    showControlsTemporarily();
                })
                .setNegativeButton("Back", (d, w) -> showSettingsMenu())
                .show();
    }

    private void playOfflineVaultLesson() {
        tvSub.setText("Downloaded Lesson");
        btnPrev.setEnabled(false);
        btnNext.setEnabled(false);
        loader.setVisibility(View.VISIBLE);
        btnCenterPlayPause.setVisibility(View.GONE);

        ApiClient.runBackground(() -> {
            try {
                OfflineVaultManager.VaultEntry entry = new OfflineVaultManager.VaultEntry();
                entry.lessonId = lessonId;
                entry.fileName = offlineFileName;
                tempDecryptedFile = OfflineVaultManager.decryptToTempCache(this, entry);
                ApiClient.runMain(() -> {
                    releasePlayer();
                    trackSelector = new DefaultTrackSelector(this);
                    player = new ExoPlayer.Builder(this).setTrackSelector(trackSelector).build();
                    playerView.setPlayer(player);
                    attachCommonPlayerListener(player, new int[]{0});
                    player.setMediaItem(MediaItem.fromUri(Uri.fromFile(tempDecryptedFile)));
                    player.prepare();
                    player.setPlayWhenReady(true);
                    uiHandler.removeCallbacks(uiTickTask);
                    uiHandler.post(uiTickTask);
                });
            } catch (Exception e) {
                ApiClient.runMain(() -> showError("Unable to play this downloaded lesson. Please re-download it."));
            }
        });
    }

    private void loadLesson(String targetLessonId, String fallbackTitle) {
        this.lessonId = targetLessonId;
        updateDownloadButtonState();
        releasePlayer();
        availableQualities.clear();
        selectedQualityHeight = -1;
        activeAutoHeight = 0;
        tvError.setVisibility(View.GONE);
        loader.setVisibility(View.VISIBLE);
        btnCenterPlayPause.setVisibility(View.GONE);
        if (fallbackTitle != null) {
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

        ApiClient.post("/video/lessons/" + targetLessonId + "/authorize", reqBody, Models.VideoAuthorizeResponse.class,
                new ApiClient.Callback<Models.VideoAuthorizeResponse>() {
                    @Override
                    public void onSuccess(Models.VideoAuthorizeResponse auth) {
                        if (auth == null || auth.playback == null) {
                            showError("Unable to authorize video stream.");
                            return;
                        }
                        if (auth.lesson != null) {
                            tvSub.setText(auth.lesson.courseTitle + " · " + auth.lesson.chapterTitle);
                            tvFullTitle.setText(auth.lesson.title);
                            tvFullDesc.setText(auth.lesson.description != null ? auth.lesson.description : "Watch this lesson in HD.");
                        }
                        prevLesson = auth.navigation != null ? auth.navigation.prevLesson : null;
                        nextLesson = auth.navigation != null ? auth.navigation.nextLesson : null;
                        btnPrev.setEnabled(prevLesson != null);
                        btnNext.setEnabled(nextLesson != null);

                        if (auth.savedPlaybackRate >= 0.25f && auth.savedPlaybackRate <= 2.0f) {
                            currentSpeed = auth.savedPlaybackRate;
                        }

                        renderPlaylist(auth);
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

        DefaultLoadControl loadControl = new DefaultLoadControl.Builder()
                .setBufferDurationsMs(20_000, 90_000, 800, 1_500)
                .setBackBuffer(30_000, true)
                .setPrioritizeTimeOverSizeThresholds(true)
                .build();

        trackSelector = new DefaultTrackSelector(this);
        trackSelector.setParameters(
                trackSelector.buildUponParameters()
                        .clearVideoSizeConstraints()
                        .setForceHighestSupportedBitrate(false)
        );

        player = new ExoPlayer.Builder(this)
                .setMediaSourceFactory(mediaSourceFactory)
                .setLoadControl(loadControl)
                .setTrackSelector(trackSelector)
                .build();
        playerView.setPlayer(player);

        attachCommonPlayerListener(player, new int[]{0});

        MediaItem mediaItem = MediaItem.fromUri(Uri.parse(streamUrl));
        player.setMediaItem(mediaItem);
        player.setPlaybackParameters(new PlaybackParameters(currentSpeed));
        player.setVolume(isMuted ? 0f : 1f);
        player.prepare();
        if (resumeSec > 3) {
            player.seekTo(resumeSec * 1000L);
        }
        player.setPlayWhenReady(true);

        uiHandler.removeCallbacks(uiTickTask);
        uiHandler.post(uiTickTask);
        uiHandler.removeCallbacks(progressSyncTask);
        uiHandler.postDelayed(progressSyncTask, 12000);
    }

    private void attachCommonPlayerListener(ExoPlayer exoPlayer, int[] retryCount) {
        exoPlayer.addListener(new Player.Listener() {
            @Override
            public void onPlaybackStateChanged(int playbackState) {
                if (playbackState == Player.STATE_READY) {
                    retryCount[0] = 0;
                    loader.setVisibility(View.GONE);
                    extractAvailableQualities();
                    updatePlayPauseIcons();
                    if (controlsVisible) {
                        btnCenterPlayPause.setVisibility(View.VISIBLE);
                    }
                    showControlsTemporarily();
                } else if (playbackState == Player.STATE_BUFFERING) {
                    loader.setVisibility(View.VISIBLE);
                    btnCenterPlayPause.setVisibility(View.GONE);
                } else if (playbackState == Player.STATE_ENDED) {
                    loader.setVisibility(View.GONE);
                    setControlsVisible(true);
                    updatePlayPauseIcons();
                    syncProgress(true);
                    if (autoplayEnabled && nextLesson != null) {
                        loadLesson(nextLesson.id, nextLesson.title);
                    }
                }
            }

            @Override
            public void onIsPlayingChanged(boolean isPlaying) {
                updatePlayPauseIcons();
                if (isPlaying) {
                    showControlsTemporarily();
                } else {
                    uiHandler.removeCallbacks(hideControlsTask);
                    setControlsVisible(true);
                }
            }

            @Override
            public void onTracksChanged(@NonNull Tracks tracks) {
                extractAvailableQualities();
            }

            @Override
            public void onVideoSizeChanged(@NonNull VideoSize videoSize) {
                if (videoSize.height > 0) {
                    activeAutoHeight = videoSize.height;
                    if (availableQualities.isEmpty()) {
                        availableQualities.add(new QualityOption(videoSize.width, videoSize.height, videoSize.height + "p"));
                    }
                }
            }

            @Override
            public void onPlayerError(@NonNull PlaybackException error) {
                if (retryCount[0] < 3) {
                    retryCount[0]++;
                    loader.setVisibility(View.VISIBLE);
                    btnCenterPlayPause.setVisibility(View.GONE);
                    uiHandler.postDelayed(() -> {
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
    }

    private void toggleFullscreen() {
        if (!isFullscreen) {
            setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE);
        } else {
            setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_PORTRAIT);
        }
    }

    @Override
    public void onBackPressed() {
        if (isFullscreen) {
            toggleFullscreen();
            return;
        }
        super.onBackPressed();
    }

    @Override
    public void onConfigurationChanged(@NonNull Configuration newConfig) {
        super.onConfigurationChanged(newConfig);
        isFullscreen = newConfig.orientation == Configuration.ORIENTATION_LANDSCAPE;
        WindowInsetsControllerCompat controller = WindowCompat.getInsetsController(getWindow(), getWindow().getDecorView());

        btnBarFullscreen.setImageResource(isFullscreen ? R.drawable.ic_fullscreen_exit : R.drawable.ic_fullscreen);

        if (isFullscreen) {
            playerStatusSpacer.setVisibility(View.GONE);
            infoScroll.setVisibility(View.GONE);
            ViewGroup.LayoutParams lp = videoContainer.getLayoutParams();
            lp.height = ViewGroup.LayoutParams.MATCH_PARENT;
            videoContainer.setLayoutParams(lp);
            if (controller != null) {
                controller.hide(WindowInsetsCompat.Type.systemBars());
                controller.setSystemBarsBehavior(WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
            }
        } else {
            playerStatusSpacer.setVisibility(View.VISIBLE);
            infoScroll.setVisibility(View.VISIBLE);
            ViewGroup.LayoutParams lp = videoContainer.getLayoutParams();
            lp.height = (int) (240 * getResources().getDisplayMetrics().density);
            videoContainer.setLayoutParams(lp);
            if (controller != null) {
                controller.show(WindowInsetsCompat.Type.systemBars());
            }
            ViewCompat.requestApplyInsets(playerStatusSpacer);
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

    private int dp(int val) {
        return Math.round(val * getResources().getDisplayMetrics().density);
    }

    private String formatDurationSec(int sec) {
        if (sec <= 0) return "HD";
        int h = sec / 3600;
        int m = (sec % 3600) / 60;
        int s = sec % 60;
        if (h > 0) {
            return String.format(Locale.US, "%d:%02d:%02d", h, m, s);
        }
        return String.format(Locale.US, "%d:%02d", m, s);
    }

    private void renderPlaylist(Models.VideoAuthorizeResponse auth) {
        if (playlistCard == null || playlistContainer == null) return;
        if (auth == null || auth.playlist == null || auth.playlist.lessons == null || auth.playlist.lessons.isEmpty()) {
            playlistCard.setVisibility(View.GONE);
            return;
        }
        playlistCard.setVisibility(View.VISIBLE);
        playlistContainer.removeAllViews();

        List<Models.PlaylistLesson> list = auth.playlist.lessons;
        String titleText = auth.playlist.title != null && !auth.playlist.title.isEmpty()
                ? auth.playlist.title
                : (auth.lesson != null ? auth.lesson.chapterTitle : "Lectures");
        if (tvPlaylistTitle != null) tvPlaylistTitle.setText(titleText);

        int activeIdx = 0;
        for (int i = 0; i < list.size(); i++) {
            if (list.get(i).id != null && list.get(i).id.equals(lessonId)) {
                activeIdx = i;
                break;
            }
        }
        if (tvPlaylistCount != null) {
            tvPlaylistCount.setText("Lesson " + (activeIdx + 1) + " of " + list.size());
        }

        for (int i = 0; i < list.size(); i++) {
            Models.PlaylistLesson item = list.get(i);
            boolean isActive = item.id != null && item.id.equals(lessonId);
            final int lessonIndex = i + 1;

            LinearLayout row = new LinearLayout(this);
            row.setOrientation(LinearLayout.HORIZONTAL);
            row.setGravity(Gravity.CENTER_VERTICAL);
            row.setPadding(dp(8), dp(8), dp(10), dp(8));
            LinearLayout.LayoutParams rowLp = new LinearLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
            rowLp.bottomMargin = dp(8);
            row.setLayoutParams(rowLp);

            GradientDrawable rowBg = new GradientDrawable();
            rowBg.setCornerRadius(dp(12));
            if (isActive) {
                rowBg.setColor(Color.parseColor("#124552"));
                rowBg.setStroke(dp(1), Color.parseColor("#662DD4BF"));
            } else {
                rowBg.setColor(Color.parseColor("#0DFFFFFF"));
            }
            row.setBackground(rowBg);

            // 16:9 Thumbnail Frame
            FrameLayout thumbFrame = new FrameLayout(this);
            LinearLayout.LayoutParams thumbLp = new LinearLayout.LayoutParams(dp(122), dp(68));
            thumbLp.setMarginEnd(dp(12));
            thumbFrame.setLayoutParams(thumbLp);
            thumbFrame.setClipToOutline(true);
            GradientDrawable thumbBg = new GradientDrawable();
            thumbBg.setColor(Color.parseColor("#0F172A"));
            thumbBg.setCornerRadius(dp(8));
            thumbFrame.setBackground(thumbBg);

            ImageView ivThumb = new ImageView(this);
            ivThumb.setLayoutParams(new FrameLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
            ivThumb.setScaleType(ImageView.ScaleType.CENTER_CROP);
            String rawThumb = item.thumbnailUrl != null && !item.thumbnailUrl.isEmpty()
                    ? item.thumbnailUrl
                    : auth.playlist.courseThumbnailUrl;
            if (rawThumb != null && !rawThumb.isEmpty()) {
                Glide.with(this).load(ApiClient.resolveUrl(rawThumb)).centerCrop().into(ivThumb);
            }
            thumbFrame.addView(ivThumb);

            if (isActive) {
                ImageView ivPlay = new ImageView(this);
                FrameLayout.LayoutParams playLp = new FrameLayout.LayoutParams(dp(28), dp(28), Gravity.CENTER);
                ivPlay.setLayoutParams(playLp);
                ivPlay.setImageResource(R.drawable.ic_play);
                ivPlay.setColorFilter(Color.WHITE);
                ivPlay.setPadding(dp(6), dp(6), dp(6), dp(6));
                GradientDrawable playCircle = new GradientDrawable();
                playCircle.setShape(GradientDrawable.OVAL);
                playCircle.setColor(Color.parseColor("#99000000"));
                ivPlay.setBackground(playCircle);
                thumbFrame.addView(ivPlay);
            }

            TextView tvDur = new TextView(this);
            tvDur.setText(formatDurationSec(item.durationSec));
            tvDur.setTextColor(Color.WHITE);
            tvDur.setTextSize(10f);
            tvDur.setTypeface(null, Typeface.BOLD);
            tvDur.setPadding(dp(5), dp(2), dp(5), dp(2));
            GradientDrawable durBg = new GradientDrawable();
            durBg.setColor(Color.parseColor("#CC000000"));
            durBg.setCornerRadius(dp(4));
            tvDur.setBackground(durBg);
            FrameLayout.LayoutParams durLp = new FrameLayout.LayoutParams(
                    ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT,
                    Gravity.BOTTOM | Gravity.END);
            durLp.setMargins(0, 0, dp(4), dp(4));
            tvDur.setLayoutParams(durLp);
            thumbFrame.addView(tvDur);

            row.addView(thumbFrame);

            // Text Column
            LinearLayout textCol = new LinearLayout(this);
            textCol.setOrientation(LinearLayout.VERTICAL);
            textCol.setLayoutParams(new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f));

            TextView tvItemTitle = new TextView(this);
            tvItemTitle.setText(item.title != null ? item.title : "Lesson " + lessonIndex);
            tvItemTitle.setTextColor(Color.WHITE);
            tvItemTitle.setTextSize(13f);
            tvItemTitle.setTypeface(null, Typeface.BOLD);
            tvItemTitle.setMaxLines(2);
            tvItemTitle.setEllipsize(TextUtils.TruncateAt.END);
            textCol.addView(tvItemTitle);

            TextView tvStatus = new TextView(this);
            if (isActive) {
                tvStatus.setText("Now playing");
                tvStatus.setTextColor(Color.parseColor("#99F6E4"));
            } else if (item.isLocked) {
                tvStatus.setText("Lesson " + lessonIndex + " · Enroll to unlock");
                tvStatus.setTextColor(Color.parseColor("#FCD34D"));
            } else {
                tvStatus.setText("Lesson " + lessonIndex);
                tvStatus.setTextColor(Color.parseColor("#94A3B8"));
            }
            tvStatus.setTextSize(11.5f);
            tvStatus.setPadding(0, dp(4), 0, 0);
            textCol.addView(tvStatus);

            row.addView(textCol);

            row.setOnClickListener(v -> {
                if (isActive) return;
                if (item.isLocked) {
                    Toast.makeText(this, "Enroll in this course to watch this lecture.", Toast.LENGTH_SHORT).show();
                    return;
                }
                loadLesson(item.id, item.title);
            });

            playlistContainer.addView(row);
        }
    }

    private void showError(String msg) {
        loader.setVisibility(View.GONE);
        tvError.setText(msg);
        tvError.setVisibility(View.VISIBLE);
    }

    private void releasePlayer() {
        uiHandler.removeCallbacks(uiTickTask);
        uiHandler.removeCallbacks(progressSyncTask);
        uiHandler.removeCallbacks(hideControlsTask);
        if (player != null) {
            syncProgress(false);
            player.release();
            player = null;
        }
        trackSelector = null;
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
