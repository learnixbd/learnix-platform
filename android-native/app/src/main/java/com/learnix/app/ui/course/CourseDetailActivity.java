package com.learnix.app.ui.course;

import android.app.AlertDialog;
import android.content.Intent;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.os.Bundle;
import android.text.TextUtils;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.LayoutInflater;
import android.view.View;
import android.view.ViewGroup;
import android.widget.Button;
import android.widget.FrameLayout;
import android.widget.ImageButton;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.ProgressBar;
import android.widget.ScrollView;
import android.widget.TextView;
import android.widget.Toast;

import androidx.appcompat.app.AppCompatActivity;
import androidx.cardview.widget.CardView;
import androidx.core.content.ContextCompat;
import androidx.core.content.res.ResourcesCompat;

import com.bumptech.glide.Glide;
import com.learnix.app.BuildConfig;
import com.learnix.app.LearnixNativeCore;
import com.learnix.app.R;
import com.learnix.app.core.ApiClient;
import com.learnix.app.core.ForceUpdateManager;
import com.learnix.app.core.ThemeManager;
import com.learnix.app.core.UiInsets;
import com.learnix.app.data.Models;
import com.learnix.app.ui.MainActivity;
import com.learnix.app.ui.auth.AuthActivity;
import com.learnix.app.ui.exams.TakeExamActivity;
import com.learnix.app.ui.player.VideoPlayerActivity;

import java.util.ArrayList;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;

/**
 * 1:1 Pixel-Exact `#course`, `#chapters`, `#empty`, and `#c1` implementation matching `Learnix home redesign.html`:
 * - Level 1 (`#course`):
 *   - `.th`: `44dp` rounded-`15dp` white back button + Course Title + green `<em class="tg ok">✓ Enrolled</em>` (`#DCFCE7` / `#047857`)
 *   - `.seg.ct`: 4-tab `#EDE8FA` rounded-`18dp` segmented control (`Subjects` | `Notices` | `Exams` | `Notes`), active white card `#5B16D0`
 *   - `.bx.sj`: Rounded-`24dp` white subject cards (`138dp x 78dp` rounded-`16dp` subject artwork, `<small>SUBJECT 01</small>` `#6A1FE8` + `18sp` ExtraBold subject name, right `38dp x 38dp` rounded-`13dp` `#6A1FE8` purple box with white `›`)
 *   - `#c1` empty course state when 0 subjects/lessons exist yet (`ক্লাস শীঘ্রই আসছে` + `ক্লাস যোগ হলে তোমাকে জানানো হবে` + `অন্য কোর্স দেখো`)
 * - Level 2 (`#chapters`):
 *   - `.hb`: Curved royal-nebula purple header (`#3B118F -> #160633`, bottom corners `34dp`, `42dp` `#FFFFFF26` back button, uppercase `#CDB6FF` course title, `30sp` ExtraBold white subject title, `#D9CCFA` `Nটি অধ্যায়`)
 *   - `.cl .li`: Rounded-`22dp` white chapter cards with `52dp x 52dp` rounded-`17dp` purple-gradient (`#9155F7 -> #4C1BB8`) Bangla-numbered (`০১`, `০২`...) badge + chapter title + `<small>অধ্যায়</small>` + `›`
 * - Level 3 (`#empty`): Shown when tapping an empty chapter (`ক্লাস শীঘ্রই আসছে` · `এই অধ্যায়ের ভিডিও এখনো যোগ হয়নি`).
 */
public class CourseDetailActivity extends AppCompatActivity {
    private static final int[][] SUBJECT_GRADIENTS = new int[][]{
            {Color.parseColor("#3B118F"), Color.parseColor("#6A1FE8")},
            {Color.parseColor("#1E3A8A"), Color.parseColor("#2563EB")},
            {Color.parseColor("#065F46"), Color.parseColor("#059669")},
            {Color.parseColor("#701A75"), Color.parseColor("#A21CAF")},
            {Color.parseColor("#7C2D12"), Color.parseColor("#EA580C")},
            {Color.parseColor("#881337"), Color.parseColor("#E11D48")}
    };
    private static final String[] BN_DIGITS = {"০", "১", "২", "৩", "৪", "৫", "৬", "৭", "৮", "৯"};

    private boolean isDarkTheme = false;
    private Typeface fontMedium;
    private Typeface fontBold;
    private Typeface fontExtraBold;
    private Typeface fontBnBold;

    private String slug;
    private Models.CourseDetail course;
    private boolean needsReloadOnResume = false;

    // Enrolled Course Hub navigation state
    private String hubTab = "subjects"; // subjects | notices | exams | notes
    private Models.CourseSubject activeSubjectForChapters = null;
    private Models.Chapter activeEmptyChapter = null;

    private ProgressBar detailProgress;
    private FrameLayout courseFixedTopBarHost;
    private View enrolledHubFrame;
    private ScrollView enrolledHubScroll;
    private LinearLayout enrolledHubContainer;
    private View chaptersStatusShield;
    private View chaptersCollapsedBar;
    private TextView tvChaptersCollapsedTitle;
    private View activeChaptersHeroView;
    private View detailFrameHost;
    private ScrollView detailScroll;
    private View unenrolledStatusShield;
    private View unenrolledCollapsedBar;
    private TextView tvUnenrolledCollapsedTitle;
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

        isDarkTheme = ThemeManager.isDarkMode(this);
        fontMedium = ResourcesCompat.getFont(this, R.font.plus_jakarta_sans_medium);
        fontBold = ResourcesCompat.getFont(this, R.font.plus_jakarta_sans_bold);
        fontExtraBold = ResourcesCompat.getFont(this, R.font.plus_jakarta_sans_extrabold);
        fontBnBold = ResourcesCompat.getFont(this, R.font.hind_siliguri_bold);

        setContentView(R.layout.activity_course_detail);
        UiInsets.applyBottomInset(findViewById(R.id.enrolledHubScroll));
        UiInsets.applyBottomInset(findViewById(R.id.detailScroll));

        slug = getIntent().getStringExtra("slug");

        ImageButton btnBack = findViewById(R.id.btnDetailBack);
        if (btnBack != null) {
            UiInsets.applyTopMarginInset(btnBack);
            btnBack.setOnClickListener(v -> finish());
        }

        detailProgress = findViewById(R.id.detailProgress);
        courseFixedTopBarHost = findViewById(R.id.courseFixedTopBarHost);
        enrolledHubFrame = findViewById(R.id.enrolledHubFrame);
        enrolledHubScroll = findViewById(R.id.enrolledHubScroll);
        enrolledHubContainer = findViewById(R.id.enrolledHubContainer);
        chaptersStatusShield = findViewById(R.id.chaptersStatusShield);
        chaptersCollapsedBar = findViewById(R.id.chaptersCollapsedBar);
        tvChaptersCollapsedTitle = findViewById(R.id.tvChaptersCollapsedTitle);
        detailFrameHost = findViewById(R.id.detailFrameHost);
        detailScroll = findViewById(R.id.detailScroll);
        unenrolledStatusShield = findViewById(R.id.unenrolledStatusShield);
        unenrolledCollapsedBar = findViewById(R.id.unenrolledCollapsedBar);
        tvUnenrolledCollapsedTitle = findViewById(R.id.tvUnenrolledCollapsedTitle);

        if (courseFixedTopBarHost != null) {
            GradientDrawable fixedThBg = new GradientDrawable();
            fixedThBg.setColor(Color.parseColor(isDarkTheme ? "#1A1430" : "#FFFFFF"));
            float r26 = dp(26);
            fixedThBg.setCornerRadii(new float[]{0f, 0f, 0f, 0f, r26, r26, r26, r26});
            courseFixedTopBarHost.setBackground(fixedThBg);
            UiInsets.applyTopInset(courseFixedTopBarHost);
        }

        if (chaptersStatusShield != null) {
            UiInsets.applyStatusBarHeight(chaptersStatusShield);
        }
        if (unenrolledStatusShield != null) {
            UiInsets.applyStatusBarHeight(unenrolledStatusShield);
        }

        if (unenrolledCollapsedBar != null) {
            GradientDrawable uCbBg = new GradientDrawable(
                    GradientDrawable.Orientation.TL_BR,
                    new int[]{Color.parseColor("#7C3AED"), Color.parseColor("#24095E")}
            );
            float r24 = dp(24);
            uCbBg.setCornerRadii(new float[]{0f, 0f, 0f, 0f, r24, r24, r24, r24});
            unenrolledCollapsedBar.setBackground(uCbBg);
            UiInsets.applyTopInset(unenrolledCollapsedBar);

            ImageButton uBack = findViewById(R.id.btnUnenrolledCollapsedBack);
            if (uBack != null) {
                GradientDrawable uBackBg = new GradientDrawable();
                uBackBg.setCornerRadius(dp(14));
                uBackBg.setColor(Color.parseColor("#26FFFFFF"));
                uBack.setBackground(uBackBg);
                uBack.setColorFilter(Color.WHITE);
                uBack.setOnClickListener(v -> finish());
            }

            detailScroll.getViewTreeObserver().addOnScrollChangedListener(() -> {
                if (unenrolledCollapsedBar == null || detailFrameHost == null || detailFrameHost.getVisibility() != View.VISIBLE) {
                    return;
                }
                boolean show = detailScroll.getScrollY() > dp(125);
                if (show && unenrolledCollapsedBar.getVisibility() != View.VISIBLE) {
                    unenrolledCollapsedBar.setAlpha(0f);
                    unenrolledCollapsedBar.setVisibility(View.VISIBLE);
                    unenrolledCollapsedBar.animate().alpha(1f).setDuration(160L).start();
                } else if (!show && unenrolledCollapsedBar.getVisibility() == View.VISIBLE) {
                    unenrolledCollapsedBar.setVisibility(View.GONE);
                }
            });
        }

        if (chaptersCollapsedBar != null) {
            GradientDrawable cbBg = new GradientDrawable(
                    GradientDrawable.Orientation.TL_BR,
                    new int[]{Color.parseColor("#7C3AED"), Color.parseColor("#24095E")}
            );
            float r24 = dp(24);
            cbBg.setCornerRadii(new float[]{0f, 0f, 0f, 0f, r24, r24, r24, r24});
            chaptersCollapsedBar.setBackground(cbBg);
            UiInsets.applyTopInset(chaptersCollapsedBar);

            ImageButton cbBack = findViewById(R.id.btnChaptersCollapsedBack);
            if (cbBack != null) {
                GradientDrawable cbBackBg = new GradientDrawable();
                cbBackBg.setCornerRadius(dp(14));
                cbBackBg.setColor(Color.parseColor("#26FFFFFF"));
                cbBack.setBackground(cbBackBg);
                cbBack.setColorFilter(Color.WHITE);
                cbBack.setOnClickListener(v -> {
                    activeSubjectForChapters = null;
                    renderEnrolledHub();
                    enrolledHubScroll.scrollTo(0, 0);
                });
            }

            enrolledHubScroll.getViewTreeObserver().addOnScrollChangedListener(() -> {
                if (chaptersCollapsedBar == null) return;
                if (activeSubjectForChapters == null || activeEmptyChapter != null || activeChaptersHeroView == null) {
                    chaptersCollapsedBar.setVisibility(View.GONE);
                    return;
                }
                int trigger = dp(38);
                boolean show = enrolledHubScroll.getScrollY() > trigger;
                if (show && chaptersCollapsedBar.getVisibility() != View.VISIBLE) {
                    chaptersCollapsedBar.setAlpha(0f);
                    chaptersCollapsedBar.setVisibility(View.VISIBLE);
                    chaptersCollapsedBar.animate().alpha(1f).setDuration(160L).start();
                } else if (!show && chaptersCollapsedBar.getVisibility() == View.VISIBLE) {
                    chaptersCollapsedBar.setVisibility(View.GONE);
                }
            });
        }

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
        if (activeEmptyChapter != null) {
            activeEmptyChapter = null;
            renderEnrolledHub();
            enrolledHubScroll.scrollTo(0, 0);
            return;
        }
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
        if (courseFixedTopBarHost != null) courseFixedTopBarHost.setVisibility(View.GONE);
        if (enrolledHubFrame != null) enrolledHubFrame.setVisibility(View.GONE);
        if (detailFrameHost != null) detailFrameHost.setVisibility(View.GONE);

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
                        activeEmptyChapter = null;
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
        if (course.isEnrolled) {
            if (detailFrameHost != null) detailFrameHost.setVisibility(View.GONE);
            if (enrolledHubFrame != null) enrolledHubFrame.setVisibility(View.VISIBLE);
            renderEnrolledHub();
        } else {
            if (courseFixedTopBarHost != null) courseFixedTopBarHost.setVisibility(View.GONE);
            if (enrolledHubFrame != null) enrolledHubFrame.setVisibility(View.GONE);
            if (detailFrameHost != null) detailFrameHost.setVisibility(View.VISIBLE);
            UiInsets.setLightStatusBarIcons(this, false);
            renderUnenrolledOverview();
        }
    }

    private int resolveCoursePaidPriceCents() {
        if (course == null) return 49900;
        if (!course.isPremium && course.priceCents == 0 && course.paidPriceCents == 0) return 0;
        if (course.paidPriceCents > 0) return course.paidPriceCents;
        if (course.priceCents > 0) return course.priceCents;
        if (course.originalCents != null && course.originalCents > 0) return course.originalCents;
        return 49900;
    }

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

    private static String toBnNumber(int num, boolean twoDigits) {
        String raw = twoDigits ? String.format(Locale.US, "%02d", num) : String.valueOf(num);
        StringBuilder sb = new StringBuilder(raw.length());
        for (int i = 0; i < raw.length(); i++) {
            char c = raw.charAt(i);
            if (c >= '0' && c <= '9') sb.append(BN_DIGITS[c - '0']);
            else sb.append(c);
        }
        return sb.toString();
    }

    private void mountStickyCourseTopBar(View thBar) {
        if (courseFixedTopBarHost == null) return;
        courseFixedTopBarHost.removeAllViews();
        LinearLayout padWrap = new LinearLayout(this);
        padWrap.setOrientation(LinearLayout.VERTICAL);
        padWrap.setPadding(dp(18), dp(6), dp(18), dp(4));
        padWrap.addView(thBar);
        courseFixedTopBarHost.addView(padWrap);
        courseFixedTopBarHost.setVisibility(View.VISIBLE);
    }

    private void renderEnrolledHub() {
        enrolledHubContainer.removeAllViews();
        activeChaptersHeroView = null;
        if (chaptersCollapsedBar != null) {
            chaptersCollapsedBar.setVisibility(View.GONE);
        }
        if (chaptersStatusShield != null) {
            chaptersStatusShield.setVisibility(View.GONE);
        }
        if (courseFixedTopBarHost != null) {
            courseFixedTopBarHost.removeAllViews();
            courseFixedTopBarHost.setVisibility(View.GONE);
        }

        int primaryText = Color.parseColor(isDarkTheme ? "#F5F3FF" : "#17122E");
        int mutedText = Color.parseColor(isDarkTheme ? "#A59EC2" : "#756F8C");
        int cardSurface = Color.parseColor(isDarkTheme ? "#1A1430" : "#FFFFFF");
        int cardStroke = Color.parseColor(isDarkTheme ? "#2E2452" : "#ECE7F8");

        // =====================================================================
        // LEVEL 3: #empty (Empty Chapter View)
        // =====================================================================
        if (activeEmptyChapter != null) {
            UiInsets.setLightStatusBarIcons(this, !isDarkTheme);
            mountStickyCourseTopBar(buildThTopBar(
                    activeEmptyChapter.title != null && !activeEmptyChapter.title.isEmpty()
                            ? activeEmptyChapter.title
                            : "অধ্যায়",
                    null,
                    false,
                    () -> {
                        activeEmptyChapter = null;
                        renderEnrolledHub();
                        enrolledHubScroll.scrollTo(0, 0);
                    }
            ));

            LinearLayout page = new LinearLayout(this);
            page.setOrientation(LinearLayout.VERTICAL);
            page.setPadding(dp(18), dp(14), dp(18), dp(24));

            page.addView(buildMtEmptyState(
                    R.drawable.ic_book_open,
                    "ক্লাস শীঘ্রই আসছে",
                    "এই অধ্যায়ের ভিডিও এখনো যোগ হয়নি",
                    null,
                    null
            ));
            enrolledHubContainer.addView(page);
            return;
        }

        // =====================================================================
        // LEVEL 2: #chapters (Subject Chapters View with Curved Royal Nebula .hb)
        // =====================================================================
        if (activeSubjectForChapters != null) {
            UiInsets.setLightStatusBarIcons(this, false);
            if (chaptersStatusShield != null) {
                chaptersStatusShield.setVisibility(View.VISIBLE);
            }
            List<Models.Chapter> chapters = activeSubjectForChapters.chapters != null
                    ? activeSubjectForChapters.chapters
                    : new ArrayList<>();

            // .hb { padding: 18px 22px 26px; border-radius: 0 0 34px 34px; background: linear-gradient(135deg,#3b118f,#160633) }
            LinearLayout hb = new LinearLayout(this);
            activeChaptersHeroView = hb;
            if (tvChaptersCollapsedTitle != null) {
                tvChaptersCollapsedTitle.setText(activeSubjectForChapters.name != null ? activeSubjectForChapters.name : "");
            }
            hb.setOrientation(LinearLayout.VERTICAL);
            hb.setPadding(dp(22), dp(18), dp(22), dp(26));
            GradientDrawable hbBg = new GradientDrawable(
                    GradientDrawable.Orientation.TL_BR,
                    new int[]{Color.parseColor("#4C1BB8"), Color.parseColor("#3B118F"), Color.parseColor("#160633")}
            );
            float r34 = dp(34);
            hbBg.setCornerRadii(new float[]{0f, 0f, 0f, 0f, r34, r34, r34, r34});
            hb.setBackground(hbBg);
            UiInsets.applyTopInset(hb);

            ImageButton btnBack = new ImageButton(this);
            LinearLayout.LayoutParams backLp = new LinearLayout.LayoutParams(dp(42), dp(42));
            backLp.bottomMargin = dp(18);
            btnBack.setLayoutParams(backLp);
            GradientDrawable backBg = new GradientDrawable();
            backBg.setCornerRadius(dp(14));
            backBg.setColor(Color.parseColor("#26FFFFFF"));
            btnBack.setBackground(backBg);
            btnBack.setPadding(dp(10), dp(10), dp(10), dp(10));
            btnBack.setImageResource(R.drawable.ic_back);
            btnBack.setColorFilter(Color.WHITE);
            btnBack.setOnClickListener(v -> {
                activeSubjectForChapters = null;
                renderEnrolledHub();
                enrolledHubScroll.scrollTo(0, 0);
            });
            hb.addView(btnBack);

            TextView tvCourseTag = new TextView(this);
            tvCourseTag.setText(course.title != null ? course.title.toUpperCase(Locale.US) : "LEARNIX COURSE");
            tvCourseTag.setTextColor(Color.parseColor("#CDB6FF"));
            tvCourseTag.setTextSize(TypedValue.COMPLEX_UNIT_SP, 11f);
            tvCourseTag.setTypeface(fontBold != null ? fontBold : Typeface.DEFAULT_BOLD);
            tvCourseTag.setLetterSpacing(0.12f);
            hb.addView(tvCourseTag);

            TextView tvSubjectHeading = new TextView(this);
            LinearLayout.LayoutParams shLp = new LinearLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
            shLp.topMargin = dp(4);
            shLp.bottomMargin = dp(4);
            tvSubjectHeading.setLayoutParams(shLp);
            tvSubjectHeading.setText(activeSubjectForChapters.name != null ? activeSubjectForChapters.name : "");
            tvSubjectHeading.setTextColor(Color.WHITE);
            tvSubjectHeading.setTextSize(TypedValue.COMPLEX_UNIT_SP, 28f);
            tvSubjectHeading.setTypeface(fontBnBold != null ? fontBnBold : Typeface.DEFAULT_BOLD);
            hb.addView(tvSubjectHeading);

            TextView tvChapCount = new TextView(this);
            tvChapCount.setText(toBnNumber(chapters.size(), false) + "টি অধ্যায়");
            tvChapCount.setTextColor(Color.parseColor("#D9CCFA"));
            tvChapCount.setTextSize(TypedValue.COMPLEX_UNIT_SP, 14f);
            tvChapCount.setTypeface(fontMedium != null ? fontMedium : Typeface.DEFAULT);
            hb.addView(tvChapCount);

            enrolledHubContainer.addView(hb);

            LinearLayout listPad = new LinearLayout(this);
            listPad.setOrientation(LinearLayout.VERTICAL);
            listPad.setPadding(dp(18), dp(16), dp(18), dp(12));

            if (chapters.isEmpty()) {
                listPad.addView(buildMtEmptyState(
                        R.drawable.ic_book_open,
                        "অধ্যায় শীঘ্রই আসছে",
                        "নতুন অধ্যায় যোগ হলে এখানে দেখাবে",
                        null,
                        null
                ));
                enrolledHubContainer.addView(listPad);
                return;
            }

            // .cl .li { background:#fff; border-radius:22px; margin-bottom:12px; padding:16px; border:1px solid #ece7f8 }
            for (int i = 0; i < chapters.size(); i++) {
                final Models.Chapter chapter = chapters.get(i);
                int lessonCount = chapter.lessons != null ? chapter.lessons.size() : 0;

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
                final Models.Lesson targetLesson = firstLesson;

                LinearLayout li = new LinearLayout(this);
                li.setOrientation(LinearLayout.HORIZONTAL);
                li.setGravity(Gravity.CENTER_VERTICAL);
                li.setPadding(dp(16), dp(16), dp(16), dp(16));
                LinearLayout.LayoutParams liLp = new LinearLayout.LayoutParams(
                        ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
                liLp.bottomMargin = dp(12);
                li.setLayoutParams(liLp);

                GradientDrawable liBg = new GradientDrawable();
                liBg.setCornerRadius(dp(22));
                liBg.setColor(cardSurface);
                liBg.setStroke(dp(1), cardStroke);
                li.setBackground(liBg);
                li.setElevation(dp(3));

                // .cl .li i { width:52px; height:52px; border-radius:17px; background:linear-gradient(135deg,#9155f7,#4c1bb8) }
                TextView badge = new TextView(this);
                LinearLayout.LayoutParams bLp = new LinearLayout.LayoutParams(dp(52), dp(52));
                bLp.setMarginEnd(dp(14));
                badge.setLayoutParams(bLp);
                badge.setGravity(Gravity.CENTER);
                badge.setText(toBnNumber(i + 1, true));
                badge.setTextColor(Color.WHITE);
                badge.setTextSize(TypedValue.COMPLEX_UNIT_SP, 18f);
                badge.setTypeface(fontBnBold != null ? fontBnBold : Typeface.DEFAULT_BOLD);
                GradientDrawable badgeBg = new GradientDrawable(
                        GradientDrawable.Orientation.TL_BR,
                        new int[]{Color.parseColor("#9155F7"), Color.parseColor("#4C1BB8")}
                );
                badgeBg.setCornerRadius(dp(17));
                badge.setBackground(badgeBg);
                li.addView(badge);

                LinearLayout mid = new LinearLayout(this);
                mid.setOrientation(LinearLayout.VERTICAL);
                mid.setLayoutParams(new LinearLayout.LayoutParams(
                        0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f));

                TextView tvChTitle = new TextView(this);
                tvChTitle.setText(chapter.title != null ? chapter.title : ("অধ্যায় " + toBnNumber(i + 1, true)));
                tvChTitle.setTextColor(primaryText);
                tvChTitle.setTextSize(TypedValue.COMPLEX_UNIT_SP, 15f);
                tvChTitle.setTypeface(fontBnBold != null ? fontBnBold : Typeface.DEFAULT_BOLD);
                tvChTitle.setMaxLines(2);
                tvChTitle.setEllipsize(TextUtils.TruncateAt.END);
                mid.addView(tvChTitle);

                TextView tvChSub = new TextView(this);
                tvChSub.setText(lessonCount > 0
                        ? (toBnNumber(lessonCount, false) + "টি ক্লাস · অধ্যায়")
                        : "অধ্যায়");
                tvChSub.setTextColor(mutedText);
                tvChSub.setTextSize(TypedValue.COMPLEX_UNIT_SP, 11.5f);
                tvChSub.setPadding(0, dp(2), 0, 0);
                mid.addView(tvChSub);
                li.addView(mid);

                TextView chevron = new TextView(this);
                chevron.setText("›");
                chevron.setTextColor(Color.parseColor("#B0A9C6"));
                chevron.setTextSize(TypedValue.COMPLEX_UNIT_SP, 24f);
                chevron.setPadding(dp(8), 0, dp(2), 0);
                li.addView(chevron);

                li.setOnClickListener(v -> {
                    if (targetLesson != null) {
                        openPlayer(targetLesson);
                    } else {
                        activeEmptyChapter = chapter;
                        renderEnrolledHub();
                        enrolledHubScroll.scrollTo(0, 0);
                    }
                });
                listPad.addView(li);
            }

            enrolledHubContainer.addView(listPad);
            return;
        }

        // =====================================================================
        // LEVEL 1: #course (Course Subjects Hub)
        // =====================================================================
        UiInsets.setLightStatusBarIcons(this, !isDarkTheme);
        mountStickyCourseTopBar(buildThTopBar(
                course.title != null ? course.title : "Course",
                "✓ Enrolled",
                true,
                this::finish
        ));

        LinearLayout page = new LinearLayout(this);
        page.setOrientation(LinearLayout.VERTICAL);
        page.setPadding(dp(18), dp(14), dp(18), dp(24));

        List<Models.CourseSubject> subjects = buildNormalizedSubjects();
        List<Models.CourseNote> allNotes = collectAllCourseNotes();
        List<Models.ExamSummary> allExams = collectAllCourseExams();

        // If the enrolled course has 0 subjects, 0 notes, and 0 exams yet -> #c1 style Banner + ক্লাস শীঘ্রই আসছে
        if (subjects.isEmpty() && allNotes.isEmpty() && allExams.isEmpty()) {
            String rawBanner = (course.coverUrl != null && !course.coverUrl.isEmpty())
                    ? course.coverUrl
                    : course.thumbnailUrl;
            if (rawBanner != null && !rawBanner.isEmpty()) {
                int cardW = Math.max(dp(260), getResources().getDisplayMetrics().widthPixels - dp(36));
                int coverH = Math.round(cardW * 9f / 16f);
                CardView bannerBox = new CardView(this);
                LinearLayout.LayoutParams bbLp = new LinearLayout.LayoutParams(
                        ViewGroup.LayoutParams.MATCH_PARENT, coverH);
                bbLp.topMargin = dp(4);
                bannerBox.setLayoutParams(bbLp);
                bannerBox.setRadius(dp(22));
                bannerBox.setCardElevation(dp(3));
                ImageView ivBn = new ImageView(this);
                ivBn.setLayoutParams(new FrameLayout.LayoutParams(
                        ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
                ivBn.setScaleType(ImageView.ScaleType.CENTER_CROP);
                Glide.with(this).load(ApiClient.resolveUrl(rawBanner)).centerCrop().into(ivBn);
                bannerBox.addView(ivBn);
                page.addView(bannerBox);
            }

            page.addView(buildMtEmptyState(
                    R.drawable.ic_book_open,
                    "ক্লাস শীঘ্রই আসছে",
                    "ক্লাস যোগ হলে তোমাকে জানানো হবে",
                    "অন্য কোর্স দেখো",
                    () -> {
                        Intent mainIntent = new Intent(this, MainActivity.class);
                        mainIntent.putExtra(MainActivity.EXTRA_OPEN_TAB, "courses");
                        mainIntent.addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
                        startActivity(mainIntent);
                        finish();
                    }
            ));
            enrolledHubContainer.addView(page);
            return;
        }

        // 4-Tab Segmented Bar .seg.ct: Subjects | Notices | Exams | Notes
        LinearLayout seg = new LinearLayout(this);
        seg.setOrientation(LinearLayout.HORIZONTAL);
        seg.setPadding(dp(5), dp(5), dp(5), dp(5));
        LinearLayout.LayoutParams segLp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        segLp.bottomMargin = dp(16);
        seg.setLayoutParams(segLp);
        GradientDrawable segBg = new GradientDrawable();
        segBg.setCornerRadius(dp(18));
        segBg.setColor(Color.parseColor(isDarkTheme ? "#221A3D" : "#EDE8FA"));
        seg.setBackground(segBg);

        String[][] tabDefs = new String[][]{
                {"subjects", "Subjects"},
                {"notices", "Notices"},
                {"exams", "Exams"},
                {"notes", "Notes"}
        };

        for (String[] def : tabDefs) {
            final String key = def[0];
            boolean active = key.equals(hubTab);

            TextView btnTab = new TextView(this);
            btnTab.setLayoutParams(new LinearLayout.LayoutParams(
                    0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f));
            btnTab.setGravity(Gravity.CENTER);
            btnTab.setPadding(dp(4), dp(10), dp(4), dp(10));
            btnTab.setText(def[1]);
            btnTab.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13f);
            btnTab.setTypeface(fontBold != null ? fontBold : Typeface.DEFAULT_BOLD);

            if (active) {
                GradientDrawable onBg = new GradientDrawable();
                onBg.setCornerRadius(dp(14));
                onBg.setColor(cardSurface);
                btnTab.setBackground(onBg);
                btnTab.setTextColor(Color.parseColor(isDarkTheme ? "#DDD6FE" : "#5B16D0"));
                btnTab.setElevation(dp(2));
            } else {
                btnTab.setTextColor(Color.parseColor(isDarkTheme ? "#A59EC2" : "#5B5578"));
            }

            btnTab.setOnClickListener(v -> {
                hubTab = key;
                renderEnrolledHub();
            });
            seg.addView(btnTab);
        }
        page.addView(seg);

        if ("subjects".equals(hubTab)) {
            if (subjects.isEmpty()) {
                page.addView(buildMtEmptyState(
                        R.drawable.ic_book_open,
                        "ক্লাস শীঘ্রই আসছে",
                        "ক্লাস যোগ হলে তোমাকে জানানো হবে",
                        null,
                        null
                ));
            } else {
                for (int i = 0; i < subjects.size(); i++) {
                    final Models.CourseSubject sub = subjects.get(i);
                    String subCode = String.format(Locale.US, "SUBJECT %02d", i + 1);
                    int[] gradColors = SUBJECT_GRADIENTS[i % SUBJECT_GRADIENTS.length];
                    String firstThumb = findFirstSubjectThumbnail(sub);

                    page.addView(buildSubjectCard(
                            cardSurface,
                            cardStroke,
                            primaryText,
                            gradColors,
                            firstThumb,
                            subCode,
                            sub.name != null ? sub.name : ("Subject " + (i + 1)),
                            v -> {
                                activeSubjectForChapters = sub;
                                renderEnrolledHub();
                                enrolledHubScroll.scrollTo(0, 0);
                            }
                    ));
                }
            }
        } else if ("notices".equals(hubTab)) {
            List<Models.CourseNote> notices = new ArrayList<>();
            for (Models.CourseNote n : allNotes) {
                if (isNoticeNote(n)) notices.add(n);
            }
            if (notices.isEmpty()) {
                page.addView(buildMtEmptyState(
                        R.drawable.ic_bell_custom,
                        "No course notices yet",
                        "Batch announcements and class schedule updates will appear here.",
                        null,
                        null
                ));
            } else {
                page.addView(buildGroupedResourceBox(notices, null));
            }
        } else if ("exams".equals(hubTab)) {
            if (allExams.isEmpty()) {
                page.addView(buildMtEmptyState(
                        R.drawable.ic_exams,
                        "No exams scheduled yet",
                        "Model tests and chapter exams will appear here.",
                        null,
                        null
                ));
            } else {
                page.addView(buildGroupedResourceBox(null, allExams));
            }
        } else if ("notes".equals(hubTab)) {
            List<Models.CourseNote> studyNotes = new ArrayList<>();
            for (Models.CourseNote n : allNotes) {
                if (!isNoticeNote(n)) studyNotes.add(n);
            }
            if (studyNotes.isEmpty()) {
                page.addView(buildMtEmptyState(
                        R.drawable.ic_doc_sheet,
                        "No notes uploaded yet",
                        "Lecture sheets, session notes, and practice PDFs will appear here.",
                        null,
                        null
                ));
            } else {
                page.addView(buildGroupedResourceBox(studyNotes, null));
            }
        }

        enrolledHubContainer.addView(page);
    }

    private LinearLayout buildThTopBar(String title, String rightBadge, boolean okGreenBadge, Runnable onBack) {
        int primaryText = Color.parseColor(isDarkTheme ? "#F5F3FF" : "#17122E");
        int cardSurface = Color.parseColor(isDarkTheme ? "#1A1430" : "#FFFFFF");
        int cardStroke = Color.parseColor(isDarkTheme ? "#2E2452" : "#ECE7F8");

        LinearLayout th = new LinearLayout(this);
        th.setOrientation(LinearLayout.HORIZONTAL);
        th.setGravity(Gravity.CENTER_VERTICAL);
        th.setPadding(0, dp(6), 0, dp(16));

        ImageButton btnBack = new ImageButton(this);
        btnBack.setLayoutParams(new LinearLayout.LayoutParams(dp(44), dp(44)));
        GradientDrawable backBg = new GradientDrawable();
        backBg.setCornerRadius(dp(15));
        backBg.setColor(cardSurface);
        backBg.setStroke(dp(1), cardStroke);
        btnBack.setBackground(backBg);
        btnBack.setElevation(dp(3));
        btnBack.setPadding(dp(11), dp(11), dp(11), dp(11));
        btnBack.setImageResource(R.drawable.ic_back);
        btnBack.setColorFilter(primaryText);
        btnBack.setOnClickListener(v -> onBack.run());
        th.addView(btnBack);

        TextView tvTitle = new TextView(this);
        LinearLayout.LayoutParams tLp = new LinearLayout.LayoutParams(
                0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f);
        tLp.setMarginStart(dp(14));
        tLp.setMarginEnd(dp(10));
        tvTitle.setLayoutParams(tLp);
        tvTitle.setText(title);
        tvTitle.setTextColor(primaryText);
        tvTitle.setTextSize(TypedValue.COMPLEX_UNIT_SP, 18.5f);
        tvTitle.setTypeface(fontExtraBold != null ? fontExtraBold : Typeface.DEFAULT_BOLD);
        tvTitle.setMaxLines(2);
        tvTitle.setEllipsize(TextUtils.TruncateAt.END);
        th.addView(tvTitle);

        if (rightBadge != null && !rightBadge.isEmpty()) {
            TextView pill = new TextView(this);
            pill.setText(rightBadge);
            pill.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12f);
            pill.setTypeface(fontBold != null ? fontBold : Typeface.DEFAULT_BOLD);
            pill.setPadding(dp(12), dp(6), dp(12), dp(6));
            GradientDrawable pBg = new GradientDrawable();
            pBg.setCornerRadius(dp(20));
            if (okGreenBadge) {
                pBg.setColor(Color.parseColor(isDarkTheme ? "#123829" : "#DCFCE7"));
                pill.setTextColor(Color.parseColor(isDarkTheme ? "#6EE7B7" : "#047857"));
            } else {
                pBg.setColor(Color.parseColor(isDarkTheme ? "#2E2257" : "#EFE7FF"));
                pill.setTextColor(Color.parseColor(isDarkTheme ? "#DDD6FE" : "#5B16D0"));
            }
            pill.setBackground(pBg);
            th.addView(pill);
        }

        return th;
    }

    private View buildSubjectCard(
            int surfaceColor,
            int strokeColor,
            int primaryTextColor,
            int[] gradColors,
            String thumbUrl,
            String subjectCode,
            String subjectName,
            View.OnClickListener onClick
    ) {
        // #course .sj { display:flex; padding:14px; border-radius:24px; margin-bottom:14px; border:1px solid #ece7f8 }
        LinearLayout sj = new LinearLayout(this);
        sj.setOrientation(LinearLayout.HORIZONTAL);
        sj.setGravity(Gravity.CENTER_VERTICAL);
        sj.setPadding(dp(14), dp(14), dp(14), dp(14));
        LinearLayout.LayoutParams sjLp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        sjLp.bottomMargin = dp(14);
        sj.setLayoutParams(sjLp);

        GradientDrawable bg = new GradientDrawable();
        bg.setCornerRadius(dp(24));
        bg.setColor(surfaceColor);
        bg.setStroke(dp(1), strokeColor);
        sj.setBackground(bg);
        sj.setElevation(dp(3));

        // Left 138dp x 78dp rounded-16dp artwork card
        FrameLayout artFrame = new FrameLayout(this);
        LinearLayout.LayoutParams afLp = new LinearLayout.LayoutParams(dp(134), dp(76));
        afLp.setMarginEnd(dp(13));
        artFrame.setLayoutParams(afLp);
        artFrame.setClipToOutline(true);
        GradientDrawable artBg = new GradientDrawable(GradientDrawable.Orientation.TL_BR, gradColors);
        artBg.setCornerRadius(dp(16));
        artFrame.setBackground(artBg);

        if (thumbUrl != null && !thumbUrl.isEmpty()) {
            ImageView iv = new ImageView(this);
            iv.setLayoutParams(new FrameLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
            iv.setScaleType(ImageView.ScaleType.CENTER_CROP);
            Glide.with(this).load(ApiClient.resolveUrl(thumbUrl)).centerCrop().into(iv);
            artFrame.addView(iv);
        } else {
            TextView tvArt = new TextView(this);
            tvArt.setText(subjectName);
            tvArt.setTextColor(Color.WHITE);
            tvArt.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13f);
            tvArt.setTypeface(fontBnBold != null ? fontBnBold : Typeface.DEFAULT_BOLD);
            tvArt.setGravity(Gravity.CENTER);
            tvArt.setMaxLines(2);
            tvArt.setEllipsize(TextUtils.TruncateAt.END);
            tvArt.setPadding(dp(10), dp(8), dp(10), dp(8));
            artFrame.addView(tvArt, new FrameLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        }
        sj.addView(artFrame);

        // Middle: <small>SUBJECT 01</small> + 18sp Bold Name
        LinearLayout mid = new LinearLayout(this);
        mid.setOrientation(LinearLayout.VERTICAL);
        mid.setLayoutParams(new LinearLayout.LayoutParams(
                0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f));

        TextView tvSmall = new TextView(this);
        tvSmall.setText(subjectCode);
        tvSmall.setTextColor(Color.parseColor(isDarkTheme ? "#A770FF" : "#6A1FE8"));
        tvSmall.setTextSize(TypedValue.COMPLEX_UNIT_SP, 10.5f);
        tvSmall.setTypeface(fontExtraBold != null ? fontExtraBold : Typeface.DEFAULT_BOLD);
        mid.addView(tvSmall);

        TextView tvName = new TextView(this);
        LinearLayout.LayoutParams nLp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        nLp.topMargin = dp(2);
        tvName.setLayoutParams(nLp);
        tvName.setText(subjectName);
        tvName.setTextColor(primaryTextColor);
        tvName.setTextSize(TypedValue.COMPLEX_UNIT_SP, 17.5f);
        tvName.setTypeface(fontBnBold != null ? fontBnBold : Typeface.DEFAULT_BOLD);
        tvName.setMaxLines(2);
        tvName.setEllipsize(TextUtils.TruncateAt.END);
        mid.addView(tvName);

        sj.addView(mid);

        // Right 38dp x 38dp rounded-13dp #6A1FE8 box with white ›
        TextView arrowBox = new TextView(this);
        LinearLayout.LayoutParams abLp = new LinearLayout.LayoutParams(dp(38), dp(38));
        abLp.setMarginStart(dp(8));
        arrowBox.setLayoutParams(abLp);
        arrowBox.setGravity(Gravity.CENTER);
        arrowBox.setText("›");
        arrowBox.setTextColor(Color.WHITE);
        arrowBox.setTextSize(TypedValue.COMPLEX_UNIT_SP, 22f);
        arrowBox.setTypeface(fontBold != null ? fontBold : Typeface.DEFAULT_BOLD);
        GradientDrawable abBg = new GradientDrawable();
        abBg.setCornerRadius(dp(13));
        abBg.setColor(Color.parseColor("#6A1FE8"));
        arrowBox.setBackground(abBg);
        sj.addView(arrowBox);

        sj.setOnClickListener(onClick);
        return sj;
    }

    private View buildGroupedResourceBox(
            List<Models.CourseNote> notes,
            List<Models.ExamSummary> exams
    ) {
        int surfaceColor = Color.parseColor(isDarkTheme ? "#1A1430" : "#FFFFFF");
        int strokeColor = Color.parseColor(isDarkTheme ? "#2E2452" : "#ECE7F8");
        int dividerColor = Color.parseColor(isDarkTheme ? "#261E45" : "#F0ECF9");
        int primaryText = Color.parseColor(isDarkTheme ? "#F5F3FF" : "#17122E");
        int subText = Color.parseColor(isDarkTheme ? "#A59EC2" : "#8B86A0");

        LinearLayout bx = new LinearLayout(this);
        bx.setOrientation(LinearLayout.VERTICAL);
        GradientDrawable bxBg = new GradientDrawable();
        bxBg.setCornerRadius(dp(22));
        bxBg.setColor(surfaceColor);
        bxBg.setStroke(dp(1), strokeColor);
        bx.setBackground(bxBg);
        bx.setElevation(dp(3));

        if (notes != null) {
            for (int i = 0; i < notes.size(); i++) {
                final Models.CourseNote note = notes.get(i);
                if (i > 0) {
                    View div = new View(this);
                    div.setLayoutParams(new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, dp(1)));
                    div.setBackgroundColor(dividerColor);
                    bx.addView(div);
                }
                String sub = note.docFormat != null && !note.docFormat.isEmpty()
                        ? note.docFormat.toUpperCase(Locale.US)
                        : (note.topic != null && !note.topic.isEmpty() ? note.topic : "PDF");
                bx.addView(buildLiRow(
                        isNoticeNote(note) ? R.drawable.ic_bell_custom : R.drawable.ic_doc_sheet,
                        note.title != null ? note.title : "Lecture sheet",
                        sub,
                        primaryText,
                        subText,
                        v -> openNoteOrDialog(note)
                ));
            }
        }

        if (exams != null) {
            for (int i = 0; i < exams.size(); i++) {
                final Models.ExamSummary ex = exams.get(i);
                if (i > 0) {
                    View div = new View(this);
                    div.setLayoutParams(new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, dp(1)));
                    div.setBackgroundColor(dividerColor);
                    bx.addView(div);
                }
                String sub = ex.questionCount + " Qs · " + ex.durationMinutes + " min";
                bx.addView(buildLiRow(
                        R.drawable.ic_exams,
                        ex.title != null ? ex.title : "Course Exam",
                        sub,
                        primaryText,
                        subText,
                        v -> {
                            Intent intent = new Intent(this, TakeExamActivity.class);
                            intent.putExtra("examId", ex.id);
                            intent.putExtra("examTitle", ex.title);
                            startActivity(intent);
                        }
                ));
            }
        }

        return bx;
    }

    private View buildLiRow(
            int iconRes,
            String title,
            String subtitle,
            int primaryText,
            int subText,
            View.OnClickListener onClick
    ) {
        LinearLayout li = new LinearLayout(this);
        li.setOrientation(LinearLayout.HORIZONTAL);
        li.setGravity(Gravity.CENTER_VERTICAL);
        li.setPadding(dp(14), dp(13), dp(14), dp(13));

        FrameLayout iconBox = new FrameLayout(this);
        LinearLayout.LayoutParams ibLp = new LinearLayout.LayoutParams(dp(40), dp(40));
        ibLp.setMarginEnd(dp(12));
        iconBox.setLayoutParams(ibLp);
        GradientDrawable ibBg = new GradientDrawable(
                GradientDrawable.Orientation.TL_BR,
                isDarkTheme
                        ? new int[]{Color.parseColor("#2E2257"), Color.parseColor("#241945")}
                        : new int[]{Color.parseColor("#F4EFFF"), Color.parseColor("#E6DCFF")}
        );
        ibBg.setCornerRadius(dp(13));
        iconBox.setBackground(ibBg);

        ImageView iv = new ImageView(this);
        iv.setLayoutParams(new FrameLayout.LayoutParams(dp(20), dp(20), Gravity.CENTER));
        iv.setImageResource(iconRes);
        iv.setColorFilter(Color.parseColor(isDarkTheme ? "#C4B5FD" : "#5B16D0"));
        iconBox.addView(iv);
        li.addView(iconBox);

        LinearLayout col = new LinearLayout(this);
        col.setOrientation(LinearLayout.VERTICAL);
        col.setLayoutParams(new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f));

        TextView tvT = new TextView(this);
        tvT.setText(title);
        tvT.setTextColor(primaryText);
        tvT.setTextSize(TypedValue.COMPLEX_UNIT_SP, 14f);
        tvT.setTypeface(fontBold != null ? fontBold : Typeface.DEFAULT_BOLD);
        tvT.setMaxLines(2);
        tvT.setEllipsize(TextUtils.TruncateAt.END);
        col.addView(tvT);

        if (subtitle != null && !subtitle.isEmpty()) {
            TextView tvS = new TextView(this);
            tvS.setText(subtitle);
            tvS.setTextColor(subText);
            tvS.setTextSize(TypedValue.COMPLEX_UNIT_SP, 11.5f);
            tvS.setPadding(0, dp(2), 0, 0);
            col.addView(tvS);
        }
        li.addView(col);

        TextView chev = new TextView(this);
        chev.setText("›");
        chev.setTextColor(Color.parseColor("#B0A9C6"));
        chev.setTextSize(TypedValue.COMPLEX_UNIT_SP, 22f);
        chev.setPadding(dp(8), 0, dp(2), 0);
        li.addView(chev);

        li.setOnClickListener(onClick);
        return li;
    }

    private View buildMtEmptyState(
            int iconRes,
            String heading,
            String subtitle,
            String ctaLabel,
            Runnable onCta
    ) {
        int primaryText = Color.parseColor(isDarkTheme ? "#F5F3FF" : "#17122E");
        int mutedText = Color.parseColor(isDarkTheme ? "#A59EC2" : "#756F8C");

        LinearLayout mt = new LinearLayout(this);
        mt.setOrientation(LinearLayout.VERTICAL);
        mt.setGravity(Gravity.CENTER_HORIZONTAL);
        mt.setPadding(dp(16), dp(64), dp(16), dp(48));

        FrameLayout iconBox = new FrameLayout(this);
        LinearLayout.LayoutParams ibLp = new LinearLayout.LayoutParams(dp(100), dp(100));
        ibLp.bottomMargin = dp(18);
        iconBox.setLayoutParams(ibLp);
        GradientDrawable ibBg = new GradientDrawable();
        ibBg.setCornerRadius(dp(34));
        ibBg.setColor(Color.parseColor(isDarkTheme ? "#2A204D" : "#EFE7FF"));
        iconBox.setBackground(ibBg);

        ImageView iv = new ImageView(this);
        iv.setLayoutParams(new FrameLayout.LayoutParams(dp(42), dp(42), Gravity.CENTER));
        iv.setImageResource(iconRes);
        iv.setColorFilter(Color.parseColor(isDarkTheme ? "#C4B5FD" : "#5B16D0"));
        iconBox.addView(iv);
        mt.addView(iconBox);

        TextView tvH = new TextView(this);
        tvH.setText(heading);
        tvH.setTextColor(primaryText);
        tvH.setTextSize(TypedValue.COMPLEX_UNIT_SP, 19f);
        tvH.setTypeface(fontBnBold != null ? fontBnBold : Typeface.DEFAULT_BOLD);
        tvH.setGravity(Gravity.CENTER);
        mt.addView(tvH);

        if (subtitle != null && !subtitle.isEmpty()) {
            TextView tvS = new TextView(this);
            LinearLayout.LayoutParams sLp = new LinearLayout.LayoutParams(
                    ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT);
            sLp.topMargin = dp(8);
            tvS.setLayoutParams(sLp);
            tvS.setText(subtitle);
            tvS.setTextColor(mutedText);
            tvS.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13.5f);
            tvS.setGravity(Gravity.CENTER);
            mt.addView(tvS);
        }

        if (ctaLabel != null && onCta != null) {
            TextView btnCta = new TextView(this);
            LinearLayout.LayoutParams cLp = new LinearLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT, dp(50));
            cLp.topMargin = dp(20);
            btnCta.setLayoutParams(cLp);
            btnCta.setGravity(Gravity.CENTER);
            btnCta.setText(ctaLabel);
            btnCta.setTextColor(Color.WHITE);
            btnCta.setTextSize(TypedValue.COMPLEX_UNIT_SP, 16f);
            btnCta.setTypeface(fontBnBold != null ? fontBnBold : Typeface.DEFAULT_BOLD);
            GradientDrawable ctaBg = new GradientDrawable(
                    GradientDrawable.Orientation.TL_BR,
                    new int[]{Color.parseColor("#8B46F6"), Color.parseColor("#4C1BB8")}
            );
            ctaBg.setCornerRadius(dp(17));
            btnCta.setBackground(ctaBg);
            btnCta.setOnClickListener(v -> onCta.run());
            mt.addView(btnCta);
        }

        return mt;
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

    private void openNoteOrDialog(Models.CourseNote note) {
        if (note == null) return;
        if (note.locked) {
            Toast.makeText(this, "Enroll in this course to open this handout.", Toast.LENGTH_SHORT).show();
            return;
        }
        if (note.fileUrl != null && !note.fileUrl.trim().isEmpty()) {
            String endpoint = (note.id != null && !note.id.isEmpty() && !note.fileUrl.contains("/secure-doc"))
                    ? ("/api/courses/notes/" + note.id + "/secure-doc")
                    : note.fileUrl.trim();
            com.learnix.app.ui.player.SecureDocumentViewerActivity.open(
                    this,
                    endpoint,
                    note.title,
                    note.topic != null && !note.topic.isEmpty() ? note.topic : "Class Material",
                    note.docFormat != null ? note.docFormat : "PDF"
            );
            return;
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
        if (tvUnenrolledCollapsedTitle != null) {
            tvUnenrolledCollapsedTitle.setText(course.title != null ? course.title : "Course");
        }
        if (course.teachers != null && !course.teachers.isEmpty()) {
            List<String> names = new ArrayList<>();
            for (Models.CourseTeacher t : course.teachers) {
                if (t != null && t.name != null && !t.name.trim().isEmpty()) {
                    names.add(t.name.trim());
                }
            }
            if (!names.isEmpty()) {
                tvDetailInstructor.setText("By " + TextUtils.join(", ", names));
            } else {
                tvDetailInstructor.setText("By " + course.instructorName
                        + (course.instructorTitle != null ? " · " + course.instructorTitle : ""));
            }
        } else {
            tvDetailInstructor.setText("By " + course.instructorName
                    + (course.instructorTitle != null ? " · " + course.instructorTitle : ""));
        }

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
        ssb.setSpan(new android.text.style.ForegroundColorSpan(Color.parseColor("#9A94AE")), strikeStart, strikeEnd, android.text.Spanned.SPAN_EXCLUSIVE_EXCLUSIVE);
        if (discPct > 0) {
            ssb.append("  (").append(String.valueOf(discPct)).append("% OFF)");
        }
        btnEnroll.setText("Buy Course · " + priceLabel);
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
            tv.setTextColor(ContextCompat.getColor(this, R.color.text_muted));
            tv.setTextSize(13f);
            tv.setPadding(0, dp(14), 0, dp(14));
            curriculumContainer.addView(tv);
            return;
        }

        for (Models.Chapter ch : course.chapters) {
            TextView chHeader = new TextView(this);
            chHeader.setText(ch.title);
            chHeader.setTextColor(Color.parseColor("#6A1FE8"));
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
                            Toast.makeText(this, "Purchase this course using Wallet Balance, bKash, or Nagad to unlock all lectures.", Toast.LENGTH_SHORT).show();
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
        startActivity(enrollIntent);
    }

    private int dp(float value) {
        return Math.round(TypedValue.applyDimension(
                TypedValue.COMPLEX_UNIT_DIP, value, getResources().getDisplayMetrics()));
    }
}
