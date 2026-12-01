using CriptoVersus.API.Hubs;
using CriptoVersus.API.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.SignalR;
using System.Text.Json;

[ApiController]
[AllowAnonymous]
[Route("api/dashboard")]
public class DashboardNotifyController : ControllerBase
{
    private readonly IHubContext<DashboardHub> _hub;
    private readonly IFuturesMultiverseCacheInvalidator? _multiverseCache;

    public DashboardNotifyController(
        IHubContext<DashboardHub> hub,
        IFuturesMultiverseCacheInvalidator? multiverseCache = null)
    {
        _hub = hub;
        _multiverseCache = multiverseCache;
    }

    [HttpPost("notify")]
    public async Task<IActionResult> Notify()
    {
        _multiverseCache?.InvalidateAll();

        var instance = new
        {
            reason = "pg_notify",
            utc = DateTimeOffset.UtcNow.ToString("O"),
            apiMachine = Environment.MachineName,
            apiPid = Environment.ProcessId,
            app = AppDomain.CurrentDomain.FriendlyName
        };

        await _hub.Clients.All.SendAsync("dashboard_changed", JsonSerializer.Serialize(instance));

        return Ok(new { ok = true, instance });
    }
}
