using System.Text.Json;
using DTOs;

namespace BLL.FuturesMultiverse;

/// <summary>
/// Builds and round-trips the aggregated chart payload of one Futures Multiverse simulation
/// execution. The payload carries only aggregates (histogram bins, distribution summaries and
/// the effective draw margin) so the 10.000 individual universe results are never transported
/// or persisted. Illustrative GBM trajectories are rebuilt deterministically from the persisted
/// seed and parameters via <see cref="FuturesMultiverseSimulator.GenerateIllustrativePaths"/>.
/// </summary>
public static class FuturesMultiverseChartPayload
{
    public const int DefaultHistogramBinCount = 24;
    public const int DefaultIllustrativePathCount = 12;
    public const int DefaultIllustrativePathSteps = 18;

    private const int AggregateDecimals = 6;

    private static readonly JsonSerializerOptions SerializerOptions = new()
    {
        PropertyNamingPolicy = JsonNamingPolicy.CamelCase,
        PropertyNameCaseInsensitive = true,
        WriteIndented = false
    };

    /// <summary>
    /// Maps the diagnostics of one simulation execution to its aggregated chart payload.
    /// <paramref name="includeIllustrativePaths"/> is only used in-memory (DEV sandbox);
    /// persistence keeps the aggregates and rebuilds trajectories deterministically.
    /// </summary>
    public static FuturesMultiverseChartsDto FromDiagnostic(
        MultiverseDiagnosticSimulationResult diagnostic,
        bool includeIllustrativePaths = true)
    {
        ArgumentNullException.ThrowIfNull(diagnostic);

        var result = diagnostic.Result;
        var charts = new FuturesMultiverseChartsDto
        {
            GeneratedAtUtc = result.IsAvailable ? result.GeneratedAtUtc : null,
            TotalUniverses = result.TotalUniverses,
            HistogramBinCount = diagnostic.ReturnHistogram.Count > 0
                ? diagnostic.ReturnHistogram.Count
                : DefaultHistogramBinCount,
            MinimumAdvantagePercentagePoints = result.MinimumAdvantagePercentagePoints,
            ReturnHistogram = diagnostic.ReturnHistogram
                .Select(b => new FuturesMultiverseChartBinDto
                {
                    MinPercent = Round(b.MinPercent),
                    MaxPercent = Round(b.MaxPercent),
                    CountA = b.CountA,
                    CountB = b.CountB
                })
                .ToList(),
            SpreadHistogram = diagnostic.SpreadHistogram
                .Select(b => new FuturesMultiverseChartSpreadBinDto
                {
                    MinPercentagePoints = Round(b.MinPercentagePoints),
                    MaxPercentagePoints = Round(b.MaxPercentagePoints),
                    Count = b.Count,
                    DominantOutcome = FuturesMultiverseEvaluator.ToOutcomeCode(b.DominantOutcome)
                })
                .ToList(),
            DistributionA = ToSummary(diagnostic.DistributionA),
            DistributionB = ToSummary(diagnostic.DistributionB),
            SpreadDistribution = ToSummary(diagnostic.SpreadDistribution),
            IllustrativePathCount = diagnostic.IllustrativePaths.Count,
            IllustrativePathSteps = diagnostic.IllustrativePathSteps,
            IllustrativePaths = includeIllustrativePaths ? ToPaths(diagnostic.IllustrativePaths) : []
        };

        return charts;
    }

    /// <summary>
    /// Deterministically rebuilds the illustrative GBM trajectories of the recorded execution
    /// from its seed and estimated parameters, matching the series generated at simulation time.
    /// </summary>
    public static void RestoreIllustrativePaths(
        FuturesMultiverseChartsDto charts,
        long simulationSeed,
        double driftA,
        double driftB,
        double volatilityA,
        double volatilityB,
        double correlation,
        int horizonMinutes,
        int candleIntervalMinutes)
    {
        ArgumentNullException.ThrowIfNull(charts);

        charts.IllustrativePaths = ToPaths(FuturesMultiverseSimulator.GenerateIllustrativePaths(
            simulationSeed,
            driftA,
            driftB,
            volatilityA,
            volatilityB,
            correlation,
            horizonMinutes,
            candleIntervalMinutes,
            charts.IllustrativePathCount,
            charts.IllustrativePathSteps));
    }

    public static string Serialize(FuturesMultiverseChartsDto charts)
    {
        ArgumentNullException.ThrowIfNull(charts);
        return JsonSerializer.Serialize(charts, SerializerOptions);
    }

    public static FuturesMultiverseChartsDto? Deserialize(string? payload)
    {
        if (string.IsNullOrWhiteSpace(payload))
            return null;

        try
        {
            return JsonSerializer.Deserialize<FuturesMultiverseChartsDto>(payload, SerializerOptions);
        }
        catch (JsonException)
        {
            return null;
        }
    }

    /// <summary>
    /// Guards mathematical consistency between the aggregated charts and the official
    /// universe counts of their execution: every histogram must account for exactly
    /// <paramref name="expectedTotalUniverses"/> results and quantiles must be ordered.
    /// Inconsistent payloads are treated as unavailable instead of being rendered.
    /// </summary>
    public static bool IsValidForForecast(FuturesMultiverseChartsDto? charts, int expectedTotalUniverses)
    {
        if (charts is null || expectedTotalUniverses <= 0 || charts.TotalUniverses != expectedTotalUniverses)
            return false;

        if (charts.ReturnHistogram is not { Count: > 0 } || charts.SpreadHistogram is not { Count: > 0 })
            return false;

        if (!IsValidSummary(charts.DistributionA)
            || !IsValidSummary(charts.DistributionB)
            || !IsValidSummary(charts.SpreadDistribution))
        {
            return false;
        }

        if (charts.IllustrativePathCount < 0 || charts.IllustrativePathCount > 32)
            return false;

        if (charts.IllustrativePathCount > 0 && (charts.IllustrativePathSteps < 2 || charts.IllustrativePathSteps > 60))
            return false;

        long sumReturnA = 0;
        long sumReturnB = 0;
        foreach (var bin in charts.ReturnHistogram)
        {
            if (bin is null
                || !double.IsFinite(bin.MinPercent)
                || !double.IsFinite(bin.MaxPercent)
                || bin.MinPercent > bin.MaxPercent
                || bin.CountA < 0
                || bin.CountB < 0)
            {
                return false;
            }

            sumReturnA += bin.CountA;
            sumReturnB += bin.CountB;
        }

        if (sumReturnA != expectedTotalUniverses || sumReturnB != expectedTotalUniverses)
            return false;

        long sumSpread = 0;
        foreach (var bin in charts.SpreadHistogram)
        {
            if (bin is null
                || !double.IsFinite(bin.MinPercentagePoints)
                || !double.IsFinite(bin.MaxPercentagePoints)
                || bin.MinPercentagePoints > bin.MaxPercentagePoints
                || bin.Count < 0
                || !IsValidOutcomeToken(bin.DominantOutcome))
            {
                return false;
            }

            sumSpread += bin.Count;
        }

        if (sumSpread != expectedTotalUniverses)
            return false;

        if (charts.IllustrativePaths is { Count: > 0 })
        {
            var expectedLength = charts.IllustrativePathSteps + 1;
            foreach (var path in charts.IllustrativePaths)
            {
                if (path is null
                    || path.ReturnPercentSeriesA is null
                    || path.ReturnPercentSeriesB is null
                    || path.ReturnPercentSeriesA.Count != expectedLength
                    || path.ReturnPercentSeriesB.Count != expectedLength
                    || Math.Abs(path.ReturnPercentSeriesA[0]) > 1e-4
                    || Math.Abs(path.ReturnPercentSeriesB[0]) > 1e-4)
                {
                    return false;
                }

                for (var i = 0; i < expectedLength; i++)
                {
                    if (!double.IsFinite(path.ReturnPercentSeriesA[i])
                        || !double.IsFinite(path.ReturnPercentSeriesB[i]))
                    {
                        return false;
                    }
                }
            }
        }

        return true;
    }

    private static List<FuturesMultiverseChartPathDto> ToPaths(IReadOnlyList<MultiverseIllustrativePath> paths)
        => paths
            .Select(p => new FuturesMultiverseChartPathDto
            {
                PathIndex = p.PathIndex,
                ReturnPercentSeriesA = p.ReturnPercentSeriesA.Select(Round).ToList(),
                ReturnPercentSeriesB = p.ReturnPercentSeriesB.Select(Round).ToList()
            })
            .ToList();

    private static bool IsValidSummary(FuturesMultiverseChartSummaryDto? summary)
    {
        if (summary is null)
            return false;

        if (!double.IsFinite(summary.MeanPercent)
            || !double.IsFinite(summary.StdDevPercent)
            || !double.IsFinite(summary.MinPercent)
            || !double.IsFinite(summary.P05Percent)
            || !double.IsFinite(summary.P50Percent)
            || !double.IsFinite(summary.P95Percent)
            || !double.IsFinite(summary.MaxPercent)
            || summary.StdDevPercent < -1e-4)
        {
            return false;
        }

        const double tolerance = 1e-4;
        return summary.MinPercent <= summary.P05Percent + tolerance
            && summary.P05Percent <= summary.P50Percent + tolerance
            && summary.P50Percent <= summary.P95Percent + tolerance
            && summary.P95Percent <= summary.MaxPercent + tolerance;
    }

    private static bool IsValidOutcomeToken(string? token)
        => string.Equals(token, "asset_a", StringComparison.Ordinal)
           || string.Equals(token, "asset_b", StringComparison.Ordinal)
           || string.Equals(token, "draw", StringComparison.Ordinal);

    private static FuturesMultiverseChartSummaryDto ToSummary(MultiverseDistributionSummary summary)
        => new()
        {
            MeanPercent = Round(summary.MeanPercent),
            StdDevPercent = Round(summary.StdDevPercent),
            MinPercent = Round(summary.MinPercent),
            P05Percent = Round(summary.P05Percent),
            P50Percent = Round(summary.P50Percent),
            P95Percent = Round(summary.P95Percent),
            MaxPercent = Round(summary.MaxPercent)
        };

    private static double Round(double value)
        => double.IsFinite(value) ? Math.Round(value, AggregateDecimals, MidpointRounding.AwayFromZero) : 0.0;
}
