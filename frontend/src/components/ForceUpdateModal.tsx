import React from 'react';
import { Download } from 'lucide-react';
import { openExternalUpdateUrl } from '../lib/nativeSecurity';

export interface MandatoryUpdateInfo {
  latestVersionCode: number;
  latestVersionName: string;
  releaseNotes: string;
  websiteDownloadUrl: string;
}

interface ForceUpdateModalProps {
  updateInfo: MandatoryUpdateInfo | null;
}

/**
 * Unclosable premium fullscreen update modal.
 * Shows only the new version prompt and a large colourful Update button (no feature list).
 */
export const ForceUpdateModal: React.FC<ForceUpdateModalProps> = ({ updateInfo }) => {
  if (!updateInfo) return null;

  const rawVersion = (updateInfo.latestVersionName || 'Latest').trim();
  const versionTag = /^v/i.test(rawVersion) ? rawVersion : `v${rawVersion}`;

  const handleOpenWebsite = async () => {
    await openExternalUpdateUrl(updateInfo.websiteDownloadUrl);
  };

  return (
    <div
      className="fixed inset-0 z-[99999] flex items-center justify-center bg-slate-950/75 backdrop-blur-md p-5 select-none"
      role="alertdialog"
      aria-modal="true"
    >
      <div className="relative w-full max-w-[390px] overflow-hidden rounded-[28px] bg-white shadow-[0_28px_80px_-12px_rgba(79,70,229,0.45)] border border-slate-200/80 text-center">
        {/* Top colourful gradient accent bar */}
        <div className="h-1.5 w-full bg-gradient-to-r from-indigo-600 via-purple-600 to-pink-500" />

        <div className="px-7 pt-8 pb-7 flex flex-col items-center">
          {/* Vibrant gradient icon orb */}
          <div className="relative flex h-[76px] w-[76px] items-center justify-center rounded-[24px] bg-gradient-to-br from-indigo-600 via-purple-600 to-pink-500 shadow-[0_14px_32px_-6px_rgba(147,51,234,0.55)]">
            <Download className="h-9 w-9 text-white stroke-[2.3]" />
          </div>

          {/* Version pill */}
          <div className="mt-5 inline-flex items-center rounded-full border border-violet-200 bg-gradient-to-r from-indigo-50 to-pink-50 px-3.5 py-1 text-[11.5px] font-bold tracking-wider text-violet-700 uppercase">
            NEW · {versionTag}
          </div>

          {/* Main title */}
          <h2 className="mt-3.5 text-[22px] font-extrabold tracking-tight text-slate-900 leading-snug">
            New Version {versionTag} Available
          </h2>

          {/* Clean Bengali prompt (no feature list) */}
          <p className="mt-2.5 text-[15px] font-medium text-slate-600 leading-relaxed">
            অনুগ্রহ করে সর্বশেষ ভার্সনটি আপডেট করুন।
          </p>

          {/* Large colourful premium CTA button */}
          <button
            type="button"
            onClick={handleOpenWebsite}
            className="mt-7 w-full h-[60px] inline-flex items-center justify-center gap-2.5 rounded-[18px] bg-gradient-to-r from-indigo-600 via-purple-600 to-pink-500 px-6 text-[17px] font-extrabold text-white shadow-[0_14px_30px_-6px_rgba(147,51,234,0.55)] transition-all duration-200 hover:brightness-110 hover:shadow-[0_18px_36px_-6px_rgba(236,72,153,0.55)] active:scale-[0.98]"
          >
            <Download className="h-5 w-5 stroke-[2.4]" />
            <span>Update Now</span>
          </button>
        </div>
      </div>
    </div>
  );
};
