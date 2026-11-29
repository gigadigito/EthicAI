namespace DTOs;

public sealed class CandleBattleArcadeTurboCandidateDto
{
    public string VideoFormat { get; init; } = CandleBattleVideoFormats.ArcadeTurbo;
    public int MatchId { get; init; }
    public string AssetASymbol { get; init; } = string.Empty;
    public string AssetBSymbol { get; init; } = string.Empty;
    public DateTime? EndTimeUtc { get; init; }
    public int ScoreA { get; init; }
    public int ScoreB { get; init; }
    public int ConfrontationCount { get; init; }
    public int ExpectedConfrontations { get; init; }
    public int InterestScore { get; init; }
    public int CombinedScore { get; init; }
    public MoneyFlowCoverageSummaryDto MoneyFlowCoverage { get; init; } = new();
    public bool IsEligible { get; init; }
    public bool AlreadyPublished { get; init; }
    public string? PublicationStatus { get; init; }
    public IReadOnlyList<string> SelectionReasons { get; init; } = [];
    public IReadOnlyList<string> RejectionReasons { get; init; } = [];
}

public sealed class CandleBattleArcadeTurboCandidatesResponse
{
    public string VideoFormat { get; init; } = CandleBattleVideoFormats.ArcadeTurbo;
    public DateTime GeneratedAtUtc { get; init; }
    public int LookbackHours { get; init; }
    public int MatchesScanned { get; init; }
    public int EligibleCount { get; init; }
    public int? SelectedMatchId { get; init; }
    public IReadOnlyList<CandleBattleArcadeTurboCandidateDto> Candidates { get; init; } = [];
}

public sealed class CandleBattleArcadeTurboDetailResponse
{
    public string VideoFormat { get; init; } = CandleBattleVideoFormats.ArcadeTurbo;
    public string Category { get; init; } = CandleBattleSocialCategories.ArcadeTurbo;
    public int MatchId { get; init; }
    public string BattleId { get; init; } = string.Empty;
    public string BattleType { get; init; } = "candle_battles_arcade";
    public string Status { get; init; } = string.Empty;
    public string BattleStatus { get; init; } = string.Empty;
    public DateTime? StartTimeUtc { get; init; }
    public DateTime? EndTimeUtc { get; init; }
    public int? DurationMinutes { get; init; }
    public CandleBattleSocialAssetDto AssetA { get; init; } = new();
    public CandleBattleSocialAssetDto AssetB { get; init; } = new();
    public int ScoreA { get; init; }
    public int ScoreB { get; init; }
    public string? WinnerSymbol { get; init; }
    public int ConfrontationCount { get; init; }
    public int ExpectedConfrontations { get; init; }
    public int InterestScore { get; init; }
    public int CombinedScore { get; init; }
    public IReadOnlyList<string> SelectionReasons { get; init; } = [];
    public IReadOnlyList<CandleBattlesRoundDto> Rounds { get; init; } = [];
    public bool ReplayAvailable { get; init; }
    public string? ReplayUnavailableReason { get; init; }
    public MoneyFlowCoverageSummaryDto MoneyFlowCoverage { get; init; } = new();
    public bool ArcadeTurboAvailable { get; init; }
    public string? ArcadeTurboUnavailableReason { get; init; }
    public bool CanPost { get; init; }
    public string? SkipReason { get; init; }
    public bool AlreadyPublished { get; init; }
    public PriceCrossoverPublicationState? Publication { get; init; }
    public DateTime GeneratedAtUtc { get; init; }
}

public sealed class CandleBattleArcadeTurboHighlightResponse
{
    public string VideoFormat { get; init; } = CandleBattleVideoFormats.ArcadeTurbo;
    public CandleBattleArcadeTurboDetailResponse? Highlight { get; init; }
    public bool HasHighlight { get; init; }
    public string? SkipReason { get; init; }
    public DateTime GeneratedAtUtc { get; init; }
    public int LookbackHours { get; init; }
    public int MatchesScanned { get; init; }
    public int EligibleCount { get; init; }
    public IReadOnlyList<CandleBattleArcadeTurboCandidateDto> Candidates { get; init; } = [];
}
