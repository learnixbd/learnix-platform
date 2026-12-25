import React, { useState } from 'react';
import { X } from 'lucide-react';
import { useLearnixTheme } from '../lib/theme';

type FooterDocKey = 'help' | 'contact' | 'terms' | 'privacy' | 'cookies' | 'dmca';

interface FooterDocContent {
  title: string;
  body: string[];
}

const FOOTER_DOCS: Record<FooterDocKey, FooterDocContent> = {
  help: {
    title: 'Help Center',
    body: [
      'Browse courses by batch or subject from the Home and Courses pages. Enroll in any free or paid course to unlock video lectures, notes, and exams.',
      'For the best playback experience on mobile, use the official Learnix Android app with offline download support.',
    ],
  },
  contact: {
    title: 'Contact Us',
    body: [
      'Have a question, course request, or content removal inquiry? Reach our support team directly.',
      'Email: support@learnix.krishnodiaraisaobayedhighschool.site',
      'Website: https://learnix.krishnodiaraisaobayedhighschool.site',
    ],
  },
  terms: {
    title: 'Terms of Use',
    body: [
      'Learnix organizes publicly available and partner educational resources into structured study tracks for students.',
      'Account sharing, unauthorized redistribution, or automated scraping of platform content is not permitted.',
    ],
  },
  privacy: {
    title: 'Privacy Policy',
    body: [
      'We collect only the account details needed for sign-in, course enrollment, exam progress, and playback sync.',
      'We do not sell personal student data to third parties.',
    ],
  },
  cookies: {
    title: 'Cookies & Storage',
    body: [
      'Learnix uses essential session tokens and local preferences (such as dark/light theme and playback position) to keep you signed in and remember your settings.',
    ],
  },
  dmca: {
    title: 'DMCA & Copyright',
    body: [
      'Learnix hosts and owns none of the videos or notes. They all come from external providers. We only put them in order.',
      'If something here is yours and you want it removed, contact support@learnix.krishnodiaraisaobayedhighschool.site with the relevant course or lesson link and we will take it down promptly.',
    ],
  },
};

const FOOTER_LINKS: Array<{ key: FooterDocKey; label: string }> = [
  { key: 'help', label: 'Help' },
  { key: 'contact', label: 'Contact' },
  { key: 'terms', label: 'Terms' },
  { key: 'privacy', label: 'Privacy' },
  { key: 'cookies', label: 'Cookies' },
  { key: 'dmca', label: 'DMCA & Copyright' },
];

export const Footer: React.FC = () => {
  const [theme] = useLearnixTheme();
  const isDark = theme === 'dark';
  const [activeDoc, setActiveDoc] = useState<FooterDocKey | null>(null);

  return (
    <>
      <footer
        className={`mt-12 border-t transition-colors ${
          isDark ? 'border-white/10 bg-[#060918]' : 'border-slate-200 bg-white'
        }`}
      >
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 py-8">
          <nav aria-label="Footer navigation" className="flex flex-wrap items-center gap-x-6 gap-y-2">
            {FOOTER_LINKS.map((item) => (
              <button
                key={item.key}
                type="button"
                onClick={() => setActiveDoc(item.key)}
                className={`text-sm font-semibold transition-colors cursor-pointer ${
                  isDark
                    ? 'text-slate-100 hover:text-indigo-400'
                    : 'text-slate-900 hover:text-indigo-600'
                }`}
              >
                {item.label}
              </button>
            ))}
          </nav>

          <p
            className={`mt-4 max-w-2xl text-xs sm:text-[13px] leading-relaxed ${
              isDark ? 'text-slate-400' : 'text-slate-600'
            }`}
          >
            Learnix hosts and owns none of the videos or notes. They all come from external providers.
            We only put them in order. If something here is yours, we take it down when you ask.
          </p>

          <p className={`mt-4 text-xs sm:text-[13px] ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
            &copy; 2026 Learnix
          </p>
        </div>
      </footer>

      {activeDoc && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4"
          onClick={() => setActiveDoc(null)}
        >
          <div
            className={`w-full max-w-md rounded-2xl border p-6 shadow-2xl ${
              isDark
                ? 'border-white/10 bg-[#0b1124] text-slate-100'
                : 'border-slate-200 bg-white text-slate-900'
            }`}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-4">
              <h3 className="text-lg font-bold">{FOOTER_DOCS[activeDoc].title}</h3>
              <button
                type="button"
                onClick={() => setActiveDoc(null)}
                aria-label="Close"
                className={`rounded-full p-1.5 transition-colors ${
                  isDark ? 'text-slate-400 hover:bg-white/10 hover:text-white' : 'text-slate-500 hover:bg-slate-100 hover:text-slate-900'
                }`}
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="mt-4 space-y-3">
              {FOOTER_DOCS[activeDoc].body.map((line, idx) => (
                <p
                  key={idx}
                  className={`text-sm leading-relaxed ${
                    isDark ? 'text-slate-300' : 'text-slate-600'
                  }`}
                >
                  {line}
                </p>
              ))}
            </div>
          </div>
        </div>
      )}
    </>
  );
};
