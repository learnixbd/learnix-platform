/**
 * Learnix Zero-Secret Client Device Keystore & DPoP Signer
 *
 * Security Properties:
 * - Generates an ECDSA P-256 keypair with `extractable: false` via WebCrypto.
 * - Persists the non-extractable CryptoKeyPair directly inside IndexedDB so the private
 *   key bytes can NEVER be exported, copied, or transferred to another browser or device.
 * - Zero secrets are hardcoded in the frontend bundle or APK.
 * - Signs both one-time login binding challenges and per-request DPoP headers in <0.3ms.
 */

const DB_NAME = 'learnix_device_keystore_v2';
const STORE_NAME = 'keys';
const KEY_RECORD_ID = 'primary_ecdsa_p256';

interface StoredKeyRecord {
  id: string;
  keyPair: CryptoKeyPair;
  publicKeySpkiB64: string;
  deviceKeyHash: string;
  createdAt: number;
}

export interface DeviceCryptoIdentity {
  privateKey: CryptoKey;
  publicKeySpkiB64: string;
  deviceKeyHash: string;
}

let cachedIdentity: DeviceCryptoIdentity | null = null;
let identityPromise: Promise<DeviceCryptoIdentity> | null = null;
let serverClockOffsetMs = 0;

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function bytesToHex(bytes: Uint8Array): string {
  let hex = '';
  for (let i = 0; i < bytes.length; i++) {
    hex += bytes[i].toString(16).padStart(2, '0');
  }
  return hex;
}

function openKeystoreDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('Failed to open device keystore'));
  });
}

async function readStoredRecord(): Promise<StoredKeyRecord | null> {
  try {
    const db = await openKeystoreDb();
    return await new Promise<StoredKeyRecord | null>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).get(KEY_RECORD_ID);
      req.onsuccess = () => resolve((req.result as StoredKeyRecord) || null);
      req.onerror = () => reject(req.error);
    });
  } catch {
    return null;
  }
}

async function writeStoredRecord(record: StoredKeyRecord): Promise<void> {
  try {
    const db = await openKeystoreDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(record);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // Fallback to in-memory identity if IndexedDB is blocked in strict private mode
  }
}

async function generateAndPersistIdentity(): Promise<DeviceCryptoIdentity> {
  const existing = await readStoredRecord();
  if (
    existing &&
    existing.keyPair?.privateKey &&
    existing.publicKeySpkiB64 &&
    existing.deviceKeyHash
  ) {
    return {
      privateKey: existing.keyPair.privateKey,
      publicKeySpkiB64: existing.publicKeySpkiB64,
      deviceKeyHash: existing.deviceKeyHash,
    };
  }

  // Non-extractable ECDSA P-256 keypair: private key cannot be read or exported by JS/DevTools
  const keyPair = await crypto.subtle.generateKey(
    { name: 'ECDSA', namedCurve: 'P-256' },
    false,
    ['sign', 'verify']
  );

  const spkiBuffer = await crypto.subtle.exportKey('spki', keyPair.publicKey);
  const spkiBytes = new Uint8Array(spkiBuffer);
  const publicKeySpkiB64 = bytesToBase64(spkiBytes);
  const hashBuffer = await crypto.subtle.digest('SHA-256', spkiBuffer);
  const deviceKeyHash = bytesToHex(new Uint8Array(hashBuffer));

  await writeStoredRecord({
    id: KEY_RECORD_ID,
    keyPair,
    publicKeySpkiB64,
    deviceKeyHash,
    createdAt: Date.now(),
  });

  return {
    privateKey: keyPair.privateKey,
    publicKeySpkiB64,
    deviceKeyHash,
  };
}

export async function getOrCreateDeviceIdentity(): Promise<DeviceCryptoIdentity> {
  if (cachedIdentity) return cachedIdentity;
  if (!identityPromise) {
    identityPromise = generateAndPersistIdentity()
      .then((id) => {
        cachedIdentity = id;
        return id;
      })
      .finally(() => {
        identityPromise = null;
      });
  }
  return identityPromise;
}

export function syncServerClock(serverTimeMs: number): void {
  if (Number.isFinite(serverTimeMs) && serverTimeMs > 0) {
    serverClockOffsetMs = serverTimeMs - Date.now();
  }
}

export function getSyncedTimestampMs(): number {
  return Date.now() + serverClockOffsetMs;
}

async function signUtf8(privateKey: CryptoKey, message: string): Promise<string> {
  const encoded = new TextEncoder().encode(message);
  const sigBuf = await crypto.subtle.sign(
    { name: 'ECDSA', hash: 'SHA-256' },
    privateKey,
    encoded
  );
  return bytesToBase64(new Uint8Array(sigBuf));
}

/**
 * Signs the server's one-time login/register device binding challenge.
 */
export async function signDeviceBindingChallenge(
  challengeId: string,
  challenge: string,
  platform: 'WEB' | 'APK'
): Promise<{
  challengeId: string;
  publicKeySpkiB64: string;
  signatureB64: string;
}> {
  const identity = await getOrCreateDeviceIdentity();
  const payload = `learnix-bind-v2:${challengeId}:${challenge}:${platform}`;
  const signatureB64 = await signUtf8(identity.privateKey, payload);
  return {
    challengeId,
    publicKeySpkiB64: identity.publicKeySpkiB64,
    signatureB64,
  };
}

/**
 * Generates per-request ECDSA-SHA256 DPoP proof headers for any authenticated API call.
 */
export async function buildDpopHeaders(
  method: string,
  canonicalPath: string
): Promise<Record<string, string>> {
  const identity = await getOrCreateDeviceIdentity();
  const ts = String(getSyncedTimestampMs());
  const nonceBytes = new Uint8Array(16);
  crypto.getRandomValues(nonceBytes);
  const nonce = bytesToHex(nonceBytes);
  const canonicalMethod = method.toUpperCase();

  const payload = `lx-dpop-v2:${canonicalMethod}:${canonicalPath}:${ts}:${nonce}:${identity.deviceKeyHash}`;
  const sigB64 = await signUtf8(identity.privateKey, payload);

  return {
    'X-Learnix-Ts': ts,
    'X-Learnix-Nonce': nonce,
    'X-Learnix-DPoP': sigB64,
  };
}
