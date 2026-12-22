package com.learnix.app.ui.course;

import android.content.Intent;
import android.os.Bundle;
import android.view.LayoutInflater;
import android.view.View;
import android.widget.Button;
import android.widget.EditText;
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
import com.learnix.app.ui.player.VideoPlayerActivity;

import java.util.HashMap;
import java.util.Map;

public class CourseDetailActivity extends AppCompatActivity {
    private String slug;
    private Models.CourseDetail course;
    private String appliedCouponCode = null;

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
        tvDetailMeta.setText(course.totalLessons + " lessons · " + Models.formatDuration(course.totalDurationSec)
                + " · " + (course.level != null ? course.level : "All Levels") + " · BSA Encrypted");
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
            couponRow.setVisibility(course.isPremium && course.priceCents > 0 ? View.VISIBLE : View.GONE);
            btnEnroll.setText(course.priceCents > 0 ? "Enroll Now · " + Models.formatPrice(course.priceCents) : "Enroll Free");
        }

        curriculumContainer.removeAllViews();
        LayoutInflater inflater = LayoutInflater.from(this);
        if (course.chapters != null) {
            for (Models.Chapter ch : course.chapters) {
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

                        tvTitle.setText(l.title);
                        String badge = l.isDemo ? "FREE DEMO · " : (l.completed ? "COMPLETED · " : "");
                        tvMeta.setText(badge + Models.formatDuration(l.durationSec));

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

        btnEnroll.setEnabled(false);
        Map<String, Object> body = new HashMap<>();
        body.put("courseId", course.id);
        if (appliedCouponCode != null) {
            body.put("couponCode", appliedCouponCode);
        }

        ApiClient.post("/coupons/checkout", body, Models.CheckoutResponse.class, new ApiClient.Callback<Models.CheckoutResponse>() {
            @Override
            public void onSuccess(Models.CheckoutResponse data) {
                btnEnroll.setEnabled(true);
                Toast.makeText(CourseDetailActivity.this, "Enrollment confirmed! All lessons unlocked.", Toast.LENGTH_LONG).show();
                loadCourse();
            }

            @Override
            public void onError(String message, int statusCode) {
                btnEnroll.setEnabled(true);
                Toast.makeText(CourseDetailActivity.this, message, Toast.LENGTH_LONG).show();
            }
        });
    }
}
