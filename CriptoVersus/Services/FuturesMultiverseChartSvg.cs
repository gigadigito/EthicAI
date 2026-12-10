using System.Globalization;
using System.Net;
using System.Text;
using BLL.FuturesMultiverse;
using DTOs;

namespace CriptoVersus.Web.Services;

/// <summary>
/// Shared inline-SVG renderers for the Futures Multiverse analytical charts (terminal return
/// histogram, relative spread histogram, illustrative GBM trajectories, real-distribution card
/// silhouettes, and the (RA × RB) dispersion plane). Every human-readable label is passed in
/// already localized and every axis number is formatted with the caller's culture.
/// </summary>
public static class FuturesMultiverseChartSvg
{
    /// <summary>
    /// Comparative histogram of terminal returns (R = S(T)/S(0) − 1), percent axis,
    /// paired bars per bin: asset A and asset B.
    /// </summary>
    public static string BuildReturnHistogram(
        IReadOnlyList<FuturesMultiverseChartBinDto> bins,
        CultureInfo culture,
        string ariaLabel,
        string percentSuffix = "%")
    {
        if (bins is null || bins.Count == 0)
            return string.Empty;

        const double width = 640;
        const double height = 224;
        const double padL = 36;
        const double padR = 16;
        const double padT = 16;
        const double padB = 34;
        var plotW = width - padL - padR;
        var plotH = height - padT - padB;

        var maxCount = Math.Max(1, bins.Max(b => Math.Max(b.CountA, b.CountB)));
        var minVal = bins[0].MinPercent;
        var maxVal = bins[^1].MaxPercent;
        if (!double.IsFinite(minVal) || !double.IsFinite(maxVal))
            return string.Empty;

        if (maxVal - minVal < 1e-6)
        {
            minVal -= 0.5;
            maxVal += 0.5;
        }

        var barGroupW = plotW / bins.Count;
        var barW = Math.Max(2.0, barGroupW * 0.42);

        var sb = new StringBuilder();
        sb.Append($"<svg viewBox=\"0 0 {Inv(width)} {Inv(height)}\" class=\"fm-charts__svg\" style=\"width:100%;height:auto;display:block\" role=\"img\" aria-label=\"{Escape(ariaLabel)}\">");

        // Horizontal subtle guides
        for (var g = 1; g <= 3; g++)
        {
            var gy = padT + plotH * (1.0 - g / 4.0);
            sb.Append($"<line x1=\"{Inv(padL)}\" y1=\"{Inv(gy)}\" x2=\"{Inv(width - padR)}\" y2=\"{Inv(gy)}\" stroke=\"rgba(148,163,184,0.10)\" stroke-width=\"1\" />");
        }

        // Zero return reference line at its true mathematical X coordinate
        double? zeroX = null;
        if (minVal <= 0.0 && maxVal >= 0.0 && maxVal > minVal)
        {
            var zx = padL + ((0.0 - minVal) / (maxVal - minVal)) * plotW;
            zeroX = zx;
            sb.Append($"<line x1=\"{Inv(zx)}\" y1=\"{Inv(padT)}\" x2=\"{Inv(zx)}\" y2=\"{Inv(padT + plotH)}\" stroke=\"rgba(241,245,249,0.34)\" stroke-dasharray=\"4 3\" stroke-width=\"1.2\" />");
        }

        for (var i = 0; i < bins.Count; i++)
        {
            var bin = bins[i];
            var gx = padL + i * barGroupW;
            var hA = (Math.Max(0, bin.CountA) / (double)maxCount) * plotH;
            var hB = (Math.Max(0, bin.CountB) / (double)maxCount) * plotH;

            sb.Append($"<rect x=\"{Inv(gx + 0.8)}\" y=\"{Inv(padT + plotH - hA)}\" width=\"{Inv(barW)}\" height=\"{Inv(Math.Max(0, hA))}\" rx=\"1.8\" fill=\"#c1f20f\" fill-opacity=\"0.90\" />");
            sb.Append($"<rect x=\"{Inv(gx + 0.8 + barW + 0.9)}\" y=\"{Inv(padT + plotH - hB)}\" width=\"{Inv(barW)}\" height=\"{Inv(Math.Max(0, hB))}\" rx=\"1.8\" fill=\"#5ae2da\" fill-opacity=\"0.84\" />");
        }

        sb.Append($"<line x1=\"{Inv(padL)}\" y1=\"{Inv(padT + plotH)}\" x2=\"{Inv(width - padR)}\" y2=\"{Inv(padT + plotH)}\" stroke=\"rgba(148,163,184,0.30)\" stroke-width=\"1.1\" />");
        sb.Append($"<text x=\"{Inv(padL)}\" y=\"{Inv(height - 11)}\" fill=\"#94a3b8\" font-size=\"11\" font-variant-numeric=\"tabular-nums\">{Escape(FormatAxis(minVal, culture, percentSuffix))}</text>");

        var showZeroLabel = zeroX.HasValue
            && zeroX.Value >= padL + plotW * 0.16
            && zeroX.Value <= padL + plotW * 0.84;
        var midX = showZeroLabel ? zeroX!.Value : padL + plotW * 0.5;
        var midVal = showZeroLabel ? 0.0 : (minVal + maxVal) * 0.5;

        // Subtle quarter tick marks when spacious around midX
        var q1X = padL + plotW * 0.25;
        if (Math.Abs(q1X - midX) > 64)
        {
            var q1Val = minVal + (maxVal - minVal) * 0.25;
            sb.Append($"<text x=\"{Inv(q1X)}\" y=\"{Inv(height - 11)}\" text-anchor=\"middle\" fill=\"#64748b\" font-size=\"10.5\" font-variant-numeric=\"tabular-nums\">{Escape(FormatAxis(q1Val, culture, percentSuffix))}</text>");
        }

        sb.Append($"<text x=\"{Inv(midX)}\" y=\"{Inv(height - 11)}\" text-anchor=\"middle\" fill=\"#cbd5e1\" font-size=\"11\" font-weight=\"600\" font-variant-numeric=\"tabular-nums\">{Escape(FormatAxis(midVal, culture, percentSuffix))}</text>");

        var q3X = padL + plotW * 0.75;
        if (Math.Abs(q3X - midX) > 64)
        {
            var q3Val = minVal + (maxVal - minVal) * 0.75;
            sb.Append($"<text x=\"{Inv(q3X)}\" y=\"{Inv(height - 11)}\" text-anchor=\"middle\" fill=\"#64748b\" font-size=\"10.5\" font-variant-numeric=\"tabular-nums\">{Escape(FormatAxis(q3Val, culture, percentSuffix))}</text>");
        }

        sb.Append($"<text x=\"{Inv(width - padR)}\" y=\"{Inv(height - 11)}\" text-anchor=\"end\" fill=\"#94a3b8\" font-size=\"11\" font-variant-numeric=\"tabular-nums\">{Escape(FormatAxis(maxVal, culture, percentSuffix))}</text>");
        sb.Append("</svg>");
        return sb.ToString();
    }

    /// <summary>
    /// Histogram of the relative spread D = RA − RB in percentage points, with the gray draw
    /// band of the effective simulation margin and bars colored by the simulator outcome
    /// classification of each bin (asset A / asset B / draw).
    /// </summary>
    public static string BuildSpreadHistogram(
        IReadOnlyList<FuturesMultiverseChartSpreadBinDto> bins,
        double drawMarginPercentagePoints,
        CultureInfo culture,
        string ariaLabel,
        string pointsSuffix = " pp")
    {
        if (bins is null || bins.Count == 0)
            return string.Empty;

        const double width = 640;
        const double height = 224;
        const double padL = 36;
        const double padR = 16;
        const double padT = 16;
        const double padB = 34;
        var plotW = width - padL - padR;
        var plotH = height - padT - padB;

        var maxCount = Math.Max(1, bins.Max(b => b.Count));
        var minVal = bins[0].MinPercentagePoints;
        var maxVal = bins[^1].MaxPercentagePoints;
        if (!double.IsFinite(minVal) || !double.IsFinite(maxVal))
            return string.Empty;

        if (maxVal - minVal < 1e-6)
        {
            minVal -= 0.5;
            maxVal += 0.5;
        }

        var barGroupW = plotW / bins.Count;
        var barW = Math.Max(3.0, barGroupW * 0.80);
        var margin = Math.Max(0.0, drawMarginPercentagePoints);

        var sb = new StringBuilder();
        sb.Append($"<svg viewBox=\"0 0 {Inv(width)} {Inv(height)}\" class=\"fm-charts__svg\" style=\"width:100%;height:auto;display:block\" role=\"img\" aria-label=\"{Escape(ariaLabel)}\">");

        // Horizontal subtle guides
        for (var g = 1; g <= 3; g++)
        {
            var gy = padT + plotH * (1.0 - g / 4.0);
            sb.Append($"<line x1=\"{Inv(padL)}\" y1=\"{Inv(gy)}\" x2=\"{Inv(width - padR)}\" y2=\"{Inv(gy)}\" stroke=\"rgba(148,163,184,0.10)\" stroke-width=\"1\" />");
        }

        // Highlight draw band [-margin, +margin] and its exact boundaries
        if (maxVal > minVal && margin > 0)
        {
            var xLeft = padL + Math.Clamp((-margin - minVal) / (maxVal - minVal), 0.0, 1.0) * plotW;
            var xRight = padL + Math.Clamp((margin - minVal) / (maxVal - minVal), 0.0, 1.0) * plotW;
            if (xRight > xLeft)
            {
                sb.Append($"<rect x=\"{Inv(xLeft)}\" y=\"{Inv(padT)}\" width=\"{Inv(xRight - xLeft)}\" height=\"{Inv(plotH)}\" fill=\"rgba(148,163,184,0.18)\" />");
                if (xLeft > padL + 0.5 && xLeft < width - padR - 0.5)
                    sb.Append($"<line x1=\"{Inv(xLeft)}\" y1=\"{Inv(padT)}\" x2=\"{Inv(xLeft)}\" y2=\"{Inv(padT + plotH)}\" stroke=\"rgba(148,163,184,0.48)\" stroke-dasharray=\"3 3\" stroke-width=\"1\" />");
                if (xRight > padL + 0.5 && xRight < width - padR - 0.5)
                    sb.Append($"<line x1=\"{Inv(xRight)}\" y1=\"{Inv(padT)}\" x2=\"{Inv(xRight)}\" y2=\"{Inv(padT + plotH)}\" stroke=\"rgba(148,163,184,0.48)\" stroke-dasharray=\"3 3\" stroke-width=\"1\" />");
            }
        }

        // Zero spread reference line at its true mathematical X coordinate
        double? zeroX = null;
        if (minVal <= 0.0 && maxVal >= 0.0 && maxVal > minVal)
        {
            var zx = padL + ((0.0 - minVal) / (maxVal - minVal)) * plotW;
            zeroX = zx;
            sb.Append($"<line x1=\"{Inv(zx)}\" y1=\"{Inv(padT)}\" x2=\"{Inv(zx)}\" y2=\"{Inv(padT + plotH)}\" stroke=\"rgba(241,245,249,0.34)\" stroke-dasharray=\"4 3\" stroke-width=\"1.2\" />");
        }

        for (var i = 0; i < bins.Count; i++)
        {
            var bin = bins[i];
            var gx = padL + i * barGroupW + (barGroupW - barW) * 0.5;
            var h = (Math.Max(0, bin.Count) / (double)maxCount) * plotH;
            var fill = bin.DominantOutcome switch
            {
                "asset_a" => "#c1f20f",
                "asset_b" => "#5ae2da",
                _ => "#737a82"
            };
            sb.Append($"<rect x=\"{Inv(gx)}\" y=\"{Inv(padT + plotH - h)}\" width=\"{Inv(barW)}\" height=\"{Inv(Math.Max(0, h))}\" rx=\"2\" fill=\"{fill}\" fill-opacity=\"0.90\" />");
        }

        sb.Append($"<line x1=\"{Inv(padL)}\" y1=\"{Inv(padT + plotH)}\" x2=\"{Inv(width - padR)}\" y2=\"{Inv(padT + plotH)}\" stroke=\"rgba(148,163,184,0.30)\" stroke-width=\"1.1\" />");
        sb.Append($"<text x=\"{Inv(padL)}\" y=\"{Inv(height - 11)}\" fill=\"#94a3b8\" font-size=\"11\" font-variant-numeric=\"tabular-nums\">{Escape(FormatAxis(minVal, culture, pointsSuffix))}</text>");

        var showZeroLabel = zeroX.HasValue
            && zeroX.Value >= padL + plotW * 0.16
            && zeroX.Value <= padL + plotW * 0.84;
        var midX = showZeroLabel ? zeroX!.Value : padL + plotW * 0.5;
        var midVal = showZeroLabel ? 0.0 : (minVal + maxVal) * 0.5;
        sb.Append($"<text x=\"{Inv(midX)}\" y=\"{Inv(height - 11)}\" text-anchor=\"middle\" fill=\"#cbd5e1\" font-size=\"11\" font-weight=\"600\" font-variant-numeric=\"tabular-nums\">{Escape(FormatAxis(midVal, culture, pointsSuffix))}</text>");

        sb.Append($"<text x=\"{Inv(width - padR)}\" y=\"{Inv(height - 11)}\" text-anchor=\"end\" fill=\"#94a3b8\" font-size=\"11\" font-variant-numeric=\"tabular-nums\">{Escape(FormatAxis(maxVal, culture, pointsSuffix))}</text>");
        sb.Append("</svg>");
        return sb.ToString();
    }

    /// <summary>
    /// Illustrative multi-step GBM trajectories from 0 to the horizon. Visual-only: the
    /// vertical axis is the cumulative variation percent and both series start at 0%.
    /// </summary>
    public static string BuildIllustrativePaths(
        IReadOnlyList<FuturesMultiverseChartPathDto> paths,
        int pathSteps,
        CultureInfo culture,
        string ariaLabel,
        string startLabel,
        string endLabel,
        string percentSuffix = "%")
    {
        if (paths is null || paths.Count == 0 || pathSteps <= 0)
            return string.Empty;

        const double width = 1040;
        const double height = 240;
        const double padL = 56;
        const double padR = 22;
        const double padT = 16;
        const double padB = 30;
        var plotW = width - padL - padR;
        var plotH = height - padT - padB;

        var minVal = double.PositiveInfinity;
        var maxVal = double.NegativeInfinity;
        foreach (var path in paths)
        {
            if (path?.ReturnPercentSeriesA is not null)
            {
                foreach (var v in path.ReturnPercentSeriesA)
                {
                    if (!double.IsFinite(v)) continue;
                    if (v < minVal) minVal = v;
                    if (v > maxVal) maxVal = v;
                }
            }

            if (path?.ReturnPercentSeriesB is not null)
            {
                foreach (var v in path.ReturnPercentSeriesB)
                {
                    if (!double.IsFinite(v)) continue;
                    if (v < minVal) minVal = v;
                    if (v > maxVal) maxVal = v;
                }
            }
        }

        if (!double.IsFinite(minVal) || !double.IsFinite(maxVal))
            return string.Empty;

        minVal = Math.Min(minVal, 0.0);
        maxVal = Math.Max(maxVal, 0.0);
        if (maxVal - minVal < 0.25)
        {
            minVal -= 0.25;
            maxVal += 0.25;
        }

        double MapY(double v) => padT + plotH * (1.0 - (v - minVal) / (maxVal - minVal));

        var sb = new StringBuilder();
        sb.Append($"<svg viewBox=\"0 0 {Inv(width)} {Inv(height)}\" class=\"fm-charts__svg fm-charts__svg--wide\" style=\"width:100%;height:auto;display:block\" role=\"img\" aria-label=\"{Escape(ariaLabel)}\">");

        // Top and bottom subtle horizontal guides
        sb.Append($"<line x1=\"{Inv(padL)}\" y1=\"{Inv(padT)}\" x2=\"{Inv(width - padR)}\" y2=\"{Inv(padT)}\" stroke=\"rgba(148,163,184,0.10)\" stroke-width=\"1\" />");
        sb.Append($"<line x1=\"{Inv(padL)}\" y1=\"{Inv(padT + plotH)}\" x2=\"{Inv(width - padR)}\" y2=\"{Inv(padT + plotH)}\" stroke=\"rgba(148,163,184,0.10)\" stroke-width=\"1\" />");

        var yZero = MapY(0.0);
        sb.Append($"<line x1=\"{Inv(padL)}\" y1=\"{Inv(yZero)}\" x2=\"{Inv(width - padR)}\" y2=\"{Inv(yZero)}\" stroke=\"rgba(241,245,249,0.34)\" stroke-dasharray=\"5 4\" stroke-width=\"1.2\" />");

        foreach (var path in paths)
        {
            if (path is null) continue;
            if (path.ReturnPercentSeriesB is { Count: > 0 })
                sb.Append(BuildPolyline(path.ReturnPercentSeriesB, pathSteps, padL, plotW, MapY, "#5ae2da", 0.58));
            if (path.ReturnPercentSeriesA is { Count: > 0 })
                sb.Append(BuildPolyline(path.ReturnPercentSeriesA, pathSteps, padL, plotW, MapY, "#c1f20f", 0.74));
        }

        sb.Append($"<line x1=\"{Inv(width - padR)}\" y1=\"{Inv(padT)}\" x2=\"{Inv(width - padR)}\" y2=\"{Inv(padT + plotH)}\" stroke=\"rgba(148,163,184,0.22)\" />");
        sb.Append($"<text x=\"{Inv(padL - 8)}\" y=\"{Inv(padT + 10)}\" text-anchor=\"end\" fill=\"#94a3b8\" font-size=\"11\">{Escape(FormatAxis(maxVal, culture, percentSuffix))}</text>");
        sb.Append($"<text x=\"{Inv(padL - 8)}\" y=\"{Inv(yZero + 4)}\" text-anchor=\"end\" fill=\"#cbd5e1\" font-size=\"11\" font-weight=\"600\">{Escape(FormatAxis(0.0, culture, percentSuffix))}</text>");
        sb.Append($"<text x=\"{Inv(padL - 8)}\" y=\"{Inv(padT + plotH)}\" text-anchor=\"end\" fill=\"#94a3b8\" font-size=\"11\">{Escape(FormatAxis(minVal, culture, percentSuffix))}</text>");
        sb.Append($"<text x=\"{Inv(padL)}\" y=\"{Inv(height - 8)}\" fill=\"#94a3b8\" font-size=\"11\">{Escape(startLabel)}</text>");
        sb.Append($"<text x=\"{Inv(width - padR)}\" y=\"{Inv(height - 8)}\" text-anchor=\"end\" fill=\"#94a3b8\" font-size=\"11\">{Escape(endLabel)}</text>");
        sb.Append("</svg>");
        return sb.ToString();
    }

    /// <summary>
    /// Builds an axis-free ambient density silhouette directly from the real terminal return
    /// histogram bins of Asset A or Asset B. Returns empty when no real bins exist.
    /// </summary>
    public static string BuildMiniDensityCurve(
        IReadOnlyList<FuturesMultiverseChartBinDto>? bins,
        bool forAssetA,
        string strokeColor,
        string gradientId)
    {
        if (bins is null || bins.Count < 3)
            return string.Empty;

        var values = new double[bins.Count];
        var max = 0.0;
        for (var i = 0; i < bins.Count; i++)
        {
            var c = Math.Max(0, forAssetA ? bins[i].CountA : bins[i].CountB);
            values[i] = c;
            if (c > max) max = c;
        }

        if (max <= 0.0)
            return string.Empty;

        return BuildSmoothAmbientSilhouette(values, max, strokeColor, gradientId);
    }

    /// <summary>
    /// Builds an axis-free ambient density silhouette directly from the real spread histogram bins.
    /// Returns empty when no real bins exist.
    /// </summary>
    public static string BuildMiniSpreadCurve(
        IReadOnlyList<FuturesMultiverseChartSpreadBinDto>? bins,
        string strokeColor,
        string gradientId)
    {
        if (bins is null || bins.Count < 3)
            return string.Empty;

        var values = new double[bins.Count];
        var max = 0.0;
        for (var i = 0; i < bins.Count; i++)
        {
            var c = Math.Max(0, bins[i].Count);
            values[i] = c;
            if (c > max) max = c;
        }

        if (max <= 0.0)
            return string.Empty;

        return BuildSmoothAmbientSilhouette(values, max, strokeColor, gradientId);
    }

    /// <summary>
    /// Renders the scientific (RA × RB) terminal dispersion plane from real available forecast
    /// aggregates (mean, 1σ/2σ correlated contours from σA, σB, ρ, P05–P95 intervals, exact draw
    /// corridor |RA − RB| &lt; ε, real terminal endpoints of the deterministic GBM sample paths,
    /// and optional post-horizon observed outcome). Never fabricates synthetic scatter points.
    /// </summary>
    public static string BuildDispersionPlot(
        FuturesMultiverseDto? forecast,
        CultureInfo culture,
        string assetALabel,
        string assetBLabel,
        string ariaLabel,
        string axisXLabel,
        string axisYLabel,
        string regionALabel,
        string regionBLabel,
        string regionDrawLabel,
        string percentSuffix = "%")
    {
        if (forecast is not { Available: true })
            return string.Empty;

        const double width = 920;
        const double height = 340;
        const double padL = 64;
        const double padR = 26;
        const double padT = 22;
        const double padB = 46;
        var plotW = width - padL - padR;
        var plotH = height - padT - padB;

        var charts = forecast.Charts;
        var meanA = charts is not null ? charts.DistributionA.MeanPercent : (double)forecast.ProjectedMeanReturnAPercent;
        var meanB = charts is not null ? charts.DistributionB.MeanPercent : (double)forecast.ProjectedMeanReturnBPercent;
        var stdA = charts is not null && charts.DistributionA.StdDevPercent > 0
            ? charts.DistributionA.StdDevPercent
            : Math.Abs((double)forecast.HorizonVolatilityAPercent);
        var stdB = charts is not null && charts.DistributionB.StdDevPercent > 0
            ? charts.DistributionB.StdDevPercent
            : Math.Abs((double)forecast.HorizonVolatilityBPercent);
        var rho = double.IsFinite(forecast.Correlation) ? Math.Clamp(forecast.Correlation, -0.999, 0.999) : 0.0;
        var margin = Math.Max(0.0, (double)forecast.MinimumAdvantagePercentagePoints);

        var samples = new List<(double X, double Y, MultiverseOutcome Outcome)>();
        if (charts?.IllustrativePaths is { Count: > 0 })
        {
            foreach (var p in charts.IllustrativePaths)
            {
                if (p?.ReturnPercentSeriesA is { Count: > 0 } && p.ReturnPercentSeriesB is { Count: > 0 })
                {
                    var rx = p.ReturnPercentSeriesA[^1];
                    var ry = p.ReturnPercentSeriesB[^1];
                    if (double.IsFinite(rx) && double.IsFinite(ry))
                    {
                        var sampleOutcome = FuturesMultiverseSimulator.ClassifyUniverseOutcome(rx, ry, margin);
                        samples.Add((rx, ry, sampleOutcome));
                    }
                }
            }
        }

        // Determine a unified, symmetric-friendly numeric domain covering real data cleanly
        var bound = Math.Max(1.0, margin * 3.0);
        bound = Math.Max(bound, Math.Abs(meanA) + stdA * 2.45);
        bound = Math.Max(bound, Math.Abs(meanB) + stdB * 2.45);
        if (charts is not null)
        {
            bound = Math.Max(bound, Math.Abs(charts.DistributionA.P05Percent) * 1.12);
            bound = Math.Max(bound, Math.Abs(charts.DistributionA.P95Percent) * 1.12);
            bound = Math.Max(bound, Math.Abs(charts.DistributionB.P05Percent) * 1.12);
            bound = Math.Max(bound, Math.Abs(charts.DistributionB.P95Percent) * 1.12);
        }
        foreach (var s in samples)
        {
            bound = Math.Max(bound, Math.Abs(s.X) * 1.12);
            bound = Math.Max(bound, Math.Abs(s.Y) * 1.12);
        }
        if (forecast.Outcome is { } obs)
        {
            bound = Math.Max(bound, Math.Abs((double)obs.ActualReturnAPercent) * 1.12);
            bound = Math.Max(bound, Math.Abs((double)obs.ActualReturnBPercent) * 1.12);
        }

        if (!double.IsFinite(bound) || bound <= 0.1)
            bound = 2.0;

        var minX = -bound;
        var maxX = bound;
        var minY = -bound;
        var maxY = bound;

        double MapX(double v) => padL + ((v - minX) / (maxX - minX)) * plotW;
        double MapY(double v) => padT + plotH * (1.0 - (v - minY) / (maxY - minY));

        var clipId = $"fm-disp-clip-{Math.Abs(HashCode.Combine(forecast.MatchId, forecast.SimulationSeed)) % 100000}";

        var sb = new StringBuilder();
        sb.Append($"<svg viewBox=\"0 0 {Inv(width)} {Inv(height)}\" class=\"fm-dispersion__svg\" style=\"width:100%;height:auto;display:block\" role=\"img\" aria-label=\"{Escape(ariaLabel)}\">");
        sb.Append($"<defs><clipPath id=\"{clipId}\"><rect x=\"{Inv(padL)}\" y=\"{Inv(padT)}\" width=\"{Inv(plotW)}\" height=\"{Inv(plotH)}\" rx=\"6\" /></clipPath></defs>");

        // Plot background
        sb.Append($"<rect x=\"{Inv(padL)}\" y=\"{Inv(padT)}\" width=\"{Inv(plotW)}\" height=\"{Inv(plotH)}\" rx=\"6\" fill=\"rgba(6,15,26,0.72)\" stroke=\"rgba(148,163,184,0.20)\" stroke-width=\"1\" />");

        // Decision half-planes and exact draw corridor |RA - RB| < margin clipped to plot area
        sb.Append($"<g clip-path=\"url(#{clipId})\">");
        // Region A (lower-right: RA - RB >= margin => y <= x - margin)
        var polyA = $"{Inv(MapX(minX + margin))},{Inv(MapY(minY))} {Inv(MapX(maxX))},{Inv(MapY(minY))} {Inv(MapX(maxX))},{Inv(MapY(maxX - margin))}";
        sb.Append($"<polygon points=\"{polyA}\" fill=\"rgba(198,255,0,0.075)\" />");

        // Region B (upper-left: RA - RB <= -margin => y >= x + margin)
        var polyB = $"{Inv(MapX(minX))},{Inv(MapY(minX + margin))} {Inv(MapX(minX))},{Inv(MapY(maxY))} {Inv(MapX(maxX - margin))},{Inv(MapY(maxY))}";
        sb.Append($"<polygon points=\"{polyB}\" fill=\"rgba(0,229,229,0.075)\" />");

        // Draw corridor band (|RA - RB| < margin)
        if (margin > 0)
        {
            var bandPts = $"{Inv(MapX(minX))},{Inv(MapY(minX + margin))} {Inv(MapX(maxX - margin))},{Inv(MapY(maxY))} {Inv(MapX(maxX))},{Inv(MapY(maxY))} {Inv(MapX(maxX))},{Inv(MapY(maxX - margin))} {Inv(MapX(minX + margin))},{Inv(MapY(minY))} {Inv(MapX(minX))},{Inv(MapY(minY))}";
            sb.Append($"<polygon points=\"{bandPts}\" fill=\"rgba(148,163,184,0.14)\" />");
            sb.Append($"<line x1=\"{Inv(MapX(minX))}\" y1=\"{Inv(MapY(minX + margin))}\" x2=\"{Inv(MapX(maxX - margin))}\" y2=\"{Inv(MapY(maxY))}\" stroke=\"rgba(148,163,184,0.45)\" stroke-dasharray=\"4 4\" stroke-width=\"1\" />");
            sb.Append($"<line x1=\"{Inv(MapX(minX + margin))}\" y1=\"{Inv(MapY(minY))}\" x2=\"{Inv(MapX(maxX))}\" y2=\"{Inv(MapY(maxX - margin))}\" stroke=\"rgba(148,163,184,0.45)\" stroke-dasharray=\"4 4\" stroke-width=\"1\" />");
        }

        // Gridlines & zero axes
        for (var i = 1; i <= 3; i++)
        {
            var frac = i / 4.0;
            var gx = padL + plotW * frac;
            var gy = padT + plotH * frac;
            sb.Append($"<line x1=\"{Inv(gx)}\" y1=\"{Inv(padT)}\" x2=\"{Inv(gx)}\" y2=\"{Inv(padT + plotH)}\" stroke=\"rgba(148,163,184,0.09)\" stroke-width=\"1\" />");
            sb.Append($"<line x1=\"{Inv(padL)}\" y1=\"{Inv(gy)}\" x2=\"{Inv(padL + plotW)}\" y2=\"{Inv(gy)}\" stroke=\"rgba(148,163,184,0.09)\" stroke-width=\"1\" />");
        }

        var x0 = MapX(0.0);
        var y0 = MapY(0.0);
        sb.Append($"<line x1=\"{Inv(x0)}\" y1=\"{Inv(padT)}\" x2=\"{Inv(x0)}\" y2=\"{Inv(padT + plotH)}\" stroke=\"rgba(241,245,249,0.22)\" stroke-width=\"1\" />");
        sb.Append($"<line x1=\"{Inv(padL)}\" y1=\"{Inv(y0)}\" x2=\"{Inv(padL + plotW)}\" y2=\"{Inv(y0)}\" stroke=\"rgba(241,245,249,0.22)\" stroke-width=\"1\" />");

        // Diagonal parity line RA = RB
        sb.Append($"<line x1=\"{Inv(MapX(minX))}\" y1=\"{Inv(MapY(minY))}\" x2=\"{Inv(MapX(maxX))}\" y2=\"{Inv(MapY(maxY))}\" stroke=\"rgba(241,245,249,0.40)\" stroke-dasharray=\"5 4\" stroke-width=\"1.2\" />");

        // Analytical 2-sigma and 1-sigma correlated dispersion ellipses
        if (stdA > 1e-4 && stdB > 1e-4)
        {
            AppendConfidenceEllipse(sb, meanA, meanB, stdA, stdB, rho, 2.0, MapX, MapY, "rgba(148,163,184,0.34)", "rgba(148,163,184,0.04)", "5 4", 1.15);
            AppendConfidenceEllipse(sb, meanA, meanB, stdA, stdB, rho, 1.0, MapX, MapY, "rgba(241,245,249,0.56)", "rgba(241,245,249,0.06)", "", 1.35);
        }

        // Marginal P05-P95 spans along bottom & left interior edges
        if (charts is not null)
        {
            var axP05 = MapX(charts.DistributionA.P05Percent);
            var axP50 = MapX(charts.DistributionA.P50Percent);
            var axP95 = MapX(charts.DistributionA.P95Percent);
            var bottomY = padT + plotH - 8;
            sb.Append($"<line x1=\"{Inv(axP05)}\" y1=\"{Inv(bottomY)}\" x2=\"{Inv(axP95)}\" y2=\"{Inv(bottomY)}\" stroke=\"#c1f20f\" stroke-opacity=\"0.78\" stroke-width=\"3\" stroke-linecap=\"round\" />");
            sb.Append($"<circle cx=\"{Inv(axP50)}\" cy=\"{Inv(bottomY)}\" r=\"3.5\" fill=\"#c1f20f\" />");

            var ayP05 = MapY(charts.DistributionB.P05Percent);
            var ayP50 = MapY(charts.DistributionB.P50Percent);
            var ayP95 = MapY(charts.DistributionB.P95Percent);
            var leftX = padL + 8;
            sb.Append($"<line x1=\"{Inv(leftX)}\" y1=\"{Inv(ayP05)}\" x2=\"{Inv(leftX)}\" y2=\"{Inv(ayP95)}\" stroke=\"#5ae2da\" stroke-opacity=\"0.78\" stroke-width=\"3\" stroke-linecap=\"round\" />");
            sb.Append($"<circle cx=\"{Inv(leftX)}\" cy=\"{Inv(ayP50)}\" r=\"3.5\" fill=\"#5ae2da\" />");
        }

        // Real GBM illustrative trajectory terminal points (never invented!)
        foreach (var s in samples)
        {
            var cx = MapX(s.X);
            var cy = MapY(s.Y);
            var (fill, stroke) = s.Outcome switch
            {
                MultiverseOutcome.AssetA => ("#c6ff00", "#f4ffb8"),
                MultiverseOutcome.AssetB => ("#00e5e5", "#c8ffff"),
                _ => ("#94a3b8", "#e2e8f0")
            };
            sb.Append($"<circle cx=\"{Inv(cx)}\" cy=\"{Inv(cy)}\" r=\"4.4\" fill=\"{fill}\" fill-opacity=\"0.88\" stroke=\"{stroke}\" stroke-width=\"1.2\" />");
        }

        // Real simulated mean crosshair (E[RA], E[RB])
        var mx = MapX(meanA);
        var my = MapY(meanB);
        sb.Append($"<line x1=\"{Inv(mx - 8)}\" y1=\"{Inv(my)}\" x2=\"{Inv(mx + 8)}\" y2=\"{Inv(my)}\" stroke=\"#f8fafc\" stroke-width=\"1.8\" />");
        sb.Append($"<line x1=\"{Inv(mx)}\" y1=\"{Inv(my - 8)}\" x2=\"{Inv(mx)}\" y2=\"{Inv(my + 8)}\" stroke=\"#f8fafc\" stroke-width=\"1.8\" />");
        sb.Append($"<circle cx=\"{Inv(mx)}\" cy=\"{Inv(my)}\" r=\"5.5\" fill=\"#08121d\" stroke=\"#f8fafc\" stroke-width=\"2\" />");

        // Observed post-horizon real outcome point when available
        if (forecast.Outcome is { } outcome)
        {
            var ox = MapX((double)outcome.ActualReturnAPercent);
            var oy = MapY((double)outcome.ActualReturnBPercent);
            sb.Append($"<circle cx=\"{Inv(ox)}\" cy=\"{Inv(oy)}\" r=\"7.5\" fill=\"none\" stroke=\"#fbbf24\" stroke-width=\"2.2\" />");
            sb.Append($"<circle cx=\"{Inv(ox)}\" cy=\"{Inv(oy)}\" r=\"3.2\" fill=\"#fbbf24\" />");
        }

        // Corner region annotations inside plot
        sb.Append($"<text x=\"{Inv(padL + 16)}\" y=\"{Inv(padT + 20)}\" fill=\"#5ae2da\" font-size=\"11\" font-weight=\"700\">{Escape(regionBLabel)}</text>");
        sb.Append($"<text x=\"{Inv(padL + plotW - 14)}\" y=\"{Inv(padT + plotH - 18)}\" text-anchor=\"end\" fill=\"#c6ff00\" font-size=\"11\" font-weight=\"700\">{Escape(regionALabel)}</text>");
        sb.Append($"<text x=\"{Inv(padL + plotW - 14)}\" y=\"{Inv(padT + 20)}\" text-anchor=\"end\" fill=\"#94a3b8\" font-size=\"10.5\" font-weight=\"600\">{Escape(regionDrawLabel)}</text>");

        sb.Append("</g>");

        // X Axis ticks & title
        sb.Append($"<text x=\"{Inv(padL)}\" y=\"{Inv(padT + plotH + 16)}\" fill=\"#94a3b8\" font-size=\"11\">{Escape(FormatAxis(minX, culture, percentSuffix))}</text>");
        sb.Append($"<text x=\"{Inv(x0)}\" y=\"{Inv(padT + plotH + 16)}\" text-anchor=\"middle\" fill=\"#cbd5e1\" font-size=\"11\" font-weight=\"600\">{Escape(FormatAxis(0.0, culture, percentSuffix))}</text>");
        sb.Append($"<text x=\"{Inv(padL + plotW)}\" y=\"{Inv(padT + plotH + 16)}\" text-anchor=\"end\" fill=\"#94a3b8\" font-size=\"11\">{Escape(FormatAxis(maxX, culture, percentSuffix))}</text>");
        sb.Append($"<text x=\"{Inv(padL + plotW * 0.5)}\" y=\"{Inv(height - 7)}\" text-anchor=\"middle\" fill=\"#c6ff00\" font-size=\"11.5\" font-weight=\"700\">{Escape(axisXLabel)}</text>");

        // Y Axis ticks & title
        sb.Append($"<text x=\"{Inv(padL - 8)}\" y=\"{Inv(padT + 10)}\" text-anchor=\"end\" fill=\"#94a3b8\" font-size=\"11\">{Escape(FormatAxis(maxY, culture, percentSuffix))}</text>");
        sb.Append($"<text x=\"{Inv(padL - 8)}\" y=\"{Inv(y0 + 4)}\" text-anchor=\"end\" fill=\"#cbd5e1\" font-size=\"11\" font-weight=\"600\">{Escape(FormatAxis(0.0, culture, percentSuffix))}</text>");
        sb.Append($"<text x=\"{Inv(padL - 8)}\" y=\"{Inv(padT + plotH)}\" text-anchor=\"end\" fill=\"#94a3b8\" font-size=\"11\">{Escape(FormatAxis(minY, culture, percentSuffix))}</text>");
        sb.Append($"<text x=\"16\" y=\"{Inv(padT + plotH * 0.5)}\" text-anchor=\"middle\" fill=\"#5ae2da\" font-size=\"11.5\" font-weight=\"700\" transform=\"rotate(-90 16 {Inv(padT + plotH * 0.5)})\">{Escape(axisYLabel)}</text>");

        sb.Append("</svg>");
        return sb.ToString();
    }

    private static void AppendConfidenceEllipse(
        StringBuilder sb,
        double meanA,
        double meanB,
        double stdA,
        double stdB,
        double rho,
        double sigmaScale,
        Func<double, double> mapX,
        Func<double, double> mapY,
        string stroke,
        string fill,
        string dashArray,
        double strokeWidth)
    {
        // Parametric exact bivariate ellipse:
        // x(t) = meanA + sigmaScale * stdA * cos(t)
        // y(t) = meanB + sigmaScale * stdB * (rho * cos(t) + sqrt(1 - rho^2) * sin(t))
        const int segments = 48;
        var orth = Math.Sqrt(Math.Max(0.0, 1.0 - rho * rho));
        var pts = new StringBuilder();
        for (var i = 0; i < segments; i++)
        {
            var theta = (2.0 * Math.PI * i) / segments;
            var cos = Math.Cos(theta);
            var sin = Math.Sin(theta);
            var rx = meanA + sigmaScale * stdA * cos;
            var ry = meanB + sigmaScale * stdB * (rho * cos + orth * sin);
            if (i > 0) pts.Append(' ');
            pts.Append(Inv(mapX(rx))).Append(',').Append(Inv(mapY(ry)));
        }

        var dashAttr = string.IsNullOrEmpty(dashArray) ? string.Empty : $" stroke-dasharray=\"{dashArray}\"";
        sb.Append($"<polygon points=\"{pts}\" fill=\"{fill}\" stroke=\"{stroke}\" stroke-width=\"{Inv(strokeWidth)}\"{dashAttr} />");
    }

    private static string BuildSmoothAmbientSilhouette(
        double[] values,
        double max,
        string strokeColor,
        string gradientId)
    {
        const double width = 220;
        const double height = 74;
        const double topPad = 10;
        const double bottomY = height;
        var usableH = height - topPad - 4;
        var stepX = width / Math.Max(1, values.Length - 1);

        var xs = new double[values.Length];
        var ys = new double[values.Length];
        for (var i = 0; i < values.Length; i++)
        {
            xs[i] = i * stepX;
            ys[i] = bottomY - 4 - (values[i] / max) * usableH;
        }

        var linePath = new StringBuilder();
        linePath.Append($"M {Inv(xs[0])},{Inv(ys[0])}");
        for (var i = 0; i < values.Length - 1; i++)
        {
            var midX = (xs[i] + xs[i + 1]) * 0.5;
            var midY = (ys[i] + ys[i + 1]) * 0.5;
            linePath.Append($" Q {Inv(xs[i])},{Inv(ys[i])} {Inv(midX)},{Inv(midY)}");
        }
        linePath.Append($" L {Inv(xs[^1])},{Inv(ys[^1])}");

        var areaPath = $"{linePath} L {Inv(width)},{Inv(bottomY)} L 0,{Inv(bottomY)} Z";

        var sb = new StringBuilder();
        sb.Append($"<svg viewBox=\"0 0 {Inv(width)} {Inv(height)}\" class=\"fm-kpi-wave__svg\" preserveAspectRatio=\"none\" aria-hidden=\"true\" focusable=\"false\">");
        sb.Append("<defs>");
        sb.Append($"<linearGradient id=\"{Escape(gradientId)}\" x1=\"0\" y1=\"0\" x2=\"0\" y2=\"1\">");
        sb.Append($"<stop offset=\"0%\" stop-color=\"{strokeColor}\" stop-opacity=\"0.34\" />");
        sb.Append($"<stop offset=\"100%\" stop-color=\"{strokeColor}\" stop-opacity=\"0.0\" />");
        sb.Append("</linearGradient>");
        sb.Append("</defs>");
        sb.Append($"<path d=\"{areaPath}\" fill=\"url(#{Escape(gradientId)})\" />");
        sb.Append($"<path d=\"{linePath}\" fill=\"none\" stroke=\"{strokeColor}\" stroke-opacity=\"0.78\" stroke-width=\"1.9\" stroke-linecap=\"round\" />");
        sb.Append("</svg>");
        return sb.ToString();
    }

    private static string BuildPolyline(
        IReadOnlyList<double> values,
        int steps,
        double padL,
        double plotW,
        Func<double, double> mapY,
        string color,
        double opacity)
    {
        var pts = new StringBuilder();
        var appended = false;
        for (var s = 0; s < values.Count; s++)
        {
            if (!double.IsFinite(values[s]))
                continue;
            var x = padL + (s / (double)steps) * plotW;
            var y = mapY(values[s]);
            if (appended) pts.Append(' ');
            pts.Append(Inv(x)).Append(',').Append(Inv(y));
            appended = true;
        }
        return appended
            ? $"<polyline fill=\"none\" stroke=\"{color}\" stroke-opacity=\"{Inv(opacity)}\" stroke-width=\"1.8\" points=\"{pts}\" />"
            : string.Empty;
    }

    private static string FormatAxis(double value, CultureInfo culture, string suffix)
    {
        if (!double.IsFinite(value) || Math.Abs(value) < 0.05)
            return $"0{suffix}";

        return value.ToString("+0.#;-0.#;0", culture) + suffix;
    }

    private static string Inv(double value)
        => double.IsFinite(value)
            ? value.ToString("0.###", CultureInfo.InvariantCulture)
            : "0";

    private static string Escape(string value)
        => WebUtility.HtmlEncode(value ?? string.Empty);
}
