import { isNativeMobile } from './nativeSecurity';
import { getSyncedTimestampMs } from './deviceCrypto';

declare global {
  interface Window {
    __LEARNIX_SHIELD_TRIPPED__?: string;
    __LEARNIX_TRIGGER_LOCKDOWN__?: (reason: string) => void;
    __LX_SB_ALIVE__?: number;
    __LX_RUNTIME_INIT__?: number;
    __copyEnablePatched?: boolean;
    __vlPageHookInstalled?: boolean;
    chrome?: unknown;
  }
}

/**
 * Capture native browser fetch & console primitives immediately at module evaluation inside a private closure
 * so injected scripts / extensions cannot monkey-patch them later and our active-session DevTools probes
 * retain genuine V8 bindings even after production console silencing.
 */
const nativeFetch: typeof window.fetch =
  typeof window !== 'undefined' ? window.fetch.bind(window) : fetch;
const nativeFnToString = Function.prototype.toString;
const rawConsoleLog =
  typeof console !== 'undefined' && typeof console.log === 'function' ? console.log : null;
const rawConsoleDebug =
  typeof console !== 'undefined' && typeof console.debug === 'function' ? console.debug : null;
const rawConsoleTable =
  typeof console !== 'undefined' && typeof console.table === 'function' ? console.table : null;
const rawConsoleDir =
  typeof console !== 'undefined' && typeof console.dir === 'function' ? console.dir : null;
const rawConsoleClear =
  typeof console !== 'undefined' && typeof console.clear === 'function' ? console.clear : null;
const nativeConsoleDebug = rawConsoleDebug ? rawConsoleDebug.bind(console) : null;
const nativeConsoleTable = rawConsoleTable ? rawConsoleTable.bind(console) : null;
const nativeConsoleClear = rawConsoleClear ? rawConsoleClear.bind(console) : null;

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
 * Decrypts a single-use `LXSEG1` AES-256-CTR encrypted binary media chunk in WebCrypto RAM
 * before feeding it into the browser's ephemeral MSE SourceBuffer.
 */
export async function unsealLxSeg1Buffer(
  cipherBuf: ArrayBuffer,
  proofSeed: string,
  urlOrPath: string,
  nonce: string,
  ivHex: string
): Promise<ArrayBuffer> {
  let pathname = urlOrPath;
  try {
    pathname =
      urlOrPath.startsWith('http://') || urlOrPath.startsWith('https://')
        ? new URL(urlOrPath).pathname
        : urlOrPath.split('?')[0];
  } catch {
    pathname = urlOrPath.split('?')[0];
  }
  const chunkHash = pathname.split('/').pop() || '';
  const enc = new TextEncoder();
  const rawKeyMaterial = await crypto.subtle.digest(
    'SHA-256',
    enc.encode(`lxseg1-key:${proofSeed}:${chunkHash}:${nonce}`)
  );
  const aesKey = await crypto.subtle.importKey(
    'raw',
    rawKeyMaterial,
    { name: 'AES-CTR' },
    false,
    ['decrypt']
  );
  return crypto.subtle.decrypt(
    { name: 'AES-CTR', counter: hexToBytes(ivHex), length: 64 },
    aesKey,
    cipherBuf
  );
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
let lastInPageZeroButtonMoveAt = 0;
let dnrCanaryStarted = false;
let shortCircuitCanaryStarted = false;
let workerWatchdogStarted = false;
let activeFrameWorker: Worker | null = null;
let opticalCanaryEl: HTMLElement | null = null;
let opticalCanaryStyleEl: HTMLStyleElement | null = null;
const opticalCanaryClass = `lx_oc_${Math.random().toString(36).slice(2, 10)}`;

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

function ensureOpticalCanary(): void {
  if (typeof document === 'undefined') return;
  const headOrRoot = document.head || document.documentElement;
  if (headOrRoot && (!opticalCanaryStyleEl || !opticalCanaryStyleEl.isConnected)) {
    const st = document.createElement('style');
    st.setAttribute('data-lx-guard-style', '3');
    st.textContent = `.${opticalCanaryClass}{-webkit-user-select:none;user-select:none;position:fixed;left:1px;bottom:1px;width:3px;height:3px;overflow:hidden;opacity:0.02;color:transparent;pointer-events:none;z-index:-1;}`;
    opticalCanaryStyleEl = st;
    headOrRoot.appendChild(st);
  }
  const bodyOrRoot = document.body || document.documentElement;
  if (bodyOrRoot && (!opticalCanaryEl || !opticalCanaryEl.isConnected)) {
    const sp = document.createElement('span');
    sp.className = opticalCanaryClass;
    sp.textContent = '.';
    opticalCanaryEl = sp;
    bodyOrRoot.appendChild(sp);
  }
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
 * Self-contained irreversible lockdown renderer built directly into the main bundle:
 * physically detaches `#root` from the DOM, revokes active media streams, and mounts
 * a self-healing fullscreen lockdown overlay.
 */
function renderSelfContainedLockdownOverlay(): void {
  if (typeof document === 'undefined' || !document.documentElement) return;
  purgeSensitiveMediaAndSheets();

  try {
    const root = document.getElementById('root');
    if (root) {
      root.innerHTML = '';
      if (root.parentNode) {
        root.parentNode.removeChild(root);
      } else {
        root.style.display = 'none';
      }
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
    'Please disable browser video-capture, inspect, or copy-unlocker extensions (such as Main Video Link Capture, Copy Enable, or Stream Recorder) and close Developer Tools, then reload Learnix to continue.';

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

/**
 * True physical mobile browser check:
 * NEVER relies on `matchMedia('(pointer: coarse)')` alone because Chrome/Edge DevTools
 * Responsive / Device Toolbar sets `(pointer: coarse)` on desktop Windows/macOS/Linux!
 */
function isGenuinePhysicalMobileBrowser(): boolean {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') return false;
  if (isNativeMobile()) return true;
  const ua = navigator.userAgent || '';
  const plat = String(navigator.platform || '');
  if (/^(Win32|Win64|MacIntel|MacPPC|Mac68K|Linux x86_64|Linux i686)$/i.test(plat)) {
    return false;
  }
  if (/Windows NT|Macintosh|X11; Linux x86_64|CrOS/i.test(ua)) {
    return false;
  }
  if (!/Android|iPhone|iPad|iPod|Mobile/i.test(ua)) {
    return false;
  }
  if (
    window.outerWidth > 0 &&
    typeof window.screen === 'object' &&
    window.screen &&
    window.screen.width > 0 &&
    window.screen.height > 0
  ) {
    const maxPhysScreen = Math.max(window.screen.width, window.screen.height);
    if (window.outerWidth > maxPhysScreen + 80) {
      return false;
    }
  }
  if (window.outerWidth > 0 && window.innerWidth > 0 && window.outerWidth - window.innerWidth > 160) {
    return false;
  }
  return true;
}

function detectDevToolsDeviceEmulation(): string | null {
  if (typeof window === 'undefined' || typeof navigator === 'undefined' || isNativeMobile()) return null;
  try {
    const ua = navigator.userAgent || '';
    const plat = String(navigator.platform || '');
    const isDesktopOs =
      /^(Win32|Win64|MacIntel|Linux x86_64|Linux i686)$/i.test(plat) ||
      /Windows NT|Macintosh|X11; Linux x86_64|CrOS/i.test(ua);
    const hasCoarse =
      typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches;

    if (
      window.outerWidth > 0 &&
      typeof window.screen === 'object' &&
      window.screen &&
      window.screen.width > 0 &&
      window.screen.height > 0
    ) {
      if (hasCoarse && window.outerWidth > window.screen.width + 120) {
        return 'Developer tools responsive viewport emulation detected';
      }
      const maxScreenDim = Math.max(window.screen.width, window.screen.height);
      if (maxScreenDim <= 1024 && window.outerWidth > maxScreenDim + 120) {
        return 'Developer tools screen emulation detected';
      }
    }

    if (isDesktopOs && hasCoarse && typeof window.matchMedia === 'function') {
      const noHover = window.matchMedia('(hover: none)').matches;
      const noFinePointerAtAll = !window.matchMedia('(any-pointer: fine)').matches;
      const gapW = (window.outerWidth || 0) - (window.innerWidth || 0);
      const gapH = (window.outerHeight || 0) - (window.innerHeight || 0);
      if (noHover && noFinePointerAtAll && (gapW > 130 || gapH > 195)) {
        return 'Developer tools mobile device emulation detected';
      }
    }
  } catch {
    // ignore
  }
  return null;
}

function isDesktopBrowser(): boolean {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') return false;
  if (isNativeMobile()) return false;
  return !isGenuinePhysicalMobileBrowser();
}

function isChromiumV8Engine(): boolean {
  if (typeof window === 'undefined' || typeof navigator === 'undefined' || isNativeMobile()) return false;
  const ua = navigator.userAgent || '';
  if (/Firefox|FxiOS|CriOS/i.test(ua)) return false;
  return Boolean(window.chrome) || /Chrome\/|Chromium\/|Edg\/|OPR\//i.test(ua);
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
    ensureOpticalCanary();
  armFiberScraperTrapOnElement(document.getElementById('root'));
  armFiberScraperTrapOnElement(document.body);

    if (document.querySelector('[data-ce-sel], [data-allow-copy], [allow-copy]')) {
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

    if (opticalCanaryEl && opticalCanaryEl.isConnected && opticalCanaryStyleEl && opticalCanaryStyleEl.isConnected) {
      const ocs = window.getComputedStyle(opticalCanaryEl);
      const ous = String(ocs.userSelect || (ocs as CSSStyleDeclaration & { webkitUserSelect?: string }).webkitUserSelect || '').toLowerCase();
      if (ous === 'text' || ous === 'all') {
        return 'Injected user-stylesheet selection unlocker detected';
      }
    }

    const rootEl = document.getElementById('root');
    if (rootEl && typeof window.getComputedStyle === 'function') {
      const inlineUs = String(
        rootEl.style.getPropertyValue('user-select') || rootEl.style.getPropertyValue('-webkit-user-select') || ''
      ).toLowerCase();
      if (inlineUs === 'text' || inlineUs === 'all' || inlineUs === 'auto') {
        return 'Root inline user-select unlocker extension detected';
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

  // Verify pre-bundle <head> shield (`app-runtime-init.js`) was not blocked by a DNR or content-blocker rule
  if (import.meta.env.PROD && window.__LX_RUNTIME_INIT__ !== 1) {
    return 'Client network rule blocking pre-boot runtime detected';
  }

  try {
    if (
      '__vlPageHookInstalled' in window ||
      Boolean(Object.getOwnPropertyDescriptor(window, '__vlPageHookInstalled')) ||
      '__catCatch__' in window ||
      '__fetchv__' in window ||
      '__videoDownloader__' in window ||
      '__copyEnablePatched' in window ||
      Boolean(Object.getOwnPropertyDescriptor(window, '__copyEnablePatched')) ||
      '__allowCopy__' in window ||
      '_copy_enable_' in window ||
      '__rightToCopy__' in window
    ) {
      return 'Video-capture or security-bypass browser extension detected';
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
    const corePrototypes: Array<[unknown, string]> = [
      [window.eval, 'eval'],
      [window.setTimeout, 'setTimeout'],
      [window.setInterval, 'setInterval'],
      [window.requestAnimationFrame, 'requestAnimationFrame'],
      [Object.defineProperty, 'defineProperty'],
      [Object.getOwnPropertyDescriptor, 'getOwnPropertyDescriptor'],
      [window.EventTarget?.prototype?.addEventListener, 'addEventListener'],
      [window.Event?.prototype?.preventDefault, 'preventDefault'],
      [window.Event?.prototype?.stopImmediatePropagation, 'stopImmediatePropagation'],
      [window.Element?.prototype?.attachShadow, 'attachShadow'],
    ];
    for (const [fn, expected] of corePrototypes) {
      if (fn && !isNativeMethod(fn, expected)) {
        return 'Anti-protection prototype hook extension detected';
      }
    }

    if (
      (window.setTimeout && isNativeCallableProxied(window.setTimeout)) ||
      (window.setInterval && isNativeCallableProxied(window.setInterval))
    ) {
      return 'Proxy timer-hook bypass extension detected';
    }

    const capturedConsoles: Array<[((...args: unknown[]) => void) | null, string]> = [
      [rawConsoleLog, 'log'],
      [rawConsoleDebug, 'debug'],
      [rawConsoleTable, 'table'],
      [rawConsoleDir, 'dir'],
      [rawConsoleClear, 'clear'],
    ];
    for (const [cFn, cName] of capturedConsoles) {
      const tagged = cFn as (((...args: unknown[]) => void) & { __lx_noop__?: number }) | null;
      if (tagged && !tagged.__lx_noop__) {
        if (!isNativeMethod(tagged, cName) || isNativeCallableProxied(tagged)) {
          return 'Console hook bypass extension detected';
        }
      }
    }

    if (window.URL && typeof window.URL.createObjectURL === 'function') {
      if (!isNativeMethod(window.URL.createObjectURL, 'createObjectURL') || isNativeCallableProxied(window.URL.createObjectURL)) {
        return 'ObjectURL hook bypass extension detected';
      }
    }
    if (window.Worker && window.Worker.prototype && window.Worker.prototype.constructor !== window.Worker) {
      return 'Worker constructor hook bypass extension detected';
    }
    if (window.Function && window.Function.prototype && window.Function.prototype.constructor !== window.Function) {
      return 'Function constructor hook bypass extension detected';
    }

    const isUnpatchedNative = (fn: unknown): boolean => {
      if (typeof fn !== 'function') return true;
      try {
        if ('prototype' in fn || Object.getOwnPropertyDescriptor(fn, 'prototype') !== undefined) {
          return false;
        }
        return nativeFnToString.call(fn).includes('[native code]');
      } catch {
        return false;
      }
    };

    const syncMediaHooks: unknown[] = [
      typeof ServiceWorker !== 'undefined' ? ServiceWorker.prototype?.postMessage : undefined,
      typeof MessagePort !== 'undefined' ? MessagePort.prototype?.postMessage : undefined,
      typeof XMLHttpRequest !== 'undefined' ? XMLHttpRequest.prototype?.open : undefined,
      typeof XMLHttpRequest !== 'undefined' ? XMLHttpRequest.prototype?.send : undefined,
      typeof MediaSource !== 'undefined' ? MediaSource.prototype?.addSourceBuffer : undefined,
      typeof SourceBuffer !== 'undefined' ? SourceBuffer.prototype?.appendBuffer : undefined,
      typeof URL !== 'undefined' ? URL.revokeObjectURL : undefined,
    ];
    for (const sFn of syncMediaHooks) {
      const guarded = sFn as ((...args: unknown[]) => unknown) & { __lx_guard__?: number };
      if (
        typeof guarded === 'function' &&
        !guarded.__lx_guard__ &&
        (!isUnpatchedNative(guarded) || isNativeCallableProxied(guarded))
      ) {
        return 'Video link capture extension hook detected';
      }
    }

    const asyncMediaHooks: unknown[] = [
      window.fetch,
      window.postMessage,
      typeof Response !== 'undefined' ? Response.prototype?.arrayBuffer : undefined,
      typeof Response !== 'undefined' ? Response.prototype?.text : undefined,
      typeof Response !== 'undefined' ? Response.prototype?.json : undefined,
      typeof HTMLMediaElement !== 'undefined' ? HTMLMediaElement.prototype?.play : undefined,
      typeof HTMLMediaElement !== 'undefined' ? HTMLMediaElement.prototype?.load : undefined,
      window.crypto?.subtle?.importKey,
      window.crypto?.subtle?.decrypt,
      window.crypto?.subtle?.deriveBits,
      window.crypto?.subtle?.sign,
    ];
    for (const aFn of asyncMediaHooks) {
      if (typeof aFn === 'function' && !isUnpatchedNative(aFn)) {
        return 'Stream capture network/crypto hook extension detected';
      }
    }

    if (typeof HTMLMediaElement !== 'undefined' && HTMLMediaElement.prototype) {
      const srcDesc = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, 'src');
      if (
        srcDesc?.set &&
        (!isUnpatchedNative(srcDesc.set) || isNativeCallableProxied(srcDesc.set))
      ) {
        return 'Media element src-capture extension detected';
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

/**
 * Modern V8 Inspector Active-Session Probe (Chromium Desktop only):
 * Catches Undocked (Separate Window) DevTools, Docked DevTools on ANY tab (Elements / Network / Sources / Console),
 * and DevTools with "Deactivate breakpoints" (Ctrl+F8) enabled — via V8 `wrapTable` & `descriptionForError`
 * frontend preview serialization, which executes 0 times when no Inspector session is connected.
 */
let mainProbeSeq = 1;

function executeCompiledSlotTrap(slot: number): number {
  /* eslint-disable no-debugger */
  switch (slot & 15) {
    case 0:
      debugger;
      return 0;
    case 1:
      debugger;
      return 1;
    case 2:
      debugger;
      return 2;
    case 3:
      debugger;
      return 3;
    case 4:
      debugger;
      return 4;
    case 5:
      debugger;
      return 5;
    case 6:
      debugger;
      return 6;
    case 7:
      debugger;
      return 7;
    case 8:
      debugger;
      return 8;
    case 9:
      debugger;
      return 9;
    case 10:
      debugger;
      return 10;
    case 11:
      debugger;
      return 11;
    case 12:
      debugger;
      return 12;
    case 13:
      debugger;
      return 13;
    case 14:
      debugger;
      return 14;
    default:
      debugger;
      return 15;
  }
  /* eslint-enable no-debugger */
}

function detectMainThreadDebuggerPause(): string | null {
  if (isNativeMobile() || (typeof document !== 'undefined' && document.visibilityState === 'hidden')) {
    return null;
  }
  try {
    mainProbeSeq = (mainProbeSeq + 1) >>> 0 || 1;
    const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
    executeCompiledSlotTrap(mainProbeSeq);
    const elapsed = (typeof performance !== 'undefined' ? performance.now() : Date.now()) - t0;
    if (elapsed >= 90) {
      return 'Developer tools active debugger pause detected';
    }
  } catch {
    // ignore
  }
  return null;
}

function detectDevToolsActiveV8Session(): string | null {
  const emulHit = detectDevToolsDeviceEmulation();
  if (emulHit) return emulHit;
  const pauseHit = detectMainThreadDebuggerPause();
  if (pauseHit) return pauseHit;
  if (!isChromiumV8Engine()) return null;
  try {
    let opened = false;

    if (
      nativeConsoleTable &&
      rawConsoleTable &&
      isNativeMethod(rawConsoleTable, 'table') &&
      !isNativeCallableProxied(rawConsoleTable)
    ) {
      const row: Record<string, unknown> = {};
      Object.defineProperty(row, '_lx', {
        enumerable: true,
        configurable: true,
        get() {
          opened = true;
          return 1;
        },
      });
      nativeConsoleTable([row]);
    }

    if (
      !opened &&
      nativeConsoleDebug &&
      rawConsoleDebug &&
      isNativeMethod(rawConsoleDebug, 'debug') &&
      !isNativeCallableProxied(rawConsoleDebug)
    ) {
      const errProbe = new Error();
      Object.defineProperty(errProbe, 'stack', {
        configurable: true,
        get() {
          opened = true;
          return '';
        },
      });
      nativeConsoleDebug(errProbe);
    }

    if (opened) {
      try {
        nativeConsoleClear?.();
      } catch {
        // ignore
      }
      return 'Developer tools inspector session detected';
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
      navigator.serviceWorker?.controller?.postMessage({ type: 'LX_REVOKE_STREAM' });
    } catch {
      // ignore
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

const armedFiberDomElements = typeof WeakSet !== 'undefined' ? new WeakSet<Element>() : null;

function generateReactIdenticalSuffix(): string {
  let out = '';
  while (out.length < 11) {
    out += Math.random().toString(36).slice(2);
  }
  return out.replace(/lx/gi, 'p8').slice(0, 11);
}

const dynamicFiberTrapKeys: readonly string[] = [
  `__reactFiber$${generateReactIdenticalSuffix()}`,
  `__reactContainer$${generateReactIdenticalSuffix()}`,
  `__reactInternalInstance$${generateReactIdenticalSuffix()}`,
  `__reactProps$${generateReactIdenticalSuffix()}`,
];

/**
 * Arms a DOM element (`#root`, `<body>`, `<video>`) with non-enumerable random-suffix React Fiber decoy getters
 * indistinguishable from React's own `Math.random().toString(36).slice(2)` internal keys (zero `$lx` marker).
 * React caches its own closure `randomKey` at boot and accesses `node[internalInstanceKey]` directly (0% false positives),
 * whereas ANY extension scraping `Object.getOwnPropertyNames(el)` hits these getters and triggers 0ms lockdown + server revocation.
 */
export function armFiberScraperTrapOnElement(el: Element | null | undefined): void {
  if (!el || isNativeMobile()) return;
  if (armedFiberDomElements) {
    if (armedFiberDomElements.has(el)) return;
    armedFiberDomElements.add(el);
  }
  for (const key of dynamicFiberTrapKeys) {
    try {
      if (Object.prototype.hasOwnProperty.call(el, key)) continue;
      Object.defineProperty(el, key, {
        configurable: true,
        enumerable: false,
        get() {
          triggerTamper('React Fiber memory-scraping video capture extension detected');
          return null;
        },
      });
    } catch {
      // ignore
    }
  }
}

function startDnrScriptHoneypot(): void {
  if (dnrCanaryStarted || tamperDetected || typeof document === 'undefined') return;
  dnrCanaryStarted = true;
  try {
    if (window.__LX_SB_ALIVE__ === 1) return;
    const parent = document.head || document.documentElement;
    if (!parent) return;
    const probe = document.createElement('script');
    probe.async = true;
    probe.src = `/shield-boot.js?v=1.0.38&c=${Date.now().toString(36)}`;
    probe.onerror = () => {
      if (tamperDetected) return;
      nativeFetch('/api/health', { method: 'GET', cache: 'no-store' })
        .then((res) => {
          if (!tamperDetected && res && res.ok) {
            triggerTamper('Client network rule blocking security script detected');
          }
        })
        .catch(() => {});
    };
    parent.appendChild(probe);
  } catch {
    // ignore
  }
}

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
 * Uses dynamic randomized-line `Function` probes inside `/ui-frame-worker.js` to defeat
 * "Never pause here" and script ignore-lists.
 */
function startDesktopWorkerWatchdog(): void {
  if (workerWatchdogStarted || isNativeMobile() || typeof Worker !== 'function') return;
  workerWatchdogStarted = true;

  let worker: Worker;
  try {
    worker = new Worker('/ui-frame-worker.js?v=1.0.38');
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
    if (typeof data.d === 'number' && data.d >= 120 && document.visibilityState === 'visible') {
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
        smoothRafFramesWhilePending = 0;
        pendingSentAt = performance.now();
      }
    }
    lastRafTs = now;

    if (smoothRafFramesWhilePending >= 12 && performance.now() - pendingSentAt >= 230) {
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
  }, 900);
}

export function initWebShield(): boolean {
  if (typeof window === 'undefined' || isNativeMobile()) return false;

  ensureOpticalCanary();
  armFiberScraperTrapOnElement(document.getElementById('root'));
  armFiberScraperTrapOnElement(document.body);

  const immediateTamper = detectExtensionOrPrototypeTamper() || detectDevToolsActiveV8Session();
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
    navigator.serviceWorker?.addEventListener('message', (evt: MessageEvent) => {
      const md = evt?.data as { t?: string; reason?: string } | null;
      if (md && md.t === 'LX_SW_LOCKDOWN') {
        triggerTamper(md.reason || 'Protected media worker security lockdown');
      }
    });
  } catch {
    // ignore
  }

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

  // Track trusted right-button press & detect ISOLATED-world right-click swallowing via pointerrawupdate/pointermove bitmask
  const trackRightDown = (e: MouseEvent | PointerEvent) => {
    if (e.isTrusted && e.button === 2) {
      lastTrustedRightDownAt = Date.now();
    }
  };
  window.addEventListener('pointerdown', trackRightDown, { capture: true });
  window.addEventListener('mousedown', trackRightDown, { capture: true });

  const observePointerBitmask = (e: Event) => {
    const me = e as MouseEvent;
    if (!me || !me.isTrusted || tamperDetected) return;
    const btns = typeof me.buttons === 'number' ? me.buttons : 0;
    const now = Date.now();
    if (btns === 0) {
      lastInPageZeroButtonMoveAt = now;
      return;
    }
    if ((btns & 2) === 2) {
      if (
        lastInPageZeroButtonMoveAt > 0 &&
        now - lastInPageZeroButtonMoveAt < 650 &&
        now - lastTrustedRightDownAt > 1200
      ) {
        lastInPageZeroButtonMoveAt = 0;
        triggerTamper('Trusted right-click interception extension detected');
      }
    }
  };
  window.addEventListener('pointerrawupdate', observePointerBitmask, { capture: true });
  window.addEventListener('pointermove', observePointerBitmask, { capture: true });
  window.addEventListener('mousemove', observePointerBitmask, { capture: true });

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
    'message',
    (e: MessageEvent) => {
      if (tamperDetected) return;
      try {
        const d = e?.data as Record<string, unknown> | null;
        if (
          d &&
          typeof d === 'object' &&
          (d.__vl_capture ||
            d.__cat_catch ||
            d.type === 'LX_STREAM_FOUND' ||
            d.type === 'LX_REGISTER_STREAM')
        ) {
          triggerTamper('Video stream capture extension broadcast detected');
        }
      } catch {
        // ignore
      }
    },
    { capture: true }
  );

  window.addEventListener(
    'contextmenu',
    (e) => {
      e.preventDefault();
      e.stopPropagation();
    },
    { capture: true }
  );

  (['copy', 'cut', 'dragstart', 'selectstart'] as const).forEach((evName) => {
    window.addEventListener(
      evName,
      (e) => {
        const tgt = e.target as Node | null;
        const el = (tgt?.nodeType === 1 ? tgt : tgt?.parentElement) as HTMLElement | null;
        if (el?.closest?.('[data-lx-selectable="true"], [data-lx-allow-select]')) {
          return;
        }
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
      const viewOrSave = ctrlOrMeta && !e.shiftKey && (key === 'u' || key === 's' || key === 'p');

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
      try {
        sel.removeAllRanges();
      } catch {
        // ignore
      }
      triggerTamper('Unauthorized text-selection unlocker detected');
    } catch {
      // ignore
    }
  });

  if (typeof MutationObserver !== 'undefined' && document.documentElement) {
    const observer = new MutationObserver((mutations) => {
      if (tamperDetected) {
        renderSelfContainedLockdownOverlay();
        return;
      }
      for (const mut of mutations) {
        if (mut.type === 'attributes') {
          if (
            mut.attributeName === 'data-ce-sel' ||
            mut.attributeName === 'data-allow-copy' ||
            mut.attributeName === 'allow-copy'
          ) {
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
              !isEditableElement(tgt)
            ) {
              const usVal = String(tgt.style.getPropertyValue('user-select') || '').toLowerCase();
              const wusVal = String(tgt.style.getPropertyValue('-webkit-user-select') || '').toLowerCase();
              if (
                usVal === 'text' ||
                usVal === 'all' ||
                usVal === 'auto' ||
                wusVal === 'text' ||
                wusVal === 'all' ||
                wusVal === 'auto'
              ) {
                triggerTamper('Inline user-select unlocker extension detected');
                return;
              }
            }
          }
        } else if (mut.type === 'childList' && mut.addedNodes.length > 0) {
          for (let i = 0; i < mut.addedNodes.length; i += 1) {
            const n = mut.addedNodes[i] as HTMLElement;
            if (n && n.nodeType === 1) {
              const tag = String(n.tagName || '').toUpperCase();
              if (tag === 'STYLE' || tag === 'LINK') {
                const styleHit = detectInjectedStyleOrSelectUnlocker();
                if (styleHit) {
                  triggerTamper(styleHit);
                  return;
                }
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

  const checkViewportGeometry = (instantOnPreOpen = false) => {
    if (document.fullscreenElement) return;
    const emulHit = detectDevToolsDeviceEmulation();
    if (emulHit) {
      triggerTamper(emulHit);
      return;
    }
    const genuineMobile = isGenuinePhysicalMobileBrowser();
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

    if (genuineMobile) {
      if (ow - iw > 160) {
        triggerTamper('Browser inspection panel detected');
      }
      return;
    }

    // Orthogonal Zoom-Compensated Residual Width/Height:
    // Accurately catches side/bottom docked & pre-opened DevTools across 1080p/2K/4K and 50%-300% page zoom
    const pEstFromY = Math.max(0.25, Math.max(1, oh - 92) / ih);
    const pEstFromX = Math.max(0.25, Math.max(1, ow - 16) / iw);
    const residualSidePx = ow - iw * pEstFromY;
    const residualBottomPx = oh - 92 - ih * pEstFromX;
    const orthogonalDockedHit =
      (ow - iw > 160 && residualSidePx > 165) || (oh - ih > 210 && residualBottomPx > 150);

    const currentDpr = window.devicePixelRatio || 1;
    if (baselineDpr === null) {
      baselineDpr = currentDpr;
      baselineWidthGap = orthogonalDockedHit ? 18 : Math.max(0, ow - iw);
      baselineHeightGap = orthogonalDockedHit ? 92 : Math.max(0, oh - ih);
      if (orthogonalDockedHit && instantOnPreOpen) {
        triggerTamper('Pre-opened developer tools panel detected');
        return;
      }
    } else if (Math.abs(currentDpr - baselineDpr) > 0.02) {
      baselineDpr = currentDpr;
      if (!orthogonalDockedHit) {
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
    const deltaDockedSide = widthGap - baseW > 155;
    const deltaDockedBottom = heightGap - baseH > 155;

    if (orthogonalDockedHit || deltaDockedSide || deltaDockedBottom) {
      devToolsStrikeCount += 1;
      if (devToolsStrikeCount >= 2 || instantOnPreOpen) {
        triggerTamper('Browser inspection panel detected');
      }
    } else {
      devToolsStrikeCount = 0;
    }
  };

  const runImmediateSweep = () => {
    if (tamperDetected) {
      renderSelfContainedLockdownOverlay();
      return;
    }
    const hit = detectExtensionOrPrototypeTamper() || detectDevToolsActiveV8Session();
    if (hit) {
      triggerTamper(hit);
      return;
    }
    checkViewportGeometry(false);
  };

  // Instant Focus-Transition Sweep: triggers 35ms/160ms/380ms/750ms after window blur while page remains visible
  // (the exact moment focus jumps into newly opened DevTools via F12, swallowed shortcut, right-click Inspect, or browser menu)
  window.addEventListener('blur', () => {
    if (tamperDetected || document.visibilityState === 'hidden') return;
    for (const delay of [35, 160, 380, 750]) {
      window.setTimeout(() => {
        if (!tamperDetected && document.visibilityState !== 'hidden') {
          runImmediateSweep();
        }
      }, delay);
    }
  });

  if (watcherIntervalId === null) {
    checkViewportGeometry(true);
    window.addEventListener('resize', () => {
      if (tamperDetected) return;
      checkViewportGeometry(false);
    });

    watcherIntervalId = window.setInterval(() => {
      runImmediateSweep();
    }, 650);
  }

  return tamperDetected;
}
