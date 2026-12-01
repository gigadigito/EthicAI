using System.Threading.RateLimiting;
using Microsoft.AspNetCore.RateLimiting;

namespace CriptoVersus.API.Services;

/// <summary>
/// Per-IP fixed-window rate limiter protecting anonymous Futures Multiverse read endpoints
/// from excessive polling by bots or external agents while allowing normal Web/API usage.
/// </summary>
public static class FuturesMultiverseRateLimiter
{
    public const string PolicyName = "futures-multiverse";
    public const int DefaultPermitLimitPerMinute = 120;

    public static void AddFuturesMultiverseRateLimiting(
        this RateLimiterOptions options,
        int permitLimit = DefaultPermitLimitPerMinute)
    {
        ArgumentNullException.ThrowIfNull(options);

        var limit = Math.Clamp(permitLimit, 1, 100_000);
        options.RejectionStatusCode = StatusCodes.Status429TooManyRequests;
        options.OnRejected = (context, _) =>
        {
            context.HttpContext.Response.Headers.RetryAfter = "60";
            return ValueTask.CompletedTask;
        };

        options.AddPolicy(PolicyName, httpContext =>
        {
            var partitionKey = httpContext.Connection.RemoteIpAddress?.ToString() ?? "unknown";
            return RateLimitPartition.GetFixedWindowLimiter(partitionKey, _ => new FixedWindowRateLimiterOptions
            {
                PermitLimit = limit,
                Window = TimeSpan.FromMinutes(1),
                QueueLimit = 0,
                AutoReplenishment = true
            });
        });
    }
}
