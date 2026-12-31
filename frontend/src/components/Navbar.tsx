import React, { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { Bell, MoonStar, Search, ShieldCheck, Sun, UploadCloud, X } from 'lucide-react';
import { LearnixLogo, LearnixWordmark } from './LearnixLogo';
import {
  AppHomeIcon,
  AppCoursesIcon,
  AppExamsIcon,
  AppDownloadIcon,
} from './AppNavIcons';
import { useAuth } from '../context/AuthContext';
import { isCustomAvatar, LearnixAvatar, parseAvatarConfig } from './LearnixAvatar';
import { useLearnixTheme } from '../lib/theme';
import { useLearnixLanguage } from '../lib/language';

export const Navbar: React.FC = () => {
  const { user } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const [theme, toggleTheme] = useLearnixTheme();
  const [lang] = useLearnixLanguage();
  const isDark = theme === 'dark';
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [pastHeroImage, setPastHeroImage] = useState(false);
  const headerRef = useRef<HTMLElement>(null);

  const navParams = new URLSearchParams(location.search);
  const homeIsFiltering = Boolean(
    navParams.get('category') || navParams.get('tier') || navParams.get('q')
  );
  const isHomeHeroRoute = location.pathname === '/' && !homeIsFiltering;

  useEffect(() => {
    if (!isHomeHeroRoute) {
      setPastHeroImage(true);
      return;
    }

    let rafId = 0;
    const measureBoundary = () => {
      rafId = 0;
      const isMobileViewport = window.innerWidth < 768;
      const navBottom =
        headerRef.current?.getBoundingClientRect().bottom ?? (isMobileViewport ? 56 : 64);
      const targetEl = isMobileViewport
        ? document.getElementById('learnix-hero-mobile-img') ||
          document.getElementById('learnix-home-hero')
        : document.getElementById('learnix-home-hero');

      if (!targetEl) {
        const fallbackPast = window.scrollY > (isMobileViewport ? 180 : 300);
        setPastHeroImage((prev) => (prev === fallbackPast ? prev : fallbackPast));
        return;
      }

      const rect = targetEl.getBoundingClientRect();
      const hasFinishedBannerImage = rect.bottom <= navBottom + 2;
      setPastHeroImage((prev) =>
        prev === hasFinishedBannerImage ? prev : hasFinishedBannerImage
      );
    };

    const scheduleMeasure = () => {
      if (rafId === 0) {
        rafId = window.requestAnimationFrame(measureBoundary);
      }
    };

    measureBoundary();
    const t1 = window.setTimeout(measureBoundary, 120);
    const t2 = window.setTimeout(measureBoundary, 450);
    window.addEventListener('scroll', scheduleMeasure, { passive: true });
    window.addEventListener('resize', scheduleMeasure, { passive: true });
    return () => {
      if (rafId !== 0) window.cancelAnimationFrame(rafId);
      window.clearTimeout(t1);
      window.clearTimeout(t2);
      window.removeEventListener('scroll', scheduleMeasure);
      window.removeEventListener('resize', scheduleMeasure);
    };
  }, [isHomeHeroRoute]);

  const overHero = isHomeHeroRoute && !pastHeroImage && !searchOpen;
  const useDarkChrome = isDark || overHero;

  const handleSearch = (e: React.FormEvent) => {
    e.preventDefault();
    const q = searchQuery.trim();
    navigate(q ? `/courses?q=${encodeURIComponent(q)}` : '/courses');
    setSearchOpen(false);
  };

  const navLinks = [
    { to: '/', label: lang === 'bn' ? 'হোম' : 'Home', icon: AppHomeIcon, exact: true },
    { to: '/courses', label: lang === 'bn' ? 'কোর্স' : 'Courses', icon: AppCoursesIcon, exact: false },
    { to: '/exams', label: lang === 'bn' ? 'পরীক্ষা' : 'Exams', icon: AppExamsIcon, exact: false },
    { to: '/download-app', label: lang === 'bn' ? 'অ্যাপ নিন' : 'Get App', icon: AppDownloadIcon, exact: false },
    ...(user?.role === 'ADMIN'
      ? [{ to: '/admin', label: lang === 'bn' ? 'অ্যাডমিন' : 'Admin', icon: ShieldCheck, exact: false }]
      : user?.role === 'VIDEO_MANAGER'
        ? [{ to: '/admin', label: lang === 'bn' ? 'ভিডিও ম্যানেজ' : 'Video Manage', icon: UploadCloud, exact: false }]
        : []),
  ];

  const isProfileActive = location.pathname.startsWith('/dashboard');
  const isGetAppActive = location.pathname.startsWith('/download-app');
  const getAppLabel = lang === 'bn' ? 'অ্যাপ নিন' : 'Get App';
  const userInitial = user?.fullName?.trim().charAt(0).toUpperCase() || 'L';

  const iconBtnClass = overHero
    ? 'border-white/15 bg-black/30 text-white/90 hover:bg-black/45 hover:text-white'
    : isDark
      ? 'border-white/10 bg-[#151828] text-slate-200 hover:bg-[#1e2338] hover:text-white'
      : 'border-slate-200/90 bg-[#F4F7FC] text-[#0F172A] hover:bg-slate-200/70';

  return (
    <header
      ref={headerRef}
      className={`sticky top-0 z-50 border-b transform-gpu transition-[background-color,border-color,box-shadow] duration-200 ease-out ${
        overHero
          ? 'border-transparent bg-transparent shadow-none'
          : isDark
            ? 'border-white/[0.08] bg-[#060918] shadow-[0_4px_16px_rgba(0,0,0,0.45)]'
            : 'border-slate-200/85 bg-white shadow-[0_2px_12px_rgba(15,23,42,0.06)]'
      }`}
    >
      <div className="lx-wide-shell flex h-14 md:h-16 min-[2200px]:h-20 items-center justify-between gap-3">
        {searchOpen ? (
          <form onSubmit={handleSearch} className="flex flex-1 items-center gap-2">
            <div className="relative flex-1">
              <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
              <input
                type="text"
                autoFocus
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search courses..."
                className={`w-full rounded-full border py-2 pl-10 pr-4 text-sm outline-none focus:border-[#1570EF] ${
                  isDark
                    ? 'border-sky-500/30 bg-[#0d1430] text-white placeholder-slate-400'
                    : 'border-slate-300 bg-slate-100 text-slate-900 placeholder-slate-500'
                }`}
              />
            </div>
            <button
              type="button"
              onClick={() => {
                setSearchOpen(false);
                setSearchQuery('');
              }}
              aria-label="Close search"
              className={`flex h-9 w-9 items-center justify-center rounded-full transition-colors ${
                isDark
                  ? 'text-slate-300 hover:bg-white/10'
                  : 'text-slate-700 hover:bg-slate-100'
              }`}
            >
              <X className="h-5 w-5" />
            </button>
          </form>
        ) : !user ? (
          <>
            <Link to="/" className="flex items-center group shrink-0">
              <LearnixWordmark
                height={32}
                isDark={useDarkChrome}
                className="transition-transform duration-200 group-hover:scale-[1.03]"
              />
            </Link>

            {/* Logged-out header actions (Desktop & Mobile): Get App + Sign in + Sign up */}
            <div className="flex items-center gap-1.5 sm:gap-2">
              <Link
                to="/download-app"
                className={`inline-flex h-8 sm:h-9 items-center justify-center gap-1.5 rounded-[8px] border px-2.5 sm:px-3.5 text-xs sm:text-[13.5px] font-semibold transition-all duration-150 active:scale-[0.97] ${
                  isGetAppActive
                    ? 'border-[#1570EF] bg-[#1570EF] text-white'
                    : useDarkChrome
                      ? 'border-white/15 bg-white/[0.1] text-white hover:bg-white/[0.17]'
                      : 'border-slate-300/90 bg-slate-100 text-slate-900 hover:bg-slate-200/80'
                }`}
              >
                <AppDownloadIcon className="h-3.5 w-3.5 sm:h-4 sm:w-4 shrink-0" />
                <span>{getAppLabel}</span>
              </Link>
              <Link
                to="/login"
                className="inline-flex h-8 sm:h-9 items-center justify-center rounded-[8px] px-2.5 sm:px-4 text-xs sm:text-sm font-semibold transition-all duration-150 active:scale-[0.97]"
                style={{
                  backgroundColor: useDarkChrome ? 'rgba(38, 38, 38, 0.92)' : '#262626',
                  color: '#F2F2F2',
                }}
              >
                Sign in
              </Link>
              <Link
                to="/signup"
                className="inline-flex h-8 sm:h-9 items-center justify-center rounded-[8px] px-2.5 sm:px-4 text-xs sm:text-sm font-semibold transition-all duration-150 hover:brightness-110 active:scale-[0.97]"
                style={{
                  backgroundColor: '#7C3AED',
                  color: '#FFFFFF',
                }}
              >
                Sign up
              </Link>
            </div>
          </>
        ) : (
          <>
            <div className="flex items-center gap-6">
              <Link to="/" className="flex items-center group shrink-0">
                <LearnixWordmark
                  height={34}
                  isDark={useDarkChrome}
                  className="transition-transform duration-200 group-hover:scale-[1.03]"
                />
              </Link>

              <nav
                className={`hidden md:flex items-center gap-1 rounded-full border p-1 transition-[background-color,border-color] duration-200 ${
                  overHero
                    ? 'border-white/[0.12] bg-[#0e1422]/60 backdrop-blur-md shadow-[0_6px_22px_rgba(0,0,0,0.24)]'
                    : isDark
                      ? 'border-white/[0.09] bg-[#0f1628]'
                      : 'border-slate-200/85 bg-[#F1F5F9]'
                }`}
              >
                {navLinks.map((item) => {
                  const Icon = item.icon;
                  const active = item.exact
                    ? location.pathname === item.to
                    : location.pathname.startsWith(item.to);
                  return (
                    <Link
                      key={item.to}
                      to={item.to}
                      className={`flex items-center gap-2 rounded-full px-4 py-1.5 text-sm transition-colors duration-150 ${
                        active
                          ? useDarkChrome
                            ? 'bg-white/[0.13] text-[#E6F4FF] font-semibold'
                            : 'bg-white text-slate-900 font-semibold shadow-[0_1px_3px_rgba(15,23,42,0.08)]'
                          : useDarkChrome
                            ? 'font-medium text-slate-300/80 hover:bg-white/[0.06] hover:text-white'
                            : 'font-medium text-slate-500 hover:bg-white/60 hover:text-slate-900'
                      }`}
                    >
                      <Icon
                        className={`h-4 w-4 ${
                          active && useDarkChrome ? 'text-[#BAE6FD]' : ''
                        }`}
                      />
                      {item.label}
                    </Link>
                  );
                })}
              </nav>
            </div>

            {/* Right actions: Mobile shows [Get App] + Search + Notification + Theme (no duplicate Profile); Desktop shows Search + Notification + Theme + Profile */}
            <div className="flex items-center gap-1.5 sm:gap-2">
              <Link
                to="/download-app"
                aria-label={getAppLabel}
                title={getAppLabel}
                className={`flex md:hidden h-9 items-center justify-center gap-1.5 rounded-2xl border px-2.5 text-xs font-semibold transition-colors ${
                  isGetAppActive
                    ? 'border-[#1570EF] bg-[#1570EF] text-white shadow-sm'
                    : iconBtnClass
                }`}
              >
                <AppDownloadIcon className="h-[15px] w-[15px] shrink-0" />
                <span>{getAppLabel}</span>
              </Link>

              <button
                type="button"
                onClick={() => setSearchOpen(true)}
                aria-label="Search"
                title="Search courses"
                className={`flex h-9 w-9 sm:h-10 sm:w-10 items-center justify-center rounded-2xl border transition-colors ${iconBtnClass}`}
              >
                <Search className="h-[18px] w-[18px] sm:h-[19px] sm:w-[19px]" />
              </button>

              <Link
                to="/notifications"
                aria-label="Notifications"
                title="Notifications"
                className={`flex h-9 w-9 sm:h-10 sm:w-10 items-center justify-center rounded-2xl border transition-colors ${iconBtnClass}`}
              >
                <Bell className="h-[18px] w-[18px] sm:h-[19px] sm:w-[19px]" />
              </Link>

              <button
                type="button"
                data-lx-theme-toggle="true"
                onClick={(e) => toggleTheme(e)}
                aria-label={isDark ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
                title={isDark ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
                className={`flex h-9 w-9 sm:h-10 sm:w-10 items-center justify-center rounded-2xl border transition-colors cursor-pointer ${
                  overHero
                    ? 'border-white/15 bg-black/30 text-white hover:bg-black/45'
                    : isDark
                      ? 'border-white/10 bg-[#151828] text-slate-100 hover:bg-[#1e2338]'
                      : 'border-slate-200/90 bg-[#F4F7FC] text-[#0F172A] hover:bg-slate-200/70'
                }`}
              >
                {isDark ? (
                  <MoonStar className="h-[19px] w-[19px]" />
                ) : (
                  <Sun className="h-[19px] w-[19px]" />
                )}
              </button>

              <Link
                to="/dashboard"
                aria-label="Profile"
                title={user.fullName || 'Profile'}
                className={`hidden md:flex h-9 w-9 sm:h-10 sm:w-10 items-center justify-center rounded-2xl border transition-colors ${
                  isProfileActive
                    ? useDarkChrome
                      ? 'border-white/20 bg-white/[0.14] text-white'
                      : 'border-slate-300 bg-slate-200/80 text-slate-900'
                    : iconBtnClass
                }`}
              >
                {isCustomAvatar(user.avatarUrl) ? (
                  <LearnixAvatar config={parseAvatarConfig(user.avatarUrl)} size={24} rounded />
                ) : user.avatarUrl ? (
                  <img
                    src={user.avatarUrl}
                    alt={user.fullName}
                    referrerPolicy="no-referrer"
                    className="h-6 w-6 rounded-full object-cover"
                  />
                ) : (
                  <span
                    className={`flex h-6 w-6 items-center justify-center rounded-full text-xs font-bold ${
                      isProfileActive
                        ? 'bg-white text-[#1570EF]'
                        : 'bg-[#1570EF] text-white'
                    }`}
                  >
                    {userInitial}
                  </span>
                )}
              </Link>
            </div>
          </>
        )}
      </div>
    </header>
  );
};
