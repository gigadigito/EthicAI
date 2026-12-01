using System.Security.Cryptography;
using System.Text;

namespace BLL.FuturesMultiverse;

public enum MultiverseOutcome
{
    AssetA,
    AssetB,
    Draw
}

public sealed record PriceObservation(DateTime CloseTimeUtc, decimal ClosePrice);

public sealed record MultiverseEstimatedParameters(
    decimal ReferencePriceA,
    decimal ReferencePriceB,
    DateTime ReferenceTimeUtc,
    int AlignedReturnPairs,
    double MeanLogReturnA,
    double MeanLogReturnB,
    double DriftA,
    double DriftB,
    double VolatilityA,
    double VolatilityB,
    double Correlation);

public sealed record MultiverseSimulationRequest(
    string AssetA,
    string AssetB,
    IReadOnlyList<PriceObservation> SeriesA,
    IReadOnlyList<PriceObservation> SeriesB,
    DateTime AsOfUtc,
    long Seed,
    FuturesMultiverseOptions Options);

public sealed record MultiverseSimulationResult(
    bool IsAvailable,
    string? UnavailableReason,
    string AssetA,
    string AssetB,
    string Model,
    string ModelVersion,
    int HorizonMinutes,
    int HistoricalWindowMinutes,
    int CandleIntervalMinutes,
    int AlignedSampleCount,
    int TotalUniverses,
    decimal MinimumAdvantagePercentagePoints,
    long Seed,
    DateTime GeneratedAtUtc,
    DateTime TargetAtUtc,
    decimal ReferencePriceA,
    decimal ReferencePriceB,
    double MeanLogReturnA,
    double MeanLogReturnB,
    double DriftA,
    double DriftB,
    double VolatilityA,
    double VolatilityB,
    decimal HorizonVolatilityAPercent,
    decimal HorizonVolatilityBPercent,
    double Correlation,
    int WinsA,
    int WinsB,
    int Draws,
    double ProbabilityA,
    double ProbabilityB,
    double ProbabilityDraw,
    decimal ProjectedMeanReturnAPercent,
    decimal ProjectedMeanReturnBPercent,
    string? Favorite,
    bool IsBalanced);

public sealed record MultiverseRevealCheckpoint(
    int Step,
    int RevealedUniverses,
    int WinsA,
    int WinsB,
    int Draws);

public sealed record MultiverseHistogramBin(
    double MinPercent,
    double MaxPercent,
    int CountA,
    int CountB);

public sealed record MultiverseSpreadBin(
    double MinPercentagePoints,
    double MaxPercentagePoints,
    int Count,
    MultiverseOutcome DominantOutcome);

public sealed record MultiverseDistributionSummary(
    double MeanPercent,
    double StdDevPercent,
    double MinPercent,
    double P05Percent,
    double P50Percent,
    double P95Percent,
    double MaxPercent)
{
    public static MultiverseDistributionSummary Empty { get; } = new(0, 0, 0, 0, 0, 0, 0);
}

public sealed record MultiverseIllustrativePath(
    int PathIndex,
    double[] ReturnPercentSeriesA,
    double[] ReturnPercentSeriesB);

public sealed record MultiverseDiagnosticSimulationResult(
    MultiverseSimulationResult Result,
    MultiverseDistributionSummary DistributionA,
    MultiverseDistributionSummary DistributionB,
    MultiverseDistributionSummary SpreadDistribution,
    double EmpiricalSimulatedCorrelation,
    IReadOnlyList<MultiverseHistogramBin> ReturnHistogram,
    IReadOnlyList<MultiverseSpreadBin> SpreadHistogram,
    IReadOnlyList<MultiverseRevealCheckpoint> RevealCheckpoints,
    IReadOnlyList<MultiverseIllustrativePath> IllustrativePaths,
    int IllustrativePathSteps);

/// <summary>
/// Pure correlated Geometric Brownian Motion (GBM) Monte Carlo simulation engine.
/// Operates exclusively on historical price observations at or before <c>AsOfUtc</c>.
/// </summary>
public static class FuturesMultiverseSimulator
{
    private const double BoundaryEpsilon = 1e-12;
    private const double VarianceZeroEpsilon = 1e-18;

    /// <summary>
    /// Computes a deterministic non-zero 64-bit simulation seed from match identity, horizon,
    /// generation timestamp, and model version so every forecast can be reproduced exactly.
    /// </summary>
    public static long ComputeDeterministicSeed(
        int matchId,
        int horizonMinutes,
        DateTime generatedAtUtc,
        string modelVersion)
    {
        var utc = NormalizeUtc(generatedAtUtc);
        var input = $"{matchId}:{horizonMinutes}:{utc.Ticks}:{modelVersion.Trim()}";
        var hash = SHA256.HashData(Encoding.UTF8.GetBytes(input));
        var value = BitConverter.ToInt64(hash, 0);
        return value == 0 ? 1L : value;
    }

    public static bool EstimateParameters(
        IReadOnlyList<PriceObservation>? seriesA,
        IReadOnlyList<PriceObservation>? seriesB,
        DateTime asOfUtc,
        FuturesMultiverseOptions options,
        out MultiverseEstimatedParameters? parameters,
        out string? failureReason)
    {
        ArgumentNullException.ThrowIfNull(options);
        parameters = null;

        if (seriesA is null || seriesB is null || seriesA.Count == 0 || seriesB.Count == 0)
        {
            failureReason = "insufficient_historical_data";
            return false;
        }

        var normalizedAsOfUtc = NormalizeUtc(asOfUtc);
        var windowMinutes = options.ClampedHistoricalWindowMinutes;
        var intervalMinutes = options.ClampedCandleIntervalMinutes;
        var windowStartUtc = normalizedAsOfUtc.AddMinutes(-windowMinutes);

        // Enforce strict temporal causality: never consume observations after AsOfUtc.
        var mapA = BuildFilteredSeriesMap(seriesA, windowStartUtc, normalizedAsOfUtc);
        var mapB = BuildFilteredSeriesMap(seriesB, windowStartUtc, normalizedAsOfUtc);

        if (mapA.Count < 2 || mapB.Count < 2)
        {
            failureReason = "insufficient_historical_data";
            return false;
        }

        var alignedTimestamps = new List<DateTime>(Math.Min(mapA.Count, mapB.Count));
        foreach (var ts in mapA.Keys)
        {
            if (mapB.ContainsKey(ts))
                alignedTimestamps.Add(ts);
        }

        if (alignedTimestamps.Count < 2)
        {
            failureReason = "insufficient_historical_data";
            return false;
        }

        alignedTimestamps.Sort();

        var expectedStep = TimeSpan.FromMinutes(intervalMinutes);
        var returnsA = new List<double>(alignedTimestamps.Count - 1);
        var returnsB = new List<double>(alignedTimestamps.Count - 1);

        for (var i = 1; i < alignedTimestamps.Count; i++)
        {
            var prevTs = alignedTimestamps[i - 1];
            var currTs = alignedTimestamps[i];
            if (currTs - prevTs != expectedStep)
                continue;

            var prevPriceA = (double)mapA[prevTs];
            var currPriceA = (double)mapA[currTs];
            var prevPriceB = (double)mapB[prevTs];
            var currPriceB = (double)mapB[currTs];

            if (prevPriceA <= 0.0 || currPriceA <= 0.0 || prevPriceB <= 0.0 || currPriceB <= 0.0)
                continue;

            var retA = Math.Log(currPriceA / prevPriceA);
            var retB = Math.Log(currPriceB / prevPriceB);
            if (!double.IsFinite(retA) || !double.IsFinite(retB))
                continue;

            returnsA.Add(retA);
            returnsB.Add(retB);
        }

        var sampleCount = returnsA.Count;
        if (sampleCount < options.ClampedMinimumAlignedReturnPairs)
        {
            failureReason = "insufficient_historical_data";
            return false;
        }

        var meanA = ComputeMean(returnsA);
        var meanB = ComputeMean(returnsB);

        double sumSqA = 0.0;
        double sumSqB = 0.0;
        double sumCross = 0.0;
        for (var i = 0; i < sampleCount; i++)
        {
            var da = returnsA[i] - meanA;
            var db = returnsB[i] - meanB;
            sumSqA += da * da;
            sumSqB += db * db;
            sumCross += da * db;
        }

        var dof = Math.Max(1, sampleCount - 1);
        var volA = Math.Sqrt(Math.Max(0.0, sumSqA / dof));
        var volB = Math.Sqrt(Math.Max(0.0, sumSqB / dof));

        // GBM drift mu = m + sigma^2/2 ensures exp((mu - sigma^2/2)*T + sigma*sqrt(T)*Z) = exp(m*T + sigma*sqrt(T)*Z)
        // without double-subtracting the Ito volatility adjustment.
        var driftA = meanA + 0.5 * volA * volA;
        var driftB = meanB + 0.5 * volB * volB;

        var correlation = 0.0;
        if (sumSqA > VarianceZeroEpsilon && sumSqB > VarianceZeroEpsilon)
        {
            var denom = Math.Sqrt(sumSqA * sumSqB);
            if (denom > VarianceZeroEpsilon && double.IsFinite(denom))
                correlation = Math.Clamp(sumCross / denom, -1.0, 1.0);
        }

        var referenceTs = alignedTimestamps[^1];
        parameters = new MultiverseEstimatedParameters(
            ReferencePriceA: mapA[referenceTs],
            ReferencePriceB: mapB[referenceTs],
            ReferenceTimeUtc: referenceTs,
            AlignedReturnPairs: sampleCount,
            MeanLogReturnA: meanA,
            MeanLogReturnB: meanB,
            DriftA: driftA,
            DriftB: driftB,
            VolatilityA: volA,
            VolatilityB: volB,
            Correlation: correlation);
        failureReason = null;
        return true;
    }

    public static MultiverseOutcome ClassifyUniverseOutcome(
        double returnAPercent,
        double returnBPercent,
        double minimumAdvantagePercentagePoints)
    {
        var diff = returnAPercent - returnBPercent;
        if (minimumAdvantagePercentagePoints <= 0.0)
        {
            if (diff > BoundaryEpsilon) return MultiverseOutcome.AssetA;
            if (diff < -BoundaryEpsilon) return MultiverseOutcome.AssetB;
            return MultiverseOutcome.Draw;
        }

        if (diff >= minimumAdvantagePercentagePoints - BoundaryEpsilon)
            return MultiverseOutcome.AssetA;

        if (diff <= -minimumAdvantagePercentagePoints + BoundaryEpsilon)
            return MultiverseOutcome.AssetB;

        return MultiverseOutcome.Draw;
    }

    public static MultiverseSimulationResult Simulate(MultiverseSimulationRequest request)
    {
        ArgumentNullException.ThrowIfNull(request);
        ArgumentNullException.ThrowIfNull(request.Options);

        var options = request.Options;
        var asOfUtc = NormalizeUtc(request.AsOfUtc);
        var horizonMinutes = options.ClampedHorizonMinutes;
        var windowMinutes = options.ClampedHistoricalWindowMinutes;
        var intervalMinutes = options.ClampedCandleIntervalMinutes;
        var totalUniverses = options.ClampedTotalUniverses;
        var minMargin = options.ClampedMinimumAdvantagePercentagePoints;

        if (!EstimateParameters(request.SeriesA, request.SeriesB, asOfUtc, options, out var parameters, out var failureReason)
            || parameters is null)
        {
            return new MultiverseSimulationResult(
                IsAvailable: false,
                UnavailableReason: failureReason ?? "insufficient_historical_data",
                AssetA: request.AssetA,
                AssetB: request.AssetB,
                Model: options.NormalizedModelName,
                ModelVersion: options.NormalizedModelVersion,
                HorizonMinutes: horizonMinutes,
                HistoricalWindowMinutes: windowMinutes,
                CandleIntervalMinutes: intervalMinutes,
                AlignedSampleCount: 0,
                TotalUniverses: totalUniverses,
                MinimumAdvantagePercentagePoints: minMargin,
                Seed: request.Seed,
                GeneratedAtUtc: asOfUtc,
                TargetAtUtc: asOfUtc.AddMinutes(horizonMinutes),
                ReferencePriceA: 0m,
                ReferencePriceB: 0m,
                MeanLogReturnA: 0.0,
                MeanLogReturnB: 0.0,
                DriftA: 0.0,
                DriftB: 0.0,
                VolatilityA: 0.0,
                VolatilityB: 0.0,
                HorizonVolatilityAPercent: 0m,
                HorizonVolatilityBPercent: 0m,
                Correlation: 0.0,
                WinsA: 0,
                WinsB: 0,
                Draws: 0,
                ProbabilityA: 0.0,
                ProbabilityB: 0.0,
                ProbabilityDraw: 0.0,
                ProjectedMeanReturnAPercent: 0m,
                ProjectedMeanReturnBPercent: 0m,
                Favorite: null,
                IsBalanced: true);
        }

        return SimulateFromParameters(
            request.AssetA,
            request.AssetB,
            parameters,
            asOfUtc,
            request.Seed,
            options);
    }

    public static MultiverseDiagnosticSimulationResult SimulateWithDiagnostics(
        MultiverseSimulationRequest request,
        int histogramBinCount = 24,
        int illustrativePathCount = 12,
        int illustrativePathSteps = 18)
    {
        ArgumentNullException.ThrowIfNull(request);
        ArgumentNullException.ThrowIfNull(request.Options);

        var options = request.Options;
        var asOfUtc = NormalizeUtc(request.AsOfUtc);
        if (!EstimateParameters(request.SeriesA, request.SeriesB, asOfUtc, options, out var parameters, out _)
            || parameters is null)
        {
            var unavailable = Simulate(request);
            return new MultiverseDiagnosticSimulationResult(
                Result: unavailable,
                DistributionA: MultiverseDistributionSummary.Empty,
                DistributionB: MultiverseDistributionSummary.Empty,
                SpreadDistribution: MultiverseDistributionSummary.Empty,
                EmpiricalSimulatedCorrelation: 0.0,
                ReturnHistogram: [],
                SpreadHistogram: [],
                RevealCheckpoints: [],
                IllustrativePaths: [],
                IllustrativePathSteps: Math.Clamp(illustrativePathSteps, 2, 60));
        }

        return SimulateFromParametersWithDiagnostics(
            request.AssetA,
            request.AssetB,
            parameters,
            asOfUtc,
            request.Seed,
            options,
            histogramBinCount,
            illustrativePathCount,
            illustrativePathSteps);
    }

    public static MultiverseSimulationResult SimulateFromParameters(
        string assetA,
        string assetB,
        MultiverseEstimatedParameters parameters,
        DateTime generatedAtUtc,
        long seed,
        FuturesMultiverseOptions options)
        => SimulateCore(assetA, assetB, parameters, generatedAtUtc, seed, options, collector: null);

    /// <summary>
    /// Deterministically rebuilds the illustrative multi-step GBM trajectories for a recorded
    /// simulation execution. The PRNG stream is derived exclusively from <paramref name="seed"/>,
    /// so the samples never interfere with the terminal universes and always reproduce the exact
    /// series generated alongside the official probabilities. Volatility and correlation follow
    /// the same correlated GBM increments used by the terminal model.
    /// </summary>
    public static MultiverseIllustrativePath[] GenerateIllustrativePaths(
        long seed,
        double driftA,
        double driftB,
        double volatilityA,
        double volatilityB,
        double correlation,
        int horizonMinutes,
        int candleIntervalMinutes,
        int pathCount,
        int pathSteps)
    {
        if (pathCount <= 0 || pathSteps <= 0)
            return [];

        // Same bounds enforced by SimulateFromParametersWithDiagnostics for its diagnostic sample.
        pathCount = Math.Clamp(pathCount, 0, 32);
        pathSteps = Math.Clamp(pathSteps, 2, 60);

        // Separate derived PRNG stream so multi-step visual paths never interfere with terminal universes.
        var pathSeed = unchecked((ulong)seed) ^ 0x517CC1B727220A95UL;
        var rng = new Xoshiro256StarStar(pathSeed);

        var stepsT = (double)horizonMinutes / Math.Max(1, candleIntervalMinutes);
        var dt = stepsT / pathSteps;
        var sqrtDt = Math.Sqrt(dt);

        var driftStepA = (driftA - 0.5 * volatilityA * volatilityA) * dt;
        var driftStepB = (driftB - 0.5 * volatilityB * volatilityB) * dt;
        var volStepA = Math.Max(0.0, volatilityA) * sqrtDt;
        var volStepB = Math.Max(0.0, volatilityB) * sqrtDt;

        var rho = double.IsFinite(correlation)
            ? Math.Clamp(correlation, -1.0, 1.0)
            : 0.0;
        var corrOrthogonal = Math.Sqrt(Math.Max(0.0, 1.0 - rho * rho));

        var paths = new MultiverseIllustrativePath[pathCount];
        for (var p = 0; p < pathCount; p++)
        {
            var seriesA = new double[pathSteps + 1];
            var seriesB = new double[pathSteps + 1];
            double cumA = 0.0, cumB = 0.0;

            for (var s = 1; s <= pathSteps; s++)
            {
                var (x, y) = rng.NextStandardNormalPair();
                var zA = x;
                var zB = rho * x + corrOrthogonal * y;

                cumA = Math.Clamp(cumA + driftStepA + volStepA * zA, -700.0, 700.0);
                cumB = Math.Clamp(cumB + driftStepB + volStepB * zB, -700.0, 700.0);

                seriesA[s] = (Math.Exp(cumA) - 1.0) * 100.0;
                seriesB[s] = (Math.Exp(cumB) - 1.0) * 100.0;
            }

            paths[p] = new MultiverseIllustrativePath(p, seriesA, seriesB);
        }

        return paths;
    }

    public static MultiverseDiagnosticSimulationResult SimulateFromParametersWithDiagnostics(
        string assetA,
        string assetB,
        MultiverseEstimatedParameters parameters,
        DateTime generatedAtUtc,
        long seed,
        FuturesMultiverseOptions options,
        int histogramBinCount = 24,
        int illustrativePathCount = 12,
        int illustrativePathSteps = 18)
    {
        ArgumentNullException.ThrowIfNull(parameters);
        ArgumentNullException.ThrowIfNull(options);

        var totalUniverses = options.ClampedTotalUniverses;
        var collector = new SimulationDiagnosticsCollector(
            totalUniverses,
            Math.Clamp(histogramBinCount, 8, 48),
            Math.Clamp(illustrativePathCount, 0, 32),
            Math.Clamp(illustrativePathSteps, 2, 60));

        var result = SimulateCore(assetA, assetB, parameters, generatedAtUtc, seed, options, collector);
        return collector.BuildDiagnosticResult(result, parameters, seed, options);
    }

    private static MultiverseSimulationResult SimulateCore(
        string assetA,
        string assetB,
        MultiverseEstimatedParameters parameters,
        DateTime generatedAtUtc,
        long seed,
        FuturesMultiverseOptions options,
        SimulationDiagnosticsCollector? collector)
    {
        ArgumentNullException.ThrowIfNull(parameters);
        ArgumentNullException.ThrowIfNull(options);

        var normalizedGeneratedUtc = NormalizeUtc(generatedAtUtc);
        var horizonMinutes = options.ClampedHorizonMinutes;
        var windowMinutes = options.ClampedHistoricalWindowMinutes;
        var intervalMinutes = options.ClampedCandleIntervalMinutes;
        var totalUniverses = options.ClampedTotalUniverses;
        var minMargin = options.ClampedMinimumAdvantagePercentagePoints;
        var minMarginDouble = (double)minMargin;

        var stepsT = (double)horizonMinutes / intervalMinutes;
        var sqrtT = Math.Sqrt(stepsT);

        // Equivalent to (drift - 0.5 * sigma^2) * T because drift = m + 0.5 * sigma^2.
        var driftTermA = (parameters.DriftA - 0.5 * parameters.VolatilityA * parameters.VolatilityA) * stepsT;
        var driftTermB = (parameters.DriftB - 0.5 * parameters.VolatilityB * parameters.VolatilityB) * stepsT;
        var volTermA = Math.Max(0.0, parameters.VolatilityA) * sqrtT;
        var volTermB = Math.Max(0.0, parameters.VolatilityB) * sqrtT;

        var rho = double.IsFinite(parameters.Correlation)
            ? Math.Clamp(parameters.Correlation, -1.0, 1.0)
            : 0.0;
        var corrOrthogonal = Math.Sqrt(Math.Max(0.0, 1.0 - rho * rho));

        var rng = new Xoshiro256StarStar(unchecked((ulong)seed));
        var winsA = 0;
        var winsB = 0;
        var draws = 0;
        var sumReturnA = 0.0;
        var sumReturnB = 0.0;

        for (var i = 0; i < totalUniverses; i++)
        {
            var (x, y) = rng.NextStandardNormalPair();
            var zA = x;
            var zB = rho * x + corrOrthogonal * y;

            var expA = Math.Clamp(driftTermA + volTermA * zA, -700.0, 700.0);
            var expB = Math.Clamp(driftTermB + volTermB * zB, -700.0, 700.0);

            var returnAPercent = (Math.Exp(expA) - 1.0) * 100.0;
            var returnBPercent = (Math.Exp(expB) - 1.0) * 100.0;

            sumReturnA += returnAPercent;
            sumReturnB += returnBPercent;

            var outcome = ClassifyUniverseOutcome(returnAPercent, returnBPercent, minMarginDouble);
            switch (outcome)
            {
                case MultiverseOutcome.AssetA:
                    winsA++;
                    break;
                case MultiverseOutcome.AssetB:
                    winsB++;
                    break;
                default:
                    draws++;
                    break;
            }

            collector?.Record(i, returnAPercent, returnBPercent, outcome, winsA, winsB, draws);
        }

        var probA = (double)winsA / totalUniverses;
        var probB = (double)winsB / totalUniverses;
        var probDraw = (double)draws / totalUniverses;
        var favoriteGap = options.ClampedFavoriteMinProbabilityGap;

        string? favorite = null;
        if (winsA > winsB && winsA > draws && (probA - probB) >= favoriteGap)
            favorite = assetA;
        else if (winsB > winsA && winsB > draws && (probB - probA) >= favoriteGap)
            favorite = assetB;

        return new MultiverseSimulationResult(
            IsAvailable: true,
            UnavailableReason: null,
            AssetA: assetA,
            AssetB: assetB,
            Model: options.NormalizedModelName,
            ModelVersion: options.NormalizedModelVersion,
            HorizonMinutes: horizonMinutes,
            HistoricalWindowMinutes: windowMinutes,
            CandleIntervalMinutes: intervalMinutes,
            AlignedSampleCount: parameters.AlignedReturnPairs,
            TotalUniverses: totalUniverses,
            MinimumAdvantagePercentagePoints: minMargin,
            Seed: seed,
            GeneratedAtUtc: normalizedGeneratedUtc,
            TargetAtUtc: normalizedGeneratedUtc.AddMinutes(horizonMinutes),
            ReferencePriceA: parameters.ReferencePriceA,
            ReferencePriceB: parameters.ReferencePriceB,
            MeanLogReturnA: parameters.MeanLogReturnA,
            MeanLogReturnB: parameters.MeanLogReturnB,
            DriftA: parameters.DriftA,
            DriftB: parameters.DriftB,
            VolatilityA: parameters.VolatilityA,
            VolatilityB: parameters.VolatilityB,
            HorizonVolatilityAPercent: ClampRoundDecimal(volTermA * 100.0, 4),
            HorizonVolatilityBPercent: ClampRoundDecimal(volTermB * 100.0, 4),
            Correlation: rho,
            WinsA: winsA,
            WinsB: winsB,
            Draws: draws,
            ProbabilityA: probA,
            ProbabilityB: probB,
            ProbabilityDraw: probDraw,
            ProjectedMeanReturnAPercent: ClampRoundDecimal(sumReturnA / totalUniverses, 4),
            ProjectedMeanReturnBPercent: ClampRoundDecimal(sumReturnB / totalUniverses, 4),
            Favorite: favorite,
            IsBalanced: favorite is null);
    }

    private static Dictionary<DateTime, decimal> BuildFilteredSeriesMap(
        IReadOnlyList<PriceObservation> series,
        DateTime windowStartUtc,
        DateTime asOfUtc)
    {
        var map = new Dictionary<DateTime, decimal>(series.Count);
        foreach (var point in series)
        {
            if (point.ClosePrice <= 0m)
                continue;

            var ts = NormalizeUtc(point.CloseTimeUtc);
            if (ts < windowStartUtc || ts > asOfUtc)
                continue;

            map[ts] = point.ClosePrice;
        }
        return map;
    }

    private static double ComputeMean(List<double> values)
    {
        var sum = 0.0;
        for (var i = 0; i < values.Count; i++)
            sum += values[i];
        return sum / values.Count;
    }

    private static decimal ClampRoundDecimal(double value, int decimals)
    {
        if (!double.IsFinite(value))
            return 0m;

        var clamped = Math.Clamp(value, -1_000_000.0, 1_000_000.0);
        return Math.Round((decimal)clamped, decimals, MidpointRounding.AwayFromZero);
    }

    private static DateTime NormalizeUtc(DateTime value)
        => value.Kind switch
        {
            DateTimeKind.Utc => value,
            DateTimeKind.Local => value.ToUniversalTime(),
            _ => DateTime.SpecifyKind(value, DateTimeKind.Utc)
        };

    private struct Xoshiro256StarStar
    {
        private ulong _s0, _s1, _s2, _s3;

        public Xoshiro256StarStar(ulong seed)
        {
            var x = seed == 0 ? 0x9E3779B97F4A7C15UL : seed;
            _s0 = SplitMix64(ref x);
            _s1 = SplitMix64(ref x);
            _s2 = SplitMix64(ref x);
            _s3 = SplitMix64(ref x);
        }

        public (double X, double Y) NextStandardNormalPair()
        {
            const double invScale = 1.0 / (1UL << 53);
            var u1 = ((NextUInt64() >> 11) + 0.5) * invScale;
            var u2 = ((NextUInt64() >> 11) + 0.5) * invScale;
            var r = Math.Sqrt(-2.0 * Math.Log(u1));
            var theta = 2.0 * Math.PI * u2;
            return (r * Math.Cos(theta), r * Math.Sin(theta));
        }

        private ulong NextUInt64()
        {
            var result = RotateLeft(_s1 * 5UL, 7) * 9UL;
            var t = _s1 << 17;

            _s2 ^= _s0;
            _s3 ^= _s1;
            _s1 ^= _s2;
            _s0 ^= _s3;

            _s2 ^= t;
            _s3 = RotateLeft(_s3, 45);
            return result;
        }

        private static ulong RotateLeft(ulong x, int k) => (x << k) | (x >> (64 - k));

        private static ulong SplitMix64(ref ulong state)
        {
            state += 0x9E3779B97F4A7C15UL;
            var z = state;
            z = (z ^ (z >> 30)) * 0xBF58476D1CE4E5B9UL;
            z = (z ^ (z >> 27)) * 0x94D049BB133111EBUL;
            return z ^ (z >> 31);
        }
    }

    private sealed class SimulationDiagnosticsCollector
    {
        private readonly double[] _returnsA;
        private readonly double[] _returnsB;
        private readonly double[] _spreads;
        private readonly MultiverseOutcome[] _outcomes;
        private readonly int _totalUniverses;
        private readonly int _histogramBinCount;
        private readonly int _illustrativePathCount;
        private readonly int _illustrativePathSteps;
        private readonly MultiverseRevealCheckpoint[] _checkpoints = new MultiverseRevealCheckpoint[101];
        private int _nextCheckpointStep = 1;

        public SimulationDiagnosticsCollector(
            int totalUniverses,
            int histogramBinCount,
            int illustrativePathCount,
            int illustrativePathSteps)
        {
            _totalUniverses = totalUniverses;
            _histogramBinCount = histogramBinCount;
            _illustrativePathCount = illustrativePathCount;
            _illustrativePathSteps = illustrativePathSteps;
            _returnsA = new double[totalUniverses];
            _returnsB = new double[totalUniverses];
            _spreads = new double[totalUniverses];
            _outcomes = new MultiverseOutcome[totalUniverses];
            _checkpoints[0] = new MultiverseRevealCheckpoint(0, 0, 0, 0, 0);
        }

        public void Record(
            int index,
            double returnAPercent,
            double returnBPercent,
            MultiverseOutcome outcome,
            int winsA,
            int winsB,
            int draws)
        {
            _returnsA[index] = returnAPercent;
            _returnsB[index] = returnBPercent;
            _spreads[index] = returnAPercent - returnBPercent;
            _outcomes[index] = outcome;

            var revealedCount = index + 1;
            while (_nextCheckpointStep <= 100 && revealedCount >= CheckpointThreshold(_nextCheckpointStep, _totalUniverses))
            {
                _checkpoints[_nextCheckpointStep] = new MultiverseRevealCheckpoint(
                    _nextCheckpointStep,
                    revealedCount,
                    winsA,
                    winsB,
                    draws);
                _nextCheckpointStep++;
            }
        }

        public MultiverseDiagnosticSimulationResult BuildDiagnosticResult(
            MultiverseSimulationResult result,
            MultiverseEstimatedParameters parameters,
            long seed,
            FuturesMultiverseOptions options)
        {
            var distA = SummarizeDistribution(_returnsA);
            var distB = SummarizeDistribution(_returnsB);
            var distSpread = SummarizeDistribution(_spreads);
            var empiricalCorrelation = ComputePearsonCorrelation(_returnsA, _returnsB);
            var returnHist = BuildReturnHistogram(_returnsA, _returnsB, _histogramBinCount);
            var spreadHist = BuildSpreadHistogram(_spreads, _outcomes, (double)options.ClampedMinimumAdvantagePercentagePoints, _histogramBinCount);
            var paths = BuildIllustrativePaths(parameters, seed, options, _illustrativePathCount, _illustrativePathSteps);

            return new MultiverseDiagnosticSimulationResult(
                Result: result,
                DistributionA: distA,
                DistributionB: distB,
                SpreadDistribution: distSpread,
                EmpiricalSimulatedCorrelation: empiricalCorrelation,
                ReturnHistogram: returnHist,
                SpreadHistogram: spreadHist,
                RevealCheckpoints: _checkpoints,
                IllustrativePaths: paths,
                IllustrativePathSteps: _illustrativePathSteps);
        }

        private static int CheckpointThreshold(int step, int totalUniverses)
            => Math.Clamp((int)Math.Ceiling((double)step * totalUniverses / 100.0), 0, totalUniverses);

        private static MultiverseDistributionSummary SummarizeDistribution(double[] values)
        {
            if (values.Length == 0)
                return MultiverseDistributionSummary.Empty;

            var sorted = (double[])values.Clone();
            Array.Sort(sorted);

            var mean = 0.0;
            for (var i = 0; i < sorted.Length; i++)
                mean += sorted[i];
            mean /= sorted.Length;

            var sumSq = 0.0;
            for (var i = 0; i < sorted.Length; i++)
            {
                var diff = sorted[i] - mean;
                sumSq += diff * diff;
            }

            var stdDev = sorted.Length > 1 ? Math.Sqrt(Math.Max(0.0, sumSq / (sorted.Length - 1))) : 0.0;

            return new MultiverseDistributionSummary(
                MeanPercent: mean,
                StdDevPercent: stdDev,
                MinPercent: sorted[0],
                P05Percent: Quantile(sorted, 0.05),
                P50Percent: Quantile(sorted, 0.50),
                P95Percent: Quantile(sorted, 0.95),
                MaxPercent: sorted[^1]);
        }

        private static double Quantile(double[] sorted, double q)
        {
            if (sorted.Length == 0)
                return 0.0;
            if (sorted.Length == 1)
                return sorted[0];

            var pos = q * (sorted.Length - 1);
            var lo = (int)Math.Floor(pos);
            var hi = (int)Math.Ceiling(pos);
            if (lo == hi)
                return sorted[lo];

            var frac = pos - lo;
            return sorted[lo] * (1.0 - frac) + sorted[hi] * frac;
        }

        private static double ComputePearsonCorrelation(double[] valuesA, double[] valuesB)
        {
            if (valuesA.Length < 2 || valuesA.Length != valuesB.Length)
                return 0.0;

            var meanA = 0.0;
            var meanB = 0.0;
            for (var i = 0; i < valuesA.Length; i++)
            {
                meanA += valuesA[i];
                meanB += valuesB[i];
            }
            meanA /= valuesA.Length;
            meanB /= valuesB.Length;

            double sumSqA = 0.0, sumSqB = 0.0, sumCross = 0.0;
            for (var i = 0; i < valuesA.Length; i++)
            {
                var da = valuesA[i] - meanA;
                var db = valuesB[i] - meanB;
                sumSqA += da * da;
                sumSqB += db * db;
                sumCross += da * db;
            }

            if (sumSqA <= VarianceZeroEpsilon || sumSqB <= VarianceZeroEpsilon)
                return 0.0;

            var denom = Math.Sqrt(sumSqA * sumSqB);
            return denom > VarianceZeroEpsilon && double.IsFinite(denom)
                ? Math.Clamp(sumCross / denom, -1.0, 1.0)
                : 0.0;
        }

        private static MultiverseHistogramBin[] BuildReturnHistogram(double[] valuesA, double[] valuesB, int binCount)
        {
            var min = double.PositiveInfinity;
            var max = double.NegativeInfinity;
            for (var i = 0; i < valuesA.Length; i++)
            {
                if (valuesA[i] < min) min = valuesA[i];
                if (valuesA[i] > max) max = valuesA[i];
                if (valuesB[i] < min) min = valuesB[i];
                if (valuesB[i] > max) max = valuesB[i];
            }

            if (!double.IsFinite(min) || !double.IsFinite(max))
                return [];

            if (max - min < 1e-6)
            {
                min -= 0.5;
                max += 0.5;
            }

            var countsA = new int[binCount];
            var countsB = new int[binCount];
            var width = (max - min) / binCount;

            for (var i = 0; i < valuesA.Length; i++)
            {
                var idxA = Math.Clamp((int)Math.Floor((valuesA[i] - min) / width), 0, binCount - 1);
                var idxB = Math.Clamp((int)Math.Floor((valuesB[i] - min) / width), 0, binCount - 1);
                countsA[idxA]++;
                countsB[idxB]++;
            }

            var bins = new MultiverseHistogramBin[binCount];
            for (var b = 0; b < binCount; b++)
            {
                var bMin = min + b * width;
                var bMax = b == binCount - 1 ? max : min + (b + 1) * width;
                bins[b] = new MultiverseHistogramBin(bMin, bMax, countsA[b], countsB[b]);
            }

            return bins;
        }

        private static MultiverseSpreadBin[] BuildSpreadHistogram(
            double[] spreads,
            MultiverseOutcome[] outcomes,
            double minMargin,
            int binCount)
        {
            var min = double.PositiveInfinity;
            var max = double.NegativeInfinity;
            for (var i = 0; i < spreads.Length; i++)
            {
                if (spreads[i] < min) min = spreads[i];
                if (spreads[i] > max) max = spreads[i];
            }

            if (!double.IsFinite(min) || !double.IsFinite(max))
                return [];

            if (max - min < 1e-6)
            {
                min -= 0.5;
                max += 0.5;
            }

            var counts = new int[binCount];
            var winsAByBin = new int[binCount];
            var winsBByBin = new int[binCount];
            var drawsByBin = new int[binCount];
            var width = (max - min) / binCount;
            for (var i = 0; i < spreads.Length; i++)
            {
                var idx = Math.Clamp((int)Math.Floor((spreads[i] - min) / width), 0, binCount - 1);
                counts[idx]++;
                switch (outcomes[i])
                {
                    case MultiverseOutcome.AssetA:
                        winsAByBin[idx]++;
                        break;
                    case MultiverseOutcome.AssetB:
                        winsBByBin[idx]++;
                        break;
                    default:
                        drawsByBin[idx]++;
                        break;
                }
            }

            var bins = new MultiverseSpreadBin[binCount];
            for (var b = 0; b < binCount; b++)
            {
                var bMin = min + b * width;
                var bMax = b == binCount - 1 ? max : min + (b + 1) * width;
                var mid = (bMin + bMax) * 0.5;
                var dominant = counts[b] == 0
                    ? ClassifyUniverseOutcome(mid, 0.0, minMargin)
                    : ResolveBinDominantOutcome(winsAByBin[b], winsBByBin[b], drawsByBin[b], mid, minMargin);
                bins[b] = new MultiverseSpreadBin(bMin, bMax, counts[b], dominant);
            }

            return bins;
        }

        private static MultiverseOutcome ResolveBinDominantOutcome(
            int winsA,
            int winsB,
            int draws,
            double binMidpoint,
            double minMargin)
        {
            if (winsA > winsB && winsA > draws)
                return MultiverseOutcome.AssetA;
            if (winsB > winsA && winsB > draws)
                return MultiverseOutcome.AssetB;
            if (draws > winsA && draws > winsB)
                return MultiverseOutcome.Draw;

            return ClassifyUniverseOutcome(binMidpoint, 0.0, minMargin);
        }

        private static MultiverseIllustrativePath[] BuildIllustrativePaths(
            MultiverseEstimatedParameters parameters,
            long seed,
            FuturesMultiverseOptions options,
            int pathCount,
            int pathSteps)
            => FuturesMultiverseSimulator.GenerateIllustrativePaths(
                seed,
                parameters.DriftA,
                parameters.DriftB,
                parameters.VolatilityA,
                parameters.VolatilityB,
                parameters.Correlation,
                options.ClampedHorizonMinutes,
                options.ClampedCandleIntervalMinutes,
                pathCount,
                pathSteps);
    }
}
