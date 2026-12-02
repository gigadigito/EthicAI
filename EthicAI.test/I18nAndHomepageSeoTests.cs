using System.Text.Json;
using System.Text.RegularExpressions;
using CriptoVersus.Web.Services;
using Microsoft.JSInterop;

namespace EthicAI.test;

public sealed class I18nAndHomepageSeoTests
{
    private static readonly string[] CultureCodes =
        ["pt-BR", "en-US", "es-ES", "fr-FR", "de-DE", "it-IT", "ja-JP", "zh-CN", "hi-IN"];

    private static readonly Regex PlaceholderRegex = new(@"\{(?:\d+|symbol)\}", RegexOptions.Compiled);

    [Fact]
    public void AllNineTranslationFiles_HaveExactParityZeroDuplicatesAndValidPlaceholders()
    {
        var webRoot = Path.Combine(RazorRouteScanner.FindCriptoVersusRoot(), "CriptoVersus");
        var flattenedByCulture = new Dictionary<string, Dictionary<string, string?>>(StringComparer.Ordinal);

        foreach (var culture in CultureCodes)
        {
            var path = Path.Combine(webRoot, $"i18n.{culture}.json");
            var raw = File.ReadAllText(path);

            using var doc = JsonDocument.Parse(raw);
            Assert.Equal("Multiverse", doc.RootElement.GetProperty("futuresMultiverse").GetProperty("brandTitle").GetString());
            Assert.Equal("ARENA PRESSURE", doc.RootElement.GetProperty("arenaPressure").GetProperty("title").GetString());

            var flat = new Dictionary<string, string?>(StringComparer.Ordinal);
            Flatten(doc.RootElement, string.Empty, flat);
            flattenedByCulture[culture] = flat;
        }

        var baseline = flattenedByCulture["en-US"];
        foreach (var culture in CultureCodes)
        {
            var current = flattenedByCulture[culture];
            var missing = baseline.Keys.Except(current.Keys).ToArray();
            var extra = current.Keys.Except(baseline.Keys).ToArray();

            Assert.True(missing.Length == 0, $"{culture} missing keys: {string.Join(", ", missing)}");
            Assert.True(extra.Length == 0, $"{culture} extra keys: {string.Join(", ", extra)}");

            foreach (var key in baseline.Keys)
            {
                if (!key.StartsWith("publicHome.", StringComparison.Ordinal)
                    && !key.StartsWith("futuresMultiverse.", StringComparison.Ordinal)
                    && !key.StartsWith("arenaPressure.", StringComparison.Ordinal)
                    && !key.StartsWith("tv.pressureGauge.", StringComparison.Ordinal)
                    && !key.StartsWith("nav.", StringComparison.Ordinal))
                {
                    continue;
                }

                var val = current[key];
                Assert.False(string.IsNullOrWhiteSpace(val), $"{culture}: {key} is empty");
                Assert.DoesNotContain("??", val!, StringComparison.Ordinal);

                var expectedPlaceholders = ExtractPlaceholders(baseline[key] ?? string.Empty);
                var actualPlaceholders = ExtractPlaceholders(val!);
                Assert.Equal(expectedPlaceholders, actualPlaceholders);
            }
        }
    }

    [Theory]
    [InlineData("pt-BR", "Multiverso", "Pressão", "Partida")]
    [InlineData("en-US", "Multiverse", "Pressure", "Match")]
    [InlineData("es-ES", "Multiverso", "Presión", "Partida")]
    [InlineData("fr-FR", "Multivers", "Pression", "Match")]
    [InlineData("de-DE", "Multiversum", "Druck", "Match")]
    [InlineData("it-IT", "Multiverso", "Pressione", "Partita")]
    [InlineData("ja-JP", "マルチバース", "圧力", "マッチ")]
    [InlineData("zh-CN", "多重宇宙", "压力", "对战")]
    [InlineData("hi-IN", "मल्टीवर्स", "प्रेशर", "मैच")]
    public void HomepageActionButtonsAndBannerKeys_AreLocalizedAcrossAllNineCultures(
        string culture,
        string expectedMultiverse,
        string expectedPressure,
        string expectedMatch)
    {
        var webRoot = Path.Combine(RazorRouteScanner.FindCriptoVersusRoot(), "CriptoVersus");
        using var doc = JsonDocument.Parse(File.ReadAllText(Path.Combine(webRoot, $"i18n.{culture}.json")));

        var arena = doc.RootElement.GetProperty("publicHome").GetProperty("arena");
        Assert.Equal(expectedMultiverse, arena.GetProperty("multiverse").GetString());
        Assert.Equal(expectedPressure, arena.GetProperty("pressure").GetString());
        Assert.Equal(expectedMatch, arena.GetProperty("match").GetString());
        Assert.Contains("Arena Pressure", arena.GetProperty("pressureAria").GetString(), StringComparison.Ordinal);
        Assert.Contains("Futures Multiverse", arena.GetProperty("multiverseAria").GetString(), StringComparison.Ordinal);

        var home = doc.RootElement.GetProperty("publicHome");
        Assert.False(string.IsNullOrWhiteSpace(home.GetProperty("followedMatch").GetString()));
        Assert.False(string.IsNullOrWhiteSpace(home.GetProperty("live").GetString()));
        Assert.False(string.IsNullOrWhiteSpace(home.GetProperty("continue").GetString()));
        Assert.False(string.IsNullOrWhiteSpace(home.GetProperty("seeResult").GetString()));
        Assert.False(string.IsNullOrWhiteSpace(home.GetProperty("wins").GetString()));
        Assert.False(string.IsNullOrWhiteSpace(home.GetProperty("draw").GetString()));
        Assert.False(string.IsNullOrWhiteSpace(doc.RootElement.GetProperty("nav").GetProperty("toggleMenu").GetString()));

        var gauge = doc.RootElement.GetProperty("tv").GetProperty("pressureGauge");
        Assert.False(string.IsNullOrWhiteSpace(gauge.GetProperty("assetALabel").GetString()));
        Assert.False(string.IsNullOrWhiteSpace(gauge.GetProperty("assetBLabel").GetString()));
        Assert.False(string.IsNullOrWhiteSpace(gauge.GetProperty("liveBadge").GetString()));
    }

    [Theory]
    [InlineData("pt-BR", "/")]
    [InlineData("de-DE", ".")]
    [InlineData("ja-JP", "2026/05/01")]
    [InlineData("zh-CN", "2026/05/01")]
    [InlineData("en-US", "May 1, 2026")]
    public void BrowserTimeZoneService_FormatsDateTimesAccordingToCulture(string culture, string expectedToken)
    {
        var service = new BrowserTimeZoneService(new NoopJsRuntime());
        var sampleUtc = new DateTime(2026, 05, 01, 15, 30, 45, DateTimeKind.Utc);

        var formatted = service.FormatDateTime(sampleUtc, culture, includeSeconds: true);

        Assert.Contains(expectedToken, formatted, StringComparison.Ordinal);
    }

    [Theory]
    [InlineData("pt", "/tv/pressure/42/btc-vs-eth", "/pt/tv/pressure/42/btc-vs-eth")]
    [InlineData("ja", "/en/tv/pressure/42/btc-vs-eth?foo=bar", "/ja/tv/pressure/42/btc-vs-eth?foo=bar")]
    [InlineData("hi", "/tv/pressure/42/btc-vs-eth", "/hi/tv/pressure/42/btc-vs-eth")]
    public void RouteLocalizationService_HandlesArenaPressureRoutes(string targetCulture, string currentPath, string expected)
    {
        var service = new RouteLocalizationService(new AppCultureService());

        Assert.Equal(expected, service.BuildLocalizedPathForCurrentPage(targetCulture, currentPath));
    }

    [Fact]
    public async Task MatchRouteRedirectResolver_CanonicalizesArenaPressureExceptAuthorizedVideoCapture()
    {
        var cultures = new AppCultureService();
        var resolver = new MatchRouteRedirectResolver();
        var slugHelper = new MatchSlugHelper();
        var localizer = new RouteLocalizationService(cultures);
        var lookup = new StubMatchLookup("btc-vs-eth");

        var cultureless = await resolver.ResolveRedirectPathAsync(
            "/tv/pressure/42/btc-vs-eth",
            null,
            BuildContext("/tv/pressure/42/btc-vs-eth"),
            cultures,
            lookup,
            slugHelper,
            localizer);
        Assert.Equal("/en/tv/pressure/42/btc-vs-eth", cultureless);

        var wrongSlug = await resolver.ResolveRedirectPathAsync(
            "/pt/tv/pressure/42/old-slug",
            null,
            BuildContext("/pt/tv/pressure/42/old-slug"),
            cultures,
            lookup,
            slugHelper,
            localizer);
        Assert.Equal("/pt/tv/pressure/42/btc-vs-eth", wrongSlug);

        var captureBypass = await resolver.ResolveRedirectPathAsync(
            "/en/tv/pressure/42/match",
            "?mode=videoCapture&speed=4",
            BuildContext("/en/tv/pressure/42/match"),
            cultures,
            lookup,
            slugHelper,
            localizer);
        Assert.Null(captureBypass);
    }

    [Fact]
    public void ExperiencePages_DoNotDuplicateHreflangAlongsideMainLayout()
    {
        var webRoot = Path.Combine(RazorRouteScanner.FindCriptoVersusRoot(), "CriptoVersus");
        var appRazor = File.ReadAllText(Path.Combine(webRoot, "Components", "App.razor"));
        var alternatesRazor = File.ReadAllText(Path.Combine(webRoot, "Components", "Shared", "LocalizedSeoAlternates.razor"));
        var basicSeoHead = File.ReadAllText(Path.Combine(webRoot, "Components", "Shared", "BasicSeoHead.razor"));
        var fmPage = File.ReadAllText(Path.Combine(webRoot, "Components", "Pages", "Internet", "FuturesMultiversePage.razor"));
        var apPage = File.ReadAllText(Path.Combine(webRoot, "Components", "Pages", "Internet", "ArenaPressureGamePage.razor"));

        Assert.Contains("<SectionOutlet SectionName=\"seo-alternates\" />", appRazor, StringComparison.Ordinal);
        Assert.Contains("<SectionContent SectionName=\"seo-alternates\">", alternatesRazor, StringComparison.Ordinal);
        Assert.DoesNotContain("<HeadContent>", alternatesRazor, StringComparison.Ordinal);
        Assert.Contains("SeoAlternatesState", basicSeoHead, StringComparison.Ordinal);
        Assert.Contains("AlternateLinks=", fmPage, StringComparison.Ordinal);
        Assert.DoesNotContain("<LocalizedSeoAlternates", fmPage, StringComparison.Ordinal);
        Assert.Contains("AlternateLinks=", apPage, StringComparison.Ordinal);
        Assert.DoesNotContain("<LocalizedSeoAlternates", apPage, StringComparison.Ordinal);
    }

    [Fact]
    public void SeoAlternatesState_NotifiesSubscribersOnlyOnStateTransition()
    {
        var state = new SeoAlternatesState();
        var notifications = 0;
        state.Changed += () => notifications++;

        Assert.False(state.SuppressLayoutAlternates);

        state.SetSuppressLayoutAlternates(true);
        Assert.True(state.SuppressLayoutAlternates);
        Assert.Equal(1, notifications);

        state.SetSuppressLayoutAlternates(true);
        Assert.Equal(1, notifications);

        state.SetSuppressLayoutAlternates(false);
        Assert.False(state.SuppressLayoutAlternates);
        Assert.Equal(2, notifications);
    }

    private static Microsoft.AspNetCore.Http.DefaultHttpContext BuildContext(string path)
    {
        var ctx = new Microsoft.AspNetCore.Http.DefaultHttpContext();
        ctx.Request.Path = path;
        return ctx;
    }

    private static string[] ExtractPlaceholders(string value)
        => PlaceholderRegex.Matches(value)
            .Select(m => m.Value)
            .OrderBy(x => x, StringComparer.Ordinal)
            .ToArray();

    private static void Flatten(JsonElement element, string prefix, Dictionary<string, string?> target)
    {
        if (element.ValueKind == JsonValueKind.Object)
        {
            foreach (var prop in element.EnumerateObject())
            {
                var next = string.IsNullOrEmpty(prefix) ? prop.Name : $"{prefix}.{prop.Name}";
                Flatten(prop.Value, next, target);
            }
            return;
        }

        target[prefix] = element.ValueKind == JsonValueKind.String ? element.GetString() : element.GetRawText();
    }

    private sealed class NoopJsRuntime : IJSRuntime
    {
        public ValueTask<TValue> InvokeAsync<TValue>(string identifier, object?[]? args)
            => ValueTask.FromResult(default(TValue)!);

        public ValueTask<TValue> InvokeAsync<TValue>(string identifier, CancellationToken cancellationToken, object?[]? args)
            => ValueTask.FromResult(default(TValue)!);
    }

    private sealed class StubMatchLookup(string slug) : IMatchRouteLookupService
    {
        public Task<MatchRouteInfo?> GetMatchRouteAsync(int matchId, CancellationToken cancellationToken = default)
            => Task.FromResult<MatchRouteInfo?>(new MatchRouteInfo(matchId, slug));
    }
}
