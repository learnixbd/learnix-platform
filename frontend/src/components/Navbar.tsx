import React, { useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { Search, ShieldCheck, LogOut, Menu, X } from 'lucide-react';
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
  const { user, logout } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const [searchQuery, setSearchQuery] = useState('');
  const [mobileOpen, setMobileOpen] = useState(false);

  const handleSearch = (e: React.FormEvent) => {
    e.preventDefault();
    navigate(`/courses?q=${encodeURIComponent(searchQuery.trim())}`);
    setMobileOpen(false);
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
    <header className="sticky top-0 z-50 border-b border-indigo-500/15 bg-[#060918]/85 backdrop-blur-xl">
      <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-4 px-4 sm:px-6 lg:px-8">
        <div className="flex items-center gap-6">
          <Link to="/" className="flex items-center gap-2.5 group">
            <LearnixLogo size={36} className="transition-transform duration-200 group-hover:scale-105" />
            <span className="font-display text-lg font-bold tracking-tight text-white">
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

        <div className="flex items-center gap-3">
          <form onSubmit={handleSearch} className="hidden lg:flex items-center relative">
            <Search className="absolute left-3 h-4 w-4 text-slate-400" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search courses..."
              className="w-56 rounded-full border border-indigo-500/20 bg-[#0d1430]/90 py-1.5 pl-9 pr-3 text-sm text-white placeholder-slate-400 outline-none focus:border-violet-400/60 focus:w-64 transition-all"
            />
          </form>

          {user ? (
            <div className="flex items-center gap-2">
              <Link
                to="/dashboard"
                className="hidden sm:flex items-center gap-2 rounded-full border border-indigo-500/20 bg-indigo-950/50 px-3 py-1 hover:border-violet-400/40 transition-colors"
              >
                {user.avatarUrl ? (
                  <img
                    src={user.avatarUrl}
                    alt={user.fullName}
                    referrerPolicy="no-referrer"
                    className="h-6 w-6 rounded-full object-cover"
                  />
                ) : (
                  <div className="flex h-6 w-6 items-center justify-center rounded-full bg-gradient-to-br from-indigo-500 to-violet-500 text-xs font-bold text-white">
                    {userInitial}
                  </div>
                )}
                <div className="text-left leading-tight pr-1">
                  <div className="text-xs font-semibold text-white">{user.fullName.split(' ')[0]}</div>
                </div>
              </Link>
              <button
                onClick={async () => {
                  await logout();
                  navigate('/');
                }}
                title="Sign out"
                className="rounded-full border border-white/10 p-2 text-slate-300 hover:bg-white/5 hover:text-white transition-colors"
              >
                <LogOut className="h-4 w-4" />
              </button>
            </div>
          ) : (
            <div className="flex items-center gap-2">
              <Link
                to="/auth"
                className="rounded-full px-3.5 py-2 text-sm font-medium text-slate-200 hover:text-white transition-colors"
              >
                Sign In
              </Link>
              <Link
                to="/auth?mode=register"
                className="learnix-gradient-btn rounded-full px-4 py-2 text-sm font-semibold text-white"
              >
                Get Started
              </Link>
            </div>
          )}

          <button
            onClick={() => setMobileOpen((v) => !v)}
            className="md:hidden rounded-xl border border-white/10 p-2 text-slate-300"
            aria-label="Toggle Menu"
          >
            {mobileOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </button>
        </div>
      </div>

      {mobileOpen && (
        <div className="md:hidden border-t border-indigo-500/15 bg-[#080d22] px-4 py-4 space-y-3">
          <form onSubmit={handleSearch} className="relative">
            <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search courses..."
              className="w-full rounded-xl border border-indigo-500/20 bg-[#0d1430] py-2 pl-9 pr-3 text-sm text-white outline-none"
            />
          </form>
          <div className="flex flex-col gap-1">
            {navLinks.map((item) => {
              const Icon = item.icon;
              return (
                <Link
                  key={item.to}
                  to={item.to}
                  onClick={() => setMobileOpen(false)}
                  className="flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm text-slate-200 hover:bg-white/5"
                >
                  <Icon className="h-4 w-4 text-violet-400" />
                  {item.label}
                </Link>
              );
            })}
            <Link
              to={user ? '/dashboard' : '/auth'}
              onClick={() => setMobileOpen(false)}
              className="flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm text-slate-200 hover:bg-white/5"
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
                <AppProfileIcon className="h-4 w-4 text-violet-400" />
              )}
              Profile
            </Link>
          </div>
        </div>
      )}
    </header>
  );
};
