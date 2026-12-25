import React, { useEffect, useMemo, useState } from 'react';
import { Search, BookOpen, GraduationCap, Sparkles, CheckCircle2 } from 'lucide-react';
import { apiFetch } from '../lib/api';
import { CourseCard, CourseCardData } from '../components/CourseCard';
import { useAuth, AcademicProfile } from '../context/AuthContext';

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
  const studentBatch = useMemo(
    () => resolveStudentAcademicBatch(user?.academicProfile, user?.bio) || 'SSC 27',
    [user?.academicProfile, user?.bio]
  );

  const [enrolledCourses, setEnrolledCourses] = useState<CourseCardData[]>([]);
  const [batchCourses, setBatchCourses] = useState<CourseCardData[]>([]);
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState('');

  useEffect(() => {
    let active = true;
    setLoading(true);

    const batchParams = new URLSearchParams();
    if (studentBatch) batchParams.set('batch', studentBatch);
    if (query.trim()) batchParams.set('q', query.trim());

    const enrolledParams = new URLSearchParams();
    enrolledParams.set('enrolled', 'true');
    if (query.trim()) enrolledParams.set('q', query.trim());

    Promise.all([
      apiFetch<{ courses: CourseCardData[] }>(`/courses?${enrolledParams.toString()}`).catch(() => ({
        courses: [],
      })),
      apiFetch<{ courses: CourseCardData[] }>(`/courses?${batchParams.toString()}`).catch(() => ({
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
  }, [studentBatch, query]);

  return (
    <div className="mx-auto max-w-7xl px-4 py-6 sm:px-6 lg:px-8 space-y-7 pb-20">
      {/* Clean Personalized Header (No "All" tabs) */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="inline-flex items-center gap-1.5 rounded-full bg-indigo-600 px-3 py-1 text-xs font-bold text-white shadow-sm">
            <GraduationCap className="h-3.5 w-3.5" />
            <span>{studentBatch}</span>
          </div>
          <h1 className="mt-2 font-display text-2xl sm:text-3xl font-extrabold tracking-tight text-white">
            My Class &amp; Premium Courses
          </h1>
          <p className="mt-0.5 text-xs sm:text-sm text-slate-400">
            Tailored exclusively to your {studentBatch} academic profile
          </p>
        </div>

        <div className="relative w-full sm:w-72">
          <Search className="absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={`Search ${studentBatch} courses...`}
            className="w-full rounded-xl border border-slate-700/70 bg-[#11192E] py-2.5 pl-10 pr-4 text-xs sm:text-sm text-white placeholder-slate-400 outline-none focus:border-indigo-500"
          />
        </div>
      </div>

      {loading ? (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 sm:gap-4">
          {[1, 2, 3, 4, 5, 6, 7, 8].map((n) => (
            <div key={n} className="h-56 rounded-2xl skeleton-shimmer" />
          ))}
        </div>
      ) : (
        <div className="space-y-8">
          {/* Section 1: Student's Enrolled / Active Courses — Prominent & Eye-Catching */}
          {enrolledCourses.length > 0 && (
            <section className="relative overflow-hidden rounded-3xl border border-emerald-500/30 bg-gradient-to-br from-emerald-500/10 via-indigo-500/5 to-transparent p-4 sm:p-6 space-y-4 shadow-lg">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-gradient-to-br from-emerald-500 to-teal-600 text-white shadow-md shadow-emerald-600/25">
                    <CheckCircle2 className="h-5 w-5" />
                  </div>
                  <div>
                    <h2 className="font-display text-2xl sm:text-3xl font-black tracking-tight text-white">
                      My Enrolled Courses
                    </h2>
                    <p className="text-xs font-semibold text-emerald-400">
                      Jump straight back into your active classes &amp; notes
                    </p>
                  </div>
                </div>
                <span className="rounded-full bg-emerald-600 px-3.5 py-1 text-xs font-extrabold text-white shadow-sm">
                  {enrolledCourses.length} Active
                </span>
              </div>

              <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
                {enrolledCourses.map((course) => (
                  <CourseCard key={`enrolled-${course.id}`} course={course} />
                ))}
              </div>
            </section>
          )}

          {/* Section 2: Premium Courses strictly for the Student's Profile Class/Batch (Wide Cards) */}
          <section className="space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <Sparkles className="h-5 w-5 text-violet-500" />
                <h2 className="font-display text-xl sm:text-2xl font-extrabold text-white">
                  Premium Courses · {studentBatch}
                </h2>
                <span className="rounded-full bg-indigo-600 px-2.5 py-0.5 text-xs font-bold text-white">
                  {batchCourses.length}
                </span>
              </div>
            </div>

            {batchCourses.length === 0 ? (
              <div className="glass-card flex flex-col items-center justify-center rounded-2xl py-14 text-center px-4">
                <BookOpen className="h-9 w-9 text-indigo-500" />
                <h3 className="mt-3 text-base font-bold text-white">
                  No courses published for {studentBatch} yet
                </h3>
                <p className="mt-1 text-xs sm:text-sm text-slate-400 max-w-md">
                  New premium courses for your {studentBatch} profile will appear here automatically once published.
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3">
                {batchCourses.map((course) => (
                  <CourseCard key={course.id} course={course} />
                ))}
              </div>
            )}
          </section>
        </div>
      )}
    </div>
  );
};
