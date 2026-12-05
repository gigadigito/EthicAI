export interface MoneyFlowBatch {
    matchId: number;
    symbol: string;
    sequence: number;
    windowStartUtc: string;
    windowEndUtc: string;
    eventTimeUtc: string;
    receivedAtUtc: string;
    publishedAtUtc: string;
    tradeCount: number;
    totalBaseQuantity: string;
    takerBuyBaseQuantity: string;
    takerSellBaseQuantity: string;
    takerBuyQuote: string;
    takerSellQuote: string;
    netQuote: string;
    firstPrice: string;
    lastPrice: string;
    highPrice: string;
    lowPrice: string;
    isPartial: boolean;
}

interface BufferedBatch { batch: MoneyFlowBatch; receivedMonotonicMs: number; order: number; }
interface State {
    latestSequenceBySymbol: Map<string, number>;
    itemsBySymbol: Map<string, BufferedBatch[]>;
    nextOrder: number;
    dropped: number;
    duplicates: number;
    gaps: number;
}

const DEFAULT_CAPACITY = 32;
const MAX_AGE_MS = 15_000;
// Matches the API/Worker/MCP market symbol contract (.NET char.IsLetterOrDigit over 2..30 BMP chars).
const MARKET_SYMBOL_PATTERN = /^(?:(?=[\u0000-\uFFFF])[\p{L}\p{Nd}]){2,30}(?![\s\S])/u;
const states = new Map<number, State>();

export function isValidMarketSymbol(symbol: unknown): symbol is string {
    return typeof symbol === 'string' && MARKET_SYMBOL_PATTERN.test(symbol);
}

export function normalizeMarketSymbol(symbol: string): string {
    return symbol.trim().toUpperCase();
}

function stateFor(matchId: number): State {
    let state = states.get(matchId);
    if (!state) {
        state = {
            latestSequenceBySymbol: new Map(),
            itemsBySymbol: new Map(),
            nextOrder: 0,
            dropped: 0,
            duplicates: 0,
            gaps: 0
        };
        states.set(matchId, state);
    }
    return state;
}

function valid(batch: MoneyFlowBatch): boolean {
    return batch != null
        && Number.isInteger(batch.matchId) && batch.matchId > 0
        && isValidMarketSymbol(batch.symbol)
        && Number.isInteger(batch.sequence) && batch.sequence > 0
        && Number.isInteger(batch.tradeCount) && batch.tradeCount > 0;
}

export function receiveMoneyFlowBatch(batch: MoneyFlowBatch, capacity = DEFAULT_CAPACITY): boolean {
    if (!valid(batch)) return false;
    const state = stateFor(batch.matchId);
    const symbolKey = normalizeMarketSymbol(batch.symbol);
    const latestSequence = state.latestSequenceBySymbol.get(symbolKey) ?? 0;
    if (batch.sequence <= latestSequence) { state.duplicates++; return false; }
    if (latestSequence > 0 && batch.sequence > latestSequence + 1) { state.gaps++; batch = { ...batch, isPartial: true }; }
    state.latestSequenceBySymbol.set(symbolKey, batch.sequence);
    const now = performance.now();
    let queue = state.itemsBySymbol.get(symbolKey);
    if (!queue) {
        queue = [];
        state.itemsBySymbol.set(symbolKey, queue);
    }
    queue.push({ batch, receivedMonotonicMs: now, order: ++state.nextOrder });
    const limit = Math.max(1, Math.min(500, capacity));
    while (queue.length > limit) { queue.shift(); state.dropped++; }
    while (queue.length && now - queue[0].receivedMonotonicMs > MAX_AGE_MS) { queue.shift(); state.dropped++; }
    document.dispatchEvent(new CustomEvent('money-flow-batch', { detail: batch }));
    return true;
}

export function resetMoneyFlowBuffer(matchId?: number): void {
    if (matchId == null) states.clear();
    else states.delete(matchId);
}

export function getMoneyFlowBuffer(matchId: number): MoneyFlowBatch[] {
    const state = states.get(matchId);
    if (!state) return [];
    const items: BufferedBatch[] = [];
    for (const queue of state.itemsBySymbol.values()) items.push(...queue);
    items.sort((a, b) => a.order - b.order);
    return items.map(item => item.batch);
}

export function inspectMoneyFlowBuffer(matchId: number): { count: number; latestSequence: number; symbolCount: number; dropped: number; duplicates: number; gaps: number } {
    const state = stateFor(matchId);
    let count = 0;
    for (const queue of state.itemsBySymbol.values()) count += queue.length;
    const latestSequence = Math.max(0, ...state.latestSequenceBySymbol.values());
    return { count, latestSequence, symbolCount: state.latestSequenceBySymbol.size, dropped: state.dropped, duplicates: state.duplicates, gaps: state.gaps };
}
