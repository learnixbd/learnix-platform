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

type ShowcaseTile =
  | { type: 'image'; key: string; src: string }
  | {
      type: 'fallback';
      key: string;
      badge: string;
      title: string;
      subtitle: string;
      gradient: string;
      accent: string;
    };

const HOME_CATALOG_ENDPOINT = '/courses/home';

const FALLBACK_SHOWCASE_TILES: Array<{
  id: string;
  badge: string;
  title: string;
  subtitle: string;
  gradient: string;
  accent: string;
}> = [
  {
    id: 'fb-1',
    badge: 'SSC & HSC',
    title: 'FINAL REVISION BATCH',
    subtitle: 'Complete Board Mastery',
    gradient: 'linear-gradient(135deg, #1f1147 0%, #431887 52%, #110926 100%)',
    accent: '#c084fc',
  },
  {
    id: 'fb-2',
    badge: 'ADMISSION',
    title: 'ENGINEERING & VARSITY',
    subtitle: 'Concept to Question Bank',
    gradient: 'linear-gradient(135deg, #0c2340 0%, #134b7a 54%, #071426 100%)',
    accent: '#38bdf8',
  },
  {
    id: 'fb-3',
    badge: 'SCIENCE',
    title: 'ACADEMIC FULL TRACK',
    subtitle: 'Physics · Chemistry · Math',
    gradient: 'linear-gradient(135deg, #112924 0%, #155e54 52%, #081715 100%)',
    accent: '#2dd4bf',
  },
  {
    id: 'fb-4',
    badge: 'MEDICAL',
    title: 'PRE-MEDICAL INTENSIVE',
    subtitle: 'Biology & GK Precision',
    gradient: 'linear-gradient(135deg, #34112b 0%, #6b1d4f 52%, #170713 100%)',
    accent: '#f472b6',
  },
  {
    id: 'fb-5',
    badge: 'FOUNDATION',
    title: 'SMART EXAM PRACTICE',
    subtitle: 'Live MCQ & Analytics',
    gradient: 'linear-gradient(135deg, #1b1d3a 0%, #312e81 54%, #0d0f22 100%)',
    accent: '#818cf8',
  },
  {
    id: 'fb-6',
    badge: 'PREMIUM',
    title: 'CRASH COURSE SERIES',
    subtitle: 'Structured HD Lectures',
    gradient: 'linear-gradient(135deg, #271739 0%, #581c87 52%, #12091d 100%)',
    accent: '#e879f9',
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

function renderShowcaseTile(tile: ShowcaseTile & { loopKey: string }) {
  return (
    <span key={tile.loopKey} className="lx-showcase-card">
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
          className="flex h-full w-full flex-col justify-between p-3.5 sm:p-4"
          style={{ background: tile.gradient }}
        >
          <span
            className="inline-flex w-fit rounded-md px-2 py-0.5 text-[9.5px] font-extrabold tracking-wider text-slate-950"
            style={{ backgroundColor: tile.accent }}
          >
            {tile.badge}
          </span>
          <span className="block">
            <span className="block text-xs sm:text-[13.5px] font-extrabold tracking-tight text-white leading-tight">
              {tile.title}
            </span>
            <span className="mt-0.5 block text-[10.5px] font-medium text-white/65">
              {tile.subtitle}
            </span>
          </span>
        </span>
      )}
    </span>
  );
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

  // Build 3 distinct staggered rails so each row showcases varied course covers cleanly
  const rails = useMemo(() => {
    const pool: ShowcaseTile[] = [];
    if (coverUrls.length > 0) {
      const minLen = Math.max(6, coverUrls.length);
      for (let i = 0; i < minLen; i += 1) {
        pool.push({
          type: 'image',
          key: `real-${i}`,
          src: coverUrls[i % coverUrls.length],
        });
      }
      // Interleave subtle rich editorial cards if catalog currently has very few courses so rows look varied & lush
      if (coverUrls.length < 4) {
        for (let i = 0; i < 3; i += 1) {
          const fb = FALLBACK_SHOWCASE_TILES[i];
          pool.splice(i * 2 + 1, 0, {
            type: 'fallback',
            key: `mix-${fb.id}`,
            badge: fb.badge,
            title: fb.title,
            subtitle: fb.subtitle,
            gradient: fb.gradient,
            accent: fb.accent,
          });
        }
      }
    } else {
      for (let i = 0; i < FALLBACK_SHOWCASE_TILES.length; i += 1) {
        const fb = FALLBACK_SHOWCASE_TILES[i];
        pool.push({
          type: 'fallback',
          key: fb.id,
          badge: fb.badge,
          title: fb.title,
          subtitle: fb.subtitle,
          gradient: fb.gradient,
          accent: fb.accent,
        });
      }
    }

    const buildLoopedRow = (offset: number, rowId: string) => {
      const rowBase: ShowcaseTile[] = [];
      const len = Math.max(6, pool.length);
      for (let i = 0; i < len; i += 1) {
        rowBase.push(pool[(i + offset) % pool.length]);
      }
      return [
        ...rowBase.map((t, idx) => ({ ...t, loopKey: `${rowId}-a-${idx}` })),
        ...rowBase.map((t, idx) => ({ ...t, loopKey: `${rowId}-b-${idx}` })),
      ];
    };

    return [
      buildLoopedRow(0, 'r0'),
      buildLoopedRow(1, 'r1'),
      buildLoopedRow(2, 'r2'),
    ];
  }, [coverUrls]);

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
      {/* Gorgeous Soft Aurora & Micro-Grid Ambient Backdrop */}
      <div className="lx-auth-ambient" aria-hidden="true">
        <span className="lx-auth-ambient__aurora lx-auth-ambient__aurora--one" />
        <span className="lx-auth-ambient__aurora lx-auth-ambient__aurora--two" />
        <span className="lx-auth-ambient__aurora lx-auth-ambient__aurora--three" />
        <span className="lx-auth-ambient__grid" />
      </div>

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

      {/* Original Learnix Orbital Glass & Multi-Rail Cinema Showcase (No "C" Monolith) */}
      <div className="lx-showcase" aria-hidden="true">
        <div className="lx-showcase__stage">
          <div className="lx-showcase__planes">
            <div className="lx-showcase__rail lx-showcase__rail--slow">
              {rails[0].map(renderShowcaseTile)}
            </div>
            <div className="lx-showcase__rail lx-showcase__rail--reverse">
              {rails[1].map(renderShowcaseTile)}
            </div>
            <div className="lx-showcase__rail lx-showcase__rail--med lx-showcase__rail--desktop-only">
              {rails[2].map(renderShowcaseTile)}
            </div>
          </div>
        </div>

        {/* Floating Frosted-Glass Orbital Core Medallion Featuring Official Learnix Emblem */}
        <div className="lx-showcase__core">
          <span className="lx-showcase__halo" />
          <span className="lx-showcase__orbit lx-showcase__orbit--outer">
            <span className="lx-showcase__orbit-node lx-showcase__orbit-node--top" />
            <span className="lx-showcase__orbit-node lx-showcase__orbit-node--bottom" />
          </span>
          <span className="lx-showcase__orbit lx-showcase__orbit--inner" />
          <div className="lx-showcase__medallion">
            <div className="lx-showcase__medallion-inner">
              <LearnixLogo size={74} className="lx-showcase__brand-logo" />
            </div>
          </div>
        </div>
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
            <div className="mb-4 inline-flex items-center gap-2 rounded-full border border-violet-400/30 bg-violet-500/12 px-3.5 py-1 text-xs font-semibold text-violet-200">
              <span>Referral code active:</span>
              <strong className="font-bold tracking-wide text-white">{incomingRef}</strong>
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
