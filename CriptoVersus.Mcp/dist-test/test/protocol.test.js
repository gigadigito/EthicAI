import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { MockApiServer } from "./helpers/mockApi.js";
import { mcpRequest, startTestApp } from "./helpers/testApp.js";
describe("MCP protocol", () => {
    let api;
    let app;
    before(async () => {
        api = new MockApiServer();
        api.route("/api/matches", {
            json: [
                {
                    matchId: 1,
                    teamA: "BTCUSDT",
                    teamB: "ETHUSDT",
                    scoreA: 0,
                    scoreB: 0,
                    status: "Ongoing",
                    elapsedMinutes: 5,
                    remainingMinutes: 85
                }
            ]
        });
        api.route("/api/social/hot-matches", { json: [] });
        api.route("/api/stats/teams", { json: { items: [], totalItems: 0 } });
        api.route("/api/matches/1", {
            json: { matchId: 1, teamA: "BTCUSDT", teamB: "ETHUSDT", scoreA: 0, scoreB: 0, status: "Ongoing" }
        });
        api.route("/api/matches/1/score-events", { json: [] });
        const baseUrl = await api.start();
        app = await startTestApp({ apiBaseUrl: baseUrl });
    });
    after(async () => {
        await app.close();
        await api.stop();
    });
    it("answers initialize with server info and logs the declared client", async () => {
        const token = app.createWalletToken();
        const response = await app.request("/mcp", {
            token,
            body: mcpRequest("initialize", {
                protocolVersion: "2025-06-18",
                capabilities: {},
                clientInfo: { name: "test-client", version: "9.9.9" }
            })
        });
        assert.equal(response.status, 200);
        assert.equal(response.json.result.serverInfo.name, "criptoversus-mcp");
        assert.ok(response.json.result.protocolVersion);
        const initializeLogs = app
            .parsedLogs()
            .filter((entry) => entry.event === "mcp_initialize");
        assert.equal(initializeLogs.length, 1);
        assert.equal(initializeLogs[0].clientName, "test-client");
        assert.equal(initializeLogs[0].clientVersion, "9.9.9");
    });
    it("answers tools/list with all four tools and valid schemas", async () => {
        const token = app.createWalletToken();
        const response = await app.request("/mcp", {
            token,
            body: mcpRequest("tools/list")
        });
        assert.equal(response.status, 200);
        const tools = response.json.result.tools;
        assert.equal(tools.length, 4);
        for (const tool of tools) {
            assert.ok(tool.description, `tool ${tool.name} must declare a description`);
            assert.ok(tool.inputSchema, `tool ${tool.name} must declare an input schema`);
            assert.equal(tool.annotations.readOnlyHint, true);
        }
        const listLogs = app.parsedLogs().filter((entry) => entry.event === "mcp_tools_list");
        assert.ok(listLogs.length >= 1);
    });
    it("executes tools/call with a JSON-RPC result and audited outcome", async () => {
        const token = app.createWalletToken();
        const response = await app.request("/mcp", {
            token,
            body: mcpRequest("tools/call", {
                name: "get_live_matches",
                arguments: { limit: 5 }
            })
        });
        assert.equal(response.status, 200);
        assert.equal(response.json.jsonrpc, "2.0");
        assert.ok(response.json.result.content[0].text);
        const successLogs = app
            .parsedLogs()
            .filter((entry) => entry.event === "tool_execution_succeeded");
        assert.ok(successLogs.length >= 1);
        assert.equal(successLogs[0].toolName, "get_live_matches");
        const requestedLogs = app
            .parsedLogs()
            .filter((entry) => entry.event === "tool_execution_requested");
        assert.ok(requestedLogs.length >= 1);
    });
    it("surfaces tool failures as isError results, not HTTP errors", async () => {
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
            const failedLogs = failingApp
                .parsedLogs()
                .filter((entry) => entry.event === "tool_execution_failed");
            assert.ok(failedLogs.length >= 1);
        }
        finally {
            await failingApp.close();
            await failingApi.stop();
        }
    });
    it("returns a JSON-RPC error for unknown tools without consuming tool quota", async () => {
        const token = app.createWalletToken({ dailyLimit: 5 });
        const credentialId = app.lastCredentialId;
        const usageDate = app.clock.now().toISOString().slice(0, 10);
        const response = await app.request("/mcp", {
            token,
            body: mcpRequest("tools/call", {
                name: "get_nonexistent_tool",
                arguments: {}
            })
        });
        assert.ok(response.status === 200 || response.status === 400, `unexpected status ${response.status}`);
        const failed = response.json?.error !== undefined || response.json?.result?.isError === true;
        assert.ok(failed, "unknown tools must fail");
        const usage = app.store.getDailyUsage(credentialId, usageDate);
        assert.ok(usage === null || usage.tool_calls === 0, "unknown tools must not consume tool quota");
    });
    it("keeps the transport stateless across independent requests", async () => {
        const token = app.createWalletToken();
        // No initialize handshake before these calls: each request must stand alone.
        const toolsList = await app.request("/mcp", {
            token,
            body: mcpRequest("tools/list")
        });
        assert.equal(toolsList.status, 200);
        const call = await app.request("/mcp", {
            token,
            body: mcpRequest("tools/call", {
                name: "get_match_stats",
                arguments: { matchId: 1 }
            })
        });
        assert.equal(call.status, 200);
    });
    it("handles concurrent tool calls", async () => {
        const token = app.createWalletToken({ dailyLimit: 50 });
        const requests = Array.from({ length: 10 }, () => app.request("/mcp", {
            token,
            body: mcpRequest("tools/call", {
                name: "get_live_matches",
                arguments: { limit: 5 }
            })
        }));
        const responses = await Promise.all(requests);
        for (const response of responses) {
            assert.equal(response.status, 200);
            assert.notEqual(response.json.result.isError, true);
        }
    });
});
