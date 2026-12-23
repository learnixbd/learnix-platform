import { useEffect, useState } from 'react';

export type LearnixTheme = 'light' | 'dark';

const THEME_STORAGE_KEY = 'learnix_theme';
const THEME_EVENT = 'learnix:theme-change';

export function getStoredTheme(): LearnixTheme {
  if (typeof window === 'undefined') return 'light';
  try {
    const saved = window.localStorage.getItem(THEME_STORAGE_KEY);
    return saved === 'dark' ? 'dark' : 'light';
  } catch {
    return 'light';
  }
}

export function applyTheme(theme: LearnixTheme): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  root.dataset.theme = theme;
  root.classList.toggle('dark', theme === 'dark');
  root.style.colorScheme = theme;
  try {
    window.localStorage.setItem(THEME_STORAGE_KEY, theme);
  } catch {
    // ignore storage errors
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent<LearnixTheme>(THEME_EVENT, { detail: theme }));
  }
}

export function toggleStoredTheme(): LearnixTheme {
  const next: LearnixTheme = getStoredTheme() === 'dark' ? 'light' : 'dark';
  applyTheme(next);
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
