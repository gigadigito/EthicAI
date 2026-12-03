import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import express, { type Express } from "express";

import type { AppConfig } from "../config.js";

const currentDir = path.dirname(fileURLToPath(import.meta.url));
const publicDirCandidates = [
  path.resolve(currentDir, "..", "public"),
  path.resolve(currentDir, "..", "..", "src", "public"),
  path.resolve(currentDir, "..", "..", "public")
];

const publicDir = publicDirCandidates.find((candidate) => fs.existsSync(candidate)) ?? publicDirCandidates[0];

export function registerWebRoutes(app: Express, config: AppConfig): void {
  app.get("/access", (_req, res) => {
    const { enabled, dailyLimit, globalDailyLimit, toolRate, requestRate, maxResults } = config.publicAccess;
    res.setHeader("Cache-Control", "no-store").json({
      endpoint: `${config.publicBaseUrl}/mcp`,
      public: { enabled, dailyLimit, globalDailyLimit, toolRate, requestRate, maxResults },
      developerDailyLimit: config.tokenDefaultDailyLimit
    });
  });
  app.use(
    express.static(publicDir, {
      index: "index.html"
    })
  );
}
