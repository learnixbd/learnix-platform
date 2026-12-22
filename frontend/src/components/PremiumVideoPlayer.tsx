import React, { useEffect, useRef, useState, useCallback } from 'react';
import Hls from 'hls.js';
import {
  Play,
  Pause,
  RotateCcw,
  RotateCw,
  Volume2,
  VolumeX,
  Maximize,
  Minimize,
  PictureInPicture2,
  Subtitles,
  Settings,
  SkipBack,
  SkipForward,
  Sun,
  Shield,
  Smartphone,
} from 'lucide-react';
import { LearnixLogo } from './LearnixLogo';
import { apiFetch, resolveApiUrl } from '../lib/api';
import { isNativeMobile } from '../lib/nativeSecurity';
import { buildBsaProofHeaders, onTamperDetected, secureFetch } from '../lib/webShield';

const SPEED_OPTIONS = [0.1, 0.25, 0.5, 0.75, 1, 1.25, 1.5, 1.75, 2];

export interface PlayerSubtitle {
  lang: string;
  label: string;
  url: string;
}

export interface PremiumVideoPlayerProps {
  bsaHash: string;
  proofSeed: string;
  streamType?: 'HLS' | 'MP4';
  title: string;
  subtitleTrack?: PlayerSubtitle[];
  resumePositionSec?: number;
  initialPlaybackRate?: number;
  watermarkText?: string;
  hasPrev?: boolean;
  hasNext?: boolean;
  onPrev?: () => void;
  onNext?: () => void;
  onProgressSync?: (positionSec: number, durationSec: number, rate: number, completed?: boolean) => void;
}

function fmtTime(sec: number): string {
  if (!isFinite(sec) || sec < 0) return '0:00';
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = Math.floor(sec % 60);
  if (h > 0) return `${h}:${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
  return `${m}:${s.toString().padStart(2, '0')}`;
}

export const PremiumVideoPlayer: React.FC<PremiumVideoPlayerProps> = ({
  bsaHash,
  proofSeed,
  streamType = 'HLS',
  title,
  subtitleTrack = [],
  resumePositionSec = 0,
  initialPlaybackRate = 1,
  watermarkText,
  hasPrev,
  hasNext,
  onPrev,
  onNext,
  onProgressSync,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const hlsRef = useRef<Hls | null>(null);
  const hideTimerRef = useRef<number | null>(null);
  const lastTapRef = useRef<{ time: number; side: 'left' | 'right' }>({ time: 0, side: 'left' });
  const touchStartRef = useRef<{ y: number; x: number; startVol: number; startBright: number } | null>(null);

  const [playing, setPlaying] = useState(false);
  const [buffering, setBuffering] = useState(true);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [bufferedPct, setBufferedPct] = useState(0);
  const [volume, setVolume] = useState(0.9);
  const [muted, setMuted] = useState(false);
  const [brightness, setBrightness] = useState(1);
  const [playbackRate, setPlaybackRate] = useState(initialPlaybackRate);
  const [showControls, setShowControls] = useState(true);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [subtitlesEnabled, setSubtitlesEnabled] = useState(false);
  const [autoPlayNext, setAutoPlayNext] = useState(true);
  const [nextCountdown, setNextCountdown] = useState<number | null>(null);
  const [settingsOpen, setSettingsOpen] = useState<'none' | 'speed' | 'quality'>('none');
  const [qualities, setQualities] = useState<Array<{ index: number; label: string }>>([
    { index: -1, label: 'Auto' },
  ]);
  const [activeQuality, setActiveQuality] = useState(-1);
  const [seekFeedback, setSeekFeedback] = useState<{ side: 'left' | 'right'; text: string } | null>(null);
  const [gestureHud, setGestureHud] = useState<{ type: 'volume' | 'brightness'; value: number } | null>(null);
  const [securityLocked, setSecurityLocked] = useState<string | null>(null);
  const [streamError, setStreamError] = useState<string | null>(null);

  const scheduleHideControls = useCallback(() => {
    setShowControls(true);
    if (hideTimerRef.current) window.clearTimeout(hideTimerRef.current);
    hideTimerRef.current = window.setTimeout(() => {
      if (videoRef.current && !videoRef.current.paused) {
        setShowControls(false);
        setSettingsOpen('none');
      }
    }, 3200);
  }, []);

  // Anti-Inspect / Tamper listener: immediately kills MSE buffer & revokes BSA hash on server
  useEffect(() => {
    return onTamperDetected((reason) => {
      setSecurityLocked(reason);
      if (hlsRef.current) {
        hlsRef.current.destroy();
        hlsRef.current = null;
      }
      if (videoRef.current) {
        videoRef.current.pause();
        videoRef.current.removeAttribute('src');
        videoRef.current.load();
      }
      if (bsaHash) {
        apiFetch('/video/bsa/revoke', {
          method: 'POST',
          body: JSON.stringify({ bsaHash }),
        }).catch(() => {});
      }
    });
  }, [bsaHash]);

  // Unlock video via BSA hash & attach authenticated HLS.js MSE loader (zero raw URLs in DOM)
  useEffect(() => {
    const video = videoRef.current;
    if (!video || !bsaHash || !proofSeed || securityLocked) return;

    let cancelled = false;
    let objectBlobUrl: string | null = null;
    setBuffering(true);
    setStreamError(null);
    setNextCountdown(null);

    if (hlsRef.current) {
      hlsRef.current.destroy();
      hlsRef.current = null;
    }

    (async () => {
      try {
        const unlockPath = '/api/video/bsa/unlock';
        const unlockHeaders = await buildBsaProofHeaders('POST', unlockPath, proofSeed);
        const unlocked = await apiFetch<{
          deliveryMode?: 'CDN_EDGE' | 'BSA_PROXY';
          cdnStreamUrl?: string;
          gatewayPath: string;
          streamType: 'HLS' | 'MP4';
        }>(
          '/video/bsa/unlock',
          {
            method: 'POST',
            headers: unlockHeaders,
            body: JSON.stringify({ bsaHash }),
          }
        );

        if (cancelled) return;

        const isCdnEdge = unlocked.deliveryMode === 'CDN_EDGE' && Boolean(unlocked.cdnStreamUrl);
        const gatewayUrl = isCdnEdge ? unlocked.cdnStreamUrl! : resolveApiUrl(unlocked.gatewayPath);
        const isHls = unlocked.streamType === 'HLS' || streamType === 'HLS';

        if (isHls && Hls.isSupported()) {
          // Custom authenticated FetchLoader used ONLY for BSA Proxy mode.
          // In CDN_EDGE mode, use native HLS.js loader with zero per-request random headers
          // so browser HTTP cache + Cloudflare Edge Cache achieve maximum HIT ratio.
          const BaseLoader = Hls.DefaultConfig.loader;
          class BsaSecureLoader extends BaseLoader {
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            load(context: any, config: any, callbacks: any) {
              const targetUrl = resolveApiUrl(context.url);
              buildBsaProofHeaders('GET', targetUrl, proofSeed)
                .then((proofHeaders) => {
                  const hdrs: Record<string, string> = { ...proofHeaders };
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
                        { code: resp.status, text: `BSA stream error (${resp.status})` },
                        context,
                        resp
                      );
                      return;
                    }
                    const data =
                      context.responseType === 'arraybuffer'
                        ? await resp.arrayBuffer()
                        : await resp.text();
                    const loaded =
                      data instanceof ArrayBuffer ? data.byteLength : new Blob([data]).size;
                    const now = performance.now();
                    callbacks.onSuccess(
                      { url: targetUrl, data },
                      {
                        aborted: false,
                        loaded,
                        total: loaded,
                        chunkCount: 1,
                        bwEstimate: 0,
                        loading: { start: startTime, first: now, end: now },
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

          // Production ABR & Bangladesh mobile-network tuning:
          // - startFragPrefetch reduces Time-to-First-Frame
          // - capLevelToPlayerSize avoids wasting bandwidth downloading 1080p into a small mobile player
          // - conservative initial bandwidth estimate (1.2 Mbps) prevents stalling on unstable 3G/4G
          //   while smoothly ramping up to 720p/1080p after the first segment
          const hls = new Hls({
            enableWorker: true,
            lowLatencyMode: false,
            startLevel: -1,
            startFragPrefetch: true,
            capLevelToPlayerSize: true,
            abrEwmaDefaultEstimate: 1_200_000,
            abrBandWidthFactor: 0.9,
            abrBandWidthUpFactor: 0.7,
            maxBufferLength: 24,
            maxMaxBufferLength: 60,
            backBufferLength: 30,
            maxBufferHole: 0.5,
            fragLoadingMaxRetry: 5,
            fragLoadingRetryDelay: 800,
            manifestLoadingMaxRetry: 4,
            levelLoadingMaxRetry: 4,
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
            const levels = data.levels
              .map((lvl, idx) => ({
                index: idx,
                label: lvl.height ? `${lvl.height}p` : `Level ${idx + 1}`,
              }))
              .reverse();
            setQualities([{ index: -1, label: 'Auto' }, ...levels]);
            setActiveQuality(-1);
            if (resumePositionSec > 2) {
              video.currentTime = resumePositionSec;
            }
            video.playbackRate = playbackRate;
            setBuffering(false);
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
          // Direct Cloudflare Custom Domain Range-enabled MP4 playback (206 Partial Content)
          video.crossOrigin = 'anonymous';
          video.src = gatewayUrl;
          video.onloadedmetadata = () => {
            if (resumePositionSec > 2) video.currentTime = resumePositionSec;
            video.playbackRate = playbackRate;
            setBuffering(false);
          };
        } else {
          // Authenticated chunked Blob fallback for non-HLS MP4 (never puts server URL in DOM)
          const proofHeaders = await buildBsaProofHeaders('GET', gatewayUrl, proofSeed);
          const hdrs: Record<string, string> = { ...proofHeaders };
          if (isNativeMobile()) hdrs['X-Learnix-Client'] = 'android-native';
          const resp = await secureFetch(gatewayUrl, {
            method: 'GET',
            credentials: 'include',
            headers: hdrs,
          });
          if (!resp.ok) throw new Error('Unable to unlock protected stream chunk');
          const blob = await resp.blob();
          if (cancelled) return;
          objectBlobUrl = URL.createObjectURL(blob);
          video.src = objectBlobUrl;
          video.onloadedmetadata = () => {
            if (resumePositionSec > 2) video.currentTime = resumePositionSec;
            video.playbackRate = playbackRate;
            setBuffering(false);
          };
        }
      } catch (err) {
        if (!cancelled) {
          setBuffering(false);
          setStreamError(err instanceof Error ? err.message : 'Unable to unlock BSA video stream');
        }
      }
    })();

    return () => {
      cancelled = true;
      if (objectBlobUrl) URL.revokeObjectURL(objectBlobUrl);
      if (hlsRef.current) {
        hlsRef.current.destroy();
        hlsRef.current = null;
      }
    };
  }, [bsaHash, proofSeed, streamType, resumePositionSec, securityLocked]);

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
    const onFsChange = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  // Keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.tagName === 'INPUT' || (e.target as HTMLElement)?.tagName === 'TEXTAREA') return;
      if (e.code === 'Space') {
        e.preventDefault();
        togglePlay();
      } else if (e.code === 'ArrowRight') {
        seekBy(10);
      } else if (e.code === 'ArrowLeft') {
        seekBy(-10);
      } else if (e.code === 'KeyF') {
        toggleFullscreen();
      } else if (e.code === 'KeyM') {
        toggleMute();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  const togglePlay = () => {
    const v = videoRef.current;
    if (!v) return;
    if (v.paused) {
      v.play().catch(() => {});
    } else {
      v.pause();
    }
    scheduleHideControls();
  };

  const seekBy = (delta: number) => {
    const v = videoRef.current;
    if (!v) return;
    v.currentTime = Math.max(0, Math.min(v.duration || 0, v.currentTime + delta));
    setSeekFeedback({ side: delta < 0 ? 'left' : 'right', text: `${delta > 0 ? '+' : ''}${delta}s` });
    window.setTimeout(() => setSeekFeedback(null), 650);
    scheduleHideControls();
  };

  const handleScrub = (e: React.ChangeEvent<HTMLInputElement>) => {
    const v = videoRef.current;
    if (!v) return;
    const target = Number(e.target.value);
    v.currentTime = target;
    setCurrentTime(target);
  };

  const handleSpeedChange = (rate: number) => {
    const clamped = Math.max(0.1, Math.min(2.0, rate));
    setPlaybackRate(clamped);
    if (videoRef.current) videoRef.current.playbackRate = clamped;
  };

  const handleQualityChange = (levelIndex: number) => {
    setActiveQuality(levelIndex);
    if (hlsRef.current) {
      hlsRef.current.currentLevel = levelIndex;
    }
    setSettingsOpen('none');
  };

  const toggleMute = () => {
    const v = videoRef.current;
    if (!v) return;
    v.muted = !v.muted;
    setMuted(v.muted);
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

  const toggleFullscreen = async () => {
    if (!containerRef.current) return;
    if (!document.fullscreenElement) {
      await containerRef.current.requestFullscreen().catch(() => {});
    } else {
      await document.exitFullscreen().catch(() => {});
    }
  };

  const toggleLandscapeLock = async () => {
    try {
      if (!document.fullscreenElement && containerRef.current) {
        await containerRef.current.requestFullscreen();
      }
      const orientation = screen.orientation as ScreenOrientation & { lock?: (mode: string) => Promise<void> };
      if (orientation?.lock) {
        await orientation.lock('landscape');
      }
    } catch {
      // Orientation lock is only active on mobile/PWA fullscreen contexts
    }
  };

  const togglePiP = async () => {
    const v = videoRef.current;
    if (!v) return;
    try {
      if (document.pictureInPictureElement) {
        await document.exitPictureInPicture();
      } else if (document.pictureInPictureEnabled) {
        await v.requestPictureInPicture();
      }
    } catch {
      // Ignore if unsupported
    }
  };

  const toggleSubtitles = () => {
    const v = videoRef.current;
    if (!v || !v.textTracks.length) return;
    const next = !subtitlesEnabled;
    for (let i = 0; i < v.textTracks.length; i++) {
      v.textTracks[i].mode = next ? 'showing' : 'hidden';
    }
    setSubtitlesEnabled(next);
  };

  // Double-tap left/right seeking
  const handleSurfaceClick = (e: React.MouseEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const side: 'left' | 'right' = e.clientX - rect.left < rect.width / 2 ? 'left' : 'right';
    const now = Date.now();
    if (now - lastTapRef.current.time < 300 && lastTapRef.current.side === side) {
      seekBy(side === 'left' ? -10 : 10);
      lastTapRef.current.time = 0;
    } else {
      lastTapRef.current = { time: now, side };
      togglePlay();
    }
  };

  // Touch swipe brightness (left) & volume (right)
  const handleTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    if (e.touches.length !== 1) return;
    const t = e.touches[0];
    touchStartRef.current = { y: t.clientY, x: t.clientX, startVol: volume, startBright: brightness };
  };

  const handleTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    if (!touchStartRef.current || e.touches.length !== 1 || !containerRef.current) return;
    const t = e.touches[0];
    const dy = touchStartRef.current.y - t.clientY;
    if (Math.abs(dy) < 12) return;
    const rect = containerRef.current.getBoundingClientRect();
    const isLeft = touchStartRef.current.x - rect.left < rect.width / 2;
    const delta = dy / (rect.height * 0.65);

    if (isLeft) {
      const nextB = Math.max(0.4, Math.min(1.4, touchStartRef.current.startBright + delta));
      setBrightness(nextB);
      setGestureHud({ type: 'brightness', value: Math.round(((nextB - 0.4) / 1.0) * 100) });
    } else {
      const nextV = Math.max(0, Math.min(1, touchStartRef.current.startVol + delta));
      handleVolumeChange(nextV);
      setGestureHud({ type: 'volume', value: Math.round(nextV * 100) });
    }
  };

  const handleTouchEnd = () => {
    touchStartRef.current = null;
    window.setTimeout(() => setGestureHud(null), 700);
  };

  return (
    <div
      ref={containerRef}
      onMouseMove={scheduleHideControls}
      onContextMenu={(e) => e.preventDefault()}
      onTouchStart={handleTouchStart}
      onTouchMove={handleTouchMove}
      onTouchEnd={handleTouchEnd}
      className="relative aspect-video w-full overflow-hidden rounded-2xl bg-black select-none border border-indigo-500/20 shadow-2xl"
    >
      <video
        ref={videoRef}
        playsInline
        controlsList="nodownload noplaybackrate"
        disableRemotePlayback
        crossOrigin="use-credentials"
        style={{ filter: `brightness(${brightness})` }}
        className="h-full w-full object-contain"
        onPlay={() => {
          setPlaying(true);
          setBuffering(false);
          scheduleHideControls();
        }}
        onPause={() => {
          setPlaying(false);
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
        onWaiting={() => setBuffering(true)}
        onPlaying={() => setBuffering(false)}
        onTimeUpdate={() => {
          const v = videoRef.current;
          if (!v) return;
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
            onProgressSync(videoRef.current.duration || 0, videoRef.current.duration || 0, playbackRate, true);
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

      {/* Click/Double-tap interaction layer */}
      <div
        onClick={handleSurfaceClick}
        className="absolute inset-0 z-10 cursor-pointer"
      />

      {/* Dynamic anti-piracy subtle watermark */}
      {watermarkText && (
        <div className="pointer-events-none absolute top-4 right-5 z-20 flex items-center gap-1.5 rounded-full bg-black/35 px-2.5 py-1 text-[10px] font-medium text-white/45 backdrop-blur-sm">
          <Shield className="h-3 w-3 text-violet-400/70" />
          {watermarkText}
        </div>
      )}

      {/* Security Shield Lock Overlay when DevTools / Inspect is detected */}
      {(securityLocked || streamError) && (
        <div className="absolute inset-0 z-40 flex flex-col items-center justify-center bg-[#060918]/95 backdrop-blur-xl p-6 text-center">
          <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-rose-500/15 border border-rose-500/35 mb-3">
            <Shield className="h-7 w-7 text-rose-400" />
          </div>
          <h4 className="font-display text-lg font-bold text-white">
            {securityLocked ? 'Learnix Security Shield Active' : 'Stream Authorization Error'}
          </h4>
          <p className="mt-1.5 max-w-md text-xs text-slate-300 leading-relaxed">
            {securityLocked
              ? `${securityLocked}. Playback was halted and the BSA stream session was revoked to protect course content.`
              : streamError}
          </p>
        </div>
      )}

      {/* Custom Learnix Buffering Spinner */}
      {buffering && !securityLocked && !streamError && (
        <div className="pointer-events-none absolute inset-0 z-20 flex flex-col items-center justify-center bg-black/35 backdrop-blur-[2px]">
          <div className="relative flex items-center justify-center">
            <div className="h-16 w-16 rounded-full border-2 border-violet-500/20 border-t-violet-400 animate-spin" />
            <div className="absolute">
              <LearnixLogo size={32} />
            </div>
          </div>
          <span className="mt-3 text-xs font-medium tracking-wide text-violet-200">
            Buffering HD Stream...
          </span>
        </div>
      )}

      {/* Double-tap seek feedback */}
      {seekFeedback && (
        <div
          className={`pointer-events-none absolute top-1/2 -translate-y-1/2 z-30 rounded-full bg-violet-600/80 px-4 py-2 text-sm font-bold text-white backdrop-blur-md shadow-xl ${
            seekFeedback.side === 'left' ? 'left-10' : 'right-10'
          }`}
        >
          {seekFeedback.text}
        </div>
      )}

      {/* Touch Gesture HUD (Volume / Brightness) */}
      {gestureHud && (
        <div className="pointer-events-none absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 z-30 flex items-center gap-2.5 rounded-xl bg-black/75 px-4 py-2.5 text-sm font-semibold text-white backdrop-blur-md">
          {gestureHud.type === 'brightness' ? (
            <Sun className="h-4 w-4 text-amber-300" />
          ) : (
            <Volume2 className="h-4 w-4 text-violet-300" />
          )}
          <span>{gestureHud.value}%</span>
        </div>
      )}

      {/* Auto-play next countdown overlay */}
      {nextCountdown !== null && hasNext && (
        <div className="absolute inset-0 z-30 flex flex-col items-center justify-center bg-[#060918]/85 backdrop-blur-md p-6 text-center">
          <p className="text-xs uppercase tracking-widest text-violet-300 font-semibold">Up Next</p>
          <h4 className="mt-2 font-display text-xl font-bold text-white">
            Starting next lesson in {nextCountdown}s
          </h4>
          <div className="mt-5 flex items-center gap-3">
            <button
              onClick={() => {
                setNextCountdown(null);
                onNext?.();
              }}
              className="learnix-gradient-btn rounded-xl px-5 py-2.5 text-sm font-semibold text-white"
            >
              Play Now
            </button>
            <button
              onClick={() => setNextCountdown(null)}
              className="rounded-xl border border-white/15 px-4 py-2.5 text-sm text-slate-300 hover:bg-white/10"
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      {/* Auto-hiding Controls Overlay */}
      <div
        className={`absolute inset-x-0 bottom-0 z-20 bg-gradient-to-t from-black/95 via-black/70 to-transparent px-4 pb-3.5 pt-14 transition-opacity duration-300 ${
          showControls ? 'opacity-100' : 'opacity-0 pointer-events-none'
        }`}
      >
        <div className="mb-2 flex items-center justify-between text-xs text-slate-200">
          <span className="font-semibold truncate max-w-[65%]">{title}</span>
          <span className="font-mono text-slate-300">
            {fmtTime(currentTime)} / {fmtTime(duration)}
          </span>
        </div>

        {/* Scrubber */}
        <div className="relative mb-3 flex items-center h-3 group">
          <div className="absolute inset-x-0 h-1 rounded-full bg-white/20 overflow-hidden">
            <div className="h-full bg-white/35" style={{ width: `${bufferedPct}%` }} />
          </div>
          <div
            className="absolute left-0 h-1 rounded-full bg-gradient-to-r from-indigo-500 via-violet-500 to-blue-400"
            style={{ width: `${duration > 0 ? (currentTime / duration) * 100 : 0}%` }}
          />
          <input
            type="range"
            min={0}
            max={duration || 100}
            step={0.1}
            value={currentTime}
            onChange={handleScrub}
            className="relative z-10 w-full cursor-pointer opacity-0 h-4"
            aria-label="Seek timeline"
          />
        </div>

        {/* Controls Bar */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 sm:gap-2.5">
            {hasPrev && (
              <button
                onClick={onPrev}
                title="Previous lesson"
                className="rounded-lg p-1.5 text-slate-200 hover:bg-white/10"
              >
                <SkipBack className="h-4 w-4" />
              </button>
            )}
            <button
              onClick={() => seekBy(-10)}
              title="Back 10s"
              className="rounded-lg p-1.5 text-slate-200 hover:bg-white/10"
            >
              <RotateCcw className="h-4 w-4" />
            </button>
            <button
              onClick={togglePlay}
              title={playing ? 'Pause' : 'Play'}
              className="flex h-9 w-9 items-center justify-center rounded-full bg-violet-600 text-white hover:bg-violet-500 transition-colors"
            >
              {playing ? <Pause className="h-4 w-4 fill-current" /> : <Play className="h-4 w-4 fill-current ml-0.5" />}
            </button>
            <button
              onClick={() => seekBy(10)}
              title="Forward 10s"
              className="rounded-lg p-1.5 text-slate-200 hover:bg-white/10"
            >
              <RotateCw className="h-4 w-4" />
            </button>
            {hasNext && (
              <button
                onClick={onNext}
                title="Next lesson"
                className="rounded-lg p-1.5 text-slate-200 hover:bg-white/10"
              >
                <SkipForward className="h-4 w-4" />
              </button>
            )}

            {/* Volume */}
            <div className="hidden sm:flex items-center gap-1.5 ml-1">
              <button onClick={toggleMute} className="rounded-lg p-1.5 text-slate-200 hover:bg-white/10">
                {muted || volume === 0 ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
              </button>
              <input
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={muted ? 0 : volume}
                onChange={(e) => handleVolumeChange(Number(e.target.value))}
                className="w-16 accent-violet-500 cursor-pointer"
                aria-label="Volume"
              />
            </div>
          </div>

          <div className="relative flex items-center gap-1 sm:gap-2">
            {/* Speed Toggle */}
            <button
              onClick={() => setSettingsOpen((s) => (s === 'speed' ? 'none' : 'speed'))}
              className="rounded-lg bg-white/10 px-2.5 py-1 text-xs font-semibold text-white hover:bg-white/20"
            >
              {playbackRate}x
            </button>

            {/* Quality Toggle */}
            <button
              onClick={() => setSettingsOpen((s) => (s === 'quality' ? 'none' : 'quality'))}
              className="flex items-center gap-1 rounded-lg bg-white/10 px-2 py-1 text-xs font-medium text-white hover:bg-white/20"
              title="Video Quality"
            >
              <Settings className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">
                {qualities.find((q) => q.index === activeQuality)?.label || 'Auto'}
              </span>
            </button>

            {/* Subtitles */}
            <button
              onClick={toggleSubtitles}
              title="Subtitles"
              className={`rounded-lg p-1.5 transition-colors ${
                subtitlesEnabled ? 'bg-violet-600 text-white' : 'text-slate-200 hover:bg-white/10'
              }`}
            >
              <Subtitles className="h-4 w-4" />
            </button>

            {/* Auto-play next toggle */}
            <button
              onClick={() => setAutoPlayNext((v) => !v)}
              title="Auto-play next lesson"
              className={`hidden md:inline-flex items-center rounded-lg px-2 py-1 text-[11px] font-semibold ${
                autoPlayNext ? 'bg-indigo-600/80 text-white' : 'bg-white/10 text-slate-400'
              }`}
            >
              Auto-Next
            </button>

            {/* Landscape mode */}
            <button
              onClick={toggleLandscapeLock}
              title="Landscape Fullscreen"
              className="rounded-lg p-1.5 text-slate-200 hover:bg-white/10"
            >
              <Smartphone className="h-4 w-4 rotate-90" />
            </button>

            {/* PiP */}
            <button
              onClick={togglePiP}
              title="Picture-in-Picture"
              className="rounded-lg p-1.5 text-slate-200 hover:bg-white/10"
            >
              <PictureInPicture2 className="h-4 w-4" />
            </button>

            {/* Fullscreen */}
            <button
              onClick={toggleFullscreen}
              title="Fullscreen"
              className="rounded-lg p-1.5 text-slate-200 hover:bg-white/10"
            >
              {isFullscreen ? <Minimize className="h-4 w-4" /> : <Maximize className="h-4 w-4" />}
            </button>

            {/* Popover Menus */}
            {settingsOpen === 'speed' && (
              <div className="absolute right-0 bottom-11 w-52 rounded-xl border border-indigo-500/30 bg-[#0b1129]/95 p-3 shadow-2xl backdrop-blur-xl">
                <div className="mb-2 flex items-center justify-between text-xs font-semibold text-violet-200">
                  <span>Playback Speed</span>
                  <span>{playbackRate.toFixed(2)}x</span>
                </div>
                <input
                  type="range"
                  min={0.1}
                  max={2.0}
                  step={0.05}
                  value={playbackRate}
                  onChange={(e) => handleSpeedChange(Number(e.target.value))}
                  className="mb-2.5 w-full accent-violet-500"
                />
                <div className="grid grid-cols-3 gap-1">
                  {SPEED_OPTIONS.map((sp) => (
                    <button
                      key={sp}
                      onClick={() => {
                        handleSpeedChange(sp);
                        setSettingsOpen('none');
                      }}
                      className={`rounded-md py-1 text-xs font-medium ${
                        Math.abs(playbackRate - sp) < 0.01
                          ? 'bg-violet-600 text-white'
                          : 'bg-white/5 text-slate-300 hover:bg-white/15'
                      }`}
                    >
                      {sp}x
                    </button>
                  ))}
                </div>
              </div>
            )}

            {settingsOpen === 'quality' && (
              <div className="absolute right-0 bottom-11 w-40 rounded-xl border border-indigo-500/30 bg-[#0b1129]/95 p-2 shadow-2xl backdrop-blur-xl">
                <div className="px-2 py-1 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                  Stream Quality
                </div>
                {qualities.map((q) => (
                  <button
                    key={q.index}
                    onClick={() => handleQualityChange(q.index)}
                    className={`w-full rounded-lg px-2.5 py-1.5 text-left text-xs font-medium transition-colors ${
                      activeQuality === q.index
                        ? 'bg-violet-600 text-white'
                        : 'text-slate-200 hover:bg-white/10'
                    }`}
                  >
                    {q.label}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
