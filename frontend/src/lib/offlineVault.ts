/**
 * Web / Browser offline downloads are permanently disabled by design.
 * Video downloads are exclusively handled inside the hardware-attested native Android application
 * (`com.learnix.app` C++ `liblearnix_core.so` + Hardware Keystore TEE/StrongBox vault).
 */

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
  downloadedAt: string;
}

export interface DownloadProgressState {
  lessonId: string;
  progress: number;
  status: 'downloading' | 'paused' | 'completed' | 'error';
  error?: string;
}

const HARDWARE_ONLY_MSG =
  'Video downloads are permanently disabled in web browsers. Only unrooted, unmodified Android hardware devices running the official Learnix app can download enrolled course lessons.';

export function pauseDownload(_lessonId: string): void {}
export function resumeDownload(_lessonId: string): void {}
export function cancelDownload(_lessonId: string): void {}

export async function downloadEncryptedLesson(
  lessonId: string,
  _courseSlug: string,
  onProgress?: (state: DownloadProgressState) => void
): Promise<VaultEntry> {
  onProgress?.({ lessonId, progress: 0, status: 'error', error: HARDWARE_ONLY_MSG });
  throw new Error(HARDWARE_ONLY_MSG);
}

export async function listOfflineLessons(): Promise<VaultEntry[]> {
  return [];
}

export async function removeOfflineLesson(_lessonId: string): Promise<void> {}

export async function unsealOfflineLesson(_lessonId: string): Promise<never> {
  throw new Error(HARDWARE_ONLY_MSG);
}
