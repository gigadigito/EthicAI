import { readGa4MeasurementId } from "../config.js";
import type { AuditRecord } from "./audit.js";
import { classifyClient, clientDimensions } from "./botClassifier.js";
import { isKnownTool } from "../mcp/serverFactory.js";
import type { Logger } from "../utils/logger.js";

const eventMap = new Map<string, readonly [string, string]>([
  ["mcp_initialize", ["mcp_initialize", "success"]],
  ["mcp_tools_list", ["mcp_tools_list", "success"]],
  ["tool_execution_succeeded", ["mcp_tool_success", "success"]],
  ["tool_execution_failed", ["mcp_tool_error", "error"]],
  ["auth_failure", ["mcp_auth_failed", "denied"]],
  ["wallet_auth_failed", ["mcp_auth_failed", "denied"]],
  ["tool_forbidden", ["mcp_tool_forbidden", "denied"]],
  ["quota_exceeded", ["mcp_quota_exceeded", "limited"]],
  ["public_quota_exceeded", ["mcp_quota_exceeded", "limited"]],
  ["public_global_quota_exceeded", ["mcp_quota_exceeded", "limited"]],
  ["rate_limited", ["mcp_rate_limited", "limited"]],
  ["token_created", ["mcp_token_created", "success"]],
  ["token_revoked", ["mcp_token_revoked", "success"]]
]);

type TrafficType = "production" | "test" | "unknown";
type Ga4Event = { name: string; params: Record<string, string | number> };

const accessModes = new Map([
  ["mcp-public", "public"], ["mcp-wallet", "developer"], ["mcp-developer", "developer"],
  ["session", "developer"], ["mcp-admin", "admin"], ["mcp-premium", "premium"]
]);

const scannerCategories = new Set([
  "moonglade", "agent_evidence_scanner", "mcp_ad_measurement", "mcp_discovery_measurement"
]);

function clientCategory(event: AuditRecord): string {
  if (event.uaCategory && scannerCategories.has(event.uaCategory)) return event.uaCategory;

  if (event.clientName) {
    const declaredCategory = classifyClient({ userAgent: event.clientName.replace(/\s+/g, "-") }).category;
    if (scannerCategories.has(declaredCategory)) return declaredCategory;
  }

  const declaredFamilies = [
    classifyClient({ clientName: event.clientName }).clientFamily,
    classifyClient({ userAgent: event.uaDeclared }).clientFamily
  ];
  for (const family of ["chatgpt", "claude", "gemini"] as const) {
    if (declaredFamilies.includes(family)) return family;
  }
  return event.uaCategory === "generic_mcp_client" || event.uaCategory === "known_mcp_client"
    ? "generic_mcp_client"
    : "unknown";
}

function errorCategory(event: AuditRecord, name: string): string | undefined {
  switch (name) {
    case "mcp_tool_error":
      if (event.errorCode === "tool_exception") return "tool_exception";
      return event.mcpResult === "not_executed" ? "protocol_rejected" : "tool_error";
    case "mcp_auth_failed": return "authentication";
    case "mcp_tool_forbidden": return "forbidden";
    case "mcp_quota_exceeded": return "quota";
    case "mcp_rate_limited": return "rate_limit";
    default: return undefined;
  }
}

export function mapGa4Event(event: AuditRecord, trafficType: TrafficType): Ga4Event | undefined {
  const mapping = eventMap.get(event.event);
  if (!mapping) return undefined;
  const [name, result] = mapping;
  const { clientFamily, clientRole } = clientDimensions(event.clientFamily ??
    classifyClient({ userAgent: event.uaDeclared, clientName: event.clientName }).clientFamily);
  const params: Ga4Event["params"] = {
    access_mode: accessModes.get(event.authKind ?? "") ?? "unknown",
    client_category: clientCategory(event),
    client_family: clientFamily,
    client_role: clientRole,
    result,
    traffic_type: trafficType,
    traffic_source_type: "mcp_protocol"
  };

  if (isKnownTool(event.toolName)) params.tool_name = event.toolName;
  if (typeof event.durationMs === "number" && Number.isFinite(event.durationMs) && event.durationMs >= 0) {
    params.duration_ms = event.durationMs;
  }
  if (name === "mcp_tool_success" || name === "mcp_tool_error") {
    params.cache_status = event.cacheHit === true ? "hit" : event.cacheHit === false ? "miss" : "unknown";
  }
  const category = errorCategory(event, name);
  if (category) params.error_category = category;
  return { name, params };
}

function boundedInteger(value: string | undefined, fallback: number, max: number): number {
  if (!value?.trim()) return fallback;
  const number = Number(value);
  return Number.isSafeInteger(number) && number >= 1 && number <= max ? number : NaN;
}

export function startGa4Telemetry({
  logger,
  env = process.env,
  send = fetch
}: {
  logger: Logger;
  env?: NodeJS.ProcessEnv;
  send?: typeof fetch;
}) {
  const enabled = (env.MCP_GA4_ENABLED ?? "false").trim().toLowerCase();
  if (enabled === "false") return undefined;

  const measurementId = readGa4MeasurementId(env);
  const apiSecret = env.MCP_GA4_API_SECRET?.trim();
  const clientId = env.MCP_GA4_CLIENT_ID?.trim();
  const batchSize = boundedInteger(env.MCP_GA4_BATCH_SIZE, 20, 25);
  const interval = boundedInteger(env.MCP_GA4_FLUSH_INTERVAL_SECONDS, 30, 3600);
  const timeout = boundedInteger(env.MCP_GA4_TIMEOUT_MS, 3000, 10000);
  const maxQueueSize = boundedInteger(env.MCP_GA4_MAX_QUEUE_SIZE, 500, 10000);

  if (enabled !== "true" || !measurementId ||
      !apiSecret || !/^[A-Za-z0-9_-]{1,256}$/.test(apiSecret) ||
      !clientId || !/^[0-9]+\.[0-9]+$/.test(clientId) || clientId.length > 64 ||
      [batchSize, interval, timeout, maxQueueSize].some(Number.isNaN)) {
    logger.log("ga4_configuration_invalid");
    return undefined;
  }

  const url = new URL("https://www.google-analytics.com/mp/collect");
  url.searchParams.set("measurement_id", measurementId);
  url.searchParams.set("api_secret", apiSecret);
  const trafficType = env.NODE_ENV === "production" || env.NODE_ENV === "test" ? env.NODE_ENV : "unknown";

  const queue: Ga4Event[] = [];
  let dropped = 0;
  let totalDropped = 0;
  let stopped = false;
  let active: { controller: AbortController; completion: Promise<void> } | undefined;

  function reportDrops(): void {
    if (!dropped) return;
    totalDropped += dropped;
    logger.log("ga4_events_dropped", { dropped, totalDropped, queueSize: queue.length });
    dropped = 0;
  }

  async function deliver(batch: Ga4Event[], controller: AbortController): Promise<void> {
    const started = performance.now();
    let status: number | undefined;
    let received = false;
    const deadline = setTimeout(() => controller.abort(), timeout);
    try {
      const response = await send(url, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ client_id: clientId, events: batch }),
        signal: controller.signal,
        redirect: "error"
      });
      status = response.status;
      received = response.ok;
      // Only the HTTP status matters. Release the connection without reading a body.
      await response.body?.cancel();
    } catch {
      // Network errors may include the credential-bearing URL.
    } finally {
      clearTimeout(deadline);
      logger.log(received ? "ga4_batch_sent" : "ga4_batch_failed", {
        count: batch.length, durationMs: Math.round(performance.now() - started), status, queueSize: queue.length
      });
      if (!received) dropped += batch.length;
    }
  }

  function flush(): void {
    reportDrops();
    if (active || !queue.length) return;
    const controller = new AbortController();
    const completion = deliver(queue.splice(0, batchSize), controller).finally(() => { active = undefined; });
    active = { controller, completion };
  }

  const timer = setInterval(flush, interval * 1000);
  timer.unref();
  logger.log("ga4_initialized", { queueSize: 0 });

  return {
    enqueue(event: AuditRecord): void {
      if (stopped) return;
      const normalized = mapGa4Event(event, trafficType);
      if (!normalized) return;
      if (queue.length >= maxQueueSize) {
        dropped++;
        return;
      }
      queue.push(normalized);
    },
    async close(): Promise<void> {
      if (!stopped) {
        stopped = true;
        clearInterval(timer);
        dropped += queue.length;
        queue.length = 0;
        active?.controller.abort();
      }
      await active?.completion;
      reportDrops();
    }
  };
}
