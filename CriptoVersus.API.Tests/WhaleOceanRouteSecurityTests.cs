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
        var scheme = WhaleOceanInternalAuthentication.SchemeName;
        var arenaScheme = ArenaPressureInternalAuthentication.SchemeName;
        builder.Services.AddAuthentication(JwtBearerDefaults.AuthenticationScheme)
            .AddJwtBearer()
            .AddScheme<AuthenticationSchemeOptions, WhaleOceanInternalAuthentication>(scheme, _ => { })
            .AddScheme<AuthenticationSchemeOptions, ArenaPressureInternalAuthentication>(arenaScheme, _ => { });
        builder.Services.AddAuthorization(options =>
        {
            options.FallbackPolicy = new AuthorizationPolicyBuilder().RequireAuthenticatedUser().Build();
            options.AddPolicy(scheme, policy => policy.AddAuthenticationSchemes(scheme).RequireAuthenticatedUser());
            options.AddPolicy(arenaScheme, policy => policy.AddAuthenticationSchemes(arenaScheme).RequireAuthenticatedUser());
        });
        builder.Services.AddRateLimiter(options =>
        {
            foreach (var policy in new[] { scheme, arenaScheme })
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
        string header = WhaleOceanInternalAuthentication.Header)
    {
        var origin = app.Services.GetRequiredService<IServer>().Features.Get<IServerAddressesFeature>()!.Addresses.Single();
        var target = new Uri(origin + path, new UriCreationOptions { DangerousDisablePathAndQueryCanonicalization = true });
        using var request = new HttpRequestMessage(HttpMethod.Get, target);
        request.Headers.Add("X-Forwarded-For", ForwardedPeer);
        request.Headers.Add("Forwarded", $"for={ForwardedPeer}");
        if (key is not null) request.Headers.Add(header, key);
        return await client.SendAsync(request);
    }
}
