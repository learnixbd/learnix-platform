import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import { AcademicProfile, useAuth } from '../context/AuthContext';

type StepId = 'intro' | 'stream' | 'class_level' | 'level' | 'version' | 'batch' | 'group' | 'welcome';

interface OptionItem {
  value: string;
  label: string;
  icon?: React.ReactNode;
}

/** Cute Learnix Mascot (Lix) in 3 poses matching reference onboarding flow */
const LixMascot: React.FC<{ pose: 'wave' | 'study' | 'flower'; size?: number }> = ({
  pose,
  size = 156,
}) => {
  if (pose === 'wave') {
    return (
      <svg width={size} height={size * 0.88} viewBox="0 0 180 158" fill="none" aria-hidden="true">
        <ellipse cx="90" cy="147" rx="46" ry="7" fill="#D9DCE1" />
        {/* Waving left arm */}
        <path
          d="M46 86 C26 78 14 60 18 46 C22 36 34 38 40 48 C46 58 52 68 60 72 Z"
          fill="#DC2626"
        />
        {/* Right arm */}
        <path
          d="M134 86 C152 94 158 114 148 126 C140 132 130 124 126 112 Z"
          fill="#C81E1E"
        />
        {/* Legs */}
        <rect x="52" y="122" width="28" height="24" rx="10" fill="#B91C1C" />
        <rect x="100" y="122" width="28" height="24" rx="10" fill="#B91C1C" />
        {/* Body */}
        <path
          d="M40 90 C40 48 62 32 90 32 C118 32 140 48 140 90 C140 124 120 136 90 136 C60 136 40 124 40 90 Z"
          fill="#DC2626"
        />
        {/* Ears */}
        <ellipse cx="58" cy="36" rx="7" ry="11" transform="rotate(-18 58 36)" fill="#B91C1C" />
        <ellipse cx="122" cy="36" rx="7" ry="11" transform="rotate(18 122 36)" fill="#B91C1C" />
        <ellipse cx="58" cy="36" rx="3.5" ry="6" transform="rotate(-18 58 36)" fill="#7F1D1D" />
        <ellipse cx="122" cy="36" rx="3.5" ry="6" transform="rotate(18 122 36)" fill="#7F1D1D" />
        {/* Cream belly */}
        <path
          d="M52 104 C52 72 68 60 90 60 C112 60 128 72 128 104 C128 125 112 132 90 132 C68 132 52 125 52 104 Z"
          fill="#FDF8F3"
        />
        {/* Eyes */}
        <ellipse cx="75" cy="59" rx="9" ry="12" fill="#FFFFFF" stroke="#450A0A" strokeWidth="2.2" />
        <ellipse cx="105" cy="59" rx="9" ry="12" fill="#FFFFFF" stroke="#450A0A" strokeWidth="2.2" />
        <ellipse cx="76" cy="60" rx="5.2" ry="7.2" fill="#1F1212" />
        <ellipse cx="104" cy="60" rx="5.2" ry="7.2" fill="#1F1212" />
        <circle cx="78" cy="57" r="2" fill="#FFFFFF" />
        <circle cx="106" cy="57" r="2" fill="#FFFFFF" />
        {/* Nose */}
        <rect x="85" y="61" width="10" height="4.5" rx="2.2" fill="#450A0A" />
        {/* Big happy mouth */}
        <path d="M68 74 Q90 71 112 74 Q110 98 90 98 Q70 98 68 74 Z" fill="#450A0A" />
        <path d="M74 88 Q90 83 106 88 Q102 98 90 98 Q78 98 74 88 Z" fill="#FB7185" />
        <path d="M101 74 L107 74 L104 82 Z" fill="#FFFFFF" />
      </svg>
    );
  }

  if (pose === 'flower') {
    return (
      <svg width={size} height={size * 0.96} viewBox="0 0 180 172" fill="none" aria-hidden="true">
        <ellipse cx="90" cy="158" rx="44" ry="8" fill="#D1D5DB" />
        {/* Rose stem & flower */}
        <path d="M36 62 Q40 88 46 106" stroke="#16A34A" strokeWidth="4.5" strokeLinecap="round" />
        <ellipse cx="42" cy="88" rx="7" ry="4" transform="rotate(-32 42 88)" fill="#22C55E" />
        <path d="M22 46 C22 30 48 26 52 44 C56 60 36 72 26 62 C20 56 22 50 22 46 Z" fill="#EC4899" />
        <path d="M30 42 C34 36 44 38 44 46 C44 52 34 54 32 48" stroke="#9D174D" strokeWidth="2.5" strokeLinecap="round" />
        {/* Left arm holding rose */}
        <path d="M52 84 C32 82 22 96 30 112 C38 122 52 114 58 102 Z" fill="#DC2626" />
        {/* Legs */}
        <ellipse cx="64" cy="144" rx="14" ry="10" fill="#B91C1C" />
        <ellipse cx="116" cy="144" rx="14" ry="10" fill="#B91C1C" />
        {/* Body */}
        <ellipse cx="92" cy="98" rx="52" ry="50" fill="#DC2626" />
        {/* Ears */}
        <ellipse cx="62" cy="54" rx="7" ry="10" transform="rotate(-16 62 54)" fill="#B91C1C" />
        <ellipse cx="122" cy="54" rx="7" ry="10" transform="rotate(16 122 54)" fill="#B91C1C" />
        {/* Cream belly */}
        <ellipse cx="90" cy="110" rx="37" ry="34" fill="#FDF8F3" />
        {/* Right arm hugging belly */}
        <path d="M138 96 C146 112 134 132 114 130 C102 128 100 114 110 108 Z" fill="#C81E1E" />
        {/* Eyes */}
        <ellipse cx="78" cy="77" rx="8.5" ry="11" fill="#FFFFFF" stroke="#450A0A" strokeWidth="2.2" />
        <ellipse cx="106" cy="77" rx="8.5" ry="11" fill="#FFFFFF" stroke="#450A0A" strokeWidth="2.2" />
        <ellipse cx="79" cy="77" rx="4.8" ry="6.4" fill="#1F1212" />
        <ellipse cx="105" cy="77" rx="4.8" ry="6.4" fill="#1F1212" />
        <circle cx="81" cy="74" r="2" fill="#FFFFFF" />
        <circle cx="107" cy="74" r="2" fill="#FFFFFF" />
        {/* Nose & smiling mouth */}
        <rect x="87" y="80" width="9" height="4" rx="2" fill="#450A0A" />
        <path d="M77 92 Q92 90 105 92 Q103 108 91 108 Q79 108 77 92 Z" fill="#450A0A" />
        <path d="M81 101 Q91 98 101 101 Q98 108 91 108 Q84 108 81 101 Z" fill="#FB7185" />
      </svg>
    );
  }

  // 'study' pose (small mascot reading a book beside the prompt bubble)
  return (
    <svg width={size} height={size} viewBox="0 0 110 110" fill="none" aria-hidden="true">
      <ellipse cx="55" cy="98" rx="30" ry="7" fill="#D1D5DB" />
      <ellipse cx="55" cy="58" rx="36" ry="37" fill="#DC2626" />
      <ellipse cx="32" cy="26" rx="5.5" ry="8.5" transform="rotate(-18 32 26)" fill="#B91C1C" />
      <ellipse cx="78" cy="26" rx="5.5" ry="8.5" transform="rotate(18 78 26)" fill="#B91C1C" />
      <ellipse cx="55" cy="68" rx="26" ry="24" fill="#FDF8F3" />
      {/* Eyes */}
      <ellipse cx="44" cy="43" rx="6.5" ry="8.5" fill="#FFFFFF" stroke="#450A0A" strokeWidth="1.8" />
      <ellipse cx="66" cy="43" rx="6.5" ry="8.5" fill="#FFFFFF" stroke="#450A0A" strokeWidth="1.8" />
      <ellipse cx="45" cy="44" rx="3.5" ry="4.8" fill="#1F1212" />
      <ellipse cx="65" cy="44" rx="3.5" ry="4.8" fill="#1F1212" />
      <circle cx="46" cy="42" r="1.4" fill="#FFFFFF" />
      <circle cx="66" cy="42" r="1.4" fill="#FFFFFF" />
      {/* Thinking mouth */}
      <path d="M44 55 Q55 52 67 55" stroke="#450A0A" strokeWidth="2.4" strokeLinecap="round" />
      <path d="M62 55 L66 55 L64 60 Z" fill="#FFFFFF" stroke="#450A0A" strokeWidth="1" />
      {/* Open book */}
      <path d="M27 72 L55 78 L83 72 L79 88 L55 93 L31 88 Z" fill="#0F766E" />
      <path d="M31 70 L55 76 L79 70 L76 84 L55 89 L34 84 Z" fill="#FFFFFF" stroke="#CBD5E1" strokeWidth="1.2" />
      <line x1="55" y1="76" x2="55" y2="89" stroke="#94A3B8" strokeWidth="1.4" />
    </svg>
  );
};

/** 3D Stylized Icons for Option Cards */
const NotebookIcon = () => (
  <svg width="68" height="60" viewBox="0 0 76 66" fill="none" aria-hidden="true">
    <rect x="6" y="8" width="38" height="48" rx="6" transform="rotate(-12 6 8)" fill="#84CC16" />
    <rect x="10" y="10" width="32" height="44" rx="4" transform="rotate(-12 10 10)" fill="#FEFCE8" />
    <rect x="26" y="16" width="40" height="46" rx="7" fill="#1D4ED8" />
    <rect x="30" y="16" width="36" height="44" rx="6" fill="#2563EB" />
    <text x="48" y="47" textAnchor="middle" fill="#FFFFFF" fontSize="24" fontWeight="800" fontFamily="sans-serif">
      A
    </text>
  </svg>
);

const BackpackIcon = () => (
  <svg width="66" height="62" viewBox="0 0 72 68" fill="none" aria-hidden="true">
    <path d="M24 14 C24 6 48 6 48 14" stroke="#334155" strokeWidth="5" strokeLinecap="round" />
    <rect x="14" y="14" width="44" height="48" rx="14" fill="#3B82F6" />
    <rect x="14" y="14" width="12" height="48" rx="6" fill="#1E3A8A" opacity="0.25" />
    <rect x="52" y="18" width="8" height="42" rx="4" fill="#475569" />
    <rect x="16" y="38" width="32" height="22" rx="7" fill="#F59E0B" />
    <rect x="16" y="38" width="32" height="7" rx="3" fill="#FBBF24" />
  </svg>
);

const GradCapIcon = () => (
  <svg width="72" height="60" viewBox="0 0 80 64" fill="none" aria-hidden="true">
    <path d="M18 32 L18 52 C18 56 58 56 58 52 L58 32 Z" fill="#334155" />
    <polygon points="40,10 76,26 40,42 4,26" fill="#475569" />
    <path d="M40 26 L18 36 L14 54" stroke="#F59E0B" strokeWidth="4.5" strokeLinecap="round" strokeLinejoin="round" />
    <circle cx="40" cy="26" r="4.5" fill="#FBBF24" />
    <circle cx="14" cy="55" r="4.5" fill="#FBBF24" />
  </svg>
);

const GreenBookIcon = () => (
  <svg width="64" height="62" viewBox="0 0 70 68" fill="none" aria-hidden="true">
    <rect x="12" y="8" width="44" height="52" rx="5" transform="rotate(-14 12 8)" fill="#65A30D" />
    <rect x="16" y="10" width="38" height="46" rx="4" transform="rotate(-14 16 10)" fill="#84CC16" />
    <path
      d="M28 24 C28 19 36 16 40 20 C44 24 44 38 44 38 L28 42 Z"
      fill="#BEF264"
      stroke="#ECFCCB"
      strokeWidth="2"
    />
    <rect x="20" y="54" width="38" height="7" rx="3" transform="rotate(-14 20 54)" fill="#F8FAFC" />
  </svg>
);

const Number3DIcon: React.FC<{ digit: string; front: string; side: string }> = ({
  digit,
  front,
  side,
}) => (
  <svg width="62" height="64" viewBox="0 0 66 68" fill="none" aria-hidden="true">
    <text
      x="14"
      y="56"
      fill={side}
      fontSize="58"
      fontWeight="900"
      fontFamily="system-ui, -apple-system, sans-serif"
    >
      {digit}
    </text>
    <text
      x="10"
      y="53"
      fill={front}
      fontSize="58"
      fontWeight="900"
      fontFamily="system-ui, -apple-system, sans-serif"
    >
      {digit}
    </text>
  </svg>
);

const GroupMascotIcon: React.FC<{ type: 'science' | 'humanities' | 'commerce' }> = ({ type }) => (
  <svg width="68" height="60" viewBox="0 0 76 64" fill="none" aria-hidden="true">
    {/* Mini mascot body */}
    <ellipse cx="34" cy="40" rx="22" ry="20" fill="#DC2626" />
    <ellipse cx="34" cy="46" rx="15" ry="13" fill="#FDF8F3" />
    <circle cx="28" cy="31" r="4" fill="#FFFFFF" />
    <circle cx="40" cy="31" r="4" fill="#FFFFFF" />
    <circle cx="28" cy="31" r="2" fill="#1F1212" />
    <circle cx="40" cy="31" r="2" fill="#1F1212" />
    {type === 'science' && (
      <>
        <rect x="22" y="27" width="11" height="7" rx="3" stroke="#0EA5E9" strokeWidth="2" fill="#E0F2FE" fillOpacity="0.6" />
        <rect x="35" y="27" width="11" height="7" rx="3" stroke="#0EA5E9" strokeWidth="2" fill="#E0F2FE" fillOpacity="0.6" />
        <path d="M56 16 L64 36 C65 39 63 42 60 42 L52 42 C49 42 47 39 48 36 Z" fill="#34D399" stroke="#059669" strokeWidth="2" />
        <circle cx="56" cy="12" r="2.5" fill="#6EE7B7" />
      </>
    )}
    {type === 'humanities' && (
      <>
        <polygon points="34,8 54,16 34,24 14,16" fill="#1E293B" />
        <circle cx="57" cy="36" r="12" fill="#38BDF8" stroke="#0284C7" strokeWidth="2" />
        <path d="M51 30 Q57 34 54 42 Q61 40 64 33" fill="#4ADE80" />
      </>
    )}
    {type === 'commerce' && (
      <>
        <rect x="22" y="28" width="11" height="6" rx="2" stroke="#1E293B" strokeWidth="2" />
        <rect x="35" y="28" width="11" height="6" rx="2" stroke="#1E293B" strokeWidth="2" />
        <polygon points="34,42 38,54 34,58 30,54" fill="#2563EB" />
        <rect x="50" y="32" width="22" height="15" rx="2.5" fill="#1E293B" />
        <rect x="47" y="47" width="28" height="3" rx="1.5" fill="#475569" />
      </>
    )}
  </svg>
);

export const OnboardingPage: React.FC = () => {
  const { user, completeOnboarding } = useAuth();
  const navigate = useNavigate();

  const [history, setHistory] = useState<StepId[]>(['intro']);
  const [profile, setProfile] = useState<AcademicProfile>({ stream: '' });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const step = history[history.length - 1];

  const pushStep = (next: StepId) => {
    setHistory((prev) => [...prev, next]);
  };

  const goBack = () => {
    if (history.length > 1) {
      setHistory((prev) => prev.slice(0, -1));
    }
  };

  const handleSelectStream = (stream: string) => {
    setProfile({ stream });
    if (stream === 'class_5_8') {
      pushStep('class_level');
    } else {
      pushStep('level');
    }
  };

  const handleSelectClassLevel = (level: string) => {
    setProfile((prev) => ({ ...prev, level }));
    pushStep('version');
  };

  const handleSelectLevel = (level: string) => {
    setProfile((prev) => ({ ...prev, level }));
    if (level === 'dakhil' || level === 'alim') {
      pushStep('batch');
    } else {
      pushStep('version');
    }
  };

  const handleSelectVersion = (version: string) => {
    setProfile((prev) => ({ ...prev, version }));
    if (profile.stream === 'class_5_8') {
      pushStep('welcome');
    } else {
      pushStep('batch');
    }
  };

  const handleSelectBatch = (batch: string) => {
    setProfile((prev) => ({ ...prev, batch }));
    pushStep('group');
  };

  const handleSelectGroup = (group: string) => {
    setProfile((prev) => ({ ...prev, group }));
    pushStep('welcome');
  };

  const handleFinish = async () => {
    setSaving(true);
    setError('');
    try {
      await completeOnboarding({
        stream: profile.stream || 'ssc_dakhil',
        ...(profile.level ? { level: profile.level } : {}),
        ...(profile.version ? { version: profile.version } : {}),
        ...(profile.batch ? { batch: profile.batch } : {}),
        ...(profile.group ? { group: profile.group } : {}),
      });
      let postTarget = '/';
      try {
        const saved = sessionStorage.getItem('learnix_post_onboarding_redirect') || '';
        if (saved.startsWith('/') && !saved.startsWith('//') && !saved.startsWith('/auth')) {
          postTarget = saved;
        }
        sessionStorage.removeItem('learnix_post_onboarding_redirect');
      } catch {
        // ignore storage errors
      }
      navigate(postTarget, { replace: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'সেভ করতে সমস্যা হয়েছে, আবার চেষ্টা করুন।');
      setSaving(false);
    }
  };

  // Compute current question & options for question steps
  let questionText = '';
  let options: OptionItem[] = [];
  let onOptionClick: (val: string) => void = () => {};
  let centerTextOnly = false;

  if (step === 'stream') {
    questionText = 'তুমি কোন স্ট্রিমে পড়াশোনা করো ?';
    options = [
      { value: 'class_5_8', label: 'ক্লাস ৫-৮', icon: <NotebookIcon /> },
      { value: 'ssc_dakhil', label: 'এসএসসি / দাখিল', icon: <BackpackIcon /> },
      { value: 'hsc_alim_admission', label: 'এইচএসসি / আলিম / অ্যাডমিশন', icon: <GradCapIcon /> },
    ];
    onOptionClick = handleSelectStream;
  } else if (step === 'class_level') {
    questionText = 'তুমি কোন ক্লাসে পড়ো ?';
    options = [
      { value: 'class_5', label: 'ক্লাস ৫', icon: <Number3DIcon digit="5" front="#F97316" side="#EA580C" /> },
      { value: 'class_6', label: 'ক্লাস ৬', icon: <Number3DIcon digit="6" front="#14B8A6" side="#0D9488" /> },
      { value: 'class_7', label: 'ক্লাস ৭', icon: <Number3DIcon digit="7" front="#84CC16" side="#65A30D" /> },
      { value: 'class_8', label: 'ক্লাস ৮', icon: <Number3DIcon digit="8" front="#A855F7" side="#7E22CE" /> },
    ];
    onOptionClick = handleSelectClassLevel;
  } else if (step === 'level') {
    questionText = 'তোমার লেভেল ?';
    if (profile.stream === 'ssc_dakhil') {
      options = [
        { value: 'ssc', label: 'এসএসসি', icon: <BackpackIcon /> },
        { value: 'dakhil', label: 'দাখিল', icon: <GreenBookIcon /> },
      ];
    } else {
      options = [
        { value: 'hsc_admission', label: 'এইচএসসি / অ্যাডমিশন', icon: <GradCapIcon /> },
        { value: 'alim', label: 'আলিম', icon: <GreenBookIcon /> },
      ];
    }
    onOptionClick = handleSelectLevel;
  } else if (step === 'version') {
    questionText = 'তুমি কোন ভার্সনে পড়ো ?';
    centerTextOnly = true;
    options = [
      { value: 'bangla', label: 'বাংলা ভার্সন' },
      { value: 'english', label: 'ইংলিশ ভার্সন' },
    ];
    onOptionClick = handleSelectVersion;
  } else if (step === 'batch') {
    questionText = 'তোমার ব্যাচ?';
    centerTextOnly = true;
    if (profile.level === 'ssc') {
      options = [
        { value: 'ssc_2026', label: 'এসএসসি ২০২৬' },
        { value: 'ssc_2027', label: 'এসএসসি ২০২৭' },
        { value: 'ssc_2028', label: 'এসএসসি ২০২৮' },
      ];
    } else if (profile.level === 'dakhil') {
      options = [
        { value: 'dakhil_2026', label: 'দাখিল ২০২৬' },
        { value: 'dakhil_2027', label: 'দাখিল ২০২৭' },
        { value: 'dakhil_2028', label: 'দাখিল ২০২৮' },
      ];
    } else if (profile.level === 'alim') {
      options = [
        { value: 'alim_2026', label: 'আলিম ২০২৬' },
        { value: 'alim_2027', label: 'আলিম ২০২৭' },
        { value: 'alim_2028', label: 'আলিম ২০২৮' },
      ];
    } else {
      options = [
        { value: 'readmission_2025', label: 'রি-অ্যাডমিশন ২০২৫' },
        { value: 'admission_2026', label: 'অ্যাডমিশন ২০২৬' },
        { value: 'hsc_2027', label: 'এইচএসসি ২০২৭' },
        { value: 'hsc_2028', label: 'এইচএসসি ২০২৮' },
      ];
    }
    onOptionClick = handleSelectBatch;
  } else if (step === 'group') {
    questionText = 'তুমি কোন বিভাগে পড়ো ?';
    options = [
      { value: 'science', label: 'বিজ্ঞান', icon: <GroupMascotIcon type="science" /> },
      { value: 'humanities', label: 'মানবিক', icon: <GroupMascotIcon type="humanities" /> },
      { value: 'commerce', label: 'বাণিজ্য', icon: <GroupMascotIcon type="commerce" /> },
    ];
    onOptionClick = handleSelectGroup;
  }

  const displayName = user?.fullName?.trim() || 'শিক্ষার্থী';

  return (
    <div className="min-h-screen bg-[#F5F6F7] text-[#111827] flex flex-col items-center">
      <div className="w-full max-w-[460px] min-h-screen flex flex-col justify-between px-5 pt-4 pb-7">
        {/* Top Back Arrow */}
        <div className="h-11 flex items-center">
          {history.length > 1 && (
            <button
              type="button"
              onClick={goBack}
              aria-label="Back"
              className="p-2 -ml-2 rounded-full text-[#111827] hover:bg-black/5 active:scale-95 transition"
            >
              <ArrowLeft className="w-6 h-6 stroke-[2]" />
            </button>
          )}
        </div>

        {/* INTRO STEP */}
        {step === 'intro' && (
          <>
            <div className="flex-1 flex flex-col items-center justify-center -mt-8">
              <div className="relative bg-[#F5F6F7] border border-[#E2E5EA] rounded-2xl px-6 py-3.5 shadow-[0_2px_10px_rgba(0,0,0,0.03)] mb-5">
                <p className="text-[17px] font-semibold text-[#111827] tracking-tight">
                  Hi, I am Lix
                </p>
                <div className="absolute -bottom-2 left-1/2 -translate-x-1/2 w-3.5 h-3.5 bg-[#F5F6F7] border-r border-b border-[#E2E5EA] rotate-45" />
              </div>
              <LixMascot pose="wave" size={184} />
            </div>

            <button
              type="button"
              onClick={() => pushStep('stream')}
              className="w-full h-[54px] rounded-2xl bg-[#067A46] hover:bg-[#05693C] text-white text-[17px] font-bold tracking-wide border-b-[4px] border-[#045430] active:translate-y-[2px] active:border-b-[2px] transition-all cursor-pointer"
            >
              চলো শুরু করি
            </button>
          </>
        )}

        {/* WELCOME FINAL STEP */}
        {step === 'welcome' && (
          <>
            <div className="flex-1 flex flex-col items-center justify-center -mt-8">
              <div className="relative bg-[#F5F6F7] border border-[#E2E5EA] rounded-2xl px-6 py-4 shadow-[0_2px_10px_rgba(0,0,0,0.03)] mb-5 max-w-[320px] text-left">
                <p className="text-[16px] font-semibold text-[#111827] leading-snug">
                  {displayName},
                </p>
                <p className="text-[17px] font-bold text-[#111827] leading-snug mt-0.5">
                  তোমাকে লার্ণিক্স ফ্যামিলিতে স্বাগতম!
                </p>
                <div className="absolute -bottom-2 left-1/2 -translate-x-1/2 w-3.5 h-3.5 bg-[#F5F6F7] border-r border-b border-[#E2E5EA] rotate-45" />
              </div>
              <LixMascot pose="flower" size={186} />
              {error && (
                <p className="mt-4 text-sm font-medium text-red-600 text-center">{error}</p>
              )}
            </div>

            <button
              type="button"
              disabled={saving}
              onClick={handleFinish}
              className="w-full h-[54px] rounded-2xl bg-[#067A46] hover:bg-[#05693C] disabled:opacity-60 text-white text-[17px] font-bold tracking-wide border-b-[4px] border-[#045430] active:translate-y-[2px] active:border-b-[2px] transition-all cursor-pointer"
            >
              {saving ? 'প্রস্তুত হচ্ছে...' : 'চলো শুরু করি'}
            </button>
          </>
        )}

        {/* QUESTION STEPS (stream, class_level, level, version, batch, group) */}
        {step !== 'intro' && step !== 'welcome' && (
          <>
            <div className="flex items-center gap-3 mt-4 mb-auto">
              <div className="shrink-0">
                <LixMascot pose="study" size={92} />
              </div>
              <div className="relative bg-[#F5F6F7] border border-[#E2E5EA] rounded-2xl px-4 py-3 shadow-[0_2px_8px_rgba(0,0,0,0.03)]">
                <div className="absolute top-1/2 -left-2 -translate-y-1/2 w-3.5 h-3.5 bg-[#F5F6F7] border-l border-b border-[#E2E5EA] rotate-45" />
                <p className="relative text-[16px] sm:text-[17px] font-bold text-[#111827] leading-snug">
                  {questionText}
                </p>
              </div>
            </div>

            <div className="flex flex-col gap-3.5 mt-8">
              {options.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => onOptionClick(opt.value)}
                  className={`relative w-full min-h-[64px] rounded-2xl bg-white border-2 border-[#D4D8DD] border-b-[4px] hover:border-[#067A46]/60 active:translate-y-[2px] active:border-b-[2px] transition-all cursor-pointer flex items-center px-5 ${
                    centerTextOnly ? 'justify-center' : 'justify-between'
                  }`}
                >
                  {!centerTextOnly && opt.icon && (
                    <div className="shrink-0 -my-3 -ml-1 flex items-center justify-center">
                      {opt.icon}
                    </div>
                  )}
                  <span
                    className={`text-[17px] font-bold text-[#111827] ${
                      centerTextOnly ? 'text-center' : 'text-right'
                    }`}
                  >
                    {opt.label}
                  </span>
                </button>
              ))}
            </div>
          </>
        )}
      </div>
    </div>
  );
};
