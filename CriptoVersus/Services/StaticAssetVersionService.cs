using System.Collections.Concurrent;
using System.Security.Cryptography;
using System.Text;
using Microsoft.Extensions.FileProviders;

namespace CriptoVersus.Web.Services;

/// <summary>
/// Appends a deterministic content-derived SHA-256 version token (?v=...) to static assets
/// (such as CriptoVersus.Web.styles.css and app.css) so CDN and browser caches invalidate
/// automatically whenever the published CSS bytes change, while staying identical across
/// container restarts when files are unchanged.
/// </summary>
public sealed class StaticAssetVersionService
{
    private readonly IFileProvider _fileProvider;
    private readonly bool _trackFileChanges;
    private readonly string _fallbackToken;
    private readonly ConcurrentDictionary<string, CachedVersion> _cache = new(StringComparer.OrdinalIgnoreCase);

    private sealed record CachedVersion(string Version, long Length, DateTimeOffset LastModified);

    public StaticAssetVersionService(
        IWebHostEnvironment environment,
        PublishedVersionService publishedVersion)
        : this(
            environment.WebRootFileProvider,
            trackFileChanges: environment.IsDevelopment(),
            fallbackToken: ComputeStableToken($"{publishedVersion.VersionValue}|{publishedVersion.PublishedAtUtc}"))
    {
    }

    public StaticAssetVersionService(
        IFileProvider fileProvider,
        bool trackFileChanges,
        string fallbackToken)
    {
        _fileProvider = fileProvider ?? throw new ArgumentNullException(nameof(fileProvider));
        _trackFileChanges = trackFileChanges;
        _fallbackToken = string.IsNullOrWhiteSpace(fallbackToken)
            ? "0000000000000000"
            : fallbackToken.Trim();
    }

    public string VersionedUrl(string assetPath)
    {
        if (string.IsNullOrWhiteSpace(assetPath))
            return assetPath;

        var trimmed = assetPath.Trim();
        var fragmentIndex = trimmed.IndexOf('#');
        var fragment = fragmentIndex >= 0 ? trimmed[fragmentIndex..] : string.Empty;
        var beforeFragment = fragmentIndex >= 0 ? trimmed[..fragmentIndex] : trimmed;

        var queryIndex = beforeFragment.IndexOf('?');
        var basePath = queryIndex >= 0 ? beforeFragment[..queryIndex] : beforeFragment;
        var existingQuery = queryIndex >= 0 ? beforeFragment[(queryIndex + 1)..] : string.Empty;

        var version = GetVersion(basePath);
        var preservedParams = string.IsNullOrEmpty(existingQuery)
            ? []
            : existingQuery
                .Split('&', StringSplitOptions.RemoveEmptyEntries)
                .Where(p => !p.StartsWith("v=", StringComparison.OrdinalIgnoreCase)
                            && !string.Equals(p, "v", StringComparison.OrdinalIgnoreCase))
                .ToList();

        preservedParams.Add($"v={Uri.EscapeDataString(version)}");
        return $"{basePath}?{string.Join("&", preservedParams)}{fragment}";
    }

    public string GetVersion(string assetPath)
    {
        if (string.IsNullOrWhiteSpace(assetPath))
            return _fallbackToken;

        var normalized = NormalizeLookupPath(assetPath);
        if (string.IsNullOrEmpty(normalized))
            return _fallbackToken;

        if (!_trackFileChanges && _cache.TryGetValue(normalized, out var cached))
            return cached.Version;

        var fileInfo = ResolveFileInfo(normalized);
        if (fileInfo is null || !fileInfo.Exists || fileInfo.IsDirectory)
        {
            if (!_trackFileChanges)
                _cache.TryAdd(normalized, new CachedVersion(_fallbackToken, -1, DateTimeOffset.MinValue));
            return _fallbackToken;
        }

        if (_trackFileChanges
            && _cache.TryGetValue(normalized, out var devCached)
            && devCached.Length == fileInfo.Length
            && devCached.LastModified == fileInfo.LastModified)
        {
            return devCached.Version;
        }

        string version;
        using (var stream = fileInfo.CreateReadStream())
        {
            var hash = SHA256.HashData(stream);
            version = Convert.ToHexString(hash.AsSpan(0, 8)).ToLowerInvariant();
        }

        var entry = new CachedVersion(version, fileInfo.Length, fileInfo.LastModified);
        _cache[normalized] = entry;
        return version;
    }

    private IFileInfo? ResolveFileInfo(string normalizedPath)
    {
        var info = _fileProvider.GetFileInfo(normalizedPath);
        if (info.Exists && !info.IsDirectory)
            return info;

        var rooted = "/" + normalizedPath;
        var rootedInfo = _fileProvider.GetFileInfo(rooted);
        return rootedInfo.Exists && !rootedInfo.IsDirectory ? rootedInfo : info;
    }

    private static string NormalizeLookupPath(string assetPath)
    {
        var trimmed = assetPath.Trim();
        var fragmentIndex = trimmed.IndexOf('#');
        if (fragmentIndex >= 0)
            trimmed = trimmed[..fragmentIndex];

        var queryIndex = trimmed.IndexOf('?');
        if (queryIndex >= 0)
            trimmed = trimmed[..queryIndex];

        return trimmed.TrimStart('/');
    }

    private static string ComputeStableToken(string input)
    {
        var hash = SHA256.HashData(Encoding.UTF8.GetBytes(input));
        return Convert.ToHexString(hash.AsSpan(0, 8)).ToLowerInvariant();
    }
}
