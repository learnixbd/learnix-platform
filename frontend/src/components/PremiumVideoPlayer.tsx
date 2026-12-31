import React, { useEffect, useRef, useState, useCallback } from 'react';
import Hls from 'hls.js';
import {
  Play,
  Pause,
  Volume2,
  VolumeX,
  Maximize2,
  Minimize2,
  Settings,
  Check,
  ChevronRight,
  ChevronLeft,
  RotateCcw,
  RotateCw,
  Shield,
} from 'lucide-react';
import { apiFetch, resolveApiUrl } from '../lib/api';
import { syncServerClock } from '../lib/deviceCrypto';
import { isNativeMobile } from '../lib/nativeSecurity';
import {
  fetchEnclaveHlsNode,
  getPrivateEnclaveMount,
  pingSwEnclaveMount,
  revokeSwEnclaveMount,
} from '../lib/swEnclave';
import { attachMp4EnclaveMseEngine, type Mp4MseEngineHandle } from '../lib/mp4MseEngine';
import {
  armFiberScraperTrapOnElement,
  buildBsaProofHeaders,
  onTamperDetected,
  secureFetch,
  unsealDrmEnvelope,
  unsealLxSeg1Buffer,
} from '../lib/webShield';

const SPEED_OPTIONS = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 1.75, 2, 2.5, 3, 4];

export interface PlayerSubtitle {
  lang: string;
  label: string;
  url: string;
}

export interface PremiumVideoPlayerProps {
  bsaHash: string;
  proofSeed: string;
  enclaveMountId?: string;
  serverTimeMs?: number;
  streamType?: 'HLS' | 'MP4';
  title: string;
  courseTitle?: string;
  subtitleTrack?: PlayerSubtitle[];
  resumePositionSec?: number;
  initialPlaybackRate?: number;
  watermarkText?: string;
  hasPrev?: boolean;
  hasNext?: boolean;
  autoPlayNext?: boolean;
  onPrev?: () => void;
  onNext?: () => void;
  onProgressSync?: (positionSec: number, durationSec: number, rate: number, completed?: boolean) => void;
  onEnclaveReloadNeeded?: (currentPosSec: number) => void;
}

function fmtTime(sec: number): string {
  if (!isFinite(sec) || sec < 0) return '0:00';
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = Math.floor(sec % 60);
  if (h > 0) return `${h}:${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
  return `${m}:${s.toString().padStart(2, '0')}`;
}

const STANDARD_TIERS_DESC = [1080, 720, 480, 360, 144] as const;

function normalizeStandardTierHeight(width: number, height: number): number {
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

function chooseOptimalTierForBandwidth(bps: number, ceilingTier: number): number {
  const cap = ceilingTier >= 120 ? ceilingTier : 1080;
  let desired: number;
  if (!bps || bps <= 0) desired = Math.min(cap, 720);
  else if (bps < 320_000) desired = 144;
  else if (bps < 750_000) desired = 360;
  else if (bps < 1_500_000) desired = 480;
  else if (bps < 3_100_000) desired = 720;
  else desired = 1080;
  return Math.min(cap, desired);
}

function buildStandardQualityOptions(
  width: number,
  height: number
): { maxTier: number; options: Array<{ index: number; label: string; height: number }> } {
  const detected = normalizeStandardTierHeight(width, height);
  const maxTier = detected >= 120 ? detected : 720;
  const tiers: number[] = [];
  if (maxTier > 1080) tiers.push(maxTier);
  for (const t of STANDARD_TIERS_DESC) {
    if (t <= maxTier && !tiers.includes(t)) {
      tiers.push(t);
    }
  }
  if (!tiers.includes(maxTier)) {
    tiers.push(maxTier);
    tiers.sort((a, b) => b - a);
  }
  if (tiers.length === 0) tiers.push(144);
  return {
    maxTier,
    options: [
      { index: -1, label: 'Auto', height: 0 },
      ...tiers.map((t) => ({ index: t, label: `${t}p`, height: t })),
    ],
  };
}

function estimateInitialAbrBandwidthBps(): number {
  try {
    const nav = navigator as Navigator & {
      connection?: { downlink?: number; effectiveType?: string; saveData?: boolean };
    };
    const conn = nav.connection;
    if (conn) {
      if (conn.saveData) return 320_000;
      if (typeof conn.downlink === 'number' && conn.downlink > 0) {
        const seeded = Math.round(conn.downlink * 1_000_000 * 0.58);
        return Math.max(220_000, Math.min(seeded, 6_500_000));
      }
      if (conn.effectiveType === 'slow-2g' || conn.effectiveType === '2g') return 220_000;
      if (conn.effectiveType === '3g') return 620_000;
    }
  } catch {
    // ignore unsupported Network Information API
  }
  return 1_200_000;
}

export const PremiumVideoPlayer: React.FC<PremiumVideoPlayerProps> = ({
  bsaHash,
  proofSeed,
  enclaveMountId,
  serverTimeMs,
  streamType = 'HLS',
  title,
  courseTitle,
  subtitleTrack = [],
  resumePositionSec = 0,
  initialPlaybackRate = 1,
  hasNext,
  autoPlayNext = true,
  onNext,
  onProgressSync,
  onEnclaveReloadNeeded,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const hlsRef = useRef<Hls | null>(null);
  const mp4MseRef = useRef<Mp4MseEngineHandle | null>(null);
  const hideTimerRef = useRef<number | null>(null);
  const singleTapTimerRef = useRef<number | null>(null);
  const seekClearTimerRef = useRef<number | null>(null);
  const initialSyncFiredRef = useRef(false);
  const isSingleTrackStreamRef = useRef(false);
  const sourceMaxTierRef = useRef(0);
  const activeQualityRef = useRef(-1);
  const latestBandwidthBpsRef = useRef(estimateInitialAbrBandwidthBps());
  const bufferingTimerRef = useRef<number | null>(null);
  const lastPlaybackTimeRef = useRef(0);
  const lastTapRef = useRef<{ time: number; side: 'left' | 'right'; count: number }>({
    time: 0,
    side: 'left',
    count: 0,
  });

  const [playing, setPlaying] = useState(false);
  const [buffering, setBuffering] = useState(true);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [bufferedPct, setBufferedPct] = useState(0);
  const [volume, setVolume] = useState(1);
  const [muted, setMuted] = useState(false);
  const [showVolumeSlider, setShowVolumeSlider] = useState(false);
  const [showRemaining, setShowRemaining] = useState(true);
  const [playbackRate, setPlaybackRate] = useState(initialPlaybackRate || 1);
  const [showControls, setShowControls] = useState(true);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [nextCountdown, setNextCountdown] = useState<number | null>(null);
  const [settingsMenu, setSettingsMenu] = useState<'none' | 'main' | 'quality' | 'speed'>('none');
  const settingsMenuRef = useRef<'none' | 'main' | 'quality' | 'speed'>('none');
  const activeOptionRef = useRef<HTMLButtonElement | null>(null);
  settingsMenuRef.current = settingsMenu;
  const [qualities, setQualities] = useState<Array<{ index: number; label: string; height: number }>>([
    { index: -1, label: 'Auto', height: 0 },
  ]);
  const [activeQuality, setActiveQuality] = useState(-1);
  activeQualityRef.current = activeQuality;
  const [autoResolutionLabel, setAutoResolutionLabel] = useState<string>('');
  const [seekFeedback, setSeekFeedback] = useState<{ side: 'left' | 'right'; seconds: number } | null>(null);
  const [securityLocked, setSecurityLocked] = useState<string | null>(null);
  const [streamError, setStreamError] = useState<string | null>(null);

  const clearBufferingNow = useCallback(() => {
    if (bufferingTimerRef.current !== null) {
      window.clearTimeout(bufferingTimerRef.current);
      bufferingTimerRef.current = null;
    }
    setBuffering(false);
  }, []);

  const scheduleBufferingSpinner = useCallback(() => {
    if (bufferingTimerRef.current !== null) return;
    bufferingTimerRef.current = window.setTimeout(() => {
      bufferingTimerRef.current = null;
      const v = videoRef.current;
      if (v && !v.paused && !v.ended) {
        setBuffering(true);
      }
    }, 260);
  }, []);

  const scheduleHideControls = useCallback(() => {
    setShowControls(true);
    if (hideTimerRef.current) window.clearTimeout(hideTimerRef.current);
    hideTimerRef.current = window.setTimeout(() => {
      if (videoRef.current && !videoRef.current.paused && settingsMenuRef.current === 'none') {
        setShowControls(false);
        setShowVolumeSlider(false);
      }
    }, 3000);
  }, []);

  useEffect(() => {
    if (settingsMenu === 'quality' || settingsMenu === 'speed') {
      const id = window.requestAnimationFrame(() => {
        activeOptionRef.current?.scrollIntoView({ block: 'center', behavior: 'instant' as ScrollBehavior });
      });
      return () => window.cancelAnimationFrame(id);
    }
  }, [settingsMenu]);

  // Anti-Inspect / Tamper listener: immediately kills MSE buffer, revokes SW enclave & revokes BSA cookie ticket on server
  useEffect(() => {
    return onTamperDetected((reason) => {
      setSecurityLocked(reason);
      revokeSwEnclaveMount();
      if (hlsRef.current) {
        hlsRef.current.destroy();
        hlsRef.current = null;
      }
      if (mp4MseRef.current) {
        mp4MseRef.current.destroy();
        mp4MseRef.current = null;
      }
      if (videoRef.current) {
        videoRef.current.pause();
        videoRef.current.removeAttribute('src');
        videoRef.current.load();
      }
      apiFetch('/video/bsa/revoke', {
        method: 'POST',
        body: JSON.stringify({ bsaHash: bsaHash || '' }),
      }).catch(() => {});
    });
  }, [bsaHash]);

  // Keep RAM-only Service Worker enclave isolate alive (every 18s) while player is mounted
  useEffect(() => {
    if (!enclaveMountId || securityLocked) return;
    const pingTimer = window.setInterval(async () => {
      const alive = await pingSwEnclaveMount(enclaveMountId);
      if (!alive && onEnclaveReloadNeeded) {
        const curPos = Math.floor(videoRef.current?.currentTime || 0);
        onEnclaveReloadNeeded(curPos);
      }
    }, 18_000);
    return () => window.clearInterval(pingTimer);
  }, [enclaveMountId, securityLocked, onEnclaveReloadNeeded]);

  // Unlock video via Zero-Window-Secret SW Enclave (Web) or BSA proof (Native)
  useEffect(() => {
    const video = videoRef.current;
    if (!video || (!enclaveMountId && (!bsaHash || !proofSeed)) || securityLocked) return;

    armFiberScraperTrapOnElement(video);

    let cancelled = false;
    setBuffering(true);
    setStreamError(null);
    setNextCountdown(null);
    initialSyncFiredRef.current = false;
    isSingleTrackStreamRef.current = false;
    sourceMaxTierRef.current = 0;
    latestBandwidthBpsRef.current = estimateInitialAbrBandwidthBps();
    setQualities([{ index: -1, label: 'Auto', height: 0 }]);
    setActiveQuality(-1);
    setAutoResolutionLabel('');

    if (hlsRef.current) {
      hlsRef.current.destroy();
      hlsRef.current = null;
    }
    if (mp4MseRef.current) {
      mp4MseRef.current.destroy();
      mp4MseRef.current = null;
    }

    (async () => {
      try {
        if (serverTimeMs) {
          syncServerClock(serverTimeMs);
        }

        // Web 100% Zero-Network-URL Encrypted MessagePort Enclave Path:
        // Zero `/__lx_v__/` URLs, zero PerformanceObserver entries, zero webRequest video URLs, zero secrets in `window`.
        if (enclaveMountId) {
          const activeMountId: string = enclaveMountId;
          const mounted = getPrivateEnclaveMount(activeMountId);
          if (!mounted) {
            setBuffering(false);
            setStreamError('Unable to attach protected media enclave. Please reload the page.');
            return;
          }

          if (mounted.streamType === 'HLS' && Hls.isSupported()) {
            const BaseLoader = Hls.DefaultConfig.loader;
            class EnclavePortLoader extends BaseLoader {
              // eslint-disable-next-line @typescript-eslint/no-explicit-any
              load(context: any, _config: any, callbacks: any) {
                const startTime = performance.now();
                const rStart =
                  typeof context.rangeStart === 'number' ? context.rangeStart : undefined;
                const rEnd =
                  typeof context.rangeEnd === 'number' ? context.rangeEnd - 1 : undefined;

                fetchEnclaveHlsNode(activeMountId, String(context.url || 'lxe://root'), rStart, rEnd)
                  .then((res) => {
                    if (!res.ok) {
                      callbacks.onError(
                        { code: res.status || 403, text: res.error || `Stream error (${res.status})` },
                        context,
                        null
                      );
                      return;
                    }
                    const data: ArrayBuffer | string =
                      context.responseType === 'arraybuffer'
                        ? res.buffer || new ArrayBuffer(0)
                        : res.text || '';
                    const loaded =
                      data instanceof ArrayBuffer ? data.byteLength : new Blob([data]).size;
                    const now = performance.now();
                    const elapsedMs = Math.max(25, now - startTime);
                    const firstByteTime = startTime + Math.min(90, elapsedMs * 0.22);
                    const transferMs = Math.max(20, now - firstByteTime);
                    const rawBw = loaded > 0 ? Math.round((loaded * 8 * 1000) / transferMs) : 0;
                    // Smooth out sub-140ms server disk-cache hits so ABR steps up gradually like YouTube without ping-pong
                    const bwEstimate =
                      context.responseType === 'arraybuffer' && elapsedMs < 140
                        ? Math.min(rawBw, Math.max(1_450_000, latestBandwidthBpsRef.current * 1.45))
                        : Math.min(rawBw, 9_500_000);
                    if (context.responseType === 'arraybuffer' && bwEstimate > 0) {
                      latestBandwidthBpsRef.current = Math.round(
                        latestBandwidthBpsRef.current * 0.65 + bwEstimate * 0.35
                      );
                    }
                    callbacks.onSuccess(
                      { url: context.url, data },
                      {
                        aborted: false,
                        loaded,
                        total: loaded,
                        chunkCount: 1,
                        bwEstimate,
                        loading: { start: startTime, first: firstByteTime, end: now },
                        parsing: { start: now, end: now },
                        buffering: { start: 0, first: 0, end: 0 },
                      },
                      context,
                      null
                    );
                  })
                  .catch((err) => {
                    callbacks.onError(
                      { code: 0, text: err instanceof Error ? err.message : 'Channel error' },
                      context,
                      null
                    );
                  });
              }
            }

            const hls = new Hls({
              enableWorker: false,
              lowLatencyMode: false,
              startLevel: -1,
              startFragPrefetch: true,
              testBandwidth: true,
              capLevelToPlayerSize: false,
              abrEwmaDefaultEstimate: estimateInitialAbrBandwidthBps(),
              abrEwmaFastVoD: 3.5,
              abrEwmaSlowVoD: 9.0,
              abrBandWidthFactor: 0.88,
              abrBandWidthUpFactor: 0.68,
              maxStarvationDelay: 4,
              maxLoadingDelay: 4,
              maxBufferLength: 38,
              maxMaxBufferLength: 75,
              backBufferLength: 30,
              maxBufferHole: 0.25,
              maxFragLookUpTolerance: 0.15,
              nudgeOffset: 0.1,
              nudgeMaxRetry: 8,
              fragLoadingMaxRetry: 5,
              fragLoadingRetryDelay: 450,
              manifestLoadingMaxRetry: 4,
              levelLoadingMaxRetry: 4,
              loader: EnclavePortLoader as unknown as typeof Hls.DefaultConfig.loader,
            });
            hlsRef.current = hls;
            hls.loadSource('lxe://root');
            hls.attachMedia(video);

            let networkRecoveries = 0;
            hls.on(Hls.Events.MANIFEST_PARSED, (_evt, data) => {
              networkRecoveries = 0;
              const seenHeights = new Set<number>();
              const parsedLevels = data.levels
                .map((lvl, idx) => {
                  const tierH = normalizeStandardTierHeight(lvl.width || 0, lvl.height || 0);
                  return {
                    index: idx,
                    height: tierH,
                    bitrate: lvl.bitrate || 0,
                    label: tierH > 0 ? `${tierH}p` : `Level ${idx + 1}`,
                  };
                })
                .sort((a, b) => b.height - a.height || b.bitrate - a.bitrate)
                .filter((lvl) => {
                  if (lvl.height === 0) return true;
                  if (seenHeights.has(lvl.height)) return false;
                  seenHeights.add(lvl.height);
                  return true;
                });
              if (parsedLevels.length >= 2) {
                isSingleTrackStreamRef.current = false;
                setQualities([{ index: -1, label: 'Auto', height: 0 }, ...parsedLevels]);
              } else {
                const singleLvl = data.levels[0];
                const built = buildStandardQualityOptions(
                  singleLvl?.width || 1280,
                  singleLvl?.height || 720
                );
                isSingleTrackStreamRef.current = true;
                sourceMaxTierRef.current = built.maxTier;
                setQualities(built.options);
                const startTier = chooseOptimalTierForBandwidth(
                  latestBandwidthBpsRef.current,
                  built.maxTier
                );
                setAutoResolutionLabel(`${startTier}p`);
              }
              setActiveQuality(-1);
              if (resumePositionSec > 2) {
                video.currentTime = resumePositionSec;
              }
              video.playbackRate = playbackRate;
              setBuffering(false);
              video.play().catch(() => {});
            });

            hls.on(Hls.Events.LEVEL_SWITCHED, (_evt, data) => {
              const lvl = hls.levels[data.level];
              if (lvl?.height) {
                const tierH = normalizeStandardTierHeight(lvl.width || 0, lvl.height);
                setAutoResolutionLabel(`${tierH || lvl.height}p`);
              }
            });

            hls.on(Hls.Events.ERROR, (_evt, data) => {
              if (data.fatal) {
                if (data.type === Hls.ErrorTypes.NETWORK_ERROR && networkRecoveries < 3) {
                  networkRecoveries += 1;
                  const delayMs = Math.min(3000, 500 * networkRecoveries);
                  window.setTimeout(() => {
                    if (!cancelled && hlsRef.current) hlsRef.current.startLoad();
                  }, delayMs);
                } else if (data.type === Hls.ErrorTypes.MEDIA_ERROR) {
                  hls.recoverMediaError();
                } else {
                  setBuffering(false);
                  setStreamError('Protected stream interrupted. Please reload the page.');
                }
              }
            });
            return;
          }

          // MP4 Zero-URL Encrypted MessagePort -> MSE (`mp4box` -> `MediaSource` with 0ms revoked `blob:`):
          mp4MseRef.current = attachMp4EnclaveMseEngine({
            video,
            mountId: activeMountId,
            initialFileSize: mounted.fileSize,
            resumePositionSec,
            playbackRate,
            onMetadataReady: (vh, vw) => {
              if (cancelled) return;
              if (vh > 0) {
                const built = buildStandardQualityOptions(vw || video.videoWidth || 0, vh);
                isSingleTrackStreamRef.current = true;
                sourceMaxTierRef.current = built.maxTier;
                setQualities(built.options);
                const startTier = chooseOptimalTierForBandwidth(
                  latestBandwidthBpsRef.current,
                  built.maxTier
                );
                setAutoResolutionLabel(`${startTier}p`);
                mp4MseRef.current?.setTargetTierHeight(startTier);
              }
              setBuffering(false);
              video.play().catch(() => {});
            },
            onBandwidthSample: (bps) => {
              if (cancelled || bps <= 0) return;
              latestBandwidthBpsRef.current = bps;
              if (isSingleTrackStreamRef.current && sourceMaxTierRef.current >= 120) {
                const nextAutoTier = chooseOptimalTierForBandwidth(bps, sourceMaxTierRef.current);
                setAutoResolutionLabel(`${nextAutoTier}p`);
                if (activeQualityRef.current === -1) {
                  mp4MseRef.current?.setTargetTierHeight(nextAutoTier);
                }
              }
            },
            onFatalError: (msg) => {
              if (!cancelled) {
                setBuffering(false);
                setStreamError(msg);
              }
            },
          });
          return;
        }
        const unlockPath = '/api/video/bsa/unlock';
        const attemptUnlock = async () => {
          const unlockHeaders = await buildBsaProofHeaders('POST', unlockPath, proofSeed);
          return apiFetch<{
            deliveryMode?: 'DRM_SEALED' | 'CDN_EDGE' | 'BSA_PROXY';
            drmEnvelope?: string;
            cdnStreamUrl?: string;
            gatewayPath?: string;
            streamType: 'HLS' | 'MP4';
          }>('/video/bsa/unlock', {
            method: 'POST',
            headers: unlockHeaders,
            body: JSON.stringify({ bsaHash }),
          });
        };

        let unlocked;
        try {
          unlocked = await attemptUnlock();
        } catch (firstErr) {
          const msg = firstErr instanceof Error ? firstErr.message : '';
          if (msg.toLowerCase().includes('timestamp')) {
            // Clock was just synced from X-Server-Time response header; retry once seamlessly
            unlocked = await attemptUnlock();
          } else {
            throw firstErr;
          }
        }

        if (cancelled) return;

        let resolvedGatewayPath = unlocked.gatewayPath || '';
        let resolvedStreamType = unlocked.streamType || streamType;
        if (unlocked.drmEnvelope) {
          const unsealed = JSON.parse(await unsealDrmEnvelope(unlocked.drmEnvelope, proofSeed)) as {
            gatewayPath: string;
            streamType?: 'HLS' | 'MP4';
          };
          resolvedGatewayPath = unsealed.gatewayPath;
          if (unsealed.streamType) resolvedStreamType = unsealed.streamType;
        }

        if (cancelled) return;

        const isCdnEdge = unlocked.deliveryMode === 'CDN_EDGE' && Boolean(unlocked.cdnStreamUrl);
        const gatewayUrl = isCdnEdge ? unlocked.cdnStreamUrl! : resolveApiUrl(resolvedGatewayPath);
        const isHls = resolvedStreamType === 'HLS';

        if (isHls && Hls.isSupported()) {
          const BaseLoader = Hls.DefaultConfig.loader;
          class BsaSecureLoader extends BaseLoader {
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            load(context: any, config: any, callbacks: any) {
              const targetUrl = resolveApiUrl(context.url);
              const isManifestReq = context.responseType !== 'arraybuffer';
              buildBsaProofHeaders('GET', targetUrl, proofSeed)
                .then((proofHeaders) => {
                  const reqNonce = proofHeaders['X-Learnix-Nonce'] || '';
                  const hdrs: Record<string, string> = {
                    ...proofHeaders,
                    'X-Learnix-Seg-Drm': 'LXSEG1',
                  };
                  if (isManifestReq) hdrs['X-Learnix-Drm'] = 'LXDRM1';
                  if (isNativeMobile()) hdrs['X-Learnix-Client'] = 'android-native';
                  if (context.rangeStart !== undefined && context.rangeEnd !== undefined) {
                    hdrs.Range = `bytes=${context.rangeStart}-${context.rangeEnd - 1}`;
                  }
                  const startTime = performance.now();
                  return secureFetch(targetUrl, {
                    method: 'GET',
                    credentials: 'include',
                    headers: hdrs,
                  }).then(async (resp) => {
                    if (!resp.ok) {
                      callbacks.onError(
                        { code: resp.status, text: `Stream error (${resp.status})` },
                        context,
                        resp
                      );
                      return;
                    }
                    let data: ArrayBuffer | string;
                    if (context.responseType === 'arraybuffer') {
                      const rawBuf = await resp.arrayBuffer();
                      const segMode = resp.headers.get('x-lx-seg-mode');
                      const segIv = resp.headers.get('x-lx-seg-iv');
                      data =
                        segMode === 'LXSEG1' && segIv
                          ? await unsealLxSeg1Buffer(rawBuf, proofSeed, targetUrl, reqNonce, segIv)
                          : rawBuf;
                    } else {
                      const rawText = await resp.text();
                      data = rawText.startsWith('LXDRM1.')
                        ? await unsealDrmEnvelope(rawText, proofSeed)
                        : rawText;
                    }
                    const loaded =
                      data instanceof ArrayBuffer ? data.byteLength : new Blob([data]).size;
                    const now = performance.now();
                    const elapsedMs = Math.max(25, now - startTime);
                    const firstByteTime = startTime + Math.min(90, elapsedMs * 0.22);
                    const transferMs = Math.max(20, now - firstByteTime);
                    const rawBw = loaded > 0 ? Math.round((loaded * 8 * 1000) / transferMs) : 0;
                    // Smooth out sub-140ms server disk-cache hits so ABR steps up gradually like YouTube without ping-pong
                    const bwEstimate =
                      context.responseType === 'arraybuffer' && elapsedMs < 140
                        ? Math.min(rawBw, Math.max(1_450_000, latestBandwidthBpsRef.current * 1.45))
                        : Math.min(rawBw, 9_500_000);
                    if (context.responseType === 'arraybuffer' && bwEstimate > 0) {
                      latestBandwidthBpsRef.current = Math.round(
                        latestBandwidthBpsRef.current * 0.65 + bwEstimate * 0.35
                      );
                    }
                    callbacks.onSuccess(
                      { url: targetUrl, data },
                      {
                        aborted: false,
                        loaded,
                        total: loaded,
                        chunkCount: 1,
                        bwEstimate,
                        loading: { start: startTime, first: firstByteTime, end: now },
                        parsing: { start: now, end: now },
                        buffering: { start: 0, first: 0, end: 0 },
                      },
                      context,
                      resp
                    );
                  });
                })
                .catch((err) => {
                  callbacks.onError(
                    { code: 0, text: err instanceof Error ? err.message : 'Network error' },
                    context,
                    null
                  );
                });
            }
          }

          const hls = new Hls({
            enableWorker: true,
            lowLatencyMode: false,
            startLevel: -1,
            startFragPrefetch: true,
            testBandwidth: true,
            capLevelToPlayerSize: false,
            abrEwmaDefaultEstimate: estimateInitialAbrBandwidthBps(),
            abrEwmaFastVoD: 3.5,
            abrEwmaSlowVoD: 9.0,
            abrBandWidthFactor: 0.88,
            abrBandWidthUpFactor: 0.68,
            maxStarvationDelay: 4,
            maxLoadingDelay: 4,
            maxBufferLength: 45,
            maxMaxBufferLength: 90,
            backBufferLength: 40,
            maxBufferHole: 0.25,
            maxFragLookUpTolerance: 0.15,
            nudgeOffset: 0.1,
            nudgeMaxRetry: 8,
            fragLoadingMaxRetry: 6,
            fragLoadingRetryDelay: 450,
            manifestLoadingMaxRetry: 5,
            levelLoadingMaxRetry: 5,
            ...(isCdnEdge
              ? {
                  xhrSetup: (xhr: XMLHttpRequest) => {
                    xhr.withCredentials = false;
                  },
                }
              : {
                  loader: BsaSecureLoader as unknown as typeof Hls.DefaultConfig.loader,
                }),
          });
          hlsRef.current = hls;
          hls.loadSource(gatewayUrl);
          hls.attachMedia(video);

          let networkRecoveries = 0;

          hls.on(Hls.Events.MANIFEST_PARSED, (_evt, data) => {
            networkRecoveries = 0;
            const seenHeights = new Set<number>();
            const parsedLevels = data.levels
              .map((lvl, idx) => {
                const tierH = normalizeStandardTierHeight(lvl.width || 0, lvl.height || 0);
                return {
                  index: idx,
                  height: tierH,
                  bitrate: lvl.bitrate || 0,
                  label: tierH > 0 ? `${tierH}p` : `Level ${idx + 1}`,
                };
              })
              .sort((a, b) => b.height - a.height || b.bitrate - a.bitrate)
              .filter((lvl) => {
                if (lvl.height === 0) return true;
                if (seenHeights.has(lvl.height)) return false;
                seenHeights.add(lvl.height);
                return true;
              });
            if (parsedLevels.length >= 2) {
              isSingleTrackStreamRef.current = false;
              setQualities([{ index: -1, label: 'Auto', height: 0 }, ...parsedLevels]);
            } else {
              const singleLvl = data.levels[0];
              const built = buildStandardQualityOptions(
                singleLvl?.width || 1280,
                singleLvl?.height || 720
              );
              isSingleTrackStreamRef.current = true;
              sourceMaxTierRef.current = built.maxTier;
              setQualities(built.options);
              const startTier = chooseOptimalTierForBandwidth(
                latestBandwidthBpsRef.current,
                built.maxTier
              );
              setAutoResolutionLabel(`${startTier}p`);
            }
            setActiveQuality(-1);
            if (resumePositionSec > 2) {
              video.currentTime = resumePositionSec;
            }
            video.playbackRate = playbackRate;
            setBuffering(false);
          });

          hls.on(Hls.Events.LEVEL_SWITCHED, (_evt, data) => {
            const lvl = hls.levels[data.level];
            if (lvl?.height) {
              const tierH = normalizeStandardTierHeight(lvl.width || 0, lvl.height);
              setAutoResolutionLabel(`${tierH || lvl.height}p`);
            }
          });

          hls.on(Hls.Events.ERROR, (_evt, data) => {
            if (data.fatal) {
              if (data.type === Hls.ErrorTypes.NETWORK_ERROR && networkRecoveries < 5) {
                networkRecoveries += 1;
                const delayMs = Math.min(4000, 500 * networkRecoveries);
                window.setTimeout(() => {
                  if (!cancelled && hlsRef.current) hlsRef.current.startLoad();
                }, delayMs);
              } else if (data.type === Hls.ErrorTypes.MEDIA_ERROR) {
                hls.recoverMediaError();
              } else {
                setBuffering(false);
                setStreamError('Connection interrupted. Please check your network and retry.');
              }
            }
          });
        } else if (isCdnEdge) {
          video.crossOrigin = 'anonymous';
          video.src = gatewayUrl;
          video.load();
          video.onloadedmetadata = () => {
            if (video.videoHeight > 0) {
              const built = buildStandardQualityOptions(video.videoWidth || 0, video.videoHeight);
              isSingleTrackStreamRef.current = true;
              sourceMaxTierRef.current = built.maxTier;
              setQualities(built.options);
              const startTier = chooseOptimalTierForBandwidth(
                latestBandwidthBpsRef.current,
                built.maxTier
              );
              setAutoResolutionLabel(`${startTier}p`);
            }
            if (resumePositionSec > 2) video.currentTime = resumePositionSec;
            video.playbackRate = playbackRate;
            setBuffering(false);
          };
          video.onerror = () => {
            if (!cancelled) {
              setBuffering(false);
              setStreamError('Unable to stream video. Please refresh or check your connection.');
            }
          };
        } else {
          setBuffering(false);
          setStreamError('Protected media worker is required to play this lesson.');
        }
      } catch (err) {
        if (!cancelled) {
          setBuffering(false);
          setStreamError(err instanceof Error ? err.message : 'Unable to load video stream');
        }
      }
    })();

    return () => {
      cancelled = true;
      if (hlsRef.current) {
        hlsRef.current.destroy();
        hlsRef.current = null;
      }
      if (mp4MseRef.current) {
        mp4MseRef.current.destroy();
        mp4MseRef.current = null;
      }
    };
  }, [bsaHash, proofSeed, enclaveMountId, streamType, resumePositionSec, securityLocked]);

  // Periodic playback progress sync to backend
  useEffect(() => {
    const interval = window.setInterval(() => {
      const v = videoRef.current;
      if (v && !v.paused && v.duration > 0 && onProgressSync) {
        onProgressSync(v.currentTime, v.duration, v.playbackRate, false);
      }
    }, 8000);
    return () => window.clearInterval(interval);
  }, [onProgressSync]);

  // Auto-play next countdown
  useEffect(() => {
    if (nextCountdown === null) return;
    if (nextCountdown <= 0) {
      setNextCountdown(null);
      onNext?.();
      return;
    }
    const t = window.setTimeout(() => setNextCountdown((c) => (c !== null ? c - 1 : null)), 1000);
    return () => window.clearTimeout(t);
  }, [nextCountdown, onNext]);

  // Fullscreen listener
  useEffect(() => {
    const onFsChange = () => {
      const fs = Boolean(document.fullscreenElement);
      setIsFullscreen(fs);
      if (!fs) {
        try {
          const orientation = screen.orientation as ScreenOrientation & { unlock?: () => void };
          orientation?.unlock?.();
        } catch {
          // Ignore unsupported orientation unlock
        }
      }
    };
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  const togglePlay = useCallback(() => {
    const v = videoRef.current;
    if (!v) return;
    if (v.paused) {
      v.play().catch(() => {});
    } else {
      v.pause();
    }
    scheduleHideControls();
  }, [scheduleHideControls]);

  const seekBy = useCallback(
    (delta: number, cumulativeSeconds?: number) => {
      const v = videoRef.current;
      if (!v) return;
      const target = Math.max(0, Math.min(v.duration || 0, v.currentTime + delta));
      v.currentTime = target;
      setCurrentTime(target);
      const side: 'left' | 'right' = delta < 0 ? 'left' : 'right';
      const displaySecs = cumulativeSeconds ?? Math.abs(delta);
      setSeekFeedback({ side, seconds: displaySecs });
      if (seekClearTimerRef.current) window.clearTimeout(seekClearTimerRef.current);
      seekClearTimerRef.current = window.setTimeout(() => {
        setSeekFeedback(null);
        lastTapRef.current.count = 0;
      }, 750);
    },
    []
  );

  const toggleMute = useCallback(() => {
    const v = videoRef.current;
    if (!v) return;
    v.muted = !v.muted;
    setMuted(v.muted);
    scheduleHideControls();
  }, [scheduleHideControls]);

  const toggleFullscreen = useCallback(async () => {
    if (!containerRef.current) return;
    if (!document.fullscreenElement) {
      await containerRef.current.requestFullscreen().catch(() => {});
      try {
        const orientation = screen.orientation as ScreenOrientation & {
          lock?: (mode: string) => Promise<void>;
        };
        if (orientation?.lock && window.innerWidth < 1024) {
          await orientation.lock('landscape');
        }
      } catch {
        // Orientation lock optional on desktop browsers
      }
    } else {
      await document.exitFullscreen().catch(() => {});
    }
    scheduleHideControls();
  }, [scheduleHideControls]);

  // Keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;
      if (e.code === 'Space' || e.code === 'KeyK') {
        e.preventDefault();
        togglePlay();
      } else if (e.code === 'ArrowRight' || e.code === 'KeyL') {
        e.preventDefault();
        seekBy(10);
      } else if (e.code === 'ArrowLeft' || e.code === 'KeyJ') {
        e.preventDefault();
        seekBy(-10);
      } else if (e.code === 'KeyF') {
        e.preventDefault();
        toggleFullscreen();
      } else if (e.code === 'KeyM') {
        e.preventDefault();
        toggleMute();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [togglePlay, seekBy, toggleFullscreen, toggleMute]);

  const handleScrub = (e: React.ChangeEvent<HTMLInputElement>) => {
    const v = videoRef.current;
    if (!v) return;
    const target = Number(e.target.value);
    v.currentTime = target;
    setCurrentTime(target);
    scheduleHideControls();
  };

  const handleSpeedChange = (rate: number) => {
    const clamped = Math.max(0.25, Math.min(4.0, rate));
    setPlaybackRate(clamped);
    if (videoRef.current) videoRef.current.playbackRate = clamped;
    setSettingsMenu('none');
    scheduleHideControls();
  };

  const handleQualityChange = (levelIndex: number) => {
    setActiveQuality(levelIndex);
    activeQualityRef.current = levelIndex;
    if (hlsRef.current && !isSingleTrackStreamRef.current) {
      if (levelIndex === -1) {
        // Re-enable smooth YouTube ABR without flushing existing playout buffer
        hlsRef.current.loadLevel = -1;
        hlsRef.current.nextLevel = -1;
      } else {
        const v = videoRef.current;
        let forwardBufSec = 0;
        if (v && v.buffered.length > 0) {
          for (let i = 0; i < v.buffered.length; i++) {
            const s = v.buffered.start(i);
            const e = v.buffered.end(i);
            if (v.currentTime >= s - 0.5 && v.currentTime <= e) {
              forwardBufSec = Math.max(0, e - v.currentTime);
              break;
            }
          }
        }
        if (!v || v.paused || forwardBufSec < 1.5) {
          hlsRef.current.currentLevel = levelIndex;
        } else {
          // Seamless YouTube-style switch: keep playing current buffered seconds with ZERO pause while loading next segment at chosen quality
          hlsRef.current.loadLevel = levelIndex;
          hlsRef.current.nextLevel = levelIndex;
        }
      }
    } else if (isSingleTrackStreamRef.current) {
      if (levelIndex === -1) {
        const autoTier = chooseOptimalTierForBandwidth(
          latestBandwidthBpsRef.current,
          sourceMaxTierRef.current || 720
        );
        setAutoResolutionLabel(`${autoTier}p`);
        mp4MseRef.current?.setTargetTierHeight(autoTier);
      } else {
        mp4MseRef.current?.setTargetTierHeight(levelIndex);
      }
    }
    setSettingsMenu('none');
    scheduleHideControls();
  };

  const handleVolumeChange = (val: number) => {
    const v = videoRef.current;
    if (!v) return;
    const clamped = Math.max(0, Math.min(1, val));
    v.volume = clamped;
    v.muted = clamped === 0;
    setVolume(clamped);
    setMuted(clamped === 0);
  };

  // YouTube-style single-tap (toggle controls) vs double-tap left/right (10s skip with accumulation)
  const handleSurfaceClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (settingsMenu !== 'none') {
      setSettingsMenu('none');
      return;
    }
    const rect = e.currentTarget.getBoundingClientRect();
    const relX = (e.clientX - rect.left) / rect.width;
    const side: 'left' | 'right' = relX < 0.5 ? 'left' : 'right';
    const now = Date.now();
    const isDoubleTap = now - lastTapRef.current.time < 320 && lastTapRef.current.side === side;

    if (isDoubleTap) {
      if (singleTapTimerRef.current) {
        window.clearTimeout(singleTapTimerRef.current);
        singleTapTimerRef.current = null;
      }
      const nextCount = lastTapRef.current.count + 1;
      lastTapRef.current = { time: now, side, count: nextCount };
      seekBy(side === 'left' ? -10 : 10, nextCount * 10);
      return;
    }

    lastTapRef.current = { time: now, side, count: 0 };
    if (singleTapTimerRef.current) window.clearTimeout(singleTapTimerRef.current);
    singleTapTimerRef.current = window.setTimeout(() => {
      singleTapTimerRef.current = null;
      if (showControls && playing) {
        setShowControls(false);
        setShowVolumeSlider(false);
      } else {
        scheduleHideControls();
      }
    }, 240);
  };

  const currentQualityLabel =
    activeQuality === -1
      ? autoResolutionLabel
        ? `Auto (${autoResolutionLabel})`
        : 'Auto'
      : qualities.find((q) => q.index === activeQuality)?.label || 'Auto';

  const currentSpeedLabel = playbackRate === 1 ? '1×' : `${playbackRate}×`;
  const playedPct = duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0;
  const remainingSec = Math.max(0, duration - currentTime);

  return (
    <div
      ref={containerRef}
      onMouseMove={scheduleHideControls}
      onContextMenu={(e) => e.preventDefault()}
      className={`dark-player relative w-full overflow-hidden bg-black select-none shadow-2xl ${
        isFullscreen ? 'h-screen w-screen rounded-none' : 'aspect-video rounded-2xl'
      }`}
    >
      <video
        ref={videoRef}
        playsInline
        controlsList="nodownload noplaybackrate noremoteplayback"
        disablePictureInPicture
        disableRemotePlayback
        onContextMenu={(e) => e.preventDefault()}
        onDragStart={(e) => e.preventDefault()}
        className="h-full w-full object-contain"
        onPlay={() => {
          setPlaying(true);
          clearBufferingNow();
          scheduleHideControls();
        }}
        onCanPlay={clearBufferingNow}
        onPause={() => {
          setPlaying(false);
          clearBufferingNow();
          setShowControls(true);
          if (videoRef.current && onProgressSync) {
            onProgressSync(
              videoRef.current.currentTime,
              videoRef.current.duration || 0,
              videoRef.current.playbackRate,
              false
            );
          }
        }}
        onWaiting={scheduleBufferingSpinner}
        onPlaying={() => {
          clearBufferingNow();
          if (!initialSyncFiredRef.current && videoRef.current && onProgressSync) {
            initialSyncFiredRef.current = true;
            onProgressSync(
              videoRef.current.currentTime,
              videoRef.current.duration || 0,
              videoRef.current.playbackRate,
              false
            );
          }
        }}
        onTimeUpdate={() => {
          const v = videoRef.current;
          if (!v) return;
          if (!v.paused && Math.abs(v.currentTime - lastPlaybackTimeRef.current) > 0.05) {
            clearBufferingNow();
          }
          lastPlaybackTimeRef.current = v.currentTime;
          setCurrentTime(v.currentTime);
          setDuration(v.duration || 0);
          if (v.buffered.length > 0 && v.duration > 0) {
            setBufferedPct((v.buffered.end(v.buffered.length - 1) / v.duration) * 100);
          }
        }}
        onEnded={() => {
          setPlaying(false);
          setShowControls(true);
          if (videoRef.current && onProgressSync) {
            onProgressSync(
              videoRef.current.duration || 0,
              videoRef.current.duration || 0,
              playbackRate,
              true
            );
          }
          if (autoPlayNext && hasNext) {
            setNextCountdown(5);
          }
        }}
      >
        {subtitleTrack.map((track) => (
          <track
            key={track.lang}
            kind="subtitles"
            srcLang={track.lang}
            label={track.label}
            src={resolveApiUrl(track.url)}
          />
        ))}
      </video>

      {/* Surface click / double-tap interaction layer */}
      <div onClick={handleSurfaceClick} className="absolute inset-0 z-10 cursor-pointer" />

      {/* Top-Right Colorful Course Name Badge */}
      {(courseTitle || title) && (
        <div className="pointer-events-none select-none absolute top-2.5 right-2.5 sm:top-3.5 sm:right-3.5 z-20 max-w-[65%]">
          <div className="rounded-full border border-white/15 bg-black/50 px-3 py-1 backdrop-blur-md shadow-lg">
            <span className="block truncate bg-gradient-to-r from-cyan-300 via-fuchsia-300 to-amber-300 bg-clip-text text-transparent font-display text-[10.5px] sm:text-xs font-extrabold tracking-wide drop-shadow-[0_1px_2px_rgba(0,0,0,0.85)]">
              {courseTitle || title}
            </span>
          </div>
        </div>
      )}

      {/* Center Circular Play/Pause Button (clean, single center button like reference) */}
      {!buffering && !securityLocked && !streamError && nextCountdown === null && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            togglePlay();
          }}
          aria-label={playing ? 'Pause' : 'Play'}
          className={`absolute left-1/2 top-1/2 z-20 -translate-x-1/2 -translate-y-1/2 flex h-14 w-14 sm:h-16 sm:w-16 items-center justify-center rounded-full bg-black/50 text-white backdrop-blur-md shadow-xl transition-all duration-200 hover:bg-black/65 hover:scale-105 ${
            showControls || !playing
              ? 'opacity-100 scale-100'
              : 'opacity-0 scale-90 pointer-events-none'
          }`}
        >
          {playing ? (
            <Pause className="h-6 w-6 sm:h-7 sm:w-7 fill-current" />
          ) : (
            <Play className="h-6 w-6 sm:h-7 sm:w-7 fill-current ml-1" />
          )}
        </button>
      )}

      {/* Minimal Buffering Spinner */}
      {buffering && !securityLocked && !streamError && (
        <div className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center bg-black/25">
          <div className="h-11 w-11 rounded-full border-[3px] border-white/20 border-t-teal-400 animate-spin" />
        </div>
      )}

      {/* YouTube-style Double-Tap 10s Seek Feedback Overlay */}
      {seekFeedback && (
        <div
          className={`pointer-events-none absolute inset-y-0 z-20 flex w-[42%] flex-col items-center justify-center bg-white/10 backdrop-blur-[1px] transition-opacity ${
            seekFeedback.side === 'left'
              ? 'left-0 rounded-r-full'
              : 'right-0 rounded-l-full'
          }`}
        >
          <div className="flex flex-col items-center gap-1 text-white drop-shadow-md">
            {seekFeedback.side === 'left' ? (
              <RotateCcw className="h-7 w-7" />
            ) : (
              <RotateCw className="h-7 w-7" />
            )}
            <span className="text-xs sm:text-sm font-semibold tracking-wide">
              {seekFeedback.side === 'left' ? '-' : '+'}
              {seekFeedback.seconds}s
            </span>
          </div>
        </div>
      )}

      {/* Security / Stream Error Overlay */}
      {(securityLocked || streamError) && (
        <div className="absolute inset-0 z-40 flex flex-col items-center justify-center bg-black/90 backdrop-blur-xl p-6 text-center">
          <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-rose-500/15 border border-rose-500/35 mb-3">
            <Shield className="h-6 w-6 text-rose-400" />
          </div>
          <h4 className="text-base font-bold text-white">
            {securityLocked ? 'Playback Paused' : 'Unable to Load Video'}
          </h4>
          <p className="mt-1.5 max-w-md text-xs text-slate-300 leading-relaxed">
            {securityLocked
              ? 'Playback was paused to protect course content. Please reload the page to resume.'
              : streamError}
          </p>
        </div>
      )}

      {/* Auto-play next countdown overlay */}
      {nextCountdown !== null && hasNext && (
        <div className="absolute inset-0 z-30 flex flex-col items-center justify-center bg-black/80 backdrop-blur-md p-6 text-center">
          <p className="text-xs uppercase tracking-widest text-teal-300 font-semibold">Up Next</p>
          <h4 className="mt-2 text-lg font-bold text-white">
            Starting next lesson in {nextCountdown}s
          </h4>
          <div className="mt-4 flex items-center gap-3">
            <button
              type="button"
              onClick={() => {
                setNextCountdown(null);
                onNext?.();
              }}
              className="rounded-xl bg-teal-500 hover:bg-teal-400 px-5 py-2 text-sm font-semibold text-slate-950 transition"
            >
              Play Now
            </button>
            <button
              type="button"
              onClick={() => setNextCountdown(null)}
              className="rounded-xl border border-white/20 px-4 py-2 text-sm text-white hover:bg-white/10 transition"
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      {/* Bottom-Right Frosted Glassmorphism Settings Menu (Quality + Speed) */}
      {settingsMenu !== 'none' && (
        <div
          onClick={(e) => e.stopPropagation()}
          className="absolute right-3 bottom-[54px] z-30 flex max-h-[calc(100%-64px)] w-[212px] sm:w-[228px] flex-col overflow-hidden rounded-2xl border border-white/20 bg-gradient-to-b from-zinc-800/68 via-zinc-900/68 to-zinc-950/76 text-white shadow-[0_16px_40px_rgba(0,0,0,0.62),inset_0_1px_0_rgba(255,255,255,0.22)] backdrop-blur-2xl backdrop-saturate-150"
        >
          {settingsMenu === 'main' && (
            <div className="p-1.5 space-y-0.5">
              <button
                type="button"
                onClick={() => setSettingsMenu('quality')}
                className="flex w-full items-center justify-between rounded-xl px-3 py-2.5 text-left text-[13px] hover:bg-white/12 active:bg-white/20 transition"
              >
                <span className="font-medium text-white">Quality</span>
                <span className="flex items-center gap-1 text-white/75 font-medium">
                  {currentQualityLabel}
                  <ChevronRight className="h-3.5 w-3.5 text-white/60" />
                </span>
              </button>
              <button
                type="button"
                onClick={() => setSettingsMenu('speed')}
                className="flex w-full items-center justify-between rounded-xl px-3 py-2.5 text-left text-[13px] hover:bg-white/12 active:bg-white/20 transition"
              >
                <span className="font-medium text-white">Playback speed</span>
                <span className="flex items-center gap-1 text-white/75 font-medium">
                  {currentSpeedLabel}
                  <ChevronRight className="h-3.5 w-3.5 text-white/60" />
                </span>
              </button>
            </div>
          )}

          {settingsMenu === 'quality' && (
            <div className="flex min-h-0 flex-col">
              <button
                type="button"
                onClick={() => setSettingsMenu('main')}
                className="flex w-full shrink-0 items-center gap-1.5 border-b border-white/12 px-3 py-2 text-xs font-semibold text-white/95 hover:bg-white/10 transition"
              >
                <ChevronLeft className="h-3.5 w-3.5" />
                Quality
              </button>
              <div className="min-h-0 flex-1 overflow-y-auto no-scrollbar p-1.5 space-y-1">
                {qualities.map((q) => {
                  const selected = activeQuality === q.index;
                  const label =
                    q.index === -1 && autoResolutionLabel ? `Auto (${autoResolutionLabel})` : q.label;
                  return (
                    <button
                      key={q.index}
                      ref={selected ? activeOptionRef : null}
                      type="button"
                      onClick={() => handleQualityChange(q.index)}
                      className={`flex w-full items-center justify-between rounded-xl px-3.5 py-2 text-left text-[13.5px] transition ${
                        selected
                          ? 'bg-zinc-200/90 text-zinc-950 font-semibold shadow-sm'
                          : 'text-white/95 font-medium hover:bg-white/12'
                      }`}
                    >
                      <span>{label}</span>
                      {selected && <Check className="h-3.5 w-3.5 text-zinc-900" />}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {settingsMenu === 'speed' && (
            <div className="flex min-h-0 flex-col">
              <button
                type="button"
                onClick={() => setSettingsMenu('main')}
                className="flex w-full shrink-0 items-center gap-1.5 border-b border-white/12 px-3 py-2 text-xs font-semibold text-white/95 hover:bg-white/10 transition"
              >
                <ChevronLeft className="h-3.5 w-3.5" />
                Playback speed
              </button>
              <div className="min-h-0 flex-1 overflow-y-auto no-scrollbar p-1.5 space-y-1">
                {SPEED_OPTIONS.map((rate) => {
                  const selected = Math.abs(playbackRate - rate) < 0.01;
                  return (
                    <button
                      key={rate}
                      ref={selected ? activeOptionRef : null}
                      type="button"
                      onClick={() => handleSpeedChange(rate)}
                      className={`flex w-full items-center justify-between rounded-xl px-3.5 py-2 text-left text-[13.5px] transition ${
                        selected
                          ? 'bg-zinc-200/90 text-zinc-950 font-semibold shadow-sm'
                          : 'text-white/95 font-medium hover:bg-white/12'
                      }`}
                    >
                      <span>{`${rate}×`}</span>
                      {rate === 1 && (
                        <span
                          className={`text-[11px] font-medium ${
                            selected ? 'text-zinc-700' : 'text-white/50'
                          }`}
                        >
                          Normal
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Minimal Bottom Frosted Pill Control Bar (matches reference screenshot) */}
      <div
        onClick={(e) => e.stopPropagation()}
        className={`absolute inset-x-2.5 bottom-2.5 z-20 flex items-center gap-2 sm:gap-3 rounded-full border border-white/15 bg-zinc-900/58 px-3 py-1.5 text-white shadow-[0_8px_28px_rgba(0,0,0,0.45)] backdrop-blur-xl transition-opacity duration-200 ${
          showControls || !playing || settingsMenu !== 'none'
            ? 'opacity-100'
            : 'opacity-0 pointer-events-none'
        }`}
      >
        {/* Play / Pause */}
        <button
          type="button"
          onClick={togglePlay}
          aria-label={playing ? 'Pause' : 'Play'}
          className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-white hover:bg-white/15 transition"
        >
          {playing ? (
            <Pause className="h-4 w-4 fill-current" />
          ) : (
            <Play className="h-4 w-4 fill-current ml-0.5" />
          )}
        </button>

        {/* Volume */}
        <div
          className="relative flex items-center"
          onMouseEnter={() => setShowVolumeSlider(true)}
          onMouseLeave={() => setShowVolumeSlider(false)}
        >
          <button
            type="button"
            onClick={toggleMute}
            aria-label={muted ? 'Unmute' : 'Mute'}
            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-white hover:bg-white/15 transition"
          >
            {muted || volume === 0 ? (
              <VolumeX className="h-4 w-4" />
            ) : (
              <Volume2 className="h-4 w-4" />
            )}
          </button>
          {showVolumeSlider && (
            <div className="hidden sm:flex items-center pl-1 pr-1.5">
              <input
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={muted ? 0 : volume}
                onChange={(e) => handleVolumeChange(Number(e.target.value))}
                className="w-16 accent-teal-400 cursor-pointer h-1"
                aria-label="Volume"
              />
            </div>
          )}
        </div>

        {/* Current Time */}
        <span className="shrink-0 font-mono text-[11px] sm:text-xs font-medium tabular-nums text-white/95">
          {fmtTime(currentTime)}
        </span>

        {/* Cyan/Teal Scrubber Bar */}
        <div className="relative flex flex-1 items-center h-5 group">
          <div className="absolute inset-x-0 h-[3.5px] rounded-full bg-white/25 overflow-hidden">
            <div className="h-full bg-white/40 transition-all" style={{ width: `${bufferedPct}%` }} />
          </div>
          <div
            className="absolute left-0 h-[3.5px] rounded-full bg-teal-400"
            style={{ width: `${playedPct}%` }}
          />
          <div
            className="pointer-events-none absolute top-1/2 -translate-y-1/2 -translate-x-1/2 h-3 w-3 rounded-full bg-teal-300 shadow opacity-0 group-hover:opacity-100 transition-opacity"
            style={{ left: `${playedPct}%` }}
          />
          <input
            type="range"
            min={0}
            max={duration || 100}
            step={0.1}
            value={currentTime}
            onChange={handleScrub}
            className="relative z-10 w-full cursor-pointer opacity-0 h-5"
            aria-label="Seek timeline"
          />
        </div>

        {/* Remaining / Total Time */}
        <button
          type="button"
          onClick={() => setShowRemaining((prev) => !prev)}
          title="Toggle remaining / total time"
          className="shrink-0 font-mono text-[11px] sm:text-xs font-medium tabular-nums text-white/90 hover:text-white"
        >
          {showRemaining ? `-${fmtTime(remainingSec)}` : fmtTime(duration)}
        </button>

        {/* Settings Gear (Quality & Speed) */}
        <button
          type="button"
          onClick={() => {
            setSettingsMenu((m) => {
              const next = m === 'none' ? 'main' : 'none';
              if (next !== 'none' && hideTimerRef.current) {
                window.clearTimeout(hideTimerRef.current);
              }
              return next;
            });
          }}
          aria-label="Playback settings"
          className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full transition-all duration-200 ${
            settingsMenu !== 'none'
              ? 'bg-zinc-200/95 text-zinc-950 shadow-sm rotate-45'
              : 'text-white hover:bg-white/15'
          }`}
        >
          <Settings className="h-4 w-4" />
        </button>

        {/* Fullscreen / Exit Fullscreen */}
        <button
          type="button"
          onClick={toggleFullscreen}
          aria-label={isFullscreen ? 'Exit fullscreen' : 'Fullscreen'}
          className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-white hover:bg-white/15 transition"
        >
          {isFullscreen ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}
        </button>
      </div>
    </div>
  );
};
