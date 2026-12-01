using System.Collections.Concurrent;
using BLL.NFTFutebol;
using DAL.NftFutebol;
using DTOs;
using EthicAI.EntityModel;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;

namespace BLL.FuturesMultiverse;

public sealed record FuturesMultiverseCycleSummary(
    int ForecastsPersisted,
    int OutcomesSettled,
    int SkippedFresh,
    int UnavailableCount,
    int FailedCount);

/// <summary>
/// Executes one deterministic Futures Multiverse cycle: generates correlated Monte Carlo
/// forecasts for ongoing matches from confirmed exchange history and settles matured outcomes.
/// </summary>
public sealed class FuturesMultiverseCycleService(
    EthicAIDbContext db,
    IBinanceKlineClient market,
    IOptions<FuturesMultiverseOptions> options,
    IConfiguration configuration,
    ILogger<FuturesMultiverseCycleService> logger)
{
    private const long ExchangeConfirmationGraceMs = 1_500L;
    private const int WorkerAdvisoryLockKey = 20261201;

    private static readonly ConcurrentDictionary<int, SemaphoreSlim> MatchLocks = new();

    public async Task<FuturesMultiverseCycleSummary> RunCycleAsync(DateTime nowUtc, CancellationToken ct)
    {
        var opts = options.Value;
        if (!opts.Enabled)
            return new FuturesMultiverseCycleSummary(0, 0, 0, 0, 0);

        var serverTimeMs = await market.GetServerTimeAsync(ct);
        var intervalMinutes = opts.ClampedCandleIntervalMinutes;
        var periodMs = intervalMinutes * 60_000L;
        var confirmedCutoffMs = serverTimeMs - ExchangeConfirmationGraceMs;
        if (confirmedCutoffMs <= periodMs)
            return new FuturesMultiverseCycleSummary(0, 0, 0, 0, 0);

        var asOfMs = (confirmedCutoffMs / periodMs) * periodMs;
        var asOfUtc = DateTimeOffset.FromUnixTimeMilliseconds(asOfMs).UtcDateTime;
        var windowMinutes = opts.ClampedHistoricalWindowMinutes;
        var fromMs = asOfMs - (windowMinutes + 1L) * periodMs;

        var ongoingMatches = await db.Match
            .AsNoTracking()
            .Include(m => m.TeamA).ThenInclude(t => t.Currency)
            .Include(m => m.TeamB).ThenInclude(t => t.Currency)
            .Where(m => m.Status == MatchStatus.Ongoing)
            .OrderBy(m => m.MatchId)
            .Take(opts.ClampedMaxMatchesPerCycle)
            .ToListAsync(ct);

        var klineCache = new Dictionary<string, IReadOnlyList<CandleBattlesCandleDto>>(StringComparer.OrdinalIgnoreCase);
        var persisted = 0;
        var skippedFresh = 0;
        var unavailable = 0;
        var failed = 0;

        foreach (var match in ongoingMatches)
        {
            ct.ThrowIfCancellationRequested();

            var symbolA = match.TeamA?.Currency?.Symbol?.Trim().ToUpperInvariant();
            var symbolB = match.TeamB?.Currency?.Symbol?.Trim().ToUpperInvariant();
            if (string.IsNullOrWhiteSpace(symbolA)
                || string.IsNullOrWhiteSpace(symbolB)
                || string.Equals(symbolA, symbolB, StringComparison.OrdinalIgnoreCase)
                || MatchPairRules.IsForbiddenPair(symbolA, symbolB, configuration))
            {
                unavailable++;
                continue;
            }

            var matchLock = MatchLocks.GetOrAdd(match.MatchId, static _ => new SemaphoreSlim(1, 1));
            if (!await matchLock.WaitAsync(0, ct))
            {
                skippedFresh++;
                continue;
            }

            try
            {
                var outcome = await ProcessMatchAsync(
                    match.MatchId,
                    symbolA,
                    symbolB,
                    intervalMinutes,
                    fromMs,
                    asOfMs,
                    asOfUtc,
                    serverTimeMs,
                    opts,
                    klineCache,
                    ct);

                switch (outcome)
                {
                    case MatchForecastOutcome.Persisted: persisted++; break;
                    case MatchForecastOutcome.SkippedFresh: skippedFresh++; break;
                    case MatchForecastOutcome.Unavailable: unavailable++; break;
                    default: failed++; break;
                }
            }
            catch (OperationCanceledException) when (ct.IsCancellationRequested)
            {
                throw;
            }
            catch (Exception ex)
            {
                db.ChangeTracker.Clear();
                failed++;
                logger.LogWarning(
                    ex,
                    "Futures Multiverse forecast failed for match {MatchId} ({AssetA} vs {AssetB}).",
                    match.MatchId,
                    symbolA,
                    symbolB);
            }
            finally
            {
                matchLock.Release();
            }
        }

        var settled = await SettleMaturedOutcomesAsync(serverTimeMs, confirmedCutoffMs, opts, ct);
        await DeleteExpiredForecastsAsync(asOfUtc, opts, ct);
        return new FuturesMultiverseCycleSummary(persisted, settled, skippedFresh, unavailable, failed);
    }

    private async Task DeleteExpiredForecastsAsync(
        DateTime asOfUtc,
        FuturesMultiverseOptions opts,
        CancellationToken ct)
    {
        var cutoffUtc = asOfUtc.AddDays(-opts.ClampedRetentionDays);
        var expired = await db.FuturesMultiverseForecast
            .Include(f => f.Outcome)
            .Where(f => f.GeneratedAtUtc < cutoffUtc && f.Outcome != null)
            .OrderBy(f => f.GeneratedAtUtc)
            .ThenBy(f => f.ForecastId)
            .Take(opts.ClampedRetentionBatchSize)
            .ToListAsync(ct);

        if (expired.Count == 0)
            return;

        db.FuturesMultiverseForecast.RemoveRange(expired);
        await db.SaveChangesAsync(ct);
        db.ChangeTracker.Clear();
        logger.LogInformation(
            "Futures Multiverse retention removed {Count} settled forecasts older than {CutoffUtc}.",
            expired.Count,
            cutoffUtc);
    }

    private async Task<MatchForecastOutcome> ProcessMatchAsync(
        int matchId,
        string symbolA,
        string symbolB,
        int intervalMinutes,
        long fromMs,
        long asOfMs,
        DateTime asOfUtc,
        long serverTimeMs,
        FuturesMultiverseOptions opts,
        Dictionary<string, IReadOnlyList<CandleBattlesCandleDto>> klineCache,
        CancellationToken ct)
    {
        var horizonMinutes = opts.ClampedHorizonMinutes;
        var refreshSeconds = opts.ClampedRefreshIntervalSeconds;

        var latestGeneratedUtc = await db.FuturesMultiverseForecast
            .AsNoTracking()
            .Where(x => x.MatchId == matchId && x.HorizonMinutes == horizonMinutes && x.SourceType == "live")
            .OrderByDescending(x => x.GeneratedAtUtc)
            .Select(x => (DateTime?)x.GeneratedAtUtc)
            .FirstOrDefaultAsync(ct);

        if (latestGeneratedUtc.HasValue)
        {
            var prevUtc = NormalizeUtc(latestGeneratedUtc.Value);
            if (prevUtc >= asOfUtc || (asOfUtc - prevUtc).TotalSeconds < refreshSeconds)
                return MatchForecastOutcome.SkippedFresh;
        }

        var candlesA = await GetConfirmedSeriesAsync(symbolA, intervalMinutes, fromMs, asOfMs, serverTimeMs, klineCache, ct);
        var candlesB = await GetConfirmedSeriesAsync(symbolB, intervalMinutes, fromMs, asOfMs, serverTimeMs, klineCache, ct);

        var observationsA = candlesA
            .Where(c => c.Confirmed && c.CloseTime <= asOfMs)
            .Select(c => new PriceObservation(DateTimeOffset.FromUnixTimeMilliseconds(c.CloseTime).UtcDateTime, c.Close))
            .ToArray();
        var observationsB = candlesB
            .Where(c => c.Confirmed && c.CloseTime <= asOfMs)
            .Select(c => new PriceObservation(DateTimeOffset.FromUnixTimeMilliseconds(c.CloseTime).UtcDateTime, c.Close))
            .ToArray();

        var seed = FuturesMultiverseSimulator.ComputeDeterministicSeed(
            matchId,
            horizonMinutes,
            asOfUtc,
            opts.NormalizedModelVersion);

        // Diagnostics are collected inside the very same simulation loop that produces the
        // official probabilities (bit-for-bit parity with Simulate), so the chart aggregates
        // always describe the executed 10.000 universes. Illustrative trajectories are not
        // persisted; they are rebuilt deterministically from the recorded seed and parameters.
        var diagnostic = FuturesMultiverseSimulator.SimulateWithDiagnostics(new MultiverseSimulationRequest(
            AssetA: symbolA,
            AssetB: symbolB,
            SeriesA: observationsA,
            SeriesB: observationsB,
            AsOfUtc: asOfUtc,
            Seed: seed,
            Options: opts),
            histogramBinCount: FuturesMultiverseChartPayload.DefaultHistogramBinCount,
            illustrativePathCount: FuturesMultiverseChartPayload.DefaultIllustrativePathCount,
            illustrativePathSteps: FuturesMultiverseChartPayload.DefaultIllustrativePathSteps);

        var sim = diagnostic.Result;

        if (!sim.IsAvailable)
        {
            logger.LogDebug(
                "Futures Multiverse unavailable for match {MatchId} ({AssetA} vs {AssetB}): {Reason}",
                matchId, symbolA, symbolB, sim.UnavailableReason);
            return MatchForecastOutcome.Unavailable;
        }

        var chartPayload = FuturesMultiverseChartPayload.Serialize(
            FuturesMultiverseChartPayload.FromDiagnostic(diagnostic, includeIllustrativePaths: false));
        var persisted = await PersistForecastAsync(matchId, sim, chartPayload, ct);
        return persisted ? MatchForecastOutcome.Persisted : MatchForecastOutcome.SkippedFresh;
    }

    private async Task<IReadOnlyList<CandleBattlesCandleDto>> GetConfirmedSeriesAsync(
        string symbol,
        int intervalMinutes,
        long fromMs,
        long asOfMs,
        long serverTimeMs,
        Dictionary<string, IReadOnlyList<CandleBattlesCandleDto>> klineCache,
        CancellationToken ct)
    {
        if (klineCache.TryGetValue(symbol, out var cached))
            return cached;

        var fetched = await market.GetRangeAsync(symbol, intervalMinutes, fromMs, asOfMs, serverTimeMs, ct);
        klineCache[symbol] = fetched;
        return fetched;
    }

    private async Task<bool> PersistForecastAsync(int matchId, MultiverseSimulationResult sim, string chartPayloadJson, CancellationToken ct)
    {
        var strategy = db.Database.CreateExecutionStrategy();
        return await strategy.ExecuteAsync(async token =>
        {
            db.ChangeTracker.Clear();
            await using var tx = db.Database.IsRelational()
                ? await db.Database.BeginTransactionAsync(token)
                : null;

            if (db.Database.IsNpgsql())
                await db.Database.ExecuteSqlInterpolatedAsync($"SELECT pg_advisory_xact_lock({WorkerAdvisoryLockKey}, {matchId})", token);

            var exists = await db.FuturesMultiverseForecast.AnyAsync(
                x => x.MatchId == matchId
                     && x.HorizonMinutes == sim.HorizonMinutes
                     && x.GeneratedAtUtc == sim.GeneratedAtUtc
                     && x.SourceType == "live",
                token);

            if (exists)
            {
                if (tx is not null)
                    await tx.RollbackAsync(token);
                return false;
            }

            var entity = new FuturesMultiverseForecast
            {
                MatchId = matchId,
                AssetA = sim.AssetA,
                AssetB = sim.AssetB,
                Model = sim.Model,
                ModelVersion = sim.ModelVersion,
                SourceType = "live",
                GeneratedAtUtc = sim.GeneratedAtUtc,
                TargetAtUtc = sim.TargetAtUtc,
                HorizonMinutes = sim.HorizonMinutes,
                HistoricalWindowMinutes = sim.HistoricalWindowMinutes,
                CandleIntervalMinutes = sim.CandleIntervalMinutes,
                AlignedSampleCount = sim.AlignedSampleCount,
                TotalUniverses = sim.TotalUniverses,
                MinimumAdvantagePercentagePoints = sim.MinimumAdvantagePercentagePoints,
                SimulationSeed = sim.Seed,
                ReferencePriceA = sim.ReferencePriceA,
                ReferencePriceB = sim.ReferencePriceB,
                MeanLogReturnA = sim.MeanLogReturnA,
                MeanLogReturnB = sim.MeanLogReturnB,
                DriftA = sim.DriftA,
                DriftB = sim.DriftB,
                VolatilityA = sim.VolatilityA,
                VolatilityB = sim.VolatilityB,
                Correlation = sim.Correlation,
                WinsA = sim.WinsA,
                WinsB = sim.WinsB,
                Draws = sim.Draws,
                ProbabilityA = Math.Round((decimal)sim.ProbabilityA, 6, MidpointRounding.AwayFromZero),
                ProbabilityB = Math.Round((decimal)sim.ProbabilityB, 6, MidpointRounding.AwayFromZero),
                ProbabilityDraw = Math.Round((decimal)sim.ProbabilityDraw, 6, MidpointRounding.AwayFromZero),
                ProjectedMeanReturnAPercent = Math.Round(sim.ProjectedMeanReturnAPercent, 6, MidpointRounding.AwayFromZero),
                ProjectedMeanReturnBPercent = Math.Round(sim.ProjectedMeanReturnBPercent, 6, MidpointRounding.AwayFromZero),
                FavoriteAsset = sim.Favorite,
                ChartPayloadJson = chartPayloadJson
            };

            db.FuturesMultiverseForecast.Add(entity);
            await db.SaveChangesAsync(token);
            if (tx is not null)
                await tx.CommitAsync(token);

            db.ChangeTracker.Clear();
            return true;
        }, ct);
    }

    private async Task<int> SettleMaturedOutcomesAsync(
        long serverTimeMs,
        long confirmedCutoffMs,
        FuturesMultiverseOptions opts,
        CancellationToken ct)
    {
        var confirmedCutoffUtc = DateTimeOffset.FromUnixTimeMilliseconds(confirmedCutoffMs).UtcDateTime;
        var lookbackCutoffUtc = confirmedCutoffUtc.AddDays(-opts.ClampedOutcomeLookbackDays);

        var maturedForecasts = await db.FuturesMultiverseForecast
            .AsNoTracking()
            .Where(f => f.Outcome == null
                        && f.TargetAtUtc <= confirmedCutoffUtc
                        && f.TargetAtUtc >= lookbackCutoffUtc)
            .OrderBy(f => f.TargetAtUtc)
            .ThenBy(f => f.ForecastId)
            .Take(opts.ClampedMaxOutcomesPerCycle)
            .ToListAsync(ct);

        if (maturedForecasts.Count == 0)
            return 0;

        var pointCache = new Dictionary<(string Symbol, long TargetMs), CandleBattlesCandleDto?>();
        var settled = 0;

        foreach (var forecast in maturedForecasts)
        {
            ct.ThrowIfCancellationRequested();

            var targetUtc = NormalizeUtc(forecast.TargetAtUtc);
            var targetMs = new DateTimeOffset(targetUtc).ToUnixTimeMilliseconds();
            if (targetMs > confirmedCutoffMs)
                continue;

            try
            {
                var candleA = await GetConfirmedPointCandleAsync(forecast.AssetA, targetMs, serverTimeMs, pointCache, ct);
                var candleB = await GetConfirmedPointCandleAsync(forecast.AssetB, targetMs, serverTimeMs, pointCache, ct);

                if (candleA is null || candleB is null)
                    continue;

                var observedPriceA = candleA.Close;
                var observedPriceB = candleB.Close;
                if (observedPriceA <= 0m || observedPriceB <= 0m || forecast.ReferencePriceA <= 0m || forecast.ReferencePriceB <= 0m)
                    continue;

                var stepsT = (double)forecast.HorizonMinutes / Math.Max(1, forecast.CandleIntervalMinutes);
                var horizonVolAPct = (decimal)(Math.Max(0.0, forecast.VolatilityA) * Math.Sqrt(stepsT) * 100.0);
                var horizonVolBPct = (decimal)(Math.Max(0.0, forecast.VolatilityB) * Math.Sqrt(stepsT) * 100.0);

                var evaluation = FuturesMultiverseEvaluator.EvaluateOutcome(
                    referencePriceA: forecast.ReferencePriceA,
                    referencePriceB: forecast.ReferencePriceB,
                    observedPriceA: observedPriceA,
                    observedPriceB: observedPriceB,
                    minimumAdvantagePercentagePoints: forecast.MinimumAdvantagePercentagePoints,
                    probabilityA: forecast.ProbabilityA,
                    probabilityB: forecast.ProbabilityB,
                    probabilityDraw: forecast.ProbabilityDraw,
                    assetA: forecast.AssetA,
                    assetB: forecast.AssetB,
                    favoriteAsset: forecast.FavoriteAsset,
                    horizonVolatilityAPercent: horizonVolAPct,
                    horizonVolatilityBPercent: horizonVolBPct);

                var observedAtMs = Math.Min(candleA.CloseTime, candleB.CloseTime);
                var observedAtUtc = DateTimeOffset.FromUnixTimeMilliseconds(observedAtMs).UtcDateTime;

                var saved = await PersistOutcomeAsync(
                    forecast.ForecastId,
                    DateTimeOffset.FromUnixTimeMilliseconds(serverTimeMs).UtcDateTime,
                    observedAtUtc,
                    observedPriceA,
                    observedPriceB,
                    evaluation,
                    ct);

                if (saved)
                    settled++;
            }
            catch (OperationCanceledException) when (ct.IsCancellationRequested)
            {
                throw;
            }
            catch (Exception ex)
            {
                db.ChangeTracker.Clear();
                logger.LogWarning(
                    ex,
                    "Futures Multiverse outcome settlement failed for forecast {ForecastId} (match {MatchId}).",
                    forecast.ForecastId,
                    forecast.MatchId);
            }
        }

        return settled;
    }

    private async Task<CandleBattlesCandleDto?> GetConfirmedPointCandleAsync(
        string symbol,
        long targetMs,
        long serverTimeMs,
        Dictionary<(string Symbol, long TargetMs), CandleBattlesCandleDto?> cache,
        CancellationToken ct)
    {
        var key = (symbol, targetMs);
        if (cache.TryGetValue(key, out var cached))
            return cached;

        // Strictly query at or before targetMs (never future prices past the horizon).
        var fromMs = targetMs - 300_000L;
        var candles = await market.GetAsync(symbol, 1, fromMs, targetMs, 10, serverTimeMs, ct);
        var exact = candles.LastOrDefault(c => c.Confirmed && c.CloseTime == targetMs)
            ?? candles.Where(c => c.Confirmed && c.CloseTime <= targetMs).OrderBy(c => c.CloseTime).LastOrDefault();

        cache[key] = exact;
        return exact;
    }

    private async Task<bool> PersistOutcomeAsync(
        long forecastId,
        DateTime evaluatedAtUtc,
        DateTime observedAtUtc,
        decimal observedPriceA,
        decimal observedPriceB,
        FuturesMultiverseEvaluationResult evaluation,
        CancellationToken ct)
    {
        var strategy = db.Database.CreateExecutionStrategy();
        return await strategy.ExecuteAsync(async token =>
        {
            db.ChangeTracker.Clear();
            await using var tx = db.Database.IsRelational()
                ? await db.Database.BeginTransactionAsync(token)
                : null;

            if (await db.FuturesMultiverseOutcome.AnyAsync(o => o.ForecastId == forecastId, token))
            {
                if (tx is not null)
                    await tx.RollbackAsync(token);
                return false;
            }

            db.FuturesMultiverseOutcome.Add(new FuturesMultiverseOutcome
            {
                ForecastId = forecastId,
                EvaluatedAtUtc = NormalizeUtc(evaluatedAtUtc),
                ObservedAtUtc = NormalizeUtc(observedAtUtc),
                ObservedPriceA = observedPriceA,
                ObservedPriceB = observedPriceB,
                ActualReturnAPercent = evaluation.ActualReturnAPercent,
                ActualReturnBPercent = evaluation.ActualReturnBPercent,
                ActualSpreadPercentagePoints = evaluation.ActualSpreadPercentagePoints,
                ObservedOutcome = evaluation.ObservedOutcomeCode,
                ObservedWinnerAsset = evaluation.ObservedWinnerAsset,
                FavoriteHit = evaluation.FavoriteHit,
                MulticlassBrierScore = evaluation.MulticlassBrierScore,
                LogLoss = evaluation.LogLoss,
                MarketRegime = evaluation.MarketRegime
            });

            await db.SaveChangesAsync(token);
            if (tx is not null)
                await tx.CommitAsync(token);

            db.ChangeTracker.Clear();
            return true;
        }, ct);
    }

    private static DateTime NormalizeUtc(DateTime value)
        => value.Kind switch
        {
            DateTimeKind.Utc => value,
            DateTimeKind.Local => value.ToUniversalTime(),
            _ => DateTime.SpecifyKind(value, DateTimeKind.Utc)
        };

    private enum MatchForecastOutcome
    {
        Persisted,
        SkippedFresh,
        Unavailable,
        Failed
    }
}
