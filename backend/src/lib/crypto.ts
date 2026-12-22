import crypto from 'crypto';
import jwt, { SignOptions } from 'jsonwebtoken';
import { env } from '../config/env';

export interface AccessTokenPayload {
  sub: string;
  email: string;
  role: string;
  sessionId: string;
}

export interface StreamTokenPayload {
  sub: string;
  lessonId: string;
  deviceId: string;
  isDemo: boolean;
  exp: number;
}

export function sha256(value: string): string {
  return crypto.createHash('sha256').update(value).digest('hex');
}

export function generateOpaqueToken(bytes = 32): string {
  return crypto.randomBytes(bytes).toString('base64url');
}

export function signAccessToken(payload: AccessTokenPayload): string {
  const options: SignOptions = { expiresIn: env.jwtAccessExpiresIn as SignOptions['expiresIn'] };
  return jwt.sign(payload, env.jwtAccessSecret, options);
}

export function verifyAccessToken(token: string): AccessTokenPayload {
  return jwt.verify(token, env.jwtAccessSecret) as AccessTokenPayload;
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
