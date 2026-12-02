import assert from "node:assert/strict";
import net from "node:net";
import { after, before, describe, it } from "node:test";
import bs58 from "bs58";
import nacl from "tweetnacl";
import { MockApiServer } from "./helpers/mockApi.js";
import { createLogger } from "../src/utils/logger.js";
import { mcpRequest, startTestApp, TEST_ADMIN_TOKEN } from "./helpers/testApp.js";
describe("rate limiting, quota and audit security", () => {
    let api;
    let app;
    before(async () => {
        api = new MockApiServer();
        api.route("/api/matches", { json: [] });
        api.route("/api/social/hot-matches", { json: [] });
        const baseUrl = await api.start();
        app = await startTestApp({
            apiBaseUrl: baseUrl,
            env: {
                MCP_RATE_LIMIT_MCP_PER_IP: "3",
                MCP_RATE_LIMIT_AUTH_PER_IP: "2"
            }
        });
    });
    after(async () => {
        await app.close();
        await api.stop();
    });
    it("returns HTTP 429 with Retry-After when the per-origin limit is hit", async () => {
        const token = app.createWalletToken();
        for (let i = 0; i < 3; i += 1) {
            const response = await app.request("/mcp", {
                token,
                body: mcpRequest("tools/list")
            });
            assert.equal(response.status, 200);
        }
        const rejected = await app.request("/mcp", {
            token,
            body: mcpRequest("tools/list")
        });
        assert.equal(rejected.status, 429);
        assert.ok(rejected.headers.get("retry-after"), "Retry-After header is required");
        assert.match(rejected.json.error, /limit/i);
        const events = app.parsedLogs().map((entry) => entry.event);
        assert.ok(events.includes("rate_limited"), "rate_limited must be audited");
    });
    it("returns HTTP 429 with Retry-After on auth endpoint abuse", async () => {
        const body = { walletAddress: "BadWallet1111111111111111111111111111111" };
        for (let i = 0; i < 2; i += 1) {
            const response = await app.request("/auth/challenge", { method: "POST", body });
            assert.ok(response.status === 200 || response.status === 400);
        }
        const rejected = await app.request("/auth/challenge", { method: "POST", body });
        assert.equal(rejected.status, 429);
        assert.ok(rejected.headers.get("retry-after"));
    });
});
describe("daily tool quota", () => {
    let api;
    let app;
    let apiBaseUrl;
    before(async () => {
        api = new MockApiServer();
        api.route("/api/matches", { json: [] });
        api.route("/api/social/hot-matches", { json: [] });
        apiBaseUrl = await api.start();
        app = await startTestApp({ apiBaseUrl });
    });
    after(async () => {
        await app.close();
        await api.stop();
    });
    it("enforces the per-token daily limit and answers clearly", async () => {
        const token = app.createWalletToken({ dailyLimit: 2 });
        const credentialId = app.lastCredentialId;
        const usageDate = app.clock.now().toISOString().slice(0, 10);
        for (let i = 0; i < 2; i += 1) {
            const response = await app.request("/mcp", {
                token,
                body: mcpRequest("tools/call", {
                    name: "get_live_matches",
                    arguments: { limit: 5 }
                })
            });
            assert.equal(response.status, 200);
        }
        const rejected = await app.request("/mcp", {
            token,
            body: mcpRequest("tools/call", {
                name: "get_live_matches",
                arguments: { limit: 5 }
            })
        });
        assert.equal(rejected.status, 429);
        assert.match(rejected.json.error, /quota/i);
        assert.ok(rejected.headers.get("retry-after"), "Retry-After must indicate the daily reset");
        const usage = app.store.getDailyUsage(credentialId, usageDate);
        assert.equal(usage?.tool_calls, 2);
        const events = app.parsedLogs().map((entry) => entry.event);
        assert.ok(events.includes("quota_exceeded"), "quota_exceeded must be audited");
    });
    it("does not consume tool quota on protocol operations", async () => {
        const token = app.createWalletToken({ dailyLimit: 1 });
        const credentialId = app.lastCredentialId;
        const usageDate = app.clock.now().toISOString().slice(0, 10);
        for (let i = 0; i < 5; i += 1) {
            const list = await app.request("/mcp", { token, body: mcpRequest("tools/list") });
            assert.equal(list.status, 200);
            const init = await app.request("/mcp", {
                token,
                body: mcpRequest("initialize", {
                    protocolVersion: "2025-06-18",
                    capabilities: {},
                    clientInfo: { name: "quotatest", version: "1" }
                })
            });
            assert.equal(init.status, 200);
        }
        const call = await app.request("/mcp", {
            token,
            body: mcpRequest("tools/call", {
                name: "get_live_matches",
                arguments: { limit: 5 }
            })
        });
        assert.equal(call.status, 200, "the single tool call must still be admitted");
        const usage = app.store.getDailyUsage(credentialId, usageDate);
        assert.equal(usage?.tool_calls, 1);
        assert.ok((usage?.protocol_requests ?? 0) >= 10, "protocol requests are counted separately");
    });
    it("renews the quota at the next UTC day", async () => {
        const token = app.createWalletToken({ dailyLimit: 1 });
        const first = await app.request("/mcp", {
            token,
            body: mcpRequest("tools/call", {
                name: "get_live_matches",
                arguments: { limit: 5 }
            })
        });
        assert.equal(first.status, 200);
        const rejected = await app.request("/mcp", {
            token,
            body: mcpRequest("tools/call", {
                name: "get_live_matches",
                arguments: { limit: 5 }
            })
        });
        assert.equal(rejected.status, 429);
        // Advance past UTC midnight.
        app.clock.advanceMs(24 * 60 * 60 * 1000);
        const nextDay = await app.request("/mcp", {
            token,
            body: mcpRequest("tools/call", {
                name: "get_live_matches",
                arguments: { limit: 5 }
            })
        });
        assert.equal(nextDay.status, 200, "quota must renew on the next UTC day");
    });
    it("counts concurrent tool calls atomically (calls == success + fail)", async () => {
        const token = app.createWalletToken({ dailyLimit: 50 });
        const credentialId = app.lastCredentialId;
        const usageDate = app.clock.now().toISOString().slice(0, 10);
        const responses = await Promise.all(Array.from({ length: 10 }, () => app.request("/mcp", {
            token,
            body: mcpRequest("tools/call", {
                name: "get_live_matches",
                arguments: { limit: 5 }
            })
        })));
        for (const response of responses) {
            assert.equal(response.status, 200);
        }
        const usage = app.store.getDailyUsage(credentialId, usageDate);
        assert.equal(usage?.tool_calls, 10);
        assert.equal((usage?.tool_success ?? 0) + (usage?.tool_fail ?? 0), 10);
        assert.equal(usage?.tool_success, 10);
    });
    it("applies the documented finite quota to admin credentials", async () => {
        const limitedApp = await startTestApp({
            apiBaseUrl,
            env: { MCP_ADMIN_DAILY_LIMIT: "1" }
        });
        try {
            const first = await limitedApp.request("/mcp", {
                token: TEST_ADMIN_TOKEN,
                body: mcpRequest("tools/call", {
                    name: "get_live_matches",
                    arguments: { limit: 5 }
                })
            });
            assert.equal(first.status, 200);
            const second = await limitedApp.request("/mcp", {
                token: TEST_ADMIN_TOKEN,
                body: mcpRequest("tools/call", {
                    name: "get_live_matches",
                    arguments: { limit: 5 }
                })
            });
            assert.equal(second.status, 429, "admin quota is finite and enforced");
        }
        finally {
            await limitedApp.close();
        }
    });
});
describe("audit log hygiene", () => {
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
    it("never logs credentials, signatures or full wallet addresses", async () => {
        const keyPair = nacl.sign.keyPair();
        const walletAddress = bs58.encode(keyPair.publicKey);
        const challenge = await app.request("/auth/challenge", {
            method: "POST",
            body: { walletAddress }
        });
        const signature = bs58.encode(nacl.sign.detached(new TextEncoder().encode(challenge.json.message), keyPair.secretKey));
        const verify = await app.request("/auth/verify", {
            method: "POST",
            body: { walletAddress, message: challenge.json.message, signature }
        });
        const created = await app.request("/tokens", {
            method: "POST",
            token: verify.json.sessionToken,
            body: { name: "secret-scanner" }
        });
        await app.request("/mcp", {
            token: created.json.token,
            headers: { "user-agent": "SecretProbe/1.0" },
            body: mcpRequest("tools/call", {
                name: "get_live_matches",
                arguments: { limit: 5 }
            })
        });
        const allLogs = app.logLines.join("\n");
        for (const secret of [
            TEST_ADMIN_TOKEN,
            created.json.token,
            verify.json.sessionToken,
            signature,
            walletAddress
        ]) {
            assert.ok(!allLogs.includes(secret), `logs must not contain secret ${secret.slice(0, 8)}…`);
        }
        assert.ok(!allLogs.includes("Bearer "), "logs must not contain raw authorization headers");
    });
    it("sanitizes hostile user agents (no log injection)", async () => {
        const token = app.createWalletToken();
        // A raw socket can deliver control characters that survive HTTP parsing
        // (tab); the server must strip them before logging. Characters like DEL
        // or newline are already rejected by Node's HTTP parser (defense in
        // depth) and are covered at the logger unit level below.
        const raw = await rawRequest(app.baseUrl, {
            path: "/mcp",
            headers: {
                authorization: `Bearer ${token}`,
                "user-agent": `Evil\tAgent{"event":"forged"} X-Injected: 1`
            },
            body: JSON.stringify(mcpRequest("tools/list"))
        });
        assert.match(raw, /HTTP\/1\.1 200/);
        for (const line of app.logLines) {
            // Every captured line must remain a single, parseable JSON document.
            assert.ok(!line.includes("\n"), "log lines must not contain raw line breaks");
            assert.doesNotThrow(() => JSON.parse(line));
        }
        assert.ok(!app.parsedLogs().some((entry) => entry.event === "forged"), "control characters must not be able to forge log events");
        const received = app
            .parsedLogs()
            .filter((entry) => entry.event === "mcp_request_received")
            .at(-1);
        assert.ok(received);
        const declared = String(received.uaDeclared ?? "");
        assert.ok(!declared.includes("\t"), "control characters must be stripped");
        assert.ok(declared.includes("Evil"), "the UA value is preserved after sanitization");
        // Raw newline/DEL injection (possible from non-compliant clients or
        // proxies) is neutralized at the logger level: the forged event never
        // appears and the output stays a single JSON line.
        const lines = [];
        const unitLogger = createLogger({ sink: (line) => lines.push(line) });
        unitLogger.log("mcp_request_received", {
            userAgent: "Evil\n{\"event\":\"forged\"}\u007F\r\nX: 1"
        });
        assert.equal(lines.length, 1);
        assert.ok(!lines[0].includes("\n"));
        assert.doesNotThrow(() => JSON.parse(lines[0]));
        const parsed = JSON.parse(lines[0]);
        assert.equal(parsed.event, "mcp_request_received");
        assert.ok(!String(parsed.userAgent).includes("\n"));
        assert.ok(!String(parsed.userAgent).includes("\u007F"));
    });
    it("classifies discovery crawlers, indexers and generic MCP clients", async () => {
        const token = app.createWalletToken();
        const cases = [
            { ua: "Moonglade/1.0 (+https://moonglade.sh/bot)", expected: "moonglade" },
            {
                ua: "agent-evidence-scanner/0.2 (manifest observation; contact: mailto:contact@mcpspectrum.com)",
                expected: "agent_evidence_scanner"
            },
            { ua: "mcp-ad-measurement/1.0 (academic research)", expected: "mcp_ad_measurement" },
            {
                ua: "mcp-discovery-measurement/1.0 (academic research; discovery only, no tool calls)",
                expected: "mcp_discovery_measurement"
            },
            { ua: "Mozilla/5.0 (compatible; Googlebot/2.1)", expected: "googlebot" },
            { ua: "OAI-SearchBot/1.0", expected: "oai_searchbot" },
            { ua: "mcp/1.0.0", expected: "generic_mcp_client" },
            { ua: "sqlmap/1.7", expected: "vulnerability_scanner" }
        ];
        for (const testCase of cases) {
            await app.request("/mcp", {
                token,
                headers: { "user-agent": testCase.ua },
                body: mcpRequest("tools/list")
            });
            const received = app
                .parsedLogs()
                .filter((entry) => entry.event === "mcp_request_received")
                .at(-1);
            assert.equal(received?.uaCategory, testCase.expected, `UA "${testCase.ua}" must classify as ${testCase.expected}`);
        }
        // Authenticated without a recognizable UA: classified as authenticated
        // client, never assumed to be an AI agent.
        await app.request("/mcp", {
            token,
            body: mcpRequest("tools/list")
        });
        const authenticated = app
            .parsedLogs()
            .filter((entry) => entry.event === "mcp_request_received")
            .at(-1);
        assert.equal(authenticated?.uaCategory, "authenticated_client");
        assert.equal(authenticated?.authKind, "mcp-wallet");
        assert.ok(!String(authenticated?.uaCategory).includes("ai"), "never infer AI agents");
    });
    it("records request completion with status and duration", async () => {
        const token = app.createWalletToken();
        await app.request("/mcp", {
            token,
            body: mcpRequest("tools/list")
        });
        const completed = app
            .parsedLogs()
            .filter((entry) => entry.event === "mcp_request_completed")
            .at(-1);
        assert.ok(completed);
        assert.equal(completed.httpStatus, 200);
        assert.equal(typeof completed.durationMs, "number");
    });
});
function rawRequest(baseUrl, options) {
    return new Promise((resolve, reject) => {
        const url = new URL(baseUrl);
        const socket = net.connect(Number(url.port), url.hostname, () => {
            const headerLines = Object.entries(options.headers)
                .map(([key, value]) => `${key}: ${value}`)
                .join("\r\n");
            socket.write(`POST ${options.path} HTTP/1.1\r\n` +
                `Host: ${url.host}\r\n` +
                `Content-Type: application/json\r\n` +
                `Accept: application/json, text/event-stream\r\n` +
                `Content-Length: ${Buffer.byteLength(options.body)}\r\n` +
                `Connection: close\r\n` +
                `${headerLines}\r\n\r\n` +
                options.body);
        });
        let data = "";
        socket.on("data", (chunk) => {
            data += chunk.toString("latin1");
        });
        socket.on("end", () => resolve(data));
        socket.on("error", reject);
    });
}
