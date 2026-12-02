/**
 * Fixed-window counter kept in memory. Sufficient for a single-container
 * deployment; documented as such in the README (no Redis in this phase).
 */
export class FixedWindowLimiter {
    limit;
    windowMs;
    now;
    entries = new Map();
    constructor(limit, windowMs, now = () => Date.now()) {
        this.limit = limit;
        this.windowMs = windowMs;
        this.now = now;
    }
    check(key) {
        const nowMs = this.now();
        this.cleanup(nowMs);
        const entry = this.entries.get(key);
        const windowStartMs = entry?.windowStartMs ?? nowMs;
        if (!entry || nowMs - windowStartMs >= this.windowMs) {
            this.entries.set(key, { windowStartMs: nowMs, count: 0 });
            return {
                allowed: true,
                limit: this.limit,
                remaining: this.limit - 1,
                retryAfterMs: 0
            };
        }
        const allowed = entry.count < this.limit;
        return {
            allowed,
            limit: this.limit,
            remaining: Math.max(0, this.limit - entry.count),
            retryAfterMs: allowed ? 0 : windowStartMs + this.windowMs - nowMs
        };
    }
    consume(key) {
        const nowMs = this.now();
        this.cleanup(nowMs);
        const entry = this.entries.get(key);
        const windowStartMs = entry?.windowStartMs ?? nowMs;
        if (!entry || nowMs - windowStartMs >= this.windowMs) {
            this.entries.set(key, { windowStartMs: nowMs, count: 1 });
            return {
                allowed: true,
                limit: this.limit,
                remaining: this.limit - 1,
                retryAfterMs: 0
            };
        }
        if (entry.count >= this.limit) {
            return {
                allowed: false,
                limit: this.limit,
                remaining: 0,
                retryAfterMs: windowStartMs + this.windowMs - nowMs
            };
        }
        entry.count += 1;
        return {
            allowed: true,
            limit: this.limit,
            remaining: this.limit - entry.count,
            retryAfterMs: 0
        };
    }
    cleanup(nowMs) {
        if (this.entries.size < 10_000) {
            return;
        }
        for (const [key, entry] of this.entries) {
            if (nowMs - entry.windowStartMs >= this.windowMs) {
                this.entries.delete(key);
            }
        }
    }
}
/**
 * Bounds the number of concurrent upstream API calls so a burst of MCP
 * requests cannot exhaust the VPS or the internal API.
 */
export class Semaphore {
    maxConcurrent;
    active = 0;
    waiters = [];
    constructor(maxConcurrent) {
        this.maxConcurrent = maxConcurrent;
    }
    get activeCount() {
        return this.active;
    }
    async acquire(timeoutMs, now = () => Date.now()) {
        const deadline = now() + timeoutMs;
        while (this.active >= this.maxConcurrent) {
            const remainingMs = deadline - now();
            if (remainingMs <= 0) {
                throw new Error("Upstream concurrency limit reached.");
            }
            await new Promise((resolve) => {
                let settled = false;
                const timer = setTimeout(() => {
                    if (!settled) {
                        settled = true;
                        this.waiters.splice(this.waiters.indexOf(resolve), 1);
                        resolve();
                    }
                }, remainingMs);
                this.waiters.push(() => {
                    if (!settled) {
                        settled = true;
                        clearTimeout(timer);
                        resolve();
                    }
                });
            });
        }
        this.active += 1;
        let released = false;
        return () => {
            if (released) {
                return;
            }
            released = true;
            this.active -= 1;
            const next = this.waiters.shift();
            next?.();
        };
    }
}
