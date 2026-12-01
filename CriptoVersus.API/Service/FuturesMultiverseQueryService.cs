using System.Collections.Concurrent;
using BLL.FuturesMultiverse;
using DAL.NftFutebol;
using DTOs;
using EthicAI.EntityModel;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Caching.Memory;
using Microsoft.Extensions.Options;

namespace CriptoVersus.API.Services;

public interface IFuturesMultiverseCacheInvalidator
{
    void InvalidateAll();
}

public interface IFuturesMultiverseQueryService
{
    Task<FuturesMultiverseDto?> GetLatestAsync(int matchId, CancellationToken ct = default);
    Task<FuturesMultiverseHistoryDto?> GetHistoryAsync(int matchId, int take = 20, CancellationToken ct = default);
}

/// <summary>
/// Shared singleton cache generation and single-flight per-match locks so concurrent API requests
/// coalesce onto a single read-only PostgreSQL query and invalidate cleanly on Worker notifications.
/// </summary>
public sealed class FuturesMultiverseCache : IFuturesMultiverseCacheInvalidator
{
    private long _generation;
    private readonly ConcurrentDictionary<int, SemaphoreSlim> _matchLocks = new();

    public long Generation => Volatile.Read(ref _generation);

    public void InvalidateAll() => Interlocked.Increment(ref _generation);

    public SemaphoreSlim GetMatchLock(int matchId)
        => _matchLocks.GetOrAdd(matchId, static _ => new SemaphoreSlim(1, 1));
}

/// <summary>
/// Read-only query service for Futures Multiverse projections.
/// Never initiates Monte Carlo simulations or external Binance requests during API reads.
/// </summary>
public sealed class FuturesMultiverseQueryService(
    EthicAIDbContext db,
    IMemoryCache cache,
    FuturesMultiverseCache cacheState,
    IOptions<FuturesMultiverseOptions> options,
    IConfiguration configuration) : IFuturesMultiverseQueryService
{
    public async Task<FuturesMultiverseDto?> GetLatestAsync(int matchId, CancellationToken ct = default)
    {
        if (matchId <= 0 || !options.Value.Enabled)
            return null;

        var opts = options.Value;
        var generation = cacheState.Generation;
        var cacheKey = BuildLatestCacheKey(generation, matchId);

        if (cache.TryGetValue<FuturesMultiverseDto>(cacheKey, out var cached) && cached is not null)
            return cached;

        var matchLock = cacheState.GetMatchLock(matchId);
        await matchLock.WaitAsync(ct);
        try
        {
            generation = cacheState.Generation;
            cacheKey = BuildLatestCacheKey(generation, matchId);
            if (cache.TryGetValue<FuturesMultiverseDto>(cacheKey, out cached) && cached is not null)
                return cached;

            var match = await LoadMatchMetadataAsync(matchId, ct);
            if (match is null)
                return null;

            var isFinished = match.Status is MatchStatus.Completed or MatchStatus.Cancelled;

            var forecast = await db.FuturesMultiverseForecast
                .AsNoTracking()
                .Include(f => f.Outcome)
                .Where(f => f.MatchId == matchId && f.SourceType == "live")
                .OrderByDescending(f => f.GeneratedAtUtc)
                .ThenByDescending(f => f.ForecastId)
                .FirstOrDefaultAsync(ct);

            if (forecast is null && isFinished)
            {
                forecast = await db.FuturesMultiverseForecast
                    .AsNoTracking()
                    .Include(f => f.Outcome)
                    .Where(f => f.MatchId == matchId && f.SourceType == "backtest")
                    .OrderByDescending(f => f.GeneratedAtUtc)
                    .ThenByDescending(f => f.ForecastId)
                    .FirstOrDefaultAsync(ct);
            }

            var dto = forecast is not null
                ? MapToDto(match, forecast, includeCharts: true)
                : BuildUnavailableDto(match, opts, isFinished);

            var ttlSeconds = dto.Available
                ? opts.ClampedCacheDurationSeconds
                : Math.Min(15, opts.ClampedCacheDurationSeconds);

            cache.Set(cacheKey, dto, TimeSpan.FromSeconds(ttlSeconds));
            return dto;
        }
        finally
        {
            matchLock.Release();
        }
    }

    public async Task<FuturesMultiverseHistoryDto?> GetHistoryAsync(int matchId, int take = 20, CancellationToken ct = default)
    {
        if (!options.Value.Enabled)
            return null;
        if (matchId <= 0)
            return null;

        var safeTake = Math.Clamp(take, 1, 100);
        var opts = options.Value;
        var generation = cacheState.Generation;
        var cacheKey = BuildHistoryCacheKey(generation, matchId, safeTake);

        if (cache.TryGetValue<FuturesMultiverseHistoryDto>(cacheKey, out var cached) && cached is not null)
            return cached;

        var match = await LoadMatchMetadataAsync(matchId, ct);
        if (match is null)
            return null;

        var isFinished = match.Status is MatchStatus.Completed or MatchStatus.Cancelled;
        var rows = await db.FuturesMultiverseForecast
            .AsNoTracking()
            .Include(f => f.Outcome)
            .Where(f => f.MatchId == matchId && (f.SourceType == "live" || (isFinished && f.SourceType == "backtest")))
            .OrderByDescending(f => f.GeneratedAtUtc)
            .ThenByDescending(f => f.ForecastId)
            .Take(safeTake)
            .ToListAsync(ct);

        rows.Reverse();
        var result = new FuturesMultiverseHistoryDto
        {
            MatchId = match.MatchId,
            AssetA = match.TeamA.Currency.Symbol,
            AssetB = match.TeamB.Currency.Symbol,
            Forecasts = rows.Select(f => MapToDto(match, f, includeCharts: false)).ToArray()
        };

        cache.Set(cacheKey, result, TimeSpan.FromSeconds(opts.ClampedCacheDurationSeconds));
        return result;
    }

    private async Task<Match?> LoadMatchMetadataAsync(int matchId, CancellationToken ct)
    {
        var match = await db.Match
            .AsNoTracking()
            .Include(m => m.TeamA).ThenInclude(t => t.Currency)
            .Include(m => m.TeamB).ThenInclude(t => t.Currency)
            .SingleOrDefaultAsync(m => m.MatchId == matchId, ct);

        if (match?.TeamA?.Currency is null || match.TeamB?.Currency is null)
            return null;

        if (MatchPairRules.IsForbiddenPair(match.TeamA.Currency.Symbol, match.TeamB.Currency.Symbol, configuration))
            return null;

        return match;
    }

    private static FuturesMultiverseDto BuildUnavailableDto(Match match, FuturesMultiverseOptions opts, bool isFinished)
        => new()
        {
            ForecastId = null,
            MatchId = match.MatchId,
            MatchStatus = match.Status.ToString(),
            IsFinished = isFinished,
            Available = false,
            UnavailableReason = isFinished ? "no_historical_forecast" : "no_forecast_yet",
            SourceType = "live",
            IsBacktest = false,
            AssetA = match.TeamA.Currency.Symbol,
            AssetB = match.TeamB.Currency.Symbol,
            Model = opts.NormalizedModelName,
            ModelVersion = opts.NormalizedModelVersion,
            HorizonMinutes = opts.ClampedHorizonMinutes,
            HistoricalWindowMinutes = opts.ClampedHistoricalWindowMinutes,
            CandleIntervalMinutes = opts.ClampedCandleIntervalMinutes,
            AlignedSampleCount = 0,
            TotalUniverses = opts.ClampedTotalUniverses,
            MinimumAdvantagePercentagePoints = opts.ClampedMinimumAdvantagePercentagePoints,
            IsBalanced = true
        };

    private static FuturesMultiverseDto MapToDto(Match match, FuturesMultiverseForecast forecast, bool includeCharts = true)
    {
        var stepsT = (double)forecast.HorizonMinutes / Math.Max(1, forecast.CandleIntervalMinutes);
        var horizonVolAPct = Math.Round((decimal)(Math.Max(0.0, forecast.VolatilityA) * Math.Sqrt(stepsT) * 100.0), 4, MidpointRounding.AwayFromZero);
        var horizonVolBPct = Math.Round((decimal)(Math.Max(0.0, forecast.VolatilityB) * Math.Sqrt(stepsT) * 100.0), 4, MidpointRounding.AwayFromZero);

        return new FuturesMultiverseDto
        {
            ForecastId = forecast.ForecastId,
            MatchId = forecast.MatchId,
            MatchStatus = match.Status.ToString(),
            IsFinished = match.Status is MatchStatus.Completed or MatchStatus.Cancelled,
            Available = true,
            UnavailableReason = null,
            SourceType = forecast.SourceType,
            IsBacktest = string.Equals(forecast.SourceType, "backtest", StringComparison.OrdinalIgnoreCase),
            AssetA = forecast.AssetA,
            AssetB = forecast.AssetB,
            Model = forecast.Model,
            ModelVersion = forecast.ModelVersion,
            HorizonMinutes = forecast.HorizonMinutes,
            HistoricalWindowMinutes = forecast.HistoricalWindowMinutes,
            CandleIntervalMinutes = forecast.CandleIntervalMinutes,
            AlignedSampleCount = forecast.AlignedSampleCount,
            TotalUniverses = forecast.TotalUniverses,
            MinimumAdvantagePercentagePoints = forecast.MinimumAdvantagePercentagePoints,
            WinsA = forecast.WinsA,
            WinsB = forecast.WinsB,
            Draws = forecast.Draws,
            ProbabilityA = Math.Round((double)forecast.ProbabilityA, 6),
            ProbabilityB = Math.Round((double)forecast.ProbabilityB, 6),
            ProbabilityDraw = Math.Round((double)forecast.ProbabilityDraw, 6),
            Favorite = forecast.FavoriteAsset,
            IsBalanced = string.IsNullOrWhiteSpace(forecast.FavoriteAsset),
            ReferencePriceA = forecast.ReferencePriceA,
            ReferencePriceB = forecast.ReferencePriceB,
            ProjectedMeanReturnAPercent = forecast.ProjectedMeanReturnAPercent,
            ProjectedMeanReturnBPercent = forecast.ProjectedMeanReturnBPercent,
            VolatilityPerMinuteA = forecast.VolatilityA,
            VolatilityPerMinuteB = forecast.VolatilityB,
            HorizonVolatilityAPercent = horizonVolAPct,
            HorizonVolatilityBPercent = horizonVolBPct,
            DriftPerMinuteA = forecast.DriftA,
            DriftPerMinuteB = forecast.DriftB,
            Correlation = forecast.Correlation,
            SimulationSeed = forecast.SimulationSeed,
            GeneratedAtUtc = DateTime.SpecifyKind(forecast.GeneratedAtUtc, DateTimeKind.Utc),
            TargetAtUtc = DateTime.SpecifyKind(forecast.TargetAtUtc, DateTimeKind.Utc),
            Charts = includeCharts ? MapCharts(forecast) : null,
            Outcome = forecast.Outcome is null
                ? null
                : new FuturesMultiverseOutcomeDto
                {
                    EvaluatedAtUtc = DateTime.SpecifyKind(forecast.Outcome.EvaluatedAtUtc, DateTimeKind.Utc),
                    ObservedAtUtc = DateTime.SpecifyKind(forecast.Outcome.ObservedAtUtc, DateTimeKind.Utc),
                    ObservedPriceA = forecast.Outcome.ObservedPriceA,
                    ObservedPriceB = forecast.Outcome.ObservedPriceB,
                    ActualReturnAPercent = forecast.Outcome.ActualReturnAPercent,
                    ActualReturnBPercent = forecast.Outcome.ActualReturnBPercent,
                    ActualSpreadPercentagePoints = forecast.Outcome.ActualSpreadPercentagePoints,
                    ObservedOutcome = forecast.Outcome.ObservedOutcome,
                    ObservedWinnerAsset = forecast.Outcome.ObservedWinnerAsset,
                    FavoriteHit = forecast.Outcome.FavoriteHit,
                    MulticlassBrierScore = forecast.Outcome.MulticlassBrierScore,
                    LogLoss = forecast.Outcome.LogLoss,
                    MarketRegime = forecast.Outcome.MarketRegime
                }
        };
    }

    /// <summary>
    /// Maps the aggregated chart payload recorded with the very simulation execution that
    /// produced the official probabilities. Returns null for historical executions without
    /// aggregates or for payloads inconsistent with the recorded universe counts, in which
    /// case the public page shows its localized unavailability notice.
    /// </summary>
    private static FuturesMultiverseChartsDto? MapCharts(FuturesMultiverseForecast forecast)
    {
        var charts = FuturesMultiverseChartPayload.Deserialize(forecast.ChartPayloadJson);
        if (!FuturesMultiverseChartPayload.IsValidForForecast(charts, forecast.TotalUniverses))
            return null;

        // Illustrative trajectories are never persisted; they are rebuilt from the recorded
        // seed and estimated parameters of the same execution, keeping the payload light.
        FuturesMultiverseChartPayload.RestoreIllustrativePaths(
            charts!,
            forecast.SimulationSeed,
            forecast.DriftA,
            forecast.DriftB,
            forecast.VolatilityA,
            forecast.VolatilityB,
            forecast.Correlation,
            forecast.HorizonMinutes,
            forecast.CandleIntervalMinutes);

        charts!.ForecastId = forecast.ForecastId;
        charts!.GeneratedAtUtc = DateTime.SpecifyKind(forecast.GeneratedAtUtc, DateTimeKind.Utc);
        charts!.MinimumAdvantagePercentagePoints = forecast.MinimumAdvantagePercentagePoints;
        return charts;
    }

    private static string BuildLatestCacheKey(long generation, int matchId)
        => $"futures-multiverse:v{generation}:latest:{matchId}";
    private static string BuildHistoryCacheKey(long generation, int matchId, int take)
        => $"futures-multiverse:v{generation}:history:{matchId}:{take}";
}
