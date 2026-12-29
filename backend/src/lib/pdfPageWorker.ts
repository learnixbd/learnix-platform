import fs from 'fs';
import { parentPort } from 'worker_threads';

interface InspectJob {
  id: number;
  type: 'INSPECT';
  pdfPath: string;
}

interface RenderJob {
  id: number;
  type: 'RENDER';
  pdfPath: string;
  pageNumber: number; // 1-based
  targetWidth: number;
  quality: number;
  outputPath: string;
}

type WorkerJob = InspectJob | RenderJob;

interface CachedOpenPdf {
  pdfPath: string;
  mtimeMs: number;
  doc: any;
  pageCount: number;
  defaultAspectRatio: number;
  lastUsedAt: number;
}

// Preserve native ESM dynamic import() even when TypeScript compiles to CommonJS
const loadMupdfModule = (): Promise<any> =>
  // eslint-disable-next-line no-new-func
  new Function('return import("mupdf")')();

let mupdfPromise: Promise<any> | null = null;
function getMupdf(): Promise<any> {
  if (!mupdfPromise) {
    mupdfPromise = loadMupdfModule();
  }
  return mupdfPromise;
}

const MAX_OPEN_DOCS = 2;
const openDocs = new Map<string, CachedOpenPdf>();

function destroyDocQuietly(doc: any): void {
  if (!doc) return;
  try {
    if (typeof doc.destroy === 'function') {
      doc.destroy();
    }
  } catch {
    // ignore WASM handle cleanup errors
  }
}

function evictOverflowDocs(): void {
  while (openDocs.size > MAX_OPEN_DOCS) {
    let oldestKey: string | null = null;
    let oldestTs = Infinity;
    for (const [k, entry] of openDocs.entries()) {
      if (entry.lastUsedAt < oldestTs) {
        oldestTs = entry.lastUsedAt;
        oldestKey = k;
      }
    }
    if (!oldestKey) break;
    const evicted = openDocs.get(oldestKey);
    openDocs.delete(oldestKey);
    destroyDocQuietly(evicted?.doc);
  }
}

async function getOrOpenPdf(pdfPath: string): Promise<CachedOpenPdf> {
  const stat = fs.statSync(pdfPath);
  const existing = openDocs.get(pdfPath);
  if (existing && existing.mtimeMs === stat.mtimeMs) {
    existing.lastUsedAt = Date.now();
    return existing;
  }
  if (existing) {
    openDocs.delete(pdfPath);
    destroyDocQuietly(existing.doc);
  }

  const mupdf = await getMupdf();
  const rawBuf = fs.readFileSync(pdfPath);
  const doc = mupdf.Document.openDocument(rawBuf, 'application/pdf');
  const pageCount = Math.max(1, Number(doc.countPages()) || 1);

  let defaultAspectRatio = 16 / 9;
  try {
    const p0 = doc.loadPage(0);
    const bounds = p0.getBounds();
    const w = Math.max(1, Number(bounds[2]) - Number(bounds[0]));
    const h = Math.max(1, Number(bounds[3]) - Number(bounds[1]));
    defaultAspectRatio = Number((w / h).toFixed(4));
    if (typeof p0.destroy === 'function') p0.destroy();
  } catch {
    // fallback default aspect ratio
  }

  const entry: CachedOpenPdf = {
    pdfPath,
    mtimeMs: stat.mtimeMs,
    doc,
    pageCount,
    defaultAspectRatio,
    lastUsedAt: Date.now(),
  };
  openDocs.set(pdfPath, entry);
  evictOverflowDocs();
  return entry;
}

async function handleJob(job: WorkerJob): Promise<any> {
  if (job.type === 'INSPECT') {
    const opened = await getOrOpenPdf(job.pdfPath);
    return {
      pageCount: opened.pageCount,
      defaultAspectRatio: opened.defaultAspectRatio,
    };
  }

  if (job.type === 'RENDER') {
    const mupdf = await getMupdf();
    const opened = await getOrOpenPdf(job.pdfPath);
    const clampedIndex = Math.max(0, Math.min(opened.pageCount - 1, job.pageNumber - 1));
    const page = opened.doc.loadPage(clampedIndex);
    try {
      const bounds = page.getBounds();
      const baseW = Math.max(1, Number(bounds[2]) - Number(bounds[0]));
      const baseH = Math.max(1, Number(bounds[3]) - Number(bounds[1]));
      const desiredW = Math.max(640, Math.min(2200, job.targetWidth || 1360));
      let scale = desiredW / baseW;
      // Cap ultra-tall pages so single pixmap height never exceeds 3000px
      if (baseH * scale > 3000) {
        scale = 3000 / baseH;
      }

      const pixmap = page.toPixmap(
        mupdf.Matrix.scale(scale, scale),
        mupdf.ColorSpace.DeviceRGB,
        false,
        true
      );
      try {
        const quality = Math.max(65, Math.min(92, job.quality || 85));
        const jpgUint8: Uint8Array = pixmap.asJPEG(quality, false);
        const outBuf = Buffer.from(jpgUint8.buffer, jpgUint8.byteOffset, jpgUint8.byteLength);
        const tmpOut = `${job.outputPath}.${process.pid}.${job.id}.tmp`;
        fs.writeFileSync(tmpOut, outBuf);
        fs.renameSync(tmpOut, job.outputPath);
        return {
          byteLength: outBuf.length,
          width: Math.round(baseW * scale),
          height: Math.round(baseH * scale),
        };
      } finally {
        if (typeof pixmap.destroy === 'function') pixmap.destroy();
      }
    } finally {
      if (typeof page.destroy === 'function') page.destroy();
    }
  }

  throw new Error('Unknown PDF worker job type');
}

if (parentPort) {
  let chain: Promise<void> = Promise.resolve();
  parentPort.on('message', (job: WorkerJob) => {
    chain = chain
      .then(async () => {
        try {
          const result = await handleJob(job);
          parentPort?.postMessage({ id: job.id, ok: true, result });
        } catch (err) {
          parentPort?.postMessage({
            id: job.id,
            ok: false,
            error: err instanceof Error ? err.message : String(err),
          });
        }
      })
      .catch(() => {});
  });
}
