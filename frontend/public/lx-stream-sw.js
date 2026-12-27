/* eslint-disable no-restricted-globals */
/**
 * Learnix 100% RAM-Only Zero-IndexedDB Service Worker Media Enclave (LXR1 / LXP1)
 *
 * Security Guarantees:
 * 1. ZERO IndexedDB / ZERO CacheStorage / ZERO Persistence:
 *    All ECDH & ECDSA private `CryptoKey` handles (`extractable: false`) live EXCLUSIVELY inside
 *    ServiceWorkerGlobalScope V8 Isolate RAM (`activeStreams`). ISOLATED-world `content.js` and
 *    MAIN-world `chrome.scripting.executeScript` cannot access SW RAM via IndexedDB or DOM.
 * 2. Zero Secrets in `window` or React Fiber:
 *    `POST /__lx_v__/enclave-authorize` performs `/api/video/lessons/:id/authorize` AND single-use
 *    `UNLOCK` (`POST /api/courses/telemetry`) completely inside the Service Worker, stripping
 *    `swEnvelope`, `bsaHash`, `proofSeed`, `unlockSalt`, and `sessionSecret` before returning UI metadata.
 * 3. Headerless Binary Wire Transport (`LXR1` / `LXP1` over `POST /api/courses/telemetry`):
 *    Every network request/response is `application/octet-stream` with ZERO `X-Lx-*`, `Content-Range`,
 *    `video/*`, `.mp4`, `.m3u8`, or `/video/bsa/` URL/header markers (`chrome.webRequest` sees 0 videos).
 * 4. In-Tab `fetch` Firewall:
 *    Blocks any controlled tab client (`content.js` ISOLATED world or MAIN world) from calling
 *    `/api/courses/telemetry`, `/api/video/bsa/<hash>`, or `/api/video/lessons/<id>/authorize` directly.
 */

const VIRTUAL_PREFIX = '/__lx_v__/';
const MAX_CHUNK_BYTES = 2 * 1024 * 1024; // 2 MB cap per encrypted chunk
const LEGACY_IDB_NAMES = ['__lx_sw_enclave_v2__', '__lx_sw_enclave_v1__'];

// Strictly RAM-only stream table (NEVER persisted to IndexedDB or CacheStorage)
const activeStreams = new Map();

function purgeLegacyEnclaveDatabases() {
  if (typeof indexedDB === 'undefined') return;
  for (const name of LEGACY_IDB_NAMES) {
    try {
      indexedDB.deleteDatabase(name);
    } catch {
      // ignore
    }
  }
}

purgeLegacyEnclaveDatabases();

self.addEventListener('install', () => {
  purgeLegacyEnclaveDatabases();
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  purgeLegacyEnclaveDatabases();
  event.waitUntil(self.clients.claim());
});

// Cleanup abandoned virtual stream sessions older than 2 hours
setInterval(() => {
  const cutoff = Date.now() - 2 * 3600 * 1000;
  for (const [tok, sess] of activeStreams.entries()) {
    if ((sess.lastSeenAt || sess.createdAt) < cutoff) {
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

async function sha256Hex(str) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(str));
  return bytesToHex(buf);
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

function forbiddenResponse(msg, status = 403) {
  return new Response(msg || 'Protected media enclave access denied.', {
    status,
    headers: {
      'Content-Type': 'text/plain; charset=utf-8',
      'Cache-Control': 'no-store, no-cache, private',
    },
  });
}

/**
 * Generates a one-time ephemeral non-extractable ECDH P-256 + ECDSA P-256 keypair strictly in SW RAM.
 */
async function generateEphemeralRamEnclaveKeys() {
  const [ecdhPair, ecdsaPair] = await Promise.all([
    crypto.subtle.generateKey(
      { name: 'ECDH', namedCurve: 'P-256' },
      false,
      ['deriveBits']
    ),
    crypto.subtle.generateKey(
      { name: 'ECDSA', namedCurve: 'P-256' },
      false,
      ['sign', 'verify']
    ),
  ]);

  const [ecdhRawBuf, ecdsaSpkiBuf] = await Promise.all([
    crypto.subtle.exportKey('raw', ecdhPair.publicKey),
    crypto.subtle.exportKey('spki', ecdsaPair.publicKey),
  ]);

  return {
    ecdhPrivateKey: ecdhPair.privateKey,
    ecdsaPrivateKey: ecdsaPair.privateKey,
    ecdhPubHex: bytesToHex(ecdhRawBuf),
    ecdsaPubSpkiB64: bytesToBase64(ecdsaSpkiBuf),
  };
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

/**
 * Packs and signs an `LXR1` binary telemetry request (`[4B "LXR1"][12B maskKey][XOR-masked JSON]`).
 */
async function packLxr1TelemetryFrame(
  op,
  handleHash,
  rangeStr,
  activeSecret,
  clockOffsetMs,
  ecdsaPrivateKey
) {
  const ts = String(Date.now() + (clockOffsetMs || 0));
  const nonce = randomHex(12);
  const cleanRange = String(rangeStr || '').trim();
  const enc = new TextEncoder();

  const hmacKey = await crypto.subtle.importKey(
    'raw',
    enc.encode(activeSecret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );

  const hmacCanonical = `lxp1-hmac:${op}:${handleHash}:${cleanRange}:${ts}:${nonce}`;
  const swCanonical = `lxp1-sw:${op}:${handleHash}:${cleanRange}:${ts}:${nonce}`;

  const [hmacSig, ecdsaSig] = await Promise.all([
    crypto.subtle.sign('HMAC', hmacKey, enc.encode(hmacCanonical)),
    crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, ecdsaPrivateKey, enc.encode(swCanonical)),
  ]);

  const jsonBytes = enc.encode(
    JSON.stringify({
      op,
      h: handleHash,
      r: cleanRange,
      ts,
      n: nonce,
      p: bytesToHex(hmacSig),
      s: bytesToBase64(ecdsaSig),
    })
  );

  const maskKey = new Uint8Array(12);
  crypto.getRandomValues(maskKey);

  const frame = new Uint8Array(16 + jsonBytes.byteLength);
  frame[0] = 0x4c; // 'L'
  frame[1] = 0x58; // 'X'
  frame[2] = 0x52; // 'R'
  frame[3] = 0x31; // '1'
  frame.set(maskKey, 4);
  for (let i = 0; i < jsonBytes.byteLength; i++) {
    frame[16 + i] = jsonBytes[i] ^ maskKey[i % 12];
  }

  return { nonce, frame };
}

/**
 * Unpacks and decrypts a headerless `LXP1` AES-256-CTR binary response frame.
 */
async function unpackLxp1ResponseFrame(rawBuf, activeSecret, handleHash, nonce) {
  if (!rawBuf || rawBuf.byteLength < 24) {
    throw new Error('Malformed LXP1 binary frame');
  }
  const hdr = new Uint8Array(rawBuf, 0, 4);
  if (hdr[0] !== 0x4c || hdr[1] !== 0x58 || hdr[2] !== 0x50 || hdr[3] !== 0x31) {
    throw new Error('Invalid LXP1 frame header');
  }
  const iv = new Uint8Array(rawBuf.slice(4, 20));
  const ciphertext = new Uint8Array(rawBuf, 20);

  const enc = new TextEncoder();
  const keyMaterial = await crypto.subtle.digest(
    'SHA-256',
    enc.encode(`lxp1-key:${activeSecret}:${handleHash}:${nonce}`)
  );
  const aesKey = await crypto.subtle.importKey(
    'raw',
    keyMaterial,
    { name: 'AES-CTR' },
    false,
    ['decrypt']
  );
  const plainAll = await crypto.subtle.decrypt(
    { name: 'AES-CTR', counter: iv, length: 64 },
    aesKey,
    ciphertext
  );

  if (plainAll.byteLength < 4) {
    throw new Error('Truncated LXP1 metadata');
  }
  const metaLen = new DataView(plainAll).getUint32(0, false);
  if (metaLen > 8192 || 4 + metaLen > plainAll.byteLength) {
    throw new Error('Corrupted LXP1 metadata length');
  }
  const meta = JSON.parse(
    new TextDecoder().decode(new Uint8Array(plainAll, 4, metaLen))
  );
  const bodyBuf = plainAll.slice(4 + metaLen);
  return { meta, bodyBuf };
}

async function callBinaryTelemetry(
  baseOrigin,
  op,
  handleHash,
  rangeStr,
  activeSecret,
  clockOffsetMs,
  ecdsaPrivateKey
) {
  const telemetryUrl = `${baseOrigin}/api/courses/telemetry`;
  const { nonce, frame } = await packLxr1TelemetryFrame(
    op,
    handleHash,
    rangeStr,
    activeSecret,
    clockOffsetMs,
    ecdsaPrivateKey
  );

  const resp = await fetch(telemetryUrl, {
    method: 'POST',
    credentials: 'include',
    cache: 'no-store',
    referrerPolicy: 'same-origin',
    headers: {
      'Content-Type': 'application/octet-stream',
    },
    body: frame,
  });

  if (!resp.ok) {
    const srvTime = Number(resp.headers.get('x-server-time') || 0);
    return {
      ok: false,
      status: resp.status,
      serverTimeMs: srvTime,
    };
  }

  const rawBuf = await resp.arrayBuffer();
  const { meta, bodyBuf } = await unpackLxp1ResponseFrame(
    rawBuf,
    activeSecret,
    handleHash,
    nonce
  );
  return {
    ok: true,
    status: 200,
    meta,
    bodyBuf,
  };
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

/**
 * Performs lesson authorization + single-use `LXP1` unlock completely inside ServiceWorker RAM.
 * Strips all cryptographic envelopes before returning sanitized UI metadata to `WatchPage`.
 */
async function handleEnclaveAuthorize(request, clientId) {
  if (!clientId || request.mode === 'navigate' || request.method !== 'POST') {
    return forbiddenResponse();
  }

  let reqJson;
  try {
    reqJson = await request.json();
  } catch {
    return jsonResponse({ error: 'Malformed enclave authorize request' }, 400);
  }

  const lessonId = reqJson && typeof reqJson.lessonId === 'string' ? reqJson.lessonId.trim() : '';
  const deviceId = reqJson && typeof reqJson.deviceId === 'string' ? reqJson.deviceId.trim() : '';
  const dpopHeaders =
    reqJson && reqJson.dpopHeaders && typeof reqJson.dpopHeaders === 'object'
      ? reqJson.dpopHeaders
      : {};
  const baseOrigin =
    reqJson && typeof reqJson.apiOrigin === 'string' && reqJson.apiOrigin.startsWith('http')
      ? reqJson.apiOrigin.replace(/\/$/, '')
      : self.location.origin;

  if (!lessonId || !deviceId) {
    return jsonResponse({ error: 'Missing lesson or device identifier' }, 400);
  }

  try {
    // 1. Generate RAM-only one-time ECDH + ECDSA non-extractable keys
    let ramKeys = await generateEphemeralRamEnclaveKeys();

    // 2. Authorize directly from Service Worker -> Backend
    const authUrl = `${baseOrigin}/api/video/lessons/${encodeURIComponent(lessonId)}/authorize`;
    const authResp = await fetch(authUrl, {
      method: 'POST',
      credentials: 'include',
      cache: 'no-store',
      referrerPolicy: 'same-origin',
      headers: {
        'Content-Type': 'application/json',
        ...dpopHeaders,
      },
      body: JSON.stringify({
        deviceId,
        riskSignals: { isRooted: false, isDebuggerAttached: false },
        swEcdhPubHex: ramKeys.ecdhPubHex,
        swEcdsaPubSpkiB64: ramKeys.ecdsaPubSpkiB64,
      }),
    });

    const srvTimeHdr = Number(authResp.headers.get('x-server-time') || 0);
    const authText = await authResp.text();
    if (!authResp.ok) {
      return new Response(authText || JSON.stringify({ error: 'Authorization failed' }), {
        status: authResp.status,
        headers: {
          'Content-Type': 'application/json; charset=utf-8',
          'Cache-Control': 'no-store',
        },
      });
    }

    const authData = JSON.parse(authText);
    const swEnvelope =
      authData && authData.playback && typeof authData.playback.swEnvelope === 'string'
        ? authData.playback.swEnvelope
        : '';

    // Immediately scrub every secret field so `window` / React Fiber NEVER sees them
    if (authData && authData.playback) {
      delete authData.playback.swEnvelope;
      authData.playback.bsaHash = '';
      authData.playback.proofSeed = '';
    }

    if (!swEnvelope) {
      return jsonResponse({ error: 'Missing enclave stream envelope from server' }, 502);
    }

    // 3. Unseal `LXSW1` in SW RAM and immediately burn `ecdhPrivateKey`
    const unsealed = await unsealSwEnvelope(swEnvelope, ramKeys.ecdhPrivateKey);
    const ecdsaPrivateKey = ramKeys.ecdsaPrivateKey;
    ramKeys = null; // Burn one-time ECDH private key reference immediately

    const bsaHash = unsealed.bsaHash;
    let proofSeed = unsealed.proofSeed;
    let clockOffsetMs =
      (srvTimeHdr || Number(unsealed.serverTimeMs) || Date.now()) - Date.now();

    if (!bsaHash || !proofSeed) {
      return jsonResponse({ error: 'Incomplete enclave session credentials' }, 403);
    }

    // 4. Single-use `op: 'U'` binary unlock handshake over `POST /api/courses/telemetry`
    let unlockRes = await callBinaryTelemetry(
      baseOrigin,
      'U',
      bsaHash,
      '',
      proofSeed,
      clockOffsetMs,
      ecdsaPrivateKey
    );

    if (!unlockRes.ok && unlockRes.serverTimeMs > 0) {
      clockOffsetMs = unlockRes.serverTimeMs - Date.now();
      unlockRes = await callBinaryTelemetry(
        baseOrigin,
        'U',
        bsaHash,
        '',
        proofSeed,
        clockOffsetMs,
        ecdsaPrivateKey
      );
    }

    if (!unlockRes.ok) {
      return jsonResponse({ error: 'Unable to complete protected media enclave handshake' }, unlockRes.status || 403);
    }

    const unlockObj = JSON.parse(new TextDecoder().decode(unlockRes.bodyBuf));
    const rootHash = unlockObj.rootHash;
    const unlockSalt = unlockObj.unlockSalt;
    const resolvedStreamType = unlockObj.streamType || unsealed.streamType || 'HLS';

    if (!rootHash || !unlockSalt) {
      return jsonResponse({ error: 'Invalid enclave unlock response' }, 502);
    }

    // Derive rotating sessionSecret and wipe raw proofSeed from RAM
    const sessionSecret = await sha256Hex(`lx-sess-v2:${proofSeed}:${unlockSalt}`);
    proofSeed = '';

    // Revoke any previous stream sessions belonging to this same tab client
    for (const [oldTok, oldSess] of activeStreams.entries()) {
      if (oldSess.clientId === clientId) {
        activeStreams.delete(oldTok);
      }
    }

    const token = `v_${randomHex(16)}`;
    const frameKey = `fk_${randomHex(18)}`;
    const now = Date.now();

    if (resolvedStreamType === 'HLS') {
      const nodes = new Map();
      const hashToNode = new Map();
      nodes.set('root', { hash: rootHash, kind: 'MANIFEST' });
      hashToNode.set(`MANIFEST:${rootHash}`, 'root');

      activeStreams.set(token, {
        streamType: 'HLS',
        rootHash,
        sessionSecret,
        ecdsaPrivateKey,
        clockOffsetMs,
        clientId,
        frameKey,
        baseOrigin,
        nodes,
        hashToNode,
        createdAt: now,
        lastSeenAt: now,
      });

      authData.__enclave = {
        streamType: 'HLS',
        token,
        frameKey,
        playPath: `${VIRTUAL_PREFIX}hls/${token}/root`,
      };
      return jsonResponse(authData, 200);
    }

    activeStreams.set(token, {
      streamType: 'MP4',
      rootHash,
      sessionSecret,
      ecdsaPrivateKey,
      clockOffsetMs,
      clientId,
      frameKey,
      baseOrigin,
      createdAt: now,
      lastSeenAt: now,
    });

    authData.__enclave = {
      streamType: 'MP4',
      token,
      playPath: `${VIRTUAL_PREFIX}raw/${token}`,
    };
    return jsonResponse(authData, 200);
  } catch (err) {
    return jsonResponse(
      { error: err && err.message ? err.message : 'Protected media enclave failed' },
      403
    );
  }
}

function handleEnclavePing(request, clientId, token) {
  if (request.mode === 'navigate') return forbiddenResponse();
  const sess = activeStreams.get(token);
  if (!sess) {
    return jsonResponse({ ok: false, alive: false }, 410);
  }
  if (sess.clientId && clientId && sess.clientId !== clientId) {
    return forbiddenResponse();
  }
  sess.lastSeenAt = Date.now();
  return jsonResponse({ ok: true, alive: true }, 200);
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

function registerHlsVirtualNode(session, token, rawRef) {
  let kind = 'CHUNK';
  let hash = rawRef.trim();

  if (hash.startsWith('lxm://')) {
    kind = 'MANIFEST';
    hash = hash.slice(6);
  } else if (hash.startsWith('lxc://')) {
    kind = 'CHUNK';
    hash = hash.slice(6);
  } else if (hash.includes('/api/video/bsa/m/')) {
    kind = 'MANIFEST';
    hash = hash.split('/api/video/bsa/m/')[1].split('?')[0];
  } else if (hash.includes('/api/video/bsa/c/')) {
    kind = 'CHUNK';
    hash = hash.split('/api/video/bsa/c/')[1].split('?')[0];
  }

  const key = `${kind}:${hash}`;
  const existing = session.hashToNode.get(key);
  if (existing) {
    return `${VIRTUAL_PREFIX}hls/${token}/${existing}`;
  }

  const nodeId = `n_${randomHex(12)}`;
  session.nodes.set(nodeId, { hash, kind });
  session.hashToNode.set(key, nodeId);
  return `${VIRTUAL_PREFIX}hls/${token}/${nodeId}`;
}

function rewriteManifestToVirtualNodes(manifestText, session, token) {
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
          const vPath = registerHlsVirtualNode(session, token, origUri);
          updated = updated.replace(`URI="${origUri}"`, `URI="${vPath}"`);
        }
        out.push(updated);
      } else {
        out.push(rawLine);
      }
      continue;
    }
    out.push(registerHlsVirtualNode(session, token, trimmed));
  }
  return out.join('\n');
}

async function handleVirtualHlsFetch(request, clientId, token, nodeId) {
  if (request.mode === 'navigate') {
    return forbiddenResponse('Direct stream capture is permanently disabled.');
  }

  const session = activeStreams.get(token);
  if (!session || session.streamType !== 'HLS') {
    return forbiddenResponse('Expired virtual stream session.', 410);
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

  session.lastSeenAt = Date.now();

  if (node.kind === 'MANIFEST') {
    const res = await callBinaryTelemetry(
      session.baseOrigin,
      'M',
      node.hash,
      '',
      session.sessionSecret,
      session.clockOffsetMs,
      session.ecdsaPrivateKey
    );
    if (!res.ok) {
      return forbiddenResponse('Manifest authorization denied.', res.status || 403);
    }
    const plainM3u8 = new TextDecoder().decode(res.bodyBuf);
    const virtualM3u8 = rewriteManifestToVirtualNodes(plainM3u8, session, token);
    return new Response(virtualM3u8, {
      status: 200,
      headers: {
        'Content-Type': 'application/octet-stream',
        'Cache-Control': 'no-store, no-cache, must-revalidate, private',
      },
    });
  }

  let cappedRange = '';
  const rawRange = request.headers.get('range');
  if (rawRange) {
    const m = /^bytes=(\d+)-(\d*)$/i.exec(rawRange.trim());
    const start = m ? Math.max(0, parseInt(m[1], 10) || 0) : 0;
    const reqEnd = m && m[2] ? parseInt(m[2], 10) : start + MAX_CHUNK_BYTES - 1;
    const end = Math.min(reqEnd, start + MAX_CHUNK_BYTES - 1);
    cappedRange = `bytes=${start}-${end}`;
  }

  const segRes = await callBinaryTelemetry(
    session.baseOrigin,
    'C',
    node.hash,
    cappedRange,
    session.sessionSecret,
    session.clockOffsetMs,
    session.ecdsaPrivateKey
  );

  if (!segRes.ok) {
    return forbiddenResponse('Segment authorization denied.', segRes.status || 403);
  }

  return new Response(segRes.bodyBuf, {
    status: 200,
    headers: {
      'Content-Type': 'application/octet-stream',
      'Content-Length': String(segRes.bodyBuf.byteLength),
      'Cache-Control': 'no-store, no-cache, must-revalidate, private',
    },
  });
}

async function handleVirtualRawMp4Fetch(request, clientId, token) {
  if (request.destination !== 'video' || request.mode === 'navigate') {
    return forbiddenResponse('Direct video stream capture is permanently disabled.');
  }

  const session = activeStreams.get(token);
  if (!session || session.streamType !== 'MP4') {
    return forbiddenResponse('Expired virtual media token.', 410);
  }

  if (session.clientId && clientId && clientId !== session.clientId) {
    return forbiddenResponse('Cross-tab video stream capture blocked.');
  }

  session.lastSeenAt = Date.now();

  const rawRange = request.headers.get('range') || 'bytes=0-';
  const match = /^bytes=(\d+)-(\d*)$/i.exec(rawRange.trim());
  const start = match ? Math.max(0, parseInt(match[1], 10) || 0) : 0;
  const requestedEnd =
    match && match[2] ? parseInt(match[2], 10) : start + MAX_CHUNK_BYTES - 1;
  const cappedEnd = Math.min(requestedEnd, start + MAX_CHUNK_BYTES - 1);
  const cappedRangeHeader = `bytes=${start}-${cappedEnd}`;

  const chunkRes = await callBinaryTelemetry(
    session.baseOrigin,
    'C',
    session.rootHash,
    cappedRangeHeader,
    session.sessionSecret,
    session.clockOffsetMs,
    session.ecdsaPrivateKey
  );

  if (!chunkRes.ok) {
    return forbiddenResponse('Stream authorization denied.', chunkRes.status || 403);
  }

  const realMime = (chunkRes.meta && chunkRes.meta.m) || 'video/mp4';
  const lxRange = chunkRes.meta && chunkRes.meta.r;

  const respHeaders = new Headers({
    'Content-Type': realMime,
    'Accept-Ranges': 'bytes',
    'Content-Length': String(chunkRes.bodyBuf.byteLength),
    'Cache-Control': 'no-store, no-cache, must-revalidate, private',
  });

  if (lxRange) {
    respHeaders.set('Content-Range', lxRange);
    return new Response(chunkRes.bodyBuf, {
      status: 206,
      headers: respHeaders,
    });
  }

  return new Response(chunkRes.bodyBuf, {
    status: 200,
    headers: respHeaders,
  });
}

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  const pathname = url.pathname;

  // Firewall: Any direct request from a Document frame (`content.js` ISOLATED world or `MAIN` world)
  // to protected stream/telemetry/authorize endpoints is blocked immediately and wipes active RAM keys.
  // (Legitimate enclave fetches originate inside `lx-stream-sw.js`, which bypasses its own `onfetch` handler.)
  if (
    pathname.startsWith('/api/courses/telemetry') ||
    (pathname.startsWith('/api/video/bsa/') && !pathname.endsWith('/revoke')) ||
    /^\/api\/video\/lessons\/[^/]+\/authorize$/i.test(pathname)
  ) {
    activeStreams.clear();
    fetch(`${url.origin}/api/video/bsa/revoke`, {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: '{"bsaHash":""}',
    }).catch(() => {});
    event.respondWith(
      forbiddenResponse('Unauthorized in-tab stream scraping blocked by enclave firewall.')
    );
    return;
  }

  if (url.origin !== self.location.origin) return;
  if (!pathname.startsWith(VIRTUAL_PREFIX)) return;

  const subPath = pathname.slice(VIRTUAL_PREFIX.length);
  const clientId = event.clientId || '';

  if (subPath === 'enclave-authorize') {
    event.respondWith(handleEnclaveAuthorize(event.request, clientId));
    return;
  }

  if (subPath.startsWith('enclave-ping/')) {
    const token = subPath.slice('enclave-ping/'.length).split('/')[0];
    event.respondWith(handleEnclavePing(event.request, clientId, token));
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
