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

export function hexToBytes(hex: string): Uint8Array<ArrayBuffer> {
  const clean = hex.trim();
  const buf = new ArrayBuffer(clean.length / 2);
  const out = new Uint8Array(buf);
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

/**
 * Unwraps an `LXDRM1.<ivHex>.<cipherHex>.<macHex>` AES-256-CTR + Encrypt-then-HMAC-SHA256
 * DRM envelope in WebCrypto RAM so raw stream paths & HLS manifests never appear in plaintext over the wire.
 */
export async function unsealDrmEnvelope(envelope: string, proofSeed: string): Promise<string> {
  if (!envelope.startsWith('LXDRM1.')) {
    throw new Error('Invalid DRM envelope');
  }
  const parts = envelope.split('.');
  if (parts.length !== 4) {
    throw new Error('Malformed DRM envelope');
  }
  const [, ivHex, cipherHex, macHex] = parts;
  const enc = new TextEncoder();

  const [encHashBuf, macHashBuf] = await Promise.all([
    crypto.subtle.digest('SHA-256', enc.encode(`lxdrm1-enc:${proofSeed}`)),
    crypto.subtle.digest('SHA-256', enc.encode(`lxdrm1-mac:${proofSeed}`)),
  ]);

  const macKey = await crypto.subtle.importKey(
    'raw',
    macHashBuf,
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['verify']
  );
  const macValid = await crypto.subtle.verify(
    'HMAC',
    macKey,
    hexToBytes(macHex),
    enc.encode(`LXDRM1.${ivHex}.${cipherHex}`)
  );
  if (!macValid) {
    throw new Error('DRM envelope integrity verification failed');
  }

  const aesKey = await crypto.subtle.importKey(
    'raw',
    encHashBuf,
    { name: 'AES-CTR' },
    false,
    ['decrypt']
  );
  const plainBuf = await crypto.subtle.decrypt(
    { name: 'AES-CTR', counter: hexToBytes(ivHex), length: 64 },
    aesKey,
    hexToBytes(cipherHex)
  );
  return new TextDecoder().decode(plainBuf);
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

const [nativeHasOwnStack, nativeStackIsDataProp]: [boolean, boolean] = (() => {
  try {
    (null as unknown as { x: number }).x;
  } catch (baseErr) {
    try {
      void (baseErr as Error).stack;
      const baseDesc = Object.getOwnPropertyDescriptor(baseErr, 'stack');
      return [Boolean(baseDesc), Boolean(baseDesc && 'value' in baseDesc)];
    } catch {
      // ignore
    }
  }
  return [false, false];
})();

function hasExtensionFrame(err: unknown): boolean {
  try {
    const stack = String((err as Error)?.stack || '');
    if (
      stack.includes('chrome-extension://') ||
      stack.includes('moz-extension://') ||
      stack.includes('safari-web-extension://') ||
      stack.includes('edge-extension://')
    ) {
      return true;
    }
    if (err && typeof err === 'object') {
      const desc = Object.getOwnPropertyDescriptor(err, 'stack');
      if (desc) {
        if (!nativeHasOwnStack) return true;
        if (!nativeStackIsDataProp && 'value' in desc) return true;
        if (typeof desc.get === 'function' && !nativeFnToString.call(desc.get).includes('[native code]')) {
          return true;
        }
      }
    }
    return false;
  } catch {
    return false;
  }
}

function isNativeGetterProxied(getterFn: unknown): boolean {
  if (typeof getterFn !== 'function' || typeof Error !== 'function') return false;
    const errCtor = Error as ErrorConstructor & {
      prepareStackTrace?: (
        err: Error,
        stackTraces: Array<{
          getFunctionName?: () => string | null;
          getFileName?: () => string | null;
          getLineNumber?: () => number | null;
        }>
      ) => unknown;
    };
    const prevPrepare = errCtor.prepareStackTrace;
    let capturedFrames: Array<{
      getFunctionName?: () => string | null;
      getFileName?: () => string | null;
      getLineNumber?: () => number | null;
    }> | null = null;
    try {
      errCtor.prepareStackTrace = (_err, structuredStack) => {
        capturedFrames = structuredStack;
        return '';
      };
      function _lxNativeGetterProbe() {
        (getterFn as (this: unknown) => unknown).call({});
      }
      try {
        _lxNativeGetterProbe();
      } catch (e) {
        void (e as Error).stack;
      }
      const frames = capturedFrames as Array<{
        getFunctionName?: () => string | null;
        getFileName?: () => string | null;
        getLineNumber?: () => number | null;
      }> | null;
      if (Array.isArray(frames) && frames.length > 0) {
        let probeIdx = -1;
        for (let fi = 0; fi < frames.length; fi += 1) {
          let fnName = '';
          try {
            fnName = String(frames[fi]?.getFunctionName?.() || '');
          } catch {
            // ignore
          }
          if (fnName === '_lxNativeGetterProbe') {
            probeIdx = fi;
            break;
          }
        }
        if (probeIdx > 1) {
          return true;
        }
        if (probeIdx === 1) {
          let topFile: string | null | undefined = null;
          let topLine: number | null | undefined = null;
          try {
            topFile = frames[0]?.getFileName?.();
            topLine = frames[0]?.getLineNumber?.();
          } catch {
            // ignore
          }
          if (topFile || topLine != null) {
            return true;
          }
        }
      }
  } catch {
    // ignore
  } finally {
    try {
      if (prevPrepare === undefined) {
        Reflect.deleteProperty(errCtor, 'prepareStackTrace');
      } else {
        errCtor.prepareStackTrace = prevPrepare;
      }
    } catch {
      // ignore
    }
  }
  return false;
}

function isNativeMethod(fn: unknown, expectedName?: string | string[]): boolean {
  if (typeof fn !== 'function') return false;
  try {
    const fnObj = fn as unknown as Record<string, unknown>;
    if ('prototype' in fnObj || Object.getOwnPropertyDescriptor(fnObj, 'prototype') !== undefined) {
      return false;
    }
    const fnName = typeof fnObj.name === 'string' ? fnObj.name : '';
    if (typeof expectedName === 'string' && fnName !== expectedName) {
      return false;
    }
    if (Array.isArray(expectedName) && !expectedName.includes(fnName)) {
      return false;
    }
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
    if (!isNativeMethod(Function.prototype.toString, 'toString')) {
      return 'Stealth prototype-masking extension detected';
    }
    try {
      Function.prototype.toString.call(null);
      return 'Tampered Function.prototype.toString detected';
    } catch (err) {
      const stack = String((err as Error)?.stack || '');
      const frameLines = stack.split('\n').slice(1).join('\n');
      if (
        stack.includes('chrome-extension://') ||
        stack.includes('moz-extension://') ||
        stack.includes('safari-web-extension://') ||
        (frameLines.match(/\btoString\b/g)?.length ?? 0) >= 2
      ) {
        return 'Wrapped Function.prototype.toString extension detected';
      }
    }
  } catch {
    // ignore
  }

  try {
    if (
      (window.eval && !isNativeMethod(window.eval, 'eval')) ||
      (window.setTimeout && !isNativeMethod(window.setTimeout, 'setTimeout')) ||
      (window.setInterval && !isNativeMethod(window.setInterval, 'setInterval')) ||
      (window.EventTarget?.prototype?.addEventListener &&
        !isNativeMethod(window.EventTarget.prototype.addEventListener, 'addEventListener'))
    ) {
      return 'Anti-protection hook extension detected';
    }
    if (window.Blob) {
      if (window.Blob.prototype && window.Blob.prototype.constructor !== window.Blob) {
        return 'Blob-hook bypass extension detected';
      }
      const probeBlob = new window.Blob(['if(0){debugger;}'], { type: 'text/javascript' });
      if (probeBlob.size !== 16) {
        return 'Worker-patching bypass extension detected';
      }
      const probeLongStr =
        '/* learnix_integrity_padding_0123456789012345678901234567890123456789 */ if(0){debugger;}';
      const probeLongBlob = new window.Blob([probeLongStr], { type: 'text/javascript' });
      if (probeLongBlob.size !== probeLongStr.length) {
        return 'Worker-patching bypass extension detected';
      }
      const probeWorkerStr = 'self.onmessage=function(){if(Math.random()<-1){debugger;}};';
      const probeWorkerBlob = new window.Blob([probeWorkerStr], { type: 'text/javascript' });
      if (probeWorkerBlob.size !== probeWorkerStr.length) {
        return 'Worker-patching bypass extension detected';
      }
      try {
        new (window.Blob as unknown as new (x: number) => Blob)(123);
      } catch (blobErr) {
        if (hasExtensionFrame(blobErr)) {
          return 'Proxy Blob-hook bypass extension detected';
        }
      }
    }
    try {
      const fnProbe = new window.Function('return function(){debugger;};');
      if (!nativeFnToString.call(fnProbe).includes('debugger')) {
        return 'Function-rewriting bypass extension detected';
      }
    } catch {
      // ignore if CSP blocks Function
    }
    try {
      const evalProbe = window.eval('(function(){debugger;})');
      if (typeof evalProbe === 'function' && !nativeFnToString.call(evalProbe).includes('debugger')) {
        return 'Eval-rewriting bypass extension detected';
      }
    } catch {
      // ignore if CSP blocks eval
    }
    try {
      (window.setTimeout as unknown as (this: unknown) => void).call({});
    } catch (tErr) {
      if (hasExtensionFrame(tErr)) {
        return 'Proxy timer-hook bypass extension detected';
      }
    }
    try {
      (window.setInterval as unknown as (this: unknown) => void).call({});
    } catch (iErr) {
      if (hasExtensionFrame(iErr)) {
        return 'Proxy interval-hook bypass extension detected';
      }
    }
    const cwDesc = window.HTMLIFrameElement?.prototype
      ? Object.getOwnPropertyDescriptor(window.HTMLIFrameElement.prototype, 'contentWindow')
      : undefined;
    if (cwDesc?.get) {
      let cwThrew = false;
      try {
        cwDesc.get.call({});
      } catch (cwErr) {
        cwThrew = true;
        if (hasExtensionFrame(cwErr)) {
          return 'Proxy iframe-hook bypass extension detected';
        }
      }
      if (!cwThrew) {
        return 'Iframe-getter spoof extension detected';
      }
    }
  } catch {
    // ignore
  }

  try {
    const ow = Object.getOwnPropertyDescriptor(window, 'outerWidth');
    const oh = Object.getOwnPropertyDescriptor(window, 'outerHeight');
    if (
      (ow?.get && !isNativeMethod(ow.get, ['get outerWidth', 'outerWidth', ''])) ||
      (oh?.get && !isNativeMethod(oh.get, ['get outerHeight', 'outerHeight', '']))
    ) {
      return 'Viewport-spoofing inspect extension detected';
    }
    if (ow?.get) {
      if (isNativeGetterProxied(ow.get)) {
        return 'Proxy viewport-spoofing inspect extension detected';
      }
      let owThrew = false;
      try {
        ow.get.call({});
      } catch (owErr) {
        owThrew = true;
        if (hasExtensionFrame(owErr)) {
          return 'Proxy viewport-spoofing extension detected';
        }
      }
      if (!owThrew) {
        return 'Viewport-spoofing inspect extension detected';
      }
    }
    if (oh?.get) {
      if (isNativeGetterProxied(oh.get)) {
        return 'Proxy viewport-spoofing inspect extension detected';
      }
      let ohThrew = false;
      try {
        oh.get.call({});
      } catch (ohErr) {
        ohThrew = true;
        if (hasExtensionFrame(ohErr)) {
          return 'Proxy viewport-spoofing extension detected';
        }
      }
      if (!ohThrew) {
        return 'Viewport-spoofing inspect extension detected';
      }
    }
    const iwDesc = Object.getOwnPropertyDescriptor(window, 'innerWidth');
    if (iwDesc?.get && iwDesc.configurable) {
      let innerReads = 0;
      Object.defineProperty(window, 'innerWidth', {
        get() {
          innerReads += 1;
          return iwDesc.get!.call(window);
        },
        configurable: true,
      });
      try {
        void window.outerWidth;
      } finally {
        Object.defineProperty(window, 'innerWidth', iwDesc);
      }
      if (innerReads > 0) {
        return 'Viewport-spoofing inspect extension detected';
      }
    }
    // Note: Do not compare outerHeight === innerHeight directly here, as macOS fullscreen,
    // tiling WMs, or mobile "Desktop site" mode can legitimately have outerHeight === innerHeight.
  } catch {
    // ignore
  }

  try {
    const adopted = (document as Document & { adoptedStyleSheets?: CSSStyleSheet[] }).adoptedStyleSheets;
    if (Array.isArray(adopted)) {
      for (const sheet of adopted) {
        try {
          const rules = sheet?.cssRules || [];
          for (let i = 0; i < rules.length; i += 1) {
            const txt = String(rules[i].cssText || '').replace(/\s+/g, '').toLowerCase();
            if (txt.includes('user-select:text!important')) {
              return 'Adopted-stylesheet bypass extension detected';
            }
          }
        } catch {
          // ignore cross-origin sheets
        }
      }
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

  // Silence console inspection helpers in production web builds (tagged so shield-boot recognizes our own noop)
  if (import.meta.env.PROD) {
    const noop: (() => void) & { __lx_noop__?: number } = () => {};
    try {
      Object.defineProperty(noop, '__lx_noop__', { value: 1 });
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
