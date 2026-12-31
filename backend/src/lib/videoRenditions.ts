import { spawn } from 'child_process';
import crypto from 'crypto';
import fs from 'fs';
import http from 'http';
import os from 'os';
import path from 'path';
import { Readable } from 'stream';
import { Request, Response } from 'express';
import ffmpegStatic from 'ffmpeg-static';
import { prisma } from './prisma';
import { env, isR2Configured } from '../config/env';
import {
  createPresignedPlaybackUrl,
  uploadFileToStoragePool,
  verifyObjectExists,
} from './r2';

export const VIRTUAL_HLS_ORIGIN = 'https://vhls.learnix.internal';
export const VIRTUAL_QDL_ORIGIN = 'https://vqdl.learnix.internal';
const SEG_DURATION_SEC = 6;

const FFMPEG_BIN: string | null = (() => {
  if (typeof ffmpegStatic === 'string' && ffmpegStatic && fs.existsSync(ffmpegStatic)) {
    try {
      fs.chmodSync(ffmpegStatic, 0o755);
    } catch {
      // ignore on read-only / Windows filesystems
    }
    return ffmpegStatic;
  }
  return null;
})();

export function isFfmpegAvailable(): boolean {
  return Boolean(FFMPEG_BIN);
}

// ============================================================================
// Internal 127.0.0.1 Loopback HTTP Byte-Range Proxy for Static Linux FFmpeg
// ============================================================================
// Linux `ffmpeg-static` (John Van Sickle static glibc build) lacks DNS resolution
// in containers without `nscd` ("A limitation of statically linking glibc is the
// loss of DNS resolution") and uses static GnuTLS CA paths.
// Routing remote HTTPS URLs through a numeric `http://127.0.0.1:<port>/src/<token>.mp4`
// loopback range proxy lets Node.js handle DNS + OpenSSL 3 TLS + Cloudflare R2 SNI +
// connection pooling while preserving full HTTP `206 Partial Content` MP4 seeking!

interface LoopbackSourceEntry {
  targetUrl: string;
  expiresAt: number;
}

const loopbackSources = new Map<string, LoopbackSourceEntry>();
let loopbackServerPort = 0;
let loopbackServerInitPromise: Promise<number> | null = null;

function pruneLoopbackSources(): void {
  const now = Date.now();
  for (const [token, entry] of loopbackSources.entries()) {
    if (entry.expiresAt < now) {
      loopbackSources.delete(token);
    }
  }
}

function ensureLoopbackProxyServer(): Promise<number> {
  if (loopbackServerPort > 0) {
    return Promise.resolve(loopbackServerPort);
  }
  if (loopbackServerInitPromise) {
    return loopbackServerInitPromise;
  }

  loopbackServerInitPromise = new Promise<number>((resolve, reject) => {
    const srv = http.createServer(async (req, res) => {
      try {
        const rawUrl = req.url || '';
        const match = /^\/src\/([a-f0-9]{24,64})(?:\.[a-z0-9]+)?$/i.exec(rawUrl.split('?')[0]);
        if (!match) {
          res.writeHead(404);
          res.end();
          return;
        }

        const entry = loopbackSources.get(match[1]);
        if (!entry || entry.expiresAt < Date.now()) {
          loopbackSources.delete(match[1]);
          res.writeHead(404);
          res.end();
          return;
        }

        const ac = new AbortController();
        const abortUpstream = () => {
          if (!ac.signal.aborted) {
            ac.abort();
          }
        };
        req.on('aborted', abortUpstream);
        res.on('close', () => {
          if (!res.writableEnded) {
            abortUpstream();
          }
        });

        const headers: Record<string, string> = {
          'User-Agent': 'Learnix-Loopback-RangeProxy/1.0',
        };
        if (typeof req.headers.range === 'string' && req.headers.range) {
          headers.Range = req.headers.range;
        }

        const method = req.method === 'HEAD' ? 'HEAD' : 'GET';
        const upstream = await fetch(entry.targetUrl, {
          method,
          headers,
          signal: ac.signal,
        });

        const outHeaders: Record<string, string> = {
          'Accept-Ranges': upstream.headers.get('accept-ranges') || 'bytes',
          Connection: 'keep-alive',
        };
        const ct = upstream.headers.get('content-type');
        if (ct) outHeaders['Content-Type'] = ct;
        const cl = upstream.headers.get('content-length');
        if (cl) outHeaders['Content-Length'] = cl;
        const cr = upstream.headers.get('content-range');
        if (cr) outHeaders['Content-Range'] = cr;

        res.writeHead(upstream.status, outHeaders);
        if (method === 'HEAD' || !upstream.body) {
          res.end();
          return;
        }

        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const nodeStream = Readable.fromWeb(upstream.body as any);
        nodeStream.on('error', () => {
          if (!res.destroyed) {
            res.destroy();
          }
        });
        res.on('error', () => {
          abortUpstream();
        });
        nodeStream.pipe(res);
      } catch {
        if (!res.headersSent) {
          res.writeHead(502);
        }
        if (!res.writableEnded) {
          res.end();
        }
      }
    });

    srv.on('error', (err) => {
      loopbackServerInitPromise = null;
      reject(err);
    });

    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address();
      if (addr && typeof addr === 'object' && addr.port > 0) {
        loopbackServerPort = addr.port;
        srv.unref();
        resolve(loopbackServerPort);
      } else {
        loopbackServerInitPromise = null;
        reject(new Error('Failed to bind loopback range proxy'));
      }
    });
  });

  return loopbackServerInitPromise;
}

async function toFfmpegAccessibleInput(
  rawInput: string,
  ttlMs = 120_000
): Promise<{ ffmpegInput: string; cleanup: () => void }> {
  if (!/^https?:\/\//i.test(rawInput) || rawInput.startsWith('http://127.0.0.1:')) {
    return { ffmpegInput: rawInput, cleanup: () => {} };
  }
  if (loopbackSources.size > 512) {
    pruneLoopbackSources();
  }
  const port = await ensureLoopbackProxyServer();
  const token = crypto.randomBytes(20).toString('hex');
  loopbackSources.set(token, {
    targetUrl: rawInput,
    expiresAt: Date.now() + ttlMs,
  });
  return {
    ffmpegInput: `http://127.0.0.1:${port}/src/${token}.mp4`,
    cleanup: () => {
      loopbackSources.delete(token);
    },
  };
}

export interface QualityTierSpec {
  height: number;
  label: string;
  bandwidthBps: number;
  videoTargetKbps: number;
  videoMaxKbps: number;
  audioKbps: number;
  crf: number;
  fps: number;
  relativeWeight: number;
}

export const STANDARD_QUALITY_SPECS: readonly QualityTierSpec[] = [
  {
    height: 1080,
    label: '1080p',
    bandwidthBps: 2_050_000,
    videoTargetKbps: 1680,
    videoMaxKbps: 1920,
    audioKbps: 128,
    crf: 25,
    fps: 24,
    relativeWeight: 1.0,
  },
  {
    height: 720,
    label: '720p',
    bandwidthBps: 1_180_000,
    videoTargetKbps: 920,
    videoMaxKbps: 1080,
    audioKbps: 96,
    crf: 26,
    fps: 24,
    relativeWeight: 0.56,
  },
  {
    height: 480,
    label: '480p',
    bandwidthBps: 720_000,
    videoTargetKbps: 540,
    videoMaxKbps: 650,
    audioKbps: 80,
    crf: 27,
    fps: 24,
    relativeWeight: 0.35,
  },
  {
    height: 360,
    label: '360p',
    bandwidthBps: 420_000,
    videoTargetKbps: 300,
    videoMaxKbps: 370,
    audioKbps: 64,
    crf: 28,
    fps: 24,
    relativeWeight: 0.21,
  },
  {
    height: 144,
    label: '144p',
    bandwidthBps: 195_000,
    videoTargetKbps: 130,
    videoMaxKbps: 165,
    audioKbps: 48,
    crf: 31,
    fps: 20,
    relativeWeight: 0.105,
  },
] as const;

export function normalizeTierHeight(width: number, height: number): number {
  if (!height || height <= 0) return 0;
  const shortEdge = width > 0 && height > 0 ? Math.min(width, height) : height;
  if (shortEdge >= 120 && shortEdge <= 180) return 144;
  if (shortEdge > 180 && shortEdge <= 270) return 240;
  if (shortEdge > 270 && shortEdge <= 400) return 360;
  if (shortEdge > 400 && shortEdge <= 560) return 480;
  if (shortEdge >= 640 && shortEdge <= 820) return 720;
  if (shortEdge >= 960 && shortEdge <= 1160) return 1080;
  return shortEdge;
}

export function parseRequestedQualityHeight(rawQuality?: string | null): number {
  if (!rawQuality) return 720;
  const digits = String(rawQuality).replace(/[^0-9]/g, '');
  const parsed = parseInt(digits, 10);
  if (!Number.isFinite(parsed) || parsed < 120) return 720;
  return normalizeTierHeight(0, parsed);
}

export function getTierSpecForHeight(targetH: number): QualityTierSpec {
  for (const spec of STANDARD_QUALITY_SPECS) {
    if (targetH >= spec.height) {
      return spec;
    }
  }
  return STANDARD_QUALITY_SPECS[STANDARD_QUALITY_SPECS.length - 1];
}

export function estimateTierFileSizeBytes(params: {
  targetHeight: number;
  sourceMaxTier: number;
  sourceFileSizeBytes: number;
  durationSec: number;
}): number {
  const { targetHeight, sourceMaxTier, sourceFileSizeBytes, durationSec } = params;
  const targetSpec = getTierSpecForHeight(targetHeight);
  const topSpec = getTierSpecForHeight(sourceMaxTier >= 144 ? sourceMaxTier : 1080);

  if (targetHeight >= sourceMaxTier && sourceFileSizeBytes > 1024 * 1024) {
    return sourceFileSizeBytes;
  }

  if (durationSec > 0) {
    const bitrateEstimate = Math.round(
      ((targetSpec.videoTargetKbps + targetSpec.audioKbps) * 1000 * durationSec) / 8
    );
    if (sourceFileSizeBytes > 1024 * 1024) {
      const ratio = Math.min(0.95, targetSpec.relativeWeight / Math.max(0.105, topSpec.relativeWeight));
      const proportional = Math.round(sourceFileSizeBytes * ratio);
      return Math.max(512 * 1024, Math.min(proportional, bitrateEstimate * 1.35));
    }
    return Math.max(512 * 1024, bitrateEstimate);
  }

  if (sourceFileSizeBytes > 1024 * 1024) {
    const ratio = Math.min(1.0, targetSpec.relativeWeight / Math.max(0.105, topSpec.relativeWeight));
    return Math.max(512 * 1024, Math.round(sourceFileSizeBytes * ratio));
  }

  return Math.max(
    1024 * 1024,
    Math.round(((targetSpec.videoTargetKbps + targetSpec.audioKbps) * 1000 * 900) / 8)
  );
}

export interface ProbedVideoMeta {
  width: number;
  height: number;
  maxTier: number;
  durationSec: number;
  playableByFfmpeg: boolean;
  probedAtMs: number;
}

const probeCache = new Map<string, ProbedVideoMeta>();
const probeInFlight = new Map<string, Promise<ProbedVideoMeta>>();

const CACHE_DIR = path.join(os.tmpdir(), 'learnix-vhls-cache');
const QDL_TMP_DIR = path.join(os.tmpdir(), 'learnix-vqdl-tmp');
fs.mkdirSync(CACHE_DIR, { recursive: true });
fs.mkdirSync(QDL_TMP_DIR, { recursive: true });

const MAX_SEGMENT_DISK_CACHE_BYTES = 240 * 1024 * 1024; // 240 MB strict disk cap, 0 RAM retention
let lastCachePruneMs = 0;

function pruneSegmentDiskCacheIfNeeded(): void {
  const now = Date.now();
  if (now - lastCachePruneMs < 30_000) return;
  lastCachePruneMs = now;

  fs.promises
    .readdir(CACHE_DIR)
    .then(async (names) => {
      const entries: Array<{ fullPath: string; size: number; mtimeMs: number }> = [];
      let totalBytes = 0;
      for (const name of names) {
        if (name.endsWith('.part')) continue;
        const fullPath = path.join(CACHE_DIR, name);
        try {
          const st = await fs.promises.stat(fullPath);
          if (st.isFile()) {
            totalBytes += st.size;
            entries.push({ fullPath, size: st.size, mtimeMs: st.mtimeMs });
          }
        } catch {
          // ignore race
        }
      }
      if (totalBytes <= MAX_SEGMENT_DISK_CACHE_BYTES) return;
      entries.sort((a, b) => a.mtimeMs - b.mtimeMs);
      for (const item of entries) {
        if (totalBytes <= MAX_SEGMENT_DISK_CACHE_BYTES * 0.75) break;
        try {
          await fs.promises.unlink(item.fullPath);
          totalBytes -= item.size;
        } catch {
          // ignore
        }
      }
    })
    .catch(() => {});
}

// Priority concurrency semaphore: real viewer requests jump ahead of background lookahead prefetches
const MAX_CONCURRENT_SEGMENT_JOBS = 2;
let activeSegmentJobs = 0;
interface SegmentWaiter { key: string; run: () => void }
const highPrioritySegmentQueue: SegmentWaiter[] = [];
const lowPrioritySegmentQueue: SegmentWaiter[] = [];

function acquireSegmentSlot(key: string, highPriority = true): Promise<void> {
  if (activeSegmentJobs < MAX_CONCURRENT_SEGMENT_JOBS) {
    activeSegmentJobs += 1;
    return Promise.resolve();
  }
  return new Promise((resolve) => {
    const waiter = () => {
      activeSegmentJobs += 1;
      resolve();
    };
    if (highPriority) {
      highPrioritySegmentQueue.push({ key, run: waiter });
    } else {
      lowPrioritySegmentQueue.push({ key, run: waiter });
    }
  });
}

function releaseSegmentSlot(): void {
  activeSegmentJobs = Math.max(0, activeSegmentJobs - 1);
  const next = highPrioritySegmentQueue.shift() || lowPrioritySegmentQueue.shift();
  if (next) next.run();
}

function promoteSegmentJob(key: string): void {
  const index = lowPrioritySegmentQueue.findIndex((waiter) => waiter.key === key);
  if (index >= 0) highPrioritySegmentQueue.push(...lowPrioritySegmentQueue.splice(index, 1));
}

const MAX_CONCURRENT_DOWNLOAD_JOBS = 1;
let activeDownloadJobs = 0;
const downloadWaitQueue: Array<() => void> = [];

function acquireDownloadSlot(): Promise<void> {
  if (activeDownloadJobs < MAX_CONCURRENT_DOWNLOAD_JOBS) {
    activeDownloadJobs += 1;
    return Promise.resolve();
  }
  return new Promise((resolve) => {
    downloadWaitQueue.push(() => {
      activeDownloadJobs += 1;
      resolve();
    });
  });
}

function releaseDownloadSlot(): void {
  activeDownloadJobs = Math.max(0, activeDownloadJobs - 1);
  const next = downloadWaitQueue.shift();
  if (next) next();
}

export function isVirtualHlsUrl(url?: string | null): boolean {
  return Boolean(url && url.startsWith(`${VIRTUAL_HLS_ORIGIN}/`));
}

export function isVirtualDownloadUrl(url?: string | null): boolean {
  return Boolean(url && url.startsWith(`${VIRTUAL_QDL_ORIGIN}/`));
}

export function makeVirtualMasterUrl(lessonId: string): string {
  return `${VIRTUAL_HLS_ORIGIN}/${encodeURIComponent(lessonId)}/master.m3u8`;
}

export function makeVirtualDownloadUrl(lessonId: string, height: number): string {
  return `${VIRTUAL_QDL_ORIGIN}/${encodeURIComponent(lessonId)}/${height}p.mp4`;
}

const cachedLessonFfmpegInputs = new Map<
  string,
  { ffmpegInput: string; expiresAt: number }
>();

export async function resolveSourceInputForTicket(ticket: {
  sourceMode: 'R2' | 'LOCAL' | 'EXTERNAL_HLS';
  sourceTarget: string;
}): Promise<string | null> {
  if (ticket.sourceMode === 'R2' && isR2Configured) {
    return createPresignedPlaybackUrl(ticket.sourceTarget, 7200);
  }
  if (ticket.sourceMode === 'LOCAL' && !/^https?:\/\//i.test(ticket.sourceTarget)) {
    const localPath = path.join(env.localStorageDir, ticket.sourceTarget);
    return fs.existsSync(localPath) ? localPath : null;
  }
  if (/^https?:\/\//i.test(ticket.sourceTarget)) {
    return ticket.sourceTarget;
  }
  return null;
}

async function getReusableFfmpegInputForTicket(ticket: {
  lessonId: string;
  sourceMode: 'R2' | 'LOCAL' | 'EXTERNAL_HLS';
  sourceTarget: string;
}): Promise<string | null> {
  const cacheKey = `${ticket.lessonId}:${ticket.sourceMode}:${ticket.sourceTarget}`;
  const now = Date.now();
  const hit = cachedLessonFfmpegInputs.get(cacheKey);
  if (hit && hit.expiresAt - now > 120_000) {
    return hit.ffmpegInput;
  }
  const rawInput = await resolveSourceInputForTicket(ticket);
  if (!rawInput) return null;
  const ttlMs = 35 * 60_000;
  const wrapped = await toFfmpegAccessibleInput(rawInput, ttlMs);
  cachedLessonFfmpegInputs.set(cacheKey, {
    ffmpegInput: wrapped.ffmpegInput,
    expiresAt: now + ttlMs,
  });
  return wrapped.ffmpegInput;
}

export function getCachedProbedMetadata(lessonId: string): ProbedVideoMeta | null {
  const cached = probeCache.get(lessonId);
  if (!cached) return null;
  const maxAgeMs = cached.playableByFfmpeg ? 6 * 3600_000 : 20_000;
  return Date.now() - cached.probedAtMs < maxAgeMs ? cached : null;
}

export async function probeSourceMetadata(params: {
  lessonId: string;
  sourceMode: 'R2' | 'LOCAL' | 'EXTERNAL_HLS';
  sourceTarget: string;
  knownDurationSec?: number;
  qualitiesJson?: string | null;
}): Promise<ProbedVideoMeta> {
  const cached = probeCache.get(params.lessonId);
  if (cached) {
    const maxAgeMs = cached.playableByFfmpeg ? 6 * 3600_000 : 20_000;
    if (Date.now() - cached.probedAtMs < maxAgeMs) {
      return cached;
    }
  }

  const inflight = probeInFlight.get(params.lessonId);
  if (inflight) return inflight;

  const job = (async (): Promise<ProbedVideoMeta> => {
    let fallbackMaxTier = 1080;
    try {
      const parsedQ = JSON.parse(params.qualitiesJson || '[]');
      if (Array.isArray(parsedQ) && parsedQ.length > 0) {
        const heights = parsedQ
          .map((x) => parseInt(String(x).replace(/[^0-9]/g, ''), 10))
          .filter((n) => Number.isFinite(n) && n >= 144);
        if (heights.length > 0) {
          fallbackMaxTier = Math.max(...heights);
        }
      }
    } catch {
      // ignore
    }

    let width = fallbackMaxTier >= 1080 ? 1920 : fallbackMaxTier >= 720 ? 1280 : 854;
    let height = fallbackMaxTier;
    let durationSec = Math.max(0, Math.floor(Number(params.knownDurationSec) || 0));
    let playableByFfmpeg = false;

    if (FFMPEG_BIN) {
      const inputPath = await resolveSourceInputForTicket({
        sourceMode: params.sourceMode,
        sourceTarget: params.sourceTarget,
      });
      if (inputPath) {
        const proxyWrap = await toFfmpegAccessibleInput(inputPath, 45_000).catch(() => ({
          ffmpegInput: inputPath,
          cleanup: () => {},
        }));
        try {
          const probed = await new Promise<{ w: number; h: number; dur: number; errSample: string }>(
            (resolve) => {
              const args: string[] = ['-hide_banner', '-nostdin'];
              if (/^https?:\/\//i.test(proxyWrap.ffmpegInput)) {
                args.push('-rw_timeout', '8000000');
              }
              args.push('-i', proxyWrap.ffmpegInput);

              const proc = spawn(FFMPEG_BIN, args, { stdio: ['ignore', 'ignore', 'pipe'] });
              let stderr = '';
              const killTimer = setTimeout(() => {
                try {
                  proc.kill('SIGKILL');
                } catch {
                  // ignore
                }
              }, 8500);

              proc.stderr.on('data', (chunk: Buffer) => {
                if (stderr.length < 24_000) {
                  stderr += chunk.toString('utf8');
                }
              });

              proc.on('close', () => {
                clearTimeout(killTimer);
                let dur = 0;
                const durMatch = /Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/.exec(stderr);
                if (durMatch) {
                  dur =
                    parseInt(durMatch[1], 10) * 3600 +
                      parseInt(durMatch[2], 10) * 60 +
                      parseFloat(durMatch[3]);
                }
                let w = 0;
                let h = 0;
                const resMatch = /Stream\s+#\d+:\d+.*Video:.*?\b(\d{2,5})x(\d{2,5})\b/.exec(stderr);
                if (resMatch) {
                  w = parseInt(resMatch[1], 10) || 0;
                  h = parseInt(resMatch[2], 10) || 0;
                }
                resolve({ w, h, dur, errSample: stderr.slice(-400) });
              });

              proc.on('error', (err) => {
                clearTimeout(killTimer);
                resolve({ w: 0, h: 0, dur: 0, errSample: err.message });
              });
            }
          );

          if (probed.w > 0 && probed.h > 0) {
            width = probed.w;
            height = probed.h;
            playableByFfmpeg = true;
          } else {
            console.warn(
              `[VideoProbe] FFmpeg probe did not detect video stream for lesson ${params.lessonId}: ${probed.errSample.replace(/\s+/g, ' ').trim()}`
            );
          }
          if (probed.dur > 0) {
            durationSec = probed.dur;
            if (!params.knownDurationSec || params.knownDurationSec <= 0) {
              void prisma.lesson
                .update({
                  where: { id: params.lessonId },
                  data: { durationSec: probed.dur },
                })
                .catch(() => {});
            }
          }
        } finally {
          proxyWrap.cleanup();
        }
      }
    }

    const maxTier = Math.max(144, normalizeTierHeight(width, height) || fallbackMaxTier);
    const meta: ProbedVideoMeta = {
      width,
      height,
      maxTier,
      durationSec: durationSec > 0 ? durationSec : 1800,
      playableByFfmpeg,
      probedAtMs: Date.now(),
    };
    probeCache.set(params.lessonId, meta);
    return meta;
  })().finally(() => {
    probeInFlight.delete(params.lessonId);
  });

  probeInFlight.set(params.lessonId, job);
  return job;
}

export async function buildVirtualHlsManifest(
  virtualUrl: string,
  ticket: {
    lessonId: string;
    sourceMode: 'R2' | 'LOCAL' | 'EXTERNAL_HLS';
    sourceTarget: string;
    durationSec: number;
  }
): Promise<string | null> {
  const parsed = new URL(virtualUrl);
  const parts = parsed.pathname.replace(/^\/+/, '').split('/');
  if (parts.length < 2) return null;
  const lessonId = decodeURIComponent(parts[0]);
  const fileName = parts[1];

  const meta = await probeSourceMetadata({
    lessonId,
    sourceMode: ticket.sourceMode,
    sourceTarget: ticket.sourceTarget,
    knownDurationSec: ticket.durationSec,
  });

  const portrait = meta.height > meta.width && meta.width > 0;
  const aspect =
    meta.width > 0 && meta.height > 0
      ? Math.max(meta.width, meta.height) / Math.max(1, Math.min(meta.width, meta.height))
      : 16 / 9;

  const activeTiers = STANDARD_QUALITY_SPECS.filter((s) => s.height <= meta.maxTier);
  const rawTiers =
    activeTiers.length > 0 ? [...activeTiers] : [STANDARD_QUALITY_SPECS[STANDARD_QUALITY_SPECS.length - 1]];

  // Order fast-start balanced tier (480p or 720p) first in master.m3u8 so first-frame time-to-play is <500ms,
  // while both Android and Web UI menus sort all tiers descending (Auto, 1080p, 720p, 480p, 360p, 144p).
  const preferredStartIdx = rawTiers.findIndex((t) => t.height === 480);
  const fallbackStartIdx = preferredStartIdx >= 0 ? preferredStartIdx : rawTiers.findIndex((t) => t.height === 720);
  const orderedTiers: QualityTierSpec[] =
    fallbackStartIdx > 0
      ? [rawTiers[fallbackStartIdx], ...rawTiers.filter((_, idx) => idx !== fallbackStartIdx)]
      : rawTiers;

  if (fileName === 'master.m3u8') {
    const lines: string[] = ['#EXTM3U', '#EXT-X-VERSION:3', '#EXT-X-INDEPENDENT-SEGMENTS'];
    for (const tier of orderedTiers) {
      const shortSide = Math.max(144, Math.floor(tier.height / 2) * 2);
      const longSide = Math.max(shortSide, Math.floor(Math.round(shortSide * aspect) / 2) * 2);
      const resW = portrait ? shortSide : longSide;
      const resH = portrait ? longSide : shortSide;
      lines.push(
        `#EXT-X-STREAM-INF:BANDWIDTH=${tier.bandwidthBps},AVERAGE-BANDWIDTH=${
          (tier.videoTargetKbps + tier.audioKbps) * 1000
        },RESOLUTION=${resW}x${resH},CODECS="avc1.42e01f,mp4a.40.2",NAME="${tier.label}"`
      );
      lines.push(`variant_${tier.height}.m3u8`);
    }
    return lines.join('\n') + '\n';
  }

  const varMatch = /^variant_(\d+)\.m3u8$/i.exec(fileName);
  if (!varMatch) return null;

  const tierHeight = parseInt(varMatch[1], 10);
  if (!rawTiers.some((tier) => tier.height === tierHeight)) return null;
  const totalSec = Math.max(0.001, meta.durationSec);
  const segCount = Math.max(1, Math.ceil(totalSec / SEG_DURATION_SEC));

  const lines: string[] = [
    '#EXTM3U',
    '#EXT-X-VERSION:3',
    `#EXT-X-TARGETDURATION:${SEG_DURATION_SEC + 1}`,
    '#EXT-X-PLAYLIST-TYPE:VOD',
    '#EXT-X-MEDIA-SEQUENCE:0',
  ];

  for (let i = 0; i < segCount; i++) {
    const startSec = i * SEG_DURATION_SEC;
    const dur = Math.min(SEG_DURATION_SEC, totalSec - startSec);
    lines.push(`#EXTINF:${dur.toFixed(3)},`);
    lines.push(`seg_${tierHeight}_${i}.ts`);
  }
  lines.push('#EXT-X-ENDLIST');
  return lines.join('\n') + '\n';
}

const inFlightSegments = new Map<string, Promise<string>>();

function scheduleLookaheadPrefetch(
  lessonId: string,
  tierHeight: number,
  nextSegIndex: number,
  maxSegCount: number,
  ticket: {
    lessonId: string;
    sourceMode: 'R2' | 'LOCAL' | 'EXTERNAL_HLS';
    sourceTarget: string;
    durationSec: number;
  }
): void {
  if (nextSegIndex < 0 || nextSegIndex >= maxSegCount) return;
  if (lowPrioritySegmentQueue.length > 4) return;

  const nextUrl = `${VIRTUAL_HLS_ORIGIN}/${encodeURIComponent(lessonId)}/seg_${tierHeight}_${nextSegIndex}.ts`;
  void getOrTranscodeVirtualHlsSegment(nextUrl, ticket, true)
    .then((resPath) => {
      if (resPath && nextSegIndex + 1 < maxSegCount && highPrioritySegmentQueue.length === 0) {
        const secondUrl = `${VIRTUAL_HLS_ORIGIN}/${encodeURIComponent(lessonId)}/seg_${tierHeight}_${nextSegIndex + 1}.ts`;
        void getOrTranscodeVirtualHlsSegment(secondUrl, ticket, true).catch(() => {});
      }
    })
    .catch(() => {});
}

export async function getOrTranscodeVirtualHlsSegment(
  virtualUrl: string,
  ticket: {
    lessonId: string;
    sourceMode: 'R2' | 'LOCAL' | 'EXTERNAL_HLS';
    sourceTarget: string;
    durationSec: number;
  },
  isPrefetch = false
): Promise<string | null> {
  if (!FFMPEG_BIN) return null;
  const parsed = new URL(virtualUrl);
  const parts = parsed.pathname.replace(/^\/+/, '').split('/');
  if (parts.length < 2) return null;
  const lessonId = decodeURIComponent(parts[0]);
  const segMatch = /^seg_(\d+)_(\d+)\.ts$/i.exec(parts[1]);
  if (!segMatch) return null;

  const tierHeight = parseInt(segMatch[1], 10);
  const segIndex = parseInt(segMatch[2], 10);
  if (!Number.isFinite(tierHeight) || !Number.isFinite(segIndex) || segIndex < 0) {
    return null;
  }

  const safeLesson = lessonId.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 48);
  const sourceVersion = crypto.createHash('sha256')
    .update(`${ticket.sourceMode}:${ticket.sourceTarget}`).digest('hex').slice(0, 12);
  const cacheKey = `${safeLesson}_${sourceVersion}_${tierHeight}p_s6v4_${segIndex}`;
  const outPath = path.join(CACHE_DIR, `${cacheKey}.ts`);

  try {
    const st = await fs.promises.stat(outPath);
    if (st.isFile() && st.size > 188) {
      const nowDate = new Date();
      void fs.promises.utimes(outPath, nowDate, nowDate).catch(() => {});
      if (!isPrefetch) {
        const approxTotal = Math.max(1, ticket.durationSec || 1800);
        const maxSegCount = Math.max(1, Math.ceil(approxTotal / SEG_DURATION_SEC));
        scheduleLookaheadPrefetch(lessonId, tierHeight, segIndex + 1, maxSegCount, ticket);
      }
      return outPath;
    }
  } catch {
    // cache miss
  }

  const existingJob = inFlightSegments.get(cacheKey);
  if (existingJob) {
    if (!isPrefetch) {
      // A segment initially queued as lookahead is now needed for playback.
      // Do not leave the viewer waiting behind other background transcodes.
      promoteSegmentJob(cacheKey);
      return existingJob.then((p) => {
        const approxTotal = Math.max(1, ticket.durationSec || 1800);
        const maxSegCount = Math.max(1, Math.ceil(approxTotal / SEG_DURATION_SEC));
        scheduleLookaheadPrefetch(lessonId, tierHeight, segIndex + 1, maxSegCount, ticket);
        return p;
      });
    }
    return existingJob;
  }

  const job = (async (): Promise<string> => {
    await acquireSegmentSlot(cacheKey, !isPrefetch);
    const partPath = `${outPath}.${process.pid}.${Date.now()}.part`;
    try {
      // Re-check disk cache in case a parallel worker just completed it while waiting in queue
      try {
        const stCached = await fs.promises.stat(outPath);
        if (stCached.isFile() && stCached.size > 188) {
          return outPath;
        }
      } catch {
        // continue to transcode
      }

      const [meta, inputPath] = await Promise.all([
        probeSourceMetadata({
          lessonId,
          sourceMode: ticket.sourceMode,
          sourceTarget: ticket.sourceTarget,
          knownDurationSec: ticket.durationSec,
        }),
        getReusableFfmpegInputForTicket(ticket),
      ]);
      if (!inputPath) {
        throw new Error('Upstream video source unavailable');
      }

      const startSec = segIndex * SEG_DURATION_SEC;
      if (startSec >= meta.durationSec || !STANDARD_QUALITY_SPECS.some(
        (tier) => tier.height === tierHeight && tier.height <= meta.maxTier
      )) throw new Error('Requested rendition segment is unavailable');
      const durSec = Math.min(SEG_DURATION_SEC, meta.durationSec - startSec);
      const endSec = startSec + durSec;
      // Decode preceding VFR frames, then trim audio and video on the same
      // absolute source timeline so changing rendition preserves their offset.
      const preSeekSec = Math.max(0, startSec - 0.5);

      const spec = getTierSpecForHeight(tierHeight);
      const portrait = meta.height > meta.width && meta.width > 0;
      const evenTier = Math.max(144, Math.floor(spec.height / 2) * 2);
      const targetFps = spec.fps;
      const gopFrames = targetFps * 2;
      const scaleExpr = portrait
        ? `scale=${evenTier}:-2:flags=fast_bilinear`
        : `scale=-2:${evenTier}:flags=fast_bilinear`;
      const videoFilter = `fps=fps=${targetFps}:start_time=${startSec.toFixed(3)},trim=start=${startSec.toFixed(3)}:end=${endSec.toFixed(3)},${scaleExpr}`;
      const audioFilter = `atrim=start=${startSec.toFixed(3)}:end=${endSec.toFixed(3)},aresample=async=1`;

      const args: string[] = ['-hide_banner', '-loglevel', 'error', '-nostdin', '-threads', '2'];
      if (/^https?:\/\//i.test(inputPath)) {
        args.push('-rw_timeout', '15000000');
      }
      args.push(
        '-ss',
        preSeekSec.toFixed(3),
        '-copyts',
        '-i',
        inputPath,
        '-to',
        endSec.toFixed(3),
        '-map',
        '0:v:0',
        '-map',
        '0:a:0?',
        '-vf',
        videoFilter,
        '-af',
        audioFilter,
        '-c:v',
        'libx264',
        '-preset',
        'ultrafast',
        '-tune',
        'zerolatency',
        '-profile:v',
        'baseline',
        '-pix_fmt',
        'yuv420p',
        '-crf',
        String(spec.crf),
        '-maxrate',
        `${spec.videoMaxKbps}k`,
        '-bufsize',
        `${spec.videoMaxKbps * 2}k`,
        '-g',
        String(gopFrames),
        '-keyint_min',
        String(gopFrames),
        '-sc_threshold',
        '0',
        '-c:a',
        'aac',
        '-b:a',
        `${spec.audioKbps}k`,
        '-ac',
        '2',
        '-ar',
        '48000',
        '-mpegts_copyts',
        '1',
        // AAC adds one 1024-sample priming frame. Use the same mux offset for
        // EVERY segment instead of letting segment zero alone shift its PTS to
        // avoid negative audio timestamps (which misaligns subsequent levels).
        '-avoid_negative_ts',
        'disabled',
        '-output_ts_offset',
        (1024 / 48000).toFixed(6),
        '-muxdelay',
        '0',
        '-f',
        'mpegts',
        '-y',
        partPath
      );

      await new Promise<void>((resolve, reject) => {
        const proc = spawn(FFMPEG_BIN!, args, { stdio: ['ignore', 'ignore', 'pipe'] });
        let errLog = '';
        const timeout = setTimeout(() => {
          try {
            proc.kill('SIGKILL');
          } catch {
            // ignore
          }
          reject(new Error('Segment transcode timed out'));
        }, 28_000);

        proc.stderr.on('data', (d: Buffer) => {
          if (errLog.length < 4000) errLog += d.toString('utf8');
        });
        proc.on('error', (err) => {
          clearTimeout(timeout);
          reject(err);
        });
        proc.on('close', (code) => {
          clearTimeout(timeout);
          if (code === 0) resolve();
          else reject(new Error(`FFmpeg segment exited with ${code}: ${errLog.slice(0, 400)}`));
        });
      });

      const st = await fs.promises.stat(partPath);
      if (!st.isFile() || st.size < 188) {
        throw new Error('Transcoded TS segment empty');
      }
      await fs.promises.rename(partPath, outPath);
      pruneSegmentDiskCacheIfNeeded();

      if (!isPrefetch) {
        const maxSegCount = Math.max(1, Math.ceil(Math.max(1, meta.durationSec) / SEG_DURATION_SEC));
        scheduleLookaheadPrefetch(lessonId, tierHeight, segIndex + 1, maxSegCount, ticket);
      }
      return outPath;
    } finally {
      releaseSegmentSlot();
      void fs.promises.unlink(partPath).catch(() => {});
    }
  })().finally(() => {
    inFlightSegments.delete(cacheKey);
  });

  inFlightSegments.set(cacheKey, job);
  return job;
}

function renditionMetaKey(lessonId: string, height: number): string {
  return `video_rendition_v1:${lessonId}:${height}p`;
}

export async function findCachedR2Rendition(
  lessonId: string,
  height: number
): Promise<{ objectKey: string; fileSizeBytes: number } | null> {
  if (!isR2Configured) return null;
  try {
    const row = await prisma.systemMeta.findUnique({
      where: { key: renditionMetaKey(lessonId, height) },
    });
    if (!row?.value) return null;
    const parsed = JSON.parse(row.value) as { objectKey?: string; fileSizeBytes?: number };
    if (!parsed.objectKey) return null;
    const verified = await verifyObjectExists(parsed.objectKey);
    if (!verified.exists || verified.size < 4096) {
      return null;
    }
    return {
      objectKey: parsed.objectKey,
      fileSizeBytes: verified.size,
    };
  } catch {
    return null;
  }
}

/**
 * Streams a hardware-verified Android offline download transcoded to the exact requested quality tier
 * (e.g. 144p, 360p, 480p, 720p) as a fragmented MP4 while teeing to disk & caching into R2 in the background.
 */
export async function streamAndCacheQualityDownloadMp4(
  req: Request,
  res: Response,
  virtualUrl: string,
  ticket: {
    lessonId: string;
    sourceMode: 'R2' | 'LOCAL' | 'EXTERNAL_HLS';
    sourceTarget: string;
    durationSec: number;
  }
): Promise<void> {
  if (!FFMPEG_BIN) {
    res.status(503).json({ error: 'Quality transcoder unavailable' });
    return;
  }

  const parsed = new URL(virtualUrl);
  const parts = parsed.pathname.replace(/^\/+/, '').split('/');
  const lessonId = decodeURIComponent(parts[0] || ticket.lessonId);
  const tierMatch = /^(\d+)p\.mp4$/i.exec(parts[1] || '');
  const tierHeight = tierMatch ? parseInt(tierMatch[1], 10) : 360;

  // Fast-path: if another student finished caching this rendition into R2 in the meantime, pipe from R2
  const cachedR2 = await findCachedR2Rendition(lessonId, tierHeight);
  if (cachedR2) {
    const signedUrl = await createPresignedPlaybackUrl(cachedR2.objectKey, 7200);
    if (signedUrl) {
      const upstreamHeaders: Record<string, string> = { 'User-Agent': 'Learnix-BSA-Gateway/1.0' };
      if (req.headers.range) upstreamHeaders.Range = String(req.headers.range);
      const upstream = await fetch(signedUrl, { headers: upstreamHeaders });
      if (upstream.ok || upstream.status === 206) {
        res.status(upstream.status);
        res.setHeader('Content-Type', 'video/mp4');
        res.setHeader('Accept-Ranges', 'bytes');
        const cl = upstream.headers.get('content-length');
        const cr = upstream.headers.get('content-range');
        if (cl) res.setHeader('Content-Length', cl);
        if (cr) res.setHeader('Content-Range', cr);
        if (upstream.body) {
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          Readable.fromWeb(upstream.body as any).pipe(res);
          return;
        }
      }
    }
  }

  await acquireDownloadSlot();
  let slotReleased = false;
  let cleanupProxy: (() => void) | null = null;
  const releaseOnce = () => {
    if (cleanupProxy) {
      cleanupProxy();
      cleanupProxy = null;
    }
    if (!slotReleased) {
      slotReleased = true;
      releaseDownloadSlot();
    }
  };

  const tmpMp4Path = path.join(
    QDL_TMP_DIR,
    `dl_${lessonId.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 40)}_${tierHeight}p_${Date.now()}_${Math.random()
      .toString(36)
      .slice(2, 7)}.mp4`
  );
  let teeStream: fs.WriteStream | null = null;

  try {
    const [meta, rawInputPath] = await Promise.all([
      probeSourceMetadata({
        lessonId,
        sourceMode: ticket.sourceMode,
        sourceTarget: ticket.sourceTarget,
        knownDurationSec: ticket.durationSec,
      }),
      resolveSourceInputForTicket(ticket),
    ]);

    if (!rawInputPath) {
      releaseOnce();
      res.status(502).json({ error: 'Upstream video source unavailable' });
      return;
    }

    const proxyWrap = await toFfmpegAccessibleInput(rawInputPath, 7200_000);
    cleanupProxy = proxyWrap.cleanup;
    const inputPath = proxyWrap.ffmpegInput;

    const spec = getTierSpecForHeight(tierHeight);
    const portrait = meta.height > meta.width && meta.width > 0;
    const evenTier = Math.max(144, Math.floor(spec.height / 2) * 2);
    const scaleExpr = portrait
      ? `scale=${evenTier}:-2:flags=fast_bilinear`
      : `scale=-2:${evenTier}:flags=fast_bilinear`;

    const args: string[] = ['-hide_banner', '-loglevel', 'error', '-nostdin', '-threads', '2'];
    if (/^https?:\/\//i.test(inputPath)) {
      args.push('-rw_timeout', '25000000');
    }
    args.push(
      '-i',
      inputPath,
      '-map',
      '0:v:0',
      '-map',
      '0:a:0?',
      '-vf',
      scaleExpr,
      '-fps_mode',
      'passthrough',
      '-af',
      'aresample=async=1',
      '-c:v',
      'libx264',
      '-preset',
      'ultrafast',
      '-profile:v',
      'main',
      '-pix_fmt',
      'yuv420p',
      '-crf',
      String(spec.crf),
      '-maxrate',
      `${spec.videoMaxKbps}k`,
      '-bufsize',
      `${spec.videoMaxKbps * 2}k`,
      '-g',
      String(spec.fps * 2),
      '-c:a',
      'aac',
      '-b:a',
      `${spec.audioKbps}k`,
      '-ac',
      '2',
      '-ar',
      '48000',
      '-movflags',
      '+frag_keyframe+empty_moov+default_base_moof',
      '-f',
      'mp4',
      'pipe:1'
    );

    const proc = spawn(FFMPEG_BIN, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    teeStream = fs.createWriteStream(tmpMp4Path);
    let teeFailed = false;
    teeStream.on('error', () => {
      teeFailed = true;
    });

    let clientAborted = false;
    let totalStreamed = 0;

    res.status(200);
    res.setHeader('Content-Type', 'video/mp4');
    res.setHeader('Cache-Control', 'no-store, no-cache, private');

    req.on('close', () => {
      if (!res.writableEnded) {
        clientAborted = true;
        try {
          proc.kill('SIGKILL');
        } catch {
          // ignore
        }
      }
    });

    proc.stdout.on('data', (chunk: Buffer) => {
      totalStreamed += chunk.length;
      if (!teeFailed && teeStream) {
        teeStream.write(chunk);
      }
      if (!clientAborted && !res.destroyed) {
        const canContinue = res.write(chunk);
        if (!canContinue) {
          proc.stdout.pause();
          res.once('drain', () => {
            if (!clientAborted) proc.stdout.resume();
          });
        }
      }
    });

    proc.on('error', () => {
      releaseOnce();
      try {
        teeStream?.destroy();
      } catch {
        // ignore
      }
      void fs.promises.unlink(tmpMp4Path).catch(() => {});
      if (!res.headersSent) {
        res.status(502).end();
      } else if (!res.writableEnded) {
        res.end();
      }
    });

    proc.on('close', (code) => {
      releaseOnce();
      if (!res.writableEnded) {
        res.end();
      }

      const finalTee = teeStream;
      teeStream = null;
      if (!finalTee) {
        void fs.promises.unlink(tmpMp4Path).catch(() => {});
        return;
      }

      finalTee.end(() => {
        if (code === 0 && !clientAborted && !teeFailed && totalStreamed > 16 * 1024 && isR2Configured) {
          const rawKey = `renditions/${lessonId.replace(/[^a-zA-Z0-9_-]/g, '_')}/${tierHeight}p.mp4`;
          uploadFileToStoragePool({
            rawKey,
            localFilePath: tmpMp4Path,
            fileSizeBytes: totalStreamed,
            contentType: 'video/mp4',
            cacheControl: 'public, max-age=31536000, immutable',
          })
            .then(async (uploaded) => {
              if (uploaded.provider === 'R2') {
                await prisma.systemMeta.upsert({
                  where: { key: renditionMetaKey(lessonId, tierHeight) },
                  update: {
                    value: JSON.stringify({
                      objectKey: uploaded.objectKey,
                      fileSizeBytes: totalStreamed,
                      updatedAt: new Date().toISOString(),
                    }),
                  },
                  create: {
                    key: renditionMetaKey(lessonId, tierHeight),
                    value: JSON.stringify({
                      objectKey: uploaded.objectKey,
                      fileSizeBytes: totalStreamed,
                      updatedAt: new Date().toISOString(),
                    }),
                  },
                });
              }
            })
            .catch(() => {})
            .finally(() => {
              void fs.promises.unlink(tmpMp4Path).catch(() => {});
            });
        } else {
          void fs.promises.unlink(tmpMp4Path).catch(() => {});
        }
      });
    });
  } catch {
    releaseOnce();
    try {
      teeStream?.destroy();
    } catch {
      // ignore
    }
    void fs.promises.unlink(tmpMp4Path).catch(() => {});
    if (!res.headersSent) {
      res.status(500).json({ error: 'Failed to prepare quality stream' });
    }
  }
}
