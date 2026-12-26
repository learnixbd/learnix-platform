/**
 * Learnix Production-Grade Video Streaming CDN Edge Worker
 *
 * Architecture:
 *   Viewer (Bangladesh / Global)
 *     -> Cloudflare Anycast Edge (Custom Domain, NEVER r2.dev)
 *     -> 1. Authenticate HMAC-SHA256 signed prefix token BEFORE cache lookup (0 R2 GETs on invalid/expired)
 *     -> 2. Normalize Cache Key by stripping /s/<exp>/<sig>, query strings, cookies & auth headers
 *     -> 3. Serve from Cloudflare Edge Cache (HIT -> 0 R2 Origin GETs; shared across ALL authorized viewers)
 *     -> 4. On MISS -> Fetch once from Private R2 Bucket (or Smart Tiered Cache), store immutable response
 *     -> 5. Full HTTP Range (206 Partial Content) support for HLS/CMAF byte-ranges and MP4 seeking
 */

export interface Env {
  LEARNIX_MEDIA: R2Bucket;
  CDN_SIGNING_SECRET: string;
  ALLOWED_ORIGINS?: string;
  ALLOW_NATIVE_CLIENTS?: string;
  IMMUTABLE_MAX_AGE?: string;
  MUTABLE_PLAYLIST_TTL?: string;
}

const IMMUTABLE_EXTENSIONS = new Set(['.ts', '.m4s', '.mp4', '.m4a', '.aac', '.cmfv', '.cmfa']);
const VERSIONED_PATH_RE = /^\/?(?:hls|vod|courses)\/v[0-9a-zA-Z_-]+\//;

const BLOCKED_BOT_UA_RE =
  /yt-dlp|youtube-dl|ffmpeg|ffprobe|aria2|internet download manager|\bidm\b|python-requests|scrapy|streamlink|n_m3u8dl|hlsdl|wget/i;

export function getMimeType(objectKey: string): string {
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
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
  if (lower.endsWith('.webp')) return 'image/webp';
  if (lower.endsWith('.png')) return 'image/png';
  return 'application/octet-stream';
}

export function isImmutableMediaKey(objectKey: string): boolean {
  const lower = objectKey.toLowerCase();
  const dotIdx = lower.lastIndexOf('.');
  const ext = dotIdx >= 0 ? lower.slice(dotIdx) : '';

  // Immutable media segments (.ts, .m4s, init.mp4, .aac)
  if (IMMUTABLE_EXTENSIONS.has(ext)) {
    return true;
  }

  // Versioned VOD playlists (/hls/v<version>/<assetId>/master.m3u8 or 720p/index.m3u8)
  if (ext === '.m3u8' && VERSIONED_PATH_RE.test(objectKey)) {
    return true;
  }

  return false;
}

export function getCacheControlForKey(objectKey: string, env: Env): string {
  const lower = objectKey.toLowerCase();
  const immutableMaxAge = Number(env.IMMUTABLE_MAX_AGE || '31536000');
  const mutablePlaylistTtl = Number(env.MUTABLE_PLAYLIST_TTL || '60');

  // AES encryption keys must NEVER be cached publicly on CDN
  if (lower.endsWith('.key')) {
    return 'private, no-store, no-cache, max-age=0';
  }

  if (isImmutableMediaKey(objectKey)) {
    return `public, max-age=${immutableMaxAge}, immutable`;
  }

  // Mutable playlists (unversioned .m3u8) get short edge + browser TTL
  if (lower.endsWith('.m3u8')) {
    return `public, max-age=${mutablePlaylistTtl}, s-maxage=${mutablePlaylistTtl * 5}, stale-while-revalidate=${mutablePlaylistTtl}`;
  }

  // Subtitles & thumbnails
  if (lower.endsWith('.vtt')) {
    return 'public, max-age=86400, s-maxage=604800';
  }

  return 'public, max-age=3600, s-maxage=86400';
}

/**
 * Computes Base64URL HMAC-SHA256 using Web Crypto API (zero-allocation edge native).
 */
async function hmacSha256Base64Url(secret: string, message: string): Promise<string> {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    'raw',
    enc.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sigBuf = await crypto.subtle.sign('HMAC', key, enc.encode(message));
  const bytes = new Uint8Array(sigBuf);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function timingSafeEqualStr(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

/**
 * Extracts the authorized prefix from an objectKey.
 * Example:
 *   hls/v1734860000/lesson_abc/720p/seg_00012.ts -> hls/v1734860000/lesson_abc/
 *   courses/course_1/videos/file.mp4            -> courses/course_1/videos/file.mp4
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
 * Parses signed CDN URL path:
 *   /s/<expUnixSec>/<base64urlSig>/<objectKey>
 *
 * Why path-prefix signing instead of per-segment query-string signing?
 * 1. HLS master.m3u8 and variant playlists use relative URIs (e.g. "720p/index.m3u8", "seg_00001.ts").
 *    When the master playlist is loaded from /s/<exp>/<sig>/hls/v1/abc/master.m3u8, EVERY relative
 *    sub-playlist and segment automatically inherits /s/<exp>/<sig>/hls/v1/abc/ with ZERO manifest rewriting!
 * 2. The Worker verifies <exp> + <sig> BEFORE cache lookup, then strips /s/<exp>/<sig> to build a
 *    canonical Cache Key so ALL authorized viewers share the exact same Cloudflare Edge Cache entry!
 */
export interface ParsedSignedPath {
  exp: number;
  sig: string;
  objectKey: string;
  scopePrefix: string;
}

export function parseSignedPath(pathname: string): ParsedSignedPath | null {
  const match = pathname.match(/^\/s\/(\d{9,12})\/([A-Za-z0-9_-]{32,64})\/(.+)$/);
  if (!match) return null;
  const exp = Number(match[1]);
  const sig = match[2];
  const rawKey = decodeURIComponent(match[3]).replace(/^\/+/, '');
  if (!rawKey || rawKey.includes('..') || rawKey.includes('\\')) return null;

  return {
    exp,
    sig,
    objectKey: rawKey,
    scopePrefix: extractAuthorizedPrefix(rawKey),
  };
}

function buildCorsHeaders(request: Request, env: Env): Record<string, string> {
  const origin = request.headers.get('Origin') || '';
  const allowedList = (env.ALLOWED_ORIGINS || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  const allowOrigin =
    origin && (allowedList.includes('*') || allowedList.includes(origin) || origin.endsWith('.onrender.com'))
      ? origin
      : allowedList[0] || '*';

  return {
    'Access-Control-Allow-Origin': allowOrigin,
    'Access-Control-Allow-Methods': 'GET, HEAD, OPTIONS',
    'Access-Control-Allow-Headers': 'Range, Accept, Origin, X-Learnix-Client',
    'Access-Control-Expose-Headers':
      'Content-Length, Content-Range, Accept-Ranges, ETag, X-Learnix-Cache, X-Learnix-R2-Origin, X-Learnix-Edge-Colo, Server-Timing',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin',
  };
}

function parseByteRange(rangeHeader: string, totalSize: number): { start: number; end: number } | null {
  const match = rangeHeader.match(/^bytes=(\d*)-(\d*)$/);
  if (!match) return null;

  const startStr = match[1];
  const endStr = match[2];

  if (!startStr && !endStr) return null;

  let start: number;
  let end: number;

  if (!startStr) {
    const suffixLen = Number(endStr);
    if (!Number.isFinite(suffixLen) || suffixLen <= 0) return null;
    start = Math.max(0, totalSize - suffixLen);
    end = totalSize - 1;
  } else {
    start = Number(startStr);
    end = endStr ? Number(endStr) : totalSize - 1;
  }

  if (!Number.isFinite(start) || !Number.isFinite(end) || start > end || start >= totalSize) {
    return null;
  }

  return { start, end: Math.min(end, totalSize - 1) };
}

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const t0 = Date.now();
    const url = new URL(request.url);
    const cors = buildCorsHeaders(request, env);
    const colo = String((request as Request & { cf?: { colo?: string } }).cf?.colo || 'EDGE');

    // Guardrail: reject r2.dev if misconfigured
    if (url.hostname.endsWith('.r2.dev')) {
      return new Response(
        JSON.stringify({ error: 'r2.dev is forbidden in production. Configure a Cloudflare Custom Domain.' }),
        { status: 400, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } }
      );
    }

    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: cors });
    }

    if (request.method !== 'GET' && request.method !== 'HEAD') {
      return new Response('Method Not Allowed', {
        status: 405,
        headers: { ...cors, 'Cache-Control': 'no-store' },
      });
    }

    // Health check endpoint (does NOT touch R2)
    if (url.pathname === '/health') {
      return new Response(
        JSON.stringify({
          ok: true,
          service: 'learnix-cdn-edge',
          colo,
          timestamp: new Date().toISOString(),
        }),
        {
          status: 200,
          headers: { ...cors, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
        }
      );
    }

    // Public immutable edge route strictly for Creator avatars, Teacher avatars & Course thumbnails
    if (url.pathname.startsWith('/public/')) {
      const pubKey = decodeURIComponent(url.pathname.slice('/public/'.length)).replace(/^\/+/, '');
      const lowerPub = pubKey.toLowerCase();
      const isAllowedPublicAsset =
        pubKey &&
        !pubKey.includes('..') &&
        !pubKey.includes('\\') &&
        !lowerPub.includes('/videos/') &&
        !lowerPub.startsWith('releases/') &&
        !lowerPub.startsWith('system/') &&
        !/\.(mp4|m3u8|ts|m4s|cmfv|cmfa|key|apk)$/i.test(lowerPub) &&
        (pubKey.startsWith('creators/') ||
          pubKey.startsWith('teachers/') ||
          (pubKey.startsWith('courses/') &&
            (pubKey.includes('/thumbnails/') || pubKey.includes('/covers/'))));

      if (!isAllowedPublicAsset) {
        return new Response(JSON.stringify({ error: 'Public asset path forbidden' }), {
          status: 403,
          headers: { ...cors, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
        });
      }

      const pubCacheKey = new Request(`https://${url.hostname}/__pubcache/${pubKey}`, {
        method: 'GET',
      });
      const cachedPub = await caches.default.match(pubCacheKey);
      if (cachedPub) {
        const h = new Headers(cachedPub.headers);
        Object.entries(cors).forEach(([k, v]) => h.set(k, v));
        h.set('X-Learnix-Cache', 'HIT');
        h.set('X-Learnix-Edge-Colo', colo);
        return new Response(request.method === 'HEAD' ? null : cachedPub.body, {
          status: 200,
          headers: h,
        });
      }

      const r2Obj = await env.LEARNIX_MEDIA.get(pubKey);
      if (!r2Obj) {
        return new Response('Not Found', {
          status: 404,
          headers: { ...cors, 'Cache-Control': 'no-store' },
        });
      }

      const pubHeaders = new Headers(cors);
      pubHeaders.set(
        'Content-Type',
        r2Obj.httpMetadata?.contentType || getMimeType(pubKey)
      );
      pubHeaders.set('Content-Length', String(r2Obj.size));
      pubHeaders.set('ETag', r2Obj.httpEtag);
      pubHeaders.set('Cache-Control', 'public, max-age=31536000, immutable');
      pubHeaders.set('X-Learnix-Cache', 'MISS');
      pubHeaders.set('X-Learnix-Edge-Colo', colo);

      const resp = new Response(r2Obj.body, { status: 200, headers: pubHeaders });
      ctx.waitUntil(caches.default.put(pubCacheKey, resp.clone()));
      return request.method === 'HEAD' ? new Response(null, { status: 200, headers: pubHeaders }) : resp;
    }

    // Basic anti-ripper UA filter on edge (before touching cache or R2)
    const ua = request.headers.get('User-Agent') || '';
    if (BLOCKED_BOT_UA_RE.test(ua)) {
      return new Response(JSON.stringify({ error: 'Automated media downloader blocked at edge' }), {
        status: 403,
        headers: {
          ...cors,
          'Content-Type': 'application/json',
          'Cache-Control': 'no-store',
          'X-Learnix-R2-Origin': '0',
          'X-Learnix-Edge-Colo': colo,
        },
      });
    }

    // -------------------------------------------------------------------------
    // STEP 1: Authenticate HMAC-SHA256 Signed Prefix BEFORE checking CDN Cache
    // -------------------------------------------------------------------------
    const parsed = parseSignedPath(url.pathname);
    if (!parsed) {
      return new Response(JSON.stringify({ error: 'Missing or malformed signed stream path' }), {
        status: 403,
        headers: {
          ...cors,
          'Content-Type': 'application/json',
          'Cache-Control': 'no-store',
          'X-Learnix-R2-Origin': '0',
          'X-Learnix-Edge-Colo': colo,
        },
      });
    }

    const nowSec = Math.floor(Date.now() / 1000);
    if (parsed.exp < nowSec) {
      return new Response(JSON.stringify({ error: 'Signed stream token expired' }), {
        status: 403,
        headers: {
          ...cors,
          'Content-Type': 'application/json',
          'Cache-Control': 'no-store',
          'X-Learnix-R2-Origin': '0',
          'X-Learnix-Edge-Colo': colo,
        },
      });
    }

    if (!env.CDN_SIGNING_SECRET) {
      return new Response(JSON.stringify({ error: 'CDN_SIGNING_SECRET not configured on edge worker' }), {
        status: 500,
        headers: { ...cors, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
      });
    }

    const expectedSig = await hmacSha256Base64Url(
      env.CDN_SIGNING_SECRET,
      `${parsed.exp}:${parsed.scopePrefix}`
    );

    if (!timingSafeEqualStr(parsed.sig, expectedSig)) {
      return new Response(JSON.stringify({ error: 'Invalid stream signature' }), {
        status: 403,
        headers: {
          ...cors,
          'Content-Type': 'application/json',
          'Cache-Control': 'no-store',
          'X-Learnix-R2-Origin': '0',
          'X-Learnix-Edge-Colo': colo,
        },
      });
    }

    // -------------------------------------------------------------------------
    // STEP 2: Normalized Canonical Cache Key (Shared Across ALL Authorized Users)
    // Strips /s/<exp>/<sig>, query params, cookies, and auth headers.
    // -------------------------------------------------------------------------
    const cacheControl = getCacheControlForKey(parsed.objectKey, env);
    const isCacheable = !cacheControl.includes('no-store');
    const rangeHeader = request.headers.get('Range');

    // Canonical cache URL has NO signature, NO user ID, NO query string, NO cookies.
    // Note: Cloudflare's caches.default.put() rejects HTTP 206 Partial Content directly,
    // so for Range requests we key by normalized Range query param and store a synthetic 200
    // with X-Learnix-Orig-Status=206 & X-Learnix-Orig-Range, restoring 206 on cache HIT!
    const normalizedRange = rangeHeader ? rangeHeader.trim().toLowerCase() : '';
    const canonicalCacheUrl = normalizedRange
      ? `https://${url.hostname}/__cache/${parsed.objectKey}?r=${encodeURIComponent(normalizedRange)}`
      : `https://${url.hostname}/__cache/${parsed.objectKey}`;
    const cacheKey = new Request(canonicalCacheUrl, { method: 'GET' });

    const cache = caches.default;

    if (isCacheable) {
      const cachedResp = await cache.match(cacheKey);
      if (cachedResp) {
        const hitHeaders = new Headers(cachedResp.headers);
        const origStatus = Number(hitHeaders.get('X-Learnix-Orig-Status') || cachedResp.status || 200);
        const origRange = hitHeaders.get('X-Learnix-Orig-Range');
        hitHeaders.delete('X-Learnix-Orig-Status');
        hitHeaders.delete('X-Learnix-Orig-Range');
        if (origRange) {
          hitHeaders.set('Content-Range', origRange);
        }
        Object.entries(cors).forEach(([k, v]) => hitHeaders.set(k, v));
        hitHeaders.set('X-Learnix-Cache', 'HIT');
        hitHeaders.set('X-Learnix-R2-Origin', '0');
        hitHeaders.set('X-Learnix-Edge-Colo', colo);
        hitHeaders.set('Server-Timing', `edge;dur=${Date.now() - t0}, r2;dur=0`);
        return new Response(request.method === 'HEAD' ? null : cachedResp.body, {
          status: origStatus,
          headers: hitHeaders,
        });
      }
    }

    // -------------------------------------------------------------------------
    // STEP 3: Cache MISS -> Single Origin Fetch from Private R2 Bucket
    // -------------------------------------------------------------------------
    const tR2Start = Date.now();

    if (request.method === 'HEAD') {
      const headObj = await env.LEARNIX_MEDIA.head(parsed.objectKey);
      if (!headObj) {
        return new Response('Not Found', {
          status: 404,
          headers: { ...cors, 'Cache-Control': 'no-store', 'X-Learnix-R2-Origin': '1' },
        });
      }
      const headers = new Headers(cors);
      headers.set('Content-Type', headObj.httpMetadata?.contentType || getMimeType(parsed.objectKey));
      headers.set('Content-Length', String(headObj.size));
      headers.set('Accept-Ranges', 'bytes');
      headers.set('ETag', headObj.httpEtag);
      headers.set('Cache-Control', cacheControl);
      headers.set('X-Learnix-Cache', 'MISS');
      headers.set('X-Learnix-R2-Origin', '1');
      headers.set('X-Learnix-Edge-Colo', colo);
      return new Response(null, { status: 200, headers });
    }

    let r2Object: R2ObjectBody | null = null;
    let statusCode = 200;
    let contentRangeHeader: string | null = null;
    let contentLength = 0;

    if (rangeHeader) {
      // First get metadata/object with range support
      const headObj = await env.LEARNIX_MEDIA.head(parsed.objectKey);
      if (!headObj) {
        return new Response('Not Found', {
          status: 404,
          headers: { ...cors, 'Cache-Control': 'no-store', 'X-Learnix-R2-Origin': '1' },
        });
      }
      const parsedRange = parseByteRange(rangeHeader, headObj.size);
      if (!parsedRange) {
        return new Response('Requested Range Not Satisfiable', {
          status: 416,
          headers: {
            ...cors,
            'Content-Range': `bytes */${headObj.size}`,
            'Cache-Control': 'no-store',
          },
        });
      }

      const length = parsedRange.end - parsedRange.start + 1;
      r2Object = await env.LEARNIX_MEDIA.get(parsed.objectKey, {
        range: { offset: parsedRange.start, length },
      });
      statusCode = 206;
      contentRangeHeader = `bytes ${parsedRange.start}-${parsedRange.end}/${headObj.size}`;
      contentLength = length;
    } else {
      r2Object = await env.LEARNIX_MEDIA.get(parsed.objectKey);
      if (r2Object) {
        contentLength = r2Object.size;
      }
    }

    if (!r2Object) {
      return new Response('Not Found', {
        status: 404,
        headers: {
          ...cors,
          'Cache-Control': 'no-store',
          'X-Learnix-Cache': 'MISS',
          'X-Learnix-R2-Origin': '1',
          'X-Learnix-Edge-Colo': colo,
        },
      });
    }

    const r2Dur = Date.now() - tR2Start;
    const responseHeaders = new Headers();
    responseHeaders.set(
      'Content-Type',
      r2Object.httpMetadata?.contentType || getMimeType(parsed.objectKey)
    );
    responseHeaders.set('Content-Length', String(contentLength));
    responseHeaders.set('Accept-Ranges', 'bytes');
    responseHeaders.set('ETag', r2Object.httpEtag);
    responseHeaders.set('Cache-Control', cacheControl);
    if (isCacheable) {
      responseHeaders.set('CDN-Cache-Control', cacheControl);
      responseHeaders.set('Cloudflare-CDN-Cache-Control', cacheControl);
    }
    responseHeaders.set('X-Content-Type-Options', 'nosniff');
    if (contentRangeHeader) {
      responseHeaders.set('Content-Range', contentRangeHeader);
    }

    // Store clean, CORS-neutral copy in Cloudflare Edge Cache for all subsequent authorized viewers.
    // Cloudflare Cache API requires status 200 to cache, so 206 chunks are persisted as synthetic 200
    // with X-Learnix-Orig-Status=206 + X-Learnix-Orig-Range and restored to 206 on every edge HIT.
    const [bodyForClient, bodyForCache] = isCacheable ? r2Object.body.tee() : [r2Object.body, null];

    if (isCacheable && bodyForCache && (statusCode === 200 || statusCode === 206)) {
      const cacheHeaders = new Headers(responseHeaders);
      if (statusCode === 206) {
        cacheHeaders.set('X-Learnix-Orig-Status', '206');
        if (contentRangeHeader) {
          cacheHeaders.set('X-Learnix-Orig-Range', contentRangeHeader);
          cacheHeaders.delete('Content-Range');
        }
      }
      const cacheResponse = new Response(bodyForCache, {
        status: 200,
        headers: cacheHeaders,
      });
      ctx.waitUntil(cache.put(cacheKey, cacheResponse));
    }

    Object.entries(cors).forEach(([k, v]) => responseHeaders.set(k, v));
    responseHeaders.set('X-Learnix-Cache', isCacheable ? 'MISS' : 'BYPASS');
    responseHeaders.set('X-Learnix-R2-Origin', '1');
    responseHeaders.set('X-Learnix-Edge-Colo', colo);
    responseHeaders.set('Server-Timing', `edge;dur=${Date.now() - t0}, r2;dur=${r2Dur}`);

    return new Response(bodyForClient, {
      status: statusCode,
      headers: responseHeaders,
    });
  },
};
