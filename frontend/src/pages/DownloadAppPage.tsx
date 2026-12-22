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
  History,
  Tag,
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

interface AppReleaseHistoryItem {
  id: string;
  versionCode: number;
  versionName: string;
  releaseNotes: string;
  apkDownloadUrl: string;
  apkSha256: string | null;
  fileSizeMb: number | null;
  releasedAt: string;
}

function parseNotesLines(notes: string): string[] {
  return notes
    .split(/\r?\n/)
    .map((line) => line.replace(/^[-*•]\s*/, '').trim())
    .filter(Boolean);
}

export const DownloadAppPage: React.FC = () => {
  const [release, setRelease] = useState<AppReleaseData | null>(null);
  const [history, setHistory] = useState<AppReleaseHistoryItem[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    apiFetch<{ release: AppReleaseData; history?: AppReleaseHistoryItem[] }>('/app/version')
      .then((res) => {
        setRelease(res.release);
        setHistory(res.history || []);
      })
      .catch(() => {
        const fallback: AppReleaseData = {
          latestVersionCode: 5,
          latestVersionName: '1.0.4',
          minSupportedVersionCode: 1,
          forceUpdate: true,
          releaseNotes:
            '- Switched Android app to a crisp Pure White Light UI theme across all screens and bottom navigation bar\n- Synced logged-out Profile icon and circular initial avatar badge across both website and Android app\n- Upgraded YouTube-smooth Cloudflare Edge HTTP 206 caching, larger video read-ahead buffer, and 120 MB local stream cache\n- Enforced strict 9.5 GB R2 free-tier storage cap on Admin uploads to prevent overage charges',
          websiteDownloadUrl: window.location.href,
          apkDownloadUrl: '/api/app/download',
          apkSha256: 'ba56ee628bfca87389b3d03dbc4ac8e18af113b057752f4d46acfc88a8a76fa3',
          fileSizeMb: 4.67,
          updatedAt: new Date().toISOString(),
        };
        setRelease(fallback);
      })
      .finally(() => setLoading(false));
  }, []);

  const rawApkUrl = release?.apkDownloadUrl || '/api/app/download';
  const downloadHref = release
    ? rawApkUrl.includes('/downloads/')
      ? resolveApiUrl('/api/app/download')
      : resolveApiUrl(rawApkUrl)
    : '#';
  const latestBullets = release ? parseNotesLines(release.releaseNotes) : [];

  return (
    <div className="mx-auto max-w-4xl px-4 sm:px-6 lg:px-8 py-12 pb-24 space-y-8">
      <div className="glass-card rounded-3xl p-8 sm:p-10 border border-indigo-500/25 relative overflow-hidden">
        <div className="absolute -right-24 -top-24 h-72 w-72 rounded-full bg-violet-600/15 blur-3xl pointer-events-none" />

        <div className="relative flex flex-col md:flex-row md:items-center justify-between gap-8">
          <div className="space-y-4 max-w-xl">
            <div className="inline-flex items-center gap-2 rounded-full bg-indigo-500/15 border border-indigo-400/30 px-3.5 py-1 text-xs font-semibold text-violet-200">
              <Sparkles className="h-3.5 w-3.5 text-violet-400" />
              Official Learnix Android App {release ? `· v${release.latestVersionName}` : ''}
            </div>

            <h1 className="font-display text-3xl sm:text-4xl font-extrabold text-white tracking-tight">
              Download Learnix for Android
            </h1>

            <p className="text-sm sm:text-base text-slate-300 leading-relaxed">
              Get the latest signed Learnix APK with smooth adaptive video streaming, offline study downloads, live MCQ exams, and instant course access.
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
                    {release.fileSizeMb.toFixed(1)} MB · Android 7.0+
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
          <div className="glass-card rounded-2xl p-6 space-y-3.5">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-display text-lg font-bold text-white flex items-center gap-2">
                <FileCode2 className="h-5 w-5 text-violet-400" />
                What&apos;s New in v{release.latestVersionName}
              </h2>
              <span className="rounded-full bg-emerald-500/15 border border-emerald-400/30 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-300">
                Latest
              </span>
            </div>

            <ul className="space-y-2 text-sm text-slate-300 leading-relaxed">
              {latestBullets.map((item, idx) => (
                <li key={idx} className="flex items-start gap-2">
                  <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0 mt-0.5" />
                  <span>{item}</span>
                </li>
              ))}
            </ul>

            <div className="pt-2 border-t border-white/10 text-xs text-slate-400 space-y-1">
              <div>
                Version: <span className="text-slate-200 font-semibold">v{release.latestVersionName}</span> (Build{' '}
                <span className="text-slate-200 font-mono">{release.latestVersionCode}</span>)
              </div>
              <div>
                Updated: <span className="text-slate-200">{new Date(release.updatedAt).toLocaleDateString()}</span>
              </div>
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
                <span>
                  Tap <strong>Download Learnix v{release.latestVersionName} APK</strong> above to save the official package.
                </span>
              </li>
              <li className="flex items-start gap-2.5">
                <CheckCircle2 className="h-4 w-4 text-violet-400 shrink-0 mt-0.5" />
                <span>
                  Open the downloaded <code className="text-violet-300">.apk</code> file and allow &quot;Install from this source&quot; if prompted.
                </span>
              </li>
              <li className="flex items-start gap-2.5">
                <CheckCircle2 className="h-4 w-4 text-violet-400 shrink-0 mt-0.5" />
                <span>
                  Tap <strong>Update / Install</strong> — your courses, progress, and account stay seamlessly connected.
                </span>
              </li>
            </ol>
            <div className="pt-2 flex flex-wrap gap-2 text-[11px] text-slate-400">
              <span className="inline-flex items-center gap-1 rounded-lg bg-white/5 px-2.5 py-1">
                <Cpu className="h-3 w-3 text-violet-400" /> Native Android Performance
              </span>
              <span className="inline-flex items-center gap-1 rounded-lg bg-white/5 px-2.5 py-1">
                <Lock className="h-3 w-3 text-emerald-400" /> Verified Signed Package
              </span>
            </div>
          </div>
        </div>
      )}

      {/* Version Changelog History (v1.0.1, v1.0.2, ...) */}
      {history.length > 0 && (
        <div className="glass-card rounded-3xl p-6 sm:p-8 space-y-5">
          <div className="flex items-center justify-between gap-3">
            <h2 className="font-display text-xl font-bold text-white flex items-center gap-2.5">
              <History className="h-5 w-5 text-violet-400" />
              Release History &amp; Changelog
            </h2>
            <span className="text-xs text-slate-400">{history.length} release(s)</span>
          </div>

          <div className="space-y-4">
            {history.map((item, idx) => {
              const bullets = parseNotesLines(item.releaseNotes);
              return (
                <div
                  key={item.id}
                  className="rounded-2xl border border-indigo-500/20 bg-[#0b1026]/80 p-5 space-y-3"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2.5">
                      <span className="inline-flex items-center gap-1.5 rounded-full bg-violet-500/20 border border-violet-400/30 px-3 py-1 text-xs font-bold text-violet-200">
                        <Tag className="h-3 w-3" /> v{item.versionName}
                      </span>
                      {idx === 0 && (
                        <span className="rounded-full bg-emerald-500/15 border border-emerald-400/30 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-300">
                          Current
                        </span>
                      )}
                      <span className="text-xs text-slate-400 font-mono">Build #{item.versionCode}</span>
                    </div>
                    <span className="text-xs text-slate-400">
                      {new Date(item.releasedAt).toLocaleDateString()}
                    </span>
                  </div>

                  <ul className="space-y-1.5 text-sm text-slate-300">
                    {bullets.map((line, i) => (
                      <li key={i} className="flex items-start gap-2">
                        <span className="mt-1.5 h-1.5 w-1.5 rounded-full bg-violet-400 shrink-0" />
                        <span>{line}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};
