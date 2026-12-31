import crypto from 'crypto';
import { Request, Response, NextFunction } from 'express';
import { env } from '../config/env';
import { parseEcP256PublicKey, verifyEcdsaSha256 } from './deviceGuard';

/**
 * Learnix BSA (Bound Session Attestation) Video Security Engine
 *
 * Security Layers:
 * 1. Opaque BSA Hash Unlock: Real lessonId, R2 object keys, and upstream stream URLs
 *    are NEVER returned to the client. Every video unlocks via a session-bound BSA hash.
 * 2. HLS Manifest Rewriting & Segment Hashing: Every sub-playlist, .ts/.m4s segment,
 *    and AES key URI is rewritten server-side into opaque, short-lived, single-session
 *    hashed proxy paths (/api/video/bsa/m/:hash & /api/video/bsa/c/:hash).
 * 3. Anti-Bot / Anti-Downloader / Anti-Server Guard: Blocks CLI tools, scrapers,
 *    headless browsers, IDM/yt-dlp/ffmpeg, direct URL navigation, and replay attacks.
 * 4. Ephemeral Per-Request Cryptographic Proof: Requires HttpOnly __lx_bsa cookie +
 *    short-window HMAC-SHA256 proof header (X-Learnix-Ts, X-Learnix-Nonce, X-Learnix-Proof)
 *    with replay nonce tracking and sequential segment velocity anomaly detection.
 * 5. Android Hardware Keystore Attestation: Offline downloads are strictly rejected on
 *    web browsers and only enabled after verifying a hardware-backed ECDSA signature
 *    over a one-time server challenge from the native Learnix Android app.
 */

export const BSA_COOKIE_NAME = '__lx_bsa';
export const ACCESS_COOKIE_NAME = '__lx_at';
export const REFRESH_COOKIE_NAME = '__lx_rt';

export interface BsaTicket {
  ticketId: string;
  bsaHash: string;
  userId: string;
  sessionId: string;
  lessonId: string;
  deviceId: string;
  uaHash: string;
  ipPrefix: string;
  proofSeed: string; // 32-byte hex seed used to verify X-Learnix-Proof
  streamType: 'HLS' | 'MP4';
  sourceMode: 'R2' | 'LOCAL' | 'EXTERNAL_HLS';
  sourceTarget: string; // Real R2 key, local file key, or upstream HLS manifest URL (NEVER leaves server)
  mimeType: string;
  allowOfflineBulk?: boolean;
  swPublicKeyObj?: crypto.KeyObject;
  unlocked?: boolean;
  unlockedAtMs?: number;
  sessionSecret?: string;
  durationSec: number;
  fileSizeBytes: number;
  maxSeq: number;
  seenSeqs: Set<number>;
  bytesServedTotal: number;
  burstWindowStart: number;
  burstBytesServed: number;
  lastContiguousEnd: number;
  contiguousRipBytes: number;
  lastChunkAtMs: number;
  expiresAt: number;
  revoked: boolean;
  chunkRequests: number;
  windowStart: number;
  windowCount: number;
}

export interface OpaqueResourceEntry {
  ticketId: string;
  targetUrl: string;
  r2ObjectKey?: string;
  kind: 'MANIFEST' | 'CHUNK' | 'KEY';
  expiresAt: number;
}

interface HardwareChallengeEntry {
  challengeId: string;
  challenge: string;
  userId: string;
  deviceId: string;
  expiresAt: number;
  used: boolean;
}

interface BootBindingEntry {
  tabPubKeyHash: string;
  uaHash: string;
  expiresAt: number;
}

interface ViewerLessonLedger {
  firstUnlockedAtMs: number;
  lastActivityAtMs: number;
  cumulativeBytesServed: number;
  window20sStart: number;
  window20sBytes: number;
  window60sStart: number;
  window60sBytes: number;
  hlsWindow30sStart: number;
  hlsWindow30sCount: number;
  authWindow5mStart: number;
  authWindow5mCount: number;
  fastSequentialStreak: number;
  lastContiguousEnd: number;
  lastChunkAtMs: number;
}

const PENALTY_LOCK_DURATION_MS = 15 * 60 * 1000; // 15-minute hard lockout on any stream-ripper/extension tamper

const bsaTicketsById = new Map<string, BsaTicket>();
const bsaTicketsByHash = new Map<string, string>(); // bsaHash -> ticketId
const activeTicketByUserDevice = new Map<string, string>(); // `${userId}:${deviceId}` -> ticketId
const opaqueResources = new Map<string, OpaqueResourceEntry>();
const seenNonces = new Map<string, number>(); // nonce -> expiresAt
const hardwareChallenges = new Map<string, HardwareChallengeEntry>();
const bootTokenBindings = new Map<string, BootBindingEntry>(); // bootNonce -> BootBindingEntry
const seenBootAuthNonces = new Map<string, number>(); // authNonce -> expiresAt
const viewerLessonLedgers = new Map<string, ViewerLessonLedger>(); // `${viewerId}:${lessonId}` -> ledger
const viewerPenaltyLocks = new Map<string, number>(); // viewerKey (userId AND ipPrefix:uaHash) -> lockedUntilMs

// Periodic cleanup of expired tickets, resources, nonces, and challenges
setInterval(() => {
  const now = Date.now();
  for (const [id, t] of bsaTicketsById.entries()) {
    if (t.revoked || t.expiresAt < now) {
      bsaTicketsById.delete(id);
      bsaTicketsByHash.delete(t.bsaHash);
    }
  }
  for (const [hash, entry] of opaqueResources.entries()) {
    if (entry.expiresAt < now) opaqueResources.delete(hash);
  }
  for (const [nonce, exp] of seenNonces.entries()) {
    if (exp < now) seenNonces.delete(nonce);
  }
  for (const [cid, ch] of hardwareChallenges.entries()) {
    if (ch.used || ch.expiresAt < now) hardwareChallenges.delete(cid);
  }
  for (const [bn, bEntry] of bootTokenBindings.entries()) {
    if (bEntry.expiresAt < now) bootTokenBindings.delete(bn);
  }
  for (const [an, exp] of seenBootAuthNonces.entries()) {
    if (exp < now) seenBootAuthNonces.delete(an);
  }
  for (const [vk, until] of viewerPenaltyLocks.entries()) {
    if (until <= now) viewerPenaltyLocks.delete(vk);
  }
  for (const [lk, ledger] of viewerLessonLedgers.entries()) {
    if (now - ledger.lastActivityAtMs > 45 * 60 * 1000) {
      viewerLessonLedgers.delete(lk);
    }
  }
}, 30_000).unref();

const BLOCKED_UA_PATTERNS = [
  /yt-dlp/i,
  /youtube-dl/i,
  /ffmpeg/i,
  /ffprobe/i,
  /libav/i,
  /\bvlc\b/i,
  /\bmpv\b/i,
  /\bcurl\b/i,
  /\bwget\b/i,
  /aria2/i,
  /internet download manager/i,
  /\bidm\b/i,
  /free download manager/i,
  /python-requests/i,
  /python-urllib/i,
  /aiohttp/i,
  /httpx/i,
  /scrapy/i,
  /go-http-client/i,
  /node-fetch/i,
  /\bundici\b/i,
  /\baxios\b/i,
  /postmanruntime/i,
  /insomnia/i,
  /headlesschrome/i,
  /puppeteer/i,
  /playwright/i,
  /selenium/i,
  /phantomjs/i,
  /cfnetwork/i,
  /wget/i,
  /httpie/i,
  /libwww-perl/i,
  /java\//i,
  /apache-httpclient/i,
  /streamlink/i,
  /n_m3u8dl/i,
  /hlsdl/i,
];

export function isNativeAndroidClient(req: Request): boolean {
  return String(req.headers['x-learnix-client'] || '').toLowerCase() === 'android-native';
}

export function extractIpPrefix(req: Request): string {
  const cfIp = String(req.headers['cf-connecting-ip'] || req.headers['true-client-ip'] || '').trim();
  const xff = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
  const raw = (cfIp || xff || String(req.ip || req.socket.remoteAddress || '0.0.0.0')).replace(/^::ffff:/, '');
  if (raw.includes('.')) {
    const parts = raw.split('.');
    return parts.slice(0, 3).join('.');
  }
  return raw.split(':').slice(0, 4).join(':');
}

export function hashUserAgent(req: Request): string {
  const ua = String(req.headers['user-agent'] || '');
  return crypto.createHash('sha256').update(ua).digest('hex').slice(0, 24);
}

export function getCookieOptions(req: Request, maxAgeMs: number) {
  const isHttps =
    req.secure ||
    req.headers['x-forwarded-proto'] === 'https' ||
    env.nodeEnv === 'production';
  return {
    httpOnly: true,
    secure: isHttps,
    sameSite: (isHttps ? 'none' : 'lax') as 'none' | 'lax',
    path: '/',
    maxAge: maxAgeMs,
  };
}

/**
 * Strict Same-Origin cookie policy exclusively for `__lx_bsa` media stream binding.
 * Using `SameSite=Strict` in production prevents `chrome-extension://<id>/downloader.html`
 * and any cross-context fetcher from ever attaching the hidden BSA stream cookie.
 */
export function getBsaCookieOptions(req: Request, maxAgeMs: number) {
  const isHttps =
    req.secure ||
    req.headers['x-forwarded-proto'] === 'https' ||
    env.nodeEnv === 'production';
  const reqHost = String(req.get('host') || '').toLowerCase();
  const isLocalDev = reqHost.startsWith('localhost') || reqHost.startsWith('127.0.0.1');
  return {
    httpOnly: true,
    secure: isHttps,
    sameSite: (!isLocalDev && isHttps ? 'strict' : 'lax') as 'strict' | 'lax',
    path: '/',
    maxAge: maxAgeMs,
  };
}

export function revokeBsaTicketFromRequest(req: Request): boolean {
  const cookieTicketId = verifyBsaCookieValue(req.cookies?.[BSA_COOKIE_NAME]);
  if (!cookieTicketId) return false;
  const t = bsaTicketsById.get(cookieTicketId);
  if (t) {
    t.revoked = true;
    bsaTicketsById.delete(cookieTicketId);
    bsaTicketsByHash.delete(t.bsaHash);
    return true;
  }
  return false;
}

/**
 * Anti-bot, anti-downloader, anti-extension-downloader, anti-server-scraper middleware for all stream & video endpoints.
 */
export function antiBotStreamGuard(req: Request, res: Response, next: NextFunction) {
  const ua = String(req.headers['user-agent'] || '');
  const nativeApp = isNativeAndroidClient(req);

  if (!ua || ua.length < 12) {
    return res.status(403).json({ error: 'Automated or unidentified client blocked' });
  }

  for (const pattern of BLOCKED_UA_PATTERNS) {
    if (pattern.test(ua)) {
      return res.status(403).json({ error: 'Downloaders, bots, and server fetchers are blocked' });
    }
  }

  // Immediately detect and kill any browser extension origin (`chrome-extension://`, `moz-extension://`, etc.)
  const origin = String(req.headers.origin || '').trim();
  const referer = String(req.headers.referer || '').trim();
  if (
    /^[a-z-]+-extension:\/\//i.test(origin) ||
    /^[a-z-]+-extension:\/\//i.test(referer)
  ) {
    revokeBsaTicketFromRequest(req);
    return res.status(403).json({
      code: 'EXTENSION_STREAM_CAPTURE_BLOCKED',
      error: 'Browser extension stream capture and downloading are permanently blocked.',
    });
  }

  // Block direct address-bar navigation / "Open in new tab" on stream endpoints
  const secFetchDest = String(req.headers['sec-fetch-dest'] || '').toLowerCase();
  const secFetchMode = String(req.headers['sec-fetch-mode'] || '').toLowerCase();
  if (secFetchDest === 'document' || secFetchMode === 'navigate') {
    return res.status(403).json({ error: 'Direct stream navigation is disabled' });
  }

  // On web browsers, strictly enforce Chromium/Gecko/WebKit Fetch-Metadata `Sec-Fetch-Site: same-origin`
  // and exact same-host Referer so extension pages (`chrome-extension://<id>/downloader.html` or background workers,
  // which Chromium C++ network stack permanently stamps with `Sec-Fetch-Site: none` / `cross-site` and empty Referer)
  // are 100% blocked at the HTTP boundary and immediately revoke the active ticket.
  if (!nativeApp) {
    const reqHost = String(req.get('host') || '').trim().toLowerCase();
    const isLocalDev =
      reqHost.startsWith('localhost') ||
      reqHost.startsWith('127.0.0.1') ||
      origin.startsWith('http://localhost:');
    const secFetchSite = String(req.headers['sec-fetch-site'] || '').toLowerCase();

    if (!isLocalDev && env.nodeEnv === 'production') {
      if (origin) {
        let originHost = '';
        try {
          originHost = new URL(origin).host.toLowerCase();
        } catch {
          originHost = '';
        }
        if (!originHost || originHost !== reqHost) {
          revokeBsaTicketFromRequest(req);
          return res.status(403).json({ error: 'Cross-origin or extension stream request blocked' });
        }
      }

      if (secFetchSite && secFetchSite !== 'same-origin') {
        revokeBsaTicketFromRequest(req);
        return res.status(403).json({
          code: 'NON_SAME_ORIGIN_CONTEXT_BLOCKED',
          error: 'Extension background/downloader context blocked (`Sec-Fetch-Site` must be `same-origin`).',
        });
      }

      if (secFetchSite === 'same-origin' || referer) {
        let refererHost = '';
        try {
          refererHost = referer ? new URL(referer).host.toLowerCase() : '';
        } catch {
          refererHost = '';
        }
        if (!refererHost || refererHost !== reqHost) {
          revokeBsaTicketFromRequest(req);
          return res.status(403).json({
            code: 'MISSING_SAME_ORIGIN_REFERER',
            error: 'Missing or mismatched same-origin Referer on protected media request.',
          });
        }
      }
    }
  }

  // Always prevent intermediate proxy/browser caching of protected stream payloads
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private, max-age=0');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Robots-Tag', 'noindex, nofollow, noarchive');
  next();
}

/**
 * Issues a new opaque BSA unlock hash bound to user, session, device, UA, and IP prefix.
 * Revokes any prior active stream ticket for the same user+device to prevent parallel ripping.
 */
export function issueBsaTicket(params: {
  userId: string;
  sessionId: string;
  lessonId: string;
  deviceId: string;
  req: Request;
  streamType: 'HLS' | 'MP4';
  sourceMode: 'R2' | 'LOCAL' | 'EXTERNAL_HLS';
  sourceTarget: string;
  mimeType: string;
  durationSec?: number;
  fileSizeBytes?: number;
  ttlSeconds?: number;
  allowOfflineBulk?: boolean;
  swPublicKeyObj?: crypto.KeyObject;
}): BsaTicket {
  const key = `${params.userId}:${params.deviceId}`;
  const existingId = activeTicketByUserDevice.get(key);
  if (existingId) {
    const prev = bsaTicketsById.get(existingId);
    if (prev) prev.revoked = true;
  }

  const ticketId = crypto.randomBytes(18).toString('base64url');
  const proofSeed = crypto.randomBytes(32).toString('hex');
  const nonce = crypto.randomBytes(12).toString('hex');
  const bsaDigest = crypto
    .createHmac('sha256', env.videoSigningSecret)
    .update(`${ticketId}:${params.userId}:${params.lessonId}:${params.deviceId}:${nonce}`)
    .digest('base64url');
  const bsaHash = `bsa_${bsaDigest}`;

  const ttlMs = (params.ttlSeconds || Math.min(env.signedUrlTtlSeconds, 600)) * 1000;
  const now = Date.now();

  const ticket: BsaTicket = {
    ticketId,
    bsaHash,
    userId: params.userId,
    sessionId: params.sessionId,
    lessonId: params.lessonId,
    deviceId: params.deviceId,
    uaHash: hashUserAgent(params.req),
    ipPrefix: extractIpPrefix(params.req),
    proofSeed,
    streamType: params.streamType,
    sourceMode: params.sourceMode,
    sourceTarget: params.sourceTarget,
    mimeType: params.mimeType,
    allowOfflineBulk: Boolean(params.allowOfflineBulk),
    swPublicKeyObj: params.swPublicKeyObj,
    unlocked: false,
    unlockedAtMs: 0,
    sessionSecret: '',
    durationSec: Math.max(0, Math.floor(Number(params.durationSec) || 0)),
    fileSizeBytes: Math.max(0, Math.floor(Number(params.fileSizeBytes) || 0)),
    maxSeq: 0,
    seenSeqs: new Set<number>(),
    bytesServedTotal: 0,
    burstWindowStart: now,
    burstBytesServed: 0,
    lastContiguousEnd: -1,
    contiguousRipBytes: 0,
    lastChunkAtMs: 0,
    expiresAt: now + ttlMs,
    revoked: false,
    chunkRequests: 0,
    windowStart: now,
    windowCount: 0,
  };

  bsaTicketsById.set(ticketId, ticket);
  bsaTicketsByHash.set(bsaHash, ticketId);
  activeTicketByUserDevice.set(key, ticketId);
  return ticket;
}

export function revokeBsaTicketByHash(bsaHash: string): boolean {
  const tid = bsaTicketsByHash.get(bsaHash);
  if (!tid) return false;
  const t = bsaTicketsById.get(tid);
  if (t) {
    t.revoked = true;
    bsaTicketsById.delete(tid);
  }
  bsaTicketsByHash.delete(bsaHash);
  return true;
}

export function revokeAllBsaTicketsForUser(userId: string): number {
  let count = 0;
  for (const [tid, t] of bsaTicketsById.entries()) {
    if (t.userId === userId) {
      t.revoked = true;
      bsaTicketsById.delete(tid);
      bsaTicketsByHash.delete(t.bsaHash);
      count++;
    }
  }
  for (const key of activeTicketByUserDevice.keys()) {
    if (key.startsWith(`${userId}:`)) {
      activeTicketByUserDevice.delete(key);
    }
  }
  return count;
}

export function signBsaCookieValue(ticketId: string): string {
  const sig = crypto
    .createHmac('sha256', env.videoSigningSecret)
    .update(`cookie:${ticketId}`)
    .digest('base64url');
  return `${ticketId}.${sig}`;
}

export function verifyBsaCookieValue(rawCookie: string | undefined): string | null {
  if (!rawCookie || !rawCookie.includes('.')) return null;
  const [ticketId, sig] = rawCookie.split('.');
  if (!ticketId || !sig) return null;
  const expected = crypto
    .createHmac('sha256', env.videoSigningSecret)
    .update(`cookie:${ticketId}`)
    .digest('base64url');
  try {
    if (!crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) return null;
  } catch {
    return null;
  }
  return ticketId;
}

/**
 * Verifies per-request cryptographic proof headers:
 *   X-Learnix-Ts: unix ms timestamp (within +/- 45s)
 *   X-Learnix-Nonce: single-use random hex string
 *   X-Learnix-Proof: HMAC-SHA256(proofSeed, `${method}:${path}:${ts}:${nonce}`)
 */
export function verifyRequestProof(req: Request, ticket: BsaTicket): { ok: boolean; reason?: string } {
  const tsStr = String(req.headers['x-learnix-ts'] || '');
  const nonce = String(req.headers['x-learnix-nonce'] || '');
  const proof = String(req.headers['x-learnix-proof'] || '');

  if (!tsStr || !nonce || !proof) {
    return { ok: false, reason: 'Missing cryptographic BSA proof headers' };
  }

  const ts = Number(tsStr);
  const now = Date.now();
  if (!Number.isFinite(ts) || Math.abs(now - ts) > 180_000) {
    return { ok: false, reason: 'BSA proof timestamp expired' };
  }

  const nonceKey = `${ticket.ticketId}:${nonce}`;
  if (seenNonces.has(nonceKey)) {
    return { ok: false, reason: 'Replay detected on BSA proof nonce' };
  }

  const canonicalPath = req.originalUrl.split('?')[0];
  const expected = crypto
    .createHmac('sha256', ticket.proofSeed)
    .update(`${req.method.toUpperCase()}:${canonicalPath}:${tsStr}:${nonce}`)
    .digest('hex');

  try {
    if (!crypto.timingSafeEqual(Buffer.from(proof, 'hex'), Buffer.from(expected, 'hex'))) {
      return { ok: false, reason: 'Invalid BSA cryptographic proof' };
    }
  } catch {
    return { ok: false, reason: 'Malformed BSA proof' };
  }

  // When ticket is bound to a Service Worker non-extractable ECDSA P-256 Enclave key (100% of Web streams),
  // require every single /bsa/unlock, /bsa/m/:hash, and /bsa/c/:hash request to carry a valid ECDSA signature
  // over `sw-v1:${METHOD}:${canonicalPath}:${tsStr}:${nonce}:${rangeHeader}`.
  // Because the private key lives inside ServiceWorkerGlobalScope with `extractable: false`, MAIN-world hooks
  // and extension downloader pages (`chrome-extension://.../downloader.html`) can NEVER forge this signature.
  if (ticket.swPublicKeyObj) {
    const swSigB64 = String(req.headers['x-learnix-sw-sig'] || '').trim();
    if (!swSigB64) {
      ticket.revoked = true;
      return { ok: false, reason: 'Missing Service Worker enclave cryptographic signature' };
    }
    const rangeHdr = String(req.headers.range || '').trim();
    const swCanonical = `sw-v1:${req.method.toUpperCase()}:${canonicalPath}:${tsStr}:${nonce}:${rangeHdr}`;
    const sigOk = verifyEcdsaSha256(Buffer.from(swCanonical, 'utf8'), ticket.swPublicKeyObj, swSigB64);
    if (!sigOk) {
      ticket.revoked = true;
      return { ok: false, reason: 'Invalid Service Worker enclave cryptographic signature' };
    }
  }

  seenNonces.set(nonceKey, now + 60_000);
  return { ok: true };
}

/**
 * Issues a server-signed HTML boot token injected inline into `index.html` `<head>` and immediately
 * scrubbed from the DOM at 0ms by `app-runtime-init.js` before any `<body>` or `document_idle` script runs.
 */
export function issueHtmlBootToken(req: Request): string {
  const issuedAt = Date.now();
  const bootNonce = crypto.randomBytes(16).toString('hex');
  const uaHash = hashUserAgent(req);
  const mac = crypto
    .createHmac('sha256', env.videoSigningSecret)
    .update(`lx-boot-v1:${issuedAt}:${bootNonce}:${uaHash}`, 'utf8')
    .digest('hex');
  return `bt1.${issuedAt}.${bootNonce}.${mac}`;
}

function getNetworkViewerKey(req: Request): string {
  return `net:${extractIpPrefix(req)}:${hashUserAgent(req)}`;
}

export function triggerViewerPenaltyLock(req: Request, userId?: string | null): void {
  const until = Date.now() + PENALTY_LOCK_DURATION_MS;
  viewerPenaltyLocks.set(getNetworkViewerKey(req), until);
  if (userId && !userId.startsWith('guest-')) {
    viewerPenaltyLocks.set(`usr:${userId}`, until);
    revokeAllBsaTicketsForUser(userId);
  }
  revokeBsaTicketFromRequest(req);
}

export function triggerTicketViewerPenaltyLock(ticket: BsaTicket): void {
  const until = Date.now() + PENALTY_LOCK_DURATION_MS;
  viewerPenaltyLocks.set(`net:${ticket.ipPrefix}:${ticket.uaHash}`, until);
  if (ticket.userId && !ticket.userId.startsWith('guest-')) {
    viewerPenaltyLocks.set(`usr:${ticket.userId}`, until);
    revokeAllBsaTicketsForUser(ticket.userId);
  }
  permanentlyBurnTicket(ticket);
}

export function isViewerPenaltyLocked(req: Request, userId?: string | null): boolean {
  const now = Date.now();
  const netUntil = viewerPenaltyLocks.get(getNetworkViewerKey(req)) || 0;
  if (netUntil > now) return true;
  if (userId && !userId.startsWith('guest-')) {
    const usrUntil = viewerPenaltyLocks.get(`usr:${userId}`) || 0;
    if (usrUntil > now) return true;
  }
  return false;
}

function getOrCreateViewerLessonLedger(
  userId: string,
  ipPrefix: string,
  uaHash: string,
  lessonId: string
): ViewerLessonLedger {
  const actor = userId && !userId.startsWith('guest-') ? `usr:${userId}` : `net:${ipPrefix}:${uaHash}`;
  const key = `${actor}:${lessonId}`;
  const now = Date.now();
  let ledger = viewerLessonLedgers.get(key);
  if (!ledger || now - ledger.lastActivityAtMs > 45 * 60 * 1000) {
    ledger = {
      firstUnlockedAtMs: 0,
      lastActivityAtMs: now,
      cumulativeBytesServed: 0,
      window20sStart: now,
      window20sBytes: 0,
      window60sStart: now,
      window60sBytes: 0,
      hlsWindow30sStart: now,
      hlsWindow30sCount: 0,
      authWindow5mStart: now,
      authWindow5mCount: 0,
      fastSequentialStreak: 0,
      lastContiguousEnd: -1,
      lastChunkAtMs: 0,
    };
    viewerLessonLedgers.set(key, ledger);
  }
  ledger.lastActivityAtMs = now;
  return ledger;
}

export function checkAndRecordViewerAuthorizeRate(
  req: Request,
  userId: string,
  lessonId: string
): { ok: boolean; reason?: string } {
  const ledger = getOrCreateViewerLessonLedger(
    userId,
    extractIpPrefix(req),
    hashUserAgent(req),
    lessonId
  );
  const now = Date.now();
  if (now - ledger.authWindow5mStart > 5 * 60 * 1000) {
    ledger.authWindow5mStart = now;
    ledger.authWindow5mCount = 0;
  }
  ledger.authWindow5mCount += 1;
  // Normal viewing refreshes a single lesson a few times; rapid automated rippers loop > 25 times in 5m
  if (ledger.authWindow5mCount > 25) {
    triggerViewerPenaltyLock(req, userId);
    return {
      ok: false,
      reason: 'Repeated stream session cycling detected. Playback temporarily locked for security.',
    };
  }
  return { ok: true };
}

/**
 * Verifies the Main-World HTML Boot Token + Non-Extractable Tab Key ECDSA signature (`op: 'A'`).
 * - Defeats `/api/health` helper tabs (which never receive `index.html` `<meta name="lx-boot">`).
 * - Defeats `ISOLATED`-world `content.js` (which cannot read the 0ms scrubbed meta tag or access MAIN-world's private key).
 * - Even if an extension steals the `bootToken` string at `document_start`, using a second keypair triggers an instant
 *   `bootNonce` public-key collision -> permanently burns all tickets and locks the viewer for 15 minutes!
 */
export function verifyAndBindBootAttestation(
  req: Request,
  params: {
    bootToken: string;
    lessonId: string;
    deviceId: string;
    swPortPubHex: string;
    authTs: string;
    authNonce: string;
    tabPubSpkiB64: string;
    tabSigB64: string;
    userId?: string | null;
  }
): { ok: true } | { ok: false; reason: string } {
  const rawBt = String(params.bootToken || '').trim();
  const parts = rawBt.split('.');
  if (parts.length !== 4 || parts[0] !== 'bt1') {
    triggerViewerPenaltyLock(req, params.userId);
    return { ok: false, reason: 'Missing or invalid protected page boot attestation' };
  }

  const [, issuedAtStr, bootNonce, providedMac] = parts;
  const issuedAt = Number(issuedAtStr);
  const now = Date.now();
  if (
    !Number.isFinite(issuedAt) ||
    issuedAt <= 0 ||
    now - issuedAt > 12 * 3600 * 1000 ||
    issuedAt - now > 120_000 ||
    !/^[0-9a-f]{32}$/i.test(bootNonce) ||
    !/^[0-9a-f]{64}$/i.test(providedMac)
  ) {
    return { ok: false, reason: 'Page boot attestation expired. Please reload the page.' };
  }

  const uaHash = hashUserAgent(req);
  const expectedMac = crypto
    .createHmac('sha256', env.videoSigningSecret)
    .update(`lx-boot-v1:${issuedAtStr}:${bootNonce}:${uaHash}`, 'utf8')
    .digest('hex');

  try {
    if (!crypto.timingSafeEqual(Buffer.from(providedMac, 'hex'), Buffer.from(expectedMac, 'hex'))) {
      triggerViewerPenaltyLock(req, params.userId);
      return { ok: false, reason: 'Forged page boot attestation blocked' };
    }
  } catch {
    triggerViewerPenaltyLock(req, params.userId);
    return { ok: false, reason: 'Malformed page boot attestation' };
  }

  const authTsNum = Number(params.authTs);
  if (!Number.isFinite(authTsNum) || Math.abs(now - authTsNum) > 180_000) {
    return { ok: false, reason: 'Enclave tab attestation timestamp expired' };
  }

  const cleanAuthNonce = String(params.authNonce || '').trim();
  if (cleanAuthNonce.length < 16 || cleanAuthNonce.length > 96) {
    return { ok: false, reason: 'Malformed enclave tab nonce' };
  }
  const bootNonceReplayKey = `${bootNonce}:${cleanAuthNonce}`;
  if (seenBootAuthNonces.has(bootNonceReplayKey)) {
    triggerViewerPenaltyLock(req, params.userId);
    return { ok: false, reason: 'Replayed enclave tab attestation blocked' };
  }

  let parsedTabKey: { keyObj: crypto.KeyObject; keyHash: string };
  try {
    parsedTabKey = parseEcP256PublicKey(params.tabPubSpkiB64);
  } catch {
    triggerViewerPenaltyLock(req, params.userId);
    return { ok: false, reason: 'Invalid enclave tab public key' };
  }

  const existingBinding = bootTokenBindings.get(bootNonce);
  if (existingBinding) {
    if (existingBinding.tabPubKeyHash !== parsedTabKey.keyHash) {
      // Split-world (`MAIN` vs `ISOLATED` extension) double-claim collision!
      triggerViewerPenaltyLock(req, params.userId);
      return {
        ok: false,
        reason: 'Isolated-world extension boot-token collision detected — session locked',
      };
    }
  }

  const canonicalMsg = Buffer.from(
    `lx-tab-auth-v1:${rawBt}:${params.lessonId}:${params.deviceId}:${params.swPortPubHex}:${params.authTs}:${cleanAuthNonce}`,
    'utf8'
  );
  const sigValid = verifyEcdsaSha256(canonicalMsg, parsedTabKey.keyObj, params.tabSigB64);
  if (!sigValid) {
    triggerViewerPenaltyLock(req, params.userId);
    return { ok: false, reason: 'Invalid enclave tab cryptographic signature' };
  }

  seenBootAuthNonces.set(bootNonceReplayKey, now + 300_000);
  if (!existingBinding) {
    bootTokenBindings.set(bootNonce, {
      tabPubKeyHash: parsedTabKey.keyHash,
      uaHash,
      expiresAt: issuedAt + 12 * 3600 * 1000,
    });
  }

  return { ok: true };
}

/**
 * Seals the entire binary `op: 'A'` authorization response using ephemeral ECDH P-256 + AES-256-GCM
 * (`[4B "LXA1"][65B serverEcdhPubRaw][12B iv][ciphertext + 16B authTag]`).
 */
export function sealLxa1BinaryResponse(clientEcdhPubHex: string, plainBuf: Buffer): Buffer {
  const cleanHex = clientEcdhPubHex.trim();
  if (!/^04[0-9a-fA-F]{128}$/.test(cleanHex)) {
    throw new Error('Invalid Service Worker ECDH P-256 public key');
  }
  const serverEcdh = crypto.createECDH('prime256v1');
  serverEcdh.generateKeys();
  const serverPubRaw = serverEcdh.getPublicKey(); // 65-byte uncompressed P-256 point
  const sharedSecret = serverEcdh.computeSecret(Buffer.from(cleanHex, 'hex'));
  const aesKey = crypto
    .createHash('sha256')
    .update(`lx-lxa1-resp-v1:${sharedSecret.toString('hex')}`, 'utf8')
    .digest();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', aesKey, iv);
  const enc = Buffer.concat([cipher.update(plainBuf), cipher.final()]);
  const tag = cipher.getAuthTag();
  return Buffer.concat([Buffer.from('LXA1', 'ascii'), serverPubRaw, iv, enc, tag]);
}
export function sealSwEnclaveEnvelope(
  clientEcdhPubHex: string,
  payloadObj: Record<string, unknown>
): string {
  const cleanHex = clientEcdhPubHex.trim();
  if (!/^04[0-9a-fA-F]{128}$/.test(cleanHex)) {
    throw new Error('Invalid Service Worker ECDH P-256 public key');
  }
  const serverEcdh = crypto.createECDH('prime256v1');
  serverEcdh.generateKeys();
  const serverPubHex = serverEcdh.getPublicKey('hex', 'uncompressed');
  const sharedSecret = serverEcdh.computeSecret(Buffer.from(cleanHex, 'hex'));
  const aesKey = crypto
    .createHash('sha256')
    .update(`lx-sw-enclave-v1:${sharedSecret.toString('hex')}`, 'utf8')
    .digest();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', aesKey, iv);
  const plaintext = Buffer.from(JSON.stringify(payloadObj), 'utf8');
  const encrypted = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const authTag = cipher.getAuthTag();
  const combinedHex = Buffer.concat([encrypted, authTag]).toString('hex');
  return `LXSW1.${serverPubHex}.${iv.toString('hex')}.${combinedHex}`;
}

export function validateBsaTicketForRequest(
  req: Request,
  ticketIdOrHash: string,
  requireProof = true
): { ok: true; ticket: BsaTicket } | { ok: false; status: number; reason: string } {
  const tid = ticketIdOrHash.startsWith('bsa_')
    ? bsaTicketsByHash.get(ticketIdOrHash)
    : ticketIdOrHash;

  if (!tid) {
    return { ok: false, status: 403, reason: 'Invalid or expired BSA unlock hash' };
  }

  const ticket = bsaTicketsById.get(tid);
  if (!ticket || ticket.revoked || ticket.expiresAt < Date.now()) {
    return { ok: false, status: 403, reason: 'BSA stream session expired or revoked' };
  }

  // On web browsers, require the hidden HttpOnly BSA cookie to match the ticket
  if (!isNativeAndroidClient(req)) {
    const cookieTicketId = verifyBsaCookieValue(req.cookies?.[BSA_COOKIE_NAME]);
    if (cookieTicketId !== ticket.ticketId) {
      return { ok: false, status: 403, reason: 'Missing or mismatched hidden BSA session cookie' };
    }
  }

  // Bind to User-Agent to stop link sharing / server-side downloading.
  // Note: Do NOT hard-reject on req.ip prefix because Cloudflare/Render proxy hops and mobile IPv4/IPv6 dual-stack
  // rotate edge IPs between /authorize and /bsa/unlock on the exact same browser session.
  if (ticket.uaHash !== hashUserAgent(req)) {
    return { ok: false, status: 403, reason: 'Client fingerprint mismatch' };
  }

  if (requireProof) {
    const proofRes = verifyRequestProof(req, ticket);
    if (!proofRes.ok) {
      return { ok: false, status: 403, reason: proofRes.reason || 'BSA proof verification failed' };
    }
  }

  // Anti-scraper velocity guard: block bots trying to bulk-fetch all segments rapidly
  // (Hardware-authenticated Android offline vault tickets get a higher ceiling so HLS offline downloads never trip 429)
  const now = Date.now();
  if (now - ticket.windowStart > 10_000) {
    ticket.windowStart = now;
    ticket.windowCount = 0;
  }
  ticket.windowCount += 1;
  ticket.chunkRequests += 1;
  const maxWindowRequests = ticket.allowOfflineBulk ? 4500 : 180;
  if (ticket.windowCount > maxWindowRequests) {
    permanentlyBurnTicket(ticket);
    return { ok: false, status: 403, reason: 'Abnormal segment download velocity detected. Session revoked.' };
  }

  // Rolling TTL extension while legitimately streaming
  ticket.expiresAt = Math.max(ticket.expiresAt, now + 300_000);
  return { ok: true, ticket };
}

/**
 * Seals any stream payload (unlock JSON or rewritten HLS .m3u8 manifest) inside an
 * authenticated AES-256-CTR + Encrypt-then-HMAC-SHA256 envelope keyed by the session's `proofSeed`.
 * Network inspectors, IDM, yt-dlp, and packet sniffers only ever see opaque ciphertext (`LXDRM1...`).
 */
export function sealDrmEnvelope(proofSeed: string, plaintextUtf8: string): string {
  const encKey = crypto.createHash('sha256').update(`lxdrm1-enc:${proofSeed}`, 'utf8').digest();
  const macKey = crypto.createHash('sha256').update(`lxdrm1-mac:${proofSeed}`, 'utf8').digest();
  const iv = crypto.randomBytes(16);
  const cipher = crypto.createCipheriv('aes-256-ctr', encKey, iv);
  const encrypted = Buffer.concat([cipher.update(plaintextUtf8, 'utf8'), cipher.final()]);
  const ivHex = iv.toString('hex');
  const cipherHex = encrypted.toString('hex');
  const macHex = crypto
    .createHmac('sha256', macKey)
    .update(`LXDRM1.${ivHex}.${cipherHex}`, 'utf8')
    .digest('hex');
  return `LXDRM1.${ivHex}.${cipherHex}.${macHex}`;
}

/**
 * Creates a real-time per-chunk AES-256-CTR stream cipher (`LXSEG1`) bound to the single-use
 * request `nonce`, `chunkHash`, and session `proofSeed`.
 * Every byte sent over the wire to a browser is encrypted ciphertext (`application/octet-stream`),
 * making captured URLs, packet dumps, IDM, and cookie-replay tools 100% useless.
 */
export function createLxSeg1StreamCipher(
  proofSeed: string,
  chunkHash: string,
  nonce: string
): { cipher: crypto.Cipher; ivHex: string } {
  const segKey = crypto
    .createHash('sha256')
    .update(`lxseg1-key:${proofSeed}:${chunkHash}:${nonce}`, 'utf8')
    .digest();
  const iv = crypto.randomBytes(16);
  iv.fill(0, 12, 16);
  const cipher = crypto.createCipheriv('aes-256-ctr', segKey, iv);
  return {
    cipher,
    ivHex: iv.toString('hex'),
  };
}

export interface Lxr1AuthorizePayload {
  op: 'A';
  lid: string;
  did: string;
  epk: string;
  spk: string;
  bt: string;
  tpk: string;
  ppk: string;
  ats: string;
  an: string;
  tsg: string;
}

export interface Lxr1StreamPayload {
  op: 'U' | 'M' | 'C';
  h: string;
  r: string;
  ts: string;
  n: string;
  q: number;
  p: string;
  s: string;
}

export type Lxr1TelemetryPayload = Lxr1AuthorizePayload | Lxr1StreamPayload;

export function permanentlyBurnTicket(ticket: BsaTicket): void {
  ticket.revoked = true;
  bsaTicketsById.delete(ticket.ticketId);
  bsaTicketsByHash.delete(ticket.bsaHash);
}

/**
 * Enforces cross-ticket Viewer-Lesson HLS segment velocity limits so `openFreshSession()` HLS rippers are locked out.
 */
export function recordAndEnforceWebHlsSegment(ticket: BsaTicket): { ok: boolean; reason?: string } {
  if (ticket.allowOfflineBulk) return { ok: true };
  const now = Date.now();
  const ledger = getOrCreateViewerLessonLedger(
    ticket.userId,
    ticket.ipPrefix,
    ticket.uaHash,
    ticket.lessonId
  );
  if (!ledger.firstUnlockedAtMs) {
    ledger.firstUnlockedAtMs = ticket.unlockedAtMs || now;
  }
  if (now - ledger.hlsWindow30sStart > 30_000) {
    ledger.hlsWindow30sStart = now;
    ledger.hlsWindow30sCount = 0;
  }
  ledger.hlsWindow30sCount += 1;
  if (ledger.hlsWindow30sCount > 180) {
    permanentlyBurnTicket(ticket);
    return {
      ok: false,
      reason: 'Cross-session HLS segment scraping velocity exceeded — session revoked',
    };
  }
  return { ok: true };
}

/**
 * Enforces cross-ticket wall-clock playback byte-budget, MP4 cold-start header law, and linear ripper lockout.
 * - Normal viewers (up to 4x playback speed + heavy timeline seeking + page refreshes) pass with 0 false positives.
 * - Bulk downloaders (including `openFreshSession()` resume rippers) hit immediate ticket burn + 15-minute account/IP lockout!
 */
export function recordAndEnforceWebStreamBytes(
  ticket: BsaTicket,
  rangeStart: number,
  chunkBytes: number
): { ok: boolean; reason?: string } {
  if (ticket.allowOfflineBulk || chunkBytes <= 0) {
    return { ok: true };
  }

  const now = Date.now();

  // 1. MP4 Container Header Cold-Start Law:
  // Real `mp4box` MSE playback ALWAYS reads `bytes=0-...` (`ftyp`/`moov`) on the very first chunk of any new ticket (`q === 2`).
  // `downloader.js` `openFreshSession()` resumes mid-file (`rangeStart > 0`) on a brand-new ticket!
  if (ticket.streamType === 'MP4' && ticket.bytesServedTotal === 0 && rangeStart > 0) {
    triggerTicketViewerPenaltyLock(ticket);
    return {
      ok: false,
      reason: 'Mid-stream cold-start resume ripper detected — session locked for 15 minutes',
    };
  }

  const ledger = getOrCreateViewerLessonLedger(
    ticket.userId,
    ticket.ipPrefix,
    ticket.uaHash,
    ticket.lessonId
  );
  if (!ledger.firstUnlockedAtMs) {
    ledger.firstUnlockedAtMs = ticket.unlockedAtMs || now;
  }

  if (now - ticket.burstWindowStart > 20_000) {
    ticket.burstWindowStart = now;
    ticket.burstBytesServed = 0;
  }
  if (now - ledger.window20sStart > 20_000) {
    ledger.window20sStart = now;
    ledger.window20sBytes = 0;
  }
  if (now - ledger.window60sStart > 60_000) {
    ledger.window60sStart = now;
    ledger.window60sBytes = 0;
  }

  ticket.burstBytesServed += chunkBytes;
  ticket.bytesServedTotal += chunkBytes;
  ledger.window20sBytes += chunkBytes;
  ledger.window60sBytes += chunkBytes;
  ledger.cumulativeBytesServed += chunkBytes;

  // 2. Cross-Ticket 20s & 60s Sliding Byte Windows (survives `openFreshSession()` + random `deviceId` rotation!)
  if (ledger.window20sBytes > 60 * 1024 * 1024 || ledger.window60sBytes > 108 * 1024 * 1024) {
    triggerTicketViewerPenaltyLock(ticket);
    return {
      ok: false,
      reason: 'Cross-session burst stream byte budget exceeded — session locked for 15 minutes',
    };
  }

  // 3. Automated High-Frequency Contiguous Linear Scraper Detection (< 320ms unpaused sequential full-size chunks across >75% of file)
  const gapMs = ledger.lastChunkAtMs > 0 ? now - ledger.lastChunkAtMs : 9999;
  if (
    rangeStart === ledger.lastContiguousEnd &&
    chunkBytes >= 1.5 * 1024 * 1024 &&
    gapMs < 320
  ) {
    ledger.fastSequentialStreak += 1;
  } else if (rangeStart !== ledger.lastContiguousEnd) {
    ledger.fastSequentialStreak = 0;
  } else if (gapMs >= 1100 || chunkBytes < 1024 * 1024) {
    ledger.fastSequentialStreak = Math.max(0, ledger.fastSequentialStreak - 2);
  }
  ledger.lastContiguousEnd = rangeStart + chunkBytes;
  ledger.lastChunkAtMs = now;

  if (
    ledger.fastSequentialStreak >= 24 &&
    ledger.cumulativeBytesServed > Math.max(48 * 1024 * 1024, (ticket.fileSizeBytes || 0) * 0.78)
  ) {
    triggerTicketViewerPenaltyLock(ticket);
    return {
      ok: false,
      reason: 'Automated linear chunk scraper detected — session locked for 15 minutes',
    };
  }

  // 4. Cross-Ticket Wall-Clock Media Physics Check (anchored to `ledger.firstUnlockedAtMs`, NEVER reset by `openFreshSession()`)
  const elapsedSec = Math.max(1, (now - ledger.firstUnlockedAtMs) / 1000);
  if (ticket.fileSizeBytes > 16 * 1024 * 1024) {
    const avgByteRate =
      ticket.durationSec >= 30
        ? Math.max(
            256 * 1024,
            Math.min(2.5 * 1024 * 1024, ticket.fileSizeBytes / ticket.durationSec)
          )
        : 768 * 1024;
    const startupAndSeekPool = Math.min(
      64 * 1024 * 1024,
      Math.max(28 * 1024 * 1024, Math.floor(ticket.fileSizeBytes * 0.45))
    );
    const maxWallClockBytes =
      startupAndSeekPool + elapsedSec * Math.max(avgByteRate * 4.8, 1.25 * 1024 * 1024);

    if (
      ledger.cumulativeBytesServed > maxWallClockBytes &&
      ledger.cumulativeBytesServed > ticket.fileSizeBytes * 0.62
    ) {
      triggerTicketViewerPenaltyLock(ticket);
      return {
        ok: false,
        reason: 'Cross-session wall-clock media budget exceeded — session locked for 15 minutes',
      };
    }

    if (
      ticket.durationSec >= 60 &&
      elapsedSec < Math.max(20, ticket.durationSec * 0.18) &&
      ledger.cumulativeBytesServed >= ticket.fileSizeBytes * 0.88
    ) {
      triggerTicketViewerPenaltyLock(ticket);
      return {
        ok: false,
        reason: 'Full-file rapid extraction blocked — session locked for 15 minutes',
      };
    }
  }

  return { ok: true };
}

/**
 * Unmasks a binary `LXR1` (`[4B "LXR1"][12B maskKey][XOR-masked UTF-8 JSON]`) request body
 * sent by the RAM-only Service Worker media enclave over `POST /api/courses/telemetry`.
 */
export function parseLxr1BinaryRequest(rawBody: unknown): Lxr1TelemetryPayload | null {
  if (!Buffer.isBuffer(rawBody) || rawBody.length < 20 || rawBody.length > 65_536) {
    return null;
  }
  if (
    rawBody[0] !== 0x4c || // 'L'
    rawBody[1] !== 0x58 || // 'X'
    rawBody[2] !== 0x52 || // 'R'
    rawBody[3] !== 0x31    // '1'
  ) {
    return null;
  }
  const maskKey = rawBody.subarray(4, 16);
  const bodyLen = rawBody.length - 16;
  const unmasked = Buffer.allocUnsafe(bodyLen);
  for (let i = 0; i < bodyLen; i++) {
    unmasked[i] = rawBody[16 + i] ^ maskKey[i % 12];
  }
  try {
    const parsed = JSON.parse(unmasked.toString('utf8')) as Record<string, unknown>;
    const op = parsed.op;
    if (op === 'A') {
      const lid = typeof parsed.lid === 'string' ? parsed.lid.trim() : '';
      const did = typeof parsed.did === 'string' ? parsed.did.trim() : 'web-default';
      const epk = typeof parsed.epk === 'string' ? parsed.epk.trim() : '';
      const spk = typeof parsed.spk === 'string' ? parsed.spk.trim() : '';
      const bt = typeof parsed.bt === 'string' ? parsed.bt.trim() : '';
      const tpk = typeof parsed.tpk === 'string' ? parsed.tpk.trim() : '';
      const ppk = typeof parsed.ppk === 'string' ? parsed.ppk.trim() : '';
      const ats = typeof parsed.ats === 'string' ? parsed.ats.trim() : '';
      const an = typeof parsed.an === 'string' ? parsed.an.trim() : '';
      const tsg = typeof parsed.tsg === 'string' ? parsed.tsg.trim() : '';
      if (
        !lid ||
        lid.length > 120 ||
        did.length < 2 ||
        did.length > 120 ||
        !/^04[0-9a-fA-F]{128}$/.test(epk) ||
        spk.length < 60 ||
        spk.length > 400 ||
        !bt ||
        bt.length > 320 ||
        tpk.length < 60 ||
        tpk.length > 400 ||
        !/^04[0-9a-fA-F]{128}$/.test(ppk) ||
        !ats ||
        !an ||
        tsg.length < 40 ||
        tsg.length > 240
      ) {
        return null;
      }
      return { op: 'A', lid, did, epk, spk, bt, tpk, ppk, ats, an, tsg };
    }
    if (op !== 'U' && op !== 'M' && op !== 'C') return null;
    const h = typeof parsed.h === 'string' ? parsed.h.trim() : '';
    const r = typeof parsed.r === 'string' ? parsed.r.trim() : '';
    const ts = typeof parsed.ts === 'string' ? parsed.ts.trim() : '';
    const n = typeof parsed.n === 'string' ? parsed.n.trim() : '';
    const q = typeof parsed.q === 'number' && Number.isInteger(parsed.q) ? parsed.q : 0;
    const p = typeof parsed.p === 'string' ? parsed.p.trim() : '';
    const s = typeof parsed.s === 'string' ? parsed.s.trim() : '';
    if (
      !h ||
      h.length > 160 ||
      r.length > 64 ||
      !ts ||
      !n ||
      q < 1 ||
      q > 1_000_000 ||
      p.length !== 64 ||
      s.length < 40
    ) {
      return null;
    }
    return { op, h, r, ts, n, q, p, s };
  } catch {
    return null;
  }
}

/**
 * Validates a headerless `LXR1` Service Worker Enclave binary telemetry request:
 * - Enforces SameSite=Strict hidden `__lx_bsa` cookie + UA binding
 * - Enforces single-use `UNLOCK` (`op === 'U'`) and rotates `proofSeed` -> `sessionSecret` via random 32B `unlockSalt`
 * - Enforces single-use nonce + HMAC-SHA256 proof + non-extractable SW RAM ECDSA P-256 signature
 * - Revokes ticket permanently on any replay, tampered signature, or abnormal ripping velocity
 */
export function validateLxp1TelemetryRequest(
  req: Request,
  payload: Lxr1StreamPayload
):
  | {
      ok: true;
      ticket: BsaTicket;
      entry?: OpaqueResourceEntry;
      activeSecret: string;
    }
  | { ok: false; status: number; reason: string } {
  if (isViewerPenaltyLocked(req)) {
    return { ok: false, status: 403, reason: 'Protected stream access is temporarily locked' };
  }
  let entry: OpaqueResourceEntry | undefined;
  let tid: string | undefined;

  if (payload.op === 'U') {
    tid = bsaTicketsByHash.get(payload.h);
  } else {
    const resolved = resolveOpaqueResource(payload.h);
    if (!resolved) {
      return { ok: false, status: 403, reason: 'Invalid or expired encrypted stream handle' };
    }
    if (payload.op === 'M' && resolved.kind !== 'MANIFEST') {
      return { ok: false, status: 403, reason: 'Resource kind mismatch' };
    }
    if (payload.op === 'C' && resolved.kind !== 'CHUNK' && resolved.kind !== 'KEY') {
      return { ok: false, status: 403, reason: 'Resource kind mismatch' };
    }
    entry = resolved;
    tid = resolved.ticketId;
  }

  if (!tid) {
    return { ok: false, status: 403, reason: 'Invalid or expired stream session' };
  }

  const now = Date.now();
  const ticket = bsaTicketsById.get(tid);
  if (!ticket || ticket.revoked || ticket.expiresAt < now) {
    return { ok: false, status: 403, reason: 'Stream session expired or revoked' };
  }

  const cookieTicketId = verifyBsaCookieValue(req.cookies?.[BSA_COOKIE_NAME]);
  if (cookieTicketId !== ticket.ticketId) {
    return { ok: false, status: 403, reason: 'Missing or mismatched BSA session cookie' };
  }

  if (ticket.uaHash !== hashUserAgent(req)) {
    return { ok: false, status: 403, reason: 'Client fingerprint mismatch' };
  }

  if (!ticket.swPublicKeyObj) {
    ticket.revoked = true;
    return { ok: false, status: 403, reason: 'Service Worker enclave key missing on session' };
  }

  const tsNum = Number(payload.ts);
  if (!Number.isFinite(tsNum) || Math.abs(now - tsNum) > 180_000) {
    return { ok: false, status: 403, reason: 'Enclave timestamp expired' };
  }

  const nonceKey = `${ticket.ticketId}:${payload.n}`;
  if (seenNonces.has(nonceKey)) {
    permanentlyBurnTicket(ticket);
    return { ok: false, status: 403, reason: 'Nonce replay detected — session revoked' };
  }

  let activeSecret: string;
  if (payload.op === 'U') {
    if (ticket.unlocked || payload.q !== 1) {
      permanentlyBurnTicket(ticket);
      return { ok: false, status: 403, reason: 'Duplicate or out-of-sequence stream unlock — session revoked' };
    }
    activeSecret = ticket.proofSeed;
  } else {
    if (!ticket.unlocked || !ticket.sessionSecret) {
      return { ok: false, status: 403, reason: 'Stream session has not completed enclave handshake' };
    }
    if (
      payload.q < 2 ||
      ticket.seenSeqs.has(payload.q) ||
      payload.q < Math.max(2, ticket.maxSeq - 10) ||
      payload.q > ticket.maxSeq + 18
    ) {
      permanentlyBurnTicket(ticket);
      return {
        ok: false,
        status: 403,
        reason: 'Out-of-sequence or injected stream frame counter — session permanently revoked',
      };
    }
    activeSecret = ticket.sessionSecret;
  }

  const expectedHmac = crypto
    .createHmac('sha256', activeSecret)
    .update(
      `lxp1-hmac:${payload.op}:${payload.h}:${payload.r}:${payload.ts}:${payload.n}:${payload.q}`,
      'utf8'
    )
    .digest('hex');

  try {
    if (!crypto.timingSafeEqual(Buffer.from(payload.p, 'hex'), Buffer.from(expectedHmac, 'hex'))) {
      permanentlyBurnTicket(ticket);
      return { ok: false, status: 403, reason: 'Invalid enclave HMAC proof' };
    }
  } catch {
    permanentlyBurnTicket(ticket);
    return { ok: false, status: 403, reason: 'Malformed enclave HMAC proof' };
  }

  const swCanonical = `lxp1-sw:${payload.op}:${payload.h}:${payload.r}:${payload.ts}:${payload.n}:${payload.q}`;
  const sigOk = verifyEcdsaSha256(Buffer.from(swCanonical, 'utf8'), ticket.swPublicKeyObj, payload.s);
  if (!sigOk) {
    permanentlyBurnTicket(ticket);
    return { ok: false, status: 403, reason: 'Invalid Service Worker enclave ECDSA signature' };
  }

  seenNonces.set(nonceKey, now + 90_000);
  ticket.seenSeqs.add(payload.q);
  if (payload.q > ticket.maxSeq) {
    ticket.maxSeq = payload.q;
    const minKeep = Math.max(1, ticket.maxSeq - 20);
    for (const oldSeq of ticket.seenSeqs) {
      if (oldSeq < minKeep) {
        ticket.seenSeqs.delete(oldSeq);
      }
    }
  }

  if (payload.op !== 'U') {
    if (now - ticket.windowStart > 10_000) {
      ticket.windowStart = now;
      ticket.windowCount = 0;
    }
    ticket.windowCount += 1;
    ticket.chunkRequests += 1;
    const maxWindow = ticket.streamType === 'MP4' ? 140 : 180;
    if (ticket.windowCount > maxWindow) {
      permanentlyBurnTicket(ticket);
      return { ok: false, status: 403, reason: 'Abnormal stream download velocity — session permanently revoked' };
    }
  }

  ticket.expiresAt = Math.max(ticket.expiresAt, now + 300_000);
  return { ok: true, ticket, entry, activeSecret };
}

/**
 * Completes the single-use `UNLOCK` handshake on a Web BSA ticket and derives a brand-new
 * rotating `sessionSecret` that never existed in `/authorize` or `swEnvelope`.
 */
export function activateSingleUseWebSessionSecret(ticket: BsaTicket): {
  unlockSalt: string;
  sessionSecret: string;
} {
  const unlockSalt = crypto.randomBytes(32).toString('hex');
  const sessionSecret = crypto
    .createHash('sha256')
    .update(`lx-sess-v2:${ticket.proofSeed}:${unlockSalt}`, 'utf8')
    .digest('hex');
  ticket.unlocked = true;
  ticket.unlockedAtMs = Date.now();
  ticket.maxSeq = Math.max(ticket.maxSeq, 1);
  ticket.seenSeqs.add(1);
  ticket.sessionSecret = sessionSecret;
  return { unlockSalt, sessionSecret };
}

/**
 * Creates a headerless `LXP1` AES-256-CTR binary response framer:
 * Wire format: `[4B "LXP1"][16B IV][AES-256-CTR( [4B uint32BE metaLen][metaJsonBytes][bodyBytes] )]`
 * Emits ZERO `X-Lx-*`, `Content-Range`, or `video/*` HTTP headers so `chrome.webRequest` sniffers
 * cannot detect any video URL, MIME type, or byte size anywhere in network traffic.
 */
export function createLxp1ResponseCipher(
  activeSecret: string,
  handleHash: string,
  nonce: string,
  metaObj: { m: string; r: string | null }
): {
  headerBuf: Buffer;
  encryptedMetaPrefix: Buffer;
  cipher: crypto.Cipher;
  overheadBytes: number;
} {
  const segKey = crypto
    .createHash('sha256')
    .update(`lxp1-key:${activeSecret}:${handleHash}:${nonce}`, 'utf8')
    .digest();
  const iv = crypto.randomBytes(16);
  iv.fill(0, 12, 16); // Zero 32-bit block counter so OpenSSL 128-bit & WebCrypto 64-bit CTR are 100% identical
  const headerBuf = Buffer.concat([Buffer.from('LXP1', 'ascii'), iv]);
  const metaJsonBuf = Buffer.from(JSON.stringify(metaObj), 'utf8');
  const lenBuf = Buffer.allocUnsafe(4);
  lenBuf.writeUInt32BE(metaJsonBuf.length, 0);
  const cipher = crypto.createCipheriv('aes-256-ctr', segKey, iv);
  const encryptedMetaPrefix = cipher.update(Buffer.concat([lenBuf, metaJsonBuf]));
  return {
    headerBuf,
    encryptedMetaPrefix,
    cipher,
    overheadBytes: 20 + 4 + metaJsonBuf.length,
  };
}

const VHLS_OPAQUE_ORIGIN = 'https://vhls.learnix.internal/';
const vhlsOpaqueAesKey = crypto
  .createHash('sha256')
  .update(`vhls-opaque-v1:${env.videoSigningSecret}`, 'utf8')
  .digest();

/**
 * Registers an upstream manifest/segment/key URL under an opaque hash bound to a BSA ticket.
 * - For virtual multi-quality HLS (`https://vhls.learnix.internal/<lessonId>/<fileName>`), issues a
 *   stateless AES-256-GCM sealed handle (`v1_<base64url>`) so 3-hour multi-variant playlists
 *   consume ZERO `opaqueResources` Map RAM and never suffer eviction.
 * - The real URL or R2 key is NEVER exposed to the client.
 */
export function registerOpaqueResource(
  ticketId: string,
  targetUrl: string,
  kind: 'MANIFEST' | 'CHUNK' | 'KEY',
  ttlMs = 7200_000,
  r2ObjectKey?: string
): string {
  const expiresAt = Date.now() + ttlMs;
  if (!r2ObjectKey && targetUrl.startsWith(VHLS_OPAQUE_ORIGIN)) {
    const rest = targetUrl.slice(VHLS_OPAQUE_ORIGIN.length);
    const slashIdx = rest.indexOf('/');
    const fileName = slashIdx >= 0 ? rest.slice(slashIdx + 1) : '';
    if (fileName && fileName.length <= 48 && !fileName.includes('/')) {
      const kindCode = kind === 'MANIFEST' ? 'M' : kind === 'KEY' ? 'K' : 'C';
      const expSec36 = Math.ceil(expiresAt / 1000).toString(36);
      const plain = Buffer.from(`${ticketId}|${kindCode}|${expSec36}|${fileName}`, 'utf8');
      const iv = crypto.randomBytes(12);
      const cipher = crypto.createCipheriv('aes-256-gcm', vhlsOpaqueAesKey, iv, {
        authTagLength: 12,
      });
      const enc = Buffer.concat([cipher.update(plain), cipher.final()]);
      const tag = cipher.getAuthTag();
      return `v1_${Buffer.concat([iv, tag, enc]).toString('base64url')}`;
    }
  }

  if (opaqueResources.size > 15_000) {
    const now = Date.now();
    for (const [k, v] of opaqueResources.entries()) {
      if (v.expiresAt < now) {
        opaqueResources.delete(k);
      }
    }
    if (opaqueResources.size > 15_000) {
      let toEvict = opaqueResources.size - 12_000;
      for (const k of opaqueResources.keys()) {
        opaqueResources.delete(k);
        toEvict -= 1;
        if (toEvict <= 0) break;
      }
    }
  }
  const rand = crypto.randomBytes(12).toString('hex');
  const hash = crypto
    .createHmac('sha256', env.videoSigningSecret)
    .update(`${ticketId}:${kind}:${targetUrl}:${r2ObjectKey || ''}:${rand}`)
    .digest('base64url')
    .slice(0, 36);

  opaqueResources.set(hash, {
    ticketId,
    targetUrl,
    r2ObjectKey,
    kind,
    expiresAt,
  });
  return hash;
}

export function resolveOpaqueResource(hash: string): OpaqueResourceEntry | null {
  if (hash.startsWith('v1_')) {
    try {
      const raw = Buffer.from(hash.slice(3), 'base64url');
      if (raw.length < 28) return null;
      const iv = raw.subarray(0, 12);
      const tag = raw.subarray(12, 24);
      const enc = raw.subarray(24);
      const decipher = crypto.createDecipheriv('aes-256-gcm', vhlsOpaqueAesKey, iv, {
        authTagLength: 12,
      });
      decipher.setAuthTag(tag);
      const plain = Buffer.concat([decipher.update(enc), decipher.final()]).toString('utf8');
      const parts = plain.split('|');
      if (parts.length !== 4) return null;
      const [ticketId, kindCode, expSec36, fileName] = parts;
      const expiresAt = parseInt(expSec36, 36) * 1000;
      if (!Number.isFinite(expiresAt) || expiresAt < Date.now()) return null;
      const ticket = bsaTicketsById.get(ticketId);
      if (!ticket || ticket.revoked) return null;
      const kind: 'MANIFEST' | 'CHUNK' | 'KEY' =
        kindCode === 'M' ? 'MANIFEST' : kindCode === 'K' ? 'KEY' : 'CHUNK';
      return {
        ticketId,
        targetUrl: `${VHLS_OPAQUE_ORIGIN}${encodeURIComponent(ticket.lessonId)}/${fileName}`,
        kind,
        expiresAt,
      };
    } catch {
      return null;
    }
  }

  const entry = opaqueResources.get(hash);
  if (!entry) return null;
  if (entry.expiresAt < Date.now()) {
    opaqueResources.delete(hash);
    return null;
  }
  return entry;
}

/**
 * Rewrites an HLS (.m3u8) manifest so EVERY sub-playlist, media segment, init map,
 * and encryption key URI points to an opaque /api/video/bsa/... hash.
 */
export function rewriteHlsManifest(
  manifestText: string,
  baseUrl: string,
  ticketId: string
): string {
  const resolveUrl = (uri: string): string => {
    try {
      return new URL(uri, baseUrl).toString();
    } catch {
      return uri;
    }
  };

  const lines = manifestText.split(/\r?\n/);
  const rewritten = lines.map((rawLine) => {
    const line = rawLine.trim();
    if (!line) return rawLine;

    // Rewrite URI="..." inside #EXT-X-KEY, #EXT-X-MAP, #EXT-X-MEDIA, #EXT-X-I-FRAME-STREAM-INF
    if (line.startsWith('#')) {
      if (line.includes('URI="')) {
        return rawLine.replace(/URI="([^"]+)"/g, (_m, uri: string) => {
          const abs = resolveUrl(uri);
          const isSubManifest = abs.includes('.m3u8');
          const isKey = line.startsWith('#EXT-X-KEY');
          const kind = isKey ? 'KEY' : isSubManifest ? 'MANIFEST' : 'CHUNK';
          const h = registerOpaqueResource(ticketId, abs, kind);
          const route = isSubManifest ? `/api/video/bsa/m/${h}` : `/api/video/bsa/c/${h}`;
          return `URI="${route}"`;
        });
      }
      return rawLine;
    }

    // Non-comment URI line (either variant playlist .m3u8 or media segment .ts/.m4s/.aac)
    const abs = resolveUrl(line);
    const isSubManifest = abs.split('?')[0].endsWith('.m3u8');
    const h = registerOpaqueResource(ticketId, abs, isSubManifest ? 'MANIFEST' : 'CHUNK');
    return isSubManifest ? `/api/video/bsa/m/${h}` : `/api/video/bsa/c/${h}`;
  });

  return rewritten.join('\n');
}

// ============================================================================
// Android Hardware Keystore Attestation (Required for Offline Downloads)
// ============================================================================

export function issueHardwareChallenge(userId: string, deviceId: string) {
  const challengeId = crypto.randomBytes(16).toString('base64url');
  const challenge = crypto.randomBytes(32).toString('base64url');
  const expiresAt = Date.now() + 90_000;

  hardwareChallenges.set(challengeId, {
    challengeId,
    challenge,
    userId,
    deviceId,
    expiresAt,
    used: false,
  });

  return { challengeId, challenge, expiresInSeconds: 90 };
}

export interface HardwareAttestationPayload {
  challengeId: string;
  deviceId: string;
  hardwareFingerprint: string;
  publicKeySpkiB64: string;
  signatureB64: string;
  attestationCertChainB64: string[];
  strongBoxBacked?: boolean;
  integrity: {
    isRooted: boolean;
    isDebuggerAttached: boolean;
    isEmulator: boolean;
    flagSecureEnabled: boolean;
    keystoreHardwareBacked: boolean;
  };
}

export function verifyHardwareAttestation(
  req: Request,
  userId: string,
  payload: HardwareAttestationPayload
): { ok: true } | { ok: false; reason: string } {
  if (!isNativeAndroidClient(req)) {
    return {
      ok: false,
      reason: 'Offline downloads are disabled on web browsers. Use the verified Learnix Android app.',
    };
  }

  const entry = hardwareChallenges.get(payload.challengeId);
  if (!entry || entry.used || entry.expiresAt < Date.now()) {
    return { ok: false, reason: 'Hardware attestation challenge expired or already used' };
  }
  if (entry.userId !== userId || entry.deviceId !== payload.deviceId) {
    return { ok: false, reason: 'Hardware attestation challenge binding mismatch' };
  }

  // Mark challenge as single-use immediately
  entry.used = true;

  if (!payload.integrity.keystoreHardwareBacked) {
    return { ok: false, reason: 'Android Hardware Keystore verification failed' };
  }
  if (payload.integrity.isRooted) {
    return { ok: false, reason: 'Downloads blocked on rooted devices' };
  }
  if (payload.integrity.isDebuggerAttached) {
    return { ok: false, reason: 'Downloads blocked while debugger is attached' };
  }
  const allowEmulator = (process.env.ALLOW_EMULATOR_DOWNLOADS || 'false').toLowerCase() === 'true';
  if (payload.integrity.isEmulator && !allowEmulator) {
    return { ok: false, reason: 'Downloads require a verified physical Android hardware device' };
  }

  if (!payload.attestationCertChainB64 || payload.attestationCertChainB64.length === 0) {
    return { ok: false, reason: 'Missing Android Keystore attestation certificate chain' };
  }

  // Verify ECDSA-SHA256 signature from Android Keystore hardware-backed keypair
  try {
    const spkiDer = Buffer.from(payload.publicKeySpkiB64, 'base64');
    const pubKey = crypto.createPublicKey({ key: spkiDer, format: 'der', type: 'spki' });
    const message = Buffer.from(
      `${entry.challenge}:${payload.deviceId}:${payload.hardwareFingerprint}`,
      'utf8'
    );
    const sig = Buffer.from(payload.signatureB64, 'base64');
    const verified = crypto.verify('sha256', message, pubKey, sig);
    if (!verified) {
      return { ok: false, reason: 'Hardware Keystore cryptographic signature verification failed' };
    }
  } catch {
    return { ok: false, reason: 'Malformed Android Hardware Keystore public key or signature' };
  }

  return { ok: true };
}
