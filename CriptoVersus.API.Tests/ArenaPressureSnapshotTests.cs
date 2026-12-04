using CriptoVersus.API.Services;
using DAL.NftFutebol;
using EthicAI.EntityModel;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;

namespace CriptoVersus.API.Tests;

public sealed class ArenaPressureSnapshotTests
{
    [Theory]
    [InlineData(true, "both_assets")]
    [InlineData(false, "partial")]
    public async Task CompletedMatchesUseOnlySnapshotsWithinTheMatch(bool hasOpponentSnapshot, string coverage)
    {
        var endedAt = DateTime.UtcNow.AddHours(-2);
        var factory = new Factory();
        await using var db = factory.CreateDbContext();
        var match = MatchAt(MatchStatus.Completed, endedAt);
        db.Match.Add(match);
        await db.SaveChangesAsync();
        db.MatchMetricSnapshot.AddRange(
            Metric(match, match.TeamAId, endedAt.AddMinutes(-1), 1m),
            Metric(match, match.TeamAId, endedAt.AddSeconds(-1), 2m),
            Metric(match, match.TeamAId, endedAt.AddSeconds(1), 99m),
            Metric(match, match.TeamBId, endedAt.AddHours(-2), 77m));
        if (hasOpponentSnapshot)
            db.MatchMetricSnapshot.Add(Metric(match, match.TeamBId, endedAt.AddSeconds(-2), -1m));
        await db.SaveChangesAsync();

        var snapshot = await Query(factory).GetAsync(match.MatchId, default);
        Assert.NotNull(snapshot);
        Assert.Equal("reconstructed_final", snapshot.Phase);
        Assert.Equal(new DateTimeOffset(endedAt), snapshot.AsOfUtc);
        Assert.Equal(coverage, snapshot.Coverage);
        Assert.Equal("match_metric_snapshot", snapshot.AssetA.MarketSource);
        Assert.Equal(2m, snapshot.AssetA.VariationPercent);
        Assert.Equal("2000.0000000001", snapshot.AssetA.QuoteVolume24h);
        Assert.Equal("USDT", snapshot.AssetA.QuoteCurrency);
        Assert.Equal(hasOpponentSnapshot ? -1m : null, snapshot.AssetB.VariationPercent);
        Assert.Equal(100, snapshot.AssetA.PressurePercent + snapshot.AssetB.PressurePercent);
        Assert.Equal(65, snapshot.AssetA.PressurePercent);
    }

    [Theory]
    [InlineData(MatchStatus.Pending, "unavailable")]
    [InlineData(MatchStatus.Completed, "reconstructed_final")]
    public async Task MissingMarketObservationsStayNull(MatchStatus status, string phase)
    {
        var factory = new Factory();
        await using var db = factory.CreateDbContext();
        var match = MatchAt(status, DateTime.UtcNow.AddHours(-1));
        db.Match.Add(match);
        await db.SaveChangesAsync();
        var snapshot = await Query(factory).GetAsync(match.MatchId, default);
        Assert.NotNull(snapshot);
        Assert.Equal(phase, snapshot.Phase);
        Assert.Equal("unavailable", snapshot.Coverage);
        Assert.Null(snapshot.AssetA.PressurePercent);
        Assert.Null(snapshot.AssetA.QuoteVolume24h);
        Assert.Null(snapshot.Components);
    }

    [Fact]
    public async Task LiveSnapshotUsesTickerTimestampsAndMatchFallbackInputs()
    {
        var factory = new Factory();
        await using var db = factory.CreateDbContext();
        var now = DateTime.UtcNow;
        var match = MatchAt(MatchStatus.Ongoing, now);
        db.Match.Add(match);
        await db.SaveChangesAsync();
        var snapshot = await Query(factory).GetAsync(match.MatchId, default);
        Assert.NotNull(snapshot);
        Assert.Equal("live", snapshot.Phase);
        Assert.Equal("both_assets", snapshot.Coverage);
        Assert.Equal("currency_ticker", snapshot.AssetA.MarketSource);
        Assert.Equal(33m, snapshot.AssetA.VariationPercent);
        Assert.Equal(new DateTimeOffset(now), snapshot.MarketObservedAtUtc);
        Assert.Equal(63, snapshot.AssetA.PressurePercent);
        Assert.Equal(snapshot.Components?.Competitiveness, snapshot.Components?.EffectiveHotScore);
    }

    [Fact]
    public async Task LegacyZeroVolumeDoesNotAppearAsVerifiedMarketVolume()
    {
        var factory = new Factory();
        await using var db = factory.CreateDbContext();
        var match = MatchAt(MatchStatus.Ongoing, DateTime.UtcNow.AddMinutes(-1));
        match.TeamA.Currency.QuoteVolume = 0m;
        match.TeamB.Currency.QuoteVolume = 0m;
        match.TeamB.Currency.PercentageChange = 0d;
        db.Match.Add(match);
        await db.SaveChangesAsync();
        var snapshot = await Query(factory).GetAsync(match.MatchId, default);
        Assert.NotNull(snapshot);
        Assert.Equal("partial", snapshot.Coverage);
        Assert.Equal(33m, snapshot.AssetA.VariationPercent);
        Assert.Null(snapshot.AssetA.QuoteCurrency);
        Assert.Null(snapshot.AssetA.QuoteVolume24h);
        Assert.Null(snapshot.AssetB.VariationPercent);
    }

    private static ArenaPressureSnapshotQuery Query(Factory factory) => new(factory, new ConfigurationBuilder().Build());

    private static Match MatchAt(MatchStatus status, DateTime at) => new()
    {
        Status = status, StartTime = at.AddHours(-1), EndTime = status == MatchStatus.Completed ? at : null,
        ScoreA = 2, TeamA = Team("BTCUSDT", at), TeamB = Team("ETHUSDT", at)
    };

    private static Team Team(string symbol, DateTime at) => new()
    {
        Currency = new Currency { Symbol = symbol, LastUpdated = at, PercentageChange = 33, QuoteVolume = 9000m }
    };

    private static MatchMetricSnapshot Metric(Match match, int team, DateTime at, decimal variation) => new()
    {
        MatchId = match.MatchId, TeamId = team, CapturedAtUtc = at,
        PercentageChange = variation, QuoteVolume = 2000.0000000001m
    };

    private sealed class Factory : IDbContextFactory<EthicAIDbContext>
    {
        private readonly DbContextOptions<EthicAIDbContext> _options =
            new DbContextOptionsBuilder<EthicAIDbContext>().UseInMemoryDatabase(Guid.NewGuid().ToString()).Options;
        public EthicAIDbContext CreateDbContext() => new(_options);
    }
}
