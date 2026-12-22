import React, { useEffect, useState } from 'react';
import {
  Smartphone,
  Download,
  ShieldCheck,
  CheckCircle2,
  Cpu,
  Lock,
  Sparkles,
  FileCode2,
} from 'lucide-react';
import { apiFetch, resolveApiUrl } from '../lib/api';

interface AppReleaseData {
  latestVersionCode: number;
  latestVersionName: string;
  minSupportedVersionCode: number;
  forceUpdate: boolean;
  releaseNotes: string;
  websiteDownloadUrl: string;
  apkDownloadUrl: string;
  apkSha256: string | null;
  fileSizeMb: number | null;
  updatedAt: string;
}

export const DownloadAppPage: React.FC = () => {
  const [release, setRelease] = useState<AppReleaseData | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    apiFetch<{ release: AppReleaseData }>('/app/version')
      .then((res) => setRelease(res.release))
      .catch(() => {
        setRelease({
          latestVersionCode: 1,
          latestVersionName: '1.0.0',
          minSupportedVersionCode: 1,
          forceUpdate: true,
          releaseNotes: 'Official Learnix Android release with native liblearnix_core.so protection.',
          websiteDownloadUrl: window.location.href,
          apkDownloadUrl: '/downloads/learnix-latest.apk',
          apkSha256: null,
          fileSizeMb: null,
          updatedAt: new Date().toISOString(),
        });
      })
      .finally(() => setLoading(false));
  }, []);

  const downloadHref = release ? resolveApiUrl(release.apkDownloadUrl) : '#';

  return (
    <div className="mx-auto max-w-4xl px-4 sm:px-6 lg:px-8 py-12 pb-24 space-y-8">
      <div className="glass-card rounded-3xl p-8 sm:p-10 border border-indigo-500/25 relative overflow-hidden">
        <div className="absolute -right-24 -top-24 h-72 w-72 rounded-full bg-violet-600/15 blur-3xl pointer-events-none" />

        <div className="relative flex flex-col md:flex-row md:items-center justify-between gap-8">
          <div className="space-y-4 max-w-xl">
            <div className="inline-flex items-center gap-2 rounded-full bg-indigo-500/15 border border-indigo-400/30 px-3.5 py-1 text-xs font-semibold text-violet-200">
              <Sparkles className="h-3.5 w-3.5 text-violet-400" />
              Official Learnix Android APK
            </div>

            <h1 className="font-display text-3xl sm:text-4xl font-extrabold text-white tracking-tight">
              Download Learnix for Android
            </h1>

            <p className="text-sm sm:text-base text-slate-300 leading-relaxed">
              Get the latest signed Learnix APK with native hardware-verified offline playback, anti-tamper protection, and ultra-smooth adaptive streaming.
            </p>

            {loading ? (
              <div className="h-12 w-56 animate-pulse rounded-xl bg-white/10" />
            ) : (
              <div className="flex flex-wrap items-center gap-3 pt-2">
                <a
                  href={downloadHref}
                  download
                  className="learnix-gradient-btn inline-flex items-center gap-2.5 rounded-xl px-6 py-3.5 text-sm font-bold text-white shadow-lg shadow-indigo-600/30"
                >
                  <Download className="h-4 w-4" />
                  Download Learnix v{release?.latestVersionName} APK
                </a>
                {release?.fileSizeMb && (
                  <span className="rounded-xl border border-white/10 bg-white/5 px-3.5 py-2 text-xs font-medium text-slate-300">
                    {release.fileSizeMb.toFixed(1)} MB · Android 8.0+
                  </span>
                )}
              </div>
            )}
          </div>

          <div className="flex h-28 w-28 shrink-0 items-center justify-center rounded-3xl bg-gradient-to-br from-indigo-600/25 to-violet-600/25 border border-violet-400/30 shadow-xl">
            <Smartphone className="h-14 w-14 text-violet-300" />
          </div>
        </div>
      </div>

      {release && (
        <div className="grid gap-6 md:grid-cols-2">
          <div className="glass-card rounded-2xl p-6 space-y-3">
            <h2 className="font-display text-lg font-bold text-white flex items-center gap-2">
              <FileCode2 className="h-5 w-5 text-violet-400" />
              What&apos;s New in v{release.latestVersionName}
            </h2>
            <p className="text-sm text-slate-300 whitespace-pre-line leading-relaxed">
              {release.releaseNotes}
            </p>
            <div className="pt-2 text-xs text-slate-400 space-y-1">
              <div>Build Version Code: <span className="text-slate-200 font-mono">{release.latestVersionCode}</span></div>
              <div>Updated: <span className="text-slate-200">{new Date(release.updatedAt).toLocaleDateString()}</span></div>
              {release.apkSha256 && (
                <div className="break-all pt-1">
                  SHA-256: <span className="text-emerald-300 font-mono text-[11px]">{release.apkSha256}</span>
                </div>
              )}
            </div>
          </div>

          <div className="glass-card rounded-2xl p-6 space-y-3.5">
            <h2 className="font-display text-lg font-bold text-white flex items-center gap-2">
              <ShieldCheck className="h-5 w-5 text-emerald-400" />
              How to Install / Update
            </h2>
            <ol className="space-y-2.5 text-sm text-slate-300">
              <li className="flex items-start gap-2.5">
                <CheckCircle2 className="h-4 w-4 text-violet-400 shrink-0 mt-0.5" />
                <span>Tap <strong>Download Learnix APK</strong> above to save the official signed package.</span>
              </li>
              <li className="flex items-start gap-2.5">
                <CheckCircle2 className="h-4 w-4 text-violet-400 shrink-0 mt-0.5" />
                <span>Open the downloaded <code className="text-violet-300">.apk</code> file and allow &quot;Install from this source&quot; if prompted.</span>
              </li>
              <li className="flex items-start gap-2.5">
                <CheckCircle2 className="h-4 w-4 text-violet-400 shrink-0 mt-0.5" />
                <span>Tap <strong>Update / Install</strong> — your account and single-device key remain intact.</span>
              </li>
            </ol>
            <div className="pt-2 flex flex-wrap gap-2 text-[11px] text-slate-400">
              <span className="inline-flex items-center gap-1 rounded-lg bg-white/5 px-2.5 py-1">
                <Cpu className="h-3 w-3 text-violet-400" /> Native C++ Security Core
              </span>
              <span className="inline-flex items-center gap-1 rounded-lg bg-white/5 px-2.5 py-1">
                <Lock className="h-3 w-3 text-emerald-400" /> Signed Release APK
              </span>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
