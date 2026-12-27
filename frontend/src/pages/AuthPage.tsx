import React, { useEffect, useMemo, useState } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { LearnixLogo, LearnixWordmark } from '../components/LearnixLogo';
import { CourseCardData } from '../components/CourseCard';
import { useAuth } from '../context/AuthContext';
import { resolveApiUrl } from '../lib/api';
import { fetchWithClientEdgeCache, peekClientEdgeCache } from '../lib/edgeCache';
import { signInWithDeviceGoogle } from '../lib/googleAuth';
import { isNativeMobile } from '../lib/nativeSecurity';

interface HomeCatalogPreview {
  featuredCourses?: CourseCardData[];
  recentCourses?: CourseCardData[];
  platformSections?: Array<{
    id: string;
    title: string;
    courses: CourseCardData[];
  }>;
}

const HOME_CATALOG_ENDPOINT = '/courses/home';

const FALLBACK_FEED_PALETTES: Array<{
  id: string;
  badge: string;
  title: string;
  gradient: string;
  accent: string;
}> = [
  {
    id: 'fb-1',
    badge: 'SSC & HSC',
    title: 'FINAL REVISION BATCH',
    gradient: 'linear-gradient(135deg, #1d103f 0%, #3b1378 52%, #120a2a 100%)',
    accent: '#a855f7',
  },
  {
    id: 'fb-2',
    badge: 'ADMISSION',
    title: 'ENGINEERING & VARSITY',
    gradient: 'linear-gradient(135deg, #0b243b 0%, #10456e 54%, #071526 100%)',
    accent: '#38bdf8',
  },
  {
    id: 'fb-3',
    badge: 'ACADEMIC',
    title: 'FULL SYLLABUS MASTERY',
    gradient: 'linear-gradient(135deg, #1c2814 0%, #2f4d19 52%, #0e160a 100%)',
    accent: '#84cc16',
  },
  {
    id: 'fb-4',
    badge: 'MEDICAL',
    title: 'PRE-MEDICAL INTENSIVE',
    gradient: 'linear-gradient(135deg, #331024 0%, #631942 52%, #190812 100%)',
    accent: '#f472b6',
  },
];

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

/**
 * 3D Faceted Architectural Brand Monolith (`viewBox="0 0 432 658"`).
 * Matches the extruded geometric portal silhouette so the 16:9 course cover stream
 * emerges cleanly through its right-facing aperture.
 */
function LearnixPortalMonolithSvg() {
  return (
    <svg
      viewBox="0 0 432 658"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      className="lx-cover-feed__mark"
    >
      <defs>
        <linearGradient id="lxMonolithInnerBevel" x1="0" y1="0" x2="156" y2="658" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#6D28D9" />
          <stop offset="50%" stopColor="#5B21B6" />
          <stop offset="100%" stopColor="#4C1D95" />
        </linearGradient>
        <linearGradient id="lxMonolithTopArm" x1="0" y1="0" x2="432" y2="224" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#8B5CF6" />
          <stop offset="55%" stopColor="#7C3AED" />
          <stop offset="100%" stopColor="#6D28D9" />
        </linearGradient>
        <linearGradient id="lxMonolithBottomArm" x1="0" y1="434" x2="432" y2="658" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#8B5CF6" />
          <stop offset="60%" stopColor="#7C3AED" />
          <stop offset="100%" stopColor="#6D28D9" />
        </linearGradient>
      </defs>

      {/* Upper 3D faceted arm with inner notch */}
      <path
        d="M0 0H432V224H274V148H156L0 0Z"
        fill="url(#lxMonolithTopArm)"
      />

      {/* Lower 3D faceted arm with inner notch and subtle architectural base curve */}
      <path
        d="M156 496H274V434H432V624Q216 628 0 658L156 496Z"
        fill="url(#lxMonolithBottomArm)"
      />

      {/* Left recessed 3D perspective bevel pillar */}
      <path
        d="M0 0L156 148V496L0 658V0Z"
        fill="url(#lxMonolithInnerBevel)"
      />
    </svg>
  );
}

function extractCoverUrls(catalog: HomeCatalogPreview | null): string[] {
  if (!catalog) return [];
  const seen = new Set<string>();
  const urls: string[] = [];

  const collect = (items?: CourseCardData[]) => {
    if (!Array.isArray(items)) return;
    for (const c of items) {
      const raw = c?.coverUrl || c?.thumbnailUrl || '';
      const resolved = raw ? resolveApiUrl(raw) : '';
      if (resolved && !seen.has(resolved)) {
        seen.add(resolved);
        urls.push(resolved);
      }
    }
  };

  collect(catalog.recentCourses);
  collect(catalog.featuredCourses);
  if (Array.isArray(catalog.platformSections)) {
    for (const sec of catalog.platformSections) {
      collect(sec?.courses);
    }
  }
  return urls;
}

export const AuthPage: React.FC = () => {
  const location = useLocation();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const { loginWithGoogle } = useAuth();

  const isSignupMode = useMemo(() => {
    if (location.pathname === '/signup') return true;
    if (location.pathname === '/login') return false;
    const m = (searchParams.get('mode') || '').toLowerCase();
    return m === 'register' || m === 'signup';
  }, [location.pathname, searchParams]);

  const [error, setError] = useState('');
  const [googleBusy, setGoogleBusy] = useState(false);
  const [coverUrls, setCoverUrls] = useState<string[]>(() =>
    extractCoverUrls(peekClientEdgeCache<HomeCatalogPreview>(HOME_CATALOG_ENDPOINT))
  );

  const nativeApp = isNativeMobile();
  const incomingRef = (searchParams.get('ref') || '').trim().toUpperCase();
  const rawRedirect = searchParams.get('redirect') || searchParams.get('callbackUrl') || '';
  const safeRedirect =
    rawRedirect.startsWith('/') &&
    !rawRedirect.startsWith('//') &&
    !rawRedirect.startsWith('/auth') &&
    !rawRedirect.startsWith('/login') &&
    !rawRedirect.startsWith('/signup')
      ? rawRedirect
      : '';

  useEffect(() => {
    window.scrollTo(0, 0);
  }, [isSignupMode]);

  useEffect(() => {
    setError('');
  }, [isSignupMode]);

  useEffect(() => {
    if (incomingRef) {
      try {
        localStorage.setItem('learnix_pending_ref', incomingRef);
      } catch {
        // ignore storage restrictions
      }
    }
  }, [incomingRef]);

  useEffect(() => {
    let active = true;
    fetchWithClientEdgeCache<HomeCatalogPreview>(HOME_CATALOG_ENDPOINT, {
      ttlMs: 60_000,
      onRevalidated: (fresh) => {
        if (active) {
          const next = extractCoverUrls(fresh);
          if (next.length > 0) setCoverUrls(next);
        }
      },
    })
      .then((data) => {
        if (!active) return;
        const next = extractCoverUrls(data);
        if (next.length > 0) setCoverUrls(next);
      })
      .catch(() => {
        // Fallback artwork tiles remain seamlessly active
      });

    return () => {
      active = false;
    };
  }, []);

  // Build an 8-item base strip and duplicate it (16 tiles total) so `translate3d(-50%,0,0)` loops seamlessly
  const baseFeedTiles = useMemo(() => {
    if (coverUrls.length > 0) {
      const targetCount = Math.max(8, coverUrls.length);
      const list: Array<{ type: 'image'; key: string; src: string }> = [];
      for (let i = 0; i < targetCount; i += 1) {
        const src = coverUrls[i % coverUrls.length];
        list.push({ type: 'image', key: `img-${i}`, src });
      }
      return list;
    }
    const fallbackList: Array<{
      type: 'fallback';
      key: string;
      badge: string;
      title: string;
      gradient: string;
      accent: string;
    }> = [];
    for (let i = 0; i < 8; i += 1) {
      const item = FALLBACK_FEED_PALETTES[i % FALLBACK_FEED_PALETTES.length];
      fallbackList.push({
        type: 'fallback',
        key: `${item.id}-${i}`,
        badge: item.badge,
        title: item.title,
        gradient: item.gradient,
        accent: item.accent,
      });
    }
    return fallbackList;
  }, [coverUrls]);

  const loopedFeedTiles = useMemo(
    () => [
      ...baseFeedTiles.map((t) => ({ ...t, loopKey: `a-${t.key}` })),
      ...baseFeedTiles.map((t) => ({ ...t, loopKey: `b-${t.key}` })),
    ],
    [baseFeedTiles]
  );

  const switchHref = useMemo(() => {
    const nextQuery = new URLSearchParams();
    if (safeRedirect) nextQuery.set('redirect', safeRedirect);
    if (incomingRef) nextQuery.set('ref', incomingRef);
    const qs = nextQuery.toString();
    const targetPath = isSignupMode ? '/login' : '/signup';
    return qs ? `${targetPath}?${qs}` : targetPath;
  }, [isSignupMode, safeRedirect, incomingRef]);

  const handleContinueWithGoogle = async () => {
    setError('');
    setGoogleBusy(true);
    if (safeRedirect) {
      try {
        sessionStorage.setItem('learnix_post_onboarding_redirect', safeRedirect);
      } catch {
        // ignore storage restrictions
      }
    }
    try {
      const credential = await signInWithDeviceGoogle();
      const signedInUser = await loginWithGoogle(credential);
      if (signedInUser.role !== 'ADMIN' && signedInUser.onboardingCompleted === false) {
        navigate('/onboarding', { replace: true });
        return;
      }
      try {
        sessionStorage.removeItem('learnix_post_onboarding_redirect');
      } catch {
        // ignore
      }
      navigate(safeRedirect || (signedInUser.role === 'ADMIN' ? '/admin' : '/'), {
        replace: true,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Google Sign-In could not complete.');
    } finally {
      setGoogleBusy(false);
    }
  };

  return (
    <div className="lx-login-screen lx-login-screen--feed select-none">
      {/* Top-Left Brand Home Link */}
      {nativeApp ? (
        <div className="lx-login-screen__home">
          <LearnixLogo size={32} />
          <LearnixWordmark height={19} isDark />
        </div>
      ) : (
        <Link to="/" aria-label="Learnix home" className="lx-login-screen__home group">
          <LearnixLogo
            size={32}
            className="transition-transform duration-200 group-hover:scale-105"
          />
          <LearnixWordmark height={19} isDark />
        </Link>
      )}

      {/* Right-Side 3D Monolith Portal & Continuous Course Cover Stream */}
      <div className="lx-cover-feed" aria-hidden="true">
        <div className="lx-cover-feed__strip">
          <div className="lx-cover-feed__track">
            {loopedFeedTiles.map((tile) => (
              <span key={tile.loopKey} className="lx-cover-feed__cover">
                {tile.type === 'image' ? (
                  <img
                    src={tile.src}
                    alt=""
                    width={1920}
                    height={1080}
                    loading="eager"
                    decoding="async"
                    draggable={false}
                    className="lx-cover-image"
                  />
                ) : (
                  <span
                    className="flex h-full w-full flex-col justify-end p-4"
                    style={{ background: tile.gradient }}
                  >
                    <span
                      className="mb-1.5 inline-flex w-fit rounded px-2 py-0.5 text-[10px] font-extrabold tracking-wider text-black"
                      style={{ backgroundColor: tile.accent }}
                    >
                      {tile.badge}
                    </span>
                    <span className="text-sm font-extrabold tracking-tight text-white/95 leading-snug">
                      {tile.title}
                    </span>
                  </span>
                )}
              </span>
            ))}
          </div>
        </div>

        <LearnixPortalMonolithSvg />
      </div>

      {/* Left Google-Only Authentication Panel */}
      <AnimatePresence mode="wait" initial={false}>
        <motion.section
          key={isSignupMode ? 'signup' : 'login'}
          initial={{ opacity: 0, y: 14 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -10 }}
          transition={{ duration: 0.38, ease: [0.22, 1, 0.36, 1] }}
          className="lx-login-screen__panel"
        >
          <h1>{isSignupMode ? 'Create your account' : 'Welcome back'}</h1>

          {incomingRef && (
            <div className="mb-4 inline-flex items-center gap-2 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-3.5 py-1 text-xs font-semibold text-emerald-300">
              <span>Referral code active:</span>
              <strong className="font-bold tracking-wide text-emerald-200">{incomingRef}</strong>
            </div>
          )}

          <p className="lx-login-screen__lead">
            {isSignupMode
              ? 'Your Google account is all you need. There is no password to make up.'
              : 'Sign in with the Google account you signed up with.'}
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
              {googleBusy ? (
                <span className="lx-login-google-button__spinner" aria-hidden="true" />
              ) : (
                <MaterialArrowForwardSvg />
              )}
            </button>
          </div>

          {error && (
            <p className="mt-3.5 text-sm font-medium text-rose-400">{error}</p>
          )}

          <p className="lx-login-screen__switch">
            {isSignupMode ? 'Already have an account? ' : 'New to Learnix? '}
            <Link to={switchHref}>
              {isSignupMode ? 'Sign in' : 'Sign up'}
            </Link>
          </p>
        </motion.section>
      </AnimatePresence>
    </div>
  );
};
