export type EnrollmentTier = 'FREE_ADS' | 'FREE_TRIAL_7D' | 'PAID_AD_FREE';

export interface EffectiveEnrollmentState {
  effectiveTier: EnrollmentTier;
  adsEnabled: boolean;
  canUpgradeAdFree: boolean;
  trialActive: boolean;
  trialExpired: boolean;
  trialExpiresAt: string | null;
  trialExpiresAtMs: number;
  trialRemainingSec: number;
}

export interface AdCampaignPayload {
  id: string;
  placement: 'COURSE_ENTRY' | 'VIDEO_PREROLL';
  badge: string;
  sponsorName: string;
  headline: string;
  subheadline: string;
  ctaText: string;
  upgradeText: string;
  skipAfterSec: number;
  durationSec: number;
  paidPriceCents: number;
  courseSlug: string;
}

const DEFAULT_PAID_COURSE_PRICE_CENTS = 49900; // ৳499 default course price
export const FREE_TRIAL_DURATION_DAYS = 0;
export const FREE_TRIAL_DURATION_MS = 0;

export function resolvePaidPriceCents(course: {
  priceCents: number;
  originalCents?: number | null;
}): number {
  if (typeof course.priceCents === 'number' && course.priceCents > 0) {
    return course.priceCents;
  }
  if (typeof course.originalCents === 'number' && course.originalCents > 0) {
    return course.originalCents;
  }
  return DEFAULT_PAID_COURSE_PRICE_CENTS;
}

export function resolveOriginalPriceCents(
  course: { priceCents: number; originalCents?: number | null },
  paidPriceCents?: number
): number {
  const realPaid =
    typeof paidPriceCents === 'number' && paidPriceCents > 0
      ? paidPriceCents
      : resolvePaidPriceCents(course);
  if (typeof course.originalCents === 'number' && course.originalCents > realPaid) {
    return course.originalCents;
  }
  const computed = Math.ceil((realPaid * 1.65) / 5000) * 5000;
  return Math.max(realPaid + 10000, computed);
}

export function resolveDiscountPercent(paidPriceCents: number, originalPriceCents: number): number {
  if (originalPriceCents <= 0 || paidPriceCents >= originalPriceCents) {
    return 0;
  }
  return Math.max(
    1,
    Math.min(95, Math.round(((originalPriceCents - paidPriceCents) / originalPriceCents) * 100))
  );
}

/**
 * Only paid enrollments (`PAID_AD_FREE`) with `ACTIVE` status unlock non-demo course content.
 * All ads and 7-day free trials are permanently removed platform-wide.
 */
export function isPaidActiveEnrollment(enrollment?: {
  status?: string | null;
  accessTier?: string | null;
} | null): boolean {
  return Boolean(
    enrollment &&
      enrollment.status === 'ACTIVE' &&
      enrollment.accessTier === 'PAID_AD_FREE'
  );
}

export function normalizeEnrollmentTier(_raw?: string | null): EnrollmentTier {
  return 'PAID_AD_FREE';
}

export function resolveEffectiveEnrollmentState(
  _enrollment?: {
    accessTier?: string | null;
    trialExpiresAt?: Date | string | null;
  },
  _nowMs = Date.now()
): EffectiveEnrollmentState {
  return {
    effectiveTier: 'PAID_AD_FREE',
    adsEnabled: false,
    canUpgradeAdFree: false,
    trialActive: false,
    trialExpired: false,
    trialExpiresAt: null,
    trialExpiresAtMs: 0,
    trialRemainingSec: 0,
  };
}

export function buildCourseAdPayload(_params: {
  courseTitle: string;
  courseSlug: string;
  paidPriceCents: number;
  placement: 'COURSE_ENTRY' | 'VIDEO_PREROLL';
  seed?: string;
}): AdCampaignPayload | null {
  return null;
}
