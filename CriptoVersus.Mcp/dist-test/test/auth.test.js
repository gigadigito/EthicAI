import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import bs58 from "bs58";
import nacl from "tweetnacl";
import { MockApiServer } from "./helpers/mockApi.js";
import { mcpRequest, startTestApp, TEST_ADMIN_TOKEN } from "./helpers/testApp.js";
describe("MCP authentication", () => {
    let api;
    let app;
    before(async () => {
        api = new MockApiServer();
        api.route("/api/matches", { json: [] });
        api.route("/api/social/hot-matches", { json: [] });
        const baseUrl = await api.start();
        app = await startTestApp({ apiBaseUrl: baseUrl });
    });
    after(async () => {
        await app.close();
        await api.stop();
    });
    it("rejects requests without a token in production with HTTP 401", async () => {
        const response = await app.request("/mcp", {
            body: mcpRequest("tools/list")
        });
        assert.equal(response.status, 401);
        assert.match(response.json.error, /bearer token/i);
        const events = app.parsedLogs().map((entry) => entry.event);
        assert.ok(events.includes("auth_failure"), "auth_failure must be audited");
    });
    it("rejects invalid tokens with HTTP 401", async () => {
        const response = await app.request("/mcp", {
            token: "cv_mcp_invalid",
            body: mcpRequest("tools/list")
        });
        assert.equal(response.status, 401);
    });
    it("accepts a valid wallet token", async () => {
        const token = app.createWalletToken();
        const response = await app.request("/mcp", {
            token,
            body: mcpRequest("tools/list")
        });
        assert.equal(response.status, 200);
        const toolNames = response.json.result.tools.map((tool) => tool.name).sort();
        assert.deepEqual(toolNames, [
            "get_hot_matches",
            "get_live_matches",
            "get_match_stats",
            "get_rankings"
        ]);
    });
    it("rejects revoked tokens immediately", async () => {
        const token = app.createRevokedToken();
        const response = await app.request("/mcp", {
            token,
            body: mcpRequest("tools/list")
        });
        assert.equal(response.status, 401);
    });
    it("accepts the admin token", async () => {
        const response = await app.request("/mcp", {
            token: TEST_ADMIN_TOKEN,
            body: mcpRequest("tools/list")
        });
        assert.equal(response.status, 200);
    });
    it("rejects requests that only resemble bearer auth", async () => {
        const response = await app.request("/mcp", {
            headers: { authorization: "Basic abc123" },
            body: mcpRequest("tools/list")
        });
        assert.equal(response.status, 401);
    });
    it("preserves the Solana wallet challenge/verify/session/token flow", async () => {
        const keyPair = nacl.sign.keyPair();
        const walletAddress = bs58.encode(keyPair.publicKey);
        const challenge = await app.request("/auth/challenge", {
            method: "POST",
            body: { walletAddress }
        });
        assert.equal(challenge.status, 200);
        assert.ok(challenge.json.message.includes(walletAddress));
        assert.ok(challenge.json.nonce);
        const signature = bs58.encode(nacl.sign.detached(new TextEncoder().encode(challenge.json.message), keyPair.secretKey));
        const verify = await app.request("/auth/verify", {
            method: "POST",
            body: {
                walletAddress,
                message: challenge.json.message,
                signature
            }
        });
        assert.equal(verify.status, 200);
        assert.ok(String(verify.json.sessionToken).startsWith("cv_session_"));
        const created = await app.request("/tokens", {
            method: "POST",
            token: verify.json.sessionToken,
            body: { name: "Claude Desktop" }
        });
        assert.equal(created.status, 201);
        assert.ok(String(created.json.token).startsWith("cv_mcp_"));
        assert.equal(created.json.name, "Claude Desktop");
        assert.equal(created.json.dailyLimit, app.config.tokenDefaultDailyLimit);
        const usable = await app.request("/mcp", {
            token: created.json.token,
            body: mcpRequest("tools/list")
        });
        assert.equal(usable.status, 200);
        const listed = await app.request("/tokens", {
            token: verify.json.sessionToken
        });
        assert.equal(listed.status, 200);
        assert.equal(listed.json.tokens.length, 1);
        assert.equal(listed.json.tokens[0].name, "Claude Desktop");
        const revoked = await app.request(`/tokens/${listed.json.tokens[0].id}`, {
            method: "DELETE",
            token: verify.json.sessionToken
        });
        assert.equal(revoked.status, 204);
        const afterRevoke = await app.request("/mcp", {
            token: created.json.token,
            body: mcpRequest("tools/list")
        });
        assert.equal(afterRevoke.status, 401);
    });
    it("rejects wallet verification with an invalid signature", async () => {
        const keyPair = nacl.sign.keyPair();
        const otherPair = nacl.sign.keyPair();
        const walletAddress = bs58.encode(keyPair.publicKey);
        const challenge = await app.request("/auth/challenge", {
            method: "POST",
            body: { walletAddress }
        });
        assert.equal(challenge.status, 200);
        const badSignature = bs58.encode(nacl.sign.detached(new TextEncoder().encode(challenge.json.message), otherPair.secretKey));
        const verify = await app.request("/auth/verify", {
            method: "POST",
            body: {
                walletAddress,
                message: challenge.json.message,
                signature: badSignature
            }
        });
        assert.equal(verify.status, 401);
        assert.match(verify.json.error, /signature/i);
    });
});
