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
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { prisma } from './prisma';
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
  | 'overflow7'
  | `dyn${number}`;

export const OVERFLOW_KEY_PREFIX = 'r2p2::';
export const OVERFLOW3_KEY_PREFIX = 'r2p3::';
export const OVERFLOW4_KEY_PREFIX = 'r2p4::';
export const OVERFLOW5_KEY_PREFIX = 'r2p5::';
export const OVERFLOW6_KEY_PREFIX = 'r2p6::';
export const OVERFLOW7_KEY_PREFIX = 'r2p7::';

const DYNAMIC_POOLS_META_KEY = 'r2_dynamic_pools_v1';
const DISABLED_STATIC_POOLS_META_KEY = 'r2_disabled_static_pools_v1';

export interface DynamicR2PoolConfig {
  poolNum: number; // >= 8
  poolId: `dyn${number}`;
  prefix: `r2p${number}::`;
  label: string;
  accountId: string;
  bucketName: string;
  accessKeyId: string;
  secretAccessKey: string;
  maxStorageBytes: number;
  createdAt: string;
}

let primaryClient: S3Client | null = null;
let overflowClient: S3Client | null = null;
let overflow3Client: S3Client | null = null;
let overflow4Client: S3Client | null = null;
let overflow5Client: S3Client | null = null;
let overflow6Client: S3Client | null = null;
let overflow7Client: S3Client | null = null;

const dynamicPools: DynamicR2PoolConfig[] = [];
const dynamicClients = new Map<string, S3Client>();
const disabledStaticPools = new Set<string>();
let dynamicPoolsLoaded = false;

function getPoolEncKey(): Buffer {
  return crypto
    .createHash('sha256')
    .update(`lx-r2-dyn-pool-v1:${env.sessionEncryptionSecret}:${env.videoSigningSecret}`, 'utf8')
    .digest();
}

function encryptDynamicPoolsJson(jsonStr: string): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', getPoolEncKey(), iv);
  const enc = Buffer.concat([cipher.update(jsonStr, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `LXR2P1.${iv.toString('hex')}.${enc.toString('hex')}.${tag.toString('hex')}`;
}

function decryptDynamicPoolsJson(raw: string): DynamicR2PoolConfig[] {
  if (!raw || !raw.startsWith('LXR2P1.')) return [];
  const parts = raw.split('.');
  if (parts.length !== 4) return [];
  const [, ivHex, encHex, tagHex] = parts;
  const decipher = crypto.createDecipheriv(
    'aes-256-gcm',
    getPoolEncKey(),
    Buffer.from(ivHex, 'hex')
  );
  decipher.setAuthTag(Buffer.from(tagHex, 'hex'));
  const plain = Buffer.concat([
    decipher.update(Buffer.from(encHex, 'hex')),
    decipher.final(),
  ]).toString('utf8');
  const parsed = JSON.parse(plain);
  return Array.isArray(parsed) ? parsed : [];
}

export async function loadDynamicR2PoolsFromDb(): Promise<void> {
  try {
    const [row, disabledRow] = await Promise.all([
      prisma.systemMeta.findUnique({ where: { key: DYNAMIC_POOLS_META_KEY } }),
      prisma.systemMeta.findUnique({ where: { key: DISABLED_STATIC_POOLS_META_KEY } }),
    ]);
    dynamicPools.length = 0;
    dynamicClients.clear();
    disabledStaticPools.clear();
    if (row?.value) {
      const loaded = decryptDynamicPoolsJson(row.value);
      for (const p of loaded) {
        if (p && typeof p.poolNum === 'number' && p.poolNum >= 8 && p.accountId && p.bucketName) {
          dynamicPools.push({
            ...p,
            poolId: `dyn${p.poolNum}`,
            prefix: `r2p${p.poolNum}::`,
          });
        }
      }
      dynamicPools.sort((a, b) => a.poolNum - b.poolNum);
    }
    if (disabledRow?.value) {
      try {
        const parsed = JSON.parse(disabledRow.value);
        if (Array.isArray(parsed)) {
          for (const id of parsed) {
            if (typeof id === 'string' && id !== 'primary') {
              disabledStaticPools.add(id);
            }
          }
        }
      } catch {
        // ignore malformed disabled pool list
      }
    }
    dynamicPoolsLoaded = true;
  } catch (err) {
    console.warn('[Storage] Failed loading dynamic R2 pools from DB:', err);
  }
}

async function persistDisabledStaticPools(): Promise<void> {
  const json = JSON.stringify(Array.from(disabledStaticPools));
  await prisma.systemMeta.upsert({
    where: { key: DISABLED_STATIC_POOLS_META_KEY },
    update: { value: json },
    create: { key: DISABLED_STATIC_POOLS_META_KEY, value: json },
  });
}

async function persistDynamicR2Pools(): Promise<void> {
  const sealed = encryptDynamicPoolsJson(JSON.stringify(dynamicPools));
  await prisma.systemMeta.upsert({
    where: { key: DYNAMIC_POOLS_META_KEY },
    update: { value: sealed },
    create: { key: DYNAMIC_POOLS_META_KEY, value: sealed },
  });
}

function getAllActivePoolIds(): R2PoolId[] {
  const staticIds: R2PoolId[] = [
    'primary',
    'overflow',
    'overflow3',
    'overflow4',
    'overflow5',
    'overflow6',
    'overflow7',
  ];
  return [
    ...staticIds.filter((id) => id === 'primary' || !disabledStaticPools.has(id)),
    ...dynamicPools.map((p) => p.poolId),
  ];
}

export function isSecondaryPoolKey(objectKey: string): boolean {
  return /^r2p\d+::/.test(objectKey);
}

export function stripPoolPrefix(objectKey: string): { prefix: string; rawKey: string } {
  const dynMatch = /^(r2p\d+::)(.*)$/s.exec(objectKey);
  if (dynMatch) {
    return { prefix: dynMatch[1], rawKey: dynMatch[2] };
  }
  return { prefix: '', rawKey: objectKey };
}

export function getBucketNameForPool(poolId: R2PoolId): string {
  if (poolId.startsWith('dyn')) {
    const dp = dynamicPools.find((p) => p.poolId === poolId);
    if (dp) return dp.bucketName;
  }
  if (poolId === 'overflow7') return env.r2Overflow7.bucketName;
  if (poolId === 'overflow6') return env.r2Overflow6.bucketName;
  if (poolId === 'overflow5') return env.r2Overflow5.bucketName;
  if (poolId === 'overflow4') return env.r2Overflow4.bucketName;
  if (poolId === 'overflow3') return env.r2Overflow3.bucketName;
  if (poolId === 'overflow') return env.r2Overflow.bucketName;
  return env.r2.bucketName;
}

export function getR2Client(poolId: R2PoolId = 'primary'): S3Client | null {
  if (poolId.startsWith('dyn')) {
    const dp = dynamicPools.find((p) => p.poolId === poolId);
    if (!dp) return null;
    let client = dynamicClients.get(poolId);
    if (!client) {
      client = new S3Client({
        region: 'auto',
        endpoint: `https://${dp.accountId}.r2.cloudflarestorage.com`,
        credentials: {
          accessKeyId: dp.accessKeyId,
          secretAccessKey: dp.secretAccessKey,
        },
      });
      dynamicClients.set(poolId, client);
    }
    return client;
  }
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
  if (poolId.startsWith('dyn')) {
    const num = poolId.slice(3);
    return `r2p${num}::${clean}`;
  }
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
  const dynMatch = /^r2p(\d+)::(.*)$/s.exec(objectKey);
  if (dynMatch) {
    const num = Number(dynMatch[1]);
    if (num >= 8) {
      const poolId = `dyn${num}` as R2PoolId;
      const dp = dynamicPools.find((p) => p.poolId === poolId);
      return {
        poolId,
        client: getR2Client(poolId),
        bucketName: dp?.bucketName || '',
        rawKey: dynMatch[2],
      };
    }
  }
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
  isDynamic?: boolean;
  errorStatus?: string;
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
  hiddenPoolCount?: number;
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
  const healthy = summary.buckets.filter((b) => !b.errorStatus);
  const activeBucket =
    healthy.find((b) => !b.isFull) ||
    healthy[healthy.length - 1] ||
    summary.buckets[0];
  if (activeBucket) {
    activeBucket.isActiveTarget = true;
    summary.bucketName = activeBucket.bucketName;
    summary.activePoolId = activeBucket.poolId;
  }

  const metricBuckets = healthy.length > 0 ? healthy : summary.buckets;
  summary.usedBytes = metricBuckets.reduce((acc, b) => acc + b.usedBytes, 0);
  summary.limitBytes = metricBuckets.reduce((acc, b) => acc + b.limitBytes, 0);
  summary.remainingBytes = metricBuckets.reduce((acc, b) => acc + b.remainingBytes, 0);
  summary.usedGb = toGb(summary.usedBytes);
  summary.limitGb = toGb(summary.limitBytes);
  summary.remainingGb = toGb(summary.remainingBytes);
  summary.usedPercent =
    summary.limitBytes > 0
      ? Number(Math.min(100, (summary.usedBytes / summary.limitBytes) * 100).toFixed(2))
      : 0;
  summary.objectCount = metricBuckets.reduce((acc, b) => acc + b.objectCount, 0);
  summary.maxSingleFileRemainingBytes = metricBuckets.reduce(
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
  if (!dynamicPoolsLoaded) {
    await loadDynamicR2PoolsFromDb();
  }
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
    isDynamic?: boolean;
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
    ...dynamicPools.map((dp) => ({
      poolId: dp.poolId,
      label: dp.label,
      client: getR2Client(dp.poolId),
      bucketName: dp.bucketName,
      limitBytes: dp.maxStorageBytes,
      isDynamic: true,
    })),
  ];

  const visiblePoolSpecs = orderedPoolSpecs.filter(
    (spec) => spec.poolId === 'primary' || spec.isDynamic || !disabledStaticPools.has(spec.poolId)
  );
  const hiddenPoolCount = orderedPoolSpecs.length - visiblePoolSpecs.length;
  const primary = orderedPoolSpecs[0].client;

  const measured = await Promise.all(
    visiblePoolSpecs.map(async (spec): Promise<BucketUsageItem | null> => {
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
            ...(spec.isDynamic ? { isDynamic: true } : {}),
          };
        } catch (err) {
          console.warn(`[Storage] Pool ${spec.poolId} scan warning:`, err);
          const errMsg = err instanceof Error ? err.message : 'Storage scan error';
          return {
            poolId: spec.poolId,
            label: spec.label,
            provider: 'R2',
            bucketName: spec.bucketName,
            usedBytes: 0,
            limitBytes: spec.limitBytes,
            remainingBytes: 0,
            usedGb: 0,
            limitGb: toGb(spec.limitBytes),
            remainingGb: 0,
            usedPercent: 100,
            objectCount: 0,
            isFull: true,
            isActiveTarget: false,
            errorStatus: errMsg,
            ...(spec.isDynamic ? { isDynamic: true } : {}),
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
  const healthyBuckets = buckets.filter((b) => !b.errorStatus);

  // Pick default active target: scan strictly from Storage 1 onward for first healthy, non-full pool
  const activeBucket =
    healthyBuckets.find((b) => !b.isFull) ||
    healthyBuckets[healthyBuckets.length - 1] ||
    buckets[0];
  if (activeBucket) {
    activeBucket.isActiveTarget = true;
  }

  const metricBuckets = healthyBuckets.length > 0 ? healthyBuckets : buckets;
  const totalUsedBytes = metricBuckets.reduce((acc, b) => acc + b.usedBytes, 0);
  const totalLimitBytes = metricBuckets.reduce((acc, b) => acc + b.limitBytes, 0);
  const totalRemainingBytes = metricBuckets.reduce((acc, b) => acc + b.remainingBytes, 0);
  const totalObjects = metricBuckets.reduce((acc, b) => acc + b.objectCount, 0);
  const maxSingleFileRemainingBytes = metricBuckets.reduce(
    (max, b) => Math.max(max, b.remainingBytes),
    0
  );

  const summary: StorageUsageSummary = {
    provider: primary ? 'R2' : 'LOCAL',
    bucketName: activeBucket?.bucketName || env.r2.bucketName,
    activePoolId: activeBucket?.poolId || 'primary',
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
    hiddenPoolCount,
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
    if (!b.errorStatus && !b.isFull && b.usedBytes + incoming <= b.limitBytes) {
      return { poolId: b.poolId, bucketName: b.bucketName, usage };
    }
  }

  // If cached usage showed full on small payload, force one fresh scan across all pools before rejecting
  if (isSmallPayload) {
    const freshUsage = await getStorageUsage(true);
    for (const b of freshUsage.buckets) {
      if (!b.errorStatus && !b.isFull && b.usedBytes + incoming <= b.limitBytes) {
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

  const pools: R2PoolId[] = getAllActivePoolIds();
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
    if (b.errorStatus || b.isFull || b.usedBytes + size > b.limitBytes) {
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

  const pools: R2PoolId[] = getAllActivePoolIds();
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

/**
 * Dynamically provisions and attaches a new Cloudflare R2 storage pool directly from the Admin Panel.
 * Supports EITHER:
 *  1) Cloudflare API Token (`apiToken`, e.g. `cfut_...`) alone, OR
 *  2) Cloudflare Global API Key (`globalApiKey`, e.g. `cfk_...`) + `email` alone (automatically mints
 *     a dedicated R2 Storage Read/Write API Token via Cloudflare REST API!), OR
 *  3) Both together.
 */
export async function provisionAndAddCloudflareR2Pool(params: {
  apiToken?: string;
  globalApiKey?: string;
  email?: string;
  bucketName?: string;
  label?: string;
}): Promise<{ pool: BucketUsageItem; usage: StorageUsageSummary }> {
  if (!dynamicPoolsLoaded) {
    await loadDynamicR2PoolsFromDb();
  }

  let token = (params.apiToken || '').trim();
  const globalKey = (params.globalApiKey || '').trim();
  const email = (params.email || '').trim();
  const hasGlobalAuth = Boolean(globalKey && email);

  if (!token && !hasGlobalAuth) {
    throw new Error(
      'Provide either a Cloudflare API Token OR your Cloudflare Global API Key + Email.'
    );
  }
  if (!token && globalKey && !email) {
    throw new Error('Cloudflare Email is required when authenticating with Global API Key.');
  }

  const cfFetch = async (urlPath: string, init?: RequestInit, forceGlobalAuth = false) => {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
    };
    if ((forceGlobalAuth || !token) && hasGlobalAuth) {
      headers['X-Auth-Email'] = email;
      headers['X-Auth-Key'] = globalKey;
    } else {
      headers.Authorization = `Bearer ${token}`;
    }
    const resp = await fetch(`https://api.cloudflare.com/client/v4${urlPath}`, {
      ...init,
      headers: { ...headers, ...(init?.headers as Record<string, string> | undefined) },
    });
    const json = (await resp.json().catch(() => ({}))) as {
      success?: boolean;
      result?: unknown;
      errors?: Array<{ message?: string; code?: number }>;
    };
    return { ok: resp.ok && json.success !== false, status: resp.status, json };
  };

  // 1. Discover Cloudflare Account ID first (works with either API Token or Global Key + Email)
  let accRes = await cfFetch('/accounts?per_page=10', undefined, !token && hasGlobalAuth);
  if (
    (!accRes.ok || !Array.isArray(accRes.json.result) || accRes.json.result.length === 0) &&
    hasGlobalAuth
  ) {
    accRes = await cfFetch('/accounts?per_page=10', undefined, true);
  }
  const accounts = Array.isArray(accRes.json.result)
    ? (accRes.json.result as Array<{ id: string; name?: string }>)
    : [];
  if (!accRes.ok || accounts.length === 0 || !accounts[0]?.id) {
    const errMsg = accRes.json.errors?.[0]?.message || 'Unable to list Cloudflare accounts.';
    throw new Error(
      hasGlobalAuth && !token
        ? `Cloudflare Global API Key authentication failed: ${errMsg}`
        : `${errMsg} Make sure your API Token has Account > R2 Storage:Edit (or provide Global API Key + Email).`
    );
  }
  const accountId = accounts[0].id;
  const nextNum = Math.max(8, ...dynamicPools.map((p) => p.poolNum + 1));

  // 2. Verify provided API Token OR automatically mint an R2 Storage API Token using Global Key + Email
  let tokenId = '';
  if (token) {
    const verifyRes = await cfFetch('/user/tokens/verify');
    tokenId =
      verifyRes.ok &&
      verifyRes.json.result &&
      typeof (verifyRes.json.result as { id?: string }).id === 'string'
        ? (verifyRes.json.result as { id: string }).id.trim()
        : '';
    if (!tokenId && !hasGlobalAuth) {
      const msg = verifyRes.json.errors?.[0]?.message || 'Invalid Cloudflare API Token.';
      throw new Error(`Cloudflare API Token verification failed: ${msg}`);
    }
  }

  if (!tokenId && hasGlobalAuth) {
    // Check R2 health via Global Key before minting token so banned accounts surface 10003 immediately
    const precheckR2 = await cfFetch(`/accounts/${accountId}/r2/buckets`, undefined, true);
    if (!precheckR2.ok) {
      const cfCode = precheckR2.json.errors?.[0]?.code;
      const cfMsg = precheckR2.json.errors?.[0]?.message || 'R2 access denied on this account.';
      if (cfCode === 10003 || /banned/i.test(cfMsg)) {
        throw new Error(
          `Cloudflare R2 is suspended on this Cloudflare account (${email}) — Cloudflare error 10003: "${cfMsg}". Even with Global API Key, Cloudflare blocks R2 until the account is unbanned or a healthy Cloudflare account is used.`
        );
      }
      throw new Error(`Cloudflare R2 check failed via Global Key: ${cfMsg}`);
    }

    // Discover official R2 Storage Read/Write permission groups dynamically (with known IDs fallback)
    const pgRes = await cfFetch('/user/tokens/permission_groups', undefined, true);
    const pgList = Array.isArray(pgRes.json.result)
      ? (pgRes.json.result as Array<{ id: string; name?: string }>)
      : [];
    const findPg = (pattern: RegExp, fallbackId: string) =>
      pgList.find((g) => g?.id && g?.name && pattern.test(g.name))?.id || fallbackId;

    const permissionGroups = [
      { id: findPg(/^Account Settings Read$/i, 'c1fde68c7bcc44588cbb6ddbc16d6480') },
      { id: findPg(/^Workers R2 Storage Read$/i, 'b4992e1108244f5d8bfbd5744320c2e1') },
      { id: findPg(/^Workers R2 Storage Write$/i, 'bf7481a1826f439697cb59a20b22293e') },
    ];

    const mintRes = await cfFetch(
      '/user/tokens',
      {
        method: 'POST',
        body: JSON.stringify({
          name: `Learnix-R2-Pool-${nextNum}-${Date.now().toString(36)}`,
          policies: [
            {
              effect: 'allow',
              resources: { [`com.cloudflare.api.account.${accountId}`]: '*' },
              permission_groups: permissionGroups,
            },
          ],
        }),
      },
      true
    );

    const minted = mintRes.json.result as { id?: string; value?: string } | undefined;
    if (!mintRes.ok || !minted?.id || !minted?.value) {
      const errMsg =
        mintRes.json.errors?.[0]?.message || 'Unable to auto-create R2 API Token from Global Key.';
      throw new Error(`Global API Key R2 token provisioning failed: ${errMsg}`);
    }
    tokenId = minted.id.trim();
    token = minted.value.trim();
  }

  // Cloudflare R2 S3 Secret Access Key = SHA-256 hex digest of the API Token
  const accessKeyId = tokenId;
  const secretAccessKey = crypto.createHash('sha256').update(token, 'utf8').digest('hex');

  // 3. List or create R2 bucket (prefer Global Key when available so bucket creation/CORS always has full account scope)
  const bucketsRes = await cfFetch(`/accounts/${accountId}/r2/buckets`, undefined, hasGlobalAuth);
  if (!bucketsRes.ok) {
    const cfCode = bucketsRes.json.errors?.[0]?.code;
    const cfMsg = bucketsRes.json.errors?.[0]?.message || 'Unable to access Cloudflare R2 buckets.';
    if (cfCode === 10003 || /banned/i.test(cfMsg)) {
      throw new Error(
        `Cloudflare R2 is suspended on this Cloudflare account — Cloudflare error 10003: "${cfMsg}". Please connect an active Cloudflare account with R2 enabled.`
      );
    }
    throw new Error(`Cloudflare R2 bucket listing failed: ${cfMsg}`);
  }
  const rawBuckets =
    bucketsRes.ok &&
    bucketsRes.json.result &&
    Array.isArray((bucketsRes.json.result as { buckets?: unknown[] }).buckets)
      ? (bucketsRes.json.result as { buckets: Array<{ name: string }> }).buckets
      : Array.isArray(bucketsRes.json.result)
        ? (bucketsRes.json.result as Array<{ name: string }>)
        : [];

  let chosenBucket = (params.bucketName || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-]/g, '-');

  if (!chosenBucket) {
    const existingLearnix = rawBuckets.find((b) => b.name.startsWith('learnix'));
    if (existingLearnix) {
      chosenBucket = existingLearnix.name;
    } else if (rawBuckets.length > 0 && rawBuckets[0]?.name) {
      chosenBucket = rawBuckets[0].name;
    } else {
      chosenBucket = `learnix-private-media-${nextNum}`;
    }
  }

  const bucketAlreadyExists = rawBuckets.some((b) => b.name === chosenBucket);
  if (!bucketAlreadyExists) {
    const createRes = await cfFetch(
      `/accounts/${accountId}/r2/buckets`,
      {
        method: 'POST',
        body: JSON.stringify({ name: chosenBucket }),
      },
      hasGlobalAuth
    );
    if (!createRes.ok) {
      const errMsg =
        createRes.json.errors?.[0]?.message || `Failed to create bucket ${chosenBucket}`;
      throw new Error(`Cloudflare R2 bucket setup failed: ${errMsg}`);
    }
  }

  // Check for duplicate active pool (ignore hidden static pools so they can be replaced cleanly)
  const staticChecks: Array<{ id: string; cfg: { accountId: string; bucketName: string } }> = [
    { id: 'primary', cfg: env.r2 },
    { id: 'overflow', cfg: env.r2Overflow },
    { id: 'overflow3', cfg: env.r2Overflow3 },
    { id: 'overflow4', cfg: env.r2Overflow4 },
    { id: 'overflow5', cfg: env.r2Overflow5 },
    { id: 'overflow6', cfg: env.r2Overflow6 },
    { id: 'overflow7', cfg: env.r2Overflow7 },
  ];
  const duplicateStatic = staticChecks.some(
    (s) =>
      !disabledStaticPools.has(s.id) &&
      s.cfg.accountId === accountId &&
      s.cfg.bucketName === chosenBucket
  );
  const duplicateDyn = dynamicPools.some(
    (p) => p.accountId === accountId && p.bucketName === chosenBucket
  );
  if (duplicateStatic || duplicateDyn) {
    throw new Error(`This Cloudflare R2 bucket (${chosenBucket}) is already connected.`);
  }

  // 4. Configure CORS for browser direct/multipart uploads (non-fatal if already configured)
  await cfFetch(
    `/accounts/${accountId}/r2/buckets/${encodeURIComponent(chosenBucket)}/cors`,
    {
      method: 'PUT',
      body: JSON.stringify({
        rules: [
          {
            allowed: {
              origins: ['*'],
              methods: ['GET', 'PUT', 'POST', 'HEAD', 'DELETE'],
              headers: ['*'],
            },
            exposeHeaders: ['ETag', 'Content-Length', 'Content-Range'],
            maxAgeSeconds: 86400,
          },
        ],
      }),
    },
    hasGlobalAuth
  ).catch(() => {});

  // 5. Verify real S3 R2 access before saving
  const testClient = new S3Client({
    region: 'auto',
    endpoint: `https://${accountId}.r2.cloudflarestorage.com`,
    credentials: { accessKeyId, secretAccessKey },
  });
  try {
    await testClient.send(new ListObjectsV2Command({ Bucket: chosenBucket, MaxKeys: 1 }));
  } catch (s3Err) {
    const msg = s3Err instanceof Error ? s3Err.message : 'S3 authentication failed';
    throw new Error(
      `R2 S3 verification failed (${msg}). Ensure the API Token has "Object Read & Write" (Workers R2 Storage:Edit) permission.`
    );
  }

  const newPool: DynamicR2PoolConfig = {
    poolNum: nextNum,
    poolId: `dyn${nextNum}`,
    prefix: `r2p${nextNum}::`,
    label: (params.label || '').trim() || `Cloudflare R2 (Account ${nextNum})`,
    accountId,
    bucketName: chosenBucket,
    accessKeyId,
    secretAccessKey,
    maxStorageBytes: Math.floor(9.5 * 1024 * 1024 * 1024),
    createdAt: new Date().toISOString(),
  };

  dynamicPools.push(newPool);
  dynamicClients.set(newPool.poolId, testClient);
  await persistDynamicR2Pools();
  invalidateStorageUsageCache();

  const usage = await getStorageUsage(true);
  const addedBucket = usage.buckets.find((b) => b.poolId === newPool.poolId);
  if (!addedBucket) {
    throw new Error('Storage pool saved but failed to appear in usage scan.');
  }

  return { pool: addedBucket, usage };
}

export async function removeDynamicR2Pool(poolId: string): Promise<StorageUsageSummary> {
  if (!dynamicPoolsLoaded) {
    await loadDynamicR2PoolsFromDb();
  }
  if (poolId === 'primary') {
    throw new Error('Primary Storage Pool #1 holds active course files and cannot be removed.');
  }
  const idx = dynamicPools.findIndex((p) => p.poolId === poolId);
  if (idx !== -1) {
    dynamicPools.splice(idx, 1);
    dynamicClients.delete(poolId);
    await persistDynamicR2Pools();
    invalidateStorageUsageCache();
    return getStorageUsage(true);
  }

  const validStaticSecondary = [
    'overflow',
    'overflow3',
    'overflow4',
    'overflow5',
    'overflow6',
    'overflow7',
  ];
  if (validStaticSecondary.includes(poolId)) {
    disabledStaticPools.add(poolId);
    await persistDisabledStaticPools();
    invalidateStorageUsageCache();
    return getStorageUsage(true);
  }

  throw new Error('Storage pool not found.');
}

export async function restoreHiddenStaticR2Pools(): Promise<StorageUsageSummary> {
  if (!dynamicPoolsLoaded) {
    await loadDynamicR2PoolsFromDb();
  }
  disabledStaticPools.clear();
  await persistDisabledStaticPools();
  invalidateStorageUsageCache();
  return getStorageUsage(true);
}
