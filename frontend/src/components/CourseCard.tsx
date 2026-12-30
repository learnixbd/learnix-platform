import React, { useRef } from 'react';
import { Link } from 'react-router-dom';
import { Clock, BookOpen, Star, Play, Sparkles, CheckCircle2 } from 'lucide-react';
import { formatDuration, resolveApiUrl } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { captureCourseMorphOrigin } from '../lib/courseGateTransition';

export interface CourseCardData {
  id: string;
  slug: string;
  title: string;
  subtitle: string;
  thumbnailUrl: string;
  coverUrl?: string;
  instructorName: string;
  className?: string | null;
  batchName?: string | null;
  totalDurationSec: number;
  totalLessons: number;
  priceCents: number;
  paidPriceCents?: number;
  allowFreeEnrollment?: boolean;
  originalCents?: number | null;
  discountPercent?: number;
  enrollmentCount?: number;
  isPremium: boolean;
  ratingAvg: number;
  ratingCount: number;
  level: string;
  category?: { name: string; slug: string };
  isEnrolled?: boolean;
  enrollmentTier?: string | null;
  progressPercent?: number;
  lastLessonId?: string;
  lastLessonTitle?: string;
  lastWatchedAt?: string;
}

export const CourseCard: React.FC<{
  course: CourseCardData;
  compact?: boolean;
  mini?: boolean;
  smallTitle?: boolean;
  enrolledBanner?: boolean;
  minimalTile?: boolean;
  resumeDirect?: boolean;
}> = ({
  course,
  compact = false,
  mini = false,
  smallTitle = false,
  enrolledBanner = false,
  minimalTile = false,
  resumeDirect = false,
}) => {
  const { user } = useAuth();
  const thumbRef = useRef<HTMLDivElement>(null);
  const thumbSrc = resolveApiUrl(course.thumbnailUrl || course.coverUrl || '');
  // Unauthenticated website visitors animate smoothly into the dedicated Create Account showcase for this course
  const targetHref = !user
    ? `/join/${course.slug}`
    : course.isEnrolled
      ? resumeDirect && course.lastLessonId
        ? `/watch/${course.lastLessonId}`
        : `/courses/${course.slug}`
      : `/enroll/${course.slug}`;
  const linkState = !user ? { course } : undefined;

  const handleCardClick = () => {
    if (!user) {
      captureCourseMorphOrigin(course.slug, thumbRef.current, thumbSrc);
    }
  };

  // 1. Minimal Batch Tile (Courses Page bottom grid: compact card with JUST image + short title, zero prices/clutter)
  if (minimalTile) {
    return (
      <Link
        to={targetHref}
        state={linkState}
        onClick={handleCardClick}
        className="group flex flex-col transition-transform duration-200 hover:-translate-y-0.5"
      >
        <div
          ref={thumbRef}
          data-course-morph-slug={course.slug}
          className="relative aspect-video w-full overflow-hidden rounded-xl border border-white/10 bg-slate-900 shadow-sm"
        >
          <img
            src={thumbSrc}
            alt={course.title}
            loading="lazy"
            decoding="async"
            className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.04]"
          />
          {course.isEnrolled && (
            <span className="absolute right-2 top-2 inline-flex items-center gap-1 rounded-full bg-emerald-600/95 px-2 py-0.5 text-[9.5px] font-bold text-white shadow">
              <CheckCircle2 className="h-2.5 w-2.5" />
              Active
            </span>
          )}
        </div>
        <h3
          title={course.title}
          className="mt-2 px-0.5 font-display text-xs sm:text-[13px] font-bold leading-snug text-white line-clamp-1 group-hover:text-[#1570EF] transition-colors"
        >
          {course.title}
        </h3>
      </Link>
    );
  }

  // 2. Wide Horizontal Enrolled Banner (Courses Page "My Enrolled Courses" horizontal row)
  if (enrolledBanner) {
    return (
      <Link
        to={`/courses/${course.slug}`}
        className="group relative shrink-0 w-[285px] sm:w-[350px] lg:w-[395px] 2xl:w-[445px] min-[2200px]:w-[530px] flex flex-col transition-transform duration-200 hover:-translate-y-0.5"
      >
        <div className="relative aspect-video w-full overflow-hidden rounded-2xl border border-white/10 bg-slate-900 shadow-md">
          <img
            src={thumbSrc}
            alt={course.title}
            loading="lazy"
            decoding="async"
            className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-black/70 via-black/10 to-transparent" />

          <span className="absolute left-3 top-3 inline-flex items-center gap-1 rounded-full bg-emerald-600/95 px-2.5 py-0.5 text-[10px] font-extrabold text-white shadow">
            <CheckCircle2 className="h-3 w-3" />
            Enrolled
          </span>

          <div className="absolute right-3 bottom-3 flex h-9 w-9 items-center justify-center rounded-full bg-[#1570EF] text-white shadow-lg transition-transform duration-200 group-hover:scale-105">
            <Play className="h-4 w-4 fill-current ml-0.5" />
          </div>

          <div className="absolute inset-x-3 bottom-3 pr-12">
            <h3 className="font-display text-sm sm:text-[15px] font-bold leading-snug text-white line-clamp-1 drop-shadow">
              {course.title}
            </h3>
          </div>

          {typeof course.progressPercent === 'number' && course.progressPercent > 0 && (
            <div className="absolute inset-x-0 bottom-0 h-1 bg-black/50">
              <div
                className="h-full bg-emerald-400"
                style={{ width: `${Math.max(5, Math.min(100, course.progressPercent))}%` }}
              />
            </div>
          )}
        </div>
      </Link>
    );
  }

  // 3. Mini Card (Zero price shown)
  if (mini) {
    return (
      <div className="group glass-card relative flex flex-col overflow-hidden rounded-2xl transform-gpu transition-transform duration-200 hover:-translate-y-1">
        <Link to={targetHref} state={linkState} onClick={handleCardClick} className="flex flex-col flex-1">
          <div
            ref={thumbRef}
            data-course-morph-slug={course.slug}
            className="relative aspect-[16/10] w-full overflow-hidden bg-slate-900"
          >
            <img
              src={thumbSrc}
              alt={course.title}
              loading="lazy"
              decoding="async"
              className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-black/55 via-transparent to-black/15" />
            {course.batchName && (
              <span className="absolute right-2 top-2 rounded-full bg-black/65 px-2 py-0.5 text-[9.5px] font-semibold text-white">
                {course.batchName}
              </span>
            )}
          </div>

          <div className="flex flex-1 flex-col p-2.5 sm:p-3">
            <h3 className="font-display text-xs sm:text-[13.5px] font-bold leading-snug text-white line-clamp-1">
              {course.title}
            </h3>
            <p className="mt-0.5 text-[11px] text-slate-400 truncate">{course.instructorName}</p>
          </div>
        </Link>
      </div>
    );
  }

  // 4. Compact Horizontal Row Card (Home Page rows — zero price, zero discount tag)
  if (compact) {
    return (
      <div
        className={`group relative shrink-0 flex flex-col transition-transform duration-200 hover:-translate-y-0.5 ${
          smallTitle
            ? 'w-[235px] sm:w-[265px] lg:w-[285px] 2xl:w-[325px] min-[2200px]:w-[395px]'
            : 'w-[300px] sm:w-[390px] lg:w-[440px] 2xl:w-[495px] min-[2200px]:w-[590px]'
        }`}
      >
        <Link to={targetHref} state={linkState} onClick={handleCardClick} className="flex flex-col flex-1">
          <div
            ref={thumbRef}
            data-course-morph-slug={course.slug}
            className="relative aspect-video w-full overflow-hidden rounded-2xl border border-white/10 bg-slate-900 shadow-lg"
          >
            <img
              src={thumbSrc}
              alt={course.title}
              loading="lazy"
              decoding="async"
              className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
            />
            {course.isEnrolled && (
              <span className="absolute left-2.5 top-2.5 inline-flex items-center gap-1 rounded-full bg-emerald-600/95 px-2.5 py-0.5 text-[10px] font-extrabold text-white shadow">
                <CheckCircle2 className="h-3 w-3" />
                Enrolled
              </span>
            )}
            <div className="absolute right-3 bottom-3 flex h-10 w-10 items-center justify-center rounded-full bg-violet-600/95 text-white opacity-0 shadow-lg transition-all duration-200 group-hover:opacity-100">
              <Play className="h-4 w-4 fill-current ml-0.5" />
            </div>
          </div>

          <div className="pt-2.5 px-0.5 space-y-1">
            <h3
              className={`font-display font-bold leading-snug text-white line-clamp-1 ${
                smallTitle ? 'text-[13px] sm:text-sm' : 'text-[15px] sm:text-base'
              }`}
            >
              {course.title}
            </h3>
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400">
              <span className="rounded bg-white/10 px-1.5 py-0.5 text-[11px] font-bold text-slate-200">
                {course.batchName || course.className || course.level}
              </span>
              <span>{course.totalLessons} lessons</span>
              {course.totalDurationSec > 0 && (
                <>
                  <span>·</span>
                  <span>{formatDuration(course.totalDurationSec)}</span>
                </>
              )}
              {course.instructorName && (
                <>
                  <span>·</span>
                  <span className="truncate">{course.instructorName}</span>
                </>
              )}
            </div>
          </div>
        </Link>
      </div>
    );
  }

  // 5. Standard Full Card (Search results — zero price shown)
  return (
    <div className="group glass-card relative flex w-full flex-col overflow-hidden rounded-2xl transform-gpu transition-transform duration-200 hover:-translate-y-1">
      <Link to={targetHref} state={linkState} onClick={handleCardClick} className="flex flex-col flex-1">
        <div
          ref={thumbRef}
          data-course-morph-slug={course.slug}
          className="relative aspect-video w-full overflow-hidden bg-slate-900"
        >
          <img
            src={thumbSrc}
            alt={course.title}
            loading="lazy"
            decoding="async"
            className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-black/60 via-transparent to-black/15" />

          <div className="absolute left-3 top-3 flex items-center gap-2">
            <span className="inline-flex items-center gap-1 rounded-full bg-gradient-to-r from-indigo-600/95 to-violet-600/95 px-2.5 py-0.5 text-[11px] font-semibold text-white shadow">
              <Sparkles className="h-3 w-3" />
              {course.category?.name || 'Course'}
            </span>
            {(course.batchName || course.level) && (
              <span className="rounded-full bg-black/60 px-2 py-0.5 text-[11px] font-medium text-white">
                {course.batchName || course.level}
              </span>
            )}
          </div>

          <div className="absolute right-3 bottom-3 flex h-9 w-9 items-center justify-center rounded-full bg-violet-600 text-white opacity-0 shadow-lg transition-all duration-200 group-hover:opacity-100">
            <Play className="h-4 w-4 fill-current ml-0.5" />
          </div>
        </div>

        <div className="flex flex-1 flex-col p-4">
          <div className="flex items-center justify-between text-xs text-violet-300 mb-1.5">
            <span className="truncate font-medium">{course.instructorName}</span>
            <span className="flex items-center gap-1 text-amber-400 font-semibold shrink-0">
              <Star className="h-3.5 w-3.5 fill-amber-400 text-amber-400" />
              {course.ratingAvg.toFixed(1)}
            </span>
          </div>

          <h3 className="font-display text-[15px] font-bold leading-snug text-white line-clamp-2">
            {course.title}
          </h3>

          <div className="mt-auto pt-3 flex items-center justify-between text-xs text-slate-400">
            <div className="flex items-center gap-3">
              {course.totalDurationSec > 0 && (
                <span className="flex items-center gap-1">
                  <Clock className="h-3.5 w-3.5 text-indigo-400" />
                  {formatDuration(course.totalDurationSec)}
                </span>
              )}
              <span className="flex items-center gap-1">
                <BookOpen className="h-3.5 w-3.5 text-violet-400" />
                {course.totalLessons} lessons
              </span>
            </div>

            <span className="font-semibold text-violet-300">
              {course.isEnrolled ? 'Continue →' : 'Start →'}
            </span>
          </div>
        </div>
      </Link>
    </div>
  );
};
