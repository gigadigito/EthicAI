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
  publicAccess?: boolean;
  onUpstreamFailure?: () => void;
  headers?: Record<string, string>;
  maxResponseBytes?: number;
  redactUpstreamErrors?: boolean;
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
  private readonly publicSemaphore: Semaphore;

  constructor(
    private readonly config: AppConfig,
    private readonly dependencies: {
      logger?: Logger;
      cache?: TtlCache;
    } = {}
  ) {
    this.semaphore = new Semaphore(config.maxConcurrentApiCalls);
    this.publicSemaphore = new Semaphore(config.publicAccess.maxConcurrent);
  }

  async getJson<T>(path: string, options: RequestOptions = {}): Promise<T> {
    const logger = this.dependencies.logger;
    const startedAt = Date.now();
    const publicRelease = options.publicAccess
      ? await this.publicSemaphore.acquire(this.config.apiAcquireTimeoutMs).catch(() => {
        options.onUpstreamFailure?.();
        throw new UpstreamServiceError("CriptoVersus API is busy. Try again shortly.");
      })
      : undefined;
    const release = await this.semaphore.acquire(this.config.apiAcquireTimeoutMs).catch(() => {
      publicRelease?.();
      options.onUpstreamFailure?.();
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
          redirect: "error",
          signal: controller.signal
        });

        if (!response.ok) {
          if (
            options.unavailableMessage &&
            (response.status === 404 || response.status === 405 || response.status === 501)
          ) {
            throw new EndpointUnavailableError(options.unavailableMessage);
          }

          const message = options.publicAccess || options.redactUpstreamErrors
            ? "CriptoVersus API returned an error."
            : await safeReadErrorMessage(response);
          logger?.log("api_error", {
            path,
            httpStatus: response.status,
            durationMs: Date.now() - startedAt
          });
          throw new HttpError(response.status, message);
        }

        return (options.maxResponseBytes === undefined
          ? await response.json()
          : await readBoundedJson(response, options.maxResponseBytes)) as T;
      } catch (error) {
        options.onUpstreamFailure?.();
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
      publicRelease?.();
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
      // hostnames. Accept absolute URLs only on the configured Web origin.
      const base = new URL(this.config.webBaseUrl);
      const url = new URL(value, base);
      return url.origin === base.origin && !url.username && !url.password ? url.toString() : "";
    } catch {
      return "";
    }
  }
}

async function readBoundedJson(response: Response, limit: number): Promise<unknown> {
  const reader = response.body?.getReader();
  if (!reader) throw new Error("Missing upstream response.");
  let bytes = 0;
  const chunks: Uint8Array[] = [];
  try {
    while (true) {
      const chunk = await reader.read();
      if (chunk.done) break;
      bytes += chunk.value.byteLength;
      if (bytes > limit) {
        await reader.cancel();
        throw new Error("Upstream response exceeds its size limit.");
      }
      chunks.push(chunk.value);
    }
    return JSON.parse(Buffer.concat(chunks, bytes).toString("utf8"));
  } finally {
    reader.releaseLock();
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
