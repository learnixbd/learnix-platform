package com.learnix.app.ui.profile;

import android.annotation.SuppressLint;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Context;
import android.content.Intent;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.media.MediaDrm;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.provider.Settings;
import android.text.InputType;
import android.text.TextUtils;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.widget.EditText;
import android.widget.ImageButton;
import android.widget.LinearLayout;
import android.widget.ProgressBar;
import android.widget.ScrollView;
import android.widget.TextView;
import android.widget.Toast;

import androidx.appcompat.app.AppCompatActivity;
import androidx.core.content.ContextCompat;
import androidx.core.content.res.ResourcesCompat;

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

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.HashMap;
import java.util.Locale;
import java.util.Map;
import java.util.UUID;

/**
 * 1:1 Pixel-Exact `#wallet` & `#refer` implementation matching `Learnix home redesign.html`:
 * - `.th`: `44dp` rounded-`15dp` white back button + `19sp` Bold `ব্যালেন্স কার্ড` / `রেফার প্রোগ্রাম`
 * - `.wc`: Royal Nebula Purple card (`135deg #4C1BB8 -> #3B118F -> #160633`, `28dp` radius, `22dp` padding, `46sp` Bangla-digit balance / active referral count)
 * - `#wallet`: `.bx.pad` `ব্যালেন্স অ্যাক্টিভিটি` (live transactions or `এখনো কোনো লেনদেন হয়নি`)
 * - `#refer`: `.bx.pad` `তোমার রেফার কোড` with dashed `#B99AF8` `.code` box (`24sp`, `letter-spacing` wide, `#5B16D0`),
 *   purple gradient `.cta` `রেফার লিংক কপি করো`, 2-column `.two` `WhatsApp` (`#16A34A`) & `Facebook` (`#1668E8`) share buttons,
 *   active referrals card, and hardware-verified `বন্ধুর রেফার কোড ব্যবহার করো` claim form.
 */
public class WalletReferralActivity extends AppCompatActivity {
    public static final String EXTRA_INITIAL_TAB = "initial_tab"; // "refer" | "balance"
    public static final String EXTRA_DEFAULT_PHONE = "default_phone";

    private static final UUID WIDEVINE_UUID =
            new UUID(0xEDEF8BA979D64ACEL, 0xA3C827DCD51D21EDL);
    private static final String[] BN_DIGITS = {"০", "১", "২", "৩", "৪", "৫", "৬", "৭", "৮", "৯"};

    private boolean isDarkTheme = false;
    private Typeface fontBold;
    private Typeface fontExtraBold;
    private Typeface fontBnBold;

    private boolean isBalanceMode = false;
    private String defaultPhone = "";
    private Models.WalletSummaryResponse walletData;

    private ProgressBar progressBar;
    private LinearLayout mainBody;

    // Balance mode views
    private TextView tvCardBalanceValue;
    private TextView tvCardHolderName;
    private LinearLayout sectionHistory;

    // Refer mode views
    private TextView tvActiveReferCount;
    private TextView tvActiveReferSubLabel;
    private TextView tvMyReferCodeBox;
    private LinearLayout sectionActiveReferList;
    private LinearLayout boxClaimRefer;
    private EditText etFriendReferCode;
    private EditText etClaimPhone;
    private TextView btnSubmitClaim;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        ThemeManager.applySavedTheme(this);
        super.onCreate(savedInstanceState);
        UiInsets.setupEdgeToEdge(this);
        UiInsets.enableScreenProtection(this);
        LearnixNativeCore.verifyOrDie(this, BuildConfig.DEBUG);
        ForceUpdateManager.setCurrentActivity(this);

        if (!ApiClient.isLoggedIn()) {
            Intent loginGate = new Intent(this, com.learnix.app.ui.auth.AuthActivity.class);
            loginGate.putExtra(com.learnix.app.ui.auth.AuthActivity.EXTRA_FORCE_GATE, true);
            loginGate.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TASK);
            startActivity(loginGate);
            finish();
            return;
        }

        isDarkTheme = ThemeManager.isDarkMode(this);
        fontBold = ResourcesCompat.getFont(this, R.font.plus_jakarta_sans_bold);
        fontExtraBold = ResourcesCompat.getFont(this, R.font.plus_jakarta_sans_extrabold);
        fontBnBold = ResourcesCompat.getFont(this, R.font.hind_siliguri_bold);

        String reqTab = getIntent().getStringExtra(EXTRA_INITIAL_TAB);
        isBalanceMode = "balance".equalsIgnoreCase(reqTab) || "wallet".equalsIgnoreCase(reqTab);

        String passedPhone = getIntent().getStringExtra(EXTRA_DEFAULT_PHONE);
        if (passedPhone != null) defaultPhone = passedPhone;

        boolean bn = !"en".equals(SoundManager.getLanguage(this));

        int pageBg = Color.parseColor(isDarkTheme ? "#0D0919" : "#F7F5FC");
        int cardSurface = Color.parseColor(isDarkTheme ? "#1A1430" : "#FFFFFF");
        int cardStroke = Color.parseColor(isDarkTheme ? "#2C2450" : "#ECE7F8");
        int primaryText = ContextCompat.getColor(this, R.color.text_primary);

        LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setBackgroundColor(pageBg);

        // 1:1 .pv > .th Rounded-26dp Sticky White Header Bar
        LinearLayout topBar = new LinearLayout(this);
        topBar.setOrientation(LinearLayout.HORIZONTAL);
        topBar.setGravity(Gravity.CENTER_VERTICAL);
        topBar.setPadding(dp(18), dp(12), dp(18), dp(12));
        GradientDrawable thBg = new GradientDrawable();
        thBg.setColor(Color.parseColor(isDarkTheme ? "#1A1430" : "#FFFFFF"));
        float r26 = dp(26);
        thBg.setCornerRadii(new float[]{0f, 0f, 0f, 0f, r26, r26, r26, r26});
        topBar.setBackground(thBg);
        topBar.setElevation(dp(6));
        UiInsets.applyTopInset(topBar);

        ImageButton btnBack = new ImageButton(this);
        btnBack.setLayoutParams(new LinearLayout.LayoutParams(dp(44), dp(44)));
        GradientDrawable backBg = new GradientDrawable();
        backBg.setCornerRadius(dp(15));
        backBg.setColor(cardSurface);
        backBg.setStroke(dp(1), cardStroke);
        btnBack.setBackground(backBg);
        btnBack.setElevation(dp(2));
        btnBack.setPadding(dp(11), dp(11), dp(11), dp(11));
        btnBack.setImageResource(R.drawable.ic_back);
        btnBack.setColorFilter(primaryText);
        btnBack.setOnClickListener(v -> finish());
        topBar.addView(btnBack);

        TextView tvTitle = new TextView(this);
        LinearLayout.LayoutParams tLp = new LinearLayout.LayoutParams(
                0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f);
        tLp.setMarginStart(dp(14));
        tvTitle.setLayoutParams(tLp);
        tvTitle.setText(isBalanceMode
                ? (bn ? "ব্যালেন্স কার্ড" : "Balance Card")
                : (bn ? "রেফার প্রোগ্রাম" : "Referral Studio"));
        tvTitle.setTextColor(primaryText);
        tvTitle.setTextSize(TypedValue.COMPLEX_UNIT_SP, 19.5f);
        tvTitle.setTypeface(fontBnBold != null ? fontBnBold : Typeface.DEFAULT_BOLD);
        topBar.addView(tvTitle);
        root.addView(topBar);

        progressBar = new ProgressBar(this);
        LinearLayout.LayoutParams pbLp = new LinearLayout.LayoutParams(dp(34), dp(34));
        pbLp.gravity = Gravity.CENTER_HORIZONTAL;
        pbLp.topMargin = dp(36);
        progressBar.setLayoutParams(pbLp);
        root.addView(progressBar);

        ScrollView scroll = new ScrollView(this);
        scroll.setLayoutParams(new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, 0, 1f));
        scroll.setClipToPadding(false);
        scroll.setOverScrollMode(View.OVER_SCROLL_NEVER);
        scroll.setPadding(0, 0, 0, dp(36));
        UiInsets.applyBottomInset(scroll);

        mainBody = new LinearLayout(this);
        mainBody.setOrientation(LinearLayout.VERTICAL);
        mainBody.setPadding(dp(18), dp(8), dp(18), dp(28));
        mainBody.setVisibility(View.GONE);

        if (isBalanceMode) {
            buildLuxuryBalanceView(bn);
        } else {
            buildPremiumReferralStudioView(bn);
        }

        scroll.addView(mainBody);
        root.addView(scroll);
        setContentView(root);

        loadWalletSummary(bn);
    }

    private static String toBn(int num) {
        String s = String.valueOf(Math.max(0, num));
        StringBuilder sb = new StringBuilder(s.length());
        for (int i = 0; i < s.length(); i++) {
            char c = s.charAt(i);
            if (c >= '0' && c <= '9') sb.append(BN_DIGITS[c - '0']);
            else sb.append(c);
        }
        return sb.toString();
    }

    private GradientDrawable buildRoyalNebulaWcDrawable() {
        GradientDrawable wcBg = new GradientDrawable(
                GradientDrawable.Orientation.TL_BR,
                new int[]{Color.parseColor("#5B16D0"), Color.parseColor("#3B118F"), Color.parseColor("#160633")}
        );
        wcBg.setCornerRadius(dp(28));
        return wcBg;
    }

    private void buildLuxuryBalanceView(boolean bn) {
        // 1:1 #wallet .wc Royal Nebula Wallet Card
        LinearLayout walletCard = new LinearLayout(this);
        walletCard.setOrientation(LinearLayout.VERTICAL);
        walletCard.setPadding(dp(22), dp(22), dp(22), dp(22));
        walletCard.setBackground(buildRoyalNebulaWcDrawable());
        walletCard.setElevation(dp(6));

        LinearLayout topChipRow = new LinearLayout(this);
        topChipRow.setOrientation(LinearLayout.HORIZONTAL);
        topChipRow.setGravity(Gravity.CENTER_VERTICAL);

        TextView tvBrand = new TextView(this);
        tvBrand.setLayoutParams(new LinearLayout.LayoutParams(
                0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f));
        tvBrand.setText("LEARNIX WALLET");
        tvBrand.setTextColor(Color.parseColor("#CDB6FF"));
        tvBrand.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12f);
        tvBrand.setTypeface(fontExtraBold != null ? fontExtraBold : Typeface.DEFAULT_BOLD);
        tvBrand.setLetterSpacing(0.14f);
        topChipRow.addView(tvBrand);

        TextView tvBadge = new TextView(this);
        tvBadge.setText("VERIFIED");
        tvBadge.setTextColor(Color.WHITE);
        tvBadge.setTextSize(TypedValue.COMPLEX_UNIT_SP, 11f);
        tvBadge.setTypeface(fontBold != null ? fontBold : Typeface.DEFAULT_BOLD);
        tvBadge.setPadding(dp(10), dp(5), dp(10), dp(5));
        GradientDrawable bBg = new GradientDrawable();
        bBg.setColor(Color.parseColor("#24FFFFFF"));
        bBg.setCornerRadius(dp(10));
        tvBadge.setBackground(bBg);
        topChipRow.addView(tvBadge);
        walletCard.addView(topChipRow);

        TextView tvAvailLbl = new TextView(this);
        tvAvailLbl.setPadding(0, dp(18), 0, dp(2));
        tvAvailLbl.setText(bn ? "উপলব্ধ ব্যালেন্স" : "Available Balance");
        tvAvailLbl.setTextColor(Color.parseColor("#EFE9FF"));
        tvAvailLbl.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13.5f);
        walletCard.addView(tvAvailLbl);

        tvCardBalanceValue = new TextView(this);
        tvCardBalanceValue.setText(bn ? "৳০" : "৳0");
        tvCardBalanceValue.setTextColor(Color.WHITE);
        tvCardBalanceValue.setTextSize(TypedValue.COMPLEX_UNIT_SP, 44f);
        tvCardBalanceValue.setTypeface(fontBnBold != null ? fontBnBold : Typeface.DEFAULT_BOLD);
        walletCard.addView(tvCardBalanceValue);

        View line = new View(this);
        LinearLayout.LayoutParams lLp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, dp(1));
        lLp.topMargin = dp(14);
        lLp.bottomMargin = dp(14);
        line.setLayoutParams(lLp);
        line.setBackgroundColor(Color.parseColor("#2EFFFFFF"));
        walletCard.addView(line);

        LinearLayout footerRow = new LinearLayout(this);
        footerRow.setOrientation(LinearLayout.HORIZONTAL);
        footerRow.setGravity(Gravity.CENTER_VERTICAL);

        Models.User u = ApiClient.getCachedUser();
        String holder = (u != null && u.fullName != null && !u.fullName.trim().isEmpty())
                ? u.fullName.trim().toUpperCase(Locale.US)
                : "LEARNIX MEMBER";

        tvCardHolderName = new TextView(this);
        tvCardHolderName.setLayoutParams(new LinearLayout.LayoutParams(
                0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f));
        tvCardHolderName.setText(holder);
        tvCardHolderName.setTextColor(Color.WHITE);
        tvCardHolderName.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13.5f);
        tvCardHolderName.setTypeface(fontExtraBold != null ? fontExtraBold : Typeface.DEFAULT_BOLD);
        tvCardHolderName.setMaxLines(1);
        tvCardHolderName.setEllipsize(TextUtils.TruncateAt.END);
        footerRow.addView(tvCardHolderName);

        TextView tvUseHint = new TextView(this);
        tvUseHint.setText(bn ? "কোর্স এনরোলে ব্যবহারযোগ্য" : "Ready for Course Checkout");
        tvUseHint.setTextColor(Color.parseColor("#D9CCFA"));
        tvUseHint.setTextSize(TypedValue.COMPLEX_UNIT_SP, 11.5f);
        footerRow.addView(tvUseHint);
        walletCard.addView(footerRow);

        mainBody.addView(walletCard);

        // .bx.pad Transaction History Card
        sectionHistory = makeBxPadCard();
        mainBody.addView(sectionHistory);
    }

    private void buildPremiumReferralStudioView(boolean bn) {
        // 1:1 #refer .wc.rf Royal Nebula Referral Studio Hero Card
        LinearLayout hero = new LinearLayout(this);
        hero.setOrientation(LinearLayout.VERTICAL);
        hero.setPadding(dp(22), dp(22), dp(22), dp(22));
        hero.setBackground(buildRoyalNebulaWcDrawable());
        hero.setElevation(dp(6));

        TextView tvTag = new TextView(this);
        tvTag.setText("REFERRAL STUDIO");
        tvTag.setTextColor(Color.parseColor("#CDB6FF"));
        tvTag.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12f);
        tvTag.setTypeface(fontExtraBold != null ? fontExtraBold : Typeface.DEFAULT_BOLD);
        tvTag.setLetterSpacing(0.14f);
        hero.addView(tvTag);

        TextView tvHeadline = new TextView(this);
        tvHeadline.setPadding(0, dp(16), 0, dp(2));
        tvHeadline.setText(bn ? "বন্ধুদের আমন্ত্রণ জানাও" : "Invite Your Friends");
        tvHeadline.setTextColor(Color.WHITE);
        tvHeadline.setTextSize(TypedValue.COMPLEX_UNIT_SP, 14.5f);
        hero.addView(tvHeadline);

        tvActiveReferCount = new TextView(this);
        tvActiveReferCount.setText(bn ? "০" : "0");
        tvActiveReferCount.setTextColor(Color.WHITE);
        tvActiveReferCount.setTextSize(TypedValue.COMPLEX_UNIT_SP, 44f);
        tvActiveReferCount.setTypeface(fontBnBold != null ? fontBnBold : Typeface.DEFAULT_BOLD);
        hero.addView(tvActiveReferCount);

        tvActiveReferSubLabel = new TextView(this);
        tvActiveReferSubLabel.setText(bn ? "অ্যাক্টিভ রেফার · প্রতি রেফারে +৳৩০" : "Active Referrals · +৳30 per referral");
        tvActiveReferSubLabel.setTextColor(Color.parseColor("#D9CCFA"));
        tvActiveReferSubLabel.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12.5f);
        hero.addView(tvActiveReferSubLabel);

        mainBody.addView(hero);

        // 2. Share Code & Social Buttons Card (.bx.pad)
        LinearLayout shareCard = makeBxPadCard();

        TextView tvShareHeading = new TextView(this);
        tvShareHeading.setText(bn ? "তোমার রেফার কোড" : "Your Referral Code");
        tvShareHeading.setTextColor(ContextCompat.getColor(this, R.color.text_primary));
        tvShareHeading.setTextSize(TypedValue.COMPLEX_UNIT_SP, 15.5f);
        tvShareHeading.setTypeface(fontBnBold != null ? fontBnBold : Typeface.DEFAULT_BOLD);
        shareCard.addView(tvShareHeading);

        // .code { margin-top:12px; text-align:center; font-size:24px; font-weight:800; letter-spacing:4px; color:#5b16d0; border:1.5px dashed #b99af8; border-radius:16px; padding:12px }
        tvMyReferCodeBox = new TextView(this);
        LinearLayout.LayoutParams cdLp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        cdLp.topMargin = dp(12);
        tvMyReferCodeBox.setLayoutParams(cdLp);
        tvMyReferCodeBox.setGravity(Gravity.CENTER);
        tvMyReferCodeBox.setPadding(dp(12), dp(12), dp(12), dp(12));
        tvMyReferCodeBox.setText("LX------");
        tvMyReferCodeBox.setTextColor(Color.parseColor(isDarkTheme ? "#DDD6FE" : "#5B16D0"));
        tvMyReferCodeBox.setTextSize(TypedValue.COMPLEX_UNIT_SP, 23f);
        tvMyReferCodeBox.setTypeface(fontExtraBold != null ? fontExtraBold : Typeface.DEFAULT_BOLD);
        tvMyReferCodeBox.setLetterSpacing(0.18f);
        GradientDrawable dashedBg = new GradientDrawable();
        dashedBg.setCornerRadius(dp(16));
        dashedBg.setColor(Color.parseColor(isDarkTheme ? "#20183B" : "#FBFAFF"));
        dashedBg.setStroke(Math.max(1, dp(1.5f)), Color.parseColor("#B99AF8"), dp(6), dp(4));
        tvMyReferCodeBox.setBackground(dashedBg);
        tvMyReferCodeBox.setOnClickListener(v -> {
            String code = (walletData != null && walletData.referralCode != null) ? walletData.referralCode : "";
            if (!code.isEmpty()) {
                copyToClipboard("Learnix Referral Code", code);
                Toast.makeText(this, bn ? "রেফার কোড কপি হয়েছে!" : "Referral code copied!", Toast.LENGTH_SHORT).show();
            }
        });
        shareCard.addView(tvMyReferCodeBox);

        // .cta Purple Gradient Copy Link Button
        TextView btnCopyLink = makePurpleCta(bn ? "রেফার লিংক কপি করো" : "Copy Referral Link");
        LinearLayout.LayoutParams clLp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, dp(50));
        clLp.topMargin = dp(14);
        btnCopyLink.setLayoutParams(clLp);
        btnCopyLink.setOnClickListener(v -> {
            String link = buildReferralInviteLink();
            copyToClipboard("Learnix Referral Link", link);
            Toast.makeText(this, bn ? "রেফার লিংক কপি হয়েছে!" : "Referral link copied!", Toast.LENGTH_SHORT).show();
        });
        shareCard.addView(btnCopyLink);

        // .two -> .sh.wa (#16A34A) & .sh.fb (#1668E8)
        LinearLayout socialRow = new LinearLayout(this);
        socialRow.setOrientation(LinearLayout.HORIZONTAL);
        LinearLayout.LayoutParams srLp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        srLp.topMargin = dp(12);
        socialRow.setLayoutParams(srLp);

        TextView btnWhatsApp = new TextView(this);
        LinearLayout.LayoutParams waLp = new LinearLayout.LayoutParams(0, dp(46), 1f);
        waLp.setMarginEnd(dp(6));
        btnWhatsApp.setLayoutParams(waLp);
        btnWhatsApp.setGravity(Gravity.CENTER);
        btnWhatsApp.setText("WhatsApp");
        btnWhatsApp.setTextColor(Color.WHITE);
        btnWhatsApp.setTextSize(TypedValue.COMPLEX_UNIT_SP, 14.5f);
        btnWhatsApp.setTypeface(fontBold != null ? fontBold : Typeface.DEFAULT_BOLD);
        btnWhatsApp.setBackground(makeRoundedFill("#16A34A", 15));
        btnWhatsApp.setOnClickListener(v -> shareOnWhatsApp());
        socialRow.addView(btnWhatsApp);

        TextView btnFacebook = new TextView(this);
        LinearLayout.LayoutParams fbLp = new LinearLayout.LayoutParams(0, dp(46), 1f);
        fbLp.setMarginStart(dp(6));
        btnFacebook.setLayoutParams(fbLp);
        btnFacebook.setGravity(Gravity.CENTER);
        btnFacebook.setText("Facebook");
        btnFacebook.setTextColor(Color.WHITE);
        btnFacebook.setTextSize(TypedValue.COMPLEX_UNIT_SP, 14.5f);
        btnFacebook.setTypeface(fontBold != null ? fontBold : Typeface.DEFAULT_BOLD);
        btnFacebook.setBackground(makeRoundedFill("#1668E8", 15));
        btnFacebook.setOnClickListener(v -> shareOnFacebook());
        socialRow.addView(btnFacebook);

        shareCard.addView(socialRow);
        mainBody.addView(shareCard);

        // 3. Active Referrals List Card
        sectionActiveReferList = makeBxPadCard();
        mainBody.addView(sectionActiveReferList);

        // 4. Claim Friend's Referral Code Card (.bx.pad)
        boxClaimRefer = makeBxPadCard();
        TextView ch = new TextView(this);
        ch.setText(bn ? "বন্ধুর রেফার কোড ব্যবহার করো" : "Apply Friend's Referral Code");
        ch.setTextColor(ContextCompat.getColor(this, R.color.text_primary));
        ch.setTextSize(TypedValue.COMPLEX_UNIT_SP, 15.5f);
        ch.setTypeface(fontBnBold != null ? fontBnBold : Typeface.DEFAULT_BOLD);
        boxClaimRefer.addView(ch);

        boxClaimRefer.addView(makeFieldLabel(bn ? "রেফার কোড" : "Referral Code"));
        etFriendReferCode = makeInput(
                bn ? "যেমন: LX8K3M9Q" : "e.g. LX8K3M9Q",
                InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_FLAG_CAP_CHARACTERS);
        boxClaimRefer.addView(etFriendReferCode);

        boxClaimRefer.addView(makeFieldLabel(bn ? "মোবাইল নম্বর" : "Phone Number"));
        etClaimPhone = makeInput("01XXXXXXXXX", InputType.TYPE_CLASS_PHONE);
        if (!defaultPhone.isEmpty()) etClaimPhone.setText(defaultPhone);
        boxClaimRefer.addView(etClaimPhone);

        btnSubmitClaim = makePurpleCta(bn ? "কোড যাচাই করো" : "Verify & Apply Code");
        LinearLayout.LayoutParams subLp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, dp(50));
        subLp.topMargin = dp(14);
        btnSubmitClaim.setLayoutParams(subLp);
        btnSubmitClaim.setOnClickListener(v -> submitReferralClaim(bn));
        boxClaimRefer.addView(btnSubmitClaim);

        mainBody.addView(boxClaimRefer);
    }

    private String buildReferralInviteLink() {
        String code = (walletData != null && walletData.referralCode != null)
                ? walletData.referralCode.trim()
                : "";
        return "https://learnix.krishnodiaraisaobayedhighschool.site/signup?ref=" + Uri.encode(code);
    }

    private void shareOnWhatsApp() {
        String link = buildReferralInviteLink();
        String code = (walletData != null && walletData.referralCode != null) ? walletData.referralCode : "";
        String msg = "Join me on Learnix using my referral link (" + code + "): " + link;
        try {
            Intent wa = new Intent(Intent.ACTION_SEND);
            wa.setType("text/plain");
            wa.setPackage("com.whatsapp");
            wa.putExtra(Intent.EXTRA_TEXT, msg);
            startActivity(wa);
        } catch (Exception ignored) {
            String webWa = "https://wa.me/?text=" + Uri.encode(msg);
            BrowserLauncher.openInDefaultBrowser(this, webWa);
        }
    }

    private void shareOnFacebook() {
        String link = buildReferralInviteLink();
        String fbSharer = "https://www.facebook.com/sharer/sharer.php?u=" + Uri.encode(link);
        BrowserLauncher.openInDefaultBrowser(this, fbSharer);
    }

    private void loadWalletSummary(boolean bn) {
        progressBar.setVisibility(View.VISIBLE);
        ApiClient.get("/wallet/summary", Models.WalletSummaryResponse.class,
                new ApiClient.Callback<Models.WalletSummaryResponse>() {
                    @Override
                    public void onSuccess(Models.WalletSummaryResponse data) {
                        progressBar.setVisibility(View.GONE);
                        if (data == null) return;
                        walletData = data;
                        mainBody.setVisibility(View.VISIBLE);
                        if (isBalanceMode) {
                            bindBalanceSummary(bn);
                        } else {
                            bindReferStudioSummary(bn);
                        }
                    }

                    @Override
                    public void onError(String message, int statusCode) {
                        progressBar.setVisibility(View.GONE);
                        Toast.makeText(WalletReferralActivity.this, message, Toast.LENGTH_SHORT).show();
                    }
                });
    }

    private void bindBalanceSummary(boolean bn) {
        if (tvCardBalanceValue != null) {
            tvCardBalanceValue.setText("৳" + (bn ? toBn(walletData.balanceTk) : walletData.balanceTk));
        }
        if (sectionHistory == null) return;
        sectionHistory.removeAllViews();

        TextView hTitle = new TextView(this);
        hTitle.setText(bn ? "ব্যালেন্স অ্যাক্টিভিটি" : "Balance Activity");
        hTitle.setTextColor(ContextCompat.getColor(this, R.color.text_primary));
        hTitle.setTextSize(TypedValue.COMPLEX_UNIT_SP, 15.5f);
        hTitle.setTypeface(fontBnBold != null ? fontBnBold : Typeface.DEFAULT_BOLD);
        sectionHistory.addView(hTitle);

        if (walletData.transactions == null || walletData.transactions.isEmpty()) {
            TextView empty = new TextView(this);
            empty.setPadding(0, dp(28), 0, dp(20));
            empty.setGravity(Gravity.CENTER);
            empty.setText(bn ? "এখনো কোনো লেনদেন হয়নি" : "No balance transactions yet.");
            empty.setTextColor(ContextCompat.getColor(this, R.color.text_muted));
            empty.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13.5f);
            sectionHistory.addView(empty);
            return;
        }

        for (Models.WalletTransactionItem tx : walletData.transactions) {
            LinearLayout row = new LinearLayout(this);
            row.setOrientation(LinearLayout.HORIZONTAL);
            row.setGravity(Gravity.CENTER_VERTICAL);
            row.setPadding(0, dp(11), 0, dp(11));

            TextView noteTv = new TextView(this);
            noteTv.setLayoutParams(new LinearLayout.LayoutParams(
                    0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f));
            noteTv.setText(tx.note != null ? tx.note : tx.type);
            noteTv.setTextColor(ContextCompat.getColor(this, R.color.text_primary));
            noteTv.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13.5f);
            row.addView(noteTv);

            boolean credit = tx.amountCents >= 0;
            TextView amtTv = new TextView(this);
            int absTk = (int) Math.round(Math.abs(tx.amountTk));
            amtTv.setText((credit ? "+৳" : "-৳") + (bn ? toBn(absTk) : absTk));
            amtTv.setTextColor(Color.parseColor(credit ? "#059669" : "#DC2626"));
            amtTv.setTextSize(TypedValue.COMPLEX_UNIT_SP, 14f);
            amtTv.setTypeface(fontBnBold != null ? fontBnBold : Typeface.DEFAULT_BOLD);
            row.addView(amtTv);

            sectionHistory.addView(row);
        }
    }

    private void bindReferStudioSummary(boolean bn) {
        int totalRefs = Math.max(0, walletData.totalReferrals);
        int rewardTk = walletData.referralRewardTk > 0 ? walletData.referralRewardTk : 30;
        if (tvActiveReferCount != null) {
            tvActiveReferCount.setText(bn ? toBn(totalRefs) : String.valueOf(totalRefs));
        }
        if (tvActiveReferSubLabel != null) {
            tvActiveReferSubLabel.setText(bn
                    ? ("অ্যাক্টিভ রেফার · প্রতি রেফারে +৳" + toBn(rewardTk))
                    : ("Active Referrals · +৳" + rewardTk + " per referral"));
        }
        String code = walletData.referralCode != null && !walletData.referralCode.trim().isEmpty()
                ? walletData.referralCode.trim()
                : "LX------";
        if (tvMyReferCodeBox != null) {
            tvMyReferCodeBox.setText(code);
        }
        if (walletData.verifiedPhone != null && !walletData.verifiedPhone.isEmpty()
                && etClaimPhone != null && etClaimPhone.getText().toString().trim().isEmpty()) {
            etClaimPhone.setText(walletData.verifiedPhone);
        }
        if (boxClaimRefer != null) {
            boxClaimRefer.setVisibility(walletData.hasClaimedReferral ? View.GONE : View.VISIBLE);
        }

        if (sectionActiveReferList == null) return;
        sectionActiveReferList.removeAllViews();

        if (walletData.referrals == null || walletData.referrals.isEmpty()) {
            sectionActiveReferList.setVisibility(View.GONE);
            return;
        }
        sectionActiveReferList.setVisibility(View.VISIBLE);

        TextView listTitle = new TextView(this);
        listTitle.setText((bn ? "অ্যাক্টিভ রেফার তালিকা (" : "Active Referrals (")
                + (bn ? toBn(totalRefs) : totalRefs) + ")");
        listTitle.setTextColor(ContextCompat.getColor(this, R.color.text_primary));
        listTitle.setTextSize(TypedValue.COMPLEX_UNIT_SP, 15f);
        listTitle.setTypeface(fontBnBold != null ? fontBnBold : Typeface.DEFAULT_BOLD);
        sectionActiveReferList.addView(listTitle);

        for (Models.WalletReferralItem item : walletData.referrals) {
            LinearLayout row = new LinearLayout(this);
            row.setOrientation(LinearLayout.HORIZONTAL);
            row.setGravity(Gravity.CENTER_VERTICAL);
            row.setPadding(0, dp(10), 0, dp(10));

            TextView nameTv = new TextView(this);
            nameTv.setLayoutParams(new LinearLayout.LayoutParams(
                    0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f));
            nameTv.setText(item.friendName != null && !item.friendName.isEmpty()
                    ? item.friendName
                    : "Learnix Student");
            nameTv.setTextColor(ContextCompat.getColor(this, R.color.text_primary));
            nameTv.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13.5f);
            nameTv.setTypeface(fontBold != null ? fontBold : Typeface.DEFAULT_BOLD);
            row.addView(nameTv);

            TextView badgeTv = new TextView(this);
            badgeTv.setText("✓ Active");
            badgeTv.setTextColor(Color.parseColor("#047857"));
            badgeTv.setTextSize(TypedValue.COMPLEX_UNIT_SP, 11.5f);
            badgeTv.setTypeface(fontBold != null ? fontBold : Typeface.DEFAULT_BOLD);
            badgeTv.setPadding(dp(10), dp(4), dp(10), dp(4));
            badgeTv.setBackground(makeRoundedFill(isDarkTheme ? "#123829" : "#DCFCE7", 20));
            row.addView(badgeTv);

            sectionActiveReferList.addView(row);
        }
    }

    private void submitReferralClaim(boolean bn) {
        String code = etFriendReferCode.getText().toString().trim().toUpperCase(Locale.US);
        String phone = etClaimPhone.getText().toString().trim();
        if (code.length() < 4) {
            Toast.makeText(this, bn ? "সঠিক রেফার কোড লিখো।" : "Enter a valid referral code.", Toast.LENGTH_SHORT).show();
            return;
        }
        if (phone.replaceAll("\\D+", "").length() < 11) {
            Toast.makeText(this, bn ? "সঠিক ১১ ডিজিটের মোবাইল নম্বর দাও।" : "Enter a valid 11-digit phone number.", Toast.LENGTH_SHORT).show();
            return;
        }

        btnSubmitClaim.setEnabled(false);
        Map<String, Object> body = new HashMap<>();
        body.put("referralCode", code);
        body.put("phone", phone);
        body.put("hardwareFingerprint", collectAndroidChipFingerprint(this));

        ApiClient.post("/wallet/referral/claim", body, Models.WalletActionResponse.class,
                new ApiClient.Callback<Models.WalletActionResponse>() {
                    @Override
                    public void onSuccess(Models.WalletActionResponse res) {
                        btnSubmitClaim.setEnabled(true);
                        etFriendReferCode.setText("");
                        Toast.makeText(WalletReferralActivity.this,
                                res != null && res.message != null ? res.message : "Referral applied!",
                                Toast.LENGTH_LONG).show();
                        loadWalletSummary(bn);
                    }

                    @Override
                    public void onError(String message, int statusCode) {
                        btnSubmitClaim.setEnabled(true);
                        Toast.makeText(WalletReferralActivity.this, message, Toast.LENGTH_LONG).show();
                    }
                });
    }

    @SuppressLint("HardwareIds")
    public static String collectAndroidChipFingerprint(Context context) {
        String widevineHex = "no-wv";
        MediaDrm drm = null;
        try {
            drm = new MediaDrm(WIDEVINE_UUID);
            byte[] idBytes = drm.getPropertyByteArray(MediaDrm.PROPERTY_DEVICE_UNIQUE_ID);
            if (idBytes != null && idBytes.length > 0) {
                widevineHex = bytesToHex(idBytes);
            }
        } catch (Throwable ignored) {
        } finally {
            if (drm != null) {
                try {
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                        drm.close();
                    } else {
                        drm.release();
                    }
                } catch (Throwable ignored) {
                }
            }
        }

        String androidId = "";
        try {
            androidId = Settings.Secure.getString(context.getContentResolver(), Settings.Secure.ANDROID_ID);
        } catch (Throwable ignored) {
        }

        String raw = "lnx-apk-chip-v1|"
                + widevineHex + "|"
                + (androidId != null ? androidId : "") + "|"
                + Build.BOARD + "|"
                + Build.HARDWARE + "|"
                + Build.BRAND + "|"
                + Build.DEVICE + "|"
                + Build.MODEL;
        try {
            MessageDigest md = MessageDigest.getInstance("SHA-256");
            byte[] digest = md.digest(raw.getBytes(StandardCharsets.UTF_8));
            return "apkhw_" + bytesToHex(digest);
        } catch (Exception e) {
            return "apkhw_" + Integer.toHexString(raw.hashCode());
        }
    }

    private static String bytesToHex(byte[] bytes) {
        StringBuilder sb = new StringBuilder(bytes.length * 2);
        for (byte b : bytes) {
            sb.append(String.format("%02x", b & 0xff));
        }
        return sb.toString();
    }

    private LinearLayout makeBxPadCard() {
        LinearLayout card = new LinearLayout(this);
        card.setOrientation(LinearLayout.VERTICAL);
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        lp.topMargin = dp(14);
        card.setLayoutParams(lp);
        card.setPadding(dp(18), dp(18), dp(18), dp(18));

        GradientDrawable bg = new GradientDrawable();
        bg.setCornerRadius(dp(22));
        bg.setColor(Color.parseColor(isDarkTheme ? "#1A1430" : "#FFFFFF"));
        bg.setStroke(dp(1), Color.parseColor(isDarkTheme ? "#2E2452" : "#ECE7F8"));
        card.setBackground(bg);
        card.setElevation(dp(2));
        return card;
    }

    private TextView makeFieldLabel(String text) {
        TextView tv = new TextView(this);
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        lp.topMargin = dp(14);
        lp.bottomMargin = dp(6);
        tv.setLayoutParams(lp);
        tv.setText(text);
        tv.setTextColor(ContextCompat.getColor(this, R.color.text_primary));
        tv.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13f);
        tv.setTypeface(fontBnBold != null ? fontBnBold : Typeface.DEFAULT_BOLD);
        return tv;
    }

    private EditText makeInput(String hint, int inputType) {
        EditText et = new EditText(this);
        et.setLayoutParams(new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, dp(50)));
        GradientDrawable bg = new GradientDrawable();
        bg.setCornerRadius(dp(15));
        bg.setColor(Color.parseColor(isDarkTheme ? "#20183B" : "#FBFAFF"));
        bg.setStroke(Math.max(1, dp(1.5f)), Color.parseColor(isDarkTheme ? "#342A59" : "#E4DEF4"));
        et.setBackground(bg);
        et.setPadding(dp(14), 0, dp(14), 0);
        et.setHint(hint);
        et.setInputType(inputType);
        et.setSingleLine(true);
        et.setTextColor(ContextCompat.getColor(this, R.color.text_primary));
        et.setHintTextColor(ContextCompat.getColor(this, R.color.text_muted));
        et.setTextSize(TypedValue.COMPLEX_UNIT_SP, 14.5f);
        return et;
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

    private GradientDrawable makeRoundedFill(String hex, float radiusDp) {
        GradientDrawable gd = new GradientDrawable();
        gd.setCornerRadius(dp(radiusDp));
        gd.setColor(Color.parseColor(hex));
        return gd;
    }

    private void copyToClipboard(String label, String text) {
        ClipboardManager cm = (ClipboardManager) getSystemService(Context.CLIPBOARD_SERVICE);
        if (cm != null) {
            cm.setPrimaryClip(ClipData.newPlainText(label, text));
        }
    }

    private int dp(float value) {
        return Math.round(TypedValue.applyDimension(
                TypedValue.COMPLEX_UNIT_DIP, value, getResources().getDisplayMetrics()));
    }
}
