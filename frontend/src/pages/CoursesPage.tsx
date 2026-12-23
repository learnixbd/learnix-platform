import React, { useEffect, useState, useMemo } from 'react';
import { useSearchParams, Link } from 'react-router-dom';
import { Search, SlidersHorizontal, BookOpen, GraduationCap, ShoppingBag, Layers } from 'lucide-react';
import { apiFetch } from '../lib/api';
import { CourseCard, CourseCardData } from '../components/CourseCard';
import { useAuth, AcademicProfile } from '../context/AuthContext';

interface CategoryItem {
  id: string;
  name: string;
  slug: string;
}

export const COURSE_BATCH_PILLS = [
  { key: '', label: 'All' },
  { key: 'Admission', label: 'Admission' },
  { key: 'HSC 28', label: 'HSC 28' },
  { key: 'HSC 27', label: 'HSC 27' },
  { key: 'SSC 27', label: 'SSC 27' },
  { key: 'SSC 28', label: 'SSC 28' },
  { key: 'Class 9', label: 'Class 9' },
  { key: 'Class 8', label: 'Class 8' },
  { key: 'Class 7', label: 'Class 7' },
  { key: 'Class 6', label: 'Class 6' },
];

export function resolveStudentAcademicBatch(profile?: AcademicProfile | null): string {
  if (!profile) return '';
  const combined = `${profile.batch || ''} ${profile.level || ''} ${profile.stream || ''}`.toLowerCase();
  if (combined.includes('admission')) return 'Admission';
  if (combined.includes('hsc') && (combined.includes('28') || combined.includes('2028'))) return 'HSC 28';
  if (combined.includes('hsc') && (combined.includes('27') || combined.includes('2027'))) return 'HSC 27';
  if (combined.includes('ssc') && (combined.includes('27') || combined.includes('2027'))) return 'SSC 27';
  if (combined.includes('ssc') && (combined.includes('28') || combined.includes('2028'))) return 'SSC 28';
  if (combined.includes('class 9') || combined.includes('class9') || combined.includes('নবম')) return 'Class 9';
  if (combined.includes('class 8') || combined.includes('class8') || combined.includes('অষ্টম')) return 'Class 8';
  if (combined.includes('class 7') || combined.includes('class7') || combined.includes('সপ্তম')) return 'Class 7';
  if (combined.includes('class 6') || combined.includes('class6') || combined.includes('ষষ্ঠ')) return 'Class 6';
  if (profile.batch) return profile.batch;
  if (profile.level) return profile.level;
  if (profile.stream) return profile.stream;
  return '';
}

export const CoursesPage: React.FC = () => {
  const { user } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const studentBatch = useMemo(() => resolveStudentAcademicBatch(user?.academicProfile), [user?.academicProfile]);
  const [courses, setCourses] = useState<CourseCardData[]>([]);
  const [categories, setCategories] = useState<CategoryItem[]>([]);
  const [loading, setLoading] = useState(true);
  const initialUrlBatch = searchParams.get('batch') || '';
  const [viewMode, setViewMode] = useState<'my-class' | 'purchased' | 'all'>(() =>
    initialUrlBatch ? 'all' : 'my-class'
  );
  const [selectedBatch, setSelectedBatch] = useState(initialUrlBatch);
  const [selectedCategory, setSelectedCategory] = useState(searchParams.get('category') || '');
  const [priceFilter, setPriceFilter] = useState<'all' | 'free' | 'premium'>('all');
  const [query, setQuery] = useState(searchParams.get('q') || '');

  useEffect(() => {
    setQuery(searchParams.get('q') || '');
    setSelectedCategory(searchParams.get('category') || '');
    const urlBatch = searchParams.get('batch') || '';
    setSelectedBatch(urlBatch);
    if (urlBatch) setViewMode('all');
  }, [searchParams]);

  const effectiveBatch =
    viewMode === 'my-class' && studentBatch
      ? studentBatch
      : viewMode === 'all'
      ? selectedBatch
      : '';

  useEffect(() => {
    let active = true;
    setLoading(true);
    const params = new URLSearchParams();
    if (query.trim()) params.set('q', query.trim());
    if (effectiveBatch) params.set('batch', effectiveBatch);
    if (selectedCategory) params.set('category', selectedCategory);
    if (viewMode === 'purchased') params.set('enrolled', 'true');
    if (priceFilter === 'free') params.set('tier', 'free');
    if (priceFilter === 'premium') params.set('tier', 'premium');

    Promise.all([
      apiFetch<{ courses: CourseCardData[] }>(`/courses?${params.toString()}`),
      categories.length === 0
        ? apiFetch<{ categories: CategoryItem[] }>('/courses/home').catch(() => ({ categories: [] }))
        : Promise.resolve({ categories }),
    ])
      .then(([courseRes, homeRes]) => {
        if (!active) return;
        setCourses(courseRes.courses || []);
        if (categories.length === 0 && homeRes.categories) {
          setCategories(homeRes.categories);
        }
      })
      .catch(() => {
        if (active) setCourses([]);
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [query, effectiveBatch, selectedCategory, priceFilter, viewMode]);

  const handleBatchSelect = (batchKey: string) => {
    setViewMode('all');
    setSelectedBatch(batchKey);
    const next = new URLSearchParams(searchParams);
    if (batchKey) next.set('batch', batchKey);
    else next.delete('batch');
    setSearchParams(next, { replace: true });
  };

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const next = new URLSearchParams(searchParams);
    if (query.trim()) next.set('q', query.trim());
    else next.delete('q');
    setSearchParams(next);
  };

  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8 space-y-6">
      <div className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
        <div>
          <h1 className="font-display text-3xl sm:text-4xl font-extrabold tracking-tight text-white">
            {viewMode === 'purchased'
              ? 'My Purchased Courses'
              : viewMode === 'my-class' && studentBatch
              ? `${studentBatch} Courses`
              : 'All Courses'}
          </h1>
          <p className="mt-1 text-sm text-slate-400">
            {viewMode === 'purchased'
              ? 'All courses you have purchased and unlocked for HD streaming.'
              : viewMode === 'my-class' && studentBatch
              ? `Showing courses from all platforms (Acs, Fahad's Tutorial, Redwan's Method, Hulkenistain, 10MS & Udvas) for your academic class (${studentBatch}).`
              : 'Select your batch or class to explore structured courses across all platforms.'}
          </p>
        </div>

        <form onSubmit={handleSearchSubmit} className="relative w-full md:w-80">
          <Search className="absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search courses..."
            className="w-full rounded-xl border border-slate-700/70 bg-[#11192E] py-2.5 pl-10 pr-4 text-sm text-white placeholder-slate-400 outline-none focus:border-[#5CB4FF]/70"
          />
        </form>
      </div>

      {/* Primary View Switch: My Class Courses | Purchased Courses | All Courses */}
      <div className="flex flex-wrap items-center gap-2.5">
        <button
          type="button"
          onClick={() => setViewMode('my-class')}
          className={`inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-xs sm:text-sm font-bold transition-all ${
            viewMode === 'my-class'
              ? 'bg-gradient-to-r from-indigo-600 to-violet-600 text-white shadow-lg shadow-indigo-600/25'
              : 'border border-slate-700/70 bg-[#11192E] text-slate-300 hover:text-white'
          }`}
        >
          <GraduationCap className="h-4 w-4" />
          {studentBatch ? `My Class (${studentBatch})` : 'My Academic Courses'}
        </button>

        <button
          type="button"
          onClick={() => setViewMode('purchased')}
          className={`inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-xs sm:text-sm font-bold transition-all ${
            viewMode === 'purchased'
              ? 'bg-gradient-to-r from-emerald-600 to-teal-600 text-white shadow-lg shadow-emerald-600/25'
              : 'border border-slate-700/70 bg-[#11192E] text-slate-300 hover:text-white'
          }`}
        >
          <ShoppingBag className="h-4 w-4" />
          My Purchased
        </button>

        <button
          type="button"
          onClick={() => setViewMode('all')}
          className={`inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-xs sm:text-sm font-bold transition-all ${
            viewMode === 'all'
              ? 'bg-[#5CB4FF] text-[#061021] shadow-lg shadow-sky-500/25'
              : 'border border-slate-700/70 bg-[#11192E] text-slate-300 hover:text-white'
          }`}
        >
          <Layers className="h-4 w-4" />
          Explore All Batches
        </button>
      </div>

      {/* Horizontal Scrollable Batch / Class Pills (visible in Explore All Batches mode) */}
      {viewMode === 'all' && (
        <div className="relative">
          <div className="no-scrollbar flex items-center gap-2.5 overflow-x-auto pb-1">
            {COURSE_BATCH_PILLS.map((pill) => {
              const active = selectedBatch === pill.key;
              return (
                <button
                  key={pill.label}
                  type="button"
                  onClick={() => handleBatchSelect(pill.key)}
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
      )}

      {/* Secondary Filters: Categories & Tier */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          {categories.length > 0 && (
            <>
              <button
                onClick={() => setSelectedCategory('')}
                className={`rounded-full px-3.5 py-1.5 text-xs font-semibold transition-colors ${
                  selectedCategory === ''
                    ? 'bg-indigo-500/25 text-sky-200 border border-sky-400/40'
                    : 'border border-slate-700/60 bg-[#0d1430] text-slate-300 hover:text-white'
                }`}
              >
                All Subjects
              </button>
              {categories.map((cat) => (
                <button
                  key={cat.id}
                  onClick={() => setSelectedCategory(cat.slug)}
                  className={`rounded-full px-3.5 py-1.5 text-xs font-semibold transition-colors ${
                    selectedCategory === cat.slug
                      ? 'bg-indigo-500/25 text-sky-200 border border-sky-400/40'
                      : 'border border-slate-700/60 bg-[#0d1430] text-slate-300 hover:text-white'
                  }`}
                >
                  {cat.name}
                </button>
              ))}
            </>
          )}
        </div>

        <div className="flex items-center gap-1.5 rounded-xl border border-slate-700/70 bg-[#0d1430] p-1">
          <SlidersHorizontal className="ml-2 h-3.5 w-3.5 text-slate-400" />
          {(['all', 'free', 'premium'] as const).map((tier) => (
            <button
              key={tier}
              onClick={() => setPriceFilter(tier)}
              className={`rounded-lg px-3 py-1 text-xs font-semibold capitalize transition-colors ${
                priceFilter === tier
                  ? 'bg-[#5CB4FF]/20 text-[#8FD0FF]'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              {tier}
            </button>
          ))}
        </div>
      </div>

      {loading ? (
        <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3">
          {[1, 2, 3, 4, 5, 6].map((n) => (
            <div
              key={n}
              className="h-72 animate-pulse rounded-2xl border border-indigo-500/10 bg-[#0d1430]/70"
            />
          ))}
        </div>
      ) : courses.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-2xl border border-slate-700/60 bg-[#0b1026] py-16 text-center px-4">
          <BookOpen className="h-10 w-10 text-[#5CB4FF]/70" />
          <h3 className="mt-4 text-lg font-semibold text-white">
            {viewMode === 'purchased' ? 'No purchased courses yet' : 'No courses found'}
          </h3>
          <p className="mt-1 text-sm text-slate-400 max-w-md">
            {viewMode === 'purchased'
              ? !user
                ? 'Sign in to view your purchased and enrolled courses.'
                : 'You have not purchased any course yet. All courses are currently ৳0 — click Buy Now on any course for instant unlock.'
              : effectiveBatch
              ? `No courses available for ${effectiveBatch} right now.`
              : 'Try adjusting your search or clearing the filter.'}
          </p>
          <div className="mt-4 flex flex-wrap items-center justify-center gap-2.5">
            {viewMode === 'purchased' && !user ? (
              <Link
                to="/auth"
                className="rounded-full bg-[#5CB4FF] px-5 py-2 text-xs font-bold text-[#061021]"
              >
                Sign In
              </Link>
            ) : (
              <button
                type="button"
                onClick={() => {
                  setViewMode('all');
                  handleBatchSelect('');
                }}
                className="rounded-full bg-[#5CB4FF] px-5 py-2 text-xs font-bold text-[#061021]"
              >
                Explore All Courses
              </button>
            )}
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3">
          {courses.map((course) => (
            <CourseCard key={course.id} course={course} />
          ))}
        </div>
      )}
    </div>
  );
};
