import { Router, Request, Response, NextFunction } from 'express';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { GetObjectCommand } from '@aws-sdk/client-s3';
import { prisma } from '../lib/prisma';
import { env } from '../config/env';
import { isNativeAndroidClient } from '../lib/bsaSecurity';
import { getPlatformConfig } from '../lib/platformConfig';
import { getPaymentGatewayNumbers } from './wallet';
import {
  cleanupOldApkReleases,
  findLatestApkObjectKey,
  getAllActivePoolIds,
  getBucketNameForPool,
  getR2Client,
  resolveR2Target,
  uploadFileToStoragePool,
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
  apkSha256?: string;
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
  fileSizeMb: number | null;
  releasedAt: string;
}

const LATEST_DEFAULT_VERSION_CODE = 58;
const LATEST_DEFAULT_VERSION_NAME = '1.0.57';
const LATEST_DEFAULT_SIZE_MB = 8.58;

const DEFAULT_V1_0_57_NOTES = [
  '- Seamless single-device switching: signing in on a new device automatically logs out the previous session without locking',
  '- True multi-bitrate video streaming & accurate per-quality offline download sizes across 144p, 360p, 480p, 720p, and 1080p',
  '- Ultra-fast preloaded Community Join screen with direct WhatsApp/Telegram app launch, 5-second join verification, and saved onboarding progress',
].join('\n');

const DEFAULT_V1_0_56_NOTES = [
  '- Redesigned animated in-app update dialog with circular progress ring, shimmer bar, and instant verified installer',
  '- Added 3-stage animated payment verification, receipt summary, and confetti enrollment celebration across gateway, wallet, and free/coupon enrollments',
  '- Updated payment header with full-bleed rounded Learnix app icon, Baloo 2 brand wordmark, and concise 6-letter uppercase invoice ID',
].join('\n');

const DEFAULT_V1_0_55_NOTES = [
  '- Enabled full multi-quality selector (Auto + 144p, 360p, 480p, 720p, 1080p up to source resolution) across video playback and offline downloads',
  '- Real-time network-speed adaptive Auto quality switching with smooth manual quality lock across App and Web',
  '- Updated active referral reward to ৳30 per verified referral',
].join('\n');

const DEFAULT_V1_0_54_NOTES = [
  '- Continue Learning now shows only purchased courses after playing a video, ordered by your last played course',
  '- YouTube-style Auto adaptive video quality (144p, 360p, 480p, 720p, 1080p) with fast start, automatic speed ramp-up & manual lock',
  '- Interactive Admin Thumbnail & Avatar Cropper with Round, Square & 16:9 modes, Zoom In/Out & precision drag positioning',
].join('\n');

const DEFAULT_V1_0_53_NOTES = [
  '- Upgraded server-side Google Play Integrity & native hardware chip security verification',
  '- Hardened encrypted API transport and mandatory version protection across all devices',
  '- Enhanced real-time payment, video streaming, offline vault & protected slide verification',
].join('\n');

const DEFAULT_V1_0_52_NOTES = [
  '- Added real-time bKash & Nagad Companion App Webhook TrxID, Sender Number & Amount verification',
  '- Added modern royal-purple notice dialog when a selected payment method is temporarily disabled by Admin',
  '- Full Admin control over bKash/Nagad numbers, payment option ON/OFF switches, teachers & dual pricing',
].join('\n');

const DEFAULT_V1_0_51_NOTES = [
  '- Synced new Learnix brand wordmark, royal-purple Lix Onboarding & 1:1 Exam Hub with Leaderboard and OMR across Web & App',
  '- Full Admin control over Course teachers, Main Price & Discount Price, exams, questions, notes, coupons, students & platform features',
  '- Smoother performance and instant theme synchronization',
].join('\n');

const DEFAULT_V1_0_50_NOTES = [
  '- Updated Home header with custom Learnix brand wordmark and 1:1 Exam Hub with live OMR sheet & Trophy Leaderboard',
  '- Redesigned royal-purple Course Checkout with official bKash & Nagad icons, live offer timer & shimmer enroll CTA',
  '- Optimized server memory footprint and high-speed Cloudflare edge routing',
].join('\n');

const DEFAULT_V1_0_49_NOTES = [
  '- Fixed top status-bar scroll overlap across Course Details, Chapters, Creator hubs, Question Bank & Profile',
  '- Enforced strict single-device login lock across Web & App with instant session invalidation',
  '- Added Google DNS-over-HTTPS fallback, dual-domain automatic failover & automatic clock-skew calibration',
].join('\n');

const DEFAULT_V1_0_48_NOTES = [
  '- Updated Learnix Log in & Sign up screen with custom Baloo 2 brand wordmark and official Google sign-in button',
  '- Bundled Baloo 2 ExtraBold & Baloo Da 2 typography offline for instant zero-flicker rendering',
  '- Unified royal-purple & lavender-white experience across Home, Courses, Exams & Profile',
].join('\n');

const DEFAULT_V1_0_47_NOTES = [
  '- Upgraded Home screen with dual-tone floating pill nav bar, 28dp gradient hero slides & compact Continue Learning card',
  '- Redesigned My Courses horizontal snap enrolled cards & 2-column batch course grid',
  '- Vivid 3D Question Bank subject cards, Model Test hub, animated Sun-Moon theme switch & sticky collapsing headers',
].join('\n');

const DEFAULT_V1_0_46_NOTES = [
  '- New animated Lix student onboarding experience with Class, Level, Batch, Version & Group personalization',
  '- Redesigned royal-purple Learnix Community Join bottom sheet for WhatsApp & Telegram channels',
  '- Unified lavender-white & royal-purple UI across Home, Courses, Video Player, Exams, Downloads & Profile',
].join('\n');

const DEFAULT_V1_0_45_NOTES = [
  '- Unified royal-purple & lavender-white UI redesign across Courses, Creator & Teacher hubs, Course Subjects & Chapters, Video Player, Exams & Question Bank, Downloads, Notifications, Profile, Wallet & Referral Studio',
  '- New quality selector bottom sheet, inline lecture comments, compact playlist & protected PDF/DOCX notes viewer',
  '- Instant zero-download cloud PDF slide streaming and smooth Dark / Light theme support',
].join('\n');

const DEFAULT_V1_0_44_NOTES = [
  '- Instant zero-download cloud PDF slide streaming server (opens large 150+ page PDFs without downloading)',
  '- New purple-wave Email, Password & Google Log In / Sign Up experience in the Android app',
  '- Redesigned Home experience with rounded header, snap hero carousel, Continue Learning card, Creators/Teachers cards & purple floating navigation bar',
].join('\n');

const DEFAULT_V1_0_43_NOTES = [
  '- Fixed Google Sign-In hardware chip attestation across Android 14, 15 & 16 KeyMint / StrongBox devices',
  '- Restored clean 1:1 Web-matched Google Sign-In experience with smooth infinite course showcase',
  '- Instant streaming PDF/DOCX reader and corruption-proof in-app APK updater',
].join('\n');

const DEFAULT_V1_0_42_NOTES = [
  '- Instant streaming PDF & DOCX lecture slide reader (opens large 150+ page handouts in seconds)',
  '- Verified corruption-proof in-app APK updater with resume support & package integrity verification',
  '- Multi-layer thumbnail/banner edge caching & circular Dark-to-Light theme reveal animation',
].join('\n');

const DEFAULT_V1_0_41_NOTES = [
  '- Direct in-app APK updater with live progress bar and one-tap installation inside Learnix',
  '- Ultra-fast video startup & multi-layer edge caching for thumbnails and hero banners',
  '- Smooth circular Dark-to-Light & Light-to-Dark theme reveal animation anchored to the theme icon',
].join('\n');

const DEFAULT_V1_0_40_NOTES = [
  '- Smooth circular Dark-to-Light & Light-to-Dark theme reveal animation anchored to the theme icon',
  '- Built-in protected PDF & DOCX reader for Class Slides, Lecture Slides & Practice Sheets',
  '- Dedicated bKash & Nagad Secure Payment Gateway verification screen on course checkout',
].join('\n');

const DEFAULT_V1_0_39_NOTES = [
  '- Built-in protected PDF & DOCX reader for Class Slides, Lecture Slides & Practice Sheets',
  '- Dedicated bKash & Nagad Secure Payment Gateway verification screen on course checkout',
  '- Redesigned clean Referral Studio (Facebook/WhatsApp share & Active Referrals) and Virtual Balance Card',
].join('\n');

const DEFAULT_V1_0_38_NOTES = [
  '- Pure distraction-free online & offline video player with instant playback',
  '- Enhanced DRM encrypted video streaming & hardware-verified offline vault protection',
  '- Redesigned Course Checkout with live offer countdown, coupon code box & bKash/Nagad/Balance selector',
].join('\n');

const DEFAULT_V1_0_37_NOTES = [
  '- Enhanced DRM encrypted video streaming & hardware-verified offline vault protection',
  '- New ambient blur hero banner with smooth slide motion and pinned Open Course action',
  '- Redesigned Course Checkout with live offer countdown, coupon code box & bKash/Nagad/Balance selector',
].join('\n');

const DEFAULT_V1_0_36_NOTES = [
  '- New ambient blur hero banner with smooth slide motion and pinned Open Course action',
  '- Redesigned Course Checkout with live offer countdown, coupon code box & bKash/Nagad/Balance selector',
  '- Streamlined 1-tap Google Sign-In screen with Light default app theme and Dark default web theme',
].join('\n');

const DEFAULT_V1_0_35_NOTES = [
  '- Redesigned Premium Question Bank & Custom Mock Exam Studio',
  '- Stay Connected community hub on first sign-in across web & mobile',
  '- Creators & Teachers showcase and Refer & Earn ৳50 wallet system',
].join('\n');

const DEFAULT_V1_0_34_NOTES = [
  '- Stay Connected community hub on first sign-in across web & mobile',
  '- Creators & Teachers showcase with instant course filtering',
  '- Refer & Earn ৳50 balance system with bKash & Nagad checkout',
].join('\n');

const DEFAULT_V1_0_33_NOTES = [
  '- Creators & Teachers hub with dedicated course filtering',
  '- Refer & Earn ৳50 balance system with bKash & Nagad checkout',
  '- Pure distraction-free video learning and smoother UI polish',
].join('\n');

const DEFAULT_V1_0_32_NOTES = [
  '- Clean price-free course cards with instant course checkout',
  '- Redesigned Courses tab with horizontal My Enrolled banners and compact batch grid',
  '- Crisp Dark Mode readability upgrades across all screens and icons',
].join('\n');

const DEFAULT_V1_0_31_NOTES = [
  '- Redesigned Profile experience with Personal, Academic, Account Linking & Password tabs',
  '- New Premium+ Subscription overview, App Sound Settings & one-tap Account Info card',
  '- Cleaner profile menu and smoother light & dark mode polish across app and web',
].join('\n');

const DEFAULT_V1_0_30_NOTES = [
  '- New featured banner showcase across Recent & Most Purchased courses with discount pricing',
  '- Streamlined course checkout experience with coupon support',
  '- Stronger encrypted stream protection and smoother playback performance',
].join('\n');

const DEFAULT_V1_0_29_NOTES = [
  '- Synced encrypted video streaming across app and web',
  '- Enhanced device protection and faster playback performance',
].join('\n');

const DEFAULT_V1_0_28_NOTES = [
  '- Instant offline downloaded video playback with zero loading delay',
  '- Direct course enrollment with coupon & wallet support',
  '- Strict enrollment lock on all unenrolled courses across app and web',
].join('\n');

const DEFAULT_V1_0_27_NOTES = [
  '- Opens app updates directly in your main default browser',
  '- Offline video downloads now save lesson thumbnails and play smoothly offline',
  '- Updated Learnix brand logo across web and mobile with server sync',
].join('\n');

const DEFAULT_V1_0_26_NOTES = [
  '- Glassmorphism video settings menu anchored above the player control bar',
  '- Expanded playback speed selector with highlighted active pill design',
  '- Smooth player controls and interface refinements across web and mobile',
].join('\n');

const DEFAULT_V1_0_25_NOTES = [
  '- Updated brand wordmark header with rounded logo icon and blue navigation bar',
  '- Redesigned enrolled course hub with Subjects, Notices, Exams, and Chapter cards',
  '- Horizontal Class Playlist cards and Notes & Materials section below the video player',
].join('\n');

const DEFAULT_V1_0_24_NOTES = [
  '- Redesigned video watch experience with views, likes, collapsible playlist, and lesson comments',
  '- Quality selector and background download progress in the Android app',
  '- Performance polish and smoother playback animations',
].join('\n');

const DEFAULT_V1_0_23_NOTES = [
  '- Enhanced learning environment stability and browser compatibility',
  '- Faster page startup and smoother video playback',
  '- General UI polish and reliability updates',
].join('\n');

const DEFAULT_V1_0_22_NOTES = [
  '- Instant, ultra-smooth Light & Dark theme switching across web and mobile',
  '- Compact course cards tailored exclusively to your academic profile & enrolled courses',
  '- New animated Course Enrollment screen with instant ৳0 Direct Buy',
].join('\n');

const DEFAULT_V1_0_21_NOTES = [
  '- Clean Light (white) default theme across web and Android with instant Light/Dark switching',
  '- Quick Light/Dark theme toggle in the top bar on web and fixed Light/Dark mode in the Android Profile section',
  '- General UI polish and visual improvements',
].join('\n');

const DEFAULT_V1_0_20_NOTES = [
  '- Updated Home batch tabs (All, Admission, HSC 28, HSC 27, SSC 27, SSC 28, Class 9-6) with serial platform rows',
  '- Personalized Courses page with My Class, Purchased, and All Courses views',
  '- Instant ৳0 checkout with coupon support and offline video downloads in the app',
  '- Screenshots enabled in the Android app',
].join('\n');

const DEFAULT_V1_0_19_NOTES = [
  '- New Learnix brand logo and animated opening screen',
  '- Faster, smoother video streaming with instant seeking',
  '- General UI polish and reliability improvements',
].join('\n');

const DEFAULT_V1_0_18_NOTES = [
  '- New lecture playlist panel below the video player with thumbnails, duration badges, and Autoplay toggle',
  '- Faster video startup and smoother lecture switching',
  '- General stability and UI refinements',
].join('\n');

const DEFAULT_V1_0_17_NOTES = [
  '- Cleaner Question Bank subjects organized by Class 10 · Science · SSC 27',
  '- Faster course content delivery and smoother lecture organization',
  '- General UI polish and stability improvements',
].join('\n');

const DEFAULT_V1_0_16_NOTES = [
  "- Reorganized home catalog with Recently Added first, followed by Acs, Fahad's Tutorial, Redwan's Method, Hulkenistain, 10MS & Udvas",
  '- Updated Learnix brand icon on the app download page',
  '- General UI polish and performance improvements',
].join('\n');

const DEFAULT_V1_0_15_NOTES = [
  '- Refreshed app update experience and visual polish',
  '- General stability and performance improvements',
].join('\n');

const DEFAULT_V1_0_14_NOTES = [
  '- Clean minimal video player with center play button and frosted bottom controls',
  '- Double-tap left/right 10s skip, YouTube-style Quality & Playback Speed settings, and fullscreen toggle',
  '- Smooth playback and interface refinements across web and Android',
].join('\n');

const DEFAULT_V1_0_13_NOTES = [
  '- All Courses batch & class filter pills (All, HSC 28, HSC 27, SSC 27, SSC 28, Class 9 & more)',
  '- Dark & Light mode support across web and mobile',
  '- UI polish and performance improvements',
].join('\n');

const DEFAULT_V1_0_12_NOTES = [
  '- Class & Batch organized courses with Subject-wise Class, Note & Exam tabs',
  '- Chapter, Topic & Lecture Number structured lessons with video thumbnails',
  '- General UI & performance improvements',
].join('\n');

const DEFAULT_V1_0_11_NOTES = [
  '- All exam questions on a single scrollable page with quick jump navigator',
  '- Full LaTeX math formula rendering across exams, question bank & results',
  '- Smooth performance and UI refinements',
].join('\n');

const DEFAULT_V1_0_10_NOTES = [
  '- New Question Bank Study Mode with answer reveal & explanations',
  '- Subject, chapter & topic wise practice across web & Android',
  '- Performance & interface improvements',
].join('\n');

const DEFAULT_V1_0_5_NOTES = [
  '- Custom Avatar Editor (skin, hair, outfits, glasses & backgrounds)',
  '- Synced profile avatar across web & mobile',
  '- UI polish & performance improvements',
].join('\n');

const DEFAULT_V1_0_4_NOTES = [
  '- Refreshed clean interface & smoother navigation',
  '- Faster video playback & stability improvements',
  '- General bug fixes & performance updates',
].join('\n');

const DEFAULT_V1_0_3_NOTES = [
  '- Updated course & exam experience',
  '- Smoother account sign-in flow',
  '- Minor improvements & fixes',
].join('\n');

const DEFAULT_V1_0_2_NOTES = [
  '- Easier sign-in options',
  '- Interface polish across screens',
  '- Stability & speed enhancements',
].join('\n');

const DEFAULT_V1_0_1_NOTES = [
  '- Visual refinements & icon updates',
  '- Improved playback smoothness',
  '- General performance fixes',
].join('\n');

const DEFAULT_V1_0_0_NOTES = [
  '- Initial Learnix Android release',
  '- Video lessons, offline study & exams',
  '- Progress sync across devices',
].join('\n');

const SENSITIVE_NOTE_PATTERN =
  /cloudflare|http 206|r2|9\.5 gb|120 mb|sha-?256|free-tier|read-ahead|overage|krishnodiaraisaobayedhighschool|one-tap|login gate|popup/i;

interface CachedApkBinary {
  versionName: string;
  filename: string;
  buffer: Buffer;
  sha256: string;
  etag: string;
  loadedAt: number;
}

interface CachedApkMeta {
  versionName: string;
  filename: string;
  sha256: string;
  etag: string;
  byteLength: number;
}

let cachedRelease: AppReleaseInfo | null = null;
let cachedHistory: AppReleaseHistoryItem[] | null = null;
let cacheExpiresAt = 0;
let cachedApkBinary: CachedApkBinary | null = null;
let cachedApkMeta: CachedApkMeta | null = null;
let apkBufferReleaseTimer: NodeJS.Timeout | null = null;
let inflightApkLoad: Promise<CachedApkBinary | null> | null = null;

function touchApkBufferTtl(): void {
  if (apkBufferReleaseTimer) {
    clearTimeout(apkBufferReleaseTimer);
    apkBufferReleaseTimer = null;
  }
  if (!cachedApkBinary) return;
  apkBufferReleaseTimer = setTimeout(() => {
    apkBufferReleaseTimer = null;
    // Free ~8 MB APK buffer when idle while preserving verified SHA-256 & ETag metadata
    cachedApkBinary = null;
  }, 120_000);
  apkBufferReleaseTimer.unref();
}

export function invalidateAppReleaseCache(): void {
  cachedRelease = null;
  cachedHistory = null;
  cacheExpiresAt = 0;
  cachedApkBinary = null;
  cachedApkMeta = null;
  if (apkBufferReleaseTimer) {
    clearTimeout(apkBufferReleaseTimer);
    apkBufferReleaseTimer = null;
  }
  inflightApkLoad = null;
}

function isValidZipApkBuffer(buf: Buffer): boolean {
  if (!buf || buf.length < 512 * 1024) return false;
  // Local File Header magic PK\x03\x04 + AndroidManifest.xml entry marker inside package
  if (buf[0] !== 0x50 || buf[1] !== 0x4b || buf[2] !== 0x03 || buf[3] !== 0x04) {
    return false;
  }
  return buf.includes(Buffer.from('AndroidManifest.xml', 'ascii'));
}

export async function loadAndCacheActiveApkBinary(
  cleanVersionInput?: string
): Promise<CachedApkBinary | null> {
  let cleanVersion = (cleanVersionInput || '').replace(/^v/i, '').trim();
  if (!cleanVersion) {
    const rel = await getAndroidReleaseConfig();
    cleanVersion = rel.latestVersionName.replace(/^v/i, '').trim() || 'latest';
  }
  if (cachedApkBinary && cachedApkBinary.versionName === cleanVersion) {
    touchApkBufferTtl();
    return cachedApkBinary;
  }
  if (inflightApkLoad) {
    return inflightApkLoad;
  }

  inflightApkLoad = (async () => {
    const downloadFilename = `Learnix-v${cleanVersion}-signed.apk`;
    const preferredKey = `releases/${downloadFilename}`;
    const bundledApkPath = path.resolve(__dirname, '../../bundled-release', downloadFilename);

    // If this deployment carries the exact signed APK bundle, serve it at 0ms from RAM and auto-sync to Cloudflare R2
    if (fs.existsSync(bundledApkPath)) {
      try {
        const bundledBytes = fs.readFileSync(bundledApkPath);
        if (isValidZipApkBuffer(bundledBytes)) {
          const sha256 = crypto.createHash('sha256').update(bundledBytes).digest('hex');
          const entry: CachedApkBinary = {
            versionName: cleanVersion,
            filename: downloadFilename,
            buffer: bundledBytes,
            sha256,
            etag: `"apk-${cleanVersion}-${sha256.slice(0, 24)}"`,
            loadedAt: Date.now(),
          };
          cachedApkBinary = entry;
          cachedApkMeta = {
            versionName: cleanVersion,
            filename: downloadFilename,
            sha256,
            etag: entry.etag,
            byteLength: bundledBytes.length,
          };
          touchApkBufferTtl();

          // Ensure Cloudflare R2 pool also has this exact release object & old releases are pruned
          void (async () => {
            try {
              const existingKey = await findLatestApkObjectKey(preferredKey);
              const rawExisting = existingKey ? existingKey.replace(/^r2p\d+::/, '') : '';
              if (rawExisting !== preferredKey) {
                const uploaded = await uploadFileToStoragePool({
                  rawKey: preferredKey,
                  localFilePath: bundledApkPath,
                  fileSizeBytes: bundledBytes.length,
                  contentType: 'application/vnd.android.package-archive',
                  cacheControl: 'no-cache',
                });
                await cleanupOldApkReleases(uploaded.objectKey);
                console.log(`[Learnix R2 Auto-Sync] Synced ${uploaded.objectKey} to Cloudflare R2`);
              }
            } catch (syncErr) {
              console.warn('[Learnix R2 Auto-Sync] Deferred R2 sync skipped:', syncErr);
            }
          })();

          return entry;
        }
      } catch {
        // Fall through to R2 lookup
      }
    }

    const objectKey = await findLatestApkObjectKey(preferredKey);
    if (!objectKey) return null;

    const target = resolveR2Target(objectKey);
    const candidatePools = [
      target.poolId,
      ...getAllActivePoolIds().filter((pid) => pid !== target.poolId),
    ];

    for (const poolId of candidatePools) {
      const client = poolId === target.poolId ? target.client : getR2Client(poolId);
      const bucketName =
        poolId === target.poolId ? target.bucketName : getBucketNameForPool(poolId);
      if (!client || !bucketName) continue;

      try {
        const obj = await client.send(
          new GetObjectCommand({ Bucket: bucketName, Key: target.rawKey })
        );
        if (!obj.Body || typeof (obj.Body as any).transformToByteArray !== 'function') {
          continue;
        }
        const bytes = Buffer.from(await (obj.Body as any).transformToByteArray());
        if (!isValidZipApkBuffer(bytes)) continue;

        const sha256 = crypto.createHash('sha256').update(bytes).digest('hex');
        const entry: CachedApkBinary = {
          versionName: cleanVersion,
          filename: downloadFilename,
          buffer: bytes,
          sha256,
          etag: `"apk-${cleanVersion}-${sha256.slice(0, 24)}"`,
          loadedAt: Date.now(),
        };
        cachedApkBinary = entry;
        cachedApkMeta = {
          versionName: cleanVersion,
          filename: downloadFilename,
          sha256,
          etag: entry.etag,
          byteLength: bytes.length,
        };
        touchApkBufferTtl();
        return entry;
      } catch {
        // try next pool
      }
    }

    const localPath = path.join(env.localStorageDir, target.rawKey);
    if (fs.existsSync(localPath)) {
      const bytes = fs.readFileSync(localPath);
      if (isValidZipApkBuffer(bytes)) {
        const sha256 = crypto.createHash('sha256').update(bytes).digest('hex');
        const entry: CachedApkBinary = {
          versionName: cleanVersion,
          filename: downloadFilename,
          buffer: bytes,
          sha256,
          etag: `"apk-${cleanVersion}-${sha256.slice(0, 24)}"`,
          loadedAt: Date.now(),
        };
        cachedApkBinary = entry;
        cachedApkMeta = {
          versionName: cleanVersion,
          filename: downloadFilename,
          sha256,
          etag: entry.etag,
          byteLength: bytes.length,
        };
        touchApkBufferTtl();
        return entry;
      }
    }

    return null;
  })().finally(() => {
    inflightApkLoad = null;
  });

  return inflightApkLoad;
}

export async function warmActiveApkEdgeCache(): Promise<void> {
  try {
    const loaded = await loadAndCacheActiveApkBinary();
    if (loaded) {
      console.log(
        `[Learnix Edge Cache] Pre-warmed ${loaded.filename} (${(
          loaded.buffer.length /
          (1024 * 1024)
        ).toFixed(2)} MB, sha256=${loaded.sha256.slice(0, 12)}...) in RAM`
      );
    }
  } catch (err) {
    console.warn('[Learnix Edge Cache] APK warmup skipped:', err);
  }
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
        minSupportedVersionCode: LATEST_DEFAULT_VERSION_CODE,
        forceUpdate: true,
        releaseNotes: DEFAULT_V1_0_57_NOTES,
        websiteDownloadUrl: defaultWebsiteUrl,
        apkDownloadUrl: defaultApkUrl,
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
    const needsNotesCleanup =
      row.latestVersionCode === LATEST_DEFAULT_VERSION_CODE &&
      SENSITIVE_NOTE_PATTERN.test(row.releaseNotes || '');

    const needsMinVersionBump = row.minSupportedVersionCode < LATEST_DEFAULT_VERSION_CODE;

    if (
      row.latestVersionCode < LATEST_DEFAULT_VERSION_CODE ||
      needsMinVersionBump ||
      needsUrlFix ||
      needsNotesCleanup
    ) {
      row = await prisma.appRelease.update({
        where: { platform: 'ANDROID' },
        data: {
          ...(row.latestVersionCode < LATEST_DEFAULT_VERSION_CODE
            ? {
                latestVersionCode: LATEST_DEFAULT_VERSION_CODE,
                latestVersionName: LATEST_DEFAULT_VERSION_NAME,
                minSupportedVersionCode: LATEST_DEFAULT_VERSION_CODE,
                forceUpdate: true,
                releaseNotes: DEFAULT_V1_0_57_NOTES,
                fileSizeMb: LATEST_DEFAULT_SIZE_MB,
              }
            : {}),
          ...(needsMinVersionBump
            ? {
                minSupportedVersionCode: LATEST_DEFAULT_VERSION_CODE,
                forceUpdate: true,
              }
            : {}),
          ...(needsNotesCleanup ? { releaseNotes: DEFAULT_V1_0_30_NOTES } : {}),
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

  const cleanVer = row.latestVersionName.replace(/^v/i, '').trim() || LATEST_DEFAULT_VERSION_NAME;
  const canonicalApkUrl = `${baseUrl}/api/app/download/Learnix-v${cleanVer}-signed.apk`;
  if (!cachedApkMeta || cachedApkMeta.versionName !== cleanVer) {
    void loadAndCacheActiveApkBinary(cleanVer);
  }

  cachedRelease = {
    platform: row.platform,
    latestVersionCode: row.latestVersionCode,
    latestVersionName: row.latestVersionName,
    minSupportedVersionCode: row.minSupportedVersionCode,
    forceUpdate: row.forceUpdate,
    releaseNotes: row.releaseNotes,
    websiteDownloadUrl: row.websiteDownloadUrl,
    apkDownloadUrl: canonicalApkUrl,
    ...(cachedApkMeta && cachedApkMeta.versionName === cleanVer
      ? { apkSha256: cachedApkMeta.sha256 }
      : {}),
    fileSizeMb:
      cachedApkMeta && cachedApkMeta.versionName === cleanVer
        ? Number((cachedApkMeta.byteLength / (1024 * 1024)).toFixed(2))
        : row.fileSizeMb,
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
  const hasVerboseNotes = rows.some((r) => SENSITIVE_NOTE_PATTERN.test(r.releaseNotes || ''));
  if (rows.length === 0 || !hasLatest || hasVerboseNotes) {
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
      where: { platform_versionCode: { platform: 'ANDROID', versionCode: 5 } },
      update: { releaseNotes: DEFAULT_V1_0_4_NOTES },
      create: {
        platform: 'ANDROID',
        versionCode: 5,
        versionName: '1.0.4',
        releaseNotes: DEFAULT_V1_0_4_NOTES,
        apkDownloadUrl: release.apkDownloadUrl,
        fileSizeMb: 4.67,
        releasedAt: new Date(Date.now() - 10_800_000),
      },
    });

    await prisma.appReleaseHistory.upsert({
      where: { platform_versionCode: { platform: 'ANDROID', versionCode: 29 } },
      update: { releaseNotes: DEFAULT_V1_0_28_NOTES },
      create: {
        platform: 'ANDROID',
        versionCode: 29,
        versionName: '1.0.28',
        releaseNotes: DEFAULT_V1_0_28_NOTES,
        apkDownloadUrl: release.apkDownloadUrl,
        fileSizeMb: 5.42,
        releasedAt: new Date(Date.now() - 3_600_000),
      },
    });

    await prisma.appReleaseHistory.upsert({
      where: { platform_versionCode: { platform: 'ANDROID', versionCode: release.latestVersionCode } },
      update: {
        versionName: release.latestVersionName,
        releaseNotes: release.releaseNotes,
        apkDownloadUrl: release.apkDownloadUrl,
        fileSizeMb: release.fileSizeMb,
      },
      create: {
        platform: 'ANDROID',
        versionCode: release.latestVersionCode,
        versionName: release.latestVersionName,
        releaseNotes: release.releaseNotes,
        apkDownloadUrl: release.apkDownloadUrl,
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
    fileSizeMb: r.fileSizeMb,
    releasedAt: r.releasedAt.toISOString(),
  }));

  return cachedHistory;
}

export interface CommunityLinksInfo {
  enabled: boolean;
  whatsappChannelUrl: string;
  telegramChannelUrl: string;
  telegramGroupUrl: string;
}

export async function getCommunityLinksConfig(): Promise<CommunityLinksInfo> {
  const defaultWa =
    process.env.WHATSAPP_CHANNEL_URL || 'https://whatsapp.com/channel/0029VaLearnix';
  const defaultTgCh = process.env.TELEGRAM_CHANNEL_URL || 'https://t.me/LearnixOfficial';
  const defaultTgGrp = process.env.TELEGRAM_GROUP_URL || 'https://t.me/Learnix_Community';

  const row = await prisma.communityConfig.upsert({
    where: { id: 'default' },
    update: {},
    create: {
      id: 'default',
      enabled: true,
      whatsappChannelUrl: defaultWa,
      telegramChannelUrl: defaultTgCh,
      telegramGroupUrl: defaultTgGrp,
    },
  });

  return {
    enabled: row.enabled,
    whatsappChannelUrl: row.whatsappChannelUrl,
    telegramChannelUrl: row.telegramChannelUrl,
    telegramGroupUrl: row.telegramGroupUrl,
  };
}

router.get('/community', async (_req: Request, res: Response, next: NextFunction) => {
  try {
    const config = await getCommunityLinksConfig();
    res.setHeader('Cache-Control', 'no-store');
    res.json(config);
  } catch (err) {
    next(err);
  }
});

router.get('/platform-config', async (_req: Request, res: Response, next: NextFunction) => {
  try {
    const [config, community, paymentGateways] = await Promise.all([
      getPlatformConfig(),
      getCommunityLinksConfig(),
      getPaymentGatewayNumbers(),
    ]);
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      config,
      community,
      paymentGateways: {
        ...paymentGateways,
        paymentsEnabled: config.paymentsEnabled,
        bkashEnabled: config.bkashEnabled,
        nagadEnabled: config.nagadEnabled,
        walletEnabled: config.walletEnabled,
        checkoutTimerEnabled: config.checkoutTimerEnabled,
        checkoutOfferHours: config.checkoutOfferHours,
      },
    });
  } catch (err) {
    next(err);
  }
});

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
    res.json({
      release,
      history,
      serverVersion: release.latestVersionName,
      webVersion: release.latestVersionName,
      latestVersionCode: release.latestVersionCode,
      syncedAt: release.updatedAt,
    });
  } catch (err) {
    next(err);
  }
});

/**
 * Direct RAM-cached RFC 7233 Byte-Range APK delivery endpoint (`/api/app/download` & `/api/app/download/:apkName`).
 * - Eliminates cross-origin 302 presigned R2 redirects that caused multi-threaded mobile downloaders to write 0x00 holes.
 * - Supports instant `200 OK` and `206 Partial Content` (`Accept-Ranges: bytes`) against a verified RAM buffer with strong ETag & SHA-256 header.
 */
router.get(['/download', '/download/:apkName'], async (req: Request, res: Response, next: NextFunction) => {
  try {
    const release = await getAndroidReleaseConfig();
    const cleanVersion = release.latestVersionName.replace(/^v/i, '').trim() || 'latest';
    const apk = await loadAndCacheActiveApkBinary(cleanVersion);
    if (!apk) {
      return res.status(404).json({
        error: `Learnix v${cleanVersion} APK binary is not uploaded to storage yet.`,
      });
    }

    const total = apk.buffer.length;
    res.setHeader('Content-Type', 'application/vnd.android.package-archive');
    res.setHeader('Content-Disposition', `attachment; filename="${apk.filename}"`);
    res.setHeader('Accept-Ranges', 'bytes');
    res.setHeader('ETag', apk.etag);
    res.setHeader('X-Learnix-Apk-Sha256', apk.sha256);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
    res.setHeader('Cache-Control', 'private, no-cache, must-revalidate');

    if (req.headers['if-none-match'] === apk.etag && !req.headers.range) {
      return res.status(304).end();
    }

    const rangeHeader = req.headers.range;
    if (typeof rangeHeader === 'string' && rangeHeader.startsWith('bytes=')) {
      const match = /^bytes=(\d*)-(\d*)$/i.exec(rangeHeader.trim());
      const ifRange = req.headers['if-range'];
      const rangeAllowed = !ifRange || ifRange === apk.etag;

      if (match && rangeAllowed) {
        let start = match[1] ? parseInt(match[1], 10) : 0;
        let end = match[2] ? parseInt(match[2], 10) : total - 1;
        if (!match[1] && match[2]) {
          const suffixLen = parseInt(match[2], 10);
          start = Math.max(0, total - suffixLen);
          end = total - 1;
        }
        if (start >= total || start < 0 || end < start) {
          res.setHeader('Content-Range', `bytes */${total}`);
          return res.status(416).end();
        }
        end = Math.min(total - 1, end);
        const slice = apk.buffer.subarray(start, end + 1);
        res.status(206);
        res.setHeader('Content-Range', `bytes ${start}-${end}/${total}`);
        res.setHeader('Content-Length', String(slice.length));
        return res.end(slice);
      }
    }

    res.status(200);
    res.setHeader('Content-Length', String(total));
    return res.end(apk.buffer);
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
    // Allow version check, APK download, auto-upload API, payment webhook, and health check unconditionally
    if (
      req.path === '/health' ||
      req.path.startsWith('/app/version') ||
      req.path.startsWith('/app/download') ||
      req.path.startsWith('/auto-upload') ||
      req.path.startsWith('/payment-webhook')
    ) {
      return next();
    }

    if (!isNativeAndroidClient(req)) {
      return next();
    }

    const release = await getAndroidReleaseConfig();
    const rawVer = String(req.headers['x-learnix-app-version'] || '').trim();
    const clientVersionCode = /^\d+$/.test(rawVer) ? parseInt(rawVer, 10) : NaN;

    // Zero-bypass mandatory update enforcement: stripping or corrupting X-Learnix-App-Version
    // is rejected 100% server-side with HTTP 426 (and spoofing a higher header is caught by
    // verifyNativeRequestSealV2 against the C++-compiled vc inside liblearnix_core.so).
    if (!Number.isFinite(clientVersionCode) || clientVersionCode <= 0) {
      res.status(426).json({
        error: `Learnix v${release.latestVersionName} is required. Please update the app to continue.`,
        code: 'APP_UPDATE_REQUIRED',
        release,
      });
      return;
    }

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
