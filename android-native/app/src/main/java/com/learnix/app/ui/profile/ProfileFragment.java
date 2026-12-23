package com.learnix.app.ui.profile;

import android.app.AlertDialog;
import android.content.Intent;
import android.content.res.ColorStateList;
import android.graphics.Color;
import android.net.Uri;
import android.os.Bundle;
import android.text.InputType;
import android.view.LayoutInflater;
import android.view.View;
import android.view.ViewGroup;
import android.widget.Button;
import android.widget.EditText;
import android.widget.FrameLayout;
import android.widget.ImageButton;
import android.widget.ImageView;
import android.widget.LinearLayout;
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
import com.learnix.app.core.ThemeManager;
import com.learnix.app.core.UiInsets;
import com.learnix.app.data.Models;
import com.learnix.app.ui.MainActivity;
import com.learnix.app.ui.auth.AuthActivity;
import com.learnix.app.ui.notifications.NotificationsActivity;

import java.util.HashMap;
import java.util.Map;

public class ProfileFragment extends Fragment {
    private static final String[] AVATAR_PALETTE = {
            "#788B95", "#4F46E5", "#0EA5E9", "#10B981", "#F97316", "#EC4899", "#8B5CF6", "#334155"
    };
    private static final String[] BATCH_OPTIONS = {
            "এসএসসি ২০২৭", "এসএসসি ২০২৬", "এইচএসসি ২০২৬", "এইচএসসি ২০২৭", "অ্যাডমিশন"
    };

    private LinearLayout guestBox;
    private LinearLayout contentBox;
    private LinearLayout menuContainer;
    private View avatarWrap;
    private TextView tvAvatar;
    private LearnixAvatarView customAvatarView;
    private TextView tvName;
    private TextView tvBatch;
    private TextView tvProfileCompleteTitle;

    private Models.DashboardResponse dashboardData;
    private String currentPhone = "";
    private String currentBatch = "এসএসসি ২০২৭";
    private String currentAvatarColor = "#788B95";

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
        contentBox = view.findViewById(R.id.profileContentBox);
        menuContainer = view.findViewById(R.id.profileMenuContainer);
        avatarWrap = view.findViewById(R.id.profileAvatarWrap);
        tvAvatar = view.findViewById(R.id.tvProfileAvatar);
        customAvatarView = view.findViewById(R.id.customProfileAvatar);
        if (customAvatarView != null) customAvatarView.setCircular(true);
        tvName = view.findViewById(R.id.tvProfileName);
        tvBatch = view.findViewById(R.id.tvProfileBatch);
        tvProfileCompleteTitle = view.findViewById(R.id.tvProfileCompleteTitle);

        ImageButton btnBack = view.findViewById(R.id.btnProfileBack);
        ImageButton btnTheme = view.findViewById(R.id.btnProfileTheme);
        Button btnLogin = view.findViewById(R.id.btnProfileLogin);
        View cardStreakWidget = view.findViewById(R.id.cardStreakWidget);
        View cardProfileComplete = view.findViewById(R.id.cardProfileComplete);

        btnBack.setOnClickListener(v -> {
            if (getActivity() instanceof MainActivity) {
                getActivity().getOnBackPressedDispatcher().onBackPressed();
            }
        });
        boolean isDark = ThemeManager.isDarkMode(requireContext());
        btnTheme.setImageResource(isDark ? R.drawable.ic_sun : R.drawable.ic_moon);
        btnTheme.setOnClickListener(v -> {
            if (getActivity() != null) {
                boolean nextDark = ThemeManager.toggleTheme(getActivity());
                btnTheme.setImageResource(nextDark ? R.drawable.ic_sun : R.drawable.ic_moon);
            }
        });
        btnLogin.setOnClickListener(v -> startActivity(new Intent(requireContext(), AuthActivity.class)));

        View.OnClickListener openAvatarEditor = v ->
                startActivity(new Intent(requireContext(), AvatarEditorActivity.class));
        if (avatarWrap != null) avatarWrap.setOnClickListener(openAvatarEditor);
        tvAvatar.setOnClickListener(openAvatarEditor);
        tvBatch.setOnClickListener(v -> showPersonalInfoDialog());
        cardStreakWidget.setOnClickListener(v -> showInfoDialog(
                "স্ট্রিক উইজেট",
                "প্রতিদিন অন্তত ১টি লেসন বা মডেল টেস্ট সম্পন্ন করলে তোমার ডেইলি স্ট্রিক স্বয়ংক্রিয়ভাবে বাড়বে।"
        ));
        cardProfileComplete.setOnClickListener(v -> showPersonalInfoDialog());
    }

    @Override
    public void onResume() {
        super.onResume();
        refreshState();
    }

    private void refreshState() {
        Models.User user = ApiClient.getCachedUser();
        if (user == null) {
            guestBox.setVisibility(View.VISIBLE);
            contentBox.setVisibility(View.GONE);
            return;
        }
        guestBox.setVisibility(View.GONE);
        contentBox.setVisibility(View.VISIBLE);

        parseBioMeta(user.bio);

        String displayName = (user.fullName != null && !user.fullName.trim().isEmpty())
                ? user.fullName.trim()
                : "Learnix Student";
        tvName.setText(displayName);
        if (customAvatarView != null && AvatarConfig.isCustomAvatar(user.avatarUrl)) {
            customAvatarView.setAvatarConfig(AvatarConfig.parse(user.avatarUrl));
            customAvatarView.setVisibility(View.VISIBLE);
            tvAvatar.setVisibility(View.GONE);
        } else {
            if (customAvatarView != null) customAvatarView.setVisibility(View.GONE);
            tvAvatar.setVisibility(View.VISIBLE);
            tvAvatar.setText(displayName.substring(0, 1).toUpperCase());
            try {
                tvAvatar.setBackgroundTintList(ColorStateList.valueOf(Color.parseColor(currentAvatarColor)));
            } catch (Exception ignored) {
                tvAvatar.setBackgroundTintList(ColorStateList.valueOf(Color.parseColor("#788B95")));
            }
        }
        tvBatch.setText(currentBatch);

        boolean hasPhone = currentPhone != null && currentPhone.trim().length() >= 6;
        tvProfileCompleteTitle.setText(hasPhone ? "প্রোফাইল কমপ্লিট হয়েছে" : "প্রোফাইল কমপ্লিট না");

        renderMenuRows(user, hasPhone);

        ApiClient.get("/student/dashboard", Models.DashboardResponse.class, new ApiClient.Callback<Models.DashboardResponse>() {
            @Override
            public void onSuccess(Models.DashboardResponse data) {
                if (!isAdded()) return;
                dashboardData = data;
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

    private void parseBioMeta(@Nullable String bio) {
        currentPhone = "";
        currentBatch = "এসএসসি ২০২৭";
        currentAvatarColor = "#788B95";
        if (bio == null || bio.trim().isEmpty()) return;
        try {
            JsonObject obj = JsonParser.parseString(bio).getAsJsonObject();
            if (obj.has("phone") && !obj.get("phone").isJsonNull()) {
                currentPhone = obj.get("phone").getAsString();
            }
            if (obj.has("batch") && !obj.get("batch").isJsonNull()) {
                String b = obj.get("batch").getAsString().trim();
                if (!b.isEmpty()) currentBatch = b;
            }
            if (obj.has("avatarColor") && !obj.get("avatarColor").isJsonNull()) {
                String c = obj.get("avatarColor").getAsString().trim();
                if (c.startsWith("#")) currentAvatarColor = c;
            }
        } catch (Exception ignored) {
        }
    }

    private void renderMenuRows(Models.User user, boolean hasPhone) {
        menuContainer.removeAllViews();
        LayoutInflater inflater = LayoutInflater.from(requireContext());

        addMenuRow(inflater, "ব্যক্তিগত তথ্য", "#22C55E", R.drawable.ic_profile,
                hasPhone ? currentPhone : "+Add Phone number", this::showPersonalInfoDialog);

        addMenuRow(inflater, "অ্যাকাউন্ট পরিবর্তন", "#0EA5E9", R.drawable.ic_user_plus_white,
                hasPhone ? null : "+Add Phone number", this::showPersonalInfoDialog);

        addMenuRow(inflater, "অ্যাভাটার এডিট", "#EC4899", R.drawable.ic_profile,
                null, () -> startActivity(new Intent(requireContext(), AvatarEditorActivity.class)));

        addMenuRow(inflater, "হিস্ট্রি", "#22C55E", R.drawable.ic_exams,
                null, this::showHistoryDialog);

        addMenuRow(inflater, "আপগ্রেড", "#F97316", R.drawable.ic_courses,
                null, () -> Toast.makeText(requireContext(), "কোর্স ট্যাব থেকে প্রিমিয়াম কোর্স দেখো", Toast.LENGTH_SHORT).show());

        addMenuRow(inflater, "সাবস্ক্রিপশন", "#2563EB", R.drawable.ic_courses,
                null, this::showSubscriptionDialog);

        addMenuRow(inflater, "অ্যাক্টিভিটি", "#F97316", R.drawable.ic_exams,
                null, this::showActivityDialog);

        addMenuRow(inflater, "নোটিফিকেশনস", "#EF4444", R.drawable.ic_bell_custom,
                null, () -> startActivity(new Intent(requireContext(), NotificationsActivity.class)));

        addMenuRow(inflater, "হোয়াটসঅ্যাপ মেসেজ", "#22C55E", R.drawable.ic_bell_custom,
                null, () -> {
                    try {
                        startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse("https://wa.me/8801700000000")));
                    } catch (Exception e) {
                        Toast.makeText(requireContext(), "হোয়াটসঅ্যাপ ওপেন করা যায়নি", Toast.LENGTH_SHORT).show();
                    }
                });

        addMenuRow(inflater, "রিপোর্টেড প্রশ্ন", "#EF4444", R.drawable.ic_exams,
                null, () -> showInfoDialog("রিপোর্টেড প্রশ্ন", "তুমি এখনো কোনো প্রশ্ন রিপোর্ট করোনি।"));

        addMenuRow(inflater, "গিফট", "#F97316", R.drawable.ic_courses,
                null, this::showGiftDialog);

        addMenuRow(inflater, "সাপোর্ট", "#22C55E", R.drawable.ic_bell_custom,
                null, () -> showInfoDialog("সাপোর্ট", "Learnix হেল্প ডেস্ক\nইমেইল: support@learnix.app\nসময়: প্রতিদিন সকাল ৯টা - রাত ১০টা"));

        addMenuRow(inflater, "আমাদের সম্পর্কে", "#A855F7", R.drawable.ic_learnix_logo,
                null, () -> showInfoDialog("আমাদের সম্পর্কে", "Learnix EdTech — এসএসসি ও আধুনিক শিক্ষার্থীদের জন্য প্রিমিয়াম ভিডিও লেসন, স্মার্ট প্রশ্নব্যাংক ও মডেল টেস্ট প্ল্যাটফর্ম।"));

        addMenuRow(inflater, "নীতিমালা", "#EC4899", R.drawable.ic_lock,
                null, () -> showInfoDialog("নীতিমালা", "Learnix প্ল্যাটফর্মের সকল ভিডিও লেসন ও প্রশ্নব্যাংক শুধুমাত্র নিবন্ধিত শিক্ষার্থীর ব্যক্তিগত পড়াশোনার জন্য।"));

        addMenuRow(inflater, "গোপনীয়তা নীতি", "#06B6D4", R.drawable.ic_lock,
                null, () -> showInfoDialog("গোপনীয়তা নীতি", "তোমার অ্যাকাউন্ট তথ্য, ইমেইল এবং শেখার অগ্রগতি নিরাপদভাবে সংরক্ষিত থাকে।"));

        addMenuRow(inflater, "অ্যাপ সেটিংস", "#14B8A6", R.drawable.ic_settings,
                null, () -> showInfoDialog(
                        "অ্যাপ সেটিংস",
                        "থিম: " + (ThemeManager.isDarkMode(requireContext()) ? "ডার্ক" : "লাইট (হোয়াইট)")
                                + "\nঅ্যাপ ভার্সন: v" + BuildConfig.VERSION_NAME
                ));

        addMenuRow(inflater, "অ্যাকাউন্ট ইনফো", "#3B82F6", R.drawable.ic_profile,
                null, () -> showInfoDialog(
                        "অ্যাকাউন্ট ইনফো",
                        "নাম: " + (user.fullName != null ? user.fullName : "-")
                                + "\nইমেইল: " + (user.email != null ? user.email : "-")
                                + "\nব্যাচ: " + currentBatch
                                + "\nফোন: " + (hasPhone ? currentPhone : "যুক্ত করা হয়নি")
                ));

        addMenuRow(inflater, "অ্যাকাউন্ট ডিলিট", "#EF4444", R.drawable.ic_lock,
                null, this::confirmDeleteAccount);

        addMenuRow(inflater, "লগ আউট", "#64748B", R.drawable.ic_back,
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

    private void showPersonalInfoDialog() {
        Models.User user = ApiClient.getCachedUser();
        if (user == null) return;

        LinearLayout form = new LinearLayout(requireContext());
        form.setOrientation(LinearLayout.VERTICAL);
        form.setPadding(48, 28, 48, 12);

        EditText etName = new EditText(requireContext());
        etName.setHint("তোমার নাম");
        etName.setText(user.fullName != null ? user.fullName : "");
        form.addView(etName);

        EditText etPhone = new EditText(requireContext());
        etPhone.setHint("ফোন নম্বর (01XXXXXXXXX)");
        etPhone.setInputType(InputType.TYPE_CLASS_PHONE);
        etPhone.setText(currentPhone);
        form.addView(etPhone);

        EditText etBatch = new EditText(requireContext());
        etBatch.setHint("ব্যাচ (যেমন: এসএসসি ২০২৭)");
        etBatch.setText(currentBatch);
        form.addView(etBatch);

        new AlertDialog.Builder(requireContext())
                .setTitle("ব্যক্তিগত তথ্য")
                .setView(form)
                .setNegativeButton("বাতিল", null)
                .setPositiveButton("সংরক্ষণ", (d, w) -> {
                    String nextName = etName.getText().toString().trim();
                    String nextPhone = etPhone.getText().toString().trim();
                    String nextBatch = etBatch.getText().toString().trim();
                    saveProfileToBackend(
                            nextName.isEmpty() ? user.fullName : nextName,
                            nextPhone,
                            nextBatch.isEmpty() ? BATCH_OPTIONS[0] : nextBatch,
                            currentAvatarColor
                    );
                })
                .show();
    }

    private void showAvatarDialog() {
        String[] colorLabels = {"স্লেট গ্রে", "ইন্ডিগো", "স্কাই ব্লু", "সবুজ", "কমলা", "গোলাপি", "বেগুনি", "ডার্ক স্লেট"};
        new AlertDialog.Builder(requireContext())
                .setTitle("অ্যাভাটার রঙ বাছাই করো")
                .setItems(colorLabels, (d, which) -> {
                    Models.User user = ApiClient.getCachedUser();
                    if (user == null) return;
                    saveProfileToBackend(user.fullName, currentPhone, currentBatch, AVATAR_PALETTE[which]);
                })
                .show();
    }

    private void saveProfileToBackend(String fullName, String phone, String batch, String avatarColor) {
        JsonObject meta = new JsonObject();
        meta.addProperty("phone", phone != null ? phone : "");
        meta.addProperty("batch", batch != null && !batch.isEmpty() ? batch : "এসএসসি ২০২৭");
        meta.addProperty("avatarColor", avatarColor != null ? avatarColor : "#788B95");

        Map<String, Object> body = new HashMap<>();
        body.put("fullName", fullName != null && !fullName.trim().isEmpty() ? fullName.trim() : "Learnix Student");
        body.put("bio", meta.toString());

        ApiClient.patch("/auth/me", body, Models.MeResponse.class, new ApiClient.Callback<Models.MeResponse>() {
            @Override
            public void onSuccess(Models.MeResponse resp) {
                if (!isAdded()) return;
                if (resp != null && resp.user != null) {
                    ApiClient.saveSession(resp.user, null);
                }
                Toast.makeText(requireContext(), "প্রোফাইল আপডেট হয়েছে।", Toast.LENGTH_SHORT).show();
                refreshState();
            }

            @Override
            public void onError(String message, int statusCode) {
                if (!isAdded()) return;
                Toast.makeText(requireContext(), message, Toast.LENGTH_SHORT).show();
            }
        });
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

    private void showSubscriptionDialog() {
        if (dashboardData == null || dashboardData.enrolledCourses == null || dashboardData.enrolledCourses.isEmpty()) {
            showInfoDialog("সাবস্ক্রিপশন", "এখনো কোনো কোর্সে এনরোল করা নেই।");
            return;
        }
        StringBuilder sb = new StringBuilder();
        for (Models.EnrolledCourseItem c : dashboardData.enrolledCourses) {
            sb.append("• ").append(c.title).append(" (").append(c.progressPercent).append("%)\n");
        }
        showInfoDialog("সাবস্ক্রিপশন ও এনরোল্ড কোর্স", sb.toString().trim());
    }

    private void showActivityDialog() {
        if (dashboardData == null || dashboardData.stats == null) {
            showInfoDialog("অ্যাক্টিভিটি", "কোনো অ্যাক্টিভিটি ডেটা এখনো লোড হয়নি।");
            return;
        }
        String msg = "এনরোল্ড কোর্স: " + dashboardData.stats.enrolledCourses
                + "\nসম্পন্ন লেসন: " + dashboardData.stats.completedLessons
                + "\nমোট পরীক্ষা: " + dashboardData.stats.examsTaken
                + "\nগড় স্কোর: " + dashboardData.stats.averageExamScore + "%";
        showInfoDialog("অ্যাক্টিভিটি", msg);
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
