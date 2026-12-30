import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  ArrowLeft,
  LayoutGrid,
  Users,
  UserPlus,
  ChevronRight,
  ChevronDown,
  UserCircle2,
  Repeat2,
  Pencil,
  Bookmark,
  CreditCard,
  Gift,
  Headphones,
  Info,
  Settings,
  UserCheck,
  Trash2,
  LogOut,
  Check,
  X,
  CheckCircle2,
  BookOpen,
  Upload,
  Calendar,
  Eye,
  EyeOff,
  Copy,
  User,
  Hash,
  Phone,
  Mail,
  Sparkles,
  GraduationCap,
  MoonStar,
  Sun,
  Wallet,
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
import {
  WalletProfileQuickCard,
  WalletReferralSubView,
} from '../components/WalletReferralPanel';
import {
  playCorrectSound,
  playWrongSound,
  SoundPreset,
  useLearnixSoundPrefs,
} from '../lib/soundEffects';

interface SubscriptionHistoryItem {
  id: string;
  courseId: string;
  courseSlug: string;
  title: string;
  badge: 'PREMIUM+' | 'PREMIUM';
  amountTaka: number;
  orderRef: string;
  purchasedAt: string;
}

interface DashboardData {
  wallet?: {
    balanceCents: number;
    balanceTk: number;
    referralCode: string;
    referralRewardTk: number;
    totalReferrals: number;
    totalReferralEarnedTk: number;
    hasClaimedReferral: boolean;
    verifiedPhone: string | null;
    bkashNumber: string;
    nagadNumber: string;
  };
  stats: {
    enrolledCourses: number;
    completedLessons: number;
    downloadedLessons: number;
    examsTaken: number;
    averageExamScore: number;
    averageCourseProgress: number;
    certificatesEarned: number;
  };
  subscription?: {
    activeTier: 'PREMIUM' | 'STANDARD' | 'PAID_AD_FREE';
    badge: 'PREMIUM+' | 'STANDARD' | 'FREE';
    planTitle: string;
    remainingDays: number | null;
    isLifetime: boolean;
    dateISO: string | null;
    paidCount: number;
    history: SubscriptionHistoryItem[];
  };
  enrolledCourses: Array<{
    enrollmentId: string;
    courseId: string;
    slug: string;
    title: string;
    thumbnailUrl: string;
    instructorName: string;
    categoryName: string;
    enrollmentTier?: string;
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
}

interface ProfileMeta {
  phone?: string;
  batch?: string;
  avatarColor?: string;
  dob?: string;
  gender?: string;
  institution?: string;
  level?: string;
  group?: string;
  facebookId?: string;
}

type EditTabKey = 'personal' | 'academic' | 'linking' | 'password';

type ActiveSubView =
  | null
  | 'editProfile'
  | 'wallet'
  | 'avatar'
  | 'history'
  | 'subscription'
  | 'gift'
  | 'support'
  | 'about'
  | 'settings'
  | 'accountInfo'
  | 'deleteAccount'
  | 'widget';

const LEVEL_OPTIONS = [
  'এসএসসি',
  'এইচএসসি',
  'অ্যাডমিশন',
  'নবম শ্রেণি',
  'অষ্টম শ্রেণি',
  'সপ্তম শ্রেণি',
  'ষষ্ঠ শ্রেণি',
];

const GROUP_OPTIONS = ['বিজ্ঞান', 'মানবিক', 'ব্যবসায় শিক্ষা', 'সাধারণ'];

const BATCH_OPTIONS = [
  'এসএসসি ২০২৭',
  'এসএসসি ২০২৮',
  'এসএসসি ২০২৬',
  'এইচএসসি ২০২৭',
  'এইচএসসি ২০২৮',
  'এইচএসসি ২০২৬',
  'অ্যাডমিশন',
  'Class 9',
  'Class 8',
  'Class 7',
  'Class 6',
];

const GENDER_OPTIONS = ['ছাত্র', 'ছাত্রী'];

const SOUND_PRESET_OPTIONS: Array<{ value: SoundPreset; label: string }> = [
  { value: 'New', label: 'New' },
  { value: 'Classic', label: 'Classic' },
  { value: 'Soft', label: 'Soft' },
  { value: 'Off', label: 'Off' },
];

const BN_DIGITS = ['০', '১', '২', '৩', '৪', '৫', '৬', '৭', '৮', '৯'];
const BN_MONTHS = [
  'জানুয়ারি',
  'ফেব্রুয়ারি',
  'মার্চ',
  'এপ্রিল',
  'মে',
  'জুন',
  'জুলাই',
  'আগস্ট',
  'সেপ্টেম্বর',
  'অক্টোবর',
  'নভেম্বর',
  'ডিসেম্বর',
];

function toBnDigits(input: string | number): string {
  return String(input).replace(/\d/g, (d) => BN_DIGITS[Number(d)] ?? d);
}

function formatBnDate(iso: string | null | undefined, withComma = false): string {
  if (!iso) return '';
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return '';
  const day = toBnDigits(dt.getDate());
  const month = BN_MONTHS[dt.getMonth()] || '';
  const year = toBnDigits(dt.getFullYear());
  return withComma ? `${day} ${month}, ${year}` : `${day} ${month} ${year}`;
}

function formatBnTaka(amount: number): string {
  if (!Number.isFinite(amount) || amount <= 0) return '০ টাকা';
  const str = Number.isInteger(amount) ? String(amount) : amount.toFixed(1).replace(/\.0$/, '');
  return `${toBnDigits(str)} টাকা`;
}

function parseProfileMeta(
  bio: string | null | undefined,
  academic?: { stream?: string; level?: string; batch?: string; group?: string } | null
): ProfileMeta {
  let raw: Record<string, unknown> = {};
  if (bio) {
    try {
      const parsed = JSON.parse(bio);
      if (parsed && typeof parsed === 'object') {
        raw = parsed as Record<string, unknown>;
      }
    } catch {
      // plain text fallback
    }
  }
  const str = (v: unknown) => (typeof v === 'string' ? v : '');
  return {
    phone: str(raw.phone),
    batch: str(raw.batch) || academic?.batch || 'এসএসসি ২০২৭',
    avatarColor: str(raw.avatarColor) || '#7C5CFA',
    dob: str(raw.dob),
    gender: str(raw.gender) || 'ছাত্র',
    institution: str(raw.institution),
    level: str(raw.level) || academic?.level || academic?.stream || 'এসএসসি',
    group: str(raw.group) || academic?.group || 'বিজ্ঞান',
    facebookId: str(raw.facebookId),
  };
}

function compressAvatarImageToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    if (!/^image\/(png|jpeg|jpg|webp)$/i.test(file.type)) {
      reject(new Error('শুধুমাত্র PNG বা JPEG ছবি আপলোড করা যাবে।'));
      return;
    }
    if (file.size > 2 * 1024 * 1024) {
      reject(new Error('ছবির সাইজ ২ মেগাবাইটের (2MB) কম হতে হবে।'));
      return;
    }
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('ছবি পড়া যায়নি।'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('ছবি প্রসেস করা যায়নি।'));
      img.onload = () => {
        const size = 256;
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('ক্যানভাস লোড করা যায়নি।'));
          return;
        }
        const minSide = Math.min(img.width, img.height);
        const sx = (img.width - minSide) / 2;
        const sy = (img.height - minSide) / 2;
        ctx.clearRect(0, 0, size, size);
        ctx.drawImage(img, sx, sy, minSide, minSide, 0, 0, size, size);
        const outType = file.type === 'image/png' ? 'image/png' : 'image/jpeg';
        let dataUrl = canvas.toDataURL(outType, 0.86);
        if (dataUrl.length > 380_000) {
          dataUrl = canvas.toDataURL('image/jpeg', 0.78);
        }
        resolve(dataUrl);
      };
      img.src = String(reader.result || '');
    };
    reader.readAsDataURL(file);
  });
}

function GoogleGlyph() {
  return (
    <svg className="h-[18px] w-[18px]" viewBox="0 0 24 24" aria-hidden="true">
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
  );
}

function FacebookGlyph({ className = 'h-[18px] w-[18px]' }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="#1877F2"
        d="M14 13.5h2.5l1-4H14v-2c0-1.03 0-2 2-2h1.5V2.14c-.326-.043-1.557-.14-2.857-.14C11.928 2 10 3.657 10 6.7v2.8H7v4h3V22h4v-8.5z"
      />
    </svg>
  );
}

function PremiumBadgePill({ plus = true, small = false }: { plus?: boolean; small?: boolean }) {
  return (
    <span
      className={`inline-flex items-center gap-0.5 rounded-lg border font-black italic tracking-wider select-none ${
        small
          ? 'px-2.5 py-0.5 text-[10px] border-fuchsia-400/50 bg-gradient-to-r from-[#1E1B4B] via-[#581C87] to-[#A21CAF] text-white shadow-sm'
          : 'px-3 py-1 text-[12px] border-white/60 bg-white/10 text-white backdrop-blur-md shadow-[0_0_20px_rgba(236,72,153,0.35)]'
      }`}
      style={{ transform: 'skewX(-10deg)' }}
    >
      <span>PREMIUM</span>
      {plus && <span className="text-fuchsia-300 not-italic font-extrabold text-[13px] leading-none">+</span>}
    </span>
  );
}

export const StudentDashboardPage: React.FC = () => {
  const { user, logout, refreshUser } = useAuth();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();

  const [lang, setLang] = useLearnixLanguage();
  const [theme, toggleTheme] = useLearnixTheme();
  const [soundPrefs, updateSoundPrefs] = useLearnixSoundPrefs();

  const [data, setData] = useState<DashboardData | null>(null);
  const [activeView, setActiveView] = useState<ActiveSubView>(() =>
    searchParams.get('tab') === 'wallet' ? 'wallet' : null
  );
  const [walletInitialSection, setWalletInitialSection] = useState<'balance' | 'refer'>('refer');
  const [editTab, setEditTab] = useState<EditTabKey>('personal');
  const [toast, setToast] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const meta = useMemo(
    () => parseProfileMeta(user?.bio, user?.academicProfile),
    [user?.bio, user?.academicProfile]
  );

  // 4-Tab Profile Form State
  const [fullNameInput, setFullNameInput] = useState('');
  const [dobInput, setDobInput] = useState('');
  const [genderInput, setGenderInput] = useState('ছাত্র');
  const [avatarPreviewUrl, setAvatarPreviewUrl] = useState<string | null>(null);
  const [avatarColorInput, setAvatarColorInput] = useState('#7C5CFA');

  const [institutionInput, setInstitutionInput] = useState('');
  const [levelInput, setLevelInput] = useState('এসএসসি');
  const [groupInput, setGroupInput] = useState('বিজ্ঞান');
  const [batchInput, setBatchInput] = useState('এসএসসি ২০২৭');

  const [phoneInput, setPhoneInput] = useState('');
  const [facebookIdInput, setFacebookIdInput] = useState('');
  const [showFbInput, setShowFbInput] = useState(false);

  const [newPasswordInput, setNewPasswordInput] = useState('');
  const [confirmPasswordInput, setConfirmPasswordInput] = useState('');
  const [showNewPass, setShowNewPass] = useState(false);
  const [showConfirmPass, setShowConfirmPass] = useState(false);

  const [giftCode, setGiftCode] = useState('');
  const [saving, setSaving] = useState(false);

  const showToast = (msg: string) => {
    setToast(msg);
    window.setTimeout(() => setToast(null), 2600);
  };

  useEffect(() => {
    if (!user) return;
    setFullNameInput(user.fullName || '');
    setDobInput(meta.dob || '');
    setGenderInput(meta.gender || 'ছাত্র');
    setAvatarPreviewUrl(user.avatarUrl || null);
    setAvatarColorInput(meta.avatarColor || '#7C5CFA');

    setInstitutionInput(meta.institution || '');
    setLevelInput(meta.level || 'এসএসসি');
    setGroupInput(meta.group || 'বিজ্ঞান');
    setBatchInput(meta.batch || 'এসএসসি ২০২৭');

    setPhoneInput(meta.phone || '');
    setFacebookIdInput(meta.facebookId || '');

    apiFetch<DashboardData>('/student/dashboard')
      .then((dash) => setData(dash))
      .catch(() => {});
  }, [
    user,
    meta.phone,
    meta.batch,
    meta.avatarColor,
    meta.dob,
    meta.gender,
    meta.institution,
    meta.level,
    meta.group,
    meta.facebookId,
  ]);

  const openEditProfile = (tab: EditTabKey) => {
    setEditTab(tab);
    setNewPasswordInput('');
    setConfirmPasswordInput('');
    setActiveView('editProfile');
  };

  const handlePhotoFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const dataUrl = await compressAvatarImageToDataUrl(file);
      setAvatarPreviewUrl(dataUrl);
      showToast('ছবি প্রস্তুত হয়েছে। কনফার্ম করো বাটনে চাপ দাও।');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'ছবি আপলোড করা যায়নি');
    }
  };

  const handleConfirmProfile = async () => {
    if (!user) return;

    if (newPasswordInput.trim() || confirmPasswordInput.trim()) {
      if (newPasswordInput.length < 6) {
        showToast('নতুন পাসওয়ার্ড কমপক্ষে ৬ অক্ষরের হতে হবে।');
        setEditTab('password');
        return;
      }
      if (newPasswordInput !== confirmPasswordInput) {
        showToast('নতুন পাসওয়ার্ড ও কনফার্ম পাসওয়ার্ড মিলছে না।');
        setEditTab('password');
        return;
      }
    }

    setSaving(true);
    try {
      const payloadMeta: ProfileMeta = {
        phone: phoneInput.trim(),
        batch: batchInput.trim() || 'এসএসসি ২০২৭',
        avatarColor: avatarColorInput || '#7C5CFA',
        dob: dobInput.trim(),
        gender: genderInput || 'ছাত্র',
        institution: institutionInput.trim(),
        level: levelInput || 'এসএসসি',
        group: groupInput || 'বিজ্ঞান',
        facebookId: facebookIdInput.trim(),
      };

      const body: Record<string, unknown> = {
        fullName: fullNameInput.trim() || user.fullName || 'Learnix Student',
        bio: JSON.stringify(payloadMeta),
        academicProfile: {
          stream: levelInput || 'এসএসসি',
          level: levelInput || 'এসএসসি',
          group: groupInput || 'বিজ্ঞান',
          batch: batchInput.trim() || 'এসএসসি ২০২৭',
        },
      };

      if (avatarPreviewUrl !== user.avatarUrl) {
        body.avatarUrl = avatarPreviewUrl || '';
      }
      if (newPasswordInput.trim()) {
        body.newPassword = newPasswordInput.trim();
      }

      await apiFetch('/auth/me', {
        method: 'PATCH',
        body: JSON.stringify(body),
      });
      await refreshUser();
      setNewPasswordInput('');
      setConfirmPasswordInput('');
      showToast(
        newPasswordInput.trim()
          ? 'প্রোফাইল ও পাসওয়ার্ড সফলভাবে আপডেট হয়েছে।'
          : 'তথ্য সফলভাবে সংরক্ষিত হয়েছে।'
      );
      setActiveView(null);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'আপডেট করা যায়নি');
    } finally {
      setSaving(false);
    }
  };

  const handleSaveAvatar = async (config: AvatarConfig) => {
    setSaving(true);
    try {
      const serialized = serializeAvatarConfig(config);
      await apiFetch('/auth/me', {
        method: 'PATCH',
        body: JSON.stringify({ avatarUrl: serialized }),
      });
      setAvatarPreviewUrl(serialized);
      await refreshUser();
      setActiveView(null);
      showToast('অ্যাভাটার আপডেট হয়েছে');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'অ্যাভাটার সেভ করা যায়নি');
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

  const handleCopyText = async (key: string, value: string, label = 'কপি করা হয়েছে') => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      showToast(label);
      window.setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 1800);
    } catch {
      showToast('কপি করা যায়নি');
    }
  };

  const handleBack = () => {
    if (activeView && activeView !== 'avatar') {
      setActiveView(null);
      return;
    }
    if (window.history.length > 1) navigate(-1);
    else navigate('/');
  };

  const isDark = theme === 'dark';

  if (!user) {
    return (
      <div
        className={`min-h-screen flex flex-col transition-colors ${
          isDark ? 'bg-[#0B1120] text-[#F8FAFC]' : 'bg-[#F8FAFC] text-[#0F172A]'
        }`}
      >
        <header
          className={`sticky top-0 z-20 flex h-14 items-center justify-between px-4 max-w-2xl lg:max-w-none lg:px-[clamp(2rem,3.6vw,6rem)] mx-auto w-full ${
            isDark ? 'bg-[#0B1120]' : 'bg-[#F8FAFC]'
          }`}
        >
          <button
            type="button"
            onClick={handleBack}
            aria-label="Back"
            className={`flex h-10 w-10 items-center justify-center rounded-full transition-colors ${
              isDark ? 'text-slate-100 hover:bg-slate-800' : 'text-[#111827] hover:bg-slate-200/70'
            }`}
          >
            <ArrowLeft className="h-5 w-5" strokeWidth={2} />
          </button>
        </header>

        <div className="flex-1 flex flex-col items-center justify-center px-6 text-center max-w-md mx-auto">
          <div className="h-24 w-24 rounded-3xl bg-gradient-to-br from-[#6366F1] to-[#8B5CF6] flex items-center justify-center text-white mb-5 shadow-lg shadow-indigo-500/20">
            <UserCircle2 className="h-12 w-12" strokeWidth={1.7} />
          </div>
          <h1 className={`text-[22px] font-bold ${isDark ? 'text-white' : 'text-[#111827]'}`}>
            তোমার প্রোফাইলে লগইন করো
          </h1>
          <p className={`mt-2 text-sm ${isDark ? 'text-slate-400' : 'text-[#64748B]'}`}>
            কোর্স, পরীক্ষা, প্রশ্নব্যাংক এবং প্রোগ্রেস ট্র্যাক করতে অ্যাকাউন্টে সাইন ইন করো।
          </p>
          <button
            type="button"
            onClick={() => navigate('/auth')}
            className="mt-6 w-full rounded-2xl bg-[#1570EF] py-3.5 text-sm font-bold text-white shadow-md shadow-blue-500/20 hover:bg-[#1D4ED8] transition-colors"
          >
            সাইন ইন / রেজিস্টার
          </button>
        </div>
      </div>
    );
  }

  const displayName = user.fullName || 'Learnix Student';
  const initial = displayName.trim().charAt(0).toUpperCase() || 'L';
  const avatarBg = meta.avatarColor || '#7C5CFA';
  const batchLabel = meta.batch || 'এসএসসি ২০২৭';
  const hasPhone = Boolean(meta.phone && meta.phone.trim().length >= 10);
  const isGoogleLinked = Boolean(user.googleLinked ?? true);
  const hasFacebookLinked = Boolean(meta.facebookId && meta.facebookId.trim().length >= 4);

  const renderAvatarVisual = (url: string | null | undefined, sizePx: number, square = false) => {
    const shapeClass = square ? 'rounded-2xl' : 'rounded-full';
    if (isCustomAvatar(url)) {
      return (
        <div className={`overflow-hidden ${shapeClass}`} style={{ width: sizePx, height: sizePx }}>
          <LearnixAvatar config={parseAvatarConfig(url)} size={sizePx} rounded={!square} />
        </div>
      );
    }
    if (url && (url.startsWith('data:image/') || /^https?:\/\//i.test(url))) {
      return (
        <img
          src={url}
          alt={displayName}
          referrerPolicy="no-referrer"
          className={`object-cover ${shapeClass} shadow-sm`}
          style={{ width: sizePx, height: sizePx }}
        />
      );
    }
    return (
      <div
        className={`flex items-center justify-center font-semibold text-white shadow-sm select-none ${shapeClass}`}
        style={{
          width: sizePx,
          height: sizePx,
          backgroundColor: avatarBg,
          fontSize: Math.round(sizePx * 0.42),
        }}
      >
        {initial}
      </div>
    );
  };

  // Menu rows with আপগ্রেড, অ্যাক্টিভিটি, নোটিফিকেশনস, হোয়াটসঅ্যাপ মেসেজ, রিপোর্টেড প্রশ্ন, নীতিমালা, গোপনীয়তা নীতি cleanly removed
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
      label: lang === 'bn' ? 'ব্যক্তিগত তথ্য' : 'Personal Info',
      bg: '#10B981',
      icon: <UserCircle2 className="h-5 w-5 text-white" strokeWidth={2.2} />,
      badge: hasPhone ? meta.phone : '+Add Phone number',
      onClick: () => openEditProfile('personal'),
    },
    {
      key: 'academic',
      label: lang === 'bn' ? 'একাডেমিক তথ্য' : 'Academic Info',
      bg: '#6366F1',
      icon: <GraduationCap className="h-5 w-5 text-white" strokeWidth={2.2} />,
      badge: batchLabel,
      onClick: () => openEditProfile('academic'),
    },
    {
      key: 'switch',
      label: lang === 'bn' ? 'অ্যাকাউন্ট লিঙ্কিং ও পাসওয়ার্ড' : 'Account Linking & Password',
      bg: '#0EA5E9',
      icon: <Repeat2 className="h-5 w-5 text-white" strokeWidth={2.2} />,
      onClick: () => openEditProfile('linking'),
    },
    {
      key: 'avatar',
      label: lang === 'bn' ? 'অ্যাভাটার এডিট' : 'Avatar Studio',
      bg: '#EC4899',
      icon: <Pencil className="h-4 w-4 text-white" strokeWidth={2.3} />,
      onClick: () => setActiveView('avatar'),
    },
    {
      key: 'wallet',
      label: lang === 'bn' ? 'রেফার প্রোগ্রাম' : 'Refer Program',
      bg: '#2563EB',
      icon: <Users className="h-4 w-4 text-white" strokeWidth={2.2} />,
      onClick: () => {
        setWalletInitialSection('refer');
        setActiveView('wallet');
      },
    },
    {
      key: 'balanceCard',
      label: lang === 'bn' ? 'ব্যালেন্স কার্ড' : 'Balance Card',
      bg: '#059669',
      icon: <Wallet className="h-4 w-4 text-white" strokeWidth={2.2} />,
      onClick: () => {
        setWalletInitialSection('balance');
        setActiveView('wallet');
      },
    },
    {
      key: 'subscription',
      label: lang === 'bn' ? 'সাবস্ক্রিপশন' : 'Subscription',
      bg: '#7C3AED',
      icon: <CreditCard className="h-4 w-4 text-white" strokeWidth={2.2} />,
      badge:
        data?.subscription?.activeTier === 'PREMIUM' ||
        data?.subscription?.activeTier === 'PAID_AD_FREE'
          ? 'PREMIUM+'
          : undefined,
      onClick: () => setActiveView('subscription'),
    },
    {
      key: 'history',
      label: lang === 'bn' ? 'হিস্ট্রি' : 'Exam History',
      bg: '#22C55E',
      icon: <Bookmark className="h-4 w-4 text-white" strokeWidth={2.3} />,
      onClick: () => setActiveView('history'),
    },
    {
      key: 'gift',
      label: lang === 'bn' ? 'গিফট' : 'Gift & Promo Code',
      bg: '#F97316',
      icon: <Gift className="h-4 w-4 text-white" strokeWidth={2.2} />,
      onClick: () => setActiveView('gift'),
    },
    {
      key: 'settings',
      label: lang === 'bn' ? 'অ্যাপ সেটিংস' : 'App Settings',
      bg: '#14B8A6',
      icon: <Settings className="h-4 w-4 text-white" strokeWidth={2.2} />,
      onClick: () => setActiveView('settings'),
    },
    {
      key: 'accountInfo',
      label: lang === 'bn' ? 'অ্যাকাউন্ট ইনফো' : 'Account Info',
      bg: '#2563EB',
      icon: <UserCheck className="h-4 w-4 text-white" strokeWidth={2.2} />,
      onClick: () => setActiveView('accountInfo'),
    },
    {
      key: 'support',
      label: lang === 'bn' ? 'সাপোর্ট' : 'Support',
      bg: '#059669',
      icon: <Headphones className="h-4 w-4 text-white" strokeWidth={2.2} />,
      onClick: () => setActiveView('support'),
    },
    {
      key: 'about',
      label: lang === 'bn' ? 'আমাদের সম্পর্কে' : 'About Learnix',
      bg: '#A855F7',
      icon: <Info className="h-4 w-4 text-white" strokeWidth={2.2} />,
      onClick: () => setActiveView('about'),
    },
    {
      key: 'deleteAccount',
      label: lang === 'bn' ? 'অ্যাকাউন্ট ডিলিট' : 'Delete Account',
      bg: '#EF4444',
      icon: <Trash2 className="h-4 w-4 text-white" strokeWidth={2.2} />,
      onClick: () => setActiveView('deleteAccount'),
    },
    {
      key: 'logout',
      label: lang === 'bn' ? 'লগ আউট' : 'Sign Out',
      bg: '#64748B',
      icon: <LogOut className="h-4 w-4 text-white" strokeWidth={2.2} />,
      onClick: handleLogout,
    },
  ];

  // Account Info dynamic real items
  const cleanShortId = user.id.length > 12 ? user.id.slice(-10) : user.id;
  const accountInfoRows: Array<{
    key: string;
    label: string;
    value: string;
    copyValue: string;
    icon: React.ReactNode;
  }> = [
    {
      key: 'name',
      label: 'USER NAME',
      value: displayName,
      copyValue: displayName,
      icon: <User className="h-5 w-5 text-[#0D9488]" strokeWidth={2} />,
    },
    {
      key: 'uid',
      label: 'USER ID',
      value: cleanShortId,
      copyValue: user.id,
      icon: <Hash className="h-5 w-5 text-[#0D9488]" strokeWidth={2} />,
    },
    {
      key: 'phone',
      label: 'USER PHONE',
      value: hasPhone ? (meta.phone as string) : 'যুক্ত করা হয়নি',
      copyValue: hasPhone ? (meta.phone as string) : 'N/A',
      icon: <Phone className="h-5 w-5 text-[#0D9488]" strokeWidth={2} />,
    },
    {
      key: 'email',
      label: 'EMAIL',
      value: user.email,
      copyValue: user.email,
      icon: <Mail className="h-5 w-5 text-[#0D9488]" strokeWidth={2} />,
    },
    ...(user.googleId
      ? [
          {
            key: 'googleId',
            label: 'GOOGLE ID',
            value: user.googleId,
            copyValue: user.googleId,
            icon: <GoogleGlyph />,
          },
        ]
      : []),
    ...(hasFacebookLinked
      ? [
          {
            key: 'facebookId',
            label: 'FACEBOOK ID',
            value: meta.facebookId as string,
            copyValue: meta.facebookId as string,
            icon: <FacebookGlyph className="h-5 w-5" />,
          },
        ]
      : []),
  ];

  const surfaceBg = isDark ? 'bg-[#0B1120] text-[#F8FAFC]' : 'bg-[#F8FAFC] text-[#0F172A]';
  const cardBg = isDark
    ? 'bg-[#111827] border-slate-800 text-slate-100'
    : 'bg-white border-slate-200/90 text-[#0F172A]';
  const fieldBg = isDark
    ? 'bg-[#1A2333] border-slate-700/80 text-white placeholder-slate-400 focus:border-[#10B981] focus:bg-[#1E293B]'
    : 'bg-[#F3F4F6] border-transparent text-[#111827] placeholder-slate-400 focus:border-[#10B981] focus:bg-white';

  const subInfo = data?.subscription;
  const subTier = subInfo?.activeTier || 'STANDARD';
  const isPremiumActive = subTier === 'PREMIUM' || subTier === 'PAID_AD_FREE';

  return (
    <div className={`min-h-screen pb-16 transition-colors ${surfaceBg}`}>
      {/* Toast feedback */}
      {toast && (
        <div
          className={`fixed top-5 left-1/2 -translate-x-1/2 z-[70] flex items-center gap-2 rounded-full px-4 py-2.5 text-xs font-semibold shadow-xl ${
            isDark
              ? 'bg-emerald-950/95 text-emerald-200 border border-emerald-700/60'
              : 'bg-[#0F172A] text-white'
          }`}
        >
          <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400 shrink-0" />
          <span>{toast}</span>
        </div>
      )}

      {/* Top Navigation Header */}
      <header
        className={`sticky top-0 z-20 flex h-14 items-center justify-between px-4 max-w-3xl lg:max-w-none lg:px-[clamp(2rem,3.6vw,6rem)] mx-auto transition-colors ${
          isDark ? 'bg-[#0B1120]/95 backdrop-blur-md' : 'bg-[#F8FAFC]/95 backdrop-blur-md'
        }`}
      >
        <button
          type="button"
          onClick={handleBack}
          aria-label="Back"
          className={`inline-flex items-center gap-2 rounded-full px-3 py-2 text-sm font-semibold transition-colors cursor-pointer ${
            isDark ? 'text-slate-100 hover:bg-slate-800' : 'text-[#111827] hover:bg-slate-200/70'
          }`}
        >
          <ArrowLeft className="h-5 w-5" strokeWidth={2.1} />
          {activeView && activeView !== 'avatar' && (
            <span>{lang === 'bn' ? 'প্রোফাইলে ফিরে যাও' : 'Back to Profile'}</span>
          )}
        </button>

        <button
          type="button"
          data-lx-theme-toggle="true"
          onClick={(e) => toggleTheme(e)}
          aria-label={isDark ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
          className={`flex h-10 w-10 items-center justify-center rounded-full transition-colors cursor-pointer ${
            isDark ? 'text-slate-100 hover:bg-slate-800' : 'text-[#111827] hover:bg-slate-200/70'
          }`}
        >
          {isDark ? (
            <MoonStar className="h-[21px] w-[21px]" strokeWidth={2} />
          ) : (
            <Sun className="h-[21px] w-[21px]" strokeWidth={2} />
          )}
        </button>
      </header>

      {/* SUB-VIEW 1: 4-TAB PROFILE EDITOR (Personal, Academic, Account Linking, Change Password) */}
      {activeView === 'editProfile' && (
        <div className="max-w-3xl lg:max-w-none lg:px-[clamp(2rem,3.6vw,6rem)] mx-auto px-4 pt-2 pb-10">
          <div
            className={`rounded-2xl border shadow-[0_12px_40px_-16px_rgba(15,23,42,0.12)] overflow-hidden ${cardBg}`}
          >
            {/* 4-Tab Bar */}
            <div
              className={`flex overflow-x-auto no-scrollbar border-b px-3 sm:px-6 ${
                isDark ? 'border-slate-800 bg-[#0F172A]/60' : 'border-slate-200/80 bg-white'
              }`}
            >
              {(
                [
                  { key: 'personal', label: 'ব্যক্তিগত তথ্য' },
                  { key: 'academic', label: 'একাডেমিক তথ্য' },
                  { key: 'linking', label: 'অ্যাকাউন্ট লিঙ্কিং' },
                  { key: 'password', label: 'পাসওয়ার্ড পরিবর্তন' },
                ] as Array<{ key: EditTabKey; label: string }>
              ).map((t) => {
                const active = editTab === t.key;
                return (
                  <button
                    key={t.key}
                    type="button"
                    onClick={() => setEditTab(t.key)}
                    className={`relative whitespace-nowrap px-4 py-4 text-[14px] sm:text-[15px] font-bold transition-colors ${
                      active
                        ? isDark
                          ? 'text-emerald-400'
                          : 'text-[#0F172A]'
                        : isDark
                        ? 'text-slate-400 hover:text-slate-200'
                        : 'text-slate-500 hover:text-slate-800'
                    }`}
                  >
                    {t.label}
                    {active && (
                      <span className="absolute inset-x-2 bottom-0 h-[2.5px] rounded-full bg-[#0F766E]" />
                    )}
                  </button>
                );
              })}
            </div>

            {/* Tab Body */}
            <div className="p-5 sm:p-8">
              {editTab === 'personal' && (
                <div className="space-y-5">
                  {/* Avatar Square + Upload Button */}
                  <div className="flex flex-wrap items-center gap-5 pt-1 pb-2">
                    <div className="relative shrink-0">
                      {renderAvatarVisual(avatarPreviewUrl, 76, true)}
                    </div>

                    <div className="space-y-2">
                      <input
                        ref={fileInputRef}
                        type="file"
                        accept="image/png,image/jpeg,image/webp"
                        onChange={handlePhotoFileChange}
                        className="hidden"
                      />
                      <div className="flex flex-wrap items-center gap-2.5">
                        <button
                          type="button"
                          onClick={() => fileInputRef.current?.click()}
                          className={`inline-flex items-center gap-2 rounded-xl border px-4 py-2.5 text-[13.5px] font-bold transition-all ${
                            isDark
                              ? 'border-emerald-500/50 bg-emerald-500/10 text-emerald-300 hover:bg-emerald-500/20'
                              : 'border-[#5B9A82] bg-[#EDF7F3] text-[#0F5132] hover:bg-[#DFF2EA]'
                          }`}
                        >
                          <Upload className="h-4 w-4" strokeWidth={2.2} />
                          <span>প্রোফাইল পিকচার আপলোড করো</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => setActiveView('avatar')}
                          className={`inline-flex items-center gap-1.5 rounded-xl border px-3.5 py-2.5 text-xs font-semibold transition-colors ${
                            isDark
                              ? 'border-slate-700 bg-slate-800/80 text-slate-300 hover:bg-slate-800'
                              : 'border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100'
                          }`}
                        >
                          <Sparkles className="h-3.5 w-3.5 text-fuchsia-500" />
                          <span>অ্যাভাটার স্টুডিও</span>
                        </button>
                      </div>
                      <p className={`text-xs font-medium ${isDark ? 'text-slate-400' : 'text-slate-400'}`}>
                        PNG, JPEG Under 2MB
                      </p>
                    </div>
                  </div>

                  {/* Full Name */}
                  <div>
                    <label
                      className={`block text-[13.5px] font-semibold mb-2 ${
                        isDark ? 'text-slate-300' : 'text-[#374151]'
                      }`}
                    >
                      নাম
                    </label>
                    <input
                      type="text"
                      value={fullNameInput}
                      onChange={(e) => setFullNameInput(e.target.value)}
                      placeholder="তোমার পূর্ণ নাম লিখো"
                      className={`w-full rounded-xl border px-4 py-3.5 text-[15px] font-medium outline-none transition-all ${fieldBg}`}
                    />
                  </div>

                  {/* Date of Birth */}
                  <div>
                    <label
                      className={`block text-[13.5px] font-semibold mb-2 ${
                        isDark ? 'text-slate-300' : 'text-[#374151]'
                      }`}
                    >
                      জন্ম তারিখ
                    </label>
                    <div className="relative">
                      <input
                        type="date"
                        value={dobInput}
                        onChange={(e) => setDobInput(e.target.value)}
                        className={`w-full rounded-xl border px-4 py-3.5 text-[15px] font-medium outline-none transition-all ${fieldBg}`}
                      />
                      <Calendar
                        className={`pointer-events-none absolute right-4 top-1/2 -translate-y-1/2 h-4 w-4 ${
                          isDark ? 'text-slate-400' : 'text-slate-500'
                        }`}
                      />
                    </div>
                  </div>

                  {/* Student Gender */}
                  <div>
                    <label
                      className={`block text-[13.5px] font-semibold mb-2 ${
                        isDark ? 'text-slate-300' : 'text-[#374151]'
                      }`}
                    >
                      ছাত্র/ছাত্রী
                    </label>
                    <div className="relative">
                      <select
                        value={genderInput}
                        onChange={(e) => setGenderInput(e.target.value)}
                        className={`w-full appearance-none rounded-xl border px-4 py-3.5 pr-10 text-[15px] font-medium outline-none transition-all ${fieldBg}`}
                      >
                        {GENDER_OPTIONS.map((g) => (
                          <option key={g} value={g}>
                            {g}
                          </option>
                        ))}
                      </select>
                      <ChevronDown className="pointer-events-none absolute right-4 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
                    </div>
                  </div>
                </div>
              )}

              {editTab === 'academic' && (
                <div className="space-y-5">
                  {/* Institution Name with Clear Button */}
                  <div>
                    <label
                      className={`block text-[13.5px] font-semibold mb-2 ${
                        isDark ? 'text-slate-300' : 'text-[#374151]'
                      }`}
                    >
                      শিক্ষা প্রতিষ্ঠানের নাম
                    </label>
                    <div className="relative">
                      <input
                        type="text"
                        value={institutionInput}
                        onChange={(e) => setInstitutionInput(e.target.value)}
                        placeholder="তোমার স্কুল, কলেজ বা বিশ্ববিদ্যালয়ের নাম"
                        className={`w-full rounded-xl border px-4 py-3.5 pr-11 text-[15px] font-medium outline-none transition-all ${fieldBg}`}
                      />
                      {institutionInput && (
                        <button
                          type="button"
                          onClick={() => setInstitutionInput('')}
                          aria-label="Clear institution"
                          className={`absolute right-3 top-1/2 -translate-y-1/2 flex h-7 w-7 items-center justify-center rounded-full transition-colors ${
                            isDark
                              ? 'text-slate-400 hover:bg-slate-700 hover:text-white'
                              : 'text-slate-500 hover:bg-slate-200/80 hover:text-slate-900'
                          }`}
                        >
                          <X className="h-4 w-4" />
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Level / What to practice */}
                  <div>
                    <label
                      className={`block text-[13.5px] font-semibold mb-2 ${
                        isDark ? 'text-slate-300' : 'text-[#374151]'
                      }`}
                    >
                      কী নিয়ে চর্চা করতে চাও?
                    </label>
                    <div className="relative">
                      <select
                        value={levelInput}
                        onChange={(e) => setLevelInput(e.target.value)}
                        className={`w-full appearance-none rounded-xl border px-4 py-3.5 pr-10 text-[15px] font-medium outline-none transition-all ${fieldBg}`}
                      >
                        {LEVEL_OPTIONS.map((lv) => (
                          <option key={lv} value={lv}>
                            {lv}
                          </option>
                        ))}
                      </select>
                      <ChevronDown className="pointer-events-none absolute right-4 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
                    </div>
                  </div>

                  {/* Group / Department */}
                  <div>
                    <label
                      className={`block text-[13.5px] font-semibold mb-2 ${
                        isDark ? 'text-slate-300' : 'text-[#374151]'
                      }`}
                    >
                      বিভাগ
                    </label>
                    <div className="relative">
                      <select
                        value={groupInput}
                        onChange={(e) => setGroupInput(e.target.value)}
                        className={`w-full appearance-none rounded-xl border px-4 py-3.5 pr-10 text-[15px] font-medium outline-none transition-all ${fieldBg}`}
                      >
                        {GROUP_OPTIONS.map((gr) => (
                          <option key={gr} value={gr}>
                            {gr}
                          </option>
                        ))}
                      </select>
                      <ChevronDown className="pointer-events-none absolute right-4 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
                    </div>
                  </div>

                  {/* Batch */}
                  <div>
                    <label
                      className={`block text-[13.5px] font-semibold mb-2 ${
                        isDark ? 'text-slate-300' : 'text-[#374151]'
                      }`}
                    >
                      ব্যাচ
                    </label>
                    <div className="relative">
                      <select
                        value={batchInput}
                        onChange={(e) => setBatchInput(e.target.value)}
                        className={`w-full appearance-none rounded-xl border px-4 py-3.5 pr-10 text-[15px] font-medium outline-none transition-all ${fieldBg}`}
                      >
                        {BATCH_OPTIONS.map((b) => (
                          <option key={b} value={b}>
                            {b}
                          </option>
                        ))}
                      </select>
                      <ChevronDown className="pointer-events-none absolute right-4 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
                    </div>
                  </div>
                </div>
              )}

              {editTab === 'linking' && (
                <div className="space-y-5">
                  {/* Phone */}
                  <div>
                    <label
                      className={`block text-[13.5px] font-semibold mb-2 ${
                        isDark ? 'text-slate-300' : 'text-[#374151]'
                      }`}
                    >
                      Phone
                    </label>
                    <div className="relative">
                      <input
                        type="tel"
                        value={phoneInput}
                        onChange={(e) => setPhoneInput(e.target.value)}
                        placeholder="01XXXXXXXXX"
                        className={`w-full rounded-xl border px-4 py-3.5 pr-11 text-[15px] font-medium outline-none transition-all ${fieldBg}`}
                      />
                      {phoneInput.trim().length >= 10 && (
                        <span className="absolute right-3.5 top-1/2 -translate-y-1/2 flex h-5 w-5 items-center justify-center rounded-full bg-[#046C4E] text-white">
                          <Check className="h-3 w-3" strokeWidth={3} />
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Email (Verified Read-only) */}
                  <div>
                    <label
                      className={`block text-[13.5px] font-semibold mb-2 ${
                        isDark ? 'text-slate-300' : 'text-[#374151]'
                      }`}
                    >
                      Email
                    </label>
                    <div className="relative">
                      <input
                        type="email"
                        value={user.email}
                        readOnly
                        className={`w-full rounded-xl border px-4 py-3.5 pr-11 text-[15px] font-medium outline-none cursor-default opacity-90 ${fieldBg}`}
                      />
                      <span className="absolute right-3.5 top-1/2 -translate-y-1/2 flex h-5 w-5 items-center justify-center rounded-full bg-[#046C4E] text-white">
                        <Check className="h-3 w-3" strokeWidth={3} />
                      </span>
                    </div>
                  </div>

                  {/* Link Account Pills Row */}
                  <div className="pt-2">
                    <div className="flex items-center justify-between gap-3 py-2">
                      <span
                        className={`text-[16px] font-extrabold ${
                          isDark ? 'text-white' : 'text-[#111827]'
                        }`}
                      >
                        লিংক অ্যাকাউন্ট
                      </span>

                      <div className="flex items-center gap-2.5">
                        {/* Facebook Pill */}
                        <button
                          type="button"
                          onClick={() => setShowFbInput((s) => !s)}
                          title="Link Facebook ID"
                          className={`inline-flex items-center gap-2 rounded-full border px-4 py-2 transition-all ${
                            isDark
                              ? 'border-slate-700 bg-[#1A2333] hover:border-slate-500'
                              : 'border-slate-300 bg-white hover:border-slate-400 shadow-[0_1px_2px_rgba(0,0,0,0.04)]'
                          }`}
                        >
                          <FacebookGlyph />
                          {facebookIdInput.trim().length >= 4 ? (
                            <Check className="h-4 w-4 text-[#046C4E]" strokeWidth={3} />
                          ) : (
                            <span className="text-[11px] font-bold text-slate-400">+</span>
                          )}
                        </button>

                        {/* Google Pill */}
                        <div
                          className={`inline-flex items-center gap-2 rounded-full border px-4 py-2 ${
                            isDark
                              ? 'border-slate-700 bg-[#1A2333]'
                              : 'border-slate-300 bg-white shadow-[0_1px_2px_rgba(0,0,0,0.04)]'
                          }`}
                        >
                          <GoogleGlyph />
                          {isGoogleLinked && (
                            <Check className="h-4 w-4 text-[#046C4E]" strokeWidth={3} />
                          )}
                        </div>
                      </div>
                    </div>

                    {(showFbInput || facebookIdInput.trim().length > 0) && (
                      <div className="mt-3">
                        <label
                          className={`block text-xs font-semibold mb-1.5 ${
                            isDark ? 'text-slate-400' : 'text-slate-500'
                          }`}
                        >
                          Facebook ID / Profile Link (ঐচ্ছিক)
                        </label>
                        <input
                          type="text"
                          value={facebookIdInput}
                          onChange={(e) => setFacebookIdInput(e.target.value)}
                          placeholder="তোমার Facebook ID বা ইউজারনেম"
                          className={`w-full rounded-xl border px-4 py-3 text-sm font-medium outline-none transition-all ${fieldBg}`}
                        />
                      </div>
                    )}
                  </div>
                </div>
              )}

              {editTab === 'password' && (
                <div className="space-y-5">
                  <p
                    className={`text-[13.5px] font-medium ${
                      isDark ? 'text-slate-400' : 'text-[#4B5563]'
                    }`}
                  >
                    পরিবর্তন করতে না চাইলে খালি রাখো
                  </p>

                  {/* New Password */}
                  <div>
                    <label
                      className={`block text-[13.5px] font-semibold mb-2 ${
                        isDark ? 'text-slate-300' : 'text-[#374151]'
                      }`}
                    >
                      New Password
                    </label>
                    <div className="relative">
                      <input
                        type={showNewPass ? 'text' : 'password'}
                        value={newPasswordInput}
                        onChange={(e) => setNewPasswordInput(e.target.value)}
                        autoComplete="new-password"
                        placeholder="••••••••"
                        className={`w-full rounded-xl border px-4 py-3.5 pr-11 text-[15px] font-medium outline-none transition-all ${fieldBg}`}
                      />
                      <button
                        type="button"
                        onClick={() => setShowNewPass((v) => !v)}
                        aria-label="Toggle new password visibility"
                        className="absolute right-3.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                      >
                        {showNewPass ? <EyeOff className="h-5 w-5" /> : <Eye className="h-5 w-5" />}
                      </button>
                    </div>
                  </div>

                  {/* Confirm New Password */}
                  <div>
                    <label
                      className={`block text-[13.5px] font-semibold mb-2 ${
                        isDark ? 'text-slate-300' : 'text-[#374151]'
                      }`}
                    >
                      Confirm New Password
                    </label>
                    <div className="relative">
                      <input
                        type={showConfirmPass ? 'text' : 'password'}
                        value={confirmPasswordInput}
                        onChange={(e) => setConfirmPasswordInput(e.target.value)}
                        autoComplete="new-password"
                        placeholder="••••••••"
                        className={`w-full rounded-xl border px-4 py-3.5 pr-11 text-[15px] font-medium outline-none transition-all ${fieldBg}`}
                      />
                      <button
                        type="button"
                        onClick={() => setShowConfirmPass((v) => !v)}
                        aria-label="Toggle confirm password visibility"
                        className="absolute right-3.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                      >
                        {showConfirmPass ? (
                          <EyeOff className="h-5 w-5" />
                        ) : (
                          <Eye className="h-5 w-5" />
                        )}
                      </button>
                    </div>
                  </div>
                </div>
              )}
            </div>

            {/* Sticky Footer Confirm CTA */}
            <div
              className={`border-t px-5 sm:px-8 py-4 ${
                isDark ? 'border-slate-800 bg-[#0F172A]/50' : 'border-slate-100 bg-white'
              }`}
            >
              <button
                type="button"
                disabled={saving}
                onClick={handleConfirmProfile}
                className="w-full rounded-xl bg-gradient-to-r from-[#4E9278] via-[#3E866C] to-[#2F765D] py-3.5 text-[15px] font-bold text-white shadow-md shadow-emerald-900/15 hover:brightness-105 active:scale-[0.995] transition-all disabled:opacity-60"
              >
                {saving ? 'সংরক্ষণ হচ্ছে...' : 'কনফার্ম করো'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* SUB-VIEW 2: SUBSCRIPTION & HISTORY (Image 5 Premium+ Neon Royal Card) */}
      {activeView === 'subscription' && (
        <div className="max-w-3xl lg:max-w-none lg:px-[clamp(2rem,3.6vw,6rem)] mx-auto px-4 pt-2 pb-10">
          <div
            className={`rounded-2xl border p-5 sm:p-8 shadow-[0_12px_40px_-16px_rgba(15,23,42,0.12)] space-y-7 ${cardBg}`}
          >
            {/* Top Royal Purple-Magenta Gradient Card */}
            <div
              className="relative overflow-hidden rounded-2xl border-2 border-[#EC4899]/80 p-6 sm:p-7 text-white shadow-[0_16px_40px_-12px_rgba(168,16,121,0.5)]"
              style={{
                background:
                  'linear-gradient(128deg, #3B0356 0%, #6D087B 42%, #4A046E 74%, #260146 100%)',
              }}
            >
              <div
                className="pointer-events-none absolute -right-12 -top-12 h-48 w-48 rounded-full opacity-30 blur-2xl"
                style={{ background: 'radial-gradient(circle, #F472B6 0%, transparent 70%)' }}
              />

              <div className="relative flex flex-wrap items-center justify-between gap-3">
                <PremiumBadgePill plus={isPremiumActive} />

                <div className="text-right">
                  {isPremiumActive ? (
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-white/15 px-3.5 py-1 text-xs sm:text-sm font-extrabold text-white backdrop-blur-sm">
                      <CheckCircle2 className="h-4 w-4 text-emerald-300" />
                      প্রিমিয়াম অ্যাক্টিভ
                    </span>
                  ) : (
                    <span className="inline-flex items-center rounded-full bg-white/15 px-3.5 py-1 text-xs sm:text-sm font-bold text-white/90">
                      স্ট্যান্ডার্ড অ্যাক্সেস
                    </span>
                  )}
                </div>
              </div>

              <div className="relative mt-5 space-y-1.5">
                <h2 className="text-xl sm:text-2xl font-extrabold tracking-tight text-white">
                  {batchLabel} · {subInfo?.planTitle || (isPremiumActive ? 'Premium Plus' : 'Standard Plan')}
                </h2>
                {subInfo?.dateISO && (
                  <p className="text-[15px] font-bold text-[#FF4DB8]">
                    {formatBnDate(subInfo.dateISO)}
                  </p>
                )}
              </div>

              <div className="relative mt-5 flex flex-wrap items-center gap-x-6 gap-y-2 text-[13.5px] sm:text-[14.5px] font-semibold text-white/95">
                <span className="inline-flex items-center gap-2">
                  <span className="h-1.5 w-1.5 rounded-full bg-white" />
                  আনলিমিটেড পরীক্ষা ও প্র্যাকটিসের সুযোগ
                </span>
                <span className="inline-flex items-center gap-2">
                  <span className="h-1.5 w-1.5 rounded-full bg-white" />
                  লাইভ ও রেকর্ডেড ক্লাস
                </span>
              </div>

              {!isPremiumActive && (
                <div className="relative mt-5 pt-4 border-t border-white/15 flex items-center justify-between gap-3">
                  <span className="text-xs text-white/80">
                    সব HD ক্লাস, নোট ও প্রিমিয়াম মডেল টেস্ট আনলক করতে কোর্সে এনরোল করো
                  </span>
                  <button
                    type="button"
                    onClick={() => navigate('/courses')}
                    className="shrink-0 rounded-xl bg-white px-4 py-2 text-xs font-extrabold text-[#581C87] shadow-sm hover:bg-fuchsia-50 transition-colors"
                  >
                    কোর্স দেখো
                  </button>
                </div>
              )}
            </div>

            {/* Subscription History */}
            <div className="space-y-4">
              <h3
                className={`text-[16px] font-extrabold ${
                  isDark ? 'text-white' : 'text-[#111827]'
                }`}
              >
                সাবস্ক্রিপশন হিস্ট্রি
              </h3>

              {subInfo?.history && subInfo.history.length > 0 ? (
                <div className="space-y-5 pt-1">
                  {subInfo.history.map((item) => (
                    <div
                      key={item.id}
                      onClick={() => navigate(`/courses/${item.courseSlug}`)}
                      className={`relative cursor-pointer rounded-2xl border px-5 pt-6 pb-4 transition-all ${
                        isDark
                          ? 'border-slate-700/90 bg-[#161F30] hover:border-fuchsia-500/50'
                          : 'border-slate-200 bg-white hover:border-fuchsia-300 hover:shadow-md'
                      }`}
                    >
                      <div className="absolute -top-3 left-5">
                        <PremiumBadgePill plus={item.badge === 'PREMIUM+'} small />
                      </div>

                      <div className="flex items-start justify-between gap-4">
                        <div className="min-w-0">
                          <p
                            className={`text-[15.5px] font-extrabold truncate ${
                              isDark ? 'text-white' : 'text-[#111827]'
                            }`}
                          >
                            {item.title}
                          </p>
                          <p
                            className={`mt-1.5 text-[13px] font-medium ${
                              isDark ? 'text-slate-400' : 'text-[#64748B]'
                            }`}
                          >
                            ক্রয়ের তারিখ - {formatBnDate(item.purchasedAt, true)}
                          </p>
                        </div>

                        <div className="text-right shrink-0">
                          <p
                            className={`text-[15.5px] font-extrabold ${
                              isDark ? 'text-white' : 'text-[#111827]'
                            }`}
                          >
                            {formatBnTaka(item.amountTaka)}
                          </p>
                          <p
                            className={`mt-1.5 text-[13px] font-mono ${
                              isDark ? 'text-slate-400' : 'text-[#64748B]'
                            }`}
                          >
                            {item.orderRef}
                          </p>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              ) : data?.enrolledCourses && data.enrolledCourses.length > 0 ? (
                <div className="space-y-4 pt-1">
                  {data.enrolledCourses.map((c) => (
                    <div
                      key={c.enrollmentId}
                      onClick={() => navigate(`/courses/${c.slug}`)}
                      className={`relative cursor-pointer rounded-2xl border px-5 pt-6 pb-4 transition-all ${
                        isDark
                          ? 'border-slate-700/90 bg-[#161F30] hover:border-indigo-500/50'
                          : 'border-slate-200 bg-white hover:border-indigo-300 hover:shadow-md'
                      }`}
                    >
                      <div className="absolute -top-3 left-5">
                        <PremiumBadgePill plus={c.enrollmentTier === 'PREMIUM' || c.enrollmentTier === 'PAID_AD_FREE'} small />
                      </div>
                      <div className="flex items-center justify-between gap-4">
                        <div className="min-w-0">
                          <p
                            className={`text-[15.5px] font-extrabold truncate ${
                              isDark ? 'text-white' : 'text-[#111827]'
                            }`}
                          >
                            {c.title}
                          </p>
                          <p
                            className={`mt-1 text-[13px] ${
                              isDark ? 'text-slate-400' : 'text-[#64748B]'
                            }`}
                          >
                            {toBnDigits(c.completedLessons)}/{toBnDigits(c.totalLessons)} লেসন সম্পন্ন
                          </p>
                        </div>
                        <span className="text-sm font-extrabold text-emerald-500 shrink-0">
                          {toBnDigits(Math.round(c.progressPercent))}%
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <div
                  className={`rounded-2xl border border-dashed p-8 text-center space-y-3 ${
                    isDark ? 'border-slate-700 bg-[#0F172A]/50' : 'border-slate-200 bg-slate-50/70'
                  }`}
                >
                  <BookOpen className="h-9 w-9 mx-auto text-slate-400" />
                  <p className={`text-sm font-medium ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                    এখনো কোনো সাবস্ক্রিপশন বা পেমেন্ট হিস্ট্রি নেই।
                  </p>
                  <button
                    type="button"
                    onClick={() => navigate('/courses')}
                    className="rounded-xl bg-[#1570EF] px-5 py-2.5 text-xs font-bold text-white hover:bg-[#1D4ED8] transition-colors"
                  >
                    কোর্সসমূহ দেখো
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* SUB-VIEW 3: APP SETTINGS (Image 6: Language, Sound Switch, Correct/Wrong Answer Sound) */}
      {activeView === 'settings' && (
        <div className="max-w-3xl lg:max-w-none lg:px-[clamp(2rem,3.6vw,6rem)] mx-auto px-4 pt-2 pb-10">
          <div
            className={`rounded-2xl border shadow-[0_12px_40px_-16px_rgba(15,23,42,0.12)] overflow-hidden ${cardBg}`}
          >
            <div
              className={`px-6 sm:px-8 py-5 border-b ${
                isDark ? 'border-slate-800' : 'border-slate-100'
              }`}
            >
              <h2 className={`text-[19px] font-extrabold ${isDark ? 'text-white' : 'text-[#111827]'}`}>
                অ্যাপ সেটিংস
              </h2>
            </div>

            <div className={`divide-y ${isDark ? 'divide-slate-800/90' : 'divide-slate-100'}`}>
              {/* Row 1: Language */}
              <div className="flex items-center justify-between gap-4 px-6 sm:px-8 py-5">
                <div>
                  <p
                    className={`text-[15.5px] font-extrabold ${
                      isDark ? 'text-white' : 'text-[#111827]'
                    }`}
                  >
                    ভাষা
                  </p>
                  <p
                    className={`mt-1 text-[13.5px] ${
                      isDark ? 'text-slate-400' : 'text-[#64748B]'
                    }`}
                  >
                    অ্যাপের ভাষা পরিবর্তন করো।
                  </p>
                </div>

                <div className="relative shrink-0">
                  <select
                    value={lang}
                    onChange={(e) => setLang(e.target.value === 'bn' ? 'bn' : 'en')}
                    className={`appearance-none rounded-xl border px-4 py-2.5 pr-9 text-[14px] font-bold outline-none transition-colors ${
                      isDark
                        ? 'border-slate-700 bg-[#1A2333] text-white'
                        : 'border-slate-200 bg-[#F3F4F6] text-[#111827]'
                    }`}
                  >
                    <option value="bn">বাংলা</option>
                    <option value="en">English</option>
                  </select>
                  <ChevronDown className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
                </div>
              </div>

              {/* Row 2: Sound Toggle */}
              <div className="flex items-center justify-between gap-4 px-6 sm:px-8 py-5">
                <div>
                  <p
                    className={`text-[15.5px] font-extrabold ${
                      isDark ? 'text-white' : 'text-[#111827]'
                    }`}
                  >
                    সাউন্ড
                  </p>
                  <p
                    className={`mt-1 text-[13.5px] ${
                      isDark ? 'text-slate-400' : 'text-[#64748B]'
                    }`}
                  >
                    অ্যাপ এর সাউন্ড এফেক্টস চালু বা বন্ধ করো।
                  </p>
                </div>

                <div className="flex items-center gap-3 shrink-0">
                  <span
                    className={`text-[13.5px] font-bold ${
                      isDark ? 'text-slate-300' : 'text-[#374151]'
                    }`}
                  >
                    {soundPrefs.enabled ? 'চালু' : 'বন্ধ'}
                  </span>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={soundPrefs.enabled}
                    onClick={() => {
                      const nextEnabled = !soundPrefs.enabled;
                      updateSoundPrefs({ enabled: nextEnabled });
                      if (nextEnabled) playCorrectSound(soundPrefs.correctSound);
                    }}
                    className={`relative inline-flex h-7 w-12 shrink-0 cursor-pointer rounded-full transition-colors duration-200 ${
                      soundPrefs.enabled
                        ? 'bg-[#046C4E]'
                        : isDark
                        ? 'bg-slate-700'
                        : 'bg-slate-300'
                    }`}
                  >
                    <span
                      className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow-md transition-transform duration-200 mt-1 ${
                        soundPrefs.enabled ? 'translate-x-6' : 'translate-x-1'
                      }`}
                    />
                  </button>
                </div>
              </div>

              {/* Row 3: Correct Answer Sound */}
              <div className="px-6 sm:px-8 py-5 space-y-3">
                <div>
                  <p
                    className={`text-[15px] font-extrabold ${
                      isDark ? 'text-white' : 'text-[#111827]'
                    }`}
                  >
                    সঠিক উত্তরের শব্দ
                  </p>
                  <p
                    className={`mt-1 text-[13.5px] ${
                      isDark ? 'text-slate-400' : 'text-[#64748B]'
                    }`}
                  >
                    সঠিক উত্তর দিলে যে ইফেক্ট শোনা যাবে।
                  </p>
                </div>

                <div className="relative">
                  <select
                    value={soundPrefs.correctSound}
                    onChange={(e) => {
                      const preset = e.target.value as SoundPreset;
                      updateSoundPrefs({ correctSound: preset });
                      if (preset !== 'Off') playCorrectSound(preset);
                    }}
                    className={`w-full appearance-none rounded-xl border px-4 py-3.5 pr-10 text-[15px] font-semibold outline-none transition-all ${fieldBg}`}
                  >
                    {SOUND_PRESET_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                  <ChevronDown className="pointer-events-none absolute right-4 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
                </div>
              </div>

              {/* Row 4: Wrong Answer Sound */}
              <div className="px-6 sm:px-8 py-5 space-y-3">
                <div>
                  <p
                    className={`text-[15px] font-extrabold ${
                      isDark ? 'text-white' : 'text-[#111827]'
                    }`}
                  >
                    ভুল উত্তরের শব্দ
                  </p>
                  <p
                    className={`mt-1 text-[13.5px] ${
                      isDark ? 'text-slate-400' : 'text-[#64748B]'
                    }`}
                  >
                    ভুল উত্তর দিলে যে ইফেক্ট শোনা যাবে।
                  </p>
                </div>

                <div className="relative">
                  <select
                    value={soundPrefs.wrongSound}
                    onChange={(e) => {
                      const preset = e.target.value as SoundPreset;
                      updateSoundPrefs({ wrongSound: preset });
                      if (preset !== 'Off') playWrongSound(preset);
                    }}
                    className={`w-full appearance-none rounded-xl border px-4 py-3.5 pr-10 text-[15px] font-semibold outline-none transition-all ${fieldBg}`}
                  >
                    {SOUND_PRESET_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                  <ChevronDown className="pointer-events-none absolute right-4 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* SUB-VIEW 4: ACCOUNT INFO (Image 7: Per-row Copy + Copy All Info) */}
      {activeView === 'accountInfo' && (
        <div className="max-w-2xl lg:max-w-none lg:px-[clamp(2rem,3.6vw,6rem)] mx-auto px-4 pt-3 pb-10">
          <div className="text-center mb-6">
            <h2
              className={`text-[22px] font-extrabold tracking-tight ${
                isDark ? 'text-white' : 'text-[#111827]'
              }`}
            >
              অ্যাকাউন্ট ইনফো
            </h2>
            <p
              className={`mt-1.5 text-[13.5px] font-medium ${
                isDark ? 'text-slate-400' : 'text-[#64748B]'
              }`}
            >
              সাপোর্টে যোগাযোগ করার সময় এই তথ্যগুলো কাজে লাগবে
            </p>
          </div>

          <div
            className={`rounded-2xl border shadow-[0_12px_36px_-16px_rgba(15,23,42,0.1)] overflow-hidden divide-y ${
              isDark
                ? 'border-slate-800 bg-[#111827] divide-slate-800/90'
                : 'border-slate-200/90 bg-white divide-slate-100'
            }`}
          >
            {accountInfoRows.map((row) => {
              const isCopied = copiedKey === row.key;
              return (
                <div
                  key={row.key}
                  className="flex items-center justify-between gap-3.5 px-5 sm:px-6 py-4"
                >
                  <div className="flex items-center gap-4 min-w-0">
                    <div
                      className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl ${
                        isDark ? 'bg-[#0F2D2A]' : 'bg-[#E6F7F3]'
                      }`}
                    >
                      {row.icon}
                    </div>
                    <div className="min-w-0">
                      <p
                        className={`text-[11.5px] font-bold tracking-wider uppercase ${
                          isDark ? 'text-slate-400' : 'text-[#64748B]'
                        }`}
                      >
                        {row.label}
                      </p>
                      <p
                        className={`mt-0.5 text-[15.5px] font-extrabold truncate ${
                          isDark ? 'text-white' : 'text-[#0F172A]'
                        }`}
                      >
                        {row.value}
                      </p>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => handleCopyText(row.key, row.copyValue, `${row.label} কপি হয়েছে`)}
                    aria-label={`Copy ${row.label}`}
                    className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl transition-colors ${
                      isCopied
                        ? 'bg-emerald-500/15 text-emerald-500'
                        : isDark
                        ? 'text-slate-400 hover:bg-slate-800 hover:text-white'
                        : 'text-slate-400 hover:bg-slate-100 hover:text-slate-700'
                    }`}
                  >
                    {isCopied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
                  </button>
                </div>
              );
            })}
          </div>

          <button
            type="button"
            onClick={() => {
              const allSummary = accountInfoRows
                .map((r) => `${r.label}: ${r.copyValue}`)
                .join('\n');
              void handleCopyText('all', allSummary, 'সব তথ্য ক্লিপবোর্ডে কপি হয়েছে!');
            }}
            className="mt-6 w-full inline-flex items-center justify-center gap-2.5 rounded-xl bg-[#046C4E] border-b-4 border-[#024632] py-3.5 text-[15px] font-extrabold text-white shadow-lg shadow-emerald-900/20 hover:bg-[#057A58] active:translate-y-[1px] transition-all"
          >
            {copiedKey === 'all' ? (
              <Check className="h-4 w-4" strokeWidth={2.6} />
            ) : (
              <Copy className="h-4 w-4" strokeWidth={2.3} />
            )}
            <span>সব তথ্য কপি করো</span>
          </button>
        </div>
      )}

      {/* SUB-VIEW: WALLET BALANCE (bKash / Nagad) & REFER +৳50 */}
      {activeView === 'wallet' && (
        <WalletReferralSubView
          isDark={isDark}
          lang={lang}
          initialSection={walletInitialSection}
          defaultPhone={hasPhone ? (meta.phone as string) : ''}
          onToast={showToast}
          onBalanceChanged={() => {
            apiFetch<DashboardData>('/student/dashboard')
              .then((dash) => setData(dash))
              .catch(() => {});
          }}
        />
      )}

      {/* MAIN PROFILE HUB VIEW */}
      {(!activeView ||
        activeView === 'avatar' ||
        activeView === 'history' ||
        activeView === 'gift' ||
        activeView === 'support' ||
        activeView === 'about' ||
        activeView === 'deleteAccount' ||
        activeView === 'widget') && (
        <div className="max-w-2xl mx-auto lg:max-w-none lg:px-[clamp(2rem,3.6vw,6rem)] lg:grid lg:grid-cols-12 lg:gap-8 2xl:gap-12 lg:items-start lg:pt-3">
          {/* Left Widescreen Profile Identity Column (Mobile stays seamless 1-column stack) */}
          <div className="lg:col-span-5">
            {/* Centered Avatar + Name + Batch Pill */}
            <section
              className={`flex flex-col items-center px-5 pt-2 pb-6 lg:rounded-3xl lg:border lg:p-7 ${
                isDark
                  ? 'lg:border-slate-800 lg:bg-[#111827]'
                  : 'lg:border-slate-200/90 lg:bg-white lg:shadow-xs'
              }`}
            >
            <button
              type="button"
              onClick={() => openEditProfile('personal')}
              className="relative group transition-transform active:scale-95"
              aria-label="Edit profile picture"
            >
              {renderAvatarVisual(user.avatarUrl, 96, false)}
              <span className="absolute bottom-0 right-0 flex h-7 w-7 items-center justify-center rounded-full border-2 border-white bg-[#046C4E] text-white shadow-md">
                <Pencil className="h-3.5 w-3.5" />
              </span>
            </button>

            <h1
              className={`mt-4 text-[22px] font-extrabold tracking-tight text-center ${
                isDark ? 'text-white' : 'text-[#111827]'
              }`}
            >
              {displayName}
            </h1>

            <div className="mt-2.5 flex flex-wrap items-center justify-center gap-2">
              <button
                type="button"
                onClick={() => openEditProfile('academic')}
                className={`rounded-full px-4 py-1 text-[13px] font-bold transition-colors ${
                  isDark
                    ? 'bg-pink-500/15 text-pink-300 border border-pink-500/30 hover:bg-pink-500/25'
                    : 'bg-[#FCE8EE] text-[#9D2848] hover:bg-[#FAD7E2]'
                }`}
              >
                {batchLabel}
              </button>
              {meta.institution && (
                <span
                  className={`rounded-full px-3.5 py-1 text-[12px] font-semibold ${
                    isDark
                      ? 'bg-slate-800 text-slate-300 border border-slate-700'
                      : 'bg-slate-100 text-slate-600'
                  }`}
                >
                  {meta.institution}
                </span>
              )}
            </div>
          </section>

          {/* Wallet Balance (bKash / Nagad) & Refer +50 TK Quick Strip */}
          <section className="px-4 lg:px-0 lg:mt-4 pb-3">
            <WalletProfileQuickCard
              isDark={isDark}
              lang={lang}
              balanceTk={data?.wallet?.balanceTk ?? 0}
              referralCode={data?.wallet?.referralCode || ''}
              onOpenWallet={(sec) => {
                setWalletInitialSection(sec);
                setActiveView('wallet');
              }}
              onToast={showToast}
            />
          </section>

          </div>

          {/* Right Widescreen Actions & Menu Column */}
          <div className="lg:col-span-7">
            {/* Highlight Banner Cards */}
            <section className="space-y-3 lg:space-y-0 lg:grid lg:grid-cols-2 lg:gap-3.5 px-4 lg:px-0 pb-5">
            <button
              type="button"
              onClick={() => setActiveView('widget')}
              className={`w-full flex items-center gap-3.5 rounded-2xl border px-4 py-4 text-left transition-all ${
                isDark
                  ? 'border-slate-800 bg-[#111827] hover:bg-[#192234]'
                  : 'border-slate-200/90 bg-white hover:bg-slate-50 shadow-sm'
              }`}
            >
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-[#F97316] to-[#EA580C] text-white shadow-sm">
                <LayoutGrid className="h-5 w-5" strokeWidth={2.2} />
              </div>
              <div className="flex-1 min-w-0">
                <p
                  className={`text-[15px] font-extrabold leading-snug ${
                    isDark ? 'text-white' : 'text-[#111827]'
                  }`}
                >
                  হোম স্ক্রিনে স্ট্রিক উইজেট যোগ করো!
                </p>
                <p
                  className={`mt-0.5 text-[13px] leading-relaxed ${
                    isDark ? 'text-slate-400' : 'text-[#64748B]'
                  }`}
                >
                  প্রতিদিন অনুশীলনে তোমার ডেইলি স্ট্রিক ধরে রাখো
                </p>
              </div>
              <ChevronRight className="h-5 w-5 shrink-0 text-[#F97316]" strokeWidth={2.2} />
            </button>

            <button
              type="button"
              onClick={() => openEditProfile(hasPhone && meta.institution ? 'academic' : 'personal')}
              className={`w-full flex items-center gap-3.5 rounded-2xl border px-4 py-4 text-left transition-all ${
                isDark
                  ? 'border-slate-800 bg-[#111827] hover:bg-[#192234]'
                  : 'border-slate-200/90 bg-white hover:bg-slate-50 shadow-sm'
              }`}
            >
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-[#9333EA] to-[#7E22CE] text-white shadow-sm">
                <UserPlus className="h-5 w-5" strokeWidth={2.2} />
              </div>
              <div className="flex-1 min-w-0">
                <p
                  className={`text-[15px] font-extrabold leading-snug ${
                    isDark ? 'text-white' : 'text-[#111827]'
                  }`}
                >
                  {hasPhone && meta.institution
                    ? 'প্রোফাইল কমপ্লিট হয়েছে'
                    : 'প্রোফাইল সম্পূর্ণ করো'}
                </p>
                <p
                  className={`mt-0.5 text-[13px] leading-relaxed ${
                    isDark ? 'text-slate-400' : 'text-[#64748B]'
                  }`}
                >
                  ব্যক্তিগত ও একাডেমিক তথ্য আপডেট করে তোমার ব্যাচের সাথে যুক্ত থাকো
                </p>
              </div>
              <ChevronRight className="h-5 w-5 shrink-0 text-[#9333EA]" strokeWidth={2.2} />
            </button>
          </section>

          {/* Link Account Quick Strip */}
          <div className="px-4 lg:px-0 pb-4">
            <button
              type="button"
              onClick={() => openEditProfile('linking')}
              className={`w-full flex items-center justify-between rounded-2xl border px-4 py-3.5 transition-colors ${
                isDark
                  ? 'border-slate-800 bg-[#111827] hover:bg-[#192234]'
                  : 'border-slate-200/90 bg-white hover:bg-slate-50 shadow-sm'
              }`}
            >
              <span
                className={`text-[16px] font-extrabold ${
                  isDark ? 'text-white' : 'text-[#111827]'
                }`}
              >
                লিংক অ্যাকাউন্ট
              </span>
              <div className="flex items-center gap-2">
                {hasFacebookLinked && (
                  <span
                    className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 ${
                      isDark ? 'border-slate-700 bg-[#1A2333]' : 'border-slate-200 bg-slate-50'
                    }`}
                  >
                    <FacebookGlyph className="h-4 w-4" />
                    <Check className="h-3.5 w-3.5 text-[#16A34A]" strokeWidth={3} />
                  </span>
                )}
                <span
                  className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 ${
                    isDark ? 'border-slate-700 bg-[#1A2333]' : 'border-slate-200 bg-slate-50'
                  }`}
                >
                  <GoogleGlyph />
                  {isGoogleLinked && (
                    <Check className="h-3.5 w-3.5 text-[#16A34A]" strokeWidth={3} />
                  )}
                </span>
              </div>
            </button>
          </div>

          {/* Streamlined Premium Menu Card */}
          <div className="px-4 lg:px-0">
            <section
              className={`rounded-2xl border overflow-hidden divide-y shadow-sm ${
                isDark
                  ? 'border-slate-800 bg-[#111827] divide-slate-800/80'
                  : 'border-slate-200/90 bg-white divide-slate-100'
              }`}
            >
              {menuRows.map((row) => (
                <button
                  key={row.key}
                  type="button"
                  onClick={row.onClick}
                  className={`w-full flex items-center gap-3.5 px-4 py-3.5 transition-colors text-left ${
                    isDark
                      ? 'hover:bg-[#192234] active:bg-[#1E293B]'
                      : 'hover:bg-[#F8FAFC] active:bg-[#F1F5F9]'
                  }`}
                >
                  <div
                    className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[11px] shadow-sm"
                    style={{ backgroundColor: row.bg }}
                  >
                    {row.icon}
                  </div>

                  <span
                    className={`flex-1 text-[15.5px] font-semibold truncate ${
                      isDark ? 'text-slate-100' : 'text-[#111827]'
                    }`}
                  >
                    {row.label}
                  </span>

                  {row.badge && (
                    <span
                      className={`rounded-full px-3 py-0.5 text-[11.5px] font-bold shrink-0 ${
                        row.badge === 'PREMIUM+'
                          ? 'bg-gradient-to-r from-[#581C87] to-[#A21CAF] text-white'
                          : isDark
                          ? 'border border-emerald-500/40 bg-emerald-500/10 text-emerald-300'
                          : 'border border-dashed border-[#4ADE80] bg-[#F0FDF4] text-[#166534]'
                      }`}
                    >
                      {row.badge}
                    </span>
                  )}

                  <ChevronRight className="h-4 w-4 shrink-0 text-[#9CA3AF]" strokeWidth={2.2} />
                </button>
              ))}
            </section>
          </div>

          {/* Footer Copyright Strip */}
          <footer className="mt-6 px-4 lg:px-0 py-5 text-center lg:text-left">
            <p className={`text-[13px] font-medium ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
              Learnix EdTech · v1.0.53 · © 2026 All rights reserved.
            </p>
          </footer>
          </div>
        </div>
      )}

      {/* Fullscreen Avatar Studio */}
      {activeView === 'avatar' && (
        <AvatarEditorModal
          initialConfig={parseAvatarConfig(user.avatarUrl)}
          saving={saving}
          onClose={() => setActiveView(null)}
          onConfirm={handleSaveAvatar}
        />
      )}

      {/* Compact Modals for History, Gift, Support, About, Widget, Delete Account */}
      {(activeView === 'history' ||
        activeView === 'gift' ||
        activeView === 'support' ||
        activeView === 'about' ||
        activeView === 'deleteAccount' ||
        activeView === 'widget') && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/55 backdrop-blur-[2px] p-0 sm:p-4"
          onClick={() => setActiveView(null)}
        >
          <div
            className={`w-full sm:max-w-md rounded-t-3xl sm:rounded-3xl border p-5 shadow-2xl max-h-[85vh] overflow-y-auto ${cardBg}`}
            onClick={(e) => e.stopPropagation()}
          >
            <div
              className={`flex items-center justify-between pb-3.5 border-b ${
                isDark ? 'border-slate-800' : 'border-slate-100'
              }`}
            >
              <h2 className="text-[17px] font-extrabold">
                {activeView === 'history' && 'পরীক্ষার হিস্ট্রি'}
                {activeView === 'gift' && 'গিফট / প্রোমো কোড'}
                {activeView === 'support' && 'সাপোর্ট সেন্টার'}
                {activeView === 'about' && 'আমাদের সম্পর্কে'}
                {activeView === 'deleteAccount' && 'অ্যাকাউন্ট ডিলিট'}
                {activeView === 'widget' && 'ডেইলি স্ট্রিক'}
              </h2>
              <button
                type="button"
                onClick={() => setActiveView(null)}
                className={`flex h-8 w-8 items-center justify-center rounded-full ${
                  isDark ? 'hover:bg-slate-800' : 'hover:bg-slate-100'
                }`}
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="pt-4">
              {activeView === 'history' && (
                <div className="space-y-3">
                  {!data || data.examHistory.length === 0 ? (
                    <p
                      className={`text-sm py-5 text-center ${
                        isDark ? 'text-slate-400' : 'text-[#64748B]'
                      }`}
                    >
                      এখনো কোনো পরীক্ষার হিস্ট্রি পাওয়া যায়নি।
                    </p>
                  ) : (
                    data.examHistory.slice(0, 10).map((h) => (
                      <div
                        key={h.id}
                        className={`flex items-center justify-between rounded-xl border px-3.5 py-3 ${
                          isDark
                            ? 'border-slate-800 bg-[#1A2333]'
                            : 'border-slate-200 bg-[#F8FAFC]'
                        }`}
                      >
                        <div className="min-w-0 pr-3">
                          <p className="text-sm font-bold truncate">{h.examTitle}</p>
                          <p className={`text-xs ${isDark ? 'text-slate-400' : 'text-[#64748B]'}`}>
                            {toBnDigits(Math.round(h.accuracyPercent))}% সঠিক ·{' '}
                            {formatBnDate(h.submittedAt)}
                          </p>
                        </div>
                        <span className="text-sm font-extrabold text-[#10B981] shrink-0">
                          {h.score}/{h.maxScore}
                        </span>
                      </div>
                    ))
                  )}
                </div>
              )}

              {activeView === 'gift' && (
                <div className="space-y-3.5">
                  <p className={`text-sm ${isDark ? 'text-slate-300' : 'text-[#4B5563]'}`}>
                    তোমার কাছে কোনো প্রোমো বা গিফট কোড থাকলে কোর্স এনরোল করার সময় চেকআউটে ব্যবহার করতে পারবে।
                  </p>
                  <input
                    value={giftCode}
                    onChange={(e) => setGiftCode(e.target.value.toUpperCase())}
                    placeholder="LEARNIX2026"
                    className={`w-full rounded-xl border px-4 py-3 text-sm font-bold uppercase outline-none ${fieldBg}`}
                  />
                  <button
                    type="button"
                    onClick={() => {
                      if (!giftCode.trim()) return;
                      setActiveView(null);
                      showToast('কুপন কোডটি কোর্স এনরোল পেজে ব্যবহার করো।');
                    }}
                    className="w-full rounded-xl bg-gradient-to-r from-[#F97316] to-[#EA580C] py-3 text-sm font-bold text-white shadow-sm"
                  >
                    যাচাই করো
                  </button>
                </div>
              )}

              {activeView === 'support' && (
                <div className={`space-y-2.5 text-sm ${isDark ? 'text-slate-300' : 'text-[#4B5563]'}`}>
                  <p className={`font-extrabold ${isDark ? 'text-white' : 'text-[#111827]'}`}>
                    Learnix হেল্প ডেস্ক
                  </p>
                  <p>ইমেইল: support@learnix.app</p>
                  <p>সময়: প্রতিদিন সকাল ৯টা থেকে রাত ১০টা পর্যন্ত।</p>
                  <button
                    type="button"
                    onClick={() => setActiveView('accountInfo')}
                    className="mt-2 w-full rounded-xl bg-[#046C4E] py-2.5 text-xs font-bold text-white"
                  >
                    সাপোর্টের জন্য অ্যাকাউন্ট ইনফো কপি করো
                  </button>
                </div>
              )}

              {activeView === 'about' && (
                <div className={`space-y-2.5 text-sm ${isDark ? 'text-slate-300' : 'text-[#4B5563]'}`}>
                  <p className={`font-extrabold ${isDark ? 'text-white' : 'text-[#111827]'}`}>
                    Learnix EdTech · v1.0.38
                  </p>
                  <p>
                    আধুনিক শিক্ষার্থীদের জন্য প্রিমিয়াম ভিডিও লেসন, স্মার্ট প্রশ্নব্যাংক এবং লাইভ মডেল টেস্ট প্ল্যাটফর্ম।
                  </p>
                </div>
              )}

              {activeView === 'widget' && (
                <div className={`space-y-3 text-sm ${isDark ? 'text-slate-300' : 'text-[#4B5563]'}`}>
                  <div className="flex items-center gap-2 text-[#10B981] font-bold">
                    <CheckCircle2 className="h-5 w-5" />
                    <span>ডেইলি স্ট্রিক ট্র্যাকিং চালু আছে</span>
                  </div>
                  <p>
                    প্রতিদিন অন্তত ১টি লেসন বা মডেল টেস্ট সম্পন্ন করলে তোমার স্ট্রিক স্বয়ংক্রিয়ভাবে বাড়বে।
                  </p>
                </div>
              )}

              {activeView === 'deleteAccount' && (
                <div className="space-y-4">
                  <p className={`text-sm ${isDark ? 'text-slate-300' : 'text-[#4B5563]'}`}>
                    তুমি কি নিশ্চিত যে তোমার Learnix অ্যাকাউন্টটি স্থায়ীভাবে নিষ্ক্রিয় করতে চাও?
                  </p>
                  <div className="flex gap-2.5">
                    <button
                      type="button"
                      onClick={() => setActiveView(null)}
                      className={`flex-1 rounded-xl border py-2.5 text-sm font-bold ${
                        isDark
                          ? 'border-slate-700 text-slate-200 hover:bg-slate-800'
                          : 'border-slate-200 text-[#111827] hover:bg-slate-50'
                      }`}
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
