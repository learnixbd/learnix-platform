import React, { useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { Bell, Moon, Search, ShieldCheck, Sun, X } from 'lucide-react';
import { LearnixLogo } from './LearnixLogo';
import {
  AppHomeIcon,
  AppCoursesIcon,
  AppExamsIcon,
  AppDownloadIcon,
  AppProfileIcon,
} from './AppNavIcons';
import { useAuth } from '../context/AuthContext';
import { useLearnixTheme } from '../lib/theme';

export const Navbar: React.FC = () => {
  const { user } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const [theme, toggleTheme] = useLearnixTheme();
  const isDark = theme === 'dark';
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');

  const handleSearch = (e: React.FormEvent) => {
    e.preventDefault();
    const q = searchQuery.trim();
    navigate(q ? `/courses?q=${encodeURIComponent(q)}` : '/courses');
    setSearchOpen(false);
  };

  const navLinks = [
    { to: '/', label: 'Home', icon: AppHomeIcon, exact: true },
    { to: '/courses', label: 'Courses', icon: AppCoursesIcon, exact: false },
    { to: '/exams', label: 'Exams', icon: AppExamsIcon, exact: false },
    { to: '/download-app', label: 'Get App', icon: AppDownloadIcon, exact: false },
    ...(user?.role === 'ADMIN'
      ? [{ to: '/admin', label: 'Admin', icon: ShieldCheck, exact: false }]
      : []),
  ];

  const isProfileActive = location.pathname.startsWith('/dashboard');
  const userInitial = user?.fullName?.trim().charAt(0).toUpperCase() || 'L';

  return (
    <header
      className={`sticky top-0 z-50 border-b backdrop-blur-xl transition-colors ${
        isDark
          ? 'border-indigo-500/15 bg-[#060918]/90'
          : 'border-slate-200/80 bg-white/95'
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
                className={`w-full rounded-full border py-2 pl-10 pr-4 text-sm outline-none focus:border-indigo-500 ${
                  isDark
                    ? 'border-indigo-500/30 bg-[#0d1430] text-white placeholder-slate-400'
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
              <Link to="/" className="flex items-center gap-2 group">
                <LearnixLogo size={32} className="transition-transform duration-200 group-hover:scale-105" />
                <span
                  className={`font-display text-[19px] font-bold tracking-tight ${
                    isDark ? 'text-white' : 'text-[#0F172A]'
                  }`}
                >
                  Learnix
                </span>
              </Link>

              <nav
                className={`hidden md:flex items-center gap-1 rounded-full border p-1 transition-colors ${
                  isDark
                    ? 'border-white/10 bg-[#0d1226]/90'
                    : 'border-slate-200 bg-slate-100/90'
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
                      className={`flex items-center gap-2 rounded-full px-3.5 py-1.5 text-sm font-medium transition-all ${
                        active
                          ? isDark
                            ? 'bg-white/15 text-white shadow-sm'
                            : 'bg-white text-indigo-600 shadow-sm font-semibold'
                          : isDark
                            ? 'text-slate-300 hover:bg-white/5 hover:text-white'
                            : 'text-slate-600 hover:bg-white/70 hover:text-slate-900'
                      }`}
                    >
                      <Icon className="h-4 w-4" />
                      {item.label}
                    </Link>
                  );
                })}

                <Link
                  to={user ? '/dashboard' : '/auth'}
                  className={`flex items-center gap-2 rounded-full px-3.5 py-1.5 text-sm font-medium transition-all ${
                    isProfileActive
                      ? isDark
                        ? 'bg-white/15 text-white shadow-sm'
                        : 'bg-white text-indigo-600 shadow-sm font-semibold'
                      : isDark
                        ? 'text-slate-300 hover:bg-white/5 hover:text-white'
                        : 'text-slate-600 hover:bg-white/70 hover:text-slate-900'
                  }`}
                >
                  {user ? (
                    user.avatarUrl ? (
                      <img
                        src={user.avatarUrl}
                        alt={user.fullName}
                        referrerPolicy="no-referrer"
                        className="h-5 w-5 rounded-full object-cover"
                      />
                    ) : (
                      <span className="flex h-5 w-5 items-center justify-center rounded-full bg-gradient-to-br from-indigo-500 to-violet-500 text-[11px] font-bold text-white">
                        {userInitial}
                      </span>
                    )
                  ) : (
                    <AppProfileIcon className="h-4 w-4" />
                  )}
                  Profile
                </Link>
              </nav>
            </div>

            {/* Clean right icons: Theme Toggle + Bell + Search */}
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={toggleTheme}
                aria-label={isDark ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
                title={isDark ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
                className={`flex h-10 w-10 items-center justify-center rounded-full transition-colors ${
                  isDark
                    ? 'text-amber-300 hover:bg-white/10'
                    : 'text-[#0F172A] hover:bg-slate-100'
                }`}
              >
                {isDark ? (
                  <Sun className="h-[21px] w-[21px]" />
                ) : (
                  <Moon className="h-[21px] w-[21px]" />
                )}
              </button>
              <Link
                to="/notifications"
                aria-label="Notifications"
                className={`flex h-10 w-10 items-center justify-center rounded-full transition-colors ${
                  isDark
                    ? 'text-slate-200 hover:bg-white/10'
                    : 'text-[#0F172A] hover:bg-slate-100'
                }`}
              >
                <Bell className="h-[22px] w-[22px]" />
              </Link>
              <button
                type="button"
                onClick={() => setSearchOpen(true)}
                aria-label="Search"
                className={`flex h-10 w-10 items-center justify-center rounded-full transition-colors ${
                  isDark
                    ? 'text-slate-200 hover:bg-white/10'
                    : 'text-[#0F172A] hover:bg-slate-100'
                }`}
              >
                <Search className="h-[22px] w-[22px]" />
              </button>
            </div>
          </>
        )}
      </div>
    </header>
  );
};
