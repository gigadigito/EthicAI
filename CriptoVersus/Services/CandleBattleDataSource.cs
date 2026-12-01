using DTOs;

namespace CriptoVersus.Web.Services;

/// <summary>
/// Single acquisition boundary for Candle Battle presentation data. Blazor
/// components never call the API (or fixtures) directly: the composition root
/// picks the real or the mock implementation, so no component needs to know
/// which source is active.
/// </summary>
public interface ICandleBattleDataSource
{
    /// <summary>Feed refresh cadence for the arena host. <c>null</c> means the source is static and only explicit reloads are needed.</summary>
    TimeSpan? UpdateInterval { get; }

    /// <summary>Whether a live invalidation channel (SignalR) backs this source. Mock data is immutable and never subscribes.</summary>
    bool UsesLiveNotifications { get; }

    /// <summary>Feed of candles/rounds for one match. Returns <c>null</c> when the match is unknown to this source.</summary>
    Task<CandleBattlesFeedDto?> GetFeedAsync(int matchId, long? after, CancellationToken cancellationToken);

    /// <summary>Social card payload for one match. Returns <c>null</c> when the match is unknown to this source.</summary>
    Task<CandleBattleSocialResponse?> GetSocialAsync(int matchId, string language, bool includeRounds, CancellationToken cancellationToken);

    /// <summary>Authoritative official Arcade Turbo match detail (official rounds, scores, winner, coverage).</summary>
    Task<CandleBattleArcadeTurboDetailResponse?> GetArcadeTurboDetailAsync(int matchId, string language, bool includeRounds, CancellationToken cancellationToken);

    /// <summary>Historical Money Flow timeline for one match. Returns <c>null</c> when unavailable/unknown.</summary>
    Task<MatchMoneyFlowHistoryDto?> GetMoneyFlowHistoryAsync(int matchId, int bucketMs, CancellationToken cancellationToken);

    /// <summary>Symbol → logo URL for presentation assets served without external calls. Empty map means the standard logo routes apply.</summary>
    IReadOnlyDictionary<string, string> GetLocalLogos(int matchId);
}

/// <summary>Production source: delegates to the existing CriptoVersus API client without changing any rule or contract.</summary>
public sealed class RealCandleBattleDataSource(CriptoVersusApiClient api) : ICandleBattleDataSource
{
    private const int MaxMoneyFlowPages = 50;

    // Result delivery is presentation-critical at the five-minute boundary.
    // The browser clock remains server anchored, so this only bounds delivery
    // latency and never becomes a second financial clock.
    public TimeSpan? UpdateInterval => TimeSpan.FromSeconds(1);

    public bool UsesLiveNotifications => true;

    public Task<CandleBattlesFeedDto?> GetFeedAsync(int matchId, long? after, CancellationToken cancellationToken)
        => api.GetCandleBattlesAsync(matchId, after, cancellationToken);

    public Task<CandleBattleSocialResponse?> GetSocialAsync(int matchId, string language, bool includeRounds, CancellationToken cancellationToken)
        => api.GetCandleBattleSocialAsync(matchId, language, includeRounds, cancellationToken);

    public Task<CandleBattleArcadeTurboDetailResponse?> GetArcadeTurboDetailAsync(int matchId, string language, bool includeRounds, CancellationToken cancellationToken)
        => api.GetCandleBattleArcadeTurboDetailAsync(matchId, language, includeRounds, cancellationToken);

    public async Task<MatchMoneyFlowHistoryDto?> GetMoneyFlowHistoryAsync(int matchId, int bucketMs, CancellationToken cancellationToken)
    {
        var first = await api.GetCandleBattleMoneyFlowHistoryAsync(matchId, bucketMs, null, null, 5000, cancellationToken);
        if (first is null)
            return null;
        if (!first.HasMore)
            return first;

        var merged = new List<MoneyFlowHistoryBatchDto>(first.Batches);
        var afterMs = first.NextAfterEventTimeMs;
        var afterId = first.NextAfterId;
        var hasMore = first.HasMore;

        for (var pageIndex = 1; hasMore && pageIndex < MaxMoneyFlowPages; pageIndex++)
        {
            cancellationToken.ThrowIfCancellationRequested();
            if (!afterMs.HasValue)
                break;

            var page = await api.GetCandleBattleMoneyFlowHistoryAsync(matchId, bucketMs, afterMs, afterId, 5000, cancellationToken);
            if (page is null || page.Batches.Count == 0)
                break;

            merged.AddRange(page.Batches);
            if (page.NextAfterEventTimeMs == afterMs && page.NextAfterId == afterId)
                break;

            afterMs = page.NextAfterEventTimeMs;
            afterId = page.NextAfterId;
            hasMore = page.HasMore;
        }

        return first with
        {
            Batches = merged,
            HasMore = false,
            NextAfterEventTimeMs = merged.LastOrDefault()?.EventTimeUtc.ToUnixTimeMilliseconds(),
            NextAfterId = merged.LastOrDefault()?.Id
        };
    }

    public IReadOnlyDictionary<string, string> GetLocalLogos(int matchId) => EmptyLogos;

    private static readonly IReadOnlyDictionary<string, string> EmptyLogos = new Dictionary<string, string>();
}
