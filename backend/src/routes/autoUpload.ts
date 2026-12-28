import { Router, Request, Response, NextFunction } from 'express';
import crypto from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { Readable } from 'stream';
import Busboy from 'busboy';
import multer from 'multer';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import { env, isR2Configured } from '../config/env';
import {
  cleanupOldApkReleases,
  completeMultipartUpload,
  createMultipartPartUrl,
  createPresignedUploadUrl,
  deleteStorageObject,
  encodePoolObjectKey,
  getStorageUsage,
  initiateMultipartUpload,
  invalidateStorageUsageCache,
  selectUploadPool,
  StorageQuotaExceededError,
  uploadBufferToStoragePool,
  uploadFileToStoragePool,
  uploadReadableStreamToStoragePool,
  verifyObjectExists,
} from '../lib/r2';
import {
  getAndroidReleaseConfig,
  getAndroidReleaseHistory,
  invalidateAppReleaseCache,
} from './app';
import { invalidateCatalogEdgeCache } from '../lib/edgeCache';
import {
  extractRemoteVideoMetadata,
  ingestRemoteThumbnailToR2,
} from '../lib/secureDocService';

const router = Router();

router.use((req, res, next) => {
  if (req.method !== 'GET' && req.method !== 'HEAD' && req.method !== 'OPTIONS') {
    res.on('finish', () => {
      if (res.statusCode >= 200 && res.statusCode < 300) {
        invalidateCatalogEdgeCache();
      }
    });
  }
  next();
});

const uploadTempDir = path.join(os.tmpdir(), 'learnix-auto-uploads');
fs.mkdirSync(uploadTempDir, { recursive: true });

const MAX_SINGLE_POOL_FILE_BYTES = Math.max(
  env.r2.maxStorageBytes,
  env.r2Overflow.maxStorageBytes,
  env.r2Overflow3.maxStorageBytes,
  env.r2Overflow4.maxStorageBytes,
  env.r2Overflow5.maxStorageBytes,
  env.r2Overflow6.maxStorageBytes,
  env.r2Overflow7.maxStorageBytes,
  Math.ceil(9.5 * 1024 * 1024 * 1024)
);

const diskUpload = multer({
  dest: uploadTempDir,
  limits: {
    fileSize: MAX_SINGLE_POOL_FILE_BYTES, // Allows up to full 9.5 GB per R2 pool; actual fit checked dynamically across all pools
  },
});

function withMulterFields(
  middleware: ReturnType<typeof diskUpload.fields> | ReturnType<typeof diskUpload.single>
) {
  return (req: Request, res: Response, next: NextFunction) => {
    req.setTimeout(0);
    res.setTimeout(0);
    middleware(req, res, (err: unknown) => {
      if (!err) return next();
      const filesObj = req.files as { [k: string]: Express.Multer.File[] } | Express.Multer.File[] | undefined;
      if (filesObj) cleanupTempFiles(filesObj);
      if (req.file) cleanupTempFiles([req.file]);

      if (err instanceof multer.MulterError) {
        if (err.code === 'LIMIT_FILE_SIZE') {
          return res.status(413).json({
            error:
              'File exceeds the 9.5 GB single-account Cloudflare R2 free-tier cap. Split the video or use /api/auto-upload/multipart/init.',
            code: err.code,
            maxSingleFileBytes: MAX_SINGLE_POOL_FILE_BYTES,
          });
        }
        return res.status(400).json({ error: err.message, code: err.code });
      }
      return next(err);
    });
  };
}

export function getAutoUploadSecret(): string {
  const explicit = env.videoUploadApiSecret.trim();
  if (explicit.length >= 16) {
    return explicit;
  }
  const derived = crypto
    .createHmac('sha256', env.videoSigningSecret)
    .update('learnix-auto-video-upload-secret-v1')
    .digest('hex')
    .slice(0, 44);
  return `lx_auto_${derived}`;
}

function extractIncomingSecret(req: Request): string {
  const headerSecret = String(req.headers['x-learnix-upload-secret'] || '').trim();
  if (headerSecret) return headerSecret;

  const authHeader = String(req.headers.authorization || '').trim();
  if (authHeader.toLowerCase().startsWith('bearer ')) {
    return authHeader.slice(7).trim();
  }
  return '';
}

function requireAutoUploadSecret(req: Request, res: Response, next: NextFunction): void {
  const provided = extractIncomingSecret(req);
  const expected = getAutoUploadSecret();

  if (!provided) {
    res.status(401).json({
      error: 'Missing secret API key. Pass X-Learnix-Upload-Secret header or Authorization: Bearer <secret>.',
      header: 'X-Learnix-Upload-Secret',
    });
    return;
  }

  const a = Buffer.from(provided, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    res.status(403).json({
      error: 'Invalid secret API key for Learnix Auto-Upload API.',
    });
    return;
  }

  next();
}

function slugify(input: string): string {
  return (
    input
      .toLowerCase()
      .trim()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 80) || `item-${Date.now()}`
  );
}

function parseBool(val: unknown, fallback: boolean): boolean {
  if (typeof val === 'boolean') return val;
  if (typeof val === 'number') return val !== 0;
  if (typeof val === 'string') {
    const v = val.trim().toLowerCase();
    if (v === 'true' || v === '1' || v === 'yes') return true;
    if (v === 'false' || v === '0' || v === 'no') return false;
  }
  return fallback;
}

function parseIntOr(val: unknown, fallback: number): number {
  if (typeof val === 'number' && Number.isFinite(val)) return Math.floor(val);
  if (typeof val === 'string' && val.trim() !== '') {
    const parsed = parseInt(val.trim(), 10);
    if (Number.isFinite(parsed)) return parsed;
  }
  return fallback;
}

function cleanupTempFiles(files?: Express.Multer.File[] | { [fieldname: string]: Express.Multer.File[] }): void {
  if (!files) return;
  const list = Array.isArray(files)
    ? files
    : Object.values(files).flat();
  for (const f of list) {
    if (f?.path && fs.existsSync(f.path)) {
      try {
        fs.unlinkSync(f.path);
      } catch {
        // ignore temp cleanup failure
      }
    }
  }
}

interface HierarchyInput {
  categoryId?: string;
  categorySlug?: string;
  platform?: string;
  categoryName?: string;

  courseId?: string;
  courseSlug?: string;
  courseTitle?: string;
  courseSubtitle?: string;
  courseDescription?: string;
  className?: string;
  batchName?: string;
  instructorName?: string;
  priceCents?: number;
  isPremium?: boolean;
  courseThumbnailUrl?: string;

  subjectId?: string;
  subjectName?: string;

  chapterId?: string;
  chapterTitle?: string;

  lessonId?: string;
  title: string;
  description?: string;
  topic?: string;
  lectureNumber?: number;
  durationSec?: number;
  isDemo?: boolean;
  isPublished?: boolean;
  allowDownload?: boolean;
  thumbnailUrl?: string | null;

  lectureSheetUrl?: string;
  lectureSlideUrl?: string;
  classSlideUrl?: string;
  sessionNoteUrl?: string;
  practiceSetUrl?: string;
  practiceSheetUrl?: string;
  solutionUrl?: string;
}

async function resolveOrCreateHierarchy(input: HierarchyInput) {
  // 1. Resolve or create Category / Platform
  let category = null;
  if (input.categoryId) {
    category = await prisma.category.findUnique({ where: { id: input.categoryId } });
  }
  const desiredPlatformName = (input.platform || input.categoryName || '').trim();
  if (!category && (input.categorySlug || desiredPlatformName)) {
    const targetSlug = input.categorySlug?.trim() || slugify(desiredPlatformName);
    category = await prisma.category.findFirst({
      where: {
        OR: [
          { slug: targetSlug },
          ...(desiredPlatformName
            ? [{ name: { equals: desiredPlatformName, mode: 'insensitive' as const } }]
            : []),
        ],
      },
    });
    if (!category && desiredPlatformName) {
      const catCount = await prisma.category.count();
      category = await prisma.category.create({
        data: {
          name: desiredPlatformName,
          slug: `${targetSlug}-${Date.now().toString(36).slice(-4)}`,
          sortOrder: catCount + 1,
        },
      });
    }
  }

  // 2. Resolve or create Course
  let course = null;
  if (input.courseId) {
    course = await prisma.course.findUnique({ where: { id: input.courseId } });
  }
  if (!course && input.courseSlug) {
    course = await prisma.course.findUnique({ where: { slug: input.courseSlug.trim() } });
  }
  if (!course && input.courseTitle?.trim()) {
    course = await prisma.course.findFirst({
      where: {
        title: { equals: input.courseTitle.trim(), mode: 'insensitive' },
        ...(input.className ? { className: input.className.trim() } : {}),
        ...(input.batchName ? { batchName: input.batchName.trim() } : {}),
      },
    });
  }

  if (!course) {
    if (!input.courseTitle?.trim()) {
      throw Object.assign(
        new Error(
          'Course not found. Provide an existing courseId/courseSlug, or provide courseTitle to auto-create the course.'
        ),
        { status: 400 }
      );
    }

    if (!category) {
      category =
        (await prisma.category.findFirst({ orderBy: { sortOrder: 'asc' } })) ||
        (await prisma.category.create({
          data: { name: 'Acs', slug: 'acs', sortOrder: 1 },
        }));
    }

    const baseSlug = slugify(input.courseTitle);
    const existingSlug = await prisma.course.findUnique({ where: { slug: baseSlug } });
    const finalSlug = existingSlug ? `${baseSlug}-${Date.now().toString(36)}` : baseSlug;
    const defaultThumb =
      input.courseThumbnailUrl ||
      input.thumbnailUrl ||
      '/learnix-logo-v27.png';

    course = await prisma.course.create({
      data: {
        title: input.courseTitle.trim(),
        slug: finalSlug,
        subtitle:
          input.courseSubtitle?.trim() ||
          `${input.className || 'Academic'} · ${input.batchName || 'Premium Batch'}`,
        description:
          input.courseDescription?.trim() ||
          `${input.courseTitle.trim()} structured video course on Learnix.`,
        thumbnailUrl: defaultThumb,
        coverUrl: defaultThumb,
        instructorName: input.instructorName?.trim() || 'Learnix Faculty',
        instructorTitle: desiredPlatformName || category.name || 'Senior Instructor',
        categoryId: category.id,
        className: input.className?.trim() || 'SSC',
        batchName: input.batchName?.trim() || 'SSC 27',
        priceCents: input.priceCents ?? 0,
        isPremium: input.isPremium ?? true,
        isPublished: true,
      },
    });
  }

  // 3. Resolve or create Subject inside Course
  let subjectId: string | null = input.subjectId || null;
  let subjectNameResolved: string | null = null;
  if (subjectId) {
    const sub = await prisma.courseSubject.findFirst({
      where: { id: subjectId, courseId: course.id },
    });
    if (sub) {
      subjectId = sub.id;
      subjectNameResolved = sub.name;
    } else {
      subjectId = null;
    }
  }
  if (!subjectId && input.subjectName?.trim()) {
    const existingSub = await prisma.courseSubject.findFirst({
      where: {
        courseId: course.id,
        name: { equals: input.subjectName.trim(), mode: 'insensitive' },
      },
    });
    if (existingSub) {
      subjectId = existingSub.id;
      subjectNameResolved = existingSub.name;
    } else {
      const subCount = await prisma.courseSubject.count({ where: { courseId: course.id } });
      const createdSub = await prisma.courseSubject.create({
        data: {
          courseId: course.id,
          name: input.subjectName.trim(),
          sortOrder: subCount + 1,
        },
      });
      subjectId = createdSub.id;
      subjectNameResolved = createdSub.name;
    }
  }

  // 4. Resolve or create Chapter inside Course (& Subject)
  let chapter = null;
  if (input.chapterId) {
    chapter = await prisma.chapter.findFirst({
      where: { id: input.chapterId, courseId: course.id },
    });
  }
  const desiredChapterTitle = input.chapterTitle?.trim() || 'Chapter 01';
  if (!chapter) {
    chapter = await prisma.chapter.findFirst({
      where: {
        courseId: course.id,
        ...(subjectId ? { subjectId } : {}),
        title: { equals: desiredChapterTitle, mode: 'insensitive' },
      },
    });
  }
  if (!chapter) {
    const chCount = await prisma.chapter.count({ where: { courseId: course.id } });
    chapter = await prisma.chapter.create({
      data: {
        courseId: course.id,
        subjectId,
        title: desiredChapterTitle,
        sortOrder: chCount + 1,
      },
    });
  }

  // 5. Resolve or create Lesson
  const existingLessonCount = await prisma.lesson.count({ where: { chapterId: chapter.id } });
  const resolvedLectureNo =
    input.lectureNumber && input.lectureNumber > 0
      ? input.lectureNumber
      : existingLessonCount + 1;

  let lesson = null;
  if (input.lessonId) {
    lesson = await prisma.lesson.findUnique({ where: { id: input.lessonId } });
  }

  if (lesson) {
    lesson = await prisma.lesson.update({
      where: { id: lesson.id },
      data: {
        chapterId: chapter.id,
        title: input.title.trim(),
        ...(input.description !== undefined ? { description: input.description?.trim() || null } : {}),
        ...(input.topic !== undefined ? { topic: input.topic?.trim() || null } : {}),
        lectureNumber: resolvedLectureNo,
        ...(input.thumbnailUrl !== undefined ? { thumbnailUrl: input.thumbnailUrl } : {}),
        ...(input.durationSec && input.durationSec > 0 ? { durationSec: input.durationSec } : {}),
        ...(input.isDemo !== undefined ? { isDemo: input.isDemo } : {}),
        ...(input.isPublished !== undefined ? { isPublished: input.isPublished } : {}),
        ...(input.allowDownload !== undefined ? { allowDownload: input.allowDownload } : {}),
      },
    });
  } else {
    lesson = await prisma.lesson.create({
      data: {
        chapterId: chapter.id,
        title: input.title.trim(),
        description: input.description?.trim() || null,
        topic: input.topic?.trim() || null,
        lectureNumber: resolvedLectureNo,
        thumbnailUrl: input.thumbnailUrl || course.thumbnailUrl || null,
        durationSec: input.durationSec || 0,
        isDemo: input.isDemo ?? false,
        isPublished: input.isPublished ?? true,
        allowDownload: input.allowDownload ?? true,
        sortOrder: existingLessonCount + 1,
      },
    });
  }

  // 6. Optional Lecture Materials / Slides / Practice Sheets / Notes attachment
  const noteCandidates: Array<{ title: string; topic: string; url?: string }> = [
    { title: `${lesson.title} — Class Slide`, topic: 'Class Slide', url: input.classSlideUrl },
    { title: `${lesson.title} — Lecture Slide`, topic: 'Lecture Slide', url: input.lectureSlideUrl },
    { title: `${lesson.title} — Lecture Sheet`, topic: 'Lecture sheet', url: input.lectureSheetUrl },
    { title: `${lesson.title} — Session Note`, topic: 'Session note', url: input.sessionNoteUrl },
    { title: `${lesson.title} — Practice Sheet`, topic: 'Practice Sheet', url: input.practiceSheetUrl },
    { title: `${lesson.title} — Practice Set`, topic: 'Practice set', url: input.practiceSetUrl },
    { title: `${lesson.title} — Solution`, topic: 'Solution', url: input.solutionUrl },
  ];

  const attachedNotes: string[] = [];
  for (const item of noteCandidates) {
    const cleanUrl = item.url?.trim();
    if (!cleanUrl) continue;
    const noteCount = await prisma.courseNote.count({ where: { courseId: course.id } });
    const note = await prisma.courseNote.create({
      data: {
        courseId: course.id,
        subjectId,
        chapterId: chapter.id,
        title: item.title,
        topic: item.topic,
        fileUrl: cleanUrl,
        sortOrder: noteCount + 1,
      },
    });
    attachedNotes.push(note.id);
  }

  return {
    course,
    subjectId,
    subjectName: subjectNameResolved,
    chapter,
    lesson,
    attachedNotes,
  };
}

// Protect every /api/auto-upload/* route with the secret key
router.use(requireAutoUploadSecret);

/**
 * GET /api/auto-upload/structure
 * Self-documenting Upload Structure & Live Catalog Tree endpoint.
 * Shows the exact hierarchy, accepted fields, R2 storage pool status, app/web release sync status,
 * and existing Course -> Subject -> Chapter IDs for automated upload scripts.
 */
router.get('/structure', async (_req: Request, res: Response, next: NextFunction) => {
  try {
    const [usage, release, categories, courses] = await Promise.all([
      getStorageUsage(),
      getAndroidReleaseConfig(),
      prisma.category.findMany({
        orderBy: { sortOrder: 'asc' },
        select: { id: true, name: true, slug: true, sortOrder: true },
      }),
      prisma.course.findMany({
        orderBy: { createdAt: 'desc' },
        select: {
          id: true,
          title: true,
          slug: true,
          className: true,
          batchName: true,
          priceCents: true,
          isPremium: true,
          isPublished: true,
          categoryId: true,
          category: { select: { name: true, slug: true } },
          subjects: {
            orderBy: { sortOrder: 'asc' },
            select: {
              id: true,
              name: true,
              sortOrder: true,
              chapters: {
                orderBy: { sortOrder: 'asc' },
                select: {
                  id: true,
                  title: true,
                  sortOrder: true,
                  _count: { select: { lessons: true } },
                },
              },
            },
          },
          chapters: {
            where: { subjectId: null },
            orderBy: { sortOrder: 'asc' },
            select: {
              id: true,
              title: true,
              sortOrder: true,
              _count: { select: { lessons: true } },
            },
          },
        },
      }),
    ]);

    const baseUrl = env.clientUrl.replace(/\/$/, '');

    res.json({
      service: 'Learnix Secret Automated Video Upload & Server Release Sync API',
      version: release.latestVersionName,
      versionCode: release.latestVersionCode,
      authentication: {
        headerName: 'X-Learnix-Upload-Secret',
        alternativeHeader: 'Authorization: Bearer <VIDEO_UPLOAD_API_SECRET>',
        requiresCookiesOrDpop: false,
      },
      uploadHierarchy: {
        order: [
          '1. Platform / Category (e.g. Acs, Redwan\'s Method, Fahad\'s Tutorial, Hulkenistain, 10MS, Udvas)',
          '2. Course (courseId OR courseTitle + className + batchName, e.g. Class 10 / SSC 27)',
          '3. Subject (subjectId OR subjectName, e.g. Physics / পদার্থবিজ্ঞান)',
          '4. Chapter (chapterId OR chapterTitle, e.g. অধ্যায়-০১ঃ ভৌত রাশি ও পরিমাপ)',
          '5. Lecture / Lesson (lectureNumber, topic, title, description, durationSec, isDemo, allowDownload)',
          '6. Media & Materials (video file or R2 objectKey/hlsManifestKey + optional thumbnail + optional lectureSheetUrl / sessionNoteUrl / practiceSetUrl / solutionUrl)',
        ],
        autoCreateBehavior:
          'If courseId, subjectId, or chapterId are omitted, passing platform + courseTitle + subjectName + chapterTitle automatically matches or creates the full hierarchy and publishes immediately to Web and Android App.',
      },
      endpoints: {
        inspectStructure: {
          method: 'GET',
          url: `${baseUrl}/api/auto-upload/structure`,
          description: 'Inspect upload hierarchy, storage quota, server version, and live course/subject/chapter IDs.',
        },
        singleCallAutoUpload: {
          method: 'POST',
          url: `${baseUrl}/api/auto-upload/video`,
          contentTypes: ['multipart/form-data', 'application/json'],
          fileFields: {
            video: 'Binary video file (.mp4, .mkv, .ts, .mov) — required for multipart/form-data upload',
            thumbnail: 'Optional lesson thumbnail image (.jpg, .png, .webp)',
          },
          metadataFields: {
            courseId: 'Existing course ID (optional if courseTitle is provided)',
            courseTitle: 'Course title to match or auto-create (e.g. "SSC 27 Physics Master Batch")',
            platform: 'Category / Platform name when creating a course (e.g. "Acs", "Redwan\'s Method")',
            className: 'Academic class (e.g. "SSC 27", "HSC 27", "Admission", "Class 10")',
            batchName: 'Batch tag (e.g. "SSC 27", "HSC 28")',
            subjectId: 'Existing subject ID (optional if subjectName is provided)',
            subjectName: 'Subject name to match or auto-create (e.g. "পদার্থবিজ্ঞান")',
            chapterId: 'Existing chapter ID (optional if chapterTitle is provided)',
            chapterTitle: 'Chapter title to match or auto-create (e.g. "অধ্যায়-০১ঃ ভৌত রাশি ও পরিমাপ")',
            lectureNumber: '1-based lecture serial number (auto-increments if omitted)',
            topic: 'Lecture topic tag',
            title: 'Lesson / video title (required)',
            description: 'Optional lesson description',
            durationSec: 'Duration in seconds (integer, optional)',
            isDemo: 'Boolean (default false) — whether non-enrolled users can preview',
            allowDownload: 'Boolean (default true) — whether Android app offline download is enabled',
            lectureSheetUrl: 'Optional PDF/link for Lecture Sheet',
            sessionNoteUrl: 'Optional PDF/link for Session Note',
            practiceSetUrl: 'Optional PDF/link for Practice Set',
            solutionUrl: 'Optional PDF/link for Solution',
          },
        },
        largeFileDirectR2Flow: {
          step1_presignOrMultipartInit: {
            singlePutPresign: `POST ${baseUrl}/api/auto-upload/presign`,
            multipartInit: `POST ${baseUrl}/api/auto-upload/multipart/init`,
            multipartPartUrl: `POST ${baseUrl}/api/auto-upload/multipart/part-url`,
            multipartComplete: `POST ${baseUrl}/api/auto-upload/multipart/complete`,
          },
          step2_publishMetadata: {
            publish: `POST ${baseUrl}/api/auto-upload/publish`,
          },
        },
        appAndWebServerUpdateSync: {
          getStatus: `GET ${baseUrl}/api/auto-upload/server-update`,
          publishRelease: `POST ${baseUrl}/api/auto-upload/server-update`,
          publicVersionApi: `GET ${baseUrl}/api/app/version`,
          publicApkDownloadApi: `GET ${baseUrl}/api/app/download`,
        },
      },
      examples: {
        curlMultipartVideoUpload: [
          `curl -X POST "${baseUrl}/api/auto-upload/video" \\`,
          `  -H "X-Learnix-Upload-Secret: <YOUR_SECRET>" \\`,
          `  -F "video=@./lecture-01.mp4" \\`,
          `  -F "thumbnail=@./thumb-01.jpg" \\`,
          `  -F "platform=Acs" \\`,
          `  -F "courseTitle=Final Revision Batch SSC 27" \\`,
          `  -F "className=SSC 27" \\`,
          `  -F "batchName=SSC 27" \\`,
          `  -F "subjectName=পদার্থবিজ্ঞান" \\`,
          `  -F "chapterTitle=অধ্যায়-০১ঃ ভৌত রাশি ও পরিমাপ" \\`,
          `  -F "lectureNumber=1" \\`,
          `  -F "topic=ভার্নিয়ার ধ্রুবক" \\`,
          `  -F "title=ভৌত রাশি এবং তাদের পরিমাপ Part 1" \\`,
          `  -F "durationSec=2400"`,
        ].join('\n'),
      },
      storagePool: usage,
      serverRelease: release,
      catalogTree: {
        categories,
        courses: courses.map((c) => ({
          id: c.id,
          title: c.title,
          slug: c.slug,
          platform: c.category.name,
          categoryId: c.categoryId,
          className: c.className,
          batchName: c.batchName,
          priceTk: Math.round((c.priceCents || 0) / 100),
          isPremium: c.isPremium,
          isPublished: c.isPublished,
          subjects: c.subjects.map((s) => ({
            id: s.id,
            name: s.name,
            chapters: s.chapters.map((ch) => ({
              id: ch.id,
              title: ch.title,
              lessonsCount: ch._count.lessons,
              nextLectureNumber: ch._count.lessons + 1,
            })),
          })),
          unassignedChapters: c.chapters.map((ch) => ({
            id: ch.id,
            title: ch.title,
            lessonsCount: ch._count.lessons,
            nextLectureNumber: ch._count.lessons + 1,
          })),
        })),
      },
    });
  } catch (err) {
    next(err);
  }
});

/**
 * POST /api/auto-upload/video
 * Single-call automated video upload & publish endpoint.
 * Zero-disk streaming for multipart/form-data (pipes video chunks straight to Cloudflare R2
 * in 16 MB parts so Render /tmp never exceeds its 2 GB limit),
 * OR application/json (pre-uploaded objectKey / hlsManifestKey / externalHlsUrl + metadata).
 */
interface StreamedVideoUploadResult {
  provider: 'R2' | 'LOCAL';
  poolId: string;
  bucketName: string;
  objectKey: string;
  fileSizeBytes: number;
  contentType: string;
  originalName: string;
}

interface ThumbBufferResult {
  buffer: Buffer;
  originalName: string;
  contentType: string;
}

router.post('/video', async (req: Request, res: Response, next: NextFunction) => {
  req.setTimeout(0);
  res.setTimeout(0);

  const contentTypeHeader = String(req.headers['content-type'] || '').toLowerCase();
  const isMultipart = contentTypeHeader.includes('multipart/form-data');

  let streamedVideoResult: StreamedVideoUploadResult | null = null;
  let thumbBufferResult: ThumbBufferResult | null = null;

  try {
    let body: Record<string, any> = {};

    if (isMultipart) {
      const contentLengthHeader = Number(req.headers['content-length'] || 0);
      const estimatedTotalBytes =
        Number.isFinite(contentLengthHeader) && contentLengthHeader > 0 ? contentLengthHeader : 0;

      if (estimatedTotalBytes > MAX_SINGLE_POOL_FILE_BYTES) {
        return res.status(413).json({
          error:
            'Upload exceeds the 9.5 GB single-account Cloudflare R2 free-tier cap. Use /api/auto-upload/multipart/init or split the file.',
          maxSingleFileBytes: MAX_SINGLE_POOL_FILE_BYTES,
        });
      }

      if (estimatedTotalBytes > 0) {
        await selectUploadPool(estimatedTotalBytes);
      }

      const parsed = await new Promise<{
        fields: Record<string, any>;
        videoResult: StreamedVideoUploadResult | null;
        thumbResult: ThumbBufferResult | null;
        docResults: Record<string, ThumbBufferResult>;
      }>((resolve, reject) => {
        const fields: Record<string, any> = {};
        let videoPromise: Promise<void> | null = null;
        let thumbPromise: Promise<void> | null = null;
        const docPromises: Promise<void>[] = [];
        let videoResult: StreamedVideoUploadResult | null = null;
        let thumbResult: ThumbBufferResult | null = null;
        const docResults: Record<string, ThumbBufferResult> = {};
        let settled = false;

        const fail = (err: unknown) => {
          if (settled) return;
          settled = true;
          reject(err);
        };

        const bb = Busboy({
          headers: req.headers,
          limits: {
            fileSize: MAX_SINGLE_POOL_FILE_BYTES,
            files: 8,
            fields: 100,
          },
        });

        bb.on('field', (name, val) => {
          fields[name] = val;
        });

        bb.on('file', (fieldname, fileStream, info) => {
          const filename = info?.filename || 'upload.bin';
          const mime = info?.mimeType || 'application/octet-stream';

          if (fieldname === 'video' && !videoPromise) {
            const safeVideoName = filename.replace(/[^a-zA-Z0-9._-]/g, '_');
            const hint = slugify(
              String(fields.courseId || fields.courseSlug || fields.courseTitle || 'auto-course')
            );
            const rawKey = `courses/${hint}/videos/${Date.now()}-${safeVideoName}`;

            videoPromise = uploadReadableStreamToStoragePool({
              rawKey,
              stream: fileStream,
              contentType: mime === 'application/octet-stream' ? 'video/mp4' : mime,
              estimatedSizeBytes: estimatedTotalBytes,
            })
              .then((stored) => {
                videoResult = { ...stored, originalName: filename };
              })
              .catch((err) => {
                fileStream.resume();
                fail(err);
              });
            return;
          }

          if (fieldname === 'thumbnail' && !thumbPromise) {
            const MAX_THUMB_BYTES = 15 * 1024 * 1024;
            const chunks: Buffer[] = [];
            let size = 0;

            thumbPromise = new Promise<void>((resThumb, rejThumb) => {
              fileStream.on('data', (chunk: Buffer) => {
                size += chunk.length;
                if (size > MAX_THUMB_BYTES) {
                  fileStream.resume();
                  rejThumb(new Error('Thumbnail exceeds 15 MB limit.'));
                  return;
                }
                chunks.push(chunk);
              });
              fileStream.on('error', rejThumb);
              fileStream.on('end', () => {
                thumbResult = {
                  buffer: Buffer.concat(chunks, size),
                  originalName: filename,
                  contentType: mime === 'application/octet-stream' ? 'image/jpeg' : mime,
                };
                resThumb();
              });
            }).catch((err) => fail(err));
            return;
          }

          const docFieldMap: Record<string, string> = {
            classSlide: 'classSlideUrl',
            lectureSlide: 'lectureSlideUrl',
            lectureSheet: 'lectureSheetUrl',
            practiceSheet: 'practiceSheetUrl',
            practiceSet: 'practiceSetUrl',
            sessionNote: 'sessionNoteUrl',
            solution: 'solutionUrl',
          };
          if (docFieldMap[fieldname]) {
            const MAX_DOC_BYTES = 60 * 1024 * 1024;
            const chunks: Buffer[] = [];
            let size = 0;
            const targetUrlField = docFieldMap[fieldname];
            const pDoc = new Promise<void>((resDoc, rejDoc) => {
              fileStream.on('data', (chunk: Buffer) => {
                size += chunk.length;
                if (size > MAX_DOC_BYTES) {
                  fileStream.resume();
                  rejDoc(new Error(`${fieldname} exceeds 60 MB document limit.`));
                  return;
                }
                chunks.push(chunk);
              });
              fileStream.on('error', rejDoc);
              fileStream.on('end', () => {
                docResults[targetUrlField] = {
                  buffer: Buffer.concat(chunks, size),
                  originalName: filename,
                  contentType: mime,
                };
                resDoc();
              });
            }).catch((err) => fail(err));
            docPromises.push(pDoc);
            return;
          }

          // Drain unexpected file fields so busboy can finish cleanly
          fileStream.resume();
        });

        bb.on('error', (err) => fail(err));
        req.on('aborted', () => fail(new Error('Client aborted video upload request.')));

        bb.on('finish', async () => {
          try {
            if (videoPromise) await videoPromise;
            if (thumbPromise) await thumbPromise;
            if (docPromises.length > 0) await Promise.all(docPromises);
            if (!settled) {
              settled = true;
              resolve({ fields, videoResult, thumbResult, docResults });
            }
          } catch (err) {
            fail(err);
          }
        });

        req.pipe(bb);
      });

      body = parsed.fields;
      streamedVideoResult = parsed.videoResult;
      thumbBufferResult = parsed.thumbResult;

      // Store any uploaded PDF/DOCX slide or practice sheet files into R2 first-fit
      const tempFolder = slugify(
        String(body.courseId || body.courseSlug || body.courseTitle || 'auto-course')
      );
      for (const [urlKey, docFile] of Object.entries(parsed.docResults)) {
        if (docFile && docFile.buffer.length > 0) {
          const safeDocName = (docFile.originalName || 'document.pdf').replace(
            /[^a-zA-Z0-9._-]/g,
            '_'
          );
          const docRawKey = `courses/${tempFolder}/resources/${Date.now()}-${safeDocName}`;
          const storedDoc = await uploadBufferToStoragePool({
            rawKey: docRawKey,
            buffer: docFile.buffer,
            contentType: docFile.contentType || 'application/pdf',
          });
          body[urlKey] = `/api/courses/media?key=${encodeURIComponent(storedDoc.objectKey)}`;
        }
      }
    } else {
      body = req.body || {};
    }

    const folderHint = slugify(
      String(body.courseId || body.courseSlug || body.courseTitle || 'auto-course')
    );

    // Inspect incoming link (videoUrl / sourceUrl / link / externalHlsUrl) to auto-extract title & thumbnail
    const candidateLink = String(
      body.videoUrl || body.sourceUrl || body.link || body.externalHlsUrl || ''
    ).trim();
    const extractedLinkMeta = /^https?:\/\//i.test(candidateLink)
      ? await extractRemoteVideoMetadata(candidateLink)
      : { title: null, thumbnailUrl: null, directVideoUrl: null, isHls: false };

    const title = String(
      body.title ||
        extractedLinkMeta.title ||
        streamedVideoResult?.originalName?.replace(/\.[^.]+$/, '') ||
        ''
    ).trim();
    if (!title || title.length < 2) {
      if (streamedVideoResult?.objectKey) {
        await deleteStorageObject(streamedVideoResult.objectKey).catch(() => {});
      }
      return res.status(400).json({
        error:
          'Field "title" (min 2 characters) is required when it cannot be auto-detected from the uploaded file or link.',
      });
    }

    // 1. Upload optional thumbnail image if attached, or ingest remote thumbnail URL / extracted link thumbnail into R2
    let uploadedThumbnailUrl: string | null | undefined =
      typeof body.thumbnailUrl === 'string' && body.thumbnailUrl.trim()
        ? body.thumbnailUrl.trim()
        : extractedLinkMeta.thumbnailUrl || undefined;

    if (thumbBufferResult && thumbBufferResult.buffer.length > 0) {
      const safeThumbName = (thumbBufferResult.originalName || 'thumb.jpg').replace(
        /[^a-zA-Z0-9._-]/g,
        '_'
      );
      const thumbRawKey = `courses/${folderHint}/thumbnails/${Date.now()}-${safeThumbName}`;
      const thumbStored = await uploadBufferToStoragePool({
        rawKey: thumbRawKey,
        buffer: thumbBufferResult.buffer,
        contentType: thumbBufferResult.contentType || 'image/jpeg',
      });
      uploadedThumbnailUrl = `/api/courses/media?key=${encodeURIComponent(thumbStored.objectKey)}`;
    } else if (uploadedThumbnailUrl && /^https?:\/\//i.test(uploadedThumbnailUrl)) {
      uploadedThumbnailUrl =
        (await ingestRemoteThumbnailToR2(uploadedThumbnailUrl, folderHint)) || uploadedThumbnailUrl;
    }

    // 2. Resolve video source (zero-disk streamed binary OR JSON objectKey / hlsManifestKey / externalHlsUrl)
    let storageProvider: 'R2' | 'LOCAL' | 'EXTERNAL_HLS' = isR2Configured ? 'R2' : 'LOCAL';
    let objectKey = typeof body.objectKey === 'string' ? body.objectKey.trim() : '';
    let hlsManifestKey =
      typeof body.hlsManifestKey === 'string' && body.hlsManifestKey.trim()
        ? body.hlsManifestKey.trim()
        : null;
    let fileSizeBytes = parseIntOr(body.fileSizeBytes, 0);
    let mimeType =
      typeof body.mimeType === 'string' && body.mimeType.trim() ? body.mimeType.trim() : 'video/mp4';
    let activePoolId: string = 'primary';

    if (streamedVideoResult) {
      storageProvider = streamedVideoResult.provider;
      objectKey = streamedVideoResult.objectKey;
      fileSizeBytes = streamedVideoResult.fileSizeBytes;
      mimeType = streamedVideoResult.contentType;
      activePoolId = streamedVideoResult.poolId;
      if (objectKey.toLowerCase().endsWith('.m3u8')) {
        hlsManifestKey = objectKey;
      }
    } else if (
      typeof body.externalHlsUrl === 'string' &&
      /^https?:\/\//i.test(body.externalHlsUrl.trim())
    ) {
      storageProvider = 'EXTERNAL_HLS';
      hlsManifestKey = body.externalHlsUrl.trim();
      objectKey = `external/${Date.now()}.m3u8`;
      mimeType = 'application/vnd.apple.mpegurl';
    } else if (
      candidateLink &&
      /^https?:\/\//i.test(candidateLink) &&
      !objectKey &&
      !hlsManifestKey
    ) {
      const resolvedDirectUrl = extractedLinkMeta.directVideoUrl || candidateLink;
      if (extractedLinkMeta.isHls || /\.m3u8(\?|$)/i.test(resolvedDirectUrl)) {
        storageProvider = 'EXTERNAL_HLS';
        hlsManifestKey = resolvedDirectUrl;
        objectKey = `external/${Date.now()}.m3u8`;
        mimeType = 'application/vnd.apple.mpegurl';
      } else {
        const remoteResp = await fetch(resolvedDirectUrl, {
          headers: { 'User-Agent': 'LearnixMediaIngest/1.0' },
        });
        if (!remoteResp.ok || !remoteResp.body) {
          return res.status(400).json({
            error: `Failed to fetch video stream from link (${remoteResp.status}). Ensure the link points to a direct video file or .m3u8 stream.`,
          });
        }
        const remoteCt = (remoteResp.headers.get('content-type') || 'video/mp4')
          .split(';')[0]
          .trim();
        if (remoteCt.includes('text/html')) {
          return res.status(400).json({
            error:
              'Provided link returned an HTML page without a direct downloadable video stream. Pass a direct MP4/HLS stream URL or upload the video file.',
            detectedMetadata: {
              title: extractedLinkMeta.title,
              thumbnailUrl: uploadedThumbnailUrl || null,
            },
          });
        }
        const estLen = Number(remoteResp.headers.get('content-length') || 0);
        const ext = remoteCt.includes('webm')
          ? 'webm'
          : remoteCt.includes('quicktime')
            ? 'mov'
            : 'mp4';
        const rawKey = `courses/${folderHint}/videos/${Date.now()}-${slugify(title)}.${ext}`;
        const nodeStream = Readable.fromWeb(remoteResp.body as any);
        const storedFromLink = await uploadReadableStreamToStoragePool({
          rawKey,
          stream: nodeStream,
          contentType: remoteCt.startsWith('video/') ? remoteCt : 'video/mp4',
          estimatedSizeBytes: Number.isFinite(estLen) && estLen > 0 ? estLen : undefined,
        });
        storageProvider = storedFromLink.provider;
        objectKey = storedFromLink.objectKey;
        fileSizeBytes = storedFromLink.fileSizeBytes;
        mimeType = storedFromLink.contentType;
        activePoolId = storedFromLink.poolId;
      }
    } else if (objectKey || hlsManifestKey) {
      const keyToVerify = objectKey || hlsManifestKey!;
      objectKey = keyToVerify;
      const check = await verifyObjectExists(keyToVerify);
      if (check.exists && check.size > 0) {
        fileSizeBytes = check.size;
      }
      if (keyToVerify.toLowerCase().endsWith('.m3u8')) {
        hlsManifestKey = keyToVerify;
        mimeType = 'application/vnd.apple.mpegurl';
      }
    } else {
      return res.status(400).json({
        error:
          'No video source provided. Attach a "video" file via multipart/form-data, or pass "objectKey" / "hlsManifestKey" / "externalHlsUrl" in JSON.',
      });
    }

    // 3. Resolve or auto-create Platform -> Course -> Subject -> Chapter -> Lesson
    const hierarchy = await resolveOrCreateHierarchy({
      categoryId: body.categoryId,
      categorySlug: body.categorySlug,
      platform: body.platform,
      categoryName: body.categoryName,
      courseId: body.courseId,
      courseSlug: body.courseSlug,
      courseTitle: body.courseTitle,
      courseSubtitle: body.courseSubtitle,
      courseDescription: body.courseDescription,
      className: body.className,
      batchName: body.batchName,
      instructorName: body.instructorName,
      priceCents:
        body.priceTk !== undefined
          ? parseIntOr(body.priceTk, 0) * 100
          : parseIntOr(body.priceCents, 0),
      isPremium: parseBool(body.isPremium, true),
      courseThumbnailUrl: body.courseThumbnailUrl,
      subjectId: body.subjectId,
      subjectName: body.subjectName,
      chapterId: body.chapterId,
      chapterTitle: body.chapterTitle,
      lessonId: body.lessonId,
      title,
      description: body.description,
      topic: body.topic,
      lectureNumber: body.lectureNumber ? parseIntOr(body.lectureNumber, 0) : undefined,
      durationSec: parseIntOr(body.durationSec, 0),
      isDemo: parseBool(body.isDemo, false),
      isPublished: parseBool(body.isPublished, true),
      allowDownload: parseBool(body.allowDownload, true),
      thumbnailUrl: uploadedThumbnailUrl,
      classSlideUrl: body.classSlideUrl,
      lectureSlideUrl: body.lectureSlideUrl,
      lectureSheetUrl: body.lectureSheetUrl,
      sessionNoteUrl: body.sessionNoteUrl,
      practiceSheetUrl: body.practiceSheetUrl,
      practiceSetUrl: body.practiceSetUrl,
      solutionUrl: body.solutionUrl,
    });

    const qualities: string[] = (() => {
      if (Array.isArray(body.qualities)) return body.qualities.map(String);
      if (typeof body.qualities === 'string' && body.qualities.trim()) {
        try {
          const parsedQ = JSON.parse(body.qualities);
          if (Array.isArray(parsedQ)) return parsedQ.map(String);
        } catch {
          return body.qualities
            .split(',')
            .map((s: string) => s.trim())
            .filter(Boolean);
        }
      }
      return ['Auto', '1080p', '720p', '480p', '360p'];
    })();

    const asset = await prisma.videoAsset.upsert({
      where: { lessonId: hierarchy.lesson.id },
      update: {
        storageProvider,
        r2ObjectKey: objectKey,
        hlsManifestKey,
        mimeType,
        fileSizeBytes,
        qualitiesJson: JSON.stringify(qualities),
        processingStatus: 'READY',
        processingError: null,
      },
      create: {
        lessonId: hierarchy.lesson.id,
        storageProvider,
        r2ObjectKey: objectKey,
        hlsManifestKey,
        encryptionKeyHex: crypto.randomBytes(16).toString('hex'),
        mimeType,
        fileSizeBytes,
        qualitiesJson: JSON.stringify(qualities),
        processingStatus: 'READY',
      },
    });

    invalidateStorageUsageCache();

    return res.status(201).json({
      ok: true,
      message: 'Video uploaded and published to Learnix Web & Android App.',
      storage: {
        provider: storageProvider,
        poolId: activePoolId,
        objectKey,
        hlsManifestKey,
        fileSizeBytes,
        mimeType,
      },
      hierarchy: {
        courseId: hierarchy.course.id,
        courseSlug: hierarchy.course.slug,
        courseTitle: hierarchy.course.title,
        className: hierarchy.course.className,
        batchName: hierarchy.course.batchName,
        subjectId: hierarchy.subjectId,
        subjectName: hierarchy.subjectName,
        chapterId: hierarchy.chapter.id,
        chapterTitle: hierarchy.chapter.title,
        lessonId: hierarchy.lesson.id,
        lectureNumber: hierarchy.lesson.lectureNumber,
        title: hierarchy.lesson.title,
        topic: hierarchy.lesson.topic,
        thumbnailUrl: hierarchy.lesson.thumbnailUrl,
        attachedNotesCount: hierarchy.attachedNotes.length,
      },
      assetId: asset.id,
      watchPath: `/watch/${hierarchy.lesson.id}`,
    });
  } catch (err: unknown) {
    if (streamedVideoResult?.objectKey) {
      await deleteStorageObject(streamedVideoResult.objectKey).catch(() => {});
    }
    if (err instanceof StorageQuotaExceededError) {
      return res.status(413).json({ error: err.message, usage: err.usage });
    }
    if (
      err &&
      typeof err === 'object' &&
      'status' in err &&
      typeof (err as { status: number }).status === 'number'
    ) {
      return res.status((err as { status: number }).status).json({
        error: err instanceof Error ? err.message : 'Bad request',
      });
    }
    return next(err);
  }
});

/**
 * Direct-to-R2 Presigned PUT URL for automated scripts (supports video, HLS segment/manifest, thumbnail, PDF).
 */
router.post('/presign', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const data = z
      .object({
        fileName: z.string().min(1).max(260),
        contentType: z.string().min(3).max(120).default('video/mp4'),
        assetType: z.enum(['video', 'thumbnail', 'resource', 'hls']).default('video'),
        courseFolder: z.string().max(120).optional(),
        customObjectKey: z.string().max(380).optional(),
        fileSizeBytes: z.number().int().min(1),
      })
      .parse(req.body);

    const { poolId, usage } = await selectUploadPool(data.fileSizeBytes);
    const safeName = data.fileName.replace(/[^a-zA-Z0-9._/-]/g, '_');
    const folder = slugify(data.courseFolder || 'auto');
    const rawKey = data.customObjectKey
      ? data.customObjectKey.replace(/^\/+/, '').replace(/\.\./g, '_')
      : data.assetType === 'hls'
      ? `hls/auto/${folder}/${safeName}`
      : `courses/${folder}/${data.assetType}s/${Date.now()}-${path.posix.basename(safeName)}`;

    const objectKey = encodePoolObjectKey(poolId, rawKey);
    const signed = await createPresignedUploadUrl(
      objectKey,
      data.contentType,
      1800,
      undefined,
      data.fileSizeBytes
    );

    const publicMediaUrl =
      data.assetType === 'thumbnail' || data.assetType === 'resource'
        ? `/api/courses/media?key=${encodeURIComponent(objectKey)}`
        : undefined;

    return res.json({ ...signed, publicMediaUrl, usage });
  } catch (err) {
    if (err instanceof StorageQuotaExceededError) {
      return res.status(413).json({ error: err.message, usage: err.usage });
    }
    next(err);
  }
});

/**
 * Large-file R2 Multipart Upload endpoints for automated multi-GB lecture uploads.
 */
router.post('/multipart/init', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const data = z
      .object({
        fileName: z.string().min(1).max(240),
        contentType: z.string().min(3).default('video/mp4'),
        courseFolder: z.string().max(120).optional(),
        fileSizeBytes: z.number().int().min(1),
      })
      .parse(req.body);

    const { poolId, usage } = await selectUploadPool(data.fileSizeBytes);
    const safeName = data.fileName.replace(/[^a-zA-Z0-9._-]/g, '_');
    const folder = slugify(data.courseFolder || 'auto');
    const rawKey = `courses/${folder}/videos/${Date.now()}-${safeName}`;
    const objectKey = encodePoolObjectKey(poolId, rawKey);

    const init = await initiateMultipartUpload(objectKey, data.contentType);
    return res.json({ ...init, usage });
  } catch (err) {
    if (err instanceof StorageQuotaExceededError) {
      return res.status(413).json({ error: err.message, usage: err.usage });
    }
    next(err);
  }
});

router.post('/multipart/part-url', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const data = z
      .object({
        objectKey: z.string().min(1),
        uploadId: z.string().min(1),
        partNumber: z.number().int().min(1).max(10000),
      })
      .parse(req.body);

    const url = await createMultipartPartUrl(data.objectKey, data.uploadId, data.partNumber, 1800);
    return res.json({ url, partNumber: data.partNumber });
  } catch (err) {
    next(err);
  }
});

router.post('/multipart/complete', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const data = z
      .object({
        objectKey: z.string().min(1),
        uploadId: z.string().min(1),
        parts: z.array(z.object({ ETag: z.string(), PartNumber: z.number().int() })).min(1),
      })
      .parse(req.body);

    const completed = await completeMultipartUpload(data.objectKey, data.uploadId, data.parts);
    invalidateStorageUsageCache();
    return res.json({ ok: true, objectKey: data.objectKey, ...completed });
  } catch (err) {
    next(err);
  }
});

/**
 * POST /api/auto-upload/publish
 * Publishes an already-uploaded R2 objectKey / hlsManifestKey into the Course -> Subject -> Chapter -> Lesson tree.
 */
router.post('/publish', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const body = req.body || {};
    const folderHint = slugify(
      String(body.courseId || body.courseSlug || body.courseTitle || 'auto-course')
    );
    const sourceLink = String(body.sourceUrl || body.videoUrl || body.link || '').trim();
    const linkMeta = /^https?:\/\//i.test(sourceLink)
      ? await extractRemoteVideoMetadata(sourceLink)
      : { title: null, thumbnailUrl: null, directVideoUrl: null, isHls: false };

    const title = String(body.title || linkMeta.title || '').trim();
    const objectKey = String(body.objectKey || body.hlsManifestKey || '').trim();
    if (!title || !objectKey) {
      return res.status(400).json({ error: 'Both "title" and "objectKey" (or "hlsManifestKey") are required.' });
    }

    let resolvedThumb: string | null | undefined =
      typeof body.thumbnailUrl === 'string' && body.thumbnailUrl.trim()
        ? body.thumbnailUrl.trim()
        : linkMeta.thumbnailUrl || undefined;
    if (resolvedThumb && /^https?:\/\//i.test(resolvedThumb)) {
      resolvedThumb = (await ingestRemoteThumbnailToR2(resolvedThumb, folderHint)) || resolvedThumb;
    }

    const check = await verifyObjectExists(objectKey);
    const isHls = objectKey.toLowerCase().endsWith('.m3u8');
    const hlsManifestKey =
      typeof body.hlsManifestKey === 'string' && body.hlsManifestKey.trim()
        ? body.hlsManifestKey.trim()
        : isHls
        ? objectKey
        : null;

    const hierarchy = await resolveOrCreateHierarchy({
      categoryId: body.categoryId,
      categorySlug: body.categorySlug,
      platform: body.platform,
      categoryName: body.categoryName,
      courseId: body.courseId,
      courseSlug: body.courseSlug,
      courseTitle: body.courseTitle,
      courseSubtitle: body.courseSubtitle,
      courseDescription: body.courseDescription,
      className: body.className,
      batchName: body.batchName,
      instructorName: body.instructorName,
      priceCents: body.priceTk !== undefined ? parseIntOr(body.priceTk, 0) * 100 : parseIntOr(body.priceCents, 0),
      isPremium: parseBool(body.isPremium, true),
      courseThumbnailUrl: body.courseThumbnailUrl,
      subjectId: body.subjectId,
      subjectName: body.subjectName,
      chapterId: body.chapterId,
      chapterTitle: body.chapterTitle,
      lessonId: body.lessonId,
      title,
      description: body.description,
      topic: body.topic,
      lectureNumber: body.lectureNumber ? parseIntOr(body.lectureNumber, 0) : undefined,
      durationSec: parseIntOr(body.durationSec, 0),
      isDemo: parseBool(body.isDemo, false),
      isPublished: parseBool(body.isPublished, true),
      allowDownload: parseBool(body.allowDownload, true),
      thumbnailUrl: resolvedThumb,
      classSlideUrl: body.classSlideUrl,
      lectureSlideUrl: body.lectureSlideUrl,
      lectureSheetUrl: body.lectureSheetUrl,
      sessionNoteUrl: body.sessionNoteUrl,
      practiceSheetUrl: body.practiceSheetUrl,
      practiceSetUrl: body.practiceSetUrl,
      solutionUrl: body.solutionUrl,
    });

    const provider = isR2Configured ? 'R2' : 'LOCAL';
    const mimeType = isHls ? 'application/vnd.apple.mpegurl' : String(body.mimeType || 'video/mp4');
    const fileSizeBytes = check.size || parseIntOr(body.fileSizeBytes, 0);

    const asset = await prisma.videoAsset.upsert({
      where: { lessonId: hierarchy.lesson.id },
      update: {
        storageProvider: provider,
        r2ObjectKey: objectKey,
        hlsManifestKey,
        mimeType,
        fileSizeBytes,
        processingStatus: 'READY',
        processingError: null,
      },
      create: {
        lessonId: hierarchy.lesson.id,
        storageProvider: provider,
        r2ObjectKey: objectKey,
        hlsManifestKey,
        encryptionKeyHex: crypto.randomBytes(16).toString('hex'),
        mimeType,
        fileSizeBytes,
        processingStatus: 'READY',
      },
    });

    return res.status(201).json({
      ok: true,
      verifiedInStorage: check.exists,
      hierarchy: {
        courseId: hierarchy.course.id,
        courseTitle: hierarchy.course.title,
        subjectId: hierarchy.subjectId,
        chapterId: hierarchy.chapter.id,
        chapterTitle: hierarchy.chapter.title,
        lessonId: hierarchy.lesson.id,
        lectureNumber: hierarchy.lesson.lectureNumber,
        title: hierarchy.lesson.title,
      },
      asset,
      watchPath: `/watch/${hierarchy.lesson.id}`,
    });
  } catch (err) {
    next(err);
  }
});

/**
 * GET & POST /api/auto-upload/server-update
 * Synchronized App & Web Server Update API:
 * - GET returns current Android APK + Web server release version & history.
 * - POST updates AppRelease + AppReleaseHistory, optionally uploads a new signed APK binary to R2,
 *   deletes older APK binaries from R2, and invalidates the version cache so Web (/download-app, /api/app/version)
 *   and Android Force-Update stay 100% synchronized.
 */
router.get('/server-update', async (_req: Request, res: Response, next: NextFunction) => {
  try {
    const [release, history, usage] = await Promise.all([
      getAndroidReleaseConfig(),
      getAndroidReleaseHistory(),
      getStorageUsage(),
    ]);
    return res.json({
      serverVersion: release.latestVersionName,
      webVersion: release.latestVersionName,
      latestVersionCode: release.latestVersionCode,
      release,
      history,
      storagePool: usage,
    });
  } catch (err) {
    next(err);
  }
});

router.post(
  '/server-update',
  withMulterFields(diskUpload.single('apk')),
  async (req: Request, res: Response, next: NextFunction) => {
    const apkFile = req.file;
    try {
      const current = await getAndroidReleaseConfig();
      const body = req.body || {};

      const latestVersionCode = parseIntOr(body.latestVersionCode ?? body.versionCode, current.latestVersionCode + 1);
      const rawVersionName = String(body.latestVersionName || body.versionName || '').trim().replace(/^v/i, '');
      if (!rawVersionName) {
        return res.status(400).json({ error: 'Field "versionName" (e.g. "1.0.27") is required.' });
      }

      const minSupportedVersionCode = parseIntOr(
        body.minSupportedVersionCode,
        current.minSupportedVersionCode || 1
      );
      const forceUpdate = parseBool(body.forceUpdate, true);
      const releaseNotes =
        String(body.releaseNotes || '').trim() ||
        `- Updated to Learnix v${rawVersionName}\n- Performance and playback improvements`;

      const baseUrl = env.clientUrl.replace(/\/$/, '');
      const websiteDownloadUrl = String(body.websiteDownloadUrl || `${baseUrl}/download-app`).trim();
      const apkDownloadUrl = `${baseUrl}/api/app/download`;

      let keepObjectKey =
        typeof body.apkObjectKey === 'string' && body.apkObjectKey.trim()
          ? body.apkObjectKey.trim()
          : `releases/Learnix-v${rawVersionName}-signed.apk`;
      let fileSizeMb: number | null =
        body.fileSizeMb !== undefined && Number.isFinite(Number(body.fileSizeMb))
          ? Number(Number(body.fileSizeMb).toFixed(2))
          : current.fileSizeMb;

      if (apkFile) {
        const rawApkKey = `releases/Learnix-v${rawVersionName}-signed.apk`;
        const uploaded = await uploadFileToStoragePool({
          rawKey: rawApkKey,
          localFilePath: apkFile.path,
          fileSizeBytes: apkFile.size,
          contentType: 'application/vnd.android.package-archive',
          cacheControl: 'no-cache',
        });
        keepObjectKey = uploaded.objectKey;
        fileSizeMb = Number((apkFile.size / (1024 * 1024)).toFixed(2));
      }

      const deletedOldApks = await cleanupOldApkReleases(keepObjectKey);

      const release = await prisma.appRelease.upsert({
        where: { platform: 'ANDROID' },
        update: {
          latestVersionCode,
          latestVersionName: rawVersionName,
          minSupportedVersionCode,
          forceUpdate,
          releaseNotes,
          websiteDownloadUrl,
          apkDownloadUrl,
          fileSizeMb,
        },
        create: {
          platform: 'ANDROID',
          latestVersionCode,
          latestVersionName: rawVersionName,
          minSupportedVersionCode,
          forceUpdate,
          releaseNotes,
          websiteDownloadUrl,
          apkDownloadUrl,
          fileSizeMb,
        },
      });

      await prisma.appReleaseHistory.upsert({
        where: {
          platform_versionCode: {
            platform: 'ANDROID',
            versionCode: latestVersionCode,
          },
        },
        update: {
          versionName: rawVersionName,
          releaseNotes,
          apkDownloadUrl,
          fileSizeMb,
        },
        create: {
          platform: 'ANDROID',
          versionCode: latestVersionCode,
          versionName: rawVersionName,
          releaseNotes,
          apkDownloadUrl,
          fileSizeMb,
        },
      });

      invalidateAppReleaseCache();
      const [freshRelease, history] = await Promise.all([
        getAndroidReleaseConfig(),
        getAndroidReleaseHistory(),
      ]);

      return res.json({
        ok: true,
        serverVersion: freshRelease.latestVersionName,
        webVersion: freshRelease.latestVersionName,
        latestVersionCode: freshRelease.latestVersionCode,
        apkObjectKey: keepObjectKey,
        deletedOldApks,
        release: freshRelease,
        history,
      });
    } catch (err) {
      if (err instanceof StorageQuotaExceededError) {
        return res.status(413).json({ error: err.message, usage: err.usage });
      }
      return next(err);
    } finally {
      if (apkFile) cleanupTempFiles([apkFile]);
    }
  }
);

export default router;
