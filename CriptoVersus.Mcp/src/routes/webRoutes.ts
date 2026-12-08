import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import express, { type Express } from "express";

import type { AppConfig } from "../config.js";
import { countTools } from "../mcp/serverFactory.js";

const currentDir = path.dirname(fileURLToPath(import.meta.url));
const publicDirCandidates = [
  path.resolve(currentDir, "..", "public"),
  path.resolve(currentDir, "..", "..", "src", "public"),
  path.resolve(currentDir, "..", "..", "public"),
  path.resolve(currentDir, "..", "..", "..", "src", "public")
];

const publicDir = publicDirCandidates.find((candidate) => fs.existsSync(candidate)) ?? publicDirCandidates[0];

export function registerWebRoutes(app: Express, config: AppConfig): void {
  const { enabled, dailyLimit, globalDailyLimit, toolRate, requestRate, maxResults } = config.publicAccess;
  const publicLimits = enabled
    ? `Public access is enabled. Per origin or shared budget: ${dailyLimit} tool calls per UTC day, ${toolRate} tool calls and ${requestRate} requests per minute. Global public quota: ${globalDailyLimit} tool calls per UTC day. Up to ${maxResults} results per public tool call.`
    : "Public access is currently disabled.";
  const developerLimits = `Personal tokens default to ${config.tokenDefaultDailyLimit} tool calls per UTC day. Authenticated MCP requests are limited to ${config.rateLimit.mcpPerToken} per credential per ${config.rateLimit.windowMs / 1000} seconds, subject to the global request limit.`;
  const render = (file: string): string => fs.readFileSync(path.join(publicDir, file), "utf8")
    .replace("{{publicLimits}}", publicLimits)
    .replace("{{developerLimits}}", developerLimits);
  const { portalAnalyticsId } = config;
  const multiverseEnabled = config.multiverse.enabled;
  const whaleOceanEnabled = config.whaleOcean.enabled;
  const candleBattleEnabled = config.candleBattle.enabled;
  const arenaPressureEnabled = config.arenaPressure.enabled;
  const totalTools = countTools("developer", config, "mcp-developer");
  const publicTools = enabled ? countTools("public", config, "mcp-public") : 0;
  const portal = render("index.html")
    .replace(/<!-- commercial-pilot -->([\s\S]*?)<!-- \/commercial-pilot -->/, config.commercialPilotPortalEnabled ? "$1" : "")
    .replace("{{publicAvailabilityKey}}", enabled ? "publicLabel" : "publicOff")
    .replace("{{publicAvailability}}", enabled ? "Public access" : "Public access disabled")
    .replace("{{publicToolCount}}", String(publicTools).padStart(2, "0"))
    .replace("{{totalToolCount}}", String(totalTools).padStart(2, "0"))
    .replace("{{multiverseGuideLink}}", multiverseEnabled
      ? '<p class="section-note"><a href="/llms.txt">Futures Multiverse</a> · <code>get_multiverse_forecast</code> · <code>get_universe_distribution</code></p>'
      : "")
    .replace("{{whaleOceanTools}}", whaleOceanEnabled
      ? '<p class="section-note"><strong>Whale Ocean</strong><br>' +
        '<code>get_whale_activity</code> · <span data-i18n="whaleActivityDescription">Market activity and Ocean Control</span><br>' +
        '<code>get_money_flow</code> · <span data-i18n="whaleFlowDescription">Aggressor volume and flow (personal token required)</span></p>'
      : "")
    .replace("{{arenaPressureTools}}", arenaPressureEnabled
      ? '<p class="section-note"><strong>Arena Pressure</strong><br>' +
        '<code>get_arena_pressure</code> · <span data-i18n="arenaPressureDescription">Visual pressure and data coverage</span><br>' +
        '<code>get_market_dominance</code> · <span data-i18n="arenaDominanceDescription">Visual dominance inputs (personal token required)</span></p>'
      : "")
    .replace("{{candleBattleTools}}", candleBattleEnabled
      ? '<p class="section-note"><strong>Candle Battles</strong><br>' +
        '<code>get_candle_battle</code> · <span data-i18n="candleBattleDescription">Arcade score and data coverage</span><br>' +
        '<code>get_candle_battle_rounds</code> · <span data-i18n="candleRoundsDescription">Confirmed rounds (personal token required)</span></p>'
      : "")
    .replace("{{serverVersion}}", () => config.serverVersion.replace(/[&<>]/g, (character) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[character] ?? character))
    .replace("<!-- portal-analytics -->", portalAnalyticsId
    ? `<script src="/portalAnalytics.js" defer data-measurement-id="${portalAnalyticsId}"></script>`
    : "");
  const agentGuide = render("llms.txt").replace("{{multiverseTools}}", multiverseEnabled
    ? "## Futures Multiverse\n\n" +
      "- get_multiverse_forecast: Persisted Monte Carlo win and draw probabilities (0 to 1), horizon and freshness. Available with anonymous access enabled or a personal token.\n" +
      "- get_universe_distribution: Outcome counts, terminal return and spread histograms and percentiles when available. Requires a personal token.\n\n" +
      "Both require a positive integer matchId. These are simulated statistical scenarios, not guarantees of future performance or investment advice.\n\n"
    : "").replace("{{whaleOceanTools}}", whaleOceanEnabled
    ? "## Whale Ocean\n\n" +
      "- get_whale_activity: Aggregate trade counts, large trade categories, financial dominance when supported and visual Ocean Control. Public access is available when enabled.\n" +
      "- get_money_flow: Quote-denominated aggressor buy and sell volumes, net flow, participation, classified counts and data coverage by asset. Requires a personal token.\n\n" +
      "Both require an integer matchId and report a bounded window of up to 30 seconds. Final windows describe historical match activity. Shark and Whale classify aggregate trade size. Observed flow does not predict prices.\n\n"
    : "").replace("{{arenaPressureTools}}", arenaPressureEnabled
    ? "## Arena Pressure\n\n" +
      "- get_arena_pressure: Visual pressure split, observed-input coverage and freshness. Available publicly when public access is enabled.\n" +
      "- get_market_dominance: Visual dominance inputs and optional ticker observations. Requires a personal token.\n\n" +
      "Both require a positive integer matchId. They use the Arena Pressure match-only fallback. Web sessions can include additional hot-match inputs.\n\n"
    : "").replace("{{candleBattleTools}}", candleBattleEnabled
    ? "## Candle Battles\n\n" +
      "- get_candle_battle: Public arcade summary with durable score, coverage and localized links.\n" +
      "- get_candle_battle_rounds: Confirmed round history. Requires a personal bearer token.\n\n" +
      "Use a positive integer matchId. History accepts offset (0 to 18) and limit (1 to 50, default 20). " +
      "Read nextOffset until null. Client animation, goals and Money Flow are outside the arcade round record.\n\n"
    : "");

  app.get("/", (_req, res) => {
    if (portalAnalyticsId) {
      res.append("Content-Security-Policy", [
        "script-src 'self' https://www.googletagmanager.com/gtag/",
        "connect-src 'self' https://www.googletagmanager.com https://*.google-analytics.com https://www.google.com",
        "img-src 'self' https://www.googletagmanager.com https://*.google-analytics.com"
      ].join("; "));
      res.setHeader("Referrer-Policy", "no-referrer");
    }
    res.type("html").send(portal);
  });
  app.get("/index.html", (_req, res) => { res.redirect(301, "/"); });
  app.get("/llms.txt", (_req, res) => { res.type("text/plain").send(agentGuide); });

  app.get("/access", (_req, res) => {
    res.setHeader("Cache-Control", "no-store").json({
      endpoint: `${config.publicBaseUrl}/mcp`,
      public: { enabled, dailyLimit, globalDailyLimit, toolRate, requestRate, maxResults },
      developerDailyLimit: config.tokenDefaultDailyLimit
    });
  });
  app.use(
    express.static(publicDir, {
      index: false
    })
  );
}
