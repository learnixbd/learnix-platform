package com.learnix.app.ui.profile;

import android.app.AlertDialog;
import android.app.DatePickerDialog;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Context;
import android.content.Intent;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.graphics.drawable.LayerDrawable;
import android.net.Uri;
import android.os.Bundle;
import android.text.Editable;
import android.text.InputType;
import android.text.TextWatcher;
import android.text.method.HideReturnsTransformationMethod;
import android.text.method.PasswordTransformationMethod;
import android.util.Base64;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.widget.Button;
import android.widget.EditText;
import android.widget.FrameLayout;
import android.widget.HorizontalScrollView;
import android.widget.ImageButton;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.ProgressBar;
import android.widget.ScrollView;
import android.widget.TextView;
import android.widget.Toast;

import androidx.activity.result.ActivityResultLauncher;
import androidx.activity.result.contract.ActivityResultContracts;
import androidx.annotation.DrawableRes;
import androidx.annotation.Nullable;
import androidx.appcompat.app.AppCompatActivity;
import androidx.appcompat.widget.SwitchCompat;

import com.bumptech.glide.Glide;
import com.bumptech.glide.load.resource.bitmap.CenterCrop;
import com.bumptech.glide.load.resource.bitmap.RoundedCorners;
import com.google.gson.JsonObject;
import com.google.gson.JsonParser;
import com.learnix.app.BuildConfig;
import com.learnix.app.LearnixNativeCore;
import com.learnix.app.R;
import com.learnix.app.core.ApiClient;
import com.learnix.app.core.ForceUpdateManager;
import com.learnix.app.core.SoundManager;
import com.learnix.app.core.ThemeManager;
import com.learnix.app.core.UiInsets;
import com.learnix.app.data.Models;
import com.learnix.app.ui.course.CourseDetailActivity;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.text.SimpleDateFormat;
import java.util.Calendar;
import java.util.Date;
import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.TimeZone;

/**
 * Dedicated premium native sub-screen activity for Profile:
 * - MODE_EDIT_PROFILE (4 tabs: ব্যক্তিগত তথ্য, একাডেমিক তথ্য, অ্যাকাউন্ট লিঙ্কিং, পাসওয়ার্ড পরিবর্তন)
 * - MODE_SUBSCRIPTION (Royal Purple-Magenta PREMIUM+ card & real subscription history)
 * - MODE_APP_SETTINGS (Language, Theme, Sound toggle, Correct & Wrong Answer sound presets)
 * - MODE_ACCOUNT_INFO (Support-ready Account Info rows with per-row & copy-all actions)
 */
public class ProfileSubPageActivity extends AppCompatActivity {
    public static final String EXTRA_MODE = "extra_mode";
    public static final String EXTRA_TAB = "extra_tab";

    public static final String MODE_EDIT_PROFILE = "edit_profile";
    public static final String MODE_SUBSCRIPTION = "subscription";
    public static final String MODE_APP_SETTINGS = "app_settings";
    public static final String MODE_ACCOUNT_INFO = "account_info";

    private static final String[] LEVEL_OPTIONS = {
            "এসএসসি", "এইচএসসি", "অ্যাডমিশন", "নবম শ্রেণি", "অষ্টম শ্রেণি", "সপ্তম শ্রেণি", "ষষ্ঠ শ্রেণি"
    };
    private static final String[] GROUP_OPTIONS = {
            "বিজ্ঞান", "মানবিক", "ব্যবসায় শিক্ষা", "সাধারণ"
    };
    private static final String[] BATCH_OPTIONS = {
            "এসএসসি ২০২৭", "এসএসসি ২০২৮", "এসএসসি ২০২৬",
            "এইচএসসি ২০২৭", "এইচএসসি ২০২৮", "এইচএসসি ২০২৬",
            "অ্যাডমিশন", "Class 9", "Class 8", "Class 7", "Class 6"
    };
    private static final String[] GENDER_OPTIONS = {"ছাত্র", "ছাত্রী"};
    private static final String[] BN_DIGITS = {"০", "১", "২", "৩", "৪", "৫", "৬", "৭", "৮", "৯"};
    private static final String[] BN_MONTHS = {
            "জানুয়ারি", "ফেব্রুয়ারি", "মার্চ", "এপ্রিল", "মে", "জুন",
            "জুলাই", "আগস্ট", "সেপ্টেম্বর", "অক্টোবর", "নভেম্বর", "ডিসেম্বর"
    };

    private boolean isDark;
    private String mode = MODE_EDIT_PROFILE;
    private String activeTab = "personal";

    // Parsed profile state
    private String fullNameVal = "";
    private String dobVal = "";
    private String genderVal = "ছাত্র";
    private String avatarUrlVal = null;
    private String avatarColorVal = "#7C5CFA";
    private String institutionVal = "";
    private String levelVal = "এসএসসি";
    private String groupVal = "বিজ্ঞান";
    private String batchVal = "এসএসসি ২০২৭";
    private String phoneVal = "";
    private String facebookIdVal = "";
    private String newPasswordVal = "";
    private String confirmPasswordVal = "";
    private boolean showFbInput = false;
    private boolean saving = false;

    private LinearLayout rootBodyContainer;
    private FrameLayout avatarPreviewContainer;
    private Button btnBottomConfirm;

    private final ActivityResultLauncher<String> pickPhotoLauncher =
            registerForActivityResult(new ActivityResultContracts.GetContent(), this::handlePickedPhotoUri);

    @Override
    protected void onCreate(@Nullable Bundle savedInstanceState) {
        ThemeManager.applySavedTheme(this);
        super.onCreate(savedInstanceState);
        UiInsets.setupEdgeToEdge(this);
        LearnixNativeCore.verifyOrDie(this, BuildConfig.DEBUG);
        ForceUpdateManager.setCurrentActivity(this);

        isDark = ThemeManager.isDarkMode(this);
        if (getIntent() != null) {
            String m = getIntent().getStringExtra(EXTRA_MODE);
            if (m != null && !m.isEmpty()) mode = m;
            String t = getIntent().getStringExtra(EXTRA_TAB);
            if (t != null && !t.isEmpty()) activeTab = t;
        }

        Models.User user = ApiClient.getCachedUser();
        if (user == null) {
            finish();
            return;
        }
        hydrateFromUser(user);
        buildRootScaffold();
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (MODE_EDIT_PROFILE.equals(mode)) {
            Models.User latest = ApiClient.getCachedUser();
            if (latest != null && latest.avatarUrl != null && AvatarConfig.isCustomAvatar(latest.avatarUrl)) {
                avatarUrlVal = latest.avatarUrl;
                if (avatarPreviewContainer != null) {
                    populateAvatarPreview(avatarPreviewContainer);
                }
            }
        }
    }

    private void hydrateFromUser(Models.User user) {
        fullNameVal = user.fullName != null ? user.fullName : "";
        avatarUrlVal = user.avatarUrl;
        if (user.academicProfile != null) {
            if (notEmpty(user.academicProfile.level)) levelVal = user.academicProfile.level;
            else if (notEmpty(user.academicProfile.stream)) levelVal = user.academicProfile.stream;
            if (notEmpty(user.academicProfile.group)) groupVal = user.academicProfile.group;
            if (notEmpty(user.academicProfile.batch)) batchVal = user.academicProfile.batch;
        }
        if (user.bio != null && !user.bio.trim().isEmpty()) {
            try {
                JsonObject obj = JsonParser.parseString(user.bio).getAsJsonObject();
                phoneVal = optStr(obj, "phone", phoneVal);
                batchVal = optStr(obj, "batch", batchVal);
                avatarColorVal = optStr(obj, "avatarColor", avatarColorVal);
                dobVal = optStr(obj, "dob", dobVal);
                genderVal = optStr(obj, "gender", genderVal);
                institutionVal = optStr(obj, "institution", institutionVal);
                levelVal = optStr(obj, "level", levelVal);
                groupVal = optStr(obj, "group", groupVal);
                facebookIdVal = optStr(obj, "facebookId", facebookIdVal);
            } catch (Exception ignored) {
            }
        }
    }

    private void buildRootScaffold() {
        int pageBg = isDark ? Color.parseColor("#0B1120") : Color.parseColor("#F8FAFC");
        int textPrimary = isDark ? Color.parseColor("#F8FAFC") : Color.parseColor("#0F172A");

        LinearLayout screen = new LinearLayout(this);
        screen.setOrientation(LinearLayout.VERTICAL);
        screen.setBackgroundColor(pageBg);
        screen.setLayoutParams(new ViewGroup.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT
        ));

        // Top Bar
        LinearLayout topBar = new LinearLayout(this);
        topBar.setOrientation(LinearLayout.HORIZONTAL);
        topBar.setGravity(Gravity.CENTER_VERTICAL);
        topBar.setBackgroundColor(pageBg);
        topBar.setPadding(dp(12), dp(10), dp(16), dp(10));
        UiInsets.applyTopInset(topBar);

        ImageButton btnBack = new ImageButton(this);
        btnBack.setImageResource(R.drawable.ic_back);
        btnBack.setColorFilter(textPrimary);
        btnBack.setBackground(null);
        btnBack.setPadding(dp(8), dp(8), dp(8), dp(8));
        btnBack.setOnClickListener(v -> finish());
        topBar.addView(btnBack, new LinearLayout.LayoutParams(dp(40), dp(40)));

        TextView tvHeaderTitle = new TextView(this);
        tvHeaderTitle.setText(resolveHeaderTitle());
        tvHeaderTitle.setTextColor(textPrimary);
        tvHeaderTitle.setTextSize(17.5f);
        tvHeaderTitle.setTypeface(null, Typeface.BOLD);
        LinearLayout.LayoutParams hlp = new LinearLayout.LayoutParams(
                0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f
        );
        hlp.setMarginStart(dp(8));
        topBar.addView(tvHeaderTitle, hlp);
        screen.addView(topBar);

        // Scrollable Body
        ScrollView scroll = new ScrollView(this);
        scroll.setFillViewport(true);
        scroll.setClipToPadding(false);
        LinearLayout.LayoutParams slp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, 0, 1f
        );
        scroll.setLayoutParams(slp);

        rootBodyContainer = new LinearLayout(this);
        rootBodyContainer.setOrientation(LinearLayout.VERTICAL);
        rootBodyContainer.setPadding(dp(16), dp(8), dp(16), dp(28));
        scroll.addView(rootBodyContainer);
        screen.addView(scroll);

        // Sticky Footer Confirm Bar for Edit Profile
        if (MODE_EDIT_PROFILE.equals(mode)) {
            LinearLayout footer = new LinearLayout(this);
            footer.setOrientation(LinearLayout.VERTICAL);
            footer.setBackgroundColor(isDark ? Color.parseColor("#111827") : Color.WHITE);
            footer.setPadding(dp(16), dp(12), dp(16), dp(14));
            UiInsets.applyBottomInset(footer);

            btnBottomConfirm = new Button(this);
            btnBottomConfirm.setAllCaps(false);
            btnBottomConfirm.setText("কনফার্ম করো");
            btnBottomConfirm.setTextColor(Color.WHITE);
            btnBottomConfirm.setTextSize(15f);
            btnBottomConfirm.setTypeface(null, Typeface.BOLD);
            GradientDrawable btnBg = new GradientDrawable(
                    GradientDrawable.Orientation.LEFT_RIGHT,
                    new int[]{Color.parseColor("#4E9278"), Color.parseColor("#2F765D")}
            );
            btnBg.setCornerRadius(dp(12));
            btnBottomConfirm.setBackground(btnBg);
            btnBottomConfirm.setOnClickListener(v -> submitEditProfile());
            footer.addView(btnBottomConfirm, new LinearLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT, dp(48)
            ));
            screen.addView(footer);
        } else {
            UiInsets.applyBottomInset(scroll);
        }

        setContentView(screen);
        renderCurrentMode();
    }

    private String resolveHeaderTitle() {
        boolean bn = "bn".equals(SoundManager.getLanguage(this));
        if (MODE_SUBSCRIPTION.equals(mode)) return bn ? "সাবস্ক্রিপশন" : "Subscription";
        if (MODE_APP_SETTINGS.equals(mode)) return bn ? "অ্যাপ সেটিংস" : "App Settings";
        if (MODE_ACCOUNT_INFO.equals(mode)) return bn ? "প্রোফাইল সাপোর্ট তথ্য" : "Account Info";
        return bn ? "প্রোফাইল এডিট" : "Edit Profile";
    }

    private void renderCurrentMode() {
        rootBodyContainer.removeAllViews();
        if (MODE_EDIT_PROFILE.equals(mode)) {
            renderEditProfileView();
        } else if (MODE_SUBSCRIPTION.equals(mode)) {
            renderSubscriptionView();
        } else if (MODE_APP_SETTINGS.equals(mode)) {
            renderAppSettingsView();
        } else if (MODE_ACCOUNT_INFO.equals(mode)) {
            renderAccountInfoView();
        }
    }

    // =========================================================================
    // 1. 4-TAB EDIT PROFILE (Personal, Academic, Account Linking, Change Password)
    // =========================================================================
    private void renderEditProfileView() {
        LinearLayout card = createSurfaceCard();
        card.setPadding(0, 0, 0, dp(20));

        // 4-Tab Horizontal Strip
        HorizontalScrollView tabScroll = new HorizontalScrollView(this);
        tabScroll.setHorizontalScrollBarEnabled(false);
        LinearLayout tabRow = new LinearLayout(this);
        tabRow.setOrientation(LinearLayout.HORIZONTAL);
        tabRow.setPadding(dp(10), 0, dp(10), 0);

        String[][] tabs = {
                {"personal", "ব্যক্তিগত তথ্য"},
                {"academic", "একাডেমিক তথ্য"},
                {"linking", "অ্যাকাউন্ট লিঙ্কিং"},
                {"password", "পাসওয়ার্ড পরিবর্তন"}
        };
        for (String[] t : tabs) {
            final String key = t[0];
            final boolean active = key.equals(activeTab);

            LinearLayout tabItem = new LinearLayout(this);
            tabItem.setOrientation(LinearLayout.VERTICAL);
            tabItem.setGravity(Gravity.CENTER_HORIZONTAL);
            tabItem.setPadding(dp(12), dp(14), dp(12), 0);

            TextView tv = new TextView(this);
            tv.setText(t[1]);
            tv.setTextSize(14f);
            tv.setTypeface(null, Typeface.BOLD);
            tv.setTextColor(active
                    ? (isDark ? Color.parseColor("#34D399") : Color.parseColor("#0F172A"))
                    : (isDark ? Color.parseColor("#94A3B8") : Color.parseColor("#64748B")));
            tabItem.addView(tv);

            View indicator = new View(this);
            LinearLayout.LayoutParams ilp = new LinearLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT, dp(3)
            );
            ilp.topMargin = dp(12);
            indicator.setLayoutParams(ilp);
            if (active) {
                GradientDrawable indBg = new GradientDrawable();
                indBg.setColor(Color.parseColor("#0F766E"));
                indBg.setCornerRadius(dp(3));
                indicator.setBackground(indBg);
            } else {
                indicator.setBackgroundColor(Color.TRANSPARENT);
            }
            tabItem.addView(indicator);

            tabItem.setOnClickListener(v -> {
                activeTab = key;
                renderCurrentMode();
            });
            tabRow.addView(tabItem);
        }
        tabScroll.addView(tabRow);
        card.addView(tabScroll);
        card.addView(createDivider());

        LinearLayout formBody = new LinearLayout(this);
        formBody.setOrientation(LinearLayout.VERTICAL);
        formBody.setPadding(dp(18), dp(18), dp(18), dp(4));

        if ("personal".equals(activeTab)) {
            buildPersonalTab(formBody);
        } else if ("academic".equals(activeTab)) {
            buildAcademicTab(formBody);
        } else if ("linking".equals(activeTab)) {
            buildLinkingTab(formBody);
        } else if ("password".equals(activeTab)) {
            buildPasswordTab(formBody);
        }

        card.addView(formBody);
        rootBodyContainer.addView(card);
    }

    private void buildPersonalTab(LinearLayout parent) {
        // Avatar Preview + Upload Photo Row
        LinearLayout topRow = new LinearLayout(this);
        topRow.setOrientation(LinearLayout.HORIZONTAL);
        topRow.setGravity(Gravity.CENTER_VERTICAL);
        LinearLayout.LayoutParams trlp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT
        );
        trlp.bottomMargin = dp(20);
        topRow.setLayoutParams(trlp);

        avatarPreviewContainer = new FrameLayout(this);
        LinearLayout.LayoutParams avLp = new LinearLayout.LayoutParams(dp(74), dp(74));
        avLp.setMarginEnd(dp(16));
        avatarPreviewContainer.setLayoutParams(avLp);
        populateAvatarPreview(avatarPreviewContainer);
        topRow.addView(avatarPreviewContainer);

        LinearLayout rightCol = new LinearLayout(this);
        rightCol.setOrientation(LinearLayout.VERTICAL);
        rightCol.setLayoutParams(new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f));

        LinearLayout uploadBtn = new LinearLayout(this);
        uploadBtn.setOrientation(LinearLayout.HORIZONTAL);
        uploadBtn.setGravity(Gravity.CENTER_VERTICAL);
        uploadBtn.setPadding(dp(14), dp(10), dp(14), dp(10));
        uploadBtn.setBackground(roundedBox(
                isDark ? Color.parseColor("#112E28") : Color.parseColor("#EDF7F3"),
                isDark ? Color.parseColor("#10B981") : Color.parseColor("#5B9A82"),
                dp(1), 11
        ));

        ImageView upIcon = new ImageView(this);
        upIcon.setImageResource(R.drawable.ic_upload_cloud);
        upIcon.setColorFilter(isDark ? Color.parseColor("#6EE7B7") : Color.parseColor("#0F5132"));
        LinearLayout.LayoutParams uilp = new LinearLayout.LayoutParams(dp(17), dp(17));
        uilp.setMarginEnd(dp(8));
        uploadBtn.addView(upIcon, uilp);

        TextView upLabel = new TextView(this);
        upLabel.setText("প্রোফাইল পিকচার আপলোড করো");
        upLabel.setTextSize(13f);
        upLabel.setTypeface(null, Typeface.BOLD);
        upLabel.setTextColor(isDark ? Color.parseColor("#6EE7B7") : Color.parseColor("#0F5132"));
        uploadBtn.addView(upLabel);

        uploadBtn.setOnClickListener(v -> pickPhotoLauncher.launch("image/*"));
        rightCol.addView(uploadBtn, new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT
        ));

        TextView tvHint = new TextView(this);
        tvHint.setText("PNG, JPEG Under 2MB");
        tvHint.setTextSize(11.5f);
        tvHint.setTextColor(Color.parseColor("#94A3B8"));
        tvHint.setPadding(dp(2), dp(6), 0, dp(4));
        rightCol.addView(tvHint);

        TextView tvStudioLink = new TextView(this);
        tvStudioLink.setText("কাস্টম অ্যাভাটার স্টুডিও খুলো ›");
        tvStudioLink.setTextSize(12f);
        tvStudioLink.setTypeface(null, Typeface.BOLD);
        tvStudioLink.setTextColor(Color.parseColor("#EC4899"));
        tvStudioLink.setOnClickListener(v -> startActivity(new Intent(this, AvatarEditorActivity.class)));
        rightCol.addView(tvStudioLink);

        topRow.addView(rightCol);
        parent.addView(topRow);

        // Full Name
        parent.addView(createFieldLabel("নাম"));
        EditText etName = createStyledEditText(fullNameVal, "তোমার পূর্ণ নাম লিখো", InputType.TYPE_CLASS_TEXT);
        etName.addTextChangedListener(simpleWatcher(s -> fullNameVal = s));
        parent.addView(etName);

        // Date of Birth
        parent.addView(createFieldLabel("জন্ম তারিখ"));
        parent.addView(createPickerRow(
                dobVal.isEmpty() ? "MM/DD/YYYY" : dobVal,
                !dobVal.isEmpty(),
                R.drawable.ic_calendar_line,
                () -> openDobPicker()
        ));

        // Gender
        parent.addView(createFieldLabel("ছাত্র/ছাত্রী"));
        parent.addView(createPickerRow(
                genderVal,
                true,
                R.drawable.ic_chevron_down,
                () -> showChoiceDialog("ছাত্র/ছাত্রী নির্বাচন করো", GENDER_OPTIONS, genderVal, picked -> {
                    genderVal = picked;
                    renderCurrentMode();
                })
        ));
    }

    private void buildAcademicTab(LinearLayout parent) {
        // Institution Name with Clear X button
        parent.addView(createFieldLabel("শিক্ষা প্রতিষ্ঠানের নাম"));
        FrameLayout instWrap = new FrameLayout(this);
        LinearLayout.LayoutParams iwlp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT
        );
        iwlp.bottomMargin = dp(16);
        instWrap.setLayoutParams(iwlp);

        EditText etInst = createStyledEditText(institutionVal, "তোমার স্কুল বা কলেজের নাম", InputType.TYPE_CLASS_TEXT);
        LinearLayout.LayoutParams innerLp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT
        );
        etInst.setLayoutParams(innerLp);
        etInst.setPadding(dp(14), dp(13), dp(42), dp(13));
        instWrap.addView(etInst);

        ImageButton btnClear = new ImageButton(this);
        btnClear.setImageResource(R.drawable.ic_close);
        btnClear.setColorFilter(Color.parseColor("#64748B"));
        btnClear.setBackground(null);
        FrameLayout.LayoutParams clp = new FrameLayout.LayoutParams(dp(34), dp(34), Gravity.END | Gravity.CENTER_VERTICAL);
        clp.setMarginEnd(dp(6));
        btnClear.setLayoutParams(clp);
        btnClear.setVisibility(institutionVal.isEmpty() ? View.GONE : View.VISIBLE);
        btnClear.setOnClickListener(v -> {
            institutionVal = "";
            etInst.setText("");
            btnClear.setVisibility(View.GONE);
        });
        etInst.addTextChangedListener(simpleWatcher(s -> {
            institutionVal = s;
            btnClear.setVisibility(s.isEmpty() ? View.GONE : View.VISIBLE);
        }));
        instWrap.addView(btnClear);
        parent.addView(instWrap);

        // Level
        parent.addView(createFieldLabel("কী নিয়ে চর্চা করতে চাও?"));
        parent.addView(createPickerRow(
                levelVal,
                true,
                R.drawable.ic_chevron_down,
                () -> showChoiceDialog("কী নিয়ে চর্চা করতে চাও?", LEVEL_OPTIONS, levelVal, picked -> {
                    levelVal = picked;
                    renderCurrentMode();
                })
        ));

        // Department / Group
        parent.addView(createFieldLabel("বিভাগ"));
        parent.addView(createPickerRow(
                groupVal,
                true,
                R.drawable.ic_chevron_down,
                () -> showChoiceDialog("বিভাগ নির্বাচন করো", GROUP_OPTIONS, groupVal, picked -> {
                    groupVal = picked;
                    renderCurrentMode();
                })
        ));

        // Batch
        parent.addView(createFieldLabel("ব্যাচ"));
        parent.addView(createPickerRow(
                batchVal,
                true,
                R.drawable.ic_chevron_down,
                () -> showChoiceDialog("ব্যাচ নির্বাচন করো", BATCH_OPTIONS, batchVal, picked -> {
                    batchVal = picked;
                    renderCurrentMode();
                })
        ));
    }

    private void buildLinkingTab(LinearLayout parent) {
        Models.User user = ApiClient.getCachedUser();
        String email = (user != null && user.email != null) ? user.email : "";
        boolean googleLinked = user == null || user.googleLinked == null || user.googleLinked;

        // Phone with green check
        parent.addView(createFieldLabel("Phone"));
        FrameLayout phoneWrap = new FrameLayout(this);
        LinearLayout.LayoutParams pwlp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT
        );
        pwlp.bottomMargin = dp(16);
        phoneWrap.setLayoutParams(pwlp);

        EditText etPhone = createStyledEditText(phoneVal, "01XXXXXXXXX", InputType.TYPE_CLASS_PHONE);
        etPhone.setLayoutParams(new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT
        ));
        etPhone.setPadding(dp(14), dp(13), dp(42), dp(13));
        phoneWrap.addView(etPhone);

        ImageView phoneCheck = createVerifiedCircleBadge();
        FrameLayout.LayoutParams pclp = new FrameLayout.LayoutParams(dp(20), dp(20), Gravity.END | Gravity.CENTER_VERTICAL);
        pclp.setMarginEnd(dp(14));
        phoneCheck.setLayoutParams(pclp);
        phoneCheck.setVisibility(phoneVal.trim().length() >= 10 ? View.VISIBLE : View.GONE);
        phoneWrap.addView(phoneCheck);

        etPhone.addTextChangedListener(simpleWatcher(s -> {
            phoneVal = s;
            phoneCheck.setVisibility(s.trim().length() >= 10 ? View.VISIBLE : View.GONE);
        }));
        parent.addView(phoneWrap);

        // Email (verified read-only)
        parent.addView(createFieldLabel("Email"));
        FrameLayout emailWrap = new FrameLayout(this);
        LinearLayout.LayoutParams ewlp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT
        );
        ewlp.bottomMargin = dp(20);
        emailWrap.setLayoutParams(ewlp);

        EditText etEmail = createStyledEditText(email, "", InputType.TYPE_TEXT_VARIATION_EMAIL_ADDRESS);
        etEmail.setEnabled(false);
        etEmail.setFocusable(false);
        etEmail.setLayoutParams(new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT
        ));
        etEmail.setPadding(dp(14), dp(13), dp(42), dp(13));
        emailWrap.addView(etEmail);

        ImageView emailCheck = createVerifiedCircleBadge();
        FrameLayout.LayoutParams eclp = new FrameLayout.LayoutParams(dp(20), dp(20), Gravity.END | Gravity.CENTER_VERTICAL);
        eclp.setMarginEnd(dp(14));
        emailCheck.setLayoutParams(eclp);
        emailWrap.addView(emailCheck);
        parent.addView(emailWrap);

        // Link Account Row
        LinearLayout linkRow = new LinearLayout(this);
        linkRow.setOrientation(LinearLayout.HORIZONTAL);
        linkRow.setGravity(Gravity.CENTER_VERTICAL);
        linkRow.setPadding(0, dp(4), 0, dp(8));

        TextView tvLinkTitle = new TextView(this);
        tvLinkTitle.setText("লিংক অ্যাকাউন্ট");
        tvLinkTitle.setTextSize(16f);
        tvLinkTitle.setTypeface(null, Typeface.BOLD);
        tvLinkTitle.setTextColor(isDark ? Color.WHITE : Color.parseColor("#111827"));
        linkRow.addView(tvLinkTitle, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f));

        // Facebook Pill
        LinearLayout fbPill = createProviderPill(R.drawable.ic_facebook_f, facebookIdVal.trim().length() >= 4);
        LinearLayout.LayoutParams fblp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT
        );
        fblp.setMarginEnd(dp(10));
        fbPill.setLayoutParams(fblp);
        fbPill.setOnClickListener(v -> {
            showFbInput = !showFbInput;
            renderCurrentMode();
        });
        linkRow.addView(fbPill);

        // Google Pill
        LinearLayout gPill = createProviderPill(R.drawable.ic_google_g, googleLinked);
        linkRow.addView(gPill);

        parent.addView(linkRow);

        if (showFbInput || !facebookIdVal.trim().isEmpty()) {
            parent.addView(createFieldLabel("Facebook ID / Username (ঐচ্ছিক)"));
            EditText etFb = createStyledEditText(facebookIdVal, "তোমার Facebook ID লিখো", InputType.TYPE_CLASS_TEXT);
            etFb.addTextChangedListener(simpleWatcher(s -> facebookIdVal = s));
            parent.addView(etFb);
        }
    }

    private void buildPasswordTab(LinearLayout parent) {
        TextView tvHint = new TextView(this);
        tvHint.setText("পরিবর্তন করতে না চাইলে খালি রাখো");
        tvHint.setTextSize(13.5f);
        tvHint.setTextColor(isDark ? Color.parseColor("#94A3B8") : Color.parseColor("#4B5563"));
        tvHint.setPadding(0, 0, 0, dp(16));
        parent.addView(tvHint);

        parent.addView(createFieldLabel("New Password"));
        parent.addView(createPasswordInputRow(newPasswordVal, s -> newPasswordVal = s));

        parent.addView(createFieldLabel("Confirm New Password"));
        parent.addView(createPasswordInputRow(confirmPasswordVal, s -> confirmPasswordVal = s));
    }

    private View createPasswordInputRow(String initialVal, StringConsumer onChange) {
        FrameLayout wrap = new FrameLayout(this);
        LinearLayout.LayoutParams wlp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT
        );
        wlp.bottomMargin = dp(16);
        wrap.setLayoutParams(wlp);

        EditText et = createStyledEditText(initialVal, "••••••••",
                InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_PASSWORD);
        et.setTransformationMethod(PasswordTransformationMethod.getInstance());
        et.setLayoutParams(new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT
        ));
        et.setPadding(dp(14), dp(13), dp(44), dp(13));
        et.addTextChangedListener(simpleWatcher(onChange));
        wrap.addView(et);

        ImageButton btnEye = new ImageButton(this);
        btnEye.setImageResource(R.drawable.ic_eye_open);
        btnEye.setColorFilter(Color.parseColor("#64748B"));
        btnEye.setBackground(null);
        FrameLayout.LayoutParams elp = new FrameLayout.LayoutParams(dp(36), dp(36), Gravity.END | Gravity.CENTER_VERTICAL);
        elp.setMarginEnd(dp(8));
        btnEye.setLayoutParams(elp);
        final boolean[] visible = {false};
        btnEye.setOnClickListener(v -> {
            visible[0] = !visible[0];
            if (visible[0]) {
                et.setTransformationMethod(HideReturnsTransformationMethod.getInstance());
                btnEye.setImageResource(R.drawable.ic_eye_off);
            } else {
                et.setTransformationMethod(PasswordTransformationMethod.getInstance());
                btnEye.setImageResource(R.drawable.ic_eye_open);
            }
            et.setSelection(et.getText().length());
        });
        wrap.addView(btnEye);
        return wrap;
    }

    private void populateAvatarPreview(FrameLayout box) {
        box.removeAllViews();
        Models.User user = ApiClient.getCachedUser();
        String name = !fullNameVal.trim().isEmpty()
                ? fullNameVal.trim()
                : (user != null && user.fullName != null ? user.fullName : "L");
        String initial = name.isEmpty() ? "L" : name.substring(0, 1).toUpperCase();

        if (AvatarConfig.isCustomAvatar(avatarUrlVal)) {
            LearnixAvatarView lav = new LearnixAvatarView(this);
            lav.setCircular(false);
            lav.setAvatarConfig(AvatarConfig.parse(avatarUrlVal));
            box.addView(lav, new FrameLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT
            ));
            return;
        }
        if (avatarUrlVal != null && (avatarUrlVal.startsWith("data:image/") || avatarUrlVal.startsWith("http"))) {
            ImageView iv = new ImageView(this);
            iv.setScaleType(ImageView.ScaleType.CENTER_CROP);
            box.addView(iv, new FrameLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT
            ));
            loadAvatarImageInto(iv, avatarUrlVal, dp(16));
            return;
        }

        TextView tv = new TextView(this);
        tv.setGravity(Gravity.CENTER);
        tv.setText(initial);
        tv.setTextColor(Color.WHITE);
        tv.setTextSize(28f);
        tv.setTypeface(null, Typeface.BOLD);
        int bgCol = Color.parseColor("#7C5CFA");
        try {
            bgCol = Color.parseColor(avatarColorVal);
        } catch (Exception ignored) {}
        tv.setBackground(roundedBox(bgCol, 0, 0, 16));
        box.addView(tv, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT
        ));
    }

    private void handlePickedPhotoUri(@Nullable Uri uri) {
        if (uri == null) return;
        try (InputStream is = getContentResolver().openInputStream(uri)) {
            if (is == null) return;
            ByteArrayOutputStream rawOut = new ByteArrayOutputStream();
            byte[] buf = new byte[16384];
            int r;
            int total = 0;
            while ((r = is.read(buf)) != -1) {
                total += r;
                if (total > 2 * 1024 * 1024) {
                    Toast.makeText(this, "ছবির সাইজ ২ মেগাবাইটের (2MB) কম হতে হবে।", Toast.LENGTH_LONG).show();
                    return;
                }
                rawOut.write(buf, 0, r);
            }
            byte[] rawBytes = rawOut.toByteArray();
            Bitmap decoded = BitmapFactory.decodeByteArray(rawBytes, 0, rawBytes.length);
            if (decoded == null) {
                Toast.makeText(this, "শুধুমাত্র PNG বা JPEG ছবি আপলোড করা যাবে।", Toast.LENGTH_SHORT).show();
                return;
            }
            int minSide = Math.min(decoded.getWidth(), decoded.getHeight());
            int sx = (decoded.getWidth() - minSide) / 2;
            int sy = (decoded.getHeight() - minSide) / 2;
            Bitmap square = Bitmap.createBitmap(decoded, sx, sy, minSide, minSide);
            Bitmap scaled = Bitmap.createScaledBitmap(square, 256, 256, true);
            ByteArrayOutputStream jpgOut = new ByteArrayOutputStream();
            scaled.compress(Bitmap.CompressFormat.JPEG, 86, jpgOut);
            String b64 = Base64.encodeToString(jpgOut.toByteArray(), Base64.NO_WRAP);
            avatarUrlVal = "data:image/jpeg;base64," + b64;
            if (avatarPreviewContainer != null) {
                populateAvatarPreview(avatarPreviewContainer);
            }
            Toast.makeText(this, "ছবি প্রস্তুত হয়েছে। কনফার্ম করো বাটনে চাপ দাও।", Toast.LENGTH_SHORT).show();
        } catch (Exception e) {
            Toast.makeText(this, "ছবি প্রসেস করা যায়নি।", Toast.LENGTH_SHORT).show();
        }
    }

    private void openDobPicker() {
        Calendar cal = Calendar.getInstance();
        cal.set(2008, Calendar.SEPTEMBER, 15);
        DatePickerDialog dlg = new DatePickerDialog(this, (view, year, month, dayOfMonth) -> {
            dobVal = String.format(Locale.US, "%02d/%02d/%04d", month + 1, dayOfMonth, year);
            renderCurrentMode();
        }, cal.get(Calendar.YEAR), cal.get(Calendar.MONTH), cal.get(Calendar.DAY_OF_MONTH));
        dlg.show();
    }

    private void submitEditProfile() {
        if (saving) return;
        Models.User currentUser = ApiClient.getCachedUser();
        if (currentUser == null) return;

        if (!newPasswordVal.trim().isEmpty() || !confirmPasswordVal.trim().isEmpty()) {
            if (newPasswordVal.length() < 6) {
                Toast.makeText(this, "নতুন পাসওয়ার্ড কমপক্ষে ৬ অক্ষরের হতে হবে।", Toast.LENGTH_SHORT).show();
                activeTab = "password";
                renderCurrentMode();
                return;
            }
            if (!newPasswordVal.equals(confirmPasswordVal)) {
                Toast.makeText(this, "নতুন পাসওয়ার্ড ও কনফার্ম পাসওয়ার্ড মিলছে না।", Toast.LENGTH_SHORT).show();
                activeTab = "password";
                renderCurrentMode();
                return;
            }
        }

        saving = true;
        if (btnBottomConfirm != null) {
            btnBottomConfirm.setEnabled(false);
            btnBottomConfirm.setText("সংরক্ষণ হচ্ছে...");
        }

        JsonObject meta = new JsonObject();
        meta.addProperty("phone", phoneVal.trim());
        meta.addProperty("batch", batchVal.trim().isEmpty() ? "এসএসসি ২০২৭" : batchVal.trim());
        meta.addProperty("avatarColor", avatarColorVal);
        meta.addProperty("dob", dobVal.trim());
        meta.addProperty("gender", genderVal);
        meta.addProperty("institution", institutionVal.trim());
        meta.addProperty("level", levelVal);
        meta.addProperty("group", groupVal);
        meta.addProperty("facebookId", facebookIdVal.trim());

        Map<String, Object> academic = new HashMap<>();
        academic.put("stream", levelVal);
        academic.put("level", levelVal);
        academic.put("group", groupVal);
        academic.put("batch", batchVal.trim().isEmpty() ? "এসএসসি ২০২৭" : batchVal.trim());

        Map<String, Object> body = new HashMap<>();
        body.put("fullName", fullNameVal.trim().isEmpty() ? "Learnix Student" : fullNameVal.trim());
        body.put("bio", meta.toString());
        body.put("academicProfile", academic);
        if (avatarUrlVal != null) {
            body.put("avatarUrl", avatarUrlVal);
        }
        if (!newPasswordVal.trim().isEmpty()) {
            body.put("newPassword", newPasswordVal.trim());
        }

        ApiClient.patch("/auth/me", body, Models.MeResponse.class, new ApiClient.Callback<Models.MeResponse>() {
            @Override
            public void onSuccess(Models.MeResponse resp) {
                saving = false;
                if (isFinishing()) return;
                if (resp != null && resp.user != null) {
                    ApiClient.saveSession(resp.user, null);
                }
                Toast.makeText(ProfileSubPageActivity.this, "তথ্য সফলভাবে সংরক্ষিত হয়েছে।", Toast.LENGTH_SHORT).show();
                finish();
            }

            @Override
            public void onError(String message, int statusCode) {
                saving = false;
                if (isFinishing()) return;
                if (btnBottomConfirm != null) {
                    btnBottomConfirm.setEnabled(true);
                    btnBottomConfirm.setText("কনফার্ম করো");
                }
                Toast.makeText(ProfileSubPageActivity.this, message, Toast.LENGTH_LONG).show();
            }
        });
    }

    // =========================================================================
    // 2. SUBSCRIPTION & HISTORY (Image 5 Royal Purple-Magenta Card + History)
    // =========================================================================
    private void renderSubscriptionView() {
        ProgressBar loader = new ProgressBar(this);
        LinearLayout.LayoutParams llp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT
        );
        llp.gravity = Gravity.CENTER_HORIZONTAL;
        llp.topMargin = dp(40);
        rootBodyContainer.addView(loader, llp);

        ApiClient.get("/student/dashboard", Models.DashboardResponse.class, new ApiClient.Callback<Models.DashboardResponse>() {
            @Override
            public void onSuccess(Models.DashboardResponse data) {
                if (isFinishing()) return;
                rootBodyContainer.removeAllViews();
                populateSubscriptionContent(data);
            }

            @Override
            public void onError(String message, int statusCode) {
                if (isFinishing()) return;
                rootBodyContainer.removeAllViews();
                populateSubscriptionContent(null);
            }
        });
    }

    private void populateSubscriptionContent(@Nullable Models.DashboardResponse data) {
        LinearLayout outerCard = createSurfaceCard();
        outerCard.setPadding(dp(16), dp(16), dp(16), dp(20));

        Models.SubscriptionSummary sub = data != null ? data.subscription : null;
        String tier = (sub != null && sub.activeTier != null) ? sub.activeTier : "FREE_ADS";
        boolean isPremium = "PAID_AD_FREE".equals(tier) || "FREE_TRIAL_7D".equals(tier);

        // Royal Purple-Magenta Gradient Card
        LinearLayout hero = new LinearLayout(this);
        hero.setOrientation(LinearLayout.VERTICAL);
        hero.setPadding(dp(20), dp(20), dp(20), dp(20));
        GradientDrawable heroBg = new GradientDrawable(
                GradientDrawable.Orientation.TL_BR,
                new int[]{
                        Color.parseColor("#3B0356"),
                        Color.parseColor("#6D087B"),
                        Color.parseColor("#260146")
                }
        );
        heroBg.setCornerRadius(dp(18));
        heroBg.setStroke(dp(2), Color.parseColor("#EC4899"));
        hero.setBackground(heroBg);

        // Top Row: PREMIUM+ Badge + Remaining Days
        LinearLayout heroTop = new LinearLayout(this);
        heroTop.setOrientation(LinearLayout.HORIZONTAL);
        heroTop.setGravity(Gravity.CENTER_VERTICAL);

        TextView badge = createPremiumPill(isPremium, false);
        heroTop.addView(badge);

        TextView tvRightStatus = new TextView(this);
        tvRightStatus.setGravity(Gravity.END);
        tvRightStatus.setTextColor(Color.WHITE);
        tvRightStatus.setTypeface(null, Typeface.BOLD);
        if ("FREE_TRIAL_7D".equals(tier) && sub != null && sub.remainingDays != null) {
            tvRightStatus.setText("বাকি আছে " + toBn(sub.remainingDays) + " দিন");
            tvRightStatus.setTextSize(16f);
        } else if ("PAID_AD_FREE".equals(tier)) {
            tvRightStatus.setText("অ্যাড-ফ্রি অ্যাক্টিভ");
            tvRightStatus.setTextSize(13.5f);
        } else {
            tvRightStatus.setText("ফ্রি অ্যাক্সেস প্ল্যান");
            tvRightStatus.setTextSize(13f);
        }
        heroTop.addView(tvRightStatus, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f));
        hero.addView(heroTop);

        // Plan Title
        String planTitle = (sub != null && notEmpty(sub.planTitle))
                ? sub.planTitle
                : (isPremium ? "Premium Plus" : "Standard Plan");
        TextView tvPlanTitle = new TextView(this);
        tvPlanTitle.setText(batchVal + " · " + planTitle);
        tvPlanTitle.setTextColor(Color.WHITE);
        tvPlanTitle.setTextSize(19.5f);
        tvPlanTitle.setTypeface(null, Typeface.BOLD);
        tvPlanTitle.setPadding(0, dp(16), 0, dp(4));
        hero.addView(tvPlanTitle);

        // Magenta Date
        if (sub != null && notEmpty(sub.dateISO)) {
            TextView tvDate = new TextView(this);
            tvDate.setText(formatBnDate(sub.dateISO, false));
            tvDate.setTextColor(Color.parseColor("#FF4DB8"));
            tvDate.setTextSize(14f);
            tvDate.setTypeface(null, Typeface.BOLD);
            hero.addView(tvDate);
        }

        // Perks Bullets
        TextView tvPerks = new TextView(this);
        tvPerks.setText("• আনলিমিটেড পরীক্ষা ও প্র্যাকটিসের সুযোগ    • লাইভ ও রেকর্ডেড ক্লাস");
        tvPerks.setTextColor(Color.parseColor("#F8FAFC"));
        tvPerks.setTextSize(13f);
        tvPerks.setTypeface(null, Typeface.BOLD);
        tvPerks.setPadding(0, dp(14), 0, 0);
        hero.addView(tvPerks);

        outerCard.addView(hero);

        // Subscription History Title
        TextView tvHistHeader = new TextView(this);
        tvHistHeader.setText("সাবস্ক্রিপশন হিস্ট্রি");
        tvHistHeader.setTextSize(16f);
        tvHistHeader.setTypeface(null, Typeface.BOLD);
        tvHistHeader.setTextColor(isDark ? Color.WHITE : Color.parseColor("#111827"));
        tvHistHeader.setPadding(0, dp(22), 0, dp(12));
        outerCard.addView(tvHistHeader);

        List<Models.SubscriptionHistoryItem> history = sub != null ? sub.history : null;
        if (history != null && !history.isEmpty()) {
            for (Models.SubscriptionHistoryItem item : history) {
                outerCard.addView(createHistoryItemCard(
                        "PREMIUM+".equalsIgnoreCase(item.badge),
                        item.title,
                        "ক্রয়ের তারিখ - " + formatBnDate(item.purchasedAt, true),
                        formatBnTaka(item.amountTaka),
                        item.orderRef != null ? item.orderRef : "",
                        item.courseSlug
                ));
            }
        } else if (data != null && data.enrolledCourses != null && !data.enrolledCourses.isEmpty()) {
            for (Models.EnrolledCourseItem c : data.enrolledCourses) {
                outerCard.addView(createHistoryItemCard(
                        false,
                        c.title,
                        toBn(c.completedLessons) + "/" + toBn(c.totalLessons) + " লেসন সম্পন্ন",
                        toBn(c.progressPercent) + "%",
                        "#" + (c.courseId != null && c.courseId.length() > 8
                                ? c.courseId.substring(c.courseId.length() - 8) : "active"),
                        c.slug
                ));
            }
        } else {
            TextView tvEmpty = new TextView(this);
            tvEmpty.setText("এখনো কোনো সাবস্ক্রিপশন বা পেমেন্ট হিস্ট্রি নেই।");
            tvEmpty.setGravity(Gravity.CENTER);
            tvEmpty.setTextSize(13.5f);
            tvEmpty.setTextColor(Color.parseColor("#64748B"));
            tvEmpty.setPadding(dp(12), dp(24), dp(12), dp(16));
            outerCard.addView(tvEmpty);
        }

        rootBodyContainer.addView(outerCard);
    }

    private View createHistoryItemCard(
            boolean plus,
            String title,
            String subLeft,
            String topRight,
            String subRight,
            @Nullable String courseSlug
    ) {
        LinearLayout wrap = new LinearLayout(this);
        wrap.setOrientation(LinearLayout.VERTICAL);
        LinearLayout.LayoutParams wlp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT
        );
        wlp.bottomMargin = dp(14);
        wrap.setLayoutParams(wlp);

        TextView pill = createPremiumPill(plus, true);
        LinearLayout.LayoutParams plp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT
        );
        plp.setMarginStart(dp(14));
        plp.bottomMargin = -dp(9);
        pill.setLayoutParams(plp);
        pill.setElevation(dp(2));
        wrap.addView(pill);

        LinearLayout box = new LinearLayout(this);
        box.setOrientation(LinearLayout.HORIZONTAL);
        box.setGravity(Gravity.CENTER_VERTICAL);
        box.setPadding(dp(16), dp(18), dp(16), dp(14));
        box.setBackground(roundedBox(
                isDark ? Color.parseColor("#161F30") : Color.WHITE,
                isDark ? Color.parseColor("#334155") : Color.parseColor("#E2E8F0"),
                dp(1), 14
        ));

        LinearLayout left = new LinearLayout(this);
        left.setOrientation(LinearLayout.VERTICAL);
        left.setLayoutParams(new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f));

        TextView tvT = new TextView(this);
        tvT.setText(title);
        tvT.setTextSize(15f);
        tvT.setTypeface(null, Typeface.BOLD);
        tvT.setTextColor(isDark ? Color.WHITE : Color.parseColor("#111827"));
        left.addView(tvT);

        TextView tvSub = new TextView(this);
        tvSub.setText(subLeft);
        tvSub.setTextSize(12.5f);
        tvSub.setTextColor(Color.parseColor("#64748B"));
        tvSub.setPadding(0, dp(4), 0, 0);
        left.addView(tvSub);
        box.addView(left);

        LinearLayout right = new LinearLayout(this);
        right.setOrientation(LinearLayout.VERTICAL);
        right.setGravity(Gravity.END);

        TextView tvAmt = new TextView(this);
        tvAmt.setText(topRight);
        tvAmt.setTextSize(15f);
        tvAmt.setTypeface(null, Typeface.BOLD);
        tvAmt.setTextColor(isDark ? Color.WHITE : Color.parseColor("#111827"));
        right.addView(tvAmt);

        TextView tvRef = new TextView(this);
        tvRef.setText(subRight);
        tvRef.setTextSize(12f);
        tvRef.setTextColor(Color.parseColor("#64748B"));
        tvRef.setPadding(0, dp(4), 0, 0);
        right.addView(tvRef);
        box.addView(right);

        if (notEmpty(courseSlug)) {
            box.setOnClickListener(v -> {
                Intent i = new Intent(this, CourseDetailActivity.class);
                i.putExtra("slug", courseSlug);
                i.putExtra("title", title);
                startActivity(i);
            });
        }
        wrap.addView(box);
        return wrap;
    }

    private TextView createPremiumPill(boolean plus, boolean small) {
        TextView tv = new TextView(this);
        tv.setText(plus ? "PREMIUM+" : "PREMIUM");
        tv.setTextColor(Color.WHITE);
        tv.setTypeface(Typeface.defaultFromStyle(Typeface.BOLD_ITALIC));
        tv.setTextSize(small ? 10.5f : 12f);
        tv.setPadding(dp(small ? 10 : 12), dp(small ? 3 : 5), dp(small ? 10 : 12), dp(small ? 3 : 5));
        GradientDrawable bg = new GradientDrawable(
                GradientDrawable.Orientation.LEFT_RIGHT,
                new int[]{Color.parseColor("#1E1B4B"), Color.parseColor("#6B21A8"), Color.parseColor("#C026D3")}
        );
        bg.setCornerRadius(dp(8));
        bg.setStroke(dp(1), Color.parseColor("#F0ABFC"));
        tv.setBackground(bg);
        return tv;
    }

    // =========================================================================
    // 3. APP SETTINGS (Image 6: Language, Theme, Sound Switch, Correct/Wrong Sound)
    // =========================================================================
    private void renderAppSettingsView() {
        LinearLayout card = createSurfaceCard();
        card.setPadding(0, 0, 0, dp(8));

        // Header
        TextView tvHeader = new TextView(this);
        tvHeader.setText("অ্যাপ সেটিংস");
        tvHeader.setTextSize(18.5f);
        tvHeader.setTypeface(null, Typeface.BOLD);
        tvHeader.setTextColor(isDark ? Color.WHITE : Color.parseColor("#111827"));
        tvHeader.setPadding(dp(20), dp(18), dp(20), dp(16));
        card.addView(tvHeader);
        card.addView(createDivider());

        // Row 1: Language
        String currentLang = SoundManager.getLanguage(this);
        LinearLayout langRow = new LinearLayout(this);
        langRow.setOrientation(LinearLayout.HORIZONTAL);
        langRow.setGravity(Gravity.CENTER_VERTICAL);
        langRow.setPadding(dp(20), dp(18), dp(20), dp(18));
        langRow.addView(createSettingTitleSub("ভাষা", "অ্যাপের ভাষা পরিবর্তন করো।"),
                new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f));

        TextView btnLangPill = new TextView(this);
        btnLangPill.setText("en".equals(currentLang) ? "English ▾" : "বাংলা ▾");
        btnLangPill.setTextSize(13.5f);
        btnLangPill.setTypeface(null, Typeface.BOLD);
        btnLangPill.setTextColor(isDark ? Color.WHITE : Color.parseColor("#111827"));
        btnLangPill.setPadding(dp(14), dp(9), dp(14), dp(9));
        btnLangPill.setBackground(roundedBox(
                isDark ? Color.parseColor("#1A2333") : Color.parseColor("#F3F4F6"),
                isDark ? Color.parseColor("#334155") : Color.parseColor("#E2E8F0"),
                dp(1), 10
        ));
        btnLangPill.setOnClickListener(v -> {
            String[] labels = {"বাংলা", "English"};
            int checked = "en".equals(SoundManager.getLanguage(this)) ? 1 : 0;
            new AlertDialog.Builder(this)
                    .setTitle("ভাষা নির্বাচন করো")
                    .setSingleChoiceItems(labels, checked, (d, which) -> {
                        SoundManager.setLanguage(this, which == 1 ? "en" : "bn");
                        d.dismiss();
                        renderCurrentMode();
                    })
                    .show();
        });
        langRow.addView(btnLangPill);
        card.addView(langRow);
        card.addView(createDivider());

        // Row 2: Sound Toggle
        boolean soundOn = SoundManager.isSoundEnabled(this);
        LinearLayout soundRow = new LinearLayout(this);
        soundRow.setOrientation(LinearLayout.HORIZONTAL);
        soundRow.setGravity(Gravity.CENTER_VERTICAL);
        soundRow.setPadding(dp(20), dp(18), dp(20), dp(18));
        soundRow.addView(createSettingTitleSub("সাউন্ড", "অ্যাপ এর সাউন্ড এফেক্টস চালু বা বন্ধ করো।"),
                new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f));

        TextView tvSoundState = new TextView(this);
        tvSoundState.setText(soundOn ? "চালু" : "বন্ধ");
        tvSoundState.setTextSize(13.5f);
        tvSoundState.setTypeface(null, Typeface.BOLD);
        tvSoundState.setTextColor(isDark ? Color.parseColor("#CBD5E1") : Color.parseColor("#374151"));
        tvSoundState.setPadding(0, 0, dp(8), 0);
        soundRow.addView(tvSoundState);

        SwitchCompat swSound = new SwitchCompat(this);
        swSound.setChecked(soundOn);
        swSound.setOnCheckedChangeListener((buttonView, isChecked) -> {
            SoundManager.setSoundEnabled(this, isChecked);
            tvSoundState.setText(isChecked ? "চালু" : "বন্ধ");
            if (isChecked) {
                SoundManager.playCorrectPreview(SoundManager.getCorrectPreset(this));
            }
        });
        soundRow.addView(swSound);
        card.addView(soundRow);
        card.addView(createDivider());

        // Row 3: Correct Answer Sound
        LinearLayout correctBlock = new LinearLayout(this);
        correctBlock.setOrientation(LinearLayout.VERTICAL);
        correctBlock.setPadding(dp(20), dp(18), dp(20), dp(14));
        correctBlock.addView(createSettingTitleSub("সঠিক উত্তরের শব্দ", "সঠিক উত্তর দিলে যে ইফেক্ট শোনা যাবে।"));
        View correctDropdown = createPickerRow(
                SoundManager.getCorrectPreset(this),
                true,
                R.drawable.ic_chevron_down,
                () -> showChoiceDialog("সঠিক উত্তরের শব্দ", SoundManager.PRESETS, SoundManager.getCorrectPreset(this), picked -> {
                    SoundManager.setCorrectPreset(this, picked);
                    SoundManager.playCorrectPreview(picked);
                    renderCurrentMode();
                })
        );
        LinearLayout.LayoutParams cdlp = (LinearLayout.LayoutParams) correctDropdown.getLayoutParams();
        cdlp.topMargin = dp(12);
        cdlp.bottomMargin = 0;
        correctBlock.addView(correctDropdown);
        card.addView(correctBlock);
        card.addView(createDivider());

        // Row 4: Wrong Answer Sound
        LinearLayout wrongBlock = new LinearLayout(this);
        wrongBlock.setOrientation(LinearLayout.VERTICAL);
        wrongBlock.setPadding(dp(20), dp(18), dp(20), dp(18));
        wrongBlock.addView(createSettingTitleSub("ভুল উত্তরের শব্দ", "ভুল উত্তর দিলে যে ইফেক্ট শোনা যাবে।"));
        View wrongDropdown = createPickerRow(
                SoundManager.getWrongPreset(this),
                true,
                R.drawable.ic_chevron_down,
                () -> showChoiceDialog("ভুল উত্তরের শব্দ", SoundManager.PRESETS, SoundManager.getWrongPreset(this), picked -> {
                    SoundManager.setWrongPreset(this, picked);
                    SoundManager.playWrongPreview(picked);
                    renderCurrentMode();
                })
        );
        LinearLayout.LayoutParams wdlp = (LinearLayout.LayoutParams) wrongDropdown.getLayoutParams();
        wdlp.topMargin = dp(12);
        wdlp.bottomMargin = 0;
        wrongBlock.addView(wrongDropdown);
        card.addView(wrongBlock);
        card.addView(createDivider());

        // Row 5: Theme Switch (Light / Dark)
        LinearLayout themeRow = new LinearLayout(this);
        themeRow.setOrientation(LinearLayout.HORIZONTAL);
        themeRow.setGravity(Gravity.CENTER_VERTICAL);
        themeRow.setPadding(dp(20), dp(16), dp(20), dp(16));
        themeRow.addView(createSettingTitleSub("থিম", "লাইট ও ডার্ক মোড পরিবর্তন করো।"),
                new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f));

        TextView btnThemePill = new TextView(this);
        btnThemePill.setText(isDark ? "ডার্ক মোড" : "লাইট মোড");
        btnThemePill.setTextSize(13f);
        btnThemePill.setTypeface(null, Typeface.BOLD);
        btnThemePill.setTextColor(Color.parseColor("#0D9488"));
        btnThemePill.setPadding(dp(14), dp(8), dp(14), dp(8));
        btnThemePill.setBackground(roundedBox(
                isDark ? Color.parseColor("#0F2D2A") : Color.parseColor("#E6F7F3"),
                0, 0, 10
        ));
        btnThemePill.setOnClickListener(v -> {
            ThemeManager.toggleTheme(this);
            recreate();
        });
        themeRow.addView(btnThemePill);
        card.addView(themeRow);

        rootBodyContainer.addView(card);
    }

    private LinearLayout createSettingTitleSub(String title, String sub) {
        LinearLayout col = new LinearLayout(this);
        col.setOrientation(LinearLayout.VERTICAL);

        TextView tvT = new TextView(this);
        tvT.setText(title);
        tvT.setTextSize(15.5f);
        tvT.setTypeface(null, Typeface.BOLD);
        tvT.setTextColor(isDark ? Color.WHITE : Color.parseColor("#111827"));
        col.addView(tvT);

        TextView tvS = new TextView(this);
        tvS.setText(sub);
        tvS.setTextSize(13f);
        tvS.setTextColor(isDark ? Color.parseColor("#94A3B8") : Color.parseColor("#64748B"));
        tvS.setPadding(0, dp(3), 0, 0);
        col.addView(tvS);
        return col;
    }

    // =========================================================================
    // 4. ACCOUNT INFO (Image 7: Per-row Copy + Deep Emerald Copy All CTA)
    // =========================================================================
    private void renderAccountInfoView() {
        Models.User user = ApiClient.getCachedUser();
        if (user == null) return;

        // Centered Title + Subtitle
        TextView tvTitle = new TextView(this);
        tvTitle.setText("অ্যাকাউন্ট ইনফো");
        tvTitle.setGravity(Gravity.CENTER);
        tvTitle.setTextSize(21f);
        tvTitle.setTypeface(null, Typeface.BOLD);
        tvTitle.setTextColor(isDark ? Color.WHITE : Color.parseColor("#111827"));
        tvTitle.setPadding(0, dp(6), 0, dp(4));
        rootBodyContainer.addView(tvTitle);

        TextView tvSub = new TextView(this);
        tvSub.setText("সাপোর্টে যোগাযোগ করার সময় এই তথ্যগুলো কাজে লাগবে");
        tvSub.setGravity(Gravity.CENTER);
        tvSub.setTextSize(13f);
        tvSub.setTextColor(isDark ? Color.parseColor("#94A3B8") : Color.parseColor("#64748B"));
        tvSub.setPadding(0, 0, 0, dp(20));
        rootBodyContainer.addView(tvSub);

        String displayName = notEmpty(fullNameVal) ? fullNameVal : "Learnix Student";
        String rawId = user.id != null ? user.id : "-";
        String shortId = rawId.length() > 12 ? rawId.substring(rawId.length() - 10) : rawId;
        String phoneDisplay = phoneVal.trim().length() >= 6 ? phoneVal.trim() : "যুক্ত করা হয়নি";
        String phoneCopy = phoneVal.trim().length() >= 6 ? phoneVal.trim() : "N/A";
        String emailDisplay = user.email != null ? user.email : "-";

        LinearLayout listCard = createSurfaceCard();
        listCard.setPadding(0, 0, 0, 0);

        StringBuilder allCopyBuilder = new StringBuilder();

        addAccountInfoRow(listCard, R.drawable.ic_profile, true, "USER NAME", displayName, displayName, allCopyBuilder, true);
        addAccountInfoRow(listCard, R.drawable.ic_hash_teal, false, "USER ID", shortId, rawId, allCopyBuilder, true);
        addAccountInfoRow(listCard, R.drawable.ic_phone_teal, false, "USER PHONE", phoneDisplay, phoneCopy, allCopyBuilder, true);
        boolean hasExtraProvider = notEmpty(user.googleId) || facebookIdVal.trim().length() >= 4;
        addAccountInfoRow(listCard, R.drawable.ic_mail_teal, false, "EMAIL", emailDisplay, emailDisplay, allCopyBuilder, hasExtraProvider);

        if (notEmpty(user.googleId)) {
            boolean hasFbAfter = facebookIdVal.trim().length() >= 4;
            addAccountInfoRow(listCard, R.drawable.ic_google_g, false, "GOOGLE ID", user.googleId, user.googleId, allCopyBuilder, hasFbAfter);
        }
        if (facebookIdVal.trim().length() >= 4) {
            addAccountInfoRow(listCard, R.drawable.ic_facebook_f, false, "FACEBOOK ID", facebookIdVal.trim(), facebookIdVal.trim(), allCopyBuilder, false);
        }

        rootBodyContainer.addView(listCard);

        // Deep Emerald 3D Bottom CTA: সব তথ্য কপি করো
        LinearLayout btnCopyAll = new LinearLayout(this);
        btnCopyAll.setOrientation(LinearLayout.HORIZONTAL);
        btnCopyAll.setGravity(Gravity.CENTER);
        btnCopyAll.setPadding(dp(16), dp(14), dp(16), dp(14));
        LinearLayout.LayoutParams bclp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT
        );
        bclp.topMargin = dp(22);
        btnCopyAll.setLayoutParams(bclp);

        GradientDrawable shadowLayer = new GradientDrawable();
        shadowLayer.setColor(Color.parseColor("#024632"));
        shadowLayer.setCornerRadius(dp(12));
        GradientDrawable topLayer = new GradientDrawable();
        topLayer.setColor(Color.parseColor("#046C4E"));
        topLayer.setCornerRadius(dp(12));
        LayerDrawable layeredBtn = new LayerDrawable(new GradientDrawable[]{shadowLayer, topLayer});
        layeredBtn.setLayerInset(1, 0, 0, 0, dp(3));
        btnCopyAll.setBackground(layeredBtn);

        ImageView ivCopy = new ImageView(this);
        ivCopy.setImageResource(R.drawable.ic_copy);
        ivCopy.setColorFilter(Color.WHITE);
        LinearLayout.LayoutParams iclp = new LinearLayout.LayoutParams(dp(18), dp(18));
        iclp.setMarginEnd(dp(8));
        btnCopyAll.addView(ivCopy, iclp);

        TextView tvBtn = new TextView(this);
        tvBtn.setText("সব তথ্য কপি করো");
        tvBtn.setTextColor(Color.WHITE);
        tvBtn.setTextSize(15f);
        tvBtn.setTypeface(null, Typeface.BOLD);
        btnCopyAll.addView(tvBtn);

        final String allInfoText = allCopyBuilder.toString().trim();
        btnCopyAll.setOnClickListener(v -> copyToClipboard("Learnix Account Info", allInfoText, "সব তথ্য কপি করা হয়েছে!"));
        rootBodyContainer.addView(btnCopyAll);
    }

    private void addAccountInfoRow(
            LinearLayout parent,
            @DrawableRes int iconRes,
            boolean tintTeal,
            String label,
            String displayVal,
            String copyVal,
            StringBuilder allBuilder,
            boolean addBottomDivider
    ) {
        allBuilder.append(label).append(": ").append(copyVal).append("\n");

        LinearLayout row = new LinearLayout(this);
        row.setOrientation(LinearLayout.HORIZONTAL);
        row.setGravity(Gravity.CENTER_VERTICAL);
        row.setPadding(dp(18), dp(15), dp(14), dp(15));

        FrameLayout iconBox = new FrameLayout(this);
        iconBox.setBackground(roundedBox(
                isDark ? Color.parseColor("#0F2D2A") : Color.parseColor("#E6F7F3"),
                0, 0, 12
        ));
        LinearLayout.LayoutParams iblp = new LinearLayout.LayoutParams(dp(42), dp(42));
        iblp.setMarginEnd(dp(14));
        iconBox.setLayoutParams(iblp);

        ImageView iv = new ImageView(this);
        iv.setImageResource(iconRes);
        if (tintTeal) {
            iv.setColorFilter(Color.parseColor("#0D9488"));
        }
        FrameLayout.LayoutParams ivlp = new FrameLayout.LayoutParams(dp(20), dp(20), Gravity.CENTER);
        iconBox.addView(iv, ivlp);
        row.addView(iconBox);

        LinearLayout mid = new LinearLayout(this);
        mid.setOrientation(LinearLayout.VERTICAL);
        mid.setLayoutParams(new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f));

        TextView tvLbl = new TextView(this);
        tvLbl.setText(label);
        tvLbl.setTextSize(11f);
        tvLbl.setTypeface(null, Typeface.BOLD);
        tvLbl.setTextColor(Color.parseColor("#64748B"));
        mid.addView(tvLbl);

        TextView tvVal = new TextView(this);
        tvVal.setText(displayVal);
        tvVal.setTextSize(15f);
        tvVal.setTypeface(null, Typeface.BOLD);
        tvVal.setTextColor(isDark ? Color.WHITE : Color.parseColor("#0F172A"));
        tvVal.setPadding(0, dp(2), 0, 0);
        mid.addView(tvVal);
        row.addView(mid);

        ImageButton btnCopy = new ImageButton(this);
        btnCopy.setImageResource(R.drawable.ic_copy);
        btnCopy.setColorFilter(Color.parseColor("#94A3B8"));
        btnCopy.setBackground(null);
        btnCopy.setPadding(dp(8), dp(8), dp(8), dp(8));
        btnCopy.setOnClickListener(v -> {
            copyToClipboard(label, copyVal, label + " কপি হয়েছে");
            btnCopy.setImageResource(R.drawable.ic_check_green);
            btnCopy.clearColorFilter();
            btnCopy.postDelayed(() -> {
                btnCopy.setImageResource(R.drawable.ic_copy);
                btnCopy.setColorFilter(Color.parseColor("#94A3B8"));
            }, 1500);
        });
        row.addView(btnCopy, new LinearLayout.LayoutParams(dp(38), dp(38)));

        parent.addView(row);
        if (addBottomDivider) {
            parent.addView(createDivider());
        }
    }

    // =========================================================================
    // UI & Formatting Helpers
    // =========================================================================
    public static void loadAvatarImageInto(ImageView target, String url, int radiusPx) {
        if (url == null || url.isEmpty()) return;
        try {
            if (url.startsWith("data:image/")) {
                int comma = url.indexOf(',');
                if (comma > 0) {
                    byte[] bytes = Base64.decode(url.substring(comma + 1), Base64.DEFAULT);
                    if (radiusPx > 0) {
                        Glide.with(target.getContext())
                                .load(bytes)
                                .transform(new CenterCrop(), new RoundedCorners(radiusPx))
                                .into(target);
                    } else {
                        Glide.with(target.getContext())
                                .load(bytes)
                                .circleCrop()
                                .into(target);
                    }
                    return;
                }
            }
            if (radiusPx > 0) {
                Glide.with(target.getContext())
                        .load(url)
                        .transform(new CenterCrop(), new RoundedCorners(radiusPx))
                        .into(target);
            } else {
                Glide.with(target.getContext())
                        .load(url)
                        .circleCrop()
                        .into(target);
            }
        } catch (Exception ignored) {
        }
    }

    private LinearLayout createSurfaceCard() {
        LinearLayout card = new LinearLayout(this);
        card.setOrientation(LinearLayout.VERTICAL);
        card.setBackground(roundedBox(
                isDark ? Color.parseColor("#111827") : Color.WHITE,
                isDark ? Color.parseColor("#1E293B") : Color.parseColor("#E2E8F0"),
                dp(1), 18
        ));
        return card;
    }

    private View createDivider() {
        View v = new View(this);
        v.setLayoutParams(new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, dp(1)));
        v.setBackgroundColor(isDark ? Color.parseColor("#1E293B") : Color.parseColor("#F1F5F9"));
        return v;
    }

    private TextView createFieldLabel(String text) {
        TextView tv = new TextView(this);
        tv.setText(text);
        tv.setTextSize(13f);
        tv.setTypeface(null, Typeface.BOLD);
        tv.setTextColor(isDark ? Color.parseColor("#CBD5E1") : Color.parseColor("#374151"));
        tv.setPadding(0, 0, 0, dp(7));
        return tv;
    }

    private EditText createStyledEditText(String value, String hint, int inputType) {
        EditText et = new EditText(this);
        et.setText(value);
        et.setHint(hint);
        et.setInputType(inputType);
        et.setTextSize(14.5f);
        et.setTextColor(isDark ? Color.WHITE : Color.parseColor("#111827"));
        et.setHintTextColor(Color.parseColor("#94A3B8"));
        et.setPadding(dp(14), dp(13), dp(14), dp(13));
        et.setBackground(roundedBox(
                isDark ? Color.parseColor("#1A2333") : Color.parseColor("#F3F4F6"),
                isDark ? Color.parseColor("#334155") : Color.TRANSPARENT,
                dp(1), 12
        ));
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT
        );
        lp.bottomMargin = dp(16);
        et.setLayoutParams(lp);
        return et;
    }

    private View createPickerRow(String displayValue, boolean filled, @DrawableRes int rightIconRes, Runnable onClick) {
        LinearLayout row = new LinearLayout(this);
        row.setOrientation(LinearLayout.HORIZONTAL);
        row.setGravity(Gravity.CENTER_VERTICAL);
        row.setPadding(dp(14), dp(13), dp(14), dp(13));
        row.setBackground(roundedBox(
                isDark ? Color.parseColor("#1A2333") : Color.parseColor("#F3F4F6"),
                isDark ? Color.parseColor("#334155") : Color.TRANSPARENT,
                dp(1), 12
        ));
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT
        );
        lp.bottomMargin = dp(16);
        row.setLayoutParams(lp);

        TextView tv = new TextView(this);
        tv.setText(displayValue);
        tv.setTextSize(14.5f);
        tv.setTextColor(filled
                ? (isDark ? Color.WHITE : Color.parseColor("#111827"))
                : Color.parseColor("#94A3B8"));
        row.addView(tv, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f));

        ImageView iv = new ImageView(this);
        iv.setImageResource(rightIconRes);
        iv.setColorFilter(Color.parseColor("#64748B"));
        row.addView(iv, new LinearLayout.LayoutParams(dp(18), dp(18)));

        row.setOnClickListener(v -> onClick.run());
        return row;
    }

    private ImageView createVerifiedCircleBadge() {
        ImageView iv = new ImageView(this);
        iv.setImageResource(R.drawable.ic_check_green);
        return iv;
    }

    private LinearLayout createProviderPill(@DrawableRes int logoRes, boolean verified) {
        LinearLayout pill = new LinearLayout(this);
        pill.setOrientation(LinearLayout.HORIZONTAL);
        pill.setGravity(Gravity.CENTER_VERTICAL);
        pill.setPadding(dp(14), dp(7), dp(14), dp(7));
        pill.setBackground(roundedBox(
                isDark ? Color.parseColor("#1A2333") : Color.WHITE,
                isDark ? Color.parseColor("#334155") : Color.parseColor("#CBD5E1"),
                dp(1), 24
        ));

        ImageView logo = new ImageView(this);
        logo.setImageResource(logoRes);
        pill.addView(logo, new LinearLayout.LayoutParams(dp(18), dp(18)));

        if (verified) {
            ImageView chk = new ImageView(this);
            chk.setImageResource(R.drawable.ic_check_green);
            LinearLayout.LayoutParams clp = new LinearLayout.LayoutParams(dp(15), dp(15));
            clp.setMarginStart(dp(6));
            pill.addView(chk, clp);
        } else {
            TextView plus = new TextView(this);
            plus.setText("+");
            plus.setTextSize(12f);
            plus.setTypeface(null, Typeface.BOLD);
            plus.setTextColor(Color.parseColor("#94A3B8"));
            plus.setPadding(dp(6), 0, 0, 0);
            pill.addView(plus);
        }
        return pill;
    }

    private void showChoiceDialog(String title, String[] options, String current, StringConsumer onPicked) {
        int checked = 0;
        for (int i = 0; i < options.length; i++) {
            if (options[i].equalsIgnoreCase(current)) {
                checked = i;
                break;
            }
        }
        new AlertDialog.Builder(this)
                .setTitle(title)
                .setSingleChoiceItems(options, checked, (d, which) -> {
                    d.dismiss();
                    onPicked.accept(options[which]);
                })
                .show();
    }

    private void copyToClipboard(String label, String value, String toastMsg) {
        ClipboardManager cm = (ClipboardManager) getSystemService(Context.CLIPBOARD_SERVICE);
        if (cm != null) {
            cm.setPrimaryClip(ClipData.newPlainText(label, value));
            Toast.makeText(this, toastMsg, Toast.LENGTH_SHORT).show();
        }
    }

    private GradientDrawable roundedBox(int fill, int stroke, int strokeWidthPx, int radiusDp) {
        GradientDrawable gd = new GradientDrawable();
        gd.setColor(fill);
        gd.setCornerRadius(dp(radiusDp));
        if (strokeWidthPx > 0 && stroke != 0) {
            gd.setStroke(strokeWidthPx, stroke);
        }
        return gd;
    }

    private int dp(int value) {
        return (int) TypedValue.applyDimension(
                TypedValue.COMPLEX_UNIT_DIP,
                value,
                getResources().getDisplayMetrics()
        );
    }

    private static boolean notEmpty(@Nullable String s) {
        return s != null && !s.trim().isEmpty();
    }

    private static String optStr(JsonObject obj, String key, String fallback) {
        if (obj != null && obj.has(key) && !obj.get(key).isJsonNull()) {
            String v = obj.get(key).getAsString();
            if (v != null && !v.isEmpty()) return v;
        }
        return fallback;
    }

    private static String toBn(int num) {
        String s = String.valueOf(num);
        StringBuilder sb = new StringBuilder();
        for (int i = 0; i < s.length(); i++) {
            char c = s.charAt(i);
            if (c >= '0' && c <= '9') sb.append(BN_DIGITS[c - '0']);
            else sb.append(c);
        }
        return sb.toString();
    }

    private static String toBnStr(String s) {
        StringBuilder sb = new StringBuilder();
        for (int i = 0; i < s.length(); i++) {
            char c = s.charAt(i);
            if (c >= '0' && c <= '9') sb.append(BN_DIGITS[c - '0']);
            else sb.append(c);
        }
        return sb.toString();
    }

    private static String formatBnTaka(double amount) {
        if (amount <= 0) return "০ টাকা";
        String numStr = (amount == Math.floor(amount))
                ? String.valueOf((int) amount)
                : String.format(Locale.US, "%.1f", amount);
        return toBnStr(numStr) + " টাকা";
    }

    private static String formatBnDate(@Nullable String iso, boolean withComma) {
        if (iso == null || iso.isEmpty()) return "";
        try {
            SimpleDateFormat sdf = new SimpleDateFormat(
                    iso.contains(".") ? "yyyy-MM-dd'T'HH:mm:ss.SSS'Z'" : "yyyy-MM-dd'T'HH:mm:ss'Z'",
                    Locale.US
            );
            sdf.setTimeZone(TimeZone.getTimeZone("UTC"));
            Date dt = sdf.parse(iso);
            if (dt == null) return "";
            Calendar c = Calendar.getInstance();
            c.setTime(dt);
            String d = toBn(c.get(Calendar.DAY_OF_MONTH));
            String m = BN_MONTHS[c.get(Calendar.MONTH)];
            String y = toBn(c.get(Calendar.YEAR));
            return withComma ? (d + " " + m + ", " + y) : (d + " " + m + " " + y);
        } catch (Exception e) {
            return "";
        }
    }

    private interface StringConsumer {
        void accept(String value);
    }

    private static TextWatcher simpleWatcher(StringConsumer consumer) {
        return new TextWatcher() {
            @Override public void beforeTextChanged(CharSequence s, int start, int count, int after) {}
            @Override public void onTextChanged(CharSequence s, int start, int before, int count) {}
            @Override public void afterTextChanged(Editable s) {
                consumer.accept(s != null ? s.toString() : "");
            }
        };
    }
}
