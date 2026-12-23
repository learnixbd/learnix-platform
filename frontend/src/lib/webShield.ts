import { isNativeMobile } from './nativeSecurity';
import { getSyncedTimestampMs } from './deviceCrypto';

declare global {
  interface Window {
    __LEARNIX_SHIELD_TRIPPED__?: string;
    __LEARNIX_TRIGGER_LOCKDOWN__?: (reason: string) => void;
    __copyEnablePatched?: boolean;
  }
}

/**
 * Capture native browser fetch immediately at module load inside a private closure
 * so injected link-capture scripts / extensions cannot monkey-patch window.fetch
 * to intercept Learnix BSA stream requests.
 */
const nativeFetch: typeof window.fetch =
  typeof window !== 'undefined' ? window.fetch.bind(window) : fetch;
const nativeFnToString = Function.prototype.toString;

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
let watcherIntervalId: number | null = null;
let devToolsStrikeCount = 0;
let baselineDpr: number | null = null;
let baselineWidthGap: number | null = null;
let baselineHeightGap: number | null = null;

function isNativeFn(fn: unknown): boolean {
  if (typeof fn !== 'function') return false;
  try {
    return nativeFnToString.call(fn).includes('[native code]');
  } catch {
    return false;
  }
}

function isDesktopBrowser(): boolean {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') return false;
  if (isNativeMobile()) return false;
  const ua = navigator.userAgent || '';
  if (/Android|iPhone|iPad|iPod|Mobile|LearnixAndroid/i.test(ua)) return false;
  if (typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches) {
    return false;
  }
  return true;
}

function detectExtensionOrPrototypeTamper(): string | null {
  if (typeof window === 'undefined' || isNativeMobile()) return null;

  if (window.__LEARNIX_SHIELD_TRIPPED__) {
    return window.__LEARNIX_SHIELD_TRIPPED__;
  }

  try {
    if (
      '__copyEnablePatched' in window ||
      Boolean(Object.getOwnPropertyDescriptor(window, '__copyEnablePatched')) ||
      '__allowCopy__' in window ||
      '_copy_enable_' in window ||
      '__rightToCopy__' in window
    ) {
      return 'Security-bypass browser extension detected';
    }
  } catch {
    // ignore
  }

  try {
    const canary = document.createElement('div');
    let contextDelivered = false;
    let copyDelivered = false;
    canary.addEventListener('contextmenu', (ev) => {
      contextDelivered = true;
      ev.preventDefault();
    });
    canary.addEventListener('copy', (ev) => {
      copyDelivered = true;
      ev.preventDefault();
    });
    const ev1 = new Event('contextmenu', { bubbles: true, cancelable: true });
    const ev2 = new Event('copy', { bubbles: true, cancelable: true });
    canary.dispatchEvent(ev1);
    canary.dispatchEvent(ev2);
    if (!contextDelivered || !copyDelivered || !ev1.defaultPrevented || !ev2.defaultPrevented) {
      return 'Event-blocking bypass extension detected';
    }

    const probeHandler = () => false;
    canary.oncontextmenu = probeHandler;
    canary.oncopy = probeHandler;
    if (canary.oncontextmenu !== probeHandler || canary.oncopy !== probeHandler) {
      return 'DOM handler override extension detected';
    }
  } catch {
    // ignore
  }

  try {
    if (!isNativeFn(window.Function)) {
      // Extensions like Copy Enable strip /\bdebugger\b/g from Function strings
      // eslint-disable-next-line no-new-func
      const testFn = new window.Function('return "debugger";');
      if (testFn() !== 'debugger') {
        return 'Anti-protection script extension detected';
      }
    }
  } catch {
    // ignore
  }

  try {
    const ow = Object.getOwnPropertyDescriptor(window, 'outerWidth');
    const oh = Object.getOwnPropertyDescriptor(window, 'outerHeight');
    if ((ow?.get && !isNativeFn(ow.get)) || (oh?.get && !isNativeFn(oh.get))) {
      return 'Viewport-spoofing inspect extension detected';
    }
  } catch {
    // ignore
  }

  return null;
}

export function isTamperActive(): boolean {
  if (typeof window !== 'undefined' && window.__LEARNIX_SHIELD_TRIPPED__) {
    tamperDetected = true;
  }
  return tamperDetected;
}

export function onTamperDetected(listener: TamperListener): () => void {
  tamperListeners.add(listener);
  if (tamperDetected && typeof window !== 'undefined') {
    try {
      listener(window.__LEARNIX_SHIELD_TRIPPED__ || 'Security policy violation');
    } catch {
      // ignore
    }
  }
  return () => {
    tamperListeners.delete(listener);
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
  if (typeof window !== 'undefined' && typeof window.__LEARNIX_TRIGGER_LOCKDOWN__ === 'function') {
    window.__LEARNIX_TRIGGER_LOCKDOWN__(reason);
  }
}

export function resetTamperState() {
  tamperDetected = false;
}

/**
 * Installs Web Anti-Inspect, Anti-Extension, Anti-Tamper & Anti-Capture Shield:
 * - Detects and blocks MAIN-world & ISOLATED-world security-bypass extensions (Copy Enable, Allow Copy, etc.)
 * - Blocks right-click inspect, F12, Ctrl+Shift+I/J/C/K, Cmd+Opt+I/J/C, Ctrl+U, Ctrl+S
 * - Detects docked DevTools across the entire web application on desktop browsers
 * - Immediately wipes sensitive DOM and revokes active BSA video stream sessions when triggered
 */
export function initWebShield(): boolean {
  if (typeof window === 'undefined' || isNativeMobile()) return false;

  const immediateTamper = detectExtensionOrPrototypeTamper();
  if (immediateTamper) {
    triggerTamper(immediateTamper);
    return true;
  }

  if (shieldInitialized) return tamperDetected;
  shieldInitialized = true;

  window.addEventListener('learnix:tamper', (evt: Event) => {
    const reason =
      (evt as CustomEvent<{ reason?: string }>)?.detail?.reason || 'Browser inspection detected';
    triggerTamper(reason);
  });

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
      console.clear = noop;
    } catch {
      // ignore
    }
  }

  // Block right-click context menu on web
  window.addEventListener(
    'contextmenu',
    (e) => {
      e.preventDefault();
      e.stopPropagation();
    },
    { capture: true }
  );

  // Block DevTools, View Source, and Save Page shortcuts
  window.addEventListener(
    'keydown',
    (e) => {
      const key = (e.key || '').toLowerCase();
      const code = e.keyCode || 0;
      const ctrlOrMeta = e.ctrlKey || e.metaKey;
      const macInspect =
        e.metaKey && e.altKey && (key === 'i' || key === 'j' || key === 'c' || key === 'k' || key === 'u');
      const winInspect =
        ctrlOrMeta && e.shiftKey && (key === 'i' || key === 'j' || key === 'c' || key === 'k');
      const viewOrSave = ctrlOrMeta && !e.shiftKey && (key === 'u' || key === 's');

      if (e.key === 'F12' || code === 123 || macInspect || winInspect || viewOrSave) {
        e.preventDefault();
        e.stopImmediatePropagation();
        if (e.key === 'F12' || code === 123 || macInspect || winInspect) {
          triggerTamper('Developer tools shortcut blocked');
        }
      }
    },
    { capture: true }
  );

  // Continuous global anti-extension & desktop docked-DevTools watcher (zoom-safe X/Y asymmetry + DPR-aware delta)
  if (watcherIntervalId === null) {
    if (isDesktopBrowser() && window.outerWidth > 0 && window.outerHeight > 0 && window.innerWidth > 0 && window.innerHeight > 0) {
      baselineDpr = window.devicePixelRatio || 1;
      const zx0 = window.outerWidth / window.innerWidth;
      const zy0 = Math.max(1, window.outerHeight - 95) / window.innerHeight;
      const preOpenedAsymmetry = Math.abs(zx0 - zy0) > 0.24;
      baselineWidthGap = preOpenedAsymmetry ? 20 : Math.max(0, window.outerWidth - window.innerWidth);
      baselineHeightGap = preOpenedAsymmetry ? 95 : Math.max(0, window.outerHeight - window.innerHeight);
    }

    watcherIntervalId = window.setInterval(() => {
      const extHit = detectExtensionOrPrototypeTamper();
      if (extHit) {
        triggerTamper(extHit);
        return;
      }

      if (!isDesktopBrowser() || document.fullscreenElement) return;
      if (window.outerWidth <= 0 || window.outerHeight <= 0 || window.innerWidth <= 0 || window.innerHeight <= 0) {
        return;
      }

      const currentDpr = window.devicePixelRatio || 1;
      if (baselineDpr !== null && Math.abs(currentDpr - baselineDpr) > 0.02) {
        // User changed browser page zoom or moved window across DPI monitors — recalibrate cleanly
        baselineDpr = currentDpr;
        const zx = window.outerWidth / window.innerWidth;
        const zy = Math.max(1, window.outerHeight - 95) / window.innerHeight;
        if (Math.abs(zx - zy) <= 0.22) {
          baselineWidthGap = Math.max(0, window.outerWidth - window.innerWidth);
          baselineHeightGap = Math.max(0, window.outerHeight - window.innerHeight);
        }
        devToolsStrikeCount = 0;
        return;
      }

      const widthGap = window.outerWidth - window.innerWidth;
      const heightGap = window.outerHeight - window.innerHeight;
      const baseW = baselineWidthGap ?? 20;
      const baseH = baselineHeightGap ?? 95;

      const zx = window.outerWidth / window.innerWidth;
      const zy = Math.max(1, window.outerHeight - 95) / window.innerHeight;
      const asymmetricPanel = Math.abs(zx - zy) > 0.24 && (widthGap > 240 || heightGap > 260);
      const deltaDockedSide = widthGap - baseW > 170;
      const deltaDockedBottom = heightGap - baseH > 170;

      if (asymmetricPanel || deltaDockedSide || deltaDockedBottom) {
        devToolsStrikeCount += 1;
        if (devToolsStrikeCount >= 2) {
          triggerTamper('Browser inspection panel detected');
        }
      } else {
        devToolsStrikeCount = 0;
      }
    }, 1200);
  }

  return tamperDetected;
}
