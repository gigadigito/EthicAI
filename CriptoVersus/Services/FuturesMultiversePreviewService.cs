using System.Diagnostics;
using BLL.FuturesMultiverse;
using DTOs;

namespace CriptoVersus.Web.Services;

public enum MultiversePreviewMode
{
    ManualParameters = 0,
    SyntheticCandles = 1
}

public sealed record MultiversePreviewParameters
{
    public string AssetAName { get; init; } = "Sky";
    public string AssetASymbol { get; init; } = "SKY";
    public string AssetBName { get; init; } = "Qtum";
    public string AssetBSymbol { get; init; } = "QTUM";
    public decimal InitialPriceA { get; init; } = 100m;
    public decimal InitialPriceB { get; init; } = 25m;

    /// <summary>Expected mean 1-minute log return m for Asset A, expressed in %/min.</summary>
    public double MeanLogReturnPerMinuteAPercent { get; init; }

    /// <summary>Expected mean 1-minute log return m for Asset B, expressed in %/min.</summary>
    public double MeanLogReturnPerMinuteBPercent { get; init; }

    /// <summary>Estimated 1-minute log-return volatility sigma for Asset A, expressed in %/min.</summary>
    public double VolatilityPerMinuteAPercent { get; init; } = 0.25;

    /// <summary>Estimated 1-minute log-return volatility sigma for Asset B, expressed in %/min.</summary>
    public double VolatilityPerMinuteBPercent { get; init; } = 0.25;

    /// <summary>Pearson correlation rho in [-1, +1] between Asset A and Asset B log returns.</summary>
    public double Correlation { get; init; } = 0.25;

    public int TotalUniverses { get; init; } = 10_000;
    public int HorizonMinutes { get; init; } = 90;
    public decimal MinimumAdvantagePercentagePoints { get; init; } = 0.2m;
    public int HistoricalWindowMinutes { get; init; } = 1440;
    public int? SyntheticCandleCountOverride { get; init; }
    public long Seed { get; init; } = 20261201L;
    public MultiversePreviewMode Mode { get; init; } = MultiversePreviewMode.ManualParameters;
}

public sealed record MultiversePreviewPreset(
    string Key,
    string Label,
    string Description,
    MultiversePreviewParameters Parameters);

public sealed record MultiversePreviewRunResult(
    MultiversePreviewParameters AppliedParameters,
    MultiverseDiagnosticSimulationResult Diagnostic,
    FuturesMultiverseDto ForecastDto,
    double ElapsedMilliseconds,
    bool DeterminismVerified,
    double DeterminismCheckElapsedMilliseconds,
    bool UniverseSumValid,
    bool ProbabilitySumValid,
    double ProbabilitySum,
    IReadOnlyList<PriceObservation> SyntheticSeriesA,
    IReadOnlyList<PriceObservation> SyntheticSeriesB);

/// <summary>
/// Standalone Development sandbox service that runs the production C# <see cref="FuturesMultiverseSimulator"/>
/// locally without API, Worker, PostgreSQL, SignalR, or external network access.
/// </summary>
public sealed class FuturesMultiversePreviewService
{
    public static readonly DateTime DefaultReferenceAsOfUtc = new(2026, 12, 01, 12, 00, 00, DateTimeKind.Utc);

    public IReadOnlyList<MultiversePreviewPreset> Presets { get; } = BuildPresetCatalog();

    public MultiversePreviewPreset GetPresetOrDefault(string? key)
    {
        if (!string.IsNullOrWhiteSpace(key))
        {
            var found = Presets.FirstOrDefault(p => string.Equals(p.Key, key.Trim(), StringComparison.OrdinalIgnoreCase));
            if (found is not null)
                return found;
        }

        return Presets[0];
    }

    public MultiversePreviewRunResult RunSimulation(MultiversePreviewParameters input, DateTime? fixedAsOfUtc = null)
    {
        ArgumentNullException.ThrowIfNull(input);

        var normalized = NormalizeParameters(input);
        var asOfUtc = fixedAsOfUtc.HasValue
            ? DateTime.SpecifyKind(fixedAsOfUtc.Value, DateTimeKind.Utc)
            : DefaultReferenceAsOfUtc;

        var simOptions = new FuturesMultiverseOptions
        {
            TotalUniverses = normalized.TotalUniverses,
            HorizonMinutes = normalized.HorizonMinutes,
            MinimumAdvantagePercentagePoints = normalized.MinimumAdvantagePercentagePoints,
            HistoricalWindowMinutes = normalized.HistoricalWindowMinutes,
            CandleIntervalMinutes = 1
        };

        var symbolA = normalized.AssetASymbol;
        var symbolB = normalized.AssetBSymbol;

        PriceObservation[] seriesA = [];
        PriceObservation[] seriesB = [];
        MultiverseEstimatedParameters? manualParameters = null;

        var sw = Stopwatch.StartNew();
        MultiverseDiagnosticSimulationResult diagnostic;

        if (normalized.Mode == MultiversePreviewMode.SyntheticCandles)
        {
            var candleCount = normalized.SyntheticCandleCountOverride
                ?? Math.Max(2, simOptions.ClampedHistoricalWindowMinutes);

            (seriesA, seriesB) = GenerateSyntheticCandlePair(normalized, candleCount, asOfUtc);
            var request = new MultiverseSimulationRequest(
                AssetA: symbolA,
                AssetB: symbolB,
                SeriesA: seriesA,
                SeriesB: seriesB,
                AsOfUtc: asOfUtc,
                Seed: normalized.Seed,
                Options: simOptions);

            diagnostic = FuturesMultiverseSimulator.SimulateWithDiagnostics(request);
            sw.Stop();

            var verifySw = Stopwatch.StartNew();
            var baseline = FuturesMultiverseSimulator.Simulate(request);
            verifySw.Stop();

            return BuildRunResult(normalized, diagnostic, baseline, sw.Elapsed.TotalMilliseconds, verifySw.Elapsed.TotalMilliseconds, seriesA, seriesB);
        }
        else
        {
            manualParameters = BuildManualParameters(normalized, asOfUtc, simOptions);
            diagnostic = FuturesMultiverseSimulator.SimulateFromParametersWithDiagnostics(
                symbolA,
                symbolB,
                manualParameters,
                asOfUtc,
                normalized.Seed,
                simOptions);
            sw.Stop();

            var verifySw = Stopwatch.StartNew();
            var baseline = FuturesMultiverseSimulator.SimulateFromParameters(
                symbolA,
                symbolB,
                manualParameters,
                asOfUtc,
                normalized.Seed,
                simOptions);
            verifySw.Stop();

            return BuildRunResult(normalized, diagnostic, baseline, sw.Elapsed.TotalMilliseconds, verifySw.Elapsed.TotalMilliseconds, seriesA, seriesB);
        }
    }

    public static (PriceObservation[] SeriesA, PriceObservation[] SeriesB) GenerateSyntheticCandlePair(
        MultiversePreviewParameters parameters,
        int candleCount,
        DateTime asOfUtc)
    {
        if (candleCount <= 0)
            return ([], []);

        var utcEnd = DateTime.SpecifyKind(asOfUtc, DateTimeKind.Utc);
        var returnCount = Math.Max(0, candleCount - 1);
        var meanA = parameters.MeanLogReturnPerMinuteAPercent / 100.0;
        var meanB = parameters.MeanLogReturnPerMinuteBPercent / 100.0;
        var sigmaA = Math.Max(0.0, parameters.VolatilityPerMinuteAPercent / 100.0);
        var sigmaB = Math.Max(0.0, parameters.VolatilityPerMinuteBPercent / 100.0);
        var rho = Math.Clamp(parameters.Correlation, -1.0, 1.0);

        var returnsA = new double[returnCount];
        var returnsB = new double[returnCount];

        if (returnCount > 0)
        {
            var seedState = unchecked((ulong)parameters.Seed) ^ 0xA24BAED4963EE407UL;
            var epsA = new double[returnCount];
            var epsB = new double[returnCount];

            for (var i = 0; i < returnCount; i++)
            {
                var (x, y) = NextStandardNormal(ref seedState);
                epsA[i] = x;
                epsB[i] = y;
            }

            if (returnCount >= 4)
            {
                NormalizeZeroMeanUnitStdDev(epsA);
                OrthogonalizeAgainst(epsB, epsA);
            }

            var corrOrth = Math.Sqrt(Math.Max(0.0, 1.0 - rho * rho));
            for (var i = 0; i < returnCount; i++)
            {
                returnsA[i] = meanA + sigmaA * epsA[i];
                returnsB[i] = meanB + sigmaB * (rho * epsA[i] + corrOrth * epsB[i]);
            }
        }

        var seriesA = ReconstructPriceSeries(parameters.InitialPriceA, returnsA, utcEnd);
        var seriesB = ReconstructPriceSeries(parameters.InitialPriceB, returnsB, utcEnd);
        return (seriesA, seriesB);
    }

    private static MultiversePreviewRunResult BuildRunResult(
        MultiversePreviewParameters parameters,
        MultiverseDiagnosticSimulationResult diagnostic,
        MultiverseSimulationResult baselineCheck,
        double elapsedMs,
        double determinismCheckMs,
        PriceObservation[] seriesA,
        PriceObservation[] seriesB)
    {
        var r = diagnostic.Result;
        var dto = MapToDto(diagnostic);

        var determinismVerified = r.IsAvailable == baselineCheck.IsAvailable
            && r.UnavailableReason == baselineCheck.UnavailableReason
            && r.WinsA == baselineCheck.WinsA
            && r.WinsB == baselineCheck.WinsB
            && r.Draws == baselineCheck.Draws
            && BitConverter.DoubleToInt64Bits(r.ProbabilityA) == BitConverter.DoubleToInt64Bits(baselineCheck.ProbabilityA)
            && BitConverter.DoubleToInt64Bits(r.ProbabilityB) == BitConverter.DoubleToInt64Bits(baselineCheck.ProbabilityB)
            && BitConverter.DoubleToInt64Bits(r.ProbabilityDraw) == BitConverter.DoubleToInt64Bits(baselineCheck.ProbabilityDraw)
            && BitConverter.DoubleToInt64Bits(r.Correlation) == BitConverter.DoubleToInt64Bits(baselineCheck.Correlation)
            && r.ProjectedMeanReturnAPercent == baselineCheck.ProjectedMeanReturnAPercent
            && r.ProjectedMeanReturnBPercent == baselineCheck.ProjectedMeanReturnBPercent;

        var universeSumValid = !r.IsAvailable || (r.WinsA + r.WinsB + r.Draws == r.TotalUniverses);
        var probSum = r.ProbabilityA + r.ProbabilityB + r.ProbabilityDraw;
        var probabilitySumValid = !r.IsAvailable || Math.Abs(probSum - 1.0) < 1e-9;

        return new MultiversePreviewRunResult(
            AppliedParameters: parameters,
            Diagnostic: diagnostic,
            ForecastDto: dto,
            ElapsedMilliseconds: elapsedMs,
            DeterminismVerified: determinismVerified,
            DeterminismCheckElapsedMilliseconds: determinismCheckMs,
            UniverseSumValid: universeSumValid,
            ProbabilitySumValid: probabilitySumValid,
            ProbabilitySum: probSum,
            SyntheticSeriesA: seriesA,
            SyntheticSeriesB: seriesB);
    }

    private static MultiverseEstimatedParameters BuildManualParameters(
        MultiversePreviewParameters p,
        DateTime asOfUtc,
        FuturesMultiverseOptions simOptions)
    {
        var meanA = p.MeanLogReturnPerMinuteAPercent / 100.0;
        var meanB = p.MeanLogReturnPerMinuteBPercent / 100.0;
        var volA = Math.Max(0.0, p.VolatilityPerMinuteAPercent / 100.0);
        var volB = Math.Max(0.0, p.VolatilityPerMinuteBPercent / 100.0);
        var rho = (volA <= 1e-12 || volB <= 1e-12) ? 0.0 : Math.Clamp(p.Correlation, -1.0, 1.0);

        return new MultiverseEstimatedParameters(
            ReferencePriceA: p.InitialPriceA,
            ReferencePriceB: p.InitialPriceB,
            ReferenceTimeUtc: asOfUtc,
            AlignedReturnPairs: Math.Max(simOptions.ClampedMinimumAlignedReturnPairs, simOptions.ClampedHistoricalWindowMinutes - 1),
            MeanLogReturnA: meanA,
            MeanLogReturnB: meanB,
            DriftA: meanA + 0.5 * volA * volA,
            DriftB: meanB + 0.5 * volB * volB,
            VolatilityA: volA,
            VolatilityB: volB,
            Correlation: rho);
    }

    private static FuturesMultiverseDto MapToDto(MultiverseDiagnosticSimulationResult diagnostic)
    {
        var r = diagnostic.Result;
        return new FuturesMultiverseDto
        {
            ForecastId = null,
            MatchId = 0,
            MatchStatus = "DevSandbox",
            IsFinished = false,
            Available = r.IsAvailable,
            UnavailableReason = r.UnavailableReason,
            SourceType = "live",
            IsBacktest = false,
            AssetA = r.AssetA,
            AssetB = r.AssetB,
            Model = r.Model,
            ModelVersion = r.ModelVersion,
            HorizonMinutes = r.HorizonMinutes,
            HistoricalWindowMinutes = r.HistoricalWindowMinutes,
            CandleIntervalMinutes = r.CandleIntervalMinutes,
            AlignedSampleCount = r.AlignedSampleCount,
            TotalUniverses = r.TotalUniverses,
            MinimumAdvantagePercentagePoints = r.MinimumAdvantagePercentagePoints,
            WinsA = r.WinsA,
            WinsB = r.WinsB,
            Draws = r.Draws,
            ProbabilityA = r.ProbabilityA,
            ProbabilityB = r.ProbabilityB,
            ProbabilityDraw = r.ProbabilityDraw,
            Favorite = r.Favorite,
            IsBalanced = r.IsBalanced,
            ReferencePriceA = r.ReferencePriceA,
            ReferencePriceB = r.ReferencePriceB,
            ProjectedMeanReturnAPercent = r.ProjectedMeanReturnAPercent,
            ProjectedMeanReturnBPercent = r.ProjectedMeanReturnBPercent,
            VolatilityPerMinuteA = r.VolatilityA,
            VolatilityPerMinuteB = r.VolatilityB,
            HorizonVolatilityAPercent = r.HorizonVolatilityAPercent,
            HorizonVolatilityBPercent = r.HorizonVolatilityBPercent,
            DriftPerMinuteA = r.DriftA,
            DriftPerMinuteB = r.DriftB,
            Correlation = r.Correlation,
            SimulationSeed = r.Seed,
            GeneratedAtUtc = r.IsAvailable ? r.GeneratedAtUtc : null,
            TargetAtUtc = r.IsAvailable ? r.TargetAtUtc : null,
            Charts = r.IsAvailable
                ? FuturesMultiverseChartPayload.FromDiagnostic(diagnostic, includeIllustrativePaths: true)
                : null,
            Outcome = null
        };
    }

    private static MultiversePreviewParameters NormalizeParameters(MultiversePreviewParameters p)
    {
        var symbolA = string.IsNullOrWhiteSpace(p.AssetASymbol) ? "ASSETA" : p.AssetASymbol.Trim().ToUpperInvariant();
        var symbolB = string.IsNullOrWhiteSpace(p.AssetBSymbol) ? "ASSETB" : p.AssetBSymbol.Trim().ToUpperInvariant();
        var nameA = string.IsNullOrWhiteSpace(p.AssetAName) ? symbolA : p.AssetAName.Trim();
        var nameB = string.IsNullOrWhiteSpace(p.AssetBName) ? symbolB : p.AssetBName.Trim();

        return p with
        {
            AssetAName = nameA,
            AssetASymbol = symbolA,
            AssetBName = nameB,
            AssetBSymbol = symbolB,
            InitialPriceA = p.InitialPriceA > 0m ? p.InitialPriceA : 100m,
            InitialPriceB = p.InitialPriceB > 0m ? p.InitialPriceB : 25m,
            MeanLogReturnPerMinuteAPercent = double.IsFinite(p.MeanLogReturnPerMinuteAPercent)
                ? Math.Clamp(p.MeanLogReturnPerMinuteAPercent, -5.0, 5.0)
                : 0.0,
            MeanLogReturnPerMinuteBPercent = double.IsFinite(p.MeanLogReturnPerMinuteBPercent)
                ? Math.Clamp(p.MeanLogReturnPerMinuteBPercent, -5.0, 5.0)
                : 0.0,
            VolatilityPerMinuteAPercent = double.IsFinite(p.VolatilityPerMinuteAPercent)
                ? Math.Clamp(p.VolatilityPerMinuteAPercent, 0.0, 10.0)
                : 0.25,
            VolatilityPerMinuteBPercent = double.IsFinite(p.VolatilityPerMinuteBPercent)
                ? Math.Clamp(p.VolatilityPerMinuteBPercent, 0.0, 10.0)
                : 0.25,
            Correlation = double.IsFinite(p.Correlation)
                ? Math.Clamp(p.Correlation, -1.0, 1.0)
                : 0.0,
            TotalUniverses = Math.Clamp(p.TotalUniverses, 100, 100_000),
            HorizonMinutes = Math.Clamp(p.HorizonMinutes, 1, 1440),
            MinimumAdvantagePercentagePoints = Math.Clamp(p.MinimumAdvantagePercentagePoints, 0m, 100m),
            HistoricalWindowMinutes = Math.Clamp(p.HistoricalWindowMinutes, 30, 10_080),
            Seed = p.Seed == 0 ? 1L : p.Seed
        };
    }

    private static PriceObservation[] ReconstructPriceSeries(decimal targetEndPrice, double[] logReturns, DateTime utcEnd)
    {
        var count = logReturns.Length + 1;
        var observations = new PriceObservation[count];

        double sumLog = 0.0;
        for (var i = 0; i < logReturns.Length; i++)
            sumLog += logReturns[i];

        var price = (double)targetEndPrice * Math.Exp(-Math.Clamp(sumLog, -20.0, 20.0));
        if (!double.IsFinite(price) || price <= 0.0)
            price = (double)targetEndPrice;

        observations[0] = new PriceObservation(utcEnd.AddMinutes(-(count - 1)), (decimal)price);
        for (var i = 0; i < logReturns.Length; i++)
        {
            price *= Math.Exp(logReturns[i]);
            var ts = utcEnd.AddMinutes(-(count - 1 - (i + 1)));
            observations[i + 1] = new PriceObservation(ts, (decimal)price);
        }

        // Preserve exact terminal reference price at AsOfUtc when scale permits.
        observations[^1] = new PriceObservation(utcEnd, targetEndPrice);
        return observations;
    }

    private static void NormalizeZeroMeanUnitStdDev(double[] values)
    {
        var n = values.Length;
        if (n < 2) return;

        var mean = 0.0;
        for (var i = 0; i < n; i++) mean += values[i];
        mean /= n;

        var sumSq = 0.0;
        for (var i = 0; i < n; i++)
        {
            values[i] -= mean;
            sumSq += values[i] * values[i];
        }

        var std = Math.Sqrt(sumSq / (n - 1));
        if (std <= 1e-12) return;

        for (var i = 0; i < n; i++)
            values[i] /= std;
    }

    private static void OrthogonalizeAgainst(double[] target, double[] basisUnit)
    {
        var n = target.Length;
        if (n < 3) return;

        double dotTargetBasis = 0.0;
        double dotBasisBasis = 0.0;
        for (var i = 0; i < n; i++)
        {
            dotTargetBasis += target[i] * basisUnit[i];
            dotBasisBasis += basisUnit[i] * basisUnit[i];
        }

        if (dotBasisBasis > 1e-12)
        {
            var proj = dotTargetBasis / dotBasisBasis;
            for (var i = 0; i < n; i++)
                target[i] -= proj * basisUnit[i];
        }

        NormalizeZeroMeanUnitStdDev(target);
    }

    private static (double X, double Y) NextStandardNormal(ref ulong state)
    {
        const double invScale = 1.0 / (1UL << 53);
        var u1 = ((SplitMix64(ref state) >> 11) + 0.5) * invScale;
        var u2 = ((SplitMix64(ref state) >> 11) + 0.5) * invScale;
        var r = Math.Sqrt(-2.0 * Math.Log(u1));
        var theta = 2.0 * Math.PI * u2;
        return (r * Math.Cos(theta), r * Math.Sin(theta));
    }

    private static ulong SplitMix64(ref ulong state)
    {
        state += 0x9E3779B97F4A7C15UL;
        var z = state;
        z = (z ^ (z >> 30)) * 0xBF58476D1CE4E5B9UL;
        z = (z ^ (z >> 27)) * 0x94D049BB133111EBUL;
        return z ^ (z >> 31);
    }

    private static IReadOnlyList<MultiversePreviewPreset> BuildPresetCatalog() =>
    [
        new("equilibrio-absoluto", "Equilíbrio absoluto",
            "Mesmos retornos esperados e volatilidade simétrica gerando disputa equilibrada.",
            new MultiversePreviewParameters
            {
                MeanLogReturnPerMinuteAPercent = 0.000,
                MeanLogReturnPerMinuteBPercent = 0.000,
                VolatilityPerMinuteAPercent = 0.250,
                VolatilityPerMinuteBPercent = 0.250,
                Correlation = 0.20,
                Seed = 20261201L
            }),
        new("vantagem-moderada-a", "Vantagem moderada do ativo A",
            "Ativo A com deriva positiva moderada sobre B (~60%–70% dos universos).",
            new MultiversePreviewParameters
            {
                MeanLogReturnPerMinuteAPercent = 0.012,
                MeanLogReturnPerMinuteBPercent = -0.002,
                VolatilityPerMinuteAPercent = 0.220,
                VolatilityPerMinuteBPercent = 0.220,
                Correlation = 0.30,
                Seed = 20261202L
            }),
        new("dominancia-a", "Dominância do ativo A",
            "Forte assimetria direcional favorável ao ativo A.",
            new MultiversePreviewParameters
            {
                MeanLogReturnPerMinuteAPercent = 0.032,
                MeanLogReturnPerMinuteBPercent = -0.015,
                VolatilityPerMinuteAPercent = 0.200,
                VolatilityPerMinuteBPercent = 0.220,
                Correlation = 0.20,
                Seed = 20261203L
            }),
        new("vantagem-moderada-b", "Vantagem moderada do ativo B",
            "Ativo B com deriva positiva moderada sobre A (~60%–70% dos universos).",
            new MultiversePreviewParameters
            {
                MeanLogReturnPerMinuteAPercent = -0.002,
                MeanLogReturnPerMinuteBPercent = 0.012,
                VolatilityPerMinuteAPercent = 0.220,
                VolatilityPerMinuteBPercent = 0.220,
                Correlation = 0.30,
                Seed = 20261204L
            }),
        new("dominancia-b", "Dominância do ativo B",
            "Forte assimetria direcional favorável ao ativo B.",
            new MultiversePreviewParameters
            {
                MeanLogReturnPerMinuteAPercent = -0.015,
                MeanLogReturnPerMinuteBPercent = 0.032,
                VolatilityPerMinuteAPercent = 0.220,
                VolatilityPerMinuteBPercent = 0.200,
                Correlation = 0.20,
                Seed = 20261205L
            }),
        new("ambos-em-queda", "Ambos os ativos em queda",
            "Retorno médio projetado negativo para ambos os lados; vence quem cai menos.",
            new MultiversePreviewParameters
            {
                MeanLogReturnPerMinuteAPercent = -0.012,
                MeanLogReturnPerMinuteBPercent = -0.035,
                VolatilityPerMinuteAPercent = 0.180,
                VolatilityPerMinuteBPercent = 0.200,
                Correlation = 0.45,
                Seed = 20261206L
            }),
        new("ambos-em-alta", "Ambos os ativos em alta",
            "Ambos os ativos avançam positivamente, vencendo quem apresenta maior retorno relativo.",
            new MultiversePreviewParameters
            {
                MeanLogReturnPerMinuteAPercent = 0.030,
                MeanLogReturnPerMinuteBPercent = 0.014,
                VolatilityPerMinuteAPercent = 0.180,
                VolatilityPerMinuteBPercent = 0.200,
                Correlation = 0.50,
                Seed = 20261207L
            }),
        new("alta-volatilidade", "Alta volatilidade",
            "Dispersão elevada no horizonte de 90 minutos ampliando caudas da distribuição.",
            new MultiversePreviewParameters
            {
                MeanLogReturnPerMinuteAPercent = 0.005,
                MeanLogReturnPerMinuteBPercent = -0.003,
                VolatilityPerMinuteAPercent = 0.650,
                VolatilityPerMinuteBPercent = 0.720,
                Correlation = 0.25,
                Seed = 20261208L
            }),
        new("baixa-volatilidade", "Baixa volatilidade",
            "Volatilidade comprimida aumentando a parcela de empates dentro da margem mínima.",
            new MultiversePreviewParameters
            {
                MeanLogReturnPerMinuteAPercent = 0.003,
                MeanLogReturnPerMinuteBPercent = 0.000,
                VolatilityPerMinuteAPercent = 0.035,
                VolatilityPerMinuteBPercent = 0.035,
                Correlation = 0.35,
                Seed = 20261209L
            }),
        new("correlacao-positiva-perfeita", "Correlação positiva perfeita",
            "ρ = +1,0 com parâmetros marginais idênticos: movimentos sincronizados resultam em 100% empates.",
            new MultiversePreviewParameters
            {
                MeanLogReturnPerMinuteAPercent = 0.000,
                MeanLogReturnPerMinuteBPercent = 0.000,
                VolatilityPerMinuteAPercent = 0.250,
                VolatilityPerMinuteBPercent = 0.250,
                Correlation = 1.00,
                Seed = 20261210L
            }),
        new("correlacao-negativa-perfeita", "Correlação negativa perfeita",
            "ρ = -1,0: choques estritamente inversos maximizam o spread relativo entre os ativos.",
            new MultiversePreviewParameters
            {
                MeanLogReturnPerMinuteAPercent = 0.000,
                MeanLogReturnPerMinuteBPercent = 0.000,
                VolatilityPerMinuteAPercent = 0.250,
                VolatilityPerMinuteBPercent = 0.250,
                Correlation = -1.00,
                Seed = 20261211L
            }),
        new("volatilidade-zero", "Volatilidade zero",
            "σ = 0 e deriva nula: todos os universos convergem sem variância nem NaN.",
            new MultiversePreviewParameters
            {
                MeanLogReturnPerMinuteAPercent = 0.000,
                MeanLogReturnPerMinuteBPercent = 0.000,
                VolatilityPerMinuteAPercent = 0.000,
                VolatilityPerMinuteBPercent = 0.000,
                Correlation = 0.00,
                Seed = 20261212L
            }),
        new("historico-insuficiente", "Histórico insuficiente",
            "Fornece apenas 10 candles sintéticos (< 30 pares) para validar o estado de indisponibilidade.",
            new MultiversePreviewParameters
            {
                Mode = MultiversePreviewMode.SyntheticCandles,
                SyntheticCandleCountOverride = 10,
                MeanLogReturnPerMinuteAPercent = 0.005,
                MeanLogReturnPerMinuteBPercent = 0.000,
                VolatilityPerMinuteAPercent = 0.200,
                VolatilityPerMinuteBPercent = 0.200,
                Correlation = 0.15,
                Seed = 20261213L
            })
    ];
}
