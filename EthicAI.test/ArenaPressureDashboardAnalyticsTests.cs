using System.Text.Json;
using CriptoVersus.Web.Services;
using DTOs;

public class ArenaPressureDashboardAnalyticsTests
{
    private static readonly DateTimeOffset BaseUtc = new(2026, 11, 20, 12, 0, 0, TimeSpan.Zero);

    [Fact]
    public void BuildObservedHistoryDoesNotExtrapolateEmptyOrSparseHistory()
    {
        var match = new MatchDto
        {
            MatchId = 101,
            TeamA = "APE/USDT",
            TeamB = "AAVE/USDT",
            TeamAId = 1,
            TeamBId = 2,
            Status = "Completed",
            StartTime = BaseUtc.UtcDateTime,
            ScheduledEndTimeUtc = BaseUtc.AddMinutes(90).UtcDateTime,
            EndTime = BaseUtc.AddMinutes(90).UtcDateTime,
            ScoreA = 2,
            ScoreB = 1
        };

        var empty = ArenaPressureSource.BuildObservedHistory(match, [], []);
        Assert.Empty(empty.Samples);
        Assert.True(empty.IsPartial);
        Assert.Equal(0d, empty.CoveredSeconds);

        // Two snapshots starting at +10 min and ending at +40 min -> must not extrapolate t=0 or t=90m.
        var sparse = ArenaPressureSource.BuildObservedHistory(
            match,
            [],
            [
                new MatchMetricSnapshotDto { MatchMetricSnapshotId = 1, MatchId = 101, TeamId = 1, TeamSymbol = "APE/USDT", CapturedAtUtc = BaseUtc.AddMinutes(10).UtcDateTime, PercentageChange = 2.5m },
                new MatchMetricSnapshotDto { MatchMetricSnapshotId = 2, MatchId = 101, TeamId = 2, TeamSymbol = "AAVE/USDT", CapturedAtUtc = BaseUtc.AddMinutes(40).UtcDateTime, PercentageChange = -1.2m }
            ]);

        Assert.Equal(2, sparse.Samples.Count);
        Assert.Equal(600d, sparse.FirstObservedSeconds);
        Assert.Equal(2400d, sparse.LastObservedSeconds);
        Assert.Equal(1800d, sparse.CoveredSeconds);
        Assert.True(sparse.IsPartial);
    }

    [Fact]
    public void BuildObservedHistoryDeduplicatesAndMarksFullCoverageWhenEndpointsCovered()
    {
        var match = new MatchDto
        {
            MatchId = 102,
            TeamA = "APE/USDT",
            TeamB = "AAVE/USDT",
            TeamAId = 1,
            TeamBId = 2,
            Status = "Completed",
            StartTime = BaseUtc.UtcDateTime,
            ScheduledEndTimeUtc = BaseUtc.AddMinutes(10).UtcDateTime,
            EndTime = BaseUtc.AddMinutes(10).UtcDateTime
        };

        var history = ArenaPressureSource.BuildObservedHistory(
            match,
            [],
            [
                new MatchMetricSnapshotDto { MatchMetricSnapshotId = 1, MatchId = 102, TeamId = 1, TeamSymbol = "APE/USDT", CapturedAtUtc = BaseUtc.AddSeconds(10).UtcDateTime, PercentageChange = 1.0m },
                new MatchMetricSnapshotDto { MatchMetricSnapshotId = 2, MatchId = 102, TeamId = 2, TeamSymbol = "AAVE/USDT", CapturedAtUtc = BaseUtc.AddSeconds(10).UtcDateTime, PercentageChange = -1.0m },
                new MatchMetricSnapshotDto { MatchMetricSnapshotId = 3, MatchId = 102, TeamId = 1, TeamSymbol = "APE/USDT", CapturedAtUtc = BaseUtc.AddMinutes(9).AddSeconds(40).UtcDateTime, PercentageChange = 3.0m }
            ]);

        Assert.Equal(2, history.Samples.Count);
        Assert.False(history.IsPartial);
    }

    [Fact]
    public void AppendLiveSampleMaintainsChronologicalOrder()
    {
        IReadOnlyList<ArenaPressureObservedSample> samples = [];
        samples = ArenaPressureSource.AppendLiveSample(samples, BaseUtc, BaseUtc.AddSeconds(5), 62);
        samples = ArenaPressureSource.AppendLiveSample(samples, BaseUtc, BaseUtc.AddSeconds(10), 65);
        // Out-of-order stale sample ignored
        samples = ArenaPressureSource.AppendLiveSample(samples, BaseUtc, BaseUtc.AddSeconds(7), 40);
        // Same timestamp updates value in-place
        samples = ArenaPressureSource.AppendLiveSample(samples, BaseUtc, BaseUtc.AddSeconds(10), 68);

        Assert.Equal(2, samples.Count);
        Assert.Equal(62, samples[0].LeftPercent);
        Assert.Equal(68, samples[1].LeftPercent);
        Assert.Equal(32, samples[1].RightPercent);
    }

    [Fact]
    public void ComputeDominanceUsesTimeIntervalsInsteadOfSampleCount()
    {
        // Left leads for [0s, 90s) = 90s (1 interval), Right leads for [90s, 95s) and [95s, 100s) = 10s (2 intervals)
        var samples = new List<ArenaPressureObservedSample>
        {
            new(0, BaseUtc, 65, 35),
            new(90, BaseUtc.AddSeconds(90), 35, 65),
            new(95, BaseUtc.AddSeconds(95), 30, 70),
            new(100, BaseUtc.AddSeconds(100), 40, 60)
        };

        var dominance = ArenaPressureDashboardAnalytics.ComputeDominance(samples);
        Assert.True(dominance.IsAvailable);
        Assert.Equal(90, dominance.LeftPercent);
        Assert.Equal(0, dominance.BalancedPercent);
        Assert.Equal(10, dominance.RightPercent);
        Assert.Equal(100, dominance.LeftPercent + dominance.BalancedPercent + dominance.RightPercent);
        Assert.Equal(100d, dominance.CoveredSeconds);
    }

    [Fact]
    public void ComputeDominanceHandlesBalancedIntervalsAndInsufficientData()
    {
        var unavailable = ArenaPressureDashboardAnalytics.ComputeDominance([new ArenaPressureObservedSample(0, BaseUtc, 60, 40)]);
        Assert.False(unavailable.IsAvailable);

        var samples = new List<ArenaPressureObservedSample>
        {
            new(0, BaseUtc, 60, 40),
            new(30, BaseUtc.AddSeconds(30), 50, 50),
            new(50, BaseUtc.AddSeconds(50), 40, 60),
            new(100, BaseUtc.AddSeconds(100), 40, 60)
        };

        var dominance = ArenaPressureDashboardAnalytics.ComputeDominance(samples);
        Assert.True(dominance.IsAvailable);
        Assert.Equal(30, dominance.LeftPercent);
        Assert.Equal(20, dominance.BalancedPercent);
        Assert.Equal(50, dominance.RightPercent);
    }

    [Fact]
    public void ComputeSummaryIgnoresTemporaryBalancedPassForDominanceInversions()
    {
        // Sequence: Left (65) -> Balanced (50) -> Left (60) [0 inversions] -> Balanced (50) -> Right (35) [1 inversion] -> Left (70) [2 inversions]
        var samples = new List<ArenaPressureObservedSample>
        {
            new(0, BaseUtc, 65, 35),
            new(10, BaseUtc.AddSeconds(10), 50, 50),
            new(20, BaseUtc.AddSeconds(20), 60, 40),
            new(30, BaseUtc.AddSeconds(30), 50, 50),
            new(40, BaseUtc.AddSeconds(40), 35, 65),
            new(50, BaseUtc.AddSeconds(50), 70, 30)
        };

        var summary = ArenaPressureDashboardAnalytics.ComputeSummary(samples, isPartialHistory: false);
        Assert.True(summary.IsAvailable);
        Assert.False(summary.IsPartialHistory);
        Assert.Equal(6, summary.ValidObservationCount);
        Assert.Equal(70, summary.MaxLeftPressure);
        Assert.Equal(65, summary.MaxRightPressure);
        Assert.Equal(40, summary.MaxAdvantagePoints); // 70 - 30 = 40 p.p.
        Assert.Equal("left", summary.MaxAdvantageSide);
        Assert.Equal(2, summary.DominanceInversions);
        Assert.Equal(52.0, summary.AvgLeftPressure);
        Assert.Equal(48.0, summary.AvgRightPressure);
    }

    [Fact]
    public void ComputeSummaryDetectsTieOnMaxAdvantage()
    {
        var samples = new List<ArenaPressureObservedSample>
        {
            new(0, BaseUtc, 70, 30),
            new(10, BaseUtc.AddSeconds(10), 30, 70)
        };

        var summary = ArenaPressureDashboardAnalytics.ComputeSummary(samples, isPartialHistory: true);
        Assert.Equal(40, summary.MaxAdvantagePoints);
        Assert.Equal("tie", summary.MaxAdvantageSide);
        Assert.Equal(1, summary.DominanceInversions);
        Assert.True(summary.IsPartialHistory);
    }

    [Fact]
    public void ComputeProgressMatchesTemporalHudRulesAcrossLifecycles()
    {
        var match = new MatchDto
        {
            Status = "Ongoing",
            StartTime = BaseUtc.UtcDateTime,
            ScheduledEndTimeUtc = BaseUtc.AddMinutes(90).UtcDateTime
        };

        var live = ArenaPressureDashboardAnalytics.ComputeProgress(
            match,
            BaseUtc.AddMinutes(2).AddSeconds(31),
            "live",
            isReplay: false,
            playheadSeconds: 0,
            playbackDurationSeconds: 0,
            matchSpanSeconds: 0);

        Assert.Equal("00:02:31", live.ElapsedFormatted);
        Assert.Equal("01:30:00", live.TotalFormatted);
        Assert.Equal("01:27:29", live.RemainingFormatted);
        Assert.Equal(3, live.CompletionPercent);

        match.Status = "Completed";
        match.EndTime = BaseUtc.AddMinutes(90).UtcDateTime;

        var replayHalf = ArenaPressureDashboardAnalytics.ComputeProgress(
            match,
            BaseUtc.AddMinutes(95),
            "finished",
            isReplay: true,
            playheadSeconds: 60,
            playbackDurationSeconds: 120,
            matchSpanSeconds: 5400);

        Assert.Equal("00:45:00", replayHalf.ElapsedFormatted);
        Assert.Equal("01:30:00", replayHalf.TotalFormatted);
        Assert.Equal("00:45:00", replayHalf.RemainingFormatted);
        Assert.Equal(50, replayHalf.CompletionPercent);
    }

    [Fact]
    public void ResolvePressureWinnerUsesPressureRatherThanNumericScore()
    {
        Assert.Equal("left", ArenaPressureDashboardAnalytics.ResolvePressureWinner(65, 35, "finished"));
        Assert.Equal("right", ArenaPressureDashboardAnalytics.ResolvePressureWinner(35, 65, "finished"));
        Assert.Equal("draw", ArenaPressureDashboardAnalytics.ResolvePressureWinner(50, 50, "finished"));
        Assert.Equal("cancelled", ArenaPressureDashboardAnalytics.ResolvePressureWinner(65, 35, "cancelled"));
    }

    [Fact]
    public void AllNineCulturesDefineArenaPressureDashboardKeys()
    {
        var webRoot = ResolveWebRoot();
        var files = new[]
        {
            "i18n.en-US.json", "i18n.pt-BR.json", "i18n.zh-CN.json",
            "i18n.es-ES.json", "i18n.fr-FR.json", "i18n.de-DE.json",
            "i18n.it-IT.json", "i18n.ja-JP.json", "i18n.hi-IN.json"
        };

        var requiredKeys = new[]
        {
            "dashboardEyebrow", "dashboardTitle", "dashboardSubtitle",
            "matchLabel", "statusLabel", "startUtcLabel", "endUtcLabel",
            "currentPressure", "leftSideLabel", "rightSideLabel",
            "currentDominance", "highestPressureNow", "finalPressureLabel", "finalPressureSummary",
            "pressureAdvantage", "percentagePointsUnit", "versusPressure", "leadingAsset",
            "dominanceTime", "dominanceTimeSubtitle", "balancedTimeLabel", "dataUnavailable", "insufficientHistory",
            "matchProgress", "remainingFormat", "matchEnded", "waitingStart",
            "pressureEvolution", "equilibriumLine", "chartUnavailable", "replayPosition",
            "summaryTitle", "partialHistoryBadge", "maxPressureSide", "avgPressureSide",
            "maxAdvantage", "dominanceInversions", "validObservations", "tieLabel",
            "replayBadge", "replayInProgress"
        };

        foreach (var file in files)
        {
            using var doc = JsonDocument.Parse(File.ReadAllText(Path.Combine(webRoot, file)));
            var block = doc.RootElement.GetProperty("arenaPressure");
            foreach (var key in requiredKeys)
            {
                Assert.True(block.TryGetProperty(key, out var prop), $"{file} is missing arenaPressure.{key}");
                Assert.False(string.IsNullOrWhiteSpace(prop.GetString()), $"{file} has empty arenaPressure.{key}");
            }
        }
    }

    [Fact]
    public void ArenaPressureWebPresentationDoesNotExposeNumericScoreboardOrBuySellProductionFallbacks()
    {
        var webRoot = ResolveWebRoot();
        var hostRazor = File.ReadAllText(Path.Combine(webRoot, "Components", "Shared", "ArenaPressureGameHost.razor"));
        var pageRazor = File.ReadAllText(Path.Combine(webRoot, "Components", "Pages", "Internet", "ArenaPressureGamePage.razor"));

        Assert.DoesNotContain("officialScore", hostRazor, StringComparison.OrdinalIgnoreCase);
        Assert.DoesNotContain("ScoreA", hostRazor, StringComparison.Ordinal);
        Assert.DoesNotContain("ScoreB", hostRazor, StringComparison.Ordinal);
        Assert.DoesNotContain("Placar", hostRazor, StringComparison.OrdinalIgnoreCase);
        Assert.DoesNotContain("Placar", pageRazor, StringComparison.OrdinalIgnoreCase);
        Assert.Contains("isOutcomeRevealed", hostRazor, StringComparison.Ordinal);
        Assert.DoesNotContain("@if (IsFinished)", hostRazor, StringComparison.Ordinal);
    }

    [Fact]
    public void ReplayIndexSlicesWithoutLookAheadAtStartIntermediateNearEndAndCompletion()
    {
        // Timeline:
        // t=10: 40/60 (Right)
        // t=40: 50/50 (Balanced)
        // t=70: 70/30 (Left) -> 1 inversion (Right -> Balanced -> Left)
        // t=100: 20/80 (Right) -> 2 inversions, max advantage = 60 p.p. (Right)
        var samples = new List<ArenaPressureObservedSample>
        {
            new(10, BaseUtc.AddSeconds(10), 40, 60),
            new(40, BaseUtc.AddSeconds(40), 50, 50),
            new(70, BaseUtc.AddSeconds(70), 70, 30),
            new(100, BaseUtc.AddSeconds(100), 20, 80)
        };

        var index = ArenaPressureReplayIndex.Build(samples);
        Assert.Equal(4, index.Count);

        // 1. Before first observation (t=0): no extrapolation, unavailable stats
        var atStart = index.EvaluateAt(0d, baseHistoryIsPartial: false);
        Assert.False(atStart.Dominance.IsAvailable);
        Assert.False(atStart.Summary.IsAvailable);
        Assert.Equal(0, atStart.ValidObservationCount);
        Assert.True(atStart.Summary.IsPartialHistory);

        // 2. Exactly at first observation (t=10): 1 valid observation, 0s covered
        var atFirst = index.EvaluateAt(10d, baseHistoryIsPartial: false);
        Assert.False(atFirst.Dominance.IsAvailable);
        Assert.True(atFirst.Summary.IsAvailable);
        Assert.Equal(1, atFirst.ValidObservationCount);
        Assert.Equal(40, atFirst.Summary.MaxLeftPressure);
        Assert.Equal(60, atFirst.Summary.MaxRightPressure);
        Assert.Equal(20, atFirst.Summary.MaxAdvantagePoints);
        Assert.Equal("right", atFirst.Summary.MaxAdvantageSide);
        Assert.Equal(0, atFirst.Summary.DominanceInversions);
        Assert.True(atFirst.Summary.IsPartialHistory);

        // 3. Intermediate point (t=55): [10,40)=30s Right(40), [40,55)=15s Balanced(50).
        // Must NOT include t=70 (70/30) or t=100 (20/80)!
        var mid = index.EvaluateAt(55d, baseHistoryIsPartial: false);
        Assert.True(mid.Dominance.IsAvailable);
        Assert.Equal(0, mid.Dominance.LeftPercent);
        Assert.Equal(33, mid.Dominance.BalancedPercent);
        Assert.Equal(67, mid.Dominance.RightPercent);
        Assert.Equal(45d, mid.Dominance.CoveredSeconds);
        Assert.Equal(2, mid.ValidObservationCount);
        Assert.Equal(50, mid.Summary.MaxLeftPressure);
        Assert.Equal(60, mid.Summary.MaxRightPressure);
        Assert.Equal(20, mid.Summary.MaxAdvantagePoints);
        Assert.Equal("right", mid.Summary.MaxAdvantageSide);
        Assert.Equal(0, mid.Summary.DominanceInversions);
        Assert.True(mid.Summary.IsPartialHistory);

        // 4. Near end (t=85): [10,40)=30s Right(40), [40,70)=30s Bal(50), [70,85)=15s Left(70)
        // Must NOT include t=100 (20/80, 60 p.p.) yet!
        var nearEnd = index.EvaluateAt(85d, baseHistoryIsPartial: false);
        Assert.Equal(3, nearEnd.ValidObservationCount);
        Assert.Equal(75d, nearEnd.Dominance.CoveredSeconds);
        Assert.Equal(20, nearEnd.Dominance.LeftPercent);
        Assert.Equal(40, nearEnd.Dominance.BalancedPercent);
        Assert.Equal(40, nearEnd.Dominance.RightPercent);
        Assert.Equal(70, nearEnd.Summary.MaxLeftPressure);
        Assert.Equal(40, nearEnd.Summary.MaxAdvantagePoints);
        Assert.Equal("left", nearEnd.Summary.MaxAdvantageSide);
        Assert.Equal(1, nearEnd.Summary.DominanceInversions);
        Assert.True(nearEnd.Summary.IsPartialHistory);

        // 5. At completion (t=100) and beyond (t=120 -> no extrapolation past last sample!):
        // Matches full ComputeDominance / ComputeSummary bit-for-bit.
        var atEnd = index.EvaluateAt(100d, baseHistoryIsPartial: false);
        var beyondEnd = index.EvaluateAt(120d, baseHistoryIsPartial: false);
        var fullDom = ArenaPressureDashboardAnalytics.ComputeDominance(samples);
        var fullSum = ArenaPressureDashboardAnalytics.ComputeSummary(samples, isPartialHistory: false);

        Assert.Equal(fullDom, atEnd.Dominance);
        Assert.Equal(fullSum, atEnd.Summary);
        Assert.Equal(fullDom, beyondEnd.Dominance);
        Assert.Equal(fullSum, beyondEnd.Summary);
        Assert.Equal(2, atEnd.Summary.DominanceInversions);
        Assert.Equal(60, atEnd.Summary.MaxAdvantagePoints);
        Assert.Equal("right", atEnd.Summary.MaxAdvantageSide);
        Assert.False(atEnd.Summary.IsPartialHistory);

        // 6. Seek backward from t=100 -> t=55 produces exact same deterministic slice as forward seek
        var seekBack = index.EvaluateAt(55d, baseHistoryIsPartial: false);
        Assert.Equal(mid, seekBack);
    }

    [Fact]
    public void ReplayIndexPreservesPartialHistoryFlagAtCompletionWhenBaseHistoryIsPartial()
    {
        var samples = new List<ArenaPressureObservedSample>
        {
            new(120, BaseUtc.AddSeconds(120), 60, 40),
            new(240, BaseUtc.AddSeconds(240), 55, 45)
        };

        var index = ArenaPressureReplayIndex.Build(samples);
        var completed = index.EvaluateAt(240d, baseHistoryIsPartial: true);
        Assert.True(completed.Dominance.IsAvailable);
        Assert.True(completed.Summary.IsPartialHistory);
        Assert.Equal(120d, completed.Dominance.CoveredSeconds);
    }

    private static string ResolveWebRoot()
    {
        var directory = new DirectoryInfo(AppContext.BaseDirectory);
        while (directory is not null)
        {
            var candidate = Path.Combine(directory.FullName, "CriptoVersus");
            if (File.Exists(Path.Combine(candidate, "i18n.en-US.json")))
                return candidate;

            directory = directory.Parent;
        }

        throw new DirectoryNotFoundException("Could not locate CriptoVersus web root.");
    }
}
