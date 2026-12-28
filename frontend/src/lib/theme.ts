import { useEffect, useState } from 'react';
import { isNativeMobile } from './nativeSecurity';

export type LearnixTheme = 'light' | 'dark';

export interface ThemeOriginEventLike {
  clientX?: number;
  clientY?: number;
  currentTarget?: EventTarget | null;
}

const THEME_STORAGE_KEY = '__ui_cm_pref__';
const LEGACY_THEME_KEY = 'learnix_theme_v2';
const THEME_EVENT = 'learnix:theme-change';

/**
 * Platform-aware default theme:
 * - Website (Desktop & Mobile Web Browsers): defaults to 'dark'
 * - Mobile App (Native / Capacitor Android): defaults to 'light'
 */
export function getDefaultPlatformTheme(): LearnixTheme {
  return isNativeMobile() ? 'light' : 'dark';
}

export function getStoredTheme(): LearnixTheme {
  const fallback = getDefaultPlatformTheme();
  if (typeof window === 'undefined') return fallback;
  try {
    let saved = window.localStorage.getItem(THEME_STORAGE_KEY);
    const legacy = window.localStorage.getItem(LEGACY_THEME_KEY);
    if (legacy !== null) {
      window.localStorage.removeItem(LEGACY_THEME_KEY);
      if (!saved && (legacy === 'dark' || legacy === 'light')) {
        saved = legacy;
        window.localStorage.setItem(THEME_STORAGE_KEY, legacy);
      }
    }
    if (saved === 'dark' || saved === 'light') {
      return saved;
    }
    return fallback;
  } catch {
    return fallback;
  }
}

function commitThemeDom(theme: LearnixTheme): void {
  const root = document.documentElement;
  root.dataset.theme = theme;
  root.classList.toggle('dark', theme === 'dark');
  root.style.colorScheme = theme;
  const metaTheme = document.querySelector('meta[name="theme-color"]');
  if (metaTheme) {
    metaTheme.setAttribute('content', theme === 'dark' ? '#060918' : '#FFFFFF');
  }
}

function resolveToggleOriginPoint(origin?: ThemeOriginEventLike): { x: number; y: number } {
  if (typeof window === 'undefined') return { x: 0, y: 0 };

  const targetEl =
    origin?.currentTarget && origin.currentTarget instanceof Element
      ? origin.currentTarget
      : typeof document !== 'undefined'
        ? document.querySelector('[data-lx-theme-toggle="true"]')
        : null;

  if (targetEl) {
    const rect = targetEl.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0) {
      return {
        x: rect.left + rect.width / 2,
        y: rect.top + rect.height / 2,
      };
    }
  }

  if (
    origin &&
    typeof origin.clientX === 'number' &&
    typeof origin.clientY === 'number' &&
    (origin.clientX > 0 || origin.clientY > 0)
  ) {
    return { x: origin.clientX, y: origin.clientY };
  }

  return {
    x: Math.max(24, window.innerWidth - 36),
    y: 28,
  };
}

export function applyTheme(
  theme: LearnixTheme,
  animate = false,
  persist = false,
  origin?: ThemeOriginEventLike
): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  const prevTheme: LearnixTheme = root.dataset.theme === 'light' ? 'light' : 'dark';

  const updateImmediate = () => {
    root.classList.add('theme-switching');
    commitThemeDom(theme);
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        root.classList.remove('theme-switching');
      });
    });
  };

  const docWithVT = document as Document & {
    startViewTransition?: (cb: () => void) => {
      ready: Promise<void>;
      finished: Promise<void>;
    };
  };

  const prefersReducedMotion =
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  if (
    animate &&
    prevTheme !== theme &&
    !prefersReducedMotion &&
    typeof docWithVT.startViewTransition === 'function' &&
    typeof root.animate === 'function'
  ) {
    try {
      const { x: cx, y: cy } = resolveToggleOriginPoint(origin);
      const maxDx = Math.max(cx, window.innerWidth - cx);
      const maxDy = Math.max(cy, window.innerHeight - cy);
      const maxRadius = Math.hypot(maxDx, maxDy);
      const fromDarkToLight = prevTheme === 'dark' && theme === 'light';

      root.dataset.vtDir = fromDarkToLight ? 'to-light' : 'to-dark';
      root.classList.add('theme-switching');

      const vt = docWithVT.startViewTransition(() => {
        commitThemeDom(theme);
      });

      vt.ready
        .then(() => {
          root.animate(
            {
              clipPath: fromDarkToLight
                ? [`circle(${maxRadius}px at ${cx}px ${cy}px)`, `circle(0px at ${cx}px ${cy}px)`]
                : [`circle(0px at ${cx}px ${cy}px)`, `circle(${maxRadius}px at ${cx}px ${cy}px)`],
            },
            {
              duration: 460,
              easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
              fill: 'forwards',
              pseudoElement: fromDarkToLight
                ? '::view-transition-old(root)'
                : '::view-transition-new(root)',
            }
          );
        })
        .catch(() => {
          // ignore cancelled view transition
        });

      vt.finished
        .catch(() => {})
        .finally(() => {
          delete root.dataset.vtDir;
          root.classList.remove('theme-switching');
        });
    } catch {
      delete root.dataset.vtDir;
      updateImmediate();
    }
  } else if (animate) {
    updateImmediate();
  } else {
    commitThemeDom(theme);
  }

  if (persist) {
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, theme);
    } catch {
      // ignore storage errors
    }
  }

  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent<LearnixTheme>(THEME_EVENT, { detail: theme }));
  }
}

export function toggleStoredTheme(origin?: ThemeOriginEventLike): LearnixTheme {
  const next: LearnixTheme = getStoredTheme() === 'dark' ? 'light' : 'dark';
  applyTheme(next, true, true, origin);
  return next;
}

export function useLearnixTheme(): [
  LearnixTheme,
  (origin?: ThemeOriginEventLike) => LearnixTheme,
] {
  const [theme, setTheme] = useState<LearnixTheme>(() => getStoredTheme());

  useEffect(() => {
    const onThemeChange = (evt: Event) => {
      const detail = (evt as CustomEvent<LearnixTheme>).detail;
      if (detail === 'light' || detail === 'dark') {
        setTheme(detail);
      } else {
        setTheme(getStoredTheme());
      }
    };
    window.addEventListener(THEME_EVENT, onThemeChange);
    return () => window.removeEventListener(THEME_EVENT, onThemeChange);
  }, []);

  const toggle = (origin?: ThemeOriginEventLike) => {
    const next = toggleStoredTheme(origin);
    setTheme(next);
    return next;
  };

  return [theme, toggle];
}
