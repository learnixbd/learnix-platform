package com.learnix.app.ui.exams;

import android.graphics.Color;
import android.os.Bundle;
import android.text.SpannableString;
import android.text.Spanned;
import android.text.style.ForegroundColorSpan;
import android.view.LayoutInflater;
import android.view.View;
import android.view.ViewGroup;
import android.widget.LinearLayout;
import android.widget.ProgressBar;
import android.widget.TextView;

import androidx.annotation.NonNull;
import androidx.annotation.Nullable;
import androidx.appcompat.app.AppCompatActivity;
import androidx.core.content.ContextCompat;
import androidx.recyclerview.widget.LinearLayoutManager;
import androidx.recyclerview.widget.RecyclerView;

import com.learnix.app.R;
import com.learnix.app.core.ApiClient;
import com.learnix.app.core.SoundManager;
import com.learnix.app.core.ThemeManager;
import com.learnix.app.core.UiInsets;
import com.learnix.app.data.Models;
import com.learnix.app.ui.widget.MathTextView;

import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Set;

public class QuestionBankStudyActivity extends AppCompatActivity {
    private static final String[] BN_DIGITS = {"০", "১", "২", "৩", "৪", "৫", "৬", "৭", "৮", "৯"};
    private static final String[] BN_OPTIONS = {"ক", "খ", "গ", "ঘ", "ঙ", "চ"};

    private TextView tvTitle, tvSubtitle, tvEmpty, btnToggleAll;
    private ProgressBar progressBar;
    private StudyAdapter adapter;
    private boolean allRevealed = false;
    private String sourceTag = "";

    @Override
    protected void onCreate(@Nullable Bundle savedInstanceState) {
        ThemeManager.applySavedTheme(this);
        super.onCreate(savedInstanceState);
        setContentView(R.layout.activity_question_bank_study);

        UiInsets.setupEdgeToEdge(this);
        UiInsets.applyTopInset(findViewById(R.id.qbStudyTopBar));

        String examId = getIntent().getStringExtra("examId");
        String examTitle = getIntent().getStringExtra("examTitle");

        tvTitle = findViewById(R.id.tvQbTitle);
        tvSubtitle = findViewById(R.id.tvQbSubtitle);
        tvEmpty = findViewById(R.id.tvQbStudyEmpty);
        btnToggleAll = findViewById(R.id.btnQbToggleAll);
        progressBar = findViewById(R.id.qbStudyProgress);
        RecyclerView rv = findViewById(R.id.rvQbQuestions);

        if (examTitle != null && !examTitle.isEmpty()) {
            tvTitle.setText(examTitle);
        }

        findViewById(R.id.btnQbBack).setOnClickListener(v -> finish());

        rv.setLayoutManager(new LinearLayoutManager(this));
        adapter = new StudyAdapter();
        rv.setAdapter(adapter);

        btnToggleAll.setOnClickListener(v -> {
            allRevealed = !allRevealed;
            adapter.setAllRevealed(allRevealed);
            updateToggleAllUi();
        });

        if (examId == null || examId.isEmpty()) {
            tvEmpty.setText("প্রশ্নব্যাংক পাওয়া যায়নি।");
            tvEmpty.setVisibility(View.VISIBLE);
            return;
        }

        loadStudyQuestions(examId);
    }

    private void updateToggleAllUi() {
        if (allRevealed) {
            btnToggleAll.setText("সব লুকান");
            btnToggleAll.setBackgroundResource(R.drawable.bg_qb_btn_hide);
            btnToggleAll.setTextColor(Color.WHITE);
        } else {
            btnToggleAll.setText("সব দেখুন");
            btnToggleAll.setBackgroundResource(R.drawable.bg_qb_btn_show);
            btnToggleAll.setTextColor(ContextCompat.getColor(this, R.color.qb_badge_text));
        }
    }

    private void loadStudyQuestions(String examId) {
        progressBar.setVisibility(View.VISIBLE);
        tvEmpty.setVisibility(View.GONE);

        ApiClient.get("/exams/" + examId + "/study", Models.QuestionBankStudyResponse.class,
                new ApiClient.Callback<Models.QuestionBankStudyResponse>() {
                    @Override
                    public void onSuccess(Models.QuestionBankStudyResponse data) {
                        if (isFinishing()) return;
                        progressBar.setVisibility(View.GONE);
                        if (data == null || data.questions == null || data.questions.isEmpty()) {
                            tvEmpty.setVisibility(View.VISIBLE);
                            return;
                        }
                        if (data.exam != null) {
                            if (data.exam.title != null) tvTitle.setText(data.exam.title);
                            sourceTag = data.exam.sourceTag != null ? data.exam.sourceTag : "";
                            String subj = data.exam.subject != null ? data.exam.subject : "";
                            tvSubtitle.setText(subj + " • মোট " + toBn(data.questions.size()) + " টি প্রশ্ন");
                        }
                        adapter.setItems(data.questions, sourceTag);
                    }

                    @Override
                    public void onError(String message, int statusCode) {
                        if (isFinishing()) return;
                        progressBar.setVisibility(View.GONE);
                        tvEmpty.setText(message != null ? message : "লোড করা যায়নি।");
                        tvEmpty.setVisibility(View.VISIBLE);
                    }
                });
    }

    private static String toBn(int num) {
        String s = String.valueOf(num);
        StringBuilder sb = new StringBuilder();
        for (int i = 0; i < s.length(); i++) {
            char c = s.charAt(i);
            if (c >= '0' && c <= '9') sb.append(BN_DIGITS[c - '0']);
            else sb.append(c);
        }
        return sb.toString();
    }

    private static String formatBadge(Models.StudyQuestion q) {
        String marksStr = (q.marks == Math.floor(q.marks))
                ? toBn((int) q.marks)
                : String.valueOf(q.marks);
        String qt = q.questionType != null ? q.questionType.toUpperCase() : "MCQ";
        if ("KA".equals(qt) || "KA_VANDAR".equals(qt)) {
            return "ক নং • জ্ঞানমূলক • মান " + marksStr;
        }
        if ("KHA".equals(qt) || "KHA_VANDAR".equals(qt)) {
            return "খ নং • অনুধাবনমূলক • মান " + marksStr;
        }
        if ("CQ".equals(qt)) {
            return "সৃজনশীল • মান " + marksStr;
        }
        if ("WRITTEN".equals(qt)) {
            return "লিখিত • মান " + marksStr;
        }
        String topicPart = (q.topic != null && !q.topic.isEmpty() && !"General".equalsIgnoreCase(q.topic))
                ? " • " + q.topic : "";
        return "বহুনির্বাচনী" + topicPart + " • মান " + marksStr;
    }

    private static class StudyAdapter extends RecyclerView.Adapter<StudyAdapter.VH> {
        private final List<Models.StudyQuestion> items = new ArrayList<>();
        private final Set<String> revealedIds = new HashSet<>();
        private final java.util.Map<String, String> pickedMap = new java.util.HashMap<>();
        private String sourceTag = "";

        void setItems(List<Models.StudyQuestion> list, String sourceTag) {
            items.clear();
            revealedIds.clear();
            pickedMap.clear();
            this.sourceTag = sourceTag != null ? sourceTag : "";
            if (list != null) items.addAll(list);
            notifyDataSetChanged();
        }

        void setAllRevealed(boolean show) {
            revealedIds.clear();
            if (show) {
                for (Models.StudyQuestion q : items) {
                    if (q.id != null) revealedIds.add(q.id);
                }
            }
            notifyDataSetChanged();
        }

        @NonNull
        @Override
        public VH onCreateViewHolder(@NonNull ViewGroup parent, int viewType) {
            View v = LayoutInflater.from(parent.getContext()).inflate(R.layout.item_qb_question, parent, false);
            return new VH(v);
        }

        @Override
        public void onBindViewHolder(@NonNull VH h, int position) {
            android.content.Context ctx = h.itemView.getContext();
            boolean dark = ThemeManager.isDarkMode(ctx);
            int primaryColor = ContextCompat.getColor(ctx, R.color.text_primary);
            int secondaryColor = ContextCompat.getColor(ctx, R.color.text_secondary);
            int qbBadgeTextColor = ContextCompat.getColor(ctx, R.color.qb_badge_text);

            Models.StudyQuestion q = items.get(position);
            boolean isRevealed = q.id != null && revealedIds.contains(q.id);

            h.tvBadge.setText(formatBadge(q));

            String basePrompt = toBn(q.number > 0 ? q.number : (position + 1)) + "। " + (q.prompt != null ? q.prompt : "");
            if (sourceTag != null && !sourceTag.isEmpty()) {
                basePrompt = basePrompt + "  [" + sourceTag + "]";
            }
            h.tvPrompt.setTextColorInt(primaryColor);
            h.tvPrompt.setTextSizeSp(15f);
            h.tvPrompt.setBold(true);
            h.tvPrompt.setMathText(basePrompt);

            // Options for MCQ
            h.optionsContainer.removeAllViews();
            String matchedBnLabel = "";
            if (q.options != null && !q.options.isEmpty()) {
                h.optionsContainer.setVisibility(View.VISIBLE);
                for (int i = 0; i < q.options.size(); i++) {
                    Models.ExamOption opt = q.options.get(i);
                    String optKey = opt.key != null ? opt.key : String.valueOf(i);
                    String lbl = i < BN_OPTIONS.length ? BN_OPTIONS[i] : String.valueOf(i + 1);
                    boolean isCorrectOpt = opt.key != null && opt.key.equals(q.correctOption);
                    String pickedKey = q.id != null ? pickedMap.get(q.id) : null;
                    boolean isPicked = optKey.equals(pickedKey);
                    if (isCorrectOpt) matchedBnLabel = lbl;

                    MathTextView mtvOpt = new MathTextView(ctx);
                    mtvOpt.setPadding(24, 16, 24, 16);
                    LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(
                            ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
                    lp.bottomMargin = 12;
                    mtvOpt.setLayoutParams(lp);

                    android.graphics.drawable.GradientDrawable optBg = new android.graphics.drawable.GradientDrawable();
                    optBg.setCornerRadius(20f);
                    if ((isRevealed || pickedKey != null) && isCorrectOpt) {
                        optBg.setColor(Color.parseColor(dark ? "#0D3B2E" : "#ECFDF5"));
                        optBg.setStroke(2, Color.parseColor(dark ? "#10B981" : "#34D399"));
                        mtvOpt.setTextColorInt(Color.parseColor(dark ? "#6EE7B7" : "#065F46"));
                        mtvOpt.setBold(true);
                    } else if (isPicked) {
                        optBg.setColor(Color.parseColor(dark ? "#3F1222" : "#FFF1F2"));
                        optBg.setStroke(2, Color.parseColor(dark ? "#FB7185" : "#FDA4AF"));
                        mtvOpt.setTextColorInt(Color.parseColor(dark ? "#FDA4AF" : "#9F1239"));
                        mtvOpt.setBold(true);
                    } else {
                        optBg.setColor(ContextCompat.getColor(ctx, R.color.bg_surface));
                        optBg.setStroke(2, ContextCompat.getColor(ctx, R.color.bg_card_stroke));
                        mtvOpt.setTextColorInt(primaryColor);
                        mtvOpt.setBold(false);
                    }
                    mtvOpt.setBackground(optBg);
                    mtvOpt.setTextSizeSp(14f);
                    mtvOpt.setMathText("(" + lbl + ")  " + (opt.text != null ? opt.text : ""));
                    final boolean correctFinal = isCorrectOpt;
                    mtvOpt.setOnClickListener(v -> {
                        if (q.id == null) return;
                        pickedMap.put(q.id, optKey);
                        revealedIds.add(q.id);
                        if (correctFinal) {
                            SoundManager.playCorrect(v.getContext());
                        } else {
                            SoundManager.playWrong(v.getContext());
                        }
                        int pos = h.getBindingAdapterPosition();
                        if (pos != RecyclerView.NO_POSITION) notifyItemChanged(pos);
                    });
                    h.optionsContainer.addView(mtvOpt);
                }
            } else {
                h.optionsContainer.setVisibility(View.GONE);
            }

            // Toggle Button Style
            if (isRevealed) {
                h.btnToggle.setText("উত্তর লুকান");
                h.btnToggle.setBackgroundResource(R.drawable.bg_qb_btn_hide);
                h.btnToggle.setTextColor(Color.WHITE);
                h.answerBox.setVisibility(View.VISIBLE);

                String ans = q.correctAnswerText != null ? q.correctAnswerText.trim() : "";
                if (!matchedBnLabel.isEmpty() && !ans.isEmpty()) {
                    ans = "(" + matchedBnLabel + ") " + ans;
                }
                h.tvAnswerText.setTextColorInt(primaryColor);
                h.tvAnswerText.setTextSizeSp(14f);
                h.tvAnswerText.setBold(false);
                h.tvAnswerText.setMathText(ans);

                String exp = q.explanation != null ? q.explanation.trim() : "";
                if (!exp.isEmpty() && !exp.equals(q.correctAnswerText != null ? q.correctAnswerText.trim() : "")) {
                    h.tvExplanation.setTextColorInt(secondaryColor);
                    h.tvExplanation.setTextSizeSp(13f);
                    h.tvExplanation.setBold(false);
                    h.tvExplanation.setMathText("ব্যাখ্যা: " + exp);
                    h.tvExplanation.setVisibility(View.VISIBLE);
                } else {
                    h.tvExplanation.setVisibility(View.GONE);
                }
            } else {
                h.btnToggle.setText("উত্তর ও ব্যাখ্যা দেখুন");
                h.btnToggle.setBackgroundResource(R.drawable.bg_qb_btn_show);
                h.btnToggle.setTextColor(qbBadgeTextColor);
                h.answerBox.setVisibility(View.GONE);
            }

            h.btnToggle.setOnClickListener(v -> {
                if (q.id == null) return;
                if (revealedIds.contains(q.id)) {
                    revealedIds.remove(q.id);
                } else {
                    revealedIds.add(q.id);
                    SoundManager.playCorrect(v.getContext());
                }
                notifyItemChanged(h.getBindingAdapterPosition());
            });
        }

        @Override
        public int getItemCount() {
            return items.size();
        }

        static class VH extends RecyclerView.ViewHolder {
            TextView tvBadge, btnToggle;
            MathTextView tvPrompt, tvAnswerText, tvExplanation;
            LinearLayout optionsContainer, answerBox;

            VH(@NonNull View v) {
                super(v);
                tvBadge = v.findViewById(R.id.tvQbBadge);
                tvPrompt = v.findViewById(R.id.tvQbPrompt);
                optionsContainer = v.findViewById(R.id.qbOptionsContainer);
                btnToggle = v.findViewById(R.id.btnQbToggleAnswer);
                answerBox = v.findViewById(R.id.qbAnswerBox);
                tvAnswerText = v.findViewById(R.id.tvQbAnswerText);
                tvExplanation = v.findViewById(R.id.tvQbExplanation);
            }
        }
    }
}
