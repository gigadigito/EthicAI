using DAL.NftFutebol;
using DTOs;
using EthicAI.EntityModel;
using Microsoft.EntityFrameworkCore;

namespace CriptoVersus.API.Services;

public sealed class WhaleOceanSummaryQuery(IDbContextFactory<EthicAIDbContext> dbFactory)
{
    private const int BatchLimit = 4096;
    private const int DefaultBucketMs = 250;

    public async Task<WhaleOceanSummaryDto?> GetAsync(int matchId, CancellationToken ct)
    {
        await using var db = await dbFactory.CreateDbContextAsync(ct);
        var match = await db.Match.AsNoTracking().Where(match => match.MatchId == matchId)
            .Select(match => new { match.Status, match.StartTime, match.EndTime,
                A = match.TeamA.Currency!.Symbol, B = match.TeamB.Currency!.Symbol })
            .SingleOrDefaultAsync(ct);
        if (match is null || match.Status == MatchStatus.Completed && match.EndTime is null)
            return null;

        // The Worker normalizes its Binance Spot subscription symbols to USDT pairs.
        var symbols = new[] { match.A, match.B }.Select(MoneyFlowMatchRegistry.Normalize)
            .Where(symbol => symbol.Length != 0).Distinct(StringComparer.Ordinal).ToArray();
        if (symbols.Length == 0) return null;

        var now = DateTimeOffset.UtcNow;
        var final = match.Status == MatchStatus.Completed;
        var live = match.Status == MatchStatus.Ongoing;
        var end = final ? AsUtc(match.EndTime!.Value)
            : DateTimeOffset.FromUnixTimeMilliseconds(now.ToUnixTimeMilliseconds() / DefaultBucketMs * DefaultBucketMs);
        var start = end.AddSeconds(-30);
        if (match.StartTime is { } matchStart && AsUtc(matchStart) > start)
            start = AsUtc(matchStart) < end ? AsUtc(matchStart) : end;

        var rows = live || final
            ? await AggregateAsync(db, matchId, symbols, start, end, ct)
            : [];
        var assets = symbols.Select(symbol => Summarize(symbol, rows.SingleOrDefault(row => row.Symbol == symbol)))
            .ToArray();
        return new(matchId, final ? "final" : live ? "live" : "unavailable", start, end, now,
            assets, CalculateControl(assets));
    }

    private static DateTimeOffset AsUtc(DateTime value) => new(DateTime.SpecifyKind(value, DateTimeKind.Utc));

    private static Task<List<Aggregate>> AggregateAsync(EthicAIDbContext db, int matchId, string[] symbols,
        DateTimeOffset start, DateTimeOffset end, CancellationToken ct)
        // The latest event locates the batch via the existing index. Include boundary candidates
        // in overlap detection, then exclude entire batches that cross either boundary.
        => db.Database.SqlQuery<Aggregate>($"""
            WITH candidates AS MATERIALIZED (
                SELECT *, COALESCE(dt_window_end, dt_event_time + interval '1 microsecond') AS effective_end,
                    count(*) OVER () AS candidate_count
                FROM (
                    SELECT *
                    FROM whale_ocean_activity_batch
                    WHERE cd_match = {matchId} AND dt_event_time >= {start}
                        AND dt_event_time < {end.AddMinutes(1)} AND dt_window_start < {end}
                        AND tx_symbol = ANY ({symbols})
                    ORDER BY dt_event_time, cd_whale_ocean_activity_batch
                    LIMIT {BatchLimit + 1}
                ) bounded
            ), intervals AS (
                SELECT *, max(effective_end) OVER (w ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING) AS previous_end,
                    lead(dt_window_start) OVER w AS next_start
                FROM candidates
                WINDOW w AS (PARTITION BY tx_symbol ORDER BY dt_window_start, cd_whale_ocean_activity_batch)
            ), marked AS (
                SELECT *, NOT COALESCE(
                    candidate_count <= {BatchLimit} AND dt_window_start >= {start} AND effective_end <= {end}
                    AND dt_event_time >= dt_window_start AND dt_event_time < effective_end
                    AND (previous_end IS NULL OR previous_end <= dt_window_start)
                    AND (next_start IS NULL OR next_start >= effective_end), false) AS excluded,
                    vl_taker_buy_quote IS NOT NULL AND vl_taker_sell_quote IS NOT NULL
                    AND vl_taker_buy_quote >= 0 AND vl_taker_sell_quote >= 0
                    AND vl_taker_buy_quote + vl_taker_sell_quote > 0 AS financial,
                    nr_small_buy + nr_medium_buy + nr_large_buy + nr_shark_buy + nr_whale_buy
                    + nr_small_sell + nr_medium_sell + nr_large_sell + nr_shark_sell + nr_whale_sell
                    = nr_trade_count AS classified
                FROM intervals
            ), totals AS (
            SELECT tx_symbol AS "Symbol", max(dt_event_time) FILTER (WHERE dt_event_time < {end}) AS "LastEventAtUtc",
                sum(nr_trade_count) FILTER (WHERE NOT excluded)::bigint AS "AggTradeCount",
                count(*) FILTER (WHERE excluded) AS "ExcludedBatchCount",
                count(*) FILTER (WHERE NOT excluded AND bl_partial) AS "PartialBatchCount",
                sum(nr_trade_count) FILTER (WHERE NOT excluded AND financial)::bigint AS "FinancialCount",
                sum(nr_trade_count) FILTER (WHERE NOT excluded AND classified)::bigint AS "ClassifiedCount",
                sum(vl_taker_buy_quote) FILTER (WHERE NOT excluded AND financial) AS buy_quote,
                sum(vl_taker_sell_quote) FILTER (WHERE NOT excluded AND financial) AS sell_quote,
                sum(nr_small_buy) FILTER (WHERE NOT excluded AND classified)::bigint AS "SmallBuy",
                sum(nr_medium_buy) FILTER (WHERE NOT excluded AND classified)::bigint AS "MediumBuy",
                sum(nr_large_buy) FILTER (WHERE NOT excluded AND classified)::bigint AS "LargeBuy",
                sum(nr_shark_buy) FILTER (WHERE NOT excluded AND classified)::bigint AS "SharkBuy",
                sum(nr_whale_buy) FILTER (WHERE NOT excluded AND classified)::bigint AS "WhaleBuy",
                sum(nr_small_sell) FILTER (WHERE NOT excluded AND classified)::bigint AS "SmallSell",
                sum(nr_medium_sell) FILTER (WHERE NOT excluded AND classified)::bigint AS "MediumSell",
                sum(nr_large_sell) FILTER (WHERE NOT excluded AND classified)::bigint AS "LargeSell",
                sum(nr_shark_sell) FILTER (WHERE NOT excluded AND classified)::bigint AS "SharkSell",
                sum(nr_whale_sell) FILTER (WHERE NOT excluded AND classified)::bigint AS "WhaleSell"
            FROM marked
            GROUP BY tx_symbol
            )
            SELECT totals.*,
                trim_scale(buy_quote)::text AS "BuyQuote",
                trim_scale(sell_quote)::text AS "SellQuote",
                trim_scale(buy_quote - sell_quote)::text AS "NetQuote",
                round(buy_quote / NULLIF(buy_quote + sell_quote, 0), 6) AS "BuyShare",
                CASE WHEN buy_quote > sell_quote THEN 'buy' WHEN buy_quote < sell_quote THEN 'sell'
                    WHEN buy_quote = sell_quote THEN 'balanced' END AS "Dominance"
            FROM totals
            """).ToListAsync(ct);

    public static WhaleOceanAssetSummaryDto Summarize(string symbol, Aggregate? row)
    {
        var trades = row?.AggTradeCount;
        var excluded = row?.ExcludedBatchCount ?? 0;
        var partial = row?.PartialBatchCount ?? 0;
        WhaleOceanCoverageDto Coverage(long? covered) => new(
            covered is null ? "unavailable" : covered == trades && excluded == 0 && partial == 0 ? "complete" : "partial",
            covered);

        // Other quote currencies require an explicit market mapping before publishing amounts.
        var currency = symbol.Length > 4 && symbol.EndsWith("USDT", StringComparison.Ordinal) ? "USDT" : null;
        var financial = Coverage(currency is null ? null : row?.FinancialCount);
        var classification = Coverage(row?.ClassifiedCount);
        var categories = row?.ClassifiedCount is not null ? new MoneyFlowCreatureCountsDto
        {
            Buy = new() { Small = row.SmallBuy!.Value, Medium = row.MediumBuy!.Value, Large = row.LargeBuy!.Value,
                Shark = row.SharkBuy!.Value, Whale = row.WhaleBuy!.Value },
            Sell = new() { Small = row.SmallSell!.Value, Medium = row.MediumSell!.Value, Large = row.LargeSell!.Value,
                Shark = row.SharkSell!.Value, Whale = row.WhaleSell!.Value }
        } : null;
        var buy = financial.CoveredAggTradeCount is null ? null : row?.BuyQuote;
        var sell = financial.CoveredAggTradeCount is null ? null : row?.SellQuote;
        var net = financial.CoveredAggTradeCount is null ? null : row?.NetQuote;
        var share = financial.Status == "complete" ? row?.BuyShare : null;
        var dominance = share is null ? null : row?.Dominance;

        return new(symbol, row?.LastEventAtUtc, trades, excluded, partial, financial, classification,
            categories, categories?.Points, currency, buy, sell, net,
            share, 1m - share, dominance);
    }

    public static WhaleOceanControlDto? CalculateControl(IReadOnlyList<WhaleOceanAssetSummaryDto> assets)
    {
        if (assets.Count != 2 || assets.Any(asset => asset.ClassificationCoverage.Status != "complete"))
            return null;
        var total = assets[0].VisualPoints!.Value + assets[1].VisualPoints!.Value;
        if (total <= 0) return null;
        var left = decimal.Round(100m * assets[0].VisualPoints!.Value / total, 1, MidpointRounding.AwayFromZero);
        return new(left, 100m - left);
    }

    public sealed class Aggregate
    {
        public string Symbol { get; set; } = "";
        public DateTimeOffset? LastEventAtUtc { get; set; }
        public long? AggTradeCount { get; set; }
        public long ExcludedBatchCount { get; set; }
        public long PartialBatchCount { get; set; }
        public long? FinancialCount { get; set; }
        public long? ClassifiedCount { get; set; }
        public string? BuyQuote { get; set; }
        public string? SellQuote { get; set; }
        public string? NetQuote { get; set; }
        public decimal? BuyShare { get; set; }
        public string? Dominance { get; set; }
        public long? SmallBuy { get; set; }
        public long? MediumBuy { get; set; }
        public long? LargeBuy { get; set; }
        public long? SharkBuy { get; set; }
        public long? WhaleBuy { get; set; }
        public long? SmallSell { get; set; }
        public long? MediumSell { get; set; }
        public long? LargeSell { get; set; }
        public long? SharkSell { get; set; }
        public long? WhaleSell { get; set; }
    }
}
