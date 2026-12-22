package com.learnix.app.ui.exams;

import android.app.AlertDialog;
import android.content.Intent;
import android.os.Bundle;
import android.os.CountDownTimer;
import android.view.View;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.ProgressBar;
import android.widget.RadioButton;
import android.widget.RadioGroup;
import android.widget.TextView;
import android.widget.Toast;

import androidx.appcompat.app.AppCompatActivity;
import androidx.core.content.ContextCompat;

import com.learnix.app.BuildConfig;
import com.learnix.app.LearnixNativeCore;
import com.learnix.app.R;
import com.learnix.app.core.ApiClient;
import com.learnix.app.core.ForceUpdateManager;
import com.learnix.app.core.UiInsets;
import com.learnix.app.data.Models;

import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;

public class TakeExamActivity extends AppCompatActivity {
    private String attemptId;
    private List<Models.ExamQuestion> questions;
    private int currentIndex = 0;
    private CountDownTimer timer;
    private boolean submitted = false;

    private TextView tvTitle, tvProgress, tvTimer, tvPrompt;
    private RadioGroup rgOptions;
    private ProgressBar loader;
    private LinearLayout questionCard;
    private Button btnPrev, btnNext, btnSubmit;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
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
        tvPrompt = findViewById(R.id.tvQuestionPrompt);
        rgOptions = findViewById(R.id.rgOptions);
        loader = findViewById(R.id.takeExamLoader);
        questionCard = findViewById(R.id.questionCard);
        btnPrev = findViewById(R.id.btnPrevQ);
        btnNext = findViewById(R.id.btnNextQ);
        btnSubmit = findViewById(R.id.btnSubmitExam);

        String examId = getIntent().getStringExtra("examId");
        String examTitle = getIntent().getStringExtra("examTitle");
        if (examTitle != null) tvTitle.setText(examTitle);

        btnPrev.setOnClickListener(v -> {
            if (currentIndex > 0) {
                currentIndex--;
                renderQuestion();
            }
        });
        btnNext.setOnClickListener(v -> {
            if (questions != null && currentIndex < questions.size() - 1) {
                currentIndex++;
                renderQuestion();
            }
        });
        btnSubmit.setOnClickListener(v -> confirmSubmit());

        startExam(examId);
    }

    private void startExam(String examId) {
        ApiClient.post("/exams/" + examId + "/start", null, Models.ExamStartResponse.class,
                new ApiClient.Callback<Models.ExamStartResponse>() {
                    @Override
                    public void onSuccess(Models.ExamStartResponse data) {
                        loader.setVisibility(View.GONE);
                        if (data == null || data.questions == null || data.questions.isEmpty()) {
                            Toast.makeText(TakeExamActivity.this, "No questions in this exam.", Toast.LENGTH_SHORT).show();
                            finish();
                            return;
                        }
                        attemptId = data.attemptId;
                        questions = data.questions;
                        if (data.exam != null && data.exam.title != null) tvTitle.setText(data.exam.title);
                        questionCard.setVisibility(View.VISIBLE);
                        startTimer(Math.max(30, data.remainingSeconds));
                        renderQuestion();
                    }

                    @Override
                    public void onError(String message, int statusCode) {
                        loader.setVisibility(View.GONE);
                        Toast.makeText(TakeExamActivity.this, message, Toast.LENGTH_LONG).show();
                        finish();
                    }
                });
    }

    private void startTimer(int seconds) {
        if (timer != null) timer.cancel();
        timer = new CountDownTimer(seconds * 1000L, 1000L) {
            @Override
            public void onTick(long millisUntilFinished) {
                long sec = millisUntilFinished / 1000L;
                tvTimer.setText(String.format(Locale.US, "%02d:%02d", sec / 60, sec % 60));
            }

            @Override
            public void onFinish() {
                tvTimer.setText("00:00");
                submitExamNow();
            }
        }.start();
    }

    private void renderQuestion() {
        Models.ExamQuestion q = questions.get(currentIndex);
        tvProgress.setText("Question " + (currentIndex + 1) + " of " + questions.size());
        tvPrompt.setText((currentIndex + 1) + ". " + q.prompt);

        rgOptions.setOnCheckedChangeListener(null);
        rgOptions.removeAllViews();

        if (q.options != null) {
            for (int i = 0; i < q.options.size(); i++) {
                Models.ExamOption opt = q.options.get(i);
                RadioButton rb = new RadioButton(this);
                rb.setId(View.generateViewId());
                rb.setTag(opt.key);
                rb.setText(opt.key + ".  " + opt.text);
                rb.setTextColor(ContextCompat.getColor(this, R.color.text_primary));
                rb.setTextSize(14f);
                rb.setPadding(16, 20, 16, 20);
                rb.setBackgroundResource(R.drawable.bg_input_field);
                RadioGroup.LayoutParams lp = new RadioGroup.LayoutParams(
                        RadioGroup.LayoutParams.MATCH_PARENT,
                        RadioGroup.LayoutParams.WRAP_CONTENT
                );
                lp.bottomMargin = 18;
                rb.setLayoutParams(lp);
                if (opt.key != null && opt.key.equals(q.selectedOption)) {
                    rb.setChecked(true);
                }
                rgOptions.addView(rb);
            }
        }

        rgOptions.setOnCheckedChangeListener((group, checkedId) -> {
            RadioButton selected = group.findViewById(checkedId);
            if (selected != null && selected.getTag() != null) {
                String optionKey = selected.getTag().toString();
                q.selectedOption = optionKey;
                saveAnswer(q.id, optionKey);
            }
        });

        btnPrev.setEnabled(currentIndex > 0);
        btnNext.setEnabled(currentIndex < questions.size() - 1);
    }

    private void saveAnswer(String questionId, String selectedOption) {
        if (attemptId == null) return;
        Map<String, Object> body = new HashMap<>();
        body.put("questionId", questionId);
        body.put("selectedOption", selectedOption);
        ApiClient.put("/exams/attempts/" + attemptId + "/answer", body, Void.class, new ApiClient.Callback<Void>() {
            @Override public void onSuccess(Void data) {}
            @Override public void onError(String message, int statusCode) {}
        });
    }

    private void confirmSubmit() {
        new AlertDialog.Builder(this)
                .setTitle("Submit Examination?")
                .setMessage("Are you sure you want to submit your answers now?")
                .setPositiveButton("Submit", (d, w) -> submitExamNow())
                .setNegativeButton("Cancel", null)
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

    @Override
    protected void onDestroy() {
        super.onDestroy();
        if (timer != null) timer.cancel();
    }
}
