import { Router } from 'express';
import { z } from 'zod';
import { v4 as uuidv4 } from 'uuid';
import { prisma } from '../lib/prisma';
import { isNativeAndroidClient } from '../lib/bsaSecurity';
import {
  EnrollmentTier,
  FREE_TRIAL_DURATION_DAYS,
  FREE_TRIAL_DURATION_MS,
  resolveEffectiveEnrollmentState,
  resolvePaidPriceCents,
} from '../lib/courseAds';
import {
  detectVpnOrProxyRequest,
  issueChipTrialChallenge,
  verifyChipTrialAttestation,
} from '../lib/hardwareTrialGuard';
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

/**
 * Step 1 of 7-Day Ad-Free Mobile Hardware Trial:
 * Issues a single-use cryptographic challenge strictly to verified primary-profile Android devices
 * without active VPN/Proxy and with no prior trial usage on the account or bound device.
 */
router.post('/trial/challenge', requireAuth, async (req: AuthRequest, res, next) => {
  try {
    if (!isNativeAndroidClient(req) || req.user!.platform !== 'APK') {
      return res.status(403).json({
        code: 'MOBILE_DEVICE_REQUIRED',
        error: '7-Day Free Trial is exclusively available on the official Learnix Android mobile app.',
      });
    }

    if (req.nativeIntegrityState && req.nativeIntegrityState.userSlot !== 0) {
      return res.status(403).json({
        code: 'SECONDARY_PROFILE_BLOCKED',
        error: '7-Day Free Trial is only available on the primary phone profile.',
      });
    }

    const vpnCheck = detectVpnOrProxyRequest(req, req.nativeIntegrityState);
    if (vpnCheck.blocked) {
      return res.status(403).json({
        code: 'VPN_PROXY_BLOCKED',
        error: vpnCheck.reason,
      });
    }

    const [existingHwTrial, existingTrialEnrollment] = await Promise.all([
      prisma.hardwareTrialRegistry.findFirst({
        where: {
          OR: [
            { firstUserId: req.user!.sub },
            { boundDeviceKeyHash: req.user!.deviceKeyHash },
          ],
        },
        select: { id: true },
      }),
      prisma.enrollment.findFirst({
        where: { userId: req.user!.sub, trialExpiresAt: { not: null } },
        select: { id: true },
      }),
    ]);

    if (existingHwTrial || existingTrialEnrollment) {
      return res.status(409).json({
        code: 'DEVICE_TRIAL_ALREADY_USED',
        error: '7-Day Free Trial has already been used on this mobile device or account.',
      });
    }

    const challenge = issueChipTrialChallenge(req.user!.sub, req.user!.deviceKeyHash);
    return res.json(challenge);
  } catch (err) {
    next(err);
  }
});

/**
 * Step 2 of 7-Day Ad-Free Mobile Hardware Trial:
 * Verifies the encrypted native C++ `LXCHIP1` chip envelope + Widevine TEE unique chip ID +
 * Android Hardware Keystore X.509 certificate chain & permanently locks 1 physical device = 1 free trial ever.
 */
router.post('/trial/activate', requireAuth, async (req: AuthRequest, res, next) => {
  try {
    const body = z
      .object({
        courseId: z.string().min(1),
        attestation: z.object({
          challengeId: z.string().min(8).max(120),
          chipEnvelope: z.string().min(48).max(12000),
          attestPublicKeySpkiB64: z.string().min(32).max(2048),
          attestSignatureB64: z.string().min(32).max(1024),
          boundDeviceSignatureB64: z.string().min(32).max(1024),
          attestationCertChainB64: z.array(z.string().min(32).max(16384)).min(1).max(10),
          hardwareBackedKey: z.boolean(),
          strongBoxBacked: z.boolean().optional(),
          deviceLabel: z.string().max(160).optional(),
        }),
      })
      .parse(req.body);

    const verifyRes = await verifyChipTrialAttestation(req, req.user!, body.attestation);
    if (!verifyRes.ok) {
      return res.status(verifyRes.status).json({
        code: verifyRes.code,
        error: verifyRes.reason,
      });
    }

    const course = await prisma.course.findUnique({ where: { id: body.courseId } });
    if (!course || !course.isPublished) {
      return res.status(404).json({ error: 'Course not found' });
    }

    const existingCourseEnrollment = await prisma.enrollment.findUnique({
      where: { userId_courseId: { userId: req.user!.sub, courseId: course.id } },
    });
    if (
      existingCourseEnrollment &&
      existingCourseEnrollment.status === 'ACTIVE' &&
      existingCourseEnrollment.accessTier === 'PAID_AD_FREE'
    ) {
      return res.status(200).json({
        message: 'You already have lifetime Ad-Free access to this course!',
        enrolled: true,
        upgraded: false,
        enrollmentTier: 'PAID_AD_FREE',
        adsEnabled: false,
        trialActive: false,
        enrollment: existingCourseEnrollment,
      });
    }

    const { hardware, clientIp } = verifyRes;
    const now = new Date();
    const trialExpiresAt = new Date(now.getTime() + FREE_TRIAL_DURATION_MS);

    try {
      const activated = await prisma.$transaction(async (tx) => {
        const alreadyClaimedOnHardwareOrUser = await tx.hardwareTrialRegistry.findFirst({
          where: {
            OR: [
              { chipUidHash: hardware.chipUidHash },
              ...(hardware.vbmetaHash ? [{ vbmetaHash: hardware.vbmetaHash }] : []),
              { boundDeviceKeyHash: req.user!.deviceKeyHash },
              { firstUserId: req.user!.sub },
            ],
          },
          select: { id: true },
        });

        const alreadyHadTrialEnrollment = await tx.enrollment.findFirst({
          where: { userId: req.user!.sub, trialExpiresAt: { not: null } },
          select: { id: true },
        });

        if (alreadyClaimedOnHardwareOrUser || alreadyHadTrialEnrollment) {
          throw Object.assign(
            new Error(
              '7-Day Free Trial has already been used on this mobile device. Only 1 free trial is allowed per device.'
            ),
            { status: 409, code: 'DEVICE_TRIAL_ALREADY_USED' }
          );
        }

        await tx.hardwareTrialRegistry.create({
          data: {
            chipUidHash: hardware.chipUidHash,
            socBoardHash: hardware.socBoardHash,
            vbmetaHash: hardware.vbmetaHash,
            attestRootFp: hardware.attestRootFp,
            boundDeviceKeyHash: req.user!.deviceKeyHash,
            firstUserId: req.user!.sub,
            courseId: course.id,
            deviceModel: hardware.deviceModel,
            ipAddress: clientIp || null,
            activatedAt: now,
            trialExpiresAt,
          },
        });

        const payment = await tx.payment.create({
          data: {
            userId: req.user!.sub,
            courseId: course.id,
            originalCents: 0,
            discountCents: 0,
            finalCents: 0,
            currency: 'BDT',
            status: 'SUCCEEDED',
            provider: 'MOBILE_CHIP_TRIAL_7D',
            providerPaymentRef: `LNX-TRIAL7D-${uuidv4().slice(0, 12).toUpperCase()}`,
          },
        });

        const enrollment = await tx.enrollment.upsert({
          where: { userId_courseId: { userId: req.user!.sub, courseId: course.id } },
          update: {
            status: 'ACTIVE',
            accessTier: 'FREE_TRIAL_7D',
            trialExpiresAt,
            lastAccessedAt: now,
          },
          create: {
            userId: req.user!.sub,
            courseId: course.id,
            status: 'ACTIVE',
            accessTier: 'FREE_TRIAL_7D',
            trialExpiresAt,
          },
        });

        await tx.notification.create({
          data: {
            userId: req.user!.sub,
            title: '7-Day Ad-Free Trial Activated',
            message: `Your ${FREE_TRIAL_DURATION_DAYS}-day 100% Ad-Free Free Trial for "${course.title}" is now active on this mobile device!`,
            type: 'COURSE',
            linkUrl: `/courses/${course.slug}`,
          },
        });

        return { payment, enrollment };
      });

      return res.status(201).json({
        message: '7-Day Ad-Free Free Trial activated successfully!',
        enrolled: true,
        upgraded: false,
        enrollmentTier: 'FREE_TRIAL_7D',
        adsEnabled: false,
        trialActive: true,
        trialExpiresAt: trialExpiresAt.toISOString(),
        trialRemainingSec: FREE_TRIAL_DURATION_DAYS * 86_400,
        enrollment: activated.enrollment,
        payment: activated.payment,
      });
    } catch (txErr: unknown) {
      const errObj = txErr as { code?: string; status?: number; message?: string };
      if (errObj?.code === 'DEVICE_TRIAL_ALREADY_USED' || errObj?.code === 'P2002') {
        return res.status(409).json({
          code: 'DEVICE_TRIAL_ALREADY_USED',
          error:
            '7-Day Free Trial has already been used on this mobile device. Only 1 free trial is allowed per device.',
        });
      }
      throw txErr;
    }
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
    const existingState = existingActive ? resolveEffectiveEnrollmentState(existingEnrollment) : null;
    const existingTier: EnrollmentTier | null = existingState ? existingState.effectiveTier : null;

    const requestedMode: 'FREE' | 'PAID' =
      mode ||
      (existingTier === 'FREE_ADS' || existingTier === 'FREE_TRIAL_7D'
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
      // Never downgrade an active 7-day ad-free trial if user accidentally submits FREE
      if (existingActive && existingState?.trialActive) {
        return res.status(200).json({
          message: 'Your 7-Day Ad-Free Free Trial is active for this course',
          enrolled: true,
          upgraded: false,
          enrollmentTier: 'FREE_TRIAL_7D',
          adsEnabled: false,
          trialActive: true,
          trialExpiresAt: existingState.trialExpiresAt,
          trialRemainingSec: existingState.trialRemainingSec,
          enrollment: existingEnrollment,
        });
      }

      if (existingActive && existingTier === 'FREE_ADS' && existingEnrollment.accessTier === 'FREE_ADS') {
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

    // PAID_AD_FREE mode (Direct TK purchase OR Free/Trial -> TK Lifetime Ad-Free Upgrade)
    const wasFreeUpgrade =
      existingActive && (existingTier === 'FREE_ADS' || existingTier === 'FREE_TRIAL_7D');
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
      trialActive: false,
      enrollment: result.enrollment,
      payment: result.payment,
    });
  } catch (err) {
    next(err);
  }
});

export default router;
