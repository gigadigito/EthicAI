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

const tickerCharacter = /^(?=[\u0000-\uFFFF])[\p{L}\p{Nd}]$/u;

function invariantCharCase(char: string, upper: boolean): string {
  // .NET invariant casing keeps the Turkish dotted/dotless I and uses one-to-one mappings.
  if (char === "\u0130" || char === "\u0131") return char;
  const cased = upper ? char.toUpperCase() : char.toLowerCase();
  return cased.length === 1 ? cased : char;
}

function normalizeTicker(raw: string): string {
  const ticker = raw.trim().split("").map(char => invariantCharCase(char, true))
    .filter(char => tickerCharacter.test(char)).join("");
  const suffix = QUOTE_SUFFIXES.find(quote => ticker.length > quote.length && ticker.endsWith(quote));
  const base = suffix ? ticker.slice(0, -suffix.length) : ticker;
  return base.split("").map(char => invariantCharCase(char, false)).join("");
}

function slugPart(raw: string, fallback: string): string {
  const ticker = normalizeTicker(raw);
  if (ticker) return ticker;

  // MatchSlugHelper tries compatibility-normalized text if ticker normalization is empty.
  const text = raw.trim().normalize("NFKC").split("")
    .map(char => tickerCharacter.test(char) ? invariantCharCase(char, false) : /[\s_./\\-]/u.test(char) ? "-" : "")
    .join("").replace(/-+/g, "-").replace(/^-|-$/g, "");
  return text || fallback;
}

export function buildMatchSlug(homeSymbol: string, awaySymbol: string): string {
  return encodeURIComponent(`${slugPart(homeSymbol, "team-a")}-vs-${slugPart(awaySymbol, "team-b")}`);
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
