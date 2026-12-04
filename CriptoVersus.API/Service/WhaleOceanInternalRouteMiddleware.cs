using Microsoft.Extensions.Options;

namespace CriptoVersus.API.Services;

public sealed class WhaleOceanInternalRouteMiddleware(RequestDelegate next)
{
    public const string RoutePrefix = "/internal/whale-ocean";

    public Task InvokeAsync(HttpContext context, IOptions<WhaleOceanReadOptions> readOptions)
    {
        var path = context.Request.Path;
        var candidate = path;
        if (path.Value is { } value && value.Contains("//", StringComparison.Ordinal))
            candidate = "/" + string.Join('/', value.Split('/', StringSplitOptions.RemoveEmptyEntries));

        if (!candidate.StartsWithSegments(RoutePrefix, StringComparison.OrdinalIgnoreCase))
            return next(context);

        // The server has decoded the path. Capture the socket peer before forwarding or routing.
        var peer = context.Connection.RemoteIpAddress;
        context.Response.Headers.CacheControl = "private, no-store";
        var options = readOptions.Value;
        if (!options.Enabled || !WhaleOceanInternalAuthentication.IsAllowedPeer(peer, options.AllowedPeerAddresses))
        {
            context.Response.StatusCode = StatusCodes.Status404NotFound;
            return Task.CompletedTask;
        }

        context.Items[WhaleOceanInternalAuthentication.SocketPeerKey] = peer;
        context.Request.Path = candidate;
        return next(context);
    }
}
