using System.Text.Json;
using BLL.FuturesMultiverse;
using CriptoVersus.API.Controllers;
using CriptoVersus.API.Hubs;
using CriptoVersus.API.Services;
using DAL.NftFutebol;
using DTOs;
using EthicAI.EntityModel;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;
using Microsoft.AspNetCore.SignalR;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Caching.Memory;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.Options;
using static CriptoVersus.API.Tests.ApiAuthorizationTestHarness;

namespace CriptoVersus.API.Tests;

public sealed class FuturesMultiverseApiTests
{
    private static readonly DateTime BaseTimeUtc = new(2026, 06, 15, 15, 00, 00, DateTimeKind.Utc);

    [Fact]
    public async Task GetLatest_ReturnsNormalizedContractAndRemainsStrictlyReadOnly()
    {
        var dbName = $"fm-api-{Guid.NewGuid():N}";
        await using var db = CreateDbContext(dbName);
        SeedMatch(db, 47537, "SKY", "QTUM", MatchStatus.Ongoing);
        SeedForecast(db, 1001, 47537, "SKY", "QTUM", "live", BaseTimeUtc, winsA: 5900, winsB: 3600, draws: 500, withOutcome: true);

        using var memoryCache = new MemoryCache(new MemoryCacheOptions());
        var cacheState = new FuturesMultiverseCache();
        var controller = CreateController(db, memoryCache, cacheState);

        var action = await controller.GetLatest(47537, CancellationToken.None);
        var ok = Assert.IsType<OkObjectResult>(action.Result);
        var dto = Assert.IsType<FuturesMultiverseDto>(ok.Value);

        Assert.True(dto.Available);
        Assert.Equal("live", dto.SourceType);
        Assert.False(dto.IsBacktest);
        Assert.Equal("SKY", dto.AssetA);
        Assert.Equal("QTUM", dto.AssetB);
        Assert.Equal(10_000, dto.WinsA + dto.WinsB + dto.Draws);
        Assert.InRange(dto.ProbabilityA, 0.0, 1.0);
        Assert.InRange(dto.ProbabilityB, 0.0, 1.0);
        Assert.InRange(dto.ProbabilityDraw, 0.0, 1.0);
        Assert.Equal(0.59, dto.ProbabilityA, precision: 6);
        Assert.Equal("SKY", dto.Favorite);
        Assert.NotNull(dto.Outcome);
        Assert.Equal("private, max-age=10", controller.Response.Headers.CacheControl.ToString());

        // Verify JSON contract serialization with standard ASP.NET Web camelCase defaults.
        var json = JsonSerializer.Serialize(dto, new JsonSerializerOptions(JsonSerializerDefaults.Web));
        using var doc = JsonDocument.Parse(json);
        var root = doc.RootElement;
        Assert.Equal(47537, root.GetProperty("matchId").GetInt32());
        Assert.Equal(0.59, root.GetProperty("probabilityA").GetDouble(), precision: 6);
        Assert.Equal("SKY", root.GetProperty("favorite").GetString());
        Assert.True(root.TryGetProperty("correlation", out _));
        Assert.True(root.TryGetProperty("generatedAtUtc", out _));
        Assert.True(root.TryGetProperty("targetAtUtc", out _));
        Assert.True(root.TryGetProperty("modelVersion", out _));
        Assert.Equal("asset_a", root.GetProperty("outcome").GetProperty("observedOutcome").GetString());

        // Querying API never writes additional forecasts or outcomes.
        Assert.Equal(1, await db.FuturesMultiverseForecast.CountAsync());
        Assert.Equal(1, await db.FuturesMultiverseOutcome.CountAsync());
    }

    [Fact]
    public async Task GetHistory_ReturnsChronologicalLatestSnapshots()
    {
        var dbName = $"fm-api-{Guid.NewGuid():N}";
        await using var db = CreateDbContext(dbName);
        SeedMatch(db, 47538, "SKY", "QTUM", MatchStatus.Ongoing);
        SeedForecast(db, 2001, 47538, "SKY", "QTUM", "live", BaseTimeUtc.AddMinutes(-180), winsA: 5100, winsB: 4100, draws: 800);
        SeedForecast(db, 2002, 47538, "SKY", "QTUM", "live", BaseTimeUtc.AddMinutes(-120), winsA: 5500, winsB: 3800, draws: 700);
        SeedForecast(db, 2003, 47538, "SKY", "QTUM", "live", BaseTimeUtc.AddMinutes(-60), winsA: 5900, winsB: 3600, draws: 500);

        using var memoryCache = new MemoryCache(new MemoryCacheOptions());
        var controller = CreateController(db, memoryCache, new FuturesMultiverseCache());

        var action = await controller.GetHistory(47538, take: 2, CancellationToken.None);
        var ok = Assert.IsType<OkObjectResult>(action.Result);
        var history = Assert.IsType<FuturesMultiverseHistoryDto>(ok.Value);

        Assert.Equal(2, history.Forecasts.Count);
        Assert.Equal(2002, history.Forecasts[0].ForecastId);
        Assert.Equal(2003, history.Forecasts[1].ForecastId);
        Assert.True(history.Forecasts[0].GeneratedAtUtc < history.Forecasts[1].GeneratedAtUtc);
    }

    [Fact]
    public async Task GetLatest_FinishedMatchUsesLiveFirstElseBacktestElseExplicitUnavailable()
    {
        var dbName = $"fm-api-{Guid.NewGuid():N}";
        await using var db = CreateDbContext(dbName);
        SeedMatch(db, 47540, "SKY", "QTUM", MatchStatus.Completed);
        SeedMatch(db, 47541, "BTC", "ETH", MatchStatus.Completed);
        SeedMatch(db, 47542, "ADA", "SOL", MatchStatus.Completed);
        SeedMatch(db, 47543, "XRP", "DOGE", MatchStatus.Ongoing);

        SeedForecast(db, 3001, 47540, "SKY", "QTUM", "live", BaseTimeUtc.AddMinutes(-90), winsA: 6100, winsB: 3100, draws: 800);
        SeedForecast(db, 3002, 47540, "SKY", "QTUM", "backtest", BaseTimeUtc.AddMinutes(-80), winsA: 4000, winsB: 5000, draws: 1000);
        SeedForecast(db, 3003, 47541, "BTC", "ETH", "backtest", BaseTimeUtc.AddMinutes(-90), winsA: 5200, winsB: 4000, draws: 800);

        using var memoryCache = new MemoryCache(new MemoryCacheOptions());
        var controller = CreateController(db, memoryCache, new FuturesMultiverseCache());

        var liveFinished = Assert.IsType<FuturesMultiverseDto>(Assert.IsType<OkObjectResult>((await controller.GetLatest(47540)).Result).Value);
        Assert.True(liveFinished.Available);
        Assert.False(liveFinished.IsBacktest);
        Assert.Equal("live", liveFinished.SourceType);

        var backtestFinished = Assert.IsType<FuturesMultiverseDto>(Assert.IsType<OkObjectResult>((await controller.GetLatest(47541)).Result).Value);
        Assert.True(backtestFinished.Available);
        Assert.True(backtestFinished.IsFinished);
        Assert.True(backtestFinished.IsBacktest);
        Assert.Equal("backtest", backtestFinished.SourceType);

        var noHistory = Assert.IsType<FuturesMultiverseDto>(Assert.IsType<OkObjectResult>((await controller.GetLatest(47542)).Result).Value);
        Assert.False(noHistory.Available);
        Assert.True(noHistory.IsFinished);
        Assert.Equal("no_historical_forecast", noHistory.UnavailableReason);

        var noLiveYet = Assert.IsType<FuturesMultiverseDto>(Assert.IsType<OkObjectResult>((await controller.GetLatest(47543)).Result).Value);
        Assert.False(noLiveYet.Available);
        Assert.False(noLiveYet.IsFinished);
        Assert.Equal("no_forecast_yet", noLiveYet.UnavailableReason);
        Assert.Equal("no-store, no-cache", controller.Response.Headers.CacheControl.ToString());
    }

    [Fact]
    public async Task GetLatest_CachesAndInvalidatesViaDashboardNotifyController()
    {
        var dbName = $"fm-api-{Guid.NewGuid():N}";
        await using var db = CreateDbContext(dbName);
        SeedMatch(db, 47550, "SKY", "QTUM", MatchStatus.Ongoing);
        SeedForecast(db, 4001, 47550, "SKY", "QTUM", "live", BaseTimeUtc.AddMinutes(-2), winsA: 5900, winsB: 3600, draws: 500);

        using var memoryCache = new MemoryCache(new MemoryCacheOptions());
        var cacheState = new FuturesMultiverseCache();
        var controller = CreateController(db, memoryCache, cacheState);

        var first = Assert.IsType<FuturesMultiverseDto>(Assert.IsType<OkObjectResult>((await controller.GetLatest(47550)).Result).Value);
        Assert.Equal(5900, first.WinsA);

        // Append newer snapshot to DB; cache must serve snapshot #1 until invalidated.
        SeedForecast(db, 4002, 47550, "SKY", "QTUM", "live", BaseTimeUtc, winsA: 6400, winsB: 3100, draws: 500);
        var cachedHit = Assert.IsType<FuturesMultiverseDto>(Assert.IsType<OkObjectResult>((await controller.GetLatest(47550)).Result).Value);
        Assert.Equal(5900, cachedHit.WinsA);

        // Notify triggers cache invalidation and broadcasts SignalR "dashboard_changed".
        var hubMock = new RecordingHubContext();
        var notifyController = new DashboardNotifyController(hubMock, cacheState);
        await notifyController.Notify();

        Assert.Equal("dashboard_changed", hubMock.LastMethod);

        var fresh = Assert.IsType<FuturesMultiverseDto>(Assert.IsType<OkObjectResult>((await controller.GetLatest(47550)).Result).Value);
        Assert.Equal(6400, fresh.WinsA);
    }

    [Fact]
    public async Task GetLatest_SupportsHighConcurrencyAcrossScopedRequests()
    {
        var dbName = $"fm-api-{Guid.NewGuid():N}";
        await using (var seedDb = CreateDbContext(dbName))
        {
            SeedMatch(seedDb, 47560, "SKY", "QTUM", MatchStatus.Ongoing);
            SeedForecast(seedDb, 5001, 47560, "SKY", "QTUM", "live", BaseTimeUtc, winsA: 5900, winsB: 3600, draws: 500);
        }

        using var memoryCache = new MemoryCache(new MemoryCacheOptions());
        var cacheState = new FuturesMultiverseCache();
        var config = new ConfigurationBuilder().Build();
        var opts = Options.Create(new FuturesMultiverseOptions { Enabled = true });

        var tasks = Enumerable.Range(0, 30).Select(_ => Task.Run(async () =>
        {
            await using var scopedDb = CreateDbContext(dbName);
            var query = new FuturesMultiverseQueryService(scopedDb, memoryCache, cacheState, opts, config);
            return await query.GetLatestAsync(47560, CancellationToken.None);
        })).ToArray();

        var results = await Task.WhenAll(tasks);

        Assert.All(results, r =>
        {
            Assert.NotNull(r);
            Assert.True(r!.Available);
            Assert.Equal(5001, r.ForecastId);
            Assert.Equal(5900, r.WinsA);
        });
    }

    [Fact]
    public async Task GetLatestAndHistory_ValidateBadInputAndUnknownMatch()
    {
        var dbName = $"fm-api-{Guid.NewGuid():N}";
        await using var db = CreateDbContext(dbName);
        using var memoryCache = new MemoryCache(new MemoryCacheOptions());
        var controller = CreateController(db, memoryCache, new FuturesMultiverseCache());

        Assert.IsType<BadRequestObjectResult>((await controller.GetLatest(0)).Result);
        Assert.IsType<BadRequestObjectResult>((await controller.GetHistory(0, 20)).Result);
        Assert.IsType<BadRequestObjectResult>((await controller.GetHistory(47537, 0)).Result);
        Assert.IsType<BadRequestObjectResult>((await controller.GetHistory(47537, 101)).Result);
        Assert.IsType<NotFoundObjectResult>((await controller.GetLatest(999_999)).Result);
        Assert.IsType<NotFoundObjectResult>((await controller.GetHistory(999_999, 20)).Result);
    }

    [Fact]
    public void Endpoints_RequireInternalWebPolicyAndEnforceRateLimiterMetadata()
    {
        var latestEndpoint = EndpointFor(typeof(FuturesMultiverseController), nameof(FuturesMultiverseController.GetLatest));
        var historyEndpoint = EndpointFor(typeof(FuturesMultiverseController), nameof(FuturesMultiverseController.GetHistory));

        Assert.All([latestEndpoint, historyEndpoint], endpoint =>
        {
            Assert.DoesNotContain(endpoint.Metadata, metadata => metadata is AllowAnonymousAttribute);
            Assert.Contains(endpoint.Metadata, metadata => metadata is AuthorizeAttribute authorize
                && authorize.Policy == FuturesMultiverseInternalAuthentication.PolicyName);
            Assert.Contains(endpoint.Metadata, metadata => metadata is EnableRateLimitingAttribute limiter
                && limiter.PolicyName == FuturesMultiverseRateLimiter.PolicyName);
        });
    }

    private static EthicAIDbContext CreateDbContext(string dbName)
    {
        var options = new DbContextOptionsBuilder<EthicAIDbContext>()
            .UseInMemoryDatabase(dbName)
            .Options;
        return new EthicAIDbContext(options);
    }

    private static FuturesMultiverseController CreateController(
        EthicAIDbContext db,
        IMemoryCache memoryCache,
        FuturesMultiverseCache cacheState)
    {
        var query = new FuturesMultiverseQueryService(
            db,
            memoryCache,
            cacheState,
            Options.Create(new FuturesMultiverseOptions { Enabled = true }),
            new ConfigurationBuilder().Build());

        return new FuturesMultiverseController(query)
        {
            ControllerContext = new ControllerContext
            {
                HttpContext = new DefaultHttpContext()
            }
        };
    }

    private static void SeedMatch(EthicAIDbContext db, int matchId, string symbolA, string symbolB, MatchStatus status)
    {
        var currencyA = db.Currency.FirstOrDefault(c => c.Symbol == symbolA) ?? new Currency
        {
            CurrencyId = db.Currency.Count() + 10,
            Name = symbolA,
            Symbol = symbolA,
            LastUpdated = BaseTimeUtc
        };
        if (db.Entry(currencyA).State == EntityState.Detached) db.Currency.Add(currencyA);

        var currencyB = db.Currency.FirstOrDefault(c => c.Symbol == symbolB) ?? new Currency
        {
            CurrencyId = db.Currency.Count() + 20,
            Name = symbolB,
            Symbol = symbolB,
            LastUpdated = BaseTimeUtc
        };
        if (db.Entry(currencyB).State == EntityState.Detached) db.Currency.Add(currencyB);

        var teamA = new Team { TeamId = matchId * 10 + 1, Currency = currencyA, CurrencyId = currencyA.CurrencyId };
        var teamB = new Team { TeamId = matchId * 10 + 2, Currency = currencyB, CurrencyId = currencyB.CurrencyId };
        db.Team.AddRange(teamA, teamB);
        db.Match.Add(new Match
        {
            MatchId = matchId,
            TeamAId = teamA.TeamId,
            TeamBId = teamB.TeamId,
            TeamA = teamA,
            TeamB = teamB,
            Status = status,
            StartTime = BaseTimeUtc.AddMinutes(-90)
        });
        db.SaveChanges();
    }

    private static void SeedForecast(
        EthicAIDbContext db,
        long forecastId,
        int matchId,
        string assetA,
        string assetB,
        string sourceType,
        DateTime generatedAtUtc,
        int winsA,
        int winsB,
        int draws,
        bool withOutcome = false)
    {
        var total = winsA + winsB + draws;
        db.FuturesMultiverseForecast.Add(new FuturesMultiverseForecast
        {
            ForecastId = forecastId,
            MatchId = matchId,
            AssetA = assetA,
            AssetB = assetB,
            Model = "MonteCarloGBM",
            ModelVersion = "1.0",
            SourceType = sourceType,
            GeneratedAtUtc = generatedAtUtc,
            TargetAtUtc = generatedAtUtc.AddMinutes(90),
            HorizonMinutes = 90,
            HistoricalWindowMinutes = 1440,
            CandleIntervalMinutes = 1,
            AlignedSampleCount = 1400,
            TotalUniverses = total,
            MinimumAdvantagePercentagePoints = 0.2m,
            SimulationSeed = 12345L + forecastId,
            ReferencePriceA = 100m,
            ReferencePriceB = 50m,
            MeanLogReturnA = 0.0001,
            MeanLogReturnB = -0.0001,
            DriftA = 0.000102,
            DriftB = -0.000098,
            VolatilityA = 0.002,
            VolatilityB = 0.002,
            Correlation = 0.42,
            WinsA = winsA,
            WinsB = winsB,
            Draws = draws,
            ProbabilityA = Math.Round((decimal)winsA / total, 6),
            ProbabilityB = Math.Round((decimal)winsB / total, 6),
            ProbabilityDraw = Math.Round((decimal)draws / total, 6),
            ProjectedMeanReturnAPercent = 0.92m,
            ProjectedMeanReturnBPercent = -0.15m,
            FavoriteAsset = winsA > winsB ? assetA : assetB
        });

        if (withOutcome)
        {
            db.FuturesMultiverseOutcome.Add(new FuturesMultiverseOutcome
            {
                ForecastId = forecastId,
                EvaluatedAtUtc = generatedAtUtc.AddMinutes(91),
                ObservedAtUtc = generatedAtUtc.AddMinutes(90),
                ObservedPriceA = 102.5m,
                ObservedPriceB = 50.1m,
                ActualReturnAPercent = 2.5m,
                ActualReturnBPercent = 0.2m,
                ActualSpreadPercentagePoints = 2.3m,
                ObservedOutcome = "asset_a",
                ObservedWinnerAsset = assetA,
                FavoriteHit = true,
                MulticlassBrierScore = 0.2998m,
                LogLoss = 0.5276m,
                MarketRegime = "normal_vol"
            });
        }

        db.SaveChanges();
    }

    private sealed class RecordingHubContext : IHubContext<DashboardHub>
    {
        public string? LastMethod => ClientProxy.LastMethod;
        public RecordingClientProxy ClientProxy { get; } = new();
        public IHubClients Clients => new RecordingHubClients(ClientProxy);
        public IGroupManager Groups => throw new NotSupportedException();
    }

    private sealed class RecordingHubClients(IClientProxy all) : IHubClients
    {
        public IClientProxy All => all;
        public IClientProxy AllExcept(IReadOnlyList<string> excludedConnectionIds) => all;
        public IClientProxy Client(string connectionId) => all;
        public IClientProxy Clients(IReadOnlyList<string> connectionIds) => all;
        public IClientProxy Group(string groupName) => all;
        public IClientProxy GroupExcept(string groupName, IReadOnlyList<string> excludedConnectionIds) => all;
        public IClientProxy Groups(IReadOnlyList<string> groupNames) => all;
        public IClientProxy User(string userId) => all;
        public IClientProxy Users(IReadOnlyList<string> userIds) => all;
    }

    private sealed class RecordingClientProxy : IClientProxy
    {
        public string? LastMethod { get; private set; }
        public Task SendCoreAsync(string method, object?[] args, CancellationToken cancellationToken = default)
        {
            LastMethod = method;
            return Task.CompletedTask;
        }
    }
}
