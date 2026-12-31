package com.learnix.app.ui;

import android.content.Intent;
import android.graphics.Color;
import android.graphics.drawable.GradientDrawable;
import android.os.Bundle;
import android.transition.AutoTransition;
import android.transition.TransitionManager;
import android.view.View;
import android.view.ViewGroup;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.TextView;

import androidx.activity.OnBackPressedCallback;
import androidx.appcompat.app.AppCompatActivity;
import androidx.fragment.app.Fragment;

import com.learnix.app.BuildConfig;
import com.learnix.app.LearnixNativeCore;
import com.learnix.app.R;
import com.learnix.app.core.ApiClient;
import com.learnix.app.core.ForceUpdateManager;
import com.learnix.app.core.ThemeManager;
import com.learnix.app.core.UiInsets;
import com.learnix.app.data.Models;
import com.learnix.app.ui.auth.AuthActivity;
import com.learnix.app.ui.auth.OnboardingActivity;
import com.learnix.app.ui.courses.CoursesFragment;
import com.learnix.app.ui.exams.ExamsFragment;
import com.learnix.app.ui.home.HomeFragment;
import com.learnix.app.ui.profile.ProfileFragment;
import com.learnix.app.ui.vault.VaultFragment;

public class MainActivity extends AppCompatActivity {
    public static final String EXTRA_OPEN_TAB = "open_tab";

    private static final int TAB_HOME = 0;
    private static final int TAB_COURSES = 1;
    private static final int TAB_EXAMS = 2;
    private static final int TAB_DOWNLOADS = 3;
    private static final int TAB_PROFILE = 4;

    private static final String STATE_SELECTED_TAB = "selected_tab";
    private int currentTab = -1;
    private long lastSessionVerifyMs = 0L;

    private LinearLayout floatingNavBar;
    private LinearLayout tabHome, tabCourses, tabExams, tabDownloads, tabProfile;
    private ImageView ivTabHome, ivTabCourses, ivTabExams, ivTabDownloads, ivTabProfile;
    private TextView tvTabHome, tvTabCourses, tvTabExams, tvTabDownloads, tvTabProfile;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        ThemeManager.applySavedTheme(this);
        super.onCreate(savedInstanceState);
        UiInsets.setupEdgeToEdge(this);
        UiInsets.enableScreenProtection(this);
        LearnixNativeCore.verifyOrDie(this, BuildConfig.DEBUG);

        if (!ApiClient.isLoggedIn()) {
            redirectToLoginGate();
            return;
        }

        Models.User cachedUser = ApiClient.getCachedUser();
        if (cachedUser != null && cachedUser.needsOnboarding()) {
            Intent onboardingIntent = new Intent(this, OnboardingActivity.class);
            onboardingIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TASK);
            startActivity(onboardingIntent);
            finish();
            return;
        }

        setContentView(R.layout.activity_main);

        boolean isDark = ThemeManager.isDarkMode(this);
        findViewById(R.id.mainRoot).setBackgroundColor(
                Color.parseColor(isDark ? "#0D0919" : "#F7F5FC")
        );

        floatingNavBar = findViewById(R.id.floatingNavBar);
        GradientDrawable navShell = new GradientDrawable();
        navShell.setCornerRadius(dp(28));
        navShell.setColor(Color.parseColor(isDark ? "#F517112F" : "#F5FFFFFF"));
        navShell.setStroke(dp(1), Color.parseColor(isDark ? "#2C2450" : "#ECE7F8"));
        floatingNavBar.setBackground(navShell);
        UiInsets.applyBottomMarginInset(floatingNavBar);

        tabHome = findViewById(R.id.tabHome);
        tabCourses = findViewById(R.id.tabCourses);
        tabExams = findViewById(R.id.tabExams);
        tabDownloads = findViewById(R.id.tabDownloads);
        tabProfile = findViewById(R.id.tabProfile);

        ivTabHome = findViewById(R.id.ivTabHome);
        ivTabCourses = findViewById(R.id.ivTabCourses);
        ivTabExams = findViewById(R.id.ivTabExams);
        ivTabDownloads = findViewById(R.id.ivTabDownloads);
        ivTabProfile = findViewById(R.id.ivTabProfile);

        tvTabHome = findViewById(R.id.tvTabHome);
        tvTabCourses = findViewById(R.id.tvTabCourses);
        tvTabExams = findViewById(R.id.tvTabExams);
        tvTabDownloads = findViewById(R.id.tvTabDownloads);
        tvTabProfile = findViewById(R.id.tvTabProfile);

        tabHome.setOnClickListener(v -> selectTab(TAB_HOME));
        tabCourses.setOnClickListener(v -> selectTab(TAB_COURSES));
        tabExams.setOnClickListener(v -> selectTab(TAB_EXAMS));
        tabDownloads.setOnClickListener(v -> selectTab(TAB_DOWNLOADS));
        tabProfile.setOnClickListener(v -> selectTab(TAB_PROFILE));

        if (savedInstanceState == null) {
            String requestedTab = getIntent() != null ? getIntent().getStringExtra(EXTRA_OPEN_TAB) : null;
            if ("downloads".equalsIgnoreCase(requestedTab)) {
                selectTab(TAB_DOWNLOADS);
            } else if ("courses".equalsIgnoreCase(requestedTab)) {
                selectTab(TAB_COURSES);
            } else {
                selectTab(TAB_HOME);
            }
        } else {
            int restoredTab = savedInstanceState.getInt(STATE_SELECTED_TAB, TAB_HOME);
            currentTab = restoredTab;
            updateNavPillVisuals(restoredTab, false);
        }

        ThemeManager.attachPendingRevealIfAny(this);

        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                Fragment current = getSupportFragmentManager().findFragmentById(R.id.fragmentContainer);
                if (current instanceof ExamsFragment && ((ExamsFragment) current).handleBackPressed()) {
                    return;
                }
                if (currentTab != TAB_HOME) {
                    selectTab(TAB_HOME);
                    return;
                }
                setEnabled(false);
                getOnBackPressedDispatcher().onBackPressed();
                setEnabled(true);
            }
        });
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        if (intent != null) {
            String tab = intent.getStringExtra(EXTRA_OPEN_TAB);
            if ("downloads".equalsIgnoreCase(tab)) {
                selectTab(TAB_DOWNLOADS);
            } else if ("courses".equalsIgnoreCase(tab)) {
                selectTab(TAB_COURSES);
            }
        }
    }

    @Override
    protected void onSaveInstanceState(Bundle outState) {
        super.onSaveInstanceState(outState);
        outState.putInt(STATE_SELECTED_TAB, currentTab >= 0 ? currentTab : TAB_HOME);
    }

    @Override
    protected void onResume() {
        super.onResume();
        ForceUpdateManager.setCurrentActivity(this);
        LearnixNativeCore.verifyOrDie(this, BuildConfig.DEBUG);
        if (!ApiClient.isLoggedIn()) {
            redirectToLoginGate();
            return;
        }

        Models.User cachedUser = ApiClient.getCachedUser();
        if (cachedUser != null && cachedUser.needsOnboarding()) {
            Intent onboardingIntent = new Intent(this, OnboardingActivity.class);
            onboardingIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TASK);
            startActivity(onboardingIntent);
            finish();
            return;
        }
        checkMandatoryUpdate();
        verifyActiveDeviceSessionIfNeeded();
        CommunityJoinGateHelper.maybeShow(this);
    }

    @Override
    protected void onDestroy() {
        CommunityJoinGateHelper.dismissIfShowing();
        super.onDestroy();
    }

    public void navigateToHome() {
        selectTab(TAB_HOME);
    }

    public void navigateToCourses() {
        selectTab(TAB_COURSES);
    }

    public void navigateToDownloads() {
        selectTab(TAB_DOWNLOADS);
    }

    public void setFloatingNavHidden(boolean hidden) {
        if (floatingNavBar != null) {
            floatingNavBar.setVisibility(hidden ? View.GONE : View.VISIBLE);
        }
        if (hidden) {
            // #fx fullscreen exam/drilldown overlay uses a deep royal-purple top header
            UiInsets.setLightStatusBarIcons(this, false);
        } else {
            boolean darkIcons = !(currentTab == TAB_PROFILE && ApiClient.isLoggedIn())
                    && !ThemeManager.isDarkMode(this);
            UiInsets.setLightStatusBarIcons(this, darkIcons);
        }
    }

    private void selectTab(int tab) {
        if (tab == currentTab && getSupportFragmentManager().findFragmentById(R.id.fragmentContainer) != null) {
            return;
        }
        if (floatingNavBar != null) {
            floatingNavBar.setVisibility(View.VISIBLE);
        }
        boolean shouldAnimateNav = currentTab >= 0;
        currentTab = tab;
        updateNavPillVisuals(tab, shouldAnimateNav);

        boolean darkIcons = !(tab == TAB_PROFILE && ApiClient.isLoggedIn()) && !ThemeManager.isDarkMode(this);
        UiInsets.setLightStatusBarIcons(this, darkIcons);

        Fragment fragment;
        if (tab == TAB_COURSES) {
            fragment = new CoursesFragment();
        } else if (tab == TAB_EXAMS) {
            fragment = new ExamsFragment();
        } else if (tab == TAB_DOWNLOADS) {
            fragment = new VaultFragment();
        } else if (tab == TAB_PROFILE) {
            fragment = new ProfileFragment();
        } else {
            fragment = new HomeFragment();
        }

        getSupportFragmentManager()
                .beginTransaction()
                .setCustomAnimations(R.anim.theme_fade_in, R.anim.theme_fade_out)
                .replace(R.id.fragmentContainer, fragment)
                .commit();
    }

    private void updateNavPillVisuals(int activeTab, boolean animate) {
        if (animate && floatingNavBar != null) {
            AutoTransition transition = new AutoTransition();
            transition.setDuration(190L);
            TransitionManager.beginDelayedTransition((ViewGroup) floatingNavBar, transition);
        }

        boolean isDark = ThemeManager.isDarkMode(this);
        int activeColor = Color.WHITE;
        int inactiveColor = Color.parseColor(isDark ? "#AAA3C4" : "#8D87A6");

        LinearLayout[] containers = {tabHome, tabCourses, tabExams, tabDownloads, tabProfile};
        ImageView[] icons = {ivTabHome, ivTabCourses, ivTabExams, ivTabDownloads, ivTabProfile};
        TextView[] labels = {tvTabHome, tvTabCourses, tvTabExams, tvTabDownloads, tvTabProfile};

        GradientDrawable activePillBg = new GradientDrawable(
                GradientDrawable.Orientation.TL_BR,
                new int[]{Color.parseColor("#9155F7"), Color.parseColor("#5B21D6")}
        );
        activePillBg.setCornerRadius(dp(20));

        for (int i = 0; i < containers.length; i++) {
            boolean isActive = (i == activeTab);
            LinearLayout tab = containers[i];
            ImageView icon = icons[i];
            TextView label = labels[i];
            if (tab == null || icon == null || label == null) continue;

            if (isActive) {
                tab.setBackground(activePillBg);
                tab.setPadding(dp(18), 0, dp(18), 0);
                icon.setColorFilter(activeColor);
                label.setTextColor(activeColor);
                label.setVisibility(View.VISIBLE);
            } else {
                tab.setBackground(null);
                tab.setPadding(dp(13), 0, dp(13), 0);
                icon.setColorFilter(inactiveColor);
                label.setVisibility(View.GONE);
            }
        }
    }

    private void redirectToLoginGate() {
        Intent intent = new Intent(this, AuthActivity.class);
        intent.putExtra(AuthActivity.EXTRA_FORCE_GATE, true);
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TASK);
        startActivity(intent);
        finish();
    }

    private void verifyActiveDeviceSessionIfNeeded() {
        long now = System.currentTimeMillis();
        if (now - lastSessionVerifyMs < 12_000L) return;
        lastSessionVerifyMs = now;
        ApiClient.get("/auth/me", Models.MeResponse.class, new ApiClient.Callback<Models.MeResponse>() {
            @Override
            public void onSuccess(Models.MeResponse data) {
                if (data != null && data.user != null) {
                    ApiClient.saveSession(data.user, null, null);
                }
            }

            @Override
            public void onError(String message, int statusCode) {
                // 401 automatically triggers ApiClient.handleRemoteSessionRevoked() -> redirects old device to login
            }
        });
    }

    private void checkMandatoryUpdate() {
        ApiClient.get("/app/version", Models.AppVersionResponse.class, new ApiClient.Callback<Models.AppVersionResponse>() {
            @Override
            public void onSuccess(Models.AppVersionResponse data) {
                if (data != null && ForceUpdateManager.isUpdateRequired(data.release)) {
                    ForceUpdateManager.showUnclosableDialog(MainActivity.this, data.release);
                }
            }

            @Override
            public void onError(String message, int statusCode) {
            }
        });
    }

    private int dp(float value) {
        return Math.round(value * getResources().getDisplayMetrics().density);
    }
}
