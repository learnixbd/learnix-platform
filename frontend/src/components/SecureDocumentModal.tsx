import React, { useEffect, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  FileText,
  Maximize2,
  Minimize2,
  Moon,
  ShieldCheck,
  Sun,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { apiFetch, apiFetchBinary } from '../lib/api';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

interface SecureDocInitResponse {
  mode: 'PDF_PAGE_STREAM' | 'PDF_RANGE_STREAM' | 'LXDOC1_BINARY';
  kind: 'PDF' | 'DOCX' | 'IMAGE';
  title: string;
  watermark: string;
  fileSize: number;
  pageCount?: number;
  defaultAspectRatio?: number;
  seedHex?: string;
  streamToken?: string;
  chunkSize?: number;
}

interface UnsealedDoc {
  kind: 'PDF' | 'DOCX' | 'IMAGE';
  title: string;
  watermark: string;
  mimeType: string;
  payload: Uint8Array;
}

const RANGE_CHUNK_SIZE = 512 * 1024; // 512 KB encrypted on-demand range blocks

function destroyPdfQuietly(doc: pdfjsLib.PDFDocumentProxy | null | undefined): void {
  if (!doc) return;
  const anyDoc = doc as unknown as { destroy?: () => Promise<void>; cleanup?: () => Promise<void> };
  if (typeof anyDoc.destroy === 'function') {
    void anyDoc.destroy().catch(() => {});
  } else if (typeof anyDoc.cleanup === 'function') {
    void anyDoc.cleanup().catch(() => {});
  }
}

function buildMaskTableFromHex(seedHex: string): Uint8Array {
  const clean = seedHex.trim();
  const seed = new Uint8Array(16);
  for (let i = 0; i < 16; i++) {
    seed[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16) || 0;
  }
  const maskTable = new Uint8Array(256);
  for (let i = 0; i < 256; i++) {
    maskTable[i] = (seed[i & 15] * 131 + i * 17 + 0x5a) & 0xff;
  }
  return maskTable;
}

function unmaskRangeInPlace(buf: Uint8Array, globalStart: number, maskTable: Uint8Array): Uint8Array {
  for (let i = 0; i < buf.byteLength; i++) {
    buf[i] = buf[i] ^ maskTable[(globalStart + i) & 255];
  }
  return buf;
}

function unmaskPageBytesInPlace(
  buf: Uint8Array,
  pageNumber: number,
  maskTable: Uint8Array
): Uint8Array {
  const pageSalt = (pageNumber * 29) & 255;
  for (let i = 0; i < buf.byteLength; i++) {
    buf[i] = buf[i] ^ maskTable[(i + pageSalt) & 255];
  }
  return buf;
}

interface ServerStreamedPageCanvasProps {
  streamToken: string;
  maskTable: Uint8Array;
  pageNumber: number;
  totalPages: number;
  defaultAspectRatio: number;
  zoom: number;
  watermark: string;
  paperDark: boolean;
  scrollRoot: HTMLDivElement | null;
  pageCache: Map<string, Promise<Uint8Array>>;
}

/**
 * Zero-Download Server-Streamed PDF Slide Canvas:
 * Fetches only the visible ~70 KB encrypted slide page from the background MuPDF page server
 * (never downloads the 50 MB raw PDF file) and draws directly onto a protected `<canvas>`.
 */
const ServerStreamedPageCanvas: React.FC<ServerStreamedPageCanvasProps> = ({
  streamToken,
  maskTable,
  pageNumber,
  totalPages,
  defaultAspectRatio,
  zoom,
  watermark,
  paperDark,
  scrollRoot,
  pageCache,
}) => {
  const wrapperRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [nearViewport, setNearViewport] = useState(pageNumber <= 3);
  const [rendered, setRendered] = useState(false);
  const [aspectRatio, setAspectRatio] = useState<number>(
    defaultAspectRatio > 0.25 ? defaultAspectRatio : 16 / 9
  );

  useEffect(() => {
    const el = wrapperRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') {
      setNearViewport(true);
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          setNearViewport(entry.isIntersecting);
        }
      },
      {
        root: scrollRoot,
        rootMargin: '1800px 0px 1800px 0px',
        threshold: 0.01,
      }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [scrollRoot]);

  const widthBucket = zoom > 1.35 ? 1920 : 1360;

  useEffect(() => {
    if (!nearViewport) {
      setRendered(false);
      return;
    }

    let cancelled = false;

    const loadPageBytes = (targetPage: number, wBucket: number): Promise<Uint8Array> => {
      const key = `${targetPage}:${wBucket}`;
      const hit = pageCache.get(key);
      if (hit) return hit;

      const p = (async () => {
        const masked = await apiFetchBinary(
          `/courses/secure-doc/page/${encodeURIComponent(streamToken)}/${targetPage}?w=${wBucket}`
        );
        const copy = new Uint8Array(masked.byteLength);
        copy.set(masked);
        return unmaskPageBytesInPlace(copy, targetPage, maskTable);
      })().catch((err) => {
        pageCache.delete(key);
        throw err;
      });

      if (pageCache.size > 48) {
        const oldest = pageCache.keys().next().value;
        if (oldest) pageCache.delete(oldest);
      }
      pageCache.set(key, p);
      return p;
    };

    loadPageBytes(pageNumber, widthBucket)
      .then(async (jpgBytes) => {
        if (cancelled || !canvasRef.current) return;
        const safeArr = new Uint8Array(jpgBytes.byteLength);
        safeArr.set(jpgBytes);
        const blob = new Blob([safeArr], { type: 'image/jpeg' });
        const bmp = await createImageBitmap(blob);
        if (cancelled || !canvasRef.current) {
          bmp.close();
          return;
        }
        if (bmp.width > 0 && bmp.height > 0) {
          setAspectRatio(bmp.width / bmp.height);
        }
        const canvas = canvasRef.current;
        canvas.width = bmp.width;
        canvas.height = bmp.height;
        const ctx = canvas.getContext('2d');
        ctx?.drawImage(bmp, 0, 0);
        bmp.close();
        setRendered(true);

        // Prefetch next 2 pages silently into client RAM cache
        for (let nextP = pageNumber + 1; nextP <= Math.min(totalPages, pageNumber + 2); nextP++) {
          void loadPageBytes(nextP, widthBucket).catch(() => {});
        }
      })
      .catch(() => {
        // retry automatically on re-enter viewport
      });

    return () => {
      cancelled = true;
    };
  }, [nearViewport, pageNumber, totalPages, widthBucket, streamToken, maskTable, pageCache]);

  const targetBoxWidth = Math.floor(Math.min(880, Math.max(320, window.innerWidth - 40)) * zoom);
  const placeholderHeight = Math.max(200, Math.floor(targetBoxWidth / Math.max(0.35, aspectRatio)));

  return (
    <div
      ref={wrapperRef}
      style={{ width: `${targetBoxWidth}px`, minHeight: `${placeholderHeight}px` }}
      className={`relative mx-auto overflow-hidden rounded-xl shadow-[0_14px_38px_rgba(0,0,0,0.38)] transition-colors select-none ${
        paperDark ? 'ring-1 ring-white/15 bg-[#0F172A]' : 'ring-1 ring-slate-300/80 bg-white'
      }`}
    >
      {nearViewport ? (
        <canvas
          ref={canvasRef}
          onContextMenu={(e) => e.preventDefault()}
          onDragStart={(e) => e.preventDefault()}
          style={{ width: '100%', height: 'auto' }}
          className={`block select-none pointer-events-none transition-opacity duration-150 ${
            paperDark ? 'invert hue-rotate-180 contrast-95' : ''
          } ${rendered ? 'opacity-100' : 'opacity-20'}`}
        />
      ) : (
        <div
          style={{ height: `${placeholderHeight}px` }}
          className="flex items-center justify-center text-xs font-semibold text-slate-400"
        >
          Slide {pageNumber}
        </div>
      )}

      {nearViewport && !rendered && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
          <div className="h-7 w-7 animate-spin rounded-full border-2 border-[#38BDF8] border-t-transparent" />
        </div>
      )}

      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 flex flex-col items-center justify-around overflow-hidden opacity-[0.07] select-none"
      >
        {[0, 1, 2].map((k) => (
          <span
            key={k}
            className="-rotate-24 whitespace-nowrap font-mono text-xs sm:text-sm font-bold tracking-widest text-slate-900 dark:text-slate-400"
          >
            {watermark} · LEARNIX PROTECTED
          </span>
        ))}
      </div>
      <span className="pointer-events-none absolute bottom-2.5 right-3 rounded-md bg-slate-900/65 px-2 py-0.5 text-[10px] font-bold text-white backdrop-blur-xs">
        Page {pageNumber}
      </span>
    </div>
  );
};

function unsealLxDoc1Envelope(raw: Uint8Array): UnsealedDoc {
  if (raw.byteLength < 26) {
    throw new Error('Invalid protected document stream.');
  }
  const magic = String.fromCharCode(raw[0], raw[1], raw[2], raw[3], raw[4], raw[5]);
  if (magic !== 'LXDOC1') {
    throw new Error('Unsupported document envelope.');
  }

  const seed = raw.subarray(6, 22);
  const metaLen =
    ((raw[22] << 24) >>> 0) + ((raw[23] << 16) >>> 0) + ((raw[24] << 8) >>> 0) + raw[25];
  if (26 + metaLen > raw.byteLength) {
    throw new Error('Corrupted document metadata.');
  }

  const maskTable = new Uint8Array(256);
  for (let i = 0; i < 256; i++) {
    maskTable[i] = (seed[i & 15] * 131 + i * 17 + 0x5a) & 0xff;
  }

  const bodyLen = raw.byteLength - 26;
  const unmasked = new Uint8Array(bodyLen);
  for (let i = 0; i < bodyLen; i++) {
    unmasked[i] = raw[26 + i] ^ maskTable[i & 255];
  }

  const metaJson = new TextDecoder('utf-8').decode(unmasked.subarray(0, metaLen));
  const meta = JSON.parse(metaJson) as {
    kind: 'PDF' | 'DOCX' | 'IMAGE';
    title: string;
    watermark: string;
    mimeType: string;
  };
  const payload = unmasked.subarray(metaLen);
  return {
    kind: meta.kind,
    title: meta.title,
    watermark: meta.watermark,
    mimeType: meta.mimeType,
    payload,
  };
}

interface PdfPageCanvasProps {
  pdfDoc: pdfjsLib.PDFDocumentProxy;
  pageNumber: number;
  zoom: number;
  watermark: string;
  paperDark: boolean;
  scrollRoot: HTMLDivElement | null;
}

/**
 * Viewport-virtualized PDF page canvas:
 * Only renders high-DPI `<canvas>` bitmaps for pages near the visible scroll viewport,
 * preventing 150+ page lecture PDFs from allocating >1 GB of GPU canvas memory at once.
 */
const PdfPageCanvas: React.FC<PdfPageCanvasProps> = ({
  pdfDoc,
  pageNumber,
  zoom,
  watermark,
  paperDark,
  scrollRoot,
}) => {
  const wrapperRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [nearViewport, setNearViewport] = useState(pageNumber <= 3);
  const [rendered, setRendered] = useState(false);
  const [aspectRatio, setAspectRatio] = useState<number>(16 / 9);

  useEffect(() => {
    const el = wrapperRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') {
      setNearViewport(true);
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          setNearViewport(entry.isIntersecting);
        }
      },
      {
        root: scrollRoot,
        rootMargin: '1600px 0px 1600px 0px',
        threshold: 0.01,
      }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [scrollRoot]);

  useEffect(() => {
    if (!nearViewport) {
      setRendered(false);
      return;
    }

    let cancelled = false;
    let renderTask: pdfjsLib.RenderTask | null = null;

    pdfDoc
      .getPage(pageNumber)
      .then((page) => {
        if (cancelled || !canvasRef.current) return;
        const baseViewport = page.getViewport({ scale: 1 });
        if (baseViewport.width > 0 && baseViewport.height > 0) {
          setAspectRatio(baseViewport.width / baseViewport.height);
        }
        const targetWidth = Math.min(880, Math.max(320, window.innerWidth - 40)) * zoom;
        const cssScale = targetWidth / Math.max(1, baseViewport.width);
        const dpr = Math.min(2.0, window.devicePixelRatio || 1);
        const renderViewport = page.getViewport({ scale: cssScale * dpr });

        const canvas = canvasRef.current;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;

        canvas.width = Math.floor(renderViewport.width);
        canvas.height = Math.floor(renderViewport.height);
        canvas.style.width = `${Math.floor(renderViewport.width / dpr)}px`;
        canvas.style.height = `${Math.floor(renderViewport.height / dpr)}px`;

        renderTask = page.render({
          canvasContext: ctx,
          viewport: renderViewport,
          canvas,
        });
        return renderTask.promise;
      })
      .then(() => {
        if (!cancelled) setRendered(true);
      })
      .catch(() => {
        // ignore cancelled render
      });

    return () => {
      cancelled = true;
      if (renderTask) {
        try {
          renderTask.cancel();
        } catch {
          // ignore
        }
      }
    };
  }, [pdfDoc, pageNumber, zoom, nearViewport]);

  const targetBoxWidth = Math.floor(Math.min(880, Math.max(320, window.innerWidth - 40)) * zoom);
  const placeholderHeight = Math.max(200, Math.floor(targetBoxWidth / Math.max(0.4, aspectRatio)));

  return (
    <div
      ref={wrapperRef}
      style={{ width: `${targetBoxWidth}px`, minHeight: `${placeholderHeight}px` }}
      className={`relative mx-auto overflow-hidden rounded-xl shadow-[0_14px_38px_rgba(0,0,0,0.38)] transition-colors select-none ${
        paperDark ? 'ring-1 ring-white/15 bg-[#0F172A]' : 'ring-1 ring-slate-300/80 bg-white'
      }`}
    >
      {nearViewport ? (
        <canvas
          ref={canvasRef}
          onContextMenu={(e) => e.preventDefault()}
          onDragStart={(e) => e.preventDefault()}
          className={`block select-none pointer-events-none transition-opacity duration-200 ${
            paperDark ? 'invert hue-rotate-180 contrast-95' : ''
          } ${rendered ? 'opacity-100' : 'opacity-30'}`}
        />
      ) : (
        <div
          style={{ height: `${placeholderHeight}px` }}
          className="flex items-center justify-center text-xs font-semibold text-slate-400"
        >
          Slide {pageNumber}
        </div>
      )}

      {nearViewport && !rendered && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
          <div className="h-7 w-7 animate-spin rounded-full border-2 border-[#38BDF8] border-t-transparent" />
        </div>
      )}

      {/* Protected Watermark Layer */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 flex flex-col items-center justify-around overflow-hidden opacity-[0.07] select-none"
      >
        {[0, 1, 2].map((k) => (
          <span
            key={k}
            className="-rotate-24 whitespace-nowrap font-mono text-xs sm:text-sm font-bold tracking-widest text-slate-900 dark:text-slate-400"
          >
            {watermark} · LEARNIX PROTECTED
          </span>
        ))}
      </div>
      <span className="pointer-events-none absolute bottom-2.5 right-3 rounded-md bg-slate-900/65 px-2 py-0.5 text-[10px] font-bold text-white backdrop-blur-xs">
        Page {pageNumber}
      </span>
    </div>
  );
};

export interface SecureDocumentModalProps {
  endpoint: string | null;
  title: string;
  subtitle?: string;
  isDark: boolean;
  onClose: () => void;
}

export const SecureDocumentModal: React.FC<SecureDocumentModalProps> = ({
  endpoint,
  title,
  subtitle,
  isDark,
  onClose,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const scrollAreaRef = useRef<HTMLDivElement | null>(null);
  const imgCanvasRef = useRef<HTMLCanvasElement | null>(null);

  const [loading, setLoading] = useState(true);
  const [loadingStatus, setLoadingStatus] = useState('Opening Protected Document...');
  const [error, setError] = useState('');
  const [docMeta, setDocMeta] = useState<{
    kind: 'PDF' | 'DOCX' | 'IMAGE';
    title: string;
    watermark: string;
  } | null>(null);
  const [pdfDoc, setPdfDoc] = useState<pdfjsLib.PDFDocumentProxy | null>(null);
  const [serverPageStream, setServerPageStream] = useState<{
    token: string;
    maskTable: Uint8Array;
    defaultAspectRatio: number;
  } | null>(null);
  const serverPageCacheRef = useRef<Map<string, Promise<Uint8Array>>>(new Map());
  const [numPages, setNumPages] = useState(0);
  const [currentPage, setCurrentPage] = useState(1);
  const [docxHtml, setDocxHtml] = useState('');
  const [zoom, setZoom] = useState(1);
  const [paperDark, setPaperDark] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);

  useEffect(() => {
    if (!endpoint) return;
    let active = true;
    let loadedPdf: pdfjsLib.PDFDocumentProxy | null = null;
    let rangeTransport: pdfjsLib.PDFDataRangeTransport | null = null;

    setLoading(true);
    setLoadingStatus('Connecting to Learnix Secure Reader...');
    setError('');
    setPdfDoc(null);
    setServerPageStream(null);
    serverPageCacheRef.current.clear();
    setDocxHtml('');
    setNumPages(0);
    setCurrentPage(1);
    setZoom(1);

    const openViaLxDoc1Binary = async () => {
      setLoadingStatus('Decrypting document stream...');
      const rawBytes = await apiFetchBinary(endpoint);
      if (!active) return;
      const unsealed = unsealLxDoc1Envelope(rawBytes);
      setDocMeta({
        kind: unsealed.kind,
        title: unsealed.title || title,
        watermark: unsealed.watermark,
      });

      if (unsealed.kind === 'PDF') {
        const pdfCopy = new Uint8Array(unsealed.payload.byteLength);
        pdfCopy.set(unsealed.payload);
        const task = pdfjsLib.getDocument({ data: pdfCopy });
        loadedPdf = await task.promise;
        if (!active) {
          destroyPdfQuietly(loadedPdf);
          return;
        }
        setPdfDoc(loadedPdf);
        setNumPages(loadedPdf.numPages);
      } else if (unsealed.kind === 'DOCX') {
        const html = new TextDecoder('utf-8').decode(unsealed.payload);
        setDocxHtml(html);
        setNumPages(1);
      } else if (unsealed.kind === 'IMAGE') {
        const copyBuf = new Uint8Array(unsealed.payload.byteLength);
        copyBuf.set(unsealed.payload);
        const blob = new Blob([copyBuf], { type: unsealed.mimeType || 'image/jpeg' });
        const bmp = await createImageBitmap(blob);
        if (!active) {
          bmp.close();
          return;
        }
        requestAnimationFrame(() => {
          const c = imgCanvasRef.current;
          if (c) {
            c.width = bmp.width;
            c.height = bmp.height;
            const ctx = c.getContext('2d');
            ctx?.drawImage(bmp, 0, 0);
          }
          bmp.close();
        });
        setNumPages(1);
      }
    };

    (async () => {
      try {
        const sep = endpoint.includes('?') ? '&' : '?';
        const initInfo = await apiFetch<SecureDocInitResponse>(`${endpoint}${sep}mode=init`);
        if (!active) return;

        if (
          initInfo.mode === 'PDF_PAGE_STREAM' &&
          initInfo.streamToken &&
          initInfo.seedHex &&
          (initInfo.pageCount || 0) > 0
        ) {
          setDocMeta({
            kind: 'PDF',
            title: initInfo.title || title,
            watermark: initInfo.watermark,
          });
          setServerPageStream({
            token: initInfo.streamToken,
            maskTable: buildMaskTableFromHex(initInfo.seedHex),
            defaultAspectRatio: initInfo.defaultAspectRatio || 16 / 9,
          });
          setNumPages(initInfo.pageCount || 1);
          return;
        }

        if (
          initInfo.mode === 'PDF_RANGE_STREAM' &&
          initInfo.streamToken &&
          initInfo.seedHex &&
          initInfo.fileSize > 0
        ) {
          const totalSize = initInfo.fileSize;
          const token = initInfo.streamToken;
          const maskTable = buildMaskTableFromHex(initInfo.seedHex);
          const blockSize = initInfo.chunkSize || RANGE_CHUNK_SIZE;

          setDocMeta({
            kind: 'PDF',
            title: initInfo.title || title,
            watermark: initInfo.watermark,
          });

          const rangeCache = new Map<string, Promise<Uint8Array>>();
          let bytesTransferred = 0;

          const fetchEncryptedRange = (begin: number, endExclusive: number): Promise<Uint8Array> => {
            const safeBegin = Math.max(0, Math.min(totalSize - 1, Math.floor(begin)));
            const safeEndIncl = Math.max(
              safeBegin,
              Math.min(totalSize - 1, Math.floor(endExclusive) - 1)
            );
            const cacheKey = `${safeBegin}-${safeEndIncl}`;
            const existing = rangeCache.get(cacheKey);
            if (existing) return existing;

            const p = (async () => {
              let lastErr: unknown = null;
              for (let attempt = 1; attempt <= 3; attempt++) {
                try {
                  const masked = await apiFetchBinary(
                    `/courses/secure-doc/chunk/${encodeURIComponent(token)}?start=${safeBegin}&end=${safeEndIncl}`
                  );
                  const copy = new Uint8Array(masked.byteLength);
                  copy.set(masked);
                  unmaskRangeInPlace(copy, safeBegin, maskTable);
                  bytesTransferred += copy.byteLength;
                  if (active) {
                    const mbLoaded = (Math.min(totalSize, bytesTransferred) / (1024 * 1024)).toFixed(1);
                    const mbTotal = (totalSize / (1024 * 1024)).toFixed(1);
                    setLoadingStatus(`Loading Slide Index... (${mbLoaded} MB / ${mbTotal} MB)`);
                  }
                  return copy;
                } catch (err) {
                  lastErr = err;
                  if (attempt < 3) {
                    await new Promise((r) => setTimeout(r, 350 * attempt));
                  }
                }
              }
              rangeCache.delete(cacheKey);
              throw lastErr instanceof Error ? lastErr : new Error('Document chunk interrupted');
            })();

            if (rangeCache.size > 96) {
              const oldest = rangeCache.keys().next().value;
              if (oldest) rangeCache.delete(oldest);
            }
            rangeCache.set(cacheKey, p);
            return p;
          };

          setLoadingStatus(
            `Opening Slide Deck (${(totalSize / (1024 * 1024)).toFixed(1)} MB)...`
          );
          const firstEnd = Math.min(totalSize, blockSize);
          const firstChunk = await fetchEncryptedRange(0, firstEnd);
          if (!active) return;

          if (totalSize <= firstEnd) {
            const task = pdfjsLib.getDocument({ data: firstChunk });
            loadedPdf = await task.promise;
          } else {
            class EncryptedPdfRangeTransport extends pdfjsLib.PDFDataRangeTransport {
              private queue: Array<{ begin: number; end: number }> = [];
              private inflight = 0;
              private readonly maxConcurrency = 4;

              private pump() {
                if (!active) return;
                while (this.inflight < this.maxConcurrency && this.queue.length > 0) {
                  const job = this.queue.shift()!;
                  this.inflight += 1;
                  fetchEncryptedRange(job.begin, job.end)
                    .then((chunk) => {
                      if (active) {
                        this.onDataRange(job.begin, chunk);
                      }
                    })
                    .catch(() => {
                      // pdf.js handles missing range retries or aborts cleanly on destroy
                    })
                    .finally(() => {
                      this.inflight -= 1;
                      this.pump();
                    });
                }
              }

              override requestDataRange(begin: number, end: number): void {
                if (!active) return;
                this.queue.push({ begin, end });
                this.pump();
              }
            }

            rangeTransport = new EncryptedPdfRangeTransport(totalSize, firstChunk);
            const task = pdfjsLib.getDocument({
              range: rangeTransport,
              rangeChunkSize: blockSize,
              disableAutoFetch: true,
              disableStream: true,
            });
            loadedPdf = await task.promise;
          }

          if (!active) {
            destroyPdfQuietly(loadedPdf);
            return;
          }
          setPdfDoc(loadedPdf);
          setNumPages(loadedPdf.numPages);
          return;
        }

        await openViaLxDoc1Binary();
      } catch (err) {
        if (active) {
          setError(err instanceof Error ? err.message : 'Unable to load document');
        }
      } finally {
        if (active) setLoading(false);
      }
    })();

    return () => {
      active = false;
      try {
        rangeTransport?.abort();
      } catch {
        // ignore
      }
      if (loadedPdf) {
        destroyPdfQuietly(loadedPdf);
      }
    };
  }, [endpoint, title]);

  // Block Ctrl+S, Ctrl+P, Ctrl+C, PrintScreen while reader is open
  useEffect(() => {
    if (!endpoint) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
        return;
      }
      const lower = e.key.toLowerCase();
      if ((e.ctrlKey || e.metaKey) && ['s', 'p', 'c', 'u'].includes(lower)) {
        e.preventDefault();
        e.stopPropagation();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [endpoint, onClose]);

  if (!endpoint) return null;

  const toggleFullscreen = async () => {
    try {
      if (!document.fullscreenElement && containerRef.current) {
        await containerRef.current.requestFullscreen();
        setIsFullscreen(true);
      } else if (document.fullscreenElement) {
        await document.exitFullscreen();
        setIsFullscreen(false);
      }
    } catch {
      setIsFullscreen((v) => !v);
    }
  };

  const jumpToPage = (target: number) => {
    const clamped = Math.max(1, Math.min(numPages || 1, target));
    setCurrentPage(clamped);
    const el = scrollAreaRef.current?.querySelector(`[data-pdf-page="${clamped}"]`);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  const badgeLabel =
    docMeta?.kind === 'DOCX' ? 'DOCX SLIDE' : docMeta?.kind === 'IMAGE' ? 'SLIDE' : 'SECURE PDF';

  return (
    <div
      ref={containerRef}
      onContextMenu={(e) => e.preventDefault()}
      onCopy={(e) => e.preventDefault()}
      onCut={(e) => e.preventDefault()}
      className="fixed inset-0 z-50 flex flex-col bg-[#070B14]/95 backdrop-blur-md select-none"
    >
      {/* Top Premium Reader Control Bar (Zero Download / Print Buttons) */}
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 bg-[#0C1222] px-3.5 sm:px-5 py-2.5 text-slate-100 shadow-lg">
        <div className="flex items-center gap-3 min-w-0">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#1570EF]/20 border border-[#1570EF]/35 text-[#60A5FA]">
            <FileText className="h-4 w-4" />
          </span>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h2 className="font-display text-xs sm:text-sm font-extrabold truncate text-white max-w-[200px] sm:max-w-md lg:max-w-2xl 2xl:max-w-4xl">
                {docMeta?.title || title}
              </h2>
              <span className="hidden sm:inline-flex items-center gap-1 rounded-full border border-emerald-400/30 bg-emerald-500/15 px-2 py-0.5 text-[10px] font-extrabold text-emerald-300">
                <ShieldCheck className="h-3 w-3" />
                <span>{badgeLabel}</span>
              </span>
            </div>
            {subtitle && (
              <p className="text-[11px] text-slate-400 truncate max-w-[220px] sm:max-w-md lg:max-w-2xl 2xl:max-w-4xl">
                {subtitle}
              </p>
            )}
          </div>
        </div>

        {/* Center Zoom & Page Controls */}
        <div className="flex items-center gap-1.5 sm:gap-2">
          {docMeta?.kind === 'PDF' && numPages > 1 && (
            <div className="flex items-center gap-1 rounded-xl border border-white/10 bg-white/[0.04] px-2 py-1 text-xs font-bold">
              <button
                type="button"
                disabled={currentPage <= 1}
                onClick={() => jumpToPage(currentPage - 1)}
                className="p-0.5 text-slate-300 hover:text-white disabled:opacity-35 cursor-pointer"
                aria-label="Previous page"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
              <span className="px-1 tabular-nums text-[11px] sm:text-xs text-slate-200">
                {currentPage} / {numPages}
              </span>
              <button
                type="button"
                disabled={currentPage >= numPages}
                onClick={() => jumpToPage(currentPage + 1)}
                className="p-0.5 text-slate-300 hover:text-white disabled:opacity-35 cursor-pointer"
                aria-label="Next page"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>
          )}

          <div className="flex items-center gap-1 rounded-xl border border-white/10 bg-white/[0.04] px-2 py-1 text-xs font-bold">
            <button
              type="button"
              onClick={() => setZoom((z) => Math.max(0.65, Number((z - 0.15).toFixed(2))))}
              className="p-0.5 text-slate-300 hover:text-white cursor-pointer"
              title="Zoom Out"
            >
              <ZoomOut className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => setZoom(1)}
              className="px-1 text-[11px] tabular-nums text-slate-200 hover:text-white cursor-pointer"
              title="Reset Zoom"
            >
              {Math.round(zoom * 100)}%
            </button>
            <button
              type="button"
              onClick={() => setZoom((z) => Math.min(2.1, Number((z + 0.15).toFixed(2))))}
              className="p-0.5 text-slate-300 hover:text-white cursor-pointer"
              title="Zoom In"
            >
              <ZoomIn className="h-4 w-4" />
            </button>
          </div>

          <button
            type="button"
            onClick={() => setPaperDark((v) => !v)}
            title={paperDark ? 'Light Paper Mode' : 'Dark Reader Mode'}
            className="flex h-8 w-8 items-center justify-center rounded-xl border border-white/10 bg-white/[0.04] text-slate-200 hover:bg-white/10 cursor-pointer"
          >
            {paperDark ? <Sun className="h-4 w-4 text-amber-300" /> : <Moon className="h-4 w-4" />}
          </button>

          <button
            type="button"
            onClick={toggleFullscreen}
            title="Toggle Fullscreen"
            className="hidden sm:flex h-8 w-8 items-center justify-center rounded-xl border border-white/10 bg-white/[0.04] text-slate-200 hover:bg-white/10 cursor-pointer"
          >
            {isFullscreen ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}
          </button>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close Reader"
            className="flex h-8 w-8 items-center justify-center rounded-xl bg-rose-500/20 border border-rose-500/35 text-rose-200 hover:bg-rose-500/35 cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </header>

      {/* Main Protected Document Viewport */}
      <div
        ref={scrollAreaRef}
        onScroll={(e) => {
          if (docMeta?.kind !== 'PDF' || numPages <= 1) return;
          const container = e.currentTarget;
          const pages = container.querySelectorAll<HTMLElement>('[data-pdf-page]');
          const mid = container.scrollTop + container.clientHeight * 0.35;
          for (let i = pages.length - 1; i >= 0; i--) {
            if (pages[i].offsetTop <= mid) {
              const pNum = Number(pages[i].dataset.pdfPage || 1);
              if (pNum !== currentPage) setCurrentPage(pNum);
              break;
            }
          }
        }}
        className={`flex-1 overflow-y-auto px-3 sm:px-6 py-6 ${
          isDark ? 'bg-[#090E1A]' : 'bg-[#1E293B]'
        }`}
      >
        {loading ? (
          <div className="mx-auto max-w-2xl py-24 text-center space-y-4">
            <div className="mx-auto h-10 w-10 animate-spin rounded-full border-2 border-[#38BDF8] border-t-transparent" />
            <p className="text-sm font-bold text-slate-200">{loadingStatus}</p>
          </div>
        ) : error ? (
          <div className="mx-auto max-w-md rounded-2xl border border-rose-500/30 bg-[#0F172A] p-7 text-center space-y-3 mt-12">
            <p className="text-base font-extrabold text-rose-300">Unable to Open Document</p>
            <p className="text-xs text-slate-300 leading-relaxed">{error}</p>
            <button
              type="button"
              onClick={onClose}
              className="mt-2 rounded-xl bg-[#1570EF] px-5 py-2 text-xs font-extrabold text-white cursor-pointer"
            >
              Close
            </button>
          </div>
        ) : docMeta?.kind === 'PDF' && serverPageStream ? (
          <div className="space-y-5 pb-12">
            {Array.from({ length: numPages }, (_, idx) => idx + 1).map((pageNum) => (
              <div key={pageNum} data-pdf-page={pageNum}>
                <ServerStreamedPageCanvas
                  streamToken={serverPageStream.token}
                  maskTable={serverPageStream.maskTable}
                  pageNumber={pageNum}
                  totalPages={numPages}
                  defaultAspectRatio={serverPageStream.defaultAspectRatio}
                  zoom={zoom}
                  watermark={docMeta.watermark}
                  paperDark={paperDark}
                  scrollRoot={scrollAreaRef.current}
                  pageCache={serverPageCacheRef.current}
                />
              </div>
            ))}
          </div>
        ) : docMeta?.kind === 'PDF' && pdfDoc ? (
          <div className="space-y-5 pb-12">
            {Array.from({ length: numPages }, (_, idx) => idx + 1).map((pageNum) => (
              <div key={pageNum} data-pdf-page={pageNum}>
                <PdfPageCanvas
                  pdfDoc={pdfDoc}
                  pageNumber={pageNum}
                  zoom={zoom}
                  watermark={docMeta.watermark}
                  paperDark={paperDark}
                  scrollRoot={scrollAreaRef.current}
                />
              </div>
            ))}
          </div>
        ) : docMeta?.kind === 'DOCX' ? (
          <div
            style={{
              maxWidth: `${Math.round(840 * zoom)}px`,
              fontSize: `${Math.round(15 * zoom)}px`,
            }}
            className={`relative mx-auto rounded-2xl border p-6 sm:p-10 shadow-2xl transition-colors select-none ${
              paperDark
                ? 'border-white/15 bg-[#0F172A] text-slate-100'
                : 'border-slate-200 bg-white text-slate-900'
            }`}
          >
            {/* Watermark Overlay */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 flex flex-col items-center justify-around overflow-hidden opacity-[0.06] select-none"
            >
              {[0, 1, 2, 3].map((k) => (
                <span
                  key={k}
                  className="-rotate-24 whitespace-nowrap font-mono text-sm font-bold tracking-widest"
                >
                  {docMeta.watermark} · LEARNIX PROTECTED
                </span>
              ))}
            </div>

            <div
              className="relative z-10 space-y-3 leading-relaxed [&_h1]:text-2xl [&_h1]:font-extrabold [&_h1]:mb-3 [&_h2]:text-xl [&_h2]:font-bold [&_h2]:mt-5 [&_h2]:mb-2 [&_h3]:text-lg [&_h3]:font-bold [&_p]:mb-3 [&_ul]:list-disc [&_ul]:pl-6 [&_ol]:list-decimal [&_ol]:pl-6 [&_table]:w-full [&_table]:border-collapse [&_table]:my-4 [&_td]:border [&_td]:border-slate-300/50 [&_td]:p-2.5 [&_th]:border [&_th]:border-slate-300/50 [&_th]:p-2.5 [&_th]:font-bold [&_img]:max-w-full [&_img]:rounded-lg [&_img]:pointer-events-none"
              dangerouslySetInnerHTML={{ __html: docxHtml }}
            />
          </div>
        ) : (
          <div className="mx-auto flex justify-center pb-12">
            <div className="relative overflow-hidden rounded-xl shadow-2xl bg-white ring-1 ring-white/15">
              <canvas
                ref={imgCanvasRef}
                style={{ width: `${Math.round(Math.min(860, window.innerWidth - 40) * zoom)}px` }}
                className={`block h-auto pointer-events-none select-none ${
                  paperDark ? 'invert hue-rotate-180' : ''
                }`}
              />
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
