namespace CriptoVersus.Web.Services;

public sealed class MatchRouteRedirectResolver
{
    private readonly LandingEntryOptions _landingEntry;

    public MatchRouteRedirectResolver(Microsoft.Extensions.Options.IOptions<LandingEntryOptions>? landingEntryOptions = null)
    {
        _landingEntry = landingEntryOptions?.Value ?? new LandingEntryOptions();
    }

    public async Task<string?> ResolveRedirectPathAsync(
        string path,
        string? queryString,
        HttpContext httpContext,
        AppCultureService appCultureService,
        IMatchRouteLookupService matchRouteLookup,
        MatchSlugHelper matchSlugHelper,
        RouteLocalizationService routeLocalization,
        CancellationToken cancellationToken = default)
    {
        var preferredCulture = appCultureService.DetectPreferredRouteCulture(httpContext);
        var cleanPath = path.Split('?', '#')[0];

        if (cleanPath == "/")
        {
            var shouldShowLanding = _landingEntry.Enabled
                && _landingEntry.ShowToFirstTimeVisitors
                && !httpContext.Request.Cookies.ContainsKey(LandingEntryOptions.SeenCookieName);

            var targetPath = shouldShowLanding
                ? routeLocalization.BuildLandingPath(preferredCulture)
                : routeLocalization.BuildHomePath(preferredCulture);

            return AppendQueryString(targetPath, queryString);
        }

        // The culture-less entry point selects the visitor's language. Localized landing routes
        // are first-class pages and intentionally fall through to the component router.
        if (cleanPath.Equals("/landing", StringComparison.OrdinalIgnoreCase))
            return AppendQueryString(routeLocalization.BuildLandingPath(preferredCulture), queryString);

        if (cleanPath.Equals("/roadmap", StringComparison.OrdinalIgnoreCase))
            return AppendQueryString(routeLocalization.BuildRoadmapPath(preferredCulture), queryString);

        if (cleanPath.Equals("/faq", StringComparison.OrdinalIgnoreCase))
            return AppendQueryString(routeLocalization.BuildFaqPath(preferredCulture), queryString);

        if (cleanPath.Equals("/tokenomics", StringComparison.OrdinalIgnoreCase))
            return AppendQueryString(routeLocalization.BuildHowItWorksPath(preferredCulture), queryString);

        if (cleanPath.Equals("/token", StringComparison.OrdinalIgnoreCase))
            return AppendQueryString(routeLocalization.BuildTokenPath(preferredCulture), queryString);

        if (cleanPath.Equals("/about", StringComparison.OrdinalIgnoreCase))
            return AppendQueryString(routeLocalization.BuildAboutPath(preferredCulture), queryString);

        if (cleanPath.Equals("/scoring-rules", StringComparison.OrdinalIgnoreCase))
            return AppendQueryString(routeLocalization.BuildScoringRulesPath(preferredCulture), queryString);

        if (cleanPath.Equals("/risk-disclaimer", StringComparison.OrdinalIgnoreCase))
            return AppendQueryString(routeLocalization.BuildRiskDisclaimerPath(preferredCulture), queryString);

        if (cleanPath.Equals("/stats", StringComparison.OrdinalIgnoreCase))
            return AppendQueryString(routeLocalization.BuildStatsPath(preferredCulture), queryString);

        if (cleanPath.Equals("/minha-carteira", StringComparison.OrdinalIgnoreCase))
            return AppendQueryString(routeLocalization.BuildWalletPath(preferredCulture), queryString);

        if (cleanPath.Equals("/social/hot-matches", StringComparison.OrdinalIgnoreCase))
            return AppendQueryString(routeLocalization.BuildHotMatchesSocialPath(preferredCulture), queryString);

        if (cleanPath.Equals("/social/win-rate-24h", StringComparison.OrdinalIgnoreCase))
            return AppendQueryString(routeLocalization.BuildWinRate24hSocialPath(preferredCulture), queryString);

        // Somente a forma SEM prefixo de cultura redireciona; as formas ja localizadas
        // (/pt/social/price-crossover/123) devem cair direto no roteamento.
        if (IsCulturelessPriceCrossoverPath(cleanPath))
        {
            var priceCrossoverMatchId = RouteLocalizationService.TryGetPriceCrossoverMatchId(cleanPath);
            if (priceCrossoverMatchId is not null)
                return AppendQueryString(routeLocalization.BuildPriceCrossoverSocialPath(preferredCulture, priceCrossoverMatchId.Value), queryString);
        }

        if (cleanPath.Equals("/tv", StringComparison.OrdinalIgnoreCase))
            return AppendQueryString(routeLocalization.BuildTvPath(preferredCulture), queryString);

        if (cleanPath.Equals("/tv/broadcast", StringComparison.OrdinalIgnoreCase))
            return AppendQueryString(routeLocalization.BuildTvBroadcastPath(preferredCulture), queryString);

        if (cleanPath.Equals("/en/tv", StringComparison.OrdinalIgnoreCase)
            || cleanPath.Equals("/pt/tv", StringComparison.OrdinalIgnoreCase)
            || cleanPath.Equals("/zh/tv", StringComparison.OrdinalIgnoreCase))
        {
            var explicitCulture = appCultureService.TryGetExplicitCultureFromPath(cleanPath)
                ?? preferredCulture;

            var canonicalTvPath = routeLocalization.BuildTvPath(explicitCulture);
            if (!cleanPath.Equals(canonicalTvPath, StringComparison.OrdinalIgnoreCase))
                return AppendQueryString(canonicalTvPath, queryString);

            return null;
        }

        if (cleanPath.Equals("/en/tv/broadcast", StringComparison.OrdinalIgnoreCase)
            || cleanPath.Equals("/pt/tv/broadcast", StringComparison.OrdinalIgnoreCase)
            || cleanPath.Equals("/zh/tv/broadcast", StringComparison.OrdinalIgnoreCase))
        {
            var explicitCulture = appCultureService.TryGetExplicitCultureFromPath(cleanPath)
                ?? preferredCulture;

            var canonicalTvPath = routeLocalization.BuildTvBroadcastPath(explicitCulture);
            if (!cleanPath.Equals(canonicalTvPath, StringComparison.OrdinalIgnoreCase))
                return AppendQueryString(canonicalTvPath, queryString);

            return null;
        }

        if (cleanPath.Equals("/en/how-it-works", StringComparison.OrdinalIgnoreCase)
            || cleanPath.Equals("/pt/como-funciona", StringComparison.OrdinalIgnoreCase)
            || cleanPath.Equals("/zh/how-it-works", StringComparison.OrdinalIgnoreCase))
        {
            var explicitCulture = appCultureService.TryGetExplicitCultureFromPath(cleanPath)
                ?? preferredCulture;

            var canonicalHowItWorksPath = routeLocalization.BuildHowItWorksPath(explicitCulture);
            if (!cleanPath.Equals(canonicalHowItWorksPath, StringComparison.OrdinalIgnoreCase))
                return AppendQueryString(canonicalHowItWorksPath, queryString);

            return null;
        }

        if (cleanPath.Equals("/en/faq", StringComparison.OrdinalIgnoreCase)
            || cleanPath.Equals("/pt/faq", StringComparison.OrdinalIgnoreCase)
            || cleanPath.Equals("/zh/faq", StringComparison.OrdinalIgnoreCase))
        {
            var explicitCulture = appCultureService.TryGetExplicitCultureFromPath(cleanPath)
                ?? preferredCulture;

            var canonicalFaqPath = routeLocalization.BuildFaqPath(explicitCulture);
            if (!cleanPath.Equals(canonicalFaqPath, StringComparison.OrdinalIgnoreCase))
                return AppendQueryString(canonicalFaqPath, queryString);

            return null;
        }

        var segments = path
            .Split('/', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries);

        if (segments.Length == 4
            && segments[0].Equals("tv", StringComparison.OrdinalIgnoreCase)
            && segments[1].Equals("match", StringComparison.OrdinalIgnoreCase)
            && int.TryParse(segments[2], out var legacyTvMatchId))
        {
            return await BuildRedirectIfMismatchAsync(
                requestedPath: $"/tv/match/{segments[2]}/{segments[3]}",
                expectedPathFactory: slug => routeLocalization.BuildTvMatchPath(preferredCulture, legacyTvMatchId, slug),
                requestedSlug: segments[3],
                matchId: legacyTvMatchId,
                queryString,
                matchRouteLookup,
                cancellationToken);
        }

        if (segments.Length == 5
            && segments[1].Equals("tv", StringComparison.OrdinalIgnoreCase)
            && segments[2].Equals("match", StringComparison.OrdinalIgnoreCase)
            && int.TryParse(segments[3], out var localizedTvMatchId))
        {
            var normalizedCulture = routeLocalization.NormalizeCulture(segments[0]);

            return await BuildRedirectIfMismatchAsync(
                requestedPath: $"/{segments[0]}/tv/match/{segments[3]}/{segments[4]}",
                expectedPathFactory: slug => routeLocalization.BuildTvMatchPath(normalizedCulture, localizedTvMatchId, slug),
                requestedSlug: segments[4],
                matchId: localizedTvMatchId,
                queryString,
                matchRouteLookup,
                cancellationToken);
        }

        if (segments.Length == 4
            && segments[0].Equals("tv", StringComparison.OrdinalIgnoreCase)
            && segments[1].Equals("whale-ocean", StringComparison.OrdinalIgnoreCase)
            && int.TryParse(segments[2], out var legacyWhaleOceanId))
        {
            return await BuildRedirectIfMismatchAsync(
                requestedPath: $"/tv/whale-ocean/{segments[2]}/{segments[3]}",
                expectedPathFactory: slug => routeLocalization.BuildWhaleOceanPath(preferredCulture, legacyWhaleOceanId, slug),
                requestedSlug: segments[3],
                matchId: legacyWhaleOceanId,
                queryString,
                matchRouteLookup,
                cancellationToken);
        }

        if (segments.Length == 5
            && segments[1].Equals("tv", StringComparison.OrdinalIgnoreCase)
            && segments[2].Equals("whale-ocean", StringComparison.OrdinalIgnoreCase)
            && int.TryParse(segments[3], out var localizedWhaleOceanId))
        {
            var normalizedCulture = appCultureService.TryNormalizeRouteCulture(segments[0], out var whaleCulture)
                ? whaleCulture
                : preferredCulture;

            return await BuildRedirectIfMismatchAsync(
                requestedPath: $"/{segments[0]}/tv/whale-ocean/{segments[3]}/{segments[4]}",
                expectedPathFactory: slug => routeLocalization.BuildWhaleOceanPath(normalizedCulture, localizedWhaleOceanId, slug),
                requestedSlug: segments[4],
                matchId: localizedWhaleOceanId,
                queryString,
                matchRouteLookup,
                cancellationToken);
        }

        if (segments.Length == 4
            && segments[0].Equals("tv", StringComparison.OrdinalIgnoreCase)
            && segments[1].Equals("futures-multiverso", StringComparison.OrdinalIgnoreCase)
            && int.TryParse(segments[2], out var legacyMultiverseId))
        {
            return await BuildRedirectIfMismatchAsync(
                requestedPath: $"/tv/futures-multiverso/{segments[2]}/{segments[3]}",
                expectedPathFactory: slug => routeLocalization.BuildFuturesMultiversePath(preferredCulture, legacyMultiverseId, slug),
                requestedSlug: segments[3],
                matchId: legacyMultiverseId,
                queryString,
                matchRouteLookup,
                cancellationToken);
        }

        if (segments.Length == 5
            && segments[1].Equals("tv", StringComparison.OrdinalIgnoreCase)
            && segments[2].Equals("futures-multiverso", StringComparison.OrdinalIgnoreCase)
            && int.TryParse(segments[3], out var localizedMultiverseId))
        {
            var normalizedCulture = appCultureService.TryNormalizeRouteCulture(segments[0], out var multiverseCulture)
                ? multiverseCulture
                : preferredCulture;

            return await BuildRedirectIfMismatchAsync(
                requestedPath: $"/{segments[0]}/tv/futures-multiverso/{segments[3]}/{segments[4]}",
                expectedPathFactory: slug => routeLocalization.BuildFuturesMultiversePath(normalizedCulture, localizedMultiverseId, slug),
                requestedSlug: segments[4],
                matchId: localizedMultiverseId,
                queryString,
                matchRouteLookup,
                cancellationToken);
        }

        var normalizedQuery = string.IsNullOrWhiteSpace(queryString)
            ? string.Empty
            : (queryString.StartsWith('?') ? queryString : $"?{queryString}");
        var isPressureVideoCapture = Uri.TryCreate($"https://local{cleanPath}{normalizedQuery}", UriKind.Absolute, out var pressureUri)
            && ArenaPressurePageRouting.IsVideoCaptureRequest(pressureUri);

        if (!isPressureVideoCapture
            && segments.Length == 4
            && segments[0].Equals("tv", StringComparison.OrdinalIgnoreCase)
            && segments[1].Equals("pressure", StringComparison.OrdinalIgnoreCase)
            && int.TryParse(segments[2], out var legacyPressureId))
        {
            return await BuildRedirectIfMismatchAsync(
                requestedPath: $"/tv/pressure/{segments[2]}/{segments[3]}",
                expectedPathFactory: slug => routeLocalization.BuildArenaPressurePath(preferredCulture, legacyPressureId, slug),
                requestedSlug: segments[3],
                matchId: legacyPressureId,
                queryString,
                matchRouteLookup,
                cancellationToken);
        }

        if (!isPressureVideoCapture
            && segments.Length == 5
            && segments[1].Equals("tv", StringComparison.OrdinalIgnoreCase)
            && segments[2].Equals("pressure", StringComparison.OrdinalIgnoreCase)
            && int.TryParse(segments[3], out var localizedPressureId))
        {
            var normalizedCulture = appCultureService.TryNormalizeRouteCulture(segments[0], out var pressureCulture)
                ? pressureCulture
                : preferredCulture;

            return await BuildRedirectIfMismatchAsync(
                requestedPath: $"/{segments[0]}/tv/pressure/{segments[3]}/{segments[4]}",
                expectedPathFactory: slug => routeLocalization.BuildArenaPressurePath(normalizedCulture, localizedPressureId, slug),
                requestedSlug: segments[4],
                matchId: localizedPressureId,
                queryString,
                matchRouteLookup,
                cancellationToken);
        }

        if (segments.Length == 5
            && segments[1].Equals("tv", StringComparison.OrdinalIgnoreCase)
            && segments[2].Equals("candle", StringComparison.OrdinalIgnoreCase)
            && int.TryParse(segments[3], out var localizedCandleId))
        {
            var normalizedCulture = appCultureService.TryNormalizeRouteCulture(segments[0], out var candleCulture)
                ? candleCulture
                : preferredCulture;

            return await BuildRedirectIfMismatchAsync(
                requestedPath: $"/{segments[0]}/tv/candle/{segments[3]}/{segments[4]}",
                expectedPathFactory: slug => routeLocalization.BuildCandleBattlesPath(normalizedCulture, localizedCandleId, slug),
                requestedSlug: segments[4],
                matchId: localizedCandleId,
                queryString,
                matchRouteLookup,
                cancellationToken);
        }

        if (segments.Length == 4
            && segments[1].Equals("candle", StringComparison.OrdinalIgnoreCase)
            && int.TryParse(segments[2], out var localizedCandleV2Id))
        {
            var normalizedCulture = appCultureService.TryNormalizeRouteCulture(segments[0], out var candleV2Culture)
                ? candleV2Culture
                : preferredCulture;

            return await BuildRedirectIfMismatchAsync(
                requestedPath: $"/{segments[0]}/candle/{segments[2]}/{segments[3]}",
                expectedPathFactory: slug => routeLocalization.BuildCandleBattleV2Path(normalizedCulture, localizedCandleV2Id, slug),
                requestedSlug: segments[3],
                matchId: localizedCandleV2Id,
                queryString,
                matchRouteLookup,
                cancellationToken);
        }

        if (segments.Length is < 3 or > 4)
            return null;

        if (segments.Length == 3 && segments[0].Equals("match", StringComparison.OrdinalIgnoreCase))
        {
            if (int.TryParse(segments[1], out var canonicalId))
            {
                return await BuildRedirectIfMismatchAsync(
                    requestedPath: $"/match/{segments[1]}/{segments[2]}",
                    expectedPathFactory: slug => routeLocalization.BuildLocalizedPath(AppCultureService.DefaultRouteCulture, canonicalId, slug),
                    requestedSlug: segments[2],
                    matchId: canonicalId,
                    queryString,
                    matchRouteLookup,
                    cancellationToken);
            }

            if (int.TryParse(segments[2], out var legacyId))
            {
                var officialRoute = await matchRouteLookup.GetMatchRouteAsync(legacyId, cancellationToken);
                var slug = officialRoute?.Slug ?? matchSlugHelper.ParseLegacySlug(segments[1]);

                if (!string.IsNullOrWhiteSpace(slug))
                    return AppendQueryString(routeLocalization.BuildLocalizedPath(AppCultureService.DefaultRouteCulture, legacyId, slug), queryString);
            }
        }

        if (segments.Length == 3 && segments[0].Equals("partida", StringComparison.OrdinalIgnoreCase))
        {
            if (int.TryParse(segments[1], out var matchId))
            {
                return await BuildRedirectIfMismatchAsync(
                    requestedPath: $"/partida/{segments[1]}/{segments[2]}",
                    expectedPathFactory: slug => routeLocalization.BuildLocalizedPath(AppCultureService.SecondaryRouteCulture, matchId, slug),
                    requestedSlug: segments[2],
                    matchId,
                    queryString,
                    matchRouteLookup,
                    cancellationToken);
            }
        }

        if (segments.Length == 4
            && int.TryParse(segments[2], out var localizedId)
            && routeLocalization.IsKnownMatchSegment(segments[1]))
        {
            var normalizedCulture = routeLocalization.NormalizeCulture(segments[0]);

            return await BuildRedirectIfMismatchAsync(
                requestedPath: $"/{segments[0]}/{segments[1]}/{segments[2]}/{segments[3]}",
                expectedPathFactory: slug => routeLocalization.BuildLocalizedPath(normalizedCulture, localizedId, slug),
                requestedSlug: segments[3],
                matchId: localizedId,
                queryString,
                matchRouteLookup,
                cancellationToken);
        }

        return null;
    }

    private static async Task<string?> BuildRedirectIfMismatchAsync(
        string requestedPath,
        Func<string, string> expectedPathFactory,
        string requestedSlug,
        int matchId,
        string? queryString,
        IMatchRouteLookupService matchRouteLookup,
        CancellationToken cancellationToken)
    {
        var officialRoute = await matchRouteLookup.GetMatchRouteAsync(matchId, cancellationToken);
        if (officialRoute is null)
            return null;

        var expectedPath = expectedPathFactory(officialRoute.Slug);
        var normalizedRequestedSlug = SafeUnescape(requestedSlug);
        if (SafeUnescape(requestedPath).Equals(SafeUnescape(expectedPath), StringComparison.OrdinalIgnoreCase)
            && normalizedRequestedSlug.Equals(officialRoute.Slug, StringComparison.Ordinal))
        {
            return null;
        }

        return AppendQueryString(expectedPath, queryString);
    }

    private static string SafeUnescape(string value)
    {
        try
        {
            return Uri.UnescapeDataString(value);
        }
        catch
        {
            return value;
        }
    }

    private static string AppendQueryString(string path, string? queryString)
        => string.IsNullOrWhiteSpace(queryString) ? path : $"{path}{queryString}";

    /// <summary>
    /// <c>/social/price-crossover/{matchId}</c> sem prefixo de cultura. Somente esta forma
    /// redireciona; as formas ja localizadas seguem direto para o roteamento.
    /// </summary>
    private static bool IsCulturelessPriceCrossoverPath(string cleanPath)
    {
        var segments = cleanPath.Trim('/')
            .Split('/', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries);

        return segments.Length == 3
            && string.Equals(segments[0], "social", StringComparison.OrdinalIgnoreCase)
            && string.Equals(segments[1], "price-crossover", StringComparison.OrdinalIgnoreCase);
    }
}
