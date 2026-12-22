import { Capacitor, registerPlugin } from '@capacitor/core';

export interface DeviceIntegrityReport {
  isRooted: boolean;
  isDebuggerAttached: boolean;
  isEmulator: boolean;
  flagSecureEnabled: boolean;
  keystoreHardwareBacked: boolean;
  hardwareFingerprint?: string;
  nativeVerified?: boolean;
  nativeThreatFlags?: number;
}

export interface HardwareAttestationResult {
  hardwareFingerprint: string;
  publicKeySpkiB64: string;
  signatureB64: string;
  attestationCertChainB64: string[];
  strongBoxBacked: boolean;
  integrity: DeviceIntegrityReport;
}

export interface NativeAppVersionInfo {
  versionCode: number;
  versionName: string;
  updateWebsiteUrl: string;
}

interface LearnixSecurityPlugin {
  enableScreenProtection(): Promise<{ enabled: boolean }>;
  checkDeviceIntegrity(): Promise<DeviceIntegrityReport>;
  getAppVersion(): Promise<NativeAppVersionInfo>;
  getNativeRequestProof(options: { payload: string }): Promise<{ signature: string }>;
  openExternalUrl(options: { url?: string }): Promise<{ opened: boolean }>;
  getHardwareAttestation(options: {
    challenge: string;
    deviceId: string;
  }): Promise<HardwareAttestationResult>;
}

const LearnixSecurity = registerPlugin<LearnixSecurityPlugin>('LearnixSecurity');

let cachedAppVersion: NativeAppVersionInfo | null = null;

export function isNativeMobile(): boolean {
  return Capacitor.isNativePlatform();
}

export async function initNativeSecurity(): Promise<DeviceIntegrityReport | null> {
  if (!Capacitor.isNativePlatform()) return null;
  try {
    await LearnixSecurity.enableScreenProtection();
    cachedAppVersion = await LearnixSecurity.getAppVersion().catch(() => null);
    return await LearnixSecurity.checkDeviceIntegrity();
  } catch {
    return null;
  }
}

export async function getNativeAppVersion(): Promise<NativeAppVersionInfo | null> {
  if (!Capacitor.isNativePlatform()) return null;
  if (cachedAppVersion) return cachedAppVersion;
  try {
    cachedAppVersion = await LearnixSecurity.getAppVersion();
    return cachedAppVersion;
  } catch {
    return null;
  }
}

export async function getNativeRequestProof(payload: string): Promise<string | null> {
  if (!Capacitor.isNativePlatform()) return null;
  try {
    const res = await LearnixSecurity.getNativeRequestProof({ payload });
    return res.signature;
  } catch {
    return null;
  }
}

export async function openExternalUpdateUrl(url?: string): Promise<void> {
  if (Capacitor.isNativePlatform()) {
    try {
      await LearnixSecurity.openExternalUrl({ url });
      return;
    } catch {
      // Fallback below
    }
  }
  if (url) {
    window.open(url, '_blank', 'noopener,noreferrer');
  }
}

export async function requestHardwareAttestation(
  challenge: string,
  deviceId: string
): Promise<HardwareAttestationResult> {
  if (!Capacitor.isNativePlatform()) {
    throw new Error('Hardware attestation is only supported inside the Learnix Android app.');
  }
  return LearnixSecurity.getHardwareAttestation({ challenge, deviceId });
}
