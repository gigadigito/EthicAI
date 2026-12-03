import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";

import type { ToolContext } from "./toolContext.js";
import { registerGetHotMatchesTool } from "../tools/getHotMatches.js";
import { registerGetLiveMatchesTool } from "../tools/getLiveMatches.js";
import { registerGetMatchStatsTool } from "../tools/getMatchStats.js";
import { registerGetRankingsTool } from "../tools/getRankings.js";

const toolCatalog = [
  { name: "get_live_matches", access: "public", register: registerGetLiveMatchesTool },
  { name: "get_hot_matches", access: "public", register: registerGetHotMatchesTool },
  { name: "get_match_stats", access: "developer", register: registerGetMatchStatsTool },
  { name: "get_rankings", access: "developer", register: registerGetRankingsTool }
] as const;

export function isKnownTool(name: unknown): name is typeof toolCatalog[number]["name"] {
  return toolCatalog.some((entry) => entry.name === name);
}

const planLevel = { public: 0, developer: 1, premium: 2 } as const;
export type AccessPlan = keyof typeof planLevel;

export function getAccessPlan(authKind: string): AccessPlan {
  return authKind === "mcp-public" ? "public" : "developer";
}

export function getToolAccess(plan: AccessPlan, name: unknown): "allowed" | "forbidden" | "unknown" {
  const tool = toolCatalog.find((entry) => entry.name === name);
  if (!tool) return "unknown";
  return planLevel[plan] >= planLevel[tool.access] ? "allowed" : "forbidden";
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
    if (getToolAccess(ctx.scope.plan, tool.name) === "allowed") {
      tool.register(server, ctx);
    }
  }

  return server;
}
