package com.learnix.app.ui;

import android.content.Intent;
import android.graphics.Color;
import android.graphics.Typeface;
import android.os.Bundle;
import android.view.View;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.TextView;

import androidx.appcompat.app.AppCompatActivity;
import androidx.core.content.ContextCompat;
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

    private LinearLayout tabHome, tabCourses, tabExams, tabDownloads, tabProfile;
    private ImageView ivTabHome, ivTabCourses, ivTabExams, ivTabDownloads, ivTabProfile;
    private TextView tvTabHome, tvTabCourses, tvTabExams, tvTabDownloads, tvTabProfile, tvProfileAvatarBadge;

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

        View floatingNavBar = findViewById(R.id.floatingNavBar);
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
        tvProfileAvatarBadge = findViewById(R.id.tvProfileAvatarBadge);

        tabHome.setOnClickListener(v -> selectTab(TAB_HOME));
        tabCourses.setOnClickListener(v -> selectTab(TAB_COURSES));
        tabExams.setOnClickListener(v -> selectTab(TAB_EXAMS));
        tabDownloads.setOnClickListener(v -> selectTab(TAB_DOWNLOADS));
        tabProfile.setOnClickListener(v -> selectTab(TAB_PROFILE));

        refreshProfileInitialBadge();

        if (savedInstanceState == null) {
            String requestedTab = getIntent() != null ? getIntent().getStringExtra(EXTRA_OPEN_TAB) : null;
            if ("downloads".equalsIgnoreCase(requestedTab)) {
                selectTab(TAB_DOWNLOADS);
            } else {
                selectTab(TAB_HOME);
            }
        } else {
            int restoredTab = savedInstanceState.getInt(STATE_SELECTED_TAB, TAB_HOME);
            currentTab = restoredTab;
            updateNavPillVisuals(restoredTab);
        }

        ThemeManager.attachPendingRevealIfAny(this);
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        if (intent != null && "downloads".equalsIgnoreCase(intent.getStringExtra(EXTRA_OPEN_TAB))) {
            selectTab(TAB_DOWNLOADS);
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
        refreshProfileInitialBadge();
        checkMandatoryUpdate();
        CommunityJoinGateHelper.maybeShow(this);
    }

    @Override
    protected void onDestroy() {
        CommunityJoinGateHelper.dismissIfShowing();
        super.onDestroy();
    }

    private void refreshProfileInitialBadge() {
        if (tvProfileAvatarBadge == null || ivTabProfile == null) return;
        Models.User user = ApiClient.getCachedUser();
        if (user == null) {
            // Logged out: show clean Profile icon (matching website navbar)
            tvProfileAvatarBadge.setVisibility(View.GONE);
            ivTabProfile.setVisibility(View.VISIBLE);
            return;
        }
        String letter = "U";
        String src = (user.fullName != null && !user.fullName.trim().isEmpty())
                ? user.fullName.trim()
                : (user.email != null ? user.email.trim() : "");
        if (!src.isEmpty()) {
            letter = String.valueOf(Character.toUpperCase(src.charAt(0)));
        }
        tvProfileAvatarBadge.setText(letter);
        tvProfileAvatarBadge.setVisibility(View.VISIBLE);
        ivTabProfile.setVisibility(View.GONE);
    }

    public void navigateToHome() {
        selectTab(TAB_HOME);
    }

    public void navigateToDownloads() {
        selectTab(TAB_DOWNLOADS);
    }

    private void selectTab(int tab) {
        if (tab == currentTab && getSupportFragmentManager().findFragmentById(R.id.fragmentContainer) != null) {
            return;
        }
        currentTab = tab;
        updateNavPillVisuals(tab);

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

    private void updateNavPillVisuals(int activeTab) {
        int activeColor = Color.WHITE;
        int inactiveColor = ContextCompat.getColor(this, R.color.text_muted);

        LinearLayout[] containers = {tabHome, tabCourses, tabExams, tabDownloads, tabProfile};
        TextView[] labels = {tvTabHome, tvTabCourses, tvTabExams, tvTabDownloads, tvTabProfile};

        for (int i = 0; i < containers.length; i++) {
            boolean isActive = (i == activeTab);
            containers[i].setBackgroundResource(isActive ? R.drawable.bg_nav_active_pill : 0);
            labels[i].setTextColor(isActive ? activeColor : inactiveColor);
            labels[i].setTypeface(null, isActive ? Typeface.BOLD : Typeface.NORMAL);
            if (isActive) {
                containers[i].setScaleX(0.95f);
                containers[i].setScaleY(0.95f);
                containers[i].animate().scaleX(1f).scaleY(1f).setDuration(150).start();
            }
        }

        // Home icon toggles between filled and outline
        if (activeTab == TAB_HOME) {
            ivTabHome.setImageResource(R.drawable.ic_nav_home_filled);
            ivTabHome.setColorFilter(activeColor);
        } else {
            ivTabHome.setImageResource(R.drawable.ic_nav_home_outline);
            ivTabHome.setColorFilter(inactiveColor);
        }

        // Courses, Exams, Downloads, and Logged-out Profile icon tints
        ivTabCourses.setColorFilter(activeTab == TAB_COURSES ? activeColor : inactiveColor);
        ivTabExams.setColorFilter(activeTab == TAB_EXAMS ? activeColor : inactiveColor);
        ivTabDownloads.setColorFilter(activeTab == TAB_DOWNLOADS ? activeColor : inactiveColor);
        if (ivTabProfile != null) {
            ivTabProfile.setColorFilter(activeTab == TAB_PROFILE ? activeColor : inactiveColor);
        }

        // Profile avatar circle contrasts crisply against the #1570EF blue active pill
        if (tvProfileAvatarBadge != null) {
            android.graphics.drawable.GradientDrawable avCircle = new android.graphics.drawable.GradientDrawable();
            avCircle.setShape(android.graphics.drawable.GradientDrawable.OVAL);
            if (activeTab == TAB_PROFILE) {
                avCircle.setColor(Color.WHITE);
                tvProfileAvatarBadge.setTextColor(Color.parseColor("#1570EF"));
            } else {
                avCircle.setColor(Color.parseColor("#1570EF"));
                tvProfileAvatarBadge.setTextColor(Color.WHITE);
            }
            tvProfileAvatarBadge.setBackground(avCircle);
            tvProfileAvatarBadge.setAlpha(1.0f);
        }
    }

    private void redirectToLoginGate() {
        Intent intent = new Intent(this, AuthActivity.class);
        intent.putExtra(AuthActivity.EXTRA_FORCE_GATE, true);
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TASK);
        startActivity(intent);
        finish();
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
}
