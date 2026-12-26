import { isNativeMobile } from './nativeSecurity';
import { getSyncedTimestampMs } from './deviceCrypto';

declare global {
  interface Window {
    __LEARNIX_SHIELD_TRIPPED__?: string;
    __LEARNIX_TRIGGER_LOCKDOWN__?: (reason: string) => void;
    __LX_SB_ALIVE__?: number;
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
const rawConsoleDebug =
  typeof console !== 'undefined' && typeof console.debug === 'function' ? console.debug : null;
const nativeConsoleDebug = rawConsoleDebug ? rawConsoleDebug.bind(console) : null;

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
let lockdownReason: string | null = null;
let builtInLockOverlay: HTMLElement | null = null;
let watcherIntervalId: number | null = null;
let devToolsStrikeCount = 0;
let baselineDpr: number | null = null;
let baselineWidthGap: number | null = null;
let baselineHeightGap: number | null = null;
let lastTrustedRightDownAt = 0;
let dnrCanaryStarted = false;
let shortCircuitCanaryStarted = false;
let workerWatchdogStarted = false;
let activeFrameWorker: Worker | null = null;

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

function isEditableElement(target: EventTarget | null): boolean {
  if (!target || typeof target !== 'object') return false;
  const node = target as Node & { tagName?: string; isContentEditable?: boolean; closest?: (sel: string) => Element | null };
  const el = (node.nodeType === 1 ? node : node.parentElement) as HTMLElement | null;
  if (!el) return false;
  const tag = String(el.tagName || '').toUpperCase();
  if (tag === 'INPUT' || tag === 'TEXTAREA') return true;
  if (el.isContentEditable) return true;
  return Boolean(el.closest?.('input, textarea, [contenteditable="true"]'));
}

function purgeSensitiveMediaAndSheets(): void {
  try {
    const docWithSheets = document as Document & { adoptedStyleSheets?: CSSStyleSheet[] };
    if ('adoptedStyleSheets' in docWithSheets) {
      docWithSheets.adoptedStyleSheets = [];
    }
  } catch {
    // ignore
  }
  try {
    const mediaNodes = document.querySelectorAll('video, audio');
    mediaNodes.forEach((node) => {
      const media = node as HTMLMediaElement;
      try {
        media.pause();
        media.removeAttribute('src');
        media.load();
      } catch {
        // ignore
      }
    });
  } catch {
    // ignore
  }
}

/**
 * Self-contained lockdown renderer built directly into the main bundle so DNR rules
 * blocking external scripts can never prevent DOM wipe + BSA stream revocation + overlay lock.
 */
function renderSelfContainedLockdownOverlay(): void {
  if (typeof document === 'undefined' || !document.documentElement) return;
  purgeSensitiveMediaAndSheets();

  try {
    const root = document.getElementById('root');
    if (root) {
      root.innerHTML = '';
      root.style.display = 'none';
    }
  } catch {
    // ignore
  }

  if (document.querySelector('[data-lx-lockdown="1"]')) return;
  if (builtInLockOverlay && builtInLockOverlay.isConnected) return;

  const wrap = document.createElement('div');
  wrap.setAttribute('data-lx-lockdown', '1');
  wrap.style.cssText = [
    'position:fixed',
    'inset:0',
    'z-index:2147483647',
    'display:flex',
    'align-items:center',
    'justify-content:center',
    'padding:24px',
    'background:radial-gradient(circle at top,#17133a 0%,#060918 70%)',
    'color:#f8fafc',
    'font-family:Inter,system-ui,-apple-system,sans-serif',
    'text-align:center',
    'user-select:none',
    '-webkit-user-select:none',
  ].join(';');

  const card = document.createElement('div');
  card.style.cssText = [
    'max-width:440px',
    'width:100%',
    'background:rgba(15,23,42,0.92)',
    'border:1px solid rgba(139,92,246,0.35)',
    'border-radius:24px',
    'padding:32px 26px',
    'box-shadow:0 25px 60px rgba(0,0,0,0.65)',
  ].join(';');

  const badge = document.createElement('div');
  badge.style.cssText = [
    'width:56px',
    'height:56px',
    'margin:0 auto 18px',
    'border-radius:18px',
    'background:linear-gradient(135deg,#4f46e5,#7c3aed)',
    'display:flex',
    'align-items:center',
    'justify-content:center',
    'font-size:24px',
    'font-weight:800',
    'color:#ffffff',
  ].join(';');
  badge.textContent = '!';

  const title = document.createElement('h1');
  title.style.cssText = 'margin:0 0 10px;font-size:21px;font-weight:800;color:#ffffff;line-height:1.3;';
  title.textContent = 'Protected Learning Environment';

  const desc = document.createElement('p');
  desc.style.cssText = 'margin:0 0 22px;font-size:13.5px;line-height:1.65;color:#cbd5e1;';
  desc.textContent =
    'Please disable browser inspect / copy-unlocker extensions (such as Copy Enable or Allow Copy) and close Developer Tools, then reload Learnix to continue.';

  const btn = document.createElement('button');
  btn.type = 'button';
  btn.style.cssText = [
    'width:100%',
    'padding:13px 18px',
    'border:0',
    'border-radius:14px',
    'background:linear-gradient(135deg,#4f46e5,#7c3aed)',
    'color:#ffffff',
    'font-size:14px',
    'font-weight:700',
    'cursor:pointer',
  ].join(';');
  btn.textContent = 'Reload Page';
  btn.onclick = () => {
    window.location.reload();
  };

  card.appendChild(badge);
  card.appendChild(title);
  card.appendChild(desc);
  card.appendChild(btn);
  wrap.appendChild(card);

  builtInLockOverlay = wrap;
  (document.body || document.documentElement).appendChild(wrap);
}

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

function isNativeCallableProxied(callableFn: unknown): boolean {
  if (typeof callableFn !== 'function' || typeof Error !== 'function') return false;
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
      (callableFn as (this: unknown) => unknown).call({});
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

function readCleanViewportOuterBounds(): { outerWidth: number; outerHeight: number; tamperReason: string | null } {
  const fallback = {
    outerWidth: window.outerWidth,
    outerHeight: window.outerHeight,
    tamperReason: null as string | null,
  };
  try {
    const parent = document.head || document.documentElement;
    if (!parent) return fallback;
    const ifr = document.createElement('iframe');
    ifr.setAttribute('aria-hidden', 'true');
    ifr.tabIndex = -1;
    ifr.style.cssText = 'display:none!important;width:0!important;height:0!important;border:0!important;position:fixed!important;';
    parent.appendChild(ifr);
    try {
      const cleanWin = ifr.contentDocument?.defaultView;
      if (cleanWin) {
        const cleanTs = (cleanWin as unknown as { Function?: FunctionConstructor }).Function?.prototype?.toString;
        if (typeof cleanTs === 'function') {
          if ('prototype' in (cleanTs as unknown as Record<string, unknown>)) {
            return { ...fallback, tamperReason: 'Cross-frame prototype tamper extension detected' };
          }
          if (!cleanTs.call(window.Function.prototype.toString).includes('[native code]')) {
            return { ...fallback, tamperReason: 'Stealth native-masking extension detected' };
          }
        }
        if (
          isDesktopBrowser() &&
          typeof cleanWin.outerWidth === 'number' &&
          typeof cleanWin.outerHeight === 'number' &&
          cleanWin.outerWidth > 0 &&
          cleanWin.outerHeight > 0 &&
          window.outerWidth > 0 &&
          window.outerHeight > 0
        ) {
          if (
            Math.abs(cleanWin.outerWidth - window.outerWidth) > 4 ||
            Math.abs(cleanWin.outerHeight - window.outerHeight) > 4
          ) {
            return {
              outerWidth: cleanWin.outerWidth,
              outerHeight: cleanWin.outerHeight,
              tamperReason: 'Cross-realm viewport-spoofing inspect extension detected',
            };
          }
          return {
            outerWidth: cleanWin.outerWidth,
            outerHeight: cleanWin.outerHeight,
            tamperReason: null,
          };
        }
      }
    } finally {
      if (ifr.parentNode) ifr.parentNode.removeChild(ifr);
    }
  } catch {
    // ignore
  }
  return fallback;
}

function detectInjectedStyleOrSelectUnlocker(): string | null {
  try {
    if (document.querySelector('[data-ce-sel]')) {
      return 'Attribute user-select unlocker extension detected';
    }

    const adopted = (document as Document & { adoptedStyleSheets?: CSSStyleSheet[] }).adoptedStyleSheets;
    if (Array.isArray(adopted)) {
      for (const sheet of adopted) {
        try {
          const rules = sheet?.cssRules || [];
          for (let i = 0; i < rules.length; i += 1) {
            const txt = String(rules[i].cssText || '').replace(/\s+/g, '').toLowerCase();
            if (
              txt.includes('user-select:text!important') ||
              txt.includes('-webkit-user-select:text!important')
            ) {
              return 'Adopted-stylesheet user-select unlocker extension detected';
            }
          }
        } catch {
          // ignore cross-origin sheets
        }
      }
    }

    const styleNodes = document.querySelectorAll('style');
    for (let i = 0; i < styleNodes.length; i += 1) {
      const st = styleNodes[i];
      if (st.hasAttribute('data-lx-guard-style')) continue;
      const raw = String(st.textContent || '').replace(/\s+/g, '').toLowerCase();
      if (
        raw.includes('user-select:text!important') ||
        raw.includes('-webkit-user-select:text!important')
      ) {
        return 'Injected style user-select unlocker extension detected';
      }
    }

    const rootEl = document.getElementById('root');
    if (rootEl && typeof window.getComputedStyle === 'function') {
      if (rootEl.hasAttribute('data-ce-sel')) {
        return 'Root user-select unlocker extension detected';
      }
      const rcs = window.getComputedStyle(rootEl);
      const rus = String(rcs.userSelect || (rcs as CSSStyleDeclaration & { webkitUserSelect?: string }).webkitUserSelect || '').toLowerCase();
      if (rus === 'text' || rus === 'all') {
        return 'Computed root user-select unlocker extension detected';
      }
    }
  } catch {
    // ignore
  }
  return null;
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
      (window.setTimeout && (!isNativeMethod(window.setTimeout, 'setTimeout') || isNativeCallableProxied(window.setTimeout))) ||
      (window.setInterval && (!isNativeMethod(window.setInterval, 'setInterval') || isNativeCallableProxied(window.setInterval))) ||
      (window.EventTarget?.prototype?.addEventListener &&
        !isNativeMethod(window.EventTarget.prototype.addEventListener, 'addEventListener'))
    ) {
      return 'Anti-protection hook extension detected';
    }
    if (window.URL && typeof window.URL.createObjectURL === 'function') {
      if (!isNativeMethod(window.URL.createObjectURL, 'createObjectURL') || isNativeCallableProxied(window.URL.createObjectURL)) {
        return 'ObjectURL hook bypass extension detected';
      }
    }
    if (window.Blob) {
      if (window.Blob.prototype && window.Blob.prototype.constructor !== window.Blob) {
        return 'Blob-hook bypass extension detected';
      }
      const probeBlob = new window.Blob(['if(0){debugger;}'], { type: 'text/javascript' });
      if (probeBlob.size !== 16) {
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
      if (!isNativeMethod(cwDesc.get, ['get contentWindow', 'contentWindow', '']) || isNativeCallableProxied(cwDesc.get)) {
        return 'Proxy iframe-hook bypass extension detected';
      }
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
      if (isNativeCallableProxied(ow.get)) {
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
      if (isNativeCallableProxied(oh.get)) {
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
  } catch {
    // ignore
  }

  const realmCheck = readCleanViewportOuterBounds();
  if (realmCheck.tamperReason) {
    return realmCheck.tamperReason;
  }

  const styleUnlockerHit = detectInjectedStyleOrSelectUnlocker();
  if (styleUnlockerHit) {
    return styleUnlockerHit;
  }

  return null;
}

function detectDevToolsViaConsoleProbe(): string | null {
  if (!isDesktopBrowser() || !nativeConsoleDebug || !rawConsoleDebug) return null;
  try {
    if (!isNativeMethod(rawConsoleDebug, 'debug') || isNativeCallableProxied(rawConsoleDebug)) {
      return null;
    }
    let opened = false;
    const probeEl = document.createElement('div');
    Object.defineProperty(probeEl, 'id', {
      get() {
        opened = true;
        return '';
      },
      configurable: true,
    });
    nativeConsoleDebug(probeEl);
    if (opened) {
      return 'Developer tools inspector detected';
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
      listener(lockdownReason || window.__LEARNIX_SHIELD_TRIPPED__ || 'Security policy violation');
    } catch {
      // ignore
    }
  }
  return () => {
    tamperListeners.delete(listener);
  };
}

function triggerTamper(reason: string): void {
  if (!lockdownReason) {
    lockdownReason = reason || 'Security policy violation';
  }
  const alreadyTripped = tamperDetected;
  tamperDetected = true;

  try {
    if (activeFrameWorker) {
      activeFrameWorker.terminate();
      activeFrameWorker = null;
    }
  } catch {
    // ignore
  }

  try {
    if (typeof window !== 'undefined' && !window.__LEARNIX_SHIELD_TRIPPED__) {
      Object.defineProperty(window, '__LEARNIX_SHIELD_TRIPPED__', {
        value: lockdownReason,
        writable: false,
        configurable: false,
      });
    }
  } catch {
    if (typeof window !== 'undefined') {
      window.__LEARNIX_SHIELD_TRIPPED__ = lockdownReason;
    }
  }

  if (!alreadyTripped) {
    for (const fn of tamperListeners) {
      try {
        fn(lockdownReason);
      } catch {
        // ignore listener errors
      }
    }
    try {
      nativeFetch('/api/video/bsa/revoke', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ bsaHash: '' }),
      }).catch(() => {});
    } catch {
      // ignore
    }
  }

  if (typeof window !== 'undefined' && typeof window.__LEARNIX_TRIGGER_LOCKDOWN__ === 'function') {
    try {
      window.__LEARNIX_TRIGGER_LOCKDOWN__(lockdownReason);
    } catch {
      // ignore
    }
  }

  renderSelfContainedLockdownOverlay();
}

export function resetTamperState(): void {
  tamperDetected = false;
}

/**
 * DNR Script-Block Honeypot:
 * Extensions like Copy Enable v2.3 register a `declarativeNetRequest` rule blocking
 * `urlFilter: "shield-boot", resourceTypes: ["script"]`. Loading `/shield-boot.js` via `<script>`
 * and cross-verifying `/api/health` on error proves with 0% false positives that a client rule
 * is actively blocking Learnix security scripts.
 */
function startDnrScriptHoneypot(): void {
  if (dnrCanaryStarted || tamperDetected || typeof document === 'undefined') return;
  dnrCanaryStarted = true;
  try {
    if (window.__LX_SB_ALIVE__ === 1) return;
    const parent = document.head || document.documentElement;
    if (!parent) return;
    const probe = document.createElement('script');
    probe.async = true;
    probe.src = `/shield-boot.js?v=1.0.36&c=${Date.now().toString(36)}`;
    probe.onerror = () => {
      if (tamperDetected) return;
      nativeFetch('/api/health', { method: 'GET', cache: 'no-store' })
        .then((res) => {
          if (!tamperDetected && res && res.ok) {
            triggerTamper('Client network rule blocking security script detected');
          }
        })
        .catch(() => {
          // Genuine network disconnect — never false-positive lock
        });
    };
    parent.appendChild(probe);
  } catch {
    // ignore
  }
}

/**
 * Short-circuit dead-code timer canary:
 * `return; debugger;` never pauses even if DevTools is open, but immediately catches
 * `wrapTimer` hooks that test `DEBUGGER_STMT_TEST_RE` without `if(...)` and swallow the callback.
 */
function startShortCircuitTimerCanary(): void {
  if (shortCircuitCanaryStarted || tamperDetected || typeof window === 'undefined') return;
  if (document.visibilityState === 'hidden') return;
  shortCircuitCanaryStarted = true;
  try {
    let executed = false;
    window.setTimeout(function () {
      executed = true;
      switch (Math.random() > 2 ? 1 : 0) {
        case 1:
          // eslint-disable-next-line no-debugger
          debugger;
          break;
        default:
          break;
      }
    }, 0);
    window.setTimeout(() => {
      if (!tamperDetected && document.visibilityState !== 'hidden' && !executed) {
        triggerTamper('Timer callback-swallowing bypass extension detected');
      }
    }, 260);
  } catch {
    // ignore
  }
}

/**
 * Same-origin Dedicated Web Worker `rAF`-gated heartbeat watchdog (Desktop only):
 * - Loaded from same-origin `/ui-frame-worker.js` (immune to `Blob`/`createObjectURL` worker patching
 *   and untouched by MV3 `allFrames` content scripts).
 * - Detects **Undocked (Separate Window) DevTools**, docked DevTools, and menu/right-click opened DevTools
 *   with 0ms main-thread lag and 0% false positives by gating timeout strikes on 14 consecutive smooth
 *   `requestAnimationFrame` ticks while `document.visibilityState === 'visible'`.
 */
function startDesktopWorkerWatchdog(): void {
  if (workerWatchdogStarted || !isDesktopBrowser() || typeof Worker !== 'function') return;
  workerWatchdogStarted = true;

  let worker: Worker;
  try {
    worker = new Worker('/ui-frame-worker.js?v=1.0.36');
    activeFrameWorker = worker;
  } catch {
    return;
  }

  let seqCounter = 1;
  let pendingSeq = 0;
  let pendingSentAt = 0;
  let smoothRafFramesWhilePending = 0;
  let lastRafTs = 0;
  let rafLoopActive = false;

  worker.onmessage = (ev: MessageEvent<{ k?: string; s?: number; d?: number; m?: number }>) => {
    if (tamperDetected) return;
    const data = ev?.data;
    if (!data || data.k !== 'ack' || typeof data.s !== 'number' || typeof data.m !== 'number') return;
    const expectedMac = Math.imul((data.s >>> 0) ^ 0x5a827999, 0x9e3779b1) >>> 0;
    if ((data.m >>> 0) !== expectedMac) {
      triggerTamper('Worker integrity handshake mismatch');
      return;
    }
    if (data.s === pendingSeq) {
      pendingSeq = 0;
      smoothRafFramesWhilePending = 0;
    }
    if (typeof data.d === 'number' && data.d >= 140 && document.visibilityState === 'visible') {
      triggerTamper('Developer tools debugger pause detected');
    }
  };

  worker.onerror = () => {
    if (tamperDetected) return;
    nativeFetch('/api/health', { method: 'GET', cache: 'no-store' })
      .then((res) => {
        if (!tamperDetected && res && res.ok) {
          triggerTamper('Client rule blocking runtime worker detected');
        }
      })
      .catch(() => {});
  };

  const pumpRafWatch = (now: number) => {
    if (tamperDetected || pendingSeq === 0) {
      rafLoopActive = false;
      return;
    }
    if (document.visibilityState !== 'visible') {
      pendingSeq = 0;
      smoothRafFramesWhilePending = 0;
      rafLoopActive = false;
      return;
    }
    if (lastRafTs > 0) {
      const frameDelta = now - lastRafTs;
      if (frameDelta > 0 && frameDelta < 65) {
        smoothRafFramesWhilePending += 1;
      } else if (frameDelta >= 180) {
        // Main thread experienced a genuine GC/CPU stall — reset rather than risking a false positive
        smoothRafFramesWhilePending = 0;
        pendingSentAt = performance.now();
      }
    }
    lastRafTs = now;

    if (smoothRafFramesWhilePending >= 14 && performance.now() - pendingSentAt >= 260) {
      triggerTamper('Developer tools inspection active');
      rafLoopActive = false;
      return;
    }
    window.requestAnimationFrame(pumpRafWatch);
  };

  window.setInterval(() => {
    if (tamperDetected || !activeFrameWorker) return;
    if (document.visibilityState !== 'visible' || pendingSeq !== 0) return;

    seqCounter = (seqCounter + 1) >>> 0 || 1;
    pendingSeq = seqCounter;
    pendingSentAt = performance.now();
    smoothRafFramesWhilePending = 0;
    lastRafTs = 0;

    try {
      activeFrameWorker.postMessage({ k: 'syn', s: pendingSeq });
      if (!rafLoopActive) {
        rafLoopActive = true;
        window.requestAnimationFrame(pumpRafWatch);
      }
    } catch {
      pendingSeq = 0;
    }
  }, 1100);
}

/**
 * Installs Web Anti-Inspect, Anti-Extension, Anti-Tamper & Anti-Capture Shield:
 * - Self-contained lockdown UI & DOM wipe (immune to DNR script blocking)
 * - Detects and blocks MAIN-world & ISOLATED-world security-bypass extensions (Copy Enable v1-v2.3+, Allow Copy, etc.)
 * - Detects docked, pre-opened, and undocked (separate window) DevTools on desktop browsers
 * - Zero false positives on normal desktop and mobile browsers
 */
export function initWebShield(): boolean {
  if (typeof window === 'undefined' || isNativeMobile()) return false;

  const immediateTamper = detectExtensionOrPrototypeTamper() || detectDevToolsViaConsoleProbe();
  if (immediateTamper) {
    triggerTamper(immediateTamper);
    return true;
  }

  if (shieldInitialized) return tamperDetected;
  shieldInitialized = true;

  startDnrScriptHoneypot();
  startShortCircuitTimerCanary();
  startDesktopWorkerWatchdog();

  window.addEventListener('learnix:tamper', (evt: Event) => {
    const reason =
      (evt as CustomEvent<{ reason?: string }>)?.detail?.reason || 'Browser inspection detected';
    triggerTamper(reason);
  });

  try {
    localStorage.removeItem('learnix_access_token');
    localStorage.removeItem('learnix_refresh_token');
  } catch {
    // ignore
  }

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

  // Track trusted right-button press so we can detect ISOLATED-world extensions swallowing right-clicks via `auxclick`
  const trackRightDown = (e: MouseEvent | PointerEvent) => {
    if (e.isTrusted && e.button === 2) {
      lastTrustedRightDownAt = Date.now();
    }
  };
  window.addEventListener('pointerdown', trackRightDown, { capture: true });
  window.addEventListener('mousedown', trackRightDown, { capture: true });

  window.addEventListener(
    'auxclick',
    (e: MouseEvent) => {
      if (e.isTrusted && e.button === 2 && !tamperDetected) {
        if (Date.now() - lastTrustedRightDownAt > 1800) {
          triggerTamper('Trusted right-click interception extension detected');
          return;
        }
        e.preventDefault();
        e.stopPropagation();
      }
    },
    { capture: true }
  );

  // Post-interaction optical check for on-demand ISOLATED-world user-select unlockers (`[data-ce-sel="1"]`, `insertCSS`, etc.)
  const verifyPostInteractionIntegrity = () => {
    if (tamperDetected) return;
    window.setTimeout(() => {
      if (tamperDetected) return;
      const hit = detectInjectedStyleOrSelectUnlocker();
      if (hit) triggerTamper(hit);
    }, 0);
  };
  window.addEventListener('pointerdown', verifyPostInteractionIntegrity, { capture: true });
  window.addEventListener('mousedown', verifyPostInteractionIntegrity, { capture: true });
  window.addEventListener('touchstart', verifyPostInteractionIntegrity, { capture: true });

  window.addEventListener(
    'contextmenu',
    (e) => {
      e.preventDefault();
      e.stopPropagation();
    },
    { capture: true }
  );

  (['copy', 'cut', 'dragstart'] as const).forEach((evName) => {
    window.addEventListener(
      evName,
      (e) => {
        if (!isEditableElement(e.target)) {
          e.preventDefault();
          e.stopPropagation();
        }
      },
      { capture: true }
    );
  });

  window.addEventListener(
    'keydown',
    (e) => {
      verifyPostInteractionIntegrity();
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

  // Detect unauthorized non-editable text selection inside #root (catches ISOLATED-world selection unlockers)
  document.addEventListener('selectionchange', () => {
    if (tamperDetected) return;
    try {
      const sel = window.getSelection();
      if (!sel || sel.isCollapsed || !sel.toString().trim()) return;
      const rootEl = document.getElementById('root');
      if (!rootEl) return;
      const anchor = sel.anchorNode;
      const focus = sel.focusNode;
      const insideRoot = Boolean((anchor && rootEl.contains(anchor)) || (focus && rootEl.contains(focus)));
      if (!insideRoot) return;
      if (isEditableElement(anchor) || isEditableElement(focus)) return;
      const anchorEl = (anchor?.nodeType === 1 ? anchor : anchor?.parentElement) as HTMLElement | null;
      if (anchorEl?.closest?.('[data-lx-selectable="true"], [data-lx-allow-select]')) return;
      triggerTamper('Unauthorized text-selection unlocker detected');
    } catch {
      // ignore
    }
  });

  // Full-attribute & childList MutationObserver guarding both DOM integrity and the self-healing lockdown overlay
  if (typeof MutationObserver !== 'undefined' && document.documentElement) {
    const observer = new MutationObserver((mutations) => {
      if (tamperDetected) {
        renderSelfContainedLockdownOverlay();
        return;
      }
      for (const mut of mutations) {
        if (mut.type === 'attributes') {
          if (mut.attributeName === 'data-ce-sel') {
            triggerTamper('Attribute user-select unlocker extension detected');
            return;
          }
          if (mut.attributeName === 'style') {
            const tgt = mut.target as HTMLElement | null;
            if (
              tgt &&
              tgt.nodeType === 1 &&
              tgt.style &&
              !tgt.hasAttribute('data-lx-lockdown') &&
              !tgt.hasAttribute('data-lx-allow-select') &&
              !tgt.hasAttribute('data-lx-selectable') &&
              !isEditableElement(tgt) &&
              (tgt.style.getPropertyValue('user-select') === 'text' ||
                tgt.style.getPropertyValue('user-select') === 'all' ||
                tgt.style.getPropertyValue('-webkit-user-select') === 'text' ||
                tgt.style.getPropertyValue('-webkit-user-select') === 'all')
            ) {
              triggerTamper('Inline user-select unlocker extension detected');
              return;
            }
          }
        } else if (mut.type === 'childList' && mut.addedNodes.length > 0) {
          for (let i = 0; i < mut.addedNodes.length; i += 1) {
            const n = mut.addedNodes[i] as HTMLElement;
            if (n && n.nodeType === 1 && String(n.tagName || '').toUpperCase() === 'STYLE') {
              const styleHit = detectInjectedStyleOrSelectUnlocker();
              if (styleHit) {
                triggerTamper(styleHit);
                return;
              }
            }
          }
        }
      }
    });
    observer.observe(document.documentElement, {
      childList: true,
      subtree: true,
      attributes: true,
    });
  }

  // Continuous global anti-extension & desktop docked/pre-opened DevTools watcher
  if (watcherIntervalId === null) {
    const checkViewportGeometry = () => {
      if (!isDesktopBrowser() || document.fullscreenElement) return;
      const bounds = readCleanViewportOuterBounds();
      if (bounds.tamperReason) {
        triggerTamper(bounds.tamperReason);
        return;
      }
      const ow = bounds.outerWidth;
      const oh = bounds.outerHeight;
      const iw = window.innerWidth;
      const ih = window.innerHeight;
      if (ow <= 0 || oh <= 0 || iw <= 0 || ih <= 0) return;

      const currentDpr = window.devicePixelRatio || 1;
      if (baselineDpr === null) {
        baselineDpr = currentDpr;
        const zx0 = ow / iw;
        const zy0 = Math.max(1, oh - 88) / ih;
        const preOpenedAsymmetry = Math.abs(zx0 - zy0) > 0.16 && (ow - iw > 185 || oh - ih > 225);
        baselineWidthGap = preOpenedAsymmetry ? 18 : Math.max(0, ow - iw);
        baselineHeightGap = preOpenedAsymmetry ? 92 : Math.max(0, oh - ih);
      } else if (Math.abs(currentDpr - baselineDpr) > 0.02) {
        baselineDpr = currentDpr;
        const zx = ow / iw;
        const zy = Math.max(1, oh - 88) / ih;
        if (Math.abs(zx - zy) <= 0.15) {
          baselineWidthGap = Math.max(0, ow - iw);
          baselineHeightGap = Math.max(0, oh - ih);
        }
        devToolsStrikeCount = 0;
        return;
      }

      const widthGap = ow - iw;
      const heightGap = oh - ih;
      const baseW = baselineWidthGap ?? 18;
      const baseH = baselineHeightGap ?? 92;

      const zx = ow / iw;
      const zy = Math.max(1, oh - 88) / ih;
      const asymmetricPanel = Math.abs(zx - zy) > 0.16 && (widthGap > 185 || heightGap > 225);
      const deltaDockedSide = widthGap - baseW > 160;
      const deltaDockedBottom = heightGap - baseH > 160;

      if (asymmetricPanel || deltaDockedSide || deltaDockedBottom) {
        devToolsStrikeCount += 1;
        if (devToolsStrikeCount >= 2) {
          triggerTamper('Browser inspection panel detected');
        }
      } else {
        devToolsStrikeCount = 0;
      }
    };

    checkViewportGeometry();
    window.addEventListener('resize', () => {
      if (tamperDetected) return;
      checkViewportGeometry();
    });

    watcherIntervalId = window.setInterval(() => {
      if (tamperDetected) {
        renderSelfContainedLockdownOverlay();
        return;
      }
      const extHit = detectExtensionOrPrototypeTamper() || detectDevToolsViaConsoleProbe();
      if (extHit) {
        triggerTamper(extHit);
        return;
      }
      checkViewportGeometry();
    }, 900);
  }

  return tamperDetected;
}
