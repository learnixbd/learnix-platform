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

const DEFAULT_AD_FREE_PRICE_CENTS = 49900; // ৳499 default Ad-Free price when course priceCents is 0
export const FREE_TRIAL_DURATION_DAYS = 7;
export const FREE_TRIAL_DURATION_MS = FREE_TRIAL_DURATION_DAYS * 24 * 60 * 60 * 1000;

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
  return DEFAULT_AD_FREE_PRICE_CENTS;
}

/**
 * Resolves the regular (strikethrough) price in cents so every course displays
 * an authentic regular price alongside its real discounted price and % OFF badge.
 */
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
  // Round up ~1.65x to nearest ৳50 (5000 cents) for clean regular catalog price (e.g. ৳499 -> ৳850)
  const computed = Math.ceil((realPaid * 1.65) / 5000) * 5000;
  return Math.max(realPaid + 10000, computed);
}

export function resolveDiscountPercent(paidPriceCents: number, originalPriceCents: number): number {
  if (originalPriceCents <= 0 || paidPriceCents >= originalPriceCents) {
    return 0;
  }
  return Math.max(1, Math.min(95, Math.round(((originalPriceCents - paidPriceCents) / originalPriceCents) * 100)));
}

export function normalizeEnrollmentTier(raw?: string | null): EnrollmentTier {
  if (raw === 'PAID_AD_FREE') return 'PAID_AD_FREE';
  if (raw === 'FREE_TRIAL_7D') return 'FREE_TRIAL_7D';
  return 'FREE_ADS';
}

/**
 * Evaluates an enrollment strictly against the authoritative server UTC clock.
 * - `PAID_AD_FREE`: permanent ad-free access.
 * - `FREE_TRIAL_7D` with `trialExpiresAt > nowMs`: active 7-day ad-free access (can still upgrade to permanent TK Pass).
 * - `FREE_TRIAL_7D` with `trialExpiresAt <= nowMs`: trial expired -> automatically falls back to `FREE_ADS` (`adsEnabled: true`).
 * - `FREE_ADS`: ad-supported access (`adsEnabled: true`).
 */
export function resolveEffectiveEnrollmentState(
  enrollment: {
    accessTier?: string | null;
    trialExpiresAt?: Date | string | null;
  },
  nowMs = Date.now()
): EffectiveEnrollmentState {
  const rawTier = normalizeEnrollmentTier(enrollment.accessTier);
  const expDate =
    enrollment.trialExpiresAt instanceof Date
      ? enrollment.trialExpiresAt
      : typeof enrollment.trialExpiresAt === 'string' && enrollment.trialExpiresAt
      ? new Date(enrollment.trialExpiresAt)
      : null;
  const expMs = expDate && !Number.isNaN(expDate.getTime()) ? expDate.getTime() : 0;

  if (rawTier === 'PAID_AD_FREE') {
    return {
      effectiveTier: 'PAID_AD_FREE',
      adsEnabled: false,
      canUpgradeAdFree: false,
      trialActive: false,
      trialExpired: false,
      trialExpiresAt: expDate ? expDate.toISOString() : null,
      trialExpiresAtMs: expMs,
      trialRemainingSec: 0,
    };
  }

  if (rawTier === 'FREE_TRIAL_7D') {
    if (expMs > nowMs) {
      return {
        effectiveTier: 'FREE_TRIAL_7D',
        adsEnabled: false,
        canUpgradeAdFree: true,
        trialActive: true,
        trialExpired: false,
        trialExpiresAt: expDate!.toISOString(),
        trialExpiresAtMs: expMs,
        trialRemainingSec: Math.max(1, Math.floor((expMs - nowMs) / 1000)),
      };
    }
    // 7-day trial expired on server clock -> enforce ads unless upgraded with TK
    return {
      effectiveTier: 'FREE_ADS',
      adsEnabled: true,
      canUpgradeAdFree: true,
      trialActive: false,
      trialExpired: true,
      trialExpiresAt: expDate ? expDate.toISOString() : null,
      trialExpiresAtMs: expMs,
      trialRemainingSec: 0,
    };
  }

  return {
    effectiveTier: 'FREE_ADS',
    adsEnabled: true,
    canUpgradeAdFree: true,
    trialActive: false,
    trialExpired: expMs > 0 && expMs <= nowMs,
    trialExpiresAt: expDate ? expDate.toISOString() : null,
    trialExpiresAtMs: expMs,
    trialRemainingSec: 0,
  };
}

const CAMPAIGNS = [
  {
    id: 'lnx-ad-pro-pass',
    sponsorName: 'Learnix Ad-Free Pass',
    headline: 'Study Without Interruptions — Zero Ads Across All Lectures',
    subheadline:
      'Upgrade this course to Premium TK Pass for instant ad-free HD classes, notes, and offline playback.',
    ctaText: 'Upgrade to Ad-Free',
  },
  {
    id: 'lnx-ad-exam-mastery',
    sponsorName: 'Learnix Smart Exam Suite',
    headline: 'Master Board & Admission MCQs With Instant Analytics',
    subheadline:
      'Practice chapter-wise timed exams with LaTeX solutions or upgrade this course to remove all ads.',
    ctaText: 'Remove All Ads',
  },
  {
    id: 'lnx-ad-focus-mode',
    sponsorName: 'Learnix Focus Studio',
    headline: '100% Distraction-Free Classroom Experience',
    subheadline:
      'You are watching on Free Enrollment (Ad-Supported). Switch to TK Pass anytime for pure ad-free learning.',
    ctaText: 'Go Ad-Free Now',
  },
];

export function buildCourseAdPayload(params: {
  courseTitle: string;
  courseSlug: string;
  paidPriceCents: number;
  placement: 'COURSE_ENTRY' | 'VIDEO_PREROLL';
  seed?: string;
}): AdCampaignPayload {
  const key = `${params.courseSlug}:${params.placement}:${params.seed || ''}`;
  let hash = 0;
  for (let i = 0; i < key.length; i++) {
    hash = (hash * 31 + key.charCodeAt(i)) >>> 0;
  }
  const picked = CAMPAIGNS[hash % CAMPAIGNS.length];
  const priceTk = Math.max(1, Math.round(params.paidPriceCents / 100));

  return {
    id: `${picked.id}-${params.placement.toLowerCase()}`,
    placement: params.placement,
    badge: params.placement === 'VIDEO_PREROLL' ? 'Sponsored · Video Ad' : 'Sponsored · Free Plan Ad',
    sponsorName: picked.sponsorName,
    headline: picked.headline,
    subheadline: `${params.courseTitle} — ${picked.subheadline}`,
    ctaText: `${picked.ctaText} (৳${priceTk})`,
    upgradeText: `Upgrade to Ad-Free · ৳${priceTk}`,
    skipAfterSec: 5,
    durationSec: 10,
    paidPriceCents: params.paidPriceCents,
    courseSlug: params.courseSlug,
  };
}
