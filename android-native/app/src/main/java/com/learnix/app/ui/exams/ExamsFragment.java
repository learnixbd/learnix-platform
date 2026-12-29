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
import android.widget.Button;
import android.widget.CheckBox;
import android.widget.EditText;
import android.widget.FrameLayout;
import android.widget.HorizontalScrollView;
import android.widget.ImageButton;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.ProgressBar;
import android.widget.TextView;
import android.widget.Toast;

import androidx.annotation.NonNull;
import androidx.annotation.Nullable;
import androidx.core.content.ContextCompat;
import androidx.core.content.res.ResourcesCompat;
import androidx.core.widget.CompoundButtonCompat;
import androidx.fragment.app.Fragment;
import androidx.swiperefreshlayout.widget.SwipeRefreshLayout;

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
 * 1:1 Pixel-Exact `#ex`, `#subject`, and `#quiz` implementation matching `Learnix home redesign.html`,
 * wired to live `/exams/question-bank`, `QuestionBankStudyActivity`, `/exams/custom-attempt`, and `TakeExamActivity`.
 */
public class ExamsFragment extends Fragment {
    private static final String[] BN_DIGITS = {"০", "১", "২", "৩", "৪", "৫", "৬", "৭", "৮", "৯"};
    private static final String[][][] QUICK_QUIZ_BANK = new String[][][]{
            {{"বলের SI একক কোনটি?"}, {"জুল", "নিউটন", "ওয়াট"}, {"1"}},
            {{"ত্বরণের একক কোনটি?"}, {"m/s²", "m/s", "kg"}, {"0"}},
            {{"শব্দ কোন মাধ্যমে চলতে পারে না?"}, {"পানি", "লোহা", "শূন্যস্থান"}, {"2"}}
    };

    private boolean isDarkTheme = false;
    private Typeface fontBold;
    private Typeface fontExtraBold;
    private Typeface fontBnBold;

    private SwipeRefreshLayout swipeRefresh;
    private ProgressBar progressBar;
    private TextView tvEmpty;
    private View examsTopBar;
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
    private String selectedQbFormat = null;
    private boolean inSampleQuizMode = false;
    private int quizIndex = 0;
    private int quizScore = 0;
    private boolean quizOptionLocked = false;

    // Exam Builder state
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
        fontBnBold = ResourcesCompat.getFont(ctx, R.font.hind_siliguri_bold);

        examsTopBar = view.findViewById(R.id.examsTopBar);
        UiInsets.applyTopInset(examsTopBar);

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

        styleCurvedPurpleHeader(view);

        tabQuestionBank.setOnClickListener(v -> {
            selectedQbSubjectName = null;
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

    private void styleCurvedPurpleHeader(View root) {
        // .eh { background: linear-gradient(135deg,#7c3aed,#24095e); border-radius: 0 0 32px 32px }
        GradientDrawable ehBg = new GradientDrawable(
                GradientDrawable.Orientation.TL_BR,
                new int[]{Color.parseColor("#7C3AED"), Color.parseColor("#24095E")}
        );
        float r32 = dp(32);
        ehBg.setCornerRadii(new float[]{0f, 0f, 0f, 0f, r32, r32, r32, r32});
        examsTopBar.setBackground(ehBg);

        GradientDrawable pillBg = new GradientDrawable();
        pillBg.setCornerRadius(dp(20));
        pillBg.setColor(Color.parseColor("#26FFFFFF"));
        tvClassBadge.setBackground(pillBg);

        int[] statIds = {R.id.esBoxSolved, R.id.esBoxStreak, R.id.esBoxPoints};
        for (int id : statIds) {
            View box = root.findViewById(id);
            if (box != null) {
                GradientDrawable esBg = new GradientDrawable();
                esBg.setCornerRadius(dp(16));
                esBg.setColor(Color.parseColor("#1CFFFFFF"));
                box.setBackground(esBg);
            }
        }

        GradientDrawable tbBg = new GradientDrawable();
        tbBg.setCornerRadius(dp(18));
        tbBg.setColor(Color.parseColor(isDarkTheme ? "#221A3D" : "#EDE8FA"));
        examsSegmentedBar.setBackground(tbBg);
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
        int inactiveText = Color.parseColor(isDarkTheme ? "#A59EC2" : "#5B5578");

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

    private void syncHeaderStats() {
        if (qbData != null && qbData.classification != null) {
            String cls = qbData.classification.className != null ? qbData.classification.className : "Class 10";
            String grp = qbData.classification.groupName != null ? qbData.classification.groupName : "Science";
            String bch = qbData.classification.batchName != null ? qbData.classification.batchName : "SSC 27";
            tvClassBadge.setText(cls + " · " + grp + " · " + bch);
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
                        if (qbData == null) {
                            tvEmpty.setText(message);
                            tvEmpty.setVisibility(View.VISIBLE);
                        }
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

        boolean inSubDrilldown = isQuestionBankMode && (selectedQbSubjectName != null || inSampleQuizMode);
        examsTopBar.setVisibility(inSubDrilldown ? View.GONE : View.VISIBLE);
        examsSegmentedBar.setVisibility(inSubDrilldown ? View.GONE : View.VISIBLE);

        contentContainer.removeAllViews();
        tvEmpty.setVisibility(View.GONE);

        if (!ApiClient.isLoggedIn()) {
            renderLoginGate();
            return;
        }
        if (qbData == null) {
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

    private void renderQuestionBankHub() {
        List<Models.QbSubjectNode> subjects = qbData.subjects != null ? qbData.subjects : new ArrayList<>();

        if (inSampleQuizMode) {
            renderSampleQuizView();
            return;
        }

        if (selectedQbSubjectName != null) {
            Models.QbSubjectNode target = null;
            for (Models.QbSubjectNode s : subjects) {
                if (selectedQbSubjectName.equals(s.name)) {
                    target = s;
                    break;
                }
            }
            if (target != null) {
                if (selectedQbFormat == null) {
                    renderSubjectDetailHub(target);
                } else {
                    renderSubjectExamsList(target);
                }
                return;
            }
            selectedQbSubjectName = null;
            selectedQbFormat = null;
        }

        // 1:1 #q Search Box (50dp height, 1.5dp #E4DEF4 border, 16dp radius, white bg)
        EditText etSearch = new EditText(requireContext());
        etSearch.setHint("বিষয় খুঁজুন...");
        etSearch.setText(searchQuery);
        etSearch.setSelection(searchQuery.length());
        etSearch.setTextColor(ContextCompat.getColor(requireContext(), R.color.text_primary));
        etSearch.setHintTextColor(ContextCompat.getColor(requireContext(), R.color.text_muted));
        etSearch.setTextSize(15f);
        etSearch.setSingleLine(true);
        etSearch.setPadding(dp(16), 0, dp(16), 0);
        GradientDrawable qBg = new GradientDrawable();
        qBg.setCornerRadius(dp(16));
        qBg.setColor(Color.parseColor(isDarkTheme ? "#1A1430" : "#FFFFFF"));
        qBg.setStroke(Math.max(1, dp(1.5f)), Color.parseColor(isDarkTheme ? "#342A59" : "#E4DEF4"));
        etSearch.setBackground(qBg);
        etSearch.setLayoutParams(new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, dp(50)));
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
        tvH2.setTextSize(18f);
        tvH2.setTypeface(fontBnBold != null ? fontBnBold : Typeface.DEFAULT_BOLD);
        headRow.addView(tvH2);

        final TextView tvSmallCount = new TextView(requireContext());
        tvSmallCount.setTextColor(Color.parseColor(isDarkTheme ? "#A770FF" : "#6A1FE8"));
        tvSmallCount.setTextSize(13f);
        tvSmallCount.setTypeface(fontBnBold != null ? fontBnBold : Typeface.DEFAULT_BOLD);
        headRow.addView(tvSmallCount);
        contentContainer.addView(headRow);

        subjectsGridHost = new LinearLayout(requireContext());
        subjectsGridHost.setOrientation(LinearLayout.VERTICAL);
        contentContainer.addView(subjectsGridHost);

        populateSubjectsGrid(subjects, tvSmallCount);

        etSearch.addTextChangedListener(new TextWatcher() {
            @Override public void beforeTextChanged(CharSequence s, int start, int count, int after) {}
            @Override public void onTextChanged(CharSequence s, int start, int before, int count) {}
            @Override public void afterTextChanged(Editable s) {
                searchQuery = s != null ? s.toString() : "";
                populateSubjectsGrid(subjects, tvSmallCount);
            }
        });
    }

    private void populateSubjectsGrid(List<Models.QbSubjectNode> subjects, TextView tvSmallCount) {
        if (subjectsGridHost == null || !isAdded()) return;
        subjectsGridHost.removeAllViews();

        String q = searchQuery.trim().toLowerCase(Locale.ROOT);
        List<Models.QbSubjectNode> filtered = new ArrayList<>();
        for (Models.QbSubjectNode s : subjects) {
            if (q.isEmpty() || (s.name != null && s.name.toLowerCase(Locale.ROOT).contains(q))) {
                filtered.add(s);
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

        // 1:1 2-Column Grid .gr of .sb White Rounded-22dp Subject Cards with 46dp Colored Icon Badges
        for (int i = 0; i < filtered.size(); i += 2) {
            LinearLayout row = new LinearLayout(requireContext());
            row.setOrientation(LinearLayout.HORIZONTAL);
            LinearLayout.LayoutParams rlp = new LinearLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
            rlp.bottomMargin = dp(12);
            row.setLayoutParams(rlp);

            row.addView(buildSubjectCard(filtered.get(i), i, true));
            if (i + 1 < filtered.size()) {
                row.addView(buildSubjectCard(filtered.get(i + 1), i + 1, false));
            } else {
                View spacer = new View(requireContext());
                spacer.setLayoutParams(new LinearLayout.LayoutParams(0, 1, 1f));
                row.addView(spacer);
            }
            subjectsGridHost.addView(row);
        }
    }

    private View buildSubjectCard(Models.QbSubjectNode sub, int index, boolean hasEndMargin) {
        int[] badgeGrad = getSubjectBadgeColors(sub.name, index);

        LinearLayout sb = new LinearLayout(requireContext());
        sb.setOrientation(LinearLayout.VERTICAL);
        sb.setPadding(dp(14), dp(14), dp(14), dp(14));
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f);
        if (hasEndMargin) lp.setMarginEnd(dp(12));
        sb.setLayoutParams(lp);

        GradientDrawable cardBg = new GradientDrawable();
        cardBg.setCornerRadius(dp(22));
        cardBg.setColor(Color.parseColor(isDarkTheme ? "#1A1430" : "#FFFFFF"));
        cardBg.setStroke(dp(1), Color.parseColor(isDarkTheme ? "#2E2452" : "#ECE7F8"));
        sb.setBackground(cardBg);
        sb.setElevation(dp(3));

        // .sb i { width: 46px; height: 46px; border-radius: 15px; font-weight: 800; font-size: 17px; color: #fff }
        TextView badge = new TextView(requireContext());
        badge.setLayoutParams(new LinearLayout.LayoutParams(dp(46), dp(46)));
        badge.setGravity(Gravity.CENTER);
        badge.setText(getSubjectGlyph(sub.name));
        badge.setTextColor(Color.WHITE);
        badge.setTextSize(TypedValue.COMPLEX_UNIT_SP, 16.5f);
        badge.setTypeface(fontExtraBold != null ? fontExtraBold : Typeface.DEFAULT_BOLD);
        GradientDrawable badgeBg = new GradientDrawable(GradientDrawable.Orientation.TL_BR, badgeGrad);
        badgeBg.setCornerRadius(dp(15));
        badge.setBackground(badgeBg);
        badge.setElevation(dp(2));
        sb.addView(badge);

        // .sb b { font-size: 14px; line-height: 1.35 }
        TextView title = new TextView(requireContext());
        LinearLayout.LayoutParams tLp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        tLp.topMargin = dp(10);
        title.setLayoutParams(tLp);
        title.setText(sub.name != null ? sub.name : "");
        title.setTextColor(ContextCompat.getColor(requireContext(), R.color.text_primary));
        title.setTextSize(TypedValue.COMPLEX_UNIT_SP, 14f);
        title.setTypeface(fontBold != null ? fontBold : Typeface.DEFAULT_BOLD);
        title.setMaxLines(2);
        title.setMinLines(2);
        title.setEllipsize(TextUtils.TruncateAt.END);
        sb.addView(title);

        // .sb small { font-size: 11px; color: #756f8c }
        int chapterCount = sub.chapters != null ? sub.chapters.size() : 0;
        TextView meta = new TextView(requireContext());
        LinearLayout.LayoutParams mLp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        mLp.topMargin = dp(6);
        meta.setLayoutParams(mLp);
        meta.setText(toBn(sub.totalQuestions) + " প্রশ্ন · " + toBn(chapterCount) + " অধ্যায়");
        meta.setTextColor(ContextCompat.getColor(requireContext(), R.color.text_muted));
        meta.setTextSize(TypedValue.COMPLEX_UNIT_SP, 11.5f);
        sb.addView(meta);

        sb.setOnClickListener(v -> {
            selectedQbSubjectName = sub.name;
            selectedQbFormat = null;
            renderUI();
        });
        return sb;
    }

    // 1:1 #subject Drilldown View (.th + .bx .li rows wired to Sample Quiz + real QuestionBankStudyActivity sets + Custom Mock Exam)
    private void renderSubjectDetailHub(Models.QbSubjectNode sub) {
        LinearLayout topWrap = new LinearLayout(requireContext());
        topWrap.setOrientation(LinearLayout.VERTICAL);
        UiInsets.applyTopInset(topWrap);

        topWrap.addView(buildThSubHeader(sub.name != null ? sub.name : "বিষয়", () -> {
            selectedQbSubjectName = null;
            selectedQbFormat = null;
            renderUI();
        }));
        contentContainer.addView(topWrap);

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
            selectedQbFormat = null;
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

    // 1:1 #quiz Interactive Sample Quiz matching redesign_stripped.html lines 178 & 235-239
    private void renderSampleQuizView() {
        LinearLayout topWrap = new LinearLayout(requireContext());
        topWrap.setOrientation(LinearLayout.VERTICAL);
        UiInsets.applyTopInset(topWrap);

        String subjLabel = selectedQbSubjectName != null ? selectedQbSubjectName : "পদার্থবিজ্ঞান";
        topWrap.addView(buildThSubHeader("নমুনা কুইজ · " + subjLabel, () -> {
            inSampleQuizMode = false;
            renderUI();
        }));
        contentContainer.addView(topWrap);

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

    private void renderSubjectExamsList(Models.QbSubjectNode sub) {
        LinearLayout topWrap = new LinearLayout(requireContext());
        topWrap.setOrientation(LinearLayout.VERTICAL);
        UiInsets.applyTopInset(topWrap);

        topWrap.addView(buildThSubHeader(sub.name != null ? sub.name : "প্রশ্নসেট", () -> {
            selectedQbFormat = null;
            renderUI();
        }));
        contentContainer.addView(topWrap);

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
        List<Models.QbSubjectNode> subjects = qbData.subjects != null ? qbData.subjects : new ArrayList<>();

        LinearLayout builderCard = makeWhiteBox(dp(16));
        LinearLayout.LayoutParams blp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        blp.bottomMargin = dp(18);
        builderCard.setLayoutParams(blp);

        LinearLayout modeRow = new LinearLayout(requireContext());
        modeRow.setOrientation(LinearLayout.HORIZONTAL);
        GradientDrawable mrBg = new GradientDrawable();
        mrBg.setCornerRadius(dp(16));
        mrBg.setColor(Color.parseColor(isDarkTheme ? "#221A3D" : "#EDE8FA"));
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
            renderUI();
        }));
        builderCard.addView(modeRow);

        if (!subjects.isEmpty()) {
            if (selectedExamSubjectIdx >= subjects.size()) selectedExamSubjectIdx = 0;

            TextView lblSub = new TextView(requireContext());
            lblSub.setText("১. বিষয় নির্বাচন করুন");
            lblSub.setTextColor(ContextCompat.getColor(requireContext(), R.color.text_primary));
            lblSub.setTextSize(13f);
            lblSub.setTypeface(fontBnBold != null ? fontBnBold : Typeface.DEFAULT_BOLD);
            lblSub.setPadding(0, 0, 0, dp(8));
            builderCard.addView(lblSub);

            HorizontalScrollView hsvSub = new HorizontalScrollView(requireContext());
            hsvSub.setHorizontalScrollBarEnabled(false);
            LinearLayout subRow = new LinearLayout(requireContext());
            subRow.setOrientation(LinearLayout.HORIZONTAL);
            subRow.setPadding(0, 0, 0, dp(14));
            for (int i = 0; i < subjects.size(); i++) {
                final int idx = i;
                Models.QbSubjectNode s = subjects.get(i);
                Set<String> picked = selectedChaptersBySubject.get(s.name);
                String label = s.name + (picked != null && !picked.isEmpty() ? " (" + toBn(picked.size()) + ")" : "");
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

            LinearLayout chHead = new LinearLayout(requireContext());
            chHead.setOrientation(LinearLayout.HORIZONTAL);
            chHead.setGravity(Gravity.CENTER_VERTICAL);
            chHead.setPadding(0, 0, 0, dp(6));

            TextView lblCh = new TextView(requireContext());
            lblCh.setText("২. অধ্যায় নির্বাচন করুন (" + toBn(selectedSet.size()) + "/" + toBn(chapters.size()) + ")");
            lblCh.setTextColor(ContextCompat.getColor(requireContext(), R.color.text_primary));
            lblCh.setTextSize(13f);
            lblCh.setTypeface(fontBnBold != null ? fontBnBold : Typeface.DEFAULT_BOLD);
            lblCh.setLayoutParams(new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f));
            chHead.addView(lblCh);

            TextView btnAll = new TextView(requireContext());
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
                CheckBox cb = new CheckBox(requireContext());
                cb.setText(ch.name + " (" + toBn(ch.totalQuestions) + " প্রশ্ন)");
                cb.setTextColor(ContextCompat.getColor(requireContext(), R.color.text_primary));
                CompoundButtonCompat.setButtonTintList(cb, ColorStateList.valueOf(Color.parseColor("#6A1FE8")));
                cb.setTextSize(13f);
                cb.setChecked(selectedSet.contains(ch.name));
                cb.setOnCheckedChangeListener((btn, checked) -> {
                    if (checked) selectedSet.add(ch.name);
                    else selectedSet.remove(ch.name);
                });
                builderCard.addView(cb);
            }

            TextView lblType = new TextView(requireContext());
            lblType.setText("৩. প্রশ্নের ধরণ");
            lblType.setTextColor(ContextCompat.getColor(requireContext(), R.color.text_primary));
            lblType.setTextSize(13f);
            lblType.setTypeface(fontBnBold != null ? fontBnBold : Typeface.DEFAULT_BOLD);
            lblType.setPadding(0, dp(12), 0, dp(8));
            builderCard.addView(lblType);

            LinearLayout typeRow = new LinearLayout(requireContext());
            typeRow.setOrientation(LinearLayout.HORIZONTAL);
            typeRow.setPadding(0, 0, 0, dp(10));
            for (String qt : new String[]{"MCQ", "CQ", "WRITTEN"}) {
                typeRow.addView(buildOptionPill(qt, qt.equals(questionType), () -> {
                    questionType = qt;
                    renderUI();
                }));
            }
            builderCard.addView(typeRow);

            TextView lblCfg = new TextView(requireContext());
            lblCfg.setText("৪. প্রশ্ন সংখ্যা ও সময়কাল");
            lblCfg.setTextColor(ContextCompat.getColor(requireContext(), R.color.text_primary));
            lblCfg.setTextSize(13f);
            lblCfg.setTypeface(fontBnBold != null ? fontBnBold : Typeface.DEFAULT_BOLD);
            lblCfg.setPadding(0, dp(4), 0, dp(8));
            builderCard.addView(lblCfg);

            HorizontalScrollView hsvCnt = new HorizontalScrollView(requireContext());
            hsvCnt.setHorizontalScrollBarEnabled(false);
            LinearLayout cntRow = new LinearLayout(requireContext());
            cntRow.setOrientation(LinearLayout.HORIZONTAL);
            cntRow.setPadding(0, 0, 0, dp(12));
            int[] presets = new int[]{10, 20, 25, 30, 50};
            for (int p : presets) {
                cntRow.addView(buildOptionPill(toBn(p) + " প্রশ্ন · " + toBn(p) + " মি.", questionCount == p, () -> {
                    questionCount = p;
                    durationMinutes = p;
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
        }

        contentContainer.addView(builderCard);

        List<Models.QbModelTestItem> modelTests = qbData.modelTests != null ? qbData.modelTests : new ArrayList<>();
        if (modelTests.isEmpty()) {
            addEmptyText("পরীক্ষার তালিকা এখানে দেখা যাবে");
        } else {
            LinearLayout bx = makeGroupedListCard();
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
                            Intent intent = new Intent(requireContext(), TakeExamActivity.class);
                            intent.putExtra("examId", mt.id);
                            intent.putExtra("examTitle", mt.title);
                            startActivity(intent);
                        }
                ));
            }
            contentContainer.addView(bx);
        }
    }

    private LinearLayout buildThSubHeader(String title, Runnable onBack) {
        int primaryText = ContextCompat.getColor(requireContext(), R.color.text_primary);
        int surface = Color.parseColor(isDarkTheme ? "#1A1430" : "#FFFFFF");
        int stroke = Color.parseColor(isDarkTheme ? "#2E2452" : "#ECE7F8");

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
        bg.setStroke(dp(1), Color.parseColor(isDarkTheme ? "#2E2452" : "#ECE7F8"));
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
        bg.setStroke(dp(1), Color.parseColor(isDarkTheme ? "#2E2452" : "#ECE7F8"));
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
            div.setBackgroundColor(Color.parseColor(isDarkTheme ? "#261E45" : "#F0ECF9"));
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

    private int[] getSubjectBadgeColors(String name, int index) {
        String n = name != null ? name.toLowerCase(Locale.ROOT) : "";
        if (n.contains("religion") || n.contains("ধর্ম") || n.contains("ইসলাম")) return new int[]{Color.parseColor("#4F46E5"), Color.parseColor("#312E81")};
        if (n.contains("global") || n.contains("bgs") || n.contains("বাংলাদেশ")) return new int[]{Color.parseColor("#059669"), Color.parseColor("#064E3B")};
        if (n.contains("ict") || n.contains("আইসিটি") || n.contains("তথ্য")) return new int[]{Color.parseColor("#0284C7"), Color.parseColor("#075985")};
        if (n.contains("biology") || n.contains("জীববিজ্ঞান")) return new int[]{Color.parseColor("#9333EA"), Color.parseColor("#581C87")};
        if (n.contains("chemistry") || n.contains("রসায়ন") || n.contains("রসায়ন")) return new int[]{Color.parseColor("#A21CAF"), Color.parseColor("#701A75")};
        if (n.contains("physics") || n.contains("পদার্থ")) return new int[]{Color.parseColor("#2563EB"), Color.parseColor("#1E3A8A")};
        if (n.contains("higher math") || n.contains("উচ্চতর গণিত")) return new int[]{Color.parseColor("#6D28D9"), Color.parseColor("#4C1D95")};
        if (n.contains("math") || n.contains("গণিত") || n.contains("গনিত")) return new int[]{Color.parseColor("#C2410C"), Color.parseColor("#7C2D12")};
        if (n.contains("english 2") || n.contains("ইংরেজি ২")) return new int[]{Color.parseColor("#E11D48"), Color.parseColor("#881337")};
        if (n.contains("english") || n.contains("ইংরেজি")) return new int[]{Color.parseColor("#BE123C"), Color.parseColor("#881337")};
        if (n.contains("bangla 2") || n.contains("বাংলা ২")) return new int[]{Color.parseColor("#D97706"), Color.parseColor("#92400E")};
        if (n.contains("bangla") || n.contains("বাংলা")) return new int[]{Color.parseColor("#728A0C"), Color.parseColor("#3F6212")};
        int[][] fallbacks = {
                {Color.parseColor("#6A1FE8"), Color.parseColor("#3B118F")},
                {Color.parseColor("#059669"), Color.parseColor("#064E3B")},
                {Color.parseColor("#2563EB"), Color.parseColor("#1E3A8A")},
                {Color.parseColor("#D97706"), Color.parseColor("#92400E")}
        };
        return fallbacks[index % fallbacks.length];
    }

    private String getSubjectGlyph(String name) {
        String n = name != null ? name.toLowerCase(Locale.ROOT) : "";
        if (n.contains("religion") || n.contains("ধর্ম") || n.contains("ইসলাম")) return "R";
        if (n.contains("global") || n.contains("bgs") || n.contains("বাংলাদেশ")) return "B";
        if (n.contains("ict") || n.contains("আইসিটি") || n.contains("তথ্য")) return "</>";
        if (n.contains("biology") || n.contains("জীববিজ্ঞান")) return "BIO";
        if (n.contains("chemistry") || n.contains("রসায়ন") || n.contains("রসায়ন")) return "CH";
        if (n.contains("physics") || n.contains("পদার্থ")) return "Φ";
        if (n.contains("higher math") || n.contains("উচ্চতর গণিত")) return "π";
        if (n.contains("math") || n.contains("গণিত") || n.contains("গনিত")) return "Σ";
        if (n.contains("english 2") || n.contains("ইংরেজি ২")) return "Aa";
        if (n.contains("english") || n.contains("ইংরেজি")) return "A";
        if (n.contains("bangla 2") || n.contains("বাংলা ২")) return "আ";
        if (n.contains("bangla") || n.contains("বাংলা")) return "অ";
        return name != null && !name.trim().isEmpty() ? name.trim().substring(0, 1).toUpperCase(Locale.ROOT) : "Q";
    }
}
