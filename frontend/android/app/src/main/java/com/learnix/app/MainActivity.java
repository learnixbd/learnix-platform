package com.learnix.app;

import android.app.AlertDialog;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.view.KeyEvent;
import android.view.View;
import android.view.WindowManager;
import android.widget.Button;

import com.getcapacitor.BridgeActivity;

import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

public class MainActivity extends BridgeActivity {
    private final ExecutorService updateExecutor = Executors.newSingleThreadExecutor();
    private AlertDialog forceUpdateDialog;
    private volatile boolean updateLocked = false;

    @Override
    public void onCreate(Bundle savedInstanceState) {
        // 1. Run native C++ liblearnix_core.so anti-tamper, signature pinning & anti-hook check FIRST
        LearnixNativeCore.nativeVerifyAndLock(getApplicationContext(), BuildConfig.DEBUG);

        registerPlugin(LearnixSecurityPlugin.class);
        super.onCreate(savedInstanceState);

        // 2. Block screenshots, screen recording, and recents thumbnail previews
        getWindow().setFlags(
            WindowManager.LayoutParams.FLAG_SECURE,
            WindowManager.LayoutParams.FLAG_SECURE
        );

        // 3. Enforce mandatory server-controlled APK update check
        checkMandatoryAppUpdate();
    }

    @Override
    public void onResume() {
        super.onResume();
        // Re-verify native integrity and re-check mandatory update on every resume
        LearnixNativeCore.nativeVerifyAndLock(getApplicationContext(), BuildConfig.DEBUG);
        checkMandatoryAppUpdate();
    }

    @Override
    public void onBackPressed() {
        if (updateLocked) {
            // Unclosable: block back navigation completely while update is required
            return;
        }
        super.onBackPressed();
    }

    private void checkMandatoryAppUpdate() {
        updateExecutor.execute(() -> {
            HttpURLConnection conn = null;
            try {
                String apiBase = LearnixNativeCore.nativeGetApiBaseUrl();
                URL url = new URL(apiBase + "/app/version");
                conn = (HttpURLConnection) url.openConnection();
                conn.setRequestMethod("GET");
                conn.setConnectTimeout(6000);
                conn.setReadTimeout(6000);
                conn.setRequestProperty("X-Learnix-Client", "android-native");
                conn.setRequestProperty("X-Learnix-App-Version", String.valueOf(BuildConfig.VERSION_CODE));

                if (conn.getResponseCode() != 200) return;

                BufferedReader reader = new BufferedReader(new InputStreamReader(conn.getInputStream()));
                StringBuilder sb = new StringBuilder();
                String line;
                while ((line = reader.readLine()) != null) {
                    sb.append(line);
                }
                reader.close();

                JSONObject root = new JSONObject(sb.toString());
                JSONObject release = root.optJSONObject("release");
                if (release == null) return;

                int latestCode = release.optInt("latestVersionCode", BuildConfig.VERSION_CODE);
                int minCode = release.optInt("minSupportedVersionCode", BuildConfig.VERSION_CODE);
                boolean forceUpdate = release.optBoolean("forceUpdate", true);
                String latestName = release.optString("latestVersionName", "New Version");
                String releaseNotes = release.optString(
                    "releaseNotes",
                    "A new mandatory security and feature update is available for Learnix."
                );
                String websiteUrl = release.optString(
                    "websiteDownloadUrl",
                    LearnixNativeCore.nativeGetUpdateWebsiteUrl()
                );

                boolean mustUpdate =
                    BuildConfig.VERSION_CODE < minCode ||
                    (forceUpdate && BuildConfig.VERSION_CODE < latestCode);

                if (mustUpdate) {
                    runOnUiThread(() -> showUnclosableUpdateDialog(latestName, releaseNotes, websiteUrl));
                }
            } catch (Exception ignored) {
                // Offline startup allowed only if not already locked; server middleware enforces 426 on next API call
            } finally {
                if (conn != null) conn.disconnect();
            }
        });
    }

    private void showUnclosableUpdateDialog(String latestName, String releaseNotes, String websiteUrl) {
        updateLocked = true;

        // Hide the underlying WebView so nobody can interact with the app behind the popup
        if (getBridge() != null && getBridge().getWebView() != null) {
            getBridge().getWebView().setVisibility(View.INVISIBLE);
        }

        if (forceUpdateDialog != null && forceUpdateDialog.isShowing()) {
            return;
        }

        AlertDialog.Builder builder = new AlertDialog.Builder(this);
        builder.setTitle("Mandatory Update Required (v" + latestName + ")");
        builder.setMessage(
            "Your Learnix app (v" + BuildConfig.VERSION_NAME + ") is outdated.\n\n" +
            releaseNotes + "\n\n" +
            "Tap \"Update Now\" to open the official Learnix website and download the latest APK."
        );
        builder.setCancelable(false);
        builder.setPositiveButton("Update Now", null);

        forceUpdateDialog = builder.create();
        forceUpdateDialog.setCancelable(false);
        forceUpdateDialog.setCanceledOnTouchOutside(false);

        // Swallow Back, Search, and Escape hardware keys so the popup can NEVER be dismissed
        forceUpdateDialog.setOnKeyListener((dialog, keyCode, event) ->
            keyCode == KeyEvent.KEYCODE_BACK ||
            keyCode == KeyEvent.KEYCODE_SEARCH ||
            keyCode == KeyEvent.KEYCODE_ESCAPE
        );

        forceUpdateDialog.show();

        // Override button click AFTER show() so clicking Update Now opens the website WITHOUT dismissing the popup
        Button updateBtn = forceUpdateDialog.getButton(AlertDialog.BUTTON_POSITIVE);
        if (updateBtn != null) {
            updateBtn.setOnClickListener(v -> {
                try {
                    String target = (websiteUrl != null && !websiteUrl.isEmpty())
                        ? websiteUrl
                        : LearnixNativeCore.nativeGetUpdateWebsiteUrl();
                    Intent intent = new Intent(Intent.ACTION_VIEW, Uri.parse(target));
                    intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    startActivity(intent);
                } catch (Exception ignored) {
                    // Fallback handled silently
                }
            });
        }
    }
}
