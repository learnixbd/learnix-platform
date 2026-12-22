import { Capacitor, registerPlugin } from '@capacitor/core';

export interface DeviceIntegrityReport {
  isRooted: boolean;
  isDebuggerAttached: boolean;
  isEmulator: boolean;
  flagSecureEnabled: boolean;
  keystoreHardwareBacked: boolean;
}

interface LearnixSecurityPlugin {
  enableScreenProtection(): Promise<{ enabled: boolean }>;
  checkDeviceIntegrity(): Promise<DeviceIntegrityReport>;
}

const LearnixSecurity = registerPlugin<LearnixSecurityPlugin>('LearnixSecurity');

export function isNativeMobile(): boolean {
  return Capacitor.isNativePlatform();
}

export async function initNativeSecurity(): Promise<DeviceIntegrityReport | null> {
  if (!Capacitor.isNativePlatform()) return null;
  try {
    await LearnixSecurity.enableScreenProtection();
    return await LearnixSecurity.checkDeviceIntegrity();
  } catch {
    return null;
  }
}
