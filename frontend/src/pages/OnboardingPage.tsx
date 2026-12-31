import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AcademicProfile, useAuth } from '../context/AuthContext';
import { apiFetch } from '../lib/api';
import { ONBOARDING_ASSETS, OnboardingAssetKey } from '../lib/onboardingAssets';
import { usePlatformConfig } from '../lib/platformConfig';

type StepKey = 'intro' | 'cls' | 'level' | 'ssc' | 'hsc' | 'alim' | 'ver' | 'div' | 'hi';

interface RawOnboardingAnswers {
  cls: string;
  level: string;
  ssc: string;
  hsc: string;
  alim: string;
  ver: string;
  div: string;
}

interface StepOption {
  value: string | number;
  label: string;
  badgeColor?: string;
  assetKey?: OnboardingAssetKey;
}

const BN_DIGITS = '০১২৩৪৫৬৭৮৯';
const toBn = (n: number | string): string =>
  String(n).replace(/\d/g, (d) => BN_DIGITS[Number(d)] ?? d);

const STEP_CONFIG: Record<
  Exclude<StepKey, 'intro' | 'hi'>,
  { question: string; options: StepOption[] }
> = {
  cls: {
    question: 'তুমি কোন ক্লাসে পড়ো?',
    options: [
      { value: 5, label: 'ক্লাস ৫', badgeColor: '#f97316' },
      { value: 6, label: 'ক্লাস ৬', badgeColor: '#14b8a6' },
      { value: 7, label: 'ক্লাস ৭', badgeColor: '#65a30d' },
      { value: 8, label: 'ক্লাস ৮', badgeColor: '#a855f7' },
      { value: 'ssc', label: 'এসএসসি', badgeColor: '#2563eb' },
      { value: 'hi', label: 'এইচএসসি / আলিম', badgeColor: '#db2777' },
    ],
  },
  level: {
    question: 'তোমার লেভেল?',
    options: [
      { value: 'hsc', label: 'এইচএসসি / অ্যাডমিশন', assetKey: 'cap' },
      { value: 'alim', label: 'আলিম', assetKey: 'book' },
    ],
  },
  ssc: {
    question: 'তোমার ব্যাচ?',
    options: [2026, 2027, 2028].map((y) => ({
      value: y,
      label: `এসএসসি ${toBn(y)}`,
      badgeColor: y === 2026 ? '#7c3aed' : y === 2027 ? '#2563eb' : '#0d9488',
    })),
  },
  hsc: {
    question: 'তোমার ব্যাচ?',
    options: [
      { value: 1, label: 'রি-অ্যাডমিশন ২০২৫', badgeColor: '#e11d48' },
      { value: 2, label: 'অ্যাডমিশন ২০২৬', badgeColor: '#ea580c' },
      { value: 3, label: 'এইচএসসি ২০২৭', badgeColor: '#7c3aed' },
      { value: 4, label: 'এইচএসসি ২০২৮', badgeColor: '#2563eb' },
    ],
  },
  alim: {
    question: 'তোমার ব্যাচ?',
    options: [2026, 2027, 2028].map((y) => ({
      value: y,
      label: `আলিম ${toBn(y)}`,
      badgeColor: y === 2026 ? '#7c3aed' : y === 2027 ? '#059669' : '#2563eb',
    })),
  },
  ver: {
    question: 'তুমি কোন ভার্সনে পড়ো?',
    options: [
      { value: 'bn', label: 'বাংলা ভার্সন', badgeColor: '#059669' },
      { value: 'en', label: 'ইংলিশ ভার্সন', badgeColor: '#2563eb' },
    ],
  },
  div: {
    question: 'তুমি কোন বিভাগে পড়ো?',
    options: [
      { value: 's', label: 'বিজ্ঞান', assetKey: 'sci' },
      { value: 'h', label: 'মানবিক', assetKey: 'hum' },
      { value: 'c', label: 'বাণিজ্য', assetKey: 'com' },
    ],
  },
};

function mapSubmissionToAcademicProfile(raw: RawOnboardingAnswers): AcademicProfile {
  const cls = String(raw.cls || '');
  let stream = 'Class 6 - 10';
  let level = 'Class 10';
  let batch = 'SSC 2027';

  if (cls === 'hi') {
    stream = 'Class 11 - 12';
    const isAlim = raw.level === 'alim';
    level = isAlim ? 'Alim' : 'HSC';
    if (isAlim) {
      batch = `Alim ${raw.alim || '2027'}`;
    } else {
      const hscCode = String(raw.hsc || '3');
      if (hscCode === '1') {
        stream = 'Admission';
        level = 'Admission';
        batch = 'Re-Admission 2025';
      } else if (hscCode === '2') {
        stream = 'Admission';
        level = 'Admission';
        batch = 'Admission 2026';
      } else if (hscCode === '4') {
        batch = 'HSC 2028';
      } else {
        batch = 'HSC 2027';
      }
    }
  } else if (cls === 'ssc') {
    stream = 'Class 6 - 10';
    level = 'SSC';
    batch = `SSC ${raw.ssc || '2027'}`;
  } else if (['5', '6', '7', '8'].includes(cls)) {
    stream = 'Class 6 - 10';
    level = `Class ${cls}`;
    batch = `Class ${cls}`;
  }

  const version = raw.ver === 'en' ? 'English' : 'Bangla';
  const group =
    raw.div === 'h'
      ? 'Humanities'
      : raw.div === 'c'
        ? 'Business Studies'
        : raw.div === 's'
          ? 'Science'
          : undefined;

  return { stream, level, version, batch, group };
}

interface ConfettiPiece {
  id: number;
  leftPct: number;
  color: string;
  delaySec: number;
}

export const OnboardingPage: React.FC = () => {
  const { user, completeOnboarding, markCommunityJoined } = useAuth();
  const { community } = usePlatformConfig();
  const navigate = useNavigate();

  const [history, setHistory] = useState<StepKey[]>(['intro']);
  const [track, setTrack] = useState<'jr' | 'ssc' | 'hi' | ''>('');
  const [answers, setAnswers] = useState<RawOnboardingAnswers>({
    cls: '',
    level: '',
    ssc: '',
    hsc: '',
    alim: '',
    ver: '',
    div: '',
  });
  const [pickedValue, setPickedValue] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [communityOpen, setCommunityOpen] = useState(false);
  const [openedChannels, setOpenedChannels] = useState<Record<'wa' | 'tg_ch' | 'tg_grp', boolean>>({
    wa: false,
    tg_ch: false,
    tg_grp: false,
  });
  const [pendingUntil, setPendingUntil] = useState<Partial<Record<'wa' | 'tg_ch' | 'tg_grp', number>>>({});
  const [nowTs, setNowTs] = useState<number>(() => Date.now());
  const [confettiPieces, setConfettiPieces] = useState<ConfettiPiece[]>([]);

  const draftStorageKey = user ? `learnix_ob_draft_${user.id}` : '';

  useEffect(() => {
    if (!draftStorageKey) return;
    try {
      const raw = localStorage.getItem(draftStorageKey);
      if (!raw) return;
      const parsed = JSON.parse(raw) as {
        history?: StepKey[];
        track?: 'jr' | 'ssc' | 'hi' | '';
        answers?: RawOnboardingAnswers;
        communityOpen?: boolean;
        openedChannels?: Record<'wa' | 'tg_ch' | 'tg_grp', boolean>;
      };
      if (Array.isArray(parsed.history) && parsed.history.length > 0) {
        setHistory(parsed.history);
      }
      if (parsed.track !== undefined) setTrack(parsed.track);
      if (parsed.answers) setAnswers(parsed.answers);
      if (parsed.communityOpen) setCommunityOpen(true);
      if (parsed.openedChannels) setOpenedChannels(parsed.openedChannels);
    } catch {
      // ignore
    }
  }, [draftStorageKey]);

  useEffect(() => {
    if (!draftStorageKey) return;
    try {
      localStorage.setItem(
        draftStorageKey,
        JSON.stringify({ history, track, answers, communityOpen, openedChannels })
      );
    } catch {
      // ignore
    }
  }, [draftStorageKey, history, track, answers, communityOpen, openedChannels]);

  useEffect(() => {
    const keys = Object.keys(pendingUntil) as Array<'wa' | 'tg_ch' | 'tg_grp'>;
    if (keys.length === 0) return;
    const timer = window.setInterval(() => {
      const ts = Date.now();
      setNowTs(ts);
      const matured: Array<'wa' | 'tg_ch' | 'tg_grp'> = [];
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
        setOpenedChannels((prev) => {
          const next = { ...prev };
          for (const k of matured) next[k] = true;
          return next;
        });
      }
    }, 250);
    return () => window.clearInterval(timer);
  }, [pendingUntil]);

  const currentStep = history[history.length - 1] || 'intro';
  const studentName = user?.fullName?.trim() || 'শিক্ষার্থী';

  const haptic = useCallback(() => {
    try {
      navigator.vibrate?.(14);
    } catch {
      // ignore
    }
  }, []);

  // Spawn celebratory confetti whenever reaching the welcome ("hi") step
  useEffect(() => {
    if (currentStep !== 'hi') {
      setConfettiPieces([]);
      return;
    }
    const palette = ['#8b46f6', '#facc15', '#ec4899', '#22c55e'];
    const pieces: ConfettiPiece[] = Array.from({ length: 42 }, (_, idx) => ({
      id: idx,
      leftPct: Math.random() * 100,
      color: palette[idx % palette.length],
      delaySec: Number((Math.random() * 0.95).toFixed(2)),
    }));
    setConfettiPieces(pieces);
    const timer = window.setTimeout(() => setConfettiPieces([]), 4200);
    return () => window.clearTimeout(timer);
  }, [currentStep]);

  const progressPct = useMemo(() => {
    if (currentStep === 'intro') return 0;
    if (currentStep === 'hi') return 100;
    return Math.min(90, history.length * 18);
  }, [currentStep, history.length]);

  const handleBack = () => {
    if (submitting || busy) return;
    if (communityOpen) {
      setCommunityOpen(false);
      setErrorMsg('');
      return;
    }
    if (history.length > 1) {
      haptic();
      setPickedValue(null);
      setErrorMsg('');
      setHistory((prev) => prev.slice(0, -1));
    }
  };

  const handlePickOption = (step: Exclude<StepKey, 'intro' | 'hi'>, rawVal: string | number) => {
    if (busy || submitting) return;
    const val = String(rawVal);
    haptic();
    setBusy(true);
    setPickedValue(val);
    setErrorMsg('');

    const nextAnswers: RawOnboardingAnswers = { ...answers, [step]: val };
    let nextTrack = track;
    let nextStep: StepKey = 'hi';

    if (step === 'cls') {
      nextTrack = val === 'ssc' ? 'ssc' : val === 'hi' ? 'hi' : 'jr';
      if (nextTrack !== 'hi') {
        nextAnswers.level = '';
        nextAnswers.hsc = '';
        nextAnswers.alim = '';
      }
      if (nextTrack !== 'ssc') {
        nextAnswers.ssc = '';
      }
      if (nextTrack === 'jr') {
        nextAnswers.div = '';
      }
      nextStep = val === 'ssc' ? 'ssc' : val === 'hi' ? 'level' : 'ver';
    } else if (step === 'level') {
      if (val === 'hsc') nextAnswers.alim = '';
      else nextAnswers.hsc = '';
      nextStep = val === 'alim' ? 'alim' : 'hsc';
    } else if (step === 'ssc' || step === 'hsc' || step === 'alim') {
      nextStep = 'ver';
    } else if (step === 'ver') {
      nextStep = nextTrack === 'jr' ? 'hi' : 'div';
    } else {
      nextStep = 'hi';
    }

    setAnswers(nextAnswers);
    setTrack(nextTrack);

    window.setTimeout(() => {
      setHistory((prev) => [...prev, nextStep]);
      setPickedValue(null);
      setBusy(false);
    }, 360);
  };

  const finalizeOnboarding = async () => {
    if (submitting) return;
    setSubmitting(true);
    setErrorMsg('');
    try {
      const profile = mapSubmissionToAcademicProfile(answers);
      await completeOnboarding(profile);
      if (draftStorageKey) {
        try {
          localStorage.removeItem(draftStorageKey);
        } catch {
          // ignore
        }
      }
      if (community.enabled && user) {
        try {
          localStorage.setItem(`learnix_community_done_${user.id}`, '1');
        } catch {
          // ignore
        }
        await apiFetch('/student/community-joined', { method: 'POST' }).catch(() => {});
        markCommunityJoined();
      }
      let target = '/';
      try {
        const saved = sessionStorage.getItem('learnix_post_onboarding_redirect') || '';
        if (saved.startsWith('/') && !saved.startsWith('//') && !saved.startsWith('/auth')) {
          target = saved;
        }
        sessionStorage.removeItem('learnix_post_onboarding_redirect');
      } catch {
        // ignore
      }
      navigate(target, { replace: true });
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'সেভ করতে সমস্যা হয়েছে, আবার চেষ্টা করো।'
      );
      setSubmitting(false);
    }
  };

  const handleWelcomeContinue = () => {
    if (submitting) return;
    haptic();
    if (!community.enabled || user?.communityJoined) {
      void finalizeOnboarding();
    } else {
      setErrorMsg('');
      setCommunityOpen(true);
      // Persist academic profile immediately so any error on the community sheet never resets back to step 1
      const profile = mapSubmissionToAcademicProfile(answers);
      void completeOnboarding(profile).catch(() => {});
    }
  };

  const channelItems = useMemo(
    () => [
      {
        key: 'wa' as const,
        title: 'WhatsApp চ্যানেল',
        desc: 'নোটিশ ও আপডেট',
        url: community.whatsappChannelUrl || 'https://whatsapp.com',
        color: '#22c55e',
        svg: <path d="M4 20l1.5-4.5A8 8 0 1 1 9 18.8Z" />,
      },
      {
        key: 'tg_ch' as const,
        title: 'টেলিগ্রাম চ্যানেল',
        desc: 'লেকচার শিট ও নোট',
        url: community.telegramChannelUrl || 'https://t.me/Learnix_Official',
        color: '#38a8f5',
        svg: <path d="M21 4L3 11l6 2 2 6 3-4 4 3ZM9 13l12-9" />,
      },
      {
        key: 'tg_grp' as const,
        title: 'টেলিগ্রাম গ্রুপ',
        desc: 'প্রশ্ন করো, একসাথে পড়ো',
        url: community.telegramGroupUrl || 'https://t.me/Learnix_Community',
        color: '#a066ff',
        svg: (
          <>
            <circle cx="9" cy="8" r="3.5" />
            <path d="M2.5 20a6.5 6.5 0 0 1 13 0M16 5a3.5 3.5 0 0 1 0 7M18 14a6 6 0 0 1 3.5 6" />
          </>
        ),
      },
    ],
    [community.telegramChannelUrl, community.telegramGroupUrl, community.whatsappChannelUrl]
  );

  const joinedCount =
    (openedChannels.wa ? 1 : 0) +
    (openedChannels.tg_ch ? 1 : 0) +
    (openedChannels.tg_grp ? 1 : 0);

  const renderBadgeGlyph = (opt: StepOption): string => {
    if (typeof opt.value === 'number') {
      return opt.value > 100 ? toBn(String(opt.value).slice(-2)) : toBn(opt.value);
    }
    if (opt.value === 'ssc') return 'S';
    if (opt.value === 'hi') return 'H';
    if (opt.value === 'bn') return 'বাং';
    if (opt.value === 'en') return 'EN';
    return String(opt.value).slice(0, 2).toUpperCase();
  };

  const stepDef =
    currentStep !== 'intro' && currentStep !== 'hi' ? STEP_CONFIG[currentStep] : null;

  return (
    <div className="lx-ob-root fixed inset-0 z-50 overflow-y-auto overflow-x-hidden bg-[#f6f3fe] text-[#1a1233] select-none">
      <style>{`
        .lx-ob-root, .lx-ob-root * {
          font-family: 'Hind Siliguri', 'Plus Jakarta Sans', 'Inter', system-ui, sans-serif;
          -webkit-tap-highlight-color: transparent;
        }
        @keyframes lxObDrift {
          to { transform: translate(-40px, 60px) scale(1.22); }
        }
        @keyframes lxObFloat {
          0%, 100% { transform: translateY(0); }
          50% { transform: translateY(-10px); }
        }
        @keyframes lxObPop {
          from { transform: scale(0.72); opacity: 0; }
          to { transform: scale(1); opacity: 1; }
        }
        @keyframes lxObUp {
          from { transform: translateY(28px); opacity: 0; }
          to { transform: translateY(0); opacity: 1; }
        }
        @keyframes lxObShine {
          to { background-position: 250% 0; }
        }
        @keyframes lxObFall {
          to { transform: translateY(106vh) rotate(540deg); }
        }
        @keyframes lxObRise {
          from { transform: translateY(48px); opacity: 0; }
          to { transform: translateY(0); opacity: 1; }
        }
        .lx-ob-blob-1 {
          animation: lxObDrift 9s ease-in-out infinite alternate;
        }
        .lx-ob-blob-2 {
          animation: lxObDrift 10s ease-in-out -4s infinite alternate;
        }
        .lx-ob-float {
          animation: lxObFloat 3s ease-in-out infinite;
        }
        .lx-ob-pop {
          animation: lxObPop 0.45s cubic-bezier(0.3, 1.5, 0.5, 1) both;
        }
        .lx-ob-up {
          animation: lxObUp 0.45s cubic-bezier(0.2, 1.15, 0.4, 1) both;
        }
        .lx-ob-cta {
          background: linear-gradient(110deg, #8b46f6 30%, #b992ff 50%, #4c1bb8 70%) 0 / 250% 100%;
          animation: lxObShine 3s linear infinite;
          box-shadow: 0 14px 30px rgba(106, 31, 232, 0.34);
        }
        .lx-ob-cta:disabled {
          opacity: 0.72;
          cursor: default;
        }
        .lx-ob-confetti {
          position: fixed;
          top: -14px;
          width: 9px;
          height: 15px;
          border-radius: 2px;
          pointer-events: none;
          z-index: 70;
          animation: lxObFall 2.9s ease-in forwards;
        }
        .lx-ob-sheet {
          background: radial-gradient(circle at 50% 0%, #4a1d9e, #160a33 58%, #0c061d);
          box-shadow: 0 -20px 60px rgba(124, 58, 237, 0.36);
          animation: lxObRise 0.45s cubic-bezier(0.2, 1.15, 0.4, 1) both;
        }
        @media (prefers-reduced-motion: reduce) {
          .lx-ob-blob-1, .lx-ob-blob-2, .lx-ob-float, .lx-ob-pop, .lx-ob-up, .lx-ob-cta, .lx-ob-confetti, .lx-ob-sheet {
            animation: none !important;
          }
        }
      `}</style>

      {/* Ambient Floating Blobs (Scales proportionally from mobile up to 4K TVs) */}
      <div
        aria-hidden="true"
        className="lx-ob-blob-1 pointer-events-none fixed -top-24 -right-28 h-[300px] w-[300px] lg:h-[520px] lg:w-[520px] 2xl:h-[720px] 2xl:w-[720px] rounded-full bg-[#9b5cff] opacity-35 blur-[72px] lg:blur-[110px]"
      />
      <div
        aria-hidden="true"
        className="lx-ob-blob-2 pointer-events-none fixed -bottom-28 -left-28 h-[300px] w-[300px] lg:h-[520px] lg:w-[520px] 2xl:h-[720px] 2xl:w-[720px] rounded-full bg-[#ff8fc7] opacity-35 blur-[72px] lg:blur-[110px]"
      />

      {/* Celebratory Confetti Rain */}
      {confettiPieces.map((piece) => (
        <i
          key={piece.id}
          aria-hidden="true"
          className="lx-ob-confetti"
          style={{
            left: `${piece.leftPct}%`,
            backgroundColor: piece.color,
            animationDelay: `${piece.delaySec}s`,
          }}
        />
      ))}

      {/* Main Responsive Stage:
          - Small screens (< 1024px): Exact 1:1 430px mobile onboarding column
          - Large monitors & 4K TVs (lg / xl / 2xl / 4K): Full-screen widescreen 2-column glassmorphic stage */}
      <div className="relative z-10 mx-auto flex min-h-dvh w-full max-w-[430px] flex-col px-5 pt-4 pb-6 lg:max-w-none lg:px-[clamp(32px,4.5vw,120px)] lg:py-[clamp(24px,3.2vh,56px)]">
        {/* Top Progress Header */}
        <header
          className={`flex items-center gap-3.5 lg:gap-6 transition-opacity duration-200 ${
            currentStep === 'intro' ? 'pointer-events-none opacity-0 lg:opacity-100 lg:pointer-events-auto' : 'opacity-100'
          }`}
        >
          <button
            type="button"
            onClick={handleBack}
            aria-label="Back"
            className={`grid h-11 w-11 lg:h-12 lg:w-12 min-[2200px]:h-16 min-[2200px]:w-16 shrink-0 place-items-center rounded-[15px] lg:rounded-2xl bg-white text-[22px] lg:text-2xl text-[#1a1233] shadow-[0_8px_20px_rgba(76,27,184,0.10)] transition-transform active:scale-95 cursor-pointer ${
              history.length > 1 ? 'visible' : 'invisible'
            }`}
          >
            ←
          </button>

          <div className="h-[9px] lg:h-3 min-[2200px]:h-4 flex-1 overflow-hidden rounded-full bg-[#e6defa]">
            <i
              className="block h-full rounded-full transition-[width] duration-500 ease-out"
              style={{
                width: `${progressPct}%`,
                background: 'linear-gradient(90deg, #9155f7, #5b16d0)',
              }}
            />
          </div>

          <span className="hidden lg:inline-flex items-center rounded-full bg-white/85 px-4 py-1.5 min-[2200px]:px-6 min-[2200px]:py-2.5 text-sm min-[2200px]:text-lg font-bold text-[#5b16d0] shadow-xs">
            {currentStep === 'intro'
              ? 'শুরু'
              : currentStep === 'hi'
                ? 'সম্পন্ন'
                : `ধাপ ${toBn(history.length - 1)}`}
          </span>
        </header>

        {/* STEP A: INTRO ("Hi, I am Lix") */}
        {currentStep === 'intro' && (
          <div className="flex flex-1 flex-col lg:grid lg:grid-cols-12 lg:items-center lg:gap-12 2xl:gap-20">
            {/* Mascot & Speech Bubble */}
            <div className="my-auto text-center lg:col-span-6 lg:flex lg:flex-col lg:items-center lg:justify-center lg:rounded-[36px] lg:border lg:border-white/80 lg:bg-white/55 lg:p-12 2xl:p-16 min-[2200px]:p-24 lg:shadow-[0_24px_70px_rgba(76,27,184,0.10)] lg:backdrop-blur-md">
              <div className="lx-ob-pop mb-7 inline-block rounded-[28px] bg-white px-6 py-5 lg:px-9 lg:py-6 min-[2200px]:px-12 min-[2200px]:py-8 text-[20px] lg:text-[28px] 2xl:text-[34px] min-[2200px]:text-[44px] font-bold shadow-[0_14px_34px_rgba(76,27,184,0.12)]">
                Hi, I am Lix
              </div>
              <img
                src={ONBOARDING_ASSETS.lix}
                alt="Lix"
                className="lx-ob-float mx-auto w-[200px] lg:w-[270px] 2xl:w-[330px] min-[2200px]:w-[430px] object-contain"
              />
            </div>

            {/* Right Desktop Copy + Mobile Bottom CTA */}
            <div className="lg:col-span-6 lg:space-y-7 2xl:space-y-9 lg:px-4">
              <div className="hidden lg:block space-y-4 2xl:space-y-5">
                <span className="inline-flex items-center rounded-full border border-[#6a1fe8]/20 bg-[#efe7ff] px-4 py-1.5 min-[2200px]:px-6 min-[2200px]:py-2.5 text-sm min-[2200px]:text-xl font-bold text-[#6a1fe8]">
                  Learnix পার্সোনালাইজড লার্নিং
                </span>
                <h1 className="text-4xl xl:text-5xl 2xl:text-6xl min-[2200px]:text-7xl font-bold leading-[1.18] tracking-tight text-[#1a1233]">
                  তোমার ক্লাস ও ব্যাচ অনুযায়ী সাজিয়ে নাও নিজের ড্যাশবোর্ড
                </h1>
                <p className="text-lg xl:text-xl 2xl:text-2xl min-[2200px]:text-3xl font-medium text-[#5c5375] leading-relaxed">
                  মাত্র কয়েকটি ক্লিকে তোমার ক্লাস, ভার্সন ও বিভাগ বেছে নাও — যেন তোমার ব্যাচের সব কোর্স, লাইভ মডেল টেস্ট ও নোট সবার আগে পাও।
                </p>
              </div>

              <button
                type="button"
                onClick={() => {
                  haptic();
                  setHistory(['intro', 'cls']);
                }}
                className="lx-ob-cta w-full lg:max-w-[420px] min-[2200px]:max-w-[540px] rounded-[20px] lg:rounded-[24px] py-[17px] lg:py-5 min-[2200px]:py-7 text-[19px] lg:text-[22px] min-[2200px]:text-[30px] font-bold text-white transition-transform active:scale-[0.98] cursor-pointer"
              >
                চলো শুরু করি
              </button>
            </div>
          </div>
        )}

        {/* STEP B: QUESTION & OPTIONS */}
        {stepDef && currentStep !== 'intro' && currentStep !== 'hi' && (
          <div
            key={currentStep}
            className="flex flex-1 flex-col lg:grid lg:grid-cols-12 lg:items-center lg:gap-12 2xl:gap-16 lg:py-6"
          >
            {/* Left / Top: Floating Lix Mascot + Question Speech Bubble */}
            <div className="my-6 flex items-center gap-3.5 lg:col-span-5 lg:my-0 lg:flex-col lg:items-center lg:justify-center lg:gap-7 lg:rounded-[36px] lg:border lg:border-white/80 lg:bg-white/55 lg:p-10 xl:p-12 2xl:p-16 min-[2200px]:p-24 lg:text-center lg:shadow-[0_24px_70px_rgba(76,27,184,0.10)] lg:backdrop-blur-md">
              <img
                src={ONBOARDING_ASSETS.M}
                alt="Lix asking"
                className="lx-ob-float w-[92px] lg:w-[210px] xl:w-[240px] 2xl:w-[290px] min-[2200px]:w-[380px] shrink-0 object-contain"
              />
              <div className="lx-ob-pop rounded-[22px_22px_22px_6px] lg:rounded-[28px] bg-white px-5 py-4 lg:px-8 lg:py-6 min-[2200px]:px-12 min-[2200px]:py-9 text-[20px] lg:text-[28px] xl:text-[32px] 2xl:text-[36px] min-[2200px]:text-[46px] font-bold leading-snug shadow-[0_14px_34px_rgba(76,27,184,0.12)]">
                {stepDef.question}
              </div>
            </div>

            {/* Right / Bottom: Responsive Option Cards
                - Mobile (< 1024px): Exact 1-column stack anchored at bottom
                - Large Monitor / TV (>= 1024px): Spacious 2-column / 3-column grid */}
            <div
              className={`mt-auto lg:mt-0 lg:col-span-7 grid gap-3 lg:gap-4 2xl:gap-6 pt-2 lg:pt-0 ${
                stepDef.options.length >= 6
                  ? 'grid-cols-1 lg:grid-cols-2 min-[2000px]:grid-cols-3'
                  : stepDef.options.length >= 3
                    ? 'grid-cols-1 lg:grid-cols-2'
                    : 'grid-cols-1 lg:grid-cols-2'
              }`}
            >
              {stepDef.options.map((opt, idx) => {
                const isSelected =
                  pickedValue !== null
                    ? pickedValue === String(opt.value)
                    : answers[currentStep] === String(opt.value);

                return (
                  <button
                    key={String(opt.value)}
                    type="button"
                    onClick={() => handlePickOption(currentStep, opt.value)}
                    style={{ animationDelay: `${0.08 + idx * 0.05}s` }}
                    className={`lx-ob-up flex min-h-[74px] lg:min-h-[96px] 2xl:min-h-[116px] min-[2200px]:min-h-[148px] items-center gap-4 lg:gap-5 rounded-[22px] lg:rounded-[26px] border-[1.5px] px-[18px] py-2.5 lg:px-6 lg:py-4 min-[2200px]:px-9 min-[2200px]:py-6 text-left text-[19px] lg:text-[22px] 2xl:text-[25px] min-[2200px]:text-[32px] font-bold transition-all duration-150 active:scale-[0.97] cursor-pointer ${
                      isSelected
                        ? 'border-[#6a1fe8] bg-[#efe7ff] shadow-[0_14px_34px_rgba(106,31,232,0.18)]'
                        : 'border-white bg-white/85 hover:border-[#c9b3ff] hover:bg-white shadow-[0_10px_26px_rgba(76,27,184,0.09)]'
                    }`}
                  >
                    {opt.assetKey ? (
                      <img
                        src={ONBOARDING_ASSETS[opt.assetKey]}
                        alt=""
                        className="h-[52px] w-[52px] lg:h-[62px] lg:w-[62px] 2xl:h-[72px] 2xl:w-[72px] min-[2200px]:h-[92px] min-[2200px]:w-[92px] shrink-0 object-contain"
                      />
                    ) : (
                      <b
                        className="grid h-[52px] w-[52px] lg:h-[62px] lg:w-[62px] 2xl:h-[72px] 2xl:w-[72px] min-[2200px]:h-[92px] min-[2200px]:w-[92px] shrink-0 place-items-center rounded-[17px] lg:rounded-[20px] text-[24px] lg:text-[27px] 2xl:text-[30px] min-[2200px]:text-[38px] font-bold text-white"
                        style={{
                          background: `linear-gradient(145deg, ${opt.badgeColor || '#7c3aed'}, #24095e)`,
                        }}
                      >
                        {renderBadgeGlyph(opt)}
                      </b>
                    )}

                    <span className="flex-1 leading-snug">{opt.label}</span>

                    <u
                      className={`grid h-7 w-7 lg:h-8 lg:w-8 min-[2200px]:h-11 min-[2200px]:w-11 shrink-0 place-items-center rounded-full border-2 text-[15px] lg:text-base min-[2200px]:text-xl no-underline transition-colors ${
                        isSelected
                          ? 'border-[#6a1fe8] bg-[#6a1fe8] text-white'
                          : 'border-[#d8cdf6] bg-transparent text-transparent'
                      }`}
                    >
                      ✓
                    </u>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* STEP C: CELEBRATION WELCOME ("তোমাকে লার্নিক্স ফ্যামিলিতে স্বাগতম!") */}
        {currentStep === 'hi' && (
          <div className="flex flex-1 flex-col lg:grid lg:grid-cols-12 lg:items-center lg:gap-12 2xl:gap-20">
            <div className="my-auto text-center lg:col-span-6 lg:flex lg:flex-col lg:items-center lg:justify-center lg:rounded-[36px] lg:border lg:border-white/80 lg:bg-white/55 lg:p-12 2xl:p-16 min-[2200px]:p-24 lg:shadow-[0_24px_70px_rgba(76,27,184,0.10)] lg:backdrop-blur-md">
              <div className="lx-ob-pop mb-7 rounded-[28px] bg-white px-6 py-5 lg:px-9 lg:py-7 min-[2200px]:px-12 min-[2200px]:py-9 text-[20px] lg:text-[26px] 2xl:text-[32px] min-[2200px]:text-[42px] font-bold shadow-[0_14px_34px_rgba(76,27,184,0.12)]">
                <small className="mb-1 block text-[17px] lg:text-[21px] 2xl:text-[25px] min-[2200px]:text-[32px] text-[#6a1fe8]">
                  {studentName},
                </small>
                তোমাকে লার্নিক্স ফ্যামিলিতে স্বাগতম!
              </div>
              <img
                src={ONBOARDING_ASSETS.R}
                alt="Welcome to Learnix"
                className="lx-ob-float mx-auto w-[200px] lg:w-[270px] 2xl:w-[330px] min-[2200px]:w-[430px] object-contain"
              />
            </div>

            <div className="lg:col-span-6 lg:space-y-6 2xl:space-y-8 lg:px-4">
              <div className="hidden lg:block space-y-3 2xl:space-y-4">
                <span className="inline-flex items-center rounded-full border border-emerald-500/25 bg-emerald-500/10 px-4 py-1.5 min-[2200px]:px-6 min-[2200px]:py-2.5 text-sm min-[2200px]:text-xl font-bold text-emerald-700">
                  প্রোফাইল প্রস্তুত হয়েছে
                </span>
                <h2 className="text-4xl xl:text-5xl 2xl:text-6xl min-[2200px]:text-7xl font-bold leading-tight text-[#1a1233]">
                  তোমার একাডেমিক জার্নি শুরু করার জন্য সব প্রস্তুত!
                </h2>
                <p className="text-lg xl:text-xl 2xl:text-2xl min-[2200px]:text-3xl font-medium text-[#5c5375] leading-relaxed">
                  এখনই তোমার ব্যাচের প্রিমিয়াম ক্লাস, লেকচার স্লাইড, প্রশ্নব্যাংক ও মডেল টেস্ট এক্সপ্লোর করো।
                </p>
              </div>

              {errorMsg && !communityOpen && (
                <div className="my-2 text-center lg:text-left text-[14px] lg:text-base font-bold text-[#e11d48]">
                  {errorMsg}
                </div>
              )}

              <button
                type="button"
                disabled={submitting}
                onClick={handleWelcomeContinue}
                className="lx-ob-cta w-full lg:max-w-[420px] min-[2200px]:max-w-[540px] rounded-[20px] lg:rounded-[24px] py-[17px] lg:py-5 min-[2200px]:py-7 text-[19px] lg:text-[22px] min-[2200px]:text-[30px] font-bold text-white transition-transform active:scale-[0.98] cursor-pointer"
              >
                {submitting ? 'প্রস্তুত হচ্ছে...' : 'চলো শুরু করি'}
              </button>
            </div>
          </div>
        )}
      </div>

      {/* ROYAL-PURPLE COMMUNITY JOIN SHEET / WIDESCREEN MODAL */}
      {communityOpen && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-60 flex items-end lg:items-center justify-center bg-[#0b0420]/80 backdrop-blur-md lg:p-8"
        >
          <div className="lx-ob-sheet max-h-[96vh] w-full max-w-[430px] lg:max-w-[960px] 2xl:max-w-[1160px] min-[2200px]:max-w-[1480px] overflow-y-auto rounded-t-[34px] lg:rounded-[38px] border-t lg:border border-white/20 text-white">
            <div className="lg:grid lg:grid-cols-12 lg:items-center lg:gap-8 lg:p-10 2xl:p-14 min-[2200px]:p-20">
              {/* Top / Left Brand Header */}
              <div className="px-5 pt-7 pb-1 text-center lg:col-span-5 lg:p-0 lg:text-left lg:space-y-5">
                <img
                  src={ONBOARDING_ASSETS.logo}
                  alt="Learnix"
                  className="mx-auto lg:mx-0 w-[210px] lg:w-[240px] 2xl:w-[280px] min-[2200px]:w-[360px] mix-blend-screen"
                />
                <div className="mt-3 lg:mt-0 space-y-2">
                  <h2 className="text-[23px] lg:text-3xl 2xl:text-4xl min-[2200px]:text-5xl font-bold leading-snug">
                    Learnix কমিউনিটিতে যোগ দাও
                  </h2>
                  <p className="text-[14px] lg:text-base 2xl:text-lg min-[2200px]:text-2xl text-[#bfb3e6]">
                    ক্লাস আপডেট, নোট আর নোটিশ সবার আগে পাও
                  </p>
                </div>

                {/* 3-Segment Gold Progress Indicator */}
                <div className="mt-4 flex gap-1.5">
                  {[0, 1, 2].map((segIdx) => (
                    <i
                      key={segIdx}
                      className="h-[5px] lg:h-2 flex-1 rounded-full transition-all duration-300"
                      style={{
                        background:
                          segIdx < joinedCount
                            ? 'linear-gradient(90deg, #f5d477, #ffeab0)'
                            : 'rgba(255, 255, 255, 0.14)',
                      }}
                    />
                  ))}
                </div>
              </div>

              {/* Bottom / Right Channels & Action */}
              <div className="grid gap-3.5 px-5 pt-4 pb-6 lg:col-span-7 lg:p-0 lg:gap-4 2xl:gap-5">
                <div className="grid gap-2.5 lg:gap-3.5">
                  {channelItems.map((ch) => {
                    const isOpened = openedChannels[ch.key];
                    const due = pendingUntil[ch.key] || 0;
                    const remSec =
                      !isOpened && due > nowTs
                        ? Math.max(1, Math.min(5, Math.ceil((due - nowTs) / 1000)))
                        : 0;
                    return (
                      <a
                        key={ch.key}
                        href={ch.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        onClick={(e) => {
                          e.preventDefault();
                          if (submitting) return;
                          haptic();
                          window.open(ch.url, '_blank', 'noopener,noreferrer');
                          if (!isOpened) {
                            const targetTs = Date.now() + 5000;
                            setNowTs(Date.now());
                            setPendingUntil((prev) => ({ ...prev, [ch.key]: targetTs }));
                          }
                        }}
                        className={`flex items-center gap-3.5 lg:gap-4 rounded-[22px] lg:rounded-[26px] border p-3.5 lg:p-4 min-[2200px]:p-6 text-left text-[17px] lg:text-[19px] 2xl:text-[22px] min-[2200px]:text-[28px] font-bold text-white transition-all active:scale-[0.98] cursor-pointer ${
                          isOpened
                            ? 'border-[#f5d477]/60 bg-white/12'
                            : 'border-white/12 bg-white/[0.06] hover:bg-white/10'
                        }`}
                      >
                        <b
                          className="grid h-[50px] w-[50px] lg:h-[58px] lg:w-[58px] min-[2200px]:h-[76px] min-[2200px]:w-[76px] shrink-0 place-items-center rounded-[17px]"
                          style={{
                            backgroundColor: ch.color,
                            boxShadow: `0 8px 22px ${ch.color}66`,
                          }}
                        >
                          <svg
                            viewBox="0 0 24 24"
                            className="h-[26px] w-[26px] lg:h-7 lg:w-7 min-[2200px]:h-9 min-[2200px]:w-9 fill-none stroke-white stroke-[1.9]"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                          >
                            {ch.svg}
                          </svg>
                        </b>

                        <span className="flex-1 leading-snug">
                          {ch.title}
                          <small className="block text-[12px] lg:text-[13.5px] min-[2200px]:text-lg font-medium text-[#bfb3e6]">
                            {ch.desc}
                          </small>
                        </span>

                        <em
                          className={`not-italic rounded-full px-3.5 py-1.5 lg:px-4 lg:py-2 text-[13px] lg:text-sm min-[2200px]:text-lg font-bold ${
                            isOpened
                              ? 'bg-[#f5d477] text-[#24095e]'
                              : remSec > 0
                                ? 'bg-[#f5d477]/20 text-[#ffe799]'
                                : 'bg-white text-[#24095e]'
                          }`}
                        >
                          {isOpened ? '✓' : remSec > 0 ? `${toBn(remSec)} সে.` : 'যোগ দাও'}
                        </em>
                      </a>
                    );
                  })}
                </div>

                {errorMsg && (
                  <div className="text-center text-[13.5px] lg:text-sm font-bold text-rose-300">
                    {errorMsg}
                  </div>
                )}

                <button
                  type="button"
                  disabled={joinedCount < 3 || submitting}
                  onClick={() => void finalizeOnboarding()}
                  className={`w-full rounded-[20px] lg:rounded-[24px] py-[17px] lg:py-5 min-[2200px]:py-7 text-[19px] lg:text-[21px] min-[2200px]:text-[28px] font-bold transition-transform active:scale-[0.98] ${
                    joinedCount < 3
                      ? 'bg-white/10 text-white/50 cursor-not-allowed'
                      : 'lx-ob-cta text-white cursor-pointer'
                  }`}
                >
                  {submitting
                    ? 'প্রস্তুত হচ্ছে...'
                    : joinedCount < 3
                      ? `${toBn(joinedCount)}/৩ সম্পন্ন`
                      : 'চালিয়ে যাও →'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
