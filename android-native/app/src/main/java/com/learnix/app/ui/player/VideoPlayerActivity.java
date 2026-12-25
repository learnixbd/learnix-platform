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
import android.util.TypedValue;
import android.view.GestureDetector;
import android.view.Gravity;
import android.view.MotionEvent;
import android.view.View;
import android.view.ViewGroup;
import android.view.animation.DecelerateInterpolator;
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
import androidx.media3.common.MimeTypes;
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
import androidx.media3.extractor.DefaultExtractorsFactory;
import androidx.media3.extractor.ts.DefaultTsPayloadReaderFactory;
import androidx.media3.ui.PlayerView;

import com.bumptech.glide.Glide;
import com.google.android.material.bottomsheet.BottomSheetDialog;
import com.google.android.material.snackbar.Snackbar;
import com.learnix.app.BuildConfig;
import com.learnix.app.LearnixNativeCore;
import com.learnix.app.R;
import com.learnix.app.core.ApiClient;
import com.learnix.app.core.BrowserLauncher;
import com.learnix.app.core.DeviceCrypto;
import com.learnix.app.core.ForceUpdateManager;
import com.learnix.app.core.OfflineDownloadService;
import com.learnix.app.core.OfflineVaultManager;
import com.learnix.app.core.ThemeManager;
import com.learnix.app.core.UiInsets;
import com.learnix.app.core.VaultAesCtrDataSource;
import com.learnix.app.data.Models;
import com.learnix.app.ui.MainActivity;
import com.learnix.app.ui.auth.AuthActivity;
import com.learnix.app.ui.course.CourseEnrollActivity;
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

    private static final float[] SPEEDS = {0.25f, 0.5f, 0.75f, 1.0f, 1.25f, 1.5f, 1.75f, 2.0f, 2.5f, 3.0f, 4.0f};
    private static final String[] SPEED_LABELS = {
            "0.25×", "0.5×", "0.75×", "1×", "1.25×", "1.5×", "1.75×", "2×", "2.5×", "3×", "4×"
    };

    private static final int SETTINGS_NONE = 0;
    private static final int SETTINGS_MAIN = 1;
    private static final int SETTINGS_QUALITY = 2;
    private static final int SETTINGS_SPEED = 3;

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
    private String currentCourseSlug = null;
    private boolean currentAdsEnabled = false;
    private boolean currentAdRequired = false;
    private String currentAdGateToken = null;
    private int currentPaidPriceCents = 49900;
    private Models.AdCampaignPayload currentAdConfig = null;
    private FrameLayout prerollAdOverlay = null;
    private Runnable activePrerollTick = null;
    private boolean prerollAdPlaying = false;
    private boolean waitingForUpgradeReturn = false;
    private String currentThumbnailUrl = null;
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
    private boolean askedNotificationPermThisSession = false;

    private float currentSpeed = 1.0f;
    private boolean isMuted = false;
    private boolean isFullscreen = false;
    private boolean showRemainingTime = true;
    private boolean controlsVisible = true;
    private boolean isUserSeeking = false;
    private int selectedQualityHeight = -1; // -1 = Auto
    private int activeAutoHeight = 0;
    private int currentSettingsMode = SETTINGS_NONE;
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
    private LinearLayout playerSettingsGlassMenu;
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

    // Horizontal Side-by-Side CLASS PLAYLIST + NOTES & MATERIALS views
    private LinearLayout playlistWrapper, playlistContainer;
    private LinearLayout materialsSectionWrapper, materialsContainer;
    private TextView tvPlaylistTitle, tvPlaylistCount;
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
        if (player != null && player.isPlaying() && currentSettingsMode == SETTINGS_NONE) {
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
        playerSettingsGlassMenu = findViewById(R.id.playerSettingsGlassMenu);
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
        playlistContainer = findViewById(R.id.playlistContainer);
        tvPlaylistTitle = findViewById(R.id.tvPlaylistTitle);
        tvPlaylistCount = findViewById(R.id.tvPlaylistCount);
        switchAutoplay = findViewById(R.id.switchAutoplay);
        materialsSectionWrapper = findViewById(R.id.materialsSectionWrapper);
        materialsContainer = findViewById(R.id.materialsContainer);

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
                if (currentSettingsMode != SETTINGS_NONE) {
                    hideSettingsGlassMenu(true);
                    return true;
                }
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
        btnBarSettings.setOnClickListener(v -> toggleSettingsGlassMenu());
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

        if (downloadRingView != null) {
            downloadRingView.setIdleIconColor(textPrimary);
        }
        if (ivCommentsCardIcon != null) {
            ivCommentsCardIcon.setColorFilter(textMuted);
        }
        if (tvCommentPreviewAvatar != null) {
            GradientDrawable avBg = new GradientDrawable();
            avBg.setShape(GradientDrawable.OVAL);
            avBg.setColor(Color.parseColor("#1570EF"));
            tvCommentPreviewAvatar.setBackground(avBg);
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
            bg.setColor(Color.parseColor("#1570EF"));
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
                    currentThumbnailUrl,
                    currentDurationSec,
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
        if (!visible && currentSettingsMode != SETTINGS_NONE) {
            hideSettingsGlassMenu(false);
        }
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
        if (Math.abs(currentSpeed - (int) currentSpeed) < 0.01f) {
            return ((int) currentSpeed) + "×";
        }
        return currentSpeed + "×";
    }

    private void toggleSettingsGlassMenu() {
        if (currentSettingsMode != SETTINGS_NONE) {
            hideSettingsGlassMenu(true);
        } else {
            openSettingsGlassMenu(SETTINGS_MAIN);
        }
    }

    private void updateSettingsGearVisual() {
        if (btnBarSettings == null) return;
        boolean active = currentSettingsMode != SETTINGS_NONE;
        if (active) {
            GradientDrawable activePill = new GradientDrawable();
            activePill.setShape(GradientDrawable.OVAL);
            activePill.setColor(Color.parseColor("#ECE4E4E7"));
            btnBarSettings.setBackground(activePill);
            btnBarSettings.setColorFilter(Color.parseColor("#18181B"));
            btnBarSettings.animate().rotation(35f).setDuration(160).start();
        } else {
            TypedValue outVal = new TypedValue();
            getTheme().resolveAttribute(android.R.attr.selectableItemBackgroundBorderless, outVal, true);
            btnBarSettings.setBackgroundResource(outVal.resourceId);
            btnBarSettings.setColorFilter(Color.WHITE);
            btnBarSettings.animate().rotation(0f).setDuration(160).start();
        }
    }

    private void openSettingsGlassMenu(int mode) {
        if (playerSettingsGlassMenu == null) return;
        uiHandler.removeCallbacks(hideControlsTask);
        setControlsVisible(true);
        extractAvailableQualities();

        boolean wasHidden = (currentSettingsMode == SETTINGS_NONE || playerSettingsGlassMenu.getVisibility() != View.VISIBLE);
        currentSettingsMode = mode;
        updateSettingsGearVisual();
        renderSettingsGlassMenuContent(mode);

        playerSettingsGlassMenu.setVisibility(View.VISIBLE);
        if (wasHidden) {
            playerSettingsGlassMenu.setAlpha(0f);
            playerSettingsGlassMenu.setTranslationY(dp(10));
            playerSettingsGlassMenu.setScaleX(0.92f);
            playerSettingsGlassMenu.setScaleY(0.92f);
            playerSettingsGlassMenu.animate()
                    .alpha(1f)
                    .translationY(0f)
                    .scaleX(1f)
                    .scaleY(1f)
                    .setDuration(170)
                    .setInterpolator(new DecelerateInterpolator())
                    .start();
        }
    }

    private void hideSettingsGlassMenu(boolean restartHideTimer) {
        if (playerSettingsGlassMenu == null) return;
        currentSettingsMode = SETTINGS_NONE;
        updateSettingsGearVisual();
        if (playerSettingsGlassMenu.getVisibility() == View.VISIBLE) {
            playerSettingsGlassMenu.animate()
                    .alpha(0f)
                    .translationY(dp(8))
                    .scaleX(0.94f)
                    .scaleY(0.94f)
                    .setDuration(120)
                    .withEndAction(() -> {
                        if (currentSettingsMode == SETTINGS_NONE) {
                            playerSettingsGlassMenu.setVisibility(View.GONE);
                        }
                    })
                    .start();
        }
        if (restartHideTimer) {
            showControlsTemporarily();
        }
    }

    private void renderSettingsGlassMenuContent(int mode) {
        if (playerSettingsGlassMenu == null) return;
        playerSettingsGlassMenu.removeAllViews();

        ViewGroup.LayoutParams cardLp = playerSettingsGlassMenu.getLayoutParams();
        if (cardLp != null) {
            cardLp.width = dp(isFullscreen ? 224 : 206);
            playerSettingsGlassMenu.setLayoutParams(cardLp);
        }

        if (mode == SETTINGS_MAIN) {
            playerSettingsGlassMenu.addView(buildGlassMainRow(
                    "Quality",
                    getCurrentQualityDisplay(),
                    () -> openSettingsGlassMenu(SETTINGS_QUALITY)
            ));
            playerSettingsGlassMenu.addView(buildGlassMainRow(
                    "Playback speed",
                    getCurrentSpeedDisplay(),
                    () -> openSettingsGlassMenu(SETTINGS_SPEED)
            ));
            return;
        }

        // Submenu Header (Back chevron + title)
        String headerTitle = (mode == SETTINGS_QUALITY) ? "Quality" : "Playback speed";
        LinearLayout headerRow = new LinearLayout(this);
        headerRow.setOrientation(LinearLayout.HORIZONTAL);
        headerRow.setGravity(Gravity.CENTER_VERTICAL);
        headerRow.setPadding(dp(8), dp(7), dp(10), dp(7));
        headerRow.setClickable(true);
        headerRow.setFocusable(true);
        headerRow.setOnClickListener(v -> openSettingsGlassMenu(SETTINGS_MAIN));

        ImageView ivBack = new ImageView(this);
        LinearLayout.LayoutParams backLp = new LinearLayout.LayoutParams(dp(16), dp(16));
        backLp.setMarginEnd(dp(6));
        ivBack.setLayoutParams(backLp);
        ivBack.setImageResource(R.drawable.ic_chevron_left);
        ivBack.setColorFilter(Color.parseColor("#E6FFFFFF"));
        headerRow.addView(ivBack);

        TextView tvHeader = new TextView(this);
        tvHeader.setText(headerTitle);
        tvHeader.setTextColor(Color.parseColor("#F4F4F5"));
        tvHeader.setTextSize(12.5f);
        tvHeader.setTypeface(null, Typeface.BOLD);
        headerRow.addView(tvHeader);
        playerSettingsGlassMenu.addView(headerRow);

        View divider = new View(this);
        LinearLayout.LayoutParams divLp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, dp(1));
        divLp.bottomMargin = dp(4);
        divider.setLayoutParams(divLp);
        divider.setBackgroundColor(Color.parseColor("#22FFFFFF"));
        playerSettingsGlassMenu.addView(divider);

        ScrollView scroll = new ScrollView(this);
        scroll.setVerticalScrollBarEnabled(false);
        scroll.setOverScrollMode(View.OVER_SCROLL_NEVER);

        LinearLayout listCol = new LinearLayout(this);
        listCol.setOrientation(LinearLayout.VERTICAL);

        final View[] activePillHolder = new View[1];
        int itemCount = 0;

        if (mode == SETTINGS_QUALITY) {
            String autoLabel = activeAutoHeight > 0 ? "Auto (" + activeAutoHeight + "p)" : "Auto";
            boolean autoSel = (selectedQualityHeight <= 0);
            View autoRow = buildGlassOptionPill(autoLabel, null, autoSel, () -> {
                selectedQualityHeight = -1;
                if (trackSelector != null) {
                    trackSelector.setParameters(
                            trackSelector.buildUponParameters()
                                    .clearVideoSizeConstraints()
                                    .setForceHighestSupportedBitrate(false)
                    );
                }
                hideSettingsGlassMenu(true);
            });
            if (autoSel) activePillHolder[0] = autoRow;
            listCol.addView(autoRow);
            itemCount++;

            for (QualityOption q : availableQualities) {
                boolean sel = (selectedQualityHeight == q.height);
                final QualityOption chosen = q;
                View qRow = buildGlassOptionPill(q.label, null, sel, () -> {
                    selectedQualityHeight = chosen.height;
                    if (trackSelector != null) {
                        trackSelector.setParameters(
                                trackSelector.buildUponParameters()
                                        .setMaxVideoSize(chosen.width > 0 ? chosen.width : Integer.MAX_VALUE, chosen.height)
                                        .setMinVideoSize(0, chosen.height)
                        );
                    }
                    hideSettingsGlassMenu(true);
                });
                if (sel) activePillHolder[0] = qRow;
                listCol.addView(qRow);
                itemCount++;
            }
        } else {
            for (int i = 0; i < SPEEDS.length; i++) {
                final float rate = SPEEDS[i];
                String label = SPEED_LABELS[i];
                String badge = Math.abs(rate - 1.0f) < 0.01f ? "Normal" : null;
                boolean sel = Math.abs(currentSpeed - rate) < 0.01f;
                View sRow = buildGlassOptionPill(label, badge, sel, () -> {
                    currentSpeed = rate;
                    if (player != null) {
                        player.setPlaybackParameters(new PlaybackParameters(currentSpeed));
                    }
                    hideSettingsGlassMenu(true);
                });
                if (sel) activePillHolder[0] = sRow;
                listCol.addView(sRow);
                itemCount++;
            }
        }

        scroll.addView(listCol);
        int maxScrollH = dp(isFullscreen ? 196 : 128);
        int estimatedListH = itemCount * dp(38);
        LinearLayout.LayoutParams scrollLp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                estimatedListH > maxScrollH ? maxScrollH : ViewGroup.LayoutParams.WRAP_CONTENT
        );
        scroll.setLayoutParams(scrollLp);
        playerSettingsGlassMenu.addView(scroll);

        if (activePillHolder[0] != null && estimatedListH > maxScrollH) {
            scroll.post(() -> {
                int targetY = Math.max(0, activePillHolder[0].getTop() - (maxScrollH / 2) + dp(18));
                scroll.scrollTo(0, targetY);
            });
        }
    }

    private View buildGlassMainRow(String title, String value, Runnable onClick) {
        LinearLayout row = new LinearLayout(this);
        row.setOrientation(LinearLayout.HORIZONTAL);
        row.setGravity(Gravity.CENTER_VERTICAL);
        row.setPadding(dp(12), dp(10), dp(10), dp(10));
        row.setClickable(true);
        row.setFocusable(true);
        TypedValue ripple = new TypedValue();
        getTheme().resolveAttribute(android.R.attr.selectableItemBackground, ripple, true);
        row.setBackgroundResource(ripple.resourceId);

        TextView tvTitle = new TextView(this);
        tvTitle.setText(title);
        tvTitle.setTextColor(Color.WHITE);
        tvTitle.setTextSize(13.5f);
        tvTitle.setTypeface(null, Typeface.BOLD);
        tvTitle.setLayoutParams(new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f));
        row.addView(tvTitle);

        TextView tvVal = new TextView(this);
        tvVal.setText(value);
        tvVal.setTextColor(Color.parseColor("#CCFFFFFF"));
        tvVal.setTextSize(12.5f);
        row.addView(tvVal);

        ImageView ivArrow = new ImageView(this);
        LinearLayout.LayoutParams arrowLp = new LinearLayout.LayoutParams(dp(16), dp(16));
        arrowLp.setMarginStart(dp(4));
        ivArrow.setLayoutParams(arrowLp);
        ivArrow.setImageResource(R.drawable.ic_chevron_right);
        ivArrow.setColorFilter(Color.parseColor("#99FFFFFF"));
        row.addView(ivArrow);

        row.setOnClickListener(v -> onClick.run());
        return row;
    }

    private View buildGlassOptionPill(String label, String rightHint, boolean selected, Runnable onClick) {
        LinearLayout pill = new LinearLayout(this);
        pill.setOrientation(LinearLayout.HORIZONTAL);
        pill.setGravity(Gravity.CENTER_VERTICAL);
        pill.setPadding(dp(13), dp(8), dp(13), dp(8));
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        lp.topMargin = dp(1);
        lp.bottomMargin = dp(2);
        pill.setLayoutParams(lp);
        pill.setClickable(true);
        pill.setFocusable(true);

        if (selected) {
            GradientDrawable selBg = new GradientDrawable();
            selBg.setColor(Color.parseColor("#EBE4E4E7"));
            selBg.setCornerRadius(dp(10));
            pill.setBackground(selBg);
        } else {
            TypedValue ripple = new TypedValue();
            getTheme().resolveAttribute(android.R.attr.selectableItemBackground, ripple, true);
            pill.setBackgroundResource(ripple.resourceId);
        }

        TextView tvLabel = new TextView(this);
        tvLabel.setText(label);
        tvLabel.setTextColor(selected ? Color.parseColor("#141519") : Color.parseColor("#F4F4F5"));
        tvLabel.setTextSize(14f);
        tvLabel.setTypeface(null, selected ? Typeface.BOLD : Typeface.NORMAL);
        tvLabel.setLayoutParams(new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f));
        pill.addView(tvLabel);

        if (rightHint != null && !rightHint.isEmpty()) {
            TextView tvHint = new TextView(this);
            tvHint.setText(rightHint);
            tvHint.setTextColor(selected ? Color.parseColor("#52525B") : Color.parseColor("#80FFFFFF"));
            tvHint.setTextSize(11.5f);
            pill.addView(tvHint);
        }

        pill.setOnClickListener(v -> onClick.run());
        return pill;
    }

    private void playOfflineVaultLesson() {
        dismissPrerollAdOverlay(false);
        loader.setVisibility(View.VISIBLE);
        tvError.setVisibility(View.GONE);
        btnCenterPlayPause.setVisibility(View.GONE);
        if (playlistWrapper != null) playlistWrapper.setVisibility(View.GONE);
        if (materialsSectionWrapper != null) materialsSectionWrapper.setVisibility(View.GONE);

        final OfflineVaultManager.VaultEntry storedEntry = OfflineVaultManager.getEntry(this, lessonId);
        long serverNowMs = System.currentTimeMillis() + ApiClient.getServerClockOffsetMs();
        boolean offlineTrialExpired = storedEntry != null
                && storedEntry.trialExpiresAtMs > 0
                && serverNowMs >= storedEntry.trialExpiresAtMs;
        final boolean effectiveOfflineAds = storedEntry != null
                && (storedEntry.adsEnabled || offlineTrialExpired);

        if (storedEntry != null) {
            if (storedEntry.lessonTitle != null && !storedEntry.lessonTitle.isEmpty()) {
                tvFullTitle.setText(storedEntry.lessonTitle);
            }
            currentCourseTitle = (storedEntry.courseTitle != null && !storedEntry.courseTitle.isEmpty())
                    ? storedEntry.courseTitle
                    : "Learnix";
            currentCourseSlug = storedEntry.courseSlug;
            currentAdsEnabled = effectiveOfflineAds;
            currentPaidPriceCents = storedEntry.paidPriceCents > 0 ? storedEntry.paidPriceCents : 49900;
            String qPart = (storedEntry.qualityLabel != null && !storedEntry.qualityLabel.isEmpty())
                    ? storedEntry.qualityLabel
                    : "HD";
            String sizePart = OfflineDownloadService.formatBytes(storedEntry.fileSizeBytes);
            String tierPart = effectiveOfflineAds
                    ? "Free Plan"
                    : (storedEntry.trialExpiresAtMs > 0 ? "7-Day Trial" : "Ad-Free");
            tvLessonStats.setText(currentCourseTitle + "  ·  " + qPart + "  ·  " + sizePart + "  ·  " + tierPart);
        }

        final OfflineVaultManager.VaultEntry entry = storedEntry != null
                ? storedEntry
                : new OfflineVaultManager.VaultEntry();
        if (entry.lessonId == null || entry.lessonId.isEmpty()) {
            entry.lessonId = lessonId;
        }
        if (entry.fileName == null || entry.fileName.isEmpty()) {
            entry.fileName = offlineFileName;
        }
        final File encFile = new File(OfflineVaultManager.getVaultDir(this),
                entry.fileName != null ? entry.fileName : "");

        // Fast-path: Zero-temp-copy O(1) random-access AES-CTR streaming (<50ms YouTube-instant startup)
        ApiClient.runBackground(() -> {
            try {
                final OfflineVaultManager.Lxv2PlaybackMeta lxv2Meta =
                        OfflineVaultManager.openLxv2PlaybackMeta(this, entry);

                if (lxv2Meta != null) {
                    ApiClient.runMain(() -> {
                        if (isFinishing() || isDestroyed()) return;
                        startInstantVaultExoPlayer(encFile, lxv2Meta, effectiveOfflineAds);
                    });
                    return;
                }

                // Legacy LXV1 fallback only
                final File decrypted = OfflineVaultManager.decryptToTempCache(this, entry);
                tempDecryptedFile = decrypted;
                final String lowerName = decrypted.getName().toLowerCase(Locale.US);
                final String mimeType;
                if (lowerName.endsWith(".ts")) {
                    mimeType = MimeTypes.VIDEO_MP2T;
                } else if (lowerName.endsWith(".mkv") || lowerName.endsWith(".webm")) {
                    mimeType = MimeTypes.VIDEO_MATROSKA;
                } else {
                    mimeType = MimeTypes.VIDEO_MP4;
                }

                ApiClient.runMain(() -> {
                    if (isFinishing() || isDestroyed()) return;
                    releasePlayer();

                    DefaultExtractorsFactory extractorsFactory = new DefaultExtractorsFactory()
                            .setConstantBitrateSeekingEnabled(true)
                            .setTsExtractorFlags(
                                    DefaultTsPayloadReaderFactory.FLAG_ALLOW_NON_IDR_KEYFRAMES
                                            | DefaultTsPayloadReaderFactory.FLAG_DETECT_ACCESS_UNITS
                            );
                    DefaultMediaSourceFactory mediaSourceFactory =
                            new DefaultMediaSourceFactory(this, extractorsFactory);

                    DefaultLoadControl fastLocalLoadControl = new DefaultLoadControl.Builder()
                            .setBufferDurationsMs(15_000, 45_000, 100, 250)
                            .setPrioritizeTimeOverSizeThresholds(true)
                            .build();

                    trackSelector = new DefaultTrackSelector(this);
                    player = new ExoPlayer.Builder(this)
                            .setMediaSourceFactory(mediaSourceFactory)
                            .setLoadControl(fastLocalLoadControl)
                            .setTrackSelector(trackSelector)
                            .build();
                    playerView.setPlayer(player);
                    attachCommonPlayerListener(player, new int[]{0});

                    MediaItem item = new MediaItem.Builder()
                            .setUri(Uri.fromFile(decrypted))
                            .setMimeType(mimeType)
                            .build();
                    player.setMediaItem(item);
                    player.setPlaybackParameters(new PlaybackParameters(currentSpeed));
                    player.setVolume(isMuted ? 0f : 1f);
                    player.prepare();
                    boolean gateWithAd = effectiveOfflineAds;
                    player.setPlayWhenReady(!gateWithAd);
                    uiHandler.removeCallbacks(uiTickTask);
                    uiHandler.post(uiTickTask);
                    if (gateWithAd) {
                        showPrerollAdOverlay(null);
                    }
                });
            } catch (Exception e) {
                ApiClient.runMain(() -> showError("Unable to play this downloaded lesson. Please re-download it."));
            }
        });
    }

    private void startInstantVaultExoPlayer(
            File encFile,
            OfflineVaultManager.Lxv2PlaybackMeta lxv2Meta,
            boolean showAdBeforeStart
    ) {
        releasePlayer();

        DefaultExtractorsFactory extractorsFactory = new DefaultExtractorsFactory()
                .setConstantBitrateSeekingEnabled(true)
                .setTsExtractorFlags(
                        DefaultTsPayloadReaderFactory.FLAG_ALLOW_NON_IDR_KEYFRAMES
                                | DefaultTsPayloadReaderFactory.FLAG_DETECT_ACCESS_UNITS
                );
        VaultAesCtrDataSource.Factory vaultDataSourceFactory =
                new VaultAesCtrDataSource.Factory(encFile, lxv2Meta);
        DefaultMediaSourceFactory mediaSourceFactory =
                new DefaultMediaSourceFactory(vaultDataSourceFactory, extractorsFactory);

        // Ultra-low local flash buffer threshold (100ms) so offline videos render the first frame instantaneously
        DefaultLoadControl fastLocalLoadControl = new DefaultLoadControl.Builder()
                .setBufferDurationsMs(15_000, 50_000, 100, 250)
                .setBackBuffer(15_000, true)
                .setPrioritizeTimeOverSizeThresholds(true)
                .build();

        trackSelector = new DefaultTrackSelector(this);
        player = new ExoPlayer.Builder(this)
                .setMediaSourceFactory(mediaSourceFactory)
                .setLoadControl(fastLocalLoadControl)
                .setTrackSelector(trackSelector)
                .build();
        playerView.setPlayer(player);
        attachCommonPlayerListener(player, new int[]{0});

        Uri syntheticUri = Uri.parse("learnix-vault://lesson/" + Uri.encode(encFile.getName()) + lxv2Meta.containerExt);
        MediaItem item = new MediaItem.Builder()
                .setUri(syntheticUri)
                .setMimeType(lxv2Meta.mimeType)
                .build();
        player.setMediaItem(item);
        player.setPlaybackParameters(new PlaybackParameters(currentSpeed));
        player.setVolume(isMuted ? 0f : 1f);
        player.prepare();
        player.setPlayWhenReady(!showAdBeforeStart);

        uiHandler.removeCallbacks(uiTickTask);
        uiHandler.post(uiTickTask);
        if (showAdBeforeStart) {
            showPrerollAdOverlay(null);
        }
    }

    private void loadLesson(String targetLessonId, String fallbackTitle) {
        this.lessonId = targetLessonId;
        this.isDescriptionExpanded = false;
        dismissPrerollAdOverlay(false);
        hideSettingsGlassMenu(false);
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
                            currentCourseSlug = auth.lesson.courseSlug;
                            currentThumbnailUrl = auth.lesson.thumbnailUrl != null && !auth.lesson.thumbnailUrl.isEmpty()
                                    ? auth.lesson.thumbnailUrl
                                    : (auth.playlist != null ? auth.playlist.courseThumbnailUrl : null);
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

                        if (auth.savedPlaybackRate >= 0.25f && auth.savedPlaybackRate <= 4.0f) {
                            currentSpeed = auth.savedPlaybackRate;
                        }

                        currentAdsEnabled = auth.adsEnabled;
                        currentAdRequired = auth.adRequired || auth.adsEnabled;
                        currentAdGateToken = auth.adGateToken;
                        currentPaidPriceCents = auth.paidPriceCents > 0 ? auth.paidPriceCents : 49900;
                        currentAdConfig = auth.adConfig;
                        if (!auth.adsEnabled && !auth.trialActive && currentCourseSlug != null) {
                            OfflineVaultManager.markCourseAdFree(VideoPlayerActivity.this, currentCourseSlug);
                        }

                        renderPlaylist(auth);
                        renderMaterials(auth);

                        // Server-Enforced Ad Gate: stream remains hard-locked on server until ad completes & /video/ads/complete succeeds
                        if (currentAdRequired && currentAdGateToken != null && !currentAdGateToken.isEmpty()) {
                            loader.setVisibility(View.GONE);
                            showPrerollAdOverlay(auth);
                        } else {
                            unlockBsaAndPlay(auth);
                        }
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

    /**
     * Renders a YouTube-style skippable in-player pre-roll ad when enrolled on the Free (With Ads) tier.
     * For online streams (`pendingOnlineAuth != null`), verifies server-side elapsed time via `POST /video/ads/complete`
     * before calling `unlockBsaAndPlay` (preventing any client-side ad bypass).
     */
    private void showPrerollAdOverlay(final Models.VideoAuthorizeResponse pendingOnlineAuth) {
        dismissPrerollAdOverlay(false);
        if (videoContainer == null) return;

        prerollAdPlaying = true;
        final Models.AdCampaignPayload ad = currentAdConfig;
        final int skipSec = (ad != null && ad.skipAfterSec >= 3) ? ad.skipAfterSec : 5;
        final int totalSec = (ad != null && ad.durationSec > skipSec) ? ad.durationSec : 10;
        final int priceCents = currentPaidPriceCents > 0 ? currentPaidPriceCents : 49900;

        FrameLayout overlay = new FrameLayout(this);
        overlay.setClickable(true);
        overlay.setFocusable(true);
        GradientDrawable bg = new GradientDrawable(
                GradientDrawable.Orientation.TL_BR,
                new int[]{Color.parseColor("#060B1E"), Color.parseColor("#0E1A3D"), Color.parseColor("#1A1142")}
        );
        overlay.setBackground(bg);

        // Top-Left Ad countdown badge
        final TextView tvAdBadge = new TextView(this);
        tvAdBadge.setText("Ad · 0:" + String.format(Locale.US, "%02d", totalSec) + " · Sponsored");
        tvAdBadge.setTextColor(Color.parseColor("#FCD34D"));
        tvAdBadge.setTextSize(11f);
        tvAdBadge.setTypeface(null, Typeface.BOLD);
        tvAdBadge.setPadding(dp(11), dp(5), dp(11), dp(5));
        GradientDrawable badgeBg = new GradientDrawable();
        badgeBg.setColor(Color.parseColor("#AA000000"));
        badgeBg.setCornerRadius(dp(14));
        badgeBg.setStroke(dp(1), Color.parseColor("#66FBBF24"));
        tvAdBadge.setBackground(badgeBg);
        FrameLayout.LayoutParams badgeLp = new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT,
                Gravity.TOP | Gravity.START);
        badgeLp.setMargins(dp(12), dp(10), dp(12), 0);
        overlay.addView(tvAdBadge, badgeLp);

        // Center content column
        LinearLayout centerCol = new LinearLayout(this);
        centerCol.setOrientation(LinearLayout.VERTICAL);
        centerCol.setGravity(Gravity.CENTER);
        centerCol.setPadding(dp(20), dp(28), dp(20), dp(36));

        TextView tvHeadline = new TextView(this);
        tvHeadline.setText(ad != null && ad.headline != null
                ? ad.headline
                : "Watch 100% Ad-Free With TK Upgrade");
        tvHeadline.setTextColor(Color.WHITE);
        tvHeadline.setTextSize(15.5f);
        tvHeadline.setTypeface(null, Typeface.BOLD);
        tvHeadline.setGravity(Gravity.CENTER);
        tvHeadline.setMaxLines(2);
        tvHeadline.setEllipsize(TextUtils.TruncateAt.END);
        centerCol.addView(tvHeadline);

        TextView tvSub = new LinearLayout.LayoutParams(0, 0) != null ? new TextView(this) : new TextView(this);
        tvSub.setText(currentCourseTitle + " · Free Enrollment (Ad-Supported)");
        tvSub.setTextColor(Color.parseColor("#CBD5E1"));
        tvSub.setTextSize(12f);
        tvSub.setGravity(Gravity.CENTER);
        tvSub.setMaxLines(1);
        tvSub.setEllipsize(TextUtils.TruncateAt.END);
        LinearLayout.LayoutParams subLp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        subLp.topMargin = dp(4);
        tvSub.setLayoutParams(subLp);
        centerCol.addView(tvSub);

        if (currentCourseSlug != null && !currentCourseSlug.isEmpty()) {
            TextView btnRemoveAds = new TextView(this);
            btnRemoveAds.setText("Remove Ads · " + Models.formatPrice(priceCents));
            btnRemoveAds.setTextColor(Color.WHITE);
            btnRemoveAds.setTextSize(12.5f);
            btnRemoveAds.setTypeface(null, Typeface.BOLD);
            btnRemoveAds.setPadding(dp(15), dp(8), dp(15), dp(8));
            GradientDrawable ctaBg = new GradientDrawable(
                    GradientDrawable.Orientation.LEFT_RIGHT,
                    new int[]{Color.parseColor("#1570EF"), Color.parseColor("#7C3AED")}
            );
            ctaBg.setCornerRadius(dp(12));
            btnRemoveAds.setBackground(ctaBg);
            LinearLayout.LayoutParams ctaLp = new LinearLayout.LayoutParams(
                    ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT);
            ctaLp.topMargin = dp(11);
            btnRemoveAds.setLayoutParams(ctaLp);
            btnRemoveAds.setOnClickListener(v -> {
                if (!ApiClient.isLoggedIn()) {
                    startActivity(new Intent(VideoPlayerActivity.this, AuthActivity.class));
                    return;
                }
                waitingForUpgradeReturn = true;
                Intent upg = new Intent(VideoPlayerActivity.this, CourseEnrollActivity.class);
                upg.putExtra("slug", currentCourseSlug);
                upg.putExtra("title", currentCourseTitle);
                upg.putExtra("fromPlayer", true);
                upg.putExtra("initialMode", "PAID");
                startActivity(upg);
            });
            centerCol.addView(btnRemoveAds);
        }

        FrameLayout.LayoutParams centerLp = new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT,
                Gravity.CENTER);
        overlay.addView(centerCol, centerLp);

        // Bottom-Right Skip Ad button
        final TextView btnSkip = new TextView(this);
        btnSkip.setText("Skip Ad in " + skipSec + "s");
        btnSkip.setTextColor(Color.parseColor("#E2E8F0"));
        btnSkip.setTextSize(12.5f);
        btnSkip.setTypeface(null, Typeface.BOLD);
        btnSkip.setPadding(dp(14), dp(8), dp(14), dp(8));
        btnSkip.setEnabled(false);
        GradientDrawable skipWaitBg = new GradientDrawable();
        skipWaitBg.setColor(Color.parseColor("#CC000000"));
        skipWaitBg.setCornerRadius(dp(10));
        skipWaitBg.setStroke(dp(1), Color.parseColor("#44FFFFFF"));
        btnSkip.setBackground(skipWaitBg);
        FrameLayout.LayoutParams skipLp = new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT,
                Gravity.BOTTOM | Gravity.END);
        skipLp.setMargins(dp(12), 0, dp(12), dp(12));
        overlay.addView(btnSkip, skipLp);

        // Thin amber progress bar at bottom edge
        final ProgressBar adProgress = new ProgressBar(this, null, android.R.attr.progressBarStyleHorizontal);
        adProgress.setMax(totalSec * 10);
        adProgress.setProgress(0);
        adProgress.getProgressDrawable().setColorFilter(
                Color.parseColor("#FBBF24"), android.graphics.PorterDuff.Mode.SRC_IN);
        FrameLayout.LayoutParams pbLp = new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, dp(3), Gravity.BOTTOM);
        overlay.addView(adProgress, pbLp);

        videoContainer.addView(overlay, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        prerollAdOverlay = overlay;

        final int[] elapsedTenths = {0};
        final Runnable tick = new Runnable() {
            @Override
            public void run() {
                if (!prerollAdPlaying || prerollAdOverlay == null || isFinishing() || isDestroyed()) {
                    return;
                }
                elapsedTenths[0] += 2;
                int elapsedSec = elapsedTenths[0] / 10;
                adProgress.setProgress(Math.min(totalSec * 10, elapsedTenths[0]));
                int remTotal = Math.max(0, totalSec - elapsedSec);
                tvAdBadge.setText("Ad · 0:" + String.format(Locale.US, "%02d", remTotal) + " · Sponsored");

                if (elapsedTenths[0] >= totalSec * 10) {
                    completeAdGateAndDismiss(pendingOnlineAuth, btnSkip, 0);
                    return;
                }
                if (elapsedSec >= skipSec) {
                    if (!btnSkip.isEnabled()) {
                        btnSkip.setEnabled(true);
                        btnSkip.setText("Skip Ad »");
                        btnSkip.setTextColor(Color.parseColor("#0F172A"));
                        GradientDrawable readyBg = new GradientDrawable();
                        readyBg.setColor(Color.WHITE);
                        readyBg.setCornerRadius(dp(10));
                        btnSkip.setBackground(readyBg);
                    }
                } else {
                    btnSkip.setText("Skip Ad in " + (skipSec - elapsedSec) + "s");
                }
                uiHandler.postDelayed(this, 200L);
            }
        };
        activePrerollTick = tick;

        btnSkip.setOnClickListener(v -> completeAdGateAndDismiss(pendingOnlineAuth, btnSkip, 0));
        uiHandler.postDelayed(tick, 200L);
    }

    private void completeAdGateAndDismiss(
            final Models.VideoAuthorizeResponse pendingOnlineAuth,
            final TextView btnSkip,
            final int retryCount
    ) {
        if (activePrerollTick != null) {
            uiHandler.removeCallbacks(activePrerollTick);
            activePrerollTick = null;
        }
        if (pendingOnlineAuth == null || pendingOnlineAuth.adGateToken == null || pendingOnlineAuth.adGateToken.isEmpty()) {
            dismissPrerollAdOverlay(true);
            return;
        }

        if (btnSkip != null) {
            btnSkip.setEnabled(false);
            btnSkip.setText("Starting...");
        }

        Map<String, Object> body = new HashMap<>();
        body.put("bsaHash", pendingOnlineAuth.playback.bsaHash);
        body.put("adGateToken", pendingOnlineAuth.adGateToken);

        ApiClient.post("/video/ads/complete", body, Models.AdCompleteResponse.class,
                new ApiClient.Callback<Models.AdCompleteResponse>() {
                    @Override
                    public void onSuccess(Models.AdCompleteResponse data) {
                        if (isFinishing() || isDestroyed()) return;
                        if (data != null && data.serverTimeMs > 0) {
                            ApiClient.syncServerClock(data.serverTimeMs);
                        }
                        dismissPrerollAdOverlay(false);
                        loader.setVisibility(View.VISIBLE);
                        unlockBsaAndPlay(pendingOnlineAuth);
                    }

                    @Override
                    public void onError(String message, int statusCode) {
                        if (isFinishing() || isDestroyed()) return;
                        if (retryCount < 3) {
                            uiHandler.postDelayed(
                                    () -> completeAdGateAndDismiss(pendingOnlineAuth, btnSkip, retryCount + 1),
                                    600L
                            );
                            return;
                        }
                        dismissPrerollAdOverlay(false);
                        showError(message != null ? message : "Unable to verify ad completion. Please retry.");
                    }
                });
    }

    private void dismissPrerollAdOverlay(boolean startMainPlayback) {
        prerollAdPlaying = false;
        if (activePrerollTick != null) {
            uiHandler.removeCallbacks(activePrerollTick);
            activePrerollTick = null;
        }
        if (prerollAdOverlay != null) {
            if (videoContainer != null) {
                videoContainer.removeView(prerollAdOverlay);
            }
            prerollAdOverlay = null;
        }
        if (startMainPlayback && player != null) {
            player.setPlayWhenReady(true);
            player.play();
            showControlsTemporarily();
        }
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
        if (currentSettingsMode == SETTINGS_QUALITY || currentSettingsMode == SETTINGS_SPEED) {
            openSettingsGlassMenu(SETTINGS_MAIN);
            return;
        }
        if (currentSettingsMode == SETTINGS_MAIN) {
            hideSettingsGlassMenu(true);
            return;
        }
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
        if (currentSettingsMode != SETTINGS_NONE) {
            renderSettingsGlassMenuContent(currentSettingsMode);
        }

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
        String chapterSubtitle = auth.playlist.chapterTitle != null && !auth.playlist.chapterTitle.isEmpty()
                ? auth.playlist.chapterTitle
                : (auth.playlist.title != null && !auth.playlist.title.isEmpty()
                    ? auth.playlist.title
                    : (auth.lesson != null ? auth.lesson.chapterTitle : "Class Modules"));
        if (tvPlaylistTitle != null) {
            tvPlaylistTitle.setText(chapterSubtitle);
        }
        if (tvPlaylistCount != null) {
            tvPlaylistCount.setText(list.size() + (list.size() == 1 ? " Module" : " Modules"));
        }

        int royalBlue = Color.parseColor("#1570EF");
        int primaryText = ContextCompat.getColor(this, R.color.text_primary);
        int mutedText = ContextCompat.getColor(this, R.color.text_muted);

        for (int i = 0; i < list.size(); i++) {
            Models.PlaylistLesson item = list.get(i);
            boolean isActive = item.id != null && item.id.equals(lessonId);
            final int lessonIndex = i + 1;
            String indexLabel = String.format(Locale.US, "%02d", lessonIndex);

            LinearLayout card = new LinearLayout(this);
            card.setOrientation(LinearLayout.VERTICAL);
            LinearLayout.LayoutParams cardLp = new LinearLayout.LayoutParams(
                    dp(172), ViewGroup.LayoutParams.WRAP_CONTENT);
            if (i < list.size() - 1) {
                cardLp.setMarginEnd(dp(12));
            }
            card.setLayoutParams(cardLp);

            // 16:9 Rounded Thumbnail Frame
            FrameLayout thumbFrame = new FrameLayout(this);
            LinearLayout.LayoutParams thumbLp = new LinearLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT, dp(98));
            thumbFrame.setLayoutParams(thumbLp);
            thumbFrame.setClipToOutline(true);

            GradientDrawable thumbBg = new GradientDrawable(
                    GradientDrawable.Orientation.TL_BR,
                    new int[]{Color.parseColor("#04142E"), Color.parseColor("#0C4A6E")});
            thumbBg.setCornerRadius(dp(14));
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
                thumbFrame.addView(ivThumb);
            } else {
                TextView tvFallback = new TextView(this);
                tvFallback.setText(item.title != null ? item.title : "Lecture " + lessonIndex);
                tvFallback.setTextColor(Color.parseColor("#FCD34D"));
                tvFallback.setTextSize(11.5f);
                tvFallback.setTypeface(null, Typeface.BOLD);
                tvFallback.setGravity(Gravity.CENTER);
                tvFallback.setMaxLines(2);
                tvFallback.setEllipsize(TextUtils.TruncateAt.END);
                tvFallback.setPadding(dp(8), dp(6), dp(8), dp(6));
                thumbFrame.addView(tvFallback, new FrameLayout.LayoutParams(
                        ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
            }

            if (item.isLocked && !isActive) {
                FrameLayout lockOverlay = new FrameLayout(this);
                lockOverlay.setBackgroundColor(Color.parseColor("#77000000"));
                ImageView ivLock = new ImageView(this);
                ivLock.setImageResource(R.drawable.ic_lock);
                ivLock.setColorFilter(Color.parseColor("#FCD34D"));
                lockOverlay.addView(ivLock, new FrameLayout.LayoutParams(dp(20), dp(20), Gravity.CENTER));
                thumbFrame.addView(lockOverlay, new FrameLayout.LayoutParams(
                        ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
            }

            // Active royal-blue highlight ring + corner play badge
            if (isActive) {
                View ringOverlay = new View(this);
                GradientDrawable ring = new GradientDrawable();
                ring.setColor(Color.TRANSPARENT);
                ring.setCornerRadius(dp(14));
                ring.setStroke(dp(3), royalBlue);
                ringOverlay.setBackground(ring);
                thumbFrame.addView(ringOverlay, new FrameLayout.LayoutParams(
                        ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));

                ImageView ivPlayBadge = new ImageView(this);
                ivPlayBadge.setImageResource(R.drawable.ic_play);
                ivPlayBadge.setColorFilter(Color.WHITE);
                ivPlayBadge.setPadding(dp(5), dp(5), dp(5), dp(5));
                GradientDrawable pbBg = new GradientDrawable();
                pbBg.setShape(GradientDrawable.OVAL);
                pbBg.setColor(royalBlue);
                ivPlayBadge.setBackground(pbBg);
                FrameLayout.LayoutParams pbLp = new FrameLayout.LayoutParams(
                        dp(22), dp(22), Gravity.TOP | Gravity.END);
                pbLp.setMargins(0, dp(7), dp(7), 0);
                ivPlayBadge.setLayoutParams(pbLp);
                thumbFrame.addView(ivPlayBadge);
            }

            card.addView(thumbFrame);

            // 2-line Bold Title (Blue when active)
            TextView tvItemTitle = new TextView(this);
            tvItemTitle.setText(item.title != null ? item.title : "Lesson " + lessonIndex);
            tvItemTitle.setTextColor(isActive ? royalBlue : primaryText);
            tvItemTitle.setTextSize(13.5f);
            tvItemTitle.setTypeface(null, Typeface.BOLD);
            tvItemTitle.setMaxLines(2);
            tvItemTitle.setEllipsize(TextUtils.TruncateAt.END);
            tvItemTitle.setLineSpacing(dp(1), 1.0f);
            LinearLayout.LayoutParams titleLp = new LinearLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
            titleLp.topMargin = dp(7);
            tvItemTitle.setLayoutParams(titleLp);
            card.addView(tvItemTitle);

            // 01, 02 Index Label below title
            TextView tvIndex = new TextView(this);
            tvIndex.setText(indexLabel);
            tvIndex.setTextColor(mutedText);
            tvIndex.setTextSize(12f);
            tvIndex.setTypeface(null, Typeface.BOLD);
            tvIndex.setPadding(0, dp(2), 0, 0);
            card.addView(tvIndex);

            card.setOnClickListener(v -> {
                if (isActive) return;
                if (item.isLocked) {
                    Toast.makeText(this, "Enroll in this course to watch this lecture.", Toast.LENGTH_SHORT).show();
                    return;
                }
                loadLesson(item.id, item.title);
            });

            playlistContainer.addView(card);
        }
    }

    private void renderMaterials(Models.VideoAuthorizeResponse auth) {
        if (materialsSectionWrapper == null || materialsContainer == null) return;
        if (offlineFileName != null && !offlineFileName.isEmpty()) {
            materialsSectionWrapper.setVisibility(View.GONE);
            return;
        }
        materialsSectionWrapper.setVisibility(View.VISIBLE);
        materialsContainer.removeAllViews();

        List<Models.LessonMaterialItem> uploaded = (auth != null && auth.materials != null)
                ? auth.materials
                : new ArrayList<>();

        String[][] standardDefs = new String[][]{
                {"lecture_sheet", "Lecture sheet", "Download class handout"},
                {"session_note", "Session note", "Summary & key points"},
                {"practice_set", "Practice set", "Try these problems"},
                {"solution", "Solution", "Worked answers"}
        };
        int[] standardIcons = new int[]{
                R.drawable.ic_doc_sheet,
                R.drawable.ic_book_open,
                R.drawable.ic_practice_edit,
                R.drawable.ic_check_green
        };

        Set<String> consumedIds = new LinkedHashSet<>();
        for (int i = 0; i < standardDefs.length; i++) {
            String kind = standardDefs[i][0];
            String slotTitle = standardDefs[i][1];
            String slotSubtitle = standardDefs[i][2];
            int iconRes = standardIcons[i];

            Models.LessonMaterialItem matched = null;
            for (Models.LessonMaterialItem m : uploaded) {
                if (m != null && kind.equalsIgnoreCase(m.kind)) {
                    matched = m;
                    if (m.id != null) consumedIds.add(m.id);
                    break;
                }
            }
            String sub = (matched != null && matched.title != null && !matched.title.trim().isEmpty())
                    ? matched.title.trim()
                    : slotSubtitle;
            materialsContainer.addView(buildMaterialCardView(iconRes, slotTitle, sub, matched));
        }

        for (Models.LessonMaterialItem extra : uploaded) {
            if (extra == null || (extra.id != null && consumedIds.contains(extra.id))) continue;
            String extraTitle = extra.title != null && !extra.title.isEmpty() ? extra.title : "Class handout";
            String extraSub = extra.subtitle != null && !extra.subtitle.isEmpty() ? extra.subtitle : "Download material";
            materialsContainer.addView(buildMaterialCardView(R.drawable.ic_doc_sheet, extraTitle, extraSub, extra));
        }
    }

    private View buildMaterialCardView(int iconRes, String title, String subtitle, Models.LessonMaterialItem item) {
        int cardSurface = ContextCompat.getColor(this, R.color.hub_card_surface);
        int cardStroke = ContextCompat.getColor(this, R.color.bg_card_stroke);
        int iconBoxBg = ContextCompat.getColor(this, R.color.hub_icon_tint_bg);
        int primaryText = ContextCompat.getColor(this, R.color.text_primary);
        int mutedText = ContextCompat.getColor(this, R.color.text_muted);
        int royalBlue = Color.parseColor("#1570EF");

        LinearLayout card = new LinearLayout(this);
        card.setOrientation(LinearLayout.HORIZONTAL);
        card.setGravity(Gravity.CENTER_VERTICAL);
        card.setPadding(dp(15), dp(14), dp(15), dp(14));
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        lp.topMargin = dp(10);
        card.setLayoutParams(lp);

        GradientDrawable bg = new GradientDrawable();
        bg.setColor(cardSurface);
        bg.setCornerRadius(dp(20));
        bg.setStroke(dp(1), cardStroke);
        card.setBackground(bg);

        ImageView ivIcon = new ImageView(this);
        LinearLayout.LayoutParams iLp = new LinearLayout.LayoutParams(dp(44), dp(44));
        iLp.setMarginEnd(dp(13));
        ivIcon.setLayoutParams(iLp);
        ivIcon.setPadding(dp(11), dp(11), dp(11), dp(11));
        ivIcon.setImageResource(iconRes);
        ivIcon.setColorFilter(royalBlue);
        GradientDrawable ibg = new GradientDrawable();
        ibg.setColor(iconBoxBg);
        ibg.setCornerRadius(dp(13));
        ivIcon.setBackground(ibg);
        card.addView(ivIcon);

        LinearLayout textCol = new LinearLayout(this);
        textCol.setOrientation(LinearLayout.VERTICAL);
        textCol.setLayoutParams(new LinearLayout.LayoutParams(
                0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f));

        TextView tvTitle = new TextView(this);
        tvTitle.setText(title);
        tvTitle.setTextColor(primaryText);
        tvTitle.setTextSize(15f);
        tvTitle.setTypeface(null, Typeface.BOLD);
        tvTitle.setMaxLines(1);
        tvTitle.setEllipsize(TextUtils.TruncateAt.END);
        textCol.addView(tvTitle);

        TextView tvSub = new TextView(this);
        tvSub.setText(subtitle);
        tvSub.setTextColor(mutedText);
        tvSub.setTextSize(12.5f);
        tvSub.setMaxLines(1);
        tvSub.setEllipsize(TextUtils.TruncateAt.END);
        tvSub.setPadding(0, dp(2), 0, 0);
        textCol.addView(tvSub);

        card.addView(textCol);

        boolean hasFileOrText = item != null && ((item.fileUrl != null && !item.fileUrl.trim().isEmpty())
                || (item.content != null && !item.content.trim().isEmpty()));

        ImageView ivOpen = new ImageView(this);
        LinearLayout.LayoutParams oLp = new LinearLayout.LayoutParams(dp(20), dp(20));
        oLp.setMarginStart(dp(8));
        ivOpen.setLayoutParams(oLp);
        ivOpen.setImageResource(R.drawable.ic_external_open);
        ivOpen.setColorFilter(hasFileOrText ? royalBlue : mutedText);
        card.addView(ivOpen);

        card.setOnClickListener(v -> {
            if (item != null && item.fileUrl != null && !item.fileUrl.trim().isEmpty()) {
                try {
                    String url = ApiClient.resolveUrl(item.fileUrl.trim());
                    BrowserLauncher.openInDefaultBrowser(this, url);
                } catch (Exception e) {
                    Toast.makeText(this, "Unable to open material link.", Toast.LENGTH_SHORT).show();
                }
            } else if (item != null && item.content != null && !item.content.trim().isEmpty()) {
                new AlertDialog.Builder(this)
                        .setTitle(item.title != null ? item.title : title)
                        .setMessage(item.content.trim())
                        .setPositiveButton("Close", null)
                        .show();
            } else {
                Toast.makeText(this, title + " has not been uploaded for this lecture yet.", Toast.LENGTH_SHORT).show();
            }
        });

        return card;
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
    protected void onResume() {
        super.onResume();
        ForceUpdateManager.setCurrentActivity(this);
        if (waitingForUpgradeReturn) {
            waitingForUpgradeReturn = false;
            if (offlineFileName != null && !offlineFileName.isEmpty()) {
                OfflineVaultManager.VaultEntry updated = OfflineVaultManager.getEntry(this, lessonId);
                if (updated != null && !updated.adsEnabled && updated.trialExpiresAtMs == 0L) {
                    currentAdsEnabled = false;
                    dismissPrerollAdOverlay(true);
                }
            } else if (lessonId != null) {
                loadLesson(lessonId, null);
            }
        }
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
        dismissPrerollAdOverlay(false);
        super.onDestroy();
        releasePlayer();
        if (tempDecryptedFile != null && tempDecryptedFile.exists()) {
            //noinspection ResultOfMethodCallIgnored
            tempDecryptedFile.delete();
        }
    }
}
