using System.Text.Json;
using BLL.NFTFutebol;
using DAL.NftFutebol;
using DTOs;
using EthicAI.EntityModel;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;

namespace CriptoVersus.API.Services;

public interface ICandleBattleArcadeTurboService
{
    Task<CandleBattleArcadeTurboDetailResponse?> GetByMatchIdAsync(
        int matchId,
        string language,
        bool includeRounds,
        CancellationToken ct);

    Task<CandleBattleArcadeTurboHighlightResponse> GetHighlightAsync(
        int lookbackHours,
        string language,
        bool includeRounds,
        CancellationToken ct);

    Task<CandleBattleArcadeTurboCandidatesResponse> GetCandidatesAsync(
        int lookbackHours,
        int take,
        CancellationToken ct);
}

public sealed class CandleBattleArcadeTurboService : ICandleBattleArcadeTurboService
{
    private readonly EthicAIDbContext _db;
    private readonly ICandleBattleArcadeTurboPublicationService _publication;
    private readonly IMoneyFlowHistoryService _moneyFlowHistory;
    private readonly CandleBattleArcadeTurboOptions _options;
    private readonly CandleBattleSocialOptions _socialOptions;
    private readonly ILogger<CandleBattleArcadeTurboService> _logger;

    public CandleBattleArcadeTurboService(
        EthicAIDbContext db,
        ICandleBattleArcadeTurboPublicationService publication,
        IMoneyFlowHistoryService moneyFlowHistory,
        IOptions<CandleBattleArcadeTurboOptions> options,
        IOptions<CandleBattleSocialOptions> socialOptions,
        ILogger<CandleBattleArcadeTurboService> logger)
    {
        _db = db;
        _publication = publication;
        _moneyFlowHistory = moneyFlowHistory;
        _options = options.Value;
        _socialOptions = socialOptions.Value;
        _logger = logger;
    }

    public async Task<CandleBattleArcadeTurboDetailResponse?> GetByMatchIdAsync(
        int matchId,
        string language,
        bool includeRounds,
        CancellationToken ct)
    {
        var match = await _db.Match.AsNoTracking()
            .Include(x => x.TeamA).ThenInclude(x => x.Currency)
            .Include(x => x.TeamB).ThenInclude(x => x.Currency)
            .SingleOrDefaultAsync(x => x.MatchId == matchId, ct);
        if (match is null) return null;

        var state = await _db.Set<CandleBattlesState>().AsNoTracking()
            .SingleOrDefaultAsync(x => x.MatchId == matchId, ct);
        var query = _db.Set<CandleBattlesRound>().AsNoTracking().Where(x => x.MatchId == matchId);
        if (match.StartTime.HasValue)
        {
            var startMs = ToUnixMs(match.StartTime.Value);
            var endMs = match.EndTime.HasValue ? ToUnixMs(match.EndTime.Value) : (long?)null;
            var firstMs = CandleBattlesResolver.FirstRequiredOpen(startMs);
            var windowCloseMs = CandleBattlesResolver.RequiredWindowClose(startMs, endMs);
            var firstUtc = FromUnixMs(firstMs);
            var lastOpenUtc = FromUnixMs(windowCloseMs - CandleBattlesResolver.PeriodMs);
            query = query.Where(x => x.OpenTimeUtc >= firstUtc && x.OpenTimeUtc <= lastOpenUtc);
        }

        var rows = await query.OrderBy(x => x.OpenTimeUtc).ToListAsync(ct);
        var publication = await _publication.GetStateAsync(matchId, ct);
        var coverage = await _moneyFlowHistory.GetCoverageAsync(matchId, ct) ?? new MoneyFlowCoverageSummaryDto
        {
            Available = false,
            UnavailableReason = "no_money_flow_history",
            BucketMs = _options.DefaultBucketMs
        };

        return BuildDetail(match, state, rows, publication, coverage, includeRounds);
    }

    public async Task<CandleBattleArcadeTurboHighlightResponse> GetHighlightAsync(
        int lookbackHours,
        string language,
        bool includeRounds,
        CancellationToken ct)
    {
        var result = await GetCandidatesAsync(lookbackHours, _options.MaxCandidates, ct);
        var selected = result.Candidates.FirstOrDefault(x => x.IsEligible);
        var highlight = selected is null ? null : await GetByMatchIdAsync(selected.MatchId, language, includeRounds, ct);
        return new CandleBattleArcadeTurboHighlightResponse
        {
            VideoFormat = CandleBattleVideoFormats.ArcadeTurbo,
            Highlight = highlight,
            HasHighlight = highlight?.CanPost == true,
            SkipReason = highlight?.CanPost == true ? null
                : result.MatchesScanned == 0 ? "no_completed_matches_in_window"
                : highlight?.SkipReason ?? "no_eligible_arcade_turbo_match",
            GeneratedAtUtc = result.GeneratedAtUtc,
            LookbackHours = result.LookbackHours,
            MatchesScanned = result.MatchesScanned,
            EligibleCount = result.EligibleCount,
            Candidates = result.Candidates
        };
    }

    public async Task<CandleBattleArcadeTurboCandidatesResponse> GetCandidatesAsync(
        int lookbackHours,
        int take,
        CancellationToken ct)
    {
        lookbackHours = Math.Clamp(lookbackHours, 1, Math.Max(1, _options.MaxLookbackHours));
        take = Math.Clamp(take, 1, 50);
        var now = DateTime.UtcNow;
        if (!_options.Enabled)
        {
            return new CandleBattleArcadeTurboCandidatesResponse
            {
                VideoFormat = CandleBattleVideoFormats.ArcadeTurbo,
                GeneratedAtUtc = now,
                LookbackHours = lookbackHours
            };
        }

        var scanLimit = Math.Max(take, _options.MaxCandidates) * 3;
        var matches = await _db.Match.AsNoTracking()
            .Include(x => x.TeamA).ThenInclude(x => x.Currency)
            .Include(x => x.TeamB).ThenInclude(x => x.Currency)
            .Where(x => x.Status == MatchStatus.Completed
                && x.EndTime >= now.AddHours(-lookbackHours)
                && x.EndTime <= now)
            .OrderByDescending(x => x.EndTime)
            .ThenBy(x => x.MatchId)
            .Take(scanLimit)
            .ToListAsync(ct);

        var matchIds = matches.Select(m => m.MatchId).ToArray();
        var coverageByMatch = await _moneyFlowHistory.GetCoverageByMatchIdsAsync(matchIds, ct);

        var candidates = new List<CandleBattleArcadeTurboCandidateDto>();
        var pairs = new Dictionary<string, int>(StringComparer.OrdinalIgnoreCase);

        foreach (var match in matches)
        {
            ct.ThrowIfCancellationRequested();
            var symbolA = match.TeamA?.Currency?.Symbol ?? string.Empty;
            var symbolB = match.TeamB?.Currency?.Symbol ?? string.Empty;
            if (MatchPairRules.IsForbiddenPair(symbolA, symbolB)) continue;

            var pair = string.Join(":", new[] { symbolA, symbolB }.Order(StringComparer.OrdinalIgnoreCase));
            pairs.TryGetValue(pair, out var pairCount);
            if (pairCount >= _options.MaxSamePairCandidates) continue;

            var state = await _db.Set<CandleBattlesState>().AsNoTracking()
                .SingleOrDefaultAsync(x => x.MatchId == match.MatchId, ct);
            var query = _db.Set<CandleBattlesRound>().AsNoTracking().Where(x => x.MatchId == match.MatchId);
            if (match.StartTime.HasValue)
            {
                var startMs = ToUnixMs(match.StartTime.Value);
                var endMs = match.EndTime.HasValue ? ToUnixMs(match.EndTime.Value) : (long?)null;
                var firstMs = CandleBattlesResolver.FirstRequiredOpen(startMs);
                var windowCloseMs = CandleBattlesResolver.RequiredWindowClose(startMs, endMs);
                var firstUtc = FromUnixMs(firstMs);
                var lastOpenUtc = FromUnixMs(windowCloseMs - CandleBattlesResolver.PeriodMs);
                query = query.Where(x => x.OpenTimeUtc >= firstUtc && x.OpenTimeUtc <= lastOpenUtc);
            }
            var rows = await query.OrderBy(x => x.OpenTimeUtc).ToListAsync(ct);
            var publication = await _publication.GetStateAsync(match.MatchId, ct);
            coverageByMatch.TryGetValue(match.MatchId, out var coverage);
            coverage ??= new MoneyFlowCoverageSummaryDto
            {
                Available = false,
                UnavailableReason = "no_money_flow_history",
                BucketMs = _options.DefaultBucketMs
            };

            var detail = BuildDetail(match, state, rows, publication, coverage, includeRounds: false);
            if (detail.CanPost) pairs[pair] = pairCount + 1;

            candidates.Add(new CandleBattleArcadeTurboCandidateDto
            {
                VideoFormat = CandleBattleVideoFormats.ArcadeTurbo,
                MatchId = match.MatchId,
                AssetASymbol = symbolA,
                AssetBSymbol = symbolB,
                EndTimeUtc = match.EndTime,
                ScoreA = detail.ScoreA,
                ScoreB = detail.ScoreB,
                ConfrontationCount = detail.ConfrontationCount,
                ExpectedConfrontations = detail.ExpectedConfrontations,
                InterestScore = detail.InterestScore,
                CombinedScore = detail.CombinedScore,
                MoneyFlowCoverage = detail.MoneyFlowCoverage,
                IsEligible = detail.CanPost,
                AlreadyPublished = detail.AlreadyPublished,
                PublicationStatus = detail.Publication?.Status,
                SelectionReasons = detail.SelectionReasons,
                RejectionReasons = detail.CanPost ? [] : [detail.SkipReason ?? "ineligible"]
            });

            if (candidates.Count >= Math.Max(take, _options.MaxCandidates))
                break;
        }

        var sorted = candidates
            .OrderByDescending(x => x.IsEligible)
            .ThenByDescending(x => x.CombinedScore)
            .ThenByDescending(x => x.InterestScore)
            .ThenByDescending(x => x.EndTimeUtc)
            .ThenBy(x => x.MatchId)
            .ToArray();

        return new CandleBattleArcadeTurboCandidatesResponse
        {
            VideoFormat = CandleBattleVideoFormats.ArcadeTurbo,
            GeneratedAtUtc = now,
            LookbackHours = lookbackHours,
            MatchesScanned = candidates.Count,
            EligibleCount = candidates.Count(x => x.IsEligible),
            SelectedMatchId = sorted.FirstOrDefault(x => x.IsEligible)?.MatchId,
            Candidates = sorted.Take(take).ToArray()
        };
    }

    private CandleBattleArcadeTurboDetailResponse BuildDetail(
        Match match,
        CandleBattlesState? state,
        IReadOnlyList<CandleBattlesRound> rows,
        PriceCrossoverPublicationState? publication,
        MoneyFlowCoverageSummaryDto coverage,
        bool includeRounds)
    {
        var symbolA = match.TeamA?.Currency?.Symbol ?? string.Empty;
        var symbolB = match.TeamB?.Currency?.Symbol ?? string.Empty;
        var ordered = rows.OrderBy(x => x.OpenTimeUtc).ToArray();
        var startMs = match.StartTime.HasValue ? ToUnixMs(match.StartTime.Value) : (long?)null;
        var endMs = match.EndTime.HasValue ? ToUnixMs(match.EndTime.Value) : (long?)null;
        var firstRequiredMs = startMs.HasValue ? CandleBattlesResolver.FirstRequiredOpen(startMs.Value) : (long?)null;
        var requiredRounds = startMs.HasValue ? CandleBattlesResolver.RequiredRounds(startMs.Value, endMs) : 0;

        if (startMs.HasValue)
        {
            var firstUtc = FromUnixMs(firstRequiredMs!.Value);
            var lastOpenUtc = FromUnixMs(CandleBattlesResolver.RequiredWindowClose(startMs.Value, endMs) - CandleBattlesResolver.PeriodMs);
            ordered = ordered.Where(x => x.OpenTimeUtc >= firstUtc && x.OpenTimeUtc <= lastOpenUtc).ToArray();
        }

        var rounds = new List<CandleBattlesRoundDto>(ordered.Length);
        var rejectedRounds = 0;
        foreach (var row in ordered)
        {
            CandleBattlesRoundDto round;
            try { round = CandleBattlesRoundProjection.ToDto(row); }
            catch (JsonException ex)
            {
                rejectedRounds++;
                _logger.LogWarning(ex, "Arcade Turbo round projection failed. MatchId={MatchId}, OpenTimeUtc={OpenTimeUtc}", match.MatchId, row.OpenTimeUtc);
                continue;
            }
            var rejection = ReplayRejection(round, row, symbolA, symbolB, endMs);
            if (rejection is not null)
            {
                rejectedRounds++;
                continue;
            }
            rounds.Add(round);
        }

        var count = ordered.Length;
        var replayAvailable = rounds.Count > 0;
        var replayUnavailableReason = replayAvailable ? null
            : count == 0 ? "no_persisted_rounds"
            : rejectedRounds > 0 ? "no_replayable_rounds"
            : "insufficient_historical_data";

        var publicationSequenceValid = firstRequiredMs.HasValue
            && requiredRounds > 0
            && !string.IsNullOrWhiteSpace(symbolA)
            && !string.IsNullOrWhiteSpace(symbolB)
            && rejectedRounds == 0
            && rounds.Count == requiredRounds
            && rounds.Select((round, index) => round.Left.OpenTime == firstRequiredMs.Value + index * CandleBattlesResolver.PeriodMs)
                .All(x => x);

        var complete = publicationSequenceValid && state is { Complete: true, Status: "finished" };
        var scoreA = rounds.Count(x => x.Winner == "left");
        var scoreB = rounds.Count(x => x.Winner == "right");
        var final = match.Status == MatchStatus.Completed && state is { Complete: true, Status: "finished" };
        var winner = !final || scoreA == scoreB ? null : scoreA > scoreB ? symbolA : symbolB;

        var (interestScore, selectionReasons) = publicationSequenceValid ? Score(rounds, scoreA, scoreB) : (0, (IReadOnlyList<string>)[]);
        var richness = ComputeMoneyFlowRichnessScore(coverage);
        var combinedScore = publicationSequenceValid
            ? (int)Math.Clamp(Math.Round(interestScore * 0.8 + richness * 0.2), 0, 100)
            : 0;

        var reasons = selectionReasons.ToList();
        if (coverage.Available) reasons.Add("money_flow_ready");
        if (coverage.BuyBatches > 0 && coverage.SellBatches > 0 && coverage.LeftBatches > 0 && coverage.RightBatches > 0)
            reasons.Add("two_sided_flow");

        var arcadeTurboAvailable = complete && coverage.Available;
        var arcadeTurboUnavailableReason = !complete
            ? (!replayAvailable ? replayUnavailableReason : "incomplete_battle_data")
            : (!coverage.Available ? coverage.UnavailableReason : null);

        var (canPost, skipReason) = _options.Enabled
            ? Eligibility(match, publication, complete, coverage)
            : (false, "disabled");

        var generatedAtUtc = DateTime.UtcNow;
        var durationEnd = match.Status == MatchStatus.Completed ? match.EndTime : generatedAtUtc;
        var duration = match.StartTime.HasValue && durationEnd.HasValue && durationEnd.Value >= match.StartTime.Value
            ? (int?)Math.Round((durationEnd.Value - match.StartTime.Value).TotalMinutes, MidpointRounding.AwayFromZero)
            : null;

        return new CandleBattleArcadeTurboDetailResponse
        {
            VideoFormat = CandleBattleVideoFormats.ArcadeTurbo,
            Category = CandleBattleSocialCategories.ArcadeTurbo,
            MatchId = match.MatchId,
            BattleId = $"{match.MatchId}:5m",
            Status = match.Status.ToString(),
            BattleStatus = state?.PublicStatus ?? "unavailable",
            StartTimeUtc = match.StartTime,
            EndTimeUtc = match.EndTime,
            DurationMinutes = duration,
            AssetA = BuildAsset(symbolA, rounds.Select(x => x.Left).ToArray()),
            AssetB = BuildAsset(symbolB, rounds.Select(x => x.Right).ToArray()),
            ScoreA = scoreA,
            ScoreB = scoreB,
            WinnerSymbol = winner,
            ConfrontationCount = count,
            ExpectedConfrontations = requiredRounds,
            InterestScore = interestScore,
            CombinedScore = combinedScore,
            SelectionReasons = reasons,
            Rounds = includeRounds ? rounds : [],
            ReplayAvailable = replayAvailable,
            ReplayUnavailableReason = replayUnavailableReason,
            MoneyFlowCoverage = coverage,
            ArcadeTurboAvailable = arcadeTurboAvailable,
            ArcadeTurboUnavailableReason = arcadeTurboUnavailableReason,
            CanPost = canPost,
            SkipReason = skipReason,
            AlreadyPublished = publication?.Status == PriceCrossoverPublicationStatuses.Posted,
            Publication = publication,
            GeneratedAtUtc = generatedAtUtc
        };
    }

    private static int ComputeMoneyFlowRichnessScore(MoneyFlowCoverageSummaryDto coverage)
    {
        if (!coverage.Available) return 0;
        var coveragePart = Math.Clamp(coverage.CoverageRatio, 0d, 1d) * 55d;
        var sideBalance = coverage.LeftBatches > 0 && coverage.RightBatches > 0
            ? (double)Math.Min(coverage.LeftBatches, coverage.RightBatches) / Math.Max(1, Math.Max(coverage.LeftBatches, coverage.RightBatches)) * 25d
            : 0d;
        var polarityBalance = coverage.BuyBatches > 0 && coverage.SellBatches > 0
            ? (double)Math.Min(coverage.BuyBatches, coverage.SellBatches) / Math.Max(1, Math.Max(coverage.BuyBatches, coverage.SellBatches)) * 20d
            : 0d;
        return (int)Math.Clamp(Math.Round(coveragePart + sideBalance + polarityBalance), 0, 100);
    }

    private static (bool CanPost, string? SkipReason) Eligibility(
        Match match,
        PriceCrossoverPublicationState? publication,
        bool complete,
        MoneyFlowCoverageSummaryDto coverage)
    {
        if (match.Status != MatchStatus.Completed) return (false, "match_not_completed");
        if (!complete) return (false, "incomplete_battle_data");
        if (!coverage.Available) return (false, coverage.UnavailableReason ?? "money_flow_unavailable");
        if (publication?.Status == PriceCrossoverPublicationStatuses.Posted) return (false, "already_published");
        if (publication?.Status == PriceCrossoverPublicationStatuses.ReconciliationRequired) return (false, "reconciliation_required");
        if (publication?.Status is PriceCrossoverPublicationStatuses.Reserved or PriceCrossoverPublicationStatuses.Publishing
            && (publication.LeaseExpiresAtUtc is null || publication.LeaseExpiresAtUtc > DateTime.UtcNow))
            return (false, "already_reserved");
        return (true, null);
    }

    private static string? ReplayRejection(
        CandleBattlesRoundDto round,
        CandleBattlesRound row,
        string symbolA,
        string symbolB,
        long? endMs)
    {
        if (round.Left.OpenTime != round.Right.OpenTime) return "round_open_time_mismatch";
        if (endMs.HasValue && round.Left.CloseTime > endMs.Value) return "round_after_match_end";
        if (!round.Left.Confirmed || !round.Right.Confirmed) return "unconfirmed_candle";
        if (!CandleBattlesResolver.IsValid(round.Left) || !CandleBattlesResolver.IsValid(round.Right))
            return "invalid_candle";
        if (!string.Equals(round.Left.Symbol, symbolA, StringComparison.OrdinalIgnoreCase)
            || !string.Equals(round.Right.Symbol, symbolB, StringComparison.OrdinalIgnoreCase))
            return "symbol_mismatch";
        if (row.RuleVersion is not (CandleBattlesResolver.Version or CandleBattlesResolver.LegacyStrengthVersion))
            return "unsupported_rule_version";
        if (row.RuleVersion == CandleBattlesResolver.Version
            && row.Winner != CandleBattlesResolver.ResolveWinner(round.Left, round.Right, row.LeftStrength, row.RightStrength))
            return "winner_mismatch";
        return null;
    }

    private static CandleBattleSocialAssetDto BuildAsset(string symbol, IReadOnlyList<CandleBattlesCandleDto> candles)
    {
        var opening = candles.FirstOrDefault()?.Open;
        var closing = candles.LastOrDefault()?.Close;
        return new CandleBattleSocialAssetDto
        {
            Symbol = symbol,
            Pair = symbol.EndsWith("USDT", StringComparison.OrdinalIgnoreCase)
                ? $"{symbol[..^4]}/USDT" : $"{symbol}/USDT",
            LogoUrl = $"/futurebol/team-logo/{Uri.EscapeDataString(symbol)}",
            OpeningPrice = opening,
            ClosingPrice = closing,
            PerformancePercent = opening is > 0 && closing.HasValue
                ? (closing.Value - opening.Value) / opening.Value * 100m : null,
            GreenCandles = candles.Count(x => x.Close > x.Open),
            RedCandles = candles.Count(x => x.Close < x.Open)
        };
    }

    private (int Score, IReadOnlyList<string> Reasons) Score(IReadOnlyList<CandleBattlesRoundDto> rounds, int scoreA, int scoreB)
    {
        if (rounds.Count == 0) return (0, []);
        var lead = 0; var comeback = false;
        var a = 0; var b = 0;
        foreach (var round in rounds)
        {
            if (round.Winner == "left") a++;
            if (round.Winner == "right") b++;
            var next = Math.Sign(a - b);
            if (lead != 0 && next != 0 && next != lead) comeback = true;
            if (next != 0) lead = next;
        }
        var decided = scoreA + scoreB;
        var balance = decided == 0 ? 0m : 1m - (decimal)Math.Abs(scoreA - scoreB) / decided;
        var decisive = decided == 0 ? 0m : (decimal)Math.Abs(scoreA - scoreB) / decided;
        var leftPerformance = CandleBattlesResolver.PercentageChange(rounds[0].Left with { Close = rounds[^1].Left.Close });
        var rightPerformance = CandleBattlesResolver.PercentageChange(rounds[0].Right with { Close = rounds[^1].Right.Close });
        var spread = Math.Abs(leftPerformance - rightPerformance);
        var movement = rounds.Average(x => (Math.Abs(CandleBattlesResolver.PercentageChange(x.Left))
            + Math.Abs(CandleBattlesResolver.PercentageChange(x.Right))) / 2m);
        var score = _socialOptions.WeightComeback * (comeback ? 1m : 0m)
            + _socialOptions.WeightBalance * balance
            + _socialOptions.WeightDecisiveWin * decisive
            + _socialOptions.WeightPerformanceSpread * Math.Min(1m, spread / Math.Max(.01m, _socialOptions.SignificantPerformanceSpreadPercent))
            + _socialOptions.WeightCandleMovement * Math.Min(1m, movement / Math.Max(.01m, _socialOptions.SignificantCandleMovementPercent));
        var maximum = _socialOptions.WeightComeback + _socialOptions.WeightBalance + _socialOptions.WeightDecisiveWin
            + _socialOptions.WeightPerformanceSpread + _socialOptions.WeightCandleMovement;
        var reasons = new List<string>();
        if (comeback) reasons.Add("comeback");
        if (balance >= .75m) reasons.Add("balanced_score");
        if (decisive >= .6m) reasons.Add("decisive_win");
        if (spread >= _socialOptions.SignificantPerformanceSpreadPercent) reasons.Add("performance_spread");
        if (movement >= _socialOptions.SignificantCandleMovementPercent) reasons.Add("candle_movement");
        return (maximum <= 0 ? 0 : (int)Math.Clamp(Math.Round(score / maximum * 100m), 0m, 100m), reasons);
    }

    private static long ToUnixMs(DateTime value)
        => new DateTimeOffset(DateTime.SpecifyKind(value, DateTimeKind.Utc)).ToUnixTimeMilliseconds();

    private static DateTime FromUnixMs(long value) => DateTimeOffset.FromUnixTimeMilliseconds(value).UtcDateTime;
}
