import { Router, Request, Response } from 'express';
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
  activateSingleUseWebSessionSecret,
  antiBotStreamGuard,
  checkAndRecordViewerAuthorizeRate,
  createLxSeg1StreamCipher,
  createLxp1ResponseCipher,
  getBsaCookieOptions,
  isNativeAndroidClient,
  isViewerPenaltyLocked,
  issueBsaTicket,
  issueHtmlBootToken,
  parseLxr1BinaryRequest,
  recordAndEnforceWebHlsSegment,
  recordAndEnforceWebStreamBytes,
  registerOpaqueResource,
  resolveOpaqueResource,
  revokeBsaTicketByHash,
  revokeBsaTicketFromRequest,
  rewriteHlsManifest,
  sealDrmEnvelope,
  sealLxa1BinaryResponse,
  sealSwEnclaveEnvelope,
  signBsaCookieValue,
  triggerViewerPenaltyLock,
  validateBsaTicketForRequest,
  validateLxp1TelemetryRequest,
  verifyAndBindBootAttestation,
} from '../lib/bsaSecurity';
import { parseEcP256PublicKey } from '../lib/deviceGuard';
import { createPresignedPlaybackUrl, isSecondaryPoolKey, stripPoolPrefix } from '../lib/r2';
import { detectDocumentFormatLabel } from '../lib/secureDocService';
import { buildSignedCdnStreamUrl, toEdgeCachedMediaUrl } from '../lib/hlsCdn';
import {
  buildVirtualHlsManifest,
  estimateTierFileSizeBytes,
  findCachedR2Rendition,
  getCachedProbedMetadata,
  getOrTranscodeVirtualHlsSegment,
  isFfmpegAvailable,
  isVirtualDownloadUrl,
  isVirtualHlsUrl,
  makeVirtualDownloadUrl,
  makeVirtualMasterUrl,
  parseRequestedQualityHeight,
  probeSourceMetadata,
  streamAndCacheQualityDownloadMp4,
} from '../lib/videoRenditions';
import { getOrComputeCatalogCache } from '../lib/edgeCache';
import {
  EffectiveEnrollmentState,
  EnrollmentTier,
  isPaidActiveEnrollment,
  resolveEffectiveEnrollmentState,
  resolvePaidPriceCents,
} from '../lib/courseAds';
import {
  detectVpnOrProxyRequest,
  issueChipTrialChallenge,
  verifyAuthenticatedHardwareAction,
} from '../lib/hardwareTrialGuard';
import { getPlayIntegrityConfig } from '../lib/playIntegrityVerifier';
import { env, isCdnEdgeConfigured, isR2Configured } from '../config/env';
import {
  optionalAuth,
  requireAuth,
  resolveOptionalUserFromRequest,
  AuthRequest,
} from '../middleware/auth';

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
  max: 260,
  standardHeaders: false,
  legacyHeaders: false,
  skip: (req) => isNativeAndroidClient(req) && Boolean(req.headers['x-learnix-native-sig']),
  message: { error: 'Stream rate limit exceeded.' },
});

const MAX_WEB_STREAM_CHUNK_BYTES = 2 * 1024 * 1024; // 2 MB strict per-request cap on Web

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
  const cachedTree = await getOrComputeCatalogCache(`video:lesson-tree:${lessonId}`, 45_000, () =>
    prisma.lesson.findUnique({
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
                        teacherProfileId: true,
                      },
                    },
                  },
                },
              },
            },
          },
        },
      },
    })
  );
  const lesson = cachedTree.data;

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
    if (isPaidActiveEnrollment(enrollment)) {
      const eff = resolveEffectiveEnrollmentState(enrollment!);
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
    reason: 'Please purchase this course to unlock video lessons',
    lesson,
    enrollmentTier: null as EnrollmentTier | null,
    effectiveEnrollment: null as EffectiveEnrollmentState | null,
  };
}

async function executeLessonAuthorizationCore(
  req: AuthRequest,
  res: Response,
  lessonIdParam: string,
  rawBody: unknown,
  forceNativeOnly = false
): Promise<
  | { ok: true; status: 200; data: Record<string, unknown> }
  | { ok: false; status: number; code?: string; error: string }
> {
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
          swEcdhPubHex: z
            .string()
            .regex(/^04[0-9a-fA-F]{128}$/)
            .optional(),
          swEcdsaPubSpkiB64: z.string().min(60).max(400).optional(),
        })
        .parse(rawBody || {});

      if (
        body.riskSignals?.isRooted ||
        body.riskSignals?.isDebuggerAttached ||
        body.riskSignals?.screenCaptureActive
      ) {
        return {
          ok: false,
          status: 403,
          code: 'COMPROMISED_ENVIRONMENT_BLOCKED',
          error: 'Playback blocked due to rooted device, active debugger, or screen capture detection.',
        };
      }

      const vpnCheck = detectVpnOrProxyRequest(req, req.nativeIntegrityState);
      if (vpnCheck.blocked) {
        return {
          ok: false,
          status: 403,
          code: 'VPN_PROXY_BLOCKED',
          error: vpnCheck.reason || 'VPN or proxy network blocked',
        };
      }

      const access = await checkLessonAccess(String(lessonIdParam), req.user);

      if (access.lesson) {
        // Fire-and-forget audit log write so database insert latency never blocks video startup
        void prisma.videoAccessLog
          .create({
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
          })
          .catch(() => {});
      }

      if (!access.allowed || !access.lesson) {
        return { ok: false, status: access.status, error: access.reason };
      }

      const lesson = access.lesson;
      const asset = lesson.videoAsset;

      let sourceMode: 'R2' | 'LOCAL' | 'EXTERNAL_HLS' = 'EXTERNAL_HLS';
      let sourceTarget = 'https://test-streams.mux.dev/x36xhzz/x36xhzz.m3u8';
      let streamType: 'HLS' | 'MP4' = 'HLS';

      if (asset?.storageProvider === 'R2' && isR2Configured) {
        sourceMode = 'R2';
        sourceTarget = asset.hlsManifestKey || asset.r2ObjectKey;
        streamType = sourceTarget.toLowerCase().endsWith('.m3u8') ? 'HLS' : 'MP4';
      } else if (asset?.storageProvider === 'LOCAL') {
        sourceMode = 'LOCAL';
        sourceTarget = asset.r2ObjectKey;
        streamType = sourceTarget.toLowerCase().endsWith('.m3u8') ? 'HLS' : 'MP4';
      } else if (asset?.hlsManifestKey) {
        sourceMode = 'EXTERNAL_HLS';
        sourceTarget = asset.hlsManifestKey;
        streamType = 'HLS';
      }

      let probedMp4Meta: Awaited<ReturnType<typeof probeSourceMetadata>> | null = null;
      if (
        streamType === 'MP4' &&
        Boolean(sourceTarget) &&
        !sourceTarget.toLowerCase().endsWith('.m3u8') &&
        isFfmpegAvailable()
      ) {
        // Read in-memory cached probe immediately (0ms) and warm uncached lessons asynchronously
        // so video startup is NEVER delayed by an FFmpeg subprocess.
        probedMp4Meta = getCachedProbedMetadata(lesson.id);
        if (!probedMp4Meta) {
          void probeSourceMetadata({
            lessonId: lesson.id,
            sourceMode,
            sourceTarget,
            knownDurationSec: lesson.durationSec || 0,
            qualitiesJson: asset?.qualitiesJson,
          }).catch(() => null);
        }
      }

      // Stream MP4 lessons directly as native MP4 byte-ranges from R2 (`CDN_EDGE` on Android,
      // encrypted SW Enclave `mp4MseEngine` on Web) instead of on-the-fly 6s FFmpeg `.ts` chunks.
      // This eliminates Render 0.5-vCPU transcoding stalls on quality changes and preserves 100% native MP4 A/V sync.
      const useVirtualMultiBitrateHls = false;
      const effectiveLessonDurationSec =
        lesson.durationSec && lesson.durationSec > 0
          ? lesson.durationSec
          : probedMp4Meta?.durationSec || 0;

      const courseThumb = lesson.chapter.course.thumbnailUrl
        ? toEdgeCachedMediaUrl(lesson.chapter.course.thumbnailUrl)
        : null;
      const hasFullCourseAccess =
        req.user?.role === 'ADMIN' || access.reason === 'ENROLLED';
      const paidPriceCents = resolvePaidPriceCents(lesson.chapter.course);
      const nativeClient = forceNativeOnly || isNativeAndroidClient(req);

      let swPublicKeyObj: import('crypto').KeyObject | undefined;
      if (!nativeClient) {
        if (!body.swEcdhPubHex || !body.swEcdsaPubSpkiB64) {
          return {
            ok: false,
            status: 403,
            code: 'SW_ENCLAVE_REQUIRED',
            error:
              'Protected Service Worker media enclave is required. Disable private/incognito restrictions or use the official Learnix Android app.',
          };
        }
        try {
          swPublicKeyObj = parseEcP256PublicKey(body.swEcdsaPubSpkiB64).keyObj;
        } catch {
          return {
            ok: false,
            status: 403,
            code: 'SW_ENCLAVE_KEY_INVALID',
            error: 'Invalid Service Worker enclave cryptographic key.',
          };
        }
      }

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
        durationSec: effectiveLessonDurationSec,
        fileSizeBytes: Number(asset?.fileSizeBytes || 0),
        ttlSeconds: bsaTtlSec,
        swPublicKeyObj,
      });

      // Bind hidden HttpOnly SameSite=Strict BSA cookie to browser session so extensions/scripts cannot replay it
      res.cookie(
        BSA_COOKIE_NAME,
        signBsaCookieValue(ticket.ticketId),
        getBsaCookieOptions(req, bsaTtlSec * 1000)
      );

      let resumePositionSec = 0;
      let savedPlaybackRate = 1.0;

      const flatLessons = lesson.chapter.course.chapters.flatMap((ch) =>
        ch.lessons.map((l) => ({
          id: l.id,
          title: l.title,
          durationSec: l.durationSec,
          isDemo: l.isDemo,
          thumbnailUrl: l.thumbnailUrl ? toEdgeCachedMediaUrl(l.thumbnailUrl) : courseThumb,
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

      // Offline download is strictly enabled ONLY on unrooted, unmodified physical Android hardware inside a REAL enrolled course
      const nativeApp = isNativeAndroidClient(req);
      const isCleanHardwareApp =
        nativeApp &&
        req.user?.platform === 'APK' &&
        Boolean(
          req.nativeIntegrityState &&
            !req.nativeIntegrityState.rooted &&
            !req.nativeIntegrityState.bootloaderUnlocked &&
            !req.nativeIntegrityState.selinuxPermissive &&
            !req.nativeIntegrityState.emulator &&
            req.nativeIntegrityState.userSlot === 0
        );

      // Non-blocking optimistic view counter (fire-and-forget DB update)
      const viewerKey = req.user?.sub || `${body.deviceId}:${req.ip || 'anon'}`;
      let effectiveViewCount = Math.max(1, lesson.viewCount || 0);
      if ((lesson.viewCount || 0) <= 0) {
        recentViewTracker.set(`${viewerKey}:${lesson.id}`, Date.now());
        void prisma.lesson
          .update({
            where: { id: lesson.id },
            data: { viewCount: 1 },
          })
          .catch(() => {});
      } else if (shouldCountNewLessonView(viewerKey, lesson.id)) {
        effectiveViewCount = (lesson.viewCount || 0) + 1;
        void prisma.lesson
          .update({
            where: { id: lesson.id },
            data: { viewCount: { increment: 1 } },
          })
          .catch(() => {});
      }

      // Single parallel batch for upstream URL signing + progress + social counters + cached notes
      const resolveUpstreamPromise = (async (): Promise<string | null> => {
        if (useVirtualMultiBitrateHls) {
          return makeVirtualMasterUrl(lesson.id);
        }
        if (ticket.sourceMode === 'R2' && isR2Configured) {
          const internalEdge =
            isCdnEdgeConfigured && !isSecondaryPoolKey(ticket.sourceTarget)
              ? buildSignedCdnStreamUrl(ticket.sourceTarget)
              : null;
          if (internalEdge) return internalEdge.url;
          return createPresignedPlaybackUrl(ticket.sourceTarget, 3600);
        }
        return ticket.sourceTarget;
      })();

      const [
        resolvedUpstream,
        progressRow,
        likesCount,
        myLikeRow,
        commentsCount,
        latestCommentRow,
        cachedNotesWrap,
        lessonTeacherRow,
      ] = await Promise.all([
        resolveUpstreamPromise,
        req.user
          ? prisma.playbackProgress.findUnique({
              where: { userId_lessonId: { userId: req.user.sub, lessonId: lesson.id } },
            })
          : Promise.resolve(null),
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
        getOrComputeCatalogCache(`video:notes:${lesson.chapter.id}`, 45_000, () =>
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
          })
        ),
        lesson.teacherProfileId
          ? prisma.creatorProfile.findFirst({
              where: { id: lesson.teacherProfileId, kind: 'TEACHER' },
            })
          : Promise.resolve(null),
      ]);

      const rawCourseNotes = cachedNotesWrap.data;
      if (progressRow) {
        resumePositionSec = progressRow.completed ? 0 : progressRow.positionSec;
        savedPlaybackRate = progressRow.playbackRate;
      }

      // Pre-unlock stream credentials in a single round-trip:
      // - Web SW Enclave gets `rootHash` + `unlockSalt` sealed inside ECDH `swEnvelope` (eliminates `op: 'U'` round-trip, zero window exposure).
      // - Verified Native Android APK gets direct R2 Edge URL (MP4) or pre-registered HLS gateway path (eliminates `/bsa/unlock` round-trip & double-proxy).
      let preUnlockedRootHash = '';
      let preUnlockedSalt = '';
      let nativeDirectDeliveryMode: 'CDN_EDGE' | 'BSA_PROXY' | undefined;
      let nativeDirectStreamUrl: string | undefined;
      let nativeDirectGatewayPath: string | undefined;

      if (resolvedUpstream) {
        const upstreamR2Key =
          !useVirtualMultiBitrateHls && ticket.sourceMode === 'R2' ? ticket.sourceTarget : undefined;
        if (!nativeClient) {
          preUnlockedRootHash =
            ticket.streamType === 'HLS'
              ? registerOpaqueResource(
                  ticket.ticketId,
                  resolvedUpstream,
                  'MANIFEST',
                  7200_000,
                  upstreamR2Key
                )
              : registerOpaqueResource(ticket.ticketId, resolvedUpstream, 'CHUNK', 7200_000);
          preUnlockedSalt = activateSingleUseWebSessionSecret(ticket).unlockSalt;
        } else if (Boolean(req.headers['x-learnix-native-sig'])) {
          if (ticket.streamType === 'MP4' && /^https?:\/\//i.test(resolvedUpstream)) {
            nativeDirectDeliveryMode = 'CDN_EDGE';
            nativeDirectStreamUrl = resolvedUpstream;
          } else if (ticket.streamType === 'HLS') {
            const mh = registerOpaqueResource(
              ticket.ticketId,
              resolvedUpstream,
              'MANIFEST',
              7200_000,
              upstreamR2Key
            );
            nativeDirectDeliveryMode = 'BSA_PROXY';
            nativeDirectGatewayPath = `/api/video/bsa/m/${mh}`;
          } else {
            const ch = registerOpaqueResource(ticket.ticketId, resolvedUpstream, 'CHUNK', 7200_000);
            nativeDirectDeliveryMode = 'BSA_PROXY';
            nativeDirectGatewayPath = `/api/video/bsa/c/${ch}`;
          }
        }
      }

      const canAccessMaterials = hasFullCourseAccess || lesson.isDemo;
      const classifyMaterialKind = (
        topic?: string | null,
        title?: string | null
      ): 'lecture_sheet' | 'session_note' | 'practice_set' | 'solution' | 'notice' | 'note' => {
        const hay = `${topic || ''} ${title || ''}`.toLowerCase();
        if (hay.includes('notice') || hay.includes('নোটিশ') || hay.includes('announcement')) {
          return 'notice';
        }
        if (
          hay.includes('lecture sheet') ||
          hay.includes('lecture slide') ||
          hay.includes('class slide') ||
          hay.includes('slide') ||
          hay.includes('handout') ||
          hay.includes('লেকচার শিট') ||
          hay.includes('লেকচার স্লাইড') ||
          hay.includes('ক্লাস স্লাইড')
        ) {
          return 'lecture_sheet';
        }
        if (hay.includes('session note') || hay.includes('summary') || hay.includes('সেশন নোট')) {
          return 'session_note';
        }
        if (
          hay.includes('practice') ||
          hay.includes('problem') ||
          hay.includes('প্র্যাকটিস') ||
          hay.includes('worksheet')
        ) {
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
        docFormat?: 'PDF' | 'DOCX' | 'IMAGE' | null;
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
                  subtitle: typeof r?.description === 'string' && r.description ? r.description : (rTopic || 'Class material'),
                  kind,
                  docFormat: detectDocumentFormatLabel(rUrl),
                  fileUrl: rUrl ? `/api/courses/lessons/${lesson.id}/resources/${idx}/secure-doc` : null,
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
            (note.topic ? note.topic : note.chapterId === lesson.chapter.id ? lesson.chapter.title : 'Course handout'),
          kind,
          docFormat: detectDocumentFormatLabel(note.fileUrl),
          fileUrl: canAccessMaterials && note.fileUrl ? `/api/courses/notes/${note.id}/secure-doc` : null,
          content: canAccessMaterials ? note.content || null : null,
        });
      }

      const parsedQualities: string[] = (() => {
        const standard = [1080, 720, 480, 360, 144];
        const buildLadderUpTo = (ceiling: number): string[] => {
          const tiers = standard.filter((t) => t <= ceiling);
          if (ceiling >= 120 && !tiers.includes(ceiling)) {
            tiers.push(ceiling);
            tiers.sort((a, b) => b - a);
          }
          return ['Auto', ...(tiers.length > 0 ? tiers : [720, 480, 360, 144]).map((t) => `${t}p`)];
        };

        if (probedMp4Meta?.playableByFfmpeg && probedMp4Meta.maxTier >= 144) {
          return buildLadderUpTo(probedMp4Meta.maxTier);
        }

        try {
          const raw = JSON.parse(asset?.qualitiesJson || '[]');
          if (Array.isArray(raw) && raw.length > 0) {
            const strList = raw.map(String);
            const heights = strList
              .map((s) => Number(s.replace(/[^0-9]/g, '')))
              .filter((n) => Number.isFinite(n) && n >= 120);

            if (heights.length === 0) {
              return buildLadderUpTo(1080);
            }

            const isOldFourTierDefault =
              heights.length === 4 &&
              heights.includes(1080) &&
              heights.includes(720) &&
              heights.includes(480) &&
              heights.includes(360);

            // Expand single-tier MP4 records (e.g. ["Auto","720p"]) or legacy 4-tier defaults to include full 144p..ceiling ladder
            if (useVirtualMultiBitrateHls || streamType === 'MP4' || heights.length === 1 || isOldFourTierDefault) {
              return buildLadderUpTo(Math.max(...heights));
            }

            return Array.from(
              new Set([
                'Auto',
                ...heights.sort((a, b) => b - a).map((h) => `${h}p`),
              ])
            );
          }
        } catch {
          // fallback below
        }
        return buildLadderUpTo(1080);
      })();

      return {
        ok: true,
        status: 200,
        data: {
        lesson: {
          id: lesson.id,
          title: lesson.title,
          description: lesson.description,
          durationSec: effectiveLessonDurationSec,
          isDemo: lesson.isDemo,
          allowDownload: Boolean(isCleanHardwareApp && hasFullCourseAccess && lesson.allowDownload),
          courseId: lesson.chapter.course.id,
          courseSlug: lesson.chapter.course.slug,
          courseTitle: lesson.chapter.course.title,
          chapterId: lesson.chapter.id,
          chapterTitle: lesson.chapter.title,
          teacherProfileId: lessonTeacherRow?.id || null,
          teacher: lessonTeacherRow
            ? {
                id: lessonTeacherRow.id,
                name: lessonTeacherRow.name,
                title: lessonTeacherRow.subtitle || 'Instructor',
                avatarUrl: lessonTeacherRow.avatarUrl
                  ? toEdgeCachedMediaUrl(lessonTeacherRow.avatarUrl)
                  : null,
                slug: lessonTeacherRow.slug,
              }
            : null,
          thumbnailUrl: lesson.thumbnailUrl
            ? toEdgeCachedMediaUrl(lesson.thumbnailUrl)
            : courseThumb,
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
          // On Web browsers, `bsaHash` & `proofSeed` are NEVER exposed to `window` JS:
          // they are ECDH-sealed exclusively for the Service Worker's non-extractable private key (`swEnvelope`).
          bsaHash: nativeClient ? ticket.bsaHash : '',
          proofSeed: nativeClient ? ticket.proofSeed : '',
          ...(nativeClient
            ? {
                ...(nativeDirectDeliveryMode ? { directDeliveryMode: nativeDirectDeliveryMode } : {}),
                ...(nativeDirectStreamUrl ? { directStreamUrl: nativeDirectStreamUrl } : {}),
                ...(nativeDirectGatewayPath ? { directGatewayPath: nativeDirectGatewayPath } : {}),
              }
            : {
                swEnvelope: sealSwEnclaveEnvelope(body.swEcdhPubHex!, {
                  bsaHash: ticket.bsaHash,
                  proofSeed: ticket.proofSeed,
                  streamType: ticket.streamType,
                  rootHash: preUnlockedRootHash,
                  unlockSalt: preUnlockedSalt,
                  fileSize: ticket.fileSizeBytes || 0,
                  mimeType: ticket.mimeType || 'video/mp4',
                  serverTimeMs: Date.now(),
                }),
              }),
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
        paidPriceCents,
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
        },
      };
}

router.get('/dev-boot', (req, res) => {
  const reqHost = String(req.get('host') || '').toLowerCase();
  if (
    env.nodeEnv === 'production' ||
    (!reqHost.startsWith('localhost') && !reqHost.startsWith('127.0.0.1'))
  ) {
    return res.status(404).end();
  }
  res.setHeader('Cache-Control', 'no-store');
  return res.json({ bootToken: issueHtmlBootToken(req) });
});

/**
 * Step 1 (Native Android App ONLY): Authorize lesson & issue an opaque BSA unlock hash.
 * Web browsers are 100% barred from this URL (Web uses headerless binary `op: 'A'` over `/api/courses/telemetry`).
 */
router.post(
  '/lessons/:lessonId/authorize',
  playbackRateLimiter,
  antiBotStreamGuard,
  optionalAuth,
  async (req: AuthRequest, res, next) => {
    try {
      if (!isNativeAndroidClient(req)) {
        triggerViewerPenaltyLock(req, req.user?.sub);
        return res.status(403).json({
          code: 'WEB_LEGACY_AUTHORIZE_DISABLED',
          error: 'Direct web video authorization endpoint is permanently disabled.',
        });
      }
      const result = await executeLessonAuthorizationCore(
        req,
        res,
        String(req.params.lessonId),
        req.body,
        true
      );
      if (!result.ok) {
        return res.status(result.status).json({
          ...(result.code ? { code: result.code } : {}),
          error: result.error,
        });
      }
      return res.json(result.data);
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
    if (!isNativeAndroidClient(req)) {
      revokeBsaTicketFromRequest(req);
      return res.status(403).json({
        code: 'LEGACY_WEB_GATEWAY_DISABLED',
        error: 'Direct web stream unlock is permanently disabled.',
      });
    }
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
    const isTicketVirtualHls =
      ticket.streamType === 'HLS' &&
      !ticket.sourceTarget.toLowerCase().endsWith('.m3u8') &&
      isFfmpegAvailable();
    let resolvedUpstream = isTicketVirtualHls
      ? makeVirtualMasterUrl(ticket.lessonId)
      : ticket.sourceTarget;

    if (!isTicketVirtualHls && ticket.sourceMode === 'R2' && isR2Configured) {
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
        7200_000,
        !isTicketVirtualHls && ticket.sourceMode === 'R2' ? ticket.sourceTarget : undefined
      );
      gatewayPath = `/api/video/bsa/m/${manifestHash}`;
    } else {
      const chunkHash = registerOpaqueResource(ticket.ticketId, resolvedUpstream, 'CHUNK', 7200_000);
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

    // Verified Official Native Android APK (`X-Learnix-Native-Sig`) streams MP4 directly from Cloudflare R2 Edge
    if (
      isNativeAndroidClient(req) &&
      Boolean(req.headers['x-learnix-native-sig']) &&
      ticket.streamType === 'MP4' &&
      /^https?:\/\//i.test(resolvedUpstream)
    ) {
      return res.json({
        deliveryMode: 'CDN_EDGE',
        cdnStreamUrl: resolvedUpstream,
        gatewayPath,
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
    if (!isNativeAndroidClient(req)) {
      revokeBsaTicketFromRequest(req);
      return res.status(403).json({
        code: 'LEGACY_WEB_GATEWAY_DISABLED',
        error: 'Direct web manifest gateway is permanently disabled.',
      });
    }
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

    if (isVirtualHlsUrl(entry.targetUrl)) {
      const virtualManifest = await buildVirtualHlsManifest(entry.targetUrl, ticket);
      if (!virtualManifest) {
        return res.status(404).json({ error: 'Stream manifest not found' });
      }
      manifestText = virtualManifest;
      baseUrl = entry.targetUrl;
    } else if (ticket.sourceMode === 'LOCAL' && !entry.targetUrl.startsWith('http')) {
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
      // Web browsers ALWAYS receive AES-256-CTR + HMAC-SHA256 encrypted DRM envelope (never plaintext .m3u8)
      if (!isNativeAndroidClient(req) || String(req.headers['x-learnix-drm'] || '').toLowerCase() === 'lxdrm1') {
        res.setHeader('Content-Type', 'application/octet-stream');
        return res.send(sealDrmEnvelope(ticket.proofSeed, finalR2Manifest));
      }
      res.setHeader('Content-Type', 'application/vnd.apple.mpegurl; charset=utf-8');
      return res.send(finalR2Manifest);
    }

    const rewritten = rewriteHlsManifest(manifestText, baseUrl, ticket.ticketId);
    if (!isNativeAndroidClient(req) || String(req.headers['x-learnix-drm'] || '').toLowerCase() === 'lxdrm1') {
      res.setHeader('Content-Type', 'application/octet-stream');
      return res.send(sealDrmEnvelope(ticket.proofSeed, rewritten));
    }
    res.setHeader('Content-Type', 'application/vnd.apple.mpegurl; charset=utf-8');
    return res.send(rewritten);
  } catch (err) {
    console.error('[BSA Manifest Error]', err);
    return res.status(502).json({ error: 'Stream manifest temporarily unavailable' });
  }
});

/**
 * Step 3B: Opaque Media Chunk / AES Key Gateway.
 * - 100% enforces single-use cryptographic HMAC-SHA256 proof headers (`X-Learnix-Ts`, `X-Learnix-Nonce`, `X-Learnix-Proof`).
 *   Even with valid cookies (`__lx_bsa` + `__lx_at`), any URL copied to a browser tab, IDM, curl, or yt-dlp returns 403.
 * - For all Web browser requests, caps byte ranges to <= 2 MB and encrypts the response body on the fly
 *   with `LXSEG1` per-nonce AES-256-CTR (`Content-Type: application/octet-stream`), making packet dumps unplayable ciphertext.
 */
router.get('/bsa/c/:hash', bsaChunkRateLimiter, antiBotStreamGuard, async (req, res) => {
  try {
    if (!isNativeAndroidClient(req)) {
      revokeBsaTicketFromRequest(req);
      return res.status(403).json({
        code: 'LEGACY_WEB_GATEWAY_DISABLED',
        error: 'Direct web media chunk gateway is permanently disabled.',
      });
    }
    const chunkHash = String(req.params.hash);
    const entry = resolveOpaqueResource(chunkHash);
    if (!entry || (entry.kind !== 'CHUNK' && entry.kind !== 'KEY')) {
      return res.status(403).json({ error: 'Invalid or expired media chunk hash' });
    }

    // Zero-exception cryptographic proof verification (cookie-only replay is permanently impossible)
    const check = validateBsaTicketForRequest(req, entry.ticketId, true);
    if (!check.ok) {
      return res.status(check.status).json({ error: check.reason });
    }

    const { ticket } = check;
    const isNativeApp = isNativeAndroidClient(req);
    const reqNonce = String(req.headers['x-learnix-nonce'] || '');

    if (isVirtualDownloadUrl(entry.targetUrl)) {
      return streamAndCacheQualityDownloadMp4(req, res, entry.targetUrl, ticket);
    }

    if (isVirtualHlsUrl(entry.targetUrl)) {
      const segPath = await getOrTranscodeVirtualHlsSegment(entry.targetUrl, ticket);
      if (!segPath || !fs.existsSync(segPath)) {
        return res.status(502).json({ error: 'Quality segment unavailable' });
      }
      const stat = fs.statSync(segPath);
      if (req.headers.range) {
        const parts = String(req.headers.range).replace(/bytes=/i, '').split('-');
        const start = Math.max(0, parseInt(parts[0], 10) || 0);
        const end = parts[1] ? Math.min(stat.size - 1, parseInt(parts[1], 10)) : stat.size - 1;
        const chunkLen = Math.max(0, end - start + 1);
        res.writeHead(206, {
          'Content-Range': `bytes ${start}-${end}/${stat.size}`,
          'Accept-Ranges': 'bytes',
          'Content-Length': chunkLen,
          'Content-Type': 'video/mp2t',
          'Cache-Control': 'no-store, no-cache, private',
        });
        return fs.createReadStream(segPath, { start, end }).pipe(res);
      }
      res.writeHead(200, {
        'Accept-Ranges': 'bytes',
        'Content-Length': stat.size,
        'Content-Type': 'video/mp2t',
        'Cache-Control': 'no-store, no-cache, private',
      });
      return fs.createReadStream(segPath).pipe(res);
    }

    // Local file storage path
    if (ticket.sourceMode === 'LOCAL' && !entry.targetUrl.startsWith('http')) {
      const localFile = path.join(env.localStorageDir, entry.targetUrl);
      if (!fs.existsSync(localFile)) {
        return res.status(404).json({ error: 'Media chunk not found' });
      }
      const stat = fs.statSync(localFile);
      if (isNativeApp && ticket.allowOfflineBulk && !req.headers.range) {
        res.writeHead(200, {
          'Accept-Ranges': 'bytes',
          'Content-Length': stat.size,
          'Content-Type': ticket.mimeType || 'video/mp4',
          'Cache-Control': 'no-store, no-cache, private',
        });
        return fs.createReadStream(localFile).pipe(res);
      }

      const maxChunk =
        isNativeApp && ticket.allowOfflineBulk ? 32 * 1024 * 1024 : MAX_WEB_STREAM_CHUNK_BYTES;
      const range = req.headers.range || `bytes=0-${Math.min(maxChunk - 1, stat.size - 1)}`;
      const parts = range.replace(/bytes=/, '').split('-');
      const start = Math.max(0, parseInt(parts[0], 10) || 0);
      const requestedEnd = parts[1] ? parseInt(parts[1], 10) : start + maxChunk - 1;
      const end = Math.min(stat.size - 1, start + maxChunk - 1, requestedEnd);
      const chunkSize = end - start + 1;

      if (!isNativeApp) {
        const { cipher, ivHex } = createLxSeg1StreamCipher(ticket.proofSeed, chunkHash, reqNonce);
        res.writeHead(200, {
          'Content-Type': 'application/octet-stream',
          'Content-Disposition': 'inline; filename="chunk.bin"',
          'Content-Length': chunkSize,
          'Cache-Control': 'no-store, no-cache, must-revalidate, private',
          'X-Lx-Seg-Mode': 'LXSEG1',
          'X-Lx-Seg-Iv': ivHex,
          'X-Lx-Range': `bytes ${start}-${end}/${stat.size}`,
          'X-Lx-Mime': ticket.mimeType || 'video/mp4',
        });
        return fs.createReadStream(localFile, { start, end }).pipe(cipher).pipe(res);
      }

      res.writeHead(206, {
        'Content-Range': `bytes ${start}-${end}/${stat.size}`,
        'Accept-Ranges': 'bytes',
        'Content-Length': chunkSize,
        'Content-Type': ticket.mimeType || 'video/mp4',
        'Cache-Control': 'no-store, no-cache, private',
      });
      return fs.createReadStream(localFile, { start, end }).pipe(res);
    }

    // Proxy upstream R2 / external segment or MP4 byte-range
    const upstreamHeaders: Record<string, string> = {
      'User-Agent': 'Learnix-BSA-Gateway/1.0',
    };

    if (!isNativeApp && (ticket.streamType === 'MP4' || Boolean(req.headers.range))) {
      // Strictly cap Web MP4 / range fetches to <= 2 MB so full-file ripping is impossible
      const rawRange = String(req.headers.range || `bytes=0-${MAX_WEB_STREAM_CHUNK_BYTES - 1}`);
      const m = /^bytes=(\d+)-(\d*)$/i.exec(rawRange.trim());
      const start = m ? Math.max(0, parseInt(m[1], 10) || 0) : 0;
      const reqEnd = m && m[2] ? parseInt(m[2], 10) : start + MAX_WEB_STREAM_CHUNK_BYTES - 1;
      const cappedEnd = Math.min(reqEnd, start + MAX_WEB_STREAM_CHUNK_BYTES - 1);
      upstreamHeaders.Range = `bytes=${start}-${cappedEnd}`;
    } else if (req.headers.range) {
      upstreamHeaders.Range = String(req.headers.range);
    }

    const upstream = await fetch(entry.targetUrl, { headers: upstreamHeaders });
    if (!upstream.ok && upstream.status !== 206) {
      return res.status(502).json({ error: 'Upstream segment unavailable' });
    }

    const ct = upstream.headers.get('content-type') || ticket.mimeType || 'video/mp4';
    const cl = upstream.headers.get('content-length');
    const cr = upstream.headers.get('content-range');

    if (!isNativeApp) {
      const { cipher, ivHex } = createLxSeg1StreamCipher(ticket.proofSeed, chunkHash, reqNonce);
      res.status(200);
      res.setHeader('Content-Type', 'application/octet-stream');
      res.setHeader('Content-Disposition', 'inline; filename="chunk.bin"');
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
      res.setHeader('X-Lx-Seg-Mode', 'LXSEG1');
      res.setHeader('X-Lx-Seg-Iv', ivHex);
      res.setHeader('X-Lx-Mime', ct);
      if (cl) res.setHeader('Content-Length', cl);
      if (cr) res.setHeader('X-Lx-Range', cr);

      if (!upstream.body) return res.end();
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      return Readable.fromWeb(upstream.body as any).pipe(cipher).pipe(res);
    }

    res.status(upstream.status);
    res.setHeader('Content-Type', ct);
    res.setHeader('Accept-Ranges', 'bytes');
    if (cl) res.setHeader('Content-Length', cl);
    if (cr) res.setHeader('Content-Range', cr);

    if (!upstream.body) return res.end();
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    return Readable.fromWeb(upstream.body as any).pipe(res);
  } catch (err) {
    console.error('[BSA Chunk Error]', err);
    if (!res.headersSent) {
      return res.status(502).json({ error: 'Media segment temporarily unavailable' });
    }
    return res.end();
  }
});

/**
 * Headerless Encrypted Binary Web Media Enclave Transport (`POST /api/courses/telemetry`)
 * - Request & Response are pure `application/octet-stream` binary frames (`LXR1` / `LXP1`).
 * - Emits ZERO `X-Lx-*`, `Content-Range`, `video/*`, or `.mp4`/`.m3u8` URL/header signatures,
 *   making `chrome.webRequest` video-capture extensions completely blind (`0` videos detected).
 * - Requires single-use unlock handshake + rotating `sessionSecret` + RAM-only SW ECDSA signature.
 */
export async function handleEncryptedVideoTelemetry(req: Request, res: Response) {
  try {
    const vpnCheck = detectVpnOrProxyRequest(req);
    if (vpnCheck.blocked) {
      return res.status(403).end();
    }

    const payload = parseLxr1BinaryRequest(req.body);
    if (!payload) {
      revokeBsaTicketFromRequest(req);
      return res.status(403).end();
    }

    // 0. Binary Encrypted Web Lesson Authorization (`op === 'A'` -> `LXA1` ECDH+AES-GCM binary response)
    // Eliminates `/api/video/lessons/:lessonId/authorize` from Web completely (`chrome.webRequest` sees 0 lesson URLs).
    if (payload.op === 'A') {
      const authReq = req as AuthRequest;
      await resolveOptionalUserFromRequest(authReq);

      if (isViewerPenaltyLocked(req, authReq.user?.sub)) {
        return res.status(403).end();
      }

      const sendLxa1Json = (obj: Record<string, unknown>) => {
        const sealed = sealLxa1BinaryResponse(
          payload.epk,
          Buffer.from(JSON.stringify(obj), 'utf8')
        );
        res.status(200);
        res.setHeader('Content-Type', 'application/octet-stream');
        res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
        res.setHeader('Content-Length', String(sealed.length));
        return res.end(sealed);
      };

      const bootCheck = verifyAndBindBootAttestation(req, {
        bootToken: payload.bt,
        lessonId: payload.lid,
        deviceId: payload.did,
        swPortPubHex: payload.ppk,
        authTs: payload.ats,
        authNonce: payload.an,
        tabPubSpkiB64: payload.tpk,
        tabSigB64: payload.tsg,
        userId: authReq.user?.sub,
      });
      if (!bootCheck.ok) {
        return sendLxa1Json({ ok: false, status: 403, error: bootCheck.reason });
      }

      const authRateCheck = checkAndRecordViewerAuthorizeRate(
        req,
        authReq.user?.sub || '',
        payload.lid
      );
      if (!authRateCheck.ok) {
        return sendLxa1Json({ ok: false, status: 403, error: authRateCheck.reason });
      }

      const coreRes = await executeLessonAuthorizationCore(
        authReq,
        res,
        payload.lid,
        {
          deviceId: payload.did,
          swEcdhPubHex: payload.epk,
          swEcdsaPubSpkiB64: payload.spk,
        },
        false
      );
      if (!coreRes.ok) {
        return sendLxa1Json({
          ok: false,
          status: coreRes.status,
          error: coreRes.error,
        });
      }
      return sendLxa1Json({
        ok: true,
        status: 200,
        authData: coreRes.data,
      });
    }

    const check = validateLxp1TelemetryRequest(req, payload);
    if (!check.ok) {
      return res.status(check.status).end();
    }

    const { ticket, entry, activeSecret } = check;

    const sendBufferFrame = (meta: { m: string; r: string | null }, plainBuf: Buffer) => {
      const { headerBuf, encryptedMetaPrefix, cipher, overheadBytes } = createLxp1ResponseCipher(
        activeSecret,
        payload.h,
        payload.n,
        meta
      );
      const encBody = Buffer.concat([cipher.update(plainBuf), cipher.final()]);
      res.status(200);
      res.setHeader('Content-Type', 'application/octet-stream');
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
      res.setHeader('Content-Length', String(overheadBytes + encBody.length));
      return res.end(Buffer.concat([headerBuf, encryptedMetaPrefix, encBody]));
    };

    // 1. Single-Use Enclave Unlock (`op === 'U'`)
    if (payload.op === 'U') {
      const isTicketVirtHls =
        ticket.streamType === 'HLS' &&
        !ticket.sourceTarget.toLowerCase().endsWith('.m3u8') &&
        isFfmpegAvailable();
      let resolvedUpstream = isTicketVirtHls
        ? makeVirtualMasterUrl(ticket.lessonId)
        : ticket.sourceTarget;
      if (!isTicketVirtHls && ticket.sourceMode === 'R2' && isR2Configured) {
        const internalEdge =
          isCdnEdgeConfigured && !isSecondaryPoolKey(ticket.sourceTarget)
            ? buildSignedCdnStreamUrl(ticket.sourceTarget)
            : null;
        if (internalEdge) {
          resolvedUpstream = internalEdge.url;
        } else {
          const signed = await createPresignedPlaybackUrl(ticket.sourceTarget, 3600);
          if (!signed) return res.status(503).end();
          resolvedUpstream = signed;
        }
      }

      const rootHash =
        ticket.streamType === 'HLS'
          ? registerOpaqueResource(
              ticket.ticketId,
              resolvedUpstream,
              'MANIFEST',
              7200_000,
              !isTicketVirtHls && ticket.sourceMode === 'R2' ? ticket.sourceTarget : undefined
            )
          : registerOpaqueResource(ticket.ticketId, resolvedUpstream, 'CHUNK', 7200_000);

      const { unlockSalt } = activateSingleUseWebSessionSecret(ticket);
      const bodyJson = JSON.stringify({
        rootHash,
        streamType: ticket.streamType,
        unlockSalt,
        fileSize: ticket.fileSizeBytes || 0,
        mimeType: ticket.mimeType || 'video/mp4',
      });
      return sendBufferFrame({ m: 'application/octet-stream', r: null }, Buffer.from(bodyJson, 'utf8'));
    }

    // 2. Opaque HLS Manifest Fetch (`op === 'M'`)
    if (payload.op === 'M' && entry) {
      let manifestText = '';
      let baseUrl = entry.targetUrl;

      if (isVirtualHlsUrl(entry.targetUrl)) {
        const virtualManifest = await buildVirtualHlsManifest(entry.targetUrl, ticket);
        if (!virtualManifest) return res.status(404).end();
        manifestText = virtualManifest;
        baseUrl = entry.targetUrl;
      } else if (ticket.sourceMode === 'LOCAL' && !entry.targetUrl.startsWith('http')) {
        const localFile = path.join(env.localStorageDir, entry.targetUrl);
        if (!fs.existsSync(localFile)) return res.status(404).end();
        manifestText = fs.readFileSync(localFile, 'utf8');
        baseUrl = `file://${localFile}`;
      } else {
        const upstream = await fetch(entry.targetUrl, {
          headers: { 'User-Agent': 'Learnix-BSA-Gateway/1.0' },
        });
        if (!upstream.ok) return res.status(502).end();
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

        const registerR2Node = async (
          uri: string,
          forceKind?: 'MANIFEST' | 'CHUNK' | 'KEY'
        ): Promise<string> => {
          if (/^https?:\/\//i.test(uri)) {
            const isSub = uri.split('?')[0].toLowerCase().endsWith('.m3u8');
            const kind = forceKind || (isSub ? 'MANIFEST' : 'CHUNK');
            const h = registerOpaqueResource(ticket.ticketId, uri, kind, 7200_000);
            return kind === 'MANIFEST' ? `lxm://${h}` : `lxc://${h}`;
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
          return kind === 'MANIFEST' ? `lxm://${h}` : `lxc://${h}`;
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
                const route = await registerR2Node(origUri, kind);
                updatedLine = updatedLine.replace(`URI="${origUri}"`, `URI="${route}"`);
              }
              outLines.push(updatedLine);
            } else {
              outLines.push(rawLine);
            }
            continue;
          }
          outLines.push(await registerR2Node(trimmed));
        }

        return sendBufferFrame(
          { m: 'application/octet-stream', r: null },
          Buffer.from(outLines.join('\n'), 'utf8')
        );
      }

      const rewritten = rewriteHlsManifest(manifestText, baseUrl, ticket.ticketId)
        .replace(/\/api\/video\/bsa\/m\//g, 'lxm://')
        .replace(/\/api\/video\/bsa\/c\//g, 'lxc://');
      return sendBufferFrame(
        { m: 'application/octet-stream', r: null },
        Buffer.from(rewritten, 'utf8')
      );
    }

    // 3. Opaque <= 2 MB Media Chunk / AES Key Streaming Pipe (`op === 'C'`)
    if (payload.op === 'C' && entry) {
      if (ticket.streamType === 'HLS' && entry.kind === 'CHUNK') {
        const hlsCheck = recordAndEnforceWebHlsSegment(ticket);
        if (!hlsCheck.ok) {
          return res.status(403).end();
        }
      }

      if (isVirtualHlsUrl(entry.targetUrl)) {
        const segPath = await getOrTranscodeVirtualHlsSegment(entry.targetUrl, ticket);
        if (!segPath || !fs.existsSync(segPath)) {
          return res.status(502).end();
        }
        const segBuf = await fs.promises.readFile(segPath);
        const budgetCheck = recordAndEnforceWebStreamBytes(ticket, 0, segBuf.length);
        if (!budgetCheck.ok) {
          return res.status(403).end();
        }
        return sendBufferFrame({ m: 'video/mp2t', r: null }, segBuf);
      }

      if (ticket.sourceMode === 'LOCAL' && !entry.targetUrl.startsWith('http')) {
        const localFile = path.join(env.localStorageDir, entry.targetUrl);
        if (!fs.existsSync(localFile)) return res.status(404).end();
        const stat = fs.statSync(localFile);
        const rawRange = payload.r || `bytes=0-${Math.min(MAX_WEB_STREAM_CHUNK_BYTES - 1, stat.size - 1)}`;
        const parts = rawRange.replace(/bytes=/i, '').split('-');
        const start = Math.max(0, parseInt(parts[0], 10) || 0);
        const reqEnd = parts[1] ? parseInt(parts[1], 10) : start + MAX_WEB_STREAM_CHUNK_BYTES - 1;
        const end = Math.min(stat.size - 1, start + MAX_WEB_STREAM_CHUNK_BYTES - 1, reqEnd);
        const chunkSize = end - start + 1;

        const budgetCheck = recordAndEnforceWebStreamBytes(ticket, start, chunkSize);
        if (!budgetCheck.ok) {
          return res.status(403).end();
        }

        const { headerBuf, encryptedMetaPrefix, cipher, overheadBytes } = createLxp1ResponseCipher(
          activeSecret,
          payload.h,
          payload.n,
          {
            m: ticket.mimeType || 'video/mp4',
            r: `bytes ${start}-${end}/${stat.size}`,
          }
        );

        res.writeHead(200, {
          'Content-Type': 'application/octet-stream',
          'Content-Length': overheadBytes + chunkSize,
          'Cache-Control': 'no-store, no-cache, must-revalidate, private',
        });
        res.write(headerBuf);
        res.write(encryptedMetaPrefix);
        return fs.createReadStream(localFile, { start, end }).pipe(cipher).pipe(res);
      }

      const upstreamHeaders: Record<string, string> = {
        'User-Agent': 'Learnix-BSA-Gateway/1.0',
      };
      let parsedStart = 0;
      if (ticket.streamType === 'MP4' || Boolean(payload.r)) {
        const rawRange = payload.r || `bytes=0-${MAX_WEB_STREAM_CHUNK_BYTES - 1}`;
        const m = /^bytes=(\d+)-(\d*)$/i.exec(rawRange.trim());
        parsedStart = m ? Math.max(0, parseInt(m[1], 10) || 0) : 0;
        const reqEnd = m && m[2] ? parseInt(m[2], 10) : parsedStart + MAX_WEB_STREAM_CHUNK_BYTES - 1;
        const cappedEnd = Math.min(reqEnd, parsedStart + MAX_WEB_STREAM_CHUNK_BYTES - 1);
        upstreamHeaders.Range = `bytes=${parsedStart}-${cappedEnd}`;
      }

      // Pre-flight MP4 cold-start header law check BEFORE touching upstream storage
      if (ticket.streamType === 'MP4' && ticket.bytesServedTotal === 0 && parsedStart > 0) {
        recordAndEnforceWebStreamBytes(ticket, parsedStart, 1);
        return res.status(403).end();
      }

      const upstream = await fetch(entry.targetUrl, { headers: upstreamHeaders });
      if (!upstream.ok && upstream.status !== 206) {
        return res.status(502).end();
      }

      const ct = upstream.headers.get('content-type') || ticket.mimeType || 'video/mp4';
      const cl = upstream.headers.get('content-length');
      const cr = upstream.headers.get('content-range');

      if (!ticket.fileSizeBytes && cr) {
        const totalMatch = /\/(\d+)\s*$/.exec(cr);
        if (totalMatch) {
          ticket.fileSizeBytes = Math.max(0, parseInt(totalMatch[1], 10) || 0);
        }
      }
      const estimatedChunkBytes =
        cl && /^\d+$/.test(cl) ? Math.max(1, Number(cl)) : MAX_WEB_STREAM_CHUNK_BYTES;
      const budgetCheck = recordAndEnforceWebStreamBytes(ticket, parsedStart, estimatedChunkBytes);
      if (!budgetCheck.ok) {
        try {
          await upstream.body?.cancel();
        } catch {
          // ignore
        }
        return res.status(403).end();
      }

      const { headerBuf, encryptedMetaPrefix, cipher, overheadBytes } = createLxp1ResponseCipher(
        activeSecret,
        payload.h,
        payload.n,
        { m: ct, r: cr || null }
      );

      res.status(200);
      res.setHeader('Content-Type', 'application/octet-stream');
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
      if (cl && /^\d+$/.test(cl)) {
        res.setHeader('Content-Length', String(overheadBytes + Number(cl)));
      }
      res.write(headerBuf);
      res.write(encryptedMetaPrefix);

      if (!upstream.body) {
        res.write(cipher.final());
        return res.end();
      }
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      return Readable.fromWeb(upstream.body as any).pipe(cipher).pipe(res);
    }

    return res.status(403).end();
  } catch (err) {
    console.error('[Web Enclave Telemetry Error]', err);
    if (!res.headersSent) {
      return res.status(502).end();
    }
    return res.end();
  }
}

/**
 * Immediate BSA session revocation (triggered by web anti-inspect shield or logout).
 */
router.post('/bsa/revoke', async (req, res) => {
  const bsaHash = typeof req.body?.bsaHash === 'string' ? req.body.bsaHash : '';
  if (bsaHash) {
    revokeBsaTicketByHash(bsaHash);
  }
  if (req.body?.penaltyLock === true) {
    triggerViewerPenaltyLock(req);
  } else {
    revokeBsaTicketFromRequest(req);
  }
  res.clearCookie(BSA_COOKIE_NAME, getBsaCookieOptions(req, 0));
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
 * Single-use Hardware Keystore / TEE Chip Attestation Challenge (Android Native App ONLY).
 * Web browsers, Capacitor WebViews, and non-APK sessions are strictly rejected with 403.
 */
router.post('/hardware/challenge', requireAuth, async (req: AuthRequest, res, next) => {
  try {
    if (!isNativeAndroidClient(req) || req.user?.platform !== 'APK') {
      return res.status(403).json({
        code: 'HARDWARE_VERIFICATION_REQUIRED',
        error: 'Offline downloads are disabled outside the hardware-verified Learnix Android app.',
      });
    }
    const { lessonId } = z
      .object({
        lessonId: z.string().min(2).max(120),
        deviceId: z.string().max(120).optional(),
      })
      .parse(req.body || {});

    const access = await checkLessonAccess(lessonId, req.user);
    const hasRealEnrollment = req.user.role === 'ADMIN' || access.reason === 'ENROLLED';
    if (!access.allowed || !access.lesson || !hasRealEnrollment) {
      return res.status(403).json({
        code: 'COURSE_ENROLLMENT_REQUIRED',
        error: 'Offline downloads are only enabled for enrolled courses.',
      });
    }

    const [challenge, piCfg] = await Promise.all([
      Promise.resolve(
        issueChipTrialChallenge(
          req.user.sub,
          req.user.deviceKeyHash,
          `VIDEO_DOWNLOAD:${lessonId}`
        )
      ),
      getPlayIntegrityConfig(),
    ]);
    return res.json({
      ...challenge,
      ...(piCfg.cloudProjectNumber ? { cloudProjectNumber: piCfg.cloudProjectNumber } : {}),
    });
  } catch (err) {
    next(err);
  }
});

/**
 * Legacy web/capacitor offline-license endpoint permanently disabled.
 * Only `/lessons/:lessonId/native-download` with full TEE/StrongBox Google Hardware Root X.509 Attestation
 * and C++ `LXCHIP1` chip envelope verification is permitted.
 */
router.post('/lessons/:lessonId/offline-license', requireAuth, async (_req: AuthRequest, res) => {
  return res.status(403).json({
    code: 'HARDWARE_NATIVE_VAULT_REQUIRED',
    error: 'Offline downloads are exclusively enabled inside the official hardware-verified Learnix Android app.',
  });
});

/**
 * Native Android App Hardware-Verified Encrypted Offline Download Endpoint.
 * Enforces ALL of the following server-side (impossible to bypass via client modification or header spoofing):
 * 1. Official `android-native` APK session (`req.user.platform === 'APK'`) + valid C++ `LXREQ2` seal
 * 2. Real paid/active Course Enrollment (`access.reason === 'ENROLLED'` or `ADMIN` — demo/guest downloads blocked)
 * 3. Single-use 90s server challenge signed inside physical TEE/StrongBox Hardware Keystore
 * 4. X.509 Certificate Chain pinned to Official Google Hardware Attestation Root CA:
 *    - `RootOfTrust`: `deviceLocked === true` & `verifiedBootState === 0 (Verified)` (blocks Root & unlocked bootloaders)
 *    - `AttestationApplicationId`: `com.learnix.app` + official release cert SHA-256 (blocks Mod APKs & SignatureKiller)
 * 5. Never leaks raw R2/CDN URLs — issues an opaque session-bound BSA stream gateway path + `proofSeed`.
 */
router.post('/lessons/:lessonId/native-download', requireAuth, async (req: AuthRequest, res, next) => {
  try {
    if (!isNativeAndroidClient(req) || req.user?.platform !== 'APK') {
      return res.status(403).json({
        code: 'HARDWARE_VERIFICATION_REQUIRED',
        error: 'Video downloads are only available in the official Learnix Android app.',
      });
    }

    const dlVpnCheck = detectVpnOrProxyRequest(req, req.nativeIntegrityState);
    if (dlVpnCheck.blocked) {
      return res.status(403).json({
        code: 'VPN_PROXY_BLOCKED',
        error: dlVpnCheck.reason,
      });
    }

    const lessonIdParam = String(req.params.lessonId);
    const { deviceId, quality, hardwareAttestation } = z
      .object({
        deviceId: z.string().min(4).max(120).optional(),
        quality: z.string().max(32).optional(),
        hardwareAttestation: z.object({
          challengeId: z.string().min(10).max(120),
          chipEnvelope: z.string().startsWith('LXCHIP1.').min(48).max(12000),
          attestPublicKeySpkiB64: z.string().min(48).max(512),
          attestSignatureB64: z.string().min(32).max(512),
          boundDeviceSignatureB64: z.string().min(32).max(512),
          attestationCertChainB64: z.array(z.string().min(64).max(16384)).min(2).max(10),
          hardwareBackedKey: z.boolean(),
          strongBoxBacked: z.boolean().optional(),
          deviceLabel: z.string().max(120).optional(),
          playIntegrityToken: z.string().max(32768).optional(),
        }),
      })
      .parse(req.body || {});

    const resolvedDeviceId =
      deviceId || `apk-${req.user.deviceKeyHash.slice(0, 24)}`;
    const selectedQuality = (quality || '720p').trim() || '720p';

    // 1. Server-side real course enrollment check (demo/unenrolled courses cannot be downloaded)
    const access = await checkLessonAccess(lessonIdParam, req.user);
    if (!access.allowed || !access.lesson) {
      return res.status(access.status).json({ error: access.reason });
    }
    const hasRealCourseEnrollment =
      req.user.role === 'ADMIN' || access.reason === 'ENROLLED';
    if (!hasRealCourseEnrollment) {
      return res.status(403).json({
        code: 'COURSE_ENROLLMENT_REQUIRED',
        error: 'Offline downloads are only enabled for enrolled courses.',
      });
    }
    if (!access.lesson.allowDownload) {
      return res.status(403).json({ error: 'Offline downloads are disabled for this lesson' });
    }

    // 2. Cryptographic TEE/StrongBox Hardware Keystore + C++ Chip Envelope Verification
    const hwCheck = await verifyAuthenticatedHardwareAction(
      req,
      req.user,
      `VIDEO_DOWNLOAD:${access.lesson.id}`,
      hardwareAttestation
    );
    if (!hwCheck.ok) {
      await prisma.videoAccessLog.create({
        data: {
          userId: req.user.sub,
          lessonId: access.lesson.id,
          deviceId: resolvedDeviceId,
          ipAddress: req.ip?.slice(0, 64),
          action: 'OFFLINE_DOWNLOAD',
          granted: false,
          reason: `${hwCheck.code}: ${hwCheck.reason}`.slice(0, 250),
        },
      });
      return res.status(hwCheck.status).json({
        code: hwCheck.code,
        error: hwCheck.reason,
      });
    }

    const asset = access.lesson.videoAsset;
    if (!asset) {
      return res.status(404).json({ error: 'Video file not available for download yet' });
    }

    const hasMp4Object = Boolean(asset.r2ObjectKey && !asset.r2ObjectKey.toLowerCase().endsWith('.m3u8'));
    const hasHlsManifest = Boolean(
      (asset.hlsManifestKey && asset.hlsManifestKey.toLowerCase().endsWith('.m3u8')) ||
        (asset.r2ObjectKey && asset.r2ObjectKey.toLowerCase().endsWith('.m3u8'))
    );
    const useHlsForQuality =
      hasHlsManifest &&
      (!hasMp4Object ||
        (asset.storageProvider === 'R2' &&
          isR2Configured &&
          isCdnEdgeConfigured &&
          !isSecondaryPoolKey(asset.hlsManifestKey || asset.r2ObjectKey)));

    const preferredKey = useHlsForQuality
      ? asset.hlsManifestKey || asset.r2ObjectKey
      : hasMp4Object
      ? asset.r2ObjectKey
      : asset.hlsManifestKey || asset.r2ObjectKey;

    if (!preferredKey) {
      return res.status(404).json({ error: 'Downloadable video source not found' });
    }

    const isHlsKey = preferredKey.toLowerCase().endsWith('.m3u8');
    const requestedHeight = parseRequestedQualityHeight(selectedQuality);
    let downloadUrl = '';
    let resolvedStreamType: 'HLS' | 'MP4' = isHlsKey ? 'HLS' : 'MP4';
    let bsaHash = '';
    let proofSeed = '';
    let resolvedDownloadBytes = Number(asset?.fileSizeBytes || 0);

    // 3. Issue opaque BSA gateway URL (NEVER expose raw R2 or CDN URLs even to authenticated devices)
    if (asset.storageProvider === 'R2' && isR2Configured) {
      const targetKey = isHlsKey && hasMp4Object && !useHlsForQuality ? asset.r2ObjectKey : preferredKey;
      const targetIsHls = targetKey.toLowerCase().endsWith('.m3u8');

      if (!targetIsHls && isFfmpegAvailable()) {
        const meta = await probeSourceMetadata({
          lessonId: access.lesson.id,
          sourceMode: 'R2',
          sourceTarget: targetKey,
          knownDurationSec: access.lesson.durationSec || 0,
          qualitiesJson: asset.qualitiesJson,
        });

        if (meta.playableByFfmpeg && requestedHeight < meta.maxTier) {
          const cachedRendition = await findCachedR2Rendition(access.lesson.id, requestedHeight);
          const dlTicket = issueBsaTicket({
            userId: req.user.sub,
            sessionId: req.user.sessionId,
            lessonId: access.lesson.id,
            deviceId: resolvedDeviceId,
            req,
            streamType: 'MP4',
            sourceMode: 'R2',
            sourceTarget: targetKey,
            mimeType: 'video/mp4',
            durationSec: meta.durationSec,
            ttlSeconds: 7200,
            allowOfflineBulk: true,
          });
          bsaHash = dlTicket.bsaHash;
          proofSeed = dlTicket.proofSeed;
          resolvedStreamType = 'MP4';

          if (cachedRendition) {
            const signedRenditionUrl = await createPresignedPlaybackUrl(cachedRendition.objectKey, 7200);
            if (signedRenditionUrl) {
              const cHash = registerOpaqueResource(dlTicket.ticketId, signedRenditionUrl, 'CHUNK', 7200_000);
              downloadUrl = `/api/video/bsa/c/${cHash}`;
              resolvedDownloadBytes = cachedRendition.fileSizeBytes;
            }
          }

          if (!downloadUrl) {
            const virtualDlUrl = makeVirtualDownloadUrl(access.lesson.id, requestedHeight);
            const qHash = registerOpaqueResource(dlTicket.ticketId, virtualDlUrl, 'CHUNK', 7200_000);
            downloadUrl = `/api/video/bsa/c/${qHash}`;
            resolvedDownloadBytes = estimateTierFileSizeBytes({
              targetHeight: requestedHeight,
              sourceMaxTier: meta.maxTier,
              sourceFileSizeBytes: Number(asset.fileSizeBytes || 0),
              durationSec: meta.durationSec,
            });
          }
        }
      }

      if (!downloadUrl) {
        let internalUpstream: string | null = null;
        if (targetIsHls && isCdnEdgeConfigured && !isSecondaryPoolKey(targetKey)) {
          internalUpstream = buildSignedCdnStreamUrl(targetKey, 7200)?.url || null;
        }
        if (!internalUpstream) {
          internalUpstream = await createPresignedPlaybackUrl(targetKey, 7200);
        }
        if (!internalUpstream) {
          return res.status(503).json({ error: 'Storage temporarily unavailable. Please try again.' });
        }

        const dlTicket = issueBsaTicket({
          userId: req.user.sub,
          sessionId: req.user.sessionId,
          lessonId: access.lesson.id,
          deviceId: resolvedDeviceId,
          req,
          streamType: targetIsHls ? 'HLS' : 'MP4',
          sourceMode: 'R2',
          sourceTarget: targetKey,
          mimeType: targetIsHls ? 'application/vnd.apple.mpegurl' : asset.mimeType || 'video/mp4',
          ttlSeconds: 7200,
          allowOfflineBulk: true,
        });
        bsaHash = dlTicket.bsaHash;
        proofSeed = dlTicket.proofSeed;
        resolvedStreamType = targetIsHls ? 'HLS' : 'MP4';

        if (targetIsHls) {
          const mHash = registerOpaqueResource(
            dlTicket.ticketId,
            internalUpstream,
            'MANIFEST',
            7200_000,
            targetKey
          );
          downloadUrl = `/api/video/bsa/m/${mHash}`;
          resolvedDownloadBytes = estimateTierFileSizeBytes({
            targetHeight: requestedHeight,
            sourceMaxTier: 1080,
            sourceFileSizeBytes: Number(asset.fileSizeBytes || 0),
            durationSec: access.lesson.durationSec || 0,
          });
        } else {
          const cHash = registerOpaqueResource(dlTicket.ticketId, internalUpstream, 'CHUNK', 7200_000);
          downloadUrl = `/api/video/bsa/c/${cHash}`;
        }
      }
    } else if (/^https?:\/\//i.test(preferredKey)) {
      const dlTicket = issueBsaTicket({
        userId: req.user.sub,
        sessionId: req.user.sessionId,
        lessonId: access.lesson.id,
        deviceId: resolvedDeviceId,
        req,
        streamType: isHlsKey ? 'HLS' : 'MP4',
        sourceMode: 'EXTERNAL_HLS',
        sourceTarget: preferredKey,
        mimeType: isHlsKey ? 'application/vnd.apple.mpegurl' : asset.mimeType || 'video/mp4',
        ttlSeconds: 7200,
        allowOfflineBulk: true,
      });
      bsaHash = dlTicket.bsaHash;
      proofSeed = dlTicket.proofSeed;
      resolvedStreamType = isHlsKey ? 'HLS' : 'MP4';
      const rHash = registerOpaqueResource(
        dlTicket.ticketId,
        preferredKey,
        isHlsKey ? 'MANIFEST' : 'CHUNK',
        7200_000
      );
      downloadUrl = isHlsKey ? `/api/video/bsa/m/${rHash}` : `/api/video/bsa/c/${rHash}`;
    } else if (asset.storageProvider === 'LOCAL') {
      const dlTicket = issueBsaTicket({
        userId: req.user.sub,
        sessionId: req.user.sessionId,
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
    const contentKeyB64 = deriveOfflineContentKey(
      req.user.sub,
      access.lesson.id,
      `${resolvedDeviceId}:${hwCheck.hardware.chipUidHash.slice(0, 16)}`
    );
    const expiresAt = new Date(Date.now() + env.offlineLicenseTtlDays * 24 * 60 * 60 * 1000);

    const record = await prisma.offlineDownload.upsert({
      where: {
        userId_lessonId_deviceId: {
          userId: req.user.sub,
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
        userId: req.user.sub,
        lessonId: access.lesson.id,
        deviceId: resolvedDeviceId,
        ipAddress: req.ip?.slice(0, 64),
        action: 'OFFLINE_DOWNLOAD',
        granted: true,
        reason: `ANDROID_HW_${hwCheck.hardware.securityLevel}`,
      },
    });

    const thumbUrl =
      access.lesson.thumbnailUrl || access.lesson.chapter.course.thumbnailUrl || null;
    const dlPaidPriceCents = resolvePaidPriceCents(access.lesson.chapter.course);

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
      fileSizeBytes: resolvedDownloadBytes,
      enrollmentTier: access.enrollmentTier,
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
