namespace DTOs;

public sealed record WhaleOceanSummaryDto(
    int MatchId, string WindowKind, DateTimeOffset WindowStartUtc, DateTimeOffset WindowEndUtc,
    DateTimeOffset GeneratedAtUtc, IReadOnlyList<WhaleOceanAssetSummaryDto> Assets,
    WhaleOceanControlDto? OceanControl);

public sealed record WhaleOceanAssetSummaryDto(
    string Symbol, DateTimeOffset? LastEventAtUtc, long? AggTradeCount,
    long ExcludedBatchCount, long PartialBatchCount,
    WhaleOceanCoverageDto FinancialCoverage, WhaleOceanCoverageDto ClassificationCoverage,
    MoneyFlowCreatureCountsDto? Categories, long? VisualPoints,
    string? QuoteCurrency, string? TakerBuyQuote, string? TakerSellQuote, string? NetQuote,
    decimal? TakerBuyShare, decimal? TakerSellShare, string? FinancialDominance);

public sealed record WhaleOceanCoverageDto(string Status, long? CoveredAggTradeCount);

public sealed record WhaleOceanControlDto(decimal AssetAPercent, decimal AssetBPercent);
