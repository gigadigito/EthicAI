import { z } from "zod";

import { normalizeCacheKey } from "../http/ttlCache.js";
import { toolUpstreamOptions, registerInstrumentedTool, type ToolContext } from "../mcp/toolContext.js";
import { buildMatchPublicUrls } from "../publicUrls.js";
import { formatToolErrorResult, toToolJsonResult } from "../utils/errors.js";

/**
 * Shape returned by `GET /api/matches` (DTOs/MatchDto.cs, camelCase JSON).
 * PascalCase mirrors are tolerated for robustness, matching the style of the
 * existing get_hot_matches tool.
 */
type MatchApiItem = {
  MatchId?: number;
  matchId?: number;
  TeamA?: string;
  teamA?: string;
  TeamB?: string;
  teamB?: string;
  ScoreA?: number;
  scoreA?: number;
  ScoreB?: number;
  scoreB?: number;
  Status?: string;
  status?: string;
  ElapsedMinutes?: number;
  elapsedMinutes?: number;
  RemainingMinutes?: number;
  remainingMinutes?: number;
  StartTime?: string | null;
  startTime?: string | null;
  ScheduledEndTimeUtc?: string | null;
  scheduledEndTimeUtc?: string | null;
  ScoreUpdatedAtUtc?: string | null;
  scoreUpdatedAtUtc?: string | null;
  PctA?: number | null;
  pctA?: number | null;
  PctB?: number | null;
  pctB?: number | null;
};

const publicMatchSchema = z.object({
  matchId: z.number().int().positive(),
  homeSymbol: z.string(),
  awaySymbol: z.string(),
  score: z.string(),
  status: z.literal("Ongoing"),
  minute: z.number().finite(),
  elapsedMinutes: z.number().finite(),
  remainingMinutes: z.number().finite(),
  startTimeUtc: z.string().nullable(),
  scheduledEndTimeUtc: z.string().nullable(),
  scoreUpdatedAtUtc: z.string().nullable(),
  pctA: z.number().finite().nullable(),
  pctB: z.number().finite().nullable(),
  publicUrl: z.string(),
  publicUrls: z.record(z.string())
});

export function registerGetLiveMatchesTool(
  server: Parameters<typeof registerInstrumentedTool>[0],
  ctx: ToolContext
): void {
  const maxResults = ctx.scope.plan === "public" ? ctx.config.publicAccess.maxResults : 50;
  const defaultLimit = Math.min(10, maxResults);
  registerInstrumentedTool(
    server,
    ctx,
    "get_live_matches",
    {
      title: "Get Live Matches",
      description:
        "Returns matches currently in progress at CriptoVersus (status Ongoing). Includes assets, score, elapsed time and public URLs. Read-only.",
      inputSchema: {
        limit: z.number().int().positive().max(maxResults).default(defaultLimit)
      },
      annotations: {
        readOnlyHint: true,
        idempotentHint: true
      }
    },
    async ({ limit = defaultLimit }) => {
      try {
        const cappedLimit = Math.min(maxResults, Math.max(1, Number(limit) || defaultLimit));
        const { value, cachedAt, cacheHit } = await ctx.client.getJsonCached<MatchApiItem[]>(
          `/api/matches?status=Ongoing&take=${cappedLimit}`,
          {
            key: normalizeCacheKey("live_matches", { limit: cappedLimit }),
            ttlMs: ctx.config.cache.liveMatchesTtlMs
          },
          toolUpstreamOptions(ctx)
        );

        const items = Array.isArray(value) ? value : [];
        const matches = items
          .filter((item) => (item.status ?? item.Status ?? "") === "Ongoing")
          .slice(0, cappedLimit)
          .map((item) => {
            const matchId = item.matchId ?? item.MatchId ?? 0;
            const homeSymbol = item.teamA ?? item.TeamA ?? "";
            const awaySymbol = item.teamB ?? item.TeamB ?? "";
            const scoreA = item.scoreA ?? item.ScoreA ?? 0;
            const scoreB = item.scoreB ?? item.ScoreB ?? 0;
            const publicUrls = buildMatchPublicUrls(ctx.config.webBaseUrl, matchId, homeSymbol, awaySymbol);

            return {
              matchId,
              homeSymbol,
              awaySymbol,
              score: `${Math.max(0, scoreA)} x ${Math.max(0, scoreB)}`,
              status: item.status ?? item.Status ?? "Ongoing",
              // "minute" preserved from the original tool contract; the API
              // exposes it as elapsed minutes.
              minute: item.elapsedMinutes ?? item.ElapsedMinutes ?? 0,
              elapsedMinutes: item.elapsedMinutes ?? item.ElapsedMinutes ?? 0,
              remainingMinutes: item.remainingMinutes ?? item.RemainingMinutes ?? 0,
              startTimeUtc: item.startTime ?? item.StartTime ?? null,
              scheduledEndTimeUtc: item.scheduledEndTimeUtc ?? item.ScheduledEndTimeUtc ?? null,
              scoreUpdatedAtUtc: item.scoreUpdatedAtUtc ?? item.ScoreUpdatedAtUtc ?? null,
              pctA: item.pctA ?? item.PctA ?? null,
              pctB: item.pctB ?? item.PctB ?? null,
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
