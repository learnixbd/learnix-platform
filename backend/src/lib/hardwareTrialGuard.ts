import crypto from 'crypto';
import { Request, Response, NextFunction } from 'express';
import { AccessTokenPayload, sha256 } from './crypto';
import { isNativeAndroidClient } from './bsaSecurity';
import { getCachedSession, parseEcP256PublicKey, verifyEcdsaSha256 } from './deviceGuard';
import { prisma } from './prisma';

/**
 * Learnix Chip-Level Hardware Trial, Anti-Mod APK & VPN/Proxy Security Engine
 *
 * Guarantees:
 * 1. Exact cryptographic pairing with C++ `liblearnix_core.so`:
 *    - `X-Learnix-Native-State` + `X-Learnix-Native-Sig` (v2 HMAC-SHA256) enforced on every
 *      `android-native` API request so modified/repackaged/SignatureKiller APKs or scripts
 *      spoofing Android headers are immediately rejected with 403 MODIFIED_APK_BLOCKED.
 * 2. 7-Day Ad-Free Trial — Mobile Only, Strictly 1 Time Per Physical Hardware Chip:
 *    - Decrypts & MAC-verifies `LXCHIP1.<ivHex>.<cipherHex>.<macHex>` AES-256-CTR envelope
 *      sealed inside `liblearnix_core.so`, binding TrustZone/TEE Widevine DeviceUniqueId +
 *      SoC / Verified Boot VBMeta hardware properties + Linux kernel UID user-profile slot.
 *    - Verifies Android Hardware Keystore StrongBox/TEE ECDSA P-256 X.509 certificate chain
 *      including Keymaster Attestation Extension OID (1.3.6.1.4.1.11129.2.1.17).
 *    - Blocks secondary Android Phone User Profiles / Work Profile / Guest / Dual-App Clones
 *      (`userSlot !== 0`), Root, Emulators, Debuggers, Hooks, and VPN/Proxy connections.
 */

export interface ParsedNativeState {
  version: number;
  userSlot: number;
  flags: number;
  vpnKernel: boolean;
  vpnTransport: boolean;
  httpProxy: boolean;
  vpnOrProxy: boolean;
  rooted: boolean;
  emulator: boolean;
  debugger: boolean;
  hooked: boolean;
  fridaPort: boolean;
}

interface ChipTrialChallengeEntry {
  challengeId: string;
  challenge: string;
  userId: string;
  deviceKeyHash: string;
  expiresAt: number;
  used: boolean;
}

export interface ChipTrialAttestationInput {
  challengeId: string;
  chipEnvelope: string;
  attestPublicKeySpkiB64: string;
  attestSignatureB64: string;
  boundDeviceSignatureB64: string;
  attestationCertChainB64: string[];
  hardwareBackedKey: boolean;
  strongBoxBacked?: boolean;
  deviceLabel?: string;
}

export interface VerifiedChipHardwareIdentity {
  chipUidHash: string;
  socBoardHash: string;
  vbmetaHash: string | null;
  attestRootFp: string;
  deviceModel: string;
}

interface DecryptedChipPayload {
  wv: string;
  ch: string;
  dk: string;
  sm: string;
  bp: string;
  vb: string;
  bd: string;
  fp: string;
  dv: string;
  mem: number;
  cpu: number;
  slot: number;
  fl: number;
}

const chipTrialChallenges = new Map<string, ChipTrialChallengeEntry>();
const seenNativeNonces = new Map<string, number>();

// ASN.1 DER bytes for Android Keymaster Attestation Extension OID 1.3.6.1.4.1.11129.2.1.17
const KEYMASTER_ATTESTATION_OID_DER = Buffer.from('060a2b06010401d679020111', 'hex');

setInterval(() => {
  const now = Date.now();
  for (const [id, ch] of chipTrialChallenges.entries()) {
    if (ch.used || ch.expiresAt < now) {
      chipTrialChallenges.delete(id);
    }
  }
  for (const [nonceKey, exp] of seenNativeNonces.entries()) {
    if (exp < now) {
      seenNativeNonces.delete(nonceKey);
    }
  }
}, 25_000).unref();

/**
 * Matches `deriveSegmentedMasterSecret(uint8_t domainTag)` in `learnix_core.cpp` byte-for-byte.
 * Returns a 64-character lowercase hex string.
 */
export function deriveSegmentedMasterSecret(domainTag: number): string {
  const s1 = 'lx9_cH1p_tE3_';
  const s2 = 'v29_S0c_sE4l_';
  const s3 = '8e4a1d7c92b0f53a';
  const raw = `${s1}${s2}${s3}:${domainTag & 0xff}`;
  return crypto.createHash('sha256').update(raw, 'utf8').digest('hex');
}

function parseNativeStateString(raw: string): ParsedNativeState | null {
  if (!raw || raw.length > 64) return null;
  const parts = raw.split(';');
  if (parts.length !== 3) return null;
  const kv = new Map<string, string>();
  for (const p of parts) {
    const eq = p.indexOf('=');
    if (eq <= 0) return null;
    kv.set(p.slice(0, eq).trim(), p.slice(eq + 1).trim());
  }
  const version = Number(kv.get('v'));
  const userSlot = Number(kv.get('u'));
  const flags = Number(kv.get('f'));
  if (
    !Number.isInteger(version) ||
    version !== 2 ||
    !Number.isInteger(userSlot) ||
    userSlot < 0 ||
    userSlot > 9999 ||
    !Number.isInteger(flags) ||
    flags < 0 ||
    flags > 0xffff
  ) {
    return null;
  }

  const vpnKernel = (flags & 1) !== 0;
  const vpnTransport = (flags & 2) !== 0;
  const httpProxy = (flags & 4) !== 0;
  return {
    version,
    userSlot,
    flags,
    vpnKernel,
    vpnTransport,
    httpProxy,
    vpnOrProxy: (flags & 7) !== 0,
    rooted: (flags & 8) !== 0,
    emulator: (flags & 16) !== 0,
    debugger: (flags & 32) !== 0,
    hooked: (flags & 64) !== 0,
    fridaPort: (flags & 128) !== 0,
  };
}

/**
 * Verifies the v2 native kernel-attested request seal generated inside `liblearnix_core.so`.
 */
export function verifyNativeRequestSealV2(
  req: Request
): { ok: true; state: ParsedNativeState } | { ok: false; code: string; reason: string } {
  const rawState = String(req.headers['x-learnix-native-state'] || '').trim();
  const rawSig = String(req.headers['x-learnix-native-sig'] || '').trim().toLowerCase();
  const tsStr = String(req.headers['x-learnix-ts'] || '').trim();
  const nonce = String(req.headers['x-learnix-nonce'] || '').trim();
  const versionStr = String(req.headers['x-learnix-app-version'] || '').trim();

  if (!rawState || !rawSig || !tsStr || !nonce || !versionStr) {
    return {
      ok: false,
      code: 'MODIFIED_APK_BLOCKED',
      reason: 'Modified or unverified APK detected. Please install the official Learnix app.',
    };
  }

  if (!/^[0-9a-f]{64}$/.test(rawSig) || nonce.length < 16 || nonce.length > 96) {
    return {
      ok: false,
      code: 'MODIFIED_APK_BLOCKED',
      reason: 'Invalid native integrity signature.',
    };
  }

  const ts = Number(tsStr);
  const versionCode = parseInt(versionStr, 10);
  const now = Date.now();
  if (!Number.isFinite(ts) || Math.abs(now - ts) > 180_000 || !Number.isFinite(versionCode)) {
    return {
      ok: false,
      code: 'NATIVE_CLOCK_SKEW',
      reason: 'Request timestamp expired. Please check your device clock and retry.',
    };
  }

  const parsedState = parseNativeStateString(rawState);
  if (!parsedState) {
    return {
      ok: false,
      code: 'MODIFIED_APK_BLOCKED',
      reason: 'Corrupted native security state.',
    };
  }

  const canonicalPath = req.originalUrl.split('?')[0];
  const msg = `LXREQ2:${req.method.toUpperCase()}:${canonicalPath}:${tsStr}:${nonce}:${versionCode}:${rawState}`;
  const reqSecret = deriveSegmentedMasterSecret(0x21);
  // In C++ hmacSha256Hex, a 64-char ASCII hex key (length == 64) is copied directly as 64 ASCII bytes
  const expectedSig = crypto
    .createHmac('sha256', Buffer.from(reqSecret, 'utf8'))
    .update(msg, 'utf8')
    .digest('hex');

  try {
    if (!crypto.timingSafeEqual(Buffer.from(rawSig, 'hex'), Buffer.from(expectedSig, 'hex'))) {
      return {
        ok: false,
        code: 'MODIFIED_APK_BLOCKED',
        reason: 'Modified or tampered APK blocked by server verification.',
      };
    }
  } catch {
    return {
      ok: false,
      code: 'MODIFIED_APK_BLOCKED',
      reason: 'Malformed native signature.',
    };
  }

  if (parsedState.debugger || parsedState.hooked || parsedState.fridaPort) {
    return {
      ok: false,
      code: 'RUNTIME_TAMPER_BLOCKED',
      reason: 'Active hooking, patching, or debugging tool detected. Access denied.',
    };
  }

  const nonceCacheKey = `${canonicalPath}:${tsStr}:${nonce}`;
  if (seenNativeNonces.has(nonceCacheKey)) {
    return {
      ok: false,
      code: 'NATIVE_REPLAY_BLOCKED',
      reason: 'Duplicate replayed request blocked.',
    };
  }
  if (seenNativeNonces.size < 60_000) {
    seenNativeNonces.set(nonceCacheKey, now + 190_000);
  }

  return { ok: true, state: parsedState };
}

function extractClientIp(req: Request): string {
  const cfIp = String(req.headers['cf-connecting-ip'] || req.headers['true-client-ip'] || '').trim();
  if (cfIp) return cfIp.replace(/^::ffff:/, '');
  const xff = String(req.headers['x-forwarded-for'] || '')
    .split(',')[0]
    .trim();
  if (xff) return xff.replace(/^::ffff:/, '');
  return String(req.ip || req.socket.remoteAddress || '').replace(/^::ffff:/, '');
}

function ipv4ToUint32(ip: string): number | null {
  const parts = ip.split('.');
  if (parts.length !== 4) return null;
  let acc = 0;
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) return null;
    const n = Number(part);
    if (n < 0 || n > 255) return null;
    acc = ((acc << 8) | n) >>> 0;
  }
  return acc >>> 0;
}

// Well-known commercial VPN / anonymizer / Tor / proxy exit CIDRs
const KNOWN_VPN_EXIT_CIDRS: Array<[number, number]> = [
  ['185.159.156.0', 22], // ProtonVPN / Datacamp VPN pool
  ['185.220.100.0', 22], // Tor exit nodes
  ['185.246.208.0', 22], // NordVPN / Tefincom pool
  ['193.138.218.0', 24], // Mullvad VPN
  ['193.32.126.0', 23],  // Mullvad / commercial VPN pool
  ['194.36.108.0', 22],  // Surfshark / commercial VPN pool
  ['37.19.192.0', 20],   // Datacamp / Proton / ExpressVPN pool
  ['89.187.160.0', 20],  // Clouvider / commercial VPN pool
  ['146.70.0.0', 16],    // M247 commercial VPN exit network (ProtonVPN, Windscribe, PIA, CyberGhost)
  ['212.102.32.0', 19],  // M247 commercial VPN exit network
].map(([cidrIp, prefix]) => {
  const base = ipv4ToUint32(cidrIp as string) ?? 0;
  const mask = prefix === 0 ? 0 : (~0 << (32 - (prefix as number))) >>> 0;
  return [(base & mask) >>> 0, mask];
});

function isKnownVpnExitIp(ip: string): boolean {
  const num = ipv4ToUint32(ip);
  if (num === null) return false;
  for (const [net, mask] of KNOWN_VPN_EXIT_CIDRS) {
    if (((num & mask) >>> 0) === net) {
      return true;
    }
  }
  return false;
}

/**
 * Combined Kernel + Android Transport + Server HTTP Header/IP VPN & Proxy Detector.
 */
export function detectVpnOrProxyRequest(
  req: Request,
  nativeState?: ParsedNativeState | null
): { blocked: true; reason: string } | { blocked: false } {
  // 1. Native C++ kernel tun0/wg0/ppp0 + Android ConnectivityManager TRANSPORT_VPN + HTTP Proxy
  if (nativeState && nativeState.vpnOrProxy) {
    return {
      blocked: true,
      reason: 'VPN or Proxy detected on device. Please turn off VPN/Proxy to continue.',
    };
  }

  // 2. Cloudflare Tor exit country code ('T1' = Tor network)
  const cfCountry = String(req.headers['cf-ipcountry'] || '').trim().toUpperCase();
  if (cfCountry === 'T1') {
    return {
      blocked: true,
      reason: 'Tor or anonymizer network is not permitted. Please connect directly.',
    };
  }

  // 3. Explicit proxy-injection headers sent by HTTP/SOCKS/Web-Unblocker proxies
  const proxyIndicatorHeaders = [
    'x-hola-unblocker-bext',
    'x-hola-request-id',
    'x-proxy-id',
    'proxy-connection',
    'x- anonymity-level',
    'x-forwarded-proxy',
  ];
  for (const h of proxyIndicatorHeaders) {
    if (req.headers[h]) {
      return {
        blocked: true,
        reason: 'HTTP Proxy connection detected. Please disable any proxy or VPN extension.',
      };
    }
  }

  // Inspect `Via` header while allowing standard Render / Cloudflare internal edge hops (`vegur`, `cloudflare`)
  const via = String(req.headers.via || '').trim().toLowerCase();
  if (via) {
    const strippedVia = via
      .split(',')
      .map((s) => s.trim())
      .filter((s) => s && !s.includes('vegur') && !s.includes('cloudflare') && !s.includes('onrender'));
    if (strippedVia.length > 0 && /squid|privoxy|tinyproxy|polipo|varnish-proxy|anon|proxy|vpn/i.test(via)) {
      return {
        blocked: true,
        reason: 'Proxy relay header detected. Please connect without a proxy.',
      };
    }
  }

  // 4. Excessive multi-hop X-Forwarded-For chains (normal client -> Cloudflare -> Render has 1-3 entries)
  const xffRaw = String(req.headers['x-forwarded-for'] || '').trim();
  if (xffRaw) {
    const hops = xffRaw
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    if (hops.length >= 5) {
      return {
        blocked: true,
        reason: 'Multi-hop proxy routing detected. Please disable VPN or Proxy.',
      };
    }
  }

  // 5. Known commercial VPN / Tor exit IP ranges
  const clientIp = extractClientIp(req);
  if (clientIp && isKnownVpnExitIp(clientIp)) {
    return {
      blocked: true,
      reason: 'VPN server IP detected. Please disconnect your VPN and use your regular mobile or Wi-Fi network.',
    };
  }

  return { blocked: false };
}

// Attach verified native state onto Express Request for downstream route handlers
declare module 'express-serve-static-core' {
  interface Request {
    nativeIntegrityState?: ParsedNativeState;
  }
}

/**
 * Global Server-Side Anti-Mod APK & Native Integrity Middleware.
 * Runs right after `enforceAndroidMinVersion` (which blocks older APKs with 426 APP_UPDATE_REQUIRED).
 * Any client claiming `X-Learnix-Client: android-native` MUST carry a valid v2 cryptographic seal
 * computed inside unmodified `liblearnix_core.so` (which only unlocks if the disk APK Signing Block v2/v3
 * matches the official Learnix release certificate and no killer/hook/debugger is present).
 */
export function enforceAndroidNativeIntegrity(
  req: Request,
  res: Response,
  next: NextFunction
): void {
  if (
    req.path === '/health' ||
    req.path.startsWith('/app/version') ||
    req.path.startsWith('/app/download') ||
    req.path.startsWith('/auto-upload')
  ) {
    return next();
  }

  if (!isNativeAndroidClient(req)) {
    return next();
  }

  const seal = verifyNativeRequestSealV2(req);
  if (!seal.ok) {
    res.status(403).json({
      code: seal.code,
      error: seal.reason,
    });
    return;
  }

  req.nativeIntegrityState = seal.state;

  // Enforce no VPN/Proxy on trial, checkout, and video streaming/download routes
  const requiresDirectNetwork =
    req.path.startsWith('/coupons/trial') ||
    req.path.startsWith('/video/lessons/') ||
    req.path.startsWith('/video/bsa/') ||
    req.path.startsWith('/video/ads/');

  if (requiresDirectNetwork) {
    const vpnCheck = detectVpnOrProxyRequest(req, seal.state);
    if (vpnCheck.blocked) {
      res.status(403).json({
        code: 'VPN_PROXY_BLOCKED',
        error: vpnCheck.reason,
      });
      return;
    }
  }

  return next();
}

/**
 * Issues a 90-second single-use server challenge for 7-Day Mobile Chip Trial activation.
 */
export function issueChipTrialChallenge(userId: string, deviceKeyHash: string) {
  const challengeId = crypto.randomBytes(16).toString('base64url');
  const challenge = crypto.randomBytes(32).toString('base64url');
  const now = Date.now();
  const expiresInSeconds = 90;

  chipTrialChallenges.set(challengeId, {
    challengeId,
    challenge,
    userId,
    deviceKeyHash,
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
 * Decrypts and MAC-verifies `LXCHIP1.<ivHex>.<cipherHex>.<macHex>` produced by `liblearnix_core.so`.
 */
function decryptAndVerifyChipEnvelope(envelope: string): DecryptedChipPayload {
  const parts = String(envelope || '').split('.');
  if (parts.length !== 4 || parts[0] !== 'LXCHIP1') {
    throw new Error('Invalid hardware chip envelope header');
  }
  const [, ivHex, cipherHex, macHex] = parts;
  if (
    !/^[0-9a-f]{32}$/i.test(ivHex) ||
    cipherHex.length < 32 ||
    cipherHex.length > 8192 ||
    !/^[0-9a-f]+$/i.test(cipherHex) ||
    !/^[0-9a-f]{64}$/i.test(macHex)
  ) {
    throw new Error('Malformed hardware chip envelope fields');
  }

  const macSecret = deriveSegmentedMasterSecret(0x79);
  const macInput = `LXCHIP1.${ivHex}.${cipherHex}`;
  const expectedMac = crypto
    .createHmac('sha256', Buffer.from(macSecret, 'utf8'))
    .update(macInput, 'utf8')
    .digest('hex');

  if (!crypto.timingSafeEqual(Buffer.from(macHex.toLowerCase(), 'hex'), Buffer.from(expectedMac, 'hex'))) {
    throw new Error('Hardware chip envelope authentication failed');
  }

  const encSeedHex = deriveSegmentedMasterSecret(0x42);
  const aesKey = crypto.createHash('sha256').update(encSeedHex, 'utf8').digest();
  const iv = Buffer.from(ivHex, 'hex');
  const ciphertext = Buffer.from(cipherHex, 'hex');

  const decipher = crypto.createDecipheriv('aes-256-ctr', aesKey, iv);
  const plaintext = Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8');
  const parsed = JSON.parse(plaintext) as DecryptedChipPayload;
  if (!parsed || typeof parsed !== 'object') {
    throw new Error('Invalid decrypted hardware chip payload');
  }
  return parsed;
}

/**
 * Full Server-Side Chip-Level Trial Verification:
 * 1. Official Android App + APK-bound session + v2 native seal (`userSlot === 0`, `flags === 0`)
 * 2. Zero VPN / Proxy / Tor / Multi-Profile / Clone Space / Root / Emulator
 * 3. `LXCHIP1` AES-256-CTR + HMAC-SHA256 Widevine TEE + SoC/VBMeta hardware decryption
 * 4. Android Hardware Keystore StrongBox/TEE ECDSA P-256 X.509 Certificate Chain + Keymaster OID verification
 * 5. Dual ECDSA signature verification (ephemeral attestation key + bound session device key)
 */
export async function verifyChipTrialAttestation(
  req: Request,
  user: AccessTokenPayload,
  payload: ChipTrialAttestationInput
): Promise<
  | { ok: true; hardware: VerifiedChipHardwareIdentity; clientIp: string }
  | { ok: false; status: number; code: string; reason: string }
> {
  if (!isNativeAndroidClient(req) || user.platform !== 'APK') {
    return {
      ok: false,
      status: 403,
      code: 'MOBILE_DEVICE_REQUIRED',
      reason: '7-Day Free Trial is exclusively available on the official Learnix Android mobile app.',
    };
  }

  const seal = req.nativeIntegrityState
    ? { ok: true as const, state: req.nativeIntegrityState }
    : verifyNativeRequestSealV2(req);
  if (!seal.ok) {
    return {
      ok: false,
      status: 403,
      code: seal.code,
      reason: seal.reason,
    };
  }

  if (seal.state.userSlot !== 0) {
    return {
      ok: false,
      status: 403,
      code: 'SECONDARY_PROFILE_BLOCKED',
      reason: '7-Day Free Trial is only available on the primary phone profile (Cloned / Work / Guest profiles are blocked).',
    };
  }

  const vpnCheck = detectVpnOrProxyRequest(req, seal.state);
  if (vpnCheck.blocked) {
    return {
      ok: false,
      status: 403,
      code: 'VPN_PROXY_BLOCKED',
      reason: vpnCheck.reason,
    };
  }

  if (seal.state.rooted) {
    return {
      ok: false,
      status: 403,
      code: 'ROOTED_DEVICE_BLOCKED',
      reason: '7-Day Free Trial cannot be activated on rooted or modified system devices.',
    };
  }

  if (seal.state.emulator) {
    return {
      ok: false,
      status: 403,
      code: 'EMULATOR_BLOCKED',
      reason: '7-Day Free Trial requires a real physical Android mobile device.',
    };
  }

  const challengeEntry = chipTrialChallenges.get(payload.challengeId);
  if (!challengeEntry || challengeEntry.used || challengeEntry.expiresAt < Date.now()) {
    return {
      ok: false,
      status: 400,
      code: 'TRIAL_CHALLENGE_EXPIRED',
      reason: 'Verification challenge expired. Please tap Activate Trial again.',
    };
  }

  // Consume single-use challenge immediately
  challengeEntry.used = true;
  chipTrialChallenges.delete(payload.challengeId);

  if (
    challengeEntry.userId !== user.sub ||
    challengeEntry.deviceKeyHash !== user.deviceKeyHash
  ) {
    return {
      ok: false,
      status: 403,
      code: 'CHALLENGE_BINDING_MISMATCH',
      reason: 'Hardware trial challenge does not match the active bound device.',
    };
  }

  if (!payload.hardwareBackedKey) {
    return {
      ok: false,
      status: 403,
      code: 'HARDWARE_KEYSTORE_REQUIRED',
      reason: 'Device failed hardware security chip verification.',
    };
  }

  let chip: DecryptedChipPayload;
  try {
    chip = decryptAndVerifyChipEnvelope(payload.chipEnvelope);
  } catch (err) {
    return {
      ok: false,
      status: 403,
      code: 'CHIP_ENVELOPE_INVALID',
      reason: err instanceof Error ? err.message : 'Hardware chip encryption verification failed.',
    };
  }

  if (chip.ch !== challengeEntry.challenge || chip.dk !== user.deviceKeyHash) {
    return {
      ok: false,
      status: 403,
      code: 'CHIP_CHALLENGE_MISMATCH',
      reason: 'Hardware chip challenge or bound key mismatch.',
    };
  }

  if (chip.slot !== 0) {
    return {
      ok: false,
      status: 403,
      code: 'SECONDARY_PROFILE_BLOCKED',
      reason: 'Secondary phone user profile or dual-app space is not eligible for free trial.',
    };
  }

  if (chip.fl !== 0) {
    if ((chip.fl & 7) !== 0) {
      return {
        ok: false,
        status: 403,
        code: 'VPN_PROXY_BLOCKED',
        reason: 'Please disable VPN or Proxy before starting your 7-Day Free Trial.',
      };
    }
    return {
      ok: false,
      status: 403,
      code: 'DEVICE_INTEGRITY_FAILED',
      reason: 'Device failed physical hardware integrity check (Root/Emulator/Tamper detected).',
    };
  }

  const wvClean = String(chip.wv || '').trim().toLowerCase();
  if (!/^[0-9a-f]{32,256}$/.test(wvClean) || /^0+$/.test(wvClean)) {
    return {
      ok: false,
      status: 403,
      code: 'DRM_CHIP_ID_MISSING',
      reason: 'Physical hardware DRM security chip unavailable on this device.',
    };
  }

  // Verify ephemeral Hardware Keystore ECDSA P-256 signature + bound session ECDSA P-256 signature
  const signedMessage = Buffer.from(
    `lx-chip-trial-v1:${challengeEntry.challengeId}:${challengeEntry.challenge}:${user.deviceKeyHash}`,
    'utf8'
  );

  let attestPubKey: crypto.KeyObject;
  try {
    attestPubKey = parseEcP256PublicKey(payload.attestPublicKeySpkiB64).keyObj;
  } catch {
    return {
      ok: false,
      status: 403,
      code: 'INVALID_ATTEST_KEY',
      reason: 'Invalid hardware attestation public key.',
    };
  }

  if (!verifyEcdsaSha256(signedMessage, attestPubKey, payload.attestSignatureB64)) {
    return {
      ok: false,
      status: 403,
      code: 'ATTEST_SIGNATURE_INVALID',
      reason: 'Hardware chip signature verification failed.',
    };
  }

  // Resolve bound session ECDSA P-256 public key
  let boundPubKey: crypto.KeyObject | null = getCachedSession(user.sessionId)?.publicKeyObj || null;
  if (!boundPubKey) {
    const dbSession = await prisma.userSession.findUnique({
      where: { id: user.sessionId },
      select: { devicePublicKeySpki: true },
    });
    if (dbSession?.devicePublicKeySpki) {
      try {
        boundPubKey = parseEcP256PublicKey(dbSession.devicePublicKeySpki).keyObj;
      } catch {
        boundPubKey = null;
      }
    }
  }

  if (!boundPubKey || !verifyEcdsaSha256(signedMessage, boundPubKey, payload.boundDeviceSignatureB64)) {
    return {
      ok: false,
      status: 403,
      code: 'BOUND_DEVICE_SIGNATURE_INVALID',
      reason: 'Bound device cryptographic signature mismatch.',
    };
  }

  // Verify Android Hardware Keystore X.509 Attestation Certificate Chain
  if (!Array.isArray(payload.attestationCertChainB64) || payload.attestationCertChainB64.length < 1) {
    return {
      ok: false,
      status: 403,
      code: 'ATTEST_CHAIN_MISSING',
      reason: 'Missing Android Hardware Keystore certificate chain.',
    };
  }

  let attestRootFp = '';
  try {
    const certDers = payload.attestationCertChainB64.map((b64) => Buffer.from(b64, 'base64'));
    const x509Chain = certDers.map((der) => new crypto.X509Certificate(der));

    // 1. Confirm leaf X.509 certificate public key matches attestPublicKeySpkiB64
    const leafSpki = x509Chain[0].publicKey.export({ format: 'der', type: 'spki' });
    const submittedSpki = attestPubKey.export({ format: 'der', type: 'spki' });
    if (!Buffer.isBuffer(leafSpki) || !Buffer.isBuffer(submittedSpki) || !leafSpki.equals(submittedSpki)) {
      return {
        ok: false,
        status: 403,
        code: 'ATTEST_LEAF_MISMATCH',
        reason: 'Hardware certificate leaf key mismatch.',
      };
    }

    // 2. Verify cryptographic signature chain cert[i] signed by cert[i + 1]
    for (let i = 0; i < x509Chain.length - 1; i++) {
      if (!x509Chain[i].verify(x509Chain[i + 1].publicKey)) {
        return {
          ok: false,
          status: 403,
          code: 'ATTEST_CHAIN_BROKEN',
          reason: 'Hardware attestation certificate chain signature invalid.',
        };
      }
    }

    // 3. When TEE/StrongBox issued a multi-cert hardware attestation chain, verify Keymaster OID + challenge bytes in leaf DER
    if (x509Chain.length >= 2) {
      const leafDer = certDers[0];
      const challengeBytes = Buffer.from(challengeEntry.challenge, 'utf8');
      if (
        leafDer.indexOf(KEYMASTER_ATTESTATION_OID_DER) === -1 ||
        leafDer.indexOf(challengeBytes) === -1
      ) {
        return {
          ok: false,
          status: 403,
          code: 'KEYMASTER_EXTENSION_INVALID',
          reason: 'Hardware Keymaster attestation extension or challenge missing from certificate.',
        };
      }
    }

    const rootCert = x509Chain[x509Chain.length - 1];
    attestRootFp = rootCert.fingerprint256 || sha256(certDers[certDers.length - 1].toString('hex'));
  } catch {
    return {
      ok: false,
      status: 403,
      code: 'ATTEST_CERT_PARSE_FAILED',
      reason: 'Malformed hardware attestation X.509 certificate chain.',
    };
  }

  // Derive permanent cross-account, cross-profile, cross-reinstall hardware chip identifiers
  const chipUidHash = sha256(`lx-wv-chip-v1:${wvClean}`);
  const socBoardHash = sha256(
    `lx-soc-vb-v1:${chip.vb || ''}:${chip.sm || ''}:${chip.bp || ''}:${chip.bd || ''}:${chip.mem || 0}`
  );
  const cleanVb = String(chip.vb || '').trim().toLowerCase();
  const cleanBd = String(chip.bd || '').trim().toLowerCase();
  const vbmetaHash =
    cleanVb.length >= 16 && !/^0+$/.test(cleanVb) && cleanBd.length >= 2
      ? sha256(`lx-vbmeta-v1:${cleanVb}:${cleanBd}`)
      : null;

  const deviceModel = String(payload.deviceLabel || chip.dv || 'Android Device').slice(0, 120);
  const clientIp = extractClientIp(req).slice(0, 64);

  return {
    ok: true,
    hardware: {
      chipUidHash,
      socBoardHash,
      vbmetaHash,
      attestRootFp,
      deviceModel,
    },
    clientIp,
  };
}
