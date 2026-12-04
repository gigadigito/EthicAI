using BLL.ArenaPressure;
using CriptoVersus.Web.Services;
using DTOs;
using Xunit;

namespace EthicAI.test;

public sealed class ArenaPressureCalculationParityTests
{
    [Theory]
    [InlineData(0, 0, null, null, null, null, null, null)]
    [InlineData(1, 0, 0.8, 0.3, null, null, null, null)]
    [InlineData(0, 0, 0.1, 0.1, 0, null, "ETHUSDT", null)]
    [InlineData(8, 0, 5.1, -4d, 90, "ETHUSDT", "BTCUSDT", "ETHUSDT surge")]
    [InlineData(0, 8, -6.5, 4.6, 10, null, null, "BTCUSDT surge")]
    [InlineData(0, 0, 0.625, 0d, 100, null, "ETHUSDT", "btcUSDT and ETHUSDT")]
    public void OriginalGaugeAndSharedCalculationAgree(int scoreA, int scoreB, double? a, double? b,
        int? hotScore, string? hotLeader, string? pressureSymbol, string? label)
    {
        const string teamA = "BTCUSDT";
        const string teamB = "ETHUSDT";
        var variationA = (decimal?)a;
        var variationB = (decimal?)b;
        var hot = hotScore is null ? null : new TvHotMatchDto
        {
            LeftSymbol = teamA, RightSymbol = teamB, LeftScore = scoreA, RightScore = scoreB,
            LeftChangePercent = variationA, RightChangePercent = variationB, HotScore = hotScore.Value,
            LeaderSymbol = hotLeader ?? "", MomentumLabel = label ?? "", PressureSymbol = pressureSymbol ?? ""
        };
        var match = new MatchDto { TeamA = teamA, TeamB = teamB, ScoreA = scoreA, ScoreB = scoreB, PctA = variationA, PctB = variationB };

        // Oracle from the pre-extraction Web implementation.
        var leader = !string.IsNullOrWhiteSpace(hotLeader) ? hotLeader : scoreA != scoreB
            ? scoreA > scoreB ? teamA : teamB : (variationA ?? 0m) >= (variationB ?? 0m) ? teamA : teamB;
        var owner = label?.Contains(teamA, StringComparison.OrdinalIgnoreCase) == true ? teamA
            : label?.Contains(teamB, StringComparison.OrdinalIgnoreCase) == true ? teamB : pressureSymbol ?? leader;
        var delta = (variationA ?? 0m) - (variationB ?? 0m);
        var competitiveness = hotScore is > 0 ? hotScore.Value
            : Math.Clamp(92 - Math.Abs(scoreA - scoreB) * 14 - (int)(Math.Abs(delta) * 8m), 38, 96);
        var heat = hotScore ?? competitiveness;
        var raw = 50d + (scoreA - scoreB) * 4.4d + (double)delta * 3.2d + (owner == teamA ? 4d : -4d)
            + ((heat - 50d) / 50d) * 2d + ((competitiveness - 50d) / 50d) * -1.5d;
        var left = (int)Math.Round(Math.Clamp(raw, 35d, 65d), MidpointRounding.AwayFromZero);
        var shared = ArenaPressureCalculation.BuildInputs(teamA, teamB, scoreA, scoreB, variationA, variationB, hot);
        Assert.Equal((left, 100 - left), ArenaPressureSource.GetPair(match, hot));
        Assert.Equal(left, shared.PossessionA);
        Assert.Equal(owner, shared.MomentumOwner);
        Assert.Equal(competitiveness, shared.Competitiveness);
        Assert.Equal(heat, shared.EffectiveHotScore);
    }

    [Theory]
    [InlineData(0, 0, 50, 50)]
    [InlineData(-3, 120, 0, 100)]
    [InlineData(1, 7, 13, 87)]
    public void SharedNormalizationPreservesClampingAndMidpointRounding(int a, int b, int left, int right)
    {
        Assert.Equal((left, right), ArenaPressureSource.NormalizePair(a, b));
        Assert.Equal((left, right), ArenaPressureCalculation.NormalizePair(a, b));
    }

    [Fact]
    public void WebStillPrefersHotScoreAndVariationOverMatchValues()
    {
        var match = new MatchDto { TeamA = "BTCUSDT", TeamB = "ETHUSDT", ScoreA = 8, PctA = 2m, PctB = -2m };
        var hot = new TvHotMatchDto
        {
            LeftSymbol = match.TeamA, RightSymbol = match.TeamB,
            LeftScore = 0, RightScore = 8, LeftChangePercent = -2m, RightChangePercent = 2m,
            HotScore = 75, LeaderSymbol = match.TeamB
        };
        Assert.Equal((65, 35), ArenaPressureSource.GetPair(match, null));
        Assert.Equal((35, 65), ArenaPressureSource.GetPair(match, hot));
    }
}
