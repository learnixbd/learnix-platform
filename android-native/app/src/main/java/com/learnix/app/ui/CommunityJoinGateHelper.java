package com.learnix.app.ui;

import android.app.Activity;
import android.app.Dialog;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.ColorDrawable;
import android.graphics.drawable.GradientDrawable;
import android.net.Uri;
import android.os.Build;
import android.util.DisplayMetrics;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.KeyEvent;
import android.view.ViewGroup;
import android.view.Window;
import android.view.WindowManager;
import android.view.animation.DecelerateInterpolator;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.TextView;

import androidx.cardview.widget.CardView;

import com.learnix.app.R;
import com.learnix.app.core.ApiClient;
import com.learnix.app.core.BrowserLauncher;
import com.learnix.app.data.Models;

/**
 * Mandatory First-Login "Stay Connected with Us!" 3-channel community popup.
 * Shown once after first login & onboarding completion for non-ADMIN students.
 * Requires opening all 3 channels (WhatsApp Channel, Telegram Channel, Telegram Group)
 * before unlocking Learnix. Progress is persisted per user across app switches.
 */
public final class CommunityJoinGateHelper {
    private static final String PREFS_NAME = "learnix_community_gate_v1";
    private static final String DEFAULT_WA_URL = "https://whatsapp.com/channel/0029VaLearnix";
    private static final String DEFAULT_TG_CHANNEL_URL = "https://t.me/LearnixOfficial";
    private static final String DEFAULT_TG_GROUP_URL = "https://t.me/Learnix_Community";

    private static Dialog activeDialog;
    private static String activeUserId;
    private static boolean fetchingConfig = false;

    private static TextView btnWaView;
    private static TextView btnTgChView;
    private static TextView btnTgGrpView;
    private static TextView tvFooterHint;

    private CommunityJoinGateHelper() {}

    public static void dismissIfShowing() {
        if (activeDialog != null) {
            try {
                if (activeDialog.isShowing()) {
                    activeDialog.dismiss();
                }
            } catch (Exception ignored) {
            }
            activeDialog = null;
        }
        btnWaView = null;
        btnTgChView = null;
        btnTgGrpView = null;
        tvFooterHint = null;
        fetchingConfig = false;
    }

    public static void maybeShow(Activity activity) {
        if (activity == null || activity.isFinishing() || activity.isDestroyed()) return;
        Models.User user = ApiClient.getCachedUser();
        if (user == null || user.id == null || user.id.trim().isEmpty()) return;
        if ("ADMIN".equalsIgnoreCase(user.role)) return;
        if (user.needsOnboarding()) return;
        if (Boolean.TRUE.equals(user.communityJoined)) {
            dismissIfShowing();
            return;
        }

        SharedPreferences prefs = activity.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        String uid = user.id.trim();
        if (prefs.getBoolean(keyDone(uid), false)) {
            markJoinedLocallyAndSync(activity, prefs, user);
            dismissIfShowing();
            return;
        }

        // If all 3 were opened and user just returned to the app, finalize automatically
        if (areAllThreeOpened(prefs, uid)) {
            markJoinedLocallyAndSync(activity, prefs, user);
            dismissIfShowing();
            return;
        }

        // If already showing for the same user, refresh button checkmarks on resume
        if (activeDialog != null && activeDialog.isShowing() && uid.equals(activeUserId)) {
            refreshDialogState(activity, prefs, user);
            return;
        }

        if (fetchingConfig) return;
        fetchingConfig = true;

        ApiClient.get("/app/community", Models.CommunityConfigResponse.class, new ApiClient.Callback<Models.CommunityConfigResponse>() {
            @Override
            public void onSuccess(Models.CommunityConfigResponse data) {
                fetchingConfig = false;
                if (activity.isFinishing() || activity.isDestroyed()) return;
                if (data != null && !data.enabled) {
                    dismissIfShowing();
                    return;
                }
                Models.CommunityConfigResponse cfg = data != null ? data : defaultConfig();
                showDialog(activity, prefs, user, cfg);
            }

            @Override
            public void onError(String message, int statusCode) {
                fetchingConfig = false;
                if (activity.isFinishing() || activity.isDestroyed()) return;
                showDialog(activity, prefs, user, defaultConfig());
            }
        });
    }

    private static Models.CommunityConfigResponse defaultConfig() {
        Models.CommunityConfigResponse c = new Models.CommunityConfigResponse();
        c.enabled = true;
        c.whatsappChannelUrl = DEFAULT_WA_URL;
        c.telegramChannelUrl = DEFAULT_TG_CHANNEL_URL;
        c.telegramGroupUrl = DEFAULT_TG_GROUP_URL;
        return c;
    }

    private static void showDialog(
            Activity activity,
            SharedPreferences prefs,
            Models.User user,
            Models.CommunityConfigResponse cfg
    ) {
        dismissIfShowing();
        String uid = user.id.trim();
        activeUserId = uid;

        final String waUrl = nonEmptyOr(cfg.whatsappChannelUrl, DEFAULT_WA_URL);
        final String tgChUrl = nonEmptyOr(cfg.telegramChannelUrl, DEFAULT_TG_CHANNEL_URL);
        final String tgGrpUrl = nonEmptyOr(cfg.telegramGroupUrl, DEFAULT_TG_GROUP_URL);

        // Outer wrapper
        LinearLayout outerWrap = new LinearLayout(activity);
        outerWrap.setOrientation(LinearLayout.VERTICAL);
        int padOuter = dp(activity, 12);
        outerWrap.setPadding(padOuter, padOuter, padOuter, padOuter);

        // Rounded card container (#16171A)
        CardView card = new CardView(activity);
        card.setRadius(dp(activity, 18));
        card.setCardElevation(dp(activity, 18));
        card.setCardBackgroundColor(Color.parseColor("#16171A"));
        card.setPreventCornerOverlap(false);
        card.setUseCompatPadding(false);

        LinearLayout cardCol = new LinearLayout(activity);
        cardCol.setOrientation(LinearLayout.VERTICAL);
        GradientDrawable cardBorder = new GradientDrawable();
        cardBorder.setColor(Color.parseColor("#16171A"));
        cardBorder.setCornerRadius(dp(activity, 18));
        cardBorder.setStroke(dp(activity, 1), Color.parseColor("#1FFFFFFF"));
        cardCol.setBackground(cardBorder);
        cardCol.setClipToOutline(true);

        // 1. Top pure black (#000000) brand hero block with Learnix Logo + white learnix wordmark
        LinearLayout heroBlack = new LinearLayout(activity);
        heroBlack.setOrientation(LinearLayout.HORIZONTAL);
        heroBlack.setGravity(Gravity.CENTER);
        heroBlack.setBackgroundColor(Color.BLACK);
        LinearLayout.LayoutParams heroLp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                dp(activity, 146)
        );
        heroBlack.setLayoutParams(heroLp);

        CardView logoCard = new CardView(activity);
        logoCard.setRadius(dp(activity, 14));
        logoCard.setCardElevation(0f);
        logoCard.setCardBackgroundColor(Color.TRANSPARENT);
        LinearLayout.LayoutParams logoCardLp = new LinearLayout.LayoutParams(dp(activity, 46), dp(activity, 46));
        logoCard.setLayoutParams(logoCardLp);

        ImageView ivLogo = new ImageView(activity);
        ivLogo.setImageResource(R.drawable.ic_learnix_logo);
        ivLogo.setScaleType(ImageView.ScaleType.CENTER_CROP);
        logoCard.addView(ivLogo, new ViewGroup.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT
        ));

        ImageView ivWordmark = new ImageView(activity);
        ivWordmark.setImageResource(R.drawable.ic_learnix_wordmark);
        ivWordmark.setColorFilter(Color.WHITE);
        ivWordmark.setAdjustViewBounds(true);
        ivWordmark.setScaleType(ImageView.ScaleType.FIT_START);
        LinearLayout.LayoutParams wmLp = new LinearLayout.LayoutParams(dp(activity, 132), dp(activity, 32));
        wmLp.setMarginStart(dp(activity, 12));
        ivWordmark.setLayoutParams(wmLp);

        heroBlack.addView(logoCard);
        heroBlack.addView(ivWordmark);
        cardCol.addView(heroBlack);

        // Thin divider under black hero
        android.view.View divider = new android.view.View(activity);
        divider.setBackgroundColor(Color.parseColor("#14FFFFFF"));
        cardCol.addView(divider, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, dp(activity, 1)));

        // 2. Body container
        LinearLayout body = new LinearLayout(activity);
        body.setOrientation(LinearLayout.VERTICAL);
        body.setPadding(dp(activity, 22), dp(activity, 20), dp(activity, 22), dp(activity, 18));

        TextView tvTitle = new TextView(activity);
        tvTitle.setText("Stay Connected with Us!");
        tvTitle.setTextColor(Color.WHITE);
        tvTitle.setTextSize(TypedValue.COMPLEX_UNIT_SP, 21f);
        tvTitle.setTypeface(Typeface.DEFAULT_BOLD);
        body.addView(tvTitle);

        TextView tvSub = new TextView(activity);
        tvSub.setText("Join our WhatsApp Channel, Telegram Channel and Telegram Group");
        tvSub.setTextColor(Color.parseColor("#A1A1AA"));
        tvSub.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13.5f);
        tvSub.setLineSpacing(dp(activity, 2), 1.0f);
        LinearLayout.LayoutParams subLp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.WRAP_CONTENT
        );
        subLp.topMargin = dp(activity, 8);
        subLp.bottomMargin = dp(activity, 18);
        body.addView(tvSub, subLp);

        // 3 stacked full-width buttons
        btnWaView = createActionButton(activity, "Join WhatsApp Channel", "#F4F4F5", true);
        btnTgChView = createActionButton(activity, "Join Telegram Channel", "#F4F4F5", false);
        btnTgGrpView = createActionButton(activity, "Join Telegram Group", "#D4D4D8", false);

        btnWaView.setOnClickListener(v -> {
            prefs.edit().putBoolean(keyWa(uid), true).apply();
            refreshDialogState(activity, prefs, user);
            openChannelLink(activity, waUrl);
        });

        btnTgChView.setOnClickListener(v -> {
            prefs.edit().putBoolean(keyTgCh(uid), true).apply();
            refreshDialogState(activity, prefs, user);
            openChannelLink(activity, tgChUrl);
        });

        btnTgGrpView.setOnClickListener(v -> {
            prefs.edit().putBoolean(keyTgGrp(uid), true).apply();
            refreshDialogState(activity, prefs, user);
            openChannelLink(activity, tgGrpUrl);
        });

        LinearLayout.LayoutParams btnLp1 = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                dp(activity, 46)
        );
        LinearLayout.LayoutParams btnLp2 = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                dp(activity, 46)
        );
        btnLp2.topMargin = dp(activity, 10);
        LinearLayout.LayoutParams btnLp3 = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                dp(activity, 46)
        );
        btnLp3.topMargin = dp(activity, 10);

        body.addView(btnWaView, btnLp1);
        body.addView(btnTgChView, btnLp2);
        body.addView(btnTgGrpView, btnLp3);

        // Footer hint / unlock action
        tvFooterHint = new TextView(activity);
        tvFooterHint.setGravity(Gravity.CENTER);
        tvFooterHint.setText("Open all 3 to continue.");
        tvFooterHint.setTextColor(Color.parseColor("#A1A1AA"));
        tvFooterHint.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12.5f);
        LinearLayout.LayoutParams footerLp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.WRAP_CONTENT
        );
        footerLp.topMargin = dp(activity, 14);
        body.addView(tvFooterHint, footerLp);

        cardCol.addView(body);
        card.addView(cardCol);
        outerWrap.addView(card);

        refreshDialogState(activity, prefs, user);

        Dialog dialog = new Dialog(activity);
        dialog.requestWindowFeature(Window.FEATURE_NO_TITLE);
        dialog.setContentView(outerWrap);
        dialog.setCancelable(false);
        dialog.setCanceledOnTouchOutside(false);
        dialog.setOnKeyListener((d, keyCode, event) ->
                keyCode == KeyEvent.KEYCODE_BACK
                        || keyCode == KeyEvent.KEYCODE_SEARCH
                        || keyCode == KeyEvent.KEYCODE_ESCAPE
        );

        Window window = dialog.getWindow();
        if (window != null) {
            window.setBackgroundDrawable(new ColorDrawable(Color.TRANSPARENT));
            window.setDimAmount(0.78f);
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                try {
                    window.addFlags(WindowManager.LayoutParams.FLAG_BLUR_BEHIND);
                    window.getAttributes().setBlurBehindRadius(22);
                } catch (Exception ignored) {
                }
            }
            DisplayMetrics dm = activity.getResources().getDisplayMetrics();
            int maxPx = dp(activity, 415);
            int targetWidth = Math.min((int) (dm.widthPixels * 0.94f), maxPx);
            WindowManager.LayoutParams lp = window.getAttributes();
            lp.width = targetWidth;
            lp.height = WindowManager.LayoutParams.WRAP_CONTENT;
            lp.gravity = Gravity.CENTER;
            window.setAttributes(lp);
        }

        card.setAlpha(0f);
        card.setScaleX(0.92f);
        card.setScaleY(0.92f);
        card.animate()
                .alpha(1f)
                .scaleX(1f)
                .scaleY(1f)
                .setDuration(230)
                .setInterpolator(new DecelerateInterpolator())
                .start();

        activeDialog = dialog;
        dialog.show();
    }

    private static TextView createActionButton(
            Context context,
            String label,
            String hexBg,
            boolean cyanFocusRing
    ) {
        TextView tv = new TextView(context);
        tv.setText(label);
        tv.setGravity(Gravity.CENTER);
        tv.setTextColor(Color.parseColor("#111113"));
        tv.setTextSize(TypedValue.COMPLEX_UNIT_SP, 14f);
        tv.setTypeface(Typeface.DEFAULT_BOLD);
        tv.setClickable(true);
        tv.setFocusable(true);
        styleButton(context, tv, hexBg, cyanFocusRing, false);
        return tv;
    }

    private static void styleButton(
            Context context,
            TextView tv,
            String defaultHexBg,
            boolean cyanOutline,
            boolean isOpened
    ) {
        GradientDrawable bg = new GradientDrawable();
        bg.setCornerRadius(dp(context, 9));
        if (isOpened) {
            bg.setColor(Color.parseColor("#DCFCE7"));
            bg.setStroke(dp(context, 1), Color.parseColor("#34D399"));
            tv.setTextColor(Color.parseColor("#065F46"));
        } else {
            bg.setColor(Color.parseColor(defaultHexBg));
            if (cyanOutline) {
                bg.setStroke(dp(context, 2), Color.parseColor("#22D3EE"));
            }
            tv.setTextColor(Color.parseColor("#111113"));
        }
        tv.setBackground(bg);
    }

    private static void refreshDialogState(Activity activity, SharedPreferences prefs, Models.User user) {
        if (user == null || user.id == null) return;
        String uid = user.id.trim();
        boolean wa = prefs.getBoolean(keyWa(uid), false);
        boolean tgCh = prefs.getBoolean(keyTgCh(uid), false);
        boolean tgGrp = prefs.getBoolean(keyTgGrp(uid), false);

        if (btnWaView != null) {
            btnWaView.setText(wa ? "✓  Join WhatsApp Channel" : "Join WhatsApp Channel");
            styleButton(activity, btnWaView, "#F4F4F5", !wa, wa);
        }
        if (btnTgChView != null) {
            btnTgChView.setText(tgCh ? "✓  Join Telegram Channel" : "Join Telegram Channel");
            styleButton(activity, btnTgChView, "#F4F4F5", false, tgCh);
        }
        if (btnTgGrpView != null) {
            btnTgGrpView.setText(tgGrp ? "✓  Join Telegram Group" : "Join Telegram Group");
            styleButton(activity, btnTgGrpView, "#D4D4D8", false, tgGrp);
        }

        int count = (wa ? 1 : 0) + (tgCh ? 1 : 0) + (tgGrp ? 1 : 0);
        if (tvFooterHint != null) {
            if (count >= 3) {
                GradientDrawable unlockBg = new GradientDrawable();
                unlockBg.setColor(Color.parseColor("#10B981"));
                unlockBg.setCornerRadius(dp(activity, 9));
                tvFooterHint.setBackground(unlockBg);
                tvFooterHint.setPadding(dp(activity, 14), dp(activity, 11), dp(activity, 14), dp(activity, 11));
                tvFooterHint.setText("Continue to Learnix");
                tvFooterHint.setTextColor(Color.WHITE);
                tvFooterHint.setTypeface(Typeface.DEFAULT_BOLD);
                tvFooterHint.setOnClickListener(v -> {
                    markJoinedLocallyAndSync(activity, prefs, user);
                    dismissIfShowing();
                });
            } else {
                tvFooterHint.setBackground(null);
                tvFooterHint.setPadding(0, dp(activity, 2), 0, dp(activity, 2));
                tvFooterHint.setText(count == 0
                        ? "Open all 3 to continue."
                        : "Open all 3 to continue. (" + count + "/3 opened)");
                tvFooterHint.setTextColor(Color.parseColor("#A1A1AA"));
                tvFooterHint.setTypeface(Typeface.DEFAULT);
                tvFooterHint.setOnClickListener(null);
            }
        }
    }

    private static void markJoinedLocallyAndSync(Activity activity, SharedPreferences prefs, Models.User user) {
        String uid = user.id.trim();
        prefs.edit()
                .putBoolean(keyDone(uid), true)
                .remove(keyWa(uid))
                .remove(keyTgCh(uid))
                .remove(keyTgGrp(uid))
                .apply();
        user.communityJoined = true;
        ApiClient.saveSession(user, null, null);
        ApiClient.post("/student/community-joined", null, Models.CommunityJoinedResponse.class,
                new ApiClient.Callback<Models.CommunityJoinedResponse>() {
                    @Override
                    public void onSuccess(Models.CommunityJoinedResponse data) {
                    }

                    @Override
                    public void onError(String message, int statusCode) {
                    }
                });
    }

    private static void openChannelLink(Activity activity, String url) {
        if (activity == null || url == null || url.trim().isEmpty()) return;
        String cleanUrl = url.trim();
        try {
            Intent appIntent = new Intent(Intent.ACTION_VIEW, Uri.parse(cleanUrl));
            appIntent.addCategory(Intent.CATEGORY_BROWSABLE);
            appIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            String lower = cleanUrl.toLowerCase();
            if (lower.contains("whatsapp.com") || lower.contains("wa.me")) {
                Intent waIntent = new Intent(appIntent);
                waIntent.setPackage("com.whatsapp");
                try {
                    activity.startActivity(waIntent);
                    return;
                } catch (Exception ignored) {
                }
            } else if (lower.contains("t.me") || lower.contains("telegram.")) {
                String[] tgPackages = {"org.telegram.messenger", "org.telegram.messenger.web", "org.thunderdog.challegram"};
                for (String pkg : tgPackages) {
                    Intent tgIntent = new Intent(appIntent);
                    tgIntent.setPackage(pkg);
                    try {
                        activity.startActivity(tgIntent);
                        return;
                    } catch (Exception ignored) {
                    }
                }
            }
        } catch (Exception ignored) {
        }
        BrowserLauncher.openInDefaultBrowser(activity, cleanUrl);
    }

    private static boolean areAllThreeOpened(SharedPreferences prefs, String uid) {
        return prefs.getBoolean(keyWa(uid), false)
                && prefs.getBoolean(keyTgCh(uid), false)
                && prefs.getBoolean(keyTgGrp(uid), false);
    }

    private static String nonEmptyOr(String val, String fallback) {
        return (val != null && !val.trim().isEmpty()) ? val.trim() : fallback;
    }

    private static String keyDone(String uid) {
        return "done_" + uid;
    }

    private static String keyWa(String uid) {
        return "wa_" + uid;
    }

    private static String keyTgCh(String uid) {
        return "tg_ch_" + uid;
    }

    private static String keyTgGrp(String uid) {
        return "tg_grp_" + uid;
    }

    private static int dp(Context context, int dp) {
        return Math.round(dp * context.getResources().getDisplayMetrics().density);
    }
}
