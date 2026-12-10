using DTOs;

namespace CriptoVersus.Web.Services;

/// <summary>
/// Pure, deterministic analytics for the Arena Pressure Web dashboard.
/// </summary>
public static class ArenaPressureDashboardAnalytics
{
    private enum LeaderSide
    {
        None = 0,
        Left = 1,
        Right = 2
    }

    /// <summary>
    /// Computes time-of-dominance percentages across observed pressure samples using
    /// zero-order hold (left-endpoint step integration) between consecutive timestamps:
    /// between observations (t_i, L_i) and (t_{i+1}, L_{i+1}) with dt = t_{i+1} - t_i &gt; 0,
    /// the pressure at t_i holds across [t_i, t_{i+1}). Periods outside [t_0, t_{n-1}] are
    /// never extrapolated.
    /// </summary>
    public static ArenaPressureDominanceStats ComputeDominance(IReadOnlyList<ArenaPressureObservedSample>? samples)
    {
        if (samples is null || samples.Count < 2)
        {
            return new ArenaPressureDominanceStats(
                IsAvailable: false,
                LeftPercent: 0,
                BalancedPercent: 0,
                RightPercent: 0,
                LeftSeconds: 0d,
                BalancedSeconds: 0d,
                RightSeconds: 0d,
                CoveredSeconds: 0d);
        }

        var ordered = samples
            .Where(s => double.IsFinite(s.SecondsFromStart))
            .OrderBy(s => s.SecondsFromStart)
            .ToList();

        if (ordered.Count < 2)
        {
            return new ArenaPressureDominanceStats(
                IsAvailable: false,
                LeftPercent: 0,
                BalancedPercent: 0,
                RightPercent: 0,
                LeftSeconds: 0d,
                BalancedSeconds: 0d,
                RightSeconds: 0d,
                CoveredSeconds: 0d);
        }

        double leftSeconds = 0d;
        double balancedSeconds = 0d;
        double rightSeconds = 0d;

        for (var i = 0; i < ordered.Count - 1; i++)
        {
            var current = ordered[i];
            var next = ordered[i + 1];
            var dt = next.SecondsFromStart - current.SecondsFromStart;
            if (dt <= 0d || !double.IsFinite(dt))
                continue;

            var left = Math.Clamp(current.LeftPercent, 0, 100);
            if (left > 50)
                leftSeconds += dt;
            else if (left < 50)
                rightSeconds += dt;
            else
                balancedSeconds += dt;
        }

        var totalSeconds = leftSeconds + balancedSeconds + rightSeconds;
        if (totalSeconds <= 0d || !double.IsFinite(totalSeconds))
        {
            return new ArenaPressureDominanceStats(
                IsAvailable: false,
                LeftPercent: 0,
                BalancedPercent: 0,
                RightPercent: 0,
                LeftSeconds: 0d,
                BalancedSeconds: 0d,
                RightSeconds: 0d,
                CoveredSeconds: 0d);
        }

        var rounded = DistributePercentages(leftSeconds, balancedSeconds, rightSeconds, totalSeconds);
        return new ArenaPressureDominanceStats(
            IsAvailable: true,
            LeftPercent: rounded.Left,
            BalancedPercent: rounded.Balanced,
            RightPercent: rounded.Right,
            LeftSeconds: Math.Round(leftSeconds, 3),
            BalancedSeconds: Math.Round(balancedSeconds, 3),
            RightSeconds: Math.Round(rightSeconds, 3),
            CoveredSeconds: Math.Round(totalSeconds, 3));
    }

    /// <summary>
    /// Computes statistical summary indicators exclusively from valid observed samples.
    /// Time-weighted averages use the same zero-order hold intervals when coverage &gt; 0.
    /// </summary>
    public static ArenaPressureSummaryStats ComputeSummary(
        IReadOnlyList<ArenaPressureObservedSample>? samples,
        bool isPartialHistory)
    {
        if (samples is null || samples.Count == 0)
        {
            return new ArenaPressureSummaryStats(
                IsAvailable: false,
                HasTimeWeightedStats: false,
                IsPartialHistory: true,
                ValidObservationCount: 0,
                MaxLeftPressure: 0,
                MaxRightPressure: 0,
                AvgLeftPressure: 0d,
                AvgRightPressure: 0d,
                MaxAdvantagePoints: 0,
                MaxAdvantageSide: "balanced",
                DominanceInversions: 0,
                CoveredSeconds: 0d);
        }

        var valid = samples
            .Where(s => double.IsFinite(s.SecondsFromStart) && s.LeftPercent is >= 0 and <= 100)
            .OrderBy(s => s.SecondsFromStart)
            .ToList();

        if (valid.Count == 0)
        {
            return new ArenaPressureSummaryStats(
                IsAvailable: false,
                HasTimeWeightedStats: false,
                IsPartialHistory: true,
                ValidObservationCount: 0,
                MaxLeftPressure: 0,
                MaxRightPressure: 0,
                AvgLeftPressure: 0d,
                AvgRightPressure: 0d,
                MaxAdvantagePoints: 0,
                MaxAdvantageSide: "balanced",
                DominanceInversions: 0,
                CoveredSeconds: 0d);
        }

        var maxLeft = 0;
        var maxRight = 0;
        var maxLeftAdv = 0;
        var maxRightAdv = 0;
        var inversions = 0;
        var lastLeader = LeaderSide.None;

        foreach (var sample in valid)
        {
            var left = sample.LeftPercent;
            var right = 100 - left;

            if (left > maxLeft) maxLeft = left;
            if (right > maxRight) maxRight = right;

            if (left > right)
            {
                var adv = left - right;
                if (adv > maxLeftAdv) maxLeftAdv = adv;
                if (lastLeader != LeaderSide.None && lastLeader != LeaderSide.Left)
                    inversions++;
                lastLeader = LeaderSide.Left;
            }
            else if (right > left)
            {
                var adv = right - left;
                if (adv > maxRightAdv) maxRightAdv = adv;
                if (lastLeader != LeaderSide.None && lastLeader != LeaderSide.Right)
                    inversions++;
                lastLeader = LeaderSide.Right;
            }
            // Equal (50/50) never changes lastLeader and never counts as an inversion on its own.
        }

        var maxAdvantagePoints = Math.Max(maxLeftAdv, maxRightAdv);
        var maxAdvantageSide = maxAdvantagePoints == 0
            ? "balanced"
            : maxLeftAdv > maxRightAdv
                ? "left"
                : maxRightAdv > maxLeftAdv
                    ? "right"
                    : "tie";

        double weightedSum = 0d;
        double coveredSeconds = 0d;
        for (var i = 0; i < valid.Count - 1; i++)
        {
            var dt = valid[i + 1].SecondsFromStart - valid[i].SecondsFromStart;
            if (dt <= 0d || !double.IsFinite(dt))
                continue;

            weightedSum += valid[i].LeftPercent * dt;
            coveredSeconds += dt;
        }

        var hasTimeWeighted = valid.Count >= 2 && coveredSeconds > 0d;
        var avgLeft = hasTimeWeighted
            ? Math.Round(weightedSum / coveredSeconds, 1, MidpointRounding.AwayFromZero)
            : Math.Round((double)valid[0].LeftPercent, 1, MidpointRounding.AwayFromZero);
        var avgRight = Math.Round(100d - avgLeft, 1, MidpointRounding.AwayFromZero);

        return new ArenaPressureSummaryStats(
            IsAvailable: true,
            HasTimeWeightedStats: hasTimeWeighted,
            IsPartialHistory: isPartialHistory || !hasTimeWeighted,
            ValidObservationCount: valid.Count,
            MaxLeftPressure: maxLeft,
            MaxRightPressure: maxRight,
            AvgLeftPressure: avgLeft,
            AvgRightPressure: avgRight,
            MaxAdvantagePoints: maxAdvantagePoints,
            MaxAdvantageSide: maxAdvantageSide,
            DominanceInversions: inversions,
            CoveredSeconds: Math.Round(coveredSeconds, 3));
    }

    /// <summary>
    /// Computes match temporal progress using the exact same timeline rules as
    /// <c>resolveTopHudState</c> in <c>model.ts</c> so Card 4 never diverges from the arena HUD.
    /// </summary>
    public static ArenaPressureProgressSnapshot ComputeProgress(
        MatchDto? match,
        DateTimeOffset clockUtc,
        string lifecycleState,
        bool isReplay,
        double playheadSeconds,
        double playbackDurationSeconds,
        double matchSpanSeconds)
    {
        var startUtc = match?.StartTime is { } s ? ArenaPressureLifecycle.Utc(s) : (DateTimeOffset?)null;
        var scheduledEndUtc = match?.ScheduledEndTimeUtc is { } se ? ArenaPressureLifecycle.Utc(se) : (DateTimeOffset?)null;
        var endUtc = match?.EndTime is { } e ? ArenaPressureLifecycle.Utc(e) : (DateTimeOffset?)null;

        double? scheduledDuration = startUtc.HasValue && scheduledEndUtc.HasValue && scheduledEndUtc.Value >= startUtc.Value
            ? (scheduledEndUtc.Value - startUtc.Value).TotalSeconds
            : null;

        var effectiveDuration = startUtc.HasValue && endUtc.HasValue && endUtc.Value >= startUtc.Value
            ? (endUtc.Value - startUtc.Value).TotalSeconds
            : matchSpanSeconds > 0d
                ? matchSpanSeconds
                : (scheduledDuration ?? 0d);

        double elapsedSeconds;
        if (isReplay)
        {
            var progress = playbackDurationSeconds > 0d
                ? Math.Clamp(playheadSeconds / playbackDurationSeconds, 0d, 1d)
                : 0d;
            var replaySpan = matchSpanSeconds > 0d ? matchSpanSeconds : effectiveDuration;
            elapsedSeconds = progress * replaySpan;
        }
        else if (string.Equals(lifecycleState, "pending", StringComparison.Ordinal))
        {
            elapsedSeconds = 0d;
        }
        else if (lifecycleState is "finished" or "cancelled")
        {
            elapsedSeconds = effectiveDuration;
        }
        else if (startUtc.HasValue)
        {
            elapsedSeconds = Math.Max(0d, (clockUtc - startUtc.Value).TotalSeconds);
        }
        else
        {
            elapsedSeconds = 0d;
        }

        var totalDuration = scheduledDuration is > 0d
            ? scheduledDuration.Value
            : effectiveDuration;

        var clampedElapsed = totalDuration > 0d ? Math.Min(elapsedSeconds, totalDuration) : elapsedSeconds;
        var isTerminalVisual = !isReplay && lifecycleState is "finished" or "cancelled";
        var remainingSeconds = isTerminalVisual
            ? 0d
            : Math.Max(0d, totalDuration - clampedElapsed);

        var completionPercent = totalDuration > 0d
            ? (int)Math.Clamp(Math.Round((clampedElapsed / totalDuration) * 100d, MidpointRounding.AwayFromZero), 0d, 100d)
            : (isTerminalVisual ? 100 : 0);

        return new ArenaPressureProgressSnapshot(
            ElapsedSeconds: elapsedSeconds,
            TotalDurationSeconds: totalDuration,
            RemainingSeconds: remainingSeconds,
            CompletionPercent: completionPercent,
            ElapsedFormatted: FormatDuration(elapsedSeconds),
            TotalFormatted: FormatDuration(totalDuration),
            RemainingFormatted: FormatDuration(remainingSeconds));
    }

    /// <summary>
    /// Resolves the Arena Pressure Web outcome exclusively from final pressure percentages
    /// rather than traditional Match Arena numeric scores.
    /// </summary>
    public static string ResolvePressureWinner(int leftPercent, int rightPercent, string lifecycleState)
    {
        if (string.Equals(lifecycleState, "cancelled", StringComparison.Ordinal))
            return "cancelled";

        var left = Math.Clamp(leftPercent, 0, 100);
        var right = Math.Clamp(rightPercent, 0, 100);
        if (left > right) return "left";
        if (right > left) return "right";
        return "draw";
    }

    /// <summary>
    /// Formats a non-negative duration in seconds as <c>HH:MM:SS</c>, matching <c>formatMatchDuration</c> in <c>model.ts</c>.
    /// </summary>
    public static string FormatDuration(double seconds)
    {
        var total = Math.Max(0, (int)Math.Floor(double.IsFinite(seconds) ? seconds : 0d));
        var hours = total / 3600;
        var minutes = (total % 3600) / 60;
        var secs = total % 60;
        return $"{hours:00}:{minutes:00}:{secs:00}";
    }

    internal static (int Left, int Balanced, int Right) DistributePercentages(
        double leftSeconds,
        double balancedSeconds,
        double rightSeconds,
        double totalSeconds)
    {
        var raw = new[]
        {
            (Index: 0, Exact: (leftSeconds / totalSeconds) * 100d),
            (Index: 1, Exact: (balancedSeconds / totalSeconds) * 100d),
            (Index: 2, Exact: (rightSeconds / totalSeconds) * 100d)
        };

        var floored = raw.Select(x => (int)Math.Floor(x.Exact)).ToArray();
        var remainder = 100 - floored.Sum();

        if (remainder > 0)
        {
            foreach (var item in raw.OrderByDescending(x => x.Exact - Math.Floor(x.Exact)).ThenBy(x => x.Index))
            {
                if (remainder == 0) break;
                floored[item.Index]++;
                remainder--;
            }
        }

        return (floored[0], floored[1], floored[2]);
    }
}

public sealed record ArenaPressureDominanceStats(
    bool IsAvailable,
    int LeftPercent,
    int BalancedPercent,
    int RightPercent,
    double LeftSeconds,
    double BalancedSeconds,
    double RightSeconds,
    double CoveredSeconds);

public sealed record ArenaPressureSummaryStats(
    bool IsAvailable,
    bool HasTimeWeightedStats,
    bool IsPartialHistory,
    int ValidObservationCount,
    int MaxLeftPressure,
    int MaxRightPressure,
    double AvgLeftPressure,
    double AvgRightPressure,
    int MaxAdvantagePoints,
    string MaxAdvantageSide,
    int DominanceInversions,
    double CoveredSeconds);

public sealed record ArenaPressureProgressSnapshot(
    double ElapsedSeconds,
    double TotalDurationSeconds,
    double RemainingSeconds,
    int CompletionPercent,
    string ElapsedFormatted,
    string TotalFormatted,
    string RemainingFormatted);

public sealed record ArenaPressureReplaySlice(
    ArenaPressureDominanceStats Dominance,
    ArenaPressureSummaryStats Summary,
    int ValidObservationCount);

/// <summary>
/// Precomputed O(N) prefix-aggregate index enabling O(log N) replay slicing at any
/// playhead timestamp without look-ahead bias or per-frame full-history scans.
/// </summary>
public sealed class ArenaPressureReplayIndex
{
    public static readonly ArenaPressureReplayIndex Empty = new([]);

    private readonly IReadOnlyList<ArenaPressureObservedSample> _samples;
    private readonly double[] _prefixLeftSeconds;
    private readonly double[] _prefixBalancedSeconds;
    private readonly double[] _prefixRightSeconds;
    private readonly double[] _prefixWeightedLeftSum;
    private readonly int[] _prefixMaxLeft;
    private readonly int[] _prefixMaxRight;
    private readonly int[] _prefixMaxLeftAdv;
    private readonly int[] _prefixMaxRightAdv;
    private readonly int[] _prefixInversions;

    private ArenaPressureReplayIndex(List<ArenaPressureObservedSample> ordered)
    {
        _samples = ordered;
        var count = ordered.Count;
        _prefixLeftSeconds = new double[count];
        _prefixBalancedSeconds = new double[count];
        _prefixRightSeconds = new double[count];
        _prefixWeightedLeftSum = new double[count];
        _prefixMaxLeft = new int[count];
        _prefixMaxRight = new int[count];
        _prefixMaxLeftAdv = new int[count];
        _prefixMaxRightAdv = new int[count];
        _prefixInversions = new int[count];

        if (count == 0)
            return;

        double leftSec = 0d;
        double balSec = 0d;
        double rightSec = 0d;
        double weightedSum = 0d;
        int maxLeft = 0;
        int maxRight = 0;
        int maxLeftAdv = 0;
        int maxRightAdv = 0;
        int inversions = 0;
        int lastLeader = 0; // 0 = None, 1 = Left, 2 = Right

        for (var i = 0; i < count; i++)
        {
            var current = ordered[i];
            if (i > 0)
            {
                var prev = ordered[i - 1];
                var dt = current.SecondsFromStart - prev.SecondsFromStart;
                if (dt > 0d && double.IsFinite(dt))
                {
                    if (prev.LeftPercent > 50) leftSec += dt;
                    else if (prev.LeftPercent < 50) rightSec += dt;
                    else balSec += dt;

                    weightedSum += prev.LeftPercent * dt;
                }
            }

            var left = current.LeftPercent;
            var right = 100 - left;
            if (left > maxLeft) maxLeft = left;
            if (right > maxRight) maxRight = right;

            if (left > right)
            {
                var adv = left - right;
                if (adv > maxLeftAdv) maxLeftAdv = adv;
                if (lastLeader != 0 && lastLeader != 1)
                    inversions++;
                lastLeader = 1;
            }
            else if (right > left)
            {
                var adv = right - left;
                if (adv > maxRightAdv) maxRightAdv = adv;
                if (lastLeader != 0 && lastLeader != 2)
                    inversions++;
                lastLeader = 2;
            }

            _prefixLeftSeconds[i] = leftSec;
            _prefixBalancedSeconds[i] = balSec;
            _prefixRightSeconds[i] = rightSec;
            _prefixWeightedLeftSum[i] = weightedSum;
            _prefixMaxLeft[i] = maxLeft;
            _prefixMaxRight[i] = maxRight;
            _prefixMaxLeftAdv[i] = maxLeftAdv;
            _prefixMaxRightAdv[i] = maxRightAdv;
            _prefixInversions[i] = inversions;
        }
    }

    public int Count => _samples.Count;

    public static ArenaPressureReplayIndex Build(IReadOnlyList<ArenaPressureObservedSample>? samples)
    {
        if (samples is null || samples.Count == 0)
            return Empty;

        var valid = samples
            .Where(s => double.IsFinite(s.SecondsFromStart) && s.LeftPercent is >= 0 and <= 100)
            .OrderBy(s => s.SecondsFromStart)
            .ToList();

        return valid.Count == 0 ? Empty : new ArenaPressureReplayIndex(valid);
    }

    public ArenaPressureReplaySlice EvaluateAt(double playheadMatchSeconds, bool baseHistoryIsPartial)
    {
        if (_samples.Count == 0 || double.IsNaN(playheadMatchSeconds))
            return UnavailableSlice();

        var lastIdx = FindLastIndexAtOrBefore(playheadMatchSeconds);
        if (lastIdx < 0)
            return UnavailableSlice();

        var leftSec = _prefixLeftSeconds[lastIdx];
        var balSec = _prefixBalancedSeconds[lastIdx];
        var rightSec = _prefixRightSeconds[lastIdx];
        var weightedSum = _prefixWeightedLeftSum[lastIdx];

        if (lastIdx < _samples.Count - 1 && double.IsFinite(playheadMatchSeconds))
        {
            var intervalSpan = _samples[lastIdx + 1].SecondsFromStart - _samples[lastIdx].SecondsFromStart;
            var tailDt = Math.Clamp(playheadMatchSeconds - _samples[lastIdx].SecondsFromStart, 0d, Math.Max(0d, intervalSpan));
            if (tailDt > 0d && double.IsFinite(tailDt))
            {
                var heldLeft = _samples[lastIdx].LeftPercent;
                if (heldLeft > 50) leftSec += tailDt;
                else if (heldLeft < 50) rightSec += tailDt;
                else balSec += tailDt;

                weightedSum += heldLeft * tailDt;
            }
        }

        var totalCovered = leftSec + balSec + rightSec;
        var hasCoverage = totalCovered > 0d && double.IsFinite(totalCovered);

        ArenaPressureDominanceStats dominance;
        if (hasCoverage)
        {
            var pct = ArenaPressureDashboardAnalytics.DistributePercentages(leftSec, balSec, rightSec, totalCovered);
            dominance = new ArenaPressureDominanceStats(
                IsAvailable: true,
                LeftPercent: pct.Left,
                BalancedPercent: pct.Balanced,
                RightPercent: pct.Right,
                LeftSeconds: Math.Round(leftSec, 3),
                BalancedSeconds: Math.Round(balSec, 3),
                RightSeconds: Math.Round(rightSec, 3),
                CoveredSeconds: Math.Round(totalCovered, 3));
        }
        else
        {
            dominance = new ArenaPressureDominanceStats(
                IsAvailable: false,
                LeftPercent: 0,
                BalancedPercent: 0,
                RightPercent: 0,
                LeftSeconds: 0d,
                BalancedSeconds: 0d,
                RightSeconds: 0d,
                CoveredSeconds: 0d);
        }

        var maxLeftAdv = _prefixMaxLeftAdv[lastIdx];
        var maxRightAdv = _prefixMaxRightAdv[lastIdx];
        var maxAdvantagePoints = Math.Max(maxLeftAdv, maxRightAdv);
        var maxAdvantageSide = maxAdvantagePoints == 0
            ? "balanced"
            : maxLeftAdv > maxRightAdv
                ? "left"
                : maxRightAdv > maxLeftAdv
                    ? "right"
                    : "tie";

        var avgLeft = hasCoverage
            ? Math.Round(weightedSum / totalCovered, 1, MidpointRounding.AwayFromZero)
            : Math.Round((double)_samples[0].LeftPercent, 1, MidpointRounding.AwayFromZero);
        var avgRight = Math.Round(100d - avgLeft, 1, MidpointRounding.AwayFromZero);
        var validCount = lastIdx + 1;
        var isBeforeEnd = playheadMatchSeconds < _samples[^1].SecondsFromStart;

        var summary = new ArenaPressureSummaryStats(
            IsAvailable: true,
            HasTimeWeightedStats: hasCoverage,
            IsPartialHistory: baseHistoryIsPartial || !hasCoverage || isBeforeEnd,
            ValidObservationCount: validCount,
            MaxLeftPressure: _prefixMaxLeft[lastIdx],
            MaxRightPressure: _prefixMaxRight[lastIdx],
            AvgLeftPressure: avgLeft,
            AvgRightPressure: avgRight,
            MaxAdvantagePoints: maxAdvantagePoints,
            MaxAdvantageSide: maxAdvantageSide,
            DominanceInversions: _prefixInversions[lastIdx],
            CoveredSeconds: Math.Round(totalCovered, 3));

        return new ArenaPressureReplaySlice(dominance, summary, validCount);
    }

    private int FindLastIndexAtOrBefore(double targetSeconds)
    {
        var lo = 0;
        var hi = _samples.Count - 1;
        var result = -1;
        while (lo <= hi)
        {
            var mid = lo + ((hi - lo) >> 1);
            if (_samples[mid].SecondsFromStart <= targetSeconds)
            {
                result = mid;
                lo = mid + 1;
            }
            else
            {
                hi = mid - 1;
            }
        }
        return result;
    }

    private static ArenaPressureReplaySlice UnavailableSlice() => new(
        new ArenaPressureDominanceStats(false, 0, 0, 0, 0d, 0d, 0d, 0d),
        new ArenaPressureSummaryStats(false, false, true, 0, 0, 0, 0d, 0d, 0, "balanced", 0, 0d),
        0);
}
