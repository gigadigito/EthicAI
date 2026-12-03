import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { runInNewContext } from "node:vm";

import { startGa4Telemetry } from "../src/audit/ga4.js";
import { createLogger } from "../src/utils/logger.js";
import { MockApiServer } from "./helpers/mockApi.js";
import { mcpRequest, startTestApp, TEST_ADMIN_TOKEN } from "./helpers/testApp.js";

const website = "https://mcp.criptoversus.com/";
const documents = [
  ["/", "text/html"],
  ["/robots.txt", "text/plain"],
  ["/sitemap.xml", "application/xml"],
  ["/llms.txt", "text/plain"],
  ["/server.json", "application/json"]
] as const;

test("anonymous discovery documents return the expected MIME types without private configuration", async (t) => {
  const apiBaseUrl = "http://internal-test-api.invalid:8080";
  const app = await startTestApp({ apiBaseUrl, env: { MCP_PUBLIC_ORIGIN_HMAC_SECRET: "test-private-origin-key" } });
  t.after(() => app.close());

  const responses = await Promise.all(documents.map(async ([path, mime]) => {
    const response = await app.request(path);
    assert.equal(response.status, 200, path);
    assert.equal(response.headers.get("content-type")?.split(";")[0], mime, path);
    for (const privateValue of [TEST_ADMIN_TOKEN, apiBaseUrl, app.config.tokenDbPath, "test-private-origin-key"]) {
      assert.ok(!response.text.includes(privateValue), path);
    }
    assert.doesNotMatch(response.text, /MCP_AUTH_TOKEN|MCP_GA4_API_SECRET|.sqlite|cv_(?:mcp|session)_[0-9a-f]{48}/i, path);
    return response.text;
  }));

  const [portal, robots, sitemap, guide, manifest] = responses;
  assert.match(robots, /^User-agent: */m);
  assert.ok(robots.includes(`Sitemap: ${website}sitemap.xml`));
  assert.deepEqual([...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map((match) => match[1]), [website]);
  assert.match(guide, /Public access is currently disabled/);
  assert.ok(portal.includes('rel="canonical" href="' + website + '"'));
  assert.match(portal, /name="description"/);
  assert.match(portal, /property="og:url"/);
  assert.match(portal, /name="twitter:card"/);
  const structuredData = portal.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/);
  assert.equal(JSON.parse(structuredData?.[1] ?? "{}").url, website);
  assert.equal((await app.request("/tokens")).status, 401);

  const file = readFileSync(new URL("../../src/public/server.json", import.meta.url), "utf8");
  assert.equal(manifest, file);
  const registry = JSON.parse(file);
  assert.deepEqual(Object.keys(registry).sort(), ["$schema", "description", "name", "remotes", "title", "version", "websiteUrl"]);
  assert.equal(registry.$schema, "https://static.modelcontextprotocol.io/schemas/2025-12-11/server.schema.json");
  assert.equal(registry.name, "com.criptoversus/mcp");
  assert.equal(registry.title, "CriptoVersus MCP");
  assert.equal(registry.websiteUrl, website);
  assert.ok(registry.description.length > 0 && registry.description.length <= 100);
  assert.equal(registry.version, (await app.request("/health")).json.version);
  assert.deepEqual(registry.remotes, [{ type: "streamable-http", url: website + "mcp" }]);
});

test("portal renders connection instructions, account controls and effective limits before JavaScript", async (t) => {
  const app = await startTestApp({
    apiBaseUrl: "http://127.0.0.1:1",
    env: { MCP_PUBLIC_ENABLED: "true", MCP_PUBLIC_DAILY_LIMIT: "21", MCP_TOKEN_DEFAULT_DAILY_LIMIT: "1234" }
  });
  t.after(() => app.close());
  const portal = (await app.request("/")).text;
  const guide = (await app.request("/llms.txt")).text;

  for (const document of [portal, guide]) {
    assert.match(document, /Public access is enabled/);
    assert.match(document, /21 tool calls per UTC day/);
    assert.match(document, /1234 tool calls per UTC day/);
    assert.doesNotMatch(document, /\{\{(?:public|developer)Limits\}\}/);
    assert.ok(document.includes(website + "mcp"));
  }
  for (const id of ["endpointUrl", "copyEndpointButton", "connectWalletButton", "tokenForm", "tokenList"]) {
    assert.equal(portal.split(`id="${id}"`).length, 2);
  }
  assert.ok(portal.includes('href="/llms.txt"'));
  assert.ok(portal.includes('href="/server.json"'));
  const script = await app.request("/app.js");
  assert.equal(script.status, 200);
  type Click = (event: { isTrusted: boolean }) => void | Promise<void>;
  const listeners = new Map<string, Click>();
  const nodes = new Map([...portal.matchAll(/id="([^"]+)"/g)].map(([, id]) => [id, {
    textContent: id === "endpointUrl" ? website + "mcp" : "",
    addEventListener: (type: string, handler: Click) => listeners.set(`${id}:${type}`, handler)
  }]));
  let clipboard = "";
  let failCopy = false;
  const portalEvents: string[] = [];
  // Bind the shipped handlers without triggering wallet or network operations.
  runInNewContext(script.text + "\nbindEvents();", {
    Event,
    document: {
      getElementById: (id: string) => nodes.get(id),
      addEventListener: () => {},
      querySelectorAll: () => [],
      dispatchEvent: (event: Event) => portalEvents.push(event.type)
    },
    localStorage: { getItem: () => null },
    navigator: {
      language: "en",
      clipboard: {
        writeText: async (value: string) => {
          if (failCopy) throw new Error("Clipboard unavailable");
          clipboard = value;
        }
      }
    }
  });
  const copy = listeners.get("copyEndpointButton:click");
  assert.ok(copy);
  await copy({ isTrusted: true });
  assert.equal(clipboard, website + "mcp");
  assert.equal(nodes.get("endpointCopyStatus")?.textContent, "Endpoint copied.");
  await copy({ isTrusted: false });
  failCopy = true;
  await copy({ isTrusted: true });
  assert.deepEqual(portalEvents, ["mcp:portal-endpoint-copied"]);
  const alias = await fetch(app.baseUrl + "/index.html", { redirect: "manual" });
  assert.equal(alias.status, 301);
  assert.equal(alias.headers.get("location"), "/");
  await alias.body?.cancel();
});

test("discovery does not spend quota or produce MCP telemetry, and tool requests retain both", async (t) => {
  const sent: Array<{ name: string }> = [];
  const telemetry = startGa4Telemetry({
    env: {
      NODE_ENV: "test",
      MCP_GA4_ENABLED: "true",
      MCP_GA4_MEASUREMENT_ID: "G-TEST",
      MCP_GA4_API_SECRET: "mock-only",
      MCP_GA4_CLIENT_ID: "1234567890.1234567891",
      MCP_GA4_FLUSH_INTERVAL_SECONDS: "1"
    },
    logger: createLogger({ sink: () => {} }),
    send: async (_url, options) => {
      sent.push(...JSON.parse(String(options?.body)).events);
      return new Response(null, { status: 204 });
    }
  })!;
  t.after(() => telemetry.close());
  const api = new MockApiServer();
  api.route("/api/matches", { json: [] });
  const app = await startTestApp({
    apiBaseUrl: await api.start(),
    env: { MCP_PUBLIC_ENABLED: "true", MCP_PUBLIC_GLOBAL_DAILY_LIMIT: "1" },
    onAudit: telemetry.enqueue
  });
  t.after(() => api.stop());
  t.after(() => app.close());

  await Promise.all(documents.map(([path]) => app.request(path)));
  assert.equal(app.store.getDailyUsage("public:global", "2026-12-01")?.tool_calls ?? 0, 0);
  assert.equal(app.parsedLogs().some((event) => String(event.event).startsWith("mcp_")), false);
  const list = mcpRequest("tools/list");
  const publicList = await app.request("/mcp", { body: list });
  const personalList = await app.request("/mcp", { body: list, token: app.createWalletToken() });
  assert.deepEqual(publicList.json.result.tools.map((tool: { name: string }) => tool.name).sort(),
    ["get_hot_matches", "get_live_matches"]);
  assert.deepEqual(personalList.json.result.tools.map((tool: { name: string }) => tool.name).sort(),
    ["get_hot_matches", "get_live_matches", "get_match_stats", "get_rankings"]);
  const call = { body: mcpRequest("tools/call", { name: "get_live_matches", arguments: {} }) };
  assert.notEqual((await app.request("/mcp", call)).json.result.isError, true);
  assert.equal((await app.request("/mcp", call)).status, 429);
  for (let attempts = 0; !sent.some((event) => event.name === "mcp_quota_exceeded") && attempts < 75; attempts++) {
    await delay(25);
  }
  assert.deepEqual(sent.map((event) => event.name),
    ["mcp_tools_list", "mcp_tools_list", "mcp_tool_success", "mcp_quota_exceeded"]);
});
