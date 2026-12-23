package com.learnix.app.ui.player;

import android.Manifest;
import android.annotation.SuppressLint;
import android.app.AlertDialog;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.ActivityInfo;
import android.content.pm.PackageManager;
import android.content.res.Configuration;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.text.TextUtils;
import android.view.GestureDetector;
import android.view.Gravity;
import android.view.MotionEvent;
import android.view.View;
import android.view.ViewGroup;
import android.widget.EditText;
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
import androidx.core.app.ActivityCompat;
import androidx.core.content.ContextCompat;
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

import com.bumptech.glide.Glide;
import com.google.android.material.bottomsheet.BottomSheetDialog;
import com.google.android.material.snackbar.Snackbar;
import com.learnix.app.BuildConfig;
import com.learnix.app.LearnixNativeCore;
import com.learnix.app.R;
import com.learnix.app.core.ApiClient;
import com.learnix.app.core.DeviceCrypto;
import com.learnix.app.core.ForceUpdateManager;
import com.learnix.app.core.OfflineDownloadService;
import com.learnix.app.core.OfflineVaultManager;
import com.learnix.app.core.ThemeManager;
import com.learnix.app.core.UiInsets;
import com.learnix.app.data.Models;
import com.learnix.app.ui.MainActivity;
import com.learnix.app.ui.auth.AuthActivity;
import com.learnix.app.ui.widget.AnimatedDownloadRingView;

import java.io.File;
import java.text.SimpleDateFormat;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Date;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.TimeZone;

import okhttp3.OkHttpClient;

/**
 * YouTube-Style Native Media3 ExoPlayer & Watch Experience:
 * - Clean top-free video player with center Play/Pause, double-tap left/right 10s seek,
 *   frosted bottom control bar, Quality/Speed settings, and Fullscreen toggle.
 * - Below video: Title -> Views · Likes · Posted Ago + ...more (expandable description) ->
 *   Learnix Logo & Name + Like Button + Download Icon on one clean row ->
 *   Collapsible YouTube-style Lesson Playlist (minimize & full open) ->
 *   YouTube-style Comments preview card & BottomSheet.
 * - Clicking Download opens a Premium Quality Selector BottomSheet and launches
 *   OfflineDownloadService (Notification Bar progress + screen-off/minimized background download).
 */
@OptIn(markerClass = UnstableApi.class)
public class VideoPlayerActivity extends AppCompatActivity {
    private static final int REQ_POST_NOTIFICATIONS = 701;
    private static final String PREFS_PLAYER = "learnix_player_prefs";
    private static final String KEY_PREFERRED_DL_QUALITY = "preferred_dl_quality";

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

    private static final class DownloadQualityChoice {
        final String quality;      // e.g. "1080p", "720p", "480p", "360p"
        final String badge;        // e.g. "Full HD", "HD", "Standard", "Saver"
        final String subtitle;
        final long estimatedBytes;

        DownloadQualityChoice(String quality, String badge, String subtitle, long estimatedBytes) {
            this.quality = quality;
            this.badge = badge;
            this.subtitle = subtitle;
            this.estimatedBytes = estimatedBytes;
        }
    }

    private String lessonId;
    private String offlineFileName;
    private String currentCourseTitle = "Learnix";
    private String currentLessonDesc = "";
    private String currentPostedAtIso = null;
    private int currentDurationSec = 0;
    private long currentFileSizeBytes = 0L;
    private boolean currentAllowDownload = true;
    private List<String> serverDeclaredQualities = new ArrayList<>();

    private int currentViewCount = 1;
    private int currentLikesCount = 0;
    private boolean isLikedByMe = false;
    private boolean likeRequestInFlight = false;
    private int currentCommentsCount = 0;
    private Models.LessonCommentItem latestComment = null;
    private boolean isDescriptionExpanded = false;
    private boolean isPlaylistExpanded = false;
    private boolean askedNotificationPermThisSession = false;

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

    // Below-player YouTube-style UI views
    private TextView tvError, tvFullTitle, tvLessonStats, tvSeeMoreBtn, tvFullDesc, tvShowLessBtn;
    private LinearLayout cardDescriptionBox;
    private LinearLayout btnLikeLesson, btnDownloadAction;
    private ImageView ivLikeIcon;
    private TextView tvLikeCount, tvDownloadPctLabel;
    private AnimatedDownloadRingView downloadRingView;

    // Collapsible playlist views
    private LinearLayout playlistWrapper, playlistMinimizedBar, playlistCard, playlistContainer;
    private TextView tvPlaylistMiniPrimary, tvPlaylistMiniSecondary;
    private TextView tvPlaylistTitle, tvPlaylistCount;
    private ImageView ivPlaylistMiniIcon, ivPlaylistExpandArrow;
    private ImageButton btnMinimizePlaylist;
    private SwitchCompat switchAutoplay;
    private boolean autoplayEnabled = true;

    // Comments card views
    private LinearLayout btnOpenCommentsCard;
    private TextView tvCommentsCount, tvCommentPreviewAvatar, tvCommentPreviewText;
    private ImageView ivCommentsCardIcon;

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

    private final OfflineDownloadService.Observer downloadObserver = new OfflineDownloadService.Observer() {
        @Override
        public void onDownloadsChanged(List<OfflineDownloadService.DownloadTaskState> activeTasks) {
            refreshDownloadActionVisual();
        }

        @Override
        public void onTaskCompleted(String completedLessonId, OfflineVaultManager.VaultEntry entry) {
            refreshDownloadActionVisual();
            if (lessonId != null && lessonId.equals(completedLessonId)) {
                showDownloadsSnackbar("Download complete (" + (entry.qualityLabel != null ? entry.qualityLabel : "HD") + ")");
            }
        }

        @Override
        public void onTaskFailed(String failedLessonId, String message) {
            refreshDownloadActionVisual();
            if (lessonId != null && lessonId.equals(failedLessonId)) {
                Toast.makeText(VideoPlayerActivity.this, message != null ? message : "Download interrupted", Toast.LENGTH_LONG).show();
            }
        }
    };

    @SuppressLint("ClickableViewAccessibility")
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        ThemeManager.applySavedTheme(this);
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

        tvError = findViewById(R.id.tvPlayerError);
        tvFullTitle = findViewById(R.id.tvLessonFullTitle);
        tvLessonStats = findViewById(R.id.tvLessonStats);
        tvSeeMoreBtn = findViewById(R.id.tvSeeMoreBtn);
        cardDescriptionBox = findViewById(R.id.cardDescriptionBox);
        tvFullDesc = findViewById(R.id.tvLessonFullDesc);
        tvShowLessBtn = findViewById(R.id.tvShowLessBtn);

        btnLikeLesson = findViewById(R.id.btnLikeLesson);
        ivLikeIcon = findViewById(R.id.ivLikeIcon);
        tvLikeCount = findViewById(R.id.tvLikeCount);
        btnDownloadAction = findViewById(R.id.btnDownloadAction);
        downloadRingView = findViewById(R.id.downloadRingView);
        tvDownloadPctLabel = findViewById(R.id.tvDownloadPctLabel);

        playlistWrapper = findViewById(R.id.playlistWrapper);
        playlistMinimizedBar = findViewById(R.id.playlistMinimizedBar);
        playlistCard = findViewById(R.id.playlistCard);
        playlistContainer = findViewById(R.id.playlistContainer);
        tvPlaylistMiniPrimary = findViewById(R.id.tvPlaylistMiniPrimary);
        tvPlaylistMiniSecondary = findViewById(R.id.tvPlaylistMiniSecondary);
        ivPlaylistMiniIcon = findViewById(R.id.ivPlaylistMiniIcon);
        ivPlaylistExpandArrow = findViewById(R.id.ivPlaylistExpandArrow);
        tvPlaylistTitle = findViewById(R.id.tvPlaylistTitle);
        tvPlaylistCount = findViewById(R.id.tvPlaylistCount);
        btnMinimizePlaylist = findViewById(R.id.btnMinimizePlaylist);
        switchAutoplay = findViewById(R.id.switchAutoplay);
        View playlistHeaderTitleClick = findViewById(R.id.playlistHeaderTitleClick);

        btnOpenCommentsCard = findViewById(R.id.btnOpenCommentsCard);
        tvCommentsCount = findViewById(R.id.tvCommentsCount);
        tvCommentPreviewAvatar = findViewById(R.id.tvCommentPreviewAvatar);
        tvCommentPreviewText = findViewById(R.id.tvCommentPreviewText);
        ivCommentsCardIcon = findViewById(R.id.ivCommentsCardIcon);

        styleStaticThemeElements();

        tvSeeMoreBtn.setOnClickListener(v -> setDescriptionExpanded(true));
        tvShowLessBtn.setOnClickListener(v -> setDescriptionExpanded(false));
        btnLikeLesson.setOnClickListener(v -> toggleLessonLike());
        btnDownloadAction.setOnClickListener(v -> onDownloadIconClicked());

        playlistMinimizedBar.setOnClickListener(v -> setPlaylistExpanded(true));
        btnMinimizePlaylist.setOnClickListener(v -> setPlaylistExpanded(false));
        if (playlistHeaderTitleClick != null) {
            playlistHeaderTitleClick.setOnClickListener(v -> setPlaylistExpanded(false));
        }
        if (switchAutoplay != null) {
            switchAutoplay.setChecked(autoplayEnabled);
            switchAutoplay.setOnCheckedChangeListener((buttonView, isChecked) -> autoplayEnabled = isChecked);
        }

        btnOpenCommentsCard.setOnClickListener(v -> showCommentsBottomSheet());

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

        lessonId = getIntent().getStringExtra("lessonId");
        String title = getIntent().getStringExtra("lessonTitle");
        offlineFileName = getIntent().getStringExtra("offlineFileName");

        if (title != null) {
            tvFullTitle.setText(title);
        }

        if (offlineFileName != null && !offlineFileName.isEmpty()) {
            btnLikeLesson.setVisibility(View.GONE);
            btnDownloadAction.setVisibility(View.GONE);
            btnOpenCommentsCard.setVisibility(View.GONE);
            tvLessonStats.setText("Offline Vault Playback");
            playOfflineVaultLesson();
        } else if (lessonId != null && !lessonId.isEmpty()) {
            refreshLikeVisual();
            refreshDownloadActionVisual();
            refreshCommentsCardVisual();
            loadLesson(lessonId, title);
        } else {
            finish();
        }
    }

    @Override
    protected void onStart() {
        super.onStart();
        OfflineDownloadService.addObserver(downloadObserver);
        refreshDownloadActionVisual();
    }

    private void styleStaticThemeElements() {
        int textPrimary = ContextCompat.getColor(this, R.color.text_primary);
        int textMuted = ContextCompat.getColor(this, R.color.text_muted);
        int brandIndigo = ContextCompat.getColor(this, R.color.brand_indigo);

        if (downloadRingView != null) {
            downloadRingView.setIdleIconColor(textPrimary);
        }
        if (ivPlaylistMiniIcon != null) {
            ivPlaylistMiniIcon.setColorFilter(brandIndigo);
        }
        if (ivPlaylistExpandArrow != null) {
            ivPlaylistExpandArrow.setColorFilter(textMuted);
        }
        if (ivCommentsCardIcon != null) {
            ivCommentsCardIcon.setColorFilter(textMuted);
        }
        if (tvCommentPreviewAvatar != null) {
            GradientDrawable avBg = new GradientDrawable();
            avBg.setShape(GradientDrawable.OVAL);
            avBg.setColor(Color.parseColor("#4F46E5"));
            tvCommentPreviewAvatar.setBackground(avBg);
        }
        if (playlistCard != null) {
            GradientDrawable cardBg = new GradientDrawable();
            cardBg.setColor(Color.parseColor("#141519"));
            cardBg.setCornerRadius(dp(16));
            cardBg.setStroke(dp(1), Color.parseColor("#24FFFFFF"));
            playlistCard.setBackground(cardBg);
        }
        if (btnDownloadAction != null) {
            GradientDrawable dlPill = new GradientDrawable();
            dlPill.setCornerRadius(dp(18));
            dlPill.setColor(ContextCompat.getColor(this, R.color.bg_surface_elevated));
            dlPill.setStroke(dp(1), ContextCompat.getColor(this, R.color.bg_card_stroke));
            btnDownloadAction.setBackground(dlPill);
        }
    }

    private void setDescriptionExpanded(boolean expanded) {
        boolean hasDesc = currentLessonDesc != null && !currentLessonDesc.trim().isEmpty();
        isDescriptionExpanded = hasDesc && expanded;
        if (tvSeeMoreBtn != null) {
            tvSeeMoreBtn.setVisibility((hasDesc && !isDescriptionExpanded) ? View.VISIBLE : View.GONE);
        }
        if (cardDescriptionBox != null) {
            cardDescriptionBox.setVisibility(isDescriptionExpanded ? View.VISIBLE : View.GONE);
        }
    }

    private void setPlaylistExpanded(boolean expanded) {
        isPlaylistExpanded = expanded;
        if (playlistMinimizedBar != null) {
            playlistMinimizedBar.setVisibility(expanded ? View.GONE : View.VISIBLE);
        }
        if (playlistCard != null) {
            playlistCard.setVisibility(expanded ? View.VISIBLE : View.GONE);
        }
    }

    private void refreshStatsRowVisual() {
        if (tvLessonStats == null) return;
        String viewsStr = formatCompactCount(currentViewCount) + " views";
        String likesStr = formatCompactCount(currentLikesCount) + " likes";
        String postedStr = formatRelativeTime(currentPostedAtIso);
        tvLessonStats.setText(viewsStr + "   " + likesStr + "   " + postedStr);

        boolean hasDesc = currentLessonDesc != null && !currentLessonDesc.trim().isEmpty();
        if (tvFullDesc != null) {
            tvFullDesc.setText(hasDesc ? currentLessonDesc.trim() : "");
        }
        setDescriptionExpanded(isDescriptionExpanded);
    }

    private void refreshLikeVisual() {
        if (btnLikeLesson == null || ivLikeIcon == null || tvLikeCount == null) return;
        GradientDrawable bg = new GradientDrawable();
        bg.setCornerRadius(dp(18));
        if (isLikedByMe) {
            bg.setColor(Color.parseColor("#4F46E5"));
            ivLikeIcon.setImageResource(R.drawable.ic_thumb_up_filled);
            ivLikeIcon.setColorFilter(Color.WHITE);
            tvLikeCount.setTextColor(Color.WHITE);
        } else {
            bg.setColor(ContextCompat.getColor(this, R.color.bg_surface_elevated));
            bg.setStroke(dp(1), ContextCompat.getColor(this, R.color.bg_card_stroke));
            ivLikeIcon.setImageResource(R.drawable.ic_thumb_up_outline);
            ivLikeIcon.setColorFilter(ContextCompat.getColor(this, R.color.text_primary));
            tvLikeCount.setTextColor(ContextCompat.getColor(this, R.color.text_primary));
        }
        btnLikeLesson.setBackground(bg);
        tvLikeCount.setText(currentLikesCount > 0 ? formatCompactCount(currentLikesCount) : "Like");
    }

    private void toggleLessonLike() {
        if (lessonId == null || lessonId.isEmpty() || likeRequestInFlight) return;
        if (!ApiClient.isLoggedIn()) {
            startActivity(new Intent(this, AuthActivity.class));
            return;
        }
        final boolean prevLiked = isLikedByMe;
        final int prevCount = currentLikesCount;

        isLikedByMe = !prevLiked;
        currentLikesCount = Math.max(0, prevCount + (isLikedByMe ? 1 : -1));
        btnLikeLesson.animate().scaleX(0.92f).scaleY(0.92f).setDuration(80)
                .withEndAction(() -> btnLikeLesson.animate().scaleX(1f).scaleY(1f).setDuration(120).start())
                .start();
        refreshLikeVisual();
        refreshStatsRowVisual();

        likeRequestInFlight = true;
        ApiClient.post("/video/lessons/" + lessonId + "/like", new HashMap<>(), Models.LessonLikeResponse.class,
                new ApiClient.Callback<Models.LessonLikeResponse>() {
                    @Override
                    public void onSuccess(Models.LessonLikeResponse res) {
                        likeRequestInFlight = false;
                        if (res != null) {
                            isLikedByMe = res.liked;
                            currentLikesCount = res.likesCount;
                            refreshLikeVisual();
                            refreshStatsRowVisual();
                        }
                    }

                    @Override
                    public void onError(String message, int statusCode) {
                        likeRequestInFlight = false;
                        isLikedByMe = prevLiked;
                        currentLikesCount = prevCount;
                        refreshLikeVisual();
                        refreshStatsRowVisual();
                    }
                });
    }

    private void refreshDownloadActionVisual() {
        if (btnDownloadAction == null || downloadRingView == null || tvDownloadPctLabel == null) return;
        if ((offlineFileName != null && !offlineFileName.isEmpty()) || !currentAllowDownload) {
            btnDownloadAction.setVisibility(View.GONE);
            return;
        }
        btnDownloadAction.setVisibility(View.VISIBLE);

        OfflineDownloadService.DownloadTaskState active = OfflineDownloadService.getTaskState(lessonId);
        if (active != null && (active.status == OfflineDownloadService.Status.QUEUED
                || active.status == OfflineDownloadService.Status.STARTING
                || active.status == OfflineDownloadService.Status.DOWNLOADING)) {
            int pct = Math.max(0, Math.min(99, active.progressPercent));
            downloadRingView.setStateAndProgress(AnimatedDownloadRingView.STATE_DOWNLOADING, pct);
            tvDownloadPctLabel.setVisibility(View.VISIBLE);
            tvDownloadPctLabel.setText(pct > 0 ? (pct + "%") : "...");
        } else if (lessonId != null && OfflineVaultManager.isDownloaded(this, lessonId)) {
            downloadRingView.setStateAndProgress(AnimatedDownloadRingView.STATE_COMPLETED, 100);
            tvDownloadPctLabel.setVisibility(View.GONE);
        } else {
            downloadRingView.setIdleIconColor(ContextCompat.getColor(this, R.color.text_primary));
            downloadRingView.setStateAndProgress(AnimatedDownloadRingView.STATE_IDLE, 0);
            tvDownloadPctLabel.setVisibility(View.GONE);
        }
    }

    private void onDownloadIconClicked() {
        if (lessonId == null || lessonId.isEmpty()) return;
        if (!ApiClient.isLoggedIn()) {
            Toast.makeText(this, "Please sign in to download lessons.", Toast.LENGTH_SHORT).show();
            startActivity(new Intent(this, AuthActivity.class));
            return;
        }

        // Case 1: Currently downloading in background -> show live status & option to view in Downloads or cancel
        OfflineDownloadService.DownloadTaskState active = OfflineDownloadService.getTaskState(lessonId);
        if (active != null && (active.status == OfflineDownloadService.Status.QUEUED
                || active.status == OfflineDownloadService.Status.STARTING
                || active.status == OfflineDownloadService.Status.DOWNLOADING)) {
            showActiveDownloadSheet(active);
            return;
        }

        // Case 2: Already downloaded -> show saved offline info & option to open Downloads or delete
        OfflineVaultManager.VaultEntry existing = OfflineVaultManager.getEntry(this, lessonId);
        if (existing != null) {
            showCompletedDownloadSheet(existing);
            return;
        }

        // Case 3: Show Premium Quality Selection Bottom Sheet
        showDownloadQualitySheet();
    }

    private List<DownloadQualityChoice> buildDownloadQualityChoices() {
        Set<Integer> heights = new LinkedHashSet<>();
        extractAvailableQualities();
        for (QualityOption q : availableQualities) {
            if (q.height >= 240) heights.add(q.height);
        }
        if (serverDeclaredQualities != null) {
            for (String s : serverDeclaredQualities) {
                if (s == null) continue;
                String digits = s.replaceAll("[^0-9]", "");
                if (!digits.isEmpty()) {
                    try {
                        int h = Integer.parseInt(digits);
                        if (h >= 240) heights.add(h);
                    } catch (Exception ignored) {}
                }
            }
        }
        if (heights.isEmpty()) {
            heights.add(1080);
            heights.add(720);
            heights.add(480);
            heights.add(360);
        }

        List<Integer> sorted = new ArrayList<>(heights);
        Collections.sort(sorted, Collections.reverseOrder());

        // Estimate realistic sizes per quality tier using durationSec & base asset bytes
        int dur = currentDurationSec > 0
                ? currentDurationSec
                : (player != null && player.getDuration() > 0 ? (int) (player.getDuration() / 1000L) : 900);

        List<DownloadQualityChoice> choices = new ArrayList<>();
        for (int h : sorted) {
            String qLabel = h + "p";
            String badge;
            String desc;
            long kbps;
            double ratio;
            if (h >= 1080) {
                badge = "Full HD";
                desc = "Crisp board & formula clarity";
                kbps = 2100L;
                ratio = 1.0;
            } else if (h >= 720) {
                badge = "HD";
                desc = "Recommended · Balanced clarity";
                kbps = 1150L;
                ratio = 0.58;
            } else if (h >= 480) {
                badge = "Standard";
                desc = "Fast download for mobile data";
                kbps = 680L;
                ratio = 0.36;
            } else {
                badge = "Saver";
                desc = "Lowest storage & data usage";
                kbps = 380L;
                ratio = 0.22;
            }
            long estBytes = currentFileSizeBytes > 1024 * 1024
                    ? Math.max(2L * 1024 * 1024, (long) (currentFileSizeBytes * ratio))
                    : Math.max(2L * 1024 * 1024, (dur * kbps * 1000L) / 8L);
            choices.add(new DownloadQualityChoice(qLabel, badge, desc, estBytes));
        }
        return choices;
    }

    private void showDownloadQualitySheet() {
        BottomSheetDialog sheet = new BottomSheetDialog(this);
        Context ctx = this;

        LinearLayout root = new LinearLayout(ctx);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setPadding(dp(20), dp(12), dp(20), dp(24));
        GradientDrawable sheetBg = new GradientDrawable();
        sheetBg.setColor(ContextCompat.getColor(ctx, R.color.bg_navy));
        sheetBg.setCornerRadii(new float[]{dp(24), dp(24), dp(24), dp(24), 0, 0, 0, 0});
        root.setBackground(sheetBg);

        // Drag handle pill
        View handle = new View(ctx);
        LinearLayout.LayoutParams handleLp = new LinearLayout.LayoutParams(dp(40), dp(4));
        handleLp.gravity = Gravity.CENTER_HORIZONTAL;
        handleLp.bottomMargin = dp(16);
        handle.setLayoutParams(handleLp);
        GradientDrawable hBg = new GradientDrawable();
        hBg.setCornerRadius(dp(2));
        hBg.setColor(ContextCompat.getColor(ctx, R.color.bg_card_stroke));
        handle.setBackground(hBg);
        root.addView(handle);

        // Title & Subtitle
        TextView tvTitle = new TextView(ctx);
        tvTitle.setText("Download quality");
        tvTitle.setTextColor(ContextCompat.getColor(ctx, R.color.text_primary));
        tvTitle.setTextSize(18f);
        tvTitle.setTypeface(null, Typeface.BOLD);
        root.addView(tvTitle);

        TextView tvSub = new TextView(ctx);
        String currentTitle = tvFullTitle.getText() != null ? tvFullTitle.getText().toString() : "Lesson";
        tvSub.setText(currentTitle);
        tvSub.setTextColor(ContextCompat.getColor(ctx, R.color.text_muted));
        tvSub.setTextSize(12.5f);
        tvSub.setMaxLines(1);
        tvSub.setEllipsize(TextUtils.TruncateAt.END);
        LinearLayout.LayoutParams subLp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        subLp.topMargin = dp(3);
        subLp.bottomMargin = dp(14);
        tvSub.setLayoutParams(subLp);
        root.addView(tvSub);

        List<DownloadQualityChoice> choices = buildDownloadQualityChoices();
        SharedPreferences prefs = getSharedPreferences(PREFS_PLAYER, MODE_PRIVATE);
        String savedPref = prefs.getString(KEY_PREFERRED_DL_QUALITY, "720p");

        final int[] selectedIndex = {0};
        for (int i = 0; i < choices.size(); i++) {
            if (choices.get(i).quality.equalsIgnoreCase(savedPref)) {
                selectedIndex[0] = i;
                break;
            }
        }

        final List<LinearLayout> optionCards = new ArrayList<>();
        final List<View> radioDots = new ArrayList<>();

        Runnable refreshSelectionUi = () -> {
            for (int i = 0; i < optionCards.size(); i++) {
                boolean sel = (i == selectedIndex[0]);
                GradientDrawable cBg = new GradientDrawable();
                cBg.setCornerRadius(dp(14));
                if (sel) {
                    cBg.setColor(Color.parseColor("#174F46E5"));
                    cBg.setStroke(dp(2), Color.parseColor("#4F46E5"));
                } else {
                    cBg.setColor(ContextCompat.getColor(ctx, R.color.bg_surface));
                    cBg.setStroke(dp(1), ContextCompat.getColor(ctx, R.color.bg_card_stroke));
                }
                optionCards.get(i).setBackground(cBg);

                GradientDrawable rBg = new GradientDrawable();
                rBg.setShape(GradientDrawable.OVAL);
                if (sel) {
                    rBg.setColor(Color.parseColor("#4F46E5"));
                    rBg.setStroke(dp(4), Color.parseColor("#C7D2FE"));
                } else {
                    rBg.setColor(Color.TRANSPARENT);
                    rBg.setStroke(dp(2), ContextCompat.getColor(ctx, R.color.text_muted));
                }
                radioDots.get(i).setBackground(rBg);
            }
        };

        for (int i = 0; i < choices.size(); i++) {
            final int idx = i;
            DownloadQualityChoice choice = choices.get(i);

            LinearLayout card = new LinearLayout(ctx);
            card.setOrientation(LinearLayout.HORIZONTAL);
            card.setGravity(Gravity.CENTER_VERTICAL);
            card.setPadding(dp(14), dp(12), dp(14), dp(12));
            LinearLayout.LayoutParams cLp = new LinearLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
            cLp.bottomMargin = dp(9);
            card.setLayoutParams(cLp);

            // Radio circle
            View dot = new View(ctx);
            LinearLayout.LayoutParams dotLp = new LinearLayout.LayoutParams(dp(20), dp(20));
            dotLp.setMarginEnd(dp(13));
            dot.setLayoutParams(dotLp);
            card.addView(dot);

            // Label + Badge + Subtitle
            LinearLayout mid = new LinearLayout(ctx);
            mid.setOrientation(LinearLayout.VERTICAL);
            mid.setLayoutParams(new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f));

            LinearLayout topLine = new LinearLayout(ctx);
            topLine.setOrientation(LinearLayout.HORIZONTAL);
            topLine.setGravity(Gravity.CENTER_VERTICAL);

            TextView tvQ = new TextView(ctx);
            tvQ.setText(choice.quality);
            tvQ.setTextColor(ContextCompat.getColor(ctx, R.color.text_primary));
            tvQ.setTextSize(15f);
            tvQ.setTypeface(null, Typeface.BOLD);
            topLine.addView(tvQ);

            TextView tvBadge = new TextView(ctx);
            tvBadge.setText(choice.badge);
            tvBadge.setTextSize(10.5f);
            tvBadge.setTypeface(null, Typeface.BOLD);
            tvBadge.setTextColor(Color.parseColor("#4F46E5"));
            tvBadge.setPadding(dp(7), dp(2), dp(7), dp(2));
            GradientDrawable bBg = new GradientDrawable();
            bBg.setCornerRadius(dp(6));
            bBg.setColor(Color.parseColor("#1A4F46E5"));
            tvBadge.setBackground(bBg);
            LinearLayout.LayoutParams bLp = new LinearLayout.LayoutParams(
                    ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT);
            bLp.setMarginStart(dp(8));
            tvBadge.setLayoutParams(bLp);
            topLine.addView(tvBadge);

            mid.addView(topLine);

            TextView tvDesc = new TextView(ctx);
            tvDesc.setText(choice.subtitle);
            tvDesc.setTextColor(ContextCompat.getColor(ctx, R.color.text_muted));
            tvDesc.setTextSize(11.5f);
            mid.addView(tvDesc);

            card.addView(mid);

            // Estimated size on right
            TextView tvSize = new TextView(ctx);
            tvSize.setText("~" + OfflineDownloadService.formatBytes(choice.estimatedBytes));
            tvSize.setTextColor(ContextCompat.getColor(ctx, R.color.text_secondary));
            tvSize.setTextSize(12.5f);
            tvSize.setTypeface(null, Typeface.BOLD);
            card.addView(tvSize);

            card.setOnClickListener(v -> {
                selectedIndex[0] = idx;
                refreshSelectionUi.run();
            });

            optionCards.add(card);
            radioDots.add(dot);
            root.addView(card);
        }

        refreshSelectionUi.run();

        // Gradient Download CTA Button
        TextView btnStart = new TextView(ctx);
        btnStart.setText("Download");
        btnStart.setTextColor(Color.WHITE);
        btnStart.setTextSize(15f);
        btnStart.setTypeface(null, Typeface.BOLD);
        btnStart.setGravity(Gravity.CENTER);
        btnStart.setBackgroundResource(R.drawable.bg_gradient_primary);
        LinearLayout.LayoutParams ctaLp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, dp(48));
        ctaLp.topMargin = dp(8);
        btnStart.setLayoutParams(ctaLp);
        btnStart.setOnClickListener(v -> {
            DownloadQualityChoice picked = choices.get(selectedIndex[0]);
            prefs.edit().putString(KEY_PREFERRED_DL_QUALITY, picked.quality).apply();
            sheet.dismiss();
            requestNotificationPermIfNeeded();
            String lTitle = tvFullTitle.getText() != null ? tvFullTitle.getText().toString() : "Lesson";
            OfflineDownloadService.enqueueDownload(
                    VideoPlayerActivity.this,
                    lessonId,
                    lTitle,
                    currentCourseTitle,
                    picked.quality,
                    picked.estimatedBytes
            );
            refreshDownloadActionVisual();
            showDownloadsSnackbar("Downloading in " + picked.quality + " · Continues in background");
        });
        root.addView(btnStart);

        sheet.setContentView(root);
        sheet.show();
    }

    private void showActiveDownloadSheet(OfflineDownloadService.DownloadTaskState active) {
        BottomSheetDialog sheet = new BottomSheetDialog(this);
        LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setPadding(dp(20), dp(18), dp(20), dp(24));
        GradientDrawable bg = new GradientDrawable();
        bg.setColor(ContextCompat.getColor(this, R.color.bg_navy));
        bg.setCornerRadii(new float[]{dp(24), dp(24), dp(24), dp(24), 0, 0, 0, 0});
        root.setBackground(bg);

        TextView tvH = new TextView(this);
        tvH.setText("Downloading · " + (active.qualityLabel != null ? active.qualityLabel : "HD") + " (" + active.progressPercent + "%)");
        tvH.setTextColor(ContextCompat.getColor(this, R.color.text_primary));
        tvH.setTextSize(17f);
        tvH.setTypeface(null, Typeface.BOLD);
        root.addView(tvH);

        TextView tvS = new TextView(this);
        tvS.setText("Background download stays active even if you minimize the app or turn off the screen.");
        tvS.setTextColor(ContextCompat.getColor(this, R.color.text_muted));
        tvS.setTextSize(12.5f);
        LinearLayout.LayoutParams sLp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        sLp.topMargin = dp(6);
        sLp.bottomMargin = dp(16);
        tvS.setLayoutParams(sLp);
        root.addView(tvS);

        TextView btnView = new TextView(this);
        btnView.setText("Open Downloads Page");
        btnView.setTextColor(Color.WHITE);
        btnView.setTextSize(14f);
        btnView.setTypeface(null, Typeface.BOLD);
        btnView.setGravity(Gravity.CENTER);
        btnView.setBackgroundResource(R.drawable.bg_gradient_primary);
        btnView.setLayoutParams(new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, dp(46)));
        btnView.setOnClickListener(v -> {
            sheet.dismiss();
            openDownloadsTab();
        });
        root.addView(btnView);

        TextView btnCancel = new TextView(this);
        btnCancel.setText("Cancel Download");
        btnCancel.setTextColor(ContextCompat.getColor(this, R.color.accent_rose));
        btnCancel.setTextSize(13.5f);
        btnCancel.setTypeface(null, Typeface.BOLD);
        btnCancel.setGravity(Gravity.CENTER);
        LinearLayout.LayoutParams cLp = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, dp(42));
        cLp.topMargin = dp(8);
        btnCancel.setLayoutParams(cLp);
        btnCancel.setOnClickListener(v -> {
            sheet.dismiss();
            OfflineDownloadService.cancelDownload(this, lessonId);
            refreshDownloadActionVisual();
        });
        root.addView(btnCancel);

        sheet.setContentView(root);
        sheet.show();
    }

    private void showCompletedDownloadSheet(OfflineVaultManager.VaultEntry entry) {
        BottomSheetDialog sheet = new BottomSheetDialog(this);
        LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setPadding(dp(20), dp(18), dp(20), dp(24));
        GradientDrawable bg = new GradientDrawable();
        bg.setColor(ContextCompat.getColor(this, R.color.bg_navy));
        bg.setCornerRadii(new float[]{dp(24), dp(24), dp(24), dp(24), 0, 0, 0, 0});
        root.setBackground(bg);

        String q = (entry.qualityLabel != null && !entry.qualityLabel.isEmpty()) ? entry.qualityLabel : "HD";
        TextView tvH = new TextView(this);
        tvH.setText("Saved Offline · " + q + " (" + OfflineDownloadService.formatBytes(entry.fileSizeBytes) + ")");
        tvH.setTextColor(ContextCompat.getColor(this, R.color.text_primary));
        tvH.setTextSize(17f);
        tvH.setTypeface(null, Typeface.BOLD);
        root.addView(tvH);

        TextView btnOpen = new TextView(this);
        btnOpen.setText("View in Downloads");
        btnOpen.setTextColor(Color.WHITE);
        btnOpen.setTextSize(14f);
        btnOpen.setTypeface(null, Typeface.BOLD);
        btnOpen.setGravity(Gravity.CENTER);
        btnOpen.setBackgroundResource(R.drawable.bg_gradient_primary);
        LinearLayout.LayoutParams oLp = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, dp(46));
        oLp.topMargin = dp(16);
        btnOpen.setLayoutParams(oLp);
        btnOpen.setOnClickListener(v -> {
            sheet.dismiss();
            openDownloadsTab();
        });
        root.addView(btnOpen);

        TextView btnRemove = new TextView(this);
        btnRemove.setText("Delete from Downloads");
        btnRemove.setTextColor(ContextCompat.getColor(this, R.color.accent_rose));
        btnRemove.setTextSize(13.5f);
        btnRemove.setTypeface(null, Typeface.BOLD);
        btnRemove.setGravity(Gravity.CENTER);
        LinearLayout.LayoutParams rLp = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, dp(42));
        rLp.topMargin = dp(8);
        btnRemove.setLayoutParams(rLp);
        btnRemove.setOnClickListener(v -> {
            sheet.dismiss();
            OfflineVaultManager.deleteEntry(this, lessonId);
            refreshDownloadActionVisual();
            Toast.makeText(this, "Removed from offline downloads", Toast.LENGTH_SHORT).show();
        });
        root.addView(btnRemove);

        sheet.setContentView(root);
        sheet.show();
    }

    private void requestNotificationPermIfNeeded() {
        if (Build.VERSION.SDK_INT >= 33 && !askedNotificationPermThisSession) {
            if (ContextCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS)
                    != PackageManager.PERMISSION_GRANTED) {
                askedNotificationPermThisSession = true;
                ActivityCompat.requestPermissions(
                        this,
                        new String[]{Manifest.permission.POST_NOTIFICATIONS},
                        REQ_POST_NOTIFICATIONS
                );
            }
        }
    }

    private void showDownloadsSnackbar(String text) {
        View anchor = findViewById(R.id.playerRoot);
        if (anchor == null) return;
        Snackbar.make(anchor, text, Snackbar.LENGTH_LONG)
                .setAction("View", v -> openDownloadsTab())
                .setActionTextColor(Color.parseColor("#38BDF8"))
                .show();
    }

    private void openDownloadsTab() {
        Intent i = new Intent(this, MainActivity.class);
        i.putExtra(MainActivity.EXTRA_OPEN_TAB, "downloads");
        i.addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        startActivity(i);
    }

    private void refreshCommentsCardVisual() {
        if (tvCommentsCount == null || tvCommentPreviewAvatar == null || tvCommentPreviewText == null) return;
        tvCommentsCount.setText(formatCompactCount(currentCommentsCount));
        if (latestComment != null && latestComment.content != null && !latestComment.content.trim().isEmpty()) {
            tvCommentPreviewAvatar.setText(firstInitial(latestComment.authorName));
            tvCommentPreviewText.setText(latestComment.content.trim());
            tvCommentPreviewText.setTextColor(ContextCompat.getColor(this, R.color.text_secondary));
        } else {
            Models.User me = ApiClient.getCachedUser();
            tvCommentPreviewAvatar.setText(firstInitial(me != null ? me.fullName : "L"));
            tvCommentPreviewText.setText("Add a comment...");
            tvCommentPreviewText.setTextColor(ContextCompat.getColor(this, R.color.text_muted));
        }
    }

    private void showCommentsBottomSheet() {
        if (lessonId == null || lessonId.isEmpty()) return;
        BottomSheetDialog sheet = new BottomSheetDialog(this);
        Context ctx = this;

        LinearLayout root = new LinearLayout(ctx);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setPadding(dp(16), dp(12), dp(16), dp(14));
        GradientDrawable bg = new GradientDrawable();
        bg.setColor(ContextCompat.getColor(ctx, R.color.bg_navy));
        bg.setCornerRadii(new float[]{dp(24), dp(24), dp(24), dp(24), 0, 0, 0, 0});
        root.setBackground(bg);

        // Header
        LinearLayout header = new LinearLayout(ctx);
        header.setOrientation(LinearLayout.HORIZONTAL);
        header.setGravity(Gravity.CENTER_VERTICAL);
        header.setPadding(dp(2), dp(2), dp(2), dp(10));

        TextView tvHeaderTitle = new TextView(ctx);
        tvHeaderTitle.setText("Comments · " + formatCompactCount(currentCommentsCount));
        tvHeaderTitle.setTextColor(ContextCompat.getColor(ctx, R.color.text_primary));
        tvHeaderTitle.setTextSize(16.5f);
        tvHeaderTitle.setTypeface(null, Typeface.BOLD);
        tvHeaderTitle.setLayoutParams(new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f));
        header.addView(tvHeaderTitle);

        ImageButton btnClose = new ImageButton(ctx);
        btnClose.setLayoutParams(new LinearLayout.LayoutParams(dp(34), dp(34)));
        btnClose.setImageResource(R.drawable.ic_close);
        btnClose.setColorFilter(ContextCompat.getColor(ctx, R.color.text_muted));
        btnClose.setBackgroundResource(R.drawable.bg_input_field);
        btnClose.setPadding(dp(8), dp(8), dp(8), dp(8));
        btnClose.setOnClickListener(v -> sheet.dismiss());
        header.addView(btnClose);
        root.addView(header);

        // Scrollable comments list
        ScrollView scroll = new ScrollView(ctx);
        int maxListH = (int) (getResources().getDisplayMetrics().heightPixels * 0.48f);
        scroll.setLayoutParams(new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, maxListH));

        LinearLayout listContainer = new LinearLayout(ctx);
        listContainer.setOrientation(LinearLayout.VERTICAL);
        listContainer.setPadding(0, dp(6), 0, dp(10));
        scroll.addView(listContainer);
        root.addView(scroll);

        final List<Models.LessonCommentItem> items = new ArrayList<>();

        final Runnable[] renderListRef = new Runnable[1];
        renderListRef[0] = () -> {
            listContainer.removeAllViews();
            tvHeaderTitle.setText("Comments · " + formatCompactCount(currentCommentsCount));
            if (items.isEmpty()) {
                TextView empty = new TextView(ctx);
                empty.setText("No comments yet. Be the first to comment!");
                empty.setTextColor(ContextCompat.getColor(ctx, R.color.text_muted));
                empty.setTextSize(13f);
                empty.setGravity(Gravity.CENTER);
                empty.setPadding(dp(12), dp(36), dp(12), dp(36));
                listContainer.addView(empty);
                return;
            }
            for (Models.LessonCommentItem c : items) {
                LinearLayout row = new LinearLayout(ctx);
                row.setOrientation(LinearLayout.HORIZONTAL);
                row.setPadding(dp(2), dp(8), dp(2), dp(8));

                TextView av = new TextView(ctx);
                LinearLayout.LayoutParams avLp = new LinearLayout.LayoutParams(dp(30), dp(30));
                avLp.setMarginEnd(dp(10));
                avLp.topMargin = dp(2);
                av.setLayoutParams(avLp);
                av.setGravity(Gravity.CENTER);
                av.setText(firstInitial(c.authorName));
                av.setTextColor(Color.WHITE);
                av.setTextSize(12f);
                av.setTypeface(null, Typeface.BOLD);
                GradientDrawable avCircle = new GradientDrawable();
                avCircle.setShape(GradientDrawable.OVAL);
                avCircle.setColor(Color.parseColor("#4F46E5"));
                av.setBackground(avCircle);
                row.addView(av);

                LinearLayout col = new LinearLayout(ctx);
                col.setOrientation(LinearLayout.VERTICAL);
                col.setLayoutParams(new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f));

                TextView meta = new TextView(ctx);
                String name = (c.authorName != null && !c.authorName.isEmpty()) ? c.authorName : "Student";
                meta.setText(name + "  ·  " + formatRelativeTime(c.createdAt));
                meta.setTextColor(ContextCompat.getColor(ctx, R.color.text_muted));
                meta.setTextSize(11.5f);
                meta.setTypeface(null, Typeface.BOLD);
                col.addView(meta);

                TextView body = new TextView(ctx);
                body.setText(c.content);
                body.setTextColor(ContextCompat.getColor(ctx, R.color.text_primary));
                body.setTextSize(13.5f);
                body.setPadding(0, dp(2), 0, 0);
                col.addView(body);

                row.addView(col);

                if (c.canDelete) {
                    ImageButton btnDel = new ImageButton(ctx);
                    btnDel.setLayoutParams(new LinearLayout.LayoutParams(dp(30), dp(30)));
                    btnDel.setImageResource(R.drawable.ic_delete);
                    btnDel.setColorFilter(ContextCompat.getColor(ctx, R.color.text_muted));
                    btnDel.setBackgroundResource(android.R.color.transparent);
                    btnDel.setPadding(dp(6), dp(6), dp(6), dp(6));
                    btnDel.setOnClickListener(v -> {
                        ApiClient.delete("/video/lessons/" + lessonId + "/comments/" + c.id,
                                Models.DeleteCommentResponse.class,
                                new ApiClient.Callback<Models.DeleteCommentResponse>() {
                                    @Override
                                    public void onSuccess(Models.DeleteCommentResponse d) {
                                        items.remove(c);
                                        currentCommentsCount = d != null ? d.commentsCount : Math.max(0, items.size());
                                        latestComment = items.isEmpty() ? null : items.get(0);
                                        refreshCommentsCardVisual();
                                        renderListRef[0].run();
                                    }

                                    @Override
                                    public void onError(String message, int statusCode) {}
                                });
                    });
                    row.addView(btnDel);
                }

                listContainer.addView(row);
            }
        };

        // Loading indicator while fetching comments
        ProgressBar pbLoading = new ProgressBar(ctx);
        LinearLayout.LayoutParams pbLp = new LinearLayout.LayoutParams(dp(28), dp(28));
        pbLp.gravity = Gravity.CENTER_HORIZONTAL;
        pbLp.topMargin = dp(24);
        pbLoading.setLayoutParams(pbLp);
        listContainer.addView(pbLoading);

        // Composer row
        LinearLayout composer = new LinearLayout(ctx);
        composer.setOrientation(LinearLayout.HORIZONTAL);
        composer.setGravity(Gravity.CENTER_VERTICAL);
        composer.setPadding(0, dp(8), 0, 0);

        EditText etComment = new EditText(ctx);
        etComment.setLayoutParams(new LinearLayout.LayoutParams(0, dp(42), 1f));
        etComment.setHint(ApiClient.isLoggedIn() ? "Add a comment..." : "Sign in to comment...");
        etComment.setHintTextColor(ContextCompat.getColor(ctx, R.color.text_muted));
        etComment.setTextColor(ContextCompat.getColor(ctx, R.color.text_primary));
        etComment.setTextSize(13.5f);
        etComment.setPadding(dp(14), dp(8), dp(14), dp(8));
        etComment.setBackgroundResource(R.drawable.bg_input_field);
        etComment.setSingleLine(true);
        composer.addView(etComment);

        ImageButton btnSend = new ImageButton(ctx);
        LinearLayout.LayoutParams sendLp = new LinearLayout.LayoutParams(dp(40), dp(40));
        sendLp.setMarginStart(dp(8));
        btnSend.setLayoutParams(sendLp);
        btnSend.setImageResource(R.drawable.ic_send);
        btnSend.setColorFilter(Color.WHITE);
        btnSend.setPadding(dp(10), dp(10), dp(10), dp(10));
        GradientDrawable sendBg = new GradientDrawable();
        sendBg.setShape(GradientDrawable.OVAL);
        sendBg.setColor(Color.parseColor("#4F46E5"));
        btnSend.setBackground(sendBg);
        btnSend.setOnClickListener(v -> {
            if (!ApiClient.isLoggedIn()) {
                sheet.dismiss();
                startActivity(new Intent(this, AuthActivity.class));
                return;
            }
            String txt = etComment.getText() != null ? etComment.getText().toString().trim() : "";
            if (txt.isEmpty()) return;
            btnSend.setEnabled(false);
            Map<String, Object> body = new HashMap<>();
            body.put("content", txt);
            ApiClient.post("/video/lessons/" + lessonId + "/comments", body, Models.PostCommentResponse.class,
                    new ApiClient.Callback<Models.PostCommentResponse>() {
                        @Override
                        public void onSuccess(Models.PostCommentResponse res) {
                            btnSend.setEnabled(true);
                            etComment.setText("");
                            if (res != null && res.comment != null) {
                                items.add(0, res.comment);
                                currentCommentsCount = res.commentsCount;
                                latestComment = res.comment;
                                refreshCommentsCardVisual();
                                renderListRef[0].run();
                            }
                        }

                        @Override
                        public void onError(String message, int statusCode) {
                            btnSend.setEnabled(true);
                            Toast.makeText(ctx, message != null ? message : "Unable to post comment", Toast.LENGTH_SHORT).show();
                        }
                    });
        });
        composer.addView(btnSend);
        root.addView(composer);

        sheet.setContentView(root);
        sheet.show();

        // Load real comments from backend
        ApiClient.get("/video/lessons/" + lessonId + "/comments", Models.LessonCommentsResponse.class,
                new ApiClient.Callback<Models.LessonCommentsResponse>() {
                    @Override
                    public void onSuccess(Models.LessonCommentsResponse res) {
                        items.clear();
                        if (res != null && res.comments != null) {
                            items.addAll(res.comments);
                            currentCommentsCount = res.totalCount;
                            latestComment = items.isEmpty() ? null : items.get(0);
                            refreshCommentsCardVisual();
                        }
                        renderListRef[0].run();
                    }

                    @Override
                    public void onError(String message, int statusCode) {
                        renderListRef[0].run();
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
        this.isDescriptionExpanded = false;
        refreshDownloadActionVisual();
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
                            tvFullTitle.setText(auth.lesson.title);
                            currentCourseTitle = auth.lesson.courseTitle != null ? auth.lesson.courseTitle : "Learnix";
                            currentLessonDesc = auth.lesson.description != null ? auth.lesson.description : "";
                            currentPostedAtIso = auth.lesson.createdAt;
                            currentDurationSec = auth.lesson.durationSec;
                            currentFileSizeBytes = auth.lesson.fileSizeBytes;
                            currentAllowDownload = auth.lesson.allowDownload;
                            currentViewCount = Math.max(1, auth.lesson.viewCount);
                            currentLikesCount = Math.max(0, auth.lesson.likesCount);
                            isLikedByMe = auth.lesson.likedByMe;
                            currentCommentsCount = Math.max(0, auth.lesson.commentsCount);
                            latestComment = auth.lesson.latestComment;

                            refreshStatsRowVisual();
                            refreshLikeVisual();
                            refreshDownloadActionVisual();
                            refreshCommentsCardVisual();
                        }
                        serverDeclaredQualities = auth.playback.qualities != null
                                ? auth.playback.qualities
                                : new ArrayList<>();

                        prevLesson = auth.navigation != null ? auth.navigation.prevLesson : null;
                        nextLesson = auth.navigation != null ? auth.navigation.nextLesson : null;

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
            lp.height = (int) (236 * getResources().getDisplayMetrics().density);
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

    private static String formatCompactCount(int n) {
        int val = Math.max(0, n);
        if (val >= 1_000_000) {
            return String.format(Locale.US, "%.1fM", val / 1_000_000.0).replace(".0M", "M");
        }
        if (val >= 1_000) {
            return String.format(Locale.US, "%.1fK", val / 1_000.0).replace(".0K", "K");
        }
        return String.valueOf(val);
    }

    private static String formatRelativeTime(String iso) {
        if (iso == null || iso.isEmpty()) return "Recently";
        try {
            String clean = iso;
            int dot = clean.indexOf('.');
            if (dot > 0 && clean.endsWith("Z")) {
                clean = clean.substring(0, dot) + "Z";
            }
            SimpleDateFormat sdf = new SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss'Z'", Locale.US);
            sdf.setTimeZone(TimeZone.getTimeZone("UTC"));
            Date parsed = sdf.parse(clean);
            if (parsed == null) return "Recently";
            long diffSec = Math.max(0L, (System.currentTimeMillis() - parsed.getTime()) / 1000L);
            if (diffSec < 60) return "Just now";
            long mins = diffSec / 60L;
            if (mins < 60) return mins + "m ago";
            long hrs = mins / 60L;
            if (hrs < 24) return hrs + "h ago";
            long days = hrs / 24L;
            if (days < 7) return days + "d ago";
            if (days < 30) return (days / 7L) + "w ago";
            if (days < 365) return (days / 30L) + "mo ago";
            return (days / 365L) + "y ago";
        } catch (Exception e) {
            return "Recently";
        }
    }

    private static String firstInitial(String name) {
        if (name == null) return "L";
        String t = name.trim();
        return t.isEmpty() ? "L" : String.valueOf(Character.toUpperCase(t.charAt(0)));
    }

    private void renderPlaylist(Models.VideoAuthorizeResponse auth) {
        if (playlistWrapper == null || playlistContainer == null) return;
        if (auth == null || auth.playlist == null || auth.playlist.lessons == null || auth.playlist.lessons.isEmpty()) {
            playlistWrapper.setVisibility(View.GONE);
            return;
        }
        playlistWrapper.setVisibility(View.VISIBLE);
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

        // Minimized bar summary ("Next: <title>" + "<Playlist> · X/Y")
        Models.PlaylistLesson nextInList = (activeIdx + 1 < list.size()) ? list.get(activeIdx + 1) : null;
        if (tvPlaylistMiniPrimary != null) {
            tvPlaylistMiniPrimary.setText(nextInList != null && nextInList.title != null
                    ? ("Next: " + nextInList.title)
                    : titleText);
        }
        if (tvPlaylistMiniSecondary != null) {
            tvPlaylistMiniSecondary.setText(titleText + " · " + (activeIdx + 1) + "/" + list.size());
        }

        setPlaylistExpanded(isPlaylistExpanded);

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
            LinearLayout.LayoutParams thumbLp = new LinearLayout.LayoutParams(dp(116), dp(65));
            thumbLp.setMarginEnd(dp(11));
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
                FrameLayout.LayoutParams playLp = new FrameLayout.LayoutParams(dp(26), dp(26), Gravity.CENTER);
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
            tvStatus.setPadding(0, dp(3), 0, 0);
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
        OfflineDownloadService.removeObserver(downloadObserver);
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
