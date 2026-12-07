import { z } from "zod";

import { normalizeCacheKey } from "../http/ttlCache.js";
import { registerInstrumentedTool, toolUpstreamOptions, type ToolContext } from "../mcp/toolContext.js";
import { buildMatchSlug } from "../publicUrls.js";
import { marketSymbol } from "./marketSymbol.js";
import { HttpError, toToolJsonResult } from "../utils/errors.js";
import { cacheResultFields, matchLinkFields } from "./resultFields.js";

const count = z.number().int().min(0).max(18);
const matchId = z.number().int().positive().max(2_147_483_647);
const timestamp = z.number().int().min(0).max(253402300799999);
const winner = z.enum(["left", "right", "draw"]);
const limit = z.number().int().min(1).max(50);
const summary = z.object({
  matchId,
  matchStatus: z.enum(["Pending", "Ongoing", "Completed", "Cancelled"]),
  leftSymbol: marketSymbol, rightSymbol: marketSymbol,
  scoreLeft: count, scoreRight: count,
  result: winner.nullable(),
  final: z.boolean(),
  feedStatus: z.enum(["waiting", "live", "waiting-confirmation", "market-unavailable", "delayed", "finished", "incomplete", "unavailable"]),
  phase: z.enum(["pending", "live", "awaiting_confirmation", "awaiting_history", "incomplete", "finished"]),
  completedRounds: count, expectedRounds: count,
  currentRound: count.min(1).nullable(),
  coverage: z.enum(["complete", "partial", "unavailable"]),
  matchStartTimeMs: timestamp.nullable(), matchEndTimeMs: timestamp.nullable(),
  observedAtMs: timestamp.nullable(), generatedAtMs: timestamp,
  elapsedSeconds: z.number().int().nonnegative().nullable(),
  remainingSeconds: z.number().int().nonnegative().nullable(),
  freshness: z.enum(["current", "stale", "historical", "unavailable"]),
  source: z.literal("candle_battles_round_and_state")
});
const round = z.object({
  roundNumber: count.min(1),
  startTimeMs: timestamp, endTimeMs: timestamp, confirmedAtMs: timestamp,
  winner, state: z.literal("confirmed"),
  pointLeft: count.max(1), pointRight: count.max(1), scoreLeft: count, scoreRight: count,
  ruleVersion: z.string().min(1).max(80),
  returnLeftPercent: z.number().finite(), returnRightPercent: z.number().finite()
});
const page = z.object({
  offset: count, limit, nextOffset: count.nullable(), rounds: z.array(round).max(18)
});
const history = page.extend({ summary });
const summaryOutput = summary.extend({
  ...cacheResultFields, ...matchLinkFields, winnerSymbol: marketSymbol.nullable()
});
const historyOutput = summaryOutput.extend(page.shape);
const annotations = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true };

type Summary = z.infer<typeof summary>;

function consistent(value: Summary, id: number): boolean {
  const { completedRounds, expectedRounds, scoreLeft, scoreRight, final, phase, coverage } = value;
  return value.matchId === id && completedRounds <= expectedRounds && scoreLeft + scoreRight <= completedRounds &&
    (final === (phase === "finished")) && (final === (coverage === "complete")) &&
    (final ? completedRounds > 0 && completedRounds === expectedRounds &&
      value.result === (scoreLeft === scoreRight ? "draw" : scoreLeft > scoreRight ? "left" : "right")
      : value.result === null);
}

function consistentHistory(snapshot: z.infer<typeof history>): boolean {
  let left = 0;
  let right = 0;
  let previous = 0;
  return snapshot.offset === 0 && snapshot.limit === 50 && snapshot.nextOffset === null &&
    snapshot.rounds.length === snapshot.summary.completedRounds &&
    snapshot.rounds.every(item => {
      left += item.pointLeft;
      right += item.pointRight;
      const ordered = item.roundNumber > previous && item.roundNumber <= snapshot.summary.expectedRounds;
      previous = item.roundNumber;
      return ordered && item.startTimeMs < item.endTimeMs && item.scoreLeft === left && item.scoreRight === right &&
        item.pointLeft === Number(item.winner === "left") && item.pointRight === Number(item.winner === "right");
    }) && left === snapshot.summary.scoreLeft && right === snapshot.summary.scoreRight;
}

function links(ctx: ToolContext, value: Summary) {
  const path = `/tv/candle/${value.matchId}/${buildMatchSlug(value.leftSymbol, value.rightSymbol)}`;
  const base = ctx.config.webBaseUrl;
  const publicUrls = { en: `${base}/en${path}`, pt: `${base}/pt${path}`, zh: `${base}/zh${path}` };
  return { publicUrl: publicUrls.en, publicUrls };
}

function register(server: Parameters<typeof registerInstrumentedTool>[0], ctx: ToolContext, detailed: boolean) {
  const tool = detailed ? "get_candle_battle_rounds" : "get_candle_battle";
  registerInstrumentedTool(server, ctx, tool, {
    title: detailed ? "Candle Battle Confirmed Rounds" : "Candle Battle Summary",
    description: detailed
      ? "Read paginated confirmed arcade rounds, percentage returns and awarded points. Use get_candle_battle for the summary without round history. Requires a personal bearer token."
      : "Read the Candle Battle arcade score, confirmed round count, match clock and feed coverage. Final results require durable confirmation. Use get_candle_battle_rounds for confirmed round returns and points, or get_match_stats for general match statistics.",
    inputSchema: detailed ? { matchId, offset: count.default(0), limit: limit.default(20) } : { matchId },
    outputSchema: detailed ? historyOutput : summaryOutput,
    annotations
  }, async args => {
    const id = matchId.parse(args.matchId);
    const upstream = toolUpstreamOptions(ctx);
    const cacheNamespace = detailed ? "candle-battle-history" : "candle-battle-summary";
    try {
      const result = await ctx.cache.getOrFetch(normalizeCacheKey(cacheNamespace, { matchId: id }), 10_000, async () => {
        const route = detailed ? "rounds?offset=0&limit=50" : "summary";
        const response = await ctx.client.getJson<unknown>(`/internal/candle-battle/matches/${id}/${route}`, {
          ...upstream, maxResponseBytes: detailed ? 16_384 : 4_096, redactUpstreamErrors: true,
          headers: { "X-Candle-Battle-Read-Key": ctx.config.candleBattle.internalKey }
        });
        const parsed = detailed ? history.safeParse(response) : summary.safeParse(response);
        if (parsed.success) {
          const value = parsed.data;
          if ("summary" in value ? consistent(value.summary, id) && consistentHistory(value) : consistent(value, id))
            return value;
          ctx.logger.log("upstream_contract_rejected", { tool, reason: "inconsistent_snapshot" });
        } else {
          const issue = parsed.error.issues[0];
          ctx.logger.log("upstream_contract_rejected", {
            tool,
            field: issue?.path.join(".") || "$",
            reason: issue?.code === "invalid_string" ? issue.validation : issue?.code
          });
        }
        upstream.onUpstreamFailure();
        throw new Error("Invalid Candle Battle snapshot.");
      });
      const value = result.value;
      const data = "summary" in value ? value.summary : value;
      const winnerSymbol = data.result === "left" ? data.leftSymbol : data.result === "right" ? data.rightSymbol : null;
      const payload = { ...data, ...links(ctx, data), winnerSymbol, cacheHit: result.cacheHit, cachedAt: result.cachedAt };
      if (!("summary" in value)) return toToolJsonResult(summaryOutput.parse(payload));

      const offset = count.default(0).parse(args.offset);
      const pageLimit = limit.default(20).parse(args.limit);
      const rounds = value.rounds.slice(offset, offset + pageLimit);
      const next = offset + rounds.length;
      return toToolJsonResult(historyOutput.parse({
        ...payload, offset, limit: pageLimit, rounds, nextOffset: next < value.rounds.length ? next : null
      }));
    } catch (error) {
      const text = error instanceof HttpError && error.statusCode === 404
        ? "The match or its Candle Battle snapshot is unavailable." : "Unable to read the Candle Battle snapshot.";
      return { content: [{ type: "text", text }], isError: true };
    }
  });
}

export const registerGetCandleBattle = (server: Parameters<typeof register>[0], ctx: ToolContext) => register(server, ctx, false);
export const registerGetCandleBattleRounds = (server: Parameters<typeof register>[0], ctx: ToolContext) => register(server, ctx, true);
