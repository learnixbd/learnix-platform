package com.learnix.app.ui.course;

import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.view.LayoutInflater;
import android.view.View;
import android.widget.Button;
import android.widget.EditText;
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
import com.learnix.app.core.ForceUpdateManager;
import com.learnix.app.core.UiInsets;
import com.learnix.app.data.Models;
import com.learnix.app.ui.auth.AuthActivity;
import com.learnix.app.ui.exams.TakeExamActivity;
import com.learnix.app.ui.player.VideoPlayerActivity;

import java.util.HashMap;
import java.util.List;
import java.util.Map;

public class CourseDetailActivity extends AppCompatActivity {
    private String slug;
    private Models.CourseDetail course;
    private String appliedCouponCode = null;
    private int selectedSubjectIdx = 0;
    private String selectedSubTab = "class"; // class | note | exam

    private ProgressBar detailProgress;
    private ScrollView detailScroll;
    private TextView tvDetailBarTitle, tvDetailTitle, tvDetailInstructor, tvDetailMeta, tvDetailDesc, tvDetailPrice;
    private TextView tvEnrolledBadge, tvCouponStatus;
    private ImageView ivDetailCover;
    private LinearLayout couponRow, curriculumContainer;
    private EditText etCouponCode;
    private Button btnApplyCoupon, btnEnroll;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        UiInsets.setupEdgeToEdge(this);
        UiInsets.enableScreenProtection(this);
        LearnixNativeCore.verifyOrDie(this, BuildConfig.DEBUG);
        ForceUpdateManager.setCurrentActivity(this);

        setContentView(R.layout.activity_course_detail);
        UiInsets.applyTopInset(findViewById(R.id.detailTopBar));
        UiInsets.applyBottomInset(findViewById(R.id.detailScroll));

        slug = getIntent().getStringExtra("slug");
        String initialTitle = getIntent().getStringExtra("title");

        ImageButton btnBack = findViewById(R.id.btnDetailBack);
        btnBack.setOnClickListener(v -> finish());

        detailProgress = findViewById(R.id.detailProgress);
        detailScroll = findViewById(R.id.detailScroll);
        tvDetailBarTitle = findViewById(R.id.tvDetailBarTitle);
        tvDetailTitle = findViewById(R.id.tvDetailTitle);
        tvDetailInstructor = findViewById(R.id.tvDetailInstructor);
        tvDetailMeta = findViewById(R.id.tvDetailMeta);
        tvDetailDesc = findViewById(R.id.tvDetailDesc);
        tvDetailPrice = findViewById(R.id.tvDetailPrice);
        tvEnrolledBadge = findViewById(R.id.tvEnrolledBadge);
        tvCouponStatus = findViewById(R.id.tvCouponStatus);
        ivDetailCover = findViewById(R.id.ivDetailCover);
        couponRow = findViewById(R.id.couponRow);
        curriculumContainer = findViewById(R.id.curriculumContainer);
        etCouponCode = findViewById(R.id.etCouponCode);
        btnApplyCoupon = findViewById(R.id.btnApplyCoupon);
        btnEnroll = findViewById(R.id.btnEnroll);

        if (initialTitle != null) tvDetailBarTitle.setText(initialTitle);

        btnApplyCoupon.setOnClickListener(v -> validateCoupon());
        btnEnroll.setOnClickListener(v -> handleEnroll());

        loadCourse();
    }

    @Override
    protected void onResume() {
        super.onResume();
        ForceUpdateManager.setCurrentActivity(this);
    }

    private void loadCourse() {
        if (slug == null || slug.isEmpty()) {
            finish();
            return;
        }
        detailProgress.setVisibility(View.VISIBLE);
        detailScroll.setVisibility(View.GONE);

        ApiClient.get("/courses/" + slug, Models.CourseDetailResponse.class, new ApiClient.Callback<Models.CourseDetailResponse>() {
            @Override
            public void onSuccess(Models.CourseDetailResponse data) {
                detailProgress.setVisibility(View.GONE);
                if (data == null || data.course == null) {
                    Toast.makeText(CourseDetailActivity.this, "Course not found", Toast.LENGTH_SHORT).show();
                    finish();
                    return;
                }
                course = data.course;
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
        detailScroll.setVisibility(View.VISIBLE);
        tvDetailBarTitle.setText(course.title);
        tvDetailTitle.setText(course.title);
        tvDetailInstructor.setText("By " + course.instructorName + (course.instructorTitle != null ? " · " + course.instructorTitle : ""));
        StringBuilder meta = new StringBuilder();
        if (course.className != null && !course.className.isEmpty()) {
            meta.append(course.className).append(" · ");
        }
        if (course.batchName != null && !course.batchName.isEmpty()) {
            meta.append(course.batchName).append(" · ");
        }
        meta.append(course.totalLessons).append(" lessons · ").append(Models.formatDuration(course.totalDurationSec));
        if (course.level != null && !course.level.isEmpty()) {
            meta.append(" · ").append(course.level);
        }
        tvDetailMeta.setText(meta.toString());
        tvDetailDesc.setText(course.description != null ? course.description : course.subtitle);
        tvDetailPrice.setText(Models.formatPrice(course.priceCents));

        Glide.with(this)
                .load(ApiClient.resolveUrl(course.coverUrl != null ? course.coverUrl : course.thumbnailUrl))
                .centerCrop()
                .placeholder(R.color.bg_surface_elevated)
                .into(ivDetailCover);

        if (course.isEnrolled) {
            tvEnrolledBadge.setVisibility(View.VISIBLE);
            couponRow.setVisibility(View.GONE);
            btnEnroll.setText("Enrolled — Start Watching");
        } else {
            tvEnrolledBadge.setVisibility(View.GONE);
            couponRow.setVisibility(View.GONE);
            String priceLabel = course.priceCents > 0 ? Models.formatPrice(course.priceCents) : "৳0";
            btnEnroll.setText("Buy Now · " + priceLabel);
        }

        renderCurriculum();
    }

    private void renderCurriculum() {
        curriculumContainer.removeAllViews();
        LayoutInflater inflater = LayoutInflater.from(this);

        if (course.subjects != null && !course.subjects.isEmpty()) {
            if (selectedSubjectIdx >= course.subjects.size()) selectedSubjectIdx = 0;

            // Horizontal Subject Chips
            HorizontalScrollView hsv = new HorizontalScrollView(this);
            hsv.setHorizontalScrollBarEnabled(false);
            LinearLayout subRow = new LinearLayout(this);
            subRow.setOrientation(LinearLayout.HORIZONTAL);
            subRow.setPadding(0, 6, 0, 12);

            for (int i = 0; i < course.subjects.size(); i++) {
                final int idx = i;
                Models.CourseSubject sub = course.subjects.get(i);
                TextView chip = new TextView(this);
                chip.setText(sub.name);
                chip.setTextSize(13f);
                chip.setPadding(28, 16, 28, 16);
                LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(
                        LinearLayout.LayoutParams.WRAP_CONTENT, LinearLayout.LayoutParams.WRAP_CONTENT);
                lp.setMarginEnd(14);
                chip.setLayoutParams(lp);
                if (i == selectedSubjectIdx) {
                    chip.setBackgroundResource(R.drawable.bg_gradient_primary);
                    chip.setTextColor(ContextCompat.getColor(this, R.color.white));
                } else {
                    chip.setBackgroundResource(R.drawable.bg_card_surface);
                    chip.setTextColor(ContextCompat.getColor(this, R.color.text_primary));
                }
                chip.setOnClickListener(v -> {
                    selectedSubjectIdx = idx;
                    selectedSubTab = "class";
                    renderCurriculum();
                });
                subRow.addView(chip);
            }
            hsv.addView(subRow);
            curriculumContainer.addView(hsv);

            Models.CourseSubject activeSub = course.subjects.get(selectedSubjectIdx);

            // Sub-tabs: Class | Note | Exam
            LinearLayout tabRow = new LinearLayout(this);
            tabRow.setOrientation(LinearLayout.HORIZONTAL);
            tabRow.setPadding(0, 4, 0, 14);
            String[][] tabs = new String[][]{
                    {"class", "Class (" + (activeSub.chapters != null ? activeSub.chapters.size() : 0) + ")"},
                    {"note", "Note (" + (activeSub.notes != null ? activeSub.notes.size() : 0) + ")"},
                    {"exam", "Exam (" + (activeSub.exams != null ? activeSub.exams.size() : 0) + ")"},
            };
            for (String[] t : tabs) {
                final String key = t[0];
                TextView tabBtn = new TextView(this);
                tabBtn.setText(t[1]);
                tabBtn.setTextSize(12f);
                tabBtn.setPadding(24, 14, 24, 14);
                LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(
                        LinearLayout.LayoutParams.WRAP_CONTENT, LinearLayout.LayoutParams.WRAP_CONTENT);
                lp.setMarginEnd(12);
                tabBtn.setLayoutParams(lp);
                if (key.equals(selectedSubTab)) {
                    tabBtn.setBackgroundResource(R.drawable.bg_gradient_primary);
                    tabBtn.setTextColor(ContextCompat.getColor(this, R.color.white));
                } else {
                    tabBtn.setBackgroundResource(R.drawable.bg_input_field);
                    tabBtn.setTextColor(ContextCompat.getColor(this, R.color.text_secondary));
                }
                tabBtn.setOnClickListener(v -> {
                    selectedSubTab = key;
                    renderCurriculum();
                });
                tabRow.addView(tabBtn);
            }
            curriculumContainer.addView(tabRow);

            if ("class".equals(selectedSubTab)) {
                renderChaptersList(inflater, activeSub.chapters);
            } else if ("note".equals(selectedSubTab)) {
                if (activeSub.notes == null || activeSub.notes.isEmpty()) {
                    addEmptyMessage("No notes added for " + activeSub.name + " yet.");
                } else {
                    for (Models.CourseNote n : activeSub.notes) {
                        View row = inflater.inflate(R.layout.item_lesson_row, curriculumContainer, false);
                        ImageView ivState = row.findViewById(R.id.ivLessonState);
                        TextView tvTitle = row.findViewById(R.id.tvLessonTitle);
                        TextView tvMeta = row.findViewById(R.id.tvLessonMeta);
                        TextView btnAction = row.findViewById(R.id.btnLessonAction);

                        tvTitle.setText(n.title);
                        tvMeta.setText(n.topic != null && !n.topic.isEmpty() ? n.topic : "Lecture Note / PDF");
                        if (!n.locked && n.fileUrl != null && !n.fileUrl.isEmpty()) {
                            ivState.setImageResource(R.drawable.ic_play);
                            btnAction.setText("Open");
                            btnAction.setBackgroundResource(R.drawable.bg_gradient_primary);
                            row.setOnClickListener(v -> {
                                String resolved = ApiClient.resolveUrl(n.fileUrl);
                                startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(resolved)));
                            });
                        } else {
                            ivState.setImageResource(R.drawable.ic_lock);
                            btnAction.setText(n.locked ? "Locked" : "Note");
                            btnAction.setBackgroundResource(R.drawable.bg_input_field);
                        }
                        curriculumContainer.addView(row);
                    }
                }
            } else if ("exam".equals(selectedSubTab)) {
                if (activeSub.exams == null || activeSub.exams.isEmpty()) {
                    addEmptyMessage("No exams added for " + activeSub.name + " yet.");
                } else {
                    for (Models.ExamSummary ex : activeSub.exams) {
                        View row = inflater.inflate(R.layout.item_lesson_row, curriculumContainer, false);
                        ImageView ivState = row.findViewById(R.id.ivLessonState);
                        TextView tvTitle = row.findViewById(R.id.tvLessonTitle);
                        TextView tvMeta = row.findViewById(R.id.tvLessonMeta);
                        TextView btnAction = row.findViewById(R.id.btnLessonAction);

                        ivState.setImageResource(R.drawable.ic_play);
                        tvTitle.setText(ex.title);
                        tvMeta.setText(ex.questionCount + " Qs · " + ex.durationMinutes + " min");
                        btnAction.setText("Exam");
                        btnAction.setBackgroundResource(R.drawable.bg_gradient_primary);
                        row.setOnClickListener(v -> {
                            Intent i = new Intent(this, TakeExamActivity.class);
                            i.putExtra("examId", ex.id);
                            i.putExtra("examTitle", ex.title);
                            startActivity(i);
                        });
                        curriculumContainer.addView(row);
                    }
                }
            }
            return;
        }

        renderChaptersList(inflater, course.chapters);
    }

    private void renderChaptersList(LayoutInflater inflater, List<Models.Chapter> chapters) {
        if (chapters == null || chapters.isEmpty()) {
            addEmptyMessage("No classes uploaded yet.");
            return;
        }
        for (Models.Chapter ch : chapters) {
            TextView chHeader = new TextView(this);
            chHeader.setText(ch.title);
            chHeader.setTextColor(ContextCompat.getColor(this, R.color.brand_violet));
            chHeader.setTextSize(14f);
            chHeader.setPadding(0, 18, 0, 10);
            curriculumContainer.addView(chHeader);

            if (ch.lessons != null) {
                for (Models.Lesson l : ch.lessons) {
                    View row = inflater.inflate(R.layout.item_lesson_row, curriculumContainer, false);
                    ImageView ivState = row.findViewById(R.id.ivLessonState);
                    TextView tvTitle = row.findViewById(R.id.tvLessonTitle);
                    TextView tvMeta = row.findViewById(R.id.tvLessonMeta);
                    TextView btnAction = row.findViewById(R.id.btnLessonAction);

                    String lecPrefix = l.lectureNumber > 0 ? "L-" + l.lectureNumber + " · " : "";
                    tvTitle.setText(lecPrefix + l.title);
                    StringBuilder meta = new StringBuilder();
                    if (l.topic != null && !l.topic.isEmpty()) meta.append(l.topic).append(" · ");
                    if (l.isDemo) meta.append("FREE DEMO · ");
                    else if (l.completed) meta.append("COMPLETED · ");
                    meta.append(Models.formatDuration(l.durationSec));
                    tvMeta.setText(meta.toString());

                    if (l.canWatch || l.isDemo || course.isEnrolled) {
                        ivState.setImageResource(R.drawable.ic_play);
                        btnAction.setText("Watch");
                        btnAction.setBackgroundResource(R.drawable.bg_gradient_primary);
                        row.setOnClickListener(v -> openPlayer(l));
                    } else {
                        ivState.setImageResource(R.drawable.ic_lock);
                        btnAction.setText("Locked");
                        btnAction.setBackgroundResource(R.drawable.bg_input_field);
                        row.setOnClickListener(v -> Toast.makeText(this, "Enroll in this course to unlock premium lessons.", Toast.LENGTH_SHORT).show());
                    }
                    curriculumContainer.addView(row);
                }
            }
        }
    }

    private void addEmptyMessage(String text) {
        TextView tv = new TextView(this);
        tv.setText(text);
        tv.setTextColor(ContextCompat.getColor(this, R.color.text_secondary));
        tv.setTextSize(13f);
        tv.setPadding(0, 20, 0, 20);
        curriculumContainer.addView(tv);
    }

    private void openPlayer(Models.Lesson lesson) {
        Intent i = new Intent(this, VideoPlayerActivity.class);
        i.putExtra("lessonId", lesson.id);
        i.putExtra("lessonTitle", lesson.title);
        startActivity(i);
    }

    private void validateCoupon() {
        if (!ApiClient.isLoggedIn()) {
            startActivity(new Intent(this, AuthActivity.class));
            return;
        }
        String code = etCouponCode.getText().toString().trim();
        if (code.isEmpty() || course == null) return;

        Map<String, Object> body = new HashMap<>();
        body.put("courseId", course.id);
        body.put("code", code);

        ApiClient.post("/coupons/validate", body, Models.CouponValidateResponse.class, new ApiClient.Callback<Models.CouponValidateResponse>() {
            @Override
            public void onSuccess(Models.CouponValidateResponse data) {
                if (data != null && data.valid) {
                    appliedCouponCode = data.code;
                    tvDetailPrice.setText(Models.formatPrice(data.finalCents));
                    tvCouponStatus.setText("Coupon applied! Saved " + Models.formatPrice(data.discountCents));
                    tvCouponStatus.setTextColor(ContextCompat.getColor(CourseDetailActivity.this, R.color.accent_emerald));
                    tvCouponStatus.setVisibility(View.VISIBLE);
                    btnEnroll.setText("Enroll Now · " + Models.formatPrice(data.finalCents));
                } else {
                    appliedCouponCode = null;
                    tvCouponStatus.setText(data != null && data.message != null ? data.message : "Invalid coupon");
                    tvCouponStatus.setTextColor(ContextCompat.getColor(CourseDetailActivity.this, R.color.accent_rose));
                    tvCouponStatus.setVisibility(View.VISIBLE);
                }
            }

            @Override
            public void onError(String message, int statusCode) {
                appliedCouponCode = null;
                tvCouponStatus.setText(message);
                tvCouponStatus.setTextColor(ContextCompat.getColor(CourseDetailActivity.this, R.color.accent_rose));
                tvCouponStatus.setVisibility(View.VISIBLE);
            }
        });
    }

    private void handleEnroll() {
        if (course == null) return;
        if (course.isEnrolled) {
            if (course.chapters != null && !course.chapters.isEmpty()
                    && course.chapters.get(0).lessons != null && !course.chapters.get(0).lessons.isEmpty()) {
                openPlayer(course.chapters.get(0).lessons.get(0));
            }
            return;
        }
        if (!ApiClient.isLoggedIn()) {
            startActivity(new Intent(this, AuthActivity.class));
            return;
        }

        showCheckoutDialog();
    }

    private void showCheckoutDialog() {
        if (course == null) return;
        float d = getResources().getDisplayMetrics().density;
        int p = (int) (18 * d);

        LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setPadding(p, p, p, (int) (8 * d));

        TextView tvCourseName = new TextView(this);
        tvCourseName.setText(course.title);
        tvCourseName.setTextSize(16f);
        tvCourseName.setTypeface(null, android.graphics.Typeface.BOLD);
        tvCourseName.setTextColor(ContextCompat.getColor(this, R.color.text_primary));
        root.addView(tvCourseName);

        TextView tvCourseMeta = new TextView(this);
        tvCourseMeta.setText(course.instructorName + " · " + course.totalLessons + " lessons");
        tvCourseMeta.setTextSize(12f);
        tvCourseMeta.setTextColor(ContextCompat.getColor(this, R.color.text_secondary));
        tvCourseMeta.setPadding(0, (int) (4 * d), 0, (int) (14 * d));
        root.addView(tvCourseMeta);

        TextView tvCouponLabel = new TextView(this);
        tvCouponLabel.setText("Have a Coupon Code?");
        tvCouponLabel.setTextSize(12f);
        tvCouponLabel.setTypeface(null, android.graphics.Typeface.BOLD);
        tvCouponLabel.setTextColor(ContextCompat.getColor(this, R.color.text_primary));
        root.addView(tvCouponLabel);

        LinearLayout cRow = new LinearLayout(this);
        cRow.setOrientation(LinearLayout.HORIZONTAL);
        cRow.setPadding(0, (int) (6 * d), 0, (int) (6 * d));

        EditText etModalCoupon = new EditText(this);
        etModalCoupon.setHint("Enter coupon code");
        etModalCoupon.setSingleLine(true);
        etModalCoupon.setTextSize(13f);
        if (appliedCouponCode != null) etModalCoupon.setText(appliedCouponCode);
        LinearLayout.LayoutParams etLp = new LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f);
        etLp.setMarginEnd((int) (8 * d));
        etModalCoupon.setLayoutParams(etLp);
        cRow.addView(etModalCoupon);

        Button btnModalApply = new Button(this);
        btnModalApply.setText("Apply");
        btnModalApply.setAllCaps(false);
        cRow.addView(btnModalApply);
        root.addView(cRow);

        TextView tvModalCouponMsg = new TextView(this);
        tvModalCouponMsg.setTextSize(12f);
        tvModalCouponMsg.setVisibility(View.GONE);
        root.addView(tvModalCouponMsg);

        final int[] finalCentsHolder = new int[]{course.priceCents};
        final int[] discountCentsHolder = new int[]{0};

        TextView tvSummary = new TextView(this);
        tvSummary.setTextSize(13f);
        tvSummary.setTextColor(ContextCompat.getColor(this, R.color.text_primary));
        tvSummary.setPadding(0, (int) (12 * d), 0, (int) (8 * d));
        Runnable refreshSummary = () -> {
            String orig = course.priceCents > 0 ? Models.formatPrice(course.priceCents) : "৳0";
            String fin = finalCentsHolder[0] > 0 ? Models.formatPrice(finalCentsHolder[0]) : "৳0";
            StringBuilder sb = new StringBuilder();
            sb.append("Course Price: ").append(orig);
            if (discountCentsHolder[0] > 0) {
                sb.append("\nCoupon Discount: -").append(Models.formatPrice(discountCentsHolder[0]));
            }
            sb.append("\nTotal Payable: ").append(fin);
            if (finalCentsHolder[0] == 0) {
                sb.append("\n\nInstant Unlock Active — Confirm to auto-purchase at ৳0.");
            }
            tvSummary.setText(sb.toString());
        };
        refreshSummary.run();
        root.addView(tvSummary);

        androidx.appcompat.app.AlertDialog dialog = new androidx.appcompat.app.AlertDialog.Builder(this)
                .setTitle("Course Checkout & Payment")
                .setView(root)
                .setNegativeButton("Cancel", null)
                .setPositiveButton("Confirm Purchase", null)
                .create();

        btnModalApply.setOnClickListener(v -> {
            String code = etModalCoupon.getText().toString().trim();
            if (code.isEmpty()) return;
            btnModalApply.setEnabled(false);
            Map<String, Object> body = new HashMap<>();
            body.put("courseId", course.id);
            body.put("code", code);
            ApiClient.post("/coupons/validate", body, Models.CouponValidateResponse.class, new ApiClient.Callback<Models.CouponValidateResponse>() {
                @Override
                public void onSuccess(Models.CouponValidateResponse data) {
                    btnModalApply.setEnabled(true);
                    if (data != null && data.valid) {
                        appliedCouponCode = data.code;
                        finalCentsHolder[0] = data.finalCents;
                        discountCentsHolder[0] = data.discountCents;
                        tvModalCouponMsg.setText("Coupon " + data.code + " applied!");
                        tvModalCouponMsg.setTextColor(ContextCompat.getColor(CourseDetailActivity.this, R.color.accent_emerald));
                        tvModalCouponMsg.setVisibility(View.VISIBLE);
                        refreshSummary.run();
                    } else {
                        appliedCouponCode = null;
                        tvModalCouponMsg.setText(data != null && data.message != null ? data.message : "Invalid coupon");
                        tvModalCouponMsg.setTextColor(ContextCompat.getColor(CourseDetailActivity.this, R.color.accent_rose));
                        tvModalCouponMsg.setVisibility(View.VISIBLE);
                    }
                }

                @Override
                public void onError(String message, int statusCode) {
                    btnModalApply.setEnabled(true);
                    appliedCouponCode = null;
                    tvModalCouponMsg.setText(message);
                    tvModalCouponMsg.setTextColor(ContextCompat.getColor(CourseDetailActivity.this, R.color.accent_rose));
                    tvModalCouponMsg.setVisibility(View.VISIBLE);
                }
            });
        });

        dialog.setOnShowListener(dInterface -> {
            Button posBtn = dialog.getButton(androidx.appcompat.app.AlertDialog.BUTTON_POSITIVE);
            posBtn.setOnClickListener(v -> {
                posBtn.setEnabled(false);
                posBtn.setText("Processing...");
                Map<String, Object> body = new HashMap<>();
                body.put("courseId", course.id);
                if (appliedCouponCode != null) {
                    body.put("couponCode", appliedCouponCode);
                }
                ApiClient.post("/coupons/checkout", body, Models.CheckoutResponse.class, new ApiClient.Callback<Models.CheckoutResponse>() {
                    @Override
                    public void onSuccess(Models.CheckoutResponse data) {
                        dialog.dismiss();
                        Toast.makeText(CourseDetailActivity.this, "Purchase confirmed! All lessons unlocked.", Toast.LENGTH_LONG).show();
                        loadCourse();
                    }

                    @Override
                    public void onError(String message, int statusCode) {
                        posBtn.setEnabled(true);
                        posBtn.setText("Confirm Purchase");
                        Toast.makeText(CourseDetailActivity.this, message, Toast.LENGTH_LONG).show();
                    }
                });
            });
        });

        dialog.show();
    }
}
