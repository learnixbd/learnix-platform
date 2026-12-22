// Minimal Cloudflare Workers runtime ambient types so typecheck & local harness work without installing node_modules
interface R2HttpMetadata {
  contentType?: string;
  cacheControl?: string;
}

interface R2Object {
  readonly size: number;
  readonly httpEtag: string;
  readonly httpMetadata?: R2HttpMetadata;
}

interface R2ObjectBody extends R2Object {
  readonly body: ReadableStream;
}

interface R2GetOptions {
  range?: { offset?: number; length?: number; suffix?: number };
}

interface R2Bucket {
  head(key: string): Promise<R2Object | null>;
  get(key: string, options?: R2GetOptions): Promise<R2ObjectBody | null>;
}

interface ExecutionContext {
  waitUntil(promise: Promise<unknown>): void;
  passThroughOnException(): void;
}

interface CacheStorage {
  readonly default: Cache;
}
