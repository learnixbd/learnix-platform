import { Router, Request, Response, NextFunction } from 'express';
import { prisma } from '../lib/prisma';
import { env } from '../config/env';

const router = Router();

export interface AppReleaseInfo {
  platform: string;
  latestVersionCode: number;
  latestVersionName: string;
  minSupportedVersionCode: number;
  forceUpdate: boolean;
  releaseNotes: string;
  websiteDownloadUrl: string;
  apkDownloadUrl: string;
  apkSha256: string | null;
  fileSizeMb: number | null;
  updatedAt: string;
}

let cachedRelease: AppReleaseInfo | null = null;
let cacheExpiresAt = 0;

export function invalidateAppReleaseCache(): void {
  cachedRelease = null;
  cacheExpiresAt = 0;
}

export async function getAndroidReleaseConfig(): Promise<AppReleaseInfo> {
  const now = Date.now();
  if (cachedRelease && now < cacheExpiresAt) {
    return cachedRelease;
  }

  let row = await prisma.appRelease.findUnique({ where: { platform: 'ANDROID' } });
  if (!row) {
    const defaultWebsiteUrl = `${env.clientUrl.replace(/\/$/, '')}/download-app`;
    row = await prisma.appRelease.create({
      data: {
        platform: 'ANDROID',
        latestVersionCode: 1,
        latestVersionName: '1.0.0',
        minSupportedVersionCode: 1,
        forceUpdate: true,
        releaseNotes: 'Initial Learnix Android release with native liblearnix_core.so protection.',
        websiteDownloadUrl: defaultWebsiteUrl,
        apkDownloadUrl: `${env.clientUrl.replace(/\/$/, '')}/downloads/learnix-latest.apk`,
      },
    });
  }

  cachedRelease = {
    platform: row.platform,
    latestVersionCode: row.latestVersionCode,
    latestVersionName: row.latestVersionName,
    minSupportedVersionCode: row.minSupportedVersionCode,
    forceUpdate: row.forceUpdate,
    releaseNotes: row.releaseNotes,
    websiteDownloadUrl: row.websiteDownloadUrl,
    apkDownloadUrl: row.apkDownloadUrl,
    apkSha256: row.apkSha256,
    fileSizeMb: row.fileSizeMb,
    updatedAt: row.updatedAt.toISOString(),
  };
  cacheExpiresAt = now + 15_000;
  return cachedRelease;
}

/**
 * Public endpoint polled by Learnix Android APK and /download-app website page.
 */
router.get('/version', async (_req: Request, res: Response, next: NextFunction) => {
  try {
    const release = await getAndroidReleaseConfig();
    res.setHeader('Cache-Control', 'no-store');
    res.json({ release });
  } catch (err) {
    next(err);
  }
});

/**
 * Server-side mandatory update enforcement middleware.
 * Even if someone tries to bypass the Android UI popup, the backend rejects
 * outdated APKs with HTTP 426 Upgrade Required.
 */
export async function enforceAndroidMinVersion(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    // Allow version check and health check unconditionally
    if (req.path === '/health' || req.path.startsWith('/app/version')) {
      return next();
    }

    const client = String(req.headers['x-learnix-client'] || '').toLowerCase();
    if (client !== 'android-native') {
      return next();
    }

    const rawVer = req.headers['x-learnix-app-version'];
    if (!rawVer) {
      return next();
    }

    const clientVersionCode = parseInt(String(rawVer), 10);
    if (!Number.isFinite(clientVersionCode)) {
      return next();
    }

    const release = await getAndroidReleaseConfig();
    const updateRequired =
      clientVersionCode < release.minSupportedVersionCode ||
      (release.forceUpdate && clientVersionCode < release.latestVersionCode);

    if (updateRequired) {
      res.status(426).json({
        error: `Learnix v${release.latestVersionName} is required. Please update the app to continue.`,
        code: 'APP_UPDATE_REQUIRED',
        release,
      });
      return;
    }

    return next();
  } catch {
    return next();
  }
}

export default router;
