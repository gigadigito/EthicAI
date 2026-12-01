namespace DTOs;

/// <summary>
/// Observed post-horizon outcome and probabilistic calibration metrics recorded once the
/// simulated forecast horizon matures.
/// </summary>
public sealed class FuturesMultiverseOutcomeDto
{
    public DateTime EvaluatedAtUtc { get; set; }
    public DateTime ObservedAtUtc { get; set; }
    public decimal ObservedPriceA { get; set; }
    public decimal ObservedPriceB { get; set; }
    public decimal ActualReturnAPercent { get; set; }
    public decimal ActualReturnBPercent { get; set; }
    public decimal ActualSpreadPercentagePoints { get; set; }
    public string ObservedOutcome { get; set; } = string.Empty;
    public string? ObservedWinnerAsset { get; set; }
    public bool? FavoriteHit { get; set; }
    public decimal MulticlassBrierScore { get; set; }
    public decimal? LogLoss { get; set; }
    public string? MarketRegime { get; set; }
}

/// <summary>
/// One bin of the terminal return histogram for a single asset, expressed in percent.
/// <c>CountA</c>/<c>CountB</c> count universes whose terminal return falls into the bin range.
/// </summary>
public sealed class FuturesMultiverseChartBinDto
{
    public double MinPercent { get; set; }
    public double MaxPercent { get; set; }
    public int CountA { get; set; }
    public int CountB { get; set; }
}

/// <summary>
/// One bin of the relative spread histogram (D = RA − RB) in percentage points.
/// <c>DominantOutcome</c> follows the simulator classification codes:
/// <c>asset_a</c> | <c>asset_b</c> | <c>draw</c>.
/// </summary>
public sealed class FuturesMultiverseChartSpreadBinDto
{
    public double MinPercentagePoints { get; set; }
    public double MaxPercentagePoints { get; set; }
    public int Count { get; set; }
    public string DominantOutcome { get; set; } = "draw";
}

/// <summary>
/// Aggregated distribution statistics (percent) of one simulated terminal series.
/// </summary>
public sealed class FuturesMultiverseChartSummaryDto
{
    public double MeanPercent { get; set; }
    public double StdDevPercent { get; set; }
    public double MinPercent { get; set; }
    public double P05Percent { get; set; }
    public double P50Percent { get; set; }
    public double P95Percent { get; set; }
    public double MaxPercent { get; set; }
}

/// <summary>
/// One illustrative multi-step GBM trajectory (cumulative return percent from reference).
/// Purely visual: it never contributes to the official terminal universe counts.
/// </summary>
public sealed class FuturesMultiverseChartPathDto
{
    public int PathIndex { get; set; }
    public List<double> ReturnPercentSeriesA { get; set; } = [];
    public List<double> ReturnPercentSeriesB { get; set; } = [];
}

/// <summary>
/// Aggregated chart data produced by the very same simulation execution that generated the
/// official probabilities of the enclosing forecast. Never contains the individual
/// 10.000 universe results: only histogram bins, distribution summaries, and the
/// deterministic parameters used to rebuild the illustrative GBM trajectories.
/// </summary>
public sealed class FuturesMultiverseChartsDto
{
    /// <summary>Identifies the simulation execution these aggregates belong to.</summary>
    public long? ForecastId { get; set; }
    /// <summary>Reference timestamp of the simulation execution.</summary>
    public DateTime? GeneratedAtUtc { get; set; }
    public int TotalUniverses { get; set; }
    public int HistogramBinCount { get; set; }
    /// <summary>Effective draw margin (percentage points) used by the simulation engine.</summary>
    public decimal MinimumAdvantagePercentagePoints { get; set; }

    public List<FuturesMultiverseChartBinDto> ReturnHistogram { get; set; } = [];
    public List<FuturesMultiverseChartSpreadBinDto> SpreadHistogram { get; set; } = [];

    public FuturesMultiverseChartSummaryDto DistributionA { get; set; } = new();
    public FuturesMultiverseChartSummaryDto DistributionB { get; set; } = new();
    public FuturesMultiverseChartSummaryDto SpreadDistribution { get; set; } = new();

    /// <summary>Illustrative trajectory sample size (12 paths, sandbox convention).</summary>
    public int IllustrativePathCount { get; set; }
    /// <summary>Intermediate steps of each illustrative trajectory.</summary>
    public int IllustrativePathSteps { get; set; }
    /// <summary>
    /// Illustrative trajectory samples. Rebuilt deterministically from the persisted
    /// simulation seed and parameters when not stored with the aggregates.
    /// </summary>
    public List<FuturesMultiverseChartPathDto> IllustrativePaths { get; set; } = [];
}

/// <summary>
/// Public read-only Futures Multiverse Monte Carlo projection snapshot for a match.
/// Probabilities are expressed in the normalized [0, 1] interval for API consumers.
/// </summary>
public sealed class FuturesMultiverseDto
{
    public long? ForecastId { get; set; }
    public int MatchId { get; set; }
    public string MatchStatus { get; set; } = string.Empty;
    public bool IsFinished { get; set; }
    public bool Available { get; set; }
    public string? UnavailableReason { get; set; }
    public string SourceType { get; set; } = "live";
    public bool IsBacktest { get; set; }

    public string AssetA { get; set; } = string.Empty;
    public string AssetB { get; set; } = string.Empty;
    public string Model { get; set; } = "MonteCarloGBM";
    public string ModelVersion { get; set; } = "1.0";

    public int HorizonMinutes { get; set; }
    public int HistoricalWindowMinutes { get; set; }
    public int CandleIntervalMinutes { get; set; }
    public int AlignedSampleCount { get; set; }
    public int TotalUniverses { get; set; }
    public decimal MinimumAdvantagePercentagePoints { get; set; }

    public int WinsA { get; set; }
    public int WinsB { get; set; }
    public int Draws { get; set; }

    public double ProbabilityA { get; set; }
    public double ProbabilityB { get; set; }
    public double ProbabilityDraw { get; set; }

    public string? Favorite { get; set; }
    public bool IsBalanced { get; set; }

    public decimal ReferencePriceA { get; set; }
    public decimal ReferencePriceB { get; set; }
    public decimal ProjectedMeanReturnAPercent { get; set; }
    public decimal ProjectedMeanReturnBPercent { get; set; }

    public double VolatilityPerMinuteA { get; set; }
    public double VolatilityPerMinuteB { get; set; }
    public decimal HorizonVolatilityAPercent { get; set; }
    public decimal HorizonVolatilityBPercent { get; set; }
    public double DriftPerMinuteA { get; set; }
    public double DriftPerMinuteB { get; set; }
    public double Correlation { get; set; }
    public long SimulationSeed { get; set; }

    public DateTime? GeneratedAtUtc { get; set; }
    public DateTime? TargetAtUtc { get; set; }

    /// <summary>
    /// Aggregated chart data of this exact simulation execution. Null for historical
    /// executions persisted before chart aggregates existed.
    /// </summary>
    public FuturesMultiverseChartsDto? Charts { get; set; }

    public FuturesMultiverseOutcomeDto? Outcome { get; set; }
}

/// <summary>
/// Chronological history of immutable Futures Multiverse projections for a match.
/// </summary>
public sealed class FuturesMultiverseHistoryDto
{
    public int MatchId { get; set; }
    public string AssetA { get; set; } = string.Empty;
    public string AssetB { get; set; } = string.Empty;
    public IReadOnlyList<FuturesMultiverseDto> Forecasts { get; set; } = [];
}
