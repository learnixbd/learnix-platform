import React, { useEffect, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Check, Users } from 'lucide-react';
import { LearnixWordmark } from './LearnixLogo';
import { apiFetch } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { useLearnixTheme } from '../lib/theme';
import { notifyPlatformConfigChanged } from '../lib/platformConfig';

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

const BN_DIGITS = ['০', '১', '২', '৩', '৪', '৫'];
const VERIFY_WAIT_MS = 5000;

export const CommunityJoinModal: React.FC = () => {
  const { user, markCommunityJoined } = useAuth();
  const [config, setConfig] = useState<CommunityLinksConfig | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [opened, setOpened] = useState<Record<ChannelKey, boolean>>({
    whatsapp: false,
    tg_channel: false,
    tg_group: false,
  });
  const [pendingUntil, setPendingUntil] = useState<Partial<Record<ChannelKey, number>>>({});
  const [nowTs, setNowTs] = useState<number>(() => Date.now());
  const [completing, setCompleting] = useState(false);

  const shouldEvaluate = Boolean(
    user &&
      user.role !== 'ADMIN' &&
      user.onboardingCompleted !== false &&
      !user.communityJoined
  );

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

  useEffect(() => {
    const keys = Object.keys(pendingUntil) as ChannelKey[];
    if (keys.length === 0) return;
    const timer = window.setInterval(() => {
      const ts = Date.now();
      setNowTs(ts);
      const matured: ChannelKey[] = [];
      for (const k of keys) {
        const due = pendingUntil[k];
        if (due && ts >= due) matured.push(k);
      }
      if (matured.length > 0) {
        setPendingUntil((prev) => {
          const copy = { ...prev };
          for (const k of matured) delete copy[k];
          return copy;
        });
        setOpened((prev) => {
          const next = { ...prev };
          for (const k of matured) next[k] = true;
          if (user) {
            try {
              localStorage.setItem(`learnix_community_progress_${user.id}`, JSON.stringify(next));
            } catch {
              // ignore
            }
          }
          return next;
        });
      }
    }, 250);
    return () => window.clearInterval(timer);
  }, [pendingUntil, user]);

  const openedCount =
    (opened.whatsapp ? 1 : 0) + (opened.tg_channel ? 1 : 0) + (opened.tg_group ? 1 : 0);
  const allThreeOpened = openedCount === 3;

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
      // persisted locally too
    }
    markCommunityJoined();
    setCompleting(false);
  };

  if (!shouldEvaluate || !loaded || (config && !config.enabled)) {
    return null;
  }

  const activeConfig = config || DEFAULT_COMMUNITY;

  const handleOpenChannel = (key: ChannelKey, url: string) => {
    window.open(url, '_blank', 'noopener,noreferrer');
    if (opened[key]) return;
    const due = Date.now() + VERIFY_WAIT_MS;
    setNowTs(Date.now());
    setPendingUntil((prev) => ({ ...prev, [key]: due }));
  };

  const channels: Array<{
    key: ChannelKey;
    title: string;
    subtitle: string;
    url: string;
    color: string;
    svg: React.ReactNode;
  }> = [
    {
      key: 'whatsapp',
      title: 'WhatsApp চ্যানেল',
      subtitle: 'অফিশিয়াল আপডেট ও রিমাইন্ডার',
      url: activeConfig.whatsappChannelUrl,
      color: '#1ebe5d',
      svg: (
        <svg viewBox="0 0 24 24" className="h-[25px] w-[25px]" fill="none" stroke="#fff" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
          <path d="M3 21l1.7-5A8.5 8.5 0 1 1 8 19.6L3 21z" />
          <path d="M9.5 9.5c.3 2 2.5 4.2 4.5 4.5l1.5-1.2 2 1v1.5a2 2 0 0 1-2.2 1.7A11 11 0 0 1 7 8.7 2 2 0 0 1 8.7 6.5h1.5l1 2z" />
        </svg>
      ),
    },
    {
      key: 'tg_channel',
      title: 'Telegram চ্যানেল',
      subtitle: 'লেকচার শিট, PDF ও নোটিশ',
      url: activeConfig.telegramChannelUrl,
      color: '#229ED9',
      svg: (
        <svg viewBox="0 0 24 24" className="h-[25px] w-[25px]" fill="none" stroke="#fff" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
          <path d="M21.5 4.5L2.5 11.5l6.5 2.5 2.5 6.5 3.5-4.5 4.5 3.5z" />
          <path d="M9 14l12.5-9.5" />
        </svg>
      ),
    },
    {
      key: 'tg_group',
      title: 'Telegram গ্রুপ',
      subtitle: 'শিক্ষার্থী আলোচনা ও প্রশ্নোত্তর',
      url: activeConfig.telegramGroupUrl,
      color: '#7c3aed',
      svg: (
        <svg viewBox="0 0 24 24" className="h-[25px] w-[25px]" fill="none" stroke="#fff" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
          <circle cx="9" cy="8" r="3.5" />
          <path d="M2.5 19c0-3.2 2.9-5.5 6.5-5.5s6.5 2.3 6.5 5.5" />
          <circle cx="17.5" cy="9" r="2.5" />
          <path d="M17.5 14c2.5 0 4.5 1.7 4.5 4.2" />
        </svg>
      ),
    },
  ];

  return (
    <AnimatePresence>
      <div
        className="fixed inset-0 z-[120] flex items-end sm:items-center justify-center sm:p-4 backdrop-blur-md"
        style={{ backgroundColor: 'rgba(11, 4, 32, 0.82)' }}
        role="dialog"
        aria-modal="true"
      >
        <motion.div
          initial={{ opacity: 0, y: 60 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: 40 }}
          transition={{ type: 'spring', stiffness: 280, damping: 26 }}
          className="w-full max-w-[430px] lg:max-w-[580px] overflow-hidden rounded-t-[34px] sm:rounded-[34px] border-t sm:border border-white/20 text-white shadow-[0_-20px_60px_rgba(124,58,237,0.38)]"
          style={{
            background: 'radial-gradient(circle at 50% 0%, #4a1d9e, #160a33 55%, #0c061d)',
          }}
        >
          <div className="flex justify-center pt-7 pb-1 px-5">
            <LearnixWordmark height={38} isDark />
          </div>

          <div className="px-5 pt-3 pb-6 text-center space-y-3.5">
            <div>
              <h2 className="text-[22px] font-extrabold tracking-tight text-white">
                Learnix কমিউনিটিতে যোগ দাও
              </h2>
              <p className="mt-1 text-[13.5px] text-[#bfb3e6]">
                ক্লাস আপডেট, নোট আর নোটিশ সবার আগে পাও
              </p>
            </div>

            {/* 3-segment gold progress bar */}
            <div className="flex gap-1.5">
              {[0, 1, 2].map((idx) => (
                <span
                  key={idx}
                  className="h-[5px] flex-1 rounded-full transition-all duration-300"
                  style={{
                    background:
                      idx < openedCount
                        ? 'linear-gradient(90deg, #f5d477, #ffeab0)'
                        : 'rgba(255,255,255,0.13)',
                  }}
                />
              ))}
            </div>

            <div className="grid gap-2.5 text-left">
              {channels.map((ch) => {
                const isDone = opened[ch.key];
                const due = pendingUntil[ch.key] || 0;
                const remSec = !isDone && due > nowTs ? Math.max(1, Math.min(5, Math.ceil((due - nowTs) / 1000))) : 0;
                return (
                  <button
                    key={ch.key}
                    type="button"
                    onClick={() => handleOpenChannel(ch.key, ch.url)}
                    className="flex items-center gap-3.5 rounded-[22px] p-3 transition-transform active:scale-[0.97] cursor-pointer text-left"
                    style={{
                      backgroundColor: 'rgba(255,255,255,0.06)',
                      border: `1px solid ${isDone ? 'rgba(245, 212, 119, 0.55)' : 'rgba(255,255,255,0.11)'}`,
                    }}
                  >
                    <span
                      className="grid h-[50px] w-[50px] shrink-0 place-items-center rounded-[17px]"
                      style={{
                        backgroundColor: ch.color,
                        boxShadow: `0 8px 22px ${ch.color}66`,
                      }}
                    >
                      {ch.svg}
                    </span>
                    <span className="min-w-0 flex-1 leading-snug">
                      <span className="block text-[16px] font-bold text-white">{ch.title}</span>
                      <small className="block text-[12px] font-medium text-[#bfb3e6]">
                        {ch.subtitle}
                      </small>
                    </span>
                    <span
                      className="shrink-0 rounded-full px-3.5 py-1.5 text-[12.5px] font-extrabold"
                      style={{
                        backgroundColor: isDone ? '#f5d477' : remSec > 0 ? 'rgba(245, 212, 119, 0.2)' : '#ffffff',
                        color: remSec > 0 ? '#ffe799' : '#24095e',
                      }}
                    >
                      {isDone ? '✓' : remSec > 0 ? `${BN_DIGITS[remSec]} সে.` : 'যোগ দাও'}
                    </span>
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              disabled={!allThreeOpened || completing}
              onClick={() => void finalizeJoin()}
              className="w-full rounded-[20px] py-4 text-[17px] font-extrabold transition-all cursor-pointer disabled:cursor-not-allowed"
              style={
                allThreeOpened
                  ? {
                      background:
                        'linear-gradient(110deg, #8b46f6 30%, #b992ff 50%, #4c1bb8 70%)',
                      color: '#ffffff',
                      boxShadow: '0 14px 30px rgba(106, 31, 232, 0.35)',
                    }
                  : {
                      backgroundColor: 'rgba(255,255,255,0.08)',
                      color: 'rgba(255,255,255,0.5)',
                    }
              }
            >
              {completing
                ? 'প্রবেশ করা হচ্ছে...'
                : allThreeOpened
                  ? '৩/৩ সম্পন্ন · শুরু করো'
                  : `${BN_DIGITS[openedCount]}/৩ সম্পন্ন`}
            </button>
          </div>
        </motion.div>
      </div>
    </AnimatePresence>
  );
};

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
      if (res.community) {
        setForm(res.community);
        notifyPlatformConfigChanged({ community: res.community });
      }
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
              Configure the WhatsApp and Telegram links shown to new students after their first login on App and Web.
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
