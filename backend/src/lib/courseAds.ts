export type EnrollmentTier = 'PAID_AD_FREE';

export interface EffectiveEnrollmentState {
  effectiveTier: EnrollmentTier;
}

const DEFAULT_PAID_COURSE_PRICE_CENTS = 49900; // ৳499 default course price
export const FREE_TRIAL_DURATION_DAYS = 0;
export const FREE_TRIAL_DURATION_MS = 0;

export function resolvePaidPriceCents(course: {
  priceCents: number;
  originalCents?: number | null;
  isPremium?: boolean;
}): number {
  if (course.isPremium === false && course.priceCents === 0) {
    return 0;
  }
  if (typeof course.priceCents === 'number' && course.priceCents > 0) {
    return course.priceCents;
  }
  if (typeof course.originalCents === 'number' && course.originalCents > 0) {
    return course.originalCents;
  }
  return DEFAULT_PAID_COURSE_PRICE_CENTS;
}

export function resolveOriginalPriceCents(
  course: { priceCents: number; originalCents?: number | null; isPremium?: boolean },
  paidPriceCents?: number
): number {
  const realPaid =
    typeof paidPriceCents === 'number' && paidPriceCents >= 0
      ? paidPriceCents
      : resolvePaidPriceCents(course);
  if (typeof course.originalCents === 'number' && course.originalCents > 0) {
    return Math.max(course.originalCents, realPaid);
  }
  if (realPaid <= 0) {
    return 0;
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
  };
}
