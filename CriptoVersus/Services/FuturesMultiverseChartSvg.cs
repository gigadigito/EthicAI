using System.Globalization;
using System.Net;
using System.Text;
using DTOs;

namespace CriptoVersus.Web.Services;

/// <summary>
/// Shared inline-SVG renderers for the Futures Multiverse analytical charts (terminal return
/// histogram, relative spread histogram, and illustrative GBM trajectories). Extracted from the
/// DEV sandbox so production and sandbox render the exact same geometry; every human-readable
/// label is passed in already localized and every axis number is formatted with the caller's
/// culture. Geometry constants stay in invariant notation.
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
        const double height = 210;
        const double padL = 42;
        const double padR = 14;
        const double padT = 14;
        const double padB = 30;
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
        var barW = Math.Max(2.0, barGroupW * 0.40);

        var sb = new StringBuilder();
        sb.Append($"<svg viewBox=\"0 0 {Inv(width)} {Inv(height)}\" class=\"fm-charts__svg\" style=\"width:100%;height:auto;display:block\" role=\"img\" aria-label=\"{Escape(ariaLabel)}\">");

        // Horizontal subtle guides
        for (var g = 1; g <= 3; g++)
        {
            var gy = padT + plotH * (1.0 - g / 4.0);
            sb.Append($"<line x1=\"{Inv(padL)}\" y1=\"{Inv(gy)}\" x2=\"{Inv(width - padR)}\" y2=\"{Inv(gy)}\" stroke=\"rgba(243,245,247,0.08)\" stroke-width=\"1\" />");
        }

        // Zero return reference line at its true mathematical X coordinate
        double? zeroX = null;
        if (minVal <= 0.0 && maxVal >= 0.0 && maxVal > minVal)
        {
            var zx = padL + ((0.0 - minVal) / (maxVal - minVal)) * plotW;
            zeroX = zx;
            sb.Append($"<line x1=\"{Inv(zx)}\" y1=\"{Inv(padT)}\" x2=\"{Inv(zx)}\" y2=\"{Inv(padT + plotH)}\" stroke=\"rgba(243,245,247,0.35)\" stroke-dasharray=\"4 3\" stroke-width=\"1.2\" />");
        }

        for (var i = 0; i < bins.Count; i++)
        {
            var bin = bins[i];
            var gx = padL + i * barGroupW;
            var hA = (Math.Max(0, bin.CountA) / (double)maxCount) * plotH;
            var hB = (Math.Max(0, bin.CountB) / (double)maxCount) * plotH;

            sb.Append($"<rect x=\"{Inv(gx + 1)}\" y=\"{Inv(padT + plotH - hA)}\" width=\"{Inv(barW)}\" height=\"{Inv(Math.Max(0, hA))}\" rx=\"1.5\" fill=\"#c1f20f\" fill-opacity=\"0.86\" />");
            sb.Append($"<rect x=\"{Inv(gx + 1 + barW + 1)}\" y=\"{Inv(padT + plotH - hB)}\" width=\"{Inv(barW)}\" height=\"{Inv(Math.Max(0, hB))}\" rx=\"1.5\" fill=\"#5ae2da\" fill-opacity=\"0.78\" />");
        }

        sb.Append($"<line x1=\"{Inv(padL)}\" y1=\"{Inv(padT + plotH)}\" x2=\"{Inv(width - padR)}\" y2=\"{Inv(padT + plotH)}\" stroke=\"rgba(243,245,247,0.28)\" />");
        sb.Append($"<text x=\"{Inv(padL)}\" y=\"{Inv(height - 9)}\" fill=\"#97a4b5\" font-size=\"11\">{Escape(FormatAxis(minVal, culture, percentSuffix))}</text>");

        var showZeroLabel = zeroX.HasValue
            && zeroX.Value >= padL + plotW * 0.16
            && zeroX.Value <= padL + plotW * 0.84;
        var midX = showZeroLabel ? zeroX!.Value : padL + plotW * 0.5;
        var midVal = showZeroLabel ? 0.0 : (minVal + maxVal) * 0.5;
        sb.Append($"<text x=\"{Inv(midX)}\" y=\"{Inv(height - 9)}\" text-anchor=\"middle\" fill=\"#97a4b5\" font-size=\"11\">{Escape(FormatAxis(midVal, culture, percentSuffix))}</text>");

        sb.Append($"<text x=\"{Inv(width - padR)}\" y=\"{Inv(height - 9)}\" text-anchor=\"end\" fill=\"#97a4b5\" font-size=\"11\">{Escape(FormatAxis(maxVal, culture, percentSuffix))}</text>");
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
        const double height = 210;
        const double padL = 42;
        const double padR = 14;
        const double padT = 14;
        const double padB = 30;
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
            sb.Append($"<line x1=\"{Inv(padL)}\" y1=\"{Inv(gy)}\" x2=\"{Inv(width - padR)}\" y2=\"{Inv(gy)}\" stroke=\"rgba(243,245,247,0.08)\" stroke-width=\"1\" />");
        }

        // Highlight draw band [-margin, +margin] and its exact boundaries
        if (maxVal > minVal && margin > 0)
        {
            var xLeft = padL + Math.Clamp((-margin - minVal) / (maxVal - minVal), 0.0, 1.0) * plotW;
            var xRight = padL + Math.Clamp((margin - minVal) / (maxVal - minVal), 0.0, 1.0) * plotW;
            if (xRight > xLeft)
            {
                sb.Append($"<rect x=\"{Inv(xLeft)}\" y=\"{Inv(padT)}\" width=\"{Inv(xRight - xLeft)}\" height=\"{Inv(plotH)}\" fill=\"rgba(115,122,130,0.20)\" />");
                if (xLeft > padL + 0.5 && xLeft < width - padR - 0.5)
                    sb.Append($"<line x1=\"{Inv(xLeft)}\" y1=\"{Inv(padT)}\" x2=\"{Inv(xLeft)}\" y2=\"{Inv(padT + plotH)}\" stroke=\"rgba(115,122,130,0.48)\" stroke-dasharray=\"3 3\" stroke-width=\"1\" />");
                if (xRight > padL + 0.5 && xRight < width - padR - 0.5)
                    sb.Append($"<line x1=\"{Inv(xRight)}\" y1=\"{Inv(padT)}\" x2=\"{Inv(xRight)}\" y2=\"{Inv(padT + plotH)}\" stroke=\"rgba(115,122,130,0.48)\" stroke-dasharray=\"3 3\" stroke-width=\"1\" />");
            }
        }

        // Zero spread reference line at its true mathematical X coordinate
        double? zeroX = null;
        if (minVal <= 0.0 && maxVal >= 0.0 && maxVal > minVal)
        {
            var zx = padL + ((0.0 - minVal) / (maxVal - minVal)) * plotW;
            zeroX = zx;
            sb.Append($"<line x1=\"{Inv(zx)}\" y1=\"{Inv(padT)}\" x2=\"{Inv(zx)}\" y2=\"{Inv(padT + plotH)}\" stroke=\"rgba(243,245,247,0.35)\" stroke-dasharray=\"4 3\" stroke-width=\"1.2\" />");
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
            sb.Append($"<rect x=\"{Inv(gx)}\" y=\"{Inv(padT + plotH - h)}\" width=\"{Inv(barW)}\" height=\"{Inv(Math.Max(0, h))}\" rx=\"2\" fill=\"{fill}\" fill-opacity=\"0.88\" />");
        }

        sb.Append($"<line x1=\"{Inv(padL)}\" y1=\"{Inv(padT + plotH)}\" x2=\"{Inv(width - padR)}\" y2=\"{Inv(padT + plotH)}\" stroke=\"rgba(243,245,247,0.28)\" />");
        sb.Append($"<text x=\"{Inv(padL)}\" y=\"{Inv(height - 9)}\" fill=\"#97a4b5\" font-size=\"11\">{Escape(FormatAxis(minVal, culture, pointsSuffix))}</text>");

        var showZeroLabel = zeroX.HasValue
            && zeroX.Value >= padL + plotW * 0.16
            && zeroX.Value <= padL + plotW * 0.84;
        var midX = showZeroLabel ? zeroX!.Value : padL + plotW * 0.5;
        var midVal = showZeroLabel ? 0.0 : (minVal + maxVal) * 0.5;
        sb.Append($"<text x=\"{Inv(midX)}\" y=\"{Inv(height - 9)}\" text-anchor=\"middle\" fill=\"#97a4b5\" font-size=\"11\">{Escape(FormatAxis(midVal, culture, pointsSuffix))}</text>");

        sb.Append($"<text x=\"{Inv(width - padR)}\" y=\"{Inv(height - 9)}\" text-anchor=\"end\" fill=\"#97a4b5\" font-size=\"11\">{Escape(FormatAxis(maxVal, culture, pointsSuffix))}</text>");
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
        sb.Append($"<line x1=\"{Inv(padL)}\" y1=\"{Inv(padT)}\" x2=\"{Inv(width - padR)}\" y2=\"{Inv(padT)}\" stroke=\"rgba(243,245,247,0.08)\" stroke-width=\"1\" />");
        sb.Append($"<line x1=\"{Inv(padL)}\" y1=\"{Inv(padT + plotH)}\" x2=\"{Inv(width - padR)}\" y2=\"{Inv(padT + plotH)}\" stroke=\"rgba(243,245,247,0.08)\" stroke-width=\"1\" />");

        var yZero = MapY(0.0);
        sb.Append($"<line x1=\"{Inv(padL)}\" y1=\"{Inv(yZero)}\" x2=\"{Inv(width - padR)}\" y2=\"{Inv(yZero)}\" stroke=\"rgba(243,245,247,0.34)\" stroke-dasharray=\"5 4\" stroke-width=\"1.2\" />");

        foreach (var path in paths)
        {
            if (path is null) continue;
            if (path.ReturnPercentSeriesB is { Count: > 0 })
                sb.Append(BuildPolyline(path.ReturnPercentSeriesB, pathSteps, padL, plotW, MapY, "#5ae2da", 0.55));
            if (path.ReturnPercentSeriesA is { Count: > 0 })
                sb.Append(BuildPolyline(path.ReturnPercentSeriesA, pathSteps, padL, plotW, MapY, "#c1f20f", 0.72));
        }

        sb.Append($"<line x1=\"{Inv(width - padR)}\" y1=\"{Inv(padT)}\" x2=\"{Inv(width - padR)}\" y2=\"{Inv(padT + plotH)}\" stroke=\"rgba(243,245,247,0.22)\" />");
        sb.Append($"<text x=\"{Inv(padL - 8)}\" y=\"{Inv(padT + 10)}\" text-anchor=\"end\" fill=\"#97a4b5\" font-size=\"11\">{Escape(FormatAxis(maxVal, culture, percentSuffix))}</text>");
        sb.Append($"<text x=\"{Inv(padL - 8)}\" y=\"{Inv(yZero + 4)}\" text-anchor=\"end\" fill=\"#c2ccd9\" font-size=\"11\">{Escape(FormatAxis(0.0, culture, percentSuffix))}</text>");
        sb.Append($"<text x=\"{Inv(padL - 8)}\" y=\"{Inv(padT + plotH)}\" text-anchor=\"end\" fill=\"#97a4b5\" font-size=\"11\">{Escape(FormatAxis(minVal, culture, percentSuffix))}</text>");
        sb.Append($"<text x=\"{Inv(padL)}\" y=\"{Inv(height - 8)}\" fill=\"#97a4b5\" font-size=\"11\">{Escape(startLabel)}</text>");
        sb.Append($"<text x=\"{Inv(width - padR)}\" y=\"{Inv(height - 8)}\" text-anchor=\"end\" fill=\"#97a4b5\" font-size=\"11\">{Escape(endLabel)}</text>");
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
