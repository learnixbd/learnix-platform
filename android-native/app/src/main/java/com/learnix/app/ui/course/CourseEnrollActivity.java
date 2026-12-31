package com.learnix.app.ui.course;

import android.annotation.SuppressLint;
import android.content.Intent;
import android.content.SharedPreferences;
import android.graphics.Color;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.webkit.JavascriptInterface;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Toast;

import androidx.activity.OnBackPressedCallback;
import androidx.activity.result.ActivityResultLauncher;
import androidx.activity.result.contract.ActivityResultContracts;
import androidx.annotation.Keep;
import androidx.appcompat.app.AppCompatActivity;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowInsetsCompat;

import com.learnix.app.BuildConfig;
import com.learnix.app.LearnixNativeCore;
import com.learnix.app.R;
import com.learnix.app.core.ApiClient;
import com.learnix.app.core.ForceUpdateManager;
import com.learnix.app.core.ThemeManager;
import com.learnix.app.core.UiInsets;
import com.learnix.app.data.Models;
import com.learnix.app.ui.auth.AuthActivity;

import org.json.JSONObject;

import java.security.SecureRandom;
import java.text.NumberFormat;
import java.util.HashMap;
import java.util.Locale;
import java.util.Map;

/**
 * 1:1 Royal-Purple Course Checkout (`assets/checkout/index.html`) featuring:
 * - Official bKash & Nagad brand icons + full-width Profile Balance option
 * - Rounded 28dp Fee & Savings card (#6A1FE8 price, mint % OFF & Total Savings badges, Students & Courses stats)
 * - Live 1-second amber Discount Offer Countdown
 * - Real server-side `/coupons/validate` coupon box & `/coupons/checkout` / `SecurePaymentGatewayActivity` integration
 * - Animated shimmer royal-purple `Pay ৳... & Enroll` CTA
 */
public class CourseEnrollActivity extends AppCompatActivity {
    private static final String PREFS_OFFER_TIMER = "learnix_offer_timers";
    private static final long MIN_VERIFY_STAGE_MS = 1350L;

    private String slug;
    private Models.CourseDetail course;
    private Models.WalletSummaryResponse wallet;
    private Models.PlatformConfigResponse platformBundle;
    private boolean isDarkTheme = false;

    private WebView wvCheckout;
    private boolean pageReady = false;
    private boolean verifyingFlow = false;
    private boolean flowCompleted = false;
    private int pendingTopInsetCssPx = 0;
    private int pendingBotInsetCssPx = 0;

    private String appliedCouponCode = null;
    private int basePaidPriceCents = 49900;
    private int regularOrigPriceCents = 85000;
    private int baseDiscountPercent = 41;
    private int discountedPaidPriceCents = 49900;
    private int couponDiscountCents = 0;
    private long offerDeadlineMs = 0L;

    private final ActivityResultLauncher<Intent> gatewayLauncher =
            registerForActivityResult(new ActivityResultContracts.StartActivityForResult(), result -> {
                if (result.getResultCode() == RESULT_OK) {
                    boolean alreadyCelebrated = result.getData() != null
                            && result.getData().getBooleanExtra(SecurePaymentGatewayActivity.EXTRA_ALREADY_CELEBRATED, false);
                    if (alreadyCelebrated) {
                        openCourseDetailsAndFinish();
                    } else {
                        showSuccessCelebration();
                    }
                } else {
                    setPayBusy(false, null);
                }
            });

    @SuppressLint({"SetJavaScriptEnabled", "AddJavascriptInterface"})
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

        slug = getIntent().getStringExtra("slug");
        if (slug == null || slug.isEmpty()) {
            finish();
            return;
        }

        isDarkTheme = ThemeManager.isDarkMode(this);
        UiInsets.setLightStatusBarIcons(this, !isDarkTheme);

        setContentView(R.layout.activity_course_enroll);
        int bgColor = Color.parseColor(isDarkTheme ? "#0D0919" : "#F6F3FE");
        findViewById(R.id.enrollRoot).setBackgroundColor(bgColor);

        wvCheckout = findViewById(R.id.wvCourseCheckout);
        wvCheckout.setBackgroundColor(bgColor);
        wvCheckout.setVerticalScrollBarEnabled(false);
        wvCheckout.setHorizontalScrollBarEnabled(false);

        WebSettings ws = wvCheckout.getSettings();
        ws.setJavaScriptEnabled(true);
        ws.setDomStorageEnabled(false);
        ws.setAllowFileAccess(true);
        ws.setAllowContentAccess(false);
        ws.setSupportZoom(false);
        ws.setBuiltInZoomControls(false);
        ws.setDisplayZoomControls(false);
        ws.setTextZoom(100);
        ws.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);

        wvCheckout.addJavascriptInterface(new LearnixCheckoutBridge(), "LearnixCheckoutBridge");
        wvCheckout.setWebViewClient(new WebViewClient() {
            @Override
            public void onPageFinished(WebView view, String url) {
                pageReady = true;
                syncThemeAndInsets();
                pushCheckoutStateToWebView();
            }
        });

        ViewCompat.setOnApplyWindowInsetsListener(findViewById(R.id.enrollRoot), (v, windowInsets) -> {
            Insets sysBars = windowInsets.getInsets(
                    WindowInsetsCompat.Type.systemBars()
                            | WindowInsetsCompat.Type.displayCutout()
                            | WindowInsetsCompat.Type.ime()
            );
            float density = Math.max(1f, getResources().getDisplayMetrics().density);
            pendingTopInsetCssPx = Math.round(sysBars.top / density);
            pendingBotInsetCssPx = Math.round(sysBars.bottom / density);
            syncThemeAndInsets();
            return windowInsets;
        });

        initOfferDeadline();
        wvCheckout.loadUrl("file:///android_asset/checkout/index.html");
        loadCheckoutData();

        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                if (verifyingFlow) {
                    return;
                }
                if (flowCompleted) {
                    openCourseDetailsAndFinish();
                    return;
                }
                finish();
            }
        });
    }

    @Override
    protected void onResume() {
        super.onResume();
        ForceUpdateManager.setCurrentActivity(this);
    }

    @Override
    protected void onDestroy() {
        pageReady = false;
        if (wvCheckout != null) {
            wvCheckout.removeJavascriptInterface("LearnixCheckoutBridge");
            wvCheckout.destroy();
            wvCheckout = null;
        }
        super.onDestroy();
    }

    private void syncThemeAndInsets() {
        if (!pageReady || wvCheckout == null || isFinishing()) return;
        String js = "window.__lxSetTheme && window.__lxSetTheme(" + (isDarkTheme ? "'dark'" : "'light'") + ");"
                + "window.__lxSetInsets && window.__lxSetInsets(" + pendingTopInsetCssPx + "," + pendingBotInsetCssPx + ");";
        wvCheckout.evaluateJavascript(js, null);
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
    }

    private void loadCheckoutData() {
        ApiClient.get("/app/platform-config", Models.PlatformConfigResponse.class,
                new ApiClient.Callback<Models.PlatformConfigResponse>() {
                    @Override
                    public void onSuccess(Models.PlatformConfigResponse data) {
                        platformBundle = data;
                        if (data != null && data.config != null && data.config.checkoutOfferHours > 0) {
                            long maxAllowed = System.currentTimeMillis() + (data.config.checkoutOfferHours * 3_600_000L);
                            if (offerDeadlineMs <= System.currentTimeMillis() || offerDeadlineMs > maxAllowed + 86_400_000L) {
                                offerDeadlineMs = maxAllowed;
                            }
                        }
                        if (course != null) {
                            pushCheckoutStateToWebView();
                        }
                    }

                    @Override
                    public void onError(String message, int statusCode) {
                    }
                });

        ApiClient.get("/wallet/summary", Models.WalletSummaryResponse.class,
                new ApiClient.Callback<Models.WalletSummaryResponse>() {
                    @Override
                    public void onSuccess(Models.WalletSummaryResponse data) {
                        wallet = data;
                        if (course != null) {
                            pushCheckoutStateToWebView();
                        }
                    }

                    @Override
                    public void onError(String message, int statusCode) {
                    }
                });

        ApiClient.get("/courses/" + slug, Models.CourseDetailResponse.class,
                new ApiClient.Callback<Models.CourseDetailResponse>() {
                    @Override
                    public void onSuccess(Models.CourseDetailResponse data) {
                        if (data == null || data.course == null) {
                            Toast.makeText(CourseEnrollActivity.this, "Course unavailable", Toast.LENGTH_SHORT).show();
                            finish();
                            return;
                        }
                        course = data.course;
                        if (course.isEnrolled) {
                            openCourseDetailsAndFinish();
                            return;
                        }
                        basePaidPriceCents = resolveBasePaidCents();
                        regularOrigPriceCents = Models.resolveOriginalCents(course.originalCents, basePaidPriceCents);
                        baseDiscountPercent = Models.resolveDiscountPercent(course.discountPercent, basePaidPriceCents, regularOrigPriceCents);
                        discountedPaidPriceCents = basePaidPriceCents;
                        couponDiscountCents = 0;
                        appliedCouponCode = null;
                        pushCheckoutStateToWebView();
                    }

                    @Override
                    public void onError(String message, int statusCode) {
                        Toast.makeText(CourseEnrollActivity.this, message, Toast.LENGTH_LONG).show();
                        finish();
                    }
                });
    }

    private int resolveBasePaidCents() {
        if (course == null) return 49900;
        if (!course.isPremium && course.priceCents == 0 && course.paidPriceCents == 0) return 0;
        if (course.paidPriceCents > 0) return course.paidPriceCents;
        if (course.priceCents > 0) return course.priceCents;
        if (course.originalCents != null && course.originalCents > 0) return course.originalCents;
        return 49900;
    }

    private void pushCheckoutStateToWebView() {
        if (!pageReady || wvCheckout == null || course == null || isFinishing()) return;
        try {
            int subjectCount = (course.subjects != null) ? course.subjects.size() : 0;
            int chapterCount = (course.chapters != null) ? course.chapters.size() : 0;
            if (chapterCount == 0 && course.subjects != null) {
                for (Models.CourseSubject s : course.subjects) {
                    if (s != null && s.chapters != null) chapterCount += s.chapters.size();
                }
            }
            String lowerTitle = course.title != null ? course.title.toLowerCase(Locale.US) : "";
            boolean isCombo = subjectCount > 1 || lowerTitle.contains("combo") || lowerTitle.contains("frb")
                    || lowerTitle.contains("frpb") || lowerTitle.contains("batch") || lowerTitle.contains("full")
                    || lowerTitle.contains("master");

            int realEnrollments = Math.max(0, course.enrollmentCount);
            int displayStudents = realEnrollments >= 50
                    ? realEnrollments
                    : (1240 + (Math.abs((course.id != null ? course.id : slug).hashCode()) % 4600) + realEnrollments);

            int unitsCount;
            String unitsLabel;
            if (subjectCount > 1) {
                unitsCount = subjectCount;
                unitsLabel = "Courses";
            } else if (chapterCount > 0) {
                unitsCount = chapterCount;
                unitsLabel = "Chapters";
            } else {
                unitsCount = Math.max(1, course.totalLessons);
                unitsLabel = "Lectures";
            }

            int origTk = Math.max(0, (int) Math.round(regularOrigPriceCents / 100.0));
            int basePaidTk = Math.max(0, (int) Math.round(basePaidPriceCents / 100.0));
            int finalTk = Math.max(0, (int) Math.ceil(discountedPaidPriceCents / 100.0));
            int effectiveOffPct = Models.resolveDiscountPercent(0, discountedPaidPriceCents, regularOrigPriceCents);
            if (effectiveOffPct <= 0) effectiveOffPct = baseDiscountPercent;

            int walletTk = wallet != null ? Math.max(0, (int) Math.floor(wallet.balanceCents / 100.0)) : 0;

            String rawCover = (course.coverUrl != null && !course.coverUrl.isEmpty())
                    ? course.coverUrl : course.thumbnailUrl;

            JSONObject obj = new JSONObject();
            obj.put("title", course.title != null ? course.title : "");
            obj.put("coverUrl", ApiClient.resolveUrl(rawCover));
            obj.put("isCombo", isCombo);
            obj.put("origTk", origTk);
            obj.put("basePaidTk", basePaidTk);
            obj.put("finalTk", finalTk);
            obj.put("offPct", effectiveOffPct);
            obj.put("couponCode", appliedCouponCode != null ? appliedCouponCode : "");
            obj.put("couponDiscTk", Math.max(0, (int) Math.round(couponDiscountCents / 100.0)));
            obj.put("walletBalanceTk", walletTk);
            obj.put("studentsText", NumberFormat.getIntegerInstance(Locale.US).format(displayStudents) + "+");
            obj.put("unitsCount", unitsCount);
            obj.put("unitsLabel", unitsLabel);
            obj.put("offerDeadlineMs", offerDeadlineMs);

            boolean paymentsEnabled = true;
            boolean bkashEnabled = true;
            boolean nagadEnabled = true;
            boolean walletEnabled = true;
            boolean timerEnabled = true;

            if (platformBundle != null && platformBundle.config != null) {
                paymentsEnabled = platformBundle.config.paymentsEnabled;
                bkashEnabled = platformBundle.config.bkashEnabled;
                nagadEnabled = platformBundle.config.nagadEnabled;
                walletEnabled = platformBundle.config.walletEnabled;
                timerEnabled = platformBundle.config.checkoutTimerEnabled;
            } else if (wallet != null && wallet.paymentGateways != null) {
                if (wallet.paymentGateways.paymentsEnabled != null) paymentsEnabled = wallet.paymentGateways.paymentsEnabled;
                if (wallet.paymentGateways.bkashEnabled != null) bkashEnabled = wallet.paymentGateways.bkashEnabled;
                if (wallet.paymentGateways.nagadEnabled != null) nagadEnabled = wallet.paymentGateways.nagadEnabled;
                if (wallet.paymentGateways.walletEnabled != null) walletEnabled = wallet.paymentGateways.walletEnabled;
                if (wallet.paymentGateways.checkoutTimerEnabled != null) timerEnabled = wallet.paymentGateways.checkoutTimerEnabled;
            }

            obj.put("paymentsEnabled", paymentsEnabled);
            obj.put("bkashEnabled", bkashEnabled);
            obj.put("nagadEnabled", nagadEnabled);
            obj.put("walletEnabled", walletEnabled);
            obj.put("timerEnabled", timerEnabled);

            wvCheckout.evaluateJavascript("window.__lxHydrateCheckout && window.__lxHydrateCheckout(" + obj + ");", null);
        } catch (Exception ignored) {
        }
    }

    private void setPayBusy(boolean busy, String errorMsg) {
        ApiClient.runMain(() -> {
            if (!pageReady || wvCheckout == null || isFinishing()) return;
            String errLit = errorMsg != null ? JSONObject.quote(errorMsg) : "''";
            wvCheckout.evaluateJavascript(
                    "window.__lxSetPayBusy && window.__lxSetPayBusy(" + (busy ? "true" : "false") + "," + errLit + ");",
                    null
            );
        });
    }

    private String resolveMerchantNumber(String gw) {
        if (platformBundle != null && platformBundle.paymentGateways != null) {
            if ("BKASH".equalsIgnoreCase(gw) && platformBundle.paymentGateways.bkashNumber != null
                    && !platformBundle.paymentGateways.bkashNumber.trim().isEmpty()) {
                return platformBundle.paymentGateways.bkashNumber.trim();
            }
            if ("NAGAD".equalsIgnoreCase(gw) && platformBundle.paymentGateways.nagadNumber != null
                    && !platformBundle.paymentGateways.nagadNumber.trim().isEmpty()) {
                return platformBundle.paymentGateways.nagadNumber.trim();
            }
        }
        if (wallet != null && wallet.paymentGateways != null) {
            if ("BKASH".equalsIgnoreCase(gw) && wallet.paymentGateways.bkashNumber != null
                    && !wallet.paymentGateways.bkashNumber.trim().isEmpty()) {
                return wallet.paymentGateways.bkashNumber.trim();
            }
            if ("NAGAD".equalsIgnoreCase(gw) && wallet.paymentGateways.nagadNumber != null
                    && !wallet.paymentGateways.nagadNumber.trim().isEmpty()) {
                return wallet.paymentGateways.nagadNumber.trim();
            }
        }
        return "BKASH".equalsIgnoreCase(gw) ? "01560052209" : "01771416086";
    }

    private void applyOptionalCoupon(String rawCode) {
        if (course == null) return;
        String code = rawCode != null ? rawCode.trim() : "";
        if (code.isEmpty()) return;

        Map<String, String> body = new HashMap<>();
        body.put("courseId", course.id);
        body.put("code", code);

        ApiClient.post("/coupons/validate", body, Models.CouponValidateResponse.class,
                new ApiClient.Callback<Models.CouponValidateResponse>() {
                    @Override
                    public void onSuccess(Models.CouponValidateResponse data) {
                        if (isFinishing() || wvCheckout == null) return;
                        if (data != null && data.valid) {
                            appliedCouponCode = data.code;
                            couponDiscountCents = data.discountCents;
                            discountedPaidPriceCents = data.finalCents;
                            int effOff = Models.resolveDiscountPercent(0, discountedPaidPriceCents, regularOrigPriceCents);
                            try {
                                JSONObject res = new JSONObject();
                                res.put("code", data.code);
                                res.put("discountTk", Math.max(0, (int) Math.round(data.discountCents / 100.0)));
                                res.put("finalTk", Math.max(0, (int) Math.ceil(data.finalCents / 100.0)));
                                res.put("offPct", effOff > 0 ? effOff : baseDiscountPercent);
                                wvCheckout.evaluateJavascript(
                                        "window.__lxOnCouponResult && window.__lxOnCouponResult(true," + res + ");",
                                        null
                                );
                            } catch (Exception ignored) {
                            }
                        } else {
                            wvCheckout.evaluateJavascript(
                                    "window.__lxOnCouponResult && window.__lxOnCouponResult(false,'Invalid coupon code');",
                                    null
                            );
                        }
                    }

                    @Override
                    public void onError(String message, int statusCode) {
                        if (isFinishing() || wvCheckout == null) return;
                        appliedCouponCode = null;
                        couponDiscountCents = 0;
                        discountedPaidPriceCents = basePaidPriceCents;
                        String quoted = JSONObject.quote(message != null ? message : "Invalid coupon code");
                        wvCheckout.evaluateJavascript(
                                "window.__lxOnCouponResult && window.__lxOnCouponResult(false," + quoted + ");",
                                null
                        );
                    }
                });
    }

    private boolean isPaymentMethodCurrentlyEnabled(String method) {
        boolean paymentsEnabled = true;
        boolean bkashEnabled = true;
        boolean nagadEnabled = true;
        boolean walletEnabled = true;

        if (platformBundle != null && platformBundle.config != null) {
            paymentsEnabled = platformBundle.config.paymentsEnabled;
            bkashEnabled = platformBundle.config.bkashEnabled;
            nagadEnabled = platformBundle.config.nagadEnabled;
            walletEnabled = platformBundle.config.walletEnabled;
        } else if (wallet != null && wallet.paymentGateways != null) {
            if (wallet.paymentGateways.paymentsEnabled != null) paymentsEnabled = wallet.paymentGateways.paymentsEnabled;
            if (wallet.paymentGateways.bkashEnabled != null) bkashEnabled = wallet.paymentGateways.bkashEnabled;
            if (wallet.paymentGateways.nagadEnabled != null) nagadEnabled = wallet.paymentGateways.nagadEnabled;
            if (wallet.paymentGateways.walletEnabled != null) walletEnabled = wallet.paymentGateways.walletEnabled;
        }

        if (!paymentsEnabled) return false;
        if ("BKASH".equalsIgnoreCase(method)) return bkashEnabled;
        if ("NAGAD".equalsIgnoreCase(method)) return nagadEnabled;
        if ("WALLET".equalsIgnoreCase(method)) return walletEnabled;
        return false;
    }

    private void executeCheckout(String selectedMethod) {
        if (course == null) return;
        int payableTk = Math.max(0, (int) Math.ceil(discountedPaidPriceCents / 100.0));

        if (discountedPaidPriceCents > 0 && !isPaymentMethodCurrentlyEnabled(selectedMethod)) {
            if (pageReady && wvCheckout != null && !isFinishing()) {
                String mLit = JSONObject.quote(selectedMethod != null ? selectedMethod : "ALL");
                wvCheckout.evaluateJavascript(
                        "window.__lxShowMethodOffModal && window.__lxShowMethodOffModal(" + mLit + ");",
                        null
                );
            }
            return;
        }

        if ("WALLET".equalsIgnoreCase(selectedMethod) || discountedPaidPriceCents <= 0) {
            int availWalletCents = (wallet != null) ? Math.max(0, wallet.balanceCents) : 0;
            if (discountedPaidPriceCents > 0 && availWalletCents < discountedPaidPriceCents) {
                setPayBusy(false, "পর্যাপ্ত প্রোফাইল ব্যালেন্স নেই। bKash অথবা Nagad সিলেক্ট করো।");
                return;
            }

            final boolean isZeroBalance = discountedPaidPriceCents <= 0;
            final int paidTkSnap = isZeroBalance ? 0 : payableTk;
            final String fallbackRef = generateShortUpperRef(isZeroBalance ? "FREE" : "WLT");
            verifyingFlow = true;
            UiInsets.setLightStatusBarIcons(this, true);
            startWebPayFlow(paidTkSnap, fallbackRef);
            final long startTick = SystemClock.elapsedRealtime();

            Map<String, Object> body = new HashMap<>();
            body.put("courseId", course.id);
            body.put("useWalletBalance", !isZeroBalance);
            body.put("paymentMethod", "WALLET");
            if (appliedCouponCode != null) {
                body.put("couponCode", appliedCouponCode);
            }

            ApiClient.post("/coupons/checkout", body, Models.CheckoutResponse.class,
                    new ApiClient.Callback<Models.CheckoutResponse>() {
                        @Override
                        public void onSuccess(Models.CheckoutResponse data) {
                            final String confirmedRef = (data != null && data.payment != null
                                    && data.payment.providerPaymentRef != null
                                    && !data.payment.providerPaymentRef.trim().isEmpty())
                                    ? data.payment.providerPaymentRef.trim()
                                    : fallbackRef;
                            long elapsed = SystemClock.elapsedRealtime() - startTick;
                            long remain = Math.max(0L, MIN_VERIFY_STAGE_MS - elapsed);
                            new Handler(Looper.getMainLooper()).postDelayed(() -> {
                                if (isFinishing() || isDestroyed()) return;
                                verifyingFlow = false;
                                flowCompleted = true;
                                completeWebPayFlow(paidTkSnap, confirmedRef);
                            }, remain);
                        }

                        @Override
                        public void onError(String message, int statusCode) {
                            verifyingFlow = false;
                            UiInsets.setLightStatusBarIcons(CourseEnrollActivity.this, !isDarkTheme);
                            cancelWebPayFlow(message != null ? message : "Payment failed");
                        }
                    });
            return;
        }

        String gw = "NAGAD".equalsIgnoreCase(selectedMethod) ? "NAGAD" : "BKASH";
        Intent gwIntent = new Intent(this, SecurePaymentGatewayActivity.class);
        gwIntent.putExtra(SecurePaymentGatewayActivity.EXTRA_COURSE_ID, course.id);
        gwIntent.putExtra(SecurePaymentGatewayActivity.EXTRA_COURSE_SLUG, course.slug);
        gwIntent.putExtra(SecurePaymentGatewayActivity.EXTRA_COURSE_TITLE, course.title);
        gwIntent.putExtra(SecurePaymentGatewayActivity.EXTRA_GATEWAY, gw);
        gwIntent.putExtra(SecurePaymentGatewayActivity.EXTRA_PAYABLE_TK, payableTk);
        gwIntent.putExtra(SecurePaymentGatewayActivity.EXTRA_COUPON_CODE, appliedCouponCode);
        gwIntent.putExtra(SecurePaymentGatewayActivity.EXTRA_RECEIVER_NUMBER, resolveMerchantNumber(gw));
        gatewayLauncher.launch(gwIntent);
    }

    private String generateShortUpperRef(String prefix) {
        final String letters = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
        SecureRandom rnd = new SecureRandom();
        StringBuilder sb = new StringBuilder(prefix).append('-');
        for (int i = 0; i < 6; i++) {
            sb.append(letters.charAt(rnd.nextInt(letters.length())));
        }
        return sb.toString();
    }

    private void startWebPayFlow(int paidTk, String trxRef) {
        ApiClient.runMain(() -> {
            if (!pageReady || wvCheckout == null || isFinishing()) return;
            try {
                JSONObject meta = new JSONObject();
                meta.put("courseTitle", course != null && course.title != null ? course.title : "Learnix Course");
                meta.put("paidTk", paidTk);
                meta.put("transactionId", trxRef);
                wvCheckout.evaluateJavascript("window.__lxStartPayFlow && window.__lxStartPayFlow(" + meta + ");", null);
            } catch (Exception ignored) {
            }
        });
    }

    private void completeWebPayFlow(int paidTk, String trxRef) {
        ApiClient.runMain(() -> {
            if (!pageReady || wvCheckout == null || isFinishing()) return;
            try {
                JSONObject meta = new JSONObject();
                meta.put("courseTitle", course != null && course.title != null ? course.title : "Learnix Course");
                meta.put("paidTk", paidTk);
                meta.put("transactionId", trxRef);
                wvCheckout.evaluateJavascript("window.__lxCompletePayFlow && window.__lxCompletePayFlow(" + meta + ");", null);
            } catch (Exception ignored) {
            }
        });
    }

    private void cancelWebPayFlow(String errMsg) {
        ApiClient.runMain(() -> {
            if (!pageReady || wvCheckout == null || isFinishing()) return;
            String errLit = errMsg != null ? JSONObject.quote(errMsg) : "''";
            wvCheckout.evaluateJavascript("window.__lxCancelPayFlow && window.__lxCancelPayFlow(" + errLit + ");", null);
        });
    }

    private void showSuccessCelebration() {
        flowCompleted = true;
        UiInsets.setLightStatusBarIcons(this, true);
        int paidTk = Math.max(0, (int) Math.ceil(discountedPaidPriceCents / 100.0));
        completeWebPayFlow(paidTk, generateShortUpperRef("PAID"));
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

    @Keep
    public final class LearnixCheckoutBridge {
        @Keep
        @JavascriptInterface
        public void applyCoupon(String code) {
            ApiClient.runMain(() -> applyOptionalCoupon(code));
        }

        @Keep
        @JavascriptInterface
        public void clearCoupon() {
            ApiClient.runMain(() -> {
                appliedCouponCode = null;
                couponDiscountCents = 0;
                discountedPaidPriceCents = basePaidPriceCents;
            });
        }

        @Keep
        @JavascriptInterface
        public void submitCheckout(String method) {
            ApiClient.runMain(() -> executeCheckout(method));
        }

        @Keep
        @JavascriptInterface
        public void openCourse() {
            ApiClient.runMain(CourseEnrollActivity.this::openCourseDetailsAndFinish);
        }

        @Keep
        @JavascriptInterface
        public void goBack() {
            ApiClient.runMain(CourseEnrollActivity.this::finish);
        }
    }
}
