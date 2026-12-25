package com.learnix.app.ui.course;

import android.content.Intent;
import android.graphics.Color;
import android.graphics.Paint;
import android.graphics.drawable.GradientDrawable;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.view.View;
import android.view.animation.DecelerateInterpolator;
import android.view.animation.OvershootInterpolator;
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
import com.bumptech.glide.load.engine.DiskCacheStrategy;
import com.learnix.app.BuildConfig;
import com.learnix.app.LearnixNativeCore;
import com.learnix.app.R;
import com.learnix.app.core.ApiClient;
import com.learnix.app.core.DeviceCrypto;
import com.learnix.app.core.ForceUpdateManager;
import com.learnix.app.core.OfflineVaultManager;
import com.learnix.app.core.ThemeManager;
import com.learnix.app.core.UiInsets;
import com.learnix.app.data.Models;
import com.learnix.app.ui.auth.AuthActivity;

import java.util.HashMap;
import java.util.Map;

/**
 * Triple-Tier Course Enrollment & Upgrade Screen:
 * - Plan 0: 7-Day Free Trial · NO ADS (Mobile Exclusive, 1 time per physical device across all accounts)
 * - Plan 1: Ad-Free TK Pass (PAID_AD_FREE) with optional coupon support and lifetime zero ads
 * - Plan 2: Free Enrollment (FREE_ADS, ৳0) unlocking all course videos/notes with short skippable ads
 */
public class CourseEnrollActivity extends AppCompatActivity {
    private String slug;
    private Models.CourseDetail course;
    private String selectedMode = "PAID"; // "TRIAL" | "PAID" | "FREE"
    private boolean isUpgradingFromFree = false;
    private boolean trialEligible = false;

    private String appliedCouponCode = null;
    private int basePaidPriceCents = 49900;
    private int regularOrigPriceCents = 85000;
    private int baseDiscountPercent = 41;
    private int discountedPaidPriceCents = 49900;
    private int discountCents = 0;

    private ProgressBar enrollLoadingBar;
    private ScrollView enrollScrollContent;
    private LinearLayout enrollCardsContainer, enrollBottomBar;
    private ImageView ivEnrollCover;
    private TextView tvEnrollPlatformBadge, tvEnrollCourseTitle, tvEnrollInstructor, tvEnrollStats;

    private TextView tvPlanSelectorHeader, tvPlanTrialTitle, tvPlanTrialSub, tvPlanTrialPrice;
    private TextView tvPlanPaidTitle, tvPlanPaidPrice, tvPlanPaidOrigPrice, tvPlanPaidDiscountBadge;
    private LinearLayout cardPlanTrial, cardPlanPaid, cardPlanFree;

    private LinearLayout layoutCouponSection, layoutCouponInputBox, rowSummaryDiscount;
    private TextView tvToggleCoupon, tvEnrollCouponFeedback;
    private EditText etEnrollCoupon;
    private Button btnEnrollApplyCoupon, btnConfirmEnroll;
    private TextView tvSummaryOrigPrice, tvSummaryDiscountLabel, tvSummaryDiscountVal, tvSummaryFinalPrice, tvZeroPriceBanner;
    private LinearLayout enrollSuccessOverlay;
    private TextView tvSuccessCheckCircle, tvSuccessTitle, tvSuccessSubtitle;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        ThemeManager.applySavedTheme(this);
        super.onCreate(savedInstanceState);
        UiInsets.setupEdgeToEdge(this);
        UiInsets.enableScreenProtection(this);
        LearnixNativeCore.verifyOrDie(this, BuildConfig.DEBUG);
        ForceUpdateManager.setCurrentActivity(this);

        if (!ApiClient.isLoggedIn()) {
            startActivity(new Intent(this, AuthActivity.class));
            finish();
            return;
        }

        setContentView(R.layout.activity_course_enroll);
        UiInsets.applyTopInset(findViewById(R.id.enrollTopBar));
        UiInsets.applyBottomInset(findViewById(R.id.enrollBottomBar));

        slug = getIntent().getStringExtra("slug");
        if (slug == null || slug.isEmpty()) {
            finish();
            return;
        }

        String requestedInitialMode = getIntent().getStringExtra("initialMode");
        if ("FREE".equalsIgnoreCase(requestedInitialMode)) {
            selectedMode = "FREE";
        } else if ("TRIAL".equalsIgnoreCase(requestedInitialMode)) {
            selectedMode = "TRIAL";
        } else {
            selectedMode = "PAID";
        }

        ImageButton btnBack = findViewById(R.id.btnEnrollBack);
        btnBack.setOnClickListener(v -> finishWithFade());

        enrollLoadingBar = findViewById(R.id.enrollLoadingBar);
        enrollScrollContent = findViewById(R.id.enrollScrollContent);
        enrollCardsContainer = findViewById(R.id.enrollCardsContainer);
        enrollBottomBar = findViewById(R.id.enrollBottomBar);
        ivEnrollCover = findViewById(R.id.ivEnrollCover);
        tvEnrollPlatformBadge = findViewById(R.id.tvEnrollPlatformBadge);
        tvEnrollCourseTitle = findViewById(R.id.tvEnrollCourseTitle);
        tvEnrollInstructor = findViewById(R.id.tvEnrollInstructor);
        tvEnrollStats = findViewById(R.id.tvEnrollStats);

        tvPlanSelectorHeader = findViewById(R.id.tvPlanSelectorHeader);
        cardPlanTrial = findViewById(R.id.cardPlanTrial);
        tvPlanTrialTitle = findViewById(R.id.tvPlanTrialTitle);
        tvPlanTrialSub = findViewById(R.id.tvPlanTrialSub);
        tvPlanTrialPrice = findViewById(R.id.tvPlanTrialPrice);

        tvPlanPaidTitle = findViewById(R.id.tvPlanPaidTitle);
        tvPlanPaidPrice = findViewById(R.id.tvPlanPaidPrice);
        tvPlanPaidOrigPrice = findViewById(R.id.tvPlanPaidOrigPrice);
        tvPlanPaidDiscountBadge = findViewById(R.id.tvPlanPaidDiscountBadge);
        cardPlanPaid = findViewById(R.id.cardPlanPaid);
        cardPlanFree = findViewById(R.id.cardPlanFree);

        layoutCouponSection = findViewById(R.id.layoutCouponSection);
        layoutCouponInputBox = findViewById(R.id.layoutCouponInputBox);
        tvToggleCoupon = findViewById(R.id.tvToggleCoupon);
        etEnrollCoupon = findViewById(R.id.etEnrollCoupon);
        btnEnrollApplyCoupon = findViewById(R.id.btnEnrollApplyCoupon);
        tvEnrollCouponFeedback = findViewById(R.id.tvEnrollCouponFeedback);

        tvSummaryOrigPrice = findViewById(R.id.tvSummaryOrigPrice);
        rowSummaryDiscount = findViewById(R.id.rowSummaryDiscount);
        tvSummaryDiscountLabel = findViewById(R.id.tvSummaryDiscountLabel);
        tvSummaryDiscountVal = findViewById(R.id.tvSummaryDiscountVal);
        tvSummaryFinalPrice = findViewById(R.id.tvSummaryFinalPrice);
        tvZeroPriceBanner = findViewById(R.id.tvZeroPriceBanner);
        btnConfirmEnroll = findViewById(R.id.btnConfirmEnroll);

        enrollSuccessOverlay = findViewById(R.id.enrollSuccessOverlay);
        tvSuccessCheckCircle = findViewById(R.id.tvSuccessCheckCircle);
        tvSuccessTitle = findViewById(R.id.tvSuccessTitle);
        tvSuccessSubtitle = findViewById(R.id.tvSuccessSubtitle);

        cardPlanTrial.setOnClickListener(v -> {
            if (trialEligible) {
                selectedMode = "TRIAL";
                refreshPriceUi();
            } else {
                Toast.makeText(this, "7-Day Free Trial can only be claimed once per mobile device.", Toast.LENGTH_SHORT).show();
            }
        });
        cardPlanPaid.setOnClickListener(v -> {
            selectedMode = "PAID";
            refreshPriceUi();
        });
        cardPlanFree.setOnClickListener(v -> {
            if (!isUpgradingFromFree) {
                selectedMode = "FREE";
                refreshPriceUi();
            }
        });

        tvToggleCoupon.setOnClickListener(v -> {
            boolean showing = layoutCouponInputBox.getVisibility() == View.VISIBLE;
            layoutCouponInputBox.setVisibility(showing ? View.GONE : View.VISIBLE);
        });

        btnEnrollApplyCoupon.setOnClickListener(v -> applyOptionalCoupon());
        btnConfirmEnroll.setOnClickListener(v -> {
            v.animate().scaleX(0.97f).scaleY(0.97f).setDuration(80).withEndAction(() -> {
                v.animate().scaleX(1f).scaleY(1f).setDuration(100).start();
                executeEnrollment();
            }).start();
        });

        loadCourseForEnrollment();
    }

    private void loadCourseForEnrollment() {
        enrollLoadingBar.setVisibility(View.VISIBLE);
        ApiClient.get("/courses/" + slug, Models.CourseDetailResponse.class, new ApiClient.Callback<Models.CourseDetailResponse>() {
            @Override
            public void onSuccess(Models.CourseDetailResponse data) {
                enrollLoadingBar.setVisibility(View.GONE);
                if (data == null || data.course == null) {
                    Toast.makeText(CourseEnrollActivity.this, "Course unavailable", Toast.LENGTH_SHORT).show();
                    finishWithFade();
                    return;
                }
                course = data.course;
                boolean alreadyPaidAdFree = course.isEnrolled
                        && !course.adsEnabled
                        && "PAID_AD_FREE".equalsIgnoreCase(course.enrollmentTier);
                if (alreadyPaidAdFree) {
                    OfflineVaultManager.markCourseAdFree(CourseEnrollActivity.this, course.slug);
                    openCourseDetailsAndFinish();
                    return;
                }

                isUpgradingFromFree = course.isEnrolled
                        && !"PAID_AD_FREE".equalsIgnoreCase(course.enrollmentTier);
                trialEligible = !course.userHasUsedTrial && !course.trialActive;

                String requestedInitialMode = getIntent().getStringExtra("initialMode");
                if (isUpgradingFromFree) {
                    if (trialEligible && "TRIAL".equalsIgnoreCase(requestedInitialMode)) {
                        selectedMode = "TRIAL";
                    } else {
                        selectedMode = "PAID";
                    }
                } else if (trialEligible && (requestedInitialMode == null || "TRIAL".equalsIgnoreCase(requestedInitialMode))) {
                    selectedMode = "TRIAL";
                } else if ("TRIAL".equalsIgnoreCase(selectedMode) && !trialEligible) {
                    selectedMode = "PAID";
                }
                bindCourseData();
            }

            @Override
            public void onError(String message, int statusCode) {
                enrollLoadingBar.setVisibility(View.GONE);
                Toast.makeText(CourseEnrollActivity.this, message, Toast.LENGTH_LONG).show();
                finishWithFade();
            }
        });
    }

    private int resolveBasePaidCents() {
        if (course == null) return 49900;
        if (course.paidPriceCents > 0) return course.paidPriceCents;
        if (course.priceCents > 0) return course.priceCents;
        if (course.originalCents != null && course.originalCents > 0) return course.originalCents;
        return 49900;
    }

    private void bindCourseData() {
        basePaidPriceCents = resolveBasePaidCents();
        regularOrigPriceCents = Models.resolveOriginalCents(course != null ? course.originalCents : null, basePaidPriceCents);
        baseDiscountPercent = Models.resolveDiscountPercent(0, basePaidPriceCents, regularOrigPriceCents);
        discountedPaidPriceCents = basePaidPriceCents;
        discountCents = 0;

        enrollScrollContent.setVisibility(View.VISIBLE);
        enrollBottomBar.setVisibility(View.VISIBLE);

        enrollCardsContainer.setAlpha(0f);
        enrollCardsContainer.setTranslationY(24f);
        enrollCardsContainer.animate()
                .alpha(1f)
                .translationY(0f)
                .setDuration(240)
                .setInterpolator(new DecelerateInterpolator())
                .start();

        enrollBottomBar.setAlpha(0f);
        enrollBottomBar.setTranslationY(28f);
        enrollBottomBar.animate()
                .alpha(1f)
                .translationY(0f)
                .setDuration(240)
                .setInterpolator(new DecelerateInterpolator())
                .start();

        String badge = (course.category != null && course.category.name != null)
                ? course.category.name
                : "PREMIUM";
        if (course.batchName != null && !course.batchName.isEmpty()) {
            badge = badge + " · " + course.batchName;
        }
        tvEnrollPlatformBadge.setText(badge.toUpperCase());
        tvEnrollCourseTitle.setText(course.title);
        tvEnrollInstructor.setText("By " + course.instructorName
                + (course.instructorTitle != null ? " · " + course.instructorTitle : ""));
        tvEnrollStats.setText(course.totalLessons + " HD Lectures  ·  " + Models.formatDuration(course.totalDurationSec));

        Glide.with(this)
                .load(ApiClient.resolveUrl(course.coverUrl != null ? course.coverUrl : course.thumbnailUrl))
                .diskCacheStrategy(DiskCacheStrategy.ALL)
                .centerCrop()
                .placeholder(R.color.bg_surface_elevated)
                .into(ivEnrollCover);

        tvPlanPaidPrice.setText(Models.formatPrice(basePaidPriceCents));
        if (tvPlanPaidOrigPrice != null) {
            tvPlanPaidOrigPrice.setText(Models.formatPrice(regularOrigPriceCents));
            tvPlanPaidOrigPrice.setPaintFlags(tvPlanPaidOrigPrice.getPaintFlags() | Paint.STRIKE_THRU_TEXT_FLAG);
        }
        if (tvPlanPaidDiscountBadge != null) {
            if (baseDiscountPercent > 0) {
                tvPlanPaidDiscountBadge.setVisibility(View.VISIBLE);
                tvPlanPaidDiscountBadge.setText(baseDiscountPercent + "% OFF");
                GradientDrawable discBg = new GradientDrawable(
                        GradientDrawable.Orientation.LEFT_RIGHT,
                        new int[]{Color.parseColor("#059669"), Color.parseColor("#10B981")}
                );
                discBg.setCornerRadius(999f);
                tvPlanPaidDiscountBadge.setBackground(discBg);
            } else {
                tvPlanPaidDiscountBadge.setVisibility(View.GONE);
            }
        }

        if (trialEligible) {
            cardPlanTrial.setVisibility(View.VISIBLE);
            cardPlanTrial.setAlpha(1.0f);
            tvPlanTrialTitle.setText("7-Day Free Trial  ·  NO ADS");
            tvPlanTrialSub.setText("7 days 100% Ad-Free on mobile (1 time per device)");
            tvPlanTrialPrice.setText("৳0");
            tvPlanTrialPrice.setTextColor(ContextCompat.getColor(this, R.color.brand_purple));
        } else if (course.trialActive) {
            cardPlanTrial.setVisibility(View.GONE);
        } else {
            cardPlanTrial.setVisibility(View.VISIBLE);
            cardPlanTrial.setAlpha(0.55f);
            tvPlanTrialTitle.setText("7-Day Free Trial  ·  USED");
            tvPlanTrialSub.setText("Already claimed on this mobile device or account");
            tvPlanTrialPrice.setText("Used");
            tvPlanTrialPrice.setTextColor(ContextCompat.getColor(this, R.color.text_muted));
        }

        if (isUpgradingFromFree) {
            if (course.trialActive) {
                int daysLeft = Math.max(1, (int) Math.ceil(course.trialRemainingSec / 86400.0));
                tvPlanSelectorHeader.setText("7-DAY TRIAL ACTIVE (" + daysLeft + "D LEFT) · UPGRADE LIFETIME");
            } else {
                tvPlanSelectorHeader.setText("UPGRADE TO AD-FREE");
            }
            tvPlanPaidTitle.setText("Lifetime Ad-Free TK Pass  ·  NO ADS");
            cardPlanFree.setVisibility(View.GONE);
        } else {
            tvPlanSelectorHeader.setText("SELECT ENROLLMENT PLAN");
            tvPlanPaidTitle.setText("Ad-Free TK Pass  ·  NO ADS");
            cardPlanFree.setVisibility(View.VISIBLE);
        }

        refreshPriceUi();
    }

    private void stylePlanCard(LinearLayout card, boolean selected, int activeColor) {
        int surfaceBg = ContextCompat.getColor(this, R.color.bg_surface);
        int idleStroke = ContextCompat.getColor(this, R.color.bg_card_stroke);
        GradientDrawable gd = new GradientDrawable();
        gd.setCornerRadius(dp(15));
        if (selected) {
            int alphaTint = Color.argb(28, Color.red(activeColor), Color.green(activeColor), Color.blue(activeColor));
            gd.setColor(alphaTint);
            gd.setStroke(dp(2), activeColor);
        } else {
            gd.setColor(surfaceBg);
            gd.setStroke(dp(1), idleStroke);
        }
        card.setBackground(gd);
    }

    private void refreshPriceUi() {
        boolean trialSelected = trialEligible && "TRIAL".equals(selectedMode);
        boolean freeSelected = !isUpgradingFromFree && "FREE".equals(selectedMode);
        boolean paidSelected = !trialSelected && !freeSelected;

        stylePlanCard(cardPlanTrial, trialSelected, Color.parseColor("#7C3AED"));
        stylePlanCard(cardPlanPaid, paidSelected, Color.parseColor("#1570EF"));
        stylePlanCard(cardPlanFree, freeSelected, Color.parseColor("#10B981"));

        if (trialSelected) {
            layoutCouponSection.setVisibility(View.GONE);
            rowSummaryDiscount.setVisibility(View.GONE);
            tvSummaryOrigPrice.setText("৳0 (7-Day Ad-Free Trial)");
            tvSummaryFinalPrice.setText("৳0");

            tvZeroPriceBanner.setVisibility(View.VISIBLE);
            tvZeroPriceBanner.setText("7-Day Free Trial — Enjoy 100% Ad-Free classes & offline downloads for 7 days (1 time per mobile device).");
            tvZeroPriceBanner.setTextColor(ContextCompat.getColor(this, R.color.brand_purple));

            btnConfirmEnroll.setText("Start 7-Day Free Trial (No Ads) · ৳0");
        } else if (paidSelected) {
            layoutCouponSection.setVisibility(View.VISIBLE);
            String origLabel = Models.formatPrice(regularOrigPriceCents) + " → " + Models.formatPrice(basePaidPriceCents);
            String finLabel = discountedPaidPriceCents <= 0 ? "৳0" : Models.formatPrice(discountedPaidPriceCents);
            tvSummaryOrigPrice.setText(origLabel);
            tvSummaryFinalPrice.setText(finLabel);

            int catalogSavings = Math.max(0, regularOrigPriceCents - basePaidPriceCents);
            if (discountCents > 0 && appliedCouponCode != null) {
                rowSummaryDiscount.setVisibility(View.VISIBLE);
                tvSummaryDiscountLabel.setText("Total Savings (Offer + " + appliedCouponCode + ")");
                tvSummaryDiscountVal.setText("-" + Models.formatPrice(catalogSavings + discountCents));
            } else if (catalogSavings > 0) {
                rowSummaryDiscount.setVisibility(View.VISIBLE);
                tvSummaryDiscountLabel.setText("Offer Discount (" + baseDiscountPercent + "% OFF)");
                tvSummaryDiscountVal.setText("-" + Models.formatPrice(catalogSavings));
            } else {
                rowSummaryDiscount.setVisibility(View.GONE);
            }

            tvZeroPriceBanner.setVisibility(View.VISIBLE);
            tvZeroPriceBanner.setText("100% Lifetime Ad-Free Pass — Zero ads on course entry, videos & offline downloads.");
            tvZeroPriceBanner.setTextColor(ContextCompat.getColor(this, R.color.brand_blue));

            if (isUpgradingFromFree) {
                btnConfirmEnroll.setText("Upgrade to Ad-Free · " + finLabel);
            } else {
                btnConfirmEnroll.setText("Buy Ad-Free · " + finLabel);
            }
        } else {
            layoutCouponSection.setVisibility(View.GONE);
            rowSummaryDiscount.setVisibility(View.GONE);
            tvSummaryOrigPrice.setText("৳0 (Free w/ Ads)");
            tvSummaryFinalPrice.setText("৳0");

            tvZeroPriceBanner.setVisibility(View.VISIBLE);
            tvZeroPriceBanner.setText("Free Plan (With Ads) — Unlocks all videos & notes with short skippable ads. Upgrade anytime!");
            tvZeroPriceBanner.setTextColor(ContextCompat.getColor(this, R.color.accent_emerald));

            btnConfirmEnroll.setText("Enroll Free (With Ads) · ৳0");
        }
    }

    private void applyOptionalCoupon() {
        if (course == null) return;
        String code = etEnrollCoupon.getText().toString().trim();
        if (code.isEmpty()) return;

        btnEnrollApplyCoupon.setEnabled(false);
        Map<String, Object> body = new HashMap<>();
        body.put("courseId", course.id);
        body.put("code", code);

        ApiClient.post("/coupons/validate", body, Models.CouponValidateResponse.class, new ApiClient.Callback<Models.CouponValidateResponse>() {
            @Override
            public void onSuccess(Models.CouponValidateResponse data) {
                btnEnrollApplyCoupon.setEnabled(true);
                if (data != null && data.valid) {
                    appliedCouponCode = data.code;
                    discountedPaidPriceCents = Math.max(0, data.finalCents);
                    discountCents = Math.max(0, data.discountCents);
                    tvEnrollCouponFeedback.setText("Coupon " + data.code + " applied!");
                    tvEnrollCouponFeedback.setTextColor(ContextCompat.getColor(CourseEnrollActivity.this, R.color.accent_emerald));
                    tvEnrollCouponFeedback.setVisibility(View.VISIBLE);
                    refreshPriceUi();
                } else {
                    appliedCouponCode = null;
                    discountedPaidPriceCents = basePaidPriceCents;
                    discountCents = 0;
                    tvEnrollCouponFeedback.setText(data != null && data.message != null ? data.message : "Invalid coupon");
                    tvEnrollCouponFeedback.setTextColor(ContextCompat.getColor(CourseEnrollActivity.this, R.color.accent_rose));
                    tvEnrollCouponFeedback.setVisibility(View.VISIBLE);
                    refreshPriceUi();
                }
            }

            @Override
            public void onError(String message, int statusCode) {
                btnEnrollApplyCoupon.setEnabled(true);
                appliedCouponCode = null;
                discountedPaidPriceCents = basePaidPriceCents;
                discountCents = 0;
                tvEnrollCouponFeedback.setText(message);
                tvEnrollCouponFeedback.setTextColor(ContextCompat.getColor(CourseEnrollActivity.this, R.color.accent_rose));
                tvEnrollCouponFeedback.setVisibility(View.VISIBLE);
                refreshPriceUi();
            }
        });
    }

    private void executeEnrollment() {
        if (course == null) return;

        if (trialEligible && "TRIAL".equals(selectedMode)) {
            executeHardwareSevenDayTrial();
            return;
        }

        final String modeToSend = isUpgradingFromFree ? "PAID" : ("FREE".equals(selectedMode) ? "FREE" : "PAID");

        btnConfirmEnroll.setEnabled(false);
        btnConfirmEnroll.setText("PAID".equals(modeToSend) ? "Activating Ad-Free..." : "Activating Free Plan...");

        Map<String, Object> body = new HashMap<>();
        body.put("courseId", course.id);
        body.put("mode", modeToSend);
        if ("PAID".equals(modeToSend) && appliedCouponCode != null && !appliedCouponCode.isEmpty()) {
            body.put("couponCode", appliedCouponCode);
        }

        ApiClient.post("/coupons/checkout", body, Models.CheckoutResponse.class, new ApiClient.Callback<Models.CheckoutResponse>() {
            @Override
            public void onSuccess(Models.CheckoutResponse data) {
                if ("PAID".equals(modeToSend) || (data != null && !data.adsEnabled)) {
                    OfflineVaultManager.markCourseAdFree(CourseEnrollActivity.this, course.slug);
                    CourseDetailActivity.clearSessionAdState(course.slug);
                }
                playSuccessAnimationAndProceed(modeToSend);
            }

            @Override
            public void onError(String message, int statusCode) {
                btnConfirmEnroll.setEnabled(true);
                refreshPriceUi();
                Toast.makeText(CourseEnrollActivity.this, message, Toast.LENGTH_LONG).show();
            }
        });
    }

    private void executeHardwareSevenDayTrial() {
        if (LearnixNativeCore.getAndroidUserSlot() != 0) {
            Toast.makeText(this, "7-Day Free Trial is only available on the primary phone profile.", Toast.LENGTH_LONG).show();
            return;
        }
        if (LearnixNativeCore.isVpnOrProxyActive(this)) {
            Toast.makeText(this, "Please disable VPN or Proxy to activate your 7-Day Free Trial.", Toast.LENGTH_LONG).show();
            return;
        }

        btnConfirmEnroll.setEnabled(false);
        btnConfirmEnroll.setText("Verifying Device...");

        ApiClient.post("/coupons/trial/challenge", new HashMap<>(), Models.TrialChallengeResponse.class,
                new ApiClient.Callback<Models.TrialChallengeResponse>() {
                    @Override
                    public void onSuccess(Models.TrialChallengeResponse ch) {
                        if (ch == null || ch.challengeId == null || ch.challenge == null) {
                            btnConfirmEnroll.setEnabled(true);
                            refreshPriceUi();
                            Toast.makeText(CourseEnrollActivity.this, "Unable to start trial verification.", Toast.LENGTH_LONG).show();
                            return;
                        }
                        if (ch.serverTimeMs > 0) {
                            ApiClient.syncServerClock(ch.serverTimeMs);
                        }

                        ApiClient.runBackground(() -> {
                            try {
                                Map<String, Object> attestation = DeviceCrypto.buildChipTrialAttestationPayload(
                                        CourseEnrollActivity.this,
                                        ch.challengeId,
                                        ch.challenge
                                );
                                Map<String, Object> reqBody = new HashMap<>();
                                reqBody.put("courseId", course.id);
                                reqBody.put("attestation", attestation);

                                ApiClient.post("/coupons/trial/activate", reqBody, Models.CheckoutResponse.class,
                                        new ApiClient.Callback<Models.CheckoutResponse>() {
                                            @Override
                                            public void onSuccess(Models.CheckoutResponse data) {
                                                CourseDetailActivity.clearSessionAdState(course.slug);
                                                playSuccessAnimationAndProceed("TRIAL");
                                            }

                                            @Override
                                            public void onError(String message, int statusCode) {
                                                if (statusCode == 409) {
                                                    trialEligible = false;
                                                    selectedMode = "PAID";
                                                    bindCourseData();
                                                }
                                                btnConfirmEnroll.setEnabled(true);
                                                refreshPriceUi();
                                                Toast.makeText(CourseEnrollActivity.this, message, Toast.LENGTH_LONG).show();
                                            }
                                        });
                            } catch (Exception e) {
                                ApiClient.runMain(() -> {
                                    btnConfirmEnroll.setEnabled(true);
                                    refreshPriceUi();
                                    Toast.makeText(
                                            CourseEnrollActivity.this,
                                            e.getMessage() != null ? e.getMessage() : "Device verification failed",
                                            Toast.LENGTH_LONG
                                    ).show();
                                });
                            }
                        });
                    }

                    @Override
                    public void onError(String message, int statusCode) {
                        if (statusCode == 409) {
                            trialEligible = false;
                            selectedMode = "PAID";
                            bindCourseData();
                        }
                        btnConfirmEnroll.setEnabled(true);
                        refreshPriceUi();
                        Toast.makeText(CourseEnrollActivity.this, message, Toast.LENGTH_LONG).show();
                    }
                });
    }

    private void playSuccessAnimationAndProceed(String activatedMode) {
        enrollSuccessOverlay.setAlpha(0f);
        enrollSuccessOverlay.setVisibility(View.VISIBLE);
        enrollSuccessOverlay.animate().alpha(1f).setDuration(180).start();

        tvSuccessCheckCircle.setScaleX(0.35f);
        tvSuccessCheckCircle.setScaleY(0.35f);
        tvSuccessCheckCircle.animate()
                .scaleX(1f)
                .scaleY(1f)
                .setDuration(380)
                .setInterpolator(new OvershootInterpolator(1.6f))
                .start();

        String titleText;
        String subText;
        if ("TRIAL".equals(activatedMode)) {
            titleText = "7-Day Free Trial Activated!";
            subText = course.title + " is now 100% Ad-Free for 7 days across all lectures & downloads.";
        } else if ("PAID".equals(activatedMode)) {
            titleText = isUpgradingFromFree ? "Upgraded to Ad-Free!" : "Ad-Free Pass Activated!";
            subText = course.title + " is now 100% Ad-Free across all classes & downloads.";
        } else {
            titleText = "Free Enrollment Activated!";
            subText = course.title + " is now unlocked (Free w/ Ads). Upgrade anytime!";
        }

        tvSuccessTitle.setText(titleText);
        tvSuccessTitle.setAlpha(0f);
        tvSuccessTitle.setTranslationY(14f);
        tvSuccessTitle.animate()
                .alpha(1f)
                .translationY(0f)
                .setStartDelay(100)
                .setDuration(220)
                .start();

        tvSuccessSubtitle.setText(subText);
        tvSuccessSubtitle.setAlpha(0f);
        tvSuccessSubtitle.animate()
                .alpha(1f)
                .setStartDelay(150)
                .setDuration(220)
                .start();

        setResult(RESULT_OK);
        new Handler(Looper.getMainLooper()).postDelayed(this::openCourseDetailsAndFinish, 980);
    }

    private void openCourseDetailsAndFinish() {
        if (isFinishing()) return;
        boolean launchedFromDetail = getIntent().getBooleanExtra("fromDetail", false);
        boolean launchedFromPlayer = getIntent().getBooleanExtra("fromPlayer", false);
        if (!launchedFromDetail && !launchedFromPlayer && course != null) {
            Intent i = new Intent(this, CourseDetailActivity.class);
            i.putExtra("slug", course.slug);
            i.putExtra("title", course.title);
            startActivity(i);
        }
        finishWithFade();
    }

    private void finishWithFade() {
        finish();
        overridePendingTransition(R.anim.theme_fade_in, R.anim.theme_fade_out);
    }

    private int dp(int val) {
        return Math.round(val * getResources().getDisplayMetrics().density);
    }

    @Override
    public void onBackPressed() {
        super.onBackPressed();
        overridePendingTransition(R.anim.theme_fade_in, R.anim.theme_fade_out);
    }
}
