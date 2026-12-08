using DTOs;

namespace CriptoVersus.Web.Services;

public enum ArenaPressurePresentationMode
{
    Waiting,
    Live,
    Processing,
    Replay,
    FinalState,
    Cancelled
}

/// <summary>
/// Projects the official match lifecycle for the Arena Pressure presentation.
/// The Worker owns completion; this class only reads persisted status, winner and
/// timestamps. Gauge pressure never decides the winner.
/// </summary>
public static class ArenaPressureLifecycle
{
    public static ArenaPressurePresentationMode ResolvePresentationMode(
        MatchDto? match,
        DateTimeOffset nowUtc,
        bool hasValidHistory)
    {
        var lifecycle = match is null ? "pending" : State(match, nowUtc);
        return lifecycle switch
        {
            "live" => ArenaPressurePresentationMode.Live,
            "processing" => ArenaPressurePresentationMode.Processing,
            "cancelled" => ArenaPressurePresentationMode.Cancelled,
            "finished" => hasValidHistory
                ? ArenaPressurePresentationMode.Replay
                : ArenaPressurePresentationMode.FinalState,
            _ => ArenaPressurePresentationMode.Waiting
        };
    }

    public static bool IsReplayEligible(MatchDto? match, DateTimeOffset nowUtc)
        => match is not null && State(match, nowUtc) == "finished";

    public static bool CanUseReplay(MatchDto? match, DateTimeOffset nowUtc, bool hasValidHistory)
        => ResolvePresentationMode(match, nowUtc, hasValidHistory) == ArenaPressurePresentationMode.Replay;

    public static bool ShowReplayControls(
        MatchDto? match,
        DateTimeOffset nowUtc,
        bool hasValidHistory,
        bool videoCapture,
        bool previewMode)
        => !videoCapture && !previewMode && CanUseReplay(match, nowUtc, hasValidHistory);
    public static string State(MatchDto match, DateTimeOffset nowUtc)
    {
        var status = match.Status?.Trim() ?? string.Empty;

        if (status.Equals("Cancelled", StringComparison.OrdinalIgnoreCase)) return "cancelled";
        if (status.Equals("Completed", StringComparison.OrdinalIgnoreCase))
            return match.EndTime.HasValue ? "finished" : "processing";
        if (status.Equals("Pending", StringComparison.OrdinalIgnoreCase)) return "pending";

        // An end timestamp without a terminal status is awaiting official confirmation.
        if (match.EndTime.HasValue) return "processing";

        if (status.Equals("Ongoing", StringComparison.OrdinalIgnoreCase))
        {
            if (match.ScheduledEndTimeUtc is { } end && Utc(end) <= nowUtc) return "processing";
            return "live";
        }

        // Unknown or missing status must never claim a live or finished match.
        return "pending";
    }

    public static string Result(MatchDto match)
    {
        // Never invent an outcome before the match is officially completed.
        if (match.Status is null || !match.Status.Equals("Completed", StringComparison.OrdinalIgnoreCase))
            return "resultPending";
        if (match.WinnerTeamId == match.TeamAId && match.TeamAId != 0) return "leftVictory";
        if (match.WinnerTeamId == match.TeamBId && match.TeamBId != 0) return "rightVictory";
        return match.WinnerTeamId is null && match.ScoreA == match.ScoreB ? "draw" : "resultPending";
    }

    public static string FormatDisplaySymbol(string? symbol)
    {
        if (string.IsNullOrWhiteSpace(symbol)) return "--";
        var trimmed = symbol.Trim().ToUpperInvariant();
        if (trimmed.Length == 0) return "--";

        var slashIndex = trimmed.IndexOf('/');
        var rawBase = slashIndex >= 0
            ? trimmed[..slashIndex].Trim()
            : trimmed.EndsWith("USDT", StringComparison.OrdinalIgnoreCase)
                ? trimmed[..^4].Trim()
                : trimmed;

        return string.IsNullOrEmpty(rawBase) ? "--" : rawBase;
    }

    public static string FormatResultText(
        string resultKey,
        string? winnerTemplate,
        string? leftSymbol,
        string? rightSymbol,
        Func<string, string> translate)
    {
        ArgumentNullException.ThrowIfNull(translate);

        if (!string.Equals(resultKey, "leftVictory", StringComparison.Ordinal)
            && !string.Equals(resultKey, "rightVictory", StringComparison.Ordinal))
        {
            return translate(resultKey);
        }

        var winningSideSymbol = string.Equals(resultKey, "leftVictory", StringComparison.Ordinal)
            ? leftSymbol
            : rightSymbol;
        var winner = FormatDisplaySymbol(winningSideSymbol);
        if (string.Equals(winner, "--", StringComparison.Ordinal))
            return translate("finished");

        var pattern = !string.IsNullOrWhiteSpace(winnerTemplate) && winnerTemplate.Contains("{symbol}", StringComparison.Ordinal)
            ? winnerTemplate
            : "{symbol} WIN";
        return pattern.Replace("{symbol}", winner, StringComparison.Ordinal);
    }

    public static DateTimeOffset Utc(DateTime value) => new(DateTime.SpecifyKind(value, DateTimeKind.Utc));

    public static string Clock(DateTime? targetUtc, DateTimeOffset nowUtc)
    {
        if (targetUtc is null) return string.Empty;
        var seconds = Math.Max(0, (int)Math.Ceiling((Utc(targetUtc.Value) - nowUtc).TotalSeconds));
        return $"{seconds / 60:00}:{seconds % 60:00}";
    }
}
