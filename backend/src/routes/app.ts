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

export interface AppReleaseHistoryItem {
  id: string;
  platform: string;
  versionCode: number;
  versionName: string;
  releaseNotes: string;
  apkDownloadUrl: string;
  apkSha256: string | null;
  fileSizeMb: number | null;
  releasedAt: string;
}

const DEFAULT_V1_0_1_NOTES = [
  '- Upgraded UI with custom crisp navigation, search, settings, profile, and video player icons',
  '- Added automatic versioned changelog (v1.0.1, v1.0.2, ...) & What\'s New history on the website',
  '- Configured custom domain (learnix.krishnodiaraisaobayedhighschool.site) & Cloudflare Edge CDN readiness',
  '- Hardened native liblearnix_core.so security, R8 obfuscation, and mandatory update flow',
].join('\n');

const DEFAULT_V1_0_0_NOTES = [
  '- Initial Learnix native Android release with Media3 ExoPlayer adaptive streaming',
  '- Native C++ liblearnix_core.so anti-tamper, certificate pinning, and anti-hook watchdog',
  '- Hardware-verified Offline Vault downloads and single-device cryptographic session lock',
  '- Google Sign-In, live MCQ exams, and unclosable mandatory APK update dialog',
].join('\n');

let cachedRelease: AppReleaseInfo | null = null;
let cachedHistory: AppReleaseHistoryItem[] | null = null;
let cacheExpiresAt = 0;

export function invalidateAppReleaseCache(): void {
  cachedRelease = null;
  cachedHistory = null;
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
        latestVersionCode: 2,
        latestVersionName: '1.0.1',
        minSupportedVersionCode: 1,
        forceUpdate: true,
        releaseNotes: DEFAULT_V1_0_1_NOTES,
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

export async function getAndroidReleaseHistory(): Promise<AppReleaseHistoryItem[]> {
  const now = Date.now();
  if (cachedHistory && now < cacheExpiresAt) {
    return cachedHistory;
  }

  const release = await getAndroidReleaseConfig();
  let rows = await prisma.appReleaseHistory.findMany({
    where: { platform: 'ANDROID' },
    orderBy: { versionCode: 'desc' },
    take: 30,
  });

  if (rows.length === 0) {
    // Seed initial version history from current release + v1.0.0 baseline
    await prisma.appReleaseHistory.upsert({
      where: { platform_versionCode: { platform: 'ANDROID', versionCode: 1 } },
      update: {},
      create: {
        platform: 'ANDROID',
        versionCode: 1,
        versionName: '1.0.0',
        releaseNotes: DEFAULT_V1_0_0_NOTES,
        apkDownloadUrl: release.apkDownloadUrl,
        releasedAt: new Date(Date.now() - 86_400_000),
      },
    });

    await prisma.appReleaseHistory.upsert({
      where: { platform_versionCode: { platform: 'ANDROID', versionCode: release.latestVersionCode } },
      update: {
        versionName: release.latestVersionName,
        releaseNotes: release.releaseNotes,
        apkDownloadUrl: release.apkDownloadUrl,
        apkSha256: release.apkSha256,
        fileSizeMb: release.fileSizeMb,
      },
      create: {
        platform: 'ANDROID',
        versionCode: release.latestVersionCode,
        versionName: release.latestVersionName,
        releaseNotes: release.releaseNotes,
        apkDownloadUrl: release.apkDownloadUrl,
        apkSha256: release.apkSha256,
        fileSizeMb: release.fileSizeMb,
      },
    });

    rows = await prisma.appReleaseHistory.findMany({
      where: { platform: 'ANDROID' },
      orderBy: { versionCode: 'desc' },
      take: 30,
    });
  }

  cachedHistory = rows.map((r) => ({
    id: r.id,
    platform: r.platform,
    versionCode: r.versionCode,
    versionName: r.versionName,
    releaseNotes: r.releaseNotes,
    apkDownloadUrl: r.apkDownloadUrl,
    apkSha256: r.apkSha256,
    fileSizeMb: r.fileSizeMb,
    releasedAt: r.releasedAt.toISOString(),
  }));

  return cachedHistory;
}

/**
 * Public endpoint polled by Learnix Android APK and /download-app website page.
 * Returns both the active release and full versioned What's New changelog history.
 */
router.get('/version', async (_req: Request, res: Response, next: NextFunction) => {
  try {
    const [release, history] = await Promise.all([
      getAndroidReleaseConfig(),
      getAndroidReleaseHistory(),
    ]);
    res.setHeader('Cache-Control', 'no-store');
    res.json({ release, history });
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
