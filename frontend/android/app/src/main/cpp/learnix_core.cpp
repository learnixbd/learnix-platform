#include <jni.h>
#include <stdint.h>
#include <stdlib.h>
#include <string.h>
#include <stdio.h>
#include <unistd.h>
#include <signal.h>
#include <pthread.h>
#include <sys/stat.h>
#include <sys/socket.h>
#include <netinet/in.h>
#include <arpa/inet.h>
#include <fcntl.h>
#include <string>
#include <vector>
#include <atomic>

// ============================================================================
// Learnix Native Security Core (liblearnix_core.so)
// - Compile-time XOR obfuscated strings (zero plaintext secrets in binary)
// - Native SHA-256 & HMAC-SHA256 implementation (no external crypto deps)
// - APK Release Signing Certificate SHA-256 Pinning
// - Package Name & Tamper Detection
// - Anti-Debug (TracerPid) & Anti-Hook (Frida / Xposed / Magisk / Zygisk)
// - Background Native Watchdog Thread
// ============================================================================

namespace {

// Compile-time XOR string obfuscator so `strings liblearnix_core.so` reveals nothing
template <size_t N, uint8_t K>
struct ObfString {
    char data[N];
    constexpr ObfString(const char (&str)[N]) : data{} {
        for (size_t i = 0; i < N; ++i) {
            data[i] = static_cast<char>(str[i] ^ static_cast<uint8_t>(K + (i * 13u)));
        }
    }
    std::string decode() const {
        std::string out(N - 1, '\0');
        for (size_t i = 0; i < N - 1; ++i) {
            out[i] = static_cast<char>(data[i] ^ static_cast<uint8_t>(K + (i * 13u)));
        }
        return out;
    }
};

#define LX_OBF(str, key) ([]() -> std::string { \
    constexpr ObfString<sizeof(str), key> obf(str); \
    return obf.decode(); \
}())

// ---- Minimal Self-Contained SHA-256 & HMAC-SHA256 ----
struct Sha256Ctx {
    uint32_t state[8];
    uint64_t bitlen;
    uint8_t data[64];
    size_t datalen;
};

static const uint32_t K256[64] = {
    0x428a2f98,0x71374491,0xb5c0fbcf,0xe9b5dba5,0x3956c25b,0x59f111f1,0x923f82a4,0xab1c5ed5,
    0xd807aa98,0x12835b01,0x243185be,0x550c7dc3,0x72be5d74,0x80deb1fe,0x9bdc06a7,0xc19bf174,
    0xe49b69c1,0xefbe4786,0x0fc19dc6,0x240ca1cc,0x2de92c6f,0x4a7484aa,0x5cb0a9dc,0x76f988da,
    0x983e5152,0xa831c66d,0xb00327c8,0xbf597fc7,0xc6e00bf3,0xd5a79147,0x06ca6351,0x14292967,
    0x27b70a85,0x2e1b2138,0x4d2c6dfc,0x53380d13,0x650a7354,0x766a0abb,0x81c2c92e,0x92722c85,
    0xa2bfe8a1,0xa81a664b,0xc24b8b70,0xc76c51a3,0xd192e819,0xd6990624,0xf40e3585,0x106aa070,
    0x19a4c116,0x1e376c08,0x2748774c,0x34b0bcb5,0x391c0cb3,0x4ed8aa4a,0x5b9cca4f,0x682e6ff3,
    0x748f82ee,0x78a5636f,0x84c87814,0x8cc70208,0x90befffa,0xa4506ceb,0xbef9a3f7,0xc67178f2
};

static inline uint32_t rotr(uint32_t x, uint32_t n) { return (x >> n) | (x << (32 - n)); }

static void sha256_transform(Sha256Ctx* ctx, const uint8_t data[64]) {
    uint32_t m[64];
    for (int i = 0, j = 0; i < 16; ++i, j += 4) {
        m[i] = (static_cast<uint32_t>(data[j]) << 24) |
               (static_cast<uint32_t>(data[j + 1]) << 16) |
               (static_cast<uint32_t>(data[j + 2]) << 8) |
               (static_cast<uint32_t>(data[j + 3]));
    }
    for (int i = 16; i < 64; ++i) {
        uint32_t s0 = rotr(m[i - 15], 7) ^ rotr(m[i - 15], 18) ^ (m[i - 15] >> 3);
        uint32_t s1 = rotr(m[i - 2], 17) ^ rotr(m[i - 2], 19) ^ (m[i - 2] >> 10);
        m[i] = m[i - 16] + s0 + m[i - 7] + s1;
    }
    uint32_t a = ctx->state[0], b = ctx->state[1], c = ctx->state[2], d = ctx->state[3];
    uint32_t e = ctx->state[4], f = ctx->state[5], g = ctx->state[6], h = ctx->state[7];
    for (int i = 0; i < 64; ++i) {
        uint32_t S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
        uint32_t ch = (e & f) ^ ((~e) & g);
        uint32_t temp1 = h + S1 + ch + K256[i] + m[i];
        uint32_t S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
        uint32_t maj = (a & b) ^ (a & c) ^ (b & c);
        uint32_t temp2 = S0 + maj;
        h = g; g = f; f = e; e = d + temp1;
        d = c; c = b; b = a; a = temp1 + temp2;
    }
    ctx->state[0] += a; ctx->state[1] += b; ctx->state[2] += c; ctx->state[3] += d;
    ctx->state[4] += e; ctx->state[5] += f; ctx->state[6] += g; ctx->state[7] += h;
}

static void sha256_init(Sha256Ctx* ctx) {
    ctx->datalen = 0;
    ctx->bitlen = 0;
    ctx->state[0] = 0x6a09e667; ctx->state[1] = 0xbb67ae85;
    ctx->state[2] = 0x3c6ef372; ctx->state[3] = 0xa54ff53a;
    ctx->state[4] = 0x510e527f; ctx->state[5] = 0x9b05688c;
    ctx->state[6] = 0x1f83d9ab; ctx->state[7] = 0x5be0cd19;
}

static void sha256_update(Sha256Ctx* ctx, const uint8_t* data, size_t len) {
    for (size_t i = 0; i < len; ++i) {
        ctx->data[ctx->datalen++] = data[i];
        if (ctx->datalen == 64) {
            sha256_transform(ctx, ctx->data);
            ctx->bitlen += 512;
            ctx->datalen = 0;
        }
    }
}

static void sha256_final(Sha256Ctx* ctx, uint8_t hash[32]) {
    size_t i = ctx->datalen;
    if (ctx->datalen < 56) {
        ctx->data[i++] = 0x80;
        while (i < 56) ctx->data[i++] = 0x00;
    } else {
        ctx->data[i++] = 0x80;
        while (i < 64) ctx->data[i++] = 0x00;
        sha256_transform(ctx, ctx->data);
        memset(ctx->data, 0, 56);
    }
    ctx->bitlen += ctx->datalen * 8;
    for (int j = 0; j < 8; ++j) {
        ctx->data[63 - j] = static_cast<uint8_t>((ctx->bitlen >> (j * 8)) & 0xff);
    }
    sha256_transform(ctx, ctx->data);
    for (int j = 0; j < 4; ++j) {
        hash[j]      = (ctx->state[0] >> (24 - j * 8)) & 0xff;
        hash[j + 4]  = (ctx->state[1] >> (24 - j * 8)) & 0xff;
        hash[j + 8]  = (ctx->state[2] >> (24 - j * 8)) & 0xff;
        hash[j + 12] = (ctx->state[3] >> (24 - j * 8)) & 0xff;
        hash[j + 16] = (ctx->state[4] >> (24 - j * 8)) & 0xff;
        hash[j + 20] = (ctx->state[5] >> (24 - j * 8)) & 0xff;
        hash[j + 24] = (ctx->state[6] >> (24 - j * 8)) & 0xff;
        hash[j + 28] = (ctx->state[7] >> (24 - j * 8)) & 0xff;
    }
}

static std::string toHex(const uint8_t* buf, size_t len) {
    static const char hex[] = "0123456789abcdef";
    std::string out(len * 2, '\0');
    for (size_t i = 0; i < len; ++i) {
        out[i * 2] = hex[(buf[i] >> 4) & 0x0F];
        out[i * 2 + 1] = hex[buf[i] & 0x0F];
    }
    return out;
}

static std::string sha256Hex(const uint8_t* data, size_t len) {
    Sha256Ctx ctx;
    uint8_t out[32];
    sha256_init(&ctx);
    sha256_update(&ctx, data, len);
    sha256_final(&ctx, out);
    return toHex(out, 32);
}

static std::string hmacSha256Hex(const std::string& key, const std::string& msg) {
    uint8_t k_pad[64];
    memset(k_pad, 0, sizeof(k_pad));
    if (key.size() > 64) {
        Sha256Ctx kctx;
        sha256_init(&kctx);
        sha256_update(&kctx, reinterpret_cast<const uint8_t*>(key.data()), key.size());
        sha256_final(&kctx, k_pad);
    } else {
        memcpy(k_pad, key.data(), key.size());
    }

    uint8_t ipad[64], opad[64];
    for (int i = 0; i < 64; ++i) {
        ipad[i] = k_pad[i] ^ 0x36;
        opad[i] = k_pad[i] ^ 0x5c;
    }

    uint8_t inner[32];
    Sha256Ctx ictx;
    sha256_init(&ictx);
    sha256_update(&ictx, ipad, 64);
    sha256_update(&ictx, reinterpret_cast<const uint8_t*>(msg.data()), msg.size());
    sha256_final(&ictx, inner);

    uint8_t outer[32];
    Sha256Ctx octx;
    sha256_init(&octx);
    sha256_update(&octx, opad, 64);
    sha256_update(&octx, inner, 32);
    sha256_final(&octx, outer);

    return toHex(outer, 32);
}

// ---- Hardened Kill Switch ----
static void terminateCompromisedProcess() {
    kill(getpid(), SIGKILL);
    _exit(137);
}

// ---- Anti-Debug: Inspect /proc/self/status for TracerPid ----
static bool isDebuggerAttachedNative() {
    std::string statusPath = LX_OBF("/proc/self/status", 0x41);
    FILE* f = fopen(statusPath.c_str(), "r");
    if (!f) return false;
    char line[256];
    std::string tracerKey = LX_OBF("TracerPid:", 0x2B);
    bool traced = false;
    while (fgets(line, sizeof(line), f)) {
        if (strncmp(line, tracerKey.c_str(), tracerKey.size()) == 0) {
            int pid = atoi(line + tracerKey.size());
            if (pid != 0) traced = true;
            break;
        }
    }
    fclose(f);
    return traced;
}

// ---- Anti-Hook: Inspect /proc/self/maps for Frida / Xposed / LSPosed / Magisk / Substrate ----
static bool hasSuspiciousLibrariesInMemory() {
    std::string mapsPath = LX_OBF("/proc/self/maps", 0x53);
    FILE* f = fopen(mapsPath.c_str(), "r");
    if (!f) return false;
    char line[512];

    const std::string needles[] = {
        LX_OBF("frida", 0x17),
        LX_OBF("gadget", 0x29),
        LX_OBF("xposed", 0x35),
        LX_OBF("lsposed", 0x47),
        LX_OBF("edxposed", 0x59),
        LX_OBF("substrate", 0x61),
        LX_OBF("riru", 0x73),
        LX_OBF("zygisk", 0x85)
    };

    bool found = false;
    while (fgets(line, sizeof(line), f)) {
        // lowercase copy for case-insensitive matching
        for (char* p = line; *p; ++p) {
            if (*p >= 'A' && *p <= 'Z') *p = static_cast<char>(*p - 'A' + 'a');
        }
        for (const auto& n : needles) {
            if (strstr(line, n.c_str()) != nullptr) {
                found = true;
                break;
            }
        }
        if (found) break;
    }
    fclose(f);
    return found;
}

// ---- Anti-Frida: Check if local Frida server port 27042 is listening ----
static bool isFridaPortOpen() {
    int sock = socket(AF_INET, SOCK_STREAM, 0);
    if (sock < 0) return false;

    struct timeval tv;
    tv.tv_sec = 0;
    tv.tv_usec = 120000; // 120ms timeout
    setsockopt(sock, SOL_SOCKET, SO_RCVTIMEO, &tv, sizeof(tv));
    setsockopt(sock, SOL_SOCKET, SO_SNDTIMEO, &tv, sizeof(tv));

    struct sockaddr_in addr{};
    addr.sin_family = AF_INET;
    addr.sin_port = htons(27042);
    addr.sin_addr.s_addr = inet_addr(LX_OBF("127.0.0.1", 0x3A).c_str());

    bool open = (connect(sock, reinterpret_cast<struct sockaddr*>(&addr), sizeof(addr)) == 0);
    close(sock);
    return open;
}

// ---- Constant-time string compare ----
static bool constantTimeEquals(const std::string& a, const std::string& b) {
    if (a.size() != b.size()) return false;
    uint8_t diff = 0;
    for (size_t i = 0; i < a.size(); ++i) {
        diff |= static_cast<uint8_t>(a[i] ^ b[i]);
    }
    return diff == 0;
}

// ---- Verify Package Name & Release Signing Certificate SHA-256 via JNI ----
static bool verifyApkSignatureAndPackage(JNIEnv* env, jobject context) {
    if (!context) return false;

    jclass ctxClass = env->GetObjectClass(context);
    if (!ctxClass) return false;

    // 1. Package name check: must be exactly "com.learnix.app"
    jmethodID getPkgName = env->GetMethodID(ctxClass, "getPackageName", "()Ljava/lang/String;");
    jstring pkgStr = static_cast<jstring>(env->CallObjectMethod(context, getPkgName));
    if (!pkgStr) return false;
    const char* pkgChars = env->GetStringUTFChars(pkgStr, nullptr);
    std::string actualPkg(pkgChars ? pkgChars : "");
    env->ReleaseStringUTFChars(pkgStr, pkgChars);

    std::string expectedPkg = LX_OBF("com.learnix.app", 0x6D);
    if (!constantTimeEquals(actualPkg, expectedPkg)) {
        return false;
    }

    // 2. Get PackageManager & PackageInfo with GET_SIGNING_CERTIFICATES (0x08000000) / GET_SIGNATURES (0x40)
    jmethodID getPm = env->GetMethodID(ctxClass, "getPackageManager", "()Landroid/content/pm/PackageManager;");
    jobject pm = env->CallObjectMethod(context, getPm);
    if (!pm) return false;

    jclass pmClass = env->GetObjectClass(pm);
    jmethodID getPkgInfo = env->GetMethodID(
        pmClass,
        "getPackageInfo",
        "(Ljava/lang/String;I)Landroid/content/pm/PackageInfo;"
    );

    // Try GET_SIGNATURES (64) which works across all API levels inside PackageInfo.signatures
    jobject pkgInfo = env->CallObjectMethod(pm, getPkgInfo, pkgStr, 64);
    if (env->ExceptionCheck() || !pkgInfo) {
        env->ExceptionClear();
        return false;
    }

    jclass pkgInfoClass = env->GetObjectClass(pkgInfo);
    jfieldID sigsField = env->GetFieldID(pkgInfoClass, "signatures", "[Landroid/content/pm/Signature;");
    if (!sigsField) return false;

    auto sigsArray = static_cast<jobjectArray>(env->GetObjectField(pkgInfo, sigsField));
    if (!sigsArray || env->GetArrayLength(sigsArray) <= 0) return false;

    // Expected Learnix Release Keystore SHA-256 (obfuscated in .so)
    // 00:96:7F:75:FA:CD:92:DD:AC:C9:43:D1:22:9A:05:25:79:26:D8:82:16:2D:92:A1:E5:2A:0A:6F:50:5C:12:77
    std::string expectedReleaseSha = LX_OBF(
        "00967f75facd92ddacc943d1229a05257926d882162d92a1e52a0a6f505c1277",
        0x91
    );

    jclass sigClass = env->FindClass("android/content/pm/Signature");
    jmethodID toByteArray = env->GetMethodID(sigClass, "toByteArray", "()[B");

    jsize count = env->GetArrayLength(sigsArray);
    for (jsize i = 0; i < count; ++i) {
        jobject sigObj = env->GetObjectArrayElement(sigsArray, i);
        if (!sigObj) continue;
        auto certBytes = static_cast<jbyteArray>(env->CallObjectMethod(sigObj, toByteArray));
        if (!certBytes) continue;

        jsize certLen = env->GetArrayLength(certBytes);
        jbyte* raw = env->GetByteArrayElements(certBytes, nullptr);
        if (raw && certLen > 0) {
            std::string certSha = sha256Hex(reinterpret_cast<const uint8_t*>(raw), static_cast<size_t>(certLen));
            env->ReleaseByteArrayElements(certBytes, raw, JNI_ABORT);
            if (constantTimeEquals(certSha, expectedReleaseSha)) {
                return true;
            }
        } else if (raw) {
            env->ReleaseByteArrayElements(certBytes, raw, JNI_ABORT);
        }
    }

    return false;
}

static std::atomic<bool> g_watchdogStarted{false};
static std::atomic<bool> g_verifiedOk{false};

static void* watchdogLoop(void*) {
    while (true) {
        sleep(8);
        if (isDebuggerAttachedNative() || hasSuspiciousLibrariesInMemory() || isFridaPortOpen()) {
            terminateCompromisedProcess();
        }
    }
    return nullptr;
}

static void startWatchdogOnce() {
    bool expected = false;
    if (g_watchdogStarted.compare_exchange_strong(expected, true)) {
        pthread_t tid;
        if (pthread_create(&tid, nullptr, watchdogLoop, nullptr) == 0) {
            pthread_detach(tid);
        }
    }
}

} // namespace

// ============================================================================
// JNI Exports for com.learnix.app.LearnixNativeCore
// ============================================================================
extern "C" {

JNIEXPORT jboolean JNICALL
Java_com_learnix_app_LearnixNativeCore_nativeVerifyAndLock(
    JNIEnv* env,
    jclass /* clazz */,
    jobject context,
    jboolean isDebugBuild
) {
    // 1. Always verify package name & certificate in release builds
    bool sigValid = verifyApkSignatureAndPackage(env, context);
    bool debugger = isDebuggerAttachedNative();
    bool hooked = hasSuspiciousLibrariesInMemory();
    bool fridaPort = isFridaPortOpen();

    if (!isDebugBuild) {
        if (!sigValid || debugger || hooked || fridaPort) {
            terminateCompromisedProcess();
            return JNI_FALSE;
        }
        startWatchdogOnce();
    } else {
        // In debug builds, still block Frida/Xposed injection
        if (hooked) {
            terminateCompromisedProcess();
            return JNI_FALSE;
        }
    }

    g_verifiedOk.store(true);
    return JNI_TRUE;
}

JNIEXPORT jint JNICALL
Java_com_learnix_app_LearnixNativeCore_nativeGetThreatFlags(
    JNIEnv* /* env */,
    jclass /* clazz */
) {
    int flags = 0;
    if (isDebuggerAttachedNative()) flags |= 1;
    if (hasSuspiciousLibrariesInMemory()) flags |= 2;
    if (isFridaPortOpen()) flags |= 4;
    return static_cast<jint>(flags);
}

JNIEXPORT jstring JNICALL
Java_com_learnix_app_LearnixNativeCore_nativeGetApiBaseUrl(
    JNIEnv* env,
    jclass /* clazz */
) {
    // Stored encrypted in liblearnix_core.so (never plaintext in APK dex/JS)
    std::string url = LX_OBF("https://learnix-platform.onrender.com/api", 0xA7);
    return env->NewStringUTF(url.c_str());
}

JNIEXPORT jstring JNICALL
Java_com_learnix_app_LearnixNativeCore_nativeGetUpdateWebsiteUrl(
    JNIEnv* env,
    jclass /* clazz */
) {
    std::string url = LX_OBF("https://learnix-platform.onrender.com/download-app", 0xB3);
    return env->NewStringUTF(url.c_str());
}

JNIEXPORT jstring JNICALL
Java_com_learnix_app_LearnixNativeCore_nativeComputeRequestProof(
    JNIEnv* env,
    jclass /* clazz */,
    jstring payloadStr
) {
    if (!g_verifiedOk.load()) {
        terminateCompromisedProcess();
    }
    const char* raw = payloadStr ? env->GetStringUTFChars(payloadStr, nullptr) : "";
    std::string payload(raw ? raw : "");
    if (payloadStr && raw) env->ReleaseStringUTFChars(payloadStr, raw);

    // Native HMAC secret kept strictly inside obfuscated .so
    std::string nativeKey = LX_OBF("lx_n4t1v3_c0r3_s34l_2026_v1_9f8a7c6b", 0xC5);
    std::string sig = hmacSha256Hex(nativeKey, payload);
    return env->NewStringUTF(sig.c_str());
}

} // extern "C"
