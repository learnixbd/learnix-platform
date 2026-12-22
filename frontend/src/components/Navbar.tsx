import React, { useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { Bell, Search, ShieldCheck, X } from 'lucide-react';
import { LearnixLogo } from './LearnixLogo';
import {
  AppHomeIcon,
  AppCoursesIcon,
  AppExamsIcon,
  AppDownloadIcon,
  AppProfileIcon,
} from './AppNavIcons';
import { useAuth } from '../context/AuthContext';

export const Navbar: React.FC = () => {
  const { user } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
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
    <header className="sticky top-0 z-50 border-b border-slate-200/80 bg-white/95 backdrop-blur-xl md:border-indigo-500/15 md:bg-[#060918]/90">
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
                className="w-full rounded-full border border-slate-300 bg-slate-100 py-2 pl-10 pr-4 text-sm text-slate-900 placeholder-slate-500 outline-none focus:border-indigo-500 md:border-indigo-500/30 md:bg-[#0d1430] md:text-white md:placeholder-slate-400"
              />
            </div>
            <button
              type="button"
              onClick={() => {
                setSearchOpen(false);
                setSearchQuery('');
              }}
              aria-label="Close search"
              className="flex h-9 w-9 items-center justify-center rounded-full text-slate-700 hover:bg-slate-100 md:text-slate-300 md:hover:bg-white/10"
            >
              <X className="h-5 w-5" />
            </button>
          </form>
        ) : (
          <>
            <div className="flex items-center gap-6">
              <Link to="/" className="flex items-center gap-2 group">
                <LearnixLogo size={32} className="transition-transform duration-200 group-hover:scale-105" />
                <span className="font-display text-[19px] font-bold tracking-tight text-[#0F172A] md:text-white">
                  Learnix
                </span>
              </Link>

              <nav className="hidden md:flex items-center gap-1 rounded-full border border-white/10 bg-[#0d1226]/90 p-1">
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
                          ? 'bg-white/15 text-white shadow-sm'
                          : 'text-slate-300 hover:bg-white/5 hover:text-white'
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
                      ? 'bg-white/15 text-white shadow-sm'
                      : 'text-slate-300 hover:bg-white/5 hover:text-white'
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

            {/* YouTube-style clean right icons: ONLY Bell + Search */}
            <div className="flex items-center gap-1">
              <Link
                to="/notifications"
                aria-label="Notifications"
                className="flex h-10 w-10 items-center justify-center rounded-full text-[#0F172A] hover:bg-slate-100 md:text-slate-200 md:hover:bg-white/10 transition-colors"
              >
                <Bell className="h-[22px] w-[22px]" />
              </Link>
              <button
                type="button"
                onClick={() => setSearchOpen(true)}
                aria-label="Search"
                className="flex h-10 w-10 items-center justify-center rounded-full text-[#0F172A] hover:bg-slate-100 md:text-slate-200 md:hover:bg-white/10 transition-colors"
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
