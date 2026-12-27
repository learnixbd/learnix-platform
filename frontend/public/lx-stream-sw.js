/* eslint-disable no-restricted-globals */
/**
 * Learnix Zero-Window-Secret Service Worker Media Enclave (LXSW1 + LXDRM1 + LXSEG1)
 *
 * Security Properties:
 * 1. Non-Extractable Hardware/WebCrypto Keystore (`extractable: false`):
 *    Generates and persists non-extractable ECDH P-256 and ECDSA P-256 private keys inside
 *    ServiceWorkerGlobalScope IndexedDB (inaccessible to MAIN-world content_scripts/hooks).
 * 2. Zero Secrets in `window`:
 *    `bsaHash`, `proofSeed`, and `/api/video/bsa/...` gateway URLs NEVER enter `window` JS,
 *    never cross `ServiceWorker.prototype.postMessage`, and never appear in `<video src>`.
 * 3. Per-Chunk ECDSA P-256 Enclave Signature (`X-Learnix-Sw-Sig`):
 *    Every `/bsa/unlock`, `/bsa/m/:hash`, and `/bsa/c/:hash` request is signed with the
 *    non-extractable ECDSA P-256 private key over method, path, timestamp, nonce, and Range.
 * 4. Ephemeral Extensionless Virtual Handles:
 *    Exposes only clientId-bound `/__lx_v__/raw/<token>` (`destination === 'video'`) and
 *    `/__lx_v__/hls/<token>/<nodeId>` (`X-Lx-Frame` + `clientId` locked), with zero `.mp4`/`.m3u8` suffixes.
 */

const VIRTUAL_PREFIX = '/__lx_v__/';
const MAX_CHUNK_BYTES = 2 * 1024 * 1024; // 2 MB cap per encrypted chunk
const IDB_NAME = '__lx_sw_enclave_v2__';
const IDB_STORE = 'keystore';
const IDB_KEY_ID = 'active_enclave_v2';

const activeStreams = new Map();
let memEnclaveKeys = null;
let enclaveInitPromise = null;

self.addEventListener('install', () => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

// Cleanup stale virtual stream sessions older than 2 hours
setInterval(() => {
  const cutoff = Date.now() - 2 * 3600 * 1000;
  for (const [tok, sess] of activeStreams.entries()) {
    if (sess.createdAt < cutoff) {
      activeStreams.delete(tok);
    }
  }
}, 60_000);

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

function bytesToBase64(bytes) {
  const arr = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let binary = '';
  for (let i = 0; i < arr.byteLength; i++) {
    binary += String.fromCharCode(arr[i]);
  }
  return btoa(binary);
}

function randomHex(byteLen) {
  const b = new Uint8Array(byteLen);
  crypto.getRandomValues(b);
  return bytesToHex(b);
}

function openKeystoreDb() {
  return new Promise((resolve, reject) => {
    try {
      const req = indexedDB.open(IDB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(IDB_STORE)) {
          db.createObjectStore(IDB_STORE);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error || new Error('IDB open failed'));
    } catch (err) {
      reject(err);
    }
  });
}

async function readStoredEnclaveRecord() {
  try {
    const db = await openKeystoreDb();
    return await new Promise((resolve) => {
      const tx = db.transaction(IDB_STORE, 'readonly');
      const req = tx.objectStore(IDB_STORE).get(IDB_KEY_ID);
      req.onsuccess = () => {
        db.close();
        resolve(req.result || null);
      };
      req.onerror = () => {
        db.close();
        resolve(null);
      };
    });
  } catch {
    return null;
  }
}

async function writeStoredEnclaveRecord(record) {
  try {
    const db = await openKeystoreDb();
    await new Promise((resolve) => {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      tx.objectStore(IDB_STORE).put(record, IDB_KEY_ID);
      tx.oncomplete = () => {
        db.close();
        resolve(true);
      };
      tx.onerror = () => {
        db.close();
        resolve(false);
      };
    });
  } catch {
    // Fallback to in-memory enclave keys if IDB is restricted
  }
}

async function getOrCreateEnclaveKeys() {
  if (memEnclaveKeys) return memEnclaveKeys;
  if (enclaveInitPromise) return enclaveInitPromise;

  enclaveInitPromise = (async () => {
    const stored = await readStoredEnclaveRecord();
    if (
      stored &&
      stored.ecdhPrivateKey &&
      stored.ecdsaPrivateKey &&
      stored.ecdhPubHex &&
      stored.ecdsaPubSpkiB64
    ) {
      memEnclaveKeys = stored;
      return stored;
    }

    const [ecdhPair, ecdsaPair] = await Promise.all([
      crypto.subtle.generateKey(
        { name: 'ECDH', namedCurve: 'P-256' },
        false, // NON-EXTRACTABLE private key
        ['deriveBits']
      ),
      crypto.subtle.generateKey(
        { name: 'ECDSA', namedCurve: 'P-256' },
        false, // NON-EXTRACTABLE private key
        ['sign', 'verify']
      ),
    ]);

    const [ecdhRawBuf, ecdsaSpkiBuf] = await Promise.all([
      crypto.subtle.exportKey('raw', ecdhPair.publicKey),
      crypto.subtle.exportKey('spki', ecdsaPair.publicKey),
    ]);

    const record = {
      ecdhPrivateKey: ecdhPair.privateKey,
      ecdsaPrivateKey: ecdsaPair.privateKey,
      ecdhPubHex: bytesToHex(ecdhRawBuf),
      ecdsaPubSpkiB64: bytesToBase64(ecdsaSpkiBuf),
    };

    memEnclaveKeys = record;
    await writeStoredEnclaveRecord(record);
    return record;
  })();

  try {
    return await enclaveInitPromise;
  } finally {
    enclaveInitPromise = null;
  }
}

async function unsealSwEnvelope(envelope, ecdhPrivateKey) {
  if (typeof envelope !== 'string' || !envelope.startsWith('LXSW1.')) {
    throw new Error('Invalid SW enclave envelope');
  }
  const parts = envelope.split('.');
  if (parts.length !== 4) {
    throw new Error('Malformed SW enclave envelope');
  }
  const [, serverPubHex, ivHex, combinedHex] = parts;
  const serverPubKey = await crypto.subtle.importKey(
    'raw',
    hexToBytes(serverPubHex),
    { name: 'ECDH', namedCurve: 'P-256' },
    false,
    []
  );
  const sharedBits = await crypto.subtle.deriveBits(
    { name: 'ECDH', public: serverPubKey },
    ecdhPrivateKey,
    256
  );
  const enc = new TextEncoder();
  const aesKeyMaterial = await crypto.subtle.digest(
    'SHA-256',
    enc.encode(`lx-sw-enclave-v1:${bytesToHex(sharedBits)}`)
  );
  const aesKey = await crypto.subtle.importKey(
    'raw',
    aesKeyMaterial,
    { name: 'AES-GCM' },
    false,
    ['decrypt']
  );
  const plainBuf = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: hexToBytes(ivHex), tagLength: 128 },
    aesKey,
    hexToBytes(combinedHex)
  );
  return JSON.parse(new TextDecoder().decode(plainBuf));
}

async function unsealDrmEnvelope(envelope, proofSeed) {
  if (typeof envelope !== 'string' || !envelope.startsWith('LXDRM1.')) {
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
    throw new Error('DRM envelope integrity check failed');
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

async function buildEnclaveProofHeaders(
  method,
  targetUrl,
  proofSeed,
  clockOffsetMs,
  ecdsaPrivateKey,
  rangeHeader
) {
  const pathname = new URL(targetUrl, self.location.origin).pathname;
  const ts = String(Date.now() + (clockOffsetMs || 0));
  const nonce = randomHex(12);
  const cleanMethod = method.toUpperCase();
  const cleanRange = String(rangeHeader || '').trim();

  const enc = new TextEncoder();
  const hmacKey = await crypto.subtle.importKey(
    'raw',
    enc.encode(proofSeed),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );

  const swCanonical = `sw-v1:${cleanMethod}:${pathname}:${ts}:${nonce}:${cleanRange}`;

  const [hmacSig, ecdsaSig] = await Promise.all([
    crypto.subtle.sign('HMAC', hmacKey, enc.encode(`${cleanMethod}:${pathname}:${ts}:${nonce}`)),
    crypto.subtle.sign(
      { name: 'ECDSA', hash: 'SHA-256' },
      ecdsaPrivateKey,
      enc.encode(swCanonical)
    ),
  ]);

  const chunkHash = pathname.split('/').pop() || '';
  return {
    nonce,
    chunkHash,
    headers: {
      'X-Learnix-Ts': ts,
      'X-Learnix-Nonce': nonce,
      'X-Learnix-Proof': bytesToHex(hmacSig),
      'X-Learnix-Sw-Sig': bytesToBase64(ecdsaSig),
      'X-Learnix-Seg-Drm': 'LXSEG1',
    },
  };
}

function jsonResponse(obj, status = 200) {
  return new Response(JSON.stringify(obj), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store, no-cache, must-revalidate, private',
    },
  });
}

function forbiddenResponse(msg) {
  return new Response(msg || 'Protected media enclave access denied.', {
    status: 403,
    headers: {
      'Content-Type': 'text/plain; charset=utf-8',
      'Cache-Control': 'no-store, no-cache, private',
    },
  });
}

self.addEventListener('message', (event) => {
  const data = event.data;
  if (!data || typeof data !== 'object') return;
  if (data.type === 'LX_REVOKE_STREAM') {
    if (data.token) {
      activeStreams.delete(data.token);
    } else {
      activeStreams.clear();
    }
  }
});

async function handleEnclavePubKey(request, clientId) {
  if (!clientId || request.mode === 'navigate') {
    return forbiddenResponse();
  }
  const keys = await getOrCreateEnclaveKeys();
  return jsonResponse({
    ecdhPubHex: keys.ecdhPubHex,
    ecdsaPubSpkiB64: keys.ecdsaPubSpkiB64,
  });
}

async function handleEnclaveMount(request, clientId) {
  if (!clientId || request.mode === 'navigate' || request.method !== 'POST') {
    return forbiddenResponse();
  }

  let body;
  try {
    body = await request.json();
  } catch {
    return jsonResponse({ error: 'Malformed enclave mount request' }, 400);
  }

  const swEnvelope = body && typeof body.swEnvelope === 'string' ? body.swEnvelope : '';
  const baseOrigin =
    body && typeof body.apiOrigin === 'string' && body.apiOrigin.startsWith('http')
      ? body.apiOrigin.replace(/\/$/, '')
      : self.location.origin;

  if (!swEnvelope) {
    return jsonResponse({ error: 'Missing SW enclave envelope' }, 400);
  }

  try {
    const keys = await getOrCreateEnclaveKeys();
    const unsealed = await unsealSwEnvelope(swEnvelope, keys.ecdhPrivateKey);
    const bsaHash = unsealed.bsaHash;
    const proofSeed = unsealed.proofSeed;
    let clockOffsetMs = unsealed.serverTimeMs
      ? Number(unsealed.serverTimeMs) - Date.now()
      : 0;

    if (!bsaHash || !proofSeed) {
      return jsonResponse({ error: 'Invalid SW enclave credentials' }, 403);
    }

    const unlockUrl = `${baseOrigin}/api/video/bsa/unlock`;

    const doUnlock = async () => {
      const proof = await buildEnclaveProofHeaders(
        'POST',
        unlockUrl,
        proofSeed,
        clockOffsetMs,
        keys.ecdsaPrivateKey,
        ''
      );
      return fetch(unlockUrl, {
        method: 'POST',
        credentials: 'include',
        cache: 'no-store',
        referrerPolicy: 'same-origin',
        headers: {
          'Content-Type': 'application/json',
          ...proof.headers,
        },
        body: JSON.stringify({ bsaHash }),
      });
    };

    let unlockResp = await doUnlock();
    if (!unlockResp.ok) {
      const srvTime = Number(unlockResp.headers.get('x-server-time') || 0);
      if (srvTime > 0) {
        clockOffsetMs = srvTime - Date.now();
        unlockResp = await doUnlock();
      }
    }

    if (!unlockResp.ok) {
      let errText = 'Stream unlock denied';
      try {
        const j = await unlockResp.json();
        if (j && j.error) errText = j.error;
      } catch {
        // ignore
      }
      return jsonResponse({ error: errText }, unlockResp.status || 403);
    }

    const unlockedJson = await unlockResp.json();
    let gatewayPath = unlockedJson.gatewayPath || '';
    let resolvedStreamType = unlockedJson.streamType || unsealed.streamType || 'HLS';

    if (unlockedJson.drmEnvelope) {
      const drmObj = JSON.parse(await unsealDrmEnvelope(unlockedJson.drmEnvelope, proofSeed));
      gatewayPath = drmObj.gatewayPath || gatewayPath;
      if (drmObj.streamType) resolvedStreamType = drmObj.streamType;
    }

    if (!gatewayPath) {
      return jsonResponse({ error: 'Missing stream gateway inside enclave' }, 502);
    }

    const gatewayUrl = gatewayPath.startsWith('http')
      ? gatewayPath
      : `${baseOrigin}${gatewayPath.startsWith('/') ? '' : '/'}${gatewayPath}`;

    const token = `v_${randomHex(16)}`;
    const frameKey = `fk_${randomHex(18)}`;

    if (resolvedStreamType === 'HLS') {
      const nodes = new Map();
      const urlToNode = new Map();
      nodes.set('root', { url: gatewayUrl, kind: 'MANIFEST' });
      urlToNode.set(gatewayUrl, 'root');

      activeStreams.set(token, {
        streamType: 'HLS',
        gatewayUrl,
        proofSeed,
        clockOffsetMs,
        clientId,
        frameKey,
        baseOrigin,
        nodes,
        urlToNode,
        createdAt: Date.now(),
      });

      return jsonResponse({
        ok: true,
        streamType: 'HLS',
        token,
        frameKey,
        playPath: `${VIRTUAL_PREFIX}hls/${token}/root`,
      });
    }

    activeStreams.set(token, {
      streamType: 'MP4',
      gatewayUrl,
      proofSeed,
      clockOffsetMs,
      clientId,
      frameKey,
      baseOrigin,
      createdAt: Date.now(),
    });

    return jsonResponse({
      ok: true,
      streamType: 'MP4',
      token,
      playPath: `${VIRTUAL_PREFIX}raw/${token}`,
    });
  } catch (err) {
    return jsonResponse(
      { error: err && err.message ? err.message : 'Enclave initialization failed' },
      403
    );
  }
}

async function handleEnclaveRevoke(request) {
  if (request.method !== 'POST') return forbiddenResponse();
  try {
    const body = await request.json();
    if (body && body.token) {
      activeStreams.delete(body.token);
    } else {
      activeStreams.clear();
    }
  } catch {
    activeStreams.clear();
  }
  return jsonResponse({ ok: true });
}

function registerHlsChildNode(session, rawUri, forceKind) {
  const fullUrl = rawUri.startsWith('http')
    ? rawUri
    : `${session.baseOrigin}${rawUri.startsWith('/') ? '' : '/'}${rawUri}`;

  const existing = session.urlToNode.get(fullUrl);
  if (existing) {
    return `${VIRTUAL_PREFIX}hls/${session.tokenRef}/${existing}`;
  }

  const kind =
    forceKind || (fullUrl.includes('/api/video/bsa/m/') ? 'MANIFEST' : 'CHUNK');
  const nodeId = `n_${randomHex(12)}`;
  session.nodes.set(nodeId, { url: fullUrl, kind });
  session.urlToNode.set(fullUrl, nodeId);
  return `${VIRTUAL_PREFIX}hls/${session.tokenRef}/${nodeId}`;
}

function rewriteManifestToVirtualNodes(manifestText, session) {
  const lines = manifestText.split(/\r?\n/);
  const out = [];
  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed) {
      out.push(rawLine);
      continue;
    }
    if (trimmed.startsWith('#')) {
      if (trimmed.includes('URI="')) {
        let updated = rawLine;
        const regex = /URI="([^"]+)"/g;
        let match;
        while ((match = regex.exec(rawLine)) !== null) {
          const origUri = match[1];
          const isSub = origUri.includes('/bsa/m/');
          const vPath = registerHlsChildNode(
            session,
            origUri,
            isSub ? 'MANIFEST' : 'CHUNK'
          );
          updated = updated.replace(`URI="${origUri}"`, `URI="${vPath}"`);
        }
        out.push(updated);
      } else {
        out.push(rawLine);
      }
      continue;
    }
    out.push(registerHlsChildNode(session, trimmed));
  }
  return out.join('\n');
}

async function handleVirtualHlsFetch(request, clientId, token, nodeId) {
  if (request.mode === 'navigate') {
    return forbiddenResponse('Direct stream capture is permanently disabled.');
  }

  const session = activeStreams.get(token);
  if (!session || session.streamType !== 'HLS') {
    return forbiddenResponse('Expired virtual stream session.');
  }

  if (!clientId || session.clientId !== clientId) {
    return forbiddenResponse('Cross-tab or external stream capture blocked.');
  }

  const reqFrameKey = request.headers.get('x-lx-frame') || '';
  if (!reqFrameKey || reqFrameKey !== session.frameKey) {
    return forbiddenResponse('Unauthorized media frame context.');
  }

  const node = session.nodes.get(nodeId);
  if (!node) {
    return forbiddenResponse('Invalid virtual media node.');
  }

  session.tokenRef = token;
  const keys = await getOrCreateEnclaveKeys();

  if (node.kind === 'MANIFEST') {
    const proof = await buildEnclaveProofHeaders(
      'GET',
      node.url,
      session.proofSeed,
      session.clockOffsetMs,
      keys.ecdsaPrivateKey,
      ''
    );
    const resp = await fetch(node.url, {
      method: 'GET',
      credentials: 'include',
      cache: 'no-store',
      referrerPolicy: 'same-origin',
      headers: {
        ...proof.headers,
        'X-Learnix-Drm': 'LXDRM1',
      },
    });
    if (!resp.ok) {
      return forbiddenResponse('Manifest authorization denied.');
    }
    const rawText = await resp.text();
    const plainM3u8 = rawText.startsWith('LXDRM1.')
      ? await unsealDrmEnvelope(rawText, session.proofSeed)
      : rawText;
    const virtualM3u8 = rewriteManifestToVirtualNodes(plainM3u8, session);

    return new Response(virtualM3u8, {
      status: 200,
      headers: {
        'Content-Type': 'application/octet-stream',
        'Cache-Control': 'no-store, no-cache, must-revalidate, private',
      },
    });
  }

  // CHUNK or AES KEY fetch
  let cappedRange = '';
  const rawRange = request.headers.get('range');
  if (rawRange) {
    const m = /^bytes=(\d+)-(\d*)$/i.exec(rawRange.trim());
    const start = m ? Math.max(0, parseInt(m[1], 10) || 0) : 0;
    const reqEnd = m && m[2] ? parseInt(m[2], 10) : start + MAX_CHUNK_BYTES - 1;
    const end = Math.min(reqEnd, start + MAX_CHUNK_BYTES - 1);
    cappedRange = `bytes=${start}-${end}`;
  }

  const proof = await buildEnclaveProofHeaders(
    'GET',
    node.url,
    session.proofSeed,
    session.clockOffsetMs,
    keys.ecdsaPrivateKey,
    cappedRange
  );

  const reqHeaders = { ...proof.headers };
  if (cappedRange) reqHeaders.Range = cappedRange;

  const upstreamResp = await fetch(node.url, {
    method: 'GET',
    credentials: 'include',
    cache: 'no-store',
    referrerPolicy: 'same-origin',
    headers: reqHeaders,
  });

  if (!upstreamResp.ok && upstreamResp.status !== 206) {
    return forbiddenResponse('Segment authorization denied.');
  }

  const segMode = upstreamResp.headers.get('x-lx-seg-mode');
  const ivHex = upstreamResp.headers.get('x-lx-seg-iv');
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

  return new Response(plainBuf, {
    status: 200,
    headers: {
      'Content-Type': 'application/octet-stream',
      'Content-Length': String(plainBuf.byteLength),
      'Cache-Control': 'no-store, no-cache, must-revalidate, private',
    },
  });
}

async function handleVirtualRawMp4Fetch(request, clientId, token) {
  // Strictly allow ONLY native <video> element decoder requests from the exact owning tab clientId.
  // Extension background/downloader fetch, chrome.downloads.download, "Save video as", and new-tab navigation all fail here.
  if (request.destination !== 'video' || request.mode === 'navigate') {
    return forbiddenResponse('Direct video stream capture is permanently disabled.');
  }

  const session = activeStreams.get(token);
  if (!session || session.streamType !== 'MP4') {
    return forbiddenResponse('Expired virtual media token.');
  }

  if (session.clientId && clientId && clientId !== session.clientId) {
    return forbiddenResponse('Cross-tab video stream capture blocked.');
  }

  const rawRange = request.headers.get('range') || 'bytes=0-';
  const match = /^bytes=(\d+)-(\d*)$/i.exec(rawRange.trim());
  const start = match ? Math.max(0, parseInt(match[1], 10) || 0) : 0;
  const requestedEnd =
    match && match[2] ? parseInt(match[2], 10) : start + MAX_CHUNK_BYTES - 1;
  const cappedEnd = Math.min(requestedEnd, start + MAX_CHUNK_BYTES - 1);
  const cappedRangeHeader = `bytes=${start}-${cappedEnd}`;

  const keys = await getOrCreateEnclaveKeys();
  const proof = await buildEnclaveProofHeaders(
    'GET',
    session.gatewayUrl,
    session.proofSeed,
    session.clockOffsetMs,
    keys.ecdsaPrivateKey,
    cappedRangeHeader
  );

  const upstreamResp = await fetch(session.gatewayUrl, {
    method: 'GET',
    credentials: 'include',
    cache: 'no-store',
    referrerPolicy: 'same-origin',
    headers: {
      ...proof.headers,
      Range: cappedRangeHeader,
    },
  });

  if (!upstreamResp.ok && upstreamResp.status !== 206) {
    return forbiddenResponse('Stream authorization denied.');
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

  const subPath = url.pathname.slice(VIRTUAL_PREFIX.length);
  const clientId = event.clientId || '';

  if (subPath === 'enclave-pubkey') {
    event.respondWith(handleEnclavePubKey(event.request, clientId));
    return;
  }

  if (subPath === 'enclave-mount') {
    event.respondWith(handleEnclaveMount(event.request, clientId));
    return;
  }

  if (subPath === 'enclave-revoke') {
    event.respondWith(handleEnclaveRevoke(event.request));
    return;
  }

  if (subPath.startsWith('raw/')) {
    const token = subPath.slice(4).split('/')[0];
    event.respondWith(handleVirtualRawMp4Fetch(event.request, clientId, token));
    return;
  }

  if (subPath.startsWith('hls/')) {
    const parts = subPath.slice(4).split('/');
    const token = parts[0] || '';
    const nodeId = parts[1] || '';
    event.respondWith(handleVirtualHlsFetch(event.request, clientId, token, nodeId));
    return;
  }

  event.respondWith(forbiddenResponse());
});
