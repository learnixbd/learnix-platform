import React, { useEffect, useState } from 'react';
import {
  ArrowDownLeft,
  ArrowUpRight,
  Check,
  ChevronRight,
  Copy,
  CreditCard,
  Link2,
  ShieldCheck,
  Sparkles,
  UserCheck,
  Users,
  Wallet,
} from 'lucide-react';
import { apiFetch } from '../lib/api';
import { collectHardwareFingerprint } from '../lib/hardwareFingerprint';
import { usePlatformConfig } from '../lib/platformConfig';

export interface WalletSummaryData {
  balanceCents: number;
  balanceTk: number;
  referralCode: string;
  referralRewardTk: number;
  totalReferrals: number;
  totalReferralEarnedTk: number;
  hasClaimedReferral: boolean;
  verifiedPhone: string | null;
  paymentGateways: {
    bkashNumber: string;
    nagadNumber: string;
  };
  referrals: Array<{
    id: string;
    friendName: string;
    rewardTk: number;
    platform: string;
    createdAt: string;
  }>;
  transactions: Array<{
    id: string;
    type: string;
    amountCents: number;
    amountTk: number;
    balanceAfterTk: number;
    provider: string | null;
    reference: string;
    senderPhone: string | null;
    note: string;
    createdAt: string;
  }>;
}

function FacebookBrandIcon() {
  return (
    <svg viewBox="0 0 24 24" className="h-4 w-4 fill-current" aria-hidden="true">
      <path d="M22 12.06C22 6.504 17.523 2 12 2S2 6.504 2 12.06c0 5.022 3.657 9.184 8.438 9.94v-7.03H7.898v-2.91h2.54V9.845c0-2.522 1.492-3.915 3.777-3.915 1.094 0 2.238.196 2.238.196v2.476h-1.26c-1.243 0-1.63.776-1.63 1.572v1.886h2.773l-.443 2.91h-2.33v7.03C18.343 21.244 22 17.082 22 12.06Z" />
    </svg>
  );
}

function WhatsAppBrandIcon() {
  return (
    <svg viewBox="0 0 24 24" className="h-4 w-4 fill-current" aria-hidden="true">
      <path d="M12.04 2C6.58 2 2.13 6.45 2.13 11.91c0 1.75.46 3.45 1.32 4.95L2.05 22l5.25-1.38c1.45.79 3.08 1.21 4.74 1.21 5.46 0 9.91-4.45 9.91-9.91C21.95 6.45 17.5 2 12.04 2Zm5.77 14.07c-.24.68-1.4 1.3-1.95 1.38-.5.08-1.13.11-1.83-.11-.42-.13-.97-.31-1.67-.61-2.94-1.27-4.86-4.23-5.01-4.43-.15-.2-1.2-1.59-1.2-3.04 0-1.45.76-2.16 1.03-2.46.27-.3.59-.37.79-.37.2 0 .4 0 .57.01.18.01.43-.07.67.51.25.6.84 2.06.91 2.21.07.15.12.33.02.53-.1.2-.15.32-.3.5-.15.17-.31.39-.44.52-.15.15-.3.31-.13.61.17.3.76 1.25 1.63 2.03 1.12 1 2.06 1.31 2.36 1.46.3.15.47.13.65-.07.17-.2.74-.86.94-1.16.2-.3.4-.25.67-.15.27.1 1.74.82 2.04.97.3.15.5.22.57.35.07.12.07.72-.17 1.4Z" />
    </svg>
  );
}

/**
 * Clean, Symmetrical Outer Profile Quick Cards:
 * - Neither the Refer card nor the Balance card exposes Taka (`৳`) amounts on the outer profile screen.
 * - Clicking Refer Card opens ONLY the Premium Referral Studio (Facebook/WhatsApp share, Copy Link, Active Referrals).
 * - Clicking Balance Card opens ONLY the Premium Virtual Balance Card & Activity View (zero Add Balance option).
 */
export const WalletProfileQuickCard: React.FC<{
  isDark: boolean;
  lang: 'bn' | 'en';
  balanceTk?: number;
  referralCode?: string;
  onOpenWallet: (initialSection: 'balance' | 'refer') => void;
  onToast?: (msg: string) => void;
}> = ({ isDark, lang, onOpenWallet }) => {
  const isBn = lang === 'bn';
  const { config: platformCfg } = usePlatformConfig();

  return (
    <div className={`grid grid-cols-1 ${platformCfg.referralEnabled ? 'sm:grid-cols-2' : ''} gap-3`}>
      {/* 1. Clean Premium Refer Card (No Taka shown on outer card) */}
      {platformCfg.referralEnabled && (
      <button
        type="button"
        onClick={() => onOpenWallet('refer')}
        className={`group relative overflow-hidden flex items-center justify-between gap-3.5 rounded-2xl border p-4 text-left cursor-pointer transition-all hover:-translate-y-0.5 ${
          isDark
            ? 'border-indigo-500/25 bg-gradient-to-br from-[#0F172A] via-[#111C38] to-[#0D1324] hover:border-indigo-400/50 shadow-[0_12px_28px_-12px_rgba(37,99,235,0.35)]'
            : 'border-indigo-200/80 bg-gradient-to-br from-[#EEF4FF] via-white to-[#F5F8FF] hover:border-indigo-300 shadow-sm'
        }`}
      >
        <div className="flex items-center gap-3 min-w-0">
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-[#1570EF] to-[#4F46E5] text-white shadow-md">
            <Users className="h-5 w-5" />
          </span>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <span
                className={`font-display text-[15px] font-extrabold truncate ${
                  isDark ? 'text-white' : 'text-[#0F172A]'
                }`}
              >
                {isBn ? 'রেফার প্রোগ্রাম' : 'Refer Program'}
              </span>
            </div>
            <p
              className={`text-[11.5px] font-medium truncate mt-0.5 ${
                isDark ? 'text-slate-400' : 'text-slate-500'
              }`}
            >
              {isBn ? 'বন্ধু ইনভাইট ও অ্যাক্টিভ রেফার' : 'Share link & active referrals'}
            </p>
          </div>
        </div>

        <span
          className="inline-flex items-center gap-1 rounded-xl px-3.5 py-2 text-xs font-extrabold text-white shadow-sm shrink-0 transition-transform group-hover:scale-[1.02]"
          style={{ background: 'linear-gradient(135deg, #1570EF 0%, #4F46E5 100%)' }}
        >
          <span>{isBn ? 'রেফার' : 'Refer'}</span>
          <ChevronRight className="h-3.5 w-3.5" />
        </span>
      </button>
      )}

      {/* 2. Clean Premium Balance Card (No Taka shown on outer card, No Add Money) */}
      <button
        type="button"
        onClick={() => onOpenWallet('balance')}
        className={`group relative overflow-hidden flex items-center justify-between gap-3.5 rounded-2xl border p-4 text-left cursor-pointer transition-all hover:-translate-y-0.5 ${
          isDark
            ? 'border-emerald-500/25 bg-gradient-to-br from-[#0B1D1B] via-[#0F2622] to-[#0D1520] hover:border-emerald-400/50 shadow-[0_12px_28px_-12px_rgba(16,185,129,0.3)]'
            : 'border-emerald-200/80 bg-gradient-to-br from-[#ECFDF5] via-white to-[#F0FDFA] hover:border-emerald-300 shadow-sm'
        }`}
      >
        <div className="flex items-center gap-3 min-w-0">
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-[#059669] to-[#0D9488] text-white shadow-md">
            <CreditCard className="h-5 w-5" />
          </span>
          <div className="min-w-0">
            <span
              className={`block font-display text-[15px] font-extrabold truncate ${
                isDark ? 'text-white' : 'text-[#0F172A]'
              }`}
            >
              {isBn ? 'ব্যালেন্স কার্ড' : 'Balance Card'}
            </span>
            <p
              className={`text-[11.5px] font-medium truncate mt-0.5 ${
                isDark ? 'text-slate-400' : 'text-slate-500'
              }`}
            >
              {isBn ? 'প্রোফাইল ওয়ালেট ও হিস্ট্রি' : 'View wallet card & history'}
            </p>
          </div>
        </div>

        <span
          className="inline-flex items-center gap-1 rounded-xl px-3.5 py-2 text-xs font-extrabold text-white shadow-sm shrink-0 transition-transform group-hover:scale-[1.02]"
          style={{ background: 'linear-gradient(135deg, #059669 0%, #0D9488 100%)' }}
        >
          <span>{isBn ? 'দেখো' : 'Open'}</span>
          <ChevronRight className="h-3.5 w-3.5" />
        </span>
      </button>
    </div>
  );
};

export const WalletReferralSubView: React.FC<{
  isDark: boolean;
  lang: 'bn' | 'en';
  initialSection?: 'balance' | 'refer' | 'topup';
  defaultPhone?: string;
  onBalanceChanged: () => void;
  onToast: (msg: string) => void;
}> = ({
  isDark,
  lang,
  initialSection = 'refer',
  defaultPhone = '',
  onBalanceChanged,
  onToast,
}) => {
  const isBn = lang === 'bn';
  const viewMode: 'refer' | 'balance' =
    initialSection === 'balance' || initialSection === 'topup' ? 'balance' : 'refer';

  const [summary, setSummary] = useState<WalletSummaryData | null>(null);
  const [loading, setLoading] = useState(true);

  // Referral claim states
  const [friendCode, setFriendCode] = useState(() => {
    try {
      return localStorage.getItem('learnix_pending_ref') || '';
    } catch {
      return '';
    }
  });
  const [claimPhone, setClaimPhone] = useState(defaultPhone);
  const [claimBusy, setClaimBusy] = useState(false);
  const [claimError, setClaimError] = useState('');
  const [copiedRef, setCopiedRef] = useState<'code' | 'link' | null>(null);

  const loadSummary = () => {
    setLoading(true);
    apiFetch<WalletSummaryData>('/wallet/summary')
      .then((res) => {
        setSummary(res);
        if (res.verifiedPhone) {
          setClaimPhone((prev) => prev || res.verifiedPhone || '');
        }
      })
      .catch(() => {})
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    loadSummary();
  }, []);

  const cardBg = isDark
    ? 'bg-[#111827] border-slate-800 text-slate-100'
    : 'bg-white border-slate-200/90 text-[#0F172A] shadow-sm';
  const inputBg = isDark
    ? 'border-slate-700 bg-[#1A2333] text-white placeholder-slate-400 focus:border-[#1570EF]'
    : 'border-slate-300 bg-[#F8FAFC] text-slate-900 placeholder-slate-400 focus:border-[#1570EF]';

  const referralCode = summary?.referralCode || '';
  const referralLink = referralCode
    ? `${window.location.origin}/signup?ref=${encodeURIComponent(referralCode)}`
    : '';

  const handleCopyRef = async (kind: 'code' | 'link') => {
    const val = kind === 'code' ? referralCode : referralLink;
    if (!val) return;
    try {
      await navigator.clipboard.writeText(val);
      setCopiedRef(kind);
      onToast(
        kind === 'code'
          ? isBn
            ? 'রেফার কোড কপি হয়েছে!'
            : 'Referral code copied!'
          : isBn
            ? 'রেফার লিংক কপি হয়েছে!'
            : 'Referral link copied!'
      );
      window.setTimeout(() => setCopiedRef(null), 2000);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleShareWhatsApp = () => {
    if (!referralLink) return;
    const msg = isBn
      ? `Learnix-এ আমার রেফার কোড (${referralCode}) দিয়ে জয়েন করে ক্লাস ও মডেল টেস্ট শুরু করো: ${referralLink}`
      : `Join Learnix using my referral code (${referralCode}) and start learning: ${referralLink}`;
    window.open(
      `https://wa.me/?text=${encodeURIComponent(msg)}`,
      '_blank',
      'noopener,noreferrer'
    );
  };

  const handleShareFacebook = () => {
    if (!referralLink) return;
    const quote = isBn
      ? `Learnix-এ আমার রেফার কোড ${referralCode} দিয়ে জয়েন করো!`
      : `Join Learnix with my referral code ${referralCode}!`;
    window.open(
      `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(referralLink)}&quote=${encodeURIComponent(quote)}`,
      '_blank',
      'noopener,noreferrer'
    );
  };

  const handleClaimReferral = async (e: React.FormEvent) => {
    e.preventDefault();
    setClaimError('');
    if (!friendCode.trim()) {
      setClaimError(isBn ? 'বন্ধুর রেফার কোড লিখো।' : 'Enter your friend’s referral code.');
      return;
    }
    if (!claimPhone.trim() || claimPhone.replace(/\D+/g, '').length < 11) {
      setClaimError(
        isBn ? 'তোমার সঠিক ১১ ডিজিটের মোবাইল নম্বর দাও।' : 'Enter your valid 11-digit phone number.'
      );
      return;
    }

    setClaimBusy(true);
    try {
      const hwFp = await collectHardwareFingerprint();
      const res = await apiFetch<{ message: string }>('/wallet/referral/claim', {
        method: 'POST',
        body: JSON.stringify({
          referralCode: friendCode.trim().toUpperCase(),
          phone: claimPhone.trim(),
          hardwareFingerprint: hwFp,
        }),
      });
      try {
        localStorage.removeItem('learnix_pending_ref');
      } catch {
        // ignore storage errors
      }
      setFriendCode('');
      onToast(res.message);
      loadSummary();
      onBalanceChanged();
    } catch (err) {
      setClaimError(err instanceof Error ? err.message : 'Referral verification failed');
    } finally {
      setClaimBusy(false);
    }
  };

  if (loading && !summary) {
    return (
      <div className="max-w-2xl lg:max-w-none lg:px-[clamp(2rem,3.6vw,6rem)] mx-auto px-4 pt-3 space-y-4">
        <div className="h-44 rounded-3xl skeleton-shimmer" />
        <div className="h-60 rounded-2xl skeleton-shimmer" />
      </div>
    );
  }

  // =========================================================================
  // VIEW A: DEDICATED PREMIUM BALANCE CARD VIEW (Clean Balance Only, No Top-Up)
  // =========================================================================
  if (viewMode === 'balance') {
    return (
      <div className="max-w-2xl lg:max-w-none lg:px-[clamp(2rem,3.6vw,6rem)] mx-auto px-4 pt-2 pb-14 space-y-5 lg:space-y-0 lg:grid lg:grid-cols-12 lg:gap-8 lg:items-start">
        {/* Luxury Virtual Balance Card */}
        <div
          className="lg:col-span-5 relative overflow-hidden rounded-3xl p-6 sm:p-7 text-white shadow-[0_22px_50px_-15px_rgba(6,78,59,0.65)]"
          style={{
            background:
              'linear-gradient(135deg, #042F2E 0%, #065F46 48%, #0F766E 100%)',
          }}
        >
          {/* Decorative Ambient Circles */}
          <div className="pointer-events-none absolute -right-10 -top-10 h-40 w-40 rounded-full bg-emerald-300/15 blur-2xl" />
          <div className="pointer-events-none absolute -bottom-12 left-10 h-36 w-36 rounded-full bg-teal-300/10 blur-2xl" />

          <div className="relative z-10 space-y-6">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-white/15 backdrop-blur-xs border border-white/20">
                  <Wallet className="h-5 w-5 text-emerald-100" />
                </span>
                <div>
                  <p className="text-[11px] font-extrabold uppercase tracking-[0.14em] text-emerald-200">
                    LEARNIX WALLET CARD
                  </p>
                  <p className="text-xs font-semibold text-emerald-100/85">
                    {isBn ? 'প্রোফাইল ব্যালেন্স' : 'Verified Profile Balance'}
                  </p>
                </div>
              </div>

              <span className="inline-flex items-center gap-1 rounded-full border border-emerald-300/35 bg-emerald-400/15 px-3 py-1 text-[11px] font-extrabold text-emerald-100">
                <ShieldCheck className="h-3.5 w-3.5" />
                <span>ACTIVE</span>
              </span>
            </div>

            <div>
              <p className="text-xs font-semibold text-emerald-100/80">
                {isBn ? 'উপলব্ধ ব্যালেন্স' : 'Available Balance'}
              </p>
              <div className="mt-1 font-display text-4xl sm:text-[42px] font-extrabold tracking-tight tabular-nums text-white">
                ৳{(summary?.balanceTk ?? 0).toLocaleString('en-IN')}
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-white/15 pt-4 text-xs text-emerald-100/90">
              <span>
                {isBn
                  ? 'কোর্স এনরোলমেন্ট পেজে Profile Balance সিলেক্ট করে সরাসরি পেমেন্ট করা যাবে'
                  : 'Select Profile Balance at Course Checkout to pay directly'}
              </span>
              <span className="font-mono text-[11px] font-bold tracking-widest text-emerald-200">
                •••• {referralCode ? referralCode.slice(-4) : 'LNX'}
              </span>
            </div>
          </div>
        </div>

        {/* Clean Balance Activity & History Card */}
        <div className={`lg:col-span-7 rounded-2xl border p-5 sm:p-6 space-y-4 ${cardBg}`}>
          <div className="flex items-center justify-between">
            <h3 className="text-base font-extrabold">
              {isBn ? 'ব্যালেন্স হিস্ট্রি' : 'Balance Activity'}
            </h3>
            <span className="text-xs font-bold text-slate-400">
              {summary?.transactions.length || 0} {isBn ? 'টি লেনদেন' : 'entries'}
            </span>
          </div>

          {!summary || summary.transactions.length === 0 ? (
            <div
              className={`rounded-2xl border py-9 px-4 text-center space-y-1.5 ${
                isDark ? 'border-slate-800 bg-[#0D1322]' : 'border-slate-100 bg-slate-50/70'
              }`}
            >
              <p className="text-sm font-bold">
                {isBn ? 'এখনো কোনো ব্যালেন্স লেনদেন হয়নি' : 'No balance activity yet'}
              </p>
              <p className="text-xs text-slate-400">
                {isBn
                  ? 'রেফার বোনাস এবং কোর্স পেমেন্টের হিসাব এখানে দেখা যাবে।'
                  : 'Your referral rewards and course balance deductions will appear here.'}
              </p>
            </div>
          ) : (
            <div className="divide-y divide-slate-200/60 dark:divide-slate-800">
              {summary.transactions.map((tx) => {
                const isCredit = tx.amountCents >= 0;
                return (
                  <div key={tx.id} className="flex items-center justify-between gap-3 py-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <span
                        className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${
                          isCredit
                            ? 'bg-emerald-500/15 text-emerald-500'
                            : 'bg-rose-500/15 text-rose-500'
                        }`}
                      >
                        {isCredit ? (
                          <ArrowDownLeft className="h-4 w-4" />
                        ) : (
                          <ArrowUpRight className="h-4 w-4" />
                        )}
                      </span>
                      <div className="min-w-0">
                        <p className="text-xs sm:text-sm font-bold truncate">{tx.note}</p>
                        <p className="text-[11px] text-slate-400">
                          {new Date(tx.createdAt).toLocaleDateString()}
                        </p>
                      </div>
                    </div>
                    <span
                      className={`font-display text-sm font-extrabold tabular-nums shrink-0 ${
                        isCredit ? 'text-emerald-500' : 'text-rose-500'
                      }`}
                    >
                      {isCredit ? '+' : '-'}৳{Math.abs(Math.round(tx.amountTk))}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    );
  }

  // =========================================================================
  // VIEW B: DEDICATED PREMIUM REFERRAL STUDIO (FB, WhatsApp, Link Copy, Active Referrals)
  // =========================================================================
  return (
    <div className="max-w-2xl lg:max-w-none lg:px-[clamp(2rem,3.6vw,6rem)] mx-auto px-4 pt-2 pb-14 space-y-5 lg:space-y-0 lg:grid lg:grid-cols-12 lg:gap-8 lg:items-start">
      <div className="lg:col-span-6 space-y-5">
      {/* Referral Hero Card */}
      <div
        className="relative overflow-hidden rounded-3xl p-6 sm:p-7 text-white shadow-[0_22px_50px_-15px_rgba(21,112,239,0.55)]"
        style={{
          background: 'linear-gradient(135deg, #0F172A 0%, #1D4ED8 52%, #4F46E5 100%)',
        }}
      >
        <div className="pointer-events-none absolute -right-12 -top-12 h-44 w-44 rounded-full bg-sky-400/20 blur-2xl" />

        <div className="relative z-10 space-y-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="space-y-1.5 max-w-md">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-white/15 px-3 py-1 text-[11px] font-extrabold uppercase tracking-wider text-sky-100 backdrop-blur-xs">
                <Sparkles className="h-3.5 w-3.5" />
                <span>{isBn ? 'প্রিমিয়াম রেফার প্রোগ্রাম' : 'Learnix Referral Program'}</span>
              </span>
              <h2 className="font-display text-2xl sm:text-[26px] font-extrabold leading-snug text-white">
                {isBn
                  ? 'বন্ধুদের শেয়ার করো এবং প্রোফাইল ব্যালেন্স অর্জন করো'
                  : 'Invite Friends & Grow Together'}
              </h2>
              <p className="text-xs text-sky-100/85 leading-relaxed">
                {isBn
                  ? 'প্রতিটি ভেরিফাইড অ্যাক্টিভ রেফারে তোমার প্রোফাইল ব্যালেন্সে রিওয়ার্ড যুক্ত হবে।'
                  : 'Share your invite link on WhatsApp or Facebook and track every active referral below.'}
              </p>
            </div>
          </div>

          {/* Active Referrals Counter Grid */}
          <div className="grid grid-cols-2 gap-3">
            <div className="rounded-2xl border border-white/15 bg-white/10 px-4 py-3.5 backdrop-blur-xs">
              <div className="flex items-center gap-2 text-sky-100 text-xs font-semibold">
                <UserCheck className="h-4 w-4 text-emerald-300" />
                <span>{isBn ? 'অ্যাক্টিভ রেফার' : 'Active Referrals'}</span>
              </div>
              <p className="mt-1 font-display text-2xl sm:text-3xl font-extrabold tabular-nums text-white">
                {summary?.totalReferrals ?? 0}
              </p>
            </div>

            <div className="rounded-2xl border border-white/15 bg-white/10 px-4 py-3.5 backdrop-blur-xs">
              <div className="flex items-center gap-2 text-sky-100 text-xs font-semibold">
                <Sparkles className="h-4 w-4 text-amber-300" />
                <span>{isBn ? 'প্রতি অ্যাক্টিভ রেফার' : 'Per Active Referral'}</span>
              </div>
              <p className="mt-1 font-display text-2xl sm:text-3xl font-extrabold tabular-nums text-white">
                +৳{summary?.referralRewardTk ?? 50}
              </p>
            </div>
          </div>
        </div>
      </div>

      {/* Share & Copy Link Studio Card */}
      <div className={`rounded-2xl border p-5 sm:p-6 space-y-4 ${cardBg}`}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-base font-extrabold">
              {isBn ? 'তোমার রেফার লিংক ও কোড' : 'Your Referral Link & Code'}
            </h3>
            <p className={`text-xs mt-0.5 ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
              {isBn
                ? 'এক ক্লিকে লিংক কপি করো অথবা সরাসরি Facebook ও WhatsApp-এ শেয়ার করো'
                : 'Copy your invite link or share directly to Facebook and WhatsApp'}
            </p>
          </div>

          <button
            type="button"
            onClick={() => handleCopyRef('code')}
            className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-extrabold cursor-pointer transition ${
              isDark
                ? 'border-sky-500/30 bg-sky-500/10 text-sky-300 hover:bg-sky-500/20'
                : 'border-sky-200 bg-sky-50 text-[#1570EF] hover:bg-sky-100'
            }`}
          >
            <span>Code: {referralCode || '...'}</span>
            {copiedRef === 'code' ? (
              <Check className="h-3.5 w-3.5 text-emerald-500" />
            ) : (
              <Copy className="h-3.5 w-3.5" />
            )}
          </button>
        </div>

        {/* Invite Link Bar + Copy Link Button */}
        <div
          className={`flex items-center justify-between gap-2 rounded-xl border p-2.5 pl-3.5 ${
            isDark ? 'border-slate-700 bg-[#0B1120]' : 'border-slate-200 bg-slate-50'
          }`}
        >
          <div className="flex items-center gap-2 min-w-0">
            <Link2 className="h-4 w-4 shrink-0 text-[#1570EF]" />
            <span className="text-xs font-semibold truncate select-all">
              {referralLink || 'Loading referral link...'}
            </span>
          </div>

          <button
            type="button"
            onClick={() => handleCopyRef('link')}
            className="inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-extrabold text-white shadow-xs shrink-0 cursor-pointer transition hover:brightness-105"
            style={{ backgroundColor: '#1570EF' }}
          >
            {copiedRef === 'link' ? (
              <>
                <Check className="h-3.5 w-3.5" />
                <span>{isBn ? 'কপি হয়েছে' : 'Copied'}</span>
              </>
            ) : (
              <>
                <Copy className="h-3.5 w-3.5" />
                <span>{isBn ? 'লিংক কপি' : 'Copy Link'}</span>
              </>
            )}
          </button>
        </div>

        {/* Social Share Buttons: WhatsApp + Facebook */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
          <button
            type="button"
            onClick={handleShareWhatsApp}
            className="flex h-11 items-center justify-center gap-2 rounded-xl text-xs sm:text-sm font-extrabold text-white shadow-sm transition hover:brightness-105 active:scale-[0.99] cursor-pointer"
            style={{ backgroundColor: '#25D366' }}
          >
            <WhatsAppBrandIcon />
            <span>{isBn ? 'WhatsApp-এ শেয়ার করো' : 'Share on WhatsApp'}</span>
          </button>

          <button
            type="button"
            onClick={handleShareFacebook}
            className="flex h-11 items-center justify-center gap-2 rounded-xl text-xs sm:text-sm font-extrabold text-white shadow-sm transition hover:brightness-105 active:scale-[0.99] cursor-pointer"
            style={{ backgroundColor: '#1877F2' }}
          >
            <FacebookBrandIcon />
            <span>{isBn ? 'Facebook-এ শেয়ার করো' : 'Share on Facebook'}</span>
          </button>
        </div>

        {/* Hardware Security Rule */}
        <div
          className={`flex items-start gap-2.5 rounded-xl border p-3.5 text-xs ${
            isDark
              ? 'border-slate-700/80 bg-slate-800/50 text-slate-300'
              : 'border-slate-200 bg-slate-50 text-slate-600'
          }`}
        >
          <ShieldCheck className="h-4 w-4 shrink-0 mt-0.5 text-emerald-500" />
          <span>
            {isBn
              ? 'প্রতিটি অ্যাক্টিভ রেফারের জন্য আলাদা ডিভাইস, আলাদা মোবাইল নম্বর এবং নতুন অ্যাকাউন্ট হতে হবে।'
              : 'Each active referral requires a separate physical device, unique phone number, and new account.'}
          </span>
        </div>
      </div>

      </div>

      <div className="lg:col-span-6 space-y-5">
      {/* Active Referrals Member List */}
      <div className={`rounded-2xl border p-5 sm:p-6 space-y-3.5 ${cardBg}`}>
        <div className="flex items-center justify-between">
          <h3 className="text-base font-extrabold">
            {isBn ? 'অ্যাক্টিভ রেফার তালিকা' : 'Active Referrals'}
          </h3>
          <span className="rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-xs font-extrabold text-emerald-500">
            {summary?.totalReferrals ?? 0} {isBn ? 'জন অ্যাক্টিভ' : 'Active'}
          </span>
        </div>

        {!summary || summary.referrals.length === 0 ? (
          <div
            className={`rounded-xl border py-7 px-4 text-center text-xs ${
              isDark
                ? 'border-slate-800 bg-[#0D1322] text-slate-400'
                : 'border-slate-100 bg-slate-50 text-slate-500'
            }`}
          >
            {isBn
              ? 'এখনো কোনো অ্যাক্টিভ রেফার নেই। উপরের বাটন থেকে বন্ধুদের লিংক শেয়ার করো!'
              : 'No active referrals yet. Share your link on WhatsApp or Facebook to get started!'}
          </div>
        ) : (
          <div className="divide-y divide-slate-200/60 dark:divide-slate-800">
            {summary.referrals.map((ref) => (
              <div key={ref.id} className="flex items-center justify-between gap-3 py-2.5">
                <div className="flex items-center gap-3 min-w-0">
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-emerald-500/15 text-xs font-extrabold text-emerald-500">
                    {ref.friendName.charAt(0).toUpperCase()}
                  </span>
                  <div className="min-w-0">
                    <p className="text-xs sm:text-sm font-bold truncate">{ref.friendName}</p>
                    <p className="text-[11px] text-slate-400">
                      {new Date(ref.createdAt).toLocaleDateString()} · Active
                    </p>
                  </div>
                </div>
                <span className="rounded-lg bg-emerald-500/15 px-2.5 py-1 text-xs font-extrabold text-emerald-500">
                  Verified
                </span>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Apply Friend's Referral Code (Only if this user hasn't claimed one yet) */}
      {!summary?.hasClaimedReferral && (
        <form
          onSubmit={handleClaimReferral}
          className={`rounded-2xl border p-5 sm:p-6 space-y-4 ${cardBg}`}
        >
          <div className="space-y-1">
            <h3 className="text-base font-extrabold">
              {isBn ? 'বন্ধুর রেফার কোড আছে?' : 'Have a Friend’s Referral Code?'}
            </h3>
            <p className={`text-xs ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
              {isBn
                ? 'বন্ধুর রেফার কোড এবং তোমার মোবাইল নম্বর দিয়ে সাবমিট করো।'
                : 'Submit your friend’s referral code with your phone number.'}
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <input
              type="text"
              value={friendCode}
              onChange={(e) => setFriendCode(e.target.value.toUpperCase())}
              placeholder={isBn ? 'রেফার কোড (যেমন: LX8K3M9Q)' : 'Referral Code (e.g. LX8K3M9Q)'}
              className={`w-full rounded-xl border px-3.5 py-2.5 text-sm font-bold uppercase outline-none ${inputBg}`}
            />
            <input
              type="tel"
              value={claimPhone}
              onChange={(e) => setClaimPhone(e.target.value)}
              placeholder={isBn ? 'তোমার মোবাইল নম্বর (01XXXXXXXXX)' : 'Your Phone (01XXXXXXXXX)'}
              className={`w-full rounded-xl border px-3.5 py-2.5 text-sm font-semibold outline-none ${inputBg}`}
            />
          </div>

          {claimError && <p className="text-xs font-semibold text-rose-500">{claimError}</p>}

          <button
            type="submit"
            disabled={claimBusy}
            className="rounded-xl px-5 py-2.5 text-xs sm:text-sm font-extrabold shadow-sm disabled:opacity-60 cursor-pointer"
            style={{ backgroundColor: '#1570EF', color: '#FFFFFF' }}
          >
            {claimBusy
              ? isBn
                ? 'যাচাই হচ্ছে...'
                : 'Verifying Device...'
              : isBn
                ? 'রেফার কোড সাবমিট করো'
                : 'Verify & Apply Referral Code'}
          </button>
        </form>
      )}
      </div>
    </div>
  );
};
