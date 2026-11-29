using CriptoVersus.API.Services;
using DTOs;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace CriptoVersus.API.Controllers;

[ApiController]
[Route("api/social/candle-battle-arcade-turbo")]
public sealed class CandleBattleArcadeTurboController(
    ICandleBattleArcadeTurboService arcadeTurbo,
    ICandleBattleArcadeTurboPublicationService publication,
    ILogger<CandleBattleArcadeTurboController> logger) : ControllerBase
{
    [AllowAnonymous, HttpGet("highlight")]
    [ProducesResponseType(typeof(CandleBattleArcadeTurboHighlightResponse), StatusCodes.Status200OK)]
    public async Task<ActionResult<CandleBattleArcadeTurboHighlightResponse>> GetHighlight(
        [FromQuery] int lookbackHours = 24,
        [FromQuery] string language = "pt-BR",
        [FromQuery] bool includeRounds = true,
        CancellationToken ct = default)
        => Ok(await arcadeTurbo.GetHighlightAsync(lookbackHours, language, includeRounds, ct));

    [Authorize(Policy = SocialAutomationDefaults.PolicyName), HttpGet("candidates")]
    [ProducesResponseType(typeof(CandleBattleArcadeTurboCandidatesResponse), StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status401Unauthorized)]
    public async Task<ActionResult<CandleBattleArcadeTurboCandidatesResponse>> GetCandidates(
        [FromQuery] int lookbackHours = 24,
        [FromQuery] int take = 10,
        CancellationToken ct = default)
        => Ok(await arcadeTurbo.GetCandidatesAsync(lookbackHours, take, ct));

    [AllowAnonymous, HttpGet("{matchId:int}")]
    [ProducesResponseType(typeof(CandleBattleArcadeTurboDetailResponse), StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    public async Task<ActionResult<CandleBattleArcadeTurboDetailResponse>> GetByMatchId(
        int matchId,
        [FromQuery] string language = "pt-BR",
        [FromQuery] bool includeRounds = true,
        CancellationToken ct = default)
    {
        if (matchId <= 0) return BadRequest(new { error = "matchId_invalido" });
        var result = await arcadeTurbo.GetByMatchIdAsync(matchId, language, includeRounds, ct);
        return result is null ? NotFound() : Ok(result);
    }

    [Authorize(Policy = SocialAutomationDefaults.PolicyName), HttpPost("{matchId:int}/reserve")]
    [ProducesResponseType(typeof(PriceCrossoverPublicationResult), StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    [ProducesResponseType(StatusCodes.Status401Unauthorized)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    [ProducesResponseType(StatusCodes.Status409Conflict)]
    public async Task<ActionResult<PriceCrossoverPublicationResult>> Reserve(
        int matchId,
        [FromBody] PriceCrossoverReserveRequest? request,
        CancellationToken ct = default)
    {
        if (matchId <= 0) return BadRequest(new { error = "matchId_invalido" });
        var battle = await arcadeTurbo.GetByMatchIdAsync(matchId, "pt-BR", false, ct);
        if (battle is null) return NotFound();
        if (!battle.CanPost)
        {
            return Conflict(new PriceCrossoverPublicationResult
            {
                Success = false,
                Result = battle.SkipReason ?? "ineligible",
                Publication = battle.Publication
            });
        }
        var result = await publication.ReserveAsync(matchId, request ?? new PriceCrossoverReserveRequest(), ct);
        logger.LogInformation("Candle Battle Arcade Turbo reserve: MatchId={MatchId}, Result={Result}", matchId, result.Result);
        return result.Success ? Ok(result) : Conflict(result);
    }

    [Authorize(Policy = SocialAutomationDefaults.PolicyName), HttpPost("{matchId:int}/confirm")]
    [ProducesResponseType(typeof(PriceCrossoverPublicationResult), StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    [ProducesResponseType(StatusCodes.Status401Unauthorized)]
    [ProducesResponseType(StatusCodes.Status409Conflict)]
    public async Task<ActionResult<PriceCrossoverPublicationResult>> Confirm(
        int matchId,
        [FromBody] PriceCrossoverConfirmRequest request,
        CancellationToken ct = default)
    {
        if (matchId <= 0) return BadRequest(new { error = "matchId_invalido" });
        if (request is null || string.IsNullOrWhiteSpace(request.Outcome))
            return BadRequest(new { error = "outcome_obrigatorio" });
        if (request.ReservedAtUtc is null)
            return BadRequest(new { error = "reservedAtUtc_obrigatorio" });
        if (string.Equals(request.Outcome, "posted", StringComparison.OrdinalIgnoreCase)
            && string.IsNullOrWhiteSpace(request.ExternalPostId)
            && string.IsNullOrWhiteSpace(request.ExternalPostUrl))
            return BadRequest(new { error = "confirmacao_externa_obrigatoria" });

        var result = await publication.ConfirmAsync(matchId, request, ct);
        logger.LogInformation("Candle Battle Arcade Turbo confirm: MatchId={MatchId}, Result={Result}", matchId, result.Result);
        return result.Success ? Ok(result) : Conflict(result);
    }

    [Authorize(Policy = SocialAutomationDefaults.PolicyName), HttpPost("{matchId:int}/release")]
    [ProducesResponseType(typeof(PriceCrossoverPublicationResult), StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    [ProducesResponseType(StatusCodes.Status401Unauthorized)]
    [ProducesResponseType(StatusCodes.Status409Conflict)]
    public async Task<ActionResult<PriceCrossoverPublicationResult>> Release(
        int matchId,
        [FromBody] PriceCrossoverReleaseRequest? request,
        CancellationToken ct = default)
    {
        if (matchId <= 0) return BadRequest(new { error = "matchId_invalido" });
        if (request?.ReservedAtUtc is null) return BadRequest(new { error = "reservedAtUtc_obrigatorio" });
        var result = await publication.ReleaseAsync(matchId, request.Reason, request.ReservedAtUtc, ct);
        logger.LogInformation("Candle Battle Arcade Turbo release: MatchId={MatchId}, Result={Result}", matchId, result.Result);
        return result.Success ? Ok(result) : Conflict(result);
    }
}
