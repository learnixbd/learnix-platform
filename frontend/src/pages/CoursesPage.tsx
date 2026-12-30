import React, { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  Search,
  BookOpen,
  GraduationCap,
  CheckCircle2,
} from 'lucide-react';
import { fetchWithClientEdgeCache, peekClientEdgeCache } from '../lib/edgeCache';
import { CourseCard, CourseCardData } from '../components/CourseCard';
import { CreatorsSection } from '../components/CreatorsSection';
import { HoverScrollRow } from '../components/HoverScrollRow';
import { useAuth, AcademicProfile } from '../context/AuthContext';
import { useLearnixTheme } from '../lib/theme';
import { usePlatformConfig } from '../lib/platformConfig';

export const COURSE_BATCH_PILLS = [
  { key: '', label: 'All' },
  { key: 'Admission', label: 'Admission' },
  { key: 'HSC 28', label: 'HSC 28' },
  { key: 'HSC 27', label: 'HSC 27' },
  { key: 'SSC 27', label: 'SSC 27' },
  { key: 'SSC 26', label: 'SSC 26' },
  { key: 'SSC 28', label: 'SSC 28' },
  { key: 'Class 9', label: 'Class 9' },
  { key: 'Class 8', label: 'Class 8' },
  { key: 'Class 7', label: 'Class 7' },
  { key: 'Class 6', label: 'Class 6' },
];

function normalizeProfileBatchString(raw: string): string {
  const bnDigits = '০১২৩৪৫৬৭৮৯';
  let s = raw;
  for (let i = 0; i < bnDigits.length; i++) {
    s = s.split(bnDigits[i]).join(String(i));
  }
  return s
    .replace(/এসএসসি|দাখিল/g, ' ssc ')
    .replace(/এইচএসসি|আলিম/g, ' hsc ')
    .replace(/অ্যাডমিশন|ভর্তি/g, ' admission ')
    .replace(/নবম/g, ' class 9 ')
    .replace(/অষ্টম/g, ' class 8 ')
    .replace(/সপ্তম/g, ' class 7 ')
    .replace(/ষষ্ঠ/g, ' class 6 ')
    .replace(/পঞ্চম/g, ' class 5 ')
    .replace(/ক্লাস/g, ' class ')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

export function resolveStudentAcademicBatch(
  profile?: AcademicProfile | null,
  bio?: string | null
): string {
  let bioBatch = '';
  if (bio) {
    try {
      const parsed = JSON.parse(bio);
      if (parsed && typeof parsed.batch === 'string') {
        bioBatch = parsed.batch;
      }
    } catch {
      // ignore non-json bio
    }
  }

  const combined = normalizeProfileBatchString(
    `${profile?.batch || ''} ${profile?.level || ''} ${profile?.stream || ''} ${bioBatch}`
  );
  if (!combined) return '';

  if (combined.includes('admission')) return 'Admission';
  if ((combined.includes('hsc') || combined.includes('alim')) && (combined.includes('28') || combined.includes('2028'))) {
    return 'HSC 28';
  }
  if ((combined.includes('hsc') || combined.includes('alim')) && (combined.includes('27') || combined.includes('2027'))) {
    return 'HSC 27';
  }
  if ((combined.includes('hsc') || combined.includes('alim')) && (combined.includes('26') || combined.includes('2026'))) {
    return 'HSC 26';
  }
  if ((combined.includes('ssc') || combined.includes('dakhil')) && (combined.includes('28') || combined.includes('2028'))) {
    return 'SSC 28';
  }
  if ((combined.includes('ssc') || combined.includes('dakhil')) && (combined.includes('27') || combined.includes('2027'))) {
    return 'SSC 27';
  }
  if ((combined.includes('ssc') || combined.includes('dakhil')) && (combined.includes('26') || combined.includes('2026'))) {
    return 'SSC 26';
  }
  if (combined.includes('class 9')) return 'Class 9';
  if (combined.includes('class 8')) return 'Class 8';
  if (combined.includes('class 7')) return 'Class 7';
  if (combined.includes('class 6')) return 'Class 6';
  if (combined.includes('class 5')) return 'Class 5';
  if (combined.includes('hsc')) return 'HSC 27';
  if (combined.includes('ssc')) return 'SSC 27';

  return profile?.batch || profile?.level || '';
}

export const CoursesPage: React.FC = () => {
  const { user } = useAuth();
  const [theme] = useLearnixTheme();
  const { config: platformCfg } = usePlatformConfig();
  const isDark = theme === 'dark';
  const [searchParams, setSearchParams] = useSearchParams();
  const urlQuery = searchParams.get('q') || '';

  const profileBatch = useMemo(
    () => (user ? resolveStudentAcademicBatch(user.academicProfile, user.bio) || 'SSC 27' : ''),
    [user]
  );
  const [guestBatch, setGuestBatch] = useState<string>('');
  const effectiveBatch = user ? profileBatch : guestBatch;

  const userScope = user?.id || 'guest';
  const defaultBatchEndpoint = useMemo(() => {
    const p = new URLSearchParams();
    if (effectiveBatch) p.set('batch', effectiveBatch);
    if (urlQuery.trim()) p.set('q', urlQuery.trim());
    return `/courses?${p.toString()}`;
  }, [effectiveBatch, urlQuery]);

  const [enrolledCourses, setEnrolledCourses] = useState<CourseCardData[]>(
    () =>
      (user
        ? peekClientEdgeCache<{ courses: CourseCardData[] }>(
            '/courses?enrolled=true',
            userScope
          )?.courses
        : []) || []
  );
  const [batchCourses, setBatchCourses] = useState<CourseCardData[]>(
    () =>
      peekClientEdgeCache<{ courses: CourseCardData[] }>(defaultBatchEndpoint, userScope)
        ?.courses || []
  );
  const [loading, setLoading] = useState<boolean>(
    () => !peekClientEdgeCache<{ courses: CourseCardData[] }>(defaultBatchEndpoint, userScope)
  );
  const [query, setQuery] = useState(urlQuery);

  useEffect(() => {
    setQuery(urlQuery);
  }, [urlQuery]);

  useEffect(() => {
    let active = true;

    const batchParams = new URLSearchParams();
    if (effectiveBatch) batchParams.set('batch', effectiveBatch);
    if (query.trim()) batchParams.set('q', query.trim());
    const batchEp = `/courses?${batchParams.toString()}`;

    const cachedBatch = peekClientEdgeCache<{ courses: CourseCardData[] }>(batchEp, userScope);
    if (cachedBatch) {
      setBatchCourses(cachedBatch.courses || []);
      setLoading(false);
    } else {
      setLoading(true);
    }

    const enrolledPromise = user
      ? (() => {
          const enrolledParams = new URLSearchParams();
          enrolledParams.set('enrolled', 'true');
          if (query.trim()) enrolledParams.set('q', query.trim());
          const enrolledEp = `/courses?${enrolledParams.toString()}`;
          return fetchWithClientEdgeCache<{ courses: CourseCardData[] }>(enrolledEp, {
            scope: userScope,
            ttlMs: 30_000,
            onRevalidated: (fresh) => {
              if (active) setEnrolledCourses(fresh.courses || []);
            },
          }).catch(() => ({ courses: [] }));
        })()
      : Promise.resolve({ courses: [] as CourseCardData[] });

    Promise.all([
      enrolledPromise,
      fetchWithClientEdgeCache<{ courses: CourseCardData[] }>(batchEp, {
        scope: userScope,
        ttlMs: 35_000,
        onRevalidated: (fresh) => {
          if (active) setBatchCourses(fresh.courses || []);
        },
      }).catch(() => ({
        courses: [],
      })),
    ])
      .then(([enrolledRes, batchRes]) => {
        if (!active) return;
        setEnrolledCourses(enrolledRes.courses || []);
        setBatchCourses(batchRes.courses || []);
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [user, userScope, effectiveBatch, query]);

  const handleQueryChange = (val: string) => {
    setQuery(val);
    const next = new URLSearchParams(searchParams);
    if (val.trim()) next.set('q', val);
    else next.delete('q');
    setSearchParams(next, { replace: true });
  };

  return (
    <div className="lx-wide-shell py-5 space-y-6 pb-20">
      {/* Compact Top Bar: Profile Batch Pill (Logged-in) OR All Batch Filter Pills (Guest Visitor) + Search */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        {user ? (
          <div className="inline-flex items-center gap-1.5 rounded-full border border-indigo-500/25 bg-indigo-500/10 px-3 py-1 text-xs font-bold text-indigo-300">
            <GraduationCap className="h-3.5 w-3.5 text-[#1570EF]" />
            <span>{profileBatch}</span>
          </div>
        ) : (
          <div className="no-scrollbar flex items-center gap-2 overflow-x-auto max-w-full sm:max-w-[68%] pb-0.5">
            {(platformCfg.batchFilterPills && platformCfg.batchFilterPills.length > 0
              ? platformCfg.batchFilterPills.map((lbl) => ({
                  key: lbl.toLowerCase() === 'all' ? '' : lbl,
                  label: lbl,
                }))
              : COURSE_BATCH_PILLS
            ).map((pill) => {
              const active = guestBatch === pill.key;
              return (
                <button
                  key={pill.label}
                  type="button"
                  onClick={() => setGuestBatch(pill.key)}
                  className={`shrink-0 rounded-xl px-3.5 py-1.5 text-xs font-bold transition-all cursor-pointer ${
                    active
                      ? isDark
                        ? 'bg-white text-slate-950 shadow-sm'
                        : 'bg-slate-900 text-white shadow-sm'
                      : isDark
                        ? 'border border-white/10 bg-[#151822] text-slate-200 hover:bg-[#1e2332]'
                        : 'border border-slate-200 bg-slate-100 text-slate-700 hover:bg-slate-200'
                  }`}
                >
                  {pill.label}
                </button>
              );
            })}
          </div>
        )}

        <div className="relative w-full sm:w-64">
          <Search className="absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={query}
            onChange={(e) => handleQueryChange(e.target.value)}
            placeholder={`Search ${effectiveBatch || 'all'} courses...`}
            className="w-full rounded-xl border border-slate-700/70 bg-[#11192E] py-2 pl-9 pr-3.5 text-xs text-white placeholder-slate-400 outline-none focus:border-[#1570EF]"
          />
        </div>
      </div>

      {loading ? (
        <div className="space-y-6">
          <div className="flex gap-4 overflow-hidden">
            {[1, 2, 3].map((n) => (
              <div key={n} className="h-44 w-80 shrink-0 rounded-2xl skeleton-shimmer" />
            ))}
          </div>
          <div className="grid grid-cols-2 gap-3.5 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 2xl:grid-cols-6 min-[2100px]:grid-cols-7 min-[2800px]:grid-cols-8">
            {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((n) => (
              <div key={n} className="aspect-video rounded-xl skeleton-shimmer" />
            ))}
          </div>
        </div>
      ) : (
        <div className="space-y-7">
          {/* Section 1: My Enrolled Courses — Refined title + Wide 16:9 Banners scrolling right */}
          {enrolledCourses.length > 0 && (
            <section className="space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <span className="flex h-6 w-6 items-center justify-center rounded-lg bg-emerald-500/15 text-emerald-500">
                    <CheckCircle2 className="h-4 w-4" />
                  </span>
                  <h2 className="font-display text-base sm:text-lg font-bold tracking-tight text-white">
                    My Enrolled Courses
                  </h2>
                  <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 text-[11px] font-bold text-emerald-500">
                    {enrolledCourses.length}
                  </span>
                </div>
              </div>

              <HoverScrollRow
                className="no-scrollbar flex gap-4 overflow-x-auto pb-1.5 snap-x"
                scrollStep={410}
                arrowTopClass="top-1/2"
              >
                {enrolledCourses.map((course) => (
                  <div key={`enrolled-${course.id}`} className="snap-start">
                    <CourseCard course={course} enrolledBanner />
                  </div>
                ))}
              </HoverScrollRow>
            </section>
          )}

          {/* Section 2: Student's Batch Courses (or All/Filtered Courses for Guests) — Compact grid with JUST Image & Short Title */}
          <section className="space-y-3.5">
            <div className="flex items-center gap-2">
              <h2 className="font-display text-base sm:text-lg font-bold tracking-tight text-white">
                {effectiveBatch ? `${effectiveBatch} Courses` : 'All Courses'}
              </h2>
              <span className="rounded-full bg-white/10 px-2 py-0.5 text-[11px] font-semibold text-slate-300">
                {batchCourses.length}
              </span>
            </div>

            {batchCourses.length === 0 ? (
              <div className="glass-card flex flex-col items-center justify-center rounded-2xl py-12 text-center px-4">
                <BookOpen className="h-8 w-8 text-indigo-500" />
                <h3 className="mt-2.5 text-sm font-bold text-white">
                  No courses published{effectiveBatch ? ` for ${effectiveBatch}` : ''} yet
                </h3>
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-3.5 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 2xl:grid-cols-6 min-[2100px]:grid-cols-7 min-[2800px]:grid-cols-8 sm:gap-4 2xl:gap-5">
                {batchCourses.map((course) => (
                  <CourseCard key={course.id} course={course} minimalTile />
                ))}
              </div>
            )}
          </section>
        </div>
      )}
      {/* Section 3: Creators & Teachers Showcase (Click to open all courses under that creator) */}
      <CreatorsSection />
    </div>
  );
};
