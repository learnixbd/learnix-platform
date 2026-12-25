import React, { useEffect, useState } from 'react';
import { useNavigate, useParams, useSearchParams, Link } from 'react-router-dom';
import {
  ArrowLeft,
  BookOpen,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  FileText,
  Award,
  Play,
  ShieldCheck,
  Sparkles,
  Smartphone,
  Tag,
  Zap,
} from 'lucide-react';
import { apiFetch, formatDuration, formatPrice, resolveApiUrl } from '../lib/api';
import { useAuth } from '../context/AuthContext';

interface EnrollCourseDetail {
  id: string;
  slug: string;
  title: string;
  subtitle: string;
  description: string;
  thumbnailUrl: string;
  coverUrl: string;
  instructorName: string;
  instructorTitle: string;
  category: { name: string; slug: string };
  className?: string | null;
  batchName?: string | null;
  level: string;
  priceCents: number;
  paidPriceCents?: number;
  originalCents: number | null;
  discountPercent?: number;
  totalDurationSec: number;
  totalLessons: number;
  isEnrolled: boolean;
  enrollmentTier?: 'FREE_ADS' | 'FREE_TRIAL_7D' | 'PAID_AD_FREE' | null;
  adsEnabled?: boolean;
  canUpgradeAdFree?: boolean;
  trialActive?: boolean;
  trialExpired?: boolean;
  trialRemainingSec?: number;
  userHasUsedTrial?: boolean;
  chapters: Array<{
    id: string;
    lessons: Array<{ id: string; canWatch: boolean }>;
  }>;
}

export const CourseEnrollPage: React.FC = () => {
  const { slug } = useParams<{ slug: string }>();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const { user } = useAuth();

  const initialQueryMode = searchParams.get('mode');
  const [course, setCourse] = useState<EnrollCourseDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [selectedMode, setSelectedMode] = useState<'TRIAL' | 'PAID' | 'FREE'>(
    initialQueryMode === 'free' ? 'FREE' : initialQueryMode === 'trial' ? 'TRIAL' : 'PAID'
  );

  const [couponOpen, setCouponOpen] = useState(false);
  const [couponInput, setCouponInput] = useState('');
  const [couponApplying, setCouponApplying] = useState(false);
  const [couponResult, setCouponResult] = useState<{
    code: string;
    discountCents: number;
    finalCents: number;
  } | null>(null);
  const [couponError, setCouponError] = useState('');
  const [enrolling, setEnrolling] = useState(false);
  const [enrollError, setEnrollError] = useState('');
  const [enrollSuccess, setEnrollSuccess] = useState<'FREE' | 'PAID' | null>(null);

  useEffect(() => {
    if (!slug) return;
    let active = true;
    setLoading(true);
    apiFetch<{ course: EnrollCourseDetail }>(`/courses/${slug}`)
      .then((res) => {
        if (!active) return;
        setCourse(res.course);
        const isUpgradingFromFree =
          res.course.isEnrolled &&
          res.course.enrollmentTier !== 'PAID_AD_FREE';
        if (isUpgradingFromFree || initialQueryMode === 'upgrade' || initialQueryMode === 'paid') {
          setSelectedMode('PAID');
        } else if (initialQueryMode === 'free') {
          setSelectedMode('FREE');
        } else if (!res.course.trialActive && !res.course.userHasUsedTrial) {
          setSelectedMode('TRIAL');
        }
      })
      .catch(() => {
        if (active) navigate('/courses', { replace: true });
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [slug, navigate, initialQueryMode]);

  const handleApplyCoupon = async () => {
    if (!course || !couponInput.trim()) return;
    if (!user) {
      navigate('/auth');
      return;
    }
    setCouponApplying(true);
    setCouponError('');
    try {
      const res = await apiFetch<{
        code: string;
        discountCents: number;
        finalCents: number;
      }>('/coupons/validate', {
        method: 'POST',
        body: JSON.stringify({ courseId: course.id, code: couponInput.trim() }),
      });
      setCouponResult(res);
    } catch (err) {
      setCouponResult(null);
      setCouponError(err instanceof Error ? err.message : 'Invalid coupon code');
    } finally {
      setCouponApplying(false);
    }
  };

  const alreadyPaidAdFree = Boolean(
    course?.isEnrolled && !course?.adsEnabled && course?.enrollmentTier === 'PAID_AD_FREE'
  );
  const isUpgradingFromFree = Boolean(
    course?.isEnrolled && course?.enrollmentTier !== 'PAID_AD_FREE'
  );

  const handleCheckout = async () => {
    if (!course) return;
    if (!user) {
      navigate('/auth');
      return;
    }
    if (alreadyPaidAdFree) {
      navigate(`/courses/${course.slug}`);
      return;
    }

    if (!isUpgradingFromFree && selectedMode === 'TRIAL') {
      navigate('/download-app');
      return;
    }

    const modeToSubmit: 'FREE' | 'PAID' =
      isUpgradingFromFree || selectedMode === 'PAID' ? 'PAID' : 'FREE';

    setEnrolling(true);
    setEnrollError('');
    try {
      await apiFetch('/coupons/checkout', {
        method: 'POST',
        body: JSON.stringify({
          courseId: course.id,
          mode: modeToSubmit,
          couponCode: modeToSubmit === 'PAID' ? couponResult?.code || undefined : undefined,
        }),
      });
      try {
        sessionStorage.removeItem(`lnx_entry_ad_seen_${course.slug}`);
      } catch {
        // ignore storage restrictions
      }
      setEnrollSuccess(modeToSubmit);
      setTimeout(() => {
        navigate(`/courses/${course.slug}`, { replace: true });
      }, 1100);
    } catch (err) {
      setEnrollError(err instanceof Error ? err.message : 'Could not complete enrollment');
      setEnrolling(false);
    }
  };

  if (loading || !course) {
    return (
      <div className="mx-auto max-w-4xl px-4 py-10 space-y-5">
        <div className="h-10 w-40 rounded-xl skeleton-shimmer" />
        <div className="grid grid-cols-1 md:grid-cols-5 gap-6">
          <div className="md:col-span-3 h-80 rounded-3xl skeleton-shimmer" />
          <div className="md:col-span-2 h-80 rounded-3xl skeleton-shimmer" />
        </div>
      </div>
    );
  }

  const basePaidCents = course.paidPriceCents || course.priceCents || 49900;
  const origPaidCents =
    course.originalCents && course.originalCents > basePaidCents
      ? course.originalCents
      : Math.max(basePaidCents + 10000, Math.ceil((basePaidCents * 1.65) / 5000) * 5000);
  const discountPct =
    course.discountPercent && course.discountPercent > 0
      ? course.discountPercent
      : Math.max(1, Math.min(95, Math.round(((origPaidCents - basePaidCents) / origPaidCents) * 100)));
  const trialAvailable = Boolean(!course.trialActive && !course.userHasUsedTrial);
  const effectiveMode: 'TRIAL' | 'PAID' | 'FREE' = isUpgradingFromFree
    ? 'PAID'
    : selectedMode === 'TRIAL' && !trialAvailable
    ? 'PAID'
    : selectedMode;
  const effectivePaidPrice = couponResult ? couponResult.finalCents : basePaidCents;
  const payableCents = effectiveMode === 'PAID' ? effectivePaidPrice : 0;

  return (
    <div className="mx-auto max-w-4xl px-4 py-6 sm:px-6 lg:px-8 pb-24 animate-learnix-pop">
      {/* Top Navigation */}
      <div className="flex items-center justify-between mb-6">
        <button
          type="button"
          onClick={() => navigate(-1)}
          className="glass-panel inline-flex items-center gap-2 rounded-xl px-3.5 py-2 text-xs sm:text-sm font-semibold text-white hover:border-indigo-500/40"
        >
          <ArrowLeft className="h-4 w-4" />
          <span>Back</span>
        </button>

        <span className="inline-flex items-center gap-1.5 rounded-full bg-[#1570EF] px-3 py-1 text-[11px] font-bold text-white shadow-sm">
          <Sparkles className="h-3 w-3" />
          {isUpgradingFromFree ? 'Upgrade to Ad-Free' : 'Choose Enrollment Plan'}
        </span>
      </div>

      {enrollSuccess ? (
        <div className="glass-card rounded-3xl p-8 sm:p-12 text-center space-y-4 animate-learnix-pop">
          <div className="mx-auto flex h-20 w-20 items-center justify-center rounded-full bg-emerald-600 text-white shadow-lg shadow-emerald-600/30">
            <CheckCircle2 className="h-11 w-11" />
          </div>
          <h1 className="font-display text-2xl sm:text-3xl font-extrabold text-white">
            {enrollSuccess === 'PAID'
              ? isUpgradingFromFree
                ? 'Upgraded to Ad-Free!'
                : 'Ad-Free Enrollment Confirmed!'
              : 'Free Enrollment Activated!'}
          </h1>
          <p className="text-sm text-slate-400 max-w-md mx-auto">
            <span className="font-semibold text-white">{course.title}</span> is now unlocked{' '}
            {enrollSuccess === 'PAID'
              ? 'with 100% Ad-Free HD classes, notes & exams.'
              : 'on the Free (Ad-Supported) plan. You can upgrade to Ad-Free anytime!'}
          </p>
          <div className="pt-2">
            <Link
              to={`/courses/${course.slug}`}
              className="learnix-gradient-btn inline-flex items-center gap-2 rounded-xl px-6 py-3 text-sm font-bold text-white"
            >
              <Play className="h-4 w-4 fill-current" />
              Start Learning Now
            </Link>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-12 gap-6 items-start">
          {/* Left: Course Showcase & Benefits */}
          <div className="md:col-span-7 glass-card rounded-3xl overflow-hidden">
            <div className="dark-hero relative aspect-[16/9] w-full bg-slate-900">
              <img
                src={resolveApiUrl(course.coverUrl || course.thumbnailUrl)}
                alt={course.title}
                className="h-full w-full object-cover"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/35 to-transparent" />
              <div className="absolute left-4 top-4 flex flex-wrap items-center gap-2">
                <span className="rounded-full bg-[#1570EF] px-3 py-1 text-[11px] font-bold text-white shadow">
                  {course.category?.name || 'Premium'}
                </span>
                {course.batchName && (
                  <span className="rounded-full bg-emerald-600 px-3 py-1 text-[11px] font-bold text-white shadow">
                    {course.batchName}
                  </span>
                )}
              </div>
              <div className="absolute inset-x-4 bottom-4">
                <h1 className="font-display text-xl sm:text-2xl font-extrabold text-white leading-snug">
                  {course.title}
                </h1>
                <p className="mt-1 text-xs sm:text-sm text-slate-200">
                  By {course.instructorName}
                  {course.instructorTitle ? ` · ${course.instructorTitle}` : ''}
                </p>
              </div>
            </div>

            <div className="p-5 sm:p-6 space-y-5">
              <div className="flex flex-wrap items-center gap-4 text-xs sm:text-sm text-slate-300">
                <span className="flex items-center gap-1.5 font-medium">
                  <BookOpen className="h-4 w-4 text-violet-500" />
                  {course.totalLessons} HD Lectures
                </span>
                <span className="flex items-center gap-1.5 font-medium">
                  <Clock className="h-4 w-4 text-indigo-500" />
                  {formatDuration(course.totalDurationSec)}
                </span>
              </div>

              <div className="border-t border-white/10 pt-4 space-y-2.5">
                <div className="text-xs font-bold uppercase tracking-wider text-violet-300">
                  Included With Your Course
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs text-slate-300">
                  <div className="flex items-center gap-2 rounded-xl bg-white/5 px-3 py-2.5">
                    <Play className="h-3.5 w-3.5 text-indigo-500 shrink-0" />
                    <span>All HD Video Lectures</span>
                  </div>
                  <div className="flex items-center gap-2 rounded-xl bg-white/5 px-3 py-2.5">
                    <FileText className="h-3.5 w-3.5 text-emerald-500 shrink-0" />
                    <span>Lecture Notes &amp; PDFs</span>
                  </div>
                  <div className="flex items-center gap-2 rounded-xl bg-white/5 px-3 py-2.5">
                    <Award className="h-3.5 w-3.5 text-violet-500 shrink-0" />
                    <span>Chapter &amp; Model Exams</span>
                  </div>
                  <div className="flex items-center gap-2 rounded-xl bg-white/5 px-3 py-2.5">
                    <ShieldCheck className="h-3.5 w-3.5 text-sky-500 shrink-0" />
                    <span>
                      {effectiveMode === 'FREE'
                        ? 'Ad-Supported Free Access'
                        : '100% Ad-Free Experience'}
                    </span>
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Right: Dual-Tier Enrollment Selector & Checkout */}
          <div className="md:col-span-5 glass-card rounded-3xl p-5 sm:p-6 space-y-4">
            <div>
              <p className="text-[11px] font-bold uppercase tracking-wider text-violet-300">
                {isUpgradingFromFree ? 'Upgrade Plan' : 'Select Access Mode'}
              </p>
              <h2 className="mt-1 font-display text-xl font-extrabold text-white">
                {alreadyPaidAdFree
                  ? 'Ad-Free Active'
                  : isUpgradingFromFree
                  ? 'Remove All Ads With TK'
                  : 'Buy Ad-Free or Enroll Free'}
              </h2>
            </div>

            {!alreadyPaidAdFree && (
              <div className="space-y-2.5">
                {/* Option 1: 7-Day Free Trial (Ad-Free · 1x Per Mobile Device) */}
                {trialAvailable && (
                  <button
                    type="button"
                    onClick={() => setSelectedMode('TRIAL')}
                    className={`w-full text-left rounded-2xl border-2 p-3.5 transition ${
                      effectiveMode === 'TRIAL'
                        ? 'border-violet-500 bg-violet-500/15 shadow-sm'
                        : 'border-white/10 bg-white/[0.03] hover:border-white/25'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="space-y-0.5">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="inline-flex items-center gap-1 font-display text-sm font-extrabold text-white">
                            <Smartphone className="h-3.5 w-3.5 text-violet-400" />
                            7-Day Free Trial
                          </span>
                          <span className="rounded-full bg-violet-600 px-2 py-0.5 text-[10px] font-extrabold text-white">
                            NO ADS
                          </span>
                        </div>
                        <p className="text-[11.5px] text-slate-400 leading-relaxed">
                          7 days 100% Ad-Free classes &amp; offline downloads on mobile (1 time per device)
                        </p>
                      </div>
                      <span className="font-display text-base font-extrabold text-violet-400 shrink-0">
                        ৳0
                      </span>
                    </div>
                  </button>
                )}

                {/* Option 2: Ad-Free TK Pass */}
                <button
                  type="button"
                  onClick={() => setSelectedMode('PAID')}
                  className={`w-full text-left rounded-2xl border-2 p-3.5 transition ${
                    effectiveMode === 'PAID'
                      ? 'border-[#1570EF] bg-[#1570EF]/10 shadow-sm'
                      : 'border-white/10 bg-white/[0.03] hover:border-white/25'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="space-y-0.5">
                      <div className="flex items-center gap-1.5">
                        <span className="font-display text-sm font-extrabold text-white">
                          Ad-Free Premium Pass
                        </span>
                        <span className="rounded-full bg-[#1570EF] px-2 py-0.5 text-[10px] font-extrabold text-white">
                          NO ADS
                        </span>
                      </div>
                      <p className="text-[11.5px] text-slate-400">
                        Zero ads on course entry, videos &amp; offline downloads
                      </p>
                    </div>
                    <div className="text-right shrink-0">
                      <div className="flex items-baseline justify-end gap-1.5">
                        <span className="text-xs text-slate-400 line-through">
                          {formatPrice(origPaidCents)}
                        </span>
                        <span className="font-display text-base font-extrabold text-[#1570EF]">
                          {formatPrice(basePaidCents)}
                        </span>
                      </div>
                      <span className="inline-block rounded bg-emerald-500/20 px-1.5 py-0.5 text-[9.5px] font-extrabold text-emerald-400">
                        {discountPct}% OFF
                      </span>
                    </div>
                  </div>
                </button>

                {/* Option 3: Free Enrollment (With Ads) */}
                {!isUpgradingFromFree ? (
                  <button
                    type="button"
                    onClick={() => setSelectedMode('FREE')}
                    className={`w-full text-left rounded-2xl border-2 p-3.5 transition ${
                      effectiveMode === 'FREE'
                        ? 'border-emerald-500 bg-emerald-500/10 shadow-sm'
                        : 'border-white/10 bg-white/[0.03] hover:border-white/25'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="space-y-0.5">
                        <div className="flex items-center gap-1.5">
                          <span className="font-display text-sm font-extrabold text-white">
                            Free Enrollment
                          </span>
                          <span className="rounded-full bg-amber-500/20 border border-amber-400/30 px-2 py-0.5 text-[10px] font-bold text-amber-400">
                            WITH ADS
                          </span>
                        </div>
                        <p className="text-[11.5px] text-slate-400">
                          Unlock all videos &amp; notes for free (supported by short ads)
                        </p>
                      </div>
                      <span className="font-display text-base font-extrabold text-emerald-500 shrink-0">
                        ৳0
                      </span>
                    </div>
                  </button>
                ) : (
                  <div className="rounded-2xl border border-amber-500/25 bg-amber-500/10 px-3.5 py-2.5 text-[11.5px] text-amber-300">
                    Current Plan:{' '}
                    <span className="font-bold">
                      {course.trialActive
                        ? `7-Day Free Trial (Ad-Free · ${Math.max(1, Math.ceil((course.trialRemainingSec || 86400) / 86400))}d left)`
                        : 'Free Enrollment (With Ads)'}
                    </span>
                    . Complete TK payment below for lifetime Ad-Free access.
                  </div>
                )}
              </div>
            )}

            {/* Optional Coupon Toggle when Paid Mode is selected */}
            {!alreadyPaidAdFree && effectiveMode === 'PAID' && (
              <div className="rounded-2xl border border-white/10 bg-[#080d22] p-3.5 space-y-2.5">
                <button
                  type="button"
                  onClick={() => setCouponOpen((v) => !v)}
                  className="flex w-full items-center justify-between text-xs font-semibold text-slate-200"
                >
                  <span className="flex items-center gap-1.5">
                    <Tag className="h-3.5 w-3.5 text-violet-400" />
                    Have a coupon code? (Optional)
                  </span>
                  {couponOpen ? (
                    <ChevronUp className="h-4 w-4 text-slate-400" />
                  ) : (
                    <ChevronDown className="h-4 w-4 text-slate-400" />
                  )}
                </button>

                {couponOpen && (
                  <div className="space-y-2 pt-1">
                    <div className="flex gap-2">
                      <input
                        value={couponInput}
                        onChange={(e) => setCouponInput(e.target.value.toUpperCase())}
                        placeholder="Enter coupon"
                        className="flex-1 rounded-xl border border-slate-700 bg-[#11192E] px-3 py-2 text-xs text-white placeholder-slate-400 outline-none focus:border-indigo-500"
                      />
                      <button
                        type="button"
                        onClick={handleApplyCoupon}
                        disabled={couponApplying || !couponInput.trim()}
                        className="rounded-xl bg-[#1570EF] px-3.5 py-2 text-xs font-bold text-white disabled:opacity-50"
                      >
                        {couponApplying ? '...' : 'Apply'}
                      </button>
                    </div>
                    {couponError && <p className="text-xs text-rose-500">{couponError}</p>}
                    {couponResult && (
                      <p className="text-xs font-semibold text-emerald-500">
                        Coupon {couponResult.code} applied (−{formatPrice(couponResult.discountCents)})
                      </p>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* Price Breakdown */}
            <div className="rounded-2xl border border-white/10 bg-[#080d22] p-4 space-y-2.5 text-xs sm:text-sm">
              <div className="flex items-center justify-between text-slate-300">
                <span>
                  {effectiveMode === 'TRIAL'
                    ? '7-Day Free Trial (No Ads · Mobile App)'
                    : effectiveMode === 'FREE'
                    ? 'Free Enrollment (With Ads)'
                    : 'Ad-Free Course Pass'}
                </span>
                <span className="font-semibold text-white">
                  {effectiveMode === 'PAID' ? formatPrice(basePaidCents) : '৳0'}
                </span>
              </div>

              {effectiveMode === 'PAID' && couponResult && couponResult.discountCents > 0 && (
                <div className="flex items-center justify-between text-emerald-500 font-medium">
                  <span>Discount ({couponResult.code})</span>
                  <span>−{formatPrice(couponResult.discountCents)}</span>
                </div>
              )}

              <div className="border-t border-white/10 pt-2.5 flex items-center justify-between">
                <span className="font-bold text-white">Total Payable</span>
                <span className="font-display text-2xl font-extrabold text-emerald-500">
                  {payableCents <= 0 ? '৳0' : formatPrice(payableCents)}
                </span>
              </div>
            </div>

            {enrollError && (
              <p className="text-xs font-semibold text-rose-500 text-center">{enrollError}</p>
            )}

            {alreadyPaidAdFree ? (
              <Link
                to={`/courses/${course.slug}`}
                className="learnix-gradient-btn flex w-full items-center justify-center gap-2 rounded-2xl py-3.5 text-sm font-bold text-white"
              >
                <Play className="h-4 w-4 fill-current" />
                Go to Ad-Free Classes
              </Link>
            ) : (
              <button
                type="button"
                onClick={handleCheckout}
                disabled={enrolling}
                className={`flex w-full items-center justify-center gap-2 rounded-2xl py-4 text-sm sm:text-base font-extrabold text-white shadow-lg transition disabled:opacity-60 ${
                  effectiveMode === 'FREE'
                    ? 'bg-emerald-600 hover:bg-emerald-700'
                    : effectiveMode === 'TRIAL'
                    ? 'bg-violet-600 hover:bg-violet-700'
                    : 'learnix-gradient-btn'
                }`}
              >
                {enrolling ? (
                  <>
                    <span className="h-4 w-4 animate-spin rounded-full border-2 border-white border-t-transparent" />
                    <span>Processing...</span>
                  </>
                ) : effectiveMode === 'TRIAL' ? (
                  <>
                    <Smartphone className="h-4 w-4" />
                    <span>Start 7-Day Free Trial in App · ৳0</span>
                  </>
                ) : effectiveMode === 'FREE' ? (
                  <>
                    <Zap className="h-4 w-4 fill-current" />
                    <span>Enroll Free (With Ads) · ৳0</span>
                  </>
                ) : isUpgradingFromFree ? (
                  <>
                    <Sparkles className="h-4 w-4" />
                    <span>Upgrade to Ad-Free · {formatPrice(payableCents)}</span>
                  </>
                ) : (
                  <>
                    <ShieldCheck className="h-4 w-4" />
                    <span>Buy Ad-Free · {formatPrice(payableCents)}</span>
                  </>
                )}
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
