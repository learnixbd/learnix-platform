import React, { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Sparkles,
  ChevronRight,
  SlidersHorizontal,
} from 'lucide-react';
import { apiFetch, formatDuration, resolveApiUrl } from '../lib/api';
import {
  fetchWithClientEdgeCache,
  peekClientEdgeCache,
  prefetchClientEdgeCache,
} from '../lib/edgeCache';
import { CourseCard, CourseCardData } from '../components/CourseCard';
import { captureCourseMorphOrigin } from '../lib/courseGateTransition';
import { CreatorsSection } from '../components/CreatorsSection';
import { HoverScrollRow } from '../components/HoverScrollRow';
import { COURSE_BATCH_PILLS } from './CoursesPage';
import { useAuth } from '../context/AuthContext';
import { useLearnixTheme } from '../lib/theme';

interface PlatformSection {
  slug: string;
  title: string;
  subtitle?: string;
  courses: CourseCardData[];
}

interface HomePayload {
  categories: Array<{ id: string; name: string; slug: string; description: string | null }>;
  featured: CourseCardData[];
  continueLearning: CourseCardData[];
  popular: CourseCardData[];
  recentlyAdded: CourseCardData[];
  recommended: CourseCardData[];
  freeDemo: CourseCardData[];
  premium: CourseCardData[];
  platformSections?: PlatformSection[];
  upcomingExams: Array<{
    id: string;
    title: string;
    description: string;
    examType: string;
    subject: string;
    durationMinutes: number;
    totalMarks: number;
    negativeMarking: number;
    questionCount: number;
    scheduledStartAt: string | null;
  }>;
}

const CourseRow: React.FC<{
  title: string;
  subtitle?: string;
  courses: CourseCardData[];
  showWhenEmpty?: boolean;
  smallTitle?: boolean;
}> = ({ title, subtitle, courses, showWhenEmpty = false, smallTitle = false }) => {
  if ((!courses || courses.length === 0) && !showWhenEmpty) return null;

  return (
    <section className="space-y-4">
      <div className="flex items-end justify-between">
        <div>
          <h2 className="font-display text-xl sm:text-2xl font-bold text-white">{title}</h2>
          {subtitle && <p className="text-sm text-slate-400 mt-0.5">{subtitle}</p>}
        </div>
      </div>

      {courses && courses.length > 0 ? (
        <HoverScrollRow
          className="no-scrollbar flex gap-5 overflow-x-auto pb-2 snap-x"
          scrollStep={470}
          arrowTopClass="top-[38%]"
        >
          {courses.map((course) => (
            <div key={course.id} className="snap-start">
              <CourseCard course={course} compact smallTitle={smallTitle} />
            </div>
          ))}
        </HoverScrollRow>
      ) : (
        <div className="glass-panel rounded-2xl border border-indigo-500/15 px-5 py-6 text-sm text-slate-400">
          Courses for <span className="font-semibold text-slate-200">{title}</span> will appear here as soon as they are published.
        </div>
      )}
    </section>
  );
};

function resolveHeroBatchLabel(course: CourseCardData): string {
  const raw = (course.batchName || course.className || '').trim();
  const normalize = (s: string) =>
    s
      .replace(/\b(SSC|HSC)[\s'-]*20(\d{2})\b/i, (_, p1, p2) => `${p1.toUpperCase()} ${p2}`)
      .replace(/\b(SSC|HSC)[\s'-]*(\d{2})\b/i, (_, p1, p2) => `${p1.toUpperCase()} ${p2}`)
      .toUpperCase();

  if (raw) return normalize(raw);
  const titleMatch = course.title.match(/\b(HSC|SSC)[\s'-]*(?:20)?(\d{2})\b/i);
  if (titleMatch) return `${titleMatch[1].toUpperCase()} ${titleMatch[2]}`;
  const classMatch = course.title.match(/\bClass[\s-]*(\d{1,2})\b/i);
  if (classMatch) return `CLASS ${classMatch[1]}`;
  if (/admission/i.test(course.title)) return 'ADMISSION';
  return (course.level || 'ACADEMIC').toUpperCase();
}

function getColorfulBatchStyle(batchLabel: string): { bg: string; text: string } {
  const key = batchLabel.toUpperCase();
  if (key.includes('HSC 28')) return { bg: '#2DD4BF', text: '#042F2E' };
  if (key.includes('HSC 27')) return { bg: '#38BDF8', text: '#082F49' };
  if (key.includes('HSC 26')) return { bg: '#818CF8', text: '#1E1B4B' };
  if (key.includes('SSC 27')) return { bg: '#34D399', text: '#022C22' };
  if (key.includes('SSC 26')) return { bg: '#FBBF24', text: '#3B1500' };
  if (key.includes('SSC 28')) return { bg: '#FB923C', text: '#431407' };
  if (key.includes('ADMISSION')) return { bg: '#F472B6', text: '#4A0424' };
  if (key.includes('CLASS 9') || key.includes('CLASS 10')) return { bg: '#A78BFA', text: '#1E1B4B' };
  if (key.includes('CLASS 8')) return { bg: '#22D3EE', text: '#083344' };
  if (key.includes('CLASS 7')) return { bg: '#4ADE80', text: '#052E16' };
  if (key.includes('CLASS 6')) return { bg: '#FACC15', text: '#3F2B00' };
  return { bg: '#2DD4BF', text: '#042F2E' };
}

export const HomePage: React.FC = () => {
  const { user } = useAuth();
  const [theme] = useLearnixTheme();
  const isDark = theme === 'dark';
  const userScope = user?.id || 'guest';
  const [searchParams, setSearchParams] = useSearchParams();
  const [home, setHome] = useState<HomePayload | null>(() =>
    peekClientEdgeCache<HomePayload>('/courses/home', userScope)
  );
  const [batchHome, setBatchHome] = useState<HomePayload | null>(null);
  const [batchLoading, setBatchLoading] = useState(false);
  const [filteredCourses, setFilteredCourses] = useState<CourseCardData[] | null>(null);
  const [loading, setLoading] = useState<boolean>(() => !home);
  const [heroIndex, setHeroIndex] = useState(0);

  const activeBatch = searchParams.get('batch') || '';
  const activeCategory = searchParams.get('category') || '';
  const activeTier = searchParams.get('tier') || '';
  const activeQuery = searchParams.get('q') || '';

  useEffect(() => {
    let active = true;
    const cached = peekClientEdgeCache<HomePayload>('/courses/home', userScope);
    if (cached) {
      setHome(cached);
      setLoading(false);
    } else {
      setLoading(true);
    }

    fetchWithClientEdgeCache<HomePayload>('/courses/home', {
      scope: userScope,
      ttlMs: 35_000,
      onRevalidated: (fresh) => {
        if (active) setHome(fresh);
      },
    })
      .then((data) => {
        if (active) setHome(data);
      })
      .catch(console.error)
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [userScope]);

  useEffect(() => {
    if (!activeBatch) {
      setBatchHome(null);
      setBatchLoading(false);
      return;
    }
    let cancelled = false;
    const batchEndpoint = `/courses/home?batch=${encodeURIComponent(activeBatch)}`;
    const cachedBatch = peekClientEdgeCache<HomePayload>(batchEndpoint, userScope);
    if (cachedBatch) {
      setBatchHome(cachedBatch);
      setBatchLoading(false);
    } else {
      setBatchLoading(true);
    }

    fetchWithClientEdgeCache<HomePayload>(batchEndpoint, {
      scope: userScope,
      ttlMs: 35_000,
      onRevalidated: (fresh) => {
        if (!cancelled) setBatchHome(fresh);
      },
    })
      .then((data) => {
        if (!cancelled) setBatchHome(data);
      })
      .catch(console.error)
      .finally(() => {
        if (!cancelled) setBatchLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [activeBatch, userScope]);

  // Combine Featured + Recently Added + Most Popular courses (deduplicated) for hero auto-rotation
  const heroCourses: Array<{ course: CourseCardData; badge: string }> = [];
  const seenHeroIds = new Set<string>();
  const pushHeroGroup = (list: CourseCardData[] | undefined, badge: string) => {
    if (!list) return;
    for (const c of list) {
      if (!c?.id || seenHeroIds.has(c.id)) continue;
      seenHeroIds.add(c.id);
      heroCourses.push({ course: c, badge });
      if (heroCourses.length >= 8) break;
    }
  };
  pushHeroGroup(home?.popular, 'Most Purchased');
  pushHeroGroup(home?.recentlyAdded, 'Recently Added');
  pushHeroGroup(home?.featured, 'Featured Original');

  // Auto-rotate hero carousel across recent & popular courses
  useEffect(() => {
    if (heroCourses.length <= 1) return;
    const timer = setInterval(() => {
      setHeroIndex((i) => (i + 1) % heroCourses.length);
    }, 5500);
    return () => clearInterval(timer);
  }, [heroCourses.length]);

  // Fetch flat search grid only when search/category/tier filter is active (batch filters the serial platform rows directly!)
  const isFiltering = Boolean(activeCategory || activeTier || activeQuery);
  useEffect(() => {
    if (!isFiltering) {
      setFilteredCourses(null);
      return;
    }
    const params = new URLSearchParams();
    if (activeQuery) params.set('q', activeQuery);
    if (activeBatch) params.set('batch', activeBatch);
    if (activeCategory) params.set('category', activeCategory);
    if (activeTier) params.set('tier', activeTier);
    apiFetch<{ courses: CourseCardData[] }>(`/courses?${params.toString()}`)
      .then((res) => setFilteredCourses(res.courses))
      .catch(console.error);
  }, [activeBatch, activeCategory, activeTier, activeQuery, isFiltering]);

  const updateFilter = (key: string, value: string) => {
    const next = new URLSearchParams(searchParams);
    if (value) next.set(key, value);
    else next.delete(key);
    setSearchParams(next);
  };

  if (loading || !home) {
    return (
      <div className="pb-16">
        <div
          id="learnix-home-hero"
          className="-mt-14 md:-mt-16 h-[340px] md:h-[365px] lg:h-[395px] w-full bg-[#090d1e]"
        >
          <div id="learnix-hero-mobile-img" className="w-full aspect-video md:hidden" />
        </div>
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 py-8 space-y-10">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
            {[1, 2, 3, 4].map((n) => (
              <div key={n} className="h-72 rounded-2xl skeleton-shimmer" />
            ))}
          </div>
        </div>
      </div>
    );
  }

  const safeHeroIndex = heroCourses.length > 0 ? heroIndex % heroCourses.length : 0;
  const activeHero = heroCourses[safeHeroIndex];
  const heroCourse = activeHero?.course;
  const heroImgSrc = heroCourse
    ? resolveApiUrl(heroCourse.coverUrl || heroCourse.thumbnailUrl || '')
    : '';
  const heroBatchLabel = heroCourse ? resolveHeroBatchLabel(heroCourse) : '';
  const heroBatchColors = getColorfulBatchStyle(heroBatchLabel);
  const heroPlatformName =
    heroCourse?.category?.name || heroCourse?.instructorName || 'Learnix';
  const heroTargetHref = heroCourse
    ? !user
      ? `/join/${heroCourse.slug}`
      : heroCourse.isEnrolled
        ? `/courses/${heroCourse.slug}`
        : `/enroll/${heroCourse.slug}`
    : '/courses';
  const hasAnyCourses =
    home.featured.length > 0 ||
    home.popular.length > 0 ||
    home.recentlyAdded.length > 0 ||
    home.freeDemo.length > 0 ||
    home.premium.length > 0;

  return (
    <div className="pb-20">
      {/* Seamless Dual-Copy Blended Hero Banner (Static edge polish never flickers on slide change) */}
      {heroCourse && !isFiltering && (
        <section
          id="learnix-home-hero"
          className="dark-hero relative -mt-14 md:-mt-16 w-full overflow-hidden bg-[#070a14]"
        >
          <div
            className={`relative w-full md:flex md:items-center ${
              isDark
                ? 'md:h-[360px] lg:h-[396px]'
                : 'md:h-[368px] lg:h-[404px]'
            }`}
          >
            {/* Crossfading Image Layers ONLY (overlays & bottom white polish stay 100% static outside AnimatePresence) */}
            <div className="pointer-events-none absolute inset-0 overflow-hidden">
              <AnimatePresence initial={false}>
                <motion.div
                  key={heroCourse.id}
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1, transition: { duration: 0.65, ease: 'easeOut' } }}
                  exit={{ opacity: 0, transition: { duration: 0.5, delay: 0.22, ease: 'easeIn' } }}
                  className="absolute inset-0"
                >
                  {/* Copy 1: Full-banner deep blurred ambient color copy */}
                  <div className="absolute inset-0 overflow-hidden">
                    <img
                      src={heroImgSrc}
                      alt=""
                      aria-hidden="true"
                      className="h-full w-full object-cover object-center scale-[1.3] blur-[46px] saturate-[1.55] brightness-[0.52] transform-gpu"
                    />
                  </div>

                  {/* Copy 2 (Desktop): Ultra-crisp 4K supersampled 16:9 poster anchored right */}
                  <div
                    id="learnix-hero-desktop-img"
                    className="hidden md:flex absolute inset-y-0 right-0 lg:right-[max(0px,calc((100vw-1380px)/2))] md:w-[60%] lg:w-[57%] max-w-[820px] items-center justify-end overflow-hidden"
                    style={{
                      WebkitMaskImage:
                        'linear-gradient(to right, transparent 0%, rgba(0,0,0,0.22) 8%, rgba(0,0,0,0.82) 20%, #000000 31%, #000000 95%, rgba(0,0,0,0.55) 100%)',
                      maskImage:
                        'linear-gradient(to right, transparent 0%, rgba(0,0,0,0.22) 8%, rgba(0,0,0,0.82) 20%, #000000 31%, #000000 95%, rgba(0,0,0,0.55) 100%)',
                    }}
                  >
                    <img
                      src={heroImgSrc}
                      alt={heroCourse.title}
                      decoding="sync"
                      fetchPriority="high"
                      className="h-full w-full object-cover object-center contrast-[1.04] saturate-[1.05]"
                    />
                  </div>
                </motion.div>
              </AnimatePresence>
            </div>

            {/* Copy 2 (Mobile Browser): Fixed 16:9 frame on top with smooth inner crossfade */}
            <div
              id="learnix-hero-mobile-img"
              className="relative z-10 w-full pt-12 md:hidden"
            >
              <div
                className="relative w-full aspect-video overflow-hidden"
                style={{
                  WebkitMaskImage:
                    'linear-gradient(to bottom, rgba(0,0,0,0.72) 0%, #000000 10%, #000000 84%, transparent 100%)',
                  maskImage:
                    'linear-gradient(to bottom, rgba(0,0,0,0.72) 0%, #000000 10%, #000000 84%, transparent 100%)',
                }}
              >
                <AnimatePresence initial={false}>
                  <motion.img
                    key={heroCourse.id}
                    src={heroImgSrc}
                    alt={heroCourse.title}
                    decoding="sync"
                    fetchPriority="high"
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1, transition: { duration: 0.65, ease: 'easeOut' } }}
                    exit={{ opacity: 0, transition: { duration: 0.5, delay: 0.22, ease: 'easeIn' } }}
                    className="absolute inset-0 h-full w-full object-cover object-center contrast-[1.04] saturate-[1.05]"
                  />
                </AnimatePresence>
              </div>
            </div>

            {/* STATIC Readability & Edge Polish Overlays (Never animate or flicker during slide transitions) */}
            <div
              className="pointer-events-none hidden md:block absolute inset-0 z-[14]"
              style={{
                background:
                  'linear-gradient(90deg, rgba(6,8,16,0.68) 0%, rgba(6,8,16,0.42) 34%, rgba(6,8,16,0) 52%)',
              }}
            />
            <div
              className="pointer-events-none absolute inset-x-0 top-0 h-16 z-[14]"
              style={{
                background:
                  'linear-gradient(180deg, rgba(4,6,14,0.42) 0%, rgba(4,6,14,0) 100%)',
              }}
            />

            {/* STATIC Seamless Bottom Edge Blend: stays 100% locked even while slides change */}
            {isDark ? (
              <div
                className="pointer-events-none absolute inset-x-0 bottom-0 h-20 md:h-24 z-[15]"
                style={{
                  background:
                    'linear-gradient(to top, #060918 0%, rgba(6,9,24,0.72) 42%, transparent 100%)',
                }}
              />
            ) : (
              <>
                <div
                  className="pointer-events-none absolute inset-x-0 bottom-0 h-16 md:h-20 z-[15]"
                  style={{
                    background:
                      'linear-gradient(to top, rgba(10,13,22,0.42) 18%, rgba(10,13,22,0.14) 58%, rgba(10,13,22,0) 100%)',
                  }}
                />
                <div
                  className="pointer-events-none absolute inset-x-0 -bottom-px h-7 md:h-9 z-[15]"
                  style={{
                    background:
                      'linear-gradient(to top, #ffffff 0%, rgba(255,255,255,0.96) 14%, rgba(255,255,255,0.84) 29%, rgba(255,255,255,0.64) 46%, rgba(255,255,255,0.41) 63%, rgba(255,255,255,0.2) 79%, rgba(255,255,255,0.06) 91%, rgba(255,255,255,0) 100%)',
                  }}
                />
              </>
            )}

            {/* Course Info (Mobile: directly below image; Desktop: vertically lifted on left) */}
            <div
              className={`relative z-20 mx-auto w-full max-w-7xl px-4 sm:px-6 lg:px-8 pt-1 md:pt-10 ${
                isDark ? 'pb-6 md:pb-4' : 'pb-8 md:pb-7'
              }`}
            >
              <div className="flex flex-col md:flex-row md:items-end md:justify-between gap-4">
                <AnimatePresence mode="wait" initial={false}>
                  <motion.div
                    key={heroCourse.id}
                    initial={{ opacity: 0, y: 4 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -4 }}
                    transition={{ duration: 0.24, ease: 'easeOut' }}
                    className="max-w-xl space-y-2.5 md:space-y-3"
                  >
                    <h1
                      className="font-display text-[24px] sm:text-3xl lg:text-[40px] font-extrabold tracking-tight leading-[1.13] drop-shadow-[0_2px_16px_rgba(0,0,0,0.38)]"
                      style={{ color: '#FFFFFF' }}
                    >
                      {heroCourse.title}
                    </h1>

                    {/* Colorful Batch Pill + Platform · Lessons · Duration */}
                    <div className="flex flex-wrap items-center gap-2 text-xs sm:text-[13.5px] font-semibold">
                      <span
                        className="inline-flex items-center rounded-[5px] px-2 py-0.5 text-[11px] sm:text-xs font-extrabold tracking-wide shadow-sm"
                        style={{
                          backgroundColor: heroBatchColors.bg,
                          color: heroBatchColors.text,
                        }}
                      >
                        {heroBatchLabel}
                      </span>

                      <span style={{ color: '#FFFFFF' }} className="font-bold">
                        {heroPlatformName}
                      </span>

                      {heroCourse.totalLessons > 0 && (
                        <>
                          <span style={{ color: 'rgba(255,255,255,0.55)' }}>·</span>
                          <span style={{ color: 'rgba(255,255,255,0.92)' }}>
                            {heroCourse.totalLessons} lessons
                          </span>
                        </>
                      )}

                      {heroCourse.totalDurationSec > 0 && (
                        <>
                          <span style={{ color: 'rgba(255,255,255,0.55)' }}>·</span>
                          <span style={{ color: 'rgba(255,255,255,0.92)' }}>
                            {formatDuration(heroCourse.totalDurationSec)}
                          </span>
                        </>
                      )}
                    </div>

                    <p
                      className="text-[13px] sm:text-[14.5px] leading-relaxed line-clamp-2 max-w-lg"
                      style={{ color: 'rgba(241,245,249,0.88)' }}
                    >
                      {heroCourse.subtitle ||
                        `Everything for ${heroBatchLabel} in one place: structured lectures, chapter notes, and exam preparation.`}
                    </p>

                    <div className="pt-1.5 flex items-center justify-between gap-4">
                      <Link
                        to={heroTargetHref}
                        state={!user && heroCourse ? { course: heroCourse } : undefined}
                        onClick={() => {
                          if (!user && heroCourse) {
                            const heroBox =
                              window.innerWidth < 768
                                ? document.getElementById('learnix-hero-mobile-img')
                                : document.getElementById('learnix-hero-desktop-img');
                            captureCourseMorphOrigin(heroCourse.slug, heroBox, heroImgSrc);
                          }
                        }}
                        className="inline-flex items-center gap-2 rounded-lg px-4.5 py-2 sm:px-5 sm:py-2.5 text-xs sm:text-sm font-bold shadow-[0_8px_22px_rgba(0,0,0,0.3)] hover:opacity-92 active:scale-[0.98] transition-all"
                        style={{ backgroundColor: '#FFFFFF', color: '#090D16' }}
                      >
                        <span>Open course</span>
                        <ChevronRight className="h-4 w-4 stroke-[2.5]" />
                      </Link>

                      {/* Mobile Segmented Slide Bars (no pause button) */}
                      {heroCourses.length > 1 && (
                        <div className="flex md:hidden items-center gap-1.5">
                          {heroCourses.map((item, idx) => {
                            const isCurrent = idx === safeHeroIndex;
                            return (
                              <button
                                key={item.course.id}
                                type="button"
                                onClick={() => setHeroIndex(idx)}
                                aria-label={`Slide ${idx + 1}`}
                                className="py-2 cursor-pointer"
                              >
                                <span
                                  className={`block h-[3px] rounded-full transition-all duration-300 ${
                                    isCurrent ? 'w-6' : 'w-2.5'
                                  }`}
                                  style={{
                                    backgroundColor: isCurrent
                                      ? '#FFFFFF'
                                      : 'rgba(255,255,255,0.35)',
                                  }}
                                />
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  </motion.div>
                </AnimatePresence>

                {/* Desktop Segmented Slide Bars (Bottom Right, zero pause button) */}
                {heroCourses.length > 1 && (
                  <div className="hidden md:flex items-center gap-1.5 self-end pb-1">
                    {heroCourses.map((item, idx) => {
                      const isCurrent = idx === safeHeroIndex;
                      return (
                        <button
                          key={item.course.id}
                          type="button"
                          onClick={() => setHeroIndex(idx)}
                          aria-label={`Slide ${idx + 1}`}
                          className="py-2 cursor-pointer group"
                        >
                          <span
                            className={`block h-[3px] rounded-full transition-all duration-300 ${
                              isCurrent ? 'w-7' : 'w-3 group-hover:opacity-80'
                            }`}
                            style={{
                              backgroundColor: isCurrent
                                ? '#FFFFFF'
                                : 'rgba(255,255,255,0.36)',
                            }}
                          />
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          </div>
        </section>
      )}

      {/* Clean Production Empty State Hero when no courses have been published yet */}
      {!hasAnyCourses && !isFiltering && (
        <div className="dark-hero -mt-14 md:-mt-16 bg-[#070a14] pt-20 pb-10 px-4 sm:px-6 lg:px-8">
          <section className="mx-auto max-w-7xl relative overflow-hidden rounded-3xl border border-indigo-500/25 bg-gradient-to-br from-[#0e1538] via-[#0a1026] to-[#130d2e] p-8 sm:p-14 text-center space-y-5 shadow-2xl">
            <div className="inline-flex items-center gap-2 rounded-full border border-violet-400/30 bg-violet-500/15 px-4 py-1.5 text-xs font-semibold text-violet-200">
              <Sparkles className="h-3.5 w-3.5 text-violet-300" />
              Learnix Production Environment Ready
            </div>
            <h1 className="font-display text-3xl sm:text-5xl font-extrabold text-white max-w-2xl mx-auto leading-tight">
              Your Premium Learning Catalog Starts Here
            </h1>
            <p className="text-sm sm:text-base text-slate-300 max-w-xl mx-auto leading-relaxed">
              {user?.role === 'ADMIN'
                ? 'Publish your first course, upload HD videos, or create timed exams from the Admin Studio.'
                : 'Explore courses, interactive lessons, and live examinations on Learnix.'}
            </p>
            <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
              {!user ? (
                <Link
                  to="/auth"
                  className="learnix-gradient-btn rounded-xl px-6 py-3 text-sm font-semibold text-white"
                >
                  Sign In
                </Link>
              ) : user.role === 'ADMIN' ? (
                <Link
                  to="/admin"
                  className="learnix-gradient-btn rounded-xl px-6 py-3 text-sm font-semibold text-white"
                >
                  Admin Studio
                </Link>
              ) : (
                <Link
                  to="/dashboard"
                  className="learnix-gradient-btn rounded-xl px-6 py-3 text-sm font-semibold text-white"
                >
                  My Dashboard
                </Link>
              )}
              <Link
                to="/exams"
                className="glass-panel rounded-xl px-5 py-3 text-sm font-semibold text-slate-100 hover:border-violet-400/40"
              >
                Examination Center
              </Link>
            </div>
          </section>
        </div>
      )}

      <div
        className={`relative z-20 mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 space-y-10 ${
          !isDark && heroCourse && !isFiltering ? 'pt-3 sm:pt-4' : 'pt-6'
        }`}
      >

      {/* All Courses Batch / Class Pills */}
      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="font-display text-2xl sm:text-3xl font-extrabold tracking-tight text-white">
            All Courses
          </h2>
        </div>
        <div className="no-scrollbar flex items-center gap-2.5 overflow-x-auto pb-1">
          {COURSE_BATCH_PILLS.map((pill) => {
            const active = activeBatch === pill.key;
            return (
              <button
                key={pill.label}
                type="button"
                onClick={() => updateFilter('batch', pill.key)}
                onMouseEnter={() => {
                  if (pill.key) {
                    prefetchClientEdgeCache(
                      `/courses/home?batch=${encodeURIComponent(pill.key)}`,
                      userScope
                    );
                  }
                }}
                className={`shrink-0 rounded-xl px-5 py-2.5 text-sm font-bold transition-all duration-150 cursor-pointer ${
                  active
                    ? isDark
                      ? 'bg-[#f4f4f5] text-[#09090b] border border-white shadow-sm'
                      : 'bg-white text-slate-950 border-2 border-slate-900 shadow-sm'
                    : isDark
                      ? 'bg-[#18181b] text-slate-100 border border-white/10 hover:bg-[#27272a] hover:border-white/25'
                      : 'bg-slate-100 text-slate-700 border border-slate-200 hover:bg-slate-200'
                }`}
              >
                {pill.label}
              </button>
            );
          })}
        </div>
      </section>

      {/* Filtered Search Grid */}
      {isFiltering ? (
        <section className="space-y-5">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <SlidersHorizontal className="h-5 w-5 text-violet-400" />
              <h2 className="font-display text-xl font-bold text-white">
                Search Results ({filteredCourses?.length ?? 0})
              </h2>
            </div>
            <button
              onClick={() => setSearchParams(new URLSearchParams())}
              className="text-xs font-semibold text-violet-300 hover:text-violet-200"
            >
              Clear Filters
            </button>
          </div>
          {filteredCourses && filteredCourses.length > 0 ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
              {filteredCourses.map((c) => (
                <CourseCard key={c.id} course={c} />
              ))}
            </div>
          ) : (
            <div className="glass-panel rounded-2xl p-12 text-center space-y-2">
              <p className="font-display text-lg font-semibold text-white">No courses matched your filter</p>
              <p className="text-sm text-slate-400">Try clearing your search or switching categories.</p>
            </div>
          )}
        </section>
      ) : (() => {
        const catalogHome = batchHome || home;
        return (
        <div className={`space-y-12 transition-opacity duration-150 ${batchLoading ? 'opacity-60' : 'opacity-100'}`}>
          <CourseRow
            title={activeBatch ? `Recently Added · ${activeBatch}` : 'Recently Added'}
            subtitle={
              activeBatch
                ? `Latest published courses for ${activeBatch}`
                : 'Freshly published courses and updated modules'
            }
            courses={catalogHome.recentlyAdded}
            showWhenEmpty={Boolean(activeBatch)}
            smallTitle
          />

          {(catalogHome.platformSections && catalogHome.platformSections.length > 0
            ? catalogHome.platformSections
            : [
                {
                  slug: 'acs',
                  title: 'Acs',
                  subtitle: 'Structured academic mastery & HSC/Admission tracks',
                  courses: [],
                },
                {
                  slug: 'acs-future-school',
                  title: 'Acs Future School',
                  subtitle: 'SSC & Junior academic excellence programs by ACS Future School',
                  courses: [],
                },
                {
                  slug: 'fahads-tutorial',
                  title: "Fahad's Tutorial",
                  subtitle: 'Concept-first lessons & academic mastery tracks',
                  courses: [],
                },
                {
                  slug: 'redwans-method',
                  title: "Redwan's Method",
                  subtitle: 'Focused problem-solving & exam strategy tracks',
                  courses: [],
                },
                {
                  slug: 'hulkenistain',
                  title: 'Hulkenistain',
                  subtitle: 'High-impact science, math & admission preparation',
                  courses: [],
                },
                {
                  slug: '10ms',
                  title: '10MS',
                  subtitle: '10 Minute School academic & skill courses',
                  courses: [],
                },
                {
                  slug: 'udvas',
                  title: 'Udvas',
                  subtitle: 'Board & admission preparation programs',
                  courses: [],
                },
              ]
          ).map((section) => (
            <CourseRow
              key={section.slug}
              title={section.title}
              subtitle={section.subtitle}
              courses={section.courses}
              showWhenEmpty
            />
          ))}

          <CourseRow
            title="Continue Learning"
            subtitle="Pick up right where you left off with synced playback positions"
            courses={catalogHome.continueLearning}
          />

          <CourseRow
            title="Recommended For You"
            subtitle="Curated based on mastery paths and high completion scores"
            courses={catalogHome.recommended}
          />

          <CreatorsSection />
        </div>
        );
      })()}
      </div>
    </div>
  );
};
