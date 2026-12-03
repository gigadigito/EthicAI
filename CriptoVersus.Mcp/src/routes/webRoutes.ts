import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import express, { type Express } from "express";

import type { AppConfig } from "../config.js";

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
  const portal = render("index.html")
    .replace("{{publicAvailabilityKey}}", enabled ? "publicLabel" : "publicOff")
    .replace("{{publicAvailability}}", enabled ? "Public access" : "Public access disabled")
    .replace("{{publicToolCount}}", enabled ? "02" : "00")
    .replace("{{serverVersion}}", () => config.serverVersion.replace(/[&<>]/g, (character) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[character] ?? character))
    .replace("<!-- portal-analytics -->", portalAnalyticsId
    ? `<script src="/portalAnalytics.js" defer data-measurement-id="${portalAnalyticsId}"></script>`
    : "");
  const agentGuide = render("llms.txt");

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
