package com.learnix.app;

import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.os.Debug;
import android.provider.Settings;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.Base64;
import android.view.WindowManager;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.File;
import java.nio.charset.StandardCharsets;
import java.security.KeyPairGenerator;
import java.security.KeyStore;
import java.security.MessageDigest;
import java.security.PrivateKey;
import java.security.PublicKey;
import java.security.Signature;
import java.security.cert.Certificate;
import java.security.spec.ECGenParameterSpec;

/**
 * Native Android security & hardware attestation bridge for Learnix Mobile App:
 * - Enforces WindowManager.LayoutParams.FLAG_SECURE (blocks screenshots & screen recording)
 * - Collects root / su / debugger / emulator integrity signals
 * - Generates hardware-backed ECDSA keypair in Android Keystore (StrongBox or TEE)
 *   with server-supplied attestation challenge and signs hardware-bound offline download proofs
 */
@CapacitorPlugin(name = "LearnixSecurity")
public class LearnixSecurityPlugin extends Plugin {

    private static final String ATTEST_KEY_ALIAS = "learnix_hw_attest_ec_v1";

    @PluginMethod
    public void enableScreenProtection(PluginCall call) {
        if (getActivity() != null) {
            getActivity().runOnUiThread(() ->
                getActivity().getWindow().setFlags(
                    WindowManager.LayoutParams.FLAG_SECURE,
                    WindowManager.LayoutParams.FLAG_SECURE
                )
            );
        }
        JSObject ret = new JSObject();
        ret.put("enabled", true);
        call.resolve(ret);
    }

    @PluginMethod
    public void checkDeviceIntegrity(PluginCall call) {
        int nativeFlags = LearnixNativeCore.nativeGetThreatFlags();
        JSObject ret = buildIntegrityObject();
        ret.put("hardwareFingerprint", computeHardwareFingerprint());
        ret.put("nativeVerified", nativeFlags == 0);
        ret.put("nativeThreatFlags", nativeFlags);
        call.resolve(ret);
    }

    @PluginMethod
    public void getAppVersion(PluginCall call) {
        JSObject ret = new JSObject();
        ret.put("versionCode", BuildConfig.VERSION_CODE);
        ret.put("versionName", BuildConfig.VERSION_NAME);
        ret.put("updateWebsiteUrl", LearnixNativeCore.nativeGetUpdateWebsiteUrl());
        call.resolve(ret);
    }

    @PluginMethod
    public void getNativeRequestProof(PluginCall call) {
        String payload = call.getString("payload", "");
        String signature = LearnixNativeCore.nativeComputeRequestProof(payload);
        JSObject ret = new JSObject();
        ret.put("signature", signature);
        call.resolve(ret);
    }

    @PluginMethod
    public void openExternalUrl(PluginCall call) {
        String url = call.getString("url");
        if (url == null || url.isEmpty()) {
            url = LearnixNativeCore.nativeGetUpdateWebsiteUrl();
        }
        try {
            Intent intent = new Intent(Intent.ACTION_VIEW, Uri.parse(url));
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(intent);
            JSObject ret = new JSObject();
            ret.put("opened", true);
            call.resolve(ret);
        } catch (Exception e) {
            call.reject("Unable to open URL: " + e.getMessage());
        }
    }

    /**
     * Generates a fresh hardware-attested ECDSA keypair bound to the server challenge,
     * signs `${challenge}:${deviceId}:${hardwareFingerprint}` inside Android Keystore
     * (private key never leaves hardware TEE/StrongBox), and returns the proof bundle.
     */
    @PluginMethod
    public void getHardwareAttestation(PluginCall call) {
        String challenge = call.getString("challenge");
        String deviceId = call.getString("deviceId");
        if (challenge == null || challenge.isEmpty() || deviceId == null || deviceId.isEmpty()) {
            call.reject("Missing challenge or deviceId");
            return;
        }

        try {
            KeyStore ks = KeyStore.getInstance("AndroidKeyStore");
            ks.load(null);
            if (ks.containsAlias(ATTEST_KEY_ALIAS)) {
                ks.deleteEntry(ATTEST_KEY_ALIAS);
            }

            boolean strongBoxBacked = false;
            KeyPairGenerator kpg = KeyPairGenerator.getInstance(
                KeyProperties.KEY_ALGORITHM_EC,
                "AndroidKeyStore"
            );

            // Try StrongBox Hardware Security Module first (API 28+), then fall back to TEE Keystore
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                try {
                    KeyGenParameterSpec.Builder sbBuilder = new KeyGenParameterSpec.Builder(
                        ATTEST_KEY_ALIAS,
                        KeyProperties.PURPOSE_SIGN
                    )
                        .setAlgorithmParameterSpec(new ECGenParameterSpec("secp256r1"))
                        .setDigests(KeyProperties.DIGEST_SHA256)
                        .setAttestationChallenge(challenge.getBytes(StandardCharsets.UTF_8))
                        .setIsStrongBoxBacked(true);
                    kpg.initialize(sbBuilder.build());
                    kpg.generateKeyPair();
                    strongBoxBacked = true;
                } catch (Exception ignored) {
                    strongBoxBacked = false;
                }
            }

            if (!strongBoxBacked) {
                KeyGenParameterSpec.Builder teeBuilder = new KeyGenParameterSpec.Builder(
                    ATTEST_KEY_ALIAS,
                    KeyProperties.PURPOSE_SIGN
                )
                    .setAlgorithmParameterSpec(new ECGenParameterSpec("secp256r1"))
                    .setDigests(KeyProperties.DIGEST_SHA256);

                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
                    teeBuilder.setAttestationChallenge(challenge.getBytes(StandardCharsets.UTF_8));
                }
                kpg.initialize(teeBuilder.build());
                kpg.generateKeyPair();
            }

            PrivateKey privateKey = (PrivateKey) ks.getKey(ATTEST_KEY_ALIAS, null);
            Certificate[] certChain = ks.getCertificateChain(ATTEST_KEY_ALIAS);
            if (privateKey == null || certChain == null || certChain.length == 0) {
                call.reject("Android Keystore failed to produce attestation certificate chain");
                return;
            }

            PublicKey publicKey = certChain[0].getPublicKey();
            String hardwareFingerprint = computeHardwareFingerprint();
            String message = challenge + ":" + deviceId + ":" + hardwareFingerprint;

            Signature signer = Signature.getInstance("SHA256withECDSA");
            signer.initSign(privateKey);
            signer.update(message.getBytes(StandardCharsets.UTF_8));
            byte[] signatureBytes = signer.sign();

            JSArray certsB64 = new JSArray();
            for (Certificate cert : certChain) {
                certsB64.put(Base64.encodeToString(cert.getEncoded(), Base64.NO_WRAP));
            }

            JSObject ret = new JSObject();
            ret.put("hardwareFingerprint", hardwareFingerprint);
            ret.put("publicKeySpkiB64", Base64.encodeToString(publicKey.getEncoded(), Base64.NO_WRAP));
            ret.put("signatureB64", Base64.encodeToString(signatureBytes, Base64.NO_WRAP));
            ret.put("attestationCertChainB64", certsB64);
            ret.put("strongBoxBacked", strongBoxBacked);
            ret.put("integrity", buildIntegrityObject());
            call.resolve(ret);
        } catch (Exception e) {
            call.reject("Hardware attestation failed: " + e.getMessage());
        }
    }

    private JSObject buildIntegrityObject() {
        JSObject ret = new JSObject();
        ret.put("isRooted", checkRootIndicators());
        ret.put("isDebuggerAttached", Debug.isDebuggerConnected() || Debug.waitingForDebugger());
        ret.put("isEmulator", checkEmulatorIndicators());
        ret.put("flagSecureEnabled", true);
        ret.put("keystoreHardwareBacked", isKeystoreAvailable());
        return ret;
    }

    private String computeHardwareFingerprint() {
        try {
            String androidId = Settings.Secure.getString(
                getContext().getContentResolver(),
                Settings.Secure.ANDROID_ID
            );
            String raw = String.valueOf(androidId) + "|" +
                Build.BOARD + "|" +
                Build.BRAND + "|" +
                Build.DEVICE + "|" +
                Build.HARDWARE + "|" +
                Build.MODEL + "|" +
                Build.PRODUCT;
            MessageDigest md = MessageDigest.getInstance("SHA-256");
            byte[] digest = md.digest(raw.getBytes(StandardCharsets.UTF_8));
            StringBuilder hex = new StringBuilder();
            for (byte b : digest) {
                hex.append(String.format("%02x", b));
            }
            return hex.toString();
        } catch (Exception e) {
            return "unknown-hw";
        }
    }

    private boolean checkRootIndicators() {
        String buildTags = Build.TAGS;
        if (buildTags != null && buildTags.contains("test-keys")) return true;
        String[] paths = new String[] {
            "/system/app/Superuser.apk",
            "/sbin/su",
            "/system/bin/su",
            "/system/xbin/su",
            "/data/local/xbin/su",
            "/data/local/bin/su",
            "/su/bin/su"
        };
        for (String p : paths) {
            if (new File(p).exists()) return true;
        }
        return false;
    }

    private boolean checkEmulatorIndicators() {
        return Build.FINGERPRINT.startsWith("generic")
            || Build.MODEL.contains("Emulator")
            || Build.MODEL.contains("Android SDK built for x86")
            || Build.HARDWARE.contains("goldfish")
            || Build.HARDWARE.contains("ranchu");
    }

    private boolean isKeystoreAvailable() {
        try {
            KeyStore ks = KeyStore.getInstance("AndroidKeyStore");
            ks.load(null);
            return true;
        } catch (Exception e) {
            return false;
        }
    }
}
