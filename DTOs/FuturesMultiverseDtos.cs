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
