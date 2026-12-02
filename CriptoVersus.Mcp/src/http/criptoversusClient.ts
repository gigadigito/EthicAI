import type { AppConfig } from "../config.js";
import type { TtlCache } from "../http/ttlCache.js";
import type { Logger } from "../utils/logger.js";
import { Semaphore } from "../utils/rateLimit.js";
import {
  EndpointUnavailableError,
  HttpError,
  UpstreamServiceError
} from "../utils/errors.js";

type RequestOptions = {
  unavailableMessage?: string;
  headers?: Record<string, string>;
};

type CacheOptions = {
  /** Normalized cache key (see ttlCache.normalizeCacheKey). */
  key: string;
  ttlMs: number;
  /** Optional resolver for a longer TTL once the payload is known (e.g. finished matches). */
  resolveTtl?: (value: unknown) => number;
};

export type CachedFetchResult<T> = {
  value: T;
  cachedAt: string;
  cacheHit: boolean;
};

export class CriptoVersusClient {
  private readonly semaphore: Semaphore;

  constructor(
    private readonly config: AppConfig,
    private readonly dependencies: {
      logger?: Logger;
      cache?: TtlCache;
    } = {}
  ) {
    this.semaphore = new Semaphore(config.maxConcurrentApiCalls);
  }

  async getJson<T>(path: string, options: RequestOptions = {}): Promise<T> {
    const logger = this.dependencies.logger;
    const startedAt = Date.now();
    const release = await this.semaphore.acquire(this.config.apiAcquireTimeoutMs).catch(() => {
      throw new UpstreamServiceError("CriptoVersus API is busy. Try again shortly.");
    });

    try {
      const url = new URL(path, `${this.config.apiBaseUrl}/`);
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), this.config.requestTimeoutMs);

      try {
        const response = await fetch(url, {
          method: "GET",
          headers: {
            accept: "application/json",
            ...options.headers
          },
          signal: controller.signal
        });

        if (!response.ok) {
          if (
            options.unavailableMessage &&
            (response.status === 404 || response.status === 405 || response.status === 501)
          ) {
            throw new EndpointUnavailableError(options.unavailableMessage);
          }

          const message = await safeReadErrorMessage(response);
          logger?.log("api_error", {
            path,
            httpStatus: response.status,
            durationMs: Date.now() - startedAt
          });
          throw new HttpError(response.status, message);
        }

        return (await response.json()) as T;
      } catch (error) {
        if (error instanceof EndpointUnavailableError || error instanceof HttpError) {
          throw error;
        }

        if (error instanceof Error && error.name === "AbortError") {
          logger?.log("api_timeout", { path, durationMs: Date.now() - startedAt });
          throw new UpstreamServiceError("CriptoVersus API request timed out.");
        }

        logger?.log("api_error", { path, durationMs: Date.now() - startedAt });
        throw new UpstreamServiceError("Unable to reach the CriptoVersus API.");
      } finally {
        clearTimeout(timeout);
      }
    } finally {
      release();
    }
  }

  /**
   * Cache-aware variant. Auth is never bypassed by the cache: callers must
   * enforce authentication and quota before reaching this method. Errors are
   * never cached.
   */
  async getJsonCached<T>(
    path: string,
    cacheOptions: CacheOptions,
    options: RequestOptions = {}
  ): Promise<CachedFetchResult<T>> {
    const cache = this.dependencies.cache;

    if (!cache) {
      const value = await this.getJson<T>(path, options);
      return { value, cachedAt: new Date().toISOString(), cacheHit: false };
    }

    const result = await cache.getOrFetch<T>(
      cacheOptions.key,
      cacheOptions.ttlMs,
      () => this.getJson<T>(path, options),
      cacheOptions.resolveTtl as ((value: T) => number) | undefined
    );

    this.dependencies.logger?.log(result.cacheHit ? "cache_hit" : "cache_miss", {
      path,
      cacheKey: cacheOptions.key
    });

    return result;
  }

  toPublicUrl(value: string | null | undefined): string {
    if (!value) {
      return "";
    }

    try {
      // Resolve relative paths against the public web origin (never the
      // internal API origin) so browser-visible URLs never leak internal
      // hostnames. Absolute URLs pass through unchanged.
      return new URL(value, `${this.config.webBaseUrl}/`).toString();
    } catch {
      return value;
    }
  }
}

async function safeReadErrorMessage(response: Response): Promise<string> {
  try {
    const contentType = response.headers.get("content-type") ?? "";

    if (contentType.includes("application/json")) {
      const payload = (await response.json()) as Record<string, unknown>;
      const message =
        typeof payload.message === "string"
          ? payload.message
          : typeof payload.error === "string"
            ? payload.error
            : undefined;

      if (message) {
        return message;
      }
    }

    const text = await response.text();
    return text.trim() || `CriptoVersus API returned HTTP ${response.status}.`;
  } catch {
    return `CriptoVersus API returned HTTP ${response.status}.`;
  }
}
