import { Router } from 'express';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { Readable } from 'stream';
import multer from 'multer';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import { requireAuth, requireRole, AuthRequest } from '../middleware/auth';
import { invalidateSessionCacheByUserId } from '../lib/deviceGuard';
import { revokeAllBsaTicketsForUser } from '../lib/bsaSecurity';
import {
  evictMediaFromEdgeCache,
  getEdgeCacheStats,
  invalidateCatalogEdgeCache,
  primeMediaEdgeCache,
} from '../lib/edgeCache';
import {
  cleanupMediaUrlIfStored,
  doesCourseBelongToCreator,
  doesCourseBelongToTeacher,
  ensureCreatorDirectoryInitialized,
  getAllCreatorDirectoryEntries,
  mapCreatorRow,
  slugifyCreator,
  syncCreatorDirectorySnapshotAndPurgeCache,
} from '../services/creatorDirectory';
import {
  getAndroidReleaseConfig,
  getAndroidReleaseHistory,
  getCommunityLinksConfig,
  invalidateAppReleaseCache,
} from './app';
import { getAutoUploadSecret } from './autoUpload';
import {
  getPlayIntegrityConfig,
  isPlayIntegrityDecoderConfigured,
  updatePlayIntegrityConfig,
} from '../lib/playIntegrityVerifier';
import {
  generateRandomWebhookSecret,
  getPaymentWebhookConfig,
  parseIncomingPaymentPayload,
  savePaymentWebhookConfig,
  storeIncomingPaymentRecord,
} from './paymentWebhook';
import { getQbankSyncState, startSsc2027QbankSync } from '../services/qbankImporter';
import {
  abortMultipartUpload,
  assertWithinSafeStorageQuota,
  cleanupOldApkReleases,
  completeMultipartUpload,
  createMultipartPartUrl,
  createPresignedUploadUrl,
  deleteStorageObject,
  encodePoolObjectKey,
  ensureLocalStorageDir,
  getStorageUsage,
  initiateMultipartUpload,
  invalidateStorageUsageCache,
  provisionAndAddCloudflareR2Pool,
  removeDynamicR2Pool,
  selectUploadPool,
  StorageQuotaExceededError,
  uploadReadableStreamToStoragePool,
  uploadSmallDataFirstFit,
  verifyObjectExists,
} from '../lib/r2';
import {
  extractRemoteVideoMetadata,
  ingestRemoteThumbnailToR2,
} from '../lib/secureDocService';
import { getPaymentGatewayNumbers, updatePaymentGatewayNumbers } from './wallet';
import { getPlatformConfig, updatePlatformConfig } from '../lib/platformConfig';
import { invalidateQuestionBankCache } from './exams';
import { env, isR2Configured } from '../config/env';

const router = Router();

const smallAssetUpload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 60 * 1024 * 1024, // 60 MB max for creator logos, teacher avatars, thumbnails, PDFs & DOCX slides
  },
});

router.use(requireAuth, requireRole('ADMIN', 'VIDEO_MANAGER'));

const VIDEO_MANAGER_ALLOWED_ROUTES: ReadonlyArray<{ method: string; pattern: RegExp }> = [
  { method: 'GET', pattern: /^\/courses$/ },
  { method: 'GET', pattern: /^\/creators-directory$/ },
  { method: 'POST', pattern: /^\/uploads\/small-asset$/ },
  { method: 'POST', pattern: /^\/uploads\/presign$/ },
  { method: 'POST', pattern: /^\/uploads\/multipart\/(init|part-url|complete|abort)$/ },
  { method: 'PUT', pattern: /^\/uploads\/local-put$/ },
  { method: 'POST', pattern: /^\/videos\/(extract-link-meta|publish|import-link)$/ },
  { method: 'POST', pattern: /^\/chapters\/[^/]+\/lessons$/ },
  { method: 'POST', pattern: /^\/lessons\/[^/]+\/(attach-video|hls-asset)$/ },
  { method: 'PATCH', pattern: /^\/lessons\/[^/]+$/ },
  { method: 'DELETE', pattern: /^\/lessons\/[^/]+(\/video)?$/ },
];

router.use((req: AuthRequest, res, next) => {
  if (req.user?.role !== 'VIDEO_MANAGER') {
    return next();
  }
  const method = req.method.toUpperCase();
  const cleanPath = req.path.replace(/\/+$/, '') || '/';
  const allowed = VIDEO_MANAGER_ALLOWED_ROUTES.some(
    (rule) => rule.method === method && rule.pattern.test(cleanPath)
  );
  if (!allowed) {
    return res.status(403).json({
      error:
        'Access denied: Video Uploader accounts can only upload videos and edit or delete their own uploaded videos.',
    });
  }
  return next();
});

// Automatically invalidate hot catalog edge cache after any Admin write mutation
router.use((req, res, next) => {
  if (req.method !== 'GET' && req.method !== 'HEAD' && req.method !== 'OPTIONS') {
    res.on('finish', () => {
      if (res.statusCode >= 200 && res.statusCode < 300) {
        invalidateCatalogEdgeCache();
        invalidateQuestionBankCache();
      }
    });
  }
  next();
});

async function resolveCreatorAndCategoryForCourse(opts: {
  creatorProfileId?: string | null;
  categoryId?: string | null;
}): Promise<{
  categoryId: string;
  creator: {
    id: string;
    name: string;
    slug: string;
    subtitle: string | null;
    bio: string | null;
    avatarUrl: string | null;
  } | null;
}> {
  await ensureCreatorDirectoryInitialized();

  let creatorRow =
    opts.creatorProfileId && opts.creatorProfileId.trim()
      ? await prisma.creatorProfile.findFirst({
          where: { id: opts.creatorProfileId.trim(), kind: 'CREATOR' },
        })
      : null;

  if (!creatorRow && opts.categoryId && opts.categoryId.trim()) {
    creatorRow = await prisma.creatorProfile.findFirst({
      where: { categoryId: opts.categoryId.trim(), kind: 'CREATOR' },
      orderBy: { sortOrder: 'asc' },
    });
  }

  if (creatorRow) {
    let catId = creatorRow.categoryId || '';
    let existingCat = catId ? await prisma.category.findUnique({ where: { id: catId } }) : null;
    if (!existingCat) {
      existingCat = await prisma.category.findFirst({
        where: {
          OR: [
            { slug: creatorRow.slug },
            { name: { equals: creatorRow.name, mode: 'insensitive' } },
          ],
        },
      });
    }
    if (!existingCat) {
      const catCount = await prisma.category.count();
      const baseCatSlug = slugifyCreator(creatorRow.slug || creatorRow.name);
      const slugTaken = await prisma.category.findUnique({ where: { slug: baseCatSlug } });
      existingCat = await prisma.category.create({
        data: {
          name: creatorRow.name,
          slug: slugTaken ? `${baseCatSlug}-${Date.now().toString(36).slice(-4)}` : baseCatSlug,
          icon: creatorRow.avatarUrl || null,
          description: creatorRow.subtitle || `Courses published under ${creatorRow.name}`,
          sortOrder: catCount + 1,
        },
      });
    }
    catId = existingCat.id;
    if (creatorRow.categoryId !== catId) {
      await prisma.creatorProfile.update({
        where: { id: creatorRow.id },
        data: { categoryId: catId },
      });
    }
    return {
      categoryId: catId,
      creator: {
        id: creatorRow.id,
        name: creatorRow.name,
        slug: creatorRow.slug,
        subtitle: creatorRow.subtitle,
        bio: creatorRow.bio,
        avatarUrl: creatorRow.avatarUrl,
      },
    };
  }

  let fallbackCatId = opts.categoryId?.trim() || '';
  if (fallbackCatId) {
    const exists = await prisma.category.findUnique({ where: { id: fallbackCatId } });
    if (!exists) fallbackCatId = '';
  }
  if (!fallbackCatId) {
    const firstCreator = await prisma.creatorProfile.findFirst({
      where: { kind: 'CREATOR', isActive: true },
      orderBy: { sortOrder: 'asc' },
    });
    if (firstCreator) {
      return resolveCreatorAndCategoryForCourse({ creatorProfileId: firstCreator.id });
    }
    let defaultCat = await prisma.category.findFirst({ orderBy: { sortOrder: 'asc' } });
    if (!defaultCat) {
      defaultCat = await prisma.category.create({
        data: { name: 'Academic', slug: 'academic', description: 'Academic & Batch Courses' },
      });
    }
    fallbackCatId = defaultCat.id;
  }

  return { categoryId: fallbackCatId, creator: null };
}

async function ensureTeacherLinkedToCourse(
  courseId: string,
  teacherProfileId?: string | null
): Promise<void> {
  const cleanTeacherId = (teacherProfileId || '').trim();
  if (cleanTeacherId) {
    const teacher = await prisma.creatorProfile.findFirst({
      where: { id: cleanTeacherId, kind: 'TEACHER' },
    });
    if (teacher) {
      let ids: string[] = [];
      try {
        const parsed = JSON.parse(teacher.courseIdsJson || '[]');
        if (Array.isArray(parsed)) ids = parsed.map(String);
      } catch {
        ids = [];
      }
      if (!ids.includes(courseId)) {
        await prisma.creatorProfile.update({
          where: { id: teacher.id },
          data: { courseIdsJson: JSON.stringify(Array.from(new Set([...ids, courseId]))) },
        });
      }
    }
  }

  // Re-aggregate distinct teachers taught across lessons in this course so course summary stays accurate
  const lessonRows = await prisma.lesson.findMany({
    where: { chapter: { courseId }, teacherProfileId: { not: null } },
    select: { teacherProfileId: true },
  });
  const lessonTeacherIds = Array.from(
    new Set(lessonRows.map((r) => r.teacherProfileId).filter((v): v is string => Boolean(v)))
  );
  if (lessonTeacherIds.length > 0) {
    const teachers = await prisma.creatorProfile.findMany({
      where: { id: { in: lessonTeacherIds }, kind: 'TEACHER' },
      orderBy: { sortOrder: 'asc' },
    });
    if (teachers.length > 0) {
      await prisma.course.update({
        where: { id: courseId },
        data: {
          instructorName: teachers.map((t) => t.name).join(', '),
          instructorTitle: teachers[0].subtitle || 'Instructor',
          instructorAvatar: teachers[0].avatarUrl || null,
          instructorBio: teachers[0].bio || null,
        },
      });
    }
  }

  await syncCreatorDirectorySnapshotAndPurgeCache();
}

async function syncCourseDirectoryBindings(
  courseId: string,
  teacherIds?: string[],
  creatorProfileId?: string | null
) {
  if (teacherIds === undefined && creatorProfileId === undefined) return;
  const profiles = await prisma.creatorProfile.findMany({
    select: { id: true, kind: true, courseIdsJson: true },
  });
  const teacherSet = teacherIds ? new Set(teacherIds) : null;

  for (const p of profiles) {
    let ids: string[] = [];
    try {
      const parsed = JSON.parse(p.courseIdsJson || '[]');
      if (Array.isArray(parsed)) ids = parsed.map(String);
    } catch {
      ids = [];
    }
    const had = ids.includes(courseId);
    let nextIds = ids;

    if (p.kind === 'TEACHER' && teacherSet !== null) {
      const shouldHave = teacherSet.has(p.id);
      if (shouldHave && !had) nextIds = [...ids, courseId];
      else if (!shouldHave && had) nextIds = ids.filter((id) => id !== courseId);
    } else if (p.kind === 'CREATOR' && creatorProfileId !== undefined) {
      const shouldHave = Boolean(creatorProfileId && p.id === creatorProfileId);
      if (shouldHave && !had) nextIds = [...ids, courseId];
      else if (!shouldHave && had) nextIds = ids.filter((id) => id !== courseId);
    }

    if (nextIds !== ids) {
      await prisma.creatorProfile.update({
        where: { id: p.id },
        data: { courseIdsJson: JSON.stringify(Array.from(new Set(nextIds))) },
      });
    }
  }

  await syncCreatorDirectorySnapshotAndPurgeCache();
}

// ------------------------------------------------------------
// 1. Analytics Overview
// ------------------------------------------------------------
router.get('/analytics', async (_req, res, next) => {
  try {
    const [
      totalStudents,
      totalCourses,
      totalEnrollments,
      totalExams,
      paymentAgg,
      recentPayments,
      recentAccessLogs,
    ] = await Promise.all([
      prisma.user.count({ where: { role: { name: 'STUDENT' } } }),
      prisma.course.count(),
      prisma.enrollment.count({ where: { status: 'ACTIVE' } }),
      prisma.exam.count(),
      prisma.payment.aggregate({
        where: { status: 'SUCCEEDED' },
        _sum: { finalCents: true },
        _count: { id: true },
      }),
      prisma.payment.findMany({
        orderBy: { createdAt: 'desc' },
        take: 10,
        include: {
          user: { select: { fullName: true, email: true } },
          course: { select: { title: true } },
          coupon: { select: { code: true } },
        },
      }),
      prisma.videoAccessLog.findMany({
        orderBy: { createdAt: 'desc' },
        take: 15,
        include: {
          user: { select: { email: true } },
          lesson: { select: { title: true } },
        },
      }),
    ]);

    return res.json({
      storageMode: isR2Configured ? 'CLOUDFLARE_R2' : 'LOCAL_DEV_FALLBACK',
      r2Bucket: env.r2.bucketName,
      metrics: {
        totalStudents,
        totalCourses,
        totalEnrollments,
        totalExams,
        totalRevenueCents: paymentAgg._sum.finalCents || 0,
        totalTransactions: paymentAgg._count.id,
      },
      recentPayments,
      recentAccessLogs,
    });
  } catch (err) {
    next(err);
  }
});

// ------------------------------------------------------------
// 2. Categories & Courses Management
// ------------------------------------------------------------
router.get('/categories', async (_req, res, next) => {
  try {
    await ensureCreatorDirectoryInitialized();
    const categories = await prisma.category.findMany({
      orderBy: { sortOrder: 'asc' },
      include: { _count: { select: { courses: true } } },
    });
    return res.json({ categories });
  } catch (err) {
    next(err);
  }
});

router.post('/categories', async (req, res, next) => {
  try {
    const data = z
      .object({
        name: z.string().min(2).max(80),
        slug: z.string().min(2).max(80),
        icon: z.string().optional(),
        description: z.string().optional(),
        sortOrder: z.number().int().optional(),
      })
      .parse(req.body);
    const category = await prisma.category.create({ data });
    return res.status(201).json({ category });
  } catch (err) {
    next(err);
  }
});

router.patch('/categories/:categoryId', async (req, res, next) => {
  try {
    const data = z
      .object({
        name: z.string().min(2).max(80).optional(),
        slug: z.string().min(2).max(80).optional(),
        icon: z.string().nullable().optional(),
        description: z.string().nullable().optional(),
        sortOrder: z.number().int().optional(),
      })
      .parse(req.body);
    const category = await prisma.category.update({
      where: { id: String(req.params.categoryId) },
      data,
    });
    return res.json({ category });
  } catch (err) {
    next(err);
  }
});

router.delete('/categories/:categoryId', async (req, res, next) => {
  try {
    const categoryId = String(req.params.categoryId);
    const used = await prisma.course.count({ where: { categoryId } });
    if (used > 0) {
      return res.status(400).json({
        error: `Cannot delete category while ${used} course(s) belong to it. Reassign those courses first.`,
      });
    }
    await prisma.category.delete({ where: { id: categoryId } });
    return res.json({ message: 'Category deleted' });
  } catch (err) {
    next(err);
  }
});

router.get('/courses', async (req: AuthRequest, res, next) => {
  try {
    const isVideoManager = req.user?.role === 'VIDEO_MANAGER';
    const currentUserId = req.user?.sub || '';
    const courses = await prisma.course.findMany({
      include: {
        category: true,
        subjects: {
          orderBy: { sortOrder: 'asc' },
          include: {
            chapters: {
              orderBy: { sortOrder: 'asc' },
              include: {
                lessons: {
                  orderBy: [{ lectureNumber: 'asc' }, { sortOrder: 'asc' }],
                  include: {
                    videoAsset: {
                      select: {
                        processingStatus: true,
                        storageProvider: true,
                        r2ObjectKey: true,
                        fileSizeBytes: true,
                      },
                    },
                  },
                },
              },
            },
            notes: { orderBy: [{ sortOrder: 'asc' }, { createdAt: 'desc' }] },
            exams: {
              orderBy: { createdAt: 'desc' },
              include: { _count: { select: { questions: true } } },
            },
          },
        },
        chapters: {
          orderBy: { sortOrder: 'asc' },
          include: {
            lessons: {
              orderBy: [{ lectureNumber: 'asc' }, { sortOrder: 'asc' }],
              include: {
                videoAsset: {
                  select: {
                    processingStatus: true,
                    storageProvider: true,
                    r2ObjectKey: true,
                    fileSizeBytes: true,
                  },
                },
              },
            },
          },
        },
        notes: { orderBy: [{ sortOrder: 'asc' }, { createdAt: 'desc' }] },
        exams: {
          orderBy: { createdAt: 'desc' },
          include: { _count: { select: { questions: true } } },
        },
        _count: { select: { enrollments: true } },
      },
      orderBy: { createdAt: 'desc' },
    });

    const directory = await getAllCreatorDirectoryEntries(true);
    const teacherById = new Map(directory.teachers.map((t) => [t.id, t]));

    const enrichedCourses = courses.map((course) => {
      let totalLessons = 0;
      let uploadedVideos = 0;
      let totalVideoBytes = 0;
      const seenLessonIds = new Set<string>();
      const lessonTeacherIdSet = new Set<string>();

      const decorateLesson = <
        T extends {
          id: string;
          teacherProfileId?: string | null;
          videoAsset?: {
            processingStatus: string;
            storageProvider: string;
            r2ObjectKey: string;
            fileSizeBytes?: number | null;
          } | null;
        },
      >(
        l: T
      ) => {
        if (!seenLessonIds.has(l.id)) {
          seenLessonIds.add(l.id);
          totalLessons += 1;
          if (l.videoAsset) {
            uploadedVideos += 1;
            totalVideoBytes += l.videoAsset.fileSizeBytes || 0;
          }
        }
        const tId = l.teacherProfileId || null;
        const tEntry = tId ? teacherById.get(tId) || null : null;
        if (tEntry) {
          lessonTeacherIdSet.add(tEntry.id);
        }
        return {
          ...l,
          teacherProfileId: tEntry ? tEntry.id : null,
          teacher: tEntry
            ? {
                id: tEntry.id,
                slug: tEntry.slug,
                name: tEntry.name,
                subtitle: tEntry.subtitle,
                avatarUrl: tEntry.avatarUrl,
              }
            : null,
        };
      };

      const filterOwnLessons = <T extends { uploadedById?: string | null }>(items: T[]): T[] =>
        isVideoManager ? items.filter((l) => Boolean(currentUserId) && l.uploadedById === currentUserId) : items;

      const decoratedSubjects = course.subjects.map((s) => ({
        ...s,
        notes: isVideoManager ? [] : s.notes,
        exams: isVideoManager ? [] : s.exams,
        chapters: s.chapters.map((ch) => ({
          ...ch,
          lessons: filterOwnLessons(ch.lessons).map(decorateLesson),
        })),
      }));
      const decoratedChapters = course.chapters.map((ch) => ({
        ...ch,
        lessons: filterOwnLessons(ch.lessons).map(decorateLesson),
      }));

      const matchedTeachers = directory.teachers.filter(
        (t) =>
          lessonTeacherIdSet.has(t.id) ||
          (Array.isArray(t.courseIds) && t.courseIds.includes(course.id)) ||
          doesCourseBelongToTeacher(course, t)
      );
      const teacherIds = matchedTeachers.map((t) => t.id);
      const teachers = matchedTeachers.map((t) => ({
        id: t.id,
        slug: t.slug,
        name: t.name,
        subtitle: t.subtitle,
        avatarUrl: t.avatarUrl,
      }));
      const matchedCreator = directory.creators.find(
        (cp) =>
          (Array.isArray(cp.courseIds) && cp.courseIds.includes(course.id)) ||
          doesCourseBelongToCreator(course, cp)
      );

      let features: string[] = [];
      let tags: string[] = [];
      try {
        const pf = JSON.parse(course.featuresJson || '[]');
        if (Array.isArray(pf)) features = pf.map(String);
      } catch {
        features = [];
      }
      try {
        const pt = JSON.parse(course.tagsJson || '[]');
        if (Array.isArray(pt)) tags = pt.map(String);
      } catch {
        tags = [];
      }

      return {
        ...course,
        ...(isVideoManager
          ? {
              priceCents: 0,
              originalCents: null,
              notes: [],
              exams: [],
              _count: { enrollments: 0 },
            }
          : {}),
        subjects: decoratedSubjects,
        chapters: decoratedChapters,
        teacherIds,
        teachers,
        creatorProfileId: matchedCreator?.id || null,
        creator: matchedCreator
          ? {
              id: matchedCreator.id,
              slug: matchedCreator.slug,
              name: matchedCreator.name,
              subtitle: matchedCreator.subtitle,
              avatarUrl: matchedCreator.avatarUrl,
              badgeBg: matchedCreator.badgeBg,
              accentColor: matchedCreator.accentColor,
            }
          : null,
        features: isVideoManager ? [] : features,
        tags: isVideoManager ? [] : tags,
        stats: {
          totalSubjects: course.subjects.length,
          totalChapters: course.chapters.length,
          totalLessons,
          uploadedVideos,
          totalVideoBytes,
          totalNotes: isVideoManager ? 0 : course.notes.length,
          totalExams: isVideoManager ? 0 : course.exams.length,
        },
      };
    });

    return res.json({
      courses: enrichedCourses,
      storageMode: isR2Configured ? 'CLOUDFLARE_R2' : 'LOCAL',
    });
  } catch (err) {
    next(err);
  }
});

const mediaUrlSchema = z
  .string()
  .trim()
  .refine(
    (v) =>
      v.startsWith('http://') ||
      v.startsWith('https://') ||
      v.startsWith('/api/courses/media') ||
      v.startsWith('/'),
    'Must be a valid http(s) URL or uploaded media path'
  );

router.post('/courses', async (req, res, next) => {
  try {
    const data = z
      .object({
        title: z.string().min(2).max(160),
        slug: z.string().min(2).max(160).optional(),
        subtitle: z.string().max(260).optional(),
        description: z.string().min(2),
        className: z.string().max(80).optional(),
        batchName: z.string().max(80).optional(),
        thumbnailUrl: mediaUrlSchema.optional(),
        coverUrl: mediaUrlSchema.optional(),
        instructorName: z.string().max(240).optional(),
        instructorTitle: z.string().max(160).optional(),
        instructorAvatar: mediaUrlSchema.nullable().optional(),
        instructorBio: z.string().max(2000).nullable().optional(),
        teacherIds: z.array(z.string().min(1)).optional(),
        creatorProfileId: z.string().nullable().optional(),
        categoryId: z.string().optional(),
        level: z.enum(['Beginner', 'Intermediate', 'Advanced']).default('Intermediate'),
        language: z.string().min(2).max(40).default('Bangla'),
        priceCents: z.number().int().min(0).default(0),
        originalCents: z.number().int().min(0).nullable().optional(),
        isPremium: z.boolean().default(true),
        isFeatured: z.boolean().default(false),
        isPopular: z.boolean().default(false),
        isPublished: z.boolean().default(true),
        ratingAvg: z.number().min(1).max(5).optional(),
        ratingCount: z.number().int().min(0).optional(),
        features: z.array(z.string().min(1).max(200)).optional(),
        tags: z.array(z.string().min(1).max(80)).optional(),
        subjects: z.array(z.string().min(1).max(100)).optional(),
      })
      .parse(req.body);

    const resolvedCreator = await resolveCreatorAndCategoryForCourse({
      creatorProfileId: data.creatorProfileId,
      categoryId: data.categoryId,
    });
    const categoryId = resolvedCreator.categoryId;

    const baseSlug =
      (data.slug?.trim() || data.title)
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/(^-|-$)/g, '') || `course-${Date.now()}`;
    const existingSlug = await prisma.course.findUnique({ where: { slug: baseSlug } });
    const finalSlug = existingSlug ? `${baseSlug}-${Date.now().toString(36)}` : baseSlug;

    const cleanClass = data.className?.trim() || null;
    const cleanBatch = data.batchName?.trim() || null;
    const defaultThumb =
      data.thumbnailUrl ||
      'https://images.unsplash.com/photo-1555949963-aa79dcee981c?auto=format&fit=crop&w=900&q=80';
    const computedSubtitle =
      data.subtitle?.trim() ||
      [cleanClass, cleanBatch].filter(Boolean).join(' · ') ||
      data.title;

    const cleanSubjects = Array.from(
      new Set((data.subjects || []).map((s) => s.trim()).filter(Boolean))
    );
    const cleanFeatures =
      data.features && data.features.length > 0
        ? data.features.map((f) => f.trim()).filter(Boolean)
        : [
            'Subject-wise Classes, Notes & Exams',
            'Adaptive HD Streaming',
            'Chapter & Topic structured lectures',
          ];
    const cleanTags = (data.tags || []).map((t) => t.trim()).filter(Boolean);

    let leadName =
      (data.instructorName || '').trim() ||
      resolvedCreator.creator?.name ||
      'Learnix Academic Team';
    let leadTitle =
      (data.instructorTitle || '').trim() ||
      resolvedCreator.creator?.subtitle ||
      'Creator Platform';
    let leadAvatar = data.instructorAvatar || resolvedCreator.creator?.avatarUrl || null;
    let leadBio = data.instructorBio?.trim() || resolvedCreator.creator?.bio || null;

    if (data.teacherIds && data.teacherIds.length > 0) {
      const selectedTeachers = await prisma.creatorProfile.findMany({
        where: { id: { in: data.teacherIds }, kind: 'TEACHER' },
        orderBy: { sortOrder: 'asc' },
      });
      if (selectedTeachers.length > 0) {
        leadName = selectedTeachers.map((t) => t.name).join(', ');
        leadTitle = selectedTeachers[0].subtitle || leadTitle;
        leadAvatar = selectedTeachers[0].avatarUrl || leadAvatar;
        leadBio = selectedTeachers[0].bio || leadBio;
      }
    }

    const course = await prisma.course.create({
      data: {
        title: data.title.trim(),
        slug: finalSlug,
        subtitle: computedSubtitle,
        description: data.description.trim(),
        className: cleanClass,
        batchName: cleanBatch,
        thumbnailUrl: defaultThumb,
        coverUrl: data.coverUrl || defaultThumb,
        instructorName: leadName,
        instructorTitle: leadTitle,
        instructorAvatar: leadAvatar,
        instructorBio: leadBio,
        categoryId,
        level: data.level,
        language: data.language,
        priceCents: data.priceCents,
        originalCents:
          data.originalCents !== undefined && data.originalCents !== null
            ? Math.max(data.originalCents, data.priceCents)
            : null,
        isPremium: data.priceCents > 0 ? true : data.isPremium,
        isFeatured: data.isFeatured,
        isPopular: data.isPopular,
        isPublished: data.isPublished,
        ...(data.ratingAvg !== undefined ? { ratingAvg: data.ratingAvg } : {}),
        ...(data.ratingCount !== undefined ? { ratingCount: data.ratingCount } : {}),
        featuresJson: JSON.stringify(cleanFeatures),
        tagsJson: JSON.stringify(cleanTags),
        subjects: cleanSubjects.length
          ? {
              create: cleanSubjects.map((name, idx) => ({
                name,
                sortOrder: idx + 1,
              })),
            }
          : undefined,
      },
      include: { category: true, subjects: { orderBy: { sortOrder: 'asc' } } },
    });

    await syncCourseDirectoryBindings(
      course.id,
      data.teacherIds,
      resolvedCreator.creator?.id ?? data.creatorProfileId
    );

    return res.status(201).json({ course });
  } catch (err) {
    next(err);
  }
});

router.patch('/courses/:courseId', async (req, res, next) => {
  try {
    const courseId = String(req.params.courseId);
    const data = z
      .object({
        title: z.string().min(2).max(160).optional(),
        slug: z.string().min(2).max(160).optional(),
        subtitle: z.string().optional(),
        description: z.string().optional(),
        className: z.string().max(80).nullable().optional(),
        batchName: z.string().max(80).nullable().optional(),
        instructorName: z.string().min(2).max(240).optional(),
        instructorTitle: z.string().max(160).optional(),
        instructorAvatar: mediaUrlSchema.nullable().optional(),
        instructorBio: z.string().max(2000).nullable().optional(),
        teacherIds: z.array(z.string().min(1)).optional(),
        creatorProfileId: z.string().nullable().optional(),
        categoryId: z.string().min(1).optional(),
        level: z.enum(['Beginner', 'Intermediate', 'Advanced']).optional(),
        language: z.string().min(2).max(40).optional(),
        priceCents: z.number().int().min(0).optional(),
        originalCents: z.number().int().min(0).nullable().optional(),
        totalDurationSec: z.number().int().min(0).optional(),
        ratingAvg: z.number().min(1).max(5).optional(),
        ratingCount: z.number().int().min(0).optional(),
        features: z.array(z.string().min(1).max(200)).optional(),
        tags: z.array(z.string().min(1).max(80)).optional(),
        isPremium: z.boolean().optional(),
        isFeatured: z.boolean().optional(),
        isPopular: z.boolean().optional(),
        isPublished: z.boolean().optional(),
        thumbnailUrl: mediaUrlSchema.optional(),
        coverUrl: mediaUrlSchema.optional(),
      })
      .parse(req.body);

    const { teacherIds, creatorProfileId, features, tags, ...rest } = data;
    const updatePayload: Record<string, unknown> = { ...rest };

    let effectiveCreatorId = creatorProfileId;
    if (creatorProfileId !== undefined || rest.categoryId !== undefined) {
      const resolvedCreator = await resolveCreatorAndCategoryForCourse({
        creatorProfileId,
        categoryId: rest.categoryId,
      });
      updatePayload.categoryId = resolvedCreator.categoryId;
      effectiveCreatorId = resolvedCreator.creator?.id ?? creatorProfileId ?? null;

      // If no specific teachers are bound on lessons yet and no explicit instructorName was passed, reflect Creator branding
      if (!rest.instructorName && resolvedCreator.creator) {
        const lessonTeachersCount = await prisma.lesson.count({
          where: { chapter: { courseId }, teacherProfileId: { not: null } },
        });
        if (lessonTeachersCount === 0 && (!teacherIds || teacherIds.length === 0)) {
          updatePayload.instructorName = resolvedCreator.creator.name;
          updatePayload.instructorTitle = resolvedCreator.creator.subtitle || 'Creator Platform';
          if (rest.instructorAvatar === undefined) {
            updatePayload.instructorAvatar = resolvedCreator.creator.avatarUrl || null;
          }
          if (rest.instructorBio === undefined) {
            updatePayload.instructorBio = resolvedCreator.creator.bio || null;
          }
        }
      }
    }

    if (features !== undefined) {
      updatePayload.featuresJson = JSON.stringify(
        features.map((f) => f.trim()).filter(Boolean)
      );
    }
    if (tags !== undefined) {
      updatePayload.tagsJson = JSON.stringify(tags.map((t) => t.trim()).filter(Boolean));
    }

    if (teacherIds && teacherIds.length > 0 && !rest.instructorName) {
      const selectedTeachers = await prisma.creatorProfile.findMany({
        where: { id: { in: teacherIds }, kind: 'TEACHER' },
        orderBy: { sortOrder: 'asc' },
      });
      if (selectedTeachers.length > 0) {
        updatePayload.instructorName = selectedTeachers.map((t) => t.name).join(', ');
        if (!rest.instructorTitle && selectedTeachers[0].subtitle) {
          updatePayload.instructorTitle = selectedTeachers[0].subtitle;
        }
        if (rest.instructorAvatar === undefined && selectedTeachers[0].avatarUrl) {
          updatePayload.instructorAvatar = selectedTeachers[0].avatarUrl;
        }
      }
    }

    const course = await prisma.course.update({
      where: { id: courseId },
      data: updatePayload,
    });

    await syncCourseDirectoryBindings(courseId, teacherIds, effectiveCreatorId);

    return res.json({ course });
  } catch (err) {
    next(err);
  }
});

router.delete('/courses/:courseId', async (req, res, next) => {
  try {
    const courseId = String(req.params.courseId);
    const assets = await prisma.videoAsset.findMany({
      where: { lesson: { chapter: { courseId } } },
      select: { r2ObjectKey: true },
    });
    await prisma.course.delete({ where: { id: courseId } });
    for (const a of assets) {
      if (a.r2ObjectKey) await deleteStorageObject(a.r2ObjectKey);
    }
    return res.json({ message: 'Course deleted', removedVideos: assets.length });
  } catch (err) {
    next(err);
  }
});

// Subjects inside a Course (Create, Rename, Reorder, Delete)
router.post('/courses/:courseId/subjects', async (req, res, next) => {
  try {
    const data = z.object({ name: z.string().min(1).max(100) }).parse(req.body);
    const courseId = String(req.params.courseId);
    const count = await prisma.courseSubject.count({ where: { courseId } });
    const subject = await prisma.courseSubject.create({
      data: { courseId, name: data.name.trim(), sortOrder: count + 1 },
    });
    return res.status(201).json({ subject });
  } catch (err) {
    next(err);
  }
});

router.patch('/subjects/:subjectId', async (req, res, next) => {
  try {
    const data = z
      .object({
        name: z.string().min(1).max(100).optional(),
        sortOrder: z.number().int().min(0).optional(),
      })
      .parse(req.body);
    const subject = await prisma.courseSubject.update({
      where: { id: String(req.params.subjectId) },
      data: {
        ...(data.name !== undefined ? { name: data.name.trim() } : {}),
        ...(data.sortOrder !== undefined ? { sortOrder: data.sortOrder } : {}),
      },
    });
    return res.json({ subject });
  } catch (err) {
    next(err);
  }
});

router.post('/courses/:courseId/subjects/reorder', async (req, res, next) => {
  try {
    const { orderedIds } = z.object({ orderedIds: z.array(z.string().min(1)).min(1) }).parse(req.body);
    const courseId = String(req.params.courseId);
    await prisma.$transaction(
      orderedIds.map((id, idx) =>
        prisma.courseSubject.updateMany({
          where: { id, courseId },
          data: { sortOrder: idx + 1 },
        })
      )
    );
    return res.json({ ok: true, count: orderedIds.length });
  } catch (err) {
    next(err);
  }
});

router.delete('/subjects/:subjectId', async (req, res, next) => {
  try {
    await prisma.courseSubject.delete({ where: { id: String(req.params.subjectId) } });
    return res.json({ message: 'Subject deleted' });
  } catch (err) {
    next(err);
  }
});

// Notes inside a Course / Subject / Chapter
router.post('/courses/:courseId/notes', async (req, res, next) => {
  try {
    const data = z
      .object({
        title: z.string().min(2).max(180),
        subjectId: z.string().nullable().optional(),
        chapterId: z.string().nullable().optional(),
        topic: z.string().max(160).nullable().optional(),
        description: z.string().max(1000).nullable().optional(),
        fileUrl: mediaUrlSchema.nullable().optional(),
        content: z.string().nullable().optional(),
      })
      .parse(req.body);

    const courseId = String(req.params.courseId);
    const count = await prisma.courseNote.count({ where: { courseId } });
    const note = await prisma.courseNote.create({
      data: {
        courseId,
        subjectId: data.subjectId || null,
        chapterId: data.chapterId || null,
        title: data.title.trim(),
        topic: data.topic?.trim() || null,
        description: data.description?.trim() || null,
        fileUrl: data.fileUrl || null,
        content: data.content?.trim() || null,
        sortOrder: count + 1,
      },
    });
    return res.status(201).json({ note });
  } catch (err) {
    next(err);
  }
});

router.patch('/notes/:noteId', async (req, res, next) => {
  try {
    const data = z
      .object({
        title: z.string().min(1).max(180).optional(),
        subjectId: z.string().nullable().optional(),
        chapterId: z.string().nullable().optional(),
        topic: z.string().max(160).nullable().optional(),
        description: z.string().max(1000).nullable().optional(),
        fileUrl: mediaUrlSchema.nullable().optional(),
        content: z.string().nullable().optional(),
        sortOrder: z.number().int().optional(),
      })
      .parse(req.body);
    const note = await prisma.courseNote.update({
      where: { id: String(req.params.noteId) },
      data,
    });
    return res.json({ note });
  } catch (err) {
    next(err);
  }
});

router.delete('/notes/:noteId', async (req, res, next) => {
  try {
    await prisma.courseNote.delete({ where: { id: String(req.params.noteId) } });
    return res.json({ message: 'Note deleted' });
  } catch (err) {
    next(err);
  }
});

// Chapters & Lessons
router.post('/courses/:courseId/chapters', async (req, res, next) => {
  try {
    const data = z
      .object({
        title: z.string().min(2).max(160),
        description: z.string().optional(),
        subjectId: z.string().nullable().optional(),
      })
      .parse(req.body);
    const courseId = String(req.params.courseId);
    const count = await prisma.chapter.count({ where: { courseId } });
    const chapter = await prisma.chapter.create({
      data: {
        courseId,
        subjectId: data.subjectId || null,
        title: data.title.trim(),
        description: data.description?.trim(),
        sortOrder: count + 1,
      },
    });
    return res.status(201).json({ chapter });
  } catch (err) {
    next(err);
  }
});

router.patch('/chapters/:chapterId', async (req, res, next) => {
  try {
    const data = z
      .object({
        title: z.string().min(1).max(160).optional(),
        description: z.string().nullable().optional(),
        subjectId: z.string().nullable().optional(),
        sortOrder: z.number().int().min(0).optional(),
      })
      .parse(req.body);
    const chapter = await prisma.chapter.update({
      where: { id: String(req.params.chapterId) },
      data: {
        ...(data.title !== undefined ? { title: data.title.trim() } : {}),
        ...(data.description !== undefined ? { description: data.description?.trim() || null } : {}),
        ...(data.subjectId !== undefined ? { subjectId: data.subjectId } : {}),
        ...(data.sortOrder !== undefined ? { sortOrder: data.sortOrder } : {}),
      },
    });
    return res.json({ chapter });
  } catch (err) {
    next(err);
  }
});

router.post('/courses/:courseId/chapters/reorder', async (req, res, next) => {
  try {
    const { orderedIds } = z.object({ orderedIds: z.array(z.string().min(1)).min(1) }).parse(req.body);
    const courseId = String(req.params.courseId);
    await prisma.$transaction(
      orderedIds.map((id, idx) =>
        prisma.chapter.updateMany({
          where: { id, courseId },
          data: { sortOrder: idx + 1 },
        })
      )
    );
    return res.json({ ok: true, count: orderedIds.length });
  } catch (err) {
    next(err);
  }
});

router.delete('/chapters/:chapterId', async (req, res, next) => {
  try {
    const chapterId = String(req.params.chapterId);
    const assets = await prisma.videoAsset.findMany({
      where: { lesson: { chapterId } },
      select: { r2ObjectKey: true },
    });
    await prisma.chapter.delete({ where: { id: chapterId } });
    for (const a of assets) {
      if (a.r2ObjectKey) await deleteStorageObject(a.r2ObjectKey);
    }
    return res.json({ message: 'Chapter deleted', removedVideos: assets.length });
  } catch (err) {
    next(err);
  }
});

router.post('/chapters/:chapterId/lessons', async (req: AuthRequest, res, next) => {
  try {
    const data = z
      .object({
        title: z.string().min(2).max(160),
        description: z.string().optional(),
        topic: z.string().max(160).optional(),
        teacherProfileId: z.string().nullable().optional(),
        lectureNumber: z.number().int().min(1).default(1),
        thumbnailUrl: mediaUrlSchema.nullable().optional(),
        durationSec: z.number().int().min(0).default(600),
        isDemo: z.boolean().default(false),
        allowDownload: z.boolean().default(true),
        hlsManifestUrl: z.string().optional(),
      })
      .parse(req.body);

    const chapterId = String(req.params.chapterId);
    const chRow = await prisma.chapter.findUnique({
      where: { id: chapterId },
      select: { courseId: true },
    });
    const cleanTeacherId = data.teacherProfileId?.trim() || null;
    const count = await prisma.lesson.count({ where: { chapterId } });
    const lesson = await prisma.lesson.create({
      data: {
        chapterId,
        teacherProfileId: cleanTeacherId,
        uploadedById: req.user?.sub || null,
        title: data.title.trim(),
        description: data.description?.trim(),
        topic: data.topic?.trim() || null,
        lectureNumber: data.lectureNumber || count + 1,
        thumbnailUrl: data.thumbnailUrl || null,
        durationSec: data.durationSec,
        isDemo: data.isDemo,
        allowDownload: data.allowDownload,
        sortOrder: count + 1,
        videoAsset: data.hlsManifestUrl
          ? {
              create: {
                storageProvider: 'EXTERNAL_HLS',
                r2ObjectKey: `external/${Date.now()}.m3u8`,
                hlsManifestKey: data.hlsManifestUrl,
                encryptionKeyHex: crypto.randomBytes(16).toString('hex'),
                processingStatus: 'READY',
              },
            }
          : undefined,
      },
      include: { videoAsset: true },
    });
    if (chRow?.courseId && cleanTeacherId) {
      await ensureTeacherLinkedToCourse(chRow.courseId, cleanTeacherId);
    }
    return res.status(201).json({ lesson });
  } catch (err) {
    next(err);
  }
});

// Structured Video Publish (Course -> Subject -> Chapter -> Topic -> Lecture No -> Video Asset)
router.post('/videos/publish', async (req: AuthRequest, res, next) => {
  try {
    const data = z
      .object({
        courseId: z.string().min(1),
        subjectId: z.string().nullable().optional(),
        newSubjectName: z.string().max(100).optional(),
        chapterId: z.string().nullable().optional(),
        newChapterTitle: z.string().max(160).optional(),
        lessonId: z.string().nullable().optional(),
        teacherProfileId: z.string().nullable().optional(),
        title: z.string().min(2).max(180),
        description: z.string().max(2000).optional(),
        topic: z.string().max(160).optional(),
        lectureNumber: z.number().int().min(1).default(1),
        thumbnailUrl: mediaUrlSchema.nullable().optional(),
        durationSec: z.number().int().min(0).default(0),
        isDemo: z.boolean().default(false),
        objectKey: z.string().min(1),
        mimeType: z.string().default('video/mp4'),
        fileSizeBytes: z.number().int().min(0).default(0),
        hlsManifestKey: z.string().optional(),
        sourceWidth: z.number().int().min(0).max(16384).optional(),
        sourceHeight: z.number().int().min(0).max(16384).optional(),
        qualities: z.array(z.string().min(2).max(20)).max(12).optional(),
      })
      .parse(req.body);

    const buildQualityLadderFromDimensions = (w: number, h: number): string[] => {
      const standard = [1080, 720, 480, 360, 144];
      if (!h || h <= 0) {
        return ['Auto', ...standard.map((t) => `${t}p`)];
      }
      const shortEdge = w > 0 && h > 0 ? Math.min(w, h) : h;
      let maxTier = shortEdge;
      if (shortEdge >= 120 && shortEdge <= 180) maxTier = 144;
      else if (shortEdge > 180 && shortEdge <= 270) maxTier = 240;
      else if (shortEdge > 270 && shortEdge <= 400) maxTier = 360;
      else if (shortEdge > 400 && shortEdge <= 560) maxTier = 480;
      else if (shortEdge >= 640 && shortEdge <= 820) maxTier = 720;
      else if (shortEdge >= 960 && shortEdge <= 1160) maxTier = 1080;

      const tiers = standard.filter((t) => t <= maxTier);
      if (maxTier >= 120 && !tiers.includes(maxTier)) {
        tiers.push(maxTier);
        tiers.sort((a, b) => b - a);
      }
      if (tiers.length === 0) tiers.push(144);
      return ['Auto', ...tiers.map((t) => `${t}p`)];
    };

    const resolvedQualities: string[] | null = (() => {
      if (data.qualities && data.qualities.length > 0) {
        const uniq = Array.from(new Set(['Auto', ...data.qualities.filter((q) => q !== 'Auto')]));
        return uniq;
      }
      if (data.sourceHeight && data.sourceHeight > 0 && !data.hlsManifestKey) {
        return buildQualityLadderFromDimensions(data.sourceWidth || 0, data.sourceHeight);
      }
      if (!data.hlsManifestKey && !data.objectKey.toLowerCase().endsWith('.m3u8')) {
        return ['Auto', '1080p', '720p', '480p', '360p', '144p'];
      }
      return null;
    })();

    const course = await prisma.course.findUnique({ where: { id: data.courseId } });
    if (!course) return res.status(404).json({ error: 'Course not found' });

    let subjectId = data.subjectId || null;
    if (!subjectId && data.newSubjectName?.trim()) {
      const subCount = await prisma.courseSubject.count({ where: { courseId: course.id } });
      const createdSub = await prisma.courseSubject.create({
        data: { courseId: course.id, name: data.newSubjectName.trim(), sortOrder: subCount + 1 },
      });
      subjectId = createdSub.id;
    }

    let chapterId = data.chapterId || null;
    if (!chapterId) {
      const chTitle = data.newChapterTitle?.trim() || 'Chapter 1';
      const chCount = await prisma.chapter.count({ where: { courseId: course.id } });
      const createdCh = await prisma.chapter.create({
        data: {
          courseId: course.id,
          subjectId,
          title: chTitle,
          sortOrder: chCount + 1,
        },
      });
      chapterId = createdCh.id;
    }

    const verification = await verifyObjectExists(data.objectKey);
    const provider = isR2Configured ? 'R2' : 'LOCAL';

    const cleanTeacherId =
      data.teacherProfileId !== undefined ? data.teacherProfileId?.trim() || null : undefined;
    let lesson;
    if (data.lessonId) {
      if (req.user?.role === 'VIDEO_MANAGER') {
        const targetLesson = await prisma.lesson.findUnique({
          where: { id: data.lessonId },
          select: { id: true, uploadedById: true },
        });
        if (!targetLesson || targetLesson.uploadedById !== req.user.sub) {
          return res.status(403).json({
            error: 'You can only replace or edit videos uploaded from your own account.',
          });
        }
      }
      lesson = await prisma.lesson.update({
        where: { id: data.lessonId },
        data: {
          chapterId,
          ...(cleanTeacherId !== undefined ? { teacherProfileId: cleanTeacherId } : {}),
          title: data.title.trim(),
          description: data.description?.trim() || null,
          topic: data.topic?.trim() || null,
          lectureNumber: data.lectureNumber,
          thumbnailUrl: data.thumbnailUrl || undefined,
          durationSec: data.durationSec || undefined,
          isDemo: data.isDemo,
        },
      });
    } else {
      const lessonCount = await prisma.lesson.count({ where: { chapterId } });
      lesson = await prisma.lesson.create({
        data: {
          chapterId,
          teacherProfileId: cleanTeacherId ?? null,
          uploadedById: req.user?.sub || null,
          title: data.title.trim(),
          description: data.description?.trim() || null,
          topic: data.topic?.trim() || null,
          lectureNumber: data.lectureNumber,
          thumbnailUrl: data.thumbnailUrl || null,
          durationSec: data.durationSec,
          isDemo: data.isDemo,
          sortOrder: lessonCount + 1,
        },
      });
    }

    if (cleanTeacherId) {
      await ensureTeacherLinkedToCourse(course.id, cleanTeacherId);
    }

    const asset = await prisma.videoAsset.upsert({
      where: { lessonId: lesson.id },
      update: {
        storageProvider: provider,
        r2ObjectKey: data.objectKey,
        hlsManifestKey: data.hlsManifestKey || null,
        mimeType: data.mimeType,
        fileSizeBytes: verification.size || data.fileSizeBytes,
        ...(resolvedQualities ? { qualitiesJson: JSON.stringify(resolvedQualities) } : {}),
        processingStatus: 'READY',
        processingError: null,
      },
      create: {
        lessonId: lesson.id,
        storageProvider: provider,
        r2ObjectKey: data.objectKey,
        hlsManifestKey: data.hlsManifestKey || null,
        encryptionKeyHex: crypto.randomBytes(16).toString('hex'),
        mimeType: data.mimeType,
        fileSizeBytes: verification.size || data.fileSizeBytes,
        ...(resolvedQualities ? { qualitiesJson: JSON.stringify(resolvedQualities) } : {}),
        processingStatus: 'READY',
      },
    });

    invalidateStorageUsageCache();
    return res.status(201).json({
      lesson,
      asset,
      subjectId,
      chapterId,
      verifiedInStorage: verification.exists,
    });
  } catch (err) {
    next(err);
  }
});

// Extract Video Title & Thumbnail from any remote link (and store thumbnail into R2)
router.post('/videos/extract-link-meta', async (req, res, next) => {
  try {
    const { url, courseId } = z
      .object({
        url: z.string().trim().url('Enter a valid http(s) link'),
        courseId: z.string().trim().optional(),
      })
      .parse(req.body || {});

    const meta = await extractRemoteVideoMetadata(url);
    const storedThumb = meta.thumbnailUrl
      ? await ingestRemoteThumbnailToR2(meta.thumbnailUrl, courseId || 'general')
      : null;

    return res.json({
      title: meta.title,
      thumbnailUrl: storedThumb,
      directVideoUrl: meta.directVideoUrl,
      isHls: meta.isHls,
    });
  } catch (err) {
    next(err);
  }
});

// Import & publish a video directly from a remote video / HLS link with auto-extracted title & thumbnail
router.post('/videos/import-link', async (req: AuthRequest, res, next) => {
  try {
    const data = z
      .object({
        videoUrl: z.string().trim().url('Enter a valid http(s) video link'),
        courseId: z.string().min(1),
        subjectId: z.string().nullable().optional(),
        newSubjectName: z.string().max(100).optional(),
        chapterId: z.string().nullable().optional(),
        newChapterTitle: z.string().max(160).optional(),
        lessonId: z.string().nullable().optional(),
        teacherProfileId: z.string().nullable().optional(),
        title: z.string().max(180).optional(),
        description: z.string().max(2000).optional(),
        topic: z.string().max(160).optional(),
        lectureNumber: z.number().int().min(1).default(1),
        thumbnailUrl: z.string().nullable().optional(),
        durationSec: z.number().int().min(0).default(0),
        isDemo: z.boolean().default(false),
      })
      .parse(req.body || {});

    const course = await prisma.course.findUnique({ where: { id: data.courseId } });
    if (!course) return res.status(404).json({ error: 'Course not found' });

    const meta = await extractRemoteVideoMetadata(data.videoUrl);
    const resolvedTitle = (data.title || '').trim() || meta.title || `Lecture ${data.lectureNumber}`;
    let resolvedThumb = (data.thumbnailUrl || '').trim() || meta.thumbnailUrl || null;
    if (resolvedThumb && /^https?:\/\//i.test(resolvedThumb)) {
      resolvedThumb = await ingestRemoteThumbnailToR2(resolvedThumb, course.id);
    }

    let subjectId = data.subjectId || null;
    if (!subjectId && data.newSubjectName?.trim()) {
      const subCount = await prisma.courseSubject.count({ where: { courseId: course.id } });
      const createdSub = await prisma.courseSubject.create({
        data: { courseId: course.id, name: data.newSubjectName.trim(), sortOrder: subCount + 1 },
      });
      subjectId = createdSub.id;
    }

    let chapterId = data.chapterId || null;
    if (!chapterId) {
      const chTitle = data.newChapterTitle?.trim() || 'Chapter 1';
      const chCount = await prisma.chapter.count({ where: { courseId: course.id } });
      const createdCh = await prisma.chapter.create({
        data: {
          courseId: course.id,
          subjectId,
          title: chTitle,
          sortOrder: chCount + 1,
        },
      });
      chapterId = createdCh.id;
    }

    const streamTargetUrl = meta.directVideoUrl || data.videoUrl;
    let storageProvider: 'R2' | 'LOCAL' | 'EXTERNAL_HLS' = isR2Configured ? 'R2' : 'LOCAL';
    let objectKey = '';
    let hlsManifestKey: string | null = null;
    let fileSizeBytes = 0;
    let mimeType = 'video/mp4';

    let importedQualities: string[] = ['Auto', '1080p', '720p', '480p', '360p', '144p'];
    if (meta.isHls || /\.m3u8(\?|$)/i.test(streamTargetUrl)) {
      storageProvider = 'EXTERNAL_HLS';
      hlsManifestKey = streamTargetUrl;
      objectKey = `external/${Date.now()}.m3u8`;
      mimeType = 'application/vnd.apple.mpegurl';
      try {
        const mResp = await fetch(streamTargetUrl, {
          headers: { 'User-Agent': 'LearnixMediaIngest/1.0' },
        });
        if (mResp.ok) {
          const mText = await mResp.text();
          const heights = new Set<number>();
          for (const m of mText.matchAll(/RESOLUTION=(\d+)x(\d+)/gi)) {
            const w = Number(m[1] || 0);
            const h = Number(m[2] || 0);
            const shortEdge = w > 0 && h > 0 ? Math.min(w, h) : h;
            let norm = shortEdge;
            if (shortEdge >= 120 && shortEdge <= 180) norm = 144;
            else if (shortEdge > 180 && shortEdge <= 270) norm = 240;
            else if (shortEdge > 270 && shortEdge <= 400) norm = 360;
            else if (shortEdge > 400 && shortEdge <= 560) norm = 480;
            else if (shortEdge >= 640 && shortEdge <= 820) norm = 720;
            else if (shortEdge >= 960 && shortEdge <= 1160) norm = 1080;
            if (norm >= 120) heights.add(norm);
          }
          if (heights.size > 0) {
            importedQualities = [
              'Auto',
              ...Array.from(heights)
                .sort((a, b) => b - a)
                .map((h) => `${h}p`),
            ];
          }
        }
      } catch {
        // non-blocking HLS manifest probe
      }
    } else {
      const remoteResp = await fetch(streamTargetUrl, {
        headers: { 'User-Agent': 'LearnixMediaIngest/1.0' },
      });
      if (!remoteResp.ok || !remoteResp.body) {
        return res.status(400).json({
          error: `Unable to fetch video from link (${remoteResp.status}). Provide a direct MP4/WebM/HLS video URL.`,
        });
      }
      const remoteCt = (remoteResp.headers.get('content-type') || 'video/mp4')
        .split(';')[0]
        .trim();
      if (remoteCt.includes('text/html')) {
        return res.status(400).json({
          error:
            'This webpage link does not expose a direct video stream. Extracted title & thumbnail are ready — upload the video file or paste a direct MP4/HLS link.',
          extracted: { title: resolvedTitle, thumbnailUrl: resolvedThumb },
        });
      }
      const estLen = Number(remoteResp.headers.get('content-length') || 0);
      const ext = remoteCt.includes('webm')
        ? 'webm'
        : remoteCt.includes('quicktime')
          ? 'mov'
          : 'mp4';
      const safeCourseFolder = course.id.replace(/[^a-zA-Z0-9_-]/g, '_') || 'general';
      const rawKey = `courses/${safeCourseFolder}/videos/${Date.now()}-link-import.${ext}`;
      const stored = await uploadReadableStreamToStoragePool({
        rawKey,
        stream: Readable.fromWeb(remoteResp.body as any),
        contentType: remoteCt.startsWith('video/') ? remoteCt : 'video/mp4',
        estimatedSizeBytes: Number.isFinite(estLen) && estLen > 0 ? estLen : undefined,
      });
      storageProvider = stored.provider;
      objectKey = stored.objectKey;
      fileSizeBytes = stored.fileSizeBytes;
      mimeType = stored.contentType;
    }

    const cleanLinkTeacherId =
      data.teacherProfileId !== undefined ? data.teacherProfileId?.trim() || null : undefined;
    let lesson;
    if (data.lessonId) {
      if (req.user?.role === 'VIDEO_MANAGER') {
        const targetLesson = await prisma.lesson.findUnique({
          where: { id: data.lessonId },
          select: { id: true, uploadedById: true },
        });
        if (!targetLesson || targetLesson.uploadedById !== req.user.sub) {
          return res.status(403).json({
            error: 'You can only replace or edit videos uploaded from your own account.',
          });
        }
      }
      lesson = await prisma.lesson.update({
        where: { id: data.lessonId },
        data: {
          chapterId,
          ...(cleanLinkTeacherId !== undefined ? { teacherProfileId: cleanLinkTeacherId } : {}),
          title: resolvedTitle,
          description: data.description?.trim() || null,
          topic: data.topic?.trim() || null,
          lectureNumber: data.lectureNumber,
          ...(resolvedThumb ? { thumbnailUrl: resolvedThumb } : {}),
          ...(data.durationSec > 0 ? { durationSec: data.durationSec } : {}),
          isDemo: data.isDemo,
        },
      });
    } else {
      const lessonCount = await prisma.lesson.count({ where: { chapterId } });
      lesson = await prisma.lesson.create({
        data: {
          chapterId,
          teacherProfileId: cleanLinkTeacherId ?? null,
          uploadedById: req.user?.sub || null,
          title: resolvedTitle,
          description: data.description?.trim() || null,
          topic: data.topic?.trim() || null,
          lectureNumber: data.lectureNumber,
          thumbnailUrl: resolvedThumb || course.thumbnailUrl || null,
          durationSec: data.durationSec,
          isDemo: data.isDemo,
          sortOrder: lessonCount + 1,
        },
      });
    }

    if (cleanLinkTeacherId) {
      await ensureTeacherLinkedToCourse(course.id, cleanLinkTeacherId);
    }

    const asset = await prisma.videoAsset.upsert({
      where: { lessonId: lesson.id },
      update: {
        storageProvider,
        r2ObjectKey: objectKey,
        hlsManifestKey,
        mimeType,
        fileSizeBytes,
        qualitiesJson: JSON.stringify(importedQualities),
        processingStatus: 'READY',
        processingError: null,
      },
      create: {
        lessonId: lesson.id,
        storageProvider,
        r2ObjectKey: objectKey,
        hlsManifestKey,
        encryptionKeyHex: crypto.randomBytes(16).toString('hex'),
        mimeType,
        fileSizeBytes,
        qualitiesJson: JSON.stringify(importedQualities),
        processingStatus: 'READY',
      },
    });

    invalidateStorageUsageCache();
    return res.status(201).json({
      lesson,
      asset,
      subjectId,
      chapterId,
    });
  } catch (err) {
    next(err);
  }
});

router.get('/payment-gateways', async (_req, res, next) => {
  try {
    const [gateways, cfg] = await Promise.all([getPaymentGatewayNumbers(), getPlatformConfig()]);
    return res.json({
      gateways: {
        ...gateways,
        paymentsEnabled: cfg.paymentsEnabled,
        bkashEnabled: cfg.bkashEnabled,
        nagadEnabled: cfg.nagadEnabled,
        walletEnabled: cfg.walletEnabled,
      },
    });
  } catch (err) {
    next(err);
  }
});

router.put('/payment-gateways', async (req, res, next) => {
  try {
    const body = z
      .object({
        bkashNumber: z.string().trim().min(6).max(30),
        nagadNumber: z.string().trim().min(6).max(30),
        paymentsEnabled: z.boolean().optional(),
        bkashEnabled: z.boolean().optional(),
        nagadEnabled: z.boolean().optional(),
        walletEnabled: z.boolean().optional(),
      })
      .parse(req.body || {});

    const [gateways, cfg] = await Promise.all([
      updatePaymentGatewayNumbers({
        bkashNumber: body.bkashNumber,
        nagadNumber: body.nagadNumber,
      }),
      updatePlatformConfig({
        ...(body.paymentsEnabled !== undefined ? { paymentsEnabled: body.paymentsEnabled } : {}),
        ...(body.bkashEnabled !== undefined ? { bkashEnabled: body.bkashEnabled } : {}),
        ...(body.nagadEnabled !== undefined ? { nagadEnabled: body.nagadEnabled } : {}),
        ...(body.walletEnabled !== undefined ? { walletEnabled: body.walletEnabled } : {}),
      }),
    ]);

    return res.json({
      gateways: {
        ...gateways,
        paymentsEnabled: cfg.paymentsEnabled,
        bkashEnabled: cfg.bkashEnabled,
        nagadEnabled: cfg.nagadEnabled,
        walletEnabled: cfg.walletEnabled,
      },
      message: 'bKash & Nagad numbers and payment options updated.',
    });
  } catch (err) {
    next(err);
  }
});

router.patch('/lessons/:lessonId', async (req: AuthRequest, res, next) => {
  try {
    const lessonId = String(req.params.lessonId);
    if (req.user?.role === 'VIDEO_MANAGER') {
      const targetLesson = await prisma.lesson.findUnique({
        where: { id: lessonId },
        select: { id: true, uploadedById: true },
      });
      if (!targetLesson || targetLesson.uploadedById !== req.user.sub) {
        return res.status(403).json({
          error: 'You can only edit videos uploaded from your own account.',
        });
      }
    }
    const data = z
      .object({
        title: z.string().min(1).max(180).optional(),
        description: z.string().max(2000).nullable().optional(),
        topic: z.string().max(160).nullable().optional(),
        teacherProfileId: z.string().nullable().optional(),
        lectureNumber: z.number().int().min(1).optional(),
        sortOrder: z.number().int().min(0).optional(),
        durationSec: z.number().int().min(0).optional(),
        chapterId: z.string().min(1).optional(),
        thumbnailUrl: mediaUrlSchema.nullable().optional(),
        isDemo: z.boolean().optional(),
        isPublished: z.boolean().optional(),
        allowDownload: z.boolean().optional(),
      })
      .parse(req.body);

    const lesson = await prisma.lesson.update({
      where: { id: String(req.params.lessonId) },
      data: {
        ...(data.title !== undefined ? { title: data.title.trim() } : {}),
        ...(data.description !== undefined ? { description: data.description?.trim() || null } : {}),
        ...(data.topic !== undefined ? { topic: data.topic?.trim() || null } : {}),
        ...(data.teacherProfileId !== undefined
          ? { teacherProfileId: data.teacherProfileId?.trim() || null }
          : {}),
        ...(data.lectureNumber !== undefined ? { lectureNumber: data.lectureNumber } : {}),
        ...(data.sortOrder !== undefined ? { sortOrder: data.sortOrder } : {}),
        ...(data.durationSec !== undefined ? { durationSec: data.durationSec } : {}),
        ...(data.chapterId !== undefined ? { chapterId: data.chapterId } : {}),
        ...(data.thumbnailUrl !== undefined ? { thumbnailUrl: data.thumbnailUrl } : {}),
        ...(data.isDemo !== undefined ? { isDemo: data.isDemo } : {}),
        ...(data.isPublished !== undefined ? { isPublished: data.isPublished } : {}),
        ...(data.allowDownload !== undefined ? { allowDownload: data.allowDownload } : {}),
      },
      include: { videoAsset: true, chapter: { select: { courseId: true } } },
    });
    if (data.teacherProfileId !== undefined && lesson.chapter?.courseId) {
      await ensureTeacherLinkedToCourse(lesson.chapter.courseId, lesson.teacherProfileId);
    }
    return res.json({ lesson });
  } catch (err) {
    next(err);
  }
});

router.post('/chapters/:chapterId/lessons/reorder', async (req, res, next) => {
  try {
    const { orderedIds } = z.object({ orderedIds: z.array(z.string().min(1)).min(1) }).parse(req.body);
    const chapterId = String(req.params.chapterId);
    await prisma.$transaction(
      orderedIds.map((id, idx) =>
        prisma.lesson.updateMany({
          where: { id, chapterId },
          data: { sortOrder: idx + 1, lectureNumber: idx + 1 },
        })
      )
    );
    return res.json({ ok: true, count: orderedIds.length });
  } catch (err) {
    next(err);
  }
});

router.delete('/lessons/:lessonId/video', async (req: AuthRequest, res, next) => {
  try {
    const lessonId = String(req.params.lessonId);
    if (req.user?.role === 'VIDEO_MANAGER') {
      const targetLesson = await prisma.lesson.findUnique({
        where: { id: lessonId },
        select: { id: true, uploadedById: true },
      });
      if (!targetLesson || targetLesson.uploadedById !== req.user.sub) {
        return res.status(403).json({
          error: 'You can only remove videos uploaded from your own account.',
        });
      }
    }
    const asset = await prisma.videoAsset.findUnique({ where: { lessonId } });
    if (!asset) {
      return res.status(404).json({ error: 'No video attached to this lesson' });
    }
    await prisma.videoAsset.delete({ where: { lessonId } });
    if (asset.r2ObjectKey) {
      await deleteStorageObject(asset.r2ObjectKey);
    }
    return res.json({ message: 'Video removed from lesson and storage freed' });
  } catch (err) {
    next(err);
  }
});

router.delete('/lessons/:lessonId', async (req: AuthRequest, res, next) => {
  try {
    const lessonId = String(req.params.lessonId);
    if (req.user?.role === 'VIDEO_MANAGER') {
      const targetLesson = await prisma.lesson.findUnique({
        where: { id: lessonId },
        select: { id: true, uploadedById: true },
      });
      if (!targetLesson || targetLesson.uploadedById !== req.user.sub) {
        return res.status(403).json({
          error: 'You can only delete videos uploaded from your own account.',
        });
      }
    }
    const asset = await prisma.videoAsset.findUnique({ where: { lessonId } });
    await prisma.lesson.delete({ where: { id: lessonId } });
    if (asset?.r2ObjectKey) {
      await deleteStorageObject(asset.r2ObjectKey);
    }
    return res.json({ message: 'Lesson deleted' });
  } catch (err) {
    next(err);
  }
});

// ------------------------------------------------------------
// 3. Cloudflare R2 Secure Direct & Multipart Upload Pipeline
//    (Enforces <10 GB Free-Tier Safe Storage Cap: 9.5 GB hard limit)
// ------------------------------------------------------------
router.get('/storage-usage', async (_req, res, next) => {
  try {
    const usage = await getStorageUsage(true);
    return res.json({ usage });
  } catch (err) {
    next(err);
  }
});

router.post('/storage-pools', async (req, res) => {
  try {
    const body = z
      .object({
        apiToken: z.string().trim().min(10, 'Cloudflare API Token is required'),
        globalApiKey: z.string().trim().optional(),
        email: z.string().trim().optional(),
        bucketName: z.string().trim().max(63).optional(),
        label: z.string().trim().max(80).optional(),
      })
      .parse(req.body || {});

    const result = await provisionAndAddCloudflareR2Pool(body);
    return res.status(201).json({
      message: `Connected ${result.pool.label} (${result.pool.bucketName}) successfully.`,
      pool: result.pool,
      usage: result.usage,
    });
  } catch (err) {
    const msg =
      err instanceof z.ZodError
        ? err.errors[0]?.message || 'Invalid Cloudflare storage input'
        : err instanceof Error
          ? err.message
          : 'Failed to connect Cloudflare R2 storage pool';
    return res.status(400).json({ error: msg });
  }
});

router.delete('/storage-pools/:poolId', async (req, res) => {
  try {
    const poolId = String(req.params.poolId || '').trim();
    const usage = await removeDynamicR2Pool(poolId);
    return res.json({ message: 'Dynamic storage pool removed.', usage });
  } catch (err) {
    return res.status(400).json({
      error: err instanceof Error ? err.message : 'Unable to remove storage pool',
    });
  }
});

router.get('/auto-upload-info', (_req, res) => {
  const baseUrl = env.clientUrl.replace(/\/$/, '');
  return res.json({
    headerName: 'X-Learnix-Upload-Secret',
    secretKey: getAutoUploadSecret(),
    structureUrl: `${baseUrl}/api/auto-upload/structure`,
    videoUploadUrl: `${baseUrl}/api/auto-upload/video`,
    serverUpdateUrl: `${baseUrl}/api/auto-upload/server-update`,
  });
});

router.post('/uploads/small-asset', smallAssetUpload.single('file'), async (req: AuthRequest, res, next) => {
  try {
    if (!req.file || !req.file.buffer || req.file.buffer.length === 0) {
      return res.status(400).json({ error: 'No file provided for upload' });
    }

    const scopeRaw = String(req.body?.scope || 'thumbnail').trim().toLowerCase();
    if (req.user?.role === 'VIDEO_MANAGER' && scopeRaw !== 'thumbnail') {
      return res.status(403).json({ error: 'Video Uploader accounts can only upload lecture thumbnails.' });
    }
    const scope = ['creator', 'teacher', 'thumbnail', 'cover', 'resource'].includes(scopeRaw)
      ? scopeRaw
      : 'thumbnail';
    const targetId = String(req.body?.targetId || req.body?.courseId || 'general')
      .replace(/[^a-zA-Z0-9_-]/g, '_')
      .slice(0, 64) || 'general';
    const safeName = (req.file.originalname || 'asset.bin')
      .replace(/[^a-zA-Z0-9._-]/g, '_')
      .slice(0, 120);

    let rawKey: string;
    if (scope === 'creator') {
      rawKey = `creators/avatars/${Date.now()}-${safeName}`;
    } else if (scope === 'teacher') {
      rawKey = `teachers/avatars/${Date.now()}-${safeName}`;
    } else if (scope === 'cover') {
      rawKey = `courses/${targetId}/covers/${Date.now()}-${safeName}`;
    } else if (scope === 'resource') {
      rawKey = `courses/${targetId}/resources/${Date.now()}-${safeName}`;
    } else {
      rawKey = `courses/${targetId}/thumbnails/${Date.now()}-${safeName}`;
    }

    const uploaded = await uploadSmallDataFirstFit({
      rawKey,
      buffer: req.file.buffer,
      contentType: req.file.mimetype || 'application/octet-stream',
      cacheControl: 'public, max-age=31536000, s-maxage=31536000, immutable',
    });

    if (uploaded.contentType.startsWith('image/')) {
      primeMediaEdgeCache(uploaded.objectKey, req.file.buffer, uploaded.contentType);
    }

    const publicMediaUrl = `/api/courses/media?key=${encodeURIComponent(uploaded.objectKey)}`;

    return res.status(201).json({
      publicMediaUrl,
      objectKey: uploaded.objectKey,
      poolId: uploaded.poolId,
      poolIndex: uploaded.poolIndex,
      fileSizeBytes: uploaded.fileSizeBytes,
      contentType: uploaded.contentType,
    });
  } catch (err) {
    if (err instanceof StorageQuotaExceededError) {
      return res.status(413).json({ error: err.message, usage: err.usage });
    }
    next(err);
  }
});

router.post('/uploads/presign', async (req: AuthRequest, res, next) => {
  try {
    const data = z
      .object({
        fileName: z.string().min(1).max(200),
        contentType: z.string().min(3).max(120),
        assetType: z.enum(['video', 'thumbnail', 'resource']),
        courseId: z.string().min(1),
        lessonId: z.string().optional(),
        fileSizeBytes: z.number().int().min(1),
      })
      .parse(req.body);

    if (req.user?.role === 'VIDEO_MANAGER' && data.assetType === 'resource') {
      return res.status(403).json({ error: 'Video Uploader accounts can only upload videos and thumbnails.' });
    }

    const { poolId, usage } = await selectUploadPool(data.fileSizeBytes);

    const safeName = data.fileName.replace(/[^a-zA-Z0-9._-]/g, '_');
    const safeCourseFolder = data.courseId.replace(/[^a-zA-Z0-9_-]/g, '_') || 'general';
    const rawKey = `courses/${safeCourseFolder}/${data.assetType}s/${Date.now()}-${safeName}`;
    const objectKey = encodePoolObjectKey(poolId, rawKey);
    const signed = await createPresignedUploadUrl(
      objectKey,
      data.contentType,
      900,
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
 * Registers a versioned multi-bitrate HLS/CMAF package stored in Private R2
 * (e.g. hls/v<version>/<lessonId>/master.m3u8) for Cloudflare Edge CDN delivery.
 */
router.post('/lessons/:lessonId/hls-asset', async (req: AuthRequest, res, next) => {
  try {
    const data = z
      .object({
        hlsManifestKey: z
          .string()
          .min(5)
          .max(400)
          .refine((k) => k.endsWith('.m3u8'), 'hlsManifestKey must end with .m3u8'),
        qualities: z
          .array(z.string())
          .default(['Auto', '1080p', '720p', '480p', '360p', '144p']),
        fileSizeBytes: z.number().int().min(0).default(0),
        durationSec: z.number().int().min(0).optional(),
      })
      .parse(req.body);

    const lessonId = String(req.params.lessonId);
    const lesson = await prisma.lesson.findUnique({ where: { id: lessonId } });
    if (!lesson) return res.status(404).json({ error: 'Lesson not found' });
    if (req.user?.role === 'VIDEO_MANAGER' && lesson.uploadedById !== req.user.sub) {
      return res.status(403).json({
        error: 'You can only attach video streams to lessons uploaded from your own account.',
      });
    }

    const asset = await prisma.videoAsset.upsert({
      where: { lessonId },
      update: {
        storageProvider: 'R2',
        r2ObjectKey: data.hlsManifestKey,
        hlsManifestKey: data.hlsManifestKey,
        mimeType: 'application/vnd.apple.mpegurl',
        fileSizeBytes: data.fileSizeBytes,
        qualitiesJson: JSON.stringify(data.qualities),
        processingStatus: 'READY',
      },
      create: {
        lessonId,
        storageProvider: 'R2',
        r2ObjectKey: data.hlsManifestKey,
        hlsManifestKey: data.hlsManifestKey,
        mimeType: 'application/vnd.apple.mpegurl',
        fileSizeBytes: data.fileSizeBytes,
        qualitiesJson: JSON.stringify(data.qualities),
        encryptionKeyHex: crypto.randomBytes(16).toString('hex'),
        processingStatus: 'READY',
      },
    });

    if (typeof data.durationSec === 'number' && data.durationSec > 0) {
      await prisma.lesson.update({
        where: { id: lessonId },
        data: { durationSec: data.durationSec },
      });
    }

    return res.status(201).json({
      asset,
      cachePolicy: 'public, max-age=31536000, immutable',
    });
  } catch (err) {
    next(err);
  }
});

router.post('/uploads/multipart/init', async (req, res, next) => {
  try {
    const data = z
      .object({
        fileName: z.string().min(1),
        contentType: z.string().min(3),
        courseId: z.string().min(1),
        fileSizeBytes: z.number().int().min(1),
      })
      .parse(req.body);

    const { poolId, usage } = await selectUploadPool(data.fileSizeBytes);

    const safeName = data.fileName.replace(/[^a-zA-Z0-9._-]/g, '_');
    const rawKey = `courses/${data.courseId}/videos/${Date.now()}-${safeName}`;
    const objectKey = encodePoolObjectKey(poolId, rawKey);
    const result = await initiateMultipartUpload(objectKey, data.contentType);
    return res.json({ ...result, usage });
  } catch (err) {
    if (err instanceof StorageQuotaExceededError) {
      return res.status(413).json({ error: err.message, usage: err.usage });
    }
    next(err);
  }
});

router.post('/uploads/multipart/part-url', async (req, res, next) => {
  try {
    const data = z
      .object({
        objectKey: z.string().min(1),
        uploadId: z.string().min(1),
        partNumber: z.number().int().min(1).max(10000),
      })
      .parse(req.body);

    const url = await createMultipartPartUrl(data.objectKey, data.uploadId, data.partNumber);
    return res.json({ url, partNumber: data.partNumber });
  } catch (err) {
    next(err);
  }
});

router.post('/uploads/multipart/complete', async (req, res, next) => {
  try {
    const data = z
      .object({
        objectKey: z.string().min(1),
        uploadId: z.string().min(1),
        parts: z.array(z.object({ ETag: z.string(), PartNumber: z.number().int() })),
      })
      .parse(req.body);

    const result = await completeMultipartUpload(data.objectKey, data.uploadId, data.parts);
    invalidateStorageUsageCache();
    return res.json(result);
  } catch (err) {
    next(err);
  }
});

router.post('/uploads/multipart/abort', async (req, res, next) => {
  try {
    const data = z.object({ objectKey: z.string().min(1), uploadId: z.string().min(1) }).parse(req.body);
    await abortMultipartUpload(data.objectKey, data.uploadId);
    return res.json({ aborted: true });
  } catch (err) {
    next(err);
  }
});

// Local fallback binary receiver when Cloudflare R2 env vars aren't set yet
router.put('/uploads/local-put', async (req, res, next) => {
  try {
    const key = String(req.query.key || '');
    if (!key || key.includes('..')) return res.status(400).json({ error: 'Invalid object key' });

    const declaredLength = Number(req.headers['content-length'] || 0);
    const usage = await assertWithinSafeStorageQuota(declaredLength);

    const fullPath = path.join(env.localStorageDir, key);
    ensureLocalStorageDir(path.dirname(key));

    let receivedBytes = 0;
    const maxAllowedBytes = usage.remainingBytes;
    let aborted = false;

    const writeStream = fs.createWriteStream(fullPath);
    req.on('data', (chunk: Buffer) => {
      receivedBytes += chunk.length;
      if (receivedBytes > maxAllowedBytes && !aborted) {
        aborted = true;
        req.unpipe(writeStream);
        writeStream.destroy();
        if (fs.existsSync(fullPath)) fs.unlinkSync(fullPath);
        res.status(413).json({
          error: 'Upload aborted: file exceeded the 9.5 GB safe free-tier storage limit.',
        });
      }
    });
    req.pipe(writeStream);
    writeStream.on('finish', () => {
      if (aborted) return;
      invalidateStorageUsageCache();
      const size = fs.statSync(fullPath).size;
      res.status(200).json({ ok: true, objectKey: key, size });
    });
    writeStream.on('error', (err) => {
      if (!aborted) next(err);
    });
  } catch (err) {
    if (err instanceof StorageQuotaExceededError) {
      return res.status(413).json({ error: err.message, usage: err.usage });
    }
    next(err);
  }
});

router.post('/lessons/:lessonId/attach-video', async (req: AuthRequest, res, next) => {
  try {
    const lessonIdCheck = String(req.params.lessonId);
    if (req.user?.role === 'VIDEO_MANAGER') {
      const targetLesson = await prisma.lesson.findUnique({
        where: { id: lessonIdCheck },
        select: { id: true, uploadedById: true },
      });
      if (!targetLesson || targetLesson.uploadedById !== req.user.sub) {
        return res.status(403).json({
          error: 'You can only attach video files to lessons uploaded from your own account.',
        });
      }
    }
    const data = z
      .object({
        objectKey: z.string().min(1),
        mimeType: z.string().default('video/mp4'),
        fileSizeBytes: z.number().int().min(0).default(0),
        hlsManifestKey: z.string().optional(),
        sourceWidth: z.number().int().min(0).max(16384).optional(),
        sourceHeight: z.number().int().min(0).max(16384).optional(),
        qualities: z.array(z.string().min(2).max(20)).max(12).optional(),
      })
      .parse(req.body);

    const buildQualityLadderFromDimensions = (w: number, h: number): string[] => {
      const standard = [1080, 720, 480, 360, 144];
      if (!h || h <= 0) {
        return ['Auto', ...standard.map((t) => `${t}p`)];
      }
      const shortEdge = w > 0 && h > 0 ? Math.min(w, h) : h;
      let maxTier = shortEdge;
      if (shortEdge >= 120 && shortEdge <= 180) maxTier = 144;
      else if (shortEdge > 180 && shortEdge <= 270) maxTier = 240;
      else if (shortEdge > 270 && shortEdge <= 400) maxTier = 360;
      else if (shortEdge > 400 && shortEdge <= 560) maxTier = 480;
      else if (shortEdge >= 640 && shortEdge <= 820) maxTier = 720;
      else if (shortEdge >= 960 && shortEdge <= 1160) maxTier = 1080;

      const tiers = standard.filter((t) => t <= maxTier);
      if (maxTier >= 120 && !tiers.includes(maxTier)) {
        tiers.push(maxTier);
        tiers.sort((a, b) => b - a);
      }
      if (tiers.length === 0) tiers.push(144);
      return ['Auto', ...tiers.map((t) => `${t}p`)];
    };

    const resolvedQualities: string[] | null = (() => {
      if (data.qualities && data.qualities.length > 0) {
        const uniq = Array.from(new Set(['Auto', ...data.qualities.filter((q) => q !== 'Auto')]));
        return uniq;
      }
      if (data.sourceHeight && data.sourceHeight > 0 && !data.hlsManifestKey) {
        return buildQualityLadderFromDimensions(data.sourceWidth || 0, data.sourceHeight);
      }
      if (!data.hlsManifestKey && !data.objectKey.toLowerCase().endsWith('.m3u8')) {
        return ['Auto', '1080p', '720p', '480p', '360p', '144p'];
      }
      return null;
    })();

    const verification = await verifyObjectExists(data.objectKey);
    const provider = isR2Configured ? 'R2' : 'LOCAL';

    const lessonId = String(req.params.lessonId);
    const asset = await prisma.videoAsset.upsert({
      where: { lessonId },
      update: {
        storageProvider: provider,
        r2ObjectKey: data.objectKey,
        hlsManifestKey: data.hlsManifestKey || null,
        mimeType: data.mimeType,
        fileSizeBytes: verification.size || data.fileSizeBytes,
        ...(resolvedQualities ? { qualitiesJson: JSON.stringify(resolvedQualities) } : {}),
        processingStatus: 'READY',
        processingError: null,
      },
      create: {
        lessonId,
        storageProvider: provider,
        r2ObjectKey: data.objectKey,
        hlsManifestKey: data.hlsManifestKey || null,
        encryptionKeyHex: crypto.randomBytes(16).toString('hex'),
        mimeType: data.mimeType,
        fileSizeBytes: verification.size || data.fileSizeBytes,
        ...(resolvedQualities ? { qualitiesJson: JSON.stringify(resolvedQualities) } : {}),
        processingStatus: 'READY',
      },
    });

    invalidateStorageUsageCache();
    return res.json({ asset, verifiedInStorage: verification.exists });
  } catch (err) {
    next(err);
  }
});

// ------------------------------------------------------------
// 4. Students & Enrollments Management
// ------------------------------------------------------------
router.get('/students', async (_req, res, next) => {
  try {
    const now = new Date();
    const students = await prisma.user.findMany({
      include: {
        role: true,
        enrollments: { include: { course: { select: { id: true, title: true } } } },
        sessions: {
          where: { revokedAt: null, expiresAt: { gt: now } },
          select: { id: true, platform: true, deviceName: true, lastActiveAt: true },
          take: 1,
          orderBy: { lastActiveAt: 'desc' },
        },
        _count: { select: { examAttempts: true, certificates: true } },
      },
      orderBy: { createdAt: 'desc' },
    });
    return res.json({
      students: students.map((s) => ({
        id: s.id,
        fullName: s.fullName,
        email: s.email,
        role: s.role.name,
        emailVerified: s.emailVerified,
        isActive: s.isActive,
        walletBalanceCents: s.walletBalanceCents,
        walletBalanceTk: Math.floor((s.walletBalanceCents || 0) / 100),
        createdAt: s.createdAt,
        enrollments: s.enrollments,
        examCount: s._count.examAttempts,
        certificateCount: s._count.certificates,
        deviceLock: {
          locked: Boolean(s.boundDeviceKeyHash && s.sessions.length > 0 && (!s.boundExpiresAt || s.boundExpiresAt > now)),
          platform: s.boundPlatform,
          deviceName: s.boundDeviceName,
          boundAt: s.boundAt,
          boundExpiresAt: s.boundExpiresAt,
          lastActiveAt: s.sessions[0]?.lastActiveAt || null,
        },
      })),
    });
  } catch (err) {
    next(err);
  }
});

router.patch('/students/:userId', async (req, res, next) => {
  try {
    const userId = String(req.params.userId);
    const data = z
      .object({
        fullName: z.string().min(2).max(120).optional(),
        isActive: z.boolean().optional(),
        role: z.enum(['STUDENT', 'VIDEO_MANAGER', 'ADMIN']).optional(),
        walletBalanceTk: z.number().min(0).max(10_000_000).optional(),
        walletAdjustmentNote: z.string().max(240).optional(),
      })
      .parse(req.body);

    const existing = await prisma.user.findUnique({
      where: { id: userId },
      include: { role: true },
    });
    if (!existing) {
      return res.status(404).json({ error: 'Student account not found' });
    }

    let nextRoleId: string | undefined;
    if (data.role && data.role !== existing.role.name) {
      let roleRow = await prisma.role.findUnique({ where: { name: data.role } });
      if (!roleRow) {
        roleRow = await prisma.role.create({ data: { name: data.role } });
      }
      nextRoleId = roleRow.id;
    }

    const nextWalletCents =
      data.walletBalanceTk !== undefined
        ? Math.max(0, Math.round(data.walletBalanceTk * 100))
        : undefined;
    const walletDiffCents =
      nextWalletCents !== undefined ? nextWalletCents - existing.walletBalanceCents : 0;

    const updated = await prisma.$transaction(async (tx) => {
      const u = await tx.user.update({
        where: { id: userId },
        data: {
          ...(data.fullName !== undefined ? { fullName: data.fullName.trim() } : {}),
          ...(data.isActive !== undefined ? { isActive: data.isActive } : {}),
          ...(nextRoleId ? { roleId: nextRoleId } : {}),
          ...(nextWalletCents !== undefined ? { walletBalanceCents: nextWalletCents } : {}),
          ...(data.isActive === false ? { sessionVersion: { increment: 1 } } : {}),
        },
        include: { role: true },
      });

      if (data.isActive === false) {
        await tx.userSession.updateMany({
          where: { userId, revokedAt: null },
          data: { revokedAt: new Date() },
        });
      }

      if (nextWalletCents !== undefined && walletDiffCents !== 0) {
        const refCode = `LNX-ADM-${crypto.randomBytes(5).toString('hex').toUpperCase()}`;
        await tx.walletTransaction.create({
          data: {
            userId,
            type: walletDiffCents > 0 ? 'ADMIN_CREDIT' : 'ADMIN_DEBIT',
            amountCents: walletDiffCents,
            balanceAfter: nextWalletCents,
            provider: 'WALLET',
            reference: refCode,
            note:
              data.walletAdjustmentNote?.trim() ||
              `Admin wallet balance update (${walletDiffCents > 0 ? '+' : ''}৳${Math.round(walletDiffCents / 100)})`,
          },
        });
      }

      return u;
    });

    if (data.isActive === false || nextRoleId) {
      invalidateSessionCacheByUserId(userId);
      revokeAllBsaTicketsForUser(userId);
    }

    return res.json({
      student: {
        id: updated.id,
        fullName: updated.fullName,
        email: updated.email,
        role: updated.role.name,
        isActive: updated.isActive,
        walletBalanceCents: updated.walletBalanceCents,
        walletBalanceTk: Math.floor(updated.walletBalanceCents / 100),
      },
    });
  } catch (err) {
    next(err);
  }
});

router.post('/students/:userId/reset-device', async (req, res, next) => {
  try {
    const userId = String(req.params.userId);
    const user = await prisma.user.findUnique({ where: { id: userId }, select: { id: true, email: true } });
    if (!user) {
      return res.status(404).json({ error: 'User not found' });
    }

    await prisma.$transaction([
      prisma.userSession.updateMany({
        where: { userId, revokedAt: null },
        data: { revokedAt: new Date() },
      }),
      prisma.user.update({
        where: { id: userId },
        data: {
          boundDeviceKeyHash: null,
          boundDevicePublicKey: null,
          boundPlatform: null,
          boundDeviceName: null,
          boundAt: null,
          boundExpiresAt: null,
          sessionVersion: { increment: 1 },
        },
      }),
    ]);

    invalidateSessionCacheByUserId(userId);
    revokeAllBsaTicketsForUser(userId);

    return res.json({
      message: `Device lock cleared and all active sessions revoked for ${user.email}.`,
    });
  } catch (err) {
    next(err);
  }
});

router.post('/enrollments', async (req, res, next) => {
  try {
    const { userId, courseId } = z
      .object({ userId: z.string().min(1), courseId: z.string().min(1) })
      .parse(req.body);
    const enrollment = await prisma.enrollment.upsert({
      where: { userId_courseId: { userId, courseId } },
      update: { status: 'ACTIVE', accessTier: 'PAID_AD_FREE' },
      create: { userId, courseId, status: 'ACTIVE', accessTier: 'PAID_AD_FREE' },
    });
    return res.status(201).json({ enrollment });
  } catch (err) {
    next(err);
  }
});

router.delete('/enrollments/:enrollmentId', async (req, res, next) => {
  try {
    await prisma.enrollment.delete({ where: { id: String(req.params.enrollmentId) } });
    return res.json({ message: 'Enrollment removed' });
  } catch (err) {
    next(err);
  }
});

// ------------------------------------------------------------
// 5. Coupons Management
// ------------------------------------------------------------
router.get('/coupons', async (_req, res, next) => {
  try {
    const coupons = await prisma.coupon.findMany({
      include: { course: { select: { id: true, title: true } } },
      orderBy: { createdAt: 'desc' },
    });
    return res.json({ coupons });
  } catch (err) {
    next(err);
  }
});

router.post('/coupons', async (req, res, next) => {
  try {
    const data = z
      .object({
        code: z.string().min(3).max(40),
        description: z.string().optional(),
        discountType: z.enum(['PERCENTAGE', 'FIXED']),
        discountValue: z.number().int().min(1),
        minPurchaseCents: z.number().int().min(0).default(0),
        maxUses: z.number().int().min(1).nullable().optional(),
        perUserLimit: z.number().int().min(1).default(1),
        courseId: z.string().nullable().optional(),
        expiresAt: z.string().datetime().nullable().optional(),
      })
      .parse(req.body);

    const coupon = await prisma.coupon.create({
      data: {
        code: data.code.trim().toUpperCase(),
        description: data.description,
        discountType: data.discountType,
        discountValue: data.discountValue,
        minPurchaseCents: data.minPurchaseCents,
        maxUses: data.maxUses ?? null,
        perUserLimit: data.perUserLimit,
        courseId: data.courseId || null,
        expiresAt: data.expiresAt ? new Date(data.expiresAt) : null,
      },
    });
    return res.status(201).json({ coupon });
  } catch (err) {
    next(err);
  }
});

router.patch('/coupons/:couponId', async (req, res, next) => {
  try {
    const data = z
      .object({
        code: z.string().min(3).max(40).optional(),
        description: z.string().nullable().optional(),
        discountType: z.enum(['PERCENTAGE', 'FIXED']).optional(),
        discountValue: z.number().int().min(1).optional(),
        minPurchaseCents: z.number().int().min(0).optional(),
        maxUses: z.number().int().min(1).nullable().optional(),
        perUserLimit: z.number().int().min(1).optional(),
        courseId: z.string().nullable().optional(),
        isActive: z.boolean().optional(),
        expiresAt: z.string().nullable().optional(),
      })
      .parse(req.body);

    const updateData: Record<string, unknown> = {};
    if (data.code !== undefined) updateData.code = data.code.trim().toUpperCase();
    if (data.description !== undefined) updateData.description = data.description;
    if (data.discountType !== undefined) updateData.discountType = data.discountType;
    if (data.discountValue !== undefined) updateData.discountValue = data.discountValue;
    if (data.minPurchaseCents !== undefined) updateData.minPurchaseCents = data.minPurchaseCents;
    if (data.maxUses !== undefined) updateData.maxUses = data.maxUses;
    if (data.perUserLimit !== undefined) updateData.perUserLimit = data.perUserLimit;
    if (data.courseId !== undefined) updateData.courseId = data.courseId || null;
    if (data.isActive !== undefined) updateData.isActive = data.isActive;
    if (data.expiresAt !== undefined) {
      updateData.expiresAt = data.expiresAt ? new Date(data.expiresAt) : null;
    }

    const coupon = await prisma.coupon.update({
      where: { id: String(req.params.couponId) },
      data: updateData,
      include: { course: { select: { id: true, title: true } } },
    });
    return res.json({ coupon });
  } catch (err) {
    next(err);
  }
});

router.delete('/coupons/:couponId', async (req, res, next) => {
  try {
    await prisma.coupon.delete({ where: { id: String(req.params.couponId) } });
    return res.json({ message: 'Coupon deleted' });
  } catch (err) {
    next(err);
  }
});

// ------------------------------------------------------------
// 6. Exams & Question Bank Management
// ------------------------------------------------------------
router.get('/exams', async (_req, res, next) => {
  try {
    const exams = await prisma.exam.findMany({
      include: {
        course: { select: { id: true, title: true } },
        _count: { select: { questions: true, attempts: true } },
      },
      orderBy: { createdAt: 'desc' },
    });
    return res.json({ exams });
  } catch (err) {
    next(err);
  }
});

router.post('/exams', async (req, res, next) => {
  try {
    const data = z
      .object({
        title: z.string().min(3).max(180),
        description: z.string().min(5),
        examType: z.enum(['PRACTICE', 'MODEL', 'CHAPTER', 'SUBJECT', 'FULL_LENGTH']),
        subject: z.string().min(2),
        className: z.string().min(1).max(60).default('Class 10'),
        groupName: z.string().min(1).max(60).default('Science'),
        batchName: z.string().min(1).max(60).default('SSC 27'),
        chapterName: z.string().nullable().optional(),
        questionFormat: z.enum(['MCQ', 'CQ', 'KA_VANDAR', 'KHA_VANDAR', 'WRITTEN']).default('MCQ'),
        sourceTag: z.enum(['BOARD', 'SCHOOL', 'MADRASA', 'TEST_PAPER', 'MODEL']).default('BOARD'),
        isLive: z.boolean().default(false),
        courseId: z.string().nullable().optional(),
        subjectId: z.string().nullable().optional(),
        durationMinutes: z.number().int().min(1).max(300).default(30),
        passingPercent: z.number().min(1).max(100).default(60),
        negativeMarking: z.number().min(0).max(5).default(0),
        randomizeQuestions: z.boolean().default(true),
        randomizeOptions: z.boolean().default(true),
      })
      .parse(req.body);

    const exam = await prisma.exam.create({
      data: {
        ...data,
        courseId: data.courseId || null,
        subjectId: data.subjectId || null,
        totalMarks: 0,
        isPublished: true,
      },
    });
    return res.status(201).json({ exam });
  } catch (err) {
    next(err);
  }
});

router.patch('/exams/:examId', async (req, res, next) => {
  try {
    const data = z
      .object({
        title: z.string().min(2).max(180).optional(),
        description: z.string().min(2).optional(),
        examType: z.enum(['PRACTICE', 'MODEL', 'CHAPTER', 'SUBJECT', 'FULL_LENGTH']).optional(),
        subject: z.string().min(1).optional(),
        className: z.string().min(1).max(60).optional(),
        groupName: z.string().min(1).max(60).optional(),
        batchName: z.string().min(1).max(60).optional(),
        chapterName: z.string().nullable().optional(),
        questionFormat: z.enum(['MCQ', 'CQ', 'KA_VANDAR', 'KHA_VANDAR', 'WRITTEN']).optional(),
        sourceTag: z.enum(['BOARD', 'SCHOOL', 'MADRASA', 'TEST_PAPER', 'MODEL']).optional(),
        isLive: z.boolean().optional(),
        isPublished: z.boolean().optional(),
        courseId: z.string().nullable().optional(),
        subjectId: z.string().nullable().optional(),
        durationMinutes: z.number().int().min(1).max(300).optional(),
        totalMarks: z.number().min(0).optional(),
        passingPercent: z.number().min(1).max(100).optional(),
        negativeMarking: z.number().min(0).max(5).optional(),
        randomizeQuestions: z.boolean().optional(),
        randomizeOptions: z.boolean().optional(),
      })
      .parse(req.body);

    const exam = await prisma.exam.update({
      where: { id: String(req.params.examId) },
      data: {
        ...data,
        ...(data.courseId !== undefined ? { courseId: data.courseId || null } : {}),
        ...(data.subjectId !== undefined ? { subjectId: data.subjectId || null } : {}),
      },
      include: {
        course: { select: { id: true, title: true } },
        _count: { select: { questions: true, attempts: true } },
      },
    });
    return res.json({ exam });
  } catch (err) {
    next(err);
  }
});

router.delete('/exams/:examId', async (req, res, next) => {
  try {
    await prisma.exam.delete({ where: { id: String(req.params.examId) } });
    return res.json({ message: 'Exam deleted' });
  } catch (err) {
    next(err);
  }
});

router.get('/exams/:examId/questions', async (req, res, next) => {
  try {
    const examId = String(req.params.examId);
    const rows = await prisma.question.findMany({
      where: { examId },
      orderBy: { sortOrder: 'asc' },
    });
    return res.json({
      questions: rows.map((q) => {
        let options: Array<{ id: string; text: string }> = [];
        try {
          const parsed = JSON.parse(q.optionsJson || '[]');
          if (Array.isArray(parsed)) options = parsed;
        } catch {
          options = [];
        }
        return {
          id: q.id,
          examId: q.examId,
          prompt: q.prompt,
          options,
          correctOption: q.correctOption,
          explanation: q.explanation,
          marks: q.marks,
          chapterName: q.chapterName,
          topic: q.topic,
          questionType: q.questionType,
          difficulty: q.difficulty,
          sortOrder: q.sortOrder,
        };
      }),
    });
  } catch (err) {
    next(err);
  }
});

router.patch('/questions/:questionId', async (req, res, next) => {
  try {
    const questionId = String(req.params.questionId);
    const data = z
      .object({
        prompt: z.string().min(2).optional(),
        options: z.array(z.object({ id: z.string(), text: z.string().min(1) })).min(2).optional(),
        correctOption: z.string().min(1).optional(),
        explanation: z.string().optional(),
        marks: z.number().min(0.25).optional(),
        chapterName: z.string().optional(),
        topic: z.string().optional(),
        questionType: z.enum(['MCQ', 'CQ', 'WRITTEN', 'KA', 'KHA']).optional(),
        difficulty: z.enum(['Easy', 'Medium', 'Hard']).optional(),
      })
      .parse(req.body);

    const { options, ...rest } = data;
    const updated = await prisma.question.update({
      where: { id: questionId },
      data: {
        ...rest,
        ...(options ? { optionsJson: JSON.stringify(options) } : {}),
      },
    });

    const agg = await prisma.question.aggregate({
      where: { examId: updated.examId },
      _sum: { marks: true },
    });
    await prisma.exam.update({
      where: { id: updated.examId },
      data: { totalMarks: agg._sum.marks || 0 },
    });

    return res.json({ question: updated });
  } catch (err) {
    next(err);
  }
});

router.delete('/questions/:questionId', async (req, res, next) => {
  try {
    const questionId = String(req.params.questionId);
    const existing = await prisma.question.findUnique({
      where: { id: questionId },
      select: { id: true, examId: true },
    });
    if (!existing) {
      return res.status(404).json({ error: 'Question not found' });
    }
    await prisma.question.delete({ where: { id: questionId } });
    const agg = await prisma.question.aggregate({
      where: { examId: existing.examId },
      _sum: { marks: true },
    });
    await prisma.exam.update({
      where: { id: existing.examId },
      data: { totalMarks: agg._sum.marks || 0 },
    });
    return res.json({ message: 'Question deleted' });
  } catch (err) {
    next(err);
  }
});

router.post('/exams/:examId/questions', async (req, res, next) => {
  try {
    const data = z
      .object({
        prompt: z.string().min(5),
        options: z.array(z.object({ id: z.string(), text: z.string().min(1) })).min(2),
        correctOption: z.string().min(1),
        explanation: z.string().min(2),
        marks: z.number().min(0.5).default(4),
        chapterName: z.string().default('General'),
        topic: z.string().default('General'),
        questionType: z.enum(['MCQ', 'CQ', 'WRITTEN', 'KA', 'KHA']).default('MCQ'),
        difficulty: z.enum(['Easy', 'Medium', 'Hard']).default('Medium'),
      })
      .parse(req.body);

    const examId = String(req.params.examId);
    const count = await prisma.question.count({ where: { examId } });
    const question = await prisma.question.create({
      data: {
        examId,
        prompt: data.prompt,
        optionsJson: JSON.stringify(data.options),
        correctOption: data.correctOption,
        explanation: data.explanation,
        marks: data.marks,
        chapterName: data.chapterName || 'General',
        topic: data.topic,
        questionType: data.questionType || 'MCQ',
        difficulty: data.difficulty,
        sortOrder: count + 1,
      },
    });

    const agg = await prisma.question.aggregate({
      where: { examId },
      _sum: { marks: true },
    });
    await prisma.exam.update({
      where: { id: examId },
      data: { totalMarks: agg._sum.marks || 0 },
    });

    return res.status(201).json({ question });
  } catch (err) {
    next(err);
  }
});

// ------------------------------------------------------------
// 7. Mobile APK Force Update & Release Manager
// ------------------------------------------------------------
router.get('/app-release', async (_req, res, next) => {
  try {
    const [release, history] = await Promise.all([
      getAndroidReleaseConfig(),
      getAndroidReleaseHistory(),
    ]);
    return res.json({ release, history });
  } catch (err) {
    next(err);
  }
});

router.post('/app-release/presign-apk', async (req, res, next) => {
  try {
    const data = z
      .object({
        versionName: z.string().min(1).max(32),
        fileSizeBytes: z.number().int().positive(),
      })
      .parse(req.body);

    const cleanVersion = data.versionName.trim().replace(/^v/i, '').replace(/[^a-zA-Z0-9._-]/g, '');
    const selected = await selectUploadPool(data.fileSizeBytes);
    const rawKey = `releases/Learnix-v${cleanVersion}-signed.apk`;
    const objectKey = encodePoolObjectKey(selected.poolId, rawKey);

    const presigned = await createPresignedUploadUrl(
      objectKey,
      'application/vnd.android.package-archive',
      900,
      'no-cache',
      data.fileSizeBytes
    );

    return res.json({
      ...presigned,
      downloadEndpoint: '/api/app/download',
    });
  } catch (err) {
    if (err instanceof StorageQuotaExceededError) {
      return res.status(413).json({ error: err.message, code: 'R2_FREE_TIER_LIMIT_REACHED', usage: err.usage });
    }
    next(err);
  }
});

router.put('/app-release', async (req, res, next) => {
  try {
    const data = z
      .object({
        latestVersionCode: z.number().int().min(1),
        latestVersionName: z.string().min(1).max(32),
        minSupportedVersionCode: z.number().int().min(1),
        forceUpdate: z.boolean().default(true),
        releaseNotes: z.string().min(1).max(2000),
        websiteDownloadUrl: z.string().url(),
        apkDownloadUrl: z.string().min(1).max(1000).optional(),
        apkObjectKey: z.string().min(1).max(500).optional(),
        apkSha256: z.string().max(128).nullable().optional(),
        fileSizeMb: z.number().positive().nullable().optional(),
      })
      .parse(req.body);

    const trimmedName = data.latestVersionName.trim().replace(/^v/i, '');
    const trimmedNotes = data.releaseNotes.trim();
    const trimmedWebsiteUrl = data.websiteDownloadUrl.trim();
    const baseUrl = env.clientUrl.replace(/\/$/, '');
    const trimmedApkUrl =
      data.apkDownloadUrl && !data.apkDownloadUrl.includes('/downloads/learnix-latest.apk')
        ? data.apkDownloadUrl.trim()
        : `${baseUrl}/api/app/download`;
    const trimmedSha = data.apkSha256?.trim() || null;

    // Auto-delete all older APK versions from R2 so only the newest APK remains on the server
    const keepObjectKey = data.apkObjectKey?.trim() || `releases/Learnix-v${trimmedName}-signed.apk`;
    const deletedOldApks = await cleanupOldApkReleases(keepObjectKey);

    const release = await prisma.appRelease.upsert({
      where: { platform: 'ANDROID' },
      update: {
        latestVersionCode: data.latestVersionCode,
        latestVersionName: trimmedName,
        minSupportedVersionCode: data.minSupportedVersionCode,
        forceUpdate: data.forceUpdate,
        releaseNotes: trimmedNotes,
        websiteDownloadUrl: trimmedWebsiteUrl,
        apkDownloadUrl: trimmedApkUrl,
        apkSha256: trimmedSha,
        fileSizeMb: data.fileSizeMb ?? null,
      },
      create: {
        platform: 'ANDROID',
        latestVersionCode: data.latestVersionCode,
        latestVersionName: trimmedName,
        minSupportedVersionCode: data.minSupportedVersionCode,
        forceUpdate: data.forceUpdate,
        releaseNotes: trimmedNotes,
        websiteDownloadUrl: trimmedWebsiteUrl,
        apkDownloadUrl: trimmedApkUrl,
        apkSha256: trimmedSha,
        fileSizeMb: data.fileSizeMb ?? null,
      },
    });

    await prisma.appReleaseHistory.upsert({
      where: {
        platform_versionCode: {
          platform: 'ANDROID',
          versionCode: data.latestVersionCode,
        },
      },
      update: {
        versionName: trimmedName,
        releaseNotes: trimmedNotes,
        apkDownloadUrl: trimmedApkUrl,
        apkSha256: trimmedSha,
        fileSizeMb: data.fileSizeMb ?? null,
      },
      create: {
        platform: 'ANDROID',
        versionCode: data.latestVersionCode,
        versionName: trimmedName,
        releaseNotes: trimmedNotes,
        apkDownloadUrl: trimmedApkUrl,
        apkSha256: trimmedSha,
        fileSizeMb: data.fileSizeMb ?? null,
      },
    });

    invalidateAppReleaseCache();
    const history = await getAndroidReleaseHistory();
    return res.json({
      release,
      history,
      deletedOldApks,
      message: `Android APK v${trimmedName} published. Removed ${deletedOldApks.length} old APK file(s) from server storage.`,
    });
  } catch (err) {
    next(err);
  }
});

// ------------------------------------------------------------
// SSC Batch 2027 (Class 10) Question Bank Sync
// ------------------------------------------------------------
router.get('/exams/sync-qbank/status', (_req, res) => {
  res.json({ state: getQbankSyncState() });
});

router.post('/exams/sync-qbank', (req, res, next) => {
  try {
    const apiBase = typeof req.body?.apiBase === 'string' ? req.body.apiBase : undefined;
    const apiKey = typeof req.body?.apiKey === 'string' ? req.body.apiKey : undefined;
    const result = startSsc2027QbankSync({ apiBase, apiKey });
    return res.status(result.started ? 202 : 200).json({
      message: result.started
        ? 'SSC Batch 2027 question bank sync started in background.'
        : 'Question bank sync is already running.',
      ...result,
    });
  } catch (err) {
    next(err);
  }
});

router.get('/community', async (_req, res, next) => {
  try {
    const community = await getCommunityLinksConfig();
    return res.json({ community });
  } catch (err) {
    next(err);
  }
});

router.put('/community', async (req, res, next) => {
  try {
    const body = z
      .object({
        enabled: z.boolean().optional().default(true),
        whatsappChannelUrl: z.string().trim().url().max(500),
        telegramChannelUrl: z.string().trim().url().max(500),
        telegramGroupUrl: z.string().trim().url().max(500),
      })
      .parse(req.body);

    const updated = await prisma.communityConfig.upsert({
      where: { id: 'default' },
      update: {
        enabled: body.enabled,
        whatsappChannelUrl: body.whatsappChannelUrl,
        telegramChannelUrl: body.telegramChannelUrl,
        telegramGroupUrl: body.telegramGroupUrl,
      },
      create: {
        id: 'default',
        enabled: body.enabled,
        whatsappChannelUrl: body.whatsappChannelUrl,
        telegramChannelUrl: body.telegramChannelUrl,
        telegramGroupUrl: body.telegramGroupUrl,
      },
    });

    return res.json({
      community: {
        enabled: updated.enabled,
        whatsappChannelUrl: updated.whatsappChannelUrl,
        telegramChannelUrl: updated.telegramChannelUrl,
        telegramGroupUrl: updated.telegramGroupUrl,
      },
      message: 'Community join channel links updated successfully.',
    });
  } catch (err) {
    next(err);
  }
});

// ------------------------------------------------------------
// 8. Creators, Platforms & Teachers Studio + Edge Cache Control
// ------------------------------------------------------------
router.get('/creators-directory', async (req: AuthRequest, res, next) => {
  try {
    if (req.user?.role === 'VIDEO_MANAGER') {
      const { teachers } = await getAllCreatorDirectoryEntries(true);
      return res.json({
        creators: [],
        teachers: teachers.map((t) => ({
          id: t.id,
          kind: 'TEACHER',
          name: t.name,
          slug: t.slug,
          subtitle: t.subtitle,
          avatarUrl: t.avatarUrl,
          badgeBg: t.badgeBg,
          accentColor: t.accentColor,
          isActive: t.isActive,
        })),
      });
    }
    const [{ creators, teachers }, courses, storageMeta] = await Promise.all([
      getAllCreatorDirectoryEntries(true),
      prisma.course.findMany({
        include: {
          category: true,
          chapters: { select: { lessons: { select: { id: true, teacherProfileId: true } } } },
        },
        orderBy: { createdAt: 'desc' },
      }),
      prisma.systemMeta.findUnique({ where: { key: 'creator_directory_storage_key' } }),
    ]);

    const attrCourses = courses.map((c) => ({
      id: c.id,
      title: c.title,
      subtitle: c.subtitle,
      instructorName: c.instructorName,
      instructorTitle: c.instructorTitle,
      lessonTeacherIds: Array.from(
        new Set(
          c.chapters
            .flatMap((ch) => ch.lessons.map((l) => l.teacherProfileId))
            .filter((v): v is string => Boolean(v))
        )
      ),
      tags: (() => {
        try {
          return JSON.parse(c.tagsJson || '[]');
        } catch {
          return [];
        }
      })(),
      totalLessons: c.chapters.reduce((s, ch) => s + ch.lessons.length, 0),
      category: c.category,
    }));

    const enrich = (entry: ReturnType<typeof mapCreatorRow>) => {
      const matched = attrCourses.filter((c) =>
        entry.kind === 'CREATOR'
          ? doesCourseBelongToCreator(c, entry)
          : c.lessonTeacherIds.includes(entry.id) || doesCourseBelongToTeacher(c, entry)
      );
      return {
        ...entry,
        courseCount: matched.length,
        totalLessons: matched.reduce((s, c) => s + (c.totalLessons || 0), 0),
        matchedCourseIds: matched.map((c) => c.id),
      };
    };

    return res.json({
      creators: creators.map(enrich),
      teachers: teachers.map(enrich),
      storageSnapshotKey: storageMeta?.value || null,
      edgeCache: getEdgeCacheStats(),
    });
  } catch (err) {
    next(err);
  }
});

router.post('/creators-directory', async (req, res, next) => {
  try {
    await ensureCreatorDirectoryInitialized();
    const data = z
      .object({
        kind: z.enum(['CREATOR', 'TEACHER']),
        name: z.string().trim().min(2).max(120),
        slug: z.string().trim().max(80).optional(),
        subtitle: z.string().trim().max(240).nullable().optional(),
        bio: z.string().trim().max(1500).nullable().optional(),
        avatarUrl: mediaUrlSchema.nullable().optional(),
        badgeBg: z.string().trim().max(24).default('#FFFFFF'),
        accentColor: z.string().trim().max(24).default('#1570EF'),
        keywords: z.array(z.string().trim().max(80)).optional(),
        courseIds: z.array(z.string().trim()).optional(),
        showOnHome: z.boolean().optional(),
        isActive: z.boolean().default(true),
      })
      .parse(req.body);

    const baseSlug = slugifyCreator(data.slug || data.name);
    const existingSlug = await prisma.creatorProfile.findUnique({ where: { slug: baseSlug } });
    const finalSlug = existingSlug ? `${baseSlug}-${Date.now().toString(36).slice(-4)}` : baseSlug;

    const countForKind = await prisma.creatorProfile.count({ where: { kind: data.kind } });

    let linkedCategoryId: string | null = null;
    if (data.kind === 'CREATOR') {
      const existingCat = await prisma.category.findFirst({
        where: {
          OR: [
            { slug: finalSlug },
            { name: { equals: data.name, mode: 'insensitive' } },
          ],
        },
      });
      if (existingCat) {
        const updatedCat = await prisma.category.update({
          where: { id: existingCat.id },
          data: {
            name: data.name,
            icon: data.avatarUrl || existingCat.icon,
            description: data.subtitle || existingCat.description,
          },
        });
        linkedCategoryId = updatedCat.id;
      } else {
        const catCount = await prisma.category.count();
        const createdCat = await prisma.category.create({
          data: {
            name: data.name,
            slug: finalSlug,
            icon: data.avatarUrl || null,
            description: data.subtitle || `Courses published under ${data.name}`,
            sortOrder: catCount + 1,
          },
        });
        linkedCategoryId = createdCat.id;
      }
    }

    const cleanKeywords = Array.from(
      new Set(
        (data.keywords && data.keywords.length > 0
          ? data.keywords
          : [data.name.toLowerCase()]
        )
          .map((k) => k.trim().toLowerCase())
          .filter(Boolean)
      )
    );

    const cleanCourseIds = Array.from(
      new Set((data.courseIds || []).map((id) => id.trim()).filter(Boolean))
    );

    const created = await prisma.creatorProfile.create({
      data: {
        kind: data.kind,
        name: data.name,
        slug: finalSlug,
        subtitle: data.subtitle || null,
        bio: data.bio || null,
        avatarUrl: data.avatarUrl || null,
        badgeBg: data.badgeBg || (data.kind === 'CREATOR' ? '#FFFFFF' : '#E2E8F0'),
        accentColor: data.accentColor || '#1570EF',
        keywordsJson: JSON.stringify(cleanKeywords),
        courseIdsJson: JSON.stringify(cleanCourseIds),
        categoryId: linkedCategoryId,
        showOnHome: data.showOnHome ?? (data.kind === 'CREATOR'),
        isActive: data.isActive,
        sortOrder: countForKind + 1,
      },
    });

    const syncRes = await syncCreatorDirectorySnapshotAndPurgeCache();
    if (syncRes.storageKey) {
      await prisma.creatorProfile.update({
        where: { id: created.id },
        data: { storageKey: syncRes.storageKey },
      });
    }

    return res.status(201).json({
      entry: mapCreatorRow({ ...created, storageKey: syncRes.storageKey || created.storageKey }),
      storageSync: syncRes,
    });
  } catch (err) {
    next(err);
  }
});

router.patch('/creators-directory/:entryId', async (req, res, next) => {
  try {
    const entryId = String(req.params.entryId);
    const existing = await prisma.creatorProfile.findUnique({ where: { id: entryId } });
    if (!existing) {
      return res.status(404).json({ error: 'Profile not found' });
    }

    const data = z
      .object({
        name: z.string().trim().min(2).max(120).optional(),
        subtitle: z.string().trim().max(240).nullable().optional(),
        bio: z.string().trim().max(1500).nullable().optional(),
        avatarUrl: mediaUrlSchema.nullable().optional(),
        badgeBg: z.string().trim().max(24).optional(),
        accentColor: z.string().trim().max(24).optional(),
        keywords: z.array(z.string().trim().max(80)).optional(),
        courseIds: z.array(z.string().trim()).optional(),
        showOnHome: z.boolean().optional(),
        isActive: z.boolean().optional(),
        sortOrder: z.number().int().min(0).optional(),
      })
      .parse(req.body);

    const oldAvatarUrl = existing.avatarUrl;
    const avatarChanged = data.avatarUrl !== undefined && data.avatarUrl !== oldAvatarUrl;

    // If renaming or updating a Creator Platform, keep its linked Category name/icon/description synced
    if (existing.kind === 'CREATOR' && existing.categoryId) {
      const catUpdate: { name?: string; icon?: string | null; description?: string | null } = {};
      if (data.name !== undefined && data.name !== existing.name) {
        const collision = await prisma.category.findFirst({
          where: {
            name: { equals: data.name, mode: 'insensitive' },
            id: { not: existing.categoryId },
          },
        });
        if (!collision) {
          catUpdate.name = data.name;
        }
      }
      if (data.avatarUrl !== undefined) {
        catUpdate.icon = data.avatarUrl;
      }
      if (data.subtitle !== undefined) {
        catUpdate.description = data.subtitle;
      }
      if (Object.keys(catUpdate).length > 0) {
        await prisma.category
          .update({
            where: { id: existing.categoryId },
            data: catUpdate,
          })
          .catch(() => {});
      }
    }

    // If renaming a Teacher, also update courses where instructorName matched the old teacher name
    if (
      existing.kind === 'TEACHER' &&
      data.name !== undefined &&
      data.name.trim() !== existing.name.trim()
    ) {
      await prisma.course
        .updateMany({
          where: { instructorName: existing.name },
          data: {
            instructorName: data.name.trim(),
            ...(data.avatarUrl !== undefined ? { instructorAvatar: data.avatarUrl } : {}),
          },
        })
        .catch(() => {});
    }

    const updated = await prisma.creatorProfile.update({
      where: { id: entryId },
      data: {
        ...(data.name !== undefined ? { name: data.name } : {}),
        ...(data.subtitle !== undefined ? { subtitle: data.subtitle } : {}),
        ...(data.bio !== undefined ? { bio: data.bio } : {}),
        ...(data.avatarUrl !== undefined ? { avatarUrl: data.avatarUrl } : {}),
        ...(data.badgeBg !== undefined ? { badgeBg: data.badgeBg } : {}),
        ...(data.accentColor !== undefined ? { accentColor: data.accentColor } : {}),
        ...(data.keywords !== undefined
          ? {
              keywordsJson: JSON.stringify(
                Array.from(
                  new Set(data.keywords.map((k) => k.trim().toLowerCase()).filter(Boolean))
                )
              ),
            }
          : {}),
        ...(data.courseIds !== undefined
          ? {
              courseIdsJson: JSON.stringify(
                Array.from(new Set(data.courseIds.map((id) => id.trim()).filter(Boolean)))
              ),
            }
          : {}),
        ...(data.showOnHome !== undefined ? { showOnHome: data.showOnHome } : {}),
        ...(data.isActive !== undefined ? { isActive: data.isActive } : {}),
        ...(data.sortOrder !== undefined ? { sortOrder: data.sortOrder } : {}),
      },
    });

    if (avatarChanged && oldAvatarUrl) {
      const oldKey = oldAvatarUrl.includes('/api/courses/media?key=')
        ? decodeURIComponent(oldAvatarUrl.split('/api/courses/media?key=')[1]?.split('&')[0] || '')
        : '';
      if (oldKey) evictMediaFromEdgeCache(oldKey);
      await cleanupMediaUrlIfStored(oldAvatarUrl);
    }

    const syncRes = await syncCreatorDirectorySnapshotAndPurgeCache();

    return res.json({
      entry: mapCreatorRow(updated),
      storageSync: syncRes,
    });
  } catch (err) {
    next(err);
  }
});

router.post('/creators-directory/reorder', async (req, res, next) => {
  try {
    const { kind, orderedIds } = z
      .object({
        kind: z.enum(['CREATOR', 'TEACHER']),
        orderedIds: z.array(z.string().min(1)).min(1),
      })
      .parse(req.body);

    const rows = await prisma.creatorProfile.findMany({
      where: { id: { in: orderedIds }, kind },
    });
    const byId = new Map(rows.map((r) => [r.id, r]));

    await prisma.$transaction(
      orderedIds.map((id, idx) =>
        prisma.creatorProfile.updateMany({
          where: { id, kind },
          data: { sortOrder: idx + 1 },
        })
      )
    );

    if (kind === 'CREATOR') {
      for (let i = 0; i < orderedIds.length; i++) {
        const item = byId.get(orderedIds[i]);
        if (item?.categoryId) {
          await prisma.category
            .update({
              where: { id: item.categoryId },
              data: { sortOrder: i + 1 },
            })
            .catch(() => {});
        }
      }
    }

    const syncRes = await syncCreatorDirectorySnapshotAndPurgeCache();
    return res.json({ ok: true, count: orderedIds.length, storageSync: syncRes });
  } catch (err) {
    next(err);
  }
});

router.delete('/creators-directory/:entryId', async (req, res, next) => {
  try {
    const entryId = String(req.params.entryId);
    const existing = await prisma.creatorProfile.findUnique({ where: { id: entryId } });
    if (!existing) {
      return res.status(404).json({ error: 'Profile not found' });
    }

    // If deleting a Creator Platform whose Category holds courses, safely reassign courses to Academic
    if (existing.kind === 'CREATOR' && existing.categoryId) {
      const fallbackCat =
        (await prisma.category.findFirst({
          where: { slug: 'academic', id: { not: existing.categoryId } },
        })) ||
        (await prisma.category.create({
          data: {
            name: 'Academic',
            slug: `academic-${Date.now().toString(36).slice(-4)}`,
            description: 'General Academic Courses',
            sortOrder: 0,
          },
        }));

      await prisma.course.updateMany({
        where: { categoryId: existing.categoryId },
        data: { categoryId: fallbackCat.id },
      });

      await prisma.category.delete({ where: { id: existing.categoryId } }).catch(() => {});
    }

    await prisma.creatorProfile.delete({ where: { id: entryId } });

    if (existing.avatarUrl) {
      const oldKey = existing.avatarUrl.includes('/api/courses/media?key=')
        ? decodeURIComponent(
            existing.avatarUrl.split('/api/courses/media?key=')[1]?.split('&')[0] || ''
          )
        : '';
      if (oldKey) evictMediaFromEdgeCache(oldKey);
      await cleanupMediaUrlIfStored(existing.avatarUrl);
    }

    const syncRes = await syncCreatorDirectorySnapshotAndPurgeCache();
    return res.json({
      message: `${existing.kind === 'TEACHER' ? 'Teacher' : 'Creator platform'} "${existing.name}" deleted.`,
      storageSync: syncRes,
    });
  } catch (err) {
    next(err);
  }
});

router.post('/edge-cache/purge', async (_req, res) => {
  const revision = invalidateCatalogEdgeCache();
  return res.json({
    ok: true,
    revision,
    edgeCache: getEdgeCacheStats(),
    message: 'Edge and hot catalog cache purged.',
  });
});

// ------------------------------------------------------------
// 9. Global Platform Features, Payment Options & UI Controls
// ------------------------------------------------------------
router.get('/platform-config', async (_req, res, next) => {
  try {
    const [config, paymentGateways, community] = await Promise.all([
      getPlatformConfig(),
      getPaymentGatewayNumbers(),
      getCommunityLinksConfig(),
    ]);
    return res.json({ config, paymentGateways, community });
  } catch (err) {
    next(err);
  }
});

router.put('/platform-config', async (req, res, next) => {
  try {
    const body = z
      .object({
        config: z
          .object({
            announcementEnabled: z.boolean().optional(),
            announcementTitle: z.string().max(240).optional(),
            announcementSubtitle: z.string().max(300).optional(),
            announcementBgColor: z.string().max(20).optional(),
            announcementLinkUrl: z.string().max(500).optional(),
            paymentsEnabled: z.boolean().optional(),
            checkoutTimerEnabled: z.boolean().optional(),
            checkoutOfferHours: z.number().min(1).max(720).optional(),
            bkashEnabled: z.boolean().optional(),
            nagadEnabled: z.boolean().optional(),
            walletEnabled: z.boolean().optional(),
            referralEnabled: z.boolean().optional(),
            referralRewardTk: z.number().min(0).max(5000).optional(),
            heroCarouselEnabled: z.boolean().optional(),
            heroAutoSlideSec: z.number().min(3).max(30).optional(),
            creatorsRowEnabled: z.boolean().optional(),
            teachersRowEnabled: z.boolean().optional(),
            continueLearningEnabled: z.boolean().optional(),
            recentlyAddedEnabled: z.boolean().optional(),
            batchFilterPills: z.array(z.string().min(1).max(40)).optional(),
            supportWhatsappUrl: z.string().max(500).optional(),
            supportTelegramUrl: z.string().max(500).optional(),
            supportEmail: z.string().max(160).optional(),
            facebookPageUrl: z.string().max(500).optional(),
            footerDisclaimer: z.string().max(1500).optional(),
            copyrightText: z.string().max(120).optional(),
          })
          .optional(),
        paymentGateways: z
          .object({
            bkashNumber: z.string().min(6).max(30),
            nagadNumber: z.string().min(6).max(30),
          })
          .optional(),
      })
      .parse(req.body);

    const [config, paymentGateways] = await Promise.all([
      body.config ? updatePlatformConfig(body.config) : getPlatformConfig(),
      body.paymentGateways
        ? updatePaymentGatewayNumbers(body.paymentGateways)
        : getPaymentGatewayNumbers(),
    ]);

    return res.json({
      message: 'Platform features, payment options & gateway numbers saved.',
      config,
      paymentGateways,
    });
  } catch (err) {
    next(err);
  }
});

// ------------------------------------------------------------
// 10. bKash & Nagad Companion App Payment Webhook Management
// ------------------------------------------------------------
router.get('/payment-webhook', async (_req, res, next) => {
  try {
    const [config, recentTransactions, totalCount, unclaimedCount, claimedCount] =
      await Promise.all([
        getPaymentWebhookConfig(),
        prisma.mobilePaymentWebhook.findMany({
          orderBy: { receivedAt: 'desc' },
          take: 40,
        }),
        prisma.mobilePaymentWebhook.count(),
        prisma.mobilePaymentWebhook.count({ where: { status: 'UNCLAIMED' } }),
        prisma.mobilePaymentWebhook.count({ where: { status: 'CLAIMED' } }),
      ]);

    return res.json({
      config,
      stats: {
        totalCount,
        unclaimedCount,
        claimedCount,
      },
      recentTransactions,
    });
  } catch (err) {
    next(err);
  }
});

router.put('/payment-webhook', async (req, res, next) => {
  try {
    const body = z
      .object({
        strictTrxVerification: z.boolean().optional(),
        requireHmacSignature: z.boolean().optional(),
        secret: z.string().min(24).max(160).optional(),
      })
      .parse(req.body);

    const config = await savePaymentWebhookConfig(body);
    return res.json({
      message: 'bKash & Nagad Webhook verification settings saved.',
      config,
    });
  } catch (err) {
    next(err);
  }
});

router.post('/payment-webhook/rotate-secret', async (_req, res, next) => {
  try {
    const config = await savePaymentWebhookConfig({
      secret: generateRandomWebhookSecret(),
    });
    return res.json({
      message: 'Generated new bKash/Nagad Webhook API Secret.',
      config,
    });
  } catch (err) {
    next(err);
  }
});

router.post('/payment-webhook/manual-add', async (req, res, next) => {
  try {
    const parsed = parseIncomingPaymentPayload(
      req.body && typeof req.body === 'object' ? (req.body as Record<string, unknown>) : {}
    );
    const { record, duplicate } = await storeIncomingPaymentRecord(parsed, 'admin-panel');
    return res.status(duplicate ? 200 : 201).json({
      ok: true,
      duplicate,
      message: duplicate
        ? `Transaction ${record.trxId} already exists.`
        : `Recorded ${record.gateway} TrxID ${record.trxId} (৳${record.amountTk}).`,
      transaction: record,
    });
  } catch (err) {
    next(err);
  }
});

router.delete('/payment-webhook/:id', async (req, res, next) => {
  try {
    const id = String(req.params.id || '').trim();
    const existing = await prisma.mobilePaymentWebhook.findUnique({ where: { id } });
    if (!existing) {
      return res.status(404).json({ error: 'Transaction record not found.' });
    }
    if (existing.status === 'CLAIMED') {
      return res.status(400).json({ error: 'Claimed transactions cannot be deleted.' });
    }
    await prisma.mobilePaymentWebhook.delete({ where: { id } });
    return res.json({ ok: true, message: `Deleted unclaimed TrxID ${existing.trxId}.` });
  } catch (err) {
    next(err);
  }
});

router.get('/play-integrity', async (_req, res, next) => {
  try {
    const cfg = await getPlayIntegrityConfig(true);
    return res.json({
      enabled: cfg.enabled,
      cloudProjectNumber: cfg.cloudProjectNumber,
      hasDecryptionKey: Boolean(cfg.decryptionKeyBase64),
      hasVerificationKey: Boolean(cfg.verificationKeyBase64),
      hasServiceAccountJson: Boolean(cfg.serviceAccountJson),
      decoderActive: isPlayIntegrityDecoderConfigured(cfg),
      requirePlayStoreRecognized: cfg.requirePlayStoreRecognized,
      requireStrongIntegrity: cfg.requireStrongIntegrity,
      updatedAt: cfg.updatedAt || null,
    });
  } catch (err) {
    next(err);
  }
});

router.put('/play-integrity', async (req, res, next) => {
  try {
    const body = z
      .object({
        enabled: z.boolean().optional(),
        cloudProjectNumber: z.string().max(40).optional(),
        decryptionKeyBase64: z.string().max(1024).optional(),
        verificationKeyBase64: z.string().max(2048).optional(),
        serviceAccountJson: z.string().max(32768).optional(),
        requirePlayStoreRecognized: z.boolean().optional(),
        requireStrongIntegrity: z.boolean().optional(),
      })
      .parse(req.body);

    const updated = await updatePlayIntegrityConfig(body);
    return res.json({
      message: 'Google Play Integrity server verification policy updated.',
      enabled: updated.enabled,
      cloudProjectNumber: updated.cloudProjectNumber,
      hasDecryptionKey: Boolean(updated.decryptionKeyBase64),
      hasVerificationKey: Boolean(updated.verificationKeyBase64),
      hasServiceAccountJson: Boolean(updated.serviceAccountJson),
      decoderActive: isPlayIntegrityDecoderConfigured(updated),
      requirePlayStoreRecognized: updated.requirePlayStoreRecognized,
      requireStrongIntegrity: updated.requireStrongIntegrity,
      updatedAt: updated.updatedAt || null,
    });
  } catch (err) {
    next(err);
  }
});

export default router;
