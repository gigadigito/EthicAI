/**
 * Small in-memory TTL cache with bounded size and single-flight fetches.
 * Keys must be normalized by the caller (tool name + sorted parameters).
 * Sensitive data and authentication failures must never be cached.
 */
export class TtlCache {
    maxEntries;
    now;
    entries = new Map();
    inFlight = new Map();
    constructor(maxEntries, now = () => Date.now()) {
        this.maxEntries = maxEntries;
        this.now = now;
    }
    get size() {
        return this.entries.size;
    }
    get(key) {
        const entry = this.entries.get(key);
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
    set(key, value, ttlMs) {
        const nowMs = this.now();
        if (!this.entries.has(key) && this.entries.size >= this.maxEntries) {
            const oldest = this.entries.keys().next();
            if (!oldest.done) {
                this.entries.delete(oldest.value);
            }
        }
        const entry = {
            value,
            cachedAtMs: nowMs,
            expiresAtMs: nowMs + ttlMs
        };
        this.entries.set(key, entry);
        return entry;
    }
    /**
     * Returns a cached value when available; otherwise runs `fetchValue`.
     * Concurrent misses for the same key share a single fetch (stampede guard).
     * `resolveTtl` allows longer TTLs once the response reveals the data is final.
     */
    async getOrFetch(key, ttlMs, fetchValue, resolveTtl) {
        const cached = this.get(key);
        if (cached) {
            return { value: cached.value, cachedAt: cached.cachedAt, cacheHit: true };
        }
        const pending = this.inFlight.get(key);
        if (pending) {
            const value = await pending;
            const entry = this.get(key);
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
        this.inFlight.set(key, fetchPromise);
        try {
            const value = await fetchPromise;
            return {
                value,
                cachedAt: new Date(this.now()).toISOString(),
                cacheHit: false
            };
        }
        finally {
            this.inFlight.delete(key);
        }
    }
    clear() {
        this.entries.clear();
        this.inFlight.clear();
    }
}
export function normalizeCacheKey(namespace, params) {
    const sorted = Object.keys(params)
        .sort()
        .map((key) => `${key}=${JSON.stringify(params[key]) ?? "null"}`)
        .join("&");
    return `${namespace}?${sorted}`;
}
