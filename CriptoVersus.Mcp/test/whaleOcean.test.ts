import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import BetterSqlite3 from "better-sqlite3";

import { mapGa4Event } from "../src/audit/ga4.js";
import { loadConfig } from "../src/config.js";
import { MockApiServer } from "./helpers/mockApi.js";
import { mcpRequest, startTestApp } from "./helpers/testApp.js";

const activity = "get_whale_activity";
const flow = "get_money_flow";
const path = "/internal/whale-ocean/matches/1/summary";
const key = "test-whale-read-key";
const complete = { status: "complete", coveredAggTradeCount: 5 };
const unavailable = { status: "unavailable", coveredAggTradeCount: null };
const categories = {
  buy: { small: 1, medium: 0, large: 0, shark: 1, whale: 1 },
  sell: { small: 0, medium: 1, large: 1, shark: 0, whale: 0 }
};
const asset = {
  symbol: "BTCUSDT", lastEventAtUtc: "2026-12-01T11:59:58Z",
  aggTradeCount: 5, excludedBatchCount: 0, partialBatchCount: 0,
  financialCoverage: complete, classificationCoverage: complete, financialDominance: "buy",
  visualPoints: 92, categories, quoteCurrency: "USDT", takerBuyQuote: "1100001.0000000001",
  takerSellQuote: "11000", netQuote: "1089001.0000000001", takerBuyShare: 0.990099, takerSellShare: 0.009901
};
const snapshot = {
  matchId: 1, windowKind: "live", windowStartUtc: "2026-12-01T11:59:30Z",
  windowEndUtc: "2026-12-01T12:00:00Z", generatedAtUtc: "2026-12-01T12:00:00Z",
  assets: [asset, { ...asset, symbol: "ETHUSDT" }],
  oceanControl: { assetAPercent: 50, assetBPercent: 50 }
};
const call = (name: string, matchId: unknown = 1) => mcpRequest("tools/call", { name, arguments: { matchId } });

async function fixture(t: TestContext, env: Record<string, string> = {}) {
  const api = new MockApiServer();
  api.route(path, (request) => request.headers["x-whale-ocean-read-key"] === key && !request.headers.authorization
    ? { json: { ...snapshot, internalSecret: key } }
    : { status: 401 });
  const apiBaseUrl = await api.start();
  t.after(() => api.stop());
  const audit: Parameters<typeof mapGa4Event>[0][] = [];
  const app = await startTestApp({
    apiBaseUrl, onAudit: (event) => { audit.push(event); },
    env: {
      MCP_WHALE_OCEAN_ENABLED: "true", MCP_WHALE_OCEAN_INTERNAL_KEY: key, MCP_PUBLIC_ENABLED: "true",
      MCP_FUTURES_MULTIVERSE_ENABLED: "true", MCP_FUTURES_MULTIVERSE_INTERNAL_KEY: "test-multiverse-key",
      ...env
    }
  });
  t.after(() => app.close());
  return { api, app, audit };
}

test("Whale Ocean uses the gated catalog, localized portal and MCP schemas", async (t) => {
  const { app } = await fixture(t);
  for (const [token, expected] of [[undefined, 4], [app.createWalletToken(), 8]] as const) {
    const list = await app.request("/mcp", { token, body: mcpRequest("tools/list") });
    const tools: Array<{name: string; inputSchema: {required: string[]}; outputSchema: {type: string}; annotations: {readOnlyHint: boolean}}> =
      list.json.result.tools;
    assert.equal(tools.length, expected);
    assert.equal(tools.some(({ name }) => name === flow), Boolean(token));
    const item = tools.find(({ name }) => name === (token ? flow : activity));
    assert.deepEqual(item?.inputSchema.required, ["matchId"]);
    assert.equal(item?.outputSchema.type, "object");
    assert.equal(item?.annotations.readOnlyHint, true);
  }
  const page = (await app.request("/")).text;
  assert.match(page, /MCP tools<\/dt><dd>08/);
  assert.match(page, /Public tools<\/dt><dd>04/);
  assert.match(page, /data-i18n="whaleFlowDescription"/);
  assert.match((await app.request("/app.js")).text, /Volume agressor e fluxo financeiro/);
  assert.match((await app.request("/llms.txt")).text, /get_whale_activity[\s\S]*get_money_flow/);
});

test("Concurrent public and token calls share a safe snapshot and audit both outcomes", async (t) => {
  const { api, app, audit } = await fixture(t);
  const token = app.createWalletToken();
  const [summary, detailed] = await Promise.all([
    app.request("/mcp", { body: call(activity) }),
    app.request("/mcp", { token, body: call(flow) })
  ]);
  const publicData = summary.json.result.structuredContent;
  const privateData = detailed.json.result.structuredContent;
  assert.equal(api.countRequests(path), 1);
  assert.deepEqual([publicData.cacheHit, privateData.cacheHit].sort(), [false, true]);
  assert.deepEqual(publicData.assets[0].largeTradeCounts, { large: 1, shark: 1, whale: 1 });
  assert.equal(publicData.assets[0].takerBuyQuote, undefined);
  assert.equal(privateData.assets[0].takerBuyQuote, "1100001.0000000001");
  assert.equal(privateData.assets[0].quoteCurrency, "USDT");
  assert.deepEqual(privateData.assets[0].categories, categories);
  assert.match(publicData.publicUrls.pt, /\/pt\/tv\/whale-ocean\/1\/btc-vs-eth$/);
  for (const [tool, response] of [[activity, summary], [flow, detailed]] as const) {
    assert.deepEqual(JSON.parse(response.json.result.content[0].text), response.json.result.structuredContent);
    const record = audit.find((event) => event.toolName === tool && event.event === "tool_execution_succeeded");
    assert.ok(record);
    assert.equal(mapGa4Event(record, "test")?.params.tool_name, tool);
    assert.doesNotMatch(response.text, /test-whale-read-key|127\.0\.0\.1/);
  }
  assert.equal(app.store.getDailyUsage("public:global", "2026-12-01")?.tool_calls, 1);
  const auditDb = new BetterSqlite3(app.config.tokenDbPath, { readonly: true });
  try {
    const persisted = auditDb.prepare(
      "SELECT tool_name FROM audit_events WHERE event = 'tool_execution_succeeded' ORDER BY tool_name"
    ).all();
    assert.deepEqual(persisted, [{ tool_name: flow }, { tool_name: activity }]);
    assert.doesNotMatch(JSON.stringify(auditDb.prepare("SELECT * FROM audit_events").all()), /test-whale-read-key|1100001/);
  } finally {
    auditDb.close();
  }
  assert.doesNotMatch(JSON.stringify([audit, app.parsedLogs()]), /test-whale-read-key|1100001/);
  app.clock.advanceMs(10_001);
  const refreshed = await app.request("/mcp", { body: call(activity) });
  assert.equal(refreshed.json.result.structuredContent.cacheHit, false);
  assert.equal(api.countRequests(path), 2);
});

test("Money flow is forbidden anonymously, including open development mode", async (t) => {
  const { app, api, audit } = await fixture(t, {
    NODE_ENV: "development", MCP_AUTH_TOKEN: "", MCP_PUBLIC_ENABLED: "false"
  });
  const listing = await app.request("/mcp", { body: mcpRequest("tools/list") });
  assert.ok(listing.json.result.tools.some(({ name }: {name: string}) => name === activity));
  assert.ok(!listing.json.result.tools.some(({ name }: {name: string}) => name === flow));
  const denied = await app.request("/mcp", { body: call(flow) });
  assert.ok(denied.json.error || denied.json.result?.isError);
  assert.equal(api.countRequests(path), 0);
  assert.ok(audit.some((event) => event.toolName === flow && event.event === "tool_forbidden"));
});

test("Whale Ocean is opt-in and its disabled tools are absent from discovery", async (t) => {
  assert.equal(loadConfig({ CRIPTO_VERSUS_API_BASE_URL: "http://localhost" }).whaleOcean.enabled, false);
  assert.throws(() => loadConfig({
    CRIPTO_VERSUS_API_BASE_URL: "http://localhost", MCP_WHALE_OCEAN_ENABLED: "true"
  }), /dedicated internal API credential/);
  const { app, api } = await fixture(t, { MCP_WHALE_OCEAN_ENABLED: "false" });
  const token = app.createWalletToken();
  const listing = await app.request("/mcp", { token, body: mcpRequest("tools/list") });
  assert.equal(listing.json.result.tools.length, 6);
  for (const route of ["/", "/llms.txt"]) assert.doesNotMatch((await app.request(route)).text, /get_whale_activity|get_money_flow/);
  const disabled = await app.request("/mcp", { token, body: call(activity) });
  assert.ok(disabled.json.error || disabled.json.result?.isError);
  assert.equal(api.countRequests(path), 0);
});

test("Whale Ocean distinguishes unavailable, stale and final windows", async (t) => {
  const { api, app } = await fixture(t);
  const missing = {
    ...asset, lastEventAtUtc: null, aggTradeCount: null, financialCoverage: unavailable,
    classificationCoverage: unavailable, categories: null, visualPoints: null, financialDominance: null,
    takerBuyQuote: null, takerSellQuote: null, netQuote: null, takerBuyShare: null, takerSellShare: null
  };
  const token = app.createWalletToken();
  api.route(path, () => ({ json: { ...snapshot, assets: [missing], oceanControl: null } }));
  const absent = await app.request("/mcp", { token, body: call(flow) });
  assert.equal(absent.json.result.structuredContent.freshness, "unavailable");
  assert.equal(absent.json.result.structuredContent.assets[0].netQuote, null);
  app.clock.advanceMs(20_000);
  api.route(path, () => ({ json: snapshot }));
  const stale = await app.request("/mcp", { token, body: call(flow) });
  assert.equal(stale.json.result.structuredContent.freshness, "stale");
  app.clock.advanceMs(11_000);
  api.route(path, () => ({ json: { ...snapshot, windowKind: "final" } }));
  const final = await app.request("/mcp", { token, body: call(flow) });
  assert.equal(final.json.result.structuredContent.freshness, "historical");
});

test("Invalid matches, oversize payloads and upstream failures never leak or populate the cache", async (t) => {
  const { api, app, audit } = await fixture(t);
  const token = app.createWalletToken();
  const invalid = await app.request("/mcp", { token, body: call(flow, 0) });
  assert.ok(invalid.json.error || invalid.json.result?.isError);
  assert.equal(api.countRequests(path), 0);
  for (const response of [
    { status: 503, json: { error: key } },
    { json: { ...snapshot, assets: [asset, asset, asset] } },
    { json: { ...snapshot, assets: [{ ...asset, financialCoverage: { status: "partial", coveredAggTradeCount: 3 } }] } },
    { json: { ...snapshot, padding: "x".repeat(9000) } }
  ]) {
    api.route(path, () => response);
    const failed = await app.request("/mcp", { token, body: call(flow) });
    assert.equal(failed.json.result.isError, true);
    assert.doesNotMatch(failed.text, /test-whale-read-key|1100001/);
  }
  api.route(path, () => ({ json: snapshot }));
  const recovered = await app.request("/mcp", { token, body: call(flow) });
  assert.equal(recovered.json.result.structuredContent.cacheHit, false);
  assert.equal(api.countRequests(path), 5);
  assert.equal(audit.filter((event) => event.event === "tool_upstream_failed").length, 4);
});

test("Whale activity and money flow preserve Unicode market symbols", async t => {
  const { app, api } = await fixture(t);
  const symbol = "\u5e01\u5b89\u4eba\u751fUSDT";
  api.route(path, { json: { ...snapshot, assets: [{ ...asset, symbol }, snapshot.assets[1]] } });
  for (const [name, token] of [[activity, undefined], [flow, app.createWalletToken()]] as const) {
    const { json } = await app.request("/mcp", { token, body: call(name) });
    const data = json.result.structuredContent;
    assert.equal(data.assets[0].symbol, symbol);
    assert.match(data.publicUrls.zh, /\/zh\/tv\/whale-ocean\/1\/%E5%B8%81%E5%AE%89%E4%BA%BA%E7%94%9F-vs-eth$/);
  }
});
