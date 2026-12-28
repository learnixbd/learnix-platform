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
let workerWatchdogStarted = false;
let activeFrameWorker: Worker | null = null;
let opticalCanaryEl: HTMLElement | null = null;
let opticalCanaryStyleEl: HTMLStyleElement | null = null;
const opticalCanaryClass = `lx_oc_${Math.random().toString(36).slice(2, 10)}`;
let mainDebuggerPauseStrikes = 0;
let workerDebuggerPauseStrikes = 0;

function isMobileOrTabletBrowser(): boolean {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') return false;
  if (isNativeMobile()) return true;
  try {
    const navWithUad = navigator as Navigator & { userAgentData?: { mobile?: boolean } };
    if (navWithUad.userAgentData?.mobile === true) return true;
    const ua = navigator.userAgent || '';
    if (
      /Android|iPhone|iPad|iPod|Mobile|Tablet|CriOS|FxiOS|EdgiOS|OPiOS|SamsungBrowser|UCBrowser|MiuiBrowser|VivoBrowser|HeyTapBrowser|HuaweiBrowser|FBAN|FBAV|Instagram|WhatsApp|Line\/|Telegram|wv\)/i.test(
        ua
      )
    ) {
      return true;
    }
    const plat = String(navigator.platform || '');
    if (/^(Android|iPhone|iPad|iPod|Linux arm|Linux aarch64)/i.test(plat)) {
      return true;
    }
    if (/Macintosh|MacIntel/i.test(`${ua} ${plat}`) && (navigator.maxTouchPoints || 0) >= 2) {
      return true;
    }
  } catch {
    // ignore
  }
  return false;
}

function isDesktopChromiumV8(): boolean {
  if (typeof window === 'undefined' || typeof navigator === 'undefined' || isMobileOrTabletBrowser()) {
    return false;
  }
  const ua = navigator.userAgent || '';
  if (/Firefox|FxiOS|CriOS|EdgiOS|OPiOS/i.test(ua)) return false;
  const vendor = String(navigator.vendor || '');
  if (/Apple Computer/i.test(vendor) && !window.chrome) return false;
  return Boolean(window.chrome) && /Chrome\/|Chromium\/|Edg\/|OPR\//i.test(ua);
}

function isEditableElement(target: EventTarget | null): boolean {
  if (!target || typeof target !== 'object') return false;
  const node = target as Node & {
    tagName?: string;
    isContentEditable?: boolean;
    closest?: (sel: string) => Element | null;
  };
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

function purgeSensitiveMedia(): void {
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

function renderSelfContainedLockdownOverlay(): void {
  if (typeof document === 'undefined' || !document.documentElement) return;
  purgeSensitiveMedia();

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
  title.style.cssText =
    'margin:0 0 10px;font-size:21px;font-weight:800;color:#ffffff;line-height:1.3;';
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

function isNativeCallableProxied(callableFn: unknown): boolean {
  if (!isDesktopChromiumV8()) return false;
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
      if (probeIdx > 1) return true;
      if (probeIdx === 1) {
        let topFile: string | null | undefined = null;
        let topLine: number | null | undefined = null;
        try {
          topFile = frames[0]?.getFileName?.();
          topLine = frames[0]?.getLineNumber?.();
        } catch {
          // ignore
        }
        if (topFile || topLine != null) return true;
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

function detectInjectedStyleOrSelectUnlocker(): string | null {
  if (isMobileOrTabletBrowser()) return null;
  try {
    ensureOpticalCanary();

    if (document.querySelector('[data-ce-sel], [data-allow-copy], [allow-copy]')) {
      return 'Attribute copy-unlocker extension detected';
    }

    if (
      opticalCanaryEl &&
      opticalCanaryEl.isConnected &&
      opticalCanaryStyleEl &&
      opticalCanaryStyleEl.isConnected
    ) {
      const ocs = window.getComputedStyle(opticalCanaryEl);
      const ous = String(
        ocs.userSelect ||
          (ocs as CSSStyleDeclaration & { webkitUserSelect?: string }).webkitUserSelect ||
          ''
      ).toLowerCase();
      if (ous === 'text' || ous === 'all') {
        return 'Global CSS copy-unlocker extension detected';
      }
    }

    const adopted = (document as Document & { adoptedStyleSheets?: CSSStyleSheet[] })
      .adoptedStyleSheets;
    if (Array.isArray(adopted)) {
      for (const sheet of adopted) {
        try {
          const rules = sheet?.cssRules || [];
          for (let i = 0; i < rules.length; i += 1) {
            const txt = String(rules[i].cssText || '')
              .replace(/\s+/g, '')
              .toLowerCase();
            if (
              (txt.includes('*:not(') || txt.includes('*{')) &&
              (txt.includes('user-select:text!important') ||
                txt.includes('-webkit-user-select:text!important'))
            ) {
              return 'Adopted-stylesheet copy-unlocker extension detected';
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

function detectExtensionOrPrototypeTamper(): string | null {
  if (typeof window === 'undefined' || isMobileOrTabletBrowser()) return null;

  if (window.__LEARNIX_SHIELD_TRIPPED__) {
    return window.__LEARNIX_SHIELD_TRIPPED__;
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
      return 'Video-capture or copy-unlocker browser extension detected';
    }
  } catch {
    // ignore
  }

  // Specific anti-DevTools / debugger-stripping extension signatures (e.g. Copy Enable main.js)
  try {
    const fnProbe = new window.Function('return function(){debugger;};');
    if (!nativeFnToString.call(fnProbe).includes('debugger')) {
      return 'Debugger-stripping bypass extension detected';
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
    const fnCtorTampered =
      Boolean(window.Function?.prototype) && window.Function.prototype.constructor !== window.Function;
    const ow = Object.getOwnPropertyDescriptor(window, 'outerWidth');
    const oh = Object.getOwnPropertyDescriptor(window, 'outerHeight');
    const viewportGetterProxied =
      Boolean(ow?.get && isNativeCallableProxied(ow.get)) ||
      Boolean(oh?.get && isNativeCallableProxied(oh.get));
    if (fnCtorTampered || viewportGetterProxied) {
      return 'Viewport/prototype spoofing bypass extension detected';
    }
  } catch {
    // ignore
  }

  const styleUnlockerHit = detectInjectedStyleOrSelectUnlocker();
  if (styleUnlockerHit) {
    return styleUnlockerHit;
  }

  return null;
}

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
  if (
    isMobileOrTabletBrowser() ||
    typeof document === 'undefined' ||
    document.visibilityState !== 'visible'
  ) {
    return null;
  }
  try {
    mainProbeSeq = (mainProbeSeq + 1) >>> 0 || 1;
    const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
    executeCompiledSlotTrap(mainProbeSeq);
    const elapsed = (typeof performance !== 'undefined' ? performance.now() : Date.now()) - t0;
    if (elapsed >= 750 && document.visibilityState === 'visible') {
      mainDebuggerPauseStrikes += 1;
      if (mainDebuggerPauseStrikes >= 2) {
        return 'Developer tools active debugger pause detected';
      }
    } else {
      mainDebuggerPauseStrikes = 0;
    }
  } catch {
    // ignore
  }
  return null;
}

function detectDevToolsActiveV8Session(): string | null {
  if (isMobileOrTabletBrowser()) return null;
  return detectMainThreadDebuggerPause();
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
  `__reactInternalInstance$${generateReactIdenticalSuffix()}`,
];

/**
 * Arms `<video>` DOM elements ONLY (never `<body>` or `#root`, avoiding false positives from
 * password managers, accessibility tools, or translation extensions on clean desktop browsers).
 */
export function armFiberScraperTrapOnElement(el: Element | null | undefined): void {
  if (!el || isMobileOrTabletBrowser()) return;
  if (String(el.tagName || '').toUpperCase() !== 'VIDEO') return;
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
          triggerTamper('Video element memory-scraping extension detected');
          return null;
        },
      });
    } catch {
      // ignore
    }
  }
}

function startDesktopWorkerWatchdog(): void {
  if (
    workerWatchdogStarted ||
    isMobileOrTabletBrowser() ||
    typeof Worker !== 'function'
  ) {
    return;
  }
  workerWatchdogStarted = true;

  let worker: Worker;
  try {
    worker = new Worker('/ui-frame-worker.js?v=1.0.45');
    activeFrameWorker = worker;
  } catch {
    return;
  }

  let seqCounter = 1;
  worker.onmessage = (ev: MessageEvent<{ k?: string; s?: number; d?: number; m?: number }>) => {
    if (tamperDetected) return;
    const data = ev?.data;
    if (!data || data.k !== 'ack' || typeof data.s !== 'number' || typeof data.m !== 'number') return;
    if (typeof data.d === 'number' && data.d >= 1200 && document.visibilityState === 'visible') {
      workerDebuggerPauseStrikes += 1;
      if (workerDebuggerPauseStrikes >= 2) {
        triggerTamper('Developer tools debugger pause detected');
      }
    } else {
      workerDebuggerPauseStrikes = 0;
    }
  };

  window.setInterval(() => {
    if (tamperDetected || !activeFrameWorker) return;
    if (document.visibilityState !== 'visible') return;
    seqCounter = (seqCounter + 1) >>> 0 || 1;
    try {
      activeFrameWorker.postMessage({ k: 'syn', s: seqCounter });
    } catch {
      // ignore
    }
  }, 1500);
}

export function initWebShield(): boolean {
  if (typeof window === 'undefined' || isNativeMobile()) return false;

  const mobileBrowser = isMobileOrTabletBrowser();
  ensureOpticalCanary();

  if (!mobileBrowser) {
    const immediateTamper = detectExtensionOrPrototypeTamper() || detectDevToolsActiveV8Session();
    if (immediateTamper) {
      triggerTamper(immediateTamper);
      return true;
    }
  }

  if (shieldInitialized) return tamperDetected;
  shieldInitialized = true;

  if (!mobileBrowser) {
    startDesktopWorkerWatchdog();
  }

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
      if (!isEditableElement(e.target)) {
        e.preventDefault();
        e.stopPropagation();
      }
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

  if (!mobileBrowser) {
    window.addEventListener(
      'keydown',
      (e) => {
        const key = (e.key || '').toLowerCase();
        const code = e.keyCode || 0;
        const ctrlOrMeta = e.ctrlKey || e.metaKey;
        const macInspect =
          e.metaKey &&
          e.altKey &&
          (key === 'i' || key === 'j' || key === 'c' || key === 'k' || key === 'u');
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
  }

  // Quietly clear accidental non-input text selections without locking normal mobile/desktop users
  document.addEventListener('selectionchange', () => {
    if (tamperDetected) return;
    try {
      const sel = window.getSelection();
      if (!sel || sel.isCollapsed || !sel.toString().trim()) return;
      const rootEl = document.getElementById('root');
      if (!rootEl) return;
      const anchor = sel.anchorNode;
      const focus = sel.focusNode;
      const insideRoot = Boolean(
        (anchor && rootEl.contains(anchor)) || (focus && rootEl.contains(focus))
      );
      if (!insideRoot) return;
      if (isEditableElement(anchor) || isEditableElement(focus)) return;
      const anchorEl = (anchor?.nodeType === 1 ? anchor : anchor?.parentElement) as HTMLElement | null;
      if (anchorEl?.closest?.('[data-lx-selectable="true"], [data-lx-allow-select]')) return;
      sel.removeAllRanges();
    } catch {
      // ignore
    }
  });

  if (!mobileBrowser && typeof MutationObserver !== 'undefined' && document.documentElement) {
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
            triggerTamper('Attribute copy-unlocker extension detected');
            return;
          }
          if (mut.attributeName === 'style') {
            const tgt = mut.target as HTMLElement | null;
            const rootEl = document.getElementById('root');
            if (
              tgt &&
              tgt.nodeType === 1 &&
              tgt.style &&
              rootEl &&
              rootEl.contains(tgt) &&
              !tgt.hasAttribute('data-lx-allow-select') &&
              !tgt.hasAttribute('data-lx-selectable') &&
              !isEditableElement(tgt)
            ) {
              const usVal = String(tgt.style.getPropertyValue('user-select') || '').toLowerCase();
              const wusVal = String(
                tgt.style.getPropertyValue('-webkit-user-select') || ''
              ).toLowerCase();
              if (usVal === 'text' || usVal === 'all') {
                tgt.style.removeProperty('user-select');
              }
              if (wusVal === 'text' || wusVal === 'all') {
                tgt.style.removeProperty('-webkit-user-select');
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
      attributeFilter: ['style', 'data-ce-sel', 'data-allow-copy', 'allow-copy'],
    });
  }

  const runImmediateSweep = () => {
    if (tamperDetected) {
      renderSelfContainedLockdownOverlay();
      return;
    }
    if (mobileBrowser) return;
    const hit = detectExtensionOrPrototypeTamper() || detectDevToolsActiveV8Session();
    if (hit) {
      triggerTamper(hit);
    }
  };

  if (!mobileBrowser) {
    window.addEventListener('blur', () => {
      if (tamperDetected || document.visibilityState === 'hidden') return;
      window.setTimeout(() => {
        if (!tamperDetected && document.visibilityState === 'visible') {
          runImmediateSweep();
        }
      }, 250);
    });

    if (watcherIntervalId === null) {
      watcherIntervalId = window.setInterval(() => {
        if (document.visibilityState === 'visible') {
          runImmediateSweep();
        }
      }, 1100);
    }
  }

  return tamperDetected;
}
