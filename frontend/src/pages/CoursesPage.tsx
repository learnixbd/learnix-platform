import React, { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Search, SlidersHorizontal, BookOpen } from 'lucide-react';
import { apiFetch } from '../lib/api';
import { CourseCard, CourseCardData } from '../components/CourseCard';

interface CategoryItem {
  id: string;
  name: string;
  slug: string;
}

export const CoursesPage: React.FC = () => {
  const [searchParams, setSearchParams] = useSearchParams();
  const [courses, setCourses] = useState<CourseCardData[]>([]);
  const [categories, setCategories] = useState<CategoryItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedCategory, setSelectedCategory] = useState(searchParams.get('category') || '');
  const [priceFilter, setPriceFilter] = useState<'all' | 'free' | 'premium'>('all');
  const [query, setQuery] = useState(searchParams.get('q') || '');

  useEffect(() => {
    setQuery(searchParams.get('q') || '');
    setSelectedCategory(searchParams.get('category') || '');
  }, [searchParams]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    const params = new URLSearchParams();
    if (query.trim()) params.set('q', query.trim());
    if (selectedCategory) params.set('category', selectedCategory);
    if (priceFilter === 'free') params.set('free', 'true');
    if (priceFilter === 'premium') params.set('free', 'false');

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
  }, [query, selectedCategory, priceFilter]);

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
          <h1 className="font-display text-3xl font-bold text-white">Courses</h1>
          <p className="mt-1 text-sm text-slate-400">
            Explore structured video courses, free previews, and full masterclasses.
          </p>
        </div>

        <form onSubmit={handleSearchSubmit} className="relative w-full md:w-80">
          <Search className="absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search courses..."
            className="w-full rounded-xl border border-indigo-500/20 bg-[#0d1430] py-2.5 pl-10 pr-4 text-sm text-white placeholder-slate-400 outline-none focus:border-violet-400/60"
          />
        </form>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={() => setSelectedCategory('')}
            className={`rounded-full px-4 py-1.5 text-xs font-semibold transition-colors ${
              selectedCategory === ''
                ? 'bg-indigo-500 text-white'
                : 'border border-indigo-500/20 bg-[#0d1430] text-slate-300 hover:text-white'
            }`}
          >
            All Categories
          </button>
          {categories.map((cat) => (
            <button
              key={cat.id}
              onClick={() => setSelectedCategory(cat.slug)}
              className={`rounded-full px-4 py-1.5 text-xs font-semibold transition-colors ${
                selectedCategory === cat.slug
                  ? 'bg-indigo-500 text-white'
                  : 'border border-indigo-500/20 bg-[#0d1430] text-slate-300 hover:text-white'
              }`}
            >
              {cat.name}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-1.5 rounded-xl border border-indigo-500/20 bg-[#0d1430] p-1">
          <SlidersHorizontal className="ml-2 h-3.5 w-3.5 text-slate-400" />
          {(['all', 'free', 'premium'] as const).map((tier) => (
            <button
              key={tier}
              onClick={() => setPriceFilter(tier)}
              className={`rounded-lg px-3 py-1 text-xs font-semibold capitalize transition-colors ${
                priceFilter === tier
                  ? 'bg-indigo-500/25 text-violet-200'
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
        <div className="flex flex-col items-center justify-center rounded-2xl border border-indigo-500/15 bg-[#0b1026] py-16 text-center">
          <BookOpen className="h-10 w-10 text-indigo-400/70" />
          <h3 className="mt-4 text-lg font-semibold text-white">No courses found</h3>
          <p className="mt-1 text-sm text-slate-400">
            Try adjusting your search or clearing the category filter.
          </p>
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
