using BLL.NFTFutebol;
using DAL.NftFutebol;
using EthicAI.EntityModel;
using Microsoft.EntityFrameworkCore;

namespace CriptoVersus.API.Services;

public sealed class CandleBattleReadQuery(EthicAIDbContext db)
{
    public async Task<object?> GetAsync(int matchId, int? offset, int limit, CancellationToken ct)
    {
        var match = await db.Match.AsNoTracking().Where(m => m.MatchId == matchId)
            .Select(m => new { m.Status, m.StartTime, m.EndTime,
                LeftSymbol = m.TeamA.Currency.Symbol, RightSymbol = m.TeamB.Currency.Symbol })
            .SingleOrDefaultAsync(ct);
        if (match is null) return null;

        var state = await db.Set<CandleBattlesState>().AsNoTracking().Where(s => s.MatchId == matchId)
            .Select(s => new { s.Complete, s.Status, s.UpdatedAtUtc }).SingleOrDefaultAsync(ct);
        var now = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
        long? start = ToUnixMs(match.StartTime);
        long? end = ToUnixMs(match.EndTime);
        var terminal = match.Status is MatchStatus.Completed or MatchStatus.Cancelled;
        long? firstOpen = start.HasValue ? CandleBattlesResolver.FirstOpen(start.Value) : null;
        long? windowClose = start.HasValue ? CandleBattlesResolver.RequiredWindowClose(start.Value, end) : null;
        var period = CandleBattlesResolver.PeriodMs;
        var expected = firstOpen.HasValue ? (int)Math.Max(0, (windowClose!.Value - firstOpen.Value) / period) : 0;
        var records = new List<CandleBattlesRound>();
        if (expected > 0 && match.Status != MatchStatus.Pending)
        {
            var from = DateTimeOffset.FromUnixTimeMilliseconds(firstOpen!.Value).UtcDateTime;
            var through = DateTimeOffset.FromUnixTimeMilliseconds(windowClose!.Value - period).UtcDateTime;
            records = await db.Set<CandleBattlesRound>().AsNoTracking()
                .Where(r => r.MatchId == matchId && r.OpenTimeUtc >= from && r.OpenTimeUtc <= through)
                .OrderBy(r => r.OpenTimeUtc).Take(CandleBattlesResolver.ExpectedRounds).ToListAsync(ct);
        }

        var scoreLeft = 0;
        var scoreRight = 0;
        var timeline = new List<object>();
        foreach (var record in records)
        {
            var round = offset.HasValue ? CandleBattlesRoundProjection.ToDto(record) : null;
            var winner = round?.Winner ?? CandleBattlesRoundProjection.EffectiveWinner(record);
            var pointLeft = winner == "left" ? 1 : 0;
            var pointRight = winner == "right" ? 1 : 0;
            scoreLeft += pointLeft;
            scoreRight += pointRight;
            if (round is not null)
                timeline.Add(new
                {
                    roundNumber = 1 + (round.Left.OpenTime - firstOpen!.Value) / period,
                    startTimeMs = round.Left.OpenTime, endTimeMs = round.Left.CloseTime,
                    confirmedAtMs = round.ConfirmedAtTime, state = "confirmed", winner,
                    pointLeft, pointRight, scoreLeft, scoreRight, round.RuleVersion,
                    returnLeftPercent = CandleBattlesResolver.PercentageChange(round.Left),
                    returnRightPercent = CandleBattlesResolver.PercentageChange(round.Right)
                });
        }

        var contiguous = records.Select((round, i) => ToUnixMs(round.OpenTimeUtc) == firstOpen + i * period).All(x => x);
        var final = terminal && state is { Complete: true, Status: "finished" } && expected > 0 &&
            records.Count == expected && contiguous;
        var started = start.HasValue && start.Value <= now && match.Status != MatchStatus.Pending;
        var clock = terminal ? end : now;
        var status = state is null
            ? (terminal ? "unavailable" : "waiting")
            : CandleBattlesState.ToPublicStatus(state.Status);
        if (state is { Complete: false } && ToUnixMs(state.UpdatedAtUtc) < now - 120_000)
            status = "delayed";
        var observed = ToUnixMs(state?.UpdatedAtUtc);
        if (records.Count > 0)
            observed = Math.Max(observed ?? 0, ToUnixMs(records.Max(r => r.ConfirmedAtUtc))!.Value);
        var summary = new
        {
            matchId, matchStatus = match.Status.ToString(), match.LeftSymbol, match.RightSymbol, scoreLeft, scoreRight,
            result = !final ? null : scoreLeft == scoreRight ? "draw" : scoreLeft > scoreRight ? "left" : "right",
            final, feedStatus = status,
            phase = final ? "finished" : state?.Complete == true || (terminal && state is null) ? "incomplete" :
                terminal ? "awaiting_history" : !started ? "pending" : now >= windowClose ? "awaiting_confirmation" : "live",
            completedRounds = records.Count, expectedRounds = expected,
            currentRound = started && !terminal && now < windowClose ? 1 + (now - firstOpen!.Value) / period : (long?)null,
            coverage = final ? "complete" : records.Count == 0 ? "unavailable" : "partial",
            matchStartTimeMs = start, matchEndTimeMs = end, observedAtMs = observed, generatedAtMs = now,
            elapsedSeconds = started && clock.HasValue ? Math.Max(0, (Math.Min(clock.Value, windowClose!.Value) - start!.Value) / 1000) : (long?)null,
            remainingSeconds = started && (!terminal || end.HasValue) ? (terminal ? 0 : Math.Max(0, (windowClose!.Value - now + 999) / 1000)) : (long?)null,
            freshness = terminal ? "historical" : !observed.HasValue ? "unavailable" : status == "delayed" ? "stale" : "current",
            source = "candle_battles_round_and_state"
        };
        if (!offset.HasValue) return summary;

        var page = timeline.Skip(offset.Value).Take(limit).ToArray();
        var next = offset.Value + page.Length;
        return new { summary, offset = offset.Value, limit, nextOffset = next < timeline.Count ? next : (int?)null, rounds = page };
    }

    private static long? ToUnixMs(DateTime? time) => time.HasValue
        ? new DateTimeOffset(DateTime.SpecifyKind(time.Value, DateTimeKind.Utc)).ToUnixTimeMilliseconds() : null;
}
