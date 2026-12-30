import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { Readable, Transform } from 'stream';
import { pipeline } from 'stream/promises';
import { Response } from 'express';
import { GetObjectCommand, HeadObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import mammoth from 'mammoth';
import { env, isRemotePdfEngineConfigured } from '../config/env';
import {
  getAllActivePoolIds,
  getBucketNameForPool,
  getR2Client,
  R2PoolId,
  resolveR2Target,
  uploadSmallDataFirstFit,
} from './r2';
import {
  hashPdfSourceKey,
  inspectAndPreparePdfDocument,
  normalizeRenderWidthBucket,
  PdfSourceDescriptor,
  renderPdfPageBuffer,
  startBackgroundCoursePdfPrewarmer,
  warmPagesInBackground,
} from './pdfPageServer';

export type SecureDocKind = 'PDF' | 'DOCX' | 'IMAGE';

export interface SealedDocMeta {
  kind: SecureDocKind;
  title: string;
  watermark: string;
  mimeType: string;
}

/**
 * Masks metadata + binary document bytes into an `LXDOC1` envelope so network
 * capture tools, download managers, and browser PDF extensions never see `%PDF`
 * or `.docx` ZIP headers or downloadable URLs.
 *
 * Wire format:
 *   [0..5]   ASCII "LXDOC1"
 *   [6..21]  16-byte random seed
 *   [22..25] uint32 BE metaLen
 *   [26..26+metaLen-1] XOR-masked UTF-8 JSON metadata
 *   [26+metaLen..]     XOR-masked payload bytes (PDF bytes, sanitized DOCX HTML UTF-8, or image bytes)
 */
export function sealLxDoc1Envelope(meta: SealedDocMeta, payload: Buffer): Buffer {
  const magic = Buffer.from('LXDOC1', 'ascii');
  const seed = crypto.randomBytes(16);
  const metaBuf = Buffer.from(JSON.stringify(meta), 'utf8');
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(metaBuf.length, 0);

  const maskTable = new Uint8Array(256);
  for (let i = 0; i < 256; i++) {
    maskTable[i] = (seed[i & 15] * 131 + i * 17 + 0x5a) & 0xff;
  }

  const bodyLen = metaBuf.length + payload.length;
  const maskedBody = Buffer.allocUnsafe(bodyLen);
  for (let i = 0; i < metaBuf.length; i++) {
    maskedBody[i] = metaBuf[i] ^ maskTable[i & 255];
  }
  const offset = metaBuf.length;
  for (let i = 0; i < payload.length; i++) {
    const idx = offset + i;
    maskedBody[idx] = payload[i] ^ maskTable[idx & 255];
  }

  return Buffer.concat([magic, seed, lenBuf, maskedBody]);
}

function sanitizeDocxHtml(rawHtml: string): string {
  return rawHtml
    .replace(/<script[\s\S]*?>[\s\S]*?<\/script>/gi, '')
    .replace(/<iframe[\s\S]*?>[\s\S]*?<\/iframe>/gi, '')
    .replace(/<object[\s\S]*?>[\s\S]*?<\/object>/gi, '')
    .replace(/<embed[\s\S]*?>/gi, '')
    .replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/javascript:/gi, '');
}

async function convertDocxBufferToHtmlBuffer(buf: Buffer): Promise<Buffer> {
  const result = await mammoth.convertToHtml(
    { buffer: buf },
    {
      convertImage: mammoth.images.imgElement(async (image) => {
        const imgBuf = await image.read('base64');
        const ct = image.contentType || 'image/png';
        return { src: `data:${ct};base64,${imgBuf}` };
      }),
    }
  );
  const cleanHtml = sanitizeDocxHtml(result.value || '<p>(Empty document)</p>');
  return Buffer.from(cleanHtml, 'utf8');
}

function normalizeExternalDocFetchUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  const gdriveFileMatch = trimmed.match(/drive\.google\.com\/file\/d\/([a-zA-Z0-9_-]+)/i);
  if (gdriveFileMatch?.[1]) {
    return `https://drive.google.com/uc?export=download&id=${gdriveFileMatch[1]}`;
  }
  const gdocsMatch = trimmed.match(/docs\.google\.com\/document\/d\/([a-zA-Z0-9_-]+)/i);
  if (gdocsMatch?.[1]) {
    return `https://docs.google.com/document/d/${gdocsMatch[1]}/export?format=pdf`;
  }
  const gslidesMatch = trimmed.match(/docs\.google\.com\/presentation\/d\/([a-zA-Z0-9_-]+)/i);
  if (gslidesMatch?.[1]) {
    return `https://docs.google.com/presentation/d/${gslidesMatch[1]}/export/pdf`;
  }
  return trimmed;
}

export function detectDocumentFormatLabel(fileUrl?: string | null): 'PDF' | 'DOCX' | 'IMAGE' | null {
  if (!fileUrl) return null;
  let decoded = fileUrl;
  try {
    decoded = decodeURIComponent(fileUrl);
  } catch {
    // keep raw
  }
  const lower = decoded.toLowerCase();
  if (/\.docx(\?|$)/i.test(lower)) return 'DOCX';
  if (/\.(png|jpe?g|webp)(\?|$)/i.test(lower)) return 'IMAGE';
  return 'PDF';
}

interface ResolvedStorageDocLocation {
  kind: 'R2' | 'LOCAL';
  poolId?: R2PoolId;
  client?: S3Client;
  bucketName?: string;
  rawKey: string;
  localPath?: string;
  fileSize: number;
  contentType: string;
  hintName: string;
}

interface SecureDocRangeSession {
  token: string;
  userId: string;
  location?: ResolvedStorageDocLocation;
  pdfSource?: PdfSourceDescriptor;
  pageCount?: number;
  defaultAspectRatio?: number;
  fileSize: number;
  seedHex: string;
  maskTable: Uint8Array;
  createdAt: number;
  expiresAt: number;
}

export interface SecureDocInitResult {
  mode: 'PDF_PAGE_STREAM' | 'PDF_RANGE_STREAM' | 'LXDOC1_BINARY';
  kind: SecureDocKind;
  title: string;
  watermark: string;
  fileSize: number;
  pageCount?: number;
  defaultAspectRatio?: number;
  seedHex?: string;
  streamToken?: string;
  chunkSize?: number;
}

const DOC_RANGE_SESSION_TTL_MS = 45 * 60 * 1000;
const MAX_DOC_RANGE_CHUNK_BYTES = 4 * 1024 * 1024;
const docRangeSessions = new Map<string, SecureDocRangeSession>();

// ============================================================================
// Stateless AES-256-GCM Document Stream Token (`LXDT1`) + Dedicated Pro PDF Engine RPC
// ============================================================================
interface StatelessDocTokenPayload {
  u: string; // userId
  k: string; // cacheKey
  sk?: string; // internal R2/local storageKey
  ru?: string; // normalized external fetchUrl
  fs: number; // fileSize
  pc?: number; // pageCount
  sd: string; // 32-char hex mask seed
  exp: number; // expiresAtMs
}

const internalDocPresignCache = new Map<string, { url: string; expiresAtMs: number }>();

function getDocTokenKey(): Buffer {
  return crypto
    .createHash('sha256')
    .update(`lx-doc-token-v1:${env.sessionEncryptionSecret}:${env.videoSigningSecret}`, 'utf8')
    .digest();
}

function encodeStatelessDocToken(payload: StatelessDocTokenPayload): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', getDocTokenKey(), iv);
  const enc = Buffer.concat([cipher.update(JSON.stringify(payload), 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `LXDT1.${iv.toString('base64url')}.${enc.toString('base64url')}.${tag.toString('base64url')}`;
}

function decodeStatelessDocToken(token: string): StatelessDocTokenPayload | null {
  if (!token || !token.startsWith('LXDT1.')) return null;
  const parts = token.split('.');
  if (parts.length !== 4) return null;
  try {
    const iv = Buffer.from(parts[1], 'base64url');
    const enc = Buffer.from(parts[2], 'base64url');
    const tag = Buffer.from(parts[3], 'base64url');
    const decipher = crypto.createDecipheriv('aes-256-gcm', getDocTokenKey(), iv);
    decipher.setAuthTag(tag);
    const json = Buffer.concat([decipher.update(enc), decipher.final()]).toString('utf8');
    const parsed = JSON.parse(json) as StatelessDocTokenPayload;
    if (!parsed || typeof parsed.u !== 'string' || typeof parsed.sd !== 'string') return null;
    return parsed;
  } catch {
    return null;
  }
}

async function getOrCreateInternalDocFetchUrl(
  loc?: ResolvedStorageDocLocation,
  remoteUrl?: string
): Promise<string | null> {
  if (remoteUrl && /^https?:\/\//i.test(remoteUrl)) {
    return remoteUrl;
  }
  if (!loc || loc.kind !== 'R2' || !loc.client || !loc.bucketName) {
    return null;
  }
  const cacheId = `${loc.poolId || 'primary'}::${loc.bucketName}::${loc.rawKey}`;
  const now = Date.now();
  const hit = internalDocPresignCache.get(cacheId);
  if (hit && hit.expiresAtMs - now > 15 * 60 * 1000) {
    return hit.url;
  }
  const signedUrl = await getSignedUrl(
    loc.client,
    new GetObjectCommand({ Bucket: loc.bucketName, Key: loc.rawKey }),
    { expiresIn: 7200 }
  );
  if (internalDocPresignCache.size > 1500) {
    const oldest = internalDocPresignCache.keys().next().value;
    if (oldest) internalDocPresignCache.delete(oldest);
  }
  internalDocPresignCache.set(cacheId, {
    url: signedUrl,
    expiresAtMs: now + 7200 * 1000,
  });
  return signedUrl;
}

async function callRemotePdfEngine(
  urlPath: string,
  payload: Record<string, unknown>,
  timeoutMs = 35_000
): Promise<globalThis.Response> {
  const rawBody = Buffer.from(JSON.stringify(payload), 'utf8');
  const tsStr = String(Date.now());
  const bodySha = crypto.createHash('sha256').update(rawBody).digest('hex');
  const sig = crypto
    .createHmac('sha256', env.pdfEngineSecret)
    .update(`POST:${urlPath}:${tsStr}:${bodySha}`, 'utf8')
    .digest('hex');

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(`${env.pdfEngineUrl}${urlPath}`, {
      method: 'POST',
      signal: controller.signal,
      headers: {
        'Content-Type': 'application/json',
        'X-Lx-Pdf-Ts': tsStr,
        'X-Lx-Pdf-Sig': sig,
      },
      body: rawBody,
    });
  } finally {
    clearTimeout(timer);
  }
}

function buildDocMaskTable(seed: Uint8Array): Uint8Array {
  const maskTable = new Uint8Array(256);
  for (let i = 0; i < 256; i++) {
    maskTable[i] = (seed[i & 15] * 131 + i * 17 + 0x5a) & 0xff;
  }
  return maskTable;
}

function extractInternalStorageKey(fileUrl: string): string {
  const trimmed = fileUrl.trim();
  if (trimmed.includes('/courses/media') && trimmed.includes('key=')) {
    const qIdx = trimmed.indexOf('?');
    if (qIdx >= 0) {
      const k = new URLSearchParams(trimmed.slice(qIdx + 1)).get('key');
      if (k) return k.trim();
    }
  }
  if (/^(r2p\d+::|courses\/)/i.test(trimmed)) {
    return trimmed;
  }
  return '';
}

async function resolveInternalStorageDocument(
  storageKey: string
): Promise<ResolvedStorageDocLocation | null> {
  if (!storageKey || storageKey.includes('..') || storageKey.includes('\\')) {
    return null;
  }
  const target = resolveR2Target(storageKey);
  const candidatePools: R2PoolId[] = [
    target.poolId,
    ...getAllActivePoolIds().filter((pid) => pid !== target.poolId),
  ];

  for (const poolId of candidatePools) {
    const client = poolId === target.poolId ? target.client : getR2Client(poolId);
    const bucketName =
      poolId === target.poolId ? target.bucketName : getBucketNameForPool(poolId);
    if (!client || !bucketName) continue;

    try {
      const head = await client.send(
        new HeadObjectCommand({ Bucket: bucketName, Key: target.rawKey })
      );
      const size = Number(head.ContentLength || 0);
      if (size > 0) {
        return {
          kind: 'R2',
          poolId,
          client,
          bucketName,
          rawKey: target.rawKey,
          fileSize: size,
          contentType: head.ContentType || 'application/octet-stream',
          hintName: path.posix.basename(target.rawKey),
        };
      }
    } catch {
      // Try next configured R2 storage pool
    }
  }

  const localPath = path.join(env.localStorageDir, target.rawKey);
  if (fs.existsSync(localPath)) {
    const stat = fs.statSync(localPath);
    if (stat.size > 0) {
      return {
        kind: 'LOCAL',
        rawKey: target.rawKey,
        localPath,
        fileSize: stat.size,
        contentType: 'application/octet-stream',
        hintName: path.basename(localPath),
      };
    }
  }

  return null;
}

export async function resolvePdfSourceForBackgroundServer(
  fileUrl: string
): Promise<{
  pdfSource: PdfSourceDescriptor;
  loc?: ResolvedStorageDocLocation;
} | null> {
  const trimmed = (fileUrl || '').trim();
  if (!trimmed) return null;
  const hintKind = detectDocumentFormatLabel(trimmed) || 'PDF';
  if (hintKind === 'DOCX' || hintKind === 'IMAGE') {
    return null;
  }

  const storageKey = extractInternalStorageKey(trimmed);
  if (storageKey) {
    const loc = await resolveInternalStorageDocument(storageKey);
    if (!loc) return null;
    const lowerName = loc.hintName.toLowerCase();
    const lowerCt = loc.contentType.toLowerCase();
    if (lowerName.endsWith('.docx') || lowerCt.includes('wordprocessingml')) {
      return null;
    }
    if (/\.(png|jpe?g|webp)$/i.test(lowerName) || lowerCt.startsWith('image/')) {
      return null;
    }
    const cacheKey = hashPdfSourceKey(`${loc.kind}:${loc.poolId || 'local'}:${loc.rawKey}:${loc.fileSize}`);
    if (loc.kind === 'R2' && loc.client && loc.bucketName) {
      return {
        loc,
        pdfSource: {
          cacheKey,
          kind: 'R2',
          client: loc.client,
          bucketName: loc.bucketName,
          rawKey: loc.rawKey,
          fileSize: loc.fileSize,
        },
      };
    }
    if (loc.kind === 'LOCAL' && loc.localPath) {
      return {
        loc,
        pdfSource: {
          cacheKey,
          kind: 'LOCAL',
          localPath: loc.localPath,
          fileSize: loc.fileSize,
        },
      };
    }
  }

  if (/^https?:\/\//i.test(trimmed)) {
    const fetchUrl = normalizeExternalDocFetchUrl(trimmed);
    return {
      pdfSource: {
        cacheKey: hashPdfSourceKey(`remote:${fetchUrl}`),
        kind: 'REMOTE_URL',
        fetchUrl,
      },
    };
  }

  return null;
}

export function warmBackgroundCoursePdfStartup(): void {
  // When Dedicated Remote Pro PDF Engine is configured, the main backend never spawns local MuPDF WASM!
  if (isRemotePdfEngineConfigured) return;
  startBackgroundCoursePdfPrewarmer(async (fileUrl) => {
    const resolved = await resolvePdfSourceForBackgroundServer(fileUrl);
    return resolved ? resolved.pdfSource : null;
  });
}

export async function initSecureDocumentSession(params: {
  fileUrl: string;
  title: string;
  watermark: string;
  userId: string;
}): Promise<SecureDocInitResult> {
  const now = Date.now();
  if (docRangeSessions.size > 400) {
    for (const [k, sess] of docRangeSessions.entries()) {
      if (sess.expiresAt <= now) docRangeSessions.delete(k);
    }
  }

  const hintKind = detectDocumentFormatLabel(params.fileUrl) || 'PDF';
  const storageKey = extractInternalStorageKey(params.fileUrl);

  // 0. Dedicated Pro PDF Server Path (0 MB PDF/WASM memory on Main Backend!)
  const resolvedPdf = await resolvePdfSourceForBackgroundServer(params.fileUrl);
  if (isRemotePdfEngineConfigured && resolvedPdf) {
    const internalFetchUrl = await getOrCreateInternalDocFetchUrl(
      resolvedPdf.loc,
      resolvedPdf.pdfSource.fetchUrl
    );
    if (internalFetchUrl) {
      try {
        const resp = await callRemotePdfEngine('/internal/v1/inspect', {
          cacheKey: resolvedPdf.pdfSource.cacheKey,
          fetchUrl: internalFetchUrl,
        });
        const bodyJson = (await resp.json().catch(() => ({}))) as {
          ok?: boolean;
          code?: string;
          pageCount?: number;
          defaultAspectRatio?: number;
          fileSize?: number;
        };

        if (resp.ok && bodyJson.ok && Number(bodyJson.pageCount) >= 1) {
          const seed = crypto.randomBytes(16);
          const seedHex = seed.toString('hex');
          const fileSize = Number(bodyJson.fileSize) || resolvedPdf.loc?.fileSize || 0;
          const pageCount = Math.max(1, Number(bodyJson.pageCount) || 1);
          const defaultAspectRatio = Number(bodyJson.defaultAspectRatio) || 16 / 9;

          const statelessTok = encodeStatelessDocToken({
            u: params.userId,
            k: resolvedPdf.pdfSource.cacheKey,
            ...(storageKey ? { sk: storageKey } : {}),
            ...(resolvedPdf.pdfSource.fetchUrl ? { ru: resolvedPdf.pdfSource.fetchUrl } : {}),
            fs: fileSize,
            pc: pageCount,
            sd: seedHex,
            exp: now + DOC_RANGE_SESSION_TTL_MS,
          });

          return {
            mode: 'PDF_PAGE_STREAM',
            kind: 'PDF',
            title: params.title,
            watermark: params.watermark,
            fileSize,
            pageCount,
            defaultAspectRatio,
            seedHex,
            streamToken: statelessTok,
            chunkSize: 512 * 1024,
          };
        }

        if (bodyJson.code === 'TOO_LARGE_FOR_PAGE_RENDER') {
          const seedHex = crypto.randomBytes(16).toString('hex');
          const fileSize = Number(bodyJson.fileSize) || resolvedPdf.loc?.fileSize || 0;
          const statelessTok = encodeStatelessDocToken({
            u: params.userId,
            k: resolvedPdf.pdfSource.cacheKey,
            ...(storageKey ? { sk: storageKey } : {}),
            ...(resolvedPdf.pdfSource.fetchUrl ? { ru: resolvedPdf.pdfSource.fetchUrl } : {}),
            fs: fileSize,
            sd: seedHex,
            exp: now + DOC_RANGE_SESSION_TTL_MS,
          });
          return {
            mode: 'PDF_RANGE_STREAM',
            kind: 'PDF',
            title: params.title,
            watermark: params.watermark,
            fileSize,
            seedHex,
            streamToken: statelessTok,
            chunkSize: 512 * 1024,
          };
        }

        if (bodyJson.code === 'NOT_A_PDF_BINARY') {
          return {
            mode: 'LXDOC1_BINARY',
            kind: hintKind === 'PDF' ? 'DOCX' : hintKind,
            title: params.title,
            watermark: params.watermark,
            fileSize: resolvedPdf.loc?.fileSize || 0,
          };
        }
      } catch (remoteErr) {
        console.warn('[Learnix PDF Router] Remote PDF Pro server unreachable, using fallback:', remoteErr);
      }
    }
  }

  // 1. Local Fallback Background PDF Page Stream
  if (resolvedPdf) {
    try {
      const pdfMeta = await inspectAndPreparePdfDocument(resolvedPdf.pdfSource);
      const seed = crypto.randomBytes(16);
      const seedHex = seed.toString('hex');
      const token = crypto.randomBytes(24).toString('base64url');
      docRangeSessions.set(token, {
        token,
        userId: params.userId,
        location: resolvedPdf.loc,
        pdfSource: resolvedPdf.pdfSource,
        pageCount: pdfMeta.pageCount,
        defaultAspectRatio: pdfMeta.defaultAspectRatio,
        fileSize: pdfMeta.fileSize,
        seedHex,
        maskTable: buildDocMaskTable(seed),
        createdAt: now,
        expiresAt: now + DOC_RANGE_SESSION_TTL_MS,
      });

      return {
        mode: 'PDF_PAGE_STREAM',
        kind: 'PDF',
        title: params.title,
        watermark: params.watermark,
        fileSize: pdfMeta.fileSize,
        pageCount: pdfMeta.pageCount,
        defaultAspectRatio: pdfMeta.defaultAspectRatio,
        seedHex,
        streamToken: token,
        chunkSize: 512 * 1024,
      };
    } catch (err: any) {
      // If file turned out to be DOCX/Image without extension, fall through cleanly to LXDOC1_BINARY
      if (err?.code !== 'NOT_A_PDF_BINARY') {
        console.warn('[Learnix PDF Server] Falling back from page stream:', err?.message || err);
      }
    }
  }

  if (storageKey) {
    const loc = await resolveInternalStorageDocument(storageKey);
    if (!loc) {
      throw Object.assign(new Error('Document not found in cloud storage'), { status: 404 });
    }
    const lowerName = loc.hintName.toLowerCase();
    const lowerCt = loc.contentType.toLowerCase();
    const isPdf =
      lowerName.endsWith('.pdf') ||
      lowerCt.includes('application/pdf') ||
      (hintKind === 'PDF' && !lowerName.endsWith('.docx'));

    if (isPdf) {
      const seed = crypto.randomBytes(16);
      const seedHex = seed.toString('hex');
      const token = crypto.randomBytes(24).toString('base64url');
      docRangeSessions.set(token, {
        token,
        userId: params.userId,
        location: loc,
        fileSize: loc.fileSize,
        seedHex,
        maskTable: buildDocMaskTable(seed),
        createdAt: now,
        expiresAt: now + DOC_RANGE_SESSION_TTL_MS,
      });

      return {
        mode: 'PDF_RANGE_STREAM',
        kind: 'PDF',
        title: params.title,
        watermark: params.watermark,
        fileSize: loc.fileSize,
        seedHex,
        streamToken: token,
        chunkSize: 512 * 1024,
      };
    }

    return {
      mode: 'LXDOC1_BINARY',
      kind: lowerName.endsWith('.docx') ? 'DOCX' : hintKind,
      title: params.title,
      watermark: params.watermark,
      fileSize: loc.fileSize,
    };
  }

  return {
    mode: 'LXDOC1_BINARY',
    kind: hintKind,
    title: params.title,
    watermark: params.watermark,
    fileSize: 0,
  };
}

export async function streamMaskedPdfPage(params: {
  token: string;
  userId: string;
  pageNumber: number;
  requestedWidth?: number;
  res: Response;
}): Promise<void> {
  const now = Date.now();
  const stateless = decodeStatelessDocToken(params.token);

  if (stateless) {
    if (stateless.exp <= now || stateless.u !== params.userId) {
      params.res.status(403).json({ error: 'Protected slide page session expired.' });
      return;
    }

    let internalFetchUrl: string | null = stateless.ru || null;
    let loc: ResolvedStorageDocLocation | null = null;
    if (!internalFetchUrl && stateless.sk) {
      loc = await resolveInternalStorageDocument(stateless.sk);
      if (loc) {
        internalFetchUrl = await getOrCreateInternalDocFetchUrl(loc);
      }
    }

    if (isRemotePdfEngineConfigured && internalFetchUrl) {
      try {
        const maxPages = Math.max(1, stateless.pc || 1);
        const safePage = Math.max(1, Math.min(maxPages, Math.floor(params.pageNumber || 1)));
        const upstream = await callRemotePdfEngine('/internal/v1/page', {
          cacheKey: stateless.k,
          fetchUrl: internalFetchUrl,
          pageNumber: safePage,
          pageCount: maxPages,
          requestedWidth: Number(params.requestedWidth) || 1360,
          seedHex: stateless.sd,
        });

        if (upstream.ok && upstream.body) {
          params.res.status(200);
          params.res.setHeader('Content-Type', 'application/octet-stream');
          const cl = upstream.headers.get('content-length');
          if (cl) params.res.setHeader('Content-Length', cl);
          params.res.setHeader(
            'Cache-Control',
            'private, no-store, no-cache, must-revalidate, max-age=0'
          );
          params.res.setHeader('X-Content-Type-Options', 'nosniff');
          await pipeline(Readable.fromWeb(upstream.body as any), params.res).catch(() => {});
          return;
        }
      } catch (err) {
        console.warn('[Learnix PDF Router] Remote page stream fallback triggered:', err);
      }
    }

    // Stateless fallback to local renderer if remote engine had a transient hiccup
    const fallbackSource: PdfSourceDescriptor | null = stateless.ru
      ? { cacheKey: stateless.k, kind: 'REMOTE_URL', fetchUrl: stateless.ru }
      : loc && loc.kind === 'R2' && loc.client && loc.bucketName
        ? {
            cacheKey: stateless.k,
            kind: 'R2',
            client: loc.client,
            bucketName: loc.bucketName,
            rawKey: loc.rawKey,
            fileSize: loc.fileSize,
          }
        : loc && loc.kind === 'LOCAL' && loc.localPath
          ? { cacheKey: stateless.k, kind: 'LOCAL', localPath: loc.localPath, fileSize: loc.fileSize }
          : null;

    if (!fallbackSource) {
      params.res.status(404).json({ error: 'Protected slide source unavailable.' });
      return;
    }

    const maxPages = Math.max(1, stateless.pc || 1);
    const safePage = Math.max(1, Math.min(maxPages, Math.floor(params.pageNumber || 1)));
    const widthBucket = normalizeRenderWidthBucket(params.requestedWidth);
    const rawJpg = await renderPdfPageBuffer(fallbackSource, safePage, widthBucket);
    const maskTable = buildDocMaskTable(Buffer.from(stateless.sd, 'hex'));
    const pageSalt = (safePage * 29) & 255;
    const masked = Buffer.allocUnsafe(rawJpg.length);
    for (let i = 0; i < rawJpg.length; i++) {
      masked[i] = rawJpg[i] ^ maskTable[(i + pageSalt) & 255];
    }
    params.res.status(200);
    params.res.setHeader('Content-Type', 'application/octet-stream');
    params.res.setHeader('Content-Length', String(masked.length));
    params.res.setHeader('Cache-Control', 'private, no-store, no-cache, must-revalidate, max-age=0');
    params.res.setHeader('X-Content-Type-Options', 'nosniff');
    params.res.end(masked);
    return;
  }

  const session = docRangeSessions.get(params.token);
  if (!session || session.expiresAt <= now || session.userId !== params.userId || !session.pdfSource) {
    params.res.status(403).json({ error: 'Protected slide page session expired.' });
    return;
  }
  session.expiresAt = now + DOC_RANGE_SESSION_TTL_MS;

  const maxPages = Math.max(1, session.pageCount || 1);
  const safePage = Math.max(1, Math.min(maxPages, Math.floor(params.pageNumber || 1)));
  const widthBucket = normalizeRenderWidthBucket(params.requestedWidth);

  const rawJpg = await renderPdfPageBuffer(session.pdfSource, safePage, widthBucket);

  // Asynchronously pre-render next 4 pages in background worker so scrolling never waits
  if (safePage < maxPages) {
    void warmPagesInBackground(
      session.pdfSource,
      safePage + 1,
      Math.min(maxPages, safePage + 4),
      widthBucket
    );
  }

  const maskTable = session.maskTable;
  const pageSalt = (safePage * 29) & 255;
  const masked = Buffer.allocUnsafe(rawJpg.length);
  for (let i = 0; i < rawJpg.length; i++) {
    masked[i] = rawJpg[i] ^ maskTable[(i + pageSalt) & 255];
  }

  params.res.status(200);
  params.res.setHeader('Content-Type', 'application/octet-stream');
  params.res.setHeader('Content-Length', String(masked.length));
  params.res.setHeader('Cache-Control', 'private, no-store, no-cache, must-revalidate, max-age=0');
  params.res.setHeader('X-Content-Type-Options', 'nosniff');
  params.res.end(masked);
}

export async function streamMaskedDocumentRange(params: {
  token: string;
  userId: string;
  start: number;
  end: number;
  res: Response;
}): Promise<void> {
  const now = Date.now();
  const stateless = decodeStatelessDocToken(params.token);

  if (stateless) {
    if (stateless.exp <= now || stateless.u !== params.userId) {
      params.res.status(403).json({ error: 'Protected document stream session expired.' });
      return;
    }

    let internalFetchUrl: string | null = stateless.ru || null;
    let loc: ResolvedStorageDocLocation | null = null;
    if (!internalFetchUrl && stateless.sk) {
      loc = await resolveInternalStorageDocument(stateless.sk);
      if (loc) {
        internalFetchUrl = await getOrCreateInternalDocFetchUrl(loc);
      }
    }

    if (isRemotePdfEngineConfigured && internalFetchUrl) {
      try {
        const upstream = await callRemotePdfEngine('/internal/v1/range', {
          cacheKey: stateless.k,
          fetchUrl: internalFetchUrl,
          start: params.start,
          end: params.end,
          fileSize: stateless.fs || loc?.fileSize || 0,
          seedHex: stateless.sd,
        });
        if (upstream.ok && upstream.body) {
          params.res.status(200);
          params.res.setHeader('Content-Type', 'application/octet-stream');
          const cl = upstream.headers.get('content-length');
          if (cl) params.res.setHeader('Content-Length', cl);
          params.res.setHeader(
            'Cache-Control',
            'private, no-store, no-cache, must-revalidate, max-age=0'
          );
          params.res.setHeader('X-Content-Type-Options', 'nosniff');
          await pipeline(Readable.fromWeb(upstream.body as any), params.res).catch(() => {});
          return;
        }
      } catch (err) {
        console.warn('[Learnix PDF Router] Remote range stream fallback triggered:', err);
      }
    }
  }

  const session = docRangeSessions.get(params.token);
  if (!session || session.expiresAt <= now || session.userId !== params.userId) {
    params.res.status(403).json({ error: 'Protected document stream session expired.' });
    return;
  }
  session.expiresAt = now + DOC_RANGE_SESSION_TTL_MS;

  const total = session.fileSize;
  const safeStart = Math.max(0, Math.min(total - 1, Math.floor(params.start || 0)));
  const requestedEnd =
    Number.isFinite(params.end) && params.end >= safeStart
      ? Math.floor(params.end)
      : safeStart + 512 * 1024 - 1;
  const safeEnd = Math.min(
    total - 1,
    requestedEnd,
    safeStart + MAX_DOC_RANGE_CHUNK_BYTES - 1
  );
  const expectedLen = safeEnd - safeStart + 1;

  let globalOffset = safeStart;
  const maskTable = session.maskTable;
  const xorStream = new Transform({
    transform(chunk: Buffer, _encoding, callback) {
      const out = Buffer.allocUnsafe(chunk.length);
      for (let i = 0; i < chunk.length; i++) {
        out[i] = chunk[i] ^ maskTable[(globalOffset + i) & 255];
      }
      globalOffset += chunk.length;
      callback(null, out);
    },
  });

  const setChunkHeaders = () => {
    params.res.status(200);
    params.res.setHeader('Content-Type', 'application/octet-stream');
    params.res.setHeader('Content-Length', String(expectedLen));
    params.res.setHeader('Cache-Control', 'private, no-store, no-cache, must-revalidate, max-age=0');
    params.res.setHeader('X-Content-Type-Options', 'nosniff');
  };

  if (session.location && session.location.kind === 'R2' && session.location.client && session.location.bucketName) {
    const obj = await session.location.client.send(
      new GetObjectCommand({
        Bucket: session.location.bucketName,
        Key: session.location.rawKey,
        Range: `bytes=${safeStart}-${safeEnd}`,
      })
    );
    if (!obj.Body) {
      params.res.status(404).json({ error: 'Document chunk unavailable.' });
      return;
    }
    setChunkHeaders();
    const bodyAny = obj.Body as any;
    if (typeof bodyAny.pipe === 'function') {
      (bodyAny as NodeJS.ReadableStream).pipe(xorStream).pipe(params.res);
      return;
    }
    if (typeof Readable.fromWeb === 'function' && typeof bodyAny.getReader === 'function') {
      Readable.fromWeb(bodyAny).pipe(xorStream).pipe(params.res);
      return;
    }
    const rawBytes = Buffer.from(await bodyAny.transformToByteArray());
    xorStream.end(rawBytes);
    xorStream.pipe(params.res);
    return;
  }

  if (session.location && session.location.kind === 'LOCAL' && session.location.localPath) {
    setChunkHeaders();
    fs.createReadStream(session.location.localPath, { start: safeStart, end: safeEnd })
      .pipe(xorStream)
      .pipe(params.res);
    return;
  }

  params.res.status(404).json({ error: 'Document source unavailable.' });
}

async function loadRawDocumentBytes(fileUrl: string): Promise<{ bytes: Buffer; hintName: string; contentType: string }> {
  const trimmed = fileUrl.trim();

  const storageKey = extractInternalStorageKey(trimmed);

  if (storageKey) {
    if (storageKey.includes('..') || storageKey.includes('\\')) {
      throw Object.assign(new Error('Invalid storage document key'), { status: 400 });
    }
    const loc = await resolveInternalStorageDocument(storageKey);
    if (loc && loc.kind === 'R2' && loc.client && loc.bucketName) {
      const obj = await loc.client.send(
        new GetObjectCommand({ Bucket: loc.bucketName, Key: loc.rawKey })
      );
      if (!obj.Body || typeof (obj.Body as any).transformToByteArray !== 'function') {
        throw Object.assign(new Error('Document not found in cloud storage'), { status: 404 });
      }
      const arr = await (obj.Body as any).transformToByteArray();
      return {
        bytes: Buffer.from(arr),
        hintName: loc.hintName,
        contentType: obj.ContentType || loc.contentType || 'application/octet-stream',
      };
    }

    if (loc && loc.kind === 'LOCAL' && loc.localPath) {
      return {
        bytes: fs.readFileSync(loc.localPath),
        hintName: loc.hintName,
        contentType: 'application/octet-stream',
      };
    }

    throw Object.assign(new Error('Document not found'), { status: 404 });
  }

  // 2. External HTTP(S) document URL fetched server-side so raw URL never leaks to client
  if (/^https?:\/\//i.test(trimmed)) {
    const fetchUrl = normalizeExternalDocFetchUrl(trimmed);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 30_000);
    try {
      const resp = await fetch(fetchUrl, {
        signal: controller.signal,
        headers: {
          'User-Agent': 'LearnixSecureReader/1.0',
        },
      });
      if (!resp.ok) {
        throw Object.assign(new Error(`Unable to load document (${resp.status})`), { status: 502 });
      }
      const ab = await resp.arrayBuffer();
      return {
        bytes: Buffer.from(ab),
        hintName: fetchUrl.split('?')[0].split('/').pop() || 'document.pdf',
        contentType: resp.headers.get('content-type') || 'application/octet-stream',
      };
    } finally {
      clearTimeout(timer);
    }
  }

  throw Object.assign(new Error('Unsupported document source'), { status: 400 });
}

export async function resolveAndSealDocument(params: {
  fileUrl: string;
  title: string;
  watermark: string;
}): Promise<Buffer> {
  if (isRemotePdfEngineConfigured) {
    try {
      const trimmed = params.fileUrl.trim();
      const storageKey = extractInternalStorageKey(trimmed);
      let fetchUrl: string | null = null;
      let cacheKey = '';
      let hintName = 'document';
      let contentType = 'application/octet-stream';

      if (storageKey) {
        const loc = await resolveInternalStorageDocument(storageKey);
        if (loc) {
          fetchUrl = await getOrCreateInternalDocFetchUrl(loc);
          cacheKey = hashPdfSourceKey(`seal:${loc.poolId || 'p'}:${loc.rawKey}:${loc.fileSize}`);
          hintName = loc.hintName;
          contentType = loc.contentType;
        }
      } else if (/^https?:\/\//i.test(trimmed)) {
        fetchUrl = normalizeExternalDocFetchUrl(trimmed);
        cacheKey = hashPdfSourceKey(`seal-remote:${fetchUrl}`);
        hintName = fetchUrl.split('?')[0].split('/').pop() || 'document';
      }

      if (fetchUrl && cacheKey) {
        const resp = await callRemotePdfEngine(
          '/internal/v1/seal-doc',
          {
            cacheKey,
            fetchUrl,
            title: params.title,
            watermark: params.watermark,
            hintName,
            contentType,
          },
          45_000
        );
        if (resp.ok) {
          const ab = await resp.arrayBuffer();
          if (ab.byteLength > 26) {
            return Buffer.from(ab);
          }
        }
      }
    } catch (err) {
      console.warn('[Learnix PDF Router] Remote seal-doc fallback triggered:', err);
    }
  }

  const { bytes, hintName, contentType } = await loadRawDocumentBytes(params.fileUrl);
  if (!bytes || bytes.length === 0) {
    throw Object.assign(new Error('Document is empty'), { status: 404 });
  }

  const lowerName = hintName.toLowerCase();
  const lowerCt = contentType.toLowerCase();

  const isPdfMagic = bytes.length >= 5 && bytes.subarray(0, 5).toString('ascii') === '%PDF-';
  const isZipMagic =
    bytes.length >= 4 &&
    bytes[0] === 0x50 &&
    bytes[1] === 0x4b &&
    bytes[2] === 0x03 &&
    bytes[3] === 0x04;
  const isPngMagic =
    bytes.length >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47;
  const isJpegMagic = bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  const isWebpMagic =
    bytes.length >= 12 &&
    bytes.subarray(0, 4).toString('ascii') === 'RIFF' &&
    bytes.subarray(8, 12).toString('ascii') === 'WEBP';

  if (isPdfMagic || lowerCt.includes('application/pdf') || lowerName.endsWith('.pdf')) {
    return sealLxDoc1Envelope(
      {
        kind: 'PDF',
        title: params.title,
        watermark: params.watermark,
        mimeType: 'application/pdf',
      },
      bytes
    );
  }

  if (
    isZipMagic ||
    lowerName.endsWith('.docx') ||
    lowerCt.includes('wordprocessingml') ||
    lowerCt.includes('msword')
  ) {
    const htmlBuf = await convertDocxBufferToHtmlBuffer(bytes);
    return sealLxDoc1Envelope(
      {
        kind: 'DOCX',
        title: params.title,
        watermark: params.watermark,
        mimeType: 'text/html; charset=utf-8',
      },
      htmlBuf
    );
  }

  if (isPngMagic || isJpegMagic || isWebpMagic || lowerCt.startsWith('image/')) {
    const imgMime = isPngMagic
      ? 'image/png'
      : isWebpMagic
        ? 'image/webp'
        : lowerCt.startsWith('image/')
          ? lowerCt.split(';')[0]
          : 'image/jpeg';
    return sealLxDoc1Envelope(
      {
        kind: 'IMAGE',
        title: params.title,
        watermark: params.watermark,
        mimeType: imgMime,
      },
      bytes
    );
  }

  // Fallback: if plain text or HTML document, wrap safely into DOCX-style sheet HTML
  const escaped = bytes
    .toString('utf8')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/\r?\n/g, '<br/>');
  return sealLxDoc1Envelope(
    {
      kind: 'DOCX',
      title: params.title,
      watermark: params.watermark,
      mimeType: 'text/html; charset=utf-8',
    },
    Buffer.from(`<p>${escaped}</p>`, 'utf8')
  );
}

function decodeHtmlEntities(str: string): string {
  return str
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&#(\d+);/g, (_m, code) => String.fromCharCode(Number(code)))
    .trim();
}

function extractMetaContent(html: string, keys: string[]): string | null {
  for (const key of keys) {
    const escaped = key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re1 = new RegExp(
      `<meta[^>]+(?:property|name|itemprop)=["']${escaped}["'][^>]+content=["']([^"']+)["']`,
      'i'
    );
    const m1 = re1.exec(html);
    if (m1?.[1]) return decodeHtmlEntities(m1[1]);

    const re2 = new RegExp(
      `<meta[^>]+content=["']([^"']+)["'][^>]+(?:property|name|itemprop)=["']${escaped}["']`,
      'i'
    );
    const m2 = re2.exec(html);
    if (m2?.[1]) return decodeHtmlEntities(m2[1]);
  }
  return null;
}

function cleanFilenameToTitle(rawUrl: string): string | null {
  try {
    const u = new URL(rawUrl);
    const seg = decodeURIComponent(u.pathname.split('/').filter(Boolean).pop() || '');
    const stripped = seg
      .replace(/\.(mp4|mkv|webm|mov|m3u8|ts|avi)$/i, '')
      .replace(/[_-]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    if (stripped.length >= 2 && !/^(index|master|playlist|video|stream|playback)$/i.test(stripped)) {
      return stripped;
    }
  } catch {
    // ignore URL parse error
  }
  return null;
}

/**
 * Extracts video `title` and `thumbnailUrl` when a link is uploaded or inspected via Server-Side API / Admin Panel.
 * Supports YouTube/Vimeo oEmbed, HTML OpenGraph/Twitter/JSON-LD VideoObject tags, Content-Disposition filenames,
 * and URL path titles.
 */
export async function extractRemoteVideoMetadata(rawUrl: string): Promise<{
  title: string | null;
  thumbnailUrl: string | null;
  directVideoUrl: string | null;
  isHls: boolean;
}> {
  const url = rawUrl.trim();
  if (!/^https?:\/\//i.test(url)) {
    return { title: null, thumbnailUrl: null, directVideoUrl: null, isHls: false };
  }

  // 1. YouTube / youtu.be oEmbed + high-res thumbnail extraction
  const ytMatch = url.match(
    /(?:youtube\.com\/(?:watch\?v=|shorts\/|embed\/|live\/)|youtu\.be\/)([a-zA-Z0-9_-]{11})/i
  );
  if (ytMatch?.[1]) {
    const vid = ytMatch[1];
    let ytTitle: string | null = null;
    let ytThumb: string | null = `https://i.ytimg.com/vi/${vid}/maxresdefault.jpg`;
    try {
      const oe = await fetch(
        `https://www.youtube.com/oembed?url=${encodeURIComponent(`https://www.youtube.com/watch?v=${vid}`)}&format=json`
      );
      if (oe.ok) {
        const j = (await oe.json()) as { title?: string; thumbnail_url?: string };
        if (j.title?.trim()) ytTitle = j.title.trim();
        if (j.thumbnail_url?.trim()) {
          // Verify if maxresdefault exists, otherwise use oEmbed hqdefault
          const headMax = await fetch(ytThumb, { method: 'HEAD' }).catch(() => null);
          if (!headMax || !headMax.ok) {
            ytThumb = j.thumbnail_url.trim();
          }
        }
      }
    } catch {
      // fallback to default ytThumb
    }
    return {
      title: ytTitle,
      thumbnailUrl: ytThumb,
      directVideoUrl: null,
      isHls: false,
    };
  }

  // 2. Vimeo oEmbed
  if (/vimeo\.com\//i.test(url)) {
    try {
      const oe = await fetch(`https://vimeo.com/api/oembed.json?url=${encodeURIComponent(url)}`);
      if (oe.ok) {
        const j = (await oe.json()) as { title?: string; thumbnail_url?: string };
        return {
          title: j.title?.trim() || cleanFilenameToTitle(url),
          thumbnailUrl: j.thumbnail_url?.trim() || null,
          directVideoUrl: null,
          isHls: false,
        };
      }
    } catch {
      // continue to generic inspection
    }
  }

  const lowerPath = url.split('?')[0].toLowerCase();
  if (lowerPath.endsWith('.m3u8')) {
    return {
      title: cleanFilenameToTitle(url),
      thumbnailUrl: null,
      directVideoUrl: url,
      isHls: true,
    };
  }

  if (/\.(mp4|mkv|webm|mov)(\?|$)/i.test(url)) {
    return {
      title: cleanFilenameToTitle(url),
      thumbnailUrl: null,
      directVideoUrl: url,
      isHls: false,
    };
  }

  // 3. Probe URL headers / HTML OpenGraph & JSON-LD metadata (reads at most 160 KB, immediately aborts if binary video)
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12_000);
  try {
    const resp = await fetch(url, {
      signal: controller.signal,
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
        Accept: 'text/html,application/xhtml+xml,video/*,*/*;q=0.8',
      },
    });
    const ct = (resp.headers.get('content-type') || '').toLowerCase();
    const disp = resp.headers.get('content-disposition') || '';
    const dispMatch = disp.match(/filename\*?=(?:UTF-8'')?["']?([^"';\r\n]+)["']?/i);
    const dispTitle = dispMatch?.[1]
      ? decodeURIComponent(dispMatch[1]).replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim()
      : null;

    if (ct.startsWith('video/') || ct.includes('mpegurl')) {
      controller.abort();
      return {
        title: dispTitle || cleanFilenameToTitle(url),
        thumbnailUrl: null,
        directVideoUrl: url,
        isHls: ct.includes('mpegurl'),
      };
    }

    if (ct.includes('text/html') && resp.body) {
      const reader = resp.body.getReader();
      const chunks: Buffer[] = [];
      let total = 0;
      while (total < 160 * 1024) {
        const { done, value } = await reader.read();
        if (done || !value) break;
        chunks.push(Buffer.from(value));
        total += value.byteLength;
        const partial = Buffer.concat(chunks, total).toString('utf8');
        if (/<\/head>/i.test(partial)) break;
      }
      controller.abort();
      const html = Buffer.concat(chunks, total).toString('utf8');

      let ogTitle = extractMetaContent(html, ['og:title', 'twitter:title', 'title']);
      if (!ogTitle) {
        const titleTag = /<title[^>]*>([^<]+)<\/title>/i.exec(html);
        if (titleTag?.[1]) ogTitle = decodeHtmlEntities(titleTag[1]);
      }

      let ogThumb = extractMetaContent(html, [
        'og:image:secure_url',
        'og:image',
        'twitter:image',
        'thumbnailUrl',
      ]);
      let ogVideo = extractMetaContent(html, [
        'og:video:secure_url',
        'og:video:url',
        'og:video',
        'contentUrl',
      ]);

      // Check JSON-LD VideoObject if present
      const ldMatches = html.match(/<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi);
      if (ldMatches) {
        for (const block of ldMatches) {
          const inner = block.replace(/^<script[^>]*>/i, '').replace(/<\/script>$/i, '').trim();
          try {
            const parsed = JSON.parse(inner);
            const items = Array.isArray(parsed) ? parsed : [parsed];
            for (const item of items) {
              if (item && typeof item === 'object') {
                if (!ogTitle && typeof item.name === 'string') ogTitle = item.name.trim();
                if (!ogThumb) {
                  if (typeof item.thumbnailUrl === 'string') ogThumb = item.thumbnailUrl;
                  else if (Array.isArray(item.thumbnailUrl) && typeof item.thumbnailUrl[0] === 'string') {
                    ogThumb = item.thumbnailUrl[0];
                  }
                }
                if (!ogVideo && typeof item.contentUrl === 'string') ogVideo = item.contentUrl;
              }
            }
          } catch {
            // ignore malformed ld+json
          }
        }
      }

      if (ogThumb && !/^https?:\/\//i.test(ogThumb)) {
        try {
          ogThumb = new URL(ogThumb, url).toString();
        } catch {
          ogThumb = null;
        }
      }
      if (ogVideo && !/^https?:\/\//i.test(ogVideo)) {
        try {
          ogVideo = new URL(ogVideo, url).toString();
        } catch {
          ogVideo = null;
        }
      }

      return {
        title: ogTitle || dispTitle || cleanFilenameToTitle(url),
        thumbnailUrl: ogThumb || null,
        directVideoUrl:
          ogVideo && /\.(mp4|mkv|webm|mov|m3u8)(\?|$)/i.test(ogVideo) ? ogVideo : null,
        isHls: Boolean(ogVideo && /\.m3u8(\?|$)/i.test(ogVideo)),
      };
    }
  } catch {
    // ignore network timeout/abort
  } finally {
    clearTimeout(timer);
  }

  return {
    title: cleanFilenameToTitle(url),
    thumbnailUrl: null,
    directVideoUrl: null,
    isHls: false,
  };
}

/**
 * Downloads a remote `http(s)://` thumbnail image and stores it permanently into the first available
 * Cloudflare R2 storage pool, returning the internal `/api/courses/media?key=...` URL.
 */
export async function ingestRemoteThumbnailToR2(
  remoteImageUrl: string,
  folderHint = 'general'
): Promise<string | null> {
  const trimmed = remoteImageUrl.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith('/api/courses/media?key=') || trimmed.startsWith('/')) {
    return trimmed;
  }
  if (!/^https?:\/\//i.test(trimmed)) return null;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15_000);
  try {
    const resp = await fetch(trimmed, {
      signal: controller.signal,
      headers: { 'User-Agent': 'LearnixMediaBot/1.0' },
    });
    if (!resp.ok) return trimmed;
    const ct = (resp.headers.get('content-type') || 'image/jpeg').split(';')[0].trim().toLowerCase();
    if (!ct.startsWith('image/')) return trimmed;

    const ab = await resp.arrayBuffer();
    if (ab.byteLength === 0 || ab.byteLength > 15 * 1024 * 1024) return trimmed;

    const ext = ct.includes('png') ? 'png' : ct.includes('webp') ? 'webp' : 'jpg';
    const safeFolder = folderHint.replace(/[^a-zA-Z0-9_-]/g, '_') || 'general';
    const rawKey = `courses/${safeFolder}/thumbnails/${Date.now()}-link-thumb.${ext}`;
    const stored = await uploadSmallDataFirstFit({
      rawKey,
      buffer: Buffer.from(ab),
      contentType: ct,
    });
    return `/api/courses/media?key=${encodeURIComponent(stored.objectKey)}`;
  } catch {
    return trimmed;
  } finally {
    clearTimeout(timer);
  }
}
