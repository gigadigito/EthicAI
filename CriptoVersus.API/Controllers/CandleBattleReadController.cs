using BLL.NFTFutebol;
using CriptoVersus.API.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;

namespace CriptoVersus.API.Controllers;

[ApiController]
[ApiExplorerSettings(IgnoreApi = true)]
[Authorize(Policy = CandleBattleInternalAuthentication.SchemeName)]
[EnableRateLimiting(CandleBattleInternalAuthentication.SchemeName)]
[Route(CandleBattleInternalRouteMiddleware.RoutePrefix + "/matches/{matchId:int}")]
public sealed class CandleBattleReadController(CandleBattleReadQuery query) : ControllerBase
{
    [HttpGet("summary")]
    public Task<IActionResult> Summary(int matchId, CancellationToken ct) => Read(matchId, null, 0, ct);

    [HttpGet("rounds")]
    public Task<IActionResult> Rounds(int matchId, CancellationToken ct, [FromQuery] int offset = 0,
        [FromQuery] int limit = 20) => Read(matchId, offset, limit, ct);

    private async Task<IActionResult> Read(int matchId, int? offset, int limit, CancellationToken ct)
    {
        if (matchId <= 0 || offset is < 0 or > CandleBattlesResolver.ExpectedRounds ||
            (offset.HasValue && limit is (< 1 or > 50)))
            return BadRequest();

        var snapshot = await query.GetAsync(matchId, offset, limit, ct);
        return snapshot is null ? NotFound() : Ok(snapshot);
    }
}
