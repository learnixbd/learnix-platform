package com.learnix.app.core;

import android.content.Context;
import android.media.MediaDrm;
import android.os.Build;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyInfo;
import android.security.keystore.KeyProperties;
import android.util.Base64;

import com.learnix.app.LearnixNativeCore;

import java.nio.charset.StandardCharsets;
import java.security.KeyFactory;
import java.security.KeyPairGenerator;
import java.security.KeyStore;
import java.security.MessageDigest;
import java.security.PrivateKey;
import java.security.PublicKey;
import java.security.SecureRandom;
import java.security.Signature;
import java.security.cert.Certificate;
import java.security.spec.ECGenParameterSpec;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import javax.crypto.KeyGenerator;
import javax.crypto.Mac;
import javax.crypto.SecretKey;
import javax.crypto.spec.SecretKeySpec;

/**
 * Hardware-backed Android KeyStore ECDSA P-256 identity (1-ID = 1-Device + DPoP),
 * TEE Widevine + Hardware Keystore X.509 Attestation for 1-Chip-1-Time 7-Day Free Trial,
 * and AES-256-GCM vault key for private offline lesson encryption.
 */
public final class DeviceCrypto {
    private static final String ANDROID_KEYSTORE = "AndroidKeyStore";
    private static final String EC_KEY_ALIAS = "learnix_device_ec_p256_v2";
    private static final String VAULT_AES_ALIAS = "learnix_vault_aes256_v1";
    private static final String TRIAL_ATTEST_ALIAS = "learnix_chip_trial_attest_v1";

    // Official Widevine Hardware TEE DRM System UUID
    private static final UUID WIDEVINE_UUID = new UUID(-0x121074568629b532L, -0x5c37d8232ae2de13L);

    private static final SecureRandom SECURE_RANDOM = new SecureRandom();
    private static String cachedSpkiB64;
    private static String cachedDeviceKeyHash;

    private DeviceCrypto() {}

    public static synchronized void init(Context context) {
        try {
            ensureEcKeyPair();
            ensureVaultAesKey();
        } catch (Exception ignored) {
        }
    }

    private static synchronized void ensureEcKeyPair() throws Exception {
        KeyStore ks = KeyStore.getInstance(ANDROID_KEYSTORE);
        ks.load(null);
        if (!ks.containsAlias(EC_KEY_ALIAS)) {
            KeyPairGenerator kpg = KeyPairGenerator.getInstance(
                    KeyProperties.KEY_ALGORITHM_EC,
                    ANDROID_KEYSTORE
            );
            KeyGenParameterSpec spec = new KeyGenParameterSpec.Builder(
                    EC_KEY_ALIAS,
                    KeyProperties.PURPOSE_SIGN | KeyProperties.PURPOSE_VERIFY
            )
                    .setAlgorithmParameterSpec(new ECGenParameterSpec("secp256r1"))
                    .setDigests(KeyProperties.DIGEST_SHA256)
                    .build();
            kpg.initialize(spec);
            kpg.generateKeyPair();
        }
        PublicKey pub = ks.getCertificate(EC_KEY_ALIAS).getPublicKey();
        byte[] spkiDer = pub.getEncoded();
        cachedSpkiB64 = Base64.encodeToString(spkiDer, Base64.NO_WRAP);
        cachedDeviceKeyHash = sha256Hex(spkiDer);
    }

    private static synchronized void ensureVaultAesKey() throws Exception {
        KeyStore ks = KeyStore.getInstance(ANDROID_KEYSTORE);
        ks.load(null);
        if (!ks.containsAlias(VAULT_AES_ALIAS)) {
            KeyGenerator kg = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, ANDROID_KEYSTORE);
            KeyGenParameterSpec spec = new KeyGenParameterSpec.Builder(
                    VAULT_AES_ALIAS,
                    KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT
            )
                    .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                    .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                    .setKeySize(256)
                    .build();
            kg.init(spec);
            kg.generateKey();
        }
    }

    public static SecretKey getVaultAesKey() throws Exception {
        KeyStore ks = KeyStore.getInstance(ANDROID_KEYSTORE);
        ks.load(null);
        if (!ks.containsAlias(VAULT_AES_ALIAS)) {
            ensureVaultAesKey();
        }
        return (SecretKey) ks.getKey(VAULT_AES_ALIAS, null);
    }

    public static String getPublicKeySpkiB64() throws Exception {
        if (cachedSpkiB64 == null) {
            ensureEcKeyPair();
        }
        return cachedSpkiB64;
    }

    public static String getDeviceKeyHash() throws Exception {
        if (cachedDeviceKeyHash == null) {
            ensureEcKeyPair();
        }
        return cachedDeviceKeyHash;
    }

    public static String getDeviceLabel() {
        String m = Build.MANUFACTURER != null ? Build.MANUFACTURER : "Android";
        String model = Build.MODEL != null ? Build.MODEL : "Device";
        return (m + " " + model).trim();
    }

    /**
     * Reads TEE/TrustZone provisioned Widevine Device Unique ID.
     * Consistent across uninstalls, app-data clears, different accounts, AND Android Multi-User / Work Profiles!
     */
    public static byte[] readWidevineChipUniqueId() {
        MediaDrm drm = null;
        try {
            if (!MediaDrm.isCryptoSchemeSupported(WIDEVINE_UUID)) {
                return null;
            }
            drm = new MediaDrm(WIDEVINE_UUID);
            byte[] rawId = drm.getPropertyByteArray(MediaDrm.PROPERTY_DEVICE_UNIQUE_ID);
            if (rawId != null && rawId.length >= 16) {
                return rawId;
            }
            return null;
        } catch (Throwable ignored) {
            return null;
        } finally {
            if (drm != null) {
                try {
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                        drm.close();
                    } else {
                        //noinspection deprecation
                        drm.release();
                    }
                } catch (Throwable ignored) {
                }
            }
        }
    }

    /**
     * Generates a full Chip-Level Hardware Attestation Proof for 1-Device-1-Time 7-Day Free Trial:
     * 1. Rejects non-owner Android user profiles / dual-app clones (`uid / 100000 != 0`).
     * 2. Rejects active VPN tunnels (`tun0`/`wg0`/`ppp0`/`TRANSPORT_VPN`) & HTTP proxies.
     * 3. Generates a Hardware Keystore ECDSA P-256 attestation keypair with `setAttestationChallenge`,
     *    verifies `KeyInfo.isInsideSecureHardware()`, exports the full X.509 certificate chain,
     *    and seals TEE Widevine ID + C++ SoC/VBMeta digests inside `LXCHIP1` AES-256-CTR + HMAC envelope.
     */
    public static synchronized Map<String, Object> buildChipTrialAttestationPayload(
            Context context,
            String challengeId,
            String challenge
    ) throws Exception {
        if (LearnixNativeCore.getAndroidUserSlot() != 0) {
            throw new IllegalStateException(
                    "Learnix hardware security requires the phone's primary owner profile (multi-user / clone space is not supported)."
            );
        }
        if (LearnixNativeCore.isVpnOrProxyActive(context)) {
            throw new IllegalStateException(
                    "VPN or Proxy detected. Please turn off VPN/Proxy and use your direct mobile or Wi-Fi connection."
            );
        }

        byte[] widevineId = readWidevineChipUniqueId();
        if (widevineId == null || widevineId.length < 16) {
            throw new IllegalStateException(
                    "Hardware security chip (Widevine TEE) unavailable on this device."
            );
        }

        String boundKeyHash = getDeviceKeyHash();
        byte[] challengeBytes = challenge.getBytes(StandardCharsets.UTF_8);

        KeyStore ks = KeyStore.getInstance(ANDROID_KEYSTORE);
        ks.load(null);
        if (ks.containsAlias(TRIAL_ATTEST_ALIAS)) {
            try {
                ks.deleteEntry(TRIAL_ATTEST_ALIAS);
            } catch (Exception ignored) {
            }
        }

        boolean strongBoxUsed = false;
        boolean attestationChainIssued = false;

        // 1. Prefer fast standard TEE Hardware KeyMint/Keymaster Attestation first (API 24+)
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.N) {
            throw new IllegalStateException(
                    "Hardware security chip attestation requires Android 7.0+ with TEE Keystore."
            );
        }
        try {
            KeyPairGenerator kpgTee = KeyPairGenerator.getInstance(
                    KeyProperties.KEY_ALGORITHM_EC, ANDROID_KEYSTORE);
            KeyGenParameterSpec teeSpec = new KeyGenParameterSpec.Builder(
                    TRIAL_ATTEST_ALIAS,
                    KeyProperties.PURPOSE_SIGN | KeyProperties.PURPOSE_VERIFY
            )
                    .setAlgorithmParameterSpec(new ECGenParameterSpec("secp256r1"))
                    .setDigests(KeyProperties.DIGEST_SHA256)
                    .setAttestationChallenge(challengeBytes)
                    .build();
            kpgTee.initialize(teeSpec);
            kpgTee.generateKeyPair();
            Certificate[] teeChain = ks.getCertificateChain(TRIAL_ATTEST_ALIAS);
            if (teeChain != null && teeChain.length >= 2) {
                attestationChainIssued = true;
            } else {
                ks.deleteEntry(TRIAL_ATTEST_ALIAS);
            }
        } catch (Throwable ignored) {
            try {
                ks.deleteEntry(TRIAL_ATTEST_ALIAS);
            } catch (Exception ignoredDel) {
            }
        }

        // 2. Fallback to StrongBox Hardware Chip Attestation on Android 9+ (API 28+) if TEE unavailable
        if (!attestationChainIssued && Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            KeyPairGenerator kpgSb = KeyPairGenerator.getInstance(
                    KeyProperties.KEY_ALGORITHM_EC, ANDROID_KEYSTORE);
            KeyGenParameterSpec sbSpec = new KeyGenParameterSpec.Builder(
                    TRIAL_ATTEST_ALIAS,
                    KeyProperties.PURPOSE_SIGN | KeyProperties.PURPOSE_VERIFY
            )
                    .setAlgorithmParameterSpec(new ECGenParameterSpec("secp256r1"))
                    .setDigests(KeyProperties.DIGEST_SHA256)
                    .setAttestationChallenge(challengeBytes)
                    .setIsStrongBoxBacked(true)
                    .build();
            kpgSb.initialize(sbSpec);
            kpgSb.generateKeyPair();
            strongBoxUsed = true;
            attestationChainIssued = true;
        }
        if (!attestationChainIssued) {
            throw new IllegalStateException(
                    "Hardware security chip attestation certificate chain could not be generated on this device."
            );
        }

        PrivateKey attestPriv = (PrivateKey) ks.getKey(TRIAL_ATTEST_ALIAS, null);
        PublicKey attestPub = ks.getCertificate(TRIAL_ATTEST_ALIAS).getPublicKey();
        Certificate[] rawChain = ks.getCertificateChain(TRIAL_ATTEST_ALIAS);

        boolean hardwareBackedKey = false;
        try {
            KeyFactory kf = KeyFactory.getInstance(attestPriv.getAlgorithm(), ANDROID_KEYSTORE);
            KeyInfo keyInfo = kf.getKeySpec(attestPriv, KeyInfo.class);
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                int secLevel = keyInfo.getSecurityLevel();
                hardwareBackedKey = (secLevel == KeyProperties.SECURITY_LEVEL_TRUSTED_ENVIRONMENT
                        || secLevel == KeyProperties.SECURITY_LEVEL_STRONGBOX);
            } else {
                //noinspection deprecation
                hardwareBackedKey = keyInfo.isInsideSecureHardware();
            }
        } catch (Throwable ignored) {
        }

        List<String> certChainB64 = new ArrayList<>();
        if (rawChain != null) {
            for (Certificate c : rawChain) {
                if (c != null) {
                    certChainB64.add(Base64.encodeToString(c.getEncoded(), Base64.NO_WRAP));
                }
            }
        }

        String attestPubSpkiB64 = Base64.encodeToString(attestPub.getEncoded(), Base64.NO_WRAP);
        String msgToSign = "lx-chip-trial-v1:" + challengeId + ":" + challenge + ":" + boundKeyHash;

        Signature attestSigner = Signature.getInstance("SHA256withECDSA");
        attestSigner.initSign(attestPriv);
        attestSigner.update(msgToSign.getBytes(StandardCharsets.UTF_8));
        String attestSigB64 = Base64.encodeToString(attestSigner.sign(), Base64.NO_WRAP);

        try {
            ks.deleteEntry(TRIAL_ATTEST_ALIAS);
        } catch (Exception ignored) {
        }

        String boundDeviceSigB64 = signEcdsaSha256B64(msgToSign);
        String chipEnvelope = LearnixNativeCore.buildChipEnvelope(
                context,
                widevineId,
                challenge,
                boundKeyHash
        );
        String piNonce = PlayIntegrityClient.deriveBoundNonce(
                challengeId,
                challenge,
                boundKeyHash,
                "TRIAL"
        );
        String rawPiToken = PlayIntegrityClient.requestRawTokenSync(context, piNonce, null, 7000L);

        Map<String, Object> payload = new HashMap<>();
        payload.put("challengeId", challengeId);
        payload.put("chipEnvelope", chipEnvelope);
        payload.put("attestPublicKeySpkiB64", attestPubSpkiB64);
        payload.put("attestSignatureB64", attestSigB64);
        payload.put("boundDeviceSignatureB64", boundDeviceSigB64);
        payload.put("attestationCertChainB64", certChainB64);
        payload.put("hardwareBackedKey", hardwareBackedKey);
        payload.put("strongBoxBacked", strongBoxUsed);
        payload.put("deviceLabel", getDeviceLabel());
        payload.put("playIntegrityToken", rawPiToken);
        return payload;
    }

    /**
     * Generates a strict Hardware Keystore TEE/StrongBox X.509 Key Attestation + C++ `LXCHIP1` proof
     * for server-side verification of Login (`AUTH_LOGIN`) and Enrolled Course Offline Downloads (`VIDEO_DOWNLOAD:<lessonId>`).
     * Never falls back to unattested software keys — rooted/unlocked/repackaged devices fail server verification.
     */
    public static synchronized Map<String, Object> buildHardwareIntegrityAttestation(
            Context context,
            String challengeId,
            String challenge,
            String purposeDomain,
            boolean requireDirectNetworkNoVpn
    ) throws Exception {
        return buildHardwareIntegrityAttestation(
                context,
                challengeId,
                challenge,
                purposeDomain,
                requireDirectNetworkNoVpn,
                null
        );
    }

    public static synchronized Map<String, Object> buildHardwareIntegrityAttestation(
            Context context,
            String challengeId,
            String challenge,
            String purposeDomain,
            boolean requireDirectNetworkNoVpn,
            String cloudProjectNumber
    ) throws Exception {
        if (LearnixNativeCore.getAndroidUserSlot() != 0) {
            throw new IllegalStateException(
                    "Dual-app clone spaces and secondary phone profiles are not supported."
            );
        }
        if (requireDirectNetworkNoVpn && LearnixNativeCore.isVpnOrProxyActive(context)) {
            throw new IllegalStateException(
                    "VPN or Proxy detected. Please turn off VPN/Proxy to download lessons."
            );
        }

        byte[] widevineId = readWidevineChipUniqueId();
        if (widevineId == null) {
            widevineId = new byte[0];
        }

        String boundKeyHash = getDeviceKeyHash();
        byte[] challengeBytes = challenge.getBytes(StandardCharsets.UTF_8);
        String attestAlias = "learnix_hw_action_attest_v1";

        KeyStore ks = KeyStore.getInstance(ANDROID_KEYSTORE);
        ks.load(null);
        if (ks.containsAlias(attestAlias)) {
            try {
                ks.deleteEntry(attestAlias);
            } catch (Exception ignored) {
            }
        }

        boolean strongBoxUsed = false;
        boolean attestationChainIssued = false;

        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.N) {
            throw new IllegalStateException(
                    "Hardware security chip attestation requires Android 7.0+ with TEE Keystore."
            );
        }

        // 1. Prefer fast standard TEE Hardware KeyMint/Keymaster Attestation first (~35ms, universal ASN.1 support)
        try {
            KeyPairGenerator kpgTee = KeyPairGenerator.getInstance(
                    KeyProperties.KEY_ALGORITHM_EC, ANDROID_KEYSTORE);
            KeyGenParameterSpec teeSpec = new KeyGenParameterSpec.Builder(
                    attestAlias,
                    KeyProperties.PURPOSE_SIGN | KeyProperties.PURPOSE_VERIFY
            )
                    .setAlgorithmParameterSpec(new ECGenParameterSpec("secp256r1"))
                    .setDigests(KeyProperties.DIGEST_SHA256)
                    .setAttestationChallenge(challengeBytes)
                    .build();
            kpgTee.initialize(teeSpec);
            kpgTee.generateKeyPair();
            Certificate[] teeChain = ks.getCertificateChain(attestAlias);
            if (teeChain != null && teeChain.length >= 2) {
                attestationChainIssued = true;
            } else {
                ks.deleteEntry(attestAlias);
            }
        } catch (Throwable ignored) {
            try {
                ks.deleteEntry(attestAlias);
            } catch (Exception ignoredDel) {
            }
        }

        // 2. Fallback to StrongBox Hardware Chip Attestation on Android 9+ if TEE threw
        if (!attestationChainIssued && Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            KeyPairGenerator kpgSb = KeyPairGenerator.getInstance(
                    KeyProperties.KEY_ALGORITHM_EC, ANDROID_KEYSTORE);
            KeyGenParameterSpec sbSpec = new KeyGenParameterSpec.Builder(
                    attestAlias,
                    KeyProperties.PURPOSE_SIGN | KeyProperties.PURPOSE_VERIFY
            )
                    .setAlgorithmParameterSpec(new ECGenParameterSpec("secp256r1"))
                    .setDigests(KeyProperties.DIGEST_SHA256)
                    .setAttestationChallenge(challengeBytes)
                    .setIsStrongBoxBacked(true)
                    .build();
            kpgSb.initialize(sbSpec);
            kpgSb.generateKeyPair();
            strongBoxUsed = true;
            attestationChainIssued = true;
        }
        if (!attestationChainIssued) {
            throw new IllegalStateException(
                    "Hardware security chip attestation certificate chain could not be generated on this device."
            );
        }

        PrivateKey attestPriv = (PrivateKey) ks.getKey(attestAlias, null);
        PublicKey attestPub = ks.getCertificate(attestAlias).getPublicKey();
        Certificate[] rawChain = ks.getCertificateChain(attestAlias);

        boolean hardwareBackedKey = false;
        try {
            KeyFactory kf = KeyFactory.getInstance(attestPriv.getAlgorithm(), ANDROID_KEYSTORE);
            KeyInfo keyInfo = kf.getKeySpec(attestPriv, KeyInfo.class);
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                int secLevel = keyInfo.getSecurityLevel();
                hardwareBackedKey = (secLevel == KeyProperties.SECURITY_LEVEL_TRUSTED_ENVIRONMENT
                        || secLevel == KeyProperties.SECURITY_LEVEL_STRONGBOX);
            } else {
                //noinspection deprecation
                hardwareBackedKey = keyInfo.isInsideSecureHardware();
            }
        } catch (Throwable ignored) {
        }

        List<String> certChainB64 = new ArrayList<>();
        if (rawChain != null) {
            for (Certificate c : rawChain) {
                if (c != null) {
                    certChainB64.add(Base64.encodeToString(c.getEncoded(), Base64.NO_WRAP));
                }
            }
        }

        String attestPubSpkiB64 = Base64.encodeToString(attestPub.getEncoded(), Base64.NO_WRAP);
        String msgToSign = "lx-hw-attest-v1:" + purposeDomain + ":" + challengeId + ":" + challenge + ":" + boundKeyHash;

        Signature attestSigner = Signature.getInstance("SHA256withECDSA");
        attestSigner.initSign(attestPriv);
        attestSigner.update(msgToSign.getBytes(StandardCharsets.UTF_8));
        String attestSigB64 = Base64.encodeToString(attestSigner.sign(), Base64.NO_WRAP);

        try {
            ks.deleteEntry(attestAlias);
        } catch (Exception ignored) {
        }

        String boundDeviceSigB64 = signEcdsaSha256B64(msgToSign);
        String chipEnvelope = LearnixNativeCore.buildChipEnvelope(
                context,
                widevineId,
                challenge,
                boundKeyHash
        );
        String piNonce = PlayIntegrityClient.deriveBoundNonce(
                challengeId,
                challenge,
                boundKeyHash,
                purposeDomain
        );
        String rawPiToken = PlayIntegrityClient.requestRawTokenSync(
                context,
                piNonce,
                cloudProjectNumber,
                7000L
        );

        Map<String, Object> out = new HashMap<>();
        out.put("challengeId", challengeId);
        out.put("chipEnvelope", chipEnvelope);
        out.put("attestPublicKeySpkiB64", attestPubSpkiB64);
        out.put("attestSignatureB64", attestSigB64);
        out.put("boundDeviceSignatureB64", boundDeviceSigB64);
        out.put("attestationCertChainB64", certChainB64);
        out.put("hardwareBackedKey", hardwareBackedKey);
        out.put("strongBoxBacked", strongBoxUsed);
        out.put("deviceLabel", getDeviceLabel());
        out.put("playIntegrityToken", rawPiToken);
        return out;
    }

    public static String signEcdsaSha256B64(String message) throws Exception {
        KeyStore ks = KeyStore.getInstance(ANDROID_KEYSTORE);
        ks.load(null);
        if (!ks.containsAlias(EC_KEY_ALIAS)) {
            ensureEcKeyPair();
        }
        PrivateKey privateKey = (PrivateKey) ks.getKey(EC_KEY_ALIAS, null);
        Signature sig = Signature.getInstance("SHA256withECDSA");
        sig.initSign(privateKey);
        sig.update(message.getBytes(StandardCharsets.UTF_8));
        byte[] derSig = sig.sign();
        return Base64.encodeToString(derSig, Base64.NO_WRAP);
    }

    /**
     * Signs backend binding challenge: `learnix-bind-v2:${challengeId}:${challenge}:APK`
     */
    public static String signBindingChallenge(String challengeId, String challenge) throws Exception {
        String msg = "learnix-bind-v2:" + challengeId + ":" + challenge + ":APK";
        return signEcdsaSha256B64(msg);
    }

    /**
     * Signs per-request DPoP proof: `lx-dpop-v2:${METHOD}:${CANONICAL_PATH}:${TS}:${NONCE}:${deviceKeyHash}`
     */
    public static String signDpopProof(String method, String canonicalPath, String ts, String nonce) throws Exception {
        String keyHash = getDeviceKeyHash();
        String msg = "lx-dpop-v2:" + method.toUpperCase() + ":" + canonicalPath + ":" + ts + ":" + nonce + ":" + keyHash;
        return signEcdsaSha256B64(msg);
    }

    /**
     * Signs BSA stream request proof: HMAC-SHA256(proofSeed, `${METHOD}:${CANONICAL_PATH}:${ts}:${nonce}`)
     */
    public static String signBsaProof(String proofSeed, String method, String canonicalPath, String ts, String nonce) throws Exception {
        Mac mac = Mac.getInstance("HmacSHA256");
        mac.init(new SecretKeySpec(proofSeed.getBytes(StandardCharsets.UTF_8), "HmacSHA256"));
        String msg = method.toUpperCase() + ":" + canonicalPath + ":" + ts + ":" + nonce;
        return toHex(mac.doFinal(msg.getBytes(StandardCharsets.UTF_8)));
    }

    public static String randomNonceHex(int numBytes) {
        byte[] buf = new byte[numBytes];
        SECURE_RANDOM.nextBytes(buf);
        return toHex(buf);
    }

    public static String sha256Hex(byte[] data) throws Exception {
        MessageDigest md = MessageDigest.getInstance("SHA-256");
        return toHex(md.digest(data));
    }

    private static String toHex(byte[] bytes) {
        char[] hexChars = new char[bytes.length * 2];
        final char[] alphabet = "0123456789abcdef".toCharArray();
        for (int i = 0; i < bytes.length; i++) {
            int v = bytes[i] & 0xFF;
            hexChars[i * 2] = alphabet[v >>> 4];
            hexChars[i * 2 + 1] = alphabet[v & 0x0F];
        }
        return new String(hexChars);
    }
}
