import React, { useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Share2, CheckCircle2 } from 'lucide-react';
import { formatDuration, resolveApiUrl } from '../lib/api';
import { fetchWithClientEdgeCache, peekClientEdgeCache } from '../lib/edgeCache';
import { CourseCardData } from '../components/CourseCard';
import { captureCourseMorphOrigin } from '../lib/courseGateTransition';
import { CreatorAvatarGraphic } from '../components/CreatorsSection';
import { useAuth } from '../context/AuthContext';
import { useLearnixTheme } from '../lib/theme';

interface CreatorDetailPayload {
  creator: {
    slug: string;
    name: string;
    subtitle?: string | null;
    bio?: string | null;
    kind: 'CREATOR' | 'TEACHER';
    avatarUrl?: string | null;
    badgeBg?: string;
    accentColor?: string;
    courseCount: number;
    totalLessons: number;
    batches: string[];
  };
  courses: CourseCardData[];
}

function resolveCardBatchTag(course: CourseCardData): string {
  const raw = (course.batchName || course.className || '').trim();
  if (raw) {
    return raw
      .replace(/\b(SSC|HSC)[\s'-]*20(\d{2})\b/i, (_, p1, p2) => `${p1.toUpperCase()} ${p2}`)
      .replace(/\b(SSC|HSC)[\s'-]*(\d{2})\b/i, (_, p1, p2) => `${p1.toUpperCase()} ${p2}`)
      .toUpperCase();
  }
  const m = course.title.match(/\b(HSC|SSC)[\s'-]*(?:20)?(\d{2})\b/i);
  if (m) return `${m[1].toUpperCase()} ${m[2]}`;
  const cm = course.title.match(/\bClass[\s-]*(\d{1,2})\b/i);
  if (cm) return `CLASS ${cm[1]}`;
  if (/admission/i.test(course.title)) return 'ADMISSION';
  return (course.level || 'ACADEMIC').toUpperCase();
}

export const CreatorDetailsPage: React.FC = () => {
  const { creatorSlug } = useParams<{ creatorSlug: string }>();
  const { user } = useAuth();
  const [theme] = useLearnixTheme();
  const isDark = theme === 'dark';

  const userScope = user?.id || 'guest';
  const endpoint = creatorSlug ? `/courses/creators/${encodeURIComponent(creatorSlug)}` : '';
  const [data, setData] = useState<CreatorDetailPayload | null>(() =>
    endpoint ? peekClientEdgeCache<CreatorDetailPayload>(endpoint, userScope) : null
  );
  const [loading, setLoading] = useState<boolean>(() => !data);
  const [selectedBatch, setSelectedBatch] = useState<string>('ALL');
  const [copiedNotice, setCopiedNotice] = useState(false);

  useEffect(() => {
    if (!creatorSlug || !endpoint) return;
    let active = true;
    const cached = peekClientEdgeCache<CreatorDetailPayload>(endpoint, userScope);
    if (cached) {
      setData(cached);
      setLoading(false);
    } else {
      setLoading(true);
    }
    setSelectedBatch('ALL');

    fetchWithClientEdgeCache<CreatorDetailPayload>(endpoint, {
      scope: userScope,
      ttlMs: 35_000,
      onRevalidated: (fresh) => {
        if (active) setData(fresh);
      },
    })
      .then((res) => {
        if (active) setData(res);
      })
      .catch(console.error)
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [creatorSlug, endpoint, userScope]);

  const filteredCourses = useMemo(() => {
    if (!data?.courses) return [];
    if (selectedBatch === 'ALL') return data.courses;
    return data.courses.filter(
      (c) => resolveCardBatchTag(c).toUpperCase() === selectedBatch.toUpperCase()
    );
  }, [data?.courses, selectedBatch]);

  const handleShare = async () => {
    const shareUrl = window.location.href;
    const shareTitle = data?.creator?.name
      ? `${data.creator.name} Courses on Learnix`
      : 'Learnix Creator Courses';

    if (navigator.share) {
      try {
        await navigator.share({ title: shareTitle, url: shareUrl });
        return;
      } catch {
        // Fallback to clipboard copy
      }
    }

    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopiedNotice(true);
      window.setTimeout(() => setCopiedNotice(false), 2200);
    } catch {
      // ignore clipboard restrictions
    }
  };

  if (loading || !data) {
    return (
      <div className="lx-wide-shell py-10 space-y-8">
        <div className="flex items-center gap-6">
          <div className="h-28 w-28 sm:h-32 sm:w-32 rounded-full skeleton-shimmer shrink-0" />
          <div className="space-y-3">
            <div className="h-8 w-56 rounded-xl skeleton-shimmer" />
            <div className="h-4 w-36 rounded-lg skeleton-shimmer" />
            <div className="h-9 w-24 rounded-lg skeleton-shimmer" />
          </div>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5 min-[2100px]:grid-cols-6 min-[2800px]:grid-cols-7 gap-5 2xl:gap-6">
          {[1, 2, 3, 4].map((n) => (
            <div key={n} className="aspect-video rounded-xl skeleton-shimmer" />
          ))}
        </div>
      </div>
    );
  }

  const { creator } = data;

  return (
    <div className="lx-wide-shell py-8 pb-24 space-y-8">
      {/* Creator Header (Matches Reference Image 2: Large Round Avatar + Name + Course/Lesson Count + Share Button) */}
      <div className="flex flex-wrap items-center gap-5 sm:gap-7">
        <div className="group shrink-0">
          <CreatorAvatarGraphic
            slug={creator.slug}
            name={creator.name}
            kind={creator.kind}
            avatarUrl={creator.avatarUrl}
            badgeBg={creator.badgeBg}
            accentColor={creator.accentColor}
            sizeClass="h-24 w-24 sm:h-32 sm:w-32"
          />
        </div>

        <div className="space-y-2.5">
          <h1
            className={`font-display text-2xl sm:text-4xl font-extrabold tracking-tight ${
              isDark ? 'text-white' : 'text-slate-900'
            }`}
          >
            {creator.name}
          </h1>

          {creator.subtitle && (
            <p className={`text-xs sm:text-sm font-semibold ${isDark ? 'text-sky-300' : 'text-[#1570EF]'}`}>
              {creator.subtitle}
            </p>
          )}

          <p className={`text-sm font-medium ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
            {creator.courseCount} {creator.courseCount === 1 ? 'course' : 'courses'}
            {' · '}
            {creator.totalLessons} {creator.totalLessons === 1 ? 'lesson' : 'lessons'}
          </p>

          {creator.bio && (
            <p className={`max-w-xl text-xs sm:text-sm leading-relaxed ${isDark ? 'text-slate-300' : 'text-slate-600'}`}>
              {creator.bio}
            </p>
          )}

          <div className="pt-0.5">
            <button
              type="button"
              onClick={handleShare}
              className={`inline-flex items-center gap-2 rounded-lg border px-4 py-2 text-xs sm:text-sm font-semibold transition-colors cursor-pointer ${
                isDark
                  ? 'border-white/10 bg-[#1e2330] text-slate-100 hover:bg-[#2a3142]'
                  : 'border-slate-200 bg-slate-100 text-slate-800 hover:bg-slate-200'
              }`}
            >
              <Share2 className="h-3.5 w-3.5" />
              <span>{copiedNotice ? 'Copied link' : 'Share'}</span>
            </button>
          </div>
        </div>
      </div>

      {/* Batch Filter Pills ("All batches" + dynamic batches under this creator) */}
      <div className="no-scrollbar flex items-center gap-2.5 overflow-x-auto pb-1">
        <button
          type="button"
          onClick={() => setSelectedBatch('ALL')}
          className={`shrink-0 rounded-lg px-4 py-2 text-xs sm:text-sm font-bold transition-all cursor-pointer ${
            selectedBatch === 'ALL'
              ? isDark
                ? 'bg-white text-slate-950 shadow-sm'
                : 'bg-slate-900 text-white shadow-sm'
              : isDark
                ? 'border border-white/10 bg-[#151822] text-slate-200 hover:bg-[#1e2332]'
                : 'border border-slate-200 bg-slate-100 text-slate-700 hover:bg-slate-200'
          }`}
        >
          All batches
        </button>

        {creator.batches.map((b) => {
          const active = selectedBatch.toUpperCase() === b.toUpperCase();
          return (
            <button
              key={b}
              type="button"
              onClick={() => setSelectedBatch(b)}
              className={`shrink-0 rounded-lg px-4 py-2 text-xs sm:text-sm font-bold transition-all cursor-pointer ${
                active
                  ? isDark
                    ? 'bg-white text-slate-950 shadow-sm'
                    : 'bg-slate-900 text-white shadow-sm'
                  : isDark
                    ? 'border border-white/10 bg-[#151822] text-slate-200 hover:bg-[#1e2332]'
                    : 'border border-slate-200 bg-slate-100 text-slate-700 hover:bg-slate-200'
              }`}
            >
              {b}
            </button>
          );
        })}
      </div>

      {/* Courses Grid under this Creator / Teacher */}
      {filteredCourses.length > 0 ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5 min-[2100px]:grid-cols-6 min-[2800px]:grid-cols-7 gap-5 2xl:gap-6">
          {filteredCourses.map((course) => {
            const thumbSrc = resolveApiUrl(course.thumbnailUrl || course.coverUrl || '');
            const targetHref = !user
              ? `/join/${course.slug}`
              : course.isEnrolled
                ? `/courses/${course.slug}`
                : `/enroll/${course.slug}`;
            const batchTag = resolveCardBatchTag(course);

            return (
              <Link
                key={course.id}
                to={targetHref}
                state={!user ? { course } : undefined}
                onClick={(e) => {
                  if (!user) {
                    const box = e.currentTarget.querySelector<HTMLElement>(
                      '[data-course-morph-slug]'
                    );
                    captureCourseMorphOrigin(
                      course.slug,
                      box,
                      thumbSrc,
                      course.isEnrolled ? undefined : 'Updated'
                    );
                  }
                }}
                className="group flex flex-col transition-transform duration-200 hover:-translate-y-0.5"
              >
                <div
                  data-course-morph-slug={course.slug}
                  className="relative aspect-video w-full overflow-hidden rounded-xl border border-white/10 bg-slate-900 shadow-sm"
                >
                  <img
                    src={thumbSrc}
                    alt={course.title}
                    loading="lazy"
                    className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
                  />

                  {course.isEnrolled ? (
                    <span
                      className="absolute right-2.5 top-2.5 inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[10px] font-bold shadow"
                      style={{ backgroundColor: '#059669', color: '#FFFFFF' }}
                    >
                      <CheckCircle2 className="h-3 w-3" />
                      Purchased
                    </span>
                  ) : (
                    <span
                      className="absolute bottom-2.5 left-1/2 -translate-x-1/2 rounded-md px-2.5 py-0.5 text-[11px] font-bold shadow-md"
                      style={{ backgroundColor: '#14B8A6', color: '#042F2E' }}
                    >
                      Updated
                    </span>
                  )}
                </div>

                <h3
                  className={`mt-2.5 font-display text-sm sm:text-[15px] font-bold leading-snug line-clamp-1 transition-colors ${
                    isDark
                      ? 'text-white group-hover:text-sky-400'
                      : 'text-slate-900 group-hover:text-[#1570EF]'
                  }`}
                >
                  {course.title}
                </h3>

                <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs">
                  <span
                    className={`rounded px-1.5 py-0.5 text-[10px] font-extrabold tracking-wide ${
                      isDark ? 'bg-white/10 text-slate-200' : 'bg-slate-200/80 text-slate-800'
                    }`}
                  >
                    {batchTag}
                  </span>

                  <span className={isDark ? 'text-slate-400' : 'text-slate-500'}>
                    {course.totalLessons} lessons
                  </span>

                  {course.totalDurationSec > 0 && (
                    <>
                      <span className={isDark ? 'text-slate-600' : 'text-slate-400'}>·</span>
                      <span className={isDark ? 'text-slate-400' : 'text-slate-500'}>
                        {formatDuration(course.totalDurationSec)}
                      </span>
                    </>
                  )}
                </div>
              </Link>
            );
          })}
        </div>
      ) : (
        <div
          className={`rounded-2xl border px-6 py-12 text-center ${
            isDark
              ? 'border-white/10 bg-[#111626] text-slate-300'
              : 'border-slate-200 bg-slate-50 text-slate-600'
          }`}
        >
          <p className="font-display text-base font-bold">
            No published courses found under {creator.name} yet.
          </p>
          <p className="mt-1 text-xs opacity-75">
            New courses added to {creator.name} will automatically appear on this page.
          </p>
        </div>
      )}
    </div>
  );
};
