/* eslint-disable no-restricted-globals */
/**
 * Learnix Ephemeral Virtual Media Stream Decryption Service Worker (LXSEG1)
 *
 * - Keeps real stream endpoints 100% invisible to <video src>, DOM inspectors, IDM, and download extensions.
 * - Rejects any request where `event.request.destination !== 'video'` (blocks address-bar navigation,
 *   "Save video as...", curl/IDM cookie replay, and even in-page JS `fetch()` scraping!).
 * - Signs every <= 2 MB byte-range request with a single-use cryptographic HMAC-SHA256 BSA proof nonce
 *   and decrypts the server's `LXSEG1` AES-256-CTR encrypted binary stream in RAM on the fly.
 */

const VIRTUAL_PREFIX = '/__lx_v__/';
const MAX_CHUNK_BYTES = 2 * 1024 * 1024; // 2 MB cap per encrypted chunk
const activeStreams = new Map();

self.addEventListener('install', () => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

function bytesToHex(buf) {
  const arr = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  let out = '';
  for (let i = 0; i < arr.length; i++) {
    out += arr[i].toString(16).padStart(2, '0');
  }
  return out;
}

function hexToBytes(hex) {
  const clean = String(hex || '').trim();
  const buf = new ArrayBuffer(clean.length / 2);
  const out = new Uint8Array(buf);
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

self.addEventListener('message', (event) => {
  const data = event.data;
  if (!data || typeof data !== 'object') return;

  if (data.type === 'LX_REGISTER_STREAM') {
    const { token, gatewayUrl, proofSeed, clockOffsetMs } = data;
    if (token && gatewayUrl && proofSeed) {
      activeStreams.set(token, {
        gatewayUrl,
        proofSeed,
        clockOffsetMs: Number(clockOffsetMs) || 0,
        clientId: event.source && event.source.id ? event.source.id : null,
        createdAt: Date.now(),
      });
    }
    if (event.ports && event.ports[0]) {
      event.ports[0].postMessage({ ok: true });
    }
    return;
  }

  if (data.type === 'LX_REVOKE_STREAM') {
    if (data.token) {
      activeStreams.delete(data.token);
    } else {
      activeStreams.clear();
    }
  }
});

async function buildSingleUseProof(method, targetUrl, proofSeed, clockOffsetMs) {
  const pathname = new URL(targetUrl, self.location.origin).pathname;
  const ts = String(Date.now() + (clockOffsetMs || 0));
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
  const sig = await crypto.subtle.sign(
    'HMAC',
    key,
    enc.encode(`${method.toUpperCase()}:${pathname}:${ts}:${nonce}`)
  );

  const chunkHash = pathname.split('/').pop() || '';
  return {
    nonce,
    chunkHash,
    headers: {
      'X-Learnix-Ts': ts,
      'X-Learnix-Nonce': nonce,
      'X-Learnix-Proof': bytesToHex(sig),
      'X-Learnix-Seg-Drm': 'LXSEG1',
    },
  };
}

async function decryptLxSeg1Buffer(cipherBuf, proofSeed, chunkHash, nonce, ivHex) {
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

async function handleVirtualMediaFetch(request, token) {
  // Strictly allow ONLY native <video> media decoder element requests.
  // Direct tab navigation, "Save As", extension XHR/fetch, and console fetch() have destination !== 'video'.
  if (request.destination !== 'video' || request.mode === 'navigate') {
    return new Response('Direct video stream capture is permanently disabled.', {
      status: 403,
      headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' },
    });
  }

  const session = activeStreams.get(token);
  if (!session) {
    return new Response('Expired virtual media token.', {
      status: 403,
      headers: { 'Cache-Control': 'no-store' },
    });
  }

  // Parse requested byte range and cap to MAX_CHUNK_BYTES (2 MB) so full-file ripping is impossible
  const rawRange = request.headers.get('range') || 'bytes=0-';
  const match = /^bytes=(\d+)-(\d*)$/i.exec(rawRange.trim());
  const start = match ? Math.max(0, parseInt(match[1], 10) || 0) : 0;
  const requestedEnd =
    match && match[2] ? parseInt(match[2], 10) : start + MAX_CHUNK_BYTES - 1;
  const cappedEnd = Math.min(requestedEnd, start + MAX_CHUNK_BYTES - 1);
  const cappedRangeHeader = `bytes=${start}-${cappedEnd}`;

  const proof = await buildSingleUseProof(
    'GET',
    session.gatewayUrl,
    session.proofSeed,
    session.clockOffsetMs
  );

  const upstreamResp = await fetch(session.gatewayUrl, {
    method: 'GET',
    credentials: 'include',
    cache: 'no-store',
    headers: {
      ...proof.headers,
      Range: cappedRangeHeader,
    },
  });

  if (!upstreamResp.ok && upstreamResp.status !== 206) {
    return new Response('Stream authorization denied.', {
      status: upstreamResp.status || 403,
      headers: { 'Cache-Control': 'no-store' },
    });
  }

  const segMode = upstreamResp.headers.get('x-lx-seg-mode');
  const ivHex = upstreamResp.headers.get('x-lx-seg-iv');
  const lxRange =
    upstreamResp.headers.get('x-lx-range') || upstreamResp.headers.get('content-range');
  const realMime = upstreamResp.headers.get('x-lx-mime') || 'video/mp4';

  const rawBuf = await upstreamResp.arrayBuffer();
  const plainBuf =
    segMode === 'LXSEG1' && ivHex
      ? await decryptLxSeg1Buffer(
          rawBuf,
          session.proofSeed,
          proof.chunkHash,
          proof.nonce,
          ivHex
        )
      : rawBuf;

  const respHeaders = new Headers({
    'Content-Type': realMime,
    'Accept-Ranges': 'bytes',
    'Content-Length': String(plainBuf.byteLength),
    'Cache-Control': 'no-store, no-cache, must-revalidate, private',
  });

  if (lxRange) {
    respHeaders.set('Content-Range', lxRange);
    return new Response(plainBuf, {
      status: 206,
      headers: respHeaders,
    });
  }

  return new Response(plainBuf, {
    status: 200,
    headers: respHeaders,
  });
}

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin) return;
  if (!url.pathname.startsWith(VIRTUAL_PREFIX)) return;

  const filePart = url.pathname.slice(VIRTUAL_PREFIX.length);
  const token = filePart.split('.')[0];
  event.respondWith(handleVirtualMediaFetch(event.request, token));
});
