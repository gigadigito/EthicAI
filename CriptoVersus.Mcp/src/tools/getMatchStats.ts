import { z } from "zod";

import { normalizeCacheKey } from "../http/ttlCache.js";
import { registerInstrumentedTool, toolUpstreamOptions, type ToolContext } from "../mcp/toolContext.js";
import { buildMatchPublicUrls } from "../publicUrls.js";
import { formatToolErrorResult, HttpError, NotFoundError, toToolJsonResult } from "../utils/errors.js";
import { cacheResultFields, matchLinkFields } from "./resultFields.js";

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

const outputSchema = z.object({
  match: z.object({
    matchId: z.number().int().positive(),
    homeSymbol: z.string(),
    awaySymbol: z.string(),
    homeTeamId: z.number().nullable(),
    awayTeamId: z.number().nullable(),
    score: z.string().describe("Arena points displayed as home x away."),
    scoreA: z.number(),
    scoreB: z.number(),
    status: z.string(),
    isFinished: z.boolean(),
    startTimeUtc: z.string().nullable(),
    endTimeUtc: z.string().nullable(),
    scheduledEndTimeUtc: z.string().nullable(),
    scoreUpdatedAtUtc: z.string().nullable(),
    elapsedMinutes: z.number(),
    remainingMinutes: z.number(),
    pctA: z.number().nullable().describe("Home asset market change in percent, or null."),
    pctB: z.number().nullable().describe("Away asset market change in percent, or null."),
    quoteVolumeA: z.number().nullable().describe("Home asset trading volume in its market's quote currency, or null."),
    quoteVolumeB: z.number().nullable().describe("Away asset trading volume in its market's quote currency, or null."),
    scoringRuleType: z.string(),
    candleBattleLeftWins: z.number(),
    candleBattleRightWins: z.number(),
    winnerTeamId: z.number().nullable(),
    winnerTeamSymbol: z.string().nullable(),
    endReasonCode: z.string().nullable(),
    ...matchLinkFields
  }),
  pool: z.object({
    totalPoolAmount: z.number(),
    totalWalletCount: z.number(),
    totalAmountTeamA: z.number(),
    totalAmountTeamB: z.number(),
    walletCountTeamA: z.number(),
    walletCountTeamB: z.number(),
    hasBetsOnBothSides: z.boolean()
  }).describe("Aggregate arena pool amounts in SOL and wallet counts for the match."),
  scoreEvents: z.object({
    total: z.number().int().nonnegative(),
    byRuleType: z.record(z.number().int().nonnegative()),
    byTeam: z.record(z.number().int().nonnegative()),
    recent: z.array(z.object({
      eventSequence: z.number(),
      teamSymbol: z.string(),
      ruleType: z.string(),
      eventType: z.string(),
      points: z.number().describe("Arena points awarded by the event."),
      eventTimeUtc: z.string().nullable(),
      description: z.string()
    })).max(MAX_RECENT_EVENTS)
  }).describe("Counts include all returned scoring events; recent contains only the latest entries."),
  ...cacheResultFields
});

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
        "Inspect one cryptocurrency arena match by ID, including its score, status, asset percentage changes and available market indicators. " +
        "Use it to explain how the score developed: event totals cover the available history and up to 20 recent events are included. " +
        "Returns aggregate pool figures and localized match links. A missing match returns a tool error. Requires a bearer token.",
      inputSchema: {
        matchId: z.number().int().positive()
          .describe("Numeric match ID returned by get_live_matches or get_hot_matches, or shown in a public match URL.")
      },
      outputSchema,
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: true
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

        return toToolJsonResult(outputSchema.parse({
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
        }));
      } catch (error) {
        if (error instanceof HttpError && error.statusCode === 404) {
          return formatToolErrorResult(new NotFoundError(`Match ${id} was not found.`));
        }

        return formatToolErrorResult(error);
      }
    }
  );
}
