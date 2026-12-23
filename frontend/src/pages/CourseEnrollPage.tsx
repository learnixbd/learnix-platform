import React, { useEffect, useState } from 'react';
import { useNavigate, useParams, Link } from 'react-router-dom';
import {
  ArrowLeft,
  BookOpen,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  FileText,
  Award,
  Play,
  Sparkles,
  Tag,
  Zap,
} from 'lucide-react';
import { apiFetch, formatDuration, formatPrice, resolveApiUrl } from '../lib/api';
import { useAuth } from '../context/AuthContext';

interface EnrollCourseDetail {
  id: string;
  slug: string;
  title: string;
  subtitle: string;
  description: string;
  thumbnailUrl: string;
  coverUrl: string;
  instructorName: string;
  instructorTitle: string;
  category: { name: string; slug: string };
  className?: string | null;
  batchName?: string | null;
  level: string;
  priceCents: number;
  originalCents: number | null;
  totalDurationSec: number;
  totalLessons: number;
  isEnrolled: boolean;
  chapters: Array<{
    id: string;
    lessons: Array<{ id: string; canWatch: boolean }>;
  }>;
}

export const CourseEnrollPage: React.FC = () => {
  const { slug } = useParams<{ slug: string }>();
  const navigate = useNavigate();
  const { user } = useAuth();

  const [course, setCourse] = useState<EnrollCourseDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [couponOpen, setCouponOpen] = useState(false);
  const [couponInput, setCouponInput] = useState('');
  const [couponApplying, setCouponApplying] = useState(false);
  const [couponResult, setCouponResult] = useState<{
    code: string;
    discountCents: number;
    finalCents: number;
  } | null>(null);
  const [couponError, setCouponError] = useState('');
  const [enrolling, setEnrolling] = useState(false);
  const [enrollError, setEnrollError] = useState('');
  const [enrollSuccess, setEnrollSuccess] = useState(false);

  useEffect(() => {
    if (!slug) return;
    let active = true;
    setLoading(true);
    apiFetch<{ course: EnrollCourseDetail }>(`/courses/${slug}`)
      .then((res) => {
        if (!active) return;
        setCourse(res.course);
      })
      .catch(() => {
        if (active) navigate('/courses', { replace: true });
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [slug, navigate]);

  const handleApplyCoupon = async () => {
    if (!course || !couponInput.trim()) return;
    if (!user) {
      navigate('/auth');
      return;
    }
    setCouponApplying(true);
    setCouponError('');
    try {
      const res = await apiFetch<{
        code: string;
        discountCents: number;
        finalCents: number;
      }>('/coupons/validate', {
        method: 'POST',
        body: JSON.stringify({ courseId: course.id, code: couponInput.trim() }),
      });
      setCouponResult(res);
    } catch (err) {
      setCouponResult(null);
      setCouponError(err instanceof Error ? err.message : 'Invalid coupon code');
    } finally {
      setCouponApplying(false);
    }
  };

  const handleDirectEnroll = async () => {
    if (!course) return;
    if (!user) {
      navigate('/auth');
      return;
    }
    if (course.isEnrolled) {
      navigate(`/courses/${course.slug}`);
      return;
    }

    setEnrolling(true);
    setEnrollError('');
    try {
      await apiFetch('/coupons/checkout', {
        method: 'POST',
        body: JSON.stringify({
          courseId: course.id,
          couponCode: couponResult?.code || undefined,
        }),
      });
      setEnrollSuccess(true);
      setTimeout(() => {
        navigate(`/courses/${course.slug}`, { replace: true });
      }, 1150);
    } catch (err) {
      setEnrollError(err instanceof Error ? err.message : 'Could not complete enrollment');
      setEnrolling(false);
    }
  };

  if (loading || !course) {
    return (
      <div className="mx-auto max-w-4xl px-4 py-10 space-y-5">
        <div className="h-10 w-40 rounded-xl skeleton-shimmer" />
        <div className="grid grid-cols-1 md:grid-cols-5 gap-6">
          <div className="md:col-span-3 h-80 rounded-3xl skeleton-shimmer" />
          <div className="md:col-span-2 h-80 rounded-3xl skeleton-shimmer" />
        </div>
      </div>
    );
  }

  const effectivePrice = couponResult ? couponResult.finalCents : course.priceCents;
  const isZeroPrice = course.priceCents <= 0;

  return (
    <div className="mx-auto max-w-4xl px-4 py-6 sm:px-6 lg:px-8 pb-24 animate-learnix-pop">
      {/* Top Navigation */}
      <div className="flex items-center justify-between mb-6">
        <button
          type="button"
          onClick={() => navigate(-1)}
          className="glass-panel inline-flex items-center gap-2 rounded-xl px-3.5 py-2 text-xs sm:text-sm font-semibold text-white hover:border-indigo-500/40"
        >
          <ArrowLeft className="h-4 w-4" />
          <span>Back</span>
        </button>

        <span className="inline-flex items-center gap-1.5 rounded-full bg-indigo-600 px-3 py-1 text-[11px] font-bold text-white shadow-sm">
          <Sparkles className="h-3 w-3" />
          Instant Enrollment
        </span>
      </div>

      {enrollSuccess ? (
        <div className="glass-card rounded-3xl p-8 sm:p-12 text-center space-y-4 animate-learnix-pop">
          <div className="mx-auto flex h-20 w-20 items-center justify-center rounded-full bg-emerald-600 text-white shadow-lg shadow-emerald-600/30">
            <CheckCircle2 className="h-11 w-11" />
          </div>
          <h1 className="font-display text-2xl sm:text-3xl font-extrabold text-white">
            Enrollment Confirmed!
          </h1>
          <p className="text-sm text-slate-400 max-w-md mx-auto">
            <span className="font-semibold text-white">{course.title}</span> is now unlocked on your
            account. Redirecting you to your classes...
          </p>
          <div className="pt-2">
            <Link
              to={`/courses/${course.slug}`}
              className="learnix-gradient-btn inline-flex items-center gap-2 rounded-xl px-6 py-3 text-sm font-bold text-white"
            >
              <Play className="h-4 w-4 fill-current" />
              Start Learning Now
            </Link>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-12 gap-6 items-start">
          {/* Left: Course Showcase & Unlocked Benefits */}
          <div className="md:col-span-7 glass-card rounded-3xl overflow-hidden">
            <div className="dark-hero relative aspect-[16/9] w-full bg-slate-900">
              <img
                src={resolveApiUrl(course.coverUrl || course.thumbnailUrl)}
                alt={course.title}
                className="h-full w-full object-cover"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/35 to-transparent" />
              <div className="absolute left-4 top-4 flex flex-wrap items-center gap-2">
                <span className="rounded-full bg-indigo-600 px-3 py-1 text-[11px] font-bold text-white shadow">
                  {course.category?.name || 'Premium'}
                </span>
                {course.batchName && (
                  <span className="rounded-full bg-emerald-600 px-3 py-1 text-[11px] font-bold text-white shadow">
                    {course.batchName}
                  </span>
                )}
              </div>
              <div className="absolute inset-x-4 bottom-4">
                <h1 className="font-display text-xl sm:text-2xl font-extrabold text-white leading-snug">
                  {course.title}
                </h1>
                <p className="mt-1 text-xs sm:text-sm text-slate-200">
                  By {course.instructorName}
                  {course.instructorTitle ? ` · ${course.instructorTitle}` : ''}
                </p>
              </div>
            </div>

            <div className="p-5 sm:p-6 space-y-5">
              <div className="flex flex-wrap items-center gap-4 text-xs sm:text-sm text-slate-300">
                <span className="flex items-center gap-1.5 font-medium">
                  <BookOpen className="h-4 w-4 text-violet-500" />
                  {course.totalLessons} HD Lectures
                </span>
                <span className="flex items-center gap-1.5 font-medium">
                  <Clock className="h-4 w-4 text-indigo-500" />
                  {formatDuration(course.totalDurationSec)}
                </span>
              </div>

              <div className="border-t border-white/10 pt-4 space-y-2.5">
                <div className="text-xs font-bold uppercase tracking-wider text-violet-300">
                  Included With Your Enrollment
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs text-slate-300">
                  <div className="flex items-center gap-2 rounded-xl bg-white/5 px-3 py-2.5">
                    <Play className="h-3.5 w-3.5 text-indigo-500 shrink-0" />
                    <span>HD Adaptive Video Classes</span>
                  </div>
                  <div className="flex items-center gap-2 rounded-xl bg-white/5 px-3 py-2.5">
                    <FileText className="h-3.5 w-3.5 text-emerald-500 shrink-0" />
                    <span>Lecture Notes &amp; PDFs</span>
                  </div>
                  <div className="flex items-center gap-2 rounded-xl bg-white/5 px-3 py-2.5">
                    <Award className="h-3.5 w-3.5 text-violet-500 shrink-0" />
                    <span>Chapter &amp; Model Exams</span>
                  </div>
                  <div className="flex items-center gap-2 rounded-xl bg-white/5 px-3 py-2.5">
                    <Zap className="h-3.5 w-3.5 text-amber-500 shrink-0" />
                    <span>Instant Sync Across Web &amp; App</span>
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Right: Clean Direct Buy & Optional Coupon Summary */}
          <div className="md:col-span-5 glass-card rounded-3xl p-5 sm:p-6 space-y-5">
            <div>
              <p className="text-[11px] font-bold uppercase tracking-wider text-violet-300">
                Order Summary
              </p>
              <h2 className="mt-1 font-display text-xl font-extrabold text-white">
                {course.isEnrolled
                  ? 'Already Enrolled'
                  : isZeroPrice
                  ? 'Direct Free Enrollment'
                  : 'Complete Enrollment'}
              </h2>
            </div>

            {/* Optional Coupon Toggle ONLY when course has a non-zero price */}
            {!course.isEnrolled && !isZeroPrice && (
              <div className="rounded-2xl border border-white/10 bg-[#080d22] p-3.5 space-y-2.5">
                <button
                  type="button"
                  onClick={() => setCouponOpen((v) => !v)}
                  className="flex w-full items-center justify-between text-xs font-semibold text-slate-200"
                >
                  <span className="flex items-center gap-1.5">
                    <Tag className="h-3.5 w-3.5 text-violet-400" />
                    Have a coupon code? (Optional)
                  </span>
                  {couponOpen ? (
                    <ChevronUp className="h-4 w-4 text-slate-400" />
                  ) : (
                    <ChevronDown className="h-4 w-4 text-slate-400" />
                  )}
                </button>

                {couponOpen && (
                  <div className="space-y-2 pt-1">
                    <div className="flex gap-2">
                      <input
                        value={couponInput}
                        onChange={(e) => setCouponInput(e.target.value.toUpperCase())}
                        placeholder="Enter coupon"
                        className="flex-1 rounded-xl border border-slate-700 bg-[#11192E] px-3 py-2 text-xs text-white placeholder-slate-400 outline-none focus:border-indigo-500"
                      />
                      <button
                        type="button"
                        onClick={handleApplyCoupon}
                        disabled={couponApplying || !couponInput.trim()}
                        className="rounded-xl bg-indigo-600 px-3.5 py-2 text-xs font-bold text-white disabled:opacity-50"
                      >
                        {couponApplying ? '...' : 'Apply'}
                      </button>
                    </div>
                    {couponError && <p className="text-xs text-rose-500">{couponError}</p>}
                    {couponResult && (
                      <p className="text-xs font-semibold text-emerald-500">
                        Coupon {couponResult.code} applied (−{formatPrice(couponResult.discountCents)})
                      </p>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* Price Breakdown */}
            <div className="rounded-2xl border border-white/10 bg-[#080d22] p-4 space-y-2.5 text-xs sm:text-sm">
              <div className="flex items-center justify-between text-slate-300">
                <span>Course Fee</span>
                <span className="font-semibold text-white">
                  {isZeroPrice ? '৳0' : formatPrice(course.priceCents)}
                </span>
              </div>

              {couponResult && couponResult.discountCents > 0 && (
                <div className="flex items-center justify-between text-emerald-500 font-medium">
                  <span>Discount ({couponResult.code})</span>
                  <span>−{formatPrice(couponResult.discountCents)}</span>
                </div>
              )}

              <div className="border-t border-white/10 pt-2.5 flex items-center justify-between">
                <span className="font-bold text-white">Total Payable</span>
                <span className="font-display text-2xl font-extrabold text-emerald-500">
                  {effectivePrice <= 0 ? '৳0' : formatPrice(effectivePrice)}
                </span>
              </div>
            </div>

            {effectivePrice <= 0 && !course.isEnrolled && (
              <div className="flex items-center gap-2.5 rounded-2xl bg-emerald-600 px-4 py-3 text-xs font-semibold text-white shadow-sm">
                <Zap className="h-4 w-4 shrink-0" />
                <span>৳0 Direct Buy active — tap once to unlock the full course immediately.</span>
              </div>
            )}

            {enrollError && (
              <p className="text-xs font-semibold text-rose-500 text-center">{enrollError}</p>
            )}

            {course.isEnrolled ? (
              <Link
                to={`/courses/${course.slug}`}
                className="learnix-gradient-btn flex w-full items-center justify-center gap-2 rounded-2xl py-3.5 text-sm font-bold text-white"
              >
                <Play className="h-4 w-4 fill-current" />
                Go to Course Classes
              </Link>
            ) : (
              <button
                type="button"
                onClick={handleDirectEnroll}
                disabled={enrolling}
                className="learnix-gradient-btn flex w-full items-center justify-center gap-2 rounded-2xl py-4 text-sm sm:text-base font-extrabold text-white disabled:opacity-60"
              >
                {enrolling ? (
                  <>
                    <span className="h-4 w-4 animate-spin rounded-full border-2 border-white border-t-transparent" />
                    <span>Unlocking Course...</span>
                  </>
                ) : effectivePrice <= 0 ? (
                  <>
                    <Zap className="h-4 w-4 fill-current" />
                    <span>Direct Buy · Enroll Free (৳0)</span>
                  </>
                ) : (
                  <span>Confirm Enrollment · {formatPrice(effectivePrice)}</span>
                )}
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
