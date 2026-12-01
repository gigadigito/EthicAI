namespace BLL.FuturesMultiverse;

/// <summary>
/// Configurable mathematical, cadence, cache, and rate-limit options for Futures Multiverse.
/// Bound from the <c>FuturesMultiverse</c> configuration section.
/// </summary>
public sealed class FuturesMultiverseOptions
{
    public const string SectionName = "FuturesMultiverse";

    public bool Enabled { get; set; }
    public int TotalUniverses { get; set; } = 10_000;
    public int HorizonMinutes { get; set; } = 90;
    public decimal MinimumAdvantagePercentagePoints { get; set; } = 0.2m;
    public int HistoricalWindowMinutes { get; set; } = 1440;
    public int CandleIntervalMinutes { get; set; } = 1;
    public int RefreshIntervalSeconds { get; set; } = 60;
    public int MinimumAlignedReturnPairs { get; set; } = 30;
    public double FavoriteMinProbabilityGap { get; set; } = 0.01;
    public int CacheDurationSeconds { get; set; } = 30;
    public int RateLimitPermitLimitPerMinute { get; set; } = 120;
    public int MaxMatchesPerCycle { get; set; } = 50;
    public int MaxOutcomesPerCycle { get; set; } = 25;
    public int OutcomeLookbackDays { get; set; } = 7;
    public int CycleTimeoutSeconds { get; set; } = 45;
    public int RetentionDays { get; set; } = 30;
    public int RetentionBatchSize { get; set; } = 500;
    public string? InternalApiKey { get; set; }
    public string ModelName { get; set; } = "MonteCarloGBM";
    public string ModelVersion { get; set; } = "1.0";

    public int ClampedTotalUniverses => Math.Clamp(TotalUniverses, 100, 100_000);
    public int ClampedHorizonMinutes => Math.Clamp(HorizonMinutes, 1, 1440);
    public decimal ClampedMinimumAdvantagePercentagePoints => Math.Clamp(MinimumAdvantagePercentagePoints, 0m, 100m);
    public int ClampedHistoricalWindowMinutes => Math.Clamp(HistoricalWindowMinutes, 30, 10_080);
    public int ClampedCandleIntervalMinutes => Math.Clamp(CandleIntervalMinutes, 1, 60);
    public int ClampedRefreshIntervalSeconds => Math.Clamp(RefreshIntervalSeconds, 10, 3600);
    public int ClampedMinimumAlignedReturnPairs => Math.Clamp(MinimumAlignedReturnPairs, 2, 10_000);
    public double ClampedFavoriteMinProbabilityGap => double.IsNaN(FavoriteMinProbabilityGap) || double.IsInfinity(FavoriteMinProbabilityGap)
        ? 0.01
        : Math.Clamp(FavoriteMinProbabilityGap, 0.0, 0.5);
    public int ClampedCacheDurationSeconds => Math.Clamp(CacheDurationSeconds, 1, 300);
    public int ClampedRateLimitPermitLimitPerMinute => Math.Clamp(RateLimitPermitLimitPerMinute, 10, 100_000);
    public int ClampedMaxMatchesPerCycle => Math.Clamp(MaxMatchesPerCycle, 1, 500);
    public int ClampedMaxOutcomesPerCycle => Math.Clamp(MaxOutcomesPerCycle, 1, 200);
    public int ClampedOutcomeLookbackDays => Math.Clamp(OutcomeLookbackDays, 1, 90);
    public int ClampedCycleTimeoutSeconds => Math.Clamp(CycleTimeoutSeconds, 5, 300);
    public int ClampedRetentionDays => Math.Clamp(RetentionDays, 1, 3650);
    public int ClampedRetentionBatchSize => Math.Clamp(RetentionBatchSize, 10, 5000);
    public string NormalizedModelName => string.IsNullOrWhiteSpace(ModelName) ? "MonteCarloGBM" : ModelName.Trim();
    public string NormalizedModelVersion => string.IsNullOrWhiteSpace(ModelVersion) ? "1.0" : ModelVersion.Trim();
}
