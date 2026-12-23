import React, { useEffect, useState, useRef } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Play,
  Sparkles,
  ChevronLeft,
  ChevronRight,
  Clock,
  FileCheck2,
  SlidersHorizontal,
  Search,
  Award,
} from 'lucide-react';
import { apiFetch, formatDuration, formatPrice } from '../lib/api';
import { CourseCard, CourseCardData } from '../components/CourseCard';
import { COURSE_BATCH_PILLS } from './CoursesPage';
import { useAuth } from '../context/AuthContext';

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
  const [searchParams, setSearchParams] = useSearchParams();
  const [home, setHome] = useState<HomePayload | null>(null);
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
    const qs = activeBatch ? `?batch=${encodeURIComponent(activeBatch)}` : '';
    apiFetch<HomePayload>(`/courses/home${qs}`)
      .then((data) => setHome(data))
      .catch(console.error)
      .finally(() => setLoading(false));
  }, [activeBatch]);

  // Auto-rotate featured carousel
  useEffect(() => {
    if (!home?.featured?.length) return;
    const timer = setInterval(() => {
      setHeroIndex((i) => (i + 1) % home.featured.length);
    }, 6500);
    return () => clearInterval(timer);
  }, [home?.featured?.length]);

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

  const heroCourse = home.featured[heroIndex] || home.popular[0] || home.recentlyAdded[0];
  const hasAnyCourses =
    home.featured.length > 0 ||
    home.popular.length > 0 ||
    home.recentlyAdded.length > 0 ||
    home.freeDemo.length > 0 ||
    home.premium.length > 0;

  return (
    <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 py-6 space-y-12 pb-20">
      {/* Clean Production Empty State Hero when no courses have been published yet */}
      {!hasAnyCourses && !isFiltering && (
        <section className="relative overflow-hidden rounded-3xl border border-indigo-500/25 bg-gradient-to-br from-[#0e1538] via-[#0a1026] to-[#130d2e] p-8 sm:p-14 text-center space-y-5 shadow-2xl">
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

      {/* Netflix-style Featured Hero Carousel */}
      {heroCourse && !isFiltering && (
        <section className="relative overflow-hidden rounded-3xl border border-indigo-500/20 bg-[#0a1026] shadow-2xl">
          <AnimatePresence mode="wait">
            <motion.div
              key={heroCourse.id}
              initial={{ opacity: 0.35 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0.35 }}
              transition={{ duration: 0.45 }}
              className="relative min-h-[430px] sm:min-h-[470px] flex items-end"
            >
              <img
                src={heroCourse.coverUrl || heroCourse.thumbnailUrl}
                alt={heroCourse.title}
                className="absolute inset-0 h-full w-full object-cover"
              />
              <div className="absolute inset-0 bg-gradient-to-r from-[#060918] via-[#060918]/85 to-transparent" />
              <div className="absolute inset-0 bg-gradient-to-t from-[#060918] via-transparent to-[#060918]/30" />

              <div className="relative z-10 max-w-2xl p-6 sm:p-10 lg:p-12 space-y-5">
                <div className="inline-flex items-center gap-2 rounded-full border border-violet-400/30 bg-violet-500/15 px-3.5 py-1 text-xs font-semibold text-violet-200 backdrop-blur-md">
                  <Sparkles className="h-3.5 w-3.5 text-violet-300" />
                  Featured Original · {heroCourse.category?.name}
                </div>

                <h1 className="font-display text-3xl sm:text-4xl lg:text-5xl font-extrabold leading-tight text-white">
                  {heroCourse.title}
                </h1>

                <p className="text-sm sm:text-base text-slate-300 leading-relaxed line-clamp-3">
                  {heroCourse.subtitle}
                </p>

                <div className="flex flex-wrap items-center gap-4 text-xs sm:text-sm text-slate-300">
                  <span className="font-semibold text-white">{heroCourse.instructorName}</span>
                  <span>•</span>
                  <span className="flex items-center gap-1">
                    <Clock className="h-4 w-4 text-violet-400" />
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
                    className="learnix-gradient-btn inline-flex items-center gap-2 rounded-xl px-6 py-3 text-sm font-semibold text-white"
                  >
                    <Play className="h-4 w-4 fill-current" />
                    {heroCourse.isEnrolled ? 'Continue Learning' : 'Watch Free Demo'}
                  </Link>
                  <Link
                    to={`/courses/${heroCourse.slug}`}
                    className="glass-panel inline-flex items-center gap-2 rounded-xl px-5 py-3 text-sm font-semibold text-slate-100 hover:border-violet-400/40 transition-colors"
                  >
                    Explore Curriculum
                  </Link>
                </div>
              </div>
            </motion.div>
          </AnimatePresence>

          {/* Carousel Dots */}
          {home.featured.length > 1 && (
            <div className="absolute bottom-5 right-6 z-20 flex items-center gap-2">
              {home.featured.map((c, idx) => (
                <button
                  key={c.id}
                  onClick={() => setHeroIndex(idx)}
                  aria-label={`Slide ${idx + 1}`}
                  className={`h-2 rounded-full transition-all ${
                    idx === heroIndex ? 'w-8 bg-violet-400' : 'w-2 bg-white/30 hover:bg-white/50'
                  }`}
                />
              ))}
            </div>
          )}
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
                  className={`shrink-0 rounded-full px-5 py-2.5 text-sm font-bold transition-all duration-150 ${
                    active
                      ? 'bg-[#5CB4FF] text-[#061021] border border-[#5CB4FF] shadow-[0_0_20px_rgba(92,180,255,0.28)]'
                      : 'bg-[#131D33] text-slate-100 border border-slate-700/75 hover:border-[#5CB4FF]/85 hover:text-white'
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
      ) : (
        <>
          <CourseRow
            title={activeBatch ? `Recently Added · ${activeBatch}` : 'Recently Added'}
            subtitle={
              activeBatch
                ? `Latest published courses for ${activeBatch}`
                : 'Freshly published courses and updated modules'
            }
            courses={home.recentlyAdded}
            showWhenEmpty={Boolean(activeBatch)}
          />

          {(home.platformSections && home.platformSections.length > 0
            ? home.platformSections
            : [
                {
                  slug: 'acs',
                  title: 'Acs',
                  subtitle: 'Structured academic mastery & HSC/Admission tracks',
                  courses: home.premium,
                },
                {
                  slug: 'fahads-tutorial',
                  title: "Fahad's Tutorial",
                  subtitle: 'Concept-first lessons & open demo tracks',
                  courses: home.freeDemo,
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
            courses={home.continueLearning}
          />

          <CourseRow
            title="Popular on Learnix"
            subtitle="Top-rated tracks engineered by industry leaders"
            courses={home.popular}
          />

          {/* Upcoming Exams Strip */}
          {home.upcomingExams.length > 0 && (
            <section className="space-y-4">
              <div className="flex items-end justify-between">
                <div>
                  <h2 className="font-display text-xl sm:text-2xl font-bold text-white">
                    Upcoming Timed Exams & Model Tests
                  </h2>
                  <p className="text-sm text-slate-400 mt-0.5">
                    Distraction-free MCQ assessments with instant analytics & explanations
                  </p>
                </div>
                <Link
                  to="/exams"
                  className="text-sm font-semibold text-violet-300 hover:text-violet-200"
                >
                  All Exams →
                </Link>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
                {home.upcomingExams.slice(0, 3).map((ex) => (
                  <div
                    key={ex.id}
                    className="glass-card rounded-2xl p-5 flex flex-col justify-between hover:border-violet-400/40 transition-colors"
                  >
                    <div>
                      <div className="flex items-center justify-between gap-2 mb-3">
                        <span className="rounded-full bg-indigo-500/20 border border-indigo-400/25 px-2.5 py-0.5 text-[11px] font-semibold text-indigo-200">
                          {ex.examType.replace('_', ' ')}
                        </span>
                        <span className="text-xs text-slate-400 flex items-center gap-1">
                          <Clock className="h-3.5 w-3.5 text-violet-400" />
                          {ex.durationMinutes} min
                        </span>
                      </div>
                      <h3 className="font-display text-base font-bold text-white line-clamp-2">
                        {ex.title}
                      </h3>
                      <p className="mt-1.5 text-xs text-slate-400 line-clamp-2">{ex.description}</p>
                    </div>

                    <div className="mt-4 pt-3.5 border-t border-white/5 flex items-center justify-between">
                      <div className="text-xs text-slate-300 flex items-center gap-3">
                        <span className="flex items-center gap-1">
                          <FileCheck2 className="h-3.5 w-3.5 text-violet-400" />
                          {ex.questionCount} Qs
                        </span>
                        <span className="flex items-center gap-1">
                          <Award className="h-3.5 w-3.5 text-amber-400" />
                          {ex.totalMarks} Marks
                        </span>
                      </div>
                      <Link
                        to={`/exams/${ex.id}/take`}
                        className="rounded-lg bg-violet-600/90 hover:bg-violet-500 px-3 py-1.5 text-xs font-semibold text-white transition-colors"
                      >
                        Start Test
                      </Link>
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}

          <CourseRow
            title="Recommended For You"
            subtitle="Curated based on mastery paths and high completion scores"
            courses={home.recommended}
          />
        </>
      )}
    </div>
  );
};
