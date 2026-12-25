import React, { useEffect, useState } from 'react';
import { Sparkles, Volume2, FastForward, ShieldCheck, Zap } from 'lucide-react';
import { formatPrice } from '../lib/api';
import { LearnixLogo } from './LearnixLogo';

export interface AdCampaignData {
  id?: string;
  placement?: 'COURSE_ENTRY' | 'VIDEO_PREROLL';
  badge?: string;
  sponsorName?: string;
  headline?: string;
  subheadline?: string;
  ctaText?: string;
  upgradeText?: string;
  skipAfterSec?: number;
  durationSec?: number;
  paidPriceCents?: number;
  courseSlug?: string;
}

interface SponsoredAdOverlayProps {
  mode: 'interstitial' | 'preroll';
  courseTitle: string;
  courseSlug: string;
  paidPriceCents: number;
  ad?: AdCampaignData | null;
  verifying?: boolean;
  onCompleteOrSkip: () => void;
  onUpgradeClick: () => void;
}

export const SponsoredAdOverlay: React.FC<SponsoredAdOverlayProps> = ({
  mode,
  courseTitle,
  paidPriceCents,
  ad,
  verifying = false,
  onCompleteOrSkip,
  onUpgradeClick,
}) => {
  const skipAfter = Math.max(3, ad?.skipAfterSec ?? 5);
  const totalDuration = Math.max(skipAfter + 3, ad?.durationSec ?? 10);
  const [elapsedSec, setElapsedSec] = useState(0);

  useEffect(() => {
    setElapsedSec(0);
    const timer = window.setInterval(() => {
      setElapsedSec((prev) => {
        if (prev + 1 >= totalDuration) {
          window.clearInterval(timer);
          return totalDuration;
        }
        return prev + 1;
      });
    }, 1000);
    return () => window.clearInterval(timer);
  }, [totalDuration, ad?.id]);

  useEffect(() => {
    if (elapsedSec >= totalDuration && !verifying) {
      onCompleteOrSkip();
    }
  }, [elapsedSec, totalDuration, verifying, onCompleteOrSkip]);

  const canSkip = elapsedSec >= skipAfter;
  const skipRemaining = Math.max(0, skipAfter - elapsedSec);
  const totalRemaining = Math.max(0, totalDuration - elapsedSec);
  const progressPct = Math.min(100, Math.round((elapsedSec / totalDuration) * 100));
  const priceLabel = formatPrice(paidPriceCents > 0 ? paidPriceCents : 49900);

  const headline =
    ad?.headline || 'Enjoying Free Classes? Upgrade Anytime for 100% Ad-Free Learning';
  const subheadline =
    ad?.subheadline ||
    `You are enrolled in "${courseTitle}" on the Free (Ad-Supported) plan. Upgrade with TK to remove all course & video ads permanently.`;
  const sponsorName = ad?.sponsorName || 'Learnix Ad-Free Pass';

  if (mode === 'preroll') {
    return (
      <div data-lx-ad-overlay="1" className="dark-hero relative aspect-video w-full overflow-hidden bg-[#070b1d] text-white select-none">
        {/* Ambient background gradient */}
        <div
          className="absolute inset-0"
          style={{
            background:
              'radial-gradient(circle at 20% 25%, rgba(21,112,239,0.34), transparent 52%), radial-gradient(circle at 80% 75%, rgba(124,58,237,0.32), transparent 55%), linear-gradient(135deg, #050918 0%, #0b1433 60%, #111b42 100%)',
          }}
        />

        {/* Top Bar: Ad badge + countdown */}
        <div className="relative z-10 flex items-center justify-between px-3.5 sm:px-5 pt-3 sm:pt-4">
          <div className="inline-flex items-center gap-2 rounded-full bg-black/65 border border-amber-400/40 px-3 py-1 text-[11px] font-bold text-amber-300 backdrop-blur-md">
            <span className="h-2 w-2 rounded-full bg-amber-400 animate-pulse" />
            <span>Ad · 0:{String(totalRemaining).padStart(2, '0')}</span>
            <span className="text-slate-300 font-medium hidden sm:inline">· {sponsorName}</span>
          </div>

          <div className="inline-flex items-center gap-1.5 rounded-full bg-black/55 px-2.5 py-1 text-[11px] font-semibold text-slate-200">
            <Volume2 className="h-3.5 w-3.5 text-sky-400" />
            <span>Sponsored</span>
          </div>
        </div>

        {/* Center Sponsored Visual Card */}
        <div className="relative z-10 flex h-[calc(100%-84px)] flex-col items-center justify-center px-5 sm:px-12 text-center">
          <div className="mb-2.5 inline-flex items-center gap-2 rounded-2xl bg-white/10 border border-white/15 px-3 py-1.5 backdrop-blur-md">
            <LearnixLogo size={22} />
            <span className="text-xs font-extrabold tracking-wide text-sky-200">{sponsorName}</span>
          </div>

          <h3 className="font-display text-base sm:text-2xl font-extrabold text-white max-w-xl leading-snug">
            {headline}
          </h3>
          <p className="mt-1.5 text-[11.5px] sm:text-sm text-slate-300 max-w-lg line-clamp-2">
            {subheadline}
          </p>

          <div className="mt-3.5 sm:mt-5 flex flex-wrap items-center justify-center gap-2.5">
            <button
              type="button"
              onClick={onUpgradeClick}
              className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-[#1570EF] to-violet-600 px-4 py-2 text-xs sm:text-sm font-extrabold text-white shadow-lg hover:brightness-110 transition"
            >
              <Sparkles className="h-3.5 w-3.5" />
              <span>Remove Ads · {priceLabel}</span>
            </button>
          </div>
        </div>

        {/* Bottom Controls + Skip Ad Button + Yellow Ad Progress Bar */}
        <div className="absolute inset-x-0 bottom-0 z-20 space-y-2">
          <div className="flex items-center justify-between px-3.5 sm:px-5 pb-1">
            <span className="text-[11px] font-medium text-slate-300 truncate max-w-[55%]">
              Free Plan (With Ads) · Video starts after ad
            </span>

            <button
              type="button"
              disabled={!canSkip || verifying}
              onClick={onCompleteOrSkip}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-3.5 py-1.5 text-xs sm:text-sm font-extrabold transition ${
                canSkip && !verifying
                  ? 'border-white/70 bg-black/80 text-white hover:bg-white hover:text-slate-950 cursor-pointer shadow-lg'
                  : 'border-white/20 bg-black/65 text-slate-300 cursor-not-allowed'
              }`}
            >
              {verifying ? (
                <span>Starting video...</span>
              ) : canSkip ? (
                <>
                  <span>Skip Ad</span>
                  <FastForward className="h-3.5 w-3.5 fill-current" />
                </>
              ) : (
                <span>Skip Ad in {skipRemaining}s</span>
              )}
            </button>
          </div>

          <div className="h-1 w-full bg-white/20">
            <div
              className="h-full bg-amber-400 transition-all duration-700 ease-linear"
              style={{ width: `${progressPct}%` }}
            />
          </div>
        </div>
      </div>
    );
  }

  // Interstitial Mode (Course Entry Ad for Free Enrollment)
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm animate-learnix-pop">
      <div className="dark-hero relative w-full max-w-lg overflow-hidden rounded-3xl border border-sky-500/30 bg-[#0a1128] text-white shadow-2xl">
        {/* Progress bar at top */}
        <div className="h-1 w-full bg-white/10">
          <div
            className="h-full bg-amber-400 transition-all duration-700 ease-linear"
            style={{ width: `${progressPct}%` }}
          />
        </div>

        <div className="p-6 sm:p-7 space-y-5">
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-500/15 border border-amber-400/35 px-3 py-1 text-[11px] font-extrabold text-amber-300">
              <span className="h-1.5 w-1.5 rounded-full bg-amber-400 animate-pulse" />
              {ad?.badge || 'Sponsored · Free Plan Ad'}
            </span>

            <button
              type="button"
              disabled={!canSkip}
              onClick={onCompleteOrSkip}
              className={`inline-flex items-center gap-1.5 rounded-xl border px-3.5 py-1.5 text-xs font-extrabold transition ${
                canSkip
                  ? 'border-white/50 bg-white text-slate-950 hover:bg-slate-100 shadow'
                  : 'border-white/15 bg-white/5 text-slate-300 cursor-not-allowed'
              }`}
            >
              {canSkip ? (
                <>
                  <span>Skip Ad</span>
                  <FastForward className="h-3.5 w-3.5 fill-current" />
                </>
              ) : (
                <span>Skip in {skipRemaining}s</span>
              )}
            </button>
          </div>

          <div className="rounded-2xl border border-white/10 bg-gradient-to-br from-[#101c42] via-[#0d1636] to-[#1b1240] p-5 space-y-3">
            <div className="flex items-center gap-2.5">
              <LearnixLogo size={32} />
              <div>
                <p className="text-[11px] font-bold uppercase tracking-wider text-sky-300">
                  {sponsorName}
                </p>
                <p className="text-xs text-slate-300">{courseTitle}</p>
              </div>
            </div>

            <h3 className="font-display text-xl font-extrabold text-white leading-snug">
              {headline}
            </h3>
            <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">{subheadline}</p>

            <div className="grid grid-cols-2 gap-2 pt-1 text-[11.5px] text-slate-200">
              <div className="flex items-center gap-1.5 rounded-xl bg-white/5 px-2.5 py-2">
                <ShieldCheck className="h-3.5 w-3.5 text-emerald-400 shrink-0" />
                <span>Zero Video Ads</span>
              </div>
              <div className="flex items-center gap-1.5 rounded-xl bg-white/5 px-2.5 py-2">
                <Zap className="h-3.5 w-3.5 text-amber-400 shrink-0" />
                <span>Zero Course Entry Ads</span>
              </div>
            </div>
          </div>

          <div className="flex flex-col sm:flex-row items-center gap-2.5">
            <button
              type="button"
              onClick={onUpgradeClick}
              className="w-full sm:flex-1 inline-flex items-center justify-center gap-2 rounded-xl bg-[#1570EF] hover:bg-[#1D4ED8] px-4 py-3 text-xs sm:text-sm font-extrabold text-white shadow-lg transition"
            >
              <Sparkles className="h-4 w-4" />
              <span>Upgrade to Ad-Free · {priceLabel}</span>
            </button>

            {canSkip && (
              <button
                type="button"
                onClick={onCompleteOrSkip}
                className="w-full sm:w-auto rounded-xl border border-white/15 bg-white/5 hover:bg-white/10 px-4 py-3 text-xs sm:text-sm font-bold text-slate-200 transition"
              >
                Continue with Ads
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
