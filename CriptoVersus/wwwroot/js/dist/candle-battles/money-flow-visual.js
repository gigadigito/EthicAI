import { getMoneyFlowBuffer, inspectMoneyFlowBuffer, normalizeMarketSymbol } from './money-flow.js?v=20261213d';
import { CollectorController, normalizeCollectorQuality, } from './money-flow-collectors.js?v=20261213d';
import { normalizeArcadeTurboDensity } from './arcade-turbo-money-flow.js?v=20261213d';
import { BAG_ABSORB_MS, BAG_LANDING_MS, MONEY_FLOW_EFFECTS_ATLAS, MoneyFlowTerminalFx, bagFrameForPhase, moneyFlowEffectsAvailable, moneyBagSourceBounds, prepareMoneyFlowEffectsTextures, positiveBagWingsFrame, } from './money-flow-effects-renderer.js?v=20261213d';
const emptyCounters = () => ({
    left: { buy: 0, sell: 0, partial: false },
    right: { buy: 0, sell: 0, partial: false },
});
const eventTimeMs = (batch) => Date.parse(batch.eventTimeUtc);
/** The event timestamp, not SignalR arrival time, owns the visual round. */
export function moneyFlowBatchBelongsToRound(batch, round) {
    const eventTime = eventTimeMs(batch);
    return Number.isFinite(eventTime) && eventTime >= round.startMs && eventTime < round.endMs;
}
/**
 * Stable visual-event identity. A counter is independent from pooled sprites,
 * so a performance cap can never make an accepted market batch disappear from
 * the panel.
 */
export function moneyFlowEventKey(roundId, side, polarity, batch) {
    return `${batch.matchId}:${roundId}:${side}:${polarity}:${normalizeMarketSymbol(batch.symbol)}:${batch.sequence}`;
}
/** Pure presentation ledger, isolated by round, side and polarity. */
export class MoneyFlowEventCounter {
    constructor() {
        this.seenByRound = new Map();
        this.valuesByRound = new Map();
    }
    setRound(roundId) {
        if (this.activeRoundId === roundId)
            return false;
        this.activeRoundId = roundId;
        if (!this.valuesByRound.has(roundId))
            this.valuesByRound.set(roundId, emptyCounters());
        if (!this.seenByRound.has(roundId))
            this.seenByRound.set(roundId, new Set());
        return true;
    }
    accept(roundId, side, batch, polarity, amount = 1) {
        this.setRound(roundId);
        const seen = this.seenByRound.get(roundId);
        const key = moneyFlowEventKey(roundId, side, polarity, batch);
        if (seen.has(key))
            return false;
        seen.add(key);
        const value = Number(amount);
        if (!Number.isFinite(value) || value <= 0)
            return false;
        this.valuesByRound.get(roundId)[side][polarity] += value;
        if (batch.isPartial)
            this.valuesByRound.get(roundId)[side].partial = true;
        return true;
    }
    snapshot() {
        const values = this.activeRoundId == null ? undefined : this.valuesByRound.get(this.activeRoundId);
        return values == null ? emptyCounters() : { left: { ...values.left }, right: { ...values.right } };
    }
    reset() {
        this.activeRoundId = undefined;
        this.seenByRound.clear();
        this.valuesByRound.clear();
    }
}
/** Resolves every arena side that owns an incoming symbol without cross-talk. */
export function moneyFlowSidesForBatch(batch, symbols) {
    const symbol = normalizeMarketSymbol(batch.symbol);
    if (!symbol)
        return [];
    const sides = [];
    if (symbol === normalizeMarketSymbol(symbols.left))
        sides.push('left');
    if (symbol === normalizeMarketSymbol(symbols.right))
        sides.push('right');
    return sides;
}
export function moneyFlowTakerFieldState(batch, polarity) {
    const raw = polarity === 'buy' ? batch.takerBuyQuote : batch.takerSellQuote;
    if (raw == null || (typeof raw === 'string' && raw.trim() === ''))
        return 'unavailable';
    const parsed = Number(raw);
    if (!Number.isFinite(parsed))
        return 'unavailable';
    return parsed > 0 ? 'flow' : 'zero';
}
/**
 * The top counters reflect actual taker-flow fields, not the separate
 * positive/negative price-motion effect used by the arena particles. A batch
 * may legitimately contribute to both counters because it aggregates trades.
 * Only present, positive taker flow creates a count; unavailable data and
 * measured zero flow both create none, each for its own documented reason.
 */
export function moneyFlowCounterPolarities(batch) {
    const polarities = [];
    if (moneyFlowTakerFieldState(batch, 'buy') === 'flow')
        polarities.push('buy');
    if (moneyFlowTakerFieldState(batch, 'sell') === 'flow')
        polarities.push('sell');
    return polarities;
}
const clamp = (value, min = 0, max = 1) => Math.max(min, Math.min(max, value));
const finite = (value) => {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : 0;
};
/** Quote flow alone determines visual polarity; OHLC is deliberately ignored. */
export function decideMoneyFlow(batch) {
    const buyVolume = Math.max(0, finite(batch.takerBuyQuote));
    const sellVolume = Math.max(0, finite(batch.takerSellQuote));
    const total = buyVolume + sellVolume;
    const buyIntensity = total > 0 ? clamp(.2 + .8 * buyVolume / total) : 0;
    const sellIntensity = total > 0 ? clamp(.2 + .8 * sellVolume / total) : 0;
    const intensity = Math.max(buyIntensity, sellIntensity) * (batch.isPartial ? .7 : 1);
    return {
        direction: buyVolume === 0 && sellVolume === 0 ? 'neutral' : buyVolume >= sellVolume ? 'positive' : 'negative',
        intensity,
        buyVolume,
        sellVolume,
        buyIntensity: buyIntensity * (batch.isPartial ? .7 : 1),
        sellIntensity: sellIntensity * (batch.isPartial ? .7 : 1),
    };
}
/**
 * Adaptive per-symbol/polarity scale. The label remains the real quote amount;
 * only the sprite scale uses the exponentially smoothed local baseline.
 */
export class MoneyFlowVolumeNormalizer {
    constructor() {
        this.baselineByKey = new Map();
    }
    intensityFor(key, amount, partial) {
        const previous = this.baselineByKey.get(key) ?? amount;
        const ratio = amount / Math.max(previous, Number.EPSILON);
        const relative = clamp(.5 + Math.log2(Math.max(ratio, .0625)) * .22, .12, 1);
        return relative * (partial ? .7 : 1);
    }
    observe(symbol, polarity, rawAmount, partial = false) {
        const amount = Math.max(0, finite(rawAmount));
        if (amount <= 0)
            return { amount: 0, intensity: 0, sizeCategory: 'small' };
        const key = `${normalizeMarketSymbol(symbol)}:${polarity}`;
        const intensity = this.intensityFor(key, amount, partial);
        const previous = this.baselineByKey.get(key) ?? amount;
        this.baselineByKey.set(key, previous * .88 + amount * .12);
        const sizeCategory = intensity < .35 ? 'small'
            : intensity < .58 ? 'medium'
                : intensity < .8 ? 'large' : 'very-large';
        return { amount, intensity, sizeCategory };
    }
    scaleFor(symbol, polarity, amount) {
        const safeAmount = Math.max(0, amount);
        if (safeAmount <= 0)
            return { amount: 0, intensity: 0, sizeCategory: 'small' };
        const intensity = this.intensityFor(`${normalizeMarketSymbol(symbol)}:${polarity}`, safeAmount, false);
        const sizeCategory = intensity < .35 ? 'small'
            : intensity < .58 ? 'medium'
                : intensity < .8 ? 'large' : 'very-large';
        return { amount: safeAmount, intensity, sizeCategory };
    }
    reset() { this.baselineByKey.clear(); }
}
export function formatMoneyFlowAmount(amount, symbol) {
    const value = Math.max(0, Number(amount) || 0);
    const suffix = value >= 1000000000 ? 'B' : value >= 1000000 ? 'M' : value >= 1000 ? 'K' : '';
    const scaled = suffix === 'B' ? value / 1000000000 : suffix === 'M' ? value / 1000000 : suffix === 'K' ? value / 1000 : value;
    const decimals = suffix ? scaled < 10 ? 1 : 0 : scaled < 100 ? 0 : 0;
    const numberText = scaled.toFixed(decimals).replace(/\.0$/, '');
    const upper = normalizeMarketSymbol(symbol);
    const quotes = ['USDT', 'USDC', 'FDUSD', 'BUSD', 'TUSD', 'BTC', 'ETH', 'BNB', 'EUR', 'TRY', 'BRL'];
    const quote = quotes.find(candidate => upper.endsWith(candidate));
    return `${numberText}${suffix}${quote ? ` ${quote}` : ''}`;
}
/**
 * Places a label beside the bag's current visual bounds. The fallback side is
 * chosen from the available region width, so a small or very-large bag cannot
 * force a fixed offset through the arena edge or back over its own sprite.
 */
export function calculateFinancialLabelPosition(input) {
    const labelWidth = Math.max(1, input.labelWidth);
    const labelHeight = Math.max(1, input.labelHeight);
    const fallbackWidth = Math.max(1, input.bagWidth ?? 1);
    const fallbackHeight = Math.max(1, input.bagHeight ?? 1);
    const bagBounds = input.bagBounds ?? {
        left: (input.bagX ?? 0) - fallbackWidth / 2,
        top: (input.bagY ?? 0) - fallbackHeight / 2,
        right: (input.bagX ?? 0) + fallbackWidth / 2,
        bottom: (input.bagY ?? 0) + fallbackHeight / 2,
    };
    // Four rendered arena pixels are the intended visual separation. Because
    // this is applied between final edges, larger bags do not create a larger
    // apparent gap and collector sprites do not inherit their full cell width.
    const gap = 4;
    const leftCandidate = bagBounds.left - gap - labelWidth / 2;
    const rightCandidate = bagBounds.right + gap + labelWidth / 2;
    const minX = input.region.left + labelWidth / 2;
    const maxX = input.region.right - labelWidth / 2;
    const canFitLeft = leftCandidate >= minX;
    const canFitRight = rightCandidate <= maxX;
    const preferred = input.preferredSide === 'left' ? 'left' : 'right';
    const side = preferred === 'left'
        ? canFitLeft || !canFitRight ? 'left' : 'right'
        : canFitRight || !canFitLeft ? 'right' : 'left';
    const candidate = side === 'left' ? leftCandidate : rightCandidate;
    const x = input.clampToRegion === false ? candidate : Math.max(minX, Math.min(maxX, candidate));
    const unclampedY = (bagBounds.top + bagBounds.bottom) / 2;
    const y = input.clampToRegion === false
        ? unclampedY
        : Math.max(input.region.top - labelHeight, Math.min(input.region.floorY + labelHeight, unclampedY));
    return { x, y, side };
}
/** Framework-free smoothing state so the visual rules are testable without a Phaser canvas. */
export class MoneyFlowVisualState {
    constructor() {
        this.positiveEnergy = 0;
        this.negativeEnergy = 0;
        this.accumulator = 0;
        this.displayedCandle = .5;
        this.pendingBuy = 0;
        this.pendingSell = 0;
    }
    ingest(batch, buyIntensity, sellIntensity) {
        const decision = decideMoneyFlow(batch);
        const buy = buyIntensity ?? decision.buyIntensity;
        const sell = sellIntensity ?? decision.sellIntensity;
        this.pendingBuy += decision.buyVolume;
        this.pendingSell += decision.sellVolume;
        this.positiveEnergy = clamp(this.positiveEnergy + buy);
        this.negativeEnergy = clamp(this.negativeEnergy + sell);
        this.accumulator = clamp(this.accumulator + (buy - sell) * .38, -1, 1);
        return decision;
    }
    advance(deltaMs) {
        const seconds = Math.max(0, Math.min(100, deltaMs)) / 1000;
        // Exponential decay avoids frame-rate-dependent visual energy.
        const decay = Math.exp(-seconds * 1.35);
        this.positiveEnergy *= decay;
        this.negativeEnergy *= decay;
        this.accumulator *= Math.exp(-seconds * .22);
        const target = clamp(.5 + this.accumulator * .42, .16, .84);
        this.displayedCandle += (target - this.displayedCandle) * (1 - Math.exp(-seconds * 7));
    }
    get positive() { return this.positiveEnergy; }
    get negative() { return this.negativeEnergy; }
    get displayed() { return this.displayedCandle; }
    get accumulatorValue() { return this.accumulator; }
    get pendingPositiveVolume() { return this.pendingBuy; }
    get pendingNegativeVolume() { return this.pendingSell; }
    takePending(polarity) {
        const value = polarity === 'buy' ? this.pendingBuy : this.pendingSell;
        if (polarity === 'buy')
            this.pendingBuy = 0;
        else
            this.pendingSell = 0;
        return value;
    }
    /** Discards only visual parcels accumulated while the arena was frozen. */
    discardPendingVisualEffects() {
        this.pendingBuy = 0;
        this.pendingSell = 0;
    }
    snapshot() {
        return {
            positiveEnergy: this.positiveEnergy,
            negativeEnergy: this.negativeEnergy,
            accumulator: this.accumulator,
            displayedCandle: this.displayedCandle,
            referencePrice: undefined
        };
    }
    reset() {
        this.positiveEnergy = 0;
        this.negativeEnergy = 0;
        this.accumulator = 0;
        this.displayedCandle = .5;
        this.pendingBuy = 0;
        this.pendingSell = 0;
    }
}
/** A fixed-capacity pool. Released instances are reused instead of recreated for each batch. */
export class ReusablePool {
    constructor(capacity, create) {
        this.capacity = capacity;
        this.create = create;
        this.items = [];
    }
    acquire() {
        const reusable = this.items.find(item => !item.active);
        if (reusable) {
            reusable.active = true;
            return reusable;
        }
        if (this.items.length >= this.capacity)
            return undefined;
        const item = this.create();
        item.active = true;
        this.items.push(item);
        return item;
    }
    release(item) { item.active = false; }
    releaseAll() { for (const item of this.items)
        item.active = false; }
    get activeCount() { return this.items.filter(item => item.active).length; }
    get size() { return this.items.length; }
    forEach(callback) { this.items.forEach(callback); }
}
/**
 * Protected central zone of a fighter: the candle body and face must stay
 * readable. Bags spawn and settle on the lateral lanes instead of dropping on
 * top of the character, then positive bags converge on the hands to be
 * absorbed.
 */
function protectedHalf(region) {
    return region.fighterWidth * .55;
}
/** Lateral lane at `t` (0 = nearest the fighter, 1 = outer edge), away from centre. */
function lateralX(region, towardLeft, t) {
    const half = protectedHalf(region);
    const outer = towardLeft ? region.left : region.right;
    const inner = towardLeft ? region.centerX - half : region.centerX + half;
    const clamped = Math.max(.18, Math.min(1, t));
    return Math.max(region.left, Math.min(region.right, inner + (outer - inner) * clamped));
}
/**
 * Deterministic emission across the dynamic region. Bags are routed down the
 * lateral lanes so the candle's body and face are never covered, while still
 * filling the full region so no side collapses into a single falling column.
 */
export function planBagSpawn(positive, anchors, randoms) {
    const region = anchors.region;
    const rand = (index) => randoms[index] ?? .5;
    const triangle = (rand(0) + rand(1)) / 2;
    const offset = (triangle - .5) * 2;
    const sway = (rand(4) - .5) * (positive ? 14 : 8);
    if (positive) {
        // Descend beside the fighter, then converge on the hands to be
        // absorbed: the bag is never left sitting on the face.
        const x = lateralX(region, offset < 0, Math.abs(offset));
        const y = region.top + rand(2) * Math.max(8, anchors.body.y - region.top) * .6;
        const targetX = Math.max(region.left, Math.min(region.right, anchors.hands.x + (rand(3) - .5) * region.fighterWidth * 1.25));
        const targetY = anchors.hands.y + 34;
        const distance = Math.abs(targetY - y);
        return { x, y, targetX, targetY, sway, fallDuration: Math.max(850, Math.min(1450, 700 + distance * 1.6)) };
    }
    // Negative bags settle on the floor beside the fighter's feet.
    const x = lateralX(region, offset < 0, Math.abs(offset) * .8 + .2);
    const y = anchors.body.y - 30 + rand(2) * 50;
    const drift = (rand(3) - .5) * (region.right - region.left) * .45;
    const targetX = Math.max(region.left, Math.min(region.right, x + drift));
    return { x, y, targetX, targetY: region.floorY, sway, fallDuration: 850 };
}
const MAX_BAGS_PER_SIDE = 6;
const MAX_SIGNS_PER_SIDE = 6;
const SIDES = ['left', 'right'];
/**
 * Presentation-only Phaser layer for live Money Flow. It owns no match data,
 * score, combat state or OHLC; all of its state can be discarded at any time.
 */
export class MoneyFlowController {
    constructor(scene, options = {}) {
        this.scene = scene;
        this.diagnosticLabels = new Map();
        this.volumeNormalizer = new MoneyFlowVolumeNormalizer();
        this.symbols = { left: '', right: '' };
        this.lastSequence = new Map();
        this.counter = new MoneyFlowEventCounter();
        this.enabled = false;
        this.particleSequence = 0;
        this.positiveBagsEmitted = 0;
        this.negativeBagsEmitted = 0;
        this.labelSlots = [];
        this.collectorsConfigured = options.collectorsEnabled === true;
        this.reducedMotion = options.reducedMotion === true;
        this.diagnostics = options.diagnostics === true;
        this.historicalMode = options.historicalMode === true;
        this.densityConfig = normalizeArcadeTurboDensity(options.densityConfig);
        this.onVisualEvent = options.onVisualEvent;
        this.diagnosticGraphics = this.diagnostics
            ? this.scene.add.graphics().setDepth(15).setVisible(true)
            : undefined;
        // Real atlas sprites are the primary rendering path; the procedural
        // drawing below only runs when the optional atlas failed to load.
        this.spriteMode = moneyFlowEffectsAvailable(scene);
        if (this.spriteMode)
            prepareMoneyFlowEffectsTextures(scene);
        this.terminalFx = new MoneyFlowTerminalFx(scene, {
            reducedMotion: this.reducedMotion,
            maxActive: this.historicalMode ? this.densityConfig.maxTerminalFx : undefined,
        });
        this.effects = {
            left: this.createSideFx(),
            right: this.createSideFx()
        };
        const createBagPool = (side) => new ReusablePool(MAX_BAGS_PER_SIDE, () => ({
            id: 0, active: false, view: this.createBagView(), wingView: this.createWingView(), side, positive: true,
            state: 'REMOVED', age: 0, availableAge: 0, lifetime: 0, x: 0, y: 0,
            startX: 0, startY: 0, targetX: 0, targetY: 0, phase: 0,
            fallDuration: 1000, visualPhase: 'flying', phaseAge: 0, restY: 0, groundY: 0,
            baseScale: 1, viewScale: 1, viewAlpha: 1, amount: 0, currency: '', intensity: 0, sizeCategory: 'small',
            carriedBounds: undefined,
        }));
        const createSignPool = (side) => new ReusablePool(MAX_SIGNS_PER_SIDE, () => ({
            active: false, view: this.createSignView(), bagId: 0, positive: true, side,
            x: 0, y: 0, text: '', carriedVisible: false
        }));
        this.bags = { left: createBagPool('left'), right: createBagPool('right') };
        this.signs = { left: createSignPool('left'), right: createSignPool('right') };
        this.collectors = new CollectorController(scene, this, {
            enabled: this.collectorsConfigured,
            quality: normalizeCollectorQuality(options.collectorQuality),
            reducedMotion: options.reducedMotion === true,
            deterministicFrames: options.deterministicFrames === true || this.historicalMode,
            maxAngelsPerSide: this.historicalMode ? this.densityConfig.maxSimultaneousAngelsPerSide : undefined,
            maxDemonsPerSide: this.historicalMode ? this.densityConfig.maxSimultaneousDemonsPerSide : undefined,
            maxCollectorsPerSide: this.historicalMode ? this.densityConfig.maxSimultaneousCollectorsPerSide : undefined,
            spawnCooldownMs: this.historicalMode ? this.densityConfig.collectorSpawnCooldownMs : undefined,
            startWaitMs: this.historicalMode ? this.densityConfig.collectorStartWaitMs : undefined,
            onLifecycleEvent: this.onVisualEvent
                ? collector => this.onVisualEvent?.({ kind: 'collector_lifecycle', collector })
                : undefined,
        });
    }
    createBagView() {
        return this.spriteMode
            ? this.scene.add.sprite(0, 0, MONEY_FLOW_EFFECTS_ATLAS, 'bag-fall-1')
                .setOrigin(.5, 1).setDepth(12).setVisible(false)
            : this.scene.add.graphics().setDepth(12).setVisible(false);
    }
    createWingView() {
        if (!this.spriteMode)
            return undefined;
        return this.scene.add.sprite(0, 0, MONEY_FLOW_EFFECTS_ATLAS, 'positive-bag-wings-2')
            .setOrigin(.5, 1).setDepth(11).setVisible(false);
    }
    createSignView() {
        return this.scene.add.text(0, 0, '', {
            fontFamily: 'monospace', fontSize: '14px', fontStyle: 'bold', color: '#b8ff64',
            stroke: '#071317', strokeThickness: 4
        }).setOrigin(.5).setDepth(13).setVisible(false);
    }
    setLiveMatch(matchId, leftSymbol, rightSymbol, enabled) {
        const normalizedSymbols = { left: normalizeMarketSymbol(leftSymbol), right: normalizeMarketSymbol(rightSymbol) };
        const changed = this.matchId !== matchId
            || this.symbols.left !== normalizedSymbols.left
            || this.symbols.right !== normalizedSymbols.right;
        const enabledChanged = this.enabled !== enabled;
        this.matchId = matchId;
        this.symbols = normalizedSymbols;
        this.enabled = enabled;
        if (changed) {
            this.round = undefined;
            this.reset();
        }
        if (!enabled && enabledChanged)
            this.clearParticles();
        this.collectors.setEnabled(enabled && this.collectorsConfigured);
        if (enabled && this.round)
            this.consumeBufferedBatches();
    }
    /**
     * Called from the engine's server-anchored clock. This is a round identity
     * transition, never a local 300-second reset timer.
     */
    setLiveRound(round) {
        if (round && (!Number.isFinite(round.startMs) || !Number.isFinite(round.endMs) || round.endMs <= round.startMs))
            return;
        const changed = this.round?.id !== round?.id;
        this.round = round;
        if (!round || !changed)
            return;
        this.counter.setRound(round.id);
        // Reset only transient presentation. Match-scoped sequence dedupe is
        // retained, so a reconnect cannot replay an older batch.
        this.clearParticles();
        for (const side of SIDES) {
            this.effects[side].state.reset();
            this.effects[side].positiveCooldown = 0;
            this.effects[side].negativeCooldown = 0;
        }
        if (this.enabled)
            this.consumeBufferedBatches();
    }
    /**
     * Arcade Turbo historical match setup. Unlike setLiveMatch, this never reads
     * the live SignalR buffer.
     */
    setHistoricalMatch(matchId, leftSymbol, rightSymbol, enabled) {
        const normalizedSymbols = { left: normalizeMarketSymbol(leftSymbol), right: normalizeMarketSymbol(rightSymbol) };
        const changed = this.matchId !== matchId
            || this.symbols.left !== normalizedSymbols.left
            || this.symbols.right !== normalizedSymbols.right;
        this.matchId = matchId;
        this.symbols = normalizedSymbols;
        this.enabled = enabled;
        if (changed) {
            this.round = undefined;
            this.reset();
        }
        this.collectors.setEnabled(enabled && this.collectorsConfigured);
        if (!enabled)
            this.clearParticles();
    }
    /**
     * Arcade Turbo historical round transition. Never clears in-flight bags or
     * active angels/demons across 5-minute round boundaries.
     */
    setHistoricalRound(round) {
        if (round && (!Number.isFinite(round.startMs) || !Number.isFinite(round.endMs) || round.endMs <= round.startMs))
            return;
        if (this.round?.id === round?.id)
            return;
        this.round = round;
        if (round)
            this.counter.setRound(round.id);
    }
    /** Directly ingests one persisted historical Money Flow batch for a specific side/round. */
    ingestHistoricalBatch(round, batch, explicitSide) {
        if (!this.enabled || !this.matchId)
            return false;
        this.setHistoricalRound(round);
        const sides = explicitSide ? [explicitSide] : moneyFlowSidesForBatch(batch, this.symbols);
        if (sides.length === 0)
            return false;
        const normalizedSymbol = normalizeMarketSymbol(batch.symbol);
        const acceptedSides = [];
        for (const side of sides) {
            const key = `${side}:${normalizedSymbol}:${batch.sequence}`;
            if (this.lastSequence.has(key))
                continue;
            this.lastSequence.set(key, batch.sequence);
            acceptedSides.push(side);
        }
        if (acceptedSides.length === 0)
            return false;
        const decision = decideMoneyFlow(batch);
        const buy = this.volumeNormalizer.observe(normalizedSymbol, 'buy', batch.takerBuyQuote, batch.isPartial);
        const sell = this.volumeNormalizer.observe(normalizedSymbol, 'sell', batch.takerSellQuote, batch.isPartial);
        for (const side of acceptedSides) {
            this.effects[side].state.ingest(batch, decision.buyIntensity, decision.sellIntensity);
            if (buy.amount > 0)
                this.counter.accept(round.id, side, batch, 'buy', buy.amount);
            if (sell.amount > 0)
                this.counter.accept(round.id, side, batch, 'sell', sell.amount);
        }
        return true;
    }
    updateDensityConfig(partial) {
        this.densityConfig = normalizeArcadeTurboDensity({ ...this.densityConfig, ...partial });
        if (this.historicalMode) {
            this.collectors.updateConfig({
                maxAngelsPerSide: this.densityConfig.maxSimultaneousAngelsPerSide,
                maxDemonsPerSide: this.densityConfig.maxSimultaneousDemonsPerSide,
                maxCollectorsPerSide: this.densityConfig.maxSimultaneousCollectorsPerSide,
                spawnCooldownMs: this.densityConfig.collectorSpawnCooldownMs,
                startWaitMs: this.densityConfig.collectorStartWaitMs,
            });
        }
        return this.densityConfig;
    }
    getArcadeTurboStats() {
        const cStats = this.collectors.getStats();
        let waitingBags = 0;
        this.forEachBag(bag => {
            if (bag.active && (bag.state === 'FLOWING' || bag.state === 'AVAILABLE'))
                waitingBags++;
        });
        return {
            ...cStats,
            positiveBagsEmitted: this.positiveBagsEmitted,
            negativeBagsEmitted: this.negativeBagsEmitted,
            waitingBags,
            activeTerminalFx: this.terminalFx.activeCount,
        };
    }
    /** Reconciles the current official window without replaying frozen parcels. */
    resumeAfterFreeze(round) {
        this.setLiveRound(round);
        if (!this.enabled || !round)
            return;
        this.consumeBufferedBatches();
        this.effects.left.state.discardPendingVisualEffects();
        this.effects.right.state.discardPendingVisualEffects();
    }
    setEnabled(enabled) {
        this.enabled = enabled;
        this.collectors.setEnabled(enabled && this.collectorsConfigured);
        if (!enabled)
            this.clearParticles();
    }
    setReducedMotion(reduced) {
        this.reducedMotion = reduced === true;
        this.collectors.setReducedMotion(reduced);
        this.terminalFx.setReducedMotion(reduced);
    }
    update(deltaMs, left, right, allowCollectors = true) {
        if (!this.enabled || !this.matchId)
            return;
        this.consumeBufferedBatches();
        const anchors = { left, right };
        for (const side of SIDES) {
            const fx = this.effects[side];
            fx.state.advance(deltaMs);
            const anchorX = anchors[side].body.x;
            const anchorY = anchors[side].body.y;
            fx.positiveCooldown = Math.max(0, fx.positiveCooldown - deltaMs);
            fx.negativeCooldown = Math.max(0, fx.negativeCooldown - deltaMs);
            // The original overhead OHLC candle belongs to CandleRenderer and is
            // never duplicated here. Money Flow only adds discrete absorption
            // lighting around the fighter plus the money-bag stream.
            this.drawGlow(fx, anchorX, anchorY);
            // Positive and negative energy are independent real batch streams.
            // Selecting only the dominant value made a valid stream disappear
            // whenever the other polarity decayed more slowly.
            if (fx.state.pendingPositiveVolume > 0 && fx.positiveCooldown === 0) {
                const amount = fx.state.pendingPositiveVolume;
                const intensity = this.volumeNormalizer.scaleFor(this.symbols[side], 'buy', amount).intensity;
                const bag = this.spawnBag(side, true, anchors[side], amount, intensity);
                if (bag) {
                    fx.state.takePending('buy');
                    // Higher energy emits more often, within the hard object limits.
                    fx.positiveCooldown = 240 + (1 - fx.state.positive) * 260;
                }
            }
            if (fx.state.pendingNegativeVolume > 0 && fx.negativeCooldown === 0) {
                const amount = fx.state.pendingNegativeVolume;
                const intensity = this.volumeNormalizer.scaleFor(this.symbols[side], 'sell', amount).intensity;
                const bag = this.spawnBag(side, false, anchors[side], amount, intensity);
                if (bag) {
                    fx.state.takePending('sell');
                    fx.negativeCooldown = 260 + (1 - fx.state.negative) * 270;
                }
            }
        }
        this.updateBags(deltaMs, anchors);
        this.terminalFx.update(deltaMs);
        this.collectors.update(deltaMs, {
            allowSpawn: allowCollectors,
            anchors,
            energy: {
                left: { positive: this.effects.left.state.positive, negative: this.effects.left.state.negative },
                right: { positive: this.effects.right.state.positive, negative: this.effects.right.state.negative },
            },
        });
        // Collector motion updates carried bag coordinates and underground
        // clipping before labels are positioned, keeping both in the same tick.
        this.updateFinancialLabels(anchors);
    }
    /**
     * Deterministic Arcade Turbo visual step. Steps bags, collectors, terminal effects,
     * and labels without consulting the live SignalR buffer or wall clock.
     */
    updateHistorical(deltaMs, left, right, allowBagSpawns, allowCollectorSpawns, renderVisuals = true) {
        if (!this.enabled || !this.matchId)
            return;
        const anchors = { left, right };
        const maxWaiting = this.densityConfig.maxWaitingBagsPerSide;
        for (const side of SIDES) {
            const fx = this.effects[side];
            fx.state.advance(deltaMs);
            fx.positiveCooldown = Math.max(0, fx.positiveCooldown - deltaMs);
            fx.negativeCooldown = Math.max(0, fx.negativeCooldown - deltaMs);
            if (renderVisuals)
                this.drawGlow(fx, anchors[side].body.x, anchors[side].body.y);
            if (!allowBagSpawns)
                continue;
            let sideWaiting = 0;
            this.bags[side].forEach(item => {
                if (item.active && (item.state === 'FLOWING' || item.state === 'AVAILABLE'))
                    sideWaiting++;
            });
            if (fx.state.pendingPositiveVolume > 0 && fx.positiveCooldown === 0 && sideWaiting < maxWaiting) {
                const amount = fx.state.pendingPositiveVolume;
                const intensity = this.volumeNormalizer.scaleFor(this.symbols[side], 'buy', amount).intensity;
                const bag = this.spawnBag(side, true, anchors[side], amount, intensity);
                if (bag) {
                    fx.state.takePending('buy');
                    this.positiveBagsEmitted++;
                    sideWaiting++;
                    this.onVisualEvent?.({
                        kind: 'bag_spawned',
                        side,
                        positive: true,
                        bagId: bag.id,
                        sizeCategory: bag.sizeCategory,
                        amount,
                        intensity,
                    });
                }
                fx.positiveCooldown = this.densityConfig.positiveBagCooldownMs;
            }
            if (fx.state.pendingNegativeVolume > 0 && fx.negativeCooldown === 0 && sideWaiting < maxWaiting) {
                const amount = fx.state.pendingNegativeVolume;
                const intensity = this.volumeNormalizer.scaleFor(this.symbols[side], 'sell', amount).intensity;
                const bag = this.spawnBag(side, false, anchors[side], amount, intensity);
                if (bag) {
                    fx.state.takePending('sell');
                    this.negativeBagsEmitted++;
                    this.onVisualEvent?.({
                        kind: 'bag_spawned',
                        side,
                        positive: false,
                        bagId: bag.id,
                        sizeCategory: bag.sizeCategory,
                        amount,
                        intensity,
                    });
                }
                fx.negativeCooldown = this.densityConfig.negativeBagCooldownMs;
            }
        }
        this.updateBags(deltaMs, anchors);
        this.terminalFx.update(deltaMs);
        this.collectors.update(deltaMs, {
            allowSpawn: allowCollectorSpawns,
            anchors,
            energy: {
                left: { positive: this.effects.left.state.positive, negative: this.effects.left.state.negative },
                right: { positive: this.effects.right.state.positive, negative: this.effects.right.state.negative },
            },
        });
        this.updateFinancialLabels(anchors);
    }
    inspect() {
        return {
            active: this.enabled,
            matchId: this.matchId ?? null,
            roundId: this.round?.id ?? null,
            bags: this.bags.left.activeCount + this.bags.right.activeCount,
            signs: this.signs.left.activeCount + this.signs.right.activeCount,
            bagPoolSize: this.bags.left.size + this.bags.right.size,
            signPoolSize: this.signs.left.size + this.signs.right.size,
            renderMode: this.spriteMode ? 'sprites' : 'procedural',
            reducedMotion: this.reducedMotion,
            terminalFx: this.terminalFx.activeCount,
            counters: this.counter.snapshot(),
            bagStates: this.inspectBags(),
            signStates: this.inspectSigns(),
            collectors: this.collectors.inspect(),
            buffer: this.matchId ? inspectMoneyFlowBuffer(this.matchId) : null,
            left: this.effects.left.state.snapshot(),
            right: this.effects.right.state.snapshot()
        };
    }
    reset() {
        this.collectors.reset();
        this.lastSequence.clear();
        this.counter.reset();
        this.round = undefined;
        this.particleSequence = 0;
        this.positiveBagsEmitted = 0;
        this.negativeBagsEmitted = 0;
        this.volumeNormalizer.reset();
        this.clearParticles();
        for (const side of SIDES) {
            this.effects[side].state.reset();
            this.effects[side].positiveCooldown = 0;
            this.effects[side].negativeCooldown = 0;
        }
    }
    destroy() {
        this.reset();
        this.collectors.destroy();
        this.terminalFx.destroy();
        this.diagnosticGraphics?.destroy();
        for (const label of this.diagnosticLabels.values())
            label.destroy();
        this.diagnosticLabels.clear();
        this.forEachBag(item => item.view.destroy());
        this.forEachBag(item => item.wingView?.destroy());
        this.forEachSign(item => item.view.destroy());
        for (const side of SIDES)
            this.effects[side].glow.destroy();
    }
    forEachBag(callback) {
        for (const side of SIDES)
            this.bags[side].forEach(callback);
    }
    forEachSign(callback) {
        for (const side of SIDES)
            this.signs[side].forEach(callback);
    }
    createSideFx() {
        return { state: new MoneyFlowVisualState(), glow: this.scene.add.graphics().setDepth(3).setVisible(false), positiveCooldown: 0, negativeCooldown: 0 };
    }
    consumeBufferedBatches() {
        if (!this.matchId || !this.round)
            return;
        for (const batch of getMoneyFlowBuffer(this.matchId)) {
            const eventTime = eventTimeMs(batch);
            if (!Number.isFinite(eventTime))
                continue;
            // Keep batches timestamped for an upcoming round buffered until
            // setLiveRound advances so their sequences are not burned early.
            if (eventTime >= this.round.endMs)
                continue;
            const sides = moneyFlowSidesForBatch(batch, this.symbols);
            if (sides.length === 0)
                continue;
            const normalizedSymbol = normalizeMarketSymbol(batch.symbol);
            const acceptedSides = [];
            for (const side of sides) {
                const key = `${side}:${normalizedSymbol}`;
                if ((this.lastSequence.get(key) ?? 0) >= batch.sequence)
                    continue;
                this.lastSequence.set(key, batch.sequence);
                if (eventTime < this.round.startMs)
                    continue;
                acceptedSides.push(side);
            }
            if (acceptedSides.length === 0)
                continue;
            const decision = decideMoneyFlow(batch);
            const buy = this.volumeNormalizer.observe(normalizedSymbol, 'buy', batch.takerBuyQuote, batch.isPartial);
            const sell = this.volumeNormalizer.observe(normalizedSymbol, 'sell', batch.takerSellQuote, batch.isPartial);
            for (const side of acceptedSides) {
                // Relative normalization controls parcel size only. Directional
                // pressure must retain the batch's absolute buy/sell balance.
                this.effects[side].state.ingest(batch, decision.buyIntensity, decision.sellIntensity);
                if (buy.amount > 0)
                    this.counter.accept(this.round.id, side, batch, 'buy', buy.amount);
                if (sell.amount > 0)
                    this.counter.accept(this.round.id, side, batch, 'sell', sell.amount);
            }
        }
    }
    spawnBag(side, positive, anchors, amount, intensity) {
        const bag = this.bags[side].acquire();
        if (!bag)
            return undefined;
        const plan = planBagSpawn(positive, anchors, [
            this.random(side), this.random(side), this.random(side), this.random(side), this.random(side)
        ]);
        bag.id = ++this.particleSequence;
        bag.side = side;
        bag.positive = positive;
        bag.age = 0;
        bag.availableAge = 0;
        bag.ownerId = undefined;
        bag.amount = amount;
        bag.currency = this.symbols[side];
        bag.intensity = intensity;
        bag.carriedBounds = undefined;
        bag.sizeCategory = intensity < .35 ? 'small' : intensity < .58 ? 'medium' : intensity < .8 ? 'large' : 'very-large';
        bag.state = 'FLOWING';
        bag.visualPhase = 'flying';
        bag.phaseAge = 0;
        bag.fallDuration = plan.fallDuration;
        bag.lifetime = plan.fallDuration + (positive ? 250 : 1450);
        bag.x = plan.x;
        bag.y = plan.y;
        bag.startX = plan.x;
        bag.startY = plan.y;
        bag.targetX = plan.targetX;
        bag.targetY = plan.targetY;
        bag.restY = plan.targetY;
        bag.groundY = anchors.ground.y;
        bag.phase = plan.sway;
        const sizeScale = bag.sizeCategory === 'small' ? .8 : bag.sizeCategory === 'medium' ? 1 : bag.sizeCategory === 'large' ? 1.2 : 1.4;
        bag.baseScale = clamp(anchors.region.fighterHeight / 290, .55, 1) * sizeScale;
        if (this.spriteMode) {
            bag.view.setFrame(bagFrameForPhase('flying', 0));
        }
        else {
            this.drawBag(bag.view, positive);
        }
        this.applyBagView(bag, bag.baseScale, 1);
        // A bag is not admitted to the visual pool without its one financial
        // label. This makes the identity relationship atomic at birth.
        if (!this.attachFinancialLabel(bag, anchors)) {
            bag.state = 'REMOVED';
            bag.view.setVisible(false);
            this.bags[side].release(bag);
            return undefined;
        }
        return bag;
    }
    attachFinancialLabel(bag, anchors) {
        if (bag.financialLabel?.active)
            return true;
        const sign = this.signs[bag.side].acquire();
        if (!sign)
            return false;
        sign.bagId = bag.id;
        sign.side = bag.side;
        sign.positive = bag.positive;
        sign.text = formatMoneyFlowAmount(bag.amount, bag.currency);
        sign.carriedVisible = true;
        sign.view.setText(sign.text).setColor(bag.positive ? '#d9ff84' : '#ff9b65');
        bag.financialLabel = sign;
        this.positionFinancialLabel(sign, bag, anchors, false);
        sign.view.setAlpha(1).setVisible(Boolean(sign.text));
        return true;
    }
    updateBags(deltaMs, anchors) {
        this.forEachBag(bag => {
            if (!bag.active)
                return;
            bag.age += deltaMs;
            if (bag.state === 'CARRIED')
                return;
            if (bag.state === 'AVAILABLE')
                bag.availableAge += deltaMs;
            if (bag.visualPhase === 'landing') {
                bag.phaseAge += deltaMs;
                if (bag.phaseAge >= BAG_LANDING_MS) {
                    bag.visualPhase = 'resting';
                    bag.phaseAge = 0;
                }
            }
            if (bag.state !== 'FLOWING') {
                if (bag.positive && bag.state !== 'AVAILABLE') {
                    // Mid-collection the bag stays with the fighter's hands.
                    const target = anchors[bag.side].hands;
                    bag.x += (target.x - bag.x) * .16;
                    bag.y += (target.y + 34 - bag.y) * .16;
                }
                else if (bag.positive && bag.visualPhase === 'resting') {
                    // Available bags rest where they landed: independent objects
                    // spread around the fighter until an angel claims one.
                    bag.y = bag.restY + Math.sin(bag.phase + bag.age / 520) * 3;
                }
                this.applyBagView(bag, bag.viewScale, bag.viewAlpha);
                if (bag.state === 'AVAILABLE' && bag.age >= bag.lifetime)
                    this.terminateBag(bag);
                return;
            }
            if (bag.positive) {
                // Money descends smoothly toward the fighter and is absorbed:
                // gentle sway on the way down, shrink + fade at the body.
                const fallDuration = bag.fallDuration;
                const t = clamp(bag.age / fallDuration);
                const eased = t * t * (3 - 2 * t);
                bag.targetX = anchors[bag.side].hands.x;
                bag.targetY = anchors[bag.side].hands.y + 34;
                bag.x = bag.startX + (bag.targetX - bag.startX) * eased + Math.sin(bag.phase + t * Math.PI * 3) * 7 * (1 - t);
                bag.y = bag.startY + (bag.targetY - bag.startY) * eased;
                if (t >= 1 && bag.visualPhase === 'flying') {
                    // The descent is over but the bag is not claimed yet: hold
                    // the last aerial frame instead of touching the ground set.
                    bag.visualPhase = 'floating';
                    bag.phaseAge = 0;
                }
                if (t >= 1 && this.collectors.available)
                    this.makeAvailable(bag, 3500);
                else {
                    bag.viewScale = bag.baseScale * (1 - t * .18);
                    bag.viewAlpha = Math.max(0, 1 - Math.max(0, bag.age - fallDuration) / 250);
                }
            }
            else {
                // Money leaves the fighter under light gravity, settles near
                // the feet briefly, then is removed in a controlled fade.
                const fallDuration = bag.fallDuration;
                const t = clamp(bag.age / fallDuration);
                const gravity = t * t;
                bag.targetY = anchors[bag.side].region.floorY;
                bag.x = bag.startX + (bag.targetX - bag.startX) * gravity + Math.sin(bag.phase + t * Math.PI * 2) * 4 * (1 - t);
                bag.y = bag.startY + (bag.targetY - bag.startY) * gravity;
                const settled = t >= 1;
                if (settled && this.collectors.available)
                    this.makeAvailable(bag, 4000);
                else {
                    bag.viewScale = bag.baseScale * (settled ? .96 : 1.04);
                    bag.viewAlpha = settled
                        ? Math.max(0, 1 - Math.max(0, bag.age - fallDuration - 900) / 550)
                        : 1;
                }
            }
            this.applyBagView(bag, bag.viewScale, bag.viewAlpha);
            if (bag.age >= bag.lifetime)
                this.terminateBag(bag);
        });
    }
    visualBoundsForBag(bag) {
        if (bag.state === 'CARRIED' && bag.carriedBounds)
            return { ...bag.carriedBounds };
        const getBounds = bag.view.getBounds;
        const renderedBounds = getBounds
            ? getBounds.call(bag.view)
            : {
                x: bag.x - 15 * bag.viewScale,
                y: bag.y - 19 * bag.viewScale,
                width: 30 * bag.viewScale,
                height: 39 * bag.viewScale,
            };
        if (!this.spriteMode) {
            return {
                left: renderedBounds.x,
                top: renderedBounds.y,
                right: renderedBounds.x + renderedBounds.width,
                bottom: renderedBounds.y + renderedBounds.height,
            };
        }
        const sprite = bag.view;
        const frameName = String(sprite.frame?.name ?? '');
        const source = moneyBagSourceBounds(frameName);
        if (!source) {
            return {
                left: renderedBounds.x,
                top: renderedBounds.y,
                right: renderedBounds.x + renderedBounds.width,
                bottom: renderedBounds.y + renderedBounds.height,
            };
        }
        const frame = sprite.frame;
        const sourceWidth = Math.max(1, Number(frame.width ?? frame.cutWidth ?? 112));
        const sourceHeight = Math.max(1, Number(frame.height ?? frame.cutHeight ?? 152));
        const scaleX = renderedBounds.width / sourceWidth;
        const scaleY = renderedBounds.height / sourceHeight;
        return {
            left: renderedBounds.x + source.left * scaleX,
            top: renderedBounds.y + source.top * scaleY,
            right: renderedBounds.x + source.right * scaleX,
            bottom: renderedBounds.y + source.bottom * scaleY,
        };
    }
    positionFinancialLabel(sign, bag, anchors, clampToRegion) {
        const labelBounds = sign.view.getBounds();
        const position = calculateFinancialLabelPosition({
            bagBounds: this.visualBoundsForBag(bag),
            labelWidth: labelBounds.width,
            labelHeight: labelBounds.height,
            region: anchors.region,
            preferredSide: bag.x <= anchors.region.centerX ? 'left' : 'right',
            clampToRegion,
        });
        sign.x = position.x;
        sign.y = position.y;
        sign.view.setPosition(sign.x, sign.y);
    }
    updateFinancialLabels(anchors) {
        this.diagnosticGraphics?.clear();
        const activeDiagnosticIds = new Set();
        let occupied = 0;
        this.forEachSign(sign => {
            var _a, _b;
            if (!sign.active)
                return;
            const bag = this.mutableBag(sign.bagId);
            if (!bag || bag.state === 'REMOVED' || bag.financialLabel !== sign) {
                this.releaseFinancialLabel(sign, bag);
                return;
            }
            this.positionFinancialLabel(sign, bag, anchors[bag.side], bag.state !== 'CARRIED');
            const visible = sign.text.length > 0
                && sign.carriedVisible
                && bag.viewAlpha > .01
                && (bag.state === 'CARRIED' || bag.view.visible);
            sign.view.setAlpha(visible ? bag.viewAlpha : 0).setVisible(visible);
            sign.view.setScale(1);
            if (visible) {
                const region = anchors[bag.side].region;
                const width = sign.view.displayWidth;
                const height = sign.view.displayHeight;
                const base = sign.y;
                for (const offset of [0, -1, 1, -2, 2, -3, 3]) {
                    const y = base + offset * (height + 3);
                    if (offset && (y < region.top || y > region.floorY))
                        continue;
                    let free = true;
                    for (let i = 0; i < occupied; i++) {
                        const other = this.labelSlots[i];
                        if (Math.abs(sign.x - other.x) < (width + other.width) / 2 + 3
                            && Math.abs(y - other.y) < (height + other.height) / 2 + 2) {
                            free = false;
                            break;
                        }
                    }
                    if (free) {
                        sign.y = y;
                        break;
                    }
                }
                const slot = (_a = this.labelSlots)[_b = occupied++] ?? (_a[_b] = { x: 0, y: 0, width: 0, height: 0 });
                slot.x = sign.x;
                slot.y = sign.y;
                slot.width = width;
                slot.height = height;
                sign.view.setPosition(sign.x, sign.y);
            }
            if (this.diagnostics) {
                activeDiagnosticIds.add(sign.bagId);
                this.updateFinancialDiagnostic(sign, bag);
            }
        });
        for (const [bagId, label] of this.diagnosticLabels) {
            if (activeDiagnosticIds.has(bagId))
                continue;
            label.setVisible(false);
            this.diagnosticLabels.delete(bagId);
        }
    }
    financialLabelGeometry(sign, bag) {
        const bagBounds = this.visualBoundsForBag(bag);
        const labelBounds = sign.view.getBounds();
        const label = {
            left: labelBounds.x,
            top: labelBounds.y,
            right: labelBounds.x + labelBounds.width,
            bottom: labelBounds.y + labelBounds.height,
        };
        const onRight = label.left >= bagBounds.right;
        const onLeft = label.right <= bagBounds.left;
        const gapPx = onRight
            ? label.left - bagBounds.right
            : onLeft
                ? bagBounds.left - label.right
                : -Math.min(label.right - bagBounds.left, bagBounds.right - label.left);
        return { bag: bagBounds, label, gapPx };
    }
    updateFinancialDiagnostic(sign, bag) {
        const geometry = this.financialLabelGeometry(sign, bag);
        const graphics = this.diagnosticGraphics;
        if (graphics) {
            const bagColor = bag.positive ? 0xb9ff69 : 0xff8585;
            const onRight = geometry.label.left >= geometry.bag.right;
            graphics.lineStyle(1, bagColor, .9).strokeRect(geometry.bag.left, geometry.bag.top, geometry.bag.right - geometry.bag.left, geometry.bag.bottom - geometry.bag.top);
            graphics.lineStyle(1, 0xffffff, .9)
                .strokeRect(geometry.label.left, geometry.label.top, geometry.label.right - geometry.label.left, geometry.label.bottom - geometry.label.top)
                .lineBetween(onRight ? geometry.bag.right : geometry.bag.left, (geometry.bag.top + geometry.bag.bottom) / 2, onRight ? geometry.label.left : geometry.label.right, (geometry.label.top + geometry.label.bottom) / 2);
        }
        let label = this.diagnosticLabels.get(bag.id);
        if (!label) {
            label = this.scene.add.text(0, 0, '', {
                fontFamily: 'monospace', fontSize: '10px', color: '#ffffff',
                backgroundColor: '#071317', padding: { left: 3, right: 3, top: 2, bottom: 2 },
            }).setOrigin(0, 1).setDepth(16);
            this.diagnosticLabels.set(bag.id, label);
        }
        label.setText(`[BAG-LABEL] bagId=${bag.id} state=${bag.state} scale=${bag.viewScale.toFixed(2)} gapPx=${geometry.gapPx.toFixed(1)}`)
            .setPosition(geometry.bag.left, geometry.bag.top - 4)
            .setVisible(true);
    }
    applyBagView(bag, scale, alpha) {
        bag.viewScale = scale;
        bag.viewAlpha = alpha;
        bag.view.setPosition(bag.x, bag.y).setScale(scale).setAlpha(alpha).setVisible(alpha > .01);
        if (!this.spriteMode)
            return;
        const progress = bag.visualPhase === 'flying' || bag.visualPhase === 'descending'
            ? clamp(bag.age / bag.fallDuration)
            : bag.visualPhase === 'landing' ? clamp(bag.phaseAge / BAG_LANDING_MS)
                : bag.visualPhase === 'absorbed' ? clamp(bag.phaseAge / BAG_ABSORB_MS) : 0;
        bag.view.setFrame(bagFrameForPhase(bag.visualPhase, this.reducedMotion ? 0 : progress));
        const wingsVisible = bag.positive
            && bag.state !== 'FLOWING'
            && bag.state !== 'CARRIED'
            && bag.state !== 'REMOVED'
            && alpha > .01;
        bag.wingView?.setPosition(bag.x, bag.y)
            .setScale(scale)
            .setAlpha(alpha)
            .setFrame(positiveBagWingsFrame(bag.age, this.reducedMotion))
            .setVisible(wingsVisible);
    }
    availableBags(side) {
        const result = [];
        this.bags[side].forEach(bag => { if (bag.active && bag.state === 'AVAILABLE')
            result.push(bag); });
        return result;
    }
    bagById(bagId) {
        let found;
        this.forEachBag(bag => { if (bag.active && bag.id === bagId)
            found = bag; });
        return found;
    }
    reserveBag(bagId, collectorId) {
        const bag = this.mutableBag(bagId);
        if (!bag || bag.state !== 'AVAILABLE' || bag.ownerId)
            return false;
        bag.state = 'RESERVED';
        bag.ownerId = collectorId;
        return true;
    }
    beginCollection(bagId, collectorId) {
        const bag = this.mutableBag(bagId);
        if (!bag || bag.state !== 'RESERVED' || bag.ownerId !== collectorId)
            return false;
        bag.state = 'COLLECTING';
        return true;
    }
    markCarried(bagId, collectorId) {
        const bag = this.mutableBag(bagId);
        if (!bag || bag.state !== 'COLLECTING' || bag.ownerId !== collectorId)
            return false;
        bag.state = 'CARRIED';
        bag.visualPhase = 'carried';
        bag.carriedBounds = undefined;
        // The collector sprites already carry the bag in their frames; showing
        // the loose sprite again would duplicate it.
        bag.view.setVisible(false);
        bag.wingView?.setVisible(false);
        return true;
    }
    completeCollection(bagId, collectorId) {
        const bag = this.mutableBag(bagId);
        if (!bag || bag.ownerId !== collectorId)
            return;
        // A negative bag only burns once, at the demon portal, after the
        // handoff completed; landing and availability never consume its frames.
        if (!bag.positive && bag.state === 'CARRIED')
            this.terminalFx.spawn(bag.x, bag.groundY || bag.y, bag.baseScale, 'burn', bag.side);
        this.removeBag(bag);
    }
    trackCarried(bagId, collectorId, x, y, visible = true, visualBounds) {
        const bag = this.mutableBag(bagId);
        if (!bag || bag.state !== 'CARRIED' || bag.ownerId !== collectorId)
            return;
        bag.x = x;
        bag.y = y;
        bag.carriedBounds = visualBounds ? { ...visualBounds } : undefined;
        if (bag.financialLabel)
            bag.financialLabel.carriedVisible = visible;
    }
    releaseReservation(bagId, collectorId) {
        const bag = this.mutableBag(bagId);
        if (!bag || bag.ownerId !== collectorId || bag.state === 'CARRIED')
            return;
        bag.state = 'AVAILABLE';
        bag.ownerId = undefined;
        bag.carriedBounds = undefined;
        bag.view.setVisible(true).setAlpha(1);
        bag.viewAlpha = 1;
    }
    mutableBag(bagId) {
        let found;
        this.forEachBag(bag => { if (bag.active && bag.id === bagId)
            found = bag; });
        return found;
    }
    makeAvailable(bag, windowMs) {
        bag.state = 'AVAILABLE';
        bag.availableAge = 0;
        bag.lifetime = bag.age + windowMs;
        // Only a bag that actually reached the floor plays the impact.  A
        // positive bag stays airborne and is absorbed by the candle, so it
        // floats on the last aerial frame and never shows a landing plate.
        bag.visualPhase = bag.positive ? 'floating' : 'landing';
        bag.phaseAge = 0;
        bag.restY = bag.y;
        bag.viewScale = bag.baseScale;
        bag.viewAlpha = 1;
        bag.view.setScale(bag.baseScale).setAlpha(1).setVisible(true);
        bag.wingView?.setScale(bag.baseScale).setAlpha(1).setVisible(bag.positive);
    }
    /** Expiry ending: the bag is released and a terminal effect plays in place. */
    terminateBag(bag) {
        this.terminalFx.spawn(bag.x, bag.y, bag.baseScale, bag.positive ? 'sparkle' : 'burn', bag.side);
        this.removeBag(bag);
    }
    removeBag(bag) {
        bag.state = 'REMOVED';
        bag.ownerId = undefined;
        bag.carriedBounds = undefined;
        bag.view.setVisible(false);
        bag.wingView?.setVisible(false);
        this.releaseFinancialLabel(bag.financialLabel, bag);
        this.bags[bag.side].release(bag);
    }
    /** Idempotent release for the one label owned by a bag. */
    releaseFinancialLabel(sign, bag) {
        if (!sign?.active) {
            if (bag && bag.financialLabel === sign)
                bag.financialLabel = undefined;
            return;
        }
        if (bag && bag.financialLabel === sign)
            bag.financialLabel = undefined;
        sign.bagId = 0;
        sign.carriedVisible = false;
        sign.view.setVisible(false).setAlpha(0);
        this.signs[sign.side].release(sign);
    }
    inspectBags() {
        const result = [];
        this.forEachBag(bag => {
            if (bag.active)
                result.push({
                    id: bag.id, side: bag.side, polarity: bag.positive ? 'positive' : 'negative',
                    state: bag.state, visualPhase: bag.visualPhase,
                    frame: this.spriteMode
                        ? String(bag.view.frame?.name ?? '')
                        : 'procedural',
                    wingsFrame: this.spriteMode && bag.wingView
                        ? String(bag.wingView.frame?.name ?? '')
                        : null,
                    wingsVisible: Boolean(bag.wingView?.visible),
                    age: bag.age, availableAge: bag.availableAge,
                    ownerId: bag.ownerId ?? null, x: bag.x, y: bag.y,
                });
        });
        return result;
    }
    inspectSigns() {
        const result = [];
        this.forEachSign(sign => {
            if (!sign.active)
                return;
            const bag = this.mutableBag(sign.bagId);
            result.push({
                bagId: sign.bagId,
                polarity: sign.positive ? 'positive' : 'negative',
                frame: sign.text,
                x: sign.x, y: sign.y,
                visible: sign.view.visible,
                bagState: bag?.state ?? 'REMOVED',
                ...(this.diagnostics && bag ? { geometry: this.financialLabelGeometry(sign, bag) } : {}),
            });
        });
        return result;
    }
    random(side) {
        const seed = (this.matchId ?? 0) * 1103515245 + (++this.particleSequence) * 12345 + (side === 'left' ? 17 : 97);
        const value = Math.sin(seed) * 43758.5453123;
        return value - Math.floor(value);
    }
    clearParticles() {
        this.collectors.reset();
        this.terminalFx.clear();
        this.forEachBag(bag => {
            bag.state = 'REMOVED';
            bag.ownerId = undefined;
            bag.visualPhase = 'flying';
            bag.carriedBounds = undefined;
            bag.view.setVisible(false);
            bag.wingView?.setVisible(false);
            this.releaseFinancialLabel(bag.financialLabel, bag);
        });
        for (const side of SIDES) {
            this.bags[side].releaseAll();
            this.signs[side].forEach(sign => this.releaseFinancialLabel(sign));
            this.signs[side].releaseAll();
            this.effects[side].glow.setVisible(false);
        }
        this.diagnosticGraphics?.clear();
        for (const label of this.diagnosticLabels.values())
            label.setVisible(false);
        this.diagnosticLabels.clear();
    }
    drawBag(graphic, positive) {
        // Pixel-art money sack: gold fabric, tied neck, chunky '$' stamp and a
        // discrete bright rim so the bags read clearly against the dark arena.
        const fabric = positive ? 0xd9b356 : 0xb98f4a;
        const shade = positive ? 0xa97f2e : 0x8d6431;
        graphic.clear()
            .fillStyle(0x1b1206, .95).fillRect(-15, -14, 30, 34)
            .fillStyle(fabric, 1).fillRect(-13, -11, 26, 28)
            .fillStyle(shade, 1).fillRect(-13, 10, 26, 7)
            .fillRect(-10, -16, 20, 6).fillRect(-6, -19, 12, 4)
            .fillStyle(0x7c4f1d, 1).fillRect(-8, -13, 16, 4)
            .fillStyle(0x2c1d07, 1).fillRect(-2, -7, 4, 18)
            .fillRect(-6, -6, 12, 4).fillRect(-6, 1, 12, 4)
            .fillRect(-6, -6, 4, 5).fillRect(2, -2, 4, 5)
            .fillStyle(0xffe9a8, .55).fillRect(-11, -9, 4, 8)
            .lineStyle(2, positive ? 0xffe9a8 : 0xe7c98c, .85).strokeRect(-13, -11, 26, 28);
    }
    drawGlow(fx, anchorX, anchorY) {
        const energy = Math.max(fx.state.positive, fx.state.negative);
        if (energy < .03) {
            fx.glow.setVisible(false);
            return;
        }
        const color = fx.state.positive >= fx.state.negative ? 0xa4ee56 : 0xf06c6c;
        fx.glow.clear().setVisible(true).fillStyle(color, .035 + energy * .07).fillCircle(anchorX, anchorY + 22, 35 + energy * 28);
    }
}
