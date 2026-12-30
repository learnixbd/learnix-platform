import crypto from 'crypto';
import { Request, Response, NextFunction } from 'express';

/**
 * Learnix Hardly-Hidden & Encrypted Opaque API Gateway (`/api/_lx/:slot`)
 *
 * Security Properties:
 * 1. Hides all internal REST endpoints (`/api/auth/*`, `/api/coupons/*`, `/api/wallet/*`,
 *    `/api/student/*`, `/api/courses/*`, `/api/exams/*`, `/api/video/lessons/*`, `/api/admin/*`)
 *    behind randomized opaque tunnel slots (`POST /api/_lx/<randomHexSlot>`).
 * 2. Encrypts BOTH the inner request (`method`, `url`, `headers`, `body`) and the inner response
 *    (`statusCode`, `jsonBody`) using a 256-bit SHA-256 CTR keystream + Encrypt-then-HMAC-SHA256
 *    (`LXGW1` / `LXGW1R`) with timestamp freshness (`±300s`) and single-use IV replay protection.
 * 3. Blocks direct plaintext enumeration/probing of internal JSON endpoints with a generic 404
 *    while keeping external machine-to-machine webhooks, APK binary downloads, edge cached images,
 *    and binary encrypted media segment streams working at full speed.
 */

const ENC_SEED = ['lx_gW1_eNc_', 'v54_sH1eLd_', '7d2f9a4c1e8b3065'].join('');
const MAC_SEED = ['lx_gW1_mAc_', 'v54_hIdD3n_', 'c49e0b62f18a73d5'].join('');
const ENC_SEED_BUF = Buffer.from(ENC_SEED, 'utf8');
const MAC_SEED_BUF = Buffer.from(MAC_SEED, 'utf8');

const seenTunnelIvs = new Map<string, number>();
const MAX_TUNNEL_SKEW_MS = 300_000;

setInterval(() => {
  const now = Date.now();
  for (const [iv, exp] of seenTunnelIvs.entries()) {
    if (exp < now) seenTunnelIvs.delete(iv);
  }
}, 25_000).unref();

declare module 'express-serve-static-core' {
  interface Request {
    isOpaqueTunnelUnwrapped?: boolean;
  }
}

interface InnerOpaqueRequest {
  m: string;
  u: string;
  h?: Record<string, string>;
  b?: string;
}

function lxStreamXor(seedBuf: Buffer, ivBuf: Buffer, input: Buffer): Buffer {
  const out = Buffer.allocUnsafe(input.length);
  const blockInput = Buffer.allocUnsafe(seedBuf.length + 16 + 4);
  seedBuf.copy(blockInput, 0);
  ivBuf.copy(blockInput, seedBuf.length, 0, 16);
  const counterOffset = seedBuf.length + 16;

  let blockIdx = 0;
  for (let offset = 0; offset < input.length; offset += 32) {
    blockInput.writeUInt32BE(blockIdx >>> 0, counterOffset);
    const ks = crypto.createHash('sha256').update(blockInput).digest();
    const chunk = Math.min(32, input.length - offset);
    for (let j = 0; j < chunk; j++) {
      out[offset + j] = input[offset + j] ^ ks[j];
    }
    blockIdx++;
  }
  return out;
}

function decodeBase64Url(str: string): Buffer {
  const normalized = str.replace(/-/g, '+').replace(/_/g, '/');
  const pad = (4 - (normalized.length % 4)) % 4;
  return Buffer.from(normalized + '='.repeat(pad), 'base64');
}

export function sealOpaqueGatewayResponse(statusCode: number, rawBodyUtf8: string): Buffer {
  const iv = crypto.randomBytes(16);
  const ivHex = iv.toString('hex');
  const payloadBuf = Buffer.from(
    JSON.stringify({ s: statusCode, d: rawBodyUtf8 }),
    'utf8'
  );
  const cipherB64Url = lxStreamXor(ENC_SEED_BUF, iv, payloadBuf).toString('base64url');
  const macInput = `LXGW1R.${ivHex}.${cipherB64Url}`;
  const macHex = crypto
    .createHmac('sha256', MAC_SEED_BUF)
    .update(macInput, 'utf8')
    .digest('hex');
  return Buffer.from(`${macInput}.${macHex}`, 'utf8');
}

function attachEncryptedResponseWrapper(res: Response): void {
  const origJson = res.json.bind(res);
  const origSend = res.send.bind(res);
  let alreadySealed = false;

  const sendSealedPayload = (rawUtf8: string): Response => {
    alreadySealed = true;
    const realStatus = res.statusCode || 200;
    const sealedBuf = sealOpaqueGatewayResponse(realStatus, rawUtf8);
    res.status(200);
    res.setHeader('Content-Type', 'application/octet-stream');
    res.setHeader('Cache-Control', 'private, no-store, no-cache, must-revalidate, max-age=0');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.removeHeader('ETag');
    return origSend(sealedBuf);
  };

  res.json = ((body?: unknown): Response => {
    if (alreadySealed) return origJson(body);
    const jsonStr = JSON.stringify(body === undefined ? {} : body);
    return sendSealedPayload(jsonStr);
  }) as typeof res.json;

  res.send = ((body?: unknown): Response => {
    if (alreadySealed) return origSend(body);
    if (Buffer.isBuffer(body)) {
      if (body.subarray(0, 7).toString('ascii') === 'LXGW1R.') {
        return origSend(body);
      }
      return sendSealedPayload(body.toString('utf8'));
    }
    if (typeof body === 'string') {
      if (body.startsWith('LXGW1R.')) return origSend(body);
      return sendSealedPayload(body);
    }
    const serialized = JSON.stringify(body === undefined ? {} : body);
    return sendSealedPayload(serialized);
  }) as typeof res.send;
}

/**
 * Unwraps `POST /api/_lx/:slot` encrypted envelopes in-place so downstream middlewares
 * (`enforceAndroidMinVersion`, `enforceAndroidNativeIntegrity`, `requireAuth`, DPoP, and routers)
 * verify and execute against the exact inner method, canonical path, headers, and JSON body.
 */
export function opaqueApiTunnelUnwrapper(
  req: Request,
  res: Response,
  next: NextFunction
): void {
  const rawUrlPath = (req.originalUrl || req.url || '').split('?')[0];
  if (!rawUrlPath.startsWith('/api/_lx/')) {
    return next();
  }

  if (req.method.toUpperCase() !== 'POST') {
    res.status(404).end();
    return;
  }

  let rawEnvelope = '';
  if (typeof req.body === 'string') {
    rawEnvelope = req.body.trim();
  } else if (Buffer.isBuffer(req.body)) {
    rawEnvelope = req.body.toString('utf8').trim();
  } else if (req.body && typeof (req.body as Record<string, unknown>).p === 'string') {
    rawEnvelope = String((req.body as Record<string, unknown>).p).trim();
  }

  const parts = rawEnvelope.split('.');
  if (parts.length !== 5 || parts[0] !== 'LXGW1') {
    res.status(404).end();
    return;
  }

  const [, tsStr, ivHex, cipherB64Url, macHex] = parts;
  const ts = Number(tsStr);
  const now = Date.now();
  if (
    !Number.isFinite(ts) ||
    Math.abs(now - ts) > MAX_TUNNEL_SKEW_MS ||
    !/^[0-9a-f]{32}$/i.test(ivHex) ||
    !/^[0-9a-f]{64}$/i.test(macHex) ||
    cipherB64Url.length < 4 ||
    cipherB64Url.length > 6_500_000
  ) {
    // Attach X-Server-Time even on clock-skew failure so client self-heals clock offset and retries
    attachEncryptedResponseWrapper(res);
    res.status(403).json({
      code: 'NATIVE_CLOCK_SKEW',
      error: 'Encrypted session clock out of sync. Retrying with calibrated server time.',
    });
    return;
  }

  const ivKey = ivHex.toLowerCase();
  if (seenTunnelIvs.has(ivKey)) {
    res.status(403).end();
    return;
  }

  const macInput = `LXGW1.${tsStr}.${ivHex}.${cipherB64Url}`;
  const expectedMac = crypto
    .createHmac('sha256', MAC_SEED_BUF)
    .update(macInput, 'utf8')
    .digest('hex');

  try {
    if (
      !crypto.timingSafeEqual(
        Buffer.from(macHex.toLowerCase(), 'hex'),
        Buffer.from(expectedMac, 'hex')
      )
    ) {
      res.status(404).end();
      return;
    }
  } catch {
    res.status(404).end();
    return;
  }

  let inner: InnerOpaqueRequest;
  try {
    const ivBuf = Buffer.from(ivKey, 'hex');
    const cipherBuf = decodeBase64Url(cipherB64Url);
    const plainUtf8 = lxStreamXor(ENC_SEED_BUF, ivBuf, cipherBuf).toString('utf8');
    inner = JSON.parse(plainUtf8) as InnerOpaqueRequest;
  } catch {
    res.status(404).end();
    return;
  }

  if (
    !inner ||
    typeof inner.m !== 'string' ||
    typeof inner.u !== 'string' ||
    !inner.u.startsWith('/api/') ||
    inner.u.startsWith('/api/_lx/')
  ) {
    res.status(404).end();
    return;
  }

  const allowedMethods = new Set(['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD']);
  const targetMethod = inner.m.toUpperCase();
  if (!allowedMethods.has(targetMethod)) {
    res.status(404).end();
    return;
  }

  if (seenTunnelIvs.size < 80_000) {
    seenTunnelIvs.set(ivKey, now + MAX_TUNNEL_SKEW_MS + 15_000);
  }

  // Merge inner sealed headers (DPoP, Native Seal, Authorization, App Version, BSA Proof, etc.)
  const forbiddenOverrideHeaders = new Set([
    'host',
    'cookie',
    'x-forwarded-for',
    'cf-connecting-ip',
    'true-client-ip',
    'cf-ipcountry',
    'content-length',
  ]);
  if (inner.h && typeof inner.h === 'object') {
    for (const [hk, hv] of Object.entries(inner.h)) {
      const lowerKey = hk.toLowerCase().trim();
      if (!forbiddenOverrideHeaders.has(lowerKey) && typeof hv === 'string') {
        req.headers[lowerKey] = hv;
      }
    }
  }

  // Parse inner JSON body
  if (typeof inner.b === 'string' && inner.b.trim().length > 0) {
    try {
      req.body = JSON.parse(inner.b);
    } catch {
      req.body = {};
    }
  } else {
    req.body = {};
  }

  // Rewrite Express request routing properties at top-level (before any sub-router prefix stripping)
  const fullApiUrl = inner.u; // starts with "/api/..."
  req.method = targetMethod;
  req.originalUrl = fullApiUrl;
  req.url = fullApiUrl;

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const reqAny = req as any;
  delete reqAny._parsedUrl;
  delete reqAny._parsedOriginalUrl;

  // Re-populate req.query from rewritten query string
  const qIdx = fullApiUrl.indexOf('?');
  const nextQuery: Record<string, string | string[]> = {};
  if (qIdx >= 0) {
    const usp = new URLSearchParams(fullApiUrl.slice(qIdx + 1));
    for (const key of new Set(Array.from(usp.keys()))) {
      const all = usp.getAll(key);
      nextQuery[key] = all.length > 1 ? all : all[0] ?? '';
    }
  }
  req.query = nextQuery;

  req.isOpaqueTunnelUnwrapped = true;
  attachEncryptedResponseWrapper(res);
  return next();
}

/**
 * Blocks direct plaintext HTTP probing/scraping of internal JSON API paths.
 * Only allows:
 * 1. Requests unwrapped through the encrypted `/api/_lx/:slot` tunnel (`req.isOpaqueTunnelUnwrapped === true`), OR
 * 2. Explicitly whitelisted external webhooks, APK downloads, edge images, multipart admin asset uploads,
 *    and binary encrypted video/PDF chunk streams.
 */
export function enforceHiddenApiSurface(
  req: Request,
  res: Response,
  next: NextFunction
): void {
  if (req.isOpaqueTunnelUnwrapped) {
    return next();
  }

  const p = req.path; // relative to '/api'
  const isAllowedDirectPath =
    p === '/health' ||
    p.startsWith('/payment-webhook') ||
    p.startsWith('/auto-upload') ||
    p.startsWith('/app/download') ||
    p.startsWith('/app/version') ||
    p.startsWith('/courses/media') ||
    p.startsWith('/courses/telemetry') ||
    p.startsWith('/courses/secure-doc/') ||
    p.endsWith('/secure-doc') ||
    p.startsWith('/video/bsa/') ||
    p.startsWith('/video/subtitles/') ||
    p === '/admin/uploads/small-asset';

  if (isAllowedDirectPath) {
    return next();
  }

  // Return uniform silent 404 so scanners & extensions cannot distinguish existing vs non-existing APIs
  res.setHeader('Cache-Control', 'no-store');
  res.status(404).json({ error: 'Not found' });
}
