import React from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Clock, BookOpen, Star, Play, Sparkles, ArrowRight } from 'lucide-react';
import { formatDuration, formatPrice, resolveApiUrl } from '../lib/api';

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
  enrollmentTier?: 'FREE_ADS' | 'FREE_TRIAL_7D' | 'PAID_AD_FREE' | null;
  adsEnabled?: boolean;
  trialActive?: boolean;
  progressPercent?: number;
}

export const CourseCard: React.FC<{
  course: CourseCardData;
  compact?: boolean;
  mini?: boolean;
  smallTitle?: boolean;
}> = ({ course, compact = false, mini = false, smallTitle = false }) => {
  const navigate = useNavigate();
  const thumbSrc = resolveApiUrl(course.thumbnailUrl || course.coverUrl || '');
  const resolvedPaidCents = course.paidPriceCents || course.priceCents || 49900;
  const resolvedOrigCents =
    course.originalCents && course.originalCents > resolvedPaidCents
      ? course.originalCents
      : Math.max(resolvedPaidCents + 10000, Math.ceil((resolvedPaidCents * 1.65) / 5000) * 5000);
  const discountPct =
    course.discountPercent && course.discountPercent > 0
      ? course.discountPercent
      : Math.max(1, Math.min(95, Math.round(((resolvedOrigCents - resolvedPaidCents) / resolvedOrigCents) * 100)));

  if (mini) {
    return (
      <div className="group glass-card relative flex flex-col overflow-hidden rounded-2xl transform-gpu transition-transform duration-200 hover:-translate-y-1">
        <Link to={`/courses/${course.slug}`} className="flex flex-col flex-1">
          <div className="relative aspect-[16/10] w-full overflow-hidden bg-slate-900">
            <img
              src={thumbSrc}
              alt={course.title}
              loading="lazy"
              className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-black/60 via-transparent to-black/15" />
            <div className="absolute left-2 top-2 flex items-center gap-1">
              <span className="inline-flex items-center gap-0.5 rounded-full bg-gradient-to-r from-indigo-600 to-violet-600 px-2 py-0.5 text-[10px] font-bold text-white shadow">
                <Sparkles className="h-2.5 w-2.5" />
                {course.category?.name || 'Premium'}
              </span>
            </div>
            {course.batchName && (
              <span className="absolute right-2 top-2 rounded-full bg-black/65 px-2 py-0.5 text-[9.5px] font-semibold text-white">
                {course.batchName}
              </span>
            )}
          </div>

          <div className="flex flex-1 flex-col p-2.5 sm:p-3">
            <h3 className="font-display text-xs sm:text-[13.5px] font-bold leading-snug text-white line-clamp-2">
              {course.title}
            </h3>
            <p className="mt-0.5 text-[11px] text-slate-400 truncate">
              {course.instructorName}
            </p>
            <div className="mt-1.5 flex items-center gap-2 text-[10.5px] text-slate-400">
              <span className="flex items-center gap-1">
                <BookOpen className="h-3 w-3 text-violet-400" />
                {course.totalLessons} lessons
              </span>
              {course.totalDurationSec > 0 && (
                <span className="flex items-center gap-1 truncate">
                  <Clock className="h-3 w-3 text-indigo-400" />
                  {formatDuration(course.totalDurationSec)}
                </span>
              )}
            </div>

            {course.isEnrolled && (
              <div className="mt-2">
                <div className="h-1 w-full overflow-hidden rounded-full bg-slate-800">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-indigo-500 to-violet-500"
                    style={{ width: `${Math.max(6, Math.min(100, course.progressPercent || 0))}%` }}
                  />
                </div>
              </div>
            )}

            <div className="mt-auto pt-2.5 flex items-center justify-between gap-1.5 border-t border-white/5">
              <div className="flex flex-col leading-tight">
                {course.isEnrolled ? (
                  <span className="font-display text-xs sm:text-sm font-extrabold text-white">
                    {course.trialActive
                      ? '7-Day Trial'
                      : course.adsEnabled
                      ? 'Free Plan'
                      : 'Ad-Free'}
                  </span>
                ) : (
                  <div className="flex items-baseline gap-1.5 flex-wrap">
                    <span className="font-display text-xs sm:text-sm font-extrabold text-white">
                      {formatPrice(resolvedPaidCents)}
                    </span>
                    <span className="text-[10px] text-slate-400 line-through">
                      {formatPrice(resolvedOrigCents)}
                    </span>
                    <span className="rounded bg-emerald-500/20 px-1 py-0.5 text-[9px] font-extrabold text-emerald-400">
                      -{discountPct}%
                    </span>
                  </div>
                )}
                {!course.isEnrolled && (
                  <span className="text-[9.5px] font-bold text-emerald-400">or ৳0 Free w/ Ads</span>
                )}
              </div>

              {course.isEnrolled ? (
                <span className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1 text-[10.5px] font-bold text-white">
                  <Play className="h-2.5 w-2.5 fill-current" />
                  Watch
                </span>
              ) : (
                <button
                  type="button"
                  onClick={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    navigate(`/enroll/${course.slug}`);
                  }}
                  className="learnix-gradient-btn inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[10.5px] font-bold text-white"
                >
                  Enroll
                  <ArrowRight className="h-2.5 w-2.5" />
                </button>
              )}
            </div>
          </div>
        </Link>
      </div>
    );
  }

  if (compact) {
    return (
      <div
        className={`group relative shrink-0 flex flex-col transition-transform duration-200 hover:-translate-y-0.5 ${
          smallTitle ? 'w-[245px] sm:w-[275px] lg:w-[295px]' : 'w-[310px] sm:w-[400px] lg:w-[450px]'
        }`}
      >
        <Link to={`/courses/${course.slug}`} className="flex flex-col flex-1">
          <div className="relative aspect-video w-full overflow-hidden rounded-2xl border border-white/10 bg-slate-900 shadow-lg">
            <img
              src={thumbSrc}
              alt={course.title}
              loading="lazy"
              className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
            />
            {!course.isEnrolled && (
              <span className="absolute left-2.5 top-2.5 rounded-full bg-gradient-to-r from-rose-600 to-orange-500 px-2.5 py-0.5 text-[10px] font-extrabold text-white shadow">
                {discountPct}% OFF
              </span>
            )}
            <div className="absolute right-3 bottom-3 flex h-10 w-10 items-center justify-center rounded-full bg-violet-600/95 text-white opacity-0 shadow-lg transition-all duration-200 group-hover:opacity-100">
              <Play className="h-4 w-4 fill-current ml-0.5" />
            </div>
          </div>

          <div className="pt-3 px-0.5 space-y-1">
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
            <div className="flex items-center gap-2 pt-0.5">
              {course.isEnrolled ? (
                <span className="inline-flex items-center rounded-md bg-emerald-500/15 px-2 py-0.5 text-[11px] font-bold text-emerald-400">
                  {course.trialActive ? '7-Day Trial Active' : course.adsEnabled ? 'Enrolled · Free' : 'Enrolled · Ad-Free'}
                </span>
              ) : (
                <>
                  <span className="font-display text-sm font-extrabold text-white">
                    {formatPrice(resolvedPaidCents)}
                  </span>
                  <span className="text-xs text-slate-400 line-through">
                    {formatPrice(resolvedOrigCents)}
                  </span>
                  <span className="text-[10.5px] font-bold text-emerald-400">or ৳0 w/ Ads</span>
                </>
              )}
            </div>
          </div>
        </Link>
      </div>
    );
  }

  return (
    <div
      className="group glass-card relative flex w-full flex-col overflow-hidden rounded-2xl transform-gpu transition-transform duration-200 hover:-translate-y-1"
    >
      <Link to={`/courses/${course.slug}`} className="flex flex-col flex-1">
        {/* Thumbnail */}
        <div className="relative aspect-video w-full overflow-hidden bg-slate-900">
          <img
            src={thumbSrc}
            alt={course.title}
            loading="lazy"
            className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-black/65 via-transparent to-black/20" />

          {/* Badges */}
          <div className="absolute left-3 top-3 flex items-center gap-2">
            {course.isPremium ? (
              <span className="inline-flex items-center gap-1 rounded-full bg-gradient-to-r from-indigo-600/95 to-violet-600/95 px-2.5 py-0.5 text-[11px] font-semibold text-white shadow">
                <Sparkles className="h-3 w-3" />
                Premium
              </span>
            ) : (
              <span className="inline-flex items-center rounded-full bg-emerald-600 px-2.5 py-0.5 text-[11px] font-semibold text-white">
                Free
              </span>
            )}
            <span className="rounded-full bg-black/60 px-2 py-0.5 text-[11px] font-medium text-white">
              {course.batchName || course.level}
            </span>
          </div>

          {/* Hover play pill */}
          <div className="absolute right-3 bottom-3 flex h-9 w-9 items-center justify-center rounded-full bg-violet-600 text-white opacity-0 shadow-lg transition-all duration-200 group-hover:opacity-100">
            <Play className="h-4 w-4 fill-current ml-0.5" />
          </div>
        </div>

        {/* Content */}
        <div className="flex flex-1 flex-col p-4">
          <div className="flex items-center justify-between text-xs text-violet-300 mb-1.5">
            <span className="truncate font-medium">{course.category?.name || 'Learnix Track'}</span>
            <span className="flex items-center gap-1 text-amber-400 font-semibold shrink-0">
              <Star className="h-3.5 w-3.5 fill-amber-400 text-amber-400" />
              {course.ratingAvg.toFixed(1)}
            </span>
          </div>

          <h3 className="font-display text-[15px] font-bold leading-snug text-white line-clamp-2">
            {course.title}
          </h3>

          <p className="mt-1 text-xs text-slate-400 truncate">{course.instructorName}</p>

          <div className="mt-3 flex items-center gap-3 text-xs text-slate-400">
            <span className="flex items-center gap-1">
              <Clock className="h-3.5 w-3.5 text-indigo-400" />
              {formatDuration(course.totalDurationSec)}
            </span>
            <span className="flex items-center gap-1">
              <BookOpen className="h-3.5 w-3.5 text-violet-400" />
              {course.totalLessons} lessons
            </span>
          </div>

          {course.isEnrolled && (
            <div className="mt-3.5">
              <div className="flex justify-between text-[11px] mb-1">
                <span className="text-violet-300 font-medium">Progress</span>
                <span className="text-slate-300 font-semibold">{Math.round(course.progressPercent || 0)}%</span>
              </div>
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-indigo-500 via-violet-500 to-blue-400"
                  style={{ width: `${Math.min(100, course.progressPercent || 0)}%` }}
                />
              </div>
            </div>
          )}

          <div className="mt-auto pt-3.5 flex items-center justify-between border-t border-white/5">
            <div className="flex items-baseline gap-2 flex-wrap">
              <span className="font-display text-base font-bold text-white">
                {course.isEnrolled
                  ? course.adsEnabled
                    ? 'Enrolled (Free)'
                    : 'Enrolled (Ad-Free)'
                  : formatPrice(resolvedPaidCents)}
              </span>
              {!course.isEnrolled && (
                <>
                  <span className="text-xs text-slate-400 line-through">
                    {formatPrice(resolvedOrigCents)}
                  </span>
                  <span className="rounded-md bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-bold text-emerald-400">
                    -{discountPct}% · Free Option
                  </span>
                </>
              )}
            </div>
            <span className="text-xs font-semibold text-violet-300">
              {course.isEnrolled ? 'Resume →' : 'Enroll →'}
            </span>
          </div>
        </div>
      </Link>
    </div>
  );
};
