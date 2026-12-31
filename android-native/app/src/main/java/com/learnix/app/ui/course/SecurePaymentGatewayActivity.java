package com.learnix.app.ui.course;

import android.annotation.SuppressLint;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Context;
import android.content.Intent;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.text.InputType;
import android.text.SpannableStringBuilder;
import android.text.Spanned;
import android.text.style.ForegroundColorSpan;
import android.text.style.StyleSpan;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.view.inputmethod.InputMethodManager;
import android.webkit.JavascriptInterface;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.EditText;
import android.widget.FrameLayout;
import android.widget.ImageButton;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;
import android.widget.Toast;

import androidx.activity.OnBackPressedCallback;
import androidx.annotation.Keep;
import androidx.appcompat.app.AppCompatActivity;
import androidx.core.content.res.ResourcesCompat;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowInsetsCompat;

import com.learnix.app.BuildConfig;
import com.learnix.app.LearnixNativeCore;
import com.learnix.app.R;
import com.learnix.app.core.ApiClient;
import com.learnix.app.core.ForceUpdateManager;
import com.learnix.app.core.UiInsets;
import com.learnix.app.data.Models;

import org.json.JSONObject;

import java.security.SecureRandom;
import java.util.HashMap;
import java.util.Locale;
import java.util.Map;

/**
 * Dedicated Secure Payment Gateway Page for bKash (#E2136E) and Nagad (#EC5A24),
 * featuring:
 * - Centered brand logo header
 * - White merchant summary card with full-bleed rounded Learnix app icon, App Home Baloo 2 ExtraBold
 *   "Learnix" wordmark, concise 6-letter uppercase "ID: XXXXXX", and ৳ amount
 * - Vibrant brand card with "ট্রানজেকশন আইডি দিন" input & 7 highlighted Bangla steps + Copy button
 * - Full-screen 3-stage animated verification & receipt celebration (s0 -> s1 -> s2) upon clicking VERIFY
 */
public class SecurePaymentGatewayActivity extends AppCompatActivity {
    public static final String EXTRA_COURSE_ID = "courseId";
    public static final String EXTRA_COURSE_SLUG = "courseSlug";
    public static final String EXTRA_COURSE_TITLE = "courseTitle";
    public static final String EXTRA_GATEWAY = "gateway"; // "BKASH" | "NAGAD"
    public static final String EXTRA_PAYABLE_TK = "payableTk";
    public static final String EXTRA_COUPON_CODE = "couponCode";
    public static final String EXTRA_RECEIVER_NUMBER = "receiverNumber";
    public static final String EXTRA_ALREADY_CELEBRATED = "alreadyCelebrated";

    private static final long MIN_VERIFY_STAGE_MS = 1350L;

    private String courseId;
    private String courseTitle;
    private String gateway;
    private int payableTk;
    private String couponCode;
    private String receiverNumber;
    private String invoiceId;

    private EditText etTrxId;
    private TextView tvErrorFeedback;
    private TextView btnVerify;
    private WebView wvSuccessOverlay;
    private boolean overlayReady = false;
    private int topInsetCssPx = 0;
    private int botInsetCssPx = 0;
    private boolean submitting = false;
    private boolean paymentCompleted = false;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        UiInsets.setupEdgeToEdge(this);
        UiInsets.enableScreenProtection(this);
        UiInsets.setLightStatusBarIcons(this, true);
        LearnixNativeCore.verifyOrDie(this, BuildConfig.DEBUG);
        ForceUpdateManager.setCurrentActivity(this);

        courseId = getIntent().getStringExtra(EXTRA_COURSE_ID);
        courseTitle = getIntent().getStringExtra(EXTRA_COURSE_TITLE);
        if (courseTitle == null || courseTitle.trim().isEmpty()) {
            courseTitle = "Learnix Course";
        }
        gateway = getIntent().getStringExtra(EXTRA_GATEWAY);
        payableTk = getIntent().getIntExtra(EXTRA_PAYABLE_TK, 0);
        couponCode = getIntent().getStringExtra(EXTRA_COUPON_CODE);
        receiverNumber = getIntent().getStringExtra(EXTRA_RECEIVER_NUMBER);

        if (courseId == null || courseId.isEmpty() || payableTk <= 0) {
            finish();
            return;
        }
        if (!"NAGAD".equalsIgnoreCase(gateway)) {
            gateway = "BKASH";
        } else {
            gateway = "NAGAD";
        }

        boolean isBkash = "BKASH".equals(gateway);
        if (receiverNumber == null || receiverNumber.trim().isEmpty()) {
            receiverNumber = isBkash ? "01560052209" : "01771416086";
        }
        receiverNumber = receiverNumber.replaceAll("[^0-9]", "");
        if (receiverNumber.isEmpty()) {
            receiverNumber = isBkash ? "01560052209" : "01771416086";
        }

        invoiceId = generateInvoiceId();
        buildGatewayLayout(isBkash);

        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                if (submitting) {
                    return;
                }
                if (paymentCompleted) {
                    finishWithCelebratedSuccess();
                    return;
                }
                finish();
            }
        });
    }

    private String generateInvoiceId() {
        final String letters = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
        SecureRandom rnd = new SecureRandom();
        StringBuilder sb = new StringBuilder(6);
        for (int i = 0; i < 6; i++) {
            sb.append(letters.charAt(rnd.nextInt(letters.length())));
        }
        return sb.toString();
    }

    @SuppressLint({"SetJavaScriptEnabled", "AddJavascriptInterface"})
    private void buildGatewayLayout(boolean isBkash) {
        final int brandColor = Color.parseColor(isBkash ? "#E2136E" : "#EC5A24");
        final int copyBtnColor = Color.parseColor(isBkash ? "#B00E56" : "#BD4418");
        final int yellowHighlight = Color.parseColor("#FFE600");
        final String dialCode = isBkash ? "*247#" : "*167#";
        final String providerUpper = isBkash ? "BKASH" : "NAGAD";

        FrameLayout outerRoot = new FrameLayout(this);
        outerRoot.setBackgroundColor(Color.parseColor("#F8FAFC"));

        LinearLayout root = new LinearLayout(this);
        root.setLayoutParams(new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        root.setOrientation(LinearLayout.VERTICAL);
        root.setBackgroundColor(Color.parseColor("#F8FAFC"));

        // Subtle Top Back Row + Centered Brand Logo
        FrameLayout headerBar = new FrameLayout(this);
        headerBar.setPadding(dp(14), dp(12), dp(14), dp(8));
        UiInsets.applyTopInset(headerBar);

        ImageButton btnBack = new ImageButton(this);
        FrameLayout.LayoutParams backLp = new FrameLayout.LayoutParams(
                dp(38), dp(38), Gravity.START | Gravity.CENTER_VERTICAL);
        btnBack.setLayoutParams(backLp);
        GradientDrawable backBg = new GradientDrawable();
        backBg.setCornerRadius(dp(10));
        backBg.setColor(Color.WHITE);
        backBg.setStroke(dp(1), Color.parseColor("#E2E8F0"));
        btnBack.setBackground(backBg);
        btnBack.setPadding(dp(8), dp(8), dp(8), dp(8));
        btnBack.setImageResource(R.drawable.ic_back);
        btnBack.setColorFilter(Color.parseColor("#334155"));
        btnBack.setOnClickListener(v -> {
            if (!submitting) finish();
        });
        headerBar.addView(btnBack);

        // Centered Brand Header (bKash or Nagad)
        LinearLayout logoRow = new LinearLayout(this);
        logoRow.setOrientation(LinearLayout.HORIZONTAL);
        logoRow.setGravity(Gravity.CENTER);
        FrameLayout.LayoutParams lrLp = new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT, Gravity.CENTER);
        logoRow.setLayoutParams(lrLp);

        if (isBkash) {
            ImageView ivBird = new ImageView(this);
            LinearLayout.LayoutParams bLp = new LinearLayout.LayoutParams(dp(36), dp(36));
            bLp.setMarginEnd(dp(7));
            ivBird.setLayoutParams(bLp);
            ivBird.setScaleType(ImageView.ScaleType.CENTER_CROP);
            GradientDrawable clipBg = new GradientDrawable();
            clipBg.setCornerRadius(dp(10));
            ivBird.setBackground(clipBg);
            ivBird.setClipToOutline(true);
            ivBird.setImageResource(R.drawable.ic_bkash_official);
            logoRow.addView(ivBird);

            TextView tvBk = new TextView(this);
            tvBk.setText("bKash");
            tvBk.setTextColor(brandColor);
            tvBk.setTextSize(TypedValue.COMPLEX_UNIT_SP, 23f);
            tvBk.setTypeface(Typeface.create("sans-serif-medium", Typeface.BOLD));
            logoRow.addView(tvBk);
        } else {
            ImageView ivFlame = new ImageView(this);
            LinearLayout.LayoutParams fLp = new LinearLayout.LayoutParams(dp(38), dp(38));
            fLp.setMarginEnd(dp(7));
            ivFlame.setLayoutParams(fLp);
            ivFlame.setScaleType(ImageView.ScaleType.CENTER_CROP);
            GradientDrawable clipBg = new GradientDrawable();
            clipBg.setCornerRadius(dp(10));
            ivFlame.setBackground(clipBg);
            ivFlame.setClipToOutline(true);
            ivFlame.setImageResource(R.drawable.ic_nagad_official);
            logoRow.addView(ivFlame);

            TextView tvNg = new TextView(this);
            tvNg.setText("Nagad");
            tvNg.setTextColor(Color.parseColor("#DC2626"));
            tvNg.setTextSize(TypedValue.COMPLEX_UNIT_SP, 22f);
            tvNg.setTypeface(Typeface.DEFAULT_BOLD);
            logoRow.addView(tvNg);
        }
        headerBar.addView(logoRow);
        root.addView(headerBar);

        ScrollView scroll = new ScrollView(this);
        scroll.setLayoutParams(new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, 0, 1f));
        scroll.setClipToPadding(false);
        UiInsets.applyBottomInset(scroll);

        LinearLayout container = new LinearLayout(this);
        container.setOrientation(LinearLayout.VERTICAL);
        container.setPadding(dp(16), dp(10), dp(16), dp(32));

        // 1. White Merchant & Invoice Summary Card
        LinearLayout invoiceCard = new LinearLayout(this);
        invoiceCard.setOrientation(LinearLayout.HORIZONTAL);
        invoiceCard.setGravity(Gravity.CENTER_VERTICAL);
        invoiceCard.setPadding(dp(14), dp(14), dp(18), dp(14));
        GradientDrawable invBg = new GradientDrawable();
        invBg.setColor(Color.WHITE);
        invBg.setCornerRadius(dp(12));
        invBg.setStroke(dp(1), Color.parseColor("#E2E8F0"));
        invoiceCard.setBackground(invBg);

        // Full-bleed rounded app logo (fills 100% of the rounded box with zero margin)
        ImageView ivMerchantLogo = new ImageView(this);
        LinearLayout.LayoutParams lbLp = new LinearLayout.LayoutParams(dp(48), dp(48));
        lbLp.setMarginEnd(dp(13));
        ivMerchantLogo.setLayoutParams(lbLp);
        ivMerchantLogo.setScaleType(ImageView.ScaleType.CENTER_CROP);
        GradientDrawable logoClip = new GradientDrawable();
        logoClip.setCornerRadius(dp(13));
        ivMerchantLogo.setBackground(logoClip);
        ivMerchantLogo.setClipToOutline(true);
        ivMerchantLogo.setElevation(dp(2));
        ivMerchantLogo.setImageResource(R.drawable.ic_learnix_logo);
        invoiceCard.addView(ivMerchantLogo);

        LinearLayout merchantTextCol = new LinearLayout(this);
        merchantTextCol.setOrientation(LinearLayout.VERTICAL);
        merchantTextCol.setLayoutParams(new LinearLayout.LayoutParams(
                0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f));

        Typeface balooExtraBold = null;
        try {
            balooExtraBold = ResourcesCompat.getFont(this, R.font.baloo2_extrabold);
        } catch (Exception ignored) {
        }
        Typeface jakartaBold = null;
        try {
            jakartaBold = ResourcesCompat.getFont(this, R.font.plus_jakarta_sans_bold);
        } catch (Exception ignored) {
        }

        TextView tvMerchantName = new TextView(this);
        tvMerchantName.setText("Learnix");
        tvMerchantName.setTextColor(Color.parseColor("#191720"));
        tvMerchantName.setTextSize(TypedValue.COMPLEX_UNIT_SP, 22f);
        tvMerchantName.setTypeface(balooExtraBold != null ? balooExtraBold : Typeface.DEFAULT_BOLD);
        tvMerchantName.setLetterSpacing(-0.025f);
        tvMerchantName.setIncludeFontPadding(false);
        merchantTextCol.addView(tvMerchantName);

        SpannableStringBuilder idSsb = new SpannableStringBuilder("ID: ");
        int codeStart = idSsb.length();
        idSsb.append(invoiceId);
        idSsb.setSpan(new ForegroundColorSpan(Color.parseColor("#334155")), codeStart, idSsb.length(), Spanned.SPAN_EXCLUSIVE_EXCLUSIVE);
        idSsb.setSpan(new StyleSpan(Typeface.BOLD), codeStart, idSsb.length(), Spanned.SPAN_EXCLUSIVE_EXCLUSIVE);

        TextView tvInvoice = new TextView(this);
        tvInvoice.setText(idSsb);
        tvInvoice.setTextColor(Color.parseColor("#64748B"));
        tvInvoice.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12.5f);
        if (jakartaBold != null) {
            tvInvoice.setTypeface(jakartaBold);
        }
        tvInvoice.setLetterSpacing(0.04f);
        tvInvoice.setIncludeFontPadding(false);
        tvInvoice.setPadding(0, dp(2), 0, 0);
        merchantTextCol.addView(tvInvoice);

        invoiceCard.addView(merchantTextCol);

        TextView tvAmount = new TextView(this);
        tvAmount.setText("৳ " + payableTk);
        tvAmount.setTextColor(Color.parseColor("#1E293B"));
        tvAmount.setTextSize(TypedValue.COMPLEX_UNIT_SP, 24f);
        tvAmount.setTypeface(jakartaBold != null ? jakartaBold : Typeface.DEFAULT_BOLD);
        invoiceCard.addView(tvAmount);

        container.addView(invoiceCard);

        // 2. Vibrant Branded Transaction & 7-Step Instruction Card
        LinearLayout brandCard = new LinearLayout(this);
        brandCard.setOrientation(LinearLayout.VERTICAL);
        LinearLayout.LayoutParams bcLp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        bcLp.topMargin = dp(16);
        brandCard.setLayoutParams(bcLp);
        brandCard.setPadding(dp(20), dp(22), dp(20), dp(18));
        GradientDrawable bcBg = new GradientDrawable();
        bcBg.setColor(brandColor);
        bcBg.setCornerRadius(dp(10));
        brandCard.setBackground(bcBg);

        TextView tvHeading = new TextView(this);
        tvHeading.setText("ট্রানজেকশন আইডি দিন");
        tvHeading.setTextColor(Color.WHITE);
        tvHeading.setTextSize(TypedValue.COMPLEX_UNIT_SP, 18.5f);
        tvHeading.setTypeface(Typeface.DEFAULT_BOLD);
        tvHeading.setGravity(Gravity.CENTER);
        brandCard.addView(tvHeading);

        etTrxId = new EditText(this);
        LinearLayout.LayoutParams etLp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, dp(48));
        etLp.topMargin = dp(16);
        etLp.bottomMargin = dp(14);
        etTrxId.setLayoutParams(etLp);
        GradientDrawable inputBg = new GradientDrawable();
        inputBg.setColor(Color.WHITE);
        inputBg.setCornerRadius(dp(7));
        inputBg.setStroke(dp(2), Color.parseColor("#60A5FA"));
        etTrxId.setBackground(inputBg);
        etTrxId.setPadding(dp(14), 0, dp(14), 0);
        etTrxId.setHint("ট্রানজেকশন আইডি দিন");
        etTrxId.setHintTextColor(Color.parseColor("#64748B"));
        etTrxId.setTextColor(Color.parseColor("#0F172A"));
        etTrxId.setTextSize(TypedValue.COMPLEX_UNIT_SP, 15f);
        etTrxId.setSingleLine(true);
        etTrxId.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_FLAG_CAP_CHARACTERS);
        brandCard.addView(etTrxId);

        // 7 Divided Bangla Instruction Rows
        addStepDivider(brandCard);
        addBulletTextStep(brandCard, new SpannableStringBuilder(
                dialCode + " ডায়াল করে আপনার " + providerUpper + " মোবাইল মেনুতে যান অথবা " + providerUpper + " অ্যাপে যান।"));

        addStepDivider(brandCard);
        SpannableStringBuilder step2 = new SpannableStringBuilder("\"Send Money\" -এ ক্লিক করুন।");
        highlightYellow(step2, 0, step2.length(), yellowHighlight);
        addBulletTextStep(brandCard, step2);

        addStepDivider(brandCard);
        addRecipientCopyStep(brandCard, receiverNumber, yellowHighlight, copyBtnColor);

        addStepDivider(brandCard);
        SpannableStringBuilder step4 = new SpannableStringBuilder("টাকার পরিমাণঃ ");
        int s4Start = step4.length();
        step4.append(String.valueOf(payableTk));
        highlightYellow(step4, s4Start, step4.length(), yellowHighlight);
        addBulletTextStep(brandCard, step4);

        addStepDivider(brandCard);
        addBulletTextStep(brandCard, new SpannableStringBuilder(
                "নিশ্চিত করতে এখন আপনার " + providerUpper + " মোবাইল মেনু পিন লিখুন।"));

        addStepDivider(brandCard);
        addBulletTextStep(brandCard, new SpannableStringBuilder(
                "সবকিছু ঠিক থাকলে, আপনি " + providerUpper + " থেকে একটি নিশ্চিতকরণ বার্তা পাবেন।"));

        addStepDivider(brandCard);
        SpannableStringBuilder step7 = new SpannableStringBuilder("এখন উপরের বক্সে আপনার ");
        int trxStart = step7.length();
        step7.append("Transaction ID");
        highlightYellow(step7, trxStart, step7.length(), yellowHighlight);
        step7.append(" দিন এবং নিচের ");
        int verStart = step7.length();
        step7.append("VERIFY");
        highlightYellow(step7, verStart, step7.length(), yellowHighlight);
        step7.append(" বাটনে ক্লিক করুন।");
        addBulletTextStep(brandCard, step7);

        container.addView(brandCard);

        // Error feedback banner (if any)
        tvErrorFeedback = new TextView(this);
        LinearLayout.LayoutParams errLp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        errLp.topMargin = dp(10);
        tvErrorFeedback.setLayoutParams(errLp);
        tvErrorFeedback.setPadding(dp(12), dp(10), dp(12), dp(10));
        GradientDrawable errBg = new GradientDrawable();
        errBg.setColor(Color.parseColor("#FEF2F2"));
        errBg.setCornerRadius(dp(8));
        errBg.setStroke(dp(1), Color.parseColor("#FECACA"));
        tvErrorFeedback.setBackground(errBg);
        tvErrorFeedback.setTextColor(Color.parseColor("#DC2626"));
        tvErrorFeedback.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13f);
        tvErrorFeedback.setTypeface(Typeface.DEFAULT_BOLD);
        tvErrorFeedback.setVisibility(View.GONE);
        container.addView(tvErrorFeedback);

        // 3. Full-Width Bottom VERIFY Button
        btnVerify = new TextView(this);
        LinearLayout.LayoutParams vfLp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, dp(50));
        vfLp.topMargin = dp(14);
        btnVerify.setLayoutParams(vfLp);
        GradientDrawable vfBg = new GradientDrawable();
        vfBg.setColor(brandColor);
        vfBg.setCornerRadius(dp(8));
        btnVerify.setBackground(vfBg);
        btnVerify.setGravity(Gravity.CENTER);
        btnVerify.setText("VERIFY");
        btnVerify.setTextColor(Color.WHITE);
        btnVerify.setTextSize(TypedValue.COMPLEX_UNIT_SP, 16f);
        btnVerify.setTypeface(Typeface.DEFAULT_BOLD);
        btnVerify.setLetterSpacing(0.04f);
        btnVerify.setClickable(true);
        btnVerify.setFocusable(true);
        btnVerify.setOnClickListener(v -> submitVerification());
        container.addView(btnVerify);

        scroll.addView(container);
        root.addView(scroll);
        outerRoot.addView(root);

        // 4. Preloaded Full-Screen 3-Stage Animated Verification & Success Overlay
        wvSuccessOverlay = new WebView(this);
        wvSuccessOverlay.setLayoutParams(new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        wvSuccessOverlay.setBackgroundColor(Color.WHITE);
        wvSuccessOverlay.setVerticalScrollBarEnabled(false);
        wvSuccessOverlay.setHorizontalScrollBarEnabled(false);
        wvSuccessOverlay.setVisibility(View.GONE);

        WebSettings ws = wvSuccessOverlay.getSettings();
        ws.setJavaScriptEnabled(true);
        ws.setDomStorageEnabled(false);
        ws.setAllowFileAccess(true);
        ws.setAllowContentAccess(false);
        ws.setSupportZoom(false);
        ws.setBuiltInZoomControls(false);
        ws.setDisplayZoomControls(false);
        ws.setTextZoom(100);
        ws.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);

        wvSuccessOverlay.addJavascriptInterface(new LearnixSuccessBridge(), "LearnixSuccessBridge");
        wvSuccessOverlay.setWebViewClient(new WebViewClient() {
            @Override
            public void onPageFinished(WebView view, String url) {
                overlayReady = true;
                syncOverlayInsets();
            }
        });
        wvSuccessOverlay.loadUrl("file:///android_asset/checkout/payment_success.html");
        outerRoot.addView(wvSuccessOverlay);

        ViewCompat.setOnApplyWindowInsetsListener(outerRoot, (v, windowInsets) -> {
            Insets sysBars = windowInsets.getInsets(
                    WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.displayCutout());
            float density = Math.max(1f, getResources().getDisplayMetrics().density);
            topInsetCssPx = Math.round(sysBars.top / density);
            botInsetCssPx = Math.round(sysBars.bottom / density);
            syncOverlayInsets();
            return windowInsets;
        });

        setContentView(outerRoot);
    }

    private void syncOverlayInsets() {
        if (!overlayReady || wvSuccessOverlay == null || isFinishing()) return;
        wvSuccessOverlay.evaluateJavascript(
                "window.__lxSetInsets && window.__lxSetInsets(" + topInsetCssPx + "," + botInsetCssPx + ");",
                null
        );
    }

    private void hideKeyboard() {
        try {
            InputMethodManager imm = (InputMethodManager) getSystemService(Context.INPUT_METHOD_SERVICE);
            if (imm != null && etTrxId != null) {
                imm.hideSoftInputFromWindow(etTrxId.getWindowToken(), 0);
            }
        } catch (Exception ignored) {
        }
    }

    private void highlightYellow(SpannableStringBuilder ssb, int start, int end, int color) {
        ssb.setSpan(new ForegroundColorSpan(color), start, end, Spanned.SPAN_EXCLUSIVE_EXCLUSIVE);
        ssb.setSpan(new StyleSpan(Typeface.BOLD), start, end, Spanned.SPAN_EXCLUSIVE_EXCLUSIVE);
    }

    private void addStepDivider(LinearLayout parent) {
        View div = new View(this);
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, dp(1));
        div.setLayoutParams(lp);
        div.setBackgroundColor(Color.parseColor("#26FFFFFF"));
        parent.addView(div);
    }

    private void addBulletTextStep(LinearLayout parent, CharSequence text) {
        LinearLayout row = new LinearLayout(this);
        row.setOrientation(LinearLayout.HORIZONTAL);
        row.setPadding(0, dp(11), 0, dp(11));

        TextView bullet = new TextView(this);
        bullet.setText("•  ");
        bullet.setTextColor(Color.WHITE);
        bullet.setTextSize(TypedValue.COMPLEX_UNIT_SP, 14f);
        bullet.setTypeface(Typeface.DEFAULT_BOLD);
        row.addView(bullet);

        TextView body = new TextView(this);
        body.setLayoutParams(new LinearLayout.LayoutParams(
                0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f));
        body.setText(text);
        body.setTextColor(Color.WHITE);
        body.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13.5f);
        body.setLineSpacing(dp(2), 1.0f);
        row.addView(body);

        parent.addView(row);
    }

    private void addRecipientCopyStep(LinearLayout parent, String number, int yellowColor, int copyFill) {
        LinearLayout row = new LinearLayout(this);
        row.setOrientation(LinearLayout.HORIZONTAL);
        row.setGravity(Gravity.CENTER_VERTICAL);
        row.setPadding(0, dp(10), 0, dp(10));

        TextView bullet = new TextView(this);
        bullet.setText("•  ");
        bullet.setTextColor(Color.WHITE);
        bullet.setTextSize(TypedValue.COMPLEX_UNIT_SP, 14f);
        bullet.setTypeface(Typeface.DEFAULT_BOLD);
        row.addView(bullet);

        SpannableStringBuilder ssb = new SpannableStringBuilder("প্রাপক নম্বর হিসেবে এই নম্বরটি লিখুনঃ  ");
        int numStart = ssb.length();
        ssb.append(number);
        highlightYellow(ssb, numStart, ssb.length(), yellowColor);

        TextView body = new TextView(this);
        body.setLayoutParams(new LinearLayout.LayoutParams(
                0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f));
        body.setText(ssb);
        body.setTextColor(Color.WHITE);
        body.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13.5f);
        body.setLineSpacing(dp(2), 1.0f);
        row.addView(body);

        TextView btnCopy = new TextView(this);
        LinearLayout.LayoutParams cpLp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT, dp(30));
        cpLp.setMarginStart(dp(8));
        btnCopy.setLayoutParams(cpLp);
        btnCopy.setPadding(dp(12), 0, dp(12), 0);
        btnCopy.setGravity(Gravity.CENTER);
        btnCopy.setText("Copy");
        btnCopy.setTextColor(Color.WHITE);
        btnCopy.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12.5f);
        btnCopy.setTypeface(Typeface.DEFAULT_BOLD);
        GradientDrawable cpBg = new GradientDrawable();
        cpBg.setColor(copyFill);
        cpBg.setCornerRadius(dp(6));
        btnCopy.setBackground(cpBg);
        btnCopy.setOnClickListener(v -> {
            ClipboardManager cm = (ClipboardManager) getSystemService(Context.CLIPBOARD_SERVICE);
            if (cm != null) {
                cm.setPrimaryClip(ClipData.newPlainText("Payment Number", number));
                btnCopy.setText("Copied");
                Toast.makeText(this, "নম্বর কপি হয়েছে: " + number, Toast.LENGTH_SHORT).show();
                btnCopy.postDelayed(() -> btnCopy.setText("Copy"), 1600L);
            }
        });
        row.addView(btnCopy);

        parent.addView(row);
    }

    private void showOverlayStage(boolean isPaid, String trx) {
        if (wvSuccessOverlay == null || isFinishing()) return;
        wvSuccessOverlay.setVisibility(View.VISIBLE);
        try {
            JSONObject payload = new JSONObject();
            payload.put("courseTitle", courseTitle);
            payload.put("paidTk", payableTk);
            payload.put("transactionId", trx);
            String fn = isPaid ? "window.__lxShowPaid" : "window.__lxStartVerify";
            wvSuccessOverlay.evaluateJavascript(fn + " && " + fn + "(" + payload + ");", null);
        } catch (Exception ignored) {
        }
    }

    private void submitVerification() {
        if (submitting || paymentCompleted) return;
        final String trx = etTrxId.getText().toString().trim().toUpperCase(Locale.US);
        if (trx.length() < 5 || !trx.matches("^[A-Z0-9_-]{5,32}$")) {
            tvErrorFeedback.setText("অনুগ্রহ করে সঠিক Transaction ID লিখুন।");
            tvErrorFeedback.setVisibility(View.VISIBLE);
            etTrxId.requestFocus();
            return;
        }

        hideKeyboard();
        submitting = true;
        tvErrorFeedback.setVisibility(View.GONE);
        btnVerify.setEnabled(false);
        btnVerify.setText("VERIFYING...");
        showOverlayStage(false, trx);
        final long startTick = SystemClock.elapsedRealtime();

        Map<String, Object> body = new HashMap<>();
        body.put("courseId", courseId);
        body.put("useWalletBalance", false);
        body.put("paymentMethod", gateway);
        body.put("transactionId", trx);
        body.put("invoiceId", invoiceId);
        if (couponCode != null && !couponCode.trim().isEmpty()) {
            body.put("couponCode", couponCode.trim());
        }

        ApiClient.post("/coupons/checkout", body, Models.CheckoutResponse.class,
                new ApiClient.Callback<Models.CheckoutResponse>() {
                    @Override
                    public void onSuccess(Models.CheckoutResponse data) {
                        long elapsed = SystemClock.elapsedRealtime() - startTick;
                        long remain = Math.max(0L, MIN_VERIFY_STAGE_MS - elapsed);
                        new Handler(Looper.getMainLooper()).postDelayed(() -> {
                            if (isFinishing() || isDestroyed()) return;
                            submitting = false;
                            paymentCompleted = true;
                            showOverlayStage(true, trx);
                        }, remain);
                    }

                    @Override
                    public void onError(String message, int statusCode) {
                        submitting = false;
                        if (wvSuccessOverlay != null) {
                            wvSuccessOverlay.setVisibility(View.GONE);
                        }
                        btnVerify.setEnabled(true);
                        btnVerify.setText("VERIFY");
                        tvErrorFeedback.setText(message != null ? message : "ট্রানজেকশন যাচাই করা যায়নি। আবার চেষ্টা করুন।");
                        tvErrorFeedback.setVisibility(View.VISIBLE);
                    }
                });
    }

    private void finishWithCelebratedSuccess() {
        Intent res = new Intent();
        res.putExtra(EXTRA_ALREADY_CELEBRATED, true);
        setResult(RESULT_OK, res);
        finish();
    }

    @Keep
    public final class LearnixSuccessBridge {
        @Keep
        @JavascriptInterface
        public void openCourse() {
            ApiClient.runMain(SecurePaymentGatewayActivity.this::finishWithCelebratedSuccess);
        }
    }

    @Override
    protected void onResume() {
        super.onResume();
        ForceUpdateManager.setCurrentActivity(this);
    }

    @Override
    protected void onDestroy() {
        overlayReady = false;
        if (wvSuccessOverlay != null) {
            wvSuccessOverlay.removeJavascriptInterface("LearnixSuccessBridge");
            wvSuccessOverlay.destroy();
            wvSuccessOverlay = null;
        }
        super.onDestroy();
    }

    private int dp(float value) {
        return Math.round(TypedValue.applyDimension(
                TypedValue.COMPLEX_UNIT_DIP, value, getResources().getDisplayMetrics()));
    }
}
