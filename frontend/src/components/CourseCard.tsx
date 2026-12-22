import React from 'react';
import { Link } from 'react-router-dom';
import { motion } from 'framer-motion';
import { Clock, BookOpen, Star, Play, Sparkles } from 'lucide-react';
import { formatDuration, formatPrice } from '../lib/api';

export interface CourseCardData {
  id: string;
  slug: string;
  title: string;
  subtitle: string;
  thumbnailUrl: string;
  coverUrl?: string;
  instructorName: string;
  totalDurationSec: number;
  totalLessons: number;
  priceCents: number;
  originalCents?: number | null;
  isPremium: boolean;
  ratingAvg: number;
  ratingCount: number;
  level: string;
  category?: { name: string; slug: string };
  isEnrolled?: boolean;
  progressPercent?: number;
}

export const CourseCard: React.FC<{ course: CourseCardData; compact?: boolean }> = ({
  course,
  compact = false,
}) => {
  return (
    <motion.div
      whileHover={{ y: -5 }}
      transition={{ duration: 0.22, ease: 'easeOut' }}
      className={`group glass-card relative flex flex-col overflow-hidden rounded-2xl ${
        compact ? 'w-[295px] shrink-0' : 'w-full'
      }`}
    >
      <Link to={`/courses/${course.slug}`} className="flex flex-col flex-1">
        {/* Thumbnail */}
        <div className="relative aspect-video w-full overflow-hidden bg-[#0c1229]">
          <img
            src={course.thumbnailUrl}
            alt={course.title}
            loading="lazy"
            className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-105"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-[#090e24] via-transparent to-black/25" />

          {/* Badges */}
          <div className="absolute left-3 top-3 flex items-center gap-2">
            {course.isPremium ? (
              <span className="inline-flex items-center gap-1 rounded-full bg-gradient-to-r from-indigo-600/95 to-violet-600/95 px-2.5 py-0.5 text-[11px] font-semibold text-white shadow-lg">
                <Sparkles className="h-3 w-3" />
                Premium
              </span>
            ) : (
              <span className="inline-flex items-center rounded-full bg-emerald-500/90 px-2.5 py-0.5 text-[11px] font-semibold text-slate-950">
                Free
              </span>
            )}
            <span className="rounded-full bg-black/55 backdrop-blur-md px-2 py-0.5 text-[11px] font-medium text-slate-200">
              {course.level}
            </span>
          </div>

          {/* Hover play pill */}
          <div className="absolute right-3 bottom-3 flex h-9 w-9 items-center justify-center rounded-full bg-violet-600/90 text-white opacity-0 shadow-lg transition-all duration-200 group-hover:opacity-100 group-hover:scale-105">
            <Play className="h-4 w-4 fill-current ml-0.5" />
          </div>
        </div>

        {/* Content */}
        <div className="flex flex-1 flex-col p-4">
          <div className="flex items-center justify-between text-xs text-violet-300 mb-1.5">
            <span className="truncate font-medium">{course.category?.name || 'Learnix Track'}</span>
            <span className="flex items-center gap-1 text-amber-300 font-semibold shrink-0">
              <Star className="h-3.5 w-3.5 fill-amber-400 text-amber-400" />
              {course.ratingAvg.toFixed(1)}
            </span>
          </div>

          <h3 className="font-display text-[15px] font-bold leading-snug text-white line-clamp-2 group-hover:text-violet-200 transition-colors">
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

          {/* Progress indicator if enrolled */}
          {course.isEnrolled && (
            <div className="mt-3.5">
              <div className="flex justify-between text-[11px] mb-1">
                <span className="text-violet-300 font-medium">Progress</span>
                <span className="text-slate-300 font-semibold">{Math.round(course.progressPercent || 0)}%</span>
              </div>
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-indigo-500 via-violet-500 to-blue-400 transition-all duration-500"
                  style={{ width: `${Math.min(100, course.progressPercent || 0)}%` }}
                />
              </div>
            </div>
          )}

          <div className="mt-auto pt-3.5 flex items-center justify-between border-t border-white/5">
            <div className="flex items-baseline gap-2">
              <span className="font-display text-base font-bold text-white">
                {course.isEnrolled ? 'Enrolled' : formatPrice(course.priceCents)}
              </span>
              {!course.isEnrolled && course.originalCents && course.originalCents > course.priceCents && (
                <span className="text-xs text-slate-500 line-through">
                  {formatPrice(course.originalCents)}
                </span>
              )}
            </div>
            <span className="text-xs font-semibold text-violet-300 group-hover:text-violet-200">
              {course.isEnrolled ? 'Resume →' : 'View →'}
            </span>
          </div>
        </div>
      </Link>
    </motion.div>
  );
};
