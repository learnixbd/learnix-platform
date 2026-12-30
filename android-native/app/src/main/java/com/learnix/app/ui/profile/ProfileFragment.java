package com.learnix.app.ui.profile;

import android.content.Context;
import android.content.Intent;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.os.Bundle;
import android.text.TextUtils;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.LayoutInflater;
import android.view.View;
import android.view.ViewGroup;
import android.widget.Button;
import android.widget.FrameLayout;
import android.widget.ImageButton;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;

import androidx.annotation.DrawableRes;
import androidx.annotation.NonNull;
import androidx.annotation.Nullable;
import androidx.cardview.widget.CardView;
import androidx.core.content.ContextCompat;
import androidx.core.content.res.ResourcesCompat;
import androidx.fragment.app.Fragment;

import com.google.gson.JsonObject;
import com.google.gson.JsonParser;
import com.learnix.app.R;
import com.learnix.app.core.ApiClient;
import com.learnix.app.core.SoundManager;
import com.learnix.app.core.ThemeManager;
import com.learnix.app.core.UiInsets;
import com.learnix.app.data.Models;
import com.learnix.app.ui.auth.AuthActivity;
import com.learnix.app.ui.widget.SunMoonSwitchView;

/**
 * 1:1 Pixel-Exact `#profile` implementation matching `Learnix home redesign.html`:
 * - Curved royal-purple `.hero2` (`135deg #8B46F6 -> #24095E`, bottom corners `36dp`, `padding: 30dp 18dp 52dp`)
 *   with `92dp x 92dp` rounded-`30dp` `.av` box, `23sp` white name, and `#FFFFFF26` batch pill (`SSC 2027 · Science`)
 * - `-30dp` overlapping 2-column `.two` quick cards (`REFER STUDIO · রেফার প্রোগ্রাম →` & `LEARNIX WALLET · ব্যালেন্স কার্ড →`)
 * - Grouped `.bx` rounded-`22dp` white cards with `40dp x 40dp` rounded-`13dp` `#F4EFFF -> #E6DCFF` purple icons:
 *   - Top quick box: `প্রোফাইল সম্পূর্ণ করো`, `স্ট্রিক উইজেট যোগ করো`
 *   - `অ্যাকাউন্ট`: `ব্যক্তিগত তথ্য`, `একাডেমিক তথ্য`, `অ্যাকাউন্ট লিঙ্কিং ও পাসওয়ার্ড`, `অ্যাভাটার এডিট`
 *   - `আমার Learnix`: `সাবস্ক্রিপশন` (`PREMIUM+`), `হিস্ট্রি`, `গিফট`
 *   - `আরও`: `অ্যাপ সেটিংস`, `অ্যাকাউন্ট ইনফো`, `সাপোর্ট`, `আমাদের সম্পর্কে`, `লগ আউট`, red `.dg` `অ্যাকাউন্ট ডিলিট`
 * - Footer: `Learnix EdTech © 2026`
 */
public class ProfileFragment extends Fragment {
    private static final String STATE_SCROLL_Y = "profile_scroll_y";
    private static Models.DashboardResponse sLastDashboardCache;

    private boolean isDarkTheme = false;
    private Typeface fontBold;
    private Typeface fontBnBold;

    private ScrollView profileScrollView;
    private LinearLayout guestBox;
    private LinearLayout contentBox;
    private LinearLayout menuContainer;
    private View profileTopBar;
    private View profileStatusShield;
    private View profileCollapsedBar;
    private CardView avatarWrap;
    private TextView tvAvatar;
    private ImageView ivProfilePhoto;
    private LearnixAvatarView customAvatarView;
    private TextView tvName;
    private TextView tvBatch;

    private Models.DashboardResponse dashboardData;
    private String currentPhone = "";
    private String currentBatch = "SSC 2027";
    private String currentGroup = "Science";
    private String currentInstitution = "";
    private String currentAvatarColor = "#FFFFFF";

    @Nullable
    @Override
    public View onCreateView(@NonNull LayoutInflater inflater, @Nullable ViewGroup container, @Nullable Bundle savedInstanceState) {
        return inflater.inflate(R.layout.fragment_profile, container, false);
    }

    @Override
    public void onViewCreated(@NonNull View view, @Nullable Bundle savedInstanceState) {
        super.onViewCreated(view, savedInstanceState);
        Context ctx = requireContext();
        isDarkTheme = ThemeManager.isDarkMode(ctx);
        fontBold = ResourcesCompat.getFont(ctx, R.font.plus_jakarta_sans_bold);
        fontBnBold = ResourcesCompat.getFont(ctx, R.font.hind_siliguri_bold);

        profileTopBar = view.findViewById(R.id.profileTopBar);
        profileStatusShield = view.findViewById(R.id.profileStatusShield);
        profileCollapsedBar = view.findViewById(R.id.profileCollapsedBar);
        UiInsets.applyTopInset(profileTopBar);
        if (profileStatusShield != null) {
            UiInsets.applyStatusBarHeight(profileStatusShield);
            profileStatusShield.setBackgroundColor(Color.parseColor(
                    ApiClient.isLoggedIn() ? "#6E32DF" : (isDarkTheme ? "#0D0919" : "#F7F5FC")
            ));
        }
        if (profileCollapsedBar != null) {
            UiInsets.applyTopInset(profileCollapsedBar);
        }
        if (getActivity() != null) {
            UiInsets.setLightStatusBarIcons(getActivity(), !ApiClient.isLoggedIn() && !isDarkTheme);
        }
        view.findViewById(R.id.profileRootLayout).setBackgroundColor(
                Color.parseColor(isDarkTheme ? "#0D0919" : "#F7F5FC")
        );

        guestBox = view.findViewById(R.id.profileGuestBox);
        profileScrollView = view.findViewById(R.id.profileScrollView);
        contentBox = view.findViewById(R.id.profileContentBox);
        menuContainer = view.findViewById(R.id.profileMenuContainer);
        avatarWrap = view.findViewById(R.id.profileAvatarWrap);
        tvAvatar = view.findViewById(R.id.tvProfileAvatar);
        ivProfilePhoto = view.findViewById(R.id.ivProfilePhoto);
        customAvatarView = view.findViewById(R.id.customProfileAvatar);
        if (customAvatarView != null) customAvatarView.setCircular(false);
        tvName = view.findViewById(R.id.tvProfileName);
        tvBatch = view.findViewById(R.id.tvProfileBatch);

        styleStaticHeroAndQuickCards(view);

        View cardWalletBalance = view.findViewById(R.id.cardProfileWalletBalance);
        View cardReferEarn = view.findViewById(R.id.cardProfileReferEarn);
        if (cardWalletBalance != null) {
            cardWalletBalance.setOnClickListener(v -> openWalletCenter("balance"));
        }
        if (cardReferEarn != null) {
            cardReferEarn.setOnClickListener(v -> openWalletCenter("refer"));
        }

        SunMoonSwitchView btnTheme = view.findViewById(R.id.btnProfileTheme);
        Button btnLogin = view.findViewById(R.id.btnProfileLogin);

        boolean animateKnob = ThemeManager.consumeIconAnimationFlag();
        btnTheme.setDarkState(isDarkTheme, animateKnob);
        btnTheme.setOnClickListener(v -> {
            if (getActivity() != null) {
                ThemeManager.toggleTheme(getActivity(), v);
            }
        });
        btnLogin.setOnClickListener(v -> startActivity(new Intent(requireContext(), AuthActivity.class)));

        if (profileScrollView != null && profileCollapsedBar != null) {
            profileScrollView.getViewTreeObserver().addOnScrollChangedListener(() -> {
                if (!isAdded() || profileTopBar == null || profileCollapsedBar == null) return;
                if (contentBox.getVisibility() != View.VISIBLE) {
                    profileCollapsedBar.setVisibility(View.GONE);
                    return;
                }
                int trigger = dp(48);
                boolean show = profileScrollView.getScrollY() > trigger;
                if (show && profileCollapsedBar.getVisibility() != View.VISIBLE) {
                    profileCollapsedBar.setAlpha(0f);
                    profileCollapsedBar.setVisibility(View.VISIBLE);
                    profileCollapsedBar.animate().alpha(1f).setDuration(160L).start();
                } else if (!show && profileCollapsedBar.getVisibility() == View.VISIBLE) {
                    profileCollapsedBar.setVisibility(View.GONE);
                }
            });
        }

        View.OnClickListener openPersonalTab = v -> openEditProfile("personal");
        if (avatarWrap != null) avatarWrap.setOnClickListener(openPersonalTab);
        tvAvatar.setOnClickListener(openPersonalTab);
        if (ivProfilePhoto != null) ivProfilePhoto.setOnClickListener(openPersonalTab);
        tvBatch.setOnClickListener(v -> openEditProfile("academic"));

        if (dashboardData == null && sLastDashboardCache != null) {
            dashboardData = sLastDashboardCache;
        }
        hydrateCachedProfileUi();
        if (savedInstanceState != null && profileScrollView != null) {
            final int savedY = savedInstanceState.getInt(STATE_SCROLL_Y, 0);
            if (savedY > 0) {
                profileScrollView.post(() -> profileScrollView.scrollTo(0, savedY));
            }
        }
    }

    private void styleStaticHeroAndQuickCards(View root) {
        // .hero2 { background: linear-gradient(135deg,#8b46f6,#24095e); border-radius: 0 0 36px 36px }
        GradientDrawable heroBg = new GradientDrawable(
                GradientDrawable.Orientation.TL_BR,
                new int[]{Color.parseColor("#8B46F6"), Color.parseColor("#24095E")}
        );
        float r36 = dp(36);
        heroBg.setCornerRadii(new float[]{0f, 0f, 0f, 0f, r36, r36, r36, r36});
        profileTopBar.setBackground(heroBg);

        if (profileCollapsedBar != null) {
            GradientDrawable cbBg = new GradientDrawable(
                    GradientDrawable.Orientation.TL_BR,
                    new int[]{Color.parseColor("#7C3AED"), Color.parseColor("#24095E")}
            );
            float r24 = dp(24);
            cbBg.setCornerRadii(new float[]{0f, 0f, 0f, 0f, r24, r24, r24, r24});
            profileCollapsedBar.setBackground(cbBg);
        }

        GradientDrawable batchPill = new GradientDrawable();
        batchPill.setCornerRadius(dp(20));
        batchPill.setColor(Color.parseColor("#26FFFFFF"));
        tvBatch.setBackground(batchPill);

        int cardBgCol = Color.parseColor(isDarkTheme ? "#1A1430" : "#FFFFFF");
        int borderCol = Color.parseColor(isDarkTheme ? "#2E2452" : "#ECE7F8");

        View t1 = root.findViewById(R.id.cardProfileReferEarn);
        View t2 = root.findViewById(R.id.cardProfileWalletBalance);
        if (t1 != null) {
            GradientDrawable b1 = new GradientDrawable();
            b1.setCornerRadius(dp(20));
            b1.setColor(cardBgCol);
            b1.setStroke(dp(1), borderCol);
            t1.setBackground(b1);
        }
        if (t2 != null) {
            GradientDrawable b2 = new GradientDrawable();
            b2.setCornerRadius(dp(20));
            b2.setColor(cardBgCol);
            b2.setStroke(dp(1), borderCol);
            t2.setBackground(b2);
        }
    }

    @Override
    public void onSaveInstanceState(@NonNull Bundle outState) {
        super.onSaveInstanceState(outState);
        if (profileScrollView != null) {
            outState.putInt(STATE_SCROLL_Y, profileScrollView.getScrollY());
        }
    }

    @Override
    public void onResume() {
        super.onResume();
        refreshState();
    }

    private void openSubPage(String mode, @Nullable String tab) {
        Intent i = new Intent(requireContext(), ProfileSubPageActivity.class);
        i.putExtra(ProfileSubPageActivity.EXTRA_MODE, mode);
        if (tab != null) {
            i.putExtra(ProfileSubPageActivity.EXTRA_TAB, tab);
        }
        startActivity(i);
    }

    private void openEditProfile(String tab) {
        openSubPage(ProfileSubPageActivity.MODE_EDIT_PROFILE, tab);
    }

    private void openWalletCenter(String initialTab) {
        Intent i = new Intent(requireContext(), WalletReferralActivity.class);
        i.putExtra(WalletReferralActivity.EXTRA_INITIAL_TAB, initialTab);
        i.putExtra(WalletReferralActivity.EXTRA_DEFAULT_PHONE, currentPhone);
        startActivity(i);
    }

    private boolean hydrateCachedProfileUi() {
        Models.User user = ApiClient.getCachedUser();
        if (user == null) {
            guestBox.setVisibility(View.VISIBLE);
            contentBox.setVisibility(View.GONE);
            return false;
        }
        guestBox.setVisibility(View.GONE);
        contentBox.setVisibility(View.VISIBLE);

        parseBioMeta(user);

        String displayName = (user.fullName != null && !user.fullName.trim().isEmpty())
                ? user.fullName.trim()
                : "Learnix Student";
        tvName.setText(displayName);

        if (customAvatarView != null && AvatarConfig.isCustomAvatar(user.avatarUrl)) {
            customAvatarView.setAvatarConfig(AvatarConfig.parse(user.avatarUrl));
            customAvatarView.setVisibility(View.VISIBLE);
            if (ivProfilePhoto != null) ivProfilePhoto.setVisibility(View.GONE);
            tvAvatar.setVisibility(View.GONE);
        } else if (ivProfilePhoto != null && user.avatarUrl != null
                && (user.avatarUrl.startsWith("data:image/") || user.avatarUrl.startsWith("http"))) {
            if (customAvatarView != null) customAvatarView.setVisibility(View.GONE);
            tvAvatar.setVisibility(View.GONE);
            ivProfilePhoto.setVisibility(View.VISIBLE);
            ProfileSubPageActivity.loadAvatarImageInto(ivProfilePhoto, user.avatarUrl, dp(30));
        } else {
            if (customAvatarView != null) customAvatarView.setVisibility(View.GONE);
            if (ivProfilePhoto != null) ivProfilePhoto.setVisibility(View.GONE);
            tvAvatar.setVisibility(View.VISIBLE);
            tvAvatar.setText(displayName.substring(0, 1).toUpperCase());
            if (currentAvatarColor != null && !"#FFFFFF".equalsIgnoreCase(currentAvatarColor)) {
                try {
                    int parsed = Color.parseColor(currentAvatarColor);
                    avatarWrap.setCardBackgroundColor(parsed);
                    tvAvatar.setTextColor(Color.WHITE);
                } catch (Exception ignored) {
                    avatarWrap.setCardBackgroundColor(Color.WHITE);
                    tvAvatar.setTextColor(Color.parseColor("#5B16D0"));
                }
            } else {
                avatarWrap.setCardBackgroundColor(Color.WHITE);
                tvAvatar.setTextColor(Color.parseColor("#5B16D0"));
            }
        }

        String batchLine = currentBatch;
        if (currentGroup != null && !currentGroup.isEmpty() && !batchLine.toLowerCase().contains(currentGroup.toLowerCase())) {
            batchLine = batchLine + " · " + currentGroup;
        }
        tvBatch.setText(batchLine);

        boolean hasPhone = currentPhone != null && currentPhone.trim().length() >= 10;
        renderGroupedMenuSections(hasPhone);
        return true;
    }

    private void refreshState() {
        if (!hydrateCachedProfileUi()) {
            return;
        }
        final boolean hasPhone = currentPhone != null && currentPhone.trim().length() >= 10;

        ApiClient.get("/app/platform-config", Models.PlatformConfigResponse.class, new ApiClient.Callback<Models.PlatformConfigResponse>() {
            @Override
            public void onSuccess(Models.PlatformConfigResponse res) {
                if (!isAdded() || getView() == null || res == null || res.config == null) return;
                View refCard = getView().findViewById(R.id.cardProfileReferEarn);
                View walCard = getView().findViewById(R.id.cardProfileWalletBalance);
                if (refCard != null) refCard.setVisibility(res.config.referralEnabled ? View.VISIBLE : View.GONE);
                if (walCard != null) walCard.setVisibility(res.config.walletEnabled ? View.VISIBLE : View.GONE);
            }

            @Override
            public void onError(String message, int statusCode) {
            }
        });

        ApiClient.get("/student/dashboard", Models.DashboardResponse.class, new ApiClient.Callback<Models.DashboardResponse>() {
            @Override
            public void onSuccess(Models.DashboardResponse data) {
                if (!isAdded()) return;
                dashboardData = data;
                sLastDashboardCache = data;
                renderGroupedMenuSections(hasPhone);
            }

            @Override
            public void onError(String message, int statusCode) {
                if (!isAdded()) return;
                if (statusCode == 401) {
                    ApiClient.clearSession();
                    refreshState();
                }
            }
        });
    }

    private void parseBioMeta(Models.User user) {
        currentPhone = "";
        currentBatch = (user.academicProfile != null && user.academicProfile.batch != null && !user.academicProfile.batch.isEmpty())
                ? user.academicProfile.batch
                : "SSC 2027";
        currentGroup = (user.academicProfile != null && user.academicProfile.group != null && !user.academicProfile.group.isEmpty())
                ? user.academicProfile.group
                : "Science";
        currentInstitution = "";
        currentAvatarColor = "#FFFFFF";
        if (user.bio == null || user.bio.trim().isEmpty()) return;
        try {
            JsonObject obj = JsonParser.parseString(user.bio).getAsJsonObject();
            if (obj.has("phone") && !obj.get("phone").isJsonNull()) {
                currentPhone = obj.get("phone").getAsString();
            }
            if (obj.has("batch") && !obj.get("batch").isJsonNull()) {
                String b = obj.get("batch").getAsString().trim();
                if (!b.isEmpty()) currentBatch = b;
            }
            if (obj.has("group") && !obj.get("group").isJsonNull()) {
                String g = obj.get("group").getAsString().trim();
                if (!g.isEmpty()) currentGroup = g;
            }
            if (obj.has("institution") && !obj.get("institution").isJsonNull()) {
                currentInstitution = obj.get("institution").getAsString().trim();
            }
            if (obj.has("avatarColor") && !obj.get("avatarColor").isJsonNull()) {
                String c = obj.get("avatarColor").getAsString().trim();
                if (c.startsWith("#")) currentAvatarColor = c;
            }
        } catch (Exception ignored) {
        }
    }

    private void renderGroupedMenuSections(boolean hasPhone) {
        if (menuContainer == null || getContext() == null) return;
        menuContainer.removeAllViews();
        boolean bn = !"en".equals(SoundManager.getLanguage(requireContext()));

        // Group 0: প্রোফাইল সম্পূর্ণ করো + স্ট্রিক উইজেট যোগ করো (.bx)
        LinearLayout bxQuick = createBxCard();
        addLiRow(bxQuick, R.drawable.ic_exams,
                hasPhone && !currentInstitution.isEmpty()
                        ? (bn ? "প্রোফাইল সম্পূর্ণ হয়েছে" : "Profile Completed")
                        : (bn ? "প্রোফাইল সম্পূর্ণ করো" : "Complete Profile"),
                null, false, false,
                () -> openEditProfile(hasPhone && !currentInstitution.isEmpty() ? "academic" : "personal"));
        addLiRow(bxQuick, R.drawable.ic_grid_white,
                bn ? "স্ট্রিক উইজেট যোগ করো" : "Add Streak Widget",
                null, true, false,
                () -> openSubPage(ProfileSubPageActivity.MODE_STREAK, null));
        menuContainer.addView(bxQuick);

        // Group 1: <h3>অ্যাকাউন্ট</h3>
        menuContainer.addView(createSectionH3(bn ? "অ্যাকাউন্ট" : "Account"));
        LinearLayout bxAccount = createBxCard();
        addLiRow(bxAccount, R.drawable.ic_profile,
                bn ? "ব্যক্তিগত তথ্য" : "Personal Info",
                hasPhone ? currentPhone : (bn ? "ফোন যোগ করো" : "Add phone"),
                false, false,
                () -> openEditProfile("personal"));
        String shortBatch = currentBatch.replace("2027", "27").replace("2028", "28").replace("2026", "26");
        addLiRow(bxAccount, R.drawable.ic_nav_courses,
                bn ? "একাডেমিক তথ্য" : "Academic Info",
                shortBatch, true, false,
                () -> openEditProfile("academic"));
        addLiRow(bxAccount, R.drawable.ic_user_plus_white,
                bn ? "অ্যাকাউন্ট লিঙ্কিং ও পাসওয়ার্ড" : "Account Linking & Password",
                null, true, false,
                () -> openEditProfile("linking"));
        addLiRow(bxAccount, R.drawable.ic_profile,
                bn ? "অ্যাভাটার এডিট" : "Edit Avatar",
                null, true, false,
                () -> startActivity(new Intent(requireContext(), AvatarEditorActivity.class)));
        menuContainer.addView(bxAccount);

        // Group 2: <h3>আমার Learnix</h3>
        menuContainer.addView(createSectionH3(bn ? "আমার Learnix" : "My Learnix"));
        LinearLayout bxLearnix = createBxCard();
        String subBadge = "PREMIUM+";
        if (dashboardData != null && dashboardData.subscription != null && dashboardData.subscription.activeTier != null) {
            String tier = dashboardData.subscription.activeTier;
            if (!"PREMIUM".equalsIgnoreCase(tier) && !"PAID_AD_FREE".equalsIgnoreCase(tier)) {
                subBadge = (dashboardData.enrolledCourses != null && !dashboardData.enrolledCourses.isEmpty())
                        ? "PREMIUM+"
                        : null;
            }
        }
        addLiRow(bxLearnix, R.drawable.ic_nav_courses,
                bn ? "সাবস্ক্রিপশন" : "Subscription",
                subBadge, false, false,
                () -> openSubPage(ProfileSubPageActivity.MODE_SUBSCRIPTION, null));
        addLiRow(bxLearnix, R.drawable.ic_exams,
                bn ? "হিস্ট্রি" : "History",
                null, true, false,
                () -> openSubPage(ProfileSubPageActivity.MODE_HISTORY, null));
        addLiRow(bxLearnix, R.drawable.ic_doc_sheet,
                bn ? "গিফট" : "Gift Code",
                null, true, false,
                () -> openSubPage(ProfileSubPageActivity.MODE_GIFT, null));
        menuContainer.addView(bxLearnix);

        // Group 3: <h3>আরও</h3>
        menuContainer.addView(createSectionH3(bn ? "আরও" : "More"));
        LinearLayout bxMore = createBxCard();
        addLiRow(bxMore, R.drawable.ic_settings,
                bn ? "অ্যাপ সেটিংস" : "App Settings",
                null, false, false,
                () -> openSubPage(ProfileSubPageActivity.MODE_APP_SETTINGS, null));
        addLiRow(bxMore, R.drawable.ic_profile,
                bn ? "অ্যাকাউন্ট ইনফো" : "Account Info",
                null, true, false,
                () -> openSubPage(ProfileSubPageActivity.MODE_ACCOUNT_INFO, null));
        addLiRow(bxMore, R.drawable.ic_comment_outline,
                bn ? "সাপোর্ট" : "Support",
                null, true, false,
                () -> openSubPage(ProfileSubPageActivity.MODE_SUPPORT, null));
        addLiRow(bxMore, R.drawable.ic_book_open,
                bn ? "আমাদের সম্পর্কে" : "About Us",
                null, true, false,
                () -> openSubPage(ProfileSubPageActivity.MODE_ABOUT, null));
        addLiRow(bxMore, R.drawable.ic_back,
                bn ? "লগ আউট" : "Log Out",
                null, true, false,
                () -> openSubPage(ProfileSubPageActivity.MODE_LOGOUT, null));
        addLiRow(bxMore, R.drawable.ic_delete,
                bn ? "অ্যাকাউন্ট ডিলিট" : "Delete Account",
                null, true, true,
                () -> openSubPage(ProfileSubPageActivity.MODE_DELETE_ACCOUNT, null));
        menuContainer.addView(bxMore);
    }

    private TextView createSectionH3(String title) {
        TextView h3 = new TextView(requireContext());
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        lp.topMargin = dp(12);
        lp.bottomMargin = dp(8);
        lp.setMarginStart(dp(4));
        h3.setLayoutParams(lp);
        h3.setText(title);
        h3.setTextColor(ContextCompat.getColor(requireContext(), R.color.text_muted));
        h3.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13f);
        h3.setTypeface(fontBnBold != null ? fontBnBold : Typeface.DEFAULT_BOLD);
        return h3;
    }

    private LinearLayout createBxCard() {
        LinearLayout bx = new LinearLayout(requireContext());
        bx.setOrientation(LinearLayout.VERTICAL);
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        lp.bottomMargin = dp(12);
        bx.setLayoutParams(lp);

        GradientDrawable bg = new GradientDrawable();
        bg.setCornerRadius(dp(22));
        bg.setColor(Color.parseColor(isDarkTheme ? "#1A1430" : "#FFFFFF"));
        bg.setStroke(dp(1), Color.parseColor(isDarkTheme ? "#2E2452" : "#ECE7F8"));
        bx.setBackground(bg);
        bx.setElevation(dp(2));
        return bx;
    }

    private void addLiRow(
            LinearLayout parent,
            @DrawableRes int iconRes,
            String title,
            @Nullable String pillBadge,
            boolean topDivider,
            boolean dangerRed,
            Runnable onClick
    ) {
        Context ctx = requireContext();
        if (topDivider) {
            View div = new View(ctx);
            div.setLayoutParams(new LinearLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT, dp(1)));
            div.setBackgroundColor(Color.parseColor(isDarkTheme ? "#261E45" : "#F0ECF9"));
            parent.addView(div);
        }

        LinearLayout li = new LinearLayout(ctx);
        li.setOrientation(LinearLayout.HORIZONTAL);
        li.setGravity(Gravity.CENTER_VERTICAL);
        li.setPadding(dp(14), dp(12), dp(14), dp(12));

        // .li i { width:40px; height:40px; border-radius:13px; color:#5b16d0; background:linear-gradient(145deg,#f4efff,#e6dcff) }
        FrameLayout iconBox = new FrameLayout(ctx);
        LinearLayout.LayoutParams ibLp = new LinearLayout.LayoutParams(dp(40), dp(40));
        ibLp.setMarginEnd(dp(12));
        iconBox.setLayoutParams(ibLp);

        GradientDrawable ibBg;
        if (dangerRed) {
            ibBg = new GradientDrawable();
            ibBg.setColor(Color.parseColor(isDarkTheme ? "#3B121E" : "#FDECEC"));
        } else {
            ibBg = new GradientDrawable(
                    GradientDrawable.Orientation.TL_BR,
                    isDarkTheme
                            ? new int[]{Color.parseColor("#2E2257"), Color.parseColor("#241945")}
                            : new int[]{Color.parseColor("#F4EFFF"), Color.parseColor("#E6DCFF")}
            );
        }
        ibBg.setCornerRadius(dp(13));
        iconBox.setBackground(ibBg);

        ImageView iv = new ImageView(ctx);
        iv.setLayoutParams(new FrameLayout.LayoutParams(dp(20), dp(20), Gravity.CENTER));
        iv.setImageResource(iconRes);
        iv.setColorFilter(dangerRed
                ? Color.parseColor("#DC2626")
                : Color.parseColor(isDarkTheme ? "#C4B5FD" : "#5B16D0"));
        iconBox.addView(iv);
        li.addView(iconBox);

        TextView tvTitle = new TextView(ctx);
        tvTitle.setLayoutParams(new LinearLayout.LayoutParams(
                0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f));
        tvTitle.setText(title);
        tvTitle.setTextColor(dangerRed
                ? Color.parseColor("#DC2626")
                : ContextCompat.getColor(ctx, R.color.text_primary));
        tvTitle.setTextSize(TypedValue.COMPLEX_UNIT_SP, 14f);
        tvTitle.setTypeface(fontBnBold != null ? fontBnBold : Typeface.DEFAULT_BOLD);
        tvTitle.setMaxLines(1);
        tvTitle.setEllipsize(TextUtils.TruncateAt.END);
        li.addView(tvTitle);

        if (pillBadge != null && !pillBadge.trim().isEmpty()) {
            TextView em = new TextView(ctx);
            LinearLayout.LayoutParams emLp = new LinearLayout.LayoutParams(
                    ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT);
            emLp.setMarginStart(dp(8));
            em.setLayoutParams(emLp);
            em.setText(pillBadge);
            em.setTextColor(Color.parseColor(isDarkTheme ? "#DDD6FE" : "#5B16D0"));
            em.setTextSize(TypedValue.COMPLEX_UNIT_SP, 10.5f);
            em.setTypeface(fontBold != null ? fontBold : Typeface.DEFAULT_BOLD);
            em.setPadding(dp(9), dp(4), dp(9), dp(4));
            GradientDrawable emBg = new GradientDrawable();
            emBg.setCornerRadius(dp(20));
            emBg.setColor(Color.parseColor(isDarkTheme ? "#2E2257" : "#EFE7FF"));
            em.setBackground(emBg);
            li.addView(em);
        }

        TextView chev = new TextView(ctx);
        chev.setText("›");
        chev.setTextColor(Color.parseColor("#B0A9C6"));
        chev.setTextSize(TypedValue.COMPLEX_UNIT_SP, 22f);
        chev.setPadding(dp(8), 0, dp(2), 0);
        li.addView(chev);

        li.setOnClickListener(v -> onClick.run());
        parent.addView(li);
    }

    private int dp(float value) {
        return Math.round(TypedValue.applyDimension(
                TypedValue.COMPLEX_UNIT_DIP, value, getResources().getDisplayMetrics()));
    }
}
