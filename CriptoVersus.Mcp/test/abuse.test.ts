import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";

import bs58 from "bs58";
import nacl from "tweetnacl";

import { ipHashOf } from "../src/app.js";
import { MockApiServer } from "./helpers/mockApi.js";
import { mcpRequest, startTestApp, type TestApp } from "./helpers/testApp.js";

function isFailure(body: any): boolean {
  return body?.result?.isError === true || (body?.error !== undefined && body?.error !== null);
}

describe("abuse protections", () => {
  let api: MockApiServer;
  let apiBaseUrl: string;

  before(async () => {
    api = new MockApiServer();
    api.route("/api/matches", { json: [] });
    api.route("/api/social/hot-matches", { json: [] });
    api.route("/api/stats/teams", { json: { items: [], totalItems: 0 } });
    apiBaseUrl = await api.start();
  });

  after(async () => {
    await api.stop();
  });

  it("bounds invalid-credential floods per origin", async () => {
    const app = await startTestApp({
      apiBaseUrl,
      env: { MCP_RATE_LIMIT_MCP_PER_IP: "3" }
    });

    try {
      for (let i = 0; i < 3; i += 1) {
        const response = await app.request("/mcp", {
          token: "cv_mcp_invalid",
          body: mcpRequest("tools/list")
        });
        assert.equal(response.status, 401);
      }

      const rejected = await app.request("/mcp", {
        token: "cv_mcp_invalid",
        body: mcpRequest("tools/list")
      });
      assert.equal(rejected.status, 429);
      assert.ok(rejected.headers.get("retry-after"));
      assert.match(rejected.json.error, /authentication|limit/i);
    } finally {
      await app.close();
    }
  });

  it("does not throttle valid credentials behind a shared proxy origin", async () => {
    const app = await startTestApp({
      apiBaseUrl,
      env: { MCP_RATE_LIMIT_MCP_PER_IP: "2" }
    });

    try {
      // Exhaust the anonymous origin budget.
      for (let i = 0; i < 2; i += 1) {
        const anonymous = await app.request("/mcp", { body: mcpRequest("tools/list") });
        assert.equal(anonymous.status, 401);
      }
      const blocked = await app.request("/mcp", { body: mcpRequest("tools/list") });
      assert.equal(blocked.status, 429);

      // A legitimate credential holder shares the same origin (socket) but
      // must not be penalised by neighbours' anonymous traffic.
      const token = app.createWalletToken();
      const valid = await app.request("/mcp", {
        token,
        body: mcpRequest("tools/list")
      });
      assert.equal(valid.status, 200, "valid credentials use the per-credential budget");
    } finally {
      await app.close();
    }
  });

  it("bounds valid credentials per credential", async () => {
    const app = await startTestApp({
      apiBaseUrl,
      env: { MCP_RATE_LIMIT_MCP_PER_TOKEN: "3" }
    });

    try {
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
      assert.match(rejected.json.error, /credential/i);
    } finally {
      await app.close();
    }
  });

  it("rejects JSON-RPC batch requests (quota bypass vector)", async () => {
    const app = await startTestApp({ apiBaseUrl });

    try {
      const token = app.createWalletToken({ dailyLimit: 5 });
      const response = await app.request("/mcp", {
        token,
        body: [mcpRequest("tools/list"), mcpRequest("tools/list")]
      });

      assert.equal(response.status, 400);
      assert.match(response.json.error, /batch/i);

      const events = app.parsedLogs().map((entry) => entry.event);
      assert.ok(events.includes("request_rejected"));
    } finally {
      await app.close();
    }
  });

  it("tool-name variants cannot bypass or dodge the quota", async () => {
    const app = await startTestApp({ apiBaseUrl });

    try {
      const token = app.createWalletToken({ dailyLimit: 5 });
      const credentialId = app.lastCredentialId;
      const usageDate = app.clock.now().toISOString().slice(0, 10);

      // Whitespace-padded name: not executed by the SDK registry, but admitted
      // by our gate (sanitized name matches a known tool) and counted.
      const padded = await app.request("/mcp", {
        token,
        body: mcpRequest("tools/call", {
          name: " get_live_matches ",
          arguments: { limit: 5 }
        })
      });
      assert.ok(isFailure(padded.json), "padded names must not execute");
      assert.equal(app.store.getDailyUsage(credentialId, usageDate)?.tool_calls, 1);

      // Case-variant name: unknown to the registry and never admitted.
      const upper = await app.request("/mcp", {
        token,
        body: mcpRequest("tools/call", {
          name: "GET_LIVE_MATCHES",
          arguments: { limit: 5 }
        })
      });
      assert.ok(isFailure(upper.json), "case variants must not execute");
      assert.equal(
        app.store.getDailyUsage(credentialId, usageDate)?.tool_calls,
        1,
        "unknown tools must not consume quota"
      );

      // The real tool still executes afterwards (no quota leak, no lockout).
      const real = await app.request("/mcp", {
        token,
        body: mcpRequest("tools/call", {
          name: "get_live_matches",
          arguments: { limit: 5 }
        })
      });
      assert.equal(real.status, 200);
      assert.equal(app.store.getDailyUsage(credentialId, usageDate)?.tool_calls, 2);
    } finally {
      await app.close();
    }
  });

  it("sanitizes attacker-controlled tool parameters echoed into messages", async () => {
    const app = await startTestApp({ apiBaseUrl });

    try {
      const token = app.createWalletToken();
      const response = await app.request("/mcp", {
        token,
        body: mcpRequest("tools/call", {
          name: "get_rankings",
          arguments: { type: "assets\u0000\u001F<script>" }
        })
      });

      assert.equal(response.status, 200);
      assert.equal(response.json.result.isError, true);
      const text = response.json.result.content[0].text as string;
      assert.match(text, /not supported/i);
      assert.ok(!/[\u0000-\u001F\u007F]/.test(text), "error text must not contain control characters");
    } finally {
      await app.close();
    }
  });

  it("enforces the audit row cap (bounded SQLite growth)", async () => {
    const app = await startTestApp({
      apiBaseUrl,
      env: { MCP_AUDIT_MAX_ROWS: "10" }
    });

    try {
      for (let i = 0; i < 30; i += 1) {
        app.store.insertAuditEvent({
          ts: app.clock.now().toISOString(),
          requestId: `req-${i}`,
          event: "mcp_request_completed"
        });
      }

      assert.equal(app.store.countAuditEvents(), 30);
      const removed = app.store.enforceAuditRowCap(10);
      assert.equal(removed, 20);
      assert.equal(app.store.countAuditEvents(), 10);
    } finally {
      await app.close();
    }
  });

  it("records credential lifecycle events with internal identifiers only", async () => {
    const app = await startTestApp({ apiBaseUrl });

    try {
      const keyPair = nacl.sign.keyPair();
      const otherPair = nacl.sign.keyPair();
      const walletAddress = bs58.encode(keyPair.publicKey);

      const challenge = await app.request("/auth/challenge", {
        method: "POST",
        body: { walletAddress }
      });
      assert.equal(challenge.status, 200);

      const signature = bs58.encode(
        nacl.sign.detached(new TextEncoder().encode(challenge.json.message), keyPair.secretKey)
      );
      const verify = await app.request("/auth/verify", {
        method: "POST",
        body: { walletAddress, message: challenge.json.message, signature }
      });
      assert.equal(verify.status, 200);

      const badSignature = bs58.encode(
        nacl.sign.detached(new TextEncoder().encode(challenge.json.message), otherPair.secretKey)
      );
      const failedVerify = await app.request("/auth/verify", {
        method: "POST",
        body: {
          walletAddress,
          message: challenge.json.message + "tampered",
          signature: badSignature
        }
      });
      assert.equal(failedVerify.status, 401);

      const created = await app.request("/tokens", {
        method: "POST",
        token: verify.json.sessionToken,
        body: { name: "lifecycle" }
      });
      assert.equal(created.status, 201);

      const listed = await app.request("/tokens", {
        token: verify.json.sessionToken
      });
      assert.equal(listed.status, 200);
      const tokenId = listed.json.tokens[0].id;

      const revoked = await app.request(`/tokens/${tokenId}`, {
        method: "DELETE",
        token: verify.json.sessionToken
      });
      assert.equal(revoked.status, 204);

      const events = app.parsedLogs().map((entry) => entry.event);
      assert.ok(events.includes("wallet_auth_succeeded"));
      assert.ok(events.includes("wallet_auth_failed"));
      assert.ok(events.includes("token_created"));
      assert.ok(events.includes("token_revoked"));

      const success = app.parsedLogs().find((entry) => entry.event === "wallet_auth_succeeded");
      assert.match(String(success?.credentialId), /^wallet:[0-9a-f]{12}$/);

      const createdEvent = app.parsedLogs().find((entry) => entry.event === "token_created");
      assert.match(String(createdEvent?.credentialId), /^token:\d+$/);

      const allLogs = app.logLines.join("\n");
      for (const secret of [verify.json.sessionToken, created.json.token, signature, walletAddress]) {
        assert.ok(!allLogs.includes(secret), "lifecycle events must not leak secrets");
      }
    } finally {
      await app.close();
    }
  });
});

describe("proxy chain verification", () => {
  let api: MockApiServer;
  let apiBaseUrl: string;

  before(async () => {
    api = new MockApiServer();
    api.route("/api/matches", { json: [] });
    apiBaseUrl = await api.start();
  });

  after(async () => {
    await api.stop();
  });

  it("ignores forwarded IP headers by default (hops=0)", async () => {
    const app = await startTestApp({ apiBaseUrl });

    try {
      const token = app.createWalletToken();

      await app.request("/mcp", {
        token,
        headers: { "x-forwarded-for": "9.9.9.9" },
        body: mcpRequest("tools/list")
      });
      await app.request("/mcp", {
        token,
        headers: { "x-forwarded-for": "8.8.8.8" },
        body: mcpRequest("tools/list")
      });

      const received = app
        .parsedLogs()
        .filter((entry) => entry.event === "mcp_request_received")
        .slice(-2);

      assert.equal(received.length, 2);
      assert.ok(received[0].ipHash, "ipHash must be recorded");
      assert.match(String(received[0].ipHash), /^[0-9a-f]{12}$/);
      assert.notEqual(received[0].ipHash, ipHashOf("9.9.9.9"), "spoofed header must be ignored");
      assert.notEqual(received[1].ipHash, ipHashOf("8.8.8.8"), "spoofed header must be ignored");
      assert.equal(
        received[0].ipHash,
        received[1].ipHash,
        "both requests resolve to the same socket origin"
      );
    } finally {
      await app.close();
    }
  });

  it("uses the trusted hop and ignores spoofed entries when hops are configured", async () => {
    const app = await startTestApp({
      apiBaseUrl,
      env: { MCP_TRUST_PROXY_HOPS: "2" }
    });

    try {
      const token = app.createWalletToken();

      // Spoofed entry left of the two trusted hops must be ignored.
      await app.request("/mcp", {
        token,
        headers: { "x-forwarded-for": "9.9.9.9, 1.1.1.1, 2.2.2.2" },
        body: mcpRequest("tools/list")
      });

      const received = app
        .parsedLogs()
        .filter((entry) => entry.event === "mcp_request_received")
        .at(-1);
      assert.equal(received?.ipHash, ipHashOf("1.1.1.1"));
    } finally {
      await app.close();
    }
  });

  it("falls back to the socket address when the chain is shorter or invalid", async () => {
    const app = await startTestApp({
      apiBaseUrl,
      env: { MCP_TRUST_PROXY_HOPS: "2" }
    });

    try {
      const token = app.createWalletToken();

      // Fewer entries than trusted hops: fail closed to the socket address.
      await app.request("/mcp", {
        token,
        headers: { "x-forwarded-for": "2.2.2.2" },
        body: mcpRequest("tools/list")
      });
      let received = app
        .parsedLogs()
        .filter((entry) => entry.event === "mcp_request_received")
        .at(-1);
      assert.notEqual(received?.ipHash, ipHashOf("2.2.2.2"));

      // Non-IP value at the trusted position: fail closed as well.
      await app.request("/mcp", {
        token,
        headers: { "x-forwarded-for": "not-an-ip, 2.2.2.2" },
        body: mcpRequest("tools/list")
      });
      received = app
        .parsedLogs()
        .filter((entry) => entry.event === "mcp_request_received")
        .at(-1);
      assert.notEqual(received?.ipHash, ipHashOf("2.2.2.2"));
      assert.match(String(received?.ipHash), /^[0-9a-f]{12}$/);
    } finally {
      await app.close();
    }
  });
});
