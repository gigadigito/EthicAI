import { z } from "zod";

import { normalizeCacheKey } from "../http/ttlCache.js";
import { registerInstrumentedTool, toolUpstreamOptions, type ToolContext } from "../mcp/toolContext.js";
import { buildMatchPublicUrls } from "../publicUrls.js";
import { HttpError, toToolJsonResult } from "../utils/errors.js";
import { cacheResultFields, matchLinkFields } from "./resultFields.js";

const disclaimer = "These are simulated statistical scenarios, not guarantees of future performance or investment advice.";
const matchId = z.number().int().positive().max(2_147_483_647)
  .describe("Match ID from a CriptoVersus match tool or public match URL.");
const timestamp = z.string().datetime({ offset: true });
const finite = z.number().finite();
const count = z.number().int().nonnegative();
const probability = finite.min(0).max(1);
const methodologyFields = {
  model: z.string(),
  modelVersion: z.string(),
  horizonMinutes: z.number().int().positive(),
  historicalWindowMinutes: z.number().int().positive(),
  candleIntervalMinutes: z.number().int().positive(),
  minimumAdvantagePercentagePoints: finite.nonnegative()
    .describe("An asset wins a scenario when its terminal return lead reaches this margin in percentage points; smaller leads are draws.")
};

const matchFields = {
  matchId,
  assetA: z.string().min(1),
  assetB: z.string().min(1),
  matchStatus: z.string(),
  isFinished: z.boolean()
};

const forecastFields = {
  ...methodologyFields,
  sourceType: z.enum(["live", "backtest"]),
  totalUniverses: count.positive(),
  generatedAtUtc: timestamp,
  targetAtUtc: timestamp,
  probabilityA: probability.describe("Fraction of simulated universes won by asset A, from 0 to 1."),
  probabilityB: probability.describe("Fraction of simulated universes won by asset B, from 0 to 1."),
  probabilityDraw: probability.describe("Fraction of simulated universes classified as draws, from 0 to 1.")
};

const summary = z.object({
  meanPercent: finite,
  stdDevPercent: finite.nonnegative(),
  minPercent: finite,
  p05Percent: finite,
  p50Percent: finite,
  p95Percent: finite,
  maxPercent: finite
});

const chartsSchema = z.object({
  totalUniverses: count.positive(),
  returnHistogram: z.array(z.object({
    minPercent: finite,
    maxPercent: finite,
    countA: count,
    countB: count
  })).min(1).max(24).describe("Terminal asset returns in percent, with separate universe counts for each asset."),
  spreadHistogram: z.array(z.object({
    minPercentagePoints: finite,
    maxPercentagePoints: finite,
    count,
    dominantOutcome: z.enum(["asset_a", "asset_b", "draw"])
  })).min(1).max(24).describe("Terminal A-minus-B return spread in percentage points, with universe counts."),
  distributionA: summary.describe("Asset A terminal returns in percent."),
  distributionB: summary.describe("Asset B terminal returns in percent."),
  spreadDistribution: summary.describe("A-minus-B spread in percentage points. The API uses Percent suffixes for these fields.")
});

const distributionFields = {
  winsA: count,
  winsB: count,
  draws: count,
  alignedSampleCount: count,
  projectedMeanReturnAPercent: finite,
  projectedMeanReturnBPercent: finite,
  horizonVolatilityAPercent: finite.nonnegative(),
  horizonVolatilityBPercent: finite.nonnegative(),
  correlation: finite.min(-1).max(1)
};

const apiSchema = z.discriminatedUnion("available", [
  z.object({
    ...matchFields,
    available: z.literal(false),
    unavailableReason: z.enum(["no_forecast_yet", "no_historical_forecast"])
  }),
  z.object({
    ...matchFields,
    ...forecastFields,
    ...distributionFields,
    available: z.literal(true),
    charts: z.unknown().optional()
  })
]);

const responseFields = {
  ...matchFields,
  ...matchLinkFields,
  ...cacheResultFields,
  disclaimer: z.literal(disclaimer),
  availability: z.enum(["available", "no_forecast_yet", "no_historical_forecast"]),
  freshness: z.enum(["current", "stale", "historical"]).nullable().describe(
    "Live snapshots are stale after the configured age or target time. Finished matches and backtests are historical."
  )
};
const forecastSchema = z.object({ ...responseFields, forecast: z.object(forecastFields).nullable() });
const distributionSchema = z.object({
  ...responseFields,
  forecast: z.object({ ...forecastFields, ...distributionFields }).nullable(),
  charts: chartsSchema.nullable().describe("Null when the persisted forecast has no usable chart aggregates.")
});
const forecastProjection = z.object(forecastFields);
const distributionProjection = z.object({ ...forecastFields, ...distributionFields });
const annotations = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true };

function registerMultiverseTool(
  server: Parameters<typeof registerInstrumentedTool>[0],
  ctx: ToolContext,
  detailed: boolean
): void {
  const name = detailed ? "get_universe_distribution" : "get_multiverse_forecast";
  registerInstrumentedTool(server, ctx, name, {
    title: detailed ? "Futures Multiverse Distribution" : "Futures Multiverse Forecast",
    description: (detailed
      ? "Inspect terminal return and spread distributions for a match using persisted Monte Carlo scenarios. " +
        "Returns outcome counts, P05/P50/P95, dispersion and bounded histograms when available. " +
        "Use get_multiverse_forecast for a probability summary. Requires a validated bearer token. "
      : "Summarize the latest persisted Futures Multiverse simulation for a cryptocurrency match. " +
        "Returns win and draw probabilities from correlated geometric Brownian motion scenarios, " +
        "with universe count, horizon and snapshot freshness. Completed matches and backtests are historical. " +
        "Use get_universe_distribution for detailed statistical aggregates. ") + disclaimer,
    inputSchema: { matchId },
    outputSchema: detailed ? distributionSchema : forecastSchema,
    annotations
  }, async ({ matchId: id }) => {
    try {
      const { value, cachedAt, cacheHit } = await ctx.cache.getOrFetch(
        normalizeCacheKey("multiverse", { matchId: id }),
        10_000,
        async () => {
          const payload = apiSchema.parse(await ctx.client.getJson<unknown>(`/api/v1/futures-multiverse/${id}`, {
            ...toolUpstreamOptions(ctx),
            headers: { "X-Futures-Multiverse-Key": ctx.config.multiverse.internalKey }
          }));
          if (payload.matchId !== id) throw new Error("Unexpected forecast match.");
          if (!payload.available) return payload;
          const { winsA, winsB, draws, totalUniverses, probabilityA, probabilityB, probabilityDraw } = payload;
          // The API rounds each fraction to six decimal places.
          const roundingTolerance = 0.0000005 + Number.EPSILON;
          if (winsA + winsB + draws !== totalUniverses ||
              Math.abs(probabilityA - winsA / totalUniverses) > roundingTolerance ||
              Math.abs(probabilityB - winsB / totalUniverses) > roundingTolerance ||
              Math.abs(probabilityDraw - draws / totalUniverses) > roundingTolerance) {
            throw new Error("Inconsistent forecast outcomes.");
          }
          const charts = chartsSchema.safeParse(payload.charts);
          return {
            ...payload,
            charts: charts.success && charts.data.totalUniverses === payload.totalUniverses ? charts.data : null
          };
        }
      );
      const now = ctx.now().getTime();
      const historical = value.available && (value.isFinished || value.sourceType === "backtest");
      const stale = value.available && (now >= Date.parse(value.targetAtUtc) ||
        now - Date.parse(value.generatedAtUtc) > ctx.config.multiverse.staleAfterSeconds * 1000);
      const links = buildMatchPublicUrls(ctx.config.webBaseUrl, value.matchId, value.assetA, value.assetB);
      const metadata = {
        matchId: value.matchId,
        assetA: value.assetA,
        assetB: value.assetB,
        matchStatus: value.matchStatus,
        isFinished: value.isFinished,
        publicUrl: links.en,
        publicUrls: links,
        cachedAt,
        cacheHit,
        disclaimer,
        availability: value.available ? "available" : value.unavailableReason,
        freshness: value.available ? historical ? "historical" : stale ? "stale" : "current" : null
      };
      return toToolJsonResult(detailed
        ? distributionSchema.parse({
          ...metadata,
          forecast: value.available ? distributionProjection.parse(value) : null,
          charts: value.available ? value.charts : null
        })
        : forecastSchema.parse({ ...metadata, forecast: value.available ? forecastProjection.parse(value) : null }));
    } catch (error) {
      const text = error instanceof HttpError && error.statusCode === 404
        ? "The match or its Futures Multiverse forecast is unavailable."
        : "Unable to read the Futures Multiverse forecast.";
      return { content: [{ type: "text", text }], isError: true };
    }
  });
}

export function registerGetMultiverseForecastTool(
  server: Parameters<typeof registerInstrumentedTool>[0], ctx: ToolContext
): void {
  registerMultiverseTool(server, ctx, false);
}

export function registerGetUniverseDistributionTool(
  server: Parameters<typeof registerInstrumentedTool>[0], ctx: ToolContext
): void {
  registerMultiverseTool(server, ctx, true);
}
