import { z } from "zod";

import { normalizeCacheKey } from "../http/ttlCache.js";
import { toolUpstreamOptions, registerInstrumentedTool, type ToolContext } from "../mcp/toolContext.js";
import { buildMatchPublicUrls } from "../publicUrls.js";
import { formatToolErrorResult, toToolJsonResult } from "../utils/errors.js";
import { cacheResultFields, matchLinkFields } from "./resultFields.js";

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

const hotMatchSchema = z.object({
  matchId: z.number().int().positive(),
  homeSymbol: z.string(),
  awaySymbol: z.string(),
  score: z.string().describe("Arena points displayed as home x away."),
  status: z.string(),
  minute: z.number().finite().describe("Elapsed match minutes."),
  hotScore: z.number().int().min(0).max(100).describe(
    "Unitless arena activity index. The social feed adds points for goals, score closeness, bet count, " +
    "pool balance, a goal in the last 10 match minutes and a comeback signal, then clamps the sum to 0–100."
  ),
  reason: z.string().describe("Summary from the upstream feed, typically in Portuguese."),
  ...matchLinkFields
});

const outputSchema = z.object({
  matches: z.array(hotMatchSchema),
  ...cacheResultFields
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
        "Find cryptocurrency arena matches highlighted by the cached social feed, in feed order, with a 0–100 arena activity index. " +
        "Use get_live_matches for an ongoing-match list without a hotness threshold. " +
        "Returns scores, elapsed minutes, feed reasons and localized public pages. No matches may meet the threshold.",
      inputSchema: {
        limit: z.number().int().positive().max(maxResults).default(defaultLimit)
          .describe("Maximum ranked matches to return after applying minHotScore."),
        minHotScore: z.number().min(0).max(100).default(50)
          .describe("Inclusive minimum arena activity score. Lower it for a broader shortlist; 0 disables score filtering.")
      },
      outputSchema,
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: true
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

        return toToolJsonResult(outputSchema.parse({
          matches,
          cachedAt,
          cacheHit
        }));
      } catch (error) {
        return ctx.scope.plan === "public"
          ? { content: [{ type: "text", text: "Unable to read CriptoVersus matches." }], isError: true }
          : formatToolErrorResult(error);
      }
    }
  );
}
