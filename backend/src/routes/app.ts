import { Router, Request, Response, NextFunction } from 'express';
import fs from 'fs';
import path from 'path';
import { prisma } from '../lib/prisma';
import { env } from '../config/env';
import {
  createPresignedDownloadUrl,
  findLatestApkObjectKey,
  resolveR2Target,
} from '../lib/r2';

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

const LATEST_DEFAULT_VERSION_CODE = 5;
const LATEST_DEFAULT_VERSION_NAME = '1.0.4';
const LATEST_DEFAULT_SHA256 = 'ba56ee628bfca87389b3d03dbc4ac8e18af113b057752f4d46acfc88a8a76fa3';
const LATEST_DEFAULT_SIZE_MB = 4.67;

const DEFAULT_V1_0_4_NOTES = [
  '- Switched Android app to a crisp Pure White Light UI theme across all screens and bottom navigation bar',
  '- Synced logged-out Profile icon and circular initial avatar badge across both website and Android app',
  '- Upgraded YouTube-smooth Cloudflare Edge HTTP 206 caching, larger video read-ahead buffer, and 120 MB local stream cache',
  '- Enforced strict 9.5 GB R2 free-tier storage cap on Admin uploads to prevent overage charges',
].join('\n');

const DEFAULT_V1_0_3_NOTES = [
  '- Synced unified navigation bar and Subject/Chapter/Topic Question Bank & Exam flows across app and web',
  '- Added login gate for Question Bank and Exams so each student gets personalized progress',
  '- Improved Google Sign-In retry and desktop popup account chooser flow',
].join('\n');

const DEFAULT_V1_0_2_NOTES = [
  '- Enabled one-tap Google Sign-In on both Android app and website',
  '- Added password show/hide toggle on login and registration screens',
  '- Connected official custom domain (learnix.krishnodiaraisaobayedhighschool.site)',
  '- Synced clean user-friendly UI and full feature parity between app and website',
].join('\n');

const DEFAULT_V1_0_1_NOTES = [
  '- Upgraded UI with crisp custom navigation, search, settings, profile, and video player icons',
  '- Added automatic versioned changelog (v1.0.1, v1.0.2, ...) & What\'s New history on the website',
  '- Improved adaptive HD video playback performance and smoother screen transitions',
  '- Cleaned up student-facing interface for a minimal, distraction-free learning experience',
].join('\n');

const DEFAULT_V1_0_0_NOTES = [
  '- Initial Learnix native Android release with adaptive HD video player',
  '- Offline lesson downloads for studying without internet on the Android app',
  '- Live timed MCQ exams, instant results, and performance analytics',
  '- Account sync, course progress tracking, and seamless in-app updates',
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

  const baseUrl = env.clientUrl.replace(/\/$/, '');
  const defaultWebsiteUrl = `${baseUrl}/download-app`;
  const defaultApkUrl = `${baseUrl}/api/app/download`;

  let row = await prisma.appRelease.findUnique({ where: { platform: 'ANDROID' } });
  if (!row) {
    row = await prisma.appRelease.create({
      data: {
        platform: 'ANDROID',
        latestVersionCode: LATEST_DEFAULT_VERSION_CODE,
        latestVersionName: LATEST_DEFAULT_VERSION_NAME,
        minSupportedVersionCode: 1,
        forceUpdate: true,
        releaseNotes: DEFAULT_V1_0_4_NOTES,
        websiteDownloadUrl: defaultWebsiteUrl,
        apkDownloadUrl: defaultApkUrl,
        apkSha256: LATEST_DEFAULT_SHA256,
        fileSizeMb: LATEST_DEFAULT_SIZE_MB,
      },
    });
  } else {
    const isProdBase = !baseUrl.includes('localhost') && !baseUrl.includes('127.0.0.1');
    const needsUrlFix =
      (isProdBase &&
        (row.websiteDownloadUrl.includes('localhost') ||
          row.websiteDownloadUrl.includes('127.0.0.1') ||
          row.apkDownloadUrl.includes('localhost') ||
          row.apkDownloadUrl.includes('127.0.0.1'))) ||
      row.apkDownloadUrl.includes('/downloads/learnix-latest.apk');

    if (row.latestVersionCode < LATEST_DEFAULT_VERSION_CODE || needsUrlFix) {
      row = await prisma.appRelease.update({
        where: { platform: 'ANDROID' },
        data: {
          ...(row.latestVersionCode < LATEST_DEFAULT_VERSION_CODE
            ? {
                latestVersionCode: LATEST_DEFAULT_VERSION_CODE,
                latestVersionName: LATEST_DEFAULT_VERSION_NAME,
                releaseNotes: DEFAULT_V1_0_4_NOTES,
                apkSha256: LATEST_DEFAULT_SHA256,
                fileSizeMb: LATEST_DEFAULT_SIZE_MB,
              }
            : {}),
          ...(needsUrlFix
            ? {
                websiteDownloadUrl: defaultWebsiteUrl,
                apkDownloadUrl: defaultApkUrl,
              }
            : {}),
        },
      });
    }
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

  const hasLatest = rows.some((r) => r.versionCode === release.latestVersionCode);
  if (rows.length === 0 || !hasLatest) {
    // Seed baseline releases v1.0.0, v1.0.1, and current latest release
    await prisma.appReleaseHistory.upsert({
      where: { platform_versionCode: { platform: 'ANDROID', versionCode: 1 } },
      update: { releaseNotes: DEFAULT_V1_0_0_NOTES },
      create: {
        platform: 'ANDROID',
        versionCode: 1,
        versionName: '1.0.0',
        releaseNotes: DEFAULT_V1_0_0_NOTES,
        apkDownloadUrl: release.apkDownloadUrl,
        releasedAt: new Date(Date.now() - 2 * 86_400_000),
      },
    });

    await prisma.appReleaseHistory.upsert({
      where: { platform_versionCode: { platform: 'ANDROID', versionCode: 2 } },
      update: { releaseNotes: DEFAULT_V1_0_1_NOTES },
      create: {
        platform: 'ANDROID',
        versionCode: 2,
        versionName: '1.0.1',
        releaseNotes: DEFAULT_V1_0_1_NOTES,
        apkDownloadUrl: release.apkDownloadUrl,
        releasedAt: new Date(Date.now() - 86_400_000),
      },
    });

    await prisma.appReleaseHistory.upsert({
      where: { platform_versionCode: { platform: 'ANDROID', versionCode: 3 } },
      update: { releaseNotes: DEFAULT_V1_0_2_NOTES },
      create: {
        platform: 'ANDROID',
        versionCode: 3,
        versionName: '1.0.2',
        releaseNotes: DEFAULT_V1_0_2_NOTES,
        apkDownloadUrl: release.apkDownloadUrl,
        releasedAt: new Date(Date.now() - 43_200_000),
      },
    });

    await prisma.appReleaseHistory.upsert({
      where: { platform_versionCode: { platform: 'ANDROID', versionCode: 4 } },
      update: { releaseNotes: DEFAULT_V1_0_3_NOTES },
      create: {
        platform: 'ANDROID',
        versionCode: 4,
        versionName: '1.0.3',
        releaseNotes: DEFAULT_V1_0_3_NOTES,
        apkDownloadUrl: release.apkDownloadUrl,
        releasedAt: new Date(Date.now() - 21_600_000),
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
    apkDownloadUrl:
      r.apkDownloadUrl.includes('localhost') || r.apkDownloadUrl.includes('127.0.0.1')
        ? release.apkDownloadUrl
        : r.apkDownloadUrl,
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
 * Direct binary APK download endpoint backed by Cloudflare R2 (with local fallback).
 * Redirects to a short-lived signed R2 download URL with forced attachment headers
 * so browsers always download the real signed .apk file and never an HTML page.
 */
router.get('/download', async (_req: Request, res: Response, next: NextFunction) => {
  try {
    const release = await getAndroidReleaseConfig();
    const cleanVersion = release.latestVersionName.replace(/^v/i, '').trim() || 'latest';
    const downloadFilename = `Learnix-v${cleanVersion}-signed.apk`;
    const preferredKey = `releases/${downloadFilename}`;

    const objectKey = await findLatestApkObjectKey(preferredKey);
    if (!objectKey) {
      return res.status(404).json({
        error: `Learnix v${cleanVersion} APK binary is not uploaded to storage yet.`,
      });
    }

    const signedUrl = await createPresignedDownloadUrl(
      objectKey,
      downloadFilename,
      'application/vnd.android.package-archive',
      300
    );

    if (signedUrl) {
      res.setHeader('Cache-Control', 'no-store');
      return res.redirect(302, signedUrl);
    }

    // Local fallback download
    const target = resolveR2Target(objectKey);
    const localPath = path.join(env.localStorageDir, target.rawKey);
    if (!fs.existsSync(localPath)) {
      return res.status(404).json({ error: 'APK binary not found in local storage.' });
    }

    res.setHeader('Content-Type', 'application/vnd.android.package-archive');
    res.setHeader('Content-Disposition', `attachment; filename="${downloadFilename}"`);
    res.setHeader('Cache-Control', 'no-store');
    return res.sendFile(path.resolve(localPath));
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
    // Allow version check, APK download, and health check unconditionally
    if (
      req.path === '/health' ||
      req.path.startsWith('/app/version') ||
      req.path.startsWith('/app/download')
    ) {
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
