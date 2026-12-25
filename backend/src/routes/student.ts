import { Router } from 'express';
import { prisma } from '../lib/prisma';
import { requireAuth, AuthRequest } from '../middleware/auth';

const router = Router();

router.get('/dashboard', requireAuth, async (req: AuthRequest, res, next) => {
  try {
    const userId = req.user!.sub;

    const [
      enrollments,
      completedLessonsCount,
      downloads,
      examAttempts,
      upcomingExams,
      certificates,
      notifications,
    ] = await Promise.all([
      prisma.enrollment.findMany({
        where: { userId, status: 'ACTIVE' },
        include: {
          course: {
            include: {
              category: true,
              chapters: { select: { lessons: { select: { id: true } } } },
            },
          },
        },
        orderBy: { lastAccessedAt: 'desc' },
      }),
      prisma.playbackProgress.count({ where: { userId, completed: true } }),
      prisma.offlineDownload.findMany({
        where: { userId, status: 'ACTIVE' },
        include: {
          lesson: {
            select: {
              id: true,
              title: true,
              durationSec: true,
              chapter: { select: { course: { select: { title: true, slug: true } } } },
            },
          },
        },
        orderBy: { createdAt: 'desc' },
      }),
      prisma.examAttempt.findMany({
        where: { userId, status: { not: 'IN_PROGRESS' } },
        include: { exam: { select: { id: true, title: true, examType: true, subject: true } } },
        orderBy: { submittedAt: 'desc' },
        take: 15,
      }),
      prisma.exam.findMany({
        where: { isPublished: true },
        include: { _count: { select: { questions: true } } },
        orderBy: { scheduledStartAt: 'asc' },
        take: 5,
      }),
      prisma.certificate.findMany({
        where: { userId },
        include: { course: { select: { id: true, title: true, slug: true, instructorName: true } } },
        orderBy: { issuedAt: 'desc' },
      }),
      prisma.notification.findMany({
        where: { userId },
        orderBy: { createdAt: 'desc' },
        take: 20,
      }),
    ]);

    const avgExamScore =
      examAttempts.length > 0
        ? Number(
            (
              examAttempts.reduce(
                (acc, a) => acc + (a.maxScore > 0 ? (a.score / a.maxScore) * 100 : 0),
                0
              ) / examAttempts.length
            ).toFixed(1)
          )
        : 0;

    const avgProgress =
      enrollments.length > 0
        ? Math.round(
            enrollments.reduce((acc, e) => acc + e.progressPercent, 0) / enrollments.length
          )
        : 0;

    return res.json({
      stats: {
        enrolledCourses: enrollments.length,
        completedLessons: completedLessonsCount,
        downloadedLessons: downloads.length,
        examsTaken: examAttempts.length,
        averageExamScore: avgExamScore,
        averageCourseProgress: avgProgress,
        certificatesEarned: certificates.length,
      },
      enrolledCourses: enrollments.map((e) => ({
        enrollmentId: e.id,
        courseId: e.course.id,
        slug: e.course.slug,
        title: e.course.title,
        thumbnailUrl: e.course.thumbnailUrl,
        instructorName: e.course.instructorName,
        categoryName: e.course.category.name,
        enrollmentTier: e.accessTier === 'PAID_AD_FREE' ? 'PAID_AD_FREE' : 'FREE_ADS',
        adsEnabled: e.accessTier !== 'PAID_AD_FREE',
        progressPercent: e.progressPercent,
        completedLessons: e.completedLessons,
        totalLessons: e.course.chapters.reduce((sum, ch) => sum + ch.lessons.length, 0),
        lastAccessedAt: e.lastAccessedAt,
      })),
      downloads: downloads.map((d) => ({
        id: d.id,
        lessonId: d.lessonId,
        lessonTitle: d.lesson.title,
        courseTitle: d.lesson.chapter.course.title,
        courseSlug: d.lesson.chapter.course.slug,
        fileSizeBytes: d.fileSizeBytes,
        expiresAt: d.expiresAt,
      })),
      examHistory: examAttempts.map((a) => ({
        id: a.id,
        examId: a.exam.id,
        examTitle: a.exam.title,
        examType: a.exam.examType,
        subject: a.exam.subject,
        score: a.score,
        maxScore: a.maxScore,
        accuracyPercent: a.accuracyPercent,
        passed: a.passed,
        submittedAt: a.submittedAt,
      })),
      upcomingExams: upcomingExams.map((ex) => ({
        id: ex.id,
        title: ex.title,
        examType: ex.examType,
        subject: ex.subject,
        durationMinutes: ex.durationMinutes,
        questionCount: ex._count.questions,
        scheduledStartAt: ex.scheduledStartAt,
      })),
      certificates,
      notifications,
    });
  } catch (err) {
    next(err);
  }
});

router.get('/notifications', requireAuth, async (req: AuthRequest, res, next) => {
  try {
    const userId = req.user!.sub;
    const filter = String(req.query.filter || 'all').toLowerCase();
    const q = String(req.query.q || '').trim().toLowerCase();

    const where: Record<string, unknown> = { userId };
    if (filter === 'comments') {
      where.type = 'COMMENT';
    }

    const [allRows, unreadCount] = await Promise.all([
      prisma.notification.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        take: 60,
      }),
      prisma.notification.count({
        where: { userId, isRead: false },
      }),
    ]);

    const notifications = q
      ? allRows.filter(
          (n) =>
            n.title.toLowerCase().includes(q) ||
            n.message.toLowerCase().includes(q)
        )
      : allRows;

    return res.json({ notifications, unreadCount });
  } catch (err) {
    next(err);
  }
});

router.post('/notifications/read-all', requireAuth, async (req: AuthRequest, res, next) => {
  try {
    await prisma.notification.updateMany({
      where: { userId: req.user!.sub, isRead: false },
      data: { isRead: true },
    });
    return res.json({ message: 'All notifications marked as read' });
  } catch (err) {
    next(err);
  }
});

router.patch('/notifications/:id/read', requireAuth, async (req: AuthRequest, res, next) => {
  try {
    await prisma.notification.updateMany({
      where: { id: String(req.params.id), userId: req.user!.sub },
      data: { isRead: true },
    });
    return res.json({ message: 'Notification marked as read' });
  } catch (err) {
    next(err);
  }
});

router.delete('/notifications/:id', requireAuth, async (req: AuthRequest, res, next) => {
  try {
    await prisma.notification.deleteMany({
      where: { id: String(req.params.id), userId: req.user!.sub },
    });
    return res.json({ message: 'Notification removed' });
  } catch (err) {
    next(err);
  }
});

export default router;
