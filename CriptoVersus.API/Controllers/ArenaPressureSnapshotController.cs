using CriptoVersus.API.Services;
using DTOs;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;

namespace CriptoVersus.API.Controllers;

[ApiController]
[ApiExplorerSettings(IgnoreApi = true)]
[Authorize(Policy = ArenaPressureInternalAuthentication.SchemeName)]
[EnableRateLimiting(ArenaPressureInternalAuthentication.SchemeName)]
[Route(ArenaPressureInternalRouteMiddleware.RoutePrefix + "/matches/{matchId:int}/summary")]
public sealed class ArenaPressureSnapshotController(ArenaPressureSnapshotQuery query) : ControllerBase
{
    [HttpGet]
    public async Task<ActionResult<ArenaPressureSnapshotDto>> Get(int matchId, CancellationToken ct)
    {
        if (matchId <= 0) return BadRequest();
        var snapshot = await query.GetAsync(matchId, ct);
        return snapshot is null ? NotFound() : Ok(snapshot);
    }
}
