import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { apiFetch, resolveApiUrl } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { useLearnixTheme } from '../lib/theme';
import { usePlatformConfig } from '../lib/platformConfig';
import { PaymentFlowStage, PaymentSuccessFlow } from '../components/PaymentSuccessFlow';

function generateShortUpperCode(prefix: string): string {
  const letters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
  let code = '';
  for (let i = 0; i < 6; i += 1) {
    code += letters[Math.floor(Math.random() * 26)];
  }
  return `${prefix}-${code}`;
}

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

function computeOfferDeadlineMs(seedStr: string, offerHours = 168): number {
  let hash = 2166136261;
  for (let i = 0; i < seedStr.length; i += 1) {
    hash ^= seedStr.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const safeHours = Math.max(1, Math.min(720, offerHours || 168));
  const cycleMs = Math.max(24, safeHours) * 60 * 60 * 1000;
  const maxOffset = Math.max(3600_000, Math.floor(safeHours * 3600_000 * 0.85));
  const minOffset = Math.max(1800_000, Math.floor(safeHours * 3600_000 * 0.35));
  const offsetMs = (Math.abs(hash) % Math.max(1, maxOffset - minOffset)) + minOffset;
  const now = Date.now();
  const bucketStart = Math.floor(now / cycleMs) * cycleMs;
  let target = bucketStart + offsetMs;
  if (target <= now + 600_000) {
    target += cycleMs;
  }
  return target;
}

export const CourseEnrollPage: React.FC = () => {
  const { slug } = useParams<{ slug: string }>();
  const navigate = useNavigate();
  const { user } = useAuth();
  const [theme] = useLearnixTheme();
  const { config: platformCfg, paymentGateways: publicGateways } = usePlatformConfig();
  const isDark = theme === 'dark';

  const [course, setCourse] = useState<EnrollCourseDetail | null>(null);
  const [wallet, setWallet] = useState<WalletSummaryResponse | null>(null);
  const [loading, setLoading] = useState(true);

  const [selectedMethod, setSelectedMethod] = useState<'BKASH' | 'NAGAD' | 'WALLET'>('BKASH');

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
  const [flowStage, setFlowStage] = useState<PaymentFlowStage | null>(null);
  const [flowPaidTk, setFlowPaidTk] = useState(0);
  const [flowTrxId, setFlowTrxId] = useState('');
  const [disabledPopupMethod, setDisabledPopupMethod] = useState<
    'ALL' | 'BKASH' | 'NAGAD' | 'WALLET' | null
  >(null);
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

  const paymentsEnabled = platformCfg.paymentsEnabled && publicGateways.paymentsEnabled !== false;
  const bkashEnabled = paymentsEnabled && platformCfg.bkashEnabled;
  const nagadEnabled = paymentsEnabled && platformCfg.nagadEnabled;
  const walletEnabled = paymentsEnabled && platformCfg.walletEnabled;

  const firstEnabledMethod: 'BKASH' | 'NAGAD' | 'WALLET' | null = bkashEnabled
    ? 'BKASH'
    : nagadEnabled
      ? 'NAGAD'
      : walletEnabled
        ? 'WALLET'
        : null;

  const offerDeadlineMs = useMemo(
    () =>
      computeOfferDeadlineMs(
        course?.id || slug || 'learnix-offer',
        platformCfg.checkoutOfferHours || 168
      ),
    [course?.id, slug, platformCfg.checkoutOfferHours]
  );

  const countdown = useMemo(() => {
    const diffSec = Math.max(0, Math.floor((offerDeadlineMs - nowMs) / 1000));
    const days = Math.floor(diffSec / 86400);
    const hrs = Math.floor((diffSec % 86400) / 3600);
    const min = Math.floor((diffSec % 3600) / 60);
    const sec = diffSec % 60;
    return {
      expired: diffSec <= 0,
      days: String(days).padStart(2, '0'),
      hrs: String(hrs).padStart(2, '0'),
      min: String(min).padStart(2, '0'),
      sec: String(sec).padStart(2, '0'),
    };
  }, [offerDeadlineMs, nowMs]);

  const handleApplyCoupon = async () => {
    if (!course || !couponInput.trim()) {
      setCouponError('আগে কুপন কোড লেখো');
      return;
    }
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
      <div
        className="min-h-screen px-4 py-8"
        style={{ background: isDark ? '#0d0919' : '#f6f3fe' }}
      >
        <div className="mx-auto max-w-[460px] lg:max-w-none lg:px-[clamp(2rem,3.6vw,6rem)] lg:grid lg:grid-cols-12 lg:gap-10 space-y-4 lg:space-y-0">
          <div className="lg:col-span-7 space-y-4">
            <div className="h-11 w-44 rounded-2xl skeleton-shimmer" />
            <div className="aspect-video w-full rounded-[24px] skeleton-shimmer" />
          </div>
          <div className="lg:col-span-5 space-y-4">
            <div className="h-52 w-full rounded-[28px] skeleton-shimmer" />
            <div className="h-28 w-full rounded-[24px] skeleton-shimmer" />
          </div>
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
  const baseDiscountCents = Math.max(0, origPaidCents - basePaidCents);
  const effectiveDiscountPct =
    origPaidCents > afterCouponCents
      ? Math.max(
          1,
          Math.min(99, Math.round(((origPaidCents - afterCouponCents) / origPaidCents) * 100))
        )
      : course.discountPercent || 0;

  const availableWalletCents = Math.max(0, wallet?.balanceCents || 0);
  const payableTk = Math.ceil(afterCouponCents / 100);

  const subjectCount = course.subjects?.length || 0;
  const chapterCount = course.chapters?.length || 0;
  const lowerTitle = (course.title || '').toLowerCase();
  const isCombo =
    subjectCount > 1 ||
    lowerTitle.includes('combo') ||
    lowerTitle.includes('frb') ||
    lowerTitle.includes('batch') ||
    lowerTitle.includes('master') ||
    lowerTitle.includes('full');
  const feeLabelUpper = isCombo ? 'COMBO FEE' : 'COURSE FEE';

  const moduleCountValue =
    subjectCount > 1
      ? subjectCount
      : chapterCount > 0
        ? chapterCount
        : Math.max(1, course.totalLessons);
  const moduleCountLabel =
    subjectCount > 1 ? 'Courses' : chapterCount > 0 ? 'Chapters' : 'Lectures';

  const enrolledStudentsCount = Math.max(0, course.enrollmentCount || 0);
  const displayStudents =
    enrolledStudentsCount >= 50
      ? enrolledStudentsCount
      : 1240 + (Math.abs((course.id || course.slug).length * 313) % 3400) + enrolledStudentsCount;
  const studentsStatText = `${displayStudents.toLocaleString('en-IN')}+`;

  const handleCheckout = async () => {
    if (!user) {
      navigate(`/login?redirect=${encodeURIComponent(`/enroll/${course.slug}`)}`);
      return;
    }

    setEnrollError('');

    if (afterCouponCents <= 0) {
      const fallbackRef = generateShortUpperCode('FREE');
      setEnrolling(true);
      setFlowPaidTk(0);
      setFlowTrxId(fallbackRef);
      setFlowStage('verifying');
      try {
        const [checkoutRes] = await Promise.all([
          apiFetch<{ payment?: { providerPaymentRef?: string } }>('/coupons/checkout', {
            method: 'POST',
            body: JSON.stringify({
              courseId: course.id,
              couponCode: couponResult?.code || undefined,
              useWalletBalance: false,
              paymentMethod: 'WALLET',
            }),
          }),
          new Promise((resolve) => window.setTimeout(resolve, 1350)),
        ]);
        const serverRef = checkoutRes?.payment?.providerPaymentRef;
        if (serverRef) {
          setFlowTrxId(serverRef);
        }
        setEnrolling(false);
        setFlowStage('paid');
      } catch (err) {
        setFlowStage(null);
        setEnrollError(err instanceof Error ? err.message : 'Could not complete enrollment');
        setEnrolling(false);
      }
      return;
    }

    if (!paymentsEnabled || (!bkashEnabled && !nagadEnabled && !walletEnabled)) {
      setDisabledPopupMethod('ALL');
      return;
    }

    if (selectedMethod === 'BKASH' && !bkashEnabled) {
      setDisabledPopupMethod('BKASH');
      return;
    }
    if (selectedMethod === 'NAGAD' && !nagadEnabled) {
      setDisabledPopupMethod('NAGAD');
      return;
    }
    if (selectedMethod === 'WALLET' && !walletEnabled) {
      setDisabledPopupMethod('WALLET');
      return;
    }

    if (selectedMethod === 'WALLET') {
      if (availableWalletCents < afterCouponCents) {
        setEnrollError(
          'পর্যাপ্ত প্রোফাইল ব্যালেন্স নেই — পেমেন্ট মেথড থেকে bKash অথবা Nagad বেছে নাও।'
        );
        return;
      }
      const fallbackRef = generateShortUpperCode('WLT');
      setEnrolling(true);
      setFlowPaidTk(payableTk);
      setFlowTrxId(fallbackRef);
      setFlowStage('verifying');
      try {
        const [checkoutRes] = await Promise.all([
          apiFetch<{ payment?: { providerPaymentRef?: string } }>('/coupons/checkout', {
            method: 'POST',
            body: JSON.stringify({
              courseId: course.id,
              couponCode: couponResult?.code || undefined,
              useWalletBalance: true,
              paymentMethod: 'WALLET',
            }),
          }),
          new Promise((resolve) => window.setTimeout(resolve, 1350)),
        ]);
        const serverRef = checkoutRes?.payment?.providerPaymentRef;
        if (serverRef) {
          setFlowTrxId(serverRef);
        }
        setEnrolling(false);
        setFlowStage('paid');
      } catch (err) {
        setFlowStage(null);
        setEnrollError(err instanceof Error ? err.message : 'Could not complete course purchase');
        setEnrolling(false);
      }
      return;
    }

    const qs = new URLSearchParams({ method: selectedMethod });
    if (couponResult?.code) {
      qs.set('coupon', couponResult.code);
    }
    navigate(`/enroll/${course.slug}/pay?${qs.toString()}`);
  };

  const bgHex = isDark ? '#0d0919' : '#f6f3fe';
  const cardHex = isDark ? '#1a1430' : '#ffffff';
  const txHex = isDark ? '#efecfa' : '#17122e';
  const muHex = isDark ? '#a49dc0' : '#756f8c';
  const lnHex = isDark ? '#2c2450' : '#e9e3f8';
  const priceHex = isDark ? '#b995ff' : '#6a1fe8';

  const coverSrc = resolveApiUrl(course.coverUrl || course.thumbnailUrl);

  return (
    <div
      className="min-h-screen pb-14 transition-colors"
      style={{ backgroundColor: bgHex, color: txHex }}
    >
      <style>{`
        @keyframes lxCheckoutShimmer {
          to { background-position: 250% 0; }
        }
        .lx-shimmer-pay {
          background: linear-gradient(110deg, #7c3aed 30%, #b995ff 50%, #4c1bb8 70%) 0 / 250% 100%;
          animation: lxCheckoutShimmer 3s linear infinite;
        }
      `}</style>

      <div className="mx-auto max-w-[460px] px-[18px] pt-2 lg:max-w-none lg:px-[clamp(2rem,3.6vw,6rem)] lg:pt-4">
        {/* Sticky Header */}
        <header
          className="sticky top-0 z-20 -mx-[18px] lg:mx-0 flex items-center gap-3.5 px-[18px] lg:px-0 py-3"
          style={{ backgroundColor: bgHex }}
        >
          <button
            type="button"
            onClick={() => navigate(-1)}
            aria-label="Back"
            className="grid h-11 w-11 place-items-center rounded-[15px] text-xl transition-transform active:scale-95 cursor-pointer"
            style={{
              backgroundColor: cardHex,
              border: `1px solid ${lnHex}`,
              color: txHex,
            }}
          >
            ←
          </button>
          <b className="flex-1 text-[19px] font-extrabold">Course Checkout</b>
          <small className="text-[13px] font-bold" style={{ color: '#12a474' }}>
            🔒 Secure
          </small>
        </header>

        {flowStage && (
          <PaymentSuccessFlow
            stage={flowStage}
            courseTitle={course.title}
            paidTk={flowPaidTk}
            transactionId={flowTrxId}
            onAdvanceToEnrolled={() => setFlowStage('enrolled')}
            onStartLearning={() => navigate(`/courses/${course.slug}`, { replace: true })}
          />
        )}

        <div className="lg:grid lg:grid-cols-12 lg:gap-10 2xl:gap-14 lg:items-start lg:mt-3">
            {/* Left Widescreen Showcase Column (Mobile stays seamless vertical stack) */}
            <div className="lg:col-span-7">
            {/* Hero Cover + Title + Rounded Fee Card */}
            <section className="mt-1.5 lg:mt-0">
              <img
                src={coverSrc}
                alt={course.title}
                className="block aspect-video w-full rounded-[24px] lg:rounded-[30px] object-cover"
                style={{ boxShadow: '0 18px 36px rgba(59, 23, 128, 0.22)' }}
              />
              <div className="pt-[18px] lg:pt-6">
                <h1 className="text-[24px] lg:text-3xl 2xl:text-4xl font-extrabold leading-snug">{course.title}</h1>

                <div
                  className="mt-3.5 rounded-[28px] p-[22px]"
                  style={{
                    backgroundColor: cardHex,
                    border: `1px solid ${lnHex}`,
                    boxShadow: '0 16px 36px rgba(59, 23, 128, 0.10)',
                  }}
                >
                  <small
                    className="block text-[12px] font-extrabold tracking-wide"
                    style={{ color: muHex }}
                  >
                    {feeLabelUpper}
                  </small>

                  <div className="mt-3 flex flex-wrap items-center gap-2.5">
                    <b className="text-[42px] leading-none font-extrabold" style={{ color: priceHex }}>
                      ৳{formatTakaNumber(afterCouponCents)}
                    </b>
                    {origPaidCents > afterCouponCents && (
                      <s className="text-[18px]" style={{ color: muHex }}>
                        ৳{formatTakaNumber(origPaidCents)}
                      </s>
                    )}
                    {effectiveDiscountPct > 0 && (
                      <em
                        className="ml-auto not-italic rounded-[30px] px-3.5 py-1.5 text-[13px] font-extrabold"
                        style={{
                          backgroundColor: '#12a4741c',
                          color: '#12a474',
                          border: '1px solid #12a47455',
                        }}
                      >
                        {effectiveDiscountPct}% OFF
                      </em>
                    )}
                  </div>

                  {totalSavingsCents > 0 && (
                    <p
                      className="mt-3.5 inline-block rounded-[14px] px-3.5 py-2.5 text-[13px] font-bold"
                      style={{
                        color: '#12a474',
                        backgroundColor: '#12a47414',
                        border: '1px solid #12a47444',
                      }}
                    >
                      ✓ {isCombo ? 'Total Bundle Savings: ' : 'Total Savings: '}৳
                      {formatTakaNumber(totalSavingsCents)}
                    </p>
                  )}

                  <div
                    className="mt-[18px] grid grid-cols-2 pt-4 text-[12px]"
                    style={{ borderTop: `1px solid ${lnHex}`, color: muHex }}
                  >
                    <span>
                      <b className="block text-[20px] font-extrabold" style={{ color: txHex }}>
                        {studentsStatText}
                      </b>
                      Students
                    </span>
                    <span>
                      <b className="block text-[20px] font-extrabold" style={{ color: txHex }}>
                        {moduleCountValue}
                      </b>
                      {moduleCountLabel}
                    </span>
                  </div>
                </div>
              </div>
            </section>

            {/* Discount Offer Countdown */}
            {platformCfg.checkoutTimerEnabled && !countdown.expired && (
              <div
                className="mt-3.5 rounded-[24px] p-4 text-center"
                style={{
                  background: isDark
                    ? 'linear-gradient(135deg, #2d2008, #1e1404)'
                    : 'linear-gradient(135deg, #fff4c9, #ffe59a)',
                  border: `1px solid ${isDark ? '#6b4c12' : '#f5d35c'}`,
                  color: isDark ? '#fcd34d' : '#8a4b08',
                }}
              >
                <b className="text-[14.5px] font-extrabold">⏳ Discount offer ends in</b>
                <div className="mt-3 grid grid-cols-4 gap-2 text-center">
                  {(
                    [
                      [countdown.days, 'DAYS'],
                      [countdown.hrs, 'HRS'],
                      [countdown.min, 'MIN'],
                      [countdown.sec, 'SEC'],
                    ] as const
                  ).map(([val, lbl]) => (
                    <div
                      key={lbl}
                      className="rounded-[16px] py-2.5 text-[23px] font-extrabold tabular-nums"
                      style={{
                        backgroundColor: isDark ? '#150e26' : '#ffffff',
                        color: isDark ? '#ffdc7d' : '#9a4a0c',
                      }}
                    >
                      {val}
                      <small
                        className="mt-0.5 block text-[10px] font-bold"
                        style={{ color: isDark ? '#d8b467' : '#a86412' }}
                      >
                        {lbl}
                      </small>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Right Widescreen Checkout & Payment Column */}
            </div>
            <div className="lg:col-span-5 lg:sticky lg:top-20">
            {/* Collapsible Coupon Box */}
            <div
              className="mt-3.5 lg:mt-0 rounded-[24px] p-4 lg:p-5"
              style={{
                backgroundColor: cardHex,
                border: `1px solid ${lnHex}`,
                boxShadow: '0 10px 26px rgba(59, 23, 128, 0.07)',
              }}
            >
              <button
                type="button"
                onClick={() => setCouponOpen((v) => !v)}
                className="flex w-full items-center justify-between text-left text-[14.5px] font-bold cursor-pointer"
                style={{ color: priceHex }}
              >
                <span>🏷️ Have a coupon code?</span>
                <span>{couponOpen ? '−' : '＋'}</span>
              </button>

              {couponOpen && (
                <>
                  <div className="mt-3 flex gap-2">
                    <input
                      type="text"
                      value={couponInput}
                      onChange={(e) => setCouponInput(e.target.value.toUpperCase())}
                      placeholder="Coupon code"
                      aria-label="Coupon code"
                      className="min-w-0 flex-1 rounded-[14px] px-3.5 py-3 text-[15px] outline-none"
                      style={{
                        backgroundColor: bgHex,
                        border: `1px solid ${lnHex}`,
                        color: txHex,
                      }}
                    />
                    <button
                      type="button"
                      disabled={couponApplying}
                      onClick={() => void handleApplyCoupon()}
                      className="rounded-[14px] px-[18px] text-[14px] font-extrabold text-white transition-opacity disabled:opacity-60 cursor-pointer"
                      style={{ backgroundColor: '#6a1fe8' }}
                    >
                      {couponApplying ? '...' : 'Apply'}
                    </button>
                  </div>

                  {couponResult && (
                    <p className="mt-2 text-[12.5px] font-bold" style={{ color: '#12a474' }}>
                      ✓ Coupon <b>{couponResult.code}</b> applied (−৳
                      {formatTakaNumber(couponResult.discountCents)}){' '}
                      <button
                        type="button"
                        onClick={() => {
                          setCouponResult(null);
                          setCouponInput('');
                          setCouponError('');
                        }}
                        className="ml-1.5 underline cursor-pointer"
                        style={{ color: '#e0293f' }}
                      >
                        Remove
                      </button>
                    </p>
                  )}

                  {couponError && (
                    <p className="mt-2 text-[12.5px] font-bold" style={{ color: '#e0293f' }}>
                      {couponError}
                    </p>
                  )}
                </>
              )}
            </div>

            {/* Payment Method Grid (all methods selectable; OFF method shows modern popup on Pay click) */}
            {afterCouponCents > 0 && (
              <>
                <h2 className="mt-6 mb-2.5 text-[15px] font-extrabold">Payment method</h2>
                <div className="grid grid-cols-2 gap-2.5">
                  {(
                    [
                      {
                        id: 'BKASH' as const,
                        name: 'bKash',
                        sub: '',
                        icon: (
                          <img
                            src="/icons/bkash-official.png"
                            alt="bKash"
                            className="h-full w-full object-cover"
                          />
                        ),
                        bg: '#e2136e',
                        full: false,
                        enabled: bkashEnabled,
                      },
                      {
                        id: 'NAGAD' as const,
                        name: 'Nagad',
                        sub: '',
                        icon: (
                          <img
                            src="/icons/nagad-official.png"
                            alt="Nagad"
                            className="h-full w-full object-cover"
                          />
                        ),
                        bg: '#ee6b1f',
                        full: false,
                        enabled: nagadEnabled,
                      },
                      {
                        id: 'WALLET' as const,
                        name: 'Profile Balance',
                        sub:
                          selectedMethod === 'WALLET' &&
                          walletEnabled &&
                          availableWalletCents < afterCouponCents
                            ? 'পর্যাপ্ত ব্যালেন্স নেই — অন্য পেমেন্ট মেথড বেছে নাও'
                            : 'Learnix balance থেকে পে করো',
                        icon: <span className="text-[20px] font-black text-white">৳</span>,
                        bg: '#0d9b6c',
                        full: true,
                        enabled: walletEnabled,
                      },
                    ]
                  ).map((pm) => {
                    const active = selectedMethod === pm.id;
                    return (
                      <button
                        key={pm.id}
                        type="button"
                        onClick={() => {
                          setSelectedMethod(pm.id);
                          setEnrollError('');
                        }}
                        className={`flex items-center gap-2.5 rounded-[22px] p-3 text-left transition-all cursor-pointer ${
                          pm.full ? 'col-span-2' : ''
                        }`}
                        style={{
                          backgroundColor: cardHex,
                          border: `1.5px solid ${active ? '#7c3aed' : lnHex}`,
                          boxShadow: active
                            ? '0 0 0 3px rgba(124, 58, 237, 0.20)'
                            : '0 10px 26px rgba(59, 23, 128, 0.06)',
                        }}
                      >
                        <span
                          className="grid h-10 w-10 shrink-0 place-items-center overflow-hidden rounded-[13px]"
                          style={{ backgroundColor: pm.bg }}
                        >
                          {pm.icon}
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block text-[14.5px] font-extrabold">{pm.name}</span>
                          {pm.sub && (
                            <small
                              className="mt-0.5 block text-[12px] font-medium"
                              style={{
                                color:
                                  pm.id === 'WALLET' &&
                                  active &&
                                  pm.enabled &&
                                  availableWalletCents < afterCouponCents
                                    ? '#e0293f'
                                    : muHex,
                              }}
                            >
                              {pm.sub}
                            </small>
                          )}
                        </span>
                        <span
                          className="h-[22px] w-[22px] shrink-0 rounded-full transition-all"
                          style={{
                            border: active ? '6.5px solid #7c3aed' : `2px solid ${lnHex}`,
                            backgroundColor: active ? '#ffffff' : 'transparent',
                          }}
                        />
                      </button>
                    );
                  })}
                </div>
              </>
            )}

            {/* Summary Breakdown Box */}
            <div
              className="mt-3.5 rounded-[24px] p-4"
              style={{
                backgroundColor: cardHex,
                border: `1px solid ${lnHex}`,
                boxShadow: '0 10px 26px rgba(59, 23, 128, 0.07)',
              }}
            >
              <div className="flex justify-between py-1 text-[14px]" style={{ color: muHex }}>
                <span>Regular price</span>
                <span>৳{formatTakaNumber(origPaidCents)}</span>
              </div>
              <div className="flex justify-between py-1 text-[14px]" style={{ color: muHex }}>
                <span>Discount</span>
                <span style={{ color: '#12a474' }}>−৳{formatTakaNumber(baseDiscountCents)}</span>
              </div>
              {couponResult && couponResult.discountCents > 0 && (
                <div className="flex justify-between py-1 text-[14px]" style={{ color: muHex }}>
                  <span>Coupon ({couponResult.code})</span>
                  <span style={{ color: '#12a474' }}>
                    −৳{formatTakaNumber(couponResult.discountCents)}
                  </span>
                </div>
              )}
              <div
                className="mt-2 flex justify-between pt-3 text-[18px] font-extrabold"
                style={{ borderTop: `1px dashed ${lnHex}`, color: txHex }}
              >
                <span>Total</span>
                <span>৳{formatTakaNumber(afterCouponCents)}</span>
              </div>
            </div>

            {/* Shimmer Pay & Enroll CTA */}
            <div className="mt-4">
              <button
                type="button"
                disabled={enrolling}
                onClick={() => void handleCheckout()}
                className="lx-shimmer-pay w-full rounded-[20px] py-[18px] text-[18px] font-extrabold text-white shadow-[0_12px_28px_rgba(91,33,214,0.32)] transition-transform active:scale-[0.98] disabled:opacity-55 cursor-pointer"
              >
                {enrolling
                  ? 'Processing...'
                  : afterCouponCents <= 0
                    ? 'Enroll for Free'
                    : `Pay ৳${payableTk} & Enroll`}
              </button>

              {enrollError && (
                <p className="mt-2.5 text-center text-[12.5px] font-bold" style={{ color: '#e0293f' }}>
                  {enrollError}
                </p>
              )}
            </div>
            </div>
          </div>
      </div>

      {/* Modern Royal-Purple Theme Popup when an OFF Payment Method is clicked */}
      {disabledPopupMethod && (
        <div
          role="dialog"
          aria-modal="true"
          onClick={() => setDisabledPopupMethod(null)}
          className="fixed inset-0 z-50 flex items-center justify-center px-5 py-6 backdrop-blur-md transition-opacity"
          style={{ backgroundColor: 'rgba(13, 9, 25, 0.72)' }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="relative w-full max-w-[380px] overflow-hidden rounded-[28px] p-6 sm:p-7 text-center transition-all"
            style={{
              backgroundColor: cardHex,
              border: `1px solid ${lnHex}`,
              boxShadow: isDark
                ? '0 28px 64px rgba(0, 0, 0, 0.65), 0 0 0 1px rgba(185, 149, 255, 0.14)'
                : '0 24px 60px rgba(59, 23, 128, 0.28)',
            }}
          >
            {/* Top Gradient Accent Bar */}
            <div
              className="absolute inset-x-0 top-0 h-1.5"
              style={{
                background:
                  disabledPopupMethod === 'BKASH'
                    ? 'linear-gradient(90deg, #e2136e, #7c3aed)'
                    : disabledPopupMethod === 'NAGAD'
                      ? 'linear-gradient(90deg, #ee6b1f, #7c3aed)'
                      : 'linear-gradient(90deg, #7c3aed, #b995ff, #4c1bb8)',
              }}
            />

            {/* Branded Glowing Status Icon */}
            <div className="mx-auto mt-1 mb-4 flex h-[68px] w-[68px] items-center justify-center rounded-[22px] relative">
              <div
                className="absolute inset-0 rounded-[22px] opacity-20"
                style={{
                  background:
                    disabledPopupMethod === 'BKASH'
                      ? '#e2136e'
                      : disabledPopupMethod === 'NAGAD'
                        ? '#ee6b1f'
                        : '#7c3aed',
                }}
              />
              {disabledPopupMethod === 'BKASH' ? (
                <img
                  src="/icons/bkash-official.png"
                  alt="bKash"
                  className="h-11 w-11 rounded-[13px] object-cover shadow-md"
                />
              ) : disabledPopupMethod === 'NAGAD' ? (
                <img
                  src="/icons/nagad-official.png"
                  alt="Nagad"
                  className="h-11 w-11 rounded-[13px] object-cover shadow-md"
                />
              ) : (
                <span
                  className="grid h-12 w-12 place-items-center rounded-[15px] text-2xl font-black text-white shadow-md"
                  style={{
                    background: 'linear-gradient(135deg, #8b46f6, #4c1bb8)',
                  }}
                >
                  !
                </span>
              )}
            </div>

            <span
              className="inline-block rounded-full px-3 py-1 text-[11px] font-extrabold tracking-wide uppercase"
              style={{
                backgroundColor: isDark ? 'rgba(244, 63, 94, 0.16)' : '#fff1f2',
                color: isDark ? '#fda4af' : '#e11d48',
                border: `1px solid ${isDark ? 'rgba(244, 63, 94, 0.3)' : '#fecdd3'}`,
              }}
            >
              সাময়িকভাবে বন্ধ
            </span>

            <h3 className="mt-3 text-[20px] font-extrabold leading-snug" style={{ color: txHex }}>
              {disabledPopupMethod === 'BKASH'
                ? 'bKash পেমেন্ট এখন বন্ধ আছে'
                : disabledPopupMethod === 'NAGAD'
                  ? 'Nagad পেমেন্ট এখন বন্ধ আছে'
                  : disabledPopupMethod === 'WALLET'
                    ? 'Profile Balance পেমেন্ট বন্ধ আছে'
                    : 'পেমেন্ট গেটওয়ে সাময়িকভাবে বন্ধ'}
            </h3>

            <p className="mt-2.5 text-[14px] leading-relaxed font-medium" style={{ color: muHex }}>
              {disabledPopupMethod === 'ALL'
                ? 'এই মুহূর্তে সকল পেমেন্ট মেথড সাময়িকভাবে বন্ধ আছে। অনুগ্রহ করে কিছুক্ষণ পর আবার চেষ্টা করুন।'
                : `দুঃখিত, এই মুহূর্তে ${
                    disabledPopupMethod === 'BKASH'
                      ? 'bKash'
                      : disabledPopupMethod === 'NAGAD'
                        ? 'Nagad'
                        : 'Profile Balance'
                  } পেমেন্ট পদ্ধতি সাময়িকভাবে বন্ধ আছে। দয়া করে অন্য পেমেন্ট মেথডগুলো চেষ্টা করুন।`}
            </p>

            {/* Quick Switch Pills for Available Methods */}
            {firstEnabledMethod && (
              <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
                {bkashEnabled && disabledPopupMethod !== 'BKASH' && (
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedMethod('BKASH');
                      setDisabledPopupMethod(null);
                    }}
                    className="inline-flex items-center gap-2 rounded-2xl px-3.5 py-2 text-xs font-extrabold transition-transform active:scale-95 cursor-pointer"
                    style={{
                      backgroundColor: isDark ? '#251c42' : '#f5f0ff',
                      border: `1px solid ${lnHex}`,
                      color: txHex,
                    }}
                  >
                    <img
                      src="/icons/bkash-official.png"
                      alt="bKash"
                      className="h-5 w-5 rounded-md object-cover"
                    />
                    <span>bKash বেছে নিন</span>
                  </button>
                )}
                {nagadEnabled && disabledPopupMethod !== 'NAGAD' && (
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedMethod('NAGAD');
                      setDisabledPopupMethod(null);
                    }}
                    className="inline-flex items-center gap-2 rounded-2xl px-3.5 py-2 text-xs font-extrabold transition-transform active:scale-95 cursor-pointer"
                    style={{
                      backgroundColor: isDark ? '#251c42' : '#f5f0ff',
                      border: `1px solid ${lnHex}`,
                      color: txHex,
                    }}
                  >
                    <img
                      src="/icons/nagad-official.png"
                      alt="Nagad"
                      className="h-5 w-5 rounded-md object-cover"
                    />
                    <span>Nagad বেছে নিন</span>
                  </button>
                )}
                {walletEnabled && disabledPopupMethod !== 'WALLET' && (
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedMethod('WALLET');
                      setDisabledPopupMethod(null);
                    }}
                    className="inline-flex items-center gap-2 rounded-2xl px-3.5 py-2 text-xs font-extrabold transition-transform active:scale-95 cursor-pointer"
                    style={{
                      backgroundColor: isDark ? '#251c42' : '#f5f0ff',
                      border: `1px solid ${lnHex}`,
                      color: txHex,
                    }}
                  >
                    <span className="grid h-5 w-5 place-items-center rounded-md bg-[#0d9b6c] text-[11px] font-black text-white">
                      ৳
                    </span>
                    <span>Profile Balance</span>
                  </button>
                )}
              </div>
            )}

            <div className="mt-5">
              <button
                type="button"
                onClick={() => {
                  if (firstEnabledMethod) {
                    setSelectedMethod(firstEnabledMethod);
                  }
                  setDisabledPopupMethod(null);
                }}
                className="lx-shimmer-pay w-full rounded-[16px] py-3.5 text-[15px] font-extrabold text-white shadow-[0_10px_24px_rgba(91,33,214,0.32)] transition-transform active:scale-[0.98] cursor-pointer"
              >
                {firstEnabledMethod ? 'অন্য পেমেন্ট মেথড চেষ্টা করুন' : 'ঠিক আছে'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
