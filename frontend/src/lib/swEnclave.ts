import { secureFetch } from './webShield';

export interface SwEnclavePublicKeys {
  ecdhPubHex: string;
  ecdsaPubSpkiB64: string;
}

export interface SwEnclaveMountResult {
  ok: boolean;
  streamType: 'HLS' | 'MP4';
  token: string;
  frameKey?: string;
  playPath: string;
  error?: string;
}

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
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) {
    return false;
  }
  try {
    const reg = await navigator.serviceWorker.register('/lx-stream-sw.js?v=1.0.39', {
      scope: '/',
      updateViaCache: 'none',
    });

    if (reg.waiting) {
      await reg.update().catch(() => {});
    }

    if (navigator.serviceWorker.controller) {
      return true;
    }

    // Wait for `self.clients.claim()` controllerchange on first install
    await new Promise<void>((resolve) => {
      const timeout = window.setTimeout(resolve, 2500);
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

export async function getSwEnclavePublicKeys(): Promise<SwEnclavePublicKeys> {
  const ready = await ensureActiveStreamEnclave();
  if (!ready) {
    throw new Error(
      'Protected media worker is unavailable in this browser mode. Disable private/incognito restrictions or use the official Learnix Android app.'
    );
  }

  const resp = await secureFetch('/__lx_v__/enclave-pubkey', {
    method: 'GET',
    cache: 'no-store',
    credentials: 'same-origin',
  });

  if (!resp.ok) {
    throw new Error('Unable to initialize protected media enclave. Please reload the page.');
  }

  const data = (await resp.json()) as SwEnclavePublicKeys;
  if (!data?.ecdhPubHex || !data?.ecdsaPubSpkiB64) {
    throw new Error('Incomplete media enclave public keys.');
  }
  return data;
}

export async function mountSwEnclaveStream(swEnvelope: string): Promise<SwEnclaveMountResult> {
  const ready = await ensureActiveStreamEnclave();
  if (!ready) {
    throw new Error('Protected media worker disconnected. Please reload the page.');
  }

  const resp = await secureFetch('/__lx_v__/enclave-mount', {
    method: 'POST',
    cache: 'no-store',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      swEnvelope,
      apiOrigin: resolveApiOrigin(),
    }),
  });

  const data = (await resp.json().catch(() => ({}))) as SwEnclaveMountResult;
  if (!resp.ok || !data?.ok || !data?.playPath) {
    throw new Error(data?.error || 'Unable to unlock encrypted video stream.');
  }
  return data;
}

export function revokeSwEnclaveStream(token?: string): void {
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
