using System.Net;
using System.Security.Claims;
using System.Security.Cryptography;
using System.Text;
using System.Text.Encodings.Web;
using Microsoft.AspNetCore.Authentication;
using Microsoft.Extensions.Options;

namespace CriptoVersus.API.Services;

public sealed class CandleBattleReadOptions
{
    public const string SectionName = "CandleBattle:InternalRead";
    public bool Enabled { get; set; }
    public string? InternalApiKey { get; set; }
    public string[] AllowedPeerAddresses { get; set; } = [];
}

public sealed class CandleBattleInternalAuthentication(
    IOptionsMonitor<AuthenticationSchemeOptions> schemeOptions, ILoggerFactory logger,
    UrlEncoder encoder, IOptions<CandleBattleReadOptions> options)
    : AuthenticationHandler<AuthenticationSchemeOptions>(schemeOptions, logger, encoder)
{
    public const string SchemeName = "CandleBattleInternalRead";
    public const string Header = "X-Candle-Battle-Read-Key";
    public static readonly object SocketPeerKey = new();

    protected override Task<AuthenticateResult> HandleAuthenticateAsync()
    {
        var expected = options.Value.InternalApiKey?.Trim();
        if (!options.Value.Enabled ||
            !WhaleOceanInternalAuthentication.IsAllowedPeer(Context.Items[SocketPeerKey] as IPAddress, options.Value.AllowedPeerAddresses) ||
            string.IsNullOrWhiteSpace(expected) ||
            !Request.Headers.TryGetValue(Header, out var supplied) || supplied.Count != 1 ||
            !CryptographicOperations.FixedTimeEquals(
                Encoding.UTF8.GetBytes(expected), Encoding.UTF8.GetBytes(supplied.ToString().Trim())))
            return Task.FromResult(AuthenticateResult.NoResult());

        var identity = new ClaimsIdentity([new Claim(ClaimTypes.NameIdentifier, "candle-battle-reader")], SchemeName);
        return Task.FromResult(AuthenticateResult.Success(new AuthenticationTicket(new ClaimsPrincipal(identity), SchemeName)));
    }

    protected override Task HandleChallengeAsync(AuthenticationProperties properties)
    {
        Response.StatusCode = !options.Value.Enabled ||
            !WhaleOceanInternalAuthentication.IsAllowedPeer(Context.Items[SocketPeerKey] as IPAddress, options.Value.AllowedPeerAddresses)
            ? StatusCodes.Status404NotFound
            : StatusCodes.Status401Unauthorized;
        Response.Headers.CacheControl = "private, no-store";
        return Task.CompletedTask;
    }
}

public sealed class CandleBattleInternalRouteMiddleware(RequestDelegate next)
{
    public const string RoutePrefix = "/internal/candle-battle";

    public Task InvokeAsync(HttpContext context, IOptions<CandleBattleReadOptions> options)
        => WhaleOceanInternalRouteMiddleware.Guard(context, next, RoutePrefix, options.Value.Enabled,
            options.Value.AllowedPeerAddresses, CandleBattleInternalAuthentication.SocketPeerKey);
}
