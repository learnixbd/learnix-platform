import React, { useEffect, useState, useCallback } from 'react';
import { useParams, useNavigate, Link } from 'react-router-dom';
import { ArrowLeft, ShieldCheck, Download, CheckCircle2, Lock } from 'lucide-react';
import { apiFetch, getDeviceId } from '../lib/api';
import { syncServerClock } from '../lib/deviceCrypto';
import { PremiumVideoPlayer, PlayerSubtitle } from '../components/PremiumVideoPlayer';
import { downloadEncryptedLesson, DownloadProgressState } from '../lib/offlineVault';
import { isNativeMobile } from '../lib/nativeSecurity';
import { useAuth } from '../context/AuthContext';

interface AuthPlaybackResponse {
  lesson: {
    id: string;
    title: string;
    description: string | null;
    durationSec: number;
    isDemo: boolean;
    allowDownload: boolean;
    courseId: string;
    courseSlug: string;
    courseTitle: string;
    chapterTitle: string;
  };
  playback: {
    bsaHash: string;
    proofSeed: string;
    serverTimeMs?: number;
    unlockEndpoint: string;
    streamType: 'HLS' | 'MP4';
    expiresInSeconds: number;
    subtitles: PlayerSubtitle[];
    protectionPolicy: {
      watermarkText: string;
    };
  };
  resumePositionSec: number;
  savedPlaybackRate: number;
  navigation: {
    prevLesson: { id: string; title: string } | null;
    nextLesson: { id: string; title: string } | null;
  };
}

export const WatchPage: React.FC = () => {
  const { lessonId } = useParams<{ lessonId: string }>();
  const navigate = useNavigate();
  const { user } = useAuth();
  const [data, setData] = useState<AuthPlaybackResponse | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [dlState, setDlState] = useState<DownloadProgressState | null>(null);
  const nativeApp = isNativeMobile();

  useEffect(() => {
    if (!lessonId) return;
    setLoading(true);
    setError('');
    apiFetch<AuthPlaybackResponse>(`/video/lessons/${lessonId}/authorize`, {
      method: 'POST',
      body: JSON.stringify({
        deviceId: getDeviceId(),
        riskSignals: { isRooted: false, isDebuggerAttached: false },
      }),
    })
      .then((res) => {
        if (res.playback?.serverTimeMs) {
          syncServerClock(res.playback.serverTimeMs);
        }
        setData(res);
      })
      .catch((err) => setError(err instanceof Error ? err.message : 'Unable to authorize video'))
      .finally(() => setLoading(false));
  }, [lessonId]);

  const handleProgressSync = useCallback(
    async (positionSec: number, durationSec: number, rate: number, completed?: boolean) => {
      if (!user || !lessonId) return;
      try {
        await apiFetch(`/video/lessons/${lessonId}/progress`, {
          method: 'POST',
          body: JSON.stringify({ positionSec, durationSec, playbackRate: rate, completed }),
        });
      } catch {
        // Non-blocking sync
      }
    },
    [user, lessonId]
  );

  if (loading) {
    return (
      <div className="mx-auto max-w-6xl px-4 py-8 space-y-4">
        <div className="h-8 w-48 rounded-lg skeleton-shimmer" />
        <div className="aspect-video w-full rounded-2xl skeleton-shimmer" />
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="mx-auto max-w-2xl px-4 py-20 text-center space-y-5">
        <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl bg-rose-500/15 border border-rose-500/30">
          <Lock className="h-8 w-8 text-rose-400" />
        </div>
        <h1 className="font-display text-2xl font-bold text-white">Playback Authorization Required</h1>
        <p className="text-sm text-slate-400">{error || 'This lesson requires an active enrollment.'}</p>
        <div className="flex justify-center gap-3">
          <button
            onClick={() => navigate(-1)}
            className="rounded-xl border border-white/15 px-5 py-2.5 text-sm text-slate-200 hover:bg-white/5"
          >
            Go Back
          </button>
          <Link
            to="/auth"
            className="learnix-gradient-btn rounded-xl px-5 py-2.5 text-sm font-semibold text-white"
          >
            Sign In / Enroll
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8 py-6 pb-16 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link
          to={`/courses/${data.lesson.courseSlug}`}
          className="inline-flex items-center gap-2 text-sm font-medium text-slate-300 hover:text-white"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to {data.lesson.courseTitle}
        </Link>

        <div className="flex items-center gap-2">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-3 py-1 text-xs font-medium text-emerald-300">
            <ShieldCheck className="h-3.5 w-3.5" />
            HD Stream
          </span>

          {/* Strictly Android App ONLY — ZERO download button on website */}
          {nativeApp && user && data.lesson.allowDownload && (
            <button
              onClick={() =>
                downloadEncryptedLesson(data.lesson.id, data.lesson.courseSlug, setDlState).catch(() => {})
              }
              className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-500/30 bg-indigo-950/60 px-3.5 py-1.5 text-xs font-semibold text-violet-200 hover:border-violet-400"
            >
              {dlState?.status === 'completed' ? (
                <>
                  <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" /> Saved Offline
                </>
              ) : dlState?.status === 'downloading' ? (
                <>Downloading {dlState.progress}%</>
              ) : (
                <>
                  <Download className="h-3.5 w-3.5" /> Save Offline
                </>
              )}
            </button>
          )}
        </div>
      </div>

      {dlState?.status === 'error' && dlState.error && (
        <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-2.5 text-xs text-rose-200">
          {dlState.error}
        </div>
      )}

      <PremiumVideoPlayer
        bsaHash={data.playback.bsaHash}
        proofSeed={data.playback.proofSeed}
        serverTimeMs={data.playback.serverTimeMs}
        streamType={data.playback.streamType}
        title={`${data.lesson.chapterTitle} — ${data.lesson.title}`}
        subtitleTrack={data.playback.subtitles}
        resumePositionSec={data.resumePositionSec}
        initialPlaybackRate={data.savedPlaybackRate}
        watermarkText={data.playback.protectionPolicy.watermarkText}
        hasPrev={Boolean(data.navigation.prevLesson)}
        hasNext={Boolean(data.navigation.nextLesson)}
        onPrev={() => data.navigation.prevLesson && navigate(`/watch/${data.navigation.prevLesson.id}`)}
        onNext={() => data.navigation.nextLesson && navigate(`/watch/${data.navigation.nextLesson.id}`)}
        onProgressSync={handleProgressSync}
      />

      <div className="glass-card rounded-2xl p-6 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-violet-300">
              {data.lesson.chapterTitle}
            </p>
            <h1 className="font-display text-2xl font-bold text-white mt-1">
              {data.lesson.title}
            </h1>
          </div>
          {data.navigation.nextLesson && (
            <Link
              to={`/watch/${data.navigation.nextLesson.id}`}
              className="learnix-gradient-btn rounded-xl px-4 py-2 text-xs font-semibold text-white"
            >
              Next: {data.navigation.nextLesson.title} →
            </Link>
          )}
        </div>
        {data.lesson.description && (
          <p className="text-sm text-slate-300 leading-relaxed">{data.lesson.description}</p>
        )}
      </div>
    </div>
  );
};
