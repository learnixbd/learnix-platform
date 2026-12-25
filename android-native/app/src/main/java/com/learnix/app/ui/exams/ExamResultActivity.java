package com.learnix.app.ui.exams;

import android.os.Bundle;
import android.widget.ImageButton;
import android.widget.LinearLayout;
import android.widget.TextView;
import android.widget.Toast;

import androidx.appcompat.app.AppCompatActivity;
import androidx.core.content.ContextCompat;

import com.learnix.app.BuildConfig;
import com.learnix.app.LearnixNativeCore;
import com.learnix.app.R;
import com.learnix.app.core.ApiClient;
import com.learnix.app.core.ForceUpdateManager;
import com.learnix.app.core.ThemeManager;
import com.learnix.app.core.UiInsets;
import com.learnix.app.data.Models;
import com.learnix.app.ui.widget.MathTextView;

public class ExamResultActivity extends AppCompatActivity {
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        ThemeManager.applySavedTheme(this);
        super.onCreate(savedInstanceState);
        UiInsets.setupEdgeToEdge(this);
        UiInsets.enableScreenProtection(this);
        LearnixNativeCore.verifyOrDie(this, BuildConfig.DEBUG);
        ForceUpdateManager.setCurrentActivity(this);

        setContentView(R.layout.activity_exam_result);
        UiInsets.applyTopInset(findViewById(R.id.resultTopBar));

        ImageButton btnBack = findViewById(R.id.btnResultBack);
        btnBack.setOnClickListener(v -> finish());

        TextView tvBadge = findViewById(R.id.tvResultBadge);
        TextView tvScore = findViewById(R.id.tvResultScore);
        TextView tvStats = findViewById(R.id.tvResultStats);
        LinearLayout reviewContainer = findViewById(R.id.reviewListContainer);

        String attemptId = getIntent().getStringExtra("attemptId");
        if (attemptId == null) {
            finish();
            return;
        }

        ApiClient.get("/exams/attempts/" + attemptId + "/result", Models.ExamResultResponse.class,
                new ApiClient.Callback<Models.ExamResultResponse>() {
                    @Override
                    public void onSuccess(Models.ExamResultResponse data) {
                        if (data == null || data.attempt == null) return;
                        Models.ExamResultAttempt a = data.attempt;
                        tvBadge.setText(a.passed ? "PASSED" : "NEEDS PRACTICE");
                        tvBadge.setTextColor(ContextCompat.getColor(ExamResultActivity.this,
                                a.passed ? R.color.accent_emerald : R.color.accent_rose));
                        tvScore.setText(a.score + " / " + a.maxScore);
                        tvStats.setText("Accuracy: " + a.accuracyPercent + "%  ·  Correct: " + a.correctCount
                                + "  ·  Wrong: " + a.incorrectCount + "  ·  Skipped: " + a.unansweredCount);

                        reviewContainer.removeAllViews();
                        if (data.review != null) {
                            int idx = 1;
                            for (Models.ExamReviewItem item : data.review) {
                                LinearLayout card = new LinearLayout(ExamResultActivity.this);
                                card.setOrientation(LinearLayout.VERTICAL);
                                card.setBackgroundResource(R.drawable.bg_card_surface);
                                card.setPadding(32, 28, 32, 28);
                                LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(
                                        LinearLayout.LayoutParams.MATCH_PARENT,
                                        LinearLayout.LayoutParams.WRAP_CONTENT
                                );
                                lp.bottomMargin = 20;
                                card.setLayoutParams(lp);

                                MathTextView qTitle = new MathTextView(ExamResultActivity.this);
                                qTitle.setTextColorInt(ContextCompat.getColor(ExamResultActivity.this, R.color.text_primary));
                                qTitle.setTextSizeSp(14.5f);
                                qTitle.setBold(true);
                                qTitle.setMathText(idx++ + ". " + (item.prompt != null ? item.prompt : ""));
                                card.addView(qTitle);

                                TextView ansLine = new TextView(ExamResultActivity.this);
                                ansLine.setText("Your answer: " + (item.selectedOption != null ? item.selectedOption : "Skipped")
                                        + "   ·   Correct: " + item.correctOption);
                                ansLine.setTextColor(ContextCompat.getColor(ExamResultActivity.this,
                                        item.isCorrect ? R.color.accent_emerald : R.color.accent_rose));
                                ansLine.setTextSize(12f);
                                ansLine.setPadding(0, 10, 0, 6);
                                card.addView(ansLine);

                                if (item.explanation != null && !item.explanation.isEmpty()) {
                                    MathTextView exp = new MathTextView(ExamResultActivity.this);
                                    exp.setTextColorInt(ContextCompat.getColor(ExamResultActivity.this, R.color.text_secondary));
                                    exp.setTextSizeSp(12.5f);
                                    exp.setMathText(item.explanation);
                                    card.addView(exp);
                                }
                                reviewContainer.addView(card);
                            }
                        }
                    }

                    @Override
                    public void onError(String message, int statusCode) {
                        Toast.makeText(ExamResultActivity.this, message, Toast.LENGTH_LONG).show();
                    }
                });
    }
}
