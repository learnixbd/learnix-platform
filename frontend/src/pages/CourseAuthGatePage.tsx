import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { motion } from 'framer-motion';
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
    <svg
      className="lx-login-google-button__brand-svg"
      viewBox="0 0 24 24"
      aria-hidden="true"
    >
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

function MaterialArrowForwardSvg() {
  return (
    <svg
      width="20"
      height="20"
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      className="shrink-0"
    >
      <path
        d="M5 12h13.17l-4.88-4.88a1 1 0 0 1 1.42-1.41l6.59 6.59a1 1 0 0 1 0 1.41l-6.59 6.59a1 1 0 0 1-1.42-1.41L18.17 13H5a1 1 0 1 1 0-2z"
        fill="#0f0f0f"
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
  const [googleBusy, setGoogleBusy] = useState(false);
  const [error, setError] = useState('');

  const targetPosterRef = useRef<HTMLSpanElement>(null);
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
      });

    return () => {
      active = false;
    };
  }, [slug, navigate, passedCourse]);

  // Measure the exact `.lx-cover-front` 16:9 card slot before first paint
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
        lastMeasuredRectRef.current = { ...box, borderRadius: 14 };
      }
    };

    updateRect();
    window.addEventListener('resize', updateRect, { passive: true });
    window.addEventListener('scroll', updateRect, { passive: true });
    return () => {
      window.removeEventListener('resize', updateRect);
      window.removeEventListener('scroll', updateRect);
    };
  }, [course]);

  const posterSrc =
    (course ? resolveApiUrl(course.coverUrl || course.thumbnailUrl || '') : '') ||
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
  const panelDelay = morphOrigin ? 0.26 : 0.06;

  // GPU FLIP delta from clicked card -> `.lx-cover-front`
  const flightInitial =
    morphOrigin && destRect
      ? {
          x: morphOrigin.left - destRect.left,
          y: morphOrigin.top - destRect.top,
          scaleX: morphOrigin.width / destRect.width,
          scaleY: morphOrigin.height / destRect.height,
        }
      : null;

  // Expanding ghost halo box matching `.lx-login-screen__cover`
  const ghostDest =
    destRect && typeof window !== 'undefined'
      ? {
          left: Math.max(80, destRect.left - destRect.width * 0.28),
          top: Math.max(0, destRect.top - destRect.height * 0.35),
          width: destRect.width * 1.48,
          height: destRect.height * 1.7,
        }
      : null;

  return (
    <div className="lx-login-screen select-none">
      {/* Top-Left Brand Home Link (exact `top: 22px; left: var(--gutter); height: 32px`) */}
      <Link to="/" aria-label="Learnix home" className="lx-login-screen__home group">
        <LearnixLogo
          size={32}
          className="transition-transform duration-200 group-hover:scale-105"
        />
        <LearnixWordmark height={19} isDark />
      </Link>

      {/* Right Masked Cover Container (`inset: 0 0 0 26%`, `mask: linear-gradient(90deg, #0000, #000 36%)`) */}
      <div className="lx-login-screen__cover" aria-hidden="true">
        {/* Blurred Course Backdrop (`filter: blur(44px) brightness(.6) saturate(1.3); inset: -8%`) */}
        <motion.span
          initial={{ opacity: morphOrigin ? 0 : 0.3 }}
          animate={{ opacity: 1 }}
          transition={{
            duration: morphOrigin ? 0.95 : 0.6,
            delay: morphOrigin ? 0.12 : 0,
            ease: [0.22, 1, 0.36, 1],
          }}
          className="lx-cover-fill"
        >
          {posterSrc && (
            <img
              src={posterSrc}
              alt=""
              className="lx-cover-image"
              loading="eager"
              fetchPriority="high"
              decoding="async"
              draggable={false}
            />
          )}
        </motion.span>

        {/* Crisp 16:9 Foreground Course Card (`width: calc(100% - 2*var(--gutter) - 12vw)`, `border-radius: 14px`) */}
        <span
          ref={targetPosterRef}
          className="lx-cover-front"
          style={{ opacity: morphOrigin && isMorphing ? 0 : 1 }}
        >
          {posterSrc && (
            <motion.img
              initial={morphOrigin ? false : { opacity: 0, scale: 0.97 }}
              animate={{ opacity: 1, scale: 1 }}
              transition={{ duration: 0.65, ease: [0.22, 1, 0.36, 1] }}
              src={posterSrc}
              alt=""
              className="lx-cover-image"
              loading="eager"
              fetchPriority="high"
              decoding="async"
              draggable={false}
            />
          )}
        </span>
      </div>

      {/* Dual-Layer Expanding Ghost Poster during shared-element morph */}
      {isMorphing && morphOrigin && ghostDest && posterSrc && (
        <motion.div
          aria-hidden="true"
          initial={{
            x: morphOrigin.left - ghostDest.left,
            y: morphOrigin.top - ghostDest.top,
            scaleX: morphOrigin.width / ghostDest.width,
            scaleY: morphOrigin.height / ghostDest.height,
            opacity: 0.54,
            filter: 'blur(0px)',
          }}
          animate={{
            x: 0,
            y: 0,
            scaleX: 1,
            scaleY: 1,
            opacity: [0.54, 0.38, 0],
            filter: ['blur(0px)', 'blur(10px)', 'blur(40px)'],
          }}
          transition={{
            duration: 0.92,
            ease: [0.5, 0, 0.1, 1],
          }}
          style={{
            position: 'fixed',
            left: ghostDest.left,
            top: ghostDest.top,
            width: ghostDest.width,
            height: ghostDest.height,
            transformOrigin: '0 0',
            zIndex: 4,
          }}
          className="pointer-events-none overflow-hidden rounded-[14px] will-change-transform"
        >
          <img
            src={posterSrc}
            alt=""
            className="lx-cover-image brightness-90 saturate-125"
          />
        </motion.div>
      )}

      {/* Left Panel (`width: min(100%, 440px)`, `flow-in` animation) */}
      <motion.section
        initial={{ opacity: 0, y: 18 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{
          duration: 0.62,
          delay: panelDelay,
          ease: [0.22, 1, 0.36, 1],
        }}
        className="lx-login-screen__panel"
      >
        <h1>Create your account</h1>

        {course && (
          <div className="lx-login-screen__course">
            <strong>{course.title}</strong>
            <span className="lx-facts">
              <span>{platformLabel}</span>
              {countLabel && <span>{countLabel}</span>}
              {durationLabel && <span>{durationLabel}</span>}
            </span>
          </div>
        )}

        <p className="lx-login-screen__lead">
          Sign up with Google and it opens right away.
        </p>

        <div className="lx-sign-in">
          <button
            type="button"
            disabled={googleBusy}
            onClick={handleContinueWithGoogle}
            className="lx-login-google-button"
          >
            <span className="lx-login-google-button__brand" aria-hidden="true">
              <GoogleLogoSvg />
            </span>
            <span className="lx-login-google-button__copy">
              <span className="lx-login-google-button__title">
                {googleBusy ? 'Connecting Google...' : 'Continue with Google'}
              </span>
            </span>
            <MaterialArrowForwardSvg />
          </button>
        </div>

        {error && (
          <p className="mt-3 text-sm font-medium text-rose-400">{error}</p>
        )}

        <p className="lx-login-screen__switch">
          Already have an account?{' '}
          <Link
            to={`/auth?mode=login&redirect=${encodeURIComponent(targetAfterAuth)}`}
            onClick={rememberPostOnboardingTarget}
          >
            Sign in
          </Link>
        </p>
      </motion.section>

      {/* Frame-0 Fallback before destRect measures */}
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
          className="pointer-events-none overflow-hidden rounded-[14px] bg-[#0f0f0f]"
        >
          <img
            src={posterSrc}
            alt=""
            decoding="sync"
            className="lx-cover-image"
          />
        </div>
      )}

      {/* Foreground Crisp Shared-Element Flight Card (`--ease-glide: cubic-bezier(.5, 0, .1, 1)`) */}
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
            duration: 0.84,
            ease: [0.5, 0, 0.1, 1],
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
          className="pointer-events-none overflow-hidden rounded-[14px] bg-[#0f0f0f] will-change-transform"
        >
          <img
            src={posterSrc}
            alt=""
            decoding="sync"
            fetchPriority="high"
            className="lx-cover-image"
          />
          {morphOrigin?.badgeText && (
            <motion.span
              initial={{ opacity: 1 }}
              animate={{ opacity: 0 }}
              transition={{ duration: 0.32, ease: 'easeOut' }}
              className="absolute bottom-2.5 left-1/2 -translate-x-1/2 rounded-md px-2.5 py-0.5 text-[11px] font-bold shadow-md"
              style={{ backgroundColor: '#14B8A6', color: '#042F2E' }}
            >
              {morphOrigin.badgeText}
            </motion.span>
          )}
        </motion.div>
      )}
    </div>
  );
};
