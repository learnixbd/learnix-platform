import React, { useEffect, useState, useCallback, useMemo } from 'react';
import { useParams, useNavigate, Link } from 'react-router-dom';
import {
  ThumbsUp,
  Download,
  CheckCircle2,
  Lock,
  Play,
  X,
  Send,
  Trash2,
  MessageSquare,
  FileText,
  BookOpen,
  ClipboardEdit,
  CheckCheck,
  ExternalLink,
  Sparkles,
} from 'lucide-react';
import { apiFetch, formatPrice, getDeviceId, resolveApiUrl } from '../lib/api';
import { syncServerClock } from '../lib/deviceCrypto';
import { PremiumVideoPlayer, PlayerSubtitle } from '../components/PremiumVideoPlayer';
import { SponsoredAdOverlay, AdCampaignData } from '../components/SponsoredAdOverlay';
import { LearnixLogo, LearnixWordmark } from '../components/LearnixLogo';
import { downloadEncryptedLesson, DownloadProgressState } from '../lib/offlineVault';
import { isNativeMobile } from '../lib/nativeSecurity';
import { useAuth } from '../context/AuthContext';
import { useLearnixTheme } from '../lib/theme';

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

interface LessonMaterialItem {
  id: string;
  title: string;
  subtitle: string;
  kind: 'lecture_sheet' | 'session_note' | 'practice_set' | 'solution' | 'note' | string;
  fileUrl: string | null;
  content: string | null;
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
  enrollmentTier?: 'FREE_ADS' | 'FREE_TRIAL_7D' | 'PAID_AD_FREE' | null;
  adsEnabled?: boolean;
  adRequired?: boolean;
  adGateToken?: string | null;
  canUpgradeAdFree?: boolean;
  trialActive?: boolean;
  trialExpired?: boolean;
  trialExpiresAt?: string | null;
  trialRemainingSec?: number;
  paidPriceCents?: number;
  adConfig?: AdCampaignData | null;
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
  materials?: LessonMaterialItem[];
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
  const [theme] = useLearnixTheme();
  const isDark = theme === 'dark';

  const [data, setData] = useState<AuthPlaybackResponse | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [dlState, setDlState] = useState<DownloadProgressState | null>(null);
  const [prerollAdActive, setPrerollAdActive] = useState(false);
  const [adVerifying, setAdVerifying] = useState(false);

  // YouTube-style UI states
  const [descExpanded, setDescExpanded] = useState(false);
  const [liked, setLiked] = useState(false);
  const [likesCount, setLikesCount] = useState(0);
  const [likeBusy, setLikeBusy] = useState(false);
  const [viewCount, setViewCount] = useState(0);
  const [autoplay, setAutoplay] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem('learnix_autoplay');
      return saved === null ? true : saved === '1';
    } catch {
      return true;
    }
  });

  // Materials notice / text modal
  const [materialNotice, setMaterialNotice] = useState('');
  const [activeMaterialModal, setActiveMaterialModal] = useState<LessonMaterialItem | null>(null);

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
    setMaterialNotice('');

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
        setAdVerifying(false);
        setPrerollAdActive(Boolean(res.adRequired ?? res.adsEnabled));
        setViewCount(res.lesson.viewCount ?? 1);
        setLikesCount(res.lesson.likesCount ?? 0);
        setLiked(Boolean(res.lesson.likedByMe));
        setCommentsCount(res.lesson.commentsCount ?? 0);
        setLatestComment(res.lesson.latestComment ?? null);
      })
      .catch((err) => setError(err instanceof Error ? err.message : 'Unable to authorize video'))
      .finally(() => setLoading(false));
  }, [lessonId]);

  useEffect(() => {
    if (!prerollAdActive || !data?.adGateToken || !data?.playback?.bsaHash) return;
    let active = true;
    const sendHeartbeat = () => {
      if (!active) return;
      const adEl = document.querySelector('[data-lx-ad-overlay="1"]') as HTMLElement | null;
      const rect = adEl ? adEl.getBoundingClientRect() : null;
      const style = adEl ? window.getComputedStyle(adEl) : null;
      const adVisible = Boolean(
        adEl &&
          rect &&
          rect.width > 120 &&
          rect.height > 80 &&
          style &&
          style.display !== 'none' &&
          style.visibility !== 'hidden' &&
          parseFloat(style.opacity || '1') > 0.1
      );
      apiFetch('/video/ads/heartbeat', {
        method: 'POST',
        body: JSON.stringify({
          bsaHash: data.playback.bsaHash,
          adGateToken: data.adGateToken,
          adVisible,
        }),
      }).catch(() => {});
    };
    const t1 = window.setTimeout(sendHeartbeat, 1500);
    const t2 = window.setTimeout(sendHeartbeat, 3800);
    return () => {
      active = false;
      window.clearTimeout(t1);
      window.clearTimeout(t2);
    };
  }, [prerollAdActive, data?.adGateToken, data?.playback?.bsaHash]);

  const handleCompleteServerAdGate = useCallback(async () => {
    if (!data) {
      setPrerollAdActive(false);
      return;
    }
    if (!data.adGateToken || !data.playback?.bsaHash) {
      setPrerollAdActive(false);
      return;
    }
    if (adVerifying) return;
    setAdVerifying(true);

    const adEl = document.querySelector('[data-lx-ad-overlay="1"]') as HTMLElement | null;
    const rect = adEl ? adEl.getBoundingClientRect() : null;
    const style = adEl ? window.getComputedStyle(adEl) : null;
    const adVisible = Boolean(
      adEl &&
        rect &&
        rect.width > 120 &&
        rect.height > 80 &&
        style &&
        style.display !== 'none' &&
        style.visibility !== 'hidden' &&
        parseFloat(style.opacity || '1') > 0.1
    );

    const attemptVerify = async (retry = 0): Promise<void> => {
      try {
        const res = await apiFetch<{ ok: boolean; adCleared: boolean; serverTimeMs?: number }>(
          '/video/ads/complete',
          {
            method: 'POST',
            body: JSON.stringify({
              bsaHash: data.playback.bsaHash,
              adGateToken: data.adGateToken,
              adVisible,
            }),
          }
        );
        if (res.serverTimeMs) {
          syncServerClock(res.serverTimeMs);
        }
        setAdVerifying(false);
        setPrerollAdActive(false);
      } catch (err) {
        if (retry < 3) {
          await new Promise((r) => window.setTimeout(r, 650));
          return attemptVerify(retry + 1);
        }
        setAdVerifying(false);
        setError(err instanceof Error ? err.message : 'Sponsored ad verification incomplete. Please reload.');
      }
    };

    await attemptVerify(0);
  }, [data, adVerifying]);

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
    return data.playlist.lessons || [];
  }, [data]);

  const materialCards = useMemo(() => {
    const uploaded = data?.materials || [];
    const byKind = (k: string) => uploaded.find((m) => m.kind === k) || null;

    const standardSlots = [
      {
        key: 'lecture_sheet',
        title: 'Lecture sheet',
        subtitle: 'Download class handout',
        icon: FileText,
        matched: byKind('lecture_sheet'),
      },
      {
        key: 'session_note',
        title: 'Session note',
        subtitle: 'Summary & key points',
        icon: BookOpen,
        matched: byKind('session_note'),
      },
      {
        key: 'practice_set',
        title: 'Practice set',
        subtitle: 'Try these problems',
        icon: ClipboardEdit,
        matched: byKind('practice_set'),
      },
      {
        key: 'solution',
        title: 'Solution',
        subtitle: 'Worked answers',
        icon: CheckCheck,
        matched: byKind('solution'),
      },
    ];

    const usedIds = new Set(
      standardSlots.map((s) => s.matched?.id).filter((v): v is string => Boolean(v))
    );
    const extraNotes = uploaded
      .filter((m) => !usedIds.has(m.id))
      .map((m) => ({
        key: m.id,
        title: m.title,
        subtitle: m.subtitle || 'Course handout',
        icon: FileText,
        matched: m,
      }));

    return [...standardSlots, ...extraNotes];
  }, [data?.materials]);

  if (loading) {
    return (
      <div className="mx-auto max-w-5xl px-0 sm:px-6 py-0 sm:py-5 space-y-4">
        <div className="aspect-video w-full sm:rounded-2xl skeleton-shimmer" />
        <div className="px-4 sm:px-0 space-y-3">
          <div className="h-6 w-3/4 rounded-lg skeleton-shimmer" />
          <div className="h-4 w-48 rounded-lg skeleton-shimmer" />
          <div className="flex gap-3.5 overflow-hidden pt-2">
            <div className="h-36 w-48 rounded-2xl skeleton-shimmer shrink-0" />
            <div className="h-36 w-48 rounded-2xl skeleton-shimmer shrink-0" />
            <div className="h-36 w-48 rounded-2xl skeleton-shimmer shrink-0" />
          </div>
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
            className="rounded-xl border border-slate-300/30 px-5 py-2.5 text-sm text-slate-300 hover:bg-white/5"
          >
            Go Back
          </button>
          <Link
            to={user ? '/courses' : '/auth'}
            className="rounded-xl bg-[#1570EF] px-5 py-2.5 text-sm font-semibold text-white"
          >
            {user ? 'Browse & Enroll' : 'Sign In / Enroll'}
          </Link>
        </div>
      </div>
    );
  }

  const cleanDescription = (data.lesson.description || '').trim();
  const hasDescription = cleanDescription.length > 0;
  const surfaceCard = isDark
    ? 'bg-[#0d1430] border-sky-500/20'
    : 'bg-white border-slate-200/85 shadow-[0_4px_18px_rgba(15,23,42,0.04)]';

  return (
    <div className="mx-auto max-w-5xl px-0 sm:px-6 pt-0 sm:pt-4 pb-24">
      {/* 1. Video Player (with skippable Pre-Roll Ad when on Free Ad-Supported Enrollment) */}
      <div className="sm:rounded-2xl overflow-hidden shadow-lg">
        {prerollAdActive && (data.adRequired || data.adsEnabled) ? (
          <SponsoredAdOverlay
            mode="preroll"
            courseTitle={data.lesson.courseTitle}
            courseSlug={data.lesson.courseSlug}
            paidPriceCents={data.paidPriceCents || 49900}
            ad={data.adConfig}
            verifying={adVerifying}
            onCompleteOrSkip={() => {
              void handleCompleteServerAdGate();
            }}
            onUpgradeClick={() => navigate(`/enroll/${data.lesson.courseSlug}?mode=upgrade`)}
          />
        ) : (
          <PremiumVideoPlayer
            bsaHash={data.playback.bsaHash}
            proofSeed={data.playback.proofSeed}
            serverTimeMs={data.playback.serverTimeMs}
            streamType={data.playback.streamType}
            title={data.lesson.title}
            courseTitle={data.lesson.courseTitle}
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
        )}
      </div>

      {/* Info, Brand Row, Horizontal Side-by-Side CLASS PLAYLIST, NOTES & MATERIALS, Comments */}
      <div className="px-4 sm:px-1 pt-3.5 space-y-6">
        {/* YouTube-Style Title, Views/Likes/Time & Rounded Learnix Brand Row */}
        <div className="space-y-3">
          <h1
            className={`font-display text-[18px] sm:text-[21px] font-bold leading-snug ${
              isDark ? 'text-white' : 'text-slate-900'
            }`}
          >
            {data.lesson.title}
          </h1>

          <div className="text-[12.5px] text-slate-400 flex flex-wrap items-center gap-x-2.5 gap-y-1">
            <span>{formatCompactCount(viewCount)} views</span>
            <span>{formatCompactCount(likesCount)} likes</span>
            <span>{formatRelativeTime(data.lesson.createdAt)}</span>
            {hasDescription && !descExpanded && (
              <button
                type="button"
                onClick={() => setDescExpanded(true)}
                className={`font-semibold hover:underline ${
                  isDark ? 'text-white' : 'text-slate-800'
                }`}
              >
                ...more
              </button>
            )}
          </div>

          {hasDescription && descExpanded && (
            <div className={`rounded-2xl border p-3.5 text-[13.5px] space-y-2 ${surfaceCard}`}>
              <p
                className={`whitespace-pre-line leading-relaxed ${
                  isDark ? 'text-slate-200' : 'text-slate-700'
                }`}
              >
                {cleanDescription}
              </p>
              <button
                type="button"
                onClick={() => setDescExpanded(false)}
                className="text-xs font-bold text-[#1570EF] hover:underline pt-0.5"
              >
                Show less
              </button>
            </div>
          )}

          {/* Brand Row: Rounded Learnix Logo + Official Wordmark + Like (+ Native Download) */}
          <div className="flex items-center justify-between gap-3 pt-0.5">
            <Link
              to={`/courses/${data.lesson.courseSlug}`}
              className="inline-flex items-center gap-2.5 min-w-0 group"
            >
              <LearnixLogo size={36} />
              <LearnixWordmark height={18} isDark={isDark} />
            </Link>

            <div className="flex items-center gap-2 shrink-0">
              {data.trialActive && (
                <span className="hidden sm:inline-flex items-center gap-1 rounded-full bg-emerald-500/15 border border-emerald-500/30 px-2.5 py-1.5 text-[11px] font-extrabold text-emerald-500">
                  7-Day Trial · {Math.max(1, Math.ceil((data.trialRemainingSec || 86400) / 86400))}d left
                </span>
              )}

              {data.adsEnabled && (
                <button
                  type="button"
                  onClick={() => navigate(`/enroll/${data.lesson.courseSlug}?mode=upgrade`)}
                  className="inline-flex items-center gap-1 rounded-full bg-gradient-to-r from-[#1570EF] to-violet-600 px-3 py-2 text-xs font-extrabold text-white shadow-sm hover:brightness-110 transition"
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  <span>Ad-Free · {formatPrice(data.paidPriceCents || 49900)}</span>
                </button>
              )}

              <button
                type="button"
                onClick={handleToggleLike}
                disabled={likeBusy}
                aria-label="Like lesson"
                className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-2 text-xs font-bold transition ${
                  liked
                    ? 'bg-[#1570EF] text-white shadow-sm'
                    : isDark
                      ? 'border border-white/10 bg-white/5 text-slate-200 hover:bg-white/10'
                      : 'border border-slate-200 bg-slate-100 text-slate-700 hover:bg-slate-200/70'
                }`}
              >
                <ThumbsUp className={`h-4 w-4 ${liked ? 'fill-current' : ''}`} />
                <span>{likesCount > 0 ? formatCompactCount(likesCount) : 'Like'}</span>
              </button>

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
                  className={`inline-flex h-9 w-9 items-center justify-center rounded-full border transition ${
                    isDark
                      ? 'border-white/10 bg-white/5 text-slate-200 hover:bg-white/10'
                      : 'border-slate-200 bg-slate-100 text-slate-700 hover:bg-slate-200/70'
                  }`}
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
        </div>

        {/* 2. HORIZONTAL SIDE-BY-SIDE ("PATAILA") CLASS PLAYLIST (Screenshot 4) */}
        {displayedLessons.length > 0 && (
          <section className="space-y-3 pt-1">
            <div className="space-y-1">
              <div className="flex items-center justify-between gap-3">
                <h2
                  className={`font-display text-[13px] font-extrabold uppercase tracking-[0.08em] ${
                    isDark ? 'text-white' : 'text-slate-900'
                  }`}
                >
                  CLASS PLAYLIST
                </h2>

                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    role="switch"
                    aria-checked={autoplay}
                    onClick={toggleAutoplay}
                    className="inline-flex items-center gap-1.5"
                  >
                    <span className="text-[11.5px] font-semibold text-slate-400">Autoplay</span>
                    <span
                      className={`relative inline-flex h-4.5 w-8 items-center rounded-full transition-colors ${
                        autoplay ? 'bg-[#1570EF]' : 'bg-slate-400/50'
                      }`}
                    >
                      <span
                        className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow transition-transform ${
                          autoplay ? 'translate-x-[15px]' : 'translate-x-[2px]'
                        }`}
                      />
                    </span>
                  </button>

                  <span className="text-xs font-semibold text-slate-400">
                    {displayedLessons.length}{' '}
                    {displayedLessons.length === 1 ? 'Module' : 'Modules'}
                  </span>
                </div>
              </div>

              <p
                className={`text-[15px] font-semibold ${
                  isDark ? 'text-slate-300' : 'text-slate-600'
                }`}
              >
                {data.playlist?.chapterTitle || data.lesson.chapterTitle}
              </p>
            </div>

            {/* Horizontal Side-by-Side Cards */}
            <div className="no-scrollbar flex items-start gap-3.5 overflow-x-auto pb-2 pt-0.5">
              {displayedLessons.map((item, idx) => {
                const isActive = item.id === data.lesson.id;
                const indexLabel = String(idx + 1).padStart(2, '0');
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
                    className="w-[178px] sm:w-[214px] shrink-0 text-left group space-y-2"
                  >
                    <div
                      className={`dark-hero relative aspect-video w-full rounded-2xl overflow-hidden bg-[#07152e] transition-all ${
                        isActive
                          ? 'ring-[2.5px] ring-[#1570EF] shadow-[0_6px_18px_rgba(21,112,239,0.25)]'
                          : 'border border-slate-900/10 group-hover:opacity-95'
                      }`}
                    >
                      {thumbSrc ? (
                        <img
                          src={thumbSrc}
                          alt={item.title}
                          loading="lazy"
                          className={`h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.03] ${
                            item.isLocked ? 'brightness-50' : ''
                          }`}
                        />
                      ) : (
                        <div className="h-full w-full bg-gradient-to-br from-[#04142e] via-[#092b5a] to-[#0c4a6e] flex flex-col items-center justify-center p-2.5 text-center">
                          <span className="font-display text-xs font-extrabold text-amber-300 line-clamp-2 leading-tight">
                            {item.title}
                          </span>
                        </div>
                      )}

                      {item.isLocked && !isActive && (
                        <div className="absolute inset-0 flex items-center justify-center bg-black/45">
                          <Lock className="h-4 w-4 text-amber-300" />
                        </div>
                      )}

                      {isActive && (
                        <span className="absolute top-2 right-2 flex h-6 w-6 items-center justify-center rounded-full bg-[#1570EF] text-white shadow">
                          <Play className="h-3 w-3 fill-current ml-0.5" />
                        </span>
                      )}
                    </div>

                    <div className="space-y-0.5 px-0.5">
                      <h3
                        className={`font-display text-[13.5px] sm:text-[14px] font-bold leading-snug line-clamp-2 ${
                          isActive
                            ? 'text-[#1570EF]'
                            : isDark
                              ? 'text-slate-100 group-hover:text-white'
                              : 'text-slate-800 group-hover:text-slate-950'
                        }`}
                      >
                        {item.title}
                      </h3>
                      <p className="text-xs font-bold text-slate-400 tabular-nums">{indexLabel}</p>
                    </div>
                  </button>
                );
              })}
            </div>
          </section>
        )}

        {/* 3. NOTES & MATERIALS SECTION (Screenshot 4) */}
        <section className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-[12.5px] font-extrabold uppercase tracking-[0.1em] text-slate-400">
              NOTES &amp; MATERIALS
            </h2>
            {materialNotice && (
              <span className="text-xs font-semibold text-[#1570EF]">{materialNotice}</span>
            )}
          </div>

          <div className="space-y-3">
            {materialCards.map((card) => {
              const Icon = card.icon;
              const item = card.matched;
              const hasAttachment = Boolean(item?.fileUrl || item?.content);

              return (
                <button
                  key={card.key}
                  type="button"
                  onClick={() => {
                    if (item?.fileUrl) {
                      setMaterialNotice('');
                      window.open(resolveApiUrl(item.fileUrl), '_blank', 'noopener,noreferrer');
                    } else if (item?.content) {
                      setMaterialNotice('');
                      setActiveMaterialModal(item);
                    } else {
                      setMaterialNotice(`${card.title} has not been uploaded for this lecture yet.`);
                    }
                  }}
                  className={`w-full text-left rounded-[22px] border p-4 flex items-center justify-between gap-3.5 transition-all hover:-translate-y-0.5 ${surfaceCard}`}
                >
                  <div className="flex items-center gap-3.5 min-w-0">
                    <span
                      className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl ${
                        isDark
                          ? 'bg-[#1570EF]/15 text-[#60A5FA]'
                          : 'bg-[#EFF6FF] text-[#1570EF]'
                      }`}
                    >
                      <Icon className="h-5 w-5" />
                    </span>
                    <div className="min-w-0">
                      <h3
                        className={`font-display text-[15px] font-bold truncate ${
                          isDark ? 'text-white' : 'text-slate-900'
                        }`}
                      >
                        {item?.title && card.key === item.id ? item.title : card.title}
                      </h3>
                      <p className="text-xs text-slate-400 truncate mt-0.5">
                        {hasAttachment && item?.title && card.key !== item.id
                          ? item.title
                          : card.subtitle}
                      </p>
                    </div>
                  </div>

                  <ExternalLink
                    className={`h-4 w-4 shrink-0 ${
                      hasAttachment ? 'text-[#1570EF]' : 'text-slate-400'
                    }`}
                  />
                </button>
              );
            })}
          </div>
        </section>

        {/* 4. Comments Preview Card */}
        <button
          type="button"
          onClick={handleOpenComments}
          className={`w-full text-left rounded-[22px] border px-4 py-3.5 transition space-y-2 ${surfaceCard}`}
        >
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <span
                className={`text-[14px] font-bold ${
                  isDark ? 'text-white' : 'text-slate-900'
                }`}
              >
                Comments
              </span>
              <span className="text-xs font-medium text-slate-400">
                {formatCompactCount(commentsCount)}
              </span>
            </div>
            <MessageSquare className="h-4 w-4 text-slate-400" />
          </div>

          {latestComment ? (
            <div className="flex items-center gap-2.5">
              <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#1570EF] text-[11px] font-bold text-white">
                {getInitial(latestComment.authorName)}
              </span>
              <p
                className={`text-xs line-clamp-2 leading-snug ${
                  isDark ? 'text-slate-300' : 'text-slate-600'
                }`}
              >
                {latestComment.content}
              </p>
            </div>
          ) : (
            <div className="flex items-center gap-2.5">
              <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#1570EF] text-[11px] font-bold text-white">
                {getInitial(user?.fullName)}
              </span>
              <span className="text-xs text-slate-400">Add a comment...</span>
            </div>
          )}
        </button>
      </div>

      {/* Text Material Modal */}
      {activeMaterialModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-[2px]"
          onClick={() => setActiveMaterialModal(null)}
        >
          <div
            className={`w-full max-w-lg rounded-3xl border p-6 space-y-4 shadow-2xl ${surfaceCard}`}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <span className="text-[11px] font-bold uppercase tracking-wider text-[#1570EF]">
                  {activeMaterialModal.subtitle}
                </span>
                <h3
                  className={`font-display text-lg font-bold ${
                    isDark ? 'text-white' : 'text-slate-900'
                  }`}
                >
                  {activeMaterialModal.title}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setActiveMaterialModal(null)}
                className="rounded-full p-1.5 text-slate-400 hover:bg-slate-500/10"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <div
              className={`max-h-[60vh] overflow-y-auto text-sm whitespace-pre-line leading-relaxed ${
                isDark ? 'text-slate-300' : 'text-slate-700'
              }`}
            >
              {activeMaterialModal.content}
            </div>
          </div>
        </div>
      )}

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
                    <span className="dark-hero flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#1570EF] text-xs font-bold text-white mt-0.5">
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

            <form
              onSubmit={handleSubmitComment}
              className="px-4 py-3 border-t border-white/10 flex items-center gap-2.5"
            >
              <span className="dark-hero flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#1570EF] text-xs font-bold text-white">
                {getInitial(user?.fullName)}
              </span>
              <input
                type="text"
                value={commentInput}
                onChange={(e) => setCommentInput(e.target.value)}
                placeholder={user ? 'Add a comment...' : 'Sign in to add a comment...'}
                maxLength={1000}
                className="flex-1 rounded-full border border-white/15 bg-white/5 px-3.5 py-2 text-xs text-white placeholder:text-slate-400 focus:outline-none focus:border-[#1570EF]"
              />
              <button
                type="submit"
                disabled={commentSubmitting || (!commentInput.trim() && Boolean(user))}
                aria-label="Send comment"
                className="dark-hero flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#1570EF] text-white disabled:opacity-45 transition hover:bg-[#1D4ED8]"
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
