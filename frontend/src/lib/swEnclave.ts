import { apiFetch } from './api';
import { buildDpopHeaders } from './deviceCrypto';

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
  meta: SwEnclaveStreamMeta;
  nextReqId: number;
  pending: Map<number, PendingPortRequest>;
  closed: boolean;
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

/**
 * Strictly private lexical map of encrypted MessagePort sessions (`mountId -> PrivateEnclaveChannel`).
 * ZERO URLs, ZERO tokens, ZERO frame keys, and ZERO HTTP `/__lx_v__/` requests ever exist.
 */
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
    // Unregister any legacy `lx-stream-sw.js` worker registrations
    const regs = await navigator.serviceWorker.getRegistrations().catch(() => []);
    for (const r of regs) {
      const scriptUrl =
        r.active?.scriptURL || r.waiting?.scriptURL || r.installing?.scriptURL || '';
      if (scriptUrl.includes('lx-stream-sw.js')) {
        await r.unregister().catch(() => {});
      }
    }

    const reg = await navigator.serviceWorker.register('/sw-ui-cache.js?v=1.0.42', {
      scope: '/',
      updateViaCache: 'none',
    });

    await reg.update().catch(() => {});

    if (
      navigator.serviceWorker.controller &&
      navigator.serviceWorker.controller.scriptURL.includes('sw-ui-cache.js')
    ) {
      return true;
    }

    await new Promise<void>((resolve) => {
      const timeout = window.setTimeout(resolve, 3200);
      const onController = () => {
        if (navigator.serviceWorker.controller?.scriptURL.includes('sw-ui-cache.js')) {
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
        navigator.serviceWorker.controller?.scriptURL.includes('sw-ui-cache.js')
      ) {
        window.clearTimeout(timeout);
        navigator.serviceWorker.removeEventListener('controllerchange', onController);
        resolve();
      }
    });

    return Boolean(
      navigator.serviceWorker.controller &&
        navigator.serviceWorker.controller.scriptURL.includes('sw-ui-cache.js')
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

  const portAesKey = await new Promise<CryptoKey>((resolve, reject) => {
    const timer = window.setTimeout(() => {
      try {
        port1.close();
      } catch {
        // ignore
      }
      reject(new Error('Timed out binding encrypted media worker port'));
    }, 5000);

    port1.onmessage = async (evt) => {
      const d = evt.data;
      if (!d || typeof d !== 'object') return;
      if (d.t === 'LX_TAMPER') {
        window.clearTimeout(timer);
        window.__LEARNIX_TRIGGER_LOCKDOWN__?.(d.reason || 'Media enclave security violation');
        reject(new Error('Security lockdown'));
        return;
      }
      if (d.t === 'LX_PORT_READY' && typeof d.pubHex === 'string') {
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
            new TextEncoder().encode(`lx-port-gcm-v1:${bytesToHex(sharedBits)}`)
          );
          const aesKey = await subtleImportKey('raw', keyMat, { name: 'AES-GCM' }, false, [
            'encrypt',
            'decrypt',
          ]);
          resolve(aesKey);
        } catch (e) {
          reject(e instanceof Error ? e : new Error('Port key derivation failed'));
        }
      }
    };

    port1.start();
    controller.postMessage({ t: 'LX_PORT_INIT', pubHex: pagePubHex }, [port2]);
  });

  const channel: PrivateEnclaveChannel = {
    port: port1,
    portAesKey,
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
      window.__LEARNIX_TRIGGER_LOCKDOWN__?.(d.reason || 'Protected media enclave violation');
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
  const ready = await ensureActiveStreamEnclave();
  if (!ready) {
    throw new Error(
      'Protected media worker is unavailable in this browser mode. Disable private/incognito restrictions or use the official Learnix Android app.'
    );
  }

  const channel = await openEncryptedEnclaveChannel();
  const canonicalAuthPath = `/api/video/lessons/${lessonId}/authorize`;
  const apiOrigin = resolveApiOrigin();

  const attemptAuth = async () => {
    const dpopHeaders = await buildDpopHeaders('POST', canonicalAuthPath);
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
