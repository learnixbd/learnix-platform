import React from 'react';
import { Link, useLocation } from 'react-router-dom';
import {
  AppHomeIcon,
  AppCoursesIcon,
  AppExamsIcon,
  AppProfileIcon,
} from './AppNavIcons';
import { useAuth } from '../context/AuthContext';
import { useLearnixTheme } from '../lib/theme';
import { useLearnixLanguage } from '../lib/language';

export const MobileBottomNav: React.FC = () => {
  const location = useLocation();
  const { user } = useAuth();
  const [theme] = useLearnixTheme();
  const [lang] = useLearnixLanguage();
  const isDark = theme === 'dark';
  const userInitial = user?.fullName?.trim().charAt(0).toUpperCase() || 'L';

  const items = [
    { to: '/', label: lang === 'bn' ? 'হোম' : 'Home', icon: AppHomeIcon, exact: true },
    {
      to: '/courses',
      label: lang === 'bn' ? 'কোর্স' : 'Courses',
      icon: AppCoursesIcon,
      exact: false,
      extraMatch: (p: string) => p.startsWith('/enroll/') || p.startsWith('/watch/'),
    },
    { to: '/exams', label: lang === 'bn' ? 'পরীক্ষা' : 'Exams', icon: AppExamsIcon, exact: false },
  ];

  const isStaffManager = Boolean(user && (user.role === 'ADMIN' || user.role === 'VIDEO_MANAGER'));
  const profileTarget = user ? (isStaffManager ? '/admin' : '/dashboard') : '/auth';
  const profileActive =
    location.pathname.startsWith('/dashboard') ||
    location.pathname.startsWith('/admin') ||
    location.pathname.startsWith('/auth');

  return (
    <nav className="fixed bottom-3 inset-x-3 z-40 md:hidden">
      <div
        className={`grid grid-cols-4 h-[68px] items-center rounded-[34px] border p-1.5 backdrop-blur-xl transition-colors ${
          isDark
            ? 'border-sky-500/20 bg-[#0d152c]/96 shadow-[0_14px_34px_rgba(2,6,23,0.65)]'
            : 'border-sky-100 bg-white/98 shadow-[0_12px_32px_rgba(21,112,239,0.14)]'
        }`}
      >
        {items.map((item) => {
          const active = item.exact
            ? location.pathname === item.to
            : location.pathname.startsWith(item.to) || Boolean(item.extraMatch?.(location.pathname));
          const Icon = item.icon;
          return (
            <Link
              key={item.to}
              to={item.to}
              className={`flex h-full flex-col items-center justify-center gap-0.5 rounded-[26px] text-[11px] transition-all ${
                active
                  ? 'bg-[#1570EF] font-bold text-white shadow-[0_6px_16px_rgba(21,112,239,0.38)]'
                  : isDark
                    ? 'font-medium text-slate-400 hover:text-slate-100'
                    : 'font-medium text-slate-600 hover:text-slate-900'
              }`}
            >
              <Icon className="h-[20px] w-[20px]" />
              <span>{item.label}</span>
            </Link>
          );
        })}

        <Link
          to={profileTarget}
          className={`flex h-full flex-col items-center justify-center gap-0.5 rounded-[26px] text-[11px] transition-all ${
            profileActive
              ? 'bg-[#1570EF] font-bold text-white shadow-[0_6px_16px_rgba(21,112,239,0.38)]'
              : isDark
                ? 'font-medium text-slate-400 hover:text-slate-100'
                : 'font-medium text-slate-600 hover:text-slate-900'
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
              <span
                className={`flex h-[22px] w-[22px] items-center justify-center rounded-full text-[11px] font-bold ${
                  profileActive
                    ? 'bg-white text-[#1570EF]'
                    : 'bg-[#1570EF] text-white'
                }`}
              >
                {userInitial}
              </span>
            )
          ) : (
            <AppProfileIcon className="h-[20px] w-[20px]" />
          )}
          <span>
            {user?.role === 'ADMIN'
              ? 'Admin'
              : user?.role === 'VIDEO_MANAGER'
                ? 'Manage'
                : 'Profile'}
          </span>
        </Link>
      </div>
    </nav>
  );
};
