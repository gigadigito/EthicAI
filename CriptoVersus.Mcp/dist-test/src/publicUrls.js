/**
 * Public match URL builder mirroring the CriptoVersus Web route rules.
 * Source of truth for the patterns:
 * - CriptoVersus/Services/RouteLocalizationService.cs (BuildLocalizedPath:
 *   "/{culture}/{match|partida}/{id}/{slug}", segment map pt -> "partida").
 * - CriptoVersus/Services/MatchSlugHelper.cs ("{coinA}-vs-{coinB}", quote
 *   suffixes stripped, lowercased).
 * Kept in sync manually on purpose: the MCP is a presentation/integration
 * layer and must not depend on the Web project. Documented in README.
 */
const QUOTE_SUFFIXES = ["USDT", "USDC", "BUSD", "FDUSD", "BRL", "EUR", "BTC", "ETH"];
const MATCH_SEGMENTS = {
    pt: "partida",
    en: "match",
    zh: "match"
};
export function stripQuoteSuffix(symbol) {
    let value = symbol.trim().toUpperCase();
    for (const suffix of QUOTE_SUFFIXES) {
        if (value.length > suffix.length && value.endsWith(suffix)) {
            value = value.slice(0, -suffix.length);
            break;
        }
    }
    return value;
}
export function buildMatchSlug(homeSymbol, awaySymbol) {
    const normalize = (raw) => stripQuoteSuffix(raw)
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-+|-+$/g, "");
    return `${normalize(homeSymbol)}-vs-${normalize(awaySymbol)}`;
}
export function buildMatchPublicUrl(webBaseUrl, matchId, homeSymbol, awaySymbol, culture = "en") {
    const segment = MATCH_SEGMENTS[culture] ?? MATCH_SEGMENTS.en;
    const base = webBaseUrl.replace(/\/+$/, "");
    return `${base}/${culture}/${segment}/${matchId}/${buildMatchSlug(homeSymbol, awaySymbol)}`;
}
export function buildMatchPublicUrls(webBaseUrl, matchId, homeSymbol, awaySymbol) {
    return {
        en: buildMatchPublicUrl(webBaseUrl, matchId, homeSymbol, awaySymbol, "en"),
        pt: buildMatchPublicUrl(webBaseUrl, matchId, homeSymbol, awaySymbol, "pt"),
        zh: buildMatchPublicUrl(webBaseUrl, matchId, homeSymbol, awaySymbol, "zh")
    };
}
