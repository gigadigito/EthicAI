using CriptoVersus.Web.Services;

namespace EthicAI.test;

public sealed class RouteLocalizationServiceTests
{
    private readonly RouteLocalizationService _service = new(new AppCultureService());

    [Fact]
    public void BuildLocalizedPath_ForPortugueseRoute_UsesPartidaSegment()
    {
        Assert.Equal("/pt/partida/39/ada-vs-bnb", _service.BuildLocalizedPath("pt", 39, "ada-vs-bnb"));
    }

    [Fact]
    public void BuildLocalizedPath_ForEnglishRoute_UsesMatchSegment()
    {
        Assert.Equal("/en/match/39/ada-vs-bnb", _service.BuildLocalizedPath("en", 39, "ada-vs-bnb"));
    }

    [Fact]
    public void BuildLocalizedPath_ForHindiRoute_UsesMatchSegment()
    {
        Assert.Equal("/hi/match/39/ada-vs-bnb", _service.BuildLocalizedPath("hi", 39, "ada-vs-bnb"));
    }

    [Fact]
    public void BuildLocalizedPathForCurrentPage_PreservesPageAndIdsWhenSwitchingToHindi()
    {
        Assert.Equal("/hi/match/39/ada-vs-bnb",
            _service.BuildLocalizedPathForCurrentPage("hi", "/en/match/39/ada-vs-bnb"));
        Assert.Equal("/hi",
            _service.BuildLocalizedPathForCurrentPage("hi", "/ja"));
        Assert.Equal("/hi/faq",
            _service.BuildLocalizedPathForCurrentPage("hi", "/en/faq"));
        Assert.Equal("/hi/tv/whale-ocean/39/ada-vs-bnb",
            _service.BuildLocalizedPathForCurrentPage("hi", "/en/tv/whale-ocean/39/ada-vs-bnb"));
        Assert.Equal("/en/match/39/ada-vs-bnb",
            _service.BuildLocalizedPathForCurrentPage("en", "/hi/match/39/ada-vs-bnb"));
    }

    [Fact]
    public void BuildLocalizedPath_EncodesUnicodeSlugSegments()
    {
        var slug = "å¸å®‰äººç”Ÿ-vs-ãƒ“ãƒƒãƒˆã‚³ã‚¤ãƒ³";
        var expected = $"/en/match/39/{Uri.EscapeDataString(slug)}";

        Assert.Equal(expected, _service.BuildLocalizedPath("en", 39, slug));
    }

    [Fact]
    public void BuildBestPath_WithoutCulture_FallsBackToCanonicalRoute()
    {
        Assert.Equal("/en/match/39/ada-vs-bnb", _service.BuildBestPath(null, 39, "ada-vs-bnb"));
    }

    [Fact]
    public void BuildTvPath_UsesLocalizedCulturePrefix()
    {
        Assert.Equal("/pt/tv", _service.BuildTvPath("pt"));
        Assert.Equal("/en/tv", _service.BuildTvPath("en"));
    }

    [Fact]
    public void LandingPathsStayLocalizedWhenChangingLanguage()
    {
        Assert.Equal("/pt/landing", _service.BuildLandingPath("pt"));
        Assert.Equal("/ja/landing", _service.BuildLandingPath("ja"));
        Assert.Equal("/hi/landing",
            _service.BuildLocalizedPathForCurrentPage("hi", "/pt/landing"));
    }

    [Theory]
    [InlineData("/landing", true)]
    [InlineData("/landing/", true)]
    [InlineData("/pt/landing", true)]
    [InlineData("/en/landing?utm_source=test", true)]
    [InlineData("/ja/landing#hero", true)]
    [InlineData("/hi/landing", true)]
    [InlineData("/xx/landing", false)]
    [InlineData("/pt/landing/extra", false)]
    [InlineData("/pt", false)]
    [InlineData("/", false)]
    [InlineData("/pt/about", false)]
    public void IsLandingPath_MatchesOnlySupportedLandingRoutes(string path, bool expected)
    {
        Assert.Equal(expected, _service.IsLandingPath(path));
    }

    [Fact]
    public void BuildTvMatchPath_UsesLocalizedCulturePrefix()
    {
        Assert.Equal("/pt/tv/match/39/ada-vs-bnb", _service.BuildTvMatchPath("pt", 39, "ada-vs-bnb"));
        Assert.Equal("/en/tv/match/39/ada-vs-bnb", _service.BuildTvMatchPath("en", 39, "ada-vs-bnb"));
    }

    [Fact]
    public void BuildTvMatchPath_EncodesUnicodeSlugSegments()
    {
        var slug = "å¸å®‰äººç”Ÿ-vs-ãƒ“ãƒƒãƒˆã‚³ã‚¤ãƒ³";
        var expected = $"/en/tv/match/39/{Uri.EscapeDataString(slug)}";

        Assert.Equal(expected, _service.BuildTvMatchPath("en", 39, slug));
    }

    [Fact]
    public void BuildTvBroadcastPath_UsesLocalizedCulturePrefix()
    {
        Assert.Equal("/pt/tv/broadcast", _service.BuildTvBroadcastPath("pt"));
        Assert.Equal("/en/tv/broadcast", _service.BuildTvBroadcastPath("en"));
    }

    [Fact]
    public void BuildHotMatchesSocialPath_UsesLocalizedCulturePrefix()
    {
        Assert.Equal("/pt/social/hot-matches", _service.BuildHotMatchesSocialPath("pt"));
        Assert.Equal("/en/social/hot-matches", _service.BuildHotMatchesSocialPath("en"));
        Assert.Equal("/zh/social/hot-matches", _service.BuildHotMatchesSocialPath("zh"));
    }
}
