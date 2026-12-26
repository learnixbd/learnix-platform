import React, { useEffect, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Check, Users } from 'lucide-react';
import { LearnixLogo, LearnixWordmark } from './LearnixLogo';
import { apiFetch } from '../lib/api';
import { useAuth } from '../context/AuthContext';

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
 * Admin Studio Configuration Card to edit the 3 First-Login Community Links anytime.
 */
export const AdminCommunitySettingsCard: React.FC = () => {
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
      setFeedback(res.message || 'Community links saved!');
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Could not save community links');
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={handleSave} className="glass-card rounded-3xl p-6 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="font-display text-lg font-bold text-white flex items-center gap-2">
            <Users className="h-5 w-5 text-emerald-400" /> First-Login Stay Connected Channels
          </h3>
          <p className="text-xs text-slate-400 mt-0.5">
            New students must open all 3 links (WhatsApp Channel, Telegram Channel &amp; Telegram Group) after their first login across Website &amp; Android App.
          </p>
        </div>

        <label className="inline-flex items-center gap-2 text-xs font-bold text-white cursor-pointer">
          <input
            type="checkbox"
            checked={form.enabled}
            onChange={(e) => setForm((p) => ({ ...p, enabled: e.target.checked }))}
            className="h-4 w-4 accent-emerald-500"
          />
          <span>Popup Enabled</span>
        </label>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div>
          <label className="block text-xs font-semibold text-slate-300 mb-1.5">
            WhatsApp Channel URL
          </label>
          <input
            type="url"
            required
            value={form.whatsappChannelUrl}
            onChange={(e) => setForm((p) => ({ ...p, whatsappChannelUrl: e.target.value }))}
            placeholder="https://whatsapp.com/channel/..."
            className="w-full rounded-xl border border-indigo-500/20 bg-[#0b1026] px-3.5 py-2.5 text-sm text-white focus:border-violet-500 focus:outline-none"
          />
        </div>

        <div>
          <label className="block text-xs font-semibold text-slate-300 mb-1.5">
            Telegram Channel URL
          </label>
          <input
            type="url"
            required
            value={form.telegramChannelUrl}
            onChange={(e) => setForm((p) => ({ ...p, telegramChannelUrl: e.target.value }))}
            placeholder="https://t.me/..."
            className="w-full rounded-xl border border-indigo-500/20 bg-[#0b1026] px-3.5 py-2.5 text-sm text-white focus:border-violet-500 focus:outline-none"
          />
        </div>

        <div>
          <label className="block text-xs font-semibold text-slate-300 mb-1.5">
            Telegram Group URL
          </label>
          <input
            type="url"
            required
            value={form.telegramGroupUrl}
            onChange={(e) => setForm((p) => ({ ...p, telegramGroupUrl: e.target.value }))}
            placeholder="https://t.me/..."
            className="w-full rounded-xl border border-indigo-500/20 bg-[#0b1026] px-3.5 py-2.5 text-sm text-white focus:border-violet-500 focus:outline-none"
          />
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <button
          type="submit"
          disabled={saving}
          className="learnix-gradient-btn rounded-xl px-5 py-2.5 text-xs sm:text-sm font-semibold text-white disabled:opacity-60 cursor-pointer"
        >
          {saving ? 'Saving Links...' : 'Save Community Channel Links'}
        </button>
        {feedback && <span className="text-xs font-semibold text-emerald-400">{feedback}</span>}
      </div>
    </form>
  );
};
