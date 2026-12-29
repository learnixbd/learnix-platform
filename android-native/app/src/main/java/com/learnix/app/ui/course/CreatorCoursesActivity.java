package com.learnix.app.ui.course;

import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Context;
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
import androidx.cardview.widget.CardView;
import androidx.core.content.res.ResourcesCompat;

import com.bumptech.glide.Glide;
import com.bumptech.glide.load.engine.DiskCacheStrategy;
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
import com.learnix.app.ui.MainActivity;

import java.util.ArrayList;
import java.util.List;

/**
 * 1:1 Pixel-Exact `#acs` & `#t0..t2` implementation matching `Learnix home redesign.html`:
 * - Curved deep-purple `.hd` banner (`135deg #8B46F6 -> #2A0E6E`, bottom corners `34dp`, `padding: 16dp 18dp 84dp`)
 *   with `42dp` `#FFFFFF2E` rounded-`14dp` Back & Share buttons (`Copied ✓` feedback)
 * - Overlapping `-64dp` white `.pf` profile card (`28dp` radius) with `-40dp` protruding `96dp` circular avatar (`4dp` white ring),
 *   `26sp` ExtraBold name, and 2-column `.st` `#F4F0FD` stat boxes (`Courses` & `Lessons`)
 * - Horizontal `.fl` batch filter pills (`All batches` active `#6A1FE8` solid purple; inactive `#FFFFFF` + `#E4DEF4` stroke)
 * - `.cc` rounded-`24dp` course cards with full 16:9 image, bottom row (`<em>BATCH</em>` `#EFE7FF`/`#5B16D0` + lesson count),
 *   and right `44dp x 44dp` rounded-`15dp` purple-gradient (`#9155F7 -> #4C1BB8`) `→` button
 * - `#t0` teacher empty state (`120dp` rounded-`40dp` avatar + `এই শিক্ষকের কোর্স এখানে দেখা যাবে` + `সব কোর্স দেখো` CTA)
 */
public class CreatorCoursesActivity extends AppCompatActivity {
    private boolean isDarkTheme = false;
    private Typeface fontMedium;
    private Typeface fontBold;
    private Typeface fontExtraBold;
    private Typeface fontBnBold;

    private String creatorSlug;
    private String selectedBatch = "ALL";
    private Models.CreatorDetailResponse detailData;

    private ProgressBar progressBar;
    private ScrollView mainScroll;
    private LinearLayout rootBody;
    private FrameLayout fixedTopBarHost;
    private View creatorStatusShield;
    private LinearLayout collapsedBar;
    private TextView tvCollapsedTitle;
    private View activeHeroHeader;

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

        isDarkTheme = ThemeManager.isDarkMode(this);
        fontMedium = ResourcesCompat.getFont(this, R.font.plus_jakarta_sans_medium);
        fontBold = ResourcesCompat.getFont(this, R.font.plus_jakarta_sans_bold);
        fontExtraBold = ResourcesCompat.getFont(this, R.font.plus_jakarta_sans_extrabold);
        fontBnBold = ResourcesCompat.getFont(this, R.font.hind_siliguri_bold);

        int pageBg = Color.parseColor(isDarkTheme ? "#0D0919" : "#F7F5FC");

        LinearLayout outerRoot = new LinearLayout(this);
        outerRoot.setOrientation(LinearLayout.VERTICAL);
        outerRoot.setBackgroundColor(pageBg);

        fixedTopBarHost = new FrameLayout(this);
        fixedTopBarHost.setElevation(dp(8));
        fixedTopBarHost.setVisibility(View.GONE);
        GradientDrawable fixedThBg = new GradientDrawable();
        fixedThBg.setColor(Color.parseColor(isDarkTheme ? "#1A1430" : "#FFFFFF"));
        float r26 = dp(26);
        fixedThBg.setCornerRadii(new float[]{0f, 0f, 0f, 0f, r26, r26, r26, r26});
        fixedTopBarHost.setBackground(fixedThBg);
        UiInsets.applyTopInset(fixedTopBarHost);
        outerRoot.addView(fixedTopBarHost, new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT));

        FrameLayout screen = new FrameLayout(this);
        screen.setBackgroundColor(pageBg);
        outerRoot.addView(screen, new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, 0, 1f));

        mainScroll = new ScrollView(this);
        mainScroll.setLayoutParams(new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        mainScroll.setFillViewport(true);
        mainScroll.setClipToPadding(false);
        mainScroll.setOverScrollMode(View.OVER_SCROLL_NEVER);
        UiInsets.applyBottomInset(mainScroll);

        rootBody = new LinearLayout(this);
        rootBody.setOrientation(LinearLayout.VERTICAL);
        rootBody.setClipChildren(false);
        rootBody.setClipToPadding(false);
        rootBody.setPadding(0, 0, 0, dp(32));
        mainScroll.addView(rootBody);
        screen.addView(mainScroll);

        // Opaque status-bar shield so scrolled cards never enter system status bar icons
        creatorStatusShield = new View(this);
        creatorStatusShield.setBackgroundColor(Color.parseColor("#6E32DF"));
        creatorStatusShield.setElevation(dp(9));
        creatorStatusShield.setVisibility(View.GONE);
        screen.addView(creatorStatusShield, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, 0, Gravity.TOP));
        UiInsets.applyStatusBarHeight(creatorStatusShield);

        // 1:1 #cb Collapsing Sticky Royal-Purple Top Bar
        collapsedBar = new LinearLayout(this);
        collapsedBar.setOrientation(LinearLayout.HORIZONTAL);
        collapsedBar.setGravity(Gravity.CENTER_VERTICAL);
        collapsedBar.setPadding(dp(18), dp(12), dp(18), dp(12));
        collapsedBar.setElevation(dp(10));
        collapsedBar.setVisibility(View.GONE);
        GradientDrawable cbBg = new GradientDrawable(
                GradientDrawable.Orientation.TL_BR,
                new int[]{Color.parseColor("#7C3AED"), Color.parseColor("#24095E")}
        );
        float r24 = dp(24);
        cbBg.setCornerRadii(new float[]{0f, 0f, 0f, 0f, r24, r24, r24, r24});
        collapsedBar.setBackground(cbBg);
        UiInsets.applyTopInset(collapsedBar);

        ImageButton cbBack = new ImageButton(this);
        cbBack.setLayoutParams(new LinearLayout.LayoutParams(dp(42), dp(42)));
        GradientDrawable cbBackBg = new GradientDrawable();
        cbBackBg.setCornerRadius(dp(14));
        cbBackBg.setColor(Color.parseColor("#26FFFFFF"));
        cbBack.setBackground(cbBackBg);
        cbBack.setPadding(dp(10), dp(10), dp(10), dp(10));
        cbBack.setImageResource(R.drawable.ic_back);
        cbBack.setColorFilter(Color.WHITE);
        cbBack.setOnClickListener(v -> finish());
        collapsedBar.addView(cbBack);

        tvCollapsedTitle = new TextView(this);
        LinearLayout.LayoutParams ctLp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        ctLp.setMarginStart(dp(12));
        tvCollapsedTitle.setLayoutParams(ctLp);
        tvCollapsedTitle.setTextColor(Color.WHITE);
        tvCollapsedTitle.setTextSize(TypedValue.COMPLEX_UNIT_SP, 17f);
        tvCollapsedTitle.setTypeface(fontExtraBold != null ? fontExtraBold : Typeface.DEFAULT_BOLD);
        collapsedBar.addView(tvCollapsedTitle);

        screen.addView(collapsedBar, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT, Gravity.TOP));

        mainScroll.getViewTreeObserver().addOnScrollChangedListener(() -> {
            if (activeHeroHeader == null || collapsedBar == null) return;
            int trigger = dp(38);
            boolean show = mainScroll.getScrollY() > trigger;
            if (show && collapsedBar.getVisibility() != View.VISIBLE) {
                collapsedBar.setAlpha(0f);
                collapsedBar.setVisibility(View.VISIBLE);
                collapsedBar.animate().alpha(1f).setDuration(160L).start();
            } else if (!show && collapsedBar.getVisibility() == View.VISIBLE) {
                collapsedBar.setVisibility(View.GONE);
            }
        });

        progressBar = new ProgressBar(this);
        FrameLayout.LayoutParams pbLp = new FrameLayout.LayoutParams(dp(36), dp(36), Gravity.CENTER);
        progressBar.setLayoutParams(pbLp);
        screen.addView(progressBar);

        setContentView(outerRoot);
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
                        renderScreen();
                    }

                    @Override
                    public void onError(String message, int statusCode) {
                        progressBar.setVisibility(View.GONE);
                        Toast.makeText(CreatorCoursesActivity.this, message, Toast.LENGTH_SHORT).show();
                    }
                });
    }

    private void renderScreen() {
        rootBody.removeAllViews();
        if (detailData == null || detailData.creator == null) return;

        Models.CreatorProfile creator = detailData.creator;
        List<Models.CourseCard> allCourses = detailData.courses != null ? detailData.courses : new ArrayList<>();
        boolean isTeacherEmpty = "TEACHER".equalsIgnoreCase(creator.kind) && allCourses.isEmpty();

        int primaryText = Color.parseColor(isDarkTheme ? "#F5F3FF" : "#17122E");
        int mutedText = Color.parseColor(isDarkTheme ? "#A59EC2" : "#756F8C");
        int cardSurface = Color.parseColor(isDarkTheme ? "#1A1430" : "#FFFFFF");

        if (isTeacherEmpty) {
            activeHeroHeader = null;
            if (collapsedBar != null) collapsedBar.setVisibility(View.GONE);
            if (creatorStatusShield != null) creatorStatusShield.setVisibility(View.GONE);
            UiInsets.setLightStatusBarIcons(this, !isDarkTheme);

            // Mount sticky .th in fixedTopBarHost outside ScrollView
            LinearLayout th = new LinearLayout(this);
            th.setOrientation(LinearLayout.HORIZONTAL);
            th.setGravity(Gravity.CENTER_VERTICAL);
            th.setPadding(dp(18), dp(10), dp(18), dp(12));

            ImageButton btnBack = new ImageButton(this);
            btnBack.setLayoutParams(new LinearLayout.LayoutParams(dp(44), dp(44)));
            GradientDrawable backBg = new GradientDrawable();
            backBg.setCornerRadius(dp(15));
            backBg.setColor(cardSurface);
            backBg.setStroke(dp(1), Color.parseColor(isDarkTheme ? "#2E2452" : "#ECE7F8"));
            btnBack.setBackground(backBg);
            btnBack.setElevation(dp(3));
            btnBack.setPadding(dp(11), dp(11), dp(11), dp(11));
            btnBack.setImageResource(R.drawable.ic_back);
            btnBack.setColorFilter(primaryText);
            btnBack.setOnClickListener(v -> finish());
            th.addView(btnBack);

            TextView tvHeader = new TextView(this);
            LinearLayout.LayoutParams thLp = new LinearLayout.LayoutParams(
                    ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT);
            thLp.setMarginStart(dp(14));
            tvHeader.setLayoutParams(thLp);
            tvHeader.setText("শিক্ষক");
            tvHeader.setTextColor(primaryText);
            tvHeader.setTextSize(TypedValue.COMPLEX_UNIT_SP, 19f);
            tvHeader.setTypeface(fontBnBold != null ? fontBnBold : Typeface.DEFAULT_BOLD);
            th.addView(tvHeader);

            if (fixedTopBarHost != null) {
                fixedTopBarHost.removeAllViews();
                fixedTopBarHost.addView(th);
                fixedTopBarHost.setVisibility(View.VISIBLE);
            }

            LinearLayout pagePad = new LinearLayout(this);
            pagePad.setOrientation(LinearLayout.VERTICAL);
            pagePad.setPadding(dp(18), dp(14), dp(18), dp(32));

            LinearLayout mt = new LinearLayout(this);
            mt.setOrientation(LinearLayout.VERTICAL);
            mt.setGravity(Gravity.CENTER_HORIZONTAL);
            mt.setPadding(dp(16), dp(64), dp(16), dp(40));

            ImageView ivTeacher = new ImageView(this);
            LinearLayout.LayoutParams ivLp = new LinearLayout.LayoutParams(dp(120), dp(120));
            ivLp.bottomMargin = dp(16);
            ivTeacher.setLayoutParams(ivLp);
            if (creator.avatarUrl != null && !creator.avatarUrl.trim().isEmpty()) {
                Glide.with(this)
                        .load(ApiClient.resolveUrl(creator.avatarUrl))
                        .transform(new CenterCrop(), new RoundedCorners(dp(40)))
                        .into(ivTeacher);
                mt.addView(ivTeacher);
            } else {
                FrameLayout fallbackAv = CreatorsSectionHelper.buildCircularCreatorBadge(this, creator, 110);
                mt.addView(fallbackAv);
            }

            TextView tvName = new TextView(this);
            tvName.setText(creator.name != null ? creator.name : "");
            tvName.setTextColor(primaryText);
            tvName.setTextSize(TypedValue.COMPLEX_UNIT_SP, 20f);
            tvName.setTypeface(fontExtraBold != null ? fontExtraBold : Typeface.DEFAULT_BOLD);
            tvName.setGravity(Gravity.CENTER);
            mt.addView(tvName);

            TextView tvSub = new TextView(this);
            LinearLayout.LayoutParams subLp = new LinearLayout.LayoutParams(
                    ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT);
            subLp.topMargin = dp(8);
            subLp.bottomMargin = dp(18);
            tvSub.setLayoutParams(subLp);
            tvSub.setText("এই শিক্ষকের কোর্স এখানে দেখা যাবে");
            tvSub.setTextColor(mutedText);
            tvSub.setTextSize(TypedValue.COMPLEX_UNIT_SP, 14f);
            tvSub.setGravity(Gravity.CENTER);
            mt.addView(tvSub);

            TextView btnAllCourses = new TextView(this);
            btnAllCourses.setLayoutParams(new LinearLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT, dp(50)));
            btnAllCourses.setGravity(Gravity.CENTER);
            btnAllCourses.setText("সব কোর্স দেখো");
            btnAllCourses.setTextColor(Color.WHITE);
            btnAllCourses.setTextSize(TypedValue.COMPLEX_UNIT_SP, 16f);
            btnAllCourses.setTypeface(fontBnBold != null ? fontBnBold : Typeface.DEFAULT_BOLD);
            GradientDrawable ctaBg = new GradientDrawable(
                    GradientDrawable.Orientation.TL_BR,
                    new int[]{Color.parseColor("#8B46F6"), Color.parseColor("#4C1BB8")}
            );
            ctaBg.setCornerRadius(dp(17));
            btnAllCourses.setBackground(ctaBg);
            btnAllCourses.setOnClickListener(v -> {
                Intent mainIntent = new Intent(this, MainActivity.class);
                mainIntent.putExtra(MainActivity.EXTRA_OPEN_TAB, "courses");
                mainIntent.addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
                startActivity(mainIntent);
                finish();
            });
            mt.addView(btnAllCourses);

            pagePad.addView(mt);
            rootBody.addView(pagePad);
            return;
        }

        // 1:1 #acs view:
        if (fixedTopBarHost != null) {
            fixedTopBarHost.removeAllViews();
            fixedTopBarHost.setVisibility(View.GONE);
        }
        if (creatorStatusShield != null) {
            creatorStatusShield.setVisibility(View.VISIBLE);
        }
        UiInsets.setLightStatusBarIcons(this, false);
        // 1. Curved Purple Banner .hd { padding: 16px 18px 84px; background: linear-gradient(135deg,#8b46f6,#2a0e6e); border-radius: 0 0 34px 34px }
        LinearLayout hd = new LinearLayout(this);
        activeHeroHeader = hd;
        if (tvCollapsedTitle != null) {
            tvCollapsedTitle.setText(creator.name != null ? creator.name : "Creator");
        }
        hd.setOrientation(LinearLayout.HORIZONTAL);
        hd.setGravity(Gravity.CENTER_VERTICAL);
        hd.setPadding(dp(18), dp(16), dp(18), dp(84));
        GradientDrawable hdBg = new GradientDrawable(
                GradientDrawable.Orientation.TL_BR,
                new int[]{Color.parseColor("#8B46F6"), Color.parseColor("#2A0E6E")}
        );
        float r34 = dp(34);
        hdBg.setCornerRadii(new float[]{0f, 0f, 0f, 0f, r34, r34, r34, r34});
        hd.setBackground(hdBg);
        UiInsets.applyTopInset(hd);

        ImageButton btnBack = new ImageButton(this);
        btnBack.setLayoutParams(new LinearLayout.LayoutParams(dp(42), dp(42)));
        GradientDrawable glassBtnBg = new GradientDrawable();
        glassBtnBg.setCornerRadius(dp(14));
        glassBtnBg.setColor(Color.parseColor("#2EFFFFFF"));
        btnBack.setBackground(glassBtnBg);
        btnBack.setPadding(dp(10), dp(10), dp(10), dp(10));
        btnBack.setImageResource(R.drawable.ic_back);
        btnBack.setColorFilter(Color.WHITE);
        btnBack.setOnClickListener(v -> finish());
        hd.addView(btnBack);

        View spacer = new View(this);
        spacer.setLayoutParams(new LinearLayout.LayoutParams(0, 1, 1f));
        hd.addView(spacer);

        TextView btnShare = new TextView(this);
        btnShare.setMinimumHeight(dp(42));
        btnShare.setGravity(Gravity.CENTER);
        btnShare.setPadding(dp(16), 0, dp(16), 0);
        GradientDrawable shareBg = new GradientDrawable();
        shareBg.setCornerRadius(dp(14));
        shareBg.setColor(Color.parseColor("#2EFFFFFF"));
        btnShare.setBackground(shareBg);
        btnShare.setText("Share");
        btnShare.setTextColor(Color.WHITE);
        btnShare.setTextSize(TypedValue.COMPLEX_UNIT_SP, 15f);
        btnShare.setTypeface(fontBold != null ? fontBold : Typeface.DEFAULT_BOLD);
        btnShare.setOnClickListener(v -> {
            String name = creator.name != null ? creator.name : creatorSlug;
            String url = "https://learnix.krishnodiaraisaobayedhighschool.site/creators/" + creatorSlug;
            ClipboardManager cm = (ClipboardManager) getSystemService(Context.CLIPBOARD_SERVICE);
            if (cm != null) {
                cm.setPrimaryClip(ClipData.newPlainText(name, url));
            }
            btnShare.setText("Copied ✓");
            btnShare.postDelayed(() -> btnShare.setText("Share"), 1500);
            Intent share = new Intent(Intent.ACTION_SEND);
            share.setType("text/plain");
            share.putExtra(Intent.EXTRA_SUBJECT, name + " on Learnix");
            share.putExtra(Intent.EXTRA_TEXT, name + " on Learnix: " + url);
            startActivity(Intent.createChooser(share, "Share " + name));
        });
        hd.addView(btnShare, new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT, dp(42)));
        rootBody.addView(hd);

        // 2. Overlapping Profile Card .pf { margin-top: -64px; background: #fff; border-radius: 28px; padding: 0 16px 16px }
        LinearLayout contentPad = new LinearLayout(this);
        contentPad.setOrientation(LinearLayout.VERTICAL);
        contentPad.setClipChildren(false);
        contentPad.setClipToPadding(false);
        contentPad.setPadding(dp(18), 0, dp(18), 0);

        LinearLayout pfCard = new LinearLayout(this);
        pfCard.setOrientation(LinearLayout.VERTICAL);
        pfCard.setGravity(Gravity.CENTER_HORIZONTAL);
        pfCard.setClipChildren(false);
        pfCard.setClipToPadding(false);
        pfCard.setPadding(dp(16), 0, dp(16), dp(16));
        LinearLayout.LayoutParams pfLp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        pfLp.topMargin = -dp(64);
        pfCard.setLayoutParams(pfLp);
        GradientDrawable pfBg = new GradientDrawable();
        pfBg.setCornerRadius(dp(28));
        pfBg.setColor(cardSurface);
        pfBg.setStroke(dp(1), Color.parseColor(isDarkTheme ? "#2E2452" : "#ECE7F8"));
        pfCard.setBackground(pfBg);
        pfCard.setElevation(dp(6));

        // 96dp circular avatar protruding -40dp with 4dp white ring
        FrameLayout avatarRing = new FrameLayout(this);
        LinearLayout.LayoutParams avLp = new LinearLayout.LayoutParams(dp(96), dp(96));
        avLp.topMargin = -dp(40);
        avatarRing.setLayoutParams(avLp);
        avatarRing.setPadding(dp(4), dp(4), dp(4), dp(4));
        GradientDrawable ringBg = new GradientDrawable();
        ringBg.setShape(GradientDrawable.OVAL);
        ringBg.setColor(cardSurface);
        avatarRing.setBackground(ringBg);
        avatarRing.setElevation(dp(4));

        FrameLayout innerBadge = CreatorsSectionHelper.buildCircularCreatorBadge(this, creator, 88);
        innerBadge.setLayoutParams(new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        avatarRing.addView(innerBadge);
        pfCard.addView(avatarRing);

        TextView tvName = new TextView(this);
        LinearLayout.LayoutParams nameLp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        nameLp.topMargin = dp(8);
        nameLp.bottomMargin = dp(12);
        tvName.setLayoutParams(nameLp);
        tvName.setText(creator.name != null ? creator.name : "");
        tvName.setTextColor(primaryText);
        tvName.setTextSize(TypedValue.COMPLEX_UNIT_SP, 25f);
        tvName.setTypeface(fontExtraBold != null ? fontExtraBold : Typeface.DEFAULT_BOLD);
        tvName.setGravity(Gravity.CENTER);
        pfCard.addView(tvName);

        // .st { display: flex; gap: 10px }
        int totalLessons = creator.totalLessons;
        if (totalLessons <= 0) {
            for (Models.CourseCard c : allCourses) {
                totalLessons += Math.max(0, c.totalLessons);
            }
        }
        int courseCount = Math.max(creator.courseCount, allCourses.size());

        LinearLayout stRow = new LinearLayout(this);
        stRow.setOrientation(LinearLayout.HORIZONTAL);
        stRow.setLayoutParams(new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT));
        stRow.addView(buildStatBox(String.valueOf(courseCount), "Courses", true));
        stRow.addView(buildStatBox(String.valueOf(totalLessons), "Lessons", false));
        pfCard.addView(stRow);

        contentPad.addView(pfCard);

        // 3. Batch Filter Pills .fl
        List<String> batches = new ArrayList<>();
        batches.add("ALL");
        if (creator.batches != null && !creator.batches.isEmpty()) {
            for (String b : creator.batches) {
                if (b != null && !b.trim().isEmpty() && !containsIgnoreCase(batches, b.trim())) {
                    batches.add(b.trim());
                }
            }
        } else {
            for (Models.CourseCard c : allCourses) {
                String bl = resolveBatchLabel(c);
                if (!bl.isEmpty() && !containsIgnoreCase(batches, bl)) {
                    batches.add(bl);
                }
            }
        }

        HorizontalScrollView flScroll = new HorizontalScrollView(this);
        flScroll.setHorizontalScrollBarEnabled(false);
        flScroll.setClipToPadding(false);
        LinearLayout.LayoutParams flScrollLp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        flScrollLp.topMargin = dp(18);
        flScrollLp.bottomMargin = dp(18);
        flScroll.setLayoutParams(flScrollLp);

        LinearLayout flRow = new LinearLayout(this);
        flRow.setOrientation(LinearLayout.HORIZONTAL);
        for (int i = 0; i < batches.size(); i++) {
            final String key = batches.get(i);
            boolean active = key.equalsIgnoreCase(selectedBatch);

            TextView pill = new TextView(this);
            LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(
                    ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT);
            if (i > 0) lp.setMarginStart(dp(10));
            pill.setLayoutParams(lp);
            pill.setPadding(dp(18), dp(10), dp(18), dp(10));
            pill.setText("ALL".equals(key) ? "All batches" : key);
            pill.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13.5f);
            pill.setTypeface(fontBold != null ? fontBold : Typeface.DEFAULT_BOLD);

            GradientDrawable pBg = new GradientDrawable();
            pBg.setCornerRadius(dp(30));
            if (active) {
                pBg.setColor(Color.parseColor("#6A1FE8"));
                pill.setTextColor(Color.WHITE);
            } else {
                pBg.setColor(cardSurface);
                pBg.setStroke(Math.max(1, dp(1.5f)), Color.parseColor(isDarkTheme ? "#342A59" : "#E4DEF4"));
                pill.setTextColor(Color.parseColor(isDarkTheme ? "#D4CEEB" : "#4B4566"));
            }
            pill.setBackground(pBg);
            pill.setOnClickListener(v -> {
                selectedBatch = key;
                renderScreen();
            });
            flRow.addView(pill);
        }
        flScroll.addView(flRow);
        contentPad.addView(flScroll);

        // 4. Course Cards .cc
        List<Models.CourseCard> filtered = new ArrayList<>();
        for (Models.CourseCard c : allCourses) {
            if ("ALL".equalsIgnoreCase(selectedBatch)
                    || resolveBatchLabel(c).equalsIgnoreCase(selectedBatch)) {
                filtered.add(c);
            }
        }

        if (filtered.isEmpty()) {
            TextView empty = new TextView(this);
            empty.setText("No courses published under this batch yet.");
            empty.setTextColor(mutedText);
            empty.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13.5f);
            empty.setGravity(Gravity.CENTER);
            empty.setPadding(dp(16), dp(28), dp(16), dp(28));
            contentPad.addView(empty);
        } else {
            int cardW = Math.max(dp(260), getResources().getDisplayMetrics().widthPixels - dp(36));
            int coverH = Math.round(cardW * 9f / 16f);

            for (Models.CourseCard course : filtered) {
                CardView cc = new CardView(this);
                LinearLayout.LayoutParams ccLp = new LinearLayout.LayoutParams(
                        ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
                ccLp.bottomMargin = dp(18);
                cc.setLayoutParams(ccLp);
                cc.setRadius(dp(24));
                cc.setCardElevation(dp(4));
                cc.setCardBackgroundColor(cardSurface);

                LinearLayout col = new LinearLayout(this);
                col.setOrientation(LinearLayout.VERTICAL);

                ImageView iv = new ImageView(this);
                iv.setLayoutParams(new LinearLayout.LayoutParams(
                        ViewGroup.LayoutParams.MATCH_PARENT, coverH));
                iv.setScaleType(ImageView.ScaleType.CENTER_CROP);
                String rawImg = (course.coverUrl != null && !course.coverUrl.isEmpty())
                        ? course.coverUrl
                        : course.thumbnailUrl;
                Glide.with(this)
                        .load(ApiClient.resolveUrl(rawImg))
                        .diskCacheStrategy(DiskCacheStrategy.ALL)
                        .centerCrop()
                        .into(iv);
                col.addView(iv);

                LinearLayout bottomRow = new LinearLayout(this);
                bottomRow.setOrientation(LinearLayout.HORIZONTAL);
                bottomRow.setGravity(Gravity.CENTER_VERTICAL);
                bottomRow.setPadding(dp(16), dp(14), dp(16), dp(14));

                LinearLayout leftCol = new LinearLayout(this);
                leftCol.setOrientation(LinearLayout.VERTICAL);
                LinearLayout.LayoutParams lcLp = new LinearLayout.LayoutParams(
                        0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f);
                lcLp.setMarginEnd(dp(12));
                leftCol.setLayoutParams(lcLp);

                TextView tvTitle = new TextView(this);
                tvTitle.setText(course.title != null ? course.title : "");
                tvTitle.setTextColor(primaryText);
                tvTitle.setTextSize(TypedValue.COMPLEX_UNIT_SP, 16f);
                tvTitle.setTypeface(fontExtraBold != null ? fontExtraBold : Typeface.DEFAULT_BOLD);
                tvTitle.setMaxLines(2);
                tvTitle.setEllipsize(TextUtils.TruncateAt.END);
                leftCol.addView(tvTitle);

                LinearLayout metaLine = new LinearLayout(this);
                metaLine.setOrientation(LinearLayout.HORIZONTAL);
                metaLine.setGravity(Gravity.CENTER_VERTICAL);
                LinearLayout.LayoutParams mlLp = new LinearLayout.LayoutParams(
                        ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT);
                mlLp.topMargin = dp(6);
                metaLine.setLayoutParams(mlLp);

                TextView emBatch = new TextView(this);
                emBatch.setText(resolveBatchLabel(course));
                emBatch.setTextColor(Color.parseColor(isDarkTheme ? "#DDD6FE" : "#5B16D0"));
                emBatch.setTextSize(TypedValue.COMPLEX_UNIT_SP, 11.5f);
                emBatch.setTypeface(fontExtraBold != null ? fontExtraBold : Typeface.DEFAULT_BOLD);
                emBatch.setPadding(dp(9), dp(3), dp(9), dp(3));
                GradientDrawable emBg = new GradientDrawable();
                emBg.setCornerRadius(dp(8));
                emBg.setColor(Color.parseColor(isDarkTheme ? "#2E2257" : "#EFE7FF"));
                emBatch.setBackground(emBg);
                metaLine.addView(emBatch);

                TextView tvLessons = new TextView(this);
                LinearLayout.LayoutParams lsLp = new LinearLayout.LayoutParams(
                        ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT);
                lsLp.setMarginStart(dp(7));
                tvLessons.setLayoutParams(lsLp);
                tvLessons.setText(course.totalLessons > 0
                        ? (course.totalLessons + (course.totalLessons == 1 ? " lesson" : " lessons"))
                        : "Lessons coming soon");
                tvLessons.setTextColor(mutedText);
                tvLessons.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12f);
                tvLessons.setTypeface(fontMedium != null ? fontMedium : Typeface.DEFAULT);
                metaLine.addView(tvLessons);

                leftCol.addView(metaLine);
                bottomRow.addView(leftCol);

                // .cc button { width: 44px; height: 44px; border-radius: 15px; background: linear-gradient(135deg,#9155f7,#4c1bb8) }
                TextView btnArrow = new TextView(this);
                btnArrow.setLayoutParams(new LinearLayout.LayoutParams(dp(44), dp(44)));
                btnArrow.setGravity(Gravity.CENTER);
                btnArrow.setText("→");
                btnArrow.setTextColor(Color.WHITE);
                btnArrow.setTextSize(TypedValue.COMPLEX_UNIT_SP, 19f);
                btnArrow.setTypeface(fontBold != null ? fontBold : Typeface.DEFAULT_BOLD);
                GradientDrawable arrowBg = new GradientDrawable(
                        GradientDrawable.Orientation.TL_BR,
                        new int[]{Color.parseColor("#9155F7"), Color.parseColor("#4C1BB8")}
                );
                arrowBg.setCornerRadius(dp(15));
                btnArrow.setBackground(arrowBg);
                bottomRow.addView(btnArrow);

                col.addView(bottomRow);
                cc.addView(col);

                View.OnClickListener openCourse = v -> {
                    Intent next = new Intent(
                            this,
                            course.isEnrolled ? CourseDetailActivity.class : CourseEnrollActivity.class
                    );
                    next.putExtra("slug", course.slug);
                    next.putExtra("title", course.title);
                    startActivity(next);
                };
                cc.setOnClickListener(openCourse);
                btnArrow.setOnClickListener(openCourse);
                contentPad.addView(cc);
            }
        }

        rootBody.addView(contentPad);
    }

    private View buildStatBox(String number, String label, boolean endGap) {
        LinearLayout box = new LinearLayout(this);
        box.setOrientation(LinearLayout.VERTICAL);
        box.setGravity(Gravity.CENTER);
        box.setPadding(dp(10), dp(10), dp(10), dp(10));
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(
                0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f);
        if (endGap) lp.setMarginEnd(dp(10));
        box.setLayoutParams(lp);

        GradientDrawable bg = new GradientDrawable();
        bg.setCornerRadius(dp(16));
        bg.setColor(Color.parseColor(isDarkTheme ? "#241C42" : "#F4F0FD"));
        box.setBackground(bg);

        TextView tvNum = new TextView(this);
        tvNum.setText(number);
        tvNum.setTextColor(Color.parseColor(isDarkTheme ? "#C4B5FD" : "#5B16D0"));
        tvNum.setTextSize(TypedValue.COMPLEX_UNIT_SP, 20f);
        tvNum.setTypeface(fontExtraBold != null ? fontExtraBold : Typeface.DEFAULT_BOLD);
        box.addView(tvNum);

        TextView tvLbl = new TextView(this);
        tvLbl.setText(label);
        tvLbl.setTextColor(Color.parseColor(isDarkTheme ? "#A59EC2" : "#756F8C"));
        tvLbl.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12f);
        tvLbl.setTypeface(fontMedium != null ? fontMedium : Typeface.DEFAULT);
        box.addView(tvLbl);
        return box;
    }

    private static boolean containsIgnoreCase(List<String> list, String candidate) {
        for (String s : list) {
            if (s.equalsIgnoreCase(candidate)) return true;
        }
        return false;
    }

    private String resolveBatchLabel(Models.CourseCard c) {
        if (c.batchName != null && !c.batchName.trim().isEmpty()) {
            return c.batchName.trim().toUpperCase().replace("2027", "27").replace("2028", "28").replace("2026", "26");
        }
        if (c.className != null && !c.className.trim().isEmpty()) {
            return c.className.trim().toUpperCase();
        }
        return c.level != null ? c.level.toUpperCase() : "SSC 27";
    }

    private int dp(float value) {
        return Math.round(TypedValue.applyDimension(
                TypedValue.COMPLEX_UNIT_DIP, value, getResources().getDisplayMetrics()));
    }
}
