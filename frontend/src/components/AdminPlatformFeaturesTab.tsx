import React, { useEffect, useState } from 'react';
import {
  Bell,
  Check,
  Copy,
  CreditCard,
  Eye,
  EyeOff,
  Globe,
  Gift,
  KeyRound,
  LayoutGrid,
  Plus,
  RefreshCw,
  Save,
  Smartphone,
  Trash2,
} from 'lucide-react';
import { apiFetch } from '../lib/api';
import { invalidateClientEdgeCache } from '../lib/edgeCache';
import {
  DEFAULT_FRONTEND_PLATFORM_CONFIG,
  notifyPlatformConfigChanged,
  PlatformFeaturesConfig,
} from '../lib/platformConfig';

interface Props {
  isDark: boolean;
  onFeedback?: (msg: string) => void;
}

const ToggleSwitch: React.FC<{
  checked: boolean;
  onChange: (next: boolean) => void;
  label: string;
  isDark: boolean;
  accent?: 'blue' | 'emerald' | 'rose';
}> = ({ checked, onChange, label, isDark, accent = 'emerald' }) => {
  const activeBg =
    accent === 'blue' ? 'bg-[#1570EF]' : accent === 'rose' ? 'bg-rose-500' : 'bg-emerald-500';
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      className="inline-flex items-center gap-2.5 text-xs font-semibold cursor-pointer select-none"
    >
      <span
        className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors ${
          checked ? activeBg : isDark ? 'bg-slate-700' : 'bg-slate-300'
        }`}
      >
        <span
          className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow transition-transform ${
            checked ? 'translate-x-4' : 'translate-x-1'
          }`}
        />
      </span>
      <span className={isDark ? 'text-slate-200' : 'text-slate-800'}>{label}</span>
    </button>
  );
};

export const AdminPlatformFeaturesTab: React.FC<Props> = ({ isDark, onFeedback }) => {
  const [config, setConfig] = useState<PlatformFeaturesConfig>(DEFAULT_FRONTEND_PLATFORM_CONFIG);
  const [bkashNumber, setBkashNumber] = useState('01560052209');
  const [nagadNumber, setNagadNumber] = useState('01771416086');
  const [pillsText, setPillsText] = useState(
    DEFAULT_FRONTEND_PLATFORM_CONFIG.batchFilterPills.join(', ')
  );
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [savedNotice, setSavedNotice] = useState('');

  // bKash & Nagad Companion App Webhook API State
  const [webhookSecret, setWebhookSecret] = useState('');
  const [showWebhookSecret, setShowWebhookSecret] = useState(false);
  const [strictTrxVerification, setStrictTrxVerification] = useState(true);
  const [requireHmacSignature, setRequireHmacSignature] = useState(false);
  const [webhookStats, setWebhookStats] = useState({
    totalCount: 0,
    unclaimedCount: 0,
    claimedCount: 0,
  });
  const [webhookFeed, setWebhookFeed] = useState<
    Array<{
      id: string;
      gateway: string;
      trxId: string;
      senderNumber: string;
      amountTk: number;
      status: string;
      deviceLabel?: string | null;
      receivedAt: string;
      claimedAt?: string | null;
    }>
  >([]);
  const [loadingWebhook, setLoadingWebhook] = useState(false);
  const [copiedField, setCopiedField] = useState('');
  const [manualTrxForm, setManualTrxForm] = useState({
    gateway: 'BKASH' as 'BKASH' | 'NAGAD',
    trxId: '',
    senderNumber: '',
    amount: '',
  });
  const [addingManualTrx, setAddingManualTrx] = useState(false);

  const loadWebhookData = async () => {
    setLoadingWebhook(true);
    try {
      const res = await apiFetch<{
        config: {
          secret: string;
          strictTrxVerification: boolean;
          requireHmacSignature: boolean;
        };
        stats: { totalCount: number; unclaimedCount: number; claimedCount: number };
        recentTransactions: typeof webhookFeed;
      }>('/admin/payment-webhook');
      if (res.config) {
        setWebhookSecret(res.config.secret || '');
        setStrictTrxVerification(res.config.strictTrxVerification !== false);
        setRequireHmacSignature(Boolean(res.config.requireHmacSignature));
      }
      if (res.stats) setWebhookStats(res.stats);
      setWebhookFeed(res.recentTransactions || []);
    } catch {
      // ignore initial error
    } finally {
      setLoadingWebhook(false);
    }
  };

  useEffect(() => {
    let active = true;
    void loadWebhookData();
    apiFetch<{
      config: PlatformFeaturesConfig;
      paymentGateways: { bkashNumber: string; nagadNumber: string };
    }>('/admin/platform-config')
      .then((res) => {
        if (!active) return;
        if (res.config) {
          const merged = { ...DEFAULT_FRONTEND_PLATFORM_CONFIG, ...res.config };
          setConfig(merged);
          setPillsText((merged.batchFilterPills || []).join(', '));
        }
        if (res.paymentGateways) {
          setBkashNumber(res.paymentGateways.bkashNumber || '01560052209');
          setNagadNumber(res.paymentGateways.nagadNumber || '01771416086');
        }
      })
      .catch(() => {})
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, []);

  const handleSaveAll = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setSavedNotice('');
    try {
      const cleanPills = pillsText
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);

      const payloadConfig: PlatformFeaturesConfig = {
        ...config,
        batchFilterPills:
          cleanPills.length > 0
            ? cleanPills
            : DEFAULT_FRONTEND_PLATFORM_CONFIG.batchFilterPills,
      };

      const [res] = await Promise.all([
        apiFetch<{
          message: string;
          config: PlatformFeaturesConfig;
          paymentGateways: { bkashNumber: string; nagadNumber: string };
        }>('/admin/platform-config', {
          method: 'PUT',
          body: JSON.stringify({
            config: payloadConfig,
            paymentGateways: {
              bkashNumber: bkashNumber.trim(),
              nagadNumber: nagadNumber.trim(),
            },
          }),
        }),
        apiFetch('/admin/payment-webhook', {
          method: 'PUT',
          body: JSON.stringify({
            strictTrxVerification,
            requireHmacSignature,
          }),
        }).catch(() => null),
      ]);

      invalidateClientEdgeCache();
      notifyPlatformConfigChanged({
        config: res.config,
        paymentGateways: {
          bkashNumber: res.paymentGateways.bkashNumber,
          nagadNumber: res.paymentGateways.nagadNumber,
          paymentsEnabled: res.config.paymentsEnabled,
          bkashEnabled: res.config.bkashEnabled,
          nagadEnabled: res.config.nagadEnabled,
          walletEnabled: res.config.walletEnabled,
          checkoutTimerEnabled: res.config.checkoutTimerEnabled,
          checkoutOfferHours: res.config.checkoutOfferHours,
        },
      });

      const msg = res.message || 'Payment options, bKash/Nagad numbers & platform features saved.';
      setSavedNotice(msg);
      onFeedback?.(msg);
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : 'Failed to save platform settings';
      setSavedNotice(errMsg);
      onFeedback?.(errMsg);
    } finally {
      setSaving(false);
    }
  };

  const cardSurface = isDark
    ? 'bg-[#0D1322] border-white/[0.08] shadow-[0_12px_36px_rgba(0,0,0,0.4)]'
    : 'bg-white border-slate-200/90 shadow-[0_1px_3px_rgba(15,23,42,0.03),0_8px_24px_rgba(15,23,42,0.04)]';

  const subtleSurface = isDark
    ? 'bg-[#090E1A] border-white/[0.07]'
    : 'bg-slate-50/80 border-slate-200/80';

  const inputClass = isDark
    ? 'bg-[#080D19] border-white/[0.1] text-slate-100 placeholder-slate-500 focus:border-[#1570EF]'
    : 'bg-white border-slate-200 text-slate-900 placeholder-slate-400 focus:border-[#1570EF]';

  const headingText = isDark ? 'text-slate-100' : 'text-slate-900';
  const labelText = isDark ? 'text-slate-300' : 'text-slate-700';
  const mutedText = isDark ? 'text-slate-400' : 'text-slate-500';

  const copyText = (key: string, value: string) => {
    navigator.clipboard?.writeText(value).catch(() => {});
    setCopiedField(key);
    window.setTimeout(() => setCopiedField((prev) => (prev === key ? '' : prev)), 1800);
  };

  const handleRotateWebhookSecret = async () => {
    if (
      !window.confirm(
        'Generate a new bKash/Nagad Webhook API Secret? You will need to update the secret inside your companion mobile app.'
      )
    ) {
      return;
    }
    try {
      const res = await apiFetch<{
        message: string;
        config: { secret: string };
      }>('/admin/payment-webhook/rotate-secret', { method: 'POST' });
      if (res.config?.secret) {
        setWebhookSecret(res.config.secret);
        setShowWebhookSecret(true);
      }
      onFeedback?.(res.message || 'Webhook API secret rotated.');
    } catch (err) {
      onFeedback?.(err instanceof Error ? err.message : 'Failed to rotate secret');
    }
  };

  const handleManualAddTrx = async () => {
    if (!manualTrxForm.trxId.trim() || !manualTrxForm.senderNumber.trim() || !manualTrxForm.amount) {
      onFeedback?.('Enter TrxID, Sender Number, and Amount first.');
      return;
    }
    setAddingManualTrx(true);
    try {
      const res = await apiFetch<{ message: string }>('/admin/payment-webhook/manual-add', {
        method: 'POST',
        body: JSON.stringify({
          gateway: manualTrxForm.gateway,
          trxId: manualTrxForm.trxId.trim().toUpperCase(),
          senderNumber: manualTrxForm.senderNumber.trim(),
          amount: Number(manualTrxForm.amount),
        }),
      });
      setManualTrxForm((p) => ({ ...p, trxId: '', senderNumber: '', amount: '' }));
      onFeedback?.(res.message || 'Transaction added.');
      await loadWebhookData();
    } catch (err) {
      onFeedback?.(err instanceof Error ? err.message : 'Failed to add transaction');
    } finally {
      setAddingManualTrx(false);
    }
  };

  const handleDeleteWebhookItem = async (id: string) => {
    try {
      await apiFetch(`/admin/payment-webhook/${id}`, { method: 'DELETE' });
      await loadWebhookData();
    } catch (err) {
      onFeedback?.(err instanceof Error ? err.message : 'Failed to delete transaction');
    }
  };

  const apiOrigin =
    typeof window !== 'undefined' && window.location.origin
      ? window.location.origin
      : 'https://learnix.krishnodiaraisaobayedhighschool.site';
  const unifiedWebhookUrl = `${apiOrigin}/api/payment-webhook/ingest`;
  const bkashWebhookUrl = `${apiOrigin}/api/payment-webhook/bkash`;
  const nagadWebhookUrl = `${apiOrigin}/api/payment-webhook/nagad`;

  if (loading) {
    return (
      <div className={`rounded-2xl border p-8 text-center text-xs ${cardSurface} ${mutedText}`}>
        Loading payment gateways and platform feature controls...
      </div>
    );
  }

  return (
    <form onSubmit={handleSaveAll} className="space-y-5">
      {/* 1. PAYMENT GATEWAYS: bKash & Nagad Receiver Numbers + Payment Options ON/OFF */}
      <div className={`rounded-2xl border p-5 sm:p-6 space-y-5 ${cardSurface}`}>
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-3.5">
            <div
              className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border ${
                isDark
                  ? 'bg-emerald-500/10 border-emerald-500/25 text-emerald-400'
                  : 'bg-emerald-50 border-emerald-200/80 text-emerald-600'
              }`}
            >
              <CreditCard className="h-5 w-5" />
            </div>
            <div>
              <h2 className={`font-display text-base sm:text-lg font-bold ${headingText}`}>
                bKash, Nagad &amp; Payment Options Control
              </h2>
              <p className={`text-xs mt-0.5 ${mutedText}`}>
                Update receiver numbers and turn individual payment methods ON or OFF across both App and Website.
              </p>
            </div>
          </div>

          <ToggleSwitch
            isDark={isDark}
            checked={config.paymentsEnabled}
            onChange={(v) => setConfig((p) => ({ ...p, paymentsEnabled: v }))}
            label={config.paymentsEnabled ? 'All Payments ON' : 'All Payments OFF'}
          />
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {/* bKash Card */}
          <div className={`rounded-xl border p-4 space-y-3 ${subtleSurface}`}>
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <img
                  src="/icons/bkash-official.png"
                  alt="bKash"
                  className="h-9 w-9 rounded-xl object-cover"
                />
                <div>
                  <div className={`text-sm font-bold ${headingText}`}>bKash</div>
                  <div className={`text-[11px] ${mutedText}`}>Send Money Gateway</div>
                </div>
              </div>
              <ToggleSwitch
                isDark={isDark}
                checked={config.bkashEnabled}
                onChange={(v) => setConfig((p) => ({ ...p, bkashEnabled: v }))}
                label={config.bkashEnabled ? 'ON' : 'OFF'}
              />
            </div>

            <div>
              <label className={`block text-[11px] font-semibold mb-1 ${labelText}`}>
                bKash Receiver Number
              </label>
              <input
                type="text"
                required
                value={bkashNumber}
                onChange={(e) => setBkashNumber(e.target.value)}
                placeholder="01560052209"
                className={`w-full rounded-xl border px-3 py-2 text-xs sm:text-sm font-mono outline-none ${inputClass}`}
              />
            </div>
          </div>

          {/* Nagad Card */}
          <div className={`rounded-xl border p-4 space-y-3 ${subtleSurface}`}>
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <img
                  src="/icons/nagad-official.png"
                  alt="Nagad"
                  className="h-9 w-9 rounded-xl object-cover"
                />
                <div>
                  <div className={`text-sm font-bold ${headingText}`}>Nagad</div>
                  <div className={`text-[11px] ${mutedText}`}>Send Money Gateway</div>
                </div>
              </div>
              <ToggleSwitch
                isDark={isDark}
                checked={config.nagadEnabled}
                onChange={(v) => setConfig((p) => ({ ...p, nagadEnabled: v }))}
                label={config.nagadEnabled ? 'ON' : 'OFF'}
              />
            </div>

            <div>
              <label className={`block text-[11px] font-semibold mb-1 ${labelText}`}>
                Nagad Receiver Number
              </label>
              <input
                type="text"
                required
                value={nagadNumber}
                onChange={(e) => setNagadNumber(e.target.value)}
                placeholder="01771416086"
                className={`w-full rounded-xl border px-3 py-2 text-xs sm:text-sm font-mono outline-none ${inputClass}`}
              />
            </div>
          </div>

          {/* Profile Wallet Balance & Checkout Countdown */}
          <div className={`rounded-xl border p-4 space-y-3.5 ${subtleSurface}`}>
            <div className="flex items-center justify-between gap-2">
              <div>
                <div className={`text-sm font-bold ${headingText}`}>Profile Balance</div>
                <div className={`text-[11px] ${mutedText}`}>Pay from Learnix Wallet</div>
              </div>
              <ToggleSwitch
                isDark={isDark}
                checked={config.walletEnabled}
                onChange={(v) => setConfig((p) => ({ ...p, walletEnabled: v }))}
                label={config.walletEnabled ? 'ON' : 'OFF'}
              />
            </div>

            <div className="pt-1 border-t border-slate-500/15 space-y-2">
              <div className="flex items-center justify-between">
                <span className={`text-[11px] font-semibold ${labelText}`}>
                  Offer Countdown Timer
                </span>
                <ToggleSwitch
                  isDark={isDark}
                  accent="blue"
                  checked={config.checkoutTimerEnabled}
                  onChange={(v) => setConfig((p) => ({ ...p, checkoutTimerEnabled: v }))}
                  label={config.checkoutTimerEnabled ? 'ON' : 'OFF'}
                />
              </div>
              <div>
                <label className={`block text-[11px] font-semibold mb-1 ${labelText}`}>
                  Offer Duration (Hours)
                </label>
                <input
                  type="number"
                  min={1}
                  max={720}
                  value={config.checkoutOfferHours}
                  onChange={(e) =>
                    setConfig((p) => ({
                      ...p,
                      checkoutOfferHours: Math.max(1, Number(e.target.value) || 168),
                    }))
                  }
                  className={`w-full rounded-xl border px-3 py-1.5 text-xs outline-none ${inputClass}`}
                />
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* 1.5. BKASH & NAGAD COMPANION APP WEBHOOK API (TrxID, Sender Number & Amount Sync) */}
      <div className={`rounded-2xl border p-5 sm:p-6 space-y-5 ${cardSurface}`}>
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-3.5">
            <div
              className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border ${
                isDark
                  ? 'bg-fuchsia-500/10 border-fuchsia-500/25 text-fuchsia-400'
                  : 'bg-fuchsia-50 border-fuchsia-200/80 text-fuchsia-600'
              }`}
            >
              <Smartphone className="h-5 w-5" />
            </div>
            <div>
              <h2 className={`font-display text-base sm:text-lg font-bold ${headingText}`}>
                bKash &amp; Nagad Companion App Webhook API
              </h2>
              <p className={`text-xs mt-0.5 ${mutedText}`}>
                Connect your bKash/Nagad SMS or Notification Forwarder App to send real-time{' '}
                <code className="font-mono">trxId</code>, <code className="font-mono">senderNumber</code>, and{' '}
                <code className="font-mono">amount</code> securely to Learnix.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <ToggleSwitch
              isDark={isDark}
              checked={strictTrxVerification}
              onChange={(v) => setStrictTrxVerification(v)}
              label={strictTrxVerification ? 'Strict TrxID Match ON' : 'Strict TrxID Match OFF'}
            />
            <ToggleSwitch
              isDark={isDark}
              accent="blue"
              checked={requireHmacSignature}
              onChange={(v) => setRequireHmacSignature(v)}
              label={requireHmacSignature ? 'HMAC Signature Required' : 'Secret Header Auth'}
            />
          </div>
        </div>

        {/* Endpoints & Secret Key Grid */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className={`rounded-xl border p-4 space-y-3 ${subtleSurface}`}>
            <div className="flex items-center justify-between">
              <span className={`text-xs font-bold ${headingText}`}>
                Webhook POST Endpoints (JSON)
              </span>
              <span className={`text-[11px] font-mono ${mutedText}`}>POST · application/json</span>
            </div>

            {[
              { key: 'unified', label: 'Unified (bKash + Nagad)', url: unifiedWebhookUrl },
              { key: 'bkash', label: 'bKash Only Endpoint', url: bkashWebhookUrl },
              { key: 'nagad', label: 'Nagad Only Endpoint', url: nagadWebhookUrl },
            ].map((ep) => (
              <div key={ep.key} className="space-y-1">
                <span className={`block text-[11px] font-semibold ${labelText}`}>{ep.label}</span>
                <div className="flex items-center gap-1.5">
                  <input
                    readOnly
                    value={ep.url}
                    className={`flex-1 min-w-0 rounded-xl border px-3 py-1.5 text-xs font-mono outline-none ${inputClass}`}
                  />
                  <button
                    type="button"
                    onClick={() => copyText(ep.key, ep.url)}
                    className={`inline-flex items-center gap-1 rounded-xl border px-2.5 py-1.5 text-xs font-semibold cursor-pointer ${
                      isDark
                        ? 'border-white/10 bg-white/[0.04] text-slate-200 hover:bg-white/[0.08]'
                        : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    {copiedField === ep.key ? <Check className="h-3.5 w-3.5 text-emerald-500" /> : <Copy className="h-3.5 w-3.5" />}
                    <span>{copiedField === ep.key ? 'Copied' : 'Copy'}</span>
                  </button>
                </div>
              </div>
            ))}
          </div>

          <div className={`rounded-xl border p-4 space-y-3 ${subtleSurface}`}>
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <KeyRound className="h-4 w-4 text-amber-500" />
                <span className={`text-xs font-bold ${headingText}`}>
                  Header: <code className="font-mono">X-Learnix-Payment-Secret</code>
                </span>
              </div>
              <button
                type="button"
                onClick={() => void handleRotateWebhookSecret()}
                className="text-[11px] font-semibold text-amber-500 hover:underline cursor-pointer"
              >
                Rotate Secret
              </button>
            </div>

            <div className="flex items-center gap-1.5">
              <input
                readOnly
                type={showWebhookSecret ? 'text' : 'password'}
                value={webhookSecret}
                className={`flex-1 min-w-0 rounded-xl border px-3 py-2 text-xs font-mono outline-none ${inputClass}`}
              />
              <button
                type="button"
                onClick={() => setShowWebhookSecret((v) => !v)}
                className={`rounded-xl border p-2 cursor-pointer ${
                  isDark
                    ? 'border-white/10 bg-white/[0.04] text-slate-200'
                    : 'border-slate-200 bg-white text-slate-700'
                }`}
                title={showWebhookSecret ? 'Hide Secret' : 'Show Secret'}
              >
                {showWebhookSecret ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
              <button
                type="button"
                onClick={() => copyText('secret', webhookSecret)}
                className={`inline-flex items-center gap-1 rounded-xl border px-3 py-2 text-xs font-semibold cursor-pointer ${
                  isDark
                    ? 'border-white/10 bg-white/[0.04] text-slate-200'
                    : 'border-slate-200 bg-white text-slate-700'
                }`}
              >
                {copiedField === 'secret' ? <Check className="h-3.5 w-3.5 text-emerald-500" /> : <Copy className="h-3.5 w-3.5" />}
                <span>{copiedField === 'secret' ? 'Copied' : 'Copy'}</span>
              </button>
            </div>

            <div className="space-y-1">
              <span className={`block text-[11px] font-semibold ${labelText}`}>
                App JSON Payload Format (also supports <code className="font-mono">rawSms</code>)
              </span>
              <pre
                className={`overflow-x-auto rounded-xl border p-2.5 text-[11px] font-mono leading-relaxed ${
                  isDark
                    ? 'border-white/10 bg-[#050912] text-emerald-300'
                    : 'border-slate-200 bg-slate-900 text-emerald-300'
                }`}
              >{`{
  "gateway": "BKASH",
  "trxId": "BKS98X72KL",
  "senderNumber": "01712345678",
  "amount": 499
}`}</pre>
            </div>
          </div>
        </div>

        {/* Manual Test / Pre-record Transaction + Live Incoming Feed */}
        <div className={`rounded-xl border p-4 space-y-3.5 ${subtleSurface}`}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <span className={`text-xs font-bold ${headingText}`}>
                Incoming bKash &amp; Nagad Transactions
              </span>
              <span className="rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-[11px] font-bold text-emerald-400">
                Ready: {webhookStats.unclaimedCount}
              </span>
              <span className="rounded-full bg-sky-500/15 px-2.5 py-0.5 text-[11px] font-bold text-sky-400">
                Claimed: {webhookStats.claimedCount}
              </span>
            </div>

            <button
              type="button"
              onClick={() => void loadWebhookData()}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-semibold cursor-pointer ${
                isDark
                  ? 'border-white/10 bg-white/[0.04] text-slate-200'
                  : 'border-slate-200 bg-white text-slate-700'
              }`}
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loadingWebhook ? 'animate-spin' : ''}`} />
              <span>Refresh Feed</span>
            </button>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
            <select
              value={manualTrxForm.gateway}
              onChange={(e) =>
                setManualTrxForm((p) => ({
                  ...p,
                  gateway: e.target.value as 'BKASH' | 'NAGAD',
                }))
              }
              className={`rounded-xl border px-3 py-2 text-xs font-semibold outline-none ${inputClass}`}
            >
              <option value="BKASH">bKash</option>
              <option value="NAGAD">Nagad</option>
            </select>
            <input
              placeholder="TrxID (e.g. BKS98X72KL)"
              value={manualTrxForm.trxId}
              onChange={(e) =>
                setManualTrxForm((p) => ({ ...p, trxId: e.target.value.toUpperCase() }))
              }
              className={`rounded-xl border px-3 py-2 text-xs font-mono uppercase outline-none ${inputClass}`}
            />
            <input
              placeholder="Sender (017XXXXXXXX)"
              value={manualTrxForm.senderNumber}
              onChange={(e) => setManualTrxForm((p) => ({ ...p, senderNumber: e.target.value }))}
              className={`rounded-xl border px-3 py-2 text-xs font-mono outline-none ${inputClass}`}
            />
            <input
              type="number"
              min={1}
              placeholder="Amount (৳)"
              value={manualTrxForm.amount}
              onChange={(e) => setManualTrxForm((p) => ({ ...p, amount: e.target.value }))}
              className={`rounded-xl border px-3 py-2 text-xs font-mono outline-none ${inputClass}`}
            />
            <button
              type="button"
              disabled={addingManualTrx}
              onClick={() => void handleManualAddTrx()}
              style={{ color: '#FFFFFF' }}
              className="col-span-2 sm:col-span-1 inline-flex items-center justify-center gap-1 rounded-xl bg-emerald-600 hover:bg-emerald-500 px-3 py-2 text-xs font-semibold text-white cursor-pointer disabled:opacity-60"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>{addingManualTrx ? 'Adding...' : 'Add TrxID'}</span>
            </button>
          </div>

          {webhookFeed.length === 0 ? (
            <p className={`text-xs py-2 ${mutedText}`}>
              No bKash/Nagad webhook transactions received yet. Send a POST request from your companion app or add a test TrxID above.
            </p>
          ) : (
            <div className="max-h-56 overflow-y-auto space-y-1.5 pr-1">
              {webhookFeed.map((item) => (
                <div
                  key={item.id}
                  className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3 py-2 text-xs ${
                    isDark ? 'border-white/[0.06] bg-[#060B15]' : 'border-slate-200 bg-white'
                  }`}
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className="rounded-md px-2 py-0.5 text-[10px] font-extrabold text-white"
                      style={{
                        backgroundColor: item.gateway === 'NAGAD' ? '#EC5A24' : '#E2136E',
                      }}
                    >
                      {item.gateway}
                    </span>
                    <code className={`font-mono font-bold ${headingText}`}>{item.trxId}</code>
                    <span className={`font-mono ${mutedText}`}>From: {item.senderNumber}</span>
                    <strong className="text-emerald-500 tabular-nums">৳{item.amountTk}</strong>
                  </div>

                  <div className="flex items-center gap-2">
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                        item.status === 'CLAIMED'
                          ? 'bg-sky-500/15 text-sky-400'
                          : 'bg-emerald-500/15 text-emerald-400'
                      }`}
                    >
                      {item.status}
                    </span>
                    {item.status !== 'CLAIMED' && (
                      <button
                        type="button"
                        onClick={() => void handleDeleteWebhookItem(item.id)}
                        className="text-rose-500 hover:text-rose-400 p-1 cursor-pointer"
                        title="Delete Unclaimed Record"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* 2. REFERRAL & WALLET REWARD SETTINGS */}
      <div className={`rounded-2xl border p-5 sm:p-6 space-y-4 ${cardSurface}`}>
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-3.5">
            <div
              className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border ${
                isDark
                  ? 'bg-violet-500/10 border-violet-500/25 text-violet-400'
                  : 'bg-violet-50 border-violet-200/80 text-violet-600'
              }`}
            >
              <Gift className="h-5 w-5" />
            </div>
            <div>
              <h2 className={`font-display text-base sm:text-lg font-bold ${headingText}`}>
                Referral Reward Studio
              </h2>
              <p className={`text-xs mt-0.5 ${mutedText}`}>
                Enable or pause the hardware-verified referral system and adjust the per-referral reward amount.
              </p>
            </div>
          </div>

          <ToggleSwitch
            isDark={isDark}
            checked={config.referralEnabled}
            onChange={(v) => setConfig((p) => ({ ...p, referralEnabled: v }))}
            label={config.referralEnabled ? 'Referral System ON' : 'Referral System OFF'}
          />
        </div>

        <div className="max-w-xs">
          <label className={`block text-xs font-semibold mb-1.5 ${labelText}`}>
            Reward per Active Referral (৳ BDT)
          </label>
          <input
            type="number"
            min={0}
            max={5000}
            value={config.referralRewardTk}
            onChange={(e) =>
              setConfig((p) => ({
                ...p,
                referralRewardTk: Math.max(0, Number(e.target.value) || 0),
              }))
            }
            className={`w-full rounded-xl border px-3.5 py-2 text-xs sm:text-sm outline-none ${inputClass}`}
          />
        </div>
      </div>

      {/* 3. TOP ANNOUNCEMENT BANNER */}
      <div className={`rounded-2xl border p-5 sm:p-6 space-y-4 ${cardSurface}`}>
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-3.5">
            <div
              className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border ${
                isDark
                  ? 'bg-rose-500/10 border-rose-500/25 text-rose-400'
                  : 'bg-rose-50 border-rose-200/80 text-rose-600'
              }`}
            >
              <Bell className="h-5 w-5" />
            </div>
            <div>
              <h2 className={`font-display text-base sm:text-lg font-bold ${headingText}`}>
                Top Announcement Banner
              </h2>
              <p className={`text-xs mt-0.5 ${mutedText}`}>
                Edit the site-wide announcement strip headline, subtitle, background color, or link.
              </p>
            </div>
          </div>

          <ToggleSwitch
            isDark={isDark}
            accent="rose"
            checked={config.announcementEnabled}
            onChange={(v) => setConfig((p) => ({ ...p, announcementEnabled: v }))}
            label={config.announcementEnabled ? 'Banner Visible' : 'Banner Hidden'}
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
          <div>
            <label className={`block text-xs font-semibold mb-1.5 ${labelText}`}>Headline</label>
            <input
              value={config.announcementTitle}
              onChange={(e) => setConfig((p) => ({ ...p, announcementTitle: e.target.value }))}
              placeholder="More courses coming soon !"
              className={`w-full rounded-xl border px-3 py-2 text-xs outline-none ${inputClass}`}
            />
          </div>
          <div>
            <label className={`block text-xs font-semibold mb-1.5 ${labelText}`}>Subtitle</label>
            <input
              value={config.announcementSubtitle}
              onChange={(e) => setConfig((p) => ({ ...p, announcementSubtitle: e.target.value }))}
              placeholder="We are working hard..."
              className={`w-full rounded-xl border px-3 py-2 text-xs outline-none ${inputClass}`}
            />
          </div>
          <div>
            <label className={`block text-xs font-semibold mb-1.5 ${labelText}`}>
              Banner Color (Hex)
            </label>
            <div className="flex items-center gap-2">
              <input
                type="color"
                value={config.announcementBgColor || '#A81111'}
                onChange={(e) => setConfig((p) => ({ ...p, announcementBgColor: e.target.value }))}
                className="h-9 w-11 rounded-lg border border-white/15 cursor-pointer bg-transparent"
              />
              <input
                value={config.announcementBgColor}
                onChange={(e) => setConfig((p) => ({ ...p, announcementBgColor: e.target.value }))}
                className={`flex-1 min-w-0 rounded-xl border px-3 py-2 text-xs font-mono outline-none ${inputClass}`}
              />
            </div>
          </div>
          <div>
            <label className={`block text-xs font-semibold mb-1.5 ${labelText}`}>
              Optional Click Link
            </label>
            <input
              value={config.announcementLinkUrl}
              onChange={(e) => setConfig((p) => ({ ...p, announcementLinkUrl: e.target.value }))}
              placeholder="https://... or /courses"
              className={`w-full rounded-xl border px-3 py-2 text-xs outline-none ${inputClass}`}
            />
          </div>
        </div>
      </div>

      {/* 4. HOME & CATALOG SECTIONS + BATCH FILTER PILLS */}
      <div className={`rounded-2xl border p-5 sm:p-6 space-y-4 ${cardSurface}`}>
        <div className="flex items-start gap-3.5">
          <div
            className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border ${
              isDark
                ? 'bg-sky-500/10 border-sky-500/25 text-sky-400'
                : 'bg-sky-50 border-sky-200/80 text-[#1570EF]'
            }`}
          >
            <LayoutGrid className="h-5 w-5" />
          </div>
          <div>
            <h2 className={`font-display text-base sm:text-lg font-bold ${headingText}`}>
              Home &amp; Catalog UI Sections
            </h2>
            <p className={`text-xs mt-0.5 ${mutedText}`}>
              Toggle Home &amp; Courses page sections and edit the academic batch filter pills across Web and App.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
          <div className={`rounded-xl border p-3.5 flex items-center justify-between ${subtleSurface}`}>
            <span className={`text-xs font-semibold ${headingText}`}>Hero Banner Carousel</span>
            <ToggleSwitch
              isDark={isDark}
              accent="blue"
              checked={config.heroCarouselEnabled}
              onChange={(v) => setConfig((p) => ({ ...p, heroCarouselEnabled: v }))}
              label={config.heroCarouselEnabled ? 'ON' : 'OFF'}
            />
          </div>

          <div className={`rounded-xl border p-3.5 flex items-center justify-between ${subtleSurface}`}>
            <span className={`text-xs font-semibold ${headingText}`}>Creators Row</span>
            <ToggleSwitch
              isDark={isDark}
              accent="blue"
              checked={config.creatorsRowEnabled}
              onChange={(v) => setConfig((p) => ({ ...p, creatorsRowEnabled: v }))}
              label={config.creatorsRowEnabled ? 'ON' : 'OFF'}
            />
          </div>

          <div className={`rounded-xl border p-3.5 flex items-center justify-between ${subtleSurface}`}>
            <span className={`text-xs font-semibold ${headingText}`}>Teachers Row</span>
            <ToggleSwitch
              isDark={isDark}
              accent="blue"
              checked={config.teachersRowEnabled}
              onChange={(v) => setConfig((p) => ({ ...p, teachersRowEnabled: v }))}
              label={config.teachersRowEnabled ? 'ON' : 'OFF'}
            />
          </div>

          <div className={`rounded-xl border p-3.5 flex items-center justify-between ${subtleSurface}`}>
            <span className={`text-xs font-semibold ${headingText}`}>Continue Learning Row</span>
            <ToggleSwitch
              isDark={isDark}
              accent="blue"
              checked={config.continueLearningEnabled}
              onChange={(v) => setConfig((p) => ({ ...p, continueLearningEnabled: v }))}
              label={config.continueLearningEnabled ? 'ON' : 'OFF'}
            />
          </div>

          <div className={`rounded-xl border p-3.5 flex items-center justify-between ${subtleSurface}`}>
            <span className={`text-xs font-semibold ${headingText}`}>Recently Added Row</span>
            <ToggleSwitch
              isDark={isDark}
              accent="blue"
              checked={config.recentlyAddedEnabled}
              onChange={(v) => setConfig((p) => ({ ...p, recentlyAddedEnabled: v }))}
              label={config.recentlyAddedEnabled ? 'ON' : 'OFF'}
            />
          </div>

          <div className={`rounded-xl border p-3.5 flex items-center justify-between gap-2 ${subtleSurface}`}>
            <span className={`text-xs font-semibold ${headingText}`}>Hero Slide Sec</span>
            <input
              type="number"
              min={3}
              max={30}
              value={config.heroAutoSlideSec}
              onChange={(e) =>
                setConfig((p) => ({
                  ...p,
                  heroAutoSlideSec: Math.max(3, Math.min(30, Number(e.target.value) || 6)),
                }))
              }
              className={`w-20 rounded-lg border px-2.5 py-1 text-xs text-right outline-none ${inputClass}`}
            />
          </div>
        </div>

        <div>
          <label className={`block text-xs font-semibold mb-1.5 ${labelText}`}>
            Batch &amp; Class Filter Pills (comma-separated)
          </label>
          <input
            value={pillsText}
            onChange={(e) => setPillsText(e.target.value)}
            placeholder="All, Admission, HSC 28, HSC 27, SSC 26, SSC 27, SSC 28, Class 9, Class 8, Class 7, Class 6"
            className={`w-full rounded-xl border px-3.5 py-2.5 text-xs outline-none ${inputClass}`}
          />
        </div>
      </div>

      {/* 5. SUPPORT, SOCIAL & FOOTER CONTENT */}
      <div className={`rounded-2xl border p-5 sm:p-6 space-y-4 ${cardSurface}`}>
        <div className="flex items-start gap-3.5">
          <div
            className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border ${
              isDark
                ? 'bg-indigo-500/10 border-indigo-500/25 text-indigo-400'
                : 'bg-indigo-50 border-indigo-200/80 text-indigo-600'
            }`}
          >
            <Globe className="h-5 w-5" />
          </div>
          <div>
            <h2 className={`font-display text-base sm:text-lg font-bold ${headingText}`}>
              Support Contacts &amp; Website Footer
            </h2>
            <p className={`text-xs mt-0.5 ${mutedText}`}>
              Edit support links, social channels, footer disclaimer, and copyright text.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
          <div>
            <label className={`block text-xs font-semibold mb-1.5 ${labelText}`}>
              Support Email
            </label>
            <input
              value={config.supportEmail}
              onChange={(e) => setConfig((p) => ({ ...p, supportEmail: e.target.value }))}
              className={`w-full rounded-xl border px-3 py-2 text-xs outline-none ${inputClass}`}
            />
          </div>
          <div>
            <label className={`block text-xs font-semibold mb-1.5 ${labelText}`}>
              Support WhatsApp URL
            </label>
            <input
              value={config.supportWhatsappUrl}
              onChange={(e) => setConfig((p) => ({ ...p, supportWhatsappUrl: e.target.value }))}
              className={`w-full rounded-xl border px-3 py-2 text-xs outline-none ${inputClass}`}
            />
          </div>
          <div>
            <label className={`block text-xs font-semibold mb-1.5 ${labelText}`}>
              Support Telegram URL
            </label>
            <input
              value={config.supportTelegramUrl}
              onChange={(e) => setConfig((p) => ({ ...p, supportTelegramUrl: e.target.value }))}
              className={`w-full rounded-xl border px-3 py-2 text-xs outline-none ${inputClass}`}
            />
          </div>
          <div>
            <label className={`block text-xs font-semibold mb-1.5 ${labelText}`}>
              Copyright Text
            </label>
            <input
              value={config.copyrightText}
              onChange={(e) => setConfig((p) => ({ ...p, copyrightText: e.target.value }))}
              className={`w-full rounded-xl border px-3 py-2 text-xs outline-none ${inputClass}`}
            />
          </div>
        </div>

        <div>
          <label className={`block text-xs font-semibold mb-1.5 ${labelText}`}>
            Footer Disclaimer Text
          </label>
          <textarea
            rows={2}
            value={config.footerDisclaimer}
            onChange={(e) => setConfig((p) => ({ ...p, footerDisclaimer: e.target.value }))}
            className={`w-full rounded-xl border px-3.5 py-2 text-xs outline-none ${inputClass}`}
          />
        </div>
      </div>

      {/* Save Bar */}
      <div className={`rounded-2xl border p-4 flex flex-wrap items-center justify-between gap-3 ${cardSurface}`}>
        <div>
          {savedNotice && (
            <span
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold ${
                isDark
                  ? 'bg-emerald-500/15 text-emerald-300'
                  : 'bg-emerald-50 text-emerald-700 border border-emerald-200'
              }`}
            >
              <Check className="h-3.5 w-3.5" />
              {savedNotice}
            </span>
          )}
        </div>
        <button
          type="submit"
          disabled={saving}
          style={{ color: '#FFFFFF' }}
          className="inline-flex items-center gap-2 rounded-xl bg-[#1570EF] hover:bg-[#175CD3] px-6 py-2.5 text-xs sm:text-sm font-semibold text-white shadow-sm transition-colors disabled:opacity-60 cursor-pointer"
        >
          <Save className="h-4 w-4" />
          <span>{saving ? 'Saving Settings...' : 'Save All Payments & Feature Settings'}</span>
        </button>
      </div>
    </form>
  );
};
