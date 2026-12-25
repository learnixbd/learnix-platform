import { Router } from 'express';
import fs from 'fs';
import path from 'path';
import { GetObjectCommand } from '@aws-sdk/client-s3';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import { env } from '../config/env';
import { resolveR2Target } from '../lib/r2';
import { isNativeAndroidClient } from '../lib/bsaSecurity';
import {
  buildCourseAdPayload,
  EffectiveEnrollmentState,
  EnrollmentTier,
  FREE_TRIAL_DURATION_DAYS,
  resolveDiscountPercent,
  resolveEffectiveEnrollmentState,
  resolveOriginalPriceCents,
  resolvePaidPriceCents,
} from '../lib/courseAds';
import { optionalAuth, requireAuth, AuthRequest } from '../middleware/auth';

const router = Router();

function formatCourseCard(
  course: {
    id: string;
    slug: string;
    title: string;
    subtitle: string;
    thumbnailUrl: string;
    coverUrl: string;
    instructorName: string;
    instructorTitle: string;
    className?: string | null;
    batchName?: string | null;
    level: string;
    priceCents: number;
    originalCents: number | null;
    isPremium: boolean;
    isFeatured: boolean;
    isPopular: boolean;
    totalDurationSec: number;
    ratingAvg: number;
    ratingCount: number;
    tagsJson: string;
    category: { id: string; name: string; slug: string; icon: string | null };
    chapters: Array<{ lessons: Array<{ id: string; isDemo: boolean }> }>;
    _count?: { enrollments?: number };
  },
  enrollmentMap?: Map<
    string,
    { progressPercent: number; completedLessons: number; state: EffectiveEnrollmentState }
  >
) {
  const totalLessons = course.chapters.reduce((sum, ch) => sum + ch.lessons.length, 0);
  const demoLessons = course.chapters.reduce(
    (sum, ch) => sum + ch.lessons.filter((l) => l.isDemo).length,
    0
  );
  const enrollment = enrollmentMap?.get(course.id);
  const paidPriceCents = resolvePaidPriceCents(course);
  const originalCents = resolveOriginalPriceCents(course, paidPriceCents);
  const discountPercent = resolveDiscountPercent(paidPriceCents, originalCents);
  const enrollmentCount = course._count?.enrollments ?? 0;
  const enrollmentTier: EnrollmentTier | null = enrollment ? enrollment.state.effectiveTier : null;
  const adsEnabled = Boolean(enrollment && enrollment.state.adsEnabled);
  const canUpgradeAdFree = Boolean(enrollment && enrollment.state.canUpgradeAdFree);

  return {
    id: course.id,
    slug: course.slug,
    title: course.title,
    subtitle: course.subtitle,
    thumbnailUrl: course.thumbnailUrl,
    coverUrl: course.coverUrl,
    instructorName: course.instructorName,
    instructorTitle: course.instructorTitle,
    className: course.className || null,
    batchName: course.batchName || null,
    level: course.level,
    priceCents: paidPriceCents,
    paidPriceCents,
    allowFreeEnrollment: true,
    originalCents,
    discountPercent,
    enrollmentCount,
    isPremium: true,
    isFeatured: course.isFeatured,
    isPopular: course.isPopular,
    totalDurationSec: course.totalDurationSec,
    totalLessons,
    demoLessons,
    ratingAvg: course.ratingAvg,
    ratingCount: course.ratingCount,
    tags: JSON.parse(course.tagsJson || '[]'),
    category: course.category,
    isEnrolled: Boolean(enrollment),
    enrollmentTier,
    adsEnabled,
    canUpgradeAdFree,
    trialActive: enrollment?.state.trialActive ?? false,
    trialExpired: enrollment?.state.trialExpired ?? false,
    trialExpiresAt: enrollment?.state.trialExpiresAt ?? null,
    trialRemainingSec: enrollment?.state.trialRemainingSec ?? 0,
    progressPercent: enrollment?.progressPercent ?? 0,
    completedLessons: enrollment?.completedLessons ?? 0,
  };
}

const PLATFORM_TRACKS = [
  {
    slug: 'acs',
    title: 'Acs',
    subtitle: 'Structured academic mastery & HSC/Admission tracks',
    keywords: ['acs', 'apars'],
    fallback: 'premium' as const,
    sortOrder: 1,
  },
  {
    slug: 'fahads-tutorial',
    title: "Fahad's Tutorial",
    subtitle: 'Concept-first lessons & open demo tracks',
    keywords: ['fahad', "fahad's"],
    fallback: 'freeDemo' as const,
    sortOrder: 2,
  },
  {
    slug: 'redwans-method',
    title: "Redwan's Method",
    subtitle: 'Focused problem-solving & exam strategy tracks',
    keywords: ['redwan', "redwan's"],
    fallback: null,
    sortOrder: 3,
  },
  {
    slug: 'hulkenistain',
    title: 'Hulkenistain',
    subtitle: 'High-impact science, math & admission preparation',
    keywords: ['hulkenistain', 'hulkenstein', 'hulken'],
    fallback: null,
    sortOrder: 4,
  },
  {
    slug: '10ms',
    title: '10MS',
    subtitle: '10 Minute School academic & skill courses',
    keywords: ['10ms', '10 minute', 'ten minute'],
    fallback: null,
    sortOrder: 5,
  },
  {
    slug: 'udvas',
    title: 'Udvas',
    subtitle: 'Board & admission preparation programs',
    keywords: ['udvas', 'udvash'],
    fallback: null,
    sortOrder: 6,
  },
];

let platformCategoriesEnsured = false;

async function ensurePlatformCategories(): Promise<void> {
  if (platformCategoriesEnsured) return;
  try {
    await Promise.all(
      PLATFORM_TRACKS.map((track) =>
        prisma.category.upsert({
          where: { slug: track.slug },
          update: { name: track.title, sortOrder: track.sortOrder },
          create: {
            name: track.title,
            slug: track.slug,
            description: track.subtitle,
            sortOrder: track.sortOrder,
          },
        })
      )
    );
    platformCategoriesEnsured = true;
  } catch (err) {
    console.warn('Could not ensure platform categories:', err);
  }
}

function normalizeAcademicText(raw: string): string {
  const bnDigits = '০১২৩৪৫৬৭৮৯';
  let out = raw;
  for (let i = 0; i < bnDigits.length; i++) {
    out = out.split(bnDigits[i]).join(String(i));
  }
  return out
    .replace(/এসএসসি|দাখিল/g, ' ssc ')
    .replace(/এইচএসসি|আলিম/g, ' hsc ')
    .replace(/অ্যাডমিশন|ভর্তি/g, ' admission ')
    .replace(/নবম/g, ' class 9 ')
    .replace(/অষ্টম/g, ' class 8 ')
    .replace(/সপ্তম/g, ' class 7 ')
    .replace(/ষষ্ঠ/g, ' class 6 ')
    .replace(/পঞ্চম/g, ' class 5 ')
    .replace(/ক্লাস/g, ' class ')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function matchesBatchFilter(
  c: {
    batchName?: string | null;
    className?: string | null;
    title?: string | null;
    subtitle?: string | null;
    category?: { name?: string | null } | null;
    tags?: unknown;
  },
  batch: string
): boolean {
  if (!batch || batch.toLowerCase() === 'all') return true;
  const target = normalizeAcademicText(batch);
  if (!target) return true;
  const tokens = new Set<string>([target, target.replace(/\s+/g, '')]);
  const yrMatch = target.match(/^(hsc|ssc|dakhil|alim)\s*(?:20)?(\d{2})$/);
  if (yrMatch) {
    const examGroup = yrMatch[1] === 'dakhil' ? 'ssc' : yrMatch[1] === 'alim' ? 'hsc' : yrMatch[1];
    const yy = yrMatch[2];
    tokens.add(`${examGroup} ${yy}`);
    tokens.add(`${examGroup}${yy}`);
    tokens.add(`${examGroup} 20${yy}`);
    tokens.add(`${examGroup}20${yy}`);
    tokens.add(`${examGroup} batch 20${yy}`);
    if (examGroup === 'ssc') {
      tokens.add('class 10');
      tokens.add('class10');
    }
    if (examGroup === 'hsc') {
      tokens.add('class 11');
      tokens.add('class 12');
    }
  }
  const classMatch = target.match(/^class\s*(\d+)$/);
  if (classMatch) {
    tokens.add(`class ${classMatch[1]}`);
    tokens.add(`class${classMatch[1]}`);
  }
  const haystack = normalizeAcademicText(
    [
      c.batchName || '',
      c.className || '',
      c.title || '',
      c.subtitle || '',
      c.category?.name || '',
      ...(Array.isArray(c.tags) ? c.tags : []),
    ].join(' ')
  );
  const compact = haystack.replace(/\s+/g, '');
  for (const t of tokens) {
    if (haystack.includes(t) || compact.includes(t.replace(/\s+/g, ''))) {
      return true;
    }
  }
  return false;
}

router.get('/home', optionalAuth, async (req: AuthRequest, res, next) => {
  try {
    await ensurePlatformCategories();
    const batch = (req.query.batch as string)?.trim() || '';

    const [categories, courses, upcomingExams] = await Promise.all([
      prisma.category.findMany({ orderBy: { sortOrder: 'asc' } }),
      prisma.course.findMany({
        where: { isPublished: true },
        include: {
          category: true,
          chapters: { select: { lessons: { select: { id: true, isDemo: true } } } },
          _count: { select: { enrollments: true } },
        },
        orderBy: { createdAt: 'desc' },
      }),
      req.user
        ? prisma.exam.findMany({
            where: { isPublished: true },
            include: { _count: { select: { questions: true } } },
            orderBy: { scheduledStartAt: 'asc' },
            take: 6,
          })
        : Promise.resolve([]),
    ]);

    const enrollmentMap = new Map<
      string,
      { progressPercent: number; completedLessons: number; state: EffectiveEnrollmentState }
    >();
    let continueLearning: Array<ReturnType<typeof formatCourseCard> & { lastLessonId?: string }> = [];

    if (req.user) {
      const isAdminUser = req.user.role === 'ADMIN';
      const nowMs = Date.now();
      const enrollments = await prisma.enrollment.findMany({
        where: { userId: req.user.sub, status: 'ACTIVE' },
        orderBy: { lastAccessedAt: 'desc' },
      });
      for (const e of enrollments) {
        enrollmentMap.set(e.courseId, {
          progressPercent: e.progressPercent,
          completedLessons: e.completedLessons,
          state: isAdminUser
            ? resolveEffectiveEnrollmentState({ accessTier: 'PAID_AD_FREE' }, nowMs)
            : resolveEffectiveEnrollmentState(e, nowMs),
        });
      }

      const recentProgress = await prisma.playbackProgress.findMany({
        where: { userId: req.user.sub },
        include: { lesson: { include: { chapter: true } } },
        orderBy: { lastWatchedAt: 'desc' },
      });
      const lastLessonByCourse = new Map<string, string>();
      for (const p of recentProgress) {
        const cid = p.lesson.chapter.courseId;
        if (!lastLessonByCourse.has(cid)) lastLessonByCourse.set(cid, p.lessonId);
      }

      continueLearning = courses
        .filter((c) => enrollmentMap.has(c.id))
        .map((c) => ({
          ...formatCourseCard(c, enrollmentMap),
          lastLessonId: lastLessonByCourse.get(c.id),
        }));
    }

    const allFormatted = courses.map((c) => formatCourseCard(c, enrollmentMap));
    const formatted =
      batch && batch.toLowerCase() !== 'all'
        ? allFormatted.filter((c) => matchesBatchFilter(c, batch))
        : allFormatted;
    const freeDemoList = formatted.filter((c) => !c.isPremium || c.demoLessons > 0);
    const premiumList = formatted.filter((c) => c.isPremium);

    const platformSections = PLATFORM_TRACKS.map((track) => {
      const matched = formatted.filter((c) => {
        if (c.category?.slug === track.slug) return true;
        const haystack = [
          c.category?.name || '',
          c.instructorName || '',
          c.title || '',
          c.subtitle || '',
          ...(Array.isArray(c.tags) ? c.tags : []),
        ]
          .join(' ')
          .toLowerCase();
        return track.keywords.some((kw) => haystack.includes(kw));
      });
      const resolvedCourses =
        matched.length > 0
          ? matched
          : track.fallback === 'premium'
            ? premiumList
            : track.fallback === 'freeDemo'
              ? freeDemoList
              : [];
      return {
        slug: track.slug,
        title: track.title,
        subtitle: track.subtitle,
        courses: resolvedCourses,
      };
    });

    const mostPurchasedList = [...formatted]
      .sort((a, b) => {
        if (b.enrollmentCount !== a.enrollmentCount) {
          return b.enrollmentCount - a.enrollmentCount;
        }
        if (a.isPopular !== b.isPopular) {
          return a.isPopular ? -1 : 1;
        }
        return b.ratingAvg - a.ratingAvg;
      })
      .slice(0, 8);

    return res.json({
      categories,
      featured: formatted.filter((c) => c.isFeatured),
      continueLearning,
      popular: mostPurchasedList,
      recentlyAdded: formatted.slice(0, 8),
      recommended: [...formatted].sort((a, b) => b.ratingAvg - a.ratingAvg).slice(0, 6),
      freeDemo: freeDemoList,
      premium: premiumList,
      platformSections,
      upcomingExams: upcomingExams.map((ex) => ({
        id: ex.id,
        title: ex.title,
        description: ex.description,
        examType: ex.examType,
        subject: ex.subject,
        durationMinutes: ex.durationMinutes,
        totalMarks: ex.totalMarks,
        negativeMarking: ex.negativeMarking,
        questionCount: ex._count.questions,
        scheduledStartAt: ex.scheduledStartAt,
      })),
    });
  } catch (err) {
    next(err);
  }
});

router.get('/', optionalAuth, async (req: AuthRequest, res, next) => {
  try {
    const q = (req.query.q as string)?.trim() || '';
    const category = (req.query.category as string)?.trim() || '';
    const rawTier = (req.query.tier as string)?.trim() || ''; // free | premium
    const rawFree = (req.query.free as string)?.trim() || '';
    const tier =
      rawTier || (rawFree === 'true' ? 'free' : rawFree === 'false' ? 'premium' : '');
    const level = (req.query.level as string)?.trim() || '';
    const batch = (req.query.batch as string)?.trim() || '';
    const enrolledOnly = String(req.query.enrolled || '').toLowerCase() === 'true';

    const courses = await prisma.course.findMany({
      where: {
        isPublished: true,
        ...(category ? { category: { slug: category } } : {}),
        ...(tier === 'free' ? { isPremium: false } : {}),
        ...(tier === 'premium' ? { isPremium: true } : {}),
        ...(level ? { level } : {}),
      },
      include: {
        category: true,
        chapters: { select: { lessons: { select: { id: true, isDemo: true } } } },
        _count: { select: { enrollments: true } },
      },
      orderBy: [{ isFeatured: 'desc' }, { ratingAvg: 'desc' }],
    });

    const enrollmentMap = new Map<
      string,
      { progressPercent: number; completedLessons: number; state: EffectiveEnrollmentState }
    >();
    if (req.user) {
      const isAdminUser = req.user.role === 'ADMIN';
      const nowMs = Date.now();
      const enrollments = await prisma.enrollment.findMany({
        where: { userId: req.user.sub, status: 'ACTIVE' },
      });
      for (const e of enrollments) {
        enrollmentMap.set(e.courseId, {
          progressPercent: e.progressPercent,
          completedLessons: e.completedLessons,
          state: isAdminUser
            ? resolveEffectiveEnrollmentState({ accessTier: 'PAID_AD_FREE' }, nowMs)
            : resolveEffectiveEnrollmentState(e, nowMs),
        });
      }
    }

    let result = courses.map((c) => formatCourseCard(c, enrollmentMap));

    if (enrolledOnly) {
      result = result.filter((c) => c.isEnrolled);
    }

    if (batch && batch.toLowerCase() !== 'all') {
      result = result.filter((c) => matchesBatchFilter(c, batch));
    }

    if (q) {
      const lower = q.toLowerCase();
      result = result.filter(
        (c) =>
          c.title.toLowerCase().includes(lower) ||
          c.subtitle.toLowerCase().includes(lower) ||
          c.instructorName.toLowerCase().includes(lower) ||
          (c.batchName || '').toLowerCase().includes(lower) ||
          (c.className || '').toLowerCase().includes(lower) ||
          c.category.name.toLowerCase().includes(lower) ||
          c.tags.some((t: string) => t.toLowerCase().includes(lower))
      );
    }

    return res.json({ courses: result });
  } catch (err) {
    next(err);
  }
});

// Public immutable media proxy strictly for course thumbnails & note resources (never private videos)
router.get('/media', async (req, res, next) => {
  try {
    const key = String(req.query.key || '').trim();
    if (!key || key.includes('..')) {
      return res.status(400).json({ error: 'Invalid media key' });
    }
    const target = resolveR2Target(key);
    const allowed =
      target.rawKey.startsWith('courses/') &&
      (target.rawKey.includes('/thumbnails/') || target.rawKey.includes('/resources/'));
    if (!allowed) {
      return res.status(403).json({ error: 'Media access forbidden' });
    }

    res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');

    if (target.client) {
      const obj = await target.client.send(
        new GetObjectCommand({ Bucket: target.bucketName, Key: target.rawKey })
      );
      if (obj.ContentType) res.setHeader('Content-Type', obj.ContentType);
      if (obj.ContentLength) res.setHeader('Content-Length', String(obj.ContentLength));
      if (obj.Body && typeof (obj.Body as any).pipe === 'function') {
        (obj.Body as NodeJS.ReadableStream).pipe(res);
        return;
      }
      if (obj.Body && typeof (obj.Body as any).transformToByteArray === 'function') {
        const bytes = await (obj.Body as any).transformToByteArray();
        return res.send(Buffer.from(bytes));
      }
      return res.status(404).json({ error: 'Media not found' });
    }

    const localPath = path.join(env.localStorageDir, target.rawKey);
    if (!fs.existsSync(localPath)) {
      return res.status(404).json({ error: 'Media not found' });
    }
    return res.sendFile(localPath);
  } catch (err) {
    next(err);
  }
});

router.get('/:slug', optionalAuth, async (req: AuthRequest, res, next) => {
  try {
    const course = await prisma.course.findUnique({
      where: { slug: String(req.params.slug) },
      include: {
        category: true,
        subjects: {
          orderBy: { sortOrder: 'asc' },
          include: {
            chapters: {
              orderBy: { sortOrder: 'asc' },
              include: {
                lessons: {
                  where: { isPublished: true },
                  orderBy: [{ lectureNumber: 'asc' }, { sortOrder: 'asc' }],
                  include: {
                    videoAsset: {
                      select: {
                        processingStatus: true,
                        qualitiesJson: true,
                        subtitlesJson: true,
                        fileSizeBytes: true,
                      },
                    },
                  },
                },
              },
            },
            notes: { orderBy: [{ sortOrder: 'asc' }, { createdAt: 'desc' }] },
            exams: {
              where: { isPublished: true },
              orderBy: { createdAt: 'desc' },
              include: { _count: { select: { questions: true } } },
            },
          },
        },
        chapters: {
          orderBy: { sortOrder: 'asc' },
          include: {
            lessons: {
              where: { isPublished: true },
              orderBy: [{ lectureNumber: 'asc' }, { sortOrder: 'asc' }],
              include: {
                videoAsset: {
                  select: {
                    processingStatus: true,
                    qualitiesJson: true,
                    subtitlesJson: true,
                    fileSizeBytes: true,
                  },
                },
              },
            },
          },
        },
        notes: { orderBy: [{ sortOrder: 'asc' }, { createdAt: 'desc' }] },
        reviews: {
          orderBy: { createdAt: 'desc' },
          take: 20,
          include: {
            user: { select: { id: true, fullName: true, avatarUrl: true } },
          },
        },
        exams: {
          where: { isPublished: true },
          include: { _count: { select: { questions: true } } },
        },
      },
    });

    if (!course || (!course.isPublished && req.user?.role !== 'ADMIN')) {
      return res.status(404).json({ error: 'Course not found' });
    }

    let isEnrolled = false;
    let enrollmentState: EffectiveEnrollmentState | null = null;
    let enrollmentProgress = 0;
    let userHasUsedTrial = false;
    const progressByLesson = new Map<string, { positionSec: number; completed: boolean }>();

    if (req.user) {
      const [enrollment, usedRegistryRow, usedTrialEnrollment] = await Promise.all([
        prisma.enrollment.findUnique({
          where: { userId_courseId: { userId: req.user.sub, courseId: course.id } },
        }),
        prisma.hardwareTrialRegistry.findFirst({
          where: {
            OR: [
              { firstUserId: req.user.sub },
              ...(req.user.deviceKeyHash ? [{ boundDeviceKeyHash: req.user.deviceKeyHash }] : []),
            ],
          },
          select: { id: true },
        }),
        prisma.enrollment.findFirst({
          where: { userId: req.user.sub, trialExpiresAt: { not: null } },
          select: { id: true },
        }),
      ]);

      userHasUsedTrial = Boolean(usedRegistryRow || usedTrialEnrollment);

      if (req.user.role === 'ADMIN') {
        isEnrolled = true;
        enrollmentState = resolveEffectiveEnrollmentState({ accessTier: 'PAID_AD_FREE' });
        enrollmentProgress = enrollment?.progressPercent ?? 0;
      } else if (enrollment && enrollment.status === 'ACTIVE') {
        isEnrolled = true;
        enrollmentState = resolveEffectiveEnrollmentState(enrollment);
        enrollmentProgress = enrollment.progressPercent;
      }

      const lessonIds = course.chapters.flatMap((ch) => ch.lessons.map((l) => l.id));
      const progresses = await prisma.playbackProgress.findMany({
        where: { userId: req.user.sub, lessonId: { in: lessonIds } },
      });
      for (const p of progresses) {
        progressByLesson.set(p.lessonId, { positionSec: p.positionSec, completed: p.completed });
      }
    }

    const totalLessons = course.chapters.reduce((sum, ch) => sum + ch.lessons.length, 0);
    const paidPriceCents = resolvePaidPriceCents(course);
    const resolvedOrigCents = resolveOriginalPriceCents(course, paidPriceCents);
    const discountPercent = resolveDiscountPercent(paidPriceCents, resolvedOrigCents);
    const enrollmentTier: EnrollmentTier | null = enrollmentState ? enrollmentState.effectiveTier : null;
    const adsEnabled = Boolean(isEnrolled && enrollmentState?.adsEnabled);
    const canUpgradeAdFree = Boolean(isEnrolled && enrollmentState?.canUpgradeAdFree);
    const nativeApp = isNativeAndroidClient(req);
    const entryAd = adsEnabled
      ? buildCourseAdPayload({
          courseTitle: course.title,
          courseSlug: course.slug,
          paidPriceCents,
          placement: 'COURSE_ENTRY',
          seed: req.user?.sub || 'guest',
        })
      : null;

    return res.json({
      course: {
        id: course.id,
        slug: course.slug,
        title: course.title,
        subtitle: course.subtitle,
        description: course.description,
        thumbnailUrl: course.thumbnailUrl,
        coverUrl: course.coverUrl,
        instructorName: course.instructorName,
        instructorTitle: course.instructorTitle,
        instructorAvatar: course.instructorAvatar,
        instructorBio: course.instructorBio,
        category: course.category,
        className: course.className || null,
        batchName: course.batchName || null,
        level: course.level,
        language: course.language,
        priceCents: paidPriceCents,
        paidPriceCents,
        allowFreeEnrollment: true,
        originalCents: resolvedOrigCents,
        discountPercent,
        isPremium: true,
        totalDurationSec: course.totalDurationSec,
        totalLessons,
        ratingAvg: course.ratingAvg,
        ratingCount: course.ratingCount,
        features: JSON.parse(course.featuresJson || '[]'),
        tags: JSON.parse(course.tagsJson || '[]'),
        isEnrolled,
        enrollmentTier,
        adsEnabled,
        canUpgradeAdFree,
        trialActive: enrollmentState?.trialActive ?? false,
        trialExpired: enrollmentState?.trialExpired ?? false,
        trialExpiresAt: enrollmentState?.trialExpiresAt ?? null,
        trialRemainingSec: enrollmentState?.trialRemainingSec ?? 0,
        trialAvailableOnPlatform: nativeApp,
        trialDays: FREE_TRIAL_DURATION_DAYS,
        userHasUsedTrial,
        entryAd,
        progressPercent: enrollmentProgress,
        subjects: course.subjects.map((sub) => ({
          id: sub.id,
          name: sub.name,
          sortOrder: sub.sortOrder,
          chapters: sub.chapters.map((ch) => ({
            id: ch.id,
            title: ch.title,
            description: ch.description,
            sortOrder: ch.sortOrder,
            lessons: ch.lessons.map((l) => {
              const canWatch = Boolean(l.isDemo || isEnrolled);
              const prog = progressByLesson.get(l.id);
              return {
                id: l.id,
                title: l.title,
                description: l.description,
                topic: l.topic || null,
                lectureNumber: l.lectureNumber,
                thumbnailUrl: l.thumbnailUrl || null,
                durationSec: l.durationSec,
                isDemo: l.isDemo,
                allowDownload: isNativeAndroidClient(req) && l.allowDownload && canWatch,
                canWatch,
                resources: canWatch ? JSON.parse(l.resourcesJson || '[]') : [],
                videoStatus: l.videoAsset?.processingStatus || 'READY',
                fileSizeBytes: l.videoAsset?.fileSizeBytes || 0,
                positionSec: prog?.positionSec ?? 0,
                completed: prog?.completed ?? false,
              };
            }),
          })),
          notes: sub.notes.map((n) => ({
            id: n.id,
            title: n.title,
            topic: n.topic || null,
            description: n.description || null,
            chapterId: n.chapterId || null,
            fileUrl: isEnrolled ? n.fileUrl || null : null,
            content: isEnrolled ? n.content || null : null,
            locked: !isEnrolled,
          })),
          exams: sub.exams.map((ex) => ({
            id: ex.id,
            title: ex.title,
            examType: ex.examType,
            durationMinutes: ex.durationMinutes,
            totalMarks: ex.totalMarks,
            questionCount: ex._count.questions,
          })),
        })),
        chapters: course.chapters.map((ch) => ({
          id: ch.id,
          subjectId: ch.subjectId || null,
          title: ch.title,
          description: ch.description,
          sortOrder: ch.sortOrder,
          lessons: ch.lessons.map((l) => {
            const canWatch = Boolean(l.isDemo || isEnrolled);
            const prog = progressByLesson.get(l.id);
            return {
              id: l.id,
              title: l.title,
              description: l.description,
              topic: l.topic || null,
              lectureNumber: l.lectureNumber,
              thumbnailUrl: l.thumbnailUrl || null,
              durationSec: l.durationSec,
              isDemo: l.isDemo,
              allowDownload: isNativeAndroidClient(req) && l.allowDownload && canWatch,
              canWatch,
              resources: canWatch ? JSON.parse(l.resourcesJson || '[]') : [],
              videoStatus: l.videoAsset?.processingStatus || 'READY',
              fileSizeBytes: l.videoAsset?.fileSizeBytes || 0,
              positionSec: prog?.positionSec ?? 0,
              completed: prog?.completed ?? false,
            };
          }),
        })),
        notes: course.notes.map((n) => ({
          id: n.id,
          subjectId: n.subjectId || null,
          chapterId: n.chapterId || null,
          title: n.title,
          topic: n.topic || null,
          description: n.description || null,
          fileUrl: isEnrolled ? n.fileUrl || null : null,
          content: isEnrolled ? n.content || null : null,
          locked: !isEnrolled,
        })),
        reviews: course.reviews,
        exams: course.exams.map((ex) => ({
          id: ex.id,
          title: ex.title,
          examType: ex.examType,
          durationMinutes: ex.durationMinutes,
          totalMarks: ex.totalMarks,
          questionCount: ex._count.questions,
        })),
      },
    });
  } catch (err) {
    next(err);
  }
});

router.post('/:courseId/reviews', requireAuth, async (req: AuthRequest, res, next) => {
  try {
    const data = z
      .object({ rating: z.number().int().min(1).max(5), comment: z.string().min(5).max(1000) })
      .parse(req.body);

    const courseId = String(req.params.courseId);
    const review = await prisma.courseReview.upsert({
      where: { courseId_userId: { courseId, userId: req.user!.sub } },
      update: { rating: data.rating, comment: data.comment.trim() },
      create: {
        courseId,
        userId: req.user!.sub,
        rating: data.rating,
        comment: data.comment.trim(),
      },
      include: { user: { select: { id: true, fullName: true, avatarUrl: true } } },
    });

    const agg = await prisma.courseReview.aggregate({
      where: { courseId },
      _avg: { rating: true },
      _count: { rating: true },
    });

    await prisma.course.update({
      where: { id: courseId },
      data: {
        ratingAvg: Number((agg._avg.rating || 5).toFixed(1)),
        ratingCount: agg._count.rating,
      },
    });

    return res.status(201).json({ review });
  } catch (err) {
    next(err);
  }
});

export default router;
