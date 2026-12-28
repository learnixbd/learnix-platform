import { Request, Response, NextFunction } from 'express';
import { verifyAccessToken, AccessTokenPayload } from '../lib/crypto';
import { ACCESS_COOKIE_NAME, isNativeAndroidClient } from '../lib/bsaSecurity';
import {
  getCachedSession,
  parseEcP256PublicKey,
  setCachedSession,
  verifyRequestDpopProof,
  DevicePlatform,
} from '../lib/deviceGuard';
import { prisma } from '../lib/prisma';

export interface AuthRequest extends Request {
  user?: AccessTokenPayload;
}

function extractAccessToken(req: Request): string | null {
  // Prefer hidden HttpOnly cookie on web so encrypted tokens never appear in JS or localStorage
  const cookieToken = req.cookies?.[ACCESS_COOKIE_NAME];
  if (typeof cookieToken === 'string' && cookieToken.length > 10) {
    return cookieToken;
  }
  const authHeader = req.headers.authorization;
  return authHeader?.startsWith('Bearer ') ? authHeader.slice(7) : null;
}

async function resolveAndVerifySession(
  req: Request,
  payload: AccessTokenPayload
): Promise<{ ok: true } | { ok: false; code: string; error: string }> {
  const now = Date.now();
  const requestPlatform: DevicePlatform = isNativeAndroidClient(req) ? 'APK' : 'WEB';

  if (payload.platform !== requestPlatform) {
    return {
      ok: false,
      code: 'PLATFORM_MISMATCH',
      error: `Session is bound to ${payload.platform} and cannot be used from ${requestPlatform}.`,
    };
  }

  let cached = getCachedSession(payload.sessionId);

  if (!cached) {
    const session = await prisma.userSession.findUnique({
      where: { id: payload.sessionId },
      select: {
        id: true,
        userId: true,
        revokedAt: true,
        expiresAt: true,
        devicePublicKeyHash: true,
        devicePublicKeySpki: true,
        platform: true,
        sessionVersion: true,
        user: {
          select: {
            isActive: true,
            boundDeviceKeyHash: true,
            boundExpiresAt: true,
            sessionVersion: true,
            role: { select: { name: true } },
          },
        },
      },
    });

    if (
      !session ||
      session.revokedAt ||
      session.expiresAt.getTime() <= now ||
      !session.user.isActive
    ) {
      return {
        ok: false,
        code: 'SESSION_REVOKED',
        error: 'Session expired or revoked. Please sign in again.',
      };
    }

    if (
      !session.devicePublicKeyHash ||
      !session.devicePublicKeySpki ||
      !session.user.boundDeviceKeyHash ||
      session.user.boundDeviceKeyHash !== session.devicePublicKeyHash ||
      session.user.boundDeviceKeyHash !== payload.deviceKeyHash ||
      session.user.sessionVersion !== session.sessionVersion ||
      session.user.sessionVersion !== payload.sessionVersion
    ) {
      return {
        ok: false,
        code: 'DEVICE_BINDING_MISMATCH',
        error: 'Session is no longer valid for this device.',
      };
    }

    if (session.user.boundExpiresAt && session.user.boundExpiresAt.getTime() <= now) {
      return {
        ok: false,
        code: 'DEVICE_BINDING_EXPIRED',
        error: 'Device cryptographic authorization has expired. Please sign in again.',
      };
    }

    let publicKeyObj;
    try {
      publicKeyObj = parseEcP256PublicKey(session.devicePublicKeySpki).keyObj;
    } catch {
      return {
        ok: false,
        code: 'INVALID_DEVICE_KEY',
        error: 'Corrupted device binding key. Please sign in again.',
      };
    }

    const boundExpiresAtMs = session.user.boundExpiresAt
      ? session.user.boundExpiresAt.getTime()
      : session.expiresAt.getTime();

    setCachedSession({
      sessionId: session.id,
      userId: session.userId,
      role: session.user.role.name,
      sessionVersion: session.sessionVersion,
      deviceKeyHash: session.devicePublicKeyHash,
      platform: (session.platform === 'APK' ? 'APK' : 'WEB') as DevicePlatform,
      publicKeyObj,
      expiresAtMs: session.expiresAt.getTime(),
      boundExpiresAtMs,
    });

    cached = getCachedSession(payload.sessionId);
    if (!cached) {
      return {
        ok: false,
        code: 'SESSION_EXPIRED',
        error: 'Session expired.',
      };
    }
  }

  if (
    cached.userId !== payload.sub ||
    cached.deviceKeyHash !== payload.deviceKeyHash ||
    cached.sessionVersion !== payload.sessionVersion ||
    cached.platform !== requestPlatform
  ) {
    return {
      ok: false,
      code: 'SESSION_MISMATCH',
      error: 'Session cryptographic binding mismatch.',
    };
  }

  // Verify per-request ECDSA-SHA256 DPoP signature (sub-millisecond using pre-parsed KeyObject)
  const dpop = verifyRequestDpopProof(req, cached.sessionId, cached.deviceKeyHash, cached.publicKeyObj);
  if (!dpop.ok) {
    return {
      ok: false,
      code: 'DPOP_VERIFICATION_FAILED',
      error: dpop.reason,
    };
  }

  return { ok: true };
}

export async function requireAuth(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const token = extractAccessToken(req);
    if (!token) {
      return res.status(401).json({ code: 'AUTH_REQUIRED', error: 'Authentication required' });
    }

    const payload = verifyAccessToken(token);
    const check = await resolveAndVerifySession(req, payload);
    if (!check.ok) {
      return res.status(401).json({ code: check.code, error: check.error });
    }

    req.user = payload;
    next();
  } catch {
    return res.status(401).json({
      code: 'INVALID_TOKEN',
      error: 'Invalid or expired encrypted access token',
    });
  }
}

export async function resolveOptionalUserFromRequest(req: AuthRequest): Promise<void> {
  try {
    const token = extractAccessToken(req);
    if (token) {
      const payload = verifyAccessToken(token);
      const check = await resolveAndVerifySession(req, payload);
      if (check.ok) {
        req.user = payload;
      }
    }
  } catch {
    // Guest or expired token handled downstream
  }
}

export async function optionalAuth(req: AuthRequest, _res: Response, next: NextFunction) {
  await resolveOptionalUserFromRequest(req);
  next();
}

export function requireRole(...allowedRoles: string[]) {
  return (req: AuthRequest, res: Response, next: NextFunction) => {
    if (!req.user) {
      return res.status(401).json({ error: 'Authentication required' });
    }
    if (!allowedRoles.includes(req.user.role)) {
      return res.status(403).json({ error: 'Insufficient permissions for this resource' });
    }
    next();
  };
}
