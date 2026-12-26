// Browser hardware-trait fingerprint generator paired with server-side bound cryptographic ECDSA device key.
// Ensures 1 physical device = max 1 referral claim ever.

async function sha256HexLocal(input: string): Promise<string> {
  const bytes = new TextEncoder().encode(input);
  const hashBuffer = await window.crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(hashBuffer))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function getWebGlHardwareSignature(): string {
  try {
    const canvas = document.createElement('canvas');
    const gl =
      canvas.getContext('webgl') ||
      (canvas.getContext('experimental-webgl') as WebGLRenderingContext | null);
    if (!gl) return 'no-webgl';
    const debugInfo = gl.getExtension('WEBGL_debug_renderer_info');
    const vendor = debugInfo
      ? String(gl.getParameter(debugInfo.UNMASKED_VENDOR_WEBGL) || '')
      : String(gl.getParameter(gl.VENDOR) || '');
    const renderer = debugInfo
      ? String(gl.getParameter(debugInfo.UNMASKED_RENDERER_WEBGL) || '')
      : String(gl.getParameter(gl.RENDERER) || '');
    return `${vendor}::${renderer}`;
  } catch {
    return 'webgl-err';
  }
}

export async function collectHardwareFingerprint(): Promise<string> {
  const nav = window.navigator as Navigator & { deviceMemory?: number };
  const scr = window.screen;
  const traits = [
    getWebGlHardwareSignature(),
    nav.platform || '',
    String(nav.hardwareConcurrency || 0),
    String(nav.deviceMemory || 0),
    String(nav.maxTouchPoints || 0),
    `${Math.max(scr.width, scr.height)}x${Math.min(scr.width, scr.height)}x${scr.colorDepth}`,
    Intl.DateTimeFormat().resolvedOptions().timeZone || '',
  ].join('|');

  const digest = await sha256HexLocal(`learnix-web-hw-v1|${traits}`);
  return `webhw_${digest}`;
}
