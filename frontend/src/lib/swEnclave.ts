import { apiFetch } from './api';
import { buildDpopHeaders } from './deviceCrypto';
import { secureFetch } from './webShield';

export interface SwEnclaveMountInfo {
  streamType: 'HLS' | 'MP4';
  token: string;
  frameKey?: string;
  playPath: string;
}

/**
 * Module-private lexical table holding active stream handles (`mountId -> SwEnclaveMountInfo`).
 * NEVER stored in React `useState`, `useRef`, component `props`, or DOM attributes, so React Fiber
 * memory scrapers (`__reactFiber$` / `__reactContainer$`) see zero stream tokens or frame keys.
 */
const privateEnclaveMounts = new Map<string, SwEnclaveMountInfo>();
let mountSeq = 0;

function purgeLegacyEnclaveIdb(): void {
  if (typeof indexedDB === 'undefined') return;
  try {
    indexedDB.deleteDatabase('__lx_sw_enclave_v2__');
    indexedDB.deleteDatabase('__lx_sw_enclave_v1__');
  } catch {
    // ignore
  }
}

purgeLegacyEnclaveIdb();

function resolveApiOrigin(): string {
  if (import.meta.env.VITE_API_URL) {
    try {
      return new URL(import.meta.env.VITE_API_URL).origin;
    } catch {
      // fallback
    }
  }
  if (typeof window !== 'undefined' && window.location.hostname !== 'localhost') {
    return window.location.origin;
  }
  return 'http://localhost:4000';
}

export async function ensureActiveStreamEnclave(): Promise<boolean> {
  purgeLegacyEnclaveIdb();
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) {
    return false;
  }
  try {
    const reg = await navigator.serviceWorker.register('/lx-stream-sw.js?v=1.0.41', {
      scope: '/',
      updateViaCache: 'none',
    });

    await reg.update().catch(() => {});

    if (navigator.serviceWorker.controller) {
      return true;
    }

    await new Promise<void>((resolve) => {
      const timeout = window.setTimeout(resolve, 2800);
      const onController = () => {
        window.clearTimeout(timeout);
        navigator.serviceWorker.removeEventListener('controllerchange', onController);
        resolve();
      };
      navigator.serviceWorker.addEventListener('controllerchange', onController);

      const sw = reg.active || reg.waiting || reg.installing;
      if (sw && sw.state === 'activated' && navigator.serviceWorker.controller) {
        window.clearTimeout(timeout);
        navigator.serviceWorker.removeEventListener('controllerchange', onController);
        resolve();
      }
    });

    return Boolean(navigator.serviceWorker.controller);
  } catch {
    return false;
  }
}

export async function authorizeLessonViaSwEnclave<T>(
  lessonId: string,
  deviceId: string
): Promise<{ data: T; mountId: string }> {
  const ready = await ensureActiveStreamEnclave();
  if (!ready) {
    throw new Error(
      'Protected media worker is unavailable in this browser mode. Disable private/incognito restrictions or use the official Learnix Android app.'
    );
  }

  const canonicalAuthPath = `/api/video/lessons/${lessonId}/authorize`;
  const apiOrigin = resolveApiOrigin();

  const attemptEnclaveAuth = async (): Promise<Response> => {
    const dpopHeaders = await buildDpopHeaders('POST', canonicalAuthPath);
    return secureFetch('/__lx_v__/enclave-authorize', {
      method: 'POST',
      cache: 'no-store',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        lessonId,
        deviceId,
        apiOrigin,
        dpopHeaders,
      }),
    });
  };

  let resp = await attemptEnclaveAuth();
  if (resp.status === 401) {
    // Trigger automatic access-token cookie refresh via standard API client, then retry once
    await apiFetch('/auth/me').catch(() => {});
    resp = await attemptEnclaveAuth();
  }

  const rawJson = (await resp.json().catch(() => ({}))) as Record<string, unknown> & {
    error?: string;
    __enclave?: SwEnclaveMountInfo;
  };

  if (!resp.ok) {
    throw new Error(rawJson?.error || 'Unable to authorize video lesson');
  }

  const mountInfo = rawJson.__enclave;
  delete rawJson.__enclave;

  if (!mountInfo || !mountInfo.playPath || !mountInfo.token) {
    throw new Error('Unable to initialize encrypted media enclave. Please reload the page.');
  }

  mountSeq += 1;
  const mountId = `m_${mountSeq}_${Date.now().toString(36)}`;
  privateEnclaveMounts.set(mountId, mountInfo);

  return {
    data: rawJson as unknown as T,
    mountId,
  };
}

export function getPrivateEnclaveMount(mountId?: string | null): SwEnclaveMountInfo | null {
  if (!mountId) return null;
  return privateEnclaveMounts.get(mountId) || null;
}

export async function pingSwEnclaveMount(mountId?: string | null): Promise<boolean> {
  const info = getPrivateEnclaveMount(mountId);
  if (!info) return false;
  try {
    const resp = await secureFetch(`/__lx_v__/enclave-ping/${encodeURIComponent(info.token)}`, {
      method: 'GET',
      cache: 'no-store',
      credentials: 'same-origin',
    });
    return resp.ok;
  } catch {
    return true;
  }
}

export function revokeSwEnclaveMount(mountId?: string | null): void {
  let token: string | undefined;
  if (mountId) {
    const info = privateEnclaveMounts.get(mountId);
    token = info?.token;
    privateEnclaveMounts.delete(mountId);
  } else {
    privateEnclaveMounts.clear();
  }

  try {
    secureFetch('/__lx_v__/enclave-revoke', {
      method: 'POST',
      cache: 'no-store',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(token ? { token } : {}),
    }).catch(() => {});
  } catch {
    // ignore
  }
}
