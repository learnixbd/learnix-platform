import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import { isNativeAndroidClient } from '../lib/bsaSecurity';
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
  },
  enrollmentMap?: Map<string, { progressPercent: number; completedLessons: number }>
) {
  const totalLessons = course.chapters.reduce((sum, ch) => sum + ch.lessons.length, 0);
  const demoLessons = course.chapters.reduce(
    (sum, ch) => sum + ch.lessons.filter((l) => l.isDemo).length,
    0
  );
  const enrollment = enrollmentMap?.get(course.id);

  return {
    id: course.id,
    slug: course.slug,
    title: course.title,
    subtitle: course.subtitle,
    thumbnailUrl: course.thumbnailUrl,
    coverUrl: course.coverUrl,
    instructorName: course.instructorName,
    instructorTitle: course.instructorTitle,
    level: course.level,
    priceCents: course.priceCents,
    originalCents: course.originalCents,
    isPremium: course.isPremium,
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
    progressPercent: enrollment?.progressPercent ?? 0,
    completedLessons: enrollment?.completedLessons ?? 0,
  };
}

router.get('/home', optionalAuth, async (req: AuthRequest, res, next) => {
  try {
    const [categories, courses, upcomingExams] = await Promise.all([
      prisma.category.findMany({ orderBy: { sortOrder: 'asc' } }),
      prisma.course.findMany({
        where: { isPublished: true },
        include: {
          category: true,
          chapters: { select: { lessons: { select: { id: true, isDemo: true } } } },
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

    const enrollmentMap = new Map<string, { progressPercent: number; completedLessons: number }>();
    let continueLearning: Array<ReturnType<typeof formatCourseCard> & { lastLessonId?: string }> = [];

    if (req.user) {
      const enrollments = await prisma.enrollment.findMany({
        where: { userId: req.user.sub, status: 'ACTIVE' },
        orderBy: { lastAccessedAt: 'desc' },
      });
      for (const e of enrollments) {
        enrollmentMap.set(e.courseId, {
          progressPercent: e.progressPercent,
          completedLessons: e.completedLessons,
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

    const formatted = courses.map((c) => formatCourseCard(c, enrollmentMap));

    return res.json({
      categories,
      featured: formatted.filter((c) => c.isFeatured),
      continueLearning,
      popular: formatted.filter((c) => c.isPopular),
      recentlyAdded: formatted.slice(0, 8),
      recommended: [...formatted].sort((a, b) => b.ratingAvg - a.ratingAvg).slice(0, 6),
      freeDemo: formatted.filter((c) => !c.isPremium || c.demoLessons > 0),
      premium: formatted.filter((c) => c.isPremium),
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
    const tier = (req.query.tier as string)?.trim() || ''; // free | premium
    const level = (req.query.level as string)?.trim() || '';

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
      },
      orderBy: [{ isFeatured: 'desc' }, { ratingAvg: 'desc' }],
    });

    const enrollmentMap = new Map<string, { progressPercent: number; completedLessons: number }>();
    if (req.user) {
      const enrollments = await prisma.enrollment.findMany({
        where: { userId: req.user.sub, status: 'ACTIVE' },
      });
      for (const e of enrollments) {
        enrollmentMap.set(e.courseId, {
          progressPercent: e.progressPercent,
          completedLessons: e.completedLessons,
        });
      }
    }

    let result = courses.map((c) => formatCourseCard(c, enrollmentMap));
    if (q) {
      const lower = q.toLowerCase();
      result = result.filter(
        (c) =>
          c.title.toLowerCase().includes(lower) ||
          c.subtitle.toLowerCase().includes(lower) ||
          c.instructorName.toLowerCase().includes(lower) ||
          c.category.name.toLowerCase().includes(lower) ||
          c.tags.some((t: string) => t.toLowerCase().includes(lower))
      );
    }

    return res.json({ courses: result });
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
        chapters: {
          orderBy: { sortOrder: 'asc' },
          include: {
            lessons: {
              where: { isPublished: true },
              orderBy: { sortOrder: 'asc' },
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
    let enrollmentProgress = 0;
    const progressByLesson = new Map<string, { positionSec: number; completed: boolean }>();

    if (req.user) {
      const enrollment = await prisma.enrollment.findUnique({
        where: { userId_courseId: { userId: req.user.sub, courseId: course.id } },
      });
      if (enrollment && enrollment.status === 'ACTIVE') {
        isEnrolled = true;
        enrollmentProgress = enrollment.progressPercent;
      } else if (req.user.role === 'ADMIN') {
        isEnrolled = true;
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
        level: course.level,
        language: course.language,
        priceCents: course.priceCents,
        originalCents: course.originalCents,
        isPremium: course.isPremium,
        totalDurationSec: course.totalDurationSec,
        totalLessons,
        ratingAvg: course.ratingAvg,
        ratingCount: course.ratingCount,
        features: JSON.parse(course.featuresJson || '[]'),
        tags: JSON.parse(course.tagsJson || '[]'),
        isEnrolled,
        progressPercent: enrollmentProgress,
        chapters: course.chapters.map((ch) => ({
          id: ch.id,
          title: ch.title,
          description: ch.description,
          sortOrder: ch.sortOrder,
          lessons: ch.lessons.map((l) => {
            const canWatch = l.isDemo || !course.isPremium || isEnrolled;
            const prog = progressByLesson.get(l.id);
            return {
              id: l.id,
              title: l.title,
              description: l.description,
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
