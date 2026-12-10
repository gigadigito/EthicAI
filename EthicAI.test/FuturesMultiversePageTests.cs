using System.Globalization;
using System.Reflection;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;
using BLL.FuturesMultiverse;
using CriptoVersus.Web.Services;
using DTOs;
using Microsoft.AspNetCore.Components;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Http;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.FileProviders;
using Microsoft.Extensions.Logging.Abstractions;

namespace EthicAI.test;

public sealed class FuturesMultiversePageTests
{
    private static readonly string[] RouteCultures = ["en", "pt", "zh", "es", "fr", "de", "it", "ja", "hi"];
    private static readonly string[] CultureCodes = ["en-US", "pt-BR", "zh-CN", "es-ES", "fr-FR", "de-DE", "it-IT", "ja-JP", "hi-IN"];
    private static readonly Regex PlaceholderRegex = new(@"\{(\d+)\}", RegexOptions.Compiled);

    [Theory]
    [InlineData(5900, 3600, 500, 59, 36, 5)]
    [InlineData(3333, 3333, 3334, 33, 33, 34)]
    [InlineData(0, 0, 10000, 0, 0, 100)]
    [InlineData(1, 1, 9998, 0, 0, 100)]
    [InlineData(9999, 1, 0, 100, 0, 0)]
    [InlineData(0, 0, 0, 0, 0, 100)]
    public void DotGridAllocator_LargestRemainderSumsTo100(
        int winsA,
        int winsB,
        int draws,
        int expectedDotsA,
        int expectedDotsB,
        int expectedDotsDraw)
    {
        var allocation = MultiverseDotGridAllocator.AllocateDots(winsA, winsB, draws);

        Assert.Equal(100, allocation.Total);
        Assert.Equal(expectedDotsA, allocation.DotsA);
        Assert.Equal(expectedDotsB, allocation.DotsB);
        Assert.Equal(expectedDotsDraw, allocation.DotsDraw);
    }

    [Fact]
    public void DotGridAllocator_BuildDeterministicGrid_InterleavesAndPreservesCounts()
    {
        var ranks = new HashSet<int>();
        for (var r = 0; r < MultiverseDotGridAllocator.Rows; r++)
        {
            for (var c = 0; c < MultiverseDotGridAllocator.Columns; c++)
            {
                ranks.Add(MultiverseDotGridAllocator.CellRank(r, c));
            }
        }
        Assert.Equal(100, ranks.Count);
        Assert.Equal(0, ranks.Min());
        Assert.Equal(99, ranks.Max());

        var grid1 = MultiverseDotGridAllocator.BuildDeterministicGrid(5900, 3600, 500);
        var grid2 = MultiverseDotGridAllocator.BuildDeterministicGrid(5900, 3600, 500);

        Assert.Equal(100, grid1.Length);
        Assert.Equal(grid1, grid2);
        Assert.Equal(59, grid1.Count(x => x == MultiverseOutcome.AssetA));
        Assert.Equal(36, grid1.Count(x => x == MultiverseOutcome.AssetB));
        Assert.Equal(5, grid1.Count(x => x == MultiverseOutcome.Draw));

        // Outcomes are spread across all 5 rows (no whole row clustered as a single color when balanced).
        for (var row = 0; row < MultiverseDotGridAllocator.Rows; row++)
        {
            var slice = grid1.Skip(row * 20).Take(20).ToArray();
            Assert.Contains(MultiverseOutcome.AssetA, slice);
            Assert.Contains(MultiverseOutcome.AssetB, slice);
        }

        // Small 1% probability shift changes only the exact 1% dot delta rather than reshuffling everything.
        var shifted = MultiverseDotGridAllocator.BuildDeterministicGrid(6000, 3500, 500);
        var diffCount = grid1.Zip(shifted).Count(pair => pair.First != pair.Second);
        Assert.InRange(diffCount, 1, 2);
    }

    [Fact]
    public void FuturesMultiverseRoutes_ExistForEverySupportedCulture()
    {
        var page = Assembly.Load("CriptoVersus.Web").GetTypes()
            .Single(t => t.Name == "FuturesMultiversePage");
        var routes = page.GetCustomAttributes(typeof(RouteAttribute), false)
            .Cast<RouteAttribute>()
            .Select(r => r.Template)
            .ToHashSet(StringComparer.Ordinal);
        var localizer = new RouteLocalizationService(new AppCultureService());

        Assert.Contains("/tv/futures-multiverso/{MatchId:int}/{Slug}", routes);
        foreach (var culture in RouteCultures)
        {
            Assert.Contains($"/{culture}/tv/futures-multiverso/{{MatchId:int}}/{{Slug}}", routes);
            Assert.Equal(
                $"/{culture}/tv/futures-multiverso/47537/sky-vs-qtum",
                localizer.BuildFuturesMultiversePath(culture, 47537, "sky-vs-qtum"));
        }

        Assert.Equal(
            "/pt/tv/futures-multiverso/47537/sky-vs-qtum",
            localizer.BuildLocalizedPathForCurrentPage("pt", "/en/tv/futures-multiverso/47537/sky-vs-qtum"));
        Assert.Equal(
            "/en/tv/futures-multiverso/47537/sky-vs-qtum",
            localizer.BuildLocalizedPathForCurrentPage("en", "/tv/futures-multiverso/47537/sky-vs-qtum"));
    }

    [Fact]
    public async Task MatchRouteRedirectResolver_NormalizesCultureAndCanonicalSlug()
    {
        var cultures = new AppCultureService();
        var resolver = new MatchRouteRedirectResolver();
        var slugHelper = new MatchSlugHelper();
        var localizer = new RouteLocalizationService(cultures);
        var lookup = new FakeMatchLookup("sky-vs-qtum");

        var cultureless = await resolver.ResolveRedirectPathAsync(
            "/tv/futures-multiverso/47537/sky-vs-qtum",
            null,
            BuildHttpContext("/tv/futures-multiverso/47537/sky-vs-qtum"),
            cultures,
            lookup,
            slugHelper,
            localizer);
        Assert.Equal("/en/tv/futures-multiverso/47537/sky-vs-qtum", cultureless);

        var wrongSlug = await resolver.ResolveRedirectPathAsync(
            "/pt/tv/futures-multiverso/47537/old-slug",
            null,
            BuildHttpContext("/pt/tv/futures-multiverso/47537/old-slug"),
            cultures,
            lookup,
            slugHelper,
            localizer);
        Assert.Equal("/pt/tv/futures-multiverso/47537/sky-vs-qtum", wrongSlug);

        var alreadyCanonical = await resolver.ResolveRedirectPathAsync(
            "/en/tv/futures-multiverso/47537/sky-vs-qtum",
            null,
            BuildHttpContext("/en/tv/futures-multiverso/47537/sky-vs-qtum"),
            cultures,
            lookup,
            slugHelper,
            localizer);
        Assert.Null(alreadyCanonical);
    }

    [Fact]
    public void MatchSeoService_BuildsExactMultiverseMetadataWithoutFinancialPromises()
    {
        var seo = CreateSeoService();
        var match = new MatchDto
        {
            MatchId = 47537,
            TeamA = "SKYUSDT",
            TeamB = "QTUMUSDT",
            Status = "Ongoing"
        };

        var meta = seo.BuildExperienceMetadata(match, "sky-vs-qtum", "en", MatchExperienceSeo.FuturesMultiverse);

        Assert.Equal("SKY vs QTUM — 90-Minute Crypto Multiverse | CriptoVersus", meta.Title);
        Assert.Equal(
            "Explore 10,000 simulated futures for SKY vs QTUM using Monte Carlo simulations and relative cryptocurrency performance projections.",
            meta.Description);
        Assert.Equal("https://www.criptoversus.com/en/tv/futures-multiverso/47537/sky-vs-qtum", meta.CanonicalUrl);
        Assert.Equal(9, meta.AlternateLinks.Count);
        Assert.Contains(meta.AlternateLinks, l => l.HrefLang == "pt-BR" && l.Href == "https://www.criptoversus.com/pt/tv/futures-multiverso/47537/sky-vs-qtum");
        Assert.Contains("Monte Carlo", meta.Keywords, StringComparison.OrdinalIgnoreCase);
        Assert.Contains("\"SportsEvent\"", meta.StructuredDataMarkup, StringComparison.Ordinal);
        Assert.Contains("EventInProgress", meta.StructuredDataMarkup, StringComparison.Ordinal);
        Assert.DoesNotContain("guaranteed", meta.Description, StringComparison.OrdinalIgnoreCase);
        Assert.DoesNotContain("financial advice", meta.Description, StringComparison.OrdinalIgnoreCase);

        var completedMatch = new MatchDto
        {
            MatchId = 47537,
            TeamA = "SKYUSDT",
            TeamB = "QTUMUSDT",
            Status = "Completed",
            EndTime = new DateTime(2026, 11, 20, 14, 0, 0, DateTimeKind.Utc)
        };
        var completedMeta = seo.BuildExperienceMetadata(completedMatch, "sky-vs-qtum", "pt", MatchExperienceSeo.FuturesMultiverse);
        Assert.Contains("SKY vs QTUM", completedMeta.Title);
        Assert.Contains("EventCompleted", completedMeta.StructuredDataMarkup, StringComparison.Ordinal);

        var pendingMeta = seo.BuildExperienceMetadata(
            new MatchDto { MatchId = 47537, TeamA = "SKYUSDT", TeamB = "QTUMUSDT", Status = "Pending" },
            "sky-vs-qtum",
            "ja",
            MatchExperienceSeo.FuturesMultiverse);
        Assert.Contains("SKY vs QTUM", pendingMeta.Title);
        Assert.Contains("EventScheduled", pendingMeta.StructuredDataMarkup, StringComparison.Ordinal);

        var backtestMeta = seo.BuildExperienceMetadata(
            completedMatch,
            "sky-vs-qtum",
            "de",
            MatchExperienceSeo.FuturesMultiverse,
            isBacktest: true);
        Assert.Contains("Backtest", backtestMeta.Title, StringComparison.OrdinalIgnoreCase);
    }

    [Fact]
    public void SitemapCatalogAndAuditor_CoversAllFuturesMultiverseRoutes()
    {
        var routes = new RouteLocalizationService(new AppCultureService());
        var templates = RazorRouteScanner.GetPageRouteTemplates();
        var audit = SitemapRouteAuditor.Audit(templates, routes);

        Assert.Contains(SitemapRouteCatalog.MatchFamilies, f => f.Key == "futures-multiverse");
        Assert.DoesNotContain(audit.UnregisteredTemplates, t => t.Contains("futures-multiverso", StringComparison.OrdinalIgnoreCase));
        Assert.DoesNotContain(audit.CatalogPathsWithoutPage, p => p.Contains("futures-multiverso", StringComparison.OrdinalIgnoreCase));
    }

    [Fact]
    public void Translations_AllNineCulturesContainCompleteFuturesMultiverseKeys()
    {
        var root = Path.Combine(RazorRouteScanner.FindCriptoVersusRoot(), "CriptoVersus");
        var enJson = JsonNode.Parse(File.ReadAllText(Path.Combine(root, "i18n.en-US.json")))!;
        var enSection = enJson["futuresMultiverse"]!.AsObject();
        var expectedKeys = enSection.Select(kvp => kvp.Key).ToArray();

        Assert.True(expectedKeys.Length >= 100, $"Expected >= 100 flat keys, got {expectedKeys.Length}");

        var enPlaceholders = enSection.ToDictionary(
            kvp => kvp.Key,
            kvp => ExtractPlaceholders(kvp.Value!.GetValue<string>()));

        foreach (var culture in CultureCodes)
        {
            var json = JsonNode.Parse(File.ReadAllText(Path.Combine(root, $"i18n.{culture}.json")));
            var block = json?["futuresMultiverse"]?.AsObject();
            Assert.NotNull(block);
            Assert.Equal(expectedKeys.Length, block!.Count);

            foreach (var key in expectedKeys)
            {
                var value = block![key]?.GetValue<string>();
                Assert.False(string.IsNullOrWhiteSpace(value), $"{culture}: futuresMultiverse.{key}");
                Assert.Equal(enPlaceholders[key], ExtractPlaceholders(value!));
            }
        }
    }

    [Fact]
    public void Translations_EveryRazorMultiverseKeyResolvesInAllNineCulturesViaLocalizationService()
    {
        var webRoot = Path.Combine(RazorRouteScanner.FindCriptoVersusRoot(), "CriptoVersus");
        var razorFiles = new[]
        {
            Path.Combine(webRoot, "Components", "Pages", "Internet", "FuturesMultiversePage.razor"),
            Path.Combine(webRoot, "Components", "Shared", "FuturesMultiverseStage.razor"),
            Path.Combine(webRoot, "Components", "Shared", "FuturesMultiverseCharts.razor")
        };

        var keyRegex = new Regex(@"(?<![A-Za-z0-9_])T\(""([A-Za-z0-9_]+)""", RegexOptions.Compiled);
        var referencedKeys = new SortedSet<string>(StringComparer.Ordinal);
        foreach (var file in razorFiles)
        {
            var source = File.ReadAllText(file);
            foreach (Match match in keyRegex.Matches(source))
            {
                referencedKeys.Add(match.Groups[1].Value);
            }
        }

        Assert.True(referencedKeys.Count >= 80, $"Expected >= 80 referenced Razor keys, found {referencedKeys.Count}");

        var appCultureService = new AppCultureService();
        var env = new FakeWebHostEnvironment
        {
            ContentRootPath = webRoot,
            WebRootPath = Path.Combine(webRoot, "wwwroot"),
            EnvironmentName = "Production"
        };
        var localization = new LocalizationService(env, appCultureService, NullLogger<LocalizationService>.Instance);

        var unresolved = new List<string>();
        foreach (var culture in RouteCultures)
        {
            foreach (var key in referencedKeys)
            {
                var fullKey = $"futuresMultiverse.{key}";
                var resolved = localization.T(fullKey, culture);
                if (string.IsNullOrWhiteSpace(resolved) || resolved.StartsWith("futuresMultiverse.", StringComparison.Ordinal))
                {
                    unresolved.Add($"{culture}:{fullKey}=>{resolved}");
                }
            }
        }

        Assert.True(
            unresolved.Count == 0,
            $"Unresolved futuresMultiverse translation keys detected ({unresolved.Count}): {string.Join(", ", unresolved.Take(12))}");
    }

    [Fact]
    public void ComponentAndCss_FollowDisposalAssetPaletteAndResponsiveStandards()
    {
        var pageType = Assembly.Load("CriptoVersus.Web").GetTypes()
            .Single(t => t.Name == "FuturesMultiversePage");
        var stageType = Assembly.Load("CriptoVersus.Web").GetTypes()
            .Single(t => t.Name == "FuturesMultiverseStage");
        Assert.Contains(typeof(IAsyncDisposable), pageType.GetInterfaces());
        Assert.Contains(typeof(IAsyncDisposable), stageType.GetInterfaces());

        var webRoot = Path.Combine(RazorRouteScanner.FindCriptoVersusRoot(), "CriptoVersus");
        var pageRazor = File.ReadAllText(Path.Combine(webRoot, "Components", "Pages", "Internet", "FuturesMultiversePage.razor"));
        var pageCss = File.ReadAllText(Path.Combine(webRoot, "Components", "Pages", "Internet", "FuturesMultiversePage.razor.css"));
        var stageRazor = File.ReadAllText(Path.Combine(webRoot, "Components", "Shared", "FuturesMultiverseStage.razor"));
        var stageCss = File.ReadAllText(Path.Combine(webRoot, "Components", "Shared", "FuturesMultiverseStage.razor.css"));
        var chartsRazor = File.ReadAllText(Path.Combine(webRoot, "Components", "Shared", "FuturesMultiverseCharts.razor"));
        var chartsCss = File.ReadAllText(Path.Combine(webRoot, "Components", "Shared", "FuturesMultiverseCharts.razor.css"));

        Assert.Contains("<FuturesMultiverseStage", pageRazor);
        Assert.Contains("<FuturesMultiverseCharts", pageRazor);
        Assert.Contains("PersistentComponentState", pageRazor);
        Assert.Contains("data-fm-processing=\"true\"", pageRazor);
        Assert.Contains("ShouldRender()", stageRazor);
        Assert.Contains("data-fm-revealing", stageRazor);
        Assert.Contains("catch (JSDisconnectedException)", stageRazor);
        Assert.Contains("/js/dist/futures-multiverse/multiverse-view.js", stageRazor);
        Assert.DoesNotContain("./js/", pageRazor);
        Assert.DoesNotContain("./js/", stageRazor);
        Assert.DoesNotContain("#f7931a", pageRazor + stageRazor + chartsRazor, StringComparison.OrdinalIgnoreCase);
        Assert.DoesNotContain("#627eea", pageRazor + stageRazor + chartsRazor, StringComparison.OrdinalIgnoreCase);
        Assert.DoesNotContain("fm-orb-breathe", stageCss, StringComparison.OrdinalIgnoreCase);
        Assert.Contains("container-type: inline-size", chartsCss, StringComparison.OrdinalIgnoreCase);

        var postResultIdx = stageRazor.IndexOf("@PostResultContent", StringComparison.Ordinal);
        var favoriteIdx = stageRazor.IndexOf("data-fm=\"favorite-banner\"", StringComparison.Ordinal);
        var outcomeIdx = stageRazor.IndexOf("Forecast.Outcome is", StringComparison.Ordinal);
        Assert.True(favoriteIdx >= 0 && postResultIdx > favoriteIdx && outcomeIdx > postResultIdx);

        var combinedCss = pageCss + "\n" + stageCss + "\n" + chartsCss;
        Assert.Contains("#c1f20f", combinedCss, StringComparison.OrdinalIgnoreCase);
        Assert.Contains("#185957", combinedCss, StringComparison.OrdinalIgnoreCase);
        Assert.Contains("#5ae2da", chartsCss, StringComparison.OrdinalIgnoreCase);
        Assert.Contains("#737a82", combinedCss, StringComparison.OrdinalIgnoreCase);
        Assert.DoesNotContain("#f7931a", combinedCss, StringComparison.OrdinalIgnoreCase);
        Assert.DoesNotContain("#627eea", combinedCss, StringComparison.OrdinalIgnoreCase);
        Assert.Contains("repeat(20, minmax(0, 1fr))", stageCss);
        Assert.Contains("repeat(2, minmax(0, 1fr))", chartsCss);
        Assert.Contains("@media (max-width: 960px)", stageCss);
        Assert.Contains("@media (max-width: 960px)", chartsCss);
        Assert.Contains("@media (max-width: 680px)", combinedCss);
        Assert.Contains("@media (prefers-reduced-motion: reduce)", combinedCss);
    }

    [Fact]
    public void ChartSvg_BuildsConsistentAxesMarginsCulturesAndPalette()
    {
        var service = new FuturesMultiversePreviewService();
        var run = service.RunSimulation(service.GetPresetOrDefault("equilibrio-absoluto").Parameters);
        var charts = run.ForecastDto.Charts!;

        var ptCulture = CultureInfo.GetCultureInfo("pt-BR");
        var enCulture = CultureInfo.GetCultureInfo("en-US");
        var deCulture = CultureInfo.GetCultureInfo("de-DE");

        var returnSvg = FuturesMultiverseChartSvg.BuildReturnHistogram(
            charts.ReturnHistogram,
            ptCulture,
            "Histograma <SKY> & QTUM",
            "%");
        Assert.Contains("role=\"img\"", returnSvg);
        Assert.Contains("Histograma &lt;SKY&gt; &amp; QTUM", returnSvg);
        Assert.Contains("#c1f20f", returnSvg);
        Assert.Contains("#5ae2da", returnSvg);
        Assert.Equal(48, Regex.Matches(returnSvg, "<rect ").Count);
        Assert.DoesNotContain("NaN", returnSvg, StringComparison.Ordinal);
        Assert.DoesNotContain("Infinity", returnSvg, StringComparison.Ordinal);

        var spreadSvg = FuturesMultiverseChartSvg.BuildSpreadHistogram(
            charts.SpreadHistogram,
            (double)run.ForecastDto.MinimumAdvantagePercentagePoints,
            deCulture,
            "Spread",
            " Pp");
        Assert.Contains("#737a82", spreadSvg);
        Assert.Contains("Pp</text>", spreadSvg);
        Assert.DoesNotContain("NaN", spreadSvg, StringComparison.Ordinal);

        // Skewed positive-leaning spread [-1, +11] must position "0 pp" mathematically (around x ~ 88), not blindly at center (x ~ 312).
        var skewedBins = new List<FuturesMultiverseChartSpreadBinDto>
        {
            new() { MinPercentagePoints = -1.0, MaxPercentagePoints = 5.0, Count = 4000, DominantOutcome = "asset_a" },
            new() { MinPercentagePoints = 5.0, MaxPercentagePoints = 11.0, Count = 6000, DominantOutcome = "asset_a" }
        };
        var skewedSvg = FuturesMultiverseChartSvg.BuildSpreadHistogram(skewedBins, 0.2, enCulture, "Skewed", " pp");
        Assert.DoesNotContain("<text x=\"313\"", skewedSvg, StringComparison.Ordinal);
        Assert.DoesNotContain(">0 pp</text>", skewedSvg, StringComparison.Ordinal);

        var pathsSvg = FuturesMultiverseChartSvg.BuildIllustrativePaths(
            charts.IllustrativePaths,
            charts.IllustrativePathSteps,
            enCulture,
            "Paths",
            "0 min",
            "90 min",
            "%");
        Assert.Equal(24, Regex.Matches(pathsSvg, "<polyline ").Count);
        Assert.Contains("0 min</text>", pathsSvg);
        Assert.Contains("90 min</text>", pathsSvg);
        Assert.DoesNotContain("NaN", pathsSvg, StringComparison.Ordinal);

        Assert.Equal(string.Empty, FuturesMultiverseChartSvg.BuildReturnHistogram([], enCulture, "Empty"));
        Assert.Equal(string.Empty, FuturesMultiverseChartSvg.BuildSpreadHistogram([], 0.2, enCulture, "Empty"));
        Assert.Equal(string.Empty, FuturesMultiverseChartSvg.BuildIllustrativePaths([], 18, enCulture, "Empty", "0", "90"));

        var waveA = FuturesMultiverseChartSvg.BuildMiniDensityCurve(charts.ReturnHistogram, true, "#c6ff00", "grad-a");
        var waveB = FuturesMultiverseChartSvg.BuildMiniDensityCurve(charts.ReturnHistogram, false, "#00e5e5", "grad-b");
        var waveDraw = FuturesMultiverseChartSvg.BuildMiniSpreadCurve(charts.SpreadHistogram, "#94a3b8", "grad-draw");
        Assert.Contains("grad-a", waveA);
        Assert.Contains("grad-b", waveB);
        Assert.Contains("grad-draw", waveDraw);
        Assert.DoesNotContain("NaN", waveA + waveB + waveDraw, StringComparison.Ordinal);
        Assert.Equal(string.Empty, FuturesMultiverseChartSvg.BuildMiniDensityCurve(null, true, "#c6ff00", "grad-empty"));
        Assert.Equal(string.Empty, FuturesMultiverseChartSvg.BuildMiniSpreadCurve([], "#94a3b8", "grad-empty"));

        var dispersionSvg = FuturesMultiverseChartSvg.BuildDispersionPlot(
            run.ForecastDto,
            ptCulture,
            "SKY",
            "QTUM",
            "Plano SKY x QTUM",
            "SKY (RA %)",
            "QTUM (RB %)",
            "SKY (D >= e)",
            "QTUM (D <= -e)",
            "Empate",
            "%");
        Assert.Contains("role=\"img\"", dispersionSvg);
        Assert.Contains("SKY (RA %)", dispersionSvg);
        Assert.Contains("QTUM (RB %)", dispersionSvg);
        Assert.DoesNotContain("NaN", dispersionSvg, StringComparison.Ordinal);
        Assert.DoesNotContain("Infinity", dispersionSvg, StringComparison.Ordinal);
        Assert.Equal(string.Empty, FuturesMultiverseChartSvg.BuildDispersionPlot(null, enCulture, "A", "B", "Empty", "X", "Y", "A", "B", "D"));
    }

    private static string[] ExtractPlaceholders(string value)
        => PlaceholderRegex.Matches(value)
            .Select(m => m.Value)
            .Distinct(StringComparer.Ordinal)
            .OrderBy(v => v, StringComparer.Ordinal)
            .ToArray();

    private static DefaultHttpContext BuildHttpContext(string path)
    {
        var ctx = new DefaultHttpContext();
        ctx.Request.Path = path;
        return ctx;
    }

    private static MatchSeoService CreateSeoService()
    {
        var appCultureService = new AppCultureService();
        var config = new ConfigurationBuilder()
            .AddInMemoryCollection(new Dictionary<string, string?>
            {
                ["CriptoVersus:PublicBaseUrl"] = "https://criptoversus.com"
            })
            .Build();

        var webRoot = Path.Combine(RazorRouteScanner.FindCriptoVersusRoot(), "CriptoVersus");
        var env = new FakeWebHostEnvironment
        {
            ContentRootPath = webRoot,
            WebRootPath = Path.Combine(webRoot, "wwwroot"),
            EnvironmentName = "Production"
        };

        var localization = new LocalizationService(env, appCultureService, NullLogger<LocalizationService>.Instance);
        return new MatchSeoService(
            appCultureService,
            config,
            localization,
            new MatchSlugHelper(),
            new RouteLocalizationService(appCultureService),
            new SupportedLanguageCatalog());
    }

    private sealed class FakeMatchLookup(string slug) : IMatchRouteLookupService
    {
        public Task<MatchRouteInfo?> GetMatchRouteAsync(int matchId, CancellationToken cancellationToken = default)
            => Task.FromResult<MatchRouteInfo?>(new MatchRouteInfo(matchId, slug));
    }

    private sealed class FakeWebHostEnvironment : IWebHostEnvironment
    {
        public string ApplicationName { get; set; } = "EthicAI.test";
        public IFileProvider WebRootFileProvider { get; set; } = new NullFileProvider();
        public string WebRootPath { get; set; } = string.Empty;
        public string EnvironmentName { get; set; } = "Production";
        public string ContentRootPath { get; set; } = string.Empty;
        public IFileProvider ContentRootFileProvider { get; set; } = new NullFileProvider();
    }
}
