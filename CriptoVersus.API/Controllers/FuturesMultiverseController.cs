using CriptoVersus.API.Services;
using DTOs;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;

namespace CriptoVersus.API.Controllers;

/// <summary>
/// Read-only internal endpoints exposing persisted Futures Multiverse Monte Carlo projections
/// to the Web server. Queries never trigger new simulations.
/// </summary>
[ApiController]
[Route("api/v1/futures-multiverse")]
[Produces("application/json")]
[Tags("Futures Multiverse")]
public sealed class FuturesMultiverseController(IFuturesMultiverseQueryService queryService) : ControllerBase
{
    [HttpGet("{matchId:int}")]
    [Authorize(Policy = FuturesMultiverseInternalAuthentication.PolicyName)]
    [EnableRateLimiting(FuturesMultiverseRateLimiter.PolicyName)]
    [EndpointSummary("Get latest Futures Multiverse projection for a match")]
    [EndpointDescription("Returns the latest persisted correlated Monte Carlo GBM simulation snapshot (probabilities in [0, 1], counts, volatility, correlation, aggregated chart histograms and deterministic illustrative trajectories, and post-horizon outcome if settled). Strictly read-only: querying does not trigger new simulations.")]
    [ProducesResponseType(typeof(FuturesMultiverseDto), StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    [ProducesResponseType(StatusCodes.Status429TooManyRequests)]
    public async Task<ActionResult<FuturesMultiverseDto>> GetLatest(int matchId, CancellationToken ct = default)
    {
        if (matchId <= 0)
            return BadRequest(new { error = "invalid_match_id" });

        var dto = await queryService.GetLatestAsync(matchId, ct);
        if (dto is null)
            return NotFound(new { error = "match_not_found" });

        if (!dto.Available)
        {
            Response.Headers.CacheControl = "no-store, no-cache";
        }
        else if (dto.IsFinished && dto.Outcome is not null)
        {
            Response.Headers.CacheControl = "private, max-age=60";
        }
        else
        {
            Response.Headers.CacheControl = "private, max-age=10";
        }

        return Ok(dto);
    }

    [HttpGet("{matchId:int}/history")]
    [Authorize(Policy = FuturesMultiverseInternalAuthentication.PolicyName)]
    [EnableRateLimiting(FuturesMultiverseRateLimiter.PolicyName)]
    [EndpointSummary("Get chronological Futures Multiverse forecast history for a match")]
    [EndpointDescription("Returns immutable persisted forecasts in chronological order along with observed outcomes when matured. Strictly read-only.")]
    [ProducesResponseType(typeof(FuturesMultiverseHistoryDto), StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    [ProducesResponseType(StatusCodes.Status429TooManyRequests)]
    public async Task<ActionResult<FuturesMultiverseHistoryDto>> GetHistory(
        int matchId,
        [FromQuery] int take = 20,
        CancellationToken ct = default)
    {
        if (matchId <= 0 || take is < 1 or > 100)
            return BadRequest(new { error = "invalid_futures_multiverse_query" });

        var history = await queryService.GetHistoryAsync(matchId, take, ct);
        if (history is null)
            return NotFound(new { error = "match_not_found" });

        Response.Headers.CacheControl = "private, max-age=15";
        return Ok(history);
    }
}
