import { useEffect, useState } from 'react';

export type LearnixLanguage = 'en' | 'bn';

const LANG_STORAGE_KEY = 'learnix_lang';
const LANG_EVENT = 'learnix:lang-change';

export function getStoredLanguage(): LearnixLanguage {
  if (typeof window === 'undefined') return 'en';
  try {
    const saved = window.localStorage.getItem(LANG_STORAGE_KEY);
    return saved === 'bn' ? 'bn' : 'en';
  } catch {
    return 'en';
  }
}

export function applyLanguage(lang: LearnixLanguage): void {
  if (typeof document !== 'undefined') {
    document.documentElement.lang = lang;
  }
  try {
    window.localStorage.setItem(LANG_STORAGE_KEY, lang);
  } catch {
    // ignore storage errors
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent<LearnixLanguage>(LANG_EVENT, { detail: lang }));
  }
}

export function useLearnixLanguage(): [LearnixLanguage, (lang: LearnixLanguage) => void, () => void] {
  const [lang, setLangState] = useState<LearnixLanguage>(() => getStoredLanguage());

  useEffect(() => {
    if (typeof document !== 'undefined') {
      document.documentElement.lang = lang;
    }

    const onCustomEvent = (e: Event) => {
      const detail = (e as CustomEvent<LearnixLanguage>).detail;
      if (detail === 'en' || detail === 'bn') {
        setLangState(detail);
      }
    };

    const onStorage = (e: StorageEvent) => {
      if (e.key === LANG_STORAGE_KEY) {
        setLangState(e.newValue === 'bn' ? 'bn' : 'en');
      }
    };

    window.addEventListener(LANG_EVENT, onCustomEvent);
    window.addEventListener('storage', onStorage);
    return () => {
      window.removeEventListener(LANG_EVENT, onCustomEvent);
      window.removeEventListener('storage', onStorage);
    };
  }, [lang]);

  const setLang = (next: LearnixLanguage) => {
    applyLanguage(next);
    setLangState(next);
  };

  const toggleLang = () => {
    setLang(lang === 'en' ? 'bn' : 'en');
  };

  return [lang, setLang, toggleLang];
}
