import crypto from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { Readable } from 'stream';
import { pipeline } from 'stream/promises';
import { Worker } from 'worker_threads';
import { GetObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { prisma } from './prisma';

export interface PdfSourceDescriptor {
  cacheKey: string;
  kind: 'R2' | 'LOCAL' | 'REMOTE_URL';
  client?: S3Client;
  bucketName?: string;
  rawKey?: string;
  localPath?: string;
  fetchUrl?: string;
  fileSize?: number;
}

export interface PdfDocumentMeta {
  pageCount: number;
  defaultAspectRatio: number;
  fileSize: number;
}

const CACHE_ROOT = path.join(os.tmpdir(), 'learnix-pdf-page-engine');
const DOCS_CACHE_DIR = path.join(CACHE_ROOT, 'docs');
const PAGES_CACHE_DIR = path.join(CACHE_ROOT, 'pages');
const META_CACHE_DIR = path.join(CACHE_ROOT, 'meta');

fs.mkdirSync(DOCS_CACHE_DIR, { recursive: true });
fs.mkdirSync(PAGES_CACHE_DIR, { recursive: true });
fs.mkdirSync(META_CACHE_DIR, { recursive: true });

const MAX_DOC_DISK_CACHE_BYTES = 550 * 1024 * 1024; // 550 MB rolling SSD cache for raw PDFs
const MAX_PAGE_DISK_CACHE_BYTES = 260 * 1024 * 1024; // 260 MB rolling SSD cache for rendered slide JPEGs
const MAX_HOT_PAGE_RAM_BYTES = 48 * 1024 * 1024; // 48 MB sub-millisecond RAM LRU cache for active pages

interface HotPageEntry {
  buffer: Buffer;
  touchedAt: number;
}

const hotPageRamCache = new Map<string, HotPageEntry>();
let hotPageRamBytes = 0;

const metaMemoryCache = new Map<string, PdfDocumentMeta>();
const inflightDocDownloads = new Map<string, Promise<string>>();
const inflightPageRenders = new Map<string, Promise<Buffer>>();
const backgroundWarmSeen = new Set<string>();

let pdfWorker: Worker | null = null;
let nextJobId = 1;
const pendingWorkerJobs = new Map<
  number,
  { resolve: (val: any) => void; reject: (err: Error) => void }
>();

function resolveWorkerEntry(): { scriptPath: string; execArgv?: string[] } {
  const jsPath = path.join(__dirname, 'pdfPageWorker.js');
  if (fs.existsSync(jsPath)) {
    return { scriptPath: jsPath };
  }
  const tsPath = path.join(__dirname, 'pdfPageWorker.ts');
  return {
    scriptPath: tsPath,
    execArgv: ['--import', 'tsx'],
  };
}

function getOrSpawnWorker(): Worker {
  if (pdfWorker) return pdfWorker;
  const entry = resolveWorkerEntry();
  const w = new Worker(entry.scriptPath, {
    ...(entry.execArgv ? { execArgv: entry.execArgv } : {}),
  });

  w.on('message', (msg: { id: number; ok: boolean; result?: any; error?: string }) => {
    const pending = pendingWorkerJobs.get(msg.id);
    if (!pending) return;
    pendingWorkerJobs.delete(msg.id);
    if (msg.ok) {
      pending.resolve(msg.result);
    } else {
      pending.reject(new Error(msg.error || 'PDF page render failed'));
    }
  });

  w.on('error', (err) => {
    console.warn('[Learnix PDF Server] Worker error, respawning on next job:', err.message);
    pdfWorker = null;
    for (const [id, pending] of pendingWorkerJobs.entries()) {
      pendingWorkerJobs.delete(id);
      pending.reject(err);
    }
  });

  w.on('exit', (code) => {
    if (pdfWorker === w) {
      pdfWorker = null;
    }
    if (code !== 0) {
      for (const [id, pending] of pendingWorkerJobs.entries()) {
        pendingWorkerJobs.delete(id);
        pending.reject(new Error(`PDF worker exited with code ${code}`));
      }
    }
  });

  pdfWorker = w;
  return w;
}

function callPdfWorker<T>(payload: Record<string, unknown>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const id = nextJobId++;
    const worker = getOrSpawnWorker();
    const timer = setTimeout(() => {
      if (pendingWorkerJobs.has(id)) {
        pendingWorkerJobs.delete(id);
        reject(new Error('PDF render worker timed out'));
      }
    }, 90_000);

    pendingWorkerJobs.set(id, {
      resolve: (val) => {
        clearTimeout(timer);
        resolve(val as T);
      },
      reject: (err) => {
        clearTimeout(timer);
        reject(err);
      },
    });

    worker.postMessage({ id, ...payload });
  });
}

function putHotPageInRam(key: string, buffer: Buffer): void {
  if (buffer.length <= 0 || buffer.length > 4 * 1024 * 1024) return;
  const existing = hotPageRamCache.get(key);
  if (existing) {
    hotPageRamBytes -= existing.buffer.length;
    hotPageRamCache.delete(key);
  }
  while (hotPageRamBytes + buffer.length > MAX_HOT_PAGE_RAM_BYTES && hotPageRamCache.size > 0) {
    const oldestKey = hotPageRamCache.keys().next().value;
    if (!oldestKey) break;
    const evicted = hotPageRamCache.get(oldestKey);
    hotPageRamCache.delete(oldestKey);
    if (evicted) hotPageRamBytes -= evicted.buffer.length;
  }
  hotPageRamCache.set(key, { buffer, touchedAt: Date.now() });
  hotPageRamBytes += buffer.length;
}

function getHotPageFromRam(key: string): Buffer | null {
  const hit = hotPageRamCache.get(key);
  if (!hit) return null;
  hotPageRamCache.delete(key);
  hit.touchedAt = Date.now();
  hotPageRamCache.set(key, hit);
  return hit.buffer;
}

function pruneDirectoryIfNeeded(dirPath: string, maxBytes: number, keepPath?: string): void {
  try {
    const names = fs.readdirSync(dirPath);
    let total = 0;
    const items: Array<{ fullPath: string; size: number; mtimeMs: number }> = [];
    for (const name of names) {
      if (name.endsWith('.tmp')) continue;
      const fullPath = path.join(dirPath, name);
      try {
        const st = fs.statSync(fullPath);
        if (st.isFile()) {
          total += st.size;
          items.push({ fullPath, size: st.size, mtimeMs: st.mtimeMs });
        }
      } catch {
        // ignore transient file race
      }
    }
    if (total <= maxBytes) return;
    items.sort((a, b) => a.mtimeMs - b.mtimeMs);
    for (const item of items) {
      if (total <= maxBytes * 0.8) break;
      if (keepPath && path.resolve(item.fullPath) === path.resolve(keepPath)) continue;
      try {
        fs.unlinkSync(item.fullPath);
        total -= item.size;
      } catch {
        // ignore
      }
    }
  } catch {
    // ignore cleanup errors
  }
}

export function hashPdfSourceKey(rawIdentifier: string): string {
  return crypto.createHash('sha256').update(`lx-pdf-v1:${rawIdentifier}`).digest('hex').slice(0, 28);
}

export function normalizeRenderWidthBucket(requestedWidth?: number): number {
  const w = Number(requestedWidth) || 1360;
  if (w >= 1720) return 1920;
  return 1360;
}

async function ensureLocalCachedPdfFile(source: PdfSourceDescriptor): Promise<string> {
  if (source.kind === 'LOCAL' && source.localPath && fs.existsSync(source.localPath)) {
    return source.localPath;
  }

  const cachedPdfPath = path.join(DOCS_CACHE_DIR, `${source.cacheKey}.pdf`);
  if (fs.existsSync(cachedPdfPath)) {
    try {
      const st = fs.statSync(cachedPdfPath);
      if (st.size > 64 && (!source.fileSize || st.size === source.fileSize)) {
        const now = new Date();
        try {
          fs.utimesSync(cachedPdfPath, now, now);
        } catch {
          // ignore
        }
        return cachedPdfPath;
      }
    } catch {
      // re-fetch
    }
  }

  const inflight = inflightDocDownloads.get(source.cacheKey);
  if (inflight) return inflight;

  const downloadPromise = (async () => {
    const tmpPath = `${cachedPdfPath}.${process.pid}.${Date.now()}.tmp`;
    try {
      if (source.kind === 'R2' && source.client && source.bucketName && source.rawKey) {
        const obj = await source.client.send(
          new GetObjectCommand({
            Bucket: source.bucketName,
            Key: source.rawKey,
          })
        );
        if (!obj.Body) {
          throw Object.assign(new Error('Document body missing in storage'), { status: 404 });
        }
        const bodyAny = obj.Body as any;
        const outStream = fs.createWriteStream(tmpPath);
        if (typeof bodyAny.pipe === 'function') {
          await pipeline(bodyAny as NodeJS.ReadableStream, outStream);
        } else if (typeof Readable.fromWeb === 'function' && typeof bodyAny.getReader === 'function') {
          await pipeline(Readable.fromWeb(bodyAny), outStream);
        } else {
          const bytes = Buffer.from(await bodyAny.transformToByteArray());
          fs.writeFileSync(tmpPath, bytes);
        }
      } else if (source.kind === 'REMOTE_URL' && source.fetchUrl) {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 45_000);
        try {
          const resp = await fetch(source.fetchUrl, {
            signal: controller.signal,
            headers: { 'User-Agent': 'LearnixSecureReader/2.0' },
          });
          if (!resp.ok || !resp.body) {
            throw Object.assign(new Error(`Remote PDF unavailable (${resp.status})`), { status: 502 });
          }
          await pipeline(Readable.fromWeb(resp.body as any), fs.createWriteStream(tmpPath));
        } finally {
          clearTimeout(timer);
        }
      } else {
        throw Object.assign(new Error('Unsupported PDF storage descriptor'), { status: 400 });
      }

      const st = fs.statSync(tmpPath);
      if (st.size < 32) {
        throw Object.assign(new Error('Downloaded PDF file is empty'), { status: 404 });
      }
      // Verify %PDF header so non-PDF files fail cleanly back to LXDOC1 handler
      const fd = fs.openSync(tmpPath, 'r');
      const header = Buffer.alloc(8);
      try {
        fs.readSync(fd, header, 0, 8, 0);
      } finally {
        fs.closeSync(fd);
      }
      if (header.indexOf(Buffer.from('%PDF-')) === -1) {
        throw Object.assign(new Error('NOT_A_PDF_BINARY'), { code: 'NOT_A_PDF_BINARY' });
      }

      fs.renameSync(tmpPath, cachedPdfPath);
      pruneDirectoryIfNeeded(DOCS_CACHE_DIR, MAX_DOC_DISK_CACHE_BYTES, cachedPdfPath);
      return cachedPdfPath;
    } catch (err) {
      try {
        if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
      } catch {
        // ignore
      }
      throw err;
    } finally {
      inflightDocDownloads.delete(source.cacheKey);
    }
  })();

  inflightDocDownloads.set(source.cacheKey, downloadPromise);
  return downloadPromise;
}

export async function inspectAndPreparePdfDocument(
  source: PdfSourceDescriptor
): Promise<PdfDocumentMeta> {
  const memMeta = metaMemoryCache.get(source.cacheKey);
  const metaDiskPath = path.join(META_CACHE_DIR, `${source.cacheKey}.json`);
  const cachedPdfPath =
    source.kind === 'LOCAL' && source.localPath
      ? source.localPath
      : path.join(DOCS_CACHE_DIR, `${source.cacheKey}.pdf`);

  if (memMeta && fs.existsSync(cachedPdfPath)) {
    // Trigger background warm of pages 1..3 if not already cached
    void warmPagesInBackground(source, 1, Math.min(3, memMeta.pageCount), 1360);
    return memMeta;
  }

  if (fs.existsSync(metaDiskPath) && fs.existsSync(cachedPdfPath)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(metaDiskPath, 'utf8')) as PdfDocumentMeta;
      if (parsed && parsed.pageCount >= 1) {
        metaMemoryCache.set(source.cacheKey, parsed);
        void warmPagesInBackground(source, 1, Math.min(3, parsed.pageCount), 1360);
        return parsed;
      }
    } catch {
      // recompute
    }
  }

  const localPdfPath = await ensureLocalCachedPdfFile(source);
  const fileSize = fs.statSync(localPdfPath).size;
  const inspected = await callPdfWorker<{ pageCount: number; defaultAspectRatio: number }>({
    type: 'INSPECT',
    pdfPath: localPdfPath,
  });

  const meta: PdfDocumentMeta = {
    pageCount: Math.max(1, inspected.pageCount || 1),
    defaultAspectRatio: inspected.defaultAspectRatio || 16 / 9,
    fileSize,
  };
  metaMemoryCache.set(source.cacheKey, meta);
  try {
    fs.writeFileSync(metaDiskPath, JSON.stringify(meta));
  } catch {
    // ignore
  }

  // Immediately pre-render page 1..4 in background so the client's page 1 request hits instant RAM!
  void warmPagesInBackground(source, 1, Math.min(4, meta.pageCount), 1360);
  return meta;
}

export async function renderPdfPageBuffer(
  source: PdfSourceDescriptor,
  pageNumber: number,
  requestedWidth?: number
): Promise<Buffer> {
  const widthBucket = normalizeRenderWidthBucket(requestedWidth);
  const safePage = Math.max(1, Math.floor(pageNumber || 1));
  const pageKey = `${source.cacheKey}_w${widthBucket}_p${safePage}`;

  // 1. Sub-millisecond RAM LRU hit
  const ramHit = getHotPageFromRam(pageKey);
  if (ramHit) {
    return ramHit;
  }

  // 2. Local SSD rendered JPEG cache hit
  const diskPagePath = path.join(PAGES_CACHE_DIR, `${pageKey}.jpg`);
  if (fs.existsSync(diskPagePath)) {
    try {
      const buf = fs.readFileSync(diskPagePath);
      if (buf.length > 64) {
        putHotPageInRam(pageKey, buf);
        return buf;
      }
    } catch {
      // fall through to render
    }
  }

  // 3. Coalesced background worker render
  const inflight = inflightPageRenders.get(pageKey);
  if (inflight) return inflight;

  const renderPromise = (async () => {
    try {
      const localPdfPath = await ensureLocalCachedPdfFile(source);
      await callPdfWorker({
        type: 'RENDER',
        pdfPath: localPdfPath,
        pageNumber: safePage,
        targetWidth: widthBucket,
        quality: widthBucket > 1500 ? 84 : 86,
        outputPath: diskPagePath,
      });

      const renderedBuf = fs.readFileSync(diskPagePath);
      putHotPageInRam(pageKey, renderedBuf);
      pruneDirectoryIfNeeded(PAGES_CACHE_DIR, MAX_PAGE_DISK_CACHE_BYTES, diskPagePath);
      return renderedBuf;
    } finally {
      inflightPageRenders.delete(pageKey);
    }
  })();

  inflightPageRenders.set(pageKey, renderPromise);
  return renderPromise;
}

export async function warmPagesInBackground(
  source: PdfSourceDescriptor,
  startPage: number,
  endPage: number,
  widthBucket = 1360
): Promise<void> {
  const from = Math.max(1, Math.floor(startPage));
  const to = Math.max(from, Math.floor(endPage));
  for (let p = from; p <= to; p++) {
    const pageKey = `${source.cacheKey}_w${widthBucket}_p${p}`;
    if (hotPageRamCache.has(pageKey)) continue;
    const diskPagePath = path.join(PAGES_CACHE_DIR, `${pageKey}.jpg`);
    if (fs.existsSync(diskPagePath)) {
      try {
        const buf = fs.readFileSync(diskPagePath);
        if (buf.length > 64) putHotPageInRam(pageKey, buf);
        continue;
      } catch {
        // re-render
      }
    }
    try {
      await renderPdfPageBuffer(source, p, widthBucket);
    } catch {
      break;
    }
  }
}

/**
 * Startup & post-upload background prewarmer:
 * Quietly indexes and pre-renders the first 5 pages of existing course PDFs in the background
 * so students experience 0-second instant slide opening without downloading any PDF file.
 */
export function startBackgroundCoursePdfPrewarmer(
  resolveSourceFn: (fileUrl: string) => Promise<PdfSourceDescriptor | null>
): void {
  setTimeout(async () => {
    try {
      const candidateUrls: string[] = [];
      const seenUrls = new Set<string>();

      const notes = await prisma.courseNote.findMany({
        orderBy: { createdAt: 'desc' },
        take: 25,
        select: { fileUrl: true },
      });
      for (const n of notes) {
        if (n.fileUrl && !seenUrls.has(n.fileUrl)) {
          seenUrls.add(n.fileUrl);
          candidateUrls.push(n.fileUrl);
        }
      }

      const lessons = await prisma.lesson.findMany({
        orderBy: { createdAt: 'desc' },
        take: 40,
        select: { resourcesJson: true },
      });
      for (const l of lessons) {
        if (!l.resourcesJson) continue;
        try {
          const arr = JSON.parse(l.resourcesJson);
          if (Array.isArray(arr)) {
            for (const item of arr) {
              const u = typeof item?.fileUrl === 'string' ? item.fileUrl : item?.url;
              if (typeof u === 'string' && u && !seenUrls.has(u)) {
                seenUrls.add(u);
                candidateUrls.push(u);
              }
            }
          }
        } catch {
          // ignore
        }
      }

      let warmedCount = 0;
      for (const rawUrl of candidateUrls.slice(0, 14)) {
        if (backgroundWarmSeen.has(rawUrl)) continue;
        backgroundWarmSeen.add(rawUrl);
        try {
          const src = await resolveSourceFn(rawUrl);
          if (!src) continue;
          const meta = await inspectAndPreparePdfDocument(src);
          await warmPagesInBackground(src, 1, Math.min(5, meta.pageCount), 1360);
          warmedCount++;
        } catch {
          // non-PDF or unreachable URL; skip quietly
        }
      }
      if (warmedCount > 0) {
        console.log(
          `[Learnix PDF Server] Pre-warmed ${warmedCount} course PDF deck(s) into instant page cache`
        );
      }
    } catch (err) {
      console.warn('[Learnix PDF Server] Startup prewarm skipped:', err);
    }
  }, 3500).unref();
}
