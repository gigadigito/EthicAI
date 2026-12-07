import { z } from "zod";

import { normalizeCacheKey } from "../http/ttlCache.js";
import { registerInstrumentedTool, toolUpstreamOptions, type ToolContext } from "../mcp/toolContext.js";
import { buildMatchSlug } from "../publicUrls.js";
import { marketSymbol } from "./marketSymbol.js";
import { HttpError, toToolJsonResult } from "../utils/errors.js";
import { cacheResultFields, matchLinkFields } from "./resultFields.js";

const matchId = z.number().int().positive().max(2_147_483_647)
  .describe("Match ID from a CriptoVersus match tool or public match URL.");
const timestamp = z.string().datetime({ offset: true });
const count = z.number().int().nonnegative().safe();
const proportion = z.number().min(0).max(1);
const quoteAmount = z.string().max(48).regex(/^-?\d+(\.\d{1,10})?$/)
  .describe("Exact decimal amount in the asset's quote currency.");
const sideCounts = z.object({ small: count, medium: count, large: count, shark: count, whale: count });
const coverage = z.object({
  status: z.enum(["complete", "partial", "unavailable"]),
  coveredAggTradeCount: count.nullable().describe("Count covered by the retained, usable batches.")
}).describe("Completeness among observed batches. Complete coverage does not guarantee the capture of every market event.");
const assetFields = {
  symbol: marketSymbol,
  lastEventAtUtc: timestamp.nullable(),
  aggTradeCount: count.nullable().describe("Number of observed Binance Spot aggregate trade events in retained batches."),
  excludedBatchCount: count.describe("Candidate batches withheld because of overlap, window boundaries, or the scan cap."),
  partialBatchCount: count.describe("Retained batches marked partial by the source."),
  financialCoverage: coverage,
  classificationCoverage: coverage,
  visualPoints: count.nullable().describe("Whale Ocean visual points, using weights 1, 3, 8, 20, 60. No currency unit."),
  financialDominance: z.enum(["buy", "sell", "balanced"]).nullable()
    .describe("Comparison of quote-denominated aggressor volumes. Null when coverage is insufficient.")
};
const financialFields = {
  categories: z.object({ buy: sideCounts, sell: sideCounts }).nullable()
    .describe("AggTrade event counts by size category and aggressor side."),
  quoteCurrency: z.string().regex(/^[A-Z0-9]{2,12}$/).nullable(),
  takerBuyQuote: quoteAmount.nullable(),
  takerSellQuote: quoteAmount.nullable(),
  netQuote: quoteAmount.nullable().describe("Exact quote currency amount: taker buy minus taker sell."),
  takerBuyShare: proportion.nullable().describe("Fraction of observed aggressor quote volume, from 0 to 1."),
  takerSellShare: proportion.nullable().describe("Fraction of observed aggressor quote volume, from 0 to 1.")
};
const snapshotFields = {
  matchId,
  windowKind: z.enum(["live", "final", "unavailable"]).describe("Final means the last window of the match, with historical activity."),
  windowStartUtc: timestamp.describe("Inclusive UTC window start. Only batches wholly inside the requested interval contribute."),
  windowEndUtc: timestamp.describe("Exclusive UTC window end."),
  generatedAtUtc: timestamp,
  oceanControl: z.object({ assetAPercent: z.number().min(0).max(100), assetBPercent: z.number().min(0).max(100) })
    .nullable().describe("Share of visual points in percent for the first and second listed assets.")
};
const apiSchema = z.object({
  ...snapshotFields,
  assets: z.array(z.object({ ...assetFields, ...financialFields })).min(1).max(2)
});
type UpstreamAsset = z.infer<typeof apiSchema>["assets"][number];

function hasConsistentCoverage(asset: UpstreamAsset): boolean {
  const { aggTradeCount, financialCoverage, classificationCoverage, categories } = asset;
  const validCoverage = (field: z.infer<typeof coverage>) => field.status === "unavailable"
    ? field.coveredAggTradeCount === null
    : field.coveredAggTradeCount !== null && aggTradeCount !== null &&
      field.coveredAggTradeCount > 0 && field.coveredAggTradeCount <= aggTradeCount &&
      (field.status === "partial" || (field.coveredAggTradeCount === aggTradeCount &&
        asset.partialBatchCount === 0 && asset.excludedBatchCount === 0));
  if (!validCoverage(financialCoverage) || !validCoverage(classificationCoverage)) return false;
  const knownAmounts = asset.quoteCurrency !== null && asset.takerBuyQuote !== null &&
    asset.takerSellQuote !== null && asset.netQuote !== null;
  const absentAmounts = asset.takerBuyQuote === null && asset.takerSellQuote === null && asset.netQuote === null;
  const knownShares = asset.financialDominance !== null && asset.takerBuyShare !== null && asset.takerSellShare !== null;
  const absentShares = asset.financialDominance === null && asset.takerBuyShare === null && asset.takerSellShare === null;
  return (financialCoverage.status === "unavailable" ? absentAmounts : knownAmounts) &&
    (financialCoverage.status === "complete" ? knownShares : absentShares) &&
    (categories ? classificationCoverage.coveredAggTradeCount ===
      Object.values(categories.buy).concat(Object.values(categories.sell)).reduce((sum, value) => sum + value, 0)
      : classificationCoverage.status === "unavailable");
}

const detail = "Shark and Whale are aggregate trade size categories. They do not identify individual investors. Observed flow does not predict future prices.";
const outputFields = {
  ...snapshotFields,
  ...matchLinkFields,
  ...cacheResultFields,
  freshness: z.enum(["current", "stale", "historical", "unavailable"]),
  interpretation: z.literal(detail)
};
const publicAsset = z.object({
  ...assetFields,
  largeTradeCounts: z.object({ large: count, shark: count, whale: count }).nullable()
    .describe("AggTrade counts by size, combining buy and sell. Null when classification is unavailable.")
});
const activityOutput = z.object({ ...outputFields, assets: z.array(publicAsset).min(1).max(2) });
const flowOutput = z.object({ ...outputFields, assets: apiSchema.shape.assets });
const annotations = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true };

function register(server: Parameters<typeof registerInstrumentedTool>[0], ctx: ToolContext, detailed: boolean): void {
  registerInstrumentedTool(server, ctx, detailed ? "get_money_flow" : "get_whale_activity", {
    title: detailed ? "Whale Ocean Money Flow" : "Whale Ocean Activity",
    description: (detailed
      ? "Inspect Whale Ocean aggressor buy and sell quote volumes, net flow and coverage in a retained match window of up to 30 seconds. Use get_whale_activity for activity counts and visual Ocean Control. Requires a validated bearer token. "
      : "Summarize the latest Whale Ocean match window of up to 30 seconds: aggregate trade counts, large-trade categories, financial dominance when supported, and visual Ocean Control. Use get_money_flow for quote volumes. ") +
      "A completed match reports its final historical window. " + detail,
    inputSchema: { matchId },
    outputSchema: detailed ? flowOutput : activityOutput,
    annotations
  }, async ({ matchId: id }) => {
    try {
      const upstream = toolUpstreamOptions(ctx);
      const { value, cachedAt, cacheHit } = await ctx.cache.getOrFetch(
        normalizeCacheKey("whale-ocean", { matchId: id }),
        10_000,
        async () => {
          const raw = await ctx.client.getJson<unknown>(`/internal/whale-ocean/matches/${id}/summary`, {
            ...upstream,
            redactUpstreamErrors: true,
            maxResponseBytes: 8192,
            headers: { "X-Whale-Ocean-Read-Key": ctx.config.whaleOcean.internalKey }
          });
          const parsed = apiSchema.safeParse(raw);
          if (!parsed.success || parsed.data.matchId !== id ||
              new Set(parsed.data.assets.map(({ symbol }) => symbol)).size !== parsed.data.assets.length ||
              !parsed.data.assets.every(hasConsistentCoverage) ||
              Date.parse(parsed.data.windowEndUtc) - Date.parse(parsed.data.windowStartUtc) > 30_000 ||
              Date.parse(parsed.data.windowEndUtc) < Date.parse(parsed.data.windowStartUtc)) {
            upstream.onUpstreamFailure();
            throw new Error("Invalid Whale Ocean summary.");
          }
          return parsed.data;
        }
      );
      const eventTimes = value.assets.map(({ lastEventAtUtc }) => lastEventAtUtc ? Date.parse(lastEventAtUtc) : 0);
      const freshness = value.windowKind === "final" ? "historical"
        : eventTimes.every((time) => time === 0) ? "unavailable"
        : eventTimes.some((time) => ctx.now().getTime() - time > 15_000) ? "stale" : "current";
      const slug = buildMatchSlug(value.assets[0]!.symbol, (value.assets[1] ?? value.assets[0])!.symbol);
      const base = ctx.config.webBaseUrl;
      const path = `/tv/whale-ocean/${value.matchId}/${slug}`;
      const publicUrls = { en: `${base}/en${path}`, pt: `${base}/pt${path}`, zh: `${base}/zh${path}` };
      const { assets, ...metadata } = value;
      const shared = { ...metadata, freshness, cachedAt, cacheHit, publicUrls, publicUrl: publicUrls.en, interpretation: detail };
      if (detailed) return toToolJsonResult(flowOutput.parse({ ...shared, assets }));
      return toToolJsonResult(activityOutput.parse({
        ...shared,
        assets: assets.map((asset) => {
          const categories = asset.categories;
          return publicAsset.parse({
            ...asset,
            largeTradeCounts: categories ? {
              large: categories.buy.large + categories.sell.large,
              shark: categories.buy.shark + categories.sell.shark,
              whale: categories.buy.whale + categories.sell.whale
            } : null
          });
        })
      }));
    } catch (error) {
      const text = error instanceof HttpError && error.statusCode === 404
        ? "The match or its Whale Ocean summary is unavailable."
        : "Unable to read the Whale Ocean summary.";
      return { content: [{ type: "text", text }], isError: true };
    }
  });
}

export const registerGetWhaleActivity = (server: Parameters<typeof register>[0], ctx: ToolContext) => register(server, ctx, false);
export const registerGetMoneyFlow = (server: Parameters<typeof register>[0], ctx: ToolContext) => register(server, ctx, true);
