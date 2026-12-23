import React, { useEffect, useState } from 'react';
import { useParams, useNavigate, Link } from 'react-router-dom';
import {
  Play,
  Lock,
  CheckCircle2,
  Clock,
  BookOpen,
  Star,
  Download,
  Tag,
  ChevronDown,
  ChevronUp,
  ShieldCheck,
  Award,
  Pause,
  FileCheck2,
  FileText,
  ExternalLink,
} from 'lucide-react';
import { apiFetch, formatDuration, formatPrice, resolveApiUrl } from '../lib/api';
import { isNativeMobile } from '../lib/nativeSecurity';
import { useAuth } from '../context/AuthContext';
import {
  downloadEncryptedLesson,
  pauseDownload,
  resumeDownload,
  DownloadProgressState,
} from '../lib/offlineVault';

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
  originalCents: number | null;
  isPremium: boolean;
  totalDurationSec: number;
  totalLessons: number;
  ratingAvg: number;
  ratingCount: number;
  features: string[];
  tags: string[];
  isEnrolled: boolean;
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

export const CourseDetailsPage: React.FC = () => {
  const { slug } = useParams<{ slug: string }>();
  const navigate = useNavigate();
  const { user } = useAuth();
  const nativeApp = isNativeMobile();

  const [course, setCourse] = useState<CourseDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [expandedChapters, setExpandedChapters] = useState<Record<string, boolean>>({});
  const [activeSubjectId, setActiveSubjectId] = useState<string>('');
  const [activeSubjectTab, setActiveSubjectTab] = useState<'class' | 'note' | 'exam'>('class');
  const [couponInput, setCouponInput] = useState('');
  const [couponResult, setCouponResult] = useState<{
    code: string;
    discountCents: number;
    finalCents: number;
    description?: string;
  } | null>(null);
  const [couponError, setCouponError] = useState('');
  const [checkoutLoading, setCheckoutLoading] = useState(false);
  const [showCheckoutModal, setShowCheckoutModal] = useState(false);
  const [statusMessage, setStatusMessage] = useState('');

  // Review state
  const [reviewRating, setReviewRating] = useState(5);
  const [reviewComment, setReviewComment] = useState('');
  const [reviewSubmitting, setReviewSubmitting] = useState(false);

  // Offline download progress per lesson
  const [dlState, setDlState] = useState<Record<string, DownloadProgressState>>({});

  const loadCourse = async () => {
    if (!slug) return;
    setLoading(true);
    try {
      const data = await apiFetch<{ course: CourseDetail }>(`/courses/${slug}`);
      setCourse(data.course);
      const initialExpand: Record<string, boolean> = {};
      data.course.chapters.forEach((ch, idx) => {
        initialExpand[ch.id] = idx === 0;
      });
      if (data.course.subjects && data.course.subjects.length > 0) {
        setActiveSubjectId(data.course.subjects[0].id);
        data.course.subjects[0].chapters.forEach((ch, idx) => {
          initialExpand[ch.id] = idx === 0;
        });
      }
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

  const applyCoupon = async () => {
    if (!course || !couponInput.trim()) return;
    if (!user) {
      navigate('/auth');
      return;
    }
    setCouponError('');
    try {
      const res = await apiFetch<{
        code: string;
        discountCents: number;
        finalCents: number;
        description?: string;
      }>('/coupons/validate', {
        method: 'POST',
        body: JSON.stringify({ courseId: course.id, code: couponInput.trim() }),
      });
      setCouponResult(res);
    } catch (err) {
      setCouponResult(null);
      setCouponError(err instanceof Error ? err.message : 'Invalid coupon');
    }
  };

  const handleEnroll = async () => {
    if (!course) return;
    if (!user) {
      navigate('/auth');
      return;
    }
    setCheckoutLoading(true);
    setStatusMessage('');
    try {
      await apiFetch('/coupons/checkout', {
        method: 'POST',
        body: JSON.stringify({
          courseId: course.id,
          couponCode: couponResult?.code || undefined,
        }),
      });
      setShowCheckoutModal(false);
      setStatusMessage('Purchase complete! All HD lessons, notes & exams are now unlocked.');
      await loadCourse();
    } catch (err) {
      setStatusMessage(err instanceof Error ? err.message : 'Enrollment failed');
    } finally {
      setCheckoutLoading(false);
    }
  };

  const handleReviewSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!course || !user) return;
    setReviewSubmitting(true);
    try {
      await apiFetch(`/courses/${course.id}/reviews`, {
        method: 'POST',
        body: JSON.stringify({ rating: reviewRating, comment: reviewComment }),
      });
      setReviewComment('');
      await loadCourse();
    } catch (err) {
      alert(err instanceof Error ? err.message : 'Could not post review');
    } finally {
      setReviewSubmitting(false);
    }
  };

  const handleDownloadLesson = async (lessonId: string) => {
    if (!course || !user) {
      navigate('/auth');
      return;
    }
    const existing = dlState[lessonId];
    if (existing?.status === 'downloading') {
      pauseDownload(lessonId);
      return;
    }
    if (existing?.status === 'paused') {
      resumeDownload(lessonId);
      return;
    }
    try {
      await downloadEncryptedLesson(lessonId, course.slug, (state) => {
        setDlState((prev) => ({ ...prev, [lessonId]: state }));
      });
    } catch {
      // Handled inside dlState
    }
  };

  if (loading || !course) {
    return (
      <div className="mx-auto max-w-7xl px-4 py-10 space-y-6">
        <div className="h-80 rounded-3xl skeleton-shimmer" />
        <div className="h-96 rounded-3xl skeleton-shimmer" />
      </div>
    );
  }

  const firstWatchable = course.chapters
    .flatMap((c) => c.lessons)
    .find((l) => l.canWatch);

  const effectivePrice = couponResult ? couponResult.finalCents : course.priceCents;

  return (
    <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 py-6 pb-20 space-y-10">
      {/* Hero Banner */}
      <section className="relative overflow-hidden rounded-3xl border border-indigo-500/20 bg-[#0b1129]">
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
              <span className="rounded-full bg-white/10 px-3 py-1 text-xs text-slate-200">
                {course.level}
              </span>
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

            <div className="glass-panel inline-flex items-center gap-3.5 rounded-2xl px-4 py-3">
              <div className="flex h-11 w-11 items-center justify-center rounded-full bg-gradient-to-br from-indigo-500 to-violet-600 font-display font-bold text-white">
                {course.instructorName.charAt(0)}
              </div>
              <div>
                <div className="text-sm font-bold text-white">{course.instructorName}</div>
                <div className="text-xs text-violet-300">{course.instructorTitle}</div>
              </div>
            </div>
          </div>

          {/* Purchase / Enrollment Card */}
          <div className="glass-card rounded-2xl p-6 flex flex-col justify-between space-y-5">
            <div>
              <div className="flex items-baseline gap-3">
                <span className="font-display text-3xl font-extrabold text-white">
                  {course.isEnrolled ? 'Enrolled' : formatPrice(effectivePrice)}
                </span>
                {!course.isEnrolled && course.originalCents && course.originalCents > effectivePrice && (
                  <span className="text-sm text-slate-400 line-through">
                    {formatPrice(course.originalCents)}
                  </span>
                )}
              </div>
              {couponResult && (
                <p className="mt-1 text-xs font-medium text-emerald-400">
                  Coupon {couponResult.code} applied (−{formatPrice(couponResult.discountCents)})
                </p>
              )}

              <ul className="mt-5 space-y-2.5">
                {course.features.map((feat, idx) => (
                  <li key={idx} className="flex items-start gap-2.5 text-xs text-slate-300">
                    <CheckCircle2 className="h-4 w-4 text-violet-400 shrink-0 mt-0.5" />
                    <span>{feat}</span>
                  </li>
                ))}
              </ul>
            </div>

            <div className="space-y-3">
              {!course.isEnrolled && (
                <div className="space-y-1.5">
                  <div className="flex gap-2">
                    <div className="relative flex-1">
                      <Tag className="absolute left-3 top-2.5 h-3.5 w-3.5 text-slate-400" />
                      <input
                        value={couponInput}
                        onChange={(e) => setCouponInput(e.target.value.toUpperCase())}
                        placeholder="Have a coupon code?"
                        className="w-full rounded-xl border border-indigo-500/25 bg-[#080d22] py-2 pl-8 pr-3 text-xs text-white placeholder-slate-500 outline-none focus:border-violet-400"
                      />
                    </div>
                    <button
                      type="button"
                      onClick={applyCoupon}
                      className="rounded-xl border border-violet-500/40 bg-violet-500/15 px-3.5 py-2 text-xs font-semibold text-violet-200 hover:bg-violet-500/25"
                    >
                      Apply
                    </button>
                  </div>
                  {couponError && <p className="text-xs text-rose-400">{couponError}</p>}
                </div>
              )}

              {course.isEnrolled ? (
                firstWatchable && (
                  <Link
                    to={`/watch/${firstWatchable.id}`}
                    className="learnix-gradient-btn flex w-full items-center justify-center gap-2 rounded-xl py-3 text-sm font-semibold text-white"
                  >
                    <Play className="h-4 w-4 fill-current" />
                    Continue Watching ({Math.round(course.progressPercent)}%)
                  </Link>
                )
              ) : (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      if (!user) {
                        navigate('/auth');
                        return;
                      }
                      setShowCheckoutModal(true);
                    }}
                    disabled={checkoutLoading}
                    className="learnix-gradient-btn w-full rounded-xl py-3 text-sm font-semibold text-white disabled:opacity-60"
                  >
                    {checkoutLoading
                      ? 'Processing...'
                      : `Buy Now · ${effectivePrice === 0 ? '৳0' : formatPrice(effectivePrice)}`}
                  </button>
                  {firstWatchable && (
                    <Link
                      to={`/watch/${firstWatchable.id}`}
                      className="flex w-full items-center justify-center gap-2 rounded-xl border border-white/15 py-2.5 text-xs font-semibold text-slate-200 hover:bg-white/5"
                    >
                      <Play className="h-3.5 w-3.5" />
                      Watch Free Demo Lesson
                    </Link>
                  )}
                </>
              )}

              {statusMessage && (
                <p className="text-center text-xs font-medium text-emerald-400">{statusMessage}</p>
              )}
            </div>
          </div>
        </div>
      </section>

      {/* Curriculum & Associated Exams */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
        <div className="lg:col-span-2 space-y-5">
          <h2 className="font-display text-2xl font-bold text-white">Course Curriculum</h2>

          {/* Subject Tabs (Class / Note / Exam inside each Subject) */}
          {course.subjects && course.subjects.length > 0 && (() => {
            const activeSubject =
              course.subjects.find((s) => s.id === activeSubjectId) || course.subjects[0];
            return (
              <div className="space-y-4">
                <div className="no-scrollbar flex items-center gap-2 overflow-x-auto pb-1">
                  {course.subjects.map((sub) => (
                    <button
                      key={sub.id}
                      onClick={() => {
                        setActiveSubjectId(sub.id);
                        setActiveSubjectTab('class');
                        if (sub.chapters[0]) {
                          setExpandedChapters((prev) => ({ ...prev, [sub.chapters[0].id]: true }));
                        }
                      }}
                      className={`shrink-0 rounded-xl px-4 py-2 text-xs font-bold transition-colors ${
                        activeSubject.id === sub.id
                          ? 'bg-violet-600 text-white shadow-lg shadow-violet-600/25'
                          : 'bg-[#0d1430] text-slate-300 border border-indigo-500/20 hover:text-white'
                      }`}
                    >
                      {sub.name}
                    </button>
                  ))}
                </div>

                {/* Sub-tabs: Class | Note | Exam */}
                <div className="inline-flex items-center gap-1 rounded-2xl border border-indigo-500/20 bg-[#0d1430] p-1">
                  {[
                    { id: 'class', label: `Class (${activeSubject.chapters.length})` },
                    { id: 'note', label: `Note (${activeSubject.notes.length})` },
                    { id: 'exam', label: `Exam (${activeSubject.exams.length})` },
                  ].map((st) => (
                    <button
                      key={st.id}
                      onClick={() => setActiveSubjectTab(st.id as 'class' | 'note' | 'exam')}
                      className={`rounded-xl px-4 py-2 text-xs font-semibold transition-colors ${
                        activeSubjectTab === st.id
                          ? 'bg-indigo-600 text-white'
                          : 'text-slate-300 hover:text-white'
                      }`}
                    >
                      {st.label}
                    </button>
                  ))}
                </div>

                {/* CLASS TAB */}
                {activeSubjectTab === 'class' && (
                  <div className="space-y-3">
                    {activeSubject.chapters.length === 0 ? (
                      <div className="glass-card rounded-2xl p-6 text-center text-xs text-slate-400">
                        No classes uploaded in {activeSubject.name} yet.
                      </div>
                    ) : (
                      activeSubject.chapters.map((chapter) => {
                        const open = expandedChapters[chapter.id];
                        return (
                          <div key={chapter.id} className="glass-card rounded-2xl overflow-hidden">
                            <button
                              onClick={() =>
                                setExpandedChapters((prev) => ({ ...prev, [chapter.id]: !prev[chapter.id] }))
                              }
                              className="flex w-full items-center justify-between px-5 py-4 text-left hover:bg-white/[0.02]"
                            >
                              <div>
                                <h3 className="font-display text-base font-bold text-white">{chapter.title}</h3>
                                <p className="text-xs text-slate-400 mt-0.5">
                                  {chapter.lessons.length} lectures
                                </p>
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
                                    className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 hover:bg-indigo-500/5 transition-colors"
                                  >
                                    <div className="flex items-center gap-3 min-w-0 flex-1">
                                      {lesson.thumbnailUrl ? (
                                        <img
                                          src={resolveApiUrl(lesson.thumbnailUrl)}
                                          alt={lesson.title}
                                          className="h-12 w-20 rounded-lg object-cover border border-white/10 shrink-0"
                                        />
                                      ) : lesson.completed ? (
                                        <CheckCircle2 className="h-5 w-5 text-emerald-400 shrink-0" />
                                      ) : lesson.canWatch ? (
                                        <Play className="h-4 w-4 text-violet-400 shrink-0" />
                                      ) : (
                                        <Lock className="h-4 w-4 text-slate-500 shrink-0" />
                                      )}
                                      <div className="min-w-0">
                                        <div className="flex flex-wrap items-center gap-1.5">
                                          <span className="rounded-md bg-violet-500/20 px-1.5 py-0.5 text-[10px] font-bold text-violet-200">
                                            Lecture {lesson.lectureNumber || 1}
                                          </span>
                                          {lesson.topic && (
                                            <span className="rounded-md bg-indigo-500/20 px-1.5 py-0.5 text-[10px] font-medium text-indigo-200">
                                              {lesson.topic}
                                            </span>
                                          )}
                                          {lesson.isDemo && (
                                            <span className="rounded-full bg-emerald-500/20 px-2 py-0.5 text-[10px] font-semibold text-emerald-300">
                                              FREE DEMO
                                            </span>
                                          )}
                                        </div>
                                        <div className="text-sm font-medium text-white truncate mt-1">
                                          {lesson.title}
                                        </div>
                                        {lesson.description && (
                                          <p className="text-xs text-slate-400 truncate mt-0.5">
                                            {lesson.description}
                                          </p>
                                        )}
                                      </div>
                                    </div>

                                    <div className="flex items-center gap-2.5 shrink-0">
                                      <span className="text-xs text-slate-400">
                                        {formatDuration(lesson.durationSec)}
                                      </span>
                                      {lesson.canWatch ? (
                                        <Link
                                          to={`/watch/${lesson.id}`}
                                          className="rounded-lg bg-violet-600/90 hover:bg-violet-500 px-3 py-1.5 text-xs font-semibold text-white"
                                        >
                                          Watch
                                        </Link>
                                      ) : (
                                        <span className="text-xs text-slate-500">Locked</span>
                                      )}
                                    </div>
                                  </div>
                                ))}
                              </div>
                            )}
                          </div>
                        );
                      })
                    )}
                  </div>
                )}

                {/* NOTE TAB */}
                {activeSubjectTab === 'note' && (
                  <div className="space-y-3">
                    {activeSubject.notes.length === 0 ? (
                      <div className="glass-card rounded-2xl p-6 text-center text-xs text-slate-400">
                        No notes uploaded in {activeSubject.name} yet.
                      </div>
                    ) : (
                      activeSubject.notes.map((n) => (
                        <div
                          key={n.id}
                          className="glass-card rounded-2xl p-4 flex items-center justify-between gap-3"
                        >
                          <div className="flex items-center gap-3 min-w-0">
                            <FileText className="h-5 w-5 text-emerald-400 shrink-0" />
                            <div className="min-w-0">
                              <div className="text-sm font-semibold text-white truncate">{n.title}</div>
                              {n.topic && <div className="text-xs text-indigo-300 mt-0.5">{n.topic}</div>}
                              {n.description && (
                                <p className="text-xs text-slate-400 mt-0.5 truncate">{n.description}</p>
                              )}
                            </div>
                          </div>
                          {n.locked ? (
                            <span className="inline-flex items-center gap-1 text-xs text-slate-500 shrink-0">
                              <Lock className="h-3.5 w-3.5" /> Locked
                            </span>
                          ) : n.fileUrl ? (
                            <a
                              href={resolveApiUrl(n.fileUrl)}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex items-center gap-1 rounded-lg bg-emerald-600/90 hover:bg-emerald-500 px-3 py-1.5 text-xs font-semibold text-white shrink-0"
                            >
                              Open Note <ExternalLink className="h-3 w-3" />
                            </a>
                          ) : (
                            <span className="text-xs text-slate-400">Available</span>
                          )}
                        </div>
                      ))
                    )}
                  </div>
                )}

                {/* EXAM TAB */}
                {activeSubjectTab === 'exam' && (
                  <div className="space-y-3">
                    {activeSubject.exams.length === 0 ? (
                      <div className="glass-card rounded-2xl p-6 text-center text-xs text-slate-400">
                        No exams added in {activeSubject.name} yet.
                      </div>
                    ) : (
                      activeSubject.exams.map((ex) => (
                        <div
                          key={ex.id}
                          className="glass-card rounded-2xl p-4 flex items-center justify-between gap-3"
                        >
                          <div>
                            <div className="text-sm font-semibold text-white">{ex.title}</div>
                            <div className="text-xs text-slate-400 mt-1">
                              {ex.questionCount} Qs · {ex.durationMinutes} min · {ex.totalMarks} marks
                            </div>
                          </div>
                          <Link
                            to={`/exams/${ex.id}/take`}
                            className="rounded-lg bg-indigo-600 hover:bg-indigo-500 px-3.5 py-2 text-xs font-semibold text-white shrink-0"
                          >
                            Start Exam →
                          </Link>
                        </div>
                      ))
                    )}
                  </div>
                )}
              </div>
            );
          })()}

          {/* Fallback flat chapters if course has no subjects */}
          {(!course.subjects || course.subjects.length === 0) && (
          <div className="space-y-3">
            {course.chapters.map((chapter) => {
              const open = expandedChapters[chapter.id];
              return (
                <div key={chapter.id} className="glass-card rounded-2xl overflow-hidden">
                  <button
                    onClick={() =>
                      setExpandedChapters((prev) => ({ ...prev, [chapter.id]: !prev[chapter.id] }))
                    }
                    className="flex w-full items-center justify-between px-5 py-4 text-left hover:bg-white/[0.02]"
                  >
                    <div>
                      <h3 className="font-display text-base font-bold text-white">{chapter.title}</h3>
                      <p className="text-xs text-slate-400 mt-0.5">
                        {chapter.lessons.length} lessons
                      </p>
                    </div>
                    {open ? (
                      <ChevronUp className="h-5 w-5 text-slate-400" />
                    ) : (
                      <ChevronDown className="h-5 w-5 text-slate-400" />
                    )}
                  </button>

                  {open && (
                    <div className="divide-y divide-white/5 border-t border-white/5">
                      {chapter.lessons.map((lesson) => {
                        return (
                          <div
                            key={lesson.id}
                            className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 hover:bg-indigo-500/5 transition-colors"
                          >
                            <div className="flex items-center gap-3 min-w-0 flex-1">
                              {lesson.completed ? (
                                <CheckCircle2 className="h-5 w-5 text-emerald-400 shrink-0" />
                              ) : lesson.canWatch ? (
                                <Play className="h-4 w-4 text-violet-400 shrink-0" />
                              ) : (
                                <Lock className="h-4 w-4 text-slate-500 shrink-0" />
                              )}
                              <div className="min-w-0">
                                <div className="flex items-center gap-2">
                                  <span className="text-sm font-medium text-white truncate">
                                    {lesson.title}
                                  </span>
                                  {lesson.isDemo && (
                                    <span className="rounded-full bg-emerald-500/20 px-2 py-0.5 text-[10px] font-semibold text-emerald-300">
                                      FREE DEMO
                                    </span>
                                  )}
                                </div>
                                {lesson.description && (
                                  <p className="text-xs text-slate-400 truncate mt-0.5">
                                    {lesson.description}
                                  </p>
                                )}
                              </div>
                            </div>

                            <div className="flex items-center gap-2.5 shrink-0">
                              <span className="text-xs text-slate-400">
                                {formatDuration(lesson.durationSec)}
                              </span>

                              {lesson.canWatch ? (
                                <Link
                                  to={`/watch/${lesson.id}`}
                                  className="rounded-lg bg-violet-600/90 hover:bg-violet-500 px-3 py-1.5 text-xs font-semibold text-white"
                                >
                                  Watch
                                </Link>
                              ) : (
                                <span className="text-xs text-slate-500">Locked</span>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
          )}
        </div>

        {/* Right Sidebar: Exams + Student Reviews */}
        <div className="space-y-6">
          {course.exams.length > 0 && (
            <div className="glass-card rounded-2xl p-5 space-y-4">
              <div className="flex items-center gap-2">
                <Award className="h-5 w-5 text-violet-400" />
                <h3 className="font-display text-lg font-bold text-white">Certification Exams</h3>
              </div>
              {course.exams.map((ex) => (
                <div
                  key={ex.id}
                  className="rounded-xl border border-indigo-500/20 bg-[#080d22] p-4 space-y-2"
                >
                  <div className="text-sm font-semibold text-white">{ex.title}</div>
                  <div className="flex items-center gap-3 text-xs text-slate-400">
                    <span className="flex items-center gap-1">
                      <FileCheck2 className="h-3.5 w-3.5 text-violet-400" />
                      {ex.questionCount} Qs
                    </span>
                    <span>{ex.durationMinutes} min</span>
                    <span>{ex.totalMarks} marks</span>
                  </div>
                  <Link
                    to={`/exams/${ex.id}/take`}
                    className="mt-2 inline-block rounded-lg bg-indigo-600 hover:bg-indigo-500 px-3 py-1.5 text-xs font-semibold text-white"
                  >
                    Launch Exam →
                  </Link>
                </div>
              ))}
            </div>
          )}

          {/* Student Reviews */}
          <div className="glass-card rounded-2xl p-5 space-y-4">
            <h3 className="font-display text-lg font-bold text-white">Student Reviews</h3>

            {user && (
              <form onSubmit={handleReviewSubmit} className="space-y-2.5 pb-3 border-b border-white/10">
                <div className="flex items-center gap-1">
                  {[1, 2, 3, 4, 5].map((star) => (
                    <button
                      type="button"
                      key={star}
                      onClick={() => setReviewRating(star)}
                      className="p-0.5"
                    >
                      <Star
                        className={`h-4 w-4 ${
                          star <= reviewRating ? 'fill-amber-400 text-amber-400' : 'text-slate-600'
                        }`}
                      />
                    </button>
                  ))}
                </div>
                <textarea
                  value={reviewComment}
                  onChange={(e) => setReviewComment(e.target.value)}
                  required
                  minLength={5}
                  rows={2}
                  placeholder="Share your learning experience..."
                  className="w-full rounded-xl border border-indigo-500/20 bg-[#080d22] p-2.5 text-xs text-white placeholder-slate-500 outline-none focus:border-violet-400"
                />
                <button
                  type="submit"
                  disabled={reviewSubmitting}
                  className="rounded-lg bg-violet-600 hover:bg-violet-500 px-3.5 py-1.5 text-xs font-semibold text-white"
                >
                  {reviewSubmitting ? 'Posting...' : 'Submit Review'}
                </button>
              </form>
            )}

            <div className="space-y-3 max-h-80 overflow-y-auto pr-1">
              {course.reviews.map((rev) => (
                <div key={rev.id} className="rounded-xl bg-white/[0.03] p-3.5 space-y-1.5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-white">{rev.user.fullName}</span>
                    <span className="flex items-center gap-0.5 text-xs text-amber-400">
                      <Star className="h-3 w-3 fill-amber-400" /> {rev.rating}
                    </span>
                  </div>
                  <p className="text-xs text-slate-300 leading-relaxed">{rev.comment}</p>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
      {/* Checkout & Payment Modal with Coupon & ৳0 Auto-Purchase */}
      {showCheckoutModal && !course.isEnrolled && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4">
          <div className="w-full max-w-md rounded-3xl border border-indigo-500/30 bg-[#0b1129] p-6 shadow-2xl space-y-5">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-xs font-bold uppercase tracking-wider text-violet-400">
                  Learnix Checkout
                </p>
                <h3 className="font-display text-xl font-extrabold text-white mt-0.5">
                  Complete Your Purchase
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setShowCheckoutModal(false)}
                className="rounded-lg border border-white/10 px-2.5 py-1 text-xs font-semibold text-slate-400 hover:text-white"
              >
                Close
              </button>
            </div>

            <div className="flex items-center gap-3 rounded-2xl border border-white/10 bg-[#080d22] p-3">
              <img
                src={resolveApiUrl(course.thumbnailUrl || course.coverUrl)}
                alt={course.title}
                className="h-14 w-20 rounded-xl object-cover shrink-0"
              />
              <div className="min-w-0">
                <div className="text-sm font-bold text-white line-clamp-2">{course.title}</div>
                <div className="text-xs text-slate-400 mt-0.5">
                  {course.category.name}
                  {course.batchName ? ` · ${course.batchName}` : ''}
                </div>
              </div>
            </div>

            {/* Coupon Input */}
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-slate-300">Apply Coupon Code</label>
              <div className="flex gap-2">
                <div className="relative flex-1">
                  <Tag className="absolute left-3 top-2.5 h-3.5 w-3.5 text-slate-400" />
                  <input
                    value={couponInput}
                    onChange={(e) => setCouponInput(e.target.value.toUpperCase())}
                    placeholder="Enter coupon code"
                    className="w-full rounded-xl border border-indigo-500/30 bg-[#080d22] py-2 pl-8 pr-3 text-xs text-white placeholder-slate-500 outline-none focus:border-violet-400"
                  />
                </div>
                <button
                  type="button"
                  onClick={applyCoupon}
                  className="rounded-xl border border-violet-500/40 bg-violet-500/20 px-4 py-2 text-xs font-semibold text-violet-200 hover:bg-violet-500/30"
                >
                  Apply
                </button>
              </div>
              {couponError && <p className="text-xs text-rose-400">{couponError}</p>}
              {couponResult && (
                <p className="text-xs text-emerald-400">
                  Coupon {couponResult.code} applied (−{formatPrice(couponResult.discountCents)})
                </p>
              )}
            </div>

            {/* Price Breakdown */}
            <div className="rounded-2xl border border-white/10 bg-[#080d22] p-4 space-y-2 text-xs">
              <div className="flex items-center justify-between text-slate-300">
                <span>Course Price</span>
                <span>{course.priceCents === 0 ? '৳0' : formatPrice(course.priceCents)}</span>
              </div>
              {couponResult && couponResult.discountCents > 0 && (
                <div className="flex items-center justify-between text-emerald-400">
                  <span>Coupon Discount ({couponResult.code})</span>
                  <span>−{formatPrice(couponResult.discountCents)}</span>
                </div>
              )}
              <div className="border-t border-white/10 pt-2 flex items-center justify-between text-sm font-extrabold text-white">
                <span>Total Payable</span>
                <span className="text-emerald-400">
                  {effectivePrice === 0 ? '৳0' : formatPrice(effectivePrice)}
                </span>
              </div>
            </div>

            {effectivePrice === 0 && (
              <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3.5 py-2.5 text-xs text-emerald-200">
                Special ৳0 price active — clicking Confirm Purchase unlocks all classes, notes & exams immediately.
              </div>
            )}

            <button
              type="button"
              onClick={handleEnroll}
              disabled={checkoutLoading}
              className="learnix-gradient-btn w-full rounded-xl py-3.5 text-sm font-bold text-white disabled:opacity-60"
            >
              {checkoutLoading
                ? 'Completing Purchase...'
                : `Confirm Purchase · ${effectivePrice === 0 ? '৳0' : formatPrice(effectivePrice)}`}
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
