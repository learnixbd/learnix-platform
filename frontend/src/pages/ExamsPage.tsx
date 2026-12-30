import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { apiFetch } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { useLearnixTheme } from '../lib/theme';
import { MathText } from '../components/MathText';

interface ChapterNode {
  name: string;
  totalQuestions: number;
}

interface SubjectNode {
  name: string;
  totalQuestions: number;
  formats?: Record<string, number>;
  chapters: ChapterNode[];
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
  };
  modelTests: ModelTestItem[];
  subjects: SubjectNode[];
}

interface LeaderboardEntry {
  rank: number;
  userId?: string;
  name: string;
  points: number;
  solved?: number;
  isMe?: boolean;
}

interface LeaderboardResponse {
  entries: LeaderboardEntry[];
  myRank: number;
  myPoints: number;
  pointsToNext: number;
}

interface StudyOrExamQuestion {
  id: string;
  prompt: string;
  opts: string[];
  optIds: string[];
  ansIdx: number;
  correctAnswerText: string;
  exp: string;
}

interface SubjectCardItem {
  key: string;
  bnName: string;
  backendName: string;
  color: string;
  iconSvgOrChar: 'religion' | 'bgs' | 'ict' | 'biology' | 'chemistry' | 'physics' | string;
  count: number;
  chapters: string[];
  formats?: Record<string, number> | null;
}

type DrillViewId =
  | null
  | 'TYPES'
  | 'SELECT_SUBJECT_FOR_EXAM'
  | 'CHAPTERS'
  | 'READ_BANK'
  | 'BUILDER'
  | 'FULL_EXAM'
  | 'QUICK_ONE'
  | 'RESULT'
  | 'REVIEW'
  | 'LEADERBOARD';

const bn = (n: string | number): string =>
  String(n).replace(/\d/g, (d) => '০১২৩৪৫৬৭৮৯'[Number(d)]);

const OPTION_LETTERS = ['ক', 'খ', 'গ', 'ঘ', 'ঙ', 'চ'];

const FORMAT_TYPES: Array<{
  label: string;
  bg: string;
  emoji: string;
  code: 'MCQ' | 'CQ' | 'KA_VANDAR' | 'KHA_VANDAR';
}> = [
  { label: 'MCQ', bg: '#e8ae0c', emoji: '📝', code: 'MCQ' },
  { label: 'CQ', bg: '#e02a20', emoji: '📄', code: 'CQ' },
  { label: 'ক ভাণ্ডার', bg: '#2a65ee', emoji: '📚', code: 'KA_VANDAR' },
  { label: 'খ ভাণ্ডার', bg: '#1e8c36', emoji: '📗', code: 'KHA_VANDAR' },
];

const SUBJECT_TEMPLATES: Array<{
  key: string;
  match: string[];
  bn: string;
  color: string;
  defCnt: number;
  icon: string;
}> = [
  {
    key: 'religion',
    match: ['religion', 'ধর্ম', 'ইসলাম'],
    bn: 'ধর্ম ও নৈতিক শিক্ষা',
    color: '#3b35b0',
    defCnt: 3161,
    icon: 'religion',
  },
  {
    key: 'bgs',
    match: ['bangladesh', 'global', 'bgs', 'বাংলাদেশ ও বিশ্বপরিচয়'],
    bn: 'বাংলাদেশ ও বিশ্বপরিচয়',
    color: '#056647',
    defCnt: 3429,
    icon: 'bgs',
  },
  {
    key: 'ict',
    match: ['ict', 'information', 'তথ্য ও যোগাযোগ'],
    bn: 'তথ্য ও যোগাযোগ প্রযুক্তি',
    color: '#2c0d8c',
    defCnt: 1838,
    icon: 'ict',
  },
  {
    key: 'biology',
    match: ['biology', 'জীববিজ্ঞান'],
    bn: 'জীববিজ্ঞান',
    color: '#0b6b2e',
    defCnt: 2385,
    icon: 'biology',
  },
  {
    key: 'chemistry',
    match: ['chemistry', 'রসায়ন'],
    bn: 'রসায়ন',
    color: '#6a0d85',
    defCnt: 2661,
    icon: 'chemistry',
  },
  {
    key: 'physics',
    match: ['physics', 'পদার্থবিজ্ঞান'],
    bn: 'পদার্থবিজ্ঞান',
    color: '#0b3da8',
    defCnt: 2727,
    icon: 'physics',
  },
  {
    key: 'higher-math',
    match: ['higher math', 'উচ্চতর গণিত'],
    bn: 'উচ্চতর গণিত',
    color: '#7a4300',
    defCnt: 3769,
    icon: 'π',
  },
  {
    key: 'general-math',
    match: ['general math', 'সাধারণ গণিত', 'গণিত'],
    bn: 'সাধারণ গণিত',
    color: '#b4430c',
    defCnt: 4650,
    icon: 'Σ',
  },
  {
    key: 'english-2',
    match: ['english 2nd', 'ইংরেজি ২য়'],
    bn: 'ইংরেজি ২য় পত্র',
    color: '#c01c22',
    defCnt: 210,
    icon: 'a',
  },
  {
    key: 'english-1',
    match: ['english 1st', 'ইংরেজি ১ম'],
    bn: 'ইংরেজি ১ম পত্র',
    color: '#8f0a14',
    defCnt: 1358,
    icon: 'A',
  },
  {
    key: 'bangla-2',
    match: ['bangla 2nd', 'বাংলা ২য়'],
    bn: 'বাংলা ২য় পত্র',
    color: '#c67b00',
    defCnt: 3185,
    icon: 'আ',
  },
  {
    key: 'bangla-1',
    match: ['bangla 1st', 'বাংলা ১ম'],
    bn: 'বাংলা ১ম পত্র',
    color: '#8a7a0c',
    defCnt: 6634,
    icon: 'অ',
  },
];

const FALLBACK_QUESTIONS: StudyOrExamQuestion[] = [
  {
    id: 'fb_1',
    prompt: 'বাংলাদেশের স্বাধীনতা দিবস কবে?',
    opts: ['২১ ফেব্রুয়ারি', '২৬ মার্চ', '১৬ ডিসেম্বর', '১৪ এপ্রিল'],
    optIds: ['A', 'B', 'C', 'D'],
    ansIdx: 1,
    correctAnswerText: '২৬ মার্চ',
    exp: '১৯৭১ সালের ২৬ মার্চ স্বাধীনতা ঘোষণা করা হয়।',
  },
  {
    id: 'fb_2',
    prompt: 'পানির রাসায়নিক সংকেত কোনটি?',
    opts: ['CO₂', 'O₂', 'H₂O', 'NaCl'],
    optIds: ['A', 'B', 'C', 'D'],
    ansIdx: 2,
    correctAnswerText: 'H₂O',
    exp: 'পানির অণুতে ২টি হাইড্রোজেন ও ১টি অক্সিজেন পরমাণু থাকে।',
  },
  {
    id: 'fb_3',
    prompt: '১ বাইট = কত বিট?',
    opts: ['৪', '৮', '১৬', '৩২'],
    optIds: ['A', 'B', 'C', 'D'],
    ansIdx: 1,
    correctAnswerText: '৮',
    exp: 'বিট হলো তথ্যের ক্ষুদ্রতম একক, আর ৮ বিটে ১ বাইট।',
  },
  {
    id: 'fb_4',
    prompt: 'বাংলাদেশের জাতীয় ফুল কোনটি?',
    opts: ['শাপলা', 'গোলাপ', 'জবা', 'বেলি'],
    optIds: ['A', 'B', 'C', 'D'],
    ansIdx: 0,
    correctAnswerText: 'শাপলা',
    exp: 'সাদা শাপলা বাংলাদেশের জাতীয় ফুল।',
  },
  {
    id: 'fb_5',
    prompt: 'সূর্য কোন দিকে ওঠে?',
    opts: ['পশ্চিম', 'উত্তর', 'দক্ষিণ', 'পূর্ব'],
    optIds: ['A', 'B', 'C', 'D'],
    ansIdx: 3,
    correctAnswerText: 'পূর্ব',
    exp: 'পৃথিবী পশ্চিম থেকে পূর্বে ঘোরে, তাই সূর্যকে পূর্ব দিকে উঠতে দেখা যায়।',
  },
];

function SubjectGlyph({ icon }: { icon: string }) {
  const svgProps = {
    viewBox: '0 0 24 24',
    className: 'h-[52px] w-[52px] -rotate-6 stroke-current fill-none',
    strokeWidth: 1.7,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
    'aria-hidden': true,
  };
  if (icon === 'religion') {
    return (
      <svg {...svgProps}>
        <path d="M12 6C9 4 6 4 3 5v14c3-1 6-1 9 1 3-2 6-2 9-1V5c-3-1-6-1-9 1v14" />
      </svg>
    );
  }
  if (icon === 'bgs') {
    return (
      <svg {...svgProps}>
        <circle cx="12" cy="12" r="9.5" />
        <ellipse cx="12" cy="12" rx="4" ry="9.5" />
        <path d="M2.5 12h19" />
      </svg>
    );
  }
  if (icon === 'ict') {
    return (
      <svg {...svgProps}>
        <rect x="4" y="4" width="16" height="12" rx="2" />
        <path d="M2 20h20" />
      </svg>
    );
  }
  if (icon === 'biology') {
    return (
      <svg {...svgProps}>
        <path d="M4 20C3 10 9 4 20 3c1 11-5 17-16 17zM4 20l10-10" />
      </svg>
    );
  }
  if (icon === 'chemistry') {
    return (
      <svg {...svgProps}>
        <path d="M9 3h6M10 3v6l-6 10q-1 2 1 2h14q2 0 1-2L14 9V3M7 15h10" />
      </svg>
    );
  }
  if (icon === 'physics') {
    return (
      <svg {...svgProps}>
        <ellipse cx="12" cy="12" rx="10" ry="4" />
        <ellipse cx="12" cy="12" rx="10" ry="4" transform="rotate(60 12 12)" />
        <ellipse cx="12" cy="12" rx="10" ry="4" transform="rotate(120 12 12)" />
        <circle cx="12" cy="12" r="1.3" />
      </svg>
    );
  }
  return <span>{icon}</span>;
}

export const ExamsPage: React.FC = () => {
  const { user } = useAuth();
  const [theme] = useLearnixTheme();
  const isDark = theme === 'dark';

  const [qbData, setQbData] = useState<QuestionBankPayload | null>(null);
  const [mainTab, setMainTab] = useState<'BANK' | 'EXAM'>('BANK');
  const [searchQuery, setSearchQuery] = useState('');

  const [totalSolved, setTotalSolved] = useState(0);
  const [streakDays, setStreakDays] = useState(0);
  const [totalPoints, setTotalPoints] = useState(0);

  // Navigation stack for fullscreen drill-down views (#fx)
  const [viewStack, setViewStack] = useState<DrillViewId[]>([]);
  const currentView = viewStack.length > 0 ? viewStack[viewStack.length - 1] : null;

  const [selectedCard, setSelectedCard] = useState<SubjectCardItem | null>(null);
  const [isBankFlow, setIsBankFlow] = useState(true);
  const [isQuickFlow, setIsQuickFlow] = useState(false);
  const [formatIdx, setFormatIdx] = useState(0);
  const [selectedChapterIndices, setSelectedChapterIndices] = useState<number[]>([]);
  const [chapterWarn, setChapterWarn] = useState(false);

  const [customCount, setCustomCount] = useState(10);
  const [customMinutes, setCustomMinutes] = useState(10);
  const [customNeg, setCustomNeg] = useState(0);

  const [busyLoading, setBusyLoading] = useState(false);
  const [busyLabel, setBusyLabel] = useState('');
  const [questions, setQuestions] = useState<StudyOrExamQuestion[]>([]);
  const [answers, setAnswers] = useState<Array<number | null>>([]);
  const [revealedIds, setRevealedIds] = useState<Record<number, boolean>>({});
  const [attemptId, setAttemptId] = useState<string | null>(null);
  const [quickIdx, setQuickIdx] = useState(0);
  const [examTitle, setExamTitle] = useState('');
  const [endTimeMs, setEndTimeMs] = useState(0);
  const [remainingSec, setRemainingSec] = useState(0);
  const [submitConfirmRem, setSubmitConfirmRem] = useState<number | null>(null);
  const [omrOpen, setOmrOpen] = useState(false);
  const [fabWide, setFabWide] = useState(false);

  const [resultStats, setResultStats] = useState<{
    correct: number;
    wrong: number;
    skipped: number;
    score: number;
    maxScore: number;
  }>({ correct: 0, wrong: 0, skipped: 0, score: 0, maxScore: 10 });

  const [leaderboard, setLeaderboard] = useState<LeaderboardResponse | null>(null);

  const fxContainerRef = useRef<HTMLDivElement>(null);
  const submittingRef = useRef(false);

  const fetchQbSnapshot = useCallback(async () => {
    try {
      const data = await apiFetch<QuestionBankPayload>('/exams/question-bank');
      setQbData(data);
      if (data.userSummary) {
        setTotalSolved(Number(data.userSummary.totalSolved || 0));
        setStreakDays(Number(data.userSummary.streakDays || 0));
        setTotalPoints(Number(data.userSummary.points || 0));
      }
    } catch {
      // keep defaults if offline
    }
  }, []);

  useEffect(() => {
    void fetchQbSnapshot();
  }, [fetchQbSnapshot]);

  // Lock page scroll while fullscreen #fx drill-down is open
  useEffect(() => {
    if (currentView) {
      const prev = document.body.style.overflow;
      document.body.style.overflow = 'hidden';
      fxContainerRef.current?.scrollTo(0, 0);
      return () => {
        document.body.style.overflow = prev;
      };
    }
    return undefined;
  }, [currentView]);

  const subjectCards = useMemo<SubjectCardItem[]>(() => {
    const backendList = qbData?.subjects || [];
    const usedNames = new Set<string>();
    const cards: SubjectCardItem[] = SUBJECT_TEMPLATES.map((tpl) => {
      let matched: SubjectNode | null = null;
      for (const s of backendList) {
        const lower = String(s.name || '').toLowerCase();
        if (tpl.match.some((m) => lower.includes(m))) {
          matched = s;
          usedNames.add(s.name);
          break;
        }
      }
      return {
        key: tpl.key,
        bnName: tpl.bn,
        backendName: matched ? matched.name : tpl.bn,
        color: tpl.color,
        iconSvgOrChar: tpl.icon,
        count: matched && matched.totalQuestions > 0 ? matched.totalQuestions : tpl.defCnt,
        chapters:
          matched && Array.isArray(matched.chapters) && matched.chapters.length > 0
            ? matched.chapters.map((c) => c.name)
            : ['অধ্যায় ১', 'অধ্যায় ২', 'অধ্যায় ৩', 'অধ্যায় ৪', 'অধ্যায় ৫', 'অধ্যায় ৬'],
        formats: matched?.formats || null,
      };
    });

    const extraColors = ['#4f46e5', '#0d9488', '#9333ea', '#c2410c'];
    let ei = 0;
    for (const s of backendList) {
      if (usedNames.has(s.name) || !s.totalQuestions) continue;
      cards.push({
        key: `extra-${s.name}`,
        bnName: s.name,
        backendName: s.name,
        color: extraColors[ei++ % extraColors.length],
        iconSvgOrChar: String(s.name).trim().charAt(0).toUpperCase() || '★',
        count: s.totalQuestions,
        chapters:
          Array.isArray(s.chapters) && s.chapters.length > 0
            ? s.chapters.map((c) => c.name)
            : ['অধ্যায় ১', 'অধ্যায় ২', 'অধ্যায় ৩'],
        formats: s.formats || null,
      });
    }
    return cards;
  }, [qbData?.subjects]);

  const filteredSubjectCards = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return subjectCards;
    return subjectCards.filter((c) =>
      `${c.bnName} ${c.backendName}`.toLowerCase().includes(q)
    );
  }, [subjectCards, searchQuery]);

  const classBadgeText = useMemo(() => {
    const ap = user?.academicProfile;
    const bName = ap?.batch || qbData?.classification?.batchName || qbData?.classification?.className || 'SSC';
    const rawGroup = ap?.group || qbData?.classification?.groupName || 'Science';
    const gMap: Record<string, string> = {
      Science: 'বিজ্ঞান',
      Humanities: 'মানবিক',
      Arts: 'মানবিক',
      Commerce: 'ব্যবসায় শিক্ষা',
      'Business Studies': 'ব্যবসায় শিক্ষা',
    };
    return `${bName} · ${gMap[rawGroup] || rawGroup}`;
  }, [user?.academicProfile, qbData?.classification]);

  const liveExam = qbData?.modelTests?.[0] || null;
  const liveTitle = liveExam
    ? liveExam.title
    : `${classBadgeText.split('·')[0].trim() || 'SSC'} বিজ্ঞান লাইভ মডেল টেস্ট`;
  const liveSubtitle = liveExam
    ? `এখন চলছে · ${bn(liveExam.questionCount || 20)}টি প্রশ্ন, ${bn(liveExam.durationMinutes || 20)} মিনিট`
    : 'এখন চলছে · ১০টি প্রশ্ন, ১০ মিনিট';

  const pushView = (v: DrillViewId) => setViewStack((prev) => [...prev, v]);
  const popView = () => {
    setOmrOpen(false);
    setViewStack((prev) => prev.slice(0, -1));
  };

  const openLeaderboard = useCallback(async () => {
    setViewStack(['LEADERBOARD']);
    setBusyLoading(true);
    setBusyLabel('লিডারবোর্ড লোড হচ্ছে...');
    try {
      const lb = await apiFetch<LeaderboardResponse>('/exams/leaderboard');
      if (lb && Array.isArray(lb.entries) && lb.entries.length >= 3) {
        setLeaderboard(lb);
      } else {
        const base: LeaderboardEntry[] = lb?.entries?.length
          ? [...lb.entries]
          : [{ rank: 1, name: user?.fullName || 'তুমি', points: totalPoints, isMe: true }];
        const fillers: Array<[string, number]> = [
          ['রাফি', 45],
          ['নুসরাত', 32],
          ['তানভীর', 18],
          ['মিম', 10],
        ];
        for (const [fn, fp] of fillers) {
          if (base.length >= 5) break;
          if (!base.some((e) => e.name === fn)) {
            base.push({ rank: 0, name: fn, points: fp, isMe: false });
          }
        }
        base.sort((a, b) => b.points - a.points);
        base.forEach((e, idx) => {
          e.rank = idx + 1;
        });
        const meIdx = Math.max(0, base.findIndex((e) => e.isMe));
        const myPts = base[meIdx]?.points ?? totalPoints;
        const gap = meIdx > 0 ? Math.max(0, Number((base[meIdx - 1].points - myPts).toFixed(2))) : 0;
        setLeaderboard({
          entries: base,
          myRank: meIdx + 1,
          myPoints: myPts,
          pointsToNext: gap,
        });
      }
    } catch {
      const fallbackEntries: LeaderboardEntry[] = [
        { rank: 1, name: 'রাফি', points: Math.max(45, totalPoints + 12), isMe: false },
        { rank: 2, name: user?.fullName || 'তুমি', points: totalPoints, isMe: true },
        { rank: 3, name: 'নুসরাত', points: Math.max(18, Math.floor(totalPoints * 0.8)), isMe: false },
        { rank: 4, name: 'তানভীর', points: 14, isMe: false },
        { rank: 5, name: 'মিম', points: 10, isMe: false },
      ].sort((a, b) => b.points - a.points);
      fallbackEntries.forEach((e, i) => {
        e.rank = i + 1;
      });
      const meIdx = Math.max(0, fallbackEntries.findIndex((e) => e.isMe));
      setLeaderboard({
        entries: fallbackEntries,
        myRank: meIdx + 1,
        myPoints: totalPoints,
        pointsToNext:
          meIdx > 0
            ? Math.max(0, Number((fallbackEntries[meIdx - 1].points - totalPoints).toFixed(2)))
            : 0,
      });
    } finally {
      setBusyLoading(false);
    }
  }, [totalPoints, user?.fullName]);

  const loadStudyBankQuestions = async (
    card: SubjectCardItem,
    chapterNames: string[],
    fIdx: number
  ) => {
    pushView('READ_BANK');
    setBusyLoading(true);
    setBusyLabel('প্রশ্ন ও উত্তরপত্র লোড হচ্ছে...');
    try {
      const res = await apiFetch<{
        questions: Array<{
          id: string;
          prompt: string;
          options: Array<{ id: string; text: string }>;
          correctOption: string;
          correctAnswerText?: string;
          explanation?: string;
        }>;
      }>('/exams/study-chapters', {
        method: 'POST',
        body: JSON.stringify({
          subject: card.backendName || card.bnName,
          chapters: chapterNames,
          questionFormat: FORMAT_TYPES[fIdx]?.code || 'MCQ',
          limit: 50,
        }),
      });
      if (res.questions && res.questions.length > 0) {
        setQuestions(
          res.questions.map((q) => {
            const opts =
              Array.isArray(q.options) && q.options.length > 0
                ? q.options
                : [
                    { id: 'A', text: 'বিকল্প ক' },
                    { id: 'B', text: 'বিকল্প খ' },
                    { id: 'C', text: 'বিকল্প গ' },
                    { id: 'D', text: 'বিকল্প ঘ' },
                  ];
            let ansIdx = opts.findIndex((o) => o.id === q.correctOption);
            if (ansIdx < 0) ansIdx = 0;
            return {
              id: q.id,
              prompt: q.prompt,
              opts: opts.map((o) => o.text),
              optIds: opts.map((o) => o.id),
              ansIdx,
              correctAnswerText: q.correctAnswerText || opts[ansIdx]?.text || '',
              exp: q.explanation || 'সঠিক উত্তরটি বোর্ড পাঠ্যবইয়ের আলোকে যাচাইকৃত।',
            };
          })
        );
      } else {
        setQuestions(FALLBACK_QUESTIONS);
      }
    } catch {
      setQuestions(FALLBACK_QUESTIONS);
    } finally {
      setBusyLoading(false);
    }
  };

  const startExamSession = async (opts: {
    card: SubjectCardItem | null;
    title: string;
    chapters: string[];
    fIdx: number;
    count: number;
    minutes: number;
    neg: number;
    quick: boolean;
    publishedExamId?: string | null;
  }) => {
    const targetView: DrillViewId = opts.quick ? 'QUICK_ONE' : 'FULL_EXAM';
    pushView(targetView);
    setExamTitle(opts.title);
    setBusyLoading(true);
    setBusyLabel('তোমার প্রশ্নপত্র প্রস্তুত হচ্ছে...');
    setAttemptId(null);
    setRevealedIds({});
    setSubmitConfirmRem(null);
    setOmrOpen(false);
    submittingRef.current = false;

    let loadedQs: StudyOrExamQuestion[] | null = null;
    let resolvedMinutes = opts.minutes;

    try {
      const resp = opts.publishedExamId
        ? await apiFetch<{
            attemptId: string;
            exam?: { durationMinutes?: number };
            questions: Array<{ id: string; prompt: string; options: Array<{ id: string; text: string }> }>;
          }>(`/exams/${opts.publishedExamId}/start`, { method: 'POST' })
        : await apiFetch<{
            attemptId: string;
            exam?: { durationMinutes?: number };
            questions: Array<{ id: string; prompt: string; options: Array<{ id: string; text: string }> }>;
          }>('/exams/custom-attempt', {
            method: 'POST',
            body: JSON.stringify({
              mode: opts.quick ? 'QUICK_PRACTICE' : 'MOCK',
              subject: opts.card?.backendName || opts.card?.bnName || 'Physics',
              chapters: opts.chapters,
              questionType: FORMAT_TYPES[opts.fIdx]?.code || 'MCQ',
              questionCount: opts.count,
              durationMinutes: opts.minutes,
              negativeMarking: opts.fIdx === 0 ? opts.neg : 0,
            }),
          });

      if (resp?.attemptId && Array.isArray(resp.questions) && resp.questions.length > 0) {
        setAttemptId(resp.attemptId);
        if (resp.exam?.durationMinutes) resolvedMinutes = resp.exam.durationMinutes;
        loadedQs = resp.questions.map((q) => {
          const qOpts =
            Array.isArray(q.options) && q.options.length > 0
              ? q.options
              : [
                  { id: 'A', text: 'বিকল্প ক' },
                  { id: 'B', text: 'বিকল্প খ' },
                  { id: 'C', text: 'বিকল্প গ' },
                  { id: 'D', text: 'বিকল্প ঘ' },
                ];
          return {
            id: q.id,
            prompt: q.prompt,
            opts: qOpts.map((o) => o.text),
            optIds: qOpts.map((o) => o.id),
            ansIdx: 0,
            correctAnswerText: qOpts[0]?.text || '',
            exp: '',
          };
        });
      }
    } catch {
      // fallback to curated questions if subject has no matching items yet
    }

    if (!loadedQs || loadedQs.length === 0) {
      const targetN = Math.max(1, opts.count || 5);
      loadedQs = Array.from({ length: targetN }, (_, idx) => {
        const base = FALLBACK_QUESTIONS[idx % FALLBACK_QUESTIONS.length];
        return { ...base, id: `local_${idx}` };
      });
    }

    setQuestions(loadedQs);
    setAnswers(new Array(loadedQs.length).fill(null));
    setQuickIdx(0);
    const durSec = Math.max(60, resolvedMinutes * 60);
    setEndTimeMs(Date.now() + durSec * 1000);
    setRemainingSec(durSec);
    setBusyLoading(false);
  };

  const finalizeExam = useCallback(async () => {
    if (submittingRef.current) return;
    submittingRef.current = true;
    setOmrOpen(false);
    setViewStack((prev) => [...prev.slice(0, -1), 'RESULT']);
    setBusyLoading(true);
    setBusyLabel('উত্তরপত্র মূল্যায়ন করা হচ্ছে...');

    let nextQs = [...questions];
    let nextAns = [...answers];
    let r = 0;
    let w = 0;
    let sc = 0;
    let maxSc = nextQs.length;

    if (attemptId) {
      try {
        const payloadAnswers = nextQs.map((q, idx) => {
          const picked = nextAns[idx];
          const optId =
            picked !== null && picked >= 0 && q.optIds[picked] ? q.optIds[picked] : null;
          return { questionId: q.id, selectedOption: optId };
        });
        const res = await apiFetch<{
          attempt?: {
            correctCount?: number;
            incorrectCount?: number;
            score?: number;
            maxScore?: number;
          };
          review?: Array<{
            options?: Array<{ id: string; text: string }>;
            correctOption: string;
            selectedOption: string | null;
            explanation?: string;
          }>;
        }>(`/exams/attempts/${attemptId}/submit-bulk`, {
          method: 'POST',
          body: JSON.stringify({ answers: payloadAnswers }),
        });

        if (res?.attempt) {
          r = Number(res.attempt.correctCount || 0);
          w = Number(res.attempt.incorrectCount || 0);
          sc = Number(res.attempt.score || 0);
          maxSc = Number(res.attempt.maxScore || nextQs.length);
          if (Array.isArray(res.review)) {
            nextQs = nextQs.map((q, idx) => {
              const rv = res.review?.[idx];
              if (!rv) return q;
              const opts = Array.isArray(rv.options) && rv.options.length > 0 ? rv.options : null;
              const optTexts = opts ? opts.map((o) => o.text) : q.opts;
              const optIds = opts ? opts.map((o) => o.id) : q.optIds;
              const cIdx = Math.max(0, optIds.indexOf(rv.correctOption));
              const sIdx = rv.selectedOption ? optIds.indexOf(rv.selectedOption) : -1;
              nextAns[idx] = sIdx >= 0 ? sIdx : null;
              return {
                ...q,
                opts: optTexts,
                optIds,
                ansIdx: cIdx,
                correctAnswerText: optTexts[cIdx] || q.correctAnswerText,
                exp: rv.explanation || q.exp,
              };
            });
            setQuestions(nextQs);
            setAnswers(nextAns);
          }
        }
      } catch {
        // fallback local evaluation below
      }
    }

    if (!attemptId || maxSc <= 0) {
      r = 0;
      w = 0;
      nextQs.forEach((q, idx) => {
        const a = nextAns[idx];
        if (a === q.ansIdx) r += 1;
        else if (a !== null) w += 1;
      });
      const negFactor = formatIdx === 0 ? customNeg : 0;
      sc = Math.max(0, Number((r - w * negFactor).toFixed(2)));
      maxSc = nextQs.length;
    }

    setResultStats({
      correct: r,
      wrong: w,
      skipped: Math.max(0, nextQs.length - r - w),
      score: sc,
      maxScore: maxSc,
    });
    setTotalSolved((prev) => prev + r);
    setTotalPoints((prev) => Number((prev + sc).toFixed(2)));
    if (streakDays <= 0 && (r > 0 || w > 0)) setStreakDays(1);
    setBusyLoading(false);
    void fetchQbSnapshot();
  }, [
    answers,
    attemptId,
    customNeg,
    fetchQbSnapshot,
    formatIdx,
    questions,
    streakDays,
  ]);

  // Live 1-second exam countdown timer
  useEffect(() => {
    if ((currentView !== 'FULL_EXAM' && currentView !== 'QUICK_ONE') || busyLoading || !endTimeMs) {
      return undefined;
    }
    const tick = () => {
      const left = Math.max(0, Math.round((endTimeMs - Date.now()) / 1000));
      setRemainingSec(left);
      if (left <= 0) {
        void finalizeExam();
      }
    };
    tick();
    const id = window.setInterval(tick, 1000);
    return () => window.clearInterval(id);
  }, [currentView, busyLoading, endTimeMs, finalizeExam]);

  const bgHex = isDark ? '#0d0919' : '#f7f5fc';
  const fxBgHex = isDark ? '#0d0919' : '#f4f3f8';
  const cardHex = isDark ? '#1a1430' : '#ffffff';
  const txHex = isDark ? '#efecfa' : '#17122e';
  const muHex = isDark ? '#a49dc0' : '#756f8c';
  const lnHex = isDark ? '#2c2450' : '#e4def4';
  const segHex = isDark ? '#1f1738' : '#ede8fa';
  const pillBgHex = isDark ? '#2a1f4d' : '#ede5ff';
  const pillTxHex = isDark ? '#c4a6ff' : '#5b16d0';

  const answeredCount = answers.filter((a) => a !== null).length;
  const clockText = `${bn(Math.floor(remainingSec / 60))}:${bn(
    String(remainingSec % 60).padStart(2, '0')
  )}`;

  const fxHeaderTitle = useMemo(() => {
    switch (currentView) {
      case 'TYPES':
        return selectedCard?.bnName || 'প্রশ্নব্যাংক';
      case 'SELECT_SUBJECT_FOR_EXAM':
        return 'বিষয় বাছাই';
      case 'CHAPTERS':
        return 'অধ্যায় বাছাই';
      case 'READ_BANK':
        return `${selectedCard?.bnName || ''} · প্রশ্নব্যাংক`;
      case 'BUILDER':
        return 'পরীক্ষা সাজাও';
      case 'FULL_EXAM':
      case 'QUICK_ONE':
        return examTitle || selectedCard?.bnName || 'পরীক্ষা';
      case 'RESULT':
        return 'ফলাফল';
      case 'REVIEW':
        return 'সমাধান';
      case 'LEADERBOARD':
        return 'লিডারবোর্ড';
      default:
        return '';
    }
  }, [currentView, examTitle, selectedCard?.bnName]);

  return (
    <div
      className="min-h-screen transition-colors pb-28 md:pb-16"
      style={{
        backgroundColor: bgHex,
        color: txHex,
        fontFamily: "'Hind Siliguri', 'Plus Jakarta Sans', system-ui, sans-serif",
      }}
    >
      <style>{`
        @keyframes lxPulseLive { 50% { opacity: .45; } }
        .lx-live-pill { animation: lxPulseLive 1.2s infinite; }
        .lx-sb-card {
          aspect-ratio: 1 / 1;
          border-radius: 30px;
          position: relative;
          overflow: hidden;
          text-align: left;
          padding: 18px;
          display: flex;
          flex-direction: column;
          justify-content: space-between;
          color: #ffffff;
          background: linear-gradient(135deg, color-mix(in srgb, var(--c), #000 30%), var(--c) 55%, color-mix(in srgb, var(--c), #fff 35%));
          box-shadow: 0 10px 20px rgba(0,0,0,0.14);
          transition: transform .18s ease;
          cursor: pointer;
        }
        .lx-sb-card:hover { transform: translateY(-3px); }
        .lx-sb-card:active { transform: scale(.96); }
        .lx-sb-card::after {
          content: "";
          position: absolute;
          right: -30px;
          top: -30px;
          width: 90px;
          height: 90px;
          border-radius: 50%;
          background: #ffffff;
          opacity: .11;
        }
      `}</style>

      <div className="lx-wide-shell pt-5">
        {/* Top Header + Trophy Leaderboard Button */}
        <div className="flex items-start justify-between gap-3">
          <div className="space-y-1.5">
            <h1 className="text-[25px] sm:text-[30px] font-extrabold leading-tight">
              প্রশ্নব্যাংক ও আর্কাইভ
            </h1>
            <p className="text-[13.5px] sm:text-[14.5px]" style={{ color: muHex }}>
              বিষয় ও অধ্যায়ভিত্তিক বোর্ড প্রশ্ন ও ব্যাখ্যাসহ উত্তরপত্র
            </p>
            <span
              className="inline-block rounded-full px-3.5 py-1.5 text-[13px] font-bold"
              style={{ backgroundColor: pillBgHex, color: pillTxHex }}
            >
              {classBadgeText}
            </span>
          </div>

          <button
            type="button"
            onClick={() => void openLeaderboard()}
            aria-label="লিডারবোর্ড"
            title="লিডারবোর্ড"
            className="grid h-12 w-12 shrink-0 place-items-center rounded-[17px] text-[23px] transition-transform hover:scale-105 active:scale-95 cursor-pointer"
            style={{
              backgroundColor: cardHex,
              border: `1px solid ${lnHex}`,
              boxShadow: '0 6px 18px rgba(91, 33, 214, 0.20)',
            }}
          >
            🏆
          </button>
        </div>

        {/* Top Stats + Live Model Test Grid (1-col mobile, 2-col desktop) */}
        <div className="mt-4 grid grid-cols-1 md:grid-cols-2 gap-4">
          <div
            className="flex items-center rounded-[26px] py-5 text-center text-white"
            style={{
              background: 'linear-gradient(110deg, #9155f7, #5b21d6)',
              boxShadow: '0 12px 26px rgba(76, 27, 184, 0.24)',
            }}
          >
            <div className="flex-1">
              <b className="block text-[24px] font-extrabold">{bn(totalSolved)}</b>
              <span className="text-[13px]">সমাধান</span>
            </div>
            <div className="flex-1 border-l border-white/25">
              <b className="block text-[24px] font-extrabold">{bn(streakDays)} দিন</b>
              <span className="text-[13px]">স্ট্রিক</span>
            </div>
            <div className="flex-1 border-l border-white/25">
              <b className="block text-[24px] font-extrabold">
                {bn(Math.round(totalPoints * 10) / 10)}
              </b>
              <span className="text-[13px]">পয়েন্ট</span>
            </div>
          </div>

          <div
            className="rounded-[26px] p-5 text-white"
            style={{
              background: 'linear-gradient(135deg, #e11d48, #5b0b52)',
              boxShadow: '0 12px 26px rgba(159, 18, 57, 0.24)',
            }}
          >
            <em className="lx-live-pill not-italic inline-block rounded-full bg-white px-3 py-1 text-[12px] font-extrabold text-[#e11d48]">
              ● LIVE
            </em>
            <b className="mt-2.5 block text-[20px] font-extrabold">{liveTitle}</b>
            <span className="text-[13px] text-[#ffe4ec]">{liveSubtitle}</span>
            <button
              type="button"
              onClick={() => {
                const firstCard = subjectCards[5] || subjectCards[0] || null;
                setSelectedCard(firstCard);
                setFormatIdx(0);
                setIsQuickFlow(false);
                void startExamSession({
                  card: firstCard,
                  title: liveTitle,
                  chapters: [],
                  fIdx: 0,
                  count: liveExam?.questionCount || 10,
                  minutes: liveExam?.durationMinutes || 10,
                  neg: 0.25,
                  quick: false,
                  publishedExamId: liveExam?.id || null,
                });
              }}
              className="mt-3.5 block w-full rounded-[15px] bg-white py-3 text-[15px] font-bold text-[#9f1239] transition-transform active:scale-[0.98] cursor-pointer"
            >
              এখনই অংশ নাও
            </button>
          </div>
        </div>

        {/* Mode Switcher: প্রশ্নব্যাংক | পরীক্ষা */}
        <div
          className="mt-5 flex rounded-[18px] p-1.5"
          style={{ backgroundColor: segHex }}
        >
          {(
            [
              ['BANK', 'প্রশ্নব্যাংক'],
              ['EXAM', 'পরীক্ষা'],
            ] as const
          ).map(([id, label]) => {
            const active = mainTab === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => setMainTab(id)}
                className="flex-1 rounded-[14px] py-2.5 text-[16px] font-bold transition-all cursor-pointer"
                style={
                  active
                    ? {
                        backgroundColor: cardHex,
                        color: pillTxHex,
                        boxShadow: '0 5px 14px rgba(0,0,0,0.12)',
                      }
                    : { color: muHex }
                }
              >
                {label}
              </button>
            );
          })}
        </div>

        {mainTab === 'BANK' ? (
          <div className="mt-4">
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="বিষয় খুঁজুন..."
              aria-label="বিষয় খুঁজুন"
              className="w-full rounded-[30px] px-5 py-3.5 text-[16px] outline-none transition-colors"
              style={{
                backgroundColor: cardHex,
                border: `1.5px solid ${lnHex}`,
                color: txHex,
              }}
            />

            <div className="mt-4 mb-3 flex items-center justify-between">
              <h2 className="text-[19px] font-extrabold">বিষয়ভিত্তিক প্রশ্নব্যাংক</h2>
              <em
                className="not-italic rounded-full px-3.5 py-1.5 text-[13px] font-bold"
                style={{ backgroundColor: pillBgHex, color: pillTxHex }}
              >
                {bn(filteredSubjectCards.length)}টি বিষয়
              </em>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 2xl:grid-cols-6 min-[2200px]:grid-cols-7 gap-3.5 2xl:gap-5">
              {filteredSubjectCards.map((card) => (
                <button
                  key={card.key}
                  type="button"
                  onClick={() => {
                    setSelectedCard(card);
                    setIsBankFlow(true);
                    setIsQuickFlow(false);
                    setFormatIdx(0);
                    setSelectedChapterIndices([]);
                    setChapterWarn(false);
                    setViewStack(['TYPES']);
                  }}
                  className="lx-sb-card"
                  style={{ '--c': card.color } as React.CSSProperties}
                >
                  <b className="relative z-10 text-[18px] leading-snug font-extrabold">
                    {card.bnName}
                  </b>
                  <i className="not-italic absolute right-4 bottom-3.5 text-[54px] font-extrabold leading-none opacity-90">
                    <SubjectGlyph icon={card.iconSvgOrChar} />
                  </i>
                  <small className="relative z-10 -mb-1.5 -ml-1.5 self-start whitespace-nowrap rounded-[14px] bg-white px-3 py-1.5 text-[13.5px] font-bold text-[#17122e]">
                    ✎ {bn(card.count)}
                  </small>
                </button>
              ))}
            </div>
          </div>
        ) : (
          <div className="mt-4 grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <button
              type="button"
              onClick={() => {
                setIsBankFlow(false);
                setIsQuickFlow(false);
                setCustomCount(10);
                setCustomMinutes(10);
                setCustomNeg(0);
                setViewStack(['SELECT_SUBJECT_FOR_EXAM']);
              }}
              className="flex w-full items-center gap-3.5 rounded-[24px] p-4 text-left transition-transform active:scale-[0.98] cursor-pointer"
              style={{
                backgroundColor: cardHex,
                border: `1px solid ${lnHex}`,
                boxShadow: '0 8px 18px rgba(45, 20, 96, 0.08)',
              }}
            >
              <span
                className="grid h-[52px] w-[52px] shrink-0 place-items-center rounded-[17px] text-[24px] text-white"
                style={{ backgroundColor: '#6a1fe8' }}
              >
                📝
              </span>
              <span className="flex-1">
                <b className="block text-[17px] font-extrabold" style={{ color: txHex }}>
                  মক টেস্ট
                </b>
                <span className="text-[13px]" style={{ color: muHex }}>
                  বিষয় ও অধ্যায় বেছে পরীক্ষা দাও
                </span>
              </span>
              <span className="text-[22px]" style={{ color: muHex }}>
                ›
              </span>
            </button>

            <button
              type="button"
              onClick={() => {
                setIsBankFlow(false);
                setIsQuickFlow(true);
                setCustomCount(5);
                setCustomMinutes(5);
                setCustomNeg(0);
                setViewStack(['SELECT_SUBJECT_FOR_EXAM']);
              }}
              className="flex w-full items-center gap-3.5 rounded-[24px] p-4 text-left transition-transform active:scale-[0.98] cursor-pointer"
              style={{
                backgroundColor: cardHex,
                border: `1px solid ${lnHex}`,
                boxShadow: '0 8px 18px rgba(45, 20, 96, 0.08)',
              }}
            >
              <span
                className="grid h-[52px] w-[52px] shrink-0 place-items-center rounded-[17px] text-[24px] text-white"
                style={{ backgroundColor: '#e8890c' }}
              >
                ⚡
              </span>
              <span className="flex-1">
                <b className="block text-[17px] font-extrabold" style={{ color: txHex }}>
                  দ্রুত অনুশীলন
                </b>
                <span className="text-[13px]" style={{ color: muHex }}>
                  ৫টি প্রশ্ন, ৫ মিনিট
                </span>
              </span>
              <span className="text-[22px]" style={{ color: muHex }}>
                ›
              </span>
            </button>
          </div>
        )}
      </div>

      {/* Fullscreen #fx Drill-Down Overlay (1:1 matched with App Exam Hub) */}
      {currentView && (
        <div
          ref={fxContainerRef}
          onScroll={() => {
            if (currentView === 'FULL_EXAM') {
              setFabWide(true);
              window.setTimeout(() => setFabWide(false), 900);
            }
          }}
          className="fixed inset-0 z-[90] overflow-y-auto"
          style={{ backgroundColor: fxBgHex, color: txHex }}
        >
          <div
            className={`mx-auto max-w-[680px] px-[18px] lg:max-w-none lg:px-[clamp(2rem,3.6vw,6rem)] ${
              currentView === 'FULL_EXAM' ? 'pb-36' : 'pb-14'
            }`}
          >
            {/* Sticky Royal-Purple Rounded Header */}
            <header
              className={`sticky top-0 z-10 -mx-[18px] lg:-mx-[clamp(2rem,3.6vw,6rem)] flex items-center gap-3 px-[18px] lg:px-[clamp(2rem,3.6vw,6rem)] py-3.5 text-white ${
                currentView === 'LEADERBOARD' ? 'rounded-none shadow-none' : 'mb-4 rounded-b-[26px]'
              }`}
              style={{
                background:
                  currentView === 'LEADERBOARD'
                    ? '#2b0b6b'
                    : 'linear-gradient(130deg, #4c1d95, #160540)',
                boxShadow:
                  currentView === 'LEADERBOARD' ? 'none' : '0 10px 24px rgba(42, 14, 110, 0.28)',
              }}
            >
              <button
                type="button"
                onClick={popView}
                aria-label="Back"
                className="grid h-[42px] w-[42px] shrink-0 place-items-center rounded-[14px] bg-white/15 text-[20px] text-white transition-transform active:scale-95 cursor-pointer"
              >
                ←
              </button>
              <h1 className="flex-1 text-[19px] font-extrabold leading-snug truncate">
                {fxHeaderTitle}
              </h1>
            </header>

            {busyLoading ? (
              <div className="py-16 text-center font-bold" style={{ color: muHex }}>
                {busyLabel || 'লোড হচ্ছে...'}
              </div>
            ) : (
              <>
                {/* 1. 2x2 Question Format Grid (MCQ / CQ / ক ভাণ্ডার / খ ভাণ্ডার) */}
                {currentView === 'TYPES' && selectedCard && (
                  <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 2xl:gap-6">
                    {FORMAT_TYPES.map((ft, idx) => {
                      const total = selectedCard.count || 400;
                      const ratio = idx === 0 ? 0.55 : idx === 1 ? 0.2 : idx === 2 ? 0.13 : 0.12;
                      const cnt = Math.max(5, Math.round(total * ratio));
                      return (
                        <button
                          key={ft.code}
                          type="button"
                          onClick={() => {
                            setFormatIdx(idx);
                            setSelectedChapterIndices([]);
                            setChapterWarn(false);
                            pushView('CHAPTERS');
                          }}
                          className="relative flex aspect-square lg:aspect-[16/11] flex-col justify-between overflow-hidden rounded-[28px] p-5 lg:p-6 text-left text-[24px] 2xl:text-[28px] font-extrabold text-white shadow-lg transition-transform hover:-translate-y-0.5 active:scale-95 cursor-pointer"
                          style={{
                            backgroundColor: ft.bg,
                            textShadow: '2px 2px 3px rgba(0,0,0,0.32)',
                          }}
                        >
                          <span>{ft.label}</span>
                          <i className="not-italic absolute right-4 bottom-7 text-[56px] z-10">
                            {ft.emoji}
                          </i>
                          <small
                            className="relative z-20 -mb-2 -ml-2 self-start rounded-[14px] bg-white px-3 py-1.5 text-[14px] font-bold text-[#111]"
                            style={{ textShadow: 'none' }}
                          >
                            ✎ {bn(cnt)}
                          </small>
                        </button>
                      );
                    })}
                  </div>
                )}

                {/* 2. Subject Picker for Mock Test / Quick Practice */}
                {currentView === 'SELECT_SUBJECT_FOR_EXAM' && (
                  <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 2xl:grid-cols-6 gap-3.5 2xl:gap-5">
                    {subjectCards.map((card) => (
                      <button
                        key={card.key}
                        type="button"
                        onClick={() => {
                          setSelectedCard(card);
                          setFormatIdx(0);
                          setSelectedChapterIndices([]);
                          setChapterWarn(false);
                          pushView('CHAPTERS');
                        }}
                        className="lx-sb-card"
                        style={{ '--c': card.color } as React.CSSProperties}
                      >
                        <b className="relative z-10 text-[17px] leading-snug font-extrabold">
                          {card.bnName}
                        </b>
                        <i className="not-italic absolute right-4 bottom-3.5 text-[50px] font-extrabold leading-none opacity-90">
                          <SubjectGlyph icon={card.iconSvgOrChar} />
                        </i>
                        <small className="relative z-10 -mb-1.5 -ml-1.5 self-start whitespace-nowrap rounded-[14px] bg-white px-3 py-1.5 text-[13px] font-bold text-[#17122e]">
                          ✎ {bn(card.count)}
                        </small>
                      </button>
                    ))}
                  </div>
                )}

                {/* 3. Multi-Chapter Picker */}
                {currentView === 'CHAPTERS' && selectedCard && (
                  <div>
                    <div className="space-y-2.5 lg:space-y-0 lg:grid lg:grid-cols-2 2xl:grid-cols-3 lg:gap-3.5">
                      {selectedCard.chapters.map((chName, idx) => {
                        const on = selectedChapterIndices.includes(idx);
                        return (
                          <button
                            key={`${chName}-${idx}`}
                            type="button"
                            onClick={() => {
                              setChapterWarn(false);
                              setSelectedChapterIndices((prev) =>
                                prev.includes(idx) ? prev.filter((x) => x !== idx) : [...prev, idx]
                              );
                            }}
                            className="flex w-full items-center justify-between rounded-[20px] px-4 py-3.5 text-left text-[15px] font-bold transition cursor-pointer"
                            style={{
                              backgroundColor: on
                                ? isDark
                                  ? '#281a52'
                                  : '#efe8ff'
                                : cardHex,
                              border: `2px solid ${on ? '#6a1fe8' : lnHex}`,
                            }}
                          >
                            <span>{chName}</span>
                            <span>{on ? '✓' : '+'}</span>
                          </button>
                        );
                      })}
                    </div>

                    <button
                      type="button"
                      onClick={() => {
                        if (selectedChapterIndices.length === 0) {
                          setChapterWarn(true);
                          return;
                        }
                        const chNames = selectedChapterIndices
                          .map((i) => selectedCard.chapters[i])
                          .filter(Boolean);
                        if (isBankFlow) {
                          void loadStudyBankQuestions(selectedCard, chNames, formatIdx);
                        } else if (isQuickFlow) {
                          void startExamSession({
                            card: selectedCard,
                            title: `${selectedCard.bnName} · দ্রুত অনুশীলন`,
                            chapters: chNames,
                            fIdx: 0,
                            count: 5,
                            minutes: 5,
                            neg: 0,
                            quick: true,
                          });
                        } else {
                          pushView('BUILDER');
                        }
                      }}
                      className="mt-4 w-full rounded-[18px] py-4 text-[16px] font-extrabold text-white shadow-lg cursor-pointer"
                      style={{
                        background: 'linear-gradient(100deg, #8b46f6, #4c1bb8)',
                      }}
                    >
                      {chapterWarn ? 'অন্তত একটি অধ্যায় বাছুন' : 'পরবর্তী'}
                    </button>
                  </div>
                )}

                {/* 4. Question Bank Study Reader with Explanation */}
                {currentView === 'READ_BANK' && (
                  <div className="space-y-3.5 lg:space-y-0 lg:grid lg:grid-cols-2 2xl:grid-cols-3 lg:gap-4 lg:items-start">
                    {questions.map((q, idx) => (
                      <div
                        key={q.id || idx}
                        className="rounded-[24px] p-[18px] text-[16.5px] font-bold leading-relaxed"
                        style={{
                          backgroundColor: cardHex,
                          border: `1px solid ${lnHex}`,
                        }}
                      >
                        <div>
                          {bn(idx + 1)}. <MathText text={q.prompt} />
                        </div>

                        {formatIdx > 0 ? (
                          <div
                            className="mt-2.5 rounded-[18px] px-4 py-3 text-[14.5px] font-bold"
                            style={{
                              border: '2px solid #12a150',
                              backgroundColor: isDark ? '#0f2e22' : '#e8f8ef',
                            }}
                          >
                            উত্তর: <MathText text={q.correctAnswerText} />
                          </div>
                        ) : (
                          <div className="mt-2.5 space-y-2">
                            {q.opts.map((opt, j) => {
                              const isOk = j === q.ansIdx;
                              return (
                                <div
                                  key={j}
                                  className="flex items-center gap-2.5 rounded-[18px] px-4 py-3 text-[14.5px] font-bold"
                                  style={{
                                    border: `2px solid ${isOk ? '#12a150' : lnHex}`,
                                    backgroundColor: isOk
                                      ? isDark
                                        ? '#0f2e22'
                                        : '#e8f8ef'
                                      : cardHex,
                                  }}
                                >
                                  <span>{OPTION_LETTERS[j] || 'ক'}.</span>
                                  <span className="flex-1">
                                    <MathText text={opt} />
                                  </span>
                                  {isOk && <span className="text-[#12a150]">✓</span>}
                                </div>
                              );
                            })}
                          </div>
                        )}

                        {q.exp && (
                          <div
                            className="mt-3 rounded-[14px] p-3 text-[14px] font-medium leading-relaxed"
                            style={{ backgroundColor: pillBgHex, color: txHex }}
                          >
                            <b>ব্যাখ্যা:</b> <MathText text={q.exp} />
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}

                {/* 5. Custom Exam Builder */}
                {currentView === 'BUILDER' && selectedCard && (
                  <div>
                    <h3 className="mt-2 mb-2 text-[14px] font-bold" style={{ color: muHex }}>
                      প্রশ্ন সংখ্যা
                    </h3>
                    <div className="mb-3 flex gap-2">
                      {(
                        [
                          [10, '১০'],
                          [25, '২৫'],
                          [50, '৫০'],
                        ] as const
                      ).map(([val, lbl]) => {
                        const on = customCount === val;
                        return (
                          <button
                            key={val}
                            type="button"
                            onClick={() => setCustomCount(val)}
                            className="flex-1 rounded-[18px] py-3 text-[15px] font-bold cursor-pointer"
                            style={{
                              backgroundColor: on
                                ? isDark
                                  ? '#281a52'
                                  : '#efe8ff'
                                : cardHex,
                              border: `2px solid ${on ? '#6a1fe8' : lnHex}`,
                            }}
                          >
                            {lbl}
                          </button>
                        );
                      })}
                    </div>

                    <h3 className="mt-4 mb-2 text-[14px] font-bold" style={{ color: muHex }}>
                      সময়
                    </h3>
                    <div className="mb-3 flex gap-2">
                      {(
                        [
                          [10, '১০ মিনিট'],
                          [25, '২৫ মিনিট'],
                          [50, '৫০ মিনিট'],
                        ] as const
                      ).map(([val, lbl]) => {
                        const on = customMinutes === val;
                        return (
                          <button
                            key={val}
                            type="button"
                            onClick={() => setCustomMinutes(val)}
                            className="flex-1 rounded-[18px] py-3 text-[15px] font-bold cursor-pointer"
                            style={{
                              backgroundColor: on
                                ? isDark
                                  ? '#281a52'
                                  : '#efe8ff'
                                : cardHex,
                              border: `2px solid ${on ? '#6a1fe8' : lnHex}`,
                            }}
                          >
                            {lbl}
                          </button>
                        );
                      })}
                    </div>

                    {formatIdx === 0 && (
                      <>
                        <h3 className="mt-4 mb-2 text-[14px] font-bold" style={{ color: muHex }}>
                          নেগেটিভ মার্কিং
                        </h3>
                        <div className="mb-3 flex gap-2">
                          {(
                            [
                              [0, 'নেই'],
                              [0.25, '০.২৫'],
                            ] as const
                          ).map(([val, lbl]) => {
                            const on = customNeg === val;
                            return (
                              <button
                                key={val}
                                type="button"
                                onClick={() => setCustomNeg(val)}
                                className="flex-1 rounded-[18px] py-3 text-[15px] font-bold cursor-pointer"
                                style={{
                                  backgroundColor: on
                                    ? isDark
                                      ? '#281a52'
                                      : '#efe8ff'
                                    : cardHex,
                                  border: `2px solid ${on ? '#6a1fe8' : lnHex}`,
                                }}
                              >
                                {lbl}
                              </button>
                            );
                          })}
                        </div>
                      </>
                    )}

                    <button
                      type="button"
                      onClick={() => {
                        const chNames = selectedChapterIndices
                          .map((i) => selectedCard.chapters[i])
                          .filter(Boolean);
                        void startExamSession({
                          card: selectedCard,
                          title: selectedCard.bnName,
                          chapters: chNames,
                          fIdx: formatIdx,
                          count: customCount,
                          minutes: customMinutes,
                          neg: customNeg,
                          quick: false,
                        });
                      }}
                      className="mt-4 w-full rounded-[18px] py-4 text-[16px] font-extrabold text-white shadow-lg cursor-pointer"
                      style={{
                        background: 'linear-gradient(100deg, #8b46f6, #4c1bb8)',
                      }}
                    >
                      পরীক্ষা শুরু করো
                    </button>
                  </div>
                )}

                {/* 6. Full Exam with Floating Bottom Bar + OMR শিট Bottom Sheet */}
                {currentView === 'FULL_EXAM' && (
                  <>
                    <div className="space-y-3.5 lg:space-y-0 lg:grid lg:grid-cols-2 2xl:grid-cols-3 lg:gap-4 lg:items-start">
                      {questions.map((q, i) => {
                        const picked = answers[i];
                        const isMcq = formatIdx === 0;
                        return (
                          <div
                            key={q.id || i}
                            id={`lx-exam-q-${i}`}
                            className="rounded-[24px] p-[18px] text-[16.5px] font-bold leading-relaxed"
                            style={{
                              backgroundColor: cardHex,
                              border: `1px solid ${lnHex}`,
                            }}
                          >
                            <div>
                              {bn(i + 1)}. <MathText text={q.prompt} />
                            </div>

                            {isMcq ? (
                              <div className="mt-2.5 space-y-2">
                                {q.opts.map((opt, j) => {
                                  const on = picked === j;
                                  return (
                                    <button
                                      key={j}
                                      type="button"
                                      onClick={() => {
                                        setSubmitConfirmRem(null);
                                        setAnswers((prev) => {
                                          const copy = [...prev];
                                          copy[i] = j;
                                          return copy;
                                        });
                                      }}
                                      className="flex w-full items-center gap-3 rounded-[18px] px-4 py-3 text-left text-[14.5px] font-bold transition cursor-pointer"
                                      style={{
                                        border: `2px solid ${on ? '#6a1fe8' : lnHex}`,
                                        backgroundColor: on
                                          ? isDark
                                            ? '#281a52'
                                            : '#efe8ff'
                                          : cardHex,
                                      }}
                                    >
                                      <span
                                        className="grid h-7 w-7 shrink-0 place-items-center rounded-full text-[13px]"
                                        style={
                                          on
                                            ? {
                                                backgroundColor: '#6a1fe8',
                                                border: '2px solid #6a1fe8',
                                                color: '#ffffff',
                                              }
                                            : { border: '2px solid #777291' }
                                        }
                                      >
                                        {OPTION_LETTERS[j] || 'ক'}
                                      </span>
                                      <span className="flex-1">
                                        <MathText text={opt} />
                                      </span>
                                    </button>
                                  );
                                })}
                              </div>
                            ) : !revealedIds[i] ? (
                              <button
                                type="button"
                                onClick={() => setRevealedIds((p) => ({ ...p, [i]: true }))}
                                className="mt-2.5 w-full rounded-[18px] px-4 py-3 text-left text-[14.5px] font-bold cursor-pointer"
                                style={{
                                  border: `2px solid ${lnHex}`,
                                  backgroundColor: cardHex,
                                }}
                              >
                                উত্তর দেখো
                              </button>
                            ) : (
                              <div className="mt-2.5 space-y-2.5">
                                <div
                                  className="rounded-[18px] px-4 py-3 text-[14.5px] font-bold"
                                  style={{
                                    border: '2px solid #12a150',
                                    backgroundColor: isDark ? '#0f2e22' : '#e8f8ef',
                                  }}
                                >
                                  <MathText text={q.opts[0] || q.correctAnswerText} />
                                </div>
                                <div className="flex gap-2">
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setAnswers((prev) => {
                                        const c = [...prev];
                                        c[i] = 0;
                                        return c;
                                      })
                                    }
                                    className="flex-1 rounded-[16px] py-2.5 text-[14px] font-bold cursor-pointer"
                                    style={{
                                      border: `2px solid ${picked === 0 ? '#6a1fe8' : lnHex}`,
                                      backgroundColor:
                                        picked === 0
                                          ? isDark
                                            ? '#281a52'
                                            : '#efe8ff'
                                          : cardHex,
                                    }}
                                  >
                                    ✓ পেরেছি
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setAnswers((prev) => {
                                        const c = [...prev];
                                        c[i] = -1;
                                        return c;
                                      })
                                    }
                                    className="flex-1 rounded-[16px] py-2.5 text-[14px] font-bold cursor-pointer"
                                    style={{
                                      border: `2px solid ${picked === -1 ? '#6a1fe8' : lnHex}`,
                                      backgroundColor:
                                        picked === -1
                                          ? isDark
                                            ? '#281a52'
                                            : '#efe8ff'
                                          : cardHex,
                                    }}
                                  >
                                    ✗ পারিনি
                                  </button>
                                </div>
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>

                    {/* Floating OMR FAB */}
                    <button
                      type="button"
                      onClick={() => setOmrOpen(true)}
                      aria-label="প্রশ্ন লিস্ট"
                      className="fixed bottom-24 right-4 sm:right-[max(18px,calc(50%-320px))] lg:right-10 z-20 flex h-[52px] min-w-[52px] items-center justify-center rounded-full px-4 text-[18px] text-white shadow-xl cursor-pointer transition-all"
                      style={{
                        background: 'linear-gradient(135deg, #9155f7, #4c1bb8)',
                      }}
                    >
                      <span>☰</span>
                      {fabWide && (
                        <span className="ml-2 text-[14px] font-bold whitespace-nowrap">
                          প্রশ্ন লিস্ট
                        </span>
                      )}
                    </button>

                    {/* Floating Bottom Timer & Submit Bar */}
                    <div
                      className="fixed bottom-3 left-3 right-3 z-20 mx-auto flex max-w-[644px] lg:max-w-[920px] items-center justify-between rounded-[22px] px-4 lg:px-6 py-2.5 font-extrabold text-white shadow-2xl"
                      style={{ backgroundColor: '#1f0b52' }}
                    >
                      <span className="tabular-nums text-[15px]">{clockText}</span>
                      <button
                        type="button"
                        onClick={() => {
                          const rem = questions.length - answeredCount;
                          if (rem > 0 && submitConfirmRem === null) {
                            setSubmitConfirmRem(rem);
                            return;
                          }
                          void finalizeExam();
                        }}
                        className="rounded-[14px] bg-white px-4 py-2.5 text-[14px] font-extrabold text-[#3b1290] cursor-pointer"
                      >
                        {submitConfirmRem !== null
                          ? `${bn(submitConfirmRem)}টি বাকি, আবার চাপো`
                          : 'সাবমিট করো'}
                      </button>
                      <span className="tabular-nums text-[15px]">
                        {bn(answeredCount)}/{bn(questions.length)}
                      </span>
                    </div>

                    {/* OMR শিট Bottom Sheet */}
                    {omrOpen && (
                      <div
                        className="fixed inset-0 z-30 flex items-end justify-center bg-black/55"
                        onClick={() => setOmrOpen(false)}
                      >
                        <div
                          onClick={(e) => e.stopPropagation()}
                          className="max-h-[75vh] w-full max-w-[540px] lg:max-w-[860px] overflow-y-auto rounded-t-[28px] p-4 pb-7 text-center"
                          style={{ backgroundColor: cardHex, color: txHex }}
                        >
                          <button
                            type="button"
                            onClick={() => setOmrOpen(false)}
                            className="float-right text-[20px] px-2 cursor-pointer"
                          >
                            ✕
                          </button>
                          <h3 className="text-[17px] font-extrabold">OMR শিট</h3>
                          <p className="mb-3 text-[12px]" style={{ color: muHex }}>
                            ভরাট মানে দাগানো। নম্বরে চাপলে সেই প্রশ্নে যাবে।
                          </p>
                          <div className="grid grid-cols-2 gap-2">
                            {questions.map((q, idx) => {
                              const picked = answers[idx];
                              const filled = picked !== null;
                              return (
                                <button
                                  key={idx}
                                  type="button"
                                  onClick={() => {
                                    setOmrOpen(false);
                                    document
                                      .getElementById(`lx-exam-q-${idx}`)
                                      ?.scrollIntoView({ behavior: 'smooth', block: 'center' });
                                  }}
                                  className="flex items-center justify-between rounded-[12px] px-2.5 py-2 cursor-pointer"
                                  style={{
                                    border: `1.5px solid ${filled ? '#8b46f6' : lnHex}`,
                                    backgroundColor: filled
                                      ? isDark
                                        ? '#281a52'
                                        : '#efe8ff'
                                      : cardHex,
                                  }}
                                >
                                  <b>{bn(idx + 1)}</b>
                                  {formatIdx === 0 && (
                                    <span className="flex gap-1">
                                      {q.opts.slice(0, 4).map((_o, j) => {
                                        const isPick = picked === j;
                                        return (
                                          <span
                                            key={j}
                                            className="grid h-[22px] w-[22px] place-items-center rounded-full text-[11px]"
                                            style={
                                              isPick
                                                ? {
                                                    backgroundColor: '#6a1fe8',
                                                    border: '1.5px solid #6a1fe8',
                                                    color: '#fff',
                                                  }
                                                : { border: '1.5px solid #999' }
                                            }
                                          >
                                            {OPTION_LETTERS[j]}
                                          </span>
                                        );
                                      })}
                                    </span>
                                  )}
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      </div>
                    )}
                  </>
                )}

                {/* 7. 1-by-1 Quick Practice */}
                {currentView === 'QUICK_ONE' && questions[quickIdx] && (
                  <div>
                    <div
                      className="mb-2.5 flex justify-between font-bold"
                      style={{ color: pillTxHex }}
                    >
                      <span>
                        প্রশ্ন {bn(quickIdx + 1)}/{bn(questions.length)}
                      </span>
                      <b className="tabular-nums">{clockText}</b>
                    </div>
                    <div
                      className="mb-4 h-2 overflow-hidden rounded-full"
                      style={{ backgroundColor: segHex }}
                    >
                      <div
                        className="h-full rounded-full transition-all duration-300"
                        style={{
                          width: `${((quickIdx + 1) / questions.length) * 100}%`,
                          backgroundColor: '#6a1fe8',
                        }}
                      />
                    </div>

                    <div
                      className="rounded-[24px] p-[18px] text-[17px] font-bold leading-relaxed"
                      style={{ backgroundColor: cardHex, border: `1px solid ${lnHex}` }}
                    >
                      <div>
                        <MathText text={questions[quickIdx].prompt} />
                      </div>
                      <div className="mt-3 space-y-2">
                        {questions[quickIdx].opts.map((opt, j) => {
                          const on = answers[quickIdx] === j;
                          return (
                            <button
                              key={j}
                              type="button"
                              onClick={() =>
                                setAnswers((prev) => {
                                  const c = [...prev];
                                  c[quickIdx] = j;
                                  return c;
                                })
                              }
                              className="flex w-full items-center gap-3 rounded-[18px] px-4 py-3 text-left text-[14.5px] font-bold cursor-pointer"
                              style={{
                                border: `2px solid ${on ? '#6a1fe8' : lnHex}`,
                                backgroundColor: on
                                  ? isDark
                                    ? '#281a52'
                                    : '#efe8ff'
                                  : cardHex,
                              }}
                            >
                              <span
                                className="grid h-7 w-7 shrink-0 place-items-center rounded-full text-[13px]"
                                style={
                                  on
                                    ? {
                                        backgroundColor: '#6a1fe8',
                                        border: '2px solid #6a1fe8',
                                        color: '#ffffff',
                                      }
                                    : { border: '2px solid #777291' }
                                }
                              >
                                {OPTION_LETTERS[j] || 'ক'}
                              </span>
                              <span className="flex-1">
                                <MathText text={opt} />
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => {
                        if (quickIdx >= questions.length - 1) {
                          void finalizeExam();
                        } else {
                          setQuickIdx((p) => p + 1);
                        }
                      }}
                      className="mt-4 w-full rounded-[18px] py-4 text-[16px] font-extrabold text-white shadow-lg cursor-pointer"
                      style={{
                        background: 'linear-gradient(100deg, #8b46f6, #4c1bb8)',
                      }}
                    >
                      {quickIdx >= questions.length - 1 ? 'সাবমিট করো' : 'পরের প্রশ্ন'}
                    </button>
                  </div>
                )}

                {/* 8. Conic-Gradient Score Ring Result View */}
                {currentView === 'RESULT' && (
                  <div>
                    <div
                      className="mx-auto my-3 grid h-[170px] w-[170px] place-items-center rounded-full"
                      style={{
                        background: `conic-gradient(#12a150 ${
                          resultStats.maxScore > 0
                            ? Math.min(100, Math.max(0, (resultStats.score / resultStats.maxScore) * 100))
                            : 0
                        }%, ${segHex} 0)`,
                      }}
                    >
                      <b
                        className="grid h-[136px] w-[136px] place-items-center rounded-full text-[28px] font-extrabold"
                        style={{ backgroundColor: fxBgHex }}
                      >
                        {bn(resultStats.score)}/{bn(resultStats.maxScore)}
                      </b>
                    </div>

                    <div className="mt-5 flex gap-2">
                      <div
                        className="flex-1 rounded-[18px] py-3 text-center text-[15px] font-bold"
                        style={{
                          border: '2px solid #12a150',
                          backgroundColor: isDark ? '#0f2e22' : '#e8f8ef',
                        }}
                      >
                        সঠিক {bn(resultStats.correct)}
                      </div>
                      <div
                        className="flex-1 rounded-[18px] py-3 text-center text-[15px] font-bold"
                        style={{
                          border: '2px solid #e0293f',
                          backgroundColor: isDark ? '#33121d' : '#fdecef',
                        }}
                      >
                        ভুল {bn(resultStats.wrong)}
                      </div>
                      <div
                        className="flex-1 rounded-[18px] py-3 text-center text-[15px] font-bold"
                        style={{ border: `2px solid ${lnHex}`, backgroundColor: cardHex }}
                      >
                        বাদ {bn(resultStats.skipped)}
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => void openLeaderboard()}
                      className="mt-4 w-full rounded-[18px] py-4 text-[16px] font-extrabold text-white shadow-lg cursor-pointer"
                      style={{
                        background: 'linear-gradient(100deg, #8b46f6, #4c1bb8)',
                      }}
                    >
                      🏆 লিডারবোর্ড
                    </button>

                    <button
                      type="button"
                      onClick={() => pushView('REVIEW')}
                      className="mt-3 w-full rounded-[18px] py-4 text-[16px] font-extrabold cursor-pointer"
                      style={{
                        backgroundColor: cardHex,
                        color: pillTxHex,
                        border: `1.5px solid ${lnHex}`,
                      }}
                    >
                      সমাধান দেখো
                    </button>
                  </div>
                )}

                {/* 9. Solution Review */}
                {currentView === 'REVIEW' && (
                  <div className="space-y-3.5 lg:space-y-0 lg:grid lg:grid-cols-2 2xl:grid-cols-3 lg:gap-4 lg:items-start">
                    {questions.map((q, idx) => {
                      const picked = answers[idx];
                      const corr = q.ansIdx >= 0 ? q.ansIdx : 0;
                      return (
                        <div
                          key={q.id || idx}
                          className="rounded-[24px] p-[18px] text-[16.5px] font-bold leading-relaxed"
                          style={{ backgroundColor: cardHex, border: `1px solid ${lnHex}` }}
                        >
                          <div>
                            {bn(idx + 1)}. <MathText text={q.prompt} />
                          </div>

                          <div
                            className="mt-2.5 rounded-[18px] px-4 py-3 text-[14.5px] font-bold"
                            style={{
                              border: '2px solid #12a150',
                              backgroundColor: isDark ? '#0f2e22' : '#e8f8ef',
                            }}
                          >
                            ✓ <MathText text={q.opts[corr] || q.correctAnswerText} />
                          </div>

                          {picked !== corr && (
                            <div
                              className="mt-2 rounded-[18px] px-4 py-3 text-[14.5px] font-bold"
                              style={{
                                border: '2px solid #e0293f',
                                backgroundColor: isDark ? '#33121d' : '#fdecef',
                              }}
                            >
                              {picked === null || picked < 0 ? (
                                'উত্তর দাওনি'
                              ) : (
                                <MathText text={q.opts[picked] || 'পারোনি'} />
                              )}
                            </div>
                          )}

                          {q.exp && (
                            <div
                              className="mt-3 rounded-[14px] p-3 text-[14px] font-medium leading-relaxed"
                              style={{ backgroundColor: pillBgHex, color: txHex }}
                            >
                              <b>ব্যাখ্যা:</b> <MathText text={q.exp} />
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}

                {/* 10. 2-1-3 Crown Podium Trophy Leaderboard */}
                {currentView === 'LEADERBOARD' && leaderboard && (
                  <div>
                    {/* 2 - 1 - 3 Podium */}
                    <div
                      className="-mx-[18px] mb-4 flex items-end gap-2.5 rounded-b-[30px] px-4 pt-7 text-center text-white"
                      style={{
                        background: 'linear-gradient(160deg, #2b0b6b, #160540)',
                      }}
                    >
                      {[1, 0, 2].map((rankIdx) => {
                        const p = leaderboard.entries[rankIdx] || {
                          rank: rankIdx + 1,
                          name: '—',
                          points: 0,
                          isMe: false,
                        };
                        const medalColor =
                          rankIdx === 0 ? '#f5b50a' : rankIdx === 1 ? '#9fb0c8' : '#d9824b';
                        const barH = rankIdx === 0 ? 112 : rankIdx === 1 ? 80 : 60;
                        const avSize = rankIdx === 0 ? 74 : 60;
                        return (
                          <div
                            key={rankIdx}
                            className="flex min-w-0 flex-1 flex-col items-center"
                          >
                            {rankIdx === 0 && (
                              <span className="mb-0.5 text-[28px] leading-none">👑</span>
                            )}
                            <span
                              className="grid place-items-center rounded-full bg-[#ede5ff] text-[22px] font-extrabold text-[#3b1290]"
                              style={{
                                width: avSize,
                                height: avSize,
                                border: `4px solid ${medalColor}`,
                              }}
                            >
                              {String(p.name || 'শ')
                                .trim()
                                .charAt(0)
                                .toUpperCase()}
                            </span>
                            <b
                              className={`mt-1.5 max-w-full truncate text-[13.5px] ${
                                p.isMe ? 'text-[#fde68a]' : 'text-white'
                              }`}
                            >
                              {p.isMe ? `${p.name} (তুমি)` : p.name}
                            </b>
                            <small className="mb-2 text-[11.5px] text-[#cfc0f5]">
                              {bn(p.points)} পয়েন্ট
                            </small>
                            <div
                              className="w-full rounded-t-[18px] pt-2.5 text-[28px] font-extrabold"
                              style={{
                                height: barH,
                                background: `linear-gradient(${medalColor}, rgba(255,255,255,0.08))`,
                                textShadow: '0 2px 6px rgba(0,0,0,0.4)',
                              }}
                            >
                              {bn(rankIdx + 1)}
                            </div>
                          </div>
                        );
                      })}
                    </div>

                    {/* My Rank Banner */}
                    <div
                      className="mb-3.5 flex items-center gap-4 rounded-[22px] px-5 py-4 text-white"
                      style={{
                        background: 'linear-gradient(110deg, #9155f7, #4c1bb8)',
                      }}
                    >
                      <div>
                        <small className="block text-[12px] text-[#e5d8ff]">তোমার অবস্থান</small>
                        <b className="text-[30px] font-extrabold">#{bn(leaderboard.myRank)}</b>
                      </div>
                      <p className="flex-1 text-right text-[13.5px] font-semibold leading-snug">
                        {leaderboard.myRank === 1
                          ? 'তুমি সবার উপরে আছো'
                          : leaderboard.pointsToNext > 0
                            ? `উপরের জনকে ছুঁতে আর ${bn(leaderboard.pointsToNext)} পয়েন্ট দরকার`
                            : 'উপরের জনের সমান পয়েন্ট তোমার'}
                      </p>
                    </div>

                    {/* Remaining Rank Rows */}
                    <div className="space-y-2.5 lg:space-y-0 lg:grid lg:grid-cols-2 2xl:grid-cols-3 lg:gap-3">
                      {leaderboard.entries.slice(3).map((p) => (
                        <div
                          key={`${p.rank}-${p.name}`}
                          className="flex items-center gap-3 rounded-[20px] px-4 py-3"
                          style={{
                            backgroundColor: p.isMe
                              ? isDark
                                ? '#281a52'
                                : '#efe8ff'
                              : cardHex,
                            border: `2px solid ${p.isMe ? '#6a1fe8' : lnHex}`,
                          }}
                        >
                          <span
                            className="min-w-[24px] font-extrabold"
                            style={{ color: muHex }}
                          >
                            {bn(p.rank)}
                          </span>
                          <span className="grid h-[44px] w-[44px] shrink-0 place-items-center rounded-full bg-[#ede5ff] text-[18px] font-extrabold text-[#3b1290]">
                            {String(p.name || 'শ')
                              .trim()
                              .charAt(0)
                              .toUpperCase()}
                          </span>
                          <b className="flex-1 truncate text-[15px]">
                            {p.isMe ? `${p.name} (তুমি)` : p.name}
                          </b>
                          <span className="text-[13px] font-bold" style={{ color: muHex }}>
                            {bn(p.points)} পয়েন্ট
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
