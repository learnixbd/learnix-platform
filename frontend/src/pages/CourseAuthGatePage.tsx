import React, { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { motion } from 'framer-motion';
import { ArrowRight } from 'lucide-react';
import { LearnixLogo, LearnixWordmark } from '../components/LearnixLogo';
import { CourseCardData } from '../components/CourseCard';
import { apiFetch, formatDuration, resolveApiUrl } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { signInWithDeviceGoogle } from '../lib/googleAuth';

interface GateCourseDetail {
  id: string;
  slug: string;
  title: string;
  subtitle?: string;
  thumbnailUrl: string;
  coverUrl?: string;
  instructorName: string;
  category?: { name: string; slug: string };
  totalDurationSec: number;
  totalLessons: number;
  isEnrolled?: boolean;
  chapters?: Array<{ id: string }>;
}

function GoogleLogoSvg() {
  return (
    <svg className="h-[19px] w-[19px] shrink-0" viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="#4285F4"
        d="M23.49 12.27c0-.79-.07-1.55-.2-2.27H12v4.3h6.45a5.52 5.52 0 0 1-2.39 3.62v3h3.87c2.26-2.08 3.56-5.15 3.56-8.65z"
      />
      <path
        fill="#34A853"
        d="M12 24c3.24 0 5.96-1.07 7.95-2.91l-3.87-3c-1.07.72-2.45 1.14-4.08 1.14-3.14 0-5.8-2.12-6.75-4.97H1.25v3.1A12 12 0 0 0 12 24z"
      />
      <path
        fill="#FBBC05"
        d="M5.25 14.26A7.2 7.2 0 0 1 4.88 12c0-.79.14-1.55.37-2.26V6.64H1.25A12 12 0 0 0 0 12c0 1.94.46 3.77 1.25 5.36l4-3.1z"
      />
      <path
        fill="#EA4335"
        d="M12 4.77c1.76 0 3.34.61 4.59 1.8l3.44-3.44C17.95 1.19 15.24 0 12 0A12 12 0 0 0 1.25 6.64l4 3.1C6.2 6.89 8.86 4.77 12 4.77z"
      />
    </svg>
  );
}

export const CourseAuthGatePage: React.FC = () => {
  const { slug } = useParams<{ slug: string }>();
  const location = useLocation();
  const navigate = useNavigate();
  const { user, loginWithGoogle } = useAuth();

  const passedCourse = (location.state as { course?: CourseCardData } | null)?.course || null;
  const [course, setCourse] = useState<GateCourseDetail | null>(passedCourse);
  const [loading, setLoading] = useState(!passedCourse);
  const [googleBusy, setGoogleBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!slug) {
      navigate('/', { replace: true });
      return;
    }

    let active = true;
    apiFetch<{ course: GateCourseDetail }>(`/courses/${slug}`)
      .then((res) => {
        if (!active) return;
        setCourse(res.course);
      })
      .catch(() => {
        if (active && !passedCourse) {
          navigate('/', { replace: true });
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [slug, navigate, passedCourse]);

  // If user is already signed in, open the course / checkout right away
  useEffect(() => {
    if (!user || !slug) return;
    const dest = course?.isEnrolled ? `/courses/${slug}` : `/enroll/${slug}`;
    if (user.role !== 'ADMIN' && user.onboardingCompleted === false) {
      try {
        sessionStorage.setItem('learnix_post_onboarding_redirect', dest);
      } catch {
        // ignore storage restrictions
      }
      navigate('/onboarding', { replace: true });
      return;
    }
    navigate(dest, { replace: true });
  }, [user, slug, course?.isEnrolled, navigate]);

  const targetAfterAuth = slug ? `/enroll/${slug}` : '/';

  const rememberPostOnboardingTarget = () => {
    try {
      sessionStorage.setItem('learnix_post_onboarding_redirect', targetAfterAuth);
    } catch {
      // ignore storage restrictions
    }
  };

  const handleContinueWithGoogle = async () => {
    setError('');
    setGoogleBusy(true);
    rememberPostOnboardingTarget();
    try {
      const idToken = await signInWithDeviceGoogle();
      const signedInUser = await loginWithGoogle(idToken);
      if (signedInUser.role !== 'ADMIN' && signedInUser.onboardingCompleted === false) {
        navigate('/onboarding', { replace: true });
        return;
      }
      try {
        sessionStorage.removeItem('learnix_post_onboarding_redirect');
      } catch {
        // ignore
      }
      // Re-fetch course after auth in case this student already owns it
      if (slug) {
        try {
          const fresh = await apiFetch<{ course: GateCourseDetail }>(`/courses/${slug}`);
          navigate(fresh.course.isEnrolled ? `/courses/${slug}` : `/enroll/${slug}`, {
            replace: true,
          });
          return;
        } catch {
          // fallback to enroll route
        }
      }
      navigate(targetAfterAuth, { replace: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Google Sign-In could not complete.');
      setGoogleBusy(false);
    }
  };

  const posterSrc = course
    ? resolveApiUrl(course.thumbnailUrl || course.coverUrl || '')
    : '';
  const platformLabel =
    course?.category?.name || course?.instructorName || 'Learnix';
  const chapterCount = course?.chapters?.length || 0;
  const countLabel =
    chapterCount > 0
      ? `${chapterCount} ${chapterCount === 1 ? 'chapter' : 'chapters'}`
      : course && course.totalLessons > 0
        ? `${course.totalLessons} ${course.totalLessons === 1 ? 'lesson' : 'lessons'}`
        : null;
  const durationLabel =
    course && course.totalDurationSec > 0
      ? formatDuration(course.totalDurationSec)
      : null;

  return (
    <div
      className="relative min-h-screen w-full overflow-hidden flex flex-col justify-between select-none"
      style={{ backgroundColor: '#0C0D10', color: '#FFFFFF' }}
    >
      {/* Ambient Blurred Course Poster Glow on Right & Top-Right */}
      {posterSrc && (
        <motion.div
          initial={{ opacity: 0, scale: 1.08 }}
          animate={{ opacity: 1, scale: 1.18 }}
          transition={{ duration: 0.75, ease: 'easeOut' }}
          className="pointer-events-none absolute inset-0 overflow-hidden"
        >
          <img
            src={posterSrc}
            alt=""
            aria-hidden="true"
            className="absolute right-[-8%] top-[-8%] h-[116%] w-[78%] object-cover blur-[92px] saturate-[1.65] brightness-[0.52] opacity-75 transform-gpu"
          />
        </motion.div>
      )}

      {/* Smooth Dark Left & Bottom Vignette */}
      <div
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            'radial-gradient(circle at 72% 48%, rgba(12,13,16,0.12) 0%, rgba(12,13,16,0.76) 54%, #0C0D10 86%)',
        }}
      />
      <div
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            'linear-gradient(90deg, #0C0D10 0%, rgba(12,13,16,0.92) 34%, rgba(12,13,16,0.32) 65%, rgba(12,13,16,0.55) 100%)',
        }}
      />

      {/* Top-Left Brand Header */}
      <motion.header
        initial={{ opacity: 0, y: -12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.38, ease: 'easeOut' }}
        className="relative z-20 mx-auto w-full max-w-7xl px-6 sm:px-10 pt-6 sm:pt-8"
      >
        <Link to="/" className="inline-flex items-center gap-2.5 group">
          <LearnixLogo
            size={36}
            className="transition-transform duration-200 group-hover:scale-105"
          />
          <LearnixWordmark height={20} isDark />
        </Link>
      </motion.header>

      {/* Center Two-Column Showcase */}
      <div className="relative z-10 mx-auto w-full max-w-7xl px-6 sm:px-10 py-10 lg:py-14 my-auto">
        {loading && !course ? (
          <div className="grid grid-cols-1 lg:grid-cols-12 items-center gap-10">
            <div className="lg:col-span-5 space-y-4">
              <div className="h-14 w-72 rounded-2xl bg-white/10 animate-pulse" />
              <div className="h-6 w-48 rounded-lg bg-white/10 animate-pulse" />
              <div className="h-12 w-60 rounded-xl bg-white/10 animate-pulse mt-4" />
            </div>
            <div className="lg:col-span-7">
              <div className="aspect-video w-full rounded-2xl bg-white/10 animate-pulse" />
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-12 items-center gap-10 lg:gap-12">
            {/* Left Column: Staggered Animated Copy & Google Sign-Up CTA */}
            <motion.div
              initial={{ opacity: 0, y: 26 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.48, ease: [0.22, 1, 0.36, 1] }}
              className="lg:col-span-5 space-y-5 order-2 lg:order-1"
            >
              <motion.h1
                initial={{ opacity: 0, y: 18 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.46, delay: 0.04, ease: [0.22, 1, 0.36, 1] }}
                className="font-display text-4xl sm:text-5xl lg:text-[54px] font-extrabold tracking-tight leading-[1.06]"
                style={{ color: '#FFFFFF' }}
              >
                Create your
                <br />
                account
              </motion.h1>

              {course && (
                <motion.div
                  initial={{ opacity: 0, y: 14 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.44, delay: 0.1, ease: [0.22, 1, 0.36, 1] }}
                  className="space-y-1 pt-1"
                >
                  <h2
                    className="font-display text-base sm:text-[18px] font-bold leading-snug"
                    style={{ color: '#FFFFFF' }}
                  >
                    {course.title}
                  </h2>

                  <p
                    className="text-xs sm:text-[13.5px] font-medium flex flex-wrap items-center gap-1.5"
                    style={{ color: 'rgba(161, 168, 184, 0.92)' }}
                  >
                    <span>{platformLabel}</span>
                    {countLabel && (
                      <>
                        <span>·</span>
                        <span>{countLabel}</span>
                      </>
                    )}
                    {durationLabel && (
                      <>
                        <span>·</span>
                        <span>{durationLabel}</span>
                      </>
                    )}
                  </p>
                </motion.div>
              )}

              <motion.p
                initial={{ opacity: 0, y: 12 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.42, delay: 0.15, ease: [0.22, 1, 0.36, 1] }}
                className="text-sm sm:text-[15.5px] leading-relaxed"
                style={{ color: 'rgba(203, 213, 225, 0.86)' }}
              >
                Sign up with Google and it opens right away.
              </motion.p>

              <motion.div
                initial={{ opacity: 0, y: 12 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.42, delay: 0.2, ease: [0.22, 1, 0.36, 1] }}
                className="pt-1 space-y-4"
              >
                <button
                  type="button"
                  disabled={googleBusy}
                  onClick={handleContinueWithGoogle}
                  className="group inline-flex items-center justify-center gap-3 rounded-xl px-6 py-3.5 text-sm sm:text-[15px] font-bold shadow-[0_14px_38px_rgba(0,0,0,0.48)] hover:scale-[1.015] active:scale-[0.985] disabled:opacity-70 transition-all duration-200 cursor-pointer"
                  style={{ backgroundColor: '#FFFFFF', color: '#0F172A' }}
                >
                  <GoogleLogoSvg />
                  <span>{googleBusy ? 'Connecting Google...' : 'Continue with Google'}</span>
                  <ArrowRight className="h-4 w-4 stroke-[2.4] transition-transform duration-200 group-hover:translate-x-1" />
                </button>

                {error && (
                  <p className="text-xs font-semibold text-rose-400 max-w-sm">{error}</p>
                )}

                <p className="text-xs sm:text-[13.5px]" style={{ color: 'rgba(148, 163, 184, 0.92)' }}>
                  Already have an account?{' '}
                  <Link
                    to={`/auth?mode=login&redirect=${encodeURIComponent(targetAfterAuth)}`}
                    onClick={rememberPostOnboardingTarget}
                    className="font-bold underline underline-offset-4 hover:opacity-85 transition-opacity"
                    style={{ color: '#FFFFFF' }}
                  >
                    Sign in
                  </Link>
                </p>
              </motion.div>
            </motion.div>

            {/* Right Column: Elevated Crisp 16:9 Course Poster Card with Smooth Spring Entrance */}
            {course && (
              <motion.div
                initial={{ opacity: 0, x: 42, scale: 0.94 }}
                animate={{ opacity: 1, x: 0, scale: 1 }}
                transition={{
                  type: 'spring',
                  stiffness: 190,
                  damping: 23,
                  mass: 0.9,
                  delay: 0.06,
                }}
                whileHover={{ scale: 1.012 }}
                className="lg:col-span-7 order-1 lg:order-2"
              >
                <div className="relative aspect-video w-full overflow-hidden rounded-2xl border border-white/15 bg-[#12151e] shadow-[0_30px_90px_rgba(0,0,0,0.72)]">
                  <img
                    src={posterSrc}
                    alt={course.title}
                    decoding="sync"
                    fetchPriority="high"
                    className="h-full w-full object-cover object-center"
                  />
                </div>
              </motion.div>
            )}
          </div>
        )}
      </div>

      {/* Subtle bottom spacer for vertical balance */}
      <div className="h-4 sm:h-6" />
    </div>
  );
};
