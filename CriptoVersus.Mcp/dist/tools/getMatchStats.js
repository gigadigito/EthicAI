import { z } from "zod";
import { normalizeCacheKey } from "../http/ttlCache.js";
import { registerInstrumentedTool } from "../mcp/toolContext.js";
import { buildMatchPublicUrls } from "../publicUrls.js";
import { formatToolErrorResult, HttpError, NotFoundError, toToolJsonResult } from "../utils/errors.js";
const MAX_RECENT_EVENTS = 20;
export function registerGetMatchStatsTool(server, ctx) {
    registerInstrumentedTool(server, ctx, "get_match_stats", {
        title: "Get Match Stats",
        description: "Returns consolidated public statistics for a CriptoVersus match: assets, score, status, percentage performance, scoring-event summary and available indicators. Read-only.",
        inputSchema: {
            matchId: z.number().int().positive()
        },
        annotations: {
            readOnlyHint: true,
            idempotentHint: true
        }
    }, async ({ matchId }) => {
        const id = Number(matchId);
        try {
            const cacheKey = normalizeCacheKey("match_stats", { matchId: id });
            // Two parallel calls to the existing public endpoints, cached as one
            // unit. The score-events endpoint has no server-side cap, so events
            // are summarized here to keep the tool payload bounded.
            const { value, cachedAt, cacheHit } = await ctx.cache.getOrFetch(cacheKey, ctx.config.cache.matchStatsTtlMs, async () => {
                const [match, events] = await Promise.all([
                    ctx.client.getJson(`/api/matches/${id}`),
                    ctx.client.getJson(`/api/matches/${id}/score-events`)
                ]);
                return { match, events };
            }, (combined) => {
                const status = combined.match.status ?? combined.match.Status ?? "";
                return status === "Completed" || status === "Cancelled"
                    ? ctx.config.cache.matchStatsFinalTtlMs
                    : ctx.config.cache.matchStatsTtlMs;
            });
            const match = value.match;
            const events = Array.isArray(value.events) ? value.events : [];
            const status = match.status ?? match.Status ?? "";
            const scoreA = match.scoreA ?? match.ScoreA ?? 0;
            const scoreB = match.scoreB ?? match.ScoreB ?? 0;
            const homeSymbol = match.teamA ?? match.TeamA ?? "";
            const awaySymbol = match.teamB ?? match.TeamB ?? "";
            const publicUrls = buildMatchPublicUrls(ctx.config.webBaseUrl, id, homeSymbol, awaySymbol);
            const byRuleType = {};
            const byTeam = {};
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
        }
        catch (error) {
            if (error instanceof HttpError && error.statusCode === 404) {
                return formatToolErrorResult(new NotFoundError(`Match ${id} was not found.`));
            }
            return formatToolErrorResult(error);
        }
    });
}
