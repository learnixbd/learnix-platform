import React, { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { Bell, Moon, Search, ShieldCheck, Sun, X } from 'lucide-react';
import { LearnixLogo, LearnixWordmark } from './LearnixLogo';
import {
  AppHomeIcon,
  AppCoursesIcon,
  AppExamsIcon,
  AppDownloadIcon,
  AppProfileIcon,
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
  const [scrolled, setScrolled] = useState(false);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 24);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  const navParams = new URLSearchParams(location.search);
  const homeIsFiltering = Boolean(
    navParams.get('category') || navParams.get('tier') || navParams.get('q')
  );
  const overHero = location.pathname === '/' && !homeIsFiltering && !scrolled && !searchOpen;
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
      : []),
  ];

  const isProfileActive = location.pathname.startsWith('/dashboard');
  const userInitial = user?.fullName?.trim().charAt(0).toUpperCase() || 'L';

  const iconBtnClass = overHero
    ? 'border-white/15 bg-black/30 text-white/90 backdrop-blur-md hover:bg-black/45 hover:text-white'
    : isDark
      ? 'border-white/10 bg-[#151828] text-slate-200 hover:bg-[#1e2338] hover:text-white'
      : 'border-slate-200/90 bg-[#F4F7FC] text-[#0F172A] hover:bg-sky-100/75';

  return (
    <header
      className={`sticky top-0 z-50 border-b transition-all duration-300 ${
        overHero
          ? 'border-transparent bg-transparent'
          : isDark
            ? 'border-sky-500/15 bg-[#060918]/92 backdrop-blur-xl'
            : 'border-slate-200/85 bg-white/96 backdrop-blur-xl'
      }`}
    >
      <div className="mx-auto flex h-14 md:h-16 max-w-7xl items-center justify-between gap-3 px-4 sm:px-6 lg:px-8">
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
        ) : (
          <>
            <div className="flex items-center gap-6">
              <Link to="/" className="flex items-center gap-2.5 group">
                <LearnixLogo
                  size={34}
                  className="transition-transform duration-200 group-hover:scale-105"
                />
                <LearnixWordmark height={19} isDark={useDarkChrome} />
              </Link>

              <nav
                className={`hidden md:flex items-center gap-1 rounded-full border p-1.5 transition-all duration-300 ${
                  overHero
                    ? 'border-white/15 bg-black/30 backdrop-blur-md shadow-[0_8px_28px_rgba(0,0,0,0.28)]'
                    : isDark
                      ? 'border-white/10 bg-[#0d152c]/95 shadow-[0_8px_24px_rgba(2,6,23,0.45)]'
                      : 'border-sky-100 bg-white shadow-[0_6px_22px_rgba(21,112,239,0.09)]'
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
                      className={`flex items-center gap-2 rounded-full px-4 py-1.5 text-sm font-medium transition-all ${
                        active
                          ? overHero
                            ? 'bg-white/20 text-white font-semibold backdrop-blur-sm'
                            : 'bg-[#1570EF] text-white font-semibold shadow-[0_4px_14px_rgba(21,112,239,0.35)]'
                          : useDarkChrome
                            ? 'text-white/80 hover:bg-white/10 hover:text-white'
                            : 'text-slate-600 hover:bg-sky-50/80 hover:text-slate-900'
                      }`}
                    >
                      <Icon className="h-4 w-4" />
                      {item.label}
                    </Link>
                  );
                })}
              </nav>
            </div>

            {/* Right icons in exact order: Search -> Notification -> Dark/Light -> Profile (icon only) */}
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setSearchOpen(true)}
                aria-label="Search"
                title="Search courses"
                className={`flex h-10 w-10 items-center justify-center rounded-2xl border transition-colors ${iconBtnClass}`}
              >
                <Search className="h-[19px] w-[19px]" />
              </button>

              <Link
                to="/notifications"
                aria-label="Notifications"
                title="Notifications"
                className={`flex h-10 w-10 items-center justify-center rounded-2xl border transition-colors ${iconBtnClass}`}
              >
                <Bell className="h-[19px] w-[19px]" />
              </Link>

              <button
                type="button"
                onClick={toggleTheme}
                aria-label={isDark ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
                title={isDark ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
                className={`flex h-10 w-10 items-center justify-center rounded-2xl border transition-colors ${
                  overHero
                    ? 'border-white/15 bg-black/30 text-amber-300 backdrop-blur-md hover:bg-black/45'
                    : isDark
                      ? 'border-white/10 bg-[#151828] text-amber-400 hover:bg-[#1e2338]'
                      : 'border-slate-200/90 bg-[#F4F7FC] text-[#0F172A] hover:bg-sky-100/75'
                }`}
              >
                {isDark ? (
                  <Sun className="h-[19px] w-[19px]" />
                ) : (
                  <Moon className="h-[19px] w-[19px]" />
                )}
              </button>

              <Link
                to={user ? '/dashboard' : '/auth'}
                aria-label="Profile"
                title={user ? user.fullName || 'Profile' : 'Sign In'}
                className={`flex h-10 w-10 items-center justify-center rounded-2xl border transition-colors ${
                  isProfileActive
                    ? 'border-[#1570EF] bg-[#1570EF] text-white shadow-[0_4px_14px_rgba(21,112,239,0.35)]'
                    : iconBtnClass
                }`}
              >
                {user ? (
                  isCustomAvatar(user.avatarUrl) ? (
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
                  )
                ) : (
                  <AppProfileIcon className="h-[19px] w-[19px]" />
                )}
              </Link>
            </div>
          </>
        )}
      </div>
    </header>
  );
};
