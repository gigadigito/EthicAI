using System.Globalization;
using BLL.ArenaPressure;
using DAL.NftFutebol;
using DTOs;
using EthicAI.EntityModel;
using Microsoft.EntityFrameworkCore;

namespace CriptoVersus.API.Services;

public sealed class ArenaPressureSnapshotQuery(
    IDbContextFactory<EthicAIDbContext> factory, IConfiguration configuration)
{
    public async Task<ArenaPressureSnapshotDto?> GetAsync(int matchId, CancellationToken ct)
    {
        await using var db = await factory.CreateDbContextAsync(ct);
        var match = await db.Match.AsNoTracking().Where(match => match.MatchId == matchId)
            .Select(match => new
            {
                match.Status, match.StartTime, match.EndTime, match.ScoreA, match.ScoreB,
                match.TeamAId, match.TeamBId,
                ScoreUpdatedAt = match.ScoreState == null ? (DateTime?)null : match.ScoreState.UpdatedAtUtc,
                SymbolA = match.TeamA.Currency.Symbol, SymbolB = match.TeamB.Currency.Symbol,
                A = match.Status == MatchStatus.Ongoing
                    ? new Market((decimal)match.TeamA.Currency.PercentageChange, match.TeamA.Currency.QuoteVolume, match.TeamA.Currency.LastUpdated)
                    : null,
                B = match.Status == MatchStatus.Ongoing
                    ? new Market((decimal)match.TeamB.Currency.PercentageChange, match.TeamB.Currency.QuoteVolume, match.TeamB.Currency.LastUpdated)
                    : null
            }).SingleOrDefaultAsync(ct);
        if (match is null || MatchPairRules.IsForbiddenPair(match.SymbolA, match.SymbolB, configuration))
            return null;

        var now = DateTimeOffset.UtcNow;
        var live = match.Status == MatchStatus.Ongoing;
        var final = match.Status == MatchStatus.Completed;
        var asOf = live ? now : final ? Utc(match.EndTime) : null;
        Market? marketA = null;
        Market? marketB = null;
        string? source = null;

        if (live)
        {
            marketA = Usable(match.A, now);
            marketB = Usable(match.B, now);
            source = "currency_ticker";
        }
        else if (final && asOf is { } end)
        {
            var snapshots = db.MatchMetricSnapshot.AsNoTracking()
                .Where(row => row.MatchId == matchId && row.CapturedAtUtc <= end.UtcDateTime);
            if (match.StartTime is { } start)
                snapshots = snapshots.Where(row => row.CapturedAtUtc >= start);
            IQueryable<MatchMetricSnapshot> Latest(int teamId) => snapshots.Where(row => row.TeamId == teamId)
                .OrderByDescending(row => row.CapturedAtUtc).ThenByDescending(row => row.MatchMetricSnapshotId).Take(1);
            var rows = await Latest(match.TeamAId).Concat(Latest(match.TeamBId))
                .Select(row => new { row.TeamId, row.PercentageChange, row.QuoteVolume, row.CapturedAtUtc })
                .ToListAsync(ct);
            var a = rows.FirstOrDefault(row => row.TeamId == match.TeamAId);
            var b = rows.FirstOrDefault(row => row.TeamId == match.TeamBId);
            marketA = a is null ? null : Usable(new(a.PercentageChange, a.QuoteVolume, a.CapturedAtUtc), end);
            marketB = b is null ? null : Usable(new(b.PercentageChange, b.QuoteVolume, b.CapturedAtUtc), end);
            source = "match_metric_snapshot";
        }

        var coverage = marketA is null && marketB is null ? "unavailable"
            : marketA is null || marketB is null ? "partial" : "both_assets";
        var calculation = coverage == "unavailable" ? null : ArenaPressureCalculation.BuildInputs(
            match.SymbolA, match.SymbolB, match.ScoreA, match.ScoreB, marketA?.Variation, marketB?.Variation, hotMatch: null);
        var pair = calculation is null ? ((int?)null, (int?)null)
            : ArenaPressureCalculation.NormalizePair(calculation.PossessionA, calculation.PossessionB);
        var observed = marketA is null || marketB is null ? null
            : Utc(marketA.At <= marketB.At ? marketA.At : marketB.At);
        var scoreUpdated = Utc(match.ScoreUpdatedAt);
        return new(matchId, match.Status.ToString(), live ? "live" : final ? "reconstructed_final" : "unavailable",
            coverage, now, asOf, observed, scoreUpdated <= asOf ? scoreUpdated : null,
            Project(match.SymbolA, pair.Item1, marketA, source), Project(match.SymbolB, pair.Item2, marketB, source),
            calculation is null ? null : new(match.ScoreA, match.ScoreB, calculation.Leader, calculation.MomentumOwner,
                calculation.Competitiveness, calculation.EffectiveHotScore));
    }

    private static ArenaPressureAssetDto Project(string symbol, int? pressure, Market? market, string? source)
    {
        var currency = market?.Volume > 0 && symbol.Length > 4 && symbol.EndsWith("USDT", StringComparison.OrdinalIgnoreCase)
            ? "USDT" : null;
        return new(symbol, pressure, market?.Variation, Utc(market?.At), market is null ? null : source,
            currency is null ? null : market?.Volume.ToString(CultureInfo.InvariantCulture), currency);
    }

    private static DateTimeOffset? Utc(DateTime? value)
        => value is { } timestamp ? new DateTimeOffset(DateTime.SpecifyKind(timestamp, DateTimeKind.Utc)) : null;

    // Legacy ticker persistence coerces unparseable fields to zero and has no validity marker.
    private static Market? Usable(Market? market, DateTimeOffset asOf)
        => market is not null && market.At != default && Utc(market.At) <= asOf &&
           (market.Variation != 0m || market.Volume > 0m) ? market : null;

    private sealed record Market(decimal Variation, decimal Volume, DateTime At);
}
