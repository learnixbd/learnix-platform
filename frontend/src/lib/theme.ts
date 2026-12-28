import { useEffect, useState } from 'react';
import { isNativeMobile } from './nativeSecurity';

export type LearnixTheme = 'light' | 'dark';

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

export function applyTheme(theme: LearnixTheme, animate = false, persist = false): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;

  const update = () => {
    root.classList.add('theme-switching');
    commitThemeDom(theme);
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        root.classList.remove('theme-switching');
      });
    });
  };

  const docWithVT = document as Document & {
    startViewTransition?: (cb: () => void) => { finished: Promise<void> };
  };

  if (animate && typeof docWithVT.startViewTransition === 'function') {
    try {
      docWithVT.startViewTransition(() => {
        commitThemeDom(theme);
      });
    } catch {
      update();
    }
  } else if (animate) {
    update();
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

export function toggleStoredTheme(): LearnixTheme {
  const next: LearnixTheme = getStoredTheme() === 'dark' ? 'light' : 'dark';
  applyTheme(next, true, true);
  return next;
}

export function useLearnixTheme(): [LearnixTheme, () => LearnixTheme] {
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

  const toggle = () => {
    const next = toggleStoredTheme();
    setTheme(next);
    return next;
  };

  return [theme, toggle];
}
