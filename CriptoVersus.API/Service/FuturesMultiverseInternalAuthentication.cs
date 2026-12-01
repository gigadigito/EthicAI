using System.Security.Claims;
using System.Security.Cryptography;
using System.Text;
using BLL.FuturesMultiverse;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Authorization;
using Microsoft.Extensions.Options;

namespace CriptoVersus.API.Services;

public static class FuturesMultiverseInternalAuthentication
{
    public const string SchemeName = "FuturesMultiverseInternal";
    public const string PolicyName = "FuturesMultiverseInternalOnly";
    public const string HeaderName = "X-Futures-Multiverse-Key";

    public static AuthenticationBuilder AddFuturesMultiverseInternalAuthentication(this AuthenticationBuilder builder)
        => builder.AddScheme<AuthenticationSchemeOptions, FuturesMultiverseInternalAuthenticationHandler>(SchemeName, _ => { });

    public static AuthorizationOptions AddFuturesMultiverseInternalPolicy(this AuthorizationOptions options)
    {
        options.AddPolicy(PolicyName, policy =>
        {
            policy.AddAuthenticationSchemes(SchemeName);
            policy.RequireAuthenticatedUser();
        });
        return options;
    }
}

public sealed class FuturesMultiverseInternalAuthenticationHandler(
    IOptionsMonitor<AuthenticationSchemeOptions> schemeOptions,
    ILoggerFactory logger,
    System.Text.Encodings.Web.UrlEncoder encoder,
    IOptions<FuturesMultiverseOptions> options)
    : AuthenticationHandler<AuthenticationSchemeOptions>(schemeOptions, logger, encoder)
{
    protected override Task<AuthenticateResult> HandleAuthenticateAsync()
    {
        var expected = options.Value.InternalApiKey?.Trim();
        if (string.IsNullOrWhiteSpace(expected)
            || !Request.Headers.TryGetValue(FuturesMultiverseInternalAuthentication.HeaderName, out var supplied))
        {
            return Task.FromResult(AuthenticateResult.NoResult());
        }

        var expectedBytes = Encoding.UTF8.GetBytes(expected);
        var suppliedBytes = Encoding.UTF8.GetBytes(supplied.ToString().Trim());
        if (!CryptographicOperations.FixedTimeEquals(expectedBytes, suppliedBytes))
            return Task.FromResult(AuthenticateResult.Fail("Invalid internal Futures Multiverse credential."));

        var identity = new ClaimsIdentity(
            [new Claim(ClaimTypes.NameIdentifier, "criptoversus-web")],
            FuturesMultiverseInternalAuthentication.SchemeName);
        return Task.FromResult(AuthenticateResult.Success(
            new AuthenticationTicket(new ClaimsPrincipal(identity), FuturesMultiverseInternalAuthentication.SchemeName)));
    }
}
