package com.learnix.app.core;

import android.content.Context;
import android.util.Base64;

import com.google.android.gms.tasks.Task;
import com.google.android.gms.tasks.Tasks;
import com.google.android.play.core.integrity.IntegrityManager;
import com.google.android.play.core.integrity.IntegrityManagerFactory;
import com.google.android.play.core.integrity.IntegrityServiceException;
import com.google.android.play.core.integrity.IntegrityTokenRequest;
import com.google.android.play.core.integrity.IntegrityTokenResponse;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.concurrent.TimeUnit;

/**
 * Raw Google Play Integrity Token Client (Zero Client-Side Evaluation / Zero Client Fallback).
 *
 * - Derives the exact 48-byte URL-safe Base64 nonce bound to the server's single-use challenge,
 *   the device's non-extractable Hardware Keystore ECDSA key hash, and the action purpose.
 * - Requests the encrypted Play Integrity JWE token from Google Play Services and sends the raw
 *   opaque token string directly to the Learnix backend.
 * - NEVER parses, trusts, or falls back on any integrity result client-side; 100% of token
 *   decryption, signature verification, nonce validation, and verdict enforcement happen on the backend.
 */
public final class PlayIntegrityClient {
    private PlayIntegrityClient() {}

    /**
     * Matches `deriveBoundPlayIntegrityNonce` in `backend/src/lib/playIntegrityVerifier.ts` byte-for-byte.
     */
    public static String deriveBoundNonce(
            String challengeId,
            String challenge,
            String deviceKeyHash,
            String purposeDomain
    ) throws Exception {
        String inputA = "lx-pi-v1:" + purposeDomain + ":" + challengeId + ":" + challenge + ":" + deviceKeyHash;
        String inputB = "lx-pi-tail:" + challenge + ":" + deviceKeyHash;

        MessageDigest shaA = MessageDigest.getInstance("SHA-256");
        byte[] hashA = shaA.digest(inputA.getBytes(StandardCharsets.UTF_8));

        MessageDigest shaB = MessageDigest.getInstance("SHA-256");
        byte[] fullB = shaB.digest(inputB.getBytes(StandardCharsets.UTF_8));

        byte[] combined = new byte[48];
        System.arraycopy(hashA, 0, combined, 0, 32);
        System.arraycopy(fullB, 0, combined, 32, 16);

        return Base64.encodeToString(
                combined,
                Base64.URL_SAFE | Base64.NO_WRAP | Base64.NO_PADDING
        );
    }

    /**
     * Synchronously requests a raw Play Integrity token on a background worker thread.
     * Never evaluates verdicts locally — returns either the raw JWE token or `"ERR:<code>"`
     * so the backend makes 100% of the authorization decision.
     */
    public static String requestRawTokenSync(
            Context context,
            String boundNonceB64Url,
            String cloudProjectNumberStr,
            long timeoutMs
    ) {
        if (context == null || boundNonceB64Url == null || boundNonceB64Url.length() < 16) {
            return "ERR:INVALID_ARGS";
        }
        try {
            IntegrityManager manager = IntegrityManagerFactory.create(context.getApplicationContext());
            IntegrityTokenRequest.Builder reqBuilder = IntegrityTokenRequest.builder()
                    .setNonce(boundNonceB64Url);

            if (cloudProjectNumberStr != null && !cloudProjectNumberStr.trim().isEmpty()) {
                try {
                    long projectNum = Long.parseLong(cloudProjectNumberStr.trim());
                    if (projectNum > 0L) {
                        reqBuilder.setCloudProjectNumber(projectNum);
                    }
                } catch (NumberFormatException ignored) {
                }
            }

            Task<IntegrityTokenResponse> task = manager.requestIntegrityToken(reqBuilder.build());
            IntegrityTokenResponse response = Tasks.await(
                    task,
                    Math.max(3000L, timeoutMs),
                    TimeUnit.MILLISECONDS
            );
            String rawToken = response != null ? response.token() : null;
            if (rawToken != null && !rawToken.trim().isEmpty()) {
                return rawToken.trim();
            }
            return "ERR:EMPTY_TOKEN";
        } catch (Exception e) {
            Throwable cause = e.getCause() != null ? e.getCause() : e;
            if (cause instanceof IntegrityServiceException) {
                int code = ((IntegrityServiceException) cause).getErrorCode();
                return "ERR:GMS_" + code;
            }
            return "ERR:EXC";
        }
    }
}
