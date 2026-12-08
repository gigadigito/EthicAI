import { z } from "zod";

import { ConfigurationError } from "./utils/errors.js";

const envSchema = z.object({
  CRIPTO_VERSUS_API_BASE_URL: z.string().url(),
  CRIPTO_VERSUS_WEB_BASE_URL: z.string().url().default("https://www.criptoversus.com"),
  MCP_SERVER_NAME: z.string().min(1).default("criptoversus-mcp"),
  MCP_SERVER_VERSION: z.string().min(1).default("0.1.0"),
  MCP_AUTH_TOKEN: z.string().default(""),
  MCP_TOKEN_DB_PATH: z.string().min(1).default("/data/criptoversus-mcp.sqlite"),
  MCP_PUBLIC_BASE_URL: z.string().url().default("https://mcp.criptoversus.com"),
  MCP_PUBLIC_ENABLED: z.enum(["true", "false"]).default("false"),
  MCP_COMMERCIAL_PILOT_PORTAL_ENABLED: z.enum(["true", "false"]).default("false"),
  MCP_FUTURES_MULTIVERSE_ENABLED: z.enum(["true", "false"]).default("false"),
  MCP_FUTURES_MULTIVERSE_INTERNAL_KEY: z.string().trim().default(""),
  MCP_FUTURES_MULTIVERSE_STALE_AFTER_SECONDS: z.coerce.number().int().positive().default(180),
  MCP_WHALE_OCEAN_ENABLED: z.enum(["true", "false"]).default("false"),
  MCP_WHALE_OCEAN_INTERNAL_KEY: z.string().trim().default(""),
  MCP_ARENA_PRESSURE_ENABLED: z.enum(["true", "false"]).default("false"),
  MCP_ARENA_PRESSURE_INTERNAL_KEY: z.string().trim().default(""),
  MCP_CANDLE_BATTLE_ENABLED: z.enum(["true", "false"]).default("false"),
  MCP_CANDLE_BATTLE_INTERNAL_KEY: z.string().trim().default(""),
  MCP_PUBLIC_DAILY_LIMIT: z.coerce.number().int().positive().default(20),
  MCP_PUBLIC_TOOL_RATE_LIMIT_PER_MINUTE: z.coerce.number().int().positive().default(6),
  MCP_PUBLIC_REQUEST_RATE_LIMIT_PER_MINUTE: z.coerce.number().int().positive().default(30),
  MCP_PUBLIC_GLOBAL_DAILY_LIMIT: z.coerce.number().int().positive().default(300),
  MCP_PUBLIC_MAX_CONCURRENT_API_REQUESTS: z.coerce.number().int().positive().default(2),
  MCP_PUBLIC_MAX_RESULTS: z.coerce.number().int().min(1).max(50).default(10),
  MCP_PUBLIC_ORIGIN_HMAC_SECRET: z.string().default(""),
  MCP_TOKEN_PREFIX: z.string().min(1).default("cv_mcp_"),
  MCP_TOKEN_DEFAULT_DAILY_LIMIT: z.coerce.number().int().positive().default(1000),
  MCP_ADMIN_DAILY_LIMIT: z.coerce.number().int().positive().default(10000),
  MCP_API_TIMEOUT_MS: z.coerce.number().int().positive().default(10_000),
  MCP_API_ACQUIRE_TIMEOUT_MS: z.coerce.number().int().positive().default(5_000),
  MCP_MAX_CONCURRENT_API_CALLS: z.coerce.number().int().positive().default(8),
  MCP_TRUST_PROXY_HOPS: z.coerce.number().int().min(0).max(5).default(0),
  MCP_RATE_LIMIT_WINDOW_MS: z.coerce.number().int().positive().default(60_000),
  MCP_RATE_LIMIT_MCP_PER_IP: z.coerce.number().int().positive().default(60),
  MCP_RATE_LIMIT_MCP_PER_TOKEN: z.coerce.number().int().positive().default(120),
  MCP_RATE_LIMIT_AUTH_PER_IP: z.coerce.number().int().positive().default(20),
  MCP_RATE_LIMIT_TOKENS_PER_IP: z.coerce.number().int().positive().default(30),
  MCP_RATE_LIMIT_GLOBAL: z.coerce.number().int().positive().default(600),
  MCP_CACHE_MAX_ENTRIES: z.coerce.number().int().positive().default(200),
  MCP_CACHE_TTL_LIVE_MATCHES_MS: z.coerce.number().int().nonnegative().default(15_000),
  MCP_CACHE_TTL_HOT_MATCHES_MS: z.coerce.number().int().nonnegative().default(30_000),
  MCP_CACHE_TTL_MATCH_STATS_MS: z.coerce.number().int().nonnegative().default(15_000),
  MCP_CACHE_TTL_MATCH_STATS_FINAL_MS: z.coerce.number().int().nonnegative().default(300_000),
  MCP_CACHE_TTL_RANKINGS_MS: z.coerce.number().int().nonnegative().default(60_000),
  MCP_AUDIT_RETENTION_DAYS: z.coerce.number().int().positive().default(30),
  MCP_AUDIT_CLEANUP_INTERVAL_MS: z.coerce.number().int().positive().default(3_600_000),
  MCP_AUDIT_MAX_ROWS: z.coerce.number().int().positive().default(200_000),
  PORT: z.coerce.number().int().positive().default(8787),
  NODE_ENV: z.enum(["development", "test", "production"]).default("production")
});

export function readGa4MeasurementId(env: NodeJS.ProcessEnv): string | undefined {
  const measurementId = env.MCP_GA4_MEASUREMENT_ID?.trim();
  return measurementId && /^G-[A-Z0-9]+$/.test(measurementId) ? measurementId : undefined;
}

export type AppConfig = {
  portalAnalyticsId?: string;
  commercialPilotPortalEnabled: boolean;
  apiBaseUrl: string;
  webBaseUrl: string;
  serverName: string;
  serverVersion: string;
  authToken: string;
  tokenDbPath: string;
  publicBaseUrl: string;
  multiverse: { enabled: boolean; internalKey: string; staleAfterSeconds: number };
  whaleOcean: { enabled: boolean; internalKey: string };
  arenaPressure: { enabled: boolean; internalKey: string };
  candleBattle: { enabled: boolean; internalKey: string };
  tokenPrefix: string;
  tokenDefaultDailyLimit: number;
  adminDailyLimit: number;
  publicAccess: {
    enabled: boolean;
    dailyLimit: number;
    toolRate: number;
    requestRate: number;
    globalDailyLimit: number;
    maxConcurrent: number;
    maxResults: number;
    originSecret: string;
  };
  apiTimeoutMs: number;
  apiAcquireTimeoutMs: number;
  maxConcurrentApiCalls: number;
  trustProxyHops: number;
  rateLimit: {
    windowMs: number;
    mcpPerIp: number;
    mcpPerToken: number;
    authPerIp: number;
    tokensPerIp: number;
    global: number;
  };
  cache: {
    maxEntries: number;
    liveMatchesTtlMs: number;
    hotMatchesTtlMs: number;
    matchStatsTtlMs: number;
    matchStatsFinalTtlMs: number;
    rankingsTtlMs: number;
  };
  audit: {
    retentionDays: number;
    cleanupIntervalMs: number;
    maxRows: number;
  };
  port: number;
  nodeEnv: "development" | "test" | "production";
  isOpenMode: boolean;
  publicOrigin: string;
  requestTimeoutMs: number;
};

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const parsed = envSchema.safeParse(env);

  if (!parsed.success) {
    throw new ConfigurationError("Invalid environment configuration.");
  }

  const values = parsed.data;
  const authToken = values.MCP_AUTH_TOKEN.trim();
  const isOpenMode = authToken.length === 0 && values.NODE_ENV !== "production";
  if (values.MCP_CANDLE_BATTLE_ENABLED === "true" && (!values.MCP_CANDLE_BATTLE_INTERNAL_KEY ||
      [authToken, values.MCP_ARENA_PRESSURE_INTERNAL_KEY, values.MCP_WHALE_OCEAN_INTERNAL_KEY,
        values.MCP_FUTURES_MULTIVERSE_INTERNAL_KEY].includes(values.MCP_CANDLE_BATTLE_INTERNAL_KEY))) {
    throw new ConfigurationError("Candle Battle requires a dedicated internal API credential.");
  }
  if (values.MCP_ARENA_PRESSURE_ENABLED === "true" && (!values.MCP_ARENA_PRESSURE_INTERNAL_KEY ||
      [values.MCP_WHALE_OCEAN_INTERNAL_KEY, values.MCP_FUTURES_MULTIVERSE_INTERNAL_KEY]
        .includes(values.MCP_ARENA_PRESSURE_INTERNAL_KEY))) {
    throw new ConfigurationError("Arena Pressure requires a dedicated internal API credential.");
  }
  if (values.MCP_FUTURES_MULTIVERSE_ENABLED === "true" && !values.MCP_FUTURES_MULTIVERSE_INTERNAL_KEY) {
    throw new ConfigurationError("Futures Multiverse requires an internal API credential.");
  }
  if (values.MCP_WHALE_OCEAN_ENABLED === "true" && (!values.MCP_WHALE_OCEAN_INTERNAL_KEY ||
      values.MCP_WHALE_OCEAN_INTERNAL_KEY === values.MCP_FUTURES_MULTIVERSE_INTERNAL_KEY)) {
    throw new ConfigurationError("Whale Ocean requires a dedicated internal API credential.");
  }

  if (values.MCP_PUBLIC_ENABLED === "true" && values.MCP_TRUST_PROXY_HOPS > 0 &&
      values.MCP_PUBLIC_ORIGIN_HMAC_SECRET.length < 32) {
    throw new ConfigurationError("Trusted public origins require an HMAC secret of at least 32 characters.");
  }

  return {
    commercialPilotPortalEnabled: values.MCP_COMMERCIAL_PILOT_PORTAL_ENABLED === "true",
    portalAnalyticsId: env.MCP_GA4_PORTAL_ENABLED?.trim().toLowerCase() === "true"
      ? readGa4MeasurementId(env)
      : undefined,
    publicAccess: {
      enabled: values.MCP_PUBLIC_ENABLED === "true",
      dailyLimit: values.MCP_PUBLIC_DAILY_LIMIT,
      toolRate: values.MCP_PUBLIC_TOOL_RATE_LIMIT_PER_MINUTE,
      requestRate: values.MCP_PUBLIC_REQUEST_RATE_LIMIT_PER_MINUTE,
      globalDailyLimit: values.MCP_PUBLIC_GLOBAL_DAILY_LIMIT,
      maxConcurrent: values.MCP_PUBLIC_MAX_CONCURRENT_API_REQUESTS,
      maxResults: values.MCP_PUBLIC_MAX_RESULTS,
      originSecret: values.MCP_PUBLIC_ORIGIN_HMAC_SECRET
    },
    apiBaseUrl: values.CRIPTO_VERSUS_API_BASE_URL.replace(/\/+$/, ""),
    webBaseUrl: values.CRIPTO_VERSUS_WEB_BASE_URL.replace(/\/+$/, ""),
    serverName: values.MCP_SERVER_NAME,
    serverVersion: values.MCP_SERVER_VERSION,
    authToken,
    candleBattle: {
      enabled: values.MCP_CANDLE_BATTLE_ENABLED === "true",
      internalKey: values.MCP_CANDLE_BATTLE_INTERNAL_KEY
    },
    arenaPressure: {
      enabled: values.MCP_ARENA_PRESSURE_ENABLED === "true",
      internalKey: values.MCP_ARENA_PRESSURE_INTERNAL_KEY
    },
    whaleOcean: {
      enabled: values.MCP_WHALE_OCEAN_ENABLED === "true",
      internalKey: values.MCP_WHALE_OCEAN_INTERNAL_KEY
    },
    multiverse: {
      enabled: values.MCP_FUTURES_MULTIVERSE_ENABLED === "true",
      internalKey: values.MCP_FUTURES_MULTIVERSE_INTERNAL_KEY,
      staleAfterSeconds: values.MCP_FUTURES_MULTIVERSE_STALE_AFTER_SECONDS
    },
    tokenDbPath: values.MCP_TOKEN_DB_PATH,
    publicBaseUrl: values.MCP_PUBLIC_BASE_URL.replace(/\/+$/, ""),
    tokenPrefix: values.MCP_TOKEN_PREFIX,
    tokenDefaultDailyLimit: values.MCP_TOKEN_DEFAULT_DAILY_LIMIT,
    adminDailyLimit: values.MCP_ADMIN_DAILY_LIMIT,
    apiTimeoutMs: values.MCP_API_TIMEOUT_MS,
    apiAcquireTimeoutMs: values.MCP_API_ACQUIRE_TIMEOUT_MS,
    maxConcurrentApiCalls: values.MCP_MAX_CONCURRENT_API_CALLS,
    trustProxyHops: values.MCP_TRUST_PROXY_HOPS,
    rateLimit: {
      windowMs: values.MCP_RATE_LIMIT_WINDOW_MS,
      mcpPerIp: values.MCP_RATE_LIMIT_MCP_PER_IP,
      mcpPerToken: values.MCP_RATE_LIMIT_MCP_PER_TOKEN,
      authPerIp: values.MCP_RATE_LIMIT_AUTH_PER_IP,
      tokensPerIp: values.MCP_RATE_LIMIT_TOKENS_PER_IP,
      global: values.MCP_RATE_LIMIT_GLOBAL
    },
    cache: {
      maxEntries: values.MCP_CACHE_MAX_ENTRIES,
      liveMatchesTtlMs: values.MCP_CACHE_TTL_LIVE_MATCHES_MS,
      hotMatchesTtlMs: values.MCP_CACHE_TTL_HOT_MATCHES_MS,
      matchStatsTtlMs: values.MCP_CACHE_TTL_MATCH_STATS_MS,
      matchStatsFinalTtlMs: values.MCP_CACHE_TTL_MATCH_STATS_FINAL_MS,
      rankingsTtlMs: values.MCP_CACHE_TTL_RANKINGS_MS
    },
    audit: {
      retentionDays: values.MCP_AUDIT_RETENTION_DAYS,
      cleanupIntervalMs: values.MCP_AUDIT_CLEANUP_INTERVAL_MS,
      maxRows: values.MCP_AUDIT_MAX_ROWS
    },
    port: values.PORT,
    nodeEnv: values.NODE_ENV,
    isOpenMode,
    publicOrigin: new URL(values.MCP_PUBLIC_BASE_URL).origin,
    requestTimeoutMs: values.MCP_API_TIMEOUT_MS
  };
}
