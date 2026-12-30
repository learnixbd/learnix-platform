import { Router } from 'express';
import { z } from 'zod';
import { v4 as uuidv4 } from 'uuid';
import { prisma } from '../lib/prisma';
import { isPaidActiveEnrollment, resolvePaidPriceCents } from '../lib/courseAds';
import { getPlatformConfig } from '../lib/platformConfig';
import { getPaymentWebhookConfig } from './paymentWebhook';
import { normalizeBangladeshPhone } from './wallet';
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
    throw Object.assign(
      new Error('This coupon is not valid for the selected course'),
      { status: 400 }
    );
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
    throw Object.assign(
      new Error('You have already reached the usage limit for this coupon'),
      { status: 400 }
    );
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

// 7-Day Free Trial endpoints retired: courses require direct purchase or referral wallet balance
router.post('/trial/challenge', requireAuth, (_req, res) => {
  return res.status(410).json({
    code: 'TRIAL_DISCONTINUED',
    error: '7-Day Free Trial is no longer available. Please purchase the course using Wallet Balance, bKash, or Nagad.',
  });
});

router.post('/trial/activate', requireAuth, (_req, res) => {
  return res.status(410).json({
    code: 'TRIAL_DISCONTINUED',
    error: '7-Day Free Trial is no longer available. Please purchase the course using Wallet Balance, bKash, or Nagad.',
  });
});

/**
 * POST /api/coupons/checkout
 * Course Checkout supporting:
 * 1. Referral / Top-up Wallet Balance (full or partial deduction)
 * 2. Direct payment via bKash or Nagad
 * 3. Optional promotional coupon discount
 */
router.post('/checkout', requireAuth, async (req: AuthRequest, res, next) => {
  try {
    const body = z
      .object({
        courseId: z.string().min(1),
        couponCode: z.string().max(40).optional(),
        useWalletBalance: z.boolean().optional().default(false),
        paymentMethod: z.enum(['WALLET', 'BKASH', 'NAGAD']).optional().default('BKASH'),
        payerPhone: z.string().max(24).optional(),
        transactionId: z.string().max(48).optional(),
        invoiceId: z.string().max(48).optional(),
      })
      .parse(req.body);

    const userId = req.user!.sub;
    const course = await prisma.course.findUnique({ where: { id: body.courseId } });
    if (!course || !course.isPublished) {
      return res.status(404).json({ error: 'Course not found' });
    }

    const existingEnrollment = await prisma.enrollment.findUnique({
      where: { userId_courseId: { userId, courseId: course.id } },
    });

    if (isPaidActiveEnrollment(existingEnrollment)) {
      return res.status(200).json({
        message: 'You already own this course',
        enrolled: true,
        upgraded: false,
        enrollmentTier: 'PAID_AD_FREE',
        enrollment: existingEnrollment,
      });
    }

    const calc = await evaluateCouponForCourse(userId, body.courseId, body.couponCode);
    const [platformCfg, webhookCfg] = await Promise.all([
      getPlatformConfig(),
      getPaymentWebhookConfig(),
    ]);

    if (calc.finalCents > 0) {
      if (!platformCfg.paymentsEnabled) {
        return res.status(403).json({
          code: 'PAYMENTS_DISABLED',
          error: 'দুঃখিত, এই মুহূর্তে পেমেন্ট সাময়িকভাবে বন্ধ আছে। দয়া করে কিছুক্ষণ পর অন্য মাধ্যম চেষ্টা করুন।',
        });
      }
      if ((body.useWalletBalance || body.paymentMethod === 'WALLET') && !platformCfg.walletEnabled) {
        return res.status(403).json({
          code: 'WALLET_PAYMENT_DISABLED',
          error: 'দুঃখিত, এই মুহূর্তে Profile Balance পেমেন্ট সাময়িকভাবে বন্ধ আছে। দয়া করে অন্য পেমেন্ট মেথডগুলো চেষ্টা করুন।',
        });
      }
      if (body.paymentMethod === 'BKASH' && !platformCfg.bkashEnabled) {
        return res.status(403).json({
          code: 'BKASH_PAYMENT_DISABLED',
          error: 'দুঃখিত, এই মুহূর্তে bKash পেমেন্ট সাময়িকভাবে বন্ধ আছে। দয়া করে অন্য পেমেন্ট মেথডগুলো চেষ্টা করুন।',
        });
      }
      if (body.paymentMethod === 'NAGAD' && !platformCfg.nagadEnabled) {
        return res.status(403).json({
          code: 'NAGAD_PAYMENT_DISABLED',
          error: 'দুঃখিত, এই মুহূর্তে Nagad পেমেন্ট সাময়িকভাবে বন্ধ আছে। দয়া করে অন্য পেমেন্ট মেথডগুলো চেষ্টা করুন।',
        });
      }
    }

    const result = await prisma.$transaction(async (tx) => {
      const freshUser = await tx.user.findUniqueOrThrow({
        where: { id: userId },
        select: { id: true, walletBalanceCents: true, verifiedPhoneNorm: true },
      });

      const availableWallet = Math.max(0, freshUser.walletBalanceCents);
      const shouldUseWallet = body.useWalletBalance || body.paymentMethod === 'WALLET';
      const walletUsedCents = shouldUseWallet
        ? Math.min(availableWallet, calc.finalCents)
        : 0;
      const gatewayDueCents = Math.max(0, calc.finalCents - walletUsedCents);

      let providerLabel = 'LEARNIX_WALLET';
      let paymentRef = `LNX-WLT-${uuidv4().slice(0, 12).toUpperCase()}`;
      let normalizedPhone: string | null = null;
      let matchedWebhookId: string | null = null;

      if (gatewayDueCents > 0) {
        if (body.paymentMethod === 'WALLET') {
          const availTk = Math.floor(availableWallet / 100);
          const reqTk = Math.ceil(calc.finalCents / 100);
          throw Object.assign(
            new Error(
              `পর্যাপ্ত প্রোফাইল ব্যালেন্স নেই (ব্যালেন্স ৳${availTk}, প্রয়োজন ৳${reqTk})। পেমেন্ট মেথড থেকে bKash অথবা Nagad সিলেক্ট করে পেমেন্ট সম্পন্ন করো।`
            ),
            { status: 400, code: 'INSUFFICIENT_WALLET_BALANCE' }
          );
        }

        const gatewayDisplay = body.paymentMethod === 'BKASH' ? 'bKash' : 'Nagad';
        normalizedPhone = body.payerPhone
          ? normalizeBangladeshPhone(body.payerPhone)
          : freshUser.verifiedPhoneNorm || null;
        if (body.payerPhone && body.payerPhone.trim() && !normalizedPhone) {
          throw Object.assign(
            new Error(
              `সঠিক ১১ ডিজিটের ${gatewayDisplay} নম্বর দাও (যেমন: 017XXXXXXXX)।`
            ),
            { status: 400, code: 'INVALID_PAYER_PHONE' }
          );
        }

        const cleanTrx = (body.transactionId || '').trim().toUpperCase();
        if (!/^[A-Z0-9_-]{5,40}$/.test(cleanTrx)) {
          throw Object.assign(
            new Error(
              `সঠিক ${gatewayDisplay} Transaction ID (TrxID) দাও।`
            ),
            { status: 400, code: 'INVALID_TRANSACTION_ID' }
          );
        }

        paymentRef = `${body.paymentMethod}-${cleanTrx}`;
        const [dupPay, dupWallet, webhookRecord] = await Promise.all([
          tx.payment.findUnique({ where: { providerPaymentRef: paymentRef }, select: { id: true } }),
          tx.walletTransaction.findUnique({ where: { reference: paymentRef }, select: { id: true } }),
          tx.mobilePaymentWebhook.findUnique({
            where: {
              gateway_trxId: {
                gateway: body.paymentMethod,
                trxId: cleanTrx,
              },
            },
          }),
        ]);

        if (dupPay || dupWallet || webhookRecord?.status === 'CLAIMED') {
          throw Object.assign(
            new Error('এই Transaction ID ইতোমধ্যে ব্যবহৃত হয়েছে। সঠিক নতুন TrxID দাও।'),
            { status: 409, code: 'DUPLICATE_TRANSACTION_ID' }
          );
        }

        const requiredTk = Math.ceil(gatewayDueCents / 100);
        if (webhookRecord) {
          const receivedTk = Math.round(webhookRecord.amountTk);
          if (webhookRecord.amountCents + 50 < requiredTk * 100) {
            throw Object.assign(
              new Error(
                `পেমেন্টের পরিমাণ সঠিক নয় (পাওয়া গেছে ৳${receivedTk}, প্রয়োজন ৳${requiredTk})। সঠিক পরিমাণ Send Money করে নতুন TrxID দিন।`
              ),
              { status: 400, code: 'PAYMENT_AMOUNT_MISMATCH' }
            );
          }
          if (
            body.payerPhone &&
            normalizedPhone &&
            /^01[3-9]\d{8}$/.test(webhookRecord.senderNumber) &&
            webhookRecord.senderNumber !== normalizedPhone
          ) {
            throw Object.assign(
              new Error(
                'প্রেরক মোবাইল নম্বরটি এই Transaction ID-র সাথে মিলছে না। সঠিক নম্বর ও TrxID দিয়ে আবার চেষ্টা করুন।'
              ),
              { status: 400, code: 'PAYMENT_SENDER_MISMATCH' }
            );
          }
          matchedWebhookId = webhookRecord.id;
          if (!normalizedPhone && /^01[3-9]\d{8}$/.test(webhookRecord.senderNumber)) {
            normalizedPhone = webhookRecord.senderNumber;
          }
        } else if (webhookCfg.strictTrxVerification) {
          throw Object.assign(
            new Error(
              `এই ${gatewayDisplay} Transaction ID (${cleanTrx}) এখনো আমাদের সিস্টেমে পাওয়া যায়নি। Send Money করার কয়েক সেকেন্ড অপেক্ষা করে সঠিক TrxID দিয়ে আবার VERIFY ক্লিক করুন।`
            ),
            { status: 400, code: 'TRX_NOT_VERIFIED_YET' }
          );
        }

        providerLabel =
          walletUsedCents > 0 ? `${body.paymentMethod}_PLUS_WALLET` : body.paymentMethod;
      } else if (calc.finalCents === 0) {
        providerLabel = calc.coupon ? 'COUPON_FULL_DISCOUNT' : 'FREE_CATALOG';
        paymentRef = `LNX-ZERO-${uuidv4().slice(0, 12).toUpperCase()}`;
      }

      let updatedBalanceCents = freshUser.walletBalanceCents;
      if (walletUsedCents > 0) {
        const updatedUser = await tx.user.update({
          where: { id: userId },
          data: {
            walletBalanceCents: { decrement: walletUsedCents },
            ...(normalizedPhone ? { verifiedPhoneNorm: normalizedPhone } : {}),
          },
          select: { walletBalanceCents: true },
        });
        updatedBalanceCents = updatedUser.walletBalanceCents;

        await tx.walletTransaction.create({
          data: {
            userId,
            type: 'COURSE_PURCHASE',
            amountCents: -walletUsedCents,
            balanceAfter: updatedBalanceCents,
            provider: 'WALLET',
            reference: `WLT-${uuidv4().slice(0, 12).toUpperCase()}`,
            senderPhone: normalizedPhone,
            note: `Used ৳${Math.floor(walletUsedCents / 100)} balance for "${calc.course.title}"`,
          },
        });
      } else if (normalizedPhone) {
        await tx.user.update({
          where: { id: userId },
          data: { verifiedPhoneNorm: normalizedPhone },
        });
      }

      const payment = await tx.payment.create({
        data: {
          userId,
          courseId: calc.course.id,
          couponId: calc.coupon?.id,
          originalCents: calc.originalCents,
          discountCents: calc.discountCents,
          finalCents: calc.finalCents,
          currency: 'BDT',
          status: 'SUCCEEDED',
          provider: providerLabel,
          providerPaymentRef: paymentRef,
        },
      });

      if (matchedWebhookId) {
        const claimed = await tx.mobilePaymentWebhook.updateMany({
          where: { id: matchedWebhookId, status: 'UNCLAIMED' },
          data: {
            status: 'CLAIMED',
            claimedByUserId: userId,
            claimedCourseId: calc.course.id,
            claimedPaymentId: payment.id,
            claimedAt: new Date(),
          },
        });
        if (claimed.count !== 1) {
          throw Object.assign(
            new Error('এই Transaction ID ইতোমধ্যে ব্যবহৃত হয়েছে। সঠিক নতুন TrxID দাও।'),
            { status: 409, code: 'DUPLICATE_TRANSACTION_ID' }
          );
        }
      }

      if (calc.coupon) {
        await tx.coupon.update({
          where: { id: calc.coupon.id },
          data: { usedCount: { increment: 1 } },
        });
        await tx.couponRedemption.create({
          data: {
            couponId: calc.coupon.id,
            userId,
            paymentId: payment.id,
            discountCents: calc.discountCents,
          },
        });
      }

      const enrollment = await tx.enrollment.upsert({
        where: { userId_courseId: { userId, courseId: calc.course.id } },
        update: {
          status: 'ACTIVE',
          accessTier: 'PAID_AD_FREE',
          trialExpiresAt: null,
          upgradedAt: new Date(),
          lastAccessedAt: new Date(),
        },
        create: {
          userId,
          courseId: calc.course.id,
          status: 'ACTIVE',
          accessTier: 'PAID_AD_FREE',
          upgradedAt: new Date(),
        },
      });

      await tx.notification.create({
        data: {
          userId,
          title: 'Course Purchase Confirmed',
          message: `"${calc.course.title}" সফলভাবে আনলক হয়েছে! এখন সব ক্লাস, নোট এবং পরীক্ষা উপভোগ করো।`,
          type: 'COURSE',
          linkUrl: `/courses/${calc.course.slug}`,
        },
      });

      return { payment, enrollment, walletUsedCents, gatewayDueCents, updatedBalanceCents };
    });

    return res.status(201).json({
      message: 'Course purchased successfully!',
      enrolled: true,
      upgraded: false,
      enrollmentTier: 'PAID_AD_FREE',
      walletUsedTk: Math.floor(result.walletUsedCents / 100),
      gatewayPaidTk: Math.floor(result.gatewayDueCents / 100),
      walletBalanceCents: result.updatedBalanceCents,
      walletBalanceTk: Math.floor(result.updatedBalanceCents / 100),
      enrollment: result.enrollment,
      payment: result.payment,
    });
  } catch (err) {
    next(err);
  }
});

export default router;
