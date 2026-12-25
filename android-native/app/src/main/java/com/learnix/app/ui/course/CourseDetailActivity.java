package com.learnix.app.ui.course;

import android.app.AlertDialog;
import android.app.Dialog;
import android.content.Intent;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.ColorDrawable;
import android.graphics.drawable.GradientDrawable;
import android.net.Uri;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.text.TextUtils;
import android.view.Gravity;
import android.view.LayoutInflater;
import android.view.View;
import android.view.ViewGroup;
import android.view.Window;
import android.widget.Button;
import android.widget.FrameLayout;
import android.widget.HorizontalScrollView;
import android.widget.ImageButton;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.ProgressBar;
import android.widget.ScrollView;
import android.widget.TextView;
import android.widget.Toast;

import androidx.appcompat.app.AppCompatActivity;
import androidx.core.content.ContextCompat;

import com.bumptech.glide.Glide;
import com.learnix.app.BuildConfig;
import com.learnix.app.LearnixNativeCore;
import com.learnix.app.R;
import com.learnix.app.core.ApiClient;
import com.learnix.app.core.BrowserLauncher;
import com.learnix.app.core.ForceUpdateManager;
import com.learnix.app.core.ThemeManager;
import com.learnix.app.core.UiInsets;
import com.learnix.app.data.Models;
import com.learnix.app.ui.MainActivity;
import com.learnix.app.ui.auth.AuthActivity;
import com.learnix.app.ui.exams.TakeExamActivity;
import com.learnix.app.ui.notifications.NotificationsActivity;
import com.learnix.app.ui.player.VideoPlayerActivity;

import java.util.ArrayList;
import java.util.Collections;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;

/**
 * Enrolled Course Hub (Screenshots 1, 2, 3):
 * - Level 1: Rounded Top Course Card (< Back + Bold Course Title), Pill Tabs (Subjects | Notices | Exams | Notes),
 *   and Rounded Subject Cards with 16:9 Academic Gradient Banner + #1570EF 01/02 Pill Badge + • SUBJECT + > Chevron.
 * - Level 2: Inside a Subject -> Rounded Top Chapters Card (< Back, • CHAPTERS, Subject Title, #1570EF accent bar,
 *   "X chapters" badge) + Rounded Chapter Cards opening VideoPlayerActivity for the first lesson.
 * - Unenrolled Premium Courses show clean overview + Enroll Now CTA to CourseEnrollActivity.
 */
public class CourseDetailActivity extends AppCompatActivity {
    private static final int[][] SUBJECT_GRADIENTS = new int[][]{
            {Color.parseColor("#04132C"), Color.parseColor("#0D4792")},
            {Color.parseColor("#1B1A05"), Color.parseColor("#5C530E")},
            {Color.parseColor("#19072E"), Color.parseColor("#5B189A")},
            {Color.parseColor("#2B0709"), Color.parseColor("#8C1A20")},
            {Color.parseColor("#042415"), Color.parseColor("#0F7342")},
            {Color.parseColor("#041F29"), Color.parseColor("#0E6B87")},
            {Color.parseColor("#290722"), Color.parseColor("#85186E")},
            {Color.parseColor("#261405"), Color.parseColor("#854611")}
    };

    private static final Set<String> SESSION_ENTRY_AD_SHOWN_SLUGS =
            Collections.synchronizedSet(new HashSet<>());

    public static void clearSessionAdState(String courseSlug) {
        if (courseSlug != null) {
            SESSION_ENTRY_AD_SHOWN_SLUGS.remove(courseSlug);
        }
    }

    private String slug;
    private Models.CourseDetail course;
    private boolean needsReloadOnResume = false;
    private Dialog activeEntryAdDialog = null;
    private final Handler adHandler = new Handler(Looper.getMainLooper());

    // Enrolled Course Hub state
    private String hubTab = "subjects"; // subjects | notices | exams | notes
    private Models.CourseSubject activeSubjectForChapters = null;
    private int activeSubjectIndex = 0;

    private ProgressBar detailProgress;
    private ScrollView enrolledHubScroll;
    private LinearLayout enrolledHubContainer;
    private ScrollView detailScroll;
    private TextView tvDetailTitle, tvDetailInstructor, tvDetailMeta, tvDetailDesc, tvDetailPrice;
    private ImageView ivDetailCover;
    private LinearLayout curriculumContainer;
    private Button btnEnroll;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        ThemeManager.applySavedTheme(this);
        super.onCreate(savedInstanceState);
        UiInsets.setupEdgeToEdge(this);
        UiInsets.enableScreenProtection(this);
        LearnixNativeCore.verifyOrDie(this, BuildConfig.DEBUG);
        ForceUpdateManager.setCurrentActivity(this);

        setContentView(R.layout.activity_course_detail);
        UiInsets.applyTopInset(findViewById(R.id.detailTopBar));
        UiInsets.applyBottomInset(findViewById(R.id.enrolledHubScroll));
        UiInsets.applyBottomInset(findViewById(R.id.detailScroll));

        slug = getIntent().getStringExtra("slug");

        ImageButton btnBack = findViewById(R.id.btnDetailBack);
        if (btnBack != null) {
            btnBack.setOnClickListener(v -> finish());
        }

        ImageButton btnDownloads = findViewById(R.id.btnDetailDownloads);
        if (btnDownloads != null) {
            btnDownloads.setOnClickListener(v -> {
                Intent mainIntent = new Intent(this, MainActivity.class);
                mainIntent.putExtra(MainActivity.EXTRA_OPEN_TAB, "downloads");
                mainIntent.addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
                startActivity(mainIntent);
            });
        }

        ImageButton btnNotifications = findViewById(R.id.btnDetailNotifications);
        if (btnNotifications != null) {
            btnNotifications.setOnClickListener(v ->
                    startActivity(new Intent(this, NotificationsActivity.class)));
        }

        detailProgress = findViewById(R.id.detailProgress);
        enrolledHubScroll = findViewById(R.id.enrolledHubScroll);
        enrolledHubContainer = findViewById(R.id.enrolledHubContainer);
        detailScroll = findViewById(R.id.detailScroll);

        tvDetailTitle = findViewById(R.id.tvDetailTitle);
        tvDetailInstructor = findViewById(R.id.tvDetailInstructor);
        tvDetailMeta = findViewById(R.id.tvDetailMeta);
        tvDetailDesc = findViewById(R.id.tvDetailDesc);
        tvDetailPrice = findViewById(R.id.tvDetailPrice);
        ivDetailCover = findViewById(R.id.ivDetailCover);
        curriculumContainer = findViewById(R.id.curriculumContainer);
        btnEnroll = findViewById(R.id.btnEnroll);

        btnEnroll.setOnClickListener(v -> handleEnroll());

        loadCourse();
    }

    @Override
    protected void onResume() {
        super.onResume();
        ForceUpdateManager.setCurrentActivity(this);
        if (needsReloadOnResume) {
            needsReloadOnResume = false;
            loadCourse();
        }
    }

    @Override
    public void onBackPressed() {
        if (activeSubjectForChapters != null) {
            activeSubjectForChapters = null;
            renderEnrolledHub();
            enrolledHubScroll.scrollTo(0, 0);
            return;
        }
        super.onBackPressed();
    }

    private void loadCourse() {
        if (slug == null || slug.isEmpty()) {
            finish();
            return;
        }
        detailProgress.setVisibility(View.VISIBLE);
        enrolledHubScroll.setVisibility(View.GONE);
        detailScroll.setVisibility(View.GONE);

        ApiClient.get("/courses/" + slug, Models.CourseDetailResponse.class,
                new ApiClient.Callback<Models.CourseDetailResponse>() {
                    @Override
                    public void onSuccess(Models.CourseDetailResponse data) {
                        detailProgress.setVisibility(View.GONE);
                        if (data == null || data.course == null) {
                            Toast.makeText(CourseDetailActivity.this, "Course not found", Toast.LENGTH_SHORT).show();
                            finish();
                            return;
                        }
                        course = data.course;
                        activeSubjectForChapters = null;
                        hubTab = "subjects";
                        renderCourse();
                    }

                    @Override
                    public void onError(String message, int statusCode) {
                        detailProgress.setVisibility(View.GONE);
                        Toast.makeText(CourseDetailActivity.this, message, Toast.LENGTH_LONG).show();
                    }
                });
    }

    private void renderCourse() {
        if (course == null) return;
        // Strict enrollment lock: non-demo lessons remain locked on ALL courses until explicit enrollment
        boolean hasFullAccess = course.isEnrolled;
        if (hasFullAccess) {
            detailScroll.setVisibility(View.GONE);
            enrolledHubScroll.setVisibility(View.VISIBLE);
            renderEnrolledHub();
            maybeShowCourseEntryAd();
        } else {
            enrolledHubScroll.setVisibility(View.GONE);
            detailScroll.setVisibility(View.VISIBLE);
            renderUnenrolledOverview();
        }
    }

    private int resolveCoursePaidPriceCents() {
        if (course == null) return 49900;
        if (course.paidPriceCents > 0) return course.paidPriceCents;
        if (course.priceCents > 0) return course.priceCents;
        if (course.originalCents != null && course.originalCents > 0) return course.originalCents;
        return 49900;
    }

    private void openUpgradeToAdFree() {
        if (course == null) return;
        if (!ApiClient.isLoggedIn()) {
            startActivity(new Intent(this, AuthActivity.class));
            return;
        }
        needsReloadOnResume = true;
        Intent enrollIntent = new Intent(this, CourseEnrollActivity.class);
        enrollIntent.putExtra("slug", course.slug);
        enrollIntent.putExtra("title", course.title);
        enrollIntent.putExtra("fromDetail", true);
        enrollIntent.putExtra("initialMode", "PAID");
        startActivity(enrollIntent);
        overridePendingTransition(R.anim.theme_fade_in, R.anim.theme_fade_out);
    }

    private void maybeShowCourseEntryAd() {
        if (course == null || !course.isEnrolled || !course.adsEnabled || course.slug == null) {
            return;
        }
        if (SESSION_ENTRY_AD_SHOWN_SLUGS.contains(course.slug)) {
            return;
        }
        SESSION_ENTRY_AD_SHOWN_SLUGS.add(course.slug);

        if (activeEntryAdDialog != null && activeEntryAdDialog.isShowing()) {
            return;
        }

        final int paidCents = resolveCoursePaidPriceCents();
        final Models.AdCampaignPayload ad = course.entryAd;
        final int skipSec = (ad != null && ad.skipAfterSec >= 3) ? ad.skipAfterSec : 5;
        final int totalSec = (ad != null && ad.durationSec > skipSec) ? ad.durationSec : 10;

        Dialog dialog = new Dialog(this);
        dialog.requestWindowFeature(Window.FEATURE_NO_TITLE);
        dialog.setCancelable(false);
        if (dialog.getWindow() != null) {
            dialog.getWindow().setBackgroundDrawable(new ColorDrawable(Color.TRANSPARENT));
        }

        LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setPadding(dp(20), dp(18), dp(20), dp(20));
        GradientDrawable rootBg = new GradientDrawable(
                GradientDrawable.Orientation.TL_BR,
                new int[]{Color.parseColor("#0A122C"), Color.parseColor("#131D46")}
        );
        rootBg.setCornerRadius(dp(24));
        rootBg.setStroke(dp(1), Color.parseColor("#4438BDF8"));
        root.setBackground(rootBg);

        // Top row: Sponsored badge + Skip button
        LinearLayout topRow = new LinearLayout(this);
        topRow.setOrientation(LinearLayout.HORIZONTAL);
        topRow.setGravity(Gravity.CENTER_VERTICAL);

        TextView tvBadge = new TextView(this);
        tvBadge.setText(ad != null && ad.badge != null ? ad.badge : "Sponsored · Free Plan Ad");
        tvBadge.setTextColor(Color.parseColor("#FCD34D"));
        tvBadge.setTextSize(11f);
        tvBadge.setTypeface(null, Typeface.BOLD);
        tvBadge.setPadding(dp(10), dp(5), dp(10), dp(5));
        GradientDrawable badgeBg = new GradientDrawable();
        badgeBg.setColor(Color.parseColor("#26F59E0B"));
        badgeBg.setCornerRadius(dp(12));
        badgeBg.setStroke(dp(1), Color.parseColor("#55FBBF24"));
        tvBadge.setBackground(badgeBg);

        LinearLayout.LayoutParams badgeLp = new LinearLayout.LayoutParams(
                0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f);
        LinearLayout badgeWrap = new LinearLayout(this);
        badgeWrap.setLayoutParams(badgeLp);
        badgeWrap.addView(tvBadge);
        topRow.addView(badgeWrap);

        final TextView btnSkip = new TextView(this);
        btnSkip.setText("Skip in " + skipSec + "s");
        btnSkip.setTextColor(Color.parseColor("#CBD5E1"));
        btnSkip.setTextSize(12f);
        btnSkip.setTypeface(null, Typeface.BOLD);
        btnSkip.setPadding(dp(13), dp(7), dp(13), dp(7));
        btnSkip.setEnabled(false);
        final GradientDrawable skipLockedBg = new GradientDrawable();
        skipLockedBg.setColor(Color.parseColor("#1FFFFFFF"));
        skipLockedBg.setCornerRadius(dp(11));
        btnSkip.setBackground(skipLockedBg);
        topRow.addView(btnSkip);
        root.addView(topRow);

        // Headline
        TextView tvHeadline = new TextView(this);
        tvHeadline.setText(ad != null && ad.headline != null
                ? ad.headline
                : "Study Without Interruptions — Zero Ads Across All Lectures");
        tvHeadline.setTextColor(Color.WHITE);
        tvHeadline.setTextSize(18f);
        tvHeadline.setTypeface(null, Typeface.BOLD);
        tvHeadline.setLineSpacing(dp(2), 1f);
        LinearLayout.LayoutParams hlLp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        hlLp.topMargin = dp(16);
        tvHeadline.setLayoutParams(hlLp);
        root.addView(tvHeadline);

        // Subheadline
        TextView tvSub = new TextView(this);
        tvSub.setText(ad != null && ad.subheadline != null
                ? ad.subheadline
                : ("You are enrolled in \"" + course.title + "\" on the Free (With Ads) plan. Upgrade with TK to remove all course & video ads permanently."));
        tvSub.setTextColor(Color.parseColor("#CBD5E1"));
        tvSub.setTextSize(13f);
        tvSub.setLineSpacing(dp(2), 1f);
        LinearLayout.LayoutParams subLp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        subLp.topMargin = dp(8);
        tvSub.setLayoutParams(subLp);
        root.addView(tvSub);

        // Upgrade Ad-Free CTA Button
        TextView btnUpgrade = new TextView(this);
        btnUpgrade.setText("Upgrade to Ad-Free · " + Models.formatPrice(paidCents));
        btnUpgrade.setTextColor(Color.WHITE);
        btnUpgrade.setTextSize(14f);
        btnUpgrade.setTypeface(null, Typeface.BOLD);
        btnUpgrade.setGravity(Gravity.CENTER);
        btnUpgrade.setPadding(dp(16), dp(13), dp(16), dp(13));
        GradientDrawable upgBg = new GradientDrawable(
                GradientDrawable.Orientation.LEFT_RIGHT,
                new int[]{Color.parseColor("#1570EF"), Color.parseColor("#7C3AED")}
        );
        upgBg.setCornerRadius(dp(14));
        btnUpgrade.setBackground(upgBg);
        LinearLayout.LayoutParams upgLp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        upgLp.topMargin = dp(18);
        btnUpgrade.setLayoutParams(upgLp);
        root.addView(btnUpgrade);

        dialog.setContentView(root);
        if (dialog.getWindow() != null) {
            int width = (int) (getResources().getDisplayMetrics().widthPixels * 0.90f);
            dialog.getWindow().setLayout(width, ViewGroup.LayoutParams.WRAP_CONTENT);
        }

        final int[] elapsed = {0};
        final Runnable tick = new Runnable() {
            @Override
            public void run() {
                if (isFinishing() || isDestroyed() || !dialog.isShowing()) return;
                elapsed[0]++;
                if (elapsed[0] >= totalSec) {
                    dialog.dismiss();
                    return;
                }
                if (elapsed[0] >= skipSec) {
                    btnSkip.setEnabled(true);
                    btnSkip.setText("Skip Ad »");
                    btnSkip.setTextColor(Color.parseColor("#0F172A"));
                    GradientDrawable unlockedBg = new GradientDrawable();
                    unlockedBg.setColor(Color.WHITE);
                    unlockedBg.setCornerRadius(dp(11));
                    btnSkip.setBackground(unlockedBg);
                    dialog.setCancelable(true);
                } else {
                    btnSkip.setText("Skip in " + (skipSec - elapsed[0]) + "s");
                }
                adHandler.postDelayed(this, 1000L);
            }
        };

        btnSkip.setOnClickListener(v -> {
            adHandler.removeCallbacks(tick);
            dialog.dismiss();
        });
        btnUpgrade.setOnClickListener(v -> {
            adHandler.removeCallbacks(tick);
            dialog.dismiss();
            openUpgradeToAdFree();
        });

        activeEntryAdDialog = dialog;
        dialog.show();
        adHandler.postDelayed(tick, 1000L);
    }

    // =========================================================================
    // ENROLLED COURSE HUB (Screenshots 1, 2, 3)
    // =========================================================================
    private List<Models.CourseSubject> buildNormalizedSubjects() {
        List<Models.CourseSubject> result = new ArrayList<>();
        Set<String> assignedChapterIds = new HashSet<>();

        if (course.subjects != null) {
            for (Models.CourseSubject s : course.subjects) {
                result.add(s);
                if (s.chapters != null) {
                    for (Models.Chapter ch : s.chapters) {
                        if (ch.id != null) assignedChapterIds.add(ch.id);
                    }
                }
            }
        }

        List<Models.Chapter> unassigned = new ArrayList<>();
        if (course.chapters != null) {
            for (Models.Chapter ch : course.chapters) {
                if (ch.id == null || !assignedChapterIds.contains(ch.id)) {
                    unassigned.add(ch);
                }
            }
        }

        if (result.isEmpty()) {
            if (!unassigned.isEmpty()) {
                Models.CourseSubject fallback = new Models.CourseSubject();
                fallback.id = "default_subject";
                fallback.name = course.title;
                fallback.chapters = unassigned;
                fallback.notes = course.notes;
                fallback.exams = course.exams;
                result.add(fallback);
            }
        } else if (!unassigned.isEmpty()) {
            Models.CourseSubject extra = new Models.CourseSubject();
            extra.id = "general_modules";
            extra.name = "General Modules";
            extra.chapters = unassigned;
            extra.notes = new ArrayList<>();
            extra.exams = new ArrayList<>();
            result.add(extra);
        }

        return result;
    }

    private List<Models.CourseNote> collectAllCourseNotes() {
        Map<String, Models.CourseNote> map = new LinkedHashMap<>();
        if (course.notes != null) {
            for (Models.CourseNote n : course.notes) {
                if (n != null && n.id != null) map.put(n.id, n);
            }
        }
        if (course.subjects != null) {
            for (Models.CourseSubject s : course.subjects) {
                if (s.notes != null) {
                    for (Models.CourseNote n : s.notes) {
                        if (n != null && n.id != null && !map.containsKey(n.id)) {
                            map.put(n.id, n);
                        }
                    }
                }
            }
        }
        return new ArrayList<>(map.values());
    }

    private List<Models.ExamSummary> collectAllCourseExams() {
        Map<String, Models.ExamSummary> map = new LinkedHashMap<>();
        if (course.exams != null) {
            for (Models.ExamSummary ex : course.exams) {
                if (ex != null && ex.id != null) map.put(ex.id, ex);
            }
        }
        if (course.subjects != null) {
            for (Models.CourseSubject s : course.subjects) {
                if (s.exams != null) {
                    for (Models.ExamSummary ex : s.exams) {
                        if (ex != null && ex.id != null && !map.containsKey(ex.id)) {
                            map.put(ex.id, ex);
                        }
                    }
                }
            }
        }
        return new ArrayList<>(map.values());
    }

    private static boolean isNoticeNote(Models.CourseNote n) {
        String hay = ((n.topic != null ? n.topic : "") + " " + (n.title != null ? n.title : "")).toLowerCase(Locale.US);
        return hay.contains("notice") || hay.contains("নোটিশ") || hay.contains("announcement");
    }

    private static String stripHeadline(String raw) {
        if (raw == null) return "Learnix";
        String[] parts = raw.split("\\s*[-–—|]\\s*");
        return parts.length > 0 && !parts[0].trim().isEmpty() ? parts[0].trim() : raw.trim();
    }

    private void renderEnrolledHub() {
        enrolledHubContainer.removeAllViews();
        int primaryText = ContextCompat.getColor(this, R.color.text_primary);
        int mutedText = ContextCompat.getColor(this, R.color.text_muted);
        int cardSurface = ContextCompat.getColor(this, R.color.hub_card_surface);
        int cardStroke = ContextCompat.getColor(this, R.color.bg_card_stroke);
        int tintCircleBg = ContextCompat.getColor(this, R.color.hub_icon_tint_bg);
        int royalBlue = Color.parseColor("#1570EF");

        if (activeSubjectForChapters != null) {
            // =================================================================
            // LEVEL 2: CHAPTERS VIEW INSIDE SELECTED SUBJECT (Screenshot 3)
            // =================================================================
            LinearLayout topCard = createSurfaceCard(cardSurface, cardStroke, 24);
            topCard.setPadding(dp(20), dp(18), dp(20), dp(20));

            topCard.addView(createBackPillRow(tintCircleBg, royalBlue, primaryText, () -> {
                activeSubjectForChapters = null;
                renderEnrolledHub();
                enrolledHubScroll.scrollTo(0, 0);
            }));

            // • CHAPTERS label
            LinearLayout chapTagRow = new LinearLayout(this);
            chapTagRow.setOrientation(LinearLayout.HORIZONTAL);
            chapTagRow.setGravity(Gravity.CENTER_VERTICAL);
            LinearLayout.LayoutParams tagLp = new LinearLayout.LayoutParams(
                    ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT);
            tagLp.topMargin = dp(16);
            chapTagRow.setLayoutParams(tagLp);

            View dot = new View(this);
            GradientDrawable dotBg = new GradientDrawable();
            dotBg.setShape(GradientDrawable.OVAL);
            dotBg.setColor(royalBlue);
            dot.setBackground(dotBg);
            LinearLayout.LayoutParams dotLp = new LinearLayout.LayoutParams(dp(8), dp(8));
            dotLp.setMarginEnd(dp(7));
            dot.setLayoutParams(dotLp);
            chapTagRow.addView(dot);

            TextView tvTag = new TextView(this);
            tvTag.setText("CHAPTERS");
            tvTag.setTextColor(royalBlue);
            tvTag.setTextSize(11.5f);
            tvTag.setTypeface(null, Typeface.BOLD);
            tvTag.setLetterSpacing(0.1f);
            chapTagRow.addView(tvTag);
            topCard.addView(chapTagRow);

            // Bold Subject Title
            TextView tvSubTitle = new TextView(this);
            tvSubTitle.setText(activeSubjectForChapters.name);
            tvSubTitle.setTextColor(primaryText);
            tvSubTitle.setTextSize(22f);
            tvSubTitle.setTypeface(null, Typeface.BOLD);
            tvSubTitle.setLineSpacing(dp(2), 1.0f);
            LinearLayout.LayoutParams stLp = new LinearLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
            stLp.topMargin = dp(8);
            tvSubTitle.setLayoutParams(stLp);
            topCard.addView(tvSubTitle);

            // Short #1570EF blue accent bar
            View accentBar = new View(this);
            GradientDrawable barBg = new GradientDrawable();
            barBg.setColor(royalBlue);
            barBg.setCornerRadius(dp(3));
            accentBar.setBackground(barBg);
            LinearLayout.LayoutParams barLp = new LinearLayout.LayoutParams(dp(42), dp(4));
            barLp.topMargin = dp(12);
            accentBar.setLayoutParams(barLp);
            topCard.addView(accentBar);

            // "X chapters" soft pill
            List<Models.Chapter> chapters = activeSubjectForChapters.chapters != null
                    ? activeSubjectForChapters.chapters
                    : new ArrayList<>();
            TextView tvCountPill = new TextView(this);
            tvCountPill.setText(chapters.size() + (chapters.size() == 1 ? " chapter" : " chapters"));
            tvCountPill.setTextColor(mutedText);
            tvCountPill.setTextSize(12.5f);
            tvCountPill.setTypeface(null, Typeface.BOLD);
            tvCountPill.setPadding(dp(14), dp(7), dp(14), dp(7));
            GradientDrawable countBg = new GradientDrawable();
            countBg.setColor(ContextCompat.getColor(this, R.color.bg_surface));
            countBg.setCornerRadius(dp(11));
            countBg.setStroke(dp(1), cardStroke);
            tvCountPill.setBackground(countBg);
            LinearLayout.LayoutParams cpLp = new LinearLayout.LayoutParams(
                    ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT);
            cpLp.topMargin = dp(14);
            tvCountPill.setLayoutParams(cpLp);
            topCard.addView(tvCountPill);

            enrolledHubContainer.addView(topCard);

            if (chapters.isEmpty()) {
                enrolledHubContainer.addView(createEmptyHubCard(
                        cardSurface, cardStroke, primaryText, mutedText,
                        "No chapters uploaded yet",
                        "Recorded classes for " + activeSubjectForChapters.name + " will appear here soon."
                ));
                return;
            }

            int[] gradColors = SUBJECT_GRADIENTS[activeSubjectIndex % SUBJECT_GRADIENTS.length];
            for (int i = 0; i < chapters.size(); i++) {
                Models.Chapter chapter = chapters.get(i);
                String badgeNum = String.format(Locale.US, "%02d", i + 1);
                Models.Lesson firstLesson = null;
                if (chapter.lessons != null && !chapter.lessons.isEmpty()) {
                    for (Models.Lesson l : chapter.lessons) {
                        if (l.canWatch || l.isDemo || course.isEnrolled) {
                            firstLesson = l;
                            break;
                        }
                    }
                    if (firstLesson == null) firstLesson = chapter.lessons.get(0);
                }
                String thumbUrl = (firstLesson != null && firstLesson.thumbnailUrl != null && !firstLesson.thumbnailUrl.isEmpty())
                        ? firstLesson.thumbnailUrl
                        : null;
                final Models.Lesson targetLesson = firstLesson;

                View card = createMediaHubCard(
                        cardSurface, cardStroke, tintCircleBg, royalBlue, primaryText,
                        gradColors, thumbUrl, chapter.title, badgeNum, "CHAPTER", chapter.title,
                        v -> {
                            if (targetLesson != null) {
                                openPlayer(targetLesson);
                            } else {
                                Toast.makeText(this, "No lectures uploaded in this chapter yet.", Toast.LENGTH_SHORT).show();
                            }
                        }
                );
                enrolledHubContainer.addView(card);
            }
            return;
        }

        // =====================================================================
        // LEVEL 1: COURSE SUBJECTS HUB (Screenshots 1 & 2)
        // =====================================================================
        LinearLayout topCourseCard = createSurfaceCard(cardSurface, cardStroke, 24);
        topCourseCard.setPadding(dp(20), dp(18), dp(20), dp(22));

        LinearLayout headerTopRow = new LinearLayout(this);
        headerTopRow.setOrientation(LinearLayout.HORIZONTAL);
        headerTopRow.setGravity(Gravity.CENTER_VERTICAL);
        LinearLayout backRow = createBackPillRow(tintCircleBg, royalBlue, primaryText, this::finish);
        LinearLayout.LayoutParams backWrapLp = new LinearLayout.LayoutParams(
                0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f);
        FrameLayout backHolder = new FrameLayout(this);
        backHolder.setLayoutParams(backWrapLp);
        backHolder.addView(backRow);
        headerTopRow.addView(backHolder);

        TextView tvTierPill = new TextView(this);
        tvTierPill.setTextSize(11.5f);
        tvTierPill.setTypeface(null, Typeface.BOLD);
        tvTierPill.setPadding(dp(12), dp(6), dp(12), dp(6));
        if (course.adsEnabled) {
            tvTierPill.setText("Remove Ads · " + Models.formatPrice(resolveCoursePaidPriceCents()));
            tvTierPill.setTextColor(Color.WHITE);
            GradientDrawable upgPillBg = new GradientDrawable(
                    GradientDrawable.Orientation.LEFT_RIGHT,
                    new int[]{royalBlue, Color.parseColor("#7C3AED")}
            );
            upgPillBg.setCornerRadius(dp(14));
            tvTierPill.setBackground(upgPillBg);
            tvTierPill.setOnClickListener(v -> openUpgradeToAdFree());
        } else if (course.trialActive) {
            int daysLeft = Math.max(1, (int) Math.ceil(course.trialRemainingSec / 86400.0));
            tvTierPill.setText("7-Day Trial · " + daysLeft + "d left");
            tvTierPill.setTextColor(Color.parseColor("#10B981"));
            GradientDrawable trialBg = new GradientDrawable();
            trialBg.setColor(Color.parseColor("#1F10B981"));
            trialBg.setCornerRadius(dp(14));
            trialBg.setStroke(dp(1), Color.parseColor("#4D10B981"));
            tvTierPill.setBackground(trialBg);
            tvTierPill.setOnClickListener(v -> openUpgradeToAdFree());
        } else {
            tvTierPill.setText("✓ Ad-Free");
            tvTierPill.setTextColor(Color.parseColor("#10B981"));
            GradientDrawable adFreeBg = new GradientDrawable();
            adFreeBg.setColor(Color.parseColor("#1F10B981"));
            adFreeBg.setCornerRadius(dp(14));
            adFreeBg.setStroke(dp(1), Color.parseColor("#4D10B981"));
            tvTierPill.setBackground(adFreeBg);
        }
        headerTopRow.addView(tvTierPill);
        topCourseCard.addView(headerTopRow);

        TextView tvCourseHeading = new TextView(this);
        tvCourseHeading.setText(course.title);
        tvCourseHeading.setTextColor(primaryText);
        tvCourseHeading.setTextSize(22f);
        tvCourseHeading.setTypeface(null, Typeface.BOLD);
        tvCourseHeading.setLineSpacing(dp(3), 1.0f);
        LinearLayout.LayoutParams chLp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        chLp.topMargin = dp(16);
        tvCourseHeading.setLayoutParams(chLp);
        topCourseCard.addView(tvCourseHeading);
        enrolledHubContainer.addView(topCourseCard);

        // Horizontal Pill Tabs: Subjects | Notices | Exams | Notes
        HorizontalScrollView tabHsv = new HorizontalScrollView(this);
        tabHsv.setHorizontalScrollBarEnabled(false);
        LinearLayout.LayoutParams hsvLp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        hsvLp.topMargin = dp(14);
        hsvLp.bottomMargin = dp(4);
        tabHsv.setLayoutParams(hsvLp);

        LinearLayout tabRow = new LinearLayout(this);
        tabRow.setOrientation(LinearLayout.HORIZONTAL);
        tabRow.setGravity(Gravity.CENTER_VERTICAL);

        Object[][] tabDefs = new Object[][]{
                {"subjects", "Subjects", R.drawable.ic_book_open},
                {"notices", "Notices", R.drawable.ic_bell_custom},
                {"exams", "Exams", R.drawable.ic_exams},
                {"notes", "Notes", R.drawable.ic_doc_sheet}
        };

        for (Object[] def : tabDefs) {
            final String tabKey = (String) def[0];
            String tabLabel = (String) def[1];
            int iconRes = (int) def[2];
            boolean active = tabKey.equals(hubTab);

            LinearLayout pill = new LinearLayout(this);
            pill.setOrientation(LinearLayout.HORIZONTAL);
            pill.setGravity(Gravity.CENTER_VERTICAL);
            pill.setPadding(dp(15), dp(10), dp(16), dp(10));
            LinearLayout.LayoutParams pLp = new LinearLayout.LayoutParams(
                    ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT);
            pLp.setMarginEnd(dp(10));
            pill.setLayoutParams(pLp);

            GradientDrawable pBg = new GradientDrawable();
            pBg.setColor(cardSurface);
            pBg.setCornerRadius(dp(15));
            pBg.setStroke(dp(active ? 2 : 1), active ? royalBlue : cardStroke);
            pill.setBackground(pBg);

            ImageView iv = new ImageView(this);
            iv.setLayoutParams(new LinearLayout.LayoutParams(dp(17), dp(17)));
            iv.setImageResource(iconRes);
            iv.setColorFilter(active ? royalBlue : mutedText);
            pill.addView(iv);

            TextView tv = new TextView(this);
            tv.setText(tabLabel);
            tv.setTextColor(active ? primaryText : mutedText);
            tv.setTextSize(13.5f);
            tv.setTypeface(null, active ? Typeface.BOLD : Typeface.NORMAL);
            LinearLayout.LayoutParams tLp = new LinearLayout.LayoutParams(
                    ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT);
            tLp.setMarginStart(dp(7));
            tv.setLayoutParams(tLp);
            pill.addView(tv);

            pill.setOnClickListener(v -> {
                hubTab = tabKey;
                renderEnrolledHub();
            });
            tabRow.addView(pill);
        }
        tabHsv.addView(tabRow);
        enrolledHubContainer.addView(tabHsv);

        // Render active tab content
        if ("subjects".equals(hubTab)) {
            List<Models.CourseSubject> subjects = buildNormalizedSubjects();
            if (subjects.isEmpty()) {
                enrolledHubContainer.addView(createEmptyHubCard(
                        cardSurface, cardStroke, primaryText, mutedText,
                        "No subjects added yet",
                        "Subjects and recorded lectures will appear here once published."
                ));
            } else {
                for (int i = 0; i < subjects.size(); i++) {
                    final int sIdx = i;
                    final Models.CourseSubject sub = subjects.get(i);
                    String badgeNum = String.format(Locale.US, "%02d", i + 1);
                    int[] gradColors = SUBJECT_GRADIENTS[i % SUBJECT_GRADIENTS.length];
                    String firstThumb = findFirstSubjectThumbnail(sub);

                    View card = createMediaHubCard(
                            cardSurface, cardStroke, tintCircleBg, royalBlue, primaryText,
                            gradColors, firstThumb, stripHeadline(sub.name), badgeNum, "SUBJECT", sub.name,
                            v -> {
                                activeSubjectIndex = sIdx;
                                activeSubjectForChapters = sub;
                                renderEnrolledHub();
                                enrolledHubScroll.scrollTo(0, 0);
                            }
                    );
                    enrolledHubContainer.addView(card);
                }
            }
        } else if ("notices".equals(hubTab)) {
            List<Models.CourseNote> notices = new ArrayList<>();
            for (Models.CourseNote n : collectAllCourseNotes()) {
                if (isNoticeNote(n)) notices.add(n);
            }
            if (notices.isEmpty()) {
                enrolledHubContainer.addView(createEmptyHubCard(
                        cardSurface, cardStroke, primaryText, mutedText,
                        "No course notices yet",
                        "Batch announcements and class schedule updates will appear here."
                ));
            } else {
                for (Models.CourseNote notice : notices) {
                    enrolledHubContainer.addView(createResourceRowCard(
                            cardSurface, cardStroke, tintCircleBg, royalBlue, primaryText, mutedText,
                            R.drawable.ic_bell_custom,
                            notice.title,
                            notice.description != null && !notice.description.isEmpty()
                                    ? notice.description
                                    : "Course announcement",
                            v -> openNoteOrDialog(notice)
                    ));
                }
            }
        } else if ("exams".equals(hubTab)) {
            List<Models.ExamSummary> exams = collectAllCourseExams();
            if (exams.isEmpty()) {
                enrolledHubContainer.addView(createEmptyHubCard(
                        cardSurface, cardStroke, primaryText, mutedText,
                        "No exams scheduled yet",
                        "Model tests and chapter exams for this course will appear here."
                ));
            } else {
                for (Models.ExamSummary ex : exams) {
                    enrolledHubContainer.addView(createResourceRowCard(
                            cardSurface, cardStroke, tintCircleBg, royalBlue, primaryText, mutedText,
                            R.drawable.ic_exams,
                            ex.title,
                            ex.questionCount + " Qs · " + ex.durationMinutes + " min · " + (int) ex.totalMarks + " marks",
                            v -> {
                                Intent i = new Intent(this, TakeExamActivity.class);
                                i.putExtra("examId", ex.id);
                                i.putExtra("examTitle", ex.title);
                                startActivity(i);
                            }
                    ));
                }
            }
        } else if ("notes".equals(hubTab)) {
            List<Models.CourseNote> studyNotes = new ArrayList<>();
            for (Models.CourseNote n : collectAllCourseNotes()) {
                if (!isNoticeNote(n)) studyNotes.add(n);
            }
            if (studyNotes.isEmpty()) {
                enrolledHubContainer.addView(createEmptyHubCard(
                        cardSurface, cardStroke, primaryText, mutedText,
                        "No handouts uploaded yet",
                        "Lecture sheets, session notes, practice sets, and solutions will appear here."
                ));
            } else {
                for (Models.CourseNote note : studyNotes) {
                    enrolledHubContainer.addView(createResourceRowCard(
                            cardSurface, cardStroke, tintCircleBg, royalBlue, primaryText, mutedText,
                            R.drawable.ic_doc_sheet,
                            note.title,
                            note.topic != null && !note.topic.isEmpty()
                                    ? note.topic
                                    : (note.description != null ? note.description : "Download class handout"),
                            v -> openNoteOrDialog(note)
                    ));
                }
            }
        }
    }

    private String findFirstSubjectThumbnail(Models.CourseSubject sub) {
        if (sub.chapters == null) return null;
        for (Models.Chapter ch : sub.chapters) {
            if (ch.lessons == null) continue;
            for (Models.Lesson l : ch.lessons) {
                if (l.thumbnailUrl != null && !l.thumbnailUrl.isEmpty()) {
                    return l.thumbnailUrl;
                }
            }
        }
        return null;
    }

    private LinearLayout createSurfaceCard(int surfaceColor, int strokeColor, int radiusDp) {
        LinearLayout card = new LinearLayout(this);
        card.setOrientation(LinearLayout.VERTICAL);
        GradientDrawable bg = new GradientDrawable();
        bg.setColor(surfaceColor);
        bg.setCornerRadius(dp(radiusDp));
        bg.setStroke(dp(1), strokeColor);
        card.setBackground(bg);
        return card;
    }

    private LinearLayout createBackPillRow(int circleBgColor, int blueColor, int textColor, Runnable onBackClick) {
        LinearLayout row = new LinearLayout(this);
        row.setOrientation(LinearLayout.HORIZONTAL);
        row.setGravity(Gravity.CENTER_VERTICAL);
        row.setLayoutParams(new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT));

        ImageView ivBack = new ImageView(this);
        LinearLayout.LayoutParams ivLp = new LinearLayout.LayoutParams(dp(34), dp(34));
        ivBack.setLayoutParams(ivLp);
        ivBack.setPadding(dp(8), dp(8), dp(8), dp(8));
        ivBack.setImageResource(R.drawable.ic_back);
        ivBack.setColorFilter(blueColor);
        GradientDrawable cBg = new GradientDrawable();
        cBg.setShape(GradientDrawable.OVAL);
        cBg.setColor(circleBgColor);
        ivBack.setBackground(cBg);
        row.addView(ivBack);

        TextView tvBack = new TextView(this);
        tvBack.setText("Back");
        tvBack.setTextColor(textColor);
        tvBack.setTextSize(15f);
        tvBack.setTypeface(null, Typeface.BOLD);
        LinearLayout.LayoutParams tLp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        tLp.setMarginStart(dp(10));
        tvBack.setLayoutParams(tLp);
        row.addView(tvBack);

        row.setOnClickListener(v -> onBackClick.run());
        return row;
    }

    private View createMediaHubCard(
            int surfaceColor,
            int strokeColor,
            int circleBgColor,
            int blueColor,
            int primaryTextColor,
            int[] bannerGradColors,
            String thumbUrl,
            String bannerHeadline,
            String badgeNumber,
            String tagLabel,
            String mainTitle,
            View.OnClickListener onClick
    ) {
        LinearLayout card = new LinearLayout(this);
        card.setOrientation(LinearLayout.HORIZONTAL);
        card.setGravity(Gravity.CENTER_VERTICAL);
        card.setPadding(dp(13), dp(13), dp(14), dp(13));
        LinearLayout.LayoutParams cardLp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        cardLp.topMargin = dp(12);
        card.setLayoutParams(cardLp);

        GradientDrawable cBg = new GradientDrawable();
        cBg.setColor(surfaceColor);
        cBg.setCornerRadius(dp(22));
        cBg.setStroke(dp(1), strokeColor);
        card.setBackground(cBg);

        // Left 16:9 Academic Banner + #1570EF Pill Badge (01, 02...)
        FrameLayout bannerFrame = new FrameLayout(this);
        LinearLayout.LayoutParams bfLp = new LinearLayout.LayoutParams(dp(124), dp(72));
        bfLp.setMarginEnd(dp(13));
        bannerFrame.setLayoutParams(bfLp);
        bannerFrame.setClipToOutline(true);

        GradientDrawable bannerGrad = new GradientDrawable(
                GradientDrawable.Orientation.TL_BR, bannerGradColors);
        bannerGrad.setCornerRadius(dp(14));
        bannerFrame.setBackground(bannerGrad);

        if (thumbUrl != null && !thumbUrl.isEmpty()) {
            ImageView ivThumb = new ImageView(this);
            ivThumb.setLayoutParams(new FrameLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
            ivThumb.setScaleType(ImageView.ScaleType.CENTER_CROP);
            ivThumb.setAlpha(0.38f);
            Glide.with(this).load(ApiClient.resolveUrl(thumbUrl)).centerCrop().into(ivThumb);
            bannerFrame.addView(ivThumb);
        }

        TextView tvBannerText = new TextView(this);
        tvBannerText.setText(bannerHeadline);
        tvBannerText.setTextColor(Color.parseColor("#FCD34D"));
        tvBannerText.setTextSize(11f);
        tvBannerText.setTypeface(null, Typeface.BOLD);
        tvBannerText.setGravity(Gravity.CENTER);
        tvBannerText.setMaxLines(2);
        tvBannerText.setEllipsize(TextUtils.TruncateAt.END);
        tvBannerText.setPadding(dp(8), dp(6), dp(8), dp(10));
        bannerFrame.addView(tvBannerText, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));

        TextView tvBadge = new TextView(this);
        tvBadge.setText(badgeNumber);
        tvBadge.setTextColor(Color.WHITE);
        tvBadge.setTextSize(10.5f);
        tvBadge.setTypeface(null, Typeface.BOLD);
        tvBadge.setPadding(dp(8), dp(2), dp(8), dp(2));
        GradientDrawable badgeBg = new GradientDrawable();
        badgeBg.setColor(blueColor);
        badgeBg.setCornerRadius(dp(8));
        badgeBg.setStroke(dp(1), Color.parseColor("#55FFFFFF"));
        tvBadge.setBackground(badgeBg);
        FrameLayout.LayoutParams badgeLp = new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT,
                Gravity.BOTTOM | Gravity.END);
        badgeLp.setMargins(0, 0, dp(6), dp(5));
        tvBadge.setLayoutParams(badgeLp);
        bannerFrame.addView(tvBadge);

        card.addView(bannerFrame);

        // Center Column: • SUBJECT / • CHAPTER + Bold 2-line Title
        LinearLayout midCol = new LinearLayout(this);
        midCol.setOrientation(LinearLayout.VERTICAL);
        midCol.setLayoutParams(new LinearLayout.LayoutParams(
                0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f));

        LinearLayout tagRow = new LinearLayout(this);
        tagRow.setOrientation(LinearLayout.HORIZONTAL);
        tagRow.setGravity(Gravity.CENTER_VERTICAL);

        View dot = new View(this);
        GradientDrawable dotBg = new GradientDrawable();
        dotBg.setShape(GradientDrawable.OVAL);
        dotBg.setColor(blueColor);
        dot.setBackground(dotBg);
        LinearLayout.LayoutParams dotLp = new LinearLayout.LayoutParams(dp(6), dp(6));
        dotLp.setMarginEnd(dp(5));
        dot.setLayoutParams(dotLp);
        tagRow.addView(dot);

        TextView tvTag = new TextView(this);
        tvTag.setText(tagLabel);
        tvTag.setTextColor(blueColor);
        tvTag.setTextSize(10.5f);
        tvTag.setTypeface(null, Typeface.BOLD);
        tvTag.setLetterSpacing(0.08f);
        tagRow.addView(tvTag);
        midCol.addView(tagRow);

        TextView tvTitle = new TextView(this);
        tvTitle.setText(mainTitle);
        tvTitle.setTextColor(primaryTextColor);
        tvTitle.setTextSize(15.5f);
        tvTitle.setTypeface(null, Typeface.BOLD);
        tvTitle.setMaxLines(2);
        tvTitle.setEllipsize(TextUtils.TruncateAt.END);
        tvTitle.setLineSpacing(dp(2), 1.0f);
        LinearLayout.LayoutParams mtLp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        mtLp.topMargin = dp(4);
        tvTitle.setLayoutParams(mtLp);
        midCol.addView(tvTitle);

        card.addView(midCol);

        // Right Light-Blue Circular > Chevron
        ImageView ivChevron = new ImageView(this);
        LinearLayout.LayoutParams chLp = new LinearLayout.LayoutParams(dp(34), dp(34));
        chLp.setMarginStart(dp(8));
        ivChevron.setLayoutParams(chLp);
        ivChevron.setPadding(dp(8), dp(8), dp(8), dp(8));
        ivChevron.setImageResource(R.drawable.ic_chevron_right);
        ivChevron.setColorFilter(blueColor);
        GradientDrawable chBg = new GradientDrawable();
        chBg.setShape(GradientDrawable.OVAL);
        chBg.setColor(circleBgColor);
        ivChevron.setBackground(chBg);
        card.addView(ivChevron);

        card.setOnClickListener(onClick);
        return card;
    }

    private View createResourceRowCard(
            int surfaceColor,
            int strokeColor,
            int iconBoxColor,
            int blueColor,
            int primaryTextColor,
            int mutedTextColor,
            int iconRes,
            String title,
            String subtitle,
            View.OnClickListener onClick
    ) {
        LinearLayout card = new LinearLayout(this);
        card.setOrientation(LinearLayout.HORIZONTAL);
        card.setGravity(Gravity.CENTER_VERTICAL);
        card.setPadding(dp(15), dp(15), dp(15), dp(15));
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        lp.topMargin = dp(12);
        card.setLayoutParams(lp);

        GradientDrawable bg = new GradientDrawable();
        bg.setColor(surfaceColor);
        bg.setCornerRadius(dp(20));
        bg.setStroke(dp(1), strokeColor);
        card.setBackground(bg);

        ImageView ivIcon = new ImageView(this);
        LinearLayout.LayoutParams iLp = new LinearLayout.LayoutParams(dp(44), dp(44));
        iLp.setMarginEnd(dp(13));
        ivIcon.setLayoutParams(iLp);
        ivIcon.setPadding(dp(11), dp(11), dp(11), dp(11));
        ivIcon.setImageResource(iconRes);
        ivIcon.setColorFilter(blueColor);
        GradientDrawable ibg = new GradientDrawable();
        ibg.setColor(iconBoxColor);
        ibg.setCornerRadius(dp(14));
        ivIcon.setBackground(ibg);
        card.addView(ivIcon);

        LinearLayout textCol = new LinearLayout(this);
        textCol.setOrientation(LinearLayout.VERTICAL);
        textCol.setLayoutParams(new LinearLayout.LayoutParams(
                0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f));

        TextView tvTitle = new TextView(this);
        tvTitle.setText(title);
        tvTitle.setTextColor(primaryTextColor);
        tvTitle.setTextSize(15f);
        tvTitle.setTypeface(null, Typeface.BOLD);
        tvTitle.setMaxLines(1);
        tvTitle.setEllipsize(TextUtils.TruncateAt.END);
        textCol.addView(tvTitle);

        TextView tvSub = new TextView(this);
        tvSub.setText(subtitle);
        tvSub.setTextColor(mutedTextColor);
        tvSub.setTextSize(12.5f);
        tvSub.setMaxLines(2);
        tvSub.setEllipsize(TextUtils.TruncateAt.END);
        tvSub.setPadding(0, dp(2), 0, 0);
        textCol.addView(tvSub);

        card.addView(textCol);

        ImageView ivOpen = new ImageView(this);
        LinearLayout.LayoutParams oLp = new LinearLayout.LayoutParams(dp(20), dp(20));
        oLp.setMarginStart(dp(8));
        ivOpen.setLayoutParams(oLp);
        ivOpen.setImageResource(R.drawable.ic_external_open);
        ivOpen.setColorFilter(mutedTextColor);
        card.addView(ivOpen);

        card.setOnClickListener(onClick);
        return card;
    }

    private View createEmptyHubCard(
            int surfaceColor,
            int strokeColor,
            int primaryTextColor,
            int mutedTextColor,
            String heading,
            String subtitle
    ) {
        LinearLayout card = createSurfaceCard(surfaceColor, strokeColor, 22);
        card.setGravity(Gravity.CENTER);
        card.setPadding(dp(24), dp(34), dp(24), dp(34));
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        lp.topMargin = dp(14);
        card.setLayoutParams(lp);

        TextView tvH = new TextView(this);
        tvH.setText(heading);
        tvH.setTextColor(primaryTextColor);
        tvH.setTextSize(15f);
        tvH.setTypeface(null, Typeface.BOLD);
        tvH.setGravity(Gravity.CENTER);
        card.addView(tvH);

        TextView tvS = new TextView(this);
        tvS.setText(subtitle);
        tvS.setTextColor(mutedTextColor);
        tvS.setTextSize(12.5f);
        tvS.setGravity(Gravity.CENTER);
        tvS.setPadding(0, dp(6), 0, 0);
        card.addView(tvS);
        return card;
    }

    private void openNoteOrDialog(Models.CourseNote note) {
        if (note == null) return;
        if (note.locked) {
            Toast.makeText(this, "Enroll in this course to open this handout.", Toast.LENGTH_SHORT).show();
            return;
        }
        if (note.fileUrl != null && !note.fileUrl.trim().isEmpty()) {
            try {
                String resolved = ApiClient.resolveUrl(note.fileUrl.trim());
                BrowserLauncher.openInDefaultBrowser(this, resolved);
                return;
            } catch (Exception e) {
                Toast.makeText(this, "Unable to open attachment link.", Toast.LENGTH_SHORT).show();
                return;
            }
        }
        String body = (note.content != null && !note.content.trim().isEmpty())
                ? note.content.trim()
                : (note.description != null ? note.description.trim() : "");
        if (!body.isEmpty()) {
            new AlertDialog.Builder(this)
                    .setTitle(note.title)
                    .setMessage(body)
                    .setPositiveButton("Close", null)
                    .show();
        } else {
            Toast.makeText(this, "Material file has not been uploaded yet.", Toast.LENGTH_SHORT).show();
        }
    }

    // =========================================================================
    // UNENROLLED PREMIUM OVERVIEW
    // =========================================================================
    private void renderUnenrolledOverview() {
        tvDetailTitle.setText(course.title);
        tvDetailInstructor.setText("By " + course.instructorName
                + (course.instructorTitle != null ? " · " + course.instructorTitle : ""));

        StringBuilder meta = new StringBuilder();
        if (course.className != null && !course.className.isEmpty()) {
            meta.append(course.className).append(" · ");
        }
        if (course.batchName != null && !course.batchName.isEmpty()) {
            meta.append(course.batchName).append(" · ");
        }
        meta.append(course.totalLessons).append(" lessons · ")
                .append(Models.formatDuration(course.totalDurationSec));
        tvDetailMeta.setText(meta.toString());

        tvDetailDesc.setText(course.description != null ? course.description : course.subtitle);
        int paidPrice = resolveCoursePaidPriceCents();
        int origPrice = Models.resolveOriginalCents(course.originalCents, paidPrice);
        int discPct = Models.resolveDiscountPercent(0, paidPrice, origPrice);
        String priceLabel = Models.formatPrice(paidPrice);
        String origLabel = Models.formatPrice(origPrice);

        android.text.SpannableStringBuilder ssb = new android.text.SpannableStringBuilder();
        ssb.append(priceLabel).append("  ");
        int strikeStart = ssb.length();
        ssb.append(origLabel);
        int strikeEnd = ssb.length();
        ssb.setSpan(new android.text.style.StrikethroughSpan(), strikeStart, strikeEnd, android.text.Spanned.SPAN_EXCLUSIVE_EXCLUSIVE);
        ssb.setSpan(new android.text.style.ForegroundColorSpan(Color.parseColor("#94A3B8")), strikeStart, strikeEnd, android.text.Spanned.SPAN_EXCLUSIVE_EXCLUSIVE);
        if (discPct > 0) {
            ssb.append("  (").append(String.valueOf(discPct)).append("% OFF)");
        }
        if (!course.userHasUsedTrial) {
            ssb.append("  ·  7-Day Free Trial");
            btnEnroll.setText("7-Day Free Trial / Enroll (" + priceLabel + " or ৳0)");
        } else {
            ssb.append("  ·  or ৳0 Free w/ Ads");
            btnEnroll.setText("Enroll Free (৳0) / Buy Ad-Free (" + priceLabel + ")");
        }
        tvDetailPrice.setText(ssb);

        Glide.with(this)
                .load(ApiClient.resolveUrl(course.coverUrl != null ? course.coverUrl : course.thumbnailUrl))
                .centerCrop()
                .placeholder(R.color.bg_surface_elevated)
                .into(ivDetailCover);

        curriculumContainer.removeAllViews();
        LayoutInflater inflater = LayoutInflater.from(this);
        if (course.chapters == null || course.chapters.isEmpty()) {
            TextView tv = new TextView(this);
            tv.setText("No preview lessons uploaded yet.");
            tv.setTextColor(ContextCompat.getColor(this, R.color.text_secondary));
            tv.setTextSize(13f);
            tv.setPadding(0, dp(14), 0, dp(14));
            curriculumContainer.addView(tv);
            return;
        }

        for (Models.Chapter ch : course.chapters) {
            TextView chHeader = new TextView(this);
            chHeader.setText(ch.title);
            chHeader.setTextColor(Color.parseColor("#1570EF"));
            chHeader.setTextSize(14f);
            chHeader.setTypeface(null, Typeface.BOLD);
            chHeader.setPadding(0, dp(14), 0, dp(8));
            curriculumContainer.addView(chHeader);

            if (ch.lessons != null) {
                for (Models.Lesson l : ch.lessons) {
                    View row = inflater.inflate(R.layout.item_lesson_row, curriculumContainer, false);
                    ImageView ivState = row.findViewById(R.id.ivLessonState);
                    TextView tvTitle = row.findViewById(R.id.tvLessonTitle);
                    TextView tvMeta = row.findViewById(R.id.tvLessonMeta);
                    TextView btnAction = row.findViewById(R.id.btnLessonAction);

                    tvTitle.setText(l.title);
                    tvMeta.setText((l.isDemo ? "FREE DEMO · " : "") + Models.formatDuration(l.durationSec));
                    if (l.canWatch || l.isDemo) {
                        ivState.setImageResource(R.drawable.ic_play);
                        btnAction.setText("Preview");
                        btnAction.setBackgroundResource(R.drawable.bg_nav_active_pill);
                        row.setOnClickListener(v -> openPlayer(l));
                    } else {
                        ivState.setImageResource(R.drawable.ic_lock);
                        btnAction.setText("Locked");
                        btnAction.setBackgroundResource(R.drawable.bg_input_field);
                        row.setOnClickListener(v -> {
                            Toast.makeText(this, "Enroll Free (with Ads) or Buy Ad-Free to unlock all lectures.", Toast.LENGTH_SHORT).show();
                            handleEnroll();
                        });
                    }
                    curriculumContainer.addView(row);
                }
            }
        }
    }

    private void openPlayer(Models.Lesson lesson) {
        Intent i = new Intent(this, VideoPlayerActivity.class);
        i.putExtra("lessonId", lesson.id);
        i.putExtra("lessonTitle", lesson.title);
        startActivity(i);
    }

    private void handleEnroll() {
        if (course == null) return;
        if (!ApiClient.isLoggedIn()) {
            startActivity(new Intent(this, AuthActivity.class));
            return;
        }
        needsReloadOnResume = true;
        Intent enrollIntent = new Intent(this, CourseEnrollActivity.class);
        enrollIntent.putExtra("slug", course.slug);
        enrollIntent.putExtra("title", course.title);
        enrollIntent.putExtra("fromDetail", true);
        startActivity(enrollIntent);
        overridePendingTransition(R.anim.theme_fade_in, R.anim.theme_fade_out);
    }

    @Override
    protected void onDestroy() {
        adHandler.removeCallbacksAndMessages(null);
        if (activeEntryAdDialog != null && activeEntryAdDialog.isShowing()) {
            activeEntryAdDialog.dismiss();
        }
        super.onDestroy();
    }

    private int dp(int val) {
        return Math.round(val * getResources().getDisplayMetrics().density);
    }
}
