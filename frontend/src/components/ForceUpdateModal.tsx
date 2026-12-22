import React from 'react';
import { Download, ShieldAlert, ExternalLink } from 'lucide-react';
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
 * Unclosable fullscreen overlay inside the Android WebView layer.
 * Works together with MainActivity's native AlertDialog and backend HTTP 426 enforcement
 * so outdated APKs cannot dismiss the update prompt.
 */
export const ForceUpdateModal: React.FC<ForceUpdateModalProps> = ({ updateInfo }) => {
  if (!updateInfo) return null;

  const handleOpenWebsite = async () => {
    await openExternalUpdateUrl(updateInfo.websiteDownloadUrl);
  };

  return (
    <div
      className="fixed inset-0 z-[99999] flex items-center justify-center bg-[#040714]/95 backdrop-blur-xl p-6 select-none"
      role="alertdialog"
      aria-modal="true"
    >
      <div className="w-full max-w-md rounded-3xl border border-violet-500/35 bg-[#0b1026] p-7 shadow-2xl shadow-indigo-950/80 space-y-5 text-center">
        <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl bg-gradient-to-br from-indigo-500/25 to-violet-600/25 border border-violet-400/30">
          <ShieldAlert className="h-8 w-8 text-violet-300" />
        </div>

        <div className="space-y-2">
          <div className="inline-flex items-center gap-1.5 rounded-full bg-violet-500/15 border border-violet-400/30 px-3 py-1 text-[11px] font-bold uppercase tracking-wider text-violet-200">
            Mandatory Update · v{updateInfo.latestVersionName}
          </div>
          <h2 className="font-display text-2xl font-extrabold text-white">
            New Learnix Update Available
          </h2>
          <p className="text-sm text-slate-300 leading-relaxed">
            {updateInfo.releaseNotes}
          </p>
        </div>

        <div className="rounded-xl border border-indigo-500/20 bg-indigo-950/40 p-3.5 text-xs text-slate-400">
          This update is required to continue using Learnix. Tap the button below to visit the official Learnix website and download the latest APK.
        </div>

        <button
          type="button"
          onClick={handleOpenWebsite}
          className="learnix-gradient-btn w-full inline-flex items-center justify-center gap-2 rounded-xl px-5 py-3.5 text-sm font-bold text-white shadow-lg shadow-indigo-600/30"
        >
          <Download className="h-4 w-4" />
          Update Now on Website
          <ExternalLink className="h-3.5 w-3.5 opacity-80" />
        </button>
      </div>
    </div>
  );
};
