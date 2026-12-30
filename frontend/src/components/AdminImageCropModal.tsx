import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Circle,
  Crop,
  Maximize2,
  Move,
  RotateCcw,
  Square,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';

export type CropShapeMode = 'widescreen' | 'square' | 'round';

export interface AdminImageCropRequest {
  file: File;
  title: string;
  defaultShape: CropShapeMode;
  targetWidth: number;
  targetHeight: number;
  sourceWidth?: number;
  sourceHeight?: number;
  isOversized?: boolean;
  onComplete: (croppedFile: File) => void | Promise<void>;
  onSkipOriginal?: (originalFile: File) => void | Promise<void>;
}

interface AdminImageCropModalProps {
  request: AdminImageCropRequest | null;
  isDark: boolean;
  onClose: () => void;
}

export async function inspectImageDimensions(
  file: File
): Promise<{ width: number; height: number }> {
  if (typeof window === 'undefined') return { width: 0, height: 0 };
  if ('createImageBitmap' in window) {
    try {
      const bmp = await createImageBitmap(file);
      const res = { width: bmp.width, height: bmp.height };
      bmp.close();
      return res;
    } catch {
      // fallback to HTMLImageElement below
    }
  }
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const res = { width: img.naturalWidth || 0, height: img.naturalHeight || 0 };
      URL.revokeObjectURL(url);
      resolve(res);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      resolve({ width: 0, height: 0 });
    };
    img.src = url;
  });
}

export const AdminImageCropModal: React.FC<AdminImageCropModalProps> = ({
  request,
  isDark,
  onClose,
}) => {
  const [shape, setShape] = useState<CropShapeMode>('widescreen');
  const [zoom, setZoom] = useState<number>(1);
  const [offset, setOffset] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [transparentCircleCutout, setTransparentCircleCutout] = useState<boolean>(false);
  const [naturalSize, setNaturalSize] = useState<{ w: number; h: number }>({ w: 0, h: 0 });
  const [imgUrl, setImgUrl] = useState<string>('');
  const [exporting, setExporting] = useState<boolean>(false);
  const [isDragging, setIsDragging] = useState<boolean>(false);

  const imgElRef = useRef<HTMLImageElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const dragStateRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    originX: number;
    originY: number;
  } | null>(null);
  const [stageBox, setStageBox] = useState<{ w: number; h: number }>({ w: 480, h: 320 });

  useEffect(() => {
    if (!request) {
      setImgUrl('');
      setNaturalSize({ w: 0, h: 0 });
      return;
    }
    setShape(request.defaultShape);
    setZoom(1);
    setOffset({ x: 0, y: 0 });
    setTransparentCircleCutout(false);
    setExporting(false);

    const objectUrl = URL.createObjectURL(request.file);
    setImgUrl(objectUrl);

    const img = new Image();
    img.onload = () => {
      imgElRef.current = img;
      setNaturalSize({ w: img.naturalWidth || 1, h: img.naturalHeight || 1 });
    };
    img.src = objectUrl;

    return () => {
      URL.revokeObjectURL(objectUrl);
      imgElRef.current = null;
    };
  }, [request]);

  // Measure responsive stage dimensions
  useEffect(() => {
    if (!request) return;
    const measure = () => {
      const el = stageRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      if (rect.width > 40 && rect.height > 40) {
        setStageBox({ w: rect.width, h: rect.height });
      }
    };
    const raf = window.requestAnimationFrame(measure);
    window.addEventListener('resize', measure);
    return () => {
      window.cancelAnimationFrame(raf);
      window.removeEventListener('resize', measure);
    };
  }, [request, shape]);

  // Active output target resolution based on selected shape mode
  const outputTarget = useMemo(() => {
    if (!request) return { w: 1280, h: 720, aspect: 16 / 9 };
    if (shape === 'square' || shape === 'round') {
      const side =
        request.defaultShape === 'widescreen'
          ? 720
          : Math.max(600, Math.min(1080, request.targetWidth || 640));
      return { w: side, h: side, aspect: 1 };
    }
    const w = request.targetWidth >= 1600 ? 1920 : 1280;
    const h = Math.round((w * 9) / 16);
    return { w, h, aspect: 16 / 9 };
  }, [request, shape]);

  // Compute crop viewport box centered inside the stage
  const cropViewport = useMemo(() => {
    const pad = 28;
    const availW = Math.max(160, stageBox.w - pad * 2);
    const availH = Math.max(160, stageBox.h - pad * 2);
    let vpW = availW;
    let vpH = vpW / outputTarget.aspect;
    if (vpH > availH) {
      vpH = availH;
      vpW = vpH * outputTarget.aspect;
    }
    return {
      w: Math.round(vpW),
      h: Math.round(vpH),
    };
  }, [stageBox, outputTarget.aspect]);

  // Base scale so image always covers the crop viewport at zoom = 1.0x
  const baseCoverScale = useMemo(() => {
    if (naturalSize.w <= 0 || naturalSize.h <= 0) return 1;
    return Math.max(cropViewport.w / naturalSize.w, cropViewport.h / naturalSize.h);
  }, [naturalSize, cropViewport]);

  const clampOffset = useCallback(
    (rawX: number, rawY: number, targetZoom: number) => {
      if (naturalSize.w <= 0 || naturalSize.h <= 0) return { x: 0, y: 0 };
      const dispW = naturalSize.w * baseCoverScale * targetZoom;
      const dispH = naturalSize.h * baseCoverScale * targetZoom;
      const maxX = Math.max(0, (dispW - cropViewport.w) / 2);
      const maxY = Math.max(0, (dispH - cropViewport.h) / 2);
      return {
        x: Math.max(-maxX, Math.min(maxX, rawX)),
        y: Math.max(-maxY, Math.min(maxY, rawY)),
      };
    },
    [naturalSize, baseCoverScale, cropViewport]
  );

  // Re-clamp offset whenever shape, zoom, or viewport changes
  useEffect(() => {
    setOffset((prev) => clampOffset(prev.x, prev.y, zoom));
  }, [zoom, shape, clampOffset]);

  const applyZoom = useCallback(
    (nextZoomRaw: number) => {
      const clampedZ = Math.max(1, Math.min(4, Number(nextZoomRaw.toFixed(3))));
      setZoom(clampedZ);
      setOffset((prev) => clampOffset(prev.x, prev.y, clampedZ));
    },
    [clampOffset]
  );

  const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    e.preventDefault();
    const delta = e.deltaY < 0 ? 0.12 : -0.12;
    applyZoom(zoom + delta);
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    dragStateRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      originX: offset.x,
      originY: offset.y,
    };
    setIsDragging(true);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const st = dragStateRef.current;
    if (!st || st.pointerId !== e.pointerId) return;
    const dx = e.clientX - st.startX;
    const dy = e.clientY - st.startY;
    setOffset(clampOffset(st.originX + dx, st.originY + dy, zoom));
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (dragStateRef.current?.pointerId === e.pointerId) {
      dragStateRef.current = null;
      setIsDragging(false);
    }
  };

  const handleReset = () => {
    setZoom(1);
    setOffset({ x: 0, y: 0 });
  };

  const handleApplyCrop = async () => {
    if (!request || !imgElRef.current || naturalSize.w <= 0 || naturalSize.h <= 0) return;
    setExporting(true);
    try {
      const img = imgElRef.current;
      const effScale = baseCoverScale * zoom;
      const dispW = naturalSize.w * effScale;
      const dispH = naturalSize.h * effScale;

      // Top-left of displayed image relative to cropViewport top-left
      const imgLeftInVp = (cropViewport.w - dispW) / 2 + offset.x;
      const imgTopInVp = (cropViewport.h - dispH) / 2 + offset.y;

      // Map cropViewport [0..vpW, 0..vpH] back into source image coordinates
      const srcX = Math.max(0, -imgLeftInVp / effScale);
      const srcY = Math.max(0, -imgTopInVp / effScale);
      const srcW = Math.min(naturalSize.w - srcX, cropViewport.w / effScale);
      const srcH = Math.min(naturalSize.h - srcY, cropViewport.h / effScale);

      // Avoid upscaling beyond actual cropped source pixels
      const outScale = Math.min(1, srcW / outputTarget.w, srcH / outputTarget.h);
      const outW =
        outScale < 1 ? Math.max(240, Math.round(outputTarget.w * outScale)) : outputTarget.w;
      const outH =
        outScale < 1 ? Math.max(240, Math.round(outputTarget.h * outScale)) : outputTarget.h;

      const canvas = document.createElement('canvas');
      canvas.width = outW;
      canvas.height = outH;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Canvas unavailable');

      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';

      const useCircleAlpha = shape === 'round' && transparentCircleCutout;
      if (useCircleAlpha) {
        ctx.clearRect(0, 0, outW, outH);
        ctx.save();
        ctx.beginPath();
        ctx.arc(outW / 2, outH / 2, Math.min(outW, outH) / 2, 0, Math.PI * 2);
        ctx.closePath();
        ctx.clip();
      }

      ctx.drawImage(img, srcX, srcY, srcW, srcH, 0, 0, outW, outH);
      if (useCircleAlpha) {
        ctx.restore();
      }

      const mimeType = useCircleAlpha ? 'image/png' : 'image/jpeg';
      const ext = useCircleAlpha ? 'png' : 'jpg';
      const blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob(resolve, mimeType, useCircleAlpha ? undefined : 0.92)
      );
      if (!blob || blob.size === 0) {
        throw new Error('Failed to encode cropped image');
      }

      const stem =
        request.file.name.replace(/\.[^.]+$/, '').replace(/[^a-zA-Z0-9_-]/g, '_') || 'cropped';
      const croppedFile = new File([blob], `${stem}-${shape}.${ext}`, { type: mimeType });
      await request.onComplete(croppedFile);
      onClose();
    } catch {
      setExporting(false);
    }
  };

  const handleUseOriginal = async () => {
    if (!request) return;
    setExporting(true);
    try {
      if (request.onSkipOriginal) {
        await request.onSkipOriginal(request.file);
      } else {
        await request.onComplete(request.file);
      }
      onClose();
    } catch {
      setExporting(false);
    }
  };

  if (!request) return null;

  const dispW = naturalSize.w * baseCoverScale * zoom;
  const dispH = naturalSize.h * baseCoverScale * zoom;
  const isRound = shape === 'round';
  const srcW = naturalSize.w || request.sourceWidth || 0;
  const srcH = naturalSize.h || request.sourceHeight || 0;

  return (
    <div
      className="fixed inset-0 z-[120] flex items-center justify-center bg-black/75 p-3 sm:p-5 backdrop-blur-sm"
      onClick={() => {
        if (!exporting) onClose();
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className={`w-full max-w-2xl overflow-hidden rounded-2xl border shadow-2xl transition-colors ${
          isDark
            ? 'border-white/15 bg-[#0f1117] text-slate-100'
            : 'border-slate-200 bg-white text-slate-900'
        }`}
      >
        {/* Modal Header */}
        <div
          className={`flex flex-wrap items-center justify-between gap-2 border-b px-4 py-3.5 sm:px-5 ${
            isDark ? 'border-white/10 bg-white/[0.02]' : 'border-slate-200 bg-slate-50'
          }`}
        >
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-blue-600/15 text-blue-500">
              <Crop className="h-4 w-4" />
            </div>
            <div>
              <h3 className="font-display text-sm sm:text-base font-bold leading-tight">
                {request.title}
              </h3>
              <p className={`text-[11px] ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                {srcW > 0 && srcH > 0 ? `Source: ${srcW}×${srcH}px` : 'Loading image...'}
                {` · Target: ${outputTarget.w}×${outputTarget.h}px`}
                {request.isOversized ? ' · Oversized image auto-detected' : ''}
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={exporting}
            onClick={onClose}
            className={`rounded-lg p-1.5 transition-colors ${
              isDark
                ? 'text-slate-400 hover:bg-white/10 hover:text-white'
                : 'text-slate-500 hover:bg-slate-200 hover:text-slate-900'
            }`}
            aria-label="Close cropper"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Shape Selector Bar: Round / Square / 16:9 Thumbnail */}
        <div
          className={`flex flex-wrap items-center justify-between gap-2 border-b px-4 py-2.5 sm:px-5 ${
            isDark ? 'border-white/10 bg-[#131620]' : 'border-slate-200 bg-slate-100/70'
          }`}
        >
          <div className="flex items-center gap-1.5">
            <span
              className={`mr-1 text-[11px] font-semibold uppercase tracking-wider ${
                isDark ? 'text-slate-400' : 'text-slate-500'
              }`}
            >
              Crop Shape:
            </span>
            <button
              type="button"
              onClick={() => setShape('widescreen')}
              className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-bold transition-all cursor-pointer ${
                shape === 'widescreen'
                  ? 'bg-blue-600 text-white shadow-sm'
                  : isDark
                    ? 'bg-white/5 text-slate-300 hover:bg-white/10'
                    : 'bg-white text-slate-700 border border-slate-200 hover:bg-slate-50'
              }`}
            >
              <Maximize2 className="h-3.5 w-3.5" />
              16:9 Thumbnail
            </button>
            <button
              type="button"
              onClick={() => setShape('square')}
              className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-bold transition-all cursor-pointer ${
                shape === 'square'
                  ? 'bg-blue-600 text-white shadow-sm'
                  : isDark
                    ? 'bg-white/5 text-slate-300 hover:bg-white/10'
                    : 'bg-white text-slate-700 border border-slate-200 hover:bg-slate-50'
              }`}
            >
              <Square className="h-3.5 w-3.5" />
              Square (1:1)
            </button>
            <button
              type="button"
              onClick={() => setShape('round')}
              className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-bold transition-all cursor-pointer ${
                shape === 'round'
                  ? 'bg-blue-600 text-white shadow-sm'
                  : isDark
                    ? 'bg-white/5 text-slate-300 hover:bg-white/10'
                    : 'bg-white text-slate-700 border border-slate-200 hover:bg-slate-50'
              }`}
            >
              <Circle className="h-3.5 w-3.5" />
              Round
            </button>
          </div>

          <button
            type="button"
            onClick={handleReset}
            className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
              isDark
                ? 'text-slate-300 hover:bg-white/10 hover:text-white'
                : 'text-slate-600 hover:bg-slate-200 hover:text-slate-900'
            }`}
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Reset Position
          </button>
        </div>

        {/* Interactive Drag & Zoom Stage */}
        <div
          ref={stageRef}
          onWheel={handleWheel}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          style={{ touchAction: 'none' }}
          className={`relative flex h-[300px] sm:h-[360px] w-full select-none items-center justify-center overflow-hidden bg-[#07090e] ${
            isDragging ? 'cursor-grabbing' : 'cursor-grab'
          }`}
        >
          {/* Transformed Image Layer */}
          {imgUrl && naturalSize.w > 0 && (
            <img
              src={imgUrl}
              alt="Crop preview"
              draggable={false}
              style={{
                width: `${dispW}px`,
                height: `${dispH}px`,
                transform: `translate3d(${offset.x}px, ${offset.y}px, 0)`,
              }}
              className="pointer-events-none max-w-none select-none will-change-transform"
            />
          )}

          {/* Darkened Outside Mask + Crisp Crop Frame (Round or Rectangular/Square) */}
          <div
            style={{
              width: `${cropViewport.w}px`,
              height: `${cropViewport.h}px`,
              boxShadow: '0 0 0 9999px rgba(5, 7, 13, 0.72)',
            }}
            className={`pointer-events-none absolute border-2 border-white/95 ${
              isRound ? 'rounded-full' : 'rounded-lg'
            }`}
          >
            {/* Subtle Rule-of-Thirds Alignment Guides */}
            <div className="absolute inset-0 grid grid-cols-3 grid-rows-3 opacity-35">
              <div className="border-r border-b border-white/50" />
              <div className="border-r border-b border-white/50" />
              <div className="border-b border-white/50" />
              <div className="border-r border-b border-white/50" />
              <div className="border-r border-b border-white/50" />
              <div className="border-b border-white/50" />
              <div className="border-r border-white/50" />
              <div className="border-r border-white/50" />
              <div />
            </div>
          </div>

          {/* Drag Hint Pill */}
          <div className="pointer-events-none absolute bottom-2.5 left-1/2 -translate-x-1/2 inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-black/65 px-3 py-1 text-[11px] font-medium text-white/90 backdrop-blur-md">
            <Move className="h-3 w-3 text-blue-400" />
            Drag to position · Scroll or use slider to zoom
          </div>
        </div>

        {/* Zoom Controls & Optional Round Cutout Toggle */}
        <div
          className={`space-y-3 border-t px-4 py-3.5 sm:px-5 ${
            isDark ? 'border-white/10 bg-[#0f1117]' : 'border-slate-200 bg-white'
          }`}
        >
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => applyZoom(zoom - 0.15)}
              disabled={zoom <= 1}
              className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border transition-colors cursor-pointer disabled:opacity-40 ${
                isDark
                  ? 'border-white/15 bg-white/5 text-slate-200 hover:bg-white/10'
                  : 'border-slate-300 bg-slate-100 text-slate-700 hover:bg-slate-200'
              }`}
              aria-label="Zoom out"
            >
              <ZoomOut className="h-4 w-4" />
            </button>

            <input
              type="range"
              min={1}
              max={4}
              step={0.02}
              value={zoom}
              onChange={(e) => applyZoom(Number(e.target.value))}
              className="h-2 flex-1 cursor-pointer accent-blue-600"
              aria-label="Zoom level"
            />

            <button
              type="button"
              onClick={() => applyZoom(zoom + 0.15)}
              disabled={zoom >= 4}
              className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border transition-colors cursor-pointer disabled:opacity-40 ${
                isDark
                  ? 'border-white/15 bg-white/5 text-slate-200 hover:bg-white/10'
                  : 'border-slate-300 bg-slate-100 text-slate-700 hover:bg-slate-200'
              }`}
              aria-label="Zoom in"
            >
              <ZoomIn className="h-4 w-4" />
            </button>

            <span
              className={`w-14 shrink-0 text-right font-mono text-xs font-bold ${
                isDark ? 'text-slate-300' : 'text-slate-700'
              }`}
            >
              {Math.round(zoom * 100)}%
            </span>
          </div>

          {isRound && (
            <label
              className={`flex items-center gap-2 text-xs cursor-pointer ${
                isDark ? 'text-slate-300' : 'text-slate-600'
              }`}
            >
              <input
                type="checkbox"
                checked={transparentCircleCutout}
                onChange={(e) => setTransparentCircleCutout(e.target.checked)}
                className="rounded accent-blue-600"
              />
              Export transparent circular PNG cutout (leave unchecked for full-bleed avatar frames)
            </label>
          )}

          {/* Footer Action Buttons */}
          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <button
              type="button"
              disabled={exporting}
              onClick={handleUseOriginal}
              className={`rounded-xl border px-3.5 py-2 text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50 ${
                isDark
                  ? 'border-white/15 bg-white/5 text-slate-300 hover:bg-white/10'
                  : 'border-slate-300 bg-slate-100 text-slate-700 hover:bg-slate-200'
              }`}
            >
              Upload Full Image (Skip Crop)
            </button>

            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={exporting}
                onClick={onClose}
                className={`rounded-xl px-3.5 py-2 text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50 ${
                  isDark
                    ? 'text-slate-400 hover:bg-white/10 hover:text-white'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                }`}
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={exporting || naturalSize.w <= 0}
                onClick={handleApplyCrop}
                className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-4 py-2 text-xs font-bold text-white shadow-md transition-colors hover:bg-blue-500 cursor-pointer disabled:opacity-50"
              >
                <Check className="h-3.5 w-3.5" />
                {exporting ? 'Cropping & Uploading...' : 'Apply Crop & Upload'}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
