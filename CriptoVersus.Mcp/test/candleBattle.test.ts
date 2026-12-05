import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";

import { mapGa4Event } from "../src/audit/ga4.js";
import { loadConfig } from "../src/config.js";
import { MockApiServer } from "./helpers/mockApi.js";
import { mcpRequest, startTestApp } from "./helpers/testApp.js";

const summaryTool = "get_candle_battle";
const roundsTool = "get_candle_battle_rounds";
const summaryPath = "/internal/candle-battle/matches/1/summary";
const roundsPath = "/internal/candle-battle/matches/1/rounds";
const key = "candle-test-key";
const start = Date.parse("2026-12-01T12:00:00Z");
const duration = 300_000;
const live = {
  matchId: 1, matchStatus: "Ongoing", leftSymbol: "BTCUSDT", rightSymbol: "ETHUSDT",
  scoreLeft: 1, scoreRight: 0, result: null, final: false, feedStatus: "live", phase: "live",
  completedRounds: 1, expectedRounds: 18, currentRound: 2, coverage: "partial",
  matchStartTimeMs: start, matchEndTimeMs: null, observedAtMs: start + duration,
  generatedAtMs: start + duration + 1000, elapsedSeconds: 301, remainingSeconds: 5099,
  freshness: "current", source: "candle_battles_round_and_state"
};
const histories = Array.from({ length: 18 }, (_, i) => ({
  roundNumber: i + 1, startTimeMs: start + i * duration, endTimeMs: start + (i + 1) * duration,
  confirmedAtMs: start + (i + 1) * duration + 1500, winner: i % 2 === 0 ? "left" : "right",
  state: "confirmed", pointLeft: i % 2 === 0 ? 1 : 0, pointRight: i % 2,
  scoreLeft: Math.ceil((i + 1) / 2), scoreRight: Math.floor((i + 1) / 2),
  ruleVersion: "return-v1-pct-strength-tiebreak", returnLeftPercent: i % 2 === 0 ? 2 : -2, returnRightPercent: 0
}));
const final = {
  ...live, matchStatus: "Completed", result: "draw", final: true, feedStatus: "finished", phase: "finished",
  completedRounds: 18, scoreLeft: 9, scoreRight: 9, currentRound: null, coverage: "complete",
  matchEndTimeMs: start + 18 * duration, observedAtMs: start + 18 * duration + 1500,
  generatedAtMs: start + 18 * duration + 2500, elapsedSeconds: 5400, remainingSeconds: 0, freshness: "historical"
};
const call = (name: string, args: Record<string, unknown> = {}) =>
  mcpRequest("tools/call", { name, arguments: { matchId: 1, ...args } });

async function fixture(t: TestContext, env: Record<string, string> = {}) {
  const api = new MockApiServer();
  const apiBaseUrl = await api.start();
  t.after(() => api.stop());
  for (const [path, json] of [
    [summaryPath, { ...live, rounds: histories.slice(0, 1) }],
    [roundsPath, { summary: final, offset: 0, limit: 50, nextOffset: null, rounds: histories }]
  ] as const) {
    api.route(path, req => req.headers["x-candle-battle-read-key"] === key && !req.headers.authorization
      ? { json, delayMs: 20 } : { status: 401 });
  }
  const audit: Parameters<typeof mapGa4Event>[0][] = [];
  const app = await startTestApp({
    apiBaseUrl, onAudit: event => audit.push(event), env: {
      MCP_PUBLIC_ENABLED: "true",
      MCP_FUTURES_MULTIVERSE_ENABLED: "true", MCP_FUTURES_MULTIVERSE_INTERNAL_KEY: "test-multiverse-key",
      MCP_WHALE_OCEAN_ENABLED: "true", MCP_WHALE_OCEAN_INTERNAL_KEY: "test-whale-key",
      MCP_ARENA_PRESSURE_ENABLED: "true", MCP_ARENA_PRESSURE_INTERNAL_KEY: "test-arena-key",
      MCP_CANDLE_BATTLE_ENABLED: "true", MCP_CANDLE_BATTLE_INTERNAL_KEY: key, ...env
    }
  });
  t.after(() => app.close());
  return { api, app, audit };
}

test("Candle Battle counts, portal and personal-token access", async t => {
  const { app, api } = await fixture(t);
  for (const [token, count] of [[undefined, 6], [app.createWalletToken(), 12]] as const) {
    const { json } = await app.request("/mcp", { token, body: mcpRequest("tools/list") });
    assert.equal(json.result.tools.length, count);
    assert.equal(json.result.tools.some((x: { name: string }) => x.name === roundsTool), Boolean(token));
  }
  assert.match((await app.request("/")).text, /Public tools<\/dt><dd>06/);
  assert.match((await app.request("/app.js")).text, /Rodadas confirmadas/);
  assert.match((await app.request("/llms.txt")).text, /get_candle_battle_rounds/);
  const denied = await app.request("/mcp", { body: call(roundsTool) });
  assert.ok(denied.json.error || denied.json.result?.isError);
  assert.equal(api.requestCount, 0);
});

test("Candle Battle defaults off and denies anonymous callers in open development", async t => {
  assert.equal(loadConfig({ CRIPTO_VERSUS_API_BASE_URL: "http://localhost" }).candleBattle.enabled, false);
  const open = await fixture(t, { NODE_ENV: "development", MCP_AUTH_TOKEN: "", MCP_PUBLIC_ENABLED: "false" });
  const denied = await open.app.request("/mcp", { body: call(roundsTool) });
  assert.ok(denied.json.error || denied.json.result?.isError);
  assert.equal(open.api.requestCount, 0);
  const disabled = await fixture(t, { MCP_CANDLE_BATTLE_ENABLED: "false" });
  assert.doesNotMatch((await disabled.app.request("/llms.txt")).text, /get_candle_battle/);
});

test("Candle Battle isolates its caches, deduplicates concurrent reads and pages confirmed rounds", async t => {
  const { api, app, audit } = await fixture(t);
  const token = app.createWalletToken();
  const responses = await Promise.all([
    app.request("/mcp", { body: call(summaryTool) }),
    app.request("/mcp", { token, body: call(roundsTool, { limit: 1, offset: 16 }) }),
    app.request("/mcp", { token, body: call(roundsTool, { limit: 1, offset: 17 }) })
  ]);
  const [summary, first, last] = responses.map(response => response.json.result.structuredContent);
  assert.equal(summary.rounds, undefined);
  assert.equal(summary.final, false);
  assert.equal(summary.result, null);
  assert.deepEqual(Object.keys(summary.publicUrls).sort(), ["en", "pt", "zh"]);
  assert.match(summary.publicUrls.zh, /\/zh\/tv\/candle\/1\/btc-vs-eth$/);
  assert.equal(first.result, "draw");
  assert.equal(first.nextOffset, 17);
  assert.deepEqual(first.rounds, [histories[16]]);
  assert.equal(last.nextOffset, null);
  assert.deepEqual(last.rounds, [histories[17]]);
  assert.deepEqual([first.cacheHit, last.cacheHit].sort(), [false, true]);
  assert.equal(api.countRequests(summaryPath), 1);
  assert.equal(api.countRequests(roundsPath), 1);
  for (const { json } of responses)
    assert.deepEqual(JSON.parse(json.result.content[0].text), json.result.structuredContent);
  for (const tool of [summaryTool, roundsTool]) {
    const event = audit.find(item => item.event === "tool_execution_succeeded" && item.toolName === tool)!;
    assert.equal(mapGa4Event(event, "test")?.params.tool_name, tool);
  }
  assert.doesNotMatch(JSON.stringify(app.parsedLogs()), /candle-test-key/);
  app.clock.advanceMs(10_001);
  const refreshed = await app.request("/mcp", { body: call(summaryTool) });
  assert.equal(refreshed.json.result.structuredContent.cacheHit, false);
  assert.equal(api.countRequests(summaryPath), 2);
});

test("Candle Battle validates arguments and never caches upstream failures or excess history", async t => {
  const { api, app } = await fixture(t, { MCP_API_TIMEOUT_MS: "200" });
  const token = app.createWalletToken();
  for (const args of [{ matchId: -1 }, { offset: 19 }, { limit: 51 }, { limit: 1.5 }]) {
    const response = await app.request("/mcp", { token, body: call(roundsTool, args) });
    assert.ok(response.json.error || response.json.result?.isError);
  }
  assert.equal(api.requestCount, 0);
  for (const response of [
    { status: 404 }, { status: 503, json: { error: key } },
    { delayMs: 400, json: {} }, { text: "x".repeat(17_000) },
    { json: { summary: final, offset: 0, limit: 50, nextOffset: null, rounds: [...histories, histories[0]] } }
  ]) {
    api.route(roundsPath, response);
    const failed = await app.request("/mcp", { token, body: call(roundsTool) });
    assert.equal(failed.json.result.isError, true);
    assert.doesNotMatch(failed.text, /candle-test-key/);
  }
  api.route(roundsPath, { json: { summary: final, offset: 0, limit: 50, nextOffset: null, rounds: histories } });
  const recovered = await app.request("/mcp", { token, body: call(roundsTool) });
  assert.equal(recovered.json.result.structuredContent.cacheHit, false);
});
