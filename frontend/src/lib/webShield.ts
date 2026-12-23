import { isNativeMobile } from './nativeSecurity';
import { getSyncedTimestampMs } from './deviceCrypto';

/**
 * Capture native browser fetch immediately at module load inside a private closure
 * so injected link-capture scripts / extensions cannot monkey-patch window.fetch
 * to intercept Learnix BSA stream requests.
 */
const nativeFetch: typeof window.fetch =
  typeof window !== 'undefined' ? window.fetch.bind(window) : fetch;

export function secureFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  return nativeFetch(input, init);
}

function bytesToHex(buf: ArrayBuffer | Uint8Array): string {
  const arr = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  let out = '';
  for (let i = 0; i < arr.length; i++) {
    out += arr[i].toString(16).padStart(2, '0');
  }
  return out;
}

/**
 * Generates short-lived single-use cryptographic BSA proof headers:
 *   X-Learnix-Ts: unix ms timestamp
 *   X-Learnix-Nonce: random 12-byte hex nonce
 *   X-Learnix-Proof: HMAC-SHA256(proofSeed, `${METHOD}:${pathname}:${ts}:${nonce}`)
 */
export async function buildBsaProofHeaders(
  method: string,
  urlOrPath: string,
  proofSeed: string
): Promise<Record<string, string>> {
  let pathname = urlOrPath;
  try {
    if (urlOrPath.startsWith('http://') || urlOrPath.startsWith('https://')) {
      pathname = new URL(urlOrPath).pathname;
    } else {
      pathname = urlOrPath.split('?')[0];
    }
  } catch {
    pathname = urlOrPath.split('?')[0];
  }

  const ts = String(getSyncedTimestampMs());
  const nonceBytes = new Uint8Array(12);
  crypto.getRandomValues(nonceBytes);
  const nonce = bytesToHex(nonceBytes);

  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    'raw',
    enc.encode(proofSeed),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const canonical = `${method.toUpperCase()}:${pathname}:${ts}:${nonce}`;
  const sig = await crypto.subtle.sign('HMAC', key, enc.encode(canonical));

  return {
    'X-Learnix-Ts': ts,
    'X-Learnix-Nonce': nonce,
    'X-Learnix-Proof': bytesToHex(sig),
  };
}

type TamperListener = (reason: string) => void;
const tamperListeners = new Set<TamperListener>();
let shieldInitialized = false;
let tamperDetected = false;
let devToolsIntervalId: number | null = null;

let devToolsStrikeCount = 0;

function syncDevToolsWatcher() {
  if (typeof window === 'undefined' || isNativeMobile()) return;
  if (tamperListeners.size > 0 && devToolsIntervalId === null) {
    devToolsStrikeCount = 0;
    devToolsIntervalId = window.setInterval(() => {
      if (tamperListeners.size === 0) return;
      const widthGap = window.outerWidth - window.innerWidth;
      const heightGap = window.outerHeight - window.innerHeight;
      if (widthGap > 360 || heightGap > 360) {
        devToolsStrikeCount += 1;
        if (devToolsStrikeCount >= 2) {
          triggerTamper('Browser inspection panel detected');
        }
      } else {
        devToolsStrikeCount = 0;
      }
    }, 2500);
  } else if (tamperListeners.size === 0 && devToolsIntervalId !== null) {
    window.clearInterval(devToolsIntervalId);
    devToolsIntervalId = null;
    devToolsStrikeCount = 0;
  }
}

export function isTamperActive(): boolean {
  return tamperDetected;
}

export function onTamperDetected(listener: TamperListener): () => void {
  tamperListeners.add(listener);
  syncDevToolsWatcher();
  return () => {
    tamperListeners.delete(listener);
    syncDevToolsWatcher();
  };
}

function triggerTamper(reason: string) {
  if (tamperDetected) return;
  tamperDetected = true;
  for (const fn of tamperListeners) {
    try {
      fn(reason);
    } catch {
      // ignore listener errors
    }
  }
}

export function resetTamperState() {
  tamperDetected = false;
}

/**
 * Installs Web Anti-Inspect, Anti-Tamper & Anti-Capture Shield:
 * - Blocks right-click inspect, F12, Ctrl+Shift+I/J/C, Ctrl+U, Ctrl+S
 * - Neutralizes console output in production web builds
 * - Detects docked DevTools open and notifies active video players to immediately
 *   revoke the BSA stream ticket and wipe MSE video buffers
 */
export function initWebShield() {
  if (shieldInitialized || typeof window === 'undefined' || isNativeMobile()) return;
  shieldInitialized = true;

  // Purge any legacy client-stored auth tokens from localStorage
  try {
    localStorage.removeItem('learnix_access_token');
    localStorage.removeItem('learnix_refresh_token');
  } catch {
    // ignore
  }

  // Silence console inspection helpers in production web builds
  if (import.meta.env.PROD) {
    const noop = () => {};
    try {
      console.log = noop;
      console.info = noop;
      console.debug = noop;
      console.warn = noop;
      console.table = noop;
      console.dir = noop;
    } catch {
      // ignore
    }
  }

  // Block right-click context menu on web
  window.addEventListener(
    'contextmenu',
    (e) => {
      e.preventDefault();
    },
    { capture: true }
  );

  // Block DevTools, View Source, and Save Page shortcuts
  window.addEventListener(
    'keydown',
    (e) => {
      const key = e.key.toLowerCase();
      const ctrlOrMeta = e.ctrlKey || e.metaKey;
      const blocked =
        e.key === 'F12' ||
        (ctrlOrMeta && e.shiftKey && (key === 'i' || key === 'j' || key === 'c' || key === 'k')) ||
        (ctrlOrMeta && (key === 'u' || key === 's'));

      if (blocked) {
        e.preventDefault();
        e.stopPropagation();
        triggerTamper('Developer tools shortcut blocked');
      }
    },
    { capture: true }
  );
}
