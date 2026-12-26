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
import android.os.Build;
import android.os.Bundle;
import android.provider.Settings;
import android.text.InputType;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.widget.Button;
import android.widget.EditText;
import android.widget.ImageButton;
import android.widget.LinearLayout;
import android.widget.ProgressBar;
import android.widget.ScrollView;
import android.widget.TextView;
import android.widget.Toast;

import androidx.appcompat.app.AppCompatActivity;
import androidx.core.content.ContextCompat;

import com.learnix.app.BuildConfig;
import com.learnix.app.LearnixNativeCore;
import com.learnix.app.R;
import com.learnix.app.core.ApiClient;
import com.learnix.app.core.ForceUpdateManager;
import com.learnix.app.core.SoundManager;
import com.learnix.app.core.ThemeManager;
import com.learnix.app.core.UiInsets;
import com.learnix.app.data.Models;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.HashMap;
import java.util.Map;
import java.util.UUID;

/**
 * Native Android Wallet Balance (bKash / Nagad Top-up) & Hardware-Locked Refer & Earn (+50 TK) Center:
 * - Hardware fingerprint combines Widevine TEE DeviceUniqueId + ANDROID_ID + SoC/Board/Hardware SHA-256
 *   so 1 physical mobile phone can only ever claim 1 referral across all accounts/profiles.
 */
public class WalletReferralActivity extends AppCompatActivity {
    public static final String EXTRA_INITIAL_TAB = "initial_tab"; // "refer" | "topup"
    public static final String EXTRA_DEFAULT_PHONE = "default_phone";

    private static final UUID WIDEVINE_UUID =
            new UUID(0xEDEF8BA979D64ACEL, 0xA3C827DCD51D21EDL);

    private String activeTab = "refer";
    private String selectedGateway = "BKASH";
    private String defaultPhone = "";
    private Models.WalletSummaryResponse walletData;

    private ProgressBar progressBar;
    private LinearLayout mainBody;
    private TextView tvHeroBalance, tvHeroReferCount, tvHeroReferEarned;
    private TextView btnTabRefer, btnTabTopup;
    private LinearLayout sectionRefer, sectionTopup, sectionHistory;

    private TextView tvMyReferCode;
    private LinearLayout boxClaimRefer;
    private EditText etFriendReferCode, etClaimPhone;
    private Button btnSubmitClaim;

    private TextView btnPickBkash, btnPickNagad, tvMerchantInfo;
    private EditText etTopupAmount, etSenderPhone, etTrxId;
    private Button btnSubmitTopup;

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

        String reqTab = getIntent().getStringExtra(EXTRA_INITIAL_TAB);
        if ("topup".equalsIgnoreCase(reqTab)) {
            activeTab = "topup";
        }
        String passedPhone = getIntent().getStringExtra(EXTRA_DEFAULT_PHONE);
        if (passedPhone != null) defaultPhone = passedPhone;

        boolean bn = "bn".equals(SoundManager.getLanguage(this));

        LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setBackgroundColor(ContextCompat.getColor(this, R.color.bg_navy));

        // Top Bar
        LinearLayout topBar = new LinearLayout(this);
        topBar.setOrientation(LinearLayout.HORIZONTAL);
        topBar.setGravity(Gravity.CENTER_VERTICAL);
        topBar.setPadding(dp(12), dp(10), dp(12), dp(10));
        UiInsets.applyTopInset(topBar);

        ImageButton btnBack = new ImageButton(this);
        btnBack.setLayoutParams(new LinearLayout.LayoutParams(dp(40), dp(40)));
        btnBack.setBackgroundResource(R.drawable.bg_input_field);
        btnBack.setPadding(dp(8), dp(8), dp(8), dp(8));
        btnBack.setImageResource(R.drawable.ic_back);
        btnBack.setOnClickListener(v -> finish());
        topBar.addView(btnBack);

        TextView tvTitle = new TextView(this);
        LinearLayout.LayoutParams tLp = new LinearLayout.LayoutParams(
                0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f);
        tLp.setMarginStart(dp(12));
        tvTitle.setLayoutParams(tLp);
        tvTitle.setText(bn ? "রেফার ও ব্যালেন্স" : "Refer & Wallet Balance");
        tvTitle.setTextColor(ContextCompat.getColor(this, R.color.text_primary));
        tvTitle.setTextSize(TypedValue.COMPLEX_UNIT_SP, 17f);
        tvTitle.setTypeface(Typeface.DEFAULT_BOLD);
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
        scroll.setPadding(0, 0, 0, dp(36));
        UiInsets.applyBottomInset(scroll);

        mainBody = new LinearLayout(this);
        mainBody.setOrientation(LinearLayout.VERTICAL);
        mainBody.setPadding(dp(16), dp(8), dp(16), dp(28));
        mainBody.setVisibility(View.GONE);

        buildHeroWalletCard(bn);
        buildReferSection(bn);
        buildTopupSection(bn);
        buildHistorySection(bn);

        scroll.addView(mainBody);
        root.addView(scroll);
        setContentView(root);

        refreshTabVisibility();
        loadWalletSummary();
    }

    private void buildHeroWalletCard(boolean bn) {
        LinearLayout hero = new LinearLayout(this);
        hero.setOrientation(LinearLayout.VERTICAL);
        hero.setPadding(dp(18), dp(18), dp(18), dp(16));
        GradientDrawable heroBg = new GradientDrawable(
                GradientDrawable.Orientation.TL_BR,
                new int[]{Color.parseColor("#064E3B"), Color.parseColor("#0D9488")}
        );
        heroBg.setCornerRadius(dp(20));
        hero.setBackground(heroBg);

        TextView lbl = new TextView(this);
        lbl.setText(bn ? "উপলব্ধ প্রোফাইল ব্যালেন্স" : "AVAILABLE PROFILE BALANCE");
        lbl.setTextColor(Color.parseColor("#D1FAE5"));
        lbl.setTextSize(TypedValue.COMPLEX_UNIT_SP, 11.5f);
        lbl.setTypeface(Typeface.DEFAULT_BOLD);
        hero.addView(lbl);

        tvHeroBalance = new TextView(this);
        tvHeroBalance.setText("৳0");
        tvHeroBalance.setTextColor(Color.WHITE);
        tvHeroBalance.setTextSize(TypedValue.COMPLEX_UNIT_SP, 32f);
        tvHeroBalance.setTypeface(Typeface.DEFAULT_BOLD);
        hero.addView(tvHeroBalance);

        LinearLayout statsRow = new LinearLayout(this);
        statsRow.setOrientation(LinearLayout.HORIZONTAL);
        LinearLayout.LayoutParams srLp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        srLp.topMargin = dp(8);
        statsRow.setLayoutParams(srLp);

        tvHeroReferCount = new TextView(this);
        tvHeroReferCount.setTextColor(Color.WHITE);
        tvHeroReferCount.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12.5f);
        tvHeroReferCount.setTypeface(Typeface.DEFAULT_BOLD);
        statsRow.addView(tvHeroReferCount);

        tvHeroReferEarned = new TextView(this);
        LinearLayout.LayoutParams reLp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        reLp.setMarginStart(dp(16));
        tvHeroReferEarned.setLayoutParams(reLp);
        tvHeroReferEarned.setTextColor(Color.parseColor("#A7F3D0"));
        tvHeroReferEarned.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12.5f);
        tvHeroReferEarned.setTypeface(Typeface.DEFAULT_BOLD);
        statsRow.addView(tvHeroReferEarned);
        hero.addView(statsRow);

        // Mode Switch Buttons
        LinearLayout tabRow = new LinearLayout(this);
        tabRow.setOrientation(LinearLayout.HORIZONTAL);
        LinearLayout.LayoutParams trLp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        trLp.topMargin = dp(14);
        tabRow.setLayoutParams(trLp);

        btnTabRefer = new TextView(this);
        LinearLayout.LayoutParams b1Lp = new LinearLayout.LayoutParams(0, dp(40), 1f);
        b1Lp.setMarginEnd(dp(6));
        btnTabRefer.setLayoutParams(b1Lp);
        btnTabRefer.setGravity(Gravity.CENTER);
        btnTabRefer.setText(bn ? "রেফার করে ৳৫০ আয়" : "Refer & Earn ৳50");
        btnTabRefer.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12.5f);
        btnTabRefer.setTypeface(Typeface.DEFAULT_BOLD);
        btnTabRefer.setOnClickListener(v -> {
            activeTab = "refer";
            refreshTabVisibility();
        });
        tabRow.addView(btnTabRefer);

        btnTabTopup = new TextView(this);
        LinearLayout.LayoutParams b2Lp = new LinearLayout.LayoutParams(0, dp(40), 1f);
        b2Lp.setMarginStart(dp(6));
        btnTabTopup.setLayoutParams(b2Lp);
        btnTabTopup.setGravity(Gravity.CENTER);
        btnTabTopup.setText(bn ? "bKash / Nagad অ্যাড" : "Add Money");
        btnTabTopup.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12.5f);
        btnTabTopup.setTypeface(Typeface.DEFAULT_BOLD);
        btnTabTopup.setOnClickListener(v -> {
            activeTab = "topup";
            refreshTabVisibility();
        });
        tabRow.addView(btnTabTopup);

        hero.addView(tabRow);
        mainBody.addView(hero);
    }

    private void buildReferSection(boolean bn) {
        sectionRefer = new LinearLayout(this);
        sectionRefer.setOrientation(LinearLayout.VERTICAL);

        LinearLayout card = makeSurfaceCard();
        TextView h = new TextView(this);
        h.setText(bn ? "বন্ধুকে রেফার করো, প্রতি রেফারে ৳৫০ পাও!" : "Invite Friends & Earn ৳50 Per Referral!");
        h.setTextColor(ContextCompat.getColor(this, R.color.text_primary));
        h.setTextSize(TypedValue.COMPLEX_UNIT_SP, 15.5f);
        h.setTypeface(Typeface.DEFAULT_BOLD);
        card.addView(h);

        TextView desc = new TextView(this);
        desc.setPadding(0, dp(6), 0, dp(12));
        desc.setText(bn
                ? "আলাদা ডিভাইস, আলাদা ফোন নম্বর ও নতুন আইডি থেকে বন্ধু যুক্ত হলে তোমার প্রোফাইল ব্যালেন্সে সাথে সাথে ৳৫০ যোগ হবে। একই ফোন থেকে একাধিকবার রেফার হবে না।"
                : "When a friend joins from a separate physical phone, unique phone number, and separate account, ৳50 is added to your balance. 1 claim max per hardware device.");
        desc.setTextColor(ContextCompat.getColor(this, R.color.text_secondary));
        desc.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12.5f);
        card.addView(desc);

        tvMyReferCode = new TextView(this);
        tvMyReferCode.setBackgroundResource(R.drawable.bg_input_field);
        tvMyReferCode.setPadding(dp(16), dp(14), dp(16), dp(14));
        tvMyReferCode.setGravity(Gravity.CENTER);
        tvMyReferCode.setText("...");
        tvMyReferCode.setTextColor(Color.parseColor("#1570EF"));
        tvMyReferCode.setTextSize(TypedValue.COMPLEX_UNIT_SP, 21f);
        tvMyReferCode.setTypeface(Typeface.DEFAULT_BOLD);
        card.addView(tvMyReferCode);

        LinearLayout actions = new LinearLayout(this);
        actions.setOrientation(LinearLayout.HORIZONTAL);
        LinearLayout.LayoutParams acLp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        acLp.topMargin = dp(12);
        actions.setLayoutParams(acLp);

        Button btnCopy = new Button(this);
        LinearLayout.LayoutParams cLp = new LinearLayout.LayoutParams(0, dp(44), 1f);
        cLp.setMarginEnd(dp(6));
        btnCopy.setLayoutParams(cLp);
        btnCopy.setAllCaps(false);
        btnCopy.setText(bn ? "কোড কপি" : "Copy Code");
        btnCopy.setTextColor(Color.WHITE);
        btnCopy.setTypeface(Typeface.DEFAULT_BOLD);
        btnCopy.setBackground(makeRoundedFill("#1570EF", 11));
        btnCopy.setOnClickListener(v -> {
            if (walletData != null && walletData.referralCode != null) {
                copyToClipboard("Learnix Referral Code", walletData.referralCode);
                Toast.makeText(this, bn ? "রেফার কোড কপি হয়েছে!" : "Referral code copied!", Toast.LENGTH_SHORT).show();
            }
        });
        actions.addView(btnCopy);

        Button btnShare = new Button(this);
        LinearLayout.LayoutParams sLp = new LinearLayout.LayoutParams(0, dp(44), 1f);
        sLp.setMarginStart(dp(6));
        btnShare.setLayoutParams(sLp);
        btnShare.setAllCaps(false);
        btnShare.setText(bn ? "লিংক শেয়ার" : "Share Link");
        btnShare.setTextColor(Color.WHITE);
        btnShare.setTypeface(Typeface.DEFAULT_BOLD);
        btnShare.setBackground(makeRoundedFill("#059669", 11));
        btnShare.setOnClickListener(v -> shareMyReferral());
        actions.addView(btnShare);

        card.addView(actions);
        sectionRefer.addView(card);

        // Claim Friend's Referral Code Card
        boxClaimRefer = makeSurfaceCard();
        TextView ch = new TextView(this);
        ch.setText(bn ? "বন্ধুর রেফার কোড ব্যবহার করো" : "Apply Friend's Referral Code");
        ch.setTextColor(ContextCompat.getColor(this, R.color.text_primary));
        ch.setTextSize(TypedValue.COMPLEX_UNIT_SP, 14.5f);
        ch.setTypeface(Typeface.DEFAULT_BOLD);
        boxClaimRefer.addView(ch);

        etFriendReferCode = makeInput(bn ? "রেফার কোড (যেমন: LX8K3M9Q)" : "Friend's Referral Code", InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_FLAG_CAP_CHARACTERS);
        boxClaimRefer.addView(etFriendReferCode);

        etClaimPhone = makeInput(bn ? "তোমার মোবাইল নম্বর (01XXXXXXXXX)" : "Your Phone Number (01XXXXXXXXX)", InputType.TYPE_CLASS_PHONE);
        if (!defaultPhone.isEmpty()) etClaimPhone.setText(defaultPhone);
        boxClaimRefer.addView(etClaimPhone);

        btnSubmitClaim = new Button(this);
        LinearLayout.LayoutParams subLp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, dp(46));
        subLp.topMargin = dp(12);
        btnSubmitClaim.setLayoutParams(subLp);
        btnSubmitClaim.setAllCaps(false);
        btnSubmitClaim.setText(bn ? "রেফার কোড সাবমিট করো" : "Verify Hardware & Submit Code");
        btnSubmitClaim.setTextColor(Color.WHITE);
        btnSubmitClaim.setTypeface(Typeface.DEFAULT_BOLD);
        btnSubmitClaim.setBackground(makeRoundedFill("#1570EF", 12));
        btnSubmitClaim.setOnClickListener(v -> submitReferralClaim(bn));
        boxClaimRefer.addView(btnSubmitClaim);

        sectionRefer.addView(boxClaimRefer);
        mainBody.addView(sectionRefer);
    }

    private void buildTopupSection(boolean bn) {
        sectionTopup = new LinearLayout(this);
        sectionTopup.setOrientation(LinearLayout.VERTICAL);

        LinearLayout card = makeSurfaceCard();
        TextView h = new TextView(this);
        h.setText(bn ? "bKash / Nagad দিয়ে ব্যালেন্স অ্যাড করো" : "Add Balance via bKash or Nagad");
        h.setTextColor(ContextCompat.getColor(this, R.color.text_primary));
        h.setTextSize(TypedValue.COMPLEX_UNIT_SP, 15.5f);
        h.setTypeface(Typeface.DEFAULT_BOLD);
        card.addView(h);

        // Gateway Picker
        LinearLayout gwRow = new LinearLayout(this);
        gwRow.setOrientation(LinearLayout.HORIZONTAL);
        LinearLayout.LayoutParams gwLp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        gwLp.topMargin = dp(12);
        gwRow.setLayoutParams(gwLp);

        btnPickBkash = new TextView(this);
        LinearLayout.LayoutParams k1 = new LinearLayout.LayoutParams(0, dp(44), 1f);
        k1.setMarginEnd(dp(6));
        btnPickBkash.setLayoutParams(k1);
        btnPickBkash.setGravity(Gravity.CENTER);
        btnPickBkash.setText("bKash");
        btnPickBkash.setTypeface(Typeface.DEFAULT_BOLD);
        btnPickBkash.setOnClickListener(v -> {
            selectedGateway = "BKASH";
            refreshGatewayUi();
        });
        gwRow.addView(btnPickBkash);

        btnPickNagad = new TextView(this);
        LinearLayout.LayoutParams k2 = new LinearLayout.LayoutParams(0, dp(44), 1f);
        k2.setMarginStart(dp(6));
        btnPickNagad.setLayoutParams(k2);
        btnPickNagad.setGravity(Gravity.CENTER);
        btnPickNagad.setText("Nagad");
        btnPickNagad.setTypeface(Typeface.DEFAULT_BOLD);
        btnPickNagad.setOnClickListener(v -> {
            selectedGateway = "NAGAD";
            refreshGatewayUi();
        });
        gwRow.addView(btnPickNagad);
        card.addView(gwRow);

        tvMerchantInfo = new TextView(this);
        LinearLayout.LayoutParams miLp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        miLp.topMargin = dp(12);
        tvMerchantInfo.setLayoutParams(miLp);
        tvMerchantInfo.setBackgroundResource(R.drawable.bg_input_field);
        tvMerchantInfo.setPadding(dp(12), dp(10), dp(12), dp(10));
        tvMerchantInfo.setTextColor(ContextCompat.getColor(this, R.color.text_primary));
        tvMerchantInfo.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12.5f);
        tvMerchantInfo.setOnClickListener(v -> {
            String num = getCurrentMerchantNumber();
            copyToClipboard("Merchant Number", num.replaceAll("[^0-9]", ""));
            Toast.makeText(this, "Number copied: " + num, Toast.LENGTH_SHORT).show();
        });
        card.addView(tvMerchantInfo);

        etTopupAmount = makeInput(bn ? "টাকার পরিমাণ (যেমন: 100)" : "Amount in BDT (e.g. 100)", InputType.TYPE_CLASS_NUMBER);
        etTopupAmount.setText("100");
        card.addView(etTopupAmount);

        etSenderPhone = makeInput(bn ? "তোমার bKash / Nagad নম্বর (01XXXXXXXXX)" : "Sender Phone Number (01XXXXXXXXX)", InputType.TYPE_CLASS_PHONE);
        if (!defaultPhone.isEmpty()) etSenderPhone.setText(defaultPhone);
        card.addView(etSenderPhone);

        etTrxId = makeInput("Transaction ID (TrxID)", InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_FLAG_CAP_CHARACTERS);
        card.addView(etTrxId);

        btnSubmitTopup = new Button(this);
        LinearLayout.LayoutParams btLp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, dp(48));
        btLp.topMargin = dp(14);
        btnSubmitTopup.setLayoutParams(btLp);
        btnSubmitTopup.setAllCaps(false);
        btnSubmitTopup.setTextColor(Color.WHITE);
        btnSubmitTopup.setTypeface(Typeface.DEFAULT_BOLD);
        btnSubmitTopup.setOnClickListener(v -> submitTopup(bn));
        card.addView(btnSubmitTopup);

        sectionTopup.addView(card);
        mainBody.addView(sectionTopup);
        refreshGatewayUi();
    }

    private void buildHistorySection(boolean bn) {
        sectionHistory = makeSurfaceCard();
        mainBody.addView(sectionHistory);
    }

    private void refreshTabVisibility() {
        boolean isRefer = "refer".equalsIgnoreCase(activeTab);
        sectionRefer.setVisibility(isRefer ? View.VISIBLE : View.GONE);
        sectionTopup.setVisibility(isRefer ? View.GONE : View.VISIBLE);

        btnTabRefer.setBackground(makeRoundedFill(isRefer ? "#FFFFFF" : "#33000000", 10));
        btnTabRefer.setTextColor(isRefer ? Color.parseColor("#064E3B") : Color.WHITE);

        btnTabTopup.setBackground(makeRoundedFill(!isRefer ? "#FFFFFF" : "#33000000", 10));
        btnTabTopup.setTextColor(!isRefer ? Color.parseColor("#064E3B") : Color.WHITE);
    }

    private void refreshGatewayUi() {
        boolean isBkash = "BKASH".equalsIgnoreCase(selectedGateway);
        btnPickBkash.setBackground(makeRoundedFill(isBkash ? "#E2136E" : "#2294A3B8", 11));
        btnPickBkash.setTextColor(isBkash ? Color.WHITE : ContextCompat.getColor(this, R.color.text_primary));

        btnPickNagad.setBackground(makeRoundedFill(!isBkash ? "#F7941D" : "#2294A3B8", 11));
        btnPickNagad.setTextColor(!isBkash ? Color.WHITE : ContextCompat.getColor(this, R.color.text_primary));

        String num = getCurrentMerchantNumber();
        tvMerchantInfo.setText((isBkash ? "bKash" : "Nagad") + " Number: " + num + "  (Tap to copy)");

        btnSubmitTopup.setBackground(makeRoundedFill(isBkash ? "#E2136E" : "#F7941D", 12));
        btnSubmitTopup.setText("Confirm " + (isBkash ? "bKash" : "Nagad") + " Top-Up");
    }

    private String getCurrentMerchantNumber() {
        if (walletData != null && walletData.paymentGateways != null) {
            if ("BKASH".equalsIgnoreCase(selectedGateway) && walletData.paymentGateways.bkashNumber != null) {
                return walletData.paymentGateways.bkashNumber;
            }
            if ("NAGAD".equalsIgnoreCase(selectedGateway) && walletData.paymentGateways.nagadNumber != null) {
                return walletData.paymentGateways.nagadNumber;
            }
        }
        return "BKASH".equalsIgnoreCase(selectedGateway) ? "01700-000000" : "01800-000000";
    }

    private void loadWalletSummary() {
        progressBar.setVisibility(View.VISIBLE);
        ApiClient.get("/wallet/summary", Models.WalletSummaryResponse.class,
                new ApiClient.Callback<Models.WalletSummaryResponse>() {
                    @Override
                    public void onSuccess(Models.WalletSummaryResponse data) {
                        progressBar.setVisibility(View.GONE);
                        if (data == null) return;
                        walletData = data;
                        mainBody.setVisibility(View.VISIBLE);
                        bindSummary();
                    }

                    @Override
                    public void onError(String message, int statusCode) {
                        progressBar.setVisibility(View.GONE);
                        Toast.makeText(WalletReferralActivity.this, message, Toast.LENGTH_SHORT).show();
                    }
                });
    }

    private void bindSummary() {
        boolean bn = "bn".equals(SoundManager.getLanguage(this));
        tvHeroBalance.setText("৳" + walletData.balanceTk);
        tvHeroReferCount.setText((bn ? "মোট রেফার: " : "Referrals: ") + walletData.totalReferrals);
        tvHeroReferEarned.setText((bn ? "রেফার আয়: ৳" : "Earned: ৳") + walletData.totalReferralEarnedTk);
        tvMyReferCode.setText(walletData.referralCode != null ? walletData.referralCode : "---");

        if (walletData.verifiedPhone != null && !walletData.verifiedPhone.isEmpty()) {
            if (etSenderPhone.getText().toString().trim().isEmpty()) {
                etSenderPhone.setText(walletData.verifiedPhone);
            }
            if (etClaimPhone.getText().toString().trim().isEmpty()) {
                etClaimPhone.setText(walletData.verifiedPhone);
            }
        }

        boxClaimRefer.setVisibility(walletData.hasClaimedReferral ? View.GONE : View.VISIBLE);
        refreshGatewayUi();

        sectionHistory.removeAllViews();
        TextView hTitle = new TextView(this);
        hTitle.setText(bn ? "ব্যালেন্স ও রেফার হিস্ট্রি" : "Balance & Referral History");
        hTitle.setTextColor(ContextCompat.getColor(this, R.color.text_primary));
        hTitle.setTextSize(TypedValue.COMPLEX_UNIT_SP, 15f);
        hTitle.setTypeface(Typeface.DEFAULT_BOLD);
        sectionHistory.addView(hTitle);

        if (walletData.transactions == null || walletData.transactions.isEmpty()) {
            TextView empty = new TextView(this);
            empty.setPadding(0, dp(12), 0, dp(6));
            empty.setText(bn ? "এখনো কোনো রেফার বা ব্যালেন্স লেনদেন হয়নি।" : "No transactions yet.");
            empty.setTextColor(ContextCompat.getColor(this, R.color.text_secondary));
            empty.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12.5f);
            sectionHistory.addView(empty);
            return;
        }

        for (Models.WalletTransactionItem tx : walletData.transactions) {
            LinearLayout row = new LinearLayout(this);
            row.setOrientation(LinearLayout.HORIZONTAL);
            row.setGravity(Gravity.CENTER_VERTICAL);
            row.setPadding(0, dp(10), 0, dp(10));

            TextView noteTv = new TextView(this);
            noteTv.setLayoutParams(new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f));
            noteTv.setText(tx.note != null ? tx.note : tx.type);
            noteTv.setTextColor(ContextCompat.getColor(this, R.color.text_primary));
            noteTv.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12.5f);
            row.addView(noteTv);

            boolean credit = tx.amountCents >= 0;
            TextView amtTv = new TextView(this);
            int absTk = (int) Math.round(Math.abs(tx.amountTk));
            amtTv.setText((credit ? "+৳" : "-৳") + absTk);
            amtTv.setTextColor(Color.parseColor(credit ? "#10B981" : "#EF4444"));
            amtTv.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13.5f);
            amtTv.setTypeface(Typeface.DEFAULT_BOLD);
            row.addView(amtTv);

            sectionHistory.addView(row);
        }
    }

    private void shareMyReferral() {
        if (walletData == null || walletData.referralCode == null) return;
        String code = walletData.referralCode;
        String link = "https://learnix.krishnodiaraisaobayedhighschool.site/auth?mode=register&ref=" + code;
        Intent share = new Intent(Intent.ACTION_SEND);
        share.setType("text/plain");
        share.putExtra(Intent.EXTRA_TEXT,
                "Join Learnix using my referral code " + code + " to start learning: " + link);
        startActivity(Intent.createChooser(share, "Share Referral Code"));
    }

    private void submitReferralClaim(boolean bn) {
        String code = etFriendReferCode.getText().toString().trim().toUpperCase();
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
                        loadWalletSummary();
                    }

                    @Override
                    public void onError(String message, int statusCode) {
                        btnSubmitClaim.setEnabled(true);
                        Toast.makeText(WalletReferralActivity.this, message, Toast.LENGTH_LONG).show();
                    }
                });
    }

    private void submitTopup(boolean bn) {
        String rawAmt = etTopupAmount.getText().toString().trim();
        int amt = 0;
        try {
            amt = Integer.parseInt(rawAmt);
        } catch (Exception ignored) {
        }
        if (amt < 10) {
            Toast.makeText(this, bn ? "সর্বনিম্ন ১০ টাকা অ্যাড করা যাবে।" : "Minimum top-up is ৳10.", Toast.LENGTH_SHORT).show();
            return;
        }
        String phone = etSenderPhone.getText().toString().trim();
        if (phone.replaceAll("\\D+", "").length() < 11) {
            Toast.makeText(this, bn ? "সঠিক ১১ ডিজিটের মোবাইল নম্বর দাও।" : "Enter a valid 11-digit sender number.", Toast.LENGTH_SHORT).show();
            return;
        }
        String trx = etTrxId.getText().toString().trim().toUpperCase();
        if (trx.length() < 6) {
            Toast.makeText(this, bn ? "সঠিক Transaction ID (TrxID) দাও।" : "Enter a valid Transaction ID.", Toast.LENGTH_SHORT).show();
            return;
        }

        btnSubmitTopup.setEnabled(false);
        Map<String, Object> body = new HashMap<>();
        body.put("method", selectedGateway);
        body.put("amountTk", amt);
        body.put("senderPhone", phone);
        body.put("transactionId", trx);

        ApiClient.post("/wallet/topup", body, Models.WalletActionResponse.class,
                new ApiClient.Callback<Models.WalletActionResponse>() {
                    @Override
                    public void onSuccess(Models.WalletActionResponse res) {
                        btnSubmitTopup.setEnabled(true);
                        etTrxId.setText("");
                        Toast.makeText(WalletReferralActivity.this,
                                res != null && res.message != null ? res.message : "Balance added!",
                                Toast.LENGTH_LONG).show();
                        loadWalletSummary();
                    }

                    @Override
                    public void onError(String message, int statusCode) {
                        btnSubmitTopup.setEnabled(true);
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

    private LinearLayout makeSurfaceCard() {
        LinearLayout card = new LinearLayout(this);
        card.setOrientation(LinearLayout.VERTICAL);
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        lp.topMargin = dp(14);
        card.setLayoutParams(lp);
        card.setBackgroundResource(R.drawable.bg_card_surface);
        card.setPadding(dp(16), dp(16), dp(16), dp(16));
        return card;
    }

    private EditText makeInput(String hint, int inputType) {
        EditText et = new EditText(this);
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, dp(46));
        lp.topMargin = dp(10);
        et.setLayoutParams(lp);
        et.setBackgroundResource(R.drawable.bg_input_field);
        et.setPadding(dp(13), 0, dp(13), 0);
        et.setHint(hint);
        et.setInputType(inputType);
        et.setSingleLine(true);
        et.setTextColor(ContextCompat.getColor(this, R.color.text_primary));
        et.setHintTextColor(ContextCompat.getColor(this, R.color.text_muted));
        et.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13.5f);
        return et;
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
