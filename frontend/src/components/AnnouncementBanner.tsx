import React, { useState } from 'react';
import { X } from 'lucide-react';

const BANNER_DISMISSED_KEY = 'learnix_top_banner_closed';

export const AnnouncementBanner: React.FC = () => {
  const [dismissed, setDismissed] = useState<boolean>(() => {
    try {
      return window.sessionStorage.getItem(BANNER_DISMISSED_KEY) === '1';
    } catch {
      return false;
    }
  });

  if (dismissed) return null;

  const handleDismiss = () => {
    setDismissed(true);
    try {
      window.sessionStorage.setItem(BANNER_DISMISSED_KEY, '1');
    } catch {
      // ignore storage errors
    }
  };

  return (
    <div className="relative z-50 w-full bg-[#A81111] text-white border-b border-red-950/30">
      <div className="mx-auto flex max-w-7xl items-center justify-center px-10 py-2 text-center">
        <div className="leading-tight">
          <p className="text-[13px] sm:text-sm font-extrabold tracking-tight text-white">
            More courses coming soon !
          </p>
          <p className="text-[11px] sm:text-xs font-medium text-red-50/95 mt-0.5">
            We are working hard to bring all the courses to you
          </p>
        </div>
        <button
          type="button"
          onClick={handleDismiss}
          aria-label="Close announcement"
          className="absolute right-3 sm:right-5 top-1/2 -translate-y-1/2 flex h-7 w-7 items-center justify-center rounded-full text-white/90 hover:bg-white/15 hover:text-white transition-colors"
        >
          <X className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
};
