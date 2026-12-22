package com.learnix.app.ui.auth;

import android.app.AlertDialog;
import android.content.Intent;
import android.graphics.Color;
import android.graphics.Paint;
import android.graphics.Typeface;
import android.os.Bundle;
import android.os.CancellationSignal;
import android.text.method.HideReturnsTransformationMethod;
import android.text.method.PasswordTransformationMethod;
import android.view.View;
import android.widget.Button;
import android.widget.EditText;
import android.widget.ImageButton;
import android.widget.ProgressBar;
import android.widget.TextView;

import androidx.activity.OnBackPressedCallback;
import androidx.annotation.NonNull;
import androidx.appcompat.app.AppCompatActivity;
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

import java.util.HashMap;
import java.util.Map;
import java.util.concurrent.Executors;

public class AuthActivity extends AppCompatActivity {
    public static final String EXTRA_FORCE_GATE = "extra_force_gate";

    private boolean isRegisterMode = false;
    private boolean isPasswordVisible = false;
    private boolean isBangla = true;
    private boolean isForceGate = false;
    private String googleClientId = null;

    private TextView tvLangBn;
    private TextView tvLangEn;
    private TextView tvAuthTitle;
    private TextView tvFullNameLabel;
    private TextView tvEmailLabel;
    private TextView tvPasswordLabel;
    private TextView tvOrWith;
    private TextView tvGoogleSignInLabel;
    private TextView tvSupportLink;
    private EditText etFullName;
    private EditText etEmail;
    private EditText etPassword;
    private ImageButton btnTogglePassword;
    private TextView tvAuthError;
    private Button btnSubmitAuth;
    private View btnGoogleSignIn;
    private ProgressBar authProgress;
    private TextView tvToggleMode;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        UiInsets.setupEdgeToEdge(this);
        UiInsets.enableScreenProtection(this);
        LearnixNativeCore.verifyOrDie(this, BuildConfig.DEBUG);
        ForceUpdateManager.setCurrentActivity(this);

        // If already signed in, proceed straight to MainActivity
        if (ApiClient.isLoggedIn()) {
            openMainAndFinish();
            return;
        }

        isForceGate = getIntent().getBooleanExtra(EXTRA_FORCE_GATE, true);

        setContentView(R.layout.activity_auth);
        UiInsets.applyAllSystemBarInsets(findViewById(R.id.authRoot));

        tvLangBn = findViewById(R.id.tvLangBn);
        tvLangEn = findViewById(R.id.tvLangEn);
        tvAuthTitle = findViewById(R.id.tvAuthTitle);
        tvFullNameLabel = findViewById(R.id.tvFullNameLabel);
        tvEmailLabel = findViewById(R.id.tvEmailLabel);
        tvPasswordLabel = findViewById(R.id.tvPasswordLabel);
        tvOrWith = findViewById(R.id.tvOrWith);
        tvGoogleSignInLabel = findViewById(R.id.tvGoogleSignInLabel);
        tvSupportLink = findViewById(R.id.tvSupportLink);
        etFullName = findViewById(R.id.etFullName);
        etEmail = findViewById(R.id.etEmail);
        etPassword = findViewById(R.id.etPassword);
        btnTogglePassword = findViewById(R.id.btnTogglePassword);
        tvAuthError = findViewById(R.id.tvAuthError);
        btnSubmitAuth = findViewById(R.id.btnSubmitAuth);
        btnGoogleSignIn = findViewById(R.id.btnGoogleSignIn);
        authProgress = findViewById(R.id.authProgress);
        tvToggleMode = findViewById(R.id.tvToggleMode);

        // Underlines matching reference design
        tvToggleMode.setPaintFlags(tvToggleMode.getPaintFlags() | Paint.UNDERLINE_TEXT_FLAG);
        tvSupportLink.setPaintFlags(tvSupportLink.getPaintFlags() | Paint.UNDERLINE_TEXT_FLAG);

        // Fallback to Firebase google-services.json default_web_client_id if bundled
        googleClientId = resolveBundledWebClientId();

        tvLangBn.setOnClickListener(v -> setLanguage(true));
        tvLangEn.setOnClickListener(v -> setLanguage(false));
        tvToggleMode.setOnClickListener(v -> toggleMode());
        btnTogglePassword.setOnClickListener(v -> togglePasswordVisibility());
        btnSubmitAuth.setOnClickListener(v -> submitEmailAuth());
        btnGoogleSignIn.setOnClickListener(v -> startGoogleSignIn());
        tvSupportLink.setOnClickListener(v -> showSupportDialog());

        // Prevent bypassing the mandatory login gate via hardware Back button
        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                if (isForceGate) {
                    finishAffinity();
                } else {
                    finish();
                }
            }
        });

        applyCopy();

        // Fetch Google Web Client ID dynamically from backend (zero hardcoded secrets)
        fetchAuthConfig(null);
    }

    private void setLanguage(boolean bangla) {
        if (isBangla == bangla) return;
        isBangla = bangla;
        applyCopy();
    }

    private void applyCopy() {
        if (isBangla) {
            tvLangBn.setBackgroundResource(R.drawable.bg_lang_toggle_active);
            tvLangBn.setTextColor(Color.parseColor("#111827"));
            tvLangBn.setTypeface(null, Typeface.BOLD);
            tvLangEn.setBackground(null);
            tvLangEn.setTextColor(Color.parseColor("#6B7280"));
            tvLangEn.setTypeface(null, Typeface.NORMAL);

            tvAuthTitle.setText("লগইন/রেজিস্টার");
            tvFullNameLabel.setText("পূর্ণ নাম");
            etFullName.setHint("তোমার নাম লেখো");
            tvEmailLabel.setText("ইমেইল");
            etEmail.setHint("you@example.com");
            tvPasswordLabel.setText("পাসওয়ার্ড");
            btnSubmitAuth.setText(isRegisterMode ? "রেজিস্টার করো" : "এগিয়ে যাও");
            tvOrWith.setText("Login / Registration with");
            tvGoogleSignInLabel.setText("Google");
            tvToggleMode.setText(isRegisterMode
                    ? "ইতিমধ্যেই অ্যাকাউন্ট আছে? লগইন করো"
                    : "নতুন অ্যাকাউন্ট তৈরি করো");
            tvSupportLink.setText("সাহায্য দরকার? সাপোর্টে জানাও");
        } else {
            tvLangEn.setBackgroundResource(R.drawable.bg_lang_toggle_active);
            tvLangEn.setTextColor(Color.parseColor("#111827"));
            tvLangEn.setTypeface(null, Typeface.BOLD);
            tvLangBn.setBackground(null);
            tvLangBn.setTextColor(Color.parseColor("#6B7280"));
            tvLangBn.setTypeface(null, Typeface.NORMAL);

            tvAuthTitle.setText("Login / Register");
            tvFullNameLabel.setText("Full Name");
            etFullName.setHint("Enter your full name");
            tvEmailLabel.setText("Email");
            etEmail.setHint("you@example.com");
            tvPasswordLabel.setText("Password");
            btnSubmitAuth.setText(isRegisterMode ? "Create Account" : "Continue");
            tvOrWith.setText("Login / Registration with");
            tvGoogleSignInLabel.setText("Google");
            tvToggleMode.setText(isRegisterMode
                    ? "Already have an account? Sign in"
                    : "Create a new account");
            tvSupportLink.setText("Need help? Contact support");
        }

        int regVis = isRegisterMode ? View.VISIBLE : View.GONE;
        tvFullNameLabel.setVisibility(regVis);
        etFullName.setVisibility(regVis);
    }

    private void showSupportDialog() {
        new AlertDialog.Builder(this)
                .setTitle(isBangla ? "সাপোর্ট" : "Support")
                .setMessage(isBangla
                        ? "Learnix হেল্প ডেস্ক\nইমেইল: support@learnix.app\nসময়: প্রতিদিন সকাল ৯টা - রাত ১০টা"
                        : "Learnix Help Desk\nEmail: support@learnix.app\nHours: Daily 9:00 AM - 10:00 PM")
                .setPositiveButton(isBangla ? "ঠিক আছে" : "OK", null)
                .show();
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

    private void togglePasswordVisibility() {
        isPasswordVisible = !isPasswordVisible;
        int cursorPos = etPassword.getSelectionEnd();
        if (isPasswordVisible) {
            etPassword.setTransformationMethod(HideReturnsTransformationMethod.getInstance());
            btnTogglePassword.setImageResource(R.drawable.ic_eye_open);
            btnTogglePassword.setContentDescription("Hide password");
        } else {
            etPassword.setTransformationMethod(PasswordTransformationMethod.getInstance());
            btnTogglePassword.setImageResource(R.drawable.ic_eye_off);
            btnTogglePassword.setContentDescription("Show password");
        }
        if (cursorPos >= 0 && cursorPos <= etPassword.getText().length()) {
            etPassword.setSelection(cursorPos);
        } else {
            etPassword.setSelection(etPassword.getText().length());
        }
    }

    private void toggleMode() {
        isRegisterMode = !isRegisterMode;
        tvAuthError.setVisibility(View.GONE);
        applyCopy();
    }

    private void setLoading(boolean loading) {
        authProgress.setVisibility(loading ? View.VISIBLE : View.GONE);
        btnSubmitAuth.setEnabled(!loading);
        btnSubmitAuth.setAlpha(loading ? 0.65f : 1.0f);
        btnGoogleSignIn.setEnabled(!loading);
        btnGoogleSignIn.setAlpha(loading ? 0.65f : 1.0f);
    }

    private void showError(String msg) {
        tvAuthError.setText(msg);
        tvAuthError.setVisibility(View.VISIBLE);
    }

    private void submitEmailAuth() {
        String email = etEmail.getText().toString().trim();
        String password = etPassword.getText().toString();
        String fullName = etFullName.getText().toString().trim();

        if (email.isEmpty() || password.isEmpty()) {
            showError(isBangla
                    ? "ইমেইল এবং পাসওয়ার্ড দিন।"
                    : "Please enter your email and password.");
            return;
        }
        if (isRegisterMode && fullName.length() < 2) {
            showError(isBangla
                    ? "কমপক্ষে ২ অক্ষরের পূর্ণ নাম লিখুন।"
                    : "Please enter your full name (at least 2 characters).");
            return;
        }

        tvAuthError.setVisibility(View.GONE);
        setLoading(true);

        // Step 1: Request single-use cryptographic challenge from server
        ApiClient.post("/auth/device-challenge", null, Models.DeviceChallengeResponse.class,
                new ApiClient.Callback<Models.DeviceChallengeResponse>() {
                    @Override
                    public void onSuccess(Models.DeviceChallengeResponse ch) {
                        try {
                            ApiClient.syncServerClock(ch.serverTimeMs);
                            Map<String, Object> proof = new HashMap<>();
                            proof.put("challengeId", ch.challengeId);
                            proof.put("publicKeySpkiB64", DeviceCrypto.getPublicKeySpkiB64());
                            proof.put("signatureB64", DeviceCrypto.signBindingChallenge(ch.challengeId, ch.challenge));

                            Map<String, Object> payload = new HashMap<>();
                            payload.put("email", email);
                            payload.put("password", password);
                            payload.put("deviceName", DeviceCrypto.getDeviceLabel());
                            payload.put("deviceProof", proof);
                            if (isRegisterMode) {
                                payload.put("fullName", fullName);
                            }

                            String endpoint = isRegisterMode ? "/auth/register" : "/auth/login";
                            ApiClient.post(endpoint, payload, Models.AuthResponse.class, new ApiClient.Callback<Models.AuthResponse>() {
                                @Override
                                public void onSuccess(Models.AuthResponse resp) {
                                    setLoading(false);
                                    if (resp != null && resp.user != null) {
                                        ApiClient.saveSession(resp.user, resp.accessToken, resp.refreshToken);
                                        setResult(RESULT_OK);
                                        openMainAndFinish();
                                    } else {
                                        showError(isBangla ? "সার্ভার থেকে সঠিক তথ্য আসেনি।" : "Unexpected server response.");
                                    }
                                }

                                @Override
                                public void onError(String message, int statusCode) {
                                    setLoading(false);
                                    showError(message);
                                }
                            });
                        } catch (Exception e) {
                            setLoading(false);
                            showError(isBangla ? "লগইন সম্পন্ন করা যায়নি। আবার চেষ্টা করো।" : "Unable to sign in right now. Please try again.");
                        }
                    }

                    @Override
                    public void onError(String message, int statusCode) {
                        setLoading(false);
                        showError(message);
                    }
                });
    }

    private void startGoogleSignIn() {
        tvAuthError.setVisibility(View.GONE);
        if (googleClientId == null || googleClientId.isEmpty()) {
            setLoading(true);
            fetchAuthConfig(() -> {
                if (googleClientId == null || googleClientId.isEmpty()) {
                    setLoading(false);
                    showError(isBangla
                            ? "Google সাইন-ইন সাময়িকভাবে বন্ধ আছে। ইমেইল দিয়ে লগইন করো।"
                            : "Google Sign-In is temporarily unavailable. Please sign in with email and password.");
                } else {
                    launchGoogleCredentialFlow(true);
                }
            });
            return;
        }
        setLoading(true);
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
                                ApiClient.runMain(() -> {
                                    setLoading(false);
                                    showError("Unsupported Google credential type.");
                                });
                            }
                        }

                        @Override
                        public void onError(@NonNull GetCredentialException e) {
                            ApiClient.runMain(() -> {
                                if (e instanceof GetCredentialCancellationException) {
                                    setLoading(false);
                                    return;
                                }
                                // Fallback to GetGoogleIdOption if button flow fails on older Play Services
                                if (useSignInButtonFlow) {
                                    launchGoogleCredentialFlow(false);
                                    return;
                                }
                                setLoading(false);
                                showError("Google Sign-In failed: " + e.getMessage());
                            });
                        }
                    }
            );
        } catch (Exception e) {
            if (useSignInButtonFlow) {
                launchGoogleCredentialFlow(false);
                return;
            }
            setLoading(false);
            showError("Google Sign-In failed: " + e.getMessage());
        }
    }

    private void completeGoogleBackendLogin(String idToken) {
        ApiClient.post("/auth/device-challenge", null, Models.DeviceChallengeResponse.class,
                new ApiClient.Callback<Models.DeviceChallengeResponse>() {
                    @Override
                    public void onSuccess(Models.DeviceChallengeResponse ch) {
                        try {
                            ApiClient.syncServerClock(ch.serverTimeMs);
                            Map<String, Object> proof = new HashMap<>();
                            proof.put("challengeId", ch.challengeId);
                            proof.put("publicKeySpkiB64", DeviceCrypto.getPublicKeySpkiB64());
                            proof.put("signatureB64", DeviceCrypto.signBindingChallenge(ch.challengeId, ch.challenge));

                            Map<String, Object> payload = new HashMap<>();
                            payload.put("idToken", idToken);
                            payload.put("deviceName", DeviceCrypto.getDeviceLabel());
                            payload.put("deviceProof", proof);

                            ApiClient.post("/auth/google", payload, Models.AuthResponse.class, new ApiClient.Callback<Models.AuthResponse>() {
                                @Override
                                public void onSuccess(Models.AuthResponse resp) {
                                    setLoading(false);
                                    if (resp != null && resp.user != null) {
                                        ApiClient.saveSession(resp.user, resp.accessToken, resp.refreshToken);
                                        setResult(RESULT_OK);
                                        openMainAndFinish();
                                    } else {
                                        showError(isBangla ? "Google লগইন সম্পন্ন হয়নি।" : "Google login returned empty user.");
                                    }
                                }

                                @Override
                                public void onError(String message, int statusCode) {
                                    setLoading(false);
                                    showError(message);
                                }
                            });
                        } catch (Exception e) {
                            setLoading(false);
                            showError(isBangla ? "Google সাইন-ইন সম্পন্ন করা যায়নি।" : "Unable to complete Google Sign-In. Please try again.");
                        }
                    }

                    @Override
                    public void onError(String message, int statusCode) {
                        setLoading(false);
                        showError(message);
                    }
                });
    }
}
