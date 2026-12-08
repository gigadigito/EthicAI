import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { test, type TestContext } from "node:test";

import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport, StreamableHTTPError } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import BetterSqlite3 from "better-sqlite3";

import { migrationStatements } from "../src/db/migrations.js";
import { MockApiServer } from "./helpers/mockApi.js";
import { mcpRequest, sha256Hex, startTestApp, TEST_ADMIN_TOKEN, type TestApp } from "./helpers/testApp.js";

async function fixture(t: TestContext, env: Record<string, string> = {}) {
  const api = new MockApiServer();
  api.route("/api/matches", { json: [{ matchId: 1, teamA: "BTC", teamB: "ETH", status: "Ongoing" }] });
  api.route("/api/social/hot-matches", {
    json: [{ matchId: 2, homeSymbol: "SOLUSDC", awaySymbol: "XRPUSDT", hotScore: 90, publicUrl: "http://internal.invalid/private" }]
  });
  const apiBaseUrl = await api.start();
  t.after(() => api.stop());
  const app = await startTestApp({ apiBaseUrl, env: { MCP_PUBLIC_ENABLED: "true", ...env } });
  t.after(() => app.close());
  return { api, app, apiBaseUrl };
}

function connect(app: TestApp, token?: string) {
  const transport = new StreamableHTTPClientTransport(new URL("/mcp", app.baseUrl), {
    requestInit: token ? { headers: { Authorization: `Bearer ${token}` } } : {}
  });
  const client = new Client({ name: "phase-one-sdk", version: "1.0.0" });
  return client.connect(transport).then(() => client);
}

const live = "get_live_matches";
const hot = "get_hot_matches";
const stats = "get_match_stats";
const call = (name = live, args = {}) => mcpRequest("tools/call", { name, arguments: args });
const spoofedHeaders = (n: number) => ({
  "x-forwarded-for": `203.0.113.${n}`,
  "x-real-ip": `192.0.2.${n}`,
  "cf-connecting-ip": `198.51.100.${n}`,
  "user-agent": `Moonglade admin ${n}`
});

test("official SDK initializes, pings, lists and calls both anonymous tools", async (t) => {
  const { app, api } = await fixture(t, { MCP_PUBLIC_GLOBAL_DAILY_LIMIT: "3" });
  const client = await connect(app);
  t.after(() => client.close());
  assert.equal(client.getServerVersion()?.name, app.config.serverName);
  await client.ping();
  assert.deepEqual((await client.listTools()).tools.map(({ name }) => name).sort(), [hot, live]);
  const result = await client.callTool({ name: live });
  assert.notEqual(result.isError, true);
  assert.equal((result.structuredContent as { matches: { matchId: number }[] }).matches[0].matchId, 1);
  const hotResult = await client.callTool({ name: hot });
  assert.notEqual(hotResult.isError, true);
  const hotMatch = (hotResult.structuredContent as { matches: Record<string, unknown>[] }).matches[0];
  assert.equal(hotMatch.publicUrl, "https://www.criptoversus.example/en/match/2/sol-vs-xrp");
  assert.deepEqual(hotMatch.publicUrls, {
    en: "https://www.criptoversus.example/en/match/2/sol-vs-xrp",
    pt: "https://www.criptoversus.example/pt/partida/2/sol-vs-xrp",
    zh: "https://www.criptoversus.example/zh/match/2/sol-vs-xrp"
  });
  assert.doesNotMatch(JSON.stringify(hotResult), /internal\.invalid/);
  const protectedResult = await client.callTool({ name: stats, arguments: { matchId: 1 } });
  assert.equal(protectedResult.isError, true);
  assert.equal(((await client.callTool({ name: live })).structuredContent as { cacheHit: boolean }).cacheHit, true);
  await assert.rejects(
    () => client.callTool({ name: live }),
    (error) => error instanceof StreamableHTTPError && error.code === 429
  );
  assert.equal(api.countRequests("/api/matches"), 1);
  assert.equal(api.countRequests("/api/matches/1"), 0);
  assert.equal(app.store.getDailyUsage("public:global", "2026-12-01")?.tool_calls, 3);
  const events = app.parsedLogs();
  assert.ok(events.some((e) => e.event === "mcp_initialize" && e.clientName === "phase-one-sdk"));
  assert.ok(events.some((e) => e.jsonrpcMethod === "notifications/initialized"));
  assert.ok(events.some((e) => e.event === "tool_forbidden" && e.authKind === "mcp-public"));
  assert.ok(events.some((e) => e.event === "tool_cache_hit"));
  assert.ok(events.some((e) => e.event === "public_global_quota_exceeded"));
});

test("anonymous tool schemas expose public limits and only public result fields", async (t) => {
  const { app } = await fixture(t, { MCP_PUBLIC_MAX_RESULTS: "3" });
  const client = await connect(app);
  t.after(() => client.close());
  const tools = (await client.listTools()).tools;
  assert.deepEqual(tools.map(({ name }) => name).sort(), [hot, live]);
  for (const tool of tools) {
    const limit = tool.inputSchema.properties?.limit;
    assert.ok(limit && typeof limit === "object" && "maximum" in limit && "default" in limit);
    assert.equal(limit.maximum, 3);
    assert.equal(limit.default, 3);
    assert.ok(!tool.inputSchema.required?.includes("limit"));
    assert.deepEqual(Object.keys(tool.outputSchema?.properties ?? {}).sort(), ["cacheHit", "cachedAt", "matches"]);
  }
  const tool = tools.find(({ name }) => name === hot);
  const threshold = tool?.inputSchema.properties?.minHotScore;
  assert.ok(threshold && typeof threshold === "object" &&
    "minimum" in threshold && "maximum" in threshold && "default" in threshold);
  assert.equal(threshold.minimum, 0);
  assert.equal(threshold.maximum, 100);
  assert.equal(threshold.default, 50);
  const result = await client.callTool({ name: hot });
  assert.notEqual(result.isError, true);
  assert.doesNotMatch(JSON.stringify(result), /internal\.invalid|private|wallet|totalBets/i);
});

test("credential classes remain separate and invalid credentials never use Public", async (t) => {
  const { app } = await fixture(t);
  const wallet = app.createWalletToken();
  for (const token of [wallet, TEST_ADMIN_TOKEN]) {
    const client = await connect(app, token);
    try {
      assert.equal((await client.listTools()).tools.length, 4);
    } finally {
      await client.close();
    }
  }
  const request = mcpRequest("tools/list");
  for (const authorization of ["", "Basic invalid", "Bearer invalid", `Bearer ${wallet} extra`, `Bearer ${app.createRevokedToken()}`]) {
    const response = await app.request("/mcp", { headers: { authorization }, body: request });
    assert.equal(response.status, 401);
  }
  const events = app.parsedLogs();
  for (const authKind of ["mcp-wallet", "mcp-admin"]) {
    assert.ok(events.some((e) => e.event === "auth_accepted" && e.authKind === authKind));
  }
  assert.ok(!JSON.stringify(events).includes(wallet));
});

test("feature disabled, Origin validation and GET behavior", async (t) => {
  const { app } = await fixture(t, { MCP_PUBLIC_ENABLED: "false" });
  assert.equal((await app.request("/access")).json.public.enabled, false);
  assert.equal((await app.request("/mcp", { body: mcpRequest("ping") })).status, 401);
  assert.equal((await app.request("/mcp", { headers: { origin: "https://untrusted.example" }, token: TEST_ADMIN_TOKEN, body: mcpRequest("ping") })).status, 403);
  assert.equal((await app.request("/mcp", { headers: { origin: app.config.publicOrigin }, token: TEST_ADMIN_TOKEN, body: mcpRequest("ping") })).status, 200);
  assert.equal((await app.request("/mcp")).status, 405);
  assert.equal((await app.request("/mcp", { headers: { origin: "null" } })).status, 403);
});

test("shared origin quota is atomic, persistent and ignores header spoofing", async (t) => {
  const { app, apiBaseUrl } = await fixture(t, { MCP_PUBLIC_DAILY_LIMIT: "2" });
  const outcomes = await Promise.all(Array.from({ length: 5 }, (_, n) =>
    app.request("/mcp", { body: call(), headers: spoofedHeaders(n + 1) })
  ));
  assert.equal(outcomes.filter(({ status }) => status === 200).length, 2);
  assert.equal(outcomes.filter(({ status }) => status === 429).length, 3);
  assert.equal(app.store.getDailyUsage("public:global", "2026-12-01")?.tool_calls, 2);
  assert.ok(app.parsedLogs().some((e) => e.event === "public_quota_exceeded"));
  const restarted = await startTestApp({
    apiBaseUrl, dbPath: app.config.tokenDbPath, preserveDatabase: true,
    env: { MCP_PUBLIC_ENABLED: "true", MCP_PUBLIC_DAILY_LIMIT: "2" }
  });
  try {
    assert.equal((await restarted.request("/mcp", { body: call() })).status, 429);
    restarted.clock.advanceMs(86_400_000);
    assert.equal((await restarted.request("/mcp", { body: call() })).status, 200);
  } finally {
    await restarted.close();
  }
});

test("verified origins have independent daily budgets behind the configured chain", async (t) => {
  const { app } = await fixture(t, {
    MCP_TRUST_PROXY_HOPS: "2",
    MCP_PUBLIC_ORIGIN_HMAC_SECRET: "test-only-public-origin-hmac-secret",
    MCP_PUBLIC_DAILY_LIMIT: "1",
    MCP_PUBLIC_GLOBAL_DAILY_LIMIT: "2"
  });
  const request = (chain: string) => app.request("/mcp", { body: call(), headers: { "x-forwarded-for": chain } });
  assert.equal((await request("2001:db8::1, 192.0.2.1")).status, 200);
  assert.equal((await request("198.51.100.4, 2001:0db8:0:0:0:0:0:1, 192.0.2.1")).status, 429);
  assert.equal((await request("2001:db8::2, 192.0.2.1")).status, 200);
  assert.equal((await request("2001:db8::3, 192.0.2.1")).status, 429);
  assert.doesNotMatch(JSON.stringify(app.parsedLogs()), /2001:db8|192\.0\.2\.1/);
});

test("public upstream concurrency, parameter bounds and request rates", async (t) => {
  const { app, api } = await fixture(t, {
    MCP_PUBLIC_MAX_CONCURRENT_API_REQUESTS: "1",
    MCP_PUBLIC_TOOL_RATE_LIMIT_PER_MINUTE: "4",
    MCP_PUBLIC_REQUEST_RATE_LIMIT_PER_MINUTE: "5",
    MCP_API_ACQUIRE_TIMEOUT_MS: "80"
  });
  let markStarted!: () => void;
  const started = new Promise<void>((resolve) => { markStarted = resolve; });
  api.route("/api/matches", () => {
    markStarted();
    return { delayMs: 400, json: [] };
  });
  const first = app.request("/mcp", { body: call(live, { limit: 1 }) });
  await started;
  const second = await app.request("/mcp", { body: call(live, { limit: 2 }) });
  assert.equal(second.json.result.isError, true);
  assert.equal((await first).json.result.isError, undefined);
  assert.equal(api.countRequests("/api/matches"), 1);
  assert.equal((await app.request("/mcp", { body: call(live, { limit: 11 }) })).json.result.isError, true);
  assert.equal((await app.request("/mcp", { body: call(stats), headers: spoofedHeaders(1) })).json.result.isError, true);
  assert.equal((await app.request("/mcp", { body: call() })).status, 429);
  assert.equal((await app.request("/mcp", { body: mcpRequest("ping") })).status, 429);
  assert.ok(app.parsedLogs().some((e) => e.event === "tool_upstream_failed"));
});

test("CLI creates, lists and revokes against a migrated Phase 0 SQLite database", async (t) => {
  const { app, apiBaseUrl } = await fixture(t);
  const migrationPath = app.config.tokenDbPath + ".legacy";
  const legacy = new BetterSqlite3(migrationPath);
  for (const sql of migrationStatements) legacy.exec(sql);
  const walletToken = app.createWalletToken();
  legacy.prepare(`
    INSERT INTO mcp_tokens (wallet_address, name, token_hash, token_prefix, created_at, daily_limit)
    VALUES ('legacy-owner', 'legacy', ?, 'cv_mcp_', '2026-01-01T00:00:00.000Z', 1000)
  `).run(sha256Hex(walletToken));
  legacy.close();
  const upgraded = await startTestApp({ apiBaseUrl, dbPath: migrationPath, startIso: new Date().toISOString() });
  try {
    const cli = (...args: string[]) => {
      const output = spawnSync(process.execPath, [fileURLToPath(new URL("../src/tokenCli.js", import.meta.url)), ...args], {
        encoding: "utf8",
        env: {
          SystemRoot: process.env.SystemRoot,
          NODE_ENV: "production",
          CRIPTO_VERSUS_API_BASE_URL: apiBaseUrl,
          MCP_TOKEN_DB_PATH: migrationPath
        }
      });
      assert.equal(output.status, 0, output.stderr);
      return { json: JSON.parse(output.stdout), audit: output.stderr };
    };
    const created = cli("create", "--name", "phase-one", "--quota", "12", "--expires-in-days", "1");
    const { id, token, expiresAt } = created.json;
    assert.match(created.audit, /token_created/);
    assert.ok(!created.audit.includes(token));
    const listed = cli("list");
    assert.equal(listed.json[0].daily_limit, 12);
    assert.equal(listed.json[0].expires_at, expiresAt);
    assert.ok(!JSON.stringify(listed).includes(token));
    assert.ok(!JSON.stringify(listed).includes(sha256Hex(token)));
    const other = cli("create", "--name", "other-client", "--quota", "3");
    const today = new Date().toISOString().slice(0, 10);
    for (const [credentialId, usageDate] of [[`token:${id}`, today], [`token:${other.json.id}`, today],
      [`token:${id}`, "2026-01-01"]]) {
      upgraded.store.tryConsumeToolQuota({ credentialId, usageDate, dailyLimit: 12 });
      upgraded.store.recordToolOutcome({ credentialId, usageDate, success: usageDate === today, durationMs: 1 });
    }
    for (const [credentialId, toolName] of [[`token:${id}`, live], [`token:${other.json.id}`, hot]]) {
      upgraded.store.insertAuditEvent({
        ts: new Date().toISOString(), requestId: "test", event: "tool_execution_succeeded", credentialId, toolName
      });
    }
    const report = cli("usage", String(id));
    assert.equal(report.json.status, "active");
    assert.equal(report.json.daily_limit, 12);
    assert.equal(report.json.used_today, 1);
    assert.equal(report.json.remaining_today, 11);
    assert.equal(report.json.retained_usage.active_days, 2);
    assert.equal(report.json.retained_usage.tool_success, 1);
    assert.equal(report.json.retained_usage.tool_fail, 1);
    assert.deepEqual(report.json.retained_top_tools, [{ tool_name: live, executions: 1 }]);
    assert.doesNotMatch(JSON.stringify(report), /token_hash|wallet_address|cv_mcp_/);
    assert.deepEqual(cli("expiring", "--within-days", "2").json.tokens.map((row: { id: number }) => row.id), [id]);
    // The synchronous CLI subprocess can outlast an idle HTTP connection.
    const list = (value: string) => upgraded.request("/mcp", {
      token: value,
      headers: { connection: "close" },
      body: mcpRequest("tools/list")
    });
    assert.equal((await list(walletToken)).status, 200);
    assert.equal((await list(token)).json.result.tools.length, 4);
    assert.ok(upgraded.parsedLogs().some((e) => e.authKind === "mcp-developer"));
    upgraded.clock.setTo(new Date(expiresAt));
    assert.equal((await list(token)).status, 401);
    upgraded.clock.advanceMs(-86_400_000);
    assert.match(cli("revoke", String(id)).audit, /token_revoked/);
    assert.equal(cli("usage", String(id)).json.status, "revoked");
    assert.deepEqual(cli("expiring").json.tokens, []);
    const sqlite = new BetterSqlite3(migrationPath);
    try {
      sqlite.prepare("UPDATE mcp_tokens SET expires_at = ? WHERE id = ?").run("2026-01-01T00:00:00.000Z", other.json.id);
    } finally {
      sqlite.close();
    }
    assert.equal(cli("usage", String(other.json.id)).json.status, "expired");
    assert.equal((await list(token)).status, 401);
    assert.equal((await list(walletToken)).status, 200);
  } finally {
    await upgraded.close();
  }
});

test("public cache stays bounded and public errors conceal upstream details", async (t) => {
  const { app, api } = await fixture(t, { MCP_CACHE_MAX_ENTRIES: "2" });
  for (const limit of [1, 2, 3, 1]) {
    const result = await app.request("/mcp", { body: call(live, { limit }) });
    assert.equal(result.json.result.structuredContent.cacheHit, false);
  }
  assert.equal(api.countRequests("/api/matches"), 4);

  const internalDetail = "diagnostic http://internal.invalid/private";
  api.route("/api/social/hot-matches", { status: 500, json: { error: internalDetail } });
  const result = await app.request("/mcp", { body: call(hot) });
  assert.equal(result.json.result.isError, true);
  assert.ok(!result.text.includes(internalDetail));
  assert.ok(!JSON.stringify(app.parsedLogs()).includes(internalDetail));
  assert.ok(app.parsedLogs().some((event) => event.event === "tool_upstream_failed" && event.authKind === "mcp-public"));
  const access = await app.request("/access");
  assert.equal(access.json.public.enabled, true);
  assert.equal(access.headers.get("cache-control"), "no-store");
  assert.ok(!access.text.includes(app.config.apiBaseUrl));
});

test("public audit persistence fails open while quota persistence fails closed", async (t) => {
  const { app, api } = await fixture(t);
  const token = app.createWalletToken();
  t.mock.method(app.store, "insertAuditEvent", () => { throw new Error("audit unavailable"); });
  const first = await app.request("/mcp", { body: call(), headers: { "user-agent": token } });
  assert.equal(first.status, 200);
  assert.equal(api.countRequests("/api/matches"), 1);
  assert.ok(app.parsedLogs().some((event) => event.event === "audit_persist_failed"));
  assert.ok(!JSON.stringify(app.parsedLogs()).includes(token));

  t.mock.method(app.store, "tryConsumePublicQuota", () => { throw new Error("quota unavailable"); });
  const second = await app.request("/mcp", { body: call(live, { limit: 2 }) });
  assert.equal(second.status, 500);
  assert.equal(api.countRequests("/api/matches"), 1);
});
