import { prisma } from './prisma';
import { getOrComputeCatalogCache } from './edgeCache';
import { EffectiveEnrollmentState, EnrollmentTier, isPaidActiveEnrollment, resolveEffectiveEnrollmentState } from './courseAds';

export async function checkLessonAccess(lessonId: string, user?: { sub: string; role: string }) {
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

