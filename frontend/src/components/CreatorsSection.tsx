import React from 'react';
import { Link } from 'react-router-dom';
import { useLearnixTheme } from '../lib/theme';

interface CreatorItem {
  id: string;
  name: string;
  query: string;
  renderLogo: () => React.ReactNode;
}

const CREATORS: CreatorItem[] = [
  {
    id: 'acs',
    name: 'ACS',
    query: 'ACS',
    renderLogo: () => (
      <svg viewBox="0 0 120 64" className="w-20 h-12" aria-hidden="true">
        <path
          d="M14 45 L25 18 L30 18 L41 45 L35.5 45 L27.5 24.5 L19.5 45 Z"
          fill="#263238"
        />
        <path
          d="M64 23 C58 19 48 20 44 27 C40 34 44 43 53 45 C58 46 62 44 65 41 L61 37 C59 39 56 40 53 39.5 C48.5 38.5 46.5 33.5 49 29 C51.5 24.5 57.5 24 61 27 Z"
          fill="#263238"
        />
        <path
          d="M89 23 C85 19.5 76 19 71 23 C66 27 68 33 75 34.5 L81 36 C85 37 86 39 83.5 41 C80.5 43 74.5 42.5 71 39 L67 43 C72 47 82 48 88 43.5 C93.5 39.5 92 32.5 84 30.5 L78 29 C74.5 28 74 26 76 24.8 C78.5 23.3 83.5 24 86 26.5 Z"
          fill="#263238"
        />
        <path
          d="M57 50 Q80 51 96 34"
          fill="none"
          stroke="#38BDF8"
          strokeWidth="4"
          strokeLinecap="round"
        />
        <path d="M90 31 L101 29 L98 40 Z" fill="#38BDF8" />
      </svg>
    ),
  },
  {
    id: 'udvash',
    name: 'Udvash',
    query: 'Udvas',
    renderLogo: () => (
      <svg viewBox="0 0 120 74" className="w-20 h-14" aria-hidden="true">
        <rect x="8" y="8" width="46" height="58" rx="3" fill="none" stroke="#1E293B" strokeWidth="2.5" />
        <path d="M21 38 L21 49 C21 56 26 60 31 60 C36 60 41 56 41 49 L41 38 L35 38 L35 49 C35 52 33.5 54 31 54 C28.5 54 27 52 27 49 L27 38 Z" fill="#1E293B" />
        <path d="M31 13 C26 21 23 28 28 36 C32 31 35 24 31 13 Z" fill="#FACC15" />
        <path d="M35 19 C32 25 31 31 35 36 C39 32 40 25 35 19 Z" fill="#EF4444" />
        <path d="M26 22 C23 27 23 32 27 36 C28 31 28 26 26 22 Z" fill="#9333EA" />

        <rect x="66" y="8" width="46" height="58" rx="3" fill="none" stroke="#1E293B" strokeWidth="2.5" />
        <path d="M89 15 C84 18 82 23 85 28 L89 24 L93 28 C96 23 94 18 89 15 Z" fill="#9333EA" />
        <path d="M80 21 C76 26 78 36 89 41 C100 36 102 26 98 21 C94 25 91 27 89 27 C87 27 84 25 80 21 Z" fill="#EF4444" />
        <path d="M83 18 C82 22 84 26 89 28 C94 26 96 22 95 18 C92 21 90 22 89 22 C88 22 86 21 83 18 Z" fill="#FACC15" />
        <path d="M76 31 C76 42 82 46 89 46 C96 46 102 42 102 31" fill="none" stroke="#1E293B" strokeWidth="2.5" strokeLinecap="round" />
        <path d="M89 46 L89 53 C89 59 77 54 71 58" fill="none" stroke="#1E293B" strokeWidth="2.5" strokeLinecap="round" />
      </svg>
    ),
  },
  {
    id: 'redwans-method',
    name: "Redwan's Method",
    query: 'Redwan',
    renderLogo: () => (
      <svg viewBox="0 0 100 100" className="w-16 h-16" aria-hidden="true">
        <path
          d="M48 10 L20 26 L20 74 L28 79 L28 31 L48 20 L48 45 L33 53 L33 82 L41 87 L41 58 L48 54 L48 10 Z"
          fill="#0F172A"
        />
        <path
          d="M52 10 L80 26 L80 74 L52 90 L52 80 L72 69 L72 31 L52 20 Z"
          fill="#0284C7"
        />
        <path
          d="M52 30 L64 37 L64 63 L52 70 L52 60 L56 58 L56 42 L52 40 Z"
          fill="#0284C7"
        />
      </svg>
    ),
  },
  {
    id: 'fahads-tutorial',
    name: "Fahad's Tutorial",
    query: 'Fahad',
    renderLogo: () => (
      <div className="flex flex-col items-center justify-center text-center">
        <span className="text-xl font-black tracking-tight text-emerald-600">FT</span>
        <span className="text-[10px] font-bold uppercase tracking-wider text-slate-700 mt-0.5">
          Fahad&apos;s
        </span>
      </div>
    ),
  },
  {
    id: '10ms',
    name: '10MS',
    query: '10MS',
    renderLogo: () => (
      <div className="flex items-center justify-center">
        <span className="text-2xl font-black tracking-tight text-rose-600">10</span>
        <span className="text-xl font-extrabold tracking-tight text-slate-900">MS</span>
      </div>
    ),
  },
  {
    id: 'hulkenstein',
    name: 'Hulkenstein',
    query: 'Hulken',
    renderLogo: () => (
      <div className="flex flex-col items-center justify-center text-center">
        <span className="text-xl font-black tracking-tight text-violet-700">H</span>
        <span className="text-[10px] font-bold uppercase tracking-wider text-slate-700 mt-0.5">
          Hulkenstein
        </span>
      </div>
    ),
  },
];

export const CreatorsSection: React.FC = () => {
  const [theme] = useLearnixTheme();
  const isDark = theme === 'dark';

  return (
    <section className="space-y-5 pt-4">
      <h2
        className={`font-display text-xl sm:text-2xl font-bold ${
          isDark ? 'text-white' : 'text-slate-900'
        }`}
      >
        Creators
      </h2>

      <div className="no-scrollbar flex items-start gap-5 sm:gap-7 overflow-x-auto pb-2">
        {CREATORS.map((creator) => (
          <Link
            key={creator.id}
            to={`/courses?q=${encodeURIComponent(creator.query)}`}
            className="group flex shrink-0 flex-col items-center"
          >
            <div
              className={`flex h-28 w-28 sm:h-32 sm:w-32 items-center justify-center rounded-full bg-white p-4 transition-transform duration-200 group-hover:scale-105 ${
                isDark
                  ? 'shadow-lg shadow-black/40 ring-1 ring-white/10'
                  : 'border border-slate-200 shadow-sm'
              }`}
            >
              {creator.renderLogo()}
            </div>
            <span
              className={`mt-2.5 text-center text-xs sm:text-sm font-medium transition-colors ${
                isDark
                  ? 'text-slate-300 group-hover:text-white'
                  : 'text-slate-700 group-hover:text-slate-950'
              }`}
            >
              {creator.name}
            </span>
          </Link>
        ))}
      </div>
    </section>
  );
};
