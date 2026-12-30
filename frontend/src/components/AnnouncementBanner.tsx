import React, { useState } from 'react';
import { X } from 'lucide-react';
import { usePlatformConfig } from '../lib/platformConfig';

const BANNER_DISMISSED_KEY = 'learnix_top_banner_closed';

export const AnnouncementBanner: React.FC = () => {
  const { config } = usePlatformConfig();
  const [dismissed, setDismissed] = useState<boolean>(() => {
    try {
      return window.sessionStorage.getItem(BANNER_DISMISSED_KEY) === '1';
    } catch {
      return false;
    }
  });

  if (!config.announcementEnabled || dismissed || !config.announcementTitle.trim()) {
    return null;
  }

  const handleDismiss = (e: React.MouseEvent) => {
    e.stopPropagation();
    e.preventDefault();
    setDismissed(true);
    try {
      window.sessionStorage.setItem(BANNER_DISMISSED_KEY, '1');
    } catch {
      // ignore storage errors
    }
  };

  const inner = (
    <div className="mx-auto flex max-w-7xl items-center justify-center px-10 py-2 text-center">
      <div className="leading-tight">
        <p className="text-[13px] sm:text-sm font-extrabold tracking-tight text-white">
          {config.announcementTitle}
        </p>
        {config.announcementSubtitle && (
          <p className="text-[11px] sm:text-xs font-medium text-white/90 mt-0.5">
            {config.announcementSubtitle}
          </p>
        )}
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
  );

  return (
    <div
      className="relative z-50 w-full text-white border-b border-black/20"
      style={{ backgroundColor: config.announcementBgColor || '#A81111' }}
    >
      {config.announcementLinkUrl ? (
        <a
          href={config.announcementLinkUrl}
          target={config.announcementLinkUrl.startsWith('http') ? '_blank' : undefined}
          rel="noopener noreferrer"
          className="block hover:brightness-105 transition"
        >
          {inner}
        </a>
      ) : (
        inner
      )}
    </div>
  );
};
