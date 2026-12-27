package com.learnix.app.ui.auth;

import android.animation.ValueAnimator;
import android.app.AlertDialog;
import android.content.Intent;
import android.graphics.Color;
import android.graphics.Paint;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.os.Bundle;
import android.os.CancellationSignal;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.view.animation.LinearInterpolator;
import android.widget.FrameLayout;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.ProgressBar;
import android.widget.TextView;

import androidx.activity.OnBackPressedCallback;
import androidx.annotation.NonNull;
import androidx.appcompat.app.AppCompatActivity;
import androidx.cardview.widget.CardView;
import androidx.credentials.Credential;
import androidx.credentials.CredentialManager;
import androidx.credentials.CredentialManagerCallback;
import androidx.credentials.CustomCredential;
import androidx.credentials.GetCredentialRequest;
import androidx.credentials.GetCredentialResponse;
import androidx.credentials.exceptions.GetCredentialCancellationException;
import androidx.credentials.exceptions.GetCredentialException;

import com.bumptech.glide.Glide;
import com.bumptech.glide.load.engine.DiskCacheStrategy;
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

import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.Executors;

/**
 * Premium Google-Only Login Screen matching the Learnix Web /login showcase:
 * - Soft aurora ambient backdrop
 * - 3-rail angled course cover cinema showcase (no floating overlay logo)
 * - 1-tap Continue with Google authentication via Android Credential Manager
 */
public class AuthActivity extends AppCompatActivity {
    public static final String EXTRA_FORCE_GATE = "extra_force_gate";

    private static final int[][] PLACEHOLDER_GRADIENTS = new int[][]{
            {Color.parseColor("#1D4ED8"), Color.parseColor("#0F172A")},
            {Color.parseColor("#6D28D9"), Color.parseColor("#1E1B4B")},
            {Color.parseColor("#047857"), Color.parseColor("#064E3B")},
            {Color.parseColor("#B45309"), Color.parseColor("#451A03")},
            {Color.parseColor("#BE123C"), Color.parseColor("#4C0519")},
            {Color.parseColor("#0369A1"), Color.parseColor("#082F49")}
    };

    private boolean isBangla = false;
    private boolean isForceGate = false;
    private String googleClientId = null;

    private TextView tvLangBn, tvLangEn;
    private TextView tvAuthBadge, tvAuthTitle, tvAuthSubtitle, tvGoogleSignInLabel, tvSupportLink, tvAuthError;
    private View btnGoogleSignIn;
    private ProgressBar authProgress;
    private LinearLayout llCinemaRail1, llCinemaRail2, llCinemaRail3;
    private ValueAnimator railDriftAnimator;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        UiInsets.setupEdgeToEdge(this);
        UiInsets.enableScreenProtection(this);
        LearnixNativeCore.verifyOrDie(this, BuildConfig.DEBUG);
        ForceUpdateManager.setCurrentActivity(this);

        if (ApiClient.isLoggedIn()) {
            openMainAndFinish();
            return;
        }

        isForceGate = getIntent().getBooleanExtra(EXTRA_FORCE_GATE, true);

        setContentView(R.layout.activity_auth);
        UiInsets.applyAllSystemBarInsets(findViewById(R.id.authRoot));

        tvLangBn = findViewById(R.id.tvLangBn);
        tvLangEn = findViewById(R.id.tvLangEn);
        tvAuthBadge = findViewById(R.id.tvAuthBadge);
        tvAuthTitle = findViewById(R.id.tvAuthTitle);
        tvAuthSubtitle = findViewById(R.id.tvAuthSubtitle);
        tvGoogleSignInLabel = findViewById(R.id.tvGoogleSignInLabel);
        tvSupportLink = findViewById(R.id.tvSupportLink);
        tvAuthError = findViewById(R.id.tvAuthError);
        btnGoogleSignIn = findViewById(R.id.btnGoogleSignIn);
        authProgress = findViewById(R.id.authProgress);

        llCinemaRail1 = findViewById(R.id.llCinemaRail1);
        llCinemaRail2 = findViewById(R.id.llCinemaRail2);
        llCinemaRail3 = findViewById(R.id.llCinemaRail3);

        styleChrome();
        populateCinemaRails(null);
        startCinemaDrift();
        loadLiveCourseCovers();

        tvSupportLink.setPaintFlags(tvSupportLink.getPaintFlags() | Paint.UNDERLINE_TEXT_FLAG);

        googleClientId = resolveBundledWebClientId();

        tvLangBn.setOnClickListener(v -> setLanguage(true));
        tvLangEn.setOnClickListener(v -> setLanguage(false));
        btnGoogleSignIn.setOnClickListener(v -> startGoogleSignIn());
        tvSupportLink.setOnClickListener(v -> showSupportDialog());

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
        fetchAuthConfig(null);
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (railDriftAnimator != null && !railDriftAnimator.isRunning()) {
            railDriftAnimator.start();
        }
    }

    @Override
    protected void onPause() {
        super.onPause();
        if (railDriftAnimator != null) {
            railDriftAnimator.cancel();
        }
    }

    @Override
    protected void onDestroy() {
        if (railDriftAnimator != null) {
            railDriftAnimator.cancel();
            railDriftAnimator = null;
        }
        super.onDestroy();
    }

    private void styleChrome() {
        // Soft aurora ambient orbs
        GradientDrawable orbTop = new GradientDrawable();
        orbTop.setShape(GradientDrawable.OVAL);
        orbTop.setGradientType(GradientDrawable.RADIAL_GRADIENT);
        orbTop.setGradientRadius(dp(160));
        orbTop.setColors(new int[]{Color.parseColor("#664F46E5"), Color.TRANSPARENT});
        findViewById(R.id.vAuthAuroraTop).setBackground(orbTop);

        GradientDrawable orbBottom = new GradientDrawable();
        orbBottom.setShape(GradientDrawable.OVAL);
        orbBottom.setGradientType(GradientDrawable.RADIAL_GRADIENT);
        orbBottom.setGradientRadius(dp(170));
        orbBottom.setColors(new int[]{Color.parseColor("#550284C7"), Color.TRANSPARENT});
        findViewById(R.id.vAuthAuroraBottom).setBackground(orbBottom);

        // Language track
        GradientDrawable langTrack = new GradientDrawable();
        langTrack.setCornerRadius(dp(17));
        langTrack.setColor(Color.parseColor("#1E293B"));
        langTrack.setStroke(dp(1), Color.parseColor("#334155"));
        findViewById(R.id.llLangToggle).setBackground(langTrack);

        // Top & bottom cinema showcase edge fades
        findViewById(R.id.vCinemaTopFade).setBackground(new GradientDrawable(
                GradientDrawable.Orientation.TOP_BOTTOM,
                new int[]{Color.parseColor("#090D1D"), Color.TRANSPARENT}
        ));
        findViewById(R.id.vCinemaBottomFade).setBackground(new GradientDrawable(
                GradientDrawable.Orientation.BOTTOM_TOP,
                new int[]{Color.parseColor("#090D1D"), Color.TRANSPARENT}
        ));

        // Bottom frosted glass sign-in card
        GradientDrawable cardBg = new GradientDrawable();
        cardBg.setCornerRadius(dp(22));
        cardBg.setColor(Color.parseColor("#E611182C"));
        cardBg.setStroke(dp(1), Color.parseColor("#3394A3B8"));
        findViewById(R.id.llAuthActionCard).setBackground(cardBg);

        // Eyebrow badge
        GradientDrawable badgeBg = new GradientDrawable();
        badgeBg.setCornerRadius(dp(8));
        badgeBg.setColor(Color.parseColor("#263B82F6"));
        badgeBg.setStroke(dp(1), Color.parseColor("#4060A5FA"));
        tvAuthBadge.setBackground(badgeBg);

        // Crisp white Google Sign-In pill button
        GradientDrawable googleBg = new GradientDrawable();
        googleBg.setCornerRadius(dp(14));
        googleBg.setColor(Color.WHITE);
        btnGoogleSignIn.setBackground(googleBg);
    }

    private void populateCinemaRails(List<String> coverUrls) {
        buildSingleRail(llCinemaRail1, coverUrls, 0);
        buildSingleRail(llCinemaRail2, coverUrls, 2);
        buildSingleRail(llCinemaRail3, coverUrls, 4);
    }

    private void buildSingleRail(LinearLayout rail, List<String> urls, int offset) {
        if (rail == null) return;
        rail.removeAllViews();
        int cardW = dp(152);
        int cardH = dp(86);

        for (int i = 0; i < 6; i++) {
            CardView cv = new CardView(this);
            LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(cardW, cardH);
            if (i > 0) lp.setMarginStart(dp(10));
            cv.setLayoutParams(lp);
            cv.setRadius(dp(12));
            cv.setCardElevation(0f);
            cv.setCardBackgroundColor(Color.parseColor("#151F34"));

            int idx = offset + i;
            if (urls != null && !urls.isEmpty()) {
                String url = urls.get(idx % urls.size());
                ImageView iv = new ImageView(this);
                iv.setLayoutParams(new FrameLayout.LayoutParams(
                        ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
                iv.setScaleType(ImageView.ScaleType.CENTER_CROP);
                Glide.with(this)
                        .load(url)
                        .diskCacheStrategy(DiskCacheStrategy.ALL)
                        .centerCrop()
                        .into(iv);
                cv.addView(iv);
            } else {
                FrameLayout placeholder = new FrameLayout(this);
                placeholder.setLayoutParams(new FrameLayout.LayoutParams(
                        ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
                int[] pal = PLACEHOLDER_GRADIENTS[idx % PLACEHOLDER_GRADIENTS.length];
                GradientDrawable gd = new GradientDrawable(
                        GradientDrawable.Orientation.TL_BR, pal);
                placeholder.setBackground(gd);

                TextView label = new TextView(this);
                FrameLayout.LayoutParams tlp = new FrameLayout.LayoutParams(
                        ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT,
                        Gravity.BOTTOM | Gravity.START);
                tlp.setMargins(dp(10), 0, dp(10), dp(8));
                label.setLayoutParams(tlp);
                String[] tags = new String[]{"HSC 27 · Physics", "SSC 27 · Final Batch", "Admission · Engineering",
                        "HSC 28 · Math & ICT", "SSC 28 · Academic", "Medical · Masterclass"};
                label.setText(tags[idx % tags.length]);
                label.setTextColor(Color.parseColor("#E2E8F0"));
                label.setTextSize(10.5f);
                label.setTypeface(Typeface.DEFAULT_BOLD);
                placeholder.addView(label);
                cv.addView(placeholder);
            }
            rail.addView(cv);
        }
    }

    private void startCinemaDrift() {
        railDriftAnimator = ValueAnimator.ofFloat(0f, 1f);
        railDriftAnimator.setDuration(14000L);
        railDriftAnimator.setRepeatCount(ValueAnimator.INFINITE);
        railDriftAnimator.setRepeatMode(ValueAnimator.REVERSE);
        railDriftAnimator.setInterpolator(new LinearInterpolator());
        railDriftAnimator.addUpdateListener(anim -> {
            float t = (float) anim.getAnimatedValue();
            float shift = dp(56) * (t - 0.5f);
            if (llCinemaRail1 != null) llCinemaRail1.setTranslationX(-shift);
            if (llCinemaRail2 != null) llCinemaRail2.setTranslationX(shift);
            if (llCinemaRail3 != null) llCinemaRail3.setTranslationX(-shift * 0.8f);
        });
        railDriftAnimator.start();
    }

    private void loadLiveCourseCovers() {
        ApiClient.get("/courses/home", Models.HomeResponse.class, new ApiClient.Callback<Models.HomeResponse>() {
            @Override
            public void onSuccess(Models.HomeResponse data) {
                if (isFinishing() || isDestroyed() || data == null) return;
                List<String> urls = new ArrayList<>();
                Set<String> seen = new HashSet<>();
                collectCovers(data.recentlyAdded, urls, seen);
                collectCovers(data.popular, urls, seen);
                collectCovers(data.featured, urls, seen);
                collectCovers(data.premium, urls, seen);
                if (!urls.isEmpty()) {
                    populateCinemaRails(urls);
                }
            }

            @Override
            public void onError(String message, int statusCode) {
                // Keep clean gradient showcase tiles
            }
        });
    }

    private void collectCovers(List<Models.CourseCard> list, List<String> out, Set<String> seen) {
        if (list == null) return;
        for (Models.CourseCard c : list) {
            if (c == null) continue;
            String raw = (c.coverUrl != null && !c.coverUrl.isEmpty()) ? c.coverUrl : c.thumbnailUrl;
            if (raw != null && !raw.isEmpty()) {
                String full = ApiClient.resolveUrl(raw);
                if (seen.add(full)) {
                    out.add(full);
                }
            }
        }
    }

    private void setLanguage(boolean bangla) {
        if (isBangla == bangla) return;
        isBangla = bangla;
        applyCopy();
    }

    private void applyCopy() {
        GradientDrawable activePill = new GradientDrawable();
        activePill.setCornerRadius(dp(14));
        activePill.setColor(Color.WHITE);

        if (isBangla) {
            tvLangBn.setBackground(activePill);
            tvLangBn.setTextColor(Color.parseColor("#0F172A"));
            tvLangBn.setTypeface(null, Typeface.BOLD);
            tvLangEn.setBackground(null);
            tvLangEn.setTextColor(Color.parseColor("#CBD5E1"));
            tvLangEn.setTypeface(null, Typeface.NORMAL);

            tvAuthBadge.setText("LEARNIX প্রিমিয়াম লার্নিং");
            tvAuthTitle.setText("তোমার শেখার যাত্রা শুরু করো");
            tvAuthSubtitle.setText("ক্লাস ৬ থেকে অ্যাডমিশন — প্রিমিয়াম এইচডি ক্লাস, নোট ও মডেল টেস্ট আনলক করতে Google দিয়ে সাইন ইন করো।");
            tvGoogleSignInLabel.setText("Google দিয়ে এগিয়ে যাও");
            tvSupportLink.setText("সাহায্য দরকার? সাপোর্টে জানাও");
        } else {
            tvLangEn.setBackground(activePill);
            tvLangEn.setTextColor(Color.parseColor("#0F172A"));
            tvLangEn.setTypeface(null, Typeface.BOLD);
            tvLangBn.setBackground(null);
            tvLangBn.setTextColor(Color.parseColor("#CBD5E1"));
            tvLangBn.setTypeface(null, Typeface.NORMAL);

            tvAuthBadge.setText("LEARNIX STUDENT PORTAL");
            tvAuthTitle.setText("Your Next Binge is a Course");
            tvAuthSubtitle.setText("Sign in with Google to stream adaptive HD classes, save offline videos, and practice live MCQ exams.");
            tvGoogleSignInLabel.setText("Continue with Google");
            tvSupportLink.setText("Need help? Contact support");
        }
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

    private void setLoading(boolean loading) {
        authProgress.setVisibility(loading ? View.VISIBLE : View.GONE);
        btnGoogleSignIn.setEnabled(!loading);
        btnGoogleSignIn.setAlpha(loading ? 0.72f : 1.0f);
    }

    private void showError(String msg) {
        tvAuthError.setText(msg);
        tvAuthError.setVisibility(View.VISIBLE);
    }

    private void startGoogleSignIn() {
        tvAuthError.setVisibility(View.GONE);
        if (googleClientId == null || googleClientId.isEmpty()) {
            setLoading(true);
            fetchAuthConfig(() -> {
                if (googleClientId == null || googleClientId.isEmpty()) {
                    setLoading(false);
                    showError(isBangla
                            ? "Google সাইন-ইন সাময়িকভাবে পাওয়া যাচ্ছে না। কিছুক্ষণ পর আবার চেষ্টা করো।"
                            : "Google Sign-In is temporarily unavailable. Please try again in a moment.");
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
                                        false
                                );

                                Map<String, Object> payload = new HashMap<>();
                                payload.put("idToken", idToken);
                                payload.put("deviceName", DeviceCrypto.getDeviceLabel());
                                payload.put("deviceProof", proof);
                                payload.put("hardwareAttestation", hwAttest);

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
                                ApiClient.runMain(() -> {
                                    setLoading(false);
                                    String errMsg = e.getMessage() != null && !e.getMessage().isEmpty()
                                            ? e.getMessage()
                                            : (isBangla ? "ডিভাইস হার্ডওয়্যার যাচাই ব্যর্থ হয়েছে।" : "Hardware security verification failed on this device.");
                                    showError(errMsg);
                                });
                            }
                        });
                    }

                    @Override
                    public void onError(String message, int statusCode) {
                        setLoading(false);
                        showError(message);
                    }
                });
    }

    private int dp(float value) {
        return Math.round(value * getResources().getDisplayMetrics().density);
    }
}
