import fs from 'fs';
import mammoth from 'mammoth';

/**
 * Ephemeral Isolated Child Process for MuPDF WASM & Mammoth DOCX Rendering.
 *
 * Why a separate OS child process (`child_process.fork`) instead of in-process or long-lived worker_threads:
 * - WebAssembly linear memory (`WebAssembly.Memory.grow`) NEVER shrinks back to the OS inside a running V8 isolate.
 * - By running MuPDF inside this disposable child process with `--max-old-space-size=210` and recycling
 *   the entire process (`SIGKILL`) every ~35 jobs, when RSS > 215 MB, or after 25s of idle time,
 *   the Linux kernel reclaims 100.0% of WASM + C++ + V8 heap pages with zero fragmentation and zero memory leaks!
 */

export type ChildJobRequest =
  | {
      id: number;
      type: 'INSPECT';
      pdfPath: string;
    }
  | {
      id: number;
      type: 'RENDER';
      pdfPath: string;
      pageNumber: number;
      targetWidth: number;
      quality: number;
      outputPath: string;
    }
  | {
      id: number;
      type: 'DOCX_HTML';
      docxPath: string;
      outputPath: string;
    };

export interface ChildJobResponse {
  id: number;
  ok: boolean;
  result?: Record<string, unknown>;
  error?: string;
  code?: string;
  rssBytes: number;
}

interface CachedOpenPdf {
  pdfPath: string;
  mtimeMs: number;
  doc: any;
  pageCount: number;
  defaultAspectRatio: number;
}

// Keep native ESM `import("mupdf")` intact when compiled to CommonJS
const loadMupdfEsm = (): Promise<any> =>
  // eslint-disable-next-line no-new-func
  new Function('return import("mupdf")')();

let mupdfPromise: Promise<any> | null = null;
let currentOpenPdf: CachedOpenPdf | null = null;

function getMupdf(): Promise<any> {
  if (!mupdfPromise) {
    mupdfPromise = loadMupdfEsm();
  }
  return mupdfPromise;
}

function destroyCurrentDoc(): void {
  if (!currentOpenPdf) return;
  const doc = currentOpenPdf.doc;
  currentOpenPdf = null;
  try {
    if (doc && typeof doc.destroy === 'function') {
      doc.destroy();
    }
  } catch {
    // ignore WASM handle disposal error
  }
  if (typeof global.gc === 'function') {
    try {
      global.gc();
    } catch {
      // ignore
    }
  }
}

async function openSinglePdf(pdfPath: string): Promise<CachedOpenPdf> {
  const stat = await fs.promises.stat(pdfPath);
  if (
    currentOpenPdf &&
    currentOpenPdf.pdfPath === pdfPath &&
    currentOpenPdf.mtimeMs === stat.mtimeMs
  ) {
    return currentOpenPdf;
  }

  // Strictly keep at most 1 PDF open in WASM linear memory at a time
  destroyCurrentDoc();

  const mupdf = await getMupdf();
  const rawBuf = await fs.promises.readFile(pdfPath);
  const doc = mupdf.Document.openDocument(rawBuf, 'application/pdf');
  const pageCount = Math.max(1, Number(doc.countPages()) || 1);

  let defaultAspectRatio = 16 / 9;
  let p0: any = null;
  try {
    p0 = doc.loadPage(0);
    const bounds = p0.getBounds();
    const w = Math.max(1, Number(bounds[2]) - Number(bounds[0]));
    const h = Math.max(1, Number(bounds[3]) - Number(bounds[1]));
    defaultAspectRatio = Number((w / h).toFixed(4));
  } catch {
    // fallback 16:9
  } finally {
    try {
      if (p0 && typeof p0.destroy === 'function') p0.destroy();
    } catch {
      // ignore
    }
  }

  currentOpenPdf = {
    pdfPath,
    mtimeMs: stat.mtimeMs,
    doc,
    pageCount,
    defaultAspectRatio,
  };
  return currentOpenPdf;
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

async function executeChildJob(job: ChildJobRequest): Promise<Record<string, unknown>> {
  if (job.type === 'INSPECT') {
    const opened = await openSinglePdf(job.pdfPath);
    return {
      pageCount: opened.pageCount,
      defaultAspectRatio: opened.defaultAspectRatio,
    };
  }

  if (job.type === 'RENDER') {
    const mupdf = await getMupdf();
    const opened = await openSinglePdf(job.pdfPath);
    const clampedIdx = Math.max(0, Math.min(opened.pageCount - 1, (job.pageNumber || 1) - 1));
    const page = opened.doc.loadPage(clampedIdx);
    let pixmap: any = null;
    try {
      const bounds = page.getBounds();
      const baseW = Math.max(1, Number(bounds[2]) - Number(bounds[0]));
      const baseH = Math.max(1, Number(bounds[3]) - Number(bounds[1]));
      const desiredW = Math.max(640, Math.min(2048, job.targetWidth || 1360));
      let scale = desiredW / baseW;
      if (baseH * scale > 2880) {
        scale = 2880 / baseH;
      }

      pixmap = page.toPixmap(
        mupdf.Matrix.scale(scale, scale),
        mupdf.ColorSpace.DeviceRGB,
        false,
        true
      );
      const quality = Math.max(68, Math.min(90, job.quality || 85));
      const jpgUint8: Uint8Array = pixmap.asJPEG(quality, false);
      const outBuf = Buffer.from(jpgUint8.buffer, jpgUint8.byteOffset, jpgUint8.byteLength);

      const tmpOut = `${job.outputPath}.${process.pid}.${job.id}.tmp`;
      await fs.promises.writeFile(tmpOut, outBuf);
      await fs.promises.rename(tmpOut, job.outputPath);

      return {
        byteLength: outBuf.length,
        width: Math.round(baseW * scale),
        height: Math.round(baseH * scale),
      };
    } finally {
      try {
        if (pixmap && typeof pixmap.destroy === 'function') pixmap.destroy();
      } catch {
        // ignore
      }
      try {
        if (page && typeof page.destroy === 'function') page.destroy();
      } catch {
        // ignore
      }
    }
  }

  if (job.type === 'DOCX_HTML') {
    // Release any open PDF before converting DOCX to keep peak RSS minimal
    destroyCurrentDoc();
    const result = await mammoth.convertToHtml(
      { path: job.docxPath },
      {
        convertImage: mammoth.images.imgElement(async (image) => {
          const imgBuf = await image.read('base64');
          const ct = image.contentType || 'image/png';
          return { src: `data:${ct};base64,${imgBuf}` };
        }),
      }
    );
    const cleanHtml = sanitizeDocxHtml(result.value || '<p>(Empty document)</p>');
    const htmlBuf = Buffer.from(cleanHtml, 'utf8');
    const tmpOut = `${job.outputPath}.${process.pid}.${job.id}.tmp`;
    await fs.promises.writeFile(tmpOut, htmlBuf);
    await fs.promises.rename(tmpOut, job.outputPath);
    return { byteLength: htmlBuf.length };
  }

  throw new Error('Unsupported child render job');
}

let serialChain: Promise<void> = Promise.resolve();

process.on('message', (rawMsg: unknown) => {
  const job = rawMsg as ChildJobRequest;
  if (!job || typeof job.id !== 'number') return;

  serialChain = serialChain
    .then(async () => {
      try {
        const result = await executeChildJob(job);
        const resp: ChildJobResponse = {
          id: job.id,
          ok: true,
          result,
          rssBytes: process.memoryUsage().rss,
        };
        if (process.send) process.send(resp);
      } catch (err: any) {
        const resp: ChildJobResponse = {
          id: job.id,
          ok: false,
          error: err instanceof Error ? err.message : String(err),
          code: typeof err?.code === 'string' ? err.code : undefined,
          rssBytes: process.memoryUsage().rss,
        };
        if (process.send) process.send(resp);
      }
    })
    .catch(() => {});
});
