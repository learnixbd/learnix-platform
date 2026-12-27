import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams, Link } from 'react-router-dom';
import {
  ArrowLeft,
  Award,
  Briefcase,
  Check,
  CheckCircle2,
  Copy,
  FileText,
  Play,
  ShieldCheck,
  Tag,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { apiFetch, resolveApiUrl } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { useLearnixTheme } from '../lib/theme';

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
  enrollmentCount?: number;
  subjects?: Array<{ id: string; name: string }>;
  chapters?: Array<{ id: string; title: string }>;
  isEnrolled: boolean;
}

interface WalletSummaryResponse {
  balanceCents: number;
  balanceTk: number;
  referralCode: string;
  referralRewardTk: number;
  verifiedPhone: string | null;
  paymentGateways: {
    bkashNumber: string;
    nagadNumber: string;
  };
}

function formatTakaNumber(cents: number): string {
  const tk = Math.max(0, Math.round(cents / 100));
  return tk.toLocaleString('en-IN');
}

function computeOfferDeadlineMs(seedStr: string): number {
  let hash = 2166136261;
  for (let i = 0; i < seedStr.length; i += 1) {
    hash ^= seedStr.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const cycleMs = 10 * 24 * 60 * 60 * 1000;
  const offsetMs = (Math.abs(hash) % (6 * 24 * 60 * 60 * 1000)) + 3 * 24 * 60 * 60 * 1000;
  const now = Date.now();
  const bucketStart = Math.floor(now / cycleMs) * cycleMs;
  let target = bucketStart + offsetMs;
  if (target - now < 6 * 60 * 60 * 1000) {
    target += cycleMs;
  }
  return target;
}

function BkashBrandIcon() {
  return (
    <svg viewBox="0 0 36 36" className="h-6 w-6" fill="none" aria-hidden="true">
      <path d="M15.8 6.2L26.9 12.1L21.3 20.8L15.8 6.2Z" fill="#E2136E" />
      <path d="M15.8 6.2L10.7 18.6L21.3 20.8L15.8 6.2Z" fill="#C10E5C" />
      <path d="M26.9 12.1L31.4 13.7L25.4 18.1L26.9 12.1Z" fill="#F03284" />
      <path d="M10.7 18.6L21.3 20.8L13.9 29.8L10.7 18.6Z" fill="#E2136E" />
      <path d="M10.7 18.6L5.2 22.9L12.1 24.4L10.7 18.6Z" fill="#A50B4E" />
    </svg>
  );
}

function NagadBrandIcon() {
  return (
    <svg viewBox="0 0 36 36" className="h-6 w-6" fill="none" aria-hidden="true">
      <circle cx="18" cy="19" r="10.5" stroke="#F7941D" strokeWidth="3.2" />
      <path
        d="M15.2 7.5C17.4 4.8 21.6 5.2 23.1 8.4C20.5 8.1 18.6 9.3 17.6 11.4C16.9 9.7 16.2 8.5 15.2 7.5Z"
        fill="#ED1C24"
      />
      <path
        d="M13.5 23.2V14.8L22.5 23.2V14.8"
        stroke="#ED1C24"
        strokeWidth="2.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function SelectedRadioCheck() {
  return (
    <span
      className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-white shadow-xs"
      style={{ backgroundColor: '#0077C8' }}
    >
      <Check className="h-3 w-3 stroke-[3]" />
    </span>
  );
}

export const CourseEnrollPage: React.FC = () => {
  const { slug } = useParams<{ slug: string }>();
  const navigate = useNavigate();
  const { user } = useAuth();
  const [theme] = useLearnixTheme();
  const isDark = theme === 'dark';

  const [course, setCourse] = useState<EnrollCourseDetail | null>(null);
  const [wallet, setWallet] = useState<WalletSummaryResponse | null>(null);
  const [loading, setLoading] = useState(true);

  const [gatewayMethod, setGatewayMethod] = useState<'BKASH' | 'NAGAD'>('BKASH');
  const [useWalletBalance, setUseWalletBalance] = useState(false);
  const [payerPhone, setPayerPhone] = useState('');
  const [transactionId, setTransactionId] = useState('');
  const [copiedMerchant, setCopiedMerchant] = useState(false);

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
  const [enrollSuccess, setEnrollSuccess] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    window.scrollTo(0, 0);
  }, [slug]);

  useEffect(() => {
    const id = window.setInterval(() => {
      setNowMs(Date.now());
    }, 1000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    if (!slug) return;
    let active = true;
    setLoading(true);

    Promise.all([
      apiFetch<{ course: EnrollCourseDetail }>(`/courses/${slug}`),
      user ? apiFetch<WalletSummaryResponse>('/wallet/summary').catch(() => null) : Promise.resolve(null),
    ])
      .then(([courseRes, walletRes]) => {
        if (!active) return;
        if (courseRes.course.isEnrolled) {
          navigate(`/courses/${courseRes.course.slug}`, { replace: true });
          return;
        }
        setCourse(courseRes.course);
        if (walletRes) {
          setWallet(walletRes);
          if (walletRes.balanceCents > 0) {
            setUseWalletBalance(true);
          }
          if (walletRes.verifiedPhone) {
            setPayerPhone(walletRes.verifiedPhone);
          }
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
  }, [slug, navigate, user]);

  const offerDeadlineMs = useMemo(
    () => computeOfferDeadlineMs(course?.id || slug || 'learnix-offer'),
    [course?.id, slug]
  );

  const countdown = useMemo(() => {
    const diffSec = Math.max(0, Math.floor((offerDeadlineMs - nowMs) / 1000));
    const days = Math.floor(diffSec / 86400);
    const hrs = Math.floor((diffSec % 86400) / 3600);
    const min = Math.floor((diffSec % 3600) / 60);
    const sec = diffSec % 60;
    return {
      days: String(days).padStart(2, '0'),
      hrs: String(hrs).padStart(2, '0'),
      min: String(min).padStart(2, '0'),
      sec: String(sec).padStart(2, '0'),
    };
  }, [offerDeadlineMs, nowMs]);

  const handleApplyCoupon = async () => {
    if (!course || !couponInput.trim()) return;
    if (!user) {
      navigate(`/login?redirect=${encodeURIComponent(`/enroll/${course.slug}`)}`);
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

  if (loading || !course) {
    return (
      <div className="mx-auto max-w-5xl px-4 py-8 space-y-5">
        <div className="h-9 w-28 rounded-xl skeleton-shimmer" />
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-7 space-y-4">
            <div className="aspect-video w-full rounded-2xl skeleton-shimmer" />
            <div className="h-44 w-full rounded-2xl skeleton-shimmer" />
          </div>
          <div className="lg:col-span-5 h-96 rounded-2xl skeleton-shimmer" />
        </div>
      </div>
    );
  }

  const basePaidCents =
    typeof course.paidPriceCents === 'number'
      ? course.paidPriceCents
      : typeof course.priceCents === 'number'
        ? course.priceCents
        : 49900;

  const origPaidCents =
    course.originalCents && course.originalCents > basePaidCents
      ? course.originalCents
      : basePaidCents > 0
        ? Math.max(basePaidCents + 10000, Math.ceil((basePaidCents * 2) / 10000) * 10000)
        : 0;

  const afterCouponCents = couponResult ? couponResult.finalCents : basePaidCents;
  const totalSavingsCents = Math.max(0, origPaidCents - afterCouponCents);
  const effectiveDiscountPct =
    origPaidCents > afterCouponCents
      ? Math.max(
          1,
          Math.min(99, Math.round(((origPaidCents - afterCouponCents) / origPaidCents) * 100))
        )
      : course.discountPercent || 0;

  const availableWalletCents = Math.max(0, wallet?.balanceCents || 0);
  const walletDeductCents =
    useWalletBalance && availableWalletCents > 0
      ? Math.min(availableWalletCents, afterCouponCents)
      : 0;
  const remainingGatewayCents = Math.max(0, afterCouponCents - walletDeductCents);
  const remainingGatewayTk = Math.ceil(remainingGatewayCents / 100);

  const subjectCount = course.subjects?.length || 0;
  const chapterCount = course.chapters?.length || 0;
  const isCombo = subjectCount > 1;
  const feeLabelUpper = isCombo ? 'COMBO FEE' : 'COURSE FEE';
  const feeLabelTitle = isCombo ? 'Combo Fee' : 'Course Fee';

  const moduleCountValue =
    subjectCount > 0
      ? subjectCount
      : chapterCount > 0
        ? chapterCount
        : Math.max(1, course.totalLessons);
  const moduleCountLabel =
    subjectCount > 0
      ? subjectCount === 1
        ? 'Subject'
        : 'Courses'
      : chapterCount > 0
        ? chapterCount === 1
          ? 'Chapter'
          : 'Chapters'
        : 'Classes';

  const enrolledStudentsCount = Math.max(0, course.enrollmentCount || 0);
  const studentsStatText =
    enrolledStudentsCount > 0 ? `${enrolledStudentsCount.toLocaleString('en-IN')}+` : 'Active';

  const merchantNumber =
    gatewayMethod === 'BKASH'
      ? wallet?.paymentGateways.bkashNumber || '01700-000000'
      : wallet?.paymentGateways.nagadNumber || '01800-000000';

  const handleCopyMerchant = async () => {
    try {
      await navigator.clipboard.writeText(merchantNumber.replace(/[^0-9]/g, ''));
      setCopiedMerchant(true);
      window.setTimeout(() => setCopiedMerchant(false), 1800);
    } catch {
      // ignore clipboard restrictions
    }
  };

  const handleCheckout = async () => {
    if (!user) {
      navigate(`/login?redirect=${encodeURIComponent(`/enroll/${course.slug}`)}`);
      return;
    }

    if (remainingGatewayCents > 0) {
      if (!payerPhone.trim() || payerPhone.replace(/\D+/g, '').length < 11) {
        setEnrollError(
          `Enter a valid 11-digit ${gatewayMethod === 'BKASH' ? 'bKash' : 'Nagad'} number (01XXXXXXXXX).`
        );
        return;
      }
      if (!transactionId.trim() || transactionId.trim().length < 6) {
        setEnrollError(
          `Enter a valid ${gatewayMethod === 'BKASH' ? 'bKash' : 'Nagad'} Transaction ID (TrxID).`
        );
        return;
      }
    }

    setEnrolling(true);
    setEnrollError('');
    try {
      await apiFetch('/coupons/checkout', {
        method: 'POST',
        body: JSON.stringify({
          courseId: course.id,
          couponCode: couponResult?.code || undefined,
          useWalletBalance,
          paymentMethod: remainingGatewayCents === 0 ? 'WALLET' : gatewayMethod,
          payerPhone: remainingGatewayCents > 0 ? payerPhone.trim() : undefined,
          transactionId: remainingGatewayCents > 0 ? transactionId.trim() : undefined,
        }),
      });
      setEnrollSuccess(true);
      window.setTimeout(() => {
        navigate(`/courses/${course.slug}`, { replace: true });
      }, 1100);
    } catch (err) {
      setEnrollError(err instanceof Error ? err.message : 'Could not complete course purchase');
      setEnrolling(false);
    }
  };

  const surfaceCardClass = isDark
    ? 'rounded-[22px] border border-white/[0.09] bg-[#0D1425] shadow-[0_18px_42px_-16px_rgba(0,0,0,0.7)]'
    : 'rounded-[22px] border border-slate-200/85 bg-white shadow-[0_10px_30px_-12px_rgba(15,23,42,0.08)]';

  const sectionLabelClass = isDark
    ? 'text-[11px] font-extrabold uppercase tracking-[0.08em] text-slate-400'
    : 'text-[11px] font-extrabold uppercase tracking-[0.08em] text-[#64748B]';

  return (
    <div
      className={`min-h-[calc(100vh-4rem)] pb-24 transition-colors ${
        isDark ? 'bg-[#060918] text-slate-100' : 'bg-[#F8FAFC] text-[#0F172A]'
      }`}
    >
      <div className="mx-auto max-w-[480px] lg:max-w-5xl px-4 pt-5 sm:px-6 lg:px-8 animate-learnix-pop">
        {/* Top Navigation Row */}
        <div className="mb-4 flex items-center justify-between">
          <button
            type="button"
            onClick={() => navigate(-1)}
            className={`inline-flex items-center gap-2 rounded-xl border px-3.5 py-2 text-xs sm:text-sm font-bold transition-colors cursor-pointer ${
              isDark
                ? 'border-white/10 bg-[#0D1425] text-slate-200 hover:bg-[#151F38]'
                : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-100 shadow-2xs'
            }`}
          >
            <ArrowLeft className="h-4 w-4" />
            <span>Back</span>
          </button>

          <span
            className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-[11px] font-extrabold ${
              isDark
                ? 'border-sky-400/25 bg-sky-500/12 text-sky-300'
                : 'border-[#BAE6FD] bg-[#EFF8FF] text-[#0284C7]'
            }`}
          >
            <ShieldCheck className="h-3.5 w-3.5" />
            <span>Secure Instant Enrollment</span>
          </span>
        </div>

        {enrollSuccess ? (
          <div className={`${surfaceCardClass} p-8 sm:p-12 text-center space-y-4 mt-4`}>
            <div
              className="mx-auto flex h-20 w-20 items-center justify-center rounded-full shadow-lg"
              style={{ backgroundColor: '#059669', color: '#FFFFFF' }}
            >
              <CheckCircle2 className="h-11 w-11" />
            </div>
            <h1
              className={`font-display text-2xl sm:text-3xl font-extrabold ${
                isDark ? 'text-white' : 'text-[#0F172A]'
              }`}
            >
              Course Unlocked Successfully!
            </h1>
            <p className={`text-sm max-w-md mx-auto ${isDark ? 'text-slate-400' : 'text-slate-600'}`}>
              <span className={`font-bold ${isDark ? 'text-white' : 'text-slate-900'}`}>
                {course.title}
              </span>{' '}
              is now active on your account with all HD classes, chapter notes, and model exams.
            </p>
            <div className="pt-2">
              <Link
                to={`/courses/${course.slug}`}
                className="inline-flex items-center gap-2 rounded-xl px-6 py-3 text-sm font-extrabold text-white shadow-md"
                style={{ backgroundColor: '#0077C8' }}
              >
                <Play className="h-4 w-4 fill-current" />
                <span>Start Learning Now</span>
              </Link>
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 lg:gap-7 items-start">
            {/* Left / Top Column: Clean Course Banner + Title + Fee & Savings Breakdown Card */}
            <div className="lg:col-span-7 space-y-4">
              {/* Clean Unobstructed 16:9 Course Cover Banner */}
              <div
                className={`overflow-hidden rounded-2xl border ${
                  isDark
                    ? 'border-white/10 bg-[#0D1425] shadow-[0_14px_34px_-12px_rgba(0,0,0,0.65)]'
                    : 'border-slate-200/80 bg-white shadow-sm'
                }`}
              >
                <div className="aspect-video w-full overflow-hidden bg-slate-900">
                  <img
                    src={resolveApiUrl(course.coverUrl || course.thumbnailUrl)}
                    alt={course.title}
                    className="h-full w-full object-cover"
                    loading="eager"
                    fetchPriority="high"
                  />
                </div>
              </div>

              {/* Bold Course Title Below Banner */}
              <h1
                className={`font-display text-[21px] sm:text-[25px] font-extrabold tracking-tight leading-snug px-0.5 ${
                  isDark ? 'text-white' : 'text-[#0F172A]'
                }`}
              >
                {course.title}
              </h1>

              {/* Primary Fee, Discount Pill, Total Savings & Stats Card */}
              <div className={`${surfaceCardClass} p-5 sm:p-6 space-y-4`}>
                <div className="flex items-start justify-between gap-3">
                  <div className="space-y-1.5">
                    <p className={sectionLabelClass}>{feeLabelUpper}</p>
                    <div className="flex items-baseline gap-2.5 flex-wrap">
                      <span
                        className="font-display text-[32px] sm:text-[36px] font-extrabold leading-none tracking-tight"
                        style={{ color: isDark ? '#38BDF8' : '#0077C8' }}
                      >
                        ৳{formatTakaNumber(afterCouponCents)}
                      </span>
                      {origPaidCents > afterCouponCents && (
                        <span
                          className={`text-base sm:text-[17px] font-bold line-through ${
                            isDark ? 'text-slate-500' : 'text-[#94A3B8]'
                          }`}
                        >
                          ৳{formatTakaNumber(origPaidCents)}
                        </span>
                      )}
                    </div>
                  </div>

                  {effectiveDiscountPct > 0 && (
                    <span
                      className={`mt-1 inline-flex shrink-0 items-center rounded-xl border px-3.5 py-1.5 text-xs font-extrabold ${
                        isDark
                          ? 'border-emerald-400/30 bg-emerald-500/15 text-emerald-300'
                          : 'border-[#A7F3D0] bg-[#ECFDF5] text-[#059669]'
                      }`}
                    >
                      {effectiveDiscountPct}% OFF
                    </span>
                  )}
                </div>

                {/* Total Savings Pill */}
                {totalSavingsCents > 0 && (
                  <div>
                    <span
                      className={`inline-flex items-center gap-2 rounded-xl px-3.5 py-2 text-xs sm:text-[13px] font-extrabold ${
                        isDark
                          ? 'bg-emerald-500/12 text-emerald-300'
                          : 'bg-[#ECFDF5] text-[#059669]'
                      }`}
                    >
                      <Wallet className="h-3.5 w-3.5 shrink-0" />
                      <span>
                        {isCombo ? 'Total Bundle Savings' : 'Total Savings'}: ৳
                        {formatTakaNumber(totalSavingsCents)}
                      </span>
                    </span>
                  </div>
                )}

                <div
                  className={`border-t pt-4 grid grid-cols-2 gap-4 ${
                    isDark ? 'border-white/[0.08]' : 'border-slate-100'
                  }`}
                >
                  {/* Students Metric */}
                  <div className="flex items-center gap-3 min-w-0">
                    <span
                      className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${
                        isDark
                          ? 'bg-sky-500/15 text-sky-300'
                          : 'bg-[#E0F2FE] text-[#0077C8]'
                      }`}
                    >
                      <Users className="h-5 w-5" />
                    </span>
                    <div className="min-w-0">
                      <p
                        className="font-display text-sm sm:text-[15px] font-extrabold truncate"
                        style={{ color: isDark ? '#38BDF8' : '#0077C8' }}
                      >
                        {studentsStatText}
                      </p>
                      <p className={`text-[11.5px] font-medium ${isDark ? 'text-slate-400' : 'text-[#64748B]'}`}>
                        Students
                      </p>
                    </div>
                  </div>

                  {/* Courses / Chapters Metric */}
                  <div className="flex items-center gap-3 min-w-0">
                    <span
                      className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${
                        isDark
                          ? 'bg-emerald-500/15 text-emerald-300'
                          : 'bg-[#ECFDF5] text-[#059669]'
                      }`}
                    >
                      <Briefcase className="h-5 w-5" />
                    </span>
                    <div className="min-w-0">
                      <p
                        className={`font-display text-sm sm:text-[15px] font-extrabold truncate ${
                          isDark ? 'text-white' : 'text-[#0F172A]'
                        }`}
                      >
                        {moduleCountValue}
                      </p>
                      <p className={`text-[11.5px] font-medium ${isDark ? 'text-slate-400' : 'text-[#64748B]'}`}>
                        {moduleCountLabel}
                      </p>
                    </div>
                  </div>
                </div>
              </div>

              {/* Desktop Course Highlights Strip */}
              <div className={`hidden lg:grid grid-cols-2 gap-3 ${surfaceCardClass} p-5`}>
                {[
                  { icon: Play, label: `${course.totalLessons} Full HD Video Lectures` },
                  { icon: FileText, label: 'Chapter Lecture Sheets & Notes' },
                  { icon: Award, label: 'Live MCQ Exams & Leaderboard' },
                  { icon: ShieldCheck, label: 'Instant Ad-Free Full Access' },
                ].map((feat, idx) => {
                  const Icon = feat.icon;
                  return (
                    <div
                      key={idx}
                      className={`flex items-center gap-2.5 rounded-xl border px-3.5 py-2.5 text-xs font-semibold ${
                        isDark
                          ? 'border-white/[0.07] bg-white/[0.025] text-slate-200'
                          : 'border-slate-100 bg-slate-50/90 text-slate-700'
                      }`}
                    >
                      <Icon
                        className="h-4 w-4 shrink-0"
                        style={{ color: isDark ? '#38BDF8' : '#0077C8' }}
                      />
                      <span>{feat.label}</span>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Right / Bottom Column: Countdown Timer + Coupon Code + Payment Method + Fee Bar + Pay CTA */}
            <div className="lg:col-span-5 lg:sticky lg:top-20 space-y-4">
              {/* Discount Offer Ends In Countdown Banner */}
              {effectiveDiscountPct > 0 && (
                <div
                  className={`rounded-2xl border px-4 py-4 text-center ${
                    isDark
                      ? 'border-amber-400/25 bg-amber-500/[0.11]'
                      : 'border-[#FDE68A] bg-[#FEF3C7]/90'
                  }`}
                >
                  <p
                    className={`text-[11px] font-extrabold uppercase tracking-[0.09em] ${
                      isDark ? 'text-amber-300' : 'text-[#92400E]'
                    }`}
                  >
                    DISCOUNT OFFER ENDS IN
                  </p>
                  <div className="mt-3 flex items-center justify-center gap-2.5 sm:gap-3">
                    {[
                      { val: countdown.days, unit: 'DAYS' },
                      { val: countdown.hrs, unit: 'HRS' },
                      { val: countdown.min, unit: 'MIN' },
                      { val: countdown.sec, unit: 'SEC' },
                    ].map((box) => (
                      <div
                        key={box.unit}
                        className={`w-[58px] sm:w-[64px] rounded-xl border py-2 px-1 shadow-2xs ${
                          isDark
                            ? 'border-amber-400/20 bg-[#10172A]'
                            : 'border-amber-200/80 bg-white'
                        }`}
                      >
                        <span
                          className={`block font-display text-lg sm:text-xl font-extrabold leading-tight tabular-nums ${
                            isDark ? 'text-amber-300' : 'text-[#92400E]'
                          }`}
                        >
                          {box.val}
                        </span>
                        <span
                          className={`mt-0.5 block text-[9px] font-extrabold uppercase tracking-wider ${
                            isDark ? 'text-amber-200/70' : 'text-[#B45309]/80'
                          }`}
                        >
                          {box.unit}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Checkout Controls Card */}
              <div className={`${surfaceCardClass} p-5 space-y-5`}>
                {/* COUPON CODE */}
                <div className="space-y-2">
                  <p className={sectionLabelClass}>COUPON CODE</p>

                  {!couponOpen && !couponResult ? (
                    <button
                      type="button"
                      onClick={() => setCouponOpen(true)}
                      className={`flex h-12 w-full items-center justify-center gap-2 rounded-xl border text-[13.5px] font-bold transition-colors cursor-pointer ${
                        isDark
                          ? 'border-sky-400/25 bg-sky-500/10 text-sky-300 hover:bg-sky-500/16'
                          : 'border-[#BAE6FD] bg-[#EFF8FF] text-[#0077C8] hover:bg-[#E0F2FE]'
                      }`}
                    >
                      <Tag className="h-4 w-4" />
                      <span>Have a coupon code?</span>
                    </button>
                  ) : (
                    <div className="space-y-2">
                      <div className="flex items-center gap-2.5">
                        <input
                          type="text"
                          value={couponInput}
                          onChange={(e) => setCouponInput(e.target.value.toUpperCase())}
                          placeholder="Enter code"
                          className={`h-12 flex-1 rounded-xl border px-4 text-sm font-semibold uppercase outline-none transition-colors ${
                            isDark
                              ? 'border-white/15 bg-[#090E1C] text-white placeholder-slate-500 focus:border-sky-400'
                              : 'border-slate-200 bg-white text-slate-900 placeholder-slate-400 focus:border-[#0077C8]'
                          }`}
                        />
                        <button
                          type="button"
                          disabled={couponApplying || !couponInput.trim()}
                          onClick={handleApplyCoupon}
                          className="h-12 shrink-0 rounded-xl px-6 text-sm font-extrabold text-white shadow-xs transition-all hover:brightness-105 active:scale-[0.98] disabled:opacity-55 cursor-pointer"
                          style={{ backgroundColor: '#0077C8' }}
                        >
                          {couponApplying ? '...' : 'Apply'}
                        </button>
                      </div>

                      {couponError && (
                        <p className="text-xs font-semibold text-rose-500">{couponError}</p>
                      )}

                      {couponResult && (
                        <div
                          className={`flex items-center justify-between rounded-xl px-3 py-2 text-xs font-bold ${
                            isDark
                              ? 'bg-emerald-500/15 text-emerald-300'
                              : 'bg-[#ECFDF5] text-[#059669]'
                          }`}
                        >
                          <span>
                            Code {couponResult.code} applied (Saved ৳
                            {formatTakaNumber(couponResult.discountCents)})
                          </span>
                          <button
                            type="button"
                            onClick={() => {
                              setCouponResult(null);
                              setCouponInput('');
                              setCouponError('');
                            }}
                            aria-label="Remove coupon"
                            className="p-0.5 opacity-80 hover:opacity-100 cursor-pointer"
                          >
                            <X className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      )}
                    </div>
                  )}
                </div>

                {/* PAYMENT METHOD */}
                <div className="space-y-2.5">
                  <p className={sectionLabelClass}>PAYMENT METHOD</p>

                  {/* Row 1: bKash & Nagad Cards */}
                  <div className="grid grid-cols-2 gap-2.5">
                    {(['BKASH', 'NAGAD'] as const).map((method) => {
                      const isSelected =
                        remainingGatewayCents > 0 && gatewayMethod === method;
                      const label = method === 'BKASH' ? 'bKash' : 'Nagad';
                      return (
                        <button
                          key={method}
                          type="button"
                          onClick={() => {
                            setGatewayMethod(method);
                            if (remainingGatewayCents === 0 && availableWalletCents > 0) {
                              setUseWalletBalance(false);
                            }
                          }}
                          className={`flex h-[54px] items-center justify-between gap-2 rounded-2xl px-3 transition-all cursor-pointer ${
                            isSelected
                              ? isDark
                                ? 'border-2 border-[#38BDF8] bg-sky-500/15'
                                : 'border-2 border-[#0077C8] bg-[#EFF8FF]'
                              : isDark
                                ? 'border border-white/10 bg-[#11182B] hover:bg-[#17213A]'
                                : 'border border-slate-200 bg-[#F8FAFC] hover:bg-slate-100'
                          }`}
                        >
                          <span className="flex items-center gap-2.5 min-w-0">
                            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-white shadow-2xs border border-slate-100">
                              {method === 'BKASH' ? <BkashBrandIcon /> : <NagadBrandIcon />}
                            </span>
                            <span
                              className={`text-[13.5px] font-extrabold truncate ${
                                isSelected
                                  ? isDark
                                    ? 'text-sky-300'
                                    : 'text-[#0077C8]'
                                  : isDark
                                    ? 'text-slate-200'
                                    : 'text-[#1E293B]'
                              }`}
                            >
                              {label}
                            </span>
                          </span>

                          {isSelected && <SelectedRadioCheck />}
                        </button>
                      );
                    })}
                  </div>

                  {/* Row 2: Full-Width Profile / Referral Balance Option */}
                  <button
                    type="button"
                    onClick={() => {
                      if (availableWalletCents > 0) {
                        setUseWalletBalance((prev) => !prev);
                      } else {
                        navigate('/dashboard?tab=wallet');
                      }
                    }}
                    className={`flex h-[52px] w-full items-center justify-between gap-3 rounded-2xl px-3.5 transition-all cursor-pointer ${
                      walletDeductCents > 0
                        ? isDark
                          ? 'border-2 border-[#38BDF8] bg-sky-500/15'
                          : 'border-2 border-[#0077C8] bg-[#EFF8FF]'
                        : isDark
                          ? 'border border-white/10 bg-[#11182B] hover:bg-[#17213A]'
                          : 'border border-slate-200 bg-[#F8FAFC] hover:bg-slate-100'
                    }`}
                  >
                    <span className="flex items-center gap-2.5 min-w-0">
                      <span
                        className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${
                          isDark ? 'bg-white/10 text-sky-300' : 'bg-white text-[#0077C8] shadow-2xs border border-slate-100'
                        }`}
                      >
                        <Wallet className="h-4 w-4" />
                      </span>
                      <span
                        className={`text-[13.5px] font-extrabold truncate ${
                          isDark ? 'text-slate-100' : 'text-[#1E293B]'
                        }`}
                      >
                        Profile Balance (৳{wallet?.balanceTk ?? 0})
                      </span>
                    </span>

                    {walletDeductCents > 0 ? (
                      <span className="flex items-center gap-2 shrink-0">
                        <span
                          className={`text-xs font-extrabold ${
                            isDark ? 'text-sky-300' : 'text-[#0077C8]'
                          }`}
                        >
                          -৳{formatTakaNumber(walletDeductCents)}
                        </span>
                        <SelectedRadioCheck />
                      </span>
                    ) : (
                      <span
                        className={`text-[11px] font-bold shrink-0 ${
                          isDark ? 'text-slate-400' : 'text-slate-500'
                        }`}
                      >
                        {availableWalletCents > 0 ? 'Tap to apply' : 'Refer +৳50'}
                      </span>
                    )}
                  </button>

                  {/* Clean Gateway Verification Inputs when payable amount > 0 */}
                  {remainingGatewayCents > 0 && (
                    <div
                      className={`mt-2.5 rounded-2xl border p-3.5 space-y-2.5 ${
                        isDark
                          ? 'border-white/10 bg-[#090E1C]'
                          : 'border-slate-200/80 bg-[#F8FAFC]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className={`font-semibold ${isDark ? 'text-slate-300' : 'text-slate-600'}`}>
                          Send <strong>৳{remainingGatewayTk.toLocaleString('en-IN')}</strong> to{' '}
                          {gatewayMethod === 'BKASH' ? 'bKash' : 'Nagad'}:
                        </span>
                        <button
                          type="button"
                          onClick={handleCopyMerchant}
                          className="inline-flex items-center gap-1 font-extrabold cursor-pointer"
                          style={{ color: isDark ? '#38BDF8' : '#0077C8' }}
                        >
                          <span>{merchantNumber}</span>
                          {copiedMerchant ? (
                            <Check className="h-3.5 w-3.5 text-emerald-500" />
                          ) : (
                            <Copy className="h-3.5 w-3.5" />
                          )}
                        </button>
                      </div>

                      <input
                        type="tel"
                        value={payerPhone}
                        onChange={(e) => setPayerPhone(e.target.value)}
                        placeholder={`Your ${gatewayMethod === 'BKASH' ? 'bKash' : 'Nagad'} Number (01XXXXXXXXX)`}
                        className={`h-11 w-full rounded-xl border px-3.5 text-xs sm:text-[13px] font-semibold outline-none transition-colors ${
                          isDark
                            ? 'border-white/12 bg-[#10172A] text-white placeholder-slate-500 focus:border-sky-400'
                            : 'border-slate-200 bg-white text-slate-900 placeholder-slate-400 focus:border-[#0077C8]'
                        }`}
                      />

                      <input
                        type="text"
                        value={transactionId}
                        onChange={(e) => setTransactionId(e.target.value.toUpperCase())}
                        placeholder="Transaction ID (TrxID)"
                        className={`h-11 w-full rounded-xl border px-3.5 text-xs sm:text-[13px] font-bold uppercase outline-none transition-colors ${
                          isDark
                            ? 'border-white/12 bg-[#10172A] text-white placeholder-slate-500 focus:border-sky-400'
                            : 'border-slate-200 bg-white text-slate-900 placeholder-slate-400 focus:border-[#0077C8]'
                        }`}
                      />
                    </div>
                  )}
                </div>

                {/* Fee Summary Bar */}
                <div
                  className={`flex items-center justify-between rounded-xl px-4 py-3.5 ${
                    isDark
                      ? 'border border-white/[0.08] bg-[#11182B]'
                      : 'border border-slate-200/70 bg-[#F1F5F9]'
                  }`}
                >
                  <span
                    className={`text-[13.5px] font-semibold ${
                      isDark ? 'text-slate-300' : 'text-[#64748B]'
                    }`}
                  >
                    {feeLabelTitle}
                  </span>
                  <span
                    className={`font-display text-base font-extrabold ${
                      isDark ? 'text-white' : 'text-[#0F172A]'
                    }`}
                  >
                    ৳{remainingGatewayTk.toLocaleString('en-IN')}
                  </span>
                </div>

                {enrollError && (
                  <div className="rounded-xl border border-rose-500/35 bg-rose-500/10 px-3.5 py-2.5 text-xs font-semibold text-rose-500">
                    {enrollError}
                  </div>
                )}

                {/* Primary Pay & Enroll Action Button */}
                <button
                  type="button"
                  disabled={enrolling}
                  onClick={handleCheckout}
                  className="w-full h-[52px] rounded-xl font-display text-[15.5px] font-extrabold text-white shadow-[0_10px_24px_-6px_rgba(0,119,200,0.48)] transition-all hover:brightness-105 active:scale-[0.985] disabled:opacity-60 cursor-pointer"
                  style={{ backgroundColor: '#0077C8' }}
                >
                  {enrolling
                    ? 'Processing Enrollment...'
                    : `Pay ৳${remainingGatewayTk.toLocaleString('en-IN')} & Enroll`}
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
