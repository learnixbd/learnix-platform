import React, { useEffect, useMemo, useState } from 'react';
import { useParams, useNavigate, Link } from 'react-router-dom';
import {
  Play,
  Lock,
  CheckCircle2,
  Clock,
  BookOpen,
  Star,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  ChevronUp,
  ShieldCheck,
  Bell,
  FileCheck2,
  FileText,
  ExternalLink,
  Smartphone,
  Sparkles,
  Zap,
  X,
} from 'lucide-react';
import { apiFetch, formatDuration, formatPrice, resolveApiUrl } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { useLearnixTheme } from '../lib/theme';
import { SponsoredAdOverlay, AdCampaignData } from '../components/SponsoredAdOverlay';

interface CourseLessonItem {
  id: string;
  title: string;
  description: string | null;
  topic?: string | null;
  lectureNumber?: number;
  thumbnailUrl?: string | null;
  durationSec: number;
  isDemo: boolean;
  allowDownload: boolean;
  canWatch: boolean;
  completed: boolean;
  positionSec: number;
}

interface CourseChapterItem {
  id: string;
  subjectId?: string | null;
  title: string;
  lessons: CourseLessonItem[];
}

interface CourseNoteItem {
  id: string;
  subjectId?: string | null;
  chapterId?: string | null;
  title: string;
  topic?: string | null;
  description?: string | null;
  fileUrl?: string | null;
  content?: string | null;
  locked?: boolean;
}

interface CourseExamItem {
  id: string;
  title: string;
  examType: string;
  durationMinutes: number;
  totalMarks: number;
  questionCount: number;
}

interface CourseSubjectItem {
  id: string;
  name: string;
  sortOrder: number;
  chapters: CourseChapterItem[];
  notes: CourseNoteItem[];
  exams: CourseExamItem[];
}

interface CourseDetail {
  id: string;
  slug: string;
  title: string;
  subtitle: string;
  description: string;
  thumbnailUrl: string;
  coverUrl: string;
  instructorName: string;
  instructorTitle: string;
  instructorBio: string | null;
  category: { name: string; slug: string };
  className?: string | null;
  batchName?: string | null;
  level: string;
  language: string;
  priceCents: number;
  paidPriceCents?: number;
  allowFreeEnrollment?: boolean;
  originalCents: number | null;
  discountPercent?: number;
  isPremium: boolean;
  totalDurationSec: number;
  totalLessons: number;
  ratingAvg: number;
  ratingCount: number;
  features: string[];
  tags: string[];
  isEnrolled: boolean;
  enrollmentTier?: 'FREE_ADS' | 'FREE_TRIAL_7D' | 'PAID_AD_FREE' | null;
  adsEnabled?: boolean;
  canUpgradeAdFree?: boolean;
  trialActive?: boolean;
  trialExpired?: boolean;
  trialRemainingSec?: number;
  userHasUsedTrial?: boolean;
  entryAd?: AdCampaignData | null;
  progressPercent: number;
  subjects?: CourseSubjectItem[];
  chapters: CourseChapterItem[];
  notes?: CourseNoteItem[];
  reviews: Array<{
    id: string;
    rating: number;
    comment: string;
    createdAt: string;
    user: { fullName: string };
  }>;
  exams: CourseExamItem[];
}

const SUBJECT_BANNER_PALETTES = [
  'linear-gradient(135deg, #04132c 0%, #092b5a 55%, #0d4792 100%)',
  'linear-gradient(135deg, #1b1a05 0%, #3d3909 55%, #5c530e 100%)',
  'linear-gradient(135deg, #19072e 0%, #3a0f68 55%, #5b189a 100%)',
  'linear-gradient(135deg, #2b0709 0%, #5e1116 55%, #8c1a20 100%)',
  'linear-gradient(135deg, #042415 0%, #094d2c 55%, #0f7342 100%)',
  'linear-gradient(135deg, #041f29 0%, #09475c 55%, #0e6b87 100%)',
  'linear-gradient(135deg, #290722 0%, #5a104a 55%, #85186e 100%)',
  'linear-gradient(135deg, #261405 0%, #572e0b 55%, #854611 100%)',
];

function isNoticeNote(note: CourseNoteItem): boolean {
  const hay = `${note.topic || ''} ${note.title || ''}`.toLowerCase();
  return hay.includes('notice') || hay.includes('নোটিশ') || hay.includes('announcement');
}

function stripSubjectHeadline(name: string): string {
  const parts = name.split(/\s*[-–—|]\s*/);
  return (parts[0] || name).trim();
}

export const CourseDetailsPage: React.FC = () => {
  const { slug } = useParams<{ slug: string }>();
  const navigate = useNavigate();
  const { user } = useAuth();
  const [theme] = useLearnixTheme();
  const isDark = theme === 'dark';

  const [course, setCourse] = useState<CourseDetail | null>(null);
  const [loading, setLoading] = useState(true);

  // Enrolled Course Hub state (Screenshots 1, 2, 3)
  const [hubTab, setHubTab] = useState<'subjects' | 'notices' | 'exams' | 'notes'>('subjects');
  const [selectedSubjectId, setSelectedSubjectId] = useState<string | null>(null);
  const [activeTextNote, setActiveTextNote] = useState<CourseNoteItem | null>(null);

  // Unenrolled curriculum preview state
  const [expandedChapters, setExpandedChapters] = useState<Record<string, boolean>>({});
  const [showEntryAd, setShowEntryAd] = useState(false);

  const loadCourse = async () => {
    if (!slug) return;
    setLoading(true);
    try {
      const data = await apiFetch<{ course: CourseDetail }>(`/courses/${slug}`);
      setCourse(data.course);
      setSelectedSubjectId(null);
      setHubTab('subjects');
      if (data.course.isEnrolled && data.course.adsEnabled) {
        const storageKey = `lnx_entry_ad_seen_${data.course.slug}`;
        let alreadySeen = false;
        try {
          alreadySeen = sessionStorage.getItem(storageKey) === '1';
        } catch {
          alreadySeen = false;
        }
        if (!alreadySeen) {
          setShowEntryAd(true);
        }
      } else {
        setShowEntryAd(false);
      }
      const initialExpand: Record<string, boolean> = {};
      data.course.chapters.forEach((ch, idx) => {
        initialExpand[ch.id] = idx === 0;
      });
      setExpandedChapters(initialExpand);
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadCourse();
  }, [slug]);

  const normalizedSubjects = useMemo<CourseSubjectItem[]>(() => {
    if (!course) return [];
    const rawSubjects = course.subjects ? [...course.subjects] : [];
    const assignedChapterIds = new Set(
      rawSubjects.flatMap((s) => (s.chapters || []).map((ch) => ch.id))
    );
    const unassignedChapters = (course.chapters || []).filter(
      (ch) => !assignedChapterIds.has(ch.id)
    );

    if (rawSubjects.length === 0) {
      if (unassignedChapters.length === 0) return [];
      return [
        {
          id: 'default-subject',
          name: course.title,
          sortOrder: 1,
          chapters: unassignedChapters,
          notes: course.notes || [],
          exams: course.exams || [],
        },
      ];
    }

    if (unassignedChapters.length > 0) {
      return [
        ...rawSubjects,
        {
          id: 'general-modules',
          name: 'General Modules',
          sortOrder: rawSubjects.length + 1,
          chapters: unassignedChapters,
          notes: [],
          exams: [],
        },
      ];
    }

    return rawSubjects;
  }, [course]);

  const allCourseNotes = useMemo<CourseNoteItem[]>(() => {
    if (!course) return [];
    const map = new Map<string, CourseNoteItem>();
    for (const n of course.notes || []) {
      map.set(n.id, n);
    }
    for (const s of course.subjects || []) {
      for (const n of s.notes || []) {
        if (!map.has(n.id)) map.set(n.id, n);
      }
    }
    return Array.from(map.values());
  }, [course]);

  const noticeItems = useMemo(
    () => allCourseNotes.filter((n) => isNoticeNote(n)),
    [allCourseNotes]
  );

  const studyNoteItems = useMemo(
    () => allCourseNotes.filter((n) => !isNoticeNote(n)),
    [allCourseNotes]
  );

  const allCourseExams = useMemo<CourseExamItem[]>(() => {
    if (!course) return [];
    const map = new Map<string, CourseExamItem>();
    for (const ex of course.exams || []) {
      map.set(ex.id, ex);
    }
    for (const s of course.subjects || []) {
      for (const ex of s.exams || []) {
        if (!map.has(ex.id)) map.set(ex.id, ex);
      }
    }
    return Array.from(map.values());
  }, [course]);

  if (loading || !course) {
    return (
      <div className="mx-auto max-w-4xl px-4 py-8 space-y-5">
        <div className="h-36 rounded-[26px] skeleton-shimmer" />
        <div className="h-12 w-80 rounded-2xl skeleton-shimmer" />
        <div className="space-y-3.5">
          <div className="h-28 rounded-[22px] skeleton-shimmer" />
          <div className="h-28 rounded-[22px] skeleton-shimmer" />
          <div className="h-28 rounded-[22px] skeleton-shimmer" />
        </div>
      </div>
    );
  }

  // Strict enrollment lock: non-demo videos & notes ALWAYS stay locked until explicit enrollment
  const hasFullCourseAccess = Boolean(course.isEnrolled);
  const resolvedPaidPriceCents = course.paidPriceCents || course.priceCents || 49900;
  const resolvedOrigPriceCents =
    course.originalCents && course.originalCents > resolvedPaidPriceCents
      ? course.originalCents
      : Math.max(resolvedPaidPriceCents + 10000, Math.ceil((resolvedPaidPriceCents * 1.65) / 5000) * 5000);
  const resolvedDiscountPct =
    course.discountPercent && course.discountPercent > 0
      ? course.discountPercent
      : Math.max(
          1,
          Math.min(95, Math.round(((resolvedOrigPriceCents - resolvedPaidPriceCents) / resolvedOrigPriceCents) * 100))
        );
  const dismissEntryAd = () => {
    try {
      sessionStorage.setItem(`lnx_entry_ad_seen_${course.slug}`, '1');
    } catch {
      // ignore storage errors
    }
    setShowEntryAd(false);
  };
  const selectedSubject = selectedSubjectId
    ? normalizedSubjects.find((s) => s.id === selectedSubjectId) || null
    : null;

  // ============================================================================
  // ENROLLED / OPEN COURSE HUB UI (Screenshots 1, 2, 3)
  // ============================================================================
  if (hasFullCourseAccess) {
    const surfaceCard = isDark
      ? 'bg-[#0d1430] border-sky-500/20 shadow-[0_8px_28px_rgba(2,6,23,0.45)]'
      : 'bg-white border-slate-200/85 shadow-[0_6px_24px_rgba(15,23,42,0.05)]';

    const backCircleClass = isDark
      ? 'bg-[#1570EF]/20 text-[#60A5FA] group-hover:bg-[#1570EF]/30'
      : 'bg-[#E0F2FE] text-[#1570EF] group-hover:bg-[#BAE6FD]';

    const chevronCircleClass = isDark
      ? 'bg-[#1570EF]/20 text-[#60A5FA] group-hover:bg-[#1570EF] group-hover:text-white'
      : 'bg-[#E0F2FE] text-[#1570EF] group-hover:bg-[#1570EF] group-hover:text-white';

    // LEVEL 2: Inside a Subject -> Chapters List (Screenshot 3)
    if (selectedSubject) {
      const subjectIdx = Math.max(
        0,
        normalizedSubjects.findIndex((s) => s.id === selectedSubject.id)
      );
      const bannerGradient =
        SUBJECT_BANNER_PALETTES[subjectIdx % SUBJECT_BANNER_PALETTES.length];

      return (
        <div className="mx-auto max-w-4xl px-4 sm:px-6 py-5 pb-24 space-y-5">
          {/* Top Header Card */}
          <section className={`rounded-[26px] border p-5 sm:p-7 space-y-4 ${surfaceCard}`}>
            <button
              type="button"
              onClick={() => setSelectedSubjectId(null)}
              className="inline-flex items-center gap-2.5 group"
            >
              <span
                className={`flex h-9 w-9 items-center justify-center rounded-full transition-colors ${backCircleClass}`}
              >
                <ChevronLeft className="h-5 w-5" />
              </span>
              <span
                className={`text-[15px] font-bold ${
                  isDark ? 'text-white' : 'text-slate-900'
                }`}
              >
                Back
              </span>
            </button>

            <div className="space-y-2.5 pt-1">
              <div className="flex items-center gap-2 text-[12px] font-extrabold uppercase tracking-[0.12em] text-[#1570EF]">
                <span className="h-2.5 w-2.5 rounded-full bg-[#1570EF]" />
                <span>CHAPTERS</span>
              </div>

              <h1
                className={`font-display text-2xl sm:text-[28px] font-extrabold leading-snug ${
                  isDark ? 'text-white' : 'text-slate-900'
                }`}
              >
                {selectedSubject.name}
              </h1>

              <div className="pt-1">
                <div className="h-1 w-11 rounded-full bg-[#1570EF]" />
              </div>

              <div className="pt-1.5">
                <span
                  className={`inline-flex items-center rounded-xl border px-3.5 py-1.5 text-xs font-semibold ${
                    isDark
                      ? 'border-sky-500/20 bg-white/[0.04] text-slate-300'
                      : 'border-slate-200 bg-slate-50 text-slate-600'
                  }`}
                >
                  {selectedSubject.chapters.length}{' '}
                  {selectedSubject.chapters.length === 1 ? 'chapter' : 'chapters'}
                </span>
              </div>
            </div>
          </section>

          {/* Chapters List */}
          {selectedSubject.chapters.length === 0 ? (
            <div className={`rounded-[22px] border p-10 text-center space-y-2 ${surfaceCard}`}>
              <p
                className={`text-sm font-bold ${
                  isDark ? 'text-white' : 'text-slate-800'
                }`}
              >
                No chapters uploaded yet
              </p>
              <p className="text-xs text-slate-400">
                Chapters and recorded classes for {selectedSubject.name} will appear here soon.
              </p>
            </div>
          ) : (
            <div className="space-y-3.5">
              {selectedSubject.chapters.map((chapter, idx) => {
                const badgeNum = String(idx + 1).padStart(2, '0');
                const firstLesson =
                  chapter.lessons.find((l) => l.canWatch) || chapter.lessons[0] || null;
                const chapterThumb =
                  firstLesson?.thumbnailUrl || course.thumbnailUrl || course.coverUrl || '';

                return (
                  <button
                    key={chapter.id}
                    type="button"
                    onClick={() => {
                      if (firstLesson) {
                        navigate(`/watch/${firstLesson.id}`);
                      }
                    }}
                    disabled={!firstLesson}
                    className={`w-full text-left rounded-[22px] border p-3.5 sm:p-4 flex items-center gap-3.5 sm:gap-4 transition-all duration-150 group hover:-translate-y-0.5 disabled:opacity-60 ${surfaceCard}`}
                  >
                    {/* Left 16:9 Chapter Banner + Bottom-Right Blue Pill Badge */}
                    <div
                      className="dark-hero relative w-[124px] sm:w-[152px] aspect-video rounded-2xl overflow-hidden shrink-0 border border-slate-900/10"
                      style={{ background: bannerGradient }}
                    >
                      {chapterThumb ? (
                        <>
                          <img
                            src={resolveApiUrl(chapterThumb)}
                            alt={chapter.title}
                            loading="lazy"
                            className="h-full w-full object-cover opacity-55 group-hover:scale-[1.03] transition-transform duration-300"
                          />
                          <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/35 to-black/25 flex items-center justify-center p-2 text-center">
                            <span className="font-display text-[11px] sm:text-xs font-extrabold text-amber-300 line-clamp-2 leading-tight drop-shadow">
                              {chapter.title}
                            </span>
                          </div>
                        </>
                      ) : (
                        <div className="h-full w-full flex items-center justify-center p-2 text-center">
                          <span className="font-display text-[11px] sm:text-xs font-extrabold text-amber-300 line-clamp-2 leading-tight">
                            {chapter.title}
                          </span>
                        </div>
                      )}

                      <span className="absolute bottom-1.5 right-1.5 rounded-lg bg-[#1570EF] border border-white/30 px-2 py-0.5 text-[11px] font-extrabold text-white shadow-sm tabular-nums">
                        {badgeNum}
                      </span>
                    </div>

                    {/* Center Chapter Info */}
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex items-center gap-1.5 text-[11px] font-extrabold uppercase tracking-[0.08em] text-[#1570EF]">
                        <span className="h-1.5 w-1.5 rounded-full bg-[#1570EF]" />
                        <span>CHAPTER</span>
                      </div>
                      <h3
                        className={`font-display text-[15px] sm:text-[17px] font-bold leading-snug line-clamp-2 ${
                          isDark ? 'text-white' : 'text-slate-900'
                        }`}
                      >
                        {chapter.title}
                      </h3>
                      {chapter.lessons.length > 0 && (
                        <p className="text-[11.5px] font-medium text-slate-400">
                          {chapter.lessons.length}{' '}
                          {chapter.lessons.length === 1 ? 'Module' : 'Modules'}
                        </p>
                      )}
                    </div>

                    {/* Right Light-Blue Circular Chevron */}
                    <span
                      className={`flex h-9 w-9 sm:h-10 sm:w-10 shrink-0 items-center justify-center rounded-full transition-colors ${chevronCircleClass}`}
                    >
                      <ChevronRight className="h-5 w-5" />
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      );
    }

    // LEVEL 1: Course Subjects Hub (Screenshots 1 & 2)
    const hubTabs = [
      { id: 'subjects' as const, label: 'Subjects', icon: BookOpen },
      { id: 'notices' as const, label: 'Notices', icon: Bell },
      { id: 'exams' as const, label: 'Exams', icon: FileCheck2 },
      { id: 'notes' as const, label: 'Notes', icon: FileText },
    ];

    return (
      <div className="mx-auto max-w-4xl px-4 sm:px-6 py-5 pb-24 space-y-5">
        {showEntryAd && course.adsEnabled && (
          <SponsoredAdOverlay
            mode="interstitial"
            courseTitle={course.title}
            courseSlug={course.slug}
            paidPriceCents={resolvedPaidPriceCents}
            ad={course.entryAd}
            onCompleteOrSkip={dismissEntryAd}
            onUpgradeClick={() => {
              dismissEntryAd();
              navigate(`/enroll/${course.slug}?mode=upgrade`);
            }}
          />
        )}

        {/* Top Course Title Card */}
        <section className={`rounded-[26px] border p-5 sm:p-7 space-y-4 ${surfaceCard}`}>
          <div className="flex items-center justify-between gap-3 flex-wrap">
            <button
              type="button"
              onClick={() => navigate('/courses')}
              className="inline-flex items-center gap-2.5 group"
            >
              <span
                className={`flex h-9 w-9 items-center justify-center rounded-full transition-colors ${backCircleClass}`}
              >
                <ChevronLeft className="h-5 w-5" />
              </span>
              <span
                className={`text-[15px] font-bold ${
                  isDark ? 'text-white' : 'text-slate-900'
                }`}
              >
                Back
              </span>
            </button>

            {course.adsEnabled ? (
              <button
                type="button"
                onClick={() => navigate(`/enroll/${course.slug}?mode=upgrade`)}
                className="inline-flex items-center gap-1.5 rounded-full bg-gradient-to-r from-[#1570EF] to-violet-600 px-3.5 py-1.5 text-xs font-extrabold text-white shadow-sm hover:brightness-110 transition"
              >
                <Sparkles className="h-3.5 w-3.5" />
                <span>Upgrade Ad-Free · {formatPrice(resolvedPaidPriceCents)}</span>
              </button>
            ) : course.trialActive ? (
              <div className="flex items-center gap-2 flex-wrap">
                <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/15 border border-emerald-500/30 px-3 py-1 text-xs font-extrabold text-emerald-500">
                  <ShieldCheck className="h-3.5 w-3.5" />
                  <span>
                    7-Day Trial · {Math.max(1, Math.ceil((course.trialRemainingSec || 86400) / 86400))}d left (No Ads)
                  </span>
                </span>
                <button
                  type="button"
                  onClick={() => navigate(`/enroll/${course.slug}?mode=upgrade`)}
                  className="inline-flex items-center gap-1 rounded-full bg-[#1570EF] px-3 py-1 text-[11px] font-extrabold text-white shadow-sm hover:bg-[#1D4ED8] transition"
                >
                  <Sparkles className="h-3 w-3" />
                  <span>Lifetime Ad-Free</span>
                </button>
              </div>
            ) : (
              <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/15 border border-emerald-500/30 px-3 py-1 text-xs font-extrabold text-emerald-500">
                <ShieldCheck className="h-3.5 w-3.5" />
                <span>Ad-Free Premium</span>
              </span>
            )}
          </div>

          <h1
            className={`font-display text-2xl sm:text-[28px] font-extrabold leading-snug ${
              isDark ? 'text-white' : 'text-slate-900'
            }`}
          >
            {course.title}
          </h1>
        </section>

        {/* Horizontal Pill Tabs: Subjects | Notices | Exams | Notes */}
        <div className="no-scrollbar flex items-center gap-2.5 overflow-x-auto pb-1">
          {hubTabs.map((t) => {
            const Icon = t.icon;
            const active = hubTab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setHubTab(t.id)}
                className={`shrink-0 inline-flex items-center gap-2 rounded-2xl px-4 py-2.5 text-[13.5px] font-bold transition-all ${
                  active
                    ? isDark
                      ? 'border-2 border-[#1570EF] bg-[#1570EF]/15 text-white shadow-sm'
                      : 'border-2 border-[#1570EF] bg-white text-slate-900 shadow-sm'
                    : isDark
                      ? 'border border-sky-500/20 bg-[#0d1430] text-slate-400 hover:text-white'
                      : 'border border-slate-200/90 bg-white text-slate-500 hover:text-slate-900'
                }`}
              >
                <Icon
                  className={`h-4 w-4 ${
                    active ? 'text-[#1570EF]' : 'text-slate-400'
                  }`}
                />
                <span>{t.label}</span>
              </button>
            );
          })}
        </div>

        {/* TAB 1: SUBJECTS */}
        {hubTab === 'subjects' && (
          <div className="space-y-3.5">
            {normalizedSubjects.length === 0 ? (
              <div className={`rounded-[22px] border p-10 text-center space-y-2 ${surfaceCard}`}>
                <p
                  className={`text-sm font-bold ${
                    isDark ? 'text-white' : 'text-slate-800'
                  }`}
                >
                  No subjects added yet
                </p>
                <p className="text-xs text-slate-400">
                  Course subjects and recorded lectures will appear here once published.
                </p>
              </div>
            ) : (
              normalizedSubjects.map((sub, idx) => {
                const badgeNum = String(idx + 1).padStart(2, '0');
                const palette =
                  SUBJECT_BANNER_PALETTES[idx % SUBJECT_BANNER_PALETTES.length];
                const firstThumb =
                  sub.chapters
                    .flatMap((c) => c.lessons)
                    .find((l) => Boolean(l.thumbnailUrl))?.thumbnailUrl || null;
                const shortHeadline = stripSubjectHeadline(sub.name);

                return (
                  <button
                    key={sub.id}
                    type="button"
                    onClick={() => setSelectedSubjectId(sub.id)}
                    className={`w-full text-left rounded-[22px] border p-3.5 sm:p-4 flex items-center gap-3.5 sm:gap-4 transition-all duration-150 group hover:-translate-y-0.5 ${surfaceCard}`}
                  >
                    {/* Left 16:9 Academic Subject Banner + Blue Number Pill */}
                    <div
                      className="dark-hero relative w-[124px] sm:w-[152px] aspect-video rounded-2xl overflow-hidden shrink-0 border border-slate-900/10"
                      style={{ background: palette }}
                    >
                      {firstThumb && (
                        <img
                          src={resolveApiUrl(firstThumb)}
                          alt={sub.name}
                          loading="lazy"
                          className="absolute inset-0 h-full w-full object-cover opacity-30 group-hover:scale-[1.03] transition-transform duration-300"
                        />
                      )}
                      <div className="relative z-10 h-full w-full flex flex-col items-center justify-center px-2.5 text-center">
                        <span className="text-[8px] font-bold uppercase tracking-[0.18em] text-sky-200/80 mb-0.5">
                          LEARNIX
                        </span>
                        <span className="font-display text-[12px] sm:text-[13px] font-extrabold text-amber-300 line-clamp-2 leading-tight drop-shadow">
                          {shortHeadline}
                        </span>
                      </div>

                      <span className="absolute bottom-1.5 right-1.5 z-20 rounded-lg bg-[#1570EF] border border-white/30 px-2 py-0.5 text-[11px] font-extrabold text-white shadow-sm tabular-nums">
                        {badgeNum}
                      </span>
                    </div>

                    {/* Center Subject Label + Bold Title */}
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex items-center gap-1.5 text-[11px] font-extrabold uppercase tracking-[0.08em] text-[#1570EF]">
                        <span className="h-1.5 w-1.5 rounded-full bg-[#1570EF]" />
                        <span>SUBJECT</span>
                      </div>
                      <h3
                        className={`font-display text-[15.5px] sm:text-[17px] font-bold leading-snug line-clamp-2 ${
                          isDark ? 'text-white' : 'text-slate-900'
                        }`}
                      >
                        {sub.name}
                      </h3>
                    </div>

                    {/* Right Light-Blue Circular Chevron */}
                    <span
                      className={`flex h-9 w-9 sm:h-10 sm:w-10 shrink-0 items-center justify-center rounded-full transition-colors ${chevronCircleClass}`}
                    >
                      <ChevronRight className="h-5 w-5" />
                    </span>
                  </button>
                );
              })
            )}
          </div>
        )}

        {/* TAB 2: NOTICES */}
        {hubTab === 'notices' && (
          <div className="space-y-3">
            {noticeItems.length === 0 ? (
              <div className={`rounded-[22px] border p-10 text-center space-y-2 ${surfaceCard}`}>
                <Bell className="mx-auto h-7 w-7 text-[#1570EF]" />
                <p
                  className={`text-sm font-bold ${
                    isDark ? 'text-white' : 'text-slate-800'
                  }`}
                >
                  No course notices yet
                </p>
                <p className="text-xs text-slate-400">
                  Important schedule updates and batch announcements will appear here.
                </p>
              </div>
            ) : (
              noticeItems.map((notice) => (
                <div
                  key={notice.id}
                  className={`rounded-[22px] border p-4 sm:p-5 flex items-start justify-between gap-3.5 ${surfaceCard}`}
                >
                  <div className="flex items-start gap-3.5 min-w-0">
                    <span
                      className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl ${
                        isDark
                          ? 'bg-[#1570EF]/15 text-[#60A5FA]'
                          : 'bg-[#EFF6FF] text-[#1570EF]'
                      }`}
                    >
                      <Bell className="h-5 w-5" />
                    </span>
                    <div className="min-w-0 space-y-1">
                      <h3
                        className={`text-[15px] font-bold ${
                          isDark ? 'text-white' : 'text-slate-900'
                        }`}
                      >
                        {notice.title}
                      </h3>
                      {(notice.description || notice.content) && (
                        <p className="text-xs text-slate-400 whitespace-pre-line leading-relaxed">
                          {notice.description || notice.content}
                        </p>
                      )}
                    </div>
                  </div>
                  {notice.fileUrl && (
                    <a
                      href={resolveApiUrl(notice.fileUrl)}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-slate-400 hover:text-[#1570EF]"
                    >
                      <ExternalLink className="h-4 w-4" />
                    </a>
                  )}
                </div>
              ))
            )}
          </div>
        )}

        {/* TAB 3: EXAMS */}
        {hubTab === 'exams' && (
          <div className="space-y-3">
            {allCourseExams.length === 0 ? (
              <div className={`rounded-[22px] border p-10 text-center space-y-2 ${surfaceCard}`}>
                <FileCheck2 className="mx-auto h-7 w-7 text-[#1570EF]" />
                <p
                  className={`text-sm font-bold ${
                    isDark ? 'text-white' : 'text-slate-800'
                  }`}
                >
                  No exams scheduled yet
                </p>
                <p className="text-xs text-slate-400">
                  Practice tests and model exams for this course will appear here.
                </p>
              </div>
            ) : (
              allCourseExams.map((ex) => (
                <div
                  key={ex.id}
                  className={`rounded-[22px] border p-4 sm:p-5 flex items-center justify-between gap-3.5 ${surfaceCard}`}
                >
                  <div className="flex items-center gap-3.5 min-w-0">
                    <span
                      className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl ${
                        isDark
                          ? 'bg-[#1570EF]/15 text-[#60A5FA]'
                          : 'bg-[#EFF6FF] text-[#1570EF]'
                      }`}
                    >
                      <FileCheck2 className="h-5 w-5" />
                    </span>
                    <div className="min-w-0">
                      <h3
                        className={`text-[15px] font-bold truncate ${
                          isDark ? 'text-white' : 'text-slate-900'
                        }`}
                      >
                        {ex.title}
                      </h3>
                      <p className="text-xs text-slate-400 mt-0.5">
                        {ex.questionCount} Qs · {ex.durationMinutes} min · {ex.totalMarks} marks
                      </p>
                    </div>
                  </div>
                  <Link
                    to={`/exams/${ex.id}/take`}
                    className="shrink-0 rounded-xl bg-[#1570EF] hover:bg-[#1D4ED8] px-4 py-2 text-xs font-bold text-white transition-colors"
                  >
                    Start Exam
                  </Link>
                </div>
              ))
            )}
          </div>
        )}

        {/* TAB 4: NOTES */}
        {hubTab === 'notes' && (
          <div className="space-y-3">
            {studyNoteItems.length === 0 ? (
              <div className={`rounded-[22px] border p-10 text-center space-y-2 ${surfaceCard}`}>
                <FileText className="mx-auto h-7 w-7 text-[#1570EF]" />
                <p
                  className={`text-sm font-bold ${
                    isDark ? 'text-white' : 'text-slate-800'
                  }`}
                >
                  No handouts uploaded yet
                </p>
                <p className="text-xs text-slate-400">
                  Lecture sheets, session notes, practice sets, and solutions will appear here.
                </p>
              </div>
            ) : (
              studyNoteItems.map((note) => (
                <button
                  key={note.id}
                  type="button"
                  onClick={() => {
                    if (note.fileUrl) {
                      window.open(resolveApiUrl(note.fileUrl), '_blank', 'noopener,noreferrer');
                    } else if (note.content || note.description) {
                      setActiveTextNote(note);
                    }
                  }}
                  className={`w-full text-left rounded-[22px] border p-4 sm:p-5 flex items-center justify-between gap-3.5 transition hover:-translate-y-0.5 ${surfaceCard}`}
                >
                  <div className="flex items-center gap-3.5 min-w-0">
                    <span
                      className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl ${
                        isDark
                          ? 'bg-[#1570EF]/15 text-[#60A5FA]'
                          : 'bg-[#EFF6FF] text-[#1570EF]'
                      }`}
                    >
                      <FileText className="h-5 w-5" />
                    </span>
                    <div className="min-w-0">
                      <h3
                        className={`text-[15px] font-bold truncate ${
                          isDark ? 'text-white' : 'text-slate-900'
                        }`}
                      >
                        {note.title}
                      </h3>
                      <p className="text-xs text-slate-400 truncate mt-0.5">
                        {note.topic || note.description || 'Download class handout'}
                      </p>
                    </div>
                  </div>
                  <ExternalLink className="h-4 w-4 shrink-0 text-slate-400" />
                </button>
              ))
            )}
          </div>
        )}

        {/* Text Note Modal */}
        {activeTextNote && (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-[2px]"
            onClick={() => setActiveTextNote(null)}
          >
            <div
              className={`w-full max-w-lg rounded-3xl border p-6 space-y-4 shadow-2xl ${surfaceCard}`}
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-start justify-between gap-3">
                <div>
                  {activeTextNote.topic && (
                    <span className="text-[11px] font-bold uppercase tracking-wider text-[#1570EF]">
                      {activeTextNote.topic}
                    </span>
                  )}
                  <h3
                    className={`font-display text-lg font-bold ${
                      isDark ? 'text-white' : 'text-slate-900'
                    }`}
                  >
                    {activeTextNote.title}
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => setActiveTextNote(null)}
                  className="rounded-full p-1.5 text-slate-400 hover:bg-slate-500/10"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>
              <div className="max-h-[60vh] overflow-y-auto text-sm text-slate-400 whitespace-pre-line leading-relaxed">
                {activeTextNote.content || activeTextNote.description}
              </div>
            </div>
          </div>
        )}
      </div>
    );
  }

  // ============================================================================
  // UNENROLLED PREMIUM COURSE OVERVIEW & ENROLLMENT GATE
  // ============================================================================
  const firstWatchable = course.chapters
    .flatMap((c) => c.lessons)
    .find((l) => l.canWatch);

  return (
    <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 py-6 pb-20 space-y-10">
      <section className="dark-hero relative overflow-hidden rounded-3xl border border-indigo-500/20 bg-[#0b1129]">
        <img
          src={resolveApiUrl(course.coverUrl || course.thumbnailUrl)}
          alt={course.title}
          className="absolute inset-0 h-full w-full object-cover opacity-35"
        />
        <div className="absolute inset-0 bg-gradient-to-r from-[#060918] via-[#060918]/90 to-[#060918]/50" />

        <div className="relative z-10 grid grid-cols-1 lg:grid-cols-3 gap-8 p-6 sm:p-10">
          <div className="lg:col-span-2 space-y-5">
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded-full bg-violet-600/25 border border-violet-400/30 px-3 py-1 text-xs font-semibold text-violet-200">
                {course.category.name}
              </span>
              {course.className && (
                <span className="rounded-full bg-indigo-500/25 border border-indigo-400/30 px-3 py-1 text-xs font-semibold text-indigo-200">
                  {course.className}
                </span>
              )}
              {course.batchName && (
                <span className="rounded-full bg-emerald-500/20 border border-emerald-400/30 px-3 py-1 text-xs font-semibold text-emerald-200">
                  {course.batchName}
                </span>
              )}
              <span className="flex items-center gap-1 text-xs font-semibold text-amber-300">
                <Star className="h-3.5 w-3.5 fill-amber-400 text-amber-400" />
                {course.ratingAvg.toFixed(1)} ({course.ratingCount} reviews)
              </span>
            </div>

            <h1 className="font-display text-3xl sm:text-4xl font-extrabold text-white leading-tight">
              {course.title}
            </h1>
            <p className="text-base text-slate-300 leading-relaxed">{course.description}</p>

            <div className="flex flex-wrap items-center gap-5 text-sm text-slate-300 pt-1">
              <span className="flex items-center gap-1.5">
                <Clock className="h-4 w-4 text-violet-400" />
                {formatDuration(course.totalDurationSec)}
              </span>
              <span className="flex items-center gap-1.5">
                <BookOpen className="h-4 w-4 text-indigo-400" />
                {course.totalLessons} HD Lessons
              </span>
              <span className="flex items-center gap-1.5">
                <ShieldCheck className="h-4 w-4 text-emerald-400" />
                HD Adaptive Streaming
              </span>
            </div>
          </div>

          <div className="rounded-2xl border border-white/15 bg-slate-950/80 backdrop-blur-md p-6 flex flex-col justify-between space-y-5">
            <div>
              <div className="flex items-baseline justify-between gap-2 flex-wrap">
                <div className="flex items-baseline gap-2 flex-wrap">
                  <span className="font-display text-3xl font-extrabold text-white">
                    {formatPrice(resolvedPaidPriceCents)}
                  </span>
                  <span className="text-sm font-semibold text-slate-400 line-through">
                    {formatPrice(resolvedOrigPriceCents)}
                  </span>
                  <span className="rounded-full bg-rose-500 px-2.5 py-0.5 text-[10.5px] font-extrabold text-white shadow">
                    {resolvedDiscountPct}% OFF
                  </span>
                </div>
                <span className="rounded-full bg-emerald-500/20 border border-emerald-400/30 px-2.5 py-0.5 text-[11px] font-bold text-emerald-300">
                  or ৳0 Free w/ Ads
                </span>
              </div>

              <p className="mt-2 text-xs text-slate-300">
                All course videos are locked until you enroll. Choose <strong className="text-white">TK Ad-Free</strong> or <strong className="text-emerald-300">Free Enrollment (With Ads)</strong>.
              </p>

              <ul className="mt-4 space-y-2">
                {course.features.map((feat, idx) => (
                  <li key={idx} className="flex items-start gap-2.5 text-xs text-slate-200">
                    <CheckCircle2 className="h-4 w-4 text-violet-400 shrink-0 mt-0.5" />
                    <span>{feat}</span>
                  </li>
                ))}
              </ul>
            </div>

            <div className="space-y-2.5">
              <button
                type="button"
                onClick={() => {
                  if (!user) {
                    navigate('/auth');
                    return;
                  }
                  navigate(`/enroll/${course.slug}?mode=paid`);
                }}
                className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#1570EF] hover:bg-[#1D4ED8] py-3.5 text-sm font-extrabold text-white shadow-md transition-colors"
              >
                <Sparkles className="h-4 w-4" />
                <span>Buy Ad-Free · {formatPrice(resolvedPaidPriceCents)}</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  if (!user) {
                    navigate('/auth');
                    return;
                  }
                  navigate(`/enroll/${course.slug}?mode=free`);
                }}
                className="flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 py-3 text-xs sm:text-sm font-extrabold text-white shadow transition-colors"
              >
                <Zap className="h-4 w-4 fill-current" />
                <span>Enroll Free (With Ads) · ৳0</span>
              </button>

              <Link
                to="/download-app"
                className="flex w-full items-center justify-center gap-1.5 rounded-xl border border-violet-400/35 bg-violet-500/15 py-2.5 px-3 text-[11.5px] font-bold text-violet-200 hover:bg-violet-500/25 transition-colors text-center"
              >
                <Smartphone className="h-3.5 w-3.5 text-violet-300 shrink-0" />
                <span>7-Day Ad-Free Trial in Android App (1x / device)</span>
              </Link>

              {firstWatchable && (
                <Link
                  to={`/watch/${firstWatchable.id}`}
                  className="flex w-full items-center justify-center gap-2 rounded-xl border border-white/20 py-2.5 text-xs font-semibold text-slate-100 hover:bg-white/10"
                >
                  <Play className="h-3.5 w-3.5" />
                  Watch Free Demo Lesson
                </Link>
              )}
            </div>
          </div>
        </div>
      </section>

      {/* Curriculum Preview */}
      <div className="space-y-4 max-w-4xl">
        <h2 className="font-display text-2xl font-bold text-white">Course Curriculum</h2>
        <div className="space-y-3">
          {course.chapters.map((chapter) => {
            const open = expandedChapters[chapter.id];
            return (
              <div key={chapter.id} className="glass-card rounded-2xl overflow-hidden">
                <button
                  type="button"
                  onClick={() =>
                    setExpandedChapters((prev) => ({ ...prev, [chapter.id]: !prev[chapter.id] }))
                  }
                  className="flex w-full items-center justify-between px-5 py-4 text-left"
                >
                  <div>
                    <h3 className="font-display text-base font-bold text-white">{chapter.title}</h3>
                    <p className="text-xs text-slate-400 mt-0.5">{chapter.lessons.length} lessons</p>
                  </div>
                  {open ? (
                    <ChevronUp className="h-5 w-5 text-slate-400" />
                  ) : (
                    <ChevronDown className="h-5 w-5 text-slate-400" />
                  )}
                </button>
                {open && (
                  <div className="divide-y divide-white/5 border-t border-white/5">
                    {chapter.lessons.map((lesson) => (
                      <div
                        key={lesson.id}
                        className="flex items-center justify-between gap-3 px-5 py-3.5"
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          {lesson.canWatch ? (
                            <Play className="h-4 w-4 text-[#1570EF] shrink-0" />
                          ) : (
                            <Lock className="h-4 w-4 text-slate-400 shrink-0" />
                          )}
                          <span className="text-sm font-medium text-white truncate">
                            {lesson.title}
                          </span>
                        </div>
                        {lesson.canWatch ? (
                          <Link
                            to={`/watch/${lesson.id}`}
                            className="rounded-lg bg-[#1570EF] px-3 py-1.5 text-xs font-semibold text-white"
                          >
                            Preview
                          </Link>
                        ) : (
                          <span className="text-xs text-slate-400">Locked</span>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};
