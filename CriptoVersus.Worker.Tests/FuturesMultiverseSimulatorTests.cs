using BLL.FuturesMultiverse;

namespace CriptoVersus.Worker.Tests;

public sealed class FuturesMultiverseSimulatorTests
{
    private static readonly DateTime BaseAsOfUtc = new(2026, 06, 15, 14, 00, 00, DateTimeKind.Utc);

    [Fact]
    public void Simulate_DefaultOptions_SumOfOutcomesEqualsTotalUniversesAndProbabilitiesSumToOne()
    {
        var seriesA = BuildLogLinearSeries(100m, 240, i => 0.00025 + Math.Sin(i * 0.25) * 0.0012);
        var seriesB = BuildLogLinearSeries(40m, 240, i => -0.00005 + Math.Sin(i * 0.25 + 0.6) * 0.0010);

        var options = new FuturesMultiverseOptions();
        var seed = FuturesMultiverseSimulator.ComputeDeterministicSeed(47537, options.HorizonMinutes, BaseAsOfUtc, options.ModelVersion);

        var result = FuturesMultiverseSimulator.Simulate(new MultiverseSimulationRequest(
            AssetA: "SKY",
            AssetB: "QTUM",
            SeriesA: seriesA,
            SeriesB: seriesB,
            AsOfUtc: BaseAsOfUtc,
            Seed: seed,
            Options: options));

        Assert.True(result.IsAvailable);
        Assert.Null(result.UnavailableReason);
        Assert.Equal("MonteCarloGBM", result.Model);
        Assert.Equal("1.0", result.ModelVersion);
        Assert.Equal(10_000, result.TotalUniverses);
        Assert.Equal(90, result.HorizonMinutes);
        Assert.Equal(BaseAsOfUtc.AddMinutes(90), result.TargetAtUtc);
        Assert.Equal(0.2m, result.MinimumAdvantagePercentagePoints);
        Assert.Equal(10_000, result.WinsA + result.WinsB + result.Draws);
        Assert.InRange(result.ProbabilityA, 0.0, 1.0);
        Assert.InRange(result.ProbabilityB, 0.0, 1.0);
        Assert.InRange(result.ProbabilityDraw, 0.0, 1.0);
        Assert.InRange(result.ProbabilityA + result.ProbabilityB + result.ProbabilityDraw, 0.999999, 1.000001);
        Assert.True(result.WinsA > result.WinsB);
    }

    [Theory]
    [InlineData(0.2, 0.0, 0.2, MultiverseOutcome.AssetA)]
    [InlineData(1.2, 1.0, 0.2, MultiverseOutcome.AssetA)]
    [InlineData(0.0, 0.2, 0.2, MultiverseOutcome.AssetB)]
    [InlineData(1.0, 1.2, 0.2, MultiverseOutcome.AssetB)]
    [InlineData(0.1999, 0.0, 0.2, MultiverseOutcome.Draw)]
    [InlineData(-0.1999, 0.0, 0.2, MultiverseOutcome.Draw)]
    [InlineData(0.0, 0.0, 0.2, MultiverseOutcome.Draw)]
    [InlineData(-1.0, -2.0, 0.2, MultiverseOutcome.AssetA)]
    [InlineData(-2.0, -1.0, 0.2, MultiverseOutcome.AssetB)]
    [InlineData(-1.05, -1.20, 0.2, MultiverseOutcome.Draw)]
    public void ClassifyUniverseOutcome_RespectsMarginRelativeSpreadAndIeee754Boundaries(
        double returnAPct,
        double returnBPct,
        double minMarginPp,
        MultiverseOutcome expected)
    {
        var actual = FuturesMultiverseSimulator.ClassifyUniverseOutcome(returnAPct, returnBPct, minMarginPp);

        Assert.Equal(expected, actual);
    }

    [Fact]
    public void Simulate_BothNegativeDrifts_RelativeOutperformerStillWins()
    {
        // Both coins drift downward, yet A drops less (-0.01%/min) than B (-0.05%/min).
        var seriesA = BuildLogLinearSeries(120m, 180, i => -0.00010 + Math.Sin(i * 0.3) * 0.0004);
        var seriesB = BuildLogLinearSeries(85m, 180, i => -0.00050 + Math.Cos(i * 0.3) * 0.0004);

        var options = new FuturesMultiverseOptions();
        var result = FuturesMultiverseSimulator.Simulate(new MultiverseSimulationRequest(
            "SKY", "QTUM", seriesA, seriesB, BaseAsOfUtc, 123456L, options));

        Assert.True(result.IsAvailable);
        Assert.True(result.ProjectedMeanReturnAPercent < 0m);
        Assert.True(result.ProjectedMeanReturnBPercent < 0m);
        Assert.True(result.WinsA > result.WinsB);
        Assert.Equal("SKY", result.Favorite);
    }

    [Fact]
    public void Simulate_IsInvariantToNominalPriceScale()
    {
        var seriesHigh = BuildLogLinearSeries(90_000m, 200, i => 0.00015 + Math.Sin(i * 0.2) * 0.0011);
        var seriesLow = BuildLogLinearSeries(0.00005m, 200, i => -0.00005 + Math.Cos(i * 0.2) * 0.0009);

        var scaledA = BuildLogLinearSeries(1.50m, 200, i => 0.00015 + Math.Sin(i * 0.2) * 0.0011);
        var scaledB = BuildLogLinearSeries(2_500m, 200, i => -0.00005 + Math.Cos(i * 0.2) * 0.0009);

        var options = new FuturesMultiverseOptions();
        var r1 = FuturesMultiverseSimulator.Simulate(new MultiverseSimulationRequest(
            "BTC", "PEPE", seriesHigh, seriesLow, BaseAsOfUtc, 998877L, options));
        var r2 = FuturesMultiverseSimulator.Simulate(new MultiverseSimulationRequest(
            "XRP", "ETH", scaledA, scaledB, BaseAsOfUtc, 998877L, options));

        Assert.True(r1.IsAvailable && r2.IsAvailable);
        Assert.Equal(r1.WinsA, r2.WinsA);
        Assert.Equal(r1.WinsB, r2.WinsB);
        Assert.Equal(r1.Draws, r2.Draws);
        Assert.Equal(r1.Correlation, r2.Correlation, precision: 10);
        Assert.Equal(r1.VolatilityA, r2.VolatilityA, precision: 10);
        Assert.Equal(r1.VolatilityB, r2.VolatilityB, precision: 10);
    }

    [Fact]
    public void Simulate_ZeroVolatility_ProducesStableOutcomesWithoutNaN()
    {
        var flatA = BuildLogLinearSeries(100m, 120, _ => 0.0);
        var flatB = BuildLogLinearSeries(25m, 120, _ => 0.0);
        var movingB = BuildLogLinearSeries(25m, 120, i => (i % 2 == 0 ? 0.002 : -0.002));
        var options = new FuturesMultiverseOptions();

        var bothFlat = FuturesMultiverseSimulator.Simulate(new MultiverseSimulationRequest(
            "A", "B", flatA, flatB, BaseAsOfUtc, 777L, options));

        Assert.True(bothFlat.IsAvailable);
        Assert.Equal(0.0, bothFlat.VolatilityA);
        Assert.Equal(0.0, bothFlat.VolatilityB);
        Assert.Equal(0.0, bothFlat.Correlation);
        Assert.Equal(10_000, bothFlat.Draws);
        Assert.Equal(0, bothFlat.WinsA);
        Assert.Equal(0, bothFlat.WinsB);

        var oneFlat = FuturesMultiverseSimulator.Simulate(new MultiverseSimulationRequest(
            "A", "B", flatA, movingB, BaseAsOfUtc, 777L, options));

        Assert.True(oneFlat.IsAvailable);
        Assert.Equal(0.0, oneFlat.VolatilityA);
        Assert.True(oneFlat.VolatilityB > 0.0);
        Assert.Equal(0.0, oneFlat.Correlation);
        Assert.Equal(10_000, oneFlat.WinsA + oneFlat.WinsB + oneFlat.Draws);
        Assert.True(double.IsFinite(oneFlat.ProbabilityA));
        Assert.True(double.IsFinite(oneFlat.ProbabilityB));
    }

    [Fact]
    public void EstimateParametersAndSimulate_CapturesPositiveNegativeZeroAndCorrelatedBehavior()
    {
        var positiveA = BuildLogLinearSeries(100m, 200, i => Math.Sin(i * 0.4) * 0.002);
        var positiveB = BuildLogLinearSeries(100m, 200, i => Math.Sin(i * 0.4) * 0.002);
        var negativeB = BuildLogLinearSeries(100m, 200, i => -Math.Sin(i * 0.4) * 0.002);
        var orthogonalA = BuildFromExplicitReturns(100m, Enumerable.Range(0, 120).Select(i => (i % 4 < 2 ? 0.002 : -0.002)).ToArray());
        var orthogonalB = BuildFromExplicitReturns(100m, Enumerable.Range(0, 120).Select(i => (i % 2 == 0 ? 0.002 : -0.002)).ToArray());

        var options = new FuturesMultiverseOptions();

        Assert.True(FuturesMultiverseSimulator.EstimateParameters(positiveA, positiveB, BaseAsOfUtc, options, out var posParams, out _));
        Assert.True(posParams!.Correlation > 0.99);

        Assert.True(FuturesMultiverseSimulator.EstimateParameters(positiveA, negativeB, BaseAsOfUtc, options, out var negParams, out _));
        Assert.True(negParams!.Correlation < -0.99);

        Assert.True(FuturesMultiverseSimulator.EstimateParameters(orthogonalA, orthogonalB, BaseAsOfUtc, options, out var zeroParams, out _));
        Assert.InRange(zeroParams!.Correlation, -0.05, 0.05);

        // Coupled vs anti-correlated assets with identical marginal volatility/drift yield drastically different draw rates.
        var sharedMarginalsPlusRho = new MultiverseEstimatedParameters(100m, 100m, BaseAsOfUtc, 120, 0.0, 0.0, 0.0, 0.0, 0.002, 0.002, 1.0);
        var sharedMarginalsMinusRho = sharedMarginalsPlusRho with { Correlation = -1.0 };

        var perfectlyCoupled = FuturesMultiverseSimulator.SimulateFromParameters("A", "B", sharedMarginalsPlusRho, BaseAsOfUtc, 555L, options);
        var inverselyCoupled = FuturesMultiverseSimulator.SimulateFromParameters("A", "B", sharedMarginalsMinusRho, BaseAsOfUtc, 555L, options);

        Assert.Equal(10_000, perfectlyCoupled.Draws);
        Assert.True(inverselyCoupled.Draws < 500);
        Assert.Equal(10_000, inverselyCoupled.WinsA + inverselyCoupled.WinsB + inverselyCoupled.Draws);
    }

    [Theory]
    [InlineData(-1.0)]
    [InlineData(-0.99999999)]
    [InlineData(0.99999999)]
    [InlineData(1.0)]
    public void SimulateFromParameters_ExtremeCorrelation_ProducesFiniteResults(double rho)
    {
        var parameters = new MultiverseEstimatedParameters(
            ReferencePriceA: 100m,
            ReferencePriceB: 50m,
            ReferenceTimeUtc: BaseAsOfUtc,
            AlignedReturnPairs: 240,
            MeanLogReturnA: 0.0001,
            MeanLogReturnB: -0.0001,
            DriftA: 0.0001 + 0.5 * 0.002 * 0.002,
            DriftB: -0.0001 + 0.5 * 0.0025 * 0.0025,
            VolatilityA: 0.002,
            VolatilityB: 0.0025,
            Correlation: rho);

        var result = FuturesMultiverseSimulator.SimulateFromParameters(
            "A", "B", parameters, BaseAsOfUtc, 42L, new FuturesMultiverseOptions());

        Assert.True(result.IsAvailable);
        Assert.Equal(10_000, result.WinsA + result.WinsB + result.Draws);
        Assert.True(double.IsFinite(result.ProbabilityA));
        Assert.True(double.IsFinite(result.ProbabilityB));
        Assert.True(double.IsFinite(result.ProbabilityDraw));
        Assert.InRange(result.Correlation, -1.0, 1.0);
    }

    [Fact]
    public void Simulate_InsufficientHistoricalData_ReturnsUnavailableWithoutSyntheticFallback()
    {
        var options = new FuturesMultiverseOptions { MinimumAlignedReturnPairs = 30 };

        // Case 1: too few candles.
        var shortA = BuildLogLinearSeries(100m, 15, _ => 0.001);
        var shortB = BuildLogLinearSeries(100m, 15, _ => -0.001);
        var shortResult = FuturesMultiverseSimulator.Simulate(new MultiverseSimulationRequest(
            "SKY", "QTUM", shortA, shortB, BaseAsOfUtc, 10L, options));

        Assert.False(shortResult.IsAvailable);
        Assert.Equal("insufficient_historical_data", shortResult.UnavailableReason);
        Assert.Equal(0, shortResult.WinsA);
        Assert.Equal(0, shortResult.WinsB);
        Assert.Equal(0, shortResult.Draws);

        // Case 2: gaps prevent consecutive 1-minute return pairs.
        var sparseA = BuildLogLinearSeries(100m, 80, _ => 0.001, stepMinutes: 2);
        var sparseB = BuildLogLinearSeries(100m, 80, _ => 0.001, stepMinutes: 2);
        var sparseResult = FuturesMultiverseSimulator.Simulate(new MultiverseSimulationRequest(
            "SKY", "QTUM", sparseA, sparseB, BaseAsOfUtc, 10L, options));

        Assert.False(sparseResult.IsAvailable);
        Assert.Equal("insufficient_historical_data", sparseResult.UnavailableReason);
    }

    [Fact]
    public void Simulate_ReproducibleWithSameSeedAndVariesWithDistinctSeeds()
    {
        var seriesA = BuildLogLinearSeries(100m, 200, i => Math.Sin(i * 0.21) * 0.0018);
        var seriesB = BuildLogLinearSeries(100m, 200, i => Math.Cos(i * 0.17) * 0.0018);
        var options = new FuturesMultiverseOptions();

        var r1 = FuturesMultiverseSimulator.Simulate(new MultiverseSimulationRequest("SKY", "QTUM", seriesA, seriesB, BaseAsOfUtc, 11111L, options));
        var r2 = FuturesMultiverseSimulator.Simulate(new MultiverseSimulationRequest("SKY", "QTUM", seriesA, seriesB, BaseAsOfUtc, 11111L, options));
        var r3 = FuturesMultiverseSimulator.Simulate(new MultiverseSimulationRequest("SKY", "QTUM", seriesA, seriesB, BaseAsOfUtc, 22222L, options));

        Assert.Equal(r1, r2);
        Assert.True(r1.WinsA != r3.WinsA || r1.WinsB != r3.WinsB || r1.Draws != r3.Draws);
    }

    [Fact]
    public void SimulateWithDiagnostics_MatchesBaseSimulateBitForBitAndTracksCheckpoints()
    {
        var seriesA = BuildLogLinearSeries(100m, 200, i => 0.00018 + Math.Sin(i * 0.23) * 0.0018);
        var seriesB = BuildLogLinearSeries(40m, 200, i => -0.00008 + Math.Cos(i * 0.21) * 0.0016);
        var options = new FuturesMultiverseOptions();
        var request = new MultiverseSimulationRequest("SKY", "QTUM", seriesA, seriesB, BaseAsOfUtc, 20261201L, options);

        var baseline = FuturesMultiverseSimulator.Simulate(request);
        var diagnostic = FuturesMultiverseSimulator.SimulateWithDiagnostics(request);

        Assert.Equal(baseline, diagnostic.Result);
        Assert.Equal(101, diagnostic.RevealCheckpoints.Count);
        Assert.Equal(0, diagnostic.RevealCheckpoints[0].RevealedUniverses);
        Assert.Equal(options.TotalUniverses, diagnostic.RevealCheckpoints[^1].RevealedUniverses);
        Assert.Equal(baseline.WinsA, diagnostic.RevealCheckpoints[^1].WinsA);
        Assert.Equal(baseline.WinsB, diagnostic.RevealCheckpoints[^1].WinsB);
        Assert.Equal(baseline.Draws, diagnostic.RevealCheckpoints[^1].Draws);
        Assert.Equal(24, diagnostic.ReturnHistogram.Count);
        Assert.Equal(24, diagnostic.SpreadHistogram.Count);
        Assert.Equal(12, diagnostic.IllustrativePaths.Count);
        Assert.All(diagnostic.IllustrativePaths, p =>
        {
            Assert.Equal(19, p.ReturnPercentSeriesA.Length);
            Assert.Equal(0.0, p.ReturnPercentSeriesA[0]);
            Assert.Equal(0.0, p.ReturnPercentSeriesB[0]);
        });
    }

    [Fact]
    public void Simulate_DoesNotLeakFutureObservationsAfterAsOfUtc()
    {
        var baseA = BuildLogLinearSeries(100m, 180, i => 0.0001 + Math.Sin(i * 0.3) * 0.0012);
        var baseB = BuildLogLinearSeries(50m, 180, i => -0.0001 + Math.Cos(i * 0.3) * 0.0012);

        var futureContaminatedA = baseA.Concat(
        [
            new PriceObservation(BaseAsOfUtc.AddMinutes(1), 5000m),
            new PriceObservation(BaseAsOfUtc.AddMinutes(2), 9000m),
            new PriceObservation(BaseAsOfUtc.AddMinutes(3), 12000m)
        ]).ToArray();

        var futureContaminatedB = baseB.Concat(
        [
            new PriceObservation(BaseAsOfUtc.AddMinutes(1), 0.1m),
            new PriceObservation(BaseAsOfUtc.AddMinutes(2), 0.01m),
            new PriceObservation(BaseAsOfUtc.AddMinutes(3), 0.001m)
        ]).ToArray();

        var options = new FuturesMultiverseOptions();
        var clean = FuturesMultiverseSimulator.Simulate(new MultiverseSimulationRequest("SKY", "QTUM", baseA, baseB, BaseAsOfUtc, 888L, options));
        var contaminated = FuturesMultiverseSimulator.Simulate(new MultiverseSimulationRequest("SKY", "QTUM", futureContaminatedA, futureContaminatedB, BaseAsOfUtc, 888L, options));

        Assert.Equal(clean, contaminated);
    }

    [Fact]
    public void EstimateParameters_DriftEqualsMeanPlusHalfVarianceWithoutDoublePenalty()
    {
        var seriesA = BuildLogLinearSeries(100m, 200, i => 0.0002 + Math.Sin(i * 0.25) * 0.0025);
        var seriesB = BuildLogLinearSeries(100m, 200, i => -0.0001 + Math.Cos(i * 0.35) * 0.0018);

        var ok = FuturesMultiverseSimulator.EstimateParameters(seriesA, seriesB, BaseAsOfUtc, new FuturesMultiverseOptions(), out var parameters, out _);

        Assert.True(ok);
        Assert.NotNull(parameters);
        Assert.Equal(parameters!.MeanLogReturnA + 0.5 * parameters.VolatilityA * parameters.VolatilityA, parameters.DriftA, precision: 12);
        Assert.Equal(parameters.MeanLogReturnB + 0.5 * parameters.VolatilityB * parameters.VolatilityB, parameters.DriftB, precision: 12);
    }

    [Fact]
    public void Simulate_FavoriteVsBalancedRespectsProbabilityGap()
    {
        var identicalA = BuildLogLinearSeries(100m, 200, i => Math.Sin(i * 0.2) * 0.0015);
        var identicalB = BuildLogLinearSeries(100m, 200, i => Math.Sin(i * 0.2) * 0.0015);

        var balanced = FuturesMultiverseSimulator.Simulate(new MultiverseSimulationRequest(
            "SKY", "QTUM", identicalA, identicalB, BaseAsOfUtc, 42L, new FuturesMultiverseOptions()));

        Assert.True(balanced.IsAvailable);
        Assert.Null(balanced.Favorite);
        Assert.True(balanced.IsBalanced);
        Assert.Equal(10_000, balanced.Draws);

        var dominantA = BuildLogLinearSeries(100m, 200, i => 0.0012 + Math.Sin(i * 0.2) * 0.0008);
        var weakerB = BuildLogLinearSeries(100m, 200, i => -0.0008 + Math.Cos(i * 0.2) * 0.0008);

        var favored = FuturesMultiverseSimulator.Simulate(new MultiverseSimulationRequest(
            "SKY", "QTUM", dominantA, weakerB, BaseAsOfUtc, 42L, new FuturesMultiverseOptions()));

        Assert.True(favored.IsAvailable);
        Assert.Equal("SKY", favored.Favorite);
        Assert.False(favored.IsBalanced);
    }

    [Fact]
    public void Evaluator_ComputesExactOutcomeBrierLogLossRegimeAndChronologicalValidationReport()
    {
        // Exact boundary +0.20 pp with decimal precision.
        var exactWinA = FuturesMultiverseEvaluator.EvaluateOutcome(
            referencePriceA: 100m,
            referencePriceB: 100m,
            observedPriceA: 100.20m,
            observedPriceB: 100.00m,
            minimumAdvantagePercentagePoints: 0.2m,
            probabilityA: 1.0m,
            probabilityB: 0.0m,
            probabilityDraw: 0.0m,
            assetA: "SKY",
            assetB: "QTUM",
            favoriteAsset: "SKY",
            horizonVolatilityAPercent: 1.8m,
            horizonVolatilityBPercent: 2.2m);

        Assert.Equal(MultiverseOutcome.AssetA, exactWinA.ObservedOutcome);
        Assert.Equal("asset_a", exactWinA.ObservedOutcomeCode);
        Assert.Equal("SKY", exactWinA.ObservedWinnerAsset);
        Assert.True(exactWinA.FavoriteHit);
        Assert.Equal(0m, exactWinA.MulticlassBrierScore);
        Assert.Equal(0m, exactWinA.LogLoss);
        Assert.Equal("normal_vol", exactWinA.MarketRegime);

        var worstForecast = FuturesMultiverseEvaluator.ComputeMulticlassBrierScore(0m, 1m, 0m, MultiverseOutcome.AssetA);
        Assert.Equal(2m, worstForecast);

        var uniformBrier = FuturesMultiverseEvaluator.ComputeMulticlassBrierScore(1m / 3m, 1m / 3m, 1m / 3m, MultiverseOutcome.Draw);
        Assert.Equal(0.66666667m, uniformBrier);

        var samples = new[]
        {
            new FuturesMultiverseValidationSample(BaseAsOfUtc.AddMinutes(-180), BaseAsOfUtc.AddMinutes(-90), 0.70m, 0.20m, 0.10m, "SKY", "SKY", "QTUM", MultiverseOutcome.AssetA, true, 0.14m, 0.35667494m, "normal_vol"),
            new FuturesMultiverseValidationSample(BaseAsOfUtc.AddMinutes(-90), BaseAsOfUtc, 0.55m, 0.30m, 0.15m, "SKY", "SKY", "QTUM", MultiverseOutcome.Draw, false, 1.115m, 1.89711998m, "high_vol")
        };

        var report = FuturesMultiverseEvaluator.ComputeValidationReport(samples);
        Assert.Equal(2, report.TotalEvaluated);
        Assert.Equal(2, report.DecisiveForecastCount);
        Assert.Equal(0.5, report.FavoriteHitRate!.Value, precision: 6);
        Assert.Equal(2, report.RegimeMetrics.Count);
        Assert.NotEmpty(report.CalibrationBuckets);

        // Out-of-order samples must throw to prevent look-ahead leakage in backtesting.
        Assert.Throws<InvalidOperationException>(() =>
            FuturesMultiverseEvaluator.ComputeValidationReport(samples.Reverse()));
    }

    private static PriceObservation[] BuildLogLinearSeries(
        decimal startPrice,
        int candleCount,
        Func<int, double> logReturnForStep,
        int stepMinutes = 1)
    {
        var points = new PriceObservation[candleCount];
        var totalSpan = (candleCount - 1) * stepMinutes;
        var price = (double)startPrice;

        for (var i = 0; i < candleCount; i++)
        {
            if (i > 0)
            {
                price *= Math.Exp(logReturnForStep(i));
            }

            var ts = BaseAsOfUtc.AddMinutes(i * stepMinutes - totalSpan);
            points[i] = new PriceObservation(ts, (decimal)price);
        }

        return points;
    }

    private static PriceObservation[] BuildFromExplicitReturns(decimal startPrice, IReadOnlyList<double> returns)
    {
        var points = new PriceObservation[returns.Count + 1];
        var price = (double)startPrice;
        points[0] = new PriceObservation(BaseAsOfUtc.AddMinutes(-returns.Count), startPrice);

        for (var i = 0; i < returns.Count; i++)
        {
            price *= Math.Exp(returns[i]);
            points[i + 1] = new PriceObservation(BaseAsOfUtc.AddMinutes(i - returns.Count + 1), (decimal)price);
        }

        return points;
    }
}
