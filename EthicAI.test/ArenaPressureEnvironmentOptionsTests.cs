using CriptoVersus.Web.Services;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.FileProviders;
using Xunit;

namespace EthicAI.test;

public sealed class ArenaPressureEnvironmentOptionsTests
{
    [Fact]
    public void FromConfiguration_DefaultsToClassicDisabledAndNeutralMood()
    {
        var config = new ConfigurationBuilder().Build();

        var options = ArenaPressureEnvironmentOptions.FromConfiguration(config);

        Assert.False(options.Enabled);
        Assert.Equal("classic", options.Theme);
        Assert.Equal("neutral", options.FearGreedMood);
        Assert.True(options.CrowdEnabled);
        Assert.True(options.FlagsEnabled);
        Assert.Equal(0.75, options.CrowdDensity);
        Assert.Equal(0.28, options.BlurLevel);
    }

    [Fact]
    public void FromConfiguration_EnablesMemeArenaWhenFeatureFlagIsTrueAndClampsValues()
    {
        var config = new ConfigurationBuilder()
            .AddInMemoryCollection(new Dictionary<string, string?>
            {
                [ArenaPressureEnvironmentOptions.FeatureFlagKey] = "true",
                ["ArenaPressure:DynamicMemeArena:CrowdMotionIntensity"] = "4.5",
                ["ArenaPressure:DynamicMemeArena:CrowdDensity"] = "-0.5",
                ["ArenaPressure:DynamicMemeArena:BlurLevel"] = "2.0"
            })
            .Build();

        var options = ArenaPressureEnvironmentOptions.FromConfiguration(config, marketSentiment: "ExtremeGreed");

        Assert.True(options.Enabled);
        Assert.Equal("meme-arena", options.Theme);
        Assert.Equal(2.0, options.CrowdMotionIntensity);
        Assert.Equal(0.0, options.CrowdDensity);
        Assert.Equal(1.0, options.BlurLevel);
        Assert.Equal("extreme-greed", options.FearGreedMood);
    }

    [Fact]
    public void NormalizeMood_MapsPortugueseAndEnglishLabelsAndFallsBackToNeutral()
    {
        Assert.Equal("extreme-fear", ArenaPressureEnvironmentOptions.NormalizeMood("Medo Extremo"));
        Assert.Equal("fear", ArenaPressureEnvironmentOptions.NormalizeMood("Fear"));
        Assert.Equal("greed", ArenaPressureEnvironmentOptions.NormalizeMood("Ganância"));
        Assert.Equal("extreme-greed", ArenaPressureEnvironmentOptions.NormalizeMood("extreme_greed"));
        Assert.Equal("neutral", ArenaPressureEnvironmentOptions.NormalizeMood(null));
        Assert.Equal("neutral", ArenaPressureEnvironmentOptions.NormalizeMood("unknown"));
    }

    [Fact]
    public void SandboxDefault_IsEnabledWithBtcAndEthFlags()
    {
        var sandbox = ArenaPressureEnvironmentOptions.SandboxDefault;

        Assert.True(sandbox.Enabled);
        Assert.Equal("meme-arena", sandbox.Theme);
        Assert.Equal("BTC", sandbox.LeftFlagSymbol);
        Assert.Equal("ETH", sandbox.RightFlagSymbol);
    }

    [Fact]
    public void DetectAvailableAssets_ReportsActualFilesUnderWebRoot()
    {
        var root = Path.Combine(AppContext.BaseDirectory, "meme-arena-probe-" + Guid.NewGuid().ToString("N"));
        var memeDir = Path.Combine(root, "games", "arena-pressure", "assets", "meme-arena");
        Directory.CreateDirectory(memeDir);
        try
        {
            File.WriteAllBytes(Path.Combine(memeDir, "meme-flag-cloth.webp"), [1, 2, 3]);
            using var provider = new PhysicalFileProvider(root);

            var avail = ArenaPressureEnvironmentOptions.DetectAvailableAssets(provider);

            Assert.False(avail.Bg);
            Assert.False(avail.BgSoft);
            Assert.False(avail.CrowdAtlas);
            Assert.True(avail.FlagCloth);
        }
        finally
        {
            if (Directory.Exists(root))
                Directory.Delete(root, recursive: true);
        }
    }
}
