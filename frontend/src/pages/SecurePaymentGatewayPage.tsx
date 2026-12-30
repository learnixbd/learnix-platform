import React, { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { ArrowLeft, Check, CheckCircle2, Copy, Play } from 'lucide-react';
import { apiFetch, resolveApiUrl } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { usePlatformConfig } from '../lib/platformConfig';

interface GatewayCourseDetail {
  id: string;
  slug: string;
  title: string;
  coverUrl?: string;
  thumbnailUrl?: string;
  priceCents: number;
  paidPriceCents?: number;
  isEnrolled: boolean;
}

interface GatewayWalletSummary {
  balanceCents: number;
  balanceTk: number;
  verifiedPhone: string | null;
  paymentGateways: {
    bkashNumber: string;
    nagadNumber: string;
  };
}

function generateInvoiceId(seed: string): string {
  const rand = Math.random().toString(36).slice(2, 9);
  const cleanSeed = seed.replace(/[^a-z0-9]/gi, '').toLowerCase().slice(-5);
  return `sn${cleanSeed}${rand}`;
}

function BkashTopLogo() {
  return (
    <div className="flex items-center justify-center gap-2.5 select-none">
      <img
        src="/icons/bkash-official.png"
        alt="bKash"
        className="h-9 w-9 rounded-[10px] object-cover shadow-xs"
      />
      <span
        className="font-display text-[25px] font-bold tracking-tight"
        style={{ color: '#E2136E' }}
      >
        bKash
      </span>
    </div>
  );
}

function NagadTopLogo() {
  return (
    <div className="flex items-center justify-center gap-2.5 select-none">
      <img
        src="/icons/nagad-official.png"
        alt="Nagad"
        className="h-10 w-10 rounded-[10px] object-cover shadow-xs"
      />
      <span
        className="font-display text-[24px] font-extrabold tracking-tight"
        style={{ color: '#ED1C24' }}
      >
        Nagad
      </span>
    </div>
  );
}

export const SecurePaymentGatewayPage: React.FC = () => {
  const { slug } = useParams<{ slug: string }>();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const { user } = useAuth();
  const { config: platformCfg, paymentGateways: publicGateways } = usePlatformConfig();

  const methodParam = (searchParams.get('method') || 'BKASH').toUpperCase();
  const gatewayMethod: 'BKASH' | 'NAGAD' = methodParam === 'NAGAD' ? 'NAGAD' : 'BKASH';
  const couponCode = (searchParams.get('coupon') || '').trim().toUpperCase();
  const useWalletParam = searchParams.get('wallet') === '1';

  const [course, setCourse] = useState<GatewayCourseDetail | null>(null);
  const [wallet, setWallet] = useState<GatewayWalletSummary | null>(null);
  const [finalAfterCouponCents, setFinalAfterCouponCents] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);

  const [transactionId, setTransactionId] = useState('');
  const [copiedNumber, setCopiedNumber] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [verifiedSuccess, setVerifiedSuccess] = useState(false);

  const invoiceId = useMemo(
    () => generateInvoiceId(`${slug || 'lnx'}${gatewayMethod}`),
    [slug, gatewayMethod]
  );

  useEffect(() => {
    window.scrollTo(0, 0);
  }, [slug, gatewayMethod]);

  useEffect(() => {
    if (!slug) return;
    if (!user) {
      navigate(`/login?redirect=${encodeURIComponent(`/enroll/${slug}`)}`, { replace: true });
      return;
    }

    let active = true;
    setLoading(true);

    Promise.all([
      apiFetch<{ course: GatewayCourseDetail }>(`/courses/${slug}`),
      apiFetch<GatewayWalletSummary>('/wallet/summary').catch(() => null),
    ])
      .then(async ([courseRes, walletRes]) => {
        if (!active) return;
        const c = courseRes.course;
        if (c.isEnrolled) {
          navigate(`/courses/${c.slug}`, { replace: true });
          return;
        }
        setCourse(c);
        setWallet(walletRes);

        const basePaid =
          typeof c.paidPriceCents === 'number'
            ? c.paidPriceCents
            : typeof c.priceCents === 'number'
              ? c.priceCents
              : 49900;

        if (couponCode) {
          try {
            const valRes = await apiFetch<{ finalCents: number }>('/coupons/validate', {
              method: 'POST',
              body: JSON.stringify({ courseId: c.id, code: couponCode }),
            });
            if (active) setFinalAfterCouponCents(valRes.finalCents);
          } catch {
            if (active) setFinalAfterCouponCents(basePaid);
          }
        } else {
          setFinalAfterCouponCents(basePaid);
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
  }, [slug, user, couponCode, navigate]);

  if (loading || !course || finalAfterCouponCents === null) {
    return (
      <div className="min-h-screen bg-[#F8FAFC] flex items-center justify-center px-4">
        <div className="h-9 w-9 animate-spin rounded-full border-2 border-[#E2136E] border-t-transparent" />
      </div>
    );
  }

  const availableWalletCents = Math.max(0, wallet?.balanceCents || 0);
  const walletDeductCents =
    useWalletParam && availableWalletCents > 0
      ? Math.min(availableWalletCents, finalAfterCouponCents)
      : 0;
  const gatewayPayableCents = Math.max(0, finalAfterCouponCents - walletDeductCents);
  const payableTk = Math.max(1, Math.ceil(gatewayPayableCents / 100));

  const isBkash = gatewayMethod === 'BKASH';
  const methodIsEnabled =
    platformCfg.paymentsEnabled &&
    publicGateways.paymentsEnabled !== false &&
    (isBkash ? platformCfg.bkashEnabled : platformCfg.nagadEnabled);

  if (!methodIsEnabled) {
    return (
      <div className="min-h-screen bg-[#0d0919] flex items-center justify-center px-5 py-8">
        <div className="relative w-full max-w-[390px] overflow-hidden rounded-[28px] border border-[#2c2450] bg-[#1a1430] p-7 text-center text-[#efecfa] shadow-[0_28px_64px_rgba(0,0,0,0.65)]">
          <div
            className="absolute inset-x-0 top-0 h-1.5"
            style={{
              background: isBkash
                ? 'linear-gradient(90deg, #e2136e, #7c3aed)'
                : 'linear-gradient(90deg, #ee6b1f, #7c3aed)',
            }}
          />
          <div className="mx-auto mt-1 mb-4 flex h-16 w-16 items-center justify-center rounded-[20px] bg-white/10">
            <img
              src={isBkash ? '/icons/bkash-official.png' : '/icons/nagad-official.png'}
              alt={isBkash ? 'bKash' : 'Nagad'}
              className="h-11 w-11 rounded-[12px] object-cover shadow"
            />
          </div>
          <span className="inline-block rounded-full border border-rose-500/30 bg-rose-500/15 px-3 py-1 text-[11px] font-extrabold text-rose-300">
            সাময়িকভাবে বন্ধ
          </span>
          <h1 className="mt-3 text-xl font-extrabold">
            {isBkash ? 'bKash পেমেন্ট এখন বন্ধ আছে' : 'Nagad পেমেন্ট এখন বন্ধ আছে'}
          </h1>
          <p className="mt-2.5 text-sm leading-relaxed text-[#a49dc0]">
            দুঃখিত, এই মুহূর্তে {isBkash ? 'bKash' : 'Nagad'} পেমেন্ট পদ্ধতি সাময়িকভাবে বন্ধ আছে। দয়া করে অন্য পেমেন্ট মেথডগুলো চেষ্টা করুন।
          </p>
          <button
            type="button"
            onClick={() => navigate(`/enroll/${course.slug}`, { replace: true })}
            className="mt-6 w-full rounded-[16px] py-3.5 text-sm font-extrabold text-white shadow-lg cursor-pointer"
            style={{ background: 'linear-gradient(135deg, #8b46f6, #4c1bb8)' }}
          >
            অন্য পেমেন্ট মেথড চেষ্টা করুন
          </button>
        </div>
      </div>
    );
  }

  const brandColor = isBkash ? '#E2136E' : '#EC5A24';
  const copyBtnBg = isBkash ? '#B50E57' : '#BD4216';
  const dialCode = isBkash ? '*247#' : '*167#';
  const brandUpper = isBkash ? 'BKASH' : 'NAGAD';
  const receiverNumber = isBkash
    ? wallet?.paymentGateways.bkashNumber || publicGateways.bkashNumber || '01560052209'
    : wallet?.paymentGateways.nagadNumber || publicGateways.nagadNumber || '01771416086';

  const handleCopyReceiver = async () => {
    try {
      await navigator.clipboard.writeText(receiverNumber.replace(/[^0-9]/g, ''));
      setCopiedNumber(true);
      window.setTimeout(() => setCopiedNumber(false), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleVerifySubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanTrx = transactionId.trim().toUpperCase();
    if (!cleanTrx || cleanTrx.length < 6) {
      setErrorMsg(`সঠিক ${brandUpper} Transaction ID (TrxID) লিখুন।`);
      return;
    }

    setVerifying(true);
    setErrorMsg('');
    try {
      await apiFetch('/coupons/checkout', {
        method: 'POST',
        body: JSON.stringify({
          courseId: course.id,
          couponCode: couponCode || undefined,
          useWalletBalance: useWalletParam,
          paymentMethod: gatewayMethod,
          transactionId: cleanTrx,
          invoiceId,
        }),
      });
      setVerifiedSuccess(true);
      window.setTimeout(() => {
        navigate(`/courses/${course.slug}`, { replace: true });
      }, 1100);
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'পেমেন্ট যাচাই করা সম্ভব হয়নি। সঠিক Transaction ID দিয়ে আবার চেষ্টা করুন।'
      );
      setVerifying(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#FFFFFF] text-[#1E293B] py-6 px-4 sm:py-10">
      <div className="mx-auto max-w-[540px] lg:max-w-none lg:px-[clamp(1.5rem,3.6vw,5.5rem)] space-y-5 lg:space-y-7">
        {/* Top Back Row + Centered Official Brand Logo */}
        <div className="relative flex items-center justify-center pt-1 pb-2">
          <button
            type="button"
            onClick={() => navigate(`/enroll/${course.slug}`)}
            className="absolute left-0 inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-100 transition cursor-pointer"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span>Back</span>
          </button>

          {isBkash ? <BkashTopLogo /> : <NagadTopLogo />}
        </div>

        {verifiedSuccess ? (
          <div className="rounded-2xl border border-slate-200 bg-white p-8 sm:p-10 text-center shadow-lg space-y-4">
            <div
              className="mx-auto flex h-20 w-20 items-center justify-center rounded-full text-white shadow-md"
              style={{ backgroundColor: '#059669' }}
            >
              <CheckCircle2 className="h-11 w-11" />
            </div>
            <h1 className="font-display text-2xl font-extrabold text-slate-900">
              পেমেন্ট সফল হয়েছে!
            </h1>
            <p className="text-sm text-slate-600">
              <strong className="text-slate-900">{course.title}</strong> কোর্সটি তোমার অ্যাকাউন্টে আনলক হয়ে গেছে।
            </p>
            <div className="pt-2">
              <Link
                to={`/courses/${course.slug}`}
                className="inline-flex items-center gap-2 rounded-xl px-6 py-3 text-sm font-extrabold text-white shadow-md"
                style={{ backgroundColor: brandColor }}
              >
                <Play className="h-4 w-4 fill-current" />
                <span>ক্লাস শুরু করো</span>
              </Link>
            </div>
          </div>
        ) : (
          <form
            onSubmit={handleVerifySubmit}
            className="space-y-4 lg:space-y-0 lg:grid lg:grid-cols-12 lg:gap-10 2xl:gap-14 lg:items-start"
          >
            {/* Left Widescreen Merchant & Course Summary Column (Mobile renders exact merchant header) */}
            <div className="lg:col-span-5 space-y-4">
              {/* White Merchant & Invoice Header Card */}
              <div className="flex items-center justify-between gap-3 rounded-xl border border-slate-200/90 bg-white px-4 sm:px-5 py-4 lg:p-6 shadow-[0_2px_10px_rgba(15,23,42,0.04)]">
                <div className="flex items-center gap-3.5 min-w-0">
                  <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-indigo-50 border border-indigo-100 p-1.5">
                    <img
                      src="/learnix-logo-v27.png"
                      alt="Learnix"
                      className="h-full w-full object-contain rounded-lg"
                    />
                  </div>
                  <div className="min-w-0">
                    <p className="font-display text-xs sm:text-[13.5px] font-extrabold uppercase tracking-wide text-[#1E293B] truncate">
                      LEARNIX
                    </p>
                    <p className="text-xs sm:text-[13px] font-medium text-slate-600 truncate mt-0.5">
                      ইনভয়েস আইডিঃ <span className="font-semibold text-slate-700">{invoiceId}</span>
                    </p>
                  </div>
                </div>

                <div className="shrink-0 text-right">
                  <span className="font-display text-2xl sm:text-[28px] lg:text-3xl font-extrabold text-[#1E293B] tabular-nums">
                    ৳ {payableTk}
                  </span>
                </div>
              </div>

              {/* Desktop / Large Monitor Order Preview Card (Hidden on small screens so mobile stays 1:1) */}
              <div className="hidden lg:block rounded-2xl border border-slate-200/90 bg-slate-50/70 p-5 space-y-4 shadow-xs">
                {(course.coverUrl || course.thumbnailUrl) && (
                  <img
                    src={resolveApiUrl(course.coverUrl || course.thumbnailUrl || '')}
                    alt={course.title}
                    className="aspect-video w-full rounded-xl object-cover border border-slate-200"
                  />
                )}
                <div className="space-y-1.5">
                  <span className="inline-flex items-center rounded-full bg-emerald-50 border border-emerald-200 px-3 py-0.5 text-xs font-bold text-emerald-700">
                    অফিসিয়াল সিকিউর পেমেন্ট গেটওয়ে
                  </span>
                  <h3 className="font-display text-lg 2xl:text-xl font-extrabold text-slate-900 leading-snug">
                    {course.title}
                  </h3>
                  <p className="text-xs text-slate-500 leading-relaxed">
                    সঠিক Transaction ID সাবমিট করার সাথে সাথেই তোমার অ্যাকাউন্টে কোর্সটি স্বয়ংক্রিয়ভাবে আনলক হয়ে যাবে।
                  </p>
                </div>
              </div>
            </div>

            {/* Right Column: Branded Instruction & Transaction ID Card + Verify CTA */}
            <div className="lg:col-span-7 space-y-4">
              {/* Branded Instruction & Transaction ID Card */}
              <div
                className="rounded-xl px-5 sm:px-7 lg:p-8 pt-6 pb-5 text-white shadow-md space-y-5"
                style={{ backgroundColor: brandColor }}
              >
              <h2 className="text-center text-lg sm:text-[19px] font-bold tracking-tight text-white">
                ট্রানজেকশন আইডি দিন
              </h2>

              <div>
                <input
                  type="text"
                  required
                  value={transactionId}
                  onChange={(e) => setTransactionId(e.target.value.toUpperCase())}
                  placeholder="ট্রানজেকশন আইডি দিন"
                  autoComplete="off"
                  className="h-12 w-full rounded-lg border-2 border-white bg-white px-4 text-sm sm:text-[15px] font-semibold text-slate-800 placeholder-slate-400 outline-none focus:border-sky-400 focus:ring-2 focus:ring-sky-300/60 transition"
                />
              </div>

              {errorMsg && (
                <div className="rounded-lg bg-black/25 border border-white/25 px-3.5 py-2.5 text-xs sm:text-[13px] font-bold text-[#FFE600]">
                  {errorMsg}
                </div>
              )}

              {/* 7 Step-by-Step Bangla Instructions with Dividers & Yellow Highlights */}
              <ul className="divide-y divide-white/15 text-[13.5px] sm:text-[14px] leading-relaxed font-medium">
                <li className="py-3 flex items-start gap-2.5">
                  <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-white" />
                  <span>
                    {dialCode} ডায়াল করে আপনার {brandUpper} মোবাইল মেনুতে যান অথবা {brandUpper} অ্যাপে যান।
                  </span>
                </li>

                <li className="py-3 flex items-start gap-2.5">
                  <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-white" />
                  <span className="font-bold" style={{ color: '#FFE600' }}>
                    &quot;Send Money&quot; -এ ক্লিক করুন।
                  </span>
                </li>

                <li className="py-3 flex items-start gap-2.5">
                  <span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-white" />
                  <span className="flex flex-wrap items-center gap-2">
                    <span>প্রাপক নম্বর হিসেবে এই নম্বরটি লিখুনঃ</span>
                    <strong
                      className="text-[15px] sm:text-base font-extrabold tracking-wide tabular-nums"
                      style={{ color: '#FFE600' }}
                    >
                      {receiverNumber}
                    </strong>
                    <button
                      type="button"
                      onClick={handleCopyReceiver}
                      style={{ backgroundColor: copyBtnBg }}
                      className="inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-bold text-white hover:brightness-110 active:scale-95 transition cursor-pointer"
                    >
                      {copiedNumber ? (
                        <>
                          <Check className="h-3.5 w-3.5" />
                          <span>Copied</span>
                        </>
                      ) : (
                        <>
                          <Copy className="h-3.5 w-3.5" />
                          <span>Copy</span>
                        </>
                      )}
                    </button>
                  </span>
                </li>

                <li className="py-3 flex items-start gap-2.5">
                  <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-white" />
                  <span>
                    টাকার পরিমাণঃ{' '}
                    <strong
                      className="text-[15px] font-extrabold tabular-nums"
                      style={{ color: '#FFE600' }}
                    >
                      {payableTk}
                    </strong>
                  </span>
                </li>

                <li className="py-3 flex items-start gap-2.5">
                  <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-white" />
                  <span>নিশ্চিত করতে এখন আপনার {brandUpper} মোবাইল মেনু পিন লিখুন।</span>
                </li>

                <li className="py-3 flex items-start gap-2.5">
                  <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-white" />
                  <span>
                    সবকিছু ঠিক থাকলে, আপনি {brandUpper} থেকে একটি নিশ্চিতকরণ বার্তা পাবেন।
                  </span>
                </li>

                <li className="pt-3 pb-1 flex items-start gap-2.5">
                  <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-white" />
                  <span>
                    এখন উপরের বক্সে আপনার{' '}
                    <strong className="font-extrabold" style={{ color: '#FFE600' }}>
                      Transaction ID
                    </strong>{' '}
                    দিন এবং নিচের{' '}
                    <strong className="font-extrabold" style={{ color: '#FFE600' }}>
                      VERIFY
                    </strong>{' '}
                    বাটনে ক্লিক করুন।
                  </span>
                </li>
              </ul>
            </div>

            {/* Bottom Full-Width VERIFY Button */}
            <button
              type="submit"
              disabled={verifying}
              style={{ backgroundColor: brandColor }}
              className="h-[50px] lg:h-[56px] w-full rounded-xl font-display text-[15px] lg:text-base font-extrabold uppercase tracking-wider text-white shadow-md hover:brightness-105 active:scale-[0.99] disabled:opacity-65 transition cursor-pointer"
            >
              {verifying ? 'VERIFYING...' : 'VERIFY'}
            </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
};
