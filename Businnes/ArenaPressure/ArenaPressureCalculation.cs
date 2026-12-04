using DTOs;

namespace BLL.ArenaPressure;

public static class ArenaPressureCalculation
{
    public static ArenaPressureInputs BuildInputs(
        string teamA,
        string teamB,
        int scoreA,
        int scoreB,
        decimal? variationA,
        decimal? variationB,
        TvHotMatchDto? hotMatch)
    {
        var leader = ResolveLeader(teamA, teamB, scoreA, scoreB, variationA, variationB, hotMatch?.LeaderSymbol);
        var competitiveness = CalculateCompetitiveness(scoreA, scoreB, variationA, variationB, hotMatch?.HotScore);
        var momentumOwner = ResolveMomentumOwner(teamA, teamB, hotMatch?.MomentumLabel, hotMatch?.PressureSymbol, leader);
        var effectiveHotScore = hotMatch?.HotScore ?? competitiveness;
        var possessionA = CalculatePossession(scoreA, scoreB, variationA, variationB, teamA, momentumOwner, effectiveHotScore, competitiveness);

        return new ArenaPressureInputs(
            teamA,
            teamB,
            scoreA,
            scoreB,
            variationA,
            variationB,
            leader,
            momentumOwner,
            competitiveness,
            effectiveHotScore,
            possessionA,
            100 - possessionA);
    }

    public static int CalculatePossession(
        int scoreA,
        int scoreB,
        decimal? variationA,
        decimal? variationB,
        string teamA,
        string momentumOwner,
        int hotScore,
        int competitiveness)
    {
        var scoreDelta = scoreA - scoreB;
        var variationDelta = (double)((variationA ?? 0m) - (variationB ?? 0m));
        var momentumBoost = string.Equals(momentumOwner, teamA, StringComparison.OrdinalIgnoreCase) ? 4d : -4d;
        var heatBias = ((hotScore - 50d) / 50d) * 2d;
        var competitivenessBias = ((competitiveness - 50d) / 50d) * -1.5d;
        var raw = 50d + (scoreDelta * 4.4d) + (variationDelta * 3.2d) + momentumBoost + heatBias + competitivenessBias;

        return (int)Math.Round(Math.Clamp(raw, 35d, 65d), MidpointRounding.AwayFromZero);
    }

    public static string ResolveLeader(
        string teamA,
        string teamB,
        int scoreA,
        int scoreB,
        decimal? variationA,
        decimal? variationB,
        string? hotLeader)
    {
        if (!string.IsNullOrWhiteSpace(hotLeader))
            return hotLeader;

        if (scoreA != scoreB)
            return scoreA > scoreB ? teamA : teamB;

        return (variationA ?? 0m) >= (variationB ?? 0m) ? teamA : teamB;
    }

    public static string ResolveMomentumOwner(
        string teamA,
        string teamB,
        string? momentumLabel,
        string? pressureSymbol,
        string leader)
    {
        if (!string.IsNullOrWhiteSpace(momentumLabel))
        {
            if (momentumLabel.Contains(teamA, StringComparison.OrdinalIgnoreCase))
                return teamA;

            if (momentumLabel.Contains(teamB, StringComparison.OrdinalIgnoreCase))
                return teamB;
        }

        if (!string.IsNullOrWhiteSpace(pressureSymbol))
            return pressureSymbol;

        return leader;
    }

    public static int CalculateCompetitiveness(
        int scoreA,
        int scoreB,
        decimal? variationA,
        decimal? variationB,
        int? hotScore)
    {
        if (hotScore.HasValue && hotScore.Value > 0)
            return hotScore.Value;

        var scoreGap = Math.Abs(scoreA - scoreB);
        var variationGap = Math.Abs((variationA ?? 0m) - (variationB ?? 0m));

        return Math.Clamp(92 - (scoreGap * 14) - (int)(variationGap * 8m), 38, 96);
    }

    public static (int Left, int Right) NormalizePair(int possessionA, int possessionB)
    {
        var left = Math.Clamp(possessionA, 0, 100);
        var right = Math.Clamp(possessionB, 0, 100);
        var total = left + right;
        if (total <= 0)
            return (50, 50);

        var normalizedLeft = (int)Math.Round((left / (double)total) * 100d, MidpointRounding.AwayFromZero);
        normalizedLeft = Math.Clamp(normalizedLeft, 0, 100);
        return (normalizedLeft, 100 - normalizedLeft);
    }
}

public sealed record ArenaPressureInputs(
    string TeamA, string TeamB, int ScoreA, int ScoreB, decimal? VariationA, decimal? VariationB,
    string Leader, string MomentumOwner, int Competitiveness, int EffectiveHotScore, int PossessionA, int PossessionB);
