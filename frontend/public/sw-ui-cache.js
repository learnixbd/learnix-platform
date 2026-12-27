/* eslint-disable no-restricted-globals */
'use strict';

/**
 * Learnix Zero-Network-URL Closure-Isolated Media Enclave Worker
 * - Zero global symbols on ServiceWorkerGlobalScope (defeats CDP Runtime.evaluate).
 * - Active self-revoking honeypot getters on legacy globals (`activeStreams`, `callBinaryTelemetry`).
 * - Zero `/__lx_v__/` HTTP video/manifest endpoints (zero PerformanceObserver / webRequest / DOM src leaks).
 * - End-to-end ECDH P-256 + AES-256-GCM encrypted transferred MessageChannel transport.
 * - Strict monotonic sequence counter (`q`) bound into HMAC-SHA256 + ECDSA-P256 `LXR1` signatures.
 */
(() => {
  const rawFetch = self.fetch;
  const boundFetch = rawFetch.bind(self);
  const fnToString = Function.prototype.toString;
  const rawCrypto = self.crypto;
  const rawSubtle = rawCrypto.subtle;
  const getRandomValues = rawCrypto.getRandomValues.bind(rawCrypto);
  const subtleGenerateKey = rawSubtle.generateKey.bind(rawSubtle);
  const subtleExportKey = rawSubtle.exportKey.bind(rawSubtle);
  const subtleImportKey = rawSubtle.importKey.bind(rawSubtle);
  const subtleDeriveBits = rawSubtle.deriveBits.bind(rawSubtle);
  const subtleDigest = rawSubtle.digest.bind(rawSubtle);
  const subtleEncrypt = rawSubtle.encrypt.bind(rawSubtle);
  const subtleDecrypt = rawSubtle.decrypt.bind(rawSubtle);
  const subtleSign = rawSubtle.sign.bind(rawSubtle);

  const rawConsoleTable =
    self.console && typeof self.console.table === 'function' ? self.console.table : null;
  const rawConsoleDebug =
    self.console && typeof self.console.debug === 'function' ? self.console.debug : null;
  const rawConsoleClear =
    self.console && typeof self.console.clear === 'function' ? self.console.clear : null;
  const boundConsoleTable = rawConsoleTable ? rawConsoleTable.bind(self.console) : null;
  const boundConsoleDebug = rawConsoleDebug ? rawConsoleDebug.bind(self.console) : null;
  const boundConsoleClear = rawConsoleClear ? rawConsoleClear.bind(self.console) : null;

  const MAX_CHUNK_BYTES = 2 * 1024 * 1024;
  const LEGACY_IDB_NAMES = ['__lx_sw_enclave_v2__', '__lx_sw_enclave_v1__'];

  // Private closure-only channel registry (unreachable from global CDP Runtime.evaluate)
  const activeChannels = new Set();
  const activeSessionsByClient = new Map();
  let swBurnLatched = false;

  function purgeLegacyDatabases() {
    if (typeof indexedDB === 'undefined') return;
    for (const name of LEGACY_IDB_NAMES) {
      try {
        indexedDB.deleteDatabase(name);
      } catch {
        // ignore
      }
    }
  }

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
    getRandomValues(b);
    return bytesToHex(b);
  }

  async function sha256Hex(str) {
    const buf = await subtleDigest('SHA-256', new TextEncoder().encode(str));
    return bytesToHex(buf);
  }

  function sendServerRevoke(originHint) {
    const base = originHint || self.location.origin;
    try {
      boundFetch(`${base}/api/video/bsa/revoke`, {
        method: 'POST',
        credentials: 'include',
        cache: 'no-store',
        headers: { 'Content-Type': 'application/json' },
        body: '{"bsaHash":""}',
      }).catch(() => {});
    } catch {
      // ignore
    }
  }

  function burnAllEnclaveSessions(reason) {
    let originHint = self.location.origin;
    for (const ctx of activeChannels) {
      if (ctx.session && ctx.session.baseOrigin) {
        originHint = ctx.session.baseOrigin;
      }
      ctx.session = null;
      ctx.closed = true;
      try {
        ctx.port.postMessage({ t: 'LX_TAMPER', reason: reason || 'Enclave integrity violation' });
      } catch {
        // ignore
      }
      try {
        ctx.port.close();
      } catch {
        // ignore
      }
    }
    activeChannels.clear();
    activeSessionsByClient.clear();
    sendServerRevoke(originHint);
  }

  // Arm lethal CDP Runtime.evaluate honeypot traps on ServiceWorkerGlobalScope
  const trapNames = [
    'activeStreams',
    'callBinaryTelemetry',
    'packLxr1TelemetryFrame',
    'unpackLxp1ResponseFrame',
  ];
  for (const propName of trapNames) {
    try {
      Object.defineProperty(self, propName, {
        configurable: false,
        enumerable: false,
        get() {
          swBurnLatched = true;
          burnAllEnclaveSessions('Service Worker debugger memory probe detected');
          return undefined;
        },
        set() {
          swBurnLatched = true;
          burnAllEnclaveSessions('Service Worker global tamper detected');
        },
      });
    } catch {
      // ignore
    }
  }

  function isNativeFn(fn) {
    if (typeof fn !== 'function') return false;
    try {
      if ('prototype' in fn || Object.getOwnPropertyDescriptor(fn, 'prototype') !== undefined) {
        return false;
      }
      return fnToString.call(fn).indexOf('[native code]') !== -1;
    } catch {
      return false;
    }
  }

  function detectSwInspectorOrTamper() {
    if (swBurnLatched) return 'Service Worker security latch active';
    try {
      if (
        self.fetch !== rawFetch ||
        !isNativeFn(self.fetch) ||
        self.crypto !== rawCrypto ||
        self.crypto.subtle !== rawSubtle ||
        !isNativeFn(self.crypto.subtle.sign) ||
        !isNativeFn(self.crypto.subtle.decrypt) ||
        !isNativeFn(Map.prototype.get) ||
        !isNativeFn(Response.prototype.arrayBuffer)
      ) {
        return 'Service Worker prototype tampering detected';
      }
    } catch {
      return 'Service Worker intrinsic check failed';
    }

    try {
      const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
      // eslint-disable-next-line no-debugger
      debugger;
      const elapsed = (typeof performance !== 'undefined' ? performance.now() : Date.now()) - t0;
      if (elapsed >= 95) {
        return 'Service Worker debugger breakpoint pause detected';
      }
    } catch {
      // ignore
    }

    try {
      let opened = false;
      if (boundConsoleTable && rawConsoleTable && isNativeFn(rawConsoleTable)) {
        const row = {};
        Object.defineProperty(row, '_sw', {
          enumerable: true,
          configurable: true,
          get() {
            opened = true;
            return 1;
          },
        });
        boundConsoleTable([row]);
      }
      if (!opened && boundConsoleDebug && rawConsoleDebug && isNativeFn(rawConsoleDebug)) {
        const errProbe = new Error();
        Object.defineProperty(errProbe, 'stack', {
          configurable: true,
          get() {
            opened = true;
            return '';
          },
        });
        boundConsoleDebug(errProbe);
      }
      if (opened) {
        try {
          if (boundConsoleClear) boundConsoleClear();
        } catch {
          // ignore
        }
        return 'Service Worker V8 inspector session detected';
      }
    } catch {
      // ignore
    }

    return null;
  }

  purgeLegacyDatabases();

  self.addEventListener('install', () => {
    purgeLegacyDatabases();
    self.skipWaiting();
  });

  self.addEventListener('activate', (event) => {
    purgeLegacyDatabases();
    event.waitUntil(self.clients.claim());
  });

  setInterval(() => {
    if (activeChannels.size > 0) {
      const hit = detectSwInspectorOrTamper();
      if (hit) {
        burnAllEnclaveSessions(hit);
        return;
      }
    }
    const cutoff = Date.now() - 2 * 3600 * 1000;
    for (const ctx of activeChannels) {
      const last = ctx.session ? ctx.session.lastSeenAt : ctx.createdAt;
      if (ctx.closed || last < cutoff) {
        ctx.session = null;
        ctx.closed = true;
        try {
          ctx.port.close();
        } catch {
          // ignore
        }
        activeChannels.delete(ctx);
      }
    }
  }, 650);

  async function generateEphemeralServerEnclaveKeys() {
    const [ecdhPair, ecdsaPair] = await Promise.all([
      subtleGenerateKey({ name: 'ECDH', namedCurve: 'P-256' }, false, ['deriveBits']),
      subtleGenerateKey({ name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign', 'verify']),
    ]);
    const [ecdhRawBuf, ecdsaSpkiBuf] = await Promise.all([
      subtleExportKey('raw', ecdhPair.publicKey),
      subtleExportKey('spki', ecdsaPair.publicKey),
    ]);
    return {
      ecdhPrivateKey: ecdhPair.privateKey,
      ecdsaPrivateKey: ecdsaPair.privateKey,
      ecdhPubHex: bytesToHex(ecdhRawBuf),
      ecdsaPubSpkiB64: bytesToBase64(ecdsaSpkiBuf),
    };
  }

  async function derivePortAesKey(peerPubHex) {
    const swPair = await subtleGenerateKey({ name: 'ECDH', namedCurve: 'P-256' }, false, [
      'deriveBits',
    ]);
    const peerPub = await subtleImportKey(
      'raw',
      hexToBytes(peerPubHex),
      { name: 'ECDH', namedCurve: 'P-256' },
      false,
      []
    );
    const [sharedBits, swPubRaw] = await Promise.all([
      subtleDeriveBits({ name: 'ECDH', public: peerPub }, swPair.privateKey, 256),
      subtleExportKey('raw', swPair.publicKey),
    ]);
    const keyMat = await subtleDigest(
      'SHA-256',
      new TextEncoder().encode(`lx-port-gcm-v1:${bytesToHex(sharedBits)}`)
    );
    const portAesKey = await subtleImportKey('raw', keyMat, { name: 'AES-GCM' }, false, [
      'encrypt',
      'decrypt',
    ]);
    return {
      portAesKey,
      swPubHex: bytesToHex(swPubRaw),
    };
  }

  async function encryptPortJson(portAesKey, obj) {
    const iv = new Uint8Array(12);
    getRandomValues(iv);
    const plain = new TextEncoder().encode(JSON.stringify(obj));
    const ct = await subtleEncrypt({ name: 'AES-GCM', iv, tagLength: 128 }, portAesKey, plain);
    return { iv, ct };
  }

  async function encryptPortBinary(portAesKey, rawBuf) {
    const iv = new Uint8Array(12);
    getRandomValues(iv);
    const ct = await subtleEncrypt({ name: 'AES-GCM', iv, tagLength: 128 }, portAesKey, rawBuf);
    return { iv, ct };
  }

  async function decryptPortJson(portAesKey, iv, ct) {
    const plainBuf = await subtleDecrypt(
      { name: 'AES-GCM', iv: iv instanceof Uint8Array ? iv : new Uint8Array(iv), tagLength: 128 },
      portAesKey,
      ct
    );
    return JSON.parse(new TextDecoder().decode(plainBuf));
  }

  async function unsealSwEnvelope(envelope, ecdhPrivateKey) {
    if (typeof envelope !== 'string' || !envelope.startsWith('LXSW1.')) {
      throw new Error('Invalid enclave envelope');
    }
    const parts = envelope.split('.');
    if (parts.length !== 4) {
      throw new Error('Malformed enclave envelope');
    }
    const [, serverPubHex, ivHex, combinedHex] = parts;
    const serverPubKey = await subtleImportKey(
      'raw',
      hexToBytes(serverPubHex),
      { name: 'ECDH', namedCurve: 'P-256' },
      false,
      []
    );
    const sharedBits = await subtleDeriveBits(
      { name: 'ECDH', public: serverPubKey },
      ecdhPrivateKey,
      256
    );
    const aesKeyMaterial = await subtleDigest(
      'SHA-256',
      new TextEncoder().encode(`lx-sw-enclave-v1:${bytesToHex(sharedBits)}`)
    );
    const aesKey = await subtleImportKey('raw', aesKeyMaterial, { name: 'AES-GCM' }, false, [
      'decrypt',
    ]);
    const plainBuf = await subtleDecrypt(
      { name: 'AES-GCM', iv: hexToBytes(ivHex), tagLength: 128 },
      aesKey,
      hexToBytes(combinedHex)
    );
    return JSON.parse(new TextDecoder().decode(plainBuf));
  }

  async function packLxr1Frame(
    op,
    handleHash,
    rangeStr,
    seqNum,
    activeSecret,
    clockOffsetMs,
    ecdsaPrivateKey
  ) {
    const ts = String(Date.now() + (clockOffsetMs || 0));
    const nonce = randomHex(12);
    const cleanRange = String(rangeStr || '').trim();
    const q = Number(seqNum) || 1;
    const enc = new TextEncoder();

    const hmacKey = await subtleImportKey(
      'raw',
      enc.encode(activeSecret),
      { name: 'HMAC', hash: 'SHA-256' },
      false,
      ['sign']
    );

    const hmacCanonical = `lxp1-hmac:${op}:${handleHash}:${cleanRange}:${ts}:${nonce}:${q}`;
    const swCanonical = `lxp1-sw:${op}:${handleHash}:${cleanRange}:${ts}:${nonce}:${q}`;

    const [hmacSig, ecdsaSig] = await Promise.all([
      subtleSign('HMAC', hmacKey, enc.encode(hmacCanonical)),
      subtleSign({ name: 'ECDSA', hash: 'SHA-256' }, ecdsaPrivateKey, enc.encode(swCanonical)),
    ]);

    const jsonBytes = enc.encode(
      JSON.stringify({
        op,
        h: handleHash,
        r: cleanRange,
        ts,
        n: nonce,
        q,
        p: bytesToHex(hmacSig),
        s: bytesToBase64(ecdsaSig),
      })
    );

    const maskKey = new Uint8Array(12);
    getRandomValues(maskKey);

    const frame = new Uint8Array(16 + jsonBytes.byteLength);
    frame[0] = 0x4c;
    frame[1] = 0x58;
    frame[2] = 0x52;
    frame[3] = 0x31;
    frame.set(maskKey, 4);
    for (let i = 0; i < jsonBytes.byteLength; i++) {
      frame[16 + i] = jsonBytes[i] ^ maskKey[i % 12];
    }

    return { nonce, frame };
  }

  async function unpackLxp1Frame(rawBuf, activeSecret, handleHash, nonce) {
    if (!rawBuf || rawBuf.byteLength < 24) {
      throw new Error('Malformed LXP1 binary frame');
    }
    const hdr = new Uint8Array(rawBuf, 0, 4);
    if (hdr[0] !== 0x4c || hdr[1] !== 0x58 || hdr[2] !== 0x50 || hdr[3] !== 0x31) {
      throw new Error('Invalid LXP1 frame header');
    }
    const iv = new Uint8Array(rawBuf.slice(4, 20));
    const ciphertext = new Uint8Array(rawBuf, 20);

    const keyMaterial = await subtleDigest(
      'SHA-256',
      new TextEncoder().encode(`lxp1-key:${activeSecret}:${handleHash}:${nonce}`)
    );
    const aesKey = await subtleImportKey('raw', keyMaterial, { name: 'AES-CTR' }, false, [
      'decrypt',
    ]);
    const plainAll = await subtleDecrypt(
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
    const meta = JSON.parse(new TextDecoder().decode(new Uint8Array(plainAll, 4, metaLen)));
    const bodyBuf = plainAll.slice(4 + metaLen);
    return { meta, bodyBuf };
  }

  async function sendTelemetryFrame(
    baseOrigin,
    op,
    handleHash,
    rangeStr,
    seqNum,
    activeSecret,
    clockOffsetMs,
    ecdsaPrivateKey
  ) {
    const swHit = detectSwInspectorOrTamper();
    if (swHit) {
      burnAllEnclaveSessions(swHit);
      return { ok: false, status: 403, serverTimeMs: 0 };
    }

    const telemetryUrl = `${baseOrigin}/api/courses/telemetry`;
    const { nonce, frame } = await packLxr1Frame(
      op,
      handleHash,
      rangeStr,
      seqNum,
      activeSecret,
      clockOffsetMs,
      ecdsaPrivateKey
    );

    const resp = await boundFetch(telemetryUrl, {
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
    const { meta, bodyBuf } = await unpackLxp1Frame(rawBuf, activeSecret, handleHash, nonce);
    return {
      ok: true,
      status: 200,
      meta,
      bodyBuf,
    };
  }

  function registerMemoryHlsNode(session, rawRef) {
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
      return `lxe://${existing}`;
    }

    const nodeId = `n_${randomHex(12)}`;
    session.nodes.set(nodeId, { hash, kind });
    session.hashToNode.set(key, nodeId);
    return `lxe://${nodeId}`;
  }

  function rewriteManifestToMemoryNodes(manifestText, session) {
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
            const memUri = registerMemoryHlsNode(session, origUri);
            updated = updated.replace(`URI="${origUri}"`, `URI="${memUri}"`);
          }
          out.push(updated);
        } else {
          out.push(rawLine);
        }
        continue;
      }
      out.push(registerMemoryHlsNode(session, trimmed));
    }
    return out.join('\n');
  }

  async function handlePortCommand(channelCtx, msg) {
    const swHit = detectSwInspectorOrTamper();
    if (swHit) {
      burnAllEnclaveSessions(swHit);
      return;
    }

    const reqId = msg && typeof msg.id === 'number' ? msg.id : 0;
    const op = msg && typeof msg.op === 'string' ? msg.op : '';

    const replyJson = async (payloadObj) => {
      if (channelCtx.closed) return;
      const { iv, ct } = await encryptPortJson(channelCtx.portAesKey, {
        id: reqId,
        ...payloadObj,
      });
      channelCtx.port.postMessage({ t: 'J', iv, ct }, [ct]);
    };

    const replyBinary = async (headerMeta, rawArrayBuffer) => {
      if (channelCtx.closed) return;
      const { iv: metaIv, ct: metaCt } = await encryptPortJson(channelCtx.portAesKey, {
        id: reqId,
        ...headerMeta,
      });
      const { iv: binIv, ct: binCt } = await encryptPortBinary(
        channelCtx.portAesKey,
        rawArrayBuffer
      );
      channelCtx.port.postMessage(
        { t: 'B', metaIv, metaCt, binIv, binCt },
        [metaCt, binCt]
      );
    };

    if (op === 'REVOKE') {
      channelCtx.session = null;
      channelCtx.closed = true;
      activeChannels.delete(channelCtx);
      try {
        channelCtx.port.close();
      } catch {
        // ignore
      }
      return;
    }

    if (op === 'PING') {
      const alive = Boolean(channelCtx.session && !channelCtx.closed);
      if (channelCtx.session) {
        channelCtx.session.lastSeenAt = Date.now();
      }
      await replyJson({ ok: alive, alive });
      return;
    }

    if (op === 'AUTH') {
      const lessonId = typeof msg.lessonId === 'string' ? msg.lessonId.trim() : '';
      const deviceId = typeof msg.deviceId === 'string' ? msg.deviceId.trim() : '';
      const dpopHeaders =
        msg.dpopHeaders && typeof msg.dpopHeaders === 'object' ? msg.dpopHeaders : {};
      const baseOrigin =
        typeof msg.apiOrigin === 'string' && msg.apiOrigin.startsWith('http')
          ? msg.apiOrigin.replace(/\/$/, '')
          : self.location.origin;

      if (!lessonId || !deviceId) {
        await replyJson({ ok: false, status: 400, error: 'Missing lesson or device identifier' });
        return;
      }

      try {
        let ramKeys = await generateEphemeralServerEnclaveKeys();

        const authUrl = `${baseOrigin}/api/video/lessons/${encodeURIComponent(lessonId)}/authorize`;
        const authResp = await boundFetch(authUrl, {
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
          let errMsg = 'Authorization failed';
          try {
            const errJson = JSON.parse(authText);
            if (errJson && errJson.error) errMsg = errJson.error;
          } catch {
            // ignore
          }
          await replyJson({ ok: false, status: authResp.status, error: errMsg });
          return;
        }

        const authData = JSON.parse(authText);
        const swEnvelope =
          authData && authData.playback && typeof authData.playback.swEnvelope === 'string'
            ? authData.playback.swEnvelope
            : '';

        if (authData && authData.playback) {
          delete authData.playback.swEnvelope;
          authData.playback.bsaHash = '';
          authData.playback.proofSeed = '';
        }

        if (!swEnvelope) {
          await replyJson({
            ok: false,
            status: 502,
            error: 'Missing enclave stream envelope from server',
          });
          return;
        }

        const unsealed = await unsealSwEnvelope(swEnvelope, ramKeys.ecdhPrivateKey);
        const ecdsaPrivateKey = ramKeys.ecdsaPrivateKey;
        ramKeys = null;

        const bsaHash = unsealed.bsaHash;
        let proofSeed = unsealed.proofSeed;
        let clockOffsetMs =
          (srvTimeHdr || Number(unsealed.serverTimeMs) || Date.now()) - Date.now();

        if (!bsaHash || !proofSeed) {
          await replyJson({
            ok: false,
            status: 403,
            error: 'Incomplete enclave session credentials',
          });
          return;
        }

        // Single-use `op: 'U'` with strict initial sequence `q = 1`
        let unlockRes = await sendTelemetryFrame(
          baseOrigin,
          'U',
          bsaHash,
          '',
          1,
          proofSeed,
          clockOffsetMs,
          ecdsaPrivateKey
        );

        if (!unlockRes.ok && unlockRes.serverTimeMs > 0) {
          clockOffsetMs = unlockRes.serverTimeMs - Date.now();
          unlockRes = await sendTelemetryFrame(
            baseOrigin,
            'U',
            bsaHash,
            '',
            1,
            proofSeed,
            clockOffsetMs,
            ecdsaPrivateKey
          );
        }

        if (!unlockRes.ok) {
          await replyJson({
            ok: false,
            status: unlockRes.status || 403,
            error: 'Unable to complete protected media enclave handshake',
          });
          return;
        }

        const unlockObj = JSON.parse(new TextDecoder().decode(unlockRes.bodyBuf));
        const rootHash = unlockObj.rootHash;
        const unlockSalt = unlockObj.unlockSalt;
        const resolvedStreamType = unlockObj.streamType || unsealed.streamType || 'HLS';
        const fileSize = Number(unlockObj.fileSize) || 0;
        const mimeType = unlockObj.mimeType || 'video/mp4';

        if (!rootHash || !unlockSalt) {
          await replyJson({ ok: false, status: 502, error: 'Invalid enclave unlock response' });
          return;
        }

        const sessionSecret = await sha256Hex(`lx-sess-v2:${proofSeed}:${unlockSalt}`);
        proofSeed = '';

        // Invalidate any older channel bound to the same tab client
        if (channelCtx.clientId) {
          const prevCtx = activeSessionsByClient.get(channelCtx.clientId);
          if (prevCtx && prevCtx !== channelCtx) {
            prevCtx.session = null;
          }
          activeSessionsByClient.set(channelCtx.clientId, channelCtx);
        }

        const now = Date.now();
        const nodes = new Map();
        const hashToNode = new Map();
        if (resolvedStreamType === 'HLS') {
          nodes.set('root', { hash: rootHash, kind: 'MANIFEST' });
          hashToNode.set(`MANIFEST:${rootHash}`, 'root');
        }

        channelCtx.session = {
          streamType: resolvedStreamType,
          rootHash,
          sessionSecret,
          ecdsaPrivateKey,
          clockOffsetMs,
          baseOrigin,
          fileSize,
          mimeType,
          nextSeq: 2,
          nodes,
          hashToNode,
          createdAt: now,
          lastSeenAt: now,
        };

        await replyJson({
          ok: true,
          status: 200,
          authData,
          streamMeta: {
            streamType: resolvedStreamType,
            fileSize,
            mimeType,
          },
        });
      } catch (err) {
        await replyJson({
          ok: false,
          status: 403,
          error: err && err.message ? err.message : 'Protected media enclave failed',
        });
      }
      return;
    }

    const session = channelCtx.session;
    if (!session) {
      await replyJson({ ok: false, status: 410, error: 'Expired enclave stream session' });
      return;
    }
    session.lastSeenAt = Date.now();

    if (op === 'HLS_NODE') {
      if (session.streamType !== 'HLS') {
        await replyJson({ ok: false, status: 403, error: 'Stream mode mismatch' });
        return;
      }
      const nodeId = typeof msg.nodeId === 'string' ? msg.nodeId.trim() : '';
      const node = session.nodes.get(nodeId);
      if (!node) {
        await replyJson({ ok: false, status: 403, error: 'Invalid memory media node' });
        return;
      }

      const seq = session.nextSeq++;
      if (node.kind === 'MANIFEST') {
        const res = await sendTelemetryFrame(
          session.baseOrigin,
          'M',
          node.hash,
          '',
          seq,
          session.sessionSecret,
          session.clockOffsetMs,
          session.ecdsaPrivateKey
        );
        if (!res.ok) {
          await replyJson({
            ok: false,
            status: res.status || 403,
            error: 'Manifest authorization denied',
          });
          return;
        }
        const plainM3u8 = new TextDecoder().decode(res.bodyBuf);
        const virtualM3u8 = rewriteManifestToMemoryNodes(plainM3u8, session);
        await replyJson({ ok: true, status: 200, text: virtualM3u8 });
        return;
      }

      let cappedRange = '';
      if (typeof msg.rangeStart === 'number' && msg.rangeStart >= 0) {
        const start = Math.max(0, Math.floor(msg.rangeStart));
        const reqEnd =
          typeof msg.rangeEnd === 'number' && msg.rangeEnd >= start
            ? Math.floor(msg.rangeEnd)
            : start + MAX_CHUNK_BYTES - 1;
        const end = Math.min(reqEnd, start + MAX_CHUNK_BYTES - 1);
        cappedRange = `bytes=${start}-${end}`;
      }

      const segRes = await sendTelemetryFrame(
        session.baseOrigin,
        'C',
        node.hash,
        cappedRange,
        seq,
        session.sessionSecret,
        session.clockOffsetMs,
        session.ecdsaPrivateKey
      );
      if (!segRes.ok) {
        await replyJson({
          ok: false,
          status: segRes.status || 403,
          error: 'Segment authorization denied',
        });
        return;
      }

      await replyBinary({ ok: true, status: 200 }, segRes.bodyBuf);
      return;
    }

    if (op === 'MP4_CHUNK') {
      if (session.streamType !== 'MP4') {
        await replyJson({ ok: false, status: 403, error: 'Stream mode mismatch' });
        return;
      }
      const start = Math.max(0, Math.floor(Number(msg.start) || 0));
      const reqEnd =
        typeof msg.end === 'number' && msg.end >= start
          ? Math.floor(msg.end)
          : start + MAX_CHUNK_BYTES - 1;
      const cappedEnd = Math.min(reqEnd, start + MAX_CHUNK_BYTES - 1);
      const cappedRange = `bytes=${start}-${cappedEnd}`;
      const seq = session.nextSeq++;

      const chunkRes = await sendTelemetryFrame(
        session.baseOrigin,
        'C',
        session.rootHash,
        cappedRange,
        seq,
        session.sessionSecret,
        session.clockOffsetMs,
        session.ecdsaPrivateKey
      );

      if (!chunkRes.ok) {
        await replyJson({
          ok: false,
          status: chunkRes.status || 403,
          error: 'Stream chunk authorization denied',
        });
        return;
      }

      const rangeMeta = (chunkRes.meta && chunkRes.meta.r) || '';
      const mimeMeta = (chunkRes.meta && chunkRes.meta.m) || session.mimeType || 'video/mp4';
      let actualStart = start;
      let totalSize = session.fileSize || 0;
      if (rangeMeta) {
        const rm = /bytes\s+(\d+)-(\d+)\/(\d+)/i.exec(rangeMeta);
        if (rm) {
          actualStart = parseInt(rm[1], 10);
          totalSize = parseInt(rm[3], 10);
          if (totalSize > 0) session.fileSize = totalSize;
        }
      }

      await replyBinary(
        {
          ok: true,
          status: 200,
          start: actualStart,
          totalSize,
          mime: mimeMeta,
        },
        chunkRes.bodyBuf
      );
      return;
    }

    await replyJson({ ok: false, status: 400, error: 'Unknown enclave operation' });
  }

  self.addEventListener('message', async (event) => {
    const data = event.data;
    if (!data || typeof data !== 'object') return;

    if (data.type === 'LX_REVOKE_STREAM') {
      burnAllEnclaveSessions('Client requested stream revocation');
      return;
    }

    if (data.t === 'LX_PORT_INIT') {
      const swHit = detectSwInspectorOrTamper();
      if (swHit) {
        burnAllEnclaveSessions(swHit);
        return;
      }
      const port = event.ports && event.ports[0];
      const peerPubHex = typeof data.pubHex === 'string' ? data.pubHex.trim() : '';
      const src = event.source;
      if (!port || !/^04[0-9a-fA-F]{128}$/.test(peerPubHex) || !src) {
        return;
      }
      if (src.url && !src.url.startsWith(self.location.origin)) {
        burnAllEnclaveSessions('Cross-origin port binding rejected');
        return;
      }

      try {
        const { portAesKey, swPubHex } = await derivePortAesKey(peerPubHex);
        const channelCtx = {
          port,
          clientId: src.id || '',
          portAesKey,
          session: null,
          closed: false,
          createdAt: Date.now(),
        };
        activeChannels.add(channelCtx);

        port.onmessage = async (pEvt) => {
          if (channelCtx.closed) return;
          const pData = pEvt.data;
          if (!pData || !pData.iv || !pData.ct) return;
          try {
            const decrypted = await decryptPortJson(channelCtx.portAesKey, pData.iv, pData.ct);
            await handlePortCommand(channelCtx, decrypted);
          } catch {
            burnAllEnclaveSessions('Encrypted enclave port frame authentication failed');
          }
        };

        port.start();
        port.postMessage({ t: 'LX_PORT_READY', pubHex: swPubHex });
      } catch {
        try {
          port.close();
        } catch {
          // ignore
        }
      }
    }
  });

  // Strict Network Firewall:
  // Zero `/__lx_v__/` endpoints exist anymore. ANY request from a controlled page or ISOLATED-world
  // content script to `/__lx_v__/*`, `/api/courses/telemetry`, `/api/video/bsa/*`, or `/authorize`
  // immediately wipes all enclave RAM and permanently revokes the server BSA ticket!
  self.addEventListener('fetch', (event) => {
    const url = new URL(event.request.url);
    const pathname = url.pathname;

    if (
      pathname.startsWith('/__lx_v__/') ||
      pathname.startsWith('/api/courses/telemetry') ||
      (pathname.startsWith('/api/video/bsa/') && !pathname.endsWith('/revoke')) ||
      /^\/api\/video\/lessons\/[^/]+\/authorize$/i.test(pathname)
    ) {
      burnAllEnclaveSessions('Unauthorized in-tab stream scraping blocked by enclave firewall');
      event.respondWith(
        new Response('Protected media enclave access denied.', {
          status: 403,
          headers: {
            'Content-Type': 'text/plain; charset=utf-8',
            'Cache-Control': 'no-store, no-cache, private',
          },
        })
      );
    }
  });
})();
