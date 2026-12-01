export const DEFAULT_ARCADE_TURBO_DENSITY = {
    maxSimultaneousAngelsPerSide: 1,
    maxSimultaneousDemonsPerSide: 1,
    maxSimultaneousCollectorsPerSide: 2,
    maxWaitingBagsPerSide: 3,
    maxTerminalFx: 6,
    positiveBagCooldownMs: 1100,
    negativeBagCooldownMs: 1150,
    collectorSpawnCooldownMs: 650,
    collectorStartWaitMs: 260,
    stopNewSpawnsBeforeFinaleMs: 2500,
};
const clampNum = (value, fallback, min, max) => {
    const parsed = Number(value);
    if (!Number.isFinite(parsed))
        return fallback;
    return Math.max(min, Math.min(max, parsed));
};
export function normalizeArcadeTurboDensity(input) {
    const d = DEFAULT_ARCADE_TURBO_DENSITY;
    return {
        maxSimultaneousAngelsPerSide: Math.round(clampNum(input?.maxSimultaneousAngelsPerSide, d.maxSimultaneousAngelsPerSide, 1, 3)),
        maxSimultaneousDemonsPerSide: Math.round(clampNum(input?.maxSimultaneousDemonsPerSide, d.maxSimultaneousDemonsPerSide, 1, 3)),
        maxSimultaneousCollectorsPerSide: Math.round(clampNum(input?.maxSimultaneousCollectorsPerSide, d.maxSimultaneousCollectorsPerSide, 1, 4)),
        maxWaitingBagsPerSide: Math.round(clampNum(input?.maxWaitingBagsPerSide, d.maxWaitingBagsPerSide, 1, 6)),
        maxTerminalFx: Math.round(clampNum(input?.maxTerminalFx, d.maxTerminalFx, 2, 12)),
        positiveBagCooldownMs: Math.round(clampNum(input?.positiveBagCooldownMs, d.positiveBagCooldownMs, 250, 4000)),
        negativeBagCooldownMs: Math.round(clampNum(input?.negativeBagCooldownMs, d.negativeBagCooldownMs, 250, 4000)),
        collectorSpawnCooldownMs: Math.round(clampNum(input?.collectorSpawnCooldownMs, d.collectorSpawnCooldownMs, 200, 3000)),
        collectorStartWaitMs: Math.round(clampNum(input?.collectorStartWaitMs, d.collectorStartWaitMs, 0, 2000)),
        stopNewSpawnsBeforeFinaleMs: Math.round(clampNum(input?.stopNewSpawnsBeforeFinaleMs, d.stopNewSpawnsBeforeFinaleMs, 0, 15000)),
    };
}
/**
 * Deterministic, sorted, deduplicated historical Money Flow stream.
 * Never fabricates financial events and never depends on wall-clock time.
 */
export class HistoricalMoneyFlowStream {
    constructor() {
        this.entries = [];
        this.cursor = 0;
        this.loadedCount = 0;
        this.processedCount = 0;
        this.deduplicatedCount = 0;
        this.coverageSummary = null;
        this.matchIdValue = null;
    }
    load(payload, windowBounds) {
        this.entries = [];
        this.cursor = 0;
        this.loadedCount = 0;
        this.processedCount = 0;
        this.deduplicatedCount = 0;
        this.coverageSummary = payload?.coverage ?? null;
        this.matchIdValue = payload?.matchId ?? null;
        if (!payload || !Array.isArray(payload.batches) || payload.batches.length === 0)
            return;
        const seen = new Set();
        const normalized = [];
        for (const raw of payload.batches) {
            if (!raw || typeof raw.symbol !== 'string')
                continue;
            const side = raw.side === 'left' || raw.side === 'right' ? raw.side : null;
            if (!side)
                continue;
            const eventTimeMs = Date.parse(raw.eventTimeUtc);
            if (!Number.isFinite(eventTimeMs))
                continue;
            if (windowBounds && (eventTimeMs < windowBounds.startMs || eventTimeMs >= windowBounds.endMs))
                continue;
            this.loadedCount++;
            const symbol = raw.symbol.trim().toUpperCase();
            const sourceId = String(raw.sourceId ?? '');
            const sequence = Number(raw.sequence);
            const dedupeKey = `${side}:${symbol}:${sourceId}:${sequence}`;
            if (seen.has(dedupeKey)) {
                this.deduplicatedCount++;
                continue;
            }
            seen.add(dedupeKey);
            normalized.push({
                eventTimeMs,
                batch: {
                    ...raw,
                    side,
                    symbol,
                    sourceId,
                    sequence,
                },
            });
        }
        normalized.sort((a, b) => {
            if (a.eventTimeMs !== b.eventTimeMs)
                return a.eventTimeMs - b.eventTimeMs;
            if (a.batch.side !== b.batch.side)
                return a.batch.side.localeCompare(b.batch.side);
            if (a.batch.sequence !== b.batch.sequence)
                return a.batch.sequence - b.batch.sequence;
            return (a.batch.id ?? 0) - (b.batch.id ?? 0);
        });
        this.entries = normalized;
    }
    reset() {
        this.cursor = 0;
        this.processedCount = 0;
    }
    drainUpTo(historicalTimeMs) {
        if (!Number.isFinite(historicalTimeMs) || this.cursor >= this.entries.length)
            return [];
        const drained = [];
        while (this.cursor < this.entries.length && this.entries[this.cursor].eventTimeMs <= historicalTimeMs) {
            drained.push(this.entries[this.cursor].batch);
            this.cursor++;
            this.processedCount++;
        }
        return drained;
    }
    latestPriceInRange(side, startMs, upToMs) {
        for (let i = Math.min(this.cursor, this.entries.length) - 1; i >= 0; i--) {
            const entry = this.entries[i];
            if (entry.eventTimeMs < startMs)
                break;
            if (entry.eventTimeMs > upToMs || entry.batch.side !== side)
                continue;
            const parsed = Number(entry.batch.lastPrice);
            if (Number.isFinite(parsed) && parsed > 0)
                return parsed;
        }
        return null;
    }
    get matchId() { return this.matchIdValue; }
    get coverage() { return this.coverageSummary; }
    get eventsLoaded() { return this.loadedCount; }
    get eventsProcessed() { return this.processedCount; }
    get eventsDeduplicated() { return this.deduplicatedCount; }
    get uniqueCount() { return this.entries.length; }
}
export function historyBatchToMoneyFlowBatch(item) {
    return {
        matchId: item.matchId,
        symbol: item.symbol,
        sequence: item.sequence,
        windowStartUtc: item.windowStartUtc,
        windowEndUtc: item.windowEndUtc,
        eventTimeUtc: item.eventTimeUtc,
        receivedAtUtc: item.eventTimeUtc,
        publishedAtUtc: item.eventTimeUtc,
        tradeCount: Math.max(1, Number(item.tradeCount) || 1),
        totalBaseQuantity: item.totalBaseQuantity ?? '0',
        takerBuyBaseQuantity: item.takerBuyBaseQuantity ?? '0',
        takerSellBaseQuantity: item.takerSellBaseQuantity ?? '0',
        takerBuyQuote: item.takerBuyQuote,
        takerSellQuote: item.takerSellQuote,
        netQuote: item.netQuote,
        firstPrice: item.firstPrice ?? '0',
        lastPrice: item.lastPrice ?? '0',
        highPrice: item.highPrice ?? '0',
        lowPrice: item.lowPrice ?? '0',
        isPartial: Boolean(item.isPartial),
    };
}
