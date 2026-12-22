import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { HardDrive, Trash2, Play, ShieldCheck, Lock, Clock, RefreshCw } from 'lucide-react';
import {
  listVaultEntries,
  deleteVaultEntry,
  decryptVaultEntry,
  getVaultStorageUsage,
  VaultEntry,
} from '../lib/offlineVault';
import { formatDuration } from '../lib/api';
import { PremiumVideoPlayer } from '../components/PremiumVideoPlayer';

function formatBytes(bytes: number): string {
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

export const DownloadsPage: React.FC = () => {
  const [entries, setEntries] = useState<VaultEntry[]>([]);
  const [storage, setStorage] = useState({ usedBytes: 0, quotaBytes: 2 * 1024 * 1024 * 1024 });
  const [activePlayback, setActivePlayback] = useState<{ title: string; url: string } | null>(null);
  const [error, setError] = useState('');

  const loadVault = async () => {
    const [items, usage] = await Promise.all([listVaultEntries(), getVaultStorageUsage()]);
    setEntries(items);
    setStorage(usage);
  };

  useEffect(() => {
    loadVault();
  }, []);

  const handlePlayOffline = async (entry: VaultEntry) => {
    setError('');
    try {
      const res = await decryptVaultEntry(entry.lessonId);
      if (!res || res.expired) {
        setError('Offline license has expired or device mismatch detected. Please renew online.');
        return;
      }
      setActivePlayback({ title: `${entry.courseTitle} — ${entry.lessonTitle}`, url: res.manifestUrl });
    } catch {
      setError('Decryption failed. Key integrity verification rejected this asset.');
    }
  };

  const handleDelete = async (lessonId: string) => {
    await deleteVaultEntry(lessonId);
    if (activePlayback) setActivePlayback(null);
    await loadVault();
  };

  const usedPct = Math.min(100, Math.round((storage.usedBytes / Math.max(1, storage.quotaBytes)) * 100));

  return (
    <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8 py-8 pb-20 space-y-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="inline-flex items-center gap-1.5 rounded-full bg-indigo-500/15 border border-indigo-400/25 px-3 py-1 text-xs font-semibold text-violet-200 mb-2">
            <ShieldCheck className="h-3.5 w-3.5 text-emerald-400" />
            AES-256-GCM Encrypted App-Private Vault
          </div>
          <h1 className="font-display text-3xl font-extrabold text-white">Offline Download Manager</h1>
          <p className="text-sm text-slate-400 mt-1">
            Downloaded lessons are sealed with device-bound expiring keys and never exposed to public storage.
          </p>
        </div>

        <button
          onClick={loadVault}
          className="inline-flex items-center gap-2 rounded-xl border border-indigo-500/25 bg-[#0d1430] px-4 py-2 text-xs font-semibold text-slate-200 hover:border-violet-400"
        >
          <RefreshCw className="h-3.5 w-3.5" /> Refresh Vault
        </button>
      </div>

      {/* Storage Telemetry Card */}
      <div className="glass-card rounded-2xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-3.5">
          <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-violet-600/20 border border-violet-500/30">
            <HardDrive className="h-6 w-6 text-violet-300" />
          </div>
          <div>
            <div className="text-sm font-bold text-white">Encrypted Vault Storage</div>
            <div className="text-xs text-slate-400">
              {formatBytes(storage.usedBytes)} used of {formatBytes(storage.quotaBytes)} available ({entries.length} lessons)
            </div>
          </div>
        </div>
        <div className="w-full sm:w-64">
          <div className="h-2.5 w-full rounded-full bg-slate-800 overflow-hidden">
            <div
              className="h-full rounded-full bg-gradient-to-r from-indigo-500 to-violet-400"
              style={{ width: `${Math.max(usedPct, entries.length ? 4 : 0)}%` }}
            />
          </div>
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-4 text-sm text-rose-200">
          {error}
        </div>
      )}

      {activePlayback && (
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-lg font-bold text-white">
              Offline Playback: {activePlayback.title}
            </h2>
            <button
              onClick={() => setActivePlayback(null)}
              className="text-xs text-slate-400 hover:text-white"
            >
              Close Player
            </button>
          </div>
          <PremiumVideoPlayer
            streamUrl={activePlayback.url}
            title={activePlayback.title}
            watermarkText="Learnix Offline Vault · Decrypted In-Memory"
          />
        </div>
      )}

      {entries.length === 0 ? (
        <div className="glass-panel rounded-3xl p-12 text-center space-y-3">
          <Lock className="mx-auto h-10 w-10 text-violet-400/70" />
          <h2 className="font-display text-xl font-bold text-white">No Offline Lessons Saved Yet</h2>
          <p className="text-sm text-slate-400 max-w-md mx-auto">
            Open any enrolled or free demo course and click "Offline" on a lesson to seal an encrypted copy for offline study.
          </p>
          <Link
            to="/"
            className="learnix-gradient-btn mt-2 inline-block rounded-xl px-5 py-2.5 text-sm font-semibold text-white"
          >
            Browse Courses
          </Link>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {entries.map((entry) => {
            const expired = new Date(entry.expiresAt) < new Date();
            return (
              <div
                key={entry.lessonId}
                className="glass-card rounded-2xl p-5 flex items-center justify-between gap-4"
              >
                <div className="min-w-0 space-y-1">
                  <div className="text-xs font-semibold text-violet-300 truncate">{entry.courseTitle}</div>
                  <h3 className="font-display text-base font-bold text-white truncate">
                    {entry.lessonTitle}
                  </h3>
                  <div className="flex flex-wrap items-center gap-3 text-xs text-slate-400">
                    <span className="flex items-center gap-1">
                      <Clock className="h-3.5 w-3.5" />
                      {formatDuration(entry.durationSec)}
                    </span>
                    <span>{formatBytes(entry.sizeBytes)}</span>
                    <span className={expired ? 'text-rose-400' : 'text-emerald-400'}>
                      {expired
                        ? 'License Expired'
                        : `Valid until ${new Date(entry.expiresAt).toLocaleDateString()}`}
                    </span>
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    onClick={() => handlePlayOffline(entry)}
                    disabled={expired}
                    className="learnix-gradient-btn rounded-xl px-3.5 py-2 text-xs font-semibold text-white disabled:opacity-40 flex items-center gap-1.5"
                  >
                    <Play className="h-3.5 w-3.5 fill-current" /> Play
                  </button>
                  <button
                    onClick={() => handleDelete(entry.lessonId)}
                    title="Delete from vault"
                    className="rounded-xl border border-rose-500/25 p-2 text-rose-300 hover:bg-rose-500/15"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
