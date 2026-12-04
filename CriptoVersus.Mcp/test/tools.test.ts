import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";

import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";

import { MockApiServer } from "./helpers/mockApi.js";
import { mcpRequest, startTestApp, type TestApp } from "./helpers/testApp.js";

const ONGOING_MATCH = {
  matchId: 5,
  teamA: "BTCUSDT",
  teamB: "ETHUSDT",
  scoreA: 2,
  scoreB: 1,
  status: "Ongoing",
  elapsedMinutes: 45,
  remainingMinutes: 45,
  startTime: "2026-12-01T11:00:00Z",
  scheduledEndTimeUtc: "2026-12-01T12:30:00Z",
  scoreUpdatedAtUtc: "2026-12-01T11:40:00Z",
  pctA: 1.5,
  pctB: -0.7
};

const COMPLETED_MATCH = {
  matchId: 6,
  teamA: "SOLUSDT",
  teamB: "BNBUSDT",
  scoreA: 3,
  scoreB: 3,
  status: "Completed",
  elapsedMinutes: 90,
  remainingMinutes: 0
};

function assertToolFailure(body: any): void {
  const failed =
    body?.result?.isError === true ||
    (body?.error !== undefined && body?.error !== null);
  assert.ok(failed, `expected a tool/JSON-RPC failure, got: ${JSON.stringify(body)}`);
}

function toolText(body: any): string {
  return body?.result?.content?.[0]?.text ?? "";
}

describe("MCP tools", () => {
  let api: MockApiServer;
  let app: TestApp;

  before(async () => {
    api = new MockApiServer();

    api.route("/api/matches", (req) => {
      const url = new URL(req.url ?? "/", "http://localhost");
      const take = Number(url.searchParams.get("take") ?? "50");
      return { json: [ONGOING_MATCH, COMPLETED_MATCH].slice(0, take) };
    });

    api.route("/api/social/hot-matches", {
      json: [
        {
          matchId: 7,
          homeSymbol: "BTCUSDT",
          awaySymbol: "ETHUSDT",
          homeGoals: 1,
          awayGoals: 0,
          status: "Ongoing",
          minute: 12,
          hotScore: 80,
          reason: "momentum",
          publicUrl: "https://www.criptoversus.example/match/7/btc-vs-eth"
        },
        {
          matchId: 8,
          homeSymbol: "XRPUSDT",
          awaySymbol: "ADAUSDT",
          homeGoals: 0,
          awayGoals: 0,
          status: "Ongoing",
          minute: 3,
          hotScore: 10,
          reason: "quiet",
          publicUrl: ""
        }
      ]
    });

    api.route("/api/matches/10", {
      json: {
        matchId: 10,
        teamA: "BTCUSDT",
        teamB: "ETHUSDT",
        teamAId: 1,
        teamBId: 2,
        scoreA: 2,
        scoreB: 2,
        status: "Completed",
        isFinished: true,
        startTime: "2026-12-01T10:00:00Z",
        endTime: "2026-12-01T11:30:00Z",
        scheduledEndTimeUtc: "2026-12-01T11:30:00Z",
        elapsedMinutes: 90,
        remainingMinutes: 0,
        pctA: 2.2,
        pctB: 2.1,
        quoteVolumeA: 1000000,
        quoteVolumeB: 900000,
        scoringRuleType: "PercentThreshold",
        candleBattleLeftWins: 4,
        candleBattleRightWins: 3,
        winnerTeamId: 1,
        winnerTeamSymbol: "BTCUSDT",
        endReasonCode: "TIME_LIMIT",
        totalPoolAmount: 500,
        totalWalletCount: 4,
        totalAmountTeamA: 300,
        totalAmountTeamB: 200,
        walletCountTeamA: 2,
        walletCountTeamB: 2,
        hasBetsOnBothSides: true
      }
    });

    api.route("/api/matches/10/score-events", {
      json: [
        {
          eventSequence: 1,
          teamSymbol: "BTCUSDT",
          ruleType: "PercentThreshold",
          eventType: "GOAL",
          points: 1,
          eventTimeUtc: "2026-12-01T10:30:00Z",
          description: "Threshold crossed"
        },
        {
          eventSequence: 2,
          teamSymbol: "ETHUSDT",
          ruleType: "ArenaPressure",
          eventType: "PRESSURE_GOAL",
          points: 1,
          eventTimeUtc: "2026-12-01T10:50:00Z",
          description: "Pressure bonus"
        },
        {
          eventSequence: 3,
          teamSymbol: "BTCUSDT",
          ruleType: "PercentThreshold",
          eventType: "GOAL",
          points: 1,
          eventTimeUtc: "2026-12-01T11:10:00Z",
          description: "Threshold crossed again"
        }
      ]
    });

    api.route("/api/matches/999", { status: 404, json: { error: "Not found" } });
    api.route("/api/matches/999/score-events", { status: 404, json: { error: "Not found" } });
    api.route("/api/matches/11", {
      json: {
        matchId: 11,
        status: "Ongoing",
        teamA: "BTCUSDT",
        teamB: "ETHUSDT",
        startTime: null,
        pctA: null,
        quoteVolumeB: null,
        winnerTeamId: null
      }
    });
    api.route("/api/matches/11/score-events", { json: [{ eventSequence: 1, eventTimeUtc: null }] });

    api.route("/api/stats/teams", {
      json: {
        items: Array.from({ length: 15 }, (_, index) => ({
          teamId: index + 1,
          symbol: `COIN${index + 1}USDT`,
          displaySymbol: `COIN${index + 1}`,
          displayName: `Coin ${index + 1}`,
          rank: index + 1,
          matches: 10,
          wins: 6,
          losses: 3,
          draws: 1,
          winRate: 60,
          averageScore: 2.5,
          totalScore: 25,
          currentStreak: "W2",
          momentum: "up",
          lastMatchUtc: index === 1 ? null : "2026-12-01T10:00:00Z"
        })),
        page: 1,
        pageSize: 25,
        totalItems: 15,
        totalPages: 1
      }
    });

    const baseUrl = await api.start();
    app = await startTestApp({ apiBaseUrl: baseUrl });
  });

  after(async () => {
    await app.close();
    await api.stop();
  });

  it("publishes schemas and preserves equivalent text and structured results for all four SDK calls", async () => {
    const client = new Client({ name: "tool-contract-test", version: "1.0.0" });
    const transport = new StreamableHTTPClientTransport(new URL("/mcp", app.baseUrl), {
      requestInit: { headers: { Authorization: `Bearer ${app.createWalletToken()}` } }
    });
    try {
      await client.connect(transport);
      const tools = (await client.listTools()).tools;
      assert.deepEqual(tools.map(({ name }) => name).sort(), [
        "get_hot_matches", "get_live_matches", "get_match_stats", "get_rankings"
      ]);
      for (const tool of tools) {
        assert.equal(tool.outputSchema?.type, "object");
        assert.ok(tool.outputSchema.required?.includes("cachedAt"));
        assert.equal(tool.annotations?.readOnlyHint, true);
        assert.equal(tool.annotations?.destructiveHint, false);
        assert.equal(tool.annotations?.idempotentHint, true);
        assert.equal(tool.annotations?.openWorldHint, true);
        for (const property of Object.values(tool.inputSchema.properties ?? {})) {
          assert.ok(property && typeof property === "object" && "description" in property);
        }

        const args = tool.name === "get_match_stats" ? { matchId: 10 } : {};
        const result = await client.callTool({ name: tool.name, arguments: args });
        assert.notEqual(result.isError, true);
        assert.ok(Array.isArray(result.content));
        const block = result.content[0];
        assert.equal(block.type, "text");
        assert.deepEqual(JSON.parse(block.text), result.structuredContent);
        if (tool.name === "get_match_stats") {
          assert.deepEqual(tool.inputSchema.required, ["matchId"]);
        } else if (tool.name === "get_rankings") {
          assert.equal(JSON.parse(block.text).rankings[1].lastMatchUtc, null);
        }
      }

      const sparse = await client.callTool({ name: "get_match_stats", arguments: { matchId: 11 } });
      assert.notEqual(sparse.isError, true);
      assert.ok(Array.isArray(sparse.content));
      const block = sparse.content[0];
      assert.equal(block.type, "text");
      const payload = JSON.parse(block.text);
      assert.equal(payload.match.startTimeUtc, null);
      assert.equal(payload.match.endTimeUtc, null);
      assert.equal(payload.match.pctA, null);
      assert.equal(payload.match.pctB, null);
      assert.equal(payload.match.quoteVolumeB, null);
      assert.equal(payload.match.winnerTeamId, null);
      assert.equal(payload.match.winnerTeamSymbol, null);
      assert.equal(payload.pool.totalPoolAmount, 0);
      assert.equal(payload.scoreEvents.recent[0].eventTimeUtc, null);
      assert.deepEqual(payload, sparse.structuredContent);
    } finally {
      await client.close();
    }
  });

  it("rejects invalid hot match thresholds and accepts both inclusive bounds", async () => {
    const token = app.createWalletToken();
    for (const minHotScore of [-1, 101, "50", 0, 100]) {
      const { json } = await app.request("/mcp", {
        token,
        body: mcpRequest("tools/call", { name: "get_hot_matches", arguments: { minHotScore } })
      });
      if (typeof minHotScore === "string" || minHotScore < 0 || minHotScore > 100) {
        assertToolFailure(json);
        assert.equal(json.result?.structuredContent, undefined);
      } else {
        assert.notEqual(json.result.isError, true);
        assert.equal(json.result.structuredContent.matches.length, minHotScore === 0 ? 2 : 0);
      }
    }
  });

  it("get_live_matches returns only ongoing matches with public URLs and respects limit", async () => {
    const token = app.createWalletToken();
    const response = await app.request("/mcp", {
      token,
      body: mcpRequest("tools/call", {
        name: "get_live_matches",
        arguments: { limit: 10 }
      })
    });

    assert.equal(response.status, 200);
    assert.equal(response.json.result.isError, undefined);

    const payload = JSON.parse(response.json.result.content[0].text);
    assert.equal(payload.matches.length, 1, "only the Ongoing match must be returned");
    const match = payload.matches[0];
    assert.equal(match.matchId, 5);
    assert.equal(match.homeSymbol, "BTCUSDT");
    assert.equal(match.awaySymbol, "ETHUSDT");
    assert.equal(match.score, "2 x 1");
    assert.equal(match.status, "Ongoing");
    assert.equal(match.minute, 45);
    assert.equal(match.remainingMinutes, 45);
    assert.equal(match.pctA, 1.5);
    assert.equal(
      match.publicUrl,
      "https://www.criptoversus.example/en/match/5/btc-vs-eth"
    );
    assert.equal(
      match.publicUrls.pt,
      "https://www.criptoversus.example/pt/partida/5/btc-vs-eth"
    );
    assert.ok(payload.cachedAt, "freshness timestamp must be included");
  });

  it("get_live_matches rejects out-of-range limits", async () => {
    const token = app.createWalletToken();
    const response = await app.request("/mcp", {
      token,
      body: mcpRequest("tools/call", {
        name: "get_live_matches",
        arguments: { limit: 999 }
      })
    });

    assertToolFailure(response.json);
  });

  it("get_live_matches handles empty API responses", async () => {
    const emptyApi = new MockApiServer();
    emptyApi.route("/api/matches", { json: [] });
    const emptyBaseUrl = await emptyApi.start();
    const emptyApp = await startTestApp({ apiBaseUrl: emptyBaseUrl });

    try {
      const token = emptyApp.createWalletToken();
      const response = await emptyApp.request("/mcp", {
        token,
        body: mcpRequest("tools/call", {
          name: "get_live_matches",
          arguments: { limit: 10 }
        })
      });

      assert.equal(response.status, 200);
      const payload = JSON.parse(response.json.result.content[0].text);
      assert.deepEqual(payload.matches, []);
    } finally {
      await emptyApp.close();
      await emptyApi.stop();
    }
  });

  it("get_live_matches reports API timeout as a tool error", async () => {
    const slowApi = new MockApiServer();
    slowApi.route("/api/matches", { json: [], delayMs: 1500 });
    const slowBaseUrl = await slowApi.start();
    const slowApp = await startTestApp({
      apiBaseUrl: slowBaseUrl,
      env: { MCP_API_TIMEOUT_MS: "200" }
    });

    try {
      const token = slowApp.createWalletToken();
      const response = await slowApp.request("/mcp", {
        token,
        body: mcpRequest("tools/call", {
          name: "get_live_matches",
          arguments: { limit: 5 }
        })
      });

      assert.equal(response.status, 200);
      assert.equal(response.json.result.isError, true);
      assert.match(toolText(response.json), /timed out/i);

      const events = slowApp.parsedLogs().map((entry) => entry.event);
      assert.ok(events.includes("api_timeout"), "api_timeout event must be logged");
    } finally {
      await slowApp.close();
      await slowApi.stop();
    }
  });

  it("get_live_matches reports upstream failures as tool errors", async () => {
    const failingApi = new MockApiServer();
    failingApi.route("/api/matches", { status: 500, json: { error: "boom" } });
    const failingBaseUrl = await failingApi.start();
    const failingApp = await startTestApp({ apiBaseUrl: failingBaseUrl });

    try {
      const token = failingApp.createWalletToken();
      const response = await failingApp.request("/mcp", {
        token,
        body: mcpRequest("tools/call", {
          name: "get_live_matches",
          arguments: { limit: 5 }
        })
      });

      assert.equal(response.status, 200);
      assert.equal(response.json.result.isError, true);
      const events = failingApp.parsedLogs().map((entry) => entry.event);
      assert.ok(events.includes("api_error"), "api_error event must be logged");
    } finally {
      await failingApp.close();
      await failingApi.stop();
    }
  });

  it("get_hot_matches preserves its contract and filters by minHotScore", async () => {
    const token = app.createWalletToken();
    const response = await app.request("/mcp", {
      token,
      body: mcpRequest("tools/call", {
        name: "get_hot_matches",
        arguments: { limit: 5, minHotScore: 50 }
      })
    });

    assert.equal(response.status, 200);
    const payload = JSON.parse(response.json.result.content[0].text);
    assert.equal(payload.matches.length, 1);
    const match = payload.matches[0];
    assert.equal(match.matchId, 7);
    assert.equal(match.hotScore, 80);
    assert.equal(match.minute, 12);
    assert.equal(match.publicUrl, "https://www.criptoversus.example/en/match/7/btc-vs-eth");
    assert.deepEqual(match.publicUrls, {
      en: "https://www.criptoversus.example/en/match/7/btc-vs-eth",
      pt: "https://www.criptoversus.example/pt/partida/7/btc-vs-eth",
      zh: "https://www.criptoversus.example/zh/match/7/btc-vs-eth"
    });
  });

  it("get_match_stats consolidates match data and summarizes score events", async () => {
    const token = app.createWalletToken();
    const response = await app.request("/mcp", {
      token,
      body: mcpRequest("tools/call", {
        name: "get_match_stats",
        arguments: { matchId: 10 }
      })
    });

    assert.equal(response.status, 200);
    assert.equal(response.json.result.isError, undefined);

    const payload = JSON.parse(response.json.result.content[0].text);
    assert.equal(payload.match.matchId, 10);
    assert.equal(payload.match.score, "2 x 2");
    assert.equal(payload.match.status, "Completed");
    assert.equal(payload.match.isFinished, true);
    assert.equal(payload.match.winnerTeamSymbol, "BTCUSDT");
    assert.equal(payload.match.endReasonCode, "TIME_LIMIT");
    assert.equal(payload.match.candleBattleLeftWins, 4);
    assert.equal(payload.match.pctA, 2.2);
    assert.equal(
      payload.match.publicUrl,
      "https://www.criptoversus.example/en/match/10/btc-vs-eth"
    );

    assert.equal(payload.pool.totalPoolAmount, 500);
    assert.equal(payload.pool.hasBetsOnBothSides, true);

    assert.equal(payload.scoreEvents.total, 3);
    assert.equal(payload.scoreEvents.byRuleType.PercentThreshold, 2);
    assert.equal(payload.scoreEvents.byRuleType.ArenaPressure, 1);
    assert.equal(payload.scoreEvents.byTeam.BTCUSDT, 2);
    assert.equal(payload.scoreEvents.recent.length, 3);
    assert.equal(payload.scoreEvents.recent[0].ruleType, "PercentThreshold");
  });

  it("get_match_stats reports a missing match clearly", async () => {
    const token = app.createWalletToken();
    const response = await app.request("/mcp", {
      token,
      body: mcpRequest("tools/call", {
        name: "get_match_stats",
        arguments: { matchId: 999 }
      })
    });

    assert.equal(response.status, 200);
    assert.equal(response.json.result.isError, true);
    assert.match(toolText(response.json), /Match 999 was not found/);
  });

  it("get_rankings returns the arena ranking and respects limit", async () => {
    const token = app.createWalletToken();
    const response = await app.request("/mcp", {
      token,
      body: mcpRequest("tools/call", {
        name: "get_rankings",
        arguments: { type: "teams", limit: 5 }
      })
    });

    assert.equal(response.status, 200);
    const payload = JSON.parse(response.json.result.content[0].text);
    assert.equal(payload.type, "teams");
    assert.equal(payload.rankings.length, 5);
    assert.equal(payload.rankings[0].rank, 1);
    assert.equal(payload.rankings[0].displaySymbol, "COIN1");
    assert.equal(payload.rankings[0].winRate, 60);
    assert.equal(payload.totalItems, 15);
  });

  it("get_rankings defaults to teams when type is omitted", async () => {
    const token = app.createWalletToken();
    const response = await app.request("/mcp", {
      token,
      body: mcpRequest("tools/call", {
        name: "get_rankings",
        arguments: { limit: 3 }
      })
    });

    assert.equal(response.status, 200);
    const payload = JSON.parse(response.json.result.content[0].text);
    assert.equal(payload.type, "teams");
  });

  it("get_rankings rejects categories without a real implementation", async () => {
    const token = app.createWalletToken();
    for (const type of ["assets", "agents"]) {
      const response = await app.request("/mcp", {
        token,
        body: mcpRequest("tools/call", {
          name: "get_rankings",
          arguments: { type }
        })
      });

      assert.equal(response.status, 200);
      assert.equal(response.json.result.isError, true);
      assert.match(toolText(response.json), /not supported/i);
      assert.match(toolText(response.json), /teams/);
    }
  });
});
