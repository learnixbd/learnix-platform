import React from 'react';
import { Link, useLocation } from 'react-router-dom';
import { Home, FileCheck2, Smartphone, LayoutDashboard, ShieldCheck } from 'lucide-react';
import { useAuth } from '../context/AuthContext';

export const MobileBottomNav: React.FC = () => {
  const location = useLocation();
  const { user } = useAuth();

  const items = [
    { to: '/', label: 'Home', icon: Home },
    { to: '/exams', label: 'Exams', icon: FileCheck2 },
    { to: '/download-app', label: 'Get App', icon: Smartphone },
    { to: user?.role === 'ADMIN' ? '/admin' : '/dashboard', label: user?.role === 'ADMIN' ? 'Admin' : 'Profile', icon: user?.role === 'ADMIN' ? ShieldCheck : LayoutDashboard },
  ];

  return (
    <nav className="fixed bottom-0 inset-x-0 z-40 md:hidden border-t border-indigo-500/20 bg-[#060918]/95 backdrop-blur-xl pb-[env(safe-area-inset-bottom)]">
      <div className={`grid ${items.length === 4 ? 'grid-cols-4' : 'grid-cols-3'} h-16`}>
        {items.map((item) => {
          const active = location.pathname === item.to;
          const Icon = item.icon;
          return (
            <Link
              key={item.to}
              to={item.to}
              className={`flex flex-col items-center justify-center gap-1 text-[11px] font-medium transition-colors ${
                active ? 'text-violet-400' : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <Icon className={`h-5 w-5 ${active ? 'text-violet-400' : 'text-slate-400'}`} />
              <span>{item.label}</span>
            </Link>
          );
        })}
      </div>
    </nav>
  );
};
