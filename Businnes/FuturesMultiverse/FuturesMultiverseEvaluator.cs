namespace BLL.FuturesMultiverse;

public sealed record FuturesMultiverseEvaluationResult(
    decimal ActualReturnAPercent,
    decimal ActualReturnBPercent,
    decimal ActualSpreadPercentagePoints,
    MultiverseOutcome ObservedOutcome,
    string ObservedOutcomeCode,
    string? ObservedWinnerAsset,
    bool? FavoriteHit,
    decimal MulticlassBrierScore,
    decimal LogLoss,
    string MarketRegime);

public sealed record FuturesMultiverseValidationSample(
    DateTime GeneratedAtUtc,
    DateTime TargetAtUtc,
    decimal ProbabilityA,
    decimal ProbabilityB,
    decimal ProbabilityDraw,
    string? FavoriteAsset,
    string AssetA,
    string AssetB,
    MultiverseOutcome ObservedOutcome,
    bool? FavoriteHit,
    decimal MulticlassBrierScore,
    decimal LogLoss,
    string MarketRegime);

public sealed record CalibrationBucketMetric(
    int BucketIndex,
    double LowerBound,
    double UpperBound,
    int SampleCount,
    double MeanPredictedProbability,
    double EmpiricalFrequency);

public sealed record RegimeValidationMetric(
    string Regime,
    int SampleCount,
    double? FavoriteHitRate,
    double MeanBrierScore,
    double MeanLogLoss);

public sealed record FuturesMultiverseValidationReport(
    int TotalEvaluated,
    int DecisiveForecastCount,
    double? FavoriteHitRate,
    double MeanMulticlassBrierScore,
    double UniformBaselineBrierScore,
    double BrierSkillScore,
    double MeanLogLoss,
    IReadOnlyList<CalibrationBucketMetric> CalibrationBuckets,
    IReadOnlyList<RegimeValidationMetric> RegimeMetrics);

/// <summary>
/// Pure post-horizon outcome evaluation and chronological calibration/Brier scoring utilities.
/// </summary>
public static class FuturesMultiverseEvaluator
{
    public const decimal UniformBaselineBrierScore = 2m / 3m;

    public static MultiverseOutcome ClassifyActualOutcome(
        decimal returnAPercent,
        decimal returnBPercent,
        decimal minimumAdvantagePercentagePoints)
    {
        var diff = returnAPercent - returnBPercent;
        if (minimumAdvantagePercentagePoints <= 0m)
        {
            if (diff > 0m) return MultiverseOutcome.AssetA;
            if (diff < 0m) return MultiverseOutcome.AssetB;
            return MultiverseOutcome.Draw;
        }

        if (diff >= minimumAdvantagePercentagePoints)
            return MultiverseOutcome.AssetA;

        if (diff <= -minimumAdvantagePercentagePoints)
            return MultiverseOutcome.AssetB;

        return MultiverseOutcome.Draw;
    }

    public static string ToOutcomeCode(MultiverseOutcome outcome) => outcome switch
    {
        MultiverseOutcome.AssetA => "asset_a",
        MultiverseOutcome.AssetB => "asset_b",
        _ => "draw"
    };

    public static decimal ComputeMulticlassBrierScore(
        decimal probA,
        decimal probB,
        decimal probDraw,
        MultiverseOutcome observed)
    {
        var yA = observed == MultiverseOutcome.AssetA ? 1m : 0m;
        var yB = observed == MultiverseOutcome.AssetB ? 1m : 0m;
        var yDraw = observed == MultiverseOutcome.Draw ? 1m : 0m;

        var brier = (probA - yA) * (probA - yA)
            + (probB - yB) * (probB - yB)
            + (probDraw - yDraw) * (probDraw - yDraw);

        return Math.Round(brier, 8, MidpointRounding.AwayFromZero);
    }

    public static decimal ComputeLogLoss(
        decimal probA,
        decimal probB,
        decimal probDraw,
        MultiverseOutcome observed)
    {
        var p = observed switch
        {
            MultiverseOutcome.AssetA => probA,
            MultiverseOutcome.AssetB => probB,
            _ => probDraw
        };

        var safeProb = Math.Clamp((double)p, 1e-6, 1.0);
        return Math.Round((decimal)(-Math.Log(safeProb)), 8, MidpointRounding.AwayFromZero);
    }

    public static string ClassifyMarketRegime(decimal horizonVolatilityAPercent, decimal horizonVolatilityBPercent)
    {
        var avgVol = (Math.Abs(horizonVolatilityAPercent) + Math.Abs(horizonVolatilityBPercent)) / 2m;
        if (avgVol < 1.0m) return "low_vol";
        if (avgVol <= 3.0m) return "normal_vol";
        return "high_vol";
    }

    public static FuturesMultiverseEvaluationResult EvaluateOutcome(
        decimal referencePriceA,
        decimal referencePriceB,
        decimal observedPriceA,
        decimal observedPriceB,
        decimal minimumAdvantagePercentagePoints,
        decimal probabilityA,
        decimal probabilityB,
        decimal probabilityDraw,
        string assetA,
        string assetB,
        string? favoriteAsset,
        decimal horizonVolatilityAPercent,
        decimal horizonVolatilityBPercent)
    {
        if (referencePriceA <= 0m || referencePriceB <= 0m || observedPriceA <= 0m || observedPriceB <= 0m)
            throw new ArgumentOutOfRangeException(nameof(observedPriceA), "Prices must be positive to evaluate relative returns.");

        var returnA = Math.Round(((observedPriceA / referencePriceA) - 1m) * 100m, 6, MidpointRounding.AwayFromZero);
        var returnB = Math.Round(((observedPriceB / referencePriceB) - 1m) * 100m, 6, MidpointRounding.AwayFromZero);
        var spread = Math.Round(returnA - returnB, 6, MidpointRounding.AwayFromZero);

        var outcome = ClassifyActualOutcome(returnA, returnB, minimumAdvantagePercentagePoints);
        var winnerAsset = outcome switch
        {
            MultiverseOutcome.AssetA => assetA,
            MultiverseOutcome.AssetB => assetB,
            _ => null
        };

        bool? favoriteHit = string.IsNullOrWhiteSpace(favoriteAsset)
            ? null
            : winnerAsset is not null && string.Equals(favoriteAsset, winnerAsset, StringComparison.OrdinalIgnoreCase);

        var brier = ComputeMulticlassBrierScore(probabilityA, probabilityB, probabilityDraw, outcome);
        var logLoss = ComputeLogLoss(probabilityA, probabilityB, probabilityDraw, outcome);
        var regime = ClassifyMarketRegime(horizonVolatilityAPercent, horizonVolatilityBPercent);

        return new FuturesMultiverseEvaluationResult(
            ActualReturnAPercent: returnA,
            ActualReturnBPercent: returnB,
            ActualSpreadPercentagePoints: spread,
            ObservedOutcome: outcome,
            ObservedOutcomeCode: ToOutcomeCode(outcome),
            ObservedWinnerAsset: winnerAsset,
            FavoriteHit: favoriteHit,
            MulticlassBrierScore: brier,
            LogLoss: logLoss,
            MarketRegime: regime);
    }

    /// <summary>
    /// Computes chronological validation metrics, enforcing monotonic non-decreasing forecast order
    /// to detect any out-of-order / future-leaked validation dataset.
    /// </summary>
    public static FuturesMultiverseValidationReport ComputeValidationReport(
        IEnumerable<FuturesMultiverseValidationSample> chronologicalSamples)
    {
        ArgumentNullException.ThrowIfNull(chronologicalSamples);

        var samples = chronologicalSamples.ToList();
        if (samples.Count == 0)
        {
            return new FuturesMultiverseValidationReport(
                TotalEvaluated: 0,
                DecisiveForecastCount: 0,
                FavoriteHitRate: null,
                MeanMulticlassBrierScore: 0.0,
                UniformBaselineBrierScore: (double)UniformBaselineBrierScore,
                BrierSkillScore: 0.0,
                MeanLogLoss: 0.0,
                CalibrationBuckets: [],
                RegimeMetrics: []);
        }

        DateTime? prevGenerated = null;
        foreach (var sample in samples)
        {
            if (prevGenerated.HasValue && sample.GeneratedAtUtc < prevGenerated.Value)
                throw new InvalidOperationException("Validation samples must be supplied in strict chronological order.");
            prevGenerated = sample.GeneratedAtUtc;
        }

        var decisive = samples.Where(s => s.FavoriteHit.HasValue).ToList();
        double? hitRate = decisive.Count > 0
            ? decisive.Count(s => s.FavoriteHit!.Value) / (double)decisive.Count
            : null;

        var meanBrier = samples.Average(s => (double)s.MulticlassBrierScore);
        var meanLogLoss = samples.Average(s => (double)s.LogLoss);
        var baseline = (double)UniformBaselineBrierScore;
        var bss = 1.0 - (meanBrier / baseline);

        const int bucketCount = 10;
        var buckets = new List<CalibrationBucketMetric>(bucketCount);
        var predictedEvents = new List<(double Prob, bool Hit)>(samples.Count * 3);
        foreach (var s in samples)
        {
            predictedEvents.Add(((double)s.ProbabilityA, s.ObservedOutcome == MultiverseOutcome.AssetA));
            predictedEvents.Add(((double)s.ProbabilityB, s.ObservedOutcome == MultiverseOutcome.AssetB));
            predictedEvents.Add(((double)s.ProbabilityDraw, s.ObservedOutcome == MultiverseOutcome.Draw));
        }

        for (var i = 0; i < bucketCount; i++)
        {
            var lo = i * 0.1;
            var hi = (i + 1) * 0.1;
            var inBucket = predictedEvents
                .Where(e => e.Prob >= lo && (i == bucketCount - 1 ? e.Prob <= hi : e.Prob < hi))
                .ToList();

            if (inBucket.Count == 0)
                continue;

            buckets.Add(new CalibrationBucketMetric(
                BucketIndex: i,
                LowerBound: lo,
                UpperBound: hi,
                SampleCount: inBucket.Count,
                MeanPredictedProbability: inBucket.Average(e => e.Prob),
                EmpiricalFrequency: inBucket.Count(e => e.Hit) / (double)inBucket.Count));
        }

        var regimeMetrics = samples
            .GroupBy(s => string.IsNullOrWhiteSpace(s.MarketRegime) ? "unknown" : s.MarketRegime)
            .OrderBy(g => g.Key, StringComparer.Ordinal)
            .Select(g =>
            {
                var regimeDecisive = g.Where(x => x.FavoriteHit.HasValue).ToList();
                double? regimeHitRate = regimeDecisive.Count > 0
                    ? regimeDecisive.Count(x => x.FavoriteHit!.Value) / (double)regimeDecisive.Count
                    : null;

                return new RegimeValidationMetric(
                    Regime: g.Key,
                    SampleCount: g.Count(),
                    FavoriteHitRate: regimeHitRate,
                    MeanBrierScore: g.Average(x => (double)x.MulticlassBrierScore),
                    MeanLogLoss: g.Average(x => (double)x.LogLoss));
            })
            .ToArray();

        return new FuturesMultiverseValidationReport(
            TotalEvaluated: samples.Count,
            DecisiveForecastCount: decisive.Count,
            FavoriteHitRate: hitRate,
            MeanMulticlassBrierScore: meanBrier,
            UniformBaselineBrierScore: baseline,
            BrierSkillScore: bss,
            MeanLogLoss: meanLogLoss,
            CalibrationBuckets: buckets,
            RegimeMetrics: regimeMetrics);
    }
}
