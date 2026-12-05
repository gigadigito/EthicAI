using System.Text.Json;
using BLL.NFTFutebol;
using DTOs;
using System.Net;
using CriptoVersus.API.Controllers;
using CriptoVersus.API.Services;
using DAL.NftFutebol;
using EthicAI.EntityModel;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Authentication.JwtBearer;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Hosting.Server;
using Microsoft.AspNetCore.Hosting.Server.Features;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.HttpOverrides;
using Microsoft.AspNetCore.RateLimiting;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;

namespace CriptoVersus.API.Tests;

public sealed class WhaleOceanRouteSecurityTests
{
    private const string ReadKey = "route-test-read-key";
    private const string ForwardedPeer = "192.0.2.42";
    private const string CanonicalPath = "/internal/whale-ocean/matches/1/summary";
    private static readonly string[] Paths =
    [
        CanonicalPath,
        "/internal//whale-ocean/matches/1/summary",
        "/INTERNAL/Whale-Ocean/matches/1/summary",
        "/internal/%77hale-ocean/matches/1/summary",
        "/internal//%77hale-ocean/matches//1/summary"
    ];

    [Theory]
    [InlineData(true, false, ReadKey, HttpStatusCode.NotFound)]
    [InlineData(true, false, "invalid", HttpStatusCode.NotFound)]
    [InlineData(true, false, null, HttpStatusCode.NotFound)]
    [InlineData(true, true, ReadKey, HttpStatusCode.OK)]
    [InlineData(true, true, "invalid", HttpStatusCode.Unauthorized)]
    [InlineData(true, true, null, HttpStatusCode.Unauthorized)]
    [InlineData(false, true, ReadKey, HttpStatusCode.NotFound)]
    public async Task RouteVariantsUseTheSocketPeerAndDedicatedAuthentication(
        bool enabled, bool allowSocketPeer, string? key, HttpStatusCode expected)
    {
        await using var app = await StartAsync(enabled, allowSocketPeer);
        using var client = new HttpClient();
        foreach (var path in Paths)
        {
            using var response = await SendAsync(client, app, path, key);
            Assert.Equal(expected, response.StatusCode);
            Assert.True(response.Headers.CacheControl?.Private);
            Assert.True(response.Headers.CacheControl?.NoStore);
            Assert.Empty(response.Headers.WwwAuthenticate);
            if (expected == HttpStatusCode.OK)
                Assert.Contains("\"matchId\":1", await response.Content.ReadAsStringAsync());
        }

        using var unrelated = await SendAsync(client, app, "/internal//unrelated", key);
        Assert.Equal(HttpStatusCode.Unauthorized, unrelated.StatusCode);
        Assert.Equal("Bearer", Assert.Single(unrelated.Headers.WwwAuthenticate).Scheme);
        Assert.Null(unrelated.Headers.CacheControl);
    }

    [Fact]
    public async Task WithoutRouteGuardDuplicateSlashFallsThroughToGlobalBearerChallenge()
    {
        await using var app = await StartAsync(enabled: true, allowSocketPeer: false, useRouteGuard: false);
        using var client = new HttpClient();
        using var canonical = await SendAsync(client, app, CanonicalPath, ReadKey);
        Assert.Equal(HttpStatusCode.NotFound, canonical.StatusCode);
        Assert.Empty(canonical.Headers.WwwAuthenticate);

        using var duplicate = await SendAsync(client, app, Paths[1], ReadKey);
        Assert.Equal(HttpStatusCode.Unauthorized, duplicate.StatusCode);
        Assert.Equal("Bearer", Assert.Single(duplicate.Headers.WwwAuthenticate).Scheme);
    }

    [Theory]
    [InlineData(true, false, "arena-route-test-key", HttpStatusCode.NotFound)]
    [InlineData(true, false, "wrong-key", HttpStatusCode.NotFound)]
    [InlineData(true, true, "wrong-key", HttpStatusCode.Unauthorized)]
    [InlineData(true, true, null, HttpStatusCode.Unauthorized)]
    [InlineData(true, true, "arena-route-test-key", HttpStatusCode.OK)]
    [InlineData(false, true, "arena-route-test-key", HttpStatusCode.NotFound)]
    public async Task ArenaPressureUsesTheSameEarlyGuardWithASeparateCredential(
        bool enabled, bool allowSocketPeer, string? key, HttpStatusCode expected)
    {
        await using var app = await StartAsync(enabled, allowSocketPeer);
        using var client = new HttpClient();
        foreach (var path in new[]
        {
            "/internal/arena-pressure/matches/1/summary",
            "/internal//arena-pressure/matches/1/summary",
            "/InTeRnAl/ARENA-PRESSURE/matches/1/summary",
            "/internal//%61rena-pressure/matches//1/summary"
        })
        {
            using var response = await SendAsync(client, app, path, key, ArenaPressureInternalAuthentication.Header);
            Assert.Equal(expected, response.StatusCode);
            Assert.True(response.Headers.CacheControl?.Private);
            Assert.True(response.Headers.CacheControl?.NoStore);
            Assert.Empty(response.Headers.WwwAuthenticate);
        }
        if (enabled && allowSocketPeer)
        {
            using var wrongScope = await SendAsync(client, app, "/internal/arena-pressure/matches/1/summary", ReadKey);
            Assert.Equal(HttpStatusCode.Unauthorized, wrongScope.StatusCode);
        }
    }

    [Theory]
    [InlineData(true, false, "candle-route-test-key", HttpStatusCode.NotFound)]
    [InlineData(true, true, "wrong-key", HttpStatusCode.Unauthorized)]
    [InlineData(true, true, null, HttpStatusCode.Unauthorized)]
    [InlineData(true, true, "candle-route-test-key", HttpStatusCode.OK)]
    [InlineData(false, true, "candle-route-test-key", HttpStatusCode.NotFound)]
    public async Task CandleBattleGuardsBothRoutesBeforeForwardedHeaders(
        bool enabled, bool allowSocketPeer, string? key, HttpStatusCode expected)
    {
        await using var app = await StartAsync(enabled, allowSocketPeer);
        using var client = new HttpClient();
        foreach (var prefix in new[] { "/internal/candle-battle", "/INTERNAL/Candle-Battle", "/internal//%63andle-battle" })
        foreach (var endpoint in new[] { "summary", "rounds" })
        {
            using var response = await SendAsync(client, app, $"{prefix}/matches/1/{endpoint}", key,
                CandleBattleInternalAuthentication.Header);
            Assert.Equal(expected, response.StatusCode);
            Assert.True(response.Headers.CacheControl?.Private);
            Assert.True(response.Headers.CacheControl?.NoStore);
            Assert.Empty(response.Headers.WwwAuthenticate);
        }
        if (expected != HttpStatusCode.OK) return;
        foreach (var (suffix, status) in new[]
        {
            ("1/rounds?limit=51", HttpStatusCode.BadRequest),
            ("1/rounds?offset=19", HttpStatusCode.BadRequest),
            ("0/summary", HttpStatusCode.BadRequest),
            ("2/summary", HttpStatusCode.NotFound)
        })
        {
            using var response = await SendAsync(client, app, $"/internal/candle-battle/matches/{suffix}", key,
                CandleBattleInternalAuthentication.Header);
            Assert.Equal(status, response.StatusCode);
        }
    }

    [Theory]
    [InlineData("summary")]
    [InlineData("rounds")]
    public async Task CandleBattleRejectsDisallowedSocketPeerWithoutForwardingHeaders(string endpoint)
    {
        await using var app = await StartAsync(enabled: true, allowSocketPeer: false);
        using var client = new HttpClient();
        using var response = await SendAsync(client, app, $"/internal/candle-battle/matches/1/{endpoint}",
            "candle-route-test-key", CandleBattleInternalAuthentication.Header, includeForwardedHeaders: false);

        Assert.Equal(HttpStatusCode.NotFound, response.StatusCode);
        Assert.True(response.Headers.CacheControl?.Private);
        Assert.True(response.Headers.CacheControl?.NoStore);
    }

    [Theory]
    [InlineData(MatchStatus.Ongoing, "live", "left", "right", null, "partial")]
    [InlineData(MatchStatus.Ongoing, "waiting-confirmation", "left", null, null, "partial")]
    [InlineData(MatchStatus.Completed, "finished", "left", "right", "draw", "complete")]
    [InlineData(MatchStatus.Completed, "finished", "left", "draw", "left", "complete")]
    [InlineData(MatchStatus.Completed, "finished", "draw", "right", "right", "complete")]
    [InlineData(MatchStatus.Completed, "incomplete", "left", null, null, "partial")]
    [InlineData(MatchStatus.Completed, "finished", "left", null, null, "partial")]
    [InlineData(MatchStatus.Completed, null, null, null, null, "unavailable")]
    public async Task CandleBattleProjectsOnlyConfirmedRoundsAndRequiresCoverageForFinalResult(
        MatchStatus matchStatus, string? feedStatus, string? firstWinner, string? secondWinner,
        string? expectedResult, string expectedCoverage)
    {
        await using var app = await StartAsync(true, true);
        await using var db = await app.Services.GetRequiredService<IDbContextFactory<EthicAIDbContext>>().CreateDbContextAsync();
        var match = await db.Match.SingleAsync();
        var now = DateTimeOffset.UtcNow;
        var period = CandleBattlesResolver.PeriodMs;
        var startMs = CandleBattlesResolver.FirstOpen(now.AddMinutes(-20).ToUnixTimeMilliseconds());
        match.StartTime = DateTimeOffset.FromUnixTimeMilliseconds(startMs).UtcDateTime;
        match.Status = matchStatus;
        match.ScoreA = 100;
        match.EndTime = matchStatus == MatchStatus.Completed
            ? DateTimeOffset.FromUnixTimeMilliseconds(startMs + 2 * period).UtcDateTime : null;
        if (feedStatus is not null)
            db.Set<CandleBattlesState>().Add(new CandleBattlesState
            {
                MatchId = 1, Status = feedStatus, UpdatedAtUtc = now.UtcDateTime,
                Complete = feedStatus is "finished" or "incomplete"
            });
        AddRound(firstWinner, startMs);
        AddRound(secondWinner, startMs + period);
        await db.SaveChangesAsync();

        using var client = new HttpClient();
        async Task<JsonElement> Read(string path)
        {
            using var response = await SendAsync(client, app, "/internal/candle-battle/matches/1/" + path,
                "candle-route-test-key", CandleBattleInternalAuthentication.Header);
            Assert.Equal(HttpStatusCode.OK, response.StatusCode);
            using var json = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
            return json.RootElement.Clone();
        }
        var summary = await Read("summary");
        Assert.Equal(expectedCoverage, summary.GetProperty("coverage").GetString());
        Assert.Equal(expectedResult, summary.GetProperty("result").GetString());
        Assert.Equal(expectedResult is not null, summary.GetProperty("final").GetBoolean());
        Assert.Equal(new[] { firstWinner, secondWinner }.Count(w => w == "left"), summary.GetProperty("scoreLeft").GetInt32());
        Assert.False(summary.TryGetProperty("rounds", out _));
        var firstPage = await Read("rounds?limit=1");
        var rounds = firstPage.GetProperty("rounds");
        if (firstWinner is null) Assert.Empty(rounds.EnumerateArray());
        else
        {
            Assert.Equal(firstWinner, rounds[0].GetProperty("winner").GetString());
            Assert.Equal(1, rounds[0].GetProperty("roundNumber").GetInt32());
        }
        if (secondWinner is not null)
        {
            Assert.Equal(1, firstPage.GetProperty("nextOffset").GetInt32());
            var secondPage = await Read("rounds?offset=1&limit=1");
            Assert.Equal(secondWinner, secondPage.GetProperty("rounds")[0].GetProperty("winner").GetString());
            Assert.Equal(JsonValueKind.Null, secondPage.GetProperty("nextOffset").ValueKind);
        }

        void AddRound(string? winner, long openMs)
        {
            if (winner is null) return;
            CandleBattlesCandleDto Candle(string symbol, decimal close) =>
                new(symbol, openMs, openMs + period, openMs + period, 100, 105, 95, close, 10, true);
            db.Set<CandleBattlesRound>().Add(new CandleBattlesRound
            {
                MatchId = 1, OpenTimeUtc = DateTimeOffset.FromUnixTimeMilliseconds(openMs).UtcDateTime,
                ConfirmedAtUtc = DateTimeOffset.FromUnixTimeMilliseconds(openMs + period).UtcDateTime,
                LeftCandleJson = JsonSerializer.Serialize(Candle("BTCUSDT", winner == "left" ? 102 : 100)),
                RightCandleJson = JsonSerializer.Serialize(Candle("ETHUSDT", winner == "right" ? 102 : 100)),
                RuleVersion = CandleBattlesResolver.LegacyStrengthVersion,
                Winner = "draw"
            });
        }
    }

    private static async Task<WebApplication> StartAsync(bool enabled, bool allowSocketPeer, bool useRouteGuard = true)
    {
        var builder = WebApplication.CreateSlimBuilder(new WebApplicationOptions
        {
            ContentRootPath = Path.GetTempPath(),
            EnvironmentName = "Testing"
        });
        builder.WebHost.ConfigureKestrel(options => options.Listen(IPAddress.Loopback, 0));
        builder.Services.AddControllers().AddApplicationPart(typeof(WhaleOceanSummaryController).Assembly);
        builder.Services.AddDbContextFactory<EthicAIDbContext>(options =>
            options.UseInMemoryDatabase("whale-route-" + Guid.NewGuid()));
        builder.Services.AddScoped<WhaleOceanSummaryQuery>();
        builder.Services.AddScoped<ArenaPressureSnapshotQuery>();
        builder.Services.AddScoped<CandleBattleReadQuery>();
        builder.Services.Configure<ArenaPressureReadOptions>(options =>
        {
            options.Enabled = enabled;
            options.InternalApiKey = "arena-route-test-key";
            options.AllowedPeerAddresses = [allowSocketPeer ? IPAddress.Loopback.ToString() : ForwardedPeer];
        });
        builder.Services.Configure<WhaleOceanReadOptions>(options =>
        {
            options.Enabled = enabled;
            options.InternalApiKey = ReadKey;
            options.AllowedPeerAddresses = [allowSocketPeer ? IPAddress.Loopback.ToString() : ForwardedPeer];
        });
        builder.Services.Configure<CandleBattleReadOptions>(options =>
        {
            options.Enabled = enabled;
            options.InternalApiKey = "candle-route-test-key";
            options.AllowedPeerAddresses = [allowSocketPeer ? IPAddress.Loopback.ToString() : ForwardedPeer];
        });
        var candleScheme = CandleBattleInternalAuthentication.SchemeName;
        var scheme = WhaleOceanInternalAuthentication.SchemeName;
        var arenaScheme = ArenaPressureInternalAuthentication.SchemeName;
        builder.Services.AddAuthentication(JwtBearerDefaults.AuthenticationScheme)
            .AddJwtBearer()
            .AddScheme<AuthenticationSchemeOptions, WhaleOceanInternalAuthentication>(scheme, _ => { })
            .AddScheme<AuthenticationSchemeOptions, ArenaPressureInternalAuthentication>(arenaScheme, _ => { })
            .AddScheme<AuthenticationSchemeOptions, CandleBattleInternalAuthentication>(candleScheme, _ => { });
        builder.Services.AddAuthorization(options =>
        {
            options.FallbackPolicy = new AuthorizationPolicyBuilder().RequireAuthenticatedUser().Build();
            options.AddPolicy(scheme, policy => policy.AddAuthenticationSchemes(scheme).RequireAuthenticatedUser());
            options.AddPolicy(candleScheme, policy => policy.AddAuthenticationSchemes(candleScheme).RequireAuthenticatedUser());
            options.AddPolicy(arenaScheme, policy => policy.AddAuthenticationSchemes(arenaScheme).RequireAuthenticatedUser());
        });
        builder.Services.AddRateLimiter(options =>
        {
            foreach (var policy in new[] { scheme, arenaScheme, candleScheme })
                options.AddConcurrencyLimiter(policy, limiter =>
                {
                    limiter.PermitLimit = 2;
                    limiter.QueueLimit = 0;
                });
        });

        var app = builder.Build();
        if (useRouteGuard)
            app.UseMiddleware<WhaleOceanInternalRouteMiddleware>();
        else
            app.Use(async (context, next) =>
            {
                context.Items[WhaleOceanInternalAuthentication.SocketPeerKey] = context.Connection.RemoteIpAddress;
                await next(context);
            });
        app.UseMiddleware<ArenaPressureInternalRouteMiddleware>();
        app.UseMiddleware<CandleBattleInternalRouteMiddleware>();
        app.UseForwardedHeaders(new ForwardedHeadersOptions { ForwardedHeaders = ForwardedHeaders.XForwardedFor });
        app.UseRouting();
        app.UseRateLimiter();
        app.UseAuthentication();
        app.UseAuthorization();
        app.MapControllers();

        // Pending matches exercise the real controller without PostgreSQL aggregation.
        await using var db = await app.Services.GetRequiredService<IDbContextFactory<EthicAIDbContext>>().CreateDbContextAsync();
        db.Match.Add(new Match
        {
            MatchId = 1, Status = MatchStatus.Pending,
            TeamA = new Team { Currency = new Currency { Symbol = "BTCUSDT" } },
            TeamB = new Team { Currency = new Currency { Symbol = "ETHUSDT" } }
        });
        await db.SaveChangesAsync();
        await app.StartAsync();
        return app;
    }

    private static async Task<HttpResponseMessage> SendAsync(HttpClient client, WebApplication app, string path, string? key,
        string header = WhaleOceanInternalAuthentication.Header, bool includeForwardedHeaders = true)
    {
        var origin = app.Services.GetRequiredService<IServer>().Features.Get<IServerAddressesFeature>()!.Addresses.Single();
        var target = new Uri(origin + path, new UriCreationOptions { DangerousDisablePathAndQueryCanonicalization = true });
        using var request = new HttpRequestMessage(HttpMethod.Get, target);
        if (includeForwardedHeaders)
        {
            request.Headers.Add("X-Forwarded-For", ForwardedPeer);
            request.Headers.Add("Forwarded", $"for={ForwardedPeer}");
        }
        if (key is not null) request.Headers.Add(header, key);
        return await client.SendAsync(request);
    }
}
