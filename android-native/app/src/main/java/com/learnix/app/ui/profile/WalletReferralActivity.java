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
 * Clean separated Premium Referral Studio ("refer") and Luxury Virtual Balance Card ("balance"):
 * - Zero "Add Balance / Top-up" UI anywhere
 * - Referral Studio displays Active Referrals count, Referral Link + Code, Copy Link,
 *   Facebook Share, WhatsApp Share, Active Referrals list, and Hardware-Verified Claim form
 * - Balance Card displays a sleek virtual wallet card with available balance & transaction history
 */
public class WalletReferralActivity extends AppCompatActivity {
    public static final String EXTRA_INITIAL_TAB = "initial_tab"; // "refer" | "balance"
    public static final String EXTRA_DEFAULT_PHONE = "default_phone";

    private static final UUID WIDEVINE_UUID =
            new UUID(0xEDEF8BA979D64ACEL, 0xA3C827DCD51D21EDL);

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
    private TextView tvMyReferLink;
    private TextView tvMyReferCodeBadge;
    private LinearLayout sectionActiveReferList;
    private LinearLayout boxClaimRefer;
    private EditText etFriendReferCode;
    private EditText etClaimPhone;
    private Button btnSubmitClaim;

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
        isBalanceMode = "balance".equalsIgnoreCase(reqTab) || "wallet".equalsIgnoreCase(reqTab);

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
        if (isBalanceMode) {
            tvTitle.setText(bn ? "ব্যালেন্স কার্ড" : "Balance Card");
        } else {
            tvTitle.setText(bn ? "রেফার প্রোগ্রাম" : "Referral Studio");
        }
        tvTitle.setTextColor(ContextCompat.getColor(this, R.color.text_primary));
        tvTitle.setTextSize(TypedValue.COMPLEX_UNIT_SP, 17.5f);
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
        mainBody.setPadding(dp(16), dp(10), dp(16), dp(28));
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

    private void buildLuxuryBalanceView(boolean bn) {
        // Luxury Virtual Wallet Card
        LinearLayout walletCard = new LinearLayout(this);
        walletCard.setOrientation(LinearLayout.VERTICAL);
        walletCard.setPadding(dp(22), dp(22), dp(22), dp(20));
        GradientDrawable cardBg = new GradientDrawable(
                GradientDrawable.Orientation.TL_BR,
                new int[]{Color.parseColor("#042F2E"), Color.parseColor("#065F46"), Color.parseColor("#0D9488")}
        );
        cardBg.setCornerRadius(dp(22));
        cardBg.setStroke(dp(1), Color.parseColor("#336EE7B7"));
        walletCard.setBackground(cardBg);

        LinearLayout topChipRow = new LinearLayout(this);
        topChipRow.setOrientation(LinearLayout.HORIZONTAL);
        topChipRow.setGravity(Gravity.CENTER_VERTICAL);

        TextView tvBrand = new TextView(this);
        tvBrand.setLayoutParams(new LinearLayout.LayoutParams(
                0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f));
        tvBrand.setText("LEARNIX WALLET");
        tvBrand.setTextColor(Color.parseColor("#A7F3D0"));
        tvBrand.setTextSize(TypedValue.COMPLEX_UNIT_SP, 11.5f);
        tvBrand.setTypeface(Typeface.DEFAULT_BOLD);
        tvBrand.setLetterSpacing(0.12f);
        topChipRow.addView(tvBrand);

        TextView tvBadge = new TextView(this);
        tvBadge.setText("VERIFIED CARD");
        tvBadge.setTextColor(Color.WHITE);
        tvBadge.setTextSize(TypedValue.COMPLEX_UNIT_SP, 10f);
        tvBadge.setTypeface(Typeface.DEFAULT_BOLD);
        tvBadge.setPadding(dp(10), dp(4), dp(10), dp(4));
        GradientDrawable bBg = new GradientDrawable();
        bBg.setColor(Color.parseColor("#29FFFFFF"));
        bBg.setCornerRadius(dp(10));
        tvBadge.setBackground(bBg);
        topChipRow.addView(tvBadge);
        walletCard.addView(topChipRow);

        TextView tvAvailLbl = new TextView(this);
        tvAvailLbl.setPadding(0, dp(18), 0, dp(2));
        tvAvailLbl.setText(bn ? "উপলব্ধ ব্যালেন্স" : "Available Balance");
        tvAvailLbl.setTextColor(Color.parseColor("#D1FAE5"));
        tvAvailLbl.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12.5f);
        walletCard.addView(tvAvailLbl);

        tvCardBalanceValue = new TextView(this);
        tvCardBalanceValue.setText("৳0");
        tvCardBalanceValue.setTextColor(Color.WHITE);
        tvCardBalanceValue.setTextSize(TypedValue.COMPLEX_UNIT_SP, 36f);
        tvCardBalanceValue.setTypeface(Typeface.DEFAULT_BOLD);
        walletCard.addView(tvCardBalanceValue);

        View line = new View(this);
        LinearLayout.LayoutParams lLp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, dp(1));
        lLp.topMargin = dp(18);
        lLp.bottomMargin = dp(12);
        line.setLayoutParams(lLp);
        line.setBackgroundColor(Color.parseColor("#26FFFFFF"));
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
        tvCardHolderName.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12.5f);
        tvCardHolderName.setTypeface(Typeface.DEFAULT_BOLD);
        tvCardHolderName.setMaxLines(1);
        tvCardHolderName.setEllipsize(TextUtils.TruncateAt.END);
        footerRow.addView(tvCardHolderName);

        TextView tvUseHint = new TextView(this);
        tvUseHint.setText(bn ? "কোর্স এনরোলে ব্যবহারযোগ্য" : "Ready for Course Checkout");
        tvUseHint.setTextColor(Color.parseColor("#A7F3D0"));
        tvUseHint.setTextSize(TypedValue.COMPLEX_UNIT_SP, 11f);
        tvUseHint.setTypeface(Typeface.DEFAULT_BOLD);
        footerRow.addView(tvUseHint);
        walletCard.addView(footerRow);

        mainBody.addView(walletCard);

        // Balance Transaction History Card (No Add Money UI)
        sectionHistory = makeSurfaceCard();
        mainBody.addView(sectionHistory);
    }

    private void buildPremiumReferralStudioView(boolean bn) {
        // 1. Active Referrals Hero Card
        LinearLayout hero = new LinearLayout(this);
        hero.setOrientation(LinearLayout.HORIZONTAL);
        hero.setGravity(Gravity.CENTER_VERTICAL);
        hero.setPadding(dp(20), dp(20), dp(20), dp(20));
        GradientDrawable heroBg = new GradientDrawable(
                GradientDrawable.Orientation.TL_BR,
                new int[]{Color.parseColor("#0F172A"), Color.parseColor("#1E3A8A"), Color.parseColor("#1570EF")}
        );
        heroBg.setCornerRadius(dp(22));
        hero.setBackground(heroBg);

        LinearLayout leftCol = new LinearLayout(this);
        leftCol.setOrientation(LinearLayout.VERTICAL);
        leftCol.setLayoutParams(new LinearLayout.LayoutParams(
                0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f));

        TextView tvTag = new TextView(this);
        tvTag.setText("LEARNIX REFERRAL STUDIO");
        tvTag.setTextColor(Color.parseColor("#93C5FD"));
        tvTag.setTextSize(TypedValue.COMPLEX_UNIT_SP, 10.5f);
        tvTag.setTypeface(Typeface.DEFAULT_BOLD);
        tvTag.setLetterSpacing(0.1f);
        leftCol.addView(tvTag);

        TextView tvHeadline = new TextView(this);
        tvHeadline.setPadding(0, dp(6), dp(10), 0);
        tvHeadline.setText(bn ? "বন্ধুদের আমন্ত্রণ জানাও" : "Invite Your Study Circle");
        tvHeadline.setTextColor(Color.WHITE);
        tvHeadline.setTextSize(TypedValue.COMPLEX_UNIT_SP, 18f);
        tvHeadline.setTypeface(Typeface.DEFAULT_BOLD);
        leftCol.addView(tvHeadline);

        TextView tvSub = new TextView(this);
        tvSub.setPadding(0, dp(4), dp(10), 0);
        tvSub.setText(bn
                ? "আলাদা ডিভাইস ও নতুন অ্যাকাউন্ট থেকে যুক্ত হওয়া অ্যাক্টিভ রেফারসমূহ"
                : "Hardware-verified unique mobile invites");
        tvSub.setTextColor(Color.parseColor("#DBEAFE"));
        tvSub.setTextSize(TypedValue.COMPLEX_UNIT_SP, 11.5f);
        leftCol.addView(tvSub);
        hero.addView(leftCol);

        // Right Active Referrals Stat Box
        LinearLayout countBox = new LinearLayout(this);
        countBox.setOrientation(LinearLayout.VERTICAL);
        countBox.setGravity(Gravity.CENTER);
        countBox.setPadding(dp(16), dp(12), dp(16), dp(12));
        GradientDrawable cbBg = new GradientDrawable();
        cbBg.setColor(Color.parseColor("#24FFFFFF"));
        cbBg.setCornerRadius(dp(16));
        cbBg.setStroke(dp(1), Color.parseColor("#40FFFFFF"));
        countBox.setBackground(cbBg);

        tvActiveReferCount = new TextView(this);
        tvActiveReferCount.setText("0");
        tvActiveReferCount.setTextColor(Color.WHITE);
        tvActiveReferCount.setTextSize(TypedValue.COMPLEX_UNIT_SP, 26f);
        tvActiveReferCount.setTypeface(Typeface.DEFAULT_BOLD);
        countBox.addView(tvActiveReferCount);

        TextView tvCountLbl = new TextView(this);
        tvCountLbl.setText(bn ? "অ্যাক্টিভ রেফার" : "Active Refers");
        tvCountLbl.setTextColor(Color.parseColor("#DBEAFE"));
        tvCountLbl.setTextSize(TypedValue.COMPLEX_UNIT_SP, 10.5f);
        tvCountLbl.setTypeface(Typeface.DEFAULT_BOLD);
        countBox.addView(tvCountLbl);
        hero.addView(countBox);

        mainBody.addView(hero);

        // 2. Share Link & Social Buttons Card (Copy Link + WhatsApp + Facebook)
        LinearLayout shareCard = makeSurfaceCard();

        LinearLayout codeHeaderRow = new LinearLayout(this);
        codeHeaderRow.setOrientation(LinearLayout.HORIZONTAL);
        codeHeaderRow.setGravity(Gravity.CENTER_VERTICAL);

        TextView tvShareHeading = new TextView(this);
        tvShareHeading.setLayoutParams(new LinearLayout.LayoutParams(
                0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f));
        tvShareHeading.setText(bn ? "তোমার রেফার লিংক" : "Your Referral Link");
        tvShareHeading.setTextColor(ContextCompat.getColor(this, R.color.text_primary));
        tvShareHeading.setTextSize(TypedValue.COMPLEX_UNIT_SP, 15.5f);
        tvShareHeading.setTypeface(Typeface.DEFAULT_BOLD);
        codeHeaderRow.addView(tvShareHeading);

        tvMyReferCodeBadge = new TextView(this);
        tvMyReferCodeBadge.setText("CODE: ---");
        tvMyReferCodeBadge.setTextColor(Color.parseColor("#1570EF"));
        tvMyReferCodeBadge.setTextSize(TypedValue.COMPLEX_UNIT_SP, 11.5f);
        tvMyReferCodeBadge.setTypeface(Typeface.DEFAULT_BOLD);
        tvMyReferCodeBadge.setPadding(dp(10), dp(4), dp(10), dp(4));
        tvMyReferCodeBadge.setBackground(makeRoundedFill("#1A1570EF", 8));
        codeHeaderRow.addView(tvMyReferCodeBadge);
        shareCard.addView(codeHeaderRow);

        tvMyReferLink = new TextView(this);
        LinearLayout.LayoutParams lkLp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        lkLp.topMargin = dp(12);
        tvMyReferLink.setLayoutParams(lkLp);
        tvMyReferLink.setBackgroundResource(R.drawable.bg_input_field);
        tvMyReferLink.setPadding(dp(14), dp(12), dp(14), dp(12));
        tvMyReferLink.setText("https://learnix.krishnodiaraisaobayedhighschool.site");
        tvMyReferLink.setTextColor(ContextCompat.getColor(this, R.color.text_primary));
        tvMyReferLink.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12.5f);
        tvMyReferLink.setMaxLines(2);
        tvMyReferLink.setEllipsize(TextUtils.TruncateAt.MIDDLE);
        shareCard.addView(tvMyReferLink);

        // Full-width Copy Link button
        Button btnCopyLink = new Button(this);
        LinearLayout.LayoutParams clLp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, dp(45));
        clLp.topMargin = dp(12);
        btnCopyLink.setLayoutParams(clLp);
        btnCopyLink.setAllCaps(false);
        btnCopyLink.setText(bn ? "রেফার লিংক কপি করো" : "Copy Referral Link");
        btnCopyLink.setTextColor(Color.WHITE);
        btnCopyLink.setTypeface(Typeface.DEFAULT_BOLD);
        btnCopyLink.setBackground(makeRoundedFill("#1570EF", 12));
        btnCopyLink.setOnClickListener(v -> {
            String link = buildReferralInviteLink();
            copyToClipboard("Learnix Referral Link", link);
            Toast.makeText(this, bn ? "রেফার লিংক কপি হয়েছে!" : "Referral link copied!", Toast.LENGTH_SHORT).show();
        });
        shareCard.addView(btnCopyLink);

        // 2-Column WhatsApp & Facebook Share Row
        LinearLayout socialRow = new LinearLayout(this);
        socialRow.setOrientation(LinearLayout.HORIZONTAL);
        LinearLayout.LayoutParams srLp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        srLp.topMargin = dp(10);
        socialRow.setLayoutParams(srLp);

        Button btnWhatsApp = new Button(this);
        LinearLayout.LayoutParams waLp = new LinearLayout.LayoutParams(0, dp(44), 1f);
        waLp.setMarginEnd(dp(6));
        btnWhatsApp.setLayoutParams(waLp);
        btnWhatsApp.setAllCaps(false);
        btnWhatsApp.setText("WhatsApp");
        btnWhatsApp.setTextColor(Color.WHITE);
        btnWhatsApp.setTypeface(Typeface.DEFAULT_BOLD);
        btnWhatsApp.setBackground(makeRoundedFill("#16A34A", 12));
        btnWhatsApp.setOnClickListener(v -> shareOnWhatsApp());
        socialRow.addView(btnWhatsApp);

        Button btnFacebook = new Button(this);
        LinearLayout.LayoutParams fbLp = new LinearLayout.LayoutParams(0, dp(44), 1f);
        fbLp.setMarginStart(dp(6));
        btnFacebook.setLayoutParams(fbLp);
        btnFacebook.setAllCaps(false);
        btnFacebook.setText("Facebook");
        btnFacebook.setTextColor(Color.WHITE);
        btnFacebook.setTypeface(Typeface.DEFAULT_BOLD);
        btnFacebook.setBackground(makeRoundedFill("#1877F2", 12));
        btnFacebook.setOnClickListener(v -> shareOnFacebook());
        socialRow.addView(btnFacebook);

        shareCard.addView(socialRow);
        mainBody.addView(shareCard);

        // 3. Active Referrals List Card
        sectionActiveReferList = makeSurfaceCard();
        mainBody.addView(sectionActiveReferList);

        // 4. Claim Friend's Referral Code Card
        boxClaimRefer = makeSurfaceCard();
        TextView ch = new TextView(this);
        ch.setText(bn ? "বন্ধুর রেফার কোড ব্যবহার করো" : "Apply Friend's Referral Code");
        ch.setTextColor(ContextCompat.getColor(this, R.color.text_primary));
        ch.setTextSize(TypedValue.COMPLEX_UNIT_SP, 14.5f);
        ch.setTypeface(Typeface.DEFAULT_BOLD);
        boxClaimRefer.addView(ch);

        etFriendReferCode = makeInput(
                bn ? "রেফার কোড (যেমন: LX8K3M9Q)" : "Friend's Referral Code",
                InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_FLAG_CAP_CHARACTERS);
        boxClaimRefer.addView(etFriendReferCode);

        etClaimPhone = makeInput(
                bn ? "তোমার মোবাইল নম্বর (01XXXXXXXXX)" : "Your Phone Number (01XXXXXXXXX)",
                InputType.TYPE_CLASS_PHONE);
        if (!defaultPhone.isEmpty()) etClaimPhone.setText(defaultPhone);
        boxClaimRefer.addView(etClaimPhone);

        btnSubmitClaim = new Button(this);
        LinearLayout.LayoutParams subLp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, dp(46));
        subLp.topMargin = dp(12);
        btnSubmitClaim.setLayoutParams(subLp);
        btnSubmitClaim.setAllCaps(false);
        btnSubmitClaim.setText(bn ? "রেফার কোড যাচাই করো" : "Verify & Apply Code");
        btnSubmitClaim.setTextColor(Color.WHITE);
        btnSubmitClaim.setTypeface(Typeface.DEFAULT_BOLD);
        btnSubmitClaim.setBackground(makeRoundedFill("#1570EF", 12));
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
            tvCardBalanceValue.setText("৳" + walletData.balanceTk);
        }
        if (sectionHistory == null) return;
        sectionHistory.removeAllViews();

        TextView hTitle = new TextView(this);
        hTitle.setText(bn ? "ব্যালেন্স অ্যাক্টিভিটি" : "Balance Activity");
        hTitle.setTextColor(ContextCompat.getColor(this, R.color.text_primary));
        hTitle.setTextSize(TypedValue.COMPLEX_UNIT_SP, 15f);
        hTitle.setTypeface(Typeface.DEFAULT_BOLD);
        sectionHistory.addView(hTitle);

        if (walletData.transactions == null || walletData.transactions.isEmpty()) {
            TextView empty = new TextView(this);
            empty.setPadding(0, dp(12), 0, dp(6));
            empty.setText(bn ? "এখনো কোনো ব্যালেন্স লেনদেন হয়নি।" : "No balance transactions yet.");
            empty.setTextColor(ContextCompat.getColor(this, R.color.text_secondary));
            empty.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12.5f);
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
            noteTv.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13f);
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

    private void bindReferStudioSummary(boolean bn) {
        if (tvActiveReferCount != null) {
            tvActiveReferCount.setText(String.valueOf(Math.max(0, walletData.totalReferrals)));
        }
        String code = walletData.referralCode != null ? walletData.referralCode : "---";
        if (tvMyReferCodeBadge != null) {
            tvMyReferCodeBadge.setText("CODE: " + code);
        }
        if (tvMyReferLink != null) {
            tvMyReferLink.setText(buildReferralInviteLink());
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

        TextView listTitle = new TextView(this);
        listTitle.setText((bn ? "অ্যাক্টিভ রেফার তালিকা (" : "Active Referrals (")
                + Math.max(0, walletData.totalReferrals) + ")");
        listTitle.setTextColor(ContextCompat.getColor(this, R.color.text_primary));
        listTitle.setTextSize(TypedValue.COMPLEX_UNIT_SP, 15f);
        listTitle.setTypeface(Typeface.DEFAULT_BOLD);
        sectionActiveReferList.addView(listTitle);

        if (walletData.referrals == null || walletData.referrals.isEmpty()) {
            TextView empty = new TextView(this);
            empty.setPadding(0, dp(10), 0, dp(4));
            empty.setText(bn
                    ? "এখনো কোনো অ্যাক্টিভ রেফার নেই। উপরের WhatsApp বা Facebook বাটনে লিংক শেয়ার করো!"
                    : "No active referrals yet. Share your link on WhatsApp or Facebook above!");
            empty.setTextColor(ContextCompat.getColor(this, R.color.text_secondary));
            empty.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12.5f);
            sectionActiveReferList.addView(empty);
            return;
        }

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
            nameTv.setTypeface(Typeface.DEFAULT_BOLD);
            row.addView(nameTv);

            TextView badgeTv = new TextView(this);
            badgeTv.setText("Active");
            badgeTv.setTextColor(Color.parseColor("#059669"));
            badgeTv.setTextSize(TypedValue.COMPLEX_UNIT_SP, 11.5f);
            badgeTv.setTypeface(Typeface.DEFAULT_BOLD);
            badgeTv.setPadding(dp(10), dp(4), dp(10), dp(4));
            badgeTv.setBackground(makeRoundedFill("#1A10B981", 8));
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
