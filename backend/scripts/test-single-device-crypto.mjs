import crypto from 'crypto';
import assert from 'assert';
import { createRequire } from 'module';

const require = createRequire(import.meta.url);
const { signAccessToken, verifyAccessToken, sha256Buffer } = require('../dist/lib/crypto.js');
const {
  issueDeviceBindingChallenge,
  verifyDeviceBindingProof,
  verifyRequestDpopProof,
  parseEcP256PublicKey,
} = require('../dist/lib/deviceGuard.js');

function makeEcDevice() {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ec', {
    namedCurve: 'prime256v1',
  });
  const spkiDer = publicKey.export({ type: 'spki', format: 'der' });
  const publicKeySpkiB64 = spkiDer.toString('base64');
  const deviceKeyHash = sha256Buffer(spkiDer);
  return { publicKey, privateKey, publicKeySpkiB64, deviceKeyHash };
}

function makeFakeReq(method, path, headers = {}) {
  const normalized = {};
  for (const [k, v] of Object.entries(headers)) normalized[k.toLowerCase()] = v;
  return { method, originalUrl: path, headers: normalized };
}

console.log('=== Learnix Cryptographic Single-Device Security Verification ===');

// 1. AES-256-GCM Encrypted Session Token Test
const deviceA = makeEcDevice();
const deviceB = makeEcDevice();

const encToken = signAccessToken({
  sub: 'user_1',
  email: 'student@learnix.io',
  role: 'STUDENT',
  sessionId: 'sess_A',
  deviceKeyHash: deviceA.deviceKeyHash,
  platform: 'WEB',
  sessionVersion: 2,
});

assert(encToken.startsWith('lx2.'), 'Token must use lx2 encrypted envelope');
assert(!encToken.includes('student@learnix.io'), 'Token must NOT expose plaintext claims');

const decoded = verifyAccessToken(encToken);
assert.strictEqual(decoded.sub, 'user_1');
assert.strictEqual(decoded.deviceKeyHash, deviceA.deviceKeyHash);
assert.strictEqual(decoded.platform, 'WEB');

// Tamper test: flip 1 char in ciphertext -> must fail auth tag
const parts = encToken.split('.');
const tampered = `${parts[0]}.${parts[1]}.${parts[2]}.${parts[3].slice(0, -1)}${parts[3].endsWith('A') ? 'B' : 'A'}`;
assert.throws(() => verifyAccessToken(tampered), 'Tampered encrypted token must be rejected');
console.log('[PASS] AES-256-GCM encrypted token & tamper rejection');

// 2. Challenge-Response Device Binding (WebCrypto IEEE-P1363 64-byte raw sig)
const ch1 = issueDeviceBindingChallenge();
const bindMsg1 = Buffer.from(`learnix-bind-v2:${ch1.challengeId}:${ch1.challenge}:WEB`, 'utf8');
const sigWeb = crypto.sign('sha256', bindMsg1, { key: deviceA.privateKey, dsaEncoding: 'ieee-p1363' });
assert.strictEqual(sigWeb.length, 64);

const bindRes1 = verifyDeviceBindingProof(makeFakeReq('POST', '/api/auth/login', {}), {
  challengeId: ch1.challengeId,
  publicKeySpkiB64: deviceA.publicKeySpkiB64,
  signatureB64: sigWeb.toString('base64'),
});
assert.strictEqual(bindRes1.ok, true, 'Valid WebCrypto ECDSA binding must pass');
assert.strictEqual(bindRes1.identity.deviceKeyHash, deviceA.deviceKeyHash);

// Replay same challenge -> must fail
const replayRes = verifyDeviceBindingProof(makeFakeReq('POST', '/api/auth/login', {}), {
  challengeId: ch1.challengeId,
  publicKeySpkiB64: deviceA.publicKeySpkiB64,
  signatureB64: sigWeb.toString('base64'),
});
assert.strictEqual(replayRes.ok, false, 'Replayed challenge must be rejected');
console.log('[PASS] Single-use ECDSA P-256 challenge binding & replay block');

// 3. Android APK Binding (ASN.1 DER sig) + Platform Spoof Rejection
const ch2 = issueDeviceBindingChallenge();
const bindMsgApk = Buffer.from(`learnix-bind-v2:${ch2.challengeId}:${ch2.challenge}:APK`, 'utf8');
const sigApk = crypto.sign('sha256', bindMsgApk, { key: deviceB.privateKey, dsaEncoding: 'der' });

// Try submitting APK-signed proof without android-native header (WEB context) -> must fail!
const spoofPlatform = verifyDeviceBindingProof(makeFakeReq('POST', '/api/auth/login', {}), {
  challengeId: ch2.challengeId,
  publicKeySpkiB64: deviceB.publicKeySpkiB64,
  signatureB64: sigApk.toString('base64'),
});
assert.strictEqual(spoofPlatform.ok, false, 'Platform spoof must fail signature check');

// Now issue fresh challenge and verify with android-native header -> must pass
const ch3 = issueDeviceBindingChallenge();
const bindMsgApk3 = Buffer.from(`learnix-bind-v2:${ch3.challengeId}:${ch3.challenge}:APK`, 'utf8');
const sigApk3 = crypto.sign('sha256', bindMsgApk3, { key: deviceB.privateKey, dsaEncoding: 'der' });
const apkRes = verifyDeviceBindingProof(
  makeFakeReq('POST', '/api/auth/login', { 'x-learnix-client': 'android-native' }),
  {
    challengeId: ch3.challengeId,
    publicKeySpkiB64: deviceB.publicKeySpkiB64,
    signatureB64: sigApk3.toString('base64'),
  }
);
assert.strictEqual(apkRes.ok, true);
assert.strictEqual(apkRes.identity.platform, 'APK');
console.log('[PASS] Android APK DER signature & platform spoof rejection');

// 4. Per-Request DPoP Proof + Stolen Cookie Attack + Nonce Replay + Clock Skew
const { keyObj: pubKeyA } = parseEcP256PublicKey(deviceA.publicKeySpkiB64);
const ts = String(Date.now());
const nonce = crypto.randomBytes(16).toString('hex');
const dpopMsg = Buffer.from(`lx-dpop-v2:GET:/api/auth/me:${ts}:${nonce}:${deviceA.deviceKeyHash}`, 'utf8');
const dpopSigA = crypto.sign('sha256', dpopMsg, { key: deviceA.privateKey, dsaEncoding: 'ieee-p1363' }).toString('base64');

const validDpop = verifyRequestDpopProof(
  makeFakeReq('GET', '/api/auth/me', {
    'x-learnix-ts': ts,
    'x-learnix-nonce': nonce,
    'x-learnix-dpop': dpopSigA,
  }),
  'sess_A',
  deviceA.deviceKeyHash,
  pubKeyA
);
assert.strictEqual(validDpop.ok, true, 'Valid DPoP proof must pass');

// Replay same DPoP nonce -> must fail
const replayDpop = verifyRequestDpopProof(
  makeFakeReq('GET', '/api/auth/me', {
    'x-learnix-ts': ts,
    'x-learnix-nonce': nonce,
    'x-learnix-dpop': dpopSigA,
  }),
  'sess_A',
  deviceA.deviceKeyHash,
  pubKeyA
);
assert.strictEqual(replayDpop.ok, false, 'Replayed DPoP nonce must be rejected');

// Stolen cookie on Device B (signed with Device B's key instead of Device A's) -> must fail
const nonce2 = crypto.randomBytes(16).toString('hex');
const dpopMsg2 = Buffer.from(`lx-dpop-v2:GET:/api/auth/me:${ts}:${nonce2}:${deviceA.deviceKeyHash}`, 'utf8');
const stolenSigB = crypto.sign('sha256', dpopMsg2, { key: deviceB.privateKey, dsaEncoding: 'ieee-p1363' }).toString('base64');
const stolenCheck = verifyRequestDpopProof(
  makeFakeReq('GET', '/api/auth/me', {
    'x-learnix-ts': ts,
    'x-learnix-nonce': nonce2,
    'x-learnix-dpop': stolenSigB,
  }),
  'sess_A',
  deviceA.deviceKeyHash,
  pubKeyA
);
assert.strictEqual(stolenCheck.ok, false, 'Stolen cookie used on Device B must be rejected');

// Expired timestamp (>60s) -> must fail
const oldTs = String(Date.now() - 120_000);
const nonce3 = crypto.randomBytes(16).toString('hex');
const oldMsg = Buffer.from(`lx-dpop-v2:GET:/api/auth/me:${oldTs}:${nonce3}:${deviceA.deviceKeyHash}`, 'utf8');
const oldSig = crypto.sign('sha256', oldMsg, { key: deviceA.privateKey, dsaEncoding: 'ieee-p1363' }).toString('base64');
const expiredCheck = verifyRequestDpopProof(
  makeFakeReq('GET', '/api/auth/me', {
    'x-learnix-ts': oldTs,
    'x-learnix-nonce': nonce3,
    'x-learnix-dpop': oldSig,
  }),
  'sess_A',
  deviceA.deviceKeyHash,
  pubKeyA
);
assert.strictEqual(expiredCheck.ok, false, 'Expired DPoP timestamp must be rejected');
console.log('[PASS] DPoP verification, stolen-token block, replay block, and clock-skew check');

// 5. Performance Benchmark (500 full AES-256-GCM decrypt + ECDSA P-256 DPoP verifications)
const iters = 500;
const preSigned = [];
const nowBench = String(Date.now());
for (let i = 0; i < iters; i++) {
  const n = crypto.randomBytes(16).toString('hex');
  const m = Buffer.from(`lx-dpop-v2:GET:/api/courses/home:${nowBench}:${n}:${deviceA.deviceKeyHash}`, 'utf8');
  const s = crypto.sign('sha256', m, { key: deviceA.privateKey, dsaEncoding: 'ieee-p1363' }).toString('base64');
  preSigned.push({ n, s });
}

const t0 = performance.now();
for (let i = 0; i < iters; i++) {
  const p = verifyAccessToken(encToken);
  const r = verifyRequestDpopProof(
    makeFakeReq('GET', '/api/courses/home', {
      'x-learnix-ts': nowBench,
      'x-learnix-nonce': preSigned[i].n,
      'x-learnix-dpop': preSigned[i].s,
    }),
    p.sessionId,
    p.deviceKeyHash,
    pubKeyA
  );
  if (!r.ok) throw new Error('Benchmark verify failed');
}
const elapsedMs = performance.now() - t0;
console.log(
  `[PERF] ${iters} full E2E AES-256-GCM + ECDSA-P256 DPoP verifications in ${elapsedMs.toFixed(1)}ms (${(elapsedMs / iters).toFixed(3)} ms/req)`
);
console.log('ALL CRYPTOGRAPHIC SINGLE-DEVICE TESTS PASSED!');
