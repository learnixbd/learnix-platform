import { isNativeMobile, getNativeAppVersion, getNativeRequestProof } from './nativeSecurity';
import { secureFetch } from './webShield';
import {
  buildDpopHeaders,
  getSyncedTimestampMs,
  signDeviceBindingChallenge,
  syncServerClock,
} from './deviceCrypto';

function resolveApiBase(): string {
  if (import.meta.env.VITE_API_URL) {
    return import.meta.env.VITE_API_URL.replace(/\/$/, '');
  }
  if (typeof window !== 'undefined' && window.location.hostname !== 'localhost') {
    return `${window.location.origin}/api`;
  }
  return 'http://localhost:4000/api';
}

const API_BASE = resolveApiBase();

function extractCanonicalPath(fullUrl: string): string {
  try {
    const base = typeof window !== 'undefined' ? window.location.origin : 'http://localhost:4000';
    return new URL(fullUrl, base).pathname;
  } catch {
    return fullUrl.split('?')[0];
  }
}

function extractCanonicalPathAndQuery(fullUrl: string): string {
  try {
    const base = typeof window !== 'undefined' ? window.location.origin : 'http://localhost:4000';
    const parsed = new URL(fullUrl, base);
    return `${parsed.pathname}${parsed.search}`;
  } catch {
    const idx = fullUrl.indexOf('/api/');
    return idx >= 0 ? fullUrl.slice(idx) : fullUrl;
  }
}

// ============================================================================
// Encrypted Opaque API Tunnel (`POST /api/_lx/:slot` — LXGW1 / LXGW1R)
// Hides all REST URLs, headers, and JSON payloads from DevTools & extensions.
// ============================================================================
const GW_ENC_SEED = ['lx_gW1_eNc_', 'v54_sH1eLd_', '7d2f9a4c1e8b3065'].join('');
const GW_MAC_SEED = ['lx_gW1_mAc_', 'v54_hIdD3n_', 'c49e0b62f18a73d5'].join('');
let cachedGwHmacKeyPromise: Promise<CryptoKey> | null = null;

function gwToHex(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i++) {
    out += bytes[i].toString(16).padStart(2, '0');
  }
  return out;
}

function gwFromHex(hex: string): Uint8Array {
  const clean = hex.trim();
  const out = new Uint8Array(clean.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

function gwBase64UrlEncode(bytes: Uint8Array): string {
  let bin = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    bin += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function gwBase64UrlDecode(b64Url: string): Uint8Array {
  const norm = b64Url.replace(/-/g, '+').replace(/_/g, '/');
  const pad = (4 - (norm.length % 4)) % 4;
  const bin = atob(norm + '='.repeat(pad));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    out[i] = bin.charCodeAt(i);
  }
  return out;
}

function getGwHmacKey(): Promise<CryptoKey> {
  if (!cachedGwHmacKeyPromise) {
    cachedGwHmacKeyPromise = crypto.subtle.importKey(
      'raw',
      new TextEncoder().encode(GW_MAC_SEED),
      { name: 'HMAC', hash: 'SHA-256' },
      false,
      ['sign']
    );
  }
  return cachedGwHmacKeyPromise;
}

async function gwHmacSha256Hex(message: string): Promise<string> {
  const key = await getGwHmacKey();
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(message));
  return gwToHex(new Uint8Array(sig));
}

async function gwStreamXor(ivBytes: Uint8Array, input: Uint8Array): Promise<Uint8Array> {
  const seedBytes = new TextEncoder().encode(GW_ENC_SEED);
  const out = new Uint8Array(input.length);
  const blockCount = Math.ceil(input.length / 32);

  const blockPromises: Array<Promise<ArrayBuffer>> = [];
  for (let b = 0; b < blockCount; b++) {
    const buf = new Uint8Array(seedBytes.length + 16 + 4);
    buf.set(seedBytes, 0);
    buf.set(ivBytes.subarray(0, 16), seedBytes.length);
    const cOff = seedBytes.length + 16;
    buf[cOff] = (b >>> 24) & 0xff;
    buf[cOff + 1] = (b >>> 16) & 0xff;
    buf[cOff + 2] = (b >>> 8) & 0xff;
    buf[cOff + 3] = b & 0xff;
    blockPromises.push(crypto.subtle.digest('SHA-256', buf));
  }

  const digests = await Promise.all(blockPromises);
  for (let b = 0; b < blockCount; b++) {
    const ks = new Uint8Array(digests[b]);
    const offset = b * 32;
    const chunk = Math.min(32, input.length - offset);
    for (let j = 0; j < chunk; j++) {
      out[offset + j] = input[offset + j] ^ ks[j];
    }
  }
  return out;
}

async function dispatchOpaqueJsonRequest(params: {
  method: string;
  targetFullUrl: string;
  headers: Record<string, string>;
  bodyStr?: string;
  allowClockRetry?: boolean;
}): Promise<{ status: number; ok: boolean; text: string }> {
  const iv = new Uint8Array(16);
  crypto.getRandomValues(iv);
  const slotRand = new Uint8Array(10);
  crypto.getRandomValues(slotRand);

  const ivHex = gwToHex(iv);
  const slotHex = gwToHex(slotRand);
  const tsStr = String(getSyncedTimestampMs());

  const innerObj = {
    m: params.method.toUpperCase(),
    u: extractCanonicalPathAndQuery(params.targetFullUrl),
    h: params.headers,
    ...(params.bodyStr !== undefined ? { b: params.bodyStr } : {}),
  };

  const plainBytes = new TextEncoder().encode(JSON.stringify(innerObj));
  const cipherBytes = await gwStreamXor(iv, plainBytes);
  const cipherB64Url = gwBase64UrlEncode(cipherBytes);
  const macInput = `LXGW1.${tsStr}.${ivHex}.${cipherB64Url}`;
  const macHex = await gwHmacSha256Hex(macInput);
  const envelope = `${macInput}.${macHex}`;

  const outerHeaders: Record<string, string> = {
    'Content-Type': 'application/octet-stream',
  };
  if (params.headers['X-Learnix-Client']) {
    outerHeaders['X-Learnix-Client'] = params.headers['X-Learnix-Client'];
  }

  const res = await secureFetch(`${API_BASE}/_lx/${slotHex}`, {
    method: 'POST',
    credentials: 'include',
    headers: outerHeaders,
    body: envelope,
  });

  const serverTimeHeader = res.headers.get('X-Server-Time');
  if (serverTimeHeader) {
    const parsed = Number(serverTimeHeader);
    if (Number.isFinite(parsed) && parsed > 0) {
      syncServerClock(parsed);
    }
  } else {
    const dateHeader = res.headers.get('Date');
    if (dateHeader) {
      const parsed = Date.parse(dateHeader);
      if (Number.isFinite(parsed) && parsed > 0) {
        syncServerClock(parsed);
      }
    }
  }

  const rawRespText = (await res.text()).trim();
  if (rawRespText.startsWith('LXGW1R.')) {
    const parts = rawRespText.split('.');
    if (parts.length !== 4) {
      throw new Error('Corrupted encrypted gateway response');
    }
    const [, respIvHex, respCipherB64, respMacHex] = parts;
    const expectedMac = await gwHmacSha256Hex(`LXGW1R.${respIvHex}.${respCipherB64}`);
    if (expectedMac !== respMacHex.toLowerCase()) {
      throw new Error('Encrypted gateway response integrity check failed');
    }
    const respPlainBytes = await gwStreamXor(
      gwFromHex(respIvHex),
      gwBase64UrlDecode(respCipherB64)
    );
    const decoded = JSON.parse(new TextDecoder().decode(respPlainBytes)) as {
      s: number;
      d: string;
    };
    const innerStatus = Number(decoded.s) || 200;
    const innerText = typeof decoded.d === 'string' ? decoded.d : '{}';

    if (
      innerStatus === 403 &&
      params.allowClockRetry !== false &&
      innerText.includes('NATIVE_CLOCK_SKEW')
    ) {
      return dispatchOpaqueJsonRequest({ ...params, allowClockRetry: false });
    }

    return {
      status: innerStatus,
      ok: innerStatus >= 200 && innerStatus < 300,
      text: innerText,
    };
  }

  return {
    status: res.status,
    ok: res.ok,
    text: rawRespText,
  };
}

// Ephemeral in-memory device fingerprint (server-side cryptographic public key is authoritative)
let memoryDeviceId: string | null = null;

export function getDeviceId(): string {
  if (isNativeMobile()) {
    const key = 'learnix_native_device_id';
    let id = localStorage.getItem(key);
    if (!id) {
      id = `android-${crypto.randomUUID()}`;
      localStorage.setItem(key, id);
    }
    return id;
  }
  if (!memoryDeviceId) {
    memoryDeviceId = `web-${crypto.randomUUID()}`;
  }
  return memoryDeviceId;
}

// On Web: encrypted auth tokens live ONLY in hidden HttpOnly cookies (invisible to JS & DevTools).
export function getAccessToken(): string | null {
  if (!isNativeMobile()) return null;
  return localStorage.getItem('learnix_access_token');
}

export function getRefreshToken(): string | null {
  if (!isNativeMobile()) return null;
  return localStorage.getItem('learnix_refresh_token');
}

export function setAuthTokens(accessToken?: string, refreshToken?: string) {
  if (!isNativeMobile()) return;
  if (accessToken) localStorage.setItem('learnix_access_token', accessToken);
  if (refreshToken) localStorage.setItem('learnix_refresh_token', refreshToken);
}

export function clearAuthTokens() {
  try {
    localStorage.removeItem('learnix_access_token');
    localStorage.removeItem('learnix_refresh_token');
  } catch {
    // ignore
  }
}

/**
 * Fetches a 60s single-use cryptographic challenge from the server via the encrypted opaque tunnel
 * and signs it using this device's non-extractable WebCrypto ECDSA P-256 private key.
 */
export async function createSignedDeviceProof(): Promise<{
  challengeId: string;
  publicKeySpkiB64: string;
  signatureB64: string;
}> {
  const native = isNativeMobile();
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (native) headers['X-Learnix-Client'] = 'android-native';

  const res = await dispatchOpaqueJsonRequest({
    method: 'POST',
    targetFullUrl: `${API_BASE}/auth/device-challenge`,
    headers,
    bodyStr: '{}',
  });
  if (!res.ok) {
    throw new Error('Failed to initialize cryptographic device challenge');
  }
  const data = JSON.parse(res.text || '{}') as {
    challengeId: string;
    challenge: string;
    serverTimeMs?: number;
  };
  if (data.serverTimeMs) {
    syncServerClock(data.serverTimeMs);
  }
  return signDeviceBindingChallenge(data.challengeId, data.challenge, native ? 'APK' : 'WEB');
}

let refreshPromise: Promise<boolean> | null = null;

async function attemptTokenRefresh(): Promise<boolean> {
  const native = isNativeMobile();
  const rt = getRefreshToken();
  if (native && !rt) return false;

  if (!refreshPromise) {
    const refreshUrl = `${API_BASE}/auth/refresh`;
    const canonicalPath = extractCanonicalPath(refreshUrl);

    refreshPromise = buildDpopHeaders('POST', canonicalPath)
      .then((dpopHeaders) => {
        const headers: Record<string, string> = {
          'Content-Type': 'application/json',
          ...dpopHeaders,
        };
        if (native) headers['X-Learnix-Client'] = 'android-native';

        return dispatchOpaqueJsonRequest({
          method: 'POST',
          targetFullUrl: refreshUrl,
          headers,
          bodyStr: JSON.stringify(native && rt ? { refreshToken: rt } : {}),
        });
      })
      .then(async (res) => {
        if (!res.ok) {
          clearAuthTokens();
          return false;
        }
        const data = JSON.parse(res.text || '{}');
        if (native && data.accessToken && data.refreshToken) {
          setAuthTokens(data.accessToken, data.refreshToken);
        }
        return true;
      })
      .catch(() => false)
      .finally(() => {
        refreshPromise = null;
      });
  }
  return refreshPromise;
}

export async function apiFetch<T = unknown>(
  endpoint: string,
  options: RequestInit = {},
  retry = true
): Promise<T> {
  const native = isNativeMobile();
  const token = getAccessToken();
  const fullUrl = `${API_BASE}${endpoint}`;
  const method = (options.method || 'GET').toUpperCase();
  const canonicalPath = extractCanonicalPath(fullUrl);
  const isMultipart = options.body instanceof FormData || options.body instanceof Blob;

  const dpopHeaders = await buildDpopHeaders(method, canonicalPath);

  const headers: Record<string, string> = {
    ...dpopHeaders,
    ...(options.headers as Record<string, string>),
  };

  if (native) {
    headers['X-Learnix-Client'] = 'android-native';
    const appVer = await getNativeAppVersion();
    if (appVer?.versionCode) {
      headers['X-Learnix-App-Version'] = String(appVer.versionCode);
    }
    const nativeSig = await getNativeRequestProof(`${method}:${canonicalPath}:${headers['X-Learnix-Ts'] || ''}`);
    if (nativeSig) {
      headers['X-Learnix-Native-Sig'] = nativeSig;
    }
  }
  if (!isMultipart && !headers['Content-Type']) {
    headers['Content-Type'] = 'application/json';
  }
  if (native && token) {
    headers.Authorization = `Bearer ${token}`;
  }

  let status: number;
  let ok: boolean;
  let text: string;

  if (isMultipart) {
    const res = await secureFetch(fullUrl, {
      ...options,
      credentials: 'include',
      headers,
    });
    const serverTimeHeader = res.headers.get('X-Server-Time');
    if (serverTimeHeader) {
      const parsed = Number(serverTimeHeader);
      if (Number.isFinite(parsed) && parsed > 0) syncServerClock(parsed);
    }
    status = res.status;
    ok = res.ok;
    text = await res.text();
  } else {
    const bodyStr =
      typeof options.body === 'string'
        ? options.body
        : options.body != null
          ? JSON.stringify(options.body)
          : undefined;
    const tunneled = await dispatchOpaqueJsonRequest({
      method,
      targetFullUrl: fullUrl,
      headers,
      bodyStr,
    });
    status = tunneled.status;
    ok = tunneled.ok;
    text = tunneled.text;
  }

  if (status === 401 && retry && endpoint !== '/auth/refresh') {
    const refreshed = await attemptTokenRefresh();
    if (refreshed) {
      return apiFetch<T>(endpoint, options, false);
    }
    clearAuthTokens();
    if (typeof window !== 'undefined' && endpoint !== '/auth/me') {
      window.dispatchEvent(new CustomEvent('learnix:auth-expired'));
    }
  }

  const data = text ? JSON.parse(text) : {};
  if (status === 426 && data.code === 'APP_UPDATE_REQUIRED' && data.release) {
    window.dispatchEvent(new CustomEvent('learnix:force-update', { detail: data.release }));
    throw new Error(data.error || 'App update required');
  }
  if (!ok) {
    throw new Error(data.error || `Request failed (${status})`);
  }
  if (method !== 'GET' && method !== 'HEAD') {
    window.dispatchEvent(new CustomEvent('learnix:cache-invalidate'));
  }
  return data as T;
}

export async function apiFetchBinary(
  endpoint: string,
  retry = true
): Promise<Uint8Array> {
  const cleanEndpoint = endpoint.startsWith('/api/') ? endpoint.slice(4) : endpoint;
  const native = isNativeMobile();
  const token = getAccessToken();
  const fullUrl = `${API_BASE}${cleanEndpoint}`;
  const canonicalPath = extractCanonicalPath(fullUrl);
  const dpopHeaders = await buildDpopHeaders('GET', canonicalPath);

  const headers: Record<string, string> = { ...dpopHeaders };
  if (native) {
    headers['X-Learnix-Client'] = 'android-native';
    const appVer = await getNativeAppVersion();
    if (appVer?.versionCode) {
      headers['X-Learnix-App-Version'] = String(appVer.versionCode);
    }
    const nativeSig = await getNativeRequestProof(`GET:${canonicalPath}:${headers['X-Learnix-Ts'] || ''}`);
    if (nativeSig) {
      headers['X-Learnix-Native-Sig'] = nativeSig;
    }
    if (token) {
      headers.Authorization = `Bearer ${token}`;
    }
  }

  const res = await secureFetch(fullUrl, {
    method: 'GET',
    credentials: 'include',
    headers,
  });

  const serverTimeHeader = res.headers.get('X-Server-Time');
  if (serverTimeHeader) {
    const parsed = Number(serverTimeHeader);
    if (Number.isFinite(parsed) && parsed > 0) syncServerClock(parsed);
  }

  if (res.status === 401 && retry) {
    const refreshed = await attemptTokenRefresh();
    if (refreshed) {
      return apiFetchBinary(endpoint, false);
    }
    clearAuthTokens();
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('learnix:auth-expired'));
    }
  }

  if (!res.ok) {
    let errMsg = `Failed to open document (${res.status})`;
    try {
      const errJson = await res.json();
      if (errJson?.error) errMsg = errJson.error;
    } catch {
      // ignore non-json error body
    }
    throw new Error(errMsg);
  }

  const ab = await res.arrayBuffer();
  return new Uint8Array(ab);
}

async function normalizeUploadedImageFile(
  file: File,
  scope: 'creator' | 'teacher' | 'thumbnail' | 'cover' | 'resource'
): Promise<File> {
  if (scope === 'resource' || typeof document === 'undefined') return file;
  const lowerName = file.name.toLowerCase();
  const isAvifOrJfif = /\.(avif|jfif|heic|heif)$/i.test(lowerName) || file.type === 'image/avif';
  const isOversized = file.size > 420 * 1024;
  if (!isAvifOrJfif && !isOversized) return file;

  try {
    const bitmap = await createImageBitmap(file);
    const maxW = scope === 'cover' ? 1920 : scope === 'thumbnail' ? 1280 : 640;
    const scale = bitmap.width > maxW ? maxW / bitmap.width : 1;
    const targetW = Math.max(1, Math.round(bitmap.width * scale));
    const targetH = Math.max(1, Math.round(bitmap.height * scale));
    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      bitmap.close();
      return file;
    }
    ctx.drawImage(bitmap, 0, 0, targetW, targetH);
    bitmap.close();

    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, 'image/jpeg', scope === 'cover' ? 0.9 : 0.86)
    );
    if (!blob || blob.size === 0) return file;
    const stem = file.name.replace(/\.[^.]+$/, '') || scope;
    return new File([blob], `${stem}.jpg`, { type: 'image/jpeg' });
  } catch {
    return file;
  }
}

export async function apiUploadSmallAsset(
  file: File,
  scope: 'creator' | 'teacher' | 'thumbnail' | 'cover' | 'resource',
  targetId = 'general'
): Promise<{
  publicMediaUrl: string;
  objectKey: string;
  poolId: string;
  poolIndex: number;
  fileSizeBytes: number;
}> {
  const normalized = await normalizeUploadedImageFile(file, scope);
  const form = new FormData();
  form.append('file', normalized);
  form.append('scope', scope);
  form.append('targetId', targetId);
  return apiFetch('/admin/uploads/small-asset', {
    method: 'POST',
    body: form,
  });
}

export function upgradeMediaEdgePath(pathOrUrl: string): string {
  if (!pathOrUrl || !pathOrUrl.includes('/api/courses/media?')) return pathOrUrl;
  const idx = pathOrUrl.indexOf('/api/courses/media?');
  const prefix = pathOrUrl.slice(0, idx);
  const query = pathOrUrl.slice(idx + '/api/courses/media?'.length);
  const params = new URLSearchParams(query);
  const key = params.get('key');
  if (!key) return pathOrUrl;
  const cleanKey = key.replace(/^r2p\d+::/, '');
  const baseName = cleanKey.split('/').pop() || 'media.jpg';
  const dotIdx = baseName.lastIndexOf('.');
  let ext = dotIdx > 0 ? baseName.slice(dotIdx + 1).toLowerCase() : 'jpg';
  if (ext === 'jfif' || ext === 'pjpeg' || ext === 'pjp' || ext === 'jpeg') {
    ext = 'jpg';
  } else if (!/^(jpg|png|webp|avif|gif|svg|ico|bmp)$/.test(ext)) {
    ext = 'jpg';
  }
  const stem =
    (dotIdx > 0 ? baseName.slice(0, dotIdx) : baseName)
      .replace(/[^a-zA-Z0-9_-]/g, '_')
      .slice(0, 48) || 'asset';
  return `${prefix}/api/courses/media/${stem}.${ext}?${query}`;
}

export function resolveApiUrl(pathOrUrl: string): string {
  if (!pathOrUrl) return '';
  const upgraded = upgradeMediaEdgePath(pathOrUrl);
  if (upgraded.startsWith('http://') || upgraded.startsWith('https://')) return upgraded;
  const origin = API_BASE.replace(/\/api$/, '');
  return `${origin}${upgraded}`;
}

export function formatDuration(seconds: number): string {
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = Math.floor(seconds % 60);
  if (h > 0) return `${h}h ${m}m`;
  if (m > 0) return `${m}m ${s.toString().padStart(2, '0')}s`;
  return `${s}s`;
}

export function formatPrice(cents: number): string {
  if (cents <= 0) return 'Free';
  const taka = cents / 100;
  return Number.isInteger(taka) ? `৳${taka}` : `৳${taka.toFixed(2)}`;
}
