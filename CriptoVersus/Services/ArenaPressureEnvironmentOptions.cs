using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.FileProviders;

namespace CriptoVersus.Web.Services;

/// <summary>
/// Availability flags for Dynamic Meme Arena runtime WebP assets under wwwroot.
/// </summary>
public sealed record ArenaPressureEnvironmentAssetsAvailability(
    bool Bg = true,
    bool BgSoft = true,
    bool CrowdAtlas = true,
    bool FlagCloth = true);

/// <summary>
/// Configuration and runtime calibration options for Arena Pressure's Dynamic Meme Arena.
/// Mirrors the JS <c>ArenaEnvironmentConfig</c> contract using camelCase JSON serialization.
/// </summary>
public sealed record ArenaPressureEnvironmentOptions(
    bool Enabled = false,
    string Theme = "classic",
    bool CrowdEnabled = true,
    double CrowdMotionIntensity = 1.0,
    double CrowdDensity = 0.75,
    bool FlagsEnabled = true,
    double FlagMotionIntensity = 1.0,
    double LightingIntensity = 1.0,
    double BlurLevel = 0.28,
    double EffectsIntensity = 1.0,
    string FearGreedMood = "neutral",
    string? LeftFlagSymbol = null,
    string? RightFlagSymbol = null,
    ArenaPressureEnvironmentAssetsAvailability? AvailableAssets = null)
{
    public const string SectionKey = "ArenaPressure:DynamicMemeArena";
    public const string FeatureFlagKey = "ArenaPressure:DynamicMemeArena:Enabled";

    private const string MemeAssetPrefix = "games/arena-pressure/assets/meme-arena/";

    public static ArenaPressureEnvironmentOptions SandboxDefault { get; } = new(
        Enabled: true,
        Theme: "meme-arena",
        CrowdEnabled: true,
        CrowdMotionIntensity: 1.0,
        CrowdDensity: 0.75,
        FlagsEnabled: true,
        FlagMotionIntensity: 1.0,
        LightingIntensity: 1.0,
        BlurLevel: 0.28,
        EffectsIntensity: 1.0,
        FearGreedMood: "neutral",
        LeftFlagSymbol: "BTC",
        RightFlagSymbol: "ETH");

    public static ArenaPressureEnvironmentAssetsAvailability DetectAvailableAssets(IFileProvider? webRoot)
    {
        if (webRoot is null)
            return new ArenaPressureEnvironmentAssetsAvailability();

        return new ArenaPressureEnvironmentAssetsAvailability(
            Bg: FileExists(webRoot, MemeAssetPrefix + "meme-arena-bg.webp"),
            BgSoft: FileExists(webRoot, MemeAssetPrefix + "meme-arena-bg-soft.webp"),
            CrowdAtlas: FileExists(webRoot, MemeAssetPrefix + "meme-crowd-atlas.webp"),
            FlagCloth: FileExists(webRoot, MemeAssetPrefix + "meme-flag-cloth.webp"));
    }

    public static ArenaPressureEnvironmentOptions FromConfiguration(
        IConfiguration configuration,
        string? marketSentiment = null,
        IFileProvider? webRoot = null)
    {
        ArgumentNullException.ThrowIfNull(configuration);

        var section = configuration.GetSection(SectionKey);
        var enabled = section.GetValue<bool>("Enabled");
        var themeValue = section["Theme"];
        var theme = string.Equals(themeValue, "meme-arena", StringComparison.OrdinalIgnoreCase)
            ? "meme-arena"
            : string.Equals(themeValue, "classic", StringComparison.OrdinalIgnoreCase)
                ? "classic"
                : (enabled ? "meme-arena" : "classic");

        return new ArenaPressureEnvironmentOptions(
            Enabled: enabled,
            Theme: theme,
            CrowdEnabled: section.GetValue("CrowdEnabled", true),
            CrowdMotionIntensity: Math.Clamp(section.GetValue("CrowdMotionIntensity", 1.0), 0.0, 2.0),
            CrowdDensity: Math.Clamp(section.GetValue("CrowdDensity", 0.75), 0.0, 1.0),
            FlagsEnabled: section.GetValue("FlagsEnabled", true),
            FlagMotionIntensity: Math.Clamp(section.GetValue("FlagMotionIntensity", 1.0), 0.0, 2.0),
            LightingIntensity: Math.Clamp(section.GetValue("LightingIntensity", 1.0), 0.0, 2.0),
            BlurLevel: Math.Clamp(section.GetValue("BlurLevel", 0.28), 0.0, 1.0),
            EffectsIntensity: Math.Clamp(section.GetValue("EffectsIntensity", 1.0), 0.0, 2.0),
            FearGreedMood: NormalizeMood(marketSentiment ?? section["DefaultMood"]),
            AvailableAssets: DetectAvailableAssets(webRoot));
    }

    public static string NormalizeMood(string? mood)
    {
        if (string.IsNullOrWhiteSpace(mood))
            return "neutral";

        var compact = new string(mood.Trim().ToLowerInvariant().Where(c => c is not ('-' or '_' or ' ')).ToArray());
        return compact switch
        {
            "extremefear" or "medoextremo" => "extreme-fear",
            "fear" or "medo" => "fear",
            "greed" or "ganancia" or "ganância" => "greed",
            "extremegreed" or "gananciaextrema" or "ganânciaextrema" => "extreme-greed",
            _ => "neutral"
        };
    }

    private static bool FileExists(IFileProvider webRoot, string relativePath)
    {
        var info = webRoot.GetFileInfo(relativePath);
        if (info.Exists && !info.IsDirectory)
            return true;

        var rooted = webRoot.GetFileInfo("/" + relativePath.TrimStart('/'));
        return rooted.Exists && !rooted.IsDirectory;
    }
}
