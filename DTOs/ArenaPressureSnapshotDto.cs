namespace DTOs;

public sealed record ArenaPressureSnapshotDto(
    int MatchId, string MatchStatus, string Phase, string Coverage,
    DateTimeOffset GeneratedAtUtc, DateTimeOffset? AsOfUtc, DateTimeOffset? MarketObservedAtUtc,
    DateTimeOffset? ScoreUpdatedAtUtc, ArenaPressureAssetDto AssetA, ArenaPressureAssetDto AssetB,
    ArenaPressureComponentsDto? Components);

public sealed record ArenaPressureAssetDto(
    string Symbol, int? PressurePercent, decimal? VariationPercent, DateTimeOffset? ObservedAtUtc,
    string? MarketSource, string? QuoteVolume24h, string? QuoteCurrency);

public sealed record ArenaPressureComponentsDto(
    int ScoreA, int ScoreB, string LeaderSymbol, string MomentumOwnerSymbol,
    int Competitiveness, int EffectiveHotScore);
