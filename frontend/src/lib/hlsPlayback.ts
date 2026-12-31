import Hls, {
  type HlsConfig,
  type Loader,
  type LoaderCallbacks,
  type LoaderConfiguration,
  type LoaderContext,
  type LoaderStats,
} from 'hls.js';

export interface ProtectedHlsResponse {
  data: string | ArrayBuffer;
  url?: string;
}

type ProtectedHlsRequest = (
  context: LoaderContext,
  signal: AbortSignal,
) => Promise<ProtectedHlsResponse>;

/** A whole-response transport for encrypted media. Keep the stats object shared
 * with hls.js: fragment.stats points at it before load() is called. */
export function createProtectedHlsLoader(request: ProtectedHlsRequest) {
  return class ProtectedHlsLoader implements Loader<LoaderContext> {
    context: LoaderContext | null = null;
    stats: LoaderStats = {
      aborted: false, loaded: 0, total: 0, retry: 0, chunkCount: 0, bwEstimate: 0,
      loading: { start: 0, first: 0, end: 0 },
      parsing: { start: 0, end: 0 },
      buffering: { start: 0, first: 0, end: 0 },
    };
    private controller: AbortController | null = null;
    private timeout: ReturnType<typeof setTimeout> | undefined;
    private callbacks: LoaderCallbacks<LoaderContext> | null = null;
    private settled = false;

    load(context: LoaderContext, config: LoaderConfiguration, callbacks: LoaderCallbacks<LoaderContext>) {
      this.context = context;
      this.callbacks = callbacks;
      this.settled = false;
      this.stats.aborted = false;
      const retry = (isTimeout: boolean, code = 0): boolean => {
        const policy = config.loadPolicy?.[isTimeout ? 'timeoutRetry' : 'errorRetry'];
        const maxRetry = policy === null ? 0 : policy?.maxNumRetry ?? config.maxRetry ?? 0;
        let allowed = this.stats.retry < maxRetry &&
          (isTimeout || code === 0 || code === 408 || code === 429 || code >= 500);
        if (policy?.shouldRetry) {
          allowed = policy.shouldRetry(policy, this.stats.retry, isTimeout, { url: context.url, code }, allowed);
        }
        if (!allowed) return false;
        const multiplier = policy?.backoff === 'linear' ? this.stats.retry + 1 : 2 ** this.stats.retry;
        const delay = (policy?.retryDelayMs ?? config.retryDelay ?? 500) * multiplier;
        const maxDelay = policy?.maxRetryDelayMs ?? config.maxRetryDelay ?? delay;
        this.stats.retry++;
        this.timeout = setTimeout(attempt, Math.min(delay, maxDelay));
        return true;
      };
      const attempt = () => {
        if (this.settled) return;
        const stats = this.stats;
        stats.loaded = stats.total = 0;
        stats.loading.start = performance.now();
        // First-byte timing is unavailable for a complete authenticated enclave
        // response. Count the whole request, including server processing time.
        stats.loading.first = stats.loading.start;
        stats.loading.end = 0;
        const controller = new AbortController();
        this.controller = controller;
        const active = () => !this.settled && this.controller === controller;
        const timeoutMs = config.loadPolicy?.maxLoadTimeMs || config.timeout || 30_000;
        this.timeout = setTimeout(() => {
          if (!active()) return;
          this.controller = null;
          controller.abort();
          if (retry(true)) return;
          this.settled = true;
          callbacks.onTimeout(stats, context, null);
        }, timeoutMs);

        void Promise.resolve().then(() => request(context, controller.signal)).then(({ data, url }) => {
          if (!active()) return;
          clearTimeout(this.timeout);
          stats.loading.end = performance.now();
          stats.loaded = stats.total = typeof data === 'string'
            ? new TextEncoder().encode(data).byteLength : data.byteLength;
          stats.bwEstimate = stats.loaded * 8_000 / Math.max(1, stats.loading.end - stats.loading.start);
          // HLS increments chunkCount when it feeds this decrypted data to the demuxer.
          callbacks.onProgress?.(stats, context, data, null);
          if (!active()) return;
          this.settled = true;
          callbacks.onSuccess({ url: url || context.url, data }, stats, context, null);
        }).catch((error: unknown) => {
          if (!active()) return;
          clearTimeout(this.timeout);
          this.controller = null;
          const code = error && typeof error === 'object' && 'code' in error
            ? Number(error.code) || 0 : 0;
          if (retry(false, code)) return;
          this.settled = true;
          callbacks.onError({ code, text: error instanceof Error ? error.message : 'Stream request failed' }, context, null, stats);
        });
      };
      attempt();
    }

    abort() {
      if (this.settled) return;
      this.settled = true;
      this.stats.aborted = true;
      clearTimeout(this.timeout);
      this.controller?.abort();
      if (this.context) this.callbacks?.onAbort?.(this.stats, this.context, null);
    }

    destroy() {
      // Destruction must discard a late enclave response without notifying a
      // fragment loader which may already have been replaced after a seek.
      this.callbacks = null;
      this.abort();
      this.context = null;
    }
  };
}

export function createVodHlsConfig(initialBandwidthBps: number): Partial<HlsConfig> {
  return {
    enableWorker: true,
    lowLatencyMode: false,
    startLevel: -1,
    startFragPrefetch: true,
    testBandwidth: true,
    capLevelToPlayerSize: false,
    abrEwmaDefaultEstimate: initialBandwidthBps,
    abrEwmaFastVoD: 3,
    abrEwmaSlowVoD: 9,
    abrBandWidthFactor: 0.8,
    abrBandWidthUpFactor: 0.65,
    maxStarvationDelay: 2,
    maxLoadingDelay: 4,
    maxBufferLength: 36,
    maxMaxBufferLength: 60,
    backBufferLength: 24,
    maxBufferHole: 0.2,
    nudgeMaxRetry: 5,
    fragLoadingMaxRetry: 5,
    fragLoadingRetryDelay: 500,
    manifestLoadingMaxRetry: 4,
    levelLoadingMaxRetry: 4,
  };
}

export function selectHlsQuality(hls: Hls, levelIndex: number) {
  if (levelIndex === -1) {
    // Resume ABR without discarding media already ready to play.
    hls.loadLevel = -1;
  } else if (hls.levels[levelIndex]) {
    // A manual level disables ABR. Switch after the playing fragment, retaining
    // its audio/video buffer and timeline instead of currentLevel's full flush.
    hls.nextLevel = levelIndex;
  }
}
