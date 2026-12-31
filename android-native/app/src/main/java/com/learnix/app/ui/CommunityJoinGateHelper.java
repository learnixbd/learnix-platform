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
 * Lightweight, preloaded 3-channel Learnix Community Join & Onboarding state helper.
 * - Prefetches `/app/community` upfront so the Community Join page opens in 0ms without network lag.
 * - Persists onboarding step drafts & `reached_community` milestone per user so an interruption,
 *   process recreation, or network hiccup NEVER resets the student back to the start of Onboarding.
 * - Force-opens the target native app (WhatsApp / Telegram) first and requires a full 5-second
 *   wait window before marking each channel as verified (✓).
 */
public final class CommunityJoinGateHelper {
    private static final String PREFS_NAME = "learnix_community_gate_v1";
    public static final long VERIFY_WAIT_MS = 5_000L;

    public static final String DEFAULT_WA_URL = "https://whatsapp.com/channel/0029VaLearnix";
    public static final String DEFAULT_TG_CHANNEL_URL = "https://t.me/LearnixOfficial";
    public static final String DEFAULT_TG_GROUP_URL = "https://t.me/Learnix_Community";

    private static final String KEY_CFG_ENABLED = "cfg_enabled";
    private static final String KEY_CFG_WA_URL = "cfg_wa_url";
    private static final String KEY_CFG_TG_CH_URL = "cfg_tg_ch_url";
    private static final String KEY_CFG_TG_GRP_URL = "cfg_tg_grp_url";

    private static final String[] WHATSAPP_PACKAGES = {
            "com.whatsapp",
            "com.whatsapp.w4b"
    };

    private static final String[] TELEGRAM_PACKAGES = {
            "org.telegram.messenger",
            "org.telegram.messenger.web",
            "org.thunderdog.challegram",
            "org.telegram.plus",
            "tw.nekomimi.nekogram",
            "uz.unnarsx.cherrygram"
    };

    private static volatile boolean prefetchInFlight = false;
    private static volatile long lastLaunchMs = 0L;

    private CommunityJoinGateHelper() {}

    public static void dismissIfShowing() {
        prefetchInFlight = false;
    }

    /**
     * Preloads community channel URLs in the background during Splash / Login so the Community page
     * renders instantaneously with zero network delay.
     */
    public static void prefetchConfigAsync(Context context) {
        if (context == null || prefetchInFlight) return;
        final Context appCtx = context.getApplicationContext();
        prefetchInFlight = true;
        ApiClient.get("/app/community", Models.CommunityConfigResponse.class,
                new ApiClient.Callback<Models.CommunityConfigResponse>() {
                    @Override
                    public void onSuccess(Models.CommunityConfigResponse data) {
                        prefetchInFlight = false;
                        if (data != null) {
                            cacheCommunityConfig(appCtx, data);
                        }
                    }

                    @Override
                    public void onError(String message, int statusCode) {
                        prefetchInFlight = false;
                    }
                });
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
        evaluatePendingTimers(activity, uid);
        if (isCompletedLocally(activity, uid) || areAllThreeOpened(activity, uid)) {
            markCompletedForUser(activity, user);
            return;
        }

        // Open immediately from preloaded local config without stalling on network latency,
        // while refreshing config silently in the background.
        prefetchConfigAsync(activity);
        Models.CommunityConfigResponse cachedCfg = getCachedCommunityConfig(activity);
        if (!cachedCfg.enabled) return;

        long now = System.currentTimeMillis();
        if (now - lastLaunchMs < 1200L) return;
        lastLaunchMs = now;
        launchCommunityOnlySheet(activity);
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

    public static void saveOnboardingDraft(Context context, String uid, String draftJson) {
        if (context == null || uid == null || uid.trim().isEmpty()) return;
        SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        prefs.edit().putString("draft_" + uid.trim(), draftJson != null ? draftJson : "").apply();
    }

    public static String getOnboardingDraft(Context context, String uid) {
        if (context == null || uid == null || uid.trim().isEmpty()) return "";
        SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        return prefs.getString("draft_" + uid.trim(), "");
    }

    public static void markReachedCommunityStage(Context context, String uid, boolean reached) {
        if (context == null || uid == null || uid.trim().isEmpty()) return;
        SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        prefs.edit().putBoolean("stage_comm_" + uid.trim(), reached).apply();
    }

    public static boolean hasReachedCommunityStage(Context context, String uid) {
        if (context == null || uid == null || uid.trim().isEmpty()) return false;
        SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        return prefs.getBoolean("stage_comm_" + uid.trim(), false);
    }

    public static void clearOnboardingDraft(Context context, String uid) {
        if (context == null || uid == null || uid.trim().isEmpty()) return;
        String clean = uid.trim();
        SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        prefs.edit()
                .remove("draft_" + clean)
                .remove("stage_comm_" + clean)
                .apply();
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

    public static void markChannelPending(Context context, String uid, String channelKey, long clickEpochMs) {
        if (context == null || uid == null || uid.trim().isEmpty() || channelKey == null) return;
        String clean = uid.trim();
        SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        prefs.edit().putLong(keyPending(clean, channelKey), clickEpochMs).apply();
    }

    public static long getRemainingWaitMs(Context context, String uid, String channelKey) {
        if (context == null || uid == null || uid.trim().isEmpty() || channelKey == null) return 0L;
        String clean = uid.trim();
        SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        long start = prefs.getLong(keyPending(clean, channelKey), 0L);
        if (start <= 0L) return 0L;
        long elapsed = System.currentTimeMillis() - start;
        if (elapsed >= VERIFY_WAIT_MS) {
            markChannelOpened(context, clean, channelKey);
            return 0L;
        }
        return Math.max(0L, VERIFY_WAIT_MS - elapsed);
    }

    public static void evaluatePendingTimers(Context context, String uid) {
        if (context == null || uid == null || uid.trim().isEmpty()) return;
        getRemainingWaitMs(context, uid, "wa");
        getRemainingWaitMs(context, uid, "tg_ch");
        getRemainingWaitMs(context, uid, "tg_grp");
    }

    public static void markChannelOpened(Context context, String uid, String channelKey) {
        if (context == null || uid == null || uid.trim().isEmpty() || channelKey == null) return;
        SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        String clean = uid.trim();
        SharedPreferences.Editor ed = prefs.edit().remove(keyPending(clean, channelKey));
        if ("wa".equalsIgnoreCase(channelKey)) {
            ed.putBoolean(keyWa(clean), true);
        } else if ("tg_ch".equalsIgnoreCase(channelKey)) {
            ed.putBoolean(keyTgCh(clean), true);
        } else if ("tg_grp".equalsIgnoreCase(channelKey)) {
            ed.putBoolean(keyTgGrp(clean), true);
        }
        ed.apply();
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
                .remove(keyPending(uid, "wa"))
                .remove(keyPending(uid, "tg_ch"))
                .remove(keyPending(uid, "tg_grp"))
                .remove("draft_" + uid)
                .remove("stage_comm_" + uid)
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

    /**
     * Force-launches the target native app (WhatsApp / Telegram) directly via explicit package & deep-link URI
     * before falling back to the system browser only if the native app is not installed on the device.
     */
    public static void openChannelLink(Activity activity, String url) {
        if (activity == null || url == null || url.trim().isEmpty()) return;
        String cleanUrl = url.trim();
        String lower = cleanUrl.toLowerCase();

        try {
            if (lower.contains("whatsapp.com") || lower.contains("wa.me")) {
                Uri httpsUri = Uri.parse(cleanUrl);
                for (String pkg : WHATSAPP_PACKAGES) {
                    if (tryStartTargetedIntent(activity, httpsUri, pkg)) {
                        return;
                    }
                }
            } else if (lower.contains("t.me") || lower.contains("telegram.")) {
                Uri tgDeepUri = buildTelegramNativeDeepUri(cleanUrl);
                Uri httpsUri = Uri.parse(cleanUrl);
                if (tgDeepUri != null) {
                    for (String pkg : TELEGRAM_PACKAGES) {
                        if (tryStartTargetedIntent(activity, tgDeepUri, pkg)) {
                            return;
                        }
                    }
                }
                for (String pkg : TELEGRAM_PACKAGES) {
                    if (tryStartTargetedIntent(activity, httpsUri, pkg)) {
                        return;
                    }
                }
                if (tgDeepUri != null && tryStartTargetedIntent(activity, tgDeepUri, null)) {
                    return;
                }
            }
        } catch (Exception ignored) {
        }
        BrowserLauncher.openInDefaultBrowser(activity, cleanUrl);
    }

    private static boolean tryStartTargetedIntent(Activity activity, Uri uri, String targetPkg) {
        try {
            Intent intent = new Intent(Intent.ACTION_VIEW, uri);
            intent.addCategory(Intent.CATEGORY_BROWSABLE);
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            if (targetPkg != null && !targetPkg.isEmpty()) {
                intent.setPackage(targetPkg);
            }
            activity.startActivity(intent);
            return true;
        } catch (Exception ignored) {
            return false;
        }
    }

    private static Uri buildTelegramNativeDeepUri(String httpsUrl) {
        try {
            Uri parsed = Uri.parse(httpsUrl);
            String path = parsed.getPath();
            if (path == null) return null;
            String cleanPath = path.replaceFirst("^/+", "").replaceFirst("/+$", "");
            if (cleanPath.isEmpty()) return null;

            if (cleanPath.startsWith("+")) {
                String invite = cleanPath.substring(1).trim();
                if (!invite.isEmpty()) {
                    return Uri.parse("tg://join?invite=" + Uri.encode(invite));
                }
            }
            if (cleanPath.toLowerCase().startsWith("joinchat/")) {
                String invite = cleanPath.substring("joinchat/".length()).trim();
                if (!invite.isEmpty()) {
                    return Uri.parse("tg://join?invite=" + Uri.encode(invite));
                }
            }
            String[] segs = cleanPath.split("/");
            if (segs.length >= 1 && !segs[0].isEmpty() && !"s".equalsIgnoreCase(segs[0])) {
                String domain = segs[0];
                if (segs.length >= 2 && segs[1].matches("^\\d+$")) {
                    return Uri.parse("tg://resolve?domain=" + Uri.encode(domain) + "&post=" + segs[1]);
                }
                return Uri.parse("tg://resolve?domain=" + Uri.encode(domain));
            }
            if (segs.length >= 2 && "s".equalsIgnoreCase(segs[0]) && !segs[1].isEmpty()) {
                return Uri.parse("tg://resolve?domain=" + Uri.encode(segs[1]));
            }
        } catch (Exception ignored) {
        }
        return null;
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

    private static String keyPending(String uid, String channelKey) {
        return "pend_" + channelKey.toLowerCase() + "_" + uid;
    }
}
