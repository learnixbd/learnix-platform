package com.learnix.app.ui.auth;

import android.annotation.SuppressLint;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.graphics.Color;
import android.os.Bundle;
import android.os.CancellationSignal;
import android.view.Window;
import android.webkit.JavascriptInterface;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import androidx.activity.OnBackPressedCallback;
import androidx.annotation.Keep;
import androidx.annotation.NonNull;
import androidx.appcompat.app.AppCompatActivity;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import androidx.credentials.Credential;
import androidx.credentials.CredentialManager;
import androidx.credentials.CredentialManagerCallback;
import androidx.credentials.CustomCredential;
import androidx.credentials.GetCredentialRequest;
import androidx.credentials.GetCredentialResponse;
import androidx.credentials.exceptions.GetCredentialCancellationException;
import androidx.credentials.exceptions.GetCredentialException;

import com.google.android.libraries.identity.googleid.GetGoogleIdOption;
import com.google.android.libraries.identity.googleid.GetSignInWithGoogleOption;
import com.google.android.libraries.identity.googleid.GoogleIdTokenCredential;
import com.learnix.app.BuildConfig;
import com.learnix.app.LearnixNativeCore;
import com.learnix.app.R;
import com.learnix.app.core.ApiClient;
import com.learnix.app.core.DeviceCrypto;
import com.learnix.app.core.ForceUpdateManager;
import com.learnix.app.core.UiInsets;
import com.learnix.app.data.Models;
import com.learnix.app.ui.MainActivity;

import org.json.JSONObject;

import java.util.HashMap;
import java.util.Map;
import java.util.concurrent.Executors;

/**
 * Exact 1:1 Learnix App Log in / Sign up screen rendering `assets/auth_login.html`
 * (`Baloo Da 2` offline bundled font, purple wave decorations, Email + Password login/signup,
 * Forgot password device-verified reset, and 1-tap Google Credential Manager sign-in),
 * wired directly to Learnix's hardware-attested single-device backend authentication.
 */
public class AuthActivity extends AppCompatActivity {
    public static final String EXTRA_FORCE_GATE = "extra_force_gate";
    private static final String AUTH_UI_PREFS = "learnix_auth_ui_prefs";
    private static final String KEY_REMEMBERED_EMAIL = "remembered_email";

    private boolean isForceGate = false;
    private String googleClientId = null;
    private WebView wvAuthScreen;
    private boolean pageReady = false;
    private int pendingTopInsetCssPx = 0;
    private int pendingBotInsetCssPx = 0;

    @SuppressLint({"SetJavaScriptEnabled", "AddJavascriptInterface"})
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        setupLightAuthStatusBars();
        UiInsets.enableScreenProtection(this);
        LearnixNativeCore.verifyOrDie(this, BuildConfig.DEBUG);
        ForceUpdateManager.setCurrentActivity(this);

        if (ApiClient.isLoggedIn()) {
            openMainAndFinish();
            return;
        }

        isForceGate = getIntent().getBooleanExtra(EXTRA_FORCE_GATE, true);
        setContentView(R.layout.activity_auth);

        wvAuthScreen = findViewById(R.id.wvAuthScreen);
        wvAuthScreen.setBackgroundColor(Color.parseColor("#FCFBFF"));
        wvAuthScreen.setVerticalScrollBarEnabled(false);
        wvAuthScreen.setHorizontalScrollBarEnabled(false);

        WebSettings ws = wvAuthScreen.getSettings();
        ws.setJavaScriptEnabled(true);
        ws.setDomStorageEnabled(false);
        ws.setAllowFileAccess(true);
        ws.setAllowContentAccess(false);
        ws.setSupportZoom(false);
        ws.setBuiltInZoomControls(false);
        ws.setDisplayZoomControls(false);
        ws.setTextZoom(100);

        wvAuthScreen.addJavascriptInterface(new LearnixAuthBridge(), "LearnixAuthBridge");
        wvAuthScreen.setWebViewClient(new WebViewClient() {
            @Override
            public void onPageFinished(WebView view, String url) {
                pageReady = true;
                pushInsetsToWebView();
            }
        });

        ViewCompat.setOnApplyWindowInsetsListener(findViewById(R.id.authRoot), (v, windowInsets) -> {
            Insets sysBars = windowInsets.getInsets(
                    WindowInsetsCompat.Type.systemBars()
                            | WindowInsetsCompat.Type.displayCutout()
                            | WindowInsetsCompat.Type.ime()
            );
            float density = Math.max(1f, getResources().getDisplayMetrics().density);
            pendingTopInsetCssPx = Math.round(sysBars.top / density);
            pendingBotInsetCssPx = Math.round(sysBars.bottom / density);
            pushInsetsToWebView();
            return windowInsets;
        });

        googleClientId = resolveBundledWebClientId();
        fetchAuthConfig(null);

        wvAuthScreen.loadUrl("file:///android_asset/auth_login.html");

        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                if (wvAuthScreen != null && pageReady) {
                    wvAuthScreen.evaluateJavascript("window.__lxHandleBack && window.__lxHandleBack()", result -> {
                        if ("true".equalsIgnoreCase(result)) {
                            return;
                        }
                        if (isForceGate) {
                            finishAffinity();
                        } else {
                            finish();
                        }
                    });
                } else if (isForceGate) {
                    finishAffinity();
                } else {
                    finish();
                }
            }
        });
    }

    private void setupLightAuthStatusBars() {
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
        if (!pageReady || wvAuthScreen == null) return;
        String js = "window.__lxSetInsets && window.__lxSetInsets("
                + pendingTopInsetCssPx + "," + pendingBotInsetCssPx + ");";
        wvAuthScreen.evaluateJavascript(js, null);
    }

    private void notifyWebAuthResult(boolean ok, String message) {
        ApiClient.runMain(() -> {
            if (isFinishing() || isDestroyed() || wvAuthScreen == null) return;
            String quoted = JSONObject.quote(message != null ? message : "");
            String js = "window.__lxAuthResult && window.__lxAuthResult(" + (ok ? "true" : "false") + "," + quoted + ");";
            wvAuthScreen.evaluateJavascript(js, null);
        });
    }

    @Override
    protected void onResume() {
        super.onResume();
        ForceUpdateManager.setCurrentActivity(this);
        setupLightAuthStatusBars();
    }

    @Override
    protected void onDestroy() {
        if (wvAuthScreen != null) {
            wvAuthScreen.removeJavascriptInterface("LearnixAuthBridge");
            wvAuthScreen.destroy();
            wvAuthScreen = null;
        }
        super.onDestroy();
    }

    @Keep
    public final class LearnixAuthBridge {
        @Keep
        @JavascriptInterface
        public String getRememberedEmail() {
            SharedPreferences sp = getSharedPreferences(AUTH_UI_PREFS, Context.MODE_PRIVATE);
            return sp.getString(KEY_REMEMBERED_EMAIL, "");
        }

        @Keep
        @JavascriptInterface
        public void submitLogin(String email, String password, boolean rememberMe) {
            ApiClient.runMain(() -> {
                SharedPreferences sp = getSharedPreferences(AUTH_UI_PREFS, Context.MODE_PRIVATE);
                if (rememberMe && email != null) {
                    sp.edit().putString(KEY_REMEMBERED_EMAIL, email.trim()).apply();
                } else {
                    sp.edit().remove(KEY_REMEMBERED_EMAIL).apply();
                }
                performHardwareBoundEmailAuth("/auth/login", null, email, password);
            });
        }

        @Keep
        @JavascriptInterface
        public void submitRegister(String fullName, String email, String password) {
            ApiClient.runMain(() -> {
                if (email != null) {
                    getSharedPreferences(AUTH_UI_PREFS, Context.MODE_PRIVATE)
                            .edit()
                            .putString(KEY_REMEMBERED_EMAIL, email.trim())
                            .apply();
                }
                performHardwareBoundEmailAuth("/auth/register", fullName, email, password);
            });
        }

        @Keep
        @JavascriptInterface
        public void submitForgotPassword(String email, String newPassword) {
            ApiClient.runMain(() -> performHardwareBoundPasswordReset(email, newPassword));
        }

        @Keep
        @JavascriptInterface
        public void startGoogle() {
            ApiClient.runMain(AuthActivity.this::startGoogleSignIn);
        }
    }

    private void performHardwareBoundEmailAuth(
            final String endpoint,
            final String fullName,
            final String email,
            final String password
    ) {
        ApiClient.post("/auth/device-challenge", null, Models.DeviceChallengeResponse.class,
                new ApiClient.Callback<Models.DeviceChallengeResponse>() {
                    @Override
                    public void onSuccess(Models.DeviceChallengeResponse ch) {
                        ApiClient.runBackground(() -> {
                            try {
                                ApiClient.syncServerClock(ch.serverTimeMs);
                                Map<String, Object> proof = new HashMap<>();
                                proof.put("challengeId", ch.challengeId);
                                proof.put("publicKeySpkiB64", DeviceCrypto.getPublicKeySpkiB64());
                                proof.put("signatureB64", DeviceCrypto.signBindingChallenge(ch.challengeId, ch.challenge));

                                Map<String, Object> hwAttest = DeviceCrypto.buildHardwareIntegrityAttestation(
                                        AuthActivity.this,
                                        ch.challengeId,
                                        ch.challenge,
                                        "AUTH_LOGIN",
                                        false,
                                        ch.cloudProjectNumber
                                );

                                Map<String, Object> reqBody = new HashMap<>();
                                if (fullName != null && !fullName.trim().isEmpty()) {
                                    reqBody.put("fullName", fullName.trim());
                                }
                                reqBody.put("email", email != null ? email.trim() : "");
                                reqBody.put("password", password != null ? password : "");
                                reqBody.put("deviceName", DeviceCrypto.getDeviceLabel());
                                reqBody.put("deviceProof", proof);
                                reqBody.put("hardwareAttestation", hwAttest);

                                ApiClient.post(endpoint, reqBody, Models.AuthResponse.class,
                                        new ApiClient.Callback<Models.AuthResponse>() {
                                            @Override
                                            public void onSuccess(Models.AuthResponse resp) {
                                                if (resp != null && resp.user != null) {
                                                    ApiClient.saveSession(resp.user, resp.accessToken, resp.refreshToken);
                                                    setResult(RESULT_OK);
                                                    openMainAndFinish();
                                                } else {
                                                    notifyWebAuthResult(false, "Authentication returned an empty user profile.");
                                                }
                                            }

                                            @Override
                                            public void onError(String message, int statusCode) {
                                                notifyWebAuthResult(false, message != null ? message : "Authentication failed.");
                                            }
                                        });
                            } catch (Exception e) {
                                String errMsg = (e.getMessage() != null && !e.getMessage().isEmpty())
                                        ? e.getMessage()
                                        : "Hardware security verification failed on this device.";
                                notifyWebAuthResult(false, errMsg);
                            }
                        });
                    }

                    @Override
                    public void onError(String message, int statusCode) {
                        notifyWebAuthResult(false, message != null ? message : "Unable to connect to Learnix server.");
                    }
                });
    }

    private void performHardwareBoundPasswordReset(final String email, final String newPassword) {
        ApiClient.post("/auth/device-challenge", null, Models.DeviceChallengeResponse.class,
                new ApiClient.Callback<Models.DeviceChallengeResponse>() {
                    @Override
                    public void onSuccess(Models.DeviceChallengeResponse ch) {
                        ApiClient.runBackground(() -> {
                            try {
                                ApiClient.syncServerClock(ch.serverTimeMs);
                                Map<String, Object> proof = new HashMap<>();
                                proof.put("challengeId", ch.challengeId);
                                proof.put("publicKeySpkiB64", DeviceCrypto.getPublicKeySpkiB64());
                                proof.put("signatureB64", DeviceCrypto.signBindingChallenge(ch.challengeId, ch.challenge));

                                Map<String, Object> hwAttest = DeviceCrypto.buildHardwareIntegrityAttestation(
                                        AuthActivity.this,
                                        ch.challengeId,
                                        ch.challenge,
                                        "AUTH_LOGIN",
                                        false,
                                        ch.cloudProjectNumber
                                );

                                Map<String, Object> reqBody = new HashMap<>();
                                reqBody.put("email", email != null ? email.trim() : "");
                                reqBody.put("newPassword", newPassword != null ? newPassword : "");
                                reqBody.put("deviceProof", proof);
                                reqBody.put("hardwareAttestation", hwAttest);

                                ApiClient.post("/auth/forgot-password", reqBody, Models.MessageResponse.class,
                                        new ApiClient.Callback<Models.MessageResponse>() {
                                            @Override
                                            public void onSuccess(Models.MessageResponse resp) {
                                                String msg = (resp != null && resp.message != null)
                                                        ? resp.message
                                                        : "Password updated! You can now Log In.";
                                                notifyWebAuthResult(true, msg);
                                            }

                                            @Override
                                            public void onError(String message, int statusCode) {
                                                notifyWebAuthResult(false, message != null ? message : "Password reset could not complete.");
                                            }
                                        });
                            } catch (Exception e) {
                                notifyWebAuthResult(false, e.getMessage() != null ? e.getMessage() : "Hardware verification failed.");
                            }
                        });
                    }

                    @Override
                    public void onError(String message, int statusCode) {
                        notifyWebAuthResult(false, message != null ? message : "Unable to reach Learnix server.");
                    }
                });
    }

    private void openMainAndFinish() {
        Models.User user = ApiClient.getCachedUser();
        Class<?> target = (user != null && user.needsOnboarding())
                ? OnboardingActivity.class
                : MainActivity.class;
        Intent intent = new Intent(this, target);
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TASK);
        startActivity(intent);
        overridePendingTransition(android.R.anim.fade_in, android.R.anim.fade_out);
        finish();
    }

    private String resolveBundledWebClientId() {
        try {
            int resId = getResources().getIdentifier("default_web_client_id", "string", getPackageName());
            if (resId != 0) {
                String value = getString(resId);
                if (value != null && !value.trim().isEmpty()) {
                    return value.trim();
                }
            }
        } catch (Exception ignored) {
        }
        return null;
    }

    private void fetchAuthConfig(Runnable onReady) {
        ApiClient.get("/auth/config", Models.AuthConfigResponse.class, new ApiClient.Callback<Models.AuthConfigResponse>() {
            @Override
            public void onSuccess(Models.AuthConfigResponse data) {
                if (data != null && data.googleClientId != null && !data.googleClientId.trim().isEmpty()) {
                    googleClientId = data.googleClientId.trim();
                }
                if (onReady != null) {
                    onReady.run();
                }
            }

            @Override
            public void onError(String message, int statusCode) {
                if (onReady != null) {
                    onReady.run();
                }
            }
        });
    }

    private void startGoogleSignIn() {
        if (googleClientId == null || googleClientId.isEmpty()) {
            fetchAuthConfig(() -> {
                if (googleClientId == null || googleClientId.isEmpty()) {
                    notifyWebAuthResult(false, "Google Sign-In is temporarily unavailable. Please try again.");
                } else {
                    launchGoogleCredentialFlow(true);
                }
            });
            return;
        }
        launchGoogleCredentialFlow(true);
    }

    private void launchGoogleCredentialFlow(boolean useSignInButtonFlow) {
        try {
            CredentialManager cm = CredentialManager.create(this);
            GetCredentialRequest.Builder reqBuilder = new GetCredentialRequest.Builder();

            if (useSignInButtonFlow) {
                GetSignInWithGoogleOption signInOption = new GetSignInWithGoogleOption.Builder(googleClientId)
                        .build();
                reqBuilder.addCredentialOption(signInOption);
            } else {
                GetGoogleIdOption googleOption = new GetGoogleIdOption.Builder()
                        .setFilterByAuthorizedAccounts(false)
                        .setServerClientId(googleClientId)
                        .setAutoSelectEnabled(false)
                        .build();
                reqBuilder.addCredentialOption(googleOption);
            }

            cm.getCredentialAsync(
                    this,
                    reqBuilder.build(),
                    new CancellationSignal(),
                    Executors.newSingleThreadExecutor(),
                    new CredentialManagerCallback<GetCredentialResponse, GetCredentialException>() {
                        @Override
                        public void onResult(GetCredentialResponse result) {
                            Credential cred = result.getCredential();
                            if (cred instanceof CustomCredential
                                    && GoogleIdTokenCredential.TYPE_GOOGLE_ID_TOKEN_CREDENTIAL.equals(cred.getType())) {
                                GoogleIdTokenCredential gCred = GoogleIdTokenCredential.createFrom(cred.getData());
                                String idToken = gCred.getIdToken();
                                ApiClient.runMain(() -> completeGoogleBackendLogin(idToken));
                            } else {
                                notifyWebAuthResult(false, "Unsupported Google credential type.");
                            }
                        }

                        @Override
                        public void onError(@NonNull GetCredentialException e) {
                            ApiClient.runMain(() -> {
                                if (e instanceof GetCredentialCancellationException) {
                                    notifyWebAuthResult(false, "");
                                    return;
                                }
                                if (useSignInButtonFlow) {
                                    launchGoogleCredentialFlow(false);
                                    return;
                                }
                                notifyWebAuthResult(false, "Google Sign-In failed: " + e.getMessage());
                            });
                        }
                    }
            );
        } catch (Exception e) {
            if (useSignInButtonFlow) {
                launchGoogleCredentialFlow(false);
                return;
            }
            notifyWebAuthResult(false, "Google Sign-In failed: " + e.getMessage());
        }
    }

    private void completeGoogleBackendLogin(String idToken) {
        ApiClient.post("/auth/device-challenge", null, Models.DeviceChallengeResponse.class,
                new ApiClient.Callback<Models.DeviceChallengeResponse>() {
                    @Override
                    public void onSuccess(Models.DeviceChallengeResponse ch) {
                        ApiClient.runBackground(() -> {
                            try {
                                ApiClient.syncServerClock(ch.serverTimeMs);
                                Map<String, Object> proof = new HashMap<>();
                                proof.put("challengeId", ch.challengeId);
                                proof.put("publicKeySpkiB64", DeviceCrypto.getPublicKeySpkiB64());
                                proof.put("signatureB64", DeviceCrypto.signBindingChallenge(ch.challengeId, ch.challenge));

                                Map<String, Object> hwAttest = DeviceCrypto.buildHardwareIntegrityAttestation(
                                        AuthActivity.this,
                                        ch.challengeId,
                                        ch.challenge,
                                        "AUTH_LOGIN",
                                        false,
                                        ch.cloudProjectNumber
                                );

                                Map<String, Object> reqBody = new HashMap<>();
                                reqBody.put("idToken", idToken);
                                reqBody.put("deviceName", DeviceCrypto.getDeviceLabel());
                                reqBody.put("deviceProof", proof);
                                reqBody.put("hardwareAttestation", hwAttest);

                                ApiClient.post("/auth/google", reqBody, Models.AuthResponse.class, new ApiClient.Callback<Models.AuthResponse>() {
                                    @Override
                                    public void onSuccess(Models.AuthResponse resp) {
                                        if (resp != null && resp.user != null) {
                                            ApiClient.saveSession(resp.user, resp.accessToken, resp.refreshToken);
                                            setResult(RESULT_OK);
                                            openMainAndFinish();
                                        } else {
                                            notifyWebAuthResult(false, "Google Sign-In returned an empty user profile.");
                                        }
                                    }

                                    @Override
                                    public void onError(String message, int statusCode) {
                                        notifyWebAuthResult(false, message != null ? message : "Google Sign-In failed.");
                                    }
                                });
                            } catch (Exception e) {
                                String errMsg = e.getMessage() != null && !e.getMessage().isEmpty()
                                        ? e.getMessage()
                                        : "Hardware security verification failed on this device.";
                                notifyWebAuthResult(false, errMsg);
                            }
                        });
                    }

                    @Override
                    public void onError(String message, int statusCode) {
                        notifyWebAuthResult(false, message != null ? message : "Unable to connect to Learnix server.");
                    }
                });
    }
}
