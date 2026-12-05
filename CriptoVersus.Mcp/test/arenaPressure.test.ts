import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import BetterSqlite3 from "better-sqlite3";
import { mapGa4Event } from "../src/audit/ga4.js";
import { loadConfig } from "../src/config.js";
import { MockApiServer } from "./helpers/mockApi.js";
import { mcpRequest, startTestApp } from "./helpers/testApp.js";

const path = "/internal/arena-pressure/matches/1/summary";
const key = "test-arena-read-key";
const pressure = "get_arena_pressure";
const dominance = "get_market_dominance";
const observed = "2026-12-01T11:59:58Z";
const generated = "2026-12-01T12:00:00Z";
const assetA = {
  symbol: "BTCUSDT", pressurePercent: 60, variationPercent: 0.8,
  marketSource: "currency_ticker", observedAtUtc: observed, quoteVolume24h: "1200000.0000000001", quoteCurrency: "USDT"
};
const assetB = { ...assetA, symbol: "ETHUSDT", pressurePercent: 40, variationPercent: 0.3 };
const live = {
  matchId: 1, matchStatus: "Ongoing", phase: "live", coverage: "both_assets",
  generatedAtUtc: generated, asOfUtc: generated, marketObservedAtUtc: observed, scoreUpdatedAtUtc: null, assetA, assetB,
  components: { scoreA: 1, scoreB: 0, leaderSymbol: "BTCUSDT", momentumOwnerSymbol: "BTCUSDT", competitiveness: 74, effectiveHotScore: 74 }
};
const missingAsset = {
  observedAtUtc: null, marketSource: null, variationPercent: null, quoteVolume24h: null, quoteCurrency: null
};
const call = (name: string, matchId: unknown = 1) => mcpRequest("tools/call", { name, arguments: { matchId } });

async function fixture(t: TestContext, env: Record<string, string> = {}) {
  const api = new MockApiServer();
  api.route(path, (req) => req.headers["x-arena-pressure-read-key"] === key && !req.headers.authorization
    ? { json: { ...live, hidden: key } } : { status: 401 });
  const apiBaseUrl = await api.start();
  t.after(() => api.stop());
  const audit: Parameters<typeof mapGa4Event>[0][] = [];
  const app = await startTestApp({
    apiBaseUrl, onAudit: event => audit.push(event),
    env: {
      MCP_PUBLIC_ENABLED: "true",
      MCP_FUTURES_MULTIVERSE_ENABLED: "true", MCP_FUTURES_MULTIVERSE_INTERNAL_KEY: "test-futures-key",
      MCP_WHALE_OCEAN_ENABLED: "true", MCP_WHALE_OCEAN_INTERNAL_KEY: "test-whale-key",
      MCP_ARENA_PRESSURE_ENABLED: "true", MCP_ARENA_PRESSURE_INTERNAL_KEY: key, ...env
    }
  });
  t.after(() => app.close());
  return { api, app, audit };
}

test("Arena Pressure exposes five public and ten token tools with schemas and localized discovery", async t => {
  const { app, api } = await fixture(t);
  for (const [token, count] of [[undefined, 5], [app.createWalletToken(), 10]] as const) {
    const result = await app.request("/mcp", { token, body: mcpRequest("tools/list") });
    const tools = result.json.result.tools as { name: string; inputSchema: { required: string[] };
      outputSchema: { type: string }; annotations: { readOnlyHint: boolean } }[];
    assert.equal(tools.length, count);
    assert.equal(tools.some(item => item.name === dominance), Boolean(token));
    const tool = tools.find(item => item.name === (token ? dominance : pressure))!;
    assert.deepEqual(tool.inputSchema.required, ["matchId"]);
    assert.equal(tool.outputSchema.type, "object");
    assert.equal(tool.annotations.readOnlyHint, true);
  }
  assert.match((await app.request("/")).text, /Public tools<\/dt><dd>05/);
  assert.match((await app.request("/")).text, /MCP tools<\/dt><dd>10/);
  assert.match((await app.request("/app.js")).text, /Pressão visual e cobertura dos dados/);
  assert.match((await app.request("/llms.txt")).text, /get_arena_pressure[\s\S]+get_market_dominance/);
  const denied = await app.request("/mcp", { body: call(dominance) });
  assert.ok(denied.json.error || denied.json.result?.isError);
  const invalid = await app.request("/mcp", { body: call(pressure, "1") });
  assert.ok(invalid.json.error || invalid.json.result?.isError);
  assert.equal(api.countRequests(path), 0);
});

test("Arena Pressure tools share a cached snapshot without exposing detail in public results", async t => {
  const { api, app, audit } = await fixture(t);
  const token = app.createWalletToken();
  const [summary, detail] = await Promise.all([
    app.request("/mcp", { body: call(pressure) }),
    app.request("/mcp", { token, body: call(dominance) })
  ]);
  const a = summary.json.result.structuredContent;
  const b = detail.json.result.structuredContent;
  assert.equal(api.countRequests(path), 1);
  assert.deepEqual([a.cacheHit, b.cacheHit].sort(), [false, true]);
  assert.equal(a.freshness, "current");
  assert.equal(a.dominantSide, "asset_a");
  assert.equal(a.differencePercentagePoints, 20);
  assert.equal(a.assetA.pressurePercent + a.assetB.pressurePercent, 100);
  assert.equal(a.assetA.variationPercent, undefined);
  assert.equal(a.assetA.quoteVolume24h, undefined);
  assert.equal(a.components, undefined);
  assert.equal(b.assetA.quoteVolume24h, "1200000.0000000001");
  assert.equal(b.assetA.quoteCurrency, "USDT");
  assert.equal(b.inputMode, "match_only");
  assert.match(b.publicUrls.pt, /\/pt\/tv\/pressure\/1\/btc-vs-eth$/);
  for (const [name, response] of [[pressure, summary], [dominance, detail]] as const) {
    assert.deepEqual(JSON.parse(response.json.result.content[0].text), response.json.result.structuredContent);
    const record = audit.find(item => item.event === "tool_execution_succeeded" && item.toolName === name);
    assert.ok(record);
    assert.equal(mapGa4Event(record, "test")?.params.tool_name, name);
    assert.doesNotMatch(response.text, /test-arena-read-key/);
  }
  assert.doesNotMatch(JSON.stringify(app.parsedLogs()), /test-arena-read-key/);
  const db = new BetterSqlite3(app.config.tokenDbPath, { readonly: true });
  try {
    const rows = db.prepare("SELECT tool_name FROM audit_events WHERE event = 'tool_execution_succeeded' ORDER BY tool_name").all();
    assert.deepEqual(rows, [{ tool_name: pressure }, { tool_name: dominance }]);
  } finally {
    db.close();
  }
  app.clock.advanceMs(10_001);
  const after = await app.request("/mcp", { token, body: call(dominance) });
  assert.equal(after.json.result.structuredContent.cacheHit, false);
  assert.equal(api.countRequests(path), 2);
});

test("Arena Pressure preserves nulls, partial inputs, stale live data and reconstructed final provenance", async t => {
  const { api, app } = await fixture(t);
  const token = app.createWalletToken();
  const query = async (value: unknown) => {
    app.clock.advanceMs(10_001);
    api.route(path, () => ({ json: value }));
    return (await app.request("/mcp", { token, body: call(dominance) })).json.result.structuredContent;
  };
  const absent = await query({
    ...live, coverage: "unavailable", components: null, marketObservedAtUtc: null,
    assetA: { ...assetA, ...missingAsset, pressurePercent: null },
    assetB: { ...assetB, ...missingAsset, pressurePercent: null }
  });
  assert.equal(absent.dominantSide, null);
  assert.equal(absent.freshness, "unavailable");
  app.clock.advanceMs(120_000);
  const partial = await query({ ...live, coverage: "partial", marketObservedAtUtc: null, assetB: { ...assetB, ...missingAsset } });
  assert.equal(partial.assetB.variationPercent, null);
  assert.equal(partial.coverage, "partial");
  assert.equal(partial.freshness, "stale");
  const final = await query({
    ...live, matchStatus: "Completed", phase: "reconstructed_final",
    assetA: { ...assetA, marketSource: "match_metric_snapshot" },
    assetB: { ...assetB, marketSource: "match_metric_snapshot" }
  });
  assert.equal(final.freshness, "historical");
  assert.equal(final.assetA.marketSource, "match_metric_snapshot");
});

test("Arena Pressure feature defaults off and dominance remains denied in open development", async t => {
  assert.equal(loadConfig({ CRIPTO_VERSUS_API_BASE_URL: "http://localhost" }).arenaPressure.enabled, false);
  assert.throws(() => loadConfig({
    CRIPTO_VERSUS_API_BASE_URL: "http://localhost", MCP_ARENA_PRESSURE_ENABLED: "true"
  }), /dedicated/);
  const disabled = await fixture(t, { MCP_ARENA_PRESSURE_ENABLED: "false" });
  const listing = await disabled.app.request("/mcp", { body: mcpRequest("tools/list") });
  assert.equal(listing.json.result.tools.length, 4);
  for (const route of ["/", "/llms.txt"]) assert.doesNotMatch((await disabled.app.request(route)).text, /get_arena_pressure|get_market_dominance/);
  const open = await fixture(t, { NODE_ENV: "development", MCP_AUTH_TOKEN: "", MCP_PUBLIC_ENABLED: "false" });
  const denied = await open.app.request("/mcp", { body: call(dominance) });
  assert.ok(denied.json.error || denied.json.result?.isError);
  assert.equal(open.api.countRequests(path), 0);
});

test("Arena Pressure rejects inconsistent response units and redacts upstream failures", async t => {
  const { api, app } = await fixture(t);
  const token = app.createWalletToken();
  for (const response of [{ json: { ...live, assetB: { ...assetB, pressurePercent: 55 } } }, { status: 503, json: { error: key } }]) {
    api.route(path, () => response);
    const failed = await app.request("/mcp", { token, body: call(dominance) });
    assert.equal(failed.json.result.isError, true);
    assert.doesNotMatch(failed.text, /test-arena-read-key/);
  }
  api.route(path, () => ({ json: live }));
  const recovered = await app.request("/mcp", { token, body: call(dominance) });
  assert.equal(recovered.json.result.structuredContent.cacheHit, false);
  assert.equal(api.countRequests(path), 3);
});

test("Arena Pressure and market dominance preserve Unicode market symbols", async t => {
  const { app, api } = await fixture(t);
  const symbol = "\u5e01\u5b89\u4eba\u751fUSDT";
  api.route(path, { json: {
    ...live, assetA: { ...assetA, symbol },
    components: { ...live.components, leaderSymbol: symbol, momentumOwnerSymbol: symbol }
  } });
  for (const [name, token] of [[pressure, undefined], [dominance, app.createWalletToken()]] as const) {
    const { json } = await app.request("/mcp", { token, body: call(name) });
    const data = json.result.structuredContent;
    assert.equal(data.assetA.symbol, symbol);
    assert.match(data.publicUrls.zh, /\/zh\/tv\/pressure\/1\/%E5%B8%81%E5%AE%89%E4%BA%BA%E7%94%9F-vs-eth$/);
    if (token) {
      assert.equal(data.components.leaderSymbol, symbol);
      assert.equal(data.components.momentumOwnerSymbol, symbol);
    }
  }
});
