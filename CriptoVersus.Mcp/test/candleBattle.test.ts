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

test("Candle Battle preserves Unicode in both tools and in the localized links for match 48113", async t => {
  const { api, app } = await fixture(t);
  // Captured summary from homologation. The detailed rounds below are synthetic.
  const captured = {
    matchId: 48113, matchStatus: "Completed", leftSymbol: "\u5e01\u5b89\u4eba\u751fUSDT", rightSymbol: "USD1USDT",
    scoreLeft: 11, scoreRight: 7, result: "left", final: true, feedStatus: "finished", phase: "finished",
    completedRounds: 18, expectedRounds: 18, currentRound: null, coverage: "complete",
    matchStartTimeMs: 1796476166289, matchEndTimeMs: 1796481568910, observedAtMs: 1796481575858,
    generatedAtMs: 1796486823744, elapsedSeconds: 5133, remainingSeconds: 0,
    freshness: "historical", source: "candle_battles_round_and_state"
  };
  const firstOpen = Math.floor(captured.matchStartTimeMs / duration) * duration;
  const history = histories.map((item, i) => {
    const left = i < 11;
    return {
      ...item, startTimeMs: firstOpen + i * duration, endTimeMs: firstOpen + (i + 1) * duration,
      confirmedAtMs: Math.min(firstOpen + (i + 1) * duration + 1500, captured.observedAtMs),
      winner: left ? "left" : "right", pointLeft: Number(left), pointRight: Number(!left),
      scoreLeft: Math.min(i + 1, 11), scoreRight: Math.max(i - 10, 0),
      returnLeftPercent: left ? 2 : -2
    };
  });
  const summary48113 = summaryPath.replace("/1/", "/48113/");
  const rounds48113 = roundsPath.replace("/1/", "/48113/");
  api.route(summary48113, { json: captured });
  api.route(rounds48113, { json: { summary: captured, offset: 0, limit: 50, nextOffset: null, rounds: history } });
  const token = app.createWalletToken();

  const denied = await app.request("/mcp", { body: call(roundsTool, { matchId: 48113 }) });
  assert.ok(denied.json.error || denied.json.result?.isError);
  assert.equal(api.countRequests(rounds48113), 0);

  for (const [tool, credential] of [[summaryTool, undefined], [roundsTool, token]] as const) {
    const response = await app.request("/mcp", { token: credential, body: call(tool, { matchId: 48113 }) });
    const result = response.json.result;
    assert.ok(result.structuredContent, JSON.stringify(result));
    const data = result.structuredContent;
    assert.equal(data.leftSymbol, captured.leftSymbol);
    assert.equal(data.rightSymbol, captured.rightSymbol);
    assert.equal(data.winnerSymbol, captured.leftSymbol);
    assert.deepEqual(JSON.parse(result.content[0].text), data);
    assert.equal(data.rounds?.length, tool === roundsTool ? 18 : undefined);
    for (const culture of ["en", "pt", "zh"]) {
      const path = new URL(data.publicUrls[culture]).pathname;
      assert.equal(path, `/${culture}/tv/candle/48113/%E5%B8%81%E5%AE%89%E4%BA%BA%E7%94%9F-vs-usd1`);
      assert.equal(decodeURIComponent(path), `/${culture}/tv/candle/48113/\u5e01\u5b89\u4eba\u751f-vs-usd1`);
    }
  }
});

test("Candle Battle accepts Latin and digit-starting symbols and logs only contract metadata", async t => {
  const { api, app } = await fixture(t);
  const token = app.createWalletToken();
  for (const leftSymbol of ["", "A", "A".repeat(31), "BTC USDT", "BTCUSDT\n", "BTC\u0000USDT",
    "BTC\u202eUSDT", "<BTC>", "../BTC", "BTC%2FUSDT", "BTC_USDT", "BTC\u{1F680}"]) {
    api.route(summaryPath, { json: { ...live, leftSymbol, hidden: "payload-marker" } });
    const response = await app.request("/mcp", { token, body: call(summaryTool) });
    assert.equal(response.json.result.isError, true, JSON.stringify(leftSymbol));
    assert.equal(response.json.result.content[0].text, "Unable to read the Candle Battle snapshot.");
  }
  const events = app.parsedLogs().filter(entry => entry.event === "upstream_contract_rejected");
  assert.equal(events.length, 12);
  assert.ok(events.every(entry => entry.field === "leftSymbol"));
  assert.ok(events.some(entry => entry.reason === "regex"));
  assert.doesNotMatch(JSON.stringify(events), /payload-marker|BTC|candle-test-key/);
  api.route(summaryPath, { status: 503 });
  assert.equal((await app.request("/mcp", { token, body: call(summaryTool) })).json.result.isError, true);
  assert.equal(app.parsedLogs().filter(entry => entry.event === "upstream_contract_rejected").length, 12);

  api.route(summaryPath, { json: { ...live, leftSymbol: "1000SATSUSDT", rightSymbol: "BTCUSDT" } });
  const recovered = await app.request("/mcp", { token, body: call(summaryTool) });
  assert.equal(recovered.json.result.structuredContent.leftSymbol, "1000SATSUSDT");
  assert.equal(recovered.json.result.structuredContent.rightSymbol, "BTCUSDT");
  assert.match(recovered.json.result.structuredContent.publicUrls.en, /1000sats-vs-btc$/);
});
