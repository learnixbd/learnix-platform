package com.learnix.app.ui.auth;

import android.animation.ValueAnimator;
import android.annotation.SuppressLint;
import android.content.Intent;
import android.content.res.ColorStateList;
import android.graphics.Color;
import android.graphics.Paint;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.os.Bundle;
import android.os.CancellationSignal;
import android.view.Gravity;
import android.view.MotionEvent;
import android.view.View;
import android.view.ViewGroup;
import android.view.animation.DecelerateInterpolator;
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
 * 1:1 Native Mirror of Learnix Web `/login` & `/signup` (`frontend/src/pages/AuthPage.tsx`):
 * - Deep violet-obsidian radial aurora backdrop (#130F26 -> #0B0C16 -> #080811)
 * - Top-left Learnix brand logo + wordmark (no extra header clutter)
 * - Smooth infinite-looping angled (-6 deg) 16:9 course cover rails blended seamlessly into backdrop
 * - Clean borderless left-aligned auth panel ("Welcome back" / "Create your account", 8dp white
 *   "Continue with Google" button with forward arrow, and "New to Learnix? Sign up" switch)
 */
public class AuthActivity extends AppCompatActivity {
    public static final String EXTRA_FORCE_GATE = "extra_force_gate";

    private static final class FallbackTile {
        final String badge;
        final String title;
        final String subtitle;
        final int[] gradientColors;
        final int accentColor;

        FallbackTile(String badge, String title, String subtitle, String c1, String c2, String c3, String accent) {
            this.badge = badge;
            this.title = title;
            this.subtitle = subtitle;
            this.gradientColors = new int[]{Color.parseColor(c1), Color.parseColor(c2), Color.parseColor(c3)};
            this.accentColor = Color.parseColor(accent);
        }
    }

    // Exact 1:1 match with FALLBACK_SHOWCASE_TILES in frontend/src/pages/AuthPage.tsx
    private static final FallbackTile[] FALLBACK_SHOWCASE_TILES = new FallbackTile[]{
            new FallbackTile("SSC & HSC", "FINAL REVISION BATCH", "Complete Board Mastery",
                    "#1F1147", "#431887", "#110926", "#C084FC"),
            new FallbackTile("ADMISSION", "ENGINEERING & VARSITY", "Concept to Question Bank",
                    "#0C2340", "#134B7A", "#071426", "#38BDF8"),
            new FallbackTile("SCIENCE", "ACADEMIC FULL TRACK", "Physics · Chemistry · Math",
                    "#112924", "#155E54", "#081715", "#2DD4BF"),
            new FallbackTile("MEDICAL", "PRE-MEDICAL INTENSIVE", "Biology & GK Precision",
                    "#34112B", "#6B1D4F", "#170713", "#F472B6"),
            new FallbackTile("FOUNDATION", "SMART EXAM PRACTICE", "Live MCQ & Analytics",
                    "#1B1D3A", "#312E81", "#0D0F22", "#818CF8"),
            new FallbackTile("PREMIUM", "CRASH COURSE SERIES", "Structured HD Lectures",
                    "#271739", "#581C87", "#12091D", "#E879F9")
    };

    private boolean isSignupMode = false;
    private boolean isForceGate = false;
    private boolean isBusy = false;
    private String googleClientId = null;

    private View llAuthPanel;
    private TextView tvAuthTitle;
    private TextView tvAuthSubtitle;
    private TextView tvGoogleSignInLabel;
    private TextView tvAuthError;
    private TextView tvAuthSwitchPrompt;
    private TextView tvAuthSwitchAction;
    private View btnGoogleSignIn;
    private View llAuthSwitchRow;
    private ImageView ivGoogleForwardArrow;
    private ProgressBar authProgress;
    private LinearLayout llCinemaRail1;
    private LinearLayout llCinemaRail2;

    private ValueAnimator rail1LoopAnimator;
    private ValueAnimator rail2LoopAnimator;
    private ValueAnimator auroraFloatAnimator;
    private int currentRailLoopSpanPx = 0;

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

        llAuthPanel = findViewById(R.id.llAuthPanel);
        tvAuthTitle = findViewById(R.id.tvAuthTitle);
        tvAuthSubtitle = findViewById(R.id.tvAuthSubtitle);
        tvGoogleSignInLabel = findViewById(R.id.tvGoogleSignInLabel);
        tvAuthError = findViewById(R.id.tvAuthError);
        tvAuthSwitchPrompt = findViewById(R.id.tvAuthSwitchPrompt);
        tvAuthSwitchAction = findViewById(R.id.tvAuthSwitchAction);
        btnGoogleSignIn = findViewById(R.id.btnGoogleSignIn);
        llAuthSwitchRow = findViewById(R.id.llAuthSwitchRow);
        ivGoogleForwardArrow = findViewById(R.id.ivGoogleForwardArrow);
        authProgress = findViewById(R.id.authProgress);

        llCinemaRail1 = findViewById(R.id.llCinemaRail1);
        llCinemaRail2 = findViewById(R.id.llCinemaRail2);

        tvAuthSwitchAction.setPaintFlags(tvAuthSwitchAction.getPaintFlags() | Paint.UNDERLINE_TEXT_FLAG);
        authProgress.setIndeterminateTintList(ColorStateList.valueOf(Color.parseColor("#0F0F0F")));

        styleBackdropAndControls();
        populateCinemaRails(null);
        startAuroraFloat();
        loadLiveCourseCovers();

        googleClientId = resolveBundledWebClientId();

        attachButtonPressMotion(btnGoogleSignIn);
        btnGoogleSignIn.setOnClickListener(v -> startGoogleSignIn());
        llAuthSwitchRow.setOnClickListener(v -> toggleAuthModeAnimated());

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

        applyModeCopy();
        fetchAuthConfig(null);
    }

    @Override
    protected void onResume() {
        super.onResume();
        ForceUpdateManager.setCurrentActivity(this);
        if (rail1LoopAnimator != null && !rail1LoopAnimator.isRunning()) {
            rail1LoopAnimator.start();
        }
        if (rail2LoopAnimator != null && !rail2LoopAnimator.isRunning()) {
            rail2LoopAnimator.start();
        }
        if (auroraFloatAnimator != null && !auroraFloatAnimator.isRunning()) {
            auroraFloatAnimator.start();
        }
    }

    @Override
    protected void onPause() {
        super.onPause();
        if (rail1LoopAnimator != null) rail1LoopAnimator.cancel();
        if (rail2LoopAnimator != null) rail2LoopAnimator.cancel();
        if (auroraFloatAnimator != null) auroraFloatAnimator.cancel();
    }

    @Override
    protected void onDestroy() {
        stopRailAnimators();
        if (auroraFloatAnimator != null) {
            auroraFloatAnimator.cancel();
            auroraFloatAnimator = null;
        }
        super.onDestroy();
    }

    private void styleBackdropAndControls() {
        // 1:1 with .lx-login-screen.lx-login-screen--feed: #130f26 -> #0b0c16 -> #080811
        GradientDrawable backdrop = new GradientDrawable(
                GradientDrawable.Orientation.TL_BR,
                new int[]{
                        Color.parseColor("#130F26"),
                        Color.parseColor("#0B0C16"),
                        Color.parseColor("#080811")
                }
        );
        findViewById(R.id.vAuthBackdropGradient).setBackground(backdrop);

        // .lx-auth-ambient__aurora--one (violet-indigo top-left glow)
        GradientDrawable auroraOne = new GradientDrawable();
        auroraOne.setShape(GradientDrawable.OVAL);
        auroraOne.setGradientType(GradientDrawable.RADIAL_GRADIENT);
        auroraOne.setGradientRadius(dp(170));
        auroraOne.setColors(new int[]{
                Color.parseColor("#3D7C3AED"),
                Color.parseColor("#144F46E5"),
                Color.TRANSPARENT
        });
        findViewById(R.id.vAuthAuroraOne).setBackground(auroraOne);

        // .lx-auth-ambient__aurora--two (purple-sky top-right glow)
        GradientDrawable auroraTwo = new GradientDrawable();
        auroraTwo.setShape(GradientDrawable.OVAL);
        auroraTwo.setGradientType(GradientDrawable.RADIAL_GRADIENT);
        auroraTwo.setGradientRadius(dp(180));
        auroraTwo.setColors(new int[]{
                Color.parseColor("#428B5CF6"),
                Color.parseColor("#1C38BDF8"),
                Color.TRANSPARENT
        });
        findViewById(R.id.vAuthAuroraTwo).setBackground(auroraTwo);

        // .lx-auth-ambient__aurora--three (indigo-fuchsia lower ambient glow)
        GradientDrawable auroraThree = new GradientDrawable();
        auroraThree.setShape(GradientDrawable.OVAL);
        auroraThree.setGradientType(GradientDrawable.RADIAL_GRADIENT);
        auroraThree.setGradientRadius(dp(150));
        auroraThree.setColors(new int[]{
                Color.parseColor("#296366F1"),
                Color.parseColor("#12D946EF"),
                Color.TRANSPARENT
        });
        findViewById(R.id.vAuthAuroraThree).setBackground(auroraThree);

        // Seamless vertical stage fades matching Web mobile mask-image: linear-gradient(180deg, transparent 0%, #000 18%, #000 80%, transparent 100%)
        findViewById(R.id.vCinemaTopFade).setBackground(new GradientDrawable(
                GradientDrawable.Orientation.TOP_BOTTOM,
                new int[]{
                        Color.parseColor("#100D1F"),
                        Color.parseColor("#99100D1F"),
                        Color.TRANSPARENT
                }
        ));
        findViewById(R.id.vCinemaBottomFade).setBackground(new GradientDrawable(
                GradientDrawable.Orientation.BOTTOM_TOP,
                new int[]{
                        Color.parseColor("#090913"),
                        Color.parseColor("#B3090913"),
                        Color.TRANSPARENT
                }
        ));

        // 1:1 with .lx-login-google-button: pure #FFFFFF with --shape-medium: 8px corner radius
        applyGoogleButtonBackground(false);
    }

    private void applyGoogleButtonBackground(boolean pressed) {
        GradientDrawable googleBg = new GradientDrawable();
        googleBg.setCornerRadius(dp(8));
        googleBg.setColor(pressed ? Color.parseColor("#F2F2F2") : Color.WHITE);
        btnGoogleSignIn.setBackground(googleBg);
    }

    @SuppressLint("ClickableViewAccessibility")
    private void attachButtonPressMotion(View button) {
        button.setOnTouchListener((v, event) -> {
            if (!v.isEnabled()) return false;
            int action = event.getActionMasked();
            if (action == MotionEvent.ACTION_DOWN) {
                applyGoogleButtonBackground(true);
                v.animate().scaleX(0.965f).scaleY(0.965f).setDuration(110L).start();
            } else if (action == MotionEvent.ACTION_UP || action == MotionEvent.ACTION_CANCEL) {
                applyGoogleButtonBackground(false);
                v.animate().scaleX(1f).scaleY(1f).setDuration(180L).start();
            }
            return false;
        });
    }

    private void toggleAuthModeAnimated() {
        if (isBusy) return;
        llAuthPanel.animate()
                .alpha(0f)
                .translationY(-dp(8))
                .setDuration(140L)
                .withEndAction(() -> {
                    isSignupMode = !isSignupMode;
                    tvAuthError.setVisibility(View.GONE);
                    applyModeCopy();
                    llAuthPanel.setTranslationY(dp(10));
                    llAuthPanel.animate()
                            .alpha(1f)
                            .translationY(0f)
                            .setInterpolator(new DecelerateInterpolator())
                            .setDuration(230L)
                            .start();
                })
                .start();
    }

    private void applyModeCopy() {
        if (isSignupMode) {
            tvAuthTitle.setText("Create your account");
            tvAuthSubtitle.setText("Your Google account is all you need. There is no password to make up.");
            tvAuthSwitchPrompt.setText("Already have an account? ");
            tvAuthSwitchAction.setText("Sign in");
        } else {
            tvAuthTitle.setText("Welcome back");
            tvAuthSubtitle.setText("Sign in with the Google account you signed up with.");
            tvAuthSwitchPrompt.setText("New to Learnix? ");
            tvAuthSwitchAction.setText("Sign up");
        }
        tvGoogleSignInLabel.setText(isBusy ? "Connecting Google..." : "Continue with Google");
    }

    private void populateCinemaRails(List<String> coverUrls) {
        int baseCount = (coverUrls != null && !coverUrls.isEmpty())
                ? Math.max(6, Math.min(coverUrls.size(), 10))
                : FALLBACK_SHOWCASE_TILES.length;

        int cardW = dp(180);
        int cardH = dp(101);
        int gap = dp(10);

        buildLoopedRail(llCinemaRail1, coverUrls, baseCount, 0, cardW, cardH, gap);
        buildLoopedRail(llCinemaRail2, coverUrls, baseCount, 2, cardW, cardH, gap);

        currentRailLoopSpanPx = baseCount * (cardW + gap);
        startInfiniteRailLoops(currentRailLoopSpanPx);
    }

    private void buildLoopedRail(
            LinearLayout rail,
            List<String> urls,
            int baseCount,
            int offset,
            int cardW,
            int cardH,
            int gap
    ) {
        if (rail == null) return;
        rail.removeAllViews();

        // Render [rowBase, rowBase] identical halves so 0 -> -span loops seamlessly forever like CSS @keyframes lx-rail-left/right
        int totalCards = baseCount * 2;
        for (int i = 0; i < totalCards; i++) {
            int logicalIdx = (i % baseCount) + offset;

            FrameLayout outerBorder = new FrameLayout(this);
            LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(cardW, cardH);
            lp.setMarginEnd(gap);
            outerBorder.setLayoutParams(lp);
            outerBorder.setPadding(dp(1), dp(1), dp(1), dp(1));

            GradientDrawable borderDrawable = new GradientDrawable();
            borderDrawable.setCornerRadius(dp(10));
            borderDrawable.setColor(Color.parseColor("#EB141626"));
            borderDrawable.setStroke(dp(1), Color.parseColor("#1FFFFFFF"));
            outerBorder.setBackground(borderDrawable);

            CardView cv = new CardView(this);
            cv.setLayoutParams(new FrameLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT,
                    ViewGroup.LayoutParams.MATCH_PARENT
            ));
            cv.setRadius(dp(9));
            cv.setCardElevation(0f);
            cv.setCardBackgroundColor(Color.parseColor("#141626"));

            if (urls != null && !urls.isEmpty()) {
                String url = urls.get(logicalIdx % urls.size());
                ImageView iv = new ImageView(this);
                iv.setLayoutParams(new FrameLayout.LayoutParams(
                        ViewGroup.LayoutParams.MATCH_PARENT,
                        ViewGroup.LayoutParams.MATCH_PARENT
                ));
                iv.setScaleType(ImageView.ScaleType.CENTER_CROP);
                Glide.with(this)
                        .load(url)
                        .diskCacheStrategy(DiskCacheStrategy.ALL)
                        .centerCrop()
                        .into(iv);
                cv.addView(iv);
            } else {
                FallbackTile fb = FALLBACK_SHOWCASE_TILES[logicalIdx % FALLBACK_SHOWCASE_TILES.length];
                LinearLayout tileBox = new LinearLayout(this);
                tileBox.setLayoutParams(new FrameLayout.LayoutParams(
                        ViewGroup.LayoutParams.MATCH_PARENT,
                        ViewGroup.LayoutParams.MATCH_PARENT
                ));
                tileBox.setOrientation(LinearLayout.VERTICAL);
                tileBox.setPadding(dp(12), dp(10), dp(12), dp(10));
                tileBox.setBackground(new GradientDrawable(
                        GradientDrawable.Orientation.TL_BR,
                        fb.gradientColors
                ));

                TextView badgeView = new TextView(this);
                LinearLayout.LayoutParams badgeLp = new LinearLayout.LayoutParams(
                        ViewGroup.LayoutParams.WRAP_CONTENT,
                        ViewGroup.LayoutParams.WRAP_CONTENT
                );
                badgeView.setLayoutParams(badgeLp);
                badgeView.setPadding(dp(7), dp(2), dp(7), dp(2));
                GradientDrawable badgeBg = new GradientDrawable();
                badgeBg.setCornerRadius(dp(5));
                badgeBg.setColor(fb.accentColor);
                badgeView.setBackground(badgeBg);
                badgeView.setText(fb.badge);
                badgeView.setTextColor(Color.parseColor("#020617"));
                badgeView.setTextSize(8.5f);
                badgeView.setTypeface(Typeface.DEFAULT_BOLD);
                tileBox.addView(badgeView);

                View spacer = new View(this);
                spacer.setLayoutParams(new LinearLayout.LayoutParams(1, 0, 1f));
                tileBox.addView(spacer);

                TextView titleView = new TextView(this);
                titleView.setText(fb.title);
                titleView.setTextColor(Color.WHITE);
                titleView.setTextSize(11.5f);
                titleView.setTypeface(Typeface.DEFAULT_BOLD);
                titleView.setMaxLines(1);
                tileBox.addView(titleView);

                TextView subView = new TextView(this);
                subView.setText(fb.subtitle);
                subView.setTextColor(Color.parseColor("#A6FFFFFF"));
                subView.setTextSize(9.5f);
                subView.setMaxLines(1);
                tileBox.addView(subView);

                cv.addView(tileBox);
            }

            outerBorder.addView(cv);
            rail.addView(outerBorder);
        }
    }

    private void stopRailAnimators() {
        if (rail1LoopAnimator != null) {
            rail1LoopAnimator.cancel();
            rail1LoopAnimator = null;
        }
        if (rail2LoopAnimator != null) {
            rail2LoopAnimator.cancel();
            rail2LoopAnimator = null;
        }
    }

    private void startInfiniteRailLoops(int loopSpanPx) {
        stopRailAnimators();
        if (loopSpanPx <= 0) return;

        // Rail 1: smooth continuous left glide (0 -> -loopSpanPx), matching .lx-showcase__rail--slow
        rail1LoopAnimator = ValueAnimator.ofFloat(0f, -loopSpanPx);
        rail1LoopAnimator.setDuration(44000L);
        rail1LoopAnimator.setRepeatCount(ValueAnimator.INFINITE);
        rail1LoopAnimator.setRepeatMode(ValueAnimator.RESTART);
        rail1LoopAnimator.setInterpolator(new LinearInterpolator());
        rail1LoopAnimator.addUpdateListener(anim -> {
            if (llCinemaRail1 != null) {
                llCinemaRail1.setTranslationX((float) anim.getAnimatedValue());
            }
        });
        rail1LoopAnimator.start();

        // Rail 2: smooth continuous right glide (-loopSpanPx -> 0), matching .lx-showcase__rail--reverse
        rail2LoopAnimator = ValueAnimator.ofFloat(-loopSpanPx, 0f);
        rail2LoopAnimator.setDuration(38000L);
        rail2LoopAnimator.setRepeatCount(ValueAnimator.INFINITE);
        rail2LoopAnimator.setRepeatMode(ValueAnimator.RESTART);
        rail2LoopAnimator.setInterpolator(new LinearInterpolator());
        rail2LoopAnimator.addUpdateListener(anim -> {
            if (llCinemaRail2 != null) {
                llCinemaRail2.setTranslationX((float) anim.getAnimatedValue());
            }
        });
        rail2LoopAnimator.start();
    }

    private void startAuroraFloat() {
        final View auroraOne = findViewById(R.id.vAuthAuroraOne);
        final View auroraTwo = findViewById(R.id.vAuthAuroraTwo);
        auroraFloatAnimator = ValueAnimator.ofFloat(0f, 1f);
        auroraFloatAnimator.setDuration(14000L);
        auroraFloatAnimator.setRepeatCount(ValueAnimator.INFINITE);
        auroraFloatAnimator.setRepeatMode(ValueAnimator.REVERSE);
        auroraFloatAnimator.setInterpolator(new LinearInterpolator());
        auroraFloatAnimator.addUpdateListener(anim -> {
            float t = (float) anim.getAnimatedValue();
            if (auroraOne != null) {
                auroraOne.setTranslationX(dp(18) * t);
                auroraOne.setTranslationY(-dp(12) * t);
            }
            if (auroraTwo != null) {
                auroraTwo.setTranslationX(-dp(16) * t);
                auroraTwo.setTranslationY(dp(14) * t);
            }
        });
        auroraFloatAnimator.start();
    }

    private void loadLiveCourseCovers() {
        ApiClient.get("/courses/home", Models.HomeResponse.class, new ApiClient.Callback<Models.HomeResponse>() {
            @Override
            public void onSuccess(Models.HomeResponse data) {
                if (isFinishing() || isDestroyed() || data == null) return;
                List<String> urls = new ArrayList<>();
                Set<String> seen = new HashSet<>();
                collectCovers(data.recentlyAdded, urls, seen);
                collectCovers(data.featured, urls, seen);
                collectCovers(data.popular, urls, seen);
                collectCovers(data.premium, urls, seen);
                if (data.platformSections != null) {
                    for (Models.PlatformSection section : data.platformSections) {
                        if (section != null) {
                            collectCovers(section.courses, urls, seen);
                        }
                    }
                }
                if (!urls.isEmpty()) {
                    populateCinemaRails(urls);
                }
            }

            @Override
            public void onError(String message, int statusCode) {
                // Keep editorial showcase tiles seamlessly active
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
        isBusy = loading;
        tvGoogleSignInLabel.setText(loading ? "Connecting Google..." : "Continue with Google");
        ivGoogleForwardArrow.setVisibility(loading ? View.GONE : View.VISIBLE);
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
                    showError("Google Sign-In is temporarily unavailable. Please try again in a moment.");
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

                                Map<String, Object> reqBody = new HashMap<>();
                                reqBody.put("idToken", idToken);
                                reqBody.put("deviceName", DeviceCrypto.getDeviceLabel());
                                reqBody.put("deviceProof", proof);
                                reqBody.put("hardwareAttestation", hwAttest);

                                ApiClient.post("/auth/google", reqBody, Models.AuthResponse.class, new ApiClient.Callback<Models.AuthResponse>() {
                                    @Override
                                    public void onSuccess(Models.AuthResponse resp) {
                                        setLoading(false);
                                        if (resp != null && resp.user != null) {
                                            ApiClient.saveSession(resp.user, resp.accessToken, resp.refreshToken);
                                            setResult(RESULT_OK);
                                            openMainAndFinish();
                                        } else {
                                            showError("Google Sign-In returned an empty user profile.");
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
                                            : "Hardware security verification failed on this device.";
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
