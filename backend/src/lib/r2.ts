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
import { env, isR2Configured } from '../config/env';
import { resolveMediaCacheControl, resolveMediaContentType } from './hlsCdn';

let s3Client: S3Client | null = null;

export function getR2Client(): S3Client | null {
  if (!isR2Configured) return null;
  if (!s3Client) {
    s3Client = new S3Client({
      region: 'auto',
      endpoint: `https://${env.r2.accountId}.r2.cloudflarestorage.com`,
      credentials: {
        accessKeyId: env.r2.accessKeyId,
        secretAccessKey: env.r2.secretAccessKey,
      },
    });
  }
  return s3Client;
}

export function ensureLocalStorageDir(subPath = ''): string {
  const full = path.join(env.localStorageDir, subPath);
  fs.mkdirSync(full, { recursive: true });
  return full;
}

export interface StorageUsageSummary {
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
}

let cachedUsage: { data: StorageUsageSummary; expiresAt: number } | null = null;

export function invalidateStorageUsageCache(): void {
  cachedUsage = null;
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

/**
 * Calculates total bucket storage usage (R2 via ListObjectsV2 or local fallback)
 * and enforces the 9.5 GB safe free-tier cap so Cloudflare R2 never incurs billing charges.
 */
export async function getStorageUsage(forceRefresh = false): Promise<StorageUsageSummary> {
  const now = Date.now();
  if (!forceRefresh && cachedUsage && cachedUsage.expiresAt > now) {
    return cachedUsage.data;
  }

  const limitBytes = env.r2.maxStorageBytes;
  const client = getR2Client();
  let usedBytes = 0;
  let objectCount = 0;
  let provider: 'R2' | 'LOCAL' = 'LOCAL';

  if (client) {
    provider = 'R2';
    let continuationToken: string | undefined;
    do {
      const res = await client.send(
        new ListObjectsV2Command({
          Bucket: env.r2.bucketName,
          ContinuationToken: continuationToken,
        })
      );
      for (const obj of res.Contents || []) {
        usedBytes += Number(obj.Size || 0);
        objectCount += 1;
      }
      continuationToken = res.IsTruncated ? res.NextContinuationToken : undefined;
    } while (continuationToken);
  } else {
    const local = walkLocalDirBytes(env.localStorageDir);
    usedBytes = local.bytes;
    objectCount = local.count;
  }

  const remainingBytes = Math.max(0, limitBytes - usedBytes);
  const toGb = (b: number) => Number((b / (1024 * 1024 * 1024)).toFixed(3));
  const summary: StorageUsageSummary = {
    provider,
    bucketName: env.r2.bucketName,
    usedBytes,
    limitBytes,
    remainingBytes,
    usedGb: toGb(usedBytes),
    limitGb: toGb(limitBytes),
    remainingGb: toGb(remainingBytes),
    usedPercent: limitBytes > 0 ? Number(Math.min(100, (usedBytes / limitBytes) * 100).toFixed(2)) : 0,
    objectCount,
  };

  cachedUsage = { data: summary, expiresAt: now + 15_000 };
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

export async function assertWithinSafeStorageQuota(incomingFileSizeBytes: number): Promise<StorageUsageSummary> {
  const usage = await getStorageUsage(true);
  const incoming = Math.max(0, Math.floor(incomingFileSizeBytes || 0));
  if (usage.usedBytes + incoming > usage.limitBytes) {
    const incomingGb = (incoming / (1024 * 1024 * 1024)).toFixed(2);
    throw new StorageQuotaExceededError(
      `Upload blocked to protect your 10 GB Cloudflare R2 Free Tier. Current usage: ${usage.usedGb.toFixed(2)} GB, file: ${incomingGb} GB, safe cap: ${usage.limitGb.toFixed(2)} GB (${usage.remainingGb.toFixed(2)} GB remaining). Delete old media first.`,
      usage
    );
  }
  return usage;
}

/**
 * Generates a short-lived presigned PUT URL for direct Admin uploads to private Cloudflare R2.
 */
export async function createPresignedUploadUrl(
  objectKey: string,
  contentType: string,
  expiresIn = 900,
  cacheControl?: string,
  expectedFileSizeBytes?: number
): Promise<{
  provider: 'R2' | 'LOCAL';
  uploadUrl: string;
  objectKey: string;
  contentType: string;
  cacheControl: string;
  expiresIn: number;
}> {
  const resolvedContentType = resolveMediaContentType(objectKey, contentType);
  const resolvedCacheControl = cacheControl || resolveMediaCacheControl(objectKey);
  const client = getR2Client();
  if (client) {
    const command = new PutObjectCommand({
      Bucket: env.r2.bucketName,
      Key: objectKey,
      ContentType: resolvedContentType,
      CacheControl: resolvedCacheControl,
      ...(expectedFileSizeBytes && expectedFileSizeBytes > 0
        ? { ContentLength: expectedFileSizeBytes }
        : {}),
    });
    const uploadUrl = await getSignedUrl(client, command, { expiresIn });
    return {
      provider: 'R2',
      uploadUrl,
      objectKey,
      contentType: resolvedContentType,
      cacheControl: resolvedCacheControl,
      expiresIn,
    };
  }

  // Local development fallback endpoint when R2 env vars are not yet populated
  return {
    provider: 'LOCAL',
    uploadUrl: `/api/admin/uploads/local-put?key=${encodeURIComponent(objectKey)}`,
    objectKey,
    contentType: resolvedContentType,
    cacheControl: resolvedCacheControl,
    expiresIn,
  };
}

/**
 * Initiates a Cloudflare R2 Multipart Upload for large HD/4K video files with optimal Cache-Control.
 */
export async function initiateMultipartUpload(objectKey: string, contentType: string) {
  const resolvedContentType = resolveMediaContentType(objectKey, contentType);
  const resolvedCacheControl = resolveMediaCacheControl(objectKey);
  const client = getR2Client();
  if (!client) {
    return { provider: 'LOCAL' as const, uploadId: `local-${Date.now()}`, objectKey };
  }

  const command = new CreateMultipartUploadCommand({
    Bucket: env.r2.bucketName,
    Key: objectKey,
    ContentType: resolvedContentType,
    CacheControl: resolvedCacheControl,
  });
  const res = await client.send(command);
  return { provider: 'R2' as const, uploadId: res.UploadId || '', objectKey };
}

export async function createMultipartPartUrl(
  objectKey: string,
  uploadId: string,
  partNumber: number,
  expiresIn = 900
) {
  const client = getR2Client();
  if (!client) {
    return `/api/admin/uploads/local-put?key=${encodeURIComponent(objectKey)}&part=${partNumber}`;
  }

  const command = new UploadPartCommand({
    Bucket: env.r2.bucketName,
    Key: objectKey,
    UploadId: uploadId,
    PartNumber: partNumber,
  });
  return getSignedUrl(client, command, { expiresIn });
}

export async function completeMultipartUpload(
  objectKey: string,
  uploadId: string,
  parts: Array<{ ETag: string; PartNumber: number }>
) {
  const client = getR2Client();
  if (!client) return { location: `local://${objectKey}` };

  const command = new CompleteMultipartUploadCommand({
    Bucket: env.r2.bucketName,
    Key: objectKey,
    UploadId: uploadId,
    MultipartUpload: { Parts: parts },
  });
  const res = await client.send(command);
  return { location: res.Location || `r2://${env.r2.bucketName}/${objectKey}` };
}

export async function abortMultipartUpload(objectKey: string, uploadId: string) {
  const client = getR2Client();
  if (!client) return;
  await client.send(
    new AbortMultipartUploadCommand({
      Bucket: env.r2.bucketName,
      Key: objectKey,
      UploadId: uploadId,
    })
  );
}

/**
 * Generates a short-lived signed GET URL for private R2 video/asset playback.
 * Never exposes permanent URLs or bucket credentials.
 */
export async function createPresignedPlaybackUrl(
  objectKey: string,
  expiresIn = env.signedUrlTtlSeconds
): Promise<string | null> {
  const client = getR2Client();
  if (!client) return null;

  const command = new GetObjectCommand({
    Bucket: env.r2.bucketName,
    Key: objectKey,
  });
  return getSignedUrl(client, command, { expiresIn });
}

export async function verifyObjectExists(objectKey: string): Promise<{ exists: boolean; size: number }> {
  const client = getR2Client();
  if (client) {
    try {
      const head = await client.send(
        new HeadObjectCommand({ Bucket: env.r2.bucketName, Key: objectKey })
      );
      return { exists: true, size: Number(head.ContentLength || 0) };
    } catch {
      return { exists: false, size: 0 };
    }
  }

  const localPath = path.join(env.localStorageDir, objectKey);
  if (fs.existsSync(localPath)) {
    return { exists: true, size: fs.statSync(localPath).size };
  }
  return { exists: false, size: 0 };
}

export async function deleteStorageObject(objectKey: string): Promise<void> {
  const client = getR2Client();
  if (client) {
    await client.send(
      new DeleteObjectCommand({ Bucket: env.r2.bucketName, Key: objectKey })
    );
    invalidateStorageUsageCache();
    return;
  }
  const localPath = path.join(env.localStorageDir, objectKey);
  if (fs.existsSync(localPath)) {
    fs.unlinkSync(localPath);
  }
  invalidateStorageUsageCache();
}
