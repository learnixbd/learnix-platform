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

/**
 * Generates a short-lived presigned PUT URL for direct Admin uploads to private Cloudflare R2.
 */
export async function createPresignedUploadUrl(
  objectKey: string,
  contentType: string,
  expiresIn = 900,
  cacheControl?: string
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
    return;
  }
  const localPath = path.join(env.localStorageDir, objectKey);
  if (fs.existsSync(localPath)) {
    fs.unlinkSync(localPath);
  }
}
