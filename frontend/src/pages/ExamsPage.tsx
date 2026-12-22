import React, { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  ArrowLeft,
  Award,
  BookOpen,
  Check,
  ChevronDown,
  ChevronRight,
  Clock,
  Eye,
  FileCheck2,
  Flame,
  Lock,
  PenSquare,
  Plus,
  Search,
  Star,
} from 'lucide-react';
import { apiFetch } from '../lib/api';
import { useAuth } from '../context/AuthContext';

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
type QbTab = 'ALL' | 'MODEL' | 'SUBJECT';
type ExamMode = 'MOCK' | 'QUICK_PRACTICE';
type ExamStep = 'SUBJECTS' | 'CHAPTERS' | 'CONFIRM';
type QuestionTypeOpt = 'MCQ' | 'CQ' | 'WRITTEN';

interface SubjectVisual {
  gradient: string;
  glyph: string;
  subtitle?: string;
}

const FALLBACK_GRADIENTS = [
  'from-indigo-700 via-indigo-800 to-slate-900',
  'from-emerald-700 via-teal-800 to-slate-900',
  'from-violet-700 via-purple-800 to-slate-900',
  'from-amber-600 via-orange-700 to-amber-950',
  'from-rose-700 via-red-800 to-rose-950',
  'from-sky-700 via-blue-800 to-slate-900',
];

function getSubjectVisual(name: string, index: number): SubjectVisual {
  const n = name.toLowerCase();
  if (n.includes('বাংলা ১') || n.includes('bangla 1')) {
    return { gradient: 'from-[#9a9614] via-[#8c8510] to-[#68640b]', glyph: 'অ', subtitle: '১ম পত্র' };
  }
  if (n.includes('বাংলা ২') || n.includes('bangla 2')) {
    return { gradient: 'from-[#e59a0c] via-[#d38105] to-[#9c5903]', glyph: 'আ', subtitle: '২য় পত্র' };
  }
  if (n.includes('english 1') || n.includes('ইংরেজি ১') || n.includes('ইংরেজী ১')) {
    return { gradient: 'from-[#7f0000] via-[#660000] to-[#3f0000]', glyph: 'A', subtitle: '1st Paper' };
  }
  if (n.includes('english 2') || n.includes('ইংরেজি ২') || n.includes('ইংরেজী ২')) {
    return { gradient: 'from-[#d92626] via-[#b81c1c] to-[#7c1212]', glyph: 'a', subtitle: '2nd Paper' };
  }
  if (n.includes('higher math') || n.includes('উচ্চতর গণিত')) {
    return { gradient: 'from-[#8c7258] via-[#705841] to-[#4a3a2a]', glyph: 'π' };
  }
  if (n.includes('math') || n.includes('গণিত') || n.includes('গনিত')) {
    return { gradient: 'from-[#945308] via-[#754004] to-[#4a2602]', glyph: '△' };
  }
  if (n.includes('biology') || n.includes('জীববিজ্ঞান')) {
    return { gradient: 'from-[#5a0869] via-[#450452] to-[#2b0233]', glyph: '🧬' };
  }
  if (n.includes('physics') || n.includes('পদার্থ')) {
    return { gradient: 'from-[#062266] via-[#04194d] to-[#020f30]', glyph: '⚛' };
  }
  if (n.includes('chemistry') || n.includes('রসায়ন')) {
    return { gradient: 'from-[#4b0a5e] via-[#370647] to-[#21032b]', glyph: '⚗' };
  }
  if (n.includes('ict') || n.includes('আইসিটি') || n.includes('তথ্য')) {
    return { gradient: 'from-[#1642b8] via-[#10328f] to-[#091e59]', glyph: '</>' };
  }
  if (n.includes('bgs') || n.includes('বাংলাদেশ')) {
    return { gradient: 'from-[#2e7d09] via-[#215c06] to-[#133803]', glyph: '🌏' };
  }
  if (n.includes('agri') || n.includes('কৃষি')) {
    return { gradient: 'from-[#0c6e69] via-[#085450] to-[#043633]', glyph: '🌾' };
  }
  if (n.includes('islam') || n.includes('ইসলাম')) {
    return { gradient: 'from-[#9c3222] via-[#7a2518] to-[#4d150d]', glyph: '☪' };
  }
  if (n.includes('hindu') || n.includes('হিন্দু')) {
    return { gradient: 'from-[#b55e0d] via-[#8f4708] to-[#592b04]', glyph: 'ॐ' };
  }
  return {
    gradient: FALLBACK_GRADIENTS[index % FALLBACK_GRADIENTS.length],
    glyph: name.trim().slice(0, 2).toUpperCase(),
  };
}

const FORMAT_CARDS = [
  {
    key: 'MCQ',
    title: 'MCQ',
    subtitle: 'বহুনির্বাচনী প্রশ্ন',
    gradient: 'from-[#5b8def] to-[#3b6ce2]',
    badge: '✓',
  },
  {
    key: 'CQ',
    title: 'CQ',
    subtitle: 'সৃজনশীল প্রশ্ন',
    gradient: 'from-[#fbbf24] to-[#f59e0b]',
    badge: '✎',
  },
  {
    key: 'KA_VANDAR',
    title: 'ক ভাণ্ডার',
    subtitle: 'জ্ঞানমূলক প্রশ্ন',
    gradient: 'from-[#2563eb] to-[#1d4ed8]',
    badge: 'ক',
  },
  {
    key: 'KHA_VANDAR',
    title: 'খ ভাণ্ডার',
    subtitle: 'অনুধাবনমূলক প্রশ্ন',
    gradient: 'from-[#16a34a] to-[#15803d]',
    badge: 'খ',
  },
];

const SOURCE_FILTERS = [
  { key: 'ALL', label: 'সব' },
  { key: 'BOARD', label: 'বোর্ড' },
  { key: 'SCHOOL', label: 'স্কুল' },
  { key: 'MADRASA', label: 'মাদ্রাসা' },
  { key: 'TEST_PAPER', label: 'টেস্ট পেপার' },
];

export const ExamsPage: React.FC = () => {
  const { user, loading: authLoading } = useAuth();
  const navigate = useNavigate();

  const [data, setData] = useState<QuestionBankPayload | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  // Top hub switcher: Question Bank vs Exam
  const [hub, setHub] = useState<MainHub>('QUESTION_BANK');

  // Question Bank state
  const [qbTab, setQbTab] = useState<QbTab>('ALL');
  const [qbSearch, setQbSearch] = useState('');
  const [selectedQbSubject, setSelectedQbSubject] = useState<string | null>(null);
  const [selectedQbFormat, setSelectedQbFormat] = useState<string | null>(null);
  const [sourceFilter, setSourceFilter] = useState('ALL');
  const [examSearch, setExamSearch] = useState('');

  // Mock Exam / Quick Practice Builder state (Steps 0 -> 1/2 -> 2/2)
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

  // STRICT AUTH GATE: No question bank or exams visible before login
  if (authLoading) {
    return (
      <div className="mx-auto max-w-6xl px-4 py-12 space-y-6">
        <div className="h-24 rounded-3xl skeleton-shimmer" />
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((n) => (
            <div key={n} className="h-44 rounded-2xl skeleton-shimmer" />
          ))}
        </div>
      </div>
    );
  }

  if (!user) {
    return (
      <div className="mx-auto max-w-2xl px-4 py-20 text-center">
        <div className="glass-card rounded-3xl border border-indigo-500/25 p-8 sm:p-12 space-y-6">
          <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl bg-gradient-to-br from-indigo-600 to-violet-600 text-white shadow-lg shadow-violet-600/30">
            <Lock className="h-8 w-8" />
          </div>
          <div className="space-y-2">
            <h1 className="font-display text-2xl sm:text-3xl font-extrabold text-white">
              প্রশ্নব্যাংক ও পরীক্ষা দেখতে লগইন করুন
            </h1>
            <p className="text-sm text-slate-400 leading-relaxed">
              প্রতিটি শিক্ষার্থীর বিষয়, অধ্যায়, টপিক প্রোগ্রেস, ভুল করা প্রশ্ন ও পার্সোনাল মক টেস্ট আলাদা। লগইন করার পর আপনার নিজস্ব প্রশ্নব্যাংক ও পরীক্ষা চালু হবে।
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
            <Link
              to="/auth"
              className="learnix-gradient-btn rounded-xl px-7 py-3 text-sm font-bold text-white"
            >
              লগইন করুন / Sign In
            </Link>
            <Link
              to="/courses"
              className="rounded-xl border border-white/15 bg-white/[0.04] px-6 py-3 text-sm font-semibold text-slate-200 hover:bg-white/[0.08] transition-colors"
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
        label: selectedQbFormat ? `${selectedQbSubject}-${selectedQbFormat}` : selectedQbSubject,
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

  return (
    <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 py-6 pb-28 space-y-6">
      {/* Top Breadcrumb + Personal Streak & Points Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-4">
        <div className="flex items-center gap-1.5 text-xs sm:text-sm text-slate-400">
          {breadcrumbs.map((bc, idx) => (
            <React.Fragment key={`${bc.label}-${idx}`}>
              {idx > 0 && <ChevronRight className="h-3.5 w-3.5 text-slate-500" />}
              {bc.onClick && idx < breadcrumbs.length - 1 ? (
                <button
                  onClick={bc.onClick}
                  className="hover:text-white transition-colors font-medium"
                >
                  {bc.label}
                </button>
              ) : (
                <span className="font-semibold text-white">{bc.label}</span>
              )}
            </React.Fragment>
          ))}
        </div>

        {data?.userSummary && (
          <div className="flex flex-wrap items-center gap-2">
            {data.classification && (
              <div className="flex items-center gap-1.5 rounded-full border border-indigo-400/30 bg-indigo-500/15 px-3 py-1 text-xs font-semibold text-indigo-200">
                {data.classification.className} · {data.classification.groupName} · {data.classification.batchName}
              </div>
            )}
            <div className="flex items-center gap-1.5 rounded-full border border-white/10 bg-[#0d1430] px-3 py-1 text-xs font-bold text-slate-200">
              <Flame className="h-3.5 w-3.5 text-orange-400" />
              {data.userSummary.streakDays}
            </div>
            <div className="flex items-center gap-1.5 rounded-full border border-amber-400/25 bg-amber-500/10 px-3 py-1 text-xs font-bold text-amber-200">
              <Star className="h-3.5 w-3.5 fill-amber-400 text-amber-400" />
              {data.userSummary.points} পয়েন্ট
            </div>
          </div>
        )}
      </div>

      {/* Screenshot 1: Two Big Mode Cards (প্রশ্নব্যাংক | পরীক্ষা) */}
      <div className="grid grid-cols-2 gap-4 rounded-3xl border border-indigo-500/20 bg-[#0b1128]/90 p-3 sm:p-4 max-w-xl mx-auto">
        <button
          onClick={() => {
            setHub('QUESTION_BANK');
            setSelectedQbSubject(null);
            setSelectedQbFormat(null);
          }}
          className={`flex flex-col items-center justify-center gap-2.5 rounded-2xl py-4 px-3 transition-all ${
            hub === 'QUESTION_BANK'
              ? 'bg-gradient-to-b from-amber-500/20 to-amber-600/10 border border-amber-400/45 shadow-lg shadow-amber-500/10'
              : 'border border-transparent hover:bg-white/[0.04]'
          }`}
        >
          <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-gradient-to-b from-amber-400 to-amber-600 text-[#451a03] shadow-md">
            <BookOpen className="h-6 w-6 stroke-[2.2]" />
          </div>
          <span className="font-display text-sm sm:text-base font-bold text-white">প্রশ্নব্যাংক</span>
        </button>

        <button
          onClick={() => {
            setHub('EXAM');
            setExamStep('SUBJECTS');
          }}
          className={`flex flex-col items-center justify-center gap-2.5 rounded-2xl py-4 px-3 transition-all ${
            hub === 'EXAM'
              ? 'bg-gradient-to-b from-rose-500/20 to-pink-600/10 border border-rose-400/45 shadow-lg shadow-rose-500/10'
              : 'border border-transparent hover:bg-white/[0.04]'
          }`}
        >
          <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-gradient-to-br from-rose-400 to-rose-600 text-white shadow-md">
            <PenSquare className="h-6 w-6 stroke-[2.2]" />
          </div>
          <span className="font-display text-sm sm:text-base font-bold text-white">পরীক্ষা</span>
        </button>
      </div>

      {error && (
        <div className="rounded-2xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-sm text-rose-200">
          {error}
        </div>
      )}

      {loading ? (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
          {[1, 2, 3, 4, 5, 6, 7, 8].map((n) => (
            <div key={n} className="h-44 rounded-2xl skeleton-shimmer" />
          ))}
        </div>
      ) : hub === 'QUESTION_BANK' ? (
        /* ==============================================================
           HUB A: প্রশ্নব্যাংক (Screenshots 2, 3, 4, 5, 6)
           ============================================================== */
        !selectedQbSubject ? (
          <div className="space-y-6">
            {/* Filter Pills + Search */}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <button
                  onClick={() => setQbTab(qbTab === 'MODEL' ? 'ALL' : 'MODEL')}
                  className={`rounded-full px-5 py-2 text-xs sm:text-sm font-bold transition-all ${
                    qbTab === 'MODEL' || qbTab === 'ALL'
                      ? 'bg-emerald-600 text-white shadow-lg shadow-emerald-600/25'
                      : 'border border-white/15 bg-[#0d1430] text-slate-300 hover:text-white'
                  }`}
                >
                  মডেল টেস্ট
                </button>
                <button
                  onClick={() => setQbTab(qbTab === 'SUBJECT' ? 'ALL' : 'SUBJECT')}
                  className={`rounded-full px-5 py-2 text-xs sm:text-sm font-bold transition-all ${
                    qbTab === 'SUBJECT'
                      ? 'bg-emerald-600 text-white shadow-lg shadow-emerald-600/25'
                      : 'border border-white/15 bg-[#0d1430] text-slate-300 hover:text-white'
                  }`}
                >
                  বিষয়
                </button>
              </div>

              <div className="relative w-full sm:w-80">
                <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  value={qbSearch}
                  onChange={(e) => setQbSearch(e.target.value)}
                  placeholder="প্রশ্নব্যাংক খুঁজো..."
                  className="w-full rounded-full border border-indigo-500/25 bg-[#0d1430] py-2.5 pl-10 pr-4 text-sm text-white placeholder-slate-400 focus:border-emerald-400 focus:outline-none"
                />
              </div>
            </div>

            {/* Model Tests Section (Screenshot 2) */}
            {(qbTab === 'ALL' || qbTab === 'MODEL') && filteredModelTests.length > 0 && (
              <section className="rounded-3xl border border-emerald-500/20 bg-emerald-950/20 p-5 sm:p-6 space-y-4">
                <h2 className="font-display text-lg font-extrabold text-white">মডেল টেস্ট</h2>
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-4">
                  {filteredModelTests.map((mt) => (
                      <Link
                        key={mt.id}
                        to={`/exams/${mt.id}/study`}
                        className="group relative flex aspect-square flex-col justify-between overflow-hidden rounded-2xl bg-gradient-to-br from-[#7f1018] via-[#5c0b12] to-[#2e0509] p-4 shadow-lg border border-rose-500/25 hover:scale-[1.02] transition-transform"
                      >
                      <div className="flex justify-end">
                        {mt.isLive && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-rose-600 px-2.5 py-0.5 text-[11px] font-bold text-white shadow">
                            <span className="h-1.5 w-1.5 rounded-full bg-white animate-pulse" />
                            Live
                          </span>
                        )}
                      </div>
                      <div className="text-center px-1">
                        <div className="font-display text-base sm:text-lg font-extrabold text-white leading-snug drop-shadow">
                          {mt.title}
                        </div>
                        <div className="mt-1.5 text-[11px] text-rose-200/80">
                          {mt.durationMinutes} মিনিট · {mt.questionCount} টি প্রশ্ন
                        </div>
                      </div>
                      <div className="text-[11px] font-semibold text-rose-200/90 text-center">
                        {mt.subject}
                      </div>
                    </Link>
                  ))}
                </div>
              </section>
            )}

            {/* Subjects Grid Section (Screenshots 3 & 4) */}
            {(qbTab === 'ALL' || qbTab === 'SUBJECT') && (
              <section className="rounded-3xl border border-indigo-500/20 bg-[#0b132b]/80 p-5 sm:p-6 space-y-4">
                <h2 className="font-display text-lg font-extrabold text-white">বিষয়</h2>
                {filteredSubjects.length === 0 ? (
                  <div className="py-12 text-center text-sm text-slate-400">
                    কোনো বিষয় পাওয়া যায়নি।
                  </div>
                ) : (
                  <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-4">
                    {filteredSubjects.map((subj, idx) => {
                      const vis = getSubjectVisual(subj.name, idx);
                      return (
                        <button
                          key={subj.name}
                          onClick={() => {
                            setSelectedQbSubject(subj.name);
                            setSelectedQbFormat(null);
                          }}
                          className={`group relative flex aspect-[1.08/1] flex-col justify-between overflow-hidden rounded-2xl bg-gradient-to-br ${vis.gradient} p-4 sm:p-5 text-left shadow-lg hover:scale-[1.02] transition-transform`}
                        >
                          <div className="relative z-10">
                            <div className="font-display text-lg sm:text-xl font-extrabold text-white leading-tight drop-shadow-sm">
                              {subj.name}
                            </div>
                            {vis.subtitle && (
                              <div className="text-xs font-medium text-white/85 mt-0.5">
                                {vis.subtitle}
                              </div>
                            )}
                            <div className="mt-2 inline-flex rounded-full bg-black/25 px-2.5 py-0.5 text-[11px] font-semibold text-white/90">
                              {subj.totalQuestions} টি প্রশ্ন · {subj.chapters.length} অধ্যায়
                            </div>
                          </div>

                          <div className="pointer-events-none select-none self-end text-5xl sm:text-6xl font-black text-white/25 group-hover:text-white/35 transition-colors leading-none">
                            {vis.glyph}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                )}
              </section>
            )}
          </div>
        ) : !selectedQbFormat ? (
          /* Screenshot 5: Subject Detail -> MCQ / CQ / ক ভাণ্ডার / খ ভাণ্ডার */
          <div className="space-y-6">
            <button
              onClick={() => setSelectedQbSubject(null)}
              className="inline-flex items-center gap-2 font-display text-xl font-extrabold text-white hover:text-violet-300 transition-colors"
            >
              <ArrowLeft className="h-5 w-5" />
              {selectedQbSubject}
            </button>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
              {FORMAT_CARDS.map((fc) => {
                const count = activeQbSubjectObj?.formats[fc.key] || 0;
                return (
                  <button
                    key={fc.key}
                    onClick={() => {
                      setSelectedQbFormat(fc.key);
                      setSourceFilter('ALL');
                      setExamSearch('');
                    }}
                    className={`group relative flex aspect-[1.08/1] flex-col justify-between overflow-hidden rounded-2xl bg-gradient-to-br ${fc.gradient} p-5 text-left shadow-lg hover:scale-[1.02] transition-transform`}
                  >
                    <div>
                      <div className="font-display text-2xl font-extrabold text-white drop-shadow">
                        {fc.title}
                      </div>
                      <div className="text-xs font-medium text-white/85 mt-1">{fc.subtitle}</div>
                      <div className="mt-2 inline-flex rounded-full bg-black/20 px-2.5 py-0.5 text-[11px] font-bold text-white">
                        {count} টি সেট
                      </div>
                    </div>
                    <div className="self-end text-5xl font-black text-white/25 group-hover:text-white/40 transition-colors leading-none">
                      {fc.badge}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        ) : (
          /* Screenshot 6: Subject Format Exam List (Board/School/Madrasa + Topic-wise + Practice) */
          <div className="space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <button
                onClick={() => setSelectedQbFormat(null)}
                className="inline-flex items-center gap-2 font-display text-xl font-extrabold text-white hover:text-violet-300 transition-colors"
              >
                <ArrowLeft className="h-5 w-5" />
                {selectedQbSubject}-{selectedQbFormat.replace('_', ' ')}
              </button>

              <div className="flex items-center gap-2.5">
                <button
                  onClick={() => {
                    setHub('EXAM');
                    setExamMode('MOCK');
                    setActiveExamSubject(selectedQbSubject);
                    setExamStep('CHAPTERS');
                  }}
                  className="inline-flex items-center gap-2 rounded-xl border border-white/15 bg-[#0d1430] px-4 py-2 text-xs sm:text-sm font-semibold text-slate-200 hover:border-violet-400/50 hover:text-white transition-colors"
                >
                  <Eye className="h-4 w-4" />
                  টপিক ভিত্তিক প্রশ্ন
                </button>
                <button
                  onClick={() => {
                    setHub('EXAM');
                    setExamMode('QUICK_PRACTICE');
                    setActiveExamSubject(selectedQbSubject);
                    setExamStep('CHAPTERS');
                  }}
                  className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-4 py-2 text-xs sm:text-sm font-bold text-white hover:bg-emerald-500 transition-colors shadow-lg shadow-emerald-600/25"
                >
                  <PenSquare className="h-4 w-4" />
                  প্র্যাকটিস
                </button>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2">
                {SOURCE_FILTERS.map((sf) => (
                  <button
                    key={sf.key}
                    onClick={() => setSourceFilter(sf.key)}
                    className={`rounded-full px-4 py-1.5 text-xs font-semibold transition-all ${
                      sourceFilter === sf.key
                        ? 'bg-emerald-500/20 border border-emerald-400/50 text-emerald-200'
                        : 'border border-white/15 bg-[#0d1430] text-slate-300 hover:text-white'
                    }`}
                  >
                    {sf.label}
                  </button>
                ))}
              </div>

              <div className="relative w-full sm:w-72">
                <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  value={examSearch}
                  onChange={(e) => setExamSearch(e.target.value)}
                  placeholder="Search for exams..."
                  className="w-full rounded-full border border-indigo-500/25 bg-[#0d1430] py-2 pl-10 pr-4 text-xs sm:text-sm text-white placeholder-slate-400 focus:border-emerald-400 focus:outline-none"
                />
              </div>
            </div>

            {activeQbExams.length === 0 ? (
              <div className="glass-panel rounded-2xl p-12 text-center space-y-2">
                <p className="font-display text-base font-bold text-white">এই ক্যাটাগরিতে এখনো কোনো প্রশ্ন সেট যোগ করা হয়নি</p>
                <p className="text-xs text-slate-400">অন্য ফিল্টার বা "সব" সিলেক্ট করে দেখুন।</p>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                {activeQbExams.map((ex) => (
                  <Link
                    key={ex.id}
                    to={`/exams/${ex.id}/study`}
                    className="glass-card rounded-2xl p-4 sm:p-5 hover:border-emerald-400/45 transition-all space-y-3"
                  >
                    <h3 className="font-display text-base font-bold text-white leading-snug">
                      {ex.title}
                    </h3>
                    <div className="flex flex-wrap items-center gap-3 text-xs text-slate-300">
                      <span className="inline-flex items-center gap-1 text-emerald-300">
                        <FileCheck2 className="h-3.5 w-3.5" />
                        {ex.questionCount} টি প্রশ্ন
                      </span>
                      <span className="inline-flex items-center gap-1 text-amber-300">
                        <Award className="h-3.5 w-3.5" />
                        মোট {ex.totalMarks} মার্কস
                      </span>
                      <span className="inline-flex items-center gap-1 text-sky-300 font-semibold">
                        <Eye className="h-3.5 w-3.5" />
                        প্রশ্ন ও উত্তর দেখুন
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
           HUB B: পরীক্ষা — Mock Exam & Quick Practice (Screenshots 7, 8, 9)
           ============================================================== */
        <div className="space-y-6 max-w-5xl mx-auto">
          {examStep === 'SUBJECTS' && (
            <>
              {/* Screenshot 7: Segmented Toggle (মক পরীক্ষা | দ্রুত প্র্যাকটিস) */}
              <div className="mx-auto flex max-w-md rounded-full border border-white/10 bg-[#0d1430] p-1">
                <button
                  onClick={() => setExamMode('MOCK')}
                  className={`flex-1 rounded-full py-2.5 text-sm font-bold transition-all ${
                    examMode === 'MOCK'
                      ? 'bg-white text-slate-950 shadow'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  মক পরীক্ষা
                </button>
                <button
                  onClick={() => setExamMode('QUICK_PRACTICE')}
                  className={`flex-1 rounded-full py-2.5 text-sm font-bold transition-all ${
                    examMode === 'QUICK_PRACTICE'
                      ? 'bg-white text-slate-950 shadow'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  দ্রুত প্র্যাকটিস
                </button>
              </div>

              {modelTests.length > 0 && (
                <div className="space-y-3 pt-2">
                  <h2 className="font-display text-lg font-extrabold text-white">মডেল টেস্ট ও লাইভ পরীক্ষা</h2>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
                    {modelTests.map((mt) => (
                      <Link
                        key={mt.id}
                        to={`/exams/${mt.id}/take`}
                        className="rounded-2xl border border-rose-500/25 bg-[#0d1430] p-4 hover:border-emerald-400/50 transition-all space-y-2"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-bold text-emerald-300">{mt.subject}</span>
                          {mt.isLive && (
                            <span className="rounded-full bg-rose-600 px-2 py-0.5 text-[10px] font-bold text-white">
                              Live
                            </span>
                          )}
                        </div>
                        <div className="font-display text-sm sm:text-base font-bold text-white">
                          {mt.title}
                        </div>
                        <div className="flex items-center gap-3 text-xs text-slate-400">
                          <span className="inline-flex items-center gap-1">
                            <Clock className="h-3.5 w-3.5 text-rose-300" />
                            {mt.durationMinutes} মিনিট
                          </span>
                          <span className="inline-flex items-center gap-1">
                            <FileCheck2 className="h-3.5 w-3.5 text-emerald-300" />
                            {mt.questionCount} টি প্রশ্ন
                          </span>
                        </div>
                      </Link>
                    ))}
                  </div>
                </div>
              )}

              <div className="flex items-center justify-between">
                <h2 className="font-display text-lg font-extrabold text-white">টপিক সিলেক্ট করো</h2>
                {totalSelectedChapters > 0 && (
                  <button
                    onClick={() => setExamStep('CONFIRM')}
                    className="rounded-xl bg-emerald-600 px-4 py-2 text-xs font-bold text-white hover:bg-emerald-500"
                  >
                    এগিয়ে যাও ({totalSelectedChapters} টপিক সিলেক্টেড)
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
                      className="relative overflow-hidden rounded-2xl border border-indigo-500/20 bg-[#0d1430] px-5 py-4 text-left hover:border-emerald-400/50 transition-all"
                    >
                      <div className="flex items-center justify-between gap-3">
                        <div className="flex items-center gap-3.5">
                          <span
                            className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br ${vis.gradient} text-sm font-extrabold text-white shadow`}
                          >
                            {vis.glyph}
                          </span>
                          <div>
                            <div className="font-display text-sm sm:text-base font-bold text-white">
                              {subj.name}
                            </div>
                            <div className="text-[11px] text-slate-400">
                              {subj.solvedQuestions}/{subj.totalQuestions} টি প্রশ্ন
                            </div>
                          </div>
                        </div>

                        {pickedCount > 0 && (
                          <span className="rounded-full bg-emerald-500/20 border border-emerald-400/40 px-2.5 py-0.5 text-[11px] font-bold text-emerald-300">
                            {pickedCount} সিলেক্টেড
                          </span>
                        )}
                      </div>

                      <div className="absolute bottom-0 left-0 right-0 h-1 bg-white/5">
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
            /* Screenshot 8: Step 1/2 — Chapter/Topic Multi-Select */
            <div className="space-y-5">
              <button
                onClick={() => setExamStep('SUBJECTS')}
                className="inline-flex items-center gap-2 font-display text-base font-bold text-white hover:text-emerald-300"
              >
                <ArrowLeft className="h-4 w-4" />
                {activeExamSubjectObj.name}
              </button>

              {modelTests.length > 0 && (
                <div className="space-y-3 pt-2">
                  <h2 className="font-display text-lg font-extrabold text-white">মডেল টেস্ট ও লাইভ পরীক্ষা</h2>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
                    {modelTests.map((mt) => (
                      <Link
                        key={mt.id}
                        to={`/exams/${mt.id}/take`}
                        className="rounded-2xl border border-rose-500/25 bg-[#0d1430] p-4 hover:border-emerald-400/50 transition-all space-y-2"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-bold text-emerald-300">{mt.subject}</span>
                          {mt.isLive && (
                            <span className="rounded-full bg-rose-600 px-2 py-0.5 text-[10px] font-bold text-white">
                              Live
                            </span>
                          )}
                        </div>
                        <div className="font-display text-sm sm:text-base font-bold text-white">
                          {mt.title}
                        </div>
                        <div className="flex items-center gap-3 text-xs text-slate-400">
                          <span className="inline-flex items-center gap-1">
                            <Clock className="h-3.5 w-3.5 text-rose-300" />
                            {mt.durationMinutes} মিনিট
                          </span>
                          <span className="inline-flex items-center gap-1">
                            <FileCheck2 className="h-3.5 w-3.5 text-emerald-300" />
                            {mt.questionCount} টি প্রশ্ন
                          </span>
                        </div>
                      </Link>
                    ))}
                  </div>
                </div>
              )}

              <div className="flex items-center justify-between">
                <h2 className="font-display text-lg font-extrabold text-white">টপিক সিলেক্ট করো</h2>
                <span className="rounded-full bg-emerald-500/20 px-3 py-1 text-xs font-bold text-emerald-300">
                  ১/২ স্টেপস
                </span>
              </div>

              {/* 2-Step Progress Bar */}
              <div className="grid grid-cols-2 gap-2">
                <div className="h-1.5 rounded-full bg-emerald-500" />
                <div className="h-1.5 rounded-full bg-white/10" />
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
                          ? 'border-emerald-400 bg-emerald-500/15'
                          : 'border-indigo-500/20 bg-[#0d1430] hover:border-indigo-400/40'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-3">
                        <div className="flex items-center gap-3 min-w-0">
                          <span
                            className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-md border ${
                              checked
                                ? 'border-emerald-400 bg-emerald-500 text-white'
                                : 'border-slate-500 bg-transparent'
                            }`}
                          >
                            {checked && <Check className="h-3.5 w-3.5 stroke-[3]" />}
                          </span>
                          <span className="text-sm font-semibold text-white truncate">{ch.name}</span>
                        </div>
                        <span className="shrink-0 text-xs text-slate-400">
                          {ch.solvedQuestions}/{ch.totalQuestions} টি প্রশ্ন
                        </span>
                      </div>

                      <div className="absolute bottom-0 left-0 right-0 h-1 bg-white/5">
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
              <div className="sticky bottom-20 md:bottom-4 z-30 flex flex-wrap items-center gap-3 rounded-2xl border border-indigo-500/25 bg-[#080e24]/95 p-3.5 backdrop-blur-xl shadow-2xl">
                <div className="flex items-center gap-2">
                  <span className="text-xs font-semibold text-slate-300">প্রশ্ন সংখ্যা</span>
                  <input
                    type="number"
                    min={1}
                    max={100}
                    value={questionCount}
                    onChange={(e) => setQuestionCount(Math.max(1, Number(e.target.value)))}
                    className="w-16 rounded-xl border border-white/15 bg-[#0d1430] px-3 py-2 text-center text-sm font-bold text-white focus:border-emerald-400 focus:outline-none"
                  />
                </div>

                <button
                  onClick={() => setExamStep('SUBJECTS')}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-[#0d1430] px-4 py-2.5 text-xs sm:text-sm font-semibold text-slate-200 hover:text-white"
                >
                  <Plus className="h-4 w-4" />
                  আরেকটি বিষয়
                </button>

                <button
                  disabled={totalSelectedChapters === 0}
                  onClick={() => {
                    setBuilderError('');
                    setExamStep('CONFIRM');
                  }}
                  className="flex-1 rounded-xl bg-emerald-700 hover:bg-emerald-600 disabled:opacity-40 py-2.5 px-6 text-sm font-extrabold text-white transition-colors"
                >
                  এগিয়ে যাও
                </button>
              </div>
            </div>
          )}

          {examStep === 'CONFIRM' && (
            /* Screenshot 9: Step 2/2 — Confirm & Start Exam */
            <div className="space-y-5">
              <button
                onClick={() => setExamStep(activeExamSubject ? 'CHAPTERS' : 'SUBJECTS')}
                className="inline-flex items-center gap-2 font-display text-base font-bold text-white hover:text-emerald-300"
              >
                <ArrowLeft className="h-4 w-4" />
                {activeExamSubject || 'বিষয়সমূহ'}
              </button>

              <div className="flex items-center justify-between">
                <h2 className="font-display text-lg font-extrabold text-white">নিশ্চিত করো</h2>
                <span className="rounded-full bg-emerald-500/20 px-3 py-1 text-xs font-bold text-emerald-300">
                  ২/২ স্টেপস
                </span>
              </div>

              {/* 2-Step Progress Bar (Both Filled) */}
              <div className="grid grid-cols-2 gap-2">
                <div className="h-1.5 rounded-full bg-emerald-500" />
                <div className="h-1.5 rounded-full bg-emerald-500" />
              </div>

              {/* Question Type Segmented Bar */}
              <div className="space-y-2">
                <div className="text-xs font-semibold text-slate-300">প্রশ্নের ধরণ</div>
                <div className="grid grid-cols-3 rounded-2xl border border-white/10 bg-[#0d1430] p-1">
                  {(['MCQ', 'CQ', 'WRITTEN'] as QuestionTypeOpt[]).map((qt) => (
                    <button
                      key={qt}
                      onClick={() => setQuestionType(qt)}
                      className={`rounded-xl py-2.5 text-sm font-bold transition-all ${
                        questionType === qt
                          ? 'bg-[#7c2d68] text-white shadow'
                          : 'text-slate-400 hover:text-white'
                      }`}
                    >
                      {qt}
                    </button>
                  ))}
                </div>
              </div>

              {/* Question Count + Previously Wrong Questions Toggle */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="rounded-2xl border border-white/10 bg-[#0d1430] p-4 space-y-2">
                  <div className="text-xs font-bold text-slate-300">মোট প্রশ্ন সংখ্যা</div>
                  <div className="flex items-center justify-between rounded-xl border border-white/10 bg-[#080d22] px-3.5 py-2.5">
                    <input
                      type="number"
                      min={1}
                      max={100}
                      value={questionCount}
                      onChange={(e) => setQuestionCount(Math.max(1, Number(e.target.value)))}
                      className="w-24 bg-transparent text-sm font-bold text-white focus:outline-none"
                    />
                    <span className="text-xs text-slate-400">টি প্রশ্ন</span>
                  </div>
                </div>

                <div className="flex items-center justify-between gap-4 rounded-2xl border border-white/10 bg-[#0d1430] p-4">
                  <div>
                    <div className="text-sm font-bold text-white">
                      সিলেক্টেড টপিকের পূর্বের ভুল করা প্রশ্নসমূহ
                    </div>
                    <div className="text-xs text-slate-400 mt-0.5">
                      {selectedWrongCount > 0
                        ? `${selectedWrongCount} টি ভুল করা প্রশ্ন আছে`
                        : 'কোনো ভুল করা প্রশ্ন নেই'}
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={selectedWrongCount === 0}
                    onClick={() => setOnlyWrong((v) => !v)}
                    className={`relative h-7 w-12 shrink-0 rounded-full transition-colors disabled:opacity-40 ${
                      onlyWrong ? 'bg-emerald-500' : 'bg-slate-600'
                    }`}
                  >
                    <span
                      className={`absolute top-1 h-5 w-5 rounded-full bg-white transition-transform ${
                        onlyWrong ? 'left-6' : 'left-1'
                      }`}
                    />
                  </button>
                </div>
              </div>

              {/* Collapsible Selected Topics Accordion */}
              <div className="rounded-2xl border border-white/10 bg-[#0d1430] overflow-hidden">
                <button
                  onClick={() => setShowSelectedTopics((s) => !s)}
                  className="flex w-full items-center justify-between px-4 py-3.5 text-sm font-semibold text-slate-200 hover:bg-white/[0.03]"
                >
                  <span>সিলেক্টেড টপিকস দেখতে এখানে ট্যাপ করো ({totalSelectedChapters})</span>
                  <ChevronDown
                    className={`h-4 w-4 transition-transform ${showSelectedTopics ? 'rotate-180' : ''}`}
                  />
                </button>
                {showSelectedTopics && (
                  <div className="border-t border-white/10 px-4 py-3 space-y-3">
                    {selectedEntries.map(([subjName, chs]) => (
                      <div key={subjName} className="space-y-1.5">
                        <div className="text-xs font-bold text-emerald-300">{subjName}</div>
                        <div className="flex flex-wrap gap-2">
                          {chs.map((c) => (
                            <span
                              key={c}
                              className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/[0.04] px-3 py-1 text-xs text-slate-200"
                            >
                              {c}
                              <button
                                onClick={() => toggleChapter(subjName, c)}
                                className="text-rose-400 hover:text-rose-300 font-bold"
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
                <div className="rounded-2xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-sm text-rose-200">
                  {builderError}
                </div>
              )}

              {/* Sticky Bottom Start Bar */}
              <div className="sticky bottom-20 md:bottom-4 z-30 flex flex-wrap items-center gap-3 rounded-2xl border border-indigo-500/25 bg-[#080e24]/95 p-3.5 backdrop-blur-xl shadow-2xl">
                <div className="flex items-center gap-2">
                  <span className="text-xs font-semibold text-slate-300">মোট সময়</span>
                  <div className="flex items-center gap-1.5 rounded-xl border border-white/15 bg-[#0d1430] px-3 py-2">
                    <input
                      type="number"
                      min={1}
                      max={180}
                      value={durationMinutes}
                      onChange={(e) => setDurationMinutes(Math.max(1, Number(e.target.value)))}
                      className="w-12 bg-transparent text-center text-sm font-bold text-white focus:outline-none"
                    />
                    <span className="text-xs text-slate-400">মিনিট</span>
                  </div>
                </div>

                <button
                  disabled={startingExam || totalSelectedChapters === 0}
                  onClick={handleStartCustomExam}
                  className="flex-1 rounded-xl bg-emerald-700 hover:bg-emerald-600 disabled:opacity-40 py-3 px-6 text-sm font-extrabold text-white transition-colors shadow-lg shadow-emerald-700/25"
                >
                  {startingExam ? 'পরীক্ষা তৈরি হচ্ছে...' : 'পরীক্ষা শুরু করো'}
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
