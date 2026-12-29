package com.learnix.app.ui.auth;

import android.annotation.SuppressLint;
import android.content.Intent;
import android.graphics.Color;
import android.os.Bundle;
import android.view.HapticFeedbackConstants;
import android.view.Window;
import android.webkit.JavascriptInterface;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import androidx.activity.OnBackPressedCallback;
import androidx.annotation.Keep;
import androidx.appcompat.app.AppCompatActivity;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;

import com.learnix.app.BuildConfig;
import com.learnix.app.LearnixNativeCore;
import com.learnix.app.R;
import com.learnix.app.core.ApiClient;
import com.learnix.app.core.ForceUpdateManager;
import com.learnix.app.core.UiInsets;
import com.learnix.app.data.Models;
import com.learnix.app.ui.CommunityJoinGateHelper;
import com.learnix.app.ui.MainActivity;

import org.json.JSONObject;

import java.util.HashMap;
import java.util.Map;

/**
 * Exact 1:1 royal-purple & lavender student Onboarding + 3-channel Community Join flow
 * (`assets/onboarding/index.html`), wired to real Learnix student profile & community APIs.
 */
public class OnboardingActivity extends AppCompatActivity {
    public static final String EXTRA_COMMUNITY_ONLY = "extra_community_only";

    private WebView webView;
    private boolean communityOnlyMode = false;
    private boolean communityEnabled = true;
    private boolean pageReady = false;
    private int pendingTopInsetCssPx = 0;
    private int pendingBotInsetCssPx = 0;

    @SuppressLint({"SetJavaScriptEnabled", "AddJavascriptInterface"})
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        setupLavenderStatusBars();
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

        communityOnlyMode = getIntent().getBooleanExtra(EXTRA_COMMUNITY_ONLY, false);
        Models.User cached = ApiClient.getCachedUser();
        if (cached == null) {
            openMainAndFinish();
            return;
        }

        if (communityOnlyMode) {
            if ("ADMIN".equalsIgnoreCase(cached.role)
                    || Boolean.TRUE.equals(cached.communityJoined)
                    || CommunityJoinGateHelper.isCompletedLocally(this, cached.id)) {
                CommunityJoinGateHelper.markCompletedForUser(this, cached);
                openMainAndFinish();
                return;
            }
        } else if (!cached.needsOnboarding()) {
            openMainAndFinish();
            return;
        }

        Models.CommunityConfigResponse cachedCfg = CommunityJoinGateHelper.getCachedCommunityConfig(this);
        communityEnabled = cachedCfg.enabled;

        setContentView(R.layout.activity_onboarding);

        webView = findViewById(R.id.onboardingWebView);
        webView.setBackgroundColor(Color.parseColor("#F6F3FE"));
        webView.setVerticalScrollBarEnabled(false);
        webView.setHorizontalScrollBarEnabled(false);

        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(false);
        settings.setAllowFileAccess(true);
        settings.setAllowContentAccess(false);
        settings.setSupportZoom(false);
        settings.setBuiltInZoomControls(false);
        settings.setDisplayZoomControls(false);
        settings.setTextZoom(100);

        webView.addJavascriptInterface(new LearnixOnboardingBridge(), "LearnixOnboardingBridge");
        webView.setWebViewClient(new WebViewClient() {
            @Override
            public void onPageFinished(WebView view, String url) {
                pageReady = true;
                pushInsetsToWebView();
                syncLatestStateToWebView();
            }
        });

        ViewCompat.setOnApplyWindowInsetsListener(findViewById(R.id.onboardingRoot), (v, windowInsets) -> {
            Insets sysBars = windowInsets.getInsets(
                    WindowInsetsCompat.Type.systemBars()
                            | WindowInsetsCompat.Type.displayCutout()
            );
            float density = Math.max(1f, getResources().getDisplayMetrics().density);
            pendingTopInsetCssPx = Math.round(sysBars.top / density);
            pendingBotInsetCssPx = Math.round(sysBars.bottom / density);
            pushInsetsToWebView();
            return windowInsets;
        });

        webView.loadUrl("file:///android_asset/onboarding/index.html");
        fetchLatestCommunityConfig();

        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                if (webView != null && pageReady) {
                    webView.evaluateJavascript("window.__lxHandleBack ? window.__lxHandleBack() : false", result -> {
                        if ("true".equalsIgnoreCase(result)) {
                            return;
                        }
                        finishAffinity();
                    });
                } else {
                    finishAffinity();
                }
            }
        });
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (pageReady) {
            syncLatestStateToWebView();
        }
    }

    private void setupLavenderStatusBars() {
        Window window = getWindow();
        WindowCompat.setDecorFitsSystemWindows(window, false);
        window.setStatusBarColor(Color.TRANSPARENT);
        window.setNavigationBarColor(Color.TRANSPARENT);
        WindowInsetsControllerCompat controller = WindowCompat.getInsetsController(window, window.getDecorView());
        if (controller != null) {
            controller.setAppearanceLightStatusBars(true);
            controller.setAppearanceLightNavigationBars(true);
        }
    }

    private void pushInsetsToWebView() {
        if (!pageReady || webView == null || isFinishing()) return;
        webView.evaluateJavascript(
                "window.__lxSetInsets && window.__lxSetInsets("
                        + pendingTopInsetCssPx + "," + pendingBotInsetCssPx + ");",
                null
        );
    }

    private void fetchLatestCommunityConfig() {
        ApiClient.get("/app/community", Models.CommunityConfigResponse.class,
                new ApiClient.Callback<Models.CommunityConfigResponse>() {
                    @Override
                    public void onSuccess(Models.CommunityConfigResponse data) {
                        if (isFinishing() || isDestroyed()) return;
                        if (data != null) {
                            CommunityJoinGateHelper.cacheCommunityConfig(OnboardingActivity.this, data);
                            communityEnabled = data.enabled;
                            if (communityOnlyMode && !data.enabled) {
                                openMainAndFinish();
                                return;
                            }
                            syncLatestStateToWebView();
                        }
                    }

                    @Override
                    public void onError(String message, int statusCode) {
                    }
                });
    }

    private JSONObject buildStateJson() {
        JSONObject obj = new JSONObject();
        try {
            Models.User u = ApiClient.getCachedUser();
            String uid = (u != null && u.id != null) ? u.id.trim() : "";
            String name = (u != null && u.fullName != null && !u.fullName.trim().isEmpty())
                    ? u.fullName.trim()
                    : "শিক্ষার্থী";
            boolean alreadyJoined = (u != null && Boolean.TRUE.equals(u.communityJoined))
                    || CommunityJoinGateHelper.isCompletedLocally(this, uid);

            Models.CommunityConfigResponse cfg = CommunityJoinGateHelper.getCachedCommunityConfig(this);
            communityEnabled = cfg.enabled;

            obj.put("userName", name);
            obj.put("communityOnly", communityOnlyMode);
            obj.put("communityEnabled", cfg.enabled);
            obj.put("communityJoined", alreadyJoined);
            obj.put("waOpened", CommunityJoinGateHelper.isWaOpened(this, uid));
            obj.put("tgChOpened", CommunityJoinGateHelper.isTgChOpened(this, uid));
            obj.put("tgGrpOpened", CommunityJoinGateHelper.isTgGrpOpened(this, uid));
            obj.put("whatsappChannelUrl", cfg.whatsappChannelUrl);
            obj.put("telegramChannelUrl", cfg.telegramChannelUrl);
            obj.put("telegramGroupUrl", cfg.telegramGroupUrl);
        } catch (Exception ignored) {
        }
        return obj;
    }

    private void syncLatestStateToWebView() {
        if (!pageReady || webView == null || isFinishing()) return;
        String json = buildStateJson().toString();
        webView.evaluateJavascript("window.__lxHydrateState && window.__lxHydrateState(" + json + ");", null);
    }

    private void notifyWebSubmitError(String message) {
        if (webView == null || isFinishing()) return;
        String quoted = JSONObject.quote(
                (message != null && !message.trim().isEmpty())
                        ? message.trim()
                        : "সেভ করতে সমস্যা হয়েছে, আবার চেষ্টা করো।"
        );
        webView.evaluateJavascript("window.__lxOnSubmitError && window.__lxOnSubmitError(" + quoted + ");", null);
    }

    private static Map<String, Object> mapSelectionsToBackendPayload(JSONObject raw) {
        String cls = raw.optString("cls", "").trim();
        String levelChoice = raw.optString("level", "").trim();
        String sscYear = raw.optString("ssc", "").trim();
        String hscOpt = raw.optString("hsc", "").trim();
        String alimYear = raw.optString("alim", "").trim();
        String ver = raw.optString("ver", "").trim();
        String div = raw.optString("div", "").trim();

        String stream;
        String mappedLevel;
        String mappedBatch;
        String mappedVersion = "en".equalsIgnoreCase(ver) ? "English" : "Bangla";
        String mappedGroup;

        if ("5".equals(cls) || "6".equals(cls) || "7".equals(cls) || "8".equals(cls)) {
            stream = "class_5_8";
            mappedLevel = "Class " + cls;
            mappedBatch = "Class " + cls;
            mappedGroup = "General";
        } else if ("hi".equalsIgnoreCase(cls)) {
            stream = "hsc_alim_admission";
            if ("alim".equalsIgnoreCase(levelChoice)) {
                mappedLevel = "Alim";
                String yr = ("2026".equals(alimYear) || "2027".equals(alimYear) || "2028".equals(alimYear))
                        ? alimYear
                        : "2027";
                mappedBatch = "Alim " + yr;
            } else {
                if ("1".equals(hscOpt) || "2".equals(hscOpt)) {
                    mappedLevel = "Admission";
                    mappedBatch = "Admission";
                } else if ("4".equals(hscOpt)) {
                    mappedLevel = "HSC";
                    mappedBatch = "HSC 2028";
                } else {
                    mappedLevel = "HSC";
                    mappedBatch = "HSC 2027";
                }
            }
            mappedGroup = mapDivisionToGroup(div);
        } else {
            stream = "ssc_dakhil";
            mappedLevel = "SSC";
            String yr = ("2026".equals(sscYear) || "2027".equals(sscYear) || "2028".equals(sscYear))
                    ? sscYear
                    : "2027";
            mappedBatch = "SSC " + yr;
            mappedGroup = mapDivisionToGroup(div);
        }

        Map<String, Object> body = new HashMap<>();
        body.put("stream", stream);
        body.put("level", mappedLevel);
        body.put("version", mappedVersion);
        body.put("batch", mappedBatch);
        body.put("group", mappedGroup);
        return body;
    }

    private static String mapDivisionToGroup(String div) {
        if ("h".equalsIgnoreCase(div)) return "Humanities";
        if ("c".equalsIgnoreCase(div)) return "Business Studies";
        return "Science";
    }

    @Keep
    public final class LearnixOnboardingBridge {
        @Keep
        @JavascriptInterface
        public String getInitialStateJson() {
            return buildStateJson().toString();
        }

        @Keep
        @JavascriptInterface
        public void hapticTick() {
            runOnUiThread(() -> {
                if (webView != null) {
                    webView.performHapticFeedback(HapticFeedbackConstants.CLOCK_TICK);
                }
            });
        }

        @Keep
        @JavascriptInterface
        public void openCommunityChannel(String channelKey, String url) {
            runOnUiThread(() -> {
                Models.User u = ApiClient.getCachedUser();
                if (u != null && u.id != null) {
                    CommunityJoinGateHelper.markChannelOpened(OnboardingActivity.this, u.id, channelKey);
                }
                Models.CommunityConfigResponse cfg = CommunityJoinGateHelper.getCachedCommunityConfig(OnboardingActivity.this);
                String target = url;
                if (target == null || target.trim().isEmpty()) {
                    if ("wa".equalsIgnoreCase(channelKey)) target = cfg.whatsappChannelUrl;
                    else if ("tg_ch".equalsIgnoreCase(channelKey)) target = cfg.telegramChannelUrl;
                    else target = cfg.telegramGroupUrl;
                }
                CommunityJoinGateHelper.openChannelLink(OnboardingActivity.this, target);
            });
        }

        @Keep
        @JavascriptInterface
        public void completeCommunityOnly() {
            runOnUiThread(() -> {
                Models.User u = ApiClient.getCachedUser();
                if (u != null) {
                    CommunityJoinGateHelper.markCompletedForUser(OnboardingActivity.this, u);
                }
                openMainAndFinish();
            });
        }

        @Keep
        @JavascriptInterface
        public void submitOnboarding(String payloadJson) {
            runOnUiThread(() -> {
                Map<String, Object> body;
                try {
                    JSONObject parsed = (payloadJson != null && !payloadJson.trim().isEmpty())
                            ? new JSONObject(payloadJson)
                            : new JSONObject();
                    body = mapSelectionsToBackendPayload(parsed);
                } catch (Exception e) {
                    body = mapSelectionsToBackendPayload(new JSONObject());
                }

                final Map<String, Object> submittedBody = body;
                ApiClient.patch("/auth/onboarding", submittedBody, Models.MeResponse.class,
                        new ApiClient.Callback<Models.MeResponse>() {
                            @Override
                            public void onSuccess(Models.MeResponse resp) {
                                Models.User savedUser = (resp != null && resp.user != null)
                                        ? resp.user
                                        : ApiClient.getCachedUser();
                                if (savedUser != null) {
                                    savedUser.onboardingCompleted = true;
                                    if (savedUser.academicProfile == null) {
                                        savedUser.academicProfile = new Models.AcademicProfile();
                                        savedUser.academicProfile.stream = String.valueOf(submittedBody.get("stream"));
                                        savedUser.academicProfile.level = String.valueOf(submittedBody.get("level"));
                                        savedUser.academicProfile.version = String.valueOf(submittedBody.get("version"));
                                        savedUser.academicProfile.batch = String.valueOf(submittedBody.get("batch"));
                                        savedUser.academicProfile.group = String.valueOf(submittedBody.get("group"));
                                    }
                                    ApiClient.saveSession(savedUser, null, null);
                                    if (communityEnabled) {
                                        CommunityJoinGateHelper.markCompletedForUser(OnboardingActivity.this, savedUser);
                                    }
                                }
                                openMainAndFinish();
                            }

                            @Override
                            public void onError(String message, int statusCode) {
                                notifyWebSubmitError(message);
                            }
                        });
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
            webView.removeJavascriptInterface("LearnixOnboardingBridge");
            webView.destroy();
            webView = null;
        }
        super.onDestroy();
    }
}
