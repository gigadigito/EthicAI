import { z } from "zod";

import { normalizeCacheKey } from "../http/ttlCache.js";
import { toolUpstreamOptions, registerInstrumentedTool, type ToolContext } from "../mcp/toolContext.js";
import { buildMatchPublicUrls } from "../publicUrls.js";
import { formatToolErrorResult, toToolJsonResult } from "../utils/errors.js";

type SocialHotMatchApiItem = {
  MatchId?: number;
  matchId?: number;
  HomeSymbol?: string;
  homeSymbol?: string;
  AwaySymbol?: string;
  awaySymbol?: string;
  HomeGoals?: number;
  homeGoals?: number;
  AwayGoals?: number;
  awayGoals?: number;
  Status?: string;
  status?: string;
  Minute?: number;
  minute?: number;
  HotScore?: number;
  hotScore?: number;
  Reason?: string;
  reason?: string;
};

const publicMatchSchema = z.object({
  matchId: z.number().int().positive(),
  homeSymbol: z.string(),
  awaySymbol: z.string(),
  score: z.string(),
  status: z.string(),
  minute: z.number().finite(),
  hotScore: z.number().finite(),
  reason: z.string(),
  publicUrl: z.string(),
  publicUrls: z.object({ en: z.string(), pt: z.string(), zh: z.string() })
});

export function registerGetHotMatchesTool(
  server: Parameters<typeof registerInstrumentedTool>[0],
  ctx: ToolContext
): void {
  const maxResults = ctx.scope.plan === "public" ? ctx.config.publicAccess.maxResults : 50;
  const defaultLimit = Math.min(5, maxResults);
  registerInstrumentedTool(
    server,
    ctx,
    "get_hot_matches",
    {
      title: "Get Hot Matches",
      description:
        "Returns public hot matches from CriptoVersus for narrative analysis. Read-only.",
      inputSchema: {
        limit: z.number().int().positive().max(maxResults).default(defaultLimit),
        minHotScore: z.number().min(0).max(100).default(50)
      },
      annotations: {
        readOnlyHint: true,
        idempotentHint: true
      }
    },
    async ({ limit = defaultLimit, minHotScore = 50 }) => {
      try {
        const cappedLimit = Math.min(maxResults, Math.max(1, Number(limit) || defaultLimit));
        const cappedMinHotScore = Math.min(100, Math.max(0, Number(minHotScore) ?? 50));

        const { value, cachedAt, cacheHit } = await ctx.client.getJsonCached<
          SocialHotMatchApiItem[] | { matches?: SocialHotMatchApiItem[] }
        >("/api/social/hot-matches", {
          key: normalizeCacheKey("hot_matches", {}),
          ttlMs: ctx.config.cache.hotMatchesTtlMs
        }, toolUpstreamOptions(ctx));

        const items = Array.isArray(value) ? value : Array.isArray(value?.matches) ? value.matches : [];

        const matches = items
          .filter((item) => (item.hotScore ?? item.HotScore ?? 0) >= cappedMinHotScore)
          .slice(0, cappedLimit)
          .map((item) => {
            const matchId = item.matchId ?? item.MatchId ?? 0;
            const homeSymbol = item.homeSymbol ?? item.HomeSymbol ?? "";
            const awaySymbol = item.awaySymbol ?? item.AwaySymbol ?? "";
            const publicUrls = buildMatchPublicUrls(ctx.config.webBaseUrl, matchId, homeSymbol, awaySymbol);

            return {
              matchId,
              homeSymbol,
              awaySymbol,
              score: `${item.homeGoals ?? item.HomeGoals ?? 0} x ${item.awayGoals ?? item.AwayGoals ?? 0}`,
              status: item.status ?? item.Status ?? "",
              minute: item.minute ?? item.Minute ?? 0,
              hotScore: item.hotScore ?? item.HotScore ?? 0,
              reason: item.reason ?? item.Reason ?? "",
              publicUrl: publicUrls.en,
              publicUrls
            };
          });

        return toToolJsonResult({
          matches: ctx.scope.plan === "public" ? publicMatchSchema.array().parse(matches) : matches,
          cachedAt,
          cacheHit
        });
      } catch (error) {
        return ctx.scope.plan === "public"
          ? { content: [{ type: "text", text: "Unable to read CriptoVersus matches." }], isError: true }
          : formatToolErrorResult(error);
      }
    }
  );
}
