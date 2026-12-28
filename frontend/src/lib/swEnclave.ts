import { apiFetch } from './api';
import { buildDpopHeaders, getSyncedTimestampMs } from './deviceCrypto';
import { isNativeMobile } from './nativeSecurity';

export interface SwEnclaveStreamMeta {
  streamType: 'HLS' | 'MP4';
  fileSize: number;
  mimeType: string;
}

interface PendingPortRequest {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  resolve: (val: any) => void;
  reject: (err: Error) => void;
  timer: number;
}

interface PrivateEnclaveChannel {
  port: MessagePort;
  portAesKey: CryptoKey;
  swPortPubHex: string;
  meta: SwEnclaveStreamMeta;
  nextReqId: number;
  pending: Map<number, PendingPortRequest>;
  closed: boolean;
}

interface BootVaultPayload {
  bootToken: string;
  tabKeyPromise: Promise<CryptoKeyPair> | null;
}

// Capture genuine native constructors & WebCrypto primitives at module evaluation time
const NativeMessageChannel = typeof MessageChannel !== 'undefined' ? MessageChannel : null;
const rawCrypto = typeof crypto !== 'undefined' ? crypto : null;
const rawSubtle = rawCrypto ? rawCrypto.subtle : null;
const getRandomValues = rawCrypto ? rawCrypto.getRandomValues.bind(rawCrypto) : null;
const subtleGenerateKey = rawSubtle ? rawSubtle.generateKey.bind(rawSubtle) : null;
const subtleExportKey = rawSubtle ? rawSubtle.exportKey.bind(rawSubtle) : null;
const subtleImportKey = rawSubtle ? rawSubtle.importKey.bind(rawSubtle) : null;
const subtleDeriveBits = rawSubtle ? rawSubtle.deriveBits.bind(rawSubtle) : null;
const subtleDigest = rawSubtle ? rawSubtle.digest.bind(rawSubtle) : null;
const subtleEncrypt = rawSubtle ? rawSubtle.encrypt.bind(rawSubtle) : null;
const subtleDecrypt = rawSubtle ? rawSubtle.decrypt.bind(rawSubtle) : null;
const subtleSign = rawSubtle ? rawSubtle.sign.bind(rawSubtle) : null;

/**
 * Consume the read-once `<head>` boot vault synchronously at module evaluation time
 * (before any `document_idle` content script or post-load MAIN-world script can execute).
 */
const claimedBootVault: BootVaultPayload | null = (() => {
  if (typeof window === 'undefined' || isNativeMobile()) return null;
  const winWithVault = window as Window & {
    __lx_claim_boot_enclave__?: () => BootVaultPayload | null;
  };
  if (typeof winWithVault.__lx_claim_boot_enclave__ === 'function') {
    return winWithVault.__lx_claim_boot_enclave__();
  }
  return null;
})();

let resolvedBootToken: string = claimedBootVault?.bootToken || '';
let cachedTabIdentity: { privateKey: CryptoKey; pubSpkiB64: string } | null = null;
let tabHasEverBeenVisible =
  typeof document !== 'undefined' && document.visibilityState === 'visible';

if (typeof document !== 'undefined' && !tabHasEverBeenVisible) {
  const onVis = () => {
    if (document.visibilityState === 'visible') {
      tabHasEverBeenVisible = true;
      document.removeEventListener('visibilitychange', onVis);
    }
  };
  document.addEventListener('visibilitychange', onVis);
}

const privateChannels = new Map<string, PrivateEnclaveChannel>();
let mountCounter = 0;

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

function bytesToHex(buf: ArrayBuffer | Uint8Array): string {
  const arr = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  let out = '';
  for (let i = 0; i < arr.length; i++) {
    out += arr[i].toString(16).padStart(2, '0');
  }
  return out;
}

function hexToBytes(hex: string): Uint8Array<ArrayBuffer> {
  const clean = hex.trim();
  const buf = new ArrayBuffer(clean.length / 2);
  const out = new Uint8Array(buf);
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

function bytesToBase64(buf: ArrayBuffer | Uint8Array): string {
  const arr = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  let bin = '';
  for (let i = 0; i < arr.byteLength; i++) {
    bin += String.fromCharCode(arr[i]);
  }
  return btoa(bin);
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

async function ensureTabHasBeenVisible(): Promise<void> {
  if (tabHasEverBeenVisible || typeof document === 'undefined') return;
  if (document.visibilityState === 'visible') {
    tabHasEverBeenVisible = true;
    return;
  }
  await new Promise<void>((resolve) => {
    const onVis = () => {
      if (document.visibilityState === 'visible') {
        tabHasEverBeenVisible = true;
        document.removeEventListener('visibilitychange', onVis);
        resolve();
      }
    };
    document.addEventListener('visibilitychange', onVis);
  });
}

async function getMainWorldTabAttestationIdentity(): Promise<{
  bootToken: string;
  privateKey: CryptoKey;
  pubSpkiB64: string;
}> {
  if (!subtleGenerateKey || !subtleExportKey) {
    throw new Error('WebCrypto subtle engine is unavailable');
  }

  // Local Vite dev-server fallback or bfcache/cached-HTML recovery without false-locking clean browsers
  if (!resolvedBootToken && typeof window !== 'undefined') {
    if (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1') {
      try {
        const devRes = await apiFetch<{ bootToken?: string }>('/video/dev-boot');
        if (devRes?.bootToken) {
          resolvedBootToken = devRes.bootToken;
        }
      } catch {
        // ignore
      }
    } else {
      try {
        const htmlResp = await window.fetch('/', {
          method: 'GET',
          credentials: 'same-origin',
          cache: 'no-store',
        });
        if (htmlResp.ok) {
          const htmlText = await htmlResp.text();
          const m = /<meta\s+name=["']lx-boot["']\s+content=["']([^"']+)["']/i.exec(htmlText);
          if (m?.[1]) {
            resolvedBootToken = m[1].trim();
          }
        }
      } catch {
        // ignore
      }
    }
  }

  if (!resolvedBootToken) {
    throw new Error('Session refreshed — please reload this page to start playback.');
  }

  if (!cachedTabIdentity) {
    const pair =
      (await claimedBootVault?.tabKeyPromise) ||
      ((await subtleGenerateKey({ name: 'ECDSA', namedCurve: 'P-256' }, false, [
        'sign',
        'verify',
      ])) as CryptoKeyPair);
    const spkiBuf = await subtleExportKey('spki', pair.publicKey);
    cachedTabIdentity = {
      privateKey: pair.privateKey,
      pubSpkiB64: bytesToBase64(spkiBuf),
    };
  }

  return {
    bootToken: resolvedBootToken,
    privateKey: cachedTabIdentity.privateKey,
    pubSpkiB64: cachedTabIdentity.pubSpkiB64,
  };
}

export async function ensureActiveStreamEnclave(): Promise<boolean> {
  purgeLegacyEnclaveIdb();
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) {
    return false;
  }
  try {
    const regs = await navigator.serviceWorker.getRegistrations().catch(() => []);
    for (const r of regs) {
      const scriptUrl =
        r.active?.scriptURL || r.waiting?.scriptURL || r.installing?.scriptURL || '';
      if (scriptUrl.includes('lx-stream-sw.js') || scriptUrl.includes('sw-ui-cache.js')) {
        await r.unregister().catch(() => {});
      }
    }

    const reg = await navigator.serviceWorker.register('/assets-manifest-sw.js?v=1.0.45', {
      scope: '/',
      updateViaCache: 'none',
    });

    await reg.update().catch(() => {});

    if (
      navigator.serviceWorker.controller &&
      navigator.serviceWorker.controller.scriptURL.includes('assets-manifest-sw.js')
    ) {
      return true;
    }

    await new Promise<void>((resolve) => {
      const timeout = window.setTimeout(resolve, 3500);
      const onController = () => {
        if (navigator.serviceWorker.controller?.scriptURL.includes('assets-manifest-sw.js')) {
          window.clearTimeout(timeout);
          navigator.serviceWorker.removeEventListener('controllerchange', onController);
          resolve();
        }
      };
      navigator.serviceWorker.addEventListener('controllerchange', onController);

      const sw = reg.active || reg.waiting || reg.installing;
      if (
        sw &&
        sw.state === 'activated' &&
        navigator.serviceWorker.controller?.scriptURL.includes('assets-manifest-sw.js')
      ) {
        window.clearTimeout(timeout);
        navigator.serviceWorker.removeEventListener('controllerchange', onController);
        resolve();
      }
    });

    return Boolean(
      navigator.serviceWorker.controller &&
        navigator.serviceWorker.controller.scriptURL.includes('assets-manifest-sw.js')
    );
  } catch {
    return false;
  }
}

async function openEncryptedEnclaveChannel(): Promise<PrivateEnclaveChannel> {
  if (
    !NativeMessageChannel ||
    !subtleGenerateKey ||
    !subtleExportKey ||
    !subtleImportKey ||
    !subtleDeriveBits ||
    !subtleDigest ||
    !subtleEncrypt ||
    !subtleDecrypt ||
    !getRandomValues
  ) {
    throw new Error('WebCrypto or MessageChannel unavailable in this browser');
  }

  const controller = navigator.serviceWorker?.controller;
  if (!controller) {
    throw new Error('Protected media worker controller is not active');
  }

  const pagePair = (await subtleGenerateKey({ name: 'ECDH', namedCurve: 'P-256' }, false, [
    'deriveBits',
  ])) as CryptoKeyPair;
  const pagePubRaw = await subtleExportKey('raw', pagePair.publicKey);
  const pagePubHex = bytesToHex(pagePubRaw);

  const mc = new NativeMessageChannel();
  const port1 = mc.port1;
  const port2 = mc.port2;

  const { portAesKey, swPortPubHex } = await new Promise<{
    portAesKey: CryptoKey;
    swPortPubHex: string;
  }>((resolve, reject) => {
    const timer = window.setTimeout(() => {
      try {
        port1.close();
      } catch {
        // ignore
      }
      reject(new Error('Timed out binding encrypted media worker port'));
    }, 5500);

    port1.onmessage = async (evt) => {
      const d = evt.data;
      if (!d || typeof d !== 'object') return;
      if (d.t === 'LX_TAMPER') {
        window.clearTimeout(timer);
        if (d.penalty) {
          window.__LEARNIX_TRIGGER_LOCKDOWN__?.(d.reason || 'Media enclave security violation');
        }
        reject(new Error(d.reason || 'Protected media stream unavailable'));
        return;
      }
      if (d.t === 'LX_CHAN_READY_V3' && typeof d.pubHex === 'string') {
        window.clearTimeout(timer);
        try {
          const swPub = await subtleImportKey(
            'raw',
            hexToBytes(d.pubHex),
            { name: 'ECDH', namedCurve: 'P-256' },
            false,
            []
          );
          const sharedBits = await subtleDeriveBits(
            { name: 'ECDH', public: swPub },
            pagePair.privateKey,
            256
          );
          const keyMat = await subtleDigest(
            'SHA-256',
            new TextEncoder().encode(`lx-port-gcm-v3:${bytesToHex(sharedBits)}`)
          );
          const aesKey = await subtleImportKey('raw', keyMat, { name: 'AES-GCM' }, false, [
            'encrypt',
            'decrypt',
          ]);
          resolve({ portAesKey: aesKey, swPortPubHex: d.pubHex });
        } catch (e) {
          reject(e instanceof Error ? e : new Error('Port key derivation failed'));
        }
      }
    };

    port1.start();
    controller.postMessage({ t: 'LX_CHAN_BIND_V3', pubHex: pagePubHex }, [port2]);
  });

  const channel: PrivateEnclaveChannel = {
    port: port1,
    portAesKey,
    swPortPubHex,
    meta: { streamType: 'HLS', fileSize: 0, mimeType: 'video/mp4' },
    nextReqId: 1,
    pending: new Map(),
    closed: false,
  };

  port1.onmessage = async (evt) => {
    const d = evt.data;
    if (!d || typeof d !== 'object') return;

    if (d.t === 'LX_TAMPER') {
      closeChannelInternal(channel);
      if (d.penalty) {
        window.__LEARNIX_TRIGGER_LOCKDOWN__?.(d.reason || 'Protected media enclave violation');
      }
      return;
    }

    try {
      if (d.t === 'J' && d.iv && d.ct) {
        const plainBuf = await subtleDecrypt!(
          { name: 'AES-GCM', iv: new Uint8Array(d.iv), tagLength: 128 },
          channel.portAesKey,
          d.ct
        );
        const msg = JSON.parse(new TextDecoder().decode(plainBuf));
        const pending = channel.pending.get(msg.id);
        if (pending) {
          channel.pending.delete(msg.id);
          window.clearTimeout(pending.timer);
          pending.resolve(msg);
        }
        return;
      }

      if (d.t === 'B' && d.metaIv && d.metaCt && d.binIv && d.binCt) {
        const [metaPlain, binPlain] = await Promise.all([
          subtleDecrypt!(
            { name: 'AES-GCM', iv: new Uint8Array(d.metaIv), tagLength: 128 },
            channel.portAesKey,
            d.metaCt
          ),
          subtleDecrypt!(
            { name: 'AES-GCM', iv: new Uint8Array(d.binIv), tagLength: 128 },
            channel.portAesKey,
            d.binCt
          ),
        ]);
        const metaObj = JSON.parse(new TextDecoder().decode(metaPlain));
        const pending = channel.pending.get(metaObj.id);
        if (pending) {
          channel.pending.delete(metaObj.id);
          window.clearTimeout(pending.timer);
          pending.resolve({ ...metaObj, buffer: binPlain });
        }
      }
    } catch {
      closeChannelInternal(channel);
    }
  };

  return channel;
}

function closeChannelInternal(ch: PrivateEnclaveChannel): void {
  if (ch.closed) return;
  ch.closed = true;
  for (const [, p] of ch.pending) {
    window.clearTimeout(p.timer);
    p.reject(new Error('Enclave channel closed'));
  }
  ch.pending.clear();
  try {
    ch.port.close();
  } catch {
    // ignore
  }
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function sendPortCommand<R = any>(
  ch: PrivateEnclaveChannel,
  payload: Record<string, unknown>,
  timeoutMs = 25_000
): Promise<R> {
  if (ch.closed || !subtleEncrypt || !getRandomValues) {
    throw new Error('Protected media channel is closed');
  }
  const id = ch.nextReqId++;
  const iv = new Uint8Array(12);
  getRandomValues(iv);
  const plain = new TextEncoder().encode(JSON.stringify({ id, ...payload }));
  const ct = await subtleEncrypt({ name: 'AES-GCM', iv, tagLength: 128 }, ch.portAesKey, plain);

  return new Promise<R>((resolve, reject) => {
    const timer = window.setTimeout(() => {
      ch.pending.delete(id);
      reject(new Error('Protected media request timed out'));
    }, timeoutMs);

    ch.pending.set(id, { resolve, reject, timer });
    ch.port.postMessage({ iv, ct }, [ct]);
  });
}

export async function authorizeLessonViaSwEnclave<T>(
  lessonId: string,
  deviceId: string
): Promise<{ data: T; mountId: string }> {
  if (!subtleSign || !getRandomValues) {
    throw new Error('WebCrypto signature engine unavailable');
  }

  // Wait until this tab has actually rendered in the foreground at least once (blocks `active: false` ghost tabs)
  await ensureTabHasBeenVisible();

  const tabIdentity = await getMainWorldTabAttestationIdentity();
  const ready = await ensureActiveStreamEnclave();
  if (!ready) {
    throw new Error(
      'Protected media worker is unavailable in this browser mode. Disable private/incognito restrictions or use the official Learnix Android app.'
    );
  }

  const channel = await openEncryptedEnclaveChannel();
  const apiOrigin = resolveApiOrigin();

  const attemptAuth = async () => {
    // DPoP signature is computed for `/api/courses/telemetry` (`op: 'A'`), NEVER exposing `/api/video/lessons/:id/authorize`!
    const dpopHeaders = await buildDpopHeaders('POST', '/api/courses/telemetry');
    const authTs = String(getSyncedTimestampMs());
    const nonceBytes = new Uint8Array(16);
    getRandomValues(nonceBytes);
    const authNonce = bytesToHex(nonceBytes);

    const canonicalTabAuth = `lx-tab-auth-v1:${tabIdentity.bootToken}:${lessonId}:${deviceId}:${channel.swPortPubHex}:${authTs}:${authNonce}`;
    const tabSigBuf = await subtleSign(
      { name: 'ECDSA', hash: 'SHA-256' },
      tabIdentity.privateKey,
      new TextEncoder().encode(canonicalTabAuth)
    );
    const tabSigB64 = bytesToBase64(tabSigBuf);

    return sendPortCommand<{
      ok: boolean;
      status: number;
      error?: string;
      authData?: T;
      streamMeta?: SwEnclaveStreamMeta;
    }>(
      channel,
      {
        op: 'AUTH',
        lessonId,
        deviceId,
        apiOrigin,
        dpopHeaders,
        bootToken: tabIdentity.bootToken,
        tabPubSpkiB64: tabIdentity.pubSpkiB64,
        authTs,
        authNonce,
        tabSigB64,
      },
      25_000
    );
  };

  try {
    let res = await attemptAuth();
    if (!res.ok && res.status === 401) {
      await apiFetch('/auth/me').catch(() => {});
      res = await attemptAuth();
    }

    if (!res.ok || !res.authData || !res.streamMeta) {
      closeChannelInternal(channel);
      throw new Error(res.error || 'Unable to authorize video lesson');
    }

    channel.meta = res.streamMeta;
    mountCounter += 1;
    const mountId = `m_${mountCounter}_${Date.now().toString(36)}`;
    privateChannels.set(mountId, channel);

    return {
      data: res.authData,
      mountId,
    };
  } catch (err) {
    closeChannelInternal(channel);
    throw err;
  }
}

export function getPrivateEnclaveMount(mountId?: string | null): SwEnclaveStreamMeta | null {
  if (!mountId) return null;
  const ch = privateChannels.get(mountId);
  if (!ch || ch.closed) return null;
  return ch.meta;
}

export async function fetchEnclaveHlsNode(
  mountId: string,
  virtualUri: string,
  rangeStart?: number,
  rangeEnd?: number
): Promise<{ ok: boolean; status: number; text?: string; buffer?: ArrayBuffer; error?: string }> {
  const ch = privateChannels.get(mountId);
  if (!ch || ch.closed) {
    return { ok: false, status: 410, error: 'Enclave channel closed' };
  }
  const nodeId = virtualUri.startsWith('lxe://')
    ? virtualUri.slice('lxe://'.length).split(/[?#]/)[0]
    : virtualUri.trim();

  return sendPortCommand(
    ch,
    {
      op: 'HLS_NODE',
      nodeId,
      ...(typeof rangeStart === 'number' ? { rangeStart } : {}),
      ...(typeof rangeEnd === 'number' ? { rangeEnd } : {}),
    },
    30_000
  );
}

export async function fetchEnclaveMp4Chunk(
  mountId: string,
  start: number,
  end: number
): Promise<{
  ok: boolean;
  status: number;
  buffer?: ArrayBuffer;
  start?: number;
  totalSize?: number;
  mime?: string;
  error?: string;
}> {
  const ch = privateChannels.get(mountId);
  if (!ch || ch.closed) {
    return { ok: false, status: 410, error: 'Enclave channel closed' };
  }
  return sendPortCommand(
    ch,
    {
      op: 'MP4_CHUNK',
      start,
      end,
    },
    30_000
  );
}

export async function pingSwEnclaveMount(mountId?: string | null): Promise<boolean> {
  if (!mountId) return false;
  const ch = privateChannels.get(mountId);
  if (!ch || ch.closed) return false;
  try {
    const res = await sendPortCommand<{ ok: boolean; alive: boolean }>(
      ch,
      { op: 'PING' },
      6000
    );
    return Boolean(res && res.alive);
  } catch {
    return false;
  }
}

export function revokeSwEnclaveMount(mountId?: string | null): void {
  if (mountId) {
    const ch = privateChannels.get(mountId);
    if (ch) {
      privateChannels.delete(mountId);
      sendPortCommand(ch, { op: 'REVOKE' }, 1500).catch(() => {});
      closeChannelInternal(ch);
    }
    return;
  }

  for (const [id, ch] of privateChannels.entries()) {
    privateChannels.delete(id);
    sendPortCommand(ch, { op: 'REVOKE' }, 1500).catch(() => {});
    closeChannelInternal(ch);
  }

  try {
    navigator.serviceWorker?.controller?.postMessage({ type: 'LX_REVOKE_STREAM' });
  } catch {
    // ignore
  }
}
