import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import fs from 'fs';
import path from 'path';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import {
  deriveOfflineContentKey,
  encryptSecretField,
  generateOpaqueToken,
  sha256,
  signStreamToken,
  verifyStreamToken,
} from '../lib/crypto';
import { createPresignedPlaybackUrl } from '../lib/r2';
import { env, isR2Configured } from '../config/env';
import { optionalAuth, requireAuth, AuthRequest } from '../middleware/auth';

const router = Router();

const playbackRateLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 60,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many video authorization requests. Please wait a moment.' },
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
                    select: { id: true, title: true, durationSec: true, isDemo: true },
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

router.post('/lessons/:lessonId/authorize', playbackRateLimiter, optionalAuth, async (req: AuthRequest, res, next) => {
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

    const access = await checkLessonAccess(String(req.params.lessonId), req.user);

    if (access.lesson) {
      await prisma.videoAccessLog.create({
        data: {
          userId: req.user?.sub || null,
          lessonId: access.lesson.id,
          deviceId: body.deviceId,
          ipAddress: req.ip?.slice(0, 64),
          userAgent: req.headers['user-agent']?.slice(0, 255),
          action: 'STREAM_TOKEN',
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
    const streamToken = signStreamToken(
      req.user?.sub || 'guest',
      lesson.id,
      body.deviceId,
      lesson.isDemo,
      env.signedUrlTtlSeconds
    );

    let streamUrl = '';
    let streamType: 'HLS' | 'MP4' = 'HLS';

    if (asset?.storageProvider === 'R2' && isR2Configured) {
      const targetKey = asset.hlsManifestKey || asset.r2ObjectKey;
      const signed = await createPresignedPlaybackUrl(targetKey, env.signedUrlTtlSeconds);
      streamUrl = signed || '';
      streamType = targetKey.endsWith('.m3u8') ? 'HLS' : 'MP4';
    } else if (asset?.storageProvider === 'LOCAL') {
      streamUrl = `/api/video/stream/${lesson.id}?token=${encodeURIComponent(streamToken)}`;
      streamType = asset.r2ObjectKey.endsWith('.m3u8') ? 'HLS' : 'MP4';
    } else {
      // Adaptive HLS stream (external test stream or R2 CDN manifest)
      streamUrl = asset?.hlsManifestKey || 'https://test-streams.mux.dev/x36xhzz/x36xhzz.m3u8';
      streamType = 'HLS';
    }

    // Resume position & course neighbor lessons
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
      ch.lessons.map((l) => ({ ...l, chapterTitle: ch.title }))
    );
    const currentIndex = flatLessons.findIndex((l) => l.id === lesson.id);
    const prevLesson = currentIndex > 0 ? flatLessons[currentIndex - 1] : null;
    const nextLesson = currentIndex < flatLessons.length - 1 ? flatLessons[currentIndex + 1] : null;

    return res.json({
      lesson: {
        id: lesson.id,
        title: lesson.title,
        description: lesson.description,
        durationSec: lesson.durationSec,
        isDemo: lesson.isDemo,
        allowDownload: lesson.allowDownload,
        courseId: lesson.chapter.course.id,
        courseSlug: lesson.chapter.course.slug,
        courseTitle: lesson.chapter.course.title,
        chapterTitle: lesson.chapter.title,
      },
      playback: {
        streamUrl,
        streamType,
        streamToken,
        expiresInSeconds: env.signedUrlTtlSeconds,
        keyUrl: `/api/video/key/${lesson.id}?token=${encodeURIComponent(streamToken)}`,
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
              contentId: asset?.drmContentId || lesson.id,
            }
          : null,
        protectionPolicy: {
          watermarkText: req.user ? `${req.user.email} · Learnix Protected` : 'Learnix Demo Preview',
          blockScreenshotsOnNative: true,
          tokenBoundToDevice: body.deviceId,
        },
      },
      resumePositionSec,
      savedPlaybackRate,
      navigation: { prevLesson, nextLesson },
    });
  } catch (err) {
    next(err);
  }
});

router.get('/stream/:lessonId', async (req, res, next) => {
  try {
    const token = String(req.query.token || '');
    if (!token) return res.status(401).json({ error: 'Missing stream token' });

    const lessonId = String(req.params.lessonId);
    const payload = verifyStreamToken(token);
    if (payload.lessonId !== lessonId) {
      return res.status(403).json({ error: 'Stream token does not match lesson' });
    }

    const asset = await prisma.videoAsset.findUnique({ where: { lessonId } });
    if (!asset) return res.status(404).json({ error: 'Video asset not found' });

    if (asset.storageProvider === 'R2' && isR2Configured) {
      const signed = await createPresignedPlaybackUrl(asset.hlsManifestKey || asset.r2ObjectKey, 300);
      if (!signed) return res.status(503).json({ error: 'Storage temporarily unavailable' });
      return res.redirect(302, signed);
    }

    const localFile = path.join(env.localStorageDir, asset.r2ObjectKey);
    if (!fs.existsSync(localFile)) {
      return res.status(404).json({ error: 'Local video file not found' });
    }

    const stat = fs.statSync(localFile);
    const range = req.headers.range;
    const contentType = asset.mimeType || 'video/mp4';

    if (range) {
      const parts = range.replace(/bytes=/, '').split('-');
      const start = parseInt(parts[0], 10);
      const end = parts[1] ? parseInt(parts[1], 10) : stat.size - 1;
      const chunkSize = end - start + 1;
      res.writeHead(206, {
        'Content-Range': `bytes ${start}-${end}/${stat.size}`,
        'Accept-Ranges': 'bytes',
        'Content-Length': chunkSize,
        'Content-Type': contentType,
        'Cache-Control': 'private, no-store',
      });
      fs.createReadStream(localFile, { start, end }).pipe(res);
    } else {
      res.writeHead(200, {
        'Content-Length': stat.size,
        'Content-Type': contentType,
        'Cache-Control': 'private, no-store',
      });
      fs.createReadStream(localFile).pipe(res);
    }
  } catch {
    return res.status(401).json({ error: 'Invalid or expired stream token' });
  }
});

router.get('/key/:lessonId', async (req, res) => {
  try {
    const token = String(req.query.token || '');
    const lessonId = String(req.params.lessonId);
    const payload = verifyStreamToken(token);
    if (payload.lessonId !== lessonId) {
      return res.status(403).end();
    }

    const asset = await prisma.videoAsset.findUnique({ where: { lessonId } });
    if (!asset?.encryptionKeyHex) return res.status(404).end();

    res.setHeader('Content-Type', 'application/octet-stream');
    res.setHeader('Cache-Control', 'no-store, private');
    return res.send(Buffer.from(asset.encryptionKeyHex, 'hex'));
  } catch {
    return res.status(401).end();
  }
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
      'Adaptive HLS streaming and encrypted playback protection are active.',
      '',
      '00:00:13.500 --> 00:00:21.000',
      'Use playback speeds from 0.1x to 2.0x, double-tap to seek, or save encrypted offline copies.',
      '',
    ].join('\n');

    res.setHeader('Content-Type', 'text/vtt; charset=utf-8');
    res.setHeader('Access-Control-Allow-Origin', env.clientUrl);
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

    // Recalculate course enrollment progress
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
 * Issues a device-bound, time-expiring encrypted offline license for eligible lessons.
 */
router.post('/lessons/:lessonId/offline-license', requireAuth, async (req: AuthRequest, res, next) => {
  try {
    const { deviceId } = z.object({ deviceId: z.string().min(4).max(120) }).parse(req.body);
    const access = await checkLessonAccess(String(req.params.lessonId), req.user);
    if (!access.allowed || !access.lesson) {
      return res.status(access.status).json({ error: access.reason });
    }
    if (!access.lesson.allowDownload) {
      return res.status(403).json({ error: 'Offline downloads are disabled for this lesson' });
    }

    const contentKeyB64 = deriveOfflineContentKey(req.user!.sub, access.lesson.id, deviceId);
    const rawLicenseToken = generateOpaqueToken(32);
    const expiresAt = new Date(Date.now() + env.offlineLicenseTtlDays * 24 * 60 * 60 * 1000);

    const record = await prisma.offlineDownload.upsert({
      where: {
        userId_lessonId_deviceId: {
          userId: req.user!.sub,
          lessonId: access.lesson.id,
          deviceId,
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
        deviceId,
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
        deviceId,
        ipAddress: req.ip?.slice(0, 64),
        action: 'OFFLINE_LICENSE',
        granted: true,
        reason: 'OFFLINE_GRANTED',
      },
    });

    return res.status(201).json({
      downloadId: record.id,
      lessonId: access.lesson.id,
      lessonTitle: access.lesson.title,
      courseTitle: access.lesson.chapter.course.title,
      durationSec: access.lesson.durationSec,
      deviceId,
      expiresAt,
      cipher: 'AES-256-GCM',
      // Delivered over TLS only to the authorized device session for local Keystore / WebCrypto sealing
      sessionContentKeyB64: contentKeyB64,
      manifestUrl:
        access.lesson.videoAsset?.hlsManifestKey ||
        'https://test-streams.mux.dev/x36xhzz/x36xhzz.m3u8',
    });
  } catch (err) {
    next(err);
  }
});

router.get('/offline-downloads', requireAuth, async (req: AuthRequest, res, next) => {
  try {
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
