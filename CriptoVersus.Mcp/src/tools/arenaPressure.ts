import { z } from "zod";

import { normalizeCacheKey } from "../http/ttlCache.js";
import { registerInstrumentedTool, toolUpstreamOptions, type ToolContext } from "../mcp/toolContext.js";
import { buildMatchSlug } from "../publicUrls.js";
import { marketSymbol } from "./marketSymbol.js";
import { HttpError, toToolJsonResult } from "../utils/errors.js";
import { cacheResultFields, matchLinkFields } from "./resultFields.js";

const matchId = z.number().int().positive().max(2_147_483_647).describe("CriptoVersus match identifier.");
const timestamp = z.string().datetime({ offset: true });
const percent = z.number().int().min(35).max(65);
const asset = z.object({
  symbol: marketSymbol,
  pressurePercent: percent.nullable().describe("Visual pressure in percent. Missing market inputs can use the game's fallback."),
  observedAtUtc: timestamp.nullable(),
  marketSource: z.enum(["currency_ticker", "match_metric_snapshot"]).nullable()
});
const detailedAsset = asset.extend({
  variationPercent: z.number().finite().nullable().describe("Market ticker price variation in percent."),
  quoteVolume24h: z.string().regex(/^\d+(\.\d+)?$/).max(48).nullable()
    .describe("Quote volume of the observed rolling 24-hour ticker, decimal encoded as a string."),
  quoteCurrency: z.literal("USDT").nullable()
});
const fields = {
  matchId,
  matchStatus: z.enum(["Pending", "Ongoing", "Completed", "Cancelled"]),
  phase: z.enum(["live", "reconstructed_final", "unavailable"]),
  coverage: z.enum(["both_assets", "partial", "unavailable"])
    .describe("Availability of observed market inputs for the two assets. Hot-match enrichment is excluded."),
  generatedAtUtc: timestamp,
  asOfUtc: timestamp.nullable().describe("Live evaluation time or official match end."),
  marketObservedAtUtc: timestamp.nullable().describe("Earlier of the two market observations, when both exist."),
  scoreUpdatedAtUtc: timestamp.nullable()
};
const components = z.object({
  scoreA: z.number().int().nonnegative().safe(),
  scoreB: z.number().int().nonnegative().safe(),
  leaderSymbol: marketSymbol,
  momentumOwnerSymbol: marketSymbol,
  competitiveness: z.number().int().min(38).max(96),
  effectiveHotScore: z.number().int().min(38).max(96).describe("Fallback heat input derived from competitiveness."),
});
const upstreamSchema = z.object({
  ...fields, assetA: detailedAsset, assetB: detailedAsset, components: components.nullable()
});
const shared = {
  ...fields,
  ...cacheResultFields,
  ...matchLinkFields,
  dominantSide: z.enum(["asset_a", "asset_b", "balanced"]).nullable(),
  differencePercentagePoints: z.number().int().min(0).max(30).nullable(),
  inputMode: z.literal("match_only"),
  freshness: z.enum(["current", "stale", "historical", "unavailable"]),
  interpretation: z.string()
};
const pressureOutput = z.object({ ...shared, assetA: asset, assetB: asset });
const dominanceOutput = z.object({ ...shared, assetA: detailedAsset, assetB: detailedAsset, components: components.nullable() });
const annotations = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true };
const interpretation = "Visual Arena Pressure using official match inputs and the no-hot-match fallback. Web sessions with hot-match enrichment can differ. This is neither financial dominance nor a prediction.";

function consistent(value: z.infer<typeof upstreamSchema>): boolean {
  const { assetA, assetB, coverage, components: inputs } = value;
  const observations = [assetA, assetB].filter(item => item.observedAtUtc !== null);
  const hasPressure = assetA.pressurePercent !== null && assetB.pressurePercent !== null;
  return (value.phase === "live") === (value.matchStatus === "Ongoing") &&
    (value.phase === "reconstructed_final") === (value.matchStatus === "Completed") &&
    observations.length === (coverage === "both_assets" ? 2 : coverage === "partial" ? 1 : 0) &&
    (observations.length === 0
      ? assetA.pressurePercent === null && assetB.pressurePercent === null && inputs === null
      : hasPressure && assetA.pressurePercent! + assetB.pressurePercent! === 100 && inputs !== null) &&
    [assetA, assetB].every(item => (item.observedAtUtc === null) === (item.marketSource === null) &&
      (item.variationPercent === null) === (item.marketSource === null) &&
      (item.quoteVolume24h === null) === (item.quoteCurrency === null) &&
      (item.marketSource === null || item.marketSource === (value.phase === "live" ? "currency_ticker" : "match_metric_snapshot")) &&
      (item.observedAtUtc === null || value.asOfUtc !== null && Date.parse(item.observedAtUtc) <= Date.parse(value.asOfUtc)));
}

function register(server: Parameters<typeof registerInstrumentedTool>[0], ctx: ToolContext, detailed: boolean): void {
  registerInstrumentedTool(server, ctx, detailed ? "get_market_dominance" : "get_arena_pressure", {
    title: detailed ? "Arena Pressure Visual Dominance" : "Arena Pressure",
    description: (detailed
      ? "Inspect Arena Pressure inputs, score components, observed ticker variations and optional rolling 24-hour quote volumes. Use get_arena_pressure for the visual split, or get_money_flow for aggressor flow. Requires a validated bearer token. "
      : "Read the Arena Pressure visual percentage split, with availability, observation timestamps and localized links. Completed matches use a reconstructed final snapshot. Use get_market_dominance for inputs. ") +
      interpretation,
    inputSchema: { matchId },
    outputSchema: detailed ? dominanceOutput : pressureOutput,
    annotations
  }, async ({ matchId: id }) => {
    try {
      const upstream = toolUpstreamOptions(ctx);
      const result = await ctx.cache.getOrFetch(normalizeCacheKey("arena-pressure", { matchId: id }), 10_000, async () => {
        const response = await ctx.client.getJson<unknown>(`/internal/arena-pressure/matches/${id}/summary`, {
          ...upstream, maxResponseBytes: 8192, redactUpstreamErrors: true,
          headers: { "X-Arena-Pressure-Read-Key": ctx.config.arenaPressure.internalKey }
        });
        const parsed = upstreamSchema.safeParse(response);
        if (!parsed.success || parsed.data.matchId !== id || !consistent(parsed.data)) {
          upstream.onUpstreamFailure();
          throw new Error("Invalid Arena Pressure snapshot.");
        }
        return parsed.data;
      });
      const value = result.value;
      const { assetA, assetB } = value;
      const observations = [assetA.observedAtUtc, assetB.observedAtUtc].filter((time): time is string => time !== null);
      const freshness = observations.length === 0 ? "unavailable" : value.phase === "reconstructed_final" ? "historical"
        : observations.some(time => ctx.now().getTime() - Date.parse(time) > 120_000) ? "stale" : "current";
      const left = assetA.pressurePercent;
      const right = assetB.pressurePercent;
      const difference = left === null || right === null ? null : left - right;
      const path = `/tv/pressure/${value.matchId}/${buildMatchSlug(assetA.symbol, assetB.symbol)}`;
      const base = ctx.config.webBaseUrl;
      const publicUrls = { en: `${base}/en${path}`, pt: `${base}/pt${path}`, zh: `${base}/zh${path}` };
      const payload = {
        ...value, publicUrl: publicUrls.en, publicUrls, cachedAt: result.cachedAt, cacheHit: result.cacheHit,
        inputMode: "match_only", freshness, interpretation,
        differencePercentagePoints: difference === null ? null : Math.abs(difference),
        dominantSide: difference === null ? null : difference === 0 ? "balanced" : difference > 0 ? "asset_a" : "asset_b"
      };
      return toToolJsonResult(detailed ? dominanceOutput.parse(payload) : pressureOutput.parse(payload));
    } catch (error) {
      const text = error instanceof HttpError && error.statusCode === 404
        ? "The match or its Arena Pressure snapshot is unavailable." : "Unable to read the Arena Pressure snapshot.";
      return { content: [{ type: "text", text }], isError: true };
    }
  });
}

export const registerGetArenaPressure = (server: Parameters<typeof register>[0], ctx: ToolContext) => register(server, ctx, false);
export const registerGetMarketDominance = (server: Parameters<typeof register>[0], ctx: ToolContext) => register(server, ctx, true);
