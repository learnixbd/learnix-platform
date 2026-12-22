package com.learnix.app.core;

import android.content.Context;
import android.os.Build;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.Base64;

import java.nio.charset.StandardCharsets;
import java.security.KeyPairGenerator;
import java.security.KeyStore;
import java.security.MessageDigest;
import java.security.PrivateKey;
import java.security.PublicKey;
import java.security.SecureRandom;
import java.security.Signature;
import java.security.spec.ECGenParameterSpec;

import javax.crypto.KeyGenerator;
import javax.crypto.Mac;
import javax.crypto.SecretKey;
import javax.crypto.spec.SecretKeySpec;

/**
 * Hardware-backed Android KeyStore ECDSA P-256 identity (1-ID = 1-Device + DPoP)
 * and AES-256-GCM vault key for private offline lesson encryption.
 */
public final class DeviceCrypto {
    private static final String ANDROID_KEYSTORE = "AndroidKeyStore";
    private static final String EC_KEY_ALIAS = "learnix_device_ec_p256_v2";
    private static final String VAULT_AES_ALIAS = "learnix_vault_aes256_v1";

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
