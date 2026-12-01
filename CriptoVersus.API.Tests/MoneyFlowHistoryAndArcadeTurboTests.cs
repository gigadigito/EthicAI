using System.Text.Json;
using BLL.NFTFutebol;
using CriptoVersus.API.Controllers;
using CriptoVersus.API.Services;
using DAL.NftFutebol;
using DTOs;
using EthicAI.EntityModel;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Logging.Abstractions;
using Microsoft.Extensions.Options;
using static CriptoVersus.API.Tests.PriceCrossoverTestHelpers;

namespace CriptoVersus.API.Tests;

public sealed class MoneyFlowHistoryAndArcadeTurboTests
{
    [Fact]
    public async Task WhaleOceanScoreStore_PersistsAllHistoricalQuoteAndOhlcFields()
    {
        var dbName = Guid.NewGuid().ToString("N");
        var options = new DbContextOptionsBuilder<EthicAIDbContext>()
            .UseInMemoryDatabase(dbName)
            .Options;

        await using (var setupDb = new EthicAIDbContext(options))
        {
            SeedCompletedCandleMatch(setupDb, 101, "SOLUSDT", "LTCUSDT", rounds: 18, status: MatchStatus.Ongoing);
        }

        var factory = new TestDbContextFactory(options);
        var transportOpts = Options.Create(new MoneyFlowTransportOptions { Enabled = true, TransportEnabled = true });
        await using var registry = new MoneyFlowMatchRegistry(
            factory,
            transportOpts,
            new MoneyFlowMetrics(),
            NullLogger<MoneyFlowMatchRegistry>.Instance);
        var store = new WhaleOceanScoreStore(factory, registry, transportOpts, NullLogger<WhaleOceanScoreStore>.Instance);

        var t0 = DateTimeOffset.UtcNow;
        var batch = new MoneyFlowBatchDto
        {
            Symbol = "solusdt",
            Sequence = 42,
            WindowStartUtc = t0,
            WindowEndUtc = t0.AddMilliseconds(250),
            EventTimeUtc = t0.AddMilliseconds(180),
            TradeCount = 19,
            TotalBaseQuantity = 123.45m,
            TakerBuyBaseQuantity = 80.15m,
            TakerSellBaseQuantity = 43.30m,
            TakerBuyQuote = 18432.50m,
            TakerSellQuote = 9912.25m,
            NetQuote = 8520.25m,
            FirstPrice = 229.10m,
            LastPrice = 230.05m,
            HighPrice = 230.40m,
            LowPrice = 228.95m,
            IsPartial = true,
            CreatureCounts = new MoneyFlowCreatureCountsDto
            {
                Buy = new MoneyFlowCreatureSideCountsDto { Medium = 2, Large = 1 },
                Sell = new MoneyFlowCreatureSideCountsDto { Small = 3 }
            }
        };

        await store.PersistAsync("worker-node-1", [batch], CancellationToken.None);
        // Repeating the exact (match, symbol, sourceId, sequence) must stay idempotent.
        await store.PersistAsync("worker-node-1", [batch], CancellationToken.None);

        await using var verifyDb = new EthicAIDbContext(options);
        var saved = await verifyDb.WhaleOceanActivityBatch.AsNoTracking().ToListAsync();
        var row = Assert.Single(saved);
        Assert.Equal(101, row.MatchId);
        Assert.Equal("SOLUSDT", row.Symbol);
        Assert.Equal(t0.AddMilliseconds(250), row.WindowEndUtc);
        Assert.Equal(18432.50m, row.TakerBuyQuote);
        Assert.Equal(9912.25m, row.TakerSellQuote);
        Assert.Equal(8520.25m, row.NetQuote);
        Assert.Equal(123.45m, row.TotalBaseQuantity);
        Assert.Equal(80.15m, row.TakerBuyBaseQuantity);
        Assert.Equal(43.30m, row.TakerSellBaseQuantity);
        Assert.Equal(229.10m, row.FirstPrice);
        Assert.Equal(230.05m, row.LastPrice);
        Assert.Equal(230.40m, row.HighPrice);
        Assert.Equal(228.95m, row.LowPrice);
    }

    [Fact]
    public async Task MoneyFlowHistoryService_DeduplicatesCompactsWithoutCrossing5mBoundariesAndPaginates()
    {
        using var db = CreateDbContext();
        var aligned = SeedCompletedCandleMatch(db, 201, "SOLUSDT", "LTCUSDT", rounds: 18);
        var startMs = new DateTimeOffset(aligned).ToUnixTimeMilliseconds();

        // Add batches in round 0, crossing a 1000ms boundary inside the same round,
        // plus one batch near end of round 0 and one in round 1 (must NEVER compact across the 300s boundary),
        // plus duplicate (Side, Symbol, SourceId, Sequence).
        db.WhaleOceanActivityBatch.AddRange(
            MakeBatchRow(1, 201, "SOLUSDT", "w1", 1, startMs + 299_500, 1000m, 200m, largeBuy: 1),
            MakeBatchRow(2, 201, "SOLUSDT", "w1", 2, startMs + 299_750, 500m, 100m, mediumBuy: 2),
            // Duplicate of sequence 1 with another row id
            MakeBatchRow(3, 201, "SOLUSDT", "w2", 1, startMs + 299_500, 9999m, 9999m),
            // Crosses 5-minute round boundary (round 1 start)
            MakeBatchRow(4, 201, "SOLUSDT", "w1", 3, startMs + 300_100, 400m, 1600m, sharkSell: 1),
            MakeBatchRow(5, 201, "LTCUSDT", "w1", 1, startMs + 300_200, 700m, 300m, smallBuy: 1)
        );
        // Make sure duplicate test uses identical SourceId+Sequence for dedupe check
        db.WhaleOceanActivityBatch.Add(MakeBatchRow(6, 201, "SOLUSDT", "w1", 1, startMs + 299_500, 5000m, 5000m));
        await db.SaveChangesAsync();

        var service = CreateHistoryService(db, new CandleBattleArcadeTurboOptions
        {
            MinBatchesWithQuotes = 2,
            MinCoveredRounds = 1,
            MinCoverageRatio = 0.05,
            RequireAllTimelineThirds = false
        });
        var full = await service.GetHistoryAsync(201, bucketMs: 1000, take: 100, ct: CancellationToken.None);

        Assert.NotNull(full);
        Assert.True(full.Coverage.Available);
        Assert.False(full.Coverage.IsSyntheticFixture);
        // Note: rows 1+2 compact into 1 bucket (same 5m round & same 1000ms bucket), row 6 deduped away,
        // row 3 has different sourceId 'w2' so total non-dup = 5; round 0 has SOL(1500/300), round 1 has SOL(400/1600), LTC(700/300).
        // Verify round 0 SOL and round 1 SOL stayed separate (never merged across 300s boundary even inside 5000ms)!
        var fiveSec = await service.GetHistoryAsync(201, bucketMs: 5000, take: 100, ct: CancellationToken.None);
        Assert.NotNull(fiveSec);
        Assert.Contains(fiveSec.Batches, b => b.Side == "left" && b.TakerBuyQuote == "11499" && b.TakerSellQuote == "10299");
        Assert.Contains(fiveSec.Batches, b => b.Side == "left" && b.TakerBuyQuote == "400" && b.TakerSellQuote == "1600");

        // Cursor pagination check (take = 2)
        var page1 = await service.GetHistoryAsync(201, bucketMs: 1000, take: 2, ct: CancellationToken.None);
        Assert.NotNull(page1);
        Assert.True(page1.HasMore);
        Assert.Equal(2, page1.Batches.Count);

        var page2 = await service.GetHistoryAsync(201, bucketMs: 1000, page1.NextAfterEventTimeMs, page1.NextAfterId, take: 2, ct: CancellationToken.None);
        Assert.NotNull(page2);
        Assert.NotEmpty(page2.Batches);
        Assert.DoesNotContain(page2.Batches, b => page1.Batches.Any(p => p.Id == b.Id && p.EventTimeUtc == b.EventTimeUtc && p.Side == b.Side));
    }

    [Theory]
    [InlineData("none", "no_money_flow_history")]
    [InlineData("legacy_null_quotes", "legacy_rows_without_quotes")]
    [InlineData("left_only", "missing_right_side")]
    [InlineData("buy_only", "missing_both_polarities")]
    public async Task MoneyFlowHistoryService_ExplicitlyRejectsMissingOrLegacyDataWithoutFabricating(string scenario, string expectedReason)
    {
        using var db = CreateDbContext();
        var aligned = SeedCompletedCandleMatch(db, 301, "BTCUSDT", "ETHUSDT", rounds: 18);
        var startMs = new DateTimeOffset(aligned).ToUnixTimeMilliseconds();

        if (scenario == "legacy_null_quotes")
        {
            for (var i = 0; i < 10; i++)
            {
                db.WhaleOceanActivityBatch.Add(new WhaleOceanActivityBatch
                {
                    WhaleOceanActivityBatchId = 100 + i,
                    MatchId = 301,
                    Symbol = i % 2 == 0 ? "BTCUSDT" : "ETHUSDT",
                    SourceId = "legacy",
                    Sequence = i + 1,
                    WindowStartUtc = DateTimeOffset.FromUnixTimeMilliseconds(startMs + i * 60_000),
                    EventTimeUtc = DateTimeOffset.FromUnixTimeMilliseconds(startMs + i * 60_000),
                    TradeCount = 5,
                    SmallBuy = 1,
                    TakerBuyQuote = null,
                    TakerSellQuote = null,
                    NetQuote = null
                });
            }
        }
        else if (scenario == "left_only")
        {
            for (var i = 0; i < 24; i++)
                db.WhaleOceanActivityBatch.Add(MakeBatchRow(200 + i, 301, "BTCUSDT", "w1", i + 1, startMs + i * 100_000, 1200m, 800m));
        }
        else if (scenario == "buy_only")
        {
            for (var i = 0; i < 24; i++)
            {
                var sym = i % 2 == 0 ? "BTCUSDT" : "ETHUSDT";
                db.WhaleOceanActivityBatch.Add(MakeBatchRow(300 + i, 301, sym, "w1", i + 1, startMs + i * 100_000, 1500m, 0m));
            }
        }

        await db.SaveChangesAsync();

        var service = CreateHistoryService(db, new CandleBattleArcadeTurboOptions { MinBatchesWithQuotes = 10, MinCoveredRounds = 3, MinCoverageRatio = 0.15, RequireAllTimelineThirds = false });
        var history = await service.GetHistoryAsync(301, bucketMs: 1000, ct: CancellationToken.None);

        Assert.NotNull(history);
        Assert.False(history.Coverage.Available);
        Assert.Equal(expectedReason, history.Coverage.UnavailableReason);
        Assert.False(history.Coverage.IsSyntheticFixture);
        if (scenario == "legacy_null_quotes")
        {
            Assert.Empty(history.Batches);
            Assert.True(history.Coverage.LegacyBatchesWithoutQuotes > 0);
        }
    }

    [Fact]
    public async Task ArcadeTurboService_Supports17And18RoundsAndCoexistsWithReplayCinematicPublication()
    {
        using var db = CreateDbContext();
        // Match 401: 18 rounds, full Money Flow
        var start18 = SeedCompletedCandleMatch(db, 401, "SOLUSDT", "LTCUSDT", rounds: 18);
        SeedHealthyMoneyFlow(db, 401, "SOLUSDT", "LTCUSDT", new DateTimeOffset(start18).ToUnixTimeMilliseconds(), rounds: 18);

        // Match 402: 17 rounds with EndTime = StartTime + 85m (17 * 5m) -> RequiredRounds == 17!
        var start17 = SeedCompletedCandleMatch(db, 402, "XRPUSDT", "ADAUSDT", rounds: 17, durationMinutes: 85);
        SeedHealthyMoneyFlow(db, 402, "XRPUSDT", "ADAUSDT", new DateTimeOffset(start17).ToUnixTimeMilliseconds(), rounds: 17);

        // Match 403: 18 rounds WITHOUT Money Flow -> Replay Cinematic allows it, Arcade Turbo rejects it
        SeedCompletedCandleMatch(db, 403, "AVAXUSDT", "DOTUSDT", rounds: 18);
        await db.SaveChangesAsync();

        var replayPub = new CandleBattlePublicationService(db, Options.Create(new CandleBattleSocialOptions()));
        var arcadePub = new CandleBattleArcadeTurboPublicationService(db, Options.Create(new CandleBattleArcadeTurboOptions()));
        var historyService = CreateHistoryService(db);
        var arcadeService = new CandleBattleArcadeTurboService(
            db,
            arcadePub,
            historyService,
            Options.Create(new CandleBattleArcadeTurboOptions { MinBatchesWithQuotes = 10, MinCoveredRounds = 3 }),
            Options.Create(new CandleBattleSocialOptions()),
            NullLogger<CandleBattleArcadeTurboService>.Instance);

        var candidates = await arcadeService.GetCandidatesAsync(24, 10, CancellationToken.None);
        Assert.Contains(candidates.Candidates, c => c.MatchId == 401 && c.IsEligible && c.ExpectedConfrontations == 18);
        Assert.Contains(candidates.Candidates, c => c.MatchId == 402 && c.IsEligible && c.ExpectedConfrontations == 17);
        Assert.Contains(candidates.Candidates, c => c.MatchId == 403 && !c.IsEligible && c.RejectionReasons.Contains("no_money_flow_history"));

        // Publish replay_cinematic on 401 FIRST -> arcade_turbo on 401 MUST remain independently un-published & reservable!
        var r1 = await replayPub.ReserveAsync(401, new PriceCrossoverReserveRequest { Owner = "replay-worker", LeaseSeconds = 300 }, CancellationToken.None);
        Assert.True(r1.Success);
        var c1 = await replayPub.ConfirmAsync(401, new PriceCrossoverConfirmRequest
        {
            Outcome = "posted",
            ExternalPostId = "111",
            ExternalPostUrl = "https://www.binance.com/pt-BR/square/post/111",
            ReservedAtUtc = r1.Publication!.ReservedAtUtc
        }, CancellationToken.None);
        Assert.True(c1.Success);

        var detailBefore = await arcadeService.GetByMatchIdAsync(401, "pt-BR", true, CancellationToken.None);
        Assert.NotNull(detailBefore);
        Assert.True(detailBefore.ArcadeTurboAvailable);
        Assert.False(detailBefore.AlreadyPublished);
        Assert.True(detailBefore.CanPost);

        var r2 = await arcadePub.ReserveAsync(401, new PriceCrossoverReserveRequest { Owner = "arcade-worker", LeaseSeconds = 300 }, CancellationToken.None);
        Assert.True(r2.Success);
        var rel2 = await arcadePub.ReleaseAsync(401, "homologation_test_release", r2.Publication!.ReservedAtUtc, CancellationToken.None);
        Assert.True(rel2.Success);

        // Verify controller routes for Money Flow history
        var controller = new CandleBattlesController(db, historyService);
        Assert.IsType<BadRequestObjectResult>((await controller.GetMoneyFlowHistory(401, bucketMs: 123, ct: CancellationToken.None)).Result);
        Assert.IsType<NotFoundResult>((await controller.GetMoneyFlowHistory(999999, bucketMs: 1000, ct: CancellationToken.None)).Result);
        var ok = Assert.IsType<OkObjectResult>((await controller.GetMoneyFlowHistory(401, bucketMs: 1000, ct: CancellationToken.None)).Result);
        var payload = Assert.IsType<MatchMoneyFlowHistoryDto>(ok.Value);
        Assert.Equal(401, payload.MatchId);
        Assert.True(payload.Coverage.Available);

        var okAfter = Assert.IsType<OkObjectResult>((await controller.GetMoneyFlowHistory(401, bucketMs: 1000, afterEventTimeMs: new DateTimeOffset(start18).ToUnixTimeMilliseconds() + CandleBattlesResolver.PeriodMs, ct: CancellationToken.None)).Result);
        var pagedPayload = Assert.IsType<MatchMoneyFlowHistoryDto>(okAfter.Value);
        Assert.NotEmpty(pagedPayload.Batches);
    }

    [Fact]
    public async Task MoneyFlowHistoryService_Rejects47274StyleLateOnlyAndMissingThirdCoverage()
    {
        using var db = CreateDbContext();
        // Match 501: 4/17 rounds covered only in the late third (47274 regression signature)
        var aligned = SeedCompletedCandleMatch(db, 501, "PARTIUSDT", "WLDUSDT", rounds: 17, durationMinutes: 85);
        var startMs = new DateTimeOffset(aligned).ToUnixTimeMilliseconds();
        long idCounter = 50_000;
        for (var r = 13; r < 17; r++)
        {
            var roundStart = startMs + r * CandleBattlesResolver.PeriodMs;
            db.WhaleOceanActivityBatch.Add(MakeBatchRow(++idCounter, 501, "PARTIUSDT", "w1", r * 6L + 1, roundStart + 40_000, 10_000m, 4_000m, mediumBuy: 1));
            db.WhaleOceanActivityBatch.Add(MakeBatchRow(++idCounter, 501, "PARTIUSDT", "w1", r * 6L + 2, roundStart + 90_000, 6_000m, 5_000m, smallBuy: 1));
            db.WhaleOceanActivityBatch.Add(MakeBatchRow(++idCounter, 501, "PARTIUSDT", "w1", r * 6L + 3, roundStart + 120_000, 3_000m, 11_000m, mediumSell: 1));
            db.WhaleOceanActivityBatch.Add(MakeBatchRow(++idCounter, 501, "WLDUSDT", "w1", r * 6L + 4, roundStart + 80_000, 12_000m, 5_000m, largeBuy: 1));
            db.WhaleOceanActivityBatch.Add(MakeBatchRow(++idCounter, 501, "WLDUSDT", "w1", r * 6L + 5, roundStart + 150_000, 5_000m, 7_000m, mediumSell: 1));
            db.WhaleOceanActivityBatch.Add(MakeBatchRow(++idCounter, 501, "WLDUSDT", "w1", r * 6L + 6, roundStart + 180_000, 2_000m, 9_000m, largeSell: 1));
        }

        // Match 502: 12/17 rounds covered (70.6%), but early third (rounds 0..4) is completely missing (rounds 5..16 covered)
        var aligned2 = SeedCompletedCandleMatch(db, 502, "SOLUSDT", "ADAUSDT", rounds: 17, durationMinutes: 85);
        var startMs2 = new DateTimeOffset(aligned2).ToUnixTimeMilliseconds();
        for (var r = 5; r < 17; r++)
        {
            var roundStart = startMs2 + r * CandleBattlesResolver.PeriodMs;
            db.WhaleOceanActivityBatch.Add(MakeBatchRow(++idCounter, 502, "SOLUSDT", "w1", r * 4L + 1, roundStart + 35_000, 11_000m, 4_000m, mediumBuy: 1));
            db.WhaleOceanActivityBatch.Add(MakeBatchRow(++idCounter, 502, "SOLUSDT", "w1", r * 4L + 2, roundStart + 110_000, 3_000m, 12_000m, mediumSell: 1));
            db.WhaleOceanActivityBatch.Add(MakeBatchRow(++idCounter, 502, "ADAUSDT", "w1", r * 4L + 3, roundStart + 70_000, 13_000m, 4_000m, largeBuy: 1));
            db.WhaleOceanActivityBatch.Add(MakeBatchRow(++idCounter, 502, "ADAUSDT", "w1", r * 4L + 4, roundStart + 190_000, 2_500m, 10_000m, largeSell: 1));
        }
        await db.SaveChangesAsync();

        var service = CreateHistoryService(db);

        var partial47274 = await service.GetHistoryAsync(501, bucketMs: 1000, ct: CancellationToken.None);
        Assert.NotNull(partial47274);
        Assert.False(partial47274.Coverage.Available);
        Assert.Equal("insufficient_coverage", partial47274.Coverage.UnavailableReason);
        Assert.Equal(4, partial47274.Coverage.CoveredRoundCount);
        Assert.Equal(17, partial47274.Coverage.ExpectedRoundCount);
        Assert.Equal(0, partial47274.Coverage.EarlyCoveredRoundCount);

        var thirdDistributionService = CreateHistoryService(db, new CandleBattleArcadeTurboOptions
        {
            MinCoveredRounds = 10,
            MinCoverageRatio = 0.65,
            RequireAllTimelineThirds = true
        });
        var missingEarlyThird = await thirdDistributionService.GetHistoryAsync(502, bucketMs: 1000, ct: CancellationToken.None);
        Assert.NotNull(missingEarlyThird);
        Assert.False(missingEarlyThird.Coverage.Available);
        Assert.Equal("insufficient_timeline_distribution", missingEarlyThird.Coverage.UnavailableReason);
        Assert.Equal(12, missingEarlyThird.Coverage.CoveredRoundCount);
        Assert.Equal(0, missingEarlyThird.Coverage.EarlyCoveredRoundCount);
        Assert.Equal(6, missingEarlyThird.Coverage.MiddleCoveredRoundCount);
        Assert.Equal(6, missingEarlyThird.Coverage.LateCoveredRoundCount);
    }

    [Fact]
    public async Task ArcadeTurboService_ExcludesPreStartPartialIntervalAndMatches17OfficialRounds()
    {
        using var db = CreateDbContext();
        // Mid-interval match like 47274: started at +7s into first 5m window, ended at +90m35s -> FirstRequiredOpen skips slot 0, yielding 17 official rounds.
        var baseUtc = new DateTime(2026, 11, 29, 13, 15, 0, DateTimeKind.Utc);
        var matchStart = baseUtc.AddSeconds(7);
        var matchEnd = baseUtc.AddMinutes(90).AddSeconds(35);
        SeedMatch(db, 601, "PARTIUSDT", "WLDUSDT", MatchStatus.Completed, scoreA: 6, scoreB: 2,
            startTimeUtc: matchStart, endTimeUtc: matchEnd, skipSnapshots: true);

        var baseMs = new DateTimeOffset(baseUtc).ToUnixTimeMilliseconds();
        // Persist 18 rows including pre-start slot 0 (which left won), plus 17 official rounds (7 left, 10 right => final 7x10, vs naive 18-round 8x10)
        for (var i = 0; i < 18; i++)
        {
            var open = baseMs + i * CandleBattlesResolver.PeriodMs;
            var leftWins = i == 0 || i % 3 == 1;
            var leftCandle = new CandleBattlesCandleDto("PARTIUSDT", open, open + CandleBattlesResolver.PeriodMs, open + CandleBattlesResolver.PeriodMs, 10m, 11m, 9m, leftWins ? 10.5m : 9.5m, 1000m, true, 50m);
            var rightCandle = new CandleBattlesCandleDto("WLDUSDT", open, open + CandleBattlesResolver.PeriodMs, open + CandleBattlesResolver.PeriodMs, 10m, 11m, 9m, !leftWins ? 10.5m : 9.5m, 1000m, true, 50m);
            db.Set<CandleBattlesRound>().Add(new CandleBattlesRound
            {
                MatchId = 601,
                OpenTimeUtc = DateTimeOffset.FromUnixTimeMilliseconds(open).UtcDateTime,
                LeftCandleJson = JsonSerializer.Serialize(leftCandle),
                RightCandleJson = JsonSerializer.Serialize(rightCandle),
                LeftStrength = 55m,
                RightStrength = 45m,
                Winner = CandleBattlesResolver.ResolveWinner(leftCandle, rightCandle, 55m, 45m),
                RuleVersion = CandleBattlesResolver.Version,
                ConfirmedAtUtc = DateTimeOffset.FromUnixTimeMilliseconds(open + CandleBattlesResolver.PeriodMs).UtcDateTime
            });
        }
        db.Set<CandleBattlesState>().Add(new CandleBattlesState
        {
            MatchId = 601,
            NextOpenUtc = baseUtc.AddMinutes(90),
            UpdatedAtUtc = DateTime.UtcNow,
            Complete = true,
            Status = "finished"
        });
        var firstRequiredMs = baseMs + CandleBattlesResolver.PeriodMs;
        SeedHealthyMoneyFlow(db, 601, "PARTIUSDT", "WLDUSDT", firstRequiredMs, rounds: 17);
        await db.SaveChangesAsync();

        var historyService = CreateHistoryService(db);
        var arcadePub = new CandleBattleArcadeTurboPublicationService(db, Options.Create(new CandleBattleArcadeTurboOptions()));
        var arcadeService = new CandleBattleArcadeTurboService(
            db,
            arcadePub,
            historyService,
            Options.Create(new CandleBattleArcadeTurboOptions()),
            Options.Create(new CandleBattleSocialOptions()),
            NullLogger<CandleBattleArcadeTurboService>.Instance);

        var detail = await arcadeService.GetByMatchIdAsync(601, "pt-BR", includeRounds: true, CancellationToken.None);
        Assert.NotNull(detail);
        Assert.Equal(17, detail.ExpectedConfrontations);
        Assert.Equal(17, detail.ConfrontationCount);
        Assert.NotNull(detail.Rounds);
        Assert.Equal(17, detail.Rounds!.Count);
        Assert.Equal(firstRequiredMs, detail.Rounds[0].Left.OpenTime);
        Assert.True(detail.Rounds.All(r => r.Left.OpenTime >= firstRequiredMs));
        Assert.Equal(detail.ScoreA, detail.Rounds.Count(r => r.Winner == "left"));
        Assert.Equal(detail.ScoreB, detail.Rounds.Count(r => r.Winner == "right"));
        Assert.Equal("WLDUSDT", detail.WinnerSymbol);
        Assert.True(detail.ArcadeTurboAvailable);
    }

    private static MoneyFlowHistoryService CreateHistoryService(EthicAIDbContext db, CandleBattleArcadeTurboOptions? opts = null)
        => new(db, Options.Create(opts ?? new CandleBattleArcadeTurboOptions()));

    private static DateTime SeedCompletedCandleMatch(
        EthicAIDbContext db,
        int matchId,
        string left,
        string right,
        int rounds = 18,
        int durationMinutes = 90,
        MatchStatus status = MatchStatus.Completed)
    {
        var now = DateTime.UtcNow.AddHours(-2);
        var aligned = new DateTime(now.Year, now.Month, now.Day, now.Hour, now.Minute / 5 * 5, 0, DateTimeKind.Utc);
        SeedMatch(db, matchId, left, right, status, scoreA: rounds - 6, scoreB: 6,
            startTimeUtc: aligned, endTimeUtc: aligned.AddMinutes(durationMinutes), skipSnapshots: true);

        var first = new DateTimeOffset(aligned).ToUnixTimeMilliseconds();
        for (var i = 0; i < rounds; i++)
        {
            var open = first + i * CandleBattlesResolver.PeriodMs;
            var leftWins = i % 2 == 0;
            var leftCandle = new CandleBattlesCandleDto(left, open, open + CandleBattlesResolver.PeriodMs, open + CandleBattlesResolver.PeriodMs, 100m, 103m, 99m, leftWins ? 102m : 99m, 1000m, true, 50m);
            var rightCandle = new CandleBattlesCandleDto(right, open, open + CandleBattlesResolver.PeriodMs, open + CandleBattlesResolver.PeriodMs, 100m, 103m, 99m, !leftWins ? 102m : 99m, 1000m, true, 50m);
            db.Set<CandleBattlesRound>().Add(new CandleBattlesRound
            {
                MatchId = matchId,
                OpenTimeUtc = DateTimeOffset.FromUnixTimeMilliseconds(open).UtcDateTime,
                LeftCandleJson = JsonSerializer.Serialize(leftCandle),
                RightCandleJson = JsonSerializer.Serialize(rightCandle),
                LeftStrength = 55m,
                RightStrength = 45m,
                Winner = CandleBattlesResolver.ResolveWinner(leftCandle, rightCandle, 55m, 45m),
                RuleVersion = CandleBattlesResolver.Version,
                ConfirmedAtUtc = DateTimeOffset.FromUnixTimeMilliseconds(open + CandleBattlesResolver.PeriodMs).UtcDateTime
            });
        }

        db.Set<CandleBattlesState>().Add(new CandleBattlesState
        {
            MatchId = matchId,
            NextOpenUtc = aligned.AddMinutes(rounds * 5),
            UpdatedAtUtc = DateTime.UtcNow,
            Complete = status == MatchStatus.Completed,
            Status = status == MatchStatus.Completed ? "finished" : "live"
        });
        db.SaveChanges();
        return aligned;
    }

    private static void SeedHealthyMoneyFlow(EthicAIDbContext db, int matchId, string left, string right, long startMs, int rounds)
    {
        long idCounter = matchId * 1000L;
        for (var r = 0; r < rounds; r++)
        {
            var roundStart = startMs + r * CandleBattlesResolver.PeriodMs;
            db.WhaleOceanActivityBatch.Add(MakeBatchRow(++idCounter, matchId, left, "w1", r * 4L + 1, roundStart + 45_000, 12_000m, 4_000m, mediumBuy: 1));
            db.WhaleOceanActivityBatch.Add(MakeBatchRow(++idCounter, matchId, left, "w1", r * 4L + 2, roundStart + 145_000, 3_000m, 14_000m, largeSell: 1));
            db.WhaleOceanActivityBatch.Add(MakeBatchRow(++idCounter, matchId, right, "w1", r * 4L + 3, roundStart + 85_000, 15_000m, 5_000m, largeBuy: 1));
            db.WhaleOceanActivityBatch.Add(MakeBatchRow(++idCounter, matchId, right, "w1", r * 4L + 4, roundStart + 215_000, 2_500m, 11_000m, mediumSell: 1));
        }
    }

    private static WhaleOceanActivityBatch MakeBatchRow(
        long id,
        int matchId,
        string symbol,
        string sourceId,
        long sequence,
        long eventMs,
        decimal buyQuote,
        decimal sellQuote,
        int smallBuy = 0,
        int mediumBuy = 0,
        int largeBuy = 0,
        int mediumSell = 0,
        int largeSell = 0,
        int sharkSell = 0)
    {
        var ev = DateTimeOffset.FromUnixTimeMilliseconds(eventMs);
        return new WhaleOceanActivityBatch
        {
            WhaleOceanActivityBatchId = id,
            MatchId = matchId,
            Symbol = symbol,
            SourceId = sourceId,
            Sequence = sequence,
            WindowStartUtc = ev.AddMilliseconds(-250),
            WindowEndUtc = ev,
            EventTimeUtc = ev,
            TradeCount = 12,
            TakerBuyQuote = buyQuote,
            TakerSellQuote = sellQuote,
            NetQuote = buyQuote - sellQuote,
            TotalBaseQuantity = 100m,
            TakerBuyBaseQuantity = 50m,
            TakerSellBaseQuantity = 50m,
            FirstPrice = 100m,
            LastPrice = 101m,
            HighPrice = 102m,
            LowPrice = 99m,
            SmallBuy = smallBuy,
            MediumBuy = mediumBuy,
            LargeBuy = largeBuy,
            MediumSell = mediumSell,
            LargeSell = largeSell,
            SharkSell = sharkSell
        };
    }

    private sealed class TestDbContextFactory(DbContextOptions<EthicAIDbContext> options) : IDbContextFactory<EthicAIDbContext>
    {
        public EthicAIDbContext CreateDbContext() => new(options);
    }
}
