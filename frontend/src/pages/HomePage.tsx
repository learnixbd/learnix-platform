import React, { useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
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
import { usePlatformConfig } from '../lib/platformConfig';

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
  resumeDirect?: boolean;
}> = ({ title, subtitle, courses, showWhenEmpty = false, smallTitle = false, resumeDirect = false }) => {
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
              <CourseCard course={course} compact smallTitle={smallTitle} resumeDirect={resumeDirect} />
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
  const { config: platformCfg } = usePlatformConfig();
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
  const [swipeOffset, setSwipeOffset] = useState(0);
  const touchStartXRef = useRef<number | null>(null);
  const touchStartYRef = useRef<number | null>(null);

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

  // Auto-rotate hero carousel using Admin-configured interval
  const heroSlideMs = Math.max(3, platformCfg.heroAutoSlideSec || 6) * 1000;
  useEffect(() => {
    if (!platformCfg.heroCarouselEnabled || heroCourses.length <= 1) return;
    const timer = window.setTimeout(() => {
      setHeroIndex((i) => (i + 1) % heroCourses.length);
    }, heroSlideMs);
    return () => window.clearTimeout(timer);
  }, [platformCfg.heroCarouselEnabled, heroCourses.length, heroIndex, heroSlideMs]);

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
          className="lx-cf-hero dark-hero -mt-14 md:-mt-16"
        >
          <div
            id="learnix-hero-mobile-img"
            className="pointer-events-none absolute inset-x-0 top-14 aspect-video md:hidden"
          />
        </div>
        <div className="lx-wide-shell py-8 space-y-10">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 2xl:grid-cols-5 min-[2200px]:grid-cols-6 gap-5">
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
      {/* 1:1 CourseFlix Hero Banner: 44px cover-fill blur, 1.88 masked cover-front, 0.7s flow-in copy & 100% pinned Open course button */}
      {platformCfg.heroCarouselEnabled && heroCourse && !isFiltering && (
        <section
          id="learnix-home-hero"
          aria-label="Featured courses"
          data-moving={heroCourses.length > 1 ? 'true' : undefined}
          data-swiping={swipeOffset !== 0 ? 'true' : undefined}
          onTouchStart={(e) => {
            if (heroCourses.length <= 1) return;
            touchStartXRef.current = e.touches[0]?.clientX ?? null;
            touchStartYRef.current = e.touches[0]?.clientY ?? null;
          }}
          onTouchMove={(e) => {
            if (touchStartXRef.current === null || touchStartYRef.current === null) return;
            const dx = (e.touches[0]?.clientX ?? 0) - touchStartXRef.current;
            const dy = (e.touches[0]?.clientY ?? 0) - touchStartYRef.current;
            if (Math.abs(dx) > Math.abs(dy) && Math.abs(dx) > 8) {
              setSwipeOffset(Math.max(-120, Math.min(120, dx)));
            }
          }}
          onTouchEnd={() => {
            if (Math.abs(swipeOffset) > 42 && heroCourses.length > 1) {
              setHeroIndex((prev) =>
                swipeOffset < 0
                  ? (prev + 1) % heroCourses.length
                  : (prev - 1 + heroCourses.length) % heroCourses.length
              );
            }
            touchStartXRef.current = null;
            touchStartYRef.current = null;
            setSwipeOffset(0);
          }}
          onTouchCancel={() => {
            touchStartXRef.current = null;
            touchStartYRef.current = null;
            setSwipeOffset(0);
          }}
          className="lx-cf-hero dark-hero -mt-14 md:-mt-16 select-none"
        >
          {/* Mobile scroll boundary sentinel for Navbar theme switch right after 16:9 mobile cover */}
          <div
            id="learnix-hero-mobile-img"
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 top-14 aspect-video md:hidden"
          />

          {/* Dual-Layer Crossfading Artwork Container (0.8s smooth opacity crossfade + 14s drift) */}
          <div className="lx-cf-hero__art" aria-hidden="true">
            {heroCourses.map((item, idx) => {
              const isActive = idx === safeHeroIndex;
              const slideSrc = resolveApiUrl(
                item.course.coverUrl || item.course.thumbnailUrl || ''
              );
              return (
                <div
                  key={item.course.id}
                  className={`lx-cf-hero__slide${isActive ? ' lx-cf-hero__slide--active' : ''}`}
                >
                  {slideSrc && (
                    <>
                      <span className="lx-cf-cover-fill">
                        <img
                          src={slideSrc}
                          alt=""
                          width={1920}
                          height={1080}
                          loading={idx <= 1 ? 'eager' : 'lazy'}
                          decoding="async"
                          draggable={false}
                          className="lx-cf-cover-image"
                        />
                      </span>
                      <span
                        id={isActive ? 'learnix-hero-desktop-img' : undefined}
                        className="lx-cf-cover-front"
                      >
                        <img
                          src={slideSrc}
                          alt=""
                          width={1920}
                          height={1080}
                          loading={idx <= 1 ? 'eager' : 'lazy'}
                          fetchPriority={idx === 0 ? 'high' : 'auto'}
                          decoding="async"
                          draggable={false}
                          className="lx-cf-cover-image"
                        />
                      </span>
                    </>
                  )}
                </div>
              );
            })}
          </div>

          {/* Static Light-Mode Bottom Edge Polish (Never animates or flickers on slide change) */}
          {!isDark && (
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-0 -bottom-px h-8 md:h-10 z-[6]"
              style={{
                background:
                  'linear-gradient(to top, #ffffff 0%, rgba(255,255,255,0.95) 15%, rgba(255,255,255,0.8) 32%, rgba(255,255,255,0.56) 52%, rgba(255,255,255,0.28) 72%, rgba(255,255,255,0.08) 88%, rgba(255,255,255,0) 100%)',
              }}
            />
          )}

          {/* Bottom-Aligned Content Column: Copy flows upward while "Open course" stays 100% pinned at identical coordinates */}
          <div
            className="lx-cf-hero__content"
            style={
              swipeOffset !== 0
                ? { translate: `${Math.round(swipeOffset * 0.25)}px 0` }
                : undefined
            }
          >
            <div key={heroCourse.id} className="lx-cf-hero__copy">
              <h1>{heroCourse.title}</h1>

              <div
                className={`lx-cf-hero__facts${
                  !heroCourse.subtitle?.trim() ? ' lx-cf-hero__facts--no-desc' : ''
                }`}
              >
                <span className="lx-cf-facts">
                  <b
                    className="lx-cf-facts__badge"
                    style={{
                      backgroundColor: heroBatchColors.bg,
                      color: heroBatchColors.text,
                    }}
                  >
                    {heroBatchLabel}
                  </b>
                  <span>{heroPlatformName}</span>
                  {heroCourse.totalLessons > 0 && (
                    <span>
                      {heroCourse.totalLessons}{' '}
                      {heroCourse.totalLessons === 1 ? 'lesson' : 'lessons'}
                    </span>
                  )}
                  {heroCourse.totalDurationSec > 0 && (
                    <span>{formatDuration(heroCourse.totalDurationSec)}</span>
                  )}
                </span>
              </div>

              {Boolean(heroCourse.subtitle?.trim()) && (
                <p className="lx-cf-hero__description">{heroCourse.subtitle}</p>
              )}
            </div>

            {/* Pinned outside keyed copy so the button never remounts, blinks, or shifts Y position across slides */}
            <div className="lx-cf-hero__actions">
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
                className="lx-cf-hero__btn"
              >
                <span>Open course</span>
                <ChevronRight className="h-[19px] w-[19px] stroke-[2.3] shrink-0" />
              </Link>
            </div>
          </div>

          {/* Progress Slide Indicator Dots (Bottom Right, 9s linear fill on active dot, zero pause button) */}
          {heroCourses.length > 1 && (
            <div className="lx-cf-hero__controls">
              {heroCourses.map((item, idx) => {
                const isCurrent = idx === safeHeroIndex;
                return (
                  <button
                    key={item.course.id}
                    type="button"
                    onClick={() => setHeroIndex(idx)}
                    aria-label={`Show ${item.course.title}`}
                    aria-current={isCurrent ? 'true' : undefined}
                    className={`lx-cf-hero__dot${isCurrent ? ' lx-cf-hero__dot--active' : ''}`}
                  />
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* Clean Production Empty State Hero when no courses have been published yet */}
      {!hasAnyCourses && !isFiltering && (
        <div className="dark-hero -mt-14 md:-mt-16 bg-[#070a14] pt-20 pb-10">
          <section className="lx-wide-shell">
            <div className="relative overflow-hidden rounded-3xl border border-indigo-500/25 bg-gradient-to-br from-[#0e1538] via-[#0a1026] to-[#130d2e] p-8 sm:p-14 text-center space-y-5 shadow-2xl">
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
                : user?.role === 'VIDEO_MANAGER'
                  ? 'Upload new lecture videos and manage your uploaded videos from the Video Workspace.'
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
              ) : user.role === 'VIDEO_MANAGER' ? (
                <Link
                  to="/admin"
                  className="learnix-gradient-btn rounded-xl px-6 py-3 text-sm font-semibold text-white"
                >
                  Video Workspace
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
            </div>
          </section>
        </div>
      )}

      <div
        className={`relative z-20 lx-wide-shell space-y-10 min-[2200px]:space-y-14 ${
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
          {(platformCfg.batchFilterPills && platformCfg.batchFilterPills.length > 0
            ? platformCfg.batchFilterPills.map((lbl) => ({
                key: lbl.toLowerCase() === 'all' ? '' : lbl,
                label: lbl,
              }))
            : COURSE_BATCH_PILLS
          ).map((pill) => {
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
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5 min-[2200px]:grid-cols-6 gap-6">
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
          {platformCfg.recentlyAddedEnabled && (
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
          )}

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

          {platformCfg.continueLearningEnabled && catalogHome.continueLearning.length > 0 && (
            <CourseRow
              title="Continue Learning"
              subtitle="Pick up right where you left off in your enrolled courses"
              courses={catalogHome.continueLearning}
              resumeDirect
            />
          )}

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
