import crypto from 'crypto';
import { env, isCdnEdgeConfigured } from '../config/env';

/**
 * Learnix HLS/CMAF CDN Strategy & Signed Edge Token Generator
 *
 * - Enforces Custom Domain delivery (blocks r2.dev where Cloudflare CDN caching is disabled).
 * - Assigns exact MIME types and layered Cache-Control headers for immutable vs mutable assets.
 * - Signs path prefixes (/s/<exp>/<sig>/<objectKey>) verified at the Cloudflare Edge Worker
 *   BEFORE cache lookup, while normalizing the Edge Cache Key across all authorized viewers.
 */

const IMMUTABLE_EXT_RE = /\.(ts|m4s|mp4|m4a|aac|cmfv|cmfa)$/i;
const VERSIONED_PATH_RE = /^\/?(?:hls|vod|courses)\/v[0-9a-zA-Z_-]+\//;

export function resolveMediaContentType(objectKey: string, fallback?: string): string {
  const lower = objectKey.toLowerCase();
  if (lower.endsWith('.m3u8')) return 'application/vnd.apple.mpegurl; charset=utf-8';
  if (lower.endsWith('.ts')) return 'video/mp2t';
  if (lower.endsWith('.m4s') || lower.endsWith('.cmfv') || lower.endsWith('.cmfa')) {
    return 'video/iso.segment';
  }
  if (lower.endsWith('.mp4')) return 'video/mp4';
  if (lower.endsWith('.m4a')) return 'audio/mp4';
  if (lower.endsWith('.aac')) return 'audio/aac';
  if (lower.endsWith('.vtt')) return 'text/vtt; charset=utf-8';
  if (lower.endsWith('.key')) return 'application/octet-stream';
  if (lower.endsWith('.webp')) return 'image/webp';
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
  if (lower.endsWith('.png')) return 'image/png';
  return fallback || 'application/octet-stream';
}

export function resolveMediaCacheControl(objectKey: string): string {
  const lower = objectKey.toLowerCase();

  // AES encryption keys must NEVER be cached publicly
  if (lower.endsWith('.key')) {
    return 'private, no-store, no-cache, max-age=0';
  }

  // Immutable VOD segments (.ts, .m4s, init.mp4, .aac)
  if (IMMUTABLE_EXT_RE.test(lower)) {
    return 'public, max-age=31536000, immutable';
  }

  // Versioned VOD playlists (immutable URL per content version — never mutate in place)
  if (lower.endsWith('.m3u8') && VERSIONED_PATH_RE.test(objectKey)) {
    return 'public, max-age=31536000, immutable';
  }

  // Mutable unversioned playlists: short TTL for browser + edge
  if (lower.endsWith('.m3u8')) {
    return 'public, max-age=60, s-maxage=300, stale-while-revalidate=60';
  }

  // Subtitles
  if (lower.endsWith('.vtt')) {
    return 'public, max-age=86400, s-maxage=604800';
  }

  // Thumbnails & static course resources
  return 'public, max-age=86400, s-maxage=604800';
}

/**
 * Computes the authorized prefix scope matching cdn-worker/src/index.ts.
 * Example: hls/v1734860000/lesson_1/master.m3u8 -> hls/v1734860000/lesson_1/
 */
export function extractAuthorizedPrefix(objectKey: string): string {
  const normalized = objectKey.replace(/^\/+/, '');
  const parts = normalized.split('/');
  if ((parts[0] === 'hls' || parts[0] === 'vod') && parts.length >= 3) {
    return `${parts[0]}/${parts[1]}/${parts[2]}/`;
  }
  return normalized;
}

/**
 * Generates a signed Cloudflare Custom Domain URL for an R2 HLS/CMAF/MP4 asset.
 *
 * Format: https://<CDN_STREAM_DOMAIN>/s/<exp>/<sig>/<objectKey>
 *
 * - Expiration is bucketed to 5-minute intervals so browser cache reuse within a session
 *   is maximized while still enforcing strict time-bounded access.
 * - The Edge Worker validates <exp> and <sig> BEFORE looking up caches.default, then
 *   strips /s/<exp>/<sig> to normalize the Cache Key across all authorized viewers.
 */
export function buildSignedCdnStreamUrl(
  objectKey: string,
  ttlSeconds = env.cdn.tokenTtlSeconds
): { url: string; expiresAt: number; scopePrefix: string } | null {
  if (!isCdnEdgeConfigured) return null;

  const domain = env.cdn.streamDomain;
  if (domain.toLowerCase().endsWith('.r2.dev')) {
    throw new Error('r2.dev is forbidden for production CDN streaming. Use a Custom Domain.');
  }

  const normalizedKey = objectKey.replace(/^\/+/, '');
  const scopePrefix = extractAuthorizedPrefix(normalizedKey);

  // Align expiry to 5-minute buckets (minimum 300s) for cleaner browser cache reuse
  const safeTtl = Math.max(300, Math.min(ttlSeconds, 14400));
  const rawExp = Math.floor(Date.now() / 1000) + safeTtl;
  const bucketedExp = Math.ceil(rawExp / 300) * 300;

  const sig = crypto
    .createHmac('sha256', env.cdn.signingSecret)
    .update(`${bucketedExp}:${scopePrefix}`)
    .digest('base64url');

  const encodedPath = normalizedKey
    .split('/')
    .map((seg) => encodeURIComponent(seg))
    .join('/');

  return {
    url: `https://${domain}/s/${bucketedExp}/${sig}/${encodedPath}`,
    expiresAt: bucketedExp * 1000,
    scopePrefix,
  };
}
