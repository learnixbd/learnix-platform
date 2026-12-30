import { Router, Request, Response } from 'express';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { OAuth2Client } from 'google-auth-library';
import { prisma } from '../lib/prisma';
import { generateOpaqueToken, sha256, signAccessToken } from '../lib/crypto';
import {
  ACCESS_COOKIE_NAME,
  BSA_COOKIE_NAME,
  REFRESH_COOKIE_NAME,
  getCookieOptions,
  isNativeAndroidClient,
  revokeAllBsaTicketsForUser,
} from '../lib/bsaSecurity';
import {
  invalidateSessionCacheBySessionId,
  invalidateSessionCacheByUserId,
  issueDeviceBindingChallenge,
  parseEcP256PublicKey,
  verifyDeviceBindingProof,
  verifyRequestDpopProof,
  VerifiedDeviceIdentity,
} from '../lib/deviceGuard';
import { verifyCoreHardwareAttestationPayload } from '../lib/hardwareTrialGuard';
import { getPlayIntegrityConfig } from '../lib/playIntegrityVerifier';
import { env } from '../config/env';
import { requireAuth, AuthRequest } from '../middleware/auth';

const router = Router();
const googleClient = new OAuth2Client();

function attachHiddenAuthCookies(
  req: Request,
  res: Response,
  accessToken: string,
  refreshToken: string
) {
  res.cookie(ACCESS_COOKIE_NAME, accessToken, getCookieOptions(req, 12 * 60 * 60 * 1000));
  res.cookie(
    REFRESH_COOKIE_NAME,
    refreshToken,
    getCookieOptions(req, env.jwtRefreshExpiresDays * 24 * 60 * 60 * 1000)
  );
}

function clearHiddenAuthCookies(req: Request, res: Response) {
  const opts = getCookieOptions(req, 0);
  res.clearCookie(ACCESS_COOKIE_NAME, opts);
  res.clearCookie(REFRESH_COOKIE_NAME, opts);
  res.clearCookie(BSA_COOKIE_NAME, opts);
}

const deviceProofSchema = z.object({
  challengeId: z.string().min(10).max(120),
  publicKeySpkiB64: z.string().min(48).max(512),
  signatureB64: z.string().min(48).max(512),
});

const hardwareAttestationSchema = z.object({
  challengeId: z.string().min(10).max(120),
  chipEnvelope: z.string().startsWith('LXCHIP1.').min(48).max(12000),
  attestPublicKeySpkiB64: z.string().min(48).max(512),
  attestSignatureB64: z.string().min(32).max(512),
  boundDeviceSignatureB64: z.string().min(32).max(512),
  attestationCertChainB64: z.array(z.string().min(64).max(16384)).min(2).max(10),
  hardwareBackedKey: z.boolean(),
  strongBoxBacked: z.boolean().optional(),
  deviceLabel: z.string().max(120).optional(),
  playIntegrityToken: z.string().max(32768).optional(),
});

export interface AcademicProfile {
  stream: string;
  level?: string;
  version?: string;
  batch?: string;
  group?: string;
}

interface EncodedUserBio {
  onboardingCompleted?: boolean;
  stream?: string;
  level?: string;
  version?: string;
  batch?: string;
  group?: string;
  textBio?: string | null;
}

const PROFILE_BIO_PREFIX = 'learnix-profile:';

function parseUserBio(rawBio: string | null): {
  onboardingCompleted: boolean;
  academicProfile: AcademicProfile | null;
  textBio: string | null;
} {
  if (!rawBio) {
    return { onboardingCompleted: false, academicProfile: null, textBio: null };
  }
  if (!rawBio.startsWith(PROFILE_BIO_PREFIX)) {
    return { onboardingCompleted: false, academicProfile: null, textBio: rawBio };
  }
  try {
    const parsed = JSON.parse(rawBio.slice(PROFILE_BIO_PREFIX.length)) as EncodedUserBio;
    const academicProfile: AcademicProfile | null = parsed.stream
      ? {
          stream: parsed.stream,
          ...(parsed.level ? { level: parsed.level } : {}),
          ...(parsed.version ? { version: parsed.version } : {}),
          ...(parsed.batch ? { batch: parsed.batch } : {}),
          ...(parsed.group ? { group: parsed.group } : {}),
        }
      : null;
    return {
      onboardingCompleted: Boolean(parsed.onboardingCompleted),
      academicProfile,
      textBio: typeof parsed.textBio === 'string' ? parsed.textBio : null,
    };
  } catch {
    return { onboardingCompleted: false, academicProfile: null, textBio: rawBio };
  }
}

function encodeUserBio(
  onboardingCompleted: boolean,
  academicProfile: AcademicProfile | null,
  textBio: string | null
): string {
  const payload: EncodedUserBio = {
    onboardingCompleted,
    ...(academicProfile || {}),
    ...(textBio ? { textBio } : {}),
  };
  return `${PROFILE_BIO_PREFIX}${JSON.stringify(payload)}`;
}

function serializeUser(user: {
  id: string;
  email: string;
  fullName: string;
  avatarUrl: string | null;
  bio: string | null;
  googleId?: string | null;
  authProvider?: string;
  passwordHash?: string | null;
  emailVerified: boolean;
  communityJoined?: boolean;
  role: { name: string };
  boundPlatform?: string | null;
  boundExpiresAt?: Date | null;
  createdAt: Date;
}) {
  const parsedBio = parseUserBio(user.bio);
  const isAdmin = user.role.name === 'ADMIN';
  return {
    id: user.id,
    email: user.email,
    fullName: user.fullName,
    avatarUrl: user.avatarUrl,
    bio: parsedBio.textBio,
    onboardingCompleted: isAdmin ? true : parsedBio.onboardingCompleted,
    communityJoined: isAdmin ? true : Boolean(user.communityJoined),
    academicProfile: parsedBio.academicProfile,
    googleLinked: Boolean(user.googleId || user.authProvider === 'GOOGLE'),
    googleId: user.googleId ?? null,
    hasPassword: Boolean(user.passwordHash),
    authProvider: user.authProvider ?? 'LOCAL',
    emailVerified: user.emailVerified,
    role: user.role.name,
    boundPlatform: user.boundPlatform ?? null,
    boundExpiresAt: user.boundExpiresAt ?? null,
    createdAt: user.createdAt,
  };
}

/**
 * Enforces strict 1-ID = 1-Device (APK OR Web, NEVER both) cryptographic binding.
 * - If another device currently holds an active, non-expired cryptographic lock on this account,
 *   login is REJECTED (403 DEVICE_LOCKED). Changing browser/deviceId or spoofing headers cannot bypass this.
 * - When binding succeeds, ALL previous sessions and BSA stream tickets are atomically revoked
 *   and sessionVersion is incremented so no prior token can ever be reused.
 */
async function bindSingleDeviceSession(
  user: {
    id: string;
    email: string;
    role: { name: string };
    boundDeviceKeyHash: string | null;
    boundPlatform: string | null;
    boundDeviceName: string | null;
    boundExpiresAt: Date | null;
    sessionVersion: number;
  },
  identity: VerifiedDeviceIdentity,
  deviceName: string,
  userAgent?: string,
  ipAddress?: string
): Promise<
  | {
      ok: true;
      accessToken: string;
      refreshToken: string;
      sessionId: string;
      expiresAt: Date;
      boundExpiresAt: Date;
    }
  | {
      ok: false;
      status: number;
      code: string;
      error: string;
      boundPlatform: string | null;
      boundDeviceName: string | null;
      boundExpiresAt: Date | null;
    }
> {
  const now = new Date();

  // Check if user currently has an active bound device lock on a DIFFERENT cryptographic key
  if (
    user.boundDeviceKeyHash &&
    user.boundDeviceKeyHash !== identity.deviceKeyHash &&
    (!user.boundExpiresAt || user.boundExpiresAt > now)
  ) {
    const activeOtherSession = await prisma.userSession.findFirst({
      where: {
        userId: user.id,
        revokedAt: null,
        expiresAt: { gt: now },
      },
      select: { id: true, platform: true, deviceName: true },
    });

    // Strict single-device lock across every account (APK or Web, never both simultaneously)
    if (activeOtherSession) {
      const lockedOn = user.boundPlatform === 'APK' ? 'Android APK' : 'Web Browser';
      return {
        ok: false,
        status: 403,
        code: 'DEVICE_LOCKED',
        error: `This account is already locked to another device (${lockedOn}). Sign out from that device first or ask an administrator to reset your device lock.`,
        boundPlatform: user.boundPlatform,
        boundDeviceName: user.boundDeviceName,
        boundExpiresAt: user.boundExpiresAt,
      };
    }
  }

  const rawRefresh = generateOpaqueToken(48);
  const refreshHash = sha256(rawRefresh);
  const expiresAt = new Date(Date.now() + env.jwtRefreshExpiresDays * 24 * 60 * 60 * 1000);
  const boundExpiresAt = new Date(Date.now() + env.deviceBindingTtlDays * 24 * 60 * 60 * 1000);
  const nextSessionVersion = (user.sessionVersion || 1) + 1;

  // Derived purely server-side from verified ECDSA public key — client cannot spoof deviceId
  const derivedDeviceId = `${identity.platform.toLowerCase()}-${identity.deviceKeyHash.slice(0, 24)}`;

  const [, , session] = await prisma.$transaction([
    prisma.userSession.updateMany({
      where: { userId: user.id, revokedAt: null },
      data: { revokedAt: now },
    }),
    prisma.user.update({
      where: { id: user.id },
      data: {
        boundDeviceKeyHash: identity.deviceKeyHash,
        boundDevicePublicKey: identity.publicKeySpkiB64,
        boundPlatform: identity.platform,
        boundDeviceName: deviceName.slice(0, 120),
        boundAt: now,
        boundExpiresAt,
        sessionVersion: nextSessionVersion,
      },
    }),
    prisma.userSession.create({
      data: {
        userId: user.id,
        refreshTokenHash: refreshHash,
        deviceId: derivedDeviceId,
        deviceName: deviceName.slice(0, 120),
        devicePublicKeyHash: identity.deviceKeyHash,
        devicePublicKeySpki: identity.publicKeySpkiB64,
        platform: identity.platform,
        sessionVersion: nextSessionVersion,
        userAgent: userAgent?.slice(0, 255),
        ipAddress: ipAddress?.slice(0, 64),
        expiresAt,
      },
    }),
  ]);

  // Immediately invalidate any cached old sessions & active video stream tickets for this user
  invalidateSessionCacheByUserId(user.id);
  revokeAllBsaTicketsForUser(user.id);

  const accessToken = signAccessToken({
    sub: user.id,
    email: user.email,
    role: user.role.name,
    sessionId: session.id,
    deviceKeyHash: identity.deviceKeyHash,
    platform: identity.platform,
    sessionVersion: nextSessionVersion,
  });

  return {
    ok: true,
    accessToken,
    refreshToken: rawRefresh,
    sessionId: session.id,
    expiresAt,
    boundExpiresAt,
  };
}

/**
 * Step 1 of cryptographic device binding:
 * Returns a 60s single-use challenge + server timestamp (for client clock-skew sync).
 * No secrets are ever sent to or stored in the client.
 */
router.post('/device-challenge', async (_req, res, next) => {
  try {
    const ch = issueDeviceBindingChallenge();
    const piCfg = await getPlayIntegrityConfig();
    return res.json({
      ...ch,
      ...(piCfg.cloudProjectNumber ? { cloudProjectNumber: piCfg.cloudProjectNumber } : {}),
    });
  } catch (err) {
    next(err);
  }
});

router.post('/register', async (req, res, next) => {
  try {
    const data = z
      .object({
        fullName: z.string().trim().min(2, 'Please enter your name').max(120),
        email: z.string().trim().email('Please enter a valid email'),
        password: z.string().min(8, 'Password needs at least 8 characters').max(128),
        deviceName: z.string().max(120).optional(),
        deviceProof: deviceProofSchema,
        hardwareAttestation: hardwareAttestationSchema.optional(),
      })
      .parse(req.body);

    const proofCheck = verifyDeviceBindingProof(req, data.deviceProof);
    if (!proofCheck.ok) {
      return res.status(403).json({ code: 'DEVICE_PROOF_INVALID', error: proofCheck.reason });
    }

    if (isNativeAndroidClient(req)) {
      if (!data.hardwareAttestation) {
        return res.status(403).json({
          code: 'HARDWARE_ATTESTATION_REQUIRED',
          error: 'Modified or outdated client blocked. Hardware security chip attestation is required.',
        });
      }
      const boundPubObj = parseEcP256PublicKey(proofCheck.identity.publicKeySpkiB64).keyObj;
      const hwCheck = await verifyCoreHardwareAttestationPayload({
        req,
        expectedChallengeId: proofCheck.identity.challengeId,
        expectedChallenge: proofCheck.identity.challenge,
        expectedDeviceKeyHash: proofCheck.identity.deviceKeyHash,
        boundPublicKeyObj: boundPubObj,
        signatureDomainPrefix: 'lx-hw-attest-v1:AUTH_LOGIN',
        purposeDomain: 'AUTH_LOGIN',
        requireWidevineId: false,
        allowVpnOnLogin: true,
        payload: data.hardwareAttestation,
      });
      if (!hwCheck.ok) {
        return res.status(hwCheck.status).json({
          code: hwCheck.code,
          error: hwCheck.reason,
        });
      }
    }

    const email = data.email.toLowerCase().trim();
    const fullName = data.fullName.trim();
    const passwordHash = await bcrypt.hash(data.password, 12);
    const isConfiguredAdminEmail = Boolean(
      env.adminEmail && email === env.adminEmail.toLowerCase().trim()
    );

    let user = await prisma.user.findUnique({
      where: { email },
      include: { role: true },
    });

    if (user) {
      if (!user.isActive) {
        return res.status(403).json({ error: 'Account has been deactivated' });
      }
      if (user.passwordHash) {
        return res.status(409).json({
          code: 'EMAIL_ALREADY_REGISTERED',
          error: 'An account with this email already exists. Please Log In instead.',
        });
      }
      user = await prisma.user.update({
        where: { id: user.id },
        data: {
          passwordHash,
          ...(fullName ? { fullName } : {}),
          emailVerified: true,
        },
        include: { role: true },
      });
    } else {
      const targetRoleName = isConfiguredAdminEmail ? 'ADMIN' : 'STUDENT';
      const assignedRole = await prisma.role.upsert({
        where: { name: targetRoleName },
        update: {},
        create: {
          name: targetRoleName,
          description: isConfiguredAdminEmail
            ? 'Learnix platform administrator'
            : 'Learnix student account',
        },
      });

      user = await prisma.user.create({
        data: {
          email,
          passwordHash,
          authProvider: 'LOCAL',
          fullName,
          roleId: assignedRole.id,
          emailVerified: true,
          isActive: true,
        },
        include: { role: true },
      });

      await prisma.notification.create({
        data: {
          userId: user.id,
          title: 'Welcome to Learnix',
          message: 'Your Learnix account is ready and cryptographically bound to this device.',
          type: 'SYSTEM',
          linkUrl: '/dashboard',
        },
      });
    }

    const deviceName =
      data.deviceName || (proofCheck.identity.platform === 'APK' ? 'Android Device' : 'Web Browser');
    const bound = await bindSingleDeviceSession(
      user,
      proofCheck.identity,
      deviceName,
      req.headers['user-agent'],
      req.ip
    );

    if (!bound.ok) {
      return res.status(bound.status).json({
        code: bound.code,
        error: bound.error,
        boundPlatform: bound.boundPlatform,
        boundDeviceName: bound.boundDeviceName,
        boundExpiresAt: bound.boundExpiresAt,
      });
    }

    attachHiddenAuthCookies(req, res, bound.accessToken, bound.refreshToken);
    const native = isNativeAndroidClient(req);

    return res.status(201).json({
      user: serializeUser({
        ...user,
        boundPlatform: proofCheck.identity.platform,
        boundExpiresAt: bound.boundExpiresAt,
      }),
      deviceKeyHash: proofCheck.identity.deviceKeyHash,
      ...(native ? { accessToken: bound.accessToken, refreshToken: bound.refreshToken } : {}),
    });
  } catch (err) {
    next(err);
  }
});

router.post('/login', async (req, res, next) => {
  try {
    const data = z
      .object({
        email: z.string().trim().email('Please enter a valid email'),
        password: z.string().min(1, 'Please enter your password').max(128),
        deviceName: z.string().max(120).optional(),
        deviceProof: deviceProofSchema,
        hardwareAttestation: hardwareAttestationSchema.optional(),
      })
      .parse(req.body);

    const proofCheck = verifyDeviceBindingProof(req, data.deviceProof);
    if (!proofCheck.ok) {
      return res.status(403).json({ code: 'DEVICE_PROOF_INVALID', error: proofCheck.reason });
    }

    if (isNativeAndroidClient(req)) {
      if (!data.hardwareAttestation) {
        return res.status(403).json({
          code: 'HARDWARE_ATTESTATION_REQUIRED',
          error: 'Modified or outdated client blocked. Hardware security chip attestation is required to sign in.',
        });
      }
      const boundPubObj = parseEcP256PublicKey(proofCheck.identity.publicKeySpkiB64).keyObj;
      const hwCheck = await verifyCoreHardwareAttestationPayload({
        req,
        expectedChallengeId: proofCheck.identity.challengeId,
        expectedChallenge: proofCheck.identity.challenge,
        expectedDeviceKeyHash: proofCheck.identity.deviceKeyHash,
        boundPublicKeyObj: boundPubObj,
        signatureDomainPrefix: 'lx-hw-attest-v1:AUTH_LOGIN',
        purposeDomain: 'AUTH_LOGIN',
        requireWidevineId: false,
        allowVpnOnLogin: true,
        payload: data.hardwareAttestation,
      });
      if (!hwCheck.ok) {
        return res.status(hwCheck.status).json({
          code: hwCheck.code,
          error: hwCheck.reason,
        });
      }
    }

    const email = data.email.toLowerCase().trim();
    const user = await prisma.user.findUnique({
      where: { email },
      include: { role: true },
    });

    if (!user) {
      return res.status(401).json({ error: 'Invalid email address or password.' });
    }
    if (!user.isActive) {
      return res.status(403).json({ error: 'Account has been deactivated.' });
    }
    if (!user.passwordHash) {
      return res.status(400).json({
        code: 'GOOGLE_ACCOUNT_NO_PASSWORD',
        error: 'This email is registered with Google. Tap Continue with Google, or use Sign Up to set a password.',
      });
    }

    const passwordValid = await bcrypt.compare(data.password, user.passwordHash);
    if (!passwordValid) {
      return res.status(401).json({ error: 'Invalid email address or password.' });
    }

    const deviceName =
      data.deviceName || (proofCheck.identity.platform === 'APK' ? 'Android Device' : 'Web Browser');
    const bound = await bindSingleDeviceSession(
      user,
      proofCheck.identity,
      deviceName,
      req.headers['user-agent'],
      req.ip
    );

    if (!bound.ok) {
      return res.status(bound.status).json({
        code: bound.code,
        error: bound.error,
        boundPlatform: bound.boundPlatform,
        boundDeviceName: bound.boundDeviceName,
        boundExpiresAt: bound.boundExpiresAt,
      });
    }

    attachHiddenAuthCookies(req, res, bound.accessToken, bound.refreshToken);
    const native = isNativeAndroidClient(req);

    return res.json({
      user: serializeUser({
        ...user,
        boundPlatform: proofCheck.identity.platform,
        boundExpiresAt: bound.boundExpiresAt,
      }),
      deviceKeyHash: proofCheck.identity.deviceKeyHash,
      ...(native ? { accessToken: bound.accessToken, refreshToken: bound.refreshToken } : {}),
    });
  } catch (err) {
    next(err);
  }
});

router.get('/config', (_req, res) => {
  res.json({
    googleSignInEnabled: env.googleClientIds.length > 0,
    googleWebClientId: env.googleWebClientId || env.googleClientIds[0] || '',
    singleDeviceEnforced: true,
    serverTimeMs: Date.now(),
  });
});

router.post('/google', async (req, res, next) => {
  try {
    const data = z
      .object({
        idToken: z.string().min(20).optional(),
        accessToken: z.string().min(20).optional(),
        deviceName: z.string().max(120).optional(),
        deviceProof: deviceProofSchema,
        hardwareAttestation: hardwareAttestationSchema.optional(),
      })
      .refine((v) => Boolean(v.idToken || v.accessToken), {
        message: 'Either idToken or accessToken is required',
      })
      .parse(req.body);

    const proofCheck = verifyDeviceBindingProof(req, data.deviceProof);
    if (!proofCheck.ok) {
      return res.status(403).json({ code: 'DEVICE_PROOF_INVALID', error: proofCheck.reason });
    }

    // On Android Native APK, enforce server-side TEE/StrongBox Hardware Keystore X.509 Attestation
    // (verifying Google Hardware Root CA, Locked Bootloader, Verified Green Boot & Official APK signature)
    if (isNativeAndroidClient(req)) {
      if (!data.hardwareAttestation) {
        return res.status(403).json({
          code: 'HARDWARE_ATTESTATION_REQUIRED',
          error: 'Modified or outdated client blocked. Hardware security chip attestation is required to sign in.',
        });
      }
      const boundPubObj = parseEcP256PublicKey(proofCheck.identity.publicKeySpkiB64).keyObj;
      const hwLoginCheck = await verifyCoreHardwareAttestationPayload({
        req,
        expectedChallengeId: proofCheck.identity.challengeId,
        expectedChallenge: proofCheck.identity.challenge,
        expectedDeviceKeyHash: proofCheck.identity.deviceKeyHash,
        boundPublicKeyObj: boundPubObj,
        signatureDomainPrefix: 'lx-hw-attest-v1:AUTH_LOGIN',
        purposeDomain: 'AUTH_LOGIN',
        requireWidevineId: false,
        allowVpnOnLogin: true,
        payload: data.hardwareAttestation,
      });
      if (!hwLoginCheck.ok) {
        return res.status(hwLoginCheck.status).json({
          code: hwLoginCheck.code,
          error: hwLoginCheck.reason,
        });
      }
    }

    if (env.googleClientIds.length === 0) {
      return res.status(503).json({
        error: 'Google Sign-In is not configured on the server yet. Set GOOGLE_WEB_CLIENT_ID in environment variables.',
      });
    }

    let email = '';
    let googleId = '';
    let fullName = '';
    let avatarUrl: string | null = null;

    if (data.idToken) {
      const ticket = await googleClient.verifyIdToken({
        idToken: data.idToken,
        audience: env.googleClientIds,
      });
      const payload = ticket.getPayload();

      if (!payload || !payload.email || !payload.sub) {
        return res.status(401).json({ error: 'Invalid Google identity token' });
      }
      if (!payload.email_verified) {
        return res.status(403).json({ error: 'Google account email is not verified' });
      }

      email = payload.email.toLowerCase().trim();
      googleId = payload.sub;
      fullName = payload.name || email.split('@')[0];
      avatarUrl = payload.picture || null;
    } else if (data.accessToken) {
      const tokenInfoRes = await fetch(
        `https://oauth2.googleapis.com/tokeninfo?access_token=${encodeURIComponent(data.accessToken)}`
      );
      if (!tokenInfoRes.ok) {
        return res.status(401).json({ error: 'Invalid or expired Google access token' });
      }
      const tokenInfo = (await tokenInfoRes.json()) as {
        aud?: string;
        azp?: string;
        email_verified?: string | boolean;
      };
      const matchedClient =
        (tokenInfo.aud && env.googleClientIds.includes(tokenInfo.aud)) ||
        (tokenInfo.azp && env.googleClientIds.includes(tokenInfo.azp));
      if (!matchedClient) {
        return res.status(401).json({ error: 'Google token audience mismatch' });
      }

      const userInfoRes = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
        headers: { Authorization: `Bearer ${data.accessToken}` },
      });
      if (!userInfoRes.ok) {
        return res.status(401).json({ error: 'Failed to verify Google account profile' });
      }
      const userInfo = (await userInfoRes.json()) as {
        sub?: string;
        email?: string;
        email_verified?: boolean;
        name?: string;
        picture?: string;
      };

      if (!userInfo.email || !userInfo.sub) {
        return res.status(401).json({ error: 'Invalid Google account profile' });
      }
      if (!userInfo.email_verified) {
        return res.status(403).json({ error: 'Google account email is not verified' });
      }

      email = userInfo.email.toLowerCase().trim();
      googleId = userInfo.sub;
      fullName = userInfo.name || email.split('@')[0];
      avatarUrl = userInfo.picture || null;
    }

    const isConfiguredAdminEmail = Boolean(
      env.adminEmail && email === env.adminEmail.toLowerCase().trim()
    );

    let user = await prisma.user.findFirst({
      where: { OR: [{ googleId }, { email }] },
      include: { role: true },
    });

    if (user) {
      if (!user.isActive) {
        return res.status(403).json({ error: 'Account has been deactivated' });
      }
      let adminRoleIdToApply: string | undefined;
      if (isConfiguredAdminEmail && user.role.name !== 'ADMIN') {
        const adminRole = await prisma.role.upsert({
          where: { name: 'ADMIN' },
          update: {},
          create: { name: 'ADMIN', description: 'Learnix platform administrator' },
        });
        adminRoleIdToApply = adminRole.id;
      }
      if (!user.googleId || (!user.avatarUrl && avatarUrl) || adminRoleIdToApply) {
        user = await prisma.user.update({
          where: { id: user.id },
          data: {
            googleId,
            emailVerified: true,
            ...(avatarUrl && !user.avatarUrl ? { avatarUrl } : {}),
            ...(adminRoleIdToApply ? { roleId: adminRoleIdToApply } : {}),
          },
          include: { role: true },
        });
      }
    } else {
      const targetRoleName = isConfiguredAdminEmail ? 'ADMIN' : 'STUDENT';
      const assignedRole = await prisma.role.upsert({
        where: { name: targetRoleName },
        update: {},
        create: {
          name: targetRoleName,
          description: isConfiguredAdminEmail
            ? 'Learnix platform administrator'
            : 'Learnix student account',
        },
      });

      user = await prisma.user.create({
        data: {
          email,
          googleId,
          authProvider: 'GOOGLE',
          fullName,
          avatarUrl,
          roleId: assignedRole.id,
          emailVerified: true,
          isActive: true,
        },
        include: { role: true },
      });

      await prisma.notification.create({
        data: {
          userId: user.id,
          title: 'Welcome to Learnix',
          message: 'Your Google account is connected and cryptographically bound to this device.',
          type: 'SYSTEM',
          linkUrl: '/dashboard',
        },
      });
    }

    const deviceName = data.deviceName || (proofCheck.identity.platform === 'APK' ? 'Android Device' : 'Web Browser');
    const bound = await bindSingleDeviceSession(
      user,
      proofCheck.identity,
      deviceName,
      req.headers['user-agent'],
      req.ip
    );

    if (!bound.ok) {
      return res.status(bound.status).json({
        code: bound.code,
        error: bound.error,
        boundPlatform: bound.boundPlatform,
        boundDeviceName: bound.boundDeviceName,
        boundExpiresAt: bound.boundExpiresAt,
      });
    }

    attachHiddenAuthCookies(req, res, bound.accessToken, bound.refreshToken);
    const native = isNativeAndroidClient(req);

    return res.json({
      user: serializeUser({
        ...user,
        boundPlatform: proofCheck.identity.platform,
        boundExpiresAt: bound.boundExpiresAt,
      }),
      deviceKeyHash: proofCheck.identity.deviceKeyHash,
      ...(native ? { accessToken: bound.accessToken, refreshToken: bound.refreshToken } : {}),
    });
  } catch (err) {
    next(err);
  }
});

router.post('/refresh', async (req, res, next) => {
  try {
    const rawFromCookie = req.cookies?.[REFRESH_COOKIE_NAME];
    const rawFromBody = typeof req.body?.refreshToken === 'string' ? req.body.refreshToken : '';
    const refreshToken = rawFromCookie || rawFromBody;
    if (!refreshToken || refreshToken.length < 10) {
      return res.status(401).json({ code: 'MISSING_REFRESH', error: 'Missing refresh session' });
    }
    const tokenHash = sha256(refreshToken);

    const session = await prisma.userSession.findUnique({
      where: { refreshTokenHash: tokenHash },
      include: { user: { include: { role: true } } },
    });

    if (!session) {
      return res.status(401).json({ code: 'INVALID_REFRESH', error: 'Invalid refresh token' });
    }

    // Reuse detection: if a revoked token is presented again, revoke all user sessions & lock
    if (session.revokedAt) {
      await prisma.userSession.updateMany({
        where: { userId: session.userId, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      invalidateSessionCacheByUserId(session.userId);
      revokeAllBsaTicketsForUser(session.userId);
      return res.status(401).json({
        code: 'REFRESH_REUSE',
        error: 'Refresh token reuse detected. All sessions revoked.',
      });
    }

    const now = new Date();
    const requestPlatform = isNativeAndroidClient(req) ? 'APK' : 'WEB';
    if (
      session.expiresAt <= now ||
      !session.user.isActive ||
      !session.devicePublicKeyHash ||
      !session.devicePublicKeySpki ||
      session.user.boundDeviceKeyHash !== session.devicePublicKeyHash ||
      session.user.sessionVersion !== session.sessionVersion ||
      session.platform !== requestPlatform ||
      (session.user.boundExpiresAt && session.user.boundExpiresAt <= now)
    ) {
      return res.status(401).json({
        code: 'SESSION_INVALIDATED',
        error: 'Device session expired or invalidated. Please sign in again.',
      });
    }

    // Require valid DPoP cryptographic signature from the bound device's private key to refresh
    let pubKeyObj;
    try {
      pubKeyObj = parseEcP256PublicKey(session.devicePublicKeySpki).keyObj;
    } catch {
      return res.status(401).json({ code: 'INVALID_DEVICE_KEY', error: 'Corrupted device key' });
    }

    const dpop = verifyRequestDpopProof(req, session.id, session.devicePublicKeyHash, pubKeyObj);
    if (!dpop.ok) {
      return res.status(401).json({ code: 'DPOP_VERIFICATION_FAILED', error: dpop.reason });
    }

    // Rotate refresh token atomically
    const newRawRefresh = generateOpaqueToken(48);
    const newHash = sha256(newRawRefresh);
    const newExpiry = new Date(Date.now() + env.jwtRefreshExpiresDays * 24 * 60 * 60 * 1000);

    await prisma.userSession.update({
      where: { id: session.id },
      data: {
        refreshTokenHash: newHash,
        expiresAt: newExpiry,
        lastActiveAt: now,
      },
    });

    invalidateSessionCacheBySessionId(session.id);

    const accessToken = signAccessToken({
      sub: session.user.id,
      email: session.user.email,
      role: session.user.role.name,
      sessionId: session.id,
      deviceKeyHash: session.devicePublicKeyHash,
      platform: requestPlatform,
      sessionVersion: session.sessionVersion,
    });

    attachHiddenAuthCookies(req, res, accessToken, newRawRefresh);
    const native = isNativeAndroidClient(req);

    return res.json({
      ...(native ? { accessToken, refreshToken: newRawRefresh } : {}),
      deviceKeyHash: session.devicePublicKeyHash,
      user: serializeUser(session.user),
    });
  } catch (err) {
    next(err);
  }
});

router.post('/logout', requireAuth, async (req: AuthRequest, res, next) => {
  try {
    const userId = req.user!.sub;
    const now = new Date();
    await prisma.$transaction([
      prisma.userSession.updateMany({
        where: { userId, revokedAt: null },
        data: { revokedAt: now },
      }),
      prisma.user.update({
        where: { id: userId },
        data: {
          boundDeviceKeyHash: null,
          boundDevicePublicKey: null,
          boundPlatform: null,
          boundDeviceName: null,
          boundAt: null,
          boundExpiresAt: null,
          sessionVersion: { increment: 1 },
        },
      }),
    ]);

    invalidateSessionCacheByUserId(userId);
    revokeAllBsaTicketsForUser(userId);
    clearHiddenAuthCookies(req, res);
    return res.json({ message: 'Signed out and released device lock successfully' });
  } catch (err) {
    next(err);
  }
});

router.post('/verify-email', async (req, res, next) => {
  try {
    const { token } = z.object({ token: z.string().min(8) }).parse(req.body);
    const tokenHash = sha256(token);

    const user = await prisma.user.findUnique({ where: { emailVerifyToken: tokenHash } });
    if (!user) {
      return res.status(400).json({ error: 'Invalid or expired verification token' });
    }

    await prisma.user.update({
      where: { id: user.id },
      data: { emailVerified: true, emailVerifyToken: null },
    });

    return res.json({ message: 'Email verified successfully' });
  } catch (err) {
    next(err);
  }
});

router.post('/forgot-password', async (req, res, next) => {
  try {
    const data = z
      .object({
        email: z.string().trim().email('Please enter a valid email'),
        newPassword: z.string().min(8, 'New password needs at least 8 characters').max(128),
        deviceProof: deviceProofSchema,
        hardwareAttestation: hardwareAttestationSchema.optional(),
      })
      .parse(req.body);

    const proofCheck = verifyDeviceBindingProof(req, data.deviceProof);
    if (!proofCheck.ok) {
      return res.status(403).json({ code: 'DEVICE_PROOF_INVALID', error: proofCheck.reason });
    }

    if (isNativeAndroidClient(req)) {
      if (!data.hardwareAttestation) {
        return res.status(403).json({
          code: 'HARDWARE_ATTESTATION_REQUIRED',
          error: 'Hardware security chip attestation is required.',
        });
      }
      const boundPubObj = parseEcP256PublicKey(proofCheck.identity.publicKeySpkiB64).keyObj;
      const hwCheck = await verifyCoreHardwareAttestationPayload({
        req,
        expectedChallengeId: proofCheck.identity.challengeId,
        expectedChallenge: proofCheck.identity.challenge,
        expectedDeviceKeyHash: proofCheck.identity.deviceKeyHash,
        boundPublicKeyObj: boundPubObj,
        signatureDomainPrefix: 'lx-hw-attest-v1:AUTH_LOGIN',
        purposeDomain: 'AUTH_LOGIN',
        requireWidevineId: false,
        allowVpnOnLogin: true,
        payload: data.hardwareAttestation,
      });
      if (!hwCheck.ok) {
        return res.status(hwCheck.status).json({ code: hwCheck.code, error: hwCheck.reason });
      }
    }

    const email = data.email.toLowerCase().trim();
    const user = await prisma.user.findUnique({ where: { email } });
    if (
      !user ||
      !user.isActive ||
      !user.boundDeviceKeyHash ||
      user.boundDeviceKeyHash !== proofCheck.identity.deviceKeyHash
    ) {
      return res.status(403).json({
        code: 'DEVICE_VERIFICATION_REQUIRED',
        error:
          'Password reset is only permitted from your previously bound device. Otherwise tap Continue with Google to access your account.',
      });
    }

    const passwordHash = await bcrypt.hash(data.newPassword, 12);
    await prisma.user.update({
      where: { id: user.id },
      data: { passwordHash },
    });

    return res.json({
      ok: true,
      message: 'Password reset successfully on your bound device. You can now Log In.',
    });
  } catch (err) {
    next(err);
  }
});

router.post('/reset-password', (_req, res) => {
  return res.status(403).json({
    code: 'EMAIL_AUTH_DISABLED',
    error: 'Password reset is disabled because Learnix uses Google Sign-In exclusively.',
  });
});

router.get('/me', requireAuth, async (req: AuthRequest, res, next) => {
  try {
    const user = await prisma.user.findUnique({
      where: { id: req.user!.sub },
      include: { role: true },
    });
    if (!user) return res.status(404).json({ error: 'User not found' });
    return res.json({
      user: serializeUser(user),
      deviceKeyHash: req.user!.deviceKeyHash,
    });
  } catch (err) {
    next(err);
  }
});

router.patch('/me', requireAuth, async (req: AuthRequest, res, next) => {
  try {
    const data = z
      .object({
        fullName: z.string().min(2).max(120).optional(),
        bio: z.string().max(4000).optional(),
        avatarUrl: z
          .string()
          .max(450_000)
          .refine(
            (val) =>
              val === '' ||
              val.startsWith('learnix-avatar:') ||
              /^data:image\/(png|jpeg|jpg|webp);base64,[A-Za-z0-9+/=]+$/i.test(val) ||
              /^https?:\/\/.+/.test(val),
            { message: 'Invalid avatar format (PNG/JPEG under 2MB required)' }
          )
          .optional(),
        academicProfile: z
          .object({
            stream: z.string().min(1).max(80).optional(),
            level: z.string().max(80).optional(),
            version: z.string().max(80).optional(),
            batch: z.string().max(80).optional(),
            group: z.string().max(80).optional(),
          })
          .optional(),
        newPassword: z.string().min(6).max(128).optional(),
      })
      .parse(req.body);

    const existingUser = await prisma.user.findUnique({
      where: { id: req.user!.sub },
      select: { bio: true },
    });
    const parsedExisting = parseUserBio(existingUser?.bio ?? null);

    let mergedTextBio: string | null = parsedExisting.textBio;
    let incomingBioJson: Record<string, unknown> | null = null;
    if (data.bio !== undefined) {
      let existingJson: Record<string, unknown> = {};
      if (parsedExisting.textBio) {
        try {
          const parsed = JSON.parse(parsedExisting.textBio);
          if (parsed && typeof parsed === 'object') existingJson = parsed as Record<string, unknown>;
        } catch {
          // ignore plain text bio
        }
      }
      try {
        const parsedNew = JSON.parse(data.bio);
        if (parsedNew && typeof parsedNew === 'object') {
          incomingBioJson = { ...existingJson, ...(parsedNew as Record<string, unknown>) };
          mergedTextBio = JSON.stringify(incomingBioJson);
        } else {
          mergedTextBio = data.bio || null;
        }
      } catch {
        mergedTextBio = data.bio || null;
      }
    }

    let nextAcademic = parsedExisting.academicProfile;
    if (data.academicProfile || (incomingBioJson && (incomingBioJson.batch || incomingBioJson.level || incomingBioJson.group))) {
      const prev = parsedExisting.academicProfile;
      const nextLevel =
        data.academicProfile?.level ??
        (typeof incomingBioJson?.level === 'string' && incomingBioJson.level ? incomingBioJson.level : prev?.level);
      const nextBatch =
        data.academicProfile?.batch ??
        (typeof incomingBioJson?.batch === 'string' && incomingBioJson.batch ? incomingBioJson.batch : prev?.batch);
      const nextGroup =
        data.academicProfile?.group ??
        (typeof incomingBioJson?.group === 'string' && incomingBioJson.group ? incomingBioJson.group : prev?.group);
      const nextStream =
        data.academicProfile?.stream ||
        nextLevel ||
        prev?.stream ||
        'Academic';
      nextAcademic = {
        stream: nextStream,
        ...(nextLevel ? { level: nextLevel } : {}),
        ...(data.academicProfile?.version || prev?.version
          ? { version: data.academicProfile?.version || prev?.version }
          : {}),
        ...(nextBatch ? { batch: nextBatch } : {}),
        ...(nextGroup ? { group: nextGroup } : {}),
      };
    }

    let nextBioValue: string | undefined;
    if (data.bio !== undefined || data.academicProfile !== undefined) {
      if (parsedExisting.onboardingCompleted || nextAcademic) {
        nextBioValue = encodeUserBio(true, nextAcademic, mergedTextBio);
      } else {
        nextBioValue = mergedTextBio ?? '';
      }
    }

    const passwordHashUpdate = data.newPassword
      ? await bcrypt.hash(data.newPassword, 12)
      : undefined;

    const updated = await prisma.user.update({
      where: { id: req.user!.sub },
      data: {
        ...(data.fullName ? { fullName: data.fullName.trim() } : {}),
        ...(nextBioValue !== undefined ? { bio: nextBioValue } : {}),
        ...(data.avatarUrl !== undefined ? { avatarUrl: data.avatarUrl || null } : {}),
        ...(passwordHashUpdate ? { passwordHash: passwordHashUpdate } : {}),
      },
      include: { role: true },
    });

    return res.json({ user: serializeUser(updated) });
  } catch (err) {
    next(err);
  }
});

const onboardingSchema = z.object({
  stream: z.string().min(1).max(60),
  level: z.string().max(60).optional(),
  version: z.string().max(60).optional(),
  batch: z.string().max(60).optional(),
  group: z.string().max(60).optional(),
});

router.patch('/onboarding', requireAuth, async (req: AuthRequest, res, next) => {
  try {
    const data = onboardingSchema.parse(req.body);
    const existing = await prisma.user.findUnique({
      where: { id: req.user!.sub },
      select: { bio: true },
    });
    const parsedExisting = parseUserBio(existing?.bio ?? null);

    const encodedBio = encodeUserBio(
      true,
      {
        stream: data.stream,
        ...(data.level ? { level: data.level } : {}),
        ...(data.version ? { version: data.version } : {}),
        ...(data.batch ? { batch: data.batch } : {}),
        ...(data.group ? { group: data.group } : {}),
      },
      parsedExisting.textBio
    );

    const updated = await prisma.user.update({
      where: { id: req.user!.sub },
      data: { bio: encodedBio },
      include: { role: true },
    });

    return res.json({ user: serializeUser(updated) });
  } catch (err) {
    next(err);
  }
});

router.delete('/me', requireAuth, async (req: AuthRequest, res, next) => {
  try {
    const userId = req.user!.sub;
    const now = new Date();
    await prisma.$transaction([
      prisma.userSession.updateMany({
        where: { userId, revokedAt: null },
        data: { revokedAt: now },
      }),
      prisma.user.update({
        where: { id: userId },
        data: {
          isActive: false,
          boundDeviceKeyHash: null,
          boundDevicePublicKey: null,
          boundPlatform: null,
          boundDeviceName: null,
          boundAt: null,
          boundExpiresAt: null,
          sessionVersion: { increment: 1 },
        },
      }),
    ]);

    invalidateSessionCacheByUserId(userId);
    revokeAllBsaTicketsForUser(userId);
    clearHiddenAuthCookies(req, res);
    return res.json({ message: 'Account deactivated successfully' });
  } catch (err) {
    next(err);
  }
});

router.get('/sessions', requireAuth, async (req: AuthRequest, res, next) => {
  try {
    const sessions = await prisma.userSession.findMany({
      where: { userId: req.user!.sub, revokedAt: null, expiresAt: { gt: new Date() } },
      orderBy: { lastActiveAt: 'desc' },
      select: {
        id: true,
        deviceId: true,
        deviceName: true,
        platform: true,
        userAgent: true,
        ipAddress: true,
        lastActiveAt: true,
        expiresAt: true,
        createdAt: true,
      },
    });
    return res.json({
      sessions: sessions.map((s) => ({ ...s, isCurrent: s.id === req.user!.sessionId })),
    });
  } catch (err) {
    next(err);
  }
});

router.delete('/sessions/:sessionId', requireAuth, async (req: AuthRequest, res, next) => {
  try {
    const targetId = String(req.params.sessionId);
    const userId = req.user!.sub;
    const isCurrent = targetId === req.user!.sessionId;

    await prisma.userSession.updateMany({
      where: { id: targetId, userId },
      data: { revokedAt: new Date() },
    });

    if (isCurrent) {
      await prisma.user.update({
        where: { id: userId },
        data: {
          boundDeviceKeyHash: null,
          boundDevicePublicKey: null,
          boundPlatform: null,
          boundDeviceName: null,
          boundAt: null,
          boundExpiresAt: null,
          sessionVersion: { increment: 1 },
        },
      });
      invalidateSessionCacheByUserId(userId);
      revokeAllBsaTicketsForUser(userId);
      clearHiddenAuthCookies(req, res);
    } else {
      invalidateSessionCacheBySessionId(targetId);
    }

    return res.json({ message: 'Device session revoked' });
  } catch (err) {
    next(err);
  }
});

export default router;
