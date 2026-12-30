import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowLeft,
  Bell,
  BookOpen,
  Award,
  FileCheck2,
  Settings,
  Check,
  Trash2,
} from 'lucide-react';
import { apiFetch } from '../lib/api';
import { useAuth } from '../context/AuthContext';

interface NotificationRow {
  id: string;
  title: string;
  message: string;
  type: string;
  linkUrl?: string | null;
  isRead: boolean;
  createdAt: string;
}

function formatRelativeTime(iso: string): string {
  const ts = new Date(iso).getTime();
  if (Number.isNaN(ts)) return '';
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 60) return 'Just now';
  const mins = Math.floor(diffSec / 60);
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  if (days < 7) return `${days}d ago`;
  return new Date(iso).toLocaleDateString();
}

const EmptyNotificationsIllustration: React.FC = () => (
  <svg
    width="210"
    height="168"
    viewBox="0 0 210 168"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    className="mx-auto select-none"
  >
    {/* Subtle dashed circle arc behind cards */}
    <circle
      cx="134"
      cy="66"
      r="44"
      stroke="#E2E8F0"
      strokeWidth="1.5"
      strokeDasharray="4 5"
    />

    {/* Back Card with soft blue shadow */}
    <g filter="url(#cardShadow1)">
      <rect x="28" y="42" width="110" height="58" rx="12" fill="#FFFFFF" />
      <path
        d="M28 54C28 47.3726 33.3726 42 40 42H33V100H40C33.3726 100 28 94.6274 28 88V54Z"
        fill="#4F46E5"
      />
      <rect x="28" y="42" width="6" height="58" rx="3" fill="#4F46E5" />
      <rect x="44" y="61" width="38" height="5" rx="2.5" fill="#E5E7EB" />
      <rect x="44" y="73" width="64" height="5" rx="2.5" fill="#EFEFEF" />
    </g>

    {/* Front Card overlapping */}
    <g filter="url(#cardShadow2)">
      <rect x="48" y="74" width="118" height="62" rx="12" fill="#FFFFFF" />
      <rect x="48" y="74" width="6" height="62" rx="3" fill="#4F46E5" />
      <rect x="65" y="94" width="36" height="5" rx="2.5" fill="#E2E5EA" />
      <rect x="65" y="106" width="76" height="5" rx="2.5" fill="#EFEFEF" />
    </g>

    <defs>
      <filter
        id="cardShadow1"
        x="14"
        y="30"
        width="138"
        height="86"
        filterUnits="userSpaceOnUse"
        colorInterpolationFilters="sRGB"
      >
        <feDropShadow dx="0" dy="6" stdDeviation="7" floodColor="#6366F1" floodOpacity="0.12" />
      </filter>
      <filter
        id="cardShadow2"
        x="32"
        y="62"
        width="150"
        height="94"
        filterUnits="userSpaceOnUse"
        colorInterpolationFilters="sRGB"
      >
        <feDropShadow dx="0" dy="8" stdDeviation="8" floodColor="#6366F1" floodOpacity="0.15" />
      </filter>
    </defs>
  </svg>
);

export const NotificationsPage: React.FC = () => {
  const { user, loading: authLoading } = useAuth();
  const navigate = useNavigate();

  const [menuOpen, setMenuOpen] = useState(false);
  const [items, setItems] = useState<NotificationRow[]>([]);
  const [loading, setLoading] = useState(true);

  const loadNotifications = async () => {
    if (!user) {
      setItems([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const res = await apiFetch<{ notifications: NotificationRow[]; unreadCount: number }>(
        '/student/notifications'
      );
      setItems(res.notifications || []);
    } catch {
      setItems([]);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (authLoading) return;
    loadNotifications();
  }, [user, authLoading]);

  const handleMarkAllRead = async () => {
    setMenuOpen(false);
    if (!user) return;
    try {
      await apiFetch('/student/notifications/read-all', { method: 'POST' });
      setItems((prev) => prev.map((n) => ({ ...n, isRead: true })));
    } catch {
      // ignore
    }
  };

  const handleMarkOneRead = async (id: string) => {
    setItems((prev) => prev.map((n) => (n.id === id ? { ...n, isRead: true } : n)));
    try {
      await apiFetch(`/student/notifications/${id}/read`, { method: 'PATCH' });
    } catch {
      // ignore
    }
  };

  const handleDeleteOne = async (id: string) => {
    setItems((prev) => prev.filter((n) => n.id !== id));
    try {
      await apiFetch(`/student/notifications/${id}`, { method: 'DELETE' });
    } catch {
      // ignore
    }
  };

  const handleOpenNotification = (item: NotificationRow) => {
    if (!item.isRead) {
      handleMarkOneRead(item.id);
    }
    if (item.linkUrl) {
      if (item.linkUrl.startsWith('http://') || item.linkUrl.startsWith('https://')) {
        window.open(item.linkUrl, '_blank', 'noopener,noreferrer');
      } else {
        navigate(item.linkUrl);
      }
    }
  };

  const renderTypeIcon = (type: string) => {
    switch (type) {
      case 'EXAM':
        return <FileCheck2 className="h-5 w-5 text-indigo-600" />;
      case 'COURSE':
        return <BookOpen className="h-5 w-5 text-violet-600" />;
      case 'CERTIFICATE':
        return <Award className="h-5 w-5 text-amber-600" />;
      default:
        return <Bell className="h-5 w-5 text-slate-700" />;
    }
  };

  const isLoadingState = authLoading || loading;
  const isEmptyState = !isLoadingState && items.length === 0;

  return (
    <div
      className={`min-h-screen flex flex-col ${
        isEmptyState ? 'bg-[#F5F6F8]' : 'bg-white'
      } text-[#111827] pb-24`}
    >
      {/* Top Header: Back | Centered নোটিফিকেশনস | Settings Gear */}
      <header className="sticky top-0 z-30 bg-white border-b border-[#EFEFEF]">
        <div className="mx-auto flex h-14 max-w-2xl lg:max-w-none lg:px-[clamp(2rem,3.6vw,6rem)] items-center justify-between px-3">
          <button
            type="button"
            onClick={() => navigate(-1)}
            aria-label="Back"
            className="flex h-10 w-10 items-center justify-center rounded-full text-[#111827] hover:bg-slate-100 transition-colors"
          >
            <ArrowLeft className="h-5 w-5" />
          </button>

          <h1 className="text-[19px] font-bold tracking-tight text-[#111827]">
            নোটিফিকেশনস
          </h1>

          <div className="relative">
            <button
              type="button"
              onClick={() => setMenuOpen((v) => !v)}
              aria-label="Notification settings"
              className="flex h-10 w-10 items-center justify-center rounded-full text-[#111827] hover:bg-slate-100 transition-colors"
            >
              <Settings className="h-[22px] w-[22px]" />
            </button>

            {menuOpen && (
              <div className="absolute right-1 top-11 z-40 w-48 rounded-xl border border-slate-200 bg-white py-1.5 shadow-lg">
                <button
                  type="button"
                  onClick={handleMarkAllRead}
                  className="flex w-full items-center gap-2.5 px-4 py-2 text-left text-sm text-[#111827] hover:bg-slate-100"
                >
                  <Check className="h-4 w-4 text-slate-600" />
                  Mark all as read
                </button>
              </div>
            )}
          </div>
        </div>
      </header>

      {/* Body */}
      <div className="mx-auto w-full max-w-2xl lg:max-w-none lg:px-[clamp(2rem,3.6vw,6rem)] lg:py-6 flex-1 flex flex-col">
        {isLoadingState ? (
          /* Exact Skeleton Loading Rows */
          <div className="bg-white divide-y divide-[#EFEFEF]">
            {[1, 2, 3, 4, 5, 6, 7, 8].map((row) => (
              <div key={row} className="flex items-start gap-4 px-5 py-5 animate-pulse">
                <div className="h-11 w-11 rounded-full bg-[#EFEFEF] shrink-0" />
                <div className="flex-1 space-y-2.5 pt-0.5">
                  <div className="h-4 w-[78%] rounded bg-[#EFEFEF]" />
                  <div className="h-3.5 w-[56%] rounded bg-[#EFEFEF]" />
                  <div className="h-3 w-[34%] rounded bg-[#EFEFEF]" />
                </div>
              </div>
            ))}
          </div>
        ) : isEmptyState ? (
          /* Exact Empty State */
          <div className="flex flex-1 flex-col items-center justify-center px-8 py-24 text-center">
            <EmptyNotificationsIllustration />
            <p className="mt-7 max-w-[290px] text-[17px] font-medium leading-relaxed text-[#111827]">
              তোমার নোটিফিকেশনস ও আপডেট এইখানে দেখতে পাবে।
            </p>
          </div>
        ) : (
          /* Real Notifications List */
          <div className="bg-white divide-y divide-[#EFEFEF] lg:divide-y-0 lg:bg-transparent lg:grid lg:grid-cols-2 2xl:grid-cols-3 lg:gap-4">
            {items.map((item) => (
              <div
                key={item.id}
                onClick={() => handleOpenNotification(item)}
                className="flex cursor-pointer items-start gap-3.5 px-4 py-4 lg:rounded-2xl lg:border lg:border-slate-200/90 lg:bg-white lg:p-5 lg:shadow-xs hover:bg-slate-50 transition-colors"
              >
                <div className="relative flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-slate-100">
                  {renderTypeIcon(item.type)}
                  {!item.isRead && (
                    <span className="absolute -left-0.5 top-0.5 h-2.5 w-2.5 rounded-full bg-[#4F46E5] ring-2 ring-white" />
                  )}
                </div>

                <div className="min-w-0 flex-1">
                  <p className="text-[14.5px] font-semibold leading-snug text-[#111827]">
                    {item.title}
                  </p>
                  <p className="mt-1 text-[13.5px] leading-snug text-slate-600 line-clamp-2">
                    {item.message}
                  </p>
                  <p className="mt-1.5 text-xs text-slate-400">
                    {formatRelativeTime(item.createdAt)}
                  </p>
                </div>

                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    handleDeleteOne(item.id);
                  }}
                  aria-label="Remove notification"
                  className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-slate-400 hover:bg-slate-100 hover:text-rose-500"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
