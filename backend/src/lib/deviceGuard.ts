import crypto from 'crypto';
import { Request } from 'express';
import { env } from '../config/env';
import { sha256Buffer } from './crypto';
import { isNativeAndroidClient } from './bsaSecurity';

/**
 * Learnix Zero-Trust Cryptographic Single-Device Binding & DPoP Engine
 *
 * Guarantees:
 * 1. One Account = One Cryptographic Device at a time (either APK or Web, NEVER both).
 * 2. Zero client-side secrets: Client generates a non-extractable ECDSA P-256 keypair in
 *    WebCrypto IndexedDB (Web) or Android Keystore (APK). Server ONLY receives the SPKI public key.
 * 3. Spoof-proof device identity: Device identity is derived server-side as SHA-256(SPKI_DER).
 *    Spoofing X-Device-Id, User-Agent, or clearing localStorage cannot bypass single-device lock.
 * 4. Per-request DPoP proof (ECDSA-SHA256 over METHOD:PATH:TS:NONCE:KEYHASH) with 60s clock window
 *    and single-use nonce replay cache prevents stolen-cookie / cloned-session usage on another device.
 * 5. Sub-millisecond verification via pre-parsed KeyObject LRU session cache (0 DB hits on warm path).
 */

export type DevicePlatform = 'WEB' | 'APK';

export interface DeviceBindingProofInput {
  challengeId: string;
  publicKeySpkiB64: string;
  signatureB64: string;
  platform?: DevicePlatform;
}

export interface VerifiedDeviceIdentity {
  deviceKeyHash: string;
  publicKeySpkiB64: string;
  platform: DevicePlatform;
  challengeId: string;
  challenge: string;
}

interface LoginChallenge {
  challengeId: string;
  challenge: string;
  expiresAt: number;
  used: boolean;
}

export interface CachedSessionRecord {
  sessionId: string;
  userId: string;
  role: string;
  sessionVersion: number;
  deviceKeyHash: string;
  platform: DevicePlatform;
  publicKeyObj: crypto.KeyObject;
  expiresAtMs: number;
  boundExpiresAtMs: number;
  cachedUntilMs: number;
}

const loginChallenges = new Map<string, LoginChallenge>();
const seenDpopNonces = new Map<string, number>(); // `${sessionId}:${nonce}` -> expiresAtMs
const sessionCache = new Map<string, CachedSessionRecord>(); // sessionId -> CachedSessionRecord

const SESSION_CACHE_TTL_MS = 10_000;
const MAX_NONCE_CACHE = 50_000;
const MAX_SESSION_CACHE = 10_000;

// Periodic cleanup of expired challenges, nonces, and cached sessions
setInterval(() => {
  const now = Date.now();
  for (const [id, ch] of loginChallenges.entries()) {
    if (ch.used || ch.expiresAt < now) loginChallenges.delete(id);
  }
  for (const [k, exp] of seenDpopNonces.entries()) {
    if (exp < now) seenDpopNonces.delete(k);
  }
  for (const [sid, entry] of sessionCache.entries()) {
    if (entry.cachedUntilMs < now || entry.expiresAtMs < now) sessionCache.delete(sid);
  }
}, 20_000).unref();

/**
 * Issues a short-lived (60s), single-use cryptographic challenge for device binding during login/register.
 */
export function issueDeviceBindingChallenge(): {
  challengeId: string;
  challenge: string;
  expiresInSeconds: number;
  serverTimeMs: number;
} {
  const challengeId = crypto.randomBytes(16).toString('base64url');
  const challenge = crypto.randomBytes(32).toString('base64url');
  const now = Date.now();
  const expiresInSeconds = 60;

  loginChallenges.set(challengeId, {
    challengeId,
    challenge,
    expiresAt: now + expiresInSeconds * 1000,
    used: false,
  });

  return {
    challengeId,
    challenge,
    expiresInSeconds,
    serverTimeMs: now,
  };
}

/**
 * Parses and validates an ECDSA P-256 SPKI public key (Base64 DER) and returns both KeyObject and SHA-256 fingerprint.
 */
export function parseEcP256PublicKey(publicKeySpkiB64: string): {
  keyObj: crypto.KeyObject;
  keyHash: string;
} {
  const der = Buffer.from(publicKeySpkiB64, 'base64');
  if (der.length < 48 || der.length > 256) {
    throw new Error('Invalid device public key length');
  }
  const keyObj = crypto.createPublicKey({ key: der, format: 'der', type: 'spki' });
  if (keyObj.asymmetricKeyType !== 'ec') {
    throw new Error('Device key must be an ECDSA P-256 key');
  }
  const details = keyObj.asymmetricKeyDetails;
  if (details?.namedCurve !== 'prime256v1' && details?.namedCurve !== 'P-256') {
    throw new Error('Device key curve must be P-256 (prime256v1)');
  }
  const keyHash = sha256Buffer(der);
  return { keyObj, keyHash };
}

/**
 * Verifies an ECDSA-SHA256 signature accepting both IEEE-P1363 (WebCrypto 64-byte raw r||s)
 * and ASN.1 DER (Android Keystore / OpenSSL) encodings.
 */
export function verifyEcdsaSha256(
  message: Buffer,
  publicKey: crypto.KeyObject,
  signatureB64: string
): boolean {
  const sig = Buffer.from(signatureB64, 'base64');
  if (sig.length < 32 || sig.length > 128) return false;

  // WebCrypto ECDSA P-256 produces 64-byte IEEE-P1363 raw (r || s) signatures
  if (sig.length === 64) {
    try {
      return crypto.verify('sha256', message, { key: publicKey, dsaEncoding: 'ieee-p1363' }, sig);
    } catch {
      return false;
    }
  }

  // Android Keystore / Java Signature produces ASN.1 DER signatures
  try {
    return crypto.verify('sha256', message, { key: publicKey, dsaEncoding: 'der' }, sig);
  } catch {
    return false;
  }
}

/**
 * Verifies the login/register challenge-response proof signed by the device's non-extractable private key.
 * Platform is determined server-side from client context (APK vs WEB).
 */
export function verifyDeviceBindingProof(
  req: Request,
  proof: DeviceBindingProofInput
): { ok: true; identity: VerifiedDeviceIdentity } | { ok: false; reason: string } {
  const entry = loginChallenges.get(proof.challengeId);
  if (!entry || entry.used || entry.expiresAt < Date.now()) {
    return { ok: false, reason: 'Device cryptographic challenge expired or already used. Please retry.' };
  }

  // Consume challenge immediately (single-use)
  entry.used = true;
  loginChallenges.delete(proof.challengeId);

  let parsed: { keyObj: crypto.KeyObject; keyHash: string };
  try {
    parsed = parseEcP256PublicKey(proof.publicKeySpkiB64);
  } catch (err) {
    return { ok: false, reason: err instanceof Error ? err.message : 'Invalid device public key' };
  }

  const platform: DevicePlatform = isNativeAndroidClient(req) ? 'APK' : 'WEB';
  const expectedMessage = Buffer.from(
    `learnix-bind-v2:${entry.challengeId}:${entry.challenge}:${platform}`,
    'utf8'
  );

  const valid = verifyEcdsaSha256(expectedMessage, parsed.keyObj, proof.signatureB64);
  if (!valid) {
    return {
      ok: false,
      reason: 'Cryptographic device signature verification failed. Spoofed or tampered request blocked.',
    };
  }

  return {
    ok: true,
    identity: {
      deviceKeyHash: parsed.keyHash,
      publicKeySpkiB64: proof.publicKeySpkiB64,
      platform,
      challengeId: entry.challengeId,
      challenge: entry.challenge,
    },
  };
}

/**
 * Verifies per-request DPoP proof headers signed by the bound device's non-extractable private key.
 * Headers:
 *   X-Learnix-Ts: Unix ms timestamp (within +/- dpopMaxSkewMs)
 *   X-Learnix-Nonce: Random single-use nonce (min 16 chars)
 *   X-Learnix-DPoP: Base64 ECDSA-SHA256 signature over:
 *     `lx-dpop-v2:${METHOD}:${CANONICAL_PATH}:${TS}:${NONCE}:${deviceKeyHash}`
 */
export function verifyRequestDpopProof(
  req: Request,
  sessionId: string,
  deviceKeyHash: string,
  publicKeyObj: crypto.KeyObject
): { ok: true } | { ok: false; reason: string } {
  const tsStr = String(req.headers['x-learnix-ts'] || '').trim();
  const nonce = String(req.headers['x-learnix-nonce'] || '').trim();
  const dpopSig = String(req.headers['x-learnix-dpop'] || '').trim();

  if (!tsStr || !nonce || !dpopSig) {
    return { ok: false, reason: 'Missing cryptographic device proof (DPoP) headers' };
  }

  if (nonce.length < 16 || nonce.length > 128) {
    return { ok: false, reason: 'Invalid DPoP nonce format' };
  }

  const ts = Number(tsStr);
  const now = Date.now();
  if (!Number.isFinite(ts) || Math.abs(now - ts) > env.dpopMaxSkewMs) {
    return { ok: false, reason: 'Cryptographic proof timestamp expired or clock skewed' };
  }

  const nonceKey = `${sessionId}:${nonce}`;
  if (seenDpopNonces.has(nonceKey)) {
    return { ok: false, reason: 'Replay attack blocked: duplicate DPoP nonce' };
  }

  const canonicalPath = req.originalUrl.split('?')[0];
  const payload = Buffer.from(
    `lx-dpop-v2:${req.method.toUpperCase()}:${canonicalPath}:${tsStr}:${nonce}:${deviceKeyHash}`,
    'utf8'
  );

  const valid = verifyEcdsaSha256(payload, publicKeyObj, dpopSig);
  if (!valid) {
    return {
      ok: false,
      reason: 'Cryptographic device signature mismatch. This session is locked to another device.',
    };
  }

  // Record nonce to prevent replay within clock skew window
  if (seenDpopNonces.size >= MAX_NONCE_CACHE) {
    const firstKey = seenDpopNonces.keys().next().value;
    if (firstKey) seenDpopNonces.delete(firstKey);
  }
  seenDpopNonces.set(nonceKey, now + env.dpopMaxSkewMs + 10_000);

  return { ok: true };
}

// ---------------------------------------------------------------------------
// High-Speed In-Memory Session Cache (Zero DB bottleneck on verified requests)
// ---------------------------------------------------------------------------

export function getCachedSession(sessionId: string): CachedSessionRecord | null {
  const entry = sessionCache.get(sessionId);
  if (!entry) return null;
  const now = Date.now();
  if (entry.cachedUntilMs < now || entry.expiresAtMs < now || entry.boundExpiresAtMs < now) {
    sessionCache.delete(sessionId);
    return null;
  }
  return entry;
}

export function setCachedSession(record: Omit<CachedSessionRecord, 'cachedUntilMs'>): void {
  if (sessionCache.size >= MAX_SESSION_CACHE) {
    const firstKey = sessionCache.keys().next().value;
    if (firstKey) sessionCache.delete(firstKey);
  }
  sessionCache.set(record.sessionId, {
    ...record,
    cachedUntilMs: Date.now() + SESSION_CACHE_TTL_MS,
  });
}

export function invalidateSessionCacheBySessionId(sessionId: string): void {
  sessionCache.delete(sessionId);
}

export function invalidateSessionCacheByUserId(userId: string): void {
  for (const [sid, entry] of sessionCache.entries()) {
    if (entry.userId === userId) {
      sessionCache.delete(sid);
    }
  }
}
