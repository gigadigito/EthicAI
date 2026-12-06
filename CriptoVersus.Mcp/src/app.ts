import crypto from "node:crypto";
import { isIP } from "node:net";
import express, {
  type Express,
  type NextFunction,
  type Request,
  type Response
} from "express";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";

import { clientAuditFields, type Auditor } from "./audit/audit.js";
import { classifyClient } from "./audit/botClassifier.js";
import { createMcpAuthMiddleware } from "./auth/tokenAuth.js";
import type { AppConfig } from "./config.js";
import type { DatabaseStore } from "./db/database.js";
import { CriptoVersusClient } from "./http/criptoversusClient.js";
import { TtlCache } from "./http/ttlCache.js";
import { createMcpServer, getAccessPlan, getToolAccess } from "./mcp/serverFactory.js";
import type { RequestScope, ToolContext } from "./mcp/toolContext.js";
import { registerAuthRoutes } from "./routes/authRoutes.js";
import { registerTokenRoutes } from "./routes/tokenRoutes.js";
import { registerWebRoutes } from "./routes/webRoutes.js";
import type { Logger } from "./utils/logger.js";
import { sanitizeText } from "./utils/logger.js";
import { FixedWindowLimiter, type RateLimitDecision } from "./utils/rateLimit.js";
import {
  ForbiddenError,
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
  return resolveForwardedIp(req, trustProxyHops) ?? req.socket.remoteAddress ?? "unknown";
}

function resolveForwardedIp(req: Request, trustProxyHops: number): string | undefined {
  if (trustProxyHops === 0) return undefined;
  const parts = req.header("x-forwarded-for")?.split(",");
  const candidate = parts?.at(-trustProxyHops)?.trim();
  return candidate && !candidate.includes("%") && isIP(candidate) ? candidate : undefined;
}

function publicOriginId(req: Request, config: AppConfig): string {
  const ip = resolveForwardedIp(req, config.trustProxyHops);
  if (!ip) return "shared";
  // WHATWG URL canonicalizes equivalent IPv6 spellings.
  const canonical = isIP(ip) === 6 ? new URL(`http://[${ip}]/`).hostname : ip;
  return crypto.createHmac("sha256", config.publicAccess.originSecret).update(canonical).digest("hex");
}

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

function mcpRequestBody(req: Request) {
  return (req.body ?? {}) as {
    method?: unknown;
    params?: {
      name?: unknown;
      clientInfo?: { name?: unknown; version?: unknown };
      _meta?: Record<string, unknown>;
    };
  };
}

function mcpClientInfo(body: ReturnType<typeof mcpRequestBody>) {
  // The transport is stateless: client info is captured only when the
  // current request carries it (initialize params or _meta hints).
  const metaClientInfo = body.params?._meta?.["io.modelcontextprotocol/clientInfo"] as
    | { name?: unknown; version?: unknown }
    | undefined;
  const clientInfo = body.params?.clientInfo ?? metaClientInfo;
  const clientName = typeof clientInfo?.name === "string" ? sanitizeText(clientInfo.name, 80) : undefined;
  const clientVersion =
    typeof clientInfo?.version === "string" ? sanitizeText(clientInfo.version, 40) : undefined;

  return { clientName, clientVersion };
}

function mcpRequestAuditFields(req: Request, authKind?: string) {
  const body = mcpRequestBody(req);
  const clientInfo = mcpClientInfo(body);
  return {
    ...clientInfo,
    ...clientAuditFields(classifyClient({ userAgent: req.header("user-agent"), authKind, ...clientInfo })),
    toolName: body.method === "tools/call" && typeof body.params?.name === "string"
      ? sanitizeText(body.params.name, 80)
      : undefined
  };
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

  registerWebRoutes(app, config);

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

  const publicRequestLimiter = new FixedWindowLimiter(config.publicAccess.requestRate, 60_000, () => now().getTime());
  const publicToolLimiter = new FixedWindowLimiter(config.publicAccess.toolRate, 60_000, () => now().getTime());

  const validateOrigin = (req: Request, _res: Response, next: NextFunction): void => {
    const origin = req.header("origin");
    next(origin !== undefined && origin !== config.publicOrigin
      ? new ForbiddenError("Invalid MCP Origin.")
      : undefined);
  };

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
        ...clientAuditFields(classifyClient({ userAgent: req.header("user-agent") })),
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
    const isPublic = config.publicAccess.enabled && req.header("authorization") === undefined;
    const ipHash = isPublic ? publicOriginId(req, config) : ipHashOf(ip);
    const accessKind = isPublic ? "mcp-public" : undefined;

    const globalDecision = mcpGlobalLimiter.consume("global");
    if (!globalDecision.allowed) {
      auditor.record({
        ts: now().toISOString(),
        requestId,
        event: "rate_limited",
        httpMethod: req.method,
        endpoint: "/mcp",
        ...mcpRequestAuditFields(req, accessKind),
        authKind: accessKind,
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
        ...clientAuditFields(classifyClient({ userAgent: req.header("user-agent") })),
        ipHash,
        httpStatus: 400,
        errorCode: "batch_not_supported"
      });
      res.status(400).json({ error: "JSON-RPC batch requests are not supported." });
      return;
    }

    if (req.header("authorization") === undefined) {
      const ipDecision = mcpIpLimiter.consume(`ip:${ip}`);
      if (!ipDecision.allowed) {
        auditor.record({
          ts: now().toISOString(),
          requestId,
          event: "rate_limited",
          httpMethod: req.method,
          endpoint: "/mcp",
          ...mcpRequestAuditFields(req, accessKind),
          authKind: accessKind,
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
    validateOrigin,
    createMcpAuthMiddleware(config, store, now),
    async (req: Request, res: Response, next: NextFunction) => {
      const requestId = (res.locals as McpRequestLocals).requestId ?? "unknown";
      const startedAtMs = Date.now();
      const usageDate = now().toISOString().slice(0, 10);

      const authKind = res.locals.authKind ?? "unknown";
      const plan = getAccessPlan(authKind);
      const isPublic = plan === "public";
      const originId = isPublic ? publicOriginId(req, config) : undefined;
      const credentialId = isPublic ? `public:origin:${originId}` : res.locals.credentialId ?? "unknown";

      const body = mcpRequestBody(req);

      const jsonrpcMethod = typeof body.method === "string" ? sanitizeText(body.method, 64) : "";
      const toolName =
        jsonrpcMethod === "tools/call" && typeof body.params?.name === "string"
          ? sanitizeText(body.params.name, 80)
          : undefined;

      // Preserve Phase 0 quota accounting for authenticated name variants.
      const toolAccess = isPublic
        ? getToolAccess(plan, body.method === "tools/call" ? body.params?.name : undefined, config, authKind)
        : getToolAccess(plan, toolName, config, authKind);

      const { clientName, clientVersion } = mcpClientInfo(body);
      const classification = classifyClient({
        userAgent: req.header("user-agent"),
        clientName,
        clientVersion,
        authKind
      });

      const identity = { clientName, clientVersion, ...clientAuditFields(classification) };

      const scope: RequestScope = {
        requestId,
        credentialId,
        authKind,
        plan,
        usageDate,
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
        ...identity,
        ipHash: originId ?? ipHashOf(resolveClientIp(req, config.trustProxyHops))
      });

      auditor.record({
        ts: now().toISOString(),
        requestId,
        event: "auth_accepted",
        httpMethod: req.method,
        endpoint: "/mcp",
        authKind,
        credentialId,
        ...identity
      });

      if (jsonrpcMethod === "initialize") {
        auditor.record({
          ts: now().toISOString(),
          requestId,
          event: "mcp_initialize",
          jsonrpcMethod,
          authKind,
          credentialId,
          ...identity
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
          ...identity
        });
      }

      const recordRejected = (): void => {
        store.recordProtocolRequest({ credentialId, usageDate, rejected: true });
      };

      // Rate limiting for authenticated requests: per credential. Anonymous
      // and invalid-credential traffic is bounded by the pre-auth origin
      // budget (and, for failed credentials, by the error handler).
      if (isPublic) {
        const requestDecision = publicRequestLimiter.consume(credentialId);
        const decision = requestDecision.allowed && body.method === "tools/call"
          ? publicToolLimiter.consume(credentialId)
          : requestDecision;
        if (!decision.allowed) {
          auditor.record({
            ts: now().toISOString(), requestId, event: "rate_limited", endpoint: "/mcp",
            authKind, credentialId, toolName, ...identity, httpStatus: 429
          });
          sendRateLimited(res, decision, "Public rate limit reached. Retry later.");
          return;
        }
      } else if (credentialId !== "anonymous") {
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
            toolName,
            ...identity,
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
      if (toolAccess === "forbidden") {
        auditor.record({
          ts: now().toISOString(), requestId, event: "tool_forbidden", endpoint: "/mcp",
          authKind, credentialId, toolName, ...identity
        });
      }

      if (isPublic && toolAccess === "allowed") {
        const quota = store.tryConsumePublicQuota({
          credentialId, usageDate,
          dailyLimit: config.publicAccess.dailyLimit,
          globalLimit: config.publicAccess.globalDailyLimit
        });
        if (quota !== "consumed") {
          auditor.record({
            ts: now().toISOString(), requestId,
            event: quota === "global" ? "public_global_quota_exceeded" : "public_quota_exceeded",
            authKind, credentialId, toolName, ...identity, httpStatus: 429
          });
          res.setHeader("Retry-After", String(secondsUntilNextUtcMidnight(now())));
          res.status(429).json({ error: "Public daily tool quota exceeded. Retry after the UTC reset." });
          return;
        }
        quotaConsumedForTool = true;
      } else if (toolAccess === "allowed") {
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
            ...identity,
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
      } else if (!isPublic && jsonrpcMethod) {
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
            try {
              store.recordToolOutcome({ credentialId, usageDate, success: false, durationMs });
            } catch {
              logger.error("tool_outcome_persist_failed", { requestId });
            }
            auditor.record({
              ts: now().toISOString(),
              requestId,
              event: "tool_execution_failed",
              jsonrpcMethod,
              toolName,
              authKind,
              credentialId,
              ...identity,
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
            ...identity,
            httpStatus: res.statusCode,
            mcpResult: res.statusCode < 400 ? "ok" : "error",
            durationMs
          });
        });

        // The SDK's object schema expects an object even when all fields
        // have defaults. MCP permits omitting the arguments field.
        const message = isPublic && toolAccess === "allowed" && req.body.params.arguments === undefined
          ? { ...req.body, params: { ...req.body.params, arguments: {} } }
          : req.body;
        await transport.handleRequest(req, res, message);
      } catch (error) {
        next(error);
      }
    }
  );

  app.all("/mcp", mcpPreAuthLimiter, validateOrigin, (_req, res) => {
    res.setHeader("Allow", "POST").sendStatus(405);
  });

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
    const isMcp = req.path.toLowerCase().replace(/\/$/, "") === "/mcp";
    const isPublic = isMcp && config.publicAccess.enabled &&
      req.header("authorization") === undefined;
    const ipHash = isPublic ? publicOriginId(req, config) : ipHashOf(resolveClientIp(req, config.trustProxyHops));

    // Failed credential attempts on /mcp count against the per-origin budget
    // so invalid-token floods cannot bypass rate limiting. Credential-less
    // requests were already counted by the pre-auth limiter; valid
    // credentials are bounded per credential.
    if (
      statusCode === 401 &&
      isMcp &&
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
          ...mcpRequestAuditFields(req),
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
      authKind: res.locals.authKind ?? (isPublic ? "mcp-public" : undefined),
      credentialId: res.locals.credentialId,
      ...(isMcp ? mcpRequestAuditFields(req, res.locals.authKind)
        : clientAuditFields(classifyClient({ userAgent: req.header("user-agent") }))),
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
