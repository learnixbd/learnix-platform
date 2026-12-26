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
 * Redesigned Premium Question Bank & Custom Mock Exam Studio for Learnix Native Android.
 * Synchronized with web ExamsPage.tsx (clean unified showcase without redundant filter pills).
 */
public class ExamsFragment extends Fragment {
    private SwipeRefreshLayout swipeRefresh;
    private ProgressBar progressBar;
    private TextView tvEmpty;
    private TextView tabQuestionBank, tabExamMode, tvHeaderTitle, tvHeaderSub;
    private LinearLayout contentContainer;

    private Models.QuestionBankResponse qbData;
    private boolean isQuestionBankMode = true;

    // Question Bank state
    private String searchQuery = "";
    private String selectedQbSubjectName = null;
    private String selectedQbFormat = null;

    // Exam Builder state
    private String examMode = "MOCK"; // MOCK | QUICK_PRACTICE
    private int selectedExamSubjectIdx = 0;
    private final Map<String, Set<String>> selectedChaptersBySubject = new HashMap<>();
    private int questionCount = 25;
    private int durationMinutes = 25;
    private String questionType = "MCQ"; // MCQ | CQ | WRITTEN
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
        tvHeaderTitle = view.findViewById(R.id.tvExamsHeaderTitle);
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

        if (questionBank) {
            tabQuestionBank.setBackgroundResource(R.drawable.bg_nav_active_pill);
            tabQuestionBank.setTextColor(Color.WHITE);
            tabQuestionBank.setTypeface(null, Typeface.BOLD);

            tabExamMode.setBackgroundResource(0);
            tabExamMode.setTextColor(inactiveColor);
            tabExamMode.setTypeface(null, Typeface.NORMAL);
        } else {
            tabQuestionBank.setBackgroundResource(0);
            tabQuestionBank.setTextColor(inactiveColor);
            tabQuestionBank.setTypeface(null, Typeface.NORMAL);

            GradientDrawable emeraldPill = new GradientDrawable();
            emeraldPill.setColor(Color.parseColor("#059669"));
            emeraldPill.setCornerRadius(dp(999));
            tabExamMode.setBackground(emeraldPill);
            tabExamMode.setTextColor(Color.WHITE);
            tabExamMode.setTypeface(null, Typeface.BOLD);
        }

        updateHeaderLabels();
        renderUI();
    }

    private void updateHeaderLabels() {
        if (tvHeaderTitle != null) {
            if (isQuestionBankMode) {
                tvHeaderTitle.setText(selectedQbSubjectName != null ? selectedQbSubjectName : "প্রশ্নব্যাংক ও আর্কাইভ");
            } else {
                tvHeaderTitle.setText("MOCK".equals(examMode) ? "কাস্টম মক পরীক্ষা স্টুডিও" : "দ্রুত প্র্যাকটিস স্টুডিও");
            }
        }
        if (tvHeaderSub != null) {
            tvHeaderSub.setText(isQuestionBankMode
                    ? "বিষয় ও অধ্যায়ভিত্তিক বোর্ড প্রশ্ন ও ব্যাখ্যাসহ উত্তরপত্র"
                    : "পছন্দের বিষয় ও অধ্যায় বেছে নিজের সময়মতো লাইভ পরীক্ষা দাও");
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
        updateHeaderLabels();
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
        title.setText("প্রশ্নব্যাংক ও পরীক্ষা দেখতে লগইন করুন");
        title.setTextColor(ContextCompat.getColor(requireContext(), R.color.text_primary));
        title.setTextSize(17f);
        title.setTypeface(null, Typeface.BOLD);
        title.setGravity(Gravity.CENTER);
        card.addView(title);

        TextView sub = new TextView(requireContext());
        sub.setText("আপনার ব্যাচ অনুযায়ী বিষয়ভিত্তিক প্রশ্নব্যাংক, মক টেস্ট ও প্রোগ্রেস ট্র্যাক করতে সাইন ইন করুন।");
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
        btn.setBackgroundResource(R.drawable.bg_nav_active_pill);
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
            badge.setText(cls + "  ·  " + grp + "  ·  " + bch);
            badge.setTextSize(11.5f);
            badge.setTypeface(null, Typeface.BOLD);
            badge.setTextColor(Color.parseColor("#1570EF"));
            badge.setPadding(dp(14), dp(6), dp(14), dp(6));

            GradientDrawable badgeBg = new GradientDrawable();
            badgeBg.setColor(Color.parseColor("#1A1570EF"));
            badgeBg.setCornerRadius(dp(999));
            badgeBg.setStroke(dp(1), Color.parseColor("#381570EF"));
            badge.setBackground(badgeBg);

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

        row.addView(buildStatChip("সমাধান", String.valueOf(s.totalSolved), Color.parseColor("#10B981"), true));
        row.addView(buildStatChip("স্ট্রিক", s.streakDays + " দিন", Color.parseColor("#F97316"), true));
        row.addView(buildStatChip("পয়েন্ট", String.valueOf(s.points), Color.parseColor("#F59E0B"), false));
        contentContainer.addView(row);
    }

    private View buildStatChip(String label, String val, int accentColor, boolean endMargin) {
        LinearLayout box = new LinearLayout(requireContext());
        box.setOrientation(LinearLayout.VERTICAL);
        box.setGravity(Gravity.CENTER);
        box.setBackgroundResource(R.drawable.bg_card_surface);
        box.setPadding(dp(8), dp(11), dp(8), dp(11));
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f);
        if (endMargin) lp.setMarginEnd(dp(8));
        box.setLayoutParams(lp);

        TextView tvVal = new TextView(requireContext());
        tvVal.setText(val);
        tvVal.setTextColor(accentColor);
        tvVal.setTextSize(15.5f);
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
        List<Models.QbSubjectNode> subjects = qbData.subjects != null ? qbData.subjects : new ArrayList<>();
        List<Models.QbModelTestItem> modelTests = qbData.modelTests != null ? qbData.modelTests : new ArrayList<>();

        // Subject Detail View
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
                    renderSubjectFormatGrid(target);
                } else {
                    renderSubjectExamsList(target);
                }
                return;
            }
            selectedQbSubjectName = null;
            selectedQbFormat = null;
        }

        renderStatsRow();

        // Clean full-width Search input (no redundant filter pills)
        EditText etSearch = new EditText(requireContext());
        etSearch.setHint("বিষয়, অধ্যায় বা প্রশ্নসেট খুঁজুন...");
        etSearch.setText(searchQuery);
        etSearch.setSelection(searchQuery.length());
        etSearch.setBackgroundResource(R.drawable.bg_input_field);
        etSearch.setTextColor(ContextCompat.getColor(requireContext(), R.color.text_primary));
        etSearch.setHintTextColor(ContextCompat.getColor(requireContext(), R.color.text_muted));
        etSearch.setTextSize(13.5f);
        etSearch.setSingleLine(true);
        etSearch.setPadding(dp(16), dp(12), dp(16), dp(12));
        LinearLayout.LayoutParams slp = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT);
        slp.bottomMargin = dp(16);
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

        String q = searchQuery.trim().toLowerCase(Locale.ROOT);

        // Featured Model Tests Showcase (when available)
        List<Models.QbModelTestItem> filteredModels = new ArrayList<>();
        for (Models.QbModelTestItem mt : modelTests) {
            if (q.isEmpty()
                    || (mt.title != null && mt.title.toLowerCase(Locale.ROOT).contains(q))
                    || (mt.subject != null && mt.subject.toLowerCase(Locale.ROOT).contains(q))) {
                filteredModels.add(mt);
            }
        }

        if (!filteredModels.isEmpty()) {
            addSectionHeader("পূর্ণাঙ্গ মডেল টেস্ট", filteredModels.size() + " টি সেট");
            for (Models.QbModelTestItem mt : filteredModels) {
                contentContainer.addView(buildModelTestBannerCard(mt, true));
            }
        }

        // Subjects Grid Showcase
        List<Models.QbSubjectNode> filtered = new ArrayList<>();
        for (Models.QbSubjectNode s : subjects) {
            if (q.isEmpty() || (s.name != null && s.name.toLowerCase(Locale.ROOT).contains(q))) {
                filtered.add(s);
            }
        }

        addSectionHeader("বিষয়ভিত্তিক প্রশ্নব্যাংক", filtered.size() + " টি বিষয়");

        if (filtered.isEmpty()) {
            addEmptyText("কোনো বিষয় পাওয়া যায়নি।");
        } else {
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

    private void addSectionHeader(String titleText, String countText) {
        LinearLayout head = new LinearLayout(requireContext());
        head.setOrientation(LinearLayout.HORIZONTAL);
        head.setGravity(Gravity.CENTER_VERTICAL);
        head.setPadding(0, dp(4), 0, dp(10));

        TextView tvTitle = new TextView(requireContext());
        tvTitle.setText(titleText);
        tvTitle.setTextColor(ContextCompat.getColor(requireContext(), R.color.text_primary));
        tvTitle.setTextSize(16f);
        tvTitle.setTypeface(null, Typeface.BOLD);
        tvTitle.setLayoutParams(new LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f));
        head.addView(tvTitle);

        if (countText != null && !countText.isEmpty()) {
            TextView tvCount = new TextView(requireContext());
            tvCount.setText(countText);
            tvCount.setTextColor(ContextCompat.getColor(requireContext(), R.color.text_secondary));
            tvCount.setTextSize(12f);
            tvCount.setTypeface(null, Typeface.BOLD);
            head.addView(tvCount);
        }

        contentContainer.addView(head);
    }

    private View buildModelTestBannerCard(Models.QbModelTestItem mt, boolean studyMode) {
        GradientDrawable bg = new GradientDrawable(
                GradientDrawable.Orientation.TL_BR,
                new int[]{Color.parseColor("#881337"), Color.parseColor("#3B0617")}
        );
        bg.setCornerRadius(dp(16));
        bg.setStroke(dp(1), Color.parseColor("#33FB7185"));

        LinearLayout card = new LinearLayout(requireContext());
        card.setOrientation(LinearLayout.VERTICAL);
        card.setBackground(bg);
        card.setPadding(dp(16), dp(14), dp(16), dp(14));
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT);
        lp.bottomMargin = dp(10);
        card.setLayoutParams(lp);

        LinearLayout topRow = new LinearLayout(requireContext());
        topRow.setOrientation(LinearLayout.HORIZONTAL);
        topRow.setGravity(Gravity.CENTER_VERTICAL);

        TextView tvSubj = new TextView(requireContext());
        tvSubj.setText(mt.subject != null ? mt.subject : "Model Test");
        tvSubj.setTextColor(Color.WHITE);
        tvSubj.setTextSize(11f);
        tvSubj.setTypeface(null, Typeface.BOLD);
        GradientDrawable pillBg = new GradientDrawable();
        pillBg.setColor(Color.parseColor("#28FFFFFF"));
        pillBg.setCornerRadius(dp(999));
        tvSubj.setBackground(pillBg);
        tvSubj.setPadding(dp(10), dp(4), dp(10), dp(4));
        topRow.addView(tvSubj);

        View spacer = new View(requireContext());
        spacer.setLayoutParams(new LinearLayout.LayoutParams(0, 1, 1f));
        topRow.addView(spacer);

        if (mt.isLive) {
            TextView tvLive = new TextView(requireContext());
            tvLive.setText("LIVE");
            tvLive.setTextColor(Color.WHITE);
            tvLive.setTextSize(10.5f);
            tvLive.setTypeface(null, Typeface.BOLD);
            GradientDrawable liveBg = new GradientDrawable();
            liveBg.setColor(Color.parseColor("#E11D48"));
            liveBg.setCornerRadius(dp(999));
            tvLive.setBackground(liveBg);
            tvLive.setPadding(dp(9), dp(3), dp(9), dp(3));
            topRow.addView(tvLive);
        }
        card.addView(topRow);

        TextView tvTitle = new TextView(requireContext());
        tvTitle.setText(mt.title);
        tvTitle.setTextColor(Color.WHITE);
        tvTitle.setTextSize(15.5f);
        tvTitle.setTypeface(null, Typeface.BOLD);
        tvTitle.setPadding(0, dp(10), 0, dp(8));
        card.addView(tvTitle);

        LinearLayout foot = new LinearLayout(requireContext());
        foot.setOrientation(LinearLayout.HORIZONTAL);
        foot.setGravity(Gravity.CENTER_VERTICAL);

        TextView tvMeta = new TextView(requireContext());
        tvMeta.setText(mt.durationMinutes + " মি.  ·  " + mt.questionCount + " প্রশ্ন");
        tvMeta.setTextColor(Color.parseColor("#FECDD3"));
        tvMeta.setTextSize(12f);
        tvMeta.setLayoutParams(new LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f));
        foot.addView(tvMeta);

        TextView tvCta = new TextView(requireContext());
        tvCta.setText(studyMode ? "পড়ুন →" : "শুরু করুন →");
        tvCta.setTextColor(Color.WHITE);
        tvCta.setTextSize(12.5f);
        tvCta.setTypeface(null, Typeface.BOLD);
        foot.addView(tvCta);

        card.addView(foot);

        card.setOnClickListener(v -> {
            Intent i = new Intent(requireContext(), studyMode ? QuestionBankStudyActivity.class : TakeExamActivity.class);
            i.putExtra("examId", mt.id);
            i.putExtra("examTitle", mt.title);
            startActivity(i);
        });
        return card;
    }

    private View buildSubjectCard(Models.QbSubjectNode sub, int index, boolean hasEndMargin) {
        int[] colors = getSubjectGradientColors(sub.name, index);
        GradientDrawable bg = new GradientDrawable(GradientDrawable.Orientation.TL_BR, colors);
        bg.setCornerRadius(dp(18));
        bg.setStroke(dp(1), Color.parseColor("#22FFFFFF"));

        LinearLayout card = new LinearLayout(requireContext());
        card.setOrientation(LinearLayout.VERTICAL);
        card.setBackground(bg);
        card.setPadding(dp(15), dp(15), dp(15), dp(15));
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f);
        if (hasEndMargin) lp.setMarginEnd(dp(10));
        card.setLayoutParams(lp);

        LinearLayout top = new LinearLayout(requireContext());
        top.setOrientation(LinearLayout.HORIZONTAL);
        top.setGravity(Gravity.TOP);

        TextView title = new TextView(requireContext());
        title.setText(sub.name);
        title.setTextColor(Color.WHITE);
        title.setTextSize(15f);
        title.setTypeface(null, Typeface.BOLD);
        title.setMaxLines(2);
        title.setLayoutParams(new LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f));
        top.addView(title);

        TextView glyph = new TextView(requireContext());
        glyph.setText(getSubjectGlyph(sub.name));
        glyph.setTextColor(Color.parseColor("#55FFFFFF"));
        glyph.setTextSize(20f);
        glyph.setTypeface(null, Typeface.BOLD);
        top.addView(glyph);
        card.addView(top);

        int chapterCount = sub.chapters != null ? sub.chapters.size() : 0;
        TextView meta = new TextView(requireContext());
        meta.setText(sub.totalQuestions + " প্রশ্ন · " + chapterCount + " অধ্যায়");
        meta.setTextColor(Color.WHITE);
        meta.setTextSize(11f);
        meta.setTypeface(null, Typeface.BOLD);
        GradientDrawable chipBg = new GradientDrawable();
        chipBg.setColor(Color.parseColor("#38000000"));
        chipBg.setCornerRadius(dp(999));
        meta.setBackground(chipBg);
        meta.setPadding(dp(10), dp(4), dp(10), dp(4));
        LinearLayout.LayoutParams mlp = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.WRAP_CONTENT, LinearLayout.LayoutParams.WRAP_CONTENT);
        mlp.topMargin = dp(22);
        meta.setLayoutParams(mlp);
        card.addView(meta);

        card.setOnClickListener(v -> {
            selectedQbSubjectName = sub.name;
            selectedQbFormat = null;
            renderUI();
        });
        return card;
    }

    private void renderSubjectFormatGrid(Models.QbSubjectNode sub) {
        LinearLayout backRow = new LinearLayout(requireContext());
        backRow.setOrientation(LinearLayout.HORIZONTAL);
        backRow.setGravity(Gravity.CENTER_VERTICAL);
        backRow.setPadding(0, 0, 0, dp(14));

        TextView btnBack = new TextView(requireContext());
        btnBack.setText("← সব বিষয়");
        btnBack.setTextColor(ContextCompat.getColor(requireContext(), R.color.text_primary));
        btnBack.setTextSize(13f);
        btnBack.setTypeface(null, Typeface.BOLD);
        btnBack.setPadding(dp(14), dp(8), dp(14), dp(8));
        btnBack.setBackgroundResource(R.drawable.bg_card_surface);
        btnBack.setOnClickListener(v -> {
            selectedQbSubjectName = null;
            selectedQbFormat = null;
            renderUI();
        });
        backRow.addView(btnBack);

        View sp = new View(requireContext());
        sp.setLayoutParams(new LinearLayout.LayoutParams(0, 1, 1f));
        backRow.addView(sp);

        TextView btnCustom = new TextView(requireContext());
        btnCustom.setText("কাস্টম পরীক্ষা →");
        btnCustom.setTextColor(Color.WHITE);
        btnCustom.setTextSize(12.5f);
        btnCustom.setTypeface(null, Typeface.BOLD);
        btnCustom.setBackgroundResource(R.drawable.bg_nav_active_pill);
        btnCustom.setPadding(dp(14), dp(8), dp(14), dp(8));
        btnCustom.setOnClickListener(v -> {
            if (qbData != null && qbData.subjects != null) {
                for (int i = 0; i < qbData.subjects.size(); i++) {
                    if (sub.name.equals(qbData.subjects.get(i).name)) {
                        selectedExamSubjectIdx = i;
                        break;
                    }
                }
            }
            switchMode(false);
        });
        backRow.addView(btnCustom);
        contentContainer.addView(backRow);

        String[][] cards = new String[][]{
                {"MCQ", "MCQ", "বহুনির্বাচনী প্রশ্ন", "#2563EB", "#1E3A8A"},
                {"CQ", "CQ", "সৃজনশীল প্রশ্ন", "#D97706", "#78350F"},
                {"KA_VANDAR", "ক ভাণ্ডার", "জ্ঞানমূলক প্রশ্ন", "#4F46E5", "#1E1B4B"},
                {"KHA_VANDAR", "খ ভাণ্ডার", "অনুধাবনমূলক প্রশ্ন", "#059669", "#064E3B"},
        };

        for (int i = 0; i < cards.length; i += 2) {
            LinearLayout row = new LinearLayout(requireContext());
            row.setOrientation(LinearLayout.HORIZONTAL);
            LinearLayout.LayoutParams rlp = new LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT);
            rlp.bottomMargin = dp(10);
            row.setLayoutParams(rlp);

            row.addView(buildFormatCard(sub, cards[i], true));
            row.addView(buildFormatCard(sub, cards[i + 1], false));
            contentContainer.addView(row);
        }
    }

    private View buildFormatCard(Models.QbSubjectNode sub, String[] spec, boolean endMargin) {
        final String key = spec[0];
        GradientDrawable bg = new GradientDrawable(
                GradientDrawable.Orientation.TL_BR,
                new int[]{Color.parseColor(spec[3]), Color.parseColor(spec[4])}
        );
        bg.setCornerRadius(dp(18));
        bg.setStroke(dp(1), Color.parseColor("#24FFFFFF"));

        LinearLayout card = new LinearLayout(requireContext());
        card.setOrientation(LinearLayout.VERTICAL);
        card.setBackground(bg);
        card.setPadding(dp(16), dp(16), dp(16), dp(16));
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f);
        if (endMargin) lp.setMarginEnd(dp(10));
        card.setLayoutParams(lp);

        TextView tvTitle = new TextView(requireContext());
        tvTitle.setText(spec[1]);
        tvTitle.setTextColor(Color.WHITE);
        tvTitle.setTextSize(19f);
        tvTitle.setTypeface(null, Typeface.BOLD);
        card.addView(tvTitle);

        TextView tvSub = new TextView(requireContext());
        tvSub.setText(spec[2]);
        tvSub.setTextColor(Color.parseColor("#D9FFFFFF"));
        tvSub.setTextSize(11.5f);
        tvSub.setPadding(0, dp(3), 0, dp(18));
        card.addView(tvSub);

        int count = 0;
        if (sub.exams != null) {
            for (Models.ExamSummary ex : sub.exams) {
                if (ex.questionFormat != null && ex.questionFormat.equalsIgnoreCase(key)) count++;
            }
        }

        TextView tvBadge = new TextView(requireContext());
        tvBadge.setText(count + " টি প্রশ্নসেট");
        tvBadge.setTextColor(Color.WHITE);
        tvBadge.setTextSize(11f);
        tvBadge.setTypeface(null, Typeface.BOLD);
        GradientDrawable pill = new GradientDrawable();
        pill.setColor(Color.parseColor("#38000000"));
        pill.setCornerRadius(dp(999));
        tvBadge.setBackground(pill);
        tvBadge.setPadding(dp(10), dp(4), dp(10), dp(4));
        LinearLayout.LayoutParams blp = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.WRAP_CONTENT, LinearLayout.LayoutParams.WRAP_CONTENT);
        tvBadge.setLayoutParams(blp);
        card.addView(tvBadge);

        card.setOnClickListener(v -> {
            selectedQbFormat = key;
            renderUI();
        });
        return card;
    }

    private void renderSubjectExamsList(Models.QbSubjectNode sub) {
        LinearLayout backRow = new LinearLayout(requireContext());
        backRow.setOrientation(LinearLayout.HORIZONTAL);
        backRow.setGravity(Gravity.CENTER_VERTICAL);
        backRow.setPadding(0, 0, 0, dp(12));

        TextView btnBack = new TextView(requireContext());
        btnBack.setText("← " + sub.name);
        btnBack.setTextColor(ContextCompat.getColor(requireContext(), R.color.text_primary));
        btnBack.setTextSize(13.5f);
        btnBack.setTypeface(null, Typeface.BOLD);
        btnBack.setPadding(dp(14), dp(8), dp(14), dp(8));
        btnBack.setBackgroundResource(R.drawable.bg_card_surface);
        btnBack.setOnClickListener(v -> {
            selectedQbFormat = null;
            renderUI();
        });
        backRow.addView(btnBack);
        contentContainer.addView(backRow);

        // Format switcher chips
        HorizontalScrollView hsv = new HorizontalScrollView(requireContext());
        hsv.setHorizontalScrollBarEnabled(false);
        LinearLayout chipRow = new LinearLayout(requireContext());
        chipRow.setOrientation(LinearLayout.HORIZONTAL);
        chipRow.setPadding(0, 0, 0, dp(12));

        String[][] formats = new String[][]{
                {"ALL", "সব প্রশ্নসেট"},
                {"MCQ", "MCQ"},
                {"CQ", "CQ"},
                {"KA_VANDAR", "ক ভাণ্ডার"},
                {"KHA_VANDAR", "খ ভাণ্ডার"},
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
        int shown = 0;
        LayoutInflater inflater = LayoutInflater.from(requireContext());
        for (Models.ExamSummary ex : exams) {
            if (!"ALL".equals(selectedQbFormat)
                    && (ex.questionFormat == null || !ex.questionFormat.equalsIgnoreCase(selectedQbFormat))) {
                continue;
            }
            shown++;
            View card = inflater.inflate(R.layout.item_exam_card, contentContainer, false);
            TextView tvType = card.findViewById(R.id.tvExamType);
            TextView tvMeta = card.findViewById(R.id.tvExamMeta);
            TextView tvTitle = card.findViewById(R.id.tvExamTitle);
            TextView tvDesc = card.findViewById(R.id.tvExamDesc);
            Button btnStart = card.findViewById(R.id.btnStartExam);

            tvType.setText(ex.questionFormat != null ? ex.questionFormat.replace('_', ' ') : "প্রশ্নব্যাংক");
            tvMeta.setText(ex.questionCount + " প্রশ্ন");
            tvTitle.setText(ex.title);
            tvDesc.setText(ex.chapterName != null && !ex.chapterName.isEmpty() ? ex.chapterName : ex.description);
            btnStart.setText("উত্তরসহ পড়ুন");
            btnStart.setOnClickListener(v -> {
                Intent i = new Intent(requireContext(), QuestionBankStudyActivity.class);
                i.putExtra("examId", ex.id);
                i.putExtra("examTitle", ex.title);
                startActivity(i);
            });
            contentContainer.addView(card);
        }

        if (shown == 0) {
            addEmptyText("এই ক্যাটাগরিতে এখনো কোনো প্রশ্নসেট যুক্ত হয়নি।");
        }
    }

    private void renderExamHub() {
        List<Models.QbSubjectNode> subjects = qbData.subjects != null ? qbData.subjects : new ArrayList<>();

        // Custom Mock Exam / Quick Practice Studio Card
        LinearLayout builderCard = new LinearLayout(requireContext());
        builderCard.setOrientation(LinearLayout.VERTICAL);
        builderCard.setBackgroundResource(R.drawable.bg_card_surface);
        builderCard.setPadding(dp(16), dp(16), dp(16), dp(16));
        LinearLayout.LayoutParams blp = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT);
        blp.bottomMargin = dp(18);
        builderCard.setLayoutParams(blp);

        // Mode segmented bar: মক পরীক্ষা | দ্রুত প্র্যাকটিস
        LinearLayout modeRow = new LinearLayout(requireContext());
        modeRow.setOrientation(LinearLayout.HORIZONTAL);
        modeRow.setBackgroundResource(R.drawable.bg_lang_toggle_track);
        modeRow.setPadding(dp(4), dp(4), dp(4), dp(4));
        LinearLayout.LayoutParams mrlp = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, dp(42));
        mrlp.bottomMargin = dp(14);
        modeRow.setLayoutParams(mrlp);

        modeRow.addView(buildModeSegment("মক পরীক্ষা", "MOCK".equals(examMode), "#1570EF", () -> {
            examMode = "MOCK";
            renderUI();
        }));
        modeRow.addView(buildModeSegment("দ্রুত প্র্যাকটিস", "QUICK_PRACTICE".equals(examMode), "#059669", () -> {
            examMode = "QUICK_PRACTICE";
            renderUI();
        }));
        builderCard.addView(modeRow);

        if (!subjects.isEmpty()) {
            if (selectedExamSubjectIdx >= subjects.size()) selectedExamSubjectIdx = 0;

            TextView lblSub = new TextView(requireContext());
            lblSub.setText("১. বিষয় নির্বাচন করুন");
            lblSub.setTextColor(ContextCompat.getColor(requireContext(), R.color.text_primary));
            lblSub.setTextSize(13f);
            lblSub.setTypeface(null, Typeface.BOLD);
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
            lblCh.setText("২. অধ্যায় নির্বাচন করুন (" + selectedSet.size() + "/" + chapters.size() + ")");
            lblCh.setTextColor(ContextCompat.getColor(requireContext(), R.color.text_primary));
            lblCh.setTextSize(13f);
            lblCh.setTypeface(null, Typeface.BOLD);
            lblCh.setLayoutParams(new LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f));
            chHead.addView(lblCh);

            TextView btnAll = new TextView(requireContext());
            boolean allSelected = !chapters.isEmpty() && selectedSet.size() == chapters.size();
            btnAll.setText(allSelected ? "সব বাদ দিন" : "সব সিলেক্ট");
            btnAll.setTextColor(Color.parseColor("#1570EF"));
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
                        ColorStateList.valueOf(Color.parseColor("#059669"))
                );
                cb.setTextSize(13f);
                cb.setChecked(selectedSet.contains(ch.name));
                cb.setOnCheckedChangeListener((btn, checked) -> {
                    if (checked) selectedSet.add(ch.name);
                    else selectedSet.remove(ch.name);
                });
                builderCard.addView(cb);
            }

            // Question Type selector
            TextView lblType = new TextView(requireContext());
            lblType.setText("৩. প্রশ্নের ধরণ");
            lblType.setTextColor(ContextCompat.getColor(requireContext(), R.color.text_primary));
            lblType.setTextSize(13f);
            lblType.setTypeface(null, Typeface.BOLD);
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

            // Question Count & Duration presets
            TextView lblCfg = new TextView(requireContext());
            lblCfg.setText("৪. প্রশ্ন সংখ্যা ও সময়কাল");
            lblCfg.setTextColor(ContextCompat.getColor(requireContext(), R.color.text_primary));
            lblCfg.setTextSize(13f);
            lblCfg.setTypeface(null, Typeface.BOLD);
            lblCfg.setPadding(0, dp(4), 0, dp(8));
            builderCard.addView(lblCfg);

            HorizontalScrollView hsvCnt = new HorizontalScrollView(requireContext());
            hsvCnt.setHorizontalScrollBarEnabled(false);
            LinearLayout cntRow = new LinearLayout(requireContext());
            cntRow.setOrientation(LinearLayout.HORIZONTAL);
            cntRow.setPadding(0, 0, 0, dp(12));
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
            btnStartCustom.setText(startingCustomExam ? "পরীক্ষা তৈরি হচ্ছে..." : "পরীক্ষা শুরু করুন");
            btnStartCustom.setEnabled(!startingCustomExam);
            btnStartCustom.setAllCaps(false);
            btnStartCustom.setTextColor(Color.WHITE);
            btnStartCustom.setTypeface(null, Typeface.BOLD);
            GradientDrawable startBg = new GradientDrawable();
            startBg.setColor(Color.parseColor("#059669"));
            startBg.setCornerRadius(dp(12));
            btnStartCustom.setBackground(startBg);
            LinearLayout.LayoutParams btnLp = new LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.MATCH_PARENT, dp(48));
            btnLp.topMargin = dp(4);
            btnStartCustom.setLayoutParams(btnLp);
            btnStartCustom.setOnClickListener(v -> startCustomExam());
            builderCard.addView(btnStartCustom);
        }

        contentContainer.addView(builderCard);

        // Live & Full Model Tests
        List<Models.QbModelTestItem> modelTests = qbData.modelTests != null ? qbData.modelTests : new ArrayList<>();
        addSectionHeader("লাইভ ও পূর্ণাঙ্গ মডেল টেস্ট", modelTests.isEmpty() ? "" : (modelTests.size() + " টি"));
        if (modelTests.isEmpty()) {
            addEmptyText("এখনো কোনো মডেল টেস্ট প্রকাশিত হয়নি।");
        } else {
            for (Models.QbModelTestItem mt : modelTests) {
                contentContainer.addView(buildModelTestBannerCard(mt, false));
            }
        }
    }

    private View buildModeSegment(String label, boolean active, String activeHex, Runnable onClick) {
        TextView tv = new TextView(requireContext());
        tv.setText(label);
        tv.setGravity(Gravity.CENTER);
        tv.setTextSize(12.5f);
        tv.setTypeface(null, Typeface.BOLD);
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.MATCH_PARENT, 1f);
        tv.setLayoutParams(lp);
        if (active) {
            GradientDrawable bg = new GradientDrawable();
            bg.setColor(Color.parseColor(activeHex));
            bg.setCornerRadius(dp(10));
            tv.setBackground(bg);
            tv.setTextColor(Color.WHITE);
        } else {
            tv.setTextColor(ContextCompat.getColor(requireContext(), R.color.text_secondary));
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
            Toast.makeText(requireContext(), "অন্তত একটি অধ্যায় নির্বাচন করুন", Toast.LENGTH_SHORT).show();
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
        tv.setPadding(dp(13), dp(8), dp(13), dp(8));
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.WRAP_CONTENT, LinearLayout.LayoutParams.WRAP_CONTENT);
        lp.setMarginEnd(dp(8));
        tv.setLayoutParams(lp);
        if (active) {
            GradientDrawable bg = new GradientDrawable();
            bg.setColor(Color.parseColor("#1570EF"));
            bg.setCornerRadius(dp(11));
            tv.setBackground(bg);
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
        if (n.contains("বাংলা ১") || n.contains("bangla 1")) return new int[]{Color.parseColor("#787112"), Color.parseColor("#333006")};
        if (n.contains("বাংলা ২") || n.contains("bangla 2")) return new int[]{Color.parseColor("#B45309"), Color.parseColor("#451A03")};
        if (n.contains("english 1") || n.contains("ইংরেজি ১")) return new int[]{Color.parseColor("#881337"), Color.parseColor("#3B0617")};
        if (n.contains("english 2") || n.contains("ইংরেজি ২")) return new int[]{Color.parseColor("#BE123C"), Color.parseColor("#4C0519")};
        if (n.contains("higher math") || n.contains("উচ্চতর গণিত")) return new int[]{Color.parseColor("#4338CA"), Color.parseColor("#1E1B4B")};
        if (n.contains("math") || n.contains("গণিত") || n.contains("গনিত")) return new int[]{Color.parseColor("#9A3412"), Color.parseColor("#431407")};
        if (n.contains("biology") || n.contains("জীববিজ্ঞান")) return new int[]{Color.parseColor("#6B21A8"), Color.parseColor("#2E1065")};
        if (n.contains("physics") || n.contains("পদার্থ")) return new int[]{Color.parseColor("#1D4ED8"), Color.parseColor("#0F172A")};
        if (n.contains("chemistry") || n.contains("রসায়ন") || n.contains("রসায়ন")) return new int[]{Color.parseColor("#7E22CE"), Color.parseColor("#270949")};
        if (n.contains("ict") || n.contains("আইসিটি") || n.contains("তথ্য")) return new int[]{Color.parseColor("#0369A1"), Color.parseColor("#082F49")};
        if (n.contains("bgs") || n.contains("বাংলাদেশ")) return new int[]{Color.parseColor("#047857"), Color.parseColor("#022C22")};
        int[][] fallbacks = {
                {Color.parseColor("#312E81"), Color.parseColor("#1E1B4B")},
                {Color.parseColor("#065F46"), Color.parseColor("#022C22")},
                {Color.parseColor("#5B21B6"), Color.parseColor("#2E1065")},
                {Color.parseColor("#075985"), Color.parseColor("#082F49")},
        };
        return fallbacks[index % fallbacks.length];
    }

    private String getSubjectGlyph(String name) {
        String n = name != null ? name.toLowerCase(Locale.ROOT) : "";
        if (n.contains("বাংলা ১") || n.contains("bangla 1")) return "অ";
        if (n.contains("বাংলা ২") || n.contains("bangla 2")) return "আ";
        if (n.contains("english 2") || n.contains("ইংরেজি ২")) return "Aa";
        if (n.contains("english") || n.contains("ইংরেজি")) return "A";
        if (n.contains("higher math") || n.contains("উচ্চতর গণিত")) return "π";
        if (n.contains("math") || n.contains("গণিত") || n.contains("গনিত")) return "∑";
        if (n.contains("physics") || n.contains("পদার্থ")) return "Φ";
        if (n.contains("chemistry") || n.contains("রসায়ন") || n.contains("রসায়ন")) return "CH";
        if (n.contains("ict") || n.contains("আইসিটি")) return "</>";
        if (n.contains("biology") || n.contains("জীববিজ্ঞান")) return "BIO";
        return name != null && !name.trim().isEmpty() ? name.trim().substring(0, 1).toUpperCase(Locale.ROOT) : "Q";
    }
}
