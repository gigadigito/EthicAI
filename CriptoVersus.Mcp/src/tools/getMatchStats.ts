import { z } from "zod";

import { normalizeCacheKey } from "../http/ttlCache.js";
import { registerInstrumentedTool, toolUpstreamOptions, type ToolContext } from "../mcp/toolContext.js";
import { buildMatchPublicUrls } from "../publicUrls.js";
import { formatToolErrorResult, HttpError, NotFoundError, toToolJsonResult } from "../utils/errors.js";

type MatchApiItem = {
  MatchId?: number;
  matchId?: number;
  TeamA?: string;
  teamA?: string;
  TeamB?: string;
  teamB?: string;
  TeamAId?: number;
  teamAId?: number;
  TeamBId?: number;
  teamBId?: number;
  ScoreA?: number;
  scoreA?: number;
  ScoreB?: number;
  scoreB?: number;
  Status?: string;
  status?: string;
  IsFinished?: boolean;
  isFinished?: boolean;
  StartTime?: string | null;
  startTime?: string | null;
  EndTime?: string | null;
  endTime?: string | null;
  ScheduledEndTimeUtc?: string | null;
  scheduledEndTimeUtc?: string | null;
  ScoreUpdatedAtUtc?: string | null;
  scoreUpdatedAtUtc?: string | null;
  ElapsedMinutes?: number;
  elapsedMinutes?: number;
  RemainingMinutes?: number;
  remainingMinutes?: number;
  PctA?: number | null;
  pctA?: number | null;
  PctB?: number | null;
  pctB?: number | null;
  QuoteVolumeA?: number | null;
  quoteVolumeA?: number | null;
  QuoteVolumeB?: number | null;
  quoteVolumeB?: number | null;
  ScoringRuleType?: string;
  scoringRuleType?: string;
  CandleBattleLeftWins?: number;
  candleBattleLeftWins?: number;
  CandleBattleRightWins?: number;
  candleBattleRightWins?: number;
  WinnerTeamId?: number | null;
  winnerTeamId?: number | null;
  WinnerTeamSymbol?: string | null;
  winnerTeamSymbol?: string | null;
  EndReasonCode?: string | null;
  endReasonCode?: string | null;
  TotalPoolAmount?: number;
  totalPoolAmount?: number;
  TotalWalletCount?: number;
  totalWalletCount?: number;
  TotalAmountTeamA?: number;
  totalAmountTeamA?: number;
  TotalAmountTeamB?: number;
  totalAmountTeamB?: number;
  WalletCountTeamA?: number;
  walletCountTeamA?: number;
  WalletCountTeamB?: number;
  walletCountTeamB?: number;
  HasBetsOnBothSides?: boolean;
  hasBetsOnBothSides?: boolean;
};

type ScoreEventApiItem = {
  EventSequence?: number;
  eventSequence?: number;
  TeamSymbol?: string;
  teamSymbol?: string;
  RuleType?: string;
  ruleType?: string;
  EventType?: string;
  eventType?: string;
  Points?: number;
  points?: number;
  EventTimeUtc?: string;
  eventTimeUtc?: string;
  Description?: string;
  description?: string;
};

const MAX_RECENT_EVENTS = 20;

type CombinedPayload = {
  match: MatchApiItem;
  events: ScoreEventApiItem[];
};

export function registerGetMatchStatsTool(
  server: Parameters<typeof registerInstrumentedTool>[0],
  ctx: ToolContext
): void {
  registerInstrumentedTool(
    server,
    ctx,
    "get_match_stats",
    {
      title: "Get Match Stats",
      description:
        "Returns consolidated public statistics for a CriptoVersus match: assets, score, status, percentage performance, scoring-event summary and available indicators. Read-only.",
      inputSchema: {
        matchId: z.number().int().positive()
      },
      annotations: {
        readOnlyHint: true,
        idempotentHint: true
      }
    },
    async ({ matchId }) => {
      const id = Number(matchId);

      try {
        const cacheKey = normalizeCacheKey("match_stats", { matchId: id });

        // Two parallel calls to the existing public endpoints, cached as one
        // unit. The score-events endpoint has no server-side cap, so events
        // are summarized here to keep the tool payload bounded.
        const { value, cachedAt, cacheHit } = await ctx.cache.getOrFetch<CombinedPayload>(
          cacheKey,
          ctx.config.cache.matchStatsTtlMs,
          async () => {
            const options = toolUpstreamOptions(ctx);
            const [match, events] = await Promise.all([
              ctx.client.getJson<MatchApiItem>(`/api/matches/${id}`, options),
              ctx.client.getJson<ScoreEventApiItem[]>(`/api/matches/${id}/score-events`, options)
            ]);

            return { match, events };
          },
          (combined) => {
            const status = combined.match.status ?? combined.match.Status ?? "";
            return status === "Completed" || status === "Cancelled"
              ? ctx.config.cache.matchStatsFinalTtlMs
              : ctx.config.cache.matchStatsTtlMs;
          }
        );

        const match = value.match;
        const events = Array.isArray(value.events) ? value.events : [];

        const status = match.status ?? match.Status ?? "";
        const scoreA = match.scoreA ?? match.ScoreA ?? 0;
        const scoreB = match.scoreB ?? match.ScoreB ?? 0;
        const homeSymbol = match.teamA ?? match.TeamA ?? "";
        const awaySymbol = match.teamB ?? match.TeamB ?? "";
        const publicUrls = buildMatchPublicUrls(ctx.config.webBaseUrl, id, homeSymbol, awaySymbol);

        const byRuleType: Record<string, number> = {};
        const byTeam: Record<string, number> = {};
        for (const event of events) {
          const ruleType = event.ruleType ?? event.RuleType ?? "Unknown";
          const teamSymbol = event.teamSymbol ?? event.TeamSymbol ?? "Unknown";
          byRuleType[ruleType] = (byRuleType[ruleType] ?? 0) + 1;
          byTeam[teamSymbol] = (byTeam[teamSymbol] ?? 0) + 1;
        }

        const recent = events.slice(-MAX_RECENT_EVENTS).map((event) => ({
          eventSequence: event.eventSequence ?? event.EventSequence ?? 0,
          teamSymbol: event.teamSymbol ?? event.TeamSymbol ?? "",
          ruleType: event.ruleType ?? event.RuleType ?? "",
          eventType: event.eventType ?? event.EventType ?? "",
          points: event.points ?? event.Points ?? 0,
          eventTimeUtc: event.eventTimeUtc ?? event.EventTimeUtc ?? null,
          description: event.description ?? event.Description ?? ""
        }));

        return toToolJsonResult({
          match: {
            matchId: id,
            homeSymbol,
            awaySymbol,
            homeTeamId: match.teamAId ?? match.TeamAId ?? null,
            awayTeamId: match.teamBId ?? match.TeamBId ?? null,
            score: `${Math.max(0, scoreA)} x ${Math.max(0, scoreB)}`,
            scoreA,
            scoreB,
            status,
            isFinished: match.isFinished ?? match.IsFinished ?? status === "Completed",
            startTimeUtc: match.startTime ?? match.StartTime ?? null,
            endTimeUtc: match.endTime ?? match.EndTime ?? null,
            scheduledEndTimeUtc: match.scheduledEndTimeUtc ?? match.ScheduledEndTimeUtc ?? null,
            scoreUpdatedAtUtc: match.scoreUpdatedAtUtc ?? match.ScoreUpdatedAtUtc ?? null,
            elapsedMinutes: match.elapsedMinutes ?? match.ElapsedMinutes ?? 0,
            remainingMinutes: match.remainingMinutes ?? match.RemainingMinutes ?? 0,
            pctA: match.pctA ?? match.PctA ?? null,
            pctB: match.pctB ?? match.PctB ?? null,
            quoteVolumeA: match.quoteVolumeA ?? match.QuoteVolumeA ?? null,
            quoteVolumeB: match.quoteVolumeB ?? match.QuoteVolumeB ?? null,
            scoringRuleType: match.scoringRuleType ?? match.ScoringRuleType ?? "",
            candleBattleLeftWins: match.candleBattleLeftWins ?? match.CandleBattleLeftWins ?? 0,
            candleBattleRightWins: match.candleBattleRightWins ?? match.CandleBattleRightWins ?? 0,
            winnerTeamId: match.winnerTeamId ?? match.WinnerTeamId ?? null,
            winnerTeamSymbol: match.winnerTeamSymbol ?? match.WinnerTeamSymbol ?? null,
            endReasonCode: match.endReasonCode ?? match.EndReasonCode ?? null,
            publicUrl: publicUrls.en,
            publicUrls
          },
          pool: {
            totalPoolAmount: match.totalPoolAmount ?? match.TotalPoolAmount ?? 0,
            totalWalletCount: match.totalWalletCount ?? match.TotalWalletCount ?? 0,
            totalAmountTeamA: match.totalAmountTeamA ?? match.TotalAmountTeamA ?? 0,
            totalAmountTeamB: match.totalAmountTeamB ?? match.TotalAmountTeamB ?? 0,
            walletCountTeamA: match.walletCountTeamA ?? match.WalletCountTeamA ?? 0,
            walletCountTeamB: match.walletCountTeamB ?? match.WalletCountTeamB ?? 0,
            hasBetsOnBothSides: match.hasBetsOnBothSides ?? match.HasBetsOnBothSides ?? false
          },
          scoreEvents: {
            total: events.length,
            byRuleType,
            byTeam,
            recent
          },
          cachedAt,
          cacheHit
        });
      } catch (error) {
        if (error instanceof HttpError && error.statusCode === 404) {
          return formatToolErrorResult(new NotFoundError(`Match ${id} was not found.`));
        }

        return formatToolErrorResult(error);
      }
    }
  );
}
