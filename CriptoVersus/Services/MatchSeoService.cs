using DTOs;
using System.Globalization;
using System.Net;
using System.Text;
using System.Text.Json;

namespace CriptoVersus.Web.Services;

public sealed class MatchSeoService
{
    private readonly AppCultureService _appCultureService;
    private readonly IConfiguration _configuration;
    private readonly LocalizationService _localizationService;
    private readonly MatchSlugHelper _matchSlugHelper;
    private readonly RouteLocalizationService _routeLocalization;
    private readonly SupportedLanguageCatalog _languages;

    public MatchSeoService(
        AppCultureService appCultureService,
        IConfiguration configuration,
        LocalizationService localizationService,
        MatchSlugHelper matchSlugHelper,
        RouteLocalizationService routeLocalization,
        SupportedLanguageCatalog languages)
    {
        _appCultureService = appCultureService;
        _configuration = configuration;
        _localizationService = localizationService;
        _matchSlugHelper = matchSlugHelper;
        _routeLocalization = routeLocalization;
        _languages = languages;
    }

    public string BuildCanonicalUrl(string? culture, int id, string slug, string? fallbackBaseUri = null)
        => SeoDefaults.BuildPublicAbsoluteUrl(_configuration, _routeLocalization.BuildLocalizedPath(_appCultureService.NormalizeRouteCulture(culture), id, slug));

    public string BuildSocialImageUrl(string? culture, int id, string slug, string? fallbackBaseUri = null)
        => SeoDefaults.BuildPublicAbsoluteUrl(_configuration, $"/social-images/match/{id}/{slug}.svg");

    public IReadOnlyList<AlternateLink> BuildAlternateLinks(int id, string slug, string? fallbackBaseUri = null)
        => _languages.EnabledLanguages
            .Select(language => new AlternateLink(
                _routeLocalization.GetHrefLang(language.RouteCulture),
                SeoDefaults.BuildPublicAbsoluteUrl(_configuration, _routeLocalization.BuildLocalizedPath(language.RouteCulture, id, slug))))
            .ToArray();

    public string BuildTitle(MatchDto match, string? culture)
    {
        var normalizedCulture = _appCultureService.NormalizeRouteCulture(culture);
        var (coinA, coinB) = GetCoinLabels(match);

        return NormalizeStatus(match.Status) switch
        {
            MatchSeoStatus.Completed => _localizationService.T("match.seo.completed.title", normalizedCulture, coinA, coinB),
            MatchSeoStatus.Ongoing => _localizationService.T("match.seo.live.title", normalizedCulture, coinA, coinB),
            MatchSeoStatus.Pending => _localizationService.T("match.seo.pending.title", normalizedCulture, coinA, coinB),
            _ => _localizationService.T("match.seo.fallback.title", normalizedCulture, coinA, coinB)
        };
    }

    public string BuildDescription(MatchDto match, string? culture = null)
    {
        var (coinA, coinB) = GetCoinLabels(match);
        var normalizedCulture = _appCultureService.NormalizeRouteCulture(culture);

        return NormalizeStatus(match.Status) switch
        {
            MatchSeoStatus.Completed => _localizationService.T("match.seo.completed.description", normalizedCulture, coinA, coinB),
            MatchSeoStatus.Ongoing => _localizationService.T("match.seo.live.description", normalizedCulture, coinA, coinB),
            MatchSeoStatus.Pending => _localizationService.T("match.seo.pending.description", normalizedCulture, coinA, coinB),
            _ => _localizationService.T("match.seo.fallback.description", normalizedCulture, coinA, coinB)
        };
    }

    public MatchSeoMetadata BuildMetadata(
        MatchDto match,
        string slug,
        string? culture,
        string? fallbackBaseUri = null)
    {
        var normalizedCulture = _appCultureService.NormalizeRouteCulture(culture);
        var canonicalUrl = BuildCanonicalUrl(normalizedCulture, match.MatchId, slug, fallbackBaseUri);
        var alternateLinks = BuildAlternateLinks(match.MatchId, slug, fallbackBaseUri);
        var description = BuildDescription(match, culture);
        var ogTitle = $"{FormatCoinLabel(match.TeamA)} vs {FormatCoinLabel(match.TeamB)} | CriptoVersus";
        var socialImageUrl = BuildSocialImageUrl(normalizedCulture, match.MatchId, slug, fallbackBaseUri);

        return new MatchSeoMetadata
        {
            Title = BuildTitle(match, normalizedCulture),
            Description = string.IsNullOrWhiteSpace(description)
                ? _localizationService.T("match.seo.fallback.description", normalizedCulture, FormatCoinLabel(match.TeamA), FormatCoinLabel(match.TeamB))
                : description,
            Keywords = string.Join(", ", BuildKeywordList(normalizedCulture)),
            CanonicalUrl = canonicalUrl,
            AlternateLinks = alternateLinks,
            OpenGraphTitle = ogTitle,
            OpenGraphDescription = description,
            OpenGraphUrl = canonicalUrl,
            OpenGraphLocale = _appCultureService.ToOgLocale(normalizedCulture),
            OpenGraphAlternateLocale = _appCultureService.GetAlternateOgLocale(normalizedCulture),
            OpenGraphImageUrl = socialImageUrl,
            TwitterImageUrl = socialImageUrl,
            SocialImageAlt = _localizationService.T("match.seo.fallback.title", normalizedCulture, FormatCoinLabel(match.TeamA), FormatCoinLabel(match.TeamB)),
            TwitterTitle = BuildTitle(match, normalizedCulture),
            TwitterDescription = description,
            XDefaultUrl = SeoDefaults.BuildPublicAbsoluteUrl(_configuration, _routeLocalization.BuildLocalizedPath(AppCultureService.DefaultRouteCulture, match.MatchId, slug)),
            TwitterCard = "summary_large_image",
            StructuredDataMarkup = BuildStructuredDataMarkup(match, normalizedCulture, canonicalUrl, socialImageUrl)
        };
    }

    public MatchSeoMetadata BuildExperienceMetadata(
        MatchDto match,
        string slug,
        string? culture,
        MatchExperienceSeo experience,
        string? fallbackBaseUri = null,
        bool isBacktest = false)
    {
        var normalizedCulture = _appCultureService.NormalizeRouteCulture(culture);
        var (coinA, coinB) = GetCoinLabels(match);
        var experienceKey = experience switch
        {
            MatchExperienceSeo.WhaleOcean => "whaleOcean",
            MatchExperienceSeo.FuturesMultiverse => "futuresMultiverse",
            MatchExperienceSeo.ArenaPressure => "arenaPressure",
            _ => "candleBattles"
        };
        var experienceName = experience switch
        {
            MatchExperienceSeo.WhaleOcean => "Whale Ocean 3D",
            MatchExperienceSeo.FuturesMultiverse => "Futures Multiverse",
            MatchExperienceSeo.ArenaPressure => "Arena Pressure",
            _ => "Candle Battles"
        };
        var path = BuildExperiencePath(experience, normalizedCulture, match.MatchId, slug);
        var canonicalUrl = SeoDefaults.BuildPublicAbsoluteUrl(_configuration, path);
        var status = NormalizeStatus(match.Status);

        var (title, description) = experience switch
        {
            MatchExperienceSeo.FuturesMultiverse => BuildFuturesMultiverseCopy(normalizedCulture, coinA, coinB, status, isBacktest),
            MatchExperienceSeo.ArenaPressure => BuildArenaPressureCopy(normalizedCulture, coinA, coinB, status),
            _ => (
                _localizationService.T($"{experienceKey}.seoTitle", normalizedCulture, coinA, coinB),
                _localizationService.T($"{experienceKey}.seoDescription", normalizedCulture, coinA, coinB)
            )
        };

        var socialImageUrl = BuildSocialImageUrl(normalizedCulture, match.MatchId, slug, fallbackBaseUri);
        var usesRichMatchSchema = experience is MatchExperienceSeo.FuturesMultiverse or MatchExperienceSeo.ArenaPressure;
        var keywordList = usesRichMatchSchema
            ? BuildExperienceKeywordList(experienceKey, normalizedCulture, coinA, coinB)
            : [];
        var keywords = keywordList.Length > 0 ? string.Join(", ", keywordList) : string.Empty;

        var structuredDataMarkup = usesRichMatchSchema
            ? BuildRichExperienceStructuredDataMarkup(
                match,
                experienceName,
                title,
                description,
                keywordList,
                normalizedCulture,
                canonicalUrl,
                socialImageUrl)
            : BuildExperienceStructuredDataMarkup(
                experienceName,
                title,
                description,
                normalizedCulture,
                canonicalUrl,
                socialImageUrl);

        return new MatchSeoMetadata
        {
            Title = title,
            Description = description,
            Keywords = keywords,
            CanonicalUrl = canonicalUrl,
            AlternateLinks = BuildExperienceAlternateLinks(experience, match.MatchId, slug),
            OpenGraphTitle = title,
            OpenGraphDescription = description,
            OpenGraphUrl = canonicalUrl,
            OpenGraphLocale = _appCultureService.ToOgLocale(normalizedCulture),
            OpenGraphAlternateLocale = _appCultureService.GetAlternateOgLocale(normalizedCulture),
            OpenGraphImageUrl = socialImageUrl,
            TwitterImageUrl = socialImageUrl,
            SocialImageAlt = $"{coinA} vs {coinB} | {experienceName}",
            TwitterTitle = title,
            TwitterDescription = description,
            XDefaultUrl = SeoDefaults.BuildPublicAbsoluteUrl(
                _configuration,
                BuildExperiencePath(experience, AppCultureService.DefaultRouteCulture, match.MatchId, slug)),
            TwitterCard = "summary_large_image",
            StructuredDataMarkup = structuredDataMarkup
        };
    }

    public string BuildExperiencePath(MatchExperienceSeo experience, string? culture, int matchId, string slug)
        => experience switch
        {
            MatchExperienceSeo.WhaleOcean => _routeLocalization.BuildWhaleOceanPath(culture, matchId, slug),
            MatchExperienceSeo.FuturesMultiverse => _routeLocalization.BuildFuturesMultiversePath(culture, matchId, slug),
            MatchExperienceSeo.ArenaPressure => _routeLocalization.BuildArenaPressurePath(culture, matchId, slug),
            _ => _routeLocalization.BuildCandleBattlesPath(culture, matchId, slug)
        };

    public IReadOnlyList<AlternateLink> BuildExperienceAlternateLinks(
        MatchExperienceSeo experience,
        int matchId,
        string slug)
        => _languages.EnabledLanguages
            .Select(language => new AlternateLink(
                _routeLocalization.GetHrefLang(language.RouteCulture),
                SeoDefaults.BuildPublicAbsoluteUrl(
                    _configuration,
                    BuildExperiencePath(experience, language.RouteCulture, matchId, slug))))
            .ToArray();

    public string BuildSocialImageSvg(MatchDto match)
    {
        var teamA = FormatCoinLabel(match.TeamA);
        var teamB = FormatCoinLabel(match.TeamB);
        var score = $"{match.ScoreA} x {match.ScoreB}";
        var status = NormalizeStatus(match.Status) switch
        {
            MatchSeoStatus.Ongoing => _localizationService.T("match.status.ongoing", AppCultureService.DefaultRouteCulture),
            MatchSeoStatus.Completed => _localizationService.T("match.status.completed", AppCultureService.DefaultRouteCulture),
            MatchSeoStatus.Pending => _localizationService.T("match.status.pending", AppCultureService.DefaultRouteCulture),
            _ => string.IsNullOrWhiteSpace(match.Status) ? "PARTIDA" : match.Status.Trim().ToUpperInvariant()
        };

        var minuteText = NormalizeStatus(match.Status) switch
        {
            MatchSeoStatus.Ongoing => $"{Math.Max(match.ElapsedMinutes, 0)}'",
            MatchSeoStatus.Completed => "RESULTADO FINAL",
            MatchSeoStatus.Pending => "AGUARDANDO INICIO",
            _ => "CRYPTO ARENA"
        };

        var pctA = FormatSignedPercent(match.PctA);
        var pctB = FormatSignedPercent(match.PctB);
        var matchId = $"MATCH #{match.MatchId}";
        var poolA = $"{match.PoolStrengthTeamA}% POOL";
        var poolB = $"{match.PoolStrengthTeamB}% POOL";

        return $$"""
<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" viewBox="0 0 1200 630" role="img" aria-labelledby="title desc">
  <title id="title">CriptoVersus - social share</title>
  <desc id="desc">Resumo visual da partida para compartilhamento social.</desc>
  <defs>
    <linearGradient id="bg" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#061a1e"/>
      <stop offset="55%" stop-color="#0b1220"/>
      <stop offset="100%" stop-color="#241128"/>
    </linearGradient>
    <linearGradient id="cardA" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="rgba(16,185,129,.22)"/>
      <stop offset="100%" stop-color="rgba(15,23,42,.88)"/>
    </linearGradient>
    <linearGradient id="cardB" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="rgba(168,85,247,.18)"/>
      <stop offset="100%" stop-color="rgba(15,23,42,.88)"/>
    </linearGradient>
    <linearGradient id="scoreCard" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="rgba(255,255,255,.08)"/>
      <stop offset="100%" stop-color="rgba(255,255,255,.02)"/>
    </linearGradient>
  </defs>
  <rect width="1200" height="630" rx="34" fill="url(#bg)"/>
  <rect x="20" y="20" width="1160" height="590" rx="30" fill="none" stroke="rgba(255,255,255,.08)"/>
  <text x="64" y="76" fill="rgba(255,255,255,.62)" font-size="18" font-family="Arial, Helvetica, sans-serif" font-weight="700" letter-spacing="6">CRIPTO ARENA</text>
  <text x="64" y="126" fill="#f8fafc" font-size="54" font-family="Arial, Helvetica, sans-serif" font-weight="900">{{EscapeXml(teamA)}} vs {{EscapeXml(teamB)}}</text>
  <rect x="882" y="44" width="152" height="54" rx="27" fill="rgba(37,99,235,.14)" stroke="rgba(148,163,184,.2)"/>
  <text x="958" y="78" text-anchor="middle" fill="#f8fafc" font-size="24" font-family="Arial, Helvetica, sans-serif" font-weight="800">{{EscapeXml(status)}}</text>
  <rect x="1048" y="44" width="108" height="54" rx="27" fill="rgba(255,255,255,.06)" stroke="rgba(255,255,255,.1)"/>
  <text x="1102" y="78" text-anchor="middle" fill="#e2e8f0" font-size="22" font-family="Arial, Helvetica, sans-serif" font-weight="800">{{EscapeXml(matchId)}}</text>
  <rect x="64" y="168" width="330" height="210" rx="28" fill="url(#cardA)" stroke="rgba(255,255,255,.09)"/>
  <rect x="806" y="168" width="330" height="210" rx="28" fill="url(#cardB)" stroke="rgba(255,255,255,.09)"/>
  <rect x="426" y="168" width="348" height="210" rx="28" fill="url(#scoreCard)" stroke="rgba(255,255,255,.09)"/>
  <text x="96" y="232" fill="#f8fafc" font-size="40" font-family="Arial, Helvetica, sans-serif" font-weight="900">{{EscapeXml(teamA)}}</text>
  <text x="96" y="272" fill="#00f39a" font-size="28" font-family="Arial, Helvetica, sans-serif" font-weight="800">{{EscapeXml(pctA)}}</text>
  <text x="96" y="326" fill="rgba(255,255,255,.58)" font-size="21" font-family="Arial, Helvetica, sans-serif" font-weight="700" letter-spacing="2">{{EscapeXml(poolA)}}</text>
  <text x="96" y="356" fill="rgba(255,255,255,.42)" font-size="19" font-family="Arial, Helvetica, sans-serif">{{EscapeXml($"{match.BetCountTeamA} apostas")}}</text>
  <text x="96" y="386" fill="rgba(255,255,255,.42)" font-size="19" font-family="Arial, Helvetica, sans-serif">{{EscapeXml($"{FormatCompactNumber(match.TotalAmountTeamA)} volume")}}</text>
  <text x="970" y="232" text-anchor="middle" fill="#f8fafc" font-size="40" font-family="Arial, Helvetica, sans-serif" font-weight="900">{{EscapeXml(teamB)}}</text>
  <text x="970" y="272" text-anchor="middle" fill="#00f39a" font-size="28" font-family="Arial, Helvetica, sans-serif" font-weight="800">{{EscapeXml(pctB)}}</text>
  <text x="970" y="326" text-anchor="middle" fill="rgba(255,255,255,.58)" font-size="21" font-family="Arial, Helvetica, sans-serif" font-weight="700" letter-spacing="2">{{EscapeXml(poolB)}}</text>
  <text x="970" y="356" text-anchor="middle" fill="rgba(255,255,255,.42)" font-size="19" font-family="Arial, Helvetica, sans-serif">{{EscapeXml($"{match.BetCountTeamB} apostas")}}</text>
  <text x="970" y="386" text-anchor="middle" fill="rgba(255,255,255,.42)" font-size="19" font-family="Arial, Helvetica, sans-serif">{{EscapeXml($"{FormatCompactNumber(match.TotalAmountTeamB)} volume")}}</text>
  <text x="600" y="252" text-anchor="middle" fill="#f8fafc" font-size="88" font-family="Arial, Helvetica, sans-serif" font-weight="900">{{EscapeXml(score)}}</text>
  <text x="600" y="305" text-anchor="middle" fill="rgba(255,255,255,.56)" font-size="22" font-family="Arial, Helvetica, sans-serif" font-weight="800" letter-spacing="3">CRONOMETRO</text>
  <text x="600" y="346" text-anchor="middle" fill="#f8fafc" font-size="34" font-family="Arial, Helvetica, sans-serif" font-weight="900">{{EscapeXml(minuteText)}}</text>
  <rect x="64" y="418" width="1072" height="124" rx="26" fill="rgba(255,255,255,.03)" stroke="rgba(255,255,255,.08)"/>
  <text x="96" y="468" fill="#f8fafc" font-size="24" font-family="Arial, Helvetica, sans-serif" font-weight="800">Acompanhe ao vivo no CriptoVersus</text>
  <text x="96" y="508" fill="rgba(255,255,255,.66)" font-size="22" font-family="Arial, Helvetica, sans-serif">Placar, desempenho, volume e clima de arena em tempo real.</text>
  <text x="96" y="578" fill="rgba(255,255,255,.88)" font-size="32" font-family="Arial, Helvetica, sans-serif" font-weight="900" letter-spacing="2">CRIPTOVERSUS</text>
</svg>
""";
    }

    private (string CoinA, string CoinB) GetCoinLabels(MatchDto match)
        => (FormatCoinLabel(match.TeamA), FormatCoinLabel(match.TeamB));

    private string FormatCoinLabel(string ticker)
    {
        var normalized = _matchSlugHelper.NormalizeTicker(ticker);
        return string.IsNullOrWhiteSpace(normalized)
            ? ticker
            : normalized.ToUpperInvariant();
    }

    private static string FormatSignedPercent(decimal? value)
    {
        if (!value.HasValue)
            return "0.00%";

        return value.Value >= 0
            ? $"+{value.Value:0.00}%"
            : $"{value.Value:0.00}%";
    }

    private static string FormatCompactNumber(decimal value)
    {
        var abs = Math.Abs(value);
        if (abs >= 1_000_000_000m)
            return $"{value / 1_000_000_000m:0.##}B";
        if (abs >= 1_000_000m)
            return $"{value / 1_000_000m:0.##}M";
        if (abs >= 1_000m)
            return $"{value / 1_000m:0.##}K";

        return $"{value:0.##} SOL";
    }

    private static string EscapeXml(string? value)
        => WebUtility.HtmlEncode(value ?? string.Empty);

    private (string Title, string Description) BuildFuturesMultiverseCopy(
        string culture,
        string coinA,
        string coinB,
        MatchSeoStatus status,
        bool isBacktest)
    {
        if (isBacktest)
        {
            return (
                _localizationService.T("futuresMultiverse.seoTitleBacktest", culture, coinA, coinB),
                _localizationService.T("futuresMultiverse.seoDescriptionBacktest", culture, coinA, coinB)
            );
        }

        return status switch
        {
            MatchSeoStatus.Completed => (
                _localizationService.T("futuresMultiverse.seoTitleCompleted", culture, coinA, coinB),
                _localizationService.T("futuresMultiverse.seoDescriptionCompleted", culture, coinA, coinB)
            ),
            MatchSeoStatus.Pending => (
                _localizationService.T("futuresMultiverse.seoTitlePending", culture, coinA, coinB),
                _localizationService.T("futuresMultiverse.seoDescriptionPending", culture, coinA, coinB)
            ),
            _ => (
                _localizationService.T("futuresMultiverse.seoTitle", culture, coinA, coinB),
                _localizationService.T("futuresMultiverse.seoDescription", culture, coinA, coinB)
            )
        };
    }

    private (string Title, string Description) BuildArenaPressureCopy(
        string culture,
        string coinA,
        string coinB,
        MatchSeoStatus status)
        => status switch
        {
            MatchSeoStatus.Completed => (
                _localizationService.T("arenaPressure.seoTitleCompleted", culture, coinA, coinB),
                _localizationService.T("arenaPressure.seoDescriptionCompleted", culture, coinA, coinB)
            ),
            MatchSeoStatus.Pending => (
                _localizationService.T("arenaPressure.seoTitlePending", culture, coinA, coinB),
                _localizationService.T("arenaPressure.seoDescriptionPending", culture, coinA, coinB)
            ),
            _ => (
                _localizationService.T("arenaPressure.seoTitle", culture, coinA, coinB),
                _localizationService.T("arenaPressure.seoDescription", culture, coinA, coinB)
            )
        };

    private string[] BuildExperienceKeywordList(string experienceKey, string culture, string coinA, string coinB)
    {
        var raw = _localizationService.T($"{experienceKey}.seoKeywords", culture);
        var items = raw
            .Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries)
            .ToList();
        items.Add($"{coinA} vs {coinB}");
        return items.ToArray();
    }

    private string BuildRichExperienceStructuredDataMarkup(
        MatchDto match,
        string experienceName,
        string title,
        string description,
        string[] keywords,
        string culture,
        string canonicalUrl,
        string socialImageUrl)
    {
        var coinA = FormatCoinLabel(match.TeamA);
        var coinB = FormatCoinLabel(match.TeamB);
        var competitors = new object[]
        {
            new Dictionary<string, object?> { ["@type"] = "SportsTeam", ["name"] = coinA },
            new Dictionary<string, object?> { ["@type"] = "SportsTeam", ["name"] = coinB }
        };

        var siteUrl = SeoDefaults.BuildPublicAbsoluteUrl(_configuration, _routeLocalization.BuildHomePath(culture));
        var webPage = new Dictionary<string, object?>
        {
            ["@type"] = "WebPage",
            ["name"] = title,
            ["description"] = description,
            ["abstract"] = description,
            ["about"] = keywords,
            ["keywords"] = keywords,
            ["url"] = canonicalUrl,
            ["inLanguage"] = _appCultureService.ToHrefLang(culture),
            ["image"] = socialImageUrl,
            ["isPartOf"] = new Dictionary<string, object?>
            {
                ["@type"] = "WebSite",
                ["name"] = "CriptoVersus",
                ["url"] = siteUrl
            },
            ["publisher"] = new Dictionary<string, object?>
            {
                ["@type"] = "Organization",
                ["name"] = "CriptoVersus",
                ["url"] = siteUrl
            }
        };

        var sportsEvent = new Dictionary<string, object?>
        {
            ["@type"] = "SportsEvent",
            ["name"] = $"{coinA} vs {coinB} — {experienceName}",
            ["description"] = description,
            ["abstract"] = description,
            ["about"] = keywords,
            ["keywords"] = keywords,
            ["eventStatus"] = NormalizeStatus(match.Status) switch
            {
                MatchSeoStatus.Completed => "https://schema.org/EventCompleted",
                MatchSeoStatus.Ongoing => "https://schema.org/EventInProgress",
                _ => "https://schema.org/EventScheduled"
            },
            ["startDate"] = FormatSchemaDate(match.StartTime),
            ["endDate"] = NormalizeStatus(match.Status) == MatchSeoStatus.Completed ? FormatSchemaDate(match.EndTime) : null,
            ["url"] = canonicalUrl,
            ["location"] = new Dictionary<string, object?>
            {
                ["@type"] = "VirtualLocation",
                ["url"] = canonicalUrl
            },
            ["organizer"] = new Dictionary<string, object?>
            {
                ["@type"] = "Organization",
                ["name"] = "CriptoVersus",
                ["url"] = SeoDefaults.BuildPublicAbsoluteUrl(_configuration, string.Empty).TrimEnd('/')
            },
            ["competitor"] = competitors,
            ["performer"] = competitors,
            ["image"] = new[] { socialImageUrl }
        };

        RemoveNullValues(webPage);
        RemoveNullValues(sportsEvent);

        return JsonSerializer.Serialize(new Dictionary<string, object?>
        {
            ["@context"] = "https://schema.org",
            ["@graph"] = new object[] { webPage, sportsEvent }
        });
    }

    private string BuildStructuredDataMarkup(MatchDto match, string culture, string canonicalUrl, string socialImageUrl)
    {
        var description = BuildDescription(match, culture);
        var abstractText = BuildAbstract(match, culture);
        var keywords = BuildKeywordList(culture);
        var competitors = new object[]
        {
            new Dictionary<string, object?> { ["@type"] = "SportsTeam", ["name"] = FormatCoinLabel(match.TeamA) },
            new Dictionary<string, object?> { ["@type"] = "SportsTeam", ["name"] = FormatCoinLabel(match.TeamB) }
        };

        var siteUrl = SeoDefaults.BuildPublicAbsoluteUrl(_configuration, _routeLocalization.BuildHomePath(culture));
        var webPage = new Dictionary<string, object?>
        {
            ["@type"] = "WebPage",
            ["name"] = BuildTitle(match, culture),
            ["description"] = description,
            ["abstract"] = abstractText,
            ["about"] = keywords,
            ["keywords"] = keywords,
            ["url"] = canonicalUrl,
            ["inLanguage"] = _appCultureService.ToHrefLang(culture),
            ["isPartOf"] = new Dictionary<string, object?>
            {
                ["@type"] = "WebSite",
                ["name"] = "CriptoVersus",
                ["url"] = siteUrl
            },
            ["publisher"] = new Dictionary<string, object?>
            {
                ["@type"] = "Organization",
                ["name"] = "CriptoVersus",
                ["url"] = siteUrl
            }
        };

        var sportsEvent = new Dictionary<string, object?>
        {
            ["@type"] = "SportsEvent",
            ["name"] = $"{FormatCoinLabel(match.TeamA)} vs {FormatCoinLabel(match.TeamB)}",
            ["description"] = description,
            ["abstract"] = abstractText,
            ["about"] = keywords,
            ["keywords"] = keywords,
            ["eventStatus"] = NormalizeStatus(match.Status) switch
            {
                MatchSeoStatus.Completed => "https://schema.org/EventCompleted",
                MatchSeoStatus.Ongoing => "https://schema.org/EventInProgress",
                _ => "https://schema.org/EventScheduled"
            },
            ["startDate"] = FormatSchemaDate(match.StartTime),
            ["endDate"] = NormalizeStatus(match.Status) == MatchSeoStatus.Completed ? FormatSchemaDate(match.EndTime) : null,
            ["url"] = canonicalUrl,
            ["location"] = new Dictionary<string, object?>
            {
                ["@type"] = "VirtualLocation",
                ["url"] = canonicalUrl
            },
            ["organizer"] = new Dictionary<string, object?>
            {
                ["@type"] = "Organization",
                ["name"] = "CriptoVersus",
                ["url"] = SeoDefaults.BuildPublicAbsoluteUrl(_configuration, string.Empty).TrimEnd('/')
            },
            ["competitor"] = competitors,
            ["performer"] = competitors,
            ["image"] = new[] { socialImageUrl }
        };

        RemoveNullValues(webPage);
        RemoveNullValues(sportsEvent);

        return JsonSerializer.Serialize(new Dictionary<string, object?>
        {
            ["@context"] = "https://schema.org",
            ["@graph"] = new object[] { webPage, sportsEvent }
        });
    }

    private string BuildExperienceStructuredDataMarkup(
        string experienceName,
        string title,
        string description,
        string culture,
        string canonicalUrl,
        string socialImageUrl)
    {
        var siteUrl = SeoDefaults.BuildPublicAbsoluteUrl(_configuration, _routeLocalization.BuildHomePath(culture));
        var webPage = new Dictionary<string, object?>
        {
            ["@type"] = "WebPage",
            ["name"] = title,
            ["description"] = description,
            ["url"] = canonicalUrl,
            ["inLanguage"] = _appCultureService.ToHrefLang(culture),
            ["image"] = socialImageUrl,
            ["about"] = new Dictionary<string, object?>
            {
                ["@type"] = "CreativeWork",
                ["name"] = experienceName
            },
            ["isPartOf"] = new Dictionary<string, object?>
            {
                ["@type"] = "WebSite",
                ["name"] = "CriptoVersus",
                ["url"] = siteUrl
            },
            ["publisher"] = new Dictionary<string, object?>
            {
                ["@type"] = "Organization",
                ["name"] = "CriptoVersus",
                ["url"] = siteUrl
            }
        };

        return JsonSerializer.Serialize(new Dictionary<string, object?>
        {
            ["@context"] = "https://schema.org",
            ["@graph"] = new[] { webPage }
        });
    }

    private string BuildAbstract(MatchDto match, string culture)
    {
        var coinA = FormatCoinLabel(match.TeamA);
        var coinB = FormatCoinLabel(match.TeamB);

        return string.Equals(culture, AppCultureService.SecondaryRouteCulture, StringComparison.OrdinalIgnoreCase)
            ? $"Simula\u00E7\u00E3o cripto de mercado ao vivo entre {coinA} e {coinB} no CriptoVersus, onde usu\u00E1rios podem escolher um lado, revisar pools da partida e acompanhar sinais p\u00FAblicos de mercado para an\u00E1lise educacional."
            : string.Equals(culture, AppCultureService.TertiaryRouteCulture, StringComparison.OrdinalIgnoreCase)
                ? $"{coinA} \u4E0E {coinB} \u5728 CriptoVersus \u4E0A\u8FDB\u884C\u5B9E\u65F6\u52A0\u5BC6\u8D27\u5E01\u5E02\u573A\u6A21\u62DF\u5BF9\u6218\uFF0C\u7528\u6237\u53EF\u4EE5\u9009\u62E9\u9635\u8425\u3001\u67E5\u770B\u5BF9\u6218\u6C60\uFF0C\u5E76\u8DDF\u8E2A\u516C\u5F00\u5E02\u573A\u4FE1\u53F7\u7528\u4E8E\u6559\u80B2\u6027\u5206\u6790\u3002"
                : $"CriptoVersus is a live crypto battle arena where users can open positions on {coinA} or {coinB}, join cyclical pools, follow competitive staking mechanics and receive redistributed rewards based on real market performance.";
    }

    private string[] BuildKeywordList(string culture)
        => string.Equals(culture, AppCultureService.SecondaryRouteCulture, StringComparison.OrdinalIgnoreCase)
            ?
            [
                "arena competitiva de criptomoedas",
                "abertura de posi\u00E7\u00F5es",
                "pools c\u00EDclicos",
                "staking competitivo",
                "mec\u00E2nicas de lados",
                "redistribui\u00E7\u00E3o de recompensas",
                "batalhas de performance de mercado",
                "competi\u00E7\u00E3o cripto gamificada"
            ]
            : string.Equals(culture, AppCultureService.TertiaryRouteCulture, StringComparison.OrdinalIgnoreCase)
                ?
                [
                    "\u6E38\u620F\u5316\u5E02\u573A\u6570\u636E\u53EF\u89C6\u5316",
                    "\u52A0\u5BC6\u8D27\u5E01\u5E02\u573A\u6A21\u62DF",
                    "\u9635\u8425\u9009\u62E9",
                    "\u5BF9\u6218\u6C60",
                    "\u8DB3\u7403\u98CE\u683C\u52A0\u5BC6\u8D27\u5E01\u5206\u6790",
                    "\u6559\u80B2\u6027\u5E02\u573A\u5206\u6790",
                    "\u516C\u5F00\u5E02\u573A\u4FE1\u53F7",
                    "\u6E38\u620F\u5316\u6BD4\u5206\u677F"
                ]
                :
                [
                    "live crypto battle arena",
                    "open positions",
                    "cyclical reward pools",
                    "competitive staking",
                    "side-based arena mechanics",
                    "reward redistribution",
                    "crypto performance battles",
                    "gamified crypto competition"
                ];

    private static string? FormatSchemaDate(DateTime? value)
    {
        if (!value.HasValue)
            return null;

        var normalized = value.Value.Kind == DateTimeKind.Unspecified
            ? DateTime.SpecifyKind(value.Value, DateTimeKind.Utc)
            : value.Value;

        return normalized.ToUniversalTime().ToString("yyyy-MM-dd'T'HH:mm:ss'Z'");
    }

    private static void RemoveNullValues(Dictionary<string, object?> data)
    {
        foreach (var key in data.Where(x => x.Value is null).Select(x => x.Key).ToList())
            data.Remove(key);
    }

    private static MatchSeoStatus NormalizeStatus(string? status)
        => status?.Trim().ToLowerInvariant() switch
        {
            "completed" => MatchSeoStatus.Completed,
            "ongoing" => MatchSeoStatus.Ongoing,
            "pending" => MatchSeoStatus.Pending,
            _ => MatchSeoStatus.Unknown
        };
}

public sealed record AlternateLink(string HrefLang, string Href);

public sealed class MatchSeoMetadata
{
    public string Title { get; init; } = string.Empty;
    public string Description { get; init; } = string.Empty;
    public string Keywords { get; init; } = string.Empty;
    public string CanonicalUrl { get; init; } = string.Empty;
    public IReadOnlyList<AlternateLink> AlternateLinks { get; init; } = [];
    public string OpenGraphTitle { get; init; } = string.Empty;
    public string OpenGraphDescription { get; init; } = string.Empty;
    public string OpenGraphUrl { get; init; } = string.Empty;
    public string OpenGraphLocale { get; init; } = string.Empty;
    public string OpenGraphAlternateLocale { get; init; } = string.Empty;
    public string OpenGraphImageUrl { get; init; } = string.Empty;
    public string TwitterTitle { get; init; } = string.Empty;
    public string TwitterDescription { get; init; } = string.Empty;
    public string TwitterImageUrl { get; init; } = string.Empty;
    public string SocialImageAlt { get; init; } = string.Empty;
    public string XDefaultUrl { get; init; } = string.Empty;
    public string TwitterCard { get; init; } = "summary_large_image";
    public string StructuredDataMarkup { get; init; } = string.Empty;
}

public enum MatchExperienceSeo
{
    WhaleOcean,
    CandleBattles,
    FuturesMultiverse,
    ArenaPressure
}

public enum MatchSeoStatus
{
    Unknown,
    Pending,
    Ongoing,
    Completed
}

