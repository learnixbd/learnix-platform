import React from 'react';
import { Link } from 'react-router-dom';
import { useLearnixTheme } from '../lib/theme';
import { usePlatformConfig } from '../lib/platformConfig';

const FOOTER_LINKS: Array<{ to: string; label: string }> = [
  { to: '/help', label: 'Help' },
  { to: '/contact', label: 'Contact' },
  { to: '/terms', label: 'Terms' },
  { to: '/privacy', label: 'Privacy' },
  { to: '/cookies', label: 'Cookies' },
  { to: '/dmca', label: 'DMCA & Copyright' },
];

export const Footer: React.FC = () => {
  const [theme] = useLearnixTheme();
  const { config } = usePlatformConfig();
  const isDark = theme === 'dark';

  return (
    <footer
      className={`mt-12 border-t transition-colors ${
        isDark ? 'border-white/10 bg-[#060918]' : 'border-slate-200 bg-white'
      }`}
    >
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 py-8">
        <nav aria-label="Footer navigation" className="flex flex-wrap items-center gap-x-6 gap-y-2">
          {FOOTER_LINKS.map((item) => (
            <Link
              key={item.to}
              to={item.to}
              className={`text-sm font-semibold transition-colors ${
                isDark
                  ? 'text-slate-100 hover:text-indigo-400'
                  : 'text-slate-900 hover:text-indigo-600'
              }`}
            >
              {item.label}
            </Link>
          ))}
        </nav>

        {config.footerDisclaimer && (
          <p
            className={`mt-4 max-w-2xl text-xs sm:text-[13px] leading-relaxed ${
              isDark ? 'text-slate-400' : 'text-slate-600'
            }`}
          >
            {config.footerDisclaimer}
          </p>
        )}

        <p className={`mt-4 text-xs sm:text-[13px] ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
          {config.copyrightText || '© 2026 Learnix'}
        </p>
      </div>
    </footer>
  );
};
