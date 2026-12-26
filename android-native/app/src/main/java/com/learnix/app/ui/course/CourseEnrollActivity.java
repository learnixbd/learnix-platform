package com.learnix.app.ui.course;

import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Context;
import android.content.Intent;
import android.graphics.Color;
import android.graphics.Paint;
import android.graphics.drawable.GradientDrawable;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.view.View;
import android.view.animation.OvershootInterpolator;
import android.widget.Button;
import android.widget.CheckBox;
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
import com.learnix.app.core.ForceUpdateManager;
import com.learnix.app.core.OfflineVaultManager;
import com.learnix.app.core.ThemeManager;
import com.learnix.app.core.UiInsets;
import com.learnix.app.data.Models;
import com.learnix.app.ui.auth.AuthActivity;

import java.util.HashMap;
import java.util.Map;

/**
 * Pure Paid Course Checkout Screen (Zero Ads, Zero 7-Day Trial):
 * - Supports Profile / Referral Wallet Balance deduction (full or partial)
 * - Supports direct bKash or Nagad payment
 * - Supports optional promotional coupon validation
 */
public class CourseEnrollActivity extends AppCompatActivity {
    private String slug;
    private Models.CourseDetail course;
    private Models.WalletSummaryResponse wallet;
    private String selectedGateway = "BKASH"; // "BKASH" | "NAGAD"

    private String appliedCouponCode = null;
    private int basePaidPriceCents = 49900;
    private int regularOrigPriceCents = 85000;
    private int baseDiscountPercent = 41;
    private int discountedPaidPriceCents = 49900;
    private int discountCents = 0;

    private ProgressBar enrollLoadingBar;
    private ScrollView enrollScrollContent;
    private LinearLayout enrollBottomBar;
    private ImageView ivEnrollCover;
    private TextView tvEnrollPlatformBadge, tvEnrollCourseTitle, tvEnrollInstructor, tvEnrollStats;
    private TextView tvPlanPaidPrice, tvPlanPaidOrigPrice, tvPlanPaidDiscountBadge;

    private TextView tvCheckoutWalletBalance, tvCheckoutWalletSub;
    private CheckBox cbUseWalletBalance;

    private LinearLayout layoutCouponInputBox, rowSummaryDiscount, rowSummaryWallet, layoutGatewaySection;
    private TextView tvToggleCoupon, tvEnrollCouponFeedback;
    private EditText etEnrollCoupon;
    private Button btnEnrollApplyCoupon, btnConfirmEnroll;

    private TextView btnSelectBkash, btnSelectNagad, tvMerchantInstruction;
    private EditText etPayerPhone, etTransactionId;

    private TextView tvSummaryOrigPrice, tvSummaryDiscountLabel, tvSummaryDiscountVal, tvSummaryWalletVal, tvSummaryFinalPrice;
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

        ImageButton btnBack = findViewById(R.id.btnEnrollBack);
        btnBack.setOnClickListener(v -> finish());

        enrollLoadingBar = findViewById(R.id.enrollLoadingBar);
        enrollScrollContent = findViewById(R.id.enrollScrollContent);
        enrollBottomBar = findViewById(R.id.enrollBottomBar);
        ivEnrollCover = findViewById(R.id.ivEnrollCover);
        tvEnrollPlatformBadge = findViewById(R.id.tvEnrollPlatformBadge);
        tvEnrollCourseTitle = findViewById(R.id.tvEnrollCourseTitle);
        tvEnrollInstructor = findViewById(R.id.tvEnrollInstructor);
        tvEnrollStats = findViewById(R.id.tvEnrollStats);

        tvPlanPaidPrice = findViewById(R.id.tvPlanPaidPrice);
        tvPlanPaidOrigPrice = findViewById(R.id.tvPlanPaidOrigPrice);
        tvPlanPaidDiscountBadge = findViewById(R.id.tvPlanPaidDiscountBadge);

        tvCheckoutWalletBalance = findViewById(R.id.tvCheckoutWalletBalance);
        tvCheckoutWalletSub = findViewById(R.id.tvCheckoutWalletSub);
        cbUseWalletBalance = findViewById(R.id.cbUseWalletBalance);

        layoutCouponInputBox = findViewById(R.id.layoutCouponInputBox);
        tvToggleCoupon = findViewById(R.id.tvToggleCoupon);
        etEnrollCoupon = findViewById(R.id.etEnrollCoupon);
        btnEnrollApplyCoupon = findViewById(R.id.btnEnrollApplyCoupon);
        tvEnrollCouponFeedback = findViewById(R.id.tvEnrollCouponFeedback);

        layoutGatewaySection = findViewById(R.id.layoutGatewaySection);
        btnSelectBkash = findViewById(R.id.btnSelectBkash);
        btnSelectNagad = findViewById(R.id.btnSelectNagad);
        tvMerchantInstruction = findViewById(R.id.tvMerchantInstruction);
        etPayerPhone = findViewById(R.id.etPayerPhone);
        etTransactionId = findViewById(R.id.etTransactionId);

        tvSummaryOrigPrice = findViewById(R.id.tvSummaryOrigPrice);
        rowSummaryDiscount = findViewById(R.id.rowSummaryDiscount);
        tvSummaryDiscountLabel = findViewById(R.id.tvSummaryDiscountLabel);
        tvSummaryDiscountVal = findViewById(R.id.tvSummaryDiscountVal);
        rowSummaryWallet = findViewById(R.id.rowSummaryWallet);
        tvSummaryWalletVal = findViewById(R.id.tvSummaryWalletVal);
        tvSummaryFinalPrice = findViewById(R.id.tvSummaryFinalPrice);
        btnConfirmEnroll = findViewById(R.id.btnConfirmEnroll);

        enrollSuccessOverlay = findViewById(R.id.enrollSuccessOverlay);
        tvSuccessCheckCircle = findViewById(R.id.tvSuccessCheckCircle);
        tvSuccessTitle = findViewById(R.id.tvSuccessTitle);
        tvSuccessSubtitle = findViewById(R.id.tvSuccessSubtitle);

        cbUseWalletBalance.setOnCheckedChangeListener((buttonView, isChecked) -> refreshPriceUi());

        btnSelectBkash.setOnClickListener(v -> {
            selectedGateway = "BKASH";
            refreshPriceUi();
        });
        btnSelectNagad.setOnClickListener(v -> {
            selectedGateway = "NAGAD";
            refreshPriceUi();
        });

        tvMerchantInstruction.setOnClickListener(v -> {
            String num = resolveMerchantNumber();
            ClipboardManager cm = (ClipboardManager) getSystemService(Context.CLIPBOARD_SERVICE);
            if (cm != null) {
                cm.setPrimaryClip(ClipData.newPlainText("Payment Number", num.replaceAll("[^0-9]", "")));
                Toast.makeText(this, "Copied: " + num, Toast.LENGTH_SHORT).show();
            }
        });

        tvToggleCoupon.setOnClickListener(v -> {
            boolean showing = layoutCouponInputBox.getVisibility() == View.VISIBLE;
            layoutCouponInputBox.setVisibility(showing ? View.GONE : View.VISIBLE);
        });

        btnEnrollApplyCoupon.setOnClickListener(v -> applyOptionalCoupon());
        btnConfirmEnroll.setOnClickListener(v -> executeCheckout());

        loadCheckoutData();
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
                        // Non-fatal if wallet summary lags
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
        discountCents = 0;

        enrollScrollContent.setVisibility(View.VISIBLE);
        enrollBottomBar.setVisibility(View.VISIBLE);

        String cat = (course.category != null && course.category.name != null)
                ? course.category.name.toUpperCase()
                : "COURSE";
        tvEnrollPlatformBadge.setText(cat);
        tvEnrollCourseTitle.setText(course.title);
        tvEnrollInstructor.setText(course.instructorName);

        String batchTag = (course.batchName != null && !course.batchName.isEmpty())
                ? (course.batchName + "  ·  ")
                : "";
        tvEnrollStats.setText(batchTag + course.totalLessons + " HD Lectures  ·  "
                + Models.formatDuration(course.totalDurationSec));

        tvPlanPaidOrigPrice.setPaintFlags(tvPlanPaidOrigPrice.getPaintFlags() | Paint.STRIKE_THRU_TEXT_FLAG);
        tvPlanPaidOrigPrice.setText(Models.formatPrice(regularOrigPriceCents));

        GradientDrawable discBg = new GradientDrawable();
        discBg.setCornerRadius(12f * getResources().getDisplayMetrics().density);
        discBg.setColor(Color.parseColor("#E11D48"));
        tvPlanPaidDiscountBadge.setBackground(discBg);
        tvPlanPaidDiscountBadge.setText(baseDiscountPercent + "% OFF");

        Glide.with(this)
                .load(ApiClient.resolveUrl(course.coverUrl != null ? course.coverUrl : course.thumbnailUrl))
                .diskCacheStrategy(DiskCacheStrategy.ALL)
                .centerCrop()
                .placeholder(R.color.bg_surface_elevated)
                .into(ivEnrollCover);

        refreshPriceUi();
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
        tvCheckoutWalletBalance.setText("Profile Balance: ৳" + availWalletTk);

        cbUseWalletBalance.setEnabled(availWalletCents > 0);
        boolean useWallet = availWalletCents > 0 && cbUseWalletBalance.isChecked();
        int walletUsedCents = useWallet ? Math.min(availWalletCents, discountedPaidPriceCents) : 0;
        int remainingGatewayCents = Math.max(0, discountedPaidPriceCents - walletUsedCents);
        int remainingGatewayTk = (int) Math.ceil(remainingGatewayCents / 100.0);

        if (availWalletCents > 0) {
            tvCheckoutWalletSub.setText("Applying ৳" + (walletUsedCents / 100) + " toward this course");
        } else {
            tvCheckoutWalletSub.setText("Refer friends (+৳50) or add money in Profile");
        }

        tvPlanPaidPrice.setText(Models.formatPrice(discountedPaidPriceCents));
        tvSummaryOrigPrice.setText(Models.formatPrice(basePaidPriceCents));

        if (discountCents > 0 && appliedCouponCode != null) {
            rowSummaryDiscount.setVisibility(View.VISIBLE);
            tvSummaryDiscountLabel.setText("Coupon (" + appliedCouponCode + ")");
            tvSummaryDiscountVal.setText("-" + Models.formatPrice(discountCents));
        } else {
            rowSummaryDiscount.setVisibility(View.GONE);
        }

        if (walletUsedCents > 0) {
            rowSummaryWallet.setVisibility(View.VISIBLE);
            tvSummaryWalletVal.setText("-" + Models.formatPrice(walletUsedCents));
        } else {
            rowSummaryWallet.setVisibility(View.GONE);
        }

        tvSummaryFinalPrice.setText(Models.formatPrice(remainingGatewayCents));

        if (remainingGatewayCents > 0) {
            layoutGatewaySection.setVisibility(View.VISIBLE);
            boolean isBkash = "BKASH".equalsIgnoreCase(selectedGateway);

            GradientDrawable bkBg = new GradientDrawable();
            bkBg.setCornerRadius(11f * getResources().getDisplayMetrics().density);
            bkBg.setColor(Color.parseColor(isBkash ? "#E2136E" : "#2294A3B8"));
            btnSelectBkash.setBackground(bkBg);
            btnSelectBkash.setTextColor(isBkash ? Color.WHITE : ContextCompat.getColor(this, R.color.text_primary));

            GradientDrawable ngBg = new GradientDrawable();
            ngBg.setCornerRadius(11f * getResources().getDisplayMetrics().density);
            ngBg.setColor(Color.parseColor(!isBkash ? "#F7941D" : "#2294A3B8"));
            btnSelectNagad.setBackground(ngBg);
            btnSelectNagad.setTextColor(!isBkash ? Color.WHITE : ContextCompat.getColor(this, R.color.text_primary));

            String mNum = resolveMerchantNumber();
            tvMerchantInstruction.setText((isBkash ? "bKash" : "Nagad") + " Number: " + mNum
                    + " (Tap to copy)\nSend ৳" + remainingGatewayTk + " & enter your number + TrxID below.");

            GradientDrawable ctaBg = new GradientDrawable();
            ctaBg.setCornerRadius(13f * getResources().getDisplayMetrics().density);
            ctaBg.setColor(Color.parseColor(isBkash ? "#E2136E" : "#F7941D"));
            btnConfirmEnroll.setBackground(ctaBg);
            btnConfirmEnroll.setText("Confirm " + (isBkash ? "bKash" : "Nagad") + " Payment · ৳" + remainingGatewayTk);
        } else {
            layoutGatewaySection.setVisibility(View.GONE);
            GradientDrawable ctaBg = new GradientDrawable();
            ctaBg.setCornerRadius(13f * getResources().getDisplayMetrics().density);
            ctaBg.setColor(Color.parseColor("#059669"));
            btnConfirmEnroll.setBackground(ctaBg);
            btnConfirmEnroll.setText("Pay " + Models.formatPrice(walletUsedCents) + " from Balance & Unlock");
        }
    }

    private void applyOptionalCoupon() {
        if (course == null) return;
        String code = etEnrollCoupon.getText().toString().trim();
        if (code.isEmpty()) return;

        btnEnrollApplyCoupon.setEnabled(false);
        tvEnrollCouponFeedback.setVisibility(View.GONE);

        Map<String, String> body = new HashMap<>();
        body.put("courseId", course.id);
        body.put("code", code);

        ApiClient.post("/coupons/validate", body, Models.CouponValidateResponse.class,
                new ApiClient.Callback<Models.CouponValidateResponse>() {
                    @Override
                    public void onSuccess(Models.CouponValidateResponse data) {
                        btnEnrollApplyCoupon.setEnabled(true);
                        if (data != null && data.valid) {
                            appliedCouponCode = data.code;
                            discountCents = data.discountCents;
                            discountedPaidPriceCents = data.finalCents;
                            tvEnrollCouponFeedback.setText("Coupon " + data.code + " applied! Saved " + Models.formatPrice(data.discountCents));
                            tvEnrollCouponFeedback.setTextColor(Color.parseColor("#10B981"));
                            tvEnrollCouponFeedback.setVisibility(View.VISIBLE);
                            refreshPriceUi();
                        }
                    }

                    @Override
                    public void onError(String message, int statusCode) {
                        btnEnrollApplyCoupon.setEnabled(true);
                        appliedCouponCode = null;
                        discountCents = 0;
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
        boolean useWallet = availWalletCents > 0 && cbUseWalletBalance.isChecked();
        int walletUsedCents = useWallet ? Math.min(availWalletCents, discountedPaidPriceCents) : 0;
        int remainingGatewayCents = Math.max(0, discountedPaidPriceCents - walletUsedCents);

        String payerPhone = etPayerPhone.getText().toString().trim();
        String trxId = etTransactionId.getText().toString().trim().toUpperCase();

        if (remainingGatewayCents > 0) {
            if (payerPhone.replaceAll("\\D+", "").length() < 11) {
                Toast.makeText(this, "Enter a valid 11-digit " + ("BKASH".equals(selectedGateway) ? "bKash" : "Nagad") + " phone number.", Toast.LENGTH_SHORT).show();
                return;
            }
            if (trxId.length() < 6) {
                Toast.makeText(this, "Enter a valid Transaction ID (TrxID).", Toast.LENGTH_SHORT).show();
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
}
