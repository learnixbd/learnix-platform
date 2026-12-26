package com.learnix.app.ui.course;

import android.content.Intent;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.os.Bundle;
import android.text.TextUtils;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.widget.FrameLayout;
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
import com.bumptech.glide.load.resource.bitmap.CenterCrop;
import com.bumptech.glide.load.resource.bitmap.RoundedCorners;
import com.learnix.app.BuildConfig;
import com.learnix.app.LearnixNativeCore;
import com.learnix.app.R;
import com.learnix.app.core.ApiClient;
import com.learnix.app.core.ForceUpdateManager;
import com.learnix.app.core.ThemeManager;
import com.learnix.app.core.UiInsets;
import com.learnix.app.data.Models;

import java.util.ArrayList;
import java.util.List;

/**
 * Dedicated Creator / Teacher Courses Screen (Matches Reference Image 2):
 * - Large circular brand/teacher badge + Bold Name + "X courses · Y lessons" + Share button
 * - Horizontal Batch filter pills ("All batches" + dynamic batches under this creator)
 * - Course cards (16:9 thumbnail + Updated/Purchased tag + Title + Batch · lessons · duration, zero price)
 */
public class CreatorCoursesActivity extends AppCompatActivity {
    private String creatorSlug;
    private String selectedBatch = "ALL";
    private Models.CreatorDetailResponse detailData;

    private ProgressBar progressBar;
    private LinearLayout contentContainer;
    private LinearLayout batchPillsRow;
    private LinearLayout coursesListContainer;
    private FrameLayout avatarHost;
    private TextView tvCreatorName;
    private TextView tvCreatorStats;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        ThemeManager.applySavedTheme(this);
        super.onCreate(savedInstanceState);
        UiInsets.setupEdgeToEdge(this);
        UiInsets.enableScreenProtection(this);
        LearnixNativeCore.verifyOrDie(this, BuildConfig.DEBUG);
        ForceUpdateManager.setCurrentActivity(this);

        if (!ApiClient.isLoggedIn()) {
            Intent loginGate = new Intent(this, com.learnix.app.ui.auth.AuthActivity.class);
            loginGate.putExtra(com.learnix.app.ui.auth.AuthActivity.EXTRA_FORCE_GATE, true);
            loginGate.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TASK);
            startActivity(loginGate);
            finish();
            return;
        }

        creatorSlug = getIntent().getStringExtra("slug");
        if (creatorSlug == null || creatorSlug.trim().isEmpty()) {
            finish();
            return;
        }

        LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setBackgroundColor(ContextCompat.getColor(this, R.color.bg_navy));

        // Top Bar
        LinearLayout topBar = new LinearLayout(this);
        topBar.setOrientation(LinearLayout.HORIZONTAL);
        topBar.setGravity(Gravity.CENTER_VERTICAL);
        topBar.setPadding(dp(12), dp(10), dp(12), dp(10));
        UiInsets.applyTopInset(topBar);

        ImageButton btnBack = new ImageButton(this);
        btnBack.setLayoutParams(new LinearLayout.LayoutParams(dp(40), dp(40)));
        btnBack.setBackgroundResource(R.drawable.bg_input_field);
        btnBack.setPadding(dp(8), dp(8), dp(8), dp(8));
        btnBack.setImageResource(R.drawable.ic_back);
        btnBack.setOnClickListener(v -> finish());
        topBar.addView(btnBack);

        TextView topTitle = new TextView(this);
        LinearLayout.LayoutParams ttLp = new LinearLayout.LayoutParams(
                0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f);
        ttLp.setMarginStart(dp(12));
        topTitle.setLayoutParams(ttLp);
        String initialName = getIntent().getStringExtra("name");
        topTitle.setText(initialName != null ? initialName : "Creator Courses");
        topTitle.setTextColor(ContextCompat.getColor(this, R.color.text_primary));
        topTitle.setTextSize(TypedValue.COMPLEX_UNIT_SP, 16.5f);
        topTitle.setTypeface(Typeface.DEFAULT_BOLD);
        topBar.addView(topTitle);

        root.addView(topBar);

        progressBar = new ProgressBar(this);
        LinearLayout.LayoutParams pbLp = new LinearLayout.LayoutParams(dp(36), dp(36));
        pbLp.gravity = Gravity.CENTER_HORIZONTAL;
        pbLp.topMargin = dp(48);
        progressBar.setLayoutParams(pbLp);
        root.addView(progressBar);

        ScrollView scroll = new ScrollView(this);
        scroll.setLayoutParams(new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, 0, 1f));
        scroll.setClipToPadding(false);
        scroll.setPadding(0, 0, 0, dp(36));
        UiInsets.applyBottomInset(scroll);

        contentContainer = new LinearLayout(this);
        contentContainer.setOrientation(LinearLayout.VERTICAL);
        contentContainer.setPadding(dp(16), dp(12), dp(16), dp(24));
        contentContainer.setVisibility(View.GONE);

        // Header Row: Round Avatar + Name + Stats + Share Button
        LinearLayout headerRow = new LinearLayout(this);
        headerRow.setOrientation(LinearLayout.HORIZONTAL);
        headerRow.setGravity(Gravity.CENTER_VERTICAL);

        avatarHost = new FrameLayout(this);
        headerRow.addView(avatarHost);

        LinearLayout metaCol = new LinearLayout(this);
        metaCol.setOrientation(LinearLayout.VERTICAL);
        LinearLayout.LayoutParams mcLp = new LinearLayout.LayoutParams(
                0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f);
        mcLp.setMarginStart(dp(16));
        metaCol.setLayoutParams(mcLp);

        tvCreatorName = new TextView(this);
        tvCreatorName.setTextColor(ContextCompat.getColor(this, R.color.text_primary));
        tvCreatorName.setTextSize(TypedValue.COMPLEX_UNIT_SP, 22f);
        tvCreatorName.setTypeface(Typeface.DEFAULT_BOLD);
        metaCol.addView(tvCreatorName);

        tvCreatorStats = new TextView(this);
        tvCreatorStats.setTextColor(ContextCompat.getColor(this, R.color.text_secondary));
        tvCreatorStats.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12.5f);
        LinearLayout.LayoutParams stLp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        stLp.topMargin = dp(4);
        tvCreatorStats.setLayoutParams(stLp);
        metaCol.addView(tvCreatorStats);

        TextView btnShare = new TextView(this);
        LinearLayout.LayoutParams shLp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        shLp.topMargin = dp(8);
        btnShare.setLayoutParams(shLp);
        btnShare.setBackgroundResource(R.drawable.bg_input_field);
        btnShare.setPadding(dp(14), dp(7), dp(14), dp(7));
        btnShare.setText("Share");
        btnShare.setTextColor(ContextCompat.getColor(this, R.color.text_primary));
        btnShare.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12.5f);
        btnShare.setTypeface(Typeface.DEFAULT_BOLD);
        btnShare.setOnClickListener(v -> shareCreatorLink());
        metaCol.addView(btnShare);

        headerRow.addView(metaCol);
        contentContainer.addView(headerRow);

        // Batch Filter Pills
        HorizontalScrollView batchScroll = new HorizontalScrollView(this);
        batchScroll.setHorizontalScrollBarEnabled(false);
        LinearLayout.LayoutParams bsLp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        bsLp.topMargin = dp(18);
        bsLp.bottomMargin = dp(12);
        batchScroll.setLayoutParams(bsLp);

        batchPillsRow = new LinearLayout(this);
        batchPillsRow.setOrientation(LinearLayout.HORIZONTAL);
        batchScroll.addView(batchPillsRow);
        contentContainer.addView(batchScroll);

        // Courses Vertical List
        coursesListContainer = new LinearLayout(this);
        coursesListContainer.setOrientation(LinearLayout.VERTICAL);
        contentContainer.addView(coursesListContainer);

        scroll.addView(contentContainer);
        root.addView(scroll);

        setContentView(root);
        loadCreatorCourses();
    }

    @Override
    protected void onResume() {
        super.onResume();
        ForceUpdateManager.setCurrentActivity(this);
        if (detailData != null) {
            loadCreatorCourses();
        }
    }

    private void shareCreatorLink() {
        String name = (detailData != null && detailData.creator != null)
                ? detailData.creator.name
                : creatorSlug;
        String url = "https://learnix.krishnodiaraisaobayedhighschool.site/creators/" + creatorSlug;
        Intent share = new Intent(Intent.ACTION_SEND);
        share.setType("text/plain");
        share.putExtra(Intent.EXTRA_SUBJECT, name + " Courses on Learnix");
        share.putExtra(Intent.EXTRA_TEXT, "Explore " + name + " courses on Learnix: " + url);
        startActivity(Intent.createChooser(share, "Share Creator"));
    }

    private void loadCreatorCourses() {
        ApiClient.get("/courses/creators/" + creatorSlug, Models.CreatorDetailResponse.class,
                new ApiClient.Callback<Models.CreatorDetailResponse>() {
                    @Override
                    public void onSuccess(Models.CreatorDetailResponse data) {
                        progressBar.setVisibility(View.GONE);
                        if (data == null || data.creator == null) {
                            Toast.makeText(CreatorCoursesActivity.this, "Creator unavailable", Toast.LENGTH_SHORT).show();
                            finish();
                            return;
                        }
                        detailData = data;
                        contentContainer.setVisibility(View.VISIBLE);
                        bindHeader(data.creator);
                        renderBatchPills(data.creator.batches);
                        renderCourses();
                    }

                    @Override
                    public void onError(String message, int statusCode) {
                        progressBar.setVisibility(View.GONE);
                        Toast.makeText(CreatorCoursesActivity.this, message, Toast.LENGTH_SHORT).show();
                    }
                });
    }

    private void bindHeader(Models.CreatorProfile creator) {
        avatarHost.removeAllViews();
        avatarHost.addView(CreatorsSectionHelper.buildCircularCreatorBadge(this, creator, 86));
        tvCreatorName.setText(creator.name != null ? creator.name : "");
        String cWord = creator.courseCount == 1 ? "course" : "courses";
        String lWord = creator.totalLessons == 1 ? "lesson" : "lessons";
        tvCreatorStats.setText(creator.courseCount + " " + cWord + "  ·  " + creator.totalLessons + " " + lWord);
    }

    private void renderBatchPills(List<String> batches) {
        batchPillsRow.removeAllViews();
        List<String> all = new ArrayList<>();
        all.add("ALL");
        if (batches != null) all.addAll(batches);

        boolean isDark = ThemeManager.isDarkMode(this);
        for (int i = 0; i < all.size(); i++) {
            String key = all.get(i);
            boolean active = key.equalsIgnoreCase(selectedBatch);
            TextView pill = new TextView(this);
            LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(
                    ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT);
            if (i > 0) lp.setMarginStart(dp(8));
            pill.setLayoutParams(lp);
            pill.setPadding(dp(14), dp(8), dp(14), dp(8));
            pill.setText("ALL".equals(key) ? "All batches" : key);
            pill.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12.5f);
            pill.setTypeface(Typeface.DEFAULT_BOLD);

            GradientDrawable gd = new GradientDrawable();
            gd.setCornerRadius(dp(9));
            if (active) {
                gd.setColor(isDark ? Color.WHITE : Color.parseColor("#0F172A"));
                pill.setTextColor(isDark ? Color.parseColor("#090D16") : Color.WHITE);
            } else {
                gd.setColor(ContextCompat.getColor(this, R.color.bg_surface));
                gd.setStroke(dp(1), ContextCompat.getColor(this, R.color.bg_card_stroke));
                pill.setTextColor(ContextCompat.getColor(this, R.color.text_primary));
            }
            pill.setBackground(gd);
            pill.setOnClickListener(v -> {
                selectedBatch = key;
                renderBatchPills(batches);
                renderCourses();
            });
            batchPillsRow.addView(pill);
        }
    }

    private void renderCourses() {
        coursesListContainer.removeAllViews();
        if (detailData == null || detailData.courses == null) return;

        List<Models.CourseCard> filtered = new ArrayList<>();
        for (Models.CourseCard c : detailData.courses) {
            if ("ALL".equalsIgnoreCase(selectedBatch)
                    || resolveBatchLabel(c).equalsIgnoreCase(selectedBatch)) {
                filtered.add(c);
            }
        }

        if (filtered.isEmpty()) {
            TextView empty = new TextView(this);
            empty.setText("No published courses under this batch yet.");
            empty.setTextColor(ContextCompat.getColor(this, R.color.text_secondary));
            empty.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13.5f);
            empty.setGravity(Gravity.CENTER);
            empty.setPadding(dp(16), dp(36), dp(16), dp(36));
            coursesListContainer.addView(empty);
            return;
        }

        for (Models.CourseCard course : filtered) {
            LinearLayout card = new LinearLayout(this);
            card.setOrientation(LinearLayout.VERTICAL);
            LinearLayout.LayoutParams cardLp = new LinearLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
            cardLp.bottomMargin = dp(18);
            card.setLayoutParams(cardLp);

            FrameLayout thumbFrame = new FrameLayout(this);
            thumbFrame.setLayoutParams(new LinearLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT, dp(196)));

            ImageView iv = new ImageView(this);
            iv.setLayoutParams(new FrameLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
            iv.setScaleType(ImageView.ScaleType.CENTER_CROP);
            String imgUrl = course.thumbnailUrl != null ? course.thumbnailUrl : course.coverUrl;
            Glide.with(this)
                    .load(ApiClient.resolveUrl(imgUrl))
                    .transform(new CenterCrop(), new RoundedCorners(dp(14)))
                    .placeholder(R.color.bg_surface_elevated)
                    .into(iv);
            thumbFrame.addView(iv);

            TextView badge = new TextView(this);
            FrameLayout.LayoutParams bLp = new FrameLayout.LayoutParams(
                    ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT);
            if (course.isEnrolled) {
                bLp.gravity = Gravity.TOP | Gravity.END;
                bLp.setMargins(dp(10), dp(10), dp(10), dp(10));
                badge.setText("Purchased");
                badge.setTextColor(Color.WHITE);
                GradientDrawable bg = new GradientDrawable();
                bg.setCornerRadius(dp(6));
                bg.setColor(Color.parseColor("#059669"));
                badge.setBackground(bg);
            } else {
                bLp.gravity = Gravity.BOTTOM | Gravity.CENTER_HORIZONTAL;
                bLp.bottomMargin = dp(10);
                badge.setText("Updated");
                badge.setTextColor(Color.parseColor("#042F2E"));
                GradientDrawable bg = new GradientDrawable();
                bg.setCornerRadius(dp(6));
                bg.setColor(Color.parseColor("#14B8A6"));
                badge.setBackground(bg);
            }
            badge.setLayoutParams(bLp);
            badge.setPadding(dp(10), dp(3), dp(10), dp(3));
            badge.setTextSize(TypedValue.COMPLEX_UNIT_SP, 10.5f);
            badge.setTypeface(Typeface.DEFAULT_BOLD);
            thumbFrame.addView(badge);

            card.addView(thumbFrame);

            TextView titleTv = new TextView(this);
            LinearLayout.LayoutParams tLp = new LinearLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
            tLp.topMargin = dp(9);
            titleTv.setLayoutParams(tLp);
            titleTv.setText(course.title != null ? course.title : "");
            titleTv.setTextColor(ContextCompat.getColor(this, R.color.text_primary));
            titleTv.setTextSize(TypedValue.COMPLEX_UNIT_SP, 15f);
            titleTv.setTypeface(Typeface.DEFAULT_BOLD);
            titleTv.setMaxLines(1);
            titleTv.setEllipsize(TextUtils.TruncateAt.END);
            card.addView(titleTv);

            TextView subTv = new TextView(this);
            LinearLayout.LayoutParams sLp = new LinearLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
            sLp.topMargin = dp(3);
            subTv.setLayoutParams(sLp);
            String bTag = resolveBatchLabel(course);
            String dur = course.totalDurationSec > 0 ? (" · " + Models.formatDuration(course.totalDurationSec)) : "";
            subTv.setText(bTag + "  ·  " + course.totalLessons + " lessons" + dur);
            subTv.setTextColor(ContextCompat.getColor(this, R.color.text_secondary));
            subTv.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12f);
            card.addView(subTv);

            card.setOnClickListener(v -> {
                Intent next = new Intent(
                        this,
                        course.isEnrolled ? CourseDetailActivity.class : CourseEnrollActivity.class
                );
                next.putExtra("slug", course.slug);
                next.putExtra("title", course.title);
                startActivity(next);
            });

            coursesListContainer.addView(card);
        }
    }

    private String resolveBatchLabel(Models.CourseCard c) {
        if (c.batchName != null && !c.batchName.trim().isEmpty()) {
            return c.batchName.trim().toUpperCase().replace("2027", "27").replace("2028", "28").replace("2026", "26");
        }
        if (c.className != null && !c.className.trim().isEmpty()) {
            return c.className.trim().toUpperCase();
        }
        return c.level != null ? c.level.toUpperCase() : "ACADEMIC";
    }

    private int dp(float value) {
        return Math.round(TypedValue.applyDimension(
                TypedValue.COMPLEX_UNIT_DIP, value, getResources().getDisplayMetrics()));
    }
}
