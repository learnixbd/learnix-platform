import { apiFetch } from './api';

/**
 * Learnix Client-Side Stale-While-Revalidate (SWR) Edge Cache & Prefetch Layer
 *
 * Delivers 0ms instant page transitions across Home, Courses, Creators, and Creator Details:
 * - Synchronous L1 in-memory Map + L2 sessionStorage persistence (survives soft reloads).
 * - Deduplicates concurrent identical GET requests in flight.
 * - Background SWR revalidation keeps data fresh silently without skeleton flicker.
 * - Automatic full invalidation whenever Admin mutates data or Student auth/enrollment changes.
 */

interface ClientCacheRecord<T = unknown> {
  data: T;
  savedAt: number;
  freshUntil: number;
}

const SESSION_PREFIX = 'lx_edge_v2:';
const memoryStore = new Map<string, ClientCacheRecord>();
const inflightRequests = new Map<string, Promise<unknown>>();

function buildScopedKey(scope: string, endpoint: string): string {
  return `${scope || 'guest'}::${endpoint}`;
}

export function peekClientEdgeCache<T>(endpoint: string, scope = 'guest'): T | null {
  const fullKey = buildScopedKey(scope, endpoint);
  const mem = memoryStore.get(fullKey);
  if (mem) {
    return mem.data as T;
  }

  if (typeof window !== 'undefined') {
    try {
      const raw = window.sessionStorage.getItem(`${SESSION_PREFIX}${fullKey}`);
      if (raw) {
        const parsed = JSON.parse(raw) as ClientCacheRecord<T>;
        if (parsed && typeof parsed.savedAt === 'number' && parsed.data !== undefined) {
          // Accept sessionStorage snapshots up to 15 minutes old for instant SWR paint
          if (Date.now() - parsed.savedAt < 15 * 60 * 1000) {
            memoryStore.set(fullKey, parsed);
            return parsed.data;
          }
        }
      }
    } catch {
      // ignore storage parse/quota issues
    }
  }

  return null;
}

export function writeClientEdgeCache<T>(
  endpoint: string,
  data: T,
  scope = 'guest',
  ttlMs = 35_000
): void {
  const fullKey = buildScopedKey(scope, endpoint);
  const now = Date.now();
  const record: ClientCacheRecord<T> = {
    data,
    savedAt: now,
    freshUntil: now + ttlMs,
  };

  if (memoryStore.size > 120) {
    const oldest = memoryStore.keys().next().value;
    if (oldest) memoryStore.delete(oldest);
  }
  memoryStore.set(fullKey, record);

  if (typeof window !== 'undefined') {
    try {
      const serialized = JSON.stringify(record);
      if (serialized.length < 350_000) {
        window.sessionStorage.setItem(`${SESSION_PREFIX}${fullKey}`, serialized);
      }
    } catch {
      // ignore sessionStorage quota limits
    }
  }
}

export async function fetchWithClientEdgeCache<T>(
  endpoint: string,
  options: {
    scope?: string;
    ttlMs?: number;
    forceRefresh?: boolean;
    onRevalidated?: (freshData: T) => void;
  } = {}
): Promise<T> {
  const scope = options.scope || 'guest';
  const ttlMs = options.ttlMs ?? 35_000;
  const fullKey = buildScopedKey(scope, endpoint);
  const now = Date.now();

  const cachedRecord = memoryStore.get(fullKey);
  if (!cachedRecord) {
    peekClientEdgeCache<T>(endpoint, scope);
  }
  const activeRecord = memoryStore.get(fullKey) as ClientCacheRecord<T> | undefined;

  const triggerNetworkFetch = (): Promise<T> => {
    const existingFlight = inflightRequests.get(fullKey) as Promise<T> | undefined;
    if (existingFlight) return existingFlight;

    const reqPromise = apiFetch<T>(endpoint)
      .then((fresh) => {
        writeClientEdgeCache(endpoint, fresh, scope, ttlMs);
        options.onRevalidated?.(fresh);
        return fresh;
      })
      .finally(() => {
        inflightRequests.delete(fullKey);
      });

    inflightRequests.set(fullKey, reqPromise);
    return reqPromise;
  };

  if (!options.forceRefresh && activeRecord) {
    if (activeRecord.freshUntil > now) {
      return activeRecord.data;
    }
    // Stale-While-Revalidate: return cached data immediately and refresh silently in background
    void triggerNetworkFetch().catch(() => {});
    return activeRecord.data;
  }

  return triggerNetworkFetch();
}

export function prefetchClientEdgeCache(endpoint: string, scope = 'guest', ttlMs = 45_000): void {
  const fullKey = buildScopedKey(scope, endpoint);
  const existing = memoryStore.get(fullKey);
  if (existing && existing.freshUntil > Date.now()) return;
  void fetchWithClientEdgeCache(endpoint, { scope, ttlMs }).catch(() => {});
}

export function invalidateClientEdgeCache(): void {
  memoryStore.clear();
  inflightRequests.clear();
  if (typeof window !== 'undefined') {
    try {
      const keysToRemove: string[] = [];
      for (let i = 0; i < window.sessionStorage.length; i++) {
        const k = window.sessionStorage.key(i);
        if (k && k.startsWith(SESSION_PREFIX)) {
          keysToRemove.push(k);
        }
      }
      for (const k of keysToRemove) {
        window.sessionStorage.removeItem(k);
      }
    } catch {
      // ignore
    }
  }
}

if (typeof window !== 'undefined') {
  window.addEventListener('learnix:cache-invalidate', () => {
    invalidateClientEdgeCache();
  });
}
