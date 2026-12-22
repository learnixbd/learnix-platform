package com.learnix.app.ui.auth;

import android.annotation.SuppressLint;
import android.content.Intent;
import android.graphics.Color;
import android.os.Bundle;
import android.webkit.JavascriptInterface;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import androidx.activity.OnBackPressedCallback;
import androidx.appcompat.app.AppCompatActivity;

import com.learnix.app.BuildConfig;
import com.learnix.app.LearnixNativeCore;
import com.learnix.app.R;
import com.learnix.app.core.ApiClient;
import com.learnix.app.core.ForceUpdateManager;
import com.learnix.app.core.UiInsets;
import com.learnix.app.data.Models;
import com.learnix.app.ui.MainActivity;

import org.json.JSONObject;

import java.util.HashMap;
import java.util.Map;

/**
 * First-time student onboarding flow (Stream -> Level/Class -> Version -> Batch -> Group -> Welcome).
 * Shown automatically after first registration/login until completed and saved on the backend.
 */
public class OnboardingActivity extends AppCompatActivity {
    private WebView webView;

    @SuppressLint({"SetJavaScriptEnabled", "JavascriptInterface"})
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        UiInsets.setupEdgeToEdge(this);
        UiInsets.enableScreenProtection(this);
        LearnixNativeCore.verifyOrDie(this, BuildConfig.DEBUG);
        ForceUpdateManager.setCurrentActivity(this);

        if (!ApiClient.isLoggedIn()) {
            Intent intent = new Intent(this, AuthActivity.class);
            intent.putExtra(AuthActivity.EXTRA_FORCE_GATE, true);
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TASK);
            startActivity(intent);
            finish();
            return;
        }

        Models.User cached = ApiClient.getCachedUser();
        if (cached != null && !cached.needsOnboarding()) {
            openMainAndFinish();
            return;
        }

        setContentView(R.layout.activity_onboarding);
        UiInsets.applyAllSystemBarInsets(findViewById(R.id.onboardingRoot));

        webView = findViewById(R.id.onboardingWebView);
        webView.setBackgroundColor(Color.parseColor("#F5F6F7"));

        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(false);
        settings.setAllowFileAccess(true);
        settings.setBuiltInZoomControls(false);
        settings.setDisplayZoomControls(false);

        webView.addJavascriptInterface(new OnboardingBridge(), "LearnixOnboarding");
        webView.setWebViewClient(new WebViewClient() {
            @Override
            public void onPageFinished(WebView view, String url) {
                Models.User u = ApiClient.getCachedUser();
                String name = (u != null && u.fullName != null && !u.fullName.trim().isEmpty())
                        ? u.fullName.trim()
                        : "শিক্ষার্থী";
                String quoted = JSONObject.quote(name);
                view.evaluateJavascript("window.__setUserName && window.__setUserName(" + quoted + ");", null);
            }
        });

        webView.loadUrl("file:///android_asset/onboarding/index.html");

        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                if (webView != null) {
                    webView.evaluateJavascript("window.__onboardingHandleBack ? window.__onboardingHandleBack() : false;", null);
                }
            }
        });
    }

    private class OnboardingBridge {
        @JavascriptInterface
        public void submit(String stream, String level, String version, String batch, String group) {
            Map<String, Object> payload = new HashMap<>();
            payload.put("stream", (stream != null && !stream.isEmpty()) ? stream : "ssc_dakhil");
            if (level != null && !level.isEmpty()) payload.put("level", level);
            if (version != null && !version.isEmpty()) payload.put("version", version);
            if (batch != null && !batch.isEmpty()) payload.put("batch", batch);
            if (group != null && !group.isEmpty()) payload.put("group", group);

            ApiClient.patch("/auth/onboarding", payload, Models.MeResponse.class, new ApiClient.Callback<Models.MeResponse>() {
                @Override
                public void onSuccess(Models.MeResponse resp) {
                    if (resp != null && resp.user != null) {
                        ApiClient.saveSession(resp.user, null, null);
                    } else {
                        Models.User u = ApiClient.getCachedUser();
                        if (u != null) {
                            u.onboardingCompleted = true;
                            ApiClient.saveSession(u, null, null);
                        }
                    }
                    openMainAndFinish();
                }

                @Override
                public void onError(String message, int statusCode) {
                    if (webView != null && !isFinishing()) {
                        String quoted = JSONObject.quote(message != null ? message : "সেভ করতে সমস্যা হয়েছে।");
                        webView.evaluateJavascript("window.__setSavingError && window.__setSavingError(" + quoted + ");", null);
                    }
                }
            });
        }
    }

    private void openMainAndFinish() {
        Intent intent = new Intent(this, MainActivity.class);
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TASK);
        startActivity(intent);
        overridePendingTransition(android.R.anim.fade_in, android.R.anim.fade_out);
        finish();
    }

    @Override
    protected void onDestroy() {
        if (webView != null) {
            webView.removeJavascriptInterface("LearnixOnboarding");
            webView.destroy();
            webView = null;
        }
        super.onDestroy();
    }
}
