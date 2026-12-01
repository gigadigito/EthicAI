using BLL.FuturesMultiverse;
using BLL.NFTFutebol;
using DAL.NftFutebol;
using DTOs;
using EthicAI.EntityModel;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.Logging.Abstractions;
using Microsoft.Extensions.Options;

namespace CriptoVersus.Worker.Tests;

public sealed class FuturesMultiverseCycleServiceTests
{
    private static readonly DateTime CycleNowUtc = new(2026, 06, 15, 14, 00, 00, DateTimeKind.Utc);
    private static readonly long ServerTimeMs = new DateTimeOffset(CycleNowUtc).ToUnixTimeMilliseconds() + 5_000L;

    [Fact]
    public async Task RunCycleAsync_OngoingMatch_PersistsForecastWithoutMutatingOfficialScore()
    {
        await using var db = CreateDbContext();
        SeedMatch(db, matchId: 58101, symbolA: "SKY", symbolB: "QTUM", scoreA: 2, scoreB: 1, MatchStatus.Ongoing);

        var market = new FakeBinanceKlineClient(ServerTimeMs)
            .WithSeries("SKY", BuildCandles("SKY", 100m, 120, i => 0.0004 + Math.Sin(i * 0.2) * 0.001))
            .WithSeries("QTUM", BuildCandles("QTUM", 25m, 120, i => -0.0001 + Math.Cos(i * 0.2) * 0.001));

        var service = CreateService(db, market);
        var summary = await service.RunCycleAsync(CycleNowUtc, CancellationToken.None);

        Assert.Equal(1, summary.ForecastsPersisted);
        Assert.Equal(0, summary.OutcomesSettled);
        Assert.Equal(0, summary.FailedCount);

        var forecast = await db.FuturesMultiverseForecast.SingleAsync(f => f.MatchId == 58101);
        Assert.Equal("live", forecast.SourceType);
        Assert.Equal("SKY", forecast.AssetA);
        Assert.Equal("QTUM", forecast.AssetB);
        Assert.Equal(10_000, forecast.TotalUniverses);
        Assert.Equal(10_000, forecast.WinsA + forecast.WinsB + forecast.Draws);
        Assert.False(string.IsNullOrWhiteSpace(forecast.ChartPayloadJson));

        var charts = FuturesMultiverseChartPayload.Deserialize(forecast.ChartPayloadJson);
        Assert.True(FuturesMultiverseChartPayload.IsValidForForecast(charts, 10_000));
        Assert.Equal(24, charts!.ReturnHistogram.Count);
        Assert.Equal(24, charts.SpreadHistogram.Count);
        Assert.Equal(forecast.MinimumAdvantagePercentagePoints, charts.MinimumAdvantagePercentagePoints);
        Assert.Equal(12, charts.IllustrativePathCount);
        Assert.Equal(18, charts.IllustrativePathSteps);
        Assert.Empty(charts.IllustrativePaths);

        var match = await db.Match.AsNoTracking().SingleAsync(m => m.MatchId == 58101);
        Assert.Equal(2, match.ScoreA);
        Assert.Equal(1, match.ScoreB);
        Assert.Null(match.WinnerTeamId);
    }

    [Fact]
    public async Task RunCycleAsync_WithinRefreshInterval_SkipsDuplicateAndPersistsAfterCadence()
    {
        await using var db = CreateDbContext();
        SeedMatch(db, matchId: 58102, symbolA: "SKY", symbolB: "QTUM", scoreA: 0, scoreB: 0, MatchStatus.Ongoing);

        var market = new FakeBinanceKlineClient(ServerTimeMs)
            .WithSeries("SKY", BuildCandles("SKY", 100m, 150, i => 0.0002 + Math.Sin(i * 0.2) * 0.001))
            .WithSeries("QTUM", BuildCandles("QTUM", 50m, 150, i => -0.0001 + Math.Cos(i * 0.2) * 0.001));

        var service = CreateService(db, market, refreshIntervalSeconds: 60);

        var first = await service.RunCycleAsync(CycleNowUtc, CancellationToken.None);
        Assert.Equal(1, first.ForecastsPersisted);

        // Advance 30s (below 60s cadence) -> deduplicated / skipped.
        market.ServerTimeMs = ServerTimeMs + 30_000L;
        var second = await service.RunCycleAsync(CycleNowUtc.AddSeconds(30), CancellationToken.None);
        Assert.Equal(0, second.ForecastsPersisted);
        Assert.Equal(1, second.SkippedFresh);
        Assert.Equal(1, await db.FuturesMultiverseForecast.CountAsync(f => f.MatchId == 58102));

        // Advance past 60s -> new immutable forecast appended, leaving first untouched.
        market.ServerTimeMs = ServerTimeMs + 65_000L;
        market
            .WithSeries("SKY", BuildCandles("SKY", 100m, 150, i => 0.0002 + Math.Sin(i * 0.2) * 0.001, ServerTimeMs + 65_000L))
            .WithSeries("QTUM", BuildCandles("QTUM", 50m, 150, i => -0.0001 + Math.Cos(i * 0.2) * 0.001, ServerTimeMs + 65_000L));

        var third = await service.RunCycleAsync(CycleNowUtc.AddSeconds(65), CancellationToken.None);
        Assert.Equal(1, third.ForecastsPersisted);
        var stored = await db.FuturesMultiverseForecast
            .AsNoTracking()
            .Where(f => f.MatchId == 58102)
            .OrderBy(f => f.GeneratedAtUtc)
            .ToListAsync();
        Assert.Equal(2, stored.Count);
        Assert.All(stored, f => Assert.True(FuturesMultiverseChartPayload.IsValidForForecast(
            FuturesMultiverseChartPayload.Deserialize(f.ChartPayloadJson), f.TotalUniverses)));
    }

    [Fact]
    public async Task RunCycleAsync_MultipleMatchesSharingSymbol_CachesKlinesPerCycle()
    {
        await using var db = CreateDbContext();
        SeedMatch(db, matchId: 58103, symbolA: "SKY", symbolB: "QTUM", scoreA: 0, scoreB: 0, MatchStatus.Ongoing);
        SeedMatch(db, matchId: 58104, symbolA: "SKY", symbolB: "ADA", scoreA: 0, scoreB: 0, MatchStatus.Ongoing);

        var market = new FakeBinanceKlineClient(ServerTimeMs)
            .WithSeries("SKY", BuildCandles("SKY", 100m, 120, i => Math.Sin(i * 0.25) * 0.001))
            .WithSeries("QTUM", BuildCandles("QTUM", 25m, 120, i => Math.Cos(i * 0.25) * 0.001))
            .WithSeries("ADA", BuildCandles("ADA", 1.2m, 120, i => 0.0002 + Math.Sin(i * 0.3) * 0.001));

        var service = CreateService(db, market);
        var summary = await service.RunCycleAsync(CycleNowUtc, CancellationToken.None);

        Assert.Equal(2, summary.ForecastsPersisted);
        Assert.Equal(1, market.GetRangeCallsFor("SKY"));
        Assert.Equal(1, market.GetRangeCallsFor("QTUM"));
        Assert.Equal(1, market.GetRangeCallsFor("ADA"));
    }

    [Fact]
    public async Task RunCycleAsync_InsufficientOrFailingMarketData_DegradesSafely()
    {
        await using var db = CreateDbContext();
        SeedMatch(db, matchId: 58105, symbolA: "SKY", symbolB: "QTUM", scoreA: 1, scoreB: 1, MatchStatus.Ongoing);
        SeedMatch(db, matchId: 58106, symbolA: "BROKEN", symbolB: "ADA", scoreA: 0, scoreB: 0, MatchStatus.Ongoing);

        var market = new FakeBinanceKlineClient(ServerTimeMs)
            .WithSeries("SKY", BuildCandles("SKY", 100m, 8, _ => 0.001))
            .WithSeries("QTUM", BuildCandles("QTUM", 25m, 8, _ => 0.001))
            .WithSeries("ADA", BuildCandles("ADA", 1.2m, 120, _ => 0.001))
            .WithFailure("BROKEN", new HttpRequestException("Upstream rate limited"));

        var service = CreateService(db, market);
        var summary = await service.RunCycleAsync(CycleNowUtc, CancellationToken.None);

        Assert.Equal(0, summary.ForecastsPersisted);
        Assert.Equal(1, summary.UnavailableCount);
        Assert.Equal(1, summary.FailedCount);
        Assert.Equal(0, await db.FuturesMultiverseForecast.CountAsync());
    }

    [Fact]
    public async Task RunCycleAsync_MaturedForecast_SettlesOutcomeWithoutMutatingForecast()
    {
        await using var db = CreateDbContext();
        SeedMatch(db, matchId: 58107, symbolA: "SKY", symbolB: "QTUM", scoreA: 0, scoreB: 3, MatchStatus.Completed);

        var generatedAt = CycleNowUtc.AddMinutes(-95);
        var targetAt = generatedAt.AddMinutes(90);
        var targetMs = new DateTimeOffset(targetAt).ToUnixTimeMilliseconds();

        db.FuturesMultiverseForecast.Add(new FuturesMultiverseForecast
        {
            ForecastId = 77001,
            MatchId = 58107,
            AssetA = "SKY",
            AssetB = "QTUM",
            Model = "MonteCarloGBM",
            ModelVersion = "1.0",
            SourceType = "live",
            GeneratedAtUtc = generatedAt,
            TargetAtUtc = targetAt,
            HorizonMinutes = 90,
            HistoricalWindowMinutes = 1440,
            CandleIntervalMinutes = 1,
            AlignedSampleCount = 120,
            TotalUniverses = 10_000,
            MinimumAdvantagePercentagePoints = 0.2m,
            SimulationSeed = 42L,
            ReferencePriceA = 100m,
            ReferencePriceB = 50m,
            MeanLogReturnA = 0.0002,
            MeanLogReturnB = 0.0,
            DriftA = 0.000202,
            DriftB = 0.000002,
            VolatilityA = 0.002,
            VolatilityB = 0.002,
            Correlation = 0.35,
            WinsA = 6500,
            WinsB = 2500,
            Draws = 1000,
            ProbabilityA = 0.65m,
            ProbabilityB = 0.25m,
            ProbabilityDraw = 0.10m,
            ProjectedMeanReturnAPercent = 1.8m,
            ProjectedMeanReturnBPercent = 0.1m,
            FavoriteAsset = "SKY"
        });
        await db.SaveChangesAsync();

        var market = new FakeBinanceKlineClient(ServerTimeMs)
            .WithPointCandle("SKY", targetMs, 103m)   // +3.00%
            .WithPointCandle("QTUM", targetMs, 50.5m); // +1.00% -> spread +2.00 pp -> SKY wins

        var service = CreateService(db, market);
        var summary = await service.RunCycleAsync(CycleNowUtc, CancellationToken.None);

        Assert.Equal(1, summary.OutcomesSettled);

        var outcome = await db.FuturesMultiverseOutcome.AsNoTracking().SingleAsync(o => o.ForecastId == 77001);
        Assert.Equal(3.0m, outcome.ActualReturnAPercent);
        Assert.Equal(1.0m, outcome.ActualReturnBPercent);
        Assert.Equal(2.0m, outcome.ActualSpreadPercentagePoints);
        Assert.Equal("asset_a", outcome.ObservedOutcome);
        Assert.Equal("SKY", outcome.ObservedWinnerAsset);
        Assert.True(outcome.FavoriteHit);
        Assert.Equal(FuturesMultiverseEvaluator.ComputeMulticlassBrierScore(0.65m, 0.25m, 0.10m, MultiverseOutcome.AssetA), outcome.MulticlassBrierScore);

        // Original forecast remains completely immutable.
        var forecast = await db.FuturesMultiverseForecast.AsNoTracking().SingleAsync(f => f.ForecastId == 77001);
        Assert.Equal(6500, forecast.WinsA);
        Assert.Equal(2500, forecast.WinsB);
        Assert.Equal(1000, forecast.Draws);
        Assert.Equal(0.65m, forecast.ProbabilityA);
    }

    private static EthicAIDbContext CreateDbContext()
    {
        var options = new DbContextOptionsBuilder<EthicAIDbContext>()
            .UseInMemoryDatabase($"fm-worker-test-{Guid.NewGuid():N}")
            .Options;
        return new EthicAIDbContext(options);
    }

    private static FuturesMultiverseCycleService CreateService(
        EthicAIDbContext db,
        IBinanceKlineClient market,
        int refreshIntervalSeconds = 60)
    {
        var opts = Options.Create(new FuturesMultiverseOptions
        {
            Enabled = true,
            RefreshIntervalSeconds = refreshIntervalSeconds,
            MinimumAlignedReturnPairs = 30
        });

        var config = new ConfigurationBuilder()
            .AddInMemoryCollection(new Dictionary<string, string?>())
            .Build();

        return new FuturesMultiverseCycleService(
            db,
            market,
            opts,
            config,
            NullLogger<FuturesMultiverseCycleService>.Instance);
    }

    private static void SeedMatch(
        EthicAIDbContext db,
        int matchId,
        string symbolA,
        string symbolB,
        int scoreA,
        int scoreB,
        MatchStatus status)
    {
        var currencyA = db.Currency.Local.FirstOrDefault(c => c.Symbol == symbolA)
            ?? db.Currency.FirstOrDefault(c => c.Symbol == symbolA);
        if (currencyA is null)
        {
            currencyA = new Currency
            {
                CurrencyId = db.Currency.Count() + db.Currency.Local.Count + 1,
                Name = symbolA,
                Symbol = symbolA,
                LastUpdated = CycleNowUtc
            };
            db.Currency.Add(currencyA);
        }

        var currencyB = db.Currency.Local.FirstOrDefault(c => c.Symbol == symbolB)
            ?? db.Currency.FirstOrDefault(c => c.Symbol == symbolB);
        if (currencyB is null)
        {
            currencyB = new Currency
            {
                CurrencyId = db.Currency.Count() + db.Currency.Local.Count + 1,
                Name = symbolB,
                Symbol = symbolB,
                LastUpdated = CycleNowUtc
            };
            db.Currency.Add(currencyB);
        }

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
            ScoreA = scoreA,
            ScoreB = scoreB,
            Status = status,
            StartTime = CycleNowUtc.AddMinutes(-20)
        });
        db.SaveChanges();
    }

    private static IReadOnlyList<CandleBattlesCandleDto> BuildCandles(
        string symbol,
        decimal startPrice,
        int count,
        Func<int, double> logReturnStep,
        long? referenceServerMs = null)
    {
        var serverMs = referenceServerMs ?? ServerTimeMs;
        var confirmedCutoff = serverMs - 1_500L;
        var asOfMs = (confirmedCutoff / 60_000L) * 60_000L;
        var list = new List<CandleBattlesCandleDto>(count);
        var price = (double)startPrice;

        for (var i = 0; i < count; i++)
        {
            var openPrice = (decimal)price;
            if (i > 0)
                price *= Math.Exp(logReturnStep(i));
            var closePrice = (decimal)price;
            var closeMs = asOfMs - (count - 1 - i) * 60_000L;
            var openMs = closeMs - 60_000L;

            list.Add(new CandleBattlesCandleDto(
                symbol,
                openMs,
                closeMs,
                serverMs,
                openPrice,
                Math.Max(openPrice, closePrice),
                Math.Min(openPrice, closePrice),
                closePrice,
                1000m,
                Confirmed: true));
        }

        return list;
    }

    private sealed class FakeBinanceKlineClient(long serverTimeMs) : IBinanceKlineClient
    {
        private readonly Dictionary<string, IReadOnlyList<CandleBattlesCandleDto>> _series = new(StringComparer.OrdinalIgnoreCase);
        private readonly Dictionary<string, List<CandleBattlesCandleDto>> _points = new(StringComparer.OrdinalIgnoreCase);
        private readonly Dictionary<string, Exception> _failures = new(StringComparer.OrdinalIgnoreCase);
        private readonly Dictionary<string, int> _rangeCalls = new(StringComparer.OrdinalIgnoreCase);

        public long ServerTimeMs { get; set; } = serverTimeMs;

        public FakeBinanceKlineClient WithSeries(string symbol, IReadOnlyList<CandleBattlesCandleDto> candles)
        {
            _series[symbol] = candles;
            return this;
        }

        public FakeBinanceKlineClient WithPointCandle(string symbol, long closeMs, decimal closePrice)
        {
            if (!_points.TryGetValue(symbol, out var list))
            {
                list = [];
                _points[symbol] = list;
            }
            list.Add(new CandleBattlesCandleDto(symbol, closeMs - 60_000L, closeMs, ServerTimeMs, closePrice, closePrice, closePrice, closePrice, 500m, Confirmed: true));
            return this;
        }

        public FakeBinanceKlineClient WithFailure(string symbol, Exception ex)
        {
            _failures[symbol] = ex;
            return this;
        }

        public int GetRangeCallsFor(string symbol)
            => _rangeCalls.GetValueOrDefault(symbol, 0);

        public Task<long> GetServerTimeAsync(CancellationToken ct)
            => Task.FromResult(ServerTimeMs);

        public Task<IReadOnlyList<CandleBattlesCandleDto>> GetAsync(
            string symbol, int minutes, long startMs, long endMs, int limit, long serverTime, CancellationToken ct)
        {
            if (_failures.TryGetValue(symbol, out var ex))
                throw ex;

            if (_points.TryGetValue(symbol, out var pts))
            {
                return Task.FromResult<IReadOnlyList<CandleBattlesCandleDto>>(
                    pts.Where(p => p.CloseTime >= startMs && p.CloseTime <= endMs).ToArray());
            }

            if (_series.TryGetValue(symbol, out var candles))
            {
                return Task.FromResult<IReadOnlyList<CandleBattlesCandleDto>>(
                    candles.Where(c => c.CloseTime >= startMs && c.CloseTime <= endMs).TakeLast(limit).ToArray());
            }

            return Task.FromResult<IReadOnlyList<CandleBattlesCandleDto>>([]);
        }

        public Task<IReadOnlyList<CandleBattlesCandleDto>> GetRangeAsync(
            string symbol, int minutes, long startMs, long endMs, long serverTime, CancellationToken ct)
        {
            _rangeCalls[symbol] = _rangeCalls.GetValueOrDefault(symbol, 0) + 1;
            if (_failures.TryGetValue(symbol, out var ex))
                throw ex;

            if (_series.TryGetValue(symbol, out var candles))
            {
                return Task.FromResult<IReadOnlyList<CandleBattlesCandleDto>>(
                    candles.Where(c => c.CloseTime >= startMs && c.CloseTime <= endMs).ToArray());
            }

            return Task.FromResult<IReadOnlyList<CandleBattlesCandleDto>>([]);
        }
    }
}
