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
  const lower = objectKey.toLowerCase().split('?')[0];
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
  if (lower.endsWith('.avif')) return 'image/avif';
  if (lower.endsWith('.webp')) return 'image/webp';
  if (
    lower.endsWith('.jpg') ||
    lower.endsWith('.jpeg') ||
    lower.endsWith('.jfif') ||
    lower.endsWith('.pjpeg') ||
    lower.endsWith('.pjp')
  ) {
    return 'image/jpeg';
  }
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.gif')) return 'image/gif';
  if (lower.endsWith('.svg')) return 'image/svg+xml';
  if (lower.endsWith('.bmp')) return 'image/bmp';
  if (lower.endsWith('.ico')) return 'image/x-icon';
  return fallback || 'application/octet-stream';
}

/**
 * Sniffs magic bytes of an image buffer so mislabeled R2 `application/octet-stream` objects
 * or `.jfif`/`.avif` uploads ALWAYS serve with an exact `image/*` Content-Type under `nosniff`.
 */
export function sniffImageMimeFromBuffer(buf: Buffer, fallbackMime?: string): string {
  if (buf && buf.length >= 12) {
    // JPEG: FF D8 FF
    if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
      return 'image/jpeg';
    }
    // PNG: 89 50 4E 47 0D 0A 1A 0A
    if (
      buf[0] === 0x89 &&
      buf[1] === 0x50 &&
      buf[2] === 0x4e &&
      buf[3] === 0x47
    ) {
      return 'image/png';
    }
    // GIF: GIF87a / GIF89a
    if (buf[0] === 0x47 && buf[1] === 0x49 && buf[2] === 0x46 && buf[3] === 0x38) {
      return 'image/gif';
    }
    // WebP: RIFF....WEBP
    if (
      buf[0] === 0x52 &&
      buf[1] === 0x49 &&
      buf[2] === 0x46 &&
      buf[3] === 0x46 &&
      buf[8] === 0x57 &&
      buf[9] === 0x45 &&
      buf[10] === 0x42 &&
      buf[11] === 0x50
    ) {
      return 'image/webp';
    }
    // AVIF / HEIF ISO BMFF: ....ftypavif / ....ftypavis
    if (
      buf[4] === 0x66 &&
      buf[5] === 0x74 &&
      buf[6] === 0x79 &&
      buf[7] === 0x70
    ) {
      const brand = buf.subarray(8, 12).toString('ascii').toLowerCase();
      if (brand === 'avif' || brand === 'avis') {
        return 'image/avif';
      }
    }
  }
  if (fallbackMime && fallbackMime !== 'application/octet-stream') {
    return fallbackMime;
  }
  return 'image/jpeg';
}

/**
 * Rewrites `/api/courses/media?key=...` into an extension-bearing static path
 * (`/api/courses/media/<asset>.<ext>?key=...`) so Cloudflare's global edge POPs
 * (e.g. Dhaka DAC) automatically cache thumbnails & hero banners (`cf-cache-status: HIT`).
 */
export function toEdgeCachedMediaUrl(rawUrl?: string | null): string {
  if (!rawUrl) return '';
  const trimmed = rawUrl.trim();
  if (!trimmed.startsWith('/api/courses/media?')) return trimmed;
  const qIdx = trimmed.indexOf('?');
  const query = trimmed.slice(qIdx + 1);
  const params = new URLSearchParams(query);
  const key = params.get('key');
  if (!key) return trimmed;

  const cleanKey = key.replace(/^r2p\d+::/, '');
  const baseName = cleanKey.split('/').pop() || 'media.jpg';
  const dotIdx = baseName.lastIndexOf('.');
  let ext = dotIdx > 0 ? baseName.slice(dotIdx + 1).toLowerCase() : 'jpg';
  if (ext === 'jfif' || ext === 'pjpeg' || ext === 'pjp' || ext === 'jpeg') {
    ext = 'jpg';
  } else if (!/^(jpg|png|webp|avif|gif|svg|ico|bmp)$/.test(ext)) {
    ext = 'jpg';
  }
  const stem = (dotIdx > 0 ? baseName.slice(0, dotIdx) : baseName)
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .slice(0, 48) || 'asset';
  return `/api/courses/media/${stem}.${ext}?${query}`;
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
