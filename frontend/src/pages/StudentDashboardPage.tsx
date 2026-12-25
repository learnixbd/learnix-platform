import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowLeft,
  LayoutGrid,
  UserPlus,
  ChevronRight,
  UserCircle2,
  Repeat2,
  Pencil,
  Bookmark,
  Crown,
  CreditCard,
  MessageCircle,
  Bell,
  Flag,
  Gift,
  Headphones,
  Info,
  Link2,
  Lock,
  Settings,
  UserCheck,
  Trash2,
  LogOut,
  Check,
  X,
  CheckCircle2,
  BookOpen,
} from 'lucide-react';
import { apiFetch } from '../lib/api';
import { useLearnixTheme } from '../lib/theme';
import { useLearnixLanguage } from '../lib/language';
import { useAuth } from '../context/AuthContext';
import {
  AvatarConfig,
  isCustomAvatar,
  LearnixAvatar,
  parseAvatarConfig,
  serializeAvatarConfig,
} from '../components/LearnixAvatar';
import { AvatarEditorModal } from '../components/AvatarEditorModal';

interface DashboardData {
  stats: {
    enrolledCourses: number;
    completedLessons: number;
    downloadedLessons: number;
    examsTaken: number;
    averageExamScore: number;
    averageCourseProgress: number;
    certificatesEarned: number;
  };
  enrolledCourses: Array<{
    enrollmentId: string;
    courseId: string;
    slug: string;
    title: string;
    thumbnailUrl: string;
    instructorName: string;
    categoryName: string;
    progressPercent: number;
    completedLessons: number;
    totalLessons: number;
  }>;
  examHistory: Array<{
    id: string;
    examId: string;
    examTitle: string;
    examType: string;
    score: number;
    maxScore: number;
    accuracyPercent: number;
    passed: boolean;
    submittedAt: string;
  }>;
  notifications: Array<{
    id: string;
    title: string;
    message: string;
    type: string;
    isRead: boolean;
    createdAt: string;
  }>;
}

interface ProfileMeta {
  phone?: string;
  batch?: string;
  avatarColor?: string;
}

const AVATAR_PALETTE = [
  '#788B95',
  '#4F46E5',
  '#0EA5E9',
  '#10B981',
  '#F97316',
  '#EC4899',
  '#8B5CF6',
  '#334155',
];

const BATCH_OPTIONS = [
  'এসএসসি ২০২৭',
  'এসএসসি ২০২৬',
  'এইচএসসি ২০২৬',
  'এইচএসসি ২০২৭',
  'অ্যাডমিশন',
];

function parseProfileMeta(bio: string | null | undefined): ProfileMeta {
  if (!bio) return {};
  try {
    const parsed = JSON.parse(bio);
    if (parsed && typeof parsed === 'object') {
      return {
        phone: typeof parsed.phone === 'string' ? parsed.phone : '',
        batch: typeof parsed.batch === 'string' ? parsed.batch : '',
        avatarColor: typeof parsed.avatarColor === 'string' ? parsed.avatarColor : '',
      };
    }
  } catch {
    // Plain text bio fallback
  }
  return {};
}

type ModalType =
  | null
  | 'personal'
  | 'avatar'
  | 'history'
  | 'subscription'
  | 'activity'
  | 'whatsapp'
  | 'reported'
  | 'gift'
  | 'support'
  | 'about'
  | 'terms'
  | 'privacy'
  | 'settings'
  | 'accountInfo'
  | 'deleteAccount'
  | 'widget';

export const StudentDashboardPage: React.FC = () => {
  const { user, logout, refreshUser } = useAuth();
  const navigate = useNavigate();

  const [lang, setLang] = useLearnixLanguage();
  const [data, setData] = useState<DashboardData | null>(null);
  const [activeModal, setActiveModal] = useState<ModalType>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [theme] = useLearnixTheme();

  const meta = useMemo(() => parseProfileMeta(user?.bio), [user?.bio]);
  const [fullNameInput, setFullNameInput] = useState('');
  const [phoneInput, setPhoneInput] = useState('');
  const [batchInput, setBatchInput] = useState('এসএসসি ২০২৭');
  const [avatarColorInput, setAvatarColorInput] = useState('#788B95');
  const [giftCode, setGiftCode] = useState('');
  const [saving, setSaving] = useState(false);

  const showToast = (msg: string) => {
    setToast(msg);
    window.setTimeout(() => setToast(null), 2600);
  };

  useEffect(() => {
    if (!user) return;
    setFullNameInput(user.fullName || '');
    setPhoneInput(meta.phone || '');
    setBatchInput(meta.batch || 'এসএসসি ২০২৭');
    setAvatarColorInput(meta.avatarColor || '#788B95');

    apiFetch<DashboardData>('/student/dashboard')
      .then((dash) => setData(dash))
      .catch(() => {});
  }, [user, meta.phone, meta.batch, meta.avatarColor]);

  const handleSaveProfile = async (
    nextFullName: string,
    nextPhone: string,
    nextBatch: string,
    nextAvatarColor: string
  ) => {
    setSaving(true);
    try {
      const payloadMeta: ProfileMeta = {
        phone: nextPhone.trim(),
        batch: nextBatch.trim() || 'এসএসসি ২০২৭',
        avatarColor: nextAvatarColor || '#788B95',
      };
      await apiFetch('/auth/me', {
        method: 'PATCH',
        body: JSON.stringify({
          fullName: nextFullName.trim() || user?.fullName || 'Learnix Student',
          bio: JSON.stringify(payloadMeta),
        }),
      });
      await refreshUser();
      setActiveModal(null);
      showToast('প্রোফাইল সফলভাবে আপডেট হয়েছে।');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'আপডেট করা যায়নি');
    } finally {
      setSaving(false);
    }
  };

  const handleLogout = async () => {
    await logout();
    navigate('/auth');
  };

  const handleDeleteAccount = async () => {
    setSaving(true);
    try {
      await apiFetch('/auth/me', { method: 'DELETE' });
      await logout();
      navigate('/auth');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'অ্যাকাউন্ট ডিলিট করা যায়নি');
    } finally {
      setSaving(false);
    }
  };

  const handleSaveAvatar = async (config: AvatarConfig) => {
    setSaving(true);
    try {
      await apiFetch('/auth/me', {
        method: 'PATCH',
        body: JSON.stringify({
          avatarUrl: serializeAvatarConfig(config),
        }),
      });
      await refreshUser();
      setActiveModal(null);
      showToast('অ্যাভাটার আপডেট হয়েছে');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'অ্যাভাটার সেভ করা যায়নি');
    } finally {
      setSaving(false);
    }
  };

  const handleBack = () => {
    if (window.history.length > 1) navigate(-1);
    else navigate('/');
  };

  const isDark = theme === 'dark';

  // Guest / Logged-out state (supports Light & Dark mode)
  if (!user) {
    return (
      <div className={`min-h-screen flex flex-col transition-colors ${isDark ? 'bg-[#0B1120] text-[#F8FAFC]' : 'bg-white text-[#0F172A]'}`}>
        <header className={`sticky top-0 z-20 flex h-14 items-center justify-between px-4 max-w-2xl mx-auto w-full transition-colors ${isDark ? 'bg-[#0B1120]' : 'bg-white'}`}>
          <button
            type="button"
            onClick={handleBack}
            aria-label="Back"
            className={`flex h-10 w-10 items-center justify-center rounded-full transition-colors ${isDark ? 'text-slate-100 hover:bg-slate-800' : 'text-[#111827] hover:bg-slate-100'}`}
          >
            <ArrowLeft className="h-5 w-5" strokeWidth={2} />
          </button>
        </header>

        <div className="flex-1 flex flex-col items-center justify-center px-6 text-center max-w-md mx-auto">
          <div className="h-24 w-24 rounded-full bg-[#788B95] flex items-center justify-center text-white mb-5 shadow-sm">
            <UserCircle2 className="h-12 w-12" strokeWidth={1.7} />
          </div>
          <h1 className={`text-[22px] font-bold ${isDark ? 'text-white' : 'text-[#111827]'}`}>তোমার প্রোফাইলে লগইন করো</h1>
          <p className={`mt-2 text-sm ${isDark ? 'text-slate-400' : 'text-[#64748B]'}`}>
            কোর্স, পরীক্ষা, প্রশ্নব্যাংক এবং প্রোগ্রেস ট্র্যাক করতে অ্যাকাউন্টে সাইন ইন করো।
          </p>
          <button
            type="button"
            onClick={() => navigate('/auth')}
            className="mt-6 w-full rounded-2xl bg-[#4F46E5] py-3.5 text-sm font-bold text-white shadow-sm hover:bg-[#4338CA] transition-colors"
          >
            সাইন ইন / রেজিস্টার
          </button>
        </div>
      </div>
    );
  }

  const displayName = user.fullName || 'Learnix Student';
  const initial = displayName.trim().charAt(0).toUpperCase() || 'L';
  const avatarBg = meta.avatarColor || '#788B95';
  const batchLabel = meta.batch || 'এসএসসি ২০২৭';
  const hasPhone = Boolean(meta.phone && meta.phone.trim().length >= 6);

  const menuRows: Array<{
    key: string;
    label: string;
    bg: string;
    icon: React.ReactNode;
    badge?: string;
    onClick: () => void;
  }> = [
    {
      key: 'personal',
      label: 'ব্যক্তিগত তথ্য',
      bg: '#22C55E',
      icon: <UserCircle2 className="h-5 w-5 text-white" strokeWidth={2.2} />,
      badge: hasPhone ? meta.phone : '+Add Phone number',
      onClick: () => setActiveModal('personal'),
    },
    {
      key: 'switch',
      label: 'অ্যাকাউন্ট পরিবর্তন',
      bg: '#0EA5E9',
      icon: <Repeat2 className="h-5 w-5 text-white" strokeWidth={2.2} />,
      badge: hasPhone ? undefined : '+Add Phone number',
      onClick: () => setActiveModal('personal'),
    },
    {
      key: 'avatar',
      label: 'অ্যাভাটার এডিট',
      bg: '#EC4899',
      icon: <Pencil className="h-4 w-4 text-white" strokeWidth={2.3} />,
      onClick: () => setActiveModal('avatar'),
    },
    {
      key: 'history',
      label: 'হিস্ট্রি',
      bg: '#22C55E',
      icon: <Bookmark className="h-4 w-4 text-white" strokeWidth={2.3} />,
      onClick: () => setActiveModal('history'),
    },
    {
      key: 'upgrade',
      label: 'আপগ্রেড',
      bg: '#F97316',
      icon: <Crown className="h-4 w-4 text-white" strokeWidth={2.3} />,
      onClick: () => navigate('/courses'),
    },
    {
      key: 'subscription',
      label: 'সাবস্ক্রিপশন',
      bg: '#2563EB',
      icon: <CreditCard className="h-4 w-4 text-white" strokeWidth={2.2} />,
      onClick: () => setActiveModal('subscription'),
    },
    {
      key: 'activity',
      label: 'অ্যাক্টিভিটি',
      bg: '#F97316',
      icon: <MessageCircle className="h-4 w-4 text-white" strokeWidth={2.2} />,
      onClick: () => setActiveModal('activity'),
    },
    {
      key: 'notifications',
      label: 'নোটিফিকেশনস',
      bg: '#EF4444',
      icon: <Bell className="h-4 w-4 text-white" strokeWidth={2.2} />,
      onClick: () => navigate('/notifications'),
    },
    {
      key: 'whatsapp',
      label: 'হোয়াটসঅ্যাপ মেসেজ',
      bg: '#22C55E',
      icon: <MessageCircle className="h-4 w-4 text-white" strokeWidth={2.2} />,
      onClick: () => setActiveModal('whatsapp'),
    },
    {
      key: 'reported',
      label: 'রিপোর্টেড প্রশ্ন',
      bg: '#EF4444',
      icon: <Flag className="h-4 w-4 text-white" strokeWidth={2.2} />,
      onClick: () => setActiveModal('reported'),
    },
    {
      key: 'gift',
      label: 'গিফট',
      bg: '#F97316',
      icon: <Gift className="h-4 w-4 text-white" strokeWidth={2.2} />,
      onClick: () => setActiveModal('gift'),
    },
    {
      key: 'support',
      label: 'সাপোর্ট',
      bg: '#22C55E',
      icon: <Headphones className="h-4 w-4 text-white" strokeWidth={2.2} />,
      onClick: () => setActiveModal('support'),
    },
    {
      key: 'about',
      label: 'আমাদের সম্পর্কে',
      bg: '#A855F7',
      icon: <Info className="h-4 w-4 text-white" strokeWidth={2.2} />,
      onClick: () => setActiveModal('about'),
    },
    {
      key: 'terms',
      label: 'নীতিমালা',
      bg: '#EC4899',
      icon: <Link2 className="h-4 w-4 text-white" strokeWidth={2.2} />,
      onClick: () => setActiveModal('terms'),
    },
    {
      key: 'privacy',
      label: 'গোপনীয়তা নীতি',
      bg: '#06B6D4',
      icon: <Lock className="h-4 w-4 text-white" strokeWidth={2.2} />,
      onClick: () => setActiveModal('privacy'),
    },
    {
      key: 'settings',
      label: 'অ্যাপ সেটিংস',
      bg: '#14B8A6',
      icon: <Settings className="h-4 w-4 text-white" strokeWidth={2.2} />,
      onClick: () => setActiveModal('settings'),
    },
    {
      key: 'accountInfo',
      label: 'অ্যাকাউন্ট ইনফো',
      bg: '#3B82F6',
      icon: <UserCheck className="h-4 w-4 text-white" strokeWidth={2.2} />,
      onClick: () => setActiveModal('accountInfo'),
    },
    {
      key: 'deleteAccount',
      label: 'অ্যাকাউন্ট ডিলিট',
      bg: '#EF4444',
      icon: <Trash2 className="h-4 w-4 text-white" strokeWidth={2.2} />,
      onClick: () => setActiveModal('deleteAccount'),
    },
    {
      key: 'logout',
      label: 'লগ আউট',
      bg: '#64748B',
      icon: <LogOut className="h-4 w-4 text-white" strokeWidth={2.2} />,
      onClick: handleLogout,
    },
  ];

  return (
    <div className={`min-h-screen transition-colors ${isDark ? 'bg-[#0B1120] text-[#F8FAFC]' : 'bg-white text-[#111827]'}`}>
      {/* Toast feedback */}
      {toast && (
        <div className={`fixed top-4 left-1/2 -translate-x-1/2 z-50 rounded-full px-4 py-2 text-xs font-semibold shadow-lg ${isDark ? 'bg-slate-800 text-white border border-slate-700' : 'bg-[#111827] text-white'}`}>
          {toast}
        </div>
      )}

      {/* Top Bar */}
      <header className={`sticky top-0 z-20 flex h-14 items-center justify-between px-4 max-w-2xl mx-auto transition-colors ${isDark ? 'bg-[#0B1120]' : 'bg-white'}`}>
        <button
          type="button"
          onClick={handleBack}
          aria-label="Back"
          className={`flex h-10 w-10 items-center justify-center rounded-full transition-colors ${isDark ? 'text-slate-100 hover:bg-slate-800' : 'text-[#111827] hover:bg-slate-100'}`}
        >
          <ArrowLeft className="h-5 w-5" strokeWidth={2} />
        </button>
      </header>

      <div className="max-w-2xl mx-auto">
        {/* Centered Avatar + Name + Batch Pill */}
        <section className="flex flex-col items-center px-5 pt-2 pb-6">
          <button
            type="button"
            onClick={() => setActiveModal('avatar')}
            className="flex h-[92px] w-[92px] items-center justify-center rounded-full overflow-hidden text-[38px] font-medium text-white shadow-sm transition-transform active:scale-95"
            style={{ backgroundColor: avatarBg }}
            aria-label="Edit avatar"
          >
            {isCustomAvatar(user.avatarUrl) ? (
              <LearnixAvatar config={parseAvatarConfig(user.avatarUrl)} size={92} rounded />
            ) : (
              initial
            )}
          </button>

          <h1 className={`mt-4 text-[22px] font-bold tracking-tight text-center ${isDark ? 'text-white' : 'text-[#111827]'}`}>
            {displayName}
          </h1>

          <button
            type="button"
            onClick={() => setActiveModal('personal')}
            className="mt-3 rounded-full bg-[#FCE8EE] px-4 py-1 text-[13px] font-semibold text-[#9D2848] hover:bg-[#FAD7E2] transition-colors"
          >
            {batchLabel}
          </button>
        </section>

        {/* Two Highlight Banner Cards */}
        <section className="space-y-3.5 px-4 pb-5">
          <button
            type="button"
            onClick={() => setActiveModal('widget')}
            className={`w-full flex items-center gap-3.5 rounded-[18px] border px-4 py-4 text-left transition-colors ${
              isDark
                ? 'border-slate-700/80 bg-[#111827] hover:bg-[#1E293B]'
                : 'border-[#E5E7EB] bg-[#F3F4F6] hover:bg-[#ECEEF2]'
            }`}
          >
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#F97316] text-white">
              <LayoutGrid className="h-5 w-5" strokeWidth={2.2} />
            </div>
            <div className="flex-1 min-w-0">
              <p className={`text-[15.5px] font-bold leading-snug ${isDark ? 'text-white' : 'text-[#111827]'}`}>
                হোম স্ক্রিনে স্ট্রিক উইজেট যোগ করো!
              </p>
              <p className={`mt-0.5 text-[13px] leading-relaxed ${isDark ? 'text-slate-400' : 'text-[#4B5563]'}`}>
                ফোন খুললেই এক নজরে তোমার স্ট্রিক দেখতে পাবে
              </p>
            </div>
            <ChevronRight className="h-5 w-5 shrink-0 text-[#F97316]" strokeWidth={2.2} />
          </button>

          <button
            type="button"
            onClick={() => setActiveModal('personal')}
            className={`w-full flex items-center gap-3.5 rounded-[18px] border px-4 py-4 text-left transition-colors ${
              isDark
                ? 'border-slate-700/80 bg-[#111827] hover:bg-[#1E293B]'
                : 'border-[#E5E7EB] bg-[#F3F4F6] hover:bg-[#ECEEF2]'
            }`}
          >
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#9333EA] text-white">
              <UserPlus className="h-5 w-5" strokeWidth={2.2} />
            </div>
            <div className="flex-1 min-w-0">
              <p className={`text-[15.5px] font-bold leading-snug ${isDark ? 'text-white' : 'text-[#111827]'}`}>
                {hasPhone ? 'প্রোফাইল কমপ্লিট হয়েছে' : 'প্রোফাইল কমপ্লিট না'}
              </p>
              <p className={`mt-0.5 text-[13px] leading-relaxed ${isDark ? 'text-slate-400' : 'text-[#4B5563]'}`}>
                প্রোফাইল সম্পূর্ণ করো, আর খুঁজে নাও নতুন নতুন বন্ধু
              </p>
            </div>
            <ChevronRight className="h-5 w-5 shrink-0 text-[#9333EA]" strokeWidth={2.2} />
          </button>
        </section>

        {/* Link Account Row */}
        <section className={`flex items-center justify-between px-4 py-4 border-b ${isDark ? 'border-slate-800' : 'border-[#F1F5F9]'}`}>
          <span className={`text-[17px] font-bold ${isDark ? 'text-white' : 'text-[#111827]'}`}>লিংক অ্যাকাউন্ট</span>
          <div className={`flex items-center gap-2 rounded-full border px-3.5 py-1.5 shadow-[0_1px_2px_rgba(0,0,0,0.03)] ${isDark ? 'border-slate-700 bg-[#111827]' : 'border-[#E5E7EB] bg-white'}`}>
            <svg className="h-5 w-5" viewBox="0 0 24 24" aria-hidden="true">
              <path
                fill="#4285F4"
                d="M23.49 12.27c0-.79-.07-1.55-.2-2.27H12v4.3h6.45a5.52 5.52 0 0 1-2.39 3.62v3h3.87c2.26-2.08 3.56-5.15 3.56-8.65z"
              />
              <path
                fill="#34A853"
                d="M12 24c3.24 0 5.96-1.07 7.95-2.91l-3.87-3c-1.07.72-2.45 1.14-4.08 1.14-3.14 0-5.8-2.12-6.75-4.97H1.25v3.1A12 12 0 0 0 12 24z"
              />
              <path
                fill="#FBBC05"
                d="M5.25 14.26A7.2 7.2 0 0 1 4.88 12c0-.79.14-1.55.37-2.26V6.64H1.25A12 12 0 0 0 0 12c0 1.94.46 3.77 1.25 5.36l4-3.1z"
              />
              <path
                fill="#EA4335"
                d="M12 4.77c1.76 0 3.34.61 4.59 1.8l3.44-3.44C17.95 1.19 15.24 0 12 0A12 12 0 0 0 1.25 6.64l4 3.1C6.2 6.89 8.86 4.77 12 4.77z"
              />
            </svg>
            <Check className="h-4 w-4 text-[#16A34A]" strokeWidth={3} />
          </div>
        </section>

        {/* Full Menu List */}
        <section className={`divide-y ${isDark ? 'divide-slate-800/80' : 'divide-[#F1F5F9]'}`}>
          {menuRows.map((row) => (
            <button
              key={row.key}
              type="button"
              onClick={row.onClick}
              className={`w-full flex items-center gap-3.5 px-4 py-3.5 transition-colors text-left ${
                isDark
                  ? 'bg-[#0B1120] hover:bg-[#111827] active:bg-[#1E293B]'
                  : 'bg-white hover:bg-[#F8FAFC] active:bg-[#F1F5F9]'
              }`}
            >
              <div
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px]"
                style={{ backgroundColor: row.bg }}
              >
                {row.icon}
              </div>

              <span className={`flex-1 text-[16px] font-medium truncate ${isDark ? 'text-slate-100' : 'text-[#111827]'}`}>
                {row.label}
              </span>

              {row.badge && (
                <span className="rounded-full border border-dashed border-[#4ADE80] bg-[#F0FDF4] px-3 py-1 text-[12px] font-medium text-[#166534] shrink-0">
                  {row.badge}
                </span>
              )}

              <ChevronRight className="h-4 w-4 shrink-0 text-[#9CA3AF]" strokeWidth={2.2} />
            </button>
          ))}
        </section>

        {/* Footer Copyright Strip */}
        <footer className={`mt-2 px-4 py-7 text-center ${isDark ? 'bg-[#111827]' : 'bg-[#F3F4F6]'}`}>
          <p className={`text-[14px] font-medium ${isDark ? 'text-slate-300' : 'text-[#111827]'}`}>
            Learnix EdTech © 2026. All rights reserved.
          </p>
        </footer>
      </div>

      {/* Fullscreen Avatar Editor */}
      {activeModal === 'avatar' && (
        <AvatarEditorModal
          initialConfig={parseAvatarConfig(user.avatarUrl)}
          saving={saving}
          onClose={() => setActiveModal(null)}
          onConfirm={handleSaveAvatar}
        />
      )}

      {/* Interactive Modal Sheet */}
      {activeModal && activeModal !== 'avatar' && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/45 p-0 sm:p-4"
          onClick={() => setActiveModal(null)}
        >
          <div
            className="w-full sm:max-w-md rounded-t-3xl sm:rounded-3xl bg-white p-5 text-[#111827] shadow-2xl max-h-[85vh] overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between pb-3 border-b border-[#F1F5F9]">
              <h2 className="text-[17px] font-bold">
                {activeModal === 'personal' && 'ব্যক্তিগত তথ্য'}
                {activeModal === 'history' && 'হিস্ট্রি'}
                {activeModal === 'subscription' && 'সাবস্ক্রিপশন ও এনরোল্ড কোর্স'}
                {activeModal === 'activity' && 'অ্যাক্টিভিটি'}
                {activeModal === 'whatsapp' && 'হোয়াটসঅ্যাপ সাপোর্ট'}
                {activeModal === 'reported' && 'রিপোর্টেড প্রশ্ন'}
                {activeModal === 'gift' && 'গিফট / কুপন কোড'}
                {activeModal === 'support' && 'সাপোর্ট'}
                {activeModal === 'about' && 'আমাদের সম্পর্কে'}
                {activeModal === 'terms' && 'নীতিমালা'}
                {activeModal === 'privacy' && 'গোপনীয়তা নীতি'}
                {activeModal === 'settings' && (lang === 'bn' ? 'অ্যাপ সেটিংস' : 'App Settings')}
                {activeModal === 'accountInfo' && 'অ্যাকাউন্ট ইনফো'}
                {activeModal === 'deleteAccount' && 'অ্যাকাউন্ট ডিলিট'}
                {activeModal === 'widget' && 'স্ট্রিক উইজেট'}
              </h2>
              <button
                type="button"
                onClick={() => setActiveModal(null)}
                className="flex h-8 w-8 items-center justify-center rounded-full hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="pt-4">
              {activeModal === 'personal' && (
                <div className="space-y-4">
                  <div>
                    <label className="block text-xs font-semibold text-[#4B5563] mb-1">নাম</label>
                    <input
                      value={fullNameInput}
                      onChange={(e) => setFullNameInput(e.target.value)}
                      className="w-full rounded-xl border border-[#E5E7EB] bg-[#F8FAFC] px-3.5 py-2.5 text-sm outline-none focus:border-[#4F46E5]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-[#4B5563] mb-1">
                      ফোন নম্বর
                    </label>
                    <input
                      value={phoneInput}
                      onChange={(e) => setPhoneInput(e.target.value)}
                      placeholder="01XXXXXXXXX"
                      className="w-full rounded-xl border border-[#E5E7EB] bg-[#F8FAFC] px-3.5 py-2.5 text-sm outline-none focus:border-[#4F46E5]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-[#4B5563] mb-1">
                      ব্যাচ / শ্রেণি
                    </label>
                    <div className="flex flex-wrap gap-2">
                      {BATCH_OPTIONS.map((b) => (
                        <button
                          key={b}
                          type="button"
                          onClick={() => setBatchInput(b)}
                          className={`rounded-full px-3 py-1.5 text-xs font-semibold border transition-colors ${
                            batchInput === b
                              ? 'border-[#4F46E5] bg-[#EEF2FF] text-[#4F46E5]'
                              : 'border-[#E5E7EB] bg-white text-[#4B5563]'
                          }`}
                        >
                          {b}
                        </button>
                      ))}
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() =>
                      handleSaveProfile(fullNameInput, phoneInput, batchInput, avatarColorInput)
                    }
                    className="w-full rounded-xl bg-[#4F46E5] py-3 text-sm font-bold text-white hover:bg-[#4338CA] disabled:opacity-60"
                  >
                    {saving ? 'সেভ হচ্ছে...' : 'সংরক্ষণ করো'}
                  </button>
                </div>
              )}

              {activeModal === 'history' && (
                <div className="space-y-3">
                  {!data || data.examHistory.length === 0 ? (
                    <p className="text-sm text-[#64748B] py-4 text-center">
                      এখনো কোনো পরীক্ষার হিস্ট্রি পাওয়া যায়নি।
                    </p>
                  ) : (
                    data.examHistory.slice(0, 8).map((h) => (
                      <div
                        key={h.id}
                        className="flex items-center justify-between rounded-xl border border-[#E5E7EB] bg-[#F8FAFC] px-3.5 py-3"
                      >
                        <div className="min-w-0 pr-3">
                          <p className="text-sm font-semibold truncate">{h.examTitle}</p>
                          <p className="text-xs text-[#64748B]">
                            {Math.round(h.accuracyPercent)}% সঠিক ·{' '}
                            {new Date(h.submittedAt).toLocaleDateString()}
                          </p>
                        </div>
                        <span className="text-sm font-bold text-[#4F46E5] shrink-0">
                          {h.score}/{h.maxScore}
                        </span>
                      </div>
                    ))
                  )}
                </div>
              )}

              {activeModal === 'subscription' && (
                <div className="space-y-3">
                  {!data || data.enrolledCourses.length === 0 ? (
                    <div className="text-center py-4 space-y-3">
                      <BookOpen className="h-9 w-9 mx-auto text-[#94A3B8]" />
                      <p className="text-sm text-[#64748B]">
                        এখনো কোনো কোর্সে এনরোল করা নেই।
                      </p>
                      <button
                        type="button"
                        onClick={() => {
                          setActiveModal(null);
                          navigate('/courses');
                        }}
                        className="rounded-xl bg-[#4F46E5] px-4 py-2 text-xs font-bold text-white"
                      >
                        কোর্স দেখো
                      </button>
                    </div>
                  ) : (
                    data.enrolledCourses.map((c) => (
                      <button
                        key={c.enrollmentId}
                        type="button"
                        onClick={() => {
                          setActiveModal(null);
                          navigate(`/courses/${c.slug}`);
                        }}
                        className="w-full flex items-center justify-between rounded-xl border border-[#E5E7EB] bg-[#F8FAFC] px-3.5 py-3 text-left hover:bg-[#F1F5F9]"
                      >
                        <div className="min-w-0 pr-3">
                          <p className="text-sm font-semibold truncate">{c.title}</p>
                          <p className="text-xs text-[#64748B]">
                            {c.completedLessons}/{c.totalLessons} লেসন সম্পন্ন
                          </p>
                        </div>
                        <span className="text-xs font-bold text-[#16A34A]">
                          {Math.round(c.progressPercent)}%
                        </span>
                      </button>
                    ))
                  )}
                </div>
              )}

              {activeModal === 'activity' && (
                <div className="grid grid-cols-2 gap-3">
                  <div className="rounded-2xl bg-[#F8FAFC] border border-[#E5E7EB] p-4">
                    <p className="text-xs text-[#64748B]">এনরোল্ড কোর্স</p>
                    <p className="mt-1 text-2xl font-bold text-[#111827]">
                      {data?.stats.enrolledCourses ?? 0}
                    </p>
                  </div>
                  <div className="rounded-2xl bg-[#F8FAFC] border border-[#E5E7EB] p-4">
                    <p className="text-xs text-[#64748B]">সম্পন্ন লেসন</p>
                    <p className="mt-1 text-2xl font-bold text-[#111827]">
                      {data?.stats.completedLessons ?? 0}
                    </p>
                  </div>
                  <div className="rounded-2xl bg-[#F8FAFC] border border-[#E5E7EB] p-4">
                    <p className="text-xs text-[#64748B]">মোট পরীক্ষা</p>
                    <p className="mt-1 text-2xl font-bold text-[#111827]">
                      {data?.stats.examsTaken ?? 0}
                    </p>
                  </div>
                  <div className="rounded-2xl bg-[#F8FAFC] border border-[#E5E7EB] p-4">
                    <p className="text-xs text-[#64748B]">গড় স্কোর</p>
                    <p className="mt-1 text-2xl font-bold text-[#4F46E5]">
                      {data?.stats.averageExamScore ?? 0}%
                    </p>
                  </div>
                </div>
              )}

              {activeModal === 'whatsapp' && (
                <div className="space-y-3 text-sm text-[#4B5563]">
                  <p>যেকোনো কোর্স বা পরীক্ষার সহায়তার জন্য Learnix সাপোর্ট টিমের সাথে যোগাযোগ করো।</p>
                  <a
                    href="https://wa.me/8801700000000"
                    target="_blank"
                    rel="noreferrer"
                    className="block w-full text-center rounded-xl bg-[#22C55E] py-3 text-sm font-bold text-white hover:bg-[#16A34A]"
                  >
                    হোয়াটসঅ্যাপে মেসেজ পাঠাও
                  </a>
                </div>
              )}

              {activeModal === 'reported' && (
                <p className="text-sm text-[#64748B] py-4 text-center">
                  তুমি এখনো কোনো প্রশ্ন রিপোর্ট করোনি।
                </p>
              )}

              {activeModal === 'gift' && (
                <div className="space-y-3">
                  <p className="text-sm text-[#4B5563]">
                    তোমার কাছে কোনো প্রোমো বা গিফট কোড থাকলে কোর্স এনরোল করার সময় ব্যবহার করতে পারবে।
                  </p>
                  <input
                    value={giftCode}
                    onChange={(e) => setGiftCode(e.target.value.toUpperCase())}
                    placeholder="LEARNIX2026"
                    className="w-full rounded-xl border border-[#E5E7EB] bg-[#F8FAFC] px-3.5 py-2.5 text-sm uppercase outline-none focus:border-[#4F46E5]"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      if (!giftCode.trim()) return;
                      setActiveModal(null);
                      showToast('কুপন কোডটি কোর্স চেকআউটে ব্যবহার করো।');
                    }}
                    className="w-full rounded-xl bg-[#F97316] py-3 text-sm font-bold text-white"
                  >
                    যাচাই করো
                  </button>
                </div>
              )}

              {activeModal === 'support' && (
                <div className="space-y-2.5 text-sm text-[#4B5563]">
                  <p className="font-semibold text-[#111827]">Learnix হেল্প ডেস্ক</p>
                  <p>ইমেইল: support@learnix.app</p>
                  <p>সময়: প্রতিদিন সকাল ৯টা থেকে রাত ১০টা পর্যন্ত।</p>
                </div>
              )}

              {activeModal === 'about' && (
                <div className="space-y-2.5 text-sm text-[#4B5563]">
                  <p className="font-bold text-[#111827]">Learnix EdTech</p>
                  <p>
                    এসএসসি ও আধুনিক শিক্ষার্থীদের জন্য প্রিমিয়াম ভিডিও লেসন, স্মার্ট প্রশ্নব্যাংক এবং লাইভ
                    মডেল টেস্ট প্ল্যাটফর্ম।
                  </p>
                </div>
              )}

              {activeModal === 'terms' && (
                <p className="text-sm text-[#4B5563] leading-relaxed">
                  Learnix প্ল্যাটফর্মের সকল ভিডিও লেসন, প্রশ্নব্যাংক ও কনটেন্ট শুধুমাত্র নিবন্ধিত শিক্ষার্থীর
                  ব্যক্তিগত পড়াশোনার জন্য। অনুমতি ছাড়া কনটেন্ট কপি বা শেয়ার করা নিষিদ্ধ।
                </p>
              )}

              {activeModal === 'privacy' && (
                <p className="text-sm text-[#4B5563] leading-relaxed">
                  তোমার অ্যাকাউন্ট তথ্য, ইমেইল এবং শেখার অগ্রগতি নিরাপদভাবে সংরক্ষিত থাকে এবং তৃতীয় পক্ষের
                  সাথে শেয়ার করা হয় না।
                </p>
              )}

              {activeModal === 'settings' && (
                <div className="space-y-3 text-sm">
                  <div className="flex items-center justify-between rounded-xl bg-[#F8FAFC] px-3.5 py-3">
                    <span>{lang === 'bn' ? 'ভাষা (Language)' : 'Language'}</span>
                    <div className="inline-flex items-center gap-1 rounded-lg bg-slate-200/70 p-0.5 text-xs font-semibold">
                      <button
                        type="button"
                        onClick={() => setLang('en')}
                        className={`rounded-md px-2.5 py-1 transition-all ${
                          lang === 'en'
                            ? 'bg-[#4F46E5] text-white shadow-sm'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        English
                      </button>
                      <button
                        type="button"
                        onClick={() => setLang('bn')}
                        className={`rounded-md px-2.5 py-1 transition-all ${
                          lang === 'bn'
                            ? 'bg-[#4F46E5] text-white shadow-sm'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        বাংলা
                      </button>
                    </div>
                  </div>
                  <div className="flex items-center justify-between rounded-xl bg-[#F8FAFC] px-3.5 py-3">
                    <span>{lang === 'bn' ? 'থিম' : 'Theme'}</span>
                    <span className="font-semibold text-[#4F46E5]">
                      {isDark
                        ? lang === 'bn'
                          ? 'ডার্ক (নাইট)'
                          : 'Dark'
                        : lang === 'bn'
                        ? 'লাইট (হোয়াইট)'
                        : 'Light'}
                    </span>
                  </div>
                  <div className="flex items-center justify-between rounded-xl bg-[#F8FAFC] px-3.5 py-3">
                    <span>{lang === 'bn' ? 'অ্যাপ ভার্সন' : 'App Version'}</span>
                    <span className="font-semibold text-[#111827]">v1.0.29</span>
                  </div>
                </div>
              )}

              {activeModal === 'accountInfo' && (
                <div className="space-y-2.5 text-sm">
                  <div className="flex justify-between py-2 border-b border-[#F1F5F9]">
                    <span className="text-[#64748B]">নাম</span>
                    <span className="font-semibold">{displayName}</span>
                  </div>
                  <div className="flex justify-between py-2 border-b border-[#F1F5F9]">
                    <span className="text-[#64748B]">ইমেইল</span>
                    <span className="font-semibold">{user.email}</span>
                  </div>
                  <div className="flex justify-between py-2 border-b border-[#F1F5F9]">
                    <span className="text-[#64748B]">ব্যাচ</span>
                    <span className="font-semibold">{batchLabel}</span>
                  </div>
                  <div className="flex justify-between py-2">
                    <span className="text-[#64748B]">ফোন</span>
                    <span className="font-semibold">{hasPhone ? meta.phone : 'যুক্ত করা হয়নি'}</span>
                  </div>
                </div>
              )}

              {activeModal === 'widget' && (
                <div className="space-y-3 text-sm text-[#4B5563]">
                  <div className="flex items-center gap-2 text-[#16A34A] font-semibold">
                    <CheckCircle2 className="h-5 w-5" />
                    <span>ডেইলি স্ট্রিক ট্র্যাকিং চালু আছে</span>
                  </div>
                  <p>
                    প্রতিদিন অন্তত ১টি লেসন বা মডেল টেস্ট সম্পন্ন করলে তোমার স্ট্রিক স্বয়ংক্রিয়ভাবে বাড়বে।
                  </p>
                </div>
              )}

              {activeModal === 'deleteAccount' && (
                <div className="space-y-4">
                  <p className="text-sm text-[#4B5563]">
                    তুমি কি নিশ্চিত যে তোমার Learnix অ্যাকাউন্টটি স্থায়ীভাবে নিষ্ক্রিয় করতে চাও?
                  </p>
                  <div className="flex gap-2.5">
                    <button
                      type="button"
                      onClick={() => setActiveModal(null)}
                      className="flex-1 rounded-xl border border-[#E5E7EB] py-2.5 text-sm font-semibold text-[#111827]"
                    >
                      বাতিল
                    </button>
                    <button
                      type="button"
                      disabled={saving}
                      onClick={handleDeleteAccount}
                      className="flex-1 rounded-xl bg-[#EF4444] py-2.5 text-sm font-bold text-white disabled:opacity-60"
                    >
                      {saving ? 'প্রসেস হচ্ছে...' : 'ডিলিট করো'}
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
