namespace CriptoVersus.Web.Services;

public sealed class RouteLocalizationService
{
    private readonly AppCultureService _appCultureService;

    private static readonly IReadOnlyDictionary<string, string> MatchSegments =
        new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase)
        {
            [AppCultureService.SecondaryRouteCulture] = "partida",
            [AppCultureService.DefaultRouteCulture] = "match",
            [AppCultureService.TertiaryRouteCulture] = "match"
        };

    public RouteLocalizationService(AppCultureService appCultureService)
    {
        _appCultureService = appCultureService;
    }

    public string NormalizeCulture(string? culture)
        => _appCultureService.NormalizeRouteCulture(culture);

    public string GetMatchSegment(string? culture)
        => MatchSegments.TryGetValue(NormalizeCulture(culture), out var segment)
            ? segment
            : "match";

    public bool IsKnownMatchSegment(string? segment)
        => !string.IsNullOrWhiteSpace(segment)
           && MatchSegments.Values.Contains(segment.Trim(), StringComparer.OrdinalIgnoreCase);

    public string BuildCanonicalPath(int id, string slug)
        => BuildLocalizedPath(AppCultureService.DefaultRouteCulture, id, slug);

    public string BuildLocalizedPath(string culture, int id, string slug)
    {
        var normalizedCulture = NormalizeCulture(culture);
        return $"/{normalizedCulture}/{GetMatchSegment(normalizedCulture)}/{id}/{NormalizeRouteSegment(slug)}";
    }

    public string BuildBestPath(string? culture, int id, string slug)
        => BuildLocalizedPath(NormalizeCulture(culture), id, slug);

    public string GetHrefLang(string culture)
        => _appCultureService.ToHrefLang(culture);

    public string BuildHomePath(string? culture)
        => $"/{NormalizeCulture(culture)}";

    public string BuildLandingPath(string? culture)
        => $"/{NormalizeCulture(culture)}/landing";

    public bool IsLandingPath(string? path)
    {
        if (string.IsNullOrWhiteSpace(path))
            return false;

        var cleanPath = path.Split('?', '#')[0].Trim('/');
        if (cleanPath.Length == 0)
            return false;

        var segments = cleanPath.Split('/', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries);
        if (segments.Length == 1)
            return segments[0].Equals("landing", StringComparison.OrdinalIgnoreCase);

        return segments.Length == 2
            && _appCultureService.IsSupportedCulture(segments[0])
            && segments[1].Equals("landing", StringComparison.OrdinalIgnoreCase);
    }

    public string BuildRoadmapPath(string? culture)
        => BuildGenericLocalizedPath(culture, "roadmap");

    public string BuildFaqPath(string? culture)
        => BuildGenericLocalizedPath(culture, "faq");

    public string BuildAboutPath(string? culture)
        => BuildGenericLocalizedPath(culture, "about");

    public string BuildScoringRulesPath(string? culture)
        => BuildGenericLocalizedPath(culture, "scoring-rules");

    public string BuildRiskDisclaimerPath(string? culture)
        => BuildGenericLocalizedPath(culture, "risk-disclaimer");

    public string BuildHotMatchesSocialPath(string? culture)
        => BuildGenericLocalizedPath(culture, "social/hot-matches");

    public string BuildWinRate24hSocialPath(string? culture)
        => BuildGenericLocalizedPath(culture, "social/win-rate-24h");

    /// <summary>
    /// Rota social do Price Crossover. Usa o mesmo slug em todos os idiomas; o identificador
    /// da parte faz parte do caminho (a pagina e especifica de uma partida encerrada).
    /// </summary>
    public string BuildPriceCrossoverSocialPath(string? culture, int matchId)
        => BuildGenericLocalizedPath(culture, $"social/price-crossover/{matchId}");

    public string BuildCandleBattleSocialPath(string? culture, int matchId)
        => BuildGenericLocalizedPath(culture, $"social/candle-battle/{matchId}");

    public string BuildHowItWorksPath(string? culture)
        => NormalizeCulture(culture) == AppCultureService.SecondaryRouteCulture
            ? "/pt/como-funciona"
            : $"/{NormalizeCulture(culture)}/how-it-works";

    public string BuildWalletPath(string? culture)
        => NormalizeCulture(culture) == AppCultureService.SecondaryRouteCulture
            ? "/pt/minha-carteira"
            : $"/{NormalizeCulture(culture)}/my-wallet";

    public string BuildAdminPath(string? culture)
        => NormalizeCulture(culture) == AppCultureService.SecondaryRouteCulture
            ? "/pt/admin-sistema"
            : $"/{NormalizeCulture(culture)}/admin-system";

    public string BuildAdminAudioAssetsPath(string? culture)
        => NormalizeCulture(culture) == AppCultureService.SecondaryRouteCulture
            ? "/pt/admin/audio-assets"
            : $"/{NormalizeCulture(culture)}/admin/audio-assets";

    public string BuildStatsPath(string? culture)
        => NormalizeCulture(culture) == AppCultureService.SecondaryRouteCulture
            ? "/pt/estatisticas"
            : $"/{NormalizeCulture(culture)}/stats";

    public string BuildStatsTeamsPath(string? culture)
        => NormalizeCulture(culture) == AppCultureService.SecondaryRouteCulture
            ? "/pt/estatisticas/times"
            : $"/{NormalizeCulture(culture)}/stats/teams";

    public string BuildStatsMatchesPath(string? culture)
        => NormalizeCulture(culture) == AppCultureService.SecondaryRouteCulture
            ? "/pt/estatisticas/partidas"
            : $"/{NormalizeCulture(culture)}/stats/matches";

    public string BuildStatsRankingsPath(string? culture)
        => NormalizeCulture(culture) == AppCultureService.SecondaryRouteCulture
            ? "/pt/estatisticas/rankings"
            : $"/{NormalizeCulture(culture)}/stats/rankings";

    public string BuildStatsRecordsPath(string? culture)
        => NormalizeCulture(culture) == AppCultureService.SecondaryRouteCulture
            ? "/pt/estatisticas/recordes"
            : $"/{NormalizeCulture(culture)}/stats/records";

    public string BuildStatsTeamDetailPath(string? culture, string slug)
    {
        var normalizedSlug = NormalizeRouteSegment(slug);
        return $"{BuildStatsTeamsPath(culture)}/{normalizedSlug}";
    }

    public string BuildTokenPath(string? culture)
        => $"/{NormalizeCulture(culture)}/token";

    public string BuildTvPath(string? culture)
        => $"/{NormalizeCulture(culture)}/tv";

    public string BuildTvBroadcastPath(string? culture)
        => $"{BuildTvPath(culture)}/broadcast";

    public string BuildTvMatchPath(string? culture, int id, string slug)
        => $"{BuildTvPath(culture)}/match/{id}/{NormalizeRouteSegment(slug)}";

    public string BuildCandleBattleV2Path(string? culture, int id, string slug)
        => $"/{NormalizeCulture(culture)}/candle/{id}/{NormalizeRouteSegment(slug)}";

    public string BuildCandleBattlesPath(string? culture, int id, string slug)
        => $"{BuildTvPath(culture)}/candle/{id}/{NormalizeRouteSegment(slug)}";

    public string BuildArenaPressurePath(string? culture, int id, string slug)
        => $"{BuildTvPath(culture)}/pressure/{id}/{NormalizeRouteSegment(slug)}";

    public string BuildWhaleOceanPath(string? culture, int id, string slug)
        => $"{BuildTvPath(culture)}/whale-ocean/{id}/{NormalizeRouteSegment(slug)}";

    public string BuildFuturesMultiversePath(string? culture, int id, string slug)
        => $"{BuildTvPath(culture)}/futures-multiverso/{id}/{NormalizeRouteSegment(slug)}";

    public string BuildCandleBattlesDemoPath(string? culture)
        => $"/{NormalizeCulture(culture)}/games/candle-battles/demo";

    public string BuildLegacyTvPath()
        => "/tv";

    public string BuildLegacyTvMatchPath(int id, string slug)
        => $"/tv/match/{id}/{NormalizeRouteSegment(slug)}";

    public string BuildLegacyMatchPath(string? culture, int id, string slug)
        => NormalizeCulture(culture) == AppCultureService.SecondaryRouteCulture
            ? $"/partida/{id}/{NormalizeRouteSegment(slug)}"
            : $"/match/{id}/{NormalizeRouteSegment(slug)}";

    public string BuildLocalizedPathForCurrentPage(string targetCulture, string currentRelativePath)
    {
        var path = "/" + currentRelativePath.TrimStart('/');
        var cleanPath = path.Split('?', '#')[0];
        var querySuffix = path.Length > cleanPath.Length ? path[cleanPath.Length..] : string.Empty;
        var normalizedTarget = NormalizeCulture(targetCulture);
        var normalizedCurrent = _appCultureService.TryGetExplicitCultureFromPath(cleanPath);

        if (string.IsNullOrWhiteSpace(cleanPath) || cleanPath == "/")
            return BuildHomePath(normalizedTarget) + querySuffix;

        if (normalizedCurrent is not null && cleanPath.Equals(BuildHomePath(normalizedCurrent), StringComparison.OrdinalIgnoreCase))
            return BuildHomePath(normalizedTarget) + querySuffix;

        if (cleanPath.Equals("/landing", StringComparison.OrdinalIgnoreCase)
            || (normalizedCurrent is not null
                && cleanPath.Equals(BuildLandingPath(normalizedCurrent), StringComparison.OrdinalIgnoreCase)))
        {
            return BuildLandingPath(normalizedTarget) + querySuffix;
        }

        if (cleanPath.Equals("/roadmap", StringComparison.OrdinalIgnoreCase)
            || cleanPath.Equals("/en/roadmap", StringComparison.OrdinalIgnoreCase)
            || cleanPath.Equals("/pt/roadmap", StringComparison.OrdinalIgnoreCase)
            || cleanPath.Equals("/zh/roadmap", StringComparison.OrdinalIgnoreCase))
            return BuildRoadmapPath(normalizedTarget) + querySuffix;

        if (cleanPath.Equals("/faq", StringComparison.OrdinalIgnoreCase)
            || cleanPath.Equals("/en/faq", StringComparison.OrdinalIgnoreCase)
            || cleanPath.Equals("/pt/faq", StringComparison.OrdinalIgnoreCase)
            || cleanPath.Equals("/zh/faq", StringComparison.OrdinalIgnoreCase))
            return BuildFaqPath(normalizedTarget) + querySuffix;

        if (cleanPath.Equals("/about", StringComparison.OrdinalIgnoreCase)
            || cleanPath.Equals("/en/about", StringComparison.OrdinalIgnoreCase)
            || cleanPath.Equals("/pt/about", StringComparison.OrdinalIgnoreCase)
            || cleanPath.Equals("/zh/about", StringComparison.OrdinalIgnoreCase))
            return BuildAboutPath(normalizedTarget) + querySuffix;

        if (cleanPath.Equals("/scoring-rules", StringComparison.OrdinalIgnoreCase)
            || cleanPath.Equals("/en/scoring-rules", StringComparison.OrdinalIgnoreCase)
            || cleanPath.Equals("/pt/scoring-rules", StringComparison.OrdinalIgnoreCase)
            || cleanPath.Equals("/zh/scoring-rules", StringComparison.OrdinalIgnoreCase))
            return BuildScoringRulesPath(normalizedTarget) + querySuffix;

        if (cleanPath.Equals("/risk-disclaimer", StringComparison.OrdinalIgnoreCase)
            || cleanPath.Equals("/en/risk-disclaimer", StringComparison.OrdinalIgnoreCase)
            || cleanPath.Equals("/pt/risk-disclaimer", StringComparison.OrdinalIgnoreCase)
            || cleanPath.Equals("/zh/risk-disclaimer", StringComparison.OrdinalIgnoreCase))
            return BuildRiskDisclaimerPath(normalizedTarget) + querySuffix;

        if (cleanPath.Equals("/social/hot-matches", StringComparison.OrdinalIgnoreCase)
            || cleanPath.Equals("/en/social/hot-matches", StringComparison.OrdinalIgnoreCase)
            || cleanPath.Equals("/pt/social/hot-matches", StringComparison.OrdinalIgnoreCase)
            || cleanPath.Equals("/zh/social/hot-matches", StringComparison.OrdinalIgnoreCase))
            return BuildHotMatchesSocialPath(normalizedTarget) + querySuffix;

        if (cleanPath.Equals("/social/win-rate-24h", StringComparison.OrdinalIgnoreCase)
            || cleanPath.Equals("/en/social/win-rate-24h", StringComparison.OrdinalIgnoreCase)
            || cleanPath.Equals("/pt/social/win-rate-24h", StringComparison.OrdinalIgnoreCase)
            || cleanPath.Equals("/zh/social/win-rate-24h", StringComparison.OrdinalIgnoreCase))
            return BuildWinRate24hSocialPath(normalizedTarget) + querySuffix;

        var priceCrossoverMatchId = TryGetPriceCrossoverMatchId(cleanPath);
        if (priceCrossoverMatchId is not null)
            return BuildPriceCrossoverSocialPath(normalizedTarget, priceCrossoverMatchId.Value) + querySuffix;

        var socialCandleMatchId = TryGetSocialMatchId(cleanPath, "candle-battle");
        if (socialCandleMatchId is not null)
            return BuildCandleBattleSocialPath(normalizedTarget, socialCandleMatchId.Value) + querySuffix;

        if (cleanPath.Equals("/tokenomics", StringComparison.OrdinalIgnoreCase)
            || cleanPath.Equals("/en/how-it-works", StringComparison.OrdinalIgnoreCase)
            || cleanPath.Equals("/pt/como-funciona", StringComparison.OrdinalIgnoreCase)
            || cleanPath.Equals("/zh/how-it-works", StringComparison.OrdinalIgnoreCase))
            return BuildHowItWorksPath(normalizedTarget) + querySuffix;

        if (cleanPath.Equals("/stats", StringComparison.OrdinalIgnoreCase)
            || cleanPath.Equals("/en/stats", StringComparison.OrdinalIgnoreCase)
            || cleanPath.Equals("/pt/estatisticas", StringComparison.OrdinalIgnoreCase)
            || cleanPath.Equals("/zh/stats", StringComparison.OrdinalIgnoreCase))
            return BuildStatsPath(normalizedTarget) + querySuffix;

        if (cleanPath.Equals("/stats/teams", StringComparison.OrdinalIgnoreCase)
            || cleanPath.Equals("/en/stats/teams", StringComparison.OrdinalIgnoreCase)
            || cleanPath.Equals("/pt/estatisticas/times", StringComparison.OrdinalIgnoreCase)
            || cleanPath.Equals("/zh/stats/teams", StringComparison.OrdinalIgnoreCase))
            return BuildStatsTeamsPath(normalizedTarget) + querySuffix;

        if (cleanPath.Equals("/stats/matches", StringComparison.OrdinalIgnoreCase)
            || cleanPath.Equals("/en/stats/matches", StringComparison.OrdinalIgnoreCase)
            || cleanPath.Equals("/pt/estatisticas/partidas", StringComparison.OrdinalIgnoreCase)
            || cleanPath.Equals("/zh/stats/matches", StringComparison.OrdinalIgnoreCase))
            return BuildStatsMatchesPath(normalizedTarget) + querySuffix;

        if (cleanPath.Equals("/stats/rankings", StringComparison.OrdinalIgnoreCase)
            || cleanPath.Equals("/en/stats/rankings", StringComparison.OrdinalIgnoreCase)
            || cleanPath.Equals("/pt/estatisticas/rankings", StringComparison.OrdinalIgnoreCase)
            || cleanPath.Equals("/zh/stats/rankings", StringComparison.OrdinalIgnoreCase))
            return BuildStatsRankingsPath(normalizedTarget) + querySuffix;

        if (cleanPath.Equals("/stats/records", StringComparison.OrdinalIgnoreCase)
            || cleanPath.Equals("/en/stats/records", StringComparison.OrdinalIgnoreCase)
            || cleanPath.Equals("/pt/estatisticas/recordes", StringComparison.OrdinalIgnoreCase)
            || cleanPath.Equals("/zh/stats/records", StringComparison.OrdinalIgnoreCase))
            return BuildStatsRecordsPath(normalizedTarget) + querySuffix;

        if (cleanPath.Equals("/token", StringComparison.OrdinalIgnoreCase)
            || cleanPath.Equals("/en/token", StringComparison.OrdinalIgnoreCase)
            || cleanPath.Equals("/pt/token", StringComparison.OrdinalIgnoreCase)
            || cleanPath.Equals("/zh/token", StringComparison.OrdinalIgnoreCase))
            return BuildTokenPath(normalizedTarget) + querySuffix;

        if (cleanPath.Equals("/admin/audio-assets", StringComparison.OrdinalIgnoreCase)
            || cleanPath.Equals("/en/admin/audio-assets", StringComparison.OrdinalIgnoreCase)
            || cleanPath.Equals("/pt/admin/audio-assets", StringComparison.OrdinalIgnoreCase)
            || cleanPath.Equals("/zh/admin/audio-assets", StringComparison.OrdinalIgnoreCase))
        {
            return BuildAdminAudioAssetsPath(normalizedTarget) + querySuffix;
        }

        var segments = cleanPath.Trim('/').Split('/', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries);

        // New cultures share the stable English route shapes. Portuguese keeps its established translated slugs.
        // Keeping this translation here lets the language selector work for future cultures without another list.
        if (normalizedCurrent is not null && segments.Length >= 2)
        {
            var localizedTail = string.Join('/', segments.Skip(1));
            switch (localizedTail.ToLowerInvariant())
            {
                case "roadmap": return BuildRoadmapPath(normalizedTarget) + querySuffix;
                case "faq": return BuildFaqPath(normalizedTarget) + querySuffix;
                case "about": return BuildAboutPath(normalizedTarget) + querySuffix;
                case "scoring-rules": return BuildScoringRulesPath(normalizedTarget) + querySuffix;
                case "risk-disclaimer": return BuildRiskDisclaimerPath(normalizedTarget) + querySuffix;
                case "social/hot-matches": return BuildHotMatchesSocialPath(normalizedTarget) + querySuffix;
                case "social/win-rate-24h": return BuildWinRate24hSocialPath(normalizedTarget) + querySuffix;
                case "how-it-works": return BuildHowItWorksPath(normalizedTarget) + querySuffix;
                case "stats": return BuildStatsPath(normalizedTarget) + querySuffix;
                case "stats/matches": return BuildStatsMatchesPath(normalizedTarget) + querySuffix;
                case "stats/teams": return BuildStatsTeamsPath(normalizedTarget) + querySuffix;
                case "stats/rankings": return BuildStatsRankingsPath(normalizedTarget) + querySuffix;
                case "stats/records": return BuildStatsRecordsPath(normalizedTarget) + querySuffix;
                case "token": return BuildTokenPath(normalizedTarget) + querySuffix;
                case "games/candle-battles/demo": return BuildCandleBattlesDemoPath(normalizedTarget) + querySuffix;
                case "tv": return BuildTvPath(normalizedTarget) + querySuffix;
                case "tv/broadcast": return BuildTvBroadcastPath(normalizedTarget) + querySuffix;
            }

            if (localizedTail.StartsWith("stats/teams/", StringComparison.OrdinalIgnoreCase))
                return BuildStatsTeamDetailPath(normalizedTarget, segments[^1]) + querySuffix;

            if (TryExtractConverterPair(cleanPath, out var localizedFromSymbol, out var localizedToSymbol))
                return BuildConverterPath(normalizedTarget, localizedFromSymbol, localizedToSymbol) + querySuffix;

            if (segments.Length >= 5
                && segments[1].Equals("tv", StringComparison.OrdinalIgnoreCase)
                && segments[2].Equals("whale-ocean", StringComparison.OrdinalIgnoreCase)
                && int.TryParse(segments[3], out var localizedWhaleId))
                return BuildWhaleOceanPath(normalizedTarget, localizedWhaleId, segments[4]) + querySuffix;

            if (segments.Length >= 5
                && segments[1].Equals("tv", StringComparison.OrdinalIgnoreCase)
                && segments[2].Equals("futures-multiverso", StringComparison.OrdinalIgnoreCase)
                && int.TryParse(segments[3], out var localizedMultiverseId))
                return BuildFuturesMultiversePath(normalizedTarget, localizedMultiverseId, segments[4]) + querySuffix;

            if (segments.Length >= 5
                && segments[1].Equals("tv", StringComparison.OrdinalIgnoreCase)
                && segments[2].Equals("pressure", StringComparison.OrdinalIgnoreCase)
                && int.TryParse(segments[3], out var localizedPressureIdInCulture))
                return BuildArenaPressurePath(normalizedTarget, localizedPressureIdInCulture, segments[4]) + querySuffix;
        }

        if (cleanPath.Equals("/tv", StringComparison.OrdinalIgnoreCase)
            || cleanPath.Equals("/en/tv", StringComparison.OrdinalIgnoreCase)
            || cleanPath.Equals("/pt/tv", StringComparison.OrdinalIgnoreCase)
            || cleanPath.Equals("/zh/tv", StringComparison.OrdinalIgnoreCase))
        {
            return BuildTvPath(normalizedTarget) + querySuffix;
        }

        if (cleanPath.Equals("/tv/broadcast", StringComparison.OrdinalIgnoreCase)
            || cleanPath.Equals("/en/tv/broadcast", StringComparison.OrdinalIgnoreCase)
            || cleanPath.Equals("/pt/tv/broadcast", StringComparison.OrdinalIgnoreCase)
            || cleanPath.Equals("/zh/tv/broadcast", StringComparison.OrdinalIgnoreCase))
        {
            return BuildTvBroadcastPath(normalizedTarget) + querySuffix;
        }

        if (segments.Length >= 4
            && cleanPath.StartsWith("/tv/match/", StringComparison.OrdinalIgnoreCase)
            && int.TryParse(segments[2], out var legacyTvMatchId))
        {
            return BuildTvMatchPath(normalizedTarget, legacyTvMatchId, segments[3]) + querySuffix;
        }

        if (segments.Length >= 4
            && cleanPath.StartsWith("/tv/whale-ocean/", StringComparison.OrdinalIgnoreCase)
            && int.TryParse(segments[2], out var legacyWhaleOceanId))
        {
            return BuildWhaleOceanPath(normalizedTarget, legacyWhaleOceanId, segments[3]) + querySuffix;
        }

        if (segments.Length >= 4
            && cleanPath.StartsWith("/tv/futures-multiverso/", StringComparison.OrdinalIgnoreCase)
            && int.TryParse(segments[2], out var legacyMultiverseId))
        {
            return BuildFuturesMultiversePath(normalizedTarget, legacyMultiverseId, segments[3]) + querySuffix;
        }

        if (segments.Length >= 4
            && cleanPath.StartsWith("/tv/pressure/", StringComparison.OrdinalIgnoreCase)
            && int.TryParse(segments[2], out var legacyPressureId))
        {
            return BuildArenaPressurePath(normalizedTarget, legacyPressureId, segments[3]) + querySuffix;
        }

        if (segments.Length >= 5
            && segments[1].Equals("tv", StringComparison.OrdinalIgnoreCase)
            && segments[2].Equals("match", StringComparison.OrdinalIgnoreCase)
            && int.TryParse(segments[3], out var localizedTvMatchId))
        {
            return BuildTvMatchPath(normalizedTarget, localizedTvMatchId, segments[4]) + querySuffix;
        }

        if (segments.Length >= 5
            && segments[1].Equals("tv", StringComparison.OrdinalIgnoreCase)
            && segments[2].Equals("whale-ocean", StringComparison.OrdinalIgnoreCase)
            && int.TryParse(segments[3], out var localizedWhaleOceanId))
        {
            return BuildWhaleOceanPath(normalizedTarget, localizedWhaleOceanId, segments[4]) + querySuffix;
        }

        if (segments.Length == 5 && segments[1].Equals("tv", StringComparison.OrdinalIgnoreCase)
            && segments[2].Equals("candle", StringComparison.OrdinalIgnoreCase) && int.TryParse(segments[3], out var arcadeId))
            return BuildCandleBattlesPath(normalizedTarget, arcadeId, segments[4]) + querySuffix;

        if (segments.Length == 5 && segments[1].Equals("tv", StringComparison.OrdinalIgnoreCase)
            && segments[2].Equals("pressure", StringComparison.OrdinalIgnoreCase) && int.TryParse(segments[3], out var pressureId))
            return BuildArenaPressurePath(normalizedTarget, pressureId, segments[4]) + querySuffix;

        if (segments.Length >= 4
            && segments[1].Equals("candle", StringComparison.OrdinalIgnoreCase)
            && int.TryParse(segments[2], out var candleBattleMatchId))
        {
            return BuildCandleBattleV2Path(normalizedTarget, candleBattleMatchId, segments[3]) + querySuffix;
        }

        if (segments.Length >= 3)
        {
            if (cleanPath.StartsWith("/stats/teams/", StringComparison.OrdinalIgnoreCase)
                || cleanPath.StartsWith("/en/stats/teams/", StringComparison.OrdinalIgnoreCase)
                || cleanPath.StartsWith("/pt/estatisticas/times/", StringComparison.OrdinalIgnoreCase)
                || cleanPath.StartsWith("/zh/stats/teams/", StringComparison.OrdinalIgnoreCase))
            {
                var slug = segments[^1];
                return BuildStatsTeamDetailPath(normalizedTarget, slug) + querySuffix;
            }
        }

        if (segments.Length >= 3)
        {
            var offset = 0;
            if (_appCultureService.TryGetExplicitCultureFromPath(cleanPath) is not null)
                offset = 1;

            if (segments.Length > offset + 2
                && int.TryParse(segments[offset + 1], out var matchId)
                && IsKnownMatchSegment(segments[offset]))
            {
                return BuildLocalizedPath(normalizedTarget, matchId, segments[offset + 2]) + querySuffix;
            }
        }

        return path;
    }

    private string BuildGenericLocalizedPath(string? culture, string slug)
        => NormalizeCulture(culture) == AppCultureService.SecondaryRouteCulture
            ? $"/pt/{slug}"
            : $"/{NormalizeCulture(culture)}/{slug}";

    /// <summary>
    /// Reconhece caminhos <c>[/{cultura}]social/price-crossover/{matchId}</c> em qualquer cultura
    /// registrada, para que o seletor de idioma funcione sem lista fixa de prefixos.
    /// </summary>
    internal static int? TryGetPriceCrossoverMatchId(string cleanPath)
        => TryGetSocialMatchId(cleanPath, "price-crossover");

    internal static int? TryGetSocialMatchId(string cleanPath, string kind)
    {
        if (string.IsNullOrWhiteSpace(cleanPath))
            return null;

        var segments = cleanPath.Trim('/')
            .Split('/', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries);

        if (segments.Length < 3)
            return null;

        var slugIndex = segments.Length == 3 ? 0 : 1;
        if (slugIndex >= segments.Length)
            return null;

        if (!string.Equals(segments[slugIndex], "social", StringComparison.OrdinalIgnoreCase)
            || !string.Equals(segments[slugIndex + 1], kind, StringComparison.OrdinalIgnoreCase))
            return null;

        if (segments.Length <= slugIndex + 2)
            return null;

        return int.TryParse(segments[slugIndex + 2], out var matchId) && matchId > 0
            ? matchId
            : null;
    }

    private static string NormalizeRouteSegment(string? value)
    {
        if (string.IsNullOrWhiteSpace(value))
            return string.Empty;

        var trimmed = value.Trim();
        try
        {
            return Uri.EscapeDataString(Uri.UnescapeDataString(trimmed));
        }
        catch
        {
            return Uri.EscapeDataString(trimmed);
        }
    }

    public static string BuildConverterPath(string culture, string fromSymbol, string toSymbol)
        => string.Equals(culture, AppCultureService.SecondaryRouteCulture, StringComparison.OrdinalIgnoreCase)
            ? $"/pt/stats/{fromSymbol}-para-{toSymbol}"
            : $"/{culture}/stats/{fromSymbol}-to-{toSymbol}";

    private bool TryExtractConverterPair(string path, out string fromSymbol, out string toSymbol)
    {
        fromSymbol = string.Empty;
        toSymbol = string.Empty;
        var segments = path.Trim('/').Split('/', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries);
        if (segments.Length != 3
            || _appCultureService.TryGetExplicitCultureFromPath(path) is null
            || !segments[1].Equals("stats", StringComparison.OrdinalIgnoreCase))
            return false;

        var separator = NormalizeCulture(segments[0]) == AppCultureService.SecondaryRouteCulture ? "-para-" : "-to-";
        var pair = segments[2].Split(new[] { separator }, 2, StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries);
        if (pair.Length != 2 || string.Equals(pair[0], pair[1], StringComparison.OrdinalIgnoreCase))
            return false;

        fromSymbol = pair[0].Trim().ToLowerInvariant();
        toSymbol = pair[1].Trim().ToLowerInvariant();
        return !string.IsNullOrWhiteSpace(fromSymbol) && !string.IsNullOrWhiteSpace(toSymbol);
    }
}



