export interface CourseMorphRect {
  slug: string;
  left: number;
  top: number;
  width: number;
  height: number;
  borderRadius: number;
  thumbSrc: string;
  badgeText?: string;
  capturedAt: number;
}

interface GateExitSnapshot {
  slug: string;
  rect: {
    left: number;
    top: number;
    width: number;
    height: number;
    borderRadius: number;
  };
  thumbSrc: string;
  exitedAt: number;
}

const STORAGE_KEY = 'learnix_course_morph_origin_v1';

let latestOrigin: CourseMorphRect | null = null;
let latestGateExit: GateExitSnapshot | null = null;

function parseBorderRadiusPx(el: HTMLElement): number {
  try {
    const raw = window.getComputedStyle(el).borderTopLeftRadius || '14px';
    const parsed = parseFloat(raw);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : 14;
  } catch {
    return 14;
  }
}

/**
 * Captures the exact viewport bounding box of a clicked course thumbnail
 * right before navigating to `/join/:slug`.
 */
export function captureCourseMorphOrigin(
  slug: string,
  thumbEl: HTMLElement | null,
  thumbSrc: string,
  badgeText?: string
): CourseMorphRect | null {
  if (!slug || !thumbEl || typeof window === 'undefined') return null;
  const r = thumbEl.getBoundingClientRect();
  if (r.width < 20 || r.height < 20) return null;

  const snap: CourseMorphRect = {
    slug,
    left: r.left,
    top: r.top,
    width: r.width,
    height: r.height,
    borderRadius: parseBorderRadiusPx(thumbEl),
    thumbSrc,
    badgeText,
    capturedAt: Date.now(),
  };

  latestOrigin = snap;
  try {
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify(snap));
  } catch {
    // ignore storage errors
  }
  return snap;
}

/**
 * Reads and consumes a fresh (< 4s old) morph origin matching `slug`.
 */
export function consumeCourseMorphOrigin(slug: string): CourseMorphRect | null {
  if (!slug || typeof window === 'undefined') return null;
  const now = Date.now();

  if (latestOrigin && latestOrigin.slug === slug && now - latestOrigin.capturedAt < 4000) {
    const hit = latestOrigin;
    latestOrigin = null;
    return hit;
  }

  try {
    const raw = sessionStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as CourseMorphRect;
    if (parsed && parsed.slug === slug && now - parsed.capturedAt < 4000) {
      sessionStorage.removeItem(STORAGE_KEY);
      return parsed;
    }
  } catch {
    // ignore
  }
  return null;
}

/**
 * Records the gate page's right-hand poster position so pressing Browser Back
 * or clicking the brand logo smoothly flies the poster back into the card slot.
 */
export function recordGatePosterExitRect(
  slug: string,
  rect: { left: number; top: number; width: number; height: number; borderRadius: number },
  thumbSrc: string
): void {
  if (!slug || rect.width < 40 || rect.height < 40) return;
  latestGateExit = {
    slug,
    rect,
    thumbSrc,
    exitedAt: Date.now(),
  };
}

export function consumeGatePosterExit(): GateExitSnapshot | null {
  if (!latestGateExit) return null;
  const hit = latestGateExit;
  latestGateExit = null;
  if (Date.now() - hit.exitedAt > 2500) return null;
  return hit;
}
