using CriptoVersus.API.Services;
using DTOs;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;

namespace CriptoVersus.API.Controllers;

[ApiController]
[ApiExplorerSettings(IgnoreApi = true)]
[Authorize(Policy = WhaleOceanInternalAuthentication.SchemeName)]
[EnableRateLimiting(WhaleOceanInternalAuthentication.SchemeName)]
[Route(WhaleOceanInternalRouteMiddleware.RoutePrefix + "/matches/{matchId:int}/summary")]
public sealed class WhaleOceanSummaryController(WhaleOceanSummaryQuery query) : ControllerBase
{
    [HttpGet]
    public async Task<ActionResult<WhaleOceanSummaryDto>> Get(int matchId, CancellationToken ct)
    {
        Response.Headers.CacheControl = "private, no-store";
        if (matchId <= 0) return BadRequest();
        var summary = await query.GetAsync(matchId, ct);
        return summary is null ? NotFound() : Ok(summary);
    }
}
