using System.Diagnostics;
using BLL.FuturesMultiverse;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;

namespace CriptoVersus.Worker;

/// <summary>
/// Dedicated background service for Futures Multiverse Monte Carlo simulations and post-horizon
/// outcome verification. Kept separate from the main match/settlement cycle in <see cref="Worker"/>.
/// </summary>
public sealed class FuturesMultiverseWorker(
    IServiceScopeFactory scopeFactory,
    IOptions<FuturesMultiverseOptions> multiverseOptions,
    IOptions<CriptoVersusWorkerOptions> workerOptions,
    IHttpClientFactory httpClientFactory,
    ILogger<FuturesMultiverseWorker> logger) : BackgroundService
{
    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        var opts = multiverseOptions.Value;
        if (!opts.Enabled)
        {
            logger.LogInformation("Futures Multiverse worker is disabled via configuration.");
            return;
        }

        var intervalSeconds = opts.ClampedRefreshIntervalSeconds;
        var interval = TimeSpan.FromSeconds(intervalSeconds);
        logger.LogInformation(
            "Futures Multiverse worker started. cadence={IntervalSeconds}s universes={Universes} horizon={HorizonMinutes}m window={WindowMinutes}m",
            intervalSeconds,
            opts.ClampedTotalUniverses,
            opts.ClampedHorizonMinutes,
            opts.ClampedHistoricalWindowMinutes);

        while (!stoppingToken.IsCancellationRequested)
        {
            var startedAtUtc = DateTime.UtcNow;
            var sw = Stopwatch.StartNew();

            try
            {
                using var cycleCts = CancellationTokenSource.CreateLinkedTokenSource(stoppingToken);
                cycleCts.CancelAfter(TimeSpan.FromSeconds(opts.ClampedCycleTimeoutSeconds));
                using var scope = scopeFactory.CreateScope();
                var cycleService = scope.ServiceProvider.GetRequiredService<FuturesMultiverseCycleService>();
                var summary = await cycleService.RunCycleAsync(startedAtUtc, cycleCts.Token);

                if (summary.ForecastsPersisted > 0 || summary.OutcomesSettled > 0)
                    await NotifyDashboardChangedAsync(stoppingToken);

                logger.LogInformation(
                    "[FUTURES_MULTIVERSE] cycle_completed forecasts_persisted={Persisted} outcomes_settled={Settled} skipped_fresh={Skipped} unavailable={Unavailable} failed={Failed} elapsed_ms={ElapsedMs}",
                    summary.ForecastsPersisted,
                    summary.OutcomesSettled,
                    summary.SkippedFresh,
                    summary.UnavailableCount,
                    summary.FailedCount,
                    sw.ElapsedMilliseconds);
            }
            catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested)
            {
                break;
            }
            catch (OperationCanceledException)
            {
                logger.LogWarning(
                    "Futures Multiverse cycle exceeded timeout of {TimeoutSeconds}s; the next cadence will retry.",
                    opts.ClampedCycleTimeoutSeconds);
            }
            catch (Exception ex)
            {
                logger.LogWarning(ex, "Futures Multiverse cycle failed; will retry on next cadence.");
            }

            try
            {
                await Task.Delay(interval, stoppingToken);
            }
            catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested)
            {
                break;
            }
        }
    }

    private async Task NotifyDashboardChangedAsync(CancellationToken ct)
    {
        var notifyUrl = workerOptions.Value.DashboardNotifyUrl?.Trim();
        if (string.IsNullOrWhiteSpace(notifyUrl))
            return;

        try
        {
            using var client = httpClientFactory.CreateClient();
            client.Timeout = TimeSpan.FromSeconds(5);
            using var request = new HttpRequestMessage(HttpMethod.Post, notifyUrl);
            using var response = await client.SendAsync(request, ct);
            response.EnsureSuccessStatusCode();
        }
        catch (OperationCanceledException) when (ct.IsCancellationRequested)
        {
        }
        catch (Exception ex)
        {
            logger.LogWarning(ex, "Futures Multiverse persisted updates but dashboard notification failed; Web recovery polling will sync.");
        }
    }
}
