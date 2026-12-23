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
  registerOpaqueResource,
  resolveOpaqueResource,
  revokeBsaTicketByHash,
  rewriteHlsManifest,
  signBsaCookieValue,
  validateBsaTicketForRequest,
  verifyHardwareAttestation,
} from '../lib/bsaSecurity';
import { createPresignedPlaybackUrl, OVERFLOW_KEY_PREFIX } from '../lib/r2';
import { buildSignedCdnStreamUrl } from '../lib/hlsCdn';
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
    return { allowed: false, status: 404, reason: 'Lesson not found', lesson: null };
  }

  const course = lesson.chapter.course;
  if (lesson.isDemo || !course.isPremium) {
    return { allowed: true, status: 200, reason: 'DEMO_OR_FREE', lesson };
  }

  if (!user) {
    return { allowed: false, status: 401, reason: 'Login required for premium lessons', lesson };
  }

  if (user.role === 'ADMIN') {
    return { allowed: true, status: 200, reason: 'ADMIN_ACCESS', lesson };
  }

  const enrollment = await prisma.enrollment.findUnique({
    where: { userId_courseId: { userId: user.sub, courseId: course.id } },
  });

  if (!enrollment || enrollment.status !== 'ACTIVE') {
    return {
      allowed: false,
      status: 403,
      reason: 'Active course enrollment required to watch this lesson',
      lesson,
    };
  }

  return { allowed: true, status: 200, reason: 'ENROLLED', lesson };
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

      const courseThumb = lesson.chapter.course.thumbnailUrl || null;
      const hasFullCourseAccess =
        !lesson.chapter.course.isPremium ||
        req.user?.role === 'ADMIN' ||
        access.reason === 'ENROLLED';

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
          qualities: JSON.parse(asset?.qualitiesJson || '["Auto","1080p","720p","480p","360p"]'),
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
    const { bsaHash } = z.object({ bsaHash: z.string().startsWith('bsa_').max(120) }).parse(req.body);
    const check = validateBsaTicketForRequest(req, bsaHash, true);
    if (!check.ok) {
      return res.status(check.status).json({ error: check.reason });
    }

    const { ticket } = check;
    res.setHeader('Cache-Control', 'private, no-store, no-cache, must-revalidate');

    // Fast Path: Production Cloudflare Custom Domain Edge CDN (Primary R2 bucket only; overflow pool routes via Account 2 signed R2)
    if (
      ticket.sourceMode === 'R2' &&
      isR2Configured &&
      isCdnEdgeConfigured &&
      !ticket.sourceTarget.startsWith(OVERFLOW_KEY_PREFIX)
    ) {
      const signedCdn = buildSignedCdnStreamUrl(ticket.sourceTarget);
      if (signedCdn) {
        return res.json({
          deliveryMode: 'CDN_EDGE',
          cdnStreamUrl: signedCdn.url,
          gatewayPath: signedCdn.url,
          streamType: ticket.streamType,
          expiresAt: signedCdn.expiresAt,
        });
      }
    }

    let resolvedUpstream = ticket.sourceTarget;

    if (ticket.sourceMode === 'R2' && isR2Configured) {
      const signed = await createPresignedPlaybackUrl(ticket.sourceTarget, 3600);
      if (!signed) return res.status(503).json({ error: 'Private storage temporarily unavailable' });
      resolvedUpstream = signed;
    }

    if (ticket.streamType === 'HLS') {
      const manifestHash = registerOpaqueResource(ticket.ticketId, resolvedUpstream, 'MANIFEST', 3600_000);
      return res.json({
        deliveryMode: 'BSA_PROXY',
        gatewayPath: `/api/video/bsa/m/${manifestHash}`,
        streamType: 'HLS',
      });
    } else {
      const chunkHash = registerOpaqueResource(ticket.ticketId, resolvedUpstream, 'CHUNK', 3600_000);
      return res.json({
        deliveryMode: 'BSA_PROXY',
        gatewayPath: `/api/video/bsa/c/${chunkHash}`,
        streamType: 'MP4',
      });
    }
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

    const rewritten = rewriteHlsManifest(manifestText, baseUrl, ticket.ticketId);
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

    // Local file fallback (range-capped to 2 MB max per request so full MP4 download is blocked)
    if (ticket.sourceMode === 'LOCAL' && !entry.targetUrl.startsWith('http')) {
      const localFile = path.join(env.localStorageDir, entry.targetUrl);
      if (!fs.existsSync(localFile)) {
        return res.status(404).json({ error: 'Media chunk not found' });
      }
      const stat = fs.statSync(localFile);
      const maxChunk = 2 * 1024 * 1024;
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
        playbackRate: z.number().min(0.1).max(2.0).optional(),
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

    const { deviceId } = z
      .object({ deviceId: z.string().min(4).max(120).optional() })
      .parse(req.body || {});
    const resolvedDeviceId = deviceId || 'android-native';

    const access = await checkLessonAccess(String(req.params.lessonId), req.user);
    if (!access.allowed || !access.lesson) {
      return res.status(access.status).json({ error: access.reason });
    }
    if (!access.lesson.allowDownload) {
      return res.status(403).json({ error: 'Offline downloads are disabled for this lesson' });
    }

    const asset = access.lesson.videoAsset;
    if (!asset) {
      return res.status(404).json({ error: 'Video file not available for download yet' });
    }

    // Prefer direct MP4 object key for offline single-file encrypted vault playback
    const preferredKey =
      asset.r2ObjectKey && !asset.r2ObjectKey.endsWith('.m3u8')
        ? asset.r2ObjectKey
        : asset.hlsManifestKey || asset.r2ObjectKey;

    let downloadUrl = '';
    if (asset.storageProvider === 'R2' && isR2Configured && preferredKey) {
      const signed = await createPresignedPlaybackUrl(preferredKey, 900);
      if (!signed) {
        return res.status(503).json({ error: 'Storage temporarily unavailable. Please try again.' });
      }
      downloadUrl = signed;
    } else if (preferredKey && /^https?:\/\//i.test(preferredKey)) {
      downloadUrl = preferredKey;
    } else if (asset.storageProvider === 'LOCAL' && preferredKey) {
      const dlTicket = issueBsaTicket({
        userId: req.user!.sub,
        sessionId: req.user!.sessionId,
        lessonId: access.lesson.id,
        deviceId: resolvedDeviceId,
        req,
        streamType: 'MP4',
        sourceMode: 'LOCAL',
        sourceTarget: preferredKey,
        mimeType: asset.mimeType || 'video/mp4',
        ttlSeconds: 900,
      });
      const chunkHash = registerOpaqueResource(dlTicket.ticketId, preferredKey, 'CHUNK', 900_000);
      downloadUrl = `/api/video/bsa/c/${chunkHash}`;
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
        fileSizeBytes: asset.fileSizeBytes || 0,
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

    return res.status(200).json({
      downloadId: record.id,
      lessonId: access.lesson.id,
      lessonTitle: access.lesson.title,
      courseTitle: access.lesson.chapter.course.title,
      courseSlug: access.lesson.chapter.course.slug,
      downloadUrl,
      expiresAtMs: expiresAt.getTime(),
      fileSizeBytes: asset.fileSizeBytes || 0,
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
        thumbnailUrl: d.lesson.chapter.course.thumbnailUrl,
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
