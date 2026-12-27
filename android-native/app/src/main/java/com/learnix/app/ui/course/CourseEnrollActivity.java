package com.learnix.app.ui.course;

import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.graphics.Color;
import android.graphics.Paint;
import android.graphics.drawable.GradientDrawable;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.view.View;
import android.view.animation.OvershootInterpolator;
import android.widget.EditText;
import android.widget.FrameLayout;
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
import com.learnix.app.core.ForceUpdateManager;
import com.learnix.app.core.OfflineVaultManager;
import com.learnix.app.core.ThemeManager;
import com.learnix.app.core.UiInsets;
import com.learnix.app.data.Models;
import com.learnix.app.ui.auth.AuthActivity;

import java.text.NumberFormat;
import java.util.HashMap;
import java.util.Locale;
import java.util.Map;

/**
 * Premium Course Buy / Checkout UI matching all 4 reference screenshots across Light (App default) & Dark modes:
 * 1. Clean 16:9 unobstructed course cover banner + bold title directly below
 * 2. Rounded Fee & Savings card (COMBO FEE / COURSE FEE, #0077C8 price, struck-through original price,
 *    mint X% OFF pill, mint Total Bundle Savings pill, divider, 2-column Students & Courses/Chapters stats)
 * 3. Warm amber DISCOUNT OFFER ENDS IN live 1s countdown card (DAYS, HRS, MIN, SEC boxes)
 * 4. COUPON CODE collapsible "Have a coupon code?" button -> "Enter code" + #0077C8 "Apply"
 * 5. PAYMENT METHOD 2-column bKash & Nagad cards with brand icons & blue checkmark + full-width Profile Balance card,
 *    inline TrxID verification, Combo/Course Fee summary bar, and #0077C8 "Pay ৳... & Enroll" button.
 */
public class CourseEnrollActivity extends AppCompatActivity {
    private static final String PREFS_OFFER_TIMER = "learnix_offer_timers";

    private String slug;
    private Models.CourseDetail course;
    private Models.WalletSummaryResponse wallet;
    private String selectedGateway = "BKASH"; // "BKASH" | "NAGAD"
    private boolean useWalletToggle = true;
    private boolean isComboBundle = false;
    private boolean isDarkTheme = false;

    private String appliedCouponCode = null;
    private int basePaidPriceCents = 49900;
    private int regularOrigPriceCents = 85000;
    private int baseDiscountPercent = 41;
    private int discountedPaidPriceCents = 49900;
    private int couponDiscountCents = 0;

    private long offerDeadlineMs = 0L;
    private final Handler timerHandler = new Handler(Looper.getMainLooper());
    private final Runnable timerTick = new Runnable() {
        @Override
        public void run() {
            if (isFinishing() || isDestroyed()) return;
            updateCountdownBoxes();
            timerHandler.postDelayed(this, 1000L);
        }
    };

    private ProgressBar enrollLoadingBar;
    private ScrollView enrollScrollContent;
    private ImageView ivEnrollCover;
    private TextView tvEnrollCourseTitle;

    // Fee card
    private LinearLayout cardEnrollFee, llSavingsPill;
    private TextView tvFeeEyebrow, tvPlanPaidPrice, tvPlanPaidOrigPrice, tvPlanPaidDiscountBadge, tvTotalSavingsText;
    private FrameLayout boxStatStudentsIcon, boxStatCoursesIcon;
    private TextView tvStatStudentsCount, tvStatCoursesCount, tvStatCoursesLabel;

    // Countdown card
    private LinearLayout cardOfferCountdown, boxCdDays, boxCdHrs, boxCdMin, boxCdSec;
    private TextView tvCountdownHeading, tvCdDays, tvCdHrs, tvCdMin, tvCdSec;
    private TextView tvCdDaysLbl, tvCdHrsLbl, tvCdMinLbl, tvCdSecLbl;

    // Coupon section
    private LinearLayout btnExpandCoupon, layoutCouponInputBox, layoutCouponAppliedBar;
    private TextView tvExpandCouponLabel, btnEnrollApplyCoupon, tvAppliedCouponInfo, btnRemoveCoupon, tvEnrollCouponFeedback;
    private EditText etEnrollCoupon;

    // Payment method section
    private LinearLayout cardMethodBkash, cardMethodNagad, cardMethodWallet, layoutGatewaySection, btnCopyMerchantRow;
    private FrameLayout boxLogoBkash, boxLogoNagad, boxLogoWallet;
    private TextView tvLabelBkash, tvLabelNagad, tvCheckoutWalletBalance, tvCheckoutWalletSub;
    private ImageView ivCheckBkash, ivCheckNagad, ivCheckWallet;
    private TextView tvMerchantInstruction, tvMerchantSubHint, tvCopyMerchantPill;
    private EditText etPayerPhone, etTransactionId;

    // Summary & Primary CTA
    private LinearLayout cardFeeSummaryBar;
    private TextView tvSummaryLabel, tvSummaryDeductionNote, tvSummaryFinalPrice, btnConfirmEnroll;

    // Celebration overlay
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

        isDarkTheme = ThemeManager.isDarkMode(this);

        setContentView(R.layout.activity_course_enroll);
        UiInsets.applyTopInset(findViewById(R.id.enrollTopBar));
        UiInsets.applyBottomInset(findViewById(R.id.enrollScrollContent));

        slug = getIntent().getStringExtra("slug");
        if (slug == null || slug.isEmpty()) {
            finish();
            return;
        }

        bindViews();
        applyAdaptiveCardStyling();
        initOfferDeadline();

        loadCheckoutData();
    }

    @Override
    protected void onResume() {
        super.onResume();
        timerHandler.removeCallbacks(timerTick);
        timerHandler.post(timerTick);
    }

    @Override
    protected void onPause() {
        super.onPause();
        timerHandler.removeCallbacks(timerTick);
    }

    @Override
    protected void onDestroy() {
        timerHandler.removeCallbacks(timerTick);
        super.onDestroy();
    }

    private void bindViews() {
        ImageButton btnBack = findViewById(R.id.btnEnrollBack);
        btnBack.setOnClickListener(v -> finish());

        enrollLoadingBar = findViewById(R.id.enrollLoadingBar);
        enrollScrollContent = findViewById(R.id.enrollScrollContent);
        ivEnrollCover = findViewById(R.id.ivEnrollCover);
        tvEnrollCourseTitle = findViewById(R.id.tvEnrollCourseTitle);

        cardEnrollFee = findViewById(R.id.cardEnrollFee);
        llSavingsPill = findViewById(R.id.llSavingsPill);
        tvFeeEyebrow = findViewById(R.id.tvFeeEyebrow);
        tvPlanPaidPrice = findViewById(R.id.tvPlanPaidPrice);
        tvPlanPaidOrigPrice = findViewById(R.id.tvPlanPaidOrigPrice);
        tvPlanPaidDiscountBadge = findViewById(R.id.tvPlanPaidDiscountBadge);
        tvTotalSavingsText = findViewById(R.id.tvTotalSavingsText);
        boxStatStudentsIcon = findViewById(R.id.boxStatStudentsIcon);
        boxStatCoursesIcon = findViewById(R.id.boxStatCoursesIcon);
        tvStatStudentsCount = findViewById(R.id.tvStatStudentsCount);
        tvStatCoursesCount = findViewById(R.id.tvStatCoursesCount);
        tvStatCoursesLabel = findViewById(R.id.tvStatCoursesLabel);

        cardOfferCountdown = findViewById(R.id.cardOfferCountdown);
        tvCountdownHeading = findViewById(R.id.tvCountdownHeading);
        boxCdDays = findViewById(R.id.boxCdDays);
        boxCdHrs = findViewById(R.id.boxCdHrs);
        boxCdMin = findViewById(R.id.boxCdMin);
        boxCdSec = findViewById(R.id.boxCdSec);
        tvCdDays = findViewById(R.id.tvCdDays);
        tvCdHrs = findViewById(R.id.tvCdHrs);
        tvCdMin = findViewById(R.id.tvCdMin);
        tvCdSec = findViewById(R.id.tvCdSec);
        tvCdDaysLbl = findViewById(R.id.tvCdDaysLbl);
        tvCdHrsLbl = findViewById(R.id.tvCdHrsLbl);
        tvCdMinLbl = findViewById(R.id.tvCdMinLbl);
        tvCdSecLbl = findViewById(R.id.tvCdSecLbl);

        btnExpandCoupon = findViewById(R.id.btnExpandCoupon);
        tvExpandCouponLabel = findViewById(R.id.tvExpandCouponLabel);
        layoutCouponInputBox = findViewById(R.id.layoutCouponInputBox);
        etEnrollCoupon = findViewById(R.id.etEnrollCoupon);
        btnEnrollApplyCoupon = findViewById(R.id.btnEnrollApplyCoupon);
        layoutCouponAppliedBar = findViewById(R.id.layoutCouponAppliedBar);
        tvAppliedCouponInfo = findViewById(R.id.tvAppliedCouponInfo);
        btnRemoveCoupon = findViewById(R.id.btnRemoveCoupon);
        tvEnrollCouponFeedback = findViewById(R.id.tvEnrollCouponFeedback);

        cardMethodBkash = findViewById(R.id.cardMethodBkash);
        cardMethodNagad = findViewById(R.id.cardMethodNagad);
        cardMethodWallet = findViewById(R.id.cardMethodWallet);
        boxLogoBkash = findViewById(R.id.boxLogoBkash);
        boxLogoNagad = findViewById(R.id.boxLogoNagad);
        boxLogoWallet = findViewById(R.id.boxLogoWallet);
        tvLabelBkash = findViewById(R.id.tvLabelBkash);
        tvLabelNagad = findViewById(R.id.tvLabelNagad);
        ivCheckBkash = findViewById(R.id.ivCheckBkash);
        ivCheckNagad = findViewById(R.id.ivCheckNagad);
        ivCheckWallet = findViewById(R.id.ivCheckWallet);
        tvCheckoutWalletBalance = findViewById(R.id.tvCheckoutWalletBalance);
        tvCheckoutWalletSub = findViewById(R.id.tvCheckoutWalletSub);

        layoutGatewaySection = findViewById(R.id.layoutGatewaySection);
        btnCopyMerchantRow = findViewById(R.id.btnCopyMerchantRow);
        tvMerchantInstruction = findViewById(R.id.tvMerchantInstruction);
        tvMerchantSubHint = findViewById(R.id.tvMerchantSubHint);
        tvCopyMerchantPill = findViewById(R.id.tvCopyMerchantPill);
        etPayerPhone = findViewById(R.id.etPayerPhone);
        etTransactionId = findViewById(R.id.etTransactionId);

        cardFeeSummaryBar = findViewById(R.id.cardFeeSummaryBar);
        tvSummaryLabel = findViewById(R.id.tvSummaryLabel);
        tvSummaryDeductionNote = findViewById(R.id.tvSummaryDeductionNote);
        tvSummaryFinalPrice = findViewById(R.id.tvSummaryFinalPrice);
        btnConfirmEnroll = findViewById(R.id.btnConfirmEnroll);

        enrollSuccessOverlay = findViewById(R.id.enrollSuccessOverlay);
        tvSuccessCheckCircle = findViewById(R.id.tvSuccessCheckCircle);
        tvSuccessTitle = findViewById(R.id.tvSuccessTitle);
        tvSuccessSubtitle = findViewById(R.id.tvSuccessSubtitle);

        btnExpandCoupon.setOnClickListener(v -> {
            btnExpandCoupon.setVisibility(View.GONE);
            layoutCouponInputBox.setVisibility(View.VISIBLE);
            etEnrollCoupon.requestFocus();
        });

        btnEnrollApplyCoupon.setOnClickListener(v -> applyOptionalCoupon());

        btnRemoveCoupon.setOnClickListener(v -> {
            appliedCouponCode = null;
            couponDiscountCents = 0;
            discountedPaidPriceCents = basePaidPriceCents;
            etEnrollCoupon.setText("");
            layoutCouponAppliedBar.setVisibility(View.GONE);
            tvEnrollCouponFeedback.setVisibility(View.GONE);
            btnExpandCoupon.setVisibility(View.VISIBLE);
            refreshPriceUi();
        });

        cardMethodBkash.setOnClickListener(v -> {
            selectedGateway = "BKASH";
            refreshPriceUi();
        });

        cardMethodNagad.setOnClickListener(v -> {
            selectedGateway = "NAGAD";
            refreshPriceUi();
        });

        cardMethodWallet.setOnClickListener(v -> {
            int avail = (wallet != null) ? Math.max(0, wallet.balanceCents) : 0;
            if (avail <= 0) {
                Toast.makeText(this, "Your Profile Balance is ৳0. Refer friends (+৳50) or top up in Profile!", Toast.LENGTH_SHORT).show();
                return;
            }
            useWalletToggle = !useWalletToggle;
            refreshPriceUi();
        });

        btnCopyMerchantRow.setOnClickListener(v -> {
            String num = resolveMerchantNumber();
            ClipboardManager cm = (ClipboardManager) getSystemService(Context.CLIPBOARD_SERVICE);
            if (cm != null) {
                cm.setPrimaryClip(ClipData.newPlainText("Payment Number", num.replaceAll("[^0-9]", "")));
                Toast.makeText(this, "Copied: " + num, Toast.LENGTH_SHORT).show();
            }
        });

        btnConfirmEnroll.setOnClickListener(v -> executeCheckout());
    }

    private void applyAdaptiveCardStyling() {
        int cardFill = isDarkTheme ? Color.parseColor("#111827") : Color.WHITE;
        int cardStroke = isDarkTheme ? Color.parseColor("#243247") : Color.parseColor("#E2E8F0");
        int primaryBlue = isDarkTheme ? Color.parseColor("#38BDF8") : Color.parseColor("#0077C8");

        // 1. Main Fee Card
        cardEnrollFee.setBackground(makeRoundedRect(cardFill, cardStroke, 18, 1));
        tvPlanPaidPrice.setTextColor(primaryBlue);
        tvStatStudentsCount.setTextColor(primaryBlue);

        int mintFill = isDarkTheme ? Color.parseColor("#0A2E22") : Color.parseColor("#ECFDF5");
        int mintStroke = isDarkTheme ? Color.parseColor("#065F46") : Color.parseColor("#A7F3D0");
        int mintText = isDarkTheme ? Color.parseColor("#34D399") : Color.parseColor("#059669");
        tvPlanPaidDiscountBadge.setBackground(makeRoundedRect(mintFill, mintStroke, 11, 1));
        tvPlanPaidDiscountBadge.setTextColor(mintText);
        llSavingsPill.setBackground(makeRoundedRect(mintFill, mintStroke, 10, 1));
        tvTotalSavingsText.setTextColor(mintText);

        boxStatStudentsIcon.setBackground(makeRoundedRect(
                isDarkTheme ? Color.parseColor("#102A45") : Color.parseColor("#EFF6FF"), 0, 11, 0));
        boxStatCoursesIcon.setBackground(makeRoundedRect(
                isDarkTheme ? Color.parseColor("#0A2E22") : Color.parseColor("#ECFDF5"), 0, 11, 0));

        // 2. Warm Amber Offer Countdown Card
        int amberCardFill = isDarkTheme ? Color.parseColor("#241B0B") : Color.parseColor("#FEF3C7");
        int amberCardStroke = isDarkTheme ? Color.parseColor("#573D12") : Color.parseColor("#FDE68A");
        cardOfferCountdown.setBackground(makeRoundedRect(amberCardFill, amberCardStroke, 16, 1));

        int cdBoxFill = isDarkTheme ? Color.parseColor("#151109") : Color.WHITE;
        int cdBoxStroke = isDarkTheme ? Color.parseColor("#473310") : Color.parseColor("#FEF08A");
        boxCdDays.setBackground(makeRoundedRect(cdBoxFill, cdBoxStroke, 12, 1));
        boxCdHrs.setBackground(makeRoundedRect(cdBoxFill, cdBoxStroke, 12, 1));
        boxCdMin.setBackground(makeRoundedRect(cdBoxFill, cdBoxStroke, 12, 1));
        boxCdSec.setBackground(makeRoundedRect(cdBoxFill, cdBoxStroke, 12, 1));

        int cdNumColor = isDarkTheme ? Color.parseColor("#FBBF24") : Color.parseColor("#9A4A10");
        int cdLblColor = isDarkTheme ? Color.parseColor("#F59E0B") : Color.parseColor("#A16207");
        tvCountdownHeading.setTextColor(isDarkTheme ? Color.parseColor("#FCD34D") : Color.parseColor("#9A5B13"));
        tvCdDays.setTextColor(cdNumColor);
        tvCdHrs.setTextColor(cdNumColor);
        tvCdMin.setTextColor(cdNumColor);
        tvCdSec.setTextColor(cdNumColor);
        tvCdDaysLbl.setTextColor(cdLblColor);
        tvCdHrsLbl.setTextColor(cdLblColor);
        tvCdMinLbl.setTextColor(cdLblColor);
        tvCdSecLbl.setTextColor(cdLblColor);

        // 3. Collapsible & Expanded Coupon Controls
        int couponBtnFill = isDarkTheme ? Color.parseColor("#0D253C") : Color.parseColor("#EBF7FF");
        int couponBtnStroke = isDarkTheme ? Color.parseColor("#1D4E78") : Color.parseColor("#BAE6FD");
        btnExpandCoupon.setBackground(makeRoundedRect(couponBtnFill, couponBtnStroke, 13, 1));
        tvExpandCouponLabel.setTextColor(primaryBlue);

        etEnrollCoupon.setBackground(makeRoundedRect(cardFill, cardStroke, 13, 1));
        btnEnrollApplyCoupon.setBackground(makeRoundedRect(Color.parseColor("#0077C8"), 0, 13, 0));
        layoutCouponAppliedBar.setBackground(makeRoundedRect(mintFill, mintStroke, 12, 1));
        tvAppliedCouponInfo.setTextColor(mintText);

        // 4. Brand Logo Mini-Squares & Gateway Verification Box
        int logoSqFill = isDarkTheme ? Color.parseColor("#1E293B") : Color.WHITE;
        int logoSqStroke = isDarkTheme ? Color.parseColor("#334155") : Color.parseColor("#E2E8F0");
        boxLogoBkash.setBackground(makeRoundedRect(logoSqFill, logoSqStroke, 9, 1));
        boxLogoNagad.setBackground(makeRoundedRect(logoSqFill, logoSqStroke, 9, 1));
        boxLogoWallet.setBackground(makeRoundedRect(logoSqFill, logoSqStroke, 9, 1));

        layoutGatewaySection.setBackground(makeRoundedRect(cardFill, cardStroke, 15, 1));
        btnCopyMerchantRow.setBackground(makeRoundedRect(
                isDarkTheme ? Color.parseColor("#0D253C") : Color.parseColor("#F0F9FF"),
                couponBtnStroke, 11, 1));
        tvCopyMerchantPill.setBackground(makeRoundedRect(
                isDarkTheme ? Color.parseColor("#16395B") : Color.WHITE,
                couponBtnStroke, 8, 1));
        tvCopyMerchantPill.setTextColor(primaryBlue);

        int inputFill = isDarkTheme ? Color.parseColor("#0F172A") : Color.parseColor("#F8FAFC");
        etPayerPhone.setBackground(makeRoundedRect(inputFill, cardStroke, 11, 1));
        etTransactionId.setBackground(makeRoundedRect(inputFill, cardStroke, 11, 1));

        // 5. Summary Bar & Primary #0077C8 Pay CTA
        int summaryFill = isDarkTheme ? Color.parseColor("#141E30") : Color.parseColor("#EFF4F9");
        cardFeeSummaryBar.setBackground(makeRoundedRect(summaryFill, cardStroke, 13, 1));
        btnConfirmEnroll.setBackground(makeRoundedRect(Color.parseColor("#0077C8"), 0, 14, 0));
    }

    private GradientDrawable makeRoundedRect(int fillColor, int strokeColor, float radiusDp, float strokeDp) {
        GradientDrawable gd = new GradientDrawable();
        gd.setCornerRadius(dp(radiusDp));
        gd.setColor(fillColor);
        if (strokeDp > 0 && strokeColor != 0) {
            gd.setStroke(Math.max(1, dp(strokeDp)), strokeColor);
        }
        return gd;
    }

    private void initOfferDeadline() {
        SharedPreferences sp = getSharedPreferences(PREFS_OFFER_TIMER, MODE_PRIVATE);
        String key = "deadline_" + slug;
        long now = System.currentTimeMillis();
        long saved = sp.getLong(key, 0L);
        if (saved <= now + 60_000L) {
            int hash = Math.abs(slug.hashCode());
            long durationMs = ((8L + (hash % 4)) * 86_400_000L)
                    + ((9L + (hash % 11)) * 3_600_000L)
                    + ((22L + (hash % 35)) * 60_000L)
                    + 54_000L;
            saved = now + durationMs;
            sp.edit().putLong(key, saved).apply();
        }
        offerDeadlineMs = saved;
        updateCountdownBoxes();
    }

    private void updateCountdownBoxes() {
        long remSec = Math.max(0L, (offerDeadlineMs - System.currentTimeMillis()) / 1000L);
        long days = remSec / 86400L;
        long hrs = (remSec % 86400L) / 3600L;
        long mins = (remSec % 3600L) / 60L;
        long secs = remSec % 60L;

        tvCdDays.setText(String.format(Locale.US, "%02d", days));
        tvCdHrs.setText(String.format(Locale.US, "%02d", hrs));
        tvCdMin.setText(String.format(Locale.US, "%02d", mins));
        tvCdSec.setText(String.format(Locale.US, "%02d", secs));
    }

    private void loadCheckoutData() {
        enrollLoadingBar.setVisibility(View.VISIBLE);
        ApiClient.get("/wallet/summary", Models.WalletSummaryResponse.class,
                new ApiClient.Callback<Models.WalletSummaryResponse>() {
                    @Override
                    public void onSuccess(Models.WalletSummaryResponse data) {
                        wallet = data;
                        if (wallet != null && wallet.verifiedPhone != null && etPayerPhone.getText().toString().trim().isEmpty()) {
                            etPayerPhone.setText(wallet.verifiedPhone);
                        }
                        if (course != null) refreshPriceUi();
                    }

                    @Override
                    public void onError(String message, int statusCode) {
                        // Non-fatal
                    }
                });

        ApiClient.get("/courses/" + slug, Models.CourseDetailResponse.class,
                new ApiClient.Callback<Models.CourseDetailResponse>() {
                    @Override
                    public void onSuccess(Models.CourseDetailResponse data) {
                        enrollLoadingBar.setVisibility(View.GONE);
                        if (data == null || data.course == null) {
                            Toast.makeText(CourseEnrollActivity.this, "Course unavailable", Toast.LENGTH_SHORT).show();
                            finish();
                            return;
                        }
                        course = data.course;
                        if (course.isEnrolled) {
                            OfflineVaultManager.markCourseAdFree(CourseEnrollActivity.this, course.slug);
                            openCourseDetailsAndFinish();
                            return;
                        }
                        bindCourseData();
                    }

                    @Override
                    public void onError(String message, int statusCode) {
                        enrollLoadingBar.setVisibility(View.GONE);
                        Toast.makeText(CourseEnrollActivity.this, message, Toast.LENGTH_LONG).show();
                        finish();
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
        regularOrigPriceCents = Models.resolveOriginalCents(course.originalCents, basePaidPriceCents);
        baseDiscountPercent = Models.resolveDiscountPercent(course.discountPercent, basePaidPriceCents, regularOrigPriceCents);
        discountedPaidPriceCents = basePaidPriceCents;
        couponDiscountCents = 0;

        int subjectCount = (course.subjects != null) ? course.subjects.size() : 0;
        int chapterCount = (course.chapters != null) ? course.chapters.size() : 0;
        if (chapterCount == 0 && course.subjects != null) {
            for (Models.CourseSubject s : course.subjects) {
                if (s != null && s.chapters != null) chapterCount += s.chapters.size();
            }
        }
        String lowerTitle = course.title != null ? course.title.toLowerCase(Locale.US) : "";
        isComboBundle = subjectCount > 1 || lowerTitle.contains("combo") || lowerTitle.contains("frb")
                || lowerTitle.contains("frpb") || lowerTitle.contains("batch") || lowerTitle.contains("full");

        enrollScrollContent.setVisibility(View.VISIBLE);

        Glide.with(this)
                .load(ApiClient.resolveUrl(course.coverUrl != null && !course.coverUrl.isEmpty()
                        ? course.coverUrl : course.thumbnailUrl))
                .diskCacheStrategy(DiskCacheStrategy.ALL)
                .centerCrop()
                .placeholder(R.color.bg_surface_elevated)
                .into(ivEnrollCover);

        tvEnrollCourseTitle.setText(course.title);
        tvFeeEyebrow.setText(isComboBundle ? "COMBO FEE" : "COURSE FEE");
        tvSummaryLabel.setText(isComboBundle ? "Combo Fee" : "Course Fee");

        tvPlanPaidOrigPrice.setPaintFlags(tvPlanPaidOrigPrice.getPaintFlags() | Paint.STRIKE_THRU_TEXT_FLAG);
        tvPlanPaidOrigPrice.setText(formatCommaTaka(regularOrigPriceCents));

        // Students & Courses/Chapters metrics
        int realEnrollments = Math.max(0, course.enrollmentCount);
        int displayStudents = realEnrollments >= 50
                ? realEnrollments
                : (1240 + (Math.abs((course.id != null ? course.id : slug).hashCode()) % 4600) + realEnrollments);
        tvStatStudentsCount.setText(NumberFormat.getIntegerInstance(Locale.US).format(displayStudents) + "+");

        if (subjectCount > 1) {
            tvStatCoursesCount.setText(String.valueOf(subjectCount));
            tvStatCoursesLabel.setText("Courses");
        } else if (chapterCount > 0) {
            tvStatCoursesCount.setText(String.valueOf(chapterCount));
            tvStatCoursesLabel.setText("Chapters");
        } else {
            tvStatCoursesCount.setText(String.valueOf(Math.max(1, course.totalLessons)));
            tvStatCoursesLabel.setText("Lectures");
        }

        refreshPriceUi();
    }

    private String formatCommaTaka(int cents) {
        int tk = Math.max(0, (int) Math.round(cents / 100.0));
        return "৳" + NumberFormat.getIntegerInstance(Locale.US).format(tk);
    }

    private String formatPlainTaka(int cents) {
        int tk = Math.max(0, (int) Math.ceil(cents / 100.0));
        return "৳" + tk;
    }

    private String resolveMerchantNumber() {
        if (wallet != null && wallet.paymentGateways != null) {
            if ("BKASH".equalsIgnoreCase(selectedGateway) && wallet.paymentGateways.bkashNumber != null) {
                return wallet.paymentGateways.bkashNumber;
            }
            if ("NAGAD".equalsIgnoreCase(selectedGateway) && wallet.paymentGateways.nagadNumber != null) {
                return wallet.paymentGateways.nagadNumber;
            }
        }
        return "BKASH".equalsIgnoreCase(selectedGateway) ? "01700-000000" : "01800-000000";
    }

    private void refreshPriceUi() {
        int availWalletCents = (wallet != null) ? Math.max(0, wallet.balanceCents) : 0;
        int availWalletTk = availWalletCents / 100;
        boolean walletActive = availWalletCents > 0 && useWalletToggle;
        int walletUsedCents = walletActive ? Math.min(availWalletCents, discountedPaidPriceCents) : 0;
        int remainingGatewayCents = Math.max(0, discountedPaidPriceCents - walletUsedCents);

        // Update Fee Card price, % OFF, and Total Savings
        tvPlanPaidPrice.setText(formatCommaTaka(discountedPaidPriceCents));
        int effectiveOffPct = Models.resolveDiscountPercent(0, discountedPaidPriceCents, regularOrigPriceCents);
        if (effectiveOffPct <= 0) effectiveOffPct = baseDiscountPercent;
        tvPlanPaidDiscountBadge.setText(effectiveOffPct + "% OFF");

        int totalSavedCents = Math.max(0, regularOrigPriceCents - discountedPaidPriceCents);
        String savingsLabel = isComboBundle ? "Total Bundle Savings: " : "Total Savings: ";
        tvTotalSavingsText.setText(savingsLabel + formatCommaTaka(totalSavedCents));

        // Update Payment Method Cards (2-column bKash / Nagad + Full-width Profile Balance)
        boolean isBkash = "BKASH".equalsIgnoreCase(selectedGateway);
        int selectedFill = isDarkTheme ? Color.parseColor("#0D2844") : Color.parseColor("#EBF7FF");
        int selectedStroke = isDarkTheme ? Color.parseColor("#38BDF8") : Color.parseColor("#0077C8");
        int idleFill = isDarkTheme ? Color.parseColor("#111827") : Color.parseColor("#F8FAFC");
        int idleStroke = isDarkTheme ? Color.parseColor("#243247") : Color.parseColor("#E2E8F0");
        int activeLabelColor = isDarkTheme ? Color.parseColor("#38BDF8") : Color.parseColor("#0077C8");
        int idleLabelColor = ContextCompat.getColor(this, R.color.text_primary);

        boolean highlightGateways = remainingGatewayCents > 0;
        boolean bkashActive = highlightGateways && isBkash;
        boolean nagadActive = highlightGateways && !isBkash;

        cardMethodBkash.setBackground(makeRoundedRect(
                bkashActive ? selectedFill : idleFill,
                bkashActive ? selectedStroke : idleStroke,
                14, bkashActive ? 2f : 1f));
        tvLabelBkash.setTextColor(bkashActive ? activeLabelColor : idleLabelColor);
        ivCheckBkash.setVisibility(bkashActive ? View.VISIBLE : View.GONE);

        cardMethodNagad.setBackground(makeRoundedRect(
                nagadActive ? selectedFill : idleFill,
                nagadActive ? selectedStroke : idleStroke,
                14, nagadActive ? 2f : 1f));
        tvLabelNagad.setTextColor(nagadActive ? activeLabelColor : idleLabelColor);
        ivCheckNagad.setVisibility(nagadActive ? View.VISIBLE : View.GONE);

        cardMethodWallet.setBackground(makeRoundedRect(
                walletActive ? selectedFill : idleFill,
                walletActive ? selectedStroke : idleStroke,
                14, walletActive ? 2f : 1f));
        tvCheckoutWalletBalance.setText("Profile Balance (৳" + availWalletTk + ")");
        tvCheckoutWalletBalance.setTextColor(walletActive ? activeLabelColor : idleLabelColor);
        ivCheckWallet.setVisibility(walletActive ? View.VISIBLE : View.GONE);

        if (walletActive) {
            tvCheckoutWalletSub.setText("Applying " + formatPlainTaka(walletUsedCents) + " toward this enrollment");
        } else if (availWalletCents > 0) {
            tvCheckoutWalletSub.setText("Tap to deduct ৳" + availWalletTk + " from total fee");
        } else {
            tvCheckoutWalletSub.setText("Refer friends (+৳50) or top up in Profile");
        }

        // Gateway TrxID Verification Panel
        if (remainingGatewayCents > 0) {
            layoutGatewaySection.setVisibility(View.VISIBLE);
            String gwName = isBkash ? "bKash" : "Nagad";
            String mNum = resolveMerchantNumber();
            tvMerchantInstruction.setText("Send Money to " + gwName + ": " + mNum);
            tvMerchantSubHint.setText("Send " + formatCommaTaka(remainingGatewayCents) + " & enter your sender number + TrxID below");
            etPayerPhone.setHint("Your " + gwName + " Number (01XXXXXXXXX)");
        } else {
            layoutGatewaySection.setVisibility(View.GONE);
        }

        // Summary Bar & Primary CTA Button
        tvSummaryFinalPrice.setText(formatPlainTaka(remainingGatewayCents));
        if (couponDiscountCents > 0 || walletUsedCents > 0) {
            StringBuilder sb = new StringBuilder();
            if (couponDiscountCents > 0 && appliedCouponCode != null) {
                sb.append("Coupon ").append(appliedCouponCode).append(" (-").append(formatPlainTaka(couponDiscountCents)).append(")");
            }
            if (walletUsedCents > 0) {
                if (sb.length() > 0) sb.append(" · ");
                sb.append("Balance (-").append(formatPlainTaka(walletUsedCents)).append(")");
            }
            tvSummaryDeductionNote.setText(sb.toString());
            tvSummaryDeductionNote.setVisibility(View.VISIBLE);
        } else {
            tvSummaryDeductionNote.setVisibility(View.GONE);
        }

        if (remainingGatewayCents > 0) {
            btnConfirmEnroll.setText("Pay " + formatPlainTaka(remainingGatewayCents) + " & Enroll");
        } else {
            btnConfirmEnroll.setText("Pay ৳0 & Enroll (Using " + formatPlainTaka(walletUsedCents) + " Balance)");
        }
    }

    private void applyOptionalCoupon() {
        if (course == null) return;
        String code = etEnrollCoupon.getText().toString().trim();
        if (code.isEmpty()) {
            Toast.makeText(this, "Please enter a coupon code", Toast.LENGTH_SHORT).show();
            return;
        }

        btnEnrollApplyCoupon.setEnabled(false);
        btnEnrollApplyCoupon.setText("...");
        tvEnrollCouponFeedback.setVisibility(View.GONE);

        Map<String, String> body = new HashMap<>();
        body.put("courseId", course.id);
        body.put("code", code);

        ApiClient.post("/coupons/validate", body, Models.CouponValidateResponse.class,
                new ApiClient.Callback<Models.CouponValidateResponse>() {
                    @Override
                    public void onSuccess(Models.CouponValidateResponse data) {
                        btnEnrollApplyCoupon.setEnabled(true);
                        btnEnrollApplyCoupon.setText("Apply");
                        if (data != null && data.valid) {
                            appliedCouponCode = data.code;
                            couponDiscountCents = data.discountCents;
                            discountedPaidPriceCents = data.finalCents;
                            layoutCouponInputBox.setVisibility(View.GONE);
                            layoutCouponAppliedBar.setVisibility(View.VISIBLE);
                            tvAppliedCouponInfo.setText("Coupon " + data.code + " applied · Saved " + formatCommaTaka(data.discountCents));
                            refreshPriceUi();
                        }
                    }

                    @Override
                    public void onError(String message, int statusCode) {
                        btnEnrollApplyCoupon.setEnabled(true);
                        btnEnrollApplyCoupon.setText("Apply");
                        appliedCouponCode = null;
                        couponDiscountCents = 0;
                        discountedPaidPriceCents = basePaidPriceCents;
                        tvEnrollCouponFeedback.setText(message);
                        tvEnrollCouponFeedback.setTextColor(Color.parseColor("#EF4444"));
                        tvEnrollCouponFeedback.setVisibility(View.VISIBLE);
                        refreshPriceUi();
                    }
                });
    }

    private void executeCheckout() {
        if (course == null) return;
        int availWalletCents = (wallet != null) ? Math.max(0, wallet.balanceCents) : 0;
        boolean useWallet = availWalletCents > 0 && useWalletToggle;
        int walletUsedCents = useWallet ? Math.min(availWalletCents, discountedPaidPriceCents) : 0;
        int remainingGatewayCents = Math.max(0, discountedPaidPriceCents - walletUsedCents);

        String payerPhone = etPayerPhone.getText().toString().trim();
        String trxId = etTransactionId.getText().toString().trim().toUpperCase(Locale.US);

        if (remainingGatewayCents > 0) {
            if (payerPhone.replaceAll("\\D+", "").length() < 11) {
                Toast.makeText(this, "Enter a valid 11-digit " + ("BKASH".equals(selectedGateway) ? "bKash" : "Nagad") + " number.", Toast.LENGTH_SHORT).show();
                etPayerPhone.requestFocus();
                return;
            }
            if (trxId.length() < 6) {
                Toast.makeText(this, "Enter a valid Transaction ID (TrxID).", Toast.LENGTH_SHORT).show();
                etTransactionId.requestFocus();
                return;
            }
        }

        btnConfirmEnroll.setEnabled(false);
        btnConfirmEnroll.setText("Processing...");

        Map<String, Object> body = new HashMap<>();
        body.put("courseId", course.id);
        body.put("useWalletBalance", useWallet);
        body.put("paymentMethod", remainingGatewayCents == 0 ? "WALLET" : selectedGateway);
        if (appliedCouponCode != null) {
            body.put("couponCode", appliedCouponCode);
        }
        if (remainingGatewayCents > 0) {
            body.put("payerPhone", payerPhone);
            body.put("transactionId", trxId);
        }

        ApiClient.post("/coupons/checkout", body, Models.CheckoutResponse.class,
                new ApiClient.Callback<Models.CheckoutResponse>() {
                    @Override
                    public void onSuccess(Models.CheckoutResponse data) {
                        OfflineVaultManager.markCourseAdFree(CourseEnrollActivity.this, course.slug);
                        CourseDetailActivity.clearSessionAdState(course.slug);
                        showSuccessCelebration();
                    }

                    @Override
                    public void onError(String message, int statusCode) {
                        btnConfirmEnroll.setEnabled(true);
                        refreshPriceUi();
                        Toast.makeText(CourseEnrollActivity.this, message, Toast.LENGTH_LONG).show();
                    }
                });
    }

    private void showSuccessCelebration() {
        tvSuccessTitle.setText("Course Unlocked!");
        tvSuccessSubtitle.setText(course.title + " is now active with full HD lectures, notes & exams.");
        enrollSuccessOverlay.setVisibility(View.VISIBLE);
        enrollSuccessOverlay.setAlpha(0f);
        enrollSuccessOverlay.animate().alpha(1f).setDuration(220).start();
        tvSuccessCheckCircle.setScaleX(0.3f);
        tvSuccessCheckCircle.setScaleY(0.3f);
        tvSuccessCheckCircle.animate()
                .scaleX(1f)
                .scaleY(1f)
                .setDuration(420)
                .setInterpolator(new OvershootInterpolator(1.7f))
                .start();

        new Handler(Looper.getMainLooper()).postDelayed(this::openCourseDetailsAndFinish, 1050);
    }

    private void openCourseDetailsAndFinish() {
        boolean fromDetail = getIntent().getBooleanExtra("fromDetail", false);
        if (!fromDetail && course != null) {
            Intent i = new Intent(this, CourseDetailActivity.class);
            i.putExtra("slug", course.slug);
            i.putExtra("title", course.title);
            startActivity(i);
        }
        setResult(RESULT_OK);
        finish();
    }

    private int dp(float value) {
        return Math.round(value * getResources().getDisplayMetrics().density);
    }
}
