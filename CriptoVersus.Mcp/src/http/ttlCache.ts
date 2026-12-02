export type CacheHit<T> = {
  value: T;
  cachedAt: string;
  fresh: boolean;
};

export type CacheFetchResult<T> = {
  value: T;
  cachedAt: string;
  cacheHit: boolean;
};

type CacheEntry<T> = {
  value: T;
  cachedAtMs: number;
  expiresAtMs: number;
};

/**
 * Small in-memory TTL cache with bounded size and single-flight fetches.
 * Keys must be normalized by the caller (tool name + sorted parameters).
 * Sensitive data and authentication failures must never be cached.
 */
export class TtlCache {
  private readonly entries = new Map<string, CacheEntry<unknown>>();
  private readonly inFlight = new Map<string, Promise<unknown>>();

  constructor(
    private readonly maxEntries: number,
    private readonly now: () => number = () => Date.now()
  ) {}

  get size(): number {
    return this.entries.size;
  }

  get<T>(key: string): CacheHit<T> | undefined {
    const entry = this.entries.get(key) as CacheEntry<T> | undefined;
    if (!entry) {
      return undefined;
    }

    const nowMs = this.now();
    if (entry.expiresAtMs <= nowMs) {
      this.entries.delete(key);
      return undefined;
    }

    return {
      value: entry.value,
      cachedAt: new Date(entry.cachedAtMs).toISOString(),
      fresh: true
    };
  }

  set<T>(key: string, value: T, ttlMs: number): CacheEntry<T> {
    const nowMs = this.now();

    if (!this.entries.has(key) && this.entries.size >= this.maxEntries) {
      const oldest = this.entries.keys().next();
      if (!oldest.done) {
        this.entries.delete(oldest.value);
      }
    }

    const entry: CacheEntry<T> = {
      value,
      cachedAtMs: nowMs,
      expiresAtMs: nowMs + ttlMs
    };
    this.entries.set(key, entry as CacheEntry<unknown>);
    return entry;
  }

  /**
   * Returns a cached value when available; otherwise runs `fetchValue`.
   * Concurrent misses for the same key share a single fetch (stampede guard).
   * `resolveTtl` allows longer TTLs once the response reveals the data is final.
   */
  async getOrFetch<T>(
    key: string,
    ttlMs: number,
    fetchValue: () => Promise<T>,
    resolveTtl?: (value: T) => number
  ): Promise<CacheFetchResult<T>> {
    const cached = this.get<T>(key);
    if (cached) {
      return { value: cached.value, cachedAt: cached.cachedAt, cacheHit: true };
    }

    const pending = this.inFlight.get(key) as Promise<T> | undefined;
    if (pending) {
      const value = await pending;
      const entry = this.get<T>(key);
      return {
        value,
        cachedAt: entry?.cachedAt ?? new Date(this.now()).toISOString(),
        cacheHit: true
      };
    }

    const fetchPromise = (async () => {
      const value = await fetchValue();
      const effectiveTtl = resolveTtl ? resolveTtl(value) : ttlMs;
      this.set(key, value, effectiveTtl);
      return value;
    })();

    this.inFlight.set(key, fetchPromise as Promise<unknown>);
    try {
      const value = await fetchPromise;
      return {
        value,
        cachedAt: new Date(this.now()).toISOString(),
        cacheHit: false
      };
    } finally {
      this.inFlight.delete(key);
    }
  }

  clear(): void {
    this.entries.clear();
    this.inFlight.clear();
  }
}

export function normalizeCacheKey(namespace: string, params: Record<string, unknown>): string {
  const sorted = Object.keys(params)
    .sort()
    .map((key) => `${key}=${JSON.stringify(params[key]) ?? "null"}`)
    .join("&");

  return `${namespace}?${sorted}`;
}
