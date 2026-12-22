package com.learnix.app.ui.auth;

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

import java.util.HashMap;
import java.util.Map;
import java.util.concurrent.Executors;

public class AuthActivity extends AppCompatActivity {
    private boolean isRegisterMode = false;
    private boolean isPasswordVisible = false;
    private String googleClientId = null;

    private TextView tvAuthTitle;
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

        setContentView(R.layout.activity_auth);
        UiInsets.applyAllSystemBarInsets(findViewById(R.id.authRoot));

        ImageButton btnBack = findViewById(R.id.btnAuthBack);
        tvAuthTitle = findViewById(R.id.tvAuthTitle);
        etFullName = findViewById(R.id.etFullName);
        etEmail = findViewById(R.id.etEmail);
        etPassword = findViewById(R.id.etPassword);
        btnTogglePassword = findViewById(R.id.btnTogglePassword);
        tvAuthError = findViewById(R.id.tvAuthError);
        btnSubmitAuth = findViewById(R.id.btnSubmitAuth);
        btnGoogleSignIn = findViewById(R.id.btnGoogleSignIn);
        authProgress = findViewById(R.id.authProgress);
        tvToggleMode = findViewById(R.id.tvToggleMode);

        // Fallback to Firebase google-services.json default_web_client_id if bundled
        googleClientId = resolveBundledWebClientId();

        btnBack.setOnClickListener(v -> finish());
        tvToggleMode.setOnClickListener(v -> toggleMode());
        btnTogglePassword.setOnClickListener(v -> togglePasswordVisibility());
        btnSubmitAuth.setOnClickListener(v -> submitEmailAuth());
        btnGoogleSignIn.setOnClickListener(v -> startGoogleSignIn());

        // Fetch Google Web Client ID dynamically from backend (zero hardcoded secrets)
        fetchAuthConfig(null);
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
        if (isRegisterMode) {
            tvAuthTitle.setText("Create your Learnix account");
            etFullName.setVisibility(View.VISIBLE);
            btnSubmitAuth.setText("Create Account");
            tvToggleMode.setText("Already have an account? Sign in");
        } else {
            tvAuthTitle.setText("Welcome back to Learnix");
            etFullName.setVisibility(View.GONE);
            btnSubmitAuth.setText("Sign In");
            tvToggleMode.setText("New to Learnix? Create an account");
        }
    }

    private void setLoading(boolean loading) {
        authProgress.setVisibility(loading ? View.VISIBLE : View.GONE);
        btnSubmitAuth.setEnabled(!loading);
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
            showError("Please enter your email and password.");
            return;
        }
        if (isRegisterMode && fullName.length() < 2) {
            showError("Please enter your full name (at least 2 characters).");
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
                                        ApiClient.saveSession(resp.user, resp.accessToken);
                                        setResult(RESULT_OK);
                                        finish();
                                    } else {
                                        showError("Unexpected server response.");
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
                            showError("Unable to sign in right now. Please try again.");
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
                    showError("Google Sign-In is temporarily unavailable. Please sign in with email and password.");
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
                                        ApiClient.saveSession(resp.user, resp.accessToken);
                                        setResult(RESULT_OK);
                                        finish();
                                    } else {
                                        showError("Google login returned empty user.");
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
                            showError("Unable to complete Google Sign-In. Please try again.");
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
