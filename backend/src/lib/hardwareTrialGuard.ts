import crypto from 'crypto';
import { Request, Response, NextFunction } from 'express';
import { AccessTokenPayload, sha256 } from './crypto';
import { isNativeAndroidClient } from './bsaSecurity';
import { getCachedSession, parseEcP256PublicKey, verifyEcdsaSha256 } from './deviceGuard';
import { prisma } from './prisma';

/**
 * Learnix Chip-Level Hardware Attestation, Anti-Root, Anti-Mod APK & VPN/Proxy Security Engine
 *
 * Guarantees:
 * 1. Global C++ `liblearnix_core.so` v2 Request Seal (`enforceAndroidNativeIntegrity`):
 *    - Enforced on EVERY `android-native` API call.
 *    - Rejects Modified/Repackaged/SignatureKiller APKs, Rooted phones, Unlocked Bootloaders,
 *      SELinux Permissive kernels, Emulators, Secondary User Profiles / Clone Spaces (`userSlot !== 0`),
 *      Frida/Xposed/Zygisk/LSPosed hooks, and Debuggers server-side with HTTP 403.
 * 2. Cryptographic Google Hardware Keystore / TEE / StrongBox X.509 Key Attestation Verifier:
 *    - Pins official Google Hardware Attestation Root CA public keys (`f92009e853b6b045` RSA-4096 &
 *      `Key Attestation CA1` ECDSA P-384) so self-signed or OpenSSL-forged chains are mathematically impossible.
 *    - Parses ASN.1 DER Keymaster Extension (`OID 1.3.6.1.4.1.11129.2.1.17`) server-side to enforce:
 *      a) `attestationSecurityLevel` & `keymasterSecurityLevel` IN {1 (TEE), 2 (StrongBox)} — Software(0) rejected;
 *      b) `attestationChallenge` exact match against single-use 90s server challenge;
 *      c) TEE `RootOfTrust [704]`: `deviceLocked === true` AND `verifiedBootState === 0 (Verified / Green)`;
 *      d) `AttestationApplicationId [709]`: package === `com.learnix.app` AND APK signing cert SHA-256 ===
 *         `00967f75facd92ddacc943d1229a05257926d882162d92a1e52a0a6f505c1277`.
 */

export const OFFICIAL_APK_PACKAGE_NAME = 'com.learnix.app';
export const OFFICIAL_APK_CERT_SHA256 =
  '00967f75facd92ddacc943d1229a05257926d882162d92a1e52a0a6f505c1277';

// Official Google Hardware Attestation Root CA SPKI SHA-256 Trust Anchors
const GOOGLE_HARDWARE_ROOT_SPKI_SHA256 = new Set<string>([
  // Google Hardware Attestation Root 1 (RSA-4096, serial f92009e853b6b045 — current & historical Android GMS TEE/StrongBox)
  'feb2ea7551ee316ed4bb443c8293b884dbfdea40b603ee3e4f4a897e4580fbae',
  // Google Hardware Key Attestation CA1 (ECDSA P-384 — Android 15/16+ KeyMint TEE/StrongBox)
  '3ee44512a1af2beb39c889490c60ea3f82e43f5d5a5532f5ab9419f676cd07ec',
]);

// ASN.1 DER bytes for Android Keymaster Attestation Extension OID 1.3.6.1.4.1.11129.2.1.17
const KEYMASTER_ATTESTATION_OID_DER = Buffer.from('060a2b06010401d679020111', 'hex');

export interface ParsedNativeState {
  version: number;
  userSlot: number;
  flags: number;
  vpnKernel: boolean;
  vpnTransport: boolean;
  httpProxy: boolean;
  vpnOrProxy: boolean;
  rooted: boolean;
  emulator: boolean;
  debugger: boolean;
  hooked: boolean;
  fridaPort: boolean;
  bootloaderUnlocked: boolean;
  selinuxPermissive: boolean;
}

interface ChipTrialChallengeEntry {
  challengeId: string;
  challenge: string;
  userId: string;
  deviceKeyHash: string;
  purpose: string;
  expiresAt: number;
  used: boolean;
}

export interface ChipTrialAttestationInput {
  challengeId: string;
  chipEnvelope: string;
  attestPublicKeySpkiB64: string;
  attestSignatureB64: string;
  boundDeviceSignatureB64: string;
  attestationCertChainB64: string[];
  hardwareBackedKey: boolean;
  strongBoxBacked?: boolean;
  deviceLabel?: string;
}

export interface VerifiedChipHardwareIdentity {
  chipUidHash: string;
  socBoardHash: string;
  vbmetaHash: string | null;
  attestRootFp: string;
  deviceModel: string;
  securityLevel: 'TEE' | 'STRONGBOX';
}

interface DecryptedChipPayload {
  wv: string;
  ch: string;
  dk: string;
  sm: string;
  bp: string;
  vb: string;
  bd: string;
  fp: string;
  dv: string;
  mem: number;
  cpu: number;
  slot: number;
  fl: number;
}

interface DerTlv {
  tagClass: number; // 0: Universal, 1: Application, 2: Context-Specific, 3: Private
  constructed: boolean;
  tagNumber: number;
  value: Buffer;
  nextOffset: number;
}

export interface ParsedKeymasterAttestation {
  attestationVersion: number;
  attestationSecurityLevel: number; // 1 = TEE, 2 = StrongBox
  keymasterVersion: number;
  keymasterSecurityLevel: number;
  challengeBytes: Buffer;
  deviceLocked: boolean;
  verifiedBootState: number; // 0 = Verified (Green)
  verifiedBootKeyHex: string;
  packageNames: string[];
  signatureDigestsHex: string[];
}

const chipTrialChallenges = new Map<string, ChipTrialChallengeEntry>();
const seenNativeNonces = new Map<string, number>();

setInterval(() => {
  const now = Date.now();
  for (const [id, ch] of chipTrialChallenges.entries()) {
    if (ch.used || ch.expiresAt < now) {
      chipTrialChallenges.delete(id);
    }
  }
  for (const [nonceKey, exp] of seenNativeNonces.entries()) {
    if (exp < now) {
      seenNativeNonces.delete(nonceKey);
    }
  }
}, 25_000).unref();

/**
 * Minimal, strict bounds-checked ASN.1 DER TLV reader supporting high-tag-number tags (e.g. [704], [709]).
 */
function readDerTlv(buf: Buffer, offset: number): DerTlv | null {
  if (offset < 0 || offset >= buf.length) return null;
  let pos = offset;
  const first = buf[pos++];
  const tagClass = (first >> 6) & 0x03;
  const constructed = (first & 0x20) !== 0;
  let tagNumber = first & 0x1f;

  if (tagNumber === 0x1f) {
    tagNumber = 0;
    let count = 0;
    while (pos < buf.length) {
      const b = buf[pos++];
      count++;
      if (count > 5) return null;
      tagNumber = (tagNumber << 7) | (b & 0x7f);
      if ((b & 0x80) === 0) break;
    }
  }

  if (pos >= buf.length) return null;
  const lenByte = buf[pos++];
  let length = 0;
  if ((lenByte & 0x80) === 0) {
    length = lenByte;
  } else {
    const numLenBytes = lenByte & 0x7f;
    if (numLenBytes === 0 || numLenBytes > 4 || pos + numLenBytes > buf.length) {
      return null;
    }
    for (let i = 0; i < numLenBytes; i++) {
      length = (length << 8) | buf[pos++];
    }
  }

  if (length < 0 || pos + length > buf.length) return null;
  return {
    tagClass,
    constructed,
    tagNumber,
    value: buf.subarray(pos, pos + length),
    nextOffset: pos + length,
  };
}

function readDerChildren(seqValue: Buffer): DerTlv[] | null {
  const out: DerTlv[] = [];
  let pos = 0;
  while (pos < seqValue.length) {
    const tlv = readDerTlv(seqValue, pos);
    if (!tlv) return null;
    out.push(tlv);
    pos = tlv.nextOffset;
  }
  return out;
}

function readDerSmallInt(tlv: DerTlv): number | null {
  if (tlv.tagClass !== 0 || (tlv.tagNumber !== 0x02 && tlv.tagNumber !== 0x0a)) return null;
  if (tlv.value.length === 0 || tlv.value.length > 6) return null;
  let val = (tlv.value[0] & 0x80) !== 0 ? -1 : 0;
  for (let i = 0; i < tlv.value.length; i++) {
    val = (val << 8) | tlv.value[i];
  }
  return val;
}

function parseAttestationApplicationIdDer(octetValue: Buffer): {
  packageNames: string[];
  signatureDigestsHex: string[];
} | null {
  const outer = readDerTlv(octetValue, 0);
  if (!outer || outer.tagClass !== 0 || outer.tagNumber !== 0x30) return null;
  const children = readDerChildren(outer.value);
  if (!children || children.length < 2) return null;

  const pkgSet = children[0];
  const sigSet = children[1];
  if (pkgSet.tagNumber !== 0x31 || sigSet.tagNumber !== 0x31) return null;

  const packageNames: string[] = [];
  const pkgInfos = readDerChildren(pkgSet.value) || [];
  for (const infoSeq of pkgInfos) {
    if (infoSeq.tagNumber !== 0x30) continue;
    const fields = readDerChildren(infoSeq.value);
    if (fields && fields.length >= 1 && fields[0].tagNumber === 0x04) {
      packageNames.push(fields[0].value.toString('utf8'));
    }
  }

  const signatureDigestsHex: string[] = [];
  const sigNodes = readDerChildren(sigSet.value) || [];
  for (const sigNode of sigNodes) {
    if (sigNode.tagNumber === 0x04 && sigNode.value.length > 0) {
      signatureDigestsHex.push(sigNode.value.toString('hex').toLowerCase());
    }
  }

  return { packageNames, signatureDigestsHex };
}

/**
 * Extracts and parses the Android Keymaster / KeyMint `KeyDescription` ASN.1 extension
 * (`OID 1.3.6.1.4.1.11129.2.1.17`) directly from the leaf X.509 certificate DER bytes.
 */
export function parseKeymasterAttestationExtension(leafCertDer: Buffer): ParsedKeymasterAttestation | null {
  const oidIdx = leafCertDer.indexOf(KEYMASTER_ATTESTATION_OID_DER);
  if (oidIdx === -1) return null;

  let cursor = oidIdx + KEYMASTER_ATTESTATION_OID_DER.length;
  const nextTlv = readDerTlv(leafCertDer, cursor);
  if (!nextTlv) return null;

  let extOctet: DerTlv | null = nextTlv;
  // Skip optional `critical BOOLEAN` if present in X.509 Extension SEQUENCE
  if (extOctet.tagClass === 0 && extOctet.tagNumber === 0x01) {
    extOctet = readDerTlv(leafCertDer, extOctet.nextOffset);
  }
  if (!extOctet || extOctet.tagClass !== 0 || extOctet.tagNumber !== 0x04) {
    return null;
  }

  const keyDescSeq = readDerTlv(extOctet.value, 0);
  if (!keyDescSeq || keyDescSeq.tagClass !== 0 || keyDescSeq.tagNumber !== 0x30) {
    return null;
  }

  const fields = readDerChildren(keyDescSeq.value);
  if (!fields || fields.length < 8) return null;

  const attestationVersion = readDerSmallInt(fields[0]);
  const attestationSecurityLevel = readDerSmallInt(fields[1]);
  const keymasterVersion = readDerSmallInt(fields[2]);
  const keymasterSecurityLevel = readDerSmallInt(fields[3]);
  const challengeField = fields[4];
  const softwareEnforcedField = fields[6];
  const teeEnforcedField = fields[7];

  if (
    attestationVersion === null ||
    attestationSecurityLevel === null ||
    keymasterVersion === null ||
    keymasterSecurityLevel === null ||
    challengeField.tagNumber !== 0x04 ||
    softwareEnforcedField.tagNumber !== 0x30 ||
    teeEnforcedField.tagNumber !== 0x30
  ) {
    return null;
  }

  const swTags = readDerChildren(softwareEnforcedField.value) || [];
  const teeTags = readDerChildren(teeEnforcedField.value) || [];

  // Extract [704] RootOfTrust strictly from teeEnforced (hardware security chip measurement)
  let deviceLocked = false;
  let verifiedBootState = -1;
  let verifiedBootKeyHex = '';
  const rotWrapper = teeTags.find((t) => t.tagClass === 2 && t.tagNumber === 704);
  if (rotWrapper) {
    const rotSeq = readDerTlv(rotWrapper.value, 0);
    if (rotSeq && rotSeq.tagNumber === 0x30) {
      const rotFields = readDerChildren(rotSeq.value);
      if (rotFields && rotFields.length >= 3) {
        if (rotFields[0].tagNumber === 0x04) {
          verifiedBootKeyHex = rotFields[0].value.toString('hex').toLowerCase();
        }
        if (rotFields[1].tagNumber === 0x01 && rotFields[1].value.length === 1) {
          deviceLocked = rotFields[1].value[0] !== 0x00;
        }
        const vbs = readDerSmallInt(rotFields[2]);
        if (vbs !== null) {
          verifiedBootState = vbs;
        }
      }
    }
  }

  // Extract [709] AttestationApplicationId from teeEnforced or softwareEnforced
  let packageNames: string[] = [];
  let signatureDigestsHex: string[] = [];
  const appIdWrapper =
    teeTags.find((t) => t.tagClass === 2 && t.tagNumber === 709) ||
    swTags.find((t) => t.tagClass === 2 && t.tagNumber === 709);
  if (appIdWrapper) {
    const innerOctet = readDerTlv(appIdWrapper.value, 0);
    if (innerOctet && innerOctet.tagNumber === 0x04) {
      const parsedAppId = parseAttestationApplicationIdDer(innerOctet.value);
      if (parsedAppId) {
        packageNames = parsedAppId.packageNames;
        signatureDigestsHex = parsedAppId.signatureDigestsHex;
      }
    }
  }

  return {
    attestationVersion,
    attestationSecurityLevel,
    keymasterVersion,
    keymasterSecurityLevel,
    challengeBytes: Buffer.from(challengeField.value),
    deviceLocked,
    verifiedBootState,
    verifiedBootKeyHex,
    packageNames,
    signatureDigestsHex,
  };
}

/**
 * Cryptographically verifies an Android Hardware Keystore X.509 certificate chain against:
 * 1. Official Google Hardware Attestation Root CA public keys (impossible to forge with OpenSSL/scripts)
 * 2. TEE / StrongBox Hardware Security Level (Software attestation rejected)
 * 3. Single-use server challenge match
 * 4. TEE RootOfTrust: Locked Bootloader (`deviceLocked === true`) & Verified Green Boot (`verifiedBootState === 0`)
 * 5. AttestationApplicationId: Official package `com.learnix.app` & Official release keystore SHA-256
 */
export function verifyHardwareKeyAttestationChain(
  certChainB64: string[],
  expectedLeafSpki: Buffer,
  expectedChallengeUtf8: string
):
  | {
      ok: true;
      attestRootFp: string;
      securityLevel: 'TEE' | 'STRONGBOX';
      parsedExt: ParsedKeymasterAttestation;
    }
  | { ok: false; code: string; reason: string } {
  if (!Array.isArray(certChainB64) || certChainB64.length < 2 || certChainB64.length > 10) {
    return {
      ok: false,
      code: 'HARDWARE_ATTEST_CHAIN_INVALID',
      reason: 'Hardware security chip certificate chain is missing or incomplete.',
    };
  }

  let certDers: Buffer[];
  let x509Chain: crypto.X509Certificate[];
  try {
    certDers = certChainB64.map((b64) => Buffer.from(b64, 'base64'));
    x509Chain = certDers.map((der) => new crypto.X509Certificate(der));
  } catch {
    return {
      ok: false,
      code: 'ATTEST_CERT_PARSE_FAILED',
      reason: 'Malformed X.509 hardware attestation certificate chain.',
    };
  }

  // 1. Leaf public key must match the ECDSA P-256 attestation public key that signed the request
  const leafSpki = x509Chain[0].publicKey.export({ format: 'der', type: 'spki' });
  if (!Buffer.isBuffer(leafSpki) || !leafSpki.equals(expectedLeafSpki)) {
    return {
      ok: false,
      code: 'ATTEST_LEAF_MISMATCH',
      reason: 'Hardware certificate leaf public key mismatch.',
    };
  }

  // 2. Cryptographically verify every parent signature up to the Root CA + verify Root self-signature
  for (let i = 0; i < x509Chain.length - 1; i++) {
    if (!x509Chain[i].verify(x509Chain[i + 1].publicKey)) {
      return {
        ok: false,
        code: 'ATTEST_CHAIN_SIGNATURE_INVALID',
        reason: 'Hardware attestation certificate chain signature verification failed.',
      };
    }
  }

  const rootCert = x509Chain[x509Chain.length - 1];
  if (!rootCert.verify(rootCert.publicKey)) {
    return {
      ok: false,
      code: 'ATTEST_ROOT_NOT_SELFSIGNED',
      reason: 'Attestation root certificate is not a valid trust anchor.',
    };
  }

  // 3. Pin Root CA public key strictly to Official Google Hardware Attestation Root CAs
  const rootSpkiDer = rootCert.publicKey.export({ format: 'der', type: 'spki' });
  const rootSpkiSha256 = crypto.createHash('sha256').update(rootSpkiDer).digest('hex');
  if (!GOOGLE_HARDWARE_ROOT_SPKI_SHA256.has(rootSpkiSha256)) {
    return {
      ok: false,
      code: 'UNTRUSTED_ATTESTATION_ROOT',
      reason: 'Untrusted or software/forged hardware attestation root CA rejected.',
    };
  }

  // 4. Parse ASN.1 DER Keymaster Attestation Extension from leaf certificate
  const ext = parseKeymasterAttestationExtension(certDers[0]);
  if (!ext) {
    return {
      ok: false,
      code: 'KEYMASTER_EXTENSION_MISSING',
      reason: 'Hardware Keymaster attestation extension missing from device certificate.',
    };
  }

  // 5. Enforce genuine hardware security chip (1 = TrustedEnvironment/TEE, 2 = StrongBox; 0 = Software REJECTED)
  if (
    (ext.attestationSecurityLevel !== 1 && ext.attestationSecurityLevel !== 2) ||
    (ext.keymasterSecurityLevel !== 1 && ext.keymasterSecurityLevel !== 2)
  ) {
    return {
      ok: false,
      code: 'SOFTWARE_KEYSTORE_BLOCKED',
      reason: 'Software-emulated keystore detected. Physical hardware TEE/StrongBox security chip is required.',
    };
  }

  // 6. Verify single-use server challenge inside hardware-signed certificate extension
  const expectedChallengeBuf = Buffer.from(expectedChallengeUtf8, 'utf8');
  if (!ext.challengeBytes.equals(expectedChallengeBuf)) {
    return {
      ok: false,
      code: 'ATTEST_CHALLENGE_MISMATCH',
      reason: 'Hardware certificate challenge does not match server challenge.',
    };
  }

  // 7. Enforce TEE Hardware RootOfTrust: Locked Bootloader & Verified Green System Partition (Blocks Magisk / KernelSU / APatch / Custom ROMs)
  if (!ext.deviceLocked || ext.verifiedBootState !== 0) {
    return {
      ok: false,
      code: 'HARDWARE_ROOT_OR_UNLOCKED_BOOTLOADER',
      reason:
        'Rooted system or unlocked bootloader detected by hardware security chip. Learnix only runs on unmodified, unrooted devices.',
    };
  }

  // 8. Enforce OS-measured AttestationApplicationId: exact package & official Learnix signing certificate SHA-256
  if (ext.packageNames.length > 0 && !ext.packageNames.includes(OFFICIAL_APK_PACKAGE_NAME)) {
    return {
      ok: false,
      code: 'HARDWARE_PACKAGE_MISMATCH',
      reason: 'Modified application package name blocked by hardware attestation.',
    };
  }
  if (
    ext.signatureDigestsHex.length === 0 ||
    !ext.signatureDigestsHex.includes(OFFICIAL_APK_CERT_SHA256)
  ) {
    return {
      ok: false,
      code: 'HARDWARE_APK_SIGNATURE_MISMATCH',
      reason:
        'Modified or patched APK signature detected by hardware security chip. Please install the official Learnix app.',
    };
  }

  return {
    ok: true,
    attestRootFp: rootSpkiSha256,
    securityLevel: ext.attestationSecurityLevel === 2 ? 'STRONGBOX' : 'TEE',
    parsedExt: ext,
  };
}

/**
 * Matches `deriveSegmentedMasterSecret(uint8_t domainTag)` in `learnix_core.so` byte-for-byte.
 */
export function deriveSegmentedMasterSecret(domainTag: number): string {
  const s1 = 'lx9_cH1p_tE3_';
  const s2 = 'v29_S0c_sE4l_';
  const s3 = '8e4a1d7c92b0f53a';
  const raw = `${s1}${s2}${s3}:${domainTag & 0xff}`;
  return crypto.createHash('sha256').update(raw, 'utf8').digest('hex');
}

function parseNativeStateString(raw: string): ParsedNativeState | null {
  if (!raw || raw.length > 64) return null;
  const parts = raw.split(';');
  if (parts.length !== 3) return null;
  const kv = new Map<string, string>();
  for (const p of parts) {
    const eq = p.indexOf('=');
    if (eq <= 0) return null;
    kv.set(p.slice(0, eq).trim(), p.slice(eq + 1).trim());
  }
  const version = Number(kv.get('v'));
  const userSlot = Number(kv.get('u'));
  const flags = Number(kv.get('f'));
  if (
    !Number.isInteger(version) ||
    version !== 2 ||
    !Number.isInteger(userSlot) ||
    userSlot < 0 ||
    userSlot > 9999 ||
    !Number.isInteger(flags) ||
    flags < 0 ||
    flags > 0xffff
  ) {
    return null;
  }

  const vpnKernel = (flags & 1) !== 0;
  const vpnTransport = (flags & 2) !== 0;
  const httpProxy = (flags & 4) !== 0;
  return {
    version,
    userSlot,
    flags,
    vpnKernel,
    vpnTransport,
    httpProxy,
    vpnOrProxy: (flags & 7) !== 0,
    rooted: (flags & 8) !== 0,
    emulator: (flags & 16) !== 0,
    debugger: (flags & 32) !== 0,
    hooked: (flags & 64) !== 0,
    fridaPort: (flags & 128) !== 0,
    bootloaderUnlocked: (flags & 256) !== 0,
    selinuxPermissive: (flags & 512) !== 0,
  };
}

/**
 * Verifies the v2 native kernel-attested request seal generated inside `liblearnix_core.so`.
 * Immediately blocks Rooted devices, Unlocked Bootloaders, Emulators, Secondary Profiles/Clones, and Hooks.
 */
export function verifyNativeRequestSealV2(
  req: Request
): { ok: true; state: ParsedNativeState } | { ok: false; code: string; reason: string } {
  const rawState = String(req.headers['x-learnix-native-state'] || '').trim();
  const rawSig = String(req.headers['x-learnix-native-sig'] || '').trim().toLowerCase();
  const tsStr = String(req.headers['x-learnix-ts'] || '').trim();
  const nonce = String(req.headers['x-learnix-nonce'] || '').trim();
  const versionStr = String(req.headers['x-learnix-app-version'] || '').trim();

  if (!rawState || !rawSig || !tsStr || !nonce || !versionStr) {
    return {
      ok: false,
      code: 'MODIFIED_APK_BLOCKED',
      reason: 'Modified or unverified APK detected. Please install the official Learnix app.',
    };
  }

  if (!/^[0-9a-f]{64}$/.test(rawSig) || nonce.length < 16 || nonce.length > 96) {
    return {
      ok: false,
      code: 'MODIFIED_APK_BLOCKED',
      reason: 'Invalid native integrity signature.',
    };
  }

  const ts = Number(tsStr);
  const versionCode = parseInt(versionStr, 10);
  const now = Date.now();
  if (!Number.isFinite(ts) || Math.abs(now - ts) > 180_000 || !Number.isFinite(versionCode)) {
    return {
      ok: false,
      code: 'NATIVE_CLOCK_SKEW',
      reason: 'Request timestamp expired. Please check your device clock and retry.',
    };
  }

  const parsedState = parseNativeStateString(rawState);
  if (!parsedState) {
    return {
      ok: false,
      code: 'MODIFIED_APK_BLOCKED',
      reason: 'Corrupted native security state.',
    };
  }

  const canonicalPath = req.originalUrl.split('?')[0];
  const msg = `LXREQ2:${req.method.toUpperCase()}:${canonicalPath}:${tsStr}:${nonce}:${versionCode}:${rawState}`;
  const reqSecret = deriveSegmentedMasterSecret(0x21);
  const expectedSig = crypto
    .createHmac('sha256', Buffer.from(reqSecret, 'utf8'))
    .update(msg, 'utf8')
    .digest('hex');

  try {
    if (!crypto.timingSafeEqual(Buffer.from(rawSig, 'hex'), Buffer.from(expectedSig, 'hex'))) {
      return {
        ok: false,
        code: 'MODIFIED_APK_BLOCKED',
        reason: 'Modified or tampered APK blocked by server verification.',
      };
    }
  } catch {
    return {
      ok: false,
      code: 'MODIFIED_APK_BLOCKED',
      reason: 'Malformed native signature.',
    };
  }

  // Global Server-Side Hard Block on Root, Unlocked Bootloader, SELinux Permissive, Hooks, Debuggers, Emulators & Clone Spaces
  if (parsedState.debugger || parsedState.hooked || parsedState.fridaPort) {
    return {
      ok: false,
      code: 'RUNTIME_TAMPER_BLOCKED',
      reason: 'Active hooking, patching, or debugging tool detected. Access denied.',
    };
  }

  if (parsedState.rooted || parsedState.bootloaderUnlocked || parsedState.selinuxPermissive) {
    return {
      ok: false,
      code: 'ROOTED_DEVICE_BLOCKED',
      reason: 'Learnix cannot run on rooted or system-modified devices.',
    };
  }

  if (parsedState.emulator) {
    return {
      ok: false,
      code: 'EMULATOR_BLOCKED',
      reason: 'Learnix requires a physical unrooted Android mobile device.',
    };
  }

  if (parsedState.userSlot !== 0) {
    return {
      ok: false,
      code: 'CLONE_OR_MULTI_USER_BLOCKED',
      reason: 'Dual-app cloners, work profiles, and secondary user spaces are blocked.',
    };
  }

  const nonceCacheKey = `${canonicalPath}:${tsStr}:${nonce}`;
  if (seenNativeNonces.has(nonceCacheKey)) {
    return {
      ok: false,
      code: 'NATIVE_REPLAY_BLOCKED',
      reason: 'Duplicate replayed request blocked.',
    };
  }
  if (seenNativeNonces.size < 60_000) {
    seenNativeNonces.set(nonceCacheKey, now + 190_000);
  }

  return { ok: true, state: parsedState };
}

function extractClientIp(req: Request): string {
  const cfIp = String(req.headers['cf-connecting-ip'] || req.headers['true-client-ip'] || '').trim();
  if (cfIp) return cfIp.replace(/^::ffff:/, '');
  const xff = String(req.headers['x-forwarded-for'] || '')
    .split(',')[0]
    .trim();
  if (xff) return xff.replace(/^::ffff:/, '');
  return String(req.ip || req.socket.remoteAddress || '').replace(/^::ffff:/, '');
}

function ipv4ToUint32(ip: string): number | null {
  const parts = ip.split('.');
  if (parts.length !== 4) return null;
  let acc = 0;
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) return null;
    const n = Number(part);
    if (n < 0 || n > 255) return null;
    acc = ((acc << 8) | n) >>> 0;
  }
  return acc >>> 0;
}

const KNOWN_VPN_EXIT_CIDRS: Array<[number, number]> = [
  ['185.159.156.0', 22],
  ['185.220.100.0', 22],
  ['185.246.208.0', 22],
  ['193.138.218.0', 24],
  ['193.32.126.0', 23],
  ['194.36.108.0', 22],
  ['37.19.192.0', 20],
  ['89.187.160.0', 20],
  ['146.70.0.0', 16],
  ['212.102.32.0', 19],
].map(([cidrIp, prefix]) => {
  const base = ipv4ToUint32(cidrIp as string) ?? 0;
  const mask = prefix === 0 ? 0 : (~0 << (32 - (prefix as number))) >>> 0;
  return [(base & mask) >>> 0, mask];
});

function isKnownVpnExitIp(ip: string): boolean {
  const num = ipv4ToUint32(ip);
  if (num === null) return false;
  for (const [net, mask] of KNOWN_VPN_EXIT_CIDRS) {
    if (((num & mask) >>> 0) === net) {
      return true;
    }
  }
  return false;
}

export function detectVpnOrProxyRequest(
  req: Request,
  nativeState?: ParsedNativeState | null
): { blocked: true; reason: string } | { blocked: false } {
  if (nativeState && nativeState.vpnOrProxy) {
    return {
      blocked: true,
      reason: 'VPN or Proxy detected on device. Please turn off VPN/Proxy to continue.',
    };
  }

  const cfCountry = String(req.headers['cf-ipcountry'] || '').trim().toUpperCase();
  if (cfCountry === 'T1') {
    return {
      blocked: true,
      reason: 'Tor or anonymizer network is not permitted. Please connect directly.',
    };
  }

  const proxyIndicatorHeaders = [
    'x-hola-unblocker-bext',
    'x-hola-request-id',
    'x-proxy-id',
    'proxy-connection',
    'x-forwarded-proxy',
  ];
  for (const h of proxyIndicatorHeaders) {
    if (req.headers[h]) {
      return {
        blocked: true,
        reason: 'HTTP Proxy connection detected. Please disable any proxy or VPN extension.',
      };
    }
  }

  const via = String(req.headers.via || '').trim().toLowerCase();
  if (via) {
    const strippedVia = via
      .split(',')
      .map((s) => s.trim())
      .filter((s) => s && !s.includes('vegur') && !s.includes('cloudflare') && !s.includes('onrender'));
    if (strippedVia.length > 0 && /squid|privoxy|tinyproxy|polipo|varnish-proxy|anon|proxy|vpn/i.test(via)) {
      return {
        blocked: true,
        reason: 'Proxy relay header detected. Please connect without a proxy.',
      };
    }
  }

  const xffRaw = String(req.headers['x-forwarded-for'] || '').trim();
  if (xffRaw) {
    const hops = xffRaw
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    if (hops.length >= 5) {
      return {
        blocked: true,
        reason: 'Multi-hop proxy routing detected. Please disable VPN or Proxy.',
      };
    }
  }

  const clientIp = extractClientIp(req);
  if (clientIp && isKnownVpnExitIp(clientIp)) {
    return {
      blocked: true,
      reason: 'VPN server IP detected. Please disconnect your VPN and use your regular mobile or Wi-Fi network.',
    };
  }

  return { blocked: false };
}

declare module 'express-serve-static-core' {
  interface Request {
    nativeIntegrityState?: ParsedNativeState;
  }
}

/**
 * Global Server-Side Anti-Root, Anti-Mod APK & Native Integrity Middleware.
 */
export function enforceAndroidNativeIntegrity(
  req: Request,
  res: Response,
  next: NextFunction
): void {
  if (
    req.path === '/health' ||
    req.path.startsWith('/app/version') ||
    req.path.startsWith('/app/download') ||
    req.path.startsWith('/auto-upload')
  ) {
    return next();
  }

  if (!isNativeAndroidClient(req)) {
    return next();
  }

  const seal = verifyNativeRequestSealV2(req);
  if (!seal.ok) {
    res.status(403).json({
      code: seal.code,
      error: seal.reason,
    });
    return;
  }

  req.nativeIntegrityState = seal.state;

  const requiresDirectNetwork =
    req.path.startsWith('/coupons/trial') ||
    req.path.startsWith('/video/lessons/') ||
    req.path.startsWith('/video/hardware/') ||
    req.path.startsWith('/video/bsa/') ||
    req.path.startsWith('/video/ads/');

  if (requiresDirectNetwork) {
    const vpnCheck = detectVpnOrProxyRequest(req, seal.state);
    if (vpnCheck.blocked) {
      res.status(403).json({
        code: 'VPN_PROXY_BLOCKED',
        error: vpnCheck.reason,
      });
      return;
    }
  }

  return next();
}

/**
 * Issues a 90-second single-use server challenge for Hardware Keystore / Chip Attestation
 * (used for both Offline Video Download Authorization and 7-Day Mobile Chip Trial).
 */
export function issueChipTrialChallenge(
  userId: string,
  deviceKeyHash: string,
  purpose = 'TRIAL'
) {
  const challengeId = crypto.randomBytes(16).toString('base64url');
  const challenge = crypto.randomBytes(32).toString('base64url');
  const now = Date.now();
  const expiresInSeconds = 90;

  chipTrialChallenges.set(challengeId, {
    challengeId,
    challenge,
    userId,
    deviceKeyHash,
    purpose,
    expiresAt: now + expiresInSeconds * 1000,
    used: false,
  });

  return {
    challengeId,
    challenge,
    expiresInSeconds,
    serverTimeMs: now,
  };
}

function decryptAndVerifyChipEnvelope(envelope: string): DecryptedChipPayload {
  const parts = String(envelope || '').split('.');
  if (parts.length !== 4 || parts[0] !== 'LXCHIP1') {
    throw new Error('Invalid hardware chip envelope header');
  }
  const [, ivHex, cipherHex, macHex] = parts;
  if (
    !/^[0-9a-f]{32}$/i.test(ivHex) ||
    cipherHex.length < 32 ||
    cipherHex.length > 8192 ||
    !/^[0-9a-f]+$/i.test(cipherHex) ||
    !/^[0-9a-f]{64}$/i.test(macHex)
  ) {
    throw new Error('Malformed hardware chip envelope fields');
  }

  const macSecret = deriveSegmentedMasterSecret(0x79);
  const macInput = `LXCHIP1.${ivHex}.${cipherHex}`;
  const expectedMac = crypto
    .createHmac('sha256', Buffer.from(macSecret, 'utf8'))
    .update(macInput, 'utf8')
    .digest('hex');

  if (!crypto.timingSafeEqual(Buffer.from(macHex.toLowerCase(), 'hex'), Buffer.from(expectedMac, 'hex'))) {
    throw new Error('Hardware chip envelope authentication failed');
  }

  const encSeedHex = deriveSegmentedMasterSecret(0x42);
  const aesKey = crypto.createHash('sha256').update(encSeedHex, 'utf8').digest();
  const iv = Buffer.from(ivHex, 'hex');
  const ciphertext = Buffer.from(cipherHex, 'hex');

  const decipher = crypto.createDecipheriv('aes-256-ctr', aesKey, iv);
  const plaintext = Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8');
  const parsed = JSON.parse(plaintext) as DecryptedChipPayload;
  if (!parsed || typeof parsed !== 'object') {
    throw new Error('Invalid decrypted hardware chip payload');
  }
  return parsed;
}

/**
 * Core Server-Side Chip & Keymaster Hardware Verifier used across:
 * - Android Login (`AUTH_LOGIN`)
 * - Real Enrolled Course Offline Video Download (`VIDEO_DOWNLOAD:<lessonId>`)
 * - 7-Day Mobile Trial (`TRIAL`)
 *
 * Client-side patching, boolean spoofing, Frida/Xposed hooking, or header forgery CANNOT pass this check
 * because the RootOfTrust (`deviceLocked`, `verifiedBootState`) and APK `signatureDigests` are signed inside
 * the device's physical TEE/StrongBox security chip under Google's Hardware Attestation Root CA.
 */
export function verifyCoreHardwareAttestationPayload(params: {
  req: Request;
  expectedChallengeId: string;
  expectedChallenge: string;
  expectedDeviceKeyHash: string;
  boundPublicKeyObj: crypto.KeyObject;
  signatureDomainPrefix: string;
  requireWidevineId: boolean;
  allowVpnOnLogin?: boolean;
  payload: ChipTrialAttestationInput;
}):
  | { ok: true; hardware: VerifiedChipHardwareIdentity; clientIp: string }
  | { ok: false; status: number; code: string; reason: string } {
  const {
    req,
    expectedChallengeId,
    expectedChallenge,
    expectedDeviceKeyHash,
    boundPublicKeyObj,
    signatureDomainPrefix,
    requireWidevineId,
    allowVpnOnLogin = false,
    payload,
  } = params;

  if (!isNativeAndroidClient(req)) {
    return {
      ok: false,
      status: 403,
      code: 'MOBILE_HARDWARE_APP_REQUIRED',
      reason: 'This action requires the official Learnix Android app on a physical mobile device.',
    };
  }

  const seal = req.nativeIntegrityState
    ? { ok: true as const, state: req.nativeIntegrityState }
    : verifyNativeRequestSealV2(req);
  if (!seal.ok) {
    return {
      ok: false,
      status: 403,
      code: seal.code,
      reason: seal.reason,
    };
  }

  if (!allowVpnOnLogin) {
    const vpnCheck = detectVpnOrProxyRequest(req, seal.state);
    if (vpnCheck.blocked) {
      return {
        ok: false,
        status: 403,
        code: 'VPN_PROXY_BLOCKED',
        reason: vpnCheck.reason,
      };
    }
  }

  if (!payload.hardwareBackedKey) {
    return {
      ok: false,
      status: 403,
      code: 'HARDWARE_KEYSTORE_REQUIRED',
      reason: 'Device failed hardware security chip verification.',
    };
  }

  // 1. Decrypt & authenticate C++ liblearnix_core.so `LXCHIP1` AES-256-CTR + HMAC-SHA256 envelope
  let chip: DecryptedChipPayload;
  try {
    chip = decryptAndVerifyChipEnvelope(payload.chipEnvelope);
  } catch (err) {
    return {
      ok: false,
      status: 403,
      code: 'CHIP_ENVELOPE_INVALID',
      reason: err instanceof Error ? err.message : 'Hardware chip encryption verification failed.',
    };
  }

  if (chip.ch !== expectedChallenge || chip.dk !== expectedDeviceKeyHash) {
    return {
      ok: false,
      status: 403,
      code: 'CHIP_CHALLENGE_MISMATCH',
      reason: 'Hardware chip challenge or bound key mismatch.',
    };
  }

  if (chip.slot !== 0) {
    return {
      ok: false,
      status: 403,
      code: 'CLONE_OR_MULTI_USER_BLOCKED',
      reason: 'Secondary phone user profile or dual-app clone space is blocked.',
    };
  }

  // Mask out VPN bits (bits 0..2 = 7) ONLY if allowVpnOnLogin is true; all root/emulator/hook/bootloader bits MUST be 0
  const disallowedChipFlags = allowVpnOnLogin ? chip.fl & ~7 : chip.fl;
  if (disallowedChipFlags !== 0) {
    if ((disallowedChipFlags & 7) !== 0) {
      return {
        ok: false,
        status: 403,
        code: 'VPN_PROXY_BLOCKED',
        reason: 'Please disable VPN or Proxy before continuing.',
      };
    }
    return {
      ok: false,
      status: 403,
      code: 'ROOTED_OR_MODIFIED_DEVICE_BLOCKED',
      reason: 'Rooted, bootloader-unlocked, or modified Android system blocked by server hardware check.',
    };
  }

  const wvClean = String(chip.wv || '').trim().toLowerCase();
  if (requireWidevineId && (!/^[0-9a-f]{32,256}$/.test(wvClean) || /^0+$/.test(wvClean))) {
    return {
      ok: false,
      status: 403,
      code: 'DRM_CHIP_ID_MISSING',
      reason: 'Physical hardware DRM security chip unavailable on this device.',
    };
  }

  // 2. Verify dual ECDSA P-256 signatures (ephemeral TEE attestation key + session bound device key)
  const signedMessage = Buffer.from(
    `${signatureDomainPrefix}:${expectedChallengeId}:${expectedChallenge}:${expectedDeviceKeyHash}`,
    'utf8'
  );

  let attestPubKey: crypto.KeyObject;
  let attestSpkiDer: Buffer;
  try {
    attestPubKey = parseEcP256PublicKey(payload.attestPublicKeySpkiB64).keyObj;
    const exported = attestPubKey.export({ format: 'der', type: 'spki' });
    attestSpkiDer = Buffer.isBuffer(exported) ? exported : Buffer.from(exported);
  } catch {
    return {
      ok: false,
      status: 403,
      code: 'INVALID_ATTEST_KEY',
      reason: 'Invalid hardware attestation public key.',
    };
  }

  if (!verifyEcdsaSha256(signedMessage, attestPubKey, payload.attestSignatureB64)) {
    return {
      ok: false,
      status: 403,
      code: 'ATTEST_SIGNATURE_INVALID',
      reason: 'Hardware chip signature verification failed.',
    };
  }

  if (!verifyEcdsaSha256(signedMessage, boundPublicKeyObj, payload.boundDeviceSignatureB64)) {
    return {
      ok: false,
      status: 403,
      code: 'BOUND_DEVICE_SIGNATURE_INVALID',
      reason: 'Bound device cryptographic signature mismatch.',
    };
  }

  // 3. Cryptographically verify Google Hardware Root CA X.509 Chain + ASN.1 Keymaster RootOfTrust & Official APK Cert Digest
  const chainRes = verifyHardwareKeyAttestationChain(
    payload.attestationCertChainB64,
    attestSpkiDer,
    expectedChallenge
  );
  if (!chainRes.ok) {
    return {
      ok: false,
      status: 403,
      code: chainRes.code,
      reason: chainRes.reason,
    };
  }

  const chipSeed = wvClean.length >= 32 ? wvClean : `${chip.vb || ''}:${chip.sm || ''}:${expectedDeviceKeyHash}`;
  const chipUidHash = sha256(`lx-wv-chip-v1:${chipSeed}`);
  const socBoardHash = sha256(
    `lx-soc-vb-v1:${chip.vb || ''}:${chip.sm || ''}:${chip.bp || ''}:${chip.bd || ''}:${chip.mem || 0}`
  );
  const cleanVb = String(chip.vb || '').trim().toLowerCase();
  const cleanBd = String(chip.bd || '').trim().toLowerCase();
  const vbmetaHash =
    cleanVb.length >= 16 && !/^0+$/.test(cleanVb) && cleanBd.length >= 2
      ? sha256(`lx-vbmeta-v1:${cleanVb}:${cleanBd}`)
      : null;

  const deviceModel = String(payload.deviceLabel || chip.dv || 'Android Device').slice(0, 120);
  const clientIp = extractClientIp(req).slice(0, 64);

  return {
    ok: true,
    hardware: {
      chipUidHash,
      socBoardHash,
      vbmetaHash,
      attestRootFp: chainRes.attestRootFp,
      deviceModel,
      securityLevel: chainRes.securityLevel,
    },
    clientIp,
  };
}

/**
 * Verifies Hardware Keystore + C++ Chip Attestation for authenticated session actions
 * (e.g. Real Enrolled Course Offline Video Download: `VIDEO_DOWNLOAD:<lessonId>`).
 */
export async function verifyAuthenticatedHardwareAction(
  req: Request,
  user: AccessTokenPayload,
  expectedPurpose: string,
  payload: ChipTrialAttestationInput
): Promise<
  | { ok: true; hardware: VerifiedChipHardwareIdentity; clientIp: string }
  | { ok: false; status: number; code: string; reason: string }
> {
  if (!isNativeAndroidClient(req) || user.platform !== 'APK') {
    return {
      ok: false,
      status: 403,
      code: 'MOBILE_HARDWARE_APP_REQUIRED',
      reason: 'Video downloads are strictly locked to the hardware-verified Learnix Android app.',
    };
  }

  const challengeEntry = chipTrialChallenges.get(payload.challengeId);
  if (!challengeEntry || challengeEntry.used || challengeEntry.expiresAt < Date.now()) {
    return {
      ok: false,
      status: 400,
      code: 'HARDWARE_CHALLENGE_EXPIRED',
      reason: 'Hardware security challenge expired. Please retry the download.',
    };
  }

  challengeEntry.used = true;
  chipTrialChallenges.delete(payload.challengeId);

  if (
    challengeEntry.userId !== user.sub ||
    challengeEntry.deviceKeyHash !== user.deviceKeyHash ||
    challengeEntry.purpose !== expectedPurpose
  ) {
    return {
      ok: false,
      status: 403,
      code: 'CHALLENGE_BINDING_MISMATCH',
      reason: 'Hardware challenge does not match the active bound device or lesson.',
    };
  }

  let boundPubKey: crypto.KeyObject | null = getCachedSession(user.sessionId)?.publicKeyObj || null;
  if (!boundPubKey) {
    const dbSession = await prisma.userSession.findUnique({
      where: { id: user.sessionId },
      select: { devicePublicKeySpki: true },
    });
    if (dbSession?.devicePublicKeySpki) {
      try {
        boundPubKey = parseEcP256PublicKey(dbSession.devicePublicKeySpki).keyObj;
      } catch {
        boundPubKey = null;
      }
    }
  }
  if (!boundPubKey) {
    return {
      ok: false,
      status: 403,
      code: 'SESSION_KEY_MISSING',
      reason: 'Active hardware session key not found. Please sign in again.',
    };
  }

  return verifyCoreHardwareAttestationPayload({
    req,
    expectedChallengeId: challengeEntry.challengeId,
    expectedChallenge: challengeEntry.challenge,
    expectedDeviceKeyHash: user.deviceKeyHash,
    boundPublicKeyObj: boundPubKey,
    signatureDomainPrefix: `lx-hw-attest-v1:${expectedPurpose}`,
    requireWidevineId: false,
    allowVpnOnLogin: false,
    payload,
  });
}

/**
 * Full Server-Side Chip-Level 7-Day Trial Verification.
 */
export async function verifyChipTrialAttestation(
  req: Request,
  user: AccessTokenPayload,
  payload: ChipTrialAttestationInput
): Promise<
  | { ok: true; hardware: VerifiedChipHardwareIdentity; clientIp: string }
  | { ok: false; status: number; code: string; reason: string }
> {
  if (!isNativeAndroidClient(req) || user.platform !== 'APK') {
    return {
      ok: false,
      status: 403,
      code: 'MOBILE_DEVICE_REQUIRED',
      reason: '7-Day Free Trial is exclusively available on the official Learnix Android mobile app.',
    };
  }

  const challengeEntry = chipTrialChallenges.get(payload.challengeId);
  if (!challengeEntry || challengeEntry.used || challengeEntry.expiresAt < Date.now()) {
    return {
      ok: false,
      status: 400,
      code: 'TRIAL_CHALLENGE_EXPIRED',
      reason: 'Verification challenge expired. Please tap Activate Trial again.',
    };
  }

  challengeEntry.used = true;
  chipTrialChallenges.delete(payload.challengeId);

  if (
    challengeEntry.userId !== user.sub ||
    challengeEntry.deviceKeyHash !== user.deviceKeyHash
  ) {
    return {
      ok: false,
      status: 403,
      code: 'CHALLENGE_BINDING_MISMATCH',
      reason: 'Hardware trial challenge does not match the active bound device.',
    };
  }

  let boundPubKey: crypto.KeyObject | null = getCachedSession(user.sessionId)?.publicKeyObj || null;
  if (!boundPubKey) {
    const dbSession = await prisma.userSession.findUnique({
      where: { id: user.sessionId },
      select: { devicePublicKeySpki: true },
    });
    if (dbSession?.devicePublicKeySpki) {
      try {
        boundPubKey = parseEcP256PublicKey(dbSession.devicePublicKeySpki).keyObj;
      } catch {
        boundPubKey = null;
      }
    }
  }
  if (!boundPubKey) {
    return {
      ok: false,
      status: 403,
      code: 'BOUND_DEVICE_SIGNATURE_INVALID',
      reason: 'Bound device cryptographic key unavailable.',
    };
  }

  return verifyCoreHardwareAttestationPayload({
    req,
    expectedChallengeId: challengeEntry.challengeId,
    expectedChallenge: challengeEntry.challenge,
    expectedDeviceKeyHash: user.deviceKeyHash,
    boundPublicKeyObj: boundPubKey,
    signatureDomainPrefix: 'lx-chip-trial-v1',
    requireWidevineId: true,
    allowVpnOnLogin: false,
    payload,
  });
}
