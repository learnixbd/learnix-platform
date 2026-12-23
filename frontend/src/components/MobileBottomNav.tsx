import React from 'react';
import { Link, useLocation } from 'react-router-dom';
import {
  AppHomeIcon,
  AppCoursesIcon,
  AppExamsIcon,
  AppDownloadIcon,
  AppProfileIcon,
} from './AppNavIcons';
import { useAuth } from '../context/AuthContext';
import { useLearnixTheme } from '../lib/theme';

export const MobileBottomNav: React.FC = () => {
  const location = useLocation();
  const { user } = useAuth();
  const [theme] = useLearnixTheme();
  const isDark = theme === 'dark';
  const userInitial = user?.fullName?.trim().charAt(0).toUpperCase() || 'L';

  const items = [
    { to: '/', label: 'Home', icon: AppHomeIcon, exact: true },
    { to: '/courses', label: 'Courses', icon: AppCoursesIcon, exact: false },
    { to: '/exams', label: 'Exams', icon: AppExamsIcon, exact: false },
    { to: '/download-app', label: 'Get App', icon: AppDownloadIcon, exact: false },
  ];

  const profileTarget = user ? (user.role === 'ADMIN' ? '/admin' : '/dashboard') : '/auth';
  const profileActive =
    location.pathname.startsWith('/dashboard') ||
    location.pathname.startsWith('/admin') ||
    location.pathname.startsWith('/auth');

  return (
    <nav className="fixed bottom-3 inset-x-3 z-40 md:hidden">
      <div
        className={`grid grid-cols-5 h-[66px] items-center rounded-full border p-1 shadow-xl backdrop-blur-xl transition-colors ${
          isDark
            ? 'border-white/10 bg-[#111524]/95'
            : 'border-slate-200 bg-white/95'
        }`}
      >
        {items.map((item) => {
          const active = item.exact
            ? location.pathname === item.to
            : location.pathname.startsWith(item.to);
          const Icon = item.icon;
          return (
            <Link
              key={item.to}
              to={item.to}
              className={`flex h-full flex-col items-center justify-center gap-0.5 rounded-full text-[11px] transition-all ${
                active
                  ? isDark
                    ? 'bg-white/15 font-bold text-white'
                    : 'bg-indigo-50 font-bold text-indigo-600'
                  : isDark
                    ? 'font-medium text-[#8E929B] hover:text-slate-200'
                    : 'font-medium text-slate-500 hover:text-slate-900'
              }`}
            >
              <Icon className="h-[20px] w-[20px]" />
              <span>{item.label}</span>
            </Link>
          );
        })}

        <Link
          to={profileTarget}
          className={`flex h-full flex-col items-center justify-center gap-0.5 rounded-full text-[11px] transition-all ${
            profileActive
              ? isDark
                ? 'bg-white/15 font-bold text-white'
                : 'bg-indigo-50 font-bold text-indigo-600'
              : isDark
                ? 'font-medium text-[#8E929B] hover:text-slate-200'
                : 'font-medium text-slate-500 hover:text-slate-900'
          }`}
        >
          {user ? (
            user.avatarUrl ? (
              <img
                src={user.avatarUrl}
                alt={user.fullName}
                referrerPolicy="no-referrer"
                className="h-[22px] w-[22px] rounded-full object-cover"
              />
            ) : (
              <span className="flex h-[22px] w-[22px] items-center justify-center rounded-full bg-gradient-to-br from-indigo-500 to-violet-500 text-[11px] font-bold text-white">
                {userInitial}
              </span>
            )
          ) : (
            <AppProfileIcon className="h-[20px] w-[20px]" />
          )}
          <span>{user?.role === 'ADMIN' ? 'Admin' : 'Profile'}</span>
        </Link>
      </div>
    </nav>
  );
};
