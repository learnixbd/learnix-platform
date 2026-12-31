import React, { useEffect, useState, useCallback, useMemo } from 'react';
import { useParams, useNavigate, Link } from 'react-router-dom';
import {
  ThumbsUp,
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
} from 'lucide-react';
import { apiFetch, getDeviceId, resolveApiUrl } from '../lib/api';
import { invalidateClientEdgeCache } from '../lib/edgeCache';
import { syncServerClock } from '../lib/deviceCrypto';
import { isNativeMobile } from '../lib/nativeSecurity';
import { authorizeLessonViaSwEnclave, revokeSwEnclaveMount } from '../lib/swEnclave';
import { PremiumVideoPlayer, PlayerSubtitle } from '../components/PremiumVideoPlayer';
import { LearnixLogo, LearnixWordmark } from '../components/LearnixLogo';
import { useAuth } from '../context/AuthContext';
import { useLearnixTheme } from '../lib/theme';
import { SecureDocumentModal } from '../components/SecureDocumentModal';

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
  docFormat?: 'PDF' | 'DOCX' | 'IMAGE' | null;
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
    teacherProfileId?: string | null;
    teacher?: {
      id: string;
      name: string;
      title: string;
      avatarUrl: string | null;
      slug: string;
    } | null;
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
  enrollmentTier?: string | null;
  paidPriceCents?: number;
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
  const [enclaveMountId, setEnclaveMountId] = useState<string>('');
  const [reloadNonce, setReloadNonce] = useState(0);
  const [overrideResumeSec, setOverrideResumeSec] = useState<number | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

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
  const [activeSecureDoc, setActiveSecureDoc] = useState<{
    endpoint: string;
    title: string;
    subtitle?: string;
  } | null>(null);

  // Comments sheet state
  const [commentsOpen, setCommentsOpen] = useState(false);
  const [commentsCount, setCommentsCount] = useState(0);
  const [latestComment, setLatestComment] = useState<LessonCommentItem | null>(null);
  const [commentsList, setCommentsList] = useState<LessonCommentItem[]>([]);
  const [commentsLoading, setCommentsLoading] = useState(false);
  const [commentInput, setCommentInput] = useState('');
  const [commentSubmitting, setCommentSubmitting] = useState(false);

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
    let active = true;
    let createdMountId = '';
    setLoading(true);
    setError('');
    if (reloadNonce === 0) {
      setDescExpanded(false);
      setCommentsOpen(false);
      setCommentsList([]);
      setMaterialNotice('');
      setOverrideResumeSec(null);
    }

    (async () => {
      try {
        let res: AuthPlaybackResponse;
        if (isNativeMobile()) {
          res = await apiFetch<AuthPlaybackResponse>(`/video/lessons/${lessonId}/authorize`, {
            method: 'POST',
            body: JSON.stringify({
              deviceId: getDeviceId(),
              riskSignals: { isRooted: false, isDebuggerAttached: false },
            }),
          });
        } else {
          const enclaveRes = await authorizeLessonViaSwEnclave<AuthPlaybackResponse>(
            lessonId,
            getDeviceId()
          );
          res = enclaveRes.data;
          createdMountId = enclaveRes.mountId;
        }

        if (!active) {
          if (createdMountId) revokeSwEnclaveMount(createdMountId);
          return;
        }

        if (res.playback?.serverTimeMs) {
          syncServerClock(res.playback.serverTimeMs);
        }
        setEnclaveMountId(createdMountId);
        setData(res);
        setViewCount(res.lesson.viewCount ?? 1);
        setLikesCount(res.lesson.likesCount ?? 0);
        setLiked(Boolean(res.lesson.likedByMe));
        setCommentsCount(res.lesson.commentsCount ?? 0);
        setLatestComment(res.lesson.latestComment ?? null);
      } catch (err) {
        if (!active) return;
        setError(err instanceof Error ? err.message : 'Unable to authorize video');
      } finally {
        if (active) setLoading(false);
      }
    })();

    return () => {
      active = false;
      if (createdMountId) {
        revokeSwEnclaveMount(createdMountId);
      }
    };
  }, [lessonId, reloadNonce]);

  // Presentation updates never replace stream credentials, the player, or its timeline.
  useEffect(() => {
    if (!lessonId || loading || data?.lesson.id !== lessonId) return;
    let active = true;
    let inFlight = false;
    const refreshTeacher = async () => {
      if (!active || inFlight || document.visibilityState !== 'visible') return;
      inFlight = true;
      try {
        const metadata = await apiFetch<{
          lessonId: string;
          teacherProfileId: string | null;
          teacher: AuthPlaybackResponse['lesson']['teacher'];
        }>('/video/lessons/' + lessonId + '/metadata', { cache: 'no-store' });
        if (!active || metadata.lessonId !== lessonId) return;
        setData((current) => current?.lesson.id === lessonId ? {
          ...current,
          lesson: { ...current.lesson, teacherProfileId: metadata.teacherProfileId, teacher: metadata.teacher },
        } : current);
      } catch {
        // Keep playing through a temporary metadata/network failure.
      } finally {
        inFlight = false;
      }
    };
    const timer = window.setInterval(() => { void refreshTeacher(); }, 30_000);
    const onFocus = () => { void refreshTeacher(); };
    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onFocus);
    return () => {
      active = false;
      window.clearInterval(timer);
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onFocus);
    };
  }, [lessonId, loading, data?.lesson.id, user?.id]);

  const handleProgressSync = useCallback(
    async (positionSec: number, durationSec: number, rate: number, completed?: boolean) => {
      if (!user || !lessonId) return;
      try {
        await apiFetch(`/video/lessons/${lessonId}/progress`, {
          method: 'POST',
          body: JSON.stringify({ positionSec, durationSec, playbackRate: rate, completed }),
        });
        invalidateClientEdgeCache();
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
      <div className="lx-wide-shell px-0 sm:px-6 py-0 sm:py-5 lg:grid lg:grid-cols-12 lg:gap-8 space-y-4 lg:space-y-0">
        <div className="lg:col-span-8 2xl:col-span-9 space-y-4">
          <div className="aspect-video w-full sm:rounded-2xl skeleton-shimmer" />
          <div className="px-4 sm:px-0 space-y-3">
            <div className="h-6 w-3/4 rounded-lg skeleton-shimmer" />
            <div className="h-4 w-48 rounded-lg skeleton-shimmer" />
          </div>
        </div>
        <div className="hidden lg:block lg:col-span-4 2xl:col-span-3 space-y-3">
          <div className="h-28 w-full rounded-2xl skeleton-shimmer" />
          <div className="h-28 w-full rounded-2xl skeleton-shimmer" />
          <div className="h-28 w-full rounded-2xl skeleton-shimmer" />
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
    <div className="w-full lg:px-[clamp(2rem,3.6vw,6rem)] sm:px-6 pt-0 sm:pt-4 lg:pt-6 pb-24">
      <div className="lg:grid lg:grid-cols-12 lg:gap-7 2xl:gap-10 lg:items-start">
        {/* Left Widescreen Theater Column (Video Player + Lesson Title/Actions + Desktop Comments) */}
        <div className="lg:col-span-8 2xl:col-span-9">
          {/* 1. Video Player */}
          <div className="sm:rounded-2xl 2xl:rounded-3xl overflow-hidden shadow-lg">
        <PremiumVideoPlayer
          key={data.lesson.id}
          bsaHash={data.playback.bsaHash}
          proofSeed={data.playback.proofSeed}
          enclaveMountId={enclaveMountId}
          serverTimeMs={data.playback.serverTimeMs}
          streamType={data.playback.streamType}
          title={data.lesson.title}
          courseTitle={data.lesson.courseTitle}
          subtitleTrack={data.playback.subtitles}
          resumePositionSec={overrideResumeSec ?? data.resumePositionSec}
          onEnclaveReloadNeeded={(posSec) => {
            setOverrideResumeSec(posSec);
            setReloadNonce((n) => n + 1);
          }}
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
            {data.lesson.teacher && (
              <Link
                to={
                  data.lesson.teacher.slug
                    ? `/creators/${data.lesson.teacher.slug}`
                    : `/courses/${data.lesson.courseSlug}`
                }
                className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-bold transition ${
                  isDark
                    ? 'bg-white/10 text-slate-100 hover:bg-white/15'
                    : 'bg-slate-100 text-slate-800 hover:bg-slate-200/80'
                }`}
              >
                {data.lesson.teacher.avatarUrl && (
                  <img
                    src={resolveApiUrl(data.lesson.teacher.avatarUrl)}
                    alt={data.lesson.teacher.name}
                    className="h-4 w-4 rounded-full object-cover"
                  />
                )}
                <span>{data.lesson.teacher.name}</span>
              </Link>
            )}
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
            </div>
          </div>
        </div>
      </div>

        {/* Desktop Comments Preview inside Left Theater Column */}
        <div className="hidden lg:block px-4 sm:px-1 pt-5">
          <button
            type="button"
            onClick={handleOpenComments}
            className={`w-full text-left rounded-[22px] border px-5 py-4 transition space-y-2 ${surfaceCard}`}
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <span
                  className={`text-[15px] font-bold ${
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
        </div>

        {/* Right Widescreen Sidebar on Large Monitors/TVs (Mobile stays below video 1:1) */}
        <div className="lg:col-span-4 2xl:col-span-3 px-4 sm:px-1 lg:px-0 pt-5 lg:pt-0 space-y-6">
        {/* 2. CLASS PLAYLIST (Horizontal scroll on mobile, vertical theater list on large desktop/TV) */}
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

            {/* Horizontal Side-by-Side Cards on Mobile, Vertical Theater Rail on Large Monitors & TVs */}
            <div className="no-scrollbar flex items-start gap-3.5 overflow-x-auto pb-2 pt-0.5 lg:flex-col lg:max-h-[56vh] lg:overflow-y-auto lg:overflow-x-hidden lg:pr-1 lg:space-y-1">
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
                    className="w-[178px] sm:w-[214px] lg:w-full shrink-0 text-left group space-y-2 lg:space-y-0 lg:flex lg:items-center lg:gap-3 lg:rounded-2xl lg:p-1.5 lg:hover:bg-white/[0.04] cursor-pointer"
                  >
                    <div
                      className={`dark-hero relative aspect-video w-full lg:w-[144px] 2xl:w-[168px] lg:shrink-0 rounded-2xl lg:rounded-xl overflow-hidden bg-[#07152e] transition-all ${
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

                    <div className="space-y-0.5 px-0.5 lg:min-w-0 lg:flex-1">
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
                      setActiveSecureDoc({
                        endpoint: item.fileUrl,
                        title: item.title || card.title,
                        subtitle: item.subtitle || card.subtitle,
                      });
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

                  {hasAttachment ? (
                    <span className="inline-flex items-center rounded-xl border border-[#1570EF]/30 bg-[#1570EF]/10 px-2.5 py-1 text-[10.5px] font-extrabold text-[#1570EF] shrink-0">
                      {item?.docFormat || 'READ'}
                    </span>
                  ) : (
                    <BookOpen className="h-4 w-4 shrink-0 text-slate-400" />
                  )}
                </button>
              );
            })}
          </div>
        </section>

        {/* 4. Mobile Comments Preview Card (Desktop renders in left theater column) */}
        <button
          type="button"
          onClick={handleOpenComments}
          className={`lg:hidden w-full text-left rounded-[22px] border px-4 py-3.5 transition space-y-2 ${surfaceCard}`}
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
      {/* Built-in Protected PDF & DOCX Reader Modal */}
      <SecureDocumentModal
        endpoint={activeSecureDoc?.endpoint || null}
        title={activeSecureDoc?.title || 'Lecture Slide'}
        subtitle={activeSecureDoc?.subtitle}
        isDark={isDark}
        onClose={() => setActiveSecureDoc(null)}
      />
    </div>
  );
};
