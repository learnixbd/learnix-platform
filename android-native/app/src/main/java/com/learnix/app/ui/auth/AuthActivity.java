package com.learnix.app.ui.auth;

import android.os.Bundle;
import android.os.CancellationSignal;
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
import androidx.credentials.exceptions.GetCredentialException;

import com.google.android.libraries.identity.googleid.GetGoogleIdOption;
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
    private String googleClientId = null;

    private TextView tvAuthTitle;
    private EditText etFullName;
    private EditText etEmail;
    private EditText etPassword;
    private TextView tvAuthError;
    private Button btnSubmitAuth;
    private Button btnGoogleSignIn;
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
        tvAuthError = findViewById(R.id.tvAuthError);
        btnSubmitAuth = findViewById(R.id.btnSubmitAuth);
        btnGoogleSignIn = findViewById(R.id.btnGoogleSignIn);
        authProgress = findViewById(R.id.authProgress);
        tvToggleMode = findViewById(R.id.tvToggleMode);

        btnBack.setOnClickListener(v -> finish());
        tvToggleMode.setOnClickListener(v -> toggleMode());
        btnSubmitAuth.setOnClickListener(v -> submitEmailAuth());
        btnGoogleSignIn.setOnClickListener(v -> startGoogleSignIn());

        // Fetch Google Client ID dynamically from backend (zero hardcoded secrets)
        ApiClient.get("/auth/config", Models.AuthConfigResponse.class, new ApiClient.Callback<Models.AuthConfigResponse>() {
            @Override
            public void onSuccess(Models.AuthConfigResponse data) {
                if (data != null && data.googleEnabled && data.googleClientId != null && !data.googleClientId.isEmpty()) {
                    googleClientId = data.googleClientId;
                    btnGoogleSignIn.setVisibility(View.VISIBLE);
                } else {
                    btnGoogleSignIn.setVisibility(View.GONE);
                }
            }

            @Override
            public void onError(String message, int statusCode) {
                btnGoogleSignIn.setVisibility(View.GONE);
            }
        });
    }

    private void toggleMode() {
        isRegisterMode = !isRegisterMode;
        tvAuthError.setVisibility(View.GONE);
        if (isRegisterMode) {
            tvAuthTitle.setText("Create your Learnix account");
            etFullName.setVisibility(View.VISIBLE);
            btnSubmitAuth.setText("Create Account & Bind Device");
            tvToggleMode.setText("Already have an account? Sign in");
        } else {
            tvAuthTitle.setText("Welcome back to Learnix");
            etFullName.setVisibility(View.GONE);
            btnSubmitAuth.setText("Sign In Securely");
            tvToggleMode.setText("New to Learnix? Create an account");
        }
    }

    private void setLoading(boolean loading) {
        authProgress.setVisibility(loading ? View.VISIBLE : View.GONE);
        btnSubmitAuth.setEnabled(!loading);
        btnGoogleSignIn.setEnabled(!loading);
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
                            showError("Hardware key signing error: " + e.getMessage());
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
        if (googleClientId == null || googleClientId.isEmpty()) {
            showError("Google Sign-In is not configured on the server yet.");
            return;
        }
        tvAuthError.setVisibility(View.GONE);
        setLoading(true);

        try {
            CredentialManager cm = CredentialManager.create(this);
            GetGoogleIdOption googleOption = new GetGoogleIdOption.Builder()
                    .setFilterByAuthorizedAccounts(false)
                    .setServerClientId(googleClientId)
                    .setAutoSelectEnabled(false)
                    .build();

            GetCredentialRequest request = new GetCredentialRequest.Builder()
                    .addCredentialOption(googleOption)
                    .build();

            cm.getCredentialAsync(
                    this,
                    request,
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
                                setLoading(false);
                                showError("Google Sign-In cancelled or unavailable: " + e.getMessage());
                            });
                        }
                    }
            );
        } catch (Exception e) {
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
                            showError("Hardware signing error: " + e.getMessage());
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
