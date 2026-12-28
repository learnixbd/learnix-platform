import { isNativeMobile, getNativeAppVersion, getNativeRequestProof } from './nativeSecurity';
import { secureFetch } from './webShield';
import {
  buildDpopHeaders,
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
// On Native Android App: Capacitor uses Bearer tokens as fallback alongside cookies.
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
 * Fetches a 60s single-use cryptographic challenge from the server and signs it
 * using this device's non-extractable WebCrypto ECDSA P-256 private key.
 */
export async function createSignedDeviceProof(): Promise<{
  challengeId: string;
  publicKeySpkiB64: string;
  signatureB64: string;
}> {
  const native = isNativeMobile();
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (native) headers['X-Learnix-Client'] = 'android-native';

  const res = await secureFetch(`${API_BASE}/auth/device-challenge`, {
    method: 'POST',
    credentials: 'include',
    headers,
    body: '{}',
  });
  if (!res.ok) {
    throw new Error('Failed to initialize cryptographic device challenge');
  }
  const data = (await res.json()) as {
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

        return secureFetch(refreshUrl, {
          method: 'POST',
          credentials: 'include',
          headers,
          body: JSON.stringify(native && rt ? { refreshToken: rt } : {}),
        });
      })
      .then(async (res) => {
        if (!res.ok) {
          clearAuthTokens();
          return false;
        }
        const data = await res.json();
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

  // Attach per-request ECDSA-SHA256 DPoP proof signed by non-extractable device key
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
  if (!(options.body instanceof FormData) && !(options.body instanceof Blob) && !headers['Content-Type']) {
    headers['Content-Type'] = 'application/json';
  }
  if (native && token) {
    headers.Authorization = `Bearer ${token}`;
  }

  const res = await secureFetch(fullUrl, {
    ...options,
    credentials: 'include',
    headers,
  });

  // Continuously keep client clock synced with backend to prevent BSA/DPoP timestamp expiry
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

  if (res.status === 401 && retry && endpoint !== '/auth/refresh') {
    const refreshed = await attemptTokenRefresh();
    if (refreshed) {
      return apiFetch<T>(endpoint, options, false);
    }
  }

  const text = await res.text();
  const data = text ? JSON.parse(text) : {};
  if (res.status === 426 && data.code === 'APP_UPDATE_REQUIRED' && data.release) {
    window.dispatchEvent(new CustomEvent('learnix:force-update', { detail: data.release }));
    throw new Error(data.error || 'App update required');
  }
  if (!res.ok) {
    throw new Error(data.error || `Request failed (${res.status})`);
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
  const form = new FormData();
  form.append('file', file);
  form.append('scope', scope);
  form.append('targetId', targetId);
  return apiFetch('/admin/uploads/small-asset', {
    method: 'POST',
    body: form,
  });
}

export function resolveApiUrl(pathOrUrl: string): string {
  if (pathOrUrl.startsWith('http://') || pathOrUrl.startsWith('https://')) return pathOrUrl;
  const origin = API_BASE.replace(/\/api$/, '');
  return `${origin}${pathOrUrl}`;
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
