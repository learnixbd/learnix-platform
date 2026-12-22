import crypto from 'crypto';
import jwt from 'jsonwebtoken';
import { env } from '../config/env';

export interface AccessTokenPayload {
  sub: string;
  email: string;
  role: string;
  sessionId: string;
  deviceKeyHash: string;
  platform: 'WEB' | 'APK';
  sessionVersion: number;
  iat?: number;
  exp?: number;
}

export interface StreamTokenPayload {
  sub: string;
  lessonId: string;
  deviceId: string;
  isDemo: boolean;
  exp: number;
}

// Pre-derived 256-bit AES-GCM master key (computed once at startup via HKDF-SHA256 — zero runtime overhead)
const SESSION_AES_KEY: Buffer = Buffer.from(
  crypto.hkdfSync(
    'sha256',
    Buffer.from(env.sessionEncryptionSecret, 'utf8'),
    Buffer.from('learnix-e2e-session-salt-v2', 'utf8'),
    Buffer.from('learnix-aes256gcm-token-v2', 'utf8'),
    32
  )
);

const TOKEN_AAD = Buffer.from('learnix-e2e-access-v2', 'utf8');

function parseDurationToSeconds(spec: string): number {
  const m = String(spec).trim().match(/^(\d+)([smhd]?)$/i);
  if (!m) return 900;
  const val = Number(m[1]);
  switch (m[2].toLowerCase()) {
    case 's':
      return val;
    case 'h':
      return val * 3600;
    case 'd':
      return val * 86400;
    case 'm':
    default:
      return val * 60;
  }
}

export function sha256(value: string): string {
  return crypto.createHash('sha256').update(value).digest('hex');
}

export function sha256Buffer(buf: Buffer): string {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

export function generateOpaqueToken(bytes = 32): string {
  return crypto.randomBytes(bytes).toString('base64url');
}

/**
 * Server-side End-to-End Encrypted Access Token (AES-256-GCM authenticated encryption).
 * Format: lx2.<iv_b64u>.<tag_b64u>.<ciphertext_b64u>
 * - Zero plaintext claims exposed to client or network observers.
 * - Authenticated with AAD so any bit flip or tampering fails instantly.
 * - Strict server-enforced exp timestamp.
 */
export function signAccessToken(payload: Omit<AccessTokenPayload, 'iat' | 'exp'>): string {
  const nowSec = Math.floor(Date.now() / 1000);
  const ttlSec = parseDurationToSeconds(env.jwtAccessExpiresIn);
  const fullPayload: AccessTokenPayload = {
    ...payload,
    iat: nowSec,
    exp: nowSec + ttlSec,
  };

  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', SESSION_AES_KEY, iv);
  cipher.setAAD(TOKEN_AAD);
  const plaintext = Buffer.from(JSON.stringify(fullPayload), 'utf8');
  const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const tag = cipher.getAuthTag();

  return `lx2.${iv.toString('base64url')}.${tag.toString('base64url')}.${ciphertext.toString('base64url')}`;
}

export function verifyAccessToken(token: string): AccessTokenPayload {
  if (!token || !token.startsWith('lx2.')) {
    throw new Error('Invalid encrypted session token format');
  }

  const parts = token.split('.');
  if (parts.length !== 4) {
    throw new Error('Malformed encrypted session token');
  }

  const iv = Buffer.from(parts[1], 'base64url');
  const tag = Buffer.from(parts[2], 'base64url');
  const ciphertext = Buffer.from(parts[3], 'base64url');

  if (iv.length !== 12 || tag.length !== 16 || ciphertext.length === 0) {
    throw new Error('Invalid encrypted session token envelope');
  }

  const decipher = crypto.createDecipheriv('aes-256-gcm', SESSION_AES_KEY, iv);
  decipher.setAAD(TOKEN_AAD);
  decipher.setAuthTag(tag);

  const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8');
  const payload = JSON.parse(decrypted) as AccessTokenPayload;

  const nowSec = Math.floor(Date.now() / 1000);
  if (!payload.exp || payload.exp <= nowSec) {
    throw new Error('Encrypted session token expired');
  }
  if (!payload.sub || !payload.sessionId || !payload.deviceKeyHash) {
    throw new Error('Incomplete encrypted session claims');
  }

  return payload;
}

export function signStreamToken(
  userId: string,
  lessonId: string,
  deviceId: string,
  isDemo: boolean,
  ttlSeconds = env.signedUrlTtlSeconds
): string {
  const payload: Omit<StreamTokenPayload, 'exp'> = {
    sub: userId,
    lessonId,
    deviceId,
    isDemo,
  };
  return jwt.sign(payload, env.videoSigningSecret, { expiresIn: ttlSeconds });
}

export function verifyStreamToken(token: string): StreamTokenPayload {
  return jwt.verify(token, env.videoSigningSecret) as StreamTokenPayload;
}

/**
 * Derives a device-bound AES-256 content encryption key for offline encrypted storage.
 * Uses HKDF-SHA256 over the server offline license secret + userId + lessonId + deviceId.
 */
export function deriveOfflineContentKey(userId: string, lessonId: string, deviceId: string): string {
  const ikm = Buffer.from(env.offlineLicenseSecret, 'hex');
  const salt = Buffer.from(`${userId}:${lessonId}`, 'utf8');
  const info = Buffer.from(`learnix-offline-v1:${deviceId}`, 'utf8');
  const key = crypto.hkdfSync('sha256', ikm, salt, info, 32);
  return Buffer.from(key).toString('base64');
}

/**
 * Wraps the content key with AES-256-GCM using server master secret so raw key is never stored plaintext in DB.
 */
export function encryptSecretField(plaintext: string): string {
  const key = crypto.createHash('sha256').update(env.offlineLicenseSecret).digest();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const enc = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return Buffer.concat([iv, tag, enc]).toString('base64');
}

export function decryptSecretField(encoded: string): string {
  const raw = Buffer.from(encoded, 'base64');
  const iv = raw.subarray(0, 12);
  const tag = raw.subarray(12, 28);
  const ciphertext = raw.subarray(28);
  const key = crypto.createHash('sha256').update(env.offlineLicenseSecret).digest();
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8');
}
