using DTOs;

namespace CriptoVersus.Web.Services;

/// <summary>
/// Deterministic fictional data source. Serves compiled scenarios by MatchId
/// only — no HTTP, no SignalR, no database, no persistence and no publication
/// side effects. Requests for ids outside the fixtures return <c>null</c>, so
/// fictional data can never mix with real matches.
/// </summary>
public sealed class MockCandleBattleDataSource : ICandleBattleDataSource
{
    private readonly CandleBattleScenarioCatalog _catalog;

    public MockCandleBattleDataSource(CandleBattleScenarioCatalog catalog, IHostEnvironment environment)
    {
        if (!environment.IsDevelopment())
            throw new InvalidOperationException("Candle Battle mock data source is only available in Development.");
        _catalog = catalog;
    }

    public TimeSpan? UpdateInterval => null;

    public bool UsesLiveNotifications => false;

    public Task<CandleBattlesFeedDto?> GetFeedAsync(int matchId, long? after, CancellationToken cancellationToken)
    {
        cancellationToken.ThrowIfCancellationRequested();
        var scenario = _catalog.FindByMatchId(matchId);
        if (scenario is null) return Task.FromResult<CandleBattlesFeedDto?>(null);

        var rounds = after is null
            ? scenario.Rounds
            : scenario.Rounds.Where(r => r.Left.OpenTime > after.Value).ToArray();
        var feed = scenario.Feed with { Rounds = rounds, HasMore = false };
        return Task.FromResult<CandleBattlesFeedDto?>(feed);
    }

    public Task<CandleBattleSocialResponse?> GetSocialAsync(int matchId, string language, bool includeRounds, CancellationToken cancellationToken)
    {
        cancellationToken.ThrowIfCancellationRequested();
        var scenario = _catalog.FindByMatchId(matchId);
        if (scenario is null) return Task.FromResult<CandleBattleSocialResponse?>(null);

        var social = scenario.Social;
        if (!includeRounds) social = CloneWithoutRounds(social);
        return Task.FromResult<CandleBattleSocialResponse?>(social);
    }

    public async Task<CandleBattleArcadeTurboDetailResponse?> GetArcadeTurboDetailAsync(int matchId, string language, bool includeRounds, CancellationToken cancellationToken)
    {
        cancellationToken.ThrowIfCancellationRequested();
        var scenario = _catalog.FindByMatchId(matchId);
        if (scenario is null) return null;

        var social = scenario.Social;
        var mf = await GetMoneyFlowHistoryAsync(matchId, 1000, cancellationToken);
        var coverage = mf?.Coverage ?? new MoneyFlowCoverageSummaryDto
        {
            Available = false,
            UnavailableReason = "no_money_flow_history",
            IsSyntheticFixture = true,
            BucketMs = 1000
        };

        return new CandleBattleArcadeTurboDetailResponse
        {
            VideoFormat = CandleBattleVideoFormats.ArcadeTurbo,
            Category = CandleBattleSocialCategories.ArcadeTurbo,
            MatchId = social.MatchId,
            BattleId = social.BattleId,
            Status = social.Status,
            BattleStatus = social.BattleStatus,
            StartTimeUtc = social.StartTimeUtc,
            EndTimeUtc = social.EndTimeUtc,
            DurationMinutes = social.DurationMinutes,
            AssetA = social.AssetA,
            AssetB = social.AssetB,
            ScoreA = social.ScoreA,
            ScoreB = social.ScoreB,
            WinnerSymbol = social.WinnerSymbol,
            ConfrontationCount = social.ConfrontationCount,
            ExpectedConfrontations = social.ExpectedConfrontations,
            InterestScore = social.InterestScore,
            CombinedScore = social.InterestScore,
            SelectionReasons = social.SelectionReasons,
            Rounds = includeRounds ? scenario.Rounds : [],
            ReplayAvailable = social.ReplayAvailable,
            ReplayUnavailableReason = social.ReplayUnavailableReason,
            MoneyFlowCoverage = coverage,
            ArcadeTurboAvailable = social.ReplayAvailable && coverage.Available,
            ArcadeTurboUnavailableReason = social.ReplayAvailable ? coverage.UnavailableReason : social.ReplayUnavailableReason,
            CanPost = false,
            SkipReason = "synthetic_fixture_dev_only",
            AlreadyPublished = false,
            Publication = null,
            GeneratedAtUtc = DateTime.UtcNow
        };
    }

    public Task<MatchMoneyFlowHistoryDto?> GetMoneyFlowHistoryAsync(int matchId, int bucketMs, CancellationToken cancellationToken)
    {
        cancellationToken.ThrowIfCancellationRequested();
        var scenario = _catalog.FindByMatchId(matchId);
        if (scenario is null) return Task.FromResult<MatchMoneyFlowHistoryDto?>(null);

        var normalizedBucket = Math.Clamp(bucketMs, 250, 5000);
        var batches = new List<MoneyFlowHistoryBatchDto>();
        decimal buyLeft = 0m, sellLeft = 0m, buyRight = 0m, sellRight = 0m;
        int leftCount = 0, rightCount = 0, buyCount = 0, sellCount = 0;
        long nextId = 1;

        for (var roundIdx = 0; roundIdx < scenario.Rounds.Count; roundIdx++)
        {
            var round = scenario.Rounds[roundIdx];
            var openMs = round.Left.OpenTime;
            var offsetsMs = new[] { 20_000L, 95_000L, 175_000L, 245_000L };
            foreach (var side in new[] { "left", "right" })
            {
                var candle = side == "left" ? round.Left : round.Right;
                var symbol = side == "left" ? scenario.LeftSymbol : scenario.RightSymbol;
                var bullBias = candle.Close >= candle.Open;
                for (var slot = 0; slot < offsetsMs.Length; slot++)
                {
                    var eventMs = openMs + offsetsMs[slot];
                    var eventUtc = DateTimeOffset.FromUnixTimeMilliseconds(eventMs);
                    var isPositiveSlot = bullBias ? (slot % 2 == 0 || slot == 3) : (slot % 2 == 1);
                    var isSurge = ((roundIdx * 7 + slot * 3 + (side == "right" ? 2 : 0)) % 9) == 0;
                    var dominantQuote = isSurge
                        ? 42_500m + (roundIdx % 5) * 8_500m
                        : 7_200m + ((roundIdx * 1_350m + slot * 950m) % 14_000m);
                    var minorQuote = Math.Round(dominantQuote * 0.24m, 2);
                    var buyQ = isPositiveSlot ? dominantQuote : minorQuote;
                    var sellQ = isPositiveSlot ? minorQuote : dominantQuote;
                    var netQ = buyQ - sellQ;
                    var refPrice = candle.Close > 0 ? (decimal)candle.Close : 100m;
                    var buyBase = refPrice > 0m ? Math.Round(buyQ / refPrice, 6) : 0m;
                    var sellBase = refPrice > 0m ? Math.Round(sellQ / refPrice, 6) : 0m;

                    var id = nextId++;
                    batches.Add(new MoneyFlowHistoryBatchDto
                    {
                        Id = id,
                        MatchId = scenario.MatchId,
                        Side = side,
                        Symbol = symbol,
                        SourceId = $"synthetic-fixture:{scenario.Key}:{side}",
                        Sequence = roundIdx * 100L + slot + 1L,
                        WindowStartUtc = eventUtc,
                        WindowEndUtc = eventUtc.AddMilliseconds(normalizedBucket),
                        EventTimeUtc = eventUtc,
                        TradeCount = isSurge ? 48 : 16,
                        TakerBuyQuote = buyQ.ToString("G29", System.Globalization.CultureInfo.InvariantCulture),
                        TakerSellQuote = sellQ.ToString("G29", System.Globalization.CultureInfo.InvariantCulture),
                        NetQuote = netQ.ToString("G29", System.Globalization.CultureInfo.InvariantCulture),
                        TotalBaseQuantity = (buyBase + sellBase).ToString("G29", System.Globalization.CultureInfo.InvariantCulture),
                        TakerBuyBaseQuantity = buyBase.ToString("G29", System.Globalization.CultureInfo.InvariantCulture),
                        TakerSellBaseQuantity = sellBase.ToString("G29", System.Globalization.CultureInfo.InvariantCulture),
                        FirstPrice = refPrice.ToString("G29", System.Globalization.CultureInfo.InvariantCulture),
                        LastPrice = refPrice.ToString("G29", System.Globalization.CultureInfo.InvariantCulture),
                        HighPrice = (candle.High > 0 ? (decimal)candle.High : refPrice).ToString("G29", System.Globalization.CultureInfo.InvariantCulture),
                        LowPrice = (candle.Low > 0 ? (decimal)candle.Low : refPrice).ToString("G29", System.Globalization.CultureInfo.InvariantCulture),
                        IsPartial = false,
                        CreatureCounts = new MoneyFlowCreatureCountsDto
                        {
                            Buy = new MoneyFlowCreatureSideCountsDto { Medium = isPositiveSlot ? 1 : 0, Large = isPositiveSlot && isSurge ? 1 : 0 },
                            Sell = new MoneyFlowCreatureSideCountsDto { Medium = !isPositiveSlot ? 1 : 0, Large = !isPositiveSlot && isSurge ? 1 : 0 }
                        }
                    });

                    if (side == "left") { leftCount++; buyLeft += buyQ; sellLeft += sellQ; }
                    else { rightCount++; buyRight += buyQ; sellRight += sellQ; }
                    if (buyQ > 0m) buyCount++;
                    if (sellQ > 0m) sellCount++;
                }
            }
        }

        batches.Sort((a, b) => a.EventTimeUtc.CompareTo(b.EventTimeUtc));
        var expected = Math.Max(1, scenario.Feed.ExpectedRounds);
        var available = scenario.Rounds.Count >= 3 && batches.Count >= 20;

        var history = new MatchMoneyFlowHistoryDto
        {
            MatchId = scenario.MatchId,
            LeftSymbol = scenario.LeftSymbol,
            RightSymbol = scenario.RightSymbol,
            MatchStartTimeUtc = DateTimeOffset.FromUnixTimeMilliseconds(scenario.MatchStartMs),
            MatchEndTimeUtc = DateTimeOffset.FromUnixTimeMilliseconds(scenario.MatchEndMs),
            BucketMs = normalizedBucket,
            Batches = batches,
            HasMore = false,
            NextAfterEventTimeMs = batches.LastOrDefault()?.EventTimeUtc.ToUnixTimeMilliseconds(),
            NextAfterId = batches.LastOrDefault()?.Id,
            Coverage = new MoneyFlowCoverageSummaryDto
            {
                Available = available,
                UnavailableReason = available ? null : "no_money_flow_history",
                IsSyntheticFixture = true,
                TotalBatches = batches.Count,
                BatchesWithQuotes = batches.Count,
                LegacyBatchesWithoutQuotes = 0,
                LeftBatches = leftCount,
                RightBatches = rightCount,
                BuyBatches = buyCount,
                SellBatches = sellCount,
                PartialBatches = 0,
                TotalTakerBuyQuoteLeft = buyLeft,
                TotalTakerSellQuoteLeft = sellLeft,
                TotalTakerBuyQuoteRight = buyRight,
                TotalTakerSellQuoteRight = sellRight,
                CoveredRoundCount = scenario.Rounds.Count,
                ExpectedRoundCount = expected,
                CoverageRatio = Math.Round(Math.Clamp((double)scenario.Rounds.Count / expected, 0d, 1d), 4),
                FirstEventTimeUtc = batches.FirstOrDefault()?.EventTimeUtc,
                LastEventTimeUtc = batches.LastOrDefault()?.EventTimeUtc,
                BucketMs = normalizedBucket
            }
        };

        return Task.FromResult<MatchMoneyFlowHistoryDto?>(history);
    }

    public IReadOnlyDictionary<string, string> GetLocalLogos(int matchId)
        => _catalog.FindByMatchId(matchId)?.Logos ?? EmptyLogos;

    private static CandleBattleSocialResponse CloneWithoutRounds(CandleBattleSocialResponse social)
    {
        var clone = new CandleBattleSocialResponse
        {
            Category = social.Category,
            MatchId = social.MatchId,
            BattleId = social.BattleId,
            BattleType = social.BattleType,
            Status = social.Status,
            BattleStatus = social.BattleStatus,
            StartTimeUtc = social.StartTimeUtc,
            EndTimeUtc = social.EndTimeUtc,
            DurationMinutes = social.DurationMinutes,
            AssetA = social.AssetA,
            AssetB = social.AssetB,
            ScoreA = social.ScoreA,
            ScoreB = social.ScoreB,
            WinnerSymbol = social.WinnerSymbol,
            ConfrontationCount = social.ConfrontationCount,
            ExpectedConfrontations = social.ExpectedConfrontations,
            InterestScore = social.InterestScore,
            SelectionReasons = social.SelectionReasons,
            ReplayAvailable = social.ReplayAvailable,
            ReplayUnavailableReason = social.ReplayUnavailableReason,
            CanPost = social.CanPost,
            SkipReason = social.SkipReason,
            AlreadyPublished = social.AlreadyPublished,
            Publication = social.Publication,
            PublicUrl = social.PublicUrl,
            PublicUrlAvailable = social.PublicUrlAvailable,
            GeneratedAtUtc = social.GeneratedAtUtc
        };
        return clone;
    }

    private static readonly IReadOnlyDictionary<string, string> EmptyLogos = new Dictionary<string, string>();
}
