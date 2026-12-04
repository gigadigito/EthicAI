using System.Net;
using System.Text.Encodings.Web;
using CriptoVersus.API.Services;
using DTOs;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Http;
using Microsoft.Extensions.Logging.Abstractions;
using Microsoft.Extensions.Options;

namespace CriptoVersus.API.Tests;

public sealed class WhaleOceanSummaryTests
{
    [Theory]
    [InlineData(999, MoneyFlowCreatureKind.Small)]
    [InlineData(1000, MoneyFlowCreatureKind.Medium)]
    [InlineData(10000, MoneyFlowCreatureKind.Large)]
    [InlineData(100000, MoneyFlowCreatureKind.Shark)]
    [InlineData(1000000, MoneyFlowCreatureKind.Whale)]
    public void ClassificationUsesAggTradeQuoteThresholds(int quote, MoneyFlowCreatureKind category)
        => Assert.Equal(category, MoneyFlowCreatureRules.Classify(quote));

    [Fact]
    public void FinancialUnitsAndVisualControlAreIndependent()
    {
        var aggregate = ClassifiedAggregate();
        aggregate.BuyQuote = "10000000000.0000000001";
        aggregate.SellQuote = "10000000000";
        aggregate.NetQuote = "0.0000000001";
        aggregate.BuyShare = 0.5m;
        var left = WhaleOceanSummaryQuery.Summarize("BTCUSDT", aggregate);
        var right = WhaleOceanSummaryQuery.Summarize("ETHUSDT", ClassifiedAggregate());

        Assert.Equal("USDT", left.QuoteCurrency);
        Assert.Equal("10000000000.0000000001", left.TakerBuyQuote);
        Assert.Equal("0.0000000001", left.NetQuote);
        Assert.Equal("buy", left.FinancialDominance);
        Assert.Equal(0.5m, left.TakerBuyShare);
        Assert.Equal(21L, left.VisualPoints);
        Assert.Equal(50m, WhaleOceanSummaryQuery.CalculateControl([left, right])?.AssetAPercent);
    }

    [Fact]
    public void PartialAndUnknownCoverageSuppressConclusions()
    {
        var aggregate = ClassifiedAggregate();
        aggregate.ExcludedBatchCount = 2;
        aggregate.PartialBatchCount = 1;
        var partial = WhaleOceanSummaryQuery.Summarize("BTCUSDT", aggregate);
        Assert.Equal(new WhaleOceanCoverageDto("partial", 2), partial.FinancialCoverage);
        Assert.Equal("100", partial.TakerBuyQuote);
        Assert.Null(partial.FinancialDominance);
        Assert.Null(partial.TakerBuyShare);
        Assert.Null(WhaleOceanSummaryQuery.CalculateControl([partial, partial]));

        var absent = WhaleOceanSummaryQuery.Summarize("ETHUSDT", null);
        Assert.Equal(new WhaleOceanCoverageDto("unavailable", null), absent.ClassificationCoverage);
        Assert.Null(absent.AggTradeCount);
        Assert.Null(absent.TakerSellQuote);
        Assert.Null(absent.Categories);

        var unknownCurrency = WhaleOceanSummaryQuery.Summarize("ETHBTC", ClassifiedAggregate());
        Assert.Null(unknownCurrency.QuoteCurrency);
        Assert.Null(unknownCurrency.NetQuote);
        Assert.Equal("unavailable", unknownCurrency.FinancialCoverage.Status);
    }

    [Theory]
    [InlineData(true, "10.10.0.3", "read-key", true, 200)]
    [InlineData(true, "::ffff:10.10.0.3", "read-key", true, 200)]
    [InlineData(true, "10.10.0.3", "worker-write-key", false, 401)]
    [InlineData(true, "10.10.0.3", null, false, 401)]
    [InlineData(true, "10.10.0.9", "read-key", false, 404)]
    [InlineData(false, "10.10.0.3", "read-key", false, 404)]
    public async Task DedicatedCredentialRequiresAllowedSocketPeer(bool enabled, string peer, string? key,
        bool authenticated, int status)
    {
        var context = new DefaultHttpContext();
        context.Items[WhaleOceanInternalAuthentication.SocketPeerKey] = IPAddress.Parse(peer);
        context.Connection.RemoteIpAddress = IPAddress.Parse("10.10.0.3");
        context.Request.Headers["X-Forwarded-For"] = "10.10.0.3";
        context.Request.Headers["X-Money-Flow-Worker-Key"] = "worker-write-key";
        if (key is not null) context.Request.Headers[WhaleOceanInternalAuthentication.Header] = key;
        var handler = new WhaleOceanInternalAuthentication(new SchemeOptions(), NullLoggerFactory.Instance,
            UrlEncoder.Default, Options.Create(new WhaleOceanReadOptions
            {
                Enabled = enabled, InternalApiKey = "read-key", AllowedPeerAddresses = ["10.10.0.3"]
            }));
        await handler.InitializeAsync(new AuthenticationScheme(WhaleOceanInternalAuthentication.SchemeName,
            null, typeof(WhaleOceanInternalAuthentication)), context);
        Assert.Equal(authenticated, (await handler.AuthenticateAsync()).Succeeded);
        if (!authenticated)
        {
            await handler.ChallengeAsync(null);
            Assert.Equal("private, no-store", context.Response.Headers.CacheControl.ToString());
        }
        Assert.Equal(status, context.Response.StatusCode);
    }

    private static WhaleOceanSummaryQuery.Aggregate ClassifiedAggregate() => new()
    {
        AggTradeCount = 2, ClassifiedCount = 2, FinancialCount = 2,
        SmallBuy = 1, MediumBuy = 0, LargeBuy = 0, SharkBuy = 0, WhaleBuy = 0,
        SmallSell = 0, MediumSell = 0, LargeSell = 0, SharkSell = 1, WhaleSell = 0,
        BuyQuote = "100", SellQuote = "0", NetQuote = "100", BuyShare = 1m, Dominance = "buy"
    };

    private sealed class SchemeOptions : IOptionsMonitor<AuthenticationSchemeOptions>
    {
        public AuthenticationSchemeOptions CurrentValue { get; } = new();
        public AuthenticationSchemeOptions Get(string? name) => CurrentValue;
        public IDisposable? OnChange(Action<AuthenticationSchemeOptions, string?> listener) => null;
    }
}
