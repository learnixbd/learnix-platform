package com.learnix.app.core;

import android.app.Activity;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;

import androidx.annotation.NonNull;

import com.google.gson.Gson;
import com.google.gson.JsonArray;
import com.google.gson.JsonElement;
import com.google.gson.JsonObject;
import com.google.gson.JsonParser;
import com.learnix.app.BuildConfig;
import com.learnix.app.LearnixNativeCore;
import com.learnix.app.data.Models;
import com.learnix.app.ui.auth.AuthActivity;

import java.io.IOException;
import java.net.InetAddress;
import java.net.UnknownHostException;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;

import okhttp3.Cookie;
import okhttp3.CookieJar;
import okhttp3.Dns;
import okhttp3.HttpUrl;
import okhttp3.MediaType;
import okhttp3.OkHttpClient;
import okhttp3.Request;
import okhttp3.RequestBody;
import okhttp3.Response;

/**
 * Production API client for Learnix Native Android.
 * - Reads obfuscated API base URL from liblearnix_core.so
 * - Persists HttpOnly session cookies (__lx_at, __lx_rt, __lx_bsa)
 * - Signs every request with ECDSA P-256 DPoP headers + native liblearnix_core.so HMAC proof
 * - Intercepts HTTP 426 APP_UPDATE_REQUIRED to trigger unclosable ForceUpdateManager dialog
 */
public final class ApiClient {
    public static final MediaType JSON = MediaType.get("application/json; charset=utf-8");
    private static final String PREFS_NAME = "learnix_native_session_v2";
    private static final String KEY_COOKIES = "cookies_json";
    private static final String KEY_USER_JSON = "user_json";
    private static final String KEY_ACCESS_TOKEN = "access_token";
    private static final String KEY_REFRESH_TOKEN = "refresh_token";
    private static final Object REFRESH_LOCK = new Object();
    private static volatile long serverClockOffsetMs = 0L;
    private static volatile long lastRefreshSuccessMs = 0L;

    private static final Gson GSON = new Gson();
    private static final ExecutorService IO_EXECUTOR = Executors.newFixedThreadPool(4);
    private static final Handler MAIN_HANDLER = new Handler(Looper.getMainLooper());

    private static Context appContext;
    private static SharedPreferences prefs;
    private static OkHttpClient client;
    private static PersistentCookieJar cookieJar;
    private static volatile String apiBaseUrl;
    private static final String[] FALLBACK_API_BASES = new String[]{
            "https://learnix.krishnodiaraisaobayedhighschool.site/api",
            "https://learnix-platform.onrender.com/api"
    };
    private static final Map<String, CachedDnsEntry> DOH_CACHE = new ConcurrentHashMap<>();
    private static OkHttpClient dohBootstrapClient;

    private static final class CachedDnsEntry {
        final List<InetAddress> addresses;
        final long expiresAtMs;

        CachedDnsEntry(List<InetAddress> addresses, long expiresAtMs) {
            this.addresses = addresses;
            this.expiresAtMs = expiresAtMs;
        }
    }

    private ApiClient() {}

    public static synchronized void init(Context context) {
        if (client != null) return;
        appContext = context.getApplicationContext();
        prefs = appContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        apiBaseUrl = LearnixNativeCore.getApiBaseUrl();
        if (apiBaseUrl == null || apiBaseUrl.isEmpty()) {
            apiBaseUrl = "https://learnix-platform.onrender.com/api";
        }
        if (apiBaseUrl.endsWith("/")) {
            apiBaseUrl = apiBaseUrl.substring(0, apiBaseUrl.length() - 1);
        }

        cookieJar = new PersistentCookieJar(prefs);
        String userAgent = "LearnixAndroid/" + BuildConfig.VERSION_NAME
                + " (Linux; Android " + Build.VERSION.RELEASE + "; " + Build.MODEL + ")";

        dohBootstrapClient = new OkHttpClient.Builder()
                .connectTimeout(5, TimeUnit.SECONDS)
                .readTimeout(5, TimeUnit.SECONDS)
                .dns(hostname -> {
                    if ("dns.google".equalsIgnoreCase(hostname)) {
                        return Arrays.asList(
                                InetAddress.getByAddress("dns.google", new byte[]{8, 8, 4, 4}),
                                InetAddress.getByAddress("dns.google", new byte[]{8, 8, 8, 8})
                        );
                    }
                    return Dns.SYSTEM.lookup(hostname);
                })
                .build();

        Dns resilientDns = hostname -> {
            long now = System.currentTimeMillis();
            CachedDnsEntry cached = DOH_CACHE.get(hostname);
            try {
                List<InetAddress> sys = sortPreferredEdgeAddresses(Dns.SYSTEM.lookup(hostname));
                if (sys != null && !sys.isEmpty()) {
                    DOH_CACHE.put(hostname, new CachedDnsEntry(sys, now + 300_000L));
                    return sys;
                }
            } catch (UnknownHostException sysErr) {
                if (cached != null && cached.expiresAtMs > now && !cached.addresses.isEmpty()) {
                    return cached.addresses;
                }
                List<InetAddress> doh = sortPreferredEdgeAddresses(resolveViaGoogleDoh(hostname));
                if (!doh.isEmpty()) {
                    DOH_CACHE.put(hostname, new CachedDnsEntry(doh, now + 300_000L));
                    return doh;
                }
                throw sysErr;
            }
            List<InetAddress> doh = sortPreferredEdgeAddresses(resolveViaGoogleDoh(hostname));
            if (!doh.isEmpty()) {
                DOH_CACHE.put(hostname, new CachedDnsEntry(doh, now + 300_000L));
                return doh;
            }
            throw new UnknownHostException("Unable to resolve " + hostname);
        };

        client = new OkHttpClient.Builder()
                .dns(resilientDns)
                .cookieJar(cookieJar)
                .retryOnConnectionFailure(true)
                .connectTimeout(8, TimeUnit.SECONDS)
                .readTimeout(35, TimeUnit.SECONDS)
                .writeTimeout(35, TimeUnit.SECONDS)
                .addInterceptor(chain -> {
                    Request original = chain.request();
                    Request.Builder builder = original.newBuilder()
                            .header("User-Agent", userAgent)
                            .header("X-Learnix-Client", "android-native")
                            .header("X-Learnix-App-Version", String.valueOf(BuildConfig.VERSION_CODE));

                    String token = getAccessToken();
                    if (token != null && !token.isEmpty() && original.header("Authorization") == null) {
                        builder.header("Authorization", "Bearer " + token);
                    }

                    // Attach DPoP & v2 native kernel-attested proof headers for API calls (clock-synced)
                    String path = original.url().encodedPath();
                    String ts = String.valueOf(System.currentTimeMillis() + serverClockOffsetMs);
                    String nonce = DeviceCrypto.randomNonceHex(16);
                    builder.header("X-Learnix-Ts", ts);
                    builder.header("X-Learnix-Nonce", nonce);
                    try {
                        String dpop = DeviceCrypto.signDpopProof(original.method(), path, ts, nonce);
                        builder.header("X-Learnix-DPoP", dpop);
                    } catch (Exception ignored) {
                    }
                    try {
                        String sealedV2 = LearnixNativeCore.sealRequestV2(
                                appContext,
                                original.method().toUpperCase(),
                                path,
                                ts,
                                nonce,
                                BuildConfig.VERSION_CODE
                        );
                        if (sealedV2 != null && sealedV2.contains("|")) {
                            int sep = sealedV2.indexOf('|');
                            String state = sealedV2.substring(0, sep);
                            String sigV2 = sealedV2.substring(sep + 1);
                            builder.header("X-Learnix-Native-State", state);
                            builder.header("X-Learnix-Native-Sig", sigV2);
                        }
                    } catch (Exception ignored) {
                    }

                    Response response = chain.proceed(builder.build());
                    String srvTime = response.header("X-Server-Time");
                    if (srvTime != null && !srvTime.isEmpty()) {
                        try {
                            syncServerClock(Long.parseLong(srvTime.trim()));
                        } catch (Exception ignored) {
                        }
                    }

                    // Detect server-enforced mandatory APK update (HTTP 426)
                    if (response.code() == 426) {
                        try {
                            String bodyStr = response.peekBody(8192).string();
                            JsonObject obj = JsonParser.parseString(bodyStr).getAsJsonObject();
                            if (obj.has("release")) {
                                Models.AppReleaseInfo rel = GSON.fromJson(obj.get("release"), Models.AppReleaseInfo.class);
                                ForceUpdateManager.showUnclosableDialogOnCurrentActivity(rel);
                            } else {
                                ForceUpdateManager.showUnclosableDialogOnCurrentActivity(null);
                            }
                        } catch (Exception ignored) {
                            ForceUpdateManager.showUnclosableDialogOnCurrentActivity(null);
                        }
                    }
                    return response;
                })
                .build();
    }

    public static OkHttpClient getOkHttpClient() {
        return client;
    }

    public static String getApiBaseUrl() {
        return apiBaseUrl;
    }

    public static String getOriginUrl() {
        if (apiBaseUrl.endsWith("/api")) {
            return apiBaseUrl.substring(0, apiBaseUrl.length() - 4);
        }
        return apiBaseUrl;
    }

    public static String upgradeMediaEdgePath(String pathOrUrl) {
        if (pathOrUrl == null || !pathOrUrl.contains("/api/courses/media?")) return pathOrUrl;
        int idx = pathOrUrl.indexOf("/api/courses/media?");
        String prefix = pathOrUrl.substring(0, idx);
        String query = pathOrUrl.substring(idx + "/api/courses/media?".length());
        String keyParam = null;
        for (String part : query.split("&")) {
            if (part.startsWith("key=")) {
                try {
                    keyParam = java.net.URLDecoder.decode(part.substring(4), "UTF-8");
                } catch (Exception ignored) {
                    keyParam = part.substring(4);
                }
                break;
            }
        }
        if (keyParam == null || keyParam.isEmpty()) return pathOrUrl;
        String cleanKey = keyParam.replaceFirst("^r2p\\d+::", "");
        int slashIdx = cleanKey.lastIndexOf('/');
        String baseName = slashIdx >= 0 ? cleanKey.substring(slashIdx + 1) : cleanKey;
        int dotIdx = baseName.lastIndexOf('.');
        String ext = dotIdx > 0 ? baseName.substring(dotIdx + 1).toLowerCase() : "jpg";
        if ("jfif".equals(ext) || "pjpeg".equals(ext) || "pjp".equals(ext) || "jpeg".equals(ext)) {
            ext = "jpg";
        } else if (!ext.matches("jpg|png|webp|avif|gif|svg|ico|bmp")) {
            ext = "jpg";
        }
        String stem = (dotIdx > 0 ? baseName.substring(0, dotIdx) : baseName)
                .replaceAll("[^a-zA-Z0-9_-]", "_");
        if (stem.length() > 48) stem = stem.substring(0, 48);
        if (stem.isEmpty()) stem = "asset";
        return prefix + "/api/courses/media/" + stem + "." + ext + "?" + query;
    }

    public static String resolveUrl(String pathOrUrl) {
        if (pathOrUrl == null) return "";
        String upgraded = upgradeMediaEdgePath(pathOrUrl);
        if (upgraded.startsWith("http://") || upgraded.startsWith("https://")) return upgraded;
        if (upgraded.startsWith("/api/")) return getOriginUrl() + upgraded;
        if (upgraded.startsWith("/")) return getOriginUrl() + upgraded;
        return apiBaseUrl + "/" + upgraded;
    }

    public static Gson gson() {
        return GSON;
    }

    public static void syncServerClock(long serverTimeMs) {
        if (serverTimeMs > 0) {
            serverClockOffsetMs = serverTimeMs - System.currentTimeMillis();
        }
    }

    public static long getServerClockOffsetMs() {
        return serverClockOffsetMs;
    }

    public static void saveSession(Models.User user, String accessToken) {
        saveSession(user, accessToken, null);
    }

    public static void saveSession(Models.User user, String accessToken, String refreshToken) {
        SharedPreferences.Editor ed = prefs.edit();
        if (user != null) {
            ed.putString(KEY_USER_JSON, GSON.toJson(user));
        }
        if (accessToken != null && !accessToken.isEmpty()) {
            ed.putString(KEY_ACCESS_TOKEN, accessToken);
        }
        if (refreshToken != null && !refreshToken.isEmpty()) {
            ed.putString(KEY_REFRESH_TOKEN, refreshToken);
        }
        ed.apply();
    }

    public static Models.User getCachedUser() {
        String raw = prefs.getString(KEY_USER_JSON, null);
        if (raw == null || raw.isEmpty()) return null;
        try {
            return GSON.fromJson(raw, Models.User.class);
        } catch (Exception e) {
            return null;
        }
    }

    public static String getAccessToken() {
        return prefs.getString(KEY_ACCESS_TOKEN, null);
    }

    public static String getRefreshToken() {
        return prefs.getString(KEY_REFRESH_TOKEN, null);
    }

    public static boolean isLoggedIn() {
        return getCachedUser() != null;
    }

    public static void clearSession() {
        prefs.edit()
                .remove(KEY_USER_JSON)
                .remove(KEY_ACCESS_TOKEN)
                .remove(KEY_REFRESH_TOKEN)
                .apply();
        if (cookieJar != null) {
            cookieJar.clearAll();
        }
    }

    public interface Callback<T> {
        void onSuccess(T data);
        void onError(String message, int statusCode);
    }

    public static <T> void get(String endpoint, Class<T> clazz, Callback<T> callback) {
        IO_EXECUTOR.execute(() -> {
            try {
                Request req = new Request.Builder()
                        .url(apiBaseUrl + endpoint)
                        .get()
                        .build();
                executeJson(req, clazz, callback);
            } catch (Exception e) {
                postError(callback, e.getMessage() != null ? e.getMessage() : "Network error", 0);
            }
        });
    }

    public static void getBytes(String endpoint, Callback<byte[]> callback) {
        IO_EXECUTOR.execute(() -> {
            try {
                String fullUrl = buildFullApiUrl(endpoint);
                Request req = new Request.Builder()
                        .url(fullUrl)
                        .get()
                        .build();
                executeBytesWithRetry(req, callback, true);
            } catch (Exception e) {
                postError(callback, e.getMessage() != null ? e.getMessage() : "Network error", 0);
            }
        });
    }

    public static String buildFullApiUrl(String endpoint) {
        if (endpoint.startsWith("http://") || endpoint.startsWith("https://")) {
            return endpoint;
        }
        if (endpoint.startsWith("/api/")) {
            return getOriginUrl() + endpoint;
        }
        if (endpoint.startsWith("/")) {
            return apiBaseUrl + endpoint;
        }
        return apiBaseUrl + "/" + endpoint;
    }

    /**
     * Synchronous authenticated binary chunk fetcher with custom read timeout & automatic 401 refresh.
     * Used by SecureDocumentViewerActivity's parallel encrypted PDF range workers.
     */
    public static byte[] fetchBytesSync(String endpoint, int readTimeoutSec) throws IOException {
        OkHttpClient timedClient = client.newBuilder()
                .readTimeout(Math.max(30, readTimeoutSec), TimeUnit.SECONDS)
                .build();
        Request req = new Request.Builder()
                .url(buildFullApiUrl(endpoint))
                .get()
                .build();
        String tokenBefore = getAccessToken();
        try (Response res = timedClient.newCall(req).execute()) {
            if (res.code() == 401 && tryRefreshSessionSync(tokenBefore)) {
                try (Response retryRes = timedClient.newCall(req).execute()) {
                    if (!retryRes.isSuccessful() || retryRes.body() == null) {
                        throw new IOException("Document stream error (" + retryRes.code() + ")");
                    }
                    return retryRes.body().bytes();
                }
            }
            if (!res.isSuccessful() || res.body() == null) {
                throw new IOException("Document stream error (" + res.code() + ")");
            }
            return res.body().bytes();
        }
    }

    public static <T> void post(String endpoint, Object bodyObj, Class<T> clazz, Callback<T> callback) {
        IO_EXECUTOR.execute(() -> {
            try {
                String json = bodyObj == null ? "{}" : GSON.toJson(bodyObj);
                Request req = new Request.Builder()
                        .url(apiBaseUrl + endpoint)
                        .post(RequestBody.create(json, JSON))
                        .build();
                executeJson(req, clazz, callback);
            } catch (Exception e) {
                postError(callback, e.getMessage() != null ? e.getMessage() : "Network error", 0);
            }
        });
    }

    public static <T> void put(String endpoint, Object bodyObj, Class<T> clazz, Callback<T> callback) {
        IO_EXECUTOR.execute(() -> {
            try {
                String json = bodyObj == null ? "{}" : GSON.toJson(bodyObj);
                Request req = new Request.Builder()
                        .url(apiBaseUrl + endpoint)
                        .put(RequestBody.create(json, JSON))
                        .build();
                executeJson(req, clazz, callback);
            } catch (Exception e) {
                postError(callback, e.getMessage() != null ? e.getMessage() : "Network error", 0);
            }
        });
    }

    public static <T> void patch(String endpoint, Object bodyObj, Class<T> clazz, Callback<T> callback) {
        IO_EXECUTOR.execute(() -> {
            try {
                String json = bodyObj == null ? "{}" : GSON.toJson(bodyObj);
                Request req = new Request.Builder()
                        .url(apiBaseUrl + endpoint)
                        .patch(RequestBody.create(json, JSON))
                        .build();
                executeJson(req, clazz, callback);
            } catch (Exception e) {
                postError(callback, e.getMessage() != null ? e.getMessage() : "Network error", 0);
            }
        });
    }

    public static <T> void delete(String endpoint, Class<T> clazz, Callback<T> callback) {
        IO_EXECUTOR.execute(() -> {
            try {
                Request req = new Request.Builder()
                        .url(apiBaseUrl + endpoint)
                        .delete()
                        .build();
                executeJson(req, clazz, callback);
            } catch (Exception e) {
                postError(callback, e.getMessage() != null ? e.getMessage() : "Network error", 0);
            }
        });
    }

    public static void runBackground(Runnable runnable) {
        IO_EXECUTOR.execute(runnable);
    }

    public static void runMain(Runnable runnable) {
        MAIN_HANDLER.post(runnable);
    }

    private static boolean tryRefreshSessionSync(String failedToken) {
        synchronized (REFRESH_LOCK) {
            // If another thread already refreshed the token within the last 5 seconds, reuse it
            String currentToken = getAccessToken();
            if (currentToken != null && !currentToken.isEmpty()
                    && !currentToken.equals(failedToken)
                    && (System.currentTimeMillis() - lastRefreshSuccessMs) < 10_000L) {
                return true;
            }
            try {
                String rt = getRefreshToken();
                JsonObject bodyObj = new JsonObject();
                if (rt != null && !rt.isEmpty()) {
                    bodyObj.addProperty("refreshToken", rt);
                }
                Request refreshReq = new Request.Builder()
                        .url(apiBaseUrl + "/auth/refresh")
                        .post(RequestBody.create(bodyObj.toString(), JSON))
                        .build();
                try (Response resp = client.newCall(refreshReq).execute()) {
                    String bodyStr = resp.body() != null ? resp.body().string() : "";
                    if (!resp.isSuccessful()) {
                        return false;
                    }
                    Models.AuthResponse authResp = GSON.fromJson(bodyStr, Models.AuthResponse.class);
                    if (authResp != null && authResp.accessToken != null && !authResp.accessToken.isEmpty()) {
                        saveSession(authResp.user, authResp.accessToken, authResp.refreshToken);
                        lastRefreshSuccessMs = System.currentTimeMillis();
                        return true;
                    }
                    return false;
                }
            } catch (Exception e) {
                return false;
            }
        }
    }

    private static List<InetAddress> sortPreferredEdgeAddresses(List<InetAddress> input) {
        if (input == null || input.size() <= 1) return input;
        List<InetAddress> copy = new ArrayList<>(input);
        Collections.sort(copy, (a, b) -> {
            int pa = "216.24.57.18".equals(a.getHostAddress()) ? 0 : ("216.24.57.16".equals(a.getHostAddress()) ? 2 : 1);
            int pb = "216.24.57.18".equals(b.getHostAddress()) ? 0 : ("216.24.57.16".equals(b.getHostAddress()) ? 2 : 1);
            return Integer.compare(pa, pb);
        });
        return copy;
    }

    private static List<InetAddress> resolveViaGoogleDoh(String hostname) {
        List<InetAddress> out = new ArrayList<>();
        if (dohBootstrapClient == null || hostname == null || hostname.isEmpty()) return out;
        HttpUrl url = HttpUrl.parse("https://dns.google/resolve")
                .newBuilder()
                .addQueryParameter("name", hostname)
                .addQueryParameter("type", "A")
                .build();
        Request req = new Request.Builder()
                .url(url)
                .header("Accept", "application/dns-json")
                .get()
                .build();
        try (Response resp = dohBootstrapClient.newCall(req).execute()) {
            if (!resp.isSuccessful() || resp.body() == null) return out;
            JsonObject root = JsonParser.parseString(resp.body().string()).getAsJsonObject();
            if (!root.has("Answer") || !root.get("Answer").isJsonArray()) return out;
            JsonArray answers = root.getAsJsonArray("Answer");
            for (JsonElement el : answers) {
                if (!el.isJsonObject()) continue;
                JsonObject ans = el.getAsJsonObject();
                int type = ans.has("type") ? ans.get("type").getAsInt() : 0;
                if (type == 1 && ans.has("data")) {
                    String ipStr = ans.get("data").getAsString().trim();
                    String[] parts = ipStr.split("\\.");
                    if (parts.length == 4) {
                        byte[] raw = new byte[]{
                                (byte) Integer.parseInt(parts[0]),
                                (byte) Integer.parseInt(parts[1]),
                                (byte) Integer.parseInt(parts[2]),
                                (byte) Integer.parseInt(parts[3])
                        };
                        out.add(InetAddress.getByAddress(hostname, raw));
                    }
                }
            }
        } catch (Exception ignored) {
        }
        return out;
    }

    private static Request rewriteRequestToAlternateBase(Request req) {
        String current = apiBaseUrl;
        String alt = null;
        for (String candidate : FALLBACK_API_BASES) {
            if (!candidate.equalsIgnoreCase(current)) {
                alt = candidate;
                break;
            }
        }
        if (alt == null) return null;
        HttpUrl altBase = HttpUrl.parse(alt);
        if (altBase == null) return null;
        HttpUrl oldUrl = req.url();
        HttpUrl newUrl = oldUrl.newBuilder()
                .scheme(altBase.scheme())
                .host(altBase.host())
                .port(altBase.port())
                .build();
        apiBaseUrl = alt;
        return req.newBuilder().url(newUrl).build();
    }

    private static void handleRemoteSessionRevoked() {
        clearSession();
        MAIN_HANDLER.post(() -> {
            Activity act = ForceUpdateManager.getCurrentActivity();
            if (act == null || act.isFinishing() || act instanceof AuthActivity) return;
            Intent gate = new Intent(act, AuthActivity.class);
            gate.putExtra(AuthActivity.EXTRA_FORCE_GATE, true);
            gate.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TASK);
            act.startActivity(gate);
            act.finish();
        });
    }

    private static <T> void executeJson(Request req, Class<T> clazz, Callback<T> callback) throws IOException {
        try {
            executeJsonWithRetry(req, clazz, callback, true, true);
        } catch (IOException primaryErr) {
            Request fallbackReq = rewriteRequestToAlternateBase(req);
            if (fallbackReq != null) {
                executeJsonWithRetry(fallbackReq, clazz, callback, true, true);
            } else {
                throw primaryErr;
            }
        }
    }

    private static <T> void executeJsonWithRetry(
            Request req,
            Class<T> clazz,
            Callback<T> callback,
            boolean allowRefresh,
            boolean allowClockSkewRetry
    ) throws IOException {
        String tokenBefore = getAccessToken();
        try (Response resp = client.newCall(req).execute()) {
            // Sync server clock from X-Server-Time or Date header to prevent DPoP/BSA clock drift
            String serverTimeHdr = resp.header("X-Server-Time");
            if (serverTimeHdr != null && !serverTimeHdr.isEmpty()) {
                try {
                    syncServerClock(Long.parseLong(serverTimeHdr.trim()));
                } catch (Exception ignored) {
                }
            } else {
                String dateHeader = resp.header("Date");
                if (dateHeader != null) {
                    try {
                        java.util.Date serverDate = okhttp3.internal.http.DatesKt.toHttpDateOrNull(dateHeader);
                        if (serverDate != null) {
                            syncServerClock(serverDate.getTime());
                        }
                    } catch (Exception ignored) {
                    }
                }
            }

            String path = req.url().encodedPath();
            boolean isAuthAction = path.endsWith("/auth/refresh")
                    || path.endsWith("/auth/login")
                    || path.endsWith("/auth/google")
                    || path.endsWith("/auth/register")
                    || path.endsWith("/auth/forgot-password");

            if (resp.code() == 401 && !isAuthAction) {
                if (allowRefresh && tryRefreshSessionSync(tokenBefore)) {
                    Request retryReq = req.newBuilder()
                            .removeHeader("Authorization")
                            .build();
                    executeJsonWithRetry(retryReq, clazz, callback, false, allowClockSkewRetry);
                    return;
                }
                handleRemoteSessionRevoked();
            }

            String bodyStr = resp.body() != null ? resp.body().string() : "";
            if (resp.code() == 403 && allowClockSkewRetry && bodyStr.contains("NATIVE_CLOCK_SKEW")) {
                executeJsonWithRetry(req, clazz, callback, allowRefresh, false);
                return;
            }
            if (!resp.isSuccessful()) {
                String msg = "Request failed (" + resp.code() + ")";
                try {
                    JsonObject errObj = JsonParser.parseString(bodyStr).getAsJsonObject();
                    if (errObj.has("error") && !errObj.get("error").isJsonNull()) {
                        msg = errObj.get("error").getAsString();
                    }
                } catch (Exception ignored) {
                }
                postError(callback, msg, resp.code());
                return;
            }
            if (clazz == Void.class) {
                MAIN_HANDLER.post(() -> callback.onSuccess(null));
                return;
            }
            T parsed = GSON.fromJson(bodyStr, clazz);
            MAIN_HANDLER.post(() -> callback.onSuccess(parsed));
        }
    }

    private static void executeBytesWithRetry(Request req, Callback<byte[]> callback, boolean allowRefresh) throws IOException {
        String tokenBefore = getAccessToken();
        try (Response resp = client.newCall(req).execute()) {
            String serverTimeHdr = resp.header("X-Server-Time");
            if (serverTimeHdr != null && !serverTimeHdr.isEmpty()) {
                try {
                    syncServerClock(Long.parseLong(serverTimeHdr.trim()));
                } catch (Exception ignored) {
                }
            }
            if (resp.code() == 401 && allowRefresh && !req.url().encodedPath().endsWith("/auth/refresh")) {
                if (tryRefreshSessionSync(tokenBefore)) {
                    Request retryReq = req.newBuilder()
                            .removeHeader("Authorization")
                            .build();
                    executeBytesWithRetry(retryReq, callback, false);
                    return;
                }
            }
            if (!resp.isSuccessful()) {
                String bodyStr = resp.body() != null ? resp.body().string() : "";
                String msg = "Unable to open protected document (" + resp.code() + ")";
                try {
                    JsonObject errObj = JsonParser.parseString(bodyStr).getAsJsonObject();
                    if (errObj.has("error") && !errObj.get("error").isJsonNull()) {
                        msg = errObj.get("error").getAsString();
                    }
                } catch (Exception ignored) {
                }
                postError(callback, msg, resp.code());
                return;
            }
            byte[] rawBytes = resp.body() != null ? resp.body().bytes() : new byte[0];
            MAIN_HANDLER.post(() -> callback.onSuccess(rawBytes));
        }
    }

    private static <T> void postError(Callback<T> callback, String message, int code) {
        MAIN_HANDLER.post(() -> callback.onError(message, code));
    }

    /**
     * Builds a dedicated OkHttpClient for BSA video streaming (Media3 ExoPlayer) that shares
     * the session CookieJar and attaches ephemeral HMAC-SHA256 BSA proof headers on every manifest/chunk.
     */
    public static OkHttpClient createBsaStreamClient(String proofSeed) {
        return client.newBuilder()
                .addInterceptor(chain -> {
                    Request orig = chain.request();
                    String path = orig.url().encodedPath();
                    String existingTs = orig.header("X-Learnix-Ts");
                    String existingNonce = orig.header("X-Learnix-Nonce");
                    String ts = (existingTs != null && !existingTs.isEmpty())
                            ? existingTs
                            : String.valueOf(System.currentTimeMillis() + serverClockOffsetMs);
                    String nonce = (existingNonce != null && !existingNonce.isEmpty())
                            ? existingNonce
                            : DeviceCrypto.randomNonceHex(16);
                    Request.Builder b = orig.newBuilder();
                    try {
                        String proof = DeviceCrypto.signBsaProof(proofSeed, orig.method(), path, ts, nonce);
                        b.header("X-Learnix-Ts", ts);
                        b.header("X-Learnix-Nonce", nonce);
                        b.header("X-Learnix-Proof", proof);
                    } catch (Exception ignored) {
                    }
                    return chain.proceed(b.build());
                })
                .build();
    }

    /**
     * Simple persistent CookieJar storing cookies per host in SharedPreferences.
     */
    private static final class PersistentCookieJar implements CookieJar {
        private final SharedPreferences prefs;
        private final Map<String, Map<String, Cookie>> store = new HashMap<>();

        PersistentCookieJar(SharedPreferences prefs) {
            this.prefs = prefs;
            load();
        }

        @Override
        public synchronized void saveFromResponse(@NonNull HttpUrl url, @NonNull List<Cookie> cookies) {
            String host = url.host();
            Map<String, Cookie> hostMap = store.computeIfAbsent(host, k -> new HashMap<>());
            long now = System.currentTimeMillis();
            for (Cookie c : cookies) {
                if (c.expiresAt() < now) {
                    hostMap.remove(c.name());
                } else {
                    hostMap.put(c.name(), c);
                }
            }
            persist();
        }

        @NonNull
        @Override
        public synchronized List<Cookie> loadForRequest(@NonNull HttpUrl url) {
            Map<String, Cookie> hostMap = store.get(url.host());
            if (hostMap == null || hostMap.isEmpty()) return Collections.emptyList();
            long now = System.currentTimeMillis();
            List<Cookie> valid = new ArrayList<>();
            List<String> expired = new ArrayList<>();
            for (Map.Entry<String, Cookie> e : hostMap.entrySet()) {
                if (e.getValue().expiresAt() < now) {
                    expired.add(e.getKey());
                } else if (e.getValue().matches(url)) {
                    valid.add(e.getValue());
                }
            }
            for (String k : expired) hostMap.remove(k);
            return valid;
        }

        synchronized void clearAll() {
            store.clear();
            prefs.edit().remove(KEY_COOKIES).apply();
        }

        private void persist() {
            JsonObject root = new JsonObject();
            for (Map.Entry<String, Map<String, Cookie>> e : store.entrySet()) {
                JsonObject h = new JsonObject();
                for (Map.Entry<String, Cookie> ce : e.getValue().entrySet()) {
                    Cookie c = ce.getValue();
                    JsonObject co = new JsonObject();
                    co.addProperty("name", c.name());
                    co.addProperty("value", c.value());
                    co.addProperty("domain", c.domain());
                    co.addProperty("path", c.path());
                    co.addProperty("expiresAt", c.expiresAt());
                    co.addProperty("secure", c.secure());
                    co.addProperty("httpOnly", c.httpOnly());
                    h.add(ce.getKey(), co);
                }
                root.add(e.getKey(), h);
            }
            prefs.edit().putString(KEY_COOKIES, root.toString()).apply();
        }

        private void load() {
            String raw = prefs.getString(KEY_COOKIES, null);
            if (raw == null || raw.isEmpty()) return;
            try {
                JsonObject root = JsonParser.parseString(raw).getAsJsonObject();
                for (Map.Entry<String, JsonElement> e : root.entrySet()) {
                    Map<String, Cookie> map = new HashMap<>();
                    JsonObject h = e.getValue().getAsJsonObject();
                    for (Map.Entry<String, JsonElement> ce : h.entrySet()) {
                        JsonObject co = ce.getValue().getAsJsonObject();
                        Cookie.Builder cb = new Cookie.Builder()
                                .name(co.get("name").getAsString())
                                .value(co.get("value").getAsString())
                                .domain(co.get("domain").getAsString())
                                .path(co.get("path").getAsString())
                                .expiresAt(co.get("expiresAt").getAsLong());
                        if (co.get("secure").getAsBoolean()) cb.secure();
                        if (co.get("httpOnly").getAsBoolean()) cb.httpOnly();
                        map.put(ce.getKey(), cb.build());
                    }
                    store.put(e.getKey(), map);
                }
            } catch (Exception ignored) {
            }
        }
    }
}
