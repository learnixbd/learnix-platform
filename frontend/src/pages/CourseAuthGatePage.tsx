import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { motion } from 'framer-motion';
import { ArrowRight } from 'lucide-react';
import { LearnixLogo, LearnixWordmark } from '../components/LearnixLogo';
import { CourseCardData } from '../components/CourseCard';
import { apiFetch, formatDuration, resolveApiUrl } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { signInWithDeviceGoogle } from '../lib/googleAuth';
import {
  consumeCourseMorphOrigin,
  CourseMorphRect,
  recordGatePosterExitRect,
} from '../lib/courseGateTransition';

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

interface TargetBoxRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

function GoogleLogoSvg() {
  return (
    <svg className="h-[21px] w-[21px] shrink-0" viewBox="0 0 24 24" aria-hidden="true">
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

  // Synchronously consume the clicked card's viewport rect before first paint
  const [morphOrigin] = useState<CourseMorphRect | null>(() =>
    slug ? consumeCourseMorphOrigin(slug) : null
  );

  const passedCourse = (location.state as { course?: CourseCardData } | null)?.course || null;
  const [course, setCourse] = useState<GateCourseDetail | null>(passedCourse);
  const [loading, setLoading] = useState(!passedCourse);
  const [googleBusy, setGoogleBusy] = useState(false);
  const [error, setError] = useState('');

  const targetPosterRef = useRef<HTMLDivElement>(null);
  const [destRect, setDestRect] = useState<TargetBoxRect | null>(null);
  const [isMorphing, setIsMorphing] = useState<boolean>(Boolean(morphOrigin));
  const lastMeasuredRectRef = useRef<{
    left: number;
    top: number;
    width: number;
    height: number;
    borderRadius: number;
  } | null>(null);

  useEffect(() => {
    window.scrollTo(0, 0);
  }, []);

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

  // Measure the exact right-column poster slot before first paint for zero-flicker GPU FLIP
  useLayoutEffect(() => {
    const el = targetPosterRef.current;
    if (!el) return;

    const updateRect = () => {
      const r = el.getBoundingClientRect();
      if (r.width > 40 && r.height > 40) {
        const box = { left: r.left, top: r.top, width: r.width, height: r.height };
        setDestRect((prev) =>
          prev &&
          Math.abs(prev.left - box.left) < 0.5 &&
          Math.abs(prev.top - box.top) < 0.5 &&
          Math.abs(prev.width - box.width) < 0.5
            ? prev
            : box
        );
        lastMeasuredRectRef.current = { ...box, borderRadius: 16 };
      }
    };

    updateRect();
    window.addEventListener('resize', updateRect, { passive: true });
    window.addEventListener('scroll', updateRect, { passive: true });
    return () => {
      window.removeEventListener('resize', updateRect);
      window.removeEventListener('scroll', updateRect);
    };
  }, [course, loading]);

  const posterSrc =
    (course ? resolveApiUrl(course.thumbnailUrl || course.coverUrl || '') : '') ||
    morphOrigin?.thumbSrc ||
    '';

  // Record exit poster coordinates on unmount so Browser Back flies smoothly back into the card
  const posterSrcRef = useRef(posterSrc);
  posterSrcRef.current = posterSrc;
  const userRef = useRef(user);
  userRef.current = user;

  useEffect(() => {
    return () => {
      if (!userRef.current && slug && lastMeasuredRectRef.current && posterSrcRef.current) {
        recordGatePosterExitRect(slug, lastMeasuredRectRef.current, posterSrcRef.current);
      }
    };
  }, [slug]);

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

  const platformLabel = course?.category?.name || course?.instructorName || 'Learnix';
  const chapterCount = course?.chapters?.length || 0;
  const countLabel =
    chapterCount > 0
      ? `${chapterCount} ${chapterCount === 1 ? 'chapter' : 'chapters'}`
      : course && course.totalLessons > 0
        ? `${course.totalLessons} ${course.totalLessons === 1 ? 'lesson' : 'lessons'}`
        : null;
  const durationLabel =
    course && course.totalDurationSec > 0 ? formatDuration(course.totalDurationSec) : null;

  const hasSharedFlight = Boolean(morphOrigin && destRect);
  const copyDelay = morphOrigin ? 0.32 : 0.08;

  // Compute GPU transform deltas from clicked card -> right showcase card
  const flightInitial =
    morphOrigin && destRect
      ? {
          x: morphOrigin.left - destRect.left,
          y: morphOrigin.top - destRect.top,
          scaleX: morphOrigin.width / destRect.width,
          scaleY: morphOrigin.height / destRect.height,
        }
      : null;

  // Compute Ghost Ambient Halo expansion box (matches CourseFlix dual-layer expanding backdrop)
  const ghostDest =
    destRect && typeof window !== 'undefined'
      ? {
          left: Math.max(80, destRect.left - destRect.width * 0.24),
          top: Math.max(24, destRect.top - destRect.height * 0.22),
          width: destRect.width * 1.34,
          height: destRect.height * 1.44,
        }
      : null;

  return (
    <div
      className="dark-hero relative min-h-screen w-full overflow-hidden flex flex-col justify-between select-none"
      style={{ backgroundColor: '#0B0C0F', color: '#FFFFFF' }}
    >
      {/* Layer 0: Full Rich Blurred Course Image Background (clearly visible across top, right & bottom) */}
      {posterSrc && (
        <motion.div
          initial={{ opacity: morphOrigin ? 0 : 0.25, scale: 1.03 }}
          animate={{ opacity: 1, scale: 1.12 }}
          transition={{
            duration: morphOrigin ? 1.15 : 0.85,
            delay: morphOrigin ? 0.14 : 0,
            ease: [0.25, 0.82, 0.25, 1],
          }}
          className="pointer-events-none absolute inset-0 overflow-hidden"
        >
          {/* Primary full-bleed blurred course image */}
          <img
            src={posterSrc}
            alt=""
            aria-hidden="true"
            className="absolute inset-0 h-full w-full object-cover object-right scale-[1.16] blur-[52px] saturate-[1.45] brightness-[0.82] opacity-95 transform-gpu"
          />
          {/* Secondary mid-blur course image layer anchored behind right & bottom showcase area for rich texture */}
          <img
            src={posterSrc}
            alt=""
            aria-hidden="true"
            className="absolute right-[-4%] top-[-4%] h-[108%] w-[76%] object-cover object-center scale-[1.08] blur-[34px] saturate-[1.35] brightness-[0.86] opacity-70 transform-gpu"
          />
        </motion.div>
      )}

      {/* Layer 0.5: CourseFlix Dual-Layer Expanding Ghost Poster (expands out of clicked card & melts into blurred bg) */}
      {isMorphing && morphOrigin && ghostDest && posterSrc && (
        <motion.div
          aria-hidden="true"
          initial={{
            x: morphOrigin.left - ghostDest.left,
            y: morphOrigin.top - ghostDest.top,
            scaleX: morphOrigin.width / ghostDest.width,
            scaleY: morphOrigin.height / ghostDest.height,
            opacity: 0.62,
            filter: 'blur(0px)',
          }}
          animate={{
            x: 0,
            y: 0,
            scaleX: 1,
            scaleY: 1,
            opacity: [0.58, 0.44, 0],
            filter: ['blur(0px)', 'blur(10px)', 'blur(38px)'],
          }}
          transition={{
            duration: 1.06,
            ease: [0.32, 0.72, 0, 1],
          }}
          style={{
            position: 'fixed',
            left: ghostDest.left,
            top: ghostDest.top,
            width: ghostDest.width,
            height: ghostDest.height,
            transformOrigin: '0 0',
            zIndex: 5,
          }}
          className="pointer-events-none overflow-hidden rounded-2xl will-change-transform"
        >
          <img
            src={posterSrc}
            alt=""
            className="h-full w-full object-cover object-center brightness-95 saturate-125"
          />
        </motion.div>
      )}

      {/* Left-Only Readability Gradient (keeps left copy crisp while letting blurred course image shine behind & below the card) */}
      <div
        className="pointer-events-none absolute inset-0 z-[6]"
        style={{
          background:
            'linear-gradient(90deg, #0B0C0F 0%, rgba(11,12,15,0.94) 22%, rgba(11,12,15,0.62) 39%, rgba(11,12,15,0.18) 58%, rgba(11,12,15,0.12) 100%)',
        }}
      />
      {/* Subtle Top & Bottom Feather (preserves visible blurred course image at bottom & right) */}
      <div
        className="pointer-events-none absolute inset-0 z-[6]"
        style={{
          background:
            'linear-gradient(180deg, rgba(11,12,15,0.42) 0%, rgba(11,12,15,0.04) 20%, rgba(11,12,15,0.04) 78%, rgba(11,12,15,0.38) 100%)',
        }}
      />

      {/* Top-Left Brand Header — 1:1 Pixel-Aligned with Navbar Logo so it stays anchored during transition */}
      <header className="relative z-30 w-full border-b border-transparent">
        <div className="mx-auto flex h-14 md:h-16 max-w-7xl items-center justify-between gap-3 px-4 sm:px-6 lg:px-8">
          <Link to="/" className="flex items-center gap-2.5 group">
            <LearnixLogo
              size={34}
              className="transition-transform duration-200 group-hover:scale-105"
            />
            <LearnixWordmark height={19} isDark />
          </Link>
        </div>
      </header>

      {/* Center Two-Column Showcase */}
      <div className="relative z-10 mx-auto w-full max-w-7xl px-4 sm:px-6 lg:px-8 py-8 lg:py-12 my-auto">
        {loading && !course && !morphOrigin ? (
          <div className="grid grid-cols-1 lg:grid-cols-12 items-center gap-10">
            <div className="lg:col-span-6 space-y-4">
              <div className="h-16 w-80 rounded-2xl bg-white/10 animate-pulse" />
              <div className="h-6 w-52 rounded-lg bg-white/10 animate-pulse" />
              <div className="h-13 w-64 rounded-xl bg-white/10 animate-pulse mt-4" />
            </div>
            <div className="lg:col-span-6 flex justify-center lg:justify-end">
              <div className="aspect-video w-full max-w-[540px] xl:max-w-[565px] rounded-2xl bg-white/10 animate-pulse" />
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-12 items-center gap-10 lg:gap-12">
            {/* Left Column: Enlarged Copy & CTA, reveals smoothly as clicked card glides out to the right */}
            <motion.div
              initial={{ opacity: 0, y: 14 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{
                duration: 0.68,
                delay: copyDelay,
                ease: [0.25, 0.85, 0.25, 1],
              }}
              className="lg:col-span-6 space-y-6 order-2 lg:order-1"
            >
              <motion.h1
                initial={{ opacity: 0, y: 12 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{
                  duration: 0.68,
                  delay: copyDelay,
                  ease: [0.25, 0.85, 0.25, 1],
                }}
                className="font-display text-[42px] sm:text-[54px] lg:text-[62px] xl:text-[66px] font-extrabold tracking-[-0.025em] leading-[1.04]"
                style={{ color: '#FFFFFF' }}
              >
                Create your
                <br />
                account
              </motion.h1>

              {course && (
                <motion.div
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{
                    duration: 0.64,
                    delay: copyDelay + 0.08,
                    ease: [0.25, 0.85, 0.25, 1],
                  }}
                  className="space-y-1.5 pt-1"
                >
                  <h2
                    className="font-display text-lg sm:text-[21px] lg:text-[23px] font-bold leading-snug"
                    style={{ color: '#FFFFFF' }}
                  >
                    {course.title}
                  </h2>

                  <p
                    className="text-sm sm:text-[15.5px] font-medium flex flex-wrap items-center gap-1.5"
                    style={{ color: 'rgba(176, 184, 198, 0.94)' }}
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
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{
                  duration: 0.62,
                  delay: copyDelay + 0.14,
                  ease: [0.25, 0.85, 0.25, 1],
                }}
                className="text-base sm:text-[17.5px] leading-relaxed"
                style={{ color: 'rgba(212, 220, 232, 0.9)' }}
              >
                Sign up with Google and it opens right away.
              </motion.p>

              <motion.div
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{
                  duration: 0.62,
                  delay: copyDelay + 0.2,
                  ease: [0.25, 0.85, 0.25, 1],
                }}
                className="pt-1.5 space-y-4.5"
              >
                <button
                  type="button"
                  disabled={googleBusy}
                  onClick={handleContinueWithGoogle}
                  className="group inline-flex items-center justify-center gap-3.5 rounded-xl px-7 py-4 text-[15.5px] sm:text-[16.5px] font-bold shadow-[0_14px_38px_rgba(0,0,0,0.48)] hover:scale-[1.015] active:scale-[0.985] disabled:opacity-70 transition-all duration-200 cursor-pointer"
                  style={{ backgroundColor: '#FFFFFF', color: '#0F172A' }}
                >
                  <GoogleLogoSvg />
                  <span>{googleBusy ? 'Connecting Google...' : 'Continue with Google'}</span>
                  <ArrowRight className="h-[18px] w-[18px] stroke-[2.4] transition-transform duration-200 group-hover:translate-x-1" />
                </button>

                {error && (
                  <p className="text-sm font-semibold text-rose-400 max-w-sm">{error}</p>
                )}

                <p className="text-sm sm:text-[15px]" style={{ color: 'rgba(156, 168, 186, 0.94)' }}>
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

            {/* Right Column: Slightly Compact Target Poster Card */}
            <div className="lg:col-span-6 order-1 lg:order-2 flex justify-center lg:justify-end">
              {morphOrigin ? (
                <div
                  ref={targetPosterRef}
                  style={{ opacity: isMorphing ? 0 : 1 }}
                  className="relative aspect-video w-full max-w-[535px] xl:max-w-[565px] overflow-hidden rounded-2xl bg-[#12151e] ring-1 ring-white/[0.07] shadow-[0_28px_80px_rgba(0,0,0,0.65)] transition-transform duration-300 hover:scale-[1.01]"
                >
                  {posterSrc && (
                    <img
                      src={posterSrc}
                      alt={course?.title || ''}
                      decoding="sync"
                      fetchPriority="high"
                      className="h-full w-full object-cover object-center"
                    />
                  )}
                </div>
              ) : (
                <motion.div
                  ref={targetPosterRef}
                  initial={{ opacity: 0, x: 32, scale: 0.96 }}
                  animate={{ opacity: 1, x: 0, scale: 1 }}
                  transition={{ duration: 0.85, ease: [0.32, 0.72, 0, 1] }}
                  whileHover={{ scale: 1.01 }}
                  className="relative aspect-video w-full max-w-[535px] xl:max-w-[565px] overflow-hidden rounded-2xl bg-[#12151e] ring-1 ring-white/[0.07] shadow-[0_28px_80px_rgba(0,0,0,0.65)]"
                >
                  {posterSrc && (
                    <img
                      src={posterSrc}
                      alt={course?.title || ''}
                      decoding="sync"
                      fetchPriority="high"
                      className="h-full w-full object-cover object-center"
                    />
                  )}
                </motion.div>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Layer 2 Fallback on Frame 0 before destRect layout measure */}
      {isMorphing && morphOrigin && !destRect && posterSrc && (
        <div
          style={{
            position: 'fixed',
            left: morphOrigin.left,
            top: morphOrigin.top,
            width: morphOrigin.width,
            height: morphOrigin.height,
            zIndex: 25,
          }}
          className="pointer-events-none overflow-hidden rounded-xl border border-white/15 bg-[#12151e] shadow-2xl"
        >
          <img
            src={posterSrc}
            alt={course?.title || ''}
            decoding="sync"
            className="h-full w-full object-cover object-center"
          />
        </div>
      )}

      {/* Layer 2: Foreground Crisp Shared-Element Flight Card (GPU FLIP from exact clicked thumbnail rect -> target slot) */}
      {isMorphing && hasSharedFlight && flightInitial && destRect && posterSrc && (
        <motion.div
          initial={{
            x: flightInitial.x,
            y: flightInitial.y,
            scaleX: flightInitial.scaleX,
            scaleY: flightInitial.scaleY,
          }}
          animate={{
            x: 0,
            y: 0,
            scaleX: 1,
            scaleY: 1,
          }}
          transition={{
            duration: 0.92,
            ease: [0.32, 0.72, 0, 1],
          }}
          onAnimationComplete={() => setIsMorphing(false)}
          style={{
            position: 'fixed',
            left: destRect.left,
            top: destRect.top,
            width: destRect.width,
            height: destRect.height,
            transformOrigin: '0 0',
            zIndex: 25,
          }}
          className="pointer-events-none overflow-hidden rounded-2xl bg-[#12151e] ring-1 ring-white/[0.07] shadow-[0_28px_80px_rgba(0,0,0,0.65)] will-change-transform"
        >
          <img
            src={posterSrc}
            alt={course?.title || ''}
            decoding="sync"
            fetchPriority="high"
            className="h-full w-full object-cover object-center"
          />
          {morphOrigin?.badgeText && (
            <motion.span
              initial={{ opacity: 1 }}
              animate={{ opacity: 0 }}
              transition={{ duration: 0.35, ease: 'easeOut' }}
              className="absolute bottom-2.5 left-1/2 -translate-x-1/2 rounded-md px-2.5 py-0.5 text-[11px] font-bold shadow-md"
              style={{ backgroundColor: '#14B8A6', color: '#042F2E' }}
            >
              {morphOrigin.badgeText}
            </motion.span>
          )}
        </motion.div>
      )}

      {/* Subtle bottom spacer for vertical balance */}
      <div className="h-4 sm:h-6" />
    </div>
  );
};
