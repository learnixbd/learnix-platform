package com.learnix.app.ui;

import android.annotation.SuppressLint;
import android.content.Intent;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.view.View;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.widget.TextView;

import androidx.appcompat.app.AppCompatActivity;

import com.learnix.app.BuildConfig;
import com.learnix.app.LearnixNativeCore;
import com.learnix.app.R;
import com.learnix.app.core.ApiClient;
import com.learnix.app.core.ForceUpdateManager;
import com.learnix.app.core.UiInsets;
import com.learnix.app.data.Models;

public class SplashActivity extends AppCompatActivity {
    private static final long MIN_ANIMATION_MS = 2700L;
    private static final long FALLBACK_TIMEOUT_MS = 3600L;

    private boolean navigated = false;
    private boolean updateBlocked = false;
    private long launchClockMs = 0L;
    private WebView introWebView;
    private final Handler mainHandler = new Handler(Looper.getMainLooper());

    @SuppressLint("SetJavaScriptEnabled")
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        UiInsets.setupEdgeToEdge(this);
        UiInsets.enableScreenProtection(this);
        LearnixNativeCore.verifyOrDie(this, BuildConfig.DEBUG);
        ForceUpdateManager.setCurrentActivity(this);

        setContentView(R.layout.activity_splash);
        launchClockMs = SystemClock.elapsedRealtime();

        TextView tvStatus = findViewById(R.id.splashStatus);
        introWebView = findViewById(R.id.splashIntroWebView);
        introWebView.setBackgroundColor(0xFF7A18EA);
        introWebView.setLayerType(View.LAYER_TYPE_HARDWARE, null);
        introWebView.setHorizontalScrollBarEnabled(false);
        introWebView.setVerticalScrollBarEnabled(false);
        introWebView.setOnLongClickListener(v -> true);
        introWebView.setLongClickable(false);

        WebSettings settings = introWebView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(false);
        settings.setAllowFileAccess(true);
        settings.setSupportZoom(false);
        settings.setBuiltInZoomControls(false);
        settings.setDisplayZoomControls(false);

        introWebView.loadUrl("file:///android_asset/splash/intro.html");
        CommunityJoinGateHelper.prefetchConfigAsync(this);

        // Check mandatory APK update before entering the app
        ApiClient.get("/app/version", Models.AppVersionResponse.class, new ApiClient.Callback<Models.AppVersionResponse>() {
            @Override
            public void onSuccess(Models.AppVersionResponse data) {
                if (data != null && ForceUpdateManager.isUpdateRequired(data.release)) {
                    updateBlocked = true;
                    tvStatus.setText("Update available");
                    tvStatus.setVisibility(View.VISIBLE);
                    ForceUpdateManager.showUnclosableDialog(SplashActivity.this, data.release);
                    return;
                }
                proceedAfterAnimation();
            }

            @Override
            public void onError(String message, int statusCode) {
                if (statusCode == 426) {
                    updateBlocked = true;
                    return;
                }
                proceedAfterAnimation();
            }
        });

        // Safety fallback so splash never stalls on slow network
        mainHandler.postDelayed(() -> {
            if (!navigated && !updateBlocked) {
                goMain();
            }
        }, FALLBACK_TIMEOUT_MS);
    }

    private void proceedAfterAnimation() {
        long elapsed = SystemClock.elapsedRealtime() - launchClockMs;
        long remaining = Math.max(0L, MIN_ANIMATION_MS - elapsed);
        mainHandler.postDelayed(() -> {
            if (!navigated && !updateBlocked) {
                goMain();
            }
        }, remaining);
    }

    private void goMain() {
        if (navigated || isFinishing()) return;
        navigated = true;
        Intent next;
        if (ApiClient.isLoggedIn()) {
            com.learnix.app.data.Models.User cached = ApiClient.getCachedUser();
            if (cached != null && cached.needsOnboarding()) {
                next = new Intent(this, com.learnix.app.ui.auth.OnboardingActivity.class);
            } else {
                next = new Intent(this, MainActivity.class);
            }
        } else {
            next = new Intent(this, com.learnix.app.ui.auth.AuthActivity.class);
            next.putExtra(com.learnix.app.ui.auth.AuthActivity.EXTRA_FORCE_GATE, true);
        }
        startActivity(next);
        overridePendingTransition(android.R.anim.fade_in, android.R.anim.fade_out);
        finish();
    }

    @Override
    protected void onDestroy() {
        mainHandler.removeCallbacksAndMessages(null);
        if (introWebView != null) {
            introWebView.stopLoading();
            introWebView.destroy();
            introWebView = null;
        }
        super.onDestroy();
    }
}
