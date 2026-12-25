import React, { useEffect, useState, useRef } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Play,
  Sparkles,
  ChevronLeft,
  ChevronRight,
  Clock,
  SlidersHorizontal,
  Search,
} from 'lucide-react';
import { apiFetch, formatDuration, formatPrice } from '../lib/api';
import { CourseCard, CourseCardData } from '../components/CourseCard';
import { CreatorsSection } from '../components/CreatorsSection';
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
}> = ({ title, subtitle, courses, showWhenEmpty = false }) => {
  const rowRef = useRef<HTMLDivElement>(null);
  if ((!courses || courses.length === 0) && !showWhenEmpty) return null;

  const scroll = (dir: 'left' | 'right') => {
    rowRef.current?.scrollBy({ left: dir === 'left' ? -340 : 340, behavior: 'smooth' });
  };

  return (
    <section className="space-y-4">
      <div className="flex items-end justify-between">
        <div>
          <h2 className="font-display text-xl sm:text-2xl font-bold text-white">{title}</h2>
          {subtitle && <p className="text-sm text-slate-400 mt-0.5">{subtitle}</p>}
        </div>
        {courses && courses.length > 0 && (
          <div className="hidden sm:flex items-center gap-2">
            <button
              onClick={() => scroll('left')}
              className="rounded-full border border-indigo-500/20 bg-[#0d1430] p-2 text-slate-300 hover:border-violet-400/50 hover:text-white transition-colors"
              aria-label="Scroll left"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <button
              onClick={() => scroll('right')}
              className="rounded-full border border-indigo-500/20 bg-[#0d1430] p-2 text-slate-300 hover:border-violet-400/50 hover:text-white transition-colors"
              aria-label="Scroll right"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>
        )}
      </div>

      {courses && courses.length > 0 ? (
        <div ref={rowRef} className="no-scrollbar flex gap-5 overflow-x-auto pb-2 snap-x">
          {courses.map((course) => (
            <div key={course.id} className="snap-start">
              <CourseCard course={course} compact />
            </div>
          ))}
        </div>
      ) : (
        <div className="glass-panel rounded-2xl border border-indigo-500/15 px-5 py-6 text-sm text-slate-400">
          Courses for <span className="font-semibold text-slate-200">{title}</span> will appear here as soon as they are published.
        </div>
      )}
    </section>
  );
};

export const HomePage: React.FC = () => {
  const { user } = useAuth();
  const [theme] = useLearnixTheme();
  const isDark = theme === 'dark';
  const [searchParams, setSearchParams] = useSearchParams();
  const [home, setHome] = useState<HomePayload | null>(null);
  const [batchHome, setBatchHome] = useState<HomePayload | null>(null);
  const [batchLoading, setBatchLoading] = useState(false);
  const [filteredCourses, setFilteredCourses] = useState<CourseCardData[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [heroIndex, setHeroIndex] = useState(0);

  const activeBatch = searchParams.get('batch') || '';
  const activeCategory = searchParams.get('category') || '';
  const activeTier = searchParams.get('tier') || '';
  const activeQuery = searchParams.get('q') || '';
  const [localQuery, setLocalQuery] = useState(activeQuery);

  useEffect(() => {
    setLocalQuery(activeQuery);
  }, [activeQuery]);

  useEffect(() => {
    setLoading(true);
    apiFetch<HomePayload>('/courses/home')
      .then((data) => setHome(data))
      .catch(console.error)
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    if (!activeBatch) {
      setBatchHome(null);
      setBatchLoading(false);
      return;
    }
    let cancelled = false;
    setBatchLoading(true);
    apiFetch<HomePayload>(`/courses/home?batch=${encodeURIComponent(activeBatch)}`)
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
  }, [activeBatch]);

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
  pushHeroGroup(home?.recentlyAdded, 'Recently Added');
  pushHeroGroup(home?.popular, 'Most Popular');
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
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 py-8 space-y-10">
        <div className="h-[420px] w-full rounded-3xl skeleton-shimmer" />
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
          {[1, 2, 3, 4].map((n) => (
            <div key={n} className="h-72 rounded-2xl skeleton-shimmer" />
          ))}
        </div>
      </div>
    );
  }

  const safeHeroIndex = heroCourses.length > 0 ? heroIndex % heroCourses.length : 0;
  const activeHero = heroCourses[safeHeroIndex];
  const heroCourse = activeHero?.course;
  const heroBadge = activeHero?.badge || 'Featured Original';
  const hasAnyCourses =
    home.featured.length > 0 ||
    home.popular.length > 0 ||
    home.recentlyAdded.length > 0 ||
    home.freeDemo.length > 0 ||
    home.premium.length > 0;

  return (
    <div className="pb-20">
      {/* Full-Bleed Blended Hero Carousel (no box/shape, melts into background) */}
      {heroCourse && !isFiltering && (
        <section className="dark-hero relative w-full overflow-hidden bg-[#060918]">
          <AnimatePresence mode="wait">
            <motion.div
              key={heroCourse.id}
              initial={{ opacity: 0.25 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0.25 }}
              transition={{ duration: 0.5 }}
              className="relative min-h-[300px] sm:min-h-[340px] lg:min-h-[360px] flex items-end"
            >
              <img
                src={heroCourse.coverUrl || heroCourse.thumbnailUrl}
                alt={heroCourse.title}
                className="absolute inset-0 h-full w-full object-cover object-center"
              />
              {/* Left readability gradient */}
              <div className="absolute inset-0 bg-gradient-to-r from-[#060918]/92 via-[#060918]/65 to-transparent" />
              {/* Top subtle blend */}
              <div
                className="absolute inset-x-0 top-0 h-16 pointer-events-none"
                style={{
                  background:
                    'linear-gradient(to bottom, color-mix(in srgb, var(--learnix-navy) 45%, transparent) 0%, transparent 100%)',
                }}
              />
              {/* Bottom seamless fade into page background (zero hard edge) */}
              <div
                className="absolute inset-x-0 bottom-0 h-36 pointer-events-none"
                style={{
                  background:
                    'linear-gradient(to top, var(--learnix-navy) 0%, color-mix(in srgb, var(--learnix-navy) 75%, transparent) 42%, transparent 100%)',
                }}
              />

              <div className="relative z-10 mx-auto w-full max-w-7xl px-4 sm:px-6 lg:px-8 pt-8 pb-8 sm:pb-10">
                <div className="max-w-2xl space-y-3.5">
                  <div className="inline-flex items-center gap-2 rounded-full border border-violet-400/30 bg-violet-500/15 px-3 py-1 text-xs font-semibold text-violet-200 backdrop-blur-md">
                    <Sparkles className="h-3.5 w-3.5 text-violet-300" />
                    {heroBadge} · {heroCourse.category?.name}
                  </div>

                  <h1 className="font-display text-2xl sm:text-3xl lg:text-4xl font-extrabold leading-tight text-white">
                    {heroCourse.title}
                  </h1>

                  <p className="text-xs sm:text-sm text-slate-300 leading-relaxed line-clamp-2">
                    {heroCourse.subtitle}
                  </p>

                  <div className="flex flex-wrap items-center gap-3 text-xs sm:text-sm text-slate-300">
                    <span className="font-semibold text-white">{heroCourse.instructorName}</span>
                    <span>•</span>
                    <span className="flex items-center gap-1">
                      <Clock className="h-3.5 w-3.5 text-violet-400" />
                      {formatDuration(heroCourse.totalDurationSec)}
                    </span>
                    <span>•</span>
                    <span>{heroCourse.totalLessons} HD Lessons</span>
                    <span>•</span>
                    <span className="font-bold text-violet-300">
                      {formatPrice(heroCourse.priceCents)}
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-3 pt-1">
                    <Link
                      to={`/courses/${heroCourse.slug}`}
                      className="learnix-gradient-btn inline-flex items-center gap-2 rounded-xl px-5 py-2.5 text-sm font-semibold text-white"
                    >
                      <Play className="h-4 w-4 fill-current" />
                      {heroCourse.isEnrolled ? 'Continue Learning' : 'Watch Free Demo'}
                    </Link>
                    <Link
                      to={`/courses/${heroCourse.slug}`}
                      className="glass-panel inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold text-slate-100 hover:border-violet-400/40 transition-colors"
                    >
                      Explore Curriculum
                    </Link>
                  </div>
                </div>
              </div>
            </motion.div>
          </AnimatePresence>

          {/* Carousel Dots */}
          {heroCourses.length > 1 && (
            <div className="pointer-events-none absolute inset-x-0 bottom-6 z-20 mx-auto flex max-w-7xl justify-end px-4 sm:px-6 lg:px-8">
              <div className="pointer-events-auto flex items-center gap-1.5">
                {heroCourses.map((item, idx) => (
                  <button
                    key={item.course.id}
                    onClick={() => setHeroIndex(idx)}
                    aria-label={`Slide ${idx + 1}`}
                    className={`h-1.5 rounded-full transition-all ${
                      idx === safeHeroIndex ? 'w-7 bg-violet-400' : 'w-1.5 bg-white/35 hover:bg-white/60'
                    }`}
                  />
                ))}
              </div>
            </div>
          )}
        </section>
      )}

      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 pt-2 space-y-10">
        {/* Clean Production Empty State Hero when no courses have been published yet */}
        {!hasAnyCourses && !isFiltering && (
          <section className="dark-hero relative overflow-hidden rounded-3xl border border-indigo-500/25 bg-gradient-to-br from-[#0e1538] via-[#0a1026] to-[#130d2e] p-8 sm:p-14 text-center space-y-5 shadow-2xl mt-4">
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
        )}

      {/* All Courses Batch / Class Pills + Filter Bar */}
      <section className="space-y-4">
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-2xl sm:text-3xl font-extrabold tracking-tight text-white">
              All Courses
            </h2>
            <Link
              to="/courses"
              className="text-xs font-semibold text-[#5CB4FF] hover:text-[#8FD0FF] transition-colors"
            >
              View All →
            </Link>
          </div>
          <div className="no-scrollbar flex items-center gap-2.5 overflow-x-auto pb-1">
            {COURSE_BATCH_PILLS.map((pill) => {
              const active = activeBatch === pill.key;
              return (
                <button
                  key={pill.label}
                  type="button"
                  onClick={() => updateFilter('batch', pill.key)}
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
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="no-scrollbar flex items-center gap-2 overflow-x-auto pb-1">
            <button
              onClick={() => updateFilter('category', '')}
              className={`shrink-0 rounded-full px-4 py-2 text-xs font-semibold transition-all ${
                !activeCategory
                  ? 'bg-violet-600 text-white shadow-lg shadow-violet-600/30'
                  : 'border border-indigo-500/20 bg-[#0d1430] text-slate-300 hover:text-white'
              }`}
            >
              All Subjects
            </button>
            {home.categories.map((cat) => (
              <button
                key={cat.id}
                onClick={() => updateFilter('category', cat.slug)}
                className={`shrink-0 rounded-full px-4 py-2 text-xs font-semibold transition-all ${
                  activeCategory === cat.slug
                    ? 'bg-violet-600 text-white shadow-lg shadow-violet-600/30'
                    : 'border border-indigo-500/20 bg-[#0d1430] text-slate-300 hover:text-white'
                }`}
              >
                {cat.name}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2">
            <div className="relative">
              <Search className="absolute left-3 top-2.5 h-3.5 w-3.5 text-slate-400" />
              <input
                value={localQuery}
                onChange={(e) => {
                  setLocalQuery(e.target.value);
                  updateFilter('q', e.target.value);
                }}
                placeholder="Filter titles..."
                className="w-40 sm:w-48 rounded-xl border border-indigo-500/20 bg-[#0d1430] py-2 pl-8 pr-3 text-xs text-white placeholder-slate-400 outline-none focus:border-violet-400/60"
              />
            </div>
            <div className="flex items-center rounded-xl border border-indigo-500/20 bg-[#0d1430] p-0.5 text-xs">
              {[
                { key: '', label: 'All' },
                { key: 'free', label: 'Free' },
                { key: 'premium', label: 'Premium' },
              ].map((t) => (
                <button
                  key={t.key}
                  onClick={() => updateFilter('tier', t.key)}
                  className={`rounded-lg px-2.5 py-1.5 font-medium transition-colors ${
                    activeTier === t.key ? 'bg-indigo-600 text-white' : 'text-slate-400 hover:text-white'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>
          </div>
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
          />

          {(catalogHome.platformSections && catalogHome.platformSections.length > 0
            ? catalogHome.platformSections
            : [
                {
                  slug: 'acs',
                  title: 'Acs',
                  subtitle: 'Structured academic mastery & HSC/Admission tracks',
                  courses: catalogHome.premium,
                },
                {
                  slug: 'fahads-tutorial',
                  title: "Fahad's Tutorial",
                  subtitle: 'Concept-first lessons & open demo tracks',
                  courses: catalogHome.freeDemo,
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
            title="Popular on Learnix"
            subtitle="Top-rated tracks engineered by industry leaders"
            courses={catalogHome.popular}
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
