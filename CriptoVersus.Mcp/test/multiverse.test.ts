import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";

import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";

import { mapGa4Event } from "../src/audit/ga4.js";
import { loadConfig } from "../src/config.js";
import { MockApiServer } from "./helpers/mockApi.js";
import { mcpRequest, startTestApp } from "./helpers/testApp.js";

const forecast = "get_multiverse_forecast";
const distribution = "get_universe_distribution";
const url = "/api/v1/futures-multiverse/1";
const internalKey = "test-internal-multiverse";
const summary = { meanPercent: 0, stdDevPercent: 1, minPercent: -2, p05Percent: -1, p50Percent: 0, p95Percent: 1, maxPercent: 2 };
const charts = {
  totalUniverses: 10_000,
  returnHistogram: [{ minPercent: -2, maxPercent: 2, countA: 10_000, countB: 10_000 }],
  spreadHistogram: [{ minPercentagePoints: -2, maxPercentagePoints: 2, count: 10_000, dominantOutcome: "asset_a" }],
  distributionA: summary,
  distributionB: summary,
  spreadDistribution: summary,
  illustrativePaths: [{ pathIndex: 1, returnPercentSeriesA: [12345], returnPercentSeriesB: [12345] }]
};
const match = { matchId: 1, assetA: "BTCUSDT", assetB: "ETHUSDT", matchStatus: "Ongoing", isFinished: false };
const snapshot = {
  ...match, available: true, model: "MonteCarloGBM", modelVersion: "1.0", sourceType: "live",
  totalUniverses: 10_000, winsA: 5400, winsB: 4100, draws: 500,
  probabilityA: 0.54, probabilityB: 0.41, probabilityDraw: 0.05,
  horizonMinutes: 90, candleIntervalMinutes: 1, historicalWindowMinutes: 1440,
  minimumAdvantagePercentagePoints: 0.2, alignedSampleCount: 1439,
  generatedAtUtc: "2026-12-01T00:00:00Z", targetAtUtc: "2026-12-01T01:30:00Z",
  projectedMeanReturnAPercent: 0.1, projectedMeanReturnBPercent: 0.05,
  horizonVolatilityAPercent: 2, horizonVolatilityBPercent: 1,
  correlation: 0.5, charts, simulationSeed: "ignored"
};

async function fixture(t: TestContext, env: Record<string, string> = {}) {
  const api = new MockApiServer();
  api.route(url, (req) => req.headers["x-futures-multiverse-key"] === internalKey
    ? { json: snapshot }
    : { status: 401 });
  const apiBaseUrl = await api.start();
  t.after(() => api.stop());
  const records: Parameters<typeof mapGa4Event>[0][] = [];
  const app = await startTestApp({
    apiBaseUrl, startIso: "2026-12-01T00:01:00Z", onAudit: (event) => { records.push(event); },
    env: {
      MCP_FUTURES_MULTIVERSE_ENABLED: "true", MCP_FUTURES_MULTIVERSE_INTERNAL_KEY: internalKey,
      MCP_PUBLIC_ENABLED: "true", ...env
    }
  });
  t.after(() => app.close());
  return { api, app, records };
}

const call = (name: string, matchId: unknown = 1) => mcpRequest("tools/call", { name, arguments: { matchId } });

test("Multiverse exposes three anonymous and six authenticated tools with bounded SDK results", async (t) => {
  const { api, app, records } = await fixture(t);
  const token = app.createWalletToken();
  for (const [credential, expected] of [[undefined, 3], [token, 6]] as const) {
    const client = new Client({ name: "multiverse-test", version: "1.0.0" });
    const transport = new StreamableHTTPClientTransport(new URL("/mcp", app.baseUrl), {
      requestInit: credential ? { headers: { Authorization: `Bearer ${credential}` } } : {}
    });
    await client.connect(transport);
    try {
      const tools = (await client.listTools()).tools;
      assert.equal(tools.length, expected);
      assert.equal(tools.some(({ name }) => name === distribution), Boolean(credential));
      const tool = tools.find(({ name }) => name === (credential ? distribution : forecast));
      assert.deepEqual(tool?.inputSchema.required, ["matchId"]);
      assert.equal(tool?.outputSchema?.type, "object");
      assert.equal(tool?.annotations?.readOnlyHint, true);
      const result = await client.callTool({ name: tool!.name, arguments: { matchId: 1 } });
      assert.notEqual(result.isError, true);
      assert.ok(Array.isArray(result.content));
      const parsed = JSON.parse(result.content[0].text);
      assert.equal(parsed.cacheHit, Boolean(credential));
      assert.equal(parsed.forecast.probabilityA, 0.54);
      assert.equal(parsed.forecast.horizonMinutes, 90);
      assert.equal(parsed.freshness, "current");
      assert.match(parsed.publicUrls.pt, /\/pt\/partida\/1\/btc-vs-eth$/);
      assert.match(parsed.disclaimer, /not guarantees/);
      if (credential) {
        assert.equal(parsed.forecast.draws, 500);
        assert.deepEqual(parsed.charts.spreadDistribution, summary);
      } else {
        assert.equal(parsed.charts, undefined);
        assert.equal(parsed.forecast.winsA, undefined);
      }
      assert.deepEqual(parsed, result.structuredContent);
      assert.doesNotMatch(JSON.stringify(result), /illustrativePaths|simulationSeed|test-internal|127\.0\.0\.1/);
    } finally {
      await client.close();
    }
  }
  const denied = await app.request("/mcp", { body: call(distribution) });
  assert.ok(denied.json.result?.isError || denied.json.error);
  assert.equal(api.countRequests(url), 1);
  assert.equal(app.store.getDailyUsage("public:global", "2026-12-01")?.tool_calls, 1);
  assert.ok(records.some((event) => event.event === "tool_forbidden" && event.toolName === distribution));
  for (const name of [forecast, distribution]) {
    const succeeded = records.find((event) => event.event === "tool_execution_succeeded" && event.toolName === name);
    assert.ok(succeeded);
    const telemetry = mapGa4Event(succeeded, "test");
    assert.equal(telemetry?.params.tool_name, name);
    assert.doesNotMatch(JSON.stringify(telemetry), /test-internal|probability|credentialId/);
  }
  assert.doesNotMatch(JSON.stringify(app.parsedLogs()), /test-internal/);
});

test("Multiverse rollout fails closed when off or missing its credential", async (t) => {
  assert.throws(() => loadConfig({
    CRIPTO_VERSUS_API_BASE_URL: "http://localhost",
    MCP_FUTURES_MULTIVERSE_ENABLED: "true"
  }), /requires an internal API credential/);
  const { api, app } = await fixture(t, { MCP_FUTURES_MULTIVERSE_ENABLED: "false" });
  for (const [token, count] of [[undefined, 2], [app.createWalletToken(), 4]] as const) {
    const listing = await app.request("/mcp", { token, body: mcpRequest("tools/list") });
    assert.equal(listing.json.result.tools.length, count);
    const result = await app.request("/mcp", { token, body: call(forecast) });
    assert.ok(result.json.result?.isError || result.json.error);
  }
  assert.equal(api.requestCount, 0);
});

test("Multiverse portal reflects rollout and detailed calls require a token even in open mode", async (t) => {
  const enabled = await fixture(t);
  const portal = await enabled.app.request("/", { method: "GET" });
  const guide = await enabled.app.request("/llms.txt", { method: "GET" });
  assert.match(portal.text, /MCP tools<\/dt><dd>06<\/dd>/);
  assert.match(portal.text, /Public tools<\/dt><dd>03<\/dd>/);
  assert.match(guide.text, /get_universe_distribution/);
  assert.doesNotMatch(portal.text + guide.text, /test-internal|\/api\/v1\/futures-multiverse/);

  const { api, app } = await fixture(t, { NODE_ENV: "development", MCP_AUTH_TOKEN: "", MCP_PUBLIC_ENABLED: "false" });
  const listing = await app.request("/mcp", { body: mcpRequest("tools/list") });
  assert.ok(listing.json.result.tools.some(({ name }: { name: string }) => name === forecast));
  assert.ok(!listing.json.result.tools.some(({ name }: { name: string }) => name === distribution));
  const denied = await app.request("/mcp", { body: call(distribution) });
  assert.ok(denied.json.result?.isError || denied.json.error);
  assert.equal(api.requestCount, 0);
});

test("Multiverse marks stale and missing forecasts and suppresses oversized or legacy charts", async (t) => {
  const { api, app } = await fixture(t);
  const token = app.createWalletToken();
  app.clock.advanceMs(300_000);
  const result = await app.request("/mcp", { token, body: call(distribution) });
  assert.equal(result.json.result.structuredContent.freshness, "stale");
  for (const chart of [null, { ...charts, returnHistogram: Array(25).fill(charts.returnHistogram[0]) }]) {
    app.clock.advanceMs(11_000);
    api.route(url, { json: { ...snapshot, charts: chart, isFinished: true, sourceType: "backtest" } });
    const legacy = await app.request("/mcp", { token, body: call(distribution) });
    assert.equal(legacy.json.result.structuredContent.charts, null);
    assert.equal(legacy.json.result.structuredContent.freshness, "historical");
  }
  app.clock.advanceMs(11_000);
  api.route(url, { json: { ...match, available: false, unavailableReason: "no_forecast_yet" } });
  const missing = await app.request("/mcp", { body: call(forecast) });
  assert.equal(missing.json.result.structuredContent.availability, "no_forecast_yet");
  assert.equal(missing.json.result.structuredContent.forecast, null);
  assert.equal(missing.json.result.structuredContent.freshness, null);
});

test("Multiverse rejects invalid inputs and does not expose or cache API failures", async (t) => {
  const { api, app } = await fixture(t);
  for (const id of [0, 2147483648, "1"]) {
    const invalid = await app.request("/mcp", { body: call(forecast, id) });
    assert.ok(invalid.json.result?.isError || invalid.json.error);
  }
  assert.equal(api.requestCount, 0);
  api.route(url, { status: 500, text: `http://internal.invalid/private ${internalKey}` });
  const token = app.createWalletToken();
  const failure = await app.request("/mcp", { token, body: call(distribution) });
  assert.equal(failure.json.result.isError, true);
  assert.doesNotMatch(JSON.stringify(failure.json), /internal\.invalid|test-internal/);
  api.route(url, { json: { ...snapshot, probabilityA: 1.54 } });
  const invalid = await app.request("/mcp", { token, body: call(distribution) });
  assert.equal(invalid.json.result.isError, true);
  api.route(url, { json: { ...snapshot, probabilityA: 0.55, probabilityB: 0.40 } });
  const inconsistent = await app.request("/mcp", { token, body: call(distribution) });
  assert.equal(inconsistent.json.result.isError, true);
  api.route(url, { json: snapshot });
  const success = await app.request("/mcp", { token, body: call(distribution) });
  assert.equal(success.json.result.structuredContent.cacheHit, false);
  assert.equal(api.countRequests(url), 4);
  assert.doesNotMatch(JSON.stringify(app.parsedLogs()), /test-internal/);
  assert.ok(app.parsedLogs().some((event) => event.event === "tool_upstream_failed"));
});
