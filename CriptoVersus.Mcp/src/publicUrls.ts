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

const MATCH_SEGMENTS: Record<string, string> = {
  pt: "partida",
  en: "match",
  zh: "match"
};

export type SupportedCulture = "en" | "pt" | "zh";

export function stripQuoteSuffix(symbol: string): string {
  let value = symbol.trim().toUpperCase();
  for (const suffix of QUOTE_SUFFIXES) {
    if (value.length > suffix.length && value.endsWith(suffix)) {
      value = value.slice(0, -suffix.length);
      break;
    }
  }

  return value;
}

export function buildMatchSlug(homeSymbol: string, awaySymbol: string): string {
  // Mirrors MatchSlugHelper.NormalizeTickerValue: keep letters/digits only,
  // strip one quote suffix, lowercase.
  const normalize = (raw: string): string =>
    stripQuoteSuffix(raw.replace(/[^a-zA-Z0-9]/g, "").toUpperCase())
      .toLowerCase();

  return `${normalize(homeSymbol)}-vs-${normalize(awaySymbol)}`;
}

export function buildMatchPublicUrl(
  webBaseUrl: string,
  matchId: number,
  homeSymbol: string,
  awaySymbol: string,
  culture: SupportedCulture = "en"
): string {
  const segment = MATCH_SEGMENTS[culture] ?? MATCH_SEGMENTS.en;
  const base = webBaseUrl.replace(/\/+$/, "");
  return `${base}/${culture}/${segment}/${matchId}/${buildMatchSlug(homeSymbol, awaySymbol)}`;
}

export function buildMatchPublicUrls(
  webBaseUrl: string,
  matchId: number,
  homeSymbol: string,
  awaySymbol: string
): Record<SupportedCulture, string> {
  return {
    en: buildMatchPublicUrl(webBaseUrl, matchId, homeSymbol, awaySymbol, "en"),
    pt: buildMatchPublicUrl(webBaseUrl, matchId, homeSymbol, awaySymbol, "pt"),
    zh: buildMatchPublicUrl(webBaseUrl, matchId, homeSymbol, awaySymbol, "zh")
  };
}
