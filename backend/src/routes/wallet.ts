import { Router } from 'express';
import crypto from 'crypto';
import { z } from 'zod';
import { v4 as uuidv4 } from 'uuid';
import { prisma } from '../lib/prisma';
import { sha256 } from '../lib/crypto';
import { requireAuth, AuthRequest } from '../middleware/auth';

const router = Router();

export const REFERRAL_REWARD_TK = 50;
export const REFERRAL_REWARD_CENTS = REFERRAL_REWARD_TK * 100; // 5000 cents = ৳50

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function generateCandidateReferralCode(): string {
  const bytes = crypto.randomBytes(6);
  let out = 'LX';
  for (let i = 0; i < 6; i++) {
    out += CODE_ALPHABET[bytes[i] % CODE_ALPHABET.length];
  }
  return out;
}

export async function ensureUserReferralCode(userId: string): Promise<string> {
  const existing = await prisma.user.findUnique({
    where: { id: userId },
    select: { referralCode: true },
  });
  if (existing?.referralCode) {
    return existing.referralCode;
  }

  for (let attempt = 0; attempt < 8; attempt++) {
    const candidate = generateCandidateReferralCode();
    try {
      const updated = await prisma.user.update({
        where: { id: userId },
        data: { referralCode: candidate },
        select: { referralCode: true },
      });
      if (updated.referralCode) return updated.referralCode;
    } catch {
      // Retry on rare collision
    }
  }

  const fallback = `LX${userId.slice(-6).toUpperCase()}`;
  await prisma.user.update({
    where: { id: userId },
    data: { referralCode: fallback },
  });
  return fallback;
}

export function normalizeBangladeshPhone(raw: string): string | null {
  const bnDigits = '০১২৩৪৫৬৭৮৯';
  let s = raw.trim();
  for (let i = 0; i < bnDigits.length; i++) {
    s = s.split(bnDigits[i]).join(String(i));
  }
  const digits = s.replace(/\D+/g, '');
  if (/^01[3-9]\d{8}$/.test(digits)) {
    return digits;
  }
  if (/^8801[3-9]\d{8}$/.test(digits)) {
    return digits.slice(2);
  }
  return null;
}

function extractBioPhone(rawBio: string | null | undefined): string | null {
  if (!rawBio) return null;
  try {
    const prefix = 'learnix-profile:';
    const jsonPart = rawBio.startsWith(prefix) ? rawBio.slice(prefix.length) : rawBio;
    const parsed = JSON.parse(jsonPart) as { textBio?: string; phone?: string };
    if (typeof parsed.phone === 'string') {
      const n = normalizeBangladeshPhone(parsed.phone);
      if (n) return n;
    }
    if (typeof parsed.textBio === 'string') {
      const inner = JSON.parse(parsed.textBio) as { phone?: string };
      if (typeof inner.phone === 'string') {
        return normalizeBangladeshPhone(inner.phone);
      }
    }
  } catch {
    // ignore non-json bio
  }
  return null;
}

/**
 * Computes an authoritative server-side hardware identity hash combining client hardware traits
 * (Android TEE/Widevine/SoC or Web GPU/Hardware signature) with the cryptographic bound device key.
 */
function resolveHardwareIdentityHashes(req: AuthRequest, clientHwFingerprint: string) {
  const cleanClientHw = clientHwFingerprint.trim();
  const deviceKeyHash = req.user?.deviceKeyHash || sha256(`session:${req.user?.sessionId || req.user?.sub}`);
  const nativeChip = req.nativeIntegrityState
    ? JSON.stringify(req.nativeIntegrityState)
    : '';
  const hardwareFpHash = sha256(`lnx-hw-v1:${cleanClientHw}:${nativeChip}`);
  const boundKeyHash = sha256(`lnx-bkey-v1:${deviceKeyHash}`);
  const ipHash = req.ip ? sha256(`lnx-ip:${req.ip}`) : null;
  return { hardwareFpHash, boundKeyHash, rawDeviceKeyHash: deviceKeyHash, ipHash };
}

/**
 * GET /api/wallet/summary
 * Returns current wallet balance, unique referral code, referral stats, merchant payment numbers, and history.
 */
router.get('/summary', requireAuth, async (req: AuthRequest, res, next) => {
  try {
    const userId = req.user!.sub;
    const referralCode = await ensureUserReferralCode(userId);

    const [user, referralClaims, transactions] = await Promise.all([
      prisma.user.findUniqueOrThrow({
        where: { id: userId },
        select: {
          id: true,
          walletBalanceCents: true,
          referralCode: true,
          referredById: true,
          verifiedPhoneNorm: true,
          bio: true,
        },
      }),
      prisma.referralHardwareClaim.findMany({
        where: { referrerUserId: userId },
        orderBy: { createdAt: 'desc' },
        take: 30,
      }),
      prisma.walletTransaction.findMany({
        where: { userId },
        orderBy: { createdAt: 'desc' },
        take: 30,
      }),
    ]);

    const referredUserIds = referralClaims.map((c) => c.referredUserId);
    const referredUsers = referredUserIds.length
      ? await prisma.user.findMany({
          where: { id: { in: referredUserIds } },
          select: { id: true, fullName: true },
        })
      : [];
    const nameMap = new Map(referredUsers.map((u) => [u.id, u.fullName]));

    const totalReferralEarnedCents = referralClaims.reduce((acc, c) => acc + c.rewardCents, 0);
    const resolvedPhone = user.verifiedPhoneNorm || extractBioPhone(user.bio) || null;

    return res.json({
      balanceCents: user.walletBalanceCents,
      balanceTk: Math.floor(user.walletBalanceCents / 100),
      referralCode: user.referralCode || referralCode,
      referralRewardTk: REFERRAL_REWARD_TK,
      totalReferrals: referralClaims.length,
      totalReferralEarnedTk: Math.floor(totalReferralEarnedCents / 100),
      hasClaimedReferral: Boolean(user.referredById),
      verifiedPhone: resolvedPhone,
      paymentGateways: {
        bkashNumber: process.env.BKASH_MERCHANT_NUMBER || '01700-000000',
        nagadNumber: process.env.NAGAD_MERCHANT_NUMBER || '01800-000000',
      },
      referrals: referralClaims.map((c) => ({
        id: c.id,
        friendName: nameMap.get(c.referredUserId) || 'Learnix Student',
        rewardTk: Math.floor(c.rewardCents / 100),
        platform: c.platform,
        createdAt: c.createdAt.toISOString(),
      })),
      transactions: transactions.map((t) => ({
        id: t.id,
        type: t.type,
        amountCents: t.amountCents,
        amountTk: Number((t.amountCents / 100).toFixed(2)),
        balanceAfterTk: Math.floor(t.balanceAfter / 100),
        provider: t.provider,
        reference: t.reference,
        senderPhone: t.senderPhone,
        note: t.note,
        createdAt: t.createdAt.toISOString(),
      })),
    });
  } catch (err) {
    next(err);
  }
});

/**
 * POST /api/wallet/referral/claim
 * Strict Hardware-Level + Separate Phone + Separate Account ID Anti-Fraud Referral Engine:
 * - Rewards +50 TK to referrer ONLY when:
 *   1. Referrer code belongs to a different active user (no self-referral, no circular referral).
 *   2. Current user ID has NEVER claimed a referral before.
 *   3. Normalized 11-digit BD phone number is unique across all users & never used in any referral before.
 *   4. Hardware device fingerprint & bound cryptographic device key have NEVER been used on the referrer's
 *      account/sessions AND have NEVER claimed any referral on this platform (1 physical device = 1 referral ever).
 */
router.post('/referral/claim', requireAuth, async (req: AuthRequest, res, next) => {
  try {
    const body = z
      .object({
        referralCode: z.string().trim().min(4).max(24),
        phone: z.string().trim().min(10).max(20),
        hardwareFingerprint: z.string().trim().min(16).max(512),
      })
      .parse(req.body);

    const userId = req.user!.sub;
    const phoneNorm = normalizeBangladeshPhone(body.phone);
    if (!phoneNorm) {
      return res.status(400).json({
        error: 'সঠিক ১১ ডিজিটের মোবাইল নম্বর দাও (যেমন: 017XXXXXXXX)।',
      });
    }

    const codeUpper = body.referralCode.trim().toUpperCase();
    const [me, referrer] = await Promise.all([
      prisma.user.findUniqueOrThrow({
        where: { id: userId },
        select: {
          id: true,
          fullName: true,
          referralCode: true,
          referredById: true,
          verifiedPhoneNorm: true,
          boundDeviceKeyHash: true,
        },
      }),
      prisma.user.findUnique({
        where: { referralCode: codeUpper },
        select: {
          id: true,
          fullName: true,
          referredById: true,
          verifiedPhoneNorm: true,
          bio: true,
          boundDeviceKeyHash: true,
        },
      }),
    ]);

    if (!referrer) {
      return res.status(404).json({
        error: 'ইনভ্যালিড রেফার কোড। সঠিক রেফার কোড দিয়ে চেষ্টা করো।',
      });
    }

    if (referrer.id === me.id) {
      return res.status(400).json({
        error: 'নিজের রেফার কোড নিজের অ্যাকাউন্টে ব্যবহার করা যাবে না।',
      });
    }

    if (referrer.referredById === me.id) {
      return res.status(400).json({
        error: 'মিউচুয়াল বা ক্রস রেফার গ্রহণযোগ্য নয়।',
      });
    }

    if (me.referredById) {
      return res.status(409).json({
        error: 'এই অ্যাকাউন্টে ইতোমধ্যে একবার রেফার কোড ব্যবহার করা হয়েছে।',
      });
    }

    const referrerPhone = referrer.verifiedPhoneNorm || extractBioPhone(referrer.bio);
    if (referrerPhone && referrerPhone === phoneNorm) {
      return res.status(403).json({
        error: 'রেফারকারীর ফোন নম্বর এবং নতুন ইউজারের ফোন নম্বর আলাদা হতে হবে।',
      });
    }

    const { hardwareFpHash, boundKeyHash, rawDeviceKeyHash, ipHash } =
      resolveHardwareIdentityHashes(req, body.hardwareFingerprint);

    // Block same-device account switching: check referrer's bound key & active/historical device sessions
    if (
      (referrer.boundDeviceKeyHash && referrer.boundDeviceKeyHash === rawDeviceKeyHash) ||
      (referrer.boundDeviceKeyHash &&
        me.boundDeviceKeyHash &&
        referrer.boundDeviceKeyHash === me.boundDeviceKeyHash)
    ) {
      return res.status(403).json({
        code: 'SAME_HARDWARE_DEVICE',
        error: 'একই ডিভাইস থেকে একাধিক অ্যাকাউন্ট খুলে রেফার করা যাবে না। আলাদা ডিভাইস হতে হবে।',
      });
    }

    const referrerSameDeviceSession = await prisma.userSession.findFirst({
      where: {
        userId: referrer.id,
        OR: [
          { devicePublicKeyHash: rawDeviceKeyHash },
          { deviceId: body.hardwareFingerprint.slice(0, 120) },
        ],
      },
      select: { id: true },
    });
    if (referrerSameDeviceSession) {
      return res.status(403).json({
        code: 'SAME_HARDWARE_DEVICE',
        error: 'এই ডিভাইসটি পূর্বে রেফারকারীর অ্যাকাউন্টে ব্যবহৃত হয়েছে। একই ডিভাইস থেকে রেফার গ্রহণযোগ্য নয়।',
      });
    }

    // Ensure phone isn't already bound to another user
    const otherUserWithPhone = await prisma.user.findFirst({
      where: {
        verifiedPhoneNorm: phoneNorm,
        id: { not: me.id },
      },
      select: { id: true },
    });
    if (otherUserWithPhone) {
      return res.status(409).json({
        error: 'এই মোবাইল নম্বরটি অন্য একটি অ্যাকাউন্টে ইতোমধ্যে ব্যবহৃত হয়েছে।',
      });
    }

    try {
      const outcome = await prisma.$transaction(async (tx) => {
        const duplicateClaim = await tx.referralHardwareClaim.findFirst({
          where: {
            OR: [
              { referredUserId: me.id },
              { referredPhoneNorm: phoneNorm },
              { hardwareFpHash },
              { boundDeviceKeyHash: boundKeyHash },
            ],
          },
          select: {
            referredUserId: true,
            referredPhoneNorm: true,
            hardwareFpHash: true,
            boundDeviceKeyHash: true,
          },
        });

        if (duplicateClaim) {
          if (
            duplicateClaim.hardwareFpHash === hardwareFpHash ||
            duplicateClaim.boundDeviceKeyHash === boundKeyHash
          ) {
            throw Object.assign(
              new Error('এই ডিভাইস থেকে ইতোমধ্যে একবার রেফারেল সম্পন্ন হয়েছে। এক ডিভাইস থেকে একাধিকবার রেফার করা যাবে না।'),
              { status: 409, code: 'HARDWARE_ALREADY_USED' }
            );
          }
          if (duplicateClaim.referredPhoneNorm === phoneNorm) {
            throw Object.assign(
              new Error('এই ফোন নম্বর দিয়ে ইতোমধ্যে রেফারেল নেওয়া হয়েছে।'),
              { status: 409, code: 'PHONE_ALREADY_USED' }
            );
          }
          throw Object.assign(
            new Error('এই অ্যাকাউন্টে ইতোমধ্যে রেফার কোড ব্যবহৃত হয়েছে।'),
            { status: 409, code: 'USER_ALREADY_REFERRED' }
          );
        }

        await tx.user.update({
          where: { id: me.id },
          data: {
            referredById: referrer.id,
            verifiedPhoneNorm: phoneNorm,
          },
        });

        await tx.referralHardwareClaim.create({
          data: {
            referrerUserId: referrer.id,
            referredUserId: me.id,
            referredPhoneNorm: phoneNorm,
            hardwareFpHash,
            boundDeviceKeyHash: boundKeyHash,
            platform: req.user!.platform || 'WEB',
            ipHash,
            rewardCents: REFERRAL_REWARD_CENTS,
          },
        });

        const updatedReferrer = await tx.user.update({
          where: { id: referrer.id },
          data: {
            walletBalanceCents: { increment: REFERRAL_REWARD_CENTS },
          },
          select: { walletBalanceCents: true },
        });

        const refTxCode = `LNX-REF-${uuidv4().slice(0, 12).toUpperCase()}`;
        await tx.walletTransaction.create({
          data: {
            userId: referrer.id,
            type: 'REFERRAL_BONUS',
            amountCents: REFERRAL_REWARD_CENTS,
            balanceAfter: updatedReferrer.walletBalanceCents,
            provider: 'REFERRAL',
            reference: refTxCode,
            senderPhone: phoneNorm,
            note: `Referral bonus (+৳${REFERRAL_REWARD_TK}) for inviting ${me.fullName}`,
          },
        });

        await tx.notification.create({
          data: {
            userId: referrer.id,
            title: `রেফারেল বোনাস +৳${REFERRAL_REWARD_TK}!`,
            message: `${me.fullName} তোমার রেফার কোড ব্যবহার করে যুক্ত হয়েছে। তোমার প্রোফাইল ব্যালেন্সে ৳${REFERRAL_REWARD_TK} যোগ হয়েছে!`,
            type: 'SYSTEM',
            linkUrl: '/dashboard',
          },
        });

        return { updatedReferrer };
      });

      return res.status(201).json({
        success: true,
        message: `রেফার কোড সফলভাবে যুক্ত হয়েছে! ${referrer.fullName}-এর ব্যালেন্সে ৳${REFERRAL_REWARD_TK} যোগ হয়েছে।`,
        rewardTk: REFERRAL_REWARD_TK,
        referrerBalanceTk: Math.floor(outcome.updatedReferrer.walletBalanceCents / 100),
      });
    } catch (txErr: unknown) {
      const e = txErr as { status?: number; code?: string; message?: string };
      if (e?.status === 409 || e?.code === 'P2002') {
        return res.status(409).json({
          code: e.code || 'DUPLICATE_REFERRAL_HARDWARE',
          error:
            e.message ||
            'একই ডিভাইস, ফোন নম্বর বা আইডি থেকে একাধিকবার রেফার করা যাবে না।',
        });
      }
      throw txErr;
    }
  } catch (err) {
    next(err);
  }
});

/**
 * POST /api/wallet/topup
 * Adds wallet balance via bKash or Nagad so students can top up in Profile or pay directly at checkout.
 */
router.post('/topup', requireAuth, async (req: AuthRequest, res, next) => {
  try {
    const body = z
      .object({
        method: z.enum(['BKASH', 'NAGAD']),
        amountTk: z.number().int().min(10).max(50000),
        senderPhone: z.string().trim().min(10).max(20),
        transactionId: z
          .string()
          .trim()
          .min(6)
          .max(40)
          .regex(/^[A-Za-z0-9_-]+$/, 'Invalid Transaction ID format'),
      })
      .parse(req.body);

    const phoneNorm = normalizeBangladeshPhone(body.senderPhone);
    if (!phoneNorm) {
      return res.status(400).json({
        error: 'সঠিক ১১ ডিজিটের bKash / Nagad নম্বর দাও (যেমন: 017XXXXXXXX)।',
      });
    }

    const trxRef = `${body.method}-${body.transactionId.trim().toUpperCase()}`;
    const existingTx = await prisma.walletTransaction.findUnique({
      where: { reference: trxRef },
      select: { id: true },
    });
    const existingPay = await prisma.payment.findUnique({
      where: { providerPaymentRef: trxRef },
      select: { id: true },
    });
    if (existingTx || existingPay) {
      return res.status(409).json({
        error: 'এই Transaction ID ইতোমধ্যে ব্যবহৃত হয়েছে। সঠিক নতুন TrxID দাও।',
      });
    }

    const amountCents = body.amountTk * 100;
    const userId = req.user!.sub;

    const result = await prisma.$transaction(async (tx) => {
      const updatedUser = await tx.user.update({
        where: { id: userId },
        data: {
          walletBalanceCents: { increment: amountCents },
          verifiedPhoneNorm: phoneNorm,
        },
        select: { walletBalanceCents: true },
      });

      const walletTx = await tx.walletTransaction.create({
        data: {
          userId,
          type: body.method === 'BKASH' ? 'TOPUP_BKASH' : 'TOPUP_NAGAD',
          amountCents,
          balanceAfter: updatedUser.walletBalanceCents,
          provider: body.method,
          reference: trxRef,
          senderPhone: phoneNorm,
          note: `Added ৳${body.amountTk} via ${body.method === 'BKASH' ? 'bKash' : 'Nagad'} (${phoneNorm})`,
        },
      });

      await tx.notification.create({
        data: {
          userId,
          title: `ব্যালেন্স যুক্ত হয়েছে (+৳${body.amountTk})`,
          message: `${body.method === 'BKASH' ? 'bKash' : 'Nagad'} এর মাধ্যমে তোমার ওয়ালেটে ৳${body.amountTk} সফলভাবে যুক্ত হয়েছে।`,
          type: 'SYSTEM',
          linkUrl: '/dashboard',
        },
      });

      return { updatedUser, walletTx };
    });

    return res.status(201).json({
      success: true,
      message: `৳${body.amountTk} সফলভাবে তোমার ব্যালেন্সে যোগ হয়েছে!`,
      balanceCents: result.updatedUser.walletBalanceCents,
      balanceTk: Math.floor(result.updatedUser.walletBalanceCents / 100),
      transaction: {
        id: result.walletTx.id,
        type: result.walletTx.type,
        amountTk: body.amountTk,
        provider: result.walletTx.provider,
        reference: result.walletTx.reference,
        createdAt: result.walletTx.createdAt.toISOString(),
      },
    });
  } catch (err) {
    next(err);
  }
});

export default router;
