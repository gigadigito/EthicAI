using DTOs;

namespace CriptoVersus.Web.Services;

public static class MatchDetailStatus
{
    public static bool NeedsRefresh(MatchDto? match)
        => HasStatus(match, "Ongoing") || HasStatus(match, "Pending");

    public static bool IsOfficiallyClosed(MatchDto? match)
        => HasStatus(match, "Completed") || HasStatus(match, "Cancelled") || HasStatus(match, "Canceled");

    private static bool HasStatus(MatchDto? match, string status)
        => string.Equals(match?.Status?.Trim(), status, StringComparison.OrdinalIgnoreCase);
}
