import React, { useEffect, useState } from 'react';
import {
  Wallet,
  Users,
  Copy,
  Check,
  Share2,
  PlusCircle,
  ShieldCheck,
  ArrowUpRight,
  ArrowDownLeft,
} from 'lucide-react';
import { apiFetch } from '../lib/api';
import { collectHardwareFingerprint } from '../lib/hardwareFingerprint';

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

export const WalletProfileQuickCard: React.FC<{
  isDark: boolean;
  lang: 'bn' | 'en';
  balanceTk: number;
  referralCode: string;
  onOpenWallet: (initialSection: 'topup' | 'refer') => void;
  onToast: (msg: string) => void;
}> = ({ isDark, lang, balanceTk, referralCode, onOpenWallet, onToast }) => {
  const isBn = lang === 'bn';

  const copyCode = async (e: React.MouseEvent) => {
    e.stopPropagation();
    if (!referralCode) return;
    try {
      await navigator.clipboard.writeText(referralCode);
      onToast(isBn ? `রেফার কোড (${referralCode}) কপি হয়েছে!` : `Referral code ${referralCode} copied!`);
    } catch {
      // ignore clipboard errors
    }
  };

  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
      {/* Balance + Add Money Card */}
      <div
        onClick={() => onOpenWallet('topup')}
        role="button"
        tabIndex={0}
        onKeyDown={(e) => e.key === 'Enter' && onOpenWallet('topup')}
        className={`flex items-center justify-between gap-3 rounded-2xl border p-4 cursor-pointer transition-all ${
          isDark
            ? 'border-emerald-500/25 bg-gradient-to-br from-[#0d1f1c] to-[#111827] hover:border-emerald-500/45'
            : 'border-emerald-200 bg-gradient-to-br from-[#ECFDF5] to-white shadow-sm hover:border-emerald-300'
        }`}
      >
        <div className="space-y-1">
          <div className="flex items-center gap-1.5 text-xs font-bold text-emerald-500">
            <Wallet className="h-4 w-4" />
            <span>{isBn ? 'প্রোফাইল ব্যালেন্স' : 'Profile Balance'}</span>
          </div>
          <p
            className={`font-display text-2xl font-extrabold ${
              isDark ? 'text-white' : 'text-slate-900'
            }`}
          >
            ৳{balanceTk}
          </p>
          <p className={`text-[11.5px] ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
            bKash / Nagad · Course Buy
          </p>
        </div>

        <span
          className="inline-flex items-center gap-1 rounded-xl px-3 py-2 text-xs font-extrabold shadow-sm shrink-0"
          style={{ backgroundColor: '#059669', color: '#FFFFFF' }}
        >
          <PlusCircle className="h-3.5 w-3.5" />
          <span>{isBn ? 'অ্যাড মানি' : 'Add Money'}</span>
        </span>
      </div>

      {/* Refer & Earn 50 TK Card */}
      <div
        onClick={() => onOpenWallet('refer')}
        role="button"
        tabIndex={0}
        onKeyDown={(e) => e.key === 'Enter' && onOpenWallet('refer')}
        className={`flex items-center justify-between gap-3 rounded-2xl border p-4 cursor-pointer transition-all ${
          isDark
            ? 'border-sky-500/25 bg-gradient-to-br from-[#0d182e] to-[#111827] hover:border-sky-500/45'
            : 'border-sky-200 bg-gradient-to-br from-[#EFF6FF] to-white shadow-sm hover:border-sky-300'
        }`}
      >
        <div className="space-y-1 min-w-0">
          <div className="flex items-center gap-1.5 text-xs font-bold text-[#1570EF]">
            <Users className="h-4 w-4" />
            <span>{isBn ? 'রেফার করে আয়' : 'Refer & Earn'}</span>
          </div>
          <p
            className={`font-display text-xl font-extrabold ${
              isDark ? 'text-white' : 'text-slate-900'
            }`}
          >
            {isBn ? 'প্রতি রেফারে ৳৫০' : '৳50 / Referral'}
          </p>
          <p className={`text-[11.5px] truncate ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
            {referralCode ? `Code: ${referralCode}` : isBn ? 'কোড শেয়ার করো' : 'Share your code'}
          </p>
        </div>

        <button
          type="button"
          onClick={copyCode}
          className="inline-flex items-center gap-1 rounded-xl px-3 py-2 text-xs font-extrabold shadow-sm shrink-0 cursor-pointer"
          style={{ backgroundColor: '#1570EF', color: '#FFFFFF' }}
        >
          <Copy className="h-3.5 w-3.5" />
          <span>{isBn ? 'কপি কোড' : 'Copy'}</span>
        </button>
      </div>
    </div>
  );
};

export const WalletReferralSubView: React.FC<{
  isDark: boolean;
  lang: 'bn' | 'en';
  initialSection?: 'topup' | 'refer';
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
  const [summary, setSummary] = useState<WalletSummaryData | null>(null);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<'refer' | 'topup'>(initialSection);

  // Top-up states
  const [gateway, setGateway] = useState<'BKASH' | 'NAGAD'>('BKASH');
  const [amountTk, setAmountTk] = useState<string>('100');
  const [senderPhone, setSenderPhone] = useState(defaultPhone);
  const [trxId, setTrxId] = useState('');
  const [topupBusy, setTopupBusy] = useState(false);
  const [topupError, setTopupError] = useState('');
  const [copiedMerchant, setCopiedMerchant] = useState(false);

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
          setSenderPhone((prev) => prev || res.verifiedPhone || '');
          setClaimPhone((prev) => prev || res.verifiedPhone || '');
        }
      })
      .catch(() => {})
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    setActiveTab(initialSection);
  }, [initialSection]);

  useEffect(() => {
    loadSummary();
  }, []);

  const cardBg = isDark
    ? 'bg-[#111827] border-slate-800 text-slate-100'
    : 'bg-white border-slate-200/90 text-[#0F172A]';
  const inputBg = isDark
    ? 'border-slate-700 bg-[#1A2333] text-white placeholder-slate-400 focus:border-[#1570EF]'
    : 'border-slate-300 bg-[#F8FAFC] text-slate-900 placeholder-slate-400 focus:border-[#1570EF]';

  const referralCode = summary?.referralCode || '';
  const referralLink = referralCode
    ? `${window.location.origin}/auth?mode=register&ref=${encodeURIComponent(referralCode)}`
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

  const handleShareReferral = async () => {
    if (!referralCode) return;
    const shareText = `Join Learnix using my referral code ${referralCode} and start learning! ${referralLink}`;
    if (navigator.share) {
      try {
        await navigator.share({
          title: 'Learnix Refer & Earn',
          text: shareText,
          url: referralLink,
        });
        return;
      } catch {
        // fallback to copy
      }
    }
    void handleCopyRef('link');
  };

  const handleTopupSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setTopupError('');
    const parsedAmt = parseInt(amountTk, 10);
    if (!Number.isFinite(parsedAmt) || parsedAmt < 10) {
      setTopupError(isBn ? 'সর্বনিম্ন ১০ টাকা অ্যাড করা যাবে।' : 'Minimum top-up amount is ৳10.');
      return;
    }
    if (!senderPhone.trim() || senderPhone.replace(/\D+/g, '').length < 11) {
      setTopupError(
        isBn ? 'সঠিক ১১ ডিজিটের মোবাইল নম্বর দাও।' : 'Enter a valid 11-digit mobile number.'
      );
      return;
    }
    if (!trxId.trim() || trxId.trim().length < 6) {
      setTopupError(
        isBn ? 'সঠিক Transaction ID (TrxID) দাও।' : 'Enter a valid Transaction ID (TrxID).'
      );
      return;
    }

    setTopupBusy(true);
    try {
      const res = await apiFetch<{ message: string }>('/wallet/topup', {
        method: 'POST',
        body: JSON.stringify({
          method: gateway,
          amountTk: parsedAmt,
          senderPhone: senderPhone.trim(),
          transactionId: trxId.trim().toUpperCase(),
        }),
      });
      setTrxId('');
      onToast(res.message);
      loadSummary();
      onBalanceChanged();
    } catch (err) {
      setTopupError(err instanceof Error ? err.message : 'Top-up failed');
    } finally {
      setTopupBusy(false);
    }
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

  const merchantNum =
    gateway === 'BKASH'
      ? summary?.paymentGateways.bkashNumber || '01700-000000'
      : summary?.paymentGateways.nagadNumber || '01800-000000';

  if (loading && !summary) {
    return (
      <div className="max-w-3xl mx-auto px-4 pt-3 space-y-4">
        <div className="h-36 rounded-2xl skeleton-shimmer" />
        <div className="h-64 rounded-2xl skeleton-shimmer" />
      </div>
    );
  }

  return (
    <div className="max-w-3xl mx-auto px-4 pt-2 pb-12 space-y-5">
      {/* Top Wallet Hero Banner */}
      <div
        className="rounded-3xl p-6 text-white shadow-xl space-y-4"
        style={{
          background: 'linear-gradient(135deg, #064E3B 0%, #047857 52%, #0D9488 100%)',
        }}
      >
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1">
            <p className="text-xs font-bold uppercase tracking-wider text-emerald-100">
              {isBn ? 'উপলব্ধ প্রোফাইল ব্যালেন্স' : 'Available Profile Balance'}
            </p>
            <h2 className="font-display text-4xl font-extrabold tracking-tight text-white">
              ৳{summary?.balanceTk ?? 0}
            </h2>
            <p className="text-xs text-emerald-100/90">
              {isBn
                ? 'এই ব্যালেন্স দিয়ে সরাসরি যেকোনো কোর্স কিনতে পারবে'
                : 'Use this balance directly to buy any course on Learnix'}
            </p>
          </div>

          <div className="flex gap-3 text-right">
            <div className="rounded-2xl bg-black/20 px-4 py-2.5 backdrop-blur-sm">
              <p className="text-[11px] text-emerald-100">
                {isBn ? 'মোট রেফার' : 'Referrals'}
              </p>
              <p className="font-display text-lg font-extrabold text-white">
                {summary?.totalReferrals ?? 0}
              </p>
            </div>
            <div className="rounded-2xl bg-black/20 px-4 py-2.5 backdrop-blur-sm">
              <p className="text-[11px] text-emerald-100">
                {isBn ? 'রেফার আয়' : 'Earned'}
              </p>
              <p className="font-display text-lg font-extrabold text-white">
                ৳{summary?.totalReferralEarnedTk ?? 0}
              </p>
            </div>
          </div>
        </div>

        {/* Mode Switch Tabs */}
        <div className="grid grid-cols-2 gap-2 pt-1">
          <button
            type="button"
            onClick={() => setActiveTab('refer')}
            className={`rounded-xl py-2.5 text-xs sm:text-sm font-extrabold transition-all cursor-pointer ${
              activeTab === 'refer'
                ? 'bg-white text-emerald-950 shadow'
                : 'bg-black/20 text-white hover:bg-black/30'
            }`}
          >
            {isBn ? 'রেফার করে ৳৫০ আয়' : 'Refer & Earn ৳50'}
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('topup')}
            className={`rounded-xl py-2.5 text-xs sm:text-sm font-extrabold transition-all cursor-pointer ${
              activeTab === 'topup'
                ? 'bg-white text-emerald-950 shadow'
                : 'bg-black/20 text-white hover:bg-black/30'
            }`}
          >
            {isBn ? 'bKash / Nagad ব্যালেন্স অ্যাড' : 'Add Money (bKash / Nagad)'}
          </button>
        </div>
      </div>

      {/* TAB 1: REFER & EARN 50 TK (HARDWARE PROTECTED) */}
      {activeTab === 'refer' && (
        <div className="space-y-5">
          <div className={`rounded-2xl border p-5 sm:p-6 space-y-4 ${cardBg}`}>
            <div className="space-y-1">
              <h3 className="text-lg font-extrabold">
                {isBn
                  ? 'বন্ধুকে রেফার করো, প্রতি রেফারে ৳৫০ পাও!'
                  : 'Invite Friends & Earn ৳50 Per Referral!'}
              </h3>
              <p className={`text-xs sm:text-sm ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                {isBn
                  ? 'তোমার রেফার কোড বা লিংক শেয়ার করো। বন্ধু নতুন ডিভাইস, আলাদা ফোন নম্বর ও নতুন আইডি থেকে যুক্ত হলেই তোমার ব্যালেন্সে সাথে সাথে ৳৫০ যোগ হবে।'
                  : 'Share your unique code. When a friend joins from a separate device, unique phone number, and new account, ৳50 is credited instantly.'}
              </p>
            </div>

            {/* Code Box */}
            <div
              className={`flex flex-wrap items-center justify-between gap-3 rounded-2xl border p-4 ${
                isDark ? 'border-slate-700 bg-[#0d1426]' : 'border-slate-200 bg-slate-50'
              }`}
            >
              <div>
                <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                  {isBn ? 'তোমার রেফার কোড' : 'Your Referral Code'}
                </p>
                <p className="font-display text-2xl font-black tracking-widest text-[#1570EF] mt-0.5">
                  {referralCode || '...'}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => handleCopyRef('code')}
                  className="inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-extrabold shadow-sm cursor-pointer"
                  style={{ backgroundColor: '#1570EF', color: '#FFFFFF' }}
                >
                  {copiedRef === 'code' ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                  <span>{isBn ? 'কোড কপি' : 'Copy Code'}</span>
                </button>

                <button
                  type="button"
                  onClick={handleShareReferral}
                  className="inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-extrabold shadow-sm cursor-pointer"
                  style={{ backgroundColor: '#059669', color: '#FFFFFF' }}
                >
                  <Share2 className="h-3.5 w-3.5" />
                  <span>{isBn ? 'লিংক শেয়ার' : 'Share Link'}</span>
                </button>
              </div>
            </div>

            {/* Hardware Anti-Fraud Rule Notice */}
            <div
              className={`flex items-start gap-2.5 rounded-xl border p-3.5 text-xs ${
                isDark
                  ? 'border-amber-500/25 bg-amber-500/10 text-amber-200'
                  : 'border-amber-200 bg-amber-50 text-amber-900'
              }`}
            >
              <ShieldCheck className="h-4 w-4 shrink-0 mt-0.5 text-amber-500" />
              <span>
                {isBn
                  ? 'হার্ডওয়্যার সিকিউরিটি নিয়ম: আলাদা ডিভাইস + আলাদা ফোন নম্বর + আলাদা আইডি হতে হবে। একই ফোন বা কম্পিউটার থেকে একাধিক আইডি খুলে রেফার করা যাবে না।'
                  : 'Hardware Security Policy: Each referral requires a separate physical device, separate phone number, and separate account ID. Multiple claims on the same device are blocked.'}
              </span>
            </div>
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
                    ? 'বন্ধুর রেফার কোড এবং তোমার মোবাইল নম্বর দিয়ে সাবমিট করো (প্রতি ডিভাইস ও অ্যাকাউন্টে একবার)।'
                    : 'Submit your friend’s referral code with your phone number (once per device & account).'}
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

              {claimError && (
                <p className="text-xs font-semibold text-rose-500">{claimError}</p>
              )}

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
      )}

      {/* TAB 2: ADD BALANCE VIA BKASH / NAGAD */}
      {activeTab === 'topup' && (
        <form
          onSubmit={handleTopupSubmit}
          className={`rounded-2xl border p-5 sm:p-6 space-y-4 ${cardBg}`}
        >
          <div className="space-y-1">
            <h3 className="text-lg font-extrabold">
              {isBn ? 'bKash / Nagad দিয়ে ব্যালেন্স অ্যাড করো' : 'Add Balance via bKash or Nagad'}
            </h3>
            <p className={`text-xs ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
              {isBn
                ? 'প্রোফাইলে ব্যালেন্স অ্যাড করে রাখলে যেকোনো সময় এক ক্লিকে কোর্স কিনতে পারবে।'
                : 'Top up your profile balance anytime or pay directly on the course checkout page.'}
            </p>
          </div>

          {/* Gateway Picker */}
          <div className="grid grid-cols-2 gap-3">
            <button
              type="button"
              onClick={() => setGateway('BKASH')}
              className={`rounded-xl border-2 py-3 text-sm font-extrabold transition-all cursor-pointer ${
                gateway === 'BKASH' ? 'border-[#E2136E] shadow-md' : 'border-slate-300/30 opacity-75'
              }`}
              style={
                gateway === 'BKASH' ? { backgroundColor: '#E2136E', color: '#FFFFFF' } : undefined
              }
            >
              bKash
            </button>
            <button
              type="button"
              onClick={() => setGateway('NAGAD')}
              className={`rounded-xl border-2 py-3 text-sm font-extrabold transition-all cursor-pointer ${
                gateway === 'NAGAD' ? 'border-[#F7941D] shadow-md' : 'border-slate-300/30 opacity-75'
              }`}
              style={
                gateway === 'NAGAD' ? { backgroundColor: '#F7941D', color: '#FFFFFF' } : undefined
              }
            >
              Nagad
            </button>
          </div>

          {/* Quick Amount Chips */}
          <div className="space-y-2">
            <label className="block text-xs font-bold">
              {isBn ? 'টাকার পরিমাণ (৳)' : 'Amount (BDT)'}
            </label>
            <div className="flex flex-wrap gap-2">
              {['50', '100', '300', '500', '1000'].map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => setAmountTk(preset)}
                  className={`rounded-lg border px-3.5 py-1.5 text-xs font-extrabold cursor-pointer ${
                    amountTk === preset
                      ? 'border-[#1570EF] bg-[#1570EF] text-white'
                      : isDark
                        ? 'border-slate-700 bg-slate-800 text-slate-200'
                        : 'border-slate-200 bg-slate-100 text-slate-800'
                  }`}
                >
                  ৳{preset}
                </button>
              ))}
            </div>
            <input
              type="number"
              min={10}
              max={50000}
              value={amountTk}
              onChange={(e) => setAmountTk(e.target.value)}
              placeholder="100"
              className={`w-full rounded-xl border px-3.5 py-2.5 text-sm font-extrabold outline-none ${inputBg}`}
            />
          </div>

          {/* Merchant Number Instruction */}
          <div
            className={`rounded-xl border p-3.5 text-xs space-y-1.5 ${
              isDark ? 'border-slate-700 bg-[#0d1426]' : 'border-slate-200 bg-slate-50'
            }`}
          >
            <div className="flex items-center justify-between">
              <span className="font-semibold">
                {gateway === 'BKASH' ? 'bKash' : 'Nagad'} Send Money / Payment Number:
              </span>
              <button
                type="button"
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(merchantNum.replace(/\D+/g, ''));
                    setCopiedMerchant(true);
                    window.setTimeout(() => setCopiedMerchant(false), 1800);
                  } catch {
                    // ignore
                  }
                }}
                className="inline-flex items-center gap-1 font-extrabold text-[#1570EF] cursor-pointer"
              >
                <span>{merchantNum}</span>
                {copiedMerchant ? <Check className="h-3.5 w-3.5 text-emerald-500" /> : <Copy className="h-3.5 w-3.5" />}
              </button>
            </div>
            <p className="opacity-80">
              {isBn
                ? `উপরের নম্বরে ৳${amountTk || '0'} পাঠিয়ে নিচে তোমার নম্বর ও TrxID দাও।`
                : `Send ৳${amountTk || '0'} to the number above, then enter your sender phone & TrxID below.`}
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <input
              type="tel"
              value={senderPhone}
              onChange={(e) => setSenderPhone(e.target.value)}
              placeholder={`${gateway === 'BKASH' ? 'bKash' : 'Nagad'} Number (01XXXXXXXXX)`}
              className={`w-full rounded-xl border px-3.5 py-2.5 text-sm font-semibold outline-none ${inputBg}`}
            />
            <input
              type="text"
              value={trxId}
              onChange={(e) => setTrxId(e.target.value.toUpperCase())}
              placeholder="Transaction ID (TrxID)"
              className={`w-full rounded-xl border px-3.5 py-2.5 text-sm font-bold uppercase outline-none ${inputBg}`}
            />
          </div>

          {topupError && <p className="text-xs font-semibold text-rose-500">{topupError}</p>}

          <button
            type="submit"
            disabled={topupBusy}
            className="w-full rounded-xl py-3 text-sm font-extrabold shadow-md disabled:opacity-60 cursor-pointer"
            style={{
              backgroundColor: gateway === 'BKASH' ? '#E2136E' : '#F7941D',
              color: '#FFFFFF',
            }}
          >
            {topupBusy
              ? isBn
                ? 'যাচাই হচ্ছে...'
                : 'Adding Balance...'
              : isBn
                ? `${gateway === 'BKASH' ? 'bKash' : 'Nagad'} দিয়ে ৳${amountTk || '0'} ব্যালেন্স অ্যাড করো`
                : `Add ৳${amountTk || '0'} via ${gateway === 'BKASH' ? 'bKash' : 'Nagad'}`}
          </button>
        </form>
      )}

      {/* Wallet & Referral Activity History */}
      <div className={`rounded-2xl border p-5 sm:p-6 space-y-3.5 ${cardBg}`}>
        <h3 className="text-base font-extrabold">
          {isBn ? 'ব্যালেন্স ও রেফার হিস্ট্রি' : 'Balance & Referral History'}
        </h3>

        {!summary?.transactions || summary.transactions.length === 0 ? (
          <p className={`text-xs py-4 text-center ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
            {isBn
              ? 'এখনো কোনো রেফার বা ব্যালেন্স লেনদেন হয়নি।'
              : 'No balance or referral transactions yet.'}
          </p>
        ) : (
          <div className="space-y-2.5">
            {summary.transactions.map((tx) => {
              const isCredit = tx.amountCents >= 0;
              return (
                <div
                  key={tx.id}
                  className={`flex items-center justify-between gap-3 rounded-xl border px-3.5 py-3 ${
                    isDark ? 'border-slate-800 bg-[#0d1426]' : 'border-slate-200 bg-slate-50'
                  }`}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div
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
                    </div>
                    <div className="min-w-0">
                      <p className="text-xs sm:text-sm font-bold truncate">{tx.note}</p>
                      <p className={`text-[11px] ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                        {new Date(tx.createdAt).toLocaleDateString()} · {tx.provider || tx.type}
                      </p>
                    </div>
                  </div>

                  <span
                    className={`text-sm font-extrabold shrink-0 ${
                      isCredit ? 'text-emerald-500' : 'text-rose-500'
                    }`}
                  >
                    {isCredit ? `+৳${Math.abs(tx.amountTk)}` : `-৳${Math.abs(tx.amountTk)}`}
                  </span>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
