using System.Net;
using System.Security.Claims;
using System.Security.Cryptography;
using System.Text;
using System.Text.Encodings.Web;
using Microsoft.AspNetCore.Authentication;
using Microsoft.Extensions.Options;

namespace CriptoVersus.API.Services;

public sealed class WhaleOceanReadOptions
{
    public const string SectionName = "WhaleOcean:InternalRead";
    public bool Enabled { get; set; }
    public string? InternalApiKey { get; set; }
    public string[] AllowedPeerAddresses { get; set; } = [];
}

public sealed class WhaleOceanInternalAuthentication(
    IOptionsMonitor<AuthenticationSchemeOptions> schemeOptions, ILoggerFactory logger,
    UrlEncoder encoder, IOptions<WhaleOceanReadOptions> options)
    : AuthenticationHandler<AuthenticationSchemeOptions>(schemeOptions, logger, encoder)
{
    public const string SchemeName = "WhaleOceanInternalRead";
    public const string Header = "X-Whale-Ocean-Read-Key";
    public static readonly object SocketPeerKey = new();

    public static bool IsAllowedPeer(IPAddress? peer, IEnumerable<string> allowedAddresses)
        => peer is not null && allowedAddresses.Any(value =>
            IPAddress.TryParse(value, out var allowed) && NormalizeAddress(peer).Equals(NormalizeAddress(allowed)));

    private static IPAddress NormalizeAddress(IPAddress address)
        => address.IsIPv4MappedToIPv6 ? address.MapToIPv4() : address;

    protected override Task<AuthenticateResult> HandleAuthenticateAsync()
    {
        var expected = options.Value.InternalApiKey?.Trim();
        if (!options.Value.Enabled ||
            !IsAllowedPeer(Context.Items[SocketPeerKey] as IPAddress, options.Value.AllowedPeerAddresses) ||
            string.IsNullOrWhiteSpace(expected) ||
            !Request.Headers.TryGetValue(Header, out var supplied) || supplied.Count != 1 ||
            !CryptographicOperations.FixedTimeEquals(
                Encoding.UTF8.GetBytes(expected), Encoding.UTF8.GetBytes(supplied.ToString().Trim())))
            return Task.FromResult(AuthenticateResult.NoResult());

        var identity = new ClaimsIdentity([new Claim(ClaimTypes.NameIdentifier, "whale-ocean-reader")], SchemeName);
        return Task.FromResult(AuthenticateResult.Success(new AuthenticationTicket(new ClaimsPrincipal(identity), SchemeName)));
    }

    protected override Task HandleChallengeAsync(AuthenticationProperties properties)
    {
        Response.StatusCode = !options.Value.Enabled ||
            !IsAllowedPeer(Context.Items[SocketPeerKey] as IPAddress, options.Value.AllowedPeerAddresses)
            ? StatusCodes.Status404NotFound
            : StatusCodes.Status401Unauthorized;
        Response.Headers.CacheControl = "private, no-store";
        return Task.CompletedTask;
    }
}
