package com.learnix.app.ui.exams;

import android.app.AlertDialog;
import android.content.Intent;
import android.graphics.Color;
import android.graphics.drawable.GradientDrawable;
import android.os.Bundle;
import android.os.CountDownTimer;
import android.view.Gravity;
import android.view.LayoutInflater;
import android.view.View;
import android.view.ViewGroup;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.ProgressBar;
import android.widget.TextView;
import android.widget.Toast;

import androidx.annotation.NonNull;
import androidx.appcompat.app.AppCompatActivity;
import androidx.core.content.ContextCompat;
import androidx.recyclerview.widget.LinearLayoutManager;
import androidx.recyclerview.widget.RecyclerView;

import com.learnix.app.BuildConfig;
import com.learnix.app.LearnixNativeCore;
import com.learnix.app.R;
import com.learnix.app.core.ApiClient;
import com.learnix.app.core.ForceUpdateManager;
import com.learnix.app.core.SoundManager;
import com.learnix.app.core.ThemeManager;
import com.learnix.app.core.UiInsets;
import com.learnix.app.data.Models;
import com.learnix.app.ui.widget.MathTextView;

import java.text.SimpleDateFormat;
import java.util.ArrayList;
import java.util.Date;
import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.TimeZone;

public class TakeExamActivity extends AppCompatActivity {
    private static final String[] BN_DIGITS = {"০", "১", "২", "৩", "৪", "৫", "৬", "৭", "৮", "৯"};
    private static final String[] BN_OPTIONS = {"ক", "খ", "গ", "ঘ", "ঙ", "চ"};

    private String attemptId;
    private double negativeMarking = 0;
    private final List<Models.ExamQuestion> questions = new ArrayList<>();
    private CountDownTimer timer;
    private boolean submitted = false;

    private TextView tvTitle, tvProgress, tvTimer, tvBottomSummary;
    private ProgressBar loader, answeredProgress;
    private RecyclerView rvQuestions, rvJumpStrip;
    private QuestionsAdapter questionsAdapter;
    private JumpStripAdapter jumpStripAdapter;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        ThemeManager.applySavedTheme(this);
        super.onCreate(savedInstanceState);
        UiInsets.setupEdgeToEdge(this);
        UiInsets.enableScreenProtection(this);
        LearnixNativeCore.verifyOrDie(this, BuildConfig.DEBUG);
        ForceUpdateManager.setCurrentActivity(this);

        setContentView(R.layout.activity_take_exam);
        UiInsets.applyTopInset(findViewById(R.id.examTopBar));
        UiInsets.applyBottomInset(findViewById(R.id.examBottomBar));

        tvTitle = findViewById(R.id.tvTakeExamTitle);
        tvProgress = findViewById(R.id.tvQuestionProgress);
        tvTimer = findViewById(R.id.tvExamTimer);
        tvBottomSummary = findViewById(R.id.tvBottomSummary);
        loader = findViewById(R.id.takeExamLoader);
        answeredProgress = findViewById(R.id.examAnsweredProgress);
        rvQuestions = findViewById(R.id.rvExamQuestions);
        rvJumpStrip = findViewById(R.id.rvExamJumpStrip);
        Button btnSubmit = findViewById(R.id.btnSubmitExam);
        View btnTopSubmit = findViewById(R.id.btnTopSubmitExam);
        View btnBack = findViewById(R.id.btnExamBack);

        String examId = getIntent().getStringExtra("examId");
        String existingAttemptId = getIntent().getStringExtra("attemptId");
        String examTitle = getIntent().getStringExtra("examTitle");
        if (examTitle != null && !examTitle.isEmpty()) tvTitle.setText(examTitle);

        btnBack.setOnClickListener(v -> finish());
        btnSubmit.setOnClickListener(v -> confirmSubmit());
        btnTopSubmit.setOnClickListener(v -> confirmSubmit());

        rvQuestions.setLayoutManager(new LinearLayoutManager(this));
        rvQuestions.setItemViewCacheSize(20);
        questionsAdapter = new QuestionsAdapter();
        rvQuestions.setAdapter(questionsAdapter);

        rvJumpStrip.setLayoutManager(new LinearLayoutManager(this, LinearLayoutManager.HORIZONTAL, false));
        jumpStripAdapter = new JumpStripAdapter();
        rvJumpStrip.setAdapter(jumpStripAdapter);

        if (existingAttemptId != null && !existingAttemptId.isEmpty()) {
            resumeExam(existingAttemptId);
        } else if (examId != null && !examId.isEmpty()) {
            startExam(examId);
        } else {
            Toast.makeText(this, "Exam not found", Toast.LENGTH_SHORT).show();
            finish();
        }
    }

    private void startExam(String examId) {
        ApiClient.post("/exams/" + examId + "/start", null, Models.ExamStartResponse.class,
                new ApiClient.Callback<Models.ExamStartResponse>() {
                    @Override
                    public void onSuccess(Models.ExamStartResponse data) {
                        handleExamLoaded(data);
                    }

                    @Override
                    public void onError(String message, int statusCode) {
                        loader.setVisibility(View.GONE);
                        Toast.makeText(TakeExamActivity.this, message, Toast.LENGTH_LONG).show();
                        finish();
                    }
                });
    }

    private void resumeExam(String existingAttemptId) {
        ApiClient.get("/exams/attempts/" + existingAttemptId + "/resume", Models.ExamStartResponse.class,
                new ApiClient.Callback<Models.ExamStartResponse>() {
                    @Override
                    public void onSuccess(Models.ExamStartResponse data) {
                        handleExamLoaded(data);
                    }

                    @Override
                    public void onError(String message, int statusCode) {
                        loader.setVisibility(View.GONE);
                        Toast.makeText(TakeExamActivity.this, message, Toast.LENGTH_LONG).show();
                        finish();
                    }
                });
    }

    private void handleExamLoaded(Models.ExamStartResponse data) {
        if (isFinishing()) return;
        loader.setVisibility(View.GONE);
        if (data == null || data.questions == null || data.questions.isEmpty()) {
            Toast.makeText(TakeExamActivity.this, "এই পরীক্ষায় কোনো প্রশ্ন নেই।", Toast.LENGTH_SHORT).show();
            finish();
            return;
        }
        attemptId = data.attemptId;
        questions.clear();
        questions.addAll(data.questions);
        if (data.exam != null) {
            if (data.exam.title != null && !data.exam.title.isEmpty()) {
                tvTitle.setText(data.exam.title);
            }
            negativeMarking = data.exam.negativeMarking;
        }

        rvQuestions.setVisibility(View.VISIBLE);
        questionsAdapter.notifyDataSetChanged();
        jumpStripAdapter.notifyDataSetChanged();
        updateProgressUi();

        int remainingSec = computeRemainingSeconds(data);
        startTimer(Math.max(10, remainingSec));
    }

    private int computeRemainingSeconds(Models.ExamStartResponse data) {
        if (data.expiresAt != null && !data.expiresAt.isEmpty()) {
            try {
                String iso = data.expiresAt;
                SimpleDateFormat sdf = new SimpleDateFormat(
                        iso.contains(".") ? "yyyy-MM-dd'T'HH:mm:ss.SSS'Z'" : "yyyy-MM-dd'T'HH:mm:ss'Z'",
                        Locale.US
                );
                sdf.setTimeZone(TimeZone.getTimeZone("UTC"));
                Date exp = sdf.parse(iso);
                if (exp != null) {
                    long diff = (exp.getTime() - System.currentTimeMillis()) / 1000L;
                    if (diff > 0) return (int) diff;
                }
            } catch (Exception ignored) {}
        }
        if (data.remainingSeconds > 0) return data.remainingSeconds;
        if (data.exam != null && data.exam.durationMinutes > 0) return data.exam.durationMinutes * 60;
        return 1200;
    }

    private void startTimer(int seconds) {
        if (timer != null) timer.cancel();
        timer = new CountDownTimer(seconds * 1000L, 1000L) {
            @Override
            public void onTick(long millisUntilFinished) {
                long sec = millisUntilFinished / 1000L;
                tvTimer.setText(String.format(Locale.US, "%02d:%02d", sec / 60, sec % 60));
                if (sec < 120) {
                    tvTimer.setTextColor(ContextCompat.getColor(TakeExamActivity.this, R.color.accent_rose));
                } else {
                    tvTimer.setTextColor(ContextCompat.getColor(TakeExamActivity.this, R.color.qb_badge_text));
                }
            }

            @Override
            public void onFinish() {
                tvTimer.setText("00:00");
                submitExamNow();
            }
        }.start();
    }

    private void updateProgressUi() {
        int total = questions.size();
        int answered = 0;
        int flagged = 0;
        for (Models.ExamQuestion q : questions) {
            if (q.selectedOption != null && !q.selectedOption.isEmpty()) answered++;
            if (q.markedForReview) flagged++;
        }
        String negPart = negativeMarking > 0 ? " • নেগেটিভ -" + toBn(negativeMarking) : "";
        tvProgress.setText("উত্তরিত: " + toBn(answered) + " / " + toBn(total) + negPart);
        tvBottomSummary.setText(
                "উত্তরিত " + toBn(answered) + "/" + toBn(total)
                        + (flagged > 0 ? " • রিভিউ " + toBn(flagged) : "")
        );
        int pct = total > 0 ? (answered * 100 / total) : 0;
        answeredProgress.setProgress(pct);
    }

    private void saveAnswer(String questionId, String selectedOption, Boolean markedForReview) {
        if (attemptId == null) return;
        Map<String, Object> body = new HashMap<>();
        body.put("questionId", questionId);
        if (selectedOption != null || markedForReview == null) {
            body.put("selectedOption", selectedOption);
        }
        if (markedForReview != null) {
            body.put("markedForReview", markedForReview);
        }
        ApiClient.put("/exams/attempts/" + attemptId + "/answer", body, Void.class, new ApiClient.Callback<Void>() {
            @Override public void onSuccess(Void data) {}
            @Override public void onError(String message, int statusCode) {
                if (message != null && message.contains("Time expired")) {
                    Intent i = new Intent(TakeExamActivity.this, ExamResultActivity.class);
                    i.putExtra("attemptId", attemptId);
                    startActivity(i);
                    finish();
                }
            }
        });
    }

    private void confirmSubmit() {
        int total = questions.size();
        int answered = 0;
        int flagged = 0;
        for (Models.ExamQuestion q : questions) {
            if (q.selectedOption != null && !q.selectedOption.isEmpty()) answered++;
            if (q.markedForReview) flagged++;
        }
        String msg = "আপনি মোট " + toBn(total) + " টি প্রশ্নের মধ্যে " + toBn(answered) + " টির উত্তর দিয়েছেন"
                + (flagged > 0 ? " (" + toBn(flagged) + " টি রিভিউতে)" : "")
                + "। সাবমিট করার পর আর পরিবর্তন করা যাবে না।";

        new AlertDialog.Builder(this)
                .setTitle("পরীক্ষা সাবমিট করবেন?")
                .setMessage(msg)
                .setPositiveButton("নিশ্চিত সাবমিট", (d, w) -> submitExamNow())
                .setNegativeButton("ফিরে যান", null)
                .show();
    }

    private void submitExamNow() {
        if (submitted || attemptId == null) return;
        submitted = true;
        if (timer != null) timer.cancel();

        ApiClient.post("/exams/attempts/" + attemptId + "/submit", null, Models.ExamSubmitResponse.class,
                new ApiClient.Callback<Models.ExamSubmitResponse>() {
                    @Override
                    public void onSuccess(Models.ExamSubmitResponse data) {
                        Intent i = new Intent(TakeExamActivity.this, ExamResultActivity.class);
                        i.putExtra("attemptId", attemptId);
                        startActivity(i);
                        finish();
                    }

                    @Override
                    public void onError(String message, int statusCode) {
                        submitted = false;
                        Toast.makeText(TakeExamActivity.this, message, Toast.LENGTH_LONG).show();
                    }
                });
    }

    private static String toBn(int num) {
        return toBn(String.valueOf(num));
    }

    private static String toBn(double num) {
        if (num == Math.floor(num)) return toBn((int) num);
        return toBn(String.valueOf(num));
    }

    private static String toBn(String s) {
        StringBuilder sb = new StringBuilder();
        for (int i = 0; i < s.length(); i++) {
            char c = s.charAt(i);
            if (c >= '0' && c <= '9') sb.append(BN_DIGITS[c - '0']);
            else sb.append(c);
        }
        return sb.toString();
    }

    private int dp(int v) {
        return Math.round(v * getResources().getDisplayMetrics().density);
    }

    private GradientDrawable roundedBox(int fillColor, int strokeColor, int strokePx, int radiusDp) {
        GradientDrawable gd = new GradientDrawable();
        gd.setColor(fillColor);
        gd.setCornerRadius(dp(radiusDp));
        if (strokePx > 0) gd.setStroke(strokePx, strokeColor);
        return gd;
    }

    private GradientDrawable circleBadge(int fillColor, int strokeColor, int strokePx) {
        GradientDrawable gd = new GradientDrawable();
        gd.setShape(GradientDrawable.OVAL);
        gd.setColor(fillColor);
        if (strokePx > 0) gd.setStroke(strokePx, strokeColor);
        return gd;
    }

    private class JumpStripAdapter extends RecyclerView.Adapter<JumpStripAdapter.JVH> {
        @NonNull
        @Override
        public JVH onCreateViewHolder(@NonNull ViewGroup parent, int viewType) {
            TextView tv = new TextView(parent.getContext());
            int size = dp(32);
            RecyclerView.LayoutParams lp = new RecyclerView.LayoutParams(size, size);
            lp.setMarginEnd(dp(6));
            tv.setLayoutParams(lp);
            tv.setGravity(Gravity.CENTER);
            tv.setTextSize(12f);
            tv.setTypeface(null, android.graphics.Typeface.BOLD);
            return new JVH(tv);
        }

        @Override
        public void onBindViewHolder(@NonNull JVH h, int position) {
            Models.ExamQuestion q = questions.get(position);
            boolean dark = ThemeManager.isDarkMode(TakeExamActivity.this);
            h.tv.setText(toBn(position + 1));
            if (q.markedForReview) {
                h.tv.setBackground(roundedBox(
                        Color.parseColor(dark ? "#451A03" : "#FEF3C7"),
                        Color.parseColor("#F59E0B"), dp(1), 8));
                h.tv.setTextColor(Color.parseColor(dark ? "#FDE68A" : "#92400E"));
            } else if (q.selectedOption != null && !q.selectedOption.isEmpty()) {
                h.tv.setBackground(roundedBox(Color.parseColor("#059669"), 0, 0, 8));
                h.tv.setTextColor(Color.WHITE);
            } else {
                h.tv.setBackground(roundedBox(
                        ContextCompat.getColor(TakeExamActivity.this, R.color.bg_surface_elevated),
                        ContextCompat.getColor(TakeExamActivity.this, R.color.bg_card_stroke), dp(1), 8));
                h.tv.setTextColor(ContextCompat.getColor(TakeExamActivity.this, R.color.text_secondary));
            }
            h.tv.setOnClickListener(v -> rvQuestions.smoothScrollToPosition(position));
        }

        @Override
        public int getItemCount() {
            return questions.size();
        }

        class JVH extends RecyclerView.ViewHolder {
            final TextView tv;
            JVH(@NonNull TextView v) {
                super(v);
                this.tv = v;
            }
        }
    }

    private class QuestionsAdapter extends RecyclerView.Adapter<QuestionsAdapter.QVH> {
        @NonNull
        @Override
        public QVH onCreateViewHolder(@NonNull ViewGroup parent, int viewType) {
            View v = LayoutInflater.from(parent.getContext()).inflate(R.layout.item_exam_question, parent, false);
            return new QVH(v);
        }

        @Override
        public void onBindViewHolder(@NonNull QVH h, int position) {
            Models.ExamQuestion q = questions.get(position);
            boolean answered = q.selectedOption != null && !q.selectedOption.isEmpty();

            h.tvNumber.setText("প্রশ্ন " + toBn(position + 1));
            StringBuilder meta = new StringBuilder();
            if (q.topic != null && !q.topic.isEmpty() && !"General".equalsIgnoreCase(q.topic)) {
                meta.append(q.topic).append(" • ");
            }
            meta.append("মান +").append(toBn(q.marks > 0 ? q.marks : 1));
            if (negativeMarking > 0) meta.append(" / -").append(toBn(negativeMarking));
            h.tvMeta.setText(meta.toString());

            // Clear button
            h.btnClear.setVisibility(answered ? View.VISIBLE : View.GONE);
            h.btnClear.setOnClickListener(v -> {
                q.selectedOption = null;
                saveAnswer(q.id, null, null);
                int pos = h.getBindingAdapterPosition();
                if (pos != RecyclerView.NO_POSITION) {
                    notifyItemChanged(pos);
                    jumpStripAdapter.notifyItemChanged(pos);
                }
                updateProgressUi();
            });

            boolean dark = ThemeManager.isDarkMode(TakeExamActivity.this);
            int primaryText = ContextCompat.getColor(TakeExamActivity.this, R.color.text_primary);
            int secondaryText = ContextCompat.getColor(TakeExamActivity.this, R.color.text_secondary);
            int idleBg = ContextCompat.getColor(TakeExamActivity.this, R.color.bg_surface_elevated);
            int idleStroke = ContextCompat.getColor(TakeExamActivity.this, R.color.bg_card_stroke);

            // Flag for review button
            if (q.markedForReview) {
                h.btnFlag.setText("রিভিউতে আছে");
                h.btnFlag.setBackground(roundedBox(
                        Color.parseColor(dark ? "#451A03" : "#FEF3C7"),
                        Color.parseColor("#F59E0B"), dp(1), 8));
                h.btnFlag.setTextColor(Color.parseColor(dark ? "#FDE68A" : "#92400E"));
            } else {
                h.btnFlag.setText("রিভিউ");
                h.btnFlag.setBackground(roundedBox(idleBg, idleStroke, dp(1), 8));
                h.btnFlag.setTextColor(secondaryText);
            }
            h.btnFlag.setOnClickListener(v -> {
                q.markedForReview = !q.markedForReview;
                saveAnswer(q.id, q.selectedOption, q.markedForReview);
                int pos = h.getBindingAdapterPosition();
                if (pos != RecyclerView.NO_POSITION) {
                    notifyItemChanged(pos);
                    jumpStripAdapter.notifyItemChanged(pos);
                }
                updateProgressUi();
            });

            // Question prompt with KaTeX support
            h.mtvPrompt.setTextColorInt(primaryText);
            h.mtvPrompt.setTextSizeSp(15.5f);
            h.mtvPrompt.setBold(true);
            h.mtvPrompt.setMathText(q.prompt != null ? q.prompt : "");

            // MCQ options
            h.optionsContainer.removeAllViews();
            if (q.options != null) {
                for (int i = 0; i < q.options.size(); i++) {
                    Models.ExamOption opt = q.options.get(i);
                    String optId = opt.key != null ? opt.key : String.valueOf(i);
                    String lbl = i < BN_OPTIONS.length ? BN_OPTIONS[i] : String.valueOf((char) ('A' + i));
                    boolean isSelected = optId.equals(q.selectedOption);

                    LinearLayout row = new LinearLayout(TakeExamActivity.this);
                    row.setOrientation(LinearLayout.HORIZONTAL);
                    row.setGravity(Gravity.CENTER_VERTICAL);
                    row.setPadding(dp(12), dp(11), dp(12), dp(11));
                    LinearLayout.LayoutParams rlp = new LinearLayout.LayoutParams(
                            ViewGroup.LayoutParams.MATCH_PARENT,
                            ViewGroup.LayoutParams.WRAP_CONTENT
                    );
                    rlp.bottomMargin = dp(8);
                    row.setLayoutParams(rlp);
                    row.setBackground(isSelected
                            ? roundedBox(
                                    Color.parseColor(dark ? "#1E294D" : "#EEF2FF"),
                                    Color.parseColor(dark ? "#818CF8" : "#4F46E5"), dp(1), 12)
                            : roundedBox(idleBg, idleStroke, dp(1), 12));

                    TextView badge = new TextView(TakeExamActivity.this);
                    LinearLayout.LayoutParams blp = new LinearLayout.LayoutParams(dp(28), dp(28));
                    blp.setMarginEnd(dp(10));
                    badge.setLayoutParams(blp);
                    badge.setGravity(Gravity.CENTER);
                    badge.setText(lbl);
                    badge.setTextSize(12f);
                    badge.setTypeface(null, android.graphics.Typeface.BOLD);
                    if (isSelected) {
                        badge.setBackground(circleBadge(Color.parseColor("#4F46E5"), 0, 0));
                        badge.setTextColor(Color.WHITE);
                    } else {
                        badge.setBackground(circleBadge(
                                ContextCompat.getColor(TakeExamActivity.this, R.color.bg_surface),
                                idleStroke, dp(1)));
                        badge.setTextColor(primaryText);
                    }
                    row.addView(badge);

                    MathTextView mtvOpt = new MathTextView(TakeExamActivity.this);
                    LinearLayout.LayoutParams olp = new LinearLayout.LayoutParams(
                            0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f
                    );
                    mtvOpt.setLayoutParams(olp);
                    mtvOpt.setTextColorInt(isSelected
                            ? Color.parseColor(dark ? "#E0E7FF" : "#1E1B4B")
                            : primaryText);
                    mtvOpt.setTextSizeSp(14.5f);
                    mtvOpt.setBold(isSelected);
                    mtvOpt.setPassThroughTouch(true);
                    mtvOpt.setMathText(opt.text != null ? opt.text : "");
                    row.addView(mtvOpt);

                    row.setOnClickListener(v -> {
                        SoundManager.playSoftTap(TakeExamActivity.this);
                        q.selectedOption = optId;
                        saveAnswer(q.id, optId, null);
                        int pos = h.getBindingAdapterPosition();
                        if (pos != RecyclerView.NO_POSITION) {
                            notifyItemChanged(pos);
                            jumpStripAdapter.notifyItemChanged(pos);
                        }
                        updateProgressUi();
                    });

                    h.optionsContainer.addView(row);
                }
            }
        }

        @Override
        public int getItemCount() {
            return questions.size();
        }

        class QVH extends RecyclerView.ViewHolder {
            final TextView tvNumber, tvMeta, btnClear, btnFlag;
            final MathTextView mtvPrompt;
            final LinearLayout optionsContainer;

            QVH(@NonNull View v) {
                super(v);
                tvNumber = v.findViewById(R.id.tvExamQNumber);
                tvMeta = v.findViewById(R.id.tvExamQMeta);
                btnClear = v.findViewById(R.id.btnExamQClear);
                btnFlag = v.findViewById(R.id.btnExamQFlag);
                mtvPrompt = v.findViewById(R.id.mtvExamPrompt);
                optionsContainer = v.findViewById(R.id.examOptionsContainer);
            }
        }
    }

    @Override
    protected void onDestroy() {
        super.onDestroy();
        if (timer != null) timer.cancel();
    }
}
