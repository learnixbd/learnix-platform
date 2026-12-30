import dotenv from 'dotenv';
import path from 'path';

dotenv.config();

export const env = {
  nodeEnv: process.env.NODE_ENV || 'development',
  port: Number(process.env.PORT || 4000),
  clientUrl: process.env.CLIENT_URL || 'http://localhost:5173',

  jwtAccessSecret: process.env.JWT_ACCESS_SECRET || 'learnix_dev_access_secret_change_in_prod',
  jwtRefreshSecret: process.env.JWT_REFRESH_SECRET || 'learnix_dev_refresh_secret_change_in_prod',
  sessionEncryptionSecret:
    process.env.SESSION_ENCRYPTION_SECRET ||
    process.env.JWT_ACCESS_SECRET ||
    'learnix_dev_e2e_session_enc_secret_change_in_prod',
  jwtAccessExpiresIn: process.env.JWT_ACCESS_EXPIRES_IN || '12h',
  jwtRefreshExpiresDays: Number(process.env.JWT_REFRESH_EXPIRES_DAYS || 30),
  deviceBindingTtlDays: Number(process.env.DEVICE_BINDING_TTL_DAYS || 30),
  dpopMaxSkewMs: Number(process.env.DPOP_MAX_SKEW_MS || 300_000),

  videoSigningSecret: process.env.VIDEO_SIGNING_SECRET || 'learnix_video_hmac_secret',
  offlineLicenseSecret:
    process.env.OFFLINE_LICENSE_SECRET ||
    '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
  signedUrlTtlSeconds: Number(process.env.SIGNED_URL_TTL_SECONDS || 900),
  offlineLicenseTtlDays: Number(process.env.OFFLINE_LICENSE_TTL_DAYS || 14),

  r2: {
    accountId: process.env.R2_ACCOUNT_ID || '',
    accessKeyId: process.env.R2_ACCESS_KEY_ID || '',
    secretAccessKey: process.env.R2_SECRET_ACCESS_KEY || '',
    bucketName: process.env.R2_BUCKET_NAME || 'learnix-private-media',
    publicAssetsUrl: process.env.R2_PUBLIC_ASSETS_URL || '',
    // Hard safe cap below Cloudflare R2's 10 GB free-tier limit (default: 9.5 GiB = 10,200,547,328 bytes)
    maxStorageBytes: Number(process.env.R2_MAX_STORAGE_BYTES || Math.floor(9.5 * 1024 * 1024 * 1024)),
  },

  r2Overflow: {
    accountId: process.env.R2_2_ACCOUNT_ID || '',
    accessKeyId: process.env.R2_2_ACCESS_KEY_ID || '',
    secretAccessKey: process.env.R2_2_SECRET_ACCESS_KEY || '',
    bucketName: process.env.R2_2_BUCKET_NAME || 'learnix-private-media-2',
    maxStorageBytes: Number(process.env.R2_2_MAX_STORAGE_BYTES || Math.floor(9.5 * 1024 * 1024 * 1024)),
  },

  r2Overflow3: {
    accountId: process.env.R2_3_ACCOUNT_ID || '',
    accessKeyId: process.env.R2_3_ACCESS_KEY_ID || '',
    secretAccessKey: process.env.R2_3_SECRET_ACCESS_KEY || '',
    bucketName: process.env.R2_3_BUCKET_NAME || 'learnix-private-media-3',
    maxStorageBytes: Number(process.env.R2_3_MAX_STORAGE_BYTES || Math.floor(9.5 * 1024 * 1024 * 1024)),
  },

  r2Overflow4: {
    accountId: process.env.R2_4_ACCOUNT_ID || '',
    accessKeyId: process.env.R2_4_ACCESS_KEY_ID || '',
    secretAccessKey: process.env.R2_4_SECRET_ACCESS_KEY || '',
    bucketName: process.env.R2_4_BUCKET_NAME || 'learnix-private-media-4',
    maxStorageBytes: Number(process.env.R2_4_MAX_STORAGE_BYTES || Math.floor(9.5 * 1024 * 1024 * 1024)),
  },

  r2Overflow5: {
    accountId: process.env.R2_5_ACCOUNT_ID || '',
    accessKeyId: process.env.R2_5_ACCESS_KEY_ID || '',
    secretAccessKey: process.env.R2_5_SECRET_ACCESS_KEY || '',
    bucketName: process.env.R2_5_BUCKET_NAME || 'learnix-private-media-5',
    maxStorageBytes: Number(process.env.R2_5_MAX_STORAGE_BYTES || Math.floor(9.5 * 1024 * 1024 * 1024)),
  },

  r2Overflow6: {
    accountId: process.env.R2_6_ACCOUNT_ID || '',
    accessKeyId: process.env.R2_6_ACCESS_KEY_ID || '',
    secretAccessKey: process.env.R2_6_SECRET_ACCESS_KEY || '',
    bucketName: process.env.R2_6_BUCKET_NAME || 'learnix-private-media-6',
    maxStorageBytes: Number(process.env.R2_6_MAX_STORAGE_BYTES || Math.floor(9.5 * 1024 * 1024 * 1024)),
  },

  r2Overflow7: {
    accountId: process.env.R2_7_ACCOUNT_ID || '',
    accessKeyId: process.env.R2_7_ACCESS_KEY_ID || '',
    secretAccessKey: process.env.R2_7_SECRET_ACCESS_KEY || '',
    bucketName: process.env.R2_7_BUCKET_NAME || 'learnix-private-media-7',
    maxStorageBytes: Number(process.env.R2_7_MAX_STORAGE_BYTES || Math.floor(9.5 * 1024 * 1024 * 1024)),
  },

  cdn: {
    // Custom Cloudflare domain bound to learnix-cdn-edge Worker (NEVER r2.dev)
    streamDomain: (process.env.CDN_STREAM_DOMAIN || '').replace(/^https?:\/\//, '').replace(/\/+$/, ''),
    signingSecret: process.env.CDN_SIGNING_SECRET || process.env.VIDEO_SIGNING_SECRET || '',
    tokenTtlSeconds: Number(process.env.CDN_TOKEN_TTL_SECONDS || 3600),
  },

  localStorageFallback: (process.env.LOCAL_STORAGE_FALLBACK || 'true').toLowerCase() === 'true',
  localStorageDir: path.resolve(process.cwd(), process.env.LOCAL_STORAGE_DIR || './storage'),

  drmLicenseServerUrl: process.env.DRM_LICENSE_SERVER_URL || '',
  drmApiKey: process.env.DRM_API_KEY || '',

  googleWebClientId: process.env.GOOGLE_WEB_CLIENT_ID || '',
  googleAndroidClientId: process.env.GOOGLE_ANDROID_CLIENT_ID || '',
  googleClientIds: [
    ...(process.env.GOOGLE_WEB_CLIENT_ID ? [process.env.GOOGLE_WEB_CLIENT_ID] : []),
    ...(process.env.GOOGLE_ANDROID_CLIENT_ID ? [process.env.GOOGLE_ANDROID_CLIENT_ID] : []),
    ...(process.env.GOOGLE_CLIENT_IDS
      ? process.env.GOOGLE_CLIENT_IDS.split(',').map((s) => s.trim()).filter(Boolean)
      : []),
  ],

  adminEmail: process.env.ADMIN_EMAIL || '',
  adminPassword: process.env.ADMIN_PASSWORD || '',
  adminName: process.env.ADMIN_NAME || 'Learnix Administrator',

  // Secret API key exclusively for automated video upload & server release sync
  videoUploadApiSecret: process.env.VIDEO_UPLOAD_API_SECRET || '',

  // Dedicated Isolated Pro PDF Server (Zero-Leak High-Concurrency Remote Engine)
  pdfEngineUrl: (process.env.PDF_ENGINE_URL || '').trim().replace(/\/+$/, ''),
  pdfEngineSecret: (process.env.PDF_ENGINE_SECRET || '').trim(),
};

export const isRemotePdfEngineConfigured = Boolean(
  env.pdfEngineUrl && /^https?:\/\//i.test(env.pdfEngineUrl) && env.pdfEngineSecret.length >= 16
);

export const isR2Configured = Boolean(
  env.r2.accountId && env.r2.accessKeyId && env.r2.secretAccessKey && env.r2.bucketName
);

export const isR2OverflowConfigured = Boolean(
  env.r2Overflow.accountId &&
    env.r2Overflow.accessKeyId &&
    env.r2Overflow.secretAccessKey &&
    env.r2Overflow.bucketName
);

export const isR2Overflow3Configured = Boolean(
  env.r2Overflow3.accountId &&
    env.r2Overflow3.accessKeyId &&
    env.r2Overflow3.secretAccessKey &&
    env.r2Overflow3.bucketName
);

export const isR2Overflow4Configured = Boolean(
  env.r2Overflow4.accountId &&
    env.r2Overflow4.accessKeyId &&
    env.r2Overflow4.secretAccessKey &&
    env.r2Overflow4.bucketName
);

export const isR2Overflow5Configured = Boolean(
  env.r2Overflow5.accountId &&
    env.r2Overflow5.accessKeyId &&
    env.r2Overflow5.secretAccessKey &&
    env.r2Overflow5.bucketName
);

export const isR2Overflow6Configured = Boolean(
  env.r2Overflow6.accountId &&
    env.r2Overflow6.accessKeyId &&
    env.r2Overflow6.secretAccessKey &&
    env.r2Overflow6.bucketName
);

export const isR2Overflow7Configured = Boolean(
  env.r2Overflow7.accountId &&
    env.r2Overflow7.accessKeyId &&
    env.r2Overflow7.secretAccessKey &&
    env.r2Overflow7.bucketName
);

export const isCdnEdgeConfigured = Boolean(
  env.cdn.streamDomain &&
    !env.cdn.streamDomain.toLowerCase().endsWith('.r2.dev') &&
    env.cdn.signingSecret
);
