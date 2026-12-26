import React, { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  ArrowLeft,
  ArrowUpRight,
  Award,
  BookOpen,
  Check,
  ChevronDown,
  ChevronRight,
  Clock,
  Eye,
  FileCheck2,
  Flame,
  Layers,
  Lock,
  PenSquare,
  Plus,
  Radio,
  Search,
  SlidersHorizontal,
  Sparkles,
  Star,
  Target,
  Zap,
} from 'lucide-react';
import { motion } from 'framer-motion';
import { apiFetch } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { useLearnixTheme } from '../lib/theme';

interface TopicNode {
  name: string;
  totalQuestions: number;
  solvedQuestions: number;
  wrongQuestions: number;
}

interface ChapterNode {
  name: string;
  totalQuestions: number;
  solvedQuestions: number;
  wrongQuestions: number;
  topics: TopicNode[];
}

interface SubjectExamItem {
  id: string;
  title: string;
  description: string;
  examType: string;
  questionFormat: string;
  sourceTag: string;
  chapterName: string | null;
  isLive: boolean;
  durationMinutes: number;
  totalMarks: number;
  passingPercent: number;
  negativeMarking: number;
  questionCount: number;
  userStats: { bestScore: number; maxScore: number; passed: boolean; attempts: number } | null;
}

interface SubjectNode {
  name: string;
  totalQuestions: number;
  solvedQuestions: number;
  wrongQuestions: number;
  formats: Record<string, number>;
  chapters: ChapterNode[];
  exams: SubjectExamItem[];
}

interface ModelTestItem {
  id: string;
  title: string;
  description: string;
  subject: string;
  isLive: boolean;
  durationMinutes: number;
  questionCount: number;
  totalMarks: number;
  userStats: { bestScore: number; maxScore: number; passed: boolean; attempts: number } | null;
}

interface QuestionBankPayload {
  userSummary: {
    streakDays: number;
    points: number;
    totalSolved: number;
    totalAttempts: number;
  };
  classification?: {
    className: string;
    groupName: string;
    batchName: string;
    availableClasses: string[];
    availableGroups: string[];
    availableBatches: string[];
  };
  modelTests: ModelTestItem[];
  subjects: SubjectNode[];
}

type MainHub = 'QUESTION_BANK' | 'EXAM';
type ExamMode = 'MOCK' | 'QUICK_PRACTICE';
type ExamStep = 'SUBJECTS' | 'CHAPTERS' | 'CONFIRM';
type QuestionTypeOpt = 'MCQ' | 'CQ' | 'WRITTEN';

interface SubjectVisual {
  gradient: string;
  accentGlow: string;
  glyph: string;
  subtitle?: string;
}

const FALLBACK_VISUALS: Array<{ gradient: string; accentGlow: string }> = [
  { gradient: 'from-[#312e81] via-[#3730a3] to-[#1e1b4b]', accentGlow: 'rgba(99,102,241,0.38)' },
  { gradient: 'from-[#065f46] via-[#047857] to-[#022c22]', accentGlow: 'rgba(16,185,129,0.35)' },
  { gradient: 'from-[#5b21b6] via-[#6d28d9] to-[#2e1065]', accentGlow: 'rgba(139,92,246,0.38)' },
  { gradient: 'from-[#075985] via-[#0369a1] to-[#082f49]', accentGlow: 'rgba(14,165,233,0.35)' },
  { gradient: 'from-[#9f1239] via-[#be123c] to-[#4c0519]', accentGlow: 'rgba(244,63,94,0.35)' },
  { gradient: 'from-[#92400e] via-[#b45309] to-[#451a03]', accentGlow: 'rgba(245,158,11,0.35)' },
];

function getSubjectVisual(name: string, index: number): SubjectVisual {
  const n = name.toLowerCase();
  if (n.includes('বাংলা ১') || n.includes('bangla 1')) {
    return {
      gradient: 'from-[#787112] via-[#5e580d] to-[#333006]',
      accentGlow: 'rgba(234,179,8,0.3)',
      glyph: 'অ',
      subtitle: '১ম পত্র',
    };
  }
  if (n.includes('বাংলা ২') || n.includes('bangla 2')) {
    return {
      gradient: 'from-[#b45309] via-[#92400e] to-[#451a03]',
      accentGlow: 'rgba(245,158,11,0.34)',
      glyph: 'আ',
      subtitle: '২য় পত্র',
    };
  }
  if (n.includes('english 1') || n.includes('ইংরেজি ১') || n.includes('ইংরেজী ১')) {
    return {
      gradient: 'from-[#881337] via-[#6b0f2b] to-[#3b0617]',
      accentGlow: 'rgba(244,63,94,0.32)',
      glyph: 'A',
      subtitle: '1st Paper',
    };
  }
  if (n.includes('english 2') || n.includes('ইংরেজি ২') || n.includes('ইংরেজী ২')) {
    return {
      gradient: 'from-[#be123c] via-[#9f1239] to-[#4c0519]',
      accentGlow: 'rgba(251,113,133,0.34)',
      glyph: 'Aa',
      subtitle: '2nd Paper',
    };
  }
  if (n.includes('higher math') || n.includes('উচ্চতর গণিত')) {
    return {
      gradient: 'from-[#4338ca] via-[#3730a3] to-[#1e1b4b]',
      accentGlow: 'rgba(129,140,248,0.36)',
      glyph: 'π',
    };
  }
  if (n.includes('math') || n.includes('গণিত') || n.includes('গনিত')) {
    return {
      gradient: 'from-[#9a3412] via-[#7c2d12] to-[#431407]',
      accentGlow: 'rgba(249,115,22,0.34)',
      glyph: '∑',
    };
  }
  if (n.includes('biology') || n.includes('জীববিজ্ঞান')) {
    return {
      gradient: 'from-[#6b21a8] via-[#581c87] to-[#2e1065]',
      accentGlow: 'rgba(192,132,252,0.34)',
      glyph: 'BIO',
    };
  }
  if (n.includes('physics') || n.includes('পদার্থ')) {
    return {
      gradient: 'from-[#1d4ed8] via-[#1e3a8a] to-[#0f172a]',
      accentGlow: 'rgba(59,130,246,0.38)',
      glyph: 'Φ',
    };
  }
  if (n.includes('chemistry') || n.includes('রসায়ন') || n.includes('রসায়ন')) {
    return {
      gradient: 'from-[#7e22ce] via-[#581c87] to-[#270949]',
      accentGlow: 'rgba(168,85,247,0.36)',
      glyph: 'CH',
    };
  }
  if (n.includes('ict') || n.includes('আইসিটি') || n.includes('তথ্য')) {
    return {
      gradient: 'from-[#0369a1] via-[#075985] to-[#082f49]',
      accentGlow: 'rgba(56,189,248,0.36)',
      glyph: '</>',
    };
  }
  if (n.includes('bgs') || n.includes('বাংলাদেশ')) {
    return {
      gradient: 'from-[#047857] via-[#065f46] to-[#022c22]',
      accentGlow: 'rgba(52,211,153,0.34)',
      glyph: 'BD',
    };
  }
  if (n.includes('agri') || n.includes('কৃষি')) {
    return {
      gradient: 'from-[#0f766e] via-[#115e59] to-[#042f2e]',
      accentGlow: 'rgba(45,212,191,0.34)',
      glyph: 'AG',
    };
  }
  if (n.includes('islam') || n.includes('ইসলাম')) {
    return {
      gradient: 'from-[#065f46] via-[#064e3b] to-[#022c22]',
      accentGlow: 'rgba(16,185,129,0.32)',
      glyph: 'IS',
    };
  }
  if (n.includes('hindu') || n.includes('হিন্দু')) {
    return {
      gradient: 'from-[#b45309] via-[#92400e] to-[#451a03]',
      accentGlow: 'rgba(251,191,36,0.32)',
      glyph: 'ॐ',
    };
  }
  const fb = FALLBACK_VISUALS[index % FALLBACK_VISUALS.length];
  return {
    gradient: fb.gradient,
    accentGlow: fb.accentGlow,
    glyph: name.trim().slice(0, 2).toUpperCase(),
  };
}

const FORMAT_CARDS = [
  {
    key: 'MCQ',
    title: 'MCQ',
    subtitle: 'বহুনির্বাচনী প্রশ্ন ও ব্যাখ্যা',
    gradient: 'from-[#2563eb] via-[#1d4ed8] to-[#1e3a8a]',
    badge: 'MCQ',
  },
  {
    key: 'CQ',
    title: 'CQ',
    subtitle: 'সৃজনশীল উদ্দীপক ও আদর্শ উত্তর',
    gradient: 'from-[#d97706] via-[#b45309] to-[#78350f]',
    badge: 'CQ',
  },
  {
    key: 'KA_VANDAR',
    title: 'ক ভাণ্ডার',
    subtitle: 'জ্ঞানমূলক প্রশ্নোত্তর সংকলন',
    gradient: 'from-[#4f46e5] via-[#4338ca] to-[#1e1b4b]',
    badge: 'ক',
  },
  {
    key: 'KHA_VANDAR',
    title: 'খ ভাণ্ডার',
    subtitle: 'অনুধাবনমূলক প্রশ্নোত্তর সংকলন',
    gradient: 'from-[#059669] via-[#047857] to-[#064e3b]',
    badge: 'খ',
  },
];

const SOURCE_FILTERS = [
  { key: 'ALL', label: 'সব প্রশ্নসেট' },
  { key: 'BOARD', label: 'বোর্ড প্রশ্ন' },
  { key: 'SCHOOL', label: 'শীর্ষ প্রতিষ্ঠান' },
  { key: 'MADRASA', label: 'মাদ্রাসা' },
  { key: 'TEST_PAPER', label: 'টেস্ট পেপার' },
];

export const ExamsPage: React.FC = () => {
  const { user, loading: authLoading } = useAuth();
  const [theme] = useLearnixTheme();
  const isDark = theme === 'dark';
  const navigate = useNavigate();

  const [data, setData] = useState<QuestionBankPayload | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  // Top hub switcher: Question Bank vs Exam
  const [hub, setHub] = useState<MainHub>('QUESTION_BANK');

  // Question Bank state (Model Test / Subject pills removed for a clean unified showcase)
  const [qbSearch, setQbSearch] = useState('');
  const [selectedQbSubject, setSelectedQbSubject] = useState<string | null>(null);
  const [selectedQbFormat, setSelectedQbFormat] = useState<string | null>(null);
  const [sourceFilter, setSourceFilter] = useState('ALL');
  const [examSearch, setExamSearch] = useState('');

  // Mock Exam / Quick Practice Builder state
  const [examMode, setExamMode] = useState<ExamMode>('MOCK');
  const [examStep, setExamStep] = useState<ExamStep>('SUBJECTS');
  const [activeExamSubject, setActiveExamSubject] = useState<string | null>(null);
  const [selectedChaptersBySubject, setSelectedChaptersBySubject] = useState<Record<string, string[]>>({});
  const [questionCount, setQuestionCount] = useState(25);
  const [durationMinutes, setDurationMinutes] = useState(25);
  const [questionType, setQuestionType] = useState<QuestionTypeOpt>('MCQ');
  const [onlyWrong, setOnlyWrong] = useState(false);
  const [showSelectedTopics, setShowSelectedTopics] = useState(false);
  const [startingExam, setStartingExam] = useState(false);
  const [builderError, setBuilderError] = useState('');

  useEffect(() => {
    if (authLoading || !user) {
      setData(null);
      return;
    }
    setLoading(true);
    setError('');
    apiFetch<QuestionBankPayload>('/exams/question-bank')
      .then((res) => setData(res))
      .catch((err) => setError(err instanceof Error ? err.message : 'Unable to load question bank'))
      .finally(() => setLoading(false));
  }, [user, authLoading]);

  const subjects = data?.subjects || [];
  const modelTests = data?.modelTests || [];

  const totalBankQuestions = useMemo(
    () => subjects.reduce((acc, s) => acc + (s.totalQuestions || 0), 0),
    [subjects]
  );

  const filteredSubjects = useMemo(() => {
    const q = qbSearch.trim().toLowerCase();
    if (!q) return subjects;
    return subjects.filter(
      (s) =>
        s.name.toLowerCase().includes(q) ||
        s.chapters.some((c) => c.name.toLowerCase().includes(q)) ||
        s.exams.some((e) => e.title.toLowerCase().includes(q))
    );
  }, [subjects, qbSearch]);

  const filteredModelTests = useMemo(() => {
    const q = qbSearch.trim().toLowerCase();
    if (!q) return modelTests;
    return modelTests.filter(
      (m) => m.title.toLowerCase().includes(q) || m.subject.toLowerCase().includes(q)
    );
  }, [modelTests, qbSearch]);

  const activeQbSubjectObj = useMemo(
    () => subjects.find((s) => s.name === selectedQbSubject) || null,
    [subjects, selectedQbSubject]
  );

  const activeQbExams = useMemo(() => {
    if (!activeQbSubjectObj) return [];
    const q = examSearch.trim().toLowerCase();
    return activeQbSubjectObj.exams.filter((ex) => {
      if (selectedQbFormat && ex.questionFormat !== selectedQbFormat) return false;
      if (sourceFilter !== 'ALL' && ex.sourceTag !== sourceFilter) return false;
      if (!q) return true;
      return (
        ex.title.toLowerCase().includes(q) ||
        (ex.chapterName || '').toLowerCase().includes(q) ||
        ex.description.toLowerCase().includes(q)
      );
    });
  }, [activeQbSubjectObj, selectedQbFormat, sourceFilter, examSearch]);

  const activeExamSubjectObj = useMemo(
    () => subjects.find((s) => s.name === activeExamSubject) || null,
    [subjects, activeExamSubject]
  );

  const selectedEntries = useMemo(
    () =>
      Object.entries(selectedChaptersBySubject).filter(([, chapters]) => chapters.length > 0),
    [selectedChaptersBySubject]
  );

  const totalSelectedChapters = useMemo(
    () => selectedEntries.reduce((sum, [, chs]) => sum + chs.length, 0),
    [selectedEntries]
  );

  const selectedWrongCount = useMemo(() => {
    let count = 0;
    for (const [subjName, chNames] of selectedEntries) {
      const subj = subjects.find((s) => s.name === subjName);
      if (!subj) continue;
      for (const ch of subj.chapters) {
        if (chNames.includes(ch.name)) count += ch.wrongQuestions;
      }
    }
    return count;
  }, [selectedEntries, subjects]);

  const toggleChapter = (subjectName: string, chapterName: string) => {
    setSelectedChaptersBySubject((prev) => {
      const current = prev[subjectName] || [];
      const exists = current.includes(chapterName);
      const next = exists ? current.filter((c) => c !== chapterName) : [...current, chapterName];
      return { ...prev, [subjectName]: next };
    });
  };

  const toggleAllChaptersInSubject = (subj: SubjectNode) => {
    setSelectedChaptersBySubject((prev) => {
      const current = prev[subj.name] || [];
      const allNames = subj.chapters.map((c) => c.name);
      const allSelected = allNames.length > 0 && current.length === allNames.length;
      return { ...prev, [subj.name]: allSelected ? [] : allNames };
    });
  };

  const handleStartCustomExam = async () => {
    if (selectedEntries.length === 0 || startingExam) return;
    setStartingExam(true);
    setBuilderError('');
    try {
      const res = await apiFetch<{ attemptId: string }>('/exams/custom-attempt', {
        method: 'POST',
        body: JSON.stringify({
          mode: examMode,
          selections: selectedEntries.map(([subject, chapters]) => ({ subject, chapters })),
          questionType,
          questionCount: Math.max(1, Math.min(100, Number(questionCount) || 25)),
          durationMinutes: Math.max(1, Math.min(180, Number(durationMinutes) || 25)),
          onlyWrong,
        }),
      });
      navigate(`/exams/attempt/${res.attemptId}`);
    } catch (err) {
      setBuilderError(err instanceof Error ? err.message : 'পরীক্ষা শুরু করা যায়নি।');
      setStartingExam(false);
    }
  };

  if (authLoading) {
    return (
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 py-10 space-y-6">
        <div className="h-40 rounded-3xl skeleton-shimmer" />
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-4">
          {[1, 2, 3, 4, 5, 6, 7, 8].map((n) => (
            <div key={n} className="h-44 rounded-2xl skeleton-shimmer" />
          ))}
        </div>
      </div>
    );
  }

  if (!user) {
    return (
      <div className="mx-auto max-w-2xl px-4 py-20 text-center">
        <div
          className={`rounded-3xl border p-8 sm:p-12 space-y-6 shadow-xl ${
            isDark
              ? 'border-indigo-500/25 bg-[#0c1229]/95'
              : 'border-slate-200 bg-white shadow-slate-200/70'
          }`}
        >
          <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl bg-gradient-to-br from-[#1570EF] to-indigo-600 text-white shadow-lg shadow-blue-600/25">
            <Lock className="h-7 w-7" />
          </div>
          <div className="space-y-2.5">
            <h1
              className={`font-display text-2xl sm:text-3xl font-extrabold ${
                isDark ? 'text-white' : 'text-slate-900'
              }`}
            >
              প্রশ্নব্যাংক ও পরীক্ষা দেখতে লগইন করুন
            </h1>
            <p
              className={`text-sm leading-relaxed max-w-lg mx-auto ${
                isDark ? 'text-slate-400' : 'text-slate-600'
              }`}
            >
              প্রতিটি শিক্ষার্থীর বিষয়, অধ্যায়ভিত্তিক প্রোগ্রেস, ভুল করা প্রশ্ন ও কাস্টম মক পরীক্ষা আলাদাভাবে সংরক্ষিত থাকে। লগইন করার সাথে সাথেই আপনার ব্যাচের প্রশ্নব্যাংক চালু হবে।
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
            <Link
              to="/auth"
              className="rounded-xl bg-[#1570EF] hover:bg-blue-600 px-7 py-3 text-sm font-bold text-white shadow-lg shadow-blue-600/25 transition-all"
            >
              লগইন করুন / Sign In
            </Link>
            <Link
              to="/courses"
              className={`rounded-xl border px-6 py-3 text-sm font-semibold transition-colors ${
                isDark
                  ? 'border-white/15 bg-white/[0.04] text-slate-200 hover:bg-white/[0.08]'
                  : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
              }`}
            >
              কোর্স দেখুন
            </Link>
          </div>
        </div>
      </div>
    );
  }

  // Breadcrumbs
  const breadcrumbs: Array<{ label: string; onClick?: () => void }> = [];
  if (hub === 'QUESTION_BANK') {
    breadcrumbs.push({
      label: 'প্রশ্নব্যাংক',
      onClick: () => {
        setSelectedQbSubject(null);
        setSelectedQbFormat(null);
      },
    });
    if (selectedQbSubject) {
      breadcrumbs.push({
        label: selectedQbFormat ? `${selectedQbSubject} · ${selectedQbFormat.replace('_', ' ')}` : selectedQbSubject,
        onClick: () => setSelectedQbFormat(null),
      });
    }
  } else {
    breadcrumbs.push({
      label: 'পরীক্ষা',
      onClick: () => {
        setExamStep('SUBJECTS');
        setActiveExamSubject(null);
      },
    });
    breadcrumbs.push({
      label: examMode === 'MOCK' ? 'মক পরীক্ষা' : 'দ্রুত প্র্যাকটিস',
      onClick: () => {
        setExamStep('SUBJECTS');
        setActiveExamSubject(null);
      },
    });
    if (activeExamSubject && examStep !== 'SUBJECTS') {
      breadcrumbs.push({ label: activeExamSubject });
    }
  }

  const surfaceCard = isDark
    ? 'border-white/10 bg-[#0c132c]/90'
    : 'border-slate-200/90 bg-white shadow-sm';

  const subtleSurface = isDark
    ? 'border-white/10 bg-[#090f24]'
    : 'border-slate-200/80 bg-slate-50/90';

  return (
    <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 py-6 pb-28 space-y-7">
      {/* Premium Studio Hero Header + Mode Switcher */}
      <section
        className={`relative overflow-hidden rounded-3xl border p-5 sm:p-7 transition-colors ${
          isDark
            ? 'border-indigo-500/20 bg-gradient-to-br from-[#0b132b] via-[#0d1636] to-[#080d21] shadow-2xl shadow-black/30'
            : 'border-slate-200/90 bg-gradient-to-br from-white via-slate-50/90 to-blue-50/50 shadow-lg shadow-slate-200/50'
        }`}
      >
        <div
          className="pointer-events-none absolute -right-20 -top-20 h-64 w-64 rounded-full blur-3xl opacity-30"
          style={{
            background:
              hub === 'QUESTION_BANK'
                ? 'radial-gradient(circle, rgba(21,112,239,0.55), transparent 70%)'
                : 'radial-gradient(circle, rgba(16,185,129,0.5), transparent 70%)',
          }}
        />

        <div className="relative z-10 flex flex-col gap-5">
          {/* Top row: Breadcrumb + Academic Classification + Stats */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <div className="flex items-center gap-1.5 text-xs sm:text-sm">
                {breadcrumbs.map((bc, idx) => (
                  <React.Fragment key={`${bc.label}-${idx}`}>
                    {idx > 0 && (
                      <ChevronRight
                        className={`h-3.5 w-3.5 ${isDark ? 'text-slate-500' : 'text-slate-400'}`}
                      />
                    )}
                    {bc.onClick && idx < breadcrumbs.length - 1 ? (
                      <button
                        onClick={bc.onClick}
                        className={`font-medium transition-colors ${
                          isDark
                            ? 'text-slate-400 hover:text-white'
                            : 'text-slate-500 hover:text-slate-900'
                        }`}
                      >
                        {bc.label}
                      </button>
                    ) : (
                      <span
                        className={`font-bold ${isDark ? 'text-white' : 'text-slate-900'}`}
                      >
                        {bc.label}
                      </span>
                    )}
                  </React.Fragment>
                ))}
              </div>

              {data?.classification && (
                <span
                  className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-[11px] font-bold tracking-wide ${
                    isDark
                      ? 'border-blue-400/30 bg-blue-500/15 text-blue-200'
                      : 'border-blue-200 bg-blue-50 text-blue-700'
                  }`}
                >
                  <Sparkles className="h-3 w-3" />
                  {data.classification.className} · {data.classification.groupName} ·{' '}
                  {data.classification.batchName}
                </span>
              )}
            </div>

            {data?.userSummary && (
              <div className="flex flex-wrap items-center gap-2">
                <div
                  className={`inline-flex items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-xs font-bold ${
                    isDark
                      ? 'border-emerald-400/25 bg-emerald-500/10 text-emerald-200'
                      : 'border-emerald-200 bg-emerald-50 text-emerald-700'
                  }`}
                >
                  <Target className="h-3.5 w-3.5" />
                  {data.userSummary.totalSolved} সমাধান
                </div>
                <div
                  className={`inline-flex items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-xs font-bold ${
                    isDark
                      ? 'border-orange-400/25 bg-orange-500/10 text-orange-200'
                      : 'border-orange-200 bg-orange-50 text-orange-700'
                  }`}
                >
                  <Flame className="h-3.5 w-3.5 text-orange-500" />
                  {data.userSummary.streakDays} দিন
                </div>
                <div
                  className={`inline-flex items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-xs font-bold ${
                    isDark
                      ? 'border-amber-400/25 bg-amber-500/10 text-amber-200'
                      : 'border-amber-200 bg-amber-50 text-amber-700'
                  }`}
                >
                  <Star className="h-3.5 w-3.5 fill-amber-400 text-amber-500" />
                  {data.userSummary.points} পয়েন্ট
                </div>
              </div>
            )}
          </div>

          {/* Main Title + Premium Segmented Mode Switcher + Search */}
          <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-5">
            <div className="space-y-1.5">
              <h1
                className={`font-display text-2xl sm:text-3xl font-extrabold tracking-tight ${
                  isDark ? 'text-white' : 'text-slate-900'
                }`}
              >
                {hub === 'QUESTION_BANK'
                  ? selectedQbSubject || 'প্রশ্নব্যাংক ও আর্কাইভ'
                  : examMode === 'MOCK'
                  ? 'কাস্টম মক পরীক্ষা স্টুডিও'
                  : 'দ্রুত প্র্যাকটিস স্টুডিও'}
              </h1>
              <p
                className={`text-xs sm:text-sm ${
                  isDark ? 'text-slate-400' : 'text-slate-600'
                }`}
              >
                {hub === 'QUESTION_BANK'
                  ? `${subjects.length} টি বিষয় · ${totalBankQuestions} টি বোর্ড ও স্ট্যান্ডার্ড প্রশ্ন ও ব্যাখ্যাসহ উত্তর`
                  : 'পছন্দের বিষয় ও অধ্যায় বেছে নিজের সময়মতো লাইভ পরীক্ষা দাও'}
              </p>
            </div>

            {/* Clean Dual Hub Switcher Cards */}
            <div
              className={`grid grid-cols-2 gap-2 rounded-2xl border p-1.5 w-full lg:w-[360px] shrink-0 ${
                isDark
                  ? 'border-white/10 bg-[#070b1a]/90'
                  : 'border-slate-200/90 bg-slate-100/90'
              }`}
            >
              <button
                onClick={() => {
                  setHub('QUESTION_BANK');
                  setSelectedQbSubject(null);
                  setSelectedQbFormat(null);
                }}
                className={`flex items-center justify-center gap-2.5 rounded-xl py-2.5 px-3.5 text-xs sm:text-sm font-bold transition-all ${
                  hub === 'QUESTION_BANK'
                    ? 'bg-[#1570EF] text-white shadow-md shadow-blue-600/25'
                    : isDark
                    ? 'text-slate-300 hover:text-white hover:bg-white/[0.04]'
                    : 'text-slate-600 hover:text-slate-900 hover:bg-white/60'
                }`}
              >
                <BookOpen className="h-4 w-4 shrink-0" />
                <span>প্রশ্নব্যাংক</span>
              </button>

              <button
                onClick={() => {
                  setHub('EXAM');
                  setExamStep('SUBJECTS');
                }}
                className={`flex items-center justify-center gap-2.5 rounded-xl py-2.5 px-3.5 text-xs sm:text-sm font-bold transition-all ${
                  hub === 'EXAM'
                    ? 'bg-emerald-600 text-white shadow-md shadow-emerald-600/25'
                    : isDark
                    ? 'text-slate-300 hover:text-white hover:bg-white/[0.04]'
                    : 'text-slate-600 hover:text-slate-900 hover:bg-white/60'
                }`}
              >
                <PenSquare className="h-4 w-4 shrink-0" />
                <span>পরীক্ষা</span>
              </button>
            </div>
          </div>
        </div>
      </section>

      {error && (
        <div className="rounded-2xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-sm text-rose-200">
          {error}
        </div>
      )}

      {loading ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {[1, 2, 3, 4, 5, 6, 7, 8].map((n) => (
            <div key={n} className="h-44 rounded-2xl skeleton-shimmer" />
          ))}
        </div>
      ) : hub === 'QUESTION_BANK' ? (
        /* ==============================================================
           HUB A: প্রশ্নব্যাংক (Clean Premium Unified Layout — No Pills)
           ============================================================== */
        !selectedQbSubject ? (
          <div className="space-y-8">
            {/* Full-width Clean Search Bar */}
            <div className="relative max-w-xl">
              <Search
                className={`pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 ${
                  isDark ? 'text-slate-400' : 'text-slate-400'
                }`}
              />
              <input
                type="text"
                value={qbSearch}
                onChange={(e) => setQbSearch(e.target.value)}
                placeholder="বিষয়, অধ্যায় বা প্রশ্নসেট খুঁজুন..."
                className={`w-full rounded-2xl border py-3 pl-11 pr-4 text-sm font-medium transition-all focus:outline-none ${
                  isDark
                    ? 'border-white/10 bg-[#0c132c] text-white placeholder-slate-400 focus:border-blue-400'
                    : 'border-slate-200 bg-white text-slate-900 placeholder-slate-400 shadow-sm focus:border-blue-500'
                }`}
              />
            </div>

            {/* Featured Model Tests Showcase (if available) */}
            {filteredModelTests.length > 0 && (
              <section className="space-y-4">
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5">
                    <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-rose-500/15 text-rose-500">
                      <Radio className="h-4 w-4" />
                    </span>
                    <div>
                      <h2
                        className={`font-display text-lg font-extrabold ${
                          isDark ? 'text-white' : 'text-slate-900'
                        }`}
                      >
                        পূর্ণাঙ্গ মডেল টেস্ট
                      </h2>
                    </div>
                  </div>
                  <span
                    className={`text-xs font-semibold ${
                      isDark ? 'text-slate-400' : 'text-slate-500'
                    }`}
                  >
                    {filteredModelTests.length} টি সেট
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                  {filteredModelTests.map((mt) => (
                    <Link
                      key={mt.id}
                      to={`/exams/${mt.id}/study`}
                      className="subject-banner group relative flex flex-col justify-between overflow-hidden rounded-2xl bg-gradient-to-br from-[#881337] via-[#4c0519] to-[#1f030d] p-5 text-white shadow-lg border border-rose-400/20 hover:-translate-y-0.5 transition-all"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-1.5 rounded-full bg-white/15 backdrop-blur-md px-3 py-1 text-[11px] font-bold text-white">
                          {mt.subject}
                        </span>
                        {mt.isLive && (
                          <span className="inline-flex items-center gap-1.5 rounded-full bg-rose-500 px-2.5 py-0.5 text-[11px] font-bold text-white shadow">
                            <span className="h-1.5 w-1.5 rounded-full bg-white animate-pulse" />
                            LIVE
                          </span>
                        )}
                      </div>

                      <div className="my-4 space-y-1.5">
                        <h3 className="font-display text-base sm:text-lg font-extrabold text-white leading-snug">
                          {mt.title}
                        </h3>
                        <p className="text-xs text-white/75 line-clamp-1">
                          {mt.description || 'ব্যাখ্যাসহ সম্পূর্ণ প্রশ্ন ও উত্তরপত্র'}
                        </p>
                      </div>

                      <div className="flex items-center justify-between border-t border-white/10 pt-3 text-xs text-white/85">
                        <div className="flex items-center gap-3">
                          <span className="inline-flex items-center gap-1">
                            <Clock className="h-3.5 w-3.5 text-rose-200" />
                            {mt.durationMinutes} মি.
                          </span>
                          <span className="inline-flex items-center gap-1">
                            <FileCheck2 className="h-3.5 w-3.5 text-rose-200" />
                            {mt.questionCount} প্রশ্ন
                          </span>
                        </div>
                        <span className="inline-flex items-center gap-1 font-bold text-white group-hover:translate-x-0.5 transition-transform">
                          পড়ুন
                          <ArrowUpRight className="h-3.5 w-3.5" />
                        </span>
                      </div>
                    </Link>
                  ))}
                </div>
              </section>
            )}

            {/* Subjects Grid Showcase */}
            <section className="space-y-4">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-[#1570EF]/15 text-[#1570EF]">
                    <Layers className="h-4 w-4" />
                  </span>
                  <h2
                    className={`font-display text-lg font-extrabold ${
                      isDark ? 'text-white' : 'text-slate-900'
                    }`}
                  >
                    বিষয়ভিত্তিক প্রশ্নব্যাংক
                  </h2>
                </div>
                <span
                  className={`text-xs font-semibold ${
                    isDark ? 'text-slate-400' : 'text-slate-500'
                  }`}
                >
                  {filteredSubjects.length} টি বিষয়
                </span>
              </div>

              {filteredSubjects.length === 0 ? (
                <div className={`rounded-3xl border p-12 text-center ${surfaceCard}`}>
                  <p
                    className={`font-display text-base font-bold ${
                      isDark ? 'text-white' : 'text-slate-900'
                    }`}
                  >
                    কোনো বিষয় পাওয়া যায়নি
                  </p>
                  <p
                    className={`mt-1 text-xs ${
                      isDark ? 'text-slate-400' : 'text-slate-500'
                    }`}
                  >
                    অন্য কোনো নাম বা অধ্যায় লিখে সার্চ করুন।
                  </p>
                </div>
              ) : (
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-4">
                  {filteredSubjects.map((subj, idx) => {
                    const vis = getSubjectVisual(subj.name, idx);
                    const pct =
                      subj.totalQuestions > 0
                        ? Math.min(100, Math.round((subj.solvedQuestions / subj.totalQuestions) * 100))
                        : 0;

                    return (
                      <motion.button
                        key={subj.name}
                        whileHover={{ y: -3 }}
                        whileTap={{ scale: 0.985 }}
                        onClick={() => {
                          setSelectedQbSubject(subj.name);
                          setSelectedQbFormat(null);
                        }}
                        className={`subject-banner group relative flex min-h-[168px] sm:min-h-[184px] flex-col justify-between overflow-hidden rounded-2xl bg-gradient-to-br ${vis.gradient} p-4 sm:p-5 text-left text-white shadow-lg border border-white/10 transition-shadow hover:shadow-xl`}
                      >
                        {/* Subtle radial highlight */}
                        <div
                          className="pointer-events-none absolute -right-10 -bottom-10 h-36 w-36 rounded-full blur-2xl opacity-60 transition-opacity group-hover:opacity-90"
                          style={{ background: vis.accentGlow }}
                        />

                        <div className="relative z-10 flex items-start justify-between gap-2">
                          <div>
                            <div className="font-display text-base sm:text-xl font-extrabold text-white leading-snug">
                              {subj.name}
                            </div>
                            {vis.subtitle && (
                              <div className="text-xs font-semibold text-white/80 mt-0.5">
                                {vis.subtitle}
                              </div>
                            )}
                          </div>
                          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-white/10 text-white/90 backdrop-blur-sm group-hover:bg-white/20 transition-colors">
                            <ArrowUpRight className="h-4 w-4" />
                          </span>
                        </div>

                        <div className="relative z-10 mt-6 flex items-end justify-between gap-2">
                          <div className="space-y-1.5">
                            <span className="inline-flex items-center rounded-full bg-black/30 backdrop-blur-sm px-2.5 py-1 text-[11px] font-semibold text-white/95">
                              {subj.totalQuestions} প্রশ্ন · {subj.chapters.length} অধ্যায়
                            </span>
                            {pct > 0 && (
                              <div className="h-1 w-24 overflow-hidden rounded-full bg-white/20">
                                <div
                                  className="h-full rounded-full bg-emerald-400"
                                  style={{ width: `${pct}%` }}
                                />
                              </div>
                            )}
                          </div>

                          <div className="pointer-events-none select-none font-display text-3xl sm:text-4xl font-black tracking-tight text-white/25 group-hover:text-white/40 transition-colors leading-none">
                            {vis.glyph}
                          </div>
                        </div>
                      </motion.button>
                    );
                  })}
                </div>
              )}
            </section>
          </div>
        ) : !selectedQbFormat ? (
          /* Subject Detail -> Format Selection (MCQ / CQ / ক ভাণ্ডার / খ ভাণ্ডার) */
          <div className="space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <button
                onClick={() => setSelectedQbSubject(null)}
                className={`inline-flex items-center gap-2.5 rounded-xl border px-4 py-2.5 font-display text-sm sm:text-base font-extrabold transition-colors ${
                  isDark
                    ? 'border-white/10 bg-[#0c132c] text-white hover:border-blue-400/50'
                    : 'border-slate-200 bg-white text-slate-900 hover:bg-slate-50 shadow-sm'
                }`}
              >
                <ArrowLeft className="h-4 w-4" />
                <span>{selectedQbSubject}</span>
              </button>

              <button
                onClick={() => {
                  setHub('EXAM');
                  setExamMode('MOCK');
                  setActiveExamSubject(selectedQbSubject);
                  setExamStep('CHAPTERS');
                }}
                className="inline-flex items-center gap-2 rounded-xl bg-[#1570EF] hover:bg-blue-600 px-4 py-2.5 text-xs sm:text-sm font-bold text-white shadow-md shadow-blue-600/20 transition-all"
              >
                <Zap className="h-4 w-4" />
                এই বিষয়ে কাস্টম পরীক্ষা দাও
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              {FORMAT_CARDS.map((fc) => {
                const count = activeQbSubjectObj?.formats[fc.key] || 0;
                return (
                  <motion.button
                    key={fc.key}
                    whileHover={{ y: -3 }}
                    whileTap={{ scale: 0.985 }}
                    onClick={() => {
                      setSelectedQbFormat(fc.key);
                      setSourceFilter('ALL');
                      setExamSearch('');
                    }}
                    className={`subject-banner group relative flex min-h-[168px] flex-col justify-between overflow-hidden rounded-2xl bg-gradient-to-br ${fc.gradient} p-5 text-left text-white shadow-lg border border-white/10`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="font-display text-2xl font-extrabold text-white">
                          {fc.title}
                        </div>
                        <div className="text-xs font-medium text-white/80 mt-1">
                          {fc.subtitle}
                        </div>
                      </div>
                      <span className="flex h-8 w-8 items-center justify-center rounded-full bg-white/15 text-white">
                        <ArrowUpRight className="h-4 w-4" />
                      </span>
                    </div>

                    <div className="mt-6 flex items-end justify-between">
                      <span className="inline-flex rounded-full bg-black/25 backdrop-blur-sm px-3 py-1 text-xs font-bold text-white">
                        {count} টি প্রশ্নসেট
                      </span>
                      <span className="font-display text-4xl font-black text-white/20 group-hover:text-white/35 transition-colors leading-none">
                        {fc.badge}
                      </span>
                    </div>
                  </motion.button>
                );
              })}
            </div>
          </div>
        ) : (
          /* Subject Format Exam List */
          <div className="space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <button
                onClick={() => setSelectedQbFormat(null)}
                className={`inline-flex items-center gap-2.5 rounded-xl border px-4 py-2.5 font-display text-sm sm:text-base font-extrabold transition-colors ${
                  isDark
                    ? 'border-white/10 bg-[#0c132c] text-white hover:border-blue-400/50'
                    : 'border-slate-200 bg-white text-slate-900 hover:bg-slate-50 shadow-sm'
                }`}
              >
                <ArrowLeft className="h-4 w-4" />
                <span>
                  {selectedQbSubject} · {selectedQbFormat.replace('_', ' ')}
                </span>
              </button>

              <div className="flex items-center gap-2.5">
                <button
                  onClick={() => {
                    setHub('EXAM');
                    setExamMode('MOCK');
                    setActiveExamSubject(selectedQbSubject);
                    setExamStep('CHAPTERS');
                  }}
                  className={`inline-flex items-center gap-2 rounded-xl border px-4 py-2.5 text-xs sm:text-sm font-semibold transition-colors ${
                    isDark
                      ? 'border-white/15 bg-[#0c132c] text-slate-200 hover:border-blue-400/50 hover:text-white'
                      : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50 shadow-sm'
                  }`}
                >
                  <SlidersHorizontal className="h-4 w-4" />
                  অধ্যায়ভিত্তিক মক
                </button>
                <button
                  onClick={() => {
                    setHub('EXAM');
                    setExamMode('QUICK_PRACTICE');
                    setActiveExamSubject(selectedQbSubject);
                    setExamStep('CHAPTERS');
                  }}
                  className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-4 py-2.5 text-xs sm:text-sm font-bold text-white hover:bg-emerald-500 transition-colors shadow-md shadow-emerald-600/20"
                >
                  <PenSquare className="h-4 w-4" />
                  দ্রুত প্র্যাকটিস
                </button>
              </div>
            </div>

            {/* Source filter bar + Search */}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2">
                {SOURCE_FILTERS.map((sf) => {
                  const active = sourceFilter === sf.key;
                  return (
                    <button
                      key={sf.key}
                      onClick={() => setSourceFilter(sf.key)}
                      className={`rounded-xl px-4 py-2 text-xs font-bold transition-all ${
                        active
                          ? 'bg-[#1570EF] text-white shadow-sm shadow-blue-600/25'
                          : isDark
                          ? 'border border-white/10 bg-[#0c132c] text-slate-300 hover:text-white'
                          : 'border border-slate-200 bg-white text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {sf.label}
                    </button>
                  );
                })}
              </div>

              <div className="relative w-full sm:w-72">
                <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  value={examSearch}
                  onChange={(e) => setExamSearch(e.target.value)}
                  placeholder="প্রশ্নসেট খুঁজুন..."
                  className={`w-full rounded-xl border py-2.5 pl-10 pr-4 text-xs sm:text-sm focus:outline-none ${
                    isDark
                      ? 'border-white/10 bg-[#0c132c] text-white placeholder-slate-400 focus:border-blue-400'
                      : 'border-slate-200 bg-white text-slate-900 placeholder-slate-400 focus:border-blue-500'
                  }`}
                />
              </div>
            </div>

            {activeQbExams.length === 0 ? (
              <div className={`rounded-3xl border p-12 text-center space-y-2 ${surfaceCard}`}>
                <p
                  className={`font-display text-base font-bold ${
                    isDark ? 'text-white' : 'text-slate-900'
                  }`}
                >
                  এই ক্যাটাগরিতে এখনো কোনো প্রশ্নসেট যোগ করা হয়নি
                </p>
                <p className={`text-xs ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                  অন্য ফিল্টার বা &ldquo;সব প্রশ্নসেট&rdquo; নির্বাচন করে দেখুন।
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                {activeQbExams.map((ex) => (
                  <Link
                    key={ex.id}
                    to={`/exams/${ex.id}/study`}
                    className={`group rounded-2xl border p-5 transition-all hover:-translate-y-0.5 space-y-4 ${
                      isDark
                        ? 'border-white/10 bg-[#0c132c]/90 hover:border-blue-400/45'
                        : 'border-slate-200 bg-white hover:border-blue-400 shadow-sm hover:shadow-md'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="space-y-1">
                        {ex.chapterName && (
                          <span
                            className={`inline-block rounded-md px-2 py-0.5 text-[11px] font-bold ${
                              isDark
                                ? 'bg-blue-500/15 text-blue-300'
                                : 'bg-blue-50 text-blue-700'
                            }`}
                          >
                            {ex.chapterName}
                          </span>
                        )}
                        <h3
                          className={`font-display text-base font-bold leading-snug ${
                            isDark ? 'text-white' : 'text-slate-900'
                          }`}
                        >
                          {ex.title}
                        </h3>
                      </div>
                      <span
                        className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-xl transition-colors ${
                          isDark
                            ? 'bg-white/5 text-slate-300 group-hover:bg-[#1570EF] group-hover:text-white'
                            : 'bg-slate-100 text-slate-600 group-hover:bg-[#1570EF] group-hover:text-white'
                        }`}
                      >
                        <ArrowUpRight className="h-4 w-4" />
                      </span>
                    </div>

                    <div
                      className={`flex flex-wrap items-center justify-between gap-2 border-t pt-3 text-xs ${
                        isDark
                          ? 'border-white/10 text-slate-300'
                          : 'border-slate-100 text-slate-600'
                      }`}
                    >
                      <div className="flex items-center gap-3">
                        <span className="inline-flex items-center gap-1 font-semibold">
                          <FileCheck2 className="h-3.5 w-3.5 text-emerald-500" />
                          {ex.questionCount} প্রশ্ন
                        </span>
                        <span className="inline-flex items-center gap-1 font-semibold">
                          <Award className="h-3.5 w-3.5 text-amber-500" />
                          {ex.totalMarks} মার্কস
                        </span>
                      </div>
                      <span className="inline-flex items-center gap-1 font-bold text-[#1570EF]">
                        <Eye className="h-3.5 w-3.5" />
                        উত্তরসহ পড়ুন
                      </span>
                    </div>
                  </Link>
                ))}
              </div>
            )}
          </div>
        )
      ) : (
        /* ==============================================================
           HUB B: পরীক্ষা — Custom Mock Exam & Quick Practice Studio
           ============================================================== */
        <div className="space-y-6 max-w-5xl mx-auto">
          {examStep === 'SUBJECTS' && (
            <>
              {/* Segmented Toggle: মক পরীক্ষা | দ্রুত প্র্যাকটিস */}
              <div
                className={`mx-auto flex max-w-md rounded-2xl border p-1.5 ${
                  isDark
                    ? 'border-white/10 bg-[#0c132c]'
                    : 'border-slate-200 bg-slate-100'
                }`}
              >
                <button
                  onClick={() => setExamMode('MOCK')}
                  className={`flex-1 rounded-xl py-2.5 text-xs sm:text-sm font-bold transition-all ${
                    examMode === 'MOCK'
                      ? 'bg-[#1570EF] text-white shadow-sm'
                      : isDark
                      ? 'text-slate-400 hover:text-white'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  মক পরীক্ষা
                </button>
                <button
                  onClick={() => setExamMode('QUICK_PRACTICE')}
                  className={`flex-1 rounded-xl py-2.5 text-xs sm:text-sm font-bold transition-all ${
                    examMode === 'QUICK_PRACTICE'
                      ? 'bg-emerald-600 text-white shadow-sm'
                      : isDark
                      ? 'text-slate-400 hover:text-white'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  দ্রুত প্র্যাকটিস
                </button>
              </div>

              {modelTests.length > 0 && (
                <div className="space-y-3.5 pt-1">
                  <div className="flex items-center justify-between">
                    <h2
                      className={`font-display text-lg font-extrabold ${
                        isDark ? 'text-white' : 'text-slate-900'
                      }`}
                    >
                      লাইভ ও পূর্ণাঙ্গ মডেল টেস্ট
                    </h2>
                    <span
                      className={`text-xs font-semibold ${
                        isDark ? 'text-slate-400' : 'text-slate-500'
                      }`}
                    >
                      সরাসরি অংশগ্রহণ করুন
                    </span>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                    {modelTests.map((mt) => (
                      <Link
                        key={mt.id}
                        to={`/exams/${mt.id}/take`}
                        className={`group rounded-2xl border p-4 transition-all hover:-translate-y-0.5 space-y-3 ${
                          isDark
                            ? 'border-white/10 bg-[#0c132c] hover:border-emerald-400/50'
                            : 'border-slate-200 bg-white hover:border-emerald-500 shadow-sm'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span
                            className={`rounded-md px-2.5 py-0.5 text-[11px] font-bold ${
                              isDark
                                ? 'bg-emerald-500/15 text-emerald-300'
                                : 'bg-emerald-50 text-emerald-700'
                            }`}
                          >
                            {mt.subject}
                          </span>
                          {mt.isLive && (
                            <span className="inline-flex items-center gap-1 rounded-full bg-rose-600 px-2.5 py-0.5 text-[10px] font-bold text-white">
                              <span className="h-1.5 w-1.5 rounded-full bg-white animate-pulse" />
                              LIVE
                            </span>
                          )}
                        </div>
                        <div
                          className={`font-display text-sm sm:text-base font-bold ${
                            isDark ? 'text-white' : 'text-slate-900'
                          }`}
                        >
                          {mt.title}
                        </div>
                        <div
                          className={`flex items-center justify-between border-t pt-2.5 text-xs ${
                            isDark
                              ? 'border-white/10 text-slate-400'
                              : 'border-slate-100 text-slate-500'
                          }`}
                        >
                          <div className="flex items-center gap-3">
                            <span className="inline-flex items-center gap-1">
                              <Clock className="h-3.5 w-3.5 text-rose-500" />
                              {mt.durationMinutes} মি.
                            </span>
                            <span className="inline-flex items-center gap-1">
                              <FileCheck2 className="h-3.5 w-3.5 text-emerald-500" />
                              {mt.questionCount} প্রশ্ন
                            </span>
                          </div>
                          <span className="font-bold text-emerald-600">শুরু করুন →</span>
                        </div>
                      </Link>
                    ))}
                  </div>
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
                <div>
                  <h2
                    className={`font-display text-lg font-extrabold ${
                      isDark ? 'text-white' : 'text-slate-900'
                    }`}
                  >
                    বিষয় ও অধ্যায় নির্বাচন করুন
                  </h2>
                  <p
                    className={`text-xs ${
                      isDark ? 'text-slate-400' : 'text-slate-500'
                    }`}
                  >
                    একাধিক বিষয়ের অধ্যায় একসাথে মিলিয়েও কাস্টম পরীক্ষা দেওয়া যাবে
                  </p>
                </div>
                {totalSelectedChapters > 0 && (
                  <button
                    onClick={() => setExamStep('CONFIRM')}
                    className="rounded-xl bg-emerald-600 hover:bg-emerald-500 px-5 py-2.5 text-xs sm:text-sm font-bold text-white shadow-md shadow-emerald-600/20 transition-all"
                  >
                    পরবর্তী ধাপ ({totalSelectedChapters} অধ্যায় নির্বাচিত) →
                  </button>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                {subjects.map((subj, idx) => {
                  const vis = getSubjectVisual(subj.name, idx);
                  const pct =
                    subj.totalQuestions > 0
                      ? Math.min(100, Math.round((subj.solvedQuestions / subj.totalQuestions) * 100))
                      : 0;
                  const pickedCount = (selectedChaptersBySubject[subj.name] || []).length;

                  return (
                    <button
                      key={subj.name}
                      onClick={() => {
                        setActiveExamSubject(subj.name);
                        setExamStep('CHAPTERS');
                      }}
                      className={`group relative overflow-hidden rounded-2xl border px-5 py-4 text-left transition-all hover:-translate-y-0.5 ${
                        pickedCount > 0
                          ? isDark
                            ? 'border-emerald-400/50 bg-emerald-500/10'
                            : 'border-emerald-400 bg-emerald-50/60'
                          : isDark
                          ? 'border-white/10 bg-[#0c132c] hover:border-blue-400/45'
                          : 'border-slate-200 bg-white hover:border-blue-400 shadow-sm'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-3">
                        <div className="flex items-center gap-3.5 min-w-0">
                          <span
                            className={`subject-banner flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br ${vis.gradient} text-sm font-extrabold text-white shadow`}
                          >
                            {vis.glyph}
                          </span>
                          <div className="min-w-0">
                            <div
                              className={`font-display text-sm sm:text-base font-bold truncate ${
                                isDark ? 'text-white' : 'text-slate-900'
                              }`}
                            >
                              {subj.name}
                            </div>
                            <div
                              className={`text-xs mt-0.5 ${
                                isDark ? 'text-slate-400' : 'text-slate-500'
                              }`}
                            >
                              {subj.chapters.length} অধ্যায় · {subj.solvedQuestions}/{subj.totalQuestions} সমাধান
                            </div>
                          </div>
                        </div>

                        {pickedCount > 0 ? (
                          <span className="shrink-0 rounded-full bg-emerald-600 px-3 py-1 text-[11px] font-bold text-white">
                            {pickedCount} নির্বাচিত
                          </span>
                        ) : (
                          <ChevronRight
                            className={`h-4 w-4 shrink-0 transition-transform group-hover:translate-x-0.5 ${
                              isDark ? 'text-slate-500' : 'text-slate-400'
                            }`}
                          />
                        )}
                      </div>

                      <div
                        className={`absolute bottom-0 left-0 right-0 h-1 ${
                          isDark ? 'bg-white/5' : 'bg-slate-100'
                        }`}
                      >
                        <div
                          className="h-full bg-emerald-500 transition-all"
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </button>
                  );
                })}
              </div>
            </>
          )}

          {examStep === 'CHAPTERS' && activeExamSubjectObj && (
            /* Step 1/2 — Chapter Multi-Select */
            <div className="space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <button
                  onClick={() => setExamStep('SUBJECTS')}
                  className={`inline-flex items-center gap-2 rounded-xl border px-4 py-2 font-display text-sm sm:text-base font-bold transition-colors ${
                    isDark
                      ? 'border-white/10 bg-[#0c132c] text-white hover:border-emerald-400/50'
                      : 'border-slate-200 bg-white text-slate-900 hover:bg-slate-50 shadow-sm'
                  }`}
                >
                  <ArrowLeft className="h-4 w-4" />
                  {activeExamSubjectObj.name}
                </button>

                <div className="flex items-center gap-2.5">
                  <button
                    onClick={() => toggleAllChaptersInSubject(activeExamSubjectObj)}
                    className={`rounded-xl border px-3.5 py-2 text-xs font-bold transition-colors ${
                      isDark
                        ? 'border-white/10 bg-[#0c132c] text-slate-200 hover:text-white'
                        : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    {(selectedChaptersBySubject[activeExamSubjectObj.name] || []).length ===
                    activeExamSubjectObj.chapters.length
                      ? 'সব বাদ দিন'
                      : 'সব অধ্যায় সিলেক্ট'}
                  </button>
                  <span className="rounded-full bg-emerald-600 px-3 py-1 text-xs font-bold text-white">
                    ধাপ ১/২
                  </span>
                </div>
              </div>

              {/* 2-Step Progress Bar */}
              <div className="grid grid-cols-2 gap-2">
                <div className="h-1.5 rounded-full bg-emerald-500" />
                <div
                  className={`h-1.5 rounded-full ${
                    isDark ? 'bg-white/10' : 'bg-slate-200'
                  }`}
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                {activeExamSubjectObj.chapters.map((ch) => {
                  const checked = (selectedChaptersBySubject[activeExamSubjectObj.name] || []).includes(
                    ch.name
                  );
                  const pct =
                    ch.totalQuestions > 0
                      ? Math.min(100, Math.round((ch.solvedQuestions / ch.totalQuestions) * 100))
                      : 0;

                  return (
                    <button
                      key={ch.name}
                      onClick={() => toggleChapter(activeExamSubjectObj.name, ch.name)}
                      className={`relative overflow-hidden rounded-2xl border px-4 py-4 text-left transition-all ${
                        checked
                          ? isDark
                            ? 'border-emerald-400 bg-emerald-500/15'
                            : 'border-emerald-500 bg-emerald-50/80'
                          : isDark
                          ? 'border-white/10 bg-[#0c132c] hover:border-blue-400/40'
                          : 'border-slate-200 bg-white hover:border-blue-300 shadow-sm'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-3">
                        <div className="flex items-center gap-3 min-w-0">
                          <span
                            className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-md border transition-colors ${
                              checked
                                ? 'border-emerald-500 bg-emerald-600 text-white'
                                : isDark
                                ? 'border-slate-500 bg-transparent'
                                : 'border-slate-300 bg-white'
                            }`}
                          >
                            {checked && <Check className="h-3.5 w-3.5 stroke-[3]" />}
                          </span>
                          <span
                            className={`text-sm font-semibold truncate ${
                              isDark ? 'text-white' : 'text-slate-900'
                            }`}
                          >
                            {ch.name}
                          </span>
                        </div>
                        <span
                          className={`shrink-0 text-xs font-medium ${
                            isDark ? 'text-slate-400' : 'text-slate-500'
                          }`}
                        >
                          {ch.totalQuestions} প্রশ্ন
                        </span>
                      </div>

                      <div
                        className={`absolute bottom-0 left-0 right-0 h-1 ${
                          isDark ? 'bg-white/5' : 'bg-slate-100'
                        }`}
                      >
                        <div
                          className="h-full bg-emerald-500 transition-all"
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </button>
                  );
                })}
              </div>

              {/* Sticky Bottom Action Bar */}
              <div
                className={`sticky bottom-20 md:bottom-4 z-30 flex flex-wrap items-center gap-3 rounded-2xl border p-3.5 backdrop-blur-xl shadow-2xl ${
                  isDark
                    ? 'border-white/15 bg-[#080e24]/95'
                    : 'border-slate-200 bg-white/95'
                }`}
              >
                <div className="flex items-center gap-2">
                  <span
                    className={`text-xs font-semibold ${
                      isDark ? 'text-slate-300' : 'text-slate-600'
                    }`}
                  >
                    প্রশ্ন সংখ্যা
                  </span>
                  <input
                    type="number"
                    min={1}
                    max={100}
                    value={questionCount}
                    onChange={(e) => setQuestionCount(Math.max(1, Number(e.target.value)))}
                    className={`w-16 rounded-xl border px-3 py-2 text-center text-sm font-bold focus:outline-none ${
                      isDark
                        ? 'border-white/15 bg-[#0d1430] text-white focus:border-emerald-400'
                        : 'border-slate-200 bg-slate-50 text-slate-900 focus:border-emerald-500'
                    }`}
                  />
                </div>

                <button
                  onClick={() => setExamStep('SUBJECTS')}
                  className={`inline-flex items-center gap-1.5 rounded-xl border px-4 py-2.5 text-xs sm:text-sm font-semibold transition-colors ${
                    isDark
                      ? 'border-white/15 bg-[#0d1430] text-slate-200 hover:text-white'
                      : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  <Plus className="h-4 w-4" />
                  আরেকটি বিষয় যোগ করুন
                </button>

                <button
                  disabled={totalSelectedChapters === 0}
                  onClick={() => {
                    setBuilderError('');
                    setExamStep('CONFIRM');
                  }}
                  className="flex-1 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 py-2.5 px-6 text-sm font-extrabold text-white transition-colors shadow-md shadow-emerald-600/20"
                >
                  এগিয়ে যান ({totalSelectedChapters})
                </button>
              </div>
            </div>
          )}

          {examStep === 'CONFIRM' && (
            /* Step 2/2 — Confirm & Start Exam */
            <div className="space-y-5">
              <div className="flex items-center justify-between">
                <button
                  onClick={() => setExamStep(activeExamSubject ? 'CHAPTERS' : 'SUBJECTS')}
                  className={`inline-flex items-center gap-2 rounded-xl border px-4 py-2 font-display text-sm sm:text-base font-bold transition-colors ${
                    isDark
                      ? 'border-white/10 bg-[#0c132c] text-white hover:border-emerald-400/50'
                      : 'border-slate-200 bg-white text-slate-900 hover:bg-slate-50 shadow-sm'
                  }`}
                >
                  <ArrowLeft className="h-4 w-4" />
                  {activeExamSubject || 'বিষয়সমূহ'}
                </button>
                <span className="rounded-full bg-emerald-600 px-3 py-1 text-xs font-bold text-white">
                  ধাপ ২/২
                </span>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div className="h-1.5 rounded-full bg-emerald-500" />
                <div className="h-1.5 rounded-full bg-emerald-500" />
              </div>

              {/* Question Type Segmented Bar */}
              <div className={`rounded-2xl border p-5 space-y-3 ${surfaceCard}`}>
                <div
                  className={`text-xs font-bold uppercase tracking-wider ${
                    isDark ? 'text-slate-400' : 'text-slate-500'
                  }`}
                >
                  প্রশ্নের ধরণ
                </div>
                <div
                  className={`grid grid-cols-3 gap-1.5 rounded-xl border p-1 ${subtleSurface}`}
                >
                  {(['MCQ', 'CQ', 'WRITTEN'] as QuestionTypeOpt[]).map((qt) => (
                    <button
                      key={qt}
                      onClick={() => setQuestionType(qt)}
                      className={`rounded-lg py-2.5 text-sm font-bold transition-all ${
                        questionType === qt
                          ? 'bg-[#1570EF] text-white shadow'
                          : isDark
                          ? 'text-slate-400 hover:text-white'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {qt}
                    </button>
                  ))}
                </div>
              </div>

              {/* Question Count + Previously Wrong Questions Toggle */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className={`rounded-2xl border p-5 space-y-2.5 ${surfaceCard}`}>
                  <div
                    className={`text-xs font-bold ${
                      isDark ? 'text-slate-300' : 'text-slate-600'
                    }`}
                  >
                    মোট প্রশ্ন সংখ্যা
                  </div>
                  <div
                    className={`flex items-center justify-between rounded-xl border px-4 py-2.5 ${subtleSurface}`}
                  >
                    <input
                      type="number"
                      min={1}
                      max={100}
                      value={questionCount}
                      onChange={(e) => setQuestionCount(Math.max(1, Number(e.target.value)))}
                      className={`w-24 bg-transparent text-base font-extrabold focus:outline-none ${
                        isDark ? 'text-white' : 'text-slate-900'
                      }`}
                    />
                    <span
                      className={`text-xs font-semibold ${
                        isDark ? 'text-slate-400' : 'text-slate-500'
                      }`}
                    >
                      টি প্রশ্ন
                    </span>
                  </div>
                </div>

                <div
                  className={`flex items-center justify-between gap-4 rounded-2xl border p-5 ${surfaceCard}`}
                >
                  <div>
                    <div
                      className={`text-sm font-bold ${
                        isDark ? 'text-white' : 'text-slate-900'
                      }`}
                    >
                      পূর্বের ভুল করা প্রশ্নসমূহ
                    </div>
                    <div
                      className={`text-xs mt-0.5 ${
                        isDark ? 'text-slate-400' : 'text-slate-500'
                      }`}
                    >
                      {selectedWrongCount > 0
                        ? `${selectedWrongCount} টি ভুল করা প্রশ্ন পাওয়া গেছে`
                        : 'কোনো ভুল করা প্রশ্ন নেই'}
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={selectedWrongCount === 0}
                    onClick={() => setOnlyWrong((v) => !v)}
                    className={`relative h-7 w-12 shrink-0 rounded-full transition-colors disabled:opacity-40 ${
                      onlyWrong
                        ? 'bg-emerald-500'
                        : isDark
                        ? 'bg-slate-700'
                        : 'bg-slate-300'
                    }`}
                  >
                    <span
                      className={`absolute top-1 h-5 w-5 rounded-full bg-white shadow transition-transform ${
                        onlyWrong ? 'left-6' : 'left-1'
                      }`}
                    />
                  </button>
                </div>
              </div>

              {/* Collapsible Selected Topics Accordion */}
              <div className={`rounded-2xl border overflow-hidden ${surfaceCard}`}>
                <button
                  onClick={() => setShowSelectedTopics((s) => !s)}
                  className={`flex w-full items-center justify-between px-5 py-4 text-sm font-bold transition-colors ${
                    isDark
                      ? 'text-slate-200 hover:bg-white/[0.03]'
                      : 'text-slate-800 hover:bg-slate-50'
                  }`}
                >
                  <span>নির্বাচিত অধ্যায়সমূহ দেখুন ({totalSelectedChapters})</span>
                  <ChevronDown
                    className={`h-4 w-4 transition-transform ${showSelectedTopics ? 'rotate-180' : ''}`}
                  />
                </button>
                {showSelectedTopics && (
                  <div
                    className={`border-t px-5 py-4 space-y-3 ${
                      isDark ? 'border-white/10' : 'border-slate-100'
                    }`}
                  >
                    {selectedEntries.map(([subjName, chs]) => (
                      <div key={subjName} className="space-y-1.5">
                        <div className="text-xs font-bold text-emerald-500">{subjName}</div>
                        <div className="flex flex-wrap gap-2">
                          {chs.map((c) => (
                            <span
                              key={c}
                              className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium ${
                                isDark
                                  ? 'border-white/15 bg-white/[0.04] text-slate-200'
                                  : 'border-slate-200 bg-slate-50 text-slate-700'
                              }`}
                            >
                              {c}
                              <button
                                onClick={() => toggleChapter(subjName, c)}
                                className="text-rose-500 hover:text-rose-400 font-bold"
                                aria-label="Remove chapter"
                              >
                                ×
                              </button>
                            </span>
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {builderError && (
                <div className="rounded-2xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-sm text-rose-500">
                  {builderError}
                </div>
              )}

              {/* Sticky Bottom Start Bar */}
              <div
                className={`sticky bottom-20 md:bottom-4 z-30 flex flex-wrap items-center gap-3 rounded-2xl border p-3.5 backdrop-blur-xl shadow-2xl ${
                  isDark
                    ? 'border-white/15 bg-[#080e24]/95'
                    : 'border-slate-200 bg-white/95'
                }`}
              >
                <div className="flex items-center gap-2">
                  <span
                    className={`text-xs font-semibold ${
                      isDark ? 'text-slate-300' : 'text-slate-600'
                    }`}
                  >
                    সময়কাল
                  </span>
                  <div
                    className={`flex items-center gap-1.5 rounded-xl border px-3 py-2 ${subtleSurface}`}
                  >
                    <input
                      type="number"
                      min={1}
                      max={180}
                      value={durationMinutes}
                      onChange={(e) => setDurationMinutes(Math.max(1, Number(e.target.value)))}
                      className={`w-12 bg-transparent text-center text-sm font-bold focus:outline-none ${
                        isDark ? 'text-white' : 'text-slate-900'
                      }`}
                    />
                    <span
                      className={`text-xs ${
                        isDark ? 'text-slate-400' : 'text-slate-500'
                      }`}
                    >
                      মিনিট
                    </span>
                  </div>
                </div>

                <button
                  disabled={startingExam || totalSelectedChapters === 0}
                  onClick={handleStartCustomExam}
                  className="flex-1 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 py-3 px-6 text-sm font-extrabold text-white transition-colors shadow-lg shadow-emerald-600/25"
                >
                  {startingExam ? 'পরীক্ষা তৈরি হচ্ছে...' : 'পরীক্ষা শুরু করুন'}
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
