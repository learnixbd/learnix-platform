import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { OAuth2Client } from 'google-auth-library';
import { prisma } from '../lib/prisma';
import { generateOpaqueToken, sha256, signAccessToken } from '../lib/crypto';
import { env } from '../config/env';
import { requireAuth, AuthRequest } from '../middleware/auth';

const router = Router();
const googleClient = new OAuth2Client();

const registerSchema = z.object({
  email: z.string().email().max(160),
  password: z.string().min(8).max(128),
  fullName: z.string().min(2).max(120),
  deviceId: z.string().min(4).max(120).optional(),
  deviceName: z.string().max(120).optional(),
});

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
  deviceId: z.string().min(4).max(120).optional(),
  deviceName: z.string().max(120).optional(),
});

function serializeUser(user: {
  id: string;
  email: string;
  fullName: string;
  avatarUrl: string | null;
  bio: string | null;
  emailVerified: boolean;
  role: { name: string };
  createdAt: Date;
}) {
  return {
    id: user.id,
    email: user.email,
    fullName: user.fullName,
    avatarUrl: user.avatarUrl,
    bio: user.bio,
    emailVerified: user.emailVerified,
    role: user.role.name,
    createdAt: user.createdAt,
  };
}

async function createSessionTokens(
  user: { id: string; email: string; role: { name: string } },
  deviceId: string,
  deviceName: string,
  userAgent?: string,
  ipAddress?: string
) {
  const rawRefresh = generateOpaqueToken(48);
  const refreshHash = sha256(rawRefresh);
  const expiresAt = new Date(Date.now() + env.jwtRefreshExpiresDays * 24 * 60 * 60 * 1000);

  const session = await prisma.userSession.create({
    data: {
      userId: user.id,
      refreshTokenHash: refreshHash,
      deviceId,
      deviceName,
      userAgent: userAgent?.slice(0, 255),
      ipAddress: ipAddress?.slice(0, 64),
      expiresAt,
    },
  });

  const accessToken = signAccessToken({
    sub: user.id,
    email: user.email,
    role: user.role.name,
    sessionId: session.id,
  });

  return { accessToken, refreshToken: rawRefresh, sessionId: session.id, expiresAt };
}

router.post('/register', async (req, res, next) => {
  try {
    const data = registerSchema.parse(req.body);
    const email = data.email.toLowerCase().trim();

    const existing = await prisma.user.findUnique({ where: { email } });
    if (existing) {
      return res.status(409).json({ error: 'An account with this email already exists' });
    }

    const studentRole = await prisma.role.upsert({
      where: { name: 'STUDENT' },
      update: {},
      create: { name: 'STUDENT', description: 'Standard Learnix learner account' },
    });

    const passwordHash = await bcrypt.hash(data.password, 12);
    const verifyToken = generateOpaqueToken(24);

    const user = await prisma.user.create({
      data: {
        email,
        passwordHash,
        fullName: data.fullName.trim(),
        roleId: studentRole.id,
        emailVerified: false,
        emailVerifyToken: sha256(verifyToken),
      },
      include: { role: true },
    });

    await prisma.notification.create({
      data: {
        userId: user.id,
        title: 'Welcome to Learnix',
        message: 'Verify your email and explore free demo courses or timed certification exams.',
        type: 'SYSTEM',
        linkUrl: '/dashboard',
      },
    });

    const deviceId = data.deviceId || `web-${generateOpaqueToken(8)}`;
    const deviceName = data.deviceName || 'Web Browser';
    const tokens = await createSessionTokens(
      user,
      deviceId,
      deviceName,
      req.headers['user-agent'],
      req.ip
    );

    return res.status(201).json({
      user: serializeUser(user),
      accessToken: tokens.accessToken,
      refreshToken: tokens.refreshToken,
      // Returned in development for local verification without SMTP
      ...(env.nodeEnv !== 'production' ? { devEmailVerifyToken: verifyToken } : {}),
    });
  } catch (err) {
    next(err);
  }
});

router.post('/login', async (req, res, next) => {
  try {
    const data = loginSchema.parse(req.body);
    const email = data.email.toLowerCase().trim();

    const user = await prisma.user.findUnique({
      where: { email },
      include: { role: true },
    });

    if (!user || !user.isActive || !user.passwordHash) {
      return res.status(401).json({
        error: user && !user.passwordHash
          ? 'This account uses Google Sign-In. Please continue with Google.'
          : 'Invalid email or password',
      });
    }

    const valid = await bcrypt.compare(data.password, user.passwordHash);
    if (!valid) {
      return res.status(401).json({ error: 'Invalid email or password' });
    }

    const deviceId = data.deviceId || `web-${generateOpaqueToken(8)}`;
    const deviceName = data.deviceName || 'Web Browser';
    const tokens = await createSessionTokens(
      user,
      deviceId,
      deviceName,
      req.headers['user-agent'],
      req.ip
    );

    return res.json({
      user: serializeUser(user),
      accessToken: tokens.accessToken,
      refreshToken: tokens.refreshToken,
    });
  } catch (err) {
    next(err);
  }
});

router.get('/config', (_req, res) => {
  res.json({
    googleSignInEnabled: env.googleClientIds.length > 0,
    googleWebClientId: env.googleWebClientId || env.googleClientIds[0] || '',
  });
});

router.post('/google', async (req, res, next) => {
  try {
    const data = z
      .object({
        idToken: z.string().min(20),
        deviceId: z.string().min(4).max(120).optional(),
        deviceName: z.string().max(120).optional(),
      })
      .parse(req.body);

    if (env.googleClientIds.length === 0) {
      return res.status(503).json({
        error: 'Google Sign-In is not configured on the server yet. Set GOOGLE_WEB_CLIENT_ID in Render environment variables.',
      });
    }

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

    const email = payload.email.toLowerCase().trim();
    const googleId = payload.sub;
    const fullName = payload.name || email.split('@')[0];
    const avatarUrl = payload.picture || null;

    let user = await prisma.user.findFirst({
      where: { OR: [{ googleId }, { email }] },
      include: { role: true },
    });

    if (user) {
      if (!user.isActive) {
        return res.status(403).json({ error: 'Account has been deactivated' });
      }
      if (!user.googleId || (!user.avatarUrl && avatarUrl)) {
        user = await prisma.user.update({
          where: { id: user.id },
          data: {
            googleId,
            emailVerified: true,
            ...(avatarUrl && !user.avatarUrl ? { avatarUrl } : {}),
          },
          include: { role: true },
        });
      }
    } else {
      const studentRole = await prisma.role.upsert({
        where: { name: 'STUDENT' },
        update: {},
        create: { name: 'STUDENT', description: 'Learnix student account' },
      });

      user = await prisma.user.create({
        data: {
          email,
          googleId,
          authProvider: 'GOOGLE',
          fullName,
          avatarUrl,
          roleId: studentRole.id,
          emailVerified: true,
          isActive: true,
        },
        include: { role: true },
      });

      await prisma.notification.create({
        data: {
          userId: user.id,
          title: 'Welcome to Learnix',
          message: 'Your Google account is connected. Browse courses, stream securely, and take timed exams.',
          type: 'SYSTEM',
          linkUrl: '/dashboard',
        },
      });
    }

    const deviceId = data.deviceId || `android-${generateOpaqueToken(8)}`;
    const deviceName = data.deviceName || 'Mobile Device';
    const tokens = await createSessionTokens(
      user,
      deviceId,
      deviceName,
      req.headers['user-agent'],
      req.ip
    );

    return res.json({
      user: serializeUser(user),
      accessToken: tokens.accessToken,
      refreshToken: tokens.refreshToken,
    });
  } catch (err) {
    next(err);
  }
});

router.post('/refresh', async (req, res, next) => {
  try {
    const { refreshToken } = z.object({ refreshToken: z.string().min(10) }).parse(req.body);
    const tokenHash = sha256(refreshToken);

    const session = await prisma.userSession.findUnique({
      where: { refreshTokenHash: tokenHash },
      include: { user: { include: { role: true } } },
    });

    if (!session) {
      return res.status(401).json({ error: 'Invalid refresh token' });
    }

    // Reuse detection: if a revoked token is presented again, revoke all user sessions
    if (session.revokedAt) {
      await prisma.userSession.updateMany({
        where: { userId: session.userId, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      return res.status(401).json({ error: 'Refresh token reuse detected. All sessions revoked.' });
    }

    if (session.expiresAt < new Date() || !session.user.isActive) {
      return res.status(401).json({ error: 'Refresh token expired' });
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
        lastActiveAt: new Date(),
      },
    });

    const accessToken = signAccessToken({
      sub: session.user.id,
      email: session.user.email,
      role: session.user.role.name,
      sessionId: session.id,
    });

    return res.json({
      accessToken,
      refreshToken: newRawRefresh,
      user: serializeUser(session.user),
    });
  } catch (err) {
    next(err);
  }
});

router.post('/logout', requireAuth, async (req: AuthRequest, res, next) => {
  try {
    await prisma.userSession.update({
      where: { id: req.user!.sessionId },
      data: { revokedAt: new Date() },
    });
    return res.json({ message: 'Signed out successfully' });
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
    const { email } = z.object({ email: z.string().email() }).parse(req.body);
    const user = await prisma.user.findUnique({ where: { email: email.toLowerCase().trim() } });

    let devResetToken: string | undefined;
    if (user) {
      const rawToken = generateOpaqueToken(24);
      devResetToken = rawToken;
      await prisma.user.update({
        where: { id: user.id },
        data: {
          passwordResetToken: sha256(rawToken),
          passwordResetExpiry: new Date(Date.now() + 60 * 60 * 1000),
        },
      });
    }

    return res.json({
      message: 'If an account with that email exists, a password reset link has been issued.',
      ...(env.nodeEnv !== 'production' && devResetToken ? { devResetToken } : {}),
    });
  } catch (err) {
    next(err);
  }
});

router.post('/reset-password', async (req, res, next) => {
  try {
    const { token, newPassword } = z
      .object({ token: z.string().min(8), newPassword: z.string().min(8).max(128) })
      .parse(req.body);

    const user = await prisma.user.findUnique({
      where: { passwordResetToken: sha256(token) },
    });

    if (!user || !user.passwordResetExpiry || user.passwordResetExpiry < new Date()) {
      return res.status(400).json({ error: 'Invalid or expired password reset token' });
    }

    const passwordHash = await bcrypt.hash(newPassword, 12);
    await prisma.$transaction([
      prisma.user.update({
        where: { id: user.id },
        data: { passwordHash, passwordResetToken: null, passwordResetExpiry: null },
      }),
      prisma.userSession.updateMany({
        where: { userId: user.id, revokedAt: null },
        data: { revokedAt: new Date() },
      }),
    ]);

    return res.json({ message: 'Password updated. All previous sessions have been revoked.' });
  } catch (err) {
    next(err);
  }
});

router.get('/me', requireAuth, async (req: AuthRequest, res, next) => {
  try {
    const user = await prisma.user.findUnique({
      where: { id: req.user!.sub },
      include: { role: true },
    });
    if (!user) return res.status(404).json({ error: 'User not found' });
    return res.json({ user: serializeUser(user) });
  } catch (err) {
    next(err);
  }
});

router.patch('/me', requireAuth, async (req: AuthRequest, res, next) => {
  try {
    const data = z
      .object({
        fullName: z.string().min(2).max(120).optional(),
        bio: z.string().max(400).optional(),
        avatarUrl: z.string().url().optional().or(z.literal('')),
      })
      .parse(req.body);

    const updated = await prisma.user.update({
      where: { id: req.user!.sub },
      data: {
        ...(data.fullName ? { fullName: data.fullName.trim() } : {}),
        ...(data.bio !== undefined ? { bio: data.bio } : {}),
        ...(data.avatarUrl !== undefined ? { avatarUrl: data.avatarUrl || null } : {}),
      },
      include: { role: true },
    });

    return res.json({ user: serializeUser(updated) });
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
        userAgent: true,
        ipAddress: true,
        lastActiveAt: true,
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
    await prisma.userSession.updateMany({
      where: { id: String(req.params.sessionId), userId: req.user!.sub },
      data: { revokedAt: new Date() },
    });
    return res.json({ message: 'Device session revoked' });
  } catch (err) {
    next(err);
  }
});

export default router;
