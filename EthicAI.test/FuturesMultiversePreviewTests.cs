using System.Reflection;
using BLL.FuturesMultiverse;
using CriptoVersus.Web.Services;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.FileProviders;
using Microsoft.Extensions.Hosting;

namespace EthicAI.test;

public sealed class FuturesMultiversePreviewTests
{
    private static readonly string[] ExpectedPresetKeys =
    [
        "equilibrio-absoluto",
        "vantagem-moderada-a",
        "dominancia-a",
        "vantagem-moderada-b",
        "dominancia-b",
        "ambos-em-queda",
        "ambos-em-alta",
        "alta-volatilidade",
        "baixa-volatilidade",
        "correlacao-positiva-perfeita",
        "correlacao-negativa-perfeita",
        "volatilidade-zero",
        "historico-insuficiente"
    ];

    [Theory]
    [InlineData("Production", true, false)]
    [InlineData("Production", false, false)]
    [InlineData("Staging", true, false)]
    [InlineData("Development", false, false)]
    [InlineData("Development", true, true)]
    public void SecurityGate_AllowsOnlyDevelopmentWhenExplicitlyEnabled(
        string environmentName,
        bool enabledFlag,
        bool expectedAllowed)
    {
        var env = new FakeHostEnvironment { EnvironmentName = environmentName };
        var config = new ConfigurationBuilder()
            .AddInMemoryCollection(new Dictionary<string, string?>
            {
                [FuturesMultiversePreviewOptions.EnabledKey] = enabledFlag ? "true" : "false"
            })
            .Build();
        var options = new FuturesMultiversePreviewOptions { Enabled = enabledFlag };

        Assert.Equal(expectedAllowed, FuturesMultiversePreviewOptions.IsAllowed(config, env));
        Assert.Equal(expectedAllowed, FuturesMultiversePreviewOptions.IsAllowed(options, env));
    }

    [Fact]
    public void PreviewService_ShipsAllThirteenPresetsAndValidatesDiagnosticsAndDeterminism()
    {
        var service = new FuturesMultiversePreviewService();

        Assert.Equal(ExpectedPresetKeys.Length, service.Presets.Count);
        foreach (var key in ExpectedPresetKeys)
            Assert.Contains(service.Presets, p => p.Key == key);

        foreach (var preset in service.Presets)
        {
            var run1 = service.RunSimulation(preset.Parameters);
            var run2 = service.RunSimulation(preset.Parameters);

            Assert.True(run1.DeterminismVerified, preset.Key);
            Assert.True(run1.UniverseSumValid, preset.Key);
            Assert.True(run1.ProbabilitySumValid, preset.Key);
            Assert.Equal(run1.Diagnostic.Result, run2.Diagnostic.Result);

            if (preset.Key == "historico-insuficiente")
            {
                Assert.False(run1.Diagnostic.Result.IsAvailable);
                Assert.Equal("insufficient_historical_data", run1.Diagnostic.Result.UnavailableReason);
                Assert.Null(run1.ForecastDto.Charts);
            }
            else
            {
                Assert.True(run1.Diagnostic.Result.IsAvailable, preset.Key);
                Assert.Equal(101, run1.Diagnostic.RevealCheckpoints.Count);
                Assert.Equal(0, run1.Diagnostic.RevealCheckpoints[0].RevealedUniverses);
                Assert.Equal(run1.Diagnostic.Result.TotalUniverses, run1.Diagnostic.RevealCheckpoints[^1].RevealedUniverses);
                Assert.Equal(run1.Diagnostic.Result.WinsA, run1.Diagnostic.RevealCheckpoints[^1].WinsA);
                Assert.Equal(run1.Diagnostic.Result.WinsB, run1.Diagnostic.RevealCheckpoints[^1].WinsB);
                Assert.Equal(run1.Diagnostic.Result.Draws, run1.Diagnostic.RevealCheckpoints[^1].Draws);
                Assert.NotNull(run1.ForecastDto.Charts);
                Assert.Equal(24, run1.ForecastDto.Charts!.ReturnHistogram.Count);
                Assert.Equal(24, run1.ForecastDto.Charts.SpreadHistogram.Count);
                Assert.Equal(run1.Diagnostic.Result.TotalUniverses, run1.ForecastDto.Charts.ReturnHistogram.Sum(b => b.CountA));
                Assert.Equal(run1.Diagnostic.Result.TotalUniverses, run1.ForecastDto.Charts.ReturnHistogram.Sum(b => b.CountB));
                Assert.Equal(run1.Diagnostic.Result.TotalUniverses, run1.ForecastDto.Charts.SpreadHistogram.Sum(b => b.Count));
                Assert.Equal(12, run1.ForecastDto.Charts.IllustrativePaths.Count);
            }
        }
    }

    [Fact]
    public void PreviewService_PresetRegimesMatchMathematicalExpectations()
    {
        var service = new FuturesMultiversePreviewService();

        var balanced = service.RunSimulation(service.GetPresetOrDefault("equilibrio-absoluto").Parameters).Diagnostic.Result;
        Assert.True(balanced.IsBalanced);
        Assert.Null(balanced.Favorite);

        var domA = service.RunSimulation(service.GetPresetOrDefault("dominancia-a").Parameters).Diagnostic.Result;
        Assert.Equal("SKY", domA.Favorite);
        Assert.True(domA.WinsA > domA.WinsB * 2);

        var domB = service.RunSimulation(service.GetPresetOrDefault("dominancia-b").Parameters).Diagnostic.Result;
        Assert.Equal("QTUM", domB.Favorite);
        Assert.True(domB.WinsB > domB.WinsA * 2);

        var bothDown = service.RunSimulation(service.GetPresetOrDefault("ambos-em-queda").Parameters).Diagnostic.Result;
        Assert.True(bothDown.ProjectedMeanReturnAPercent < 0m);
        Assert.True(bothDown.ProjectedMeanReturnBPercent < 0m);
        Assert.True(bothDown.WinsA > bothDown.WinsB);

        var bothUp = service.RunSimulation(service.GetPresetOrDefault("ambos-em-alta").Parameters).Diagnostic.Result;
        Assert.True(bothUp.ProjectedMeanReturnAPercent > 0m);
        Assert.True(bothUp.ProjectedMeanReturnBPercent > 0m);
        Assert.True(bothUp.WinsA > bothUp.WinsB);

        var posCorr = service.RunSimulation(service.GetPresetOrDefault("correlacao-positiva-perfeita").Parameters).Diagnostic.Result;
        Assert.Equal(1.0, posCorr.Correlation, precision: 6);
        Assert.Equal(posCorr.TotalUniverses, posCorr.Draws);

        var negCorr = service.RunSimulation(service.GetPresetOrDefault("correlacao-negativa-perfeita").Parameters).Diagnostic.Result;
        Assert.Equal(-1.0, negCorr.Correlation, precision: 6);
        Assert.True(negCorr.Draws < negCorr.TotalUniverses * 0.10);

        var zeroVol = service.RunSimulation(service.GetPresetOrDefault("volatilidade-zero").Parameters).Diagnostic.Result;
        Assert.Equal(0.0, zeroVol.VolatilityA);
        Assert.Equal(0.0, zeroVol.VolatilityB);
        Assert.Equal(zeroVol.TotalUniverses, zeroVol.Draws);
        Assert.True(double.IsFinite(zeroVol.ProbabilityDraw));
    }

    [Fact]
    public void PreviewService_SyntheticCandlesModeEstimatesExpectedStatisticsWithoutDataLeakage()
    {
        var service = new FuturesMultiversePreviewService();
        var input = new MultiversePreviewParameters
        {
            Mode = MultiversePreviewMode.SyntheticCandles,
            AssetAName = "Bitcoin",
            AssetASymbol = "BTC",
            AssetBName = "Solana",
            AssetBSymbol = "SOL",
            InitialPriceA = 90_000m,
            InitialPriceB = 180m,
            MeanLogReturnPerMinuteAPercent = 0.015,
            MeanLogReturnPerMinuteBPercent = -0.005,
            VolatilityPerMinuteAPercent = 0.24,
            VolatilityPerMinuteBPercent = 0.28,
            Correlation = 0.55,
            HistoricalWindowMinutes = 1440,
            Seed = 998877L
        };

        var run = service.RunSimulation(input);

        Assert.True(run.Diagnostic.Result.IsAvailable);
        Assert.True(run.DeterminismVerified);
        Assert.Equal(1439, run.Diagnostic.Result.AlignedSampleCount);
        Assert.Equal(0.55, run.Diagnostic.Result.Correlation, precision: 4);
        Assert.All(run.SyntheticSeriesA, obs => Assert.True(obs.CloseTimeUtc <= FuturesMultiversePreviewService.DefaultReferenceAsOfUtc));
        Assert.All(run.SyntheticSeriesB, obs => Assert.True(obs.CloseTimeUtc <= FuturesMultiversePreviewService.DefaultReferenceAsOfUtc));
    }

    [Fact]
    public void SandboxPage_ExcludedFromSitemapAndCompletelyIsolatedFromApiWorkerAndDb()
    {
        var routes = new RouteLocalizationService(new AppCultureService());
        var samplePaths = SitemapRouteAuditor.BuildCatalogSamplePaths(routes);
        Assert.DoesNotContain(samplePaths, path => path.Contains("futures-multiverse-preview", StringComparison.OrdinalIgnoreCase));

        Assert.Contains(
            SitemapRouteCatalog.ExcludedRoutes,
            e => e.Kind == SitemapExclusionKind.Diagnostic
                 && e.RouteShapes.Contains("/dev/futures-multiverse-preview", StringComparer.Ordinal));

        var templates = RazorRouteScanner.GetPageRouteTemplates();
        var audit = SitemapRouteAuditor.Audit(templates, routes);
        Assert.DoesNotContain(audit.UnregisteredTemplates, t => t.Contains("futures-multiverse-preview", StringComparison.OrdinalIgnoreCase));

        var pageType = Assembly.Load("CriptoVersus.Web").GetTypes()
            .Single(t => t.Name == "FuturesMultiversePreviewPage");
        Assert.Contains(typeof(IAsyncDisposable), pageType.GetInterfaces());

        var webRoot = Path.Combine(RazorRouteScanner.FindCriptoVersusRoot(), "CriptoVersus");
        var razor = File.ReadAllText(Path.Combine(webRoot, "Components", "Pages", "Dev", "FuturesMultiversePreviewPage.razor"));
        var css = File.ReadAllText(Path.Combine(webRoot, "Components", "Pages", "Dev", "FuturesMultiversePreviewPage.razor.css"));

        Assert.Contains("@page \"/dev/futures-multiverse-preview\"", razor);
        Assert.Contains("@layout BlankLayout", razor);
        Assert.Contains("noindex,nofollow,noarchive", razor);
        Assert.Contains("<FuturesMultiverseCharts", razor);
        Assert.DoesNotContain("BuildReturnHistogramSvg", razor);
        Assert.DoesNotContain("BuildSpreadHistogramSvg", razor);
        Assert.DoesNotContain("BuildIllustrativePathsSvg", razor);
        Assert.DoesNotContain("CriptoVersusApiClient", razor);
        Assert.DoesNotContain("DashboardHubClient", razor);
        Assert.DoesNotContain("EthicAIDbContext", razor);
        Assert.Contains("#c1f20f", css, StringComparison.OrdinalIgnoreCase);
        Assert.Contains("#185957", css, StringComparison.OrdinalIgnoreCase);
        Assert.Contains("#737a82", css, StringComparison.OrdinalIgnoreCase);
    }

    private sealed class FakeHostEnvironment : IHostEnvironment
    {
        public string EnvironmentName { get; set; } = Environments.Development;
        public string ApplicationName { get; set; } = "CriptoVersus.Web";
        public string ContentRootPath { get; set; } = string.Empty;
        public IFileProvider ContentRootFileProvider { get; set; } = new NullFileProvider();
    }
}
