export type EnrollmentTier = 'FREE_ADS' | 'PAID_AD_FREE';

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

export function normalizeEnrollmentTier(raw?: string | null): EnrollmentTier {
  return raw === 'PAID_AD_FREE' ? 'PAID_AD_FREE' : 'FREE_ADS';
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
