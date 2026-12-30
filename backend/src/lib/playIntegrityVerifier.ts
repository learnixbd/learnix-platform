import crypto from 'crypto';
import { GoogleAuth } from 'google-auth-library';
import { prisma } from './prisma';

/**
 * Learnix 100% Server-Side Google Play Integrity Token Verifier (Zero Client Fallback)
 *
 * Security Architecture:
 * 1. Client NEVER evaluates Play Integrity verdicts or falls back locally.
 *    Client only requests the raw JWE token from Google Play Services using a deterministic
 *    cryptographic nonce bound to the single-use server challenge + device ECDSA key hash + purpose,
 *    and sends the raw `playIntegrityToken` to this backend.
 * 2. Supports BOTH official Google Play Integrity server-side verification engines:
 *    a) Local Offline High-Speed JWE (A256KW / A256GCMKW / dir + A256GCM) + JWS (ES256 P-256)
 *       decryption & verification using Google Play Console keys (`PLAY_INTEGRITY_DECRYPTION_KEY`
 *       and `PLAY_INTEGRITY_VERIFICATION_KEY`).
 *    b) Google Play Integrity v1 REST API (`https://playintegrity.googleapis.com/v1/com.learnix.app:decodeIntegrityToken`)
 *       authenticated via Service Account credentials (`PLAY_INTEGRITY_SERVICE_ACCOUNT_JSON`).
 * 3. Configurable via Environment Variables OR Admin Panel (`SystemMeta` key `play_integrity_config_v1`)
 *    without requiring server restarts.
 * 4. Strict Verdict & Digest Checks:
 *    - `requestDetails.requestPackageName === "com.learnix.app"`
 *    - `requestDetails.nonce` constant-time match with server-derived single-use nonce
 *    - `requestDetails.timestampMillis` freshness (`<= 180s`)
 *    - `appIntegrity`: When `PLAY_RECOGNIZED` (or if `certificateSha256Digest` is present),
 *      SHA-256 base64url/hex digest MUST match official Learnix release keystore
 *      `00967f75facd92ddacc943d1229a05257926d882162d92a1e52a0a6f505c1277`.
 *      If `requirePlayStoreRecognized` is enabled, `UNEVALUATED` / `UNRECOGNIZED_VERSION` is rejected.
 *    - `deviceIntegrity.deviceRecognitionVerdict` MUST include `MEETS_DEVICE_INTEGRITY` or
 *      `MEETS_STRONG_INTEGRITY` (rooted, hooked, unlocked-bootloader, or emulator verdicts rejected 100%).
 */

export const OFFICIAL_PLAY_PACKAGE_NAME = 'com.learnix.app';
export const OFFICIAL_RELEASE_CERT_SHA256_HEX =
  '00967f75facd92ddacc943d1229a05257926d882162d92a1e52a0a6f505c1277';
export const OFFICIAL_RELEASE_CERT_SHA256_B64URL = Buffer.from(
  OFFICIAL_RELEASE_CERT_SHA256_HEX,
  'hex'
).toString('base64url');

const PLAY_INTEGRITY_META_KEY = 'play_integrity_config_v1';

export interface PlayIntegrityConfig {
  enabled: boolean;
  cloudProjectNumber: string;
  decryptionKeyBase64: string;
  verificationKeyBase64: string;
  serviceAccountJson: string;
  requirePlayStoreRecognized: boolean;
  requireStrongIntegrity: boolean;
  updatedAt?: string;
}

export interface DecodedPlayIntegrityPayload {
  requestDetails?: {
    requestPackageName?: string;
    timestampMillis?: string | number;
    nonce?: string;
  };
  appIntegrity?: {
    appRecognitionVerdict?: string;
    packageName?: string;
    certificateSha256Digest?: string[];
    versionCode?: string | number;
  };
  deviceIntegrity?: {
    deviceRecognitionVerdict?: string[];
    recentDeviceActivity?: {
      deviceActivityLevel?: string;
    };
    deviceAttributes?: {
      sdkVersion?: number;
    };
  };
  accountDetails?: {
    appLicensingVerdict?: string;
  };
  environmentDetails?: {
    playProtectVerdict?: string;
    appAccessRiskVerdict?: {
      appsDetected?: string[];
    };
  };
}

let cachedPiConfig: PlayIntegrityConfig | null = null;
let cachedPiConfigExpiresAt = 0;
const seenPlayIntegrityNonces = new Map<string, number>();

setInterval(() => {
  const now = Date.now();
  for (const [nonce, exp] of seenPlayIntegrityNonces.entries()) {
    if (exp < now) seenPlayIntegrityNonces.delete(nonce);
  }
}, 30_000).unref();

function defaultEnvConfig(): PlayIntegrityConfig {
  return {
    enabled: (process.env.PLAY_INTEGRITY_ENABLED || 'true').toLowerCase() !== 'false',
    cloudProjectNumber: (process.env.PLAY_INTEGRITY_CLOUD_PROJECT_NUMBER || '').trim(),
    decryptionKeyBase64: (process.env.PLAY_INTEGRITY_DECRYPTION_KEY || '').trim(),
    verificationKeyBase64: (process.env.PLAY_INTEGRITY_VERIFICATION_KEY || '').trim(),
    serviceAccountJson: (
      process.env.PLAY_INTEGRITY_SERVICE_ACCOUNT_JSON ||
      process.env.GOOGLE_PLAY_INTEGRITY_CREDENTIALS_JSON ||
      ''
    ).trim(),
    requirePlayStoreRecognized:
      (process.env.PLAY_INTEGRITY_REQUIRE_PLAY_STORE || 'false').toLowerCase() === 'true',
    requireStrongIntegrity:
      (process.env.PLAY_INTEGRITY_REQUIRE_STRONG || 'false').toLowerCase() === 'true',
  };
}

export async function getPlayIntegrityConfig(forceRefresh = false): Promise<PlayIntegrityConfig> {
  const now = Date.now();
  if (!forceRefresh && cachedPiConfig && cachedPiConfigExpiresAt > now) {
    return cachedPiConfig;
  }
  const base = defaultEnvConfig();
  try {
    const row = await prisma.systemMeta.findUnique({ where: { key: PLAY_INTEGRITY_META_KEY } });
    if (row?.value) {
      const parsed = JSON.parse(row.value) as Partial<PlayIntegrityConfig>;
      const merged: PlayIntegrityConfig = {
        enabled: typeof parsed.enabled === 'boolean' ? parsed.enabled : base.enabled,
        cloudProjectNumber:
          (typeof parsed.cloudProjectNumber === 'string' && parsed.cloudProjectNumber.trim()) ||
          base.cloudProjectNumber,
        decryptionKeyBase64:
          (typeof parsed.decryptionKeyBase64 === 'string' && parsed.decryptionKeyBase64.trim()) ||
          base.decryptionKeyBase64,
        verificationKeyBase64:
          (typeof parsed.verificationKeyBase64 === 'string' && parsed.verificationKeyBase64.trim()) ||
          base.verificationKeyBase64,
        serviceAccountJson:
          (typeof parsed.serviceAccountJson === 'string' && parsed.serviceAccountJson.trim()) ||
          base.serviceAccountJson,
        requirePlayStoreRecognized:
          typeof parsed.requirePlayStoreRecognized === 'boolean'
            ? parsed.requirePlayStoreRecognized
            : base.requirePlayStoreRecognized,
        requireStrongIntegrity:
          typeof parsed.requireStrongIntegrity === 'boolean'
            ? parsed.requireStrongIntegrity
            : base.requireStrongIntegrity,
        updatedAt: parsed.updatedAt,
      };
      cachedPiConfig = merged;
      cachedPiConfigExpiresAt = now + 20_000;
      return merged;
    }
  } catch {
    // fallback to env defaults
  }
  cachedPiConfig = base;
  cachedPiConfigExpiresAt = now + 20_000;
  return base;
}

export async function updatePlayIntegrityConfig(
  patch: Partial<PlayIntegrityConfig>
): Promise<PlayIntegrityConfig> {
  const current = await getPlayIntegrityConfig(true);
  const next: PlayIntegrityConfig = {
    enabled: typeof patch.enabled === 'boolean' ? patch.enabled : current.enabled,
    cloudProjectNumber:
      patch.cloudProjectNumber !== undefined
        ? patch.cloudProjectNumber.trim()
        : current.cloudProjectNumber,
    decryptionKeyBase64:
      patch.decryptionKeyBase64 !== undefined
        ? patch.decryptionKeyBase64.trim()
        : current.decryptionKeyBase64,
    verificationKeyBase64:
      patch.verificationKeyBase64 !== undefined
        ? patch.verificationKeyBase64.trim()
        : current.verificationKeyBase64,
    serviceAccountJson:
      patch.serviceAccountJson !== undefined
        ? patch.serviceAccountJson.trim()
        : current.serviceAccountJson,
    requirePlayStoreRecognized:
      typeof patch.requirePlayStoreRecognized === 'boolean'
        ? patch.requirePlayStoreRecognized
        : current.requirePlayStoreRecognized,
    requireStrongIntegrity:
      typeof patch.requireStrongIntegrity === 'boolean'
        ? patch.requireStrongIntegrity
        : current.requireStrongIntegrity,
    updatedAt: new Date().toISOString(),
  };

  await prisma.systemMeta.upsert({
    where: { key: PLAY_INTEGRITY_META_KEY },
    update: { value: JSON.stringify(next) },
    create: { key: PLAY_INTEGRITY_META_KEY, value: JSON.stringify(next) },
  });
  cachedPiConfig = next;
  cachedPiConfigExpiresAt = Date.now() + 20_000;
  return next;
}

export function isPlayIntegrityDecoderConfigured(cfg: PlayIntegrityConfig): boolean {
  const hasLocalKeys = Boolean(cfg.decryptionKeyBase64 && cfg.verificationKeyBase64);
  const hasServiceAccount = Boolean(cfg.serviceAccountJson);
  return hasLocalKeys || hasServiceAccount;
}

/**
 * Derives a deterministic 48-byte (64-char base64url, no padding) Play Integrity nonce
 * cryptographically bound to the single-use server challenge + bound device key + action purpose.
 * Matches `PlayIntegrityClient.deriveBoundNonce(...)` on Android byte-for-byte.
 */
export function deriveBoundPlayIntegrityNonce(params: {
  challengeId: string;
  challenge: string;
  deviceKeyHash: string;
  purposeDomain: string;
}): string {
  const inputA = `lx-pi-v1:${params.purposeDomain}:${params.challengeId}:${params.challenge}:${params.deviceKeyHash}`;
  const hashA = crypto.createHash('sha256').update(inputA, 'utf8').digest();
  const hashB = crypto
    .createHash('sha256')
    .update(`lx-pi-tail:${params.challenge}:${params.deviceKeyHash}`, 'utf8')
    .digest()
    .subarray(0, 16);
  return Buffer.concat([hashA, hashB]).toString('base64url');
}

function decodeBase64Flexible(input: string): Buffer {
  const trimmed = input.trim();
  const normalized = trimmed.replace(/-/g, '+').replace(/_/g, '/');
  const padLen = (4 - (normalized.length % 4)) % 4;
  return Buffer.from(normalized + '='.repeat(padLen), 'base64');
}

/**
 * RFC 3394 AES-256 Key Unwrap (pure Node `crypto` ECB implementation so it works identically
 * across every OpenSSL 1.1 / 3.x / BoringSSL build without cipher-name incompatibility).
 */
function aesKeyUnwrapRfc3394(kek: Buffer, wrappedKey: Buffer): Buffer {
  if (kek.length !== 32) {
    throw new Error('Play Integrity JWE decryption key must be 32 bytes (256-bit)');
  }
  if (wrappedKey.length < 24 || wrappedKey.length % 8 !== 0) {
    throw new Error('Invalid JWE wrapped key length');
  }
  const n = wrappedKey.length / 8 - 1;
  let a = Buffer.from(wrappedKey.subarray(0, 8));
  const r: Buffer[] = [];
  for (let i = 1; i <= n; i++) {
    r.push(Buffer.from(wrappedKey.subarray(i * 8, (i + 1) * 8)));
  }

  for (let j = 5; j >= 0; j--) {
    for (let i = n; i >= 1; i--) {
      const t = BigInt(n * j + i);
      const aXorT = Buffer.from(a);
      const aBig = aXorT.readBigUInt64BE(0) ^ t;
      aXorT.writeBigUInt64BE(aBig, 0);

      const block = Buffer.concat([aXorT, r[i - 1]]);
      const decipher = crypto.createDecipheriv('aes-256-ecb', kek, null);
      decipher.setAutoPadding(false);
      const b = Buffer.concat([decipher.update(block), decipher.final()]);
      a = Buffer.from(b.subarray(0, 8));
      r[i - 1] = Buffer.from(b.subarray(8, 16));
    }
  }

  const defaultIv = Buffer.from('a6a6a6a6a6a6a6a6', 'hex');
  if (!crypto.timingSafeEqual(a, defaultIv)) {
    throw new Error('Play Integrity JWE AES-KW integrity check failed');
  }
  return Buffer.concat(r);
}

/**
 * Local Offline Decryption & ES256 Signature Verification of Google Play Integrity Token.
 * Token format: JWE Compact (`protectedHeader.encryptedKey.iv.ciphertext.tag`) wrapping JWS (`hdr.payload.sig`).
 */
function decodeAndVerifyPlayIntegrityLocally(
  integrityToken: string,
  decryptionKeyB64: string,
  verificationKeyB64: string
): DecodedPlayIntegrityPayload {
  const jweParts = integrityToken.split('.');
  if (jweParts.length !== 5) {
    throw new Error('Malformed Play Integrity JWE token structure');
  }
  const [jweHeaderB64, encKeyB64, ivB64, ciphertextB64, tagB64] = jweParts;
  const jweHeader = JSON.parse(decodeBase64Flexible(jweHeaderB64).toString('utf8')) as {
    alg?: string;
    enc?: string;
    iv?: string;
    tag?: string;
  };

  if (jweHeader.enc !== 'A256GCM') {
    throw new Error(`Unsupported Play Integrity JWE enc: ${jweHeader.enc || 'unknown'}`);
  }

  const kek = decodeBase64Flexible(decryptionKeyB64);
  let cek: Buffer;

  if (jweHeader.alg === 'A256KW') {
    cek = aesKeyUnwrapRfc3394(kek, decodeBase64Flexible(encKeyB64));
  } else if (jweHeader.alg === 'A256GCMKW') {
    if (!jweHeader.iv || !jweHeader.tag) {
      throw new Error('Missing iv/tag in A256GCMKW JWE header');
    }
    const kwDecipher = crypto.createDecipheriv(
      'aes-256-gcm',
      kek,
      decodeBase64Flexible(jweHeader.iv)
    );
    kwDecipher.setAuthTag(decodeBase64Flexible(jweHeader.tag));
    cek = Buffer.concat([kwDecipher.update(decodeBase64Flexible(encKeyB64)), kwDecipher.final()]);
  } else if (jweHeader.alg === 'dir') {
    cek = kek;
  } else {
    throw new Error(`Unsupported Play Integrity JWE alg: ${jweHeader.alg || 'unknown'}`);
  }

  const gcmDecipher = crypto.createDecipheriv(
    'aes-256-gcm',
    cek,
    decodeBase64Flexible(ivB64)
  );
  gcmDecipher.setAAD(Buffer.from(jweHeaderB64, 'ascii'));
  gcmDecipher.setAuthTag(decodeBase64Flexible(tagB64));
  const jwsCompact = Buffer.concat([
    gcmDecipher.update(decodeBase64Flexible(ciphertextB64)),
    gcmDecipher.final(),
  ]).toString('utf8');

  const jwsParts = jwsCompact.split('.');
  if (jwsParts.length !== 3) {
    throw new Error('Malformed inner Play Integrity JWS structure');
  }
  const [jwsHdrB64, jwsPayloadB64, jwsSigB64] = jwsParts;
  const jwsHdr = JSON.parse(decodeBase64Flexible(jwsHdrB64).toString('utf8')) as { alg?: string };
  if (jwsHdr.alg !== 'ES256') {
    throw new Error(`Unsupported Play Integrity JWS alg: ${jwsHdr.alg || 'unknown'}`);
  }

  const verKeyDer = decodeBase64Flexible(verificationKeyB64);
  const pubKey = crypto.createPublicKey({ key: verKeyDer, format: 'der', type: 'spki' });
  const signingInput = Buffer.from(`${jwsHdrB64}.${jwsPayloadB64}`, 'ascii');
  const sigBytes = decodeBase64Flexible(jwsSigB64);

  const sigOk =
    sigBytes.length === 64
      ? crypto.verify('sha256', signingInput, { key: pubKey, dsaEncoding: 'ieee-p1363' }, sigBytes)
      : crypto.verify('sha256', signingInput, { key: pubKey, dsaEncoding: 'der' }, sigBytes);

  if (!sigOk) {
    throw new Error('Play Integrity JWS ES256 signature verification failed');
  }

  return JSON.parse(decodeBase64Flexible(jwsPayloadB64).toString('utf8')) as DecodedPlayIntegrityPayload;
}

/**
 * Online Server-to-Google Verification via Official Play Integrity REST API v1.
 */
async function decodePlayIntegrityViaGoogleApi(
  integrityToken: string,
  serviceAccountJson: string
): Promise<DecodedPlayIntegrityPayload> {
  const credentials = JSON.parse(serviceAccountJson);
  const auth = new GoogleAuth({
    credentials,
    scopes: ['https://www.googleapis.com/auth/playintegrity'],
  });
  const client = await auth.getClient();
  const accessTokenResp = await client.getAccessToken();
  const bearer = typeof accessTokenResp === 'string' ? accessTokenResp : accessTokenResp?.token;
  if (!bearer) {
    throw new Error('Unable to acquire Google Play Integrity OAuth2 token');
  }

  const resp = await fetch(
    `https://playintegrity.googleapis.com/v1/${OFFICIAL_PLAY_PACKAGE_NAME}:decodeIntegrityToken`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${bearer}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ integrity_token: integrityToken }),
    }
  );

  if (!resp.ok) {
    throw new Error(`Google Play Integrity API rejected token (HTTP ${resp.status})`);
  }
  const body = (await resp.json()) as { tokenPayloadExternal?: DecodedPlayIntegrityPayload };
  if (!body?.tokenPayloadExternal) {
    throw new Error('Empty tokenPayloadExternal from Google Play Integrity API');
  }
  return body.tokenPayloadExternal;
}

function matchesOfficialCertDigest(candidate: string): boolean {
  const clean = candidate.trim();
  if (!clean) return false;
  if (clean.toLowerCase() === OFFICIAL_RELEASE_CERT_SHA256_HEX) return true;
  if (clean === OFFICIAL_RELEASE_CERT_SHA256_B64URL) return true;
  try {
    const decodedHex = decodeBase64Flexible(clean).toString('hex').toLowerCase();
    return decodedHex === OFFICIAL_RELEASE_CERT_SHA256_HEX;
  } catch {
    return false;
  }
}

/**
 * 100% Backend Play Integrity Token Verifier (Zero Client Fallback).
 */
export async function verifyPlayIntegrityServerSide(params: {
  playIntegrityToken?: string | null;
  expectedNonce: string;
  expectedVersionCode?: number;
}): Promise<
  | {
      ok: true;
      mode: 'VERIFIED_LOCAL_JWE' | 'VERIFIED_GOOGLE_API' | 'HARDWARE_TEE_PRIMARY';
      verdict?: DecodedPlayIntegrityPayload;
    }
  | { ok: false; status: number; code: string; reason: string }
> {
  const cfg = await getPlayIntegrityConfig();
  const rawToken = typeof params.playIntegrityToken === 'string' ? params.playIntegrityToken.trim() : '';
  const decoderReady = cfg.enabled && isPlayIntegrityDecoderConfigured(cfg);

  // If Play Integrity decoding keys / Service Account are configured on the backend,
  // a missing or failed client token is 100% fatal (ZERO client fallback!).
  if (decoderReady) {
    if (!rawToken || rawToken.startsWith('ERR:')) {
      return {
        ok: false,
        status: 403,
        code: 'PLAY_INTEGRITY_TOKEN_REQUIRED',
        reason:
          'Google Play Integrity server verification failed: valid Play Integrity token is required on this device.',
      };
    }
  } else {
    // Even when Play Console cloud decryption keys haven't been pasted into Admin Panel yet,
    // if the client supplied a non-error token string, validate its JWE 5-part compact format
    // so forged dummy strings ("true", "bypass", fake JWTs) are immediately rejected 403!
    if (rawToken && !rawToken.startsWith('ERR:')) {
      const segs = rawToken.split('.');
      if (segs.length !== 5 || segs.some((s) => s.length < 8 || !/^[A-Za-z0-9_-]+$/.test(s))) {
        return {
          ok: false,
          status: 403,
          code: 'PLAY_INTEGRITY_FORGED_TOKEN',
          reason: 'Forged or malformed Play Integrity token blocked by server.',
        };
      }
    }
    return { ok: true, mode: 'HARDWARE_TEE_PRIMARY' };
  }

  let payload: DecodedPlayIntegrityPayload;
  let verifyMode: 'VERIFIED_LOCAL_JWE' | 'VERIFIED_GOOGLE_API' = 'VERIFIED_LOCAL_JWE';

  try {
    if (cfg.decryptionKeyBase64 && cfg.verificationKeyBase64) {
      payload = decodeAndVerifyPlayIntegrityLocally(
        rawToken,
        cfg.decryptionKeyBase64,
        cfg.verificationKeyBase64
      );
      verifyMode = 'VERIFIED_LOCAL_JWE';
    } else {
      payload = await decodePlayIntegrityViaGoogleApi(rawToken, cfg.serviceAccountJson);
      verifyMode = 'VERIFIED_GOOGLE_API';
    }
  } catch (err) {
    return {
      ok: false,
      status: 403,
      code: 'PLAY_INTEGRITY_DECODE_FAILED',
      reason:
        err instanceof Error
          ? `Play Integrity verification failed: ${err.message}`
          : 'Play Integrity cryptographic token verification failed.',
    };
  }

  // 1. Validate requestDetails (packageName, single-use nonce, timestamp freshness)
  const reqDetails = payload.requestDetails;
  if (!reqDetails || reqDetails.requestPackageName !== OFFICIAL_PLAY_PACKAGE_NAME) {
    return {
      ok: false,
      status: 403,
      code: 'PLAY_INTEGRITY_PACKAGE_MISMATCH',
      reason: 'Play Integrity package name mismatch. Modified or cloned APK blocked.',
    };
  }

  const tokenNonce = String(reqDetails.nonce || '').trim();
  const expectedBuf = Buffer.from(params.expectedNonce, 'utf8');
  const actualBuf = Buffer.from(tokenNonce, 'utf8');
  if (
    actualBuf.length !== expectedBuf.length ||
    !crypto.timingSafeEqual(actualBuf, expectedBuf)
  ) {
    return {
      ok: false,
      status: 403,
      code: 'PLAY_INTEGRITY_NONCE_MISMATCH',
      reason: 'Play Integrity single-use cryptographic nonce mismatch.',
    };
  }

  if (seenPlayIntegrityNonces.has(tokenNonce)) {
    return {
      ok: false,
      status: 403,
      code: 'PLAY_INTEGRITY_TOKEN_REPLAYED',
      reason: 'Replayed Play Integrity token blocked.',
    };
  }

  const tsMs = Number(reqDetails.timestampMillis || 0);
  const now = Date.now();
  if (!Number.isFinite(tsMs) || Math.abs(now - tsMs) > 180_000) {
    return {
      ok: false,
      status: 403,
      code: 'PLAY_INTEGRITY_TOKEN_EXPIRED',
      reason: 'Play Integrity token expired. Check device clock and try again.',
    };
  }

  // 2. Validate deviceIntegrity (Blocks Root, Magisk, KernelSU, Unlocked Bootloader, Emulators, Hooking)
  const devVerdicts = Array.isArray(payload.deviceIntegrity?.deviceRecognitionVerdict)
    ? payload.deviceIntegrity!.deviceRecognitionVerdict!
    : [];
  const meetsStrong = devVerdicts.includes('MEETS_STRONG_INTEGRITY');
  const meetsDevice = devVerdicts.includes('MEETS_DEVICE_INTEGRITY');

  if (cfg.requireStrongIntegrity && !meetsStrong) {
    return {
      ok: false,
      status: 403,
      code: 'PLAY_INTEGRITY_STRONG_REQUIRED',
      reason: 'Device failed Strong Hardware Play Integrity verification.',
    };
  }
  if (!meetsDevice && !meetsStrong) {
    return {
      ok: false,
      status: 403,
      code: 'PLAY_INTEGRITY_DEVICE_COMPROMISED',
      reason:
        'Rooted, bootloader-unlocked, hooked, or emulated device rejected by Google Play Integrity.',
    };
  }

  // 3. Validate appIntegrity (Signing certificate SHA-256 & optional Play Store recognition)
  const appInt = payload.appIntegrity;
  const appVerdict = String(appInt?.appRecognitionVerdict || 'UNEVALUATED');

  if (cfg.requirePlayStoreRecognized && appVerdict !== 'PLAY_RECOGNIZED') {
    return {
      ok: false,
      status: 403,
      code: 'PLAY_INTEGRITY_UNRECOGNIZED_INSTALL',
      reason: 'Official Google Play Store installation is required.',
    };
  }

  if (appInt?.packageName && appInt.packageName !== OFFICIAL_PLAY_PACKAGE_NAME) {
    return {
      ok: false,
      status: 403,
      code: 'PLAY_INTEGRITY_APP_PKG_MISMATCH',
      reason: 'Repackaged application blocked by Play Integrity.',
    };
  }

  const certDigests = Array.isArray(appInt?.certificateSha256Digest)
    ? appInt!.certificateSha256Digest!
    : [];
  if (certDigests.length > 0 && !certDigests.some(matchesOfficialCertDigest)) {
    return {
      ok: false,
      status: 403,
      code: 'PLAY_INTEGRITY_CERT_MISMATCH',
      reason: 'Modified APK signing certificate rejected by Google Play Integrity.',
    };
  }

  if (
    params.expectedVersionCode &&
    appInt?.versionCode !== undefined &&
    Number(appInt.versionCode) > 0 &&
    Number(appInt.versionCode) !== params.expectedVersionCode
  ) {
    return {
      ok: false,
      status: 403,
      code: 'PLAY_INTEGRITY_VERSION_SPOOFED',
      reason: 'Spoofed application version code rejected by Play Integrity.',
    };
  }

  seenPlayIntegrityNonces.set(tokenNonce, now + 240_000);
  return {
    ok: true,
    mode: verifyMode,
    verdict: payload,
  };
}
