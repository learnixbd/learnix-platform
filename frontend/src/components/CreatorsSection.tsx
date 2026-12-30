import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { resolveApiUrl } from '../lib/api';
import {
  fetchWithClientEdgeCache,
  peekClientEdgeCache,
  prefetchClientEdgeCache,
} from '../lib/edgeCache';
import { useAuth } from '../context/AuthContext';
import { useLearnixTheme } from '../lib/theme';
import { usePlatformConfig } from '../lib/platformConfig';
import { HoverScrollRow } from './HoverScrollRow';

export interface CreatorProfileSummary {
  id?: string;
  slug: string;
  name: string;
  subtitle?: string | null;
  bio?: string | null;
  kind: 'CREATOR' | 'TEACHER';
  avatarUrl?: string | null;
  badgeBg?: string;
  accentColor?: string;
  courseCount: number;
  totalLessons: number;
}

const DEFAULT_CREATORS: CreatorProfileSummary[] = [
  { slug: 'acs', name: 'ACS', kind: 'CREATOR', courseCount: 0, totalLessons: 0 },
  { slug: 'acs-future-school', name: 'ACS Future School', kind: 'CREATOR', courseCount: 0, totalLessons: 0 },
  { slug: 'udvash', name: 'Udvash', kind: 'CREATOR', courseCount: 0, totalLessons: 0 },
  { slug: 'redwans-method', name: "Redwan's Method", kind: 'CREATOR', courseCount: 0, totalLessons: 0 },
  { slug: 'fahads-tutorial', name: "Fahad's Tutorial", kind: 'CREATOR', courseCount: 0, totalLessons: 0 },
  { slug: '10ms', name: '10MS', kind: 'CREATOR', courseCount: 0, totalLessons: 0 },
  { slug: 'hulkenstein', name: 'Hulkenstein', kind: 'CREATOR', courseCount: 0, totalLessons: 0 },
];

const DEFAULT_TEACHERS: CreatorProfileSummary[] = [
  {
    slug: 'abhi-datta-tushar',
    name: 'Abhi Datta Tushar',
    kind: 'TEACHER',
    badgeBg: '#E2E8F0',
    accentColor: '#1E3A8A',
    courseCount: 0,
    totalLessons: 0,
  },
  {
    slug: 'kazi-rakibul-hasan',
    name: 'Kazi Rakibul Hasan',
    kind: 'TEACHER',
    badgeBg: '#F1F5F9',
    accentColor: '#6B1D2F',
    courseCount: 0,
    totalLessons: 0,
  },
  {
    slug: 'suhaib-sinan-aohin',
    name: 'Suhaib Sinan Aohin',
    kind: 'TEACHER',
    badgeBg: '#E0F2FE',
    accentColor: '#0284C7',
    courseCount: 0,
    totalLessons: 0,
  },
  {
    slug: 'dipit-saha',
    name: 'Dipit Saha',
    kind: 'TEACHER',
    badgeBg: '#FACC15',
    accentColor: '#334155',
    courseCount: 0,
    totalLessons: 0,
  },
  {
    slug: 'dr-fahad-ibna-mahfuz',
    name: 'Dr. Fahad Ibna Mahfuz',
    kind: 'TEACHER',
    badgeBg: '#B45309',
    accentColor: '#1E293B',
    courseCount: 0,
    totalLessons: 0,
  },
  {
    slug: 'mottasin-pahlovi',
    name: 'Mottasin Pahlovi',
    kind: 'TEACHER',
    badgeBg: '#F8FAFC',
    accentColor: '#2563EB',
    courseCount: 0,
    totalLessons: 0,
  },
  {
    slug: 'al-fahim',
    name: 'Al Fahim',
    kind: 'TEACHER',
    badgeBg: '#0F2460',
    accentColor: '#1E293B',
    courseCount: 0,
    totalLessons: 0,
  },
];

export const CreatorAvatarGraphic: React.FC<{
  slug: string;
  name: string;
  kind: 'CREATOR' | 'TEACHER';
  avatarUrl?: string | null;
  badgeBg?: string;
  accentColor?: string;
  sizeClass?: string;
}> = ({
  slug,
  name,
  kind,
  avatarUrl,
  badgeBg,
  accentColor,
  sizeClass = 'h-24 w-24 sm:h-28 sm:w-28 2xl:h-32 2xl:w-32 min-[2200px]:h-40 min-[2200px]:w-40',
}) => {
  const [isDark] = useLearnixTheme();
  const ringClass =
    isDark === 'dark'
      ? 'shadow-lg shadow-black/45 ring-1 ring-white/10'
      : 'border border-slate-200 shadow-sm';

  if (avatarUrl) {
    return (
      <div
        className={`relative overflow-hidden rounded-full ${sizeClass} ${ringClass} transition-transform duration-200 group-hover:scale-105`}
        style={{ backgroundColor: badgeBg || '#FFFFFF' }}
      >
        <img
          src={resolveApiUrl(avatarUrl)}
          alt={name}
          loading="lazy"
          decoding="async"
          className="h-full w-full object-cover"
        />
      </div>
    );
  }

  if (kind === 'CREATOR') {
    return (
      <div
        className={`flex items-center justify-center rounded-full bg-white p-3.5 ${sizeClass} ${ringClass} transition-transform duration-200 group-hover:scale-105`}
      >
        {slug === 'acs' && (
          <svg viewBox="0 0 120 64" className="w-4/5 h-3/5" aria-hidden="true">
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
        )}

        {(slug === 'udvash' || slug === 'udvas') && (
          <svg viewBox="0 0 120 74" className="w-4/5 h-3/4" aria-hidden="true">
            <rect
              x="8"
              y="8"
              width="46"
              height="58"
              rx="3"
              fill="none"
              stroke="#1E293B"
              strokeWidth="2.5"
            />
            <path
              d="M21 38 L21 49 C21 56 26 60 31 60 C36 60 41 56 41 49 L41 38 L35 38 L35 49 C35 52 33.5 54 31 54 C28.5 54 27 52 27 49 L27 38 Z"
              fill="#1E293B"
            />
            <path d="M31 13 C26 21 23 28 28 36 C32 31 35 24 31 13 Z" fill="#FACC15" />
            <path d="M35 19 C32 25 31 31 35 36 C39 32 40 25 35 19 Z" fill="#EF4444" />
            <path d="M26 22 C23 27 23 32 27 36 C28 31 28 26 26 22 Z" fill="#9333EA" />

            <rect
              x="66"
              y="8"
              width="46"
              height="58"
              rx="3"
              fill="none"
              stroke="#1E293B"
              strokeWidth="2.5"
            />
            <path
              d="M89 15 C84 18 82 23 85 28 L89 24 L93 28 C96 23 94 18 89 15 Z"
              fill="#9333EA"
            />
            <path
              d="M80 21 C76 26 78 36 89 41 C100 36 102 26 98 21 C94 25 91 27 89 27 C87 27 84 25 80 21 Z"
              fill="#EF4444"
            />
            <path
              d="M83 18 C82 22 84 26 89 28 C94 26 96 22 95 18 C92 21 90 22 89 22 C88 22 86 21 83 18 Z"
              fill="#FACC15"
            />
            <path
              d="M76 31 C76 42 82 46 89 46 C96 46 102 42 102 31"
              fill="none"
              stroke="#1E293B"
              strokeWidth="2.5"
              strokeLinecap="round"
            />
            <path
              d="M89 46 L89 53 C89 59 77 54 71 58"
              fill="none"
              stroke="#1E293B"
              strokeWidth="2.5"
              strokeLinecap="round"
            />
          </svg>
        )}

        {slug === 'redwans-method' && (
          <svg viewBox="0 0 100 100" className="w-3/4 h-3/4" aria-hidden="true">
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
        )}

        {slug === 'fahads-tutorial' && (
          <div className="flex flex-col items-center justify-center text-center">
            <span className="text-xl font-black tracking-tight text-emerald-600">FT</span>
            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-700 mt-0.5">
              Fahad&apos;s
            </span>
          </div>
        )}

        {slug === '10ms' && (
          <div className="flex items-center justify-center">
            <span className="text-2xl font-black tracking-tight text-rose-600">10</span>
            <span className="text-xl font-extrabold tracking-tight text-slate-900">MS</span>
          </div>
        )}

        {(slug === 'hulkenstein' || slug === 'hulkenistain') && (
          <div className="flex flex-col items-center justify-center text-center">
            <span className="text-xl font-black tracking-tight text-violet-700">H</span>
            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-700 mt-0.5">
              Hulkenstein
            </span>
          </div>
        )}

        {slug.startsWith('acs-future-school') && (
          <div className="flex flex-col items-center justify-center text-center leading-none">
            <span className="text-lg font-black tracking-tight text-[#0284C7]">AFS</span>
            <span className="text-[8.5px] font-extrabold uppercase tracking-wider text-slate-700 mt-1">
              Future School
            </span>
          </div>
        )}

        {![
          'acs',
          'udvash',
          'udvas',
          'redwans-method',
          'fahads-tutorial',
          '10ms',
          'hulkenstein',
          'hulkenistain',
        ].includes(slug) &&
          !slug.startsWith('acs-future-school') && (
          <span className="text-2xl font-black text-slate-800">
            {name.slice(0, 2).toUpperCase()}
          </span>
        )}
      </div>
    );
  }

  // Stylized Teacher Portrait Avatar
  const bg = badgeBg || '#E2E8F0';
  const shirt = accentColor || '#1E3A8A';
  const initials = name
    .split(/\s+/)
    .filter((w) => !w.endsWith('.'))
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() || '')
    .join('');

  return (
    <div
      className={`relative flex items-center justify-center overflow-hidden rounded-full ${sizeClass} ${ringClass} transition-transform duration-200 group-hover:scale-105`}
      style={{ backgroundColor: bg }}
    >
      <svg viewBox="0 0 100 100" className="h-full w-full" aria-hidden="true">
        {/* Stylized educator portrait silhouette */}
        <path d="M16 100 C18 74 34 66 50 66 C66 66 82 74 84 100 Z" fill={shirt} />
        <path d="M43 66 L50 77 L57 66 Z" fill="#F8FAFC" opacity="0.85" />
        <rect x="44" y="54" width="12" height="15" rx="5" fill="#E8B89A" />
        <circle cx="50" cy="41" r="16.5" fill="#F1C5A8" />
        <path
          d="M33.5 39 C33.5 25 41 20 50 20 C59 20 66.5 25 66.5 39 C64 31 57 27.5 50 27.5 C43 27.5 36 31 33.5 39 Z"
          fill="#1E293B"
        />
        {/* Glasses accent */}
        <rect
          x="39"
          y="37.5"
          width="9"
          height="6.5"
          rx="2"
          fill="none"
          stroke="#1E293B"
          strokeWidth="1.6"
        />
        <rect
          x="52"
          y="37.5"
          width="9"
          height="6.5"
          rx="2"
          fill="none"
          stroke="#1E293B"
          strokeWidth="1.6"
        />
        <line x1="48" y1="40.5" x2="52" y2="40.5" stroke="#1E293B" strokeWidth="1.5" />
        <path
          d="M45.5 49 Q50 52.5 54.5 49"
          fill="none"
          stroke="#7C2D12"
          strokeWidth="1.6"
          strokeLinecap="round"
        />
      </svg>
      <span
        className="absolute bottom-1.5 rounded-full px-1.5 py-0.2 text-[9px] font-extrabold tracking-wider"
        style={{ backgroundColor: 'rgba(15,23,42,0.68)', color: '#FFFFFF' }}
      >
        {initials}
      </span>
    </div>
  );
};

let cachedDirectory: {
  creators: CreatorProfileSummary[];
  teachers: CreatorProfileSummary[];
} | null = null;

export function resetCreatorsMemoryCache(): void {
  cachedDirectory = null;
}

export const CreatorsSection: React.FC = () => {
  const { user } = useAuth();
  const [theme] = useLearnixTheme();
  const isDark = theme === 'dark';
  const initialEdge =
    cachedDirectory ||
    peekClientEdgeCache<{
      creators: CreatorProfileSummary[];
      teachers: CreatorProfileSummary[];
    }>('/courses/creators', 'public');

  const [creators, setCreators] = useState<CreatorProfileSummary[]>(
    initialEdge?.creators || DEFAULT_CREATORS
  );
  const [teachers, setTeachers] = useState<CreatorProfileSummary[]>(
    initialEdge?.teachers || DEFAULT_TEACHERS
  );

  useEffect(() => {
    let active = true;
    const applyRes = (res: {
      creators?: CreatorProfileSummary[];
      teachers?: CreatorProfileSummary[];
    }) => {
      if (!active || !res) return;
      const nextCreators = Array.isArray(res.creators) ? res.creators : DEFAULT_CREATORS;
      const nextTeachers = Array.isArray(res.teachers) ? res.teachers : DEFAULT_TEACHERS;
      setCreators(nextCreators);
      setTeachers(nextTeachers);
      cachedDirectory = { creators: nextCreators, teachers: nextTeachers };
    };

    fetchWithClientEdgeCache<{
      creators: CreatorProfileSummary[];
      teachers: CreatorProfileSummary[];
    }>('/courses/creators', {
      scope: 'public',
      ttlMs: 45_000,
      onRevalidated: applyRes,
    })
      .then(applyRes)
      .catch(() => {
        // Keep clean defaults on offline fallback
      });

    const onInvalidate = () => {
      cachedDirectory = null;
    };
    window.addEventListener('learnix:cache-invalidate', onInvalidate);
    return () => {
      active = false;
      window.removeEventListener('learnix:cache-invalidate', onInvalidate);
    };
  }, []);

  const userScope = user?.id || 'guest';
  const { config: platformCfg } = usePlatformConfig();
  const showCreators = platformCfg.creatorsRowEnabled && creators.length > 0;
  const showTeachers = platformCfg.teachersRowEnabled && teachers.length > 0;

  if (!showCreators && !showTeachers) {
    return null;
  }

  return (
    <div className="space-y-8 pt-3">
      {/* Creators Row */}
      {showCreators && (
        <section className="space-y-4">
          <h2
            className={`font-display text-xl sm:text-2xl font-bold ${
              isDark ? 'text-white' : 'text-slate-900'
            }`}
          >
            Creators
          </h2>

          <HoverScrollRow
            className="no-scrollbar flex items-start gap-5 sm:gap-7 overflow-x-auto pb-2"
            scrollStep={360}
            arrowTopClass="top-[42%]"
          >
            {creators.map((creator) => (
              <Link
                key={creator.slug}
                to={`/creators/${creator.slug}`}
                onMouseEnter={() =>
                  prefetchClientEdgeCache(
                    `/courses/creators/${encodeURIComponent(creator.slug)}`,
                    userScope
                  )
                }
                onTouchStart={() =>
                  prefetchClientEdgeCache(
                    `/courses/creators/${encodeURIComponent(creator.slug)}`,
                    userScope
                  )
                }
                className="group flex shrink-0 flex-col items-center w-24 sm:w-28 2xl:w-32 min-[2200px]:w-40"
              >
                <CreatorAvatarGraphic
                  slug={creator.slug}
                  name={creator.name}
                  kind="CREATOR"
                  avatarUrl={creator.avatarUrl}
                  badgeBg={creator.badgeBg}
                  accentColor={creator.accentColor}
                />
                <span
                  className={`mt-2.5 text-center text-xs sm:text-[13px] font-medium leading-snug transition-colors ${
                    isDark
                      ? 'text-slate-300 group-hover:text-white'
                      : 'text-slate-700 group-hover:text-slate-950'
                  }`}
                >
                  {creator.name}
                </span>
              </Link>
            ))}
          </HoverScrollRow>
        </section>
      )}

      {/* Teachers Row */}
      {showTeachers && (
        <section className="space-y-4">
          <h2
            className={`font-display text-xl sm:text-2xl font-bold ${
              isDark ? 'text-white' : 'text-slate-900'
            }`}
          >
            Teachers
          </h2>

          <HoverScrollRow
            className="no-scrollbar flex items-start gap-5 sm:gap-7 overflow-x-auto pb-2"
            scrollStep={360}
            arrowTopClass="top-[38%]"
          >
            {teachers.map((teacher) => (
              <Link
                key={teacher.slug}
                to={`/creators/${teacher.slug}`}
                onMouseEnter={() =>
                  prefetchClientEdgeCache(
                    `/courses/creators/${encodeURIComponent(teacher.slug)}`,
                    userScope
                  )
                }
                onTouchStart={() =>
                  prefetchClientEdgeCache(
                    `/courses/creators/${encodeURIComponent(teacher.slug)}`,
                    userScope
                  )
                }
                className="group flex shrink-0 flex-col items-center w-24 sm:w-28 2xl:w-32 min-[2200px]:w-40"
              >
                <CreatorAvatarGraphic
                  slug={teacher.slug}
                  name={teacher.name}
                  kind="TEACHER"
                  avatarUrl={teacher.avatarUrl}
                  badgeBg={teacher.badgeBg}
                  accentColor={teacher.accentColor}
                />
                <span
                  className={`mt-2.5 text-center text-xs sm:text-[13px] font-medium leading-snug line-clamp-2 transition-colors ${
                    isDark
                      ? 'text-slate-300 group-hover:text-white'
                      : 'text-slate-700 group-hover:text-slate-950'
                  }`}
                >
                  {teacher.name}
                </span>
              </Link>
            ))}
          </HoverScrollRow>
        </section>
      )}
    </div>
  );
};
