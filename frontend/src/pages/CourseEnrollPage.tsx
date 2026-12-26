import React, { useEffect, useState } from 'react';
import { useNavigate, useParams, Link } from 'react-router-dom';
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
  Tag,
  Wallet,
  Copy,
  Check,
} from 'lucide-react';
import { apiFetch, formatDuration, formatPrice, resolveApiUrl } from '../lib/api';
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

export const CourseEnrollPage: React.FC = () => {
  const { slug } = useParams<{ slug: string }>();
  const navigate = useNavigate();
  const { user } = useAuth();
  const [theme] = useLearnixTheme();
  const isDark = theme === 'dark';

  const [course, setCourse] = useState<EnrollCourseDetail | null>(null);
  const [wallet, setWallet] = useState<WalletSummaryResponse | null>(null);
  const [loading, setLoading] = useState(true);

  const [useWalletBalance, setUseWalletBalance] = useState(true);
  const [gatewayMethod, setGatewayMethod] = useState<'BKASH' | 'NAGAD'>('BKASH');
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

  const handleApplyCoupon = async () => {
    if (!course || !couponInput.trim()) return;
    if (!user) {
      navigate(`/auth?redirect=${encodeURIComponent(`/enroll/${course.slug}`)}`);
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
      : Math.max(
          1,
          Math.min(95, Math.round(((origPaidCents - basePaidCents) / origPaidCents) * 100))
        );

  const afterCouponCents = couponResult ? couponResult.finalCents : basePaidCents;
  const availableWalletCents = Math.max(0, wallet?.balanceCents || 0);
  const walletDeductCents = useWalletBalance
    ? Math.min(availableWalletCents, afterCouponCents)
    : 0;
  const remainingGatewayCents = Math.max(0, afterCouponCents - walletDeductCents);
  const remainingGatewayTk = Math.ceil(remainingGatewayCents / 100);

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
      navigate(`/auth?redirect=${encodeURIComponent(`/enroll/${course.slug}`)}`);
      return;
    }

    if (remainingGatewayCents > 0) {
      if (!payerPhone.trim() || payerPhone.replace(/\D+/g, '').length < 11) {
        setEnrollError(
          `সঠিক ১১ ডিজিটের ${gatewayMethod === 'BKASH' ? 'bKash' : 'Nagad'} নম্বর দাও।`
        );
        return;
      }
      if (!transactionId.trim() || transactionId.trim().length < 6) {
        setEnrollError(
          `${gatewayMethod === 'BKASH' ? 'bKash' : 'Nagad'} পেমেন্টের সঠিক Transaction ID (TrxID) দাও।`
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

  return (
    <div className="mx-auto max-w-4xl px-4 py-6 sm:px-6 lg:px-8 pb-24 animate-learnix-pop">
      {/* Top Bar */}
      <div className="flex items-center justify-between mb-6">
        <button
          type="button"
          onClick={() => navigate(-1)}
          className="glass-panel inline-flex items-center gap-2 rounded-xl px-3.5 py-2 text-xs sm:text-sm font-semibold text-white hover:border-indigo-500/40 cursor-pointer"
        >
          <ArrowLeft className="h-4 w-4" />
          <span>Back</span>
        </button>

        <span
          className="inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[11px] font-bold shadow-sm"
          style={{ backgroundColor: '#1570EF', color: '#FFFFFF' }}
        >
          <ShieldCheck className="h-3.5 w-3.5" />
          <span>Instant Course Checkout</span>
        </span>
      </div>

      {enrollSuccess ? (
        <div className="glass-card rounded-3xl p-8 sm:p-12 text-center space-y-4 animate-learnix-pop">
          <div
            className="mx-auto flex h-20 w-20 items-center justify-center rounded-full shadow-lg"
            style={{ backgroundColor: '#059669', color: '#FFFFFF' }}
          >
            <CheckCircle2 className="h-11 w-11" />
          </div>
          <h1 className="font-display text-2xl sm:text-3xl font-extrabold text-white">
            Course Unlocked Successfully!
          </h1>
          <p className="text-sm text-slate-400 max-w-md mx-auto">
            <span className="font-semibold text-white">{course.title}</span> is now active on your
            account with full HD classes, chapter notes, exams, and app offline downloads.
          </p>
          <div className="pt-2">
            <Link
              to={`/courses/${course.slug}`}
              className="inline-flex items-center gap-2 rounded-xl px-6 py-3 text-sm font-bold shadow-md"
              style={{ backgroundColor: '#1570EF', color: '#FFFFFF' }}
            >
              <Play className="h-4 w-4 fill-current" />
              <span>Open Course Now</span>
            </Link>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-12 gap-6 items-start">
          {/* Left Column: Course Summary & Included Benefits */}
          <div className="md:col-span-7 space-y-5">
            <div className="glass-card rounded-3xl overflow-hidden">
              <div className="relative aspect-video w-full bg-slate-900">
                <img
                  src={resolveApiUrl(course.coverUrl || course.thumbnailUrl)}
                  alt={course.title}
                  className="h-full w-full object-cover"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/25 to-transparent" />

                <div className="absolute left-3.5 top-3.5 flex flex-wrap items-center gap-2">
                  <span
                    className="rounded-full px-3 py-1 text-[11px] font-bold shadow"
                    style={{ backgroundColor: '#1570EF', color: '#FFFFFF' }}
                  >
                    {course.category?.name || 'Course'}
                  </span>
                  {(course.batchName || course.className) && (
                    <span
                      className="rounded-full px-2.5 py-1 text-[11px] font-bold"
                      style={{ backgroundColor: 'rgba(0,0,0,0.65)', color: '#FFFFFF' }}
                    >
                      {course.batchName || course.className}
                    </span>
                  )}
                </div>

                <div className="absolute inset-x-4 bottom-4">
                  <h1
                    className="font-display text-lg sm:text-2xl font-extrabold leading-snug drop-shadow"
                    style={{ color: '#FFFFFF' }}
                  >
                    {course.title}
                  </h1>
                  <p className="mt-1 text-xs" style={{ color: 'rgba(226,232,240,0.9)' }}>
                    {course.instructorName}
                  </p>
                </div>
              </div>

              <div className="p-5 space-y-4">
                <div className="flex flex-wrap items-center gap-4 text-xs text-slate-400">
                  <span className="inline-flex items-center gap-1.5 font-semibold text-white">
                    <BookOpen className="h-4 w-4 text-[#1570EF]" />
                    {course.totalLessons} HD Lectures
                  </span>
                  {course.totalDurationSec > 0 && (
                    <span className="inline-flex items-center gap-1.5">
                      <Clock className="h-4 w-4 text-indigo-400" />
                      {formatDuration(course.totalDurationSec)}
                    </span>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1 text-xs">
                  {[
                    { icon: Play, text: 'Full HD Adaptive Video Classes' },
                    { icon: FileText, text: 'Structured Chapter Notes & PDFs' },
                    { icon: Award, text: 'Timed Model Tests & Analytics' },
                    { icon: ShieldCheck, text: '100% Distraction-Free Access' },
                  ].map((item, i) => {
                    const Icon = item.icon;
                    return (
                      <div
                        key={i}
                        className={`flex items-center gap-2 rounded-xl border px-3 py-2.5 ${
                          isDark
                            ? 'border-white/10 bg-white/[0.03] text-slate-200'
                            : 'border-slate-200 bg-slate-50 text-slate-800'
                        }`}
                      >
                        <Icon className="h-4 w-4 text-emerald-500 shrink-0" />
                        <span className="font-medium">{item.text}</span>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* Referral Tip Card */}
            <div
              className={`rounded-2xl border p-4 flex items-center justify-between gap-3 ${
                isDark
                  ? 'border-emerald-500/25 bg-emerald-500/10'
                  : 'border-emerald-200 bg-emerald-50/80'
              }`}
            >
              <div className="space-y-0.5">
                <p
                  className={`text-xs sm:text-sm font-bold ${
                    isDark ? 'text-emerald-300' : 'text-emerald-900'
                  }`}
                >
                  Refer Friends &amp; Get ৳50 Per Referral!
                </p>
                <p
                  className={`text-[11.5px] ${
                    isDark ? 'text-emerald-200/80' : 'text-emerald-700'
                  }`}
                >
                  Share your code from Profile to earn balance and buy courses directly.
                </p>
              </div>
              <Link
                to="/dashboard?tab=wallet"
                className="shrink-0 rounded-xl px-3.5 py-2 text-xs font-bold shadow-sm"
                style={{ backgroundColor: '#059669', color: '#FFFFFF' }}
              >
                Refer &amp; Wallet
              </Link>
            </div>
          </div>

          {/* Right Column: Pricing, Wallet Balance Deduction & bKash / Nagad Checkout */}
          <div className="md:col-span-5 glass-card rounded-3xl p-5 sm:p-6 space-y-5">
            {/* Price Header */}
            <div className="space-y-1">
              <p className="text-[11px] font-extrabold uppercase tracking-wider text-slate-400">
                Course Fee
              </p>
              <div className="flex items-baseline gap-2.5 flex-wrap">
                <span className="font-display text-3xl font-extrabold text-white">
                  {formatPrice(afterCouponCents)}
                </span>
                <span className="text-sm font-semibold text-slate-400 line-through">
                  {formatPrice(origPaidCents)}
                </span>
                <span
                  className="rounded-full px-2.5 py-0.5 text-[10.5px] font-extrabold"
                  style={{ backgroundColor: '#E11D48', color: '#FFFFFF' }}
                >
                  {discountPct}% OFF
                </span>
              </div>
            </div>

            {/* Wallet / Referral Balance Toggle */}
            <div
              className={`rounded-2xl border p-3.5 space-y-2 ${
                isDark
                  ? 'border-sky-500/25 bg-[#0f172e]'
                  : 'border-sky-200 bg-sky-50/75'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Wallet className="h-4 w-4 text-[#1570EF]" />
                  <div>
                    <p className="text-xs font-bold text-white">
                      Profile Balance: ৳{wallet?.balanceTk ?? 0}
                    </p>
                    <p className="text-[11px] text-slate-400">
                      {availableWalletCents > 0
                        ? `Apply ৳${Math.floor(walletDeductCents / 100)} toward this course`
                        : 'Add money or refer friends (+৳50) in Profile'}
                    </p>
                  </div>
                </div>

                <input
                  type="checkbox"
                  checked={useWalletBalance && availableWalletCents > 0}
                  disabled={availableWalletCents <= 0}
                  onChange={(e) => setUseWalletBalance(e.target.checked)}
                  className="h-4 w-4 accent-[#1570EF] cursor-pointer"
                />
              </div>
            </div>

            {/* Promo Coupon Accordion */}
            <div className="border-t border-b border-white/10 py-3">
              <button
                type="button"
                onClick={() => setCouponOpen((o) => !o)}
                className="flex w-full items-center justify-between text-xs font-bold text-white cursor-pointer"
              >
                <span className="inline-flex items-center gap-1.5">
                  <Tag className="h-3.5 w-3.5 text-[#1570EF]" />
                  {couponResult ? `Coupon Applied (${couponResult.code})` : 'Have a Promo / Coupon Code?'}
                </span>
                {couponOpen ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
              </button>

              {couponOpen && (
                <div className="mt-3 space-y-2">
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={couponInput}
                      onChange={(e) => setCouponInput(e.target.value.toUpperCase())}
                      placeholder="Enter coupon code"
                      className={`flex-1 rounded-xl border px-3 py-2 text-xs font-bold uppercase outline-none ${
                        isDark
                          ? 'border-slate-700 bg-[#0d1326] text-white'
                          : 'border-slate-300 bg-white text-slate-900'
                      }`}
                    />
                    <button
                      type="button"
                      disabled={couponApplying || !couponInput.trim()}
                      onClick={handleApplyCoupon}
                      className="rounded-xl px-3.5 py-2 text-xs font-bold disabled:opacity-50 cursor-pointer"
                      style={{ backgroundColor: '#1570EF', color: '#FFFFFF' }}
                    >
                      {couponApplying ? '...' : 'Apply'}
                    </button>
                  </div>
                  {couponError && <p className="text-[11px] font-medium text-rose-500">{couponError}</p>}
                  {couponResult && (
                    <p className="text-[11px] font-semibold text-emerald-500">
                      Saved {formatPrice(couponResult.discountCents)} with {couponResult.code}!
                    </p>
                  )}
                </div>
              )}
            </div>

            {/* Direct bKash / Nagad Payment Selector when remaining due > 0 */}
            {remainingGatewayCents > 0 && (
              <div className="space-y-3.5">
                <p className="text-xs font-bold text-white">
                  Select Direct Payment Method (৳{remainingGatewayTk})
                </p>

                <div className="grid grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={() => setGatewayMethod('BKASH')}
                    className={`rounded-xl border-2 px-3 py-2.5 text-center font-extrabold text-xs transition-all cursor-pointer ${
                      gatewayMethod === 'BKASH'
                        ? 'border-[#E2136E] shadow-sm'
                        : 'border-slate-300/30 opacity-75 hover:opacity-100'
                    }`}
                    style={
                      gatewayMethod === 'BKASH'
                        ? { backgroundColor: '#E2136E', color: '#FFFFFF' }
                        : undefined
                    }
                  >
                    bKash
                  </button>

                  <button
                    type="button"
                    onClick={() => setGatewayMethod('NAGAD')}
                    className={`rounded-xl border-2 px-3 py-2.5 text-center font-extrabold text-xs transition-all cursor-pointer ${
                      gatewayMethod === 'NAGAD'
                        ? 'border-[#F7941D] shadow-sm'
                        : 'border-slate-300/30 opacity-75 hover:opacity-100'
                    }`}
                    style={
                      gatewayMethod === 'NAGAD'
                        ? { backgroundColor: '#F7941D', color: '#FFFFFF' }
                        : undefined
                    }
                  >
                    Nagad
                  </button>
                </div>

                {/* Merchant Send Money / Payment Instructions */}
                <div
                  className={`rounded-xl border p-3 text-xs space-y-2 ${
                    isDark
                      ? 'border-white/10 bg-[#0b1022] text-slate-200'
                      : 'border-slate-200 bg-slate-50 text-slate-700'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold">
                      {gatewayMethod === 'BKASH' ? 'bKash' : 'Nagad'} Number:
                    </span>
                    <button
                      type="button"
                      onClick={handleCopyMerchant}
                      className="inline-flex items-center gap-1 font-extrabold text-[#1570EF] cursor-pointer"
                    >
                      <span>{merchantNumber}</span>
                      {copiedMerchant ? (
                        <Check className="h-3.5 w-3.5 text-emerald-500" />
                      ) : (
                        <Copy className="h-3.5 w-3.5" />
                      )}
                    </button>
                  </div>
                  <p className="text-[11px] opacity-80">
                    Send Money / Payment <strong>৳{remainingGatewayTk}</strong> to the number above,
                    then enter your sender number &amp; Transaction ID below.
                  </p>
                </div>

                <div className="space-y-2.5">
                  <input
                    type="tel"
                    value={payerPhone}
                    onChange={(e) => setPayerPhone(e.target.value)}
                    placeholder={`Your ${gatewayMethod === 'BKASH' ? 'bKash' : 'Nagad'} Number (01XXXXXXXXX)`}
                    className={`w-full rounded-xl border px-3.5 py-2.5 text-xs font-semibold outline-none focus:border-[#1570EF] ${
                      isDark
                        ? 'border-slate-700 bg-[#0d1326] text-white placeholder-slate-400'
                        : 'border-slate-300 bg-white text-slate-900 placeholder-slate-400'
                    }`}
                  />
                  <input
                    type="text"
                    value={transactionId}
                    onChange={(e) => setTransactionId(e.target.value.toUpperCase())}
                    placeholder="Transaction ID (e.g. BKS84K29LM)"
                    className={`w-full rounded-xl border px-3.5 py-2.5 text-xs font-bold uppercase outline-none focus:border-[#1570EF] ${
                      isDark
                        ? 'border-slate-700 bg-[#0d1326] text-white placeholder-slate-400'
                        : 'border-slate-300 bg-white text-slate-900 placeholder-slate-400'
                    }`}
                  />
                </div>
              </div>
            )}

            {/* Price Breakdown Summary */}
            <div className="space-y-1.5 text-xs border-t border-white/10 pt-3">
              <div className="flex justify-between text-slate-400">
                <span>Course Price</span>
                <span>{formatPrice(basePaidCents)}</span>
              </div>
              {couponResult && (
                <div className="flex justify-between text-emerald-500 font-semibold">
                  <span>Coupon ({couponResult.code})</span>
                  <span>-{formatPrice(couponResult.discountCents)}</span>
                </div>
              )}
              {walletDeductCents > 0 && (
                <div className="flex justify-between text-[#1570EF] font-semibold">
                  <span>Wallet Balance Applied</span>
                  <span>-{formatPrice(walletDeductCents)}</span>
                </div>
              )}
              <div className="flex justify-between text-sm font-extrabold text-white pt-1">
                <span>Payable Now</span>
                <span>{formatPrice(remainingGatewayCents)}</span>
              </div>
            </div>

            {enrollError && (
              <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-3.5 py-2.5 text-xs font-semibold text-rose-500">
                {enrollError}
              </div>
            )}

            <button
              type="button"
              disabled={enrolling}
              onClick={handleCheckout}
              className="w-full rounded-xl py-3.5 text-sm font-extrabold shadow-lg disabled:opacity-60 transition-transform active:scale-[0.98] cursor-pointer"
              style={{
                backgroundColor: !user
                  ? '#1570EF'
                  : remainingGatewayCents === 0
                    ? '#059669'
                    : gatewayMethod === 'BKASH'
                      ? '#E2136E'
                      : '#F7941D',
                color: '#FFFFFF',
              }}
            >
              {!user
                ? `Sign In to Buy Course · ${formatPrice(afterCouponCents)}`
                : enrolling
                  ? 'Processing...'
                  : remainingGatewayCents === 0
                    ? `Pay ${formatPrice(walletDeductCents)} from Balance & Unlock`
                    : `Confirm ${gatewayMethod === 'BKASH' ? 'bKash' : 'Nagad'} Payment · ৳${remainingGatewayTk}`}
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
