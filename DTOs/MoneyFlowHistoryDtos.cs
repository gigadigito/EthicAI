namespace DTOs;

public static class CandleBattleVideoFormats
{
    public const string ReplayCinematic = "replay_cinematic";
    public const string ArcadeTurbo = "arcade_turbo";
}

public sealed record MoneyFlowHistoryBatchDto
{
    public long Id { get; init; }
    public int MatchId { get; init; }
    public string Side { get; init; } = string.Empty;
    public string Symbol { get; init; } = string.Empty;
    public string SourceId { get; init; } = string.Empty;
    public long Sequence { get; init; }
    public DateTimeOffset WindowStartUtc { get; init; }
    public DateTimeOffset WindowEndUtc { get; init; }
    public DateTimeOffset EventTimeUtc { get; init; }
    public long TradeCount { get; init; }
    public string TakerBuyQuote { get; init; } = "0";
    public string TakerSellQuote { get; init; } = "0";
    public string NetQuote { get; init; } = "0";
    public string TotalBaseQuantity { get; init; } = "0";
    public string TakerBuyBaseQuantity { get; init; } = "0";
    public string TakerSellBaseQuantity { get; init; } = "0";
    public string FirstPrice { get; init; } = "0";
    public string LastPrice { get; init; } = "0";
    public string HighPrice { get; init; } = "0";
    public string LowPrice { get; init; } = "0";
    public bool IsPartial { get; init; }
    public MoneyFlowCreatureCountsDto CreatureCounts { get; init; } = new();
}

public sealed record MoneyFlowCoverageSummaryDto
{
    public bool Available { get; init; }
    public string? UnavailableReason { get; init; }
    public bool IsSyntheticFixture { get; init; }
    public int TotalBatches { get; init; }
    public int BatchesWithQuotes { get; init; }
    public int LegacyBatchesWithoutQuotes { get; init; }
    public int LeftBatches { get; init; }
    public int RightBatches { get; init; }
    public int BuyBatches { get; init; }
    public int SellBatches { get; init; }
    public int PartialBatches { get; init; }
    public decimal TotalTakerBuyQuoteLeft { get; init; }
    public decimal TotalTakerSellQuoteLeft { get; init; }
    public decimal TotalTakerBuyQuoteRight { get; init; }
    public decimal TotalTakerSellQuoteRight { get; init; }
    public int CoveredRoundCount { get; init; }
    public int ExpectedRoundCount { get; init; }
    public double CoverageRatio { get; init; }
    public int EarlyCoveredRoundCount { get; init; }
    public int MiddleCoveredRoundCount { get; init; }
    public int LateCoveredRoundCount { get; init; }
    public double TimelineSpanRatio { get; init; }
    public DateTimeOffset? FirstEventTimeUtc { get; init; }
    public DateTimeOffset? LastEventTimeUtc { get; init; }
    public int BucketMs { get; init; }
}

public sealed record MatchMoneyFlowHistoryDto
{
    public int MatchId { get; init; }
    public string LeftSymbol { get; init; } = string.Empty;
    public string RightSymbol { get; init; } = string.Empty;
    public DateTimeOffset? MatchStartTimeUtc { get; init; }
    public DateTimeOffset? MatchEndTimeUtc { get; init; }
    public int BucketMs { get; init; }
    public MoneyFlowCoverageSummaryDto Coverage { get; init; } = new();
    public IReadOnlyList<MoneyFlowHistoryBatchDto> Batches { get; init; } = [];
    public bool HasMore { get; init; }
    public long? NextAfterEventTimeMs { get; init; }
    public long? NextAfterId { get; init; }
}
