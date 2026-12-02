import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { MockApiServer } from "./helpers/mockApi.js";
import { mcpRequest, startTestApp } from "./helpers/testApp.js";
const HOT_MATCHES_BODY = {
    json: [
        {
            matchId: 1,
            homeSymbol: "BTCUSDT",
            awaySymbol: "ETHUSDT",
            homeGoals: 1,
            awayGoals: 0,
            status: "Ongoing",
            minute: 10,
            hotScore: 90,
            reason: "test",
            publicUrl: "https://www.criptoversus.example/match/1/btc-vs-eth"
        }
    ]
};
function hotMatchesCall() {
    return mcpRequest("tools/call", {
        name: "get_hot_matches",
        arguments: { limit: 5, minHotScore: 0 }
    });
}
describe("upstream cache", () => {
    let api;
    let app;
    let apiBaseUrl;
    before(async () => {
        api = new MockApiServer();
        api.route("/api/social/hot-matches", HOT_MATCHES_BODY);
        apiBaseUrl = await api.start();
        app = await startTestApp({
            apiBaseUrl,
            env: { MCP_CACHE_TTL_HOT_MATCHES_MS: "1000" }
        });
    });
    after(async () => {
        await app.close();
        await api.stop();
    });
    it("serves repeated calls from cache (miss then hit)", async () => {
        const token = app.createWalletToken();
        const first = await app.request("/mcp", { token, body: hotMatchesCall() });
        assert.equal(first.status, 200);
        assert.equal(api.countRequests("/api/social/hot-matches"), 1);
        const second = await app.request("/mcp", { token, body: hotMatchesCall() });
        assert.equal(second.status, 200);
        assert.equal(api.countRequests("/api/social/hot-matches"), 1, "second call must not hit the upstream API");
        const payload = JSON.parse(second.json.result.content[0].text);
        assert.equal(payload.cacheHit, true);
        assert.ok(payload.cachedAt);
        const events = app.parsedLogs().map((entry) => entry.event);
        assert.ok(events.includes("cache_miss"), "cache_miss must be logged");
        assert.ok(events.includes("cache_hit"), "cache_hit must be logged");
    });
    it("expires cached entries after the configured TTL", async () => {
        const token = app.createWalletToken();
        await app.request("/mcp", { token, body: hotMatchesCall() });
        app.clock.advanceMs(2000);
        const afterExpiry = await app.request("/mcp", { token, body: hotMatchesCall() });
        assert.equal(afterExpiry.status, 200);
        assert.equal(api.countRequests("/api/social/hot-matches"), 2, "expired cache must refetch");
        const payload = JSON.parse(afterExpiry.json.result.content[0].text);
        assert.equal(payload.cacheHit, false);
    });
    it("keeps quota enforcement on cache hits", async () => {
        const quotaApp = await startTestApp({
            apiBaseUrl,
            env: {
                MCP_CACHE_TTL_HOT_MATCHES_MS: "60000",
                MCP_RATE_LIMIT_MCP_PER_IP: "1000"
            }
        });
        try {
            const token = quotaApp.createWalletToken({ dailyLimit: 2 });
            const first = await quotaApp.request("/mcp", { token, body: hotMatchesCall() });
            assert.equal(first.status, 200);
            const cached = await quotaApp.request("/mcp", { token, body: hotMatchesCall() });
            assert.equal(cached.status, 200);
            assert.equal(JSON.parse(cached.json.result.content[0].text).cacheHit, true, "second call must be a cache hit");
            const rejected = await quotaApp.request("/mcp", { token, body: hotMatchesCall() });
            assert.equal(rejected.status, 429, "quota applies even when data would come from cache");
            assert.match(rejected.json.error, /quota/i);
        }
        finally {
            await quotaApp.close();
        }
    });
});
describe("cache stampede protection", () => {
    let api;
    let app;
    before(async () => {
        api = new MockApiServer();
        api.route("/api/social/hot-matches", { ...HOT_MATCHES_BODY, delayMs: 300 });
        const baseUrl = await api.start();
        app = await startTestApp({
            apiBaseUrl: baseUrl,
            env: {
                MCP_CACHE_TTL_HOT_MATCHES_MS: "60000",
                MCP_MAX_CONCURRENT_API_CALLS: "8"
            }
        });
    });
    after(async () => {
        await app.close();
        await api.stop();
    });
    it("shares a single upstream fetch across concurrent identical calls", async () => {
        const token = app.createWalletToken({ dailyLimit: 50 });
        const responses = await Promise.all(Array.from({ length: 5 }, () => app.request("/mcp", { token, body: hotMatchesCall() })));
        for (const response of responses) {
            assert.equal(response.status, 200);
            assert.notEqual(response.json.result.isError, true);
        }
        assert.equal(api.countRequests("/api/social/hot-matches"), 1, "concurrent identical calls must trigger a single upstream fetch");
    });
});
