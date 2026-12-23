import React, { useEffect, useState, useCallback, useMemo } from 'react';
import { useParams, useNavigate, Link } from 'react-router-dom';
import {
  ThumbsUp,
  Download,
  CheckCircle2,
  Lock,
  Play,
  ChevronDown,
  ChevronUp,
  X,
  Send,
  Trash2,
  MessageSquare,
  ListVideo,
} from 'lucide-react';
import { apiFetch, getDeviceId, resolveApiUrl } from '../lib/api';
import { syncServerClock } from '../lib/deviceCrypto';
import { PremiumVideoPlayer, PlayerSubtitle } from '../components/PremiumVideoPlayer';
import { LearnixLogo } from '../components/LearnixLogo';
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

interface LessonCommentItem {
  id: string;
  content: string;
  createdAt: string;
  userId: string;
  authorName: string;
  authorAvatar?: string | null;
  authorRole?: string;
  canDelete?: boolean;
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
    createdAt?: string;
    viewCount?: number;
    likesCount?: number;
    likedByMe?: boolean;
    commentsCount?: number;
    latestComment?: LessonCommentItem | null;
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

function formatCompactCount(num: number): string {
  const n = Math.max(0, Math.floor(Number(num) || 0));
  if (n >= 1_000_000) {
    const v = (n / 1_000_000).toFixed(1).replace(/\.0$/, '');
    return `${v}M`;
  }
  if (n >= 1_000) {
    const v = (n / 1_000).toFixed(1).replace(/\.0$/, '');
    return `${v}K`;
  }
  return String(n);
}

function formatRelativeTime(isoDate?: string): string {
  if (!isoDate) return 'Recently';
  const ts = new Date(isoDate).getTime();
  if (!Number.isFinite(ts)) return 'Recently';
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 60) return 'Just now';
  const mins = Math.floor(diffSec / 60);
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  if (days < 7) return `${days}d ago`;
  if (days < 30) return `${Math.floor(days / 7)}w ago`;
  if (days < 365) return `${Math.floor(days / 30)}mo ago`;
  return `${Math.floor(days / 365)}y ago`;
}

function getInitial(name?: string | null): string {
  const trimmed = (name || '').trim();
  return trimmed ? trimmed.charAt(0).toUpperCase() : 'L';
}

export const WatchPage: React.FC = () => {
  const { lessonId } = useParams<{ lessonId: string }>();
  const navigate = useNavigate();
  const { user } = useAuth();

  const [data, setData] = useState<AuthPlaybackResponse | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [dlState, setDlState] = useState<DownloadProgressState | null>(null);

  // YouTube-style UI states
  const [descExpanded, setDescExpanded] = useState(false);
  const [liked, setLiked] = useState(false);
  const [likesCount, setLikesCount] = useState(0);
  const [likeBusy, setLikeBusy] = useState(false);
  const [viewCount, setViewCount] = useState(0);

  // Collapsible playlist state (YouTube-style minimize & full open)
  const [playlistExpanded, setPlaylistExpanded] = useState<boolean>(() => {
    if (typeof window !== 'undefined' && window.innerWidth >= 1024) {
      return true;
    }
    return false;
  });
  const [showAllCourse, setShowAllCourse] = useState(false);
  const [autoplay, setAutoplay] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem('learnix_autoplay');
      return saved === null ? true : saved === '1';
    } catch {
      return true;
    }
  });

  // Comments sheet state
  const [commentsOpen, setCommentsOpen] = useState(false);
  const [commentsCount, setCommentsCount] = useState(0);
  const [latestComment, setLatestComment] = useState<LessonCommentItem | null>(null);
  const [commentsList, setCommentsList] = useState<LessonCommentItem[]>([]);
  const [commentsLoading, setCommentsLoading] = useState(false);
  const [commentInput, setCommentInput] = useState('');
  const [commentSubmitting, setCommentSubmitting] = useState(false);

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
    setDescExpanded(false);
    setCommentsOpen(false);
    setCommentsList([]);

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
        setViewCount(res.lesson.viewCount ?? 1);
        setLikesCount(res.lesson.likesCount ?? 0);
        setLiked(Boolean(res.lesson.likedByMe));
        setCommentsCount(res.lesson.commentsCount ?? 0);
        setLatestComment(res.lesson.latestComment ?? null);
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

  const handleToggleLike = async () => {
    if (!lessonId) return;
    if (!user) {
      navigate('/auth');
      return;
    }
    if (likeBusy) return;

    const prevLiked = liked;
    const prevCount = likesCount;
    const optimisticLiked = !prevLiked;
    setLiked(optimisticLiked);
    setLikesCount(Math.max(0, prevCount + (optimisticLiked ? 1 : -1)));
    setLikeBusy(true);

    try {
      const res = await apiFetch<{ liked: boolean; likesCount: number }>(
        `/video/lessons/${lessonId}/like`,
        { method: 'POST', body: JSON.stringify({}) }
      );
      setLiked(res.liked);
      setLikesCount(res.likesCount);
    } catch {
      setLiked(prevLiked);
      setLikesCount(prevCount);
    } finally {
      setLikeBusy(false);
    }
  };

  const loadComments = useCallback(async () => {
    if (!lessonId) return;
    setCommentsLoading(true);
    try {
      const res = await apiFetch<{ comments: LessonCommentItem[]; totalCount: number }>(
        `/video/lessons/${lessonId}/comments`
      );
      setCommentsList(res.comments || []);
      setCommentsCount(res.totalCount ?? (res.comments?.length || 0));
      setLatestComment(res.comments && res.comments.length > 0 ? res.comments[0] : null);
    } catch {
      // keep existing state
    } finally {
      setCommentsLoading(false);
    }
  }, [lessonId]);

  const handleOpenComments = () => {
    setCommentsOpen(true);
    void loadComments();
  };

  const handleSubmitComment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!lessonId) return;
    if (!user) {
      navigate('/auth');
      return;
    }
    const text = commentInput.trim();
    if (!text || commentSubmitting) return;

    setCommentSubmitting(true);
    try {
      const res = await apiFetch<{ comment: LessonCommentItem; commentsCount: number }>(
        `/video/lessons/${lessonId}/comments`,
        {
          method: 'POST',
          body: JSON.stringify({ content: text }),
        }
      );
      setCommentInput('');
      setCommentsList((prev) => [res.comment, ...prev]);
      setCommentsCount(res.commentsCount);
      setLatestComment(res.comment);
    } catch {
      // ignore
    } finally {
      setCommentSubmitting(false);
    }
  };

  const handleDeleteComment = async (commentId: string) => {
    if (!lessonId) return;
    try {
      const res = await apiFetch<{ deleted: boolean; commentsCount: number }>(
        `/video/lessons/${lessonId}/comments/${commentId}`,
        { method: 'DELETE' }
      );
      if (res.deleted) {
        setCommentsList((prev) => {
          const next = prev.filter((c) => c.id !== commentId);
          setLatestComment(next.length > 0 ? next[0] : null);
          return next;
        });
        setCommentsCount(res.commentsCount);
      }
    } catch {
      // ignore
    }
  };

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

  const nextPlaylistItem = useMemo(() => {
    if (displayedLessons.length === 0) return null;
    if (activePlaylistIdx + 1 < displayedLessons.length) {
      return displayedLessons[activePlaylistIdx + 1];
    }
    return null;
  }, [displayedLessons, activePlaylistIdx]);

  if (loading) {
    return (
      <div className="mx-auto max-w-[1440px] px-0 sm:px-6 lg:px-8 py-0 sm:py-5">
        <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_370px] xl:grid-cols-[minmax(0,1fr)_400px] gap-4">
          <div className="space-y-3">
            <div className="aspect-video w-full sm:rounded-2xl skeleton-shimmer" />
            <div className="px-3.5 sm:px-0 space-y-2.5">
              <div className="h-6 w-3/4 rounded-lg skeleton-shimmer" />
              <div className="h-4 w-48 rounded-lg skeleton-shimmer" />
              <div className="h-10 w-full rounded-xl skeleton-shimmer" />
            </div>
          </div>
          <div className="hidden lg:block h-[420px] w-full rounded-2xl skeleton-shimmer" />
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

  const cleanDescription = (data.lesson.description || '').trim();
  const hasDescription = cleanDescription.length > 0;

  const renderCollapsiblePlaylist = () => {
    if (displayedLessons.length === 0) return null;

    // Minimized YouTube-style compact playlist bar
    if (!playlistExpanded) {
      return (
        <button
          type="button"
          onClick={() => setPlaylistExpanded(true)}
          className="w-full text-left rounded-2xl border border-white/10 bg-[#141519] px-3.5 py-3 transition hover:bg-white/[0.06] flex items-center justify-between gap-3"
        >
          <div className="flex items-center gap-3 min-w-0">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-indigo-500/15 text-indigo-300">
              <ListVideo className="h-4 w-4" />
            </span>
            <div className="min-w-0">
              <p className="text-[13.5px] font-bold text-white truncate">
                {nextPlaylistItem ? `Next: ${nextPlaylistItem.title}` : playlistTitle}
              </p>
              <p className="text-xs text-slate-400 truncate mt-0.5">
                {playlistTitle} · {activePlaylistIdx + 1}/{displayedLessons.length}
              </p>
            </div>
          </div>
          <ChevronDown className="h-5 w-5 shrink-0 text-slate-400" />
        </button>
      );
    }

    // Full Open YouTube-style playlist panel
    return (
      <div className="rounded-2xl border border-white/10 bg-[#141519] overflow-hidden shadow-lg flex flex-col lg:max-h-[calc(100vh-110px)]">
        {/* Playlist Header */}
        <div className="px-3.5 pt-3.5 pb-3 border-b border-white/10 space-y-2.5">
          <div className="flex items-start justify-between gap-2.5">
            <button
              type="button"
              onClick={() => setPlaylistExpanded(false)}
              className="min-w-0 flex-1 text-left group"
            >
              <h2 className="text-[14.5px] font-bold text-white leading-snug line-clamp-1 group-hover:opacity-85">
                {playlistTitle}
              </h2>
              <p className="text-xs text-slate-400 mt-0.5">
                Lesson {activePlaylistIdx + 1} of {Math.max(1, displayedLessons.length)}
              </p>
            </button>

            <div className="flex items-center gap-2.5 shrink-0">
              {/* Autoplay Toggle */}
              <button
                type="button"
                role="switch"
                aria-checked={autoplay}
                onClick={toggleAutoplay}
                className="flex items-center gap-1.5 group"
              >
                <span className="text-[11.5px] font-medium text-slate-300">Autoplay</span>
                <span
                  className={`relative inline-flex h-5 w-9 items-center rounded-full transition-colors duration-200 ${
                    autoplay ? 'bg-indigo-600' : 'bg-slate-500/60'
                  }`}
                >
                  <span
                    className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow transition-transform duration-200 ${
                      autoplay ? 'translate-x-[19px]' : 'translate-x-[3px]'
                    }`}
                  />
                </span>
              </button>

              {/* Minimize Playlist Button */}
              <button
                type="button"
                onClick={() => setPlaylistExpanded(false)}
                aria-label="Minimize playlist"
                className="flex h-8 w-8 items-center justify-center rounded-full hover:bg-white/10 text-slate-300 transition"
              >
                <ChevronUp className="h-5 w-5" />
              </button>
            </div>
          </div>

          {data.playlist?.hasMultipleChapters &&
            data.playlist.allLessons &&
            data.playlist.allLessons.length > (data.playlist.lessons?.length || 0) && (
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setShowAllCourse(false)}
                  className={`rounded-lg px-2.5 py-1 text-[11px] font-semibold transition ${
                    !showAllCourse
                      ? 'bg-indigo-600 text-white'
                      : 'text-slate-400 hover:text-white hover:bg-white/5'
                  }`}
                >
                  This Chapter ({data.playlist.lessons.length})
                </button>
                <button
                  type="button"
                  onClick={() => setShowAllCourse(true)}
                  className={`rounded-lg px-2.5 py-1 text-[11px] font-semibold transition ${
                    showAllCourse
                      ? 'bg-indigo-600 text-white'
                      : 'text-slate-400 hover:text-white hover:bg-white/5'
                  }`}
                >
                  All Lectures ({data.playlist.allLessons.length})
                </button>
              </div>
            )}
        </div>

        {/* Scrollable Lecture List */}
        <div className="p-2 space-y-1.5 overflow-y-auto flex-1 max-h-[54vh] lg:max-h-[540px]">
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
                    ? 'dark-hero bg-[#124552] ring-1 ring-teal-400/50 shadow-md'
                    : 'hover:bg-white/[0.06]'
                }`}
              >
                <div className="dark-hero relative w-[116px] sm:w-[126px] aspect-video rounded-lg overflow-hidden bg-slate-900 shrink-0 border border-white/10">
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
                      <Play className="h-5 w-5 text-white/50" />
                    </div>
                  )}

                  {isActive && (
                    <div className="absolute inset-0 flex items-center justify-center bg-black/25">
                      <span className="flex h-7 w-7 items-center justify-center rounded-full bg-black/60 backdrop-blur-sm">
                        <Play className="h-3.5 w-3.5 text-white fill-white ml-0.5" />
                      </span>
                    </div>
                  )}

                  {!isActive && item.isLocked && (
                    <div className="absolute inset-0 flex items-center justify-center bg-black/45">
                      <Lock className="h-4 w-4 text-amber-300" />
                    </div>
                  )}

                  <span className="absolute bottom-1 right-1 rounded bg-black/80 px-1.5 py-0.5 text-[10px] font-semibold tracking-tight text-white tabular-nums">
                    {formatDurationBadge(item.durationSec)}
                  </span>
                </div>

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
                          ? 'text-amber-400'
                          : 'text-slate-400'
                    }`}
                  >
                    {isActive
                      ? 'Now playing'
                      : item.isLocked
                        ? `Lesson ${idx + 1} · Locked`
                        : `Lesson ${idx + 1}`}
                  </p>
                </div>
              </button>
            );
          })}
        </div>
      </div>
    );
  };

  return (
    <div className="mx-auto max-w-[1440px] px-0 sm:px-6 lg:px-8 pt-0 sm:pt-4 pb-16">
      <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_370px] xl:grid-cols-[minmax(0,1fr)_400px] gap-3.5 lg:gap-5 items-start">
        {/* Main Column: Player + YouTube-style Title, Stats, Brand/Like Row, Mobile Collapsible Playlist, Comments Button */}
        <div className="min-w-0">
          <div className="sm:rounded-2xl overflow-hidden">
            <PremiumVideoPlayer
              bsaHash={data.playback.bsaHash}
              proofSeed={data.playback.proofSeed}
              serverTimeMs={data.playback.serverTimeMs}
              streamType={data.playback.streamType}
              title={data.lesson.title}
              subtitleTrack={data.playback.subtitles}
              resumePositionSec={data.resumePositionSec}
              initialPlaybackRate={data.savedPlaybackRate}
              watermarkText={data.playback.protectionPolicy.watermarkText}
              hasPrev={Boolean(data.navigation.prevLesson)}
              hasNext={Boolean(data.navigation.nextLesson)}
              autoPlayNext={autoplay}
              onPrev={() =>
                data.navigation.prevLesson && navigate(`/watch/${data.navigation.prevLesson.id}`)
              }
              onNext={() =>
                data.navigation.nextLesson && navigate(`/watch/${data.navigation.nextLesson.id}`)
              }
              onProgressSync={handleProgressSync}
            />
          </div>

          {/* YouTube-Style Info Stack directly under player */}
          <div className="px-3.5 sm:px-1 pt-3 space-y-3">
            {/* 1. Video Title */}
            <h1 className="font-display text-[18px] sm:text-[20px] font-bold text-white leading-snug">
              {data.lesson.title}
            </h1>

            {/* 2. Views · Likes · Relative Post Time · ...more */}
            <div className="text-[12.5px] text-slate-400 flex flex-wrap items-center gap-x-2.5 gap-y-1">
              <span>{formatCompactCount(viewCount)} views</span>
              <span>{formatCompactCount(likesCount)} likes</span>
              <span>{formatRelativeTime(data.lesson.createdAt)}</span>
              {hasDescription && !descExpanded && (
                <button
                  type="button"
                  onClick={() => setDescExpanded(true)}
                  className="font-semibold text-white hover:underline"
                >
                  ...more
                </button>
              )}
            </div>

            {/* Expandable Description Box (only rendered when description exists and user taps ...more) */}
            {hasDescription && descExpanded && (
              <div className="rounded-2xl border border-white/10 bg-[#141519] p-3.5 text-[13.5px] text-slate-200 space-y-2 animate-learnix-pop">
                <p className="whitespace-pre-line leading-relaxed">{cleanDescription}</p>
                <button
                  type="button"
                  onClick={() => setDescExpanded(false)}
                  className="text-xs font-bold text-white hover:underline pt-0.5"
                >
                  Show less
                </button>
              </div>
            )}

            {/* 3. App Logo & Name on left + Like Button (& Download Icon only on Native App) on the exact same line */}
            <div className="flex items-center justify-between gap-3 py-1">
              <Link
                to={`/courses/${data.lesson.courseSlug}`}
                className="inline-flex items-center gap-2.5 min-w-0 group"
              >
                <LearnixLogo size={36} />
                <span className="font-display text-[15.5px] font-bold text-white truncate group-hover:opacity-85 transition">
                  Learnix
                </span>
              </Link>

              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={handleToggleLike}
                  disabled={likeBusy}
                  aria-label="Like lesson"
                  className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-2 text-xs font-semibold transition ${
                    liked
                      ? 'bg-indigo-600 text-white shadow-sm'
                      : 'border border-white/10 bg-white/5 text-slate-200 hover:bg-white/10'
                  }`}
                >
                  <ThumbsUp className={`h-4 w-4 ${liked ? 'fill-current' : ''}`} />
                  <span>{likesCount > 0 ? formatCompactCount(likesCount) : 'Like'}</span>
                </button>

                {/* Website never exposes video downloads; only Capacitor/Android native container shows the icon */}
                {nativeApp && user && data.lesson.allowDownload && (
                  <button
                    type="button"
                    onClick={() =>
                      downloadEncryptedLesson(
                        data.lesson.id,
                        data.lesson.courseSlug,
                        setDlState
                      ).catch(() => {})
                    }
                    aria-label="Download lesson"
                    className="inline-flex h-9 w-9 items-center justify-center rounded-full border border-white/10 bg-white/5 text-slate-200 hover:bg-white/10 transition"
                  >
                    {dlState?.status === 'completed' ? (
                      <CheckCircle2 className="h-4 w-4 text-emerald-500" />
                    ) : (
                      <Download className="h-4 w-4" />
                    )}
                  </button>
                )}
              </div>
            </div>

            {dlState?.status === 'error' && dlState.error && (
              <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-3.5 py-2 text-xs text-rose-400">
                {dlState.error}
              </div>
            )}

            {/* 4. Mobile/Tablet Collapsible YouTube-Style Lesson Playlist */}
            <div className="lg:hidden">{renderCollapsiblePlaylist()}</div>

            {/* 5. YouTube-Style Comments Card Button (nothing else below this) */}
            <button
              type="button"
              onClick={handleOpenComments}
              className="w-full text-left rounded-2xl border border-white/10 bg-[#141519] px-3.5 py-3 transition hover:bg-white/[0.06] space-y-2"
            >
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <span className="text-[14px] font-bold text-white">Comments</span>
                  <span className="text-xs font-medium text-slate-400">
                    {formatCompactCount(commentsCount)}
                  </span>
                </div>
                <MessageSquare className="h-4 w-4 text-slate-400" />
              </div>

              {latestComment ? (
                <div className="flex items-center gap-2.5">
                  <span className="dark-hero flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-indigo-600 text-[11px] font-bold text-white">
                    {getInitial(latestComment.authorName)}
                  </span>
                  <p className="text-xs text-slate-300 line-clamp-2 leading-snug">
                    {latestComment.content}
                  </p>
                </div>
              ) : (
                <div className="flex items-center gap-2.5">
                  <span className="dark-hero flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-indigo-600/85 text-[11px] font-bold text-white">
                    {getInitial(user?.fullName)}
                  </span>
                  <span className="text-xs text-slate-400">Add a comment...</span>
                </div>
              )}
            </button>
          </div>
        </div>

        {/* Desktop Right Sidebar: Collapsible YouTube-Style Lesson Playlist */}
        <aside className="hidden lg:block lg:sticky lg:top-20">
          {renderCollapsiblePlaylist()}
        </aside>
      </div>

      {/* YouTube-Style Comments Bottom Sheet / Drawer */}
      {commentsOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-[2px]"
          onClick={() => setCommentsOpen(false)}
        >
          <div
            className="w-full sm:max-w-lg max-h-[80vh] rounded-t-3xl sm:rounded-2xl border border-white/10 bg-[#0f1734] flex flex-col overflow-hidden shadow-2xl animate-learnix-pop"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header */}
            <div className="flex items-center justify-between px-4 py-3.5 border-b border-white/10">
              <div className="flex items-center gap-2">
                <h3 className="font-display text-base font-bold text-white">Comments</h3>
                <span className="text-xs font-semibold text-slate-400">
                  {formatCompactCount(commentsCount)}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setCommentsOpen(false)}
                aria-label="Close comments"
                className="flex h-8 w-8 items-center justify-center rounded-full hover:bg-white/10 text-slate-300"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {/* Comments List */}
            <div className="flex-1 overflow-y-auto px-4 py-3 space-y-3.5 min-h-[220px]">
              {commentsLoading ? (
                <div className="space-y-3 py-2">
                  <div className="h-12 w-full rounded-xl skeleton-shimmer" />
                  <div className="h-12 w-5/6 rounded-xl skeleton-shimmer" />
                </div>
              ) : commentsList.length === 0 ? (
                <div className="py-12 text-center space-y-1.5">
                  <p className="text-sm font-semibold text-white">No comments yet</p>
                  <p className="text-xs text-slate-400">Start the conversation on this lesson.</p>
                </div>
              ) : (
                commentsList.map((c) => (
                  <div key={c.id} className="flex items-start gap-3">
                    <span className="dark-hero flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-indigo-600 text-xs font-bold text-white mt-0.5">
                      {getInitial(c.authorName)}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-semibold text-slate-200 truncate">
                          {c.authorName}
                        </span>
                        <span className="text-[11px] text-slate-400">
                          {formatRelativeTime(c.createdAt)}
                        </span>
                      </div>
                      <p className="text-[13px] text-white leading-relaxed mt-0.5 whitespace-pre-line break-words">
                        {c.content}
                      </p>
                    </div>
                    {c.canDelete && (
                      <button
                        type="button"
                        onClick={() => handleDeleteComment(c.id)}
                        aria-label="Delete comment"
                        className="p-1.5 rounded-lg text-slate-400 hover:text-rose-400 hover:bg-white/5 transition"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                ))
              )}
            </div>

            {/* Add Comment Composer */}
            <form
              onSubmit={handleSubmitComment}
              className="px-4 py-3 border-t border-white/10 flex items-center gap-2.5"
            >
              <span className="dark-hero flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-indigo-600 text-xs font-bold text-white">
                {getInitial(user?.fullName)}
              </span>
              <input
                type="text"
                value={commentInput}
                onChange={(e) => setCommentInput(e.target.value)}
                placeholder={user ? 'Add a comment...' : 'Sign in to add a comment...'}
                maxLength={1000}
                className="flex-1 rounded-full border border-white/15 bg-white/5 px-3.5 py-2 text-xs text-white placeholder:text-slate-400 focus:outline-none focus:border-indigo-500"
              />
              <button
                type="submit"
                disabled={commentSubmitting || (!commentInput.trim() && Boolean(user))}
                aria-label="Send comment"
                className="dark-hero flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-indigo-600 text-white disabled:opacity-45 transition hover:bg-indigo-500"
              >
                <Send className="h-4 w-4" />
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
