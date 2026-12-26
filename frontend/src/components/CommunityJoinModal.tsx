import React, { useEffect, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Check, Users } from 'lucide-react';
import { LearnixLogo, LearnixWordmark } from './LearnixLogo';
import { apiFetch } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { useLearnixTheme } from '../lib/theme';

export interface CommunityLinksConfig {
  enabled: boolean;
  whatsappChannelUrl: string;
  telegramChannelUrl: string;
  telegramGroupUrl: string;
}

const DEFAULT_COMMUNITY: CommunityLinksConfig = {
  enabled: true,
  whatsappChannelUrl: 'https://whatsapp.com/channel/0029VaLearnix',
  telegramChannelUrl: 'https://t.me/LearnixOfficial',
  telegramGroupUrl: 'https://t.me/Learnix_Community',
};

type ChannelKey = 'whatsapp' | 'tg_channel' | 'tg_group';

export const CommunityJoinModal: React.FC = () => {
  const { user, markCommunityJoined } = useAuth();
  const [config, setConfig] = useState<CommunityLinksConfig | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [opened, setOpened] = useState<Record<ChannelKey, boolean>>({
    whatsapp: false,
    tg_channel: false,
    tg_group: false,
  });
  const [completing, setCompleting] = useState(false);

  const shouldEvaluate = Boolean(
    user &&
      user.role !== 'ADMIN' &&
      user.onboardingCompleted !== false &&
      !user.communityJoined
  );

  // Restore per-user clicked channels from localStorage so switching apps/tabs never loses progress
  useEffect(() => {
    if (!user || !shouldEvaluate) {
      setLoaded(false);
      return;
    }

    const doneKey = `learnix_community_done_${user.id}`;
    const progressKey = `learnix_community_progress_${user.id}`;
    try {
      if (localStorage.getItem(doneKey) === '1') {
        markCommunityJoined();
        apiFetch('/student/community-joined', { method: 'POST' }).catch(() => {});
        return;
      }
      const raw = localStorage.getItem(progressKey);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<Record<ChannelKey, boolean>>;
        setOpened({
          whatsapp: Boolean(parsed.whatsapp),
          tg_channel: Boolean(parsed.tg_channel),
          tg_group: Boolean(parsed.tg_group),
        });
      } else {
        setOpened({ whatsapp: false, tg_channel: false, tg_group: false });
      }
    } catch {
      // ignore storage errors
    }

    let active = true;
    apiFetch<CommunityLinksConfig>('/app/community')
      .then((res) => {
        if (active) setConfig(res);
      })
      .catch(() => {
        if (active) setConfig(DEFAULT_COMMUNITY);
      })
      .finally(() => {
        if (active) setLoaded(true);
      });

    return () => {
      active = false;
    };
  }, [user, shouldEvaluate, markCommunityJoined]);

  const allThreeOpened = opened.whatsapp && opened.tg_channel && opened.tg_group;

  const finalizeJoin = async () => {
    if (!user || completing) return;
    setCompleting(true);
    try {
      localStorage.setItem(`learnix_community_done_${user.id}`, '1');
      localStorage.removeItem(`learnix_community_progress_${user.id}`);
    } catch {
      // ignore
    }
    try {
      await apiFetch('/student/community-joined', { method: 'POST' });
    } catch {
      // persisted locally too so user isn't blocked on transient glitch
    }
    markCommunityJoined();
    setCompleting(false);
  };

  // Automatically unlock and dismiss when returning to the tab after opening all 3 links
  useEffect(() => {
    if (!allThreeOpened || !shouldEvaluate) return;
    const onFocus = () => {
      void finalizeJoin();
    };
    window.addEventListener('focus', onFocus);
    const timer = window.setTimeout(() => {
      void finalizeJoin();
    }, 900);
    return () => {
      window.removeEventListener('focus', onFocus);
      window.clearTimeout(timer);
    };
  }, [allThreeOpened, shouldEvaluate]);

  if (!shouldEvaluate || !loaded || (config && !config.enabled)) {
    return null;
  }

  const activeConfig = config || DEFAULT_COMMUNITY;

  const handleOpenChannel = (key: ChannelKey, url: string) => {
    window.open(url, '_blank', 'noopener,noreferrer');
    setOpened((prev) => {
      const next = { ...prev, [key]: true };
      if (user) {
        try {
          localStorage.setItem(`learnix_community_progress_${user.id}`, JSON.stringify(next));
        } catch {
          // ignore
        }
      }
      return next;
    });
  };

  const buttons: Array<{ key: ChannelKey; label: string; url: string; defaultBg: string }> = [
    {
      key: 'whatsapp',
      label: 'Join WhatsApp Channel',
      url: activeConfig.whatsappChannelUrl,
      defaultBg: '#F4F4F5',
    },
    {
      key: 'tg_channel',
      label: 'Join Telegram Channel',
      url: activeConfig.telegramChannelUrl,
      defaultBg: '#F4F4F5',
    },
    {
      key: 'tg_group',
      label: 'Join Telegram Group',
      url: activeConfig.telegramGroupUrl,
      defaultBg: '#D4D4D8',
    },
  ];

  const openedCount =
    (opened.whatsapp ? 1 : 0) + (opened.tg_channel ? 1 : 0) + (opened.tg_group ? 1 : 0);

  return (
    <AnimatePresence>
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        transition={{ duration: 0.22 }}
        className="fixed inset-0 z-[90] flex items-center justify-center bg-black/75 backdrop-blur-md p-4 select-none"
      >
        <motion.div
          initial={{ opacity: 0, scale: 0.92, y: 16 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.95, y: 10 }}
          transition={{ type: 'spring', stiffness: 280, damping: 25 }}
          className="w-full max-w-[390px] overflow-hidden rounded-2xl border border-white/10 shadow-[0_32px_96px_rgba(0,0,0,0.9)]"
          style={{ backgroundColor: '#16171A', color: '#FFFFFF' }}
        >
          {/* Top Pure Black Brand Hero Block */}
          <div
            className="flex items-center justify-center gap-3.5 px-6 py-12 border-b border-white/[0.06]"
            style={{ backgroundColor: '#000000' }}
          >
            <LearnixLogo size={48} />
            <LearnixWordmark height={28} isDark />
          </div>

          {/* Bottom Modal Content */}
          <div className="px-5 sm:px-6 pt-5 pb-4 space-y-4">
            <div className="space-y-1.5">
              <h2
                className="font-display text-lg sm:text-[20px] font-extrabold tracking-tight"
                style={{ color: '#FFFFFF' }}
              >
                Stay Connected with Us!
              </h2>
              <p
                className="text-[12.5px] sm:text-[13px] leading-relaxed"
                style={{ color: '#9CA3AF' }}
              >
                Join our WhatsApp Channel, Telegram Channel and Telegram Group
              </p>
            </div>

            {/* 3 Mandatory Community Buttons */}
            <div className="space-y-2.5 pt-1">
              {buttons.map((btn, idx) => {
                const isDone = opened[btn.key];
                return (
                  <button
                    key={btn.key}
                    type="button"
                    onClick={() => handleOpenChannel(btn.key, btn.url)}
                    className={`w-full flex items-center justify-center gap-2 rounded-lg py-3 px-4 text-[13.5px] font-bold transition-all duration-150 cursor-pointer outline-none ${
                      idx === 0 && !isDone
                        ? 'ring-2 ring-[#38BDF8]/80 ring-offset-2 ring-offset-[#16171A]'
                        : 'hover:brightness-95 active:scale-[0.985]'
                    }`}
                    style={{
                      backgroundColor: isDone ? '#ECFDF5' : btn.defaultBg,
                      color: isDone ? '#065F46' : '#09090B',
                    }}
                  >
                    {isDone && <Check className="h-4 w-4 stroke-[2.8] text-emerald-600 shrink-0" />}
                    <span>{btn.label}</span>
                  </button>
                );
              })}
            </div>

            {/* Footer Status / Continue Unlock */}
            <div className="pt-0.5 text-center">
              {allThreeOpened ? (
                <button
                  type="button"
                  disabled={completing}
                  onClick={() => void finalizeJoin()}
                  className="w-full rounded-lg py-2.5 text-xs font-extrabold transition-opacity hover:opacity-90 cursor-pointer"
                  style={{ backgroundColor: '#10B981', color: '#FFFFFF' }}
                >
                  {completing ? 'Opening Learnix...' : 'Continue to Learnix'}
                </button>
              ) : (
                <p className="text-[11.5px] font-medium" style={{ color: '#9CA3AF' }}>
                  {openedCount > 0
                    ? `Open all 3 to continue. (${openedCount}/3 opened)`
                    : 'Open all 3 to continue.'}
                </p>
              )}
            </div>
          </div>
        </motion.div>
      </motion.div>
    </AnimatePresence>
  );
};

/**
 * Admin Panel Configuration Card to edit the 3 First-Login Community Links anytime.
 */
export const AdminCommunitySettingsCard: React.FC = () => {
  const [theme] = useLearnixTheme();
  const isDark = theme === 'dark';
  const [form, setForm] = useState<CommunityLinksConfig>(DEFAULT_COMMUNITY);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState('');

  useEffect(() => {
    apiFetch<{ community: CommunityLinksConfig }>('/admin/community')
      .then((res) => {
        if (res.community) setForm(res.community);
      })
      .catch(() => {});
  }, []);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setFeedback('');
    try {
      const res = await apiFetch<{ community: CommunityLinksConfig; message: string }>(
        '/admin/community',
        {
          method: 'PUT',
          body: JSON.stringify(form),
        }
      );
      if (res.community) setForm(res.community);
      setFeedback(res.message || 'Community links saved.');
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Could not save community links');
    } finally {
      setSaving(false);
    }
  };

  const cardSurface = isDark
    ? 'bg-[#0D1322] border-white/[0.08] shadow-[0_12px_36px_rgba(0,0,0,0.4)]'
    : 'bg-white border-slate-200/90 shadow-[0_1px_3px_rgba(15,23,42,0.03),0_8px_24px_rgba(15,23,42,0.04)]';

  const inputSurface = isDark
    ? 'bg-[#080D19] border-white/[0.1] text-slate-100 placeholder-slate-500 focus:border-[#1570EF]'
    : 'bg-slate-50/70 border-slate-200 text-slate-900 placeholder-slate-400 focus:bg-white focus:border-[#1570EF]';

  return (
    <form
      onSubmit={handleSave}
      className={`rounded-2xl border p-5 sm:p-6 space-y-5 transition-colors ${cardSurface}`}
    >
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-start gap-3.5">
          <div
            className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border ${
              isDark
                ? 'bg-emerald-500/10 border-emerald-500/25 text-emerald-400'
                : 'bg-emerald-50 border-emerald-200/80 text-emerald-600'
            }`}
          >
            <Users className="h-5 w-5" />
          </div>
          <div>
            <h3
              className={`font-display text-base sm:text-lg font-bold ${
                isDark ? 'text-slate-100' : 'text-slate-900'
              }`}
            >
              Community Channels
            </h3>
            <p className={`text-xs mt-0.5 leading-relaxed ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
              Configure the WhatsApp and Telegram links shown to new students after their first login.
            </p>
          </div>
        </div>

        <button
          type="button"
          role="switch"
          aria-checked={form.enabled}
          onClick={() => setForm((p) => ({ ...p, enabled: !p.enabled }))}
          className={`inline-flex items-center gap-2.5 self-start sm:self-auto rounded-xl border px-3.5 py-2 text-xs font-semibold transition-colors cursor-pointer ${
            form.enabled
              ? isDark
                ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
                : 'border-emerald-200 bg-emerald-50 text-emerald-700'
              : isDark
                ? 'border-white/[0.08] bg-[#080D19] text-slate-400'
                : 'border-slate-200 bg-slate-100 text-slate-600'
          }`}
        >
          <span
            className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors ${
              form.enabled ? 'bg-emerald-500' : isDark ? 'bg-slate-700' : 'bg-slate-300'
            }`}
          >
            <span
              className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow transition-transform ${
                form.enabled ? 'translate-x-4' : 'translate-x-1'
              }`}
            />
          </span>
          <span>{form.enabled ? 'Popup Enabled' : 'Popup Disabled'}</span>
        </button>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div>
          <label
            className={`block text-xs font-semibold mb-1.5 ${
              isDark ? 'text-slate-300' : 'text-slate-700'
            }`}
          >
            WhatsApp Channel URL
          </label>
          <input
            type="url"
            required
            value={form.whatsappChannelUrl}
            onChange={(e) => setForm((p) => ({ ...p, whatsappChannelUrl: e.target.value }))}
            placeholder="https://whatsapp.com/channel/..."
            className={`w-full rounded-xl border px-3.5 py-2.5 text-xs sm:text-sm outline-none transition-colors ${inputSurface}`}
          />
        </div>

        <div>
          <label
            className={`block text-xs font-semibold mb-1.5 ${
              isDark ? 'text-slate-300' : 'text-slate-700'
            }`}
          >
            Telegram Channel URL
          </label>
          <input
            type="url"
            required
            value={form.telegramChannelUrl}
            onChange={(e) => setForm((p) => ({ ...p, telegramChannelUrl: e.target.value }))}
            placeholder="https://t.me/..."
            className={`w-full rounded-xl border px-3.5 py-2.5 text-xs sm:text-sm outline-none transition-colors ${inputSurface}`}
          />
        </div>

        <div>
          <label
            className={`block text-xs font-semibold mb-1.5 ${
              isDark ? 'text-slate-300' : 'text-slate-700'
            }`}
          >
            Telegram Group URL
          </label>
          <input
            type="url"
            required
            value={form.telegramGroupUrl}
            onChange={(e) => setForm((p) => ({ ...p, telegramGroupUrl: e.target.value }))}
            placeholder="https://t.me/..."
            className={`w-full rounded-xl border px-3.5 py-2.5 text-xs sm:text-sm outline-none transition-colors ${inputSurface}`}
          />
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
        <div className="flex items-center gap-2">
          {feedback && (
            <span
              className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-semibold ${
                isDark
                  ? 'bg-emerald-500/15 text-emerald-300'
                  : 'bg-emerald-50 text-emerald-700 border border-emerald-200'
              }`}
            >
              <Check className="h-3.5 w-3.5" />
              {feedback}
            </span>
          )}
        </div>
        <button
          type="submit"
          disabled={saving}
          style={{ color: '#FFFFFF' }}
          className="rounded-xl bg-[#1570EF] hover:bg-[#175CD3] px-5 py-2.5 text-xs sm:text-sm font-semibold text-white shadow-sm transition-all disabled:opacity-60 cursor-pointer"
        >
          {saving ? 'Saving...' : 'Save Channel Links'}
        </button>
      </div>
    </form>
  );
};
