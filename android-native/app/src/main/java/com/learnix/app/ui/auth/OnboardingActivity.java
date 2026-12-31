package com.learnix.app.ui.auth;

import android.annotation.SuppressLint;
import android.content.Intent;
import android.graphics.Color;
import android.os.Bundle;
import android.view.HapticFeedbackConstants;
import android.view.View;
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
 * Ultra-lightweight, preloaded student Onboarding + 3-channel Community Join flow
 * (`assets/onboarding/index.html`):
 * - Saves step progress & commits academic profile BEFORE entering the Community Join sheet,
 *   guaranteeing any app switch, background kill, or network error NEVER resets back to step 1.
 * - Force-opens WhatsApp / Telegram native apps first and enforces a 5-second wait before ticking ✓.
 */
public class OnboardingActivity extends AppCompatActivity {
    public static final String EXTRA_COMMUNITY_ONLY = "extra_community_only";

    private WebView webView;
    private boolean communityOnlyMode = false;
    private boolean communityEnabled = true;
    private boolean pageReady = false;
    private boolean onboardingSavedInBg = false;
    private int pendingTopInsetCssPx = 0;
    private int pendingBotInsetCssPx = 0;

    @SuppressLint({"SetJavaScriptEnabled", "AddJavascriptInterface"})
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        setupStatusBars();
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

        String uid = cached.id != null ? cached.id.trim() : "";
        CommunityJoinGateHelper.evaluatePendingTimers(this, uid);

        // If user already reached the Community stage in an earlier session before process restart,
        // lock straight into Community mode so they NEVER get sent back to the start of Onboarding!
        if (!communityOnlyMode && !uid.isEmpty() && CommunityJoinGateHelper.hasReachedCommunityStage(this, uid)) {
            if (!cached.needsOnboarding()) {
                communityOnlyMode = true;
            } else {
                // Restore & silently commit saved academic profile in background while staying on Community page
                flushSavedDraftProfileInBackground(uid);
            }
        }

        if (communityOnlyMode) {
            if ("ADMIN".equalsIgnoreCase(cached.role)
                    || Boolean.TRUE.equals(cached.communityJoined)
                    || CommunityJoinGateHelper.isCompletedLocally(this, uid)
                    || CommunityJoinGateHelper.areAllThreeOpened(this, uid)) {
                CommunityJoinGateHelper.markCompletedForUser(this, cached);
                openMainAndFinish();
                return;
            }
        } else if (!cached.needsOnboarding()) {
            if (!Boolean.TRUE.equals(cached.communityJoined)
                    && !CommunityJoinGateHelper.isCompletedLocally(this, uid)
                    && CommunityJoinGateHelper.getCachedCommunityConfig(this).enabled) {
                communityOnlyMode = true;
            } else {
                openMainAndFinish();
                return;
            }
        }

        Models.CommunityConfigResponse cachedCfg = CommunityJoinGateHelper.getCachedCommunityConfig(this);
        communityEnabled = cachedCfg.enabled;

        setContentView(R.layout.activity_onboarding);

        int rootBg = Color.parseColor(communityOnlyMode ? "#0D0620" : "#F6F3FE");
        findViewById(R.id.onboardingRoot).setBackgroundColor(rootBg);

        webView = findViewById(R.id.onboardingWebView);
        webView.setBackgroundColor(rootBg);
        webView.setLayerType(View.LAYER_TYPE_HARDWARE, null);
        webView.setVerticalScrollBarEnabled(false);
        webView.setHorizontalScrollBarEnabled(false);

        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(false);
        settings.setAllowFileAccess(true);
        settings.setAllowContentAccess(false);
        settings.setCacheMode(WebSettings.LOAD_DEFAULT);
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
        ForceUpdateManager.setCurrentActivity(this);
        Models.User u = ApiClient.getCachedUser();
        if (u != null && u.id != null) {
            CommunityJoinGateHelper.evaluatePendingTimers(this, u.id.trim());
        }
        if (pageReady) {
            syncLatestStateToWebView();
        }
    }

    private void setupStatusBars() {
        Window window = getWindow();
        WindowCompat.setDecorFitsSystemWindows(window, false);
        window.setStatusBarColor(Color.TRANSPARENT);
        window.setNavigationBarColor(Color.TRANSPARENT);
        WindowInsetsControllerCompat controller = WindowCompat.getInsetsController(window, window.getDecorView());
        if (controller != null) {
            boolean lightIcons = !communityOnlyMode;
            controller.setAppearanceLightStatusBars(lightIcons);
            controller.setAppearanceLightNavigationBars(false);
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

    private void flushSavedDraftProfileInBackground(String uid) {
        if (onboardingSavedInBg) return;
        String draftStr = CommunityJoinGateHelper.getOnboardingDraft(this, uid);
        if (draftStr == null || draftStr.isEmpty()) return;
        try {
            JSONObject draft = new JSONObject(draftStr);
            JSONObject ansObj = draft.optJSONObject("ans");
            if (ansObj != null) {
                commitAcademicProfileToServer(ansObj, null);
            }
        } catch (Exception ignored) {
        }
    }

    private void commitAcademicProfileToServer(JSONObject rawAns, Runnable onDone) {
        Map<String, Object> submittedBody = mapSelectionsToBackendPayload(rawAns != null ? rawAns : new JSONObject());
        // Optimistically persist locally first so even an offline hiccup never forces re-onboarding
        Models.User localUser = ApiClient.getCachedUser();
        if (localUser != null) {
            localUser.onboardingCompleted = true;
            if (localUser.academicProfile == null) {
                localUser.academicProfile = new Models.AcademicProfile();
            }
            localUser.academicProfile.stream = String.valueOf(submittedBody.get("stream"));
            localUser.academicProfile.level = String.valueOf(submittedBody.get("level"));
            localUser.academicProfile.version = String.valueOf(submittedBody.get("version"));
            localUser.academicProfile.batch = String.valueOf(submittedBody.get("batch"));
            localUser.academicProfile.group = String.valueOf(submittedBody.get("group"));
            ApiClient.saveSession(localUser, null, null);
        }

        ApiClient.patch("/auth/onboarding", submittedBody, Models.MeResponse.class,
                new ApiClient.Callback<Models.MeResponse>() {
                    @Override
                    public void onSuccess(Models.MeResponse resp) {
                        onboardingSavedInBg = true;
                        Models.User savedUser = (resp != null && resp.user != null)
                                ? resp.user
                                : ApiClient.getCachedUser();
                        if (savedUser != null) {
                            savedUser.onboardingCompleted = true;
                            ApiClient.saveSession(savedUser, null, null);
                        }
                        if (onDone != null) onDone.run();
                    }

                    @Override
                    public void onError(String message, int statusCode) {
                        // Local profile is already persisted; never bounce the user back to step 1
                        if (onDone != null) onDone.run();
                    }
                });
    }

    private JSONObject buildStateJson() {
        JSONObject obj = new JSONObject();
        try {
            Models.User u = ApiClient.getCachedUser();
            String uid = (u != null && u.id != null) ? u.id.trim() : "";
            CommunityJoinGateHelper.evaluatePendingTimers(this, uid);

            String name = (u != null && u.fullName != null && !u.fullName.trim().isEmpty())
                    ? u.fullName.trim()
                    : "শিক্ষার্থী";
            boolean alreadyJoined = (u != null && Boolean.TRUE.equals(u.communityJoined))
                    || CommunityJoinGateHelper.isCompletedLocally(this, uid);

            Models.CommunityConfigResponse cfg = CommunityJoinGateHelper.getCachedCommunityConfig(this);
            communityEnabled = cfg.enabled;

            boolean forceCommSheet = communityOnlyMode
                    || (!uid.isEmpty() && CommunityJoinGateHelper.hasReachedCommunityStage(this, uid));

            obj.put("userName", name);
            obj.put("communityOnly", forceCommSheet);
            obj.put("communityEnabled", cfg.enabled);
            obj.put("communityJoined", alreadyJoined);
            obj.put("waOpened", CommunityJoinGateHelper.isWaOpened(this, uid));
            obj.put("tgChOpened", CommunityJoinGateHelper.isTgChOpened(this, uid));
            obj.put("tgGrpOpened", CommunityJoinGateHelper.isTgGrpOpened(this, uid));
            obj.put("waRemainMs", CommunityJoinGateHelper.getRemainingWaitMs(this, uid, "wa"));
            obj.put("tgChRemainMs", CommunityJoinGateHelper.getRemainingWaitMs(this, uid, "tg_ch"));
            obj.put("tgGrpRemainMs", CommunityJoinGateHelper.getRemainingWaitMs(this, uid, "tg_grp"));
            obj.put("whatsappChannelUrl", cfg.whatsappChannelUrl);
            obj.put("telegramChannelUrl", cfg.telegramChannelUrl);
            obj.put("telegramGroupUrl", cfg.telegramGroupUrl);

            String draft = CommunityJoinGateHelper.getOnboardingDraft(this, uid);
            if (draft != null && !draft.isEmpty()) {
                obj.put("savedDraft", new JSONObject(draft));
            }
        } catch (Exception ignored) {
        }
        return obj;
    }

    private void syncLatestStateToWebView() {
        if (!pageReady || webView == null || isFinishing()) return;
        String json = buildStateJson().toString();
        webView.evaluateJavascript("window.__lxHydrateState && window.__lxHydrateState(" + json + ");", null);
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
        public void saveDraft(String draftJson) {
            Models.User u = ApiClient.getCachedUser();
            if (u != null && u.id != null) {
                CommunityJoinGateHelper.saveOnboardingDraft(OnboardingActivity.this, u.id.trim(), draftJson);
            }
        }

        @Keep
        @JavascriptInterface
        public void onEnterCommunityStage(String answersJson) {
            runOnUiThread(() -> {
                Models.User u = ApiClient.getCachedUser();
                if (u != null && u.id != null) {
                    CommunityJoinGateHelper.markReachedCommunityStage(OnboardingActivity.this, u.id.trim(), true);
                }
                communityOnlyMode = true;
                try {
                    JSONObject parsed = (answersJson != null && !answersJson.trim().isEmpty())
                            ? new JSONObject(answersJson)
                            : new JSONObject();
                    commitAcademicProfileToServer(parsed, null);
                } catch (Exception ignored) {
                }
            });
        }

        /**
         * Step 1 on button click: records pending 5-second verification timer and IMMEDIATELY force-opens
         * the target native app (WhatsApp / Telegram) without ticking ✓ yet.
         */
        @Keep
        @JavascriptInterface
        public void openCommunityChannel(String channelKey, String url) {
            runOnUiThread(() -> {
                Models.User u = ApiClient.getCachedUser();
                if (u != null && u.id != null) {
                    String uid = u.id.trim();
                    boolean already = ("wa".equalsIgnoreCase(channelKey) && CommunityJoinGateHelper.isWaOpened(OnboardingActivity.this, uid))
                            || ("tg_ch".equalsIgnoreCase(channelKey) && CommunityJoinGateHelper.isTgChOpened(OnboardingActivity.this, uid))
                            || ("tg_grp".equalsIgnoreCase(channelKey) && CommunityJoinGateHelper.isTgGrpOpened(OnboardingActivity.this, uid));
                    if (!already) {
                        CommunityJoinGateHelper.markChannelPending(OnboardingActivity.this, uid, channelKey, System.currentTimeMillis());
                    }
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

        /**
         * Step 2 after full 5-second wait completes: persists verified ✓ state for this channel.
         */
        @Keep
        @JavascriptInterface
        public void confirmChannelAfterWait(String channelKey) {
            runOnUiThread(() -> {
                Models.User u = ApiClient.getCachedUser();
                if (u != null && u.id != null) {
                    CommunityJoinGateHelper.markChannelOpened(OnboardingActivity.this, u.id.trim(), channelKey);
                }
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
        public void submitOnboarding(String answersJson) {
            runOnUiThread(() -> {
                JSONObject parsed;
                try {
                    parsed = (answersJson != null && !answersJson.trim().isEmpty())
                            ? new JSONObject(answersJson)
                            : new JSONObject();
                } catch (Exception e) {
                    parsed = new JSONObject();
                }

                commitAcademicProfileToServer(parsed, () -> {
                    Models.User u = ApiClient.getCachedUser();
                    if (u != null) {
                        if (communityEnabled) {
                            CommunityJoinGateHelper.markCompletedForUser(OnboardingActivity.this, u);
                        } else if (u.id != null) {
                            CommunityJoinGateHelper.clearOnboardingDraft(OnboardingActivity.this, u.id.trim());
                        }
                    }
                    openMainAndFinish();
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
