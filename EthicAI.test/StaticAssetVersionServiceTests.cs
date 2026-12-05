using CriptoVersus.Web.Services;
using Microsoft.Extensions.FileProviders;

namespace EthicAI.test;

public sealed class StaticAssetVersionServiceTests : IDisposable
{
    private readonly string _tempDir;

    public StaticAssetVersionServiceTests()
    {
        _tempDir = Path.Combine(Path.GetTempPath(), $"cv-static-ver-{Guid.NewGuid():N}");
        Directory.CreateDirectory(_tempDir);
    }

    public void Dispose()
    {
        try { Directory.Delete(_tempDir, recursive: true); } catch { }
    }

    [Fact]
    public void Same_css_content_produces_identical_hash_across_calls_and_restarts()
    {
        var cssPath = Path.Combine(_tempDir, "CriptoVersus.Web.styles.css");
        File.WriteAllText(cssPath, ".whale-ocean__stage { position: relative; }");

        using var provider1 = new PhysicalFileProvider(_tempDir);
        var service1 = new StaticAssetVersionService(provider1, trackFileChanges: false, fallbackToken: "fallback12345678");
        var url1a = service1.VersionedUrl("CriptoVersus.Web.styles.css");
        var url1b = service1.VersionedUrl("/CriptoVersus.Web.styles.css");

        using var provider2 = new PhysicalFileProvider(_tempDir);
        var service2 = new StaticAssetVersionService(provider2, trackFileChanges: false, fallbackToken: "fallback12345678");
        var url2 = service2.VersionedUrl("CriptoVersus.Web.styles.css");

        Assert.Matches(@"^CriptoVersus\.Web\.styles\.css\?v=[0-9a-f]{16}$", url1a);
        Assert.Equal(ExtractVersion(url1a), ExtractVersion(url1b));
        Assert.Equal(ExtractVersion(url1a), ExtractVersion(url2));
    }

    [Fact]
    public void Changed_css_content_produces_different_hash_in_dev_and_new_publish()
    {
        var cssPath = Path.Combine(_tempDir, "CriptoVersus.Web.styles.css");
        File.WriteAllText(cssPath, ".a { color: red; }");

        using var devProvider = new PhysicalFileProvider(_tempDir);
        var devService = new StaticAssetVersionService(devProvider, trackFileChanges: true, fallbackToken: "fallback12345678");
        var v1 = ExtractVersion(devService.VersionedUrl("CriptoVersus.Web.styles.css"));

        // Ensure content and timestamp/length change
        File.WriteAllText(cssPath, ".a { color: blue; padding: 4px; }");
        File.SetLastWriteTimeUtc(cssPath, DateTime.UtcNow.AddSeconds(5));

        var v2Dev = ExtractVersion(devService.VersionedUrl("CriptoVersus.Web.styles.css"));

        using var prodProvider = new PhysicalFileProvider(_tempDir);
        var prodService = new StaticAssetVersionService(prodProvider, trackFileChanges: false, fallbackToken: "fallback12345678");
        var v2Prod = ExtractVersion(prodService.VersionedUrl("CriptoVersus.Web.styles.css"));

        Assert.NotEqual(v1, v2Dev);
        Assert.Equal(v2Dev, v2Prod);
    }

    [Fact]
    public void Missing_file_uses_deterministic_fallback_without_throwing()
    {
        using var provider = new PhysicalFileProvider(_tempDir);
        var service = new StaticAssetVersionService(provider, trackFileChanges: false, fallbackToken: "stablefallback01");

        var url = service.VersionedUrl("missing.styles.css");
        Assert.Equal("missing.styles.css?v=stablefallback01", url);
    }

    [Fact]
    public void App_razor_uses_automatic_asset_versioning_for_css_bundles()
    {
        var appRazor = File.ReadAllText(Path.Combine(
            RazorRouteScanner.FindCriptoVersusRoot(),
            "CriptoVersus", "Components", "App.razor"));

        Assert.Contains("@inject StaticAssetVersionService AssetVersion", appRazor);
        Assert.Contains("AssetVersion.VersionedUrl(\"CriptoVersus.Web.styles.css\")", appRazor);
        Assert.Contains("AssetVersion.VersionedUrl(\"app.css\")", appRazor);
        Assert.DoesNotContain("CriptoVersus.Web.styles.css?v=", appRazor);
    }

    private static string ExtractVersion(string url)
    {
        var idx = url.IndexOf("v=", StringComparison.Ordinal);
        Assert.True(idx >= 0, $"Missing v= query param in {url}");
        return url[(idx + 2)..];
    }
}
