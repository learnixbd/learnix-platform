import { Router } from 'express';
import { z } from 'zod';
import { v4 as uuidv4 } from 'uuid';
import { prisma } from '../lib/prisma';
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

  const originalCents = course.priceCents;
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
    const { courseId, couponCode } = z
      .object({ courseId: z.string().min(1), couponCode: z.string().max(40).optional() })
      .parse(req.body);

    const existingEnrollment = await prisma.enrollment.findUnique({
      where: { userId_courseId: { userId: req.user!.sub, courseId } },
    });
    if (existingEnrollment && existingEnrollment.status === 'ACTIVE') {
      return res.status(409).json({ error: 'You are already enrolled in this course' });
    }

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
          provider: calc.finalCents === 0 ? 'FREE_ENROLLMENT' : 'LEARNIX_PAY',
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
        update: { status: 'ACTIVE', lastAccessedAt: new Date() },
        create: {
          userId: req.user!.sub,
          courseId: calc.course.id,
          status: 'ACTIVE',
        },
      });

      await tx.notification.create({
        data: {
          userId: req.user!.sub,
          title: 'Enrollment Confirmed',
          message: `You now have full access to "${calc.course.title}" including HD streaming & offline downloads.`,
          type: 'COURSE',
          linkUrl: `/courses/${calc.course.slug}`,
        },
      });

      return { payment, enrollment };
    });

    return res.status(201).json({
      message: 'Enrolled successfully',
      enrollment: result.enrollment,
      payment: result.payment,
    });
  } catch (err) {
    next(err);
  }
});

export default router;
