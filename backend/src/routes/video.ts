import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import fs from 'fs';
import path from 'path';
import { Readable } from 'stream';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import {
  deriveOfflineContentKey,
  encryptSecretField,
  generateOpaqueToken,
  sha256,
} from '../lib/crypto';
import {
  BSA_COOKIE_NAME,
  antiBotStreamGuard,
  getCookieOptions,
  isNativeAndroidClient,
  issueBsaTicket,
  issueHardwareChallenge,
  recordBsaAdHeartbeat,
  registerOpaqueResource,
  resolveOpaqueResource,
  revokeBsaTicketByHash,
  rewriteHlsManifest,
  sealDrmEnvelope,
  signBsaCookieValue,
  validateBsaTicketForRequest,
  verifyAndCompleteBsaAdGate,
  verifyHardwareAttestation,
} from '../lib/bsaSecurity';
import { createPresignedPlaybackUrl, isSecondaryPoolKey, stripPoolPrefix } from '../lib/r2';
import { buildSignedCdnStreamUrl } from '../lib/hlsCdn';
import {
  buildCourseAdPayload,
  EffectiveEnrollmentState,
  EnrollmentTier,
  resolveEffectiveEnrollmentState,
  resolvePaidPriceCents,
} from '../lib/courseAds';
import { detectVpnOrProxyRequest } from '../lib/hardwareTrialGuard';
import { env, isCdnEdgeConfigured, isR2Configured } from '../config/env';
import { optionalAuth, requireAuth, AuthRequest } from '../middleware/auth';

const router = Router();

const playbackRateLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 45,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many video authorization requests. Please wait a moment.' },
});

const bsaChunkRateLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 240,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Stream rate limit exceeded.' },
});

const VIEW_DEDUPE_WINDOW_MS = 10 * 60 * 1000;
const recentViewTracker = new Map<string, number>();

function shouldCountNewLessonView(viewerKey: string, lessonId: string): boolean {
  const now = Date.now();
  if (recentViewTracker.size > 5000) {
    for (const [k, ts] of recentViewTracker.entries()) {
      if (now - ts > VIEW_DEDUPE_WINDOW_MS) {
        recentViewTracker.delete(k);
      }
    }
  }
  const composite = `${viewerKey}:${lessonId}`;
  const prev = recentViewTracker.get(composite);
  if (prev && now - prev < VIEW_DEDUPE_WINDOW_MS) {
    return false;
  }
  recentViewTracker.set(composite, now);
  return true;
}

async function checkLessonAccess(lessonId: string, user?: { sub: string; role: string }) {
  const lesson = await prisma.lesson.findUnique({
    where: { id: lessonId },
    include: {
      videoAsset: true,
      chapter: {
        include: {
          course: {
            include: {
              chapters: {
                orderBy: { sortOrder: 'asc' },
                include: {
                  lessons: {
                    where: { isPublished: true },
                    orderBy: { sortOrder: 'asc' },
                    select: {
                      id: true,
                      title: true,
                      durationSec: true,
                      isDemo: true,
                      thumbnailUrl: true,
                      lectureNumber: true,
                      sortOrder: true,
                      topic: true,
                    },
                  },
                },
              },
            },
          },
        },
      },
    },
  });

  if (!lesson || !lesson.isPublished) {
    return {
      allowed: false,
      status: 404,
      reason: 'Lesson not found',
      lesson: null,
      enrollmentTier: null as EnrollmentTier | null,
      effectiveEnrollment: null as EffectiveEnrollmentState | null,
    };
  }

  const course = lesson.chapter.course;
  if (user?.role === 'ADMIN') {
    const adminState = resolveEffectiveEnrollmentState({ accessTier: 'PAID_AD_FREE' });
    return {
      allowed: true,
      status: 200,
      reason: 'ADMIN_ACCESS',
      lesson,
      enrollmentTier: 'PAID_AD_FREE' as EnrollmentTier,
      effectiveEnrollment: adminState,
    };
  }

  if (user) {
    const enrollment = await prisma.enrollment.findUnique({
      where: { userId_courseId: { userId: user.sub, courseId: course.id } },
    });
    if (enrollment && enrollment.status === 'ACTIVE') {
      const eff = resolveEffectiveEnrollmentState(enrollment);
      return {
        allowed: true,
        status: 200,
        reason: 'ENROLLED',
        lesson,
        enrollmentTier: eff.effectiveTier,
        effectiveEnrollment: eff,
      };
    }
  }

  if (lesson.isDemo) {
    return {
      allowed: true,
      status: 200,
      reason: 'DEMO_PREVIEW',
      lesson,
      enrollmentTier: null as EnrollmentTier | null,
      effectiveEnrollment: null as EffectiveEnrollmentState | null,
    };
  }

  if (!user) {
    return {
      allowed: false,
      status: 401,
      reason: 'Please sign in and enroll in this course to unlock video lessons',
      lesson,
      enrollmentTier: null as EnrollmentTier | null,
      effectiveEnrollment: null as EffectiveEnrollmentState | null,
    };
  }

  return {
    allowed: false,
    status: 403,
    reason: 'Please enroll in this course (Free with Ads, 7-Day Mobile Trial, or TK Ad-Free) to unlock this lesson',
    lesson,
    enrollmentTier: null as EnrollmentTier | null,
    effectiveEnrollment: null as EffectiveEnrollmentState | null,
  };
}

/**
 * Step 1: Authorize lesson & issue an opaque BSA unlock hash.
 * NEVER exposes real R2 keys, upstream CDN URLs, or raw stream IDs to the client.
 */
router.post(
  '/lessons/:lessonId/authorize',
  playbackRateLimiter,
  antiBotStreamGuard,
  optionalAuth,
  async (req: AuthRequest, res, next) => {
    try {
      const body = z
        .object({
          deviceId: z.string().min(2).max(120).default('web-default'),
          riskSignals: z
            .object({
              isRooted: z.boolean().optional(),
              isDebuggerAttached: z.boolean().optional(),
              screenCaptureActive: z.boolean().optional(),
            })
            .optional(),
        })
        .parse(req.body || {});

      if (body.riskSignals?.isDebuggerAttached || body.riskSignals?.screenCaptureActive) {
        return res.status(403).json({
          error: 'Playback blocked due to active debugger or screen capture detection.',
        });
      }

      const vpnCheck = detectVpnOrProxyRequest(req, req.nativeIntegrityState);
      if (vpnCheck.blocked) {
        return res.status(403).json({
          code: 'VPN_PROXY_BLOCKED',
          error: vpnCheck.reason,
        });
      }

      const access = await checkLessonAccess(String(req.params.lessonId), req.user);

      if (access.lesson) {
        await prisma.videoAccessLog.create({
          data: {
            userId: req.user?.sub || null,
            lessonId: access.lesson.id,
            deviceId: body.deviceId,
            ipAddress: req.ip?.slice(0, 64),
            userAgent: req.headers['user-agent']?.slice(0, 255),
            action: 'BSA_HASH_ISSUE',
            riskSignals: body.riskSignals ? JSON.stringify(body.riskSignals) : null,
            granted: access.allowed,
            reason: access.reason,
          },
        });
      }

      if (!access.allowed || !access.lesson) {
        return res.status(access.status).json({ error: access.reason });
      }

      const lesson = access.lesson;
      const asset = lesson.videoAsset;

      let sourceMode: 'R2' | 'LOCAL' | 'EXTERNAL_HLS' = 'EXTERNAL_HLS';
      let sourceTarget = 'https://test-streams.mux.dev/x36xhzz/x36xhzz.m3u8';
      let streamType: 'HLS' | 'MP4' = 'HLS';

      if (asset?.storageProvider === 'R2' && isR2Configured) {
        sourceMode = 'R2';
        sourceTarget = asset.hlsManifestKey || asset.r2ObjectKey;
        streamType = sourceTarget.endsWith('.m3u8') ? 'HLS' : 'MP4';
      } else if (asset?.storageProvider === 'LOCAL') {
        sourceMode = 'LOCAL';
        sourceTarget = asset.r2ObjectKey;
        streamType = sourceTarget.endsWith('.m3u8') ? 'HLS' : 'MP4';
      } else if (asset?.hlsManifestKey) {
        sourceMode = 'EXTERNAL_HLS';
        sourceTarget = asset.hlsManifestKey;
        streamType = 'HLS';
      }

      const courseThumb = lesson.chapter.course.thumbnailUrl || null;
      const hasFullCourseAccess =
        req.user?.role === 'ADMIN' || access.reason === 'ENROLLED';
      const paidPriceCents = resolvePaidPriceCents(lesson.chapter.course);
      const adsEnabled = Boolean(
        access.reason === 'ENROLLED' && access.effectiveEnrollment?.adsEnabled
      );
      const canUpgradeAdFree = Boolean(
        access.reason === 'ENROLLED' && access.effectiveEnrollment?.canUpgradeAdFree
      );
      const adConfig = adsEnabled
        ? buildCourseAdPayload({
            courseTitle: lesson.chapter.course.title,
            courseSlug: lesson.chapter.course.slug,
            paidPriceCents,
            placement: 'VIDEO_PREROLL',
            seed: `${lesson.id}:${Date.now() >> 12}`,
          })
        : null;

      const bsaTtlSec = Math.max(env.signedUrlTtlSeconds, 3600);
      const ticket = issueBsaTicket({
        userId: req.user?.sub || `guest-${req.ip}`,
        sessionId: req.user?.sessionId || 'guest-session',
        lessonId: lesson.id,
        deviceId: body.deviceId,
        req,
        streamType,
        sourceMode,
        sourceTarget,
        mimeType: asset?.mimeType || 'video/mp4',
        ttlSeconds: bsaTtlSec,
        adLocked: adsEnabled,
        adMinWaitMs: adConfig ? adConfig.skipAfterSec * 1000 : 0,
      });

      // Bind hidden HttpOnly BSA cookie to browser session so scripts/DevTools cannot read it
      res.cookie(
        BSA_COOKIE_NAME,
        signBsaCookieValue(ticket.ticketId),
        getCookieOptions(req, bsaTtlSec * 1000)
      );

      let resumePositionSec = 0;
      let savedPlaybackRate = 1.0;
      if (req.user) {
        const progress = await prisma.playbackProgress.findUnique({
          where: { userId_lessonId: { userId: req.user.sub, lessonId: lesson.id } },
        });
        if (progress) {
          resumePositionSec = progress.completed ? 0 : progress.positionSec;
          savedPlaybackRate = progress.playbackRate;
        }
      }

      const flatLessons = lesson.chapter.course.chapters.flatMap((ch) =>
        ch.lessons.map((l) => ({
          id: l.id,
          title: l.title,
          durationSec: l.durationSec,
          isDemo: l.isDemo,
          thumbnailUrl: l.thumbnailUrl || courseThumb,
          lectureNumber: l.lectureNumber,
          topic: l.topic || null,
          chapterId: ch.id,
          chapterTitle: ch.title,
          isLocked: !hasFullCourseAccess && !l.isDemo,
        }))
      );
      const currentChapterLessons = flatLessons.filter((l) => l.chapterId === lesson.chapter.id);
      const playlistLessons =
        currentChapterLessons.length > 1 || flatLessons.length <= 1
          ? currentChapterLessons
          : flatLessons;
      const playlistCurrentIndex = Math.max(
        0,
        playlistLessons.findIndex((l) => l.id === lesson.id)
      );

      const currentIndex = flatLessons.findIndex((l) => l.id === lesson.id);
      const prevLesson = currentIndex > 0 ? flatLessons[currentIndex - 1] : null;
      const nextLesson = currentIndex < flatLessons.length - 1 ? flatLessons[currentIndex + 1] : null;

      // Offline download is NEVER advertised as available on Web
      const nativeApp = isNativeAndroidClient(req);

      // Real view count & engagement metrics (no fake stats)
      const viewerKey = req.user?.sub || `${body.deviceId}:${req.ip || 'anon'}`;
      let effectiveViewCount = lesson.viewCount || 0;
      try {
        if (effectiveViewCount <= 0) {
          const historicalViews = await prisma.videoAccessLog.count({
            where: { lessonId: lesson.id, granted: true, action: 'BSA_HASH_ISSUE' },
          });
          const seededViews = Math.max(1, historicalViews);
          recentViewTracker.set(`${viewerKey}:${lesson.id}`, Date.now());
          const updated = await prisma.lesson.update({
            where: { id: lesson.id },
            data: { viewCount: seededViews },
            select: { viewCount: true },
          });
          effectiveViewCount = updated.viewCount;
        } else if (shouldCountNewLessonView(viewerKey, lesson.id)) {
          const updated = await prisma.lesson.update({
            where: { id: lesson.id },
            data: { viewCount: { increment: 1 } },
            select: { viewCount: true },
          });
          effectiveViewCount = updated.viewCount;
        }
      } catch {
        effectiveViewCount = Math.max(1, effectiveViewCount);
      }

      const [likesCount, myLikeRow, commentsCount, latestCommentRow, rawCourseNotes] = await Promise.all([
        prisma.lessonLike.count({ where: { lessonId: lesson.id } }),
        req.user
          ? prisma.lessonLike.findUnique({
              where: { lessonId_userId: { lessonId: lesson.id, userId: req.user.sub } },
              select: { id: true },
            })
          : Promise.resolve(null),
        prisma.lessonComment.count({ where: { lessonId: lesson.id } }),
        prisma.lessonComment.findFirst({
          where: { lessonId: lesson.id },
          orderBy: { createdAt: 'desc' },
          include: {
            user: {
              select: { id: true, fullName: true, avatarUrl: true },
            },
          },
        }),
        prisma.courseNote.findMany({
          where: {
            courseId: lesson.chapter.course.id,
            OR: [
              { chapterId: lesson.chapter.id },
              ...(lesson.chapter.subjectId
                ? [{ subjectId: lesson.chapter.subjectId, chapterId: null }]
                : []),
              { subjectId: null, chapterId: null },
            ],
          },
          orderBy: [{ sortOrder: 'asc' }, { createdAt: 'desc' }],
        }),
      ]);

      const canAccessMaterials = hasFullCourseAccess || lesson.isDemo;
      const classifyMaterialKind = (
        topic?: string | null,
        title?: string | null
      ): 'lecture_sheet' | 'session_note' | 'practice_set' | 'solution' | 'notice' | 'note' => {
        const hay = `${topic || ''} ${title || ''}`.toLowerCase();
        if (hay.includes('notice') || hay.includes('নোটিশ') || hay.includes('announcement')) {
          return 'notice';
        }
        if (hay.includes('lecture sheet') || hay.includes('handout') || hay.includes('লেকচার শিট')) {
          return 'lecture_sheet';
        }
        if (hay.includes('session note') || hay.includes('summary') || hay.includes('সেশন নোট')) {
          return 'session_note';
        }
        if (hay.includes('practice') || hay.includes('problem') || hay.includes('প্র্যাকটিস')) {
          return 'practice_set';
        }
        if (hay.includes('solution') || hay.includes('answer') || hay.includes('সমাধান')) {
          return 'solution';
        }
        return 'note';
      };

      const lessonResources: Array<{
        id: string;
        title: string;
        subtitle: string;
        kind: string;
        fileUrl: string | null;
        content: string | null;
      }> = [];

      if (canAccessMaterials && lesson.resourcesJson) {
        try {
          const parsedRes = JSON.parse(lesson.resourcesJson);
          if (Array.isArray(parsedRes)) {
            parsedRes.forEach((r: Record<string, unknown>, idx: number) => {
              const rTitle = String(r?.title || r?.name || `Resource ${idx + 1}`);
              const rTopic = typeof r?.topic === 'string' ? r.topic : typeof r?.type === 'string' ? r.type : '';
              const rUrl = typeof r?.fileUrl === 'string' ? r.fileUrl : typeof r?.url === 'string' ? r.url : null;
              const kind = classifyMaterialKind(rTopic, rTitle);
              if (kind !== 'notice') {
                lessonResources.push({
                  id: `res_${lesson.id}_${idx}`,
                  title: rTitle,
                  subtitle: typeof r?.description === 'string' && r.description ? r.description : 'Class material',
                  kind,
                  fileUrl: rUrl,
                  content: typeof r?.content === 'string' ? r.content : null,
                });
              }
            });
          }
        } catch {
          // ignore malformed resourcesJson
        }
      }

      for (const note of rawCourseNotes) {
        const kind = classifyMaterialKind(note.topic, note.title);
        if (kind === 'notice') continue;
        lessonResources.push({
          id: note.id,
          title: note.title,
          subtitle:
            note.description ||
            (note.chapterId === lesson.chapter.id ? lesson.chapter.title : note.topic || 'Course handout'),
          kind,
          fileUrl: canAccessMaterials ? note.fileUrl || null : null,
          content: canAccessMaterials ? note.content || null : null,
        });
      }

      const parsedQualities: string[] = (() => {
        try {
          const raw = JSON.parse(asset?.qualitiesJson || '["Auto","1080p","720p","480p","360p"]');
          return Array.isArray(raw) ? raw.map(String) : ['Auto', '1080p', '720p', '480p', '360p'];
        } catch {
          return ['Auto', '1080p', '720p', '480p', '360p'];
        }
      })();

      return res.json({
        lesson: {
          id: lesson.id,
          title: lesson.title,
          description: lesson.description,
          durationSec: lesson.durationSec,
          isDemo: lesson.isDemo,
          allowDownload: nativeApp && lesson.allowDownload,
          courseId: lesson.chapter.course.id,
          courseSlug: lesson.chapter.course.slug,
          courseTitle: lesson.chapter.course.title,
          chapterId: lesson.chapter.id,
          chapterTitle: lesson.chapter.title,
          thumbnailUrl: lesson.thumbnailUrl || courseThumb,
          createdAt: lesson.createdAt.toISOString(),
          viewCount: effectiveViewCount,
          likesCount,
          likedByMe: Boolean(myLikeRow),
          commentsCount,
          fileSizeBytes: asset?.fileSizeBytes || 0,
          latestComment: latestCommentRow
            ? {
                id: latestCommentRow.id,
                content: latestCommentRow.content,
                createdAt: latestCommentRow.createdAt.toISOString(),
                userId: latestCommentRow.userId,
                authorName: latestCommentRow.user.fullName,
                authorAvatar: latestCommentRow.user.avatarUrl,
              }
            : null,
        },
        playback: {
          // Opaque BSA unlock hash — real stream ID & R2 object key NEVER leave the backend
          bsaHash: ticket.bsaHash,
          proofSeed: ticket.proofSeed,
          serverTimeMs: Date.now(),
          unlockEndpoint: '/api/video/bsa/unlock',
          streamType: ticket.streamType,
          expiresInSeconds: Math.min(env.signedUrlTtlSeconds, 600),
          subtitles: [
            {
              lang: 'en',
              label: 'English (CC)',
              url: `/api/video/subtitles/${lesson.id}/en.vtt`,
            },
          ],
          qualities: parsedQualities,
          drm: env.drmLicenseServerUrl
            ? {
                widevineLicenseUrl: env.drmLicenseServerUrl,
                contentId: sha256(`${ticket.ticketId}:${lesson.id}`).slice(0, 24),
              }
            : null,
          protectionPolicy: {
            watermarkText: req.user ? `${req.user.email} · Learnix BSA` : 'Learnix BSA Protected',
            blockScreenshotsOnNative: true,
            webDownloadDisabled: true,
            hardwareDownloadOnly: true,
          },
        },
        resumePositionSec,
        savedPlaybackRate,
        enrollmentTier: access.enrollmentTier,
        adsEnabled,
        adRequired: ticket.adLocked,
        adGateToken: ticket.adLocked ? ticket.adGateToken : null,
        canUpgradeAdFree,
        trialActive: access.effectiveEnrollment?.trialActive ?? false,
        trialExpired: access.effectiveEnrollment?.trialExpired ?? false,
        trialExpiresAt: access.effectiveEnrollment?.trialExpiresAt ?? null,
        trialRemainingSec: access.effectiveEnrollment?.trialRemainingSec ?? 0,
        paidPriceCents,
        adConfig,
        navigation: { prevLesson, nextLesson },
        playlist: {
          title:
            currentChapterLessons.length > 1 || flatLessons.length <= 1
              ? lesson.chapter.title
              : lesson.chapter.course.title,
          courseTitle: lesson.chapter.course.title,
          chapterTitle: lesson.chapter.title,
          courseThumbnailUrl: courseThumb,
          currentIndex: playlistCurrentIndex,
          totalLessons: playlistLessons.length,
          hasMultipleChapters: lesson.chapter.course.chapters.length > 1,
          lessons: playlistLessons,
          allLessons: flatLessons,
        },
        materials: lessonResources,
      });
    } catch (err) {
      next(err);
    }
  }
);

/**
 * Step 1.5 (Server-Enforced Sponsored Ad Gate):
 * Called by Web & Android players after the server-configured ad timer (`skipAfterSec`) completes.
 * Until this endpoint verifies the HMAC token AND confirms real wall-clock elapsed time on the server,
 * `/api/video/bsa/unlock` and all manifest/chunk gateways remain hard-locked (403 AD_VERIFICATION_REQUIRED).
 */
router.post(
  '/ads/heartbeat',
  playbackRateLimiter,
  antiBotStreamGuard,
  optionalAuth,
  async (req: AuthRequest, res, next) => {
    try {
      const { bsaHash, adGateToken, adVisible } = z
        .object({
          bsaHash: z.string().startsWith('bsa_').max(120),
          adGateToken: z.string().min(16).max(200),
          adVisible: z.boolean().default(true),
        })
        .parse(req.body || {});

      const hb = recordBsaAdHeartbeat(req, bsaHash, adGateToken, adVisible, req.user?.sub);
      if (!hb.ok) {
        return res.status(hb.status).json({ code: hb.code, error: hb.reason });
      }
      return res.json({ ok: true, serverTimeMs: hb.serverTimeMs });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/ads/complete',
  playbackRateLimiter,
  antiBotStreamGuard,
  optionalAuth,
  async (req: AuthRequest, res, next) => {
    try {
      const vpnCheck = detectVpnOrProxyRequest(req, req.nativeIntegrityState);
      if (vpnCheck.blocked) {
        return res.status(403).json({
          code: 'VPN_PROXY_BLOCKED',
          error: vpnCheck.reason,
        });
      }

      const { bsaHash, adGateToken, adVisible } = z
        .object({
          bsaHash: z.string().startsWith('bsa_').max(120),
          adGateToken: z.string().min(16).max(200),
          adVisible: z.boolean().optional().default(true),
        })
        .parse(req.body || {});

      const gateRes = verifyAndCompleteBsaAdGate(
        req,
        bsaHash,
        adGateToken,
        req.user?.sub,
        adVisible
      );
      if (!gateRes.ok) {
        return res.status(gateRes.status).json({
          code: gateRes.code,
          error: gateRes.reason,
          ...(gateRes.remainingMs ? { remainingMs: gateRes.remainingMs } : {}),
        });
      }

      return res.json({
        ok: true,
        adCleared: true,
        serverTimeMs: gateRes.serverTimeMs,
      });
    } catch (err) {
      next(err);
    }
  }
);

/**
 * Step 2: Unlock a specific video using its opaque BSA hash + cryptographic proof + hidden cookie.
 * Returns an opaque manifest/chunk gateway path with NO real stream ID or upstream URL.
 */
router.post('/bsa/unlock', playbackRateLimiter, antiBotStreamGuard, async (req, res, next) => {
  try {
    const vpnCheck = detectVpnOrProxyRequest(req, req.nativeIntegrityState);
    if (vpnCheck.blocked) {
      return res.status(403).json({
        code: 'VPN_PROXY_BLOCKED',
        error: vpnCheck.reason,
      });
    }

    const { bsaHash } = z.object({ bsaHash: z.string().startsWith('bsa_').max(120) }).parse(req.body);
    const check = validateBsaTicketForRequest(req, bsaHash, true);
    if (!check.ok) {
      return res.status(check.status).json({ error: check.reason });
    }

    const { ticket } = check;
    res.setHeader('Cache-Control', 'private, no-store, no-cache, must-revalidate');

    // NEVER leak raw CDN / R2 / upstream URLs to any client.
    // If Cloudflare Custom Domain Edge is configured, use it strictly as the SERVER-INTERNAL upstream
    // so edge caching still absorbs R2 GET requests while keeping the main URL 100% hidden inside BSA memory.
    let resolvedUpstream = ticket.sourceTarget;

    if (ticket.sourceMode === 'R2' && isR2Configured) {
      const internalEdge =
        isCdnEdgeConfigured && !isSecondaryPoolKey(ticket.sourceTarget)
          ? buildSignedCdnStreamUrl(ticket.sourceTarget)
          : null;
      if (internalEdge) {
        resolvedUpstream = internalEdge.url;
      } else {
        const signed = await createPresignedPlaybackUrl(ticket.sourceTarget, 3600);
        if (!signed) return res.status(503).json({ error: 'Private storage temporarily unavailable' });
        resolvedUpstream = signed;
      }
    }

    let gatewayPath: string;
    if (ticket.streamType === 'HLS') {
      const manifestHash = registerOpaqueResource(
        ticket.ticketId,
        resolvedUpstream,
        'MANIFEST',
        3600_000,
        ticket.sourceMode === 'R2' ? ticket.sourceTarget : undefined
      );
      gatewayPath = `/api/video/bsa/m/${manifestHash}`;
    } else {
      const chunkHash = registerOpaqueResource(ticket.ticketId, resolvedUpstream, 'CHUNK', 3600_000);
      gatewayPath = `/api/video/bsa/c/${chunkHash}`;
    }

    const drmEnvelope = sealDrmEnvelope(
      ticket.proofSeed,
      JSON.stringify({ gatewayPath, streamType: ticket.streamType })
    );

    // Web browsers ONLY receive the AES-256-CTR + HMAC-SHA256 encrypted DRM envelope (no plaintext path at all)
    if (!isNativeAndroidClient(req)) {
      return res.json({
        deliveryMode: 'DRM_SEALED',
        drmEnvelope,
        streamType: ticket.streamType,
      });
    }

    return res.json({
      deliveryMode: 'BSA_PROXY',
      gatewayPath,
      drmEnvelope,
      streamType: ticket.streamType,
    });
  } catch (err) {
    next(err);
  }
});

/**
 * Step 3A: Opaque HLS Manifest Gateway.
 * Fetches the real .m3u8 server-side and rewrites EVERY variant/segment/key URL
 * into opaque /api/video/bsa/... hashes so the real stream ID & R2 origin stay 100% hidden.
 */
router.get('/bsa/m/:hash', bsaChunkRateLimiter, antiBotStreamGuard, async (req, res) => {
  try {
    const entry = resolveOpaqueResource(String(req.params.hash));
    if (!entry || entry.kind !== 'MANIFEST') {
      return res.status(403).json({ error: 'Invalid or expired manifest hash' });
    }

    const check = validateBsaTicketForRequest(req, entry.ticketId, true);
    if (!check.ok) {
      return res.status(check.status).json({ error: check.reason });
    }

    const { ticket } = check;
    let manifestText = '';
    let baseUrl = entry.targetUrl;

    if (ticket.sourceMode === 'LOCAL' && !entry.targetUrl.startsWith('http')) {
      const localFile = path.join(env.localStorageDir, entry.targetUrl);
      if (!fs.existsSync(localFile)) {
        return res.status(404).json({ error: 'Stream manifest not found' });
      }
      manifestText = fs.readFileSync(localFile, 'utf8');
      baseUrl = `file://${localFile}`;
    } else {
      const upstream = await fetch(entry.targetUrl, {
        headers: { 'User-Agent': 'Learnix-BSA-Gateway/1.0' },
      });
      if (!upstream.ok) {
        return res.status(502).json({ error: 'Upstream stream source unavailable' });
      }
      manifestText = await upstream.text();
    }

    if (ticket.sourceMode === 'R2' && isR2Configured && entry.r2ObjectKey) {
      const { prefix: poolPrefix, rawKey: rawParentKey } = stripPoolPrefix(entry.r2ObjectKey);
      const parentDir = path.posix.dirname(rawParentKey);

      const resolveR2ChildKey = (relUri: string): string => {
        const cleanRel = relUri.split('?')[0].trim();
        const joined = cleanRel.startsWith('/')
          ? cleanRel.replace(/^\/+/, '')
          : parentDir === '.'
          ? cleanRel
          : path.posix.normalize(`${parentDir}/${cleanRel}`);
        return poolPrefix ? `${poolPrefix}${joined}` : joined;
      };

      const registerR2Uri = async (
        uri: string,
        forceKind?: 'MANIFEST' | 'CHUNK' | 'KEY'
      ): Promise<string> => {
        if (/^https?:\/\//i.test(uri)) {
          const isSub = uri.split('?')[0].toLowerCase().endsWith('.m3u8');
          const kind = forceKind || (isSub ? 'MANIFEST' : 'CHUNK');
          const h = registerOpaqueResource(ticket.ticketId, uri, kind, 7200_000);
          return kind === 'MANIFEST' ? `/api/video/bsa/m/${h}` : `/api/video/bsa/c/${h}`;
        }
        const childKey = resolveR2ChildKey(uri);
        const isSub = childKey.toLowerCase().endsWith('.m3u8');
        const kind = forceKind || (isSub ? 'MANIFEST' : 'CHUNK');
        const signedChild = await createPresignedPlaybackUrl(childKey, 7200);
        if (!signedChild) return uri;
        const h = registerOpaqueResource(
          ticket.ticketId,
          signedChild,
          kind,
          7200_000,
          isSub ? childKey : undefined
        );
        return kind === 'MANIFEST' ? `/api/video/bsa/m/${h}` : `/api/video/bsa/c/${h}`;
      };

      const lines = manifestText.split(/\r?\n/);
      const outLines: string[] = [];
      for (const rawLine of lines) {
        const trimmed = rawLine.trim();
        if (!trimmed) {
          outLines.push(rawLine);
          continue;
        }
        if (trimmed.startsWith('#')) {
          if (trimmed.includes('URI="')) {
            const matches = Array.from(rawLine.matchAll(/URI="([^"]+)"/g));
            let updatedLine = rawLine;
            for (const m of matches) {
              const origUri = m[1];
              const isKey = trimmed.startsWith('#EXT-X-KEY');
              const isSub = origUri.split('?')[0].toLowerCase().endsWith('.m3u8');
              const kind = isKey ? 'KEY' : isSub ? 'MANIFEST' : 'CHUNK';
              const route = await registerR2Uri(origUri, kind);
              updatedLine = updatedLine.replace(`URI="${origUri}"`, `URI="${route}"`);
            }
            outLines.push(updatedLine);
          } else {
            outLines.push(rawLine);
          }
          continue;
        }
        outLines.push(await registerR2Uri(trimmed));
      }

      const finalR2Manifest = outLines.join('\n');
      if (String(req.headers['x-learnix-drm'] || '').toLowerCase() === 'lxdrm1') {
        res.setHeader('Content-Type', 'application/octet-stream');
        return res.send(sealDrmEnvelope(ticket.proofSeed, finalR2Manifest));
      }
      res.setHeader('Content-Type', 'application/vnd.apple.mpegurl; charset=utf-8');
      return res.send(finalR2Manifest);
    }

    const rewritten = rewriteHlsManifest(manifestText, baseUrl, ticket.ticketId);
    if (String(req.headers['x-learnix-drm'] || '').toLowerCase() === 'lxdrm1') {
      res.setHeader('Content-Type', 'application/octet-stream');
      return res.send(sealDrmEnvelope(ticket.proofSeed, rewritten));
    }
    res.setHeader('Content-Type', 'application/vnd.apple.mpegurl; charset=utf-8');
    return res.send(rewritten);
  } catch {
    return res.status(403).json({ error: 'Manifest authorization failed' });
  }
});

/**
 * Step 3B: Opaque Media Chunk / AES Key Gateway.
 * Streams segments or range-capped chunks directly without ever redirecting or leaking upstream URLs.
 */
router.get('/bsa/c/:hash', bsaChunkRateLimiter, antiBotStreamGuard, async (req, res) => {
  try {
    const entry = resolveOpaqueResource(String(req.params.hash));
    if (!entry || (entry.kind !== 'CHUNK' && entry.kind !== 'KEY')) {
      return res.status(403).json({ error: 'Invalid or expired media chunk hash' });
    }

    // For native HTML5 <video src="/api/video/bsa/c/:hash"> streaming (MP4 Range requests),
    // browsers automatically send the hidden HttpOnly __lx_bsa cookie & User-Agent, but cannot attach
    // custom JS proof headers. If proof headers are present (HLS/Android), verify them strictly.
    const hasProofHeaders = Boolean(req.headers['x-learnix-proof'] && req.headers['x-learnix-ts']);
    const isBrowserMediaStream =
      !isNativeAndroidClient(req) &&
      entry.kind === 'CHUNK' &&
      !hasProofHeaders;

    const check = validateBsaTicketForRequest(req, entry.ticketId, !isBrowserMediaStream);
    if (!check.ok) {
      return res.status(check.status).json({ error: check.reason });
    }

    const { ticket } = check;

    // Local file fallback (range-capped to 2 MB max per request on web so full MP4 scraping is blocked,
    // while hardware-authenticated Android offline vault tickets stream the full file cleanly)
    if (ticket.sourceMode === 'LOCAL' && !entry.targetUrl.startsWith('http')) {
      const localFile = path.join(env.localStorageDir, entry.targetUrl);
      if (!fs.existsSync(localFile)) {
        return res.status(404).json({ error: 'Media chunk not found' });
      }
      const stat = fs.statSync(localFile);
      if (ticket.allowOfflineBulk && !req.headers.range) {
        res.writeHead(200, {
          'Accept-Ranges': 'bytes',
          'Content-Length': stat.size,
          'Content-Type': ticket.mimeType || 'video/mp4',
          'Cache-Control': 'no-store, no-cache, private',
        });
        return fs.createReadStream(localFile).pipe(res);
      }
      const maxChunk = ticket.allowOfflineBulk ? 32 * 1024 * 1024 : 2 * 1024 * 1024;
      const range = req.headers.range || `bytes=0-${Math.min(maxChunk - 1, stat.size - 1)}`;
      const parts = range.replace(/bytes=/, '').split('-');
      const start = Math.max(0, parseInt(parts[0], 10) || 0);
      const requestedEnd = parts[1] ? parseInt(parts[1], 10) : start + maxChunk - 1;
      const end = Math.min(stat.size - 1, start + maxChunk - 1, requestedEnd);
      const chunkSize = end - start + 1;

      res.writeHead(206, {
        'Content-Range': `bytes ${start}-${end}/${stat.size}`,
        'Accept-Ranges': 'bytes',
        'Content-Length': chunkSize,
        'Content-Type': ticket.mimeType || 'video/mp4',
        'Cache-Control': 'no-store, no-cache, private',
      });
      return fs.createReadStream(localFile, { start, end }).pipe(res);
    }

    // Proxy upstream R2/HLS segment or key with optional capped Range header
    const upstreamHeaders: Record<string, string> = {
      'User-Agent': 'Learnix-BSA-Gateway/1.0',
    };
    if (req.headers.range) {
      upstreamHeaders.Range = String(req.headers.range);
    }

    const upstream = await fetch(entry.targetUrl, { headers: upstreamHeaders });
    if (!upstream.ok && upstream.status !== 206) {
      return res.status(502).json({ error: 'Upstream segment unavailable' });
    }

    res.status(upstream.status);
    const ct = upstream.headers.get('content-type') || ticket.mimeType || 'video/mp4';
    res.setHeader('Content-Type', ct);
    res.setHeader('Accept-Ranges', 'bytes');
    const cl = upstream.headers.get('content-length');
    if (cl) res.setHeader('Content-Length', cl);
    const cr = upstream.headers.get('content-range');
    if (cr) res.setHeader('Content-Range', cr);

    if (!upstream.body) return res.end();
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    return Readable.fromWeb(upstream.body as any).pipe(res);
  } catch {
    return res.status(403).json({ error: 'Chunk authorization failed' });
  }
});

/**
 * Immediate BSA session revocation (triggered by web anti-inspect shield or logout).
 */
router.post('/bsa/revoke', async (req, res) => {
  const bsaHash = typeof req.body?.bsaHash === 'string' ? req.body.bsaHash : '';
  if (bsaHash) {
    revokeBsaTicketByHash(bsaHash);
  }
  res.clearCookie(BSA_COOKIE_NAME, getCookieOptions(req, 0));
  return res.json({ revoked: true });
});

// Legacy direct stream & key endpoints permanently disabled to prevent BSA bypass
router.get('/stream/:lessonId', (_req, res) => {
  return res.status(410).json({ error: 'Direct stream access is disabled. Use BSA hash unlock.' });
});

router.get('/key/:lessonId', (_req, res) => {
  return res.status(410).json({ error: 'Direct key access is disabled. Use BSA hash unlock.' });
});

router.get('/subtitles/:lessonId/:lang.vtt', async (req, res, next) => {
  try {
    const lesson = await prisma.lesson.findUnique({ where: { id: String(req.params.lessonId) } });
    const title = lesson?.title || 'Learnix Lesson';
    const vtt = [
      'WEBVTT',
      '',
      '00:00:01.000 --> 00:00:06.000',
      `Welcome to Learnix — ${title}.`,
      '',
      '00:00:06.500 --> 00:00:13.000',
      'BSA opaque stream encryption and anti-capture protection are active.',
      '',
      '00:00:13.500 --> 00:00:21.000',
      'Use playback speeds from 0.1x to 2.0x and double-tap to seek.',
      '',
    ].join('\n');

    res.setHeader('Content-Type', 'text/vtt; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store, private');
    return res.send(vtt);
  } catch (err) {
    next(err);
  }
});

router.post('/lessons/:lessonId/progress', requireAuth, async (req: AuthRequest, res, next) => {
  try {
    const data = z
      .object({
        positionSec: z.number().min(0),
        durationSec: z.number().min(0),
        playbackRate: z.number().min(0.1).max(5.0).optional(),
        completed: z.boolean().optional(),
      })
      .parse(req.body);

    const lesson = await prisma.lesson.findUnique({
      where: { id: String(req.params.lessonId) },
      include: { chapter: true },
    });
    if (!lesson) return res.status(404).json({ error: 'Lesson not found' });

    const isCompleted =
      data.completed === true ||
      (data.durationSec > 0 && data.positionSec / data.durationSec >= 0.9);

    const progress = await prisma.playbackProgress.upsert({
      where: { userId_lessonId: { userId: req.user!.sub, lessonId: lesson.id } },
      update: {
        positionSec: data.positionSec,
        durationSec: data.durationSec || lesson.durationSec,
        playbackRate: data.playbackRate ?? 1.0,
        completed: isCompleted,
        lastWatchedAt: new Date(),
      },
      create: {
        userId: req.user!.sub,
        lessonId: lesson.id,
        positionSec: data.positionSec,
        durationSec: data.durationSec || lesson.durationSec,
        playbackRate: data.playbackRate ?? 1.0,
        completed: isCompleted,
      },
    });

    const courseId = lesson.chapter.courseId;
    const enrollment = await prisma.enrollment.findUnique({
      where: { userId_courseId: { userId: req.user!.sub, courseId } },
    });

    if (enrollment) {
      const allLessons = await prisma.lesson.findMany({
        where: { chapter: { courseId }, isPublished: true },
        select: { id: true },
      });
      const completedCount = await prisma.playbackProgress.count({
        where: {
          userId: req.user!.sub,
          lessonId: { in: allLessons.map((l) => l.id) },
          completed: true,
        },
      });
      const pct = allLessons.length > 0 ? Math.round((completedCount / allLessons.length) * 100) : 0;

      await prisma.enrollment.update({
        where: { id: enrollment.id },
        data: {
          completedLessons: completedCount,
          progressPercent: pct,
          lastAccessedAt: new Date(),
          ...(pct === 100 && !enrollment.completedAt ? { completedAt: new Date() } : {}),
        },
      });

      if (pct === 100) {
        const existingCert = await prisma.certificate.findUnique({
          where: { userId_courseId: { userId: req.user!.sub, courseId } },
        });
        if (!existingCert) {
          await prisma.certificate.create({
            data: {
              userId: req.user!.sub,
              courseId,
              certificateCode: `LNX-${new Date().getFullYear()}-${generateOpaqueToken(4).toUpperCase()}`,
            },
          });
        }
      }
    }

    return res.json({ progress });
  } catch (err) {
    next(err);
  }
});

/**
 * Toggle real Lesson Like / Unlike for authenticated students.
 */
router.post('/lessons/:lessonId/like', requireAuth, async (req: AuthRequest, res, next) => {
  try {
    const lessonId = String(req.params.lessonId);
    const access = await checkLessonAccess(lessonId, req.user);
    if (!access.allowed || !access.lesson) {
      return res.status(access.status).json({ error: access.reason });
    }

    const existing = await prisma.lessonLike.findUnique({
      where: { lessonId_userId: { lessonId, userId: req.user!.sub } },
    });

    let liked = false;
    if (existing) {
      await prisma.lessonLike.delete({ where: { id: existing.id } });
      liked = false;
    } else {
      await prisma.lessonLike.create({
        data: { lessonId, userId: req.user!.sub },
      });
      liked = true;
    }

    const likesCount = await prisma.lessonLike.count({ where: { lessonId } });
    return res.json({ liked, likesCount });
  } catch (err) {
    next(err);
  }
});

/**
 * List real Lesson Comments (newest first).
 */
router.get('/lessons/:lessonId/comments', optionalAuth, async (req: AuthRequest, res, next) => {
  try {
    const lessonId = String(req.params.lessonId);
    const access = await checkLessonAccess(lessonId, req.user);
    if (!access.allowed || !access.lesson) {
      return res.status(access.status).json({ error: access.reason });
    }

    const rows = await prisma.lessonComment.findMany({
      where: { lessonId },
      orderBy: { createdAt: 'desc' },
      take: 150,
      include: {
        user: {
          select: { id: true, fullName: true, avatarUrl: true, role: { select: { name: true } } },
        },
      },
    });

    const comments = rows.map((row) => ({
      id: row.id,
      content: row.content,
      createdAt: row.createdAt.toISOString(),
      userId: row.userId,
      authorName: row.user.fullName,
      authorAvatar: row.user.avatarUrl,
      authorRole: row.user.role?.name || 'STUDENT',
      canDelete: Boolean(req.user && (req.user.sub === row.userId || req.user.role === 'ADMIN')),
    }));

    return res.json({ comments, totalCount: comments.length });
  } catch (err) {
    next(err);
  }
});

/**
 * Post a new Lesson Comment.
 */
router.post('/lessons/:lessonId/comments', requireAuth, async (req: AuthRequest, res, next) => {
  try {
    const lessonId = String(req.params.lessonId);
    const access = await checkLessonAccess(lessonId, req.user);
    if (!access.allowed || !access.lesson) {
      return res.status(access.status).json({ error: access.reason });
    }

    const { content } = z
      .object({
        content: z.string().trim().min(1, 'Comment cannot be empty').max(1000, 'Comment is too long'),
      })
      .parse(req.body || {});

    const created = await prisma.lessonComment.create({
      data: {
        lessonId,
        userId: req.user!.sub,
        content,
      },
      include: {
        user: {
          select: { id: true, fullName: true, avatarUrl: true, role: { select: { name: true } } },
        },
      },
    });

    const commentsCount = await prisma.lessonComment.count({ where: { lessonId } });

    return res.status(201).json({
      comment: {
        id: created.id,
        content: created.content,
        createdAt: created.createdAt.toISOString(),
        userId: created.userId,
        authorName: created.user.fullName,
        authorAvatar: created.user.avatarUrl,
        authorRole: created.user.role?.name || 'STUDENT',
        canDelete: true,
      },
      commentsCount,
    });
  } catch (err) {
    next(err);
  }
});

/**
 * Delete own comment (or any comment if ADMIN).
 */
router.delete('/lessons/:lessonId/comments/:commentId', requireAuth, async (req: AuthRequest, res, next) => {
  try {
    const lessonId = String(req.params.lessonId);
    const commentId = String(req.params.commentId);
    const existing = await prisma.lessonComment.findUnique({ where: { id: commentId } });
    if (!existing || existing.lessonId !== lessonId) {
      return res.status(404).json({ error: 'Comment not found' });
    }
    if (existing.userId !== req.user!.sub && req.user!.role !== 'ADMIN') {
      return res.status(403).json({ error: 'You can only delete your own comments' });
    }
    await prisma.lessonComment.delete({ where: { id: commentId } });
    const commentsCount = await prisma.lessonComment.count({ where: { lessonId } });
    return res.json({ deleted: true, commentsCount });
  } catch (err) {
    next(err);
  }
});

/**
 * Hardware Attestation Challenge (Android Native App ONLY).
 * Web browsers are strictly rejected with 403 HARDWARE_VERIFICATION_REQUIRED.
 */
router.post('/hardware/challenge', requireAuth, async (req: AuthRequest, res, next) => {
  try {
    if (!isNativeAndroidClient(req)) {
      return res.status(403).json({
        code: 'HARDWARE_VERIFICATION_REQUIRED',
        error: 'Offline downloads are disabled on the website. Use the verified Learnix Android app.',
      });
    }
    const { deviceId } = z.object({ deviceId: z.string().min(4).max(120) }).parse(req.body);
    const challenge = issueHardwareChallenge(req.user!.sub, deviceId);
    return res.json(challenge);
  } catch (err) {
    next(err);
  }
});

/**
 * Issues a hardware-verified, device-bound, time-expiring encrypted offline license.
 * Strictly requires verified Android Keystore hardware attestation — web downloads are impossible.
 */
router.post('/lessons/:lessonId/offline-license', requireAuth, async (req: AuthRequest, res, next) => {
  try {
    if (!isNativeAndroidClient(req)) {
      return res.status(403).json({
        code: 'HARDWARE_VERIFICATION_REQUIRED',
        error: 'Video downloads are disabled on web browsers. Only hardware-verified Learnix Android apps can download.',
      });
    }

    const body = z
      .object({
        deviceId: z.string().min(4).max(120),
        attestation: z.object({
          challengeId: z.string().min(8),
          hardwareFingerprint: z.string().min(16).max(128),
          publicKeySpkiB64: z.string().min(32),
          signatureB64: z.string().min(32),
          attestationCertChainB64: z.array(z.string().min(32)).min(1),
          strongBoxBacked: z.boolean().optional(),
          integrity: z.object({
            isRooted: z.boolean(),
            isDebuggerAttached: z.boolean(),
            isEmulator: z.boolean(),
            flagSecureEnabled: z.boolean(),
            keystoreHardwareBacked: z.boolean(),
          }),
        }),
      })
      .parse(req.body);

    const hwCheck = verifyHardwareAttestation(req, req.user!.sub, {
      ...body.attestation,
      deviceId: body.deviceId,
    });

    if (!hwCheck.ok) {
      await prisma.videoAccessLog.create({
        data: {
          userId: req.user!.sub,
          lessonId: String(req.params.lessonId),
          deviceId: body.deviceId,
          ipAddress: req.ip?.slice(0, 64),
          action: 'OFFLINE_LICENSE',
          granted: false,
          reason: hwCheck.reason,
        },
      });
      return res.status(403).json({
        code: 'HARDWARE_VERIFICATION_FAILED',
        error: hwCheck.reason,
      });
    }

    const access = await checkLessonAccess(String(req.params.lessonId), req.user);
    if (!access.allowed || !access.lesson) {
      return res.status(access.status).json({ error: access.reason });
    }
    if (!access.lesson.allowDownload) {
      return res.status(403).json({ error: 'Offline downloads are disabled for this lesson' });
    }

    const hardwareBoundId = `${body.deviceId}:${body.attestation.hardwareFingerprint.slice(0, 16)}`;
    const contentKeyB64 = deriveOfflineContentKey(req.user!.sub, access.lesson.id, hardwareBoundId);
    const rawLicenseToken = generateOpaqueToken(32);
    const expiresAt = new Date(Date.now() + env.offlineLicenseTtlDays * 24 * 60 * 60 * 1000);

    const record = await prisma.offlineDownload.upsert({
      where: {
        userId_lessonId_deviceId: {
          userId: req.user!.sub,
          lessonId: access.lesson.id,
          deviceId: body.deviceId,
        },
      },
      update: {
        licenseTokenHash: sha256(rawLicenseToken),
        wrappedKeyB64: encryptSecretField(contentKeyB64),
        status: 'ACTIVE',
        expiresAt,
      },
      create: {
        userId: req.user!.sub,
        lessonId: access.lesson.id,
        deviceId: body.deviceId,
        licenseTokenHash: sha256(rawLicenseToken),
        wrappedKeyB64: encryptSecretField(contentKeyB64),
        fileSizeBytes: access.lesson.videoAsset?.fileSizeBytes || 25 * 1024 * 1024,
        status: 'ACTIVE',
        expiresAt,
      },
    });

    await prisma.videoAccessLog.create({
      data: {
        userId: req.user!.sub,
        lessonId: access.lesson.id,
        deviceId: body.deviceId,
        ipAddress: req.ip?.slice(0, 64),
        action: 'OFFLINE_LICENSE',
        granted: true,
        reason: body.attestation.strongBoxBacked ? 'HARDWARE_STRONGBOX_VERIFIED' : 'HARDWARE_TEE_VERIFIED',
      },
    });

    // Issue a short-lived BSA ticket for the encrypted download fetch so raw R2 URL is still never exposed
    const asset = access.lesson.videoAsset;
    const sourceMode =
      asset?.storageProvider === 'R2' && isR2Configured
        ? 'R2'
        : asset?.storageProvider === 'LOCAL'
        ? 'LOCAL'
        : 'EXTERNAL_HLS';
    const sourceTarget =
      sourceMode === 'R2'
        ? asset!.hlsManifestKey || asset!.r2ObjectKey
        : sourceMode === 'LOCAL'
        ? asset!.r2ObjectKey
        : asset?.hlsManifestKey || 'https://test-streams.mux.dev/x36xhzz/x36xhzz.m3u8';

    const dlTicket = issueBsaTicket({
      userId: req.user!.sub,
      sessionId: req.user!.sessionId,
      lessonId: access.lesson.id,
      deviceId: body.deviceId,
      req,
      streamType: sourceTarget.endsWith('.m3u8') || sourceMode === 'EXTERNAL_HLS' ? 'HLS' : 'MP4',
      sourceMode,
      sourceTarget,
      mimeType: asset?.mimeType || 'video/mp4',
      ttlSeconds: 300,
    });

    return res.status(201).json({
      downloadId: record.id,
      lessonId: access.lesson.id,
      lessonTitle: access.lesson.title,
      courseTitle: access.lesson.chapter.course.title,
      durationSec: access.lesson.durationSec,
      deviceId: body.deviceId,
      hardwareFingerprint: body.attestation.hardwareFingerprint,
      expiresAt,
      cipher: 'AES-256-GCM',
      hardwareVerified: true,
      sessionContentKeyB64: contentKeyB64,
      bsaHash: dlTicket.bsaHash,
      proofSeed: dlTicket.proofSeed,
    });
  } catch (err) {
    next(err);
  }
});

/**
 * Native Android App Encrypted Offline Download Endpoint.
 * Strictly rejects web browsers (403). Returns a short-lived signed download URL
 * so the Android app can stream-encrypt directly into app-private KeyStore vault.
 */
router.post('/lessons/:lessonId/native-download', requireAuth, async (req: AuthRequest, res, next) => {
  try {
    if (!isNativeAndroidClient(req)) {
      return res.status(403).json({
        code: 'HARDWARE_VERIFICATION_REQUIRED',
        error: 'Video downloads are only available in the Learnix Android app.',
      });
    }

    const dlVpnCheck = detectVpnOrProxyRequest(req, req.nativeIntegrityState);
    if (dlVpnCheck.blocked) {
      return res.status(403).json({
        code: 'VPN_PROXY_BLOCKED',
        error: dlVpnCheck.reason,
      });
    }

    const { deviceId, quality } = z
      .object({
        deviceId: z.string().min(4).max(120).optional(),
        quality: z.string().max(32).optional(),
      })
      .parse(req.body || {});
    const resolvedDeviceId = deviceId || 'android-native';
    const selectedQuality = (quality || '720p').trim() || '720p';

    const access = await checkLessonAccess(String(req.params.lessonId), req.user);
    if (!access.allowed || !access.lesson) {
      return res.status(access.status).json({ error: access.reason });
    }
    if (!access.lesson.allowDownload) {
      return res.status(403).json({ error: 'Offline downloads are disabled for this lesson' });
    }

    const asset = access.lesson.videoAsset;
    const isDemoOrFree = access.lesson.isDemo;
    if (!asset && !isDemoOrFree) {
      return res.status(404).json({ error: 'Video file not available for download yet' });
    }

    // Prefer direct MP4 object key when present; otherwise use HLS manifest (supports variant quality download)
    const hasMp4Object = Boolean(asset?.r2ObjectKey && !asset.r2ObjectKey.toLowerCase().endsWith('.m3u8'));
    const hasHlsManifest = Boolean(
      (asset?.hlsManifestKey && asset.hlsManifestKey.toLowerCase().endsWith('.m3u8')) ||
        (asset?.r2ObjectKey && asset.r2ObjectKey.toLowerCase().endsWith('.m3u8'))
    );
    // If HLS is available and user picked a specific resolution, prefer HLS via Edge CDN when configured so exact rendition is fetched; else use MP4
    const useHlsForQuality =
      hasHlsManifest &&
      (!hasMp4Object ||
        (asset?.storageProvider === 'R2' &&
          isR2Configured &&
          isCdnEdgeConfigured &&
          !isSecondaryPoolKey(asset.hlsManifestKey || asset.r2ObjectKey)));

    const preferredKey = asset
      ? useHlsForQuality
        ? asset.hlsManifestKey || asset.r2ObjectKey
        : hasMp4Object
        ? asset.r2ObjectKey
        : asset.hlsManifestKey || asset.r2ObjectKey
      : 'https://test-streams.mux.dev/x36xhzz/x36xhzz.m3u8';

    const isHlsKey = Boolean(preferredKey && preferredKey.toLowerCase().endsWith('.m3u8'));
    let downloadUrl = '';
    let resolvedStreamType: 'HLS' | 'MP4' = isHlsKey ? 'HLS' : 'MP4';
    let bsaHash: string | undefined;
    let proofSeed: string | undefined;

    if (asset?.storageProvider === 'R2' && isR2Configured && preferredKey) {
      if (isHlsKey && isCdnEdgeConfigured && !isSecondaryPoolKey(preferredKey)) {
        const signedEdge = buildSignedCdnStreamUrl(preferredKey, 7200);
        if (signedEdge) {
          downloadUrl = signedEdge.url;
          resolvedStreamType = 'HLS';
        }
      }
      if (!downloadUrl) {
        if (isHlsKey && hasMp4Object) {
          const signedMp4 = await createPresignedPlaybackUrl(asset.r2ObjectKey, 7200);
          if (signedMp4) {
            downloadUrl = signedMp4;
            resolvedStreamType = 'MP4';
          }
        }
        if (!downloadUrl && !isHlsKey) {
          const signed = await createPresignedPlaybackUrl(preferredKey, 7200);
          if (!signed) {
            return res.status(503).json({ error: 'Storage temporarily unavailable. Please try again.' });
          }
          downloadUrl = signed;
          resolvedStreamType = 'MP4';
        }
        // R2 HLS without custom Edge CDN (or in overflow pool): proxy manifest via BSA Gateway so each child segment gets its own S3 signature
        if (!downloadUrl && isHlsKey) {
          const signedManifest = await createPresignedPlaybackUrl(preferredKey, 7200);
          if (!signedManifest) {
            return res.status(503).json({ error: 'Storage temporarily unavailable. Please try again.' });
          }
          const dlTicket = issueBsaTicket({
            userId: req.user!.sub,
            sessionId: req.user!.sessionId,
            lessonId: access.lesson.id,
            deviceId: resolvedDeviceId,
            req,
            streamType: 'HLS',
            sourceMode: 'R2',
            sourceTarget: preferredKey,
            mimeType: 'application/vnd.apple.mpegurl',
            ttlSeconds: 7200,
            allowOfflineBulk: true,
          });
          const mHash = registerOpaqueResource(
            dlTicket.ticketId,
            signedManifest,
            'MANIFEST',
            7200_000,
            preferredKey
          );
          downloadUrl = `/api/video/bsa/m/${mHash}`;
          resolvedStreamType = 'HLS';
          bsaHash = dlTicket.bsaHash;
          proofSeed = dlTicket.proofSeed;
        }
      }
    } else if (preferredKey && /^https?:\/\//i.test(preferredKey)) {
      downloadUrl = preferredKey;
      resolvedStreamType = isHlsKey ? 'HLS' : 'MP4';
    } else if (asset?.storageProvider === 'LOCAL' && preferredKey) {
      const dlTicket = issueBsaTicket({
        userId: req.user!.sub,
        sessionId: req.user!.sessionId,
        lessonId: access.lesson.id,
        deviceId: resolvedDeviceId,
        req,
        streamType: isHlsKey ? 'HLS' : 'MP4',
        sourceMode: 'LOCAL',
        sourceTarget: preferredKey,
        mimeType: asset.mimeType || 'video/mp4',
        ttlSeconds: 7200,
        allowOfflineBulk: true,
      });
      bsaHash = dlTicket.bsaHash;
      proofSeed = dlTicket.proofSeed;
      if (isHlsKey) {
        const mHash = registerOpaqueResource(dlTicket.ticketId, preferredKey, 'MANIFEST', 7200_000);
        downloadUrl = `/api/video/bsa/m/${mHash}`;
        resolvedStreamType = 'HLS';
      } else {
        const chunkHash = registerOpaqueResource(dlTicket.ticketId, preferredKey, 'CHUNK', 7200_000);
        downloadUrl = `/api/video/bsa/c/${chunkHash}`;
        resolvedStreamType = 'MP4';
      }
    } else {
      return res.status(404).json({ error: 'Downloadable video source not found' });
    }

    const rawLicenseToken = generateOpaqueToken(24);
    const contentKeyB64 = deriveOfflineContentKey(req.user!.sub, access.lesson.id, resolvedDeviceId);
    const expiresAt = new Date(Date.now() + env.offlineLicenseTtlDays * 24 * 60 * 60 * 1000);

    const record = await prisma.offlineDownload.upsert({
      where: {
        userId_lessonId_deviceId: {
          userId: req.user!.sub,
          lessonId: access.lesson.id,
          deviceId: resolvedDeviceId,
        },
      },
      update: {
        licenseTokenHash: sha256(rawLicenseToken),
        wrappedKeyB64: encryptSecretField(contentKeyB64),
        status: 'ACTIVE',
        expiresAt,
      },
      create: {
        userId: req.user!.sub,
        lessonId: access.lesson.id,
        deviceId: resolvedDeviceId,
        licenseTokenHash: sha256(rawLicenseToken),
        wrappedKeyB64: encryptSecretField(contentKeyB64),
        fileSizeBytes: asset?.fileSizeBytes || 0,
        status: 'ACTIVE',
        expiresAt,
      },
    });

    await prisma.videoAccessLog.create({
      data: {
        userId: req.user!.sub,
        lessonId: access.lesson.id,
        deviceId: resolvedDeviceId,
        ipAddress: req.ip?.slice(0, 64),
        action: 'OFFLINE_DOWNLOAD',
        granted: true,
        reason: 'ANDROID_NATIVE_VAULT',
      },
    });

    const thumbUrl =
      access.lesson.thumbnailUrl || access.lesson.chapter.course.thumbnailUrl || null;
    const dlPaidPriceCents = resolvePaidPriceCents(access.lesson.chapter.course);
    const dlAdsEnabled = Boolean(
      access.reason === 'ENROLLED' && access.effectiveEnrollment?.adsEnabled
    );

    return res.status(200).json({
      downloadId: record.id,
      lessonId: access.lesson.id,
      lessonTitle: access.lesson.title,
      courseTitle: access.lesson.chapter.course.title,
      courseSlug: access.lesson.chapter.course.slug,
      thumbnailUrl: thumbUrl,
      durationSec: access.lesson.durationSec || 0,
      streamType: resolvedStreamType,
      selectedQuality,
      downloadUrl,
      ...(bsaHash ? { bsaHash } : {}),
      ...(proofSeed ? { proofSeed } : {}),
      expiresAtMs: expiresAt.getTime(),
      fileSizeBytes: asset?.fileSizeBytes || 0,
      enrollmentTier: access.enrollmentTier,
      adsEnabled: dlAdsEnabled,
      trialActive: access.effectiveEnrollment?.trialActive ?? false,
      trialExpiresAtMs: access.effectiveEnrollment?.trialExpiresAtMs ?? 0,
      paidPriceCents: dlPaidPriceCents,
    });
  } catch (err) {
    next(err);
  }
});

router.get('/offline-downloads', requireAuth, async (req: AuthRequest, res, next) => {
  try {
    if (!isNativeAndroidClient(req)) {
      return res.status(403).json({
        code: 'HARDWARE_VERIFICATION_REQUIRED',
        error: 'Offline downloads are only accessible inside the hardware-verified Learnix Android app.',
      });
    }

    const downloads = await prisma.offlineDownload.findMany({
      where: { userId: req.user!.sub, status: 'ACTIVE' },
      include: {
        lesson: {
          select: {
            id: true,
            title: true,
            durationSec: true,
            thumbnailUrl: true,
            chapter: { select: { title: true, course: { select: { title: true, slug: true, thumbnailUrl: true } } } },
          },
        },
      },
      orderBy: { createdAt: 'desc' },
    });

    return res.json({
      downloads: downloads.map((d) => ({
        id: d.id,
        lessonId: d.lessonId,
        lessonTitle: d.lesson.title,
        chapterTitle: d.lesson.chapter.title,
        courseTitle: d.lesson.chapter.course.title,
        courseSlug: d.lesson.chapter.course.slug,
        thumbnailUrl: d.lesson.thumbnailUrl || d.lesson.chapter.course.thumbnailUrl,
        durationSec: d.lesson.durationSec,
        deviceId: d.deviceId,
        fileSizeBytes: d.fileSizeBytes,
        expiresAt: d.expiresAt,
        isExpired: d.expiresAt < new Date(),
        createdAt: d.createdAt,
      })),
    });
  } catch (err) {
    next(err);
  }
});

router.delete('/offline-downloads/:lessonId', requireAuth, async (req: AuthRequest, res, next) => {
  try {
    await prisma.offlineDownload.deleteMany({
      where: { userId: req.user!.sub, lessonId: String(req.params.lessonId) },
    });
    return res.json({ message: 'Offline license revoked and removed' });
  } catch (err) {
    next(err);
  }
});

export default router;
