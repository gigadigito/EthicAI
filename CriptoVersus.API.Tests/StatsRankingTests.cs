using CriptoVersus.API.Controllers;
using DAL.NftFutebol;
using DTOs;
using EthicAI.EntityModel;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.Logging.Abstractions;

namespace CriptoVersus.API.Tests;

public sealed class StatsRankingTests
{
    [Theory]
    [InlineData("ALFAUSDT", 6, 2, 2, 0, 0, "W2", "L2", "Dominant")]
    [InlineData("1000PEPEUSDT", 2, 6, 0, 2, 0, "L2", "W2", "Struggling")]
    [InlineData("黒猫USDT", 5, 5, 0, 0, 2, "D2", "D2", "Aggressive")]
    public async Task RankingAndDetailsAgreeForUniformResults(
        string symbol, int score, int opponentScore, int wins, int losses, int draws,
        string streak, string opponentStreak, string momentum)
    {
        await using var db = CreateDb();
        AddTeam(db, 1, symbol);
        AddTeam(db, 2, "RIVALUSDT");
        AddMatch(db, 1, 2, score, opponentScore, day: 1);
        AddMatch(db, 2, 1, opponentScore, score, day: 2);
        await db.SaveChangesAsync();

        var controller = CreateController(db);
        var ranking = Ok(await controller.GetTeams());
        var team = Assert.Single(ranking.Items, item => item.Symbol == symbol);
        Assert.Equal(2, team.Matches);
        Assert.Equal(wins, team.Wins);
        Assert.Equal(losses, team.Losses);
        Assert.Equal(draws, team.Draws);
        Assert.Equal(streak, team.CurrentStreak);
        Assert.Equal(opponentStreak, Assert.Single(ranking.Items, item => item.TeamId == 2).CurrentStreak);
        Assert.Equal(wins * 50m, team.WinRate);
        Assert.Equal(score * 2, team.TotalScore);
        Assert.Equal((decimal)score, team.AverageScore);
        Assert.Equal(momentum, team.Momentum);

        foreach (var item in ranking.Items)
        {
            Assert.Equal(item.Matches, item.Wins + item.Losses + item.Draws);
            var detail = Ok(await controller.GetTeamDetail(item.DisplaySymbol, default));
            Assert.Equal((item.Matches, item.Wins, item.Losses, item.Draws, item.CurrentStreak),
                (detail.Matches, detail.Wins, detail.Losses, detail.Draws, detail.CurrentStreak));
        }
    }

    [Fact]
    public async Task RankingStopsStreakAtFirstDifferentCompletedResultInReverseChronologicalOrder()
    {
        await using var db = CreateDb();
        AddTeam(db, 1, "猫USDT");
        AddTeam(db, 2, "1000PEPEUSDT");
        AddMatch(db, 1, 2, 4, 4, day: 5, winner: 1);
        AddMatch(db, 1, 2, 5, 1, day: 1);
        AddMatch(db, 2, 1, 9, 1, day: 4, winner: 1, hasEndTime: false);
        AddMatch(db, 1, 2, 3, 3, day: 3);
        AddMatch(db, 2, 1, 2, 0, day: 2);
        AddMatch(db, 1, 2, 0, 99, day: 6, status: MatchStatus.Cancelled);
        AddMatch(db, 2, 1, 99, 0, day: 7, status: MatchStatus.Ongoing);
        await db.SaveChangesAsync();

        var controller = CreateController(db);
        var ranking = Ok(await controller.GetTeams());
        Assert.Collection(ranking.Items,
            team =>
            {
                Assert.Equal("猫USDT", team.Symbol);
                Assert.Equal((1, 5, 3, 1, 1, "W2"), (team.Rank, team.Matches, team.Wins, team.Losses, team.Draws, team.CurrentStreak));
                Assert.Equal(60m, team.WinRate);
                Assert.Equal(13, team.TotalScore);
                Assert.Equal(2.6m, team.AverageScore);
            },
            team =>
            {
                Assert.Equal("1000PEPEUSDT", team.Symbol);
                Assert.Equal((2, 5, 1, 3, 1, "L2"), (team.Rank, team.Matches, team.Wins, team.Losses, team.Draws, team.CurrentStreak));
                Assert.Equal(20m, team.WinRate);
                Assert.Equal(19, team.TotalScore);
                Assert.Equal(3.8m, team.AverageScore);
            });

        foreach (var item in ranking.Items)
        {
            Assert.Equal(item.Matches, item.Wins + item.Losses + item.Draws);
            var detail = Ok(await controller.GetTeamDetail(item.DisplaySymbol, default));
            Assert.Equal((item.Draws, item.CurrentStreak), (detail.Draws, detail.CurrentStreak));
        }
    }

    [Fact]
    public async Task RankingPreservesScoreBasedOrderPaginationAndSearch()
    {
        await using var db = CreateDb();
        AddTeam(db, 1, "1000PEPEUSDT");
        for (var id = 2; id <= 12; id++)
        {
            AddTeam(db, id, $"ASSET{id:D2}USDT");
            AddMatch(db, 1, id, id, id, day: id);
        }
        await db.SaveChangesAsync();

        var controller = CreateController(db);
        var first = Ok(await controller.GetTeams(pageSize: 10));
        Assert.Equal((1, 10, 12, 2), (first.Page, first.PageSize, first.TotalItems, first.TotalPages));
        Assert.Equal(Enumerable.Range(1, 10), first.Items.Select(team => team.Rank));
        Assert.Equal(new[] { 1 }.Concat(Enumerable.Range(4, 9).Reverse()), first.Items.Select(team => team.TeamId));
        Assert.Equal((11, "D11"), (first.Items[0].Draws, first.Items[0].CurrentStreak));

        var second = Ok(await controller.GetTeams(page: 2, pageSize: 10));
        Assert.Equal(new[] { (3, 11), (2, 12) }, second.Items.Select(team => (team.TeamId, team.Rank)));

        var ascending = Ok(await controller.GetTeams(sort: "totalscore:asc"));
        Assert.Equal(Enumerable.Range(2, 11).Append(1), ascending.Items.Select(team => team.TeamId));

        var filtered = Ok(await controller.GetTeams(search: " 1000pepe "));
        var team = Assert.Single(filtered.Items);
        Assert.Equal((1, 1, 11, "D11"), (filtered.TotalItems, team.Rank, team.Draws, team.CurrentStreak));
    }

    private static EthicAIDbContext CreateDb() => new(
        new DbContextOptionsBuilder<EthicAIDbContext>()
            .UseInMemoryDatabase(Guid.NewGuid().ToString())
            .Options);

    private static StatsController CreateController(EthicAIDbContext db)
        => new(db, new ConfigurationBuilder().Build(), NullLogger<StatsController>.Instance);

    private static T Ok<T>(ActionResult<T> response)
        => Assert.IsType<T>(Assert.IsType<OkObjectResult>(response.Result).Value);

    private static void AddTeam(EthicAIDbContext db, int id, string symbol)
        => db.Team.Add(new Team
        {
            TeamId = id,
            Currency = new Currency { CurrencyId = id, Symbol = symbol, Name = symbol }
        });

    private static void AddMatch(
        EthicAIDbContext db, int teamA, int teamB, int scoreA, int scoreB, int day,
        int? winner = null, MatchStatus status = MatchStatus.Completed, bool hasEndTime = true)
    {
        var matchTime = new DateTime(2024, 1, day, 0, 0, 0, DateTimeKind.Utc);
        db.Set<Match>().Add(new Match
        {
            TeamAId = teamA,
            TeamBId = teamB,
            ScoreA = scoreA,
            ScoreB = scoreB,
            WinnerTeamId = winner,
            StartTime = hasEndTime ? matchTime.AddDays(-10) : matchTime,
            EndTime = hasEndTime ? matchTime : null,
            Status = status
        });
    }
}
