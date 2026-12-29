package com.learnix.app.ui.profile;

import android.app.AlertDialog;
import android.app.DatePickerDialog;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.net.Uri;
import android.os.Bundle;
import android.text.Editable;
import android.text.InputType;
import android.text.TextUtils;
import android.text.TextWatcher;
import android.text.method.HideReturnsTransformationMethod;
import android.text.method.PasswordTransformationMethod;
import android.util.Base64;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.widget.EditText;
import android.widget.FrameLayout;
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
import androidx.core.content.ContextCompat;
import androidx.core.content.res.ResourcesCompat;

import com.bumptech.glide.Glide;
import com.bumptech.glide.load.resource.bitmap.CenterCrop;
import com.bumptech.glide.load.resource.bitmap.RoundedCorners;
import com.google.gson.JsonObject;
import com.google.gson.JsonParser;
import com.learnix.app.BuildConfig;
import com.learnix.app.LearnixNativeCore;
import com.learnix.app.R;
import com.learnix.app.core.ApiClient;
import com.learnix.app.core.BrowserLauncher;
import com.learnix.app.core.ForceUpdateManager;
import com.learnix.app.core.SoundManager;
import com.learnix.app.core.ThemeManager;
import com.learnix.app.core.UiInsets;
import com.learnix.app.data.Models;
import com.learnix.app.ui.auth.AuthActivity;
import com.learnix.app.ui.course.CourseDetailActivity;

import java.io.ByteArrayOutputStream;
import java.io.File;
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
 * 1:1 Pixel-Exact Native Sub-Pages for `#profile` matching `Learnix home redesign.html`:
 * - `#edit` (`MODE_EDIT_PROFILE`: 3-tab `#EDE8FA` `.seg` `ব্যক্তিগত` | `একাডেমিক` | `লিঙ্কিং`, dashed `#9B6CF6` photo upload `.up`, `.cta` `কনফার্ম করো`)
 * - `#subs` (`MODE_SUBSCRIPTION`: Royal Nebula `.wc` `PREMIUM+` card + `সাবস্ক্রিপশন হিস্ট্রি` `.bx.nt` cards)
 * - `#history` (`MODE_HISTORY`: `.bx` `.li` enrolled courses & completed lessons history)
 * - `#gift` (`MODE_GIFT`: `.mt` `গিফট কোড আছে?` + `.bx.pad` coupon validation & copy for checkout)
 * - `#settings` (`MODE_APP_SETTINGS`: `.bx.pad` switches `নোটিফিকেশন`, `ভিডিও autoplay`, `শুধু Wi-Fi তে ডাউনলোড`, ভাষা, থিম, সাউন্ড + `.bx` `ক্যাশ পরিষ্কার করো`)
 * - `#account` (`MODE_ACCOUNT_INFO`: `.bx` `.li` rows `নাম`, `ইমেইল`, `প্ল্যান`, `পাসওয়ার্ড বদলাও`, `USER ID` + copy)
 * - `#password` (`MODE_PASSWORD`: `.bx.pad` password update wired to `PATCH /auth/me`)
 * - `#support` (`MODE_SUPPORT`: expandable FAQ cards `ভিডিও চলছে না?`, `ডাউনলোড কোথায় পাবো?` + message form)
 * - `#about` (`MODE_ABOUT`: `.mt` Learnix card + `.bx` `Privacy Policy` & `Terms of Service`)
 * - `#streak` (`MODE_STREAK`: `.mt` live streak days + widget instructions)
 * - `#logout` (`MODE_LOGOUT`: `.mt` `লগ আউট করবে?` + `.cta` `হ্যাঁ, লগ আউট` + `.alt` `না, থাকবো`)
 * - `#delete` (`MODE_DELETE_ACCOUNT`: `.mt` `সব তথ্য মুছে যাবে` + `DELETE` confirmation + `.cta.red` `ডিলিট করো`)
 */
public class ProfileSubPageActivity extends AppCompatActivity {
    public static final String EXTRA_MODE = "extra_mode";
    public static final String EXTRA_TAB = "extra_tab";

    public static final String MODE_EDIT_PROFILE = "edit_profile";
    public static final String MODE_SUBSCRIPTION = "subscription";
    public static final String MODE_APP_SETTINGS = "app_settings";
    public static final String MODE_ACCOUNT_INFO = "account_info";
    public static final String MODE_PASSWORD = "password";
    public static final String MODE_HISTORY = "history";
    public static final String MODE_GIFT = "gift";
    public static final String MODE_SUPPORT = "support";
    public static final String MODE_ABOUT = "about";
    public static final String MODE_STREAK = "streak";
    public static final String MODE_LOGOUT = "logout";
    public static final String MODE_DELETE_ACCOUNT = "delete_account";

    private static final String PREFS_APP_SETTINGS = "learnix_app_settings_prefs";
    private static final String[] LEVEL_OPTIONS = {
            "SSC", "HSC", "Alim", "Admission", "Class 9", "Class 8", "Class 7", "Class 6", "Class 5"
    };
    private static final String[] GROUP_OPTIONS = {
            "Science", "Business Studies", "Humanities", "General"
    };
    private static final String[] BATCH_OPTIONS = {
            "SSC 2027", "SSC 2028", "SSC 2026",
            "HSC 2027", "HSC 2028", "HSC 2026",
            "Alim 2027", "Alim 2028", "Alim 2026",
            "Admission", "Class 9", "Class 8", "Class 7", "Class 6", "Class 5"
    };
    private static final String[] GENDER_OPTIONS = {"ছাত্র", "ছাত্রী"};
    private static final String[] BN_DIGITS = {"০", "১", "২", "৩", "৪", "৫", "৬", "৭", "৮", "৯"};
    private static final String[] BN_MONTHS = {
            "জানুয়ারি", "ফেব্রুয়ারি", "মার্চ", "এপ্রিল", "মে", "জুন",
            "জুলাই", "আগস্ট", "সেপ্টেম্বর", "অক্টোবর", "নভেম্বর", "ডিসেম্বর"
    };

    private boolean isDark;
    private Typeface fontBold;
    private Typeface fontExtraBold;
    private Typeface fontBnBold;

    private String mode = MODE_EDIT_PROFILE;
    private String activeTab = "personal"; // personal | academic | linking

    // Parsed profile state
    private String fullNameVal = "";
    private String dobVal = "";
    private String genderVal = "ছাত্র";
    private String avatarUrlVal = null;
    private String avatarColorVal = "#6A1FE8";
    private String institutionVal = "";
    private String levelVal = "SSC";
    private String groupVal = "Science";
    private String batchVal = "SSC 2027";
    private String phoneVal = "";
    private String facebookIdVal = "";
    private String newPasswordVal = "";
    private String confirmPasswordVal = "";
    private boolean saving = false;

    private TextView tvTopHeaderTitle;
    private LinearLayout rootBodyContainer;
    private FrameLayout avatarPreviewContainer;
    private TextView btnBottomConfirm;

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
        fontBold = ResourcesCompat.getFont(this, R.font.plus_jakarta_sans_bold);
        fontExtraBold = ResourcesCompat.getFont(this, R.font.plus_jakarta_sans_extrabold);
        fontBnBold = ResourcesCompat.getFont(this, R.font.hind_siliguri_bold);

        if (getIntent() != null) {
            String m = getIntent().getStringExtra(EXTRA_MODE);
            if (m != null && !m.isEmpty()) mode = m;
            String t = getIntent().getStringExtra(EXTRA_TAB);
            if (t != null && !t.isEmpty()) {
                if ("password".equalsIgnoreCase(t)) {
                    mode = MODE_PASSWORD;
                } else {
                    activeTab = t;
                }
            }
        }

        Models.User user = ApiClient.getCachedUser();
        if (user == null) {
            finish();
            return;
        }
        hydrateFromUser(user);
        buildRootScaffold();
        ThemeManager.attachPendingRevealIfAny(this);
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
        int pageBg = Color.parseColor(isDark ? "#0D0919" : "#F7F5FC");
        int cardSurface = Color.parseColor(isDark ? "#1A1430" : "#FFFFFF");
        int cardStroke = Color.parseColor(isDark ? "#2C2450" : "#ECE7F8");
        int textPrimary = Color.parseColor(isDark ? "#EFECFA" : "#17122E");

        LinearLayout screen = new LinearLayout(this);
        screen.setOrientation(LinearLayout.VERTICAL);
        screen.setBackgroundColor(pageBg);
        screen.setLayoutParams(new ViewGroup.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT
        ));

        // 1:1 .pv > .th Rounded-26dp Sticky White Header Bar
        LinearLayout topBar = new LinearLayout(this);
        topBar.setOrientation(LinearLayout.HORIZONTAL);
        topBar.setGravity(Gravity.CENTER_VERTICAL);
        GradientDrawable thBg = new GradientDrawable();
        thBg.setColor(Color.parseColor(isDark ? "#F21A1430" : "#F2FFFFFF"));
        float r26 = dp(26);
        thBg.setCornerRadii(new float[]{0f, 0f, 0f, 0f, r26, r26, r26, r26});
        topBar.setBackground(thBg);
        topBar.setElevation(dp(6));
        topBar.setPadding(dp(18), dp(12), dp(18), dp(12));
        UiInsets.applyTopInset(topBar);

        ImageButton btnBack = new ImageButton(this);
        btnBack.setImageResource(R.drawable.ic_back);
        btnBack.setColorFilter(textPrimary);
        GradientDrawable backBg = new GradientDrawable();
        backBg.setCornerRadius(dp(15));
        backBg.setColor(cardSurface);
        backBg.setStroke(dp(1), cardStroke);
        btnBack.setBackground(backBg);
        btnBack.setElevation(dp(2));
        btnBack.setPadding(dp(11), dp(11), dp(11), dp(11));
        btnBack.setOnClickListener(v -> finish());
        topBar.addView(btnBack, new LinearLayout.LayoutParams(dp(44), dp(44)));

        tvTopHeaderTitle = new TextView(this);
        tvTopHeaderTitle.setText(resolveHeaderTitle());
        tvTopHeaderTitle.setTextColor(textPrimary);
        tvTopHeaderTitle.setTextSize(TypedValue.COMPLEX_UNIT_SP, 19.5f);
        tvTopHeaderTitle.setTypeface(fontBnBold != null ? fontBnBold : Typeface.DEFAULT_BOLD);
        LinearLayout.LayoutParams hlp = new LinearLayout.LayoutParams(
                0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f
        );
        hlp.setMarginStart(dp(14));
        topBar.addView(tvTopHeaderTitle, hlp);
        screen.addView(topBar);

        // Scrollable Body
        ScrollView scroll = new ScrollView(this);
        scroll.setFillViewport(true);
        scroll.setClipToPadding(false);
        scroll.setOverScrollMode(View.OVER_SCROLL_NEVER);
        LinearLayout.LayoutParams slp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, 0, 1f
        );
        scroll.setLayoutParams(slp);
        UiInsets.applyBottomInset(scroll);

        rootBodyContainer = new LinearLayout(this);
        rootBodyContainer.setOrientation(LinearLayout.VERTICAL);
        rootBodyContainer.setPadding(dp(18), dp(8), dp(18), dp(32));
        scroll.addView(rootBodyContainer);
        screen.addView(scroll);

        setContentView(screen);
        renderCurrentMode();
    }

    private String resolveHeaderTitle() {
        boolean bn = !"en".equals(SoundManager.getLanguage(this));
        switch (mode) {
            case MODE_SUBSCRIPTION:
                return bn ? "সাবস্ক্রিপশন" : "Subscription";
            case MODE_APP_SETTINGS:
                return bn ? "অ্যাপ সেটিংস" : "App Settings";
            case MODE_ACCOUNT_INFO:
                return bn ? "অ্যাকাউন্ট ইনফো" : "Account Info";
            case MODE_PASSWORD:
                return bn ? "পাসওয়ার্ড বদলাও" : "Change Password";
            case MODE_HISTORY:
                return bn ? "হিস্ট্রি" : "History";
            case MODE_GIFT:
                return bn ? "গিফট" : "Gift Code";
            case MODE_SUPPORT:
                return bn ? "সাপোর্ট" : "Support";
            case MODE_ABOUT:
                return bn ? "আমাদের সম্পর্কে" : "About Us";
            case MODE_STREAK:
                return bn ? "স্ট্রিক উইজেট" : "Streak Widget";
            case MODE_LOGOUT:
                return bn ? "লগ আউট" : "Log Out";
            case MODE_DELETE_ACCOUNT:
                return bn ? "অ্যাকাউন্ট ডিলিট" : "Delete Account";
            default:
                return bn ? "প্রোফাইল এডিট" : "Edit Profile";
        }
    }

    private void renderCurrentMode() {
        if (tvTopHeaderTitle != null) {
            tvTopHeaderTitle.setText(resolveHeaderTitle());
        }
        rootBodyContainer.removeAllViews();
        switch (mode) {
            case MODE_SUBSCRIPTION:
                renderSubscriptionView();
                break;
            case MODE_APP_SETTINGS:
                renderAppSettingsView();
                break;
            case MODE_ACCOUNT_INFO:
                renderAccountInfoView();
                break;
            case MODE_PASSWORD:
                renderPasswordView();
                break;
            case MODE_HISTORY:
                renderHistoryView();
                break;
            case MODE_GIFT:
                renderGiftView();
                break;
            case MODE_SUPPORT:
                renderSupportView();
                break;
            case MODE_ABOUT:
                renderAboutView();
                break;
            case MODE_STREAK:
                renderStreakView();
                break;
            case MODE_LOGOUT:
                renderLogoutView();
                break;
            case MODE_DELETE_ACCOUNT:
                renderDeleteAccountView();
                break;
            default:
                renderEditProfileView();
                break;
        }
    }

    // =========================================================================
    // 1. #edit (3-tab .seg ব্যক্তিগত | একাডেমিক | লিঙ্কিং + .bx.pad + .cta কনফার্ম করো)
    // =========================================================================
    private void renderEditProfileView() {
        // .seg { display:flex; background:#ede8fa; border-radius:18px; padding:5px; margin-bottom:14px }
        LinearLayout seg = new LinearLayout(this);
        seg.setOrientation(LinearLayout.HORIZONTAL);
        seg.setPadding(dp(5), dp(5), dp(5), dp(5));
        LinearLayout.LayoutParams segLp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        segLp.bottomMargin = dp(14);
        seg.setLayoutParams(segLp);
        seg.setBackground(roundedBox(
                Color.parseColor(isDark ? "#221A3D" : "#EDE8FA"), 0, 0, 18));

        String[][] tabs = {
                {"personal", "ব্যক্তিগত"},
                {"academic", "একাডেমিক"},
                {"linking", "লিঙ্কিং"}
        };
        for (String[] t : tabs) {
            final String key = t[0];
            boolean active = key.equals(activeTab);

            TextView btn = new TextView(this);
            btn.setLayoutParams(new LinearLayout.LayoutParams(
                    0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f));
            btn.setGravity(Gravity.CENTER);
            btn.setPadding(dp(6), dp(11), dp(6), dp(11));
            btn.setText(t[1]);
            btn.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13.5f);
            btn.setTypeface(fontBnBold != null ? fontBnBold : Typeface.DEFAULT_BOLD);
            if (active) {
                btn.setBackground(roundedBox(
                        Color.parseColor(isDark ? "#1A1430" : "#FFFFFF"), 0, 0, 14));
                btn.setTextColor(Color.parseColor(isDark ? "#DDD6FE" : "#5B16D0"));
                btn.setElevation(dp(2));
            } else {
                btn.setTextColor(Color.parseColor(isDark ? "#A59EC2" : "#5B5578"));
            }
            btn.setOnClickListener(v -> {
                activeTab = key;
                renderCurrentMode();
            });
            seg.addView(btn);
        }
        rootBodyContainer.addView(seg);

        LinearLayout bxPad = createBxPadCard();
        if ("personal".equals(activeTab)) {
            buildPersonalTab(bxPad);
        } else if ("academic".equals(activeTab)) {
            buildAcademicTab(bxPad);
        } else {
            buildLinkingTab(bxPad);
        }
        rootBodyContainer.addView(bxPad);

        btnBottomConfirm = makePurpleCta(saving ? "সংরক্ষণ হচ্ছে..." : "কনফার্ম করো");
        btnBottomConfirm.setEnabled(!saving);
        LinearLayout.LayoutParams ctaLp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, dp(52));
        ctaLp.topMargin = dp(14);
        btnBottomConfirm.setLayoutParams(ctaLp);
        btnBottomConfirm.setOnClickListener(v -> submitEditProfile());
        rootBodyContainer.addView(btnBottomConfirm);
    }

    private void buildPersonalTab(LinearLayout parent) {
        // Centered 92dp rounded-30dp .av.sm + dashed #9B6CF6 .up upload box
        avatarPreviewContainer = new FrameLayout(this);
        LinearLayout.LayoutParams avLp = new LinearLayout.LayoutParams(dp(92), dp(92));
        avLp.gravity = Gravity.CENTER_HORIZONTAL;
        avLp.bottomMargin = dp(14);
        avatarPreviewContainer.setLayoutParams(avLp);
        populateAvatarPreview(avatarPreviewContainer);
        parent.addView(avatarPreviewContainer);

        TextView upBox = new TextView(this);
        upBox.setLayoutParams(new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT));
        upBox.setGravity(Gravity.CENTER);
        upBox.setPadding(dp(12), dp(12), dp(12), dp(12));
        upBox.setText("⬆ ছবি আপলোড করো (PNG/JPEG, 2MB)");
        upBox.setTextColor(Color.parseColor(isDark ? "#DDD6FE" : "#5B16D0"));
        upBox.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13f);
        upBox.setTypeface(fontBnBold != null ? fontBnBold : Typeface.DEFAULT_BOLD);
        GradientDrawable dashed = new GradientDrawable();
        dashed.setCornerRadius(dp(15));
        dashed.setColor(Color.parseColor(isDark ? "#20183B" : "#FBFAFF"));
        dashed.setStroke(Math.max(1, dp(1.5f)), Color.parseColor("#9B6CF6"), dp(6), dp(4));
        upBox.setBackground(dashed);
        upBox.setOnClickListener(v -> pickPhotoLauncher.launch("image/*"));
        parent.addView(upBox);

        parent.addView(createFieldLabel("নাম"));
        EditText etName = createStyledEditText(fullNameVal, "তোমার নাম", InputType.TYPE_CLASS_TEXT);
        etName.addTextChangedListener(simpleWatcher(s -> fullNameVal = s));
        parent.addView(etName);

        parent.addView(createFieldLabel("জন্ম তারিখ"));
        parent.addView(createPickerRow(
                dobVal.isEmpty() ? "MM/DD/YYYY" : dobVal,
                !dobVal.isEmpty(),
                R.drawable.ic_calendar_line,
                this::openDobPicker
        ));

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
        parent.addView(createFieldLabel("শিক্ষা প্রতিষ্ঠানের নাম"));
        EditText etInst = createStyledEditText(institutionVal, "স্কুল বা কলেজের নাম", InputType.TYPE_CLASS_TEXT);
        etInst.addTextChangedListener(simpleWatcher(s -> institutionVal = s));
        parent.addView(etInst);

        parent.addView(createFieldLabel("কী নিয়ে চর্চা করতে চাও?"));
        parent.addView(createPickerRow(
                levelVal,
                true,
                R.drawable.ic_chevron_down,
                () -> showChoiceDialog("কী নিয়ে চর্চা করতে চাও?", LEVEL_OPTIONS, levelVal, picked -> {
                    levelVal = picked;
                    renderCurrentMode();
                })
        ));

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

        parent.addView(createFieldLabel("Phone"));
        EditText etPhone = createStyledEditText(phoneVal, "01XXXXXXXXX", InputType.TYPE_CLASS_PHONE);
        etPhone.addTextChangedListener(simpleWatcher(s -> phoneVal = s));
        parent.addView(etPhone);

        parent.addView(createFieldLabel("Email"));
        EditText etEmail = createStyledEditText(email, "", InputType.TYPE_TEXT_VARIATION_EMAIL_ADDRESS);
        etEmail.setEnabled(false);
        etEmail.setFocusable(false);
        parent.addView(etEmail);

        LinearLayout lkRow = new LinearLayout(this);
        lkRow.setOrientation(LinearLayout.HORIZONTAL);
        lkRow.setGravity(Gravity.CENTER_VERTICAL);
        lkRow.setPadding(0, dp(14), 0, dp(4));

        TextView tvG = new TextView(this);
        tvG.setLayoutParams(new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f));
        tvG.setText("Google অ্যাকাউন্ট");
        tvG.setTextColor(ContextCompat.getColor(this, R.color.text_primary));
        tvG.setTextSize(TypedValue.COMPLEX_UNIT_SP, 14f);
        tvG.setTypeface(fontBnBold != null ? fontBnBold : Typeface.DEFAULT_BOLD);
        lkRow.addView(tvG);

        TextView tvStatus = new TextView(this);
        tvStatus.setText(googleLinked ? "✓ যুক্ত" : "যুক্ত নয়");
        tvStatus.setTextColor(Color.parseColor(googleLinked ? "#059669" : "#756F8C"));
        tvStatus.setTextSize(TypedValue.COMPLEX_UNIT_SP, 14f);
        tvStatus.setTypeface(fontBnBold != null ? fontBnBold : Typeface.DEFAULT_BOLD);
        lkRow.addView(tvStatus);
        parent.addView(lkRow);

        TextView btnChangePass = new TextView(this);
        LinearLayout.LayoutParams cpLp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        cpLp.topMargin = dp(12);
        btnChangePass.setLayoutParams(cpLp);
        btnChangePass.setText("পাসওয়ার্ড বদলাও →");
        btnChangePass.setTextColor(Color.parseColor(isDark ? "#C4B5FD" : "#5B16D0"));
        btnChangePass.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13.5f);
        btnChangePass.setTypeface(fontBnBold != null ? fontBnBold : Typeface.DEFAULT_BOLD);
        btnChangePass.setOnClickListener(v -> {
            mode = MODE_PASSWORD;
            renderCurrentMode();
        });
        parent.addView(btnChangePass);
    }

    // =========================================================================
    // 2. #password (পাসওয়ার্ড বদলাও)
    // =========================================================================
    private void renderPasswordView() {
        LinearLayout bxPad = createBxPadCard();

        bxPad.addView(createFieldLabel("নতুন পাসওয়ার্ড"));
        bxPad.addView(createPasswordInputRow(newPasswordVal, s -> newPasswordVal = s));

        bxPad.addView(createFieldLabel("নতুন পাসওয়ার্ড নিশ্চিত করো"));
        bxPad.addView(createPasswordInputRow(confirmPasswordVal, s -> confirmPasswordVal = s));

        TextView btnSave = makePurpleCta(saving ? "সেভ হচ্ছে..." : "সেভ করো");
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, dp(50));
        lp.topMargin = dp(16);
        btnSave.setLayoutParams(lp);
        btnSave.setOnClickListener(v -> {
            if (newPasswordVal.trim().length() < 6) {
                Toast.makeText(this, "নতুন পাসওয়ার্ড কমপক্ষে ৬ অক্ষরের হতে হবে।", Toast.LENGTH_SHORT).show();
                return;
            }
            if (!newPasswordVal.equals(confirmPasswordVal)) {
                Toast.makeText(this, "পাসওয়ার্ড দুটো মিলছে না।", Toast.LENGTH_SHORT).show();
                return;
            }
            submitEditProfile();
        });
        bxPad.addView(btnSave);

        rootBodyContainer.addView(bxPad);
    }

    private View createPasswordInputRow(String initialVal, StringConsumer onChange) {
        FrameLayout wrap = new FrameLayout(this);
        wrap.setLayoutParams(new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT));

        EditText et = createStyledEditText(initialVal, "••••••••",
                InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_PASSWORD);
        et.setTransformationMethod(PasswordTransformationMethod.getInstance());
        et.setLayoutParams(new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, dp(50)));
        et.setPadding(dp(14), 0, dp(44), 0);
        et.addTextChangedListener(simpleWatcher(onChange));
        wrap.addView(et);

        ImageButton btnEye = new ImageButton(this);
        btnEye.setImageResource(R.drawable.ic_eye_open);
        btnEye.setColorFilter(Color.parseColor("#756F8C"));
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

    // =========================================================================
    // 3. #subs (সাবস্ক্রিপশন: Royal Nebula .wc Card + সাবস্ক্রিপশন হিস্ট্রি .bx.nt)
    // =========================================================================
    private void renderSubscriptionView() {
        ProgressBar loader = new ProgressBar(this);
        LinearLayout.LayoutParams llp = new LinearLayout.LayoutParams(dp(34), dp(34));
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
        Models.SubscriptionSummary sub = data != null ? data.subscription : null;
        String tier = (sub != null && sub.activeTier != null) ? sub.activeTier : "STANDARD";
        boolean hasEnrolled = data != null && data.enrolledCourses != null && !data.enrolledCourses.isEmpty();
        boolean isPremium = "PREMIUM".equalsIgnoreCase(tier) || "PAID_AD_FREE".equalsIgnoreCase(tier) || hasEnrolled;

        // 1:1 #subs .wc Royal Nebula Card
        LinearLayout wc = new LinearLayout(this);
        wc.setOrientation(LinearLayout.VERTICAL);
        wc.setPadding(dp(22), dp(22), dp(22), dp(22));
        GradientDrawable wcBg = new GradientDrawable(
                GradientDrawable.Orientation.TL_BR,
                new int[]{Color.parseColor("#5B16D0"), Color.parseColor("#3B118F"), Color.parseColor("#160633")}
        );
        wcBg.setCornerRadius(dp(28));
        wc.setBackground(wcBg);
        wc.setElevation(dp(6));

        LinearLayout topRow = new LinearLayout(this);
        topRow.setOrientation(LinearLayout.HORIZONTAL);
        topRow.setGravity(Gravity.CENTER_VERTICAL);

        TextView tvCrown = new TextView(this);
        tvCrown.setLayoutParams(new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f));
        tvCrown.setText(isPremium ? "PREMIUM+" : "STANDARD");
        tvCrown.setTextColor(Color.parseColor("#CDB6FF"));
        tvCrown.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12f);
        tvCrown.setTypeface(fontExtraBold != null ? fontExtraBold : Typeface.DEFAULT_BOLD);
        tvCrown.setLetterSpacing(0.14f);
        topRow.addView(tvCrown);

        TextView tvState = new TextView(this);
        tvState.setText(isPremium ? "● অ্যাক্টিভ" : "● স্ট্যান্ডার্ড");
        tvState.setTextColor(Color.WHITE);
        tvState.setTextSize(TypedValue.COMPLEX_UNIT_SP, 11f);
        tvState.setTypeface(fontBnBold != null ? fontBnBold : Typeface.DEFAULT_BOLD);
        tvState.setPadding(dp(10), dp(5), dp(10), dp(5));
        tvState.setBackground(roundedBox(Color.parseColor("#24FFFFFF"), 0, 0, 10));
        topRow.addView(tvState);
        wc.addView(topRow);

        TextView tvBatchLabel = new TextView(this);
        tvBatchLabel.setPadding(0, dp(16), 0, dp(2));
        tvBatchLabel.setText(batchVal);
        tvBatchLabel.setTextColor(Color.parseColor("#EFE9FF"));
        tvBatchLabel.setTextSize(TypedValue.COMPLEX_UNIT_SP, 14f);
        wc.addView(tvBatchLabel);

        String planTitle = (sub != null && notEmpty(sub.planTitle))
                ? sub.planTitle
                : (isPremium ? "Premium Plus" : "Standard Plan");
        TextView tvPlan = new TextView(this);
        tvPlan.setText(planTitle);
        tvPlan.setTextColor(Color.WHITE);
        tvPlan.setTextSize(TypedValue.COMPLEX_UNIT_SP, 30f);
        tvPlan.setTypeface(fontExtraBold != null ? fontExtraBold : Typeface.DEFAULT_BOLD);
        wc.addView(tvPlan);

        if (sub != null && notEmpty(sub.dateISO)) {
            TextView tvDate = new TextView(this);
            tvDate.setText(formatBnDate(sub.dateISO, false));
            tvDate.setTextColor(Color.parseColor("#D9CCFA"));
            tvDate.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12.5f);
            tvDate.setPadding(0, dp(2), 0, 0);
            wc.addView(tvDate);
        }

        TextView tvPerks = new TextView(this);
        tvPerks.setText("• আনলিমিটেড পরীক্ষা ও প্র্যাকটিস\n• লাইভ ও রেকর্ডেড ক্লাস");
        tvPerks.setTextColor(Color.WHITE);
        tvPerks.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13.5f);
        tvPerks.setLineSpacing(dp(5), 1f);
        tvPerks.setPadding(0, dp(14), 0, 0);
        wc.addView(tvPerks);

        rootBodyContainer.addView(wc);

        // <h3>সাবস্ক্রিপশন হিস্ট্রি</h3>
        TextView h3 = new TextView(this);
        h3.setText("সাবস্ক্রিপশন হিস্ট্রি");
        h3.setTextColor(ContextCompat.getColor(this, R.color.text_muted));
        h3.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13f);
        h3.setTypeface(fontBnBold != null ? fontBnBold : Typeface.DEFAULT_BOLD);
        h3.setPadding(dp(4), dp(20), dp(4), dp(8));
        rootBodyContainer.addView(h3);

        List<Models.SubscriptionHistoryItem> history = sub != null ? sub.history : null;
        if (history != null && !history.isEmpty()) {
            for (Models.SubscriptionHistoryItem item : history) {
                rootBodyContainer.addView(createSubsHistoryCard(
                        item.title,
                        "ক্রয়ের তারিখ: " + formatBnDate(item.purchasedAt, true),
                        item.orderRef != null ? item.orderRef : "",
                        "৳" + toBnStr(String.valueOf(Math.round(item.amountTaka))),
                        item.courseSlug
                ));
            }
        } else if (hasEnrolled) {
            for (Models.EnrolledCourseItem c : data.enrolledCourses) {
                String ref = "#" + (c.courseId != null && c.courseId.length() > 8
                        ? c.courseId.substring(c.courseId.length() - 8) : "enrolled");
                rootBodyContainer.addView(createSubsHistoryCard(
                        c.title,
                        toBn(c.completedLessons) + "/" + toBn(c.totalLessons) + " লেসন সম্পন্ন",
                        ref,
                        "✓",
                        c.slug
                ));
            }
        } else {
            LinearLayout bxPad = createBxPadCard();
            TextView tvEmpty = new TextView(this);
            tvEmpty.setText("এখনো কোনো সাবস্ক্রিপশন হিস্ট্রি নেই");
            tvEmpty.setGravity(Gravity.CENTER);
            tvEmpty.setTextColor(ContextCompat.getColor(this, R.color.text_muted));
            tvEmpty.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13.5f);
            tvEmpty.setPadding(0, dp(12), 0, dp(12));
            bxPad.addView(tvEmpty);
            rootBodyContainer.addView(bxPad);
        }
    }

    private View createSubsHistoryCard(
            String title,
            String line1,
            String line2,
            String rightAmount,
            @Nullable String slug
    ) {
        LinearLayout card = new LinearLayout(this);
        card.setOrientation(LinearLayout.HORIZONTAL);
        card.setGravity(Gravity.TOP);
        card.setPadding(dp(14), dp(14), dp(14), dp(14));
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        lp.bottomMargin = dp(12);
        card.setLayoutParams(lp);
        card.setBackground(roundedBox(
                Color.parseColor(isDark ? "#1A1430" : "#FFFFFF"),
                Color.parseColor(isDark ? "#2E2452" : "#ECE7F8"),
                dp(1), 22
        ));
        card.setElevation(dp(2));

        FrameLayout iconBox = new FrameLayout(this);
        LinearLayout.LayoutParams iLp = new LinearLayout.LayoutParams(dp(46), dp(46));
        iLp.setMarginEnd(dp(12));
        iconBox.setLayoutParams(iLp);
        iconBox.setBackground(roundedBox(Color.parseColor(isDark ? "#2A204D" : "#EFE7FF"), 0, 0, 15));

        ImageView iv = new ImageView(this);
        iv.setLayoutParams(new FrameLayout.LayoutParams(dp(22), dp(22), Gravity.CENTER));
        iv.setImageResource(R.drawable.ic_nav_courses);
        iv.setColorFilter(Color.parseColor(isDark ? "#C4B5FD" : "#5B16D0"));
        iconBox.addView(iv);
        card.addView(iconBox);

        LinearLayout mid = new LinearLayout(this);
        mid.setOrientation(LinearLayout.VERTICAL);
        mid.setLayoutParams(new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f));

        TextView tvT = new TextView(this);
        tvT.setText(title);
        tvT.setTextColor(ContextCompat.getColor(this, R.color.text_primary));
        tvT.setTextSize(TypedValue.COMPLEX_UNIT_SP, 14.5f);
        tvT.setTypeface(fontBold != null ? fontBold : Typeface.DEFAULT_BOLD);
        mid.addView(tvT);

        TextView tvL1 = new TextView(this);
        tvL1.setText(line1);
        tvL1.setTextColor(ContextCompat.getColor(this, R.color.text_secondary));
        tvL1.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12.5f);
        tvL1.setPadding(0, dp(3), 0, 0);
        mid.addView(tvL1);

        if (notEmpty(line2)) {
            TextView tvL2 = new TextView(this);
            tvL2.setText(line2);
            tvL2.setTextColor(ContextCompat.getColor(this, R.color.text_muted));
            tvL2.setTextSize(TypedValue.COMPLEX_UNIT_SP, 11f);
            tvL2.setPadding(0, dp(2), 0, 0);
            mid.addView(tvL2);
        }
        card.addView(mid);

        TextView tvAmt = new TextView(this);
        tvAmt.setText(rightAmount);
        tvAmt.setTextColor(ContextCompat.getColor(this, R.color.text_primary));
        tvAmt.setTextSize(TypedValue.COMPLEX_UNIT_SP, 15f);
        tvAmt.setTypeface(fontBnBold != null ? fontBnBold : Typeface.DEFAULT_BOLD);
        card.addView(tvAmt);

        if (notEmpty(slug)) {
            card.setOnClickListener(v -> {
                Intent i = new Intent(this, CourseDetailActivity.class);
                i.putExtra("slug", slug);
                i.putExtra("title", title);
                startActivity(i);
            });
        }
        return card;
    }

    // =========================================================================
    // 4. #history (হিস্ট্রি)
    // =========================================================================
    private void renderHistoryView() {
        ProgressBar loader = new ProgressBar(this);
        LinearLayout.LayoutParams llp = new LinearLayout.LayoutParams(dp(34), dp(34));
        llp.gravity = Gravity.CENTER_HORIZONTAL;
        llp.topMargin = dp(40);
        rootBodyContainer.addView(loader, llp);

        ApiClient.get("/student/dashboard", Models.DashboardResponse.class, new ApiClient.Callback<Models.DashboardResponse>() {
            @Override
            public void onSuccess(Models.DashboardResponse data) {
                if (isFinishing()) return;
                rootBodyContainer.removeAllViews();
                LinearLayout bx = createBxListCard();
                int count = 0;

                if (data != null && data.enrolledCourses != null) {
                    for (Models.EnrolledCourseItem c : data.enrolledCourses) {
                        addSubLiRow(bx, R.drawable.ic_book_open, c.title,
                                "Enrolled · " + toBn(c.completedLessons) + "/" + toBn(c.totalLessons) + " ক্লাস",
                                count > 0, () -> {
                                    Intent i = new Intent(ProfileSubPageActivity.this, CourseDetailActivity.class);
                                    i.putExtra("slug", c.slug);
                                    i.putExtra("title", c.title);
                                    startActivity(i);
                                });
                        count++;
                    }
                }
                if (data != null && data.stats != null) {
                    addSubLiRow(bx, R.drawable.ic_exams, "পরীক্ষা ও লেসন প্রোগ্রেস",
                            "সম্পন্ন লেসন: " + toBn(data.stats.completedLessons)
                                    + " · পরীক্ষা: " + toBn(data.stats.examsTaken)
                                    + " · গড় স্কোর: " + toBn((int) Math.round(data.stats.averageExamScore)) + "%",
                            count > 0, () -> {});
                    count++;
                }

                if (count == 0) {
                    rootBodyContainer.addView(buildMtBlock(R.drawable.ic_exams, "কোনো হিস্ট্রি নেই", "ক্লাস দেখলে বা পরীক্ষা দিলে এখানে দেখা যাবে"));
                } else {
                    rootBodyContainer.addView(bx);
                }
            }

            @Override
            public void onError(String message, int statusCode) {
                if (isFinishing()) return;
                rootBodyContainer.removeAllViews();
                rootBodyContainer.addView(buildMtBlock(R.drawable.ic_exams, "কোনো হিস্ট্রি নেই", "ক্লাস দেখলে বা পরীক্ষা দিলে এখানে দেখা যাবে"));
            }
        });
    }

    // =========================================================================
    // 5. #gift (গিফট / কুপন কোড)
    // =========================================================================
    private void renderGiftView() {
        rootBodyContainer.addView(buildMtBlock(
                R.drawable.ic_doc_sheet,
                "গিফট কোড আছে?",
                "কোড দিয়ে উপহার বা কোর্স ডিসকাউন্ট যাচাই করো"
        ));

        LinearLayout bxPad = createBxPadCard();
        bxPad.addView(createFieldLabel("গিফট কোড"));
        final EditText etCode = createStyledEditText("", "যেমন: LEARNIX2026",
                InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_FLAG_CAP_CHARACTERS);
        bxPad.addView(etCode);

        final TextView btnRedeem = makePurpleCta("রিডিম করো");
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, dp(50));
        lp.topMargin = dp(14);
        btnRedeem.setLayoutParams(lp);
        btnRedeem.setOnClickListener(v -> {
            final String code = etCode.getText() != null ? etCode.getText().toString().trim().toUpperCase(Locale.US) : "";
            if (code.isEmpty()) {
                Toast.makeText(this, "গিফট বা কুপন কোড লেখো", Toast.LENGTH_SHORT).show();
                return;
            }
            btnRedeem.setEnabled(false);
            Map<String, Object> req = new HashMap<>();
            req.put("code", code);
            req.put("amountCents", 50000);
            ApiClient.post("/coupons/validate", req, Models.CouponValidateResponse.class,
                    new ApiClient.Callback<Models.CouponValidateResponse>() {
                        @Override
                        public void onSuccess(Models.CouponValidateResponse res) {
                            btnRedeem.setEnabled(true);
                            if (res != null && res.valid) {
                                copyToClipboard("Learnix Gift Code", code, "কোড ভ্যালিড! কপি করা হয়েছে — কোর্স কেনার সময় ব্যবহার করো।");
                            } else {
                                Toast.makeText(ProfileSubPageActivity.this,
                                        res != null && res.message != null ? res.message : "কোডটি সঠিক নয়",
                                        Toast.LENGTH_LONG).show();
                            }
                        }

                        @Override
                        public void onError(String message, int statusCode) {
                            btnRedeem.setEnabled(true);
                            Toast.makeText(ProfileSubPageActivity.this,
                                    message != null ? message : "কোডটি সঠিক নয়",
                                    Toast.LENGTH_LONG).show();
                        }
                    });
        });
        bxPad.addView(btnRedeem);
        rootBodyContainer.addView(bxPad);
    }

    // =========================================================================
    // 6. #settings (অ্যাপ সেটিংস)
    // =========================================================================
    private void renderAppSettingsView() {
        final SharedPreferences prefs = getSharedPreferences(PREFS_APP_SETTINGS, MODE_PRIVATE);
        boolean notifOn = prefs.getBoolean("notif_enabled", true);
        boolean autoplayOn = prefs.getBoolean("autoplay_enabled", true);
        boolean wifiOnlyOn = prefs.getBoolean("wifi_only_dl", false);

        // Card 1: 1:1 #settings switches + Sound & Theme controls
        LinearLayout swBox = createBxPadCard();
        addSwitchRow(swBox, "নোটিফিকেশন", notifOn, false, checked ->
                prefs.edit().putBoolean("notif_enabled", checked).apply());
        addSwitchRow(swBox, "ভিডিও autoplay", autoplayOn, true, checked ->
                prefs.edit().putBoolean("autoplay_enabled", checked).apply());
        addSwitchRow(swBox, "শুধু Wi-Fi তে ডাউনলোড", wifiOnlyOn, true, checked ->
                prefs.edit().putBoolean("wifi_only_dl", checked).apply());
        addSwitchRow(swBox, "অ্যাপ সাউন্ড এফেক্টস", SoundManager.isSoundEnabled(this), true, checked -> {
            SoundManager.setSoundEnabled(this, checked);
            if (checked) SoundManager.playCorrectPreview(SoundManager.getCorrectPreset(this));
        });
        addSwitchRow(swBox, "ডার্ক মোড (Dark Theme)", isDark, true, checked ->
                ThemeManager.toggleTheme(this, swBox));
        rootBodyContainer.addView(swBox);

        // Card 2: Language + Clear Cache (.bx .li)
        LinearLayout listBx = createBxListCard();
        LinearLayout.LayoutParams lLp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        lLp.topMargin = dp(12);
        listBx.setLayoutParams(lLp);

        String curLang = "en".equals(SoundManager.getLanguage(this)) ? "English" : "বাংলা";
        addSubLiRow(listBx, R.drawable.ic_settings, "অ্যাপের ভাষা", curLang, false, () -> {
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

        long cacheKb = computeDirBytes(getCacheDir()) / 1024L;
        String cacheSub = cacheKb > 1024 ? String.format(Locale.US, "%.1f MB", cacheKb / 1024f) : (cacheKb + " KB");
        addSubLiRow(listBx, R.drawable.ic_doc_sheet, "ক্যাশ পরিষ্কার করো", cacheSub, true, () -> {
            clearDirContents(getCacheDir());
            Toast.makeText(this, "ক্যাশ পরিষ্কার করা হয়েছে!", Toast.LENGTH_SHORT).show();
            renderCurrentMode();
        });
        rootBodyContainer.addView(listBx);
    }

    private void addSwitchRow(LinearLayout parent, String label, boolean initial, boolean topDivider, BoolConsumer onToggle) {
        if (topDivider) {
            parent.addView(createDivider());
        }
        LinearLayout row = new LinearLayout(this);
        row.setOrientation(LinearLayout.HORIZONTAL);
        row.setGravity(Gravity.CENTER_VERTICAL);
        row.setPadding(0, dp(10), 0, dp(10));

        TextView tv = new TextView(this);
        tv.setLayoutParams(new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f));
        tv.setText(label);
        tv.setTextColor(ContextCompat.getColor(this, R.color.text_primary));
        tv.setTextSize(TypedValue.COMPLEX_UNIT_SP, 14.5f);
        tv.setTypeface(fontBnBold != null ? fontBnBold : Typeface.DEFAULT_BOLD);
        row.addView(tv);

        SwitchCompat sw = new SwitchCompat(this);
        sw.setChecked(initial);
        sw.setOnCheckedChangeListener((btn, isChecked) -> onToggle.accept(isChecked));
        row.addView(sw);
        parent.addView(row);
    }

    // =========================================================================
    // 7. #account (অ্যাকাউন্ট ইনফো)
    // =========================================================================
    private void renderAccountInfoView() {
        Models.User user = ApiClient.getCachedUser();
        if (user == null) return;

        String displayName = notEmpty(fullNameVal) ? fullNameVal : "Learnix Student";
        String emailDisplay = user.email != null ? user.email : "-";
        String rawId = user.id != null ? user.id : "-";

        LinearLayout bx = createBxListCard();
        addSubLiRow(bx, R.drawable.ic_profile, "নাম", displayName, false, () -> {
            mode = MODE_EDIT_PROFILE;
            activeTab = "personal";
            renderCurrentMode();
        });
        addSubLiRow(bx, R.drawable.ic_doc_sheet, "ইমেইল", emailDisplay, true, () -> {
            mode = MODE_EDIT_PROFILE;
            activeTab = "linking";
            renderCurrentMode();
        });
        addSubLiRow(bx, R.drawable.ic_nav_courses, "প্ল্যান", batchVal + " · Learnix Member", true, () -> {
            mode = MODE_SUBSCRIPTION;
            renderCurrentMode();
        });
        addSubLiRow(bx, R.drawable.ic_lock, "পাসওয়ার্ড বদলাও", null, true, () -> {
            mode = MODE_PASSWORD;
            renderCurrentMode();
        });
        addSubLiRow(bx, R.drawable.ic_copy, "ইউজার আইডি কপি করো", rawId, true, () ->
                copyToClipboard("Learnix User ID", rawId, "ইউজার আইডি কপি হয়েছে!"));
        rootBodyContainer.addView(bx);

        final String allInfo = "NAME: " + displayName + "\nEMAIL: " + emailDisplay + "\nPHONE: " + phoneVal + "\nUSER ID: " + rawId;
        TextView btnCopyAll = makePurpleCta("সব তথ্য কপি করো");
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, dp(50));
        lp.topMargin = dp(14);
        btnCopyAll.setLayoutParams(lp);
        btnCopyAll.setOnClickListener(v -> copyToClipboard("Learnix Account Info", allInfo, "সব তথ্য কপি হয়েছে!"));
        rootBodyContainer.addView(btnCopyAll);
    }

    // =========================================================================
    // 8. #support (সাপোর্ট)
    // =========================================================================
    private void renderSupportView() {
        LinearLayout faqBx = createBxPadCard();
        addExpandableFaq(faqBx, "ভিডিও চলছে না?", "ইন্টারনেট দেখে অ্যাপ আবার চালু করো অথবা প্লেয়ার সেটিংস থেকে কোয়ালিটি Auto করো।", false);
        addExpandableFaq(faqBx, "ডাউনলোড কোথায় পাবো?", "নিচের নেভিগেশন বারের Downloads ট্যাবে সব অফলাইন ভিডিও পাওয়া যাবে।", true);
        rootBodyContainer.addView(faqBx);

        LinearLayout formBx = createBxPadCard();
        LinearLayout.LayoutParams fLp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        fLp.topMargin = dp(12);
        formBx.setLayoutParams(fLp);

        formBx.addView(createFieldLabel("তোমার সমস্যা লেখো"));
        final EditText etMsg = createStyledEditText("", "সমস্যার বিবরণ লেখো...", InputType.TYPE_CLASS_TEXT);
        formBx.addView(etMsg);

        TextView btnSend = makePurpleCta("পাঠাও");
        LinearLayout.LayoutParams bLp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, dp(50));
        bLp.topMargin = dp(14);
        btnSend.setLayoutParams(bLp);
        btnSend.setOnClickListener(v -> {
            String msg = etMsg.getText() != null ? etMsg.getText().toString().trim() : "";
            if (msg.isEmpty()) {
                Toast.makeText(this, "তোমার সমস্যাটি লেখো", Toast.LENGTH_SHORT).show();
                return;
            }
            Intent emailIntent = new Intent(Intent.ACTION_SENDTO, Uri.parse("mailto:support@learnix.app"));
            emailIntent.putExtra(Intent.EXTRA_SUBJECT, "Learnix App Support (" + fullNameVal + ")");
            emailIntent.putExtra(Intent.EXTRA_TEXT, msg);
            try {
                startActivity(Intent.createChooser(emailIntent, "সাপোর্টে পাঠাও"));
                etMsg.setText("");
            } catch (Exception e) {
                Toast.makeText(this, "মেসেজ নোট করা হয়েছে · support@learnix.app", Toast.LENGTH_LONG).show();
                etMsg.setText("");
            }
        });
        formBx.addView(btnSend);
        rootBodyContainer.addView(formBx);
    }

    private void addExpandableFaq(LinearLayout parent, String question, String answer, boolean topDivider) {
        if (topDivider) {
            parent.addView(createDivider());
        }
        LinearLayout block = new LinearLayout(this);
        block.setOrientation(LinearLayout.VERTICAL);
        block.setPadding(0, dp(10), 0, dp(10));

        final TextView tvQ = new TextView(this);
        tvQ.setText("▸  " + question);
        tvQ.setTextColor(ContextCompat.getColor(this, R.color.text_primary));
        tvQ.setTextSize(TypedValue.COMPLEX_UNIT_SP, 14.5f);
        tvQ.setTypeface(fontBnBold != null ? fontBnBold : Typeface.DEFAULT_BOLD);
        block.addView(tvQ);

        final TextView tvA = new TextView(this);
        tvA.setText(answer);
        tvA.setTextColor(ContextCompat.getColor(this, R.color.text_muted));
        tvA.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13f);
        tvA.setPadding(dp(16), dp(6), 0, 0);
        tvA.setVisibility(View.GONE);
        block.addView(tvA);

        block.setOnClickListener(v -> {
            boolean open = tvA.getVisibility() != View.VISIBLE;
            tvA.setVisibility(open ? View.VISIBLE : View.GONE);
            tvQ.setText((open ? "▾  " : "▸  ") + question);
        });
        parent.addView(block);
    }

    // =========================================================================
    // 9. #about (আমাদের সম্পর্কে)
    // =========================================================================
    private void renderAboutView() {
        rootBodyContainer.addView(buildMtBlock(
                R.drawable.ic_book_open,
                "Learnix (v" + BuildConfig.VERSION_NAME + ")",
                "SSC ও HSC শিক্ষার্থীদের জন্য অনলাইন শেখার প্ল্যাটফর্ম।"
        ));

        LinearLayout bx = createBxListCard();
        addSubLiRow(bx, R.drawable.ic_doc_sheet, "Privacy Policy", null, false, () ->
                BrowserLauncher.openInDefaultBrowser(this, "https://learnix.krishnodiaraisaobayedhighschool.site/privacy"));
        addSubLiRow(bx, R.drawable.ic_doc_sheet, "Terms of Service", null, true, () ->
                BrowserLauncher.openInDefaultBrowser(this, "https://learnix.krishnodiaraisaobayedhighschool.site/terms"));
        rootBodyContainer.addView(bx);
    }

    // =========================================================================
    // 10. #streak (স্ট্রিক উইজেট)
    // =========================================================================
    private void renderStreakView() {
        final LinearLayout holder = new LinearLayout(this);
        holder.setOrientation(LinearLayout.VERTICAL);
        holder.addView(buildMtBlock(
                R.drawable.ic_grid_white,
                "০ দিনের স্ট্রিক",
                "ফোনের হোম স্ক্রিনে লম্বা চাপ দিয়ে Widgets থেকে Learnix যোগ করো"
        ));
        rootBodyContainer.addView(holder);

        ApiClient.get("/exams/question-bank", Models.QuestionBankResponse.class,
                new ApiClient.Callback<Models.QuestionBankResponse>() {
                    @Override
                    public void onSuccess(Models.QuestionBankResponse data) {
                        if (isFinishing() || data == null || data.userSummary == null) return;
                        holder.removeAllViews();
                        holder.addView(buildMtBlock(
                                R.drawable.ic_grid_white,
                                toBn(data.userSummary.streakDays) + " দিনের স্ট্রিক",
                                "প্রতিদিন অন্তত ১টি লেসন বা মডেল টেস্ট সম্পন্ন করলে তোমার স্ট্রিক স্বয়ংক্রিয়ভাবে বাড়বে"
                        ));
                    }

                    @Override
                    public void onError(String message, int statusCode) {}
                });
    }

    // =========================================================================
    // 11. #logout (লগ আউট)
    // =========================================================================
    private void renderLogoutView() {
        rootBodyContainer.addView(buildMtBlock(
                R.drawable.ic_lock,
                "লগ আউট করবে?",
                "আবার ঢুকতে ইমেইল ও পাসওয়ার্ড বা Google অ্যাকাউন্ট লাগবে"
        ));

        final TextView btnYes = makePurpleCta("হ্যাঁ, লগ আউট");
        btnYes.setLayoutParams(new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, dp(50)));
        btnYes.setOnClickListener(v -> {
            btnYes.setEnabled(false);
            ApiClient.post("/auth/logout", null, Void.class, new ApiClient.Callback<Void>() {
                @Override
                public void onSuccess(Void data) {
                    ApiClient.clearSession();
                    redirectToLoginGate();
                }

                @Override
                public void onError(String message, int statusCode) {
                    ApiClient.clearSession();
                    redirectToLoginGate();
                }
            });
        });
        rootBodyContainer.addView(btnYes);

        TextView btnNo = new TextView(this);
        LinearLayout.LayoutParams nLp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, dp(46));
        nLp.topMargin = dp(10);
        btnNo.setLayoutParams(nLp);
        btnNo.setGravity(Gravity.CENTER);
        btnNo.setText("না, থাকবো");
        btnNo.setTextColor(Color.parseColor(isDark ? "#C4B5FD" : "#5B16D0"));
        btnNo.setTextSize(TypedValue.COMPLEX_UNIT_SP, 15f);
        btnNo.setTypeface(fontBnBold != null ? fontBnBold : Typeface.DEFAULT_BOLD);
        btnNo.setOnClickListener(v -> finish());
        rootBodyContainer.addView(btnNo);
    }

    // =========================================================================
    // 12. #delete (অ্যাকাউন্ট ডিলিট)
    // =========================================================================
    private void renderDeleteAccountView() {
        rootBodyContainer.addView(buildMtBlock(
                R.drawable.ic_delete,
                "সব তথ্য মুছে যাবে",
                "এটা আর ফেরানো যাবে না"
        ));

        LinearLayout bxPad = createBxPadCard();
        bxPad.addView(createFieldLabel("নিশ্চিত করতে DELETE লেখো"));
        final EditText etConfirm = createStyledEditText("", "DELETE",
                InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_FLAG_CAP_CHARACTERS);
        bxPad.addView(etConfirm);

        final TextView btnDelete = new TextView(this);
        LinearLayout.LayoutParams dLp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, dp(50));
        dLp.topMargin = dp(14);
        btnDelete.setLayoutParams(dLp);
        btnDelete.setGravity(Gravity.CENTER);
        btnDelete.setText("ডিলিট করো");
        btnDelete.setTextColor(Color.WHITE);
        btnDelete.setTextSize(TypedValue.COMPLEX_UNIT_SP, 15.5f);
        btnDelete.setTypeface(fontBnBold != null ? fontBnBold : Typeface.DEFAULT_BOLD);
        btnDelete.setBackground(roundedBox(Color.parseColor("#DC2626"), 0, 0, 17));
        btnDelete.setOnClickListener(v -> {
            String typed = etConfirm.getText() != null ? etConfirm.getText().toString().trim() : "";
            if (!"DELETE".equalsIgnoreCase(typed)) {
                Toast.makeText(this, "নিশ্চিত করতে বড় হাতে DELETE লেখো", Toast.LENGTH_SHORT).show();
                return;
            }
            btnDelete.setEnabled(false);
            ApiClient.delete("/auth/me", Void.class, new ApiClient.Callback<Void>() {
                @Override
                public void onSuccess(Void data) {
                    ApiClient.clearSession();
                    Toast.makeText(ProfileSubPageActivity.this, "অ্যাকাউন্ট ডিলিট হয়েছে", Toast.LENGTH_SHORT).show();
                    redirectToLoginGate();
                }

                @Override
                public void onError(String message, int statusCode) {
                    btnDelete.setEnabled(true);
                    Toast.makeText(ProfileSubPageActivity.this, message, Toast.LENGTH_LONG).show();
                }
            });
        });
        bxPad.addView(btnDelete);
        rootBodyContainer.addView(bxPad);
    }

    private void redirectToLoginGate() {
        Intent intent = new Intent(this, AuthActivity.class);
        intent.putExtra(AuthActivity.EXTRA_FORCE_GATE, true);
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TASK);
        startActivity(intent);
        finish();
    }

    // =========================================================================
    // Profile Edit Submission & Photo Handling
    // =========================================================================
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
            loadAvatarImageInto(iv, avatarUrlVal, dp(30));
            return;
        }

        TextView tv = new TextView(this);
        tv.setGravity(Gravity.CENTER);
        tv.setText(initial);
        tv.setTextColor(Color.WHITE);
        tv.setTextSize(TypedValue.COMPLEX_UNIT_SP, 38f);
        tv.setTypeface(fontExtraBold != null ? fontExtraBold : Typeface.DEFAULT_BOLD);
        int bgCol = Color.parseColor("#6A1FE8");
        try {
            if (notEmpty(avatarColorVal) && !"#FFFFFF".equalsIgnoreCase(avatarColorVal)) {
                bgCol = Color.parseColor(avatarColorVal);
            }
        } catch (Exception ignored) {}
        tv.setBackground(roundedBox(bgCol, 0, 0, 30));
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
            Toast.makeText(this, "ছবি প্রস্তুত হয়েছে। কনফার্ম করো বাটনে চাপ দাও।", Toast.LENGTH_SHORT).show();
        } catch (Exception e) {
            Toast.makeText(this, "ছবি প্রসেস করা যায়নি।", Toast.LENGTH_SHORT).show();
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
                Toast.makeText(this, "নতুন পাসওয়ার্ড কমপক্ষে ৬ অক্ষরের হতে হবে।", Toast.LENGTH_SHORT).show();
                return;
            }
            if (!newPasswordVal.equals(confirmPasswordVal)) {
                Toast.makeText(this, "নতুন পাসওয়ার্ড ও কনফার্ম পাসওয়ার্ড মিলছে না।", Toast.LENGTH_SHORT).show();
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
        meta.addProperty("batch", batchVal.trim().isEmpty() ? "SSC 2027" : batchVal.trim());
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
        academic.put("batch", batchVal.trim().isEmpty() ? "SSC 2027" : batchVal.trim());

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
                Toast.makeText(ProfileSubPageActivity.this, "তথ্য সফলভাবে সংরক্ষিত হয়েছে।", Toast.LENGTH_SHORT).show();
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
    // Shared UI Builders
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

    private LinearLayout createBxPadCard() {
        LinearLayout card = new LinearLayout(this);
        card.setOrientation(LinearLayout.VERTICAL);
        card.setPadding(dp(18), dp(18), dp(18), dp(18));
        card.setBackground(roundedBox(
                Color.parseColor(isDark ? "#1A1430" : "#FFFFFF"),
                Color.parseColor(isDark ? "#2E2452" : "#ECE7F8"),
                dp(1), 22
        ));
        card.setElevation(dp(2));
        return card;
    }

    private LinearLayout createBxListCard() {
        LinearLayout card = new LinearLayout(this);
        card.setOrientation(LinearLayout.VERTICAL);
        card.setBackground(roundedBox(
                Color.parseColor(isDark ? "#1A1430" : "#FFFFFF"),
                Color.parseColor(isDark ? "#2E2452" : "#ECE7F8"),
                dp(1), 22
        ));
        card.setElevation(dp(2));
        return card;
    }

    private void addSubLiRow(
            LinearLayout parent,
            @DrawableRes int iconRes,
            String title,
            @Nullable String subtitle,
            boolean topDivider,
            Runnable onClick
    ) {
        if (topDivider) {
            parent.addView(createDivider());
        }
        LinearLayout li = new LinearLayout(this);
        li.setOrientation(LinearLayout.HORIZONTAL);
        li.setGravity(Gravity.CENTER_VERTICAL);
        li.setPadding(dp(14), dp(13), dp(14), dp(13));

        FrameLayout iconBox = new FrameLayout(this);
        LinearLayout.LayoutParams ibLp = new LinearLayout.LayoutParams(dp(40), dp(40));
        ibLp.setMarginEnd(dp(12));
        iconBox.setLayoutParams(ibLp);
        GradientDrawable ibBg = new GradientDrawable(
                GradientDrawable.Orientation.TL_BR,
                isDark
                        ? new int[]{Color.parseColor("#2E2257"), Color.parseColor("#241945")}
                        : new int[]{Color.parseColor("#F4EFFF"), Color.parseColor("#E6DCFF")}
        );
        ibBg.setCornerRadius(dp(13));
        iconBox.setBackground(ibBg);

        ImageView iv = new ImageView(this);
        iv.setLayoutParams(new FrameLayout.LayoutParams(dp(20), dp(20), Gravity.CENTER));
        iv.setImageResource(iconRes);
        iv.setColorFilter(Color.parseColor(isDark ? "#C4B5FD" : "#5B16D0"));
        iconBox.addView(iv);
        li.addView(iconBox);

        LinearLayout mid = new LinearLayout(this);
        mid.setOrientation(LinearLayout.VERTICAL);
        mid.setLayoutParams(new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f));

        TextView tvT = new TextView(this);
        tvT.setText(title);
        tvT.setTextColor(ContextCompat.getColor(this, R.color.text_primary));
        tvT.setTextSize(TypedValue.COMPLEX_UNIT_SP, 14f);
        tvT.setTypeface(fontBnBold != null ? fontBnBold : Typeface.DEFAULT_BOLD);
        mid.addView(tvT);

        if (notEmpty(subtitle)) {
            TextView tvS = new TextView(this);
            tvS.setText(subtitle);
            tvS.setTextColor(ContextCompat.getColor(this, R.color.text_muted));
            tvS.setTextSize(TypedValue.COMPLEX_UNIT_SP, 11.5f);
            tvS.setMaxLines(2);
            tvS.setEllipsize(TextUtils.TruncateAt.END);
            tvS.setPadding(0, dp(2), 0, 0);
            mid.addView(tvS);
        }
        li.addView(mid);

        TextView chev = new TextView(this);
        chev.setText("›");
        chev.setTextColor(Color.parseColor("#B0A9C6"));
        chev.setTextSize(TypedValue.COMPLEX_UNIT_SP, 22f);
        chev.setPadding(dp(8), 0, dp(2), 0);
        li.addView(chev);

        li.setOnClickListener(v -> onClick.run());
        parent.addView(li);
    }

    private View buildMtBlock(@DrawableRes int iconRes, String heading, String sub) {
        LinearLayout mt = new LinearLayout(this);
        mt.setOrientation(LinearLayout.VERTICAL);
        mt.setGravity(Gravity.CENTER_HORIZONTAL);
        mt.setPadding(dp(16), dp(42), dp(16), dp(28));

        FrameLayout iconBox = new FrameLayout(this);
        LinearLayout.LayoutParams ibLp = new LinearLayout.LayoutParams(dp(100), dp(100));
        ibLp.bottomMargin = dp(18);
        iconBox.setLayoutParams(ibLp);
        iconBox.setBackground(roundedBox(Color.parseColor(isDark ? "#2A204D" : "#EFE7FF"), 0, 0, 34));

        ImageView iv = new ImageView(this);
        iv.setLayoutParams(new FrameLayout.LayoutParams(dp(42), dp(42), Gravity.CENTER));
        iv.setImageResource(iconRes);
        iv.setColorFilter(Color.parseColor(isDark ? "#C4B5FD" : "#5B16D0"));
        iconBox.addView(iv);
        mt.addView(iconBox);

        TextView tvH = new TextView(this);
        tvH.setText(heading);
        tvH.setTextColor(ContextCompat.getColor(this, R.color.text_primary));
        tvH.setTextSize(TypedValue.COMPLEX_UNIT_SP, 19.5f);
        tvH.setTypeface(fontBnBold != null ? fontBnBold : Typeface.DEFAULT_BOLD);
        tvH.setGravity(Gravity.CENTER);
        mt.addView(tvH);

        if (notEmpty(sub)) {
            TextView tvS = new TextView(this);
            tvS.setText(sub);
            tvS.setTextColor(ContextCompat.getColor(this, R.color.text_muted));
            tvS.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13.5f);
            tvS.setGravity(Gravity.CENTER);
            tvS.setPadding(0, dp(8), 0, 0);
            mt.addView(tvS);
        }
        return mt;
    }

    private TextView makePurpleCta(String label) {
        TextView btn = new TextView(this);
        btn.setGravity(Gravity.CENTER);
        btn.setText(label);
        btn.setTextColor(Color.WHITE);
        btn.setTextSize(TypedValue.COMPLEX_UNIT_SP, 15.5f);
        btn.setTypeface(fontBnBold != null ? fontBnBold : Typeface.DEFAULT_BOLD);
        GradientDrawable bg = new GradientDrawable(
                GradientDrawable.Orientation.TL_BR,
                new int[]{Color.parseColor("#8B46F6"), Color.parseColor("#4C1BB8")}
        );
        bg.setCornerRadius(dp(17));
        btn.setBackground(bg);
        return btn;
    }

    private View createDivider() {
        View v = new View(this);
        v.setLayoutParams(new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, dp(1)));
        v.setBackgroundColor(Color.parseColor(isDark ? "#261E45" : "#F0ECF9"));
        return v;
    }

    private TextView createFieldLabel(String text) {
        TextView tv = new TextView(this);
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        lp.topMargin = dp(14);
        lp.bottomMargin = dp(6);
        tv.setLayoutParams(lp);
        tv.setText(text);
        tv.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13f);
        tv.setTypeface(fontBnBold != null ? fontBnBold : Typeface.DEFAULT_BOLD);
        tv.setTextColor(ContextCompat.getColor(this, R.color.text_primary));
        return tv;
    }

    private EditText createStyledEditText(String value, String hint, int inputType) {
        EditText et = new EditText(this);
        et.setText(value);
        et.setHint(hint);
        et.setInputType(inputType);
        et.setSingleLine(true);
        et.setTextSize(TypedValue.COMPLEX_UNIT_SP, 14.5f);
        et.setTextColor(ContextCompat.getColor(this, R.color.text_primary));
        et.setHintTextColor(ContextCompat.getColor(this, R.color.text_muted));
        et.setPadding(dp(14), 0, dp(14), 0);
        et.setBackground(roundedBox(
                Color.parseColor(isDark ? "#20183B" : "#FBFAFF"),
                Color.parseColor(isDark ? "#342A59" : "#E4DEF4"),
                Math.max(1, dp(1.5f)), 15
        ));
        et.setLayoutParams(new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, dp(50)));
        return et;
    }

    private View createPickerRow(String displayValue, boolean filled, @DrawableRes int rightIconRes, Runnable onClick) {
        LinearLayout row = new LinearLayout(this);
        row.setOrientation(LinearLayout.HORIZONTAL);
        row.setGravity(Gravity.CENTER_VERTICAL);
        row.setPadding(dp(14), 0, dp(14), 0);
        row.setBackground(roundedBox(
                Color.parseColor(isDark ? "#20183B" : "#FBFAFF"),
                Color.parseColor(isDark ? "#342A59" : "#E4DEF4"),
                Math.max(1, dp(1.5f)), 15
        ));
        row.setLayoutParams(new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, dp(50)));

        TextView tv = new TextView(this);
        tv.setText(displayValue);
        tv.setTextSize(TypedValue.COMPLEX_UNIT_SP, 14.5f);
        tv.setTextColor(filled
                ? ContextCompat.getColor(this, R.color.text_primary)
                : ContextCompat.getColor(this, R.color.text_muted));
        row.addView(tv, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f));

        ImageView iv = new ImageView(this);
        iv.setImageResource(rightIconRes);
        iv.setColorFilter(Color.parseColor("#756F8C"));
        row.addView(iv, new LinearLayout.LayoutParams(dp(18), dp(18)));

        row.setOnClickListener(v -> onClick.run());
        return row;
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

    private static long computeDirBytes(@Nullable File dir) {
        if (dir == null || !dir.exists()) return 0L;
        long sum = 0L;
        File[] children = dir.listFiles();
        if (children != null) {
            for (File f : children) {
                if (f.isDirectory()) sum += computeDirBytes(f);
                else sum += f.length();
            }
        }
        return sum;
    }

    private static void clearDirContents(@Nullable File dir) {
        if (dir == null || !dir.exists()) return;
        File[] children = dir.listFiles();
        if (children != null) {
            for (File f : children) {
                if (f.isDirectory()) clearDirContents(f);
                //noinspection ResultOfMethodCallIgnored
                f.delete();
            }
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

    private int dp(float value) {
        return Math.round(TypedValue.applyDimension(
                TypedValue.COMPLEX_UNIT_DIP,
                value,
                getResources().getDisplayMetrics()
        ));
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
        String s = String.valueOf(Math.max(0, num));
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

    private interface BoolConsumer {
        void accept(boolean value);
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
