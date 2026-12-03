import { z } from "zod";

import { normalizeCacheKey } from "../http/ttlCache.js";
import { registerInstrumentedTool, toolUpstreamOptions, type ToolContext } from "../mcp/toolContext.js";
import { formatToolErrorResult, toToolJsonResult, ValidationError } from "../utils/errors.js";
import { sanitizeText } from "../utils/logger.js";

type StatsArenaTeamApiItem = {
  TeamId?: number;
  teamId?: number;
  Symbol?: string;
  symbol?: string;
  DisplaySymbol?: string;
  displaySymbol?: string;
  DisplayName?: string;
  displayName?: string;
  Rank?: number;
  rank?: number;
  Matches?: number;
  matches?: number;
  Wins?: number;
  wins?: number;
  Losses?: number;
  losses?: number;
  Draws?: number;
  draws?: number;
  WinRate?: number;
  winRate?: number;
  AverageScore?: number;
  averageScore?: number;
  TotalScore?: number;
  totalScore?: number;
  CurrentStreak?: string;
  currentStreak?: string;
  Momentum?: string;
  momentum?: string;
  LastMatchUtc?: string | null;
  lastMatchUtc?: string | null;
};

type PagedResultApiItem = {
  Items?: StatsArenaTeamApiItem[];
  items?: StatsArenaTeamApiItem[];
  TotalItems?: number;
  totalItems?: number;
};

/**
 * Contract change (documented in README): the `type` parameter now accepts
 * only "teams" (the asset arena ranking backed by GET /api/stats/teams).
 * The previous "assets" and "agents" values targeted an endpoint that never
 * existed; they are rejected with an explicit message instead of a generic
 * validation error. The default changed from "assets" to "teams".
 */
export function registerGetRankingsTool(
  server: Parameters<typeof registerInstrumentedTool>[0],
  ctx: ToolContext
): void {
  registerInstrumentedTool(
    server,
    ctx,
    "get_rankings",
    {
      title: "Get Rankings",
      description:
        "Returns the public CriptoVersus arena ranking by asset (type 'teams'): rank, wins, losses, win rate and score statistics computed from completed matches. Read-only.",
      inputSchema: {
        type: z.string().default("teams"),
        limit: z.number().int().positive().max(100).default(20)
      },
      annotations: {
        readOnlyHint: true,
        idempotentHint: true
      }
    },
    async ({ type = "teams", limit = 20 }) => {
      const requestedType = sanitizeText(String(type ?? "teams")).trim().toLowerCase();

      if (requestedType !== "teams") {
        return formatToolErrorResult(
          new ValidationError(
            `Ranking type '${requestedType}' is not supported. Only 'teams' (asset arena ranking) is available; 'assets' and 'agents' have no backing implementation.`
          )
        );
      }

      try {
        const cappedLimit = Math.min(100, Math.max(1, Number(limit) || 20));
        // The API clamps pageSize to 10..100; request at least 10 and slice.
        const pageSize = Math.min(100, Math.max(10, cappedLimit));

        const { value, cachedAt, cacheHit } = await ctx.client.getJsonCached<PagedResultApiItem>(
          `/api/stats/teams?page=1&pageSize=${pageSize}`,
          {
            key: normalizeCacheKey("rankings", { type: "teams", limit: cappedLimit }),
            ttlMs: ctx.config.cache.rankingsTtlMs
          },
          toolUpstreamOptions(ctx)
        );

        const items = Array.isArray(value?.items) ? value.items : Array.isArray(value?.Items) ? value.Items : [];

        const rankings = items.slice(0, cappedLimit).map((item) => ({
          rank: item.rank ?? item.Rank ?? 0,
          teamId: item.teamId ?? item.TeamId ?? 0,
          symbol: item.symbol ?? item.Symbol ?? "",
          displaySymbol: item.displaySymbol ?? item.DisplaySymbol ?? "",
          displayName: item.displayName ?? item.DisplayName ?? "",
          matches: item.matches ?? item.Matches ?? 0,
          wins: item.wins ?? item.Wins ?? 0,
          losses: item.losses ?? item.Losses ?? 0,
          draws: item.draws ?? item.Draws ?? 0,
          winRate: item.winRate ?? item.WinRate ?? 0,
          averageScore: item.averageScore ?? item.AverageScore ?? 0,
          totalScore: item.totalScore ?? item.TotalScore ?? 0,
          currentStreak: item.currentStreak ?? item.CurrentStreak ?? "",
          momentum: item.momentum ?? item.Momentum ?? "",
          lastMatchUtc: item.lastMatchUtc ?? item.LastMatchUtc ?? null
        }));

        return toToolJsonResult({
          type: "teams",
          rankings,
          totalItems: value?.totalItems ?? value?.TotalItems ?? rankings.length,
          cachedAt,
          cacheHit
        });
      } catch (error) {
        return formatToolErrorResult(error);
      }
    }
  );
}
