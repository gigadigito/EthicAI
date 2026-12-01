namespace DAL.NftFutebol;

/// <summary>
/// Immutable persisted Monte Carlo Futures Multiverse forecast generated up to <see cref="GeneratedAtUtc"/>.
/// Stored separately from official match scores and financial settlement.
/// </summary>
public sealed class FuturesMultiverseForecast
{
    public long ForecastId { get; set; }
    public int MatchId { get; set; }

    public string AssetA { get; set; } = string.Empty;
    public string AssetB { get; set; } = string.Empty;
    public string Model { get; set; } = "MonteCarloGBM";
    public string ModelVersion { get; set; } = "1.0";
    public string SourceType { get; set; } = "live";

    public DateTime GeneratedAtUtc { get; set; }
    public DateTime TargetAtUtc { get; set; }

    public int HorizonMinutes { get; set; }
    public int HistoricalWindowMinutes { get; set; }
    public int CandleIntervalMinutes { get; set; }
    public int AlignedSampleCount { get; set; }
    public int TotalUniverses { get; set; }
    public decimal MinimumAdvantagePercentagePoints { get; set; }
    public long SimulationSeed { get; set; }

    public decimal ReferencePriceA { get; set; }
    public decimal ReferencePriceB { get; set; }

    public double MeanLogReturnA { get; set; }
    public double MeanLogReturnB { get; set; }
    public double DriftA { get; set; }
    public double DriftB { get; set; }
    public double VolatilityA { get; set; }
    public double VolatilityB { get; set; }
    public double Correlation { get; set; }

    public int WinsA { get; set; }
    public int WinsB { get; set; }
    public int Draws { get; set; }

    public decimal ProbabilityA { get; set; }
    public decimal ProbabilityB { get; set; }
    public decimal ProbabilityDraw { get; set; }

    public decimal ProjectedMeanReturnAPercent { get; set; }
    public decimal ProjectedMeanReturnBPercent { get; set; }

    public string? FavoriteAsset { get; set; }

    /// <summary>
    /// Aggregated chart payload (histogram bins, distribution summaries, effective draw margin)
    /// serialized as JSON, produced by the very same simulation execution that generated the
    /// official probabilities. Null for rows created before chart aggregation existed.
    /// </summary>
    public string? ChartPayloadJson { get; set; }

    public FuturesMultiverseOutcome? Outcome { get; set; }
}

/// <summary>
/// Append-only post-horizon outcome record paired 1-to-1 with an immutable forecast.
/// Recording an outcome never mutates the original predicted probabilities or parameters.
/// </summary>
public sealed class FuturesMultiverseOutcome
{
    public long ForecastId { get; set; }

    public DateTime EvaluatedAtUtc { get; set; }
    public DateTime ObservedAtUtc { get; set; }

    public decimal ObservedPriceA { get; set; }
    public decimal ObservedPriceB { get; set; }

    public decimal ActualReturnAPercent { get; set; }
    public decimal ActualReturnBPercent { get; set; }
    public decimal ActualSpreadPercentagePoints { get; set; }

    public string ObservedOutcome { get; set; } = "draw";
    public string? ObservedWinnerAsset { get; set; }
    public bool? FavoriteHit { get; set; }

    public decimal MulticlassBrierScore { get; set; }
    public decimal? LogLoss { get; set; }
    public string? MarketRegime { get; set; }

    public FuturesMultiverseForecast? Forecast { get; set; }
}
