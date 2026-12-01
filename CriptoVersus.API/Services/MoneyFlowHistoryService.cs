using System.Globalization;
using BLL.NFTFutebol;
using DAL.NftFutebol;
using DTOs;
using EthicAI.EntityModel;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;

namespace CriptoVersus.API.Services;

public sealed class CandleBattleArcadeTurboOptions
{
    public const string SectionName = "CandleBattleArcadeTurbo";

    public bool Enabled { get; set; } = true;
    public int DefaultLookbackHours { get; set; } = 24;
    public int MaxLookbackHours { get; set; } = 48;
    public int MaxCandidates { get; set; } = 25;
    public int MaxSamePairCandidates { get; set; } = 1;
    public string Platform { get; set; } = "binance_square";
    public int ReservationLeaseSeconds { get; set; } = 900;
    public int MinBatchesWithQuotes { get; set; } = 20;
    public int MinCoveredRounds { get; set; } = 12;
    public double MinCoverageRatio { get; set; } = 0.75;
    public bool RequireAllTimelineThirds { get; set; } = true;
    public bool RequireBothSides { get; set; } = true;
    public bool RequireBothPolarities { get; set; } = true;
    public int DefaultBucketMs { get; set; } = 1000;
    public int MaxHistoryPageSize { get; set; } = 5000;
}

public interface IMoneyFlowHistoryService
{
    Task<MatchMoneyFlowHistoryDto?> GetHistoryAsync(
        int matchId,
        int bucketMs = 1000,
        long? afterEventTimeMs = null,
        long? afterId = null,
        int take = 5000,
        CancellationToken ct = default);

    Task<MoneyFlowCoverageSummaryDto?> GetCoverageAsync(int matchId, CancellationToken ct = default);

    Task<IReadOnlyDictionary<int, MoneyFlowCoverageSummaryDto>> GetCoverageByMatchIdsAsync(
        IReadOnlyCollection<int> matchIds,
        CancellationToken ct = default);
}

public sealed class MoneyFlowHistoryService : IMoneyFlowHistoryService
{
    private static readonly int[] SupportedBucketSizes = [250, 500, 1000, 2000, 5000];
    private readonly EthicAIDbContext _db;
    private readonly CandleBattleArcadeTurboOptions _options;

    public MoneyFlowHistoryService(
        EthicAIDbContext db,
        IOptions<CandleBattleArcadeTurboOptions> options)
    {
        _db = db;
        _options = options.Value;
    }

    public static bool IsSupportedBucketMs(int bucketMs) => SupportedBucketSizes.Contains(bucketMs);

    public async Task<MatchMoneyFlowHistoryDto?> GetHistoryAsync(
        int matchId,
        int bucketMs = 1000,
        long? afterEventTimeMs = null,
        long? afterId = null,
        int take = 5000,
        CancellationToken ct = default)
    {
        if (matchId <= 0 || !IsSupportedBucketMs(bucketMs))
            return null;

        take = Math.Clamp(take, 1, Math.Max(1, _options.MaxHistoryPageSize));

        var match = await _db.Match.AsNoTracking()
            .Where(m => m.MatchId == matchId)
            .Select(m => new MatchWindowInfo(
                m.MatchId,
                m.TeamA != null && m.TeamA.Currency != null ? m.TeamA.Currency.Symbol : string.Empty,
                m.TeamB != null && m.TeamB.Currency != null ? m.TeamB.Currency.Symbol : string.Empty,
                m.StartTime,
                m.EndTime))
            .SingleOrDefaultAsync(ct);

        if (match is null)
            return null;

        var rows = await _db.WhaleOceanActivityBatch.AsNoTracking()
            .Where(r => r.MatchId == matchId)
            .OrderBy(r => r.EventTimeUtc)
            .ThenBy(r => r.WhaleOceanActivityBatchId)
            .ToListAsync(ct);

        var prepared = PrepareMatchRows(match, rows);
        var coverage = BuildCoverage(match, prepared, bucketMs, _options);
        var compacted = CompactBatches(match, prepared.QuoteRows, bucketMs);

        IEnumerable<MoneyFlowHistoryBatchDto> filtered = compacted;
        if (afterEventTimeMs.HasValue)
        {
            var cursorTime = afterEventTimeMs.Value;
            var cursorId = afterId ?? 0L;
            filtered = compacted.Where(batch =>
            {
                var batchMs = batch.EventTimeUtc.ToUnixTimeMilliseconds();
                return batchMs > cursorTime || (batchMs == cursorTime && batch.Id > cursorId);
            });
        }

        var page = filtered.Take(take + 1).ToList();
        var hasMore = page.Count > take;
        if (hasMore)
            page.RemoveAt(page.Count - 1);

        var last = page.LastOrDefault();
        return new MatchMoneyFlowHistoryDto
        {
            MatchId = match.MatchId,
            LeftSymbol = NormalizeSymbol(match.LeftSymbol),
            RightSymbol = NormalizeSymbol(match.RightSymbol),
            MatchStartTimeUtc = match.StartTimeUtc.HasValue
                ? new DateTimeOffset(DateTime.SpecifyKind(match.StartTimeUtc.Value, DateTimeKind.Utc))
                : null,
            MatchEndTimeUtc = match.EndTimeUtc.HasValue
                ? new DateTimeOffset(DateTime.SpecifyKind(match.EndTimeUtc.Value, DateTimeKind.Utc))
                : null,
            BucketMs = bucketMs,
            Coverage = coverage,
            Batches = page,
            HasMore = hasMore,
            NextAfterEventTimeMs = last?.EventTimeUtc.ToUnixTimeMilliseconds(),
            NextAfterId = last?.Id
        };
    }

    public async Task<MoneyFlowCoverageSummaryDto?> GetCoverageAsync(int matchId, CancellationToken ct = default)
    {
        if (matchId <= 0) return null;
        var map = await GetCoverageByMatchIdsAsync([matchId], ct);
        return map.TryGetValue(matchId, out var summary) ? summary : null;
    }

    public async Task<IReadOnlyDictionary<int, MoneyFlowCoverageSummaryDto>> GetCoverageByMatchIdsAsync(
        IReadOnlyCollection<int> matchIds,
        CancellationToken ct = default)
    {
        if (matchIds.Count == 0)
            return new Dictionary<int, MoneyFlowCoverageSummaryDto>();

        var distinctIds = matchIds.Where(id => id > 0).Distinct().ToArray();
        var matches = await _db.Match.AsNoTracking()
            .Where(m => distinctIds.Contains(m.MatchId))
            .Select(m => new MatchWindowInfo(
                m.MatchId,
                m.TeamA != null && m.TeamA.Currency != null ? m.TeamA.Currency.Symbol : string.Empty,
                m.TeamB != null && m.TeamB.Currency != null ? m.TeamB.Currency.Symbol : string.Empty,
                m.StartTime,
                m.EndTime))
            .ToListAsync(ct);

        var rowsByMatch = (await _db.WhaleOceanActivityBatch.AsNoTracking()
            .Where(r => distinctIds.Contains(r.MatchId))
            .OrderBy(r => r.EventTimeUtc)
            .ThenBy(r => r.WhaleOceanActivityBatchId)
            .Select(r => new CoverageRowProjection(
                r.WhaleOceanActivityBatchId,
                r.MatchId,
                r.SourceId,
                r.Symbol,
                r.Sequence,
                r.EventTimeUtc,
                r.IsPartial,
                r.TakerBuyQuote,
                r.TakerSellQuote))
            .ToListAsync(ct))
            .GroupBy(r => r.MatchId)
            .ToDictionary(g => g.Key, g => g.ToList());

        var result = new Dictionary<int, MoneyFlowCoverageSummaryDto>(matches.Count);
        foreach (var match in matches)
        {
            rowsByMatch.TryGetValue(match.MatchId, out var matchRows);
            var prepared = PrepareCoverageRows(match, matchRows ?? []);
            result[match.MatchId] = BuildCoverage(match, prepared, _options.DefaultBucketMs, _options);
        }

        return result;
    }

    private static PreparedRows PrepareMatchRows(MatchWindowInfo match, List<WhaleOceanActivityBatch> rows)
    {
        var leftSymbol = NormalizeSymbol(match.LeftSymbol);
        var rightSymbol = NormalizeSymbol(match.RightSymbol);
        var (windowStartMs, windowEndMs) = GetMatchBoundsMs(match);

        var seenKeys = new HashSet<(string Side, string Symbol, string SourceId, long Sequence)>();
        var quoteRows = new List<(string Side, WhaleOceanActivityBatch Row)>();
        var legacyWithoutQuotes = 0;

        foreach (var row in rows)
        {
            var symbol = NormalizeSymbol(row.Symbol);
            var eventMs = row.EventTimeUtc.ToUnixTimeMilliseconds();
            if (windowStartMs.HasValue && eventMs < windowStartMs.Value) continue;
            if (windowEndMs.HasValue && eventMs > windowEndMs.Value) continue;

            foreach (var side in ResolveSides(symbol, leftSymbol, rightSymbol))
            {
                if (!seenKeys.Add((side, symbol, row.SourceId, row.Sequence)))
                    continue;

                if (row.TakerBuyQuote.HasValue && row.TakerSellQuote.HasValue)
                    quoteRows.Add((side, row));
                else
                    legacyWithoutQuotes++;
            }
        }

        var coverageProjection = quoteRows.Select(x => new CoverageSideRow(
            x.Side,
            x.Row.EventTimeUtc,
            x.Row.IsPartial,
            x.Row.TakerBuyQuote!.Value,
            x.Row.TakerSellQuote!.Value)).ToList();

        return new PreparedRows(quoteRows, coverageProjection, legacyWithoutQuotes);
    }

    private static PreparedRows PrepareCoverageRows(MatchWindowInfo match, List<CoverageRowProjection> rows)
    {
        var leftSymbol = NormalizeSymbol(match.LeftSymbol);
        var rightSymbol = NormalizeSymbol(match.RightSymbol);
        var (windowStartMs, windowEndMs) = GetMatchBoundsMs(match);

        var seenKeys = new HashSet<(string Side, string Symbol, string SourceId, long Sequence)>();
        var coverageRows = new List<CoverageSideRow>();
        var legacyWithoutQuotes = 0;

        foreach (var row in rows)
        {
            var symbol = NormalizeSymbol(row.Symbol);
            var eventMs = row.EventTimeUtc.ToUnixTimeMilliseconds();
            if (windowStartMs.HasValue && eventMs < windowStartMs.Value) continue;
            if (windowEndMs.HasValue && eventMs > windowEndMs.Value) continue;

            foreach (var side in ResolveSides(symbol, leftSymbol, rightSymbol))
            {
                if (!seenKeys.Add((side, symbol, row.SourceId, row.Sequence)))
                    continue;

                if (row.TakerBuyQuote.HasValue && row.TakerSellQuote.HasValue)
                    coverageRows.Add(new CoverageSideRow(side, row.EventTimeUtc, row.IsPartial, row.TakerBuyQuote.Value, row.TakerSellQuote.Value));
                else
                    legacyWithoutQuotes++;
            }
        }

        return new PreparedRows([], coverageRows, legacyWithoutQuotes);
    }

    private static MoneyFlowCoverageSummaryDto BuildCoverage(
        MatchWindowInfo match,
        PreparedRows prepared,
        int bucketMs,
        CandleBattleArcadeTurboOptions options)
    {
        var rows = prepared.CoverageRows;
        var batchesWithQuotes = rows.Count;
        var legacyWithoutQuotes = prepared.LegacyWithoutQuotes;
        var totalBatches = batchesWithQuotes + legacyWithoutQuotes;

        var leftBatches = 0;
        var rightBatches = 0;
        var buyBatches = 0;
        var sellBatches = 0;
        var partialBatches = 0;
        decimal buyLeft = 0m, sellLeft = 0m, buyRight = 0m, sellRight = 0m;
        DateTimeOffset? firstEvent = null;
        DateTimeOffset? lastEvent = null;

        var startMs = match.StartTimeUtc.HasValue ? ToUnixMs(match.StartTimeUtc.Value) : (long?)null;
        var endMs = match.EndTimeUtc.HasValue ? ToUnixMs(match.EndTimeUtc.Value) : (long?)null;
        var expectedRounds = startMs.HasValue ? CandleBattlesResolver.RequiredRounds(startMs.Value, endMs) : 0;
        var firstRequiredMs = startMs.HasValue ? CandleBattlesResolver.FirstRequiredOpen(startMs.Value) : (long?)null;
        var windowCloseMs = startMs.HasValue ? CandleBattlesResolver.RequiredWindowClose(startMs.Value, endMs) : (long?)null;
        var coveredRoundIndexes = new HashSet<long>();

        foreach (var row in rows)
        {
            if (row.Side == "left")
            {
                leftBatches++;
                buyLeft += row.TakerBuyQuote;
                sellLeft += row.TakerSellQuote;
            }
            else
            {
                rightBatches++;
                buyRight += row.TakerBuyQuote;
                sellRight += row.TakerSellQuote;
            }

            if (row.TakerBuyQuote > 0m) buyBatches++;
            if (row.TakerSellQuote > 0m) sellBatches++;
            if (row.IsPartial) partialBatches++;

            if (firstEvent is null || row.EventTimeUtc < firstEvent.Value) firstEvent = row.EventTimeUtc;
            if (lastEvent is null || row.EventTimeUtc > lastEvent.Value) lastEvent = row.EventTimeUtc;

            if (firstRequiredMs.HasValue && windowCloseMs.HasValue && expectedRounds > 0)
            {
                var eventMs = row.EventTimeUtc.ToUnixTimeMilliseconds();
                if (eventMs >= firstRequiredMs.Value && eventMs < windowCloseMs.Value)
                {
                    var roundIndex = (eventMs - firstRequiredMs.Value) / CandleBattlesResolver.PeriodMs;
                    if (roundIndex >= 0 && roundIndex < expectedRounds)
                        coveredRoundIndexes.Add(roundIndex);
                }
            }
        }

        var coveredRounds = coveredRoundIndexes.Count;
        var coverageRatio = expectedRounds > 0 ? Math.Clamp((double)coveredRounds / expectedRounds, 0d, 1d) : 0d;

        var earlyCovered = 0;
        var middleCovered = 0;
        var lateCovered = 0;
        if (expectedRounds > 0)
        {
            var earlyEnd = expectedRounds >= 3 ? Math.Max(1, expectedRounds / 3) : expectedRounds;
            var middleEnd = expectedRounds >= 3 ? Math.Max(earlyEnd + 1, (expectedRounds * 2) / 3) : expectedRounds;
            foreach (var idx in coveredRoundIndexes)
            {
                if (idx < earlyEnd) earlyCovered++;
                else if (idx < middleEnd) middleCovered++;
                else lateCovered++;
            }
        }

        var timelineSpanRatio = firstEvent.HasValue && lastEvent.HasValue
            && firstRequiredMs.HasValue && windowCloseMs.HasValue && windowCloseMs.Value > firstRequiredMs.Value
            ? Math.Clamp((lastEvent.Value.ToUnixTimeMilliseconds() - firstEvent.Value.ToUnixTimeMilliseconds())
                / (double)(windowCloseMs.Value - firstRequiredMs.Value), 0d, 1d)
            : 0d;

        string? unavailableReason = null;
        if (totalBatches == 0)
            unavailableReason = "no_money_flow_history";
        else if (batchesWithQuotes == 0 && legacyWithoutQuotes > 0)
            unavailableReason = "legacy_rows_without_quotes";
        else if (options.RequireBothSides && leftBatches == 0)
            unavailableReason = "missing_left_side";
        else if (options.RequireBothSides && rightBatches == 0)
            unavailableReason = "missing_right_side";
        else if (options.RequireBothPolarities && (buyBatches == 0 || sellBatches == 0))
            unavailableReason = "missing_both_polarities";
        else if (batchesWithQuotes < options.MinBatchesWithQuotes)
            unavailableReason = "insufficient_events";
        else if (expectedRounds > 0 && (coveredRounds < Math.Min(options.MinCoveredRounds, expectedRounds) || coverageRatio < options.MinCoverageRatio))
            unavailableReason = "insufficient_coverage";
        else if (expectedRounds >= 3 && options.RequireAllTimelineThirds && (earlyCovered == 0 || middleCovered == 0 || lateCovered == 0))
            unavailableReason = "insufficient_timeline_distribution";

        return new MoneyFlowCoverageSummaryDto
        {
            Available = unavailableReason is null,
            UnavailableReason = unavailableReason,
            IsSyntheticFixture = false,
            TotalBatches = totalBatches,
            BatchesWithQuotes = batchesWithQuotes,
            LegacyBatchesWithoutQuotes = legacyWithoutQuotes,
            LeftBatches = leftBatches,
            RightBatches = rightBatches,
            BuyBatches = buyBatches,
            SellBatches = sellBatches,
            PartialBatches = partialBatches,
            TotalTakerBuyQuoteLeft = buyLeft,
            TotalTakerSellQuoteLeft = sellLeft,
            TotalTakerBuyQuoteRight = buyRight,
            TotalTakerSellQuoteRight = sellRight,
            CoveredRoundCount = coveredRounds,
            ExpectedRoundCount = expectedRounds,
            CoverageRatio = Math.Round(coverageRatio, 4),
            EarlyCoveredRoundCount = earlyCovered,
            MiddleCoveredRoundCount = middleCovered,
            LateCoveredRoundCount = lateCovered,
            TimelineSpanRatio = Math.Round(timelineSpanRatio, 4),
            FirstEventTimeUtc = firstEvent,
            LastEventTimeUtc = lastEvent,
            BucketMs = bucketMs
        };
    }

    private static List<MoneyFlowHistoryBatchDto> CompactBatches(
        MatchWindowInfo match,
        List<(string Side, WhaleOceanActivityBatch Row)> rows,
        int bucketMs)
    {
        if (rows.Count == 0)
            return [];

        if (bucketMs <= 250)
        {
            return rows.Select(item =>
            {
                var r = item.Row;
                var buyQ = r.TakerBuyQuote ?? 0m;
                var sellQ = r.TakerSellQuote ?? 0m;
                var netQ = r.NetQuote ?? (buyQ - sellQ);
                return new MoneyFlowHistoryBatchDto
                {
                    Id = r.WhaleOceanActivityBatchId,
                    MatchId = match.MatchId,
                    Side = item.Side,
                    Symbol = NormalizeSymbol(r.Symbol),
                    SourceId = r.SourceId,
                    Sequence = r.Sequence,
                    WindowStartUtc = r.WindowStartUtc,
                    WindowEndUtc = r.WindowEndUtc ?? r.WindowStartUtc.AddMilliseconds(250),
                    EventTimeUtc = r.EventTimeUtc,
                    TradeCount = r.TradeCount,
                    TakerBuyQuote = FormatDecimal(buyQ),
                    TakerSellQuote = FormatDecimal(sellQ),
                    NetQuote = FormatDecimal(netQ),
                    TotalBaseQuantity = FormatDecimal(r.TotalBaseQuantity ?? 0m),
                    TakerBuyBaseQuantity = FormatDecimal(r.TakerBuyBaseQuantity ?? 0m),
                    TakerSellBaseQuantity = FormatDecimal(r.TakerSellBaseQuantity ?? 0m),
                    FirstPrice = FormatDecimal(r.FirstPrice ?? 0m),
                    LastPrice = FormatDecimal(r.LastPrice ?? 0m),
                    HighPrice = FormatDecimal(r.HighPrice ?? 0m),
                    LowPrice = FormatDecimal(r.LowPrice ?? 0m),
                    IsPartial = r.IsPartial,
                    CreatureCounts = ExtractCreatureCounts(r)
                };
            }).ToList();
        }

        // Grouping by (Side, Symbol, roundFloor, bucketIndex) guarantees a compacted
        // batch never crosses a 5-minute (300,000 ms) round boundary.
        var groups = new Dictionary<(string Side, string Symbol, long RoundFloorMs, long BucketStartMs), List<WhaleOceanActivityBatch>>();
        foreach (var (side, row) in rows)
        {
            var eventMs = row.EventTimeUtc.ToUnixTimeMilliseconds();
            var roundFloorExact = eventMs - (eventMs % CandleBattlesResolver.PeriodMs);
            var bucketStartMs = (eventMs / bucketMs) * bucketMs;
            var key = (side, NormalizeSymbol(row.Symbol), roundFloorExact, bucketStartMs);
            if (!groups.TryGetValue(key, out var list))
                groups[key] = list = [];
            list.Add(row);
        }

        var result = new List<MoneyFlowHistoryBatchDto>(groups.Count);
        foreach (var ((side, symbol, _, _), group) in groups)
        {
            group.Sort((a, b) =>
            {
                var cmp = a.EventTimeUtc.CompareTo(b.EventTimeUtc);
                return cmp != 0 ? cmp : a.WhaleOceanActivityBatchId.CompareTo(b.WhaleOceanActivityBatchId);
            });

            var first = group[0];
            var last = group[^1];
            decimal buyQ = 0m, sellQ = 0m, netQ = 0m, totalBase = 0m, buyBase = 0m, sellBase = 0m;
            decimal? firstPrice = null, lastPrice = null, highPrice = null, lowPrice = null;
            long tradeCount = 0;
            long sb = 0, mb = 0, lb = 0, shb = 0, wb = 0;
            long ss = 0, ms = 0, ls = 0, shs = 0, ws = 0;
            bool isPartial = false;
            var maxSequence = long.MinValue;
            var minWindowStart = first.WindowStartUtc;
            var maxWindowEnd = last.WindowEndUtc ?? last.WindowStartUtc.AddMilliseconds(250);

            foreach (var r in group)
            {
                var bq = r.TakerBuyQuote ?? 0m;
                var sq = r.TakerSellQuote ?? 0m;
                buyQ += bq;
                sellQ += sq;
                netQ += r.NetQuote ?? (bq - sq);
                totalBase += r.TotalBaseQuantity ?? 0m;
                buyBase += r.TakerBuyBaseQuantity ?? 0m;
                sellBase += r.TakerSellBaseQuantity ?? 0m;
                tradeCount += r.TradeCount;
                sb += r.SmallBuy; mb += r.MediumBuy; lb += r.LargeBuy; shb += r.SharkBuy; wb += r.WhaleBuy;
                ss += r.SmallSell; ms += r.MediumSell; ls += r.LargeSell; shs += r.SharkSell; ws += r.WhaleSell;
                if (r.IsPartial) isPartial = true;
                if (r.Sequence > maxSequence) maxSequence = r.Sequence;
                if (r.WindowStartUtc < minWindowStart) minWindowStart = r.WindowStartUtc;
                var wEnd = r.WindowEndUtc ?? r.WindowStartUtc.AddMilliseconds(250);
                if (wEnd > maxWindowEnd) maxWindowEnd = wEnd;
                if (r.FirstPrice is > 0m)
                    firstPrice ??= r.FirstPrice;
                if (r.LastPrice is > 0m)
                    lastPrice = r.LastPrice;
                if (r.HighPrice is > 0m)
                    highPrice = highPrice.HasValue ? Math.Max(highPrice.Value, r.HighPrice.Value) : r.HighPrice.Value;
                if (r.LowPrice is > 0m)
                    lowPrice = lowPrice.HasValue ? Math.Min(lowPrice.Value, r.LowPrice.Value) : r.LowPrice.Value;
            }

            result.Add(new MoneyFlowHistoryBatchDto
            {
                Id = last.WhaleOceanActivityBatchId,
                MatchId = match.MatchId,
                Side = side,
                Symbol = symbol,
                SourceId = last.SourceId,
                Sequence = maxSequence,
                WindowStartUtc = minWindowStart,
                WindowEndUtc = maxWindowEnd,
                EventTimeUtc = last.EventTimeUtc,
                TradeCount = tradeCount,
                TakerBuyQuote = FormatDecimal(buyQ),
                TakerSellQuote = FormatDecimal(sellQ),
                NetQuote = FormatDecimal(netQ),
                TotalBaseQuantity = FormatDecimal(totalBase),
                TakerBuyBaseQuantity = FormatDecimal(buyBase),
                TakerSellBaseQuantity = FormatDecimal(sellBase),
                FirstPrice = FormatDecimal(firstPrice ?? 0m),
                LastPrice = FormatDecimal(lastPrice ?? 0m),
                HighPrice = FormatDecimal(highPrice ?? 0m),
                LowPrice = FormatDecimal(lowPrice ?? 0m),
                IsPartial = isPartial,
                CreatureCounts = new MoneyFlowCreatureCountsDto
                {
                    Buy = new MoneyFlowCreatureSideCountsDto { Small = sb, Medium = mb, Large = lb, Shark = shb, Whale = wb },
                    Sell = new MoneyFlowCreatureSideCountsDto { Small = ss, Medium = ms, Large = ls, Shark = shs, Whale = ws }
                }
            });
        }

        result.Sort((a, b) =>
        {
            var cmp = a.EventTimeUtc.CompareTo(b.EventTimeUtc);
            if (cmp != 0) return cmp;
            cmp = string.CompareOrdinal(a.Side, b.Side);
            return cmp != 0 ? cmp : a.Id.CompareTo(b.Id);
        });

        return result;
    }

    private static MoneyFlowCreatureCountsDto ExtractCreatureCounts(WhaleOceanActivityBatch r)
        => new()
        {
            Buy = new MoneyFlowCreatureSideCountsDto
            {
                Small = r.SmallBuy,
                Medium = r.MediumBuy,
                Large = r.LargeBuy,
                Shark = r.SharkBuy,
                Whale = r.WhaleBuy
            },
            Sell = new MoneyFlowCreatureSideCountsDto
            {
                Small = r.SmallSell,
                Medium = r.MediumSell,
                Large = r.LargeSell,
                Shark = r.SharkSell,
                Whale = r.WhaleSell
            }
        };

    private static IEnumerable<string> ResolveSides(string symbol, string leftSymbol, string rightSymbol)
    {
        if (!string.IsNullOrEmpty(leftSymbol) && string.Equals(symbol, leftSymbol, StringComparison.Ordinal))
            yield return "left";
        if (!string.IsNullOrEmpty(rightSymbol) && string.Equals(symbol, rightSymbol, StringComparison.Ordinal))
            yield return "right";
    }

    private static (long? StartMs, long? EndMs) GetMatchBoundsMs(MatchWindowInfo match)
    {
        if (!match.StartTimeUtc.HasValue) return (null, null);
        var startMs = ToUnixMs(match.StartTimeUtc.Value);
        var endMs = match.EndTimeUtc.HasValue ? ToUnixMs(match.EndTimeUtc.Value) : (long?)null;
        var firstRequiredOpenMs = CandleBattlesResolver.FirstRequiredOpen(startMs);
        var windowCloseMs = CandleBattlesResolver.RequiredWindowClose(startMs, endMs);
        return (firstRequiredOpenMs, windowCloseMs);
    }

    private static string NormalizeSymbol(string? symbol) => MoneyFlowMatchRegistry.Normalize(symbol);

    private static string FormatDecimal(decimal value) => value.ToString("G29", CultureInfo.InvariantCulture);

    private static long ToUnixMs(DateTime value)
        => new DateTimeOffset(DateTime.SpecifyKind(value, DateTimeKind.Utc)).ToUnixTimeMilliseconds();

    private sealed record MatchWindowInfo(int MatchId, string LeftSymbol, string RightSymbol, DateTime? StartTimeUtc, DateTime? EndTimeUtc);

    private sealed record CoverageRowProjection(
        long Id,
        int MatchId,
        string SourceId,
        string Symbol,
        long Sequence,
        DateTimeOffset EventTimeUtc,
        bool IsPartial,
        decimal? TakerBuyQuote,
        decimal? TakerSellQuote);

    private sealed record CoverageSideRow(
        string Side,
        DateTimeOffset EventTimeUtc,
        bool IsPartial,
        decimal TakerBuyQuote,
        decimal TakerSellQuote);

    private sealed record PreparedRows(
        List<(string Side, WhaleOceanActivityBatch Row)> QuoteRows,
        List<CoverageSideRow> CoverageRows,
        int LegacyWithoutQuotes);
}
