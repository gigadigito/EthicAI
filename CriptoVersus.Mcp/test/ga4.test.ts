import assert from "node:assert/strict";
import { setTimeout as delay } from "node:timers/promises";
import { test } from "node:test";

import type { AuditRecord } from "../src/audit/audit.js";
import { classifyClient } from "../src/audit/botClassifier.js";
import { mapGa4Event, startGa4Telemetry } from "../src/audit/ga4.js";
import { createLogger } from "../src/utils/logger.js";
import { MockApiServer } from "./helpers/mockApi.js";
import { mcpRequest, startTestApp, TEST_ADMIN_TOKEN } from "./helpers/testApp.js";

const env = {
  NODE_ENV: "test",
  MCP_GA4_ENABLED: "true",
  MCP_GA4_MEASUREMENT_ID: "G-TEST",
  MCP_GA4_API_SECRET: "mock-only",
  MCP_GA4_CLIENT_ID: "1234567890.1234567891",
  MCP_GA4_FLUSH_INTERVAL_SECONDS: "1"
};

function record(event: string, fields: Partial<AuditRecord> = {}): AuditRecord {
  return { event, ts: "", requestId: "private-request-id", ...fields };
}

function setup() {
  const logs: Array<Record<string, unknown>> = [];
  const logger = createLogger({ sink: (line) => logs.push(JSON.parse(line)) });
  return { logger, logs };
}

async function until(predicate: () => boolean): Promise<void> {
  for (let i = 0; i < 100; i++) {
    if (predicate()) return;
    await delay(25);
  }
  assert.fail("Expected telemetry state was not reached");
}

test("disabled and invalid configuration do not start telemetry", () => {
  const { logger, logs } = setup();
  const send: typeof fetch = async () => assert.fail("Unexpected outbound call");
  assert.equal(startGa4Telemetry({ env: {}, logger, send }), undefined);
  assert.equal(logs.length, 0);
  for (const override of [
    { MCP_GA4_MEASUREMENT_ID: "" },
    { MCP_GA4_API_SECRET: "" },
    { MCP_GA4_CLIENT_ID: "mcp-server.production" },
    { MCP_GA4_BATCH_SIZE: "26" },
    { MCP_GA4_TIMEOUT_MS: "-1" },
    { MCP_GA4_MAX_QUEUE_SIZE: "Infinity" },
    { MCP_GA4_FLUSH_INTERVAL_SECONDS: "0" }
  ]) {
    assert.equal(startGa4Telemetry({ env: { ...env, ...override }, logger, send }), undefined);
  }
  assert.deepEqual(new Set(logs.map((entry) => entry.event)), new Set(["ga4_configuration_invalid"]));
  assert.doesNotMatch(JSON.stringify(logs), /mock-only/);
});

test("only canonical audit events are mapped", () => {
  const expected = {
    mcp_initialize: "mcp_initialize",
    mcp_tools_list: "mcp_tools_list",
    tool_execution_succeeded: "mcp_tool_success",
    tool_execution_failed: "mcp_tool_error",
    auth_failure: "mcp_auth_failed",
    wallet_auth_failed: "mcp_auth_failed",
    tool_forbidden: "mcp_tool_forbidden",
    quota_exceeded: "mcp_quota_exceeded",
    public_quota_exceeded: "mcp_quota_exceeded",
    public_global_quota_exceeded: "mcp_quota_exceeded",
    rate_limited: "mcp_rate_limited",
    token_created: "mcp_token_created",
    token_revoked: "mcp_token_revoked"
  };
  for (const [internal, external] of Object.entries(expected)) {
    assert.equal(mapGa4Event(record(internal), "test")?.name, external);
  }
  for (const ignored of ["ga4_batch_failed", "ga4_events_dropped", "mcp_request_completed",
    "tool_execution_requested", "tool_upstream_failed", "tool_cache_hit", "tool_cache_miss", "toString"]) {
    assert.equal(mapGa4Event(record(ignored, { httpStatus: 200 }), "test"), undefined);
  }
});

test("normalization excludes credentials, identifiers and consumer-supplied text", () => {
  const privateValue = "private-value";
  const result = mapGa4Event(record("tool_execution_failed", {
    toolName: privateValue, authKind: privateValue, clientVersion: privateValue,
    credentialId: privateValue, ipHash: privateValue, endpoint: privateValue,
    uaDeclared: privateValue, clientName: privateValue, uaCategory: privateValue,
    clientFamily: privateValue as AuditRecord["clientFamily"],
    clientRole: privateValue as AuditRecord["clientRole"],
    errorCode: privateValue, httpStatus: 200, durationMs: Infinity
  }), "test");
  assert.deepEqual(result, {
    name: "mcp_tool_error",
    params: {
      access_mode: "unknown", client_category: "unknown", client_family: "unknown", client_role: "unknown", result: "error",
      traffic_type: "test", traffic_source_type: "mcp_protocol", error_category: "tool_error", cache_status: "unknown"
    }
  });

  for (const [declared, category] of [["ChatGPT/1.0", "chatgpt"], ["Claude Desktop", "claude"], ["Gemini CLI", "gemini"]]) {
    assert.equal(mapGa4Event(record("mcp_initialize", { uaDeclared: declared }), "test")?.params.client_category, category);
  }
  for (const category of ["moonglade", "agent_evidence_scanner", "mcp_ad_measurement",
    "mcp_discovery_measurement", "generic_mcp_client"]) {
    assert.equal(mapGa4Event(record("mcp_initialize", { uaCategory: category }), "test")?.params.client_category, category);
  }
});

test("queue and batches are bounded and shutdown accounts for discarded events", async (t) => {
  const { logs, logger } = setup();
  const batches: Array<{ client_id: string; events: unknown[] }> = [];
  const telemetry = startGa4Telemetry({
    logger,
    env: { ...env, MCP_GA4_BATCH_SIZE: "25", MCP_GA4_MAX_QUEUE_SIZE: "26" },
    send: async (input, init) => {
      const url = new URL(String(input));
      assert.equal(url.origin + url.pathname, "https://www.google-analytics.com/mp/collect");
      assert.equal(url.searchParams.get("measurement_id"), "G-TEST");
      assert.equal(url.searchParams.get("api_secret"), "mock-only");
      batches.push(JSON.parse(String(init?.body)));
      return new Response(null, { status: 204 });
    }
  })!;
  t.after(() => telemetry.close());
  for (let i = 0; i < 30; i++) telemetry.enqueue(record("mcp_initialize"));
  assert.equal(batches.length, 0);
  await until(() => logs.some((entry) => entry.event === "ga4_batch_sent"));
  assert.equal(batches[0].events.length, 25);
  assert.equal(batches[0].client_id, env.MCP_GA4_CLIENT_ID);
  assert.doesNotMatch(JSON.stringify(batches), /mock-only|private-request-id/);
  await telemetry.close();
  assert.deepEqual(logs.filter((entry) => entry.event === "ga4_events_dropped").map((entry) => entry.totalDropped), [4, 5]);
  telemetry.enqueue(record("mcp_initialize"));
  assert.equal(batches.length, 1);
});

function waitForAbort(signal: AbortSignal): Promise<Response> {
  return new Promise((_, reject) => signal.addEventListener("abort", () => reject(signal.reason), { once: true }));
}

test("timeout aborts fetch, and communication failures stay local without retries", async (t) => {
  const { logs, logger } = setup();
  let attempts = 0;
  const telemetry = startGa4Telemetry({
    logger, env: { ...env, MCP_GA4_TIMEOUT_MS: "25", MCP_GA4_BATCH_SIZE: "1" },
    send: async (url, init) => {
      attempts++;
      if (attempts === 1) return waitForAbort(init!.signal!);
      if (attempts === 2) return new Response("private-response", { status: 503 });
      throw new Error(String(url));
    }
  })!;
  t.after(() => telemetry.close());
  for (let i = 0; i < 3; i++) telemetry.enqueue(record("mcp_tools_list"));
  await until(() => logs.filter((entry) => entry.event === "ga4_batch_failed").length === 2);
  await until(() => logs.filter((entry) => entry.event === "ga4_batch_failed").length === 3);
  assert.equal(attempts, 3);
  assert.equal(logs.find((entry) => entry.status === 503)?.event, "ga4_batch_failed");
  await telemetry.close();
  assert.equal(logs.filter((entry) => entry.event === "ga4_events_dropped").at(-1)?.totalDropped, 3);
  assert.doesNotMatch(JSON.stringify(logs), /mock-only|private-response|google-analytics/);
});

test("MCP stays responsive during GA4 send and records one event per tool outcome", { timeout: 10000 }, async (t) => {
  const { logs, logger } = setup();
  const batches: Array<Array<NonNullable<ReturnType<typeof mapGa4Event>>>> = [];
  let signal: AbortSignal | undefined;
  const telemetry = startGa4Telemetry({
    logger, env: { ...env, MCP_GA4_TIMEOUT_MS: "9000" },
    send: async (_url, init) => {
      batches.push(JSON.parse(String(init?.body)).events);
      signal = init!.signal!;
      return waitForAbort(signal);
    }
  })!;
  t.after(() => telemetry.close());
  const api = new MockApiServer();
  api.route("/api/matches", { json: [] });
  const apiBaseUrl = await api.start();
  t.after(() => api.stop());
  const app = await startTestApp({ apiBaseUrl, onAudit: telemetry.enqueue });
  t.after(() => app.close());

  const call = (name: string) => app.request("/mcp", {
    token: TEST_ADMIN_TOKEN, headers: { "user-agent": "mcp/1.0 Claude" },
    body: mcpRequest("tools/call", { name, arguments: name === "get_match_stats" ? { matchId: 99 } : {} })
  });
  assert.equal((await call("get_live_matches")).json.result.isError, undefined);
  assert.equal((await call("get_live_matches")).json.result.isError, undefined);
  const failure = await call("get_match_stats");
  assert.equal(failure.status, 200);
  assert.equal(failure.json.result.isError, true);
  await until(() => batches.length === 1);
  assert.deepEqual(batches[0].map((event) => event.name), ["mcp_tool_success", "mcp_tool_success", "mcp_tool_error"]);
  assert.deepEqual(batches[0].map((event) => event.params.cache_status), ["miss", "hit", "unknown"]);
  assert.ok(batches[0].every(({ params }) =>
    params.client_category === "claude" && params.client_family === "claude" && params.client_role === "ai_client"));
  assert.deepEqual(app.parsedLogs().filter((entry) => entry.event === "tool_execution_succeeded")
    .map((entry) => entry.cacheHit), [false, true]);
  assert.equal((await call("get_live_matches")).status, 200);
  // Give a second interval time to run while the first send is still blocked.
  await delay(1100);
  assert.equal(batches.length, 1);
  assert.equal(signal?.aborted, false);
  await telemetry.close();
  assert.equal(signal?.aborted, true);
  assert.equal(logs.filter((entry) => entry.event === "ga4_events_dropped").at(-1)?.totalDropped, 4);
  assert.ok(app.parsedLogs().some((entry) => entry.event === "tool_execution_failed"));
});

const observedClients = [
  ["glimind-probe", "glimind_probe", "discovery_probe"],
  ["mcpbeat", "mcpbeat", "health_monitor"],
  ["alalanet-prober", "alalanet_prober", "discovery_probe"],
  ["glama", "glama", "registry"],
  ["glama-mcp-inspector", "glama_mcp_inspector", "discovery_probe"],
  ["ainet-probe", "ainet_probe", "discovery_probe"],
  ["talaria-catalog", "talaria_catalog", "registry"],
  ["posthog-mcp-registry-probe", "posthog_mcp_registry_probe", "discovery_probe"],
  ["coda-agent-runtime", "coda_agent_runtime", "ai_client"],
  ["RankSharkBot", "ranksharkbot", "unknown"],
  ["lastseen-migration-watch", "lastseen_migration_watch", "reliability_monitor"],
  ["ToolQuorum", "toolquorum", "unknown"],
  ["SealKeeperBot", "sealkeeperbot", "unknown"],
  ["MCPWatch", "mcpwatch", "reliability_monitor"],
  ["MCPTry", "mcptry", "unknown"],
  ["LEGION-tlog", "legion_tlog", "unknown"],
  ["addrbook-probe", "addrbook_probe", "discovery_probe"],
  ["ToolVetProbe", "toolvetprobe", "discovery_probe"],
  ["EveryMCP-Probe", "everymcp_probe", "discovery_probe"],
  ["KitScout-LiveCheck", "kitscout", "health_monitor"],
  ["BrickBlueBot", "brickblue", "unknown"],
  ["FaceabotProbe", "faceabot", "discovery_probe"],
  ["stackduke-mcp-scanner", "stackduke_mcp_scanner", "unknown"],
  ["mcp-index", "mcp_index", "registry"],
  ["mcp2-research", "mcp2_research", "unknown"],
  ["Moonglade", "moonglade", "discovery_probe"]
] as const;

test("observed clients normalize to fixed families and roles across versions and declaration sources", () => {
  for (const [name, family, role] of observedClients) {
    for (const version of ["1.2", "2026.12-beta+1"]) {
      for (const input of [{ userAgent: `${name}/${version} (contact omitted)` }, { clientName: name, clientVersion: version }]) {
        const result = classifyClient(input);
        assert.equal(result.clientFamily, family, name);
        assert.equal(result.clientRole, role, name);
      }
    }
  }
  assert.equal(classifyClient({ userAgent: "BrickBlueBot/1" }).category, "unknown");
  assert.equal(classifyClient({ userAgent: "mcp/1", clientName: "BrickBlueBot" }).category, "generic_mcp_client");
  assert.equal(classifyClient({ userAgent: "Moonglade/1" }).category, "moonglade");
});

test("specific UA takes precedence; clientInfo takes precedence over a generic SDK", () => {
  assert.equal(classifyClient({ userAgent: "glama-mcp-inspector/1", clientName: "glama" }).clientFamily, "glama_mcp_inspector");
  assert.equal(classifyClient({ userAgent: "mcp/1", clientName: "KitScout-LiveCheck" }).clientFamily, "kitscout");
  for (const [ua, family] of [
    ["ChatGPT/1", "chatgpt"], ["Claude Desktop/2", "claude"], ["Gemini CLI/2", "gemini"],
    ["Mozilla/5.0 (compatible; Googlebot/2.1; +https://example.test)", "googlebot"],
    ["OAI-SearchBot/1", "oai_searchbot"], ["sqlmap/1", "vulnerability_scanner"]
  ]) assert.equal(classifyClient({ userAgent: ua }).clientFamily, family);
  for (const ua of ["node", "Bun/1", "python-requests/1", "Go-http-client/1", "curl/1", "Mozilla/5.0", "",
    "SomeGlama/1", "glama-mcp-inspector-fake/1", "not-sqlmap/1", "Fake/1 (contact: Moonglade/1)",
    "Mozilla/5.0 (info: Googlebot/2.1)", "Fake/1 https://example.test/ChatGPT", "glama@example.test"]) {
    assert.equal(classifyClient({ userAgent: ua }).clientFamily, "unknown", ua);
  }
  assert.equal(classifyClient({ userAgent: "mcp/1" }).clientRole, "generic_client");
  assert.equal(classifyClient({ clientName: "fake-claude-name" }).clientFamily, "generic_mcp_client");
  const authenticated = classifyClient({ authKind: "mcp-developer", userAgent: "node" });
  assert.equal(authenticated.category, "authenticated_client");
  assert.equal(authenticated.clientFamily, "unknown");
  assert.equal(authenticated.clientRole, "unknown");
});

test("stateless declarations reach public lifecycle, quota and rate limit telemetry", async (t) => {
  const api = new MockApiServer();
  api.route("/api/matches", { json: [] });
  const apiBaseUrl = await api.start();
  t.after(() => api.stop());
  const audit: AuditRecord[] = [];
  const app = await startTestApp({
    apiBaseUrl, onAudit: (entry) => audit.push(entry),
    env: {
      MCP_PUBLIC_ENABLED: "true",
      MCP_PUBLIC_DAILY_LIMIT: "1",
      MCP_PUBLIC_TOOL_RATE_LIMIT_PER_MINUTE: "2",
      MCP_RATE_LIMIT_MCP_PER_IP: "5"
    }
  });
  t.after(() => app.close());
  const clientInfo = { name: "KitScout-LiveCheck", version: "private-version" };
  const metadata = { _meta: { "io.modelcontextprotocol/clientInfo": clientInfo } };
  const request = (method: string, params?: Record<string, unknown>) => app.request("/mcp", {
    headers: { "user-agent": "mcp/1.0" },
    body: mcpRequest(method, params)
  });
  assert.equal((await request("initialize", { clientInfo, protocolVersion: "2025-03-26", capabilities: {} })).status, 200);
  assert.equal((await request("tools/list", metadata)).status, 200);
  const call = () => request("tools/call", { ...metadata, name: "get_live_matches", arguments: {} });
  assert.equal((await call()).json.result.isError, undefined);
  for (let i = 0; i < 3; i++) assert.equal((await call()).status, 429);
  assert.equal(audit.find(({ event }) => event === "tool_execution_requested")?.clientFamily, "kitscout");
  const events = audit.flatMap((entry) => mapGa4Event(entry, "test") ?? []);
  assert.deepEqual(events.map(({ name }) => name), [
    "mcp_initialize", "mcp_tools_list", "mcp_tool_success", "mcp_quota_exceeded", "mcp_rate_limited", "mcp_rate_limited"
  ]);
  for (const { params } of events) {
    assert.equal(params.client_category, "generic_mcp_client");
    assert.equal(params.client_family, "kitscout");
    assert.equal(params.client_role, "health_monitor");
    assert.equal(params.access_mode, "public");
  }
  assert.equal(events[2].params.cache_status, "miss");
  assert.equal(events[5].params.tool_name, "get_live_matches");
  assert.doesNotMatch(JSON.stringify(events), /KitScout-LiveCheck|private-version|public:origin/);

  app.clock.advanceMs(60_000);
  assert.equal((await request("tools/list")).status, 200);
  assert.equal(audit.filter(({ event }) => event === "mcp_tools_list").at(-1)?.clientFamily, "generic_mcp_client");
  const forbidden = await request("tools/call", { ...metadata, name: "get_match_stats", arguments: { matchId: 99 } });
  assert.equal(forbidden.json.result.isError, true);
  const forbiddenAudit = audit.find(({ event }) => event === "tool_forbidden");
  assert.ok(forbiddenAudit);
  assert.equal(mapGa4Event(forbiddenAudit, "test")?.params.client_family, "kitscout");
});
