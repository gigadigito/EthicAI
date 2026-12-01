namespace CriptoVersus.Web.Services;

/// <summary>
/// Explicit opt-in gate for the Development-only Futures Multiverse sandbox (<c>/dev/futures-multiverse-preview</c>).
/// Refused in every non-Development environment regardless of configuration flags.
/// </summary>
public sealed class FuturesMultiversePreviewOptions
{
    public const string SectionName = "FuturesMultiverse:Preview";
    public const string EnabledKey = "FuturesMultiverse:Preview:Enabled";

    public bool Enabled { get; set; }

    public static bool IsAllowed(FuturesMultiversePreviewOptions? options, IHostEnvironment environment)
        => options is { Enabled: true } && environment.IsDevelopment();

    public static bool IsAllowed(IConfiguration configuration, IHostEnvironment environment)
        => environment.IsDevelopment() && configuration.GetValue<bool>(EnabledKey);
}
