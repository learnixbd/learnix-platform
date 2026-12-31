import { Router } from 'express';
import { prisma } from '../lib/prisma';
import { requireAuth, AuthRequest } from '../middleware/auth';
import { ensureUserReferralCode, getPaymentGatewayNumbers } from './wallet';
import { getPlatformConfig } from '../lib/platformConfig';

const router = Router();

router.get('/dashboard', requireAuth, async (req: AuthRequest, res, next) => {
  try {
    const userId = req.user!.sub;
    const isAdminUser = req.user!.role === 'ADMIN';

    const referralCode = await ensureUserReferralCode(userId);

    const [
      userRow,
      referralCount,
      enrollments,
      payments,
      completedLessonsCount,
      downloads,
      examAttempts,
      upcomingExams,
      certificates,
      notifications,
    ] = await Promise.all([
      prisma.user.findUniqueOrThrow({
        where: { id: userId },
        select: {
          walletBalanceCents: true,
          referralCode: true,
          referredById: true,
          verifiedPhoneNorm: true,
        },
      }),
      prisma.referralHardwareClaim.count({ where: { referrerUserId: userId } }),
      prisma.enrollment.findMany({
        where: { userId, status: 'ACTIVE', accessTier: 'PAID_AD_FREE' },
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
      prisma.payment.findMany({
        where: { userId, status: 'SUCCEEDED' },
        include: {
          course: { select: { id: true, title: true, slug: true, batchName: true } },
        },
        orderBy: { createdAt: 'desc' },
        take: 25,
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

    const allPublishedCoursesForAdmin = isAdminUser
      ? await prisma.course.findMany({
          where: { isPublished: true },
          include: {
            category: true,
            chapters: { select: { lessons: { select: { id: true } } } },
          },
          orderBy: { createdAt: 'desc' },
        })
      : [];

    const existingEnrolledCourseIds = new Set(enrollments.map((e) => e.courseId));
    const effectiveEnrolledList = [
      ...enrollments.map((e) => ({
        enrollmentId: e.id,
        courseId: e.course.id,
        slug: e.course.slug,
        title: e.course.title,
        thumbnailUrl: e.course.thumbnailUrl,
        instructorName: e.course.instructorName,
        categoryName: e.course.category.name,
        enrollmentTier: 'PREMIUM' as const,
        progressPercent: e.progressPercent,
        completedLessons: e.completedLessons,
        totalLessons: e.course.chapters.reduce((sum, ch) => sum + ch.lessons.length, 0),
        lastAccessedAt: e.lastAccessedAt,
      })),
      ...allPublishedCoursesForAdmin
        .filter((c) => !existingEnrolledCourseIds.has(c.id))
        .map((c) => ({
          enrollmentId: `admin-access-${c.id}`,
          courseId: c.id,
          slug: c.slug,
          title: c.title,
          thumbnailUrl: c.thumbnailUrl,
          instructorName: c.instructorName,
          categoryName: c.category.name,
          enrollmentTier: 'PREMIUM' as const,
          progressPercent: 0,
          completedLessons: 0,
          totalLessons: c.chapters.reduce((sum, ch) => sum + ch.lessons.length, 0),
          lastAccessedAt: c.updatedAt,
        })),
    ];

    const avgProgress =
      effectiveEnrolledList.length > 0
        ? Math.round(
            effectiveEnrolledList.reduce((acc, e) => acc + e.progressPercent, 0) /
              effectiveEnrolledList.length
          )
        : 0;

    const paidEnrollments = enrollments.filter((e) => e.accessTier === 'PAID_AD_FREE');

    let activeTier: 'PREMIUM' | 'STANDARD' = isAdminUser ? 'PREMIUM' : 'STANDARD';
    let planTitle = isAdminUser ? 'Admin All-Access' : 'Standard Plan';
    const remainingDays: number | null = null;
    let isLifetime = isAdminUser;
    let dateISO: string | null = isAdminUser ? new Date().toISOString() : null;

    if (paidEnrollments.length > 0) {
      activeTier = 'PREMIUM';
      planTitle = isAdminUser ? 'Admin All-Access' : 'Premium Plus';
      isLifetime = true;
      const latestPaid = paidEnrollments[0];
      dateISO = (latestPaid.upgradedAt || latestPaid.enrolledAt).toISOString();
    }

    const paidCourseIdsInPayments = new Set(payments.map((p) => p.courseId));
    const subscriptionHistory = [
      ...payments.map((p) => ({
        id: p.id,
        courseId: p.courseId,
        courseSlug: p.course.slug,
        title: p.course.title,
        badge: p.finalCents > 0 ? 'PREMIUM+' : 'PREMIUM',
        amountTaka: Number((p.finalCents / 100).toFixed(2)),
        orderRef: `#${(p.providerPaymentRef || p.id).replace(/[^a-zA-Z0-9]/g, '').slice(-10).toLowerCase()}`,
        purchasedAt: p.createdAt.toISOString(),
      })),
      ...paidEnrollments
        .filter((e) => !paidCourseIdsInPayments.has(e.courseId))
        .map((e) => ({
          id: e.id,
          courseId: e.courseId,
          courseSlug: e.course.slug,
          title: e.course.title,
          badge: 'PREMIUM+',
          amountTaka: Number((e.course.priceCents / 100).toFixed(2)),
          orderRef: `#${e.id.replace(/[^a-zA-Z0-9]/g, '').slice(-10).toLowerCase()}`,
          purchasedAt: (e.upgradedAt || e.enrolledAt).toISOString(),
        })),
    ];

    const [platformCfg, gatewayNums, referralSum] = await Promise.all([
      getPlatformConfig(),
      getPaymentGatewayNumbers(),
      prisma.referralHardwareClaim.aggregate({
        where: { referrerUserId: userId },
        _sum: { rewardCents: true },
      }),
    ]);
    const totalReferralEarnedTk = Math.floor((referralSum._sum.rewardCents || 0) / 100);

    return res.json({
      wallet: {
        balanceCents: userRow.walletBalanceCents,
        balanceTk: Math.floor(userRow.walletBalanceCents / 100),
        referralCode: userRow.referralCode || referralCode,
        referralRewardTk: platformCfg.referralRewardTk,
        referralEnabled: platformCfg.referralEnabled,
        totalReferrals: referralCount,
        totalReferralEarnedTk,
        hasClaimedReferral: Boolean(userRow.referredById),
        verifiedPhone: userRow.verifiedPhoneNorm || null,
        bkashNumber: gatewayNums.bkashNumber,
        nagadNumber: gatewayNums.nagadNumber,
      },
      stats: {
        enrolledCourses: effectiveEnrolledList.length,
        completedLessons: completedLessonsCount,
        downloadedLessons: downloads.length,
        examsTaken: examAttempts.length,
        averageExamScore: avgExamScore,
        averageCourseProgress: avgProgress,
        certificatesEarned: certificates.length,
      },
      subscription: {
        activeTier,
        badge: activeTier === 'PREMIUM' ? 'PREMIUM+' : 'STANDARD',
        planTitle,
        remainingDays,
        isLifetime,
        dateISO,
        paidCount: isAdminUser ? effectiveEnrolledList.length : paidEnrollments.length,
        history: subscriptionHistory,
      },
      enrolledCourses: effectiveEnrolledList,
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

router.post('/community-joined', requireAuth, async (req: AuthRequest, res, next) => {
  try {
    await prisma.user.update({
      where: { id: req.user!.sub },
      data: { communityJoined: true },
    });
    return res.json({ ok: true, communityJoined: true });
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
