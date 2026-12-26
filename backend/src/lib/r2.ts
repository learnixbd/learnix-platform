import {
  S3Client,
  PutObjectCommand,
  GetObjectCommand,
  DeleteObjectCommand,
  CreateMultipartUploadCommand,
  UploadPartCommand,
  CompleteMultipartUploadCommand,
  AbortMultipartUploadCommand,
  HeadObjectCommand,
  ListObjectsV2Command,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import fs from 'fs';
import path from 'path';
import {
  env,
  isR2Configured,
  isR2OverflowConfigured,
  isR2Overflow3Configured,
  isR2Overflow4Configured,
  isR2Overflow5Configured,
  isR2Overflow6Configured,
  isR2Overflow7Configured,
} from '../config/env';
import { resolveMediaCacheControl, resolveMediaContentType } from './hlsCdn';

export type R2PoolId =
  | 'primary'
  | 'overflow'
  | 'overflow3'
  | 'overflow4'
  | 'overflow5'
  | 'overflow6'
  | 'overflow7';

export const OVERFLOW_KEY_PREFIX = 'r2p2::';
export const OVERFLOW3_KEY_PREFIX = 'r2p3::';
export const OVERFLOW4_KEY_PREFIX = 'r2p4::';
export const OVERFLOW5_KEY_PREFIX = 'r2p5::';
export const OVERFLOW6_KEY_PREFIX = 'r2p6::';
export const OVERFLOW7_KEY_PREFIX = 'r2p7::';

let primaryClient: S3Client | null = null;
let overflowClient: S3Client | null = null;
let overflow3Client: S3Client | null = null;
let overflow4Client: S3Client | null = null;
let overflow5Client: S3Client | null = null;
let overflow6Client: S3Client | null = null;
let overflow7Client: S3Client | null = null;

export function isSecondaryPoolKey(objectKey: string): boolean {
  return (
    objectKey.startsWith(OVERFLOW_KEY_PREFIX) ||
    objectKey.startsWith(OVERFLOW3_KEY_PREFIX) ||
    objectKey.startsWith(OVERFLOW4_KEY_PREFIX) ||
    objectKey.startsWith(OVERFLOW5_KEY_PREFIX) ||
    objectKey.startsWith(OVERFLOW6_KEY_PREFIX) ||
    objectKey.startsWith(OVERFLOW7_KEY_PREFIX)
  );
}

export function stripPoolPrefix(objectKey: string): { prefix: string; rawKey: string } {
  if (objectKey.startsWith(OVERFLOW7_KEY_PREFIX)) {
    return { prefix: OVERFLOW7_KEY_PREFIX, rawKey: objectKey.slice(OVERFLOW7_KEY_PREFIX.length) };
  }
  if (objectKey.startsWith(OVERFLOW6_KEY_PREFIX)) {
    return { prefix: OVERFLOW6_KEY_PREFIX, rawKey: objectKey.slice(OVERFLOW6_KEY_PREFIX.length) };
  }
  if (objectKey.startsWith(OVERFLOW5_KEY_PREFIX)) {
    return { prefix: OVERFLOW5_KEY_PREFIX, rawKey: objectKey.slice(OVERFLOW5_KEY_PREFIX.length) };
  }
  if (objectKey.startsWith(OVERFLOW4_KEY_PREFIX)) {
    return { prefix: OVERFLOW4_KEY_PREFIX, rawKey: objectKey.slice(OVERFLOW4_KEY_PREFIX.length) };
  }
  if (objectKey.startsWith(OVERFLOW3_KEY_PREFIX)) {
    return { prefix: OVERFLOW3_KEY_PREFIX, rawKey: objectKey.slice(OVERFLOW3_KEY_PREFIX.length) };
  }
  if (objectKey.startsWith(OVERFLOW_KEY_PREFIX)) {
    return { prefix: OVERFLOW_KEY_PREFIX, rawKey: objectKey.slice(OVERFLOW_KEY_PREFIX.length) };
  }
  return { prefix: '', rawKey: objectKey };
}

export function getBucketNameForPool(poolId: R2PoolId): string {
  if (poolId === 'overflow7') return env.r2Overflow7.bucketName;
  if (poolId === 'overflow6') return env.r2Overflow6.bucketName;
  if (poolId === 'overflow5') return env.r2Overflow5.bucketName;
  if (poolId === 'overflow4') return env.r2Overflow4.bucketName;
  if (poolId === 'overflow3') return env.r2Overflow3.bucketName;
  if (poolId === 'overflow') return env.r2Overflow.bucketName;
  return env.r2.bucketName;
}

export function getR2Client(poolId: R2PoolId = 'primary'): S3Client | null {
  if (poolId === 'overflow7') {
    if (!isR2Overflow7Configured) return null;
    if (!overflow7Client) {
      overflow7Client = new S3Client({
        region: 'auto',
        endpoint: `https://${env.r2Overflow7.accountId}.r2.cloudflarestorage.com`,
        credentials: {
          accessKeyId: env.r2Overflow7.accessKeyId,
          secretAccessKey: env.r2Overflow7.secretAccessKey,
        },
      });
    }
    return overflow7Client;
  }

  if (poolId === 'overflow6') {
    if (!isR2Overflow6Configured) return null;
    if (!overflow6Client) {
      overflow6Client = new S3Client({
        region: 'auto',
        endpoint: `https://${env.r2Overflow6.accountId}.r2.cloudflarestorage.com`,
        credentials: {
          accessKeyId: env.r2Overflow6.accessKeyId,
          secretAccessKey: env.r2Overflow6.secretAccessKey,
        },
      });
    }
    return overflow6Client;
  }

  if (poolId === 'overflow5') {
    if (!isR2Overflow5Configured) return null;
    if (!overflow5Client) {
      overflow5Client = new S3Client({
        region: 'auto',
        endpoint: `https://${env.r2Overflow5.accountId}.r2.cloudflarestorage.com`,
        credentials: {
          accessKeyId: env.r2Overflow5.accessKeyId,
          secretAccessKey: env.r2Overflow5.secretAccessKey,
        },
      });
    }
    return overflow5Client;
  }

  if (poolId === 'overflow4') {
    if (!isR2Overflow4Configured) return null;
    if (!overflow4Client) {
      overflow4Client = new S3Client({
        region: 'auto',
        endpoint: `https://${env.r2Overflow4.accountId}.r2.cloudflarestorage.com`,
        credentials: {
          accessKeyId: env.r2Overflow4.accessKeyId,
          secretAccessKey: env.r2Overflow4.secretAccessKey,
        },
      });
    }
    return overflow4Client;
  }

  if (poolId === 'overflow3') {
    if (!isR2Overflow3Configured) return null;
    if (!overflow3Client) {
      overflow3Client = new S3Client({
        region: 'auto',
        endpoint: `https://${env.r2Overflow3.accountId}.r2.cloudflarestorage.com`,
        credentials: {
          accessKeyId: env.r2Overflow3.accessKeyId,
          secretAccessKey: env.r2Overflow3.secretAccessKey,
        },
      });
    }
    return overflow3Client;
  }

  if (poolId === 'overflow') {
    if (!isR2OverflowConfigured) return null;
    if (!overflowClient) {
      overflowClient = new S3Client({
        region: 'auto',
        endpoint: `https://${env.r2Overflow.accountId}.r2.cloudflarestorage.com`,
        credentials: {
          accessKeyId: env.r2Overflow.accessKeyId,
          secretAccessKey: env.r2Overflow.secretAccessKey,
        },
      });
    }
    return overflowClient;
  }

  if (!isR2Configured) return null;
  if (!primaryClient) {
    primaryClient = new S3Client({
      region: 'auto',
      endpoint: `https://${env.r2.accountId}.r2.cloudflarestorage.com`,
      credentials: {
        accessKeyId: env.r2.accessKeyId,
        secretAccessKey: env.r2.secretAccessKey,
      },
    });
  }
  return primaryClient;
}

export function encodePoolObjectKey(poolId: R2PoolId, rawKey: string): string {
  const { rawKey: clean } = stripPoolPrefix(rawKey);
  if (poolId === 'overflow7') return `${OVERFLOW7_KEY_PREFIX}${clean}`;
  if (poolId === 'overflow6') return `${OVERFLOW6_KEY_PREFIX}${clean}`;
  if (poolId === 'overflow5') return `${OVERFLOW5_KEY_PREFIX}${clean}`;
  if (poolId === 'overflow4') return `${OVERFLOW4_KEY_PREFIX}${clean}`;
  if (poolId === 'overflow3') return `${OVERFLOW3_KEY_PREFIX}${clean}`;
  if (poolId === 'overflow') return `${OVERFLOW_KEY_PREFIX}${clean}`;
  return clean;
}

export function resolveR2Target(objectKey: string): {
  poolId: R2PoolId;
  client: S3Client | null;
  bucketName: string;
  rawKey: string;
} {
  if (objectKey.startsWith(OVERFLOW7_KEY_PREFIX)) {
    return {
      poolId: 'overflow7',
      client: getR2Client('overflow7'),
      bucketName: env.r2Overflow7.bucketName,
      rawKey: objectKey.slice(OVERFLOW7_KEY_PREFIX.length),
    };
  }
  if (objectKey.startsWith(OVERFLOW6_KEY_PREFIX)) {
    return {
      poolId: 'overflow6',
      client: getR2Client('overflow6'),
      bucketName: env.r2Overflow6.bucketName,
      rawKey: objectKey.slice(OVERFLOW6_KEY_PREFIX.length),
    };
  }
  if (objectKey.startsWith(OVERFLOW5_KEY_PREFIX)) {
    return {
      poolId: 'overflow5',
      client: getR2Client('overflow5'),
      bucketName: env.r2Overflow5.bucketName,
      rawKey: objectKey.slice(OVERFLOW5_KEY_PREFIX.length),
    };
  }
  if (objectKey.startsWith(OVERFLOW4_KEY_PREFIX)) {
    return {
      poolId: 'overflow4',
      client: getR2Client('overflow4'),
      bucketName: env.r2Overflow4.bucketName,
      rawKey: objectKey.slice(OVERFLOW4_KEY_PREFIX.length),
    };
  }
  if (objectKey.startsWith(OVERFLOW3_KEY_PREFIX)) {
    return {
      poolId: 'overflow3',
      client: getR2Client('overflow3'),
      bucketName: env.r2Overflow3.bucketName,
      rawKey: objectKey.slice(OVERFLOW3_KEY_PREFIX.length),
    };
  }
  if (objectKey.startsWith(OVERFLOW_KEY_PREFIX)) {
    return {
      poolId: 'overflow',
      client: getR2Client('overflow'),
      bucketName: env.r2Overflow.bucketName,
      rawKey: objectKey.slice(OVERFLOW_KEY_PREFIX.length),
    };
  }
  return {
    poolId: 'primary',
    client: getR2Client('primary'),
    bucketName: env.r2.bucketName,
    rawKey: objectKey,
  };
}

export function ensureLocalStorageDir(subPath = ''): string {
  const full = path.join(env.localStorageDir, subPath);
  fs.mkdirSync(full, { recursive: true });
  return full;
}

export interface BucketUsageItem {
  poolId: R2PoolId;
  label: string;
  provider: 'R2' | 'LOCAL';
  bucketName: string;
  usedBytes: number;
  limitBytes: number;
  remainingBytes: number;
  usedGb: number;
  limitGb: number;
  remainingGb: number;
  usedPercent: number;
  objectCount: number;
  isFull: boolean;
  isActiveTarget: boolean;
}

export interface StorageUsageSummary {
  provider: 'R2' | 'LOCAL';
  bucketName: string;
  activePoolId: R2PoolId;
  usedBytes: number;
  limitBytes: number;
  remainingBytes: number;
  usedGb: number;
  limitGb: number;
  remainingGb: number;
  usedPercent: number;
  objectCount: number;
  maxSingleFileRemainingBytes: number;
  buckets: BucketUsageItem[];
}

let cachedUsage: { data: StorageUsageSummary; expiresAt: number } | null = null;

export function invalidateStorageUsageCache(): void {
  cachedUsage = null;
}

/**
 * Incrementally adjusts the cached pool usage in 0ms after small writes/deletes
 * so consecutive small uploads (Creator photos, Teacher avatars, Thumbnails) don't
 * re-list thousands of R2 objects on every single file.
 */
export function recordPoolBytesDelta(poolId: R2PoolId, deltaBytes: number, deltaObjects = 1): void {
  if (!cachedUsage) return;
  const summary = cachedUsage.data;
  const bucket = summary.buckets.find((b) => b.poolId === poolId);
  if (!bucket) return;

  bucket.usedBytes = Math.max(0, bucket.usedBytes + deltaBytes);
  bucket.remainingBytes = Math.max(0, bucket.limitBytes - bucket.usedBytes);
  bucket.usedGb = toGb(bucket.usedBytes);
  bucket.remainingGb = toGb(bucket.remainingBytes);
  bucket.usedPercent =
    bucket.limitBytes > 0
      ? Number(Math.min(100, (bucket.usedBytes / bucket.limitBytes) * 100).toFixed(2))
      : 0;
  bucket.objectCount = Math.max(0, bucket.objectCount + deltaObjects);
  bucket.isFull = bucket.remainingBytes <= 0;

  for (const b of summary.buckets) b.isActiveTarget = false;
  const activeBucket = summary.buckets.find((b) => !b.isFull) || summary.buckets[summary.buckets.length - 1];
  if (activeBucket) {
    activeBucket.isActiveTarget = true;
    summary.bucketName = activeBucket.bucketName;
    summary.activePoolId = activeBucket.poolId;
  }

  summary.usedBytes = summary.buckets.reduce((acc, b) => acc + b.usedBytes, 0);
  summary.remainingBytes = summary.buckets.reduce((acc, b) => acc + b.remainingBytes, 0);
  summary.usedGb = toGb(summary.usedBytes);
  summary.remainingGb = toGb(summary.remainingBytes);
  summary.usedPercent =
    summary.limitBytes > 0
      ? Number(Math.min(100, (summary.usedBytes / summary.limitBytes) * 100).toFixed(2))
      : 0;
  summary.objectCount = summary.buckets.reduce((acc, b) => acc + b.objectCount, 0);
  summary.maxSingleFileRemainingBytes = summary.buckets.reduce(
    (max, b) => Math.max(max, b.remainingBytes),
    0
  );
}

function walkLocalDirBytes(dirPath: string): { bytes: number; count: number } {
  if (!fs.existsSync(dirPath)) return { bytes: 0, count: 0 };
  let bytes = 0;
  let count = 0;
  for (const entry of fs.readdirSync(dirPath, { withFileTypes: true })) {
    const full = path.join(dirPath, entry.name);
    if (entry.isDirectory()) {
      const sub = walkLocalDirBytes(full);
      bytes += sub.bytes;
      count += sub.count;
    } else if (entry.isFile()) {
      bytes += fs.statSync(full).size;
      count += 1;
    }
  }
  return { bytes, count };
}

async function measureR2Bucket(
  client: S3Client,
  bucketName: string
): Promise<{ bytes: number; count: number }> {
  let bytes = 0;
  let count = 0;
  let continuationToken: string | undefined;
  do {
    const res = await client.send(
      new ListObjectsV2Command({
        Bucket: bucketName,
        ContinuationToken: continuationToken,
      })
    );
    for (const obj of res.Contents || []) {
      bytes += Number(obj.Size || 0);
      count += 1;
    }
    continuationToken = res.IsTruncated ? res.NextContinuationToken : undefined;
  } while (continuationToken);
  return { bytes, count };
}

const toGb = (b: number) => Number((b / (1024 * 1024 * 1024)).toFixed(3));

/**
 * Calculates total storage usage across all configured storage pools in parallel while
 * strictly preserving deterministic first-to-last pool scan order (Pool 1 -> Pool 7).
 */
export async function getStorageUsage(forceRefresh = false): Promise<StorageUsageSummary> {
  const now = Date.now();
  if (!forceRefresh && cachedUsage && cachedUsage.expiresAt > now) {
    return cachedUsage.data;
  }

  const orderedPoolSpecs: Array<{
    poolId: R2PoolId;
    label: string;
    client: S3Client | null;
    bucketName: string;
    limitBytes: number;
    allowLocalFallback?: boolean;
  }> = [
    {
      poolId: 'primary',
      label: 'Primary R2 (Account 1)',
      client: getR2Client('primary'),
      bucketName: env.r2.bucketName,
      limitBytes: env.r2.maxStorageBytes,
      allowLocalFallback: true,
    },
    {
      poolId: 'overflow',
      label: 'Overflow R2 (Account 2)',
      client: getR2Client('overflow'),
      bucketName: env.r2Overflow.bucketName,
      limitBytes: env.r2Overflow.maxStorageBytes,
    },
    {
      poolId: 'overflow3',
      label: 'Overflow R2 (Account 3)',
      client: getR2Client('overflow3'),
      bucketName: env.r2Overflow3.bucketName,
      limitBytes: env.r2Overflow3.maxStorageBytes,
    },
    {
      poolId: 'overflow4',
      label: 'Overflow R2 (Account 4)',
      client: getR2Client('overflow4'),
      bucketName: env.r2Overflow4.bucketName,
      limitBytes: env.r2Overflow4.maxStorageBytes,
    },
    {
      poolId: 'overflow5',
      label: 'Overflow R2 (Account 5)',
      client: getR2Client('overflow5'),
      bucketName: env.r2Overflow5.bucketName,
      limitBytes: env.r2Overflow5.maxStorageBytes,
    },
    {
      poolId: 'overflow6',
      label: 'Overflow R2 (Account 6)',
      client: getR2Client('overflow6'),
      bucketName: env.r2Overflow6.bucketName,
      limitBytes: env.r2Overflow6.maxStorageBytes,
    },
    {
      poolId: 'overflow7',
      label: 'Overflow R2 (Account 7)',
      client: getR2Client('overflow7'),
      bucketName: env.r2Overflow7.bucketName,
      limitBytes: env.r2Overflow7.maxStorageBytes,
    },
  ];

  const primary = orderedPoolSpecs[0].client;

  const measured = await Promise.all(
    orderedPoolSpecs.map(async (spec): Promise<BucketUsageItem | null> => {
      if (spec.client) {
        try {
          const stats = await measureR2Bucket(spec.client, spec.bucketName);
          const remainingBytes = Math.max(0, spec.limitBytes - stats.bytes);
          return {
            poolId: spec.poolId,
            label: spec.label,
            provider: 'R2',
            bucketName: spec.bucketName,
            usedBytes: stats.bytes,
            limitBytes: spec.limitBytes,
            remainingBytes,
            usedGb: toGb(stats.bytes),
            limitGb: toGb(spec.limitBytes),
            remainingGb: toGb(remainingBytes),
            usedPercent:
              spec.limitBytes > 0
                ? Number(Math.min(100, (stats.bytes / spec.limitBytes) * 100).toFixed(2))
                : 0,
            objectCount: stats.count,
            isFull: remainingBytes <= 0,
            isActiveTarget: false,
          };
        } catch (err) {
          console.warn(`[Storage] Pool ${spec.poolId} scan warning:`, err);
          return {
            poolId: spec.poolId,
            label: spec.label,
            provider: 'R2',
            bucketName: spec.bucketName,
            usedBytes: spec.limitBytes,
            limitBytes: spec.limitBytes,
            remainingBytes: 0,
            usedGb: toGb(spec.limitBytes),
            limitGb: toGb(spec.limitBytes),
            remainingGb: 0,
            usedPercent: 100,
            objectCount: 0,
            isFull: true,
            isActiveTarget: false,
          };
        }
      }

      if (spec.allowLocalFallback) {
        const local = walkLocalDirBytes(env.localStorageDir);
        const remainingBytes = Math.max(0, spec.limitBytes - local.bytes);
        return {
          poolId: 'primary',
          label: 'Local Storage Fallback',
          provider: 'LOCAL',
          bucketName: spec.bucketName,
          usedBytes: local.bytes,
          limitBytes: spec.limitBytes,
          remainingBytes,
          usedGb: toGb(local.bytes),
          limitGb: toGb(spec.limitBytes),
          remainingGb: toGb(remainingBytes),
          usedPercent:
            spec.limitBytes > 0
              ? Number(Math.min(100, (local.bytes / spec.limitBytes) * 100).toFixed(2))
              : 0,
          objectCount: local.count,
          isFull: remainingBytes <= 0,
          isActiveTarget: false,
        };
      }

      return null;
    })
  );

  const buckets = measured.filter((b): b is BucketUsageItem => b !== null);

  // Pick default active target: scan strictly from Storage 1 onward for first non-full pool
  const activeBucket = buckets.find((b) => !b.isFull) || buckets[buckets.length - 1];
  activeBucket.isActiveTarget = true;

  const totalUsedBytes = buckets.reduce((acc, b) => acc + b.usedBytes, 0);
  const totalLimitBytes = buckets.reduce((acc, b) => acc + b.limitBytes, 0);
  const totalRemainingBytes = buckets.reduce((acc, b) => acc + b.remainingBytes, 0);
  const totalObjects = buckets.reduce((acc, b) => acc + b.objectCount, 0);
  const maxSingleFileRemainingBytes = buckets.reduce((max, b) => Math.max(max, b.remainingBytes), 0);

  const summary: StorageUsageSummary = {
    provider: primary ? 'R2' : 'LOCAL',
    bucketName: activeBucket.bucketName,
    activePoolId: activeBucket.poolId,
    usedBytes: totalUsedBytes,
    limitBytes: totalLimitBytes,
    remainingBytes: totalRemainingBytes,
    usedGb: toGb(totalUsedBytes),
    limitGb: toGb(totalLimitBytes),
    remainingGb: toGb(totalRemainingBytes),
    usedPercent:
      totalLimitBytes > 0
        ? Number(Math.min(100, (totalUsedBytes / totalLimitBytes) * 100).toFixed(2))
        : 0,
    objectCount: totalObjects,
    maxSingleFileRemainingBytes,
    buckets,
  };

  cachedUsage = { data: summary, expiresAt: now + 45_000 };
  return summary;
}

export class StorageQuotaExceededError extends Error {
  status = 413;
  usage: StorageUsageSummary;
  constructor(message: string, usage: StorageUsageSummary) {
    super(message);
    this.name = 'StorageQuotaExceededError';
    this.usage = usage;
  }
}

/**
 * Selects the first storage pool (scanning strictly from Storage 1 -> Storage 7) that can safely fit
 * `incomingFileSizeBytes`. For small files (< 25 MB), reuses fresh cached scan metrics when available
 * so small assets enter the first available storage pool with zero extra delay.
 */
export async function selectUploadPool(
  incomingFileSizeBytes: number
): Promise<{ poolId: R2PoolId; bucketName: string; usage: StorageUsageSummary }> {
  const incoming = Math.max(0, Math.floor(incomingFileSizeBytes || 0));
  const isSmallPayload = incoming <= 25 * 1024 * 1024;
  const usage = await getStorageUsage(!isSmallPayload);

  for (const b of usage.buckets) {
    if (b.usedBytes + incoming <= b.limitBytes) {
      return { poolId: b.poolId, bucketName: b.bucketName, usage };
    }
  }

  // If cached usage showed full on small payload, force one fresh scan across all pools before rejecting
  if (isSmallPayload) {
    const freshUsage = await getStorageUsage(true);
    for (const b of freshUsage.buckets) {
      if (b.usedBytes + incoming <= b.limitBytes) {
        return { poolId: b.poolId, bucketName: b.bucketName, usage: freshUsage };
      }
    }
  }

  const incomingGb = (incoming / (1024 * 1024 * 1024)).toFixed(2);
  const breakdown = usage.buckets
    .map((b) => `${b.label}: ${b.usedGb.toFixed(2)}/${b.limitGb.toFixed(2)} GB`)
    .join(' | ');
  throw new StorageQuotaExceededError(
    `Storage capacity reached. File (${incomingGb} GB) cannot fit in any configured storage pool (${breakdown}).`,
    usage
  );
}

export async function assertWithinSafeStorageQuota(incomingFileSizeBytes: number): Promise<StorageUsageSummary> {
  const { usage } = await selectUploadPool(incomingFileSizeBytes);
  return usage;
}

/**
 * Generates a short-lived presigned PUT URL for direct Admin uploads to private Cloudflare R2
 * (supports both Primary and Overflow buckets via encoded objectKey).
 */
export async function createPresignedUploadUrl(
  objectKey: string,
  contentType: string,
  expiresIn = 900,
  cacheControl?: string,
  expectedFileSizeBytes?: number
): Promise<{
  provider: 'R2' | 'LOCAL';
  poolId: R2PoolId;
  bucketName: string;
  uploadUrl: string;
  objectKey: string;
  contentType: string;
  cacheControl: string;
  expiresIn: number;
}> {
  const target = resolveR2Target(objectKey);
  const resolvedContentType = resolveMediaContentType(target.rawKey, contentType);
  const resolvedCacheControl = cacheControl || resolveMediaCacheControl(target.rawKey);

  if (target.client) {
    const command = new PutObjectCommand({
      Bucket: target.bucketName,
      Key: target.rawKey,
      ContentType: resolvedContentType,
      CacheControl: resolvedCacheControl,
      ...(expectedFileSizeBytes && expectedFileSizeBytes > 0
        ? { ContentLength: expectedFileSizeBytes }
        : {}),
    });
    const uploadUrl = await getSignedUrl(target.client, command, { expiresIn });
    return {
      provider: 'R2',
      poolId: target.poolId,
      bucketName: target.bucketName,
      uploadUrl,
      objectKey,
      contentType: resolvedContentType,
      cacheControl: resolvedCacheControl,
      expiresIn,
    };
  }

  return {
    provider: 'LOCAL',
    poolId: 'primary',
    bucketName: env.r2.bucketName,
    uploadUrl: `/api/admin/uploads/local-put?key=${encodeURIComponent(target.rawKey)}`,
    objectKey: target.rawKey,
    contentType: resolvedContentType,
    cacheControl: resolvedCacheControl,
    expiresIn,
  };
}

/**
 * Initiates a Cloudflare R2 Multipart Upload on the routed pool bucket.
 */
export async function initiateMultipartUpload(objectKey: string, contentType: string) {
  const target = resolveR2Target(objectKey);
  const resolvedContentType = resolveMediaContentType(target.rawKey, contentType);
  const resolvedCacheControl = resolveMediaCacheControl(target.rawKey);

  if (!target.client) {
    return {
      provider: 'LOCAL' as const,
      poolId: 'primary' as R2PoolId,
      bucketName: env.r2.bucketName,
      uploadId: `local-${Date.now()}`,
      objectKey: target.rawKey,
    };
  }

  const command = new CreateMultipartUploadCommand({
    Bucket: target.bucketName,
    Key: target.rawKey,
    ContentType: resolvedContentType,
    CacheControl: resolvedCacheControl,
  });
  const res = await target.client.send(command);
  return {
    provider: 'R2' as const,
    poolId: target.poolId,
    bucketName: target.bucketName,
    uploadId: res.UploadId || '',
    objectKey,
  };
}

export async function createMultipartPartUrl(
  objectKey: string,
  uploadId: string,
  partNumber: number,
  expiresIn = 900
) {
  const target = resolveR2Target(objectKey);
  if (!target.client) {
    return `/api/admin/uploads/local-put?key=${encodeURIComponent(target.rawKey)}&part=${partNumber}`;
  }

  const command = new UploadPartCommand({
    Bucket: target.bucketName,
    Key: target.rawKey,
    UploadId: uploadId,
    PartNumber: partNumber,
  });
  return getSignedUrl(target.client, command, { expiresIn });
}

export async function completeMultipartUpload(
  objectKey: string,
  uploadId: string,
  parts: Array<{ ETag: string; PartNumber: number }>
) {
  const target = resolveR2Target(objectKey);
  if (!target.client) return { location: `local://${target.rawKey}` };

  const command = new CompleteMultipartUploadCommand({
    Bucket: target.bucketName,
    Key: target.rawKey,
    UploadId: uploadId,
    MultipartUpload: { Parts: parts },
  });
  const res = await target.client.send(command);
  return { location: res.Location || `r2://${target.bucketName}/${target.rawKey}` };
}

export async function abortMultipartUpload(objectKey: string, uploadId: string) {
  const target = resolveR2Target(objectKey);
  if (!target.client) return;
  await target.client.send(
    new AbortMultipartUploadCommand({
      Bucket: target.bucketName,
      Key: target.rawKey,
      UploadId: uploadId,
    })
  );
}

/**
 * Generates a short-lived signed GET URL for private R2 video/asset playback.
 * Automatically routes to Primary or Overflow Cloudflare R2 account based on objectKey prefix.
 */
export async function createPresignedPlaybackUrl(
  objectKey: string,
  expiresIn = env.signedUrlTtlSeconds
): Promise<string | null> {
  const target = resolveR2Target(objectKey);
  if (!target.client) return null;

  const command = new GetObjectCommand({
    Bucket: target.bucketName,
    Key: target.rawKey,
  });
  return getSignedUrl(target.client, command, { expiresIn });
}

export async function verifyObjectExists(objectKey: string): Promise<{ exists: boolean; size: number }> {
  const target = resolveR2Target(objectKey);
  if (target.client) {
    try {
      const head = await target.client.send(
        new HeadObjectCommand({ Bucket: target.bucketName, Key: target.rawKey })
      );
      return { exists: true, size: Number(head.ContentLength || 0) };
    } catch {
      return { exists: false, size: 0 };
    }
  }

  const localPath = path.join(env.localStorageDir, target.rawKey);
  if (fs.existsSync(localPath)) {
    return { exists: true, size: fs.statSync(localPath).size };
  }
  return { exists: false, size: 0 };
}

/**
 * Generates a short-lived signed GET URL with forced attachment download headers
 * (used for serving official Learnix signed APK binaries directly from private R2).
 */
export async function createPresignedDownloadUrl(
  objectKey: string,
  downloadFilename: string,
  contentType = 'application/vnd.android.package-archive',
  expiresIn = 300
): Promise<string | null> {
  const target = resolveR2Target(objectKey);
  if (!target.client) return null;

  const safeFilename = downloadFilename.replace(/[^a-zA-Z0-9._-]/g, '_');
  const command = new GetObjectCommand({
    Bucket: target.bucketName,
    Key: target.rawKey,
    ResponseContentDisposition: `attachment; filename="${safeFilename}"`,
    ResponseContentType: contentType,
  });
  return getSignedUrl(target.client, command, { expiresIn });
}

/**
 * Finds the active APK binary in R2 (checking preferredKey first, then newest releases/*.apk).
 */
export async function findLatestApkObjectKey(preferredKey?: string): Promise<string | null> {
  if (preferredKey) {
    const check = await verifyObjectExists(preferredKey);
    if (check.exists && check.size > 0) {
      return preferredKey;
    }
  }

  const pools: R2PoolId[] = ['primary', 'overflow', 'overflow3', 'overflow4', 'overflow5', 'overflow6', 'overflow7'];
  let newest: { key: string; lastModified: number } | null = null;

  for (const poolId of pools) {
    const client = getR2Client(poolId);
    if (!client) continue;
    const bucketName = getBucketNameForPool(poolId);
    try {
      const res = await client.send(
        new ListObjectsV2Command({
          Bucket: bucketName,
          Prefix: 'releases/',
        })
      );
      for (const obj of res.Contents || []) {
        if (!obj.Key || !obj.Key.toLowerCase().endsWith('.apk')) continue;
        const ts = obj.LastModified ? obj.LastModified.getTime() : 0;
        if (!newest || ts >= newest.lastModified) {
          newest = {
            key: encodePoolObjectKey(poolId, obj.Key),
            lastModified: ts,
          };
        }
      }
    } catch {
      // Ignore pool listing error and continue checking other pools
    }
  }

  if (newest) return newest.key;

  // Local fallback check
  const localReleasesDir = path.join(env.localStorageDir, 'releases');
  if (fs.existsSync(localReleasesDir)) {
    const apks = fs
      .readdirSync(localReleasesDir)
      .filter((f) => f.toLowerCase().endsWith('.apk'))
      .map((f) => ({
        key: `releases/${f}`,
        mtime: fs.statSync(path.join(localReleasesDir, f)).mtimeMs,
      }))
      .sort((a, b) => b.mtime - a.mtime);
    if (apks.length > 0) return apks[0].key;
  }

  return null;
}

/**
 * Streams a local file (e.g. from Multer temp disk upload) or Buffer directly into the
 * selected Cloudflare R2 pool (with 9.5 GB free-tier auto-failover and local storage fallback).
 */
export async function uploadFileToStoragePool(params: {
  rawKey: string;
  localFilePath: string;
  fileSizeBytes: number;
  contentType: string;
  cacheControl?: string;
}): Promise<{
  provider: 'R2' | 'LOCAL';
  poolId: R2PoolId;
  bucketName: string;
  objectKey: string;
  fileSizeBytes: number;
  contentType: string;
}> {
  const { poolId } = await selectUploadPool(params.fileSizeBytes);
  const objectKey = encodePoolObjectKey(poolId, params.rawKey);
  const target = resolveR2Target(objectKey);
  const resolvedContentType = resolveMediaContentType(target.rawKey, params.contentType);
  const resolvedCacheControl = params.cacheControl || resolveMediaCacheControl(target.rawKey);

  if (target.client) {
    const MULTIPART_THRESHOLD = 100 * 1024 * 1024; // 100 MB (R2 single PutObject caps at 5 GB; multipart handles up to 9.5 GB+ safely)
    if (params.fileSizeBytes > MULTIPART_THRESHOLD) {
      const partSize = 64 * 1024 * 1024; // 64 MB per part (~150 parts max for 9.5 GB)
      const createRes = await target.client.send(
        new CreateMultipartUploadCommand({
          Bucket: target.bucketName,
          Key: target.rawKey,
          ContentType: resolvedContentType,
          CacheControl: resolvedCacheControl,
        })
      );
      const uploadId = createRes.UploadId;
      if (!uploadId) {
        throw new Error('Failed to initiate R2 multipart upload');
      }

      const completedParts: Array<{ ETag: string; PartNumber: number }> = [];
      try {
        let offset = 0;
        let partNumber = 1;
        while (offset < params.fileSizeBytes) {
          const end = Math.min(offset + partSize - 1, params.fileSizeBytes - 1);
          const chunkLen = end - offset + 1;

          let lastErr: unknown;
          let uploadedETag = '';
          for (let attempt = 1; attempt <= 3; attempt++) {
            try {
              const partStream = fs.createReadStream(params.localFilePath, { start: offset, end });
              const partRes = await target.client.send(
                new UploadPartCommand({
                  Bucket: target.bucketName,
                  Key: target.rawKey,
                  UploadId: uploadId,
                  PartNumber: partNumber,
                  Body: partStream,
                  ContentLength: chunkLen,
                })
              );
              uploadedETag = partRes.ETag || '';
              lastErr = null;
              break;
            } catch (err) {
              lastErr = err;
              if (attempt < 3) {
                await new Promise((r) => setTimeout(r, 800 * attempt));
              }
            }
          }
          if (lastErr) {
            throw lastErr;
          }

          completedParts.push({ ETag: uploadedETag, PartNumber: partNumber });
          offset = end + 1;
          partNumber += 1;
        }

        await target.client.send(
          new CompleteMultipartUploadCommand({
            Bucket: target.bucketName,
            Key: target.rawKey,
            UploadId: uploadId,
            MultipartUpload: { Parts: completedParts },
          })
        );
      } catch (err) {
        try {
          await target.client.send(
            new AbortMultipartUploadCommand({
              Bucket: target.bucketName,
              Key: target.rawKey,
              UploadId: uploadId,
            })
          );
        } catch {
          // ignore abort cleanup error
        }
        throw err;
      }
    } else {
      const stream = fs.createReadStream(params.localFilePath);
      await target.client.send(
        new PutObjectCommand({
          Bucket: target.bucketName,
          Key: target.rawKey,
          Body: stream,
          ContentLength: params.fileSizeBytes,
          ContentType: resolvedContentType,
          CacheControl: resolvedCacheControl,
        })
      );
    }

    invalidateStorageUsageCache();
    return {
      provider: 'R2',
      poolId: target.poolId,
      bucketName: target.bucketName,
      objectKey,
      fileSizeBytes: params.fileSizeBytes,
      contentType: resolvedContentType,
    };
  }

  const destPath = path.join(env.localStorageDir, target.rawKey);
  ensureLocalStorageDir(path.dirname(target.rawKey));
  fs.copyFileSync(params.localFilePath, destPath);
  invalidateStorageUsageCache();
  return {
    provider: 'LOCAL',
    poolId: 'primary',
    bucketName: env.r2.bucketName,
    objectKey: target.rawKey,
    fileSizeBytes: params.fileSizeBytes,
    contentType: resolvedContentType,
  };
}

/**
 * Scans storage pools strictly from Storage 1 (`primary`) -> Storage 7 (`overflow7`) and writes
 * small files or JSON payloads (Creator logos, Teacher profile photos, Thumbnails, Notes, Metadata)
 * into the VERY FIRST storage pool that has free space, automatically failing over to the next pool
 * if any pool is full or rejects the write.
 */
export async function uploadSmallDataFirstFit(params: {
  rawKey: string;
  buffer: Buffer;
  contentType: string;
  cacheControl?: string;
}): Promise<{
  provider: 'R2' | 'LOCAL';
  poolId: R2PoolId;
  poolIndex: number;
  bucketName: string;
  objectKey: string;
  fileSizeBytes: number;
  contentType: string;
}> {
  const cleanRawKey = stripPoolPrefix(params.rawKey).rawKey;
  const resolvedContentType = resolveMediaContentType(cleanRawKey, params.contentType);
  const resolvedCacheControl =
    params.cacheControl || 'public, max-age=31536000, s-maxage=31536000, immutable';
  const size = params.buffer.length;

  const usage = await getStorageUsage(false);
  let lastWriteErr: unknown = null;

  for (let idx = 0; idx < usage.buckets.length; idx++) {
    const b = usage.buckets[idx];
    if (b.usedBytes + size > b.limitBytes) {
      continue;
    }

    const objectKey = encodePoolObjectKey(b.poolId, cleanRawKey);
    const target = resolveR2Target(objectKey);

    if (target.client) {
      try {
        await target.client.send(
          new PutObjectCommand({
            Bucket: target.bucketName,
            Key: target.rawKey,
            Body: params.buffer,
            ContentLength: size,
            ContentType: resolvedContentType,
            CacheControl: resolvedCacheControl,
          })
        );
        recordPoolBytesDelta(b.poolId, size, 1);
        return {
          provider: 'R2',
          poolId: b.poolId,
          poolIndex: idx + 1,
          bucketName: target.bucketName,
          objectKey,
          fileSizeBytes: size,
          contentType: resolvedContentType,
        };
      } catch (err) {
        lastWriteErr = err;
        console.warn(
          `[Storage First-Fit] Pool #${idx + 1} (${b.poolId}) write failed, scanning next pool:`,
          err
        );
        continue;
      }
    } else if (b.provider === 'LOCAL') {
      const destPath = path.join(env.localStorageDir, target.rawKey);
      ensureLocalStorageDir(path.dirname(target.rawKey));
      fs.writeFileSync(destPath, params.buffer);
      recordPoolBytesDelta('primary', size, 1);
      return {
        provider: 'LOCAL',
        poolId: 'primary',
        poolIndex: 1,
        bucketName: env.r2.bucketName,
        objectKey: target.rawKey,
        fileSizeBytes: size,
        contentType: resolvedContentType,
      };
    }
  }

  if (lastWriteErr instanceof Error) {
    throw lastWriteErr;
  }
  throw new StorageQuotaExceededError(
    'All configured storage pools are full for this file.',
    usage
  );
}

/**
 * Serializes small structured JSON metadata (e.g. Creator & Teacher directory snapshots)
 * and writes it into the first available storage pool scanning from Storage 1 onward.
 */
export async function writeSmallJsonFirstFit(
  rawKey: string,
  payload: unknown,
  previousObjectKey?: string | null
): Promise<{ objectKey: string; poolId: R2PoolId; poolIndex: number; byteLength: number }> {
  const buf = Buffer.from(JSON.stringify(payload), 'utf8');
  const res = await uploadSmallDataFirstFit({
    rawKey,
    buffer: buf,
    contentType: 'application/json; charset=utf-8',
    cacheControl: 'private, max-age=60',
  });
  if (previousObjectKey && previousObjectKey !== res.objectKey) {
    await deleteStorageObject(previousObjectKey).catch(() => false);
  }
  return {
    objectKey: res.objectKey,
    poolId: res.poolId,
    poolIndex: res.poolIndex,
    byteLength: buf.length,
  };
}

/**
 * Uploads an in-memory Buffer directly to the selected Cloudflare R2 pool (zero temp disk usage).
 */
export async function uploadBufferToStoragePool(params: {
  rawKey: string;
  buffer: Buffer;
  contentType: string;
  cacheControl?: string;
}): Promise<{
  provider: 'R2' | 'LOCAL';
  poolId: R2PoolId;
  bucketName: string;
  objectKey: string;
  fileSizeBytes: number;
  contentType: string;
}> {
  const { poolId } = await selectUploadPool(params.buffer.length);
  const objectKey = encodePoolObjectKey(poolId, params.rawKey);
  const target = resolveR2Target(objectKey);
  const resolvedContentType = resolveMediaContentType(target.rawKey, params.contentType);
  const resolvedCacheControl = params.cacheControl || resolveMediaCacheControl(target.rawKey);

  if (target.client) {
    await target.client.send(
      new PutObjectCommand({
        Bucket: target.bucketName,
        Key: target.rawKey,
        Body: params.buffer,
        ContentLength: params.buffer.length,
        ContentType: resolvedContentType,
        CacheControl: resolvedCacheControl,
      })
    );
    invalidateStorageUsageCache();
    return {
      provider: 'R2',
      poolId: target.poolId,
      bucketName: target.bucketName,
      objectKey,
      fileSizeBytes: params.buffer.length,
      contentType: resolvedContentType,
    };
  }

  const destPath = path.join(env.localStorageDir, target.rawKey);
  ensureLocalStorageDir(path.dirname(target.rawKey));
  fs.writeFileSync(destPath, params.buffer);
  invalidateStorageUsageCache();
  return {
    provider: 'LOCAL',
    poolId: 'primary',
    bucketName: env.r2.bucketName,
    objectKey: target.rawKey,
    fileSizeBytes: params.buffer.length,
    contentType: resolvedContentType,
  };
}

/**
 * True zero-disk streaming upload from an incoming HTTP ReadableStream directly to Cloudflare R2
 * using 16 MB multipart chunks (keeps Render /tmp at 0 bytes and RAM under ~32 MB even for 9.5 GB videos).
 */
export async function uploadReadableStreamToStoragePool(params: {
  rawKey: string;
  stream: NodeJS.ReadableStream;
  contentType: string;
  estimatedSizeBytes?: number;
  cacheControl?: string;
}): Promise<{
  provider: 'R2' | 'LOCAL';
  poolId: R2PoolId;
  bucketName: string;
  objectKey: string;
  fileSizeBytes: number;
  contentType: string;
}> {
  const { poolId, usage } = await selectUploadPool(Math.max(0, params.estimatedSizeBytes || 0));
  const selectedBucket = usage.buckets.find((b) => b.poolId === poolId);
  const poolRemainingBytes = selectedBucket ? selectedBucket.remainingBytes : usage.remainingBytes;

  const objectKey = encodePoolObjectKey(poolId, params.rawKey);
  const target = resolveR2Target(objectKey);
  const resolvedContentType = resolveMediaContentType(target.rawKey, params.contentType);
  const resolvedCacheControl = params.cacheControl || resolveMediaCacheControl(target.rawKey);

  if (!target.client) {
    const destPath = path.join(env.localStorageDir, target.rawKey);
    ensureLocalStorageDir(path.dirname(target.rawKey));
    const ws = fs.createWriteStream(destPath);
    let totalBytes = 0;
    await new Promise<void>((resolve, reject) => {
      params.stream.on('data', (chunk: Buffer) => {
        totalBytes += chunk.length;
      });
      params.stream.on('error', reject);
      ws.on('error', reject);
      ws.on('finish', resolve);
      params.stream.pipe(ws);
    });
    invalidateStorageUsageCache();
    return {
      provider: 'LOCAL',
      poolId: 'primary',
      bucketName: env.r2.bucketName,
      objectKey: target.rawKey,
      fileSizeBytes: totalBytes,
      contentType: resolvedContentType,
    };
  }

  const PART_SIZE = 16 * 1024 * 1024; // 16 MB per part (up to ~600 parts for 9.5 GB, well within R2 10,000-part limit)
  let bufferedChunks: Buffer[] = [];
  let bufferedBytes = 0;
  let totalBytes = 0;
  let uploadId: string | undefined;
  let partNumber = 1;
  const completedParts: Array<{ ETag: string; PartNumber: number }> = [];

  const uploadPartWithRetry = async (body: Buffer, num: number) => {
    if (!uploadId) {
      const createRes = await target.client!.send(
        new CreateMultipartUploadCommand({
          Bucket: target.bucketName,
          Key: target.rawKey,
          ContentType: resolvedContentType,
          CacheControl: resolvedCacheControl,
        })
      );
      if (!createRes.UploadId) {
        throw new Error('Failed to initiate R2 streaming multipart upload');
      }
      uploadId = createRes.UploadId;
    }

    let lastErr: unknown;
    for (let attempt = 1; attempt <= 3; attempt++) {
      try {
        const partRes = await target.client!.send(
          new UploadPartCommand({
            Bucket: target.bucketName,
            Key: target.rawKey,
            UploadId: uploadId,
            PartNumber: num,
            Body: body,
            ContentLength: body.length,
          })
        );
        return partRes.ETag || '';
      } catch (err) {
        lastErr = err;
        if (attempt < 3) {
          await new Promise((r) => setTimeout(r, 700 * attempt));
        }
      }
    }
    throw lastErr;
  };

  try {
    for await (const rawChunk of params.stream) {
      const chunk = Buffer.isBuffer(rawChunk) ? rawChunk : Buffer.from(rawChunk);
      if (chunk.length === 0) continue;

      totalBytes += chunk.length;
      if (totalBytes > poolRemainingBytes) {
        throw new StorageQuotaExceededError(
          `Incoming stream (${totalBytes} bytes) exceeds remaining 9.5 GB capacity of pool "${poolId}".`,
          usage
        );
      }

      bufferedChunks.push(chunk);
      bufferedBytes += chunk.length;

      while (bufferedBytes >= PART_SIZE) {
        const combined = Buffer.concat(bufferedChunks, bufferedBytes);
        const partBody = combined.subarray(0, PART_SIZE);
        const remainder = combined.subarray(PART_SIZE);
        bufferedChunks = remainder.length > 0 ? [Buffer.from(remainder)] : [];
        bufferedBytes = remainder.length;

        const etag = await uploadPartWithRetry(partBody, partNumber);
        completedParts.push({ ETag: etag, PartNumber: partNumber });
        partNumber += 1;
      }
    }

    if (!uploadId) {
      // Entire stream fit inside a single <16 MB buffer: do a single PutObject
      const finalBody = bufferedBytes > 0 ? Buffer.concat(bufferedChunks, bufferedBytes) : Buffer.alloc(0);
      bufferedChunks = [];
      await target.client.send(
        new PutObjectCommand({
          Bucket: target.bucketName,
          Key: target.rawKey,
          Body: finalBody,
          ContentLength: finalBody.length,
          ContentType: resolvedContentType,
          CacheControl: resolvedCacheControl,
        })
      );
    } else {
      if (bufferedBytes > 0) {
        const tailBody = Buffer.concat(bufferedChunks, bufferedBytes);
        bufferedChunks = [];
        const etag = await uploadPartWithRetry(tailBody, partNumber);
        completedParts.push({ ETag: etag, PartNumber: partNumber });
      }
      await target.client.send(
        new CompleteMultipartUploadCommand({
          Bucket: target.bucketName,
          Key: target.rawKey,
          UploadId: uploadId,
          MultipartUpload: { Parts: completedParts },
        })
      );
    }

    invalidateStorageUsageCache();
    return {
      provider: 'R2',
      poolId: target.poolId,
      bucketName: target.bucketName,
      objectKey,
      fileSizeBytes: totalBytes,
      contentType: resolvedContentType,
    };
  } catch (err) {
    if (uploadId) {
      try {
        await target.client.send(
          new AbortMultipartUploadCommand({
            Bucket: target.bucketName,
            Key: target.rawKey,
            UploadId: uploadId,
          })
        );
      } catch {
        // ignore abort cleanup failure
      }
    }
    throw err;
  }
}

/**
 * Deletes a single media object from its R2 pool (primary or overflow) or local fallback storage.
 */
export async function deleteStorageObject(objectKey: string): Promise<boolean> {
  if (!objectKey) return false;
  const target = resolveR2Target(objectKey);
  try {
    if (target.client) {
      await target.client.send(
        new DeleteObjectCommand({ Bucket: target.bucketName, Key: target.rawKey })
      );
      invalidateStorageUsageCache();
      return true;
    }
    const localPath = path.join(env.localStorageDir, target.rawKey);
    if (fs.existsSync(localPath)) {
      fs.unlinkSync(localPath);
      invalidateStorageUsageCache();
      return true;
    }
  } catch (err) {
    console.warn(`[Storage] Failed to delete object ${objectKey}:`, err);
  }
  return false;
}

/**
 * Deletes all older APK files under `releases/` across R2 pools (and local fallback)
 * while preserving only `keepObjectKey`.
 */
export async function cleanupOldApkReleases(keepObjectKey: string): Promise<string[]> {
  const deleted: string[] = [];
  const keepTarget = resolveR2Target(keepObjectKey);

  const pools: R2PoolId[] = ['primary', 'overflow', 'overflow3', 'overflow4', 'overflow5', 'overflow6', 'overflow7'];
  for (const poolId of pools) {
    const client = getR2Client(poolId);
    if (!client) continue;
    const bucketName = getBucketNameForPool(poolId);
    try {
      let continuationToken: string | undefined;
      do {
        const res = await client.send(
          new ListObjectsV2Command({
            Bucket: bucketName,
            Prefix: 'releases/',
            ContinuationToken: continuationToken,
          })
        );
        for (const obj of res.Contents || []) {
          if (!obj.Key || !obj.Key.toLowerCase().endsWith('.apk')) continue;
          const isKept = poolId === keepTarget.poolId && obj.Key === keepTarget.rawKey;
          if (!isKept) {
            await client.send(new DeleteObjectCommand({ Bucket: bucketName, Key: obj.Key }));
            deleted.push(encodePoolObjectKey(poolId, obj.Key));
          }
        }
        continuationToken = res.IsTruncated ? res.NextContinuationToken : undefined;
      } while (continuationToken);
    } catch {
      // Continue cleanup even if a secondary pool fails
    }
  }

  // Also clean local fallback releases/ directory if present
  const localReleasesDir = path.join(env.localStorageDir, 'releases');
  if (fs.existsSync(localReleasesDir)) {
    for (const file of fs.readdirSync(localReleasesDir)) {
      if (!file.toLowerCase().endsWith('.apk')) continue;
      const relKey = `releases/${file}`;
      if (relKey !== keepTarget.rawKey) {
        try {
          fs.unlinkSync(path.join(localReleasesDir, file));
          deleted.push(relKey);
        } catch {
          // ignore
        }
      }
    }
  }

  if (deleted.length > 0) {
    invalidateStorageUsageCache();
  }
  return deleted;
}
