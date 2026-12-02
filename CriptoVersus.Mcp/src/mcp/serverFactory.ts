import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";

import type { ToolContext } from "./toolContext.js";
import { registerGetHotMatchesTool } from "../tools/getHotMatches.js";
import { registerGetLiveMatchesTool } from "../tools/getLiveMatches.js";
import { registerGetMatchStatsTool } from "../tools/getMatchStats.js";
import { registerGetRankingsTool } from "../tools/getRankings.js";

export const KNOWN_TOOL_NAMES = new Set([
  "get_live_matches",
  "get_hot_matches",
  "get_match_stats",
  "get_rankings"
]);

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

  registerGetLiveMatchesTool(server, ctx);
  registerGetHotMatchesTool(server, ctx);
  registerGetMatchStatsTool(server, ctx);
  registerGetRankingsTool(server, ctx);

  return server;
}
