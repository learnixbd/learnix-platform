package com.learnix.app.ui.exams;

import android.annotation.SuppressLint;
import android.content.Context;
import android.content.SharedPreferences;
import android.graphics.Color;
import android.os.Bundle;
import android.view.LayoutInflater;
import android.view.View;
import android.view.ViewGroup;
import android.webkit.JavascriptInterface;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import androidx.annotation.Keep;
import androidx.annotation.NonNull;
import androidx.annotation.Nullable;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.fragment.app.Fragment;

import com.google.gson.JsonArray;
import com.google.gson.JsonElement;
import com.google.gson.JsonObject;
import com.google.gson.JsonParser;
import com.learnix.app.R;
import com.learnix.app.core.ApiClient;
import com.learnix.app.core.ThemeManager;
import com.learnix.app.data.Models;
import com.learnix.app.ui.MainActivity;

import org.json.JSONObject;

/**
 * 1:1 Pixel-Exact Learnix Exam & Question Bank Hub (`assets/exams/index.html`)
 * from `Learnix_home_redesign[1].html`, wired directly to real backend Question Bank,
 * Chapter Study Reader, Custom Mock & Quick Practice attempts, OMR Sheet, and Trophy Leaderboard APIs.
 */
public class ExamsFragment extends Fragment {
    private static final String PREFS_QB_CACHE = "learnix_qb_hub_cache_v2";
    private static final String KEY_CACHED_QB_JSON = "cached_qb_json";

    private WebView wvExamsHub;
    private boolean pageReady = false;
    private boolean overlayBusy = false;
    private int pendingTopInsetCssPx = 36;
    private int pendingBotInsetCssPx = 0;

    @Nullable
    @Override
    public View onCreateView(@NonNull LayoutInflater inflater, @Nullable ViewGroup container, @Nullable Bundle savedInstanceState) {
        return inflater.inflate(R.layout.fragment_exams, container, false);
    }

    @SuppressLint({"SetJavaScriptEnabled", "AddJavascriptInterface"})
    @Override
    public void onViewCreated(@NonNull View view, @Nullable Bundle savedInstanceState) {
        super.onViewCreated(view, savedInstanceState);
        Context ctx = requireContext();
        boolean isDark = ThemeManager.isDarkMode(ctx);
        int bgColor = Color.parseColor(isDark ? "#0D0919" : "#F7F5FC");

        View root = view.findViewById(R.id.examsRootLayout);
        root.setBackgroundColor(bgColor);

        wvExamsHub = view.findViewById(R.id.wvExamsHub);
        wvExamsHub.setBackgroundColor(bgColor);
        wvExamsHub.setVerticalScrollBarEnabled(false);
        wvExamsHub.setHorizontalScrollBarEnabled(false);

        WebSettings ws = wvExamsHub.getSettings();
        ws.setJavaScriptEnabled(true);
        ws.setDomStorageEnabled(false);
        ws.setAllowFileAccess(true);
        ws.setAllowContentAccess(false);
        ws.setSupportZoom(false);
        ws.setBuiltInZoomControls(false);
        ws.setDisplayZoomControls(false);
        ws.setTextZoom(100);

        wvExamsHub.addJavascriptInterface(new LearnixExamsBridge(), "LearnixExamsBridge");
        wvExamsHub.setWebViewClient(new WebViewClient() {
            @Override
            public void onPageFinished(WebView webView, String url) {
                pageReady = true;
                syncThemeAndInsets();
                hydrateFromCacheIfAvailable();
                fetchLiveQuestionBank();
            }
        });

        ViewCompat.setOnApplyWindowInsetsListener(root, (v, windowInsets) -> {
            Insets sysBars = windowInsets.getInsets(
                    WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.displayCutout()
            );
            float density = Math.max(1f, getResources().getDisplayMetrics().density);
            pendingTopInsetCssPx = Math.max(24, Math.round(sysBars.top / density));
            pendingBotInsetCssPx = Math.max(0, Math.round(sysBars.bottom / density));
            syncThemeAndInsets();
            return windowInsets;
        });

        wvExamsHub.loadUrl("file:///android_asset/exams/index.html");
    }

    public boolean handleBackPressed() {
        if (!overlayBusy || !pageReady || wvExamsHub == null) {
            return false;
        }
        wvExamsHub.evaluateJavascript("window.__lxHandleBack && window.__lxHandleBack()", null);
        return true;
    }

    @Override
    public void onDestroyView() {
        if (getActivity() instanceof MainActivity) {
            ((MainActivity) getActivity()).setFloatingNavHidden(false);
        }
        overlayBusy = false;
        pageReady = false;
        if (wvExamsHub != null) {
            wvExamsHub.removeJavascriptInterface("LearnixExamsBridge");
            wvExamsHub.destroy();
            wvExamsHub = null;
        }
        super.onDestroyView();
    }

    private void syncThemeAndInsets() {
        if (!pageReady || wvExamsHub == null || !isAdded()) return;
        boolean isDark = ThemeManager.isDarkMode(requireContext());
        String js = "window.__lxSetTheme && window.__lxSetTheme(" + (isDark ? "'dark'" : "'light'") + ");"
                + "window.__lxSetInsets && window.__lxSetInsets(" + pendingTopInsetCssPx + "," + pendingBotInsetCssPx + ");";
        wvExamsHub.evaluateJavascript(js, null);
    }

    private String resolveUserAcademicBadge() {
        Models.User u = ApiClient.getCachedUser();
        if (u == null) return "";
        String batchOrClass = "";
        try {
            if (u.bio != null && u.bio.trim().startsWith("{")) {
                JsonObject bioObj = JsonParser.parseString(u.bio).getAsJsonObject();
                String batch = bioObj.has("batch") && !bioObj.get("batch").isJsonNull()
                        ? bioObj.get("batch").getAsString().trim() : "";
                String cls = bioObj.has("level") && !bioObj.get("level").isJsonNull()
                        ? bioObj.get("level").getAsString().trim() : "";
                String grp = bioObj.has("stream") && !bioObj.get("stream").isJsonNull()
                        ? bioObj.get("stream").getAsString().trim() : "";
                batchOrClass = !batch.isEmpty() ? batch : cls;
                if (!batchOrClass.isEmpty() && !grp.isEmpty()) {
                    return batchOrClass + " · " + translateGroupBn(grp);
                }
            }
        } catch (Exception ignored) {
        }
        return batchOrClass;
    }

    private String translateGroupBn(String raw) {
        String lower = raw.toLowerCase();
        if (lower.contains("science") || lower.contains("বিজ্ঞান")) return "বিজ্ঞান";
        if (lower.contains("human") || lower.contains("arts") || lower.contains("মানবিক")) return "মানবিক";
        if (lower.contains("comm") || lower.contains("business") || lower.contains("ব্যবসায়")) return "ব্যবসায় শিক্ষা";
        return raw;
    }

    private void hydrateFromCacheIfAvailable() {
        if (!isAdded()) return;
        SharedPreferences sp = requireContext().getSharedPreferences(PREFS_QB_CACHE, Context.MODE_PRIVATE);
        String cached = sp.getString(KEY_CACHED_QB_JSON, null);
        if (cached != null && !cached.isEmpty()) {
            pushQbJsonToWebView(cached);
        }
    }

    private void fetchLiveQuestionBank() {
        ApiClient.get("/exams/question-bank", JsonObject.class, new ApiClient.Callback<JsonObject>() {
            @Override
            public void onSuccess(JsonObject data) {
                if (!isAdded() || data == null) return;
                String badge = resolveUserAcademicBadge();
                if (!badge.isEmpty()) {
                    data.addProperty("userBadge", badge);
                }
                String jsonStr = data.toString();
                requireContext().getSharedPreferences(PREFS_QB_CACHE, Context.MODE_PRIVATE)
                        .edit()
                        .putString(KEY_CACHED_QB_JSON, jsonStr)
                        .apply();
                pushQbJsonToWebView(jsonStr);
            }

            @Override
            public void onError(String message, int statusCode) {
            }
        });
    }

    private void pushQbJsonToWebView(String rawJson) {
        if (!pageReady || wvExamsHub == null || !isAdded()) return;
        wvExamsHub.evaluateJavascript("window.__lxHydrateQb && window.__lxHydrateQb(" + rawJson + ");", null);
    }

    private void sendBridgeResult(String cbId, boolean ok, String jsonOrErrorLiteral) {
        ApiClient.runMain(() -> {
            if (!isAdded() || !pageReady || wvExamsHub == null) return;
            String safeId = JSONObject.quote(cbId != null ? cbId : "");
            String js = "window.__lxBridgeCallback && window.__lxBridgeCallback("
                    + safeId + "," + (ok ? "true" : "false") + "," + jsonOrErrorLiteral + ");";
            wvExamsHub.evaluateJavascript(js, null);
        });
    }

    @Keep
    public final class LearnixExamsBridge {
        @Keep
        @JavascriptInterface
        public void onBusyChanged(boolean busy) {
            ApiClient.runMain(() -> {
                overlayBusy = busy;
                if (getActivity() instanceof MainActivity) {
                    ((MainActivity) getActivity()).setFloatingNavHidden(busy);
                }
            });
        }

        @Keep
        @JavascriptInterface
        public void refreshQuestionBankSilently() {
            ApiClient.runMain(ExamsFragment.this::fetchLiveQuestionBank);
        }

        @Keep
        @JavascriptInterface
        public void fetchLeaderboard(String cbId, String payloadJson) {
            ApiClient.get("/exams/leaderboard", JsonObject.class, new ApiClient.Callback<JsonObject>() {
                @Override
                public void onSuccess(JsonObject data) {
                    sendBridgeResult(cbId, true, data != null ? data.toString() : "{}");
                }

                @Override
                public void onError(String message, int statusCode) {
                    sendBridgeResult(cbId, false, JSONObject.quote(message != null ? message : "Leaderboard error"));
                }
            });
        }

        @Keep
        @JavascriptInterface
        public void fetchStudyChapters(String cbId, String payloadJson) {
            JsonObject reqObj;
            try {
                reqObj = JsonParser.parseString(payloadJson).getAsJsonObject();
            } catch (Exception e) {
                sendBridgeResult(cbId, false, JSONObject.quote("Invalid request"));
                return;
            }
            ApiClient.post("/exams/study-chapters", reqObj, JsonObject.class, new ApiClient.Callback<JsonObject>() {
                @Override
                public void onSuccess(JsonObject data) {
                    sendBridgeResult(cbId, true, data != null ? data.toString() : "{}");
                }

                @Override
                public void onError(String message, int statusCode) {
                    sendBridgeResult(cbId, false, JSONObject.quote(message != null ? message : "Failed to load questions"));
                }
            });
        }

        @Keep
        @JavascriptInterface
        public void startCustomAttempt(String cbId, String payloadJson) {
            try {
                JsonObject raw = JsonParser.parseString(payloadJson).getAsJsonObject();
                JsonObject body = new JsonObject();
                body.addProperty("mode", raw.has("mode") ? raw.get("mode").getAsString() : "MOCK");
                body.addProperty("questionType", raw.has("questionType") ? raw.get("questionType").getAsString() : "MCQ");
                body.addProperty("questionCount", raw.has("questionCount") ? raw.get("questionCount").getAsInt() : 10);
                body.addProperty("durationMinutes", raw.has("durationMinutes") ? raw.get("durationMinutes").getAsInt() : 10);
                if (raw.has("negativeMarking")) {
                    body.addProperty("negativeMarking", raw.get("negativeMarking").getAsDouble());
                }

                JsonArray selections = new JsonArray();
                JsonObject sel = new JsonObject();
                sel.addProperty("subject", raw.has("subject") ? raw.get("subject").getAsString() : "Physics");
                JsonArray chArr = new JsonArray();
                if (raw.has("chapters") && raw.get("chapters").isJsonArray()) {
                    for (JsonElement el : raw.getAsJsonArray("chapters")) {
                        chArr.add(el);
                    }
                }
                sel.add("chapters", chArr);
                selections.add(sel);
                body.add("selections", selections);

                ApiClient.post("/exams/custom-attempt", body, JsonObject.class, new ApiClient.Callback<JsonObject>() {
                    @Override
                    public void onSuccess(JsonObject data) {
                        sendBridgeResult(cbId, true, data != null ? data.toString() : "{}");
                    }

                    @Override
                    public void onError(String message, int statusCode) {
                        sendBridgeResult(cbId, false, JSONObject.quote(message != null ? message : "Unable to build exam"));
                    }
                });
            } catch (Exception e) {
                sendBridgeResult(cbId, false, JSONObject.quote("Invalid exam request"));
            }
        }

        @Keep
        @JavascriptInterface
        public void startPublishedExam(String cbId, String payloadJson) {
            try {
                JsonObject raw = JsonParser.parseString(payloadJson).getAsJsonObject();
                String examId = raw.get("examId").getAsString();
                ApiClient.post("/exams/" + examId + "/start", null, JsonObject.class, new ApiClient.Callback<JsonObject>() {
                    @Override
                    public void onSuccess(JsonObject data) {
                        sendBridgeResult(cbId, true, data != null ? data.toString() : "{}");
                    }

                    @Override
                    public void onError(String message, int statusCode) {
                        sendBridgeResult(cbId, false, JSONObject.quote(message != null ? message : "Unable to start live exam"));
                    }
                });
            } catch (Exception e) {
                sendBridgeResult(cbId, false, JSONObject.quote("Invalid live exam"));
            }
        }

        @Keep
        @JavascriptInterface
        public void submitAttemptBulk(String cbId, String payloadJson) {
            try {
                JsonObject raw = JsonParser.parseString(payloadJson).getAsJsonObject();
                String attemptId = raw.get("attemptId").getAsString();
                JsonObject body = new JsonObject();
                body.add("answers", raw.has("answers") ? raw.getAsJsonArray("answers") : new JsonArray());

                ApiClient.post("/exams/attempts/" + attemptId + "/submit-bulk", body, JsonObject.class, new ApiClient.Callback<JsonObject>() {
                    @Override
                    public void onSuccess(JsonObject data) {
                        sendBridgeResult(cbId, true, data != null ? data.toString() : "{}");
                    }

                    @Override
                    public void onError(String message, int statusCode) {
                        sendBridgeResult(cbId, false, JSONObject.quote(message != null ? message : "Failed to submit exam"));
                    }
                });
            } catch (Exception e) {
                sendBridgeResult(cbId, false, JSONObject.quote("Invalid submission"));
            }
        }
    }
}
