using CriptoVersus.Web.Services;
using Microsoft.AspNetCore.Http;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.FileProviders;
using Microsoft.Extensions.Hosting;

namespace EthicAI.test;

public sealed class CandleBattleArcadeTurboAccessTests
{
    [Fact]
    public async Task MockCandleBattleDataSource_GeneratesDeterministicSyntheticMoneyFlowOnlyForValidScenarios()
    {
        var scenariosDir = LocateScenariosDirectory();
        var catalog = new CandleBattleScenarioCatalog(scenariosDir);
        var mock = new MockCandleBattleDataSource(catalog, new TestEnvironment(Environments.Development));

        var complete = catalog.FindByKey("complete-match")
            ?? catalog.Scenarios.First(s => s.Finished);

        var detail = await mock.GetArcadeTurboDetailAsync(complete.MatchId, "pt-BR", true, CancellationToken.None);
        Assert.NotNull(detail);
        Assert.Equal(complete.MatchId, detail.MatchId);
        Assert.Equal(complete.Rounds.Count, detail.ExpectedConfrontations);
        Assert.False(detail.CanPost);
        Assert.NotNull(detail.MoneyFlowCoverage);
        Assert.True(detail.MoneyFlowCoverage!.IsSyntheticFixture);

        var history = await mock.GetMoneyFlowHistoryAsync(complete.MatchId, 1000, CancellationToken.None);
        Assert.NotNull(history);
        Assert.True(history.Coverage.Available);
        Assert.True(history.Coverage.IsSyntheticFixture);
        Assert.Null(history.Coverage.UnavailableReason);
        Assert.True(history.Coverage.LeftBatches > 0);
        Assert.True(history.Coverage.RightBatches > 0);
        Assert.True(history.Coverage.BuyBatches > 0);
        Assert.True(history.Coverage.SellBatches > 0);
        Assert.Equal(complete.Rounds.Count, history.Coverage.CoveredRoundCount);
        Assert.NotEmpty(history.Batches);

        var waiting = catalog.FindByKey("waiting-start");
        if (waiting is not null)
        {
            var waitingHistory = await mock.GetMoneyFlowHistoryAsync(waiting.MatchId, 1000, CancellationToken.None);
            Assert.NotNull(waitingHistory);
            Assert.False(waitingHistory.Coverage.Available);
            Assert.True(waitingHistory.Coverage.IsSyntheticFixture);
            Assert.Empty(waitingHistory.Batches);
        }

        Assert.Null(await mock.GetMoneyFlowHistoryAsync(999999, 1000, CancellationToken.None));
    }

    [Fact]
    public void MockCandleBattleDataSource_RefusesNonDevelopmentEnvironment()
    {
        var catalog = new CandleBattleScenarioCatalog(LocateScenariosDirectory());
        Assert.Throws<InvalidOperationException>(() =>
            new MockCandleBattleDataSource(catalog, new TestEnvironment(Environments.Production)));
    }

    [Fact]
    public void ArcadeTurboCaptureAuth_FailsClosedInProductionWithoutExactHeader()
    {
        var cfg = new ConfigurationBuilder()
            .AddInMemoryCollection(new Dictionary<string, string?>
            {
                [ArenaPressureCaptureAccess.EnabledKey] = "true",
                [ArenaPressureCaptureAccess.AccessKey] = "secret-turbo-key"
            })
            .Build();
        var prod = new TestEnvironment(Environments.Production);

        var unauthorized = new DefaultHttpContext();
        unauthorized.Request.QueryString = new QueryString("?mode=arcadeTurboCapture");
        Assert.False(ArenaPressureCaptureAccess.IsAuthorized(unauthorized, prod, cfg));

        var authorized = new DefaultHttpContext();
        authorized.Request.QueryString = new QueryString("?mode=arcadeTurboCapture");
        authorized.Request.Headers[ArenaPressureCaptureAccess.HeaderName] = "secret-turbo-key";
        Assert.True(ArenaPressureCaptureAccess.IsAuthorized(authorized, prod, cfg));
    }

    private static string LocateScenariosDirectory()
    {
        var current = new DirectoryInfo(AppContext.BaseDirectory);
        while (current is not null)
        {
            var candidate = Path.Combine(current.FullName, "CriptoVersus", CandleBattleScenarioCatalog.DefaultFolder);
            if (Directory.Exists(candidate))
                return candidate;
            current = current.Parent;
        }
        throw new DirectoryNotFoundException("Could not locate CriptoVersus/mock-data/candle-battles/scenarios.");
    }

    private sealed class TestEnvironment(string environmentName) : IHostEnvironment
    {
        public string EnvironmentName { get; set; } = environmentName;
        public string ApplicationName { get; set; } = "Tests";
        public string ContentRootPath { get; set; } = AppContext.BaseDirectory;
        public IFileProvider ContentRootFileProvider { get; set; } = new NullFileProvider();
    }
}
