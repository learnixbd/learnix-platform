import { Router } from 'express';
import { z } from 'zod';
import { v4 as uuidv4 } from 'uuid';
import { prisma } from '../lib/prisma';
import {
  EnrollmentTier,
  normalizeEnrollmentTier,
  resolvePaidPriceCents,
} from '../lib/courseAds';
import { requireAuth, AuthRequest } from '../middleware/auth';

const router = Router();

/**
 * Authoritative backend coupon evaluation & price computation.
 * Never trusts client-submitted prices or discount amounts.
 */
async function evaluateCouponForCourse(userId: string, courseId: string, rawCode?: string) {
  const course = await prisma.course.findUnique({ where: { id: courseId } });
  if (!course || !course.isPublished) {
    throw Object.assign(new Error('Course not found'), { status: 404 });
  }

  const originalCents = resolvePaidPriceCents(course);
  if (!rawCode || !rawCode.trim()) {
    return {
      course,
      coupon: null,
      originalCents,
      discountCents: 0,
      finalCents: originalCents,
    };
  }

  const code = rawCode.trim().toUpperCase();
  const coupon = await prisma.coupon.findUnique({ where: { code } });
  if (!coupon || !coupon.isActive) {
    throw Object.assign(new Error('Invalid or inactive coupon code'), { status: 400 });
  }

  if (coupon.expiresAt && coupon.expiresAt < new Date()) {
    throw Object.assign(new Error('This coupon has expired'), { status: 400 });
  }

  if (coupon.courseId && coupon.courseId !== course.id) {
    throw Object.assign(new Error('This coupon is not valid for the selected course'), { status: 400 });
  }

  if (originalCents > 0 && originalCents < coupon.minPurchaseCents) {
    throw Object.assign(
      new Error(`Minimum purchase of ৳${Math.round(coupon.minPurchaseCents / 100)} required`),
      { status: 400 }
    );
  }

  if (coupon.maxUses !== null && coupon.usedCount >= coupon.maxUses) {
    throw Object.assign(new Error('Coupon usage limit reached'), { status: 400 });
  }

  const userRedemptions = await prisma.couponRedemption.count({
    where: { couponId: coupon.id, userId },
  });
  if (userRedemptions >= coupon.perUserLimit) {
    throw Object.assign(new Error('You have already reached the usage limit for this coupon'), {
      status: 400,
    });
  }

  let discountCents = 0;
  if (coupon.discountType === 'PERCENTAGE') {
    discountCents = Math.floor((originalCents * Math.min(coupon.discountValue, 100)) / 100);
  } else {
    discountCents = Math.min(coupon.discountValue, originalCents);
  }

  const finalCents = Math.max(0, originalCents - discountCents);

  return { course, coupon, originalCents, discountCents, finalCents };
}

router.post('/validate', requireAuth, async (req: AuthRequest, res, next) => {
  try {
    const { courseId, code } = z
      .object({ courseId: z.string().min(1), code: z.string().min(1).max(40) })
      .parse(req.body);

    const calc = await evaluateCouponForCourse(req.user!.sub, courseId, code);
    return res.json({
      valid: true,
      code: calc.coupon?.code,
      description: calc.coupon?.description,
      discountType: calc.coupon?.discountType,
      discountValue: calc.coupon?.discountValue,
      originalCents: calc.originalCents,
      discountCents: calc.discountCents,
      finalCents: calc.finalCents,
    });
  } catch (err) {
    next(err);
  }
});

router.post('/checkout', requireAuth, async (req: AuthRequest, res, next) => {
  try {
    const { courseId, couponCode, mode } = z
      .object({
        courseId: z.string().min(1),
        couponCode: z.string().max(40).optional(),
        mode: z.enum(['FREE', 'PAID']).optional(),
      })
      .parse(req.body);

    const course = await prisma.course.findUnique({ where: { id: courseId } });
    if (!course || !course.isPublished) {
      return res.status(404).json({ error: 'Course not found' });
    }

    const existingEnrollment = await prisma.enrollment.findUnique({
      where: { userId_courseId: { userId: req.user!.sub, courseId } },
    });
    const existingActive = existingEnrollment && existingEnrollment.status === 'ACTIVE';
    const existingTier: EnrollmentTier | null = existingActive
      ? normalizeEnrollmentTier(existingEnrollment.accessTier)
      : null;

    // Default mode: if already FREE_ADS and hitting checkout without explicit mode, treat as PAID upgrade;
    // otherwise default to PAID when couponCode is supplied or mode === 'PAID', else FREE if course raw price is 0 and mode omitted.
    const requestedMode: 'FREE' | 'PAID' =
      mode ||
      (existingTier === 'FREE_ADS'
        ? 'PAID'
        : couponCode && couponCode.trim()
        ? 'PAID'
        : course.priceCents > 0
        ? 'PAID'
        : 'FREE');

    if (existingActive && existingTier === 'PAID_AD_FREE') {
      return res.status(200).json({
        message: 'You already have Ad-Free Premium access to this course',
        enrolled: true,
        upgraded: false,
        enrollmentTier: 'PAID_AD_FREE',
        adsEnabled: false,
        enrollment: existingEnrollment,
      });
    }

    if (requestedMode === 'FREE') {
      if (existingActive && existingTier === 'FREE_ADS') {
        return res.status(200).json({
          message: 'Enrolled successfully (Free Plan with Ads)',
          enrolled: true,
          upgraded: false,
          enrollmentTier: 'FREE_ADS',
          adsEnabled: true,
          enrollment: existingEnrollment,
        });
      }

      const freeResult = await prisma.$transaction(async (tx) => {
        const payment = await tx.payment.create({
          data: {
            userId: req.user!.sub,
            courseId: course.id,
            originalCents: 0,
            discountCents: 0,
            finalCents: 0,
            currency: 'BDT',
            status: 'SUCCEEDED',
            provider: 'FREE_ADS_ENROLLMENT',
            providerPaymentRef: `LNX-FREE-${uuidv4().slice(0, 12).toUpperCase()}`,
          },
        });

        const enrollment = await tx.enrollment.upsert({
          where: { userId_courseId: { userId: req.user!.sub, courseId: course.id } },
          update: {
            status: 'ACTIVE',
            accessTier: 'FREE_ADS',
            lastAccessedAt: new Date(),
          },
          create: {
            userId: req.user!.sub,
            courseId: course.id,
            status: 'ACTIVE',
            accessTier: 'FREE_ADS',
          },
        });

        await tx.notification.create({
          data: {
            userId: req.user!.sub,
            title: 'Free Enrollment Activated',
            message: `You are now enrolled in "${course.title}" (Free Ad-Supported Plan). Upgrade anytime with TK for 100% Ad-Free classes.`,
            type: 'COURSE',
            linkUrl: `/courses/${course.slug}`,
          },
        });

        return { payment, enrollment };
      });

      return res.status(201).json({
        message: 'Enrolled for Free (Ad-Supported). Upgrade anytime for Ad-Free playback!',
        enrolled: true,
        upgraded: false,
        enrollmentTier: 'FREE_ADS',
        adsEnabled: true,
        enrollment: freeResult.enrollment,
        payment: freeResult.payment,
      });
    }

    // PAID_AD_FREE mode (Direct TK purchase OR Free -> TK Ad-Free Upgrade)
    const wasFreeUpgrade = existingActive && existingTier === 'FREE_ADS';
    const calc = await evaluateCouponForCourse(req.user!.sub, courseId, couponCode);

    const result = await prisma.$transaction(async (tx) => {
      const payment = await tx.payment.create({
        data: {
          userId: req.user!.sub,
          courseId: calc.course.id,
          couponId: calc.coupon?.id,
          originalCents: calc.originalCents,
          discountCents: calc.discountCents,
          finalCents: calc.finalCents,
          currency: 'BDT',
          status: 'SUCCEEDED',
          provider: wasFreeUpgrade ? 'LEARNIX_PAY_UPGRADE' : 'LEARNIX_PAY',
          providerPaymentRef: `LNX-PAY-${uuidv4().slice(0, 12).toUpperCase()}`,
        },
      });

      if (calc.coupon) {
        await tx.coupon.update({
          where: { id: calc.coupon.id },
          data: { usedCount: { increment: 1 } },
        });
        await tx.couponRedemption.create({
          data: {
            couponId: calc.coupon.id,
            userId: req.user!.sub,
            paymentId: payment.id,
            discountCents: calc.discountCents,
          },
        });
      }

      const enrollment = await tx.enrollment.upsert({
        where: { userId_courseId: { userId: req.user!.sub, courseId: calc.course.id } },
        update: {
          status: 'ACTIVE',
          accessTier: 'PAID_AD_FREE',
          upgradedAt: new Date(),
          lastAccessedAt: new Date(),
        },
        create: {
          userId: req.user!.sub,
          courseId: calc.course.id,
          status: 'ACTIVE',
          accessTier: 'PAID_AD_FREE',
          upgradedAt: new Date(),
        },
      });

      await tx.notification.create({
        data: {
          userId: req.user!.sub,
          title: wasFreeUpgrade ? 'Upgraded to Ad-Free Premium' : 'Ad-Free Enrollment Confirmed',
          message: `You now have 100% Ad-Free Premium access to "${calc.course.title}" including HD streaming & offline downloads.`,
          type: 'COURSE',
          linkUrl: `/courses/${calc.course.slug}`,
        },
      });

      return { payment, enrollment };
    });

    return res.status(201).json({
      message: wasFreeUpgrade
        ? 'Upgraded to Ad-Free Premium successfully!'
        : 'Enrolled with Ad-Free Premium access!',
      enrolled: true,
      upgraded: Boolean(wasFreeUpgrade),
      enrollmentTier: 'PAID_AD_FREE',
      adsEnabled: false,
      enrollment: result.enrollment,
      payment: result.payment,
    });
  } catch (err) {
    next(err);
  }
});

export default router;
