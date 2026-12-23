import React, { useEffect, useState, useCallback, useMemo } from 'react';
import { useParams, useNavigate, Link } from 'react-router-dom';
import { ArrowLeft, Download, CheckCircle2, Lock, Play } from 'lucide-react';
import { apiFetch, getDeviceId, resolveApiUrl } from '../lib/api';
import { syncServerClock } from '../lib/deviceCrypto';
import { PremiumVideoPlayer, PlayerSubtitle } from '../components/PremiumVideoPlayer';
import { downloadEncryptedLesson, DownloadProgressState } from '../lib/offlineVault';
import { isNativeMobile } from '../lib/nativeSecurity';
import { useAuth } from '../context/AuthContext';

interface PlaylistLesson {
  id: string;
  title: string;
  durationSec: number;
  isDemo: boolean;
  thumbnailUrl: string | null;
  lectureNumber: number;
  topic: string | null;
  chapterId: string;
  chapterTitle: string;
  isLocked: boolean;
}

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
    chapterId?: string;
    chapterTitle: string;
    thumbnailUrl?: string | null;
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
  playlist?: {
    title: string;
    courseTitle: string;
    chapterTitle: string;
    courseThumbnailUrl: string | null;
    currentIndex: number;
    totalLessons: number;
    hasMultipleChapters: boolean;
    lessons: PlaylistLesson[];
    allLessons?: PlaylistLesson[];
  };
}

function formatDurationBadge(sec: number): string {
  if (!Number.isFinite(sec) || sec <= 0) return 'HD';
  const total = Math.floor(sec);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h > 0) {
    return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }
  return `${m}:${String(s).padStart(2, '0')}`;
}

export const WatchPage: React.FC = () => {
  const { lessonId } = useParams<{ lessonId: string }>();
  const navigate = useNavigate();
  const { user } = useAuth();
  const [data, setData] = useState<AuthPlaybackResponse | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [dlState, setDlState] = useState<DownloadProgressState | null>(null);
  const [showAllCourse, setShowAllCourse] = useState(false);
  const [autoplay, setAutoplay] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem('learnix_autoplay');
      return saved === null ? true : saved === '1';
    } catch {
      return true;
    }
  });
  const nativeApp = isNativeMobile();

  const toggleAutoplay = () => {
    setAutoplay((prev) => {
      const next = !prev;
      try {
        localStorage.setItem('learnix_autoplay', next ? '1' : '0');
      } catch {
        // ignore storage errors
      }
      return next;
    });
  };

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

  const displayedLessons = useMemo<PlaylistLesson[]>(() => {
    if (!data?.playlist) return [];
    if (showAllCourse && data.playlist.allLessons && data.playlist.allLessons.length > 0) {
      return data.playlist.allLessons;
    }
    return data.playlist.lessons || [];
  }, [data, showAllCourse]);

  const activePlaylistIdx = useMemo(() => {
    if (!data) return 0;
    const idx = displayedLessons.findIndex((item) => item.id === data.lesson.id);
    return idx >= 0 ? idx : 0;
  }, [displayedLessons, data]);

  if (loading) {
    return (
      <div className="mx-auto max-w-[1440px] px-3 sm:px-6 lg:px-8 py-6">
        <div className="h-7 w-44 rounded-lg skeleton-shimmer mb-5" />
        <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_370px] xl:grid-cols-[minmax(0,1fr)_400px] gap-5">
          <div className="aspect-video w-full rounded-2xl skeleton-shimmer" />
          <div className="h-[460px] w-full rounded-2xl skeleton-shimmer" />
        </div>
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

  const playlistTitle = showAllCourse
    ? data.lesson.courseTitle
    : data.playlist?.title || data.lesson.chapterTitle;

  return (
    <div className="mx-auto max-w-[1440px] px-3 sm:px-6 lg:px-8 py-4 sm:py-6 pb-16 space-y-4">
      {/* Compact top bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link
          to={`/courses/${data.lesson.courseSlug}`}
          className="inline-flex items-center gap-2 text-sm font-medium text-slate-300 hover:text-white transition"
        >
          <ArrowLeft className="h-4 w-4" />
          <span className="truncate max-w-[260px] sm:max-w-md">{data.lesson.courseTitle}</span>
        </Link>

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

      {dlState?.status === 'error' && dlState.error && (
        <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-2.5 text-xs text-rose-200">
          {dlState.error}
        </div>
      )}

      {/* Desktop: Side-by-side (Player left + Lecture Playlist right)
          Mobile: Stacked (Player top + Lecture Playlist directly below) */}
      <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_370px] xl:grid-cols-[minmax(0,1fr)_400px] gap-4 lg:gap-5 items-start">
        {/* Left Column: Video Player + Lesson Description */}
        <div className="space-y-4 min-w-0">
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
            autoPlayNext={autoplay}
            onPrev={() => data.navigation.prevLesson && navigate(`/watch/${data.navigation.prevLesson.id}`)}
            onNext={() => data.navigation.nextLesson && navigate(`/watch/${data.navigation.nextLesson.id}`)}
            onProgressSync={handleProgressSync}
          />

          {/* Lesson details card (shown below player on desktop, below playlist on mobile via order) */}
          <div className="hidden lg:block rounded-2xl border border-white/10 bg-[#141519] p-5 space-y-2">
            <p className="text-xs font-semibold uppercase tracking-wider text-teal-400">
              {data.lesson.chapterTitle}
            </p>
            <h1 className="font-display text-xl font-bold text-white leading-snug">
              {data.lesson.title}
            </h1>
            {data.lesson.description && (
              <p className="text-sm text-slate-300 leading-relaxed pt-1">{data.lesson.description}</p>
            )}
          </div>
        </div>

        {/* Right Column (Desktop) / Below Video (Mobile): Courseflix-style Lecture Playlist */}
        <aside className="rounded-2xl border border-white/10 bg-[#141519] overflow-hidden shadow-2xl flex flex-col lg:max-h-[calc(100vh-110px)] lg:sticky lg:top-20">
          {/* Playlist Header */}
          <div className="px-4 pt-4 pb-3 border-b border-white/[0.07] space-y-2.5">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <h2 className="text-[15px] font-bold text-white leading-snug line-clamp-2">
                  {playlistTitle}
                </h2>
                <p className="text-xs text-slate-400 mt-1">
                  Lesson {activePlaylistIdx + 1} of {Math.max(1, displayedLessons.length)}
                </p>
              </div>

              {/* Autoplay Toggle */}
              <button
                type="button"
                role="switch"
                aria-checked={autoplay}
                onClick={toggleAutoplay}
                className="flex items-center gap-2 shrink-0 pt-0.5 group"
              >
                <span className="text-xs font-medium text-slate-300 group-hover:text-white transition">
                  Autoplay
                </span>
                <span
                  className={`relative inline-flex h-5 w-9 items-center rounded-full transition-colors duration-200 ${
                    autoplay ? 'bg-teal-400' : 'bg-slate-600'
                  }`}
                >
                  <span
                    className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform duration-200 ${
                      autoplay ? 'translate-x-[18px]' : 'translate-x-[2px]'
                    }`}
                  />
                </span>
              </button>
            </div>

            {data.playlist?.hasMultipleChapters &&
              data.playlist.allLessons &&
              data.playlist.allLessons.length > (data.playlist.lessons?.length || 0) && (
                <div className="flex items-center gap-1.5 pt-0.5">
                  <button
                    type="button"
                    onClick={() => setShowAllCourse(false)}
                    className={`rounded-lg px-2.5 py-1 text-[11px] font-semibold transition ${
                      !showAllCourse
                        ? 'bg-teal-500/20 text-teal-300 border border-teal-400/40'
                        : 'text-slate-400 hover:text-white hover:bg-white/5 border border-transparent'
                    }`}
                  >
                    This Chapter ({data.playlist.lessons.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowAllCourse(true)}
                    className={`rounded-lg px-2.5 py-1 text-[11px] font-semibold transition ${
                      showAllCourse
                        ? 'bg-teal-500/20 text-teal-300 border border-teal-400/40'
                        : 'text-slate-400 hover:text-white hover:bg-white/5 border border-transparent'
                    }`}
                  >
                    All Lectures ({data.playlist.allLessons.length})
                  </button>
                </div>
              )}
          </div>

          {/* Scrollable Lecture List */}
          <div className="p-2.5 space-y-2 overflow-y-auto flex-1 max-h-[65vh] lg:max-h-[560px]">
            {displayedLessons.map((item, idx) => {
              const isActive = item.id === data.lesson.id;
              const thumbSrc = item.thumbnailUrl
                ? resolveApiUrl(item.thumbnailUrl)
                : data.playlist?.courseThumbnailUrl
                  ? resolveApiUrl(data.playlist.courseThumbnailUrl)
                  : null;

              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    if (isActive) return;
                    if (item.isLocked) {
                      navigate(`/courses/${data.lesson.courseSlug}`);
                      return;
                    }
                    navigate(`/watch/${item.id}`);
                  }}
                  className={`w-full text-left flex items-center gap-3 p-2 rounded-xl transition-all duration-150 ${
                    isActive
                      ? 'bg-[#124552] ring-1 ring-teal-400/50 shadow-lg'
                      : 'hover:bg-white/[0.06]'
                  }`}
                >
                  {/* 16:9 Thumbnail with duration badge & play/lock icon */}
                  <div className="relative w-[122px] sm:w-[132px] aspect-video rounded-lg overflow-hidden bg-slate-900 shrink-0 border border-white/10">
                    {thumbSrc ? (
                      <img
                        src={thumbSrc}
                        alt={item.title}
                        loading="lazy"
                        className={`h-full w-full object-cover ${
                          isActive ? 'brightness-90' : item.isLocked ? 'brightness-50' : ''
                        }`}
                      />
                    ) : (
                      <div className="h-full w-full bg-gradient-to-br from-indigo-950 via-slate-900 to-teal-950 flex items-center justify-center">
                        <Play className="h-5 w-5 text-white/40" />
                      </div>
                    )}

                    {/* Center Play icon on currently playing lecture */}
                    {isActive && (
                      <div className="absolute inset-0 flex items-center justify-center bg-black/25">
                        <span className="flex h-8 w-8 items-center justify-center rounded-full bg-black/55 backdrop-blur-sm">
                          <Play className="h-4 w-4 text-white fill-white ml-0.5" />
                        </span>
                      </div>
                    )}

                    {/* Lock overlay for locked premium lectures */}
                    {!isActive && item.isLocked && (
                      <div className="absolute inset-0 flex items-center justify-center bg-black/45">
                        <Lock className="h-4 w-4 text-amber-300" />
                      </div>
                    )}

                    {/* Bottom-right duration pill */}
                    <span className="absolute bottom-1 right-1 rounded bg-black/80 px-1.5 py-0.5 text-[10px] font-semibold tracking-tight text-white tabular-nums">
                      {formatDurationBadge(item.durationSec)}
                    </span>
                  </div>

                  {/* Lecture Title & Status */}
                  <div className="min-w-0 flex-1 py-0.5">
                    <p
                      className={`text-[13px] font-bold leading-snug line-clamp-2 ${
                        isActive ? 'text-white' : 'text-slate-100'
                      }`}
                    >
                      {item.title}
                    </p>
                    <p
                      className={`text-xs mt-1 font-medium truncate ${
                        isActive
                          ? 'text-teal-200'
                          : item.isLocked
                            ? 'text-amber-300/80'
                            : 'text-slate-400'
                      }`}
                    >
                      {isActive
                        ? 'Now playing'
                        : item.isLocked
                          ? `Lesson ${idx + 1} · Enroll to unlock`
                          : `Lesson ${idx + 1}`}
                    </p>
                  </div>
                </button>
              );
            })}
          </div>
        </aside>

        {/* Mobile Lesson Description (below playlist) */}
        <div className="lg:hidden rounded-2xl border border-white/10 bg-[#141519] p-4 space-y-1.5">
          <p className="text-xs font-semibold uppercase tracking-wider text-teal-400">
            {data.lesson.chapterTitle}
          </p>
          <h1 className="font-display text-lg font-bold text-white leading-snug">
            {data.lesson.title}
          </h1>
          {data.lesson.description && (
            <p className="text-sm text-slate-300 leading-relaxed pt-1">{data.lesson.description}</p>
          )}
        </div>
      </div>
    </div>
  );
};
