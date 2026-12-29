package com.learnix.app.ui;

import android.app.Activity;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.net.Uri;

import com.learnix.app.core.ApiClient;
import com.learnix.app.core.BrowserLauncher;
import com.learnix.app.data.Models;
import com.learnix.app.ui.auth.OnboardingActivity;

/**
 * First-login 3-channel Learnix Community Join gate helper.
 * Persists per-user WhatsApp Channel, Telegram Channel, and Telegram Group completion state,
 * syncs `/student/community-joined` with the backend, and routes already-onboarded students
 * who still need to join the community into the unified royal-purple `#pop` bottom sheet
 * inside {@link OnboardingActivity}.
 */
public final class CommunityJoinGateHelper {
    private static final String PREFS_NAME = "learnix_community_gate_v1";
    public static final String DEFAULT_WA_URL = "https://whatsapp.com/channel/0029VaLearnix";
    public static final String DEFAULT_TG_CHANNEL_URL = "https://t.me/LearnixOfficial";
    public static final String DEFAULT_TG_GROUP_URL = "https://t.me/Learnix_Community";

    private static final String KEY_CFG_ENABLED = "cfg_enabled";
    private static final String KEY_CFG_WA_URL = "cfg_wa_url";
    private static final String KEY_CFG_TG_CH_URL = "cfg_tg_ch_url";
    private static final String KEY_CFG_TG_GRP_URL = "cfg_tg_grp_url";

    private static boolean fetchingConfig = false;

    private CommunityJoinGateHelper() {}

    public static void dismissIfShowing() {
        fetchingConfig = false;
    }

    public static void maybeShow(Activity activity) {
        if (activity == null || activity.isFinishing() || activity.isDestroyed()) return;
        if (activity instanceof OnboardingActivity) return;

        Models.User user = ApiClient.getCachedUser();
        if (user == null || user.id == null || user.id.trim().isEmpty()) return;
        if ("ADMIN".equalsIgnoreCase(user.role)) return;
        if (user.needsOnboarding()) return;
        if (Boolean.TRUE.equals(user.communityJoined)) return;

        String uid = user.id.trim();
        if (isCompletedLocally(activity, uid) || areAllThreeOpened(activity, uid)) {
            markCompletedForUser(activity, user);
            return;
        }

        if (fetchingConfig) return;
        fetchingConfig = true;

        ApiClient.get("/app/community", Models.CommunityConfigResponse.class, new ApiClient.Callback<Models.CommunityConfigResponse>() {
            @Override
            public void onSuccess(Models.CommunityConfigResponse data) {
                fetchingConfig = false;
                if (activity.isFinishing() || activity.isDestroyed()) return;
                if (data != null) {
                    cacheCommunityConfig(activity, data);
                    if (!data.enabled) {
                        return;
                    }
                }
                launchCommunityOnlySheet(activity);
            }

            @Override
            public void onError(String message, int statusCode) {
                fetchingConfig = false;
                if (activity.isFinishing() || activity.isDestroyed()) return;
                Models.CommunityConfigResponse cachedCfg = getCachedCommunityConfig(activity);
                if (!cachedCfg.enabled) return;
                launchCommunityOnlySheet(activity);
            }
        });
    }

    private static void launchCommunityOnlySheet(Activity activity) {
        Intent intent = new Intent(activity, OnboardingActivity.class);
        intent.putExtra(OnboardingActivity.EXTRA_COMMUNITY_ONLY, true);
        activity.startActivity(intent);
        activity.overridePendingTransition(android.R.anim.fade_in, android.R.anim.fade_out);
    }

    public static void cacheCommunityConfig(Context context, Models.CommunityConfigResponse cfg) {
        if (context == null || cfg == null) return;
        SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        prefs.edit()
                .putBoolean(KEY_CFG_ENABLED, cfg.enabled)
                .putString(KEY_CFG_WA_URL, nonEmptyOr(cfg.whatsappChannelUrl, DEFAULT_WA_URL))
                .putString(KEY_CFG_TG_CH_URL, nonEmptyOr(cfg.telegramChannelUrl, DEFAULT_TG_CHANNEL_URL))
                .putString(KEY_CFG_TG_GRP_URL, nonEmptyOr(cfg.telegramGroupUrl, DEFAULT_TG_GROUP_URL))
                .apply();
    }

    public static Models.CommunityConfigResponse getCachedCommunityConfig(Context context) {
        Models.CommunityConfigResponse c = new Models.CommunityConfigResponse();
        if (context == null) {
            c.enabled = true;
            c.whatsappChannelUrl = DEFAULT_WA_URL;
            c.telegramChannelUrl = DEFAULT_TG_CHANNEL_URL;
            c.telegramGroupUrl = DEFAULT_TG_GROUP_URL;
            return c;
        }
        SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        c.enabled = prefs.getBoolean(KEY_CFG_ENABLED, true);
        c.whatsappChannelUrl = nonEmptyOr(prefs.getString(KEY_CFG_WA_URL, null), DEFAULT_WA_URL);
        c.telegramChannelUrl = nonEmptyOr(prefs.getString(KEY_CFG_TG_CH_URL, null), DEFAULT_TG_CHANNEL_URL);
        c.telegramGroupUrl = nonEmptyOr(prefs.getString(KEY_CFG_TG_GRP_URL, null), DEFAULT_TG_GROUP_URL);
        return c;
    }

    public static boolean isCompletedLocally(Context context, String uid) {
        if (context == null || uid == null || uid.trim().isEmpty()) return false;
        SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        return prefs.getBoolean(keyDone(uid.trim()), false);
    }

    public static boolean isWaOpened(Context context, String uid) {
        if (context == null || uid == null || uid.trim().isEmpty()) return false;
        SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        return prefs.getBoolean(keyWa(uid.trim()), false);
    }

    public static boolean isTgChOpened(Context context, String uid) {
        if (context == null || uid == null || uid.trim().isEmpty()) return false;
        SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        return prefs.getBoolean(keyTgCh(uid.trim()), false);
    }

    public static boolean isTgGrpOpened(Context context, String uid) {
        if (context == null || uid == null || uid.trim().isEmpty()) return false;
        SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        return prefs.getBoolean(keyTgGrp(uid.trim()), false);
    }

    public static boolean areAllThreeOpened(Context context, String uid) {
        if (context == null || uid == null || uid.trim().isEmpty()) return false;
        String clean = uid.trim();
        return isWaOpened(context, clean) && isTgChOpened(context, clean) && isTgGrpOpened(context, clean);
    }

    public static void markChannelOpened(Context context, String uid, String channelKey) {
        if (context == null || uid == null || uid.trim().isEmpty() || channelKey == null) return;
        SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        String clean = uid.trim();
        if ("wa".equalsIgnoreCase(channelKey)) {
            prefs.edit().putBoolean(keyWa(clean), true).apply();
        } else if ("tg_ch".equalsIgnoreCase(channelKey)) {
            prefs.edit().putBoolean(keyTgCh(clean), true).apply();
        } else if ("tg_grp".equalsIgnoreCase(channelKey)) {
            prefs.edit().putBoolean(keyTgGrp(clean), true).apply();
        }
    }

    public static void markCompletedForUser(Context context, Models.User user) {
        if (context == null || user == null || user.id == null || user.id.trim().isEmpty()) return;
        String uid = user.id.trim();
        SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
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

    public static void openChannelLink(Activity activity, String url) {
        if (activity == null || url == null || url.trim().isEmpty()) return;
        String cleanUrl = url.trim();
        try {
            Intent appIntent = new Intent(Intent.ACTION_VIEW, Uri.parse(cleanUrl));
            appIntent.addCategory(Intent.CATEGORY_BROWSABLE);
            appIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            String lower = cleanUrl.toLowerCase();
            if (lower.contains("whatsapp.com") || lower.contains("wa.me")) {
                String[] waPackages = {"com.whatsapp", "com.whatsapp.w4b"};
                for (String pkg : waPackages) {
                    Intent waIntent = new Intent(appIntent);
                    waIntent.setPackage(pkg);
                    try {
                        activity.startActivity(waIntent);
                        return;
                    } catch (Exception ignored) {
                    }
                }
            } else if (lower.contains("t.me") || lower.contains("telegram.")) {
                String[] tgPackages = {
                        "org.telegram.messenger",
                        "org.telegram.messenger.web",
                        "org.thunderdog.challegram"
                };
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
}
