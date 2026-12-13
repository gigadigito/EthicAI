using BLL.NFTFutebol;
using DAL.NftFutebol;
using Xunit;

namespace CriptoVersus.Worker.Tests;

public sealed class CandleBattlesRecoveryTests
{
    private static readonly DateTime Now = new(2026, 12, 13, 12, 0, 0, DateTimeKind.Utc);

    [Theory]
    [InlineData(false, 10, 120)]
    [InlineData(true, 60, 900)]
    public void BackoffIncreasesUpToItsLimit(bool invalidData, int initial, int maximum)
    {
        var recovery = new CandleBattlesRecovery();
        var retry = recovery.Defer(1, Now, invalidData);
        Assert.Equal(Now.AddSeconds(initial), retry.DueUtc);
        Assert.Equal(new[] { 1 }, recovery.CoolingDown(retry.DueUtc.AddTicks(-1)));
        Assert.Empty(recovery.CoolingDown(retry.DueUtc));
        Assert.Equal(retry.DueUtc.AddSeconds(initial * 2),
            recovery.Defer(1, retry.DueUtc, invalidData).DueUtc);

        for (var i = 0; i < 20; i++)
            retry = recovery.Defer(1, retry.DueUtc, invalidData);

        Assert.Equal(retry.DueUtc.AddSeconds(maximum),
            recovery.Defer(1, retry.DueUtc, invalidData).DueUtc);
    }

    [Fact]
    public void AHealthyMatchCanRunAndASuccessfulRetryResetsBackoff()
    {
        var recovery = new CandleBattlesRecovery();
        var retry = recovery.Defer(1, Now, true);
        recovery.Defer(2, Now, false);

        Assert.Equal(new[] { 1 }, recovery.CoolingDown(Now.AddSeconds(10)));
        Assert.True(recovery.Clear(2));
        Assert.Equal(1, recovery.Defer(2, Now.AddSeconds(10), false).Failures);
        Assert.Empty(recovery.CoolingDown(retry.DueUtc));
        Assert.True(recovery.Clear(1));
        Assert.Equal(1, recovery.Defer(1, retry.DueUtc, true).Failures);
    }

    [Fact]
    public void WorkerRestartMakesDeferredMatchesEligibleAgain()
    {
        var previousWorker = new CandleBattlesRecovery();
        previousWorker.Defer(1, Now, true);
        previousWorker.Defer(2, Now, false);

        Assert.Equal(2, previousWorker.CoolingDown(Now).Length);
        Assert.Empty(new CandleBattlesRecovery().CoolingDown(Now));
    }

    [Fact]
    public void SuspendedHistoryRemainsDeferredAcrossRestartAndBecomesEligibleAtRecheck()
    {
        var suspended = new CandleBattlesState
        {
            MatchId = 1, UpdatedAtUtc = Now, Status = CandleBattlesState.RecoverySuspended
        };
        var states = new[] { suspended, new CandleBattlesState { MatchId = 2 } }.AsQueryable();
        var recheck = Now + CandleBattlesRecovery.HistoricalRecheckInterval;

        Assert.Equal(2, Assert.Single(CandleBattlesRecovery.EligibleStates(states, recheck.AddTicks(-1))).MatchId);
        Assert.Equal(2, CandleBattlesRecovery.EligibleStates(states, recheck).Count());
        Assert.Equal("market-unavailable", suspended.PublicStatus);
    }
}
