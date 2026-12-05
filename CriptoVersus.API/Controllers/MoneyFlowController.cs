using CriptoVersus.API.Services;
using DTOs;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Extensions.Options;

namespace CriptoVersus.API.Controllers;

[ApiController]
[AllowAnonymous]
[Route("internal/market-flow")]
public sealed class MoneyFlowController : ControllerBase
{
    private readonly IMoneyFlowWorkerAuthenticationService _authentication;
    private readonly MoneyFlowDispatcher _dispatcher;
    private readonly IOptions<MoneyFlowTransportOptions> _options;
    private readonly MoneyFlowMetrics _metrics;
    private readonly WhaleOceanScoreStore _scoreStore;
    private readonly ILogger<MoneyFlowController> _logger;

    public MoneyFlowController(
        IMoneyFlowWorkerAuthenticationService authentication,
        MoneyFlowDispatcher dispatcher,
        IOptions<MoneyFlowTransportOptions> options,
        MoneyFlowMetrics metrics,
        WhaleOceanScoreStore scoreStore,
        ILogger<MoneyFlowController> logger)
    {
        _authentication = authentication;
        _dispatcher = dispatcher;
        _options = options;
        _metrics = metrics;
        _scoreStore = scoreStore;
        _logger = logger;
    }

    [HttpPost("batches")]
    [RequestSizeLimit(512_000)]
    public async Task<ActionResult<MoneyFlowTransportAccepted>> Post(
        [FromBody] MoneyFlowTransportRequest request,
        CancellationToken ct)
    {
        var options = _options.Value.Validate();
        if (!options.Enabled || !options.TransportEnabled)
            return NotFound();
        if (!_authentication.IsAuthorized(Request))
            return Unauthorized(new { ok = false, reason = "invalid-money-flow-worker-key" });
        if (request is null || string.IsNullOrWhiteSpace(request.SourceId) || request.SourceId.Length > 128)
            return BadRequest(new { ok = false, reason = "invalid-source-id" });
        if (request.Batches is null || request.Batches.Count is < 1 or > 100 || request.Batches.Count > options.MaxBatchCount)
            return BadRequest(new { ok = false, reason = "invalid-batch-count" });

        var now = DateTimeOffset.UtcNow;
        foreach (var batch in request.Batches)
        {
            var rejection = GetBatchRejection(batch, now, options.ReplayWindowMinutes);
            if (rejection is not null)
            {
                _metrics.Rejected.Add(1, new KeyValuePair<string, object?>("reason", rejection));
                _logger.LogDebug("Money-flow batch rejected. Reason={Reason}", rejection);
                return BadRequest(new { ok = false, reason = "invalid-money-flow-batch" });
            }
        }

        // Persist before acknowledging the worker. The transport retry then
        // becomes safe even if the API process stops before SignalR publish.
        _logger.LogDebug(
            "Money-flow batch accepted for Whale Ocean scoring. SourceId={SourceId} Batches={BatchCount} TradeCount={TradeCount} CreatureTradeCount={CreatureTradeCount} Points={Points}",
            request.SourceId,
            request.Batches.Count,
            request.Batches.Sum(batch => batch.TradeCount),
            request.Batches.Sum(batch => batch.CreatureCounts.TradeCount),
            request.Batches.Sum(batch => batch.CreatureCounts.Points));
        if (request.Batches.Sum(batch => batch.TradeCount) > 0
            && request.Batches.Sum(batch => batch.CreatureCounts.TradeCount) == 0)
        {
            _logger.LogWarning(
                "Whale Ocean received real trades without CreatureCounts. SourceId={SourceId}; redeploy the Worker with the Whale Ocean market-flow contract.",
                request.SourceId);
        }
        await _scoreStore.PersistAsync(request.SourceId, request.Batches, ct);
        return Accepted(await _dispatcher.EnqueueAsync(request, ct));
    }

    private static string? GetBatchRejection(MoneyFlowBatchDto? batch, DateTimeOffset now, int replayWindowMinutes)
    {
        if (batch is null) return "missing_batch";
        if (batch.Symbol is not { Length: >= 2 and <= 30 } || !batch.Symbol.All(char.IsLetterOrDigit))
            return "invalid_symbol";
        if (batch.Sequence < 1 || batch.TradeCount < 1) return "invalid_sequence_or_trade_count";
        if (batch.WindowEndUtc <= batch.WindowStartUtc || batch.WindowEndUtc - batch.WindowStartUtc > TimeSpan.FromMinutes(1))
            return "invalid_time_window";
        if (batch.EventTimeUtc == default || batch.ReceivedAtUtc == default || batch.PublishedAtUtc == default
            || batch.PublishedAtUtc < now.AddMinutes(-replayWindowMinutes) || batch.PublishedAtUtc > now.AddMinutes(2)
            || batch.ReceivedAtUtc > now.AddMinutes(2))
            return "invalid_timestamp";
        if (batch.TotalBaseQuantity < 0 || batch.TakerBuyBaseQuantity < 0 || batch.TakerSellBaseQuantity < 0
            || batch.TakerBuyQuote < 0 || batch.TakerSellQuote < 0)
            return "invalid_quantity";
        if (batch.FirstPrice <= 0 || batch.LastPrice <= 0 || batch.HighPrice <= 0 || batch.LowPrice <= 0)
            return "invalid_price";

        // Older Workers may omit CreatureCounts during a rolling deployment;
        // those batches remain valid but cannot contribute species points.
        var counts = batch.CreatureCounts;
        if (counts is not { Buy: { } buy, Sell: { } sell }
            || buy.Small < 0 || buy.Medium < 0 || buy.Large < 0 || buy.Shark < 0 || buy.Whale < 0
            || sell.Small < 0 || sell.Medium < 0 || sell.Large < 0 || sell.Shark < 0 || sell.Whale < 0
            || (counts.TradeCount > 0 && counts.TradeCount != batch.TradeCount))
            return "invalid_creature_counts";
        return null;
    }
}
