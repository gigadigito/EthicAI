import crypto from "node:crypto";
import express, {
  type Express,
  type NextFunction,
  type Request,
  type Response
} from "express";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";

import { type Auditor } from "./audit/audit.js";
import { classifyClient } from "./audit/botClassifier.js";
import { createMcpAuthMiddleware } from "./auth/tokenAuth.js";
import type { AppConfig } from "./config.js";
import type { DatabaseStore } from "./db/database.js";
import { CriptoVersusClient } from "./http/criptoversusClient.js";
import { TtlCache } from "./http/ttlCache.js";
import { createMcpServer, KNOWN_TOOL_NAMES } from "./mcp/serverFactory.js";
import type { RequestScope, ToolContext } from "./mcp/toolContext.js";
import { registerAuthRoutes } from "./routes/authRoutes.js";
import { registerTokenRoutes } from "./routes/tokenRoutes.js";
import { registerWebRoutes } from "./routes/webRoutes.js";
import type { Logger } from "./utils/logger.js";
import { sanitizeText, sanitizeUserAgent } from "./utils/logger.js";
import { FixedWindowLimiter, type RateLimitDecision } from "./utils/rateLimit.js";
import {
  getPublicErrorMessage,
  getRetryAfterSeconds,
  getStatusCode,
  QuotaExceededError
} from "./utils/errors.js";

export type AppDependencies = {
  config: AppConfig;
  store: DatabaseStore;
  logger: Logger;
  auditor: Auditor;
  cache: TtlCache;
  client: CriptoVersusClient;
  now?: () => Date;
};

type McpRequestLocals = {
  requestId?: string;
};

const REQUEST_ID_PATTERN = /^[A-Za-z0-9-]{8,64}$/;

function resolveRequestId(req: Request): string {
  const incoming = req.header("x-request-id");
  if (incoming && REQUEST_ID_PATTERN.test(incoming)) {
    return incoming;
  }

  return crypto.randomUUID();
}

/**
 * Resolves the caller IP without trusting forwarding headers by default.
 * Only when MCP_TRUST_PROXY_HOPS > 0 the Nth-from-the-right X-Forwarded-For
 * entry is used, which requires the proxy chain (Cloudflare -> Nginx Proxy
 * Manager) to be verified in production. The container publishes no host
 * port (docker-compose `expose` only), so external clients cannot reach the
 * process directly and cannot spoof the chain. Anything that does not look
 * like an IP address falls back to the socket address (fail closed).
 * Rate limiting is always temporary (429 with Retry-After); shared Cloudflare
 * addresses are never blocked.
 */
export function resolveClientIp(req: Request, trustProxyHops: number): string {
  if (trustProxyHops > 0) {
    const forwarded = req.header("x-forwarded-for");
    if (forwarded) {
      const parts = forwarded
        .split(",")
        .map((part) => part.trim())
        .filter(Boolean);
      const index = parts.length - trustProxyHops;
      const candidate = index >= 0 ? parts[index] : undefined;
      if (candidate && IP_ADDRESS_PATTERN.test(candidate)) {
        return candidate;
      }
    }
  }

  return req.socket.remoteAddress ?? "unknown";
}

const IP_ADDRESS_PATTERN = /^[0-9a-fA-F:.]{3,45}$/;

/**
 * Truncated SHA-256 of the resolved client IP for audit correlation (proxy
 * chain verification and abuse analysis). The raw address is never stored.
 */
export function ipHashOf(ip: string): string {
  return crypto.createHash("sha256").update(ip).digest("hex").slice(0, 12);
}

function secondsUntilNextUtcMidnight(now: Date): number {
  const nextMidnightMs = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1);
  return Math.max(1, Math.ceil((nextMidnightMs - now.getTime()) / 1000));
}

function sendRateLimited(res: Response, decision: RateLimitDecision, message: string): void {
  res.setHeader("Retry-After", String(Math.max(1, Math.ceil(decision.retryAfterMs / 1000))));
  res.setHeader("X-RateLimit-Limit", String(decision.limit));
  res.setHeader("X-RateLimit-Remaining", String(decision.remaining));
  res.status(429).json({ error: message });
}

export function createApp(deps: AppDependencies): Express {
  const { config, store, logger, auditor, cache, client } = deps;
  const now = deps.now ?? (() => new Date());
  const app = express();

  app.disable("x-powered-by");
  app.use(
    express.json({
      limit: "1mb"
    })
  );

  app.use((req: Request, res: Response, next: NextFunction) => {
    const requestId = resolveRequestId(req);
    (res.locals as McpRequestLocals).requestId = requestId;
    res.setHeader("X-Request-Id", requestId);
    next();
  });

  registerWebRoutes(app);

  app.get("/health", (_req, res) => {
    res.json({
      status: "ok",
      name: config.serverName,
      version: config.serverVersion
    });
  });

  const windowMs = config.rateLimit.windowMs;
  const authIpLimiter = new FixedWindowLimiter(config.rateLimit.authPerIp, windowMs, () => now().getTime());
  const tokensIpLimiter = new FixedWindowLimiter(config.rateLimit.tokensPerIp, windowMs, () => now().getTime());
  const mcpGlobalLimiter = new FixedWindowLimiter(config.rateLimit.global, windowMs, () => now().getTime());
  const mcpIpLimiter = new FixedWindowLimiter(config.rateLimit.mcpPerIp, windowMs, () => now().getTime());
  const mcpTokenLimiter = new FixedWindowLimiter(config.rateLimit.mcpPerToken, windowMs, () => now().getTime());

  const ipRateLimited = (
    limiter: FixedWindowLimiter,
    event: string,
    endpoint: string
  ) => (req: Request, res: Response, next: NextFunction): void => {
    const requestId = (res.locals as McpRequestLocals).requestId ?? "unknown";
    const ip = resolveClientIp(req, config.trustProxyHops);
    const decision = limiter.consume(`ip:${ip}`);

    if (!decision.allowed) {
      auditor.record({
        ts: now().toISOString(),
        requestId,
        event,
        httpMethod: req.method,
        endpoint,
        authKind: res.locals.authKind,
        credentialId: res.locals.credentialId,
        uaCategory: classifyClient({ userAgent: req.header("user-agent") }).category,
        uaDeclared: sanitizeUserAgent(req.header("user-agent")),
        httpStatus: 429
      });
      sendRateLimited(res, decision, "Too many requests. Retry later.");
      return;
    }

    next();
  };

  app.use("/auth", ipRateLimited(authIpLimiter, "rate_limited", "/auth"));
  app.use("/tokens", ipRateLimited(tokensIpLimiter, "rate_limited", "/tokens"));

  registerAuthRoutes(app, { config, store, auditor, now });
  registerTokenRoutes(app, { config, store, auditor, now });

  // Pre-authentication flood wall for POST /mcp: global volume first, then
  // JSON-RPC batch rejection, then a per-origin budget for credential-less
  // traffic. Requests carrying a credential are limited per credential after
  // authentication (and failed credentials are counted in the error handler),
  // so legitimate users behind a shared proxy never consume the anonymous
  // origin budget of their neighbours.
  const mcpPreAuthLimiter = (req: Request, res: Response, next: NextFunction): void => {
    const requestId = (res.locals as McpRequestLocals).requestId ?? "unknown";
    const ip = resolveClientIp(req, config.trustProxyHops);
    const ipHash = ipHashOf(ip);
    const uaCategory = classifyClient({ userAgent: req.header("user-agent") }).category;

    const globalDecision = mcpGlobalLimiter.consume("global");
    if (!globalDecision.allowed) {
      auditor.record({
        ts: now().toISOString(),
        requestId,
        event: "rate_limited",
        httpMethod: req.method,
        endpoint: "/mcp",
        uaCategory,
        ipHash,
        httpStatus: 429
      });
      sendRateLimited(res, globalDecision, "Global request limit reached. Retry later.");
      return;
    }

    // JSON-RPC batching is not part of the current MCP specification and
    // would bypass per-call quota accounting; reject it explicitly.
    if (Array.isArray(req.body)) {
      auditor.record({
        ts: now().toISOString(),
        requestId,
        event: "request_rejected",
        httpMethod: req.method,
        endpoint: "/mcp",
        uaCategory,
        ipHash,
        httpStatus: 400,
        errorCode: "batch_not_supported"
      });
      res.status(400).json({ error: "JSON-RPC batch requests are not supported." });
      return;
    }

    if (!req.header("authorization")) {
      const ipDecision = mcpIpLimiter.consume(`ip:${ip}`);
      if (!ipDecision.allowed) {
        auditor.record({
          ts: now().toISOString(),
          requestId,
          event: "rate_limited",
          httpMethod: req.method,
          endpoint: "/mcp",
          uaCategory,
          ipHash,
          httpStatus: 429
        });
        sendRateLimited(res, ipDecision, "Per-origin request limit reached. Retry later.");
        return;
      }
    }

    next();
  };

  app.post(
    "/mcp",
    mcpPreAuthLimiter,
    createMcpAuthMiddleware(config, store),
    async (req: Request, res: Response, next: NextFunction) => {
      const requestId = (res.locals as McpRequestLocals).requestId ?? "unknown";
      const startedAtMs = Date.now();
      const usageDate = now().toISOString().slice(0, 10);

      const authKind = res.locals.authKind ?? "unknown";
      const credentialId = res.locals.credentialId ?? "unknown";

      const body = (req.body ?? {}) as {
        method?: unknown;
        params?: {
          name?: unknown;
          clientInfo?: { name?: unknown; version?: unknown };
          _meta?: Record<string, unknown>;
        };
      };

      const jsonrpcMethod = typeof body.method === "string" ? sanitizeText(body.method, 64) : "";
      const toolName =
        jsonrpcMethod === "tools/call" && typeof body.params?.name === "string"
          ? sanitizeText(body.params.name, 80)
          : undefined;

      // The transport is stateless: client info is captured only when the
      // current request carries it (initialize params or _meta hints).
      const metaClientInfo = body.params?._meta?.["io.modelcontextprotocol/clientInfo"] as
        | { name?: unknown; version?: unknown }
        | undefined;
      const clientInfo = body.params?.clientInfo ?? metaClientInfo;
      const clientName = typeof clientInfo?.name === "string" ? sanitizeText(clientInfo.name, 80) : undefined;
      const clientVersion =
        typeof clientInfo?.version === "string" ? sanitizeText(clientInfo.version, 40) : undefined;

      const classification = classifyClient({
        userAgent: req.header("user-agent"),
        clientName,
        clientVersion,
        authKind
      });

      const scope: RequestScope = {
        requestId,
        credentialId,
        authKind,
        classification,
        clientName,
        clientVersion,
        toolOutcomeRecorded: false
      };

      auditor.record({
        ts: now().toISOString(),
        requestId,
        event: "mcp_request_received",
        httpMethod: req.method,
        endpoint: "/mcp",
        jsonrpcMethod,
        toolName,
        authKind,
        credentialId,
        clientName,
        clientVersion,
        uaCategory: classification.category,
        uaDeclared: classification.declaredIdentity,
        ipHash: ipHashOf(resolveClientIp(req, config.trustProxyHops))
      });

      auditor.record({
        ts: now().toISOString(),
        requestId,
        event: "auth_accepted",
        httpMethod: req.method,
        endpoint: "/mcp",
        authKind,
        credentialId,
        uaCategory: classification.category
      });

      if (jsonrpcMethod === "initialize") {
        auditor.record({
          ts: now().toISOString(),
          requestId,
          event: "mcp_initialize",
          jsonrpcMethod,
          authKind,
          credentialId,
          clientName,
          clientVersion,
          uaCategory: classification.category,
          uaDeclared: classification.declaredIdentity
        });
      }

      if (jsonrpcMethod === "tools/list") {
        auditor.record({
          ts: now().toISOString(),
          requestId,
          event: "mcp_tools_list",
          jsonrpcMethod,
          authKind,
          credentialId,
          clientName,
          clientVersion,
          uaCategory: classification.category
        });
      }

      const recordRejected = (): void => {
        store.recordProtocolRequest({ credentialId, usageDate, rejected: true });
      };

      // Rate limiting for authenticated requests: per credential. Anonymous
      // and invalid-credential traffic is bounded by the pre-auth origin
      // budget (and, for failed credentials, by the error handler).
      if (credentialId !== "anonymous") {
        const tokenDecision = mcpTokenLimiter.consume(`cred:${credentialId}`);
        if (!tokenDecision.allowed) {
          recordRejected();
          auditor.record({
            ts: now().toISOString(),
            requestId,
            event: "rate_limited",
            endpoint: "/mcp",
            authKind,
            credentialId,
            uaCategory: classification.category,
            httpStatus: 429
          });
          sendRateLimited(res, tokenDecision, "Per-credential request limit reached. Retry later.");
          return;
        }
      }

      // Daily tool quota: consumed only by tool calls that are effectively
      // admitted for execution. Protocol operations (initialize, tools/list,
      // ping, unknown tools) never consume the tool quota but stay rate
      // limited and audited. Admin credentials follow MCP_ADMIN_DAILY_LIMIT
      // (explicit finite policy, documented in README).
      let quotaConsumedForTool = false;
      if (toolName && KNOWN_TOOL_NAMES.has(toolName)) {
        const dailyLimit =
          res.locals.dailyLimit ??
          (credentialId === "admin" ? config.adminDailyLimit : config.tokenDefaultDailyLimit);

        const quota = store.tryConsumeToolQuota({
          credentialId,
          usageDate,
          dailyLimit
        });

        if (!quota.consumed) {
          recordRejected();
          auditor.record({
            ts: now().toISOString(),
            requestId,
            event: "quota_exceeded",
            jsonrpcMethod,
            toolName,
            authKind,
            credentialId,
            uaCategory: classification.category,
            httpStatus: 429
          });

          const retryAfterSeconds = secondsUntilNextUtcMidnight(now());
          res.setHeader("Retry-After", String(retryAfterSeconds));
          res.status(429).json({
            error: `Daily tool quota exceeded (${quota.used}/${quota.limit} tool calls today, UTC). Retry after the daily reset.`
          });
          return;
        }

        quotaConsumedForTool = true;
      } else if (jsonrpcMethod) {
        store.recordProtocolRequest({ credentialId, usageDate });
      }

      const ctx: ToolContext = {
        config,
        client,
        cache,
        store,
        logger,
        auditor,
        now,
        scope
      };

      const transport = new StreamableHTTPServerTransport({
        sessionIdGenerator: undefined,
        enableJsonResponse: true
      });

      try {
        const server = createMcpServer(ctx);
        await server.connect(transport);

        res.on("close", () => {
          void transport.close();
        });

        res.on("finish", () => {
          const durationMs = Date.now() - startedAtMs;

          // A tool call admitted for execution whose handler never ran
          // (protocol-level rejection after quota consumption) is recorded as
          // a failed execution so that calls == success + fail stays true.
          if (quotaConsumedForTool && !scope.toolOutcomeRecorded && toolName) {
            store.recordToolOutcome({
              credentialId,
              usageDate,
              success: false,
              durationMs
            });
            auditor.record({
              ts: now().toISOString(),
              requestId,
              event: "tool_execution_failed",
              jsonrpcMethod,
              toolName,
              authKind,
              credentialId,
              uaCategory: classification.category,
              mcpResult: "not_executed",
              durationMs
            });
          }

          auditor.record({
            ts: now().toISOString(),
            requestId,
            event: "mcp_request_completed",
            httpMethod: req.method,
            endpoint: "/mcp",
            jsonrpcMethod,
            toolName,
            authKind,
            credentialId,
            clientName,
            clientVersion,
            uaCategory: classification.category,
            httpStatus: res.statusCode,
            mcpResult: res.statusCode < 400 ? "ok" : "error",
            durationMs
          });
        });

        await transport.handleRequest(req, res, req.body);
      } catch (error) {
        next(error);
      }
    }
  );

  app.use((req, res) => {
    res.status(404).json({
      error: `Route ${req.method} ${req.path} was not found.`
    });
  });

  app.use((error: unknown, req: Request, res: Response, _next: NextFunction) => {
    const requestId = (res.locals as McpRequestLocals).requestId ?? "unknown";
    const statusCode = getErrorStatusCode(error);
    const message = getPublicErrorMessage(error);
    const retryAfterSeconds = getRetryAfterSeconds(error);
    const isQuota = error instanceof QuotaExceededError;
    const ipHash = ipHashOf(resolveClientIp(req, config.trustProxyHops));

    // Failed credential attempts on /mcp count against the per-origin budget
    // so invalid-token floods cannot bypass rate limiting. Credential-less
    // requests were already counted by the pre-auth limiter; valid
    // credentials are bounded per credential.
    if (
      statusCode === 401 &&
      req.path === "/mcp" &&
      req.header("authorization") !== undefined
    ) {
      const ip = resolveClientIp(req, config.trustProxyHops);
      const decision = mcpIpLimiter.consume(`ip:${ip}`);
      if (!decision.allowed) {
        auditor.record({
          ts: now().toISOString(),
          requestId,
          event: "rate_limited",
          httpMethod: req.method,
          endpoint: "/mcp",
          uaCategory: classifyClient({ userAgent: req.header("user-agent") }).category,
          ipHash,
          httpStatus: 429,
          errorCode: "invalid_credential_flood"
        });
        sendRateLimited(
          res,
          decision,
          "Too many failed authentication attempts. Retry later."
        );
        return;
      }
    }

    const event =
      statusCode === 401
        ? "auth_failure"
        : statusCode === 429
          ? isQuota
            ? "quota_exceeded"
            : "rate_limited"
          : statusCode >= 500
            ? "request_error"
            : "request_rejected";

    auditor.record({
      ts: now().toISOString(),
      requestId,
      event,
      httpMethod: req.method,
      endpoint: sanitizeText(req.path, 120),
      authKind: res.locals.authKind,
      credentialId: res.locals.credentialId,
      uaCategory: classifyClient({ userAgent: req.header("user-agent") }).category,
      uaDeclared: sanitizeUserAgent(req.header("user-agent")),
      ipHash,
      httpStatus: statusCode,
      mcpResult: "error",
      errorCode: error instanceof Error ? error.name : "unknown"
    });

    if (!res.headersSent) {
      if (retryAfterSeconds !== undefined) {
        res.setHeader("Retry-After", String(retryAfterSeconds));
      }

      res.status(statusCode).json({
        error: message
      });
    }
  });

  return app;
}

function getErrorStatusCode(error: unknown): number {
  if (error instanceof Error) {
    const candidate = error as Error & { status?: unknown; statusCode?: unknown };
    for (const value of [candidate.status, candidate.statusCode]) {
      if (typeof value === "number" && value >= 400 && value <= 599) {
        return value;
      }
    }
  }

  return getStatusCode(error);
}
