package com.learnix.app.ui.exams;

import android.content.Context;
import android.content.Intent;
import android.content.res.ColorStateList;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.text.Editable;
import android.text.TextUtils;
import android.text.TextWatcher;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.LayoutInflater;
import android.view.View;
import android.view.ViewGroup;
import android.widget.CheckBox;
import android.widget.EditText;
import android.widget.FrameLayout;
import android.widget.HorizontalScrollView;
import android.widget.ImageButton;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.ProgressBar;
import android.widget.ScrollView;
import android.widget.TextView;
import android.widget.Toast;

import androidx.annotation.DrawableRes;
import androidx.annotation.NonNull;
import androidx.annotation.Nullable;
import androidx.cardview.widget.CardView;
import androidx.core.content.ContextCompat;
import androidx.core.content.res.ResourcesCompat;
import androidx.core.graphics.ColorUtils;
import androidx.core.widget.CompoundButtonCompat;
import androidx.fragment.app.Fragment;
import androidx.swiperefreshlayout.widget.SwipeRefreshLayout;

import com.google.gson.JsonObject;
import com.google.gson.JsonParser;
import com.learnix.app.R;
import com.learnix.app.core.ApiClient;
import com.learnix.app.core.ThemeManager;
import com.learnix.app.core.UiInsets;
import com.learnix.app.data.Models;
import com.learnix.app.ui.auth.AuthActivity;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;

/**
 * 1:1 Pixel-Exact `#ex`, `#subject`, `#quiz`, and `#cb` implementation matching `Learnix_home_redesign.html`:
 * - Clean header `#ex .eh` (`25sp` ExtraBold `প্রশ্নব্যাংক ও আর্কাইভ`, `#EDE5FF`/`#5B16D0` learner badge,
 *   and standalone `24dp`-rounded `#9155F7 -> #5B21D6` 3-column `.es` stats card with `#FFFFFF33` dividers)
 * - Collapsing sticky royal-purple top bar `#cb` appearing smoothly on scroll
 * - `30dp` pill search bar `#ex #q` + `#EFE8FF` count pill
 * - 2-column `1 / 1.03` aspect-ratio vivid 3D subject cards (`#ex .gr .sb`, `26dp` radius, multi-stop color gradient,
 *   Bangla title + paper subtitle, `-8°` rotated `80dp` vector/glyph artwork `.art`, and bottom-left white `✎ N` count pill)
 * - `#ex #test` Exam Tab featuring `.xh` Model Test hero card (`★ মডেল টেস্ট`, `নিজেকে যাচাই করো`) + `.xc` quick cards
 *   (`অধ্যায়ভিত্তিক কুইজ` & `দ্রুত অনুশীলন`) + expandable Custom Mock Exam Builder & live Model Tests.
 */
public class ExamsFragment extends Fragment {
    private static final String[] BN_DIGITS = {"০", "১", "২", "৩", "৪", "৫", "৬", "৭", "৮", "৯"};
    private static final String[][][] QUICK_QUIZ_BANK = new String[][][]{
            {{"বলের SI একক কোনটি?"}, {"জুল", "নিউটন", "ওয়াট"}, {"1"}},
            {{"ত্বরণের একক কোনটি?"}, {"m/s²", "m/s", "kg"}, {"0"}},
            {{"শব্দ কোন মাধ্যমে চলতে পারে না?"}, {"পানি", "লোহা", "শূন্যস্থান"}, {"2"}}
    };

    private static final class SubjectVisualSpec {
        final String bnName;
        final String paperLabel;
        final int baseColor;
        final String glyphText; // non-null if text glyph like অ, আ, A, a, Σ, π, ৳
        @DrawableRes final int artDrawableRes; // non-zero if vector art
        final String searchKeywords;
        @Nullable final Models.QbSubjectNode backendNode;
        final int displayQuestionCount;

        SubjectVisualSpec(
                String bnName,
                String paperLabel,
                String hexColor,
                @Nullable String glyphText,
                @DrawableRes int artDrawableRes,
                String searchKeywords,
                @Nullable Models.QbSubjectNode backendNode,
                int displayQuestionCount
        ) {
            this.bnName = bnName;
            this.paperLabel = paperLabel != null ? paperLabel : "";
            this.baseColor = Color.parseColor(hexColor);
            this.glyphText = glyphText;
            this.artDrawableRes = artDrawableRes;
            this.searchKeywords = (searchKeywords + " " + bnName + " " + this.paperLabel).toLowerCase(Locale.ROOT);
            this.backendNode = backendNode;
            this.displayQuestionCount = displayQuestionCount;
        }

        String fullDisplayTitle() {
            return paperLabel.isEmpty() ? bnName : (bnName + " " + paperLabel);
        }
    }

    private boolean isDarkTheme = false;
    private Typeface fontBold;
    private Typeface fontExtraBold;
    private Typeface fontBnMedium;
    private Typeface fontBnBold;

    private SwipeRefreshLayout swipeRefresh;
    private ScrollView examsScroll;
    private ProgressBar progressBar;
    private TextView tvEmpty;
    private View examsTopBar;
    private View examsStatsCard;
    private FrameLayout examsFixedSubHeaderHost;
    private View examsStatusShield;
    private View examsCollapsedBar;
    private View examsSegmentedBar;
    private TextView tabQuestionBank, tabExamMode;
    private TextView tvHeaderTitle, tvHeaderSub, tvClassBadge;
    private TextView tvEsSolvedVal, tvEsStreakVal, tvEsPointsVal;
    private LinearLayout contentContainer;
    private LinearLayout subjectsGridHost;

    private Models.QuestionBankResponse qbData;
    private boolean isQuestionBankMode = true;

    // Question Bank state
    private String searchQuery = "";
    private String selectedQbSubjectName = null;
    private String selectedDisplaySubjectLabel = null;
    private String selectedQbFormat = null;
    private boolean inSampleQuizMode = false;
    private int quizIndex = 0;
    private int quizScore = 0;
    private boolean quizOptionLocked = false;

    // Exam Builder state
    private boolean showCustomBuilder = false;
    private String examMode = "MOCK"; // MOCK | QUICK_PRACTICE
    private int selectedExamSubjectIdx = 0;
    private final Map<String, Set<String>> selectedChaptersBySubject = new HashMap<>();
    private int questionCount = 25;
    private int durationMinutes = 25;
    private String questionType = "MCQ"; // MCQ | CQ | WRITTEN
    private boolean startingCustomExam = false;

    private final Handler uiHandler = new Handler(Looper.getMainLooper());

    @Nullable
    @Override
    public View onCreateView(@NonNull LayoutInflater inflater, @Nullable ViewGroup container, @Nullable Bundle savedInstanceState) {
        return inflater.inflate(R.layout.fragment_exams, container, false);
    }

    @Override
    public void onViewCreated(@NonNull View view, @Nullable Bundle savedInstanceState) {
        super.onViewCreated(view, savedInstanceState);
        Context ctx = requireContext();
        isDarkTheme = ThemeManager.isDarkMode(ctx);
        fontBold = ResourcesCompat.getFont(ctx, R.font.plus_jakarta_sans_bold);
        fontExtraBold = ResourcesCompat.getFont(ctx, R.font.plus_jakarta_sans_extrabold);
        fontBnMedium = ResourcesCompat.getFont(ctx, R.font.hind_siliguri_medium);
        fontBnBold = ResourcesCompat.getFont(ctx, R.font.hind_siliguri_bold);

        int pageBg = Color.parseColor(isDarkTheme ? "#0D0919" : "#F7F5FC");
        view.findViewById(R.id.examsRootLayout).setBackgroundColor(pageBg);

        examsTopBar = view.findViewById(R.id.examsTopBar);
        examsStatsCard = view.findViewById(R.id.examsStatsCard);
        examsFixedSubHeaderHost = view.findViewById(R.id.examsFixedSubHeaderHost);
        examsStatusShield = view.findViewById(R.id.examsStatusShield);
        examsCollapsedBar = view.findViewById(R.id.examsCollapsedBar);
        examsScroll = view.findViewById(R.id.examsScroll);

        UiInsets.applyTopInset(examsTopBar);
        UiInsets.applyTopInset(examsCollapsedBar);
        if (examsStatusShield != null) {
            examsStatusShield.setBackgroundColor(pageBg);
            UiInsets.applyStatusBarHeight(examsStatusShield);
        }
        if (examsFixedSubHeaderHost != null) {
            GradientDrawable fixedSubBg = new GradientDrawable();
            fixedSubBg.setColor(Color.parseColor(isDarkTheme ? "#1A1430" : "#FFFFFF"));
            float r26 = dp(26);
            fixedSubBg.setCornerRadii(new float[]{0f, 0f, 0f, 0f, r26, r26, r26, r26});
            examsFixedSubHeaderHost.setBackground(fixedSubBg);
            UiInsets.applyTopInset(examsFixedSubHeaderHost);
        }

        swipeRefresh = view.findViewById(R.id.examsSwipe);
        progressBar = view.findViewById(R.id.examsProgress);
        tvEmpty = view.findViewById(R.id.tvExamsEmpty);
        examsSegmentedBar = view.findViewById(R.id.examsSegmentedBar);
        tabQuestionBank = view.findViewById(R.id.tabQuestionBank);
        tabExamMode = view.findViewById(R.id.tabExamMode);
        tvHeaderTitle = view.findViewById(R.id.tvExamsHeaderTitle);
        tvHeaderSub = view.findViewById(R.id.tvExamsHeaderSub);
        tvClassBadge = view.findViewById(R.id.tvExamsClassBadge);
        tvEsSolvedVal = view.findViewById(R.id.tvEsSolvedVal);
        tvEsStreakVal = view.findViewById(R.id.tvEsStreakVal);
        tvEsPointsVal = view.findViewById(R.id.tvEsPointsVal);
        contentContainer = view.findViewById(R.id.examsContentContainer);

        styleCleanHeaderAndStats(view);
        setupCollapsingTopBar();

        tabQuestionBank.setOnClickListener(v -> {
            selectedQbSubjectName = null;
            selectedDisplaySubjectLabel = null;
            selectedQbFormat = null;
            inSampleQuizMode = false;
            switchMode(true);
        });
        tabExamMode.setOnClickListener(v -> {
            inSampleQuizMode = false;
            switchMode(false);
        });

        swipeRefresh.setColorSchemeColors(Color.parseColor("#6A1FE8"));
        swipeRefresh.setOnRefreshListener(this::loadQuestionBank);
        switchMode(true);
    }

    private void styleCleanHeaderAndStats(View root) {
        tvHeaderTitle.setTextColor(Color.parseColor(isDarkTheme ? "#EFECFA" : "#1A1823"));
        tvHeaderSub.setTextColor(Color.parseColor(isDarkTheme ? "#B3A8E6" : "#756F8C"));

        // #ex .eh em { background: #ede5ff; color: #5b16d0; border-radius: 20px; padding: 5px 12px }
        GradientDrawable pillBg = new GradientDrawable();
        pillBg.setCornerRadius(dp(20));
        pillBg.setColor(Color.parseColor(isDarkTheme ? "#2E2257" : "#EDE5FF"));
        tvClassBadge.setBackground(pillBg);
        tvClassBadge.setTextColor(Color.parseColor(isDarkTheme ? "#DDD6FE" : "#5B16D0"));

        // #ex .es { border-radius: 24px; background: linear-gradient(120deg, #9155f7, #5b21d6) }
        GradientDrawable esBg = new GradientDrawable(
                GradientDrawable.Orientation.TL_BR,
                new int[]{Color.parseColor("#9155F7"), Color.parseColor("#5B21D6")}
        );
        esBg.setCornerRadius(dp(24));
        examsStatsCard.setBackground(esBg);

        // #cb { background: linear-gradient(135deg, #7c3aed, #24095e); border-radius: 0 0 24px 24px }
        GradientDrawable cbBg = new GradientDrawable(
                GradientDrawable.Orientation.TL_BR,
                new int[]{Color.parseColor("#7C3AED"), Color.parseColor("#24095E")}
        );
        float r24 = dp(24);
        cbBg.setCornerRadii(new float[]{0f, 0f, 0f, 0f, r24, r24, r24, r24});
        examsCollapsedBar.setBackground(cbBg);

        // #ex .tb { background: #ede9f8; border-radius: 18px }
        GradientDrawable tbBg = new GradientDrawable();
        tbBg.setCornerRadius(dp(18));
        tbBg.setColor(Color.parseColor(isDarkTheme ? "#221A3D" : "#EDE9F8"));
        examsSegmentedBar.setBackground(tbBg);
    }

    private void setupCollapsingTopBar() {
        if (examsScroll == null || examsCollapsedBar == null || examsTopBar == null) return;
        examsScroll.getViewTreeObserver().addOnScrollChangedListener(() -> {
            if (!isAdded() || examsTopBar == null || examsCollapsedBar == null) return;
            if (examsTopBar.getVisibility() != View.VISIBLE) {
                examsCollapsedBar.setVisibility(View.GONE);
                return;
            }
            int scrollY = examsScroll.getScrollY();
            int trigger = Math.max(dp(72), examsTopBar.getHeight() - dp(84));
            boolean show = scrollY > trigger;
            if (show && examsCollapsedBar.getVisibility() != View.VISIBLE) {
                examsCollapsedBar.setAlpha(0f);
                examsCollapsedBar.setVisibility(View.VISIBLE);
                examsCollapsedBar.animate().alpha(1f).setDuration(160L).start();
                if (getActivity() != null) UiInsets.setLightStatusBarIcons(getActivity(), false);
            } else if (!show && examsCollapsedBar.getVisibility() == View.VISIBLE) {
                examsCollapsedBar.setVisibility(View.GONE);
                if (getActivity() != null) UiInsets.setLightStatusBarIcons(getActivity(), !isDarkTheme);
            }
        });
    }

    @Override
    public void onResume() {
        super.onResume();
        loadQuestionBank();
    }

    @Override
    public void onDestroyView() {
        uiHandler.removeCallbacksAndMessages(null);
        super.onDestroyView();
    }

    private static String toBn(int num) {
        String s = String.valueOf(Math.max(0, num));
        StringBuilder sb = new StringBuilder(s.length());
        for (int i = 0; i < s.length(); i++) {
            char c = s.charAt(i);
            if (c >= '0' && c <= '9') sb.append(BN_DIGITS[c - '0']);
            else sb.append(c);
        }
        return sb.toString();
    }

    private void switchMode(boolean questionBank) {
        isQuestionBankMode = questionBank;
        int activeCard = Color.parseColor(isDarkTheme ? "#1A1430" : "#FFFFFF");
        int activeText = Color.parseColor(isDarkTheme ? "#DDD6FE" : "#5B16D0");
        int inactiveText = Color.parseColor(isDarkTheme ? "#B3A8E6" : "#756F8C");

        GradientDrawable onBg = new GradientDrawable();
        onBg.setCornerRadius(dp(14));
        onBg.setColor(activeCard);

        if (questionBank) {
            tabQuestionBank.setBackground(onBg);
            tabQuestionBank.setTextColor(activeText);
            tabQuestionBank.setElevation(dp(2));

            tabExamMode.setBackground(null);
            tabExamMode.setTextColor(inactiveText);
            tabExamMode.setElevation(0f);
        } else {
            tabQuestionBank.setBackground(null);
            tabQuestionBank.setTextColor(inactiveText);
            tabQuestionBank.setElevation(0f);

            tabExamMode.setBackground(onBg);
            tabExamMode.setTextColor(activeText);
            tabExamMode.setElevation(dp(2));
        }

        renderUI();
    }

    private String[] resolveLearnerTrackAndGroup() {
        Models.User u = ApiClient.getCachedUser();
        String rawCls = "";
        String rawGroup = "";
        if (u != null) {
            if (u.academicProfile != null) {
                rawCls = (u.academicProfile.level != null ? u.academicProfile.level : "") + " "
                        + (u.academicProfile.batch != null ? u.academicProfile.batch : "") + " "
                        + (u.academicProfile.stream != null ? u.academicProfile.stream : "");
                rawGroup = u.academicProfile.group != null ? u.academicProfile.group : "";
            }
            if (u.bio != null && !u.bio.trim().isEmpty()) {
                try {
                    JsonObject obj = JsonParser.parseString(u.bio).getAsJsonObject();
                    if (obj.has("level") && !obj.get("level").isJsonNull()) {
                        rawCls += " " + obj.get("level").getAsString();
                    }
                    if (obj.has("batch") && !obj.get("batch").isJsonNull()) {
                        rawCls += " " + obj.get("batch").getAsString();
                    }
                    if (rawGroup.isEmpty() && obj.has("group") && !obj.get("group").isJsonNull()) {
                        rawGroup = obj.get("group").getAsString();
                    }
                } catch (Exception ignored) {
                }
            }
        }

        String lc = rawCls.toLowerCase(Locale.ROOT);
        String track = "ssc";
        String jrNum = "";
        if (lc.contains("class 5") || lc.contains("class_5") || lc.contains("৫")) {
            track = "jr";
            jrNum = "5";
        } else if (lc.contains("class 6") || lc.contains("class_6") || lc.contains("৬")) {
            track = "jr";
            jrNum = "6";
        } else if (lc.contains("class 7") || lc.contains("class_7") || lc.contains("৭")) {
            track = "jr";
            jrNum = "7";
        } else if (lc.contains("class 8") || lc.contains("class_8") || lc.contains("৮")) {
            track = "jr";
            jrNum = "8";
        } else if (lc.contains("hsc") || lc.contains("alim") || lc.contains("admission")) {
            track = "hsc";
        }

        String lg = rawGroup.toLowerCase(Locale.ROOT);
        String grp = "s";
        if (lg.contains("human") || lg.contains("মানবিক") || lg.equals("h")) {
            grp = "h";
        } else if (lg.contains("business") || lg.contains("commerce") || lg.contains("বাণিজ্য") || lg.equals("c")) {
            grp = "c";
        }
        return new String[]{track, grp, jrNum};
    }

    private void syncHeaderStats() {
        String[] tg = resolveLearnerTrackAndGroup();
        String track = tg[0];
        String grp = tg[1];
        String jrNum = tg[2];

        String grpBn = "h".equals(grp) ? "মানবিক" : ("c".equals(grp) ? "বাণিজ্য" : "বিজ্ঞান");
        if ("jr".equals(track) && !jrNum.isEmpty()) {
            tvClassBadge.setText("ক্লাস " + toBn(Integer.parseInt(jrNum)));
        } else if ("hsc".equals(track)) {
            tvClassBadge.setText("HSC · " + grpBn);
        } else {
            tvClassBadge.setText("SSC · " + grpBn);
        }

        if (qbData != null && qbData.userSummary != null) {
            tvEsSolvedVal.setText(toBn(qbData.userSummary.totalSolved));
            tvEsStreakVal.setText(toBn(qbData.userSummary.streakDays) + " দিন");
            tvEsPointsVal.setText(toBn(qbData.userSummary.points));
        } else {
            tvEsSolvedVal.setText("০");
            tvEsStreakVal.setText("০ দিন");
            tvEsPointsVal.setText("০");
        }
    }

    private void loadQuestionBank() {
        if (!isAdded()) return;
        if (!ApiClient.isLoggedIn()) {
            progressBar.setVisibility(View.GONE);
            swipeRefresh.setRefreshing(false);
            qbData = null;
            renderUI();
            return;
        }

        if (!swipeRefresh.isRefreshing() && qbData == null) {
            progressBar.setVisibility(View.VISIBLE);
        }
        tvEmpty.setVisibility(View.GONE);

        ApiClient.get("/exams/question-bank", Models.QuestionBankResponse.class,
                new ApiClient.Callback<Models.QuestionBankResponse>() {
                    @Override
                    public void onSuccess(Models.QuestionBankResponse data) {
                        if (!isAdded()) return;
                        progressBar.setVisibility(View.GONE);
                        swipeRefresh.setRefreshing(false);
                        qbData = data;
                        syncHeaderStats();
                        renderUI();
                    }

                    @Override
                    public void onError(String message, int statusCode) {
                        if (!isAdded()) return;
                        progressBar.setVisibility(View.GONE);
                        swipeRefresh.setRefreshing(false);
                        syncHeaderStats();
                        renderUI();
                    }
                });
    }

    private int dp(float value) {
        return Math.round(TypedValue.applyDimension(
                TypedValue.COMPLEX_UNIT_DIP, value, getResources().getDisplayMetrics()));
    }

    private void renderUI() {
        if (!isAdded() || contentContainer == null) return;
        syncHeaderStats();

        boolean inSubDrilldown = isQuestionBankMode && (selectedDisplaySubjectLabel != null || selectedQbSubjectName != null || inSampleQuizMode);
        examsTopBar.setVisibility(inSubDrilldown ? View.GONE : View.VISIBLE);
        examsSegmentedBar.setVisibility(inSubDrilldown ? View.GONE : View.VISIBLE);
        if (examsStatusShield != null) {
            examsStatusShield.setVisibility(inSubDrilldown ? View.GONE : View.VISIBLE);
        }
        if (examsFixedSubHeaderHost != null && !inSubDrilldown) {
            examsFixedSubHeaderHost.removeAllViews();
            examsFixedSubHeaderHost.setVisibility(View.GONE);
        }
        if (inSubDrilldown && examsCollapsedBar != null) {
            examsCollapsedBar.setVisibility(View.GONE);
            if (getActivity() != null) UiInsets.setLightStatusBarIcons(getActivity(), !isDarkTheme);
        }

        contentContainer.removeAllViews();
        tvEmpty.setVisibility(View.GONE);

        if (!ApiClient.isLoggedIn()) {
            renderLoginGate();
            return;
        }

        if (isQuestionBankMode) {
            renderQuestionBankHub();
        } else {
            renderExamHub();
        }
    }

    private void renderLoginGate() {
        LinearLayout card = makeWhiteBox(dp(24));
        card.setGravity(Gravity.CENTER_HORIZONTAL);

        TextView title = new TextView(requireContext());
        title.setText("প্রশ্নব্যাংক ও পরীক্ষা দেখতে লগইন করুন");
        title.setTextColor(ContextCompat.getColor(requireContext(), R.color.text_primary));
        title.setTextSize(17f);
        title.setTypeface(fontBnBold != null ? fontBnBold : Typeface.DEFAULT_BOLD);
        title.setGravity(Gravity.CENTER);
        card.addView(title);

        TextView btn = makePurpleCta("সাইন ইন / রেজিস্টার");
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, dp(48));
        lp.topMargin = dp(16);
        btn.setLayoutParams(lp);
        btn.setOnClickListener(v -> startActivity(new Intent(requireContext(), AuthActivity.class)));
        card.addView(btn);

        contentContainer.addView(card);
    }

    private List<SubjectVisualSpec> buildVisualSubjectsList(List<Models.QbSubjectNode> backendSubjects) {
        if (backendSubjects != null && !backendSubjects.isEmpty()) {
            List<SubjectVisualSpec> mapped = new ArrayList<>(backendSubjects.size());
            for (int i = 0; i < backendSubjects.size(); i++) {
                Models.QbSubjectNode node = backendSubjects.get(i);
                mapped.add(mapBackendNodeToVisualSpec(node, i));
            }
            return mapped;
        }

        // Fallback 1:1 subject catalog from Learnix_home_redesign.html lines 321-329 when backend has 0 subjects for this track
        String[] tg = resolveLearnerTrackAndGroup();
        String track = tg[0];
        String grp = tg[1];
        List<SubjectVisualSpec> defaults = new ArrayList<>();

        if ("jr".equals(track)) {
            defaults.add(new SubjectVisualSpec("বাংলা", "", "#8A7A0C", "অ", 0, "bangla বাংলা", null, 0));
            defaults.add(new SubjectVisualSpec("ইংরেজি", "", "#8F0A14", "A", 0, "english ইংরেজি", null, 0));
            defaults.add(new SubjectVisualSpec("গণিত", "", "#B4430C", "Σ", 0, "math গণিত", null, 0));
            defaults.add(new SubjectVisualSpec("বিজ্ঞান", "", "#0B3DA8", null, R.drawable.ic_qb_art_flask, "science বিজ্ঞান", null, 0));
            defaults.add(new SubjectVisualSpec("বাংলাদেশ ও বিশ্বপরিচয়", "", "#046A4A", null, R.drawable.ic_qb_art_globe, "bangladesh বাংলাদেশ", null, 0));
            defaults.add(new SubjectVisualSpec("তথ্য ও যোগাযোগ প্রযুক্তি", "", "#2B0B8A", null, R.drawable.ic_qb_art_lap, "ict তথ্য", null, 0));
            defaults.add(new SubjectVisualSpec("ধর্ম ও নৈতিক শিক্ষা", "", "#3B36B8", null, R.drawable.ic_qb_art_book, "religion ধর্ম", null, 0));
            return defaults;
        }

        defaults.add(new SubjectVisualSpec("বাংলা", "১ম পত্র", "#8A7A0C", "অ", 0, "bangla বাংলা", null, "hsc".equals(track) ? 0 : 6634));
        defaults.add(new SubjectVisualSpec("বাংলা", "২য় পত্র", "#C87B00", "আ", 0, "bangla বাংলা", null, "hsc".equals(track) ? 0 : 3185));
        defaults.add(new SubjectVisualSpec("ইংরেজি", "১ম পত্র", "#8F0A14", "A", 0, "english ইংরেজি", null, "hsc".equals(track) ? 0 : 1358));
        defaults.add(new SubjectVisualSpec("ইংরেজি", "২য় পত্র", "#C01A22", "a", 0, "english ইংরেজি", null, "hsc".equals(track) ? 0 : 210));
        defaults.add(new SubjectVisualSpec("তথ্য ও যোগাযোগ প্রযুক্তি", "", "#2B0B8A", null, R.drawable.ic_qb_art_lap, "ict তথ্য", null, "hsc".equals(track) ? 0 : 1838));

        if ("hsc".equals(track)) {
            if ("s".equals(grp)) {
                String[][] hscSci = {
                        {"পদার্থবিজ্ঞান", "#0B3DA8", "atom", "physics"},
                        {"রসায়ন", "#6A0D84", "flask", "chemistry"},
                        {"উচ্চতর গণিত", "#7A4300", "π", "higher math"},
                        {"জীববিজ্ঞান", "#0A6B2D", "leaf", "biology"}
                };
                for (String[] item : hscSci) {
                    int art = "atom".equals(item[2]) ? R.drawable.ic_qb_art_atom
                            : "flask".equals(item[2]) ? R.drawable.ic_qb_art_flask
                            : "leaf".equals(item[2]) ? R.drawable.ic_qb_art_leaf : 0;
                    String glyph = art == 0 ? item[2] : null;
                    defaults.add(new SubjectVisualSpec(item[0], "১ম পত্র", item[1], glyph, art, item[3], null, 0));
                    defaults.add(new SubjectVisualSpec(item[0], "২য় পত্র", item[1], glyph, art, item[3], null, 0));
                }
            }
            return defaults;
        }

        // SSC common + group-specific
        defaults.add(new SubjectVisualSpec("সাধারণ গণিত", "", "#B4430C", "Σ", 0, "general math গণিত", null, 4650));
        defaults.add(new SubjectVisualSpec("ধর্ম ও নৈতিক শিক্ষা", "", "#3B36B8", null, R.drawable.ic_qb_art_book, "religion ধর্ম", null, 3161));
        defaults.add(new SubjectVisualSpec("বাংলাদেশ ও বিশ্বপরিচয়", "", "#046A4A", null, R.drawable.ic_qb_art_globe, "bangladesh বাংলাদেশ", null, 3429));

        if ("c".equals(grp)) {
            defaults.add(new SubjectVisualSpec("হিসাববিজ্ঞান", "", "#0F766E", null, R.drawable.ic_qb_art_chart, "accounting হিসাব", null, 0));
            defaults.add(new SubjectVisualSpec("ফিন্যান্স ও ব্যাংকিং", "", "#1D4ED8", "৳", 0, "finance ফিন্যান্স", null, 0));
            defaults.add(new SubjectVisualSpec("ব্যবসায় উদ্যোগ", "", "#9A3412", null, R.drawable.ic_qb_art_chart, "business ব্যবসা", null, 0));
        } else if ("h".equals(grp)) {
            defaults.add(new SubjectVisualSpec("ইতিহাস", "", "#7C2D12", null, R.drawable.ic_qb_art_book, "history ইতিহাস", null, 0));
            defaults.add(new SubjectVisualSpec("ভূগোল", "", "#155E75", null, R.drawable.ic_qb_art_globe, "geography ভূগোল", null, 0));
            defaults.add(new SubjectVisualSpec("পৌরনীতি", "", "#4C1D95", null, R.drawable.ic_qb_art_book, "civics পৌরনীতি", null, 0));
        } else {
            defaults.add(new SubjectVisualSpec("পদার্থবিজ্ঞান", "", "#0B3DA8", null, R.drawable.ic_qb_art_atom, "physics পদার্থ", null, 2727));
            defaults.add(new SubjectVisualSpec("রসায়ন", "", "#6A0D84", null, R.drawable.ic_qb_art_flask, "chemistry রসায়ন", null, 2661));
            defaults.add(new SubjectVisualSpec("জীববিজ্ঞান", "", "#0A6B2D", null, R.drawable.ic_qb_art_leaf, "biology জীব", null, 2385));
            defaults.add(new SubjectVisualSpec("উচ্চতর গণিত", "", "#7A4300", "π", 0, "higher math গণিত", null, 3769));
        }
        return defaults;
    }

    private SubjectVisualSpec mapBackendNodeToVisualSpec(Models.QbSubjectNode sub, int index) {
        String raw = sub.name != null ? sub.name.trim() : "বিষয়";
        String n = raw.toLowerCase(Locale.ROOT);

        String paper = "";
        if (n.contains("1st") || n.contains("১ম") || n.contains("first")) paper = "১ম পত্র";
        else if (n.contains("2nd") || n.contains("২য়") || n.contains("২য়") || n.contains("second")) paper = "২য় পত্র";

        int qCount = Math.max(0, sub.totalQuestions);

        if (n.contains("bangla") || n.contains("বাংলা")) {
            if (n.contains("global") || n.contains("বিশ্বপরিচয়") || n.contains("বিশ্বপরিচয়")) {
                return new SubjectVisualSpec("বাংলাদেশ ও বিশ্বপরিচয়", "", "#046A4A", null, R.drawable.ic_qb_art_globe, raw + " bangladesh global", sub, qCount);
            }
            boolean isSecond = "২য় পত্র".equals(paper);
            return new SubjectVisualSpec("বাংলা", paper, isSecond ? "#C87B00" : "#8A7A0C", isSecond ? "আ" : "অ", 0, raw + " bangla", sub, qCount);
        }
        if (n.contains("english") || n.contains("ইংরেজি")) {
            boolean isSecond = "২য় পত্র".equals(paper);
            return new SubjectVisualSpec("ইংরেজি", paper, isSecond ? "#C01A22" : "#8F0A14", isSecond ? "a" : "A", 0, raw + " english", sub, qCount);
        }
        if (n.contains("ict") || n.contains("তথ্য") || n.contains("আইসিটি")) {
            return new SubjectVisualSpec("তথ্য ও যোগাযোগ প্রযুক্তি", paper, "#2B0B8A", null, R.drawable.ic_qb_art_lap, raw + " ict", sub, qCount);
        }
        if (n.contains("higher math") || n.contains("উচ্চতর গণিত")) {
            return new SubjectVisualSpec("উচ্চতর গণিত", paper, "#7A4300", "π", 0, raw + " higher math", sub, qCount);
        }
        if (n.contains("math") || n.contains("গণিত") || n.contains("গনিত")) {
            return new SubjectVisualSpec(n.contains("general") ? "সাধারণ গণিত" : "গণিত", paper, "#B4430C", "Σ", 0, raw + " math", sub, qCount);
        }
        if (n.contains("religion") || n.contains("ধর্ম") || n.contains("ইসলাম")) {
            return new SubjectVisualSpec("ধর্ম ও নৈতিক শিক্ষা", paper, "#3B36B8", null, R.drawable.ic_qb_art_book, raw + " religion", sub, qCount);
        }
        if (n.contains("global") || n.contains("bgs") || n.contains("বিশ্বপরিচয়")) {
            return new SubjectVisualSpec("বাংলাদেশ ও বিশ্বপরিচয়", paper, "#046A4A", null, R.drawable.ic_qb_art_globe, raw + " bangladesh global", sub, qCount);
        }
        if (n.contains("physics") || n.contains("পদার্থ")) {
            return new SubjectVisualSpec("পদার্থবিজ্ঞান", paper, "#0B3DA8", null, R.drawable.ic_qb_art_atom, raw + " physics", sub, qCount);
        }
        if (n.contains("chemistry") || n.contains("রসায়ন") || n.contains("রসায়ন")) {
            return new SubjectVisualSpec("রসায়ন", paper, "#6A0D84", null, R.drawable.ic_qb_art_flask, raw + " chemistry", sub, qCount);
        }
        if (n.contains("biology") || n.contains("জীব")) {
            return new SubjectVisualSpec("জীববিজ্ঞান", paper, "#0A6B2D", null, R.drawable.ic_qb_art_leaf, raw + " biology", sub, qCount);
        }
        if (n.contains("science") || n.contains("বিজ্ঞান")) {
            return new SubjectVisualSpec("বিজ্ঞান", paper, "#0B3DA8", null, R.drawable.ic_qb_art_flask, raw + " science", sub, qCount);
        }
        if (n.contains("account") || n.contains("হিসাব")) {
            return new SubjectVisualSpec("হিসাববিজ্ঞান", paper, "#0F766E", null, R.drawable.ic_qb_art_chart, raw + " accounting", sub, qCount);
        }
        if (n.contains("finance") || n.contains("ফিন্যান্স")) {
            return new SubjectVisualSpec("ফিন্যান্স ও ব্যাংকিং", paper, "#1D4ED8", "৳", 0, raw + " finance", sub, qCount);
        }
        if (n.contains("business") || n.contains("ব্যবসায়")) {
            return new SubjectVisualSpec("ব্যবসায় উদ্যোগ", paper, "#9A3412", null, R.drawable.ic_qb_art_chart, raw + " business", sub, qCount);
        }
        if (n.contains("history") || n.contains("ইতিহাস")) {
            return new SubjectVisualSpec("ইতিহাস", paper, "#7C2D12", null, R.drawable.ic_qb_art_book, raw + " history", sub, qCount);
        }
        if (n.contains("geograph") || n.contains("ভূগোল")) {
            return new SubjectVisualSpec("ভূগোল", paper, "#155E75", null, R.drawable.ic_qb_art_globe, raw + " geography", sub, qCount);
        }
        if (n.contains("civic") || n.contains("পৌরনীতি")) {
            return new SubjectVisualSpec("পৌরনীতি", paper, "#4C1D95", null, R.drawable.ic_qb_art_book, raw + " civics", sub, qCount);
        }

        String[] fallbackPalette = {"#4F46E5", "#0B3DA8", "#6A0D84", "#0A6B2D", "#B4430C", "#0F766E"};
        String hex = fallbackPalette[index % fallbackPalette.length];
        return new SubjectVisualSpec(raw, paper, hex, null, R.drawable.ic_qb_art_book, raw, sub, qCount);
    }

    private void renderQuestionBankHub() {
        List<Models.QbSubjectNode> backendSubjects = (qbData != null && qbData.subjects != null)
                ? qbData.subjects
                : new ArrayList<>();

        if (inSampleQuizMode) {
            renderSampleQuizView();
            return;
        }

        if (selectedQbSubjectName != null || selectedDisplaySubjectLabel != null) {
            Models.QbSubjectNode target = null;
            if (selectedQbSubjectName != null) {
                for (Models.QbSubjectNode s : backendSubjects) {
                    if (selectedQbSubjectName.equals(s.name)) {
                        target = s;
                        break;
                    }
                }
            }
            if (target != null) {
                if (selectedQbFormat == null) {
                    renderSubjectDetailHub(target, selectedDisplaySubjectLabel != null ? selectedDisplaySubjectLabel : target.name);
                } else {
                    renderSubjectExamsList(target, selectedDisplaySubjectLabel != null ? selectedDisplaySubjectLabel : target.name);
                }
                return;
            } else if (selectedDisplaySubjectLabel != null) {
                renderFallbackSubjectDetailHub(selectedDisplaySubjectLabel);
                return;
            }
            selectedQbSubjectName = null;
            selectedDisplaySubjectLabel = null;
            selectedQbFormat = null;
        }

        final List<SubjectVisualSpec> visualSubjects = buildVisualSubjectsList(backendSubjects);

        // 1:1 #ex #q Pill Search Box (border-radius: 30dp, white bg, soft purple shadow, padding 14dp 20dp)
        EditText etSearch = new EditText(requireContext());
        etSearch.setHint("বিষয় খুঁজুন...");
        etSearch.setText(searchQuery);
        etSearch.setSelection(searchQuery.length());
        etSearch.setTextColor(ContextCompat.getColor(requireContext(), R.color.text_primary));
        etSearch.setHintTextColor(ContextCompat.getColor(requireContext(), R.color.text_muted));
        etSearch.setTextSize(15f);
        etSearch.setTypeface(fontBnMedium != null ? fontBnMedium : Typeface.DEFAULT);
        etSearch.setSingleLine(true);
        etSearch.setPadding(dp(20), 0, dp(20), 0);
        GradientDrawable qBg = new GradientDrawable();
        qBg.setCornerRadius(dp(30));
        qBg.setColor(Color.parseColor(isDarkTheme ? "#1A1430" : "#FFFFFF"));
        qBg.setStroke(dp(1), Color.parseColor(isDarkTheme ? "#2C2450" : "#EFEBF9"));
        etSearch.setBackground(qBg);
        etSearch.setElevation(dp(4));
        etSearch.setLayoutParams(new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, dp(52)));
        contentContainer.addView(etSearch);

        // Heading row: <h2>বিষয়ভিত্তিক প্রশ্নব্যাংক <small>Nটি বিষয়</small></h2>
        LinearLayout headRow = new LinearLayout(requireContext());
        headRow.setOrientation(LinearLayout.HORIZONTAL);
        headRow.setGravity(Gravity.CENTER_VERTICAL);
        headRow.setPadding(0, dp(20), 0, dp(12));

        TextView tvH2 = new TextView(requireContext());
        tvH2.setLayoutParams(new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f));
        tvH2.setText("বিষয়ভিত্তিক প্রশ্নব্যাংক");
        tvH2.setTextColor(ContextCompat.getColor(requireContext(), R.color.text_primary));
        tvH2.setTextSize(19f);
        tvH2.setTypeface(fontBnBold != null ? fontBnBold : Typeface.DEFAULT_BOLD);
        headRow.addView(tvH2);

        final TextView tvSmallCount = new TextView(requireContext());
        tvSmallCount.setTextColor(Color.parseColor(isDarkTheme ? "#C4B5FD" : "#6A1FE8"));
        tvSmallCount.setTextSize(11.5f);
        tvSmallCount.setTypeface(fontBnBold != null ? fontBnBold : Typeface.DEFAULT_BOLD);
        tvSmallCount.setPadding(dp(11), dp(5), dp(11), dp(5));
        GradientDrawable countPill = new GradientDrawable();
        countPill.setCornerRadius(dp(30));
        countPill.setColor(Color.parseColor(isDarkTheme ? "#2A204D" : "#EFE8FF"));
        tvSmallCount.setBackground(countPill);
        headRow.addView(tvSmallCount);
        contentContainer.addView(headRow);

        subjectsGridHost = new LinearLayout(requireContext());
        subjectsGridHost.setOrientation(LinearLayout.VERTICAL);
        subjectsGridHost.setClipChildren(false);
        subjectsGridHost.setClipToPadding(false);
        contentContainer.addView(subjectsGridHost);

        populateSubjectsGrid(visualSubjects, tvSmallCount);

        etSearch.addTextChangedListener(new TextWatcher() {
            @Override public void beforeTextChanged(CharSequence s, int start, int count, int after) {}
            @Override public void onTextChanged(CharSequence s, int start, int before, int count) {}
            @Override public void afterTextChanged(Editable s) {
                searchQuery = s != null ? s.toString() : "";
                populateSubjectsGrid(visualSubjects, tvSmallCount);
            }
        });
    }

    private void populateSubjectsGrid(List<SubjectVisualSpec> allSpecs, TextView tvSmallCount) {
        if (subjectsGridHost == null || !isAdded()) return;
        subjectsGridHost.removeAllViews();

        String q = searchQuery.trim().toLowerCase(Locale.ROOT);
        List<SubjectVisualSpec> filtered = new ArrayList<>();
        for (SubjectVisualSpec spec : allSpecs) {
            if (q.isEmpty() || spec.searchKeywords.contains(q)) {
                filtered.add(spec);
            }
        }
        tvSmallCount.setText(toBn(filtered.size()) + "টি বিষয়");

        if (filtered.isEmpty()) {
            TextView nil = new TextView(requireContext());
            nil.setText("কোনো বিষয় পাওয়া যায়নি");
            nil.setTextColor(ContextCompat.getColor(requireContext(), R.color.text_muted));
            nil.setTextSize(14f);
            nil.setGravity(Gravity.CENTER);
            nil.setPadding(dp(16), dp(40), dp(16), dp(40));
            subjectsGridHost.addView(nil);
            return;
        }

        int screenW = requireContext().getResources().getDisplayMetrics().widthPixels;
        int gap = dp(13);
        int colW = Math.max(dp(130), (screenW - dp(36) - gap) / 2);
        int colH = Math.round(colW * 1.03f);

        // 1:1 2-Column Grid #ex .gr of vivid 1/1.03 aspect-ratio 26dp-rounded .sb cards
        for (int i = 0; i < filtered.size(); i += 2) {
            LinearLayout row = new LinearLayout(requireContext());
            row.setOrientation(LinearLayout.HORIZONTAL);
            row.setClipChildren(false);
            row.setClipToPadding(false);
            LinearLayout.LayoutParams rlp = new LinearLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
            rlp.bottomMargin = gap;
            row.setLayoutParams(rlp);

            row.addView(buildVividSubjectCard(filtered.get(i), colW, colH, true, gap));
            if (i + 1 < filtered.size()) {
                row.addView(buildVividSubjectCard(filtered.get(i + 1), colW, colH, false, gap));
            } else {
                View spacer = new View(requireContext());
                spacer.setLayoutParams(new LinearLayout.LayoutParams(colW, colH));
                row.addView(spacer);
            }
            subjectsGridHost.addView(row);
        }
    }

    private View buildVividSubjectCard(SubjectVisualSpec spec, int colW, int colH, boolean hasEndGap, int gapPx) {
        Context ctx = requireContext();
        CardView card = new CardView(ctx);
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(colW, colH);
        if (hasEndGap) lp.setMarginEnd(gapPx);
        card.setLayoutParams(lp);
        card.setRadius(dp(26));
        card.setCardElevation(dp(6));
        card.setCardBackgroundColor(spec.baseColor);

        int darkStop = ColorUtils.blendARGB(spec.baseColor, Color.BLACK, 0.35f);
        int lightStop = ColorUtils.blendARGB(spec.baseColor, Color.WHITE, 0.32f);
        GradientDrawable vividGrad = new GradientDrawable(
                GradientDrawable.Orientation.TL_BR,
                new int[]{darkStop, spec.baseColor, lightStop}
        );
        vividGrad.setCornerRadius(dp(26));

        FrameLayout inner = new FrameLayout(ctx);
        inner.setLayoutParams(new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        inner.setBackground(vividGrad);
        inner.setClipChildren(true);
        inner.setClipToPadding(false);

        // Top-left Title + Paper Subtitle
        LinearLayout topCopy = new LinearLayout(ctx);
        topCopy.setOrientation(LinearLayout.VERTICAL);
        FrameLayout.LayoutParams tcLp = new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT, Gravity.TOP | Gravity.START);
        tcLp.setMargins(dp(16), dp(15), dp(14), 0);
        topCopy.setLayoutParams(tcLp);

        TextView tvTitle = new TextView(ctx);
        tvTitle.setText(spec.bnName);
        tvTitle.setTextColor(Color.WHITE);
        tvTitle.setTextSize(TypedValue.COMPLEX_UNIT_SP, 18.5f);
        tvTitle.setTypeface(fontBnBold != null ? fontBnBold : Typeface.DEFAULT_BOLD);
        tvTitle.setLineSpacing(0f, 1.05f);
        tvTitle.setMaxLines(2);
        tvTitle.setEllipsize(TextUtils.TruncateAt.END);
        topCopy.addView(tvTitle);

        if (!spec.paperLabel.isEmpty()) {
            TextView tvPaper = new TextView(ctx);
            LinearLayout.LayoutParams pLp = new LinearLayout.LayoutParams(
                    ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT);
            pLp.topMargin = dp(2);
            tvPaper.setLayoutParams(pLp);
            tvPaper.setText(spec.paperLabel);
            tvPaper.setTextColor(Color.parseColor("#D9FFFFFF"));
            tvPaper.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13.5f);
            tvPaper.setTypeface(fontBnMedium != null ? fontBnMedium : Typeface.DEFAULT);
            topCopy.addView(tvPaper);
        }

        // Bottom-right -8° rotated 92dp .art block
        FrameLayout artWrap = new FrameLayout(ctx);
        FrameLayout.LayoutParams artLp = new FrameLayout.LayoutParams(
                dp(92), dp(92), Gravity.BOTTOM | Gravity.END);
        artLp.setMargins(0, 0, dp(4), dp(4));
        artWrap.setLayoutParams(artLp);
        artWrap.setRotation(-8f);

        if (spec.artDrawableRes != 0) {
            ImageView ivArt = new ImageView(ctx);
            ivArt.setLayoutParams(new FrameLayout.LayoutParams(dp(78), dp(78), Gravity.CENTER));
            ivArt.setImageResource(spec.artDrawableRes);
            ivArt.setScaleType(ImageView.ScaleType.FIT_CENTER);
            artWrap.addView(ivArt);
        } else if (spec.glyphText != null) {
            TextView tvArt = new TextView(ctx);
            tvArt.setLayoutParams(new FrameLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
            tvArt.setGravity(Gravity.CENTER);
            tvArt.setIncludeFontPadding(false);
            tvArt.setText(spec.glyphText);
            tvArt.setTextColor(Color.parseColor("#E6FFFFFF"));
            tvArt.setTextSize(TypedValue.COMPLEX_UNIT_SP, 68f);
            tvArt.setTypeface(fontBnBold != null ? fontBnBold : Typeface.DEFAULT_BOLD);
            tvArt.setShadowLayer(dp(8), 0f, dp(4), Color.parseColor("#55000000"));
            artWrap.addView(tvArt);
        }

        inner.addView(artWrap);
        inner.addView(topCopy);

        // Bottom-left white question count pill: <u>✎ ২৭২৭</u>
        if (spec.displayQuestionCount > 0) {
            TextView tvCount = new TextView(ctx);
            FrameLayout.LayoutParams cLp = new FrameLayout.LayoutParams(
                    ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT,
                    Gravity.BOTTOM | Gravity.START);
            cLp.setMargins(dp(10), 0, 0, dp(10));
            tvCount.setLayoutParams(cLp);
            tvCount.setPadding(dp(10), dp(5), dp(10), dp(5));
            GradientDrawable uBg = new GradientDrawable();
            uBg.setCornerRadius(dp(12));
            uBg.setColor(Color.WHITE);
            tvCount.setBackground(uBg);
            tvCount.setText("✎ " + toBn(spec.displayQuestionCount));
            tvCount.setTextColor(Color.parseColor("#17122E"));
            tvCount.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12f);
            tvCount.setTypeface(fontBnBold != null ? fontBnBold : Typeface.DEFAULT_BOLD);
            tvCount.setElevation(dp(2));
            inner.addView(tvCount);
        }

        card.addView(inner);
        card.setOnClickListener(v -> {
            selectedDisplaySubjectLabel = spec.fullDisplayTitle();
            selectedQbSubjectName = spec.backendNode != null ? spec.backendNode.name : null;
            selectedQbFormat = null;
            renderUI();
            if (examsScroll != null) examsScroll.scrollTo(0, 0);
        });
        return card;
    }

    private void mountStickySubHeader(String title, Runnable onBack) {
        if (examsFixedSubHeaderHost == null) return;
        examsFixedSubHeaderHost.removeAllViews();
        LinearLayout wrap = new LinearLayout(requireContext());
        wrap.setOrientation(LinearLayout.VERTICAL);
        wrap.setPadding(dp(18), dp(6), dp(18), dp(2));
        wrap.addView(buildThSubHeader(title, onBack));
        examsFixedSubHeaderHost.addView(wrap);
        examsFixedSubHeaderHost.setVisibility(View.VISIBLE);
    }

    private void renderFallbackSubjectDetailHub(String displayLabel) {
        mountStickySubHeader(displayLabel, () -> {
            selectedQbSubjectName = null;
            selectedDisplaySubjectLabel = null;
            selectedQbFormat = null;
            renderUI();
        });

        LinearLayout bx = makeGroupedListCard();
        bx.addView(buildSubjectLiRow(
                R.drawable.ic_exams,
                "নমুনা কুইজ",
                "৩টি প্রশ্ন · তাৎক্ষণিক অনুশীলন",
                false,
                () -> {
                    inSampleQuizMode = true;
                    quizIndex = 0;
                    quizScore = 0;
                    quizOptionLocked = false;
                    renderUI();
                }
        ));
        bx.addView(buildSubjectLiRow(
                R.drawable.ic_book_open,
                "অধ্যায়ভিত্তিক প্রশ্ন",
                "নতুন প্রশ্নসেট শীঘ্রই যুক্ত হচ্ছে",
                true,
                () -> Toast.makeText(requireContext(), "এই বিষয়ের অধ্যায়ভিত্তিক প্রশ্নসেট শীঘ্রই যুক্ত হবে", Toast.LENGTH_SHORT).show()
        ));
        bx.addView(buildSubjectLiRow(
                R.drawable.ic_practice_edit,
                "বোর্ড প্রশ্ন",
                "ব্যাখ্যাসহ বোর্ড প্রশ্নপত্র",
                true,
                () -> Toast.makeText(requireContext(), "এই বিষয়ের বোর্ড প্রশ্নপত্র শীঘ্রই যুক্ত হবে", Toast.LENGTH_SHORT).show()
        ));
        contentContainer.addView(bx);
    }

    private void renderSubjectDetailHub(Models.QbSubjectNode sub, String displayLabel) {
        mountStickySubHeader(displayLabel, () -> {
            selectedQbSubjectName = null;
            selectedDisplaySubjectLabel = null;
            selectedQbFormat = null;
            renderUI();
        });

        int totalSets = sub.exams != null ? sub.exams.size() : 0;
        int mcqCount = countSetsByFormat(sub, "MCQ");
        int cqCount = countSetsByFormat(sub, "CQ");
        int kaCount = countSetsByFormat(sub, "KA_VANDAR");
        int khaCount = countSetsByFormat(sub, "KHA_VANDAR");

        LinearLayout bx = makeGroupedListCard();
        bx.addView(buildSubjectLiRow(
                R.drawable.ic_exams,
                "নমুনা কুইজ",
                "৩টি প্রশ্ন · তাৎক্ষণিক অনুশীলন",
                false,
                () -> {
                    inSampleQuizMode = true;
                    quizIndex = 0;
                    quizScore = 0;
                    quizOptionLocked = false;
                    renderUI();
                }
        ));
        bx.addView(buildSubjectLiRow(
                R.drawable.ic_book_open,
                "অধ্যায়ভিত্তিক সব প্রশ্নসেট",
                toBn(totalSets) + "টি প্রশ্নসেট · " + toBn(sub.totalQuestions) + " প্রশ্ন",
                true,
                () -> {
                    selectedQbFormat = "ALL";
                    renderUI();
                }
        ));
        bx.addView(buildSubjectLiRow(
                R.drawable.ic_doc_sheet,
                "বহুনির্বাচনী প্রশ্ন (MCQ)",
                toBn(mcqCount) + "টি সেট",
                true,
                () -> {
                    selectedQbFormat = "MCQ";
                    renderUI();
                }
        ));
        bx.addView(buildSubjectLiRow(
                R.drawable.ic_practice_edit,
                "সৃজনশীল ও বোর্ড প্রশ্ন (CQ)",
                toBn(cqCount) + "টি সেট",
                true,
                () -> {
                    selectedQbFormat = "CQ";
                    renderUI();
                }
        ));
        if (kaCount > 0 || khaCount > 0) {
            bx.addView(buildSubjectLiRow(
                    R.drawable.ic_book_open,
                    "ক ও খ ভাণ্ডার (জ্ঞান ও অনুধাবন)",
                    toBn(kaCount + khaCount) + "টি সেট",
                    true,
                    () -> {
                        selectedQbFormat = kaCount >= khaCount ? "KA_VANDAR" : "KHA_VANDAR";
                        renderUI();
                    }
            ));
        }
        contentContainer.addView(bx);

        TextView btnCustom = makePurpleCta("এই বিষয়ে কাস্টম মক পরীক্ষা দাও →");
        LinearLayout.LayoutParams cLp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, dp(50));
        cLp.topMargin = dp(14);
        btnCustom.setLayoutParams(cLp);
        btnCustom.setOnClickListener(v -> {
            if (qbData != null && qbData.subjects != null) {
                for (int i = 0; i < qbData.subjects.size(); i++) {
                    if (sub.name.equals(qbData.subjects.get(i).name)) {
                        selectedExamSubjectIdx = i;
                        break;
                    }
                }
            }
            selectedQbSubjectName = null;
            selectedDisplaySubjectLabel = null;
            selectedQbFormat = null;
            showCustomBuilder = true;
            switchMode(false);
        });
        contentContainer.addView(btnCustom);
    }

    private int countSetsByFormat(Models.QbSubjectNode sub, String fmt) {
        int c = 0;
        if (sub.exams != null) {
            for (Models.ExamSummary ex : sub.exams) {
                if (ex.questionFormat != null && ex.questionFormat.equalsIgnoreCase(fmt)) c++;
            }
        }
        return c;
    }

    private void renderSampleQuizView() {
        String subjLabel = selectedDisplaySubjectLabel != null
                ? selectedDisplaySubjectLabel
                : (selectedQbSubjectName != null ? selectedQbSubjectName : "পদার্থবিজ্ঞান");
        mountStickySubHeader("নমুনা কুইজ · " + subjLabel, () -> {
            inSampleQuizMode = false;
            renderUI();
        });

        LinearLayout qzBox = makeWhiteBox(dp(18));
        if (quizIndex >= QUICK_QUIZ_BANK.length) {
            TextView tvScore = new TextView(requireContext());
            tvScore.setText("স্কোর: " + toBn(quizScore) + "/" + toBn(QUICK_QUIZ_BANK.length));
            tvScore.setTextColor(ContextCompat.getColor(requireContext(), R.color.text_primary));
            tvScore.setTextSize(22f);
            tvScore.setTypeface(fontBnBold != null ? fontBnBold : Typeface.DEFAULT_BOLD);
            qzBox.addView(tvScore);

            TextView btnRetry = makePurpleCta("আবার দাও");
            LinearLayout.LayoutParams rLp = new LinearLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT, dp(48));
            rLp.topMargin = dp(16);
            btnRetry.setLayoutParams(rLp);
            btnRetry.setOnClickListener(v -> {
                quizIndex = 0;
                quizScore = 0;
                quizOptionLocked = false;
                renderUI();
            });
            qzBox.addView(btnRetry);
            contentContainer.addView(qzBox);
            return;
        }

        String prompt = QUICK_QUIZ_BANK[quizIndex][0][0];
        String[] opts = QUICK_QUIZ_BANK[quizIndex][1];
        final int ansIdx = Integer.parseInt(QUICK_QUIZ_BANK[quizIndex][2][0]);

        TextView tvStep = new TextView(requireContext());
        tvStep.setText("প্রশ্ন " + toBn(quizIndex + 1) + "/" + toBn(QUICK_QUIZ_BANK.length));
        tvStep.setTextColor(ContextCompat.getColor(requireContext(), R.color.text_muted));
        tvStep.setTextSize(12f);
        qzBox.addView(tvStep);

        TextView tvPrompt = new TextView(requireContext());
        tvPrompt.setText(prompt);
        tvPrompt.setTextColor(ContextCompat.getColor(requireContext(), R.color.text_primary));
        tvPrompt.setTextSize(17f);
        tvPrompt.setTypeface(fontBnBold != null ? fontBnBold : Typeface.DEFAULT_BOLD);
        tvPrompt.setPadding(0, dp(8), 0, dp(6));
        qzBox.addView(tvPrompt);

        final List<TextView> optViews = new ArrayList<>();
        for (int i = 0; i < opts.length; i++) {
            final int pick = i;
            TextView qo = new TextView(requireContext());
            LinearLayout.LayoutParams qLp = new LinearLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
            qLp.topMargin = dp(10);
            qo.setLayoutParams(qLp);
            qo.setPadding(dp(14), dp(14), dp(14), dp(14));
            qo.setText(opts[i]);
            qo.setTextColor(ContextCompat.getColor(requireContext(), R.color.text_primary));
            qo.setTextSize(15f);
            qo.setTypeface(fontBnBold != null ? fontBnBold : Typeface.DEFAULT_BOLD);

            GradientDrawable qoBg = new GradientDrawable();
            qoBg.setCornerRadius(dp(15));
            qoBg.setColor(Color.parseColor(isDarkTheme ? "#20183B" : "#FFFFFF"));
            qoBg.setStroke(Math.max(1, dp(1.5f)), Color.parseColor(isDarkTheme ? "#342A59" : "#E4DEF4"));
            qo.setBackground(qoBg);

            qo.setOnClickListener(v -> {
                if (quizOptionLocked) return;
                quizOptionLocked = true;
                if (pick == ansIdx) quizScore++;

                GradientDrawable wrongBg = new GradientDrawable();
                wrongBg.setCornerRadius(dp(15));
                wrongBg.setColor(Color.parseColor(isDarkTheme ? "#3B121E" : "#FEE2E2"));
                wrongBg.setStroke(Math.max(1, dp(1.5f)), Color.parseColor("#DC2626"));
                qo.setBackground(wrongBg);

                GradientDrawable okBg = new GradientDrawable();
                okBg.setCornerRadius(dp(15));
                okBg.setColor(Color.parseColor(isDarkTheme ? "#0F3826" : "#DCFCE7"));
                okBg.setStroke(Math.max(1, dp(1.5f)), Color.parseColor("#16A34A"));
                optViews.get(ansIdx).setBackground(okBg);

                uiHandler.postDelayed(() -> {
                    if (!isAdded()) return;
                    quizOptionLocked = false;
                    quizIndex++;
                    renderUI();
                }, 850);
            });
            optViews.add(qo);
            qzBox.addView(qo);
        }

        contentContainer.addView(qzBox);
    }

    private void renderSubjectExamsList(Models.QbSubjectNode sub, String displayLabel) {
        mountStickySubHeader(displayLabel, () -> {
            selectedQbFormat = null;
            renderUI();
        });

        HorizontalScrollView hsv = new HorizontalScrollView(requireContext());
        hsv.setHorizontalScrollBarEnabled(false);
        LinearLayout chipRow = new LinearLayout(requireContext());
        chipRow.setOrientation(LinearLayout.HORIZONTAL);
        chipRow.setPadding(0, 0, 0, dp(14));

        String[][] formats = new String[][]{
                {"ALL", "সব প্রশ্নসেট"},
                {"MCQ", "MCQ"},
                {"CQ", "CQ"},
                {"KA_VANDAR", "ক ভাণ্ডার"},
                {"KHA_VANDAR", "খ ভাণ্ডার"}
        };
        for (String[] f : formats) {
            final String fKey = f[0];
            boolean active = fKey.equals(selectedQbFormat);
            chipRow.addView(buildOptionPill(f[1], active, () -> {
                selectedQbFormat = fKey;
                renderUI();
            }));
        }
        hsv.addView(chipRow);
        contentContainer.addView(hsv);

        List<Models.ExamSummary> exams = sub.exams != null ? sub.exams : new ArrayList<>();
        LinearLayout bx = makeGroupedListCard();
        int shown = 0;
        for (Models.ExamSummary ex : exams) {
            if (!"ALL".equals(selectedQbFormat)
                    && (ex.questionFormat == null || !ex.questionFormat.equalsIgnoreCase(selectedQbFormat))) {
                continue;
            }
            final Models.ExamSummary item = ex;
            String fmt = item.questionFormat != null ? item.questionFormat.replace('_', ' ') : "প্রশ্নব্যাংক";
            String meta = fmt + " · " + toBn(item.questionCount) + " প্রশ্ন"
                    + (item.chapterName != null && !item.chapterName.isEmpty() ? (" · " + item.chapterName) : "");
            bx.addView(buildSubjectLiRow(
                    R.drawable.ic_book_open,
                    item.title != null ? item.title : "প্রশ্নসেট",
                    meta,
                    shown > 0,
                    () -> {
                        Intent i = new Intent(requireContext(), QuestionBankStudyActivity.class);
                        i.putExtra("examId", item.id);
                        i.putExtra("examTitle", item.title);
                        startActivity(i);
                    }
            ));
            shown++;
        }

        if (shown == 0) {
            addEmptyText("এই ক্যাটাগরিতে এখনো কোনো প্রশ্নসেট যুক্ত হয়নি।");
        } else {
            contentContainer.addView(bx);
        }
    }

    private void renderExamHub() {
        Context ctx = requireContext();
        List<Models.QbSubjectNode> subjects = (qbData != null && qbData.subjects != null)
                ? qbData.subjects
                : new ArrayList<>();

        // 1. 1:1 .xh Model Test Hero Card (border-radius: 28dp, warm gold + royal purple gradient)
        LinearLayout xh = new LinearLayout(ctx);
        xh.setOrientation(LinearLayout.VERTICAL);
        xh.setPadding(dp(22), dp(22), dp(22), dp(22));
        GradientDrawable xhBg = new GradientDrawable(
                GradientDrawable.Orientation.TL_BR,
                new int[]{Color.parseColor("#7C3AED"), Color.parseColor("#3B118F"), Color.parseColor("#1C0A45")}
        );
        xhBg.setCornerRadius(dp(28));
        xh.setBackground(xhBg);
        xh.setElevation(dp(6));

        TextView tvStar = new TextView(ctx);
        tvStar.setText("★ মডেল টেস্ট");
        tvStar.setTextColor(Color.parseColor("#FFE29A"));
        tvStar.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12.5f);
        tvStar.setTypeface(fontBnBold != null ? fontBnBold : Typeface.DEFAULT_BOLD);
        xh.addView(tvStar);

        TextView tvXhTitle = new TextView(ctx);
        LinearLayout.LayoutParams xtLp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        xtLp.topMargin = dp(6);
        xtLp.bottomMargin = dp(4);
        tvXhTitle.setLayoutParams(xtLp);
        tvXhTitle.setText("নিজেকে যাচাই করো");
        tvXhTitle.setTextColor(Color.WHITE);
        tvXhTitle.setTextSize(TypedValue.COMPLEX_UNIT_SP, 24f);
        tvXhTitle.setTypeface(fontBnBold != null ? fontBnBold : Typeface.DEFAULT_BOLD);
        xh.addView(tvXhTitle);

        TextView tvXhSub = new TextView(ctx);
        LinearLayout.LayoutParams xsLp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        xsLp.bottomMargin = dp(16);
        tvXhSub.setLayoutParams(xsLp);
        tvXhSub.setText("বোর্ডের ধাঁচে পূর্ণাঙ্গ পরীক্ষা, সময় ধরে");
        tvXhSub.setTextColor(Color.parseColor("#D9CCFA"));
        tvXhSub.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13f);
        tvXhSub.setTypeface(fontBnMedium != null ? fontBnMedium : Typeface.DEFAULT);
        xh.addView(tvXhSub);

        TextView btnXh = new TextView(ctx);
        btnXh.setLayoutParams(new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT));
        btnXh.setGravity(Gravity.CENTER);
        btnXh.setPadding(dp(14), dp(14), dp(14), dp(14));
        GradientDrawable btnXhBg = new GradientDrawable();
        btnXhBg.setCornerRadius(dp(16));
        btnXhBg.setColor(Color.WHITE);
        btnXh.setBackground(btnXhBg);
        btnXh.setTextColor(Color.parseColor("#2A0E6E"));
        btnXh.setTextSize(TypedValue.COMPLEX_UNIT_SP, 14.5f);
        btnXh.setTypeface(fontBnBold != null ? fontBnBold : Typeface.DEFAULT_BOLD);
        if (subjects.isEmpty()) {
            btnXh.setText("শীঘ্রই আসছে");
            btnXh.setOnClickListener(v -> Toast.makeText(ctx, "পূর্ণাঙ্গ মডেল টেস্ট শীঘ্রই যুক্ত হচ্ছে", Toast.LENGTH_SHORT).show());
        } else {
            btnXh.setText(showCustomBuilder ? "মডেল টেস্ট প্যানেল লুকাও" : "কাস্টম মডেল টেস্ট শুরু করো →");
            btnXh.setOnClickListener(v -> {
                examMode = "MOCK";
                questionCount = 25;
                durationMinutes = 25;
                showCustomBuilder = !showCustomBuilder;
                renderUI();
            });
        }
        xh.addView(btnXh);
        contentContainer.addView(xh);

        // 2. Two 1:1 .xc Quick Practice Cards
        contentContainer.addView(buildXcActionCard(
                "✓",
                "#6A1FE8",
                "অধ্যায়ভিত্তিক কুইজ",
                "একটা অধ্যায় বেছে অনুশীলন করো",
                () -> {
                    switchMode(true);
                    Toast.makeText(ctx, "আগে একটা বিষয় বেছে নাও", Toast.LENGTH_SHORT).show();
                }
        ));

        contentContainer.addView(buildXcActionCard(
                "⚡",
                "#EA8A0C",
                "দ্রুত অনুশীলন",
                "১০টি প্রশ্ন, ৫ মিনিট",
                () -> {
                    if (subjects.isEmpty()) {
                        switchMode(true);
                        Toast.makeText(ctx, "আগে একটা বিষয় বেছে নাও", Toast.LENGTH_SHORT).show();
                    } else {
                        examMode = "QUICK_PRACTICE";
                        questionCount = 10;
                        durationMinutes = 5;
                        showCustomBuilder = true;
                        renderUI();
                    }
                }
        ));

        // 3. Expandable Real Custom Mock Exam Builder (when subjects exist and opened)
        if (!subjects.isEmpty() && showCustomBuilder) {
            LinearLayout builderCard = makeWhiteBox(dp(16));
            LinearLayout.LayoutParams blp = new LinearLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
            blp.topMargin = dp(14);
            blp.bottomMargin = dp(6);
            builderCard.setLayoutParams(blp);

            LinearLayout modeRow = new LinearLayout(ctx);
            modeRow.setOrientation(LinearLayout.HORIZONTAL);
            GradientDrawable mrBg = new GradientDrawable();
            mrBg.setCornerRadius(dp(16));
            mrBg.setColor(Color.parseColor(isDarkTheme ? "#221A3D" : "#EDE9F8"));
            modeRow.setBackground(mrBg);
            modeRow.setPadding(dp(4), dp(4), dp(4), dp(4));
            LinearLayout.LayoutParams mrlp = new LinearLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT, dp(44));
            mrlp.bottomMargin = dp(14);
            modeRow.setLayoutParams(mrlp);

            modeRow.addView(buildModeSegment("মক পরীক্ষা", "MOCK".equals(examMode), () -> {
                examMode = "MOCK";
                renderUI();
            }));
            modeRow.addView(buildModeSegment("দ্রুত প্র্যাকটিস", "QUICK_PRACTICE".equals(examMode), () -> {
                examMode = "QUICK_PRACTICE";
                questionCount = 10;
                durationMinutes = 5;
                renderUI();
            }));
            builderCard.addView(modeRow);

            if (selectedExamSubjectIdx >= subjects.size()) selectedExamSubjectIdx = 0;

            TextView lblSub = new TextView(ctx);
            lblSub.setText("১. বিষয় নির্বাচন করুন");
            lblSub.setTextColor(ContextCompat.getColor(ctx, R.color.text_primary));
            lblSub.setTextSize(13f);
            lblSub.setTypeface(fontBnBold != null ? fontBnBold : Typeface.DEFAULT_BOLD);
            lblSub.setPadding(0, 0, 0, dp(8));
            builderCard.addView(lblSub);

            HorizontalScrollView hsvSub = new HorizontalScrollView(ctx);
            hsvSub.setHorizontalScrollBarEnabled(false);
            LinearLayout subRow = new LinearLayout(ctx);
            subRow.setOrientation(LinearLayout.HORIZONTAL);
            subRow.setPadding(0, 0, 0, dp(14));
            for (int i = 0; i < subjects.size(); i++) {
                final int idx = i;
                Models.QbSubjectNode s = subjects.get(i);
                SubjectVisualSpec vSpec = mapBackendNodeToVisualSpec(s, i);
                Set<String> picked = selectedChaptersBySubject.get(s.name);
                String label = vSpec.fullDisplayTitle() + (picked != null && !picked.isEmpty() ? " (" + toBn(picked.size()) + ")" : "");
                subRow.addView(buildOptionPill(label, i == selectedExamSubjectIdx, () -> {
                    selectedExamSubjectIdx = idx;
                    renderUI();
                }));
            }
            hsvSub.addView(subRow);
            builderCard.addView(hsvSub);

            Models.QbSubjectNode activeSub = subjects.get(selectedExamSubjectIdx);
            List<Models.QbChapterNode> chapters = activeSub.chapters != null ? activeSub.chapters : new ArrayList<>();
            Set<String> selectedSet = selectedChaptersBySubject.computeIfAbsent(activeSub.name, k -> new HashSet<>());

            LinearLayout chHead = new LinearLayout(ctx);
            chHead.setOrientation(LinearLayout.HORIZONTAL);
            chHead.setGravity(Gravity.CENTER_VERTICAL);
            chHead.setPadding(0, 0, 0, dp(6));

            TextView lblCh = new TextView(ctx);
            lblCh.setText("২. অধ্যায় নির্বাচন করুন (" + toBn(selectedSet.size()) + "/" + toBn(chapters.size()) + ")");
            lblCh.setTextColor(ContextCompat.getColor(ctx, R.color.text_primary));
            lblCh.setTextSize(13f);
            lblCh.setTypeface(fontBnBold != null ? fontBnBold : Typeface.DEFAULT_BOLD);
            lblCh.setLayoutParams(new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f));
            chHead.addView(lblCh);

            TextView btnAll = new TextView(ctx);
            boolean allSelected = !chapters.isEmpty() && selectedSet.size() == chapters.size();
            btnAll.setText(allSelected ? "সব বাদ দিন" : "সব সিলেক্ট");
            btnAll.setTextColor(Color.parseColor("#6A1FE8"));
            btnAll.setTextSize(12f);
            btnAll.setTypeface(fontBnBold != null ? fontBnBold : Typeface.DEFAULT_BOLD);
            btnAll.setOnClickListener(v -> {
                if (allSelected) {
                    selectedSet.clear();
                } else {
                    for (Models.QbChapterNode ch : chapters) selectedSet.add(ch.name);
                }
                renderUI();
            });
            chHead.addView(btnAll);
            builderCard.addView(chHead);

            for (Models.QbChapterNode ch : chapters) {
                CheckBox cb = new CheckBox(ctx);
                cb.setText(ch.name + " (" + toBn(ch.totalQuestions) + " প্রশ্ন)");
                cb.setTextColor(ContextCompat.getColor(ctx, R.color.text_primary));
                CompoundButtonCompat.setButtonTintList(cb, ColorStateList.valueOf(Color.parseColor("#6A1FE8")));
                cb.setTextSize(13f);
                cb.setChecked(selectedSet.contains(ch.name));
                cb.setOnCheckedChangeListener((btn, checked) -> {
                    if (checked) selectedSet.add(ch.name);
                    else selectedSet.remove(ch.name);
                });
                builderCard.addView(cb);
            }

            TextView lblType = new TextView(ctx);
            lblType.setText("৩. প্রশ্নের ধরণ");
            lblType.setTextColor(ContextCompat.getColor(ctx, R.color.text_primary));
            lblType.setTextSize(13f);
            lblType.setTypeface(fontBnBold != null ? fontBnBold : Typeface.DEFAULT_BOLD);
            lblType.setPadding(0, dp(12), 0, dp(8));
            builderCard.addView(lblType);

            LinearLayout typeRow = new LinearLayout(ctx);
            typeRow.setOrientation(LinearLayout.HORIZONTAL);
            typeRow.setPadding(0, 0, 0, dp(10));
            for (String qt : new String[]{"MCQ", "CQ", "WRITTEN"}) {
                typeRow.addView(buildOptionPill(qt, qt.equals(questionType), () -> {
                    questionType = qt;
                    renderUI();
                }));
            }
            builderCard.addView(typeRow);

            TextView lblCfg = new TextView(ctx);
            lblCfg.setText("৪. প্রশ্ন সংখ্যা ও সময়কাল");
            lblCfg.setTextColor(ContextCompat.getColor(ctx, R.color.text_primary));
            lblCfg.setTextSize(13f);
            lblCfg.setTypeface(fontBnBold != null ? fontBnBold : Typeface.DEFAULT_BOLD);
            lblCfg.setPadding(0, dp(4), 0, dp(8));
            builderCard.addView(lblCfg);

            HorizontalScrollView hsvCnt = new HorizontalScrollView(ctx);
            hsvCnt.setHorizontalScrollBarEnabled(false);
            LinearLayout cntRow = new LinearLayout(ctx);
            cntRow.setOrientation(LinearLayout.HORIZONTAL);
            cntRow.setPadding(0, 0, 0, dp(12));
            int[][] presets = new int[][]{{10, 5}, {20, 20}, {25, 25}, {30, 30}, {50, 50}};
            for (int[] p : presets) {
                final int qn = p[0];
                final int dm = p[1];
                cntRow.addView(buildOptionPill(toBn(qn) + " প্রশ্ন · " + toBn(dm) + " মি.", questionCount == qn && durationMinutes == dm, () -> {
                    questionCount = qn;
                    durationMinutes = dm;
                    renderUI();
                }));
            }
            hsvCnt.addView(cntRow);
            builderCard.addView(hsvCnt);

            TextView btnStartCustom = makePurpleCta(startingCustomExam ? "পরীক্ষা তৈরি হচ্ছে..." : "পরীক্ষা শুরু করুন");
            btnStartCustom.setEnabled(!startingCustomExam);
            LinearLayout.LayoutParams btnLp = new LinearLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT, dp(50));
            btnLp.topMargin = dp(6);
            btnStartCustom.setLayoutParams(btnLp);
            btnStartCustom.setOnClickListener(v -> startCustomExam());
            builderCard.addView(btnStartCustom);

            contentContainer.addView(builderCard);
        }

        // 4. Published Live Model Tests (if any exist on backend)
        List<Models.QbModelTestItem> modelTests = (qbData != null && qbData.modelTests != null)
                ? qbData.modelTests
                : new ArrayList<>();
        if (!modelTests.isEmpty()) {
            LinearLayout bx = makeGroupedListCard();
            LinearLayout.LayoutParams mLp = new LinearLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
            mLp.topMargin = dp(14);
            bx.setLayoutParams(mLp);
            for (int i = 0; i < modelTests.size(); i++) {
                final Models.QbModelTestItem mt = modelTests.get(i);
                String sub = toBn(mt.durationMinutes) + " মি. · " + toBn(mt.questionCount) + " প্রশ্ন"
                        + (mt.isLive ? " · LIVE" : "");
                bx.addView(buildSubjectLiRow(
                        R.drawable.ic_exams,
                        mt.title != null ? mt.title : "Model Test",
                        sub,
                        i > 0,
                        () -> {
                            Intent intent = new Intent(ctx, TakeExamActivity.class);
                            intent.putExtra("examId", mt.id);
                            intent.putExtra("examTitle", mt.title);
                            startActivity(intent);
                        }
                ));
            }
            contentContainer.addView(bx);
        }
    }

    private View buildXcActionCard(String iconGlyph, String hexColor, String title, String subtitle, Runnable onTap) {
        Context ctx = requireContext();
        LinearLayout xc = new LinearLayout(ctx);
        xc.setOrientation(LinearLayout.HORIZONTAL);
        xc.setGravity(Gravity.CENTER_VERTICAL);
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        lp.topMargin = dp(12);
        xc.setLayoutParams(lp);
        xc.setPadding(dp(16), dp(16), dp(16), dp(16));

        GradientDrawable bg = new GradientDrawable();
        bg.setCornerRadius(dp(22));
        bg.setColor(Color.parseColor(isDarkTheme ? "#1A1430" : "#FFFFFF"));
        bg.setStroke(dp(1), Color.parseColor(isDarkTheme ? "#2C2450" : "#EBE5FA"));
        xc.setBackground(bg);
        xc.setElevation(dp(3));

        TextView badge = new TextView(ctx);
        LinearLayout.LayoutParams bLp = new LinearLayout.LayoutParams(dp(52), dp(52));
        bLp.setMarginEnd(dp(14));
        badge.setLayoutParams(bLp);
        badge.setGravity(Gravity.CENTER);
        badge.setText(iconGlyph);
        badge.setTextColor(Color.WHITE);
        badge.setTextSize(TypedValue.COMPLEX_UNIT_SP, 22f);
        badge.setTypeface(fontExtraBold != null ? fontExtraBold : Typeface.DEFAULT_BOLD);
        GradientDrawable bBg = new GradientDrawable();
        bBg.setCornerRadius(dp(18));
        bBg.setColor(Color.parseColor(hexColor));
        badge.setBackground(bBg);
        xc.addView(badge);

        LinearLayout copy = new LinearLayout(ctx);
        copy.setOrientation(LinearLayout.VERTICAL);
        copy.setLayoutParams(new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f));

        TextView tvT = new TextView(ctx);
        tvT.setText(title);
        tvT.setTextColor(ContextCompat.getColor(ctx, R.color.text_primary));
        tvT.setTextSize(TypedValue.COMPLEX_UNIT_SP, 15.5f);
        tvT.setTypeface(fontBnBold != null ? fontBnBold : Typeface.DEFAULT_BOLD);
        copy.addView(tvT);

        TextView tvS = new TextView(ctx);
        tvS.setText(subtitle);
        tvS.setTextColor(ContextCompat.getColor(ctx, R.color.text_muted));
        tvS.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12f);
        tvS.setTypeface(fontBnMedium != null ? fontBnMedium : Typeface.DEFAULT);
        copy.addView(tvS);

        xc.addView(copy);

        TextView chev = new TextView(ctx);
        chev.setText("›");
        chev.setTextColor(Color.parseColor(isDarkTheme ? "#C4B5FD" : "#6A1FE8"));
        chev.setTextSize(TypedValue.COMPLEX_UNIT_SP, 22f);
        chev.setTypeface(fontBold != null ? fontBold : Typeface.DEFAULT_BOLD);
        xc.addView(chev);

        xc.setOnClickListener(v -> onTap.run());
        return xc;
    }

    private LinearLayout buildThSubHeader(String title, Runnable onBack) {
        int primaryText = ContextCompat.getColor(requireContext(), R.color.text_primary);
        int surface = Color.parseColor(isDarkTheme ? "#1A1430" : "#FFFFFF");
        int stroke = Color.parseColor(isDarkTheme ? "#2C2450" : "#ECE7F8");

        LinearLayout th = new LinearLayout(requireContext());
        th.setOrientation(LinearLayout.HORIZONTAL);
        th.setGravity(Gravity.CENTER_VERTICAL);
        th.setPadding(0, 0, 0, dp(16));

        ImageButton btnBack = new ImageButton(requireContext());
        btnBack.setLayoutParams(new LinearLayout.LayoutParams(dp(44), dp(44)));
        GradientDrawable bBg = new GradientDrawable();
        bBg.setCornerRadius(dp(15));
        bBg.setColor(surface);
        bBg.setStroke(dp(1), stroke);
        btnBack.setBackground(bBg);
        btnBack.setElevation(dp(2));
        btnBack.setPadding(dp(11), dp(11), dp(11), dp(11));
        btnBack.setImageResource(R.drawable.ic_back);
        btnBack.setColorFilter(primaryText);
        btnBack.setOnClickListener(v -> onBack.run());
        th.addView(btnBack);

        TextView tvT = new TextView(requireContext());
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f);
        lp.setMarginStart(dp(14));
        tvT.setLayoutParams(lp);
        tvT.setText(title);
        tvT.setTextColor(primaryText);
        tvT.setTextSize(19f);
        tvT.setTypeface(fontBnBold != null ? fontBnBold : Typeface.DEFAULT_BOLD);
        th.addView(tvT);

        return th;
    }

    private LinearLayout makeWhiteBox(int padPx) {
        LinearLayout card = new LinearLayout(requireContext());
        card.setOrientation(LinearLayout.VERTICAL);
        card.setPadding(padPx, padPx, padPx, padPx);
        GradientDrawable bg = new GradientDrawable();
        bg.setCornerRadius(dp(22));
        bg.setColor(Color.parseColor(isDarkTheme ? "#1A1430" : "#FFFFFF"));
        bg.setStroke(dp(1), Color.parseColor(isDarkTheme ? "#2C2450" : "#ECE7F8"));
        card.setBackground(bg);
        card.setElevation(dp(3));
        return card;
    }

    private LinearLayout makeGroupedListCard() {
        LinearLayout card = new LinearLayout(requireContext());
        card.setOrientation(LinearLayout.VERTICAL);
        GradientDrawable bg = new GradientDrawable();
        bg.setCornerRadius(dp(22));
        bg.setColor(Color.parseColor(isDarkTheme ? "#1A1430" : "#FFFFFF"));
        bg.setStroke(dp(1), Color.parseColor(isDarkTheme ? "#2C2450" : "#ECE7F8"));
        card.setBackground(bg);
        card.setElevation(dp(3));
        return card;
    }

    private View buildSubjectLiRow(int iconRes, String title, String subtitle, boolean topDivider, Runnable onClick) {
        LinearLayout wrap = new LinearLayout(requireContext());
        wrap.setOrientation(LinearLayout.VERTICAL);

        if (topDivider) {
            View div = new View(requireContext());
            div.setLayoutParams(new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, dp(1)));
            div.setBackgroundColor(Color.parseColor(isDarkTheme ? "#2C2450" : "#F0ECF9"));
            wrap.addView(div);
        }

        LinearLayout li = new LinearLayout(requireContext());
        li.setOrientation(LinearLayout.HORIZONTAL);
        li.setGravity(Gravity.CENTER_VERTICAL);
        li.setPadding(dp(14), dp(13), dp(14), dp(13));

        FrameLayout iconBox = new FrameLayout(requireContext());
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

        ImageView iv = new ImageView(requireContext());
        iv.setLayoutParams(new FrameLayout.LayoutParams(dp(20), dp(20), Gravity.CENTER));
        iv.setImageResource(iconRes);
        iv.setColorFilter(Color.parseColor(isDarkTheme ? "#C4B5FD" : "#5B16D0"));
        iconBox.addView(iv);
        li.addView(iconBox);

        LinearLayout col = new LinearLayout(requireContext());
        col.setOrientation(LinearLayout.VERTICAL);
        col.setLayoutParams(new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f));

        TextView tvT = new TextView(requireContext());
        tvT.setText(title);
        tvT.setTextColor(ContextCompat.getColor(requireContext(), R.color.text_primary));
        tvT.setTextSize(14f);
        tvT.setTypeface(fontBnBold != null ? fontBnBold : Typeface.DEFAULT_BOLD);
        col.addView(tvT);

        if (subtitle != null && !subtitle.isEmpty()) {
            TextView tvS = new TextView(requireContext());
            tvS.setText(subtitle);
            tvS.setTextColor(ContextCompat.getColor(requireContext(), R.color.text_muted));
            tvS.setTextSize(11.5f);
            tvS.setPadding(0, dp(2), 0, 0);
            col.addView(tvS);
        }
        li.addView(col);

        TextView chev = new TextView(requireContext());
        chev.setText("›");
        chev.setTextColor(Color.parseColor("#B0A9C6"));
        chev.setTextSize(22f);
        chev.setPadding(dp(8), 0, dp(2), 0);
        li.addView(chev);

        li.setOnClickListener(v -> onClick.run());
        wrap.addView(li);
        return wrap;
    }

    private TextView makePurpleCta(String label) {
        TextView btn = new TextView(requireContext());
        btn.setGravity(Gravity.CENTER);
        btn.setText(label);
        btn.setTextColor(Color.WHITE);
        btn.setTextSize(15.5f);
        btn.setTypeface(fontBnBold != null ? fontBnBold : Typeface.DEFAULT_BOLD);
        GradientDrawable bg = new GradientDrawable(
                GradientDrawable.Orientation.TL_BR,
                new int[]{Color.parseColor("#8B46F6"), Color.parseColor("#4C1BB8")}
        );
        bg.setCornerRadius(dp(17));
        btn.setBackground(bg);
        return btn;
    }

    private View buildModeSegment(String label, boolean active, Runnable onClick) {
        TextView tv = new TextView(requireContext());
        tv.setText(label);
        tv.setGravity(Gravity.CENTER);
        tv.setTextSize(13f);
        tv.setTypeface(fontBnBold != null ? fontBnBold : Typeface.DEFAULT_BOLD);
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.MATCH_PARENT, 1f);
        tv.setLayoutParams(lp);
        if (active) {
            GradientDrawable bg = new GradientDrawable();
            bg.setColor(Color.parseColor(isDarkTheme ? "#1A1430" : "#FFFFFF"));
            bg.setCornerRadius(dp(12));
            tv.setBackground(bg);
            tv.setTextColor(Color.parseColor(isDarkTheme ? "#DDD6FE" : "#5B16D0"));
        } else {
            tv.setTextColor(ContextCompat.getColor(requireContext(), R.color.text_muted));
        }
        tv.setOnClickListener(v -> onClick.run());
        return tv;
    }

    private void startCustomExam() {
        List<Map<String, Object>> selections = new ArrayList<>();
        for (Map.Entry<String, Set<String>> e : selectedChaptersBySubject.entrySet()) {
            if (e.getValue() != null && !e.getValue().isEmpty()) {
                Map<String, Object> item = new HashMap<>();
                item.put("subject", e.getKey());
                item.put("chapters", new ArrayList<>(e.getValue()));
                selections.add(item);
            }
        }

        if (selections.isEmpty()) {
            Toast.makeText(requireContext(), "অন্তত একটি অধ্যায় নির্বাচন করুন", Toast.LENGTH_SHORT).show();
            return;
        }

        startingCustomExam = true;
        renderUI();

        Map<String, Object> body = new HashMap<>();
        body.put("mode", examMode);
        body.put("selections", selections);
        body.put("questionType", questionType);
        body.put("questionCount", questionCount);
        body.put("durationMinutes", durationMinutes);
        body.put("onlyWrong", false);

        ApiClient.post("/exams/custom-attempt", body, Models.CustomExamStartResponse.class,
                new ApiClient.Callback<Models.CustomExamStartResponse>() {
                    @Override
                    public void onSuccess(Models.CustomExamStartResponse data) {
                        if (!isAdded()) return;
                        startingCustomExam = false;
                        renderUI();
                        if (data != null && data.attemptId != null && !data.attemptId.isEmpty()) {
                            Intent i = new Intent(requireContext(), TakeExamActivity.class);
                            i.putExtra("attemptId", data.attemptId);
                            i.putExtra("examTitle", "মক পরীক্ষা (" + toBn(questionCount) + " প্রশ্ন)");
                            startActivity(i);
                        } else {
                            Toast.makeText(requireContext(), "পরীক্ষা শুরু করা যায়নি।", Toast.LENGTH_SHORT).show();
                        }
                    }

                    @Override
                    public void onError(String message, int statusCode) {
                        if (!isAdded()) return;
                        startingCustomExam = false;
                        renderUI();
                        Toast.makeText(requireContext(), message, Toast.LENGTH_LONG).show();
                    }
                });
    }

    private View buildOptionPill(String label, boolean active, Runnable onClick) {
        TextView tv = new TextView(requireContext());
        tv.setText(label);
        tv.setTextSize(12.5f);
        tv.setTypeface(fontBnBold != null ? fontBnBold : Typeface.DEFAULT_BOLD);
        tv.setPadding(dp(15), dp(9), dp(15), dp(9));
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        lp.setMarginEnd(dp(8));
        tv.setLayoutParams(lp);
        GradientDrawable bg = new GradientDrawable();
        bg.setCornerRadius(dp(30));
        if (active) {
            bg.setColor(Color.parseColor("#6A1FE8"));
            tv.setTextColor(Color.WHITE);
        } else {
            bg.setColor(Color.parseColor(isDarkTheme ? "#1A1430" : "#FFFFFF"));
            bg.setStroke(Math.max(1, dp(1.5f)), Color.parseColor(isDarkTheme ? "#342A59" : "#E4DEF4"));
            tv.setTextColor(ContextCompat.getColor(requireContext(), R.color.text_secondary));
        }
        tv.setBackground(bg);
        tv.setOnClickListener(v -> onClick.run());
        return tv;
    }

    private void addEmptyText(String msg) {
        TextView tv = new TextView(requireContext());
        tv.setText(msg);
        tv.setTextColor(ContextCompat.getColor(requireContext(), R.color.text_muted));
        tv.setTextSize(14f);
        tv.setGravity(Gravity.CENTER);
        tv.setPadding(dp(16), dp(36), dp(16), dp(36));
        contentContainer.addView(tv);
    }
}
