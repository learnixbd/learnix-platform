import crypto from 'crypto';
import { Request, Response } from 'express';

/**
 * Learnix High-Speed Edge & Origin Cache Engine
 *
 * Combines:
 * 1. Versioned in-memory hot JSON catalog cache (0ms hit, instant purge on any Admin write).
 * 2. Strong SHA-1 ETag negotiation (`If-None-Match` -> `304 Not Modified` with 0 body transfer).
 * 3. Layered Cloudflare / Anycast CDN headers (`Cache-Control`, `CDN-Cache-Control`,
 *    `Cloudflare-CDN-Cache-Control`, `stale-while-revalidate`) for public reads, while
 *    keeping authenticated user responses strictly `private` at shared CDNs.
 * 4. Bounded 48 MB LRU RAM Buffer Cache for small public media (Creator logos, Teacher photos,
 *    and Course thumbnails <= 2 MB) so image loads complete in <1ms without R2 GET latency.
 */

interface JsonCacheEntry<T = unknown> {
  revision: number;
  data: T;
  expiresAt: number;
}

interface MediaCacheEntry {
  buffer: Buffer;
  contentType: string;
  etag: string;
  byteLength: number;
  cachedAt: number;
}

const MAX_MEDIA_ITEM_BYTES = 2 * 1024 * 1024; // 2 MB per thumbnail/banner/avatar in RAM (larger assets stream via Cloudflare CDN edge)
const MAX_MEDIA_TOTAL_BYTES = 24 * 1024 * 1024; // 24 MB bounded LRU RAM budget to prevent 512 MiB container OOM

let catalogRevision = 1;
let lastInvalidatedAt = Date.now();
let jsonCacheHits = 0;
let jsonCacheMisses = 0;
let mediaCacheHits = 0;
let mediaCacheMisses = 0;

const jsonCache = new Map<string, JsonCacheEntry>();
const mediaCache = new Map<string, MediaCacheEntry>();
let mediaCacheBytes = 0;

export function getEdgeCacheRevision(): number {
  return catalogRevision;
}

export function getEdgeCacheStats() {
  return {
    revision: catalogRevision,
    lastInvalidatedAt,
    jsonEntries: jsonCache.size,
    jsonHits: jsonCacheHits,
    jsonMisses: jsonCacheMisses,
    mediaEntries: mediaCache.size,
    mediaBytes: mediaCacheBytes,
    mediaHits: mediaCacheHits,
    mediaMisses: mediaCacheMisses,
  };
}

/**
 * Purges all hot JSON catalog caches immediately upon any Admin create/update/delete.
 */
export function invalidateCatalogEdgeCache(): number {
  catalogRevision += 1;
  lastInvalidatedAt = Date.now();
  jsonCache.clear();
  return catalogRevision;
}

/**
 * Reads or computes a hot server-side cached value tied to the current catalogRevision.
 */
export async function getOrComputeCatalogCache<T>(
  cacheKey: string,
  ttlMs: number,
  compute: () => Promise<T>
): Promise<{ data: T; hit: boolean; revision: number }> {
  const now = Date.now();
  const existing = jsonCache.get(cacheKey);
  if (existing && existing.revision === catalogRevision && existing.expiresAt > now) {
    jsonCacheHits += 1;
    return { data: existing.data as T, hit: true, revision: catalogRevision };
  }

  jsonCacheMisses += 1;
  const startRevision = catalogRevision;
  const data = await compute();

  // Only store if no concurrent admin mutation invalidated the revision mid-flight
  if (catalogRevision === startRevision) {
    if (jsonCache.size > 250) {
      const oldestKey = jsonCache.keys().next().value;
      if (oldestKey) jsonCache.delete(oldestKey);
    }
    jsonCache.set(cacheKey, {
      revision: startRevision,
      data,
      expiresAt: now + ttlMs,
    });
  }

  return { data, hit: false, revision: catalogRevision };
}

export function computeFastEtag(body: string | Buffer): string {
  const hash = crypto.createHash('sha1').update(body).digest('base64url').slice(0, 22);
  return `"lx-${catalogRevision}-${hash}"`;
}

export function sendEdgeCachedJson(
  req: Request,
  res: Response,
  payload: unknown,
  opts: {
    isPublic: boolean;
    browserMaxAgeSec?: number;
    edgeMaxAgeSec?: number;
    swrSec?: number;
    cacheHit?: boolean;
  }
): Response {
  const body = JSON.stringify(payload);
  const etag = computeFastEtag(body);

  res.setHeader('ETag', etag);
  res.setHeader('X-Learnix-Edge-Rev', String(catalogRevision));
  res.setHeader('X-Learnix-Origin-Cache', opts.cacheHit ? 'HIT' : 'MISS');

  if (opts.isPublic) {
    const maxAge = opts.browserMaxAgeSec ?? 25;
    const sMaxAge = opts.edgeMaxAgeSec ?? 120;
    const swr = opts.swrSec ?? 600;
    res.setHeader(
      'Cache-Control',
      `public, max-age=${maxAge}, s-maxage=${sMaxAge}, stale-while-revalidate=${swr}`
    );
    res.setHeader(
      'CDN-Cache-Control',
      `public, max-age=${sMaxAge}, stale-while-revalidate=${swr}`
    );
    res.setHeader(
      'Cloudflare-CDN-Cache-Control',
      `public, max-age=${sMaxAge}, stale-while-revalidate=${swr}`
    );
    res.setHeader('Vary', 'Accept-Encoding, Authorization, Cookie');
  } else {
    res.setHeader('Cache-Control', 'private, max-age=0, must-revalidate');
    res.setHeader('CDN-Cache-Control', 'private, no-store');
    res.setHeader('Vary', 'Accept-Encoding, Authorization, Cookie');
  }

  const inm = req.headers['if-none-match'];
  if (inm && inm.split(',').map((s) => s.trim()).includes(etag)) {
    return res.status(304).end();
  }

  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  return res.status(200).send(body);
}

/**
 * Bounded LRU RAM Cache for Small Public Media (Creator Logos, Teacher Avatars, Thumbnails).
 */
export function getMediaFromEdgeCache(objectKey: string): MediaCacheEntry | null {
  const entry = mediaCache.get(objectKey);
  if (!entry) {
    mediaCacheMisses += 1;
    return null;
  }
  mediaCacheHits += 1;
  // Refresh LRU order
  mediaCache.delete(objectKey);
  mediaCache.set(objectKey, entry);
  return entry;
}

export function primeMediaEdgeCache(
  objectKey: string,
  buffer: Buffer,
  contentType: string
): MediaCacheEntry | null {
  if (!objectKey || !buffer || buffer.length === 0 || buffer.length > MAX_MEDIA_ITEM_BYTES) {
    return null;
  }

  const prev = mediaCache.get(objectKey);
  if (prev) {
    mediaCacheBytes -= prev.byteLength;
    mediaCache.delete(objectKey);
  }

  while (mediaCacheBytes + buffer.length > MAX_MEDIA_TOTAL_BYTES && mediaCache.size > 0) {
    const oldestKey = mediaCache.keys().next().value;
    if (!oldestKey) break;
    const oldest = mediaCache.get(oldestKey);
    if (oldest) mediaCacheBytes -= oldest.byteLength;
    mediaCache.delete(oldestKey);
  }

  const hash = crypto.createHash('sha1').update(buffer).digest('base64url').slice(0, 24);
  const entry: MediaCacheEntry = {
    buffer,
    contentType,
    etag: `"m-${hash}"`,
    byteLength: buffer.length,
    cachedAt: Date.now(),
  };

  mediaCache.set(objectKey, entry);
  mediaCacheBytes += buffer.length;
  return entry;
}

export function evictMediaFromEdgeCache(objectKey: string): void {
  const prev = mediaCache.get(objectKey);
  if (prev) {
    mediaCacheBytes -= prev.byteLength;
    mediaCache.delete(objectKey);
  }
}
