import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";

import type { ToolContext } from "./toolContext.js";
import { registerGetHotMatchesTool } from "../tools/getHotMatches.js";
import { registerGetLiveMatchesTool } from "../tools/getLiveMatches.js";
import { registerGetMatchStatsTool } from "../tools/getMatchStats.js";
import { registerGetRankingsTool } from "../tools/getRankings.js";
import { registerGetMultiverseForecastTool, registerGetUniverseDistributionTool } from "../tools/futuresMultiverse.js";

const toolCatalog = [
  { name: "get_live_matches", access: "public", register: registerGetLiveMatchesTool },
  { name: "get_hot_matches", access: "public", register: registerGetHotMatchesTool },
  { name: "get_match_stats", access: "developer", register: registerGetMatchStatsTool },
  { name: "get_rankings", access: "developer", register: registerGetRankingsTool },
  { name: "get_multiverse_forecast", access: "public", multiverse: true, register: registerGetMultiverseForecastTool },
  { name: "get_universe_distribution", access: "developer", multiverse: true, register: registerGetUniverseDistributionTool }
] as const;

export function isKnownTool(name: unknown): name is typeof toolCatalog[number]["name"] {
  return toolCatalog.some((entry) => entry.name === name);
}

const planLevel = { public: 0, developer: 1, premium: 2 } as const;
export type AccessPlan = keyof typeof planLevel;

export function getAccessPlan(authKind: string): AccessPlan {
  return authKind === "mcp-public" ? "public" : "developer";
}

export function getToolAccess(
  plan: AccessPlan, name: unknown, multiverseEnabled: boolean, authKind: string
): "allowed" | "forbidden" | "unknown" {
  const tool = toolCatalog.find((entry) => entry.name === name);
  if (!tool || ("multiverse" in tool && !multiverseEnabled)) return "unknown";
  if (tool.name === "get_universe_distribution" &&
      !["mcp-admin", "mcp-wallet", "mcp-developer"].includes(authKind)) return "forbidden";
  return planLevel[plan] >= planLevel[tool.access] ? "allowed" : "forbidden";
}

export function countTools(plan: AccessPlan, multiverseEnabled: boolean, authKind: string): number {
  return toolCatalog.filter(({ name }) => getToolAccess(plan, name, multiverseEnabled, authKind) === "allowed").length;
}

/**
 * Creates a per-request McpServer. The transport is stateless, so each HTTP
 * request builds its own server instance bound to the request scope
 * (request id, credential, client classification) for auditing.
 */
export function createMcpServer(ctx: ToolContext): McpServer {
  const server = new McpServer(
    {
      name: ctx.config.serverName,
      version: ctx.config.serverVersion
    },
    {
      instructions:
        "CriptoVersus MCP is a read-only server for public arena, match and social data. Never use it for financial operations, private keys, custody, ledger access, or direct database queries."
    }
  );

  for (const tool of toolCatalog) {
    if (getToolAccess(ctx.scope.plan, tool.name, ctx.config.multiverse.enabled, ctx.scope.authKind) === "allowed") {
      tool.register(server, ctx);
    }
  }

  return server;
}
