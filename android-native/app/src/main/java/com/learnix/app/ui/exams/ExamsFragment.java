package com.learnix.app.ui.exams;

import android.content.Intent;
import android.content.res.ColorStateList;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.os.Bundle;
import android.text.Editable;
import android.text.TextWatcher;
import android.view.Gravity;
import android.view.LayoutInflater;
import android.view.View;
import android.view.ViewGroup;
import android.widget.Button;
import android.widget.CheckBox;
import android.widget.EditText;
import android.widget.HorizontalScrollView;
import android.widget.LinearLayout;
import android.widget.ProgressBar;
import android.widget.TextView;
import android.widget.Toast;

import androidx.annotation.NonNull;
import androidx.annotation.Nullable;
import androidx.core.content.ContextCompat;
import androidx.core.widget.CompoundButtonCompat;
import androidx.fragment.app.Fragment;
import androidx.swiperefreshlayout.widget.SwipeRefreshLayout;

import com.learnix.app.R;
import com.learnix.app.core.ApiClient;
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
 * Full Chorcha-style Question Bank & Custom Mock Exam Hub for Learnix Native Android.
 * Mirrors web ExamsPage.tsx:
 * - প্রশ্নব্যাংক: User stats, search, colorful 2-column Subject grid, Format filter (MCQ/CQ/ক/খ), Study mode
 * - পরীক্ষা: Mock Exam / Quick Practice Builder (Subject -> Chapters -> Count/Duration -> custom-attempt) + Model Tests
 */
public class ExamsFragment extends Fragment {
    private SwipeRefreshLayout swipeRefresh;
    private ProgressBar progressBar;
    private TextView tvEmpty;
    private TextView tabQuestionBank, tabExamMode, tvHeaderSub;
    private LinearLayout contentContainer;

    private Models.QuestionBankResponse qbData;
    private boolean isQuestionBankMode = true;

    // Question Bank state
    private String searchQuery = "";
    private String selectedQbSubjectName = null;
    private String selectedQbFormat = "ALL";

    // Exam Builder state
    private String examMode = "MOCK"; // MOCK | QUICK_PRACTICE
    private int selectedExamSubjectIdx = 0;
    private final Map<String, Set<String>> selectedChaptersBySubject = new HashMap<>();
    private int questionCount = 25;
    private int durationMinutes = 25;
    private String questionType = "MCQ"; // MCQ | CQ
    private boolean startingCustomExam = false;

    @Nullable
    @Override
    public View onCreateView(@NonNull LayoutInflater inflater, @Nullable ViewGroup container, @Nullable Bundle savedInstanceState) {
        return inflater.inflate(R.layout.fragment_exams, container, false);
    }

    @Override
    public void onViewCreated(@NonNull View view, @Nullable Bundle savedInstanceState) {
        super.onViewCreated(view, savedInstanceState);
        UiInsets.applyTopInset(view.findViewById(R.id.examsTopBar));

        swipeRefresh = view.findViewById(R.id.examsSwipe);
        progressBar = view.findViewById(R.id.examsProgress);
        tvEmpty = view.findViewById(R.id.tvExamsEmpty);
        tabQuestionBank = view.findViewById(R.id.tabQuestionBank);
        tabExamMode = view.findViewById(R.id.tabExamMode);
        tvHeaderSub = view.findViewById(R.id.tvExamsHeaderSub);
        contentContainer = view.findViewById(R.id.examsContentContainer);

        tabQuestionBank.setOnClickListener(v -> switchMode(true));
        tabExamMode.setOnClickListener(v -> switchMode(false));

        swipeRefresh.setOnRefreshListener(this::loadQuestionBank);
        switchMode(true);
    }

    @Override
    public void onResume() {
        super.onResume();
        loadQuestionBank();
    }

    private void switchMode(boolean questionBank) {
        isQuestionBankMode = questionBank;
        int inactiveColor = ContextCompat.getColor(requireContext(), R.color.text_secondary);

        tabQuestionBank.setBackgroundResource(questionBank ? R.drawable.bg_nav_active_pill : 0);
        tabQuestionBank.setTextColor(questionBank ? Color.WHITE : inactiveColor);
        tabQuestionBank.setTypeface(null, questionBank ? Typeface.BOLD : Typeface.NORMAL);

        tabExamMode.setBackgroundResource(questionBank ? 0 : R.drawable.bg_nav_active_pill);
        tabExamMode.setTextColor(questionBank ? inactiveColor : Color.WHITE);
        tabExamMode.setTypeface(null, questionBank ? Typeface.NORMAL : Typeface.BOLD);

        if (tvHeaderSub != null) {
            tvHeaderSub.setText(questionBank
                    ? "প্রশ্নব্যাংক — বিষয় ও অধ্যায়ভিত্তিক প্রশ্ন ও আদর্শ উত্তর পড়ো"
                    : "পরীক্ষা — কাস্টম মক টেস্ট অথবা লাইভ মডেল টেস্ট দাও");
        }
        renderUI();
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

    private int dp(int value) {
        return Math.round(value * getResources().getDisplayMetrics().density);
    }

    private void renderUI() {
        if (!isAdded() || contentContainer == null) return;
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
        LinearLayout card = new LinearLayout(requireContext());
        card.setOrientation(LinearLayout.VERTICAL);
        card.setGravity(Gravity.CENTER_HORIZONTAL);
        card.setBackgroundResource(R.drawable.bg_card_surface);
        card.setPadding(dp(24), dp(32), dp(24), dp(32));

        TextView title = new TextView(requireContext());
        title.setText("প্রশ্নব্যাংক ও পরীক্ষা দেখতে লগইন করো");
        title.setTextColor(ContextCompat.getColor(requireContext(), R.color.text_primary));
        title.setTextSize(17f);
        title.setTypeface(null, Typeface.BOLD);
        title.setGravity(Gravity.CENTER);
        card.addView(title);

        TextView sub = new TextView(requireContext());
        sub.setText("তোমার ব্যাচ অনুযায়ী বিষয়ভিত্তিক প্রশ্নব্যাংক, মক টেস্ট ও প্রোগ্রেস ট্র্যাক করতে সাইন ইন করো।");
        sub.setTextColor(ContextCompat.getColor(requireContext(), R.color.text_secondary));
        sub.setTextSize(13f);
        sub.setGravity(Gravity.CENTER);
        sub.setPadding(0, dp(8), 0, dp(20));
        card.addView(sub);

        Button btn = new Button(requireContext());
        btn.setText("সাইন ইন / রেজিস্টার");
        btn.setAllCaps(false);
        btn.setTextColor(Color.WHITE);
        btn.setTypeface(null, Typeface.BOLD);
        btn.setBackgroundResource(R.drawable.bg_gradient_primary);
        btn.setPadding(dp(24), dp(10), dp(24), dp(10));
        btn.setOnClickListener(v -> startActivity(new Intent(requireContext(), AuthActivity.class)));
        card.addView(btn);

        contentContainer.addView(card);
    }

    private void renderStatsRow() {
        if (qbData == null || qbData.userSummary == null) return;
        Models.QbUserSummary s = qbData.userSummary;

        if (qbData.classification != null) {
            String cls = qbData.classification.className != null ? qbData.classification.className : "Class 10";
            String grp = qbData.classification.groupName != null ? qbData.classification.groupName : "Science";
            String bch = qbData.classification.batchName != null ? qbData.classification.batchName : "SSC 27";

            TextView badge = new TextView(requireContext());
            badge.setText(cls + "  •  " + grp + "  •  " + bch);
            badge.setTextSize(12f);
            badge.setTypeface(null, Typeface.BOLD);
            badge.setTextColor(ContextCompat.getColor(requireContext(), R.color.brand_indigo));
            badge.setPadding(dp(14), dp(7), dp(14), dp(7));
            badge.setBackgroundResource(R.drawable.bg_badge_premium);

            LinearLayout.LayoutParams blp = new LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.WRAP_CONTENT, LinearLayout.LayoutParams.WRAP_CONTENT);
            blp.bottomMargin = dp(10);
            badge.setLayoutParams(blp);
            contentContainer.addView(badge);
        }

        LinearLayout row = new LinearLayout(requireContext());
        row.setOrientation(LinearLayout.HORIZONTAL);
        LinearLayout.LayoutParams rlp = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT);
        rlp.bottomMargin = dp(14);
        row.setLayoutParams(rlp);

        row.addView(buildStatChip("সমাধান", String.valueOf(s.totalSolved),
                ContextCompat.getColor(requireContext(), R.color.brand_indigo)));
        row.addView(buildStatChip("পয়েন্ট", String.valueOf(s.points),
                ContextCompat.getColor(requireContext(), R.color.accent_emerald)));
        row.addView(buildStatChip("স্ট্রিক", s.streakDays + " দিন",
                ContextCompat.getColor(requireContext(), R.color.accent_amber)));
        contentContainer.addView(row);
    }

    private View buildStatChip(String label, String val, int accentColor) {
        LinearLayout box = new LinearLayout(requireContext());
        box.setOrientation(LinearLayout.VERTICAL);
        box.setGravity(Gravity.CENTER);
        box.setBackgroundResource(R.drawable.bg_card_surface);
        box.setPadding(dp(8), dp(10), dp(8), dp(10));
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f);
        lp.setMarginEnd(dp(8));
        box.setLayoutParams(lp);

        TextView tvVal = new TextView(requireContext());
        tvVal.setText(val);
        tvVal.setTextColor(accentColor);
        tvVal.setTextSize(16f);
        tvVal.setTypeface(null, Typeface.BOLD);
        box.addView(tvVal);

        TextView tvLbl = new TextView(requireContext());
        tvLbl.setText(label);
        tvLbl.setTextColor(ContextCompat.getColor(requireContext(), R.color.text_secondary));
        tvLbl.setTextSize(11f);
        box.addView(tvLbl);
        return box;
    }

    private void renderQuestionBankHub() {
        renderStatsRow();

        List<Models.QbSubjectNode> subjects = qbData.subjects != null ? qbData.subjects : new ArrayList<>();

        // Subject Detail View if user tapped a subject
        if (selectedQbSubjectName != null) {
            Models.QbSubjectNode target = null;
            for (Models.QbSubjectNode s : subjects) {
                if (selectedQbSubjectName.equals(s.name)) {
                    target = s;
                    break;
                }
            }
            if (target != null) {
                renderSubjectDetail(target);
                return;
            }
            selectedQbSubjectName = null;
        }

        // Search input
        EditText etSearch = new EditText(requireContext());
        etSearch.setHint("বিষয় বা অধ্যায় খুঁজো...");
        etSearch.setText(searchQuery);
        etSearch.setSelection(searchQuery.length());
        etSearch.setBackgroundResource(R.drawable.bg_input_field);
        etSearch.setTextColor(ContextCompat.getColor(requireContext(), R.color.text_primary));
        etSearch.setHintTextColor(ContextCompat.getColor(requireContext(), R.color.text_muted));
        etSearch.setTextSize(13.5f);
        etSearch.setPadding(dp(14), dp(11), dp(14), dp(11));
        LinearLayout.LayoutParams slp = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT);
        slp.bottomMargin = dp(14);
        etSearch.setLayoutParams(slp);
        etSearch.addTextChangedListener(new TextWatcher() {
            @Override public void beforeTextChanged(CharSequence s, int start, int count, int after) {}
            @Override public void onTextChanged(CharSequence s, int start, int before, int count) {}
            @Override public void afterTextChanged(Editable s) {
                String next = s.toString();
                if (!next.equals(searchQuery)) {
                    searchQuery = next;
                    renderUI();
                }
            }
        });
        contentContainer.addView(etSearch);

        // Section Header: Subjects
        TextView secTitle = new TextView(requireContext());
        secTitle.setText("বিষয়ভিত্তিক প্রশ্নব্যাংক");
        secTitle.setTextColor(ContextCompat.getColor(requireContext(), R.color.text_primary));
        secTitle.setTextSize(16f);
        secTitle.setTypeface(null, Typeface.BOLD);
        secTitle.setPadding(0, 0, 0, dp(10));
        contentContainer.addView(secTitle);

        List<Models.QbSubjectNode> filtered = new ArrayList<>();
        String q = searchQuery.trim().toLowerCase(Locale.ROOT);
        for (Models.QbSubjectNode s : subjects) {
            if (q.isEmpty() || (s.name != null && s.name.toLowerCase(Locale.ROOT).contains(q))) {
                filtered.add(s);
            }
        }

        if (filtered.isEmpty()) {
            addEmptyText("কোনো বিষয় পাওয়া যায়নি।");
        } else {
            // 2-column colorful subject cards matching web ExamsPage.tsx
            for (int i = 0; i < filtered.size(); i += 2) {
                LinearLayout row = new LinearLayout(requireContext());
                row.setOrientation(LinearLayout.HORIZONTAL);
                LinearLayout.LayoutParams rlp = new LinearLayout.LayoutParams(
                        LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT);
                rlp.bottomMargin = dp(10);
                row.setLayoutParams(rlp);

                row.addView(buildSubjectCard(filtered.get(i), i, true));
                if (i + 1 < filtered.size()) {
                    row.addView(buildSubjectCard(filtered.get(i + 1), i + 1, false));
                } else {
                    View spacer = new View(requireContext());
                    spacer.setLayoutParams(new LinearLayout.LayoutParams(0, 1, 1f));
                    row.addView(spacer);
                }
                contentContainer.addView(row);
            }
        }
    }

    private View buildSubjectCard(Models.QbSubjectNode sub, int index, boolean hasEndMargin) {
        int[] colors = getSubjectGradientColors(sub.name, index);
        GradientDrawable bg = new GradientDrawable(GradientDrawable.Orientation.TL_BR, colors);
        bg.setCornerRadius(dp(16));

        LinearLayout card = new LinearLayout(requireContext());
        card.setOrientation(LinearLayout.VERTICAL);
        card.setBackground(bg);
        card.setPadding(dp(14), dp(14), dp(14), dp(14));
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f);
        if (hasEndMargin) lp.setMarginEnd(dp(10));
        card.setLayoutParams(lp);

        TextView glyph = new TextView(requireContext());
        glyph.setText(getSubjectGlyph(sub.name));
        glyph.setTextColor(Color.WHITE);
        glyph.setTextSize(22f);
        glyph.setTypeface(null, Typeface.BOLD);
        card.addView(glyph);

        TextView title = new TextView(requireContext());
        title.setText(sub.name);
        title.setTextColor(Color.WHITE);
        title.setTextSize(14f);
        title.setTypeface(null, Typeface.BOLD);
        title.setMaxLines(2);
        title.setPadding(0, dp(8), 0, dp(4));
        card.addView(title);

        int chapterCount = sub.chapters != null ? sub.chapters.size() : 0;
        TextView meta = new TextView(requireContext());
        meta.setText(sub.totalQuestions + " প্রশ্ন · " + chapterCount + " অধ্যায়");
        meta.setTextColor(Color.parseColor("#E2E8F0"));
        meta.setTextSize(11.5f);
        card.addView(meta);

        card.setOnClickListener(v -> {
            selectedQbSubjectName = sub.name;
            selectedQbFormat = "ALL";
            renderUI();
        });
        return card;
    }

    private void renderSubjectDetail(Models.QbSubjectNode sub) {
        // Back bar
        LinearLayout backRow = new LinearLayout(requireContext());
        backRow.setOrientation(LinearLayout.HORIZONTAL);
        backRow.setGravity(Gravity.CENTER_VERTICAL);
        backRow.setPadding(0, 0, 0, dp(12));

        TextView btnBack = new TextView(requireContext());
        btnBack.setText("← সব বিষয়");
        btnBack.setTextColor(ContextCompat.getColor(requireContext(), R.color.brand_indigo));
        btnBack.setTextSize(13.5f);
        btnBack.setTypeface(null, Typeface.BOLD);
        btnBack.setPadding(dp(12), dp(8), dp(14), dp(8));
        btnBack.setBackgroundResource(R.drawable.bg_card_surface);
        btnBack.setOnClickListener(v -> {
            selectedQbSubjectName = null;
            renderUI();
        });
        backRow.addView(btnBack);

        TextView tvSubName = new TextView(requireContext());
        tvSubName.setText(sub.name);
        tvSubName.setTextColor(ContextCompat.getColor(requireContext(), R.color.text_primary));
        tvSubName.setTextSize(16f);
        tvSubName.setTypeface(null, Typeface.BOLD);
        tvSubName.setPadding(dp(12), 0, 0, 0);
        backRow.addView(tvSubName);
        contentContainer.addView(backRow);

        // Format filter chips: ALL | MCQ | CQ | KA_VANDAR | KHA_VANDAR
        HorizontalScrollView hsv = new HorizontalScrollView(requireContext());
        hsv.setHorizontalScrollBarEnabled(false);
        LinearLayout chipRow = new LinearLayout(requireContext());
        chipRow.setOrientation(LinearLayout.HORIZONTAL);
        chipRow.setPadding(0, 0, 0, dp(12));

        String[][] formats = new String[][]{
                {"ALL", "সব"},
                {"MCQ", "MCQ"},
                {"CQ", "CQ"},
                {"KA_VANDAR", "ক ভাণ্ডার"},
                {"KHA_VANDAR", "খ ভাণ্ডার"},
        };
        for (String[] f : formats) {
            final String fKey = f[0];
            TextView chip = new TextView(requireContext());
            chip.setText(f[1]);
            chip.setTextSize(12.5f);
            chip.setTypeface(null, Typeface.BOLD);
            chip.setPadding(dp(14), dp(8), dp(14), dp(8));
            LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.WRAP_CONTENT, LinearLayout.LayoutParams.WRAP_CONTENT);
            lp.setMarginEnd(dp(8));
            chip.setLayoutParams(lp);
            if (fKey.equals(selectedQbFormat)) {
                chip.setBackgroundResource(R.drawable.bg_gradient_primary);
                chip.setTextColor(Color.WHITE);
            } else {
                chip.setBackgroundResource(R.drawable.bg_card_surface);
                chip.setTextColor(ContextCompat.getColor(requireContext(), R.color.text_secondary));
            }
            chip.setOnClickListener(v -> {
                selectedQbFormat = fKey;
                renderUI();
            });
            chipRow.addView(chip);
        }
        hsv.addView(chipRow);
        contentContainer.addView(hsv);

        // Exams inside this subject
        List<Models.ExamSummary> exams = sub.exams != null ? sub.exams : new ArrayList<>();
        int shown = 0;
        LayoutInflater inflater = LayoutInflater.from(requireContext());
        for (Models.ExamSummary ex : exams) {
            if (!"ALL".equals(selectedQbFormat) && (ex.questionFormat == null || !ex.questionFormat.equalsIgnoreCase(selectedQbFormat))) {
                continue;
            }
            shown++;
            View card = inflater.inflate(R.layout.item_exam_card, contentContainer, false);
            TextView tvType = card.findViewById(R.id.tvExamType);
            TextView tvMeta = card.findViewById(R.id.tvExamMeta);
            TextView tvTitle = card.findViewById(R.id.tvExamTitle);
            TextView tvDesc = card.findViewById(R.id.tvExamDesc);
            Button btnStart = card.findViewById(R.id.btnStartExam);

            tvType.setText(ex.questionFormat != null ? ex.questionFormat : "প্রশ্নব্যাংক");
            tvMeta.setText(ex.questionCount + " প্রশ্ন");
            tvTitle.setText(ex.title);
            tvDesc.setText(ex.chapterName != null && !ex.chapterName.isEmpty() ? ex.chapterName : ex.description);
            btnStart.setText("প্রশ্ন ও উত্তর পড়ো");
            btnStart.setOnClickListener(v -> {
                Intent i = new Intent(requireContext(), QuestionBankStudyActivity.class);
                i.putExtra("examId", ex.id);
                i.putExtra("examTitle", ex.title);
                startActivity(i);
            });
            contentContainer.addView(card);
        }

        if (shown == 0) {
            addEmptyText("এই ফরম্যাটে এখনো কোনো প্রশ্ন যুক্ত হয়নি।");
        }
    }

    private void renderExamHub() {
        List<Models.QbSubjectNode> subjects = qbData.subjects != null ? qbData.subjects : new ArrayList<>();

        // Custom Mock Exam / Quick Practice Builder Card
        LinearLayout builderCard = new LinearLayout(requireContext());
        builderCard.setOrientation(LinearLayout.VERTICAL);
        builderCard.setBackgroundResource(R.drawable.bg_card_surface);
        builderCard.setPadding(dp(16), dp(16), dp(16), dp(16));
        LinearLayout.LayoutParams blp = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT);
        blp.bottomMargin = dp(18);
        builderCard.setLayoutParams(blp);

        TextView bTitle = new TextView(requireContext());
        bTitle.setText("নিজের মতো পরীক্ষা তৈরি করো");
        bTitle.setTextColor(ContextCompat.getColor(requireContext(), R.color.text_primary));
        bTitle.setTextSize(16.5f);
        bTitle.setTypeface(null, Typeface.BOLD);
        builderCard.addView(bTitle);

        TextView bSub = new TextView(requireContext());
        bSub.setText("বিষয় ও অধ্যায় বেছে নিয়ে এক পেজে সব প্রশ্ন দিয়ে লাইভ মক পরীক্ষা দাও");
        bSub.setTextColor(ContextCompat.getColor(requireContext(), R.color.text_secondary));
        bSub.setTextSize(12f);
        bSub.setPadding(0, dp(3), 0, dp(12));
        builderCard.addView(bSub);

        // Mode chips: MOCK | QUICK_PRACTICE
        LinearLayout modeRow = new LinearLayout(requireContext());
        modeRow.setOrientation(LinearLayout.HORIZONTAL);
        modeRow.setPadding(0, 0, 0, dp(12));
        modeRow.addView(buildOptionPill("মক পরীক্ষা", "MOCK".equals(examMode), () -> {
            examMode = "MOCK";
            renderUI();
        }));
        modeRow.addView(buildOptionPill("কুইক প্র্যাকটিস", "QUICK_PRACTICE".equals(examMode), () -> {
            examMode = "QUICK_PRACTICE";
            renderUI();
        }));
        builderCard.addView(modeRow);

        if (!subjects.isEmpty()) {
            if (selectedExamSubjectIdx >= subjects.size()) selectedExamSubjectIdx = 0;

            TextView lblSub = new TextView(requireContext());
            lblSub.setText("১. বিষয় নির্বাচন করো");
            lblSub.setTextColor(ContextCompat.getColor(requireContext(), R.color.text_primary));
            lblSub.setTextSize(13f);
            lblSub.setTypeface(null, Typeface.BOLD);
            lblSub.setPadding(0, 0, 0, dp(6));
            builderCard.addView(lblSub);

            HorizontalScrollView hsvSub = new HorizontalScrollView(requireContext());
            hsvSub.setHorizontalScrollBarEnabled(false);
            LinearLayout subRow = new LinearLayout(requireContext());
            subRow.setOrientation(LinearLayout.HORIZONTAL);
            subRow.setPadding(0, 0, 0, dp(12));
            for (int i = 0; i < subjects.size(); i++) {
                final int idx = i;
                Models.QbSubjectNode s = subjects.get(i);
                Set<String> picked = selectedChaptersBySubject.get(s.name);
                String label = s.name + (picked != null && !picked.isEmpty() ? " (" + picked.size() + ")" : "");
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
            lblCh.setText("২. অধ্যায় নির্বাচন করো (" + selectedSet.size() + "/" + chapters.size() + ")");
            lblCh.setTextColor(ContextCompat.getColor(requireContext(), R.color.text_primary));
            lblCh.setTextSize(13f);
            lblCh.setTypeface(null, Typeface.BOLD);
            lblCh.setLayoutParams(new LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f));
            chHead.addView(lblCh);

            TextView btnAll = new TextView(requireContext());
            boolean allSelected = !chapters.isEmpty() && selectedSet.size() == chapters.size();
            btnAll.setText(allSelected ? "সব বাদ দাও" : "সব সিলেক্ট");
            btnAll.setTextColor(ContextCompat.getColor(requireContext(), R.color.brand_indigo));
            btnAll.setTextSize(12f);
            btnAll.setTypeface(null, Typeface.BOLD);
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
                cb.setText(ch.name + " (" + ch.totalQuestions + " প্রশ্ন)");
                cb.setTextColor(ContextCompat.getColor(requireContext(), R.color.text_primary));
                CompoundButtonCompat.setButtonTintList(
                        cb,
                        ColorStateList.valueOf(ContextCompat.getColor(requireContext(), R.color.brand_indigo))
                );
                cb.setTextSize(13f);
                cb.setChecked(selectedSet.contains(ch.name));
                cb.setOnCheckedChangeListener((btn, checked) -> {
                    if (checked) selectedSet.add(ch.name);
                    else selectedSet.remove(ch.name);
                });
                builderCard.addView(cb);
            }

            // Question Count & Duration selectors
            TextView lblCfg = new TextView(requireContext());
            lblCfg.setText("৩. প্রশ্ন সংখ্যা ও সময়");
            lblCfg.setTextColor(ContextCompat.getColor(requireContext(), R.color.text_primary));
            lblCfg.setTextSize(13f);
            lblCfg.setTypeface(null, Typeface.BOLD);
            lblCfg.setPadding(0, dp(10), 0, dp(6));
            builderCard.addView(lblCfg);

            HorizontalScrollView hsvCnt = new HorizontalScrollView(requireContext());
            hsvCnt.setHorizontalScrollBarEnabled(false);
            LinearLayout cntRow = new LinearLayout(requireContext());
            cntRow.setOrientation(LinearLayout.HORIZONTAL);
            cntRow.setPadding(0, 0, 0, dp(10));
            int[] presets = new int[]{10, 20, 25, 30, 50};
            for (int p : presets) {
                cntRow.addView(buildOptionPill(p + " প্রশ্ন · " + p + " মি.", questionCount == p, () -> {
                    questionCount = p;
                    durationMinutes = p;
                    renderUI();
                }));
            }
            hsvCnt.addView(cntRow);
            builderCard.addView(hsvCnt);

            Button btnStartCustom = new Button(requireContext());
            btnStartCustom.setText(startingCustomExam ? "পরীক্ষা তৈরি হচ্ছে..." : "পরীক্ষা শুরু করো");
            btnStartCustom.setEnabled(!startingCustomExam);
            btnStartCustom.setAllCaps(false);
            btnStartCustom.setTextColor(Color.WHITE);
            btnStartCustom.setTypeface(null, Typeface.BOLD);
            btnStartCustom.setBackgroundResource(R.drawable.bg_gradient_primary);
            LinearLayout.LayoutParams btnLp = new LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.MATCH_PARENT, dp(46));
            btnLp.topMargin = dp(6);
            btnStartCustom.setLayoutParams(btnLp);
            btnStartCustom.setOnClickListener(v -> startCustomExam());
            builderCard.addView(btnStartCustom);
        }

        contentContainer.addView(builderCard);

        // Published Model Tests & Live Exams
        TextView secModel = new TextView(requireContext());
        secModel.setText("মডেল টেস্ট ও লাইভ পরীক্ষা");
        secModel.setTextColor(ContextCompat.getColor(requireContext(), R.color.text_primary));
        secModel.setTextSize(16f);
        secModel.setTypeface(null, Typeface.BOLD);
        secModel.setPadding(0, 0, 0, dp(10));
        contentContainer.addView(secModel);

        List<Models.QbModelTestItem> modelTests = qbData.modelTests != null ? qbData.modelTests : new ArrayList<>();
        if (modelTests.isEmpty()) {
            addEmptyText("এখনো কোনো মডেল টেস্ট প্রকাশিত হয়নি।");
        } else {
            LayoutInflater inflater = LayoutInflater.from(requireContext());
            for (Models.QbModelTestItem mt : modelTests) {
                View card = inflater.inflate(R.layout.item_exam_card, contentContainer, false);
                TextView tvType = card.findViewById(R.id.tvExamType);
                TextView tvMeta = card.findViewById(R.id.tvExamMeta);
                TextView tvTitle = card.findViewById(R.id.tvExamTitle);
                TextView tvDesc = card.findViewById(R.id.tvExamDesc);
                Button btnStart = card.findViewById(R.id.btnStartExam);

                tvType.setText(mt.isLive ? "LIVE MODEL TEST" : (mt.subject != null ? mt.subject : "MODEL TEST"));
                tvMeta.setText(mt.questionCount + " প্রশ্ন · " + mt.durationMinutes + " মি.");
                tvTitle.setText(mt.title);
                tvDesc.setText(mt.description != null ? mt.description : "সময়সীমার মধ্যে পরীক্ষা দাও");
                btnStart.setText("পরীক্ষা শুরু করো");
                btnStart.setOnClickListener(v -> {
                    Intent i = new Intent(requireContext(), TakeExamActivity.class);
                    i.putExtra("examId", mt.id);
                    i.putExtra("examTitle", mt.title);
                    startActivity(i);
                });
                contentContainer.addView(card);
            }
        }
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
            Toast.makeText(requireContext(), "অন্তত একটি অধ্যায় নির্বাচন করো", Toast.LENGTH_SHORT).show();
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
                            i.putExtra("examTitle", "মক পরীক্ষা (" + questionCount + " প্রশ্ন)");
                            startActivity(i);
                        } else {
                            Toast.makeText(requireContext(), "পরীক্ষা শুরু করা যায়নি।", Toast.LENGTH_SHORT).show();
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
        tv.setTextSize(12f);
        tv.setTypeface(null, Typeface.BOLD);
        tv.setPadding(dp(12), dp(8), dp(12), dp(8));
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.WRAP_CONTENT, LinearLayout.LayoutParams.WRAP_CONTENT);
        lp.setMarginEnd(dp(8));
        tv.setLayoutParams(lp);
        if (active) {
            tv.setBackgroundResource(R.drawable.bg_gradient_primary);
            tv.setTextColor(Color.WHITE);
        } else {
            tv.setBackgroundResource(R.drawable.bg_input_field);
            tv.setTextColor(ContextCompat.getColor(requireContext(), R.color.text_secondary));
        }
        tv.setOnClickListener(v -> onClick.run());
        return tv;
    }

    private void addEmptyText(String msg) {
        TextView tv = new TextView(requireContext());
        tv.setText(msg);
        tv.setTextColor(ContextCompat.getColor(requireContext(), R.color.text_secondary));
        tv.setTextSize(13f);
        tv.setGravity(Gravity.CENTER);
        tv.setPadding(dp(16), dp(24), dp(16), dp(24));
        contentContainer.addView(tv);
    }

    private int[] getSubjectGradientColors(String name, int index) {
        String n = name != null ? name.toLowerCase(Locale.ROOT) : "";
        if (n.contains("বাংলা ১") || n.contains("bangla 1")) return new int[]{Color.parseColor("#9A9614"), Color.parseColor("#68640B")};
        if (n.contains("বাংলা ২") || n.contains("bangla 2")) return new int[]{Color.parseColor("#E59A0C"), Color.parseColor("#9C5903")};
        if (n.contains("english 1") || n.contains("ইংরেজি ১")) return new int[]{Color.parseColor("#7F0000"), Color.parseColor("#3F0000")};
        if (n.contains("english 2") || n.contains("ইংরেজি ২")) return new int[]{Color.parseColor("#D92626"), Color.parseColor("#7C1212")};
        if (n.contains("higher math") || n.contains("উচ্চতর গণিত")) return new int[]{Color.parseColor("#8C7258"), Color.parseColor("#4A3A2A")};
        if (n.contains("math") || n.contains("গণিত") || n.contains("গনিত")) return new int[]{Color.parseColor("#945308"), Color.parseColor("#4A2602")};
        if (n.contains("biology") || n.contains("জীববিজ্ঞান")) return new int[]{Color.parseColor("#5A0869"), Color.parseColor("#2B0233")};
        if (n.contains("physics") || n.contains("পদার্থ")) return new int[]{Color.parseColor("#062266"), Color.parseColor("#020F30")};
        if (n.contains("chemistry") || n.contains("রসায়ন") || n.contains("রসায়ন")) return new int[]{Color.parseColor("#4B0A5E"), Color.parseColor("#21032B")};
        if (n.contains("ict") || n.contains("আইসিটি") || n.contains("তথ্য")) return new int[]{Color.parseColor("#1642B8"), Color.parseColor("#091E59")};
        if (n.contains("bgs") || n.contains("বাংলাদেশ")) return new int[]{Color.parseColor("#2E7D09"), Color.parseColor("#133803")};
        int[][] fallbacks = {
                {Color.parseColor("#4338CA"), Color.parseColor("#1E1B4B")},
                {Color.parseColor("#047857"), Color.parseColor("#064E3B")},
                {Color.parseColor("#6D28D9"), Color.parseColor("#3B0764")},
                {Color.parseColor("#0369A1"), Color.parseColor("#0C4A6E")},
        };
        return fallbacks[index % fallbacks.length];
    }

    private String getSubjectGlyph(String name) {
        String n = name != null ? name.toLowerCase(Locale.ROOT) : "";
        if (n.contains("বাংলা ১") || n.contains("bangla 1")) return "অ";
        if (n.contains("বাংলা ২") || n.contains("bangla 2")) return "আ";
        if (n.contains("english") || n.contains("ইংরেজি")) return "A";
        if (n.contains("higher math") || n.contains("উচ্চতর গণিত")) return "π";
        if (n.contains("math") || n.contains("গণিত") || n.contains("গনিত")) return "△";
        if (n.contains("physics") || n.contains("পদার্থ")) return "⚛";
        if (n.contains("chemistry") || n.contains("রসায়ন") || n.contains("রসায়ন")) return "⚗";
        if (n.contains("ict") || n.contains("আইসিটি")) return "</>";
        if (n.contains("biology") || n.contains("জীববিজ্ঞান")) return "B";
        return name != null && !name.trim().isEmpty() ? name.trim().substring(0, 1).toUpperCase(Locale.ROOT) : "Q";
    }
}
