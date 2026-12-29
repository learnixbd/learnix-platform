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
#include <sys/system_properties.h>
#include <netinet/in.h>
#include <arpa/inet.h>
#include <fcntl.h>
#include <string>
#include <vector>
#include <atomic>

// ============================================================================
// Learnix Native Security & Chip-Level Hardware Crypto Core (liblearnix_core.so)
// - Compile-time XOR obfuscated strings (zero plaintext secrets in binary)
// - Self-contained SHA-256, HMAC-SHA256 & AES-256-CTR (no OpenSSL dependency)
// - Direct APK Signing Block v2/v3 ("APK Sig Block 42") X.509 SHA-256 Verification
//   on kernel-verified fd (/proc/self/fd readlink anti-SignatureKiller IO redirect)
// - Application class integrity check (blocks KillerApplication / PmsHook)
// - Anti-Debug (TracerPid) & Anti-Hook (Frida / Xposed / LSPosed / SandHook / Zygisk)
// - Multi-User / Clone Profile Detection (Linux UID / 100000 != 0)
// - Kernel-Level VPN / Tunnel Interface Detection (/proc/net/route & /sys/class/net)
// - Chip-Level Encrypted Hardware Envelope (LXCHIP1 AES-256-CTR + HMAC-SHA256)
// ============================================================================

namespace {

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

static void sha256Bytes(const uint8_t* data, size_t len, uint8_t out[32]) {
    Sha256Ctx ctx;
    sha256_init(&ctx);
    sha256_update(&ctx, data, len);
    sha256_final(&ctx, out);
}

static std::string sha256Hex(const uint8_t* data, size_t len) {
    uint8_t out[32];
    sha256Bytes(data, len, out);
    return toHex(out, 32);
}

static std::string hmacSha256Hex(const std::string& key, const std::string& msg) {
    uint8_t k_pad[64];
    memset(k_pad, 0, sizeof(k_pad));
    if (key.size() > 64) {
        sha256Bytes(reinterpret_cast<const uint8_t*>(key.data()), key.size(), k_pad);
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

// ---- Self-Contained AES-256-CTR (for Chip-Level Hardware Envelope) ----
static const uint8_t AES_SBOX[256] = {
    0x63,0x7c,0x77,0x7b,0xf2,0x6b,0x6f,0xc5,0x30,0x01,0x67,0x2b,0xfe,0xd7,0xab,0x76,
    0xca,0x82,0xc9,0x7d,0xfa,0x59,0x47,0xf0,0xad,0xd4,0xa2,0xaf,0x9c,0xa4,0x72,0xc0,
    0xb7,0xfd,0x93,0x26,0x36,0x3f,0xf7,0xcc,0x34,0xa5,0xe5,0xf1,0x71,0xd8,0x31,0x15,
    0x04,0xc7,0x23,0xc3,0x18,0x96,0x05,0x9a,0x07,0x12,0x80,0xe2,0xeb,0x27,0xb2,0x75,
    0x09,0x83,0x2c,0x1a,0x1b,0x6e,0x5a,0xa0,0x52,0x3b,0xd6,0xb3,0x29,0xe3,0x2f,0x84,
    0x53,0xd1,0x00,0xed,0x20,0xfc,0xb1,0x5b,0x6a,0xcb,0xbe,0x39,0x4a,0x4c,0x58,0xcf,
    0xd0,0xef,0xaa,0xfb,0x43,0x4d,0x33,0x85,0x45,0xf9,0x02,0x7f,0x50,0x3c,0x9f,0xa8,
    0x51,0xa3,0x40,0x8f,0x92,0x9d,0x38,0xf5,0xbc,0xb6,0xda,0x21,0x10,0xff,0xf3,0xd2,
    0xcd,0x0c,0x13,0xec,0x5f,0x97,0x44,0x17,0xc4,0xa7,0x7e,0x3d,0x64,0x5d,0x19,0x73,
    0x60,0x81,0x4f,0xdc,0x22,0x2a,0x90,0x88,0x46,0xee,0xb8,0x14,0xde,0x5e,0x0b,0xdb,
    0xe0,0x32,0x3a,0x0a,0x49,0x06,0x24,0x5c,0xc2,0xd3,0xac,0x62,0x91,0x95,0xe4,0x79,
    0xe7,0xc8,0x37,0x6d,0x8d,0xd5,0x4e,0xa9,0x6c,0x56,0xf4,0xea,0x65,0x7a,0xae,0x08,
    0xba,0x78,0x25,0x2e,0x1c,0xa6,0xb4,0xc6,0xe8,0xdd,0x74,0x1f,0x4b,0xbd,0x8b,0x8a,
    0x70,0x3e,0xb5,0x66,0x48,0x03,0xf6,0x0e,0x61,0x35,0x57,0xb9,0x86,0xc1,0x1d,0x9e,
    0xe1,0xf8,0x98,0x11,0x69,0xd9,0x8e,0x94,0x9b,0x1e,0x87,0xe9,0xce,0x55,0x28,0xdf,
    0x8c,0xa1,0x89,0x0d,0xbf,0xe6,0x42,0x68,0x41,0x99,0x2d,0x0f,0xb0,0x54,0xbb,0x16
};

static const uint8_t AES_RCON[11] = {
    0x00, 0x01, 0x02, 0x04, 0x08, 0x10, 0x20, 0x40, 0x80, 0x1b, 0x36
};

static inline uint8_t gf_xtime(uint8_t x) {
    return static_cast<uint8_t>((x << 1) ^ (((x >> 7) & 1) * 0x1b));
}

static void aes256KeyExpand(const uint8_t key[32], uint8_t roundKeys[240]) {
    memcpy(roundKeys, key, 32);
    uint8_t temp[4];
    int i = 8;
    while (i < 60) {
        for (int k = 0; k < 4; ++k) temp[k] = roundKeys[(i - 1) * 4 + k];
        if (i % 8 == 0) {
            uint8_t t = temp[0];
            temp[0] = AES_SBOX[temp[1]] ^ AES_RCON[i / 8];
            temp[1] = AES_SBOX[temp[2]];
            temp[2] = AES_SBOX[temp[3]];
            temp[3] = AES_SBOX[t];
        } else if (i % 8 == 4) {
            for (int k = 0; k < 4; ++k) temp[k] = AES_SBOX[temp[k]];
        }
        for (int k = 0; k < 4; ++k) {
            roundKeys[i * 4 + k] = roundKeys[(i - 8) * 4 + k] ^ temp[k];
        }
        ++i;
    }
}

static void aes256EncryptBlock(const uint8_t roundKeys[240], const uint8_t in[16], uint8_t out[16]) {
    uint8_t s[16];
    for (int i = 0; i < 16; ++i) s[i] = in[i] ^ roundKeys[i];

    for (int round = 1; round <= 14; ++round) {
        for (int i = 0; i < 16; ++i) s[i] = AES_SBOX[s[i]];

        uint8_t t = s[1]; s[1] = s[5]; s[5] = s[9]; s[9] = s[13]; s[13] = t;
        t = s[2]; s[2] = s[10]; s[10] = t; t = s[6]; s[6] = s[14]; s[14] = t;
        t = s[15]; s[15] = s[11]; s[11] = s[7]; s[7] = s[3]; s[3] = t;

        if (round < 14) {
            for (int c = 0; c < 4; ++c) {
                int idx = c * 4;
                uint8_t a0 = s[idx], a1 = s[idx + 1], a2 = s[idx + 2], a3 = s[idx + 3];
                uint8_t all = a0 ^ a1 ^ a2 ^ a3;
                s[idx]     ^= all ^ gf_xtime(a0 ^ a1);
                s[idx + 1] ^= all ^ gf_xtime(a1 ^ a2);
                s[idx + 2] ^= all ^ gf_xtime(a2 ^ a3);
                s[idx + 3] ^= all ^ gf_xtime(a3 ^ a0);
            }
        }

        const uint8_t* rk = roundKeys + round * 16;
        for (int i = 0; i < 16; ++i) s[i] ^= rk[i];
    }
    memcpy(out, s, 16);
}

static std::vector<uint8_t> aes256CtrCrypt(
    const uint8_t key[32],
    const uint8_t iv[16],
    const uint8_t* input,
    size_t len
) {
    uint8_t roundKeys[240];
    aes256KeyExpand(key, roundKeys);

    uint8_t counter[16];
    memcpy(counter, iv, 16);
    uint8_t keystream[16];

    std::vector<uint8_t> out(len);
    for (size_t offset = 0; offset < len; offset += 16) {
        aes256EncryptBlock(roundKeys, counter, keystream);
        size_t chunk = (len - offset < 16) ? (len - offset) : 16;
        for (size_t j = 0; j < chunk; ++j) {
            out[offset + j] = input[offset + j] ^ keystream[j];
        }
        // Increment 128-bit big-endian counter
        for (int c = 15; c >= 0; --c) {
            if (++counter[c] != 0) break;
        }
    }
    memset(roundKeys, 0, sizeof(roundKeys));
    return out;
}

static bool fillRandomBytes(uint8_t* buf, size_t len) {
    std::string urand = LX_OBF("/dev/urandom", 0x5E);
    int fd = open(urand.c_str(), O_RDONLY);
    if (fd < 0) return false;
    size_t got = 0;
    while (got < len) {
        ssize_t r = read(fd, buf + got, len - got);
        if (r <= 0) break;
        got += static_cast<size_t>(r);
    }
    close(fd);
    return got == len;
}

// ---- Hardened Kill Switch ----
static void terminateCompromisedProcess() {
    kill(getpid(), SIGKILL);
    _exit(137);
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

static std::string readSysProp(const std::string& name) {
    char val[PROP_VALUE_MAX + 1];
    memset(val, 0, sizeof(val));
    int len = __system_property_get(name.c_str(), val);
    if (len <= 0) return "";
    return std::string(val, static_cast<size_t>(len));
}

static std::string toLowerAscii(std::string s) {
    for (char& c : s) {
        if (c >= 'A' && c <= 'Z') c = static_cast<char>(c - 'A' + 'a');
    }
    return s;
}

// ---- Multi-User / Work Profile / Clone App Slot (Owner Profile MUST be 0) ----
static int getAndroidUserSlotNative() {
    uid_t uid = getuid();
    return static_cast<int>(uid / 100000u);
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

// ---- Anti-Hook & Anti-SignatureKiller: Inspect /proc/self/maps ----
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
        LX_OBF("zygisk", 0x85),
        LX_OBF("shamiko", 0x23),
        LX_OBF("kernelsu", 0x37),
        LX_OBF("apatch", 0x49),
        LX_OBF("trickystore", 0x5B),
        LX_OBF("signaturekiller", 0x31),
        LX_OBF("npmanager", 0x63),
        LX_OBF("bin.mt.plus", 0x43),
        LX_OBF("sandhook", 0x55),
        LX_OBF("shadowhook", 0x67),
        LX_OBF("dobby", 0x71),
        LX_OBF("lsplant", 0x79),
        LX_OBF("luckypatcher", 0x8B)
    };

    bool found = false;
    while (fgets(line, sizeof(line), f)) {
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
    tv.tv_usec = 90000;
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

// ---- Deep Kernel-Level Root, Mount Namespace, Bootloader & SELinux Detection ----
static bool hasSuspiciousRootMountsNative() {
    const std::string procFiles[] = {
        LX_OBF("/proc/self/mountinfo", 0x2D),
        LX_OBF("/proc/mounts", 0x3F)
    };
    const std::string markers[] = {
        LX_OBF("magisk", 0x1B),
        LX_OBF("kernelsu", 0x29),
        LX_OBF("/data/adb", 0x3B),
        LX_OBF("apatch", 0x4D),
        LX_OBF("zygisk", 0x5F),
        LX_OBF("riru", 0x69),
        LX_OBF("ksu", 0x7B)
    };

    for (const auto& pf : procFiles) {
        FILE* f = fopen(pf.c_str(), "r");
        if (!f) continue;
        char line[512];
        bool hit = false;
        while (fgets(line, sizeof(line), f)) {
            for (char* p = line; *p; ++p) {
                if (*p >= 'A' && *p <= 'Z') *p = static_cast<char>(*p - 'A' + 'a');
            }
            for (const auto& mk : markers) {
                if (strstr(line, mk.c_str()) != nullptr) {
                    hit = true;
                    break;
                }
            }
            if (hit) break;
        }
        fclose(f);
        if (hit) return true;
    }
    return false;
}

static bool isBootloaderOrVerityCompromisedNative() {
    std::string vbs = toLowerAscii(readSysProp(LX_OBF("ro.boot.verifiedbootstate", 0x42)));
    if (!vbs.empty() && vbs != LX_OBF("green", 0x54)) {
        return true;
    }
    if (readSysProp(LX_OBF("ro.boot.flash.locked", 0x66)) == "0") {
        return true;
    }
    std::string vbState = toLowerAscii(readSysProp(LX_OBF("ro.boot.vbmeta.device_state", 0x78)));
    if (!vbState.empty() && vbState == LX_OBF("unlocked", 0x84)) {
        return true;
    }
    std::string verity = toLowerAscii(readSysProp(LX_OBF("ro.boot.veritymode", 0x96)));
    if (!verity.empty() && verity == LX_OBF("disabled", 0xA2)) {
        return true;
    }
    return false;
}

static bool isSelinuxPermissiveNative() {
    std::string enforcePath = LX_OBF("/sys/fs/selinux/enforce", 0x57);
    int fd = open(enforcePath.c_str(), O_RDONLY);
    if (fd < 0) return false;
    char ch = '1';
    ssize_t n = read(fd, &ch, 1);
    close(fd);
    return (n == 1 && ch == '0');
}

static bool hasRootArtifactsNative() {
    const std::string paths[] = {
        LX_OBF("/system/bin/su", 0x19),
        LX_OBF("/system/xbin/su", 0x27),
        LX_OBF("/sbin/su", 0x39),
        LX_OBF("/vendor/bin/su", 0x41),
        LX_OBF("/product/bin/su", 0x4B),
        LX_OBF("/system_ext/bin/su", 0x53),
        LX_OBF("/odm/bin/su", 0x65),
        LX_OBF("/apex/com.android.runtime/bin/su", 0x5D),
        LX_OBF("/system/app/Superuser.apk", 0x67),
        LX_OBF("/data/adb/magisk", 0x6F),
        LX_OBF("/data/adb/ksu", 0x7D),
        LX_OBF("/data/adb/ap", 0x83),
        LX_OBF("/data/adb/modules", 0x8F),
        LX_OBF("/sbin/.magisk", 0x95),
        LX_OBF("/dev/.magisk", 0xA1),
        LX_OBF("/cache/magisk.log", 0xAD)
    };
    for (const auto& p : paths) {
        struct stat st{};
        if (access(p.c_str(), F_OK) == 0 || lstat(p.c_str(), &st) == 0) return true;
    }

    if (hasSuspiciousRootMountsNative()) return true;

    std::string buildTags = toLowerAscii(readSysProp(LX_OBF("ro.build.tags", 0xB5)));
    if (buildTags.find(LX_OBF("test-keys", 0xC1)) != std::string::npos) {
        return true;
    }
    if (readSysProp(LX_OBF("ro.debuggable", 0xCD)) == "1") {
        return true;
    }
    if (readSysProp(LX_OBF("ro.secure", 0xD9)) == "0") {
        return true;
    }
    return false;
}

// ---- Kernel-Level Emulator Detection via __system_property_get ----
static bool isEmulatorNative() {
    if (readSysProp(LX_OBF("ro.kernel.qemu", 0x21)) == "1") return true;
    if (readSysProp(LX_OBF("ro.boot.qemu", 0x33)) == "1") return true;

    std::string hw = toLowerAscii(readSysProp(LX_OBF("ro.hardware", 0x45)));
    if (hw.find(LX_OBF("goldfish", 0x51)) != std::string::npos ||
        hw.find(LX_OBF("ranchu", 0x63)) != std::string::npos ||
        hw.find(LX_OBF("vbox", 0x75)) != std::string::npos ||
        hw.find(LX_OBF("ttvm", 0x87)) != std::string::npos ||
        hw.find(LX_OBF("nox", 0x99)) != std::string::npos) {
        return true;
    }

    std::string fp = toLowerAscii(readSysProp(LX_OBF("ro.build.fingerprint", 0xAB)));
    if (fp.find(LX_OBF("generic/sdk", 0x1D)) != std::string::npos ||
        fp.find(LX_OBF("sdk_gphone", 0x2F)) != std::string::npos ||
        fp.find(LX_OBF("vbox86p", 0x3D)) != std::string::npos) {
        return true;
    }
    return false;
}

// ---- Kernel-Level Active VPN / Tunnel Interface Detection ----
static bool isNetIfaceUp(const std::string& iface) {
    std::string flagsPath = LX_OBF("/sys/class/net/", 0x4E) + iface + LX_OBF("/flags", 0x5C);
    FILE* f = fopen(flagsPath.c_str(), "r");
    if (!f) return false;
    char buf[64];
    bool up = false;
    if (fgets(buf, sizeof(buf), f)) {
        unsigned long flags = strtoul(buf, nullptr, 0);
        // IFF_UP == 0x1
        if ((flags & 0x1UL) != 0) up = true;
    }
    fclose(f);
    return up;
}

static bool hasActiveVpnTunnelNative() {
    const std::string vpnIfaces[] = {
        LX_OBF("tun0", 0x14),
        LX_OBF("tun1", 0x26),
        LX_OBF("ppp0", 0x38),
        LX_OBF("pptp0", 0x4A),
        LX_OBF("wg0", 0x5C),
        LX_OBF("wg1", 0x6E),
        LX_OBF("tap0", 0x7A),
        LX_OBF("tailscale0", 0x8C)
    };
    for (const auto& iface : vpnIfaces) {
        if (isNetIfaceUp(iface)) return true;
    }

    std::string routePath = LX_OBF("/proc/net/route", 0x92);
    FILE* rf = fopen(routePath.c_str(), "r");
    if (rf) {
        char line[256];
        bool routeVpn = false;
        while (fgets(line, sizeof(line), rf)) {
            if (strncmp(line, "tun", 3) == 0 ||
                strncmp(line, "ppp", 3) == 0 ||
                strncmp(line, "wg", 2) == 0 ||
                strncmp(line, "pptp", 4) == 0 ||
                strncmp(line, "tap", 3) == 0) {
                routeVpn = true;
                break;
            }
        }
        fclose(rf);
        if (routeVpn) return true;
    }
    return false;
}

// ---- Little-endian helpers for Direct APK Signing Block v2/v3 Parser ----
static inline uint16_t readLe16(const uint8_t* p) {
    return static_cast<uint16_t>(p[0]) | (static_cast<uint16_t>(p[1]) << 8);
}

static inline uint32_t readLe32(const uint8_t* p) {
    return static_cast<uint32_t>(p[0]) |
           (static_cast<uint32_t>(p[1]) << 8) |
           (static_cast<uint32_t>(p[2]) << 16) |
           (static_cast<uint32_t>(p[3]) << 24);
}

static inline uint64_t readLe64(const uint8_t* p) {
    return static_cast<uint64_t>(readLe32(p)) |
           (static_cast<uint64_t>(readLe32(p + 4)) << 32);
}

static bool preadExact(int fd, void* out, size_t len, off_t offset) {
    uint8_t* dst = static_cast<uint8_t*>(out);
    size_t total = 0;
    while (total < len) {
        ssize_t n = pread(fd, dst + total, len - total, offset + static_cast<off_t>(total));
        if (n <= 0) return false;
        total += static_cast<size_t>(n);
    }
    return true;
}

static bool extractCertFromV2OrV3Block(
    const uint8_t* block,
    size_t blockLen,
    bool isV3,
    const std::string& expectedShaHex
) {
    if (blockLen < 16) return false;
    uint32_t signersLen = readLe32(block);
    if (4ULL + signersLen > blockLen || signersLen < 12) return false;

    const uint8_t* signerPtr = block + 4;
    uint32_t signerLen = readLe32(signerPtr);
    if (4ULL + signerLen > signersLen || signerLen < 12) return false;

    const uint8_t* signedDataWrap = signerPtr + 4;
    uint32_t signedDataLen = readLe32(signedDataWrap);
    if (4ULL + signedDataLen > signerLen || signedDataLen < 8) return false;

    const uint8_t* sd = signedDataWrap + 4;
    size_t sdRem = signedDataLen;

    // 1. Skip digests length-prefixed slice
    uint32_t digestsLen = readLe32(sd);
    if (4ULL + digestsLen > sdRem) return false;
    sd += 4 + digestsLen;
    sdRem -= 4 + digestsLen;

    // 2. Read certificates length-prefixed slice
    if (sdRem < 8) return false;
    uint32_t certsLen = readLe32(sd);
    if (4ULL + certsLen > sdRem || certsLen < 4) return false;

    const uint8_t* certSlice = sd + 4;
    uint32_t firstCertLen = readLe32(certSlice);
    if (4ULL + firstCertLen > certsLen || firstCertLen == 0) return false;

    (void)isV3;
    std::string actualSha = sha256Hex(certSlice + 4, firstCertLen);
    return constantTimeEquals(actualSha, expectedShaHex);
}

/**
 * Directly opens the installed base.apk on disk, verifies `/proc/self/fd/<fd>` was NOT
 * redirected by MT/NP SignatureKiller IO hooks to `/data/user/`, `/data/data/`, or `/sdcard/`,
 * and parses the ZIP End-Of-Central-Directory -> "APK Sig Block 42" -> Scheme v2/v3 X.509 certificate!
 */
static bool verifyApkSigningBlockDirectOnDisk(const std::string& apkPath, const std::string& expectedShaHex) {
    if (apkPath.empty()) return false;
    int fd = open(apkPath.c_str(), O_RDONLY);
    if (fd < 0) return false;

    // Anti-IO-Redirection check via kernel procfs symlink
    char fdLinkPath[64];
    snprintf(fdLinkPath, sizeof(fdLinkPath), "/proc/self/fd/%d", fd);
    char resolvedPath[512];
    ssize_t linkLen = readlink(fdLinkPath, resolvedPath, sizeof(resolvedPath) - 1);
    if (linkLen <= 0) {
        close(fd);
        return false;
    }
    resolvedPath[linkLen] = '\0';
    std::string realPathLower = toLowerAscii(std::string(resolvedPath));

    // MT / NP SignatureKiller hides a copy of the original APK inside app data or sdcard and hooks open()
    if (realPathLower.find(LX_OBF("/data/user/", 0x22)) != std::string::npos ||
        realPathLower.find(LX_OBF("/data/data/", 0x34)) != std::string::npos ||
        realPathLower.find(LX_OBF("/data/user_de/", 0x46)) != std::string::npos ||
        realPathLower.find(LX_OBF("/sdcard/", 0x58)) != std::string::npos ||
        realPathLower.find(LX_OBF("/storage/emulated/", 0x6A)) != std::string::npos) {
        close(fd);
        return false;
    }

    struct stat st{};
    if (fstat(fd, &st) != 0 || st.st_size < 64) {
        close(fd);
        return false;
    }

    off_t fileSize = st.st_size;
    size_t tailSize = (fileSize < 65558) ? static_cast<size_t>(fileSize) : 65558;
    std::vector<uint8_t> tail(tailSize);
    if (!preadExact(fd, tail.data(), tailSize, fileSize - static_cast<off_t>(tailSize))) {
        close(fd);
        return false;
    }

    // Locate ZIP EOCD (0x06054b50) scanning backwards
    ssize_t eocdPos = -1;
    for (ssize_t i = static_cast<ssize_t>(tailSize) - 22; i >= 0; --i) {
        if (readLe32(tail.data() + i) == 0x06054b50U) {
            uint16_t commentLen = readLe16(tail.data() + i + 20);
            if (static_cast<size_t>(i) + 22 + commentLen == tailSize) {
                eocdPos = i;
                break;
            }
        }
    }
    if (eocdPos < 0) {
        close(fd);
        return false;
    }

    uint32_t cdOffset = readLe32(tail.data() + eocdPos + 16);
    if (cdOffset < 32 || static_cast<off_t>(cdOffset) >= fileSize) {
        close(fd);
        return false;
    }

    // Read 24-byte footer of APK Signing Block right before Central Directory
    uint8_t sigFooter[24];
    if (!preadExact(fd, sigFooter, 24, static_cast<off_t>(cdOffset) - 24)) {
        close(fd);
        return false;
    }

    std::string sigMagic = LX_OBF("APK Sig Block 42", 0x7C);
    if (memcmp(sigFooter + 8, sigMagic.data(), 16) != 0) {
        close(fd);
        return false;
    }

    uint64_t sigBlockSize = readLe64(sigFooter);
    if (sigBlockSize < 24 || sigBlockSize > 16ULL * 1024ULL * 1024ULL ||
        sigBlockSize + 8ULL > static_cast<uint64_t>(cdOffset)) {
        close(fd);
        return false;
    }

    off_t sigBlockStart = static_cast<off_t>(static_cast<uint64_t>(cdOffset) - sigBlockSize - 8ULL);
    size_t totalBlockBytes = static_cast<size_t>(sigBlockSize + 8ULL);
    std::vector<uint8_t> sigBlock(totalBlockBytes);
    if (!preadExact(fd, sigBlock.data(), totalBlockBytes, sigBlockStart)) {
        close(fd);
        return false;
    }
    close(fd);

    if (readLe64(sigBlock.data()) != sigBlockSize) {
        return false;
    }

    // Walk ID-value pairs inside [8, totalBlockBytes - 24)
    size_t pairsEnd = totalBlockBytes - 24;
    size_t pos = 8;
    bool verified = false;

    while (pos + 12 <= pairsEnd) {
        uint64_t pairLen = readLe64(sigBlock.data() + pos);
        pos += 8;
        if (pairLen < 4 || pos + pairLen > pairsEnd) break;

        uint32_t pairId = readLe32(sigBlock.data() + pos);
        const uint8_t* valPtr = sigBlock.data() + pos + 4;
        size_t valLen = static_cast<size_t>(pairLen - 4);

        // APK Signature Scheme v2 = 0x7109871a, Scheme v3 = 0xf05368c0
        if (pairId == 0x7109871aU) {
            if (extractCertFromV2OrV3Block(valPtr, valLen, false, expectedShaHex)) {
                verified = true;
                break;
            }
        } else if (pairId == 0xf05368c0U) {
            if (extractCertFromV2OrV3Block(valPtr, valLen, true, expectedShaHex)) {
                verified = true;
                break;
            }
        }
        pos += static_cast<size_t>(pairLen);
    }

    return verified;
}

static bool hasInjectedKillerClasses(JNIEnv* env) {
    const std::string badClasses[] = {
        LX_OBF("bin/mt/signature/KillerApplication", 0x15),
        LX_OBF("cc/binmt/signature/PmsHookApplication", 0x27),
        LX_OBF("de/robv/android/xposed/XposedBridge", 0x39),
        LX_OBF("com/swift/sandhook/SandHook", 0x4B),
        LX_OBF("top/niunaijun/blackbox/BlackBoxCore", 0x5D)
    };
    for (const auto& clsName : badClasses) {
        jclass found = env->FindClass(clsName.c_str());
        if (env->ExceptionCheck()) {
            env->ExceptionClear();
        }
        if (found != nullptr) {
            env->DeleteLocalRef(found);
            return true;
        }
    }
    return false;
}

// ---- Verify Package Name, Application Class, PackageManager Cert & Disk APK v2 Block ----
static bool verifyApkSignatureAndPackage(JNIEnv* env, jobject context) {
    if (!context) return false;
    if (hasInjectedKillerClasses(env)) return false;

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

    // 2. Application class integrity check: blocks KillerApplication / proxy Application wrappers
    jmethodID getAppCtx = env->GetMethodID(ctxClass, "getApplicationContext", "()Landroid/content/Context;");
    jobject appObj = getAppCtx ? env->CallObjectMethod(context, getAppCtx) : context;
    if (env->ExceptionCheck()) {
        env->ExceptionClear();
        appObj = context;
    }
    if (appObj) {
        jclass appCls = env->GetObjectClass(appObj);
        jclass classCls = env->FindClass("java/lang/Class");
        jmethodID getNameMid = env->GetMethodID(classCls, "getName", "()Ljava/lang/String;");
        jstring clsNameStr = static_cast<jstring>(env->CallObjectMethod(appCls, getNameMid));
        if (clsNameStr) {
            const char* cn = env->GetStringUTFChars(clsNameStr, nullptr);
            std::string appClassName(cn ? cn : "");
            env->ReleaseStringUTFChars(clsNameStr, cn);
            std::string expectedAppCls = LX_OBF("com.learnix.app.LearnixApplication", 0x77);
            if (!constantTimeEquals(appClassName, expectedAppCls)) {
                return false;
            }
        }
    }

    // Expected Learnix Release Keystore SHA-256 (obfuscated in .so)
    // 00:96:7F:75:FA:CD:92:DD:AC:C9:43:D1:22:9A:05:25:79:26:D8:82:16:2D:92:A1:E5:2A:0A:6F:50:5C:12:77
    std::string expectedReleaseSha = LX_OBF(
        "00967f75facd92ddacc943d1229a05257926d882162d92a1e52a0a6f505c1277",
        0x91
    );

    // 3. Direct Disk APK Signing Block v2/v3 Verification on ApplicationInfo.sourceDir
    jmethodID getAppInfo = env->GetMethodID(ctxClass, "getApplicationInfo", "()Landroid/content/pm/ApplicationInfo;");
    jobject appInfo = getAppInfo ? env->CallObjectMethod(context, getAppInfo) : nullptr;
    if (env->ExceptionCheck() || !appInfo) {
        env->ExceptionClear();
        return false;
    }
    jclass appInfoCls = env->GetObjectClass(appInfo);
    jfieldID sourceDirField = env->GetFieldID(appInfoCls, "sourceDir", "Ljava/lang/String;");
    jstring sourceDirStr = sourceDirField
        ? static_cast<jstring>(env->GetObjectField(appInfo, sourceDirField))
        : nullptr;
    if (!sourceDirStr) return false;
    const char* srcChars = env->GetStringUTFChars(sourceDirStr, nullptr);
    std::string apkDiskPath(srcChars ? srcChars : "");
    env->ReleaseStringUTFChars(sourceDirStr, srcChars);

    if (!verifyApkSigningBlockDirectOnDisk(apkDiskPath, expectedReleaseSha)) {
        return false;
    }

    // 4. Cross-check PackageManager signatures to ensure PM & disk APK agree
    jmethodID getPm = env->GetMethodID(ctxClass, "getPackageManager", "()Landroid/content/pm/PackageManager;");
    jobject pm = env->CallObjectMethod(context, getPm);
    if (!pm) return false;

    jclass pmClass = env->GetObjectClass(pm);
    jmethodID getPkgInfo = env->GetMethodID(
        pmClass,
        "getPackageInfo",
        "(Ljava/lang/String;I)Landroid/content/pm/PackageInfo;"
    );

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

// ---- Check Android ConnectivityManager VPN & System HTTP Proxy via JNI ----
static int detectJavaVpnAndProxyMask(JNIEnv* env, jobject context) {
    int mask = 0;
    if (hasActiveVpnTunnelNative()) {
        mask |= 1; // bit 0: kernel tun/wg/ppp VPN tunnel
    }

    // Check System.getProperty("http.proxyHost") / "https.proxyHost"
    jclass sysCls = env->FindClass("java/lang/System");
    if (sysCls) {
        jmethodID getProp = env->GetStaticMethodID(
            sysCls, "getProperty", "(Ljava/lang/String;)Ljava/lang/String;");
        if (getProp) {
            jstring k1 = env->NewStringUTF(LX_OBF("http.proxyHost", 0x3C).c_str());
            jstring v1 = static_cast<jstring>(env->CallStaticObjectMethod(sysCls, getProp, k1));
            if (env->ExceptionCheck()) env->ExceptionClear();
            if (v1 && env->GetStringUTFLength(v1) > 0) {
                mask |= 4; // bit 2: HTTP proxy configured
            }
            if (k1) env->DeleteLocalRef(k1);
            if (v1) env->DeleteLocalRef(v1);
        }
    }

    if (!context) return mask;
    jclass ctxCls = env->GetObjectClass(context);
    if (!ctxCls) return mask;

    jmethodID getSysSvc = env->GetMethodID(
        ctxCls, "getSystemService", "(Ljava/lang/String;)Ljava/lang/Object;");
    if (!getSysSvc) return mask;

    jstring connKey = env->NewStringUTF(LX_OBF("connectivity", 0x4D).c_str());
    jobject cm = env->CallObjectMethod(context, getSysSvc, connKey);
    if (connKey) env->DeleteLocalRef(connKey);
    if (env->ExceptionCheck() || !cm) {
        env->ExceptionClear();
        return mask;
    }

    jclass cmCls = env->GetObjectClass(cm);
    jmethodID getActiveNet = env->GetMethodID(cmCls, "getActiveNetwork", "()Landroid/net/Network;");
    jmethodID getNetCaps = env->GetMethodID(
        cmCls, "getNetworkCapabilities", "(Landroid/net/Network;)Landroid/net/NetworkCapabilities;");
    if (getActiveNet && getNetCaps) {
        jobject activeNet = env->CallObjectMethod(cm, getActiveNet);
        if (env->ExceptionCheck()) {
            env->ExceptionClear();
            activeNet = nullptr;
        }
        if (activeNet) {
            jobject caps = env->CallObjectMethod(cm, getNetCaps, activeNet);
            if (env->ExceptionCheck()) {
                env->ExceptionClear();
                caps = nullptr;
            }
            if (caps) {
                jclass capsCls = env->GetObjectClass(caps);
                jmethodID hasTransport = env->GetMethodID(capsCls, "hasTransport", "(I)Z");
                if (hasTransport) {
                    // NetworkCapabilities.TRANSPORT_VPN == 4
                    jboolean isVpn = env->CallBooleanMethod(caps, hasTransport, 4);
                    if (env->ExceptionCheck()) env->ExceptionClear();
                    if (isVpn == JNI_TRUE) {
                        mask |= 2; // bit 1: Android TRANSPORT_VPN
                    }
                }
            }
        }
    }

    jmethodID getDefProxy = env->GetMethodID(cmCls, "getDefaultProxy", "()Landroid/net/ProxyInfo;");
    if (getDefProxy) {
        jobject proxyObj = env->CallObjectMethod(cm, getDefProxy);
        if (env->ExceptionCheck()) {
            env->ExceptionClear();
            proxyObj = nullptr;
        }
        if (proxyObj != nullptr) {
            mask |= 4; // bit 2: Active default network proxy
        }
    }

    return mask;
}

static int computeRuntimeIntegrityFlags(JNIEnv* env, jobject context) {
    int netMask = detectJavaVpnAndProxyMask(env, context);
    int flags = netMask; // bits 0..2: kernel VPN (1), TRANSPORT_VPN (2), HTTP Proxy (4)
    if (hasRootArtifactsNative()) flags |= 8;                   // bit 3: su / magisk / ksu /apatch / test-keys
    if (isEmulatorNative()) flags |= 16;                        // bit 4: qemu / emulator
    if (isDebuggerAttachedNative()) flags |= 32;                // bit 5: TracerPid
    if (hasSuspiciousLibrariesInMemory()) flags |= 64;          // bit 6: Frida/Xposed/Zygisk/SignatureKiller
    if (isBootloaderOrVerityCompromisedNative()) flags |= 256;  // bit 8: unlocked bootloader / non-green verified boot
    if (isSelinuxPermissiveNative()) flags |= 512;              // bit 9: SELinux permissive
    return flags;
}

static std::string jsonEscape(const std::string& in) {
    std::string out;
    out.reserve(in.size() + 8);
    for (char c : in) {
        if (c == '"' || c == '\\') {
            out.push_back('\\');
            out.push_back(c);
        } else if (static_cast<unsigned char>(c) >= 0x20) {
            out.push_back(c);
        }
    }
    return out;
}

static std::string deriveSegmentedMasterSecret(uint8_t domainTag) {
    // Multi-shard obfuscated native root material (never exists as a single string in .rodata)
    std::string s1 = LX_OBF("lx9_cH1p_tE3_", 0x37);
    std::string s2 = LX_OBF("v29_S0c_sE4l_", 0x6B);
    std::string s3 = LX_OBF("8e4a1d7c92b0f53a", 0x9F);
    std::string raw = s1 + s2 + s3 + ":" + std::to_string(static_cast<int>(domainTag));
    return sha256Hex(reinterpret_cast<const uint8_t*>(raw.data()), raw.size());
}

static std::atomic<bool> g_watchdogStarted{false};
static std::atomic<bool> g_verifiedOk{false};

static void* watchdogLoop(void*) {
    while (true) {
        sleep(6);
        if (isDebuggerAttachedNative() ||
            hasSuspiciousLibrariesInMemory() ||
            isFridaPortOpen() ||
            hasRootArtifactsNative() ||
            isBootloaderOrVerityCompromisedNative() ||
            isSelinuxPermissiveNative()) {
            g_verifiedOk.store(false);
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
    bool sigValid = verifyApkSignatureAndPackage(env, context);
    bool debugger = isDebuggerAttachedNative();
    bool hooked = hasSuspiciousLibrariesInMemory();
    bool fridaPort = isFridaPortOpen();
    bool rooted = hasRootArtifactsNative();
    bool bootUnlocked = isBootloaderOrVerityCompromisedNative();
    bool selinuxPerm = isSelinuxPermissiveNative();
    bool emulator = isEmulatorNative();
    bool cloneProfile = (getAndroidUserSlotNative() != 0);

    if (!isDebugBuild) {
        if (!sigValid || debugger || hooked || fridaPort || rooted || bootUnlocked || selinuxPerm || emulator || cloneProfile) {
            g_verifiedOk.store(false);
            terminateCompromisedProcess();
            return JNI_FALSE;
        }
        startWatchdogOnce();
    } else {
        if (hooked) {
            g_verifiedOk.store(false);
            terminateCompromisedProcess();
            return JNI_FALSE;
        }
    }

    g_verifiedOk.store(true);
    return JNI_TRUE;
}

JNIEXPORT jint JNICALL
Java_com_learnix_app_LearnixNativeCore_nativeGetThreatFlags(
    JNIEnv* env,
    jclass /* clazz */
) {
    int flags = computeRuntimeIntegrityFlags(env, nullptr);
    if (isFridaPortOpen()) flags |= 128;
    return static_cast<jint>(flags);
}

JNIEXPORT jint JNICALL
Java_com_learnix_app_LearnixNativeCore_nativeGetAndroidUserSlot(
    JNIEnv* /* env */,
    jclass /* clazz */
) {
    return static_cast<jint>(getAndroidUserSlotNative());
}

JNIEXPORT jboolean JNICALL
Java_com_learnix_app_LearnixNativeCore_nativeIsVpnOrProxyActive(
    JNIEnv* env,
    jclass /* clazz */,
    jobject context
) {
    int mask = detectJavaVpnAndProxyMask(env, context);
    return (mask != 0) ? JNI_TRUE : JNI_FALSE;
}

JNIEXPORT jstring JNICALL
Java_com_learnix_app_LearnixNativeCore_nativeGetApiBaseUrl(
    JNIEnv* env,
    jclass /* clazz */
) {
    std::string url = LX_OBF("https://learnix.krishnodiaraisaobayedhighschool.site/api", 0xA7);
    return env->NewStringUTF(url.c_str());
}

JNIEXPORT jstring JNICALL
Java_com_learnix_app_LearnixNativeCore_nativeGetUpdateWebsiteUrl(
    JNIEnv* env,
    jclass /* clazz */
) {
    std::string url = LX_OBF("https://learnix.krishnodiaraisaobayedhighschool.site/download-app", 0xB3);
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

    std::string nativeKey = LX_OBF("lx_n4t1v3_c0r3_s34l_2026_v1_9f8a7c6b", 0xC5);
    std::string sig = hmacSha256Hex(nativeKey, payload);
    return env->NewStringUTF(sig.c_str());
}

/**
 * Seals every Android API request with kernel-measured UID slot + VPN/Proxy/Root/Hook flags
 * so modified APKs, stripped .so builds, or spoofed HTTP clients are rejected 403 by the backend.
 * Returns: "<state>|<hmacHex>"
 */
JNIEXPORT jstring JNICALL
Java_com_learnix_app_LearnixNativeCore_nativeSealRequestV2(
    JNIEnv* env,
    jclass /* clazz */,
    jobject context,
    jstring methodStr,
    jstring pathStr,
    jstring tsStr,
    jstring nonceStr,
    jint versionCode
) {
    if (!g_verifiedOk.load()) {
        terminateCompromisedProcess();
    }

    auto readJStr = [&](jstring js) -> std::string {
        if (!js) return "";
        const char* p = env->GetStringUTFChars(js, nullptr);
        std::string s(p ? p : "");
        if (p) env->ReleaseStringUTFChars(js, p);
        return s;
    };

    std::string method = readJStr(methodStr);
    std::string path = readJStr(pathStr);
    std::string ts = readJStr(tsStr);
    std::string nonce = readJStr(nonceStr);

    int userSlot = getAndroidUserSlotNative();
    int flags = computeRuntimeIntegrityFlags(env, context);

    std::string state = "v=2;u=" + std::to_string(userSlot) + ";f=" + std::to_string(flags);
    std::string msg = "LXREQ2:" + method + ":" + path + ":" + ts + ":" + nonce + ":" +
                      std::to_string(static_cast<int>(versionCode)) + ":" + state;

    std::string reqSecret = deriveSegmentedMasterSecret(0x21);
    std::string sig = hmacSha256Hex(reqSecret, msg);
    std::string combined = state + "|" + sig;
    return env->NewStringUTF(combined.c_str());
}

/**
 * Builds an AES-256-CTR + Encrypt-then-HMAC-SHA256 Chip-Level Hardware Identity Envelope.
 * Combines TEE Widevine DeviceUniqueId (cross-user-profile, cross-reinstall persistent) with
 * C++ __system_property_get SoC & Verified Boot VBMeta hardware digests + kernel UID slot + VPN/Root flags.
 */
JNIEXPORT jstring JNICALL
Java_com_learnix_app_LearnixNativeCore_nativeBuildChipEnvelope(
    JNIEnv* env,
    jclass /* clazz */,
    jobject context,
    jbyteArray widevineIdBytes,
    jstring challengeStr,
    jstring deviceKeyHashStr
) {
    if (!g_verifiedOk.load()) {
        terminateCompromisedProcess();
    }

    std::string wvHex;
    if (widevineIdBytes) {
        jsize wvLen = env->GetArrayLength(widevineIdBytes);
        jbyte* wvRaw = env->GetByteArrayElements(widevineIdBytes, nullptr);
        if (wvRaw && wvLen > 0) {
            wvHex = toHex(reinterpret_cast<const uint8_t*>(wvRaw), static_cast<size_t>(wvLen));
        }
        if (wvRaw) env->ReleaseByteArrayElements(widevineIdBytes, wvRaw, JNI_ABORT);
    }

    auto readJStr = [&](jstring js) -> std::string {
        if (!js) return "";
        const char* p = env->GetStringUTFChars(js, nullptr);
        std::string s(p ? p : "");
        if (p) env->ReleaseStringUTFChars(js, p);
        return s;
    };

    std::string challenge = readJStr(challengeStr);
    std::string deviceKeyHash = readJStr(deviceKeyHashStr);

    std::string socMfg = readSysProp(LX_OBF("ro.soc.manufacturer", 0x1A));
    std::string socModel = readSysProp(LX_OBF("ro.soc.model", 0x2C));
    std::string boardPlatform = readSysProp(LX_OBF("ro.board.platform", 0x3E));
    std::string hardware = readSysProp(LX_OBF("ro.hardware", 0x48));
    std::string prodBoard = readSysProp(LX_OBF("ro.product.board", 0x5A));
    std::string vbmetaDigest = readSysProp(LX_OBF("ro.boot.vbmeta.digest", 0x6C));
    std::string bootDevice = readSysProp(LX_OBF("ro.boot.bootdevice", 0x7E));
    std::string buildFp = readSysProp(LX_OBF("ro.build.fingerprint", 0x8A));
    std::string brand = readSysProp(LX_OBF("ro.product.brand", 0x9C));
    std::string device = readSysProp(LX_OBF("ro.product.device", 0xAE));

    long physPages = sysconf(_SC_PHYS_PAGES);
    long cpuCores = sysconf(_SC_NPROCESSORS_CONF);
    int userSlot = getAndroidUserSlotNative();
    int flags = computeRuntimeIntegrityFlags(env, context);

    std::string json = "{";
    json += "\"wv\":\"" + jsonEscape(wvHex) + "\",";
    json += "\"ch\":\"" + jsonEscape(challenge) + "\",";
    json += "\"dk\":\"" + jsonEscape(deviceKeyHash) + "\",";
    json += "\"sm\":\"" + jsonEscape(socMfg + ":" + socModel) + "\",";
    json += "\"bp\":\"" + jsonEscape(boardPlatform + ":" + hardware + ":" + prodBoard) + "\",";
    json += "\"vb\":\"" + jsonEscape(vbmetaDigest) + "\",";
    json += "\"bd\":\"" + jsonEscape(bootDevice) + "\",";
    json += "\"fp\":\"" + jsonEscape(buildFp) + "\",";
    json += "\"dv\":\"" + jsonEscape(brand + ":" + device) + "\",";
    json += "\"mem\":" + std::to_string(physPages > 0 ? physPages : 0) + ",";
    json += "\"cpu\":" + std::to_string(cpuCores > 0 ? cpuCores : 0) + ",";
    json += "\"slot\":" + std::to_string(userSlot) + ",";
    json += "\"fl\":" + std::to_string(flags);
    json += "}";

    std::string encSeedHex = deriveSegmentedMasterSecret(0x42);
    uint8_t aesKey[32];
    sha256Bytes(reinterpret_cast<const uint8_t*>(encSeedHex.data()), encSeedHex.size(), aesKey);

    uint8_t iv[16];
    if (!fillRandomBytes(iv, sizeof(iv))) {
        std::string fallbackIv = sha256Hex(
            reinterpret_cast<const uint8_t*>(challenge.data()), challenge.size());
        memcpy(iv, fallbackIv.data(), 16);
    }

    std::vector<uint8_t> cipher = aes256CtrCrypt(
        aesKey,
        iv,
        reinterpret_cast<const uint8_t*>(json.data()),
        json.size()
    );
    memset(aesKey, 0, sizeof(aesKey));

    std::string ivHex = toHex(iv, sizeof(iv));
    std::string cipherHex = toHex(cipher.data(), cipher.size());
    std::string macSecret = deriveSegmentedMasterSecret(0x79);
    std::string macInput = "LXCHIP1." + ivHex + "." + cipherHex;
    std::string macHex = hmacSha256Hex(macSecret, macInput);

    std::string envelope = macInput + "." + macHex;
    return env->NewStringUTF(envelope.c_str());
}

} // extern "C"
