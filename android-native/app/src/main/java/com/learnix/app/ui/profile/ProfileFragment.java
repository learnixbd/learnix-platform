package com.learnix.app.ui.profile;

import android.app.AlertDialog;
import android.content.Intent;
import android.content.res.ColorStateList;
import android.graphics.Color;
import android.os.Bundle;
import android.view.LayoutInflater;
import android.view.View;
import android.view.ViewGroup;
import android.widget.Button;
import android.widget.EditText;
import android.widget.FrameLayout;
import android.widget.ImageButton;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;
import android.widget.Toast;

import androidx.annotation.DrawableRes;
import androidx.annotation.NonNull;
import androidx.annotation.Nullable;
import androidx.fragment.app.Fragment;

import com.google.gson.JsonObject;
import com.google.gson.JsonParser;
import com.learnix.app.BuildConfig;
import com.learnix.app.R;
import com.learnix.app.core.ApiClient;
import com.learnix.app.core.SoundManager;
import com.learnix.app.core.ThemeManager;
import com.learnix.app.core.UiInsets;
import com.learnix.app.data.Models;
import com.learnix.app.ui.MainActivity;
import com.learnix.app.ui.auth.AuthActivity;

public class ProfileFragment extends Fragment {
    private static final String STATE_SCROLL_Y = "profile_scroll_y";
    private static Models.DashboardResponse sLastDashboardCache;

    private ScrollView profileScrollView;
    private LinearLayout guestBox;
    private LinearLayout contentBox;
    private LinearLayout menuContainer;
    private View avatarWrap;
    private TextView tvAvatar;
    private ImageView ivProfilePhoto;
    private LearnixAvatarView customAvatarView;
    private TextView tvName;
    private TextView tvBatch;
    private TextView tvProfileCompleteTitle;
    private TextView tvWalletAmount;
    private TextView tvReferCodeHint;

    private Models.DashboardResponse dashboardData;
    private String currentPhone = "";
    private String currentBatch = "এসএসসি ২০২৭";
    private String currentInstitution = "";
    private String currentAvatarColor = "#7C5CFA";

    @Nullable
    @Override
    public View onCreateView(@NonNull LayoutInflater inflater, @Nullable ViewGroup container, @Nullable Bundle savedInstanceState) {
        return inflater.inflate(R.layout.fragment_profile, container, false);
    }

    @Override
    public void onViewCreated(@NonNull View view, @Nullable Bundle savedInstanceState) {
        super.onViewCreated(view, savedInstanceState);
        UiInsets.applyTopInset(view.findViewById(R.id.profileTopBar));

        guestBox = view.findViewById(R.id.profileGuestBox);
        profileScrollView = view.findViewById(R.id.profileScrollView);
        contentBox = view.findViewById(R.id.profileContentBox);
        menuContainer = view.findViewById(R.id.profileMenuContainer);
        avatarWrap = view.findViewById(R.id.profileAvatarWrap);
        tvAvatar = view.findViewById(R.id.tvProfileAvatar);
        ivProfilePhoto = view.findViewById(R.id.ivProfilePhoto);
        customAvatarView = view.findViewById(R.id.customProfileAvatar);
        if (customAvatarView != null) customAvatarView.setCircular(true);
        tvName = view.findViewById(R.id.tvProfileName);
        tvBatch = view.findViewById(R.id.tvProfileBatch);
        tvProfileCompleteTitle = view.findViewById(R.id.tvProfileCompleteTitle);
        tvWalletAmount = view.findViewById(R.id.tvProfileWalletAmount);
        tvReferCodeHint = view.findViewById(R.id.tvProfileReferCodeHint);

        View cardWalletBalance = view.findViewById(R.id.cardProfileWalletBalance);
        View cardReferEarn = view.findViewById(R.id.cardProfileReferEarn);
        if (cardWalletBalance != null) {
            cardWalletBalance.setOnClickListener(v -> openWalletCenter("balance"));
        }
        if (cardReferEarn != null) {
            cardReferEarn.setOnClickListener(v -> openWalletCenter("refer"));
        }

        ImageButton btnBack = view.findViewById(R.id.btnProfileBack);
        ImageButton btnTheme = view.findViewById(R.id.btnProfileTheme);
        Button btnLogin = view.findViewById(R.id.btnProfileLogin);
        View cardStreakWidget = view.findViewById(R.id.cardStreakWidget);
        View cardProfileComplete = view.findViewById(R.id.cardProfileComplete);
        View rowLinkAccount = view.findViewById(R.id.rowProfileLinkAccount);
        if (rowLinkAccount != null) {
            rowLinkAccount.setOnClickListener(v -> openEditProfile("linking"));
        }

        btnBack.setOnClickListener(v -> {
            if (getActivity() instanceof MainActivity) {
                getActivity().getOnBackPressedDispatcher().onBackPressed();
            }
        });
        boolean isDark = ThemeManager.isDarkMode(requireContext());
        btnTheme.setImageResource(isDark ? R.drawable.ic_moon : R.drawable.ic_sun);
        if (ThemeManager.consumeIconAnimationFlag()) {
            btnTheme.setRotation(isDark ? -65f : 65f);
            btnTheme.setScaleX(0.78f);
            btnTheme.setScaleY(0.78f);
            btnTheme.animate()
                    .rotation(0f)
                    .scaleX(1f)
                    .scaleY(1f)
                    .setDuration(360L)
                    .start();
        }
        btnTheme.setOnClickListener(v -> {
            if (getActivity() != null) {
                ThemeManager.toggleTheme(getActivity(), v);
            }
        });
        btnLogin.setOnClickListener(v -> startActivity(new Intent(requireContext(), AuthActivity.class)));

        View.OnClickListener openPersonalTab = v -> openEditProfile("personal");
        if (avatarWrap != null) avatarWrap.setOnClickListener(openPersonalTab);
        tvAvatar.setOnClickListener(openPersonalTab);
        if (ivProfilePhoto != null) ivProfilePhoto.setOnClickListener(openPersonalTab);
        tvBatch.setOnClickListener(v -> openEditProfile("academic"));
        cardStreakWidget.setOnClickListener(v -> showInfoDialog(
                "স্ট্রিক উইজেট",
                "প্রতিদিন অন্তত ১টি লেসন বা মডেল টেস্ট সম্পন্ন করলে তোমার ডেইলি স্ট্রিক স্বয়ংক্রিয়ভাবে বাড়বে।"
        ));
        cardProfileComplete.setOnClickListener(v -> {
            boolean hasPh = currentPhone != null && currentPhone.trim().length() >= 10;
            openEditProfile(hasPh && !currentInstitution.isEmpty() ? "academic" : "personal");
        });

        // Synchronously hydrate cached profile UI before first draw so circular theme reveal has 0ms blank layout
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
            ProfileSubPageActivity.loadAvatarImageInto(ivProfilePhoto, user.avatarUrl, 0);
        } else {
            if (customAvatarView != null) customAvatarView.setVisibility(View.GONE);
            if (ivProfilePhoto != null) ivProfilePhoto.setVisibility(View.GONE);
            tvAvatar.setVisibility(View.VISIBLE);
            tvAvatar.setText(displayName.substring(0, 1).toUpperCase());
            try {
                tvAvatar.setBackgroundTintList(ColorStateList.valueOf(Color.parseColor(currentAvatarColor)));
            } catch (Exception ignored) {
                tvAvatar.setBackgroundTintList(ColorStateList.valueOf(Color.parseColor("#7C5CFA")));
            }
        }
        tvBatch.setText(currentBatch);

        boolean hasPhone = currentPhone != null && currentPhone.trim().length() >= 10;
        tvProfileCompleteTitle.setText(hasPhone && !currentInstitution.isEmpty()
                ? "প্রোফাইল কমপ্লিট হয়েছে"
                : "প্রোফাইল সম্পূর্ণ করো");

        renderMenuRows(hasPhone);
        return true;
    }

    private void refreshState() {
        if (!hydrateCachedProfileUi()) {
            return;
        }
        final boolean hasPhone = currentPhone != null && currentPhone.trim().length() >= 10;

        ApiClient.get("/student/dashboard", Models.DashboardResponse.class, new ApiClient.Callback<Models.DashboardResponse>() {
            @Override
            public void onSuccess(Models.DashboardResponse data) {
                if (!isAdded()) return;
                dashboardData = data;
                sLastDashboardCache = data;
                renderMenuRows(hasPhone);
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
                : "এসএসসি ২০২৭";
        currentInstitution = "";
        currentAvatarColor = "#7C5CFA";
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

    /**
     * Renders the streamlined premium menu with আপগ্রেড, অ্যাক্টিভিটি, নোটিফিকেশনস,
     * হোয়াটসঅ্যাপ মেসেজ, রিপোর্টেড প্রশ্ন, নীতিমালা, and গোপনীয়তা নীতি removed.
     */
    private void renderMenuRows(boolean hasPhone) {
        menuContainer.removeAllViews();
        LayoutInflater inflater = LayoutInflater.from(requireContext());
        boolean bn = "bn".equals(SoundManager.getLanguage(requireContext()));

        addMenuRow(inflater, bn ? "ব্যক্তিগত তথ্য" : "Personal Info", "#10B981", R.drawable.ic_profile,
                hasPhone ? currentPhone : "+Add Phone number", () -> openEditProfile("personal"));

        addMenuRow(inflater, bn ? "একাডেমিক তথ্য" : "Academic Info", "#6366F1", R.drawable.ic_courses,
                currentBatch, () -> openEditProfile("academic"));

        addMenuRow(inflater, bn ? "অ্যাকাউন্ট লিঙ্কিং ও পাসওয়ার্ড" : "Account Linking & Password", "#0EA5E9", R.drawable.ic_user_plus_white,
                null, () -> openEditProfile("linking"));

        addMenuRow(inflater, bn ? "অ্যাভাটার এডিট" : "Avatar Studio", "#EC4899", R.drawable.ic_profile,
                null, () -> startActivity(new Intent(requireContext(), AvatarEditorActivity.class)));

        addMenuRow(inflater, bn ? "রেফার প্রোগ্রাম" : "Refer Program", "#1570EF", R.drawable.ic_user_plus_white,
                null, () -> openWalletCenter("refer"));

        addMenuRow(inflater, bn ? "ব্যালেন্স কার্ড" : "Balance Card", "#059669", R.drawable.ic_courses,
                null, () -> openWalletCenter("balance"));

        String subBadge = null;
        if (dashboardData != null && dashboardData.subscription != null) {
            String tier = dashboardData.subscription.activeTier;
            if ("PREMIUM".equals(tier) || "PAID_AD_FREE".equals(tier)) {
                subBadge = "PREMIUM+";
            }
        }
        addMenuRow(inflater, bn ? "সাবস্ক্রিপশন" : "Subscription", "#7C3AED", R.drawable.ic_courses,
                subBadge, () -> openSubPage(ProfileSubPageActivity.MODE_SUBSCRIPTION, null));

        addMenuRow(inflater, bn ? "হিস্ট্রি" : "Exam History", "#22C55E", R.drawable.ic_exams,
                null, this::showHistoryDialog);

        addMenuRow(inflater, bn ? "গিফট" : "Gift & Promo Code", "#F97316", R.drawable.ic_courses,
                null, this::showGiftDialog);

        addMenuRow(inflater, bn ? "অ্যাপ সেটিংস" : "App Settings", "#14B8A6", R.drawable.ic_settings,
                null, () -> openSubPage(ProfileSubPageActivity.MODE_APP_SETTINGS, null));

        addMenuRow(inflater, bn ? "অ্যাকাউন্ট ইনফো" : "Account Info", "#2563EB", R.drawable.ic_profile,
                null, () -> openSubPage(ProfileSubPageActivity.MODE_ACCOUNT_INFO, null));

        addMenuRow(inflater, bn ? "সাপোর্ট" : "Support", "#059669", R.drawable.ic_bell_custom,
                null, () -> showInfoDialog("সাপোর্ট", "Learnix হেল্প ডেস্ক\nইমেইল: support@learnix.app\nসময়: প্রতিদিন সকাল ৯টা - রাত ১০টা"));

        addMenuRow(inflater, bn ? "আমাদের সম্পর্কে" : "About Learnix", "#A855F7", R.drawable.ic_learnix_logo,
                null, () -> showInfoDialog("আমাদের সম্পর্কে", "Learnix EdTech (v" + BuildConfig.VERSION_NAME + ") — আধুনিক শিক্ষার্থীদের জন্য প্রিমিয়াম ভিডিও লেসন, স্মার্ট প্রশ্নব্যাংক ও মডেল টেস্ট প্ল্যাটফর্ম।"));

        addMenuRow(inflater, bn ? "অ্যাকাউন্ট ডিলিট" : "Delete Account", "#EF4444", R.drawable.ic_lock,
                null, this::confirmDeleteAccount);

        addMenuRow(inflater, bn ? "লগ আউট" : "Sign Out", "#64748B", R.drawable.ic_back,
                null, this::logout);
    }

    private void addMenuRow(
            LayoutInflater inflater,
            String title,
            String bgHex,
            @DrawableRes int iconRes,
            @Nullable String badgeText,
            Runnable onClick
    ) {
        View row = inflater.inflate(R.layout.item_profile_menu_row, menuContainer, false);
        FrameLayout iconBox = row.findViewById(R.id.rowIconBox);
        ImageView iconImage = row.findViewById(R.id.rowIconImage);
        TextView tvTitle = row.findViewById(R.id.rowTitle);
        TextView tvBadge = row.findViewById(R.id.rowBadge);
        View rowRoot = row.findViewById(R.id.rowRoot);

        iconBox.setBackgroundTintList(ColorStateList.valueOf(Color.parseColor(bgHex)));
        iconImage.setImageResource(iconRes);
        tvTitle.setText(title);

        if (badgeText != null && !badgeText.isEmpty()) {
            tvBadge.setVisibility(View.VISIBLE);
            tvBadge.setText(badgeText);
        } else {
            tvBadge.setVisibility(View.GONE);
        }

        rowRoot.setOnClickListener(v -> onClick.run());
        menuContainer.addView(row);
    }

    private void showHistoryDialog() {
        if (dashboardData == null || dashboardData.stats == null) {
            showInfoDialog("হিস্ট্রি", "এখনো কোনো পরীক্ষার হিস্ট্রি পাওয়া যায়নি।");
            return;
        }
        String msg = "মোট সম্পন্ন লেসন: " + dashboardData.stats.completedLessons
                + "\nমোট পরীক্ষা: " + dashboardData.stats.examsTaken
                + "\nগড় স্কোর: " + dashboardData.stats.averageExamScore + "%";
        showInfoDialog("হিস্ট্রি", msg);
    }

    private void showGiftDialog() {
        EditText input = new EditText(requireContext());
        input.setHint("কুপন কোড লিখো (যেমন: LEARNIX2026)");
        new AlertDialog.Builder(requireContext())
                .setTitle("গিফট / কুপন কোড")
                .setView(input)
                .setNegativeButton("বাতিল", null)
                .setPositiveButton("যাচাই করো", (d, w) -> {
                    String code = input.getText().toString().trim();
                    if (!code.isEmpty()) {
                        Toast.makeText(requireContext(), "কুপন কোডটি কোর্স এনরোল করার সময় ব্যবহার করো।", Toast.LENGTH_SHORT).show();
                    }
                })
                .show();
    }

    private void confirmDeleteAccount() {
        new AlertDialog.Builder(requireContext())
                .setTitle("অ্যাকাউন্ট ডিলিট")
                .setMessage("তুমি কি নিশ্চিত যে তোমার Learnix অ্যাকাউন্টটি নিষ্ক্রিয় করতে চাও?")
                .setNegativeButton("বাতিল", null)
                .setPositiveButton("ডিলিট করো", (d, w) ->
                        ApiClient.delete("/auth/me", Void.class, new ApiClient.Callback<Void>() {
                            @Override
                            public void onSuccess(Void data) {
                                ApiClient.clearSession();
                                if (isAdded()) {
                                    Toast.makeText(requireContext(), "অ্যাকাউন্ট নিষ্ক্রিয় হয়েছে।", Toast.LENGTH_SHORT).show();
                                    refreshState();
                                }
                            }

                            @Override
                            public void onError(String message, int statusCode) {
                                if (isAdded()) {
                                    Toast.makeText(requireContext(), message, Toast.LENGTH_SHORT).show();
                                }
                            }
                        })
                )
                .show();
    }

    private void showInfoDialog(String title, String message) {
        new AlertDialog.Builder(requireContext())
                .setTitle(title)
                .setMessage(message)
                .setPositiveButton("ঠিক আছে", null)
                .show();
    }

    private void logout() {
        ApiClient.post("/auth/logout", null, Void.class, new ApiClient.Callback<Void>() {
            @Override
            public void onSuccess(Void data) {
                ApiClient.clearSession();
                if (isAdded()) {
                    Toast.makeText(requireContext(), "লগ আউট সফল হয়েছে।", Toast.LENGTH_SHORT).show();
                    redirectToLoginGate();
                }
            }

            @Override
            public void onError(String message, int statusCode) {
                ApiClient.clearSession();
                if (isAdded()) redirectToLoginGate();
            }
        });
    }

    private void redirectToLoginGate() {
        Intent intent = new Intent(requireContext(), AuthActivity.class);
        intent.putExtra(AuthActivity.EXTRA_FORCE_GATE, true);
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TASK);
        startActivity(intent);
        if (getActivity() != null) {
            getActivity().finish();
        }
    }
}
