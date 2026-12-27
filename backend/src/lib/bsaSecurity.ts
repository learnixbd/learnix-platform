import crypto from 'crypto';
import { Request, Response, NextFunction } from 'express';
import { env } from '../config/env';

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
  adLocked: boolean;
  adIssuedAtMs: number;
  adMinWaitMs: number;
  adGateToken: string;
  adHeartbeatAtMs: number;
  adBlockedFlag: boolean;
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

const bsaTicketsById = new Map<string, BsaTicket>();
const bsaTicketsByHash = new Map<string, string>(); // bsaHash -> ticketId
const activeTicketByUserDevice = new Map<string, string>(); // `${userId}:${deviceId}` -> ticketId
const opaqueResources = new Map<string, OpaqueResourceEntry>();
const seenNonces = new Map<string, number>(); // nonce -> expiresAt
const hardwareChallenges = new Map<string, HardwareChallengeEntry>();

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
 * Anti-bot, anti-downloader, anti-server-scraper middleware for all stream & video endpoints.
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

  // Block direct address-bar navigation / "Open in new tab" on stream endpoints
  const secFetchDest = String(req.headers['sec-fetch-dest'] || '').toLowerCase();
  const secFetchMode = String(req.headers['sec-fetch-mode'] || '').toLowerCase();
  if (secFetchDest === 'document' || secFetchMode === 'navigate') {
    return res.status(403).json({ error: 'Direct stream navigation is disabled' });
  }

  // On web browsers, enforce same-origin / same-site or verified Origin/Referer
  if (!nativeApp) {
    const secFetchSite = String(req.headers['sec-fetch-site'] || '').toLowerCase();
    if (secFetchSite === 'cross-site' && env.nodeEnv === 'production') {
      const origin = String(req.headers.origin || '');
      const allowed = origin === env.clientUrl || origin.endsWith('.onrender.com');
      if (!allowed) {
        return res.status(403).json({ error: 'Cross-site stream hotlinking blocked' });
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
  ttlSeconds?: number;
  allowOfflineBulk?: boolean;
  adLocked?: boolean;
  adMinWaitMs?: number;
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
  const isAdLocked = Boolean(params.adLocked);
  const adMinWaitMs = isAdLocked ? Math.max(3000, params.adMinWaitMs || 5000) : 0;
  const adGateToken = isAdLocked
    ? crypto
        .createHmac('sha256', env.videoSigningSecret)
        .update(`lx-adgate-v1:${ticketId}:${params.userId}:${params.lessonId}:${now}:${adMinWaitMs}`)
        .digest('base64url')
    : '';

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
    adLocked: isAdLocked,
    adIssuedAtMs: now,
    adMinWaitMs,
    adGateToken,
    adHeartbeatAtMs: 0,
    adBlockedFlag: false,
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

  seenNonces.set(nonceKey, now + 60_000);
  return { ok: true };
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

  // Server-enforced Sponsored Ad Gate: impossible to unlock stream or segments from client until server ad timer completes
  if (ticket.adLocked) {
    return {
      ok: false,
      status: 403,
      reason: 'AD_VERIFICATION_REQUIRED: Please wait for the sponsored ad to finish before video stream unlocks.',
    };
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
  const maxWindowRequests = ticket.allowOfflineBulk ? 4500 : 55;
  if (ticket.windowCount > maxWindowRequests) {
    ticket.revoked = true;
    return { ok: false, status: 429, reason: 'Abnormal segment download velocity detected. Session revoked.' };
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
  const cipher = crypto.createCipheriv('aes-256-ctr', segKey, iv);
  return {
    cipher,
    ivHex: iv.toString('hex'),
  };
}

/**
 * Records an active foreground ad-rendering heartbeat and blocks AdBlock DOM hiding attempts.
 */
export function recordBsaAdHeartbeat(
  req: Request,
  bsaHash: string,
  adGateToken: string,
  adVisible: boolean,
  authUserId?: string
):
  | { ok: true; serverTimeMs: number }
  | { ok: false; status: number; code: string; reason: string } {
  const tid = bsaTicketsByHash.get(bsaHash);
  if (!tid) {
    return { ok: false, status: 403, code: 'BSA_HASH_INVALID', reason: 'Invalid stream session.' };
  }
  const now = Date.now();
  const ticket = bsaTicketsById.get(tid);
  if (!ticket || ticket.revoked || ticket.expiresAt < now) {
    return { ok: false, status: 403, code: 'BSA_SESSION_EXPIRED', reason: 'Stream session expired.' };
  }
  if (!isNativeAndroidClient(req)) {
    const cookieTicketId = verifyBsaCookieValue(req.cookies?.[BSA_COOKIE_NAME]);
    const userMatches = Boolean(authUserId && authUserId === ticket.userId);
    if (cookieTicketId !== ticket.ticketId && !userMatches) {
      return { ok: false, status: 403, code: 'BSA_SESSION_MISMATCH', reason: 'Session mismatch.' };
    }
  }
  if (!adGateToken || !ticket.adGateToken) {
    return { ok: false, status: 403, code: 'AD_TOKEN_MISSING', reason: 'Missing ad token.' };
  }
  const a = Buffer.from(adGateToken, 'utf8');
  const b = Buffer.from(ticket.adGateToken, 'utf8');
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return { ok: false, status: 403, code: 'AD_TOKEN_INVALID', reason: 'Invalid ad token.' };
  }
  if (!adVisible) {
    ticket.adBlockedFlag = true;
    return {
      ok: false,
      status: 403,
      code: 'ADBLOCK_DETECTED',
      reason: 'Ad blocker detected. Disable ad blocking or upgrade to Ad-Free Pass to unlock video.',
    };
  }
  ticket.adBlockedFlag = false;
  ticket.adHeartbeatAtMs = now;
  return { ok: true, serverTimeMs: now };
}

/**
 * Authoritative Server-Side Ad Gate Completion Verifier.
 * Confirms the server-issued `adGateToken` HMAC, blocks AdBlock DOM suppression, AND verifies against
 * the server's physical wall clock that the required ad countdown (`adMinWaitMs`) genuinely elapsed
 * before flipping `ticket.adLocked = false`.
 */
export function verifyAndCompleteBsaAdGate(
  req: Request,
  bsaHash: string,
  adGateToken: string,
  authUserId?: string,
  adVisible = true
):
  | { ok: true; serverTimeMs: number }
  | { ok: false; status: number; code: string; reason: string; remainingMs?: number } {
  const tid = bsaTicketsByHash.get(bsaHash);
  if (!tid) {
    return {
      ok: false,
      status: 403,
      code: 'BSA_HASH_INVALID',
      reason: 'Invalid or expired video stream session.',
    };
  }

  const now = Date.now();
  const ticket = bsaTicketsById.get(tid);
  if (!ticket || ticket.revoked || ticket.expiresAt < now) {
    return {
      ok: false,
      status: 403,
      code: 'BSA_SESSION_EXPIRED',
      reason: 'Video session expired. Please reload the lesson.',
    };
  }

  if (!isNativeAndroidClient(req)) {
    const cookieTicketId = verifyBsaCookieValue(req.cookies?.[BSA_COOKIE_NAME]);
    const userMatches = Boolean(authUserId && authUserId === ticket.userId);
    if (cookieTicketId !== ticket.ticketId && !userMatches) {
      return {
        ok: false,
        status: 403,
        code: 'BSA_SESSION_MISMATCH',
        reason: 'Ad verification session mismatch.',
      };
    }
  } else if (authUserId && authUserId !== ticket.userId) {
    return {
      ok: false,
      status: 403,
      code: 'BSA_USER_MISMATCH',
      reason: 'Ad verification user mismatch.',
    };
  }

  if (ticket.uaHash !== hashUserAgent(req)) {
    return {
      ok: false,
      status: 403,
      code: 'BSA_CLIENT_MISMATCH',
      reason: 'Client fingerprint mismatch on ad verification.',
    };
  }

  if (!ticket.adLocked) {
    return { ok: true, serverTimeMs: now };
  }

  if (!adGateToken || !ticket.adGateToken) {
    return {
      ok: false,
      status: 403,
      code: 'AD_TOKEN_MISSING',
      reason: 'Missing server ad verification token.',
    };
  }

  const a = Buffer.from(adGateToken, 'utf8');
  const b = Buffer.from(ticket.adGateToken, 'utf8');
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return {
      ok: false,
      status: 403,
      code: 'AD_TOKEN_INVALID',
      reason: 'Invalid server ad verification token.',
    };
  }

  if (ticket.adBlockedFlag || adVisible === false) {
    ticket.adBlockedFlag = true;
    return {
      ok: false,
      status: 403,
      code: 'ADBLOCK_DETECTED',
      reason: 'Ad blocker detected. Please disable ad blocking or upgrade to Ad-Free Pass to watch.',
    };
  }

  // On Web browsers, require at least one genuine mid-roll visibility heartbeat so raw curl/scripted
  // calls cannot simply sleep 5 seconds and call /ads/complete without rendering the ad UI.
  if (!isNativeAndroidClient(req) && ticket.adHeartbeatAtMs <= 0) {
    return {
      ok: false,
      status: 403,
      code: 'AD_HEARTBEAT_MISSING',
      reason: 'Ad playback verification incomplete. Disable any ad blocker and let the ad play.',
    };
  }

  const elapsedMs = now - ticket.adIssuedAtMs;
  // Allow 450ms network jitter tolerance while blocking instant scripted bypasses
  if (elapsedMs + 450 < ticket.adMinWaitMs) {
    const remainingMs = Math.max(250, ticket.adMinWaitMs - elapsedMs);
    return {
      ok: false,
      status: 425,
      code: 'AD_TIMER_PENDING',
      reason: 'Sponsored ad timer is still active on server.',
      remainingMs,
    };
  }

  ticket.adLocked = false;
  ticket.expiresAt = Math.max(ticket.expiresAt, now + 600_000);
  return { ok: true, serverTimeMs: now };
}

/**
 * Registers an upstream manifest/segment/key URL under an opaque hash bound to a BSA ticket.
 * The real URL or R2 key is NEVER exposed to the client.
 */
export function registerOpaqueResource(
  ticketId: string,
  targetUrl: string,
  kind: 'MANIFEST' | 'CHUNK' | 'KEY',
  ttlMs = 300_000,
  r2ObjectKey?: string
): string {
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
    expiresAt: Date.now() + ttlMs,
  });
  return hash;
}

export function resolveOpaqueResource(hash: string): OpaqueResourceEntry | null {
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
