import React, { useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import {
  Search,
  LayoutDashboard,
  FileCheck2,
  Download,
  ShieldCheck,
  LogOut,
  Menu,
  X,
  Compass,
  Smartphone,
} from 'lucide-react';
import { LearnixLogo } from './LearnixLogo';
import { useAuth } from '../context/AuthContext';
import { isNativeMobile } from '../lib/nativeSecurity';

export const Navbar: React.FC = () => {
  const { user, logout } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const [searchQuery, setSearchQuery] = useState('');
  const [mobileOpen, setMobileOpen] = useState(false);

  const handleSearch = (e: React.FormEvent) => {
    e.preventDefault();
    navigate(`/?q=${encodeURIComponent(searchQuery.trim())}`);
    setMobileOpen(false);
  };

  const navLinks = [
    { to: '/', label: 'Explore', icon: Compass },
    { to: '/exams', label: 'Exams', icon: FileCheck2 },
    { to: '/download-app', label: 'Get App', icon: Smartphone },
    ...(user ? [{ to: '/dashboard', label: 'Dashboard', icon: LayoutDashboard }] : []),
    ...(user?.role === 'ADMIN' ? [{ to: '/admin', label: 'Admin Studio', icon: ShieldCheck }] : []),
  ];

  return (
    <header className="sticky top-0 z-50 border-b border-indigo-500/15 bg-[#060918]/85 backdrop-blur-xl">
      <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-4 px-4 sm:px-6 lg:px-8">
        <div className="flex items-center gap-7">
          <Link to="/" className="flex items-center gap-2.5 group">
            <LearnixLogo size={36} className="transition-transform duration-200 group-hover:scale-105" />
            <span className="font-display text-lg font-bold tracking-tight text-white">
              Learnix
            </span>
          </Link>

          <nav className="hidden md:flex items-center gap-1">
            {navLinks.map((item) => {
              const Icon = item.icon;
              const active =
                item.to === '/'
                  ? location.pathname === '/'
                  : location.pathname.startsWith(item.to);
              return (
                <Link
                  key={item.to}
                  to={item.to}
                  className={`flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium transition-colors ${
                    active
                      ? 'bg-indigo-500/20 text-violet-200'
                      : 'text-slate-300 hover:bg-white/5 hover:text-white'
                  }`}
                >
                  <Icon className="h-4 w-4" />
                  {item.label}
                </Link>
              );
            })}
          </nav>
        </div>

        <div className="flex items-center gap-3">
          <form onSubmit={handleSearch} className="hidden lg:flex items-center relative">
            <Search className="absolute left-3 h-4 w-4 text-slate-400" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search courses, AI, cloud..."
              className="w-60 rounded-xl border border-indigo-500/20 bg-[#0d1430]/90 py-1.5 pl-9 pr-3 text-sm text-white placeholder-slate-400 outline-none focus:border-violet-400/60 focus:w-72 transition-all"
            />
          </form>

          {user ? (
            <div className="flex items-center gap-2.5">
              <Link
                to="/dashboard"
                className="hidden sm:flex items-center gap-2 rounded-xl border border-indigo-500/20 bg-indigo-950/50 px-3 py-1.5 hover:border-violet-400/40 transition-colors"
              >
                <div className="flex h-6 w-6 items-center justify-center rounded-full bg-gradient-to-br from-indigo-500 to-violet-500 text-xs font-bold text-white">
                  {user.fullName.charAt(0).toUpperCase()}
                </div>
                <div className="text-left leading-tight">
                  <div className="text-xs font-semibold text-white">{user.fullName.split(' ')[0]}</div>
                  <div className="text-[10px] uppercase tracking-wider text-violet-300">{user.role}</div>
                </div>
              </Link>
              <button
                onClick={async () => {
                  await logout();
                  navigate('/');
                }}
                title="Sign out"
                className="rounded-xl border border-white/10 p-2 text-slate-300 hover:bg-white/5 hover:text-white transition-colors"
              >
                <LogOut className="h-4 w-4" />
              </button>
            </div>
          ) : (
            <div className="flex items-center gap-2">
              <Link
                to="/auth"
                className="rounded-xl px-3.5 py-2 text-sm font-medium text-slate-200 hover:text-white transition-colors"
              >
                Sign In
              </Link>
              <Link
                to="/auth?mode=register"
                className="learnix-gradient-btn rounded-xl px-4 py-2 text-sm font-semibold text-white"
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
          </div>
        </div>
      )}
    </header>
  );
};
