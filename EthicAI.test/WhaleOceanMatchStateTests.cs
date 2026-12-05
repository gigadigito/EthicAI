using DTOs;
using CriptoVersus.Web.Services;

namespace EthicAI.test;

public sealed class WhaleOceanMatchStateTests
{
    [Fact]
    public void Completed_match_is_finalized_even_when_end_time_is_missing()
    {
        var match = new MatchDto { Status = "Completed", IsFinished = false };

        Assert.True(WhaleOceanMatchState.IsFinished(match));
    }

    [Fact]
    public void Official_end_time_is_enough_to_mark_match_finalized()
    {
        var match = new MatchDto
        {
            Status = "Ongoing",
            EndTime = new DateTime(2026, 11, 12, 17, 30, 0, DateTimeKind.Unspecified)
        };

        Assert.True(WhaleOceanMatchState.IsFinished(match));
    }

    [Fact]
    public void Missing_end_time_does_not_create_a_display_value()
    {
        var match = new MatchDto { Status = "Completed", EndTime = null };

        Assert.True(WhaleOceanMatchState.IsFinished(match));
        Assert.Null(match.EndTime);
    }

    [Fact]
    public void End_time_is_formatted_as_utc_without_using_local_time()
    {
        var endTime = new DateTime(2026, 11, 12, 17, 30, 0, DateTimeKind.Local);

        Assert.Equal("12/11/2026", WhaleOceanMatchState.FormatEndDateUtc(endTime, "pt-BR"));
        Assert.Equal("17:30:00", WhaleOceanMatchState.FormatEndClockUtc(endTime));
    }

    [Theory]
    [InlineData("Completed")]
    [InlineData("Finished")]
    [InlineData("Finalized")]
    [InlineData("Cancelled")]
    public void Final_status_values_are_normalized_without_flow_data(string rawStatus)
    {
        var match = new MatchDto { Status = rawStatus, EndTime = null };

        Assert.Equal(WhaleOceanMatchState.OfficialStatus.Finalized, WhaleOceanMatchState.NormalizeStatus(match));
        Assert.Equal("FINALIZED", WhaleOceanMatchState.OfficialStatusCode(match));
    }

    [Fact]
    public void Missing_match_lookup_is_unavailable_instead_of_flow_pending()
    {
        Assert.Equal(WhaleOceanMatchState.OfficialStatus.Unavailable, WhaleOceanMatchState.NormalizeStatus(null));
        Assert.Equal("UNAVAILABLE", WhaleOceanMatchState.OfficialStatusCode(null, requestFailed: true));
    }

    [Fact]
    public void Whale_ocean_uses_final_scoreboard_when_official_winner_is_missing()
    {
        var match = new MatchDto
        {
            TeamA = "DODOUSDT",
            TeamB = "SUIUSDT",
            Status = "Completed",
            IsFinished = true
        };
        var scoreboard = new WhaleOceanScoreboardDto
        {
            TeamA = new() { MatchTotal = new() { Buy = new() { Small = 10 } } },
            TeamB = new() { MatchTotal = new() { Buy = new() { Small = 11 } } }
        };

        Assert.Equal("SUIUSDT", WhaleOceanMatchState.ResolveWhaleOceanWinnerSymbol(match, scoreboard));
    }

    [Fact]
    public void Whale_ocean_reports_no_winner_for_a_final_score_tie()
    {
        var match = new MatchDto { TeamA = "DODOUSDT", TeamB = "SUIUSDT", Status = "Completed" };
        var scoreboard = new WhaleOceanScoreboardDto
        {
            TeamA = new() { MatchTotal = new() { Buy = new() { Small = 10 } } },
            TeamB = new() { MatchTotal = new() { Buy = new() { Small = 10 } } }
        };

        Assert.Null(WhaleOceanMatchState.ResolveWhaleOceanWinnerSymbol(match, scoreboard));
        Assert.Equal(WhaleOceanMatchState.FinalResultKind.DrawConfirmed,
            WhaleOceanMatchState.ResolveFinalResult(match, scoreboard).Kind);
    }

    [Fact]
    public void Sanitized_match_47730_resolves_finished_with_confirmed_winner()
    {
        var match = new MatchDto
        {
            MatchId = 47730,
            TeamA = "MARSCOINUSDT",
            TeamB = "BARDUSDT",
            ScoreA = 7,
            ScoreB = 4,
            Status = "Completed",
            StartTime = new DateTime(2026, 12, 2, 19, 34, 52, DateTimeKind.Utc).AddTicks(1133720),
            EndTime = new DateTime(2026, 12, 2, 21, 4, 58, DateTimeKind.Utc).AddTicks(3356910),
            IsFinished = true,
            WinnerTeamId = 4320,
            WinnerTeamSymbol = "MARSCOINUSDT",
            EndReasonCode = "TIME_LIMIT",
            EndReasonDetail = "Reached 90min time limit"
        };
        var scoreboard = new WhaleOceanScoreboardDto
        {
            MatchId = 47730,
            IsFinalized = true,
            TeamA = new()
            {
                Symbol = "MARSCOINUSDT",
                MatchTotal = new()
                {
                    Buy = new() { Small = 3854, Medium = 178, Large = 3 },
                    Sell = new() { Small = 2795, Medium = 174, Large = 2 }
                }
            },
            TeamB = new()
            {
                Symbol = "BARDUSDT",
                MatchTotal = new()
                {
                    Buy = new() { Small = 114, Medium = 8 },
                    Sell = new() { Small = 122, Medium = 1 }
                }
            }
        };

        Assert.True(WhaleOceanMatchState.IsFinished(match));
        Assert.Equal("FINALIZED", WhaleOceanMatchState.OfficialStatusCode(match));
        var finalResult = WhaleOceanMatchState.ResolveFinalResult(match, scoreboard);
        Assert.Equal(WhaleOceanMatchState.FinalResultKind.WinnerConfirmed, finalResult.Kind);
        Assert.Equal("MARSCOINUSDT", finalResult.WinnerSymbol);
    }

    [Fact]
    public void Completed_match_without_winner_and_without_scoreboard_returns_insufficient_data_not_draw()
    {
        var match = new MatchDto
        {
            TeamA = "MARSCOINUSDT",
            TeamB = "BARDUSDT",
            ScoreA = 7,
            ScoreB = 4,
            Status = "Completed",
            IsFinished = true,
            EndTime = new DateTime(2026, 12, 2, 21, 4, 58, DateTimeKind.Utc),
            WinnerTeamSymbol = null
        };

        var result = WhaleOceanMatchState.ResolveFinalResult(match, scoreboard: null);

        Assert.True(WhaleOceanMatchState.IsFinished(match));
        Assert.Equal(WhaleOceanMatchState.FinalResultKind.InsufficientData, result.Kind);
        Assert.Null(result.WinnerSymbol);
        Assert.Null(WhaleOceanMatchState.ResolveWhaleOceanWinnerSymbol(match, scoreboard: null));
    }

    [Fact]
    public void Completed_match_with_empty_scoreboard_returns_insufficient_data_not_draw()
    {
        var match = new MatchDto
        {
            TeamA = "MARSCOINUSDT",
            TeamB = "BARDUSDT",
            Status = "Completed",
            IsFinished = true,
            WinnerTeamSymbol = null
        };
        var emptyScoreboard = new WhaleOceanScoreboardDto
        {
            TeamA = new() { Symbol = "MARSCOINUSDT" },
            TeamB = new() { Symbol = "BARDUSDT" }
        };

        var result = WhaleOceanMatchState.ResolveFinalResult(match, emptyScoreboard);
        Assert.Equal(WhaleOceanMatchState.FinalResultKind.InsufficientData, result.Kind);
        Assert.Null(result.WinnerSymbol);
    }

    [Fact]
    public void Cancelled_match_returns_cancelled_and_never_announces_winner_or_draw()
    {
        var match = new MatchDto
        {
            TeamA = "MARSCOINUSDT",
            TeamB = "BARDUSDT",
            Status = "Cancelled",
            IsFinished = true,
            WinnerTeamSymbol = "MARSCOINUSDT"
        };
        var scoreboard = new WhaleOceanScoreboardDto
        {
            IsFinalized = true,
            TeamA = new() { MatchTotal = new() { Buy = new() { Small = 100 } } },
            TeamB = new() { MatchTotal = new() { Buy = new() { Small = 100 } } }
        };

        var result = WhaleOceanMatchState.ResolveFinalResult(match, scoreboard);
        Assert.True(WhaleOceanMatchState.IsFinished(match));
        Assert.True(WhaleOceanMatchState.IsCancelled(match));
        Assert.Equal(WhaleOceanMatchState.FinalResultKind.Cancelled, result.Kind);
        Assert.Null(result.WinnerSymbol);
        Assert.Null(WhaleOceanMatchState.ResolveWhaleOceanWinnerSymbol(match, scoreboard));
    }

    [Fact]
    public void Ongoing_match_returns_not_finished()
    {
        var match = new MatchDto { TeamA = "MARSCOINUSDT", TeamB = "BARDUSDT", Status = "Ongoing", IsFinished = false };

        var result = WhaleOceanMatchState.ResolveFinalResult(match, scoreboard: null);
        Assert.False(WhaleOceanMatchState.IsFinished(match));
        Assert.Equal(WhaleOceanMatchState.FinalResultKind.NotFinished, result.Kind);
    }
}
