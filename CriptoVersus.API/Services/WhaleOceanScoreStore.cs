using DAL.NftFutebol;
using DTOs;
using EthicAI.EntityModel;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;

namespace CriptoVersus.API.Services;

public sealed class WhaleOceanScoreStore
{
    private readonly IDbContextFactory<EthicAIDbContext> _dbFactory;
    private readonly MoneyFlowMatchRegistry _registry;
    private readonly IOptions<MoneyFlowTransportOptions> _options;
    private readonly ILogger<WhaleOceanScoreStore> _logger;

    public WhaleOceanScoreStore(
        IDbContextFactory<EthicAIDbContext> dbFactory,
        MoneyFlowMatchRegistry registry,
        IOptions<MoneyFlowTransportOptions> options,
        ILogger<WhaleOceanScoreStore> logger)
    {
        _dbFactory = dbFactory;
        _registry = registry;
        _options = options;
        _logger = logger;
    }

    /// <summary>
    /// Persists one row per deduplicated transport batch and active match. The
    /// unique key is also the durable replay guard after an API restart.
    /// </summary>
    public async Task PersistAsync(string sourceId, IReadOnlyList<MoneyFlowBatchDto> batches, CancellationToken ct)
    {
        if (!_options.Value.Enabled || !_options.Value.TransportEnabled || batches.Count == 0)
            return;

        var matchesBySymbol = new Dictionary<string, IReadOnlyList<int>>(StringComparer.Ordinal);
        foreach (var symbol in batches.Select(batch => MoneyFlowMatchRegistry.Normalize(batch.Symbol)).Distinct(StringComparer.Ordinal))
            matchesBySymbol[symbol] = await _registry.GetMatchesForSymbolAsync(symbol, ct);

        _logger.LogDebug(
            "Whale Ocean score ingest. SourceId={SourceId} Batches={BatchCount} Symbols={Symbols} Matches={Matches} TradeCount={TradeCount} CreatureTradeCount={CreatureTradeCount} Points={Points}",
            sourceId,
            batches.Count,
            string.Join(",", matchesBySymbol.Keys),
            string.Join(",", matchesBySymbol.SelectMany(pair => pair.Value.Select(matchId => $"{pair.Key}:{matchId}"))),
            batches.Sum(batch => batch.TradeCount),
            batches.Sum(batch => batch.CreatureCounts.TradeCount),
            batches.Sum(batch => batch.CreatureCounts.Points));

        await using var db = await _dbFactory.CreateDbContextAsync(ct);
        if (!db.Database.IsNpgsql())
        {
            foreach (var batch in batches)
            {
                var symbol = MoneyFlowMatchRegistry.Normalize(batch.Symbol);
                if (!matchesBySymbol.TryGetValue(symbol, out var matchIds)) continue;
                foreach (var matchId in matchIds)
                    await InsertIfNewFallbackAsync(db, matchId, sourceId.Trim(), batch with { Symbol = symbol }, ct);
            }
            return;
        }

        await using var transaction = await db.Database.BeginTransactionAsync(ct);
        foreach (var batch in batches)
        {
            var symbol = MoneyFlowMatchRegistry.Normalize(batch.Symbol);
            if (!matchesBySymbol.TryGetValue(symbol, out var matchIds)) continue;
            foreach (var matchId in matchIds)
                await InsertIfNewAsync(db, matchId, sourceId.Trim(), batch with { Symbol = symbol }, ct);
        }

        await transaction.CommitAsync(ct);
    }

    public async Task<WhaleOceanScoreboardDto?> GetScoreboardAsync(int matchId, CancellationToken ct)
    {
        await using var db = await _dbFactory.CreateDbContextAsync(ct);
        var match = await db.Match.AsNoTracking()
            .Where(item => item.MatchId == matchId)
            .Select(item => new
            {
                item.MatchId,
                TeamA = item.TeamA.Currency!.Symbol,
                TeamB = item.TeamB.Currency!.Symbol,
                item.Status,
                item.EndTime
            })
            .SingleOrDefaultAsync(ct);
        if (match is null) return null;

        var finalized = match.Status != MatchStatus.Ongoing;
        var windowEnd = finalized && match.EndTime.HasValue
            ? new DateTimeOffset(DateTime.SpecifyKind(match.EndTime.Value, DateTimeKind.Utc))
            : DateTimeOffset.UtcNow;
        var windowStart = windowEnd.AddSeconds(-30);
        var rows = await db.WhaleOceanActivityBatch.AsNoTracking()
            .Where(row => row.MatchId == matchId)
            .ToListAsync(ct);

        var teamA = BuildTeam(match.TeamA, rows, windowStart);
        var teamB = BuildTeam(match.TeamB, rows, windowStart);
        _logger.LogInformation(
            "Whale Ocean scoreboard snapshot. MatchId={MatchId} TeamA={TeamA} TeamB={TeamB} Rows={Rows} TeamAPoints={TeamAPoints} TeamBPoints={TeamBPoints} TeamATrades={TeamATrades} TeamBTrades={TeamBTrades} WindowStartUtc={WindowStartUtc}",
            matchId,
            teamA.Symbol,
            teamB.Symbol,
            rows.Count,
            teamA.MatchTotal.Points,
            teamB.MatchTotal.Points,
            teamA.MatchTotal.TradeCount,
            teamB.MatchTotal.TradeCount,
            windowStart);

        return new WhaleOceanScoreboardDto
        {
            MatchId = matchId,
            WindowStartUtc = windowStart,
            WindowEndUtc = windowEnd,
            IsFinalized = finalized,
            TeamA = teamA,
            TeamB = teamB
        };
    }

    private static WhaleOceanScoreboardTeamDto BuildTeam(
        string symbol,
        IReadOnlyList<WhaleOceanActivityBatch> rows,
        DateTimeOffset windowStart)
    {
        var normalized = MoneyFlowMatchRegistry.Normalize(symbol);
        var teamRows = rows.Where(row => row.Symbol == normalized).ToArray();
        return new WhaleOceanScoreboardTeamDto
        {
            Symbol = normalized,
            MatchTotal = Sum(teamRows),
            Last30Seconds = Sum(teamRows.Where(row => row.EventTimeUtc >= windowStart)),
            LastSequences = teamRows
                .GroupBy(row => row.SourceId, StringComparer.Ordinal)
                .Select(group => new MoneyFlowSourceSequenceDto
                {
                    SourceId = group.Key,
                    Symbol = normalized,
                    Sequence = group.Max(row => row.Sequence)
                })
                .ToArray()
        };
    }

    private static MoneyFlowCreatureCountsDto Sum(IEnumerable<WhaleOceanActivityBatch> rows)
    {
        var buy = new MoneyFlowCreatureSideCountsDto();
        var sell = new MoneyFlowCreatureSideCountsDto();
        foreach (var row in rows)
        {
            buy = buy with
            {
                Small = buy.Small + row.SmallBuy,
                Medium = buy.Medium + row.MediumBuy,
                Large = buy.Large + row.LargeBuy,
                Shark = buy.Shark + row.SharkBuy,
                Whale = buy.Whale + row.WhaleBuy
            };
            sell = sell with
            {
                Small = sell.Small + row.SmallSell,
                Medium = sell.Medium + row.MediumSell,
                Large = sell.Large + row.LargeSell,
                Shark = sell.Shark + row.SharkSell,
                Whale = sell.Whale + row.WhaleSell
            };
        }
        return new MoneyFlowCreatureCountsDto { Buy = buy, Sell = sell };
    }

    private static async Task InsertIfNewAsync(
        EthicAIDbContext db,
        int matchId,
        string sourceId,
        MoneyFlowBatchDto batch,
        CancellationToken ct)
    {
        var counts = batch.CreatureCounts;
        await db.Database.ExecuteSqlInterpolatedAsync($"""
            INSERT INTO whale_ocean_activity_batch
            (cd_match, tx_source_id, tx_symbol, nr_sequence, dt_window_start, dt_window_end, dt_event_time, dt_received_at,
             bl_partial, nr_trade_count, nr_small_buy, nr_medium_buy, nr_large_buy, nr_shark_buy, nr_whale_buy,
             nr_small_sell, nr_medium_sell, nr_large_sell, nr_shark_sell, nr_whale_sell,
             vl_taker_buy_quote, vl_taker_sell_quote, vl_net_quote,
             vl_total_base_quantity, vl_taker_buy_base_quantity, vl_taker_sell_base_quantity,
             vl_first_price, vl_last_price, vl_high_price, vl_low_price)
            VALUES
            ({matchId}, {sourceId}, {batch.Symbol}, {batch.Sequence}, {batch.WindowStartUtc}, {batch.WindowEndUtc}, {batch.EventTimeUtc}, {batch.ReceivedAtUtc},
             {batch.IsPartial}, {batch.TradeCount}, {counts.Buy.Small}, {counts.Buy.Medium}, {counts.Buy.Large}, {counts.Buy.Shark}, {counts.Buy.Whale},
             {counts.Sell.Small}, {counts.Sell.Medium}, {counts.Sell.Large}, {counts.Sell.Shark}, {counts.Sell.Whale},
             {batch.TakerBuyQuote}, {batch.TakerSellQuote}, {batch.NetQuote},
             {batch.TotalBaseQuantity}, {batch.TakerBuyBaseQuantity}, {batch.TakerSellBaseQuantity},
             {batch.FirstPrice}, {batch.LastPrice}, {batch.HighPrice}, {batch.LowPrice})
            ON CONFLICT (cd_match, tx_source_id, tx_symbol, nr_sequence) DO NOTHING
            """, ct);
    }

    private static async Task InsertIfNewFallbackAsync(
        EthicAIDbContext db,
        int matchId,
        string sourceId,
        MoneyFlowBatchDto batch,
        CancellationToken ct)
    {
        var exists = await db.WhaleOceanActivityBatch.AsNoTracking().AnyAsync(x =>
            x.MatchId == matchId
            && x.SourceId == sourceId
            && x.Symbol == batch.Symbol
            && x.Sequence == batch.Sequence, ct);
        if (exists) return;

        var counts = batch.CreatureCounts;
        db.WhaleOceanActivityBatch.Add(new WhaleOceanActivityBatch
        {
            MatchId = matchId,
            SourceId = sourceId,
            Symbol = batch.Symbol,
            Sequence = batch.Sequence,
            WindowStartUtc = batch.WindowStartUtc,
            WindowEndUtc = batch.WindowEndUtc,
            EventTimeUtc = batch.EventTimeUtc,
            ReceivedAtUtc = batch.ReceivedAtUtc,
            IsPartial = batch.IsPartial,
            TradeCount = batch.TradeCount,
            SmallBuy = counts.Buy.Small,
            MediumBuy = counts.Buy.Medium,
            LargeBuy = counts.Buy.Large,
            SharkBuy = counts.Buy.Shark,
            WhaleBuy = counts.Buy.Whale,
            SmallSell = counts.Sell.Small,
            MediumSell = counts.Sell.Medium,
            LargeSell = counts.Sell.Large,
            SharkSell = counts.Sell.Shark,
            WhaleSell = counts.Sell.Whale,
            TakerBuyQuote = batch.TakerBuyQuote,
            TakerSellQuote = batch.TakerSellQuote,
            NetQuote = batch.NetQuote,
            TotalBaseQuantity = batch.TotalBaseQuantity,
            TakerBuyBaseQuantity = batch.TakerBuyBaseQuantity,
            TakerSellBaseQuantity = batch.TakerSellBaseQuantity,
            FirstPrice = batch.FirstPrice,
            LastPrice = batch.LastPrice,
            HighPrice = batch.HighPrice,
            LowPrice = batch.LowPrice
        });
        await db.SaveChangesAsync(ct);
    }
}
