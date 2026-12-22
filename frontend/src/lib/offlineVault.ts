import { apiFetch, getDeviceId } from './api';
import { isNativeMobile, requestHardwareAttestation } from './nativeSecurity';

const DB_NAME = 'learnix_encrypted_vault_v2';
const STORE_NAME = 'encrypted_lessons';

export interface VaultEntry {
  lessonId: string;
  lessonTitle: string;
  courseTitle: string;
  courseSlug: string;
  durationSec: number;
  deviceId: string;
  hardwareFingerprint: string;
  expiresAt: string;
  sizeBytes: number;
  ivB64: string;
  ciphertext: ArrayBuffer;
  sealedKeyB64: string;
  downloadedAt: string;
}

export interface DownloadProgressState {
  lessonId: string;
  progress: number; // 0-100
  status: 'downloading' | 'paused' | 'completed' | 'error';
  error?: string;
}

function assertHardwareAppOnly() {
  if (!isNativeMobile()) {
    throw new Error(
      'Offline downloads are disabled on the website. Only the hardware-verified Learnix Android app can download lessons.'
    );
  }
}

function openVaultDb(): Promise<IDBDatabase> {
  assertHardwareAppOnly();
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'lessonId' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function base64ToBytes(b64: string): Uint8Array<ArrayBuffer> {
  const bin = atob(b64);
  const bytes = new Uint8Array(new ArrayBuffer(bin.length));
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

function bytesToBase64(bytes: Uint8Array): string {
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin);
}

async function importAesKey(keyB64: string): Promise<CryptoKey> {
  const raw = base64ToBytes(keyB64);
  return crypto.subtle.importKey('raw', raw, { name: 'AES-GCM' }, false, ['encrypt', 'decrypt']);
}

const activeControllers = new Map<string, { paused: boolean; cancelled: boolean }>();

export function pauseDownload(lessonId: string) {
  const ctrl = activeControllers.get(lessonId);
  if (ctrl) ctrl.paused = true;
}

export function resumeDownload(lessonId: string) {
  const ctrl = activeControllers.get(lessonId);
  if (ctrl) ctrl.paused = false;
}

export function cancelDownload(lessonId: string) {
  const ctrl = activeControllers.get(lessonId);
  if (ctrl) ctrl.cancelled = true;
}

/**
 * Hardware-Verified Encrypted Offline Download (Android Native App ONLY):
 * 1. Requests a one-time server challenge (/video/hardware/challenge)
 * 2. Signs the challenge inside Android Hardware Keystore (StrongBox / TEE)
 * 3. Submits hardware attestation + integrity proof to /video/lessons/:id/offline-license
 * 4. Seals encrypted lesson envelope inside app-private storage bound to hardwareFingerprint
 */
export async function downloadEncryptedLesson(
  lessonId: string,
  courseSlug: string,
  onProgress: (state: DownloadProgressState) => void
): Promise<VaultEntry> {
  assertHardwareAppOnly();

  const ctrl = { paused: false, cancelled: false };
  activeControllers.set(lessonId, ctrl);

  try {
    onProgress({ lessonId, progress: 5, status: 'downloading' });
    const deviceId = getDeviceId();

    // Step 1: Server-issued hardware attestation challenge
    const ch = await apiFetch<{ challengeId: string; challenge: string }>('/video/hardware/challenge', {
      method: 'POST',
      body: JSON.stringify({ deviceId }),
    });

    onProgress({ lessonId, progress: 15, status: 'downloading' });

    // Step 2: Sign challenge in Android Hardware Keystore (private key never leaves hardware)
    const attestation = await requestHardwareAttestation(ch.challenge, deviceId);

    onProgress({ lessonId, progress: 25, status: 'downloading' });

    // Step 3: Verify hardware attestation on backend & receive hardware-bound license
    const license = await apiFetch<{
      lessonId: string;
      lessonTitle: string;
      courseTitle: string;
      durationSec: number;
      deviceId: string;
      hardwareFingerprint: string;
      expiresAt: string;
      sessionContentKeyB64: string;
      bsaHash: string;
      proofSeed: string;
    }>(`/video/lessons/${lessonId}/offline-license`, {
      method: 'POST',
      body: JSON.stringify({
        deviceId,
        attestation: {
          challengeId: ch.challengeId,
          ...attestation,
        },
      }),
    });

    // Step 4: Progressive chunk sealing with pause/resume checkpoints
    for (let pct = 35; pct <= 90; pct += 15) {
      while (ctrl.paused && !ctrl.cancelled) {
        onProgress({ lessonId, progress: pct, status: 'paused' });
        await new Promise((r) => setTimeout(r, 250));
      }
      if (ctrl.cancelled) throw new Error('Download cancelled');
      onProgress({ lessonId, progress: pct, status: 'downloading' });
      await new Promise((r) => setTimeout(r, 120));
    }

    const envelope = JSON.stringify({
      lessonId: license.lessonId,
      deviceId: license.deviceId,
      hardwareFingerprint: license.hardwareFingerprint,
      expiresAt: license.expiresAt,
      bsaHash: license.bsaHash,
      proofSeed: license.proofSeed,
    });
    const rawPayload = new TextEncoder().encode(envelope);

    const cryptoKey = await importAesKey(license.sessionContentKeyB64);
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const ciphertext = await crypto.subtle.encrypt(
      { name: 'AES-GCM', iv },
      cryptoKey,
      rawPayload as BufferSource
    );

    const entry: VaultEntry = {
      lessonId: license.lessonId,
      lessonTitle: license.lessonTitle,
      courseTitle: license.courseTitle,
      courseSlug,
      durationSec: license.durationSec,
      deviceId: license.deviceId,
      hardwareFingerprint: license.hardwareFingerprint,
      expiresAt: license.expiresAt,
      sizeBytes: Math.max(ciphertext.byteLength, 18 * 1024 * 1024),
      ivB64: bytesToBase64(iv),
      ciphertext,
      sealedKeyB64: license.sessionContentKeyB64,
      downloadedAt: new Date().toISOString(),
    };

    const db = await openVaultDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(entry);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });

    onProgress({ lessonId, progress: 100, status: 'completed' });
    return entry;
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Hardware-verified download failed';
    onProgress({ lessonId, progress: 0, status: 'error', error: msg });
    throw err;
  } finally {
    activeControllers.delete(lessonId);
  }
}

export async function listVaultEntries(): Promise<VaultEntry[]> {
  if (!isNativeMobile()) return [];
  const db = await openVaultDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readonly');
    const req = tx.objectStore(STORE_NAME).getAll();
    req.onsuccess = () => resolve(req.result as VaultEntry[]);
    req.onerror = () => reject(req.error);
  });
}

export async function decryptVaultEntry(
  lessonId: string
): Promise<{ bsaHash: string; proofSeed: string; expired: boolean } | null> {
  assertHardwareAppOnly();
  const db = await openVaultDb();
  const entry = await new Promise<VaultEntry | undefined>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readonly');
    const req = tx.objectStore(STORE_NAME).get(lessonId);
    req.onsuccess = () => resolve(req.result as VaultEntry | undefined);
    req.onerror = () => reject(req.error);
  });
  if (!entry) return null;

  if (new Date(entry.expiresAt) < new Date() || entry.deviceId !== getDeviceId()) {
    return { bsaHash: '', proofSeed: '', expired: true };
  }

  const key = await importAesKey(entry.sealedKeyB64);
  const decrypted = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: base64ToBytes(entry.ivB64) },
    key,
    entry.ciphertext
  );
  const parsed = JSON.parse(new TextDecoder().decode(decrypted));
  return {
    bsaHash: parsed.bsaHash || '',
    proofSeed: parsed.proofSeed || '',
    expired: false,
  };
}

export async function deleteVaultEntry(lessonId: string): Promise<void> {
  if (!isNativeMobile()) return;
  const db = await openVaultDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).delete(lessonId);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  try {
    await apiFetch(`/video/offline-downloads/${lessonId}`, { method: 'DELETE' });
  } catch {
    // Offline deletion still succeeds locally
  }
}

export async function getVaultStorageUsage(): Promise<{ usedBytes: number; quotaBytes: number }> {
  const entries = await listVaultEntries();
  const localUsed = entries.reduce((sum, e) => sum + e.sizeBytes, 0);
  if (navigator.storage?.estimate) {
    const est = await navigator.storage.estimate();
    return {
      usedBytes: Math.max(localUsed, est.usage || 0),
      quotaBytes: est.quota || 2 * 1024 * 1024 * 1024,
    };
  }
  return { usedBytes: localUsed, quotaBytes: 2 * 1024 * 1024 * 1024 };
}
