using CriptoVersus.Web.Services;
using DTOs;

public class ArenaPressureLifecycleTests
{
    private static readonly DateTimeOffset Now = new(2026, 11, 20, 12, 0, 0, TimeSpan.Zero);

    [Fact]
    public void CountdownUsesOfficialDeadlineAndClampsAtZero()
    {
        Assert.Equal("90:00", ArenaPressureLifecycle.Clock(Now.AddMinutes(90).UtcDateTime, Now));
        Assert.Equal("00:00", ArenaPressureLifecycle.Clock(Now.AddSeconds(-1).UtcDateTime, Now));
    }

    [Fact]
    public void CountdownFollowsConfiguredMatchDuration()
    {
        var start = Now.UtcDateTime;
        Assert.Equal("45:00", ArenaPressureLifecycle.Clock(start.AddMinutes(45), Now));
        Assert.Equal("05:00", ArenaPressureLifecycle.Clock(start.AddMinutes(45), Now.AddMinutes(40)));
        Assert.Equal("00:30", ArenaPressureLifecycle.Clock(start.AddMinutes(45), Now.AddMinutes(44).AddSeconds(30)));
    }

    [Fact]
    public void LifecycleWaitsForConfirmedEnd()
    {
        var match = new MatchDto { Status = "Ongoing", ScheduledEndTimeUtc = Now.UtcDateTime };
        Assert.Equal("processing", ArenaPressureLifecycle.State(match, Now));
        match.Status = "Completed";
        match.EndTime = Now.UtcDateTime;
        Assert.Equal("finished", ArenaPressureLifecycle.State(match, Now));
        match.Status = "Cancelled";
        Assert.Equal("cancelled", ArenaPressureLifecycle.State(match, Now));
    }

    [Fact]
    public void PendingMatchStaysWaiting()
    {
        var match = new MatchDto { Status = "Pending", StartTime = Now.AddMinutes(5).UtcDateTime };
        Assert.Equal("pending", ArenaPressureLifecycle.State(match, Now));
    }

    [Fact]
    public void OngoingMatchIsLiveBeforeTheProjectedDeadline()
    {
        var match = new MatchDto
        {
            Status = "Ongoing",
            StartTime = Now.UtcDateTime,
            ScheduledEndTimeUtc = Now.AddMinutes(90).UtcDateTime
        };
        Assert.Equal("live", ArenaPressureLifecycle.State(match, Now));
        Assert.Equal("live", ArenaPressureLifecycle.State(match, Now.AddMinutes(89)));
        Assert.Equal("processing", ArenaPressureLifecycle.State(match, Now.AddMinutes(90)));
    }

    [Theory]
    [InlineData("")]
    [InlineData("SomethingElse")]
    public void UnknownStatusNeverClaimsLiveOrFinished(string status)
    {
        var match = new MatchDto { Status = status, ScheduledEndTimeUtc = Now.AddMinutes(30).UtcDateTime };
        Assert.Equal("pending", ArenaPressureLifecycle.State(match, Now));
        match.ScheduledEndTimeUtc = Now.AddMinutes(-30).UtcDateTime;
        Assert.Equal("pending", ArenaPressureLifecycle.State(match, Now));
    }

    [Theory]
    [InlineData(1, "leftVictory")]
    [InlineData(2, "rightVictory")]
    [InlineData(null, "draw")]
    public void ResultUsesOfficialWinner(int? winner, string expected)
    {
        var match = new MatchDto { Status = "Completed", TeamAId = 1, TeamBId = 2, WinnerTeamId = winner };
        Assert.Equal(expected, ArenaPressureLifecycle.Result(match));
    }

    [Fact]
    public void FinishedWithoutConfirmedOutcomeIsResultPending()
    {
        var match = new MatchDto
        {
            Status = "Completed",
            EndTime = Now.UtcDateTime,
            TeamAId = 1,
            TeamBId = 2,
            WinnerTeamId = null,
            ScoreA = 2,
            ScoreB = 1
        };
        Assert.Equal("finished", ArenaPressureLifecycle.State(match, Now));
        Assert.Equal("resultPending", ArenaPressureLifecycle.Result(match));
    }

    [Fact]
    public void ResultIsNeverInventedBeforeCompletion()
    {
        var match = new MatchDto { Status = "Ongoing", TeamAId = 1, TeamBId = 2, WinnerTeamId = 1 };
        Assert.Equal("resultPending", ArenaPressureLifecycle.Result(match));
    }

    [Fact]
    public void ScheduledAndEffectiveEndDatesAreUtc()
    {
        var start = new DateTime(2026, 11, 20, 12, 0, 0, DateTimeKind.Unspecified);
        var scheduled = start.AddMinutes(90);
        var projected = ArenaPressureLifecycle.Utc(scheduled);
        Assert.Equal(TimeSpan.Zero, projected.Offset);
        Assert.Equal(new DateTimeOffset(2026, 11, 20, 13, 30, 0, TimeSpan.Zero), projected);
        Assert.Equal("90:00", ArenaPressureLifecycle.Clock(scheduled, Now));
    }

    [Fact]
    public void LateUpdatesKeepTheFinishedState()
    {
        var match = new MatchDto
        {
            Status = "Completed",
            StartTime = Now.AddMinutes(-90).UtcDateTime,
            ScheduledEndTimeUtc = Now.UtcDateTime,
            EndTime = Now.UtcDateTime,
            TeamAId = 1,
            TeamBId = 2,
            WinnerTeamId = 1
        };
        foreach (var later in new[] { Now.AddSeconds(1), Now.AddMinutes(5), Now.AddHours(3) })
        {
            Assert.Equal("finished", ArenaPressureLifecycle.State(match, later));
            Assert.Equal("leftVictory", ArenaPressureLifecycle.Result(match));
            Assert.Equal("00:00", ArenaPressureLifecycle.Clock(match.ScheduledEndTimeUtc, later));
        }
    }

    [Fact]
    public void SandboxClockIsDeterministic()
    {
        var simulation = new ArenaPressurePreviewSimulator();
        simulation.Advance(TimeSpan.FromSeconds(10));
        Assert.Equal(new DateTimeOffset(2026, 11, 20, 12, 0, 10, TimeSpan.Zero), simulation.NowUtc);
        simulation.Finish(1);
        Assert.Equal(simulation.NowUtc, simulation.EndUtc);
        simulation.ResetLifecycle();
        Assert.Equal("Ongoing", simulation.MatchStatus);
        Assert.Null(simulation.EndUtc);
    }

    [Fact]
    public void SandboxInitialStateAndPauseRespectSimulatedTime()
    {
        var simulation = new ArenaPressurePreviewSimulator();
        Assert.Equal(simulation.StartUtc, simulation.NowUtc);
        Assert.Equal(90, simulation.DurationMinutes);
        Assert.Equal("Ongoing", simulation.MatchStatus);
        Assert.Equal(50, simulation.LeftPercent);
        Assert.Equal(simulation.StartUtc.AddMinutes(90), simulation.NowUtc.AddMinutes(simulation.DurationMinutes));

        var before = simulation.NowUtc;
        simulation.TickOnce();
        Assert.Equal(before, simulation.NowUtc);

        simulation.Advance(TimeSpan.FromMilliseconds(ArenaPressurePreviewSimulator.TickMilliseconds));
        Assert.Equal(before.AddMilliseconds(ArenaPressurePreviewSimulator.TickMilliseconds), simulation.NowUtc);
    }

    [Fact]
    public void SandboxOutcomeScenariosMatchTheOfficialResultRules()
    {
        var simulation = new ArenaPressurePreviewSimulator();
        var match = () => new MatchDto
        {
            Status = simulation.MatchStatus,
            StartTime = simulation.StartUtc.UtcDateTime,
            ScheduledEndTimeUtc = simulation.StartUtc.AddMinutes(simulation.DurationMinutes).UtcDateTime,
            EndTime = simulation.EndUtc?.UtcDateTime,
            TeamAId = 1,
            TeamBId = 2,
            WinnerTeamId = simulation.WinnerSide switch { 0 => 1, 1 => 2, _ => null },
            ScoreA = simulation.ScoreA,
            ScoreB = simulation.ScoreB
        };

        simulation.Finish(0);
        Assert.Equal("finished", ArenaPressureLifecycle.State(match(), simulation.NowUtc));
        Assert.Equal("leftVictory", ArenaPressureLifecycle.Result(match()));

        simulation.Finish(1);
        Assert.Equal("rightVictory", ArenaPressureLifecycle.Result(match()));

        simulation.Finish(null);
        Assert.Equal("draw", ArenaPressureLifecycle.Result(match()));

        simulation.Cancel();
        Assert.Equal("cancelled", ArenaPressureLifecycle.State(match(), simulation.NowUtc));

        simulation.Pending();
        Assert.Equal("pending", ArenaPressureLifecycle.State(match(), simulation.NowUtc));
    }

    [Theory]
    [InlineData("PAXG/USDT", "PAXG")]
    [InlineData("ANTB/USDT", "ANTB")]
    [InlineData("PAXG / USDT", "PAXG")]
    [InlineData("ANTBUSDT", "ANTB")]
    [InlineData("BTC", "BTC")]
    [InlineData("", "--")]
    [InlineData("   ", "--")]
    [InlineData(null, "--")]
    public void FormatDisplaySymbolNormalizesCompetitorBaseSymbol(string? raw, string expected)
    {
        Assert.Equal(expected, ArenaPressureLifecycle.FormatDisplaySymbol(raw));
    }

    [Fact]
    public void FormatResultTextUsesDynamicCompetitorSymbolsAndPreservesDraws()
    {
        var webRoot = ResolveWebRoot();
        using var enJson = System.Text.Json.JsonDocument.Parse(File.ReadAllText(Path.Combine(webRoot, "i18n.en-US.json")));
        var arenaPressure = enJson.RootElement.GetProperty("arenaPressure");
        string TranslateEn(string key) => arenaPressure.GetProperty(key).GetString()!;

        var match46156RightWin = new MatchDto
        {
            MatchId = 46156,
            Status = "Completed",
            TeamAId = 1,
            TeamBId = 2,
            TeamA = "PAXG/USDT",
            TeamB = "ANTB/USDT",
            WinnerTeamId = 2
        };
        Assert.Equal(
            "ANTB WIN",
            ArenaPressureLifecycle.FormatResultText(
                ArenaPressureLifecycle.Result(match46156RightWin),
                TranslateEn("winner"),
                match46156RightWin.TeamA,
                match46156RightWin.TeamB,
                TranslateEn));

        var match46156LeftWin = new MatchDto
        {
            MatchId = 46156,
            Status = "Completed",
            TeamAId = 1,
            TeamBId = 2,
            TeamA = "PAXG/USDT",
            TeamB = "ANTB/USDT",
            WinnerTeamId = 1
        };
        Assert.Equal(
            "PAXG WIN",
            ArenaPressureLifecycle.FormatResultText(
                ArenaPressureLifecycle.Result(match46156LeftWin),
                TranslateEn("winner"),
                match46156LeftWin.TeamA,
                match46156LeftWin.TeamB,
                TranslateEn));

        var drawMatch = new MatchDto
        {
            Status = "Completed",
            TeamAId = 1,
            TeamBId = 2,
            TeamA = "BTCUSDT",
            TeamB = "ETHUSDT",
            WinnerTeamId = null,
            ScoreA = 2,
            ScoreB = 2
        };
        Assert.Equal(
            "DRAW",
            ArenaPressureLifecycle.FormatResultText(
                ArenaPressureLifecycle.Result(drawMatch),
                TranslateEn("winner"),
                drawMatch.TeamA,
                drawMatch.TeamB,
                TranslateEn));

        var pendingMatch = new MatchDto { Status = "Ongoing", TeamA = "SOL/USDT", TeamB = "XRP/USDT" };
        Assert.Equal(
            "RESULT PENDING",
            ArenaPressureLifecycle.FormatResultText(
                ArenaPressureLifecycle.Result(pendingMatch),
                TranslateEn("winner"),
                pendingMatch.TeamA,
                pendingMatch.TeamB,
                TranslateEn));

        Assert.Equal(
            "ANTB VENCE",
            ArenaPressureLifecycle.FormatResultText(
                "rightVictory",
                "{symbol} VENCE",
                "PAXG/USDT",
                "ANTB/USDT",
                _ => "ENCERRADA"));

        Assert.Equal(
            "FINISHED",
            ArenaPressureLifecycle.FormatResultText(
                "rightVictory",
                "{symbol} WIN",
                "PAXG/USDT",
                null,
                TranslateEn));
    }

    [Fact]
    public void AllNineCulturesDefineDynamicWinnerTemplateWithoutLegacyOilOrLemonLabels()
    {
        var webRoot = ResolveWebRoot();
        var files = new[]
        {
            "i18n.en-US.json", "i18n.pt-BR.json", "i18n.zh-CN.json",
            "i18n.es-ES.json", "i18n.fr-FR.json", "i18n.de-DE.json",
            "i18n.it-IT.json", "i18n.ja-JP.json", "i18n.hi-IN.json"
        };

        foreach (var file in files)
        {
            using var doc = System.Text.Json.JsonDocument.Parse(File.ReadAllText(Path.Combine(webRoot, file)));
            var block = doc.RootElement.GetProperty("arenaPressure");
            Assert.False(block.TryGetProperty("leftVictory", out _), $"{file} still contains leftVictory");
            Assert.False(block.TryGetProperty("rightVictory", out _), $"{file} still contains rightVictory");
            var winner = block.GetProperty("winner").GetString();
            Assert.False(string.IsNullOrWhiteSpace(winner), $"{file} has empty winner template");
            Assert.Contains("{symbol}", winner, StringComparison.Ordinal);
        }
    }

    [Fact]
    public void PresentationModeSeparatesLiveFromReplayAcrossAllOfficialStatuses()
    {
        var pending = new MatchDto { Status = "Pending", StartTime = Now.AddMinutes(5).UtcDateTime };
        Assert.Equal(ArenaPressurePresentationMode.Waiting, ArenaPressureLifecycle.ResolvePresentationMode(pending, Now, hasValidHistory: true));
        Assert.False(ArenaPressureLifecycle.IsReplayEligible(pending, Now));
        Assert.False(ArenaPressureLifecycle.CanUseReplay(pending, Now, hasValidHistory: true));
        Assert.False(ArenaPressureLifecycle.ShowReplayControls(pending, Now, hasValidHistory: true, videoCapture: false, previewMode: false));

        var newlyStarted = new MatchDto
        {
            Status = "Ongoing",
            StartTime = Now.UtcDateTime,
            ScheduledEndTimeUtc = Now.AddMinutes(90).UtcDateTime
        };
        Assert.Equal(ArenaPressurePresentationMode.Live, ArenaPressureLifecycle.ResolvePresentationMode(newlyStarted, Now, hasValidHistory: true));
        Assert.False(ArenaPressureLifecycle.IsReplayEligible(newlyStarted, Now));
        Assert.False(ArenaPressureLifecycle.ShowReplayControls(newlyStarted, Now, hasValidHistory: true, videoCapture: false, previewMode: false));

        var elapsed30Min = new MatchDto
        {
            Status = "Ongoing",
            StartTime = Now.AddMinutes(-30).UtcDateTime,
            ScheduledEndTimeUtc = Now.AddMinutes(60).UtcDateTime
        };
        Assert.Equal(ArenaPressurePresentationMode.Live, ArenaPressureLifecycle.ResolvePresentationMode(elapsed30Min, Now, hasValidHistory: true));
        Assert.False(ArenaPressureLifecycle.ShowReplayControls(elapsed30Min, Now, hasValidHistory: true, videoCapture: false, previewMode: false));

        var processing = new MatchDto
        {
            Status = "Ongoing",
            StartTime = Now.AddMinutes(-90).UtcDateTime,
            ScheduledEndTimeUtc = Now.UtcDateTime
        };
        Assert.Equal(ArenaPressurePresentationMode.Processing, ArenaPressureLifecycle.ResolvePresentationMode(processing, Now, hasValidHistory: true));
        Assert.False(ArenaPressureLifecycle.IsReplayEligible(processing, Now));
        Assert.False(ArenaPressureLifecycle.ShowReplayControls(processing, Now, hasValidHistory: true, videoCapture: false, previewMode: false));

        var completedWithoutEndTime = new MatchDto { Status = "Completed", EndTime = null };
        Assert.Equal(ArenaPressurePresentationMode.Processing, ArenaPressureLifecycle.ResolvePresentationMode(completedWithoutEndTime, Now, hasValidHistory: true));
        Assert.False(ArenaPressureLifecycle.IsReplayEligible(completedWithoutEndTime, Now));

        var finishedWithHistory = new MatchDto
        {
            Status = "Completed",
            StartTime = Now.AddMinutes(-90).UtcDateTime,
            EndTime = Now.UtcDateTime,
            TeamAId = 1,
            TeamBId = 2,
            WinnerTeamId = 1
        };
        Assert.Equal(ArenaPressurePresentationMode.Replay, ArenaPressureLifecycle.ResolvePresentationMode(finishedWithHistory, Now, hasValidHistory: true));
        Assert.True(ArenaPressureLifecycle.IsReplayEligible(finishedWithHistory, Now));
        Assert.True(ArenaPressureLifecycle.CanUseReplay(finishedWithHistory, Now, hasValidHistory: true));
        Assert.True(ArenaPressureLifecycle.ShowReplayControls(finishedWithHistory, Now, hasValidHistory: true, videoCapture: false, previewMode: false));
        Assert.False(ArenaPressureLifecycle.ShowReplayControls(finishedWithHistory, Now, hasValidHistory: true, videoCapture: true, previewMode: false));
        Assert.False(ArenaPressureLifecycle.ShowReplayControls(finishedWithHistory, Now, hasValidHistory: true, videoCapture: false, previewMode: true));

        Assert.Equal(ArenaPressurePresentationMode.FinalState, ArenaPressureLifecycle.ResolvePresentationMode(finishedWithHistory, Now, hasValidHistory: false));
        Assert.True(ArenaPressureLifecycle.IsReplayEligible(finishedWithHistory, Now));
        Assert.False(ArenaPressureLifecycle.CanUseReplay(finishedWithHistory, Now, hasValidHistory: false));
        Assert.False(ArenaPressureLifecycle.ShowReplayControls(finishedWithHistory, Now, hasValidHistory: false, videoCapture: false, previewMode: false));

        var cancelled = new MatchDto { Status = "Cancelled", EndTime = Now.UtcDateTime };
        Assert.Equal(ArenaPressurePresentationMode.Cancelled, ArenaPressureLifecycle.ResolvePresentationMode(cancelled, Now, hasValidHistory: true));
        Assert.False(ArenaPressureLifecycle.IsReplayEligible(cancelled, Now));
        Assert.False(ArenaPressureLifecycle.ShowReplayControls(cancelled, Now, hasValidHistory: true, videoCapture: false, previewMode: false));
    }

    [Fact]
    public void HasValidReplayHistoryRejectsSinglePointAndZeroSpanTimelines()
    {
        Assert.False(ArenaPressureSource.HasValidReplayHistory(null));
        Assert.False(ArenaPressureSource.HasValidReplayHistory([]));
        Assert.False(ArenaPressureSource.HasValidReplayHistory([new ArenaPressureHistoryPoint(0d, 55)]));
        Assert.False(ArenaPressureSource.HasValidReplayHistory([
            new ArenaPressureHistoryPoint(0d, 50),
            new ArenaPressureHistoryPoint(0d, 60)
        ]));
        Assert.True(ArenaPressureSource.HasValidReplayHistory([
            new ArenaPressureHistoryPoint(0d, 50),
            new ArenaPressureHistoryPoint(12.5d, 64)
        ]));

        var match = new MatchDto
        {
            MatchId = 100,
            TeamA = "BTCUSDT",
            TeamB = "ETHUSDT",
            TeamAId = 1,
            TeamBId = 2,
            Status = "Completed",
            StartTime = Now.AddMinutes(-30).UtcDateTime,
            EndTime = Now.UtcDateTime,
            ScoreA = 2,
            ScoreB = 1
        };
        var singleFallback = ArenaPressureSource.BuildHistory(match, [], []);
        Assert.Single(singleFallback);
        Assert.False(ArenaPressureSource.HasValidReplayHistory(singleFallback));

        var withHistory = ArenaPressureSource.BuildHistory(
            match,
            [
                new MatchScoreEventDto { MatchScoreEventId = 1, EventSequence = 1, TeamId = 1, TeamSymbol = "BTCUSDT", Points = 1, EventTimeUtc = Now.AddMinutes(-20).UtcDateTime },
                new MatchScoreEventDto { MatchScoreEventId = 2, EventSequence = 2, TeamId = 1, TeamSymbol = "BTCUSDT", Points = 1, EventTimeUtc = Now.AddMinutes(-10).UtcDateTime }
            ],
            []);
        Assert.True(ArenaPressureSource.HasValidReplayHistory(withHistory));
    }

    [Fact]
    public void LiveToFinishedTransitionShowsFinalStateUntilConsolidatedHistoryUnlocksReplay()
    {
        var match = new MatchDto
        {
            Status = "Ongoing",
            StartTime = Now.AddMinutes(-30).UtcDateTime,
            ScheduledEndTimeUtc = Now.AddMinutes(60).UtcDateTime
        };

        Assert.Equal(ArenaPressurePresentationMode.Live, ArenaPressureLifecycle.ResolvePresentationMode(match, Now, hasValidHistory: false));
        Assert.False(ArenaPressureLifecycle.ShowReplayControls(match, Now, hasValidHistory: false, videoCapture: false, previewMode: false));

        // Match completes while history is still consolidating: final state stays visible, replay controls hidden.
        match.Status = "Completed";
        match.EndTime = Now.UtcDateTime;
        match.TeamAId = 1;
        match.TeamBId = 2;
        match.WinnerTeamId = 2;
        Assert.Equal(ArenaPressurePresentationMode.FinalState, ArenaPressureLifecycle.ResolvePresentationMode(match, Now, hasValidHistory: false));
        Assert.False(ArenaPressureLifecycle.ShowReplayControls(match, Now, hasValidHistory: false, videoCapture: false, previewMode: false));

        // Once consolidated history is valid, replay controls become available.
        Assert.Equal(ArenaPressurePresentationMode.Replay, ArenaPressureLifecycle.ResolvePresentationMode(match, Now, hasValidHistory: true));
        Assert.True(ArenaPressureLifecycle.ShowReplayControls(match, Now, hasValidHistory: true, videoCapture: false, previewMode: false));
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
