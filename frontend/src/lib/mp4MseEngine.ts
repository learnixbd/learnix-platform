import { createFile, Log, MP4BoxBuffer, type ISOFile, type Movie, type Track } from 'mp4box';
import { fetchEnclaveMp4Chunk } from './swEnclave';

try {
  Log.setLogLevel(() => {});
} catch {
  // ignore
}

const FIRST_PROBE_BYTES = 1024 * 1024; // 1 MB fast initial probe (covers ftyp + moov + first keyframe on standard lessons)
const FIRST_MEDIA_CHUNK_BYTES = 1024 * 1024; // 1 MB first media burst
const CHUNK_BYTES = 2 * 1024 * 1024; // 2 MB steady-state & large-moov continuation frames
// IMPORTANT: `mp4box` ISOFile.setSegmentOptions requires identical `nbSamples` across all segmented tracks!
const SHARED_SEGMENT_NB_SAMPLES = 45;
const MAX_FORWARD_BUFFER_SEC = 28;
const RESUME_BUFFER_THRESHOLD_SEC = 18;
const BACK_BUFFER_KEEP_SEC = 32;

const nativeCreateObjectURL =
  typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function'
    ? URL.createObjectURL.bind(URL)
    : null;
const nativeRevokeObjectURL =
  typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function'
    ? URL.revokeObjectURL.bind(URL)
    : null;

interface SelectedTrackSpec {
  track: Track;
  isVideo: boolean;
  mime: string;
}

interface TrackPipeState {
  id: number;
  kind: 'video' | 'audio';
  mime: string;
  sb: SourceBuffer;
  initDone: boolean;
  queue: Array<{ buf: ArrayBuffer; isInit: boolean }>;
  evicting: boolean;
}

export interface Mp4MseEngineOptions {
  video: HTMLVideoElement;
  mountId: string;
  initialFileSize?: number;
  resumePositionSec?: number;
  playbackRate?: number;
  onMetadataReady?: (videoHeight: number, videoWidth: number) => void;
  onBandwidthSample?: (bps: number) => void;
  onFatalError?: (message: string) => void;
}

export interface Mp4MseEngineHandle {
  setTargetTierHeight: (tierHeight: number) => void;
  destroy: () => void;
}

function getBufferedAheadAt(video: HTMLVideoElement, anchorSec: number): number {
  const b = video.buffered;
  for (let i = 0; i < b.length; i++) {
    const s = b.start(i);
    const e = b.end(i);
    if (anchorSec >= s - 0.8 && anchorSec <= e + 0.3) {
      return Math.max(0, e - anchorSec);
    }
  }
  return 0;
}

function isTimeBuffered(video: HTMLVideoElement, targetSec: number): boolean {
  const b = video.buffered;
  for (let i = 0; i < b.length; i++) {
    if (targetSec >= b.start(i) + 0.15 && targetSec + 1.0 <= b.end(i)) {
      return true;
    }
  }
  return false;
}

function resolveSupportedTrackMime(track: Track, isVideo: boolean): string | null {
  if (typeof MediaSource === 'undefined' || typeof MediaSource.isTypeSupported !== 'function') {
    return null;
  }
  const base = isVideo ? 'video/mp4' : 'audio/mp4';
  const candidates = [
    `${base}; codecs="${track.codec}"`,
    isVideo && track.codec.startsWith('avc') ? 'video/mp4; codecs="avc1.640032"' : '',
    isVideo && track.codec.startsWith('avc') ? 'video/mp4; codecs="avc1.640028"' : '',
    isVideo && track.codec.startsWith('avc') ? 'video/mp4; codecs="avc1.42E01E"' : '',
    !isVideo && track.codec.startsWith('mp4a') ? 'audio/mp4; codecs="mp4a.40.2"' : '',
    !isVideo && track.codec.startsWith('mp4a') ? 'audio/mp4; codecs="mp4a.40.5"' : '',
    !isVideo && track.codec === 'opus' ? 'audio/mp4; codecs="opus"' : '',
  ].filter(Boolean);

  for (const cand of candidates) {
    if (MediaSource.isTypeSupported(cand)) {
      return cand;
    }
  }
  return null;
}

/**
 * Streams any standard progressive or fragmented MP4 exclusively over the encrypted Service Worker
 * `MessagePort` into MSE (`MediaSource`), remuxing on-the-fly in memory via `mp4box`.
 * - ZERO `/__lx_v__/raw/` HTTP requests
 * - ZERO `PerformanceObserver` / `chrome.webRequest` entries
 * - `<video>.src` receives only a one-time `blob:` URL revoked in 0ms on `sourceopen`
 */
export function attachMp4EnclaveMseEngine(opts: Mp4MseEngineOptions): Mp4MseEngineHandle {
  const {
    video,
    mountId,
    initialFileSize = 0,
    resumePositionSec = 0,
    playbackRate = 1,
    onMetadataReady,
    onBandwidthSample,
    onFatalError,
  } = opts;

  if (
    typeof MediaSource === 'undefined' ||
    !nativeCreateObjectURL ||
    !nativeRevokeObjectURL
  ) {
    onFatalError?.('Protected MSE playback is not supported in this browser.');
    return { setTargetTierHeight: () => {}, destroy: () => {} };
  }

  let destroyed = false;
  let targetTierHeight = 720;
  let ewmaBandwidthBps = 0;
  let moovReady = false;
  let jumpedForMoov = false;
  let pumping = false;
  let eofReached = false;
  let endSignaled = false;
  let seekEpoch = 0;
  let totalSize = Math.max(0, initialFileSize);
  let nextReadOffset = 0;
  let maxSequentialContiguousEnd = 0;
  let metadataNotified = false;
  let firstSegmentEmitted = false;
  let pendingInitialSeekSec = resumePositionSec > 2 ? resumePositionSec : 0;
  let suppressInternalSeeking = false;

  const mediaSource = new MediaSource();
  const trackStates = new Map<number, TrackPipeState>();
  const mp4file = createFile(false) as ISOFile<SelectedTrackSpec, unknown>;

  const blobUrl = nativeCreateObjectURL(mediaSource);
  video.removeAttribute('crossorigin');
  video.src = blobUrl;

  const currentAnchorSec = () =>
    pendingInitialSeekSec > 0 ? pendingInitialSeekSec : video.currentTime || 0;

  const failFatal = (msg: string) => {
    if (destroyed) return;
    onFatalError?.(msg);
  };

  const maybeSignalEndOfStream = () => {
    if (destroyed || !eofReached || endSignaled || mediaSource.readyState !== 'open') return;
    for (const [, st] of trackStates) {
      if (st.queue.length > 0 || st.sb.updating) return;
    }
    try {
      endSignaled = true;
      mediaSource.endOfStream();
    } catch {
      // ignore
    }
  };

  const drainTrackQueue = (st: TrackPipeState) => {
    if (destroyed || mediaSource.readyState !== 'open' || st.sb.updating || st.evicting) {
      return;
    }

    if (st.queue.length === 0) {
      // Opportunistically evict old back-buffer (>32s behind playhead) to keep RAM footprint tiny
      const cur = video.currentTime || 0;
      if (pendingInitialSeekSec <= 0 && cur > BACK_BUFFER_KEEP_SEC + 10 && st.sb.buffered.length > 0) {
        const bStart = st.sb.buffered.start(0);
        const evictTo = cur - BACK_BUFFER_KEEP_SEC;
        if (evictTo - bStart >= 8) {
          try {
            st.evicting = true;
            st.sb.remove(bStart, evictTo);
            return;
          } catch {
            st.evicting = false;
          }
        }
      }
      maybeSignalEndOfStream();
      return;
    }

    const nextItem = st.queue[0];
    try {
      st.sb.appendBuffer(nextItem.buf);
      st.queue.shift();
      if (nextItem.isInit) {
        st.initDone = true;
      }
    } catch (err) {
      const errName = (err as DOMException)?.name || '';
      if (errName === 'QuotaExceededError' && st.sb.buffered.length > 0) {
        const cur = currentAnchorSec();
        const bStart = st.sb.buffered.start(0);
        const evictEnd = Math.max(bStart + 4, cur - 6);
        if (evictEnd > bStart) {
          try {
            st.evicting = true;
            st.sb.remove(bStart, evictEnd);
            return;
          } catch {
            st.evicting = false;
          }
        }
      } else {
        st.queue.shift();
      }
    }
  };

  mp4file.onError = (_mod, msg) => {
    if (!moovReady) {
      failFatal(msg || 'Unable to decode protected MP4 container.');
    }
  };

  mp4file.onReady = (info: Movie) => {
    if (destroyed || moovReady) return;
    moovReady = true;

    const movieDurationSec =
      info.duration > 0 && info.timescale > 0 ? info.duration / info.timescale : 0;
    if (mediaSource.readyState === 'open' && movieDurationSec > 0) {
      try {
        mediaSource.duration = movieDurationSec;
      } catch {
        // ignore if updating
      }
    }

    if (pendingInitialSeekSec > 0 && movieDurationSec > 0 && pendingInitialSeekSec >= movieDurationSec - 2) {
      pendingInitialSeekSec = 0;
    }

    const selectedTracks: SelectedTrackSpec[] = [];
    if (info.videoTracks && info.videoTracks.length > 0) {
      const vt = info.videoTracks[0];
      const mime = resolveSupportedTrackMime(vt, true);
      if (mime) selectedTracks.push({ track: vt, isVideo: true, mime });
    }
    if (info.audioTracks && info.audioTracks.length > 0) {
      const at = info.audioTracks[0];
      const mime = resolveSupportedTrackMime(at, false);
      if (mime) selectedTracks.push({ track: at, isVideo: false, mime });
    }

    if (selectedTracks.length === 0) {
      failFatal('Unsupported video/audio codec in this browser.');
      return;
    }

    for (const item of selectedTracks) {
      mp4file.setSegmentOptions(item.track.id, item, {
        nbSamples: SHARED_SEGMENT_NB_SAMPLES,
        rapAlignement: true,
        normalizeAudioSampleEntriesForMSE: true,
      });
    }

    const initSegs = mp4file.initializeSegmentation('per-track');
    if (!Array.isArray(initSegs) || initSegs.length === 0) {
      failFatal('Failed to initialize MP4 media tracks.');
      return;
    }

    for (const seg of initSegs) {
      const item = seg.user;
      if (!item || !seg.buffer) continue;
      try {
        const sb = mediaSource.addSourceBuffer(item.mime);
        const st: TrackPipeState = {
          id: item.track.id,
          kind: item.isVideo ? 'video' : 'audio',
          mime: item.mime,
          sb,
          initDone: false,
          queue: [{ buf: seg.buffer, isInit: true }],
          evicting: false,
        };
        sb.addEventListener('updateend', () => {
          st.evicting = false;
          drainTrackQueue(st);
          if (!destroyed && getBufferedAheadAt(video, currentAnchorSec()) < RESUME_BUFFER_THRESHOLD_SEC) {
            void pumpStream();
          }
        });
        trackStates.set(item.track.id, st);
        drainTrackQueue(st);
      } catch {
        failFatal('Failed to initialize protected media buffer.');
        return;
      }
    }

    if (trackStates.size === 0) {
      failFatal('No compatible media buffers could be created.');
      return;
    }

    if (pendingInitialSeekSec > 0) {
      const seekRes = mp4file.seek(pendingInitialSeekSec, true);
      nextReadOffset = Math.max(0, Math.floor(seekRes.offset));
    } else if (jumpedForMoov) {
      // We jumped to EOF to read a trailing `moov` atom; now seek back to sample 0 to feed `mdat`
      const seekRes = mp4file.seek(0, true);
      nextReadOffset = Math.max(0, Math.floor(seekRes.offset));
    } else {
      // `moov` was at the front and initial chunk(s) [0..maxSequentialContiguousEnd) are already appended
      nextReadOffset = maxSequentialContiguousEnd;
    }

    mp4file.start();
  };

  mp4file.onSegment = (id, item, buffer, nextSample) => {
    if (destroyed || !item) return;
    const st = trackStates.get(id);
    if (!st) return;
    firstSegmentEmitted = true;
    st.queue.push({ buf: buffer, isInit: false });
    try {
      if (typeof nextSample === 'number' && nextSample > 0) {
        mp4file.releaseUsedSamples(id, nextSample);
      }
    } catch {
      // ignore
    }
    drainTrackQueue(st);
  };

  async function pumpStream(): Promise<void> {
    if (destroyed || pumping || eofReached || mediaSource.readyState !== 'open') return;

    const maxForwardHorizonSec =
      targetTierHeight > 0 && targetTierHeight <= 360
        ? 14
        : targetTierHeight <= 480
          ? 20
          : MAX_FORWARD_BUFFER_SEC;

    if (moovReady && getBufferedAheadAt(video, currentAnchorSec()) >= maxForwardHorizonSec) {
      return;
    }

    // Prevent unbounded pending queue growth before SourceBuffer drains
    for (const [, st] of trackStates) {
      if (st.queue.length >= 12) return;
    }

    if (totalSize > 0 && nextReadOffset >= totalSize) {
      eofReached = true;
      try {
        mp4file.flush();
      } catch {
        // ignore
      }
      maybeSignalEndOfStream();
      return;
    }

    pumping = true;
    const myEpoch = seekEpoch;
    const reqStart = nextReadOffset;
    const steadyChunkBytes =
      targetTierHeight > 0 && targetTierHeight <= 360
        ? 512 * 1024
        : targetTierHeight <= 480
          ? 1024 * 1024
          : CHUNK_BYTES;
    const activeChunkSize = !moovReady
      ? reqStart === 0
        ? FIRST_PROBE_BYTES
        : CHUNK_BYTES
      : !firstSegmentEmitted
        ? Math.min(FIRST_MEDIA_CHUNK_BYTES, steadyChunkBytes)
        : steadyChunkBytes;
    const reqEnd =
      totalSize > 0
        ? Math.min(totalSize - 1, reqStart + activeChunkSize - 1)
        : reqStart + activeChunkSize - 1;

    try {
      const fetchStartMs = performance.now();
      const res = await fetchEnclaveMp4Chunk(mountId, reqStart, reqEnd);
      const elapsedMs = Math.max(2, performance.now() - fetchStartMs);
      if (destroyed || myEpoch !== seekEpoch) {
        pumping = false;
        return;
      }

      if (!res.ok || !res.buffer) {
        pumping = false;
        failFatal(
          res.status === 403
            ? 'Protected stream session expired or locked. Please reload the page.'
            : 'Connection interrupted while streaming protected video.'
        );
        return;
      }

      if (res.totalSize && res.totalSize > 0) {
        totalSize = res.totalSize;
      }

      const actualStart = typeof res.start === 'number' ? res.start : reqStart;
      const byteLen = res.buffer.byteLength;
      if (byteLen >= 32 * 1024) {
        const sampleBps = (byteLen * 8 * 1000) / elapsedMs;
        ewmaBandwidthBps =
          ewmaBandwidthBps > 0 ? ewmaBandwidthBps * 0.65 + sampleBps * 0.35 : sampleBps;
        onBandwidthSample?.(Math.round(ewmaBandwidthBps));
      }

      if (byteLen === 0) {
        eofReached = true;
        pumping = false;
        try {
          mp4file.flush();
        } catch {
          // ignore
        }
        maybeSignalEndOfStream();
        return;
      }

      const sequentialAdvance = actualStart + byteLen;
      if (!jumpedForMoov && actualStart === maxSequentialContiguousEnd) {
        maxSequentialContiguousEnd = sequentialAdvance;
      }

      const wasMoovReady = moovReady;
      const mp4Buf = MP4BoxBuffer.fromArrayBuffer(res.buffer, actualStart);
      const suggestedNext = mp4file.appendBuffer(mp4Buf);

      if (!moovReady) {
        // If `moov` is at the end of a non-faststart MP4, `appendBuffer` jumps directly past `mdat`!
        if (
          typeof suggestedNext === 'number' &&
          Number.isFinite(suggestedNext) &&
          suggestedNext > sequentialAdvance
        ) {
          jumpedForMoov = true;
          nextReadOffset = Math.floor(suggestedNext);
        } else {
          nextReadOffset = sequentialAdvance;
        }
      } else if (wasMoovReady) {
        // Only advance `nextReadOffset` here if `onReady` did not just set a fresh post-moov seek offset
        nextReadOffset = sequentialAdvance;
      }

      if (totalSize > 0 && nextReadOffset >= totalSize && moovReady) {
        eofReached = true;
        try {
          mp4file.flush();
        } catch {
          // ignore
        }
        maybeSignalEndOfStream();
      }
    } catch {
      pumping = false;
      if (!destroyed && myEpoch === seekEpoch) {
        failFatal('Protected media stream interrupted. Please check your connection.');
      }
      return;
    }

    pumping = false;
    if (!destroyed && !eofReached) {
      if (!moovReady || getBufferedAheadAt(video, currentAnchorSec()) < maxForwardHorizonSec) {
        void pumpStream();
      }
    }
  }

  const onSourceOpen = () => {
    // Immediately burn the one-time blob URL so external scripts/extensions can NEVER fetch or clone it
    try {
      nativeRevokeObjectURL(blobUrl);
    } catch {
      // ignore
    }
    if (!destroyed) {
      void pumpStream();
    }
  };

  const onLoadedMetadata = () => {
    if (destroyed || metadataNotified) return;
    metadataNotified = true;
    if (pendingInitialSeekSec > 0) {
      const targetResume = pendingInitialSeekSec;
      pendingInitialSeekSec = 0;
      suppressInternalSeeking = true;
      try {
        video.currentTime = targetResume;
      } finally {
        window.setTimeout(() => {
          suppressInternalSeeking = false;
        }, 250);
      }
    }
    video.playbackRate = playbackRate;
    onMetadataReady?.(video.videoHeight || 0, video.videoWidth || 0);
  };

  const onTimeUpdate = () => {
    if (destroyed || !moovReady) return;
    if (getBufferedAheadAt(video, currentAnchorSec()) < RESUME_BUFFER_THRESHOLD_SEC) {
      void pumpStream();
    }
  };

  const onSeeking = () => {
    if (destroyed || !moovReady) return;
    if (suppressInternalSeeking) {
      suppressInternalSeeking = false;
      return;
    }
    if (pendingInitialSeekSec > 0) {
      pendingInitialSeekSec = 0;
    }
    const target = Math.max(0, video.currentTime || 0);
    if (isTimeBuffered(video, target)) {
      return;
    }

    seekEpoch += 1;
    eofReached = false;
    endSignaled = false;

    try {
      mp4file.stop();
    } catch {
      // ignore
    }

    for (const [, st] of trackStates) {
      // Retain any pending initialization segment; drop stale media segments
      st.queue = st.queue.filter((q) => q.isInit);
    }

    try {
      const seekRes = mp4file.seek(target, true);
      nextReadOffset = Math.max(0, Math.floor(seekRes.offset));
      mp4file.start();
      pumping = false;
      void pumpStream();
    } catch {
      // ignore
    }
  };

  mediaSource.addEventListener('sourceopen', onSourceOpen, { once: true });
  video.addEventListener('loadedmetadata', onLoadedMetadata);
  video.addEventListener('timeupdate', onTimeUpdate);
  video.addEventListener('waiting', onTimeUpdate);
  video.addEventListener('seeking', onSeeking);

  return {
    setTargetTierHeight(tierHeight: number) {
      if (tierHeight > 0) {
        targetTierHeight = tierHeight;
        if (!destroyed && moovReady) {
          void pumpStream();
        }
      }
    },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      seekEpoch += 1;
      try {
        nativeRevokeObjectURL(blobUrl);
      } catch {
        // ignore
      }
      video.removeEventListener('loadedmetadata', onLoadedMetadata);
      video.removeEventListener('timeupdate', onTimeUpdate);
      video.removeEventListener('waiting', onTimeUpdate);
      video.removeEventListener('seeking', onSeeking);
      try {
        mp4file.stop();
      } catch {
        // ignore
      }
      for (const [, st] of trackStates) {
        st.queue.length = 0;
        try {
          if (mediaSource.readyState === 'open') {
            st.sb.abort();
          }
        } catch {
          // ignore
        }
      }
      trackStates.clear();
    },
  };
}
