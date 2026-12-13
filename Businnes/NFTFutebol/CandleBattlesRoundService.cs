using System.Text.Json;
using DAL.NftFutebol;
using DTOs;
using EthicAI.EntityModel;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Logging;

namespace BLL.NFTFutebol;

public sealed class CandleBattlesRoundService(EthicAIDbContext db, BinanceKlineClient market, CandleBattlesRecovery recovery, ILogger<CandleBattlesRoundService> logger)
{
    public async Task<int> ProcessAsync(DateTime nowUtc, Func<CancellationToken, Task> heartbeat, CancellationToken ct)
    {
        using var budget = CancellationTokenSource.CreateLinkedTokenSource(ct);
        budget.CancelAfter(TimeSpan.FromSeconds(20));
        try { return await ProcessCoreAsync(nowUtc, heartbeat, budget.Token); }
        catch (OperationCanceledException) when (!ct.IsCancellationRequested)
        {
            logger.LogWarning("Candle Battles cycle budget reached; pending cursors will resume next cycle.");
            return 0;
        }
    }

    private async Task<int> ProcessCoreAsync(DateTime nowUtc, Func<CancellationToken, Task> heartbeat, CancellationToken ct)
    {
        // Enrol current matches only. Existing states retain their backlog across restarts and match completion.
        var recent = nowUtc.AddMinutes(-10);
        var discovered = await db.Match.AsNoTracking().Where(m => m.StartTime != null &&
            !db.Set<CandleBattlesState>().Any(state => state.MatchId == m.MatchId) &&
            (m.Status == MatchStatus.Ongoing || (m.EndTime >= recent && m.Status == MatchStatus.Completed)))
            .Select(m => new { m.MatchId, m.StartTime }).ToListAsync(ct);
        foreach (var m in discovered)
        {
            var start = new DateTimeOffset(DateTime.SpecifyKind(m.StartTime!.Value, DateTimeKind.Utc)).ToUnixTimeMilliseconds();
            var next = DateTimeOffset.FromUnixTimeMilliseconds(CandleBattlesResolver.FirstOpen(start)).UtcDateTime;
            await db.Database.ExecuteSqlInterpolatedAsync($@"INSERT INTO candle_battles_state (""MatchId"", ""NextOpenUtc"", ""UpdatedAtUtc"", ""Complete"", ""Status"")
                VALUES ({m.MatchId}, {next}, {nowUtc}, false, 'waiting') ON CONFLICT (""MatchId"") DO NOTHING", ct);
        }
        var coolingDown = recovery.CoolingDown(nowUtc);
        var historicalCutoff = nowUtc - CandleBattlesRecovery.HistoricalRecheckInterval;
        var ids = await CandleBattlesRecovery.EligibleStates(db.Set<CandleBattlesState>().AsNoTracking(), nowUtc)
            .Where(s => !coolingDown.Contains(s.MatchId))
            .OrderBy(s => s.UpdatedAtUtc).ThenBy(s => s.MatchId).Take(100).Select(s => s.MatchId).ToListAsync(ct);
        if (ids.Count == 0) return 0;
        var serverTime = await market.GetServerTimeAsync(ct);
        var serverTimeUtc = DateTimeOffset.FromUnixTimeMilliseconds(serverTime).UtcDateTime;
        logger.LogDebug("[CANDLE_BATTLE_TIMING] confirmation_scan_started_at_utc={StartedAtUtc} exchange_server_time_utc={ServerTimeUtc} match_count={MatchCount}",
            DateTime.UtcNow, serverTimeUtc, ids.Count);
        var persistedRounds = 0;
        foreach (var id in ids)
        {
            await heartbeat(ct);
            try
            {
                var strategy = db.Database.CreateExecutionStrategy();
                persistedRounds += await strategy.ExecuteAsync(async token =>
                {
                    db.ChangeTracker.Clear();
                    return await ProcessMatchAsync(id, serverTime, nowUtc, token);
                }, ct);
                if (recovery.Clear(id))
                    logger.LogInformation("Candle Battles processing resumed for match {MatchId}.", id);
            }
            catch (OperationCanceledException) when (ct.IsCancellationRequested) { throw; }
            catch (Exception ex)
            {
                db.ChangeTracker.Clear();
                var reason = ex switch
                {
                    InvalidRoundHistoryException => "invalid-round-history",
                    ArgumentException { ParamName: "symbol" } or BinanceKlineClient.InvalidMarketSymbolException => "invalid-symbol",
                    HttpRequestException { StatusCode: System.Net.HttpStatusCode.BadRequest } => "market-request-rejected",
                    _ => "processing-failed"
                };
                var retry = recovery.Defer(id, DateTime.UtcNow, reason != "processing-failed");
                var suspend = (reason is "invalid-symbol" or "invalid-round-history") && await db.Match
                    .AnyAsync(match => match.MatchId == id && match.Status == MatchStatus.Completed
                        && match.EndTime <= historicalCutoff, ct);
                var nextStatus = suspend ? CandleBattlesState.RecoverySuspended : "market-unavailable";
                if (suspend || retry.Failures is 1 or 4 || retry.Failures % 8 == 0)
                {
                    logger.LogWarning(
                        "Candle Battles match {MatchId} deferred. Reason={Reason} ErrorType={ErrorType} Attempt={Attempt} RetryAtUtc={RetryAtUtc} RoundOpenMs={RoundOpenMs}",
                        id, reason, ex.GetType().Name, retry.Failures,
                        suspend ? nowUtc + CandleBattlesRecovery.HistoricalRecheckInterval : retry.DueUtc,
                        (ex as InvalidRoundHistoryException)?.OpenTime);
                }

                // Advancing the scan order must not overwrite a concurrent successful round.
                await db.Set<CandleBattlesState>().Where(s => s.MatchId == id && !s.Complete &&
                        s.UpdatedAtUtc <= nowUtc).ExecuteUpdateAsync(s => s
                    .SetProperty(x => x.Status, nextStatus).SetProperty(x => x.UpdatedAtUtc, nowUtc), ct);
            }
        }
        return persistedRounds;
    }

    private async Task<int> ProcessMatchAsync(int id, long serverTime, DateTime nowUtc, CancellationToken ct)
    {
        var match = await db.Match.AsNoTracking().Include(m => m.TeamA).ThenInclude(t => t.Currency)
            .Include(m => m.TeamB).ThenInclude(t => t.Currency).SingleAsync(m => m.MatchId == id, ct);
        var state = await db.Set<CandleBattlesState>().AsNoTracking().SingleAsync(s => s.MatchId == id, ct);
        var cursor = new DateTimeOffset(state.NextOpenUtc).ToUnixTimeMilliseconds();
        var start = new DateTimeOffset(DateTime.SpecifyKind(match.StartTime!.Value, DateTimeKind.Utc)).ToUnixTimeMilliseconds();
        var scheduledEnd = CandleBattlesResolver.LastClose(start);
        var actualEnd = match.EndTime.HasValue
            ? new DateTimeOffset(DateTime.SpecifyKind(match.EndTime.Value, DateTimeKind.Utc)).ToUnixTimeMilliseconds()
            : scheduledEnd;
        var end = Math.Min(Math.Min(actualEnd, scheduledEnd), serverTime);
        var from = cursor - CandleBattlesResolver.HistoryLength * 300_000L;
        var to = Math.Min(serverTime, cursor + 64 * 300_000L - 1);
        var aTask = market.GetAsync(match.TeamA.Currency.Symbol, 5, from, to, 85, serverTime, ct);
        var bTask = market.GetAsync(match.TeamB.Currency.Symbol, 5, from, to, 85, serverTime, ct);
        await Task.WhenAll(aTask, bTask);
        var a = aTask.Result; var b = bTask.Result;
        await using var tx = await db.Database.BeginTransactionAsync(ct);
        // Serializes concurrent workers before reading the durable cursor; unique PK is a second guard.
        await db.Database.ExecuteSqlInterpolatedAsync($"SELECT pg_advisory_xact_lock(20261015, {id})", ct);
        state = await db.Set<CandleBattlesState>().SingleAsync(s => s.MatchId == id, ct);
        if (new DateTimeOffset(state.NextOpenUtc).ToUnixTimeMilliseconds() != cursor) return 0;
        state.Status = "live";
        var formingA = WithPreviewStrength(a.LastOrDefault(x => !x.Confirmed), a);
        var formingB = WithPreviewStrength(b.LastOrDefault(x => !x.Confirmed), b);
        state.LeftFormingJson = formingA is null ? state.LeftFormingJson : JsonSerializer.Serialize(formingA);
        state.RightFormingJson = formingB is null ? state.RightFormingJson : JsonSerializer.Serialize(formingB);
        var inserted = new List<long>();
        for (var i = 0; i < 64 && cursor + 300_000 <= end; i++)
        {
            var left = a.SingleOrDefault(x => x.OpenTime == cursor && x.Confirmed);
            var right = b.SingleOrDefault(x => x.OpenTime == cursor && x.Confirmed);
            if (left is null || right is null) { state.Status = "waiting-confirmation"; break; }
            var leftHistory = a.Where(x => x.OpenTime >= cursor - 20 * 300_000L && x.OpenTime < cursor).ToArray();
            var rightHistory = b.Where(x => x.OpenTime >= cursor - 20 * 300_000L && x.OpenTime < cursor).ToArray();
            if (!CandleBattlesResolver.HasComparableHistory(left, leftHistory, requireConfirmation: true) ||
                !CandleBattlesResolver.HasComparableHistory(right, rightHistory, requireConfirmation: true))
                throw new InvalidRoundHistoryException(cursor);

            var round = CandleBattlesResolver.Resolve(id, left, right, leftHistory, rightHistory);
            var openUtc = DateTimeOffset.FromUnixTimeMilliseconds(cursor).UtcDateTime;
            if (!await db.Set<CandleBattlesRound>().AnyAsync(r => r.MatchId == id && r.OpenTimeUtc == openUtc, ct))
            {
                db.Add(new CandleBattlesRound { MatchId = id, OpenTimeUtc = openUtc,
                    LeftCandleJson = JsonSerializer.Serialize(left), RightCandleJson = JsonSerializer.Serialize(right),
                    LeftStrength = round.LeftStrength, RightStrength = round.RightStrength,
                    Winner = round.Winner, RuleVersion = round.RuleVersion, ConfirmedAtUtc = DateTime.UtcNow });
                inserted.Add(cursor);
            }
            cursor += 300_000;
        }
        state.NextOpenUtc = DateTimeOffset.FromUnixTimeMilliseconds(cursor).UtcDateTime;
        var finalClose = Math.Min(actualEnd, scheduledEnd);
        if ((match.Status is MatchStatus.Completed or MatchStatus.Cancelled) && serverTime >= finalClose)
        {
            if (cursor + CandleBattlesResolver.PeriodMs > finalClose)
            {
                state.Complete = true;
                state.Status = "finished";
            }
            else if (serverTime >= finalClose + CandleBattlesResolver.ConfirmationGraceMs)
            {
                state.Complete = true;
                state.Status = "incomplete";
            }
        }
        state.UpdatedAtUtc = nowUtc;
        await db.SaveChangesAsync(ct);
        await tx.CommitAsync(ct);
        db.ChangeTracker.Clear();
        if (inserted.Count > 0 && logger.IsEnabled(LogLevel.Debug))
        {
            var persistedAtUtc = DateTime.UtcNow;
            foreach (var openMs in inserted)
            {
                var closeMs = openMs + CandleBattlesResolver.PeriodMs;
                logger.LogDebug(
                    "[CANDLE_BATTLE_TIMING] match_id={MatchId} round_id={RoundId} round_end_utc={RoundEndUtc} exchange_server_time_utc={ServerTimeUtc} confirmation_eligible_utc={EligibleUtc} persisted_at_utc={PersistedAtUtc} exchange_to_persist_ms={ExchangeToPersistMs}",
                    id,
                    $"{id}:5m:{openMs}",
                    DateTimeOffset.FromUnixTimeMilliseconds(closeMs).UtcDateTime,
                    DateTimeOffset.FromUnixTimeMilliseconds(serverTime).UtcDateTime,
                    DateTimeOffset.FromUnixTimeMilliseconds(closeMs + 1500).UtcDateTime,
                    persistedAtUtc,
                    Math.Max(0, serverTime - closeMs));
            }
        }
        return inserted.Count;
    }

    private sealed class InvalidRoundHistoryException(long openTime) : Exception
    {
        public long OpenTime { get; } = openTime;
    }

    private static CandleBattlesCandleDto? WithPreviewStrength(CandleBattlesCandleDto? candle, IReadOnlyList<CandleBattlesCandleDto> history)
    {
        if (candle is null) return null;
        var prior = history.Where(x => x.OpenTime < candle.OpenTime && x.OpenTime >= candle.OpenTime - 20 * 300_000L).ToArray();
        return CandleBattlesResolver.HasComparableHistory(candle, prior, requireConfirmation: false)
            ? candle with { Strength = CandleBattlesResolver.PreviewStrength(candle, prior) }
            : candle;
    }
}
