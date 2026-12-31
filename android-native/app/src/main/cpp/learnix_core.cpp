#include <jni.h>
#include <stdint.h>
#include <stdlib.h>
#include <string.h>
#include <stdio.h>
#include <unistd.h>
#include <signal.h>
#include <pthread.h>
#include <dlfcn.h>
#include <sys/stat.h>
#include <sys/socket.h>
#include <sys/syscall.h>
#include <sys/system_properties.h>
#include <netinet/in.h>
#include <arpa/inet.h>
#include <fcntl.h>
#include <string>
#include <vector>
#include <atomic>

// ============================================================================
// Learnix Hardened Native Security & Chip-Level Crypto Core (liblearnix_core.so)
// Release: v1.0.53 (Compiled VersionCode = 54)
//
// Defense-in-Depth Architecture:
// 1. Direct Inline-Assembly Linux Kernel Syscalls (aarch64 / arm / x86_64):
//    Bypasses libc PLT/GOT and Frida Interceptor hooks on open/fopen/read/pread/
//    readlink/access/close/kill/_exit.
// 2. Cryptographic Disk APK Certificate Key Coupling (Anti-NOP-Patch):
//    Extracts the raw X.509 certificate SHA-256 directly from the kernel-verified
//    disk `base.apk` ("APK Sig Block 42" v2/v3, cross-checked against `/proc/self/maps`
//    mapped base.apk path to defeat MT/NP SignatureKiller & IO-redirect) and feeds the
//    measured 64-char hex digest directly into `deriveSegmentedMasterSecret()`.
//    Even if every kill/branch in `.so` is NOP-patched, a modified APK derives the
//    wrong HMAC/AES keys and is rejected 100% by the backend!
// 3. Multi-Thread TracerPid & Task Status Scan (`/proc/self/task/<tid>/status`),
//    `/proc/self/fd` Injection Symlink Scan, Deep `/proc/self/maps` + Anonymous `rwxp`
//    Scan, Function Prologue Inline-Hook Trampoline Detector (ARM64/x86_64), and
//    `.text` Code Segment SHA-256 Self-Integrity Watchdog.
// 4. Compiled VersionCode (54) Cryptographic Binding (`v=3;vc=54;u=<slot>;f=<flags>` / `LXREQ3`)
//    so `X-Learnix-App-Version` can never be spoofed to bypass mandatory updates.
// ============================================================================

namespace {

static constexpr int LX_COMPILED_VERSION_CODE = 57;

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

// ============================================================================
// Direct Linux Kernel Syscall Primitives (Defeats libc / PLT / GOT / Frida Hooks)
// ============================================================================
#ifndef AT_FDCWD
#define AT_FDCWD (-100)
#endif

struct LxLinuxDirent64 {
    uint64_t d_ino;
    int64_t d_off;
    unsigned short d_reclen;
    unsigned char d_type;
    char d_name[1];
};

#if defined(__aarch64__)
static inline long lx_raw_syscall6(long n, long a0, long a1, long a2, long a3, long a4, long a5) {
    register long x8 __asm__("x8") = n;
    register long x0 __asm__("x0") = a0;
    register long x1 __asm__("x1") = a1;
    register long x2 __asm__("x2") = a2;
    register long x3 __asm__("x3") = a3;
    register long x4 __asm__("x4") = a4;
    register long x5 __asm__("x5") = a5;
    __asm__ __volatile__(
        "svc #0"
        : "+r"(x0)
        : "r"(x8), "r"(x1), "r"(x2), "r"(x3), "r"(x4), "r"(x5)
        : "memory", "cc"
    );
    return x0;
}
#elif defined(__arm__)
static inline long lx_raw_syscall6(long n, long a0, long a1, long a2, long a3, long a4, long a5) {
    register long r7 __asm__("r7") = n;
    register long r0 __asm__("r0") = a0;
    register long r1 __asm__("r1") = a1;
    register long r2 __asm__("r2") = a2;
    register long r3 __asm__("r3") = a3;
    register long r4 __asm__("r4") = a4;
    register long r5 __asm__("r5") = a5;
    __asm__ __volatile__(
        "svc #0"
        : "+r"(r0)
        : "r"(r7), "r"(r1), "r"(r2), "r"(r3), "r"(r4), "r"(r5)
        : "memory", "cc"
    );
    return r0;
}
#elif defined(__x86_64__)
static inline long lx_raw_syscall6(long n, long a0, long a1, long a2, long a3, long a4, long a5) {
    long ret;
    register long r10 __asm__("r10") = a3;
    register long r8 __asm__("r8") = a4;
    register long r9 __asm__("r9") = a5;
    __asm__ __volatile__(
        "syscall"
        : "=a"(ret)
        : "a"(n), "D"(a0), "S"(a1), "d"(a2), "r"(r10), "r"(r8), "r"(r9)
        : "rcx", "r11", "memory", "cc"
    );
    return ret;
}
#else
static inline long lx_raw_syscall6(long n, long a0, long a1, long a2, long a3, long a4, long a5) {
    return syscall(n, a0, a1, a2, a3, a4, a5);
}
#endif

static inline int lx_sys_openat(const char* path, int flags) {
    return static_cast<int>(lx_raw_syscall6(
        __NR_openat,
        AT_FDCWD,
        reinterpret_cast<long>(path),
        flags,
        0,
        0,
        0
    ));
}

static inline ssize_t lx_sys_read(int fd, void* buf, size_t len) {
    return static_cast<ssize_t>(lx_raw_syscall6(
        __NR_read,
        fd,
        reinterpret_cast<long>(buf),
        static_cast<long>(len),
        0,
        0,
        0
    ));
}

static inline int lx_sys_close(int fd) {
    return static_cast<int>(lx_raw_syscall6(__NR_close, fd, 0, 0, 0, 0, 0));
}

static inline ssize_t lx_sys_readlinkat(const char* path, char* buf, size_t bufsiz) {
    return static_cast<ssize_t>(lx_raw_syscall6(
        __NR_readlinkat,
        AT_FDCWD,
        reinterpret_cast<long>(path),
        reinterpret_cast<long>(buf),
        static_cast<long>(bufsiz),
        0,
        0
    ));
}

static inline int lx_sys_faccessat(const char* path, int mode) {
    return static_cast<int>(lx_raw_syscall6(
        __NR_faccessat,
        AT_FDCWD,
        reinterpret_cast<long>(path),
        mode,
        0,
        0,
        0
    ));
}

static inline long lx_sys_getdents64(int fd, void* dirp, size_t count) {
    return lx_raw_syscall6(
        __NR_getdents64,
        fd,
        reinterpret_cast<long>(dirp),
        static_cast<long>(count),
        0,
        0,
        0
    );
}

static inline ssize_t lx_sys_pread64(int fd, void* buf, size_t count, off_t offset) {
#if defined(__aarch64__) || defined(__x86_64__)
    return static_cast<ssize_t>(lx_raw_syscall6(
        __NR_pread64,
        fd,
        reinterpret_cast<long>(buf),
        static_cast<long>(count),
        static_cast<long>(offset),
        0,
        0
    ));
#else
    return pread(fd, buf, count, offset);
#endif
}

[[noreturn]] static inline void lx_sys_force_die() {
    long pid = lx_raw_syscall6(__NR_getpid, 0, 0, 0, 0, 0, 0);
    if (pid > 0) {
        lx_raw_syscall6(__NR_kill, pid, SIGKILL, 0, 0, 0, 0);
    }
    lx_raw_syscall6(__NR_exit_group, 137, 0, 0, 0, 0, 0);
    __builtin_trap();
}

// ---- libc-free ASCII Lowercase & Substring Search (Defeats strstr/strcmp hooks) ----
static inline char lxToLowerChar(char c) {
    return (c >= 'A' && c <= 'Z') ? static_cast<char>(c - 'A' + 'a') : c;
}

static std::string toLowerAscii(std::string s) {
    for (char& c : s) {
        c = lxToLowerChar(c);
    }
    return s;
}

static bool lxContainsLower(const char* hay, size_t hayLen, const std::string& needleLower) {
    const size_t nLen = needleLower.size();
    if (nLen == 0 || hayLen < nLen) return false;
    const char first = needleLower[0];
    const size_t limit = hayLen - nLen;
    for (size_t i = 0; i <= limit; ++i) {
        if (lxToLowerChar(hay[i]) == first) {
            bool match = true;
            for (size_t j = 1; j < nLen; ++j) {
                if (lxToLowerChar(hay[i + j]) != needleLower[j]) {
                    match = false;
                    break;
                }
            }
            if (match) return true;
        }
    }
    return false;
}

static bool readTextViaRawSyscall(const std::string& path, std::string& out, size_t maxBytes = 524288) {
    out.clear();
    int fd = lx_sys_openat(path.c_str(), O_RDONLY);
    if (fd < 0) return false;
    char chunk[4096];
    while (out.size() < maxBytes) {
        ssize_t n = lx_sys_read(fd, chunk, sizeof(chunk));
        if (n <= 0) break;
        out.append(chunk, static_cast<size_t>(n));
    }
    lx_sys_close(fd);
    return !out.empty();
}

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

// ---- Self-Contained AES-256-CTR (for Chip-Level Hardware & Opaque API Envelopes) ----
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
        for (int c = 15; c >= 0; --c) {
            if (++counter[c] != 0) break;
        }
    }
    memset(roundKeys, 0, sizeof(roundKeys));
    return out;
}

static bool fillRandomBytes(uint8_t* buf, size_t len) {
    std::string urand = LX_OBF("/dev/urandom", 0x5E);
    int fd = lx_sys_openat(urand.c_str(), O_RDONLY);
    if (fd < 0) return false;
    size_t got = 0;
    while (got < len) {
        ssize_t r = lx_sys_read(fd, buf + got, len - got);
        if (r <= 0) break;
        got += static_cast<size_t>(r);
    }
    lx_sys_close(fd);
    return got == len;
}

// ============================================================================
// Global Anti-Tamper Cryptographic Poison & Measured Disk Cert State
// ============================================================================
static std::atomic<bool> g_watchdogStarted{false};
static std::atomic<bool> g_verifiedOk{false};
static std::atomic<uint32_t> g_cryptoPoisonMask{0};
static pthread_mutex_t g_certMutex = PTHREAD_MUTEX_INITIALIZER;
static std::string g_measuredDiskCertSha256; // Populated ONLY from raw disk APK Sig Block 42
static std::string g_baselineTextHash;
static uintptr_t g_selfTextStart = 0;
static uintptr_t g_selfTextEnd = 0;

static void setMeasuredDiskCertSha(const std::string& sha) {
    pthread_mutex_lock(&g_certMutex);
    g_measuredDiskCertSha256 = sha;
    pthread_mutex_unlock(&g_certMutex);
}

static std::string getMeasuredDiskCertSha() {
    pthread_mutex_lock(&g_certMutex);
    std::string copy = g_measuredDiskCertSha256;
    pthread_mutex_unlock(&g_certMutex);
    return copy;
}

// Hardened Kill Switch: poisons cryptographic key derivation FIRST (so even NOP-ing the syscall
// destroys every subsequent backend HMAC/AES key!), then invokes raw kernel SIGKILL + exit_group.
static void terminateCompromisedProcess() {
    g_cryptoPoisonMask.fetch_or(0xDEAD1337u);
    g_verifiedOk.store(false);
    lx_sys_force_die();
}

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

// ---- Multi-User / Work Profile / Clone App Slot (Owner Profile MUST be 0) ----
static int getAndroidUserSlotNative() {
    long uid = lx_raw_syscall6(__NR_getuid, 0, 0, 0, 0, 0, 0);
    if (uid < 0) uid = static_cast<long>(getuid());
    return static_cast<int>(static_cast<unsigned long>(uid) / 100000ul);
}

// ---- Check TracerPid & Tracing Stop State inside a /proc status buffer ----
static bool isStatusTextTraced(const std::string& statusBuf) {
    const std::string tracerKey = LX_OBF("tracerpid:", 0x2B);
    const std::string stateKey = LX_OBF("state:", 0x3D);
    size_t pos = 0;
    while (pos < statusBuf.size()) {
        size_t eol = statusBuf.find('\n', pos);
        if (eol == std::string::npos) eol = statusBuf.size();
        const char* linePtr = statusBuf.data() + pos;
        size_t lineLen = eol - pos;

        if (lineLen > tracerKey.size() && lxContainsLower(linePtr, tracerKey.size(), tracerKey)) {
            size_t p = tracerKey.size();
            while (p < lineLen && (linePtr[p] == ' ' || linePtr[p] == '\t')) ++p;
            int pid = 0;
            while (p < lineLen && linePtr[p] >= '0' && linePtr[p] <= '9') {
                pid = pid * 10 + (linePtr[p] - '0');
                ++p;
            }
            if (pid != 0) return true;
        } else if (lineLen > stateKey.size() && lxContainsLower(linePtr, stateKey.size(), stateKey)) {
            size_t p = stateKey.size();
            while (p < lineLen && (linePtr[p] == ' ' || linePtr[p] == '\t')) ++p;
            if (p < lineLen && (linePtr[p] == 'T' || linePtr[p] == 't')) {
                if (lxContainsLower(linePtr + p, lineLen - p, LX_OBF("tracing", 0x4F))) {
                    return true;
                }
            }
        }
        pos = eol + 1;
    }
    return false;
}

// ---- Multi-Thread Anti-Debug: Inspect /proc/self/status AND /proc/self/task/<tid>/status ----
static bool isDebuggerAttachedNative() {
    std::string selfStatus;
    if (readTextViaRawSyscall(LX_OBF("/proc/self/status", 0x41), selfStatus, 16384)) {
        if (isStatusTextTraced(selfStatus)) return true;
    }

    std::string taskDir = LX_OBF("/proc/self/task", 0x52);
    int dirFd = lx_sys_openat(taskDir.c_str(), O_RDONLY | O_DIRECTORY);
    if (dirFd >= 0) {
        uint8_t dentBuf[2048];
        std::string statusSuffix = LX_OBF("/status", 0x64);
        bool threadTraced = false;
        while (!threadTraced) {
            long nread = lx_sys_getdents64(dirFd, dentBuf, sizeof(dentBuf));
            if (nread <= 0) break;
            long bpos = 0;
            while (bpos < nread) {
                auto* d = reinterpret_cast<LxLinuxDirent64*>(dentBuf + bpos);
                if (d->d_reclen == 0) break;
                const char* name = d->d_name;
                if (name[0] >= '1' && name[0] <= '9') {
                    std::string tidStatusPath = taskDir + "/" + std::string(name) + statusSuffix;
                    std::string tidBuf;
                    if (readTextViaRawSyscall(tidStatusPath, tidBuf, 8192) && isStatusTextTraced(tidBuf)) {
                        threadTraced = true;
                        break;
                    }
                }
                bpos += d->d_reclen;
            }
        }
        lx_sys_close(dirFd);
        if (threadTraced) return true;
    }
    return false;
}

// ---- Scan /proc/self/fd/* via raw readlinkat for Frida / Magisk / Hook descriptors ----
static bool hasSuspiciousOpenFdsNative() {
    std::string fdBase = LX_OBF("/proc/self/fd/", 0x33);
    const std::string badTargets[] = {
        LX_OBF("frida", 0x17),
        LX_OBF("linjector", 0x25),
        LX_OBF("gum-js", 0x39),
        LX_OBF("magisk", 0x4B),
        LX_OBF("kernelsu", 0x5D),
        LX_OBF("lsposed", 0x6F),
        LX_OBF("edxposed", 0x71),
        LX_OBF("signaturekiller", 0x83)
    };
    char linkTarget[512];
    for (int fd = 3; fd < 160; ++fd) {
        std::string p = fdBase + std::to_string(fd);
        ssize_t len = lx_sys_readlinkat(p.c_str(), linkTarget, sizeof(linkTarget) - 1);
        if (len <= 0) continue;
        linkTarget[len] = '\0';
        for (const auto& needle : badTargets) {
            if (lxContainsLower(linkTarget, static_cast<size_t>(len), needle)) {
                return true;
            }
        }
    }
    return false;
}

// ---- Detect ARM64 / ARM32 / x86_64 Inline Hook Trampolines at Critical Function Prologues ----
static bool isFunctionEntryInlineHooked(const void* fnAddr) {
    if (!fnAddr) return false;
    uintptr_t raw = reinterpret_cast<uintptr_t>(fnAddr);
#if defined(__arm__) && !defined(__aarch64__)
    raw &= ~static_cast<uintptr_t>(1); // Clear Thumb bit
#endif
    const uint8_t* p = reinterpret_cast<const uint8_t*>(raw);

#if defined(__aarch64__)
    uint32_t insn0 = 0, insn1 = 0;
    memcpy(&insn0, p, 4);
    memcpy(&insn1, p + 4, 4);
    // Frida / Dobby / ShadowHook ARM64 absolute trampoline: LDR X16/X17, #8 ; BR X16/X17
    if ((insn0 == 0x58000050u || insn0 == 0x58000051u) &&
        (insn1 == 0xd61f0200u || insn1 == 0xd61f0220u)) {
        return true;
    }
    // ADRP X16/X17 + ADD/BR trampoline or unconditional B far jump right at instruction 0
    if ((insn0 & 0xfc000000u) == 0x14000000u) {
        return true;
    }
    if (((insn0 & 0x9f00001fu) == 0x90000010u || (insn0 & 0x9f00001fu) == 0x90000011u) &&
        (insn1 == 0xd61f0200u || insn1 == 0xd61f0220u)) {
        return true;
    }
#elif defined(__x86_64__)
    // JMP rel32 (E9) or JMP [RIP+disp32] (FF 25) or MOV RAX, imm64; JMP RAX (48 B8 ... FF E0)
    if (p[0] == 0xE9 || (p[0] == 0xFF && p[1] == 0x25)) {
        return true;
    }
    if (p[0] == 0x48 && p[1] == 0xB8 && p[10] == 0xFF && p[11] == 0xE0) {
        return true;
    }
#elif defined(__arm__)
    uint32_t insn0 = 0;
    memcpy(&insn0, p, 4);
    // LDR PC, [PC, #-4] (0xE51FF004) or Thumb LDR PC, [PC, #0] (0xF8DF 0xF000)
    if (insn0 == 0xE51FF004u || (p[0] == 0xDF && p[1] == 0xF8 && p[2] == 0x00 && p[3] == 0xF0)) {
        return true;
    }
#endif
    return false;
}

// ---- Deep Raw-Syscall /proc/self/maps Scanner + Mapped APK Locator + .text Self-Hash ----
static bool parseHexRange(const char* line, size_t len, uintptr_t& startOut, uintptr_t& endOut) {
    startOut = 0;
    endOut = 0;
    size_t i = 0;
    while (i < len && line[i] != '-') {
        char c = line[i++];
        uintptr_t v = 0;
        if (c >= '0' && c <= '9') v = static_cast<uintptr_t>(c - '0');
        else if (c >= 'a' && c <= 'f') v = static_cast<uintptr_t>(10 + c - 'a');
        else if (c >= 'A' && c <= 'F') v = static_cast<uintptr_t>(10 + c - 'A');
        else return false;
        startOut = (startOut << 4) | v;
    }
    if (i >= len || line[i] != '-') return false;
    ++i;
    while (i < len && line[i] != ' ') {
        char c = line[i++];
        uintptr_t v = 0;
        if (c >= '0' && c <= '9') v = static_cast<uintptr_t>(c - '0');
        else if (c >= 'a' && c <= 'f') v = static_cast<uintptr_t>(10 + c - 'a');
        else if (c >= 'A' && c <= 'F') v = static_cast<uintptr_t>(10 + c - 'A');
        else return false;
        endOut = (endOut << 4) | v;
    }
    return endOut > startOut;
}

static bool scanProcMapsRaw(std::vector<std::string>* mappedBaseApksOut) {
    const char* ldPreload = getenv(LX_OBF("LD_PRELOAD", 0x2E).c_str());
    if (ldPreload && ldPreload[0] != '\0') {
        return true;
    }

    std::string mapsContent;
    if (!readTextViaRawSyscall(LX_OBF("/proc/self/maps", 0x53), mapsContent, 1048576)) {
        return false;
    }

    const std::string needles[] = {
        LX_OBF("frida", 0x17),
        LX_OBF("gum-js-loop", 0x1F),
        LX_OBF("linjector", 0x25),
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
        LX_OBF("whale", 0x81),
        LX_OBF("luckypatcher", 0x8B),
        LX_OBF("gameguardian", 0x93),
        LX_OBF("blackbox", 0x9B)
    };

    const std::string selfSoMarker = LX_OBF("liblearnix_core.so", 0x44);
    const std::string pkgMarker = LX_OBF("com.learnix.app", 0x6D);
    const std::string apkExt = LX_OBF(".apk", 0x72);
    const std::string rwxpTag = LX_OBF(" rwxp ", 0x38);
    const std::string rxpTag = LX_OBF(" r-xp ", 0x4A);
    const std::string jitAllowed1 = LX_OBF("jit-cache", 0x56);
    const std::string jitAllowed2 = LX_OBF("dalvik", 0x68);
    const std::string jitAllowed3 = LX_OBF("/memfd:jit", 0x7A);

    uintptr_t selfFnAddr = reinterpret_cast<uintptr_t>(&scanProcMapsRaw);
    int suspiciousAnonRwxCount = 0;

    size_t pos = 0;
    while (pos < mapsContent.size()) {
        size_t eol = mapsContent.find('\n', pos);
        if (eol == std::string::npos) eol = mapsContent.size();
        const char* linePtr = mapsContent.data() + pos;
        size_t lineLen = eol - pos;

        for (const auto& n : needles) {
            if (lxContainsLower(linePtr, lineLen, n)) {
                return true;
            }
        }

        // Detect anonymous executable+writable memory regions (Frida / Dobby / shellcode trampolines)
        if (lxContainsLower(linePtr, lineLen, rwxpTag)) {
            if (!lxContainsLower(linePtr, lineLen, jitAllowed1) &&
                !lxContainsLower(linePtr, lineLen, jitAllowed2) &&
                !lxContainsLower(linePtr, lineLen, jitAllowed3)) {
                uintptr_t s = 0, e = 0;
                if (parseHexRange(linePtr, lineLen, s, e) && (e - s) >= 4096) {
                    // Purely anonymous rwxp with no backing path or suspicious anon mapping
                    size_t slashPos = std::string(linePtr, lineLen).find('/');
                    if (slashPos == std::string::npos) {
                        ++suspiciousAnonRwxCount;
                        if (suspiciousAnonRwxCount >= 4) {
                            return true;
                        }
                    }
                }
            }
        }

        // Record our own liblearnix_core.so executable segment bounds for runtime memory tamper checks
        if (g_selfTextStart == 0 && lxContainsLower(linePtr, lineLen, rxpTag)) {
            uintptr_t s = 0, e = 0;
            if (parseHexRange(linePtr, lineLen, s, e)) {
                if ((selfFnAddr >= s && selfFnAddr < e) || lxContainsLower(linePtr, lineLen, selfSoMarker)) {
                    if (selfFnAddr >= s && selfFnAddr < e && (e - s) <= 16 * 1024 * 1024) {
                        g_selfTextStart = s;
                        g_selfTextEnd = e;
                    }
                }
            }
        }

        // Collect every mapped .apk path belonging to com.learnix.app in this process
        if (mappedBaseApksOut &&
            lxContainsLower(linePtr, lineLen, pkgMarker) &&
            lxContainsLower(linePtr, lineLen, apkExt)) {
            std::string lineStr(linePtr, lineLen);
            size_t slashIdx = lineStr.find('/');
            if (slashIdx != std::string::npos) {
                std::string pathPart = lineStr.substr(slashIdx);
                // Strip " (deleted)" or zip sub-entry "!/..."
                size_t bangIdx = pathPart.find('!');
                if (bangIdx != std::string::npos) pathPart = pathPart.substr(0, bangIdx);
                while (!pathPart.empty() && (pathPart.back() == ' ' || pathPart.back() == '\r')) {
                    pathPart.pop_back();
                }
                if (pathPart.size() > 4 &&
                    toLowerAscii(pathPart.substr(pathPart.size() - 4)) == ".apk") {
                    bool exists = false;
                    for (const auto& existing : *mappedBaseApksOut) {
                        if (existing == pathPart) {
                            exists = true;
                            break;
                        }
                    }
                    if (!exists) mappedBaseApksOut->push_back(pathPart);
                }
            }
        }

        pos = eol + 1;
    }

    return false;
}

static std::string computeSelfTextSegmentHash() {
    if (g_selfTextStart == 0 || g_selfTextEnd <= g_selfTextStart) return "";
    size_t len = static_cast<size_t>(g_selfTextEnd - g_selfTextStart);
    return sha256Hex(reinterpret_cast<const uint8_t*>(g_selfTextStart), len);
}

static bool hasSuspiciousLibrariesInMemory() {
    if (scanProcMapsRaw(nullptr)) return true;
    if (hasSuspiciousOpenFdsNative()) return true;
    if (!g_baselineTextHash.empty()) {
        std::string currentHash = computeSelfTextSegmentHash();
        if (!currentHash.empty() && !constantTimeEquals(currentHash, g_baselineTextHash)) {
            return true;
        }
    }
    return false;
}

// ---- Anti-Frida: Check if local Frida server ports (27042 / 27043) are listening ----
static bool isLocalTcpPortOpen(uint16_t port) {
    int sock = socket(AF_INET, SOCK_STREAM, 0);
    if (sock < 0) return false;

    struct timeval tv;
    tv.tv_sec = 0;
    tv.tv_usec = 65000;
    setsockopt(sock, SOL_SOCKET, SO_RCVTIMEO, &tv, sizeof(tv));
    setsockopt(sock, SOL_SOCKET, SO_SNDTIMEO, &tv, sizeof(tv));

    struct sockaddr_in addr{};
    addr.sin_family = AF_INET;
    addr.sin_port = htons(port);
    addr.sin_addr.s_addr = inet_addr(LX_OBF("127.0.0.1", 0x3A).c_str());

    bool open = (connect(sock, reinterpret_cast<struct sockaddr*>(&addr), sizeof(addr)) == 0);
    lx_sys_close(sock);
    return open;
}

static bool isFridaPortOpen() {
    return isLocalTcpPortOpen(27042) || isLocalTcpPortOpen(27043);
}

// ---- Deep Kernel-Level Root, Mount Namespace, Bootloader & SELinux Detection via Raw Syscalls ----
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
        LX_OBF("ksu", 0x7B),
        LX_OBF("shamiko", 0x89)
    };

    for (const auto& pf : procFiles) {
        std::string content;
        if (!readTextViaRawSyscall(pf, content, 262144)) continue;
        for (const auto& mk : markers) {
            if (lxContainsLower(content.data(), content.size(), mk)) {
                return true;
            }
        }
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
    int fd = lx_sys_openat(enforcePath.c_str(), O_RDONLY);
    if (fd < 0) return false;
    char ch = '1';
    ssize_t n = lx_sys_read(fd, &ch, 1);
    lx_sys_close(fd);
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
        if (lx_sys_faccessat(p.c_str(), F_OK) == 0) return true;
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

// ---- Kernel-Level Active VPN / Tunnel Interface Detection via Raw Syscalls ----
static bool isNetIfaceUp(const std::string& iface) {
    std::string flagsPath = LX_OBF("/sys/class/net/", 0x4E) + iface + LX_OBF("/flags", 0x5C);
    std::string buf;
    if (!readTextViaRawSyscall(flagsPath, buf, 128)) return false;
    unsigned long flags = strtoul(buf.c_str(), nullptr, 0);
    return (flags & 0x1UL) != 0;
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

    std::string routes;
    if (readTextViaRawSyscall(LX_OBF("/proc/net/route", 0x92), routes, 65536)) {
        size_t pos = 0;
        while (pos < routes.size()) {
            size_t eol = routes.find('\n', pos);
            if (eol == std::string::npos) eol = routes.size();
            const char* line = routes.data() + pos;
            size_t len = eol - pos;
            if ((len >= 3 && memcmp(line, "tun", 3) == 0) ||
                (len >= 3 && memcmp(line, "ppp", 3) == 0) ||
                (len >= 2 && memcmp(line, "wg", 2) == 0) ||
                (len >= 4 && memcmp(line, "pptp", 4) == 0) ||
                (len >= 3 && memcmp(line, "tap", 3) == 0)) {
                return true;
            }
            pos = eol + 1;
        }
    }
    return false;
}

// ---- Little-endian helpers for Direct Raw-Syscall APK Signing Block v2/v3 Parser ----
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

static bool preadExactRaw(int fd, void* out, size_t len, off_t offset) {
    uint8_t* dst = static_cast<uint8_t*>(out);
    size_t total = 0;
    while (total < len) {
        ssize_t n = lx_sys_pread64(fd, dst + total, len - total, offset + static_cast<off_t>(total));
        if (n <= 0) return false;
        total += static_cast<size_t>(n);
    }
    return true;
}

static bool extractCertShaFromV2OrV3Block(
    const uint8_t* block,
    size_t blockLen,
    std::string& certShaHexOut
) {
    certShaHexOut.clear();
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

    uint32_t digestsLen = readLe32(sd);
    if (4ULL + digestsLen > sdRem) return false;
    sd += 4 + digestsLen;
    sdRem -= 4 + digestsLen;

    if (sdRem < 8) return false;
    uint32_t certsLen = readLe32(sd);
    if (4ULL + certsLen > sdRem || certsLen < 4) return false;

    const uint8_t* certSlice = sd + 4;
    uint32_t firstCertLen = readLe32(certSlice);
    if (4ULL + firstCertLen > certsLen || firstCertLen == 0) return false;

    certShaHexOut = sha256Hex(certSlice + 4, firstCertLen);
    return certShaHexOut.size() == 64;
}

static bool isForbiddenRedirectedApkPath(const std::string& resolvedPath) {
    std::string lower = toLowerAscii(resolvedPath);
    if (lower.find(LX_OBF("/data/user/", 0x22)) != std::string::npos ||
        lower.find(LX_OBF("/data/data/", 0x34)) != std::string::npos ||
        lower.find(LX_OBF("/data/user_de/", 0x46)) != std::string::npos ||
        lower.find(LX_OBF("/sdcard/", 0x58)) != std::string::npos ||
        lower.find(LX_OBF("/storage/", 0x6A)) != std::string::npos ||
        lower.find(LX_OBF("/mnt/", 0x74)) != std::string::npos ||
        lower.find(LX_OBF("/data/local/tmp", 0x86)) != std::string::npos ||
        lower.find(LX_OBF("(deleted)", 0x98)) != std::string::npos) {
        return true;
    }
    return false;
}

/**
 * Opens `apkPath` via direct inline-assembly `__NR_openat`, verifies `/proc/self/fd/<fd>` via
 * raw `__NR_readlinkat`, and extracts the actual 64-char X.509 SHA-256 certificate digest from
 * "APK Sig Block 42" (Scheme v2/v3) via raw `__NR_pread64`.
 */
static bool extractApkSigningCertDirectOnDisk(const std::string& apkPath, std::string& certShaOut) {
    certShaOut.clear();
    if (apkPath.empty()) return false;
    int fd = lx_sys_openat(apkPath.c_str(), O_RDONLY);
    if (fd < 0) return false;

    char fdLinkPath[64];
    snprintf(fdLinkPath, sizeof(fdLinkPath), "/proc/self/fd/%d", fd);
    char resolvedPath[512];
    ssize_t linkLen = lx_sys_readlinkat(fdLinkPath, resolvedPath, sizeof(resolvedPath) - 1);
    if (linkLen <= 0) {
        lx_sys_close(fd);
        return false;
    }
    resolvedPath[linkLen] = '\0';
    std::string realPath(resolvedPath);

    if (isForbiddenRedirectedApkPath(realPath) || realPath != apkPath) {
        lx_sys_close(fd);
        return false;
    }

    struct stat st{};
    if (fstat(fd, &st) != 0 || st.st_size < 64) {
        lx_sys_close(fd);
        return false;
    }

    off_t fileSize = st.st_size;
    size_t tailSize = (fileSize < 65558) ? static_cast<size_t>(fileSize) : 65558;
    std::vector<uint8_t> tail(tailSize);
    if (!preadExactRaw(fd, tail.data(), tailSize, fileSize - static_cast<off_t>(tailSize))) {
        lx_sys_close(fd);
        return false;
    }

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
        lx_sys_close(fd);
        return false;
    }

    uint32_t cdOffset = readLe32(tail.data() + eocdPos + 16);
    if (cdOffset < 32 || static_cast<off_t>(cdOffset) >= fileSize) {
        lx_sys_close(fd);
        return false;
    }

    uint8_t sigFooter[24];
    if (!preadExactRaw(fd, sigFooter, 24, static_cast<off_t>(cdOffset) - 24)) {
        lx_sys_close(fd);
        return false;
    }

    std::string sigMagic = LX_OBF("APK Sig Block 42", 0x7C);
    if (memcmp(sigFooter + 8, sigMagic.data(), 16) != 0) {
        lx_sys_close(fd);
        return false;
    }

    uint64_t sigBlockSize = readLe64(sigFooter);
    if (sigBlockSize < 24 || sigBlockSize > 16ULL * 1024ULL * 1024ULL ||
        sigBlockSize + 8ULL > static_cast<uint64_t>(cdOffset)) {
        lx_sys_close(fd);
        return false;
    }

    off_t sigBlockStart = static_cast<off_t>(static_cast<uint64_t>(cdOffset) - sigBlockSize - 8ULL);
    size_t totalBlockBytes = static_cast<size_t>(sigBlockSize + 8ULL);
    std::vector<uint8_t> sigBlock(totalBlockBytes);
    if (!preadExactRaw(fd, sigBlock.data(), totalBlockBytes, sigBlockStart)) {
        lx_sys_close(fd);
        return false;
    }
    lx_sys_close(fd);

    if (readLe64(sigBlock.data()) != sigBlockSize) {
        return false;
    }

    size_t pairsEnd = totalBlockBytes - 24;
    size_t pos = 8;
    std::string v3Sha, v2Sha;

    while (pos + 12 <= pairsEnd) {
        uint64_t pairLen = readLe64(sigBlock.data() + pos);
        pos += 8;
        if (pairLen < 4 || pos + pairLen > pairsEnd) break;

        uint32_t pairId = readLe32(sigBlock.data() + pos);
        const uint8_t* valPtr = sigBlock.data() + pos + 4;
        size_t valLen = static_cast<size_t>(pairLen - 4);

        if (pairId == 0xf05368c0U) {
            extractCertShaFromV2OrV3Block(valPtr, valLen, v3Sha);
        } else if (pairId == 0x7109871aU) {
            extractCertShaFromV2OrV3Block(valPtr, valLen, v2Sha);
        }
        pos += static_cast<size_t>(pairLen);
    }

    if (!v3Sha.empty() && !v2Sha.empty() && !constantTimeEquals(v3Sha, v2Sha)) {
        return false;
    }
    certShaOut = !v3Sha.empty() ? v3Sha : v2Sha;
    return certShaOut.size() == 64;
}

static bool hasInjectedKillerClasses(JNIEnv* env) {
    const std::string badClasses[] = {
        LX_OBF("bin/mt/signature/KillerApplication", 0x15),
        LX_OBF("cc/binmt/signature/PmsHookApplication", 0x27),
        LX_OBF("np/manager/signature/PmsHookApplication", 0x31),
        LX_OBF("de/robv/android/xposed/XposedBridge", 0x39),
        LX_OBF("com/swift/sandhook/SandHook", 0x4B),
        LX_OBF("top/niunaijun/blackbox/BlackBoxCore", 0x5D),
        LX_OBF("org/lsposed/lspd/core/Startup", 0x6F)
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

// ---- Verify Package, Application Class, Mapped /proc/self/maps APK, Disk Block & PM Cert ----
static bool verifyApkSignatureAndCoupleKey(JNIEnv* env, jobject context) {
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

    // 2. Application class integrity check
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

    std::string measuredSourceCertSha;
    if (!extractApkSigningCertDirectOnDisk(apkDiskPath, measuredSourceCertSha)) {
        return false;
    }

    // 4. Cross-check against EVERY com.learnix.app/*.apk mapped in `/proc/self/maps` via raw syscall!
    // If MT/NP SignatureKiller spoofed ApplicationInfo.sourceDir to point at an unmapped clean APK
    // while running a patched base.apk in memory, `/proc/self/maps` exposes the real mapped APK!
    std::vector<std::string> mappedApks;
    if (scanProcMapsRaw(&mappedApks)) {
        return false;
    }
    for (const auto& mappedPath : mappedApks) {
        if (isForbiddenRedirectedApkPath(mappedPath)) {
            return false;
        }
        std::string mappedCertSha;
        if (!extractApkSigningCertDirectOnDisk(mappedPath, mappedCertSha)) {
            return false;
        }
        if (!constantTimeEquals(mappedCertSha, measuredSourceCertSha)) {
            return false;
        }
    }

    // Couple the raw disk-measured certificate SHA-256 directly into cryptographic key derivation!
    setMeasuredDiskCertSha(measuredSourceCertSha);

    if (!constantTimeEquals(measuredSourceCertSha, expectedReleaseSha)) {
        return false;
    }

    // 5. Cross-check PackageManager signatures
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
            if (constantTimeEquals(certSha, measuredSourceCertSha)) {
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

    jclass sysCls = env->FindClass("java/lang/System");
    if (sysCls) {
        jmethodID getProp = env->GetStaticMethodID(
            sysCls, "getProperty", "(Ljava/lang/String;)Ljava/lang/String;");
        if (getProp) {
            jstring k1 = env->NewStringUTF(LX_OBF("http.proxyHost", 0x3C).c_str());
            jstring v1 = static_cast<jstring>(env->CallStaticObjectMethod(sysCls, getProp, k1));
            if (env->ExceptionCheck()) env->ExceptionClear();
            if (v1 && env->GetStringUTFLength(v1) > 0) {
                mask |= 4;
            }
            if (k1) env->DeleteLocalRef(k1);
            if (v1) env->DeleteLocalRef(v1);

            jstring k2 = env->NewStringUTF(LX_OBF("https.proxyHost", 0x4E).c_str());
            jstring v2 = static_cast<jstring>(env->CallStaticObjectMethod(sysCls, getProp, k2));
            if (env->ExceptionCheck()) env->ExceptionClear();
            if (v2 && env->GetStringUTFLength(v2) > 0) {
                mask |= 4;
            }
            if (k2) env->DeleteLocalRef(k2);
            if (v2) env->DeleteLocalRef(v2);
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
                    jboolean isVpn = env->CallBooleanMethod(caps, hasTransport, 4);
                    if (env->ExceptionCheck()) env->ExceptionClear();
                    if (isVpn == JNI_TRUE) {
                        mask |= 2;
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
            mask |= 4;
        }
    }

    return mask;
}

// Forward declarations of critical JNI exports for inline-hook trampoline inspection
extern "C" JNIEXPORT jboolean JNICALL Java_com_learnix_app_LearnixNativeCore_nativeVerifyAndLock(
    JNIEnv*, jclass, jobject, jboolean);
extern "C" JNIEXPORT jstring JNICALL Java_com_learnix_app_LearnixNativeCore_nativeSealRequestV2(
    JNIEnv*, jclass, jobject, jstring, jstring, jstring, jstring, jint);
extern "C" JNIEXPORT jstring JNICALL Java_com_learnix_app_LearnixNativeCore_nativeBuildChipEnvelope(
    JNIEnv*, jclass, jobject, jbyteArray, jstring, jstring);

static bool areCriticalProloguesHooked() {
    return isFunctionEntryInlineHooked(reinterpret_cast<const void*>(
               &Java_com_learnix_app_LearnixNativeCore_nativeVerifyAndLock)) ||
           isFunctionEntryInlineHooked(reinterpret_cast<const void*>(
               &Java_com_learnix_app_LearnixNativeCore_nativeSealRequestV2)) ||
           isFunctionEntryInlineHooked(reinterpret_cast<const void*>(
               &Java_com_learnix_app_LearnixNativeCore_nativeBuildChipEnvelope)) ||
           isFunctionEntryInlineHooked(reinterpret_cast<const void*>(
               &extractApkSigningCertDirectOnDisk));
}

static int computeRuntimeIntegrityFlags(JNIEnv* env, jobject context) {
    int netMask = detectJavaVpnAndProxyMask(env, context);
    int flags = netMask; // bits 0..2: kernel VPN (1), TRANSPORT_VPN (2), HTTP Proxy (4)
    if (hasRootArtifactsNative()) flags |= 8;                   // bit 3: su / magisk / ksu / apatch / test-keys
    if (isEmulatorNative()) flags |= 16;                        // bit 4: qemu / emulator
    if (isDebuggerAttachedNative()) flags |= 32;                // bit 5: multi-thread TracerPid / State: T
    if (hasSuspiciousLibrariesInMemory() || areCriticalProloguesHooked()) {
        flags |= 64;                                            // bit 6: Frida/Xposed/Zygisk/InlineHook/.text tamper
    }
    if (isBootloaderOrVerityCompromisedNative()) flags |= 256;  // bit 8: unlocked bootloader / non-green verified boot
    if (isSelinuxPermissiveNative()) flags |= 512;              // bit 9: SELinux permissive
    if ((flags & ~7) != 0) {
        g_cryptoPoisonMask.fetch_or(static_cast<uint32_t>(flags & ~7));
    }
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

/**
 * Disk-Certificate-Coupled Master Key Derivation (Anti-NOP-Patch):
 * Derives cryptographic keys using the ACTUAL runtime-measured disk APK X.509 SHA-256
 * (`g_measuredDiskCertSha256`) + `g_cryptoPoisonMask`.
 * Any modified APK, bypassed `nativeVerifyAndLock`, or tripped tamper flag produces a completely
 * different SHA-256 key that fails 100% on the backend!
 */
static std::string deriveSegmentedMasterSecret(uint8_t domainTag) {
    std::string s1 = LX_OBF("lx9_cH1p_tE3_", 0x37);
    std::string s2 = LX_OBF("v54_S0c_sE4l_", 0x6B);
    std::string s3 = LX_OBF("8e4a1d7c92b0f53a", 0x9F);
    std::string diskCertSha = getMeasuredDiskCertSha();
    uint32_t poison = g_cryptoPoisonMask.load();
    if (diskCertSha.size() != 64 || poison != 0) {
        diskCertSha += ":POISON:" + std::to_string(poison);
    }
    std::string raw = s1 + s2 + s3 + ":" + diskCertSha + ":" + std::to_string(static_cast<int>(domainTag));
    return sha256Hex(reinterpret_cast<const uint8_t*>(raw.data()), raw.size());
}

static void* watchdogLoop(void*) {
    uint8_t jitterByte = 0;
    while (true) {
        fillRandomBytes(&jitterByte, 1);
        unsigned int sleepSec = 3u + (static_cast<unsigned int>(jitterByte) % 5u);
        sleep(sleepSec);
        if (isDebuggerAttachedNative() ||
            hasSuspiciousLibrariesInMemory() ||
            areCriticalProloguesHooked() ||
            isFridaPortOpen() ||
            hasRootArtifactsNative() ||
            isBootloaderOrVerityCompromisedNative() ||
            isSelinuxPermissiveNative()) {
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

JNIEXPORT jint JNICALL JNI_OnLoad(JavaVM* /* vm */, void* /* reserved */) {
    // Snapshot `.text` segment hash immediately on library load before user code runs
    scanProcMapsRaw(nullptr);
    g_baselineTextHash = computeSelfTextSegmentHash();
    if (isDebuggerAttachedNative() || areCriticalProloguesHooked()) {
        g_cryptoPoisonMask.fetch_or(0xBEEF0001u);
    }
    return JNI_VERSION_1_6;
}

JNIEXPORT jboolean JNICALL
Java_com_learnix_app_LearnixNativeCore_nativeVerifyAndLock(
    JNIEnv* env,
    jclass /* clazz */,
    jobject context,
    jboolean isDebugBuild
) {
    if (g_baselineTextHash.empty()) {
        scanProcMapsRaw(nullptr);
        g_baselineTextHash = computeSelfTextSegmentHash();
    }

    bool sigValid = verifyApkSignatureAndCoupleKey(env, context);
    bool debugger = isDebuggerAttachedNative();
    bool hooked = hasSuspiciousLibrariesInMemory() || areCriticalProloguesHooked();
    bool fridaPort = isFridaPortOpen();
    bool rooted = hasRootArtifactsNative();
    bool bootUnlocked = isBootloaderOrVerityCompromisedNative();
    bool selinuxPerm = isSelinuxPermissiveNative();
    bool emulator = isEmulatorNative();
    bool cloneProfile = (getAndroidUserSlotNative() != 0);

    if (!isDebugBuild) {
        if (!sigValid || debugger || hooked || fridaPort || rooted || bootUnlocked || selinuxPerm || emulator || cloneProfile) {
            terminateCompromisedProcess();
            return JNI_FALSE;
        }
        startWatchdogOnce();
    } else {
        if (hooked || debugger) {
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

    std::string nativeKey = deriveSegmentedMasterSecret(0x11);
    std::string sig = hmacSha256Hex(nativeKey, payload);
    return env->NewStringUTF(sig.c_str());
}

/**
 * Seals every Android API request with:
 * - Compiled C++ VersionCode (`vc=54`) — defeats HTTP header spoofing of `X-Learnix-App-Version`
 * - Kernel-measured UID slot (`u=<slot>`)
 * - Raw-syscall runtime integrity flags (`f=<flags>`)
 * - Disk APK X.509 Certificate Coupled HMAC-SHA256 (`LXREQ3:...`) — defeats `.so` NOP patching!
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
    if (static_cast<int>(versionCode) != LX_COMPILED_VERSION_CODE) {
        g_cryptoPoisonMask.fetch_or(0xBAD00054u);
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

    std::string state = "v=3;vc=" + std::to_string(LX_COMPILED_VERSION_CODE) +
                        ";u=" + std::to_string(userSlot) +
                        ";f=" + std::to_string(flags);
    std::string msg = "LXREQ3:" + method + ":" + path + ":" + ts + ":" + nonce + ":" +
                      std::to_string(LX_COMPILED_VERSION_CODE) + ":" + state;

    std::string reqSecret = deriveSegmentedMasterSecret(0x21);
    std::string sig = hmacSha256Hex(reqSecret, msg);
    std::string combined = state + "|" + sig;
    return env->NewStringUTF(combined.c_str());
}

/**
 * Builds an AES-256-CTR + Encrypt-then-HMAC-SHA256 Chip-Level Hardware Identity Envelope (`LXCHIP1`),
 * keyed directly by the disk-measured APK X.509 certificate SHA-256 (`deriveSegmentedMasterSecret`).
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
    json += "\"vc\":" + std::to_string(LX_COMPILED_VERSION_CODE) + ",";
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
