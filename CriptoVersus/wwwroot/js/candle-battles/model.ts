export type Side = "left" | "right";
export type Winner = Side | "draw";
export interface Candle {
    symbol: string;
    openTime: number;
    closeTime: number;
    updatedAt: number;
    open: number;
    high: number;
    low: number;
    close: number;
    volume: number | null;
    confirmed: boolean;
    strength?: number | null;
}
export interface Round {
    id: string;
    matchId: number;
    left: Candle;
    right: Candle;
    winner: Winner;
    ruleVersion: string;
    leftStrength: number;
    rightStrength: number;
    /** UTC instant at which the backend persisted this confirmed resolution. */
    confirmedAtTime?: number | null;
}
export const PERIOD = 300_000;
export const MATCH_DURATION = 18 * PERIOD;
export const MATCH_ROUNDS = 18;
export function matchWindow(start: number, end?: number | null): { firstOpen: number; lastClose: number; durationEnd: number } {
    const firstOpen = Math.floor(start / PERIOD) * PERIOD;
    return { firstOpen, lastClose: Math.min(firstOpen + MATCH_DURATION, end ?? Number.POSITIVE_INFINITY), durationEnd: start + MATCH_DURATION };
}
export function roundInMatch(round: Round, start: number, end?: number | null): boolean {
    const window = matchWindow(start, end);
    return validRound(round) && round.left.openTime >= window.firstOpen && round.left.closeTime <= window.lastClose;
}
/** Matches C# CandleBattlesResolver.FirstRequiredOpen / RequiredWindowClose / RequiredRounds. */
export function requiredMatchWindow(start: number, end?: number | null): {
    firstRequiredOpen: number;
    lastClose: number;
    requiredRounds: number;
} {
    const firstOpen = Math.floor(start / PERIOD) * PERIOD;
    const firstRequiredOpen = Math.ceil(start / PERIOD) * PERIOD;
    const lastClose = Math.min(firstOpen + MATCH_DURATION, end ?? Number.POSITIVE_INFINITY);
    const requiredRounds = lastClose <= firstRequiredOpen
        ? 0
        : Math.min(MATCH_ROUNDS, Math.floor((lastClose - firstRequiredOpen) / PERIOD));
    return { firstRequiredOpen, lastClose, requiredRounds };
}
export function roundInRequiredMatch(round: Round, start: number, end?: number | null): boolean {
    const window = requiredMatchWindow(start, end);
    return validRound(round)
        && window.requiredRounds > 0
        && round.left.openTime >= window.firstRequiredOpen
        && round.left.closeTime <= window.firstRequiredOpen + window.requiredRounds * PERIOD;
}
export function clockParts(elapsedMs: number): string {
    const seconds = Math.floor(Math.max(0, elapsedMs) / 1000);
    return `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`;
}
/** Tracks exchange five-minute boundaries; confirmation controls scoring, not the market clock. */
export function nextCandleCountdown(nowMs: number, matchStartMs: number, durationMs = MATCH_DURATION): number {
    if (!Number.isFinite(nowMs) || !Number.isFinite(matchStartMs) || !Number.isFinite(durationMs) || durationMs <= 0 || nowMs >= matchStartMs + durationMs) return 0;
    // Keep the official close instant observable instead of treating it as
    // the beginning of the next candle.
    if (nowMs % PERIOD === 0) return 0;
    const nextClose = (Math.floor(nowMs / PERIOD) + 1) * PERIOD;
    return Math.min(PERIOD, Math.max(0, nextClose - nowMs));
}

/**
 * A persisted round is eligible for presentation-only resolution only after
 * its exchange interval closes on the authoritative clock. Confirmation may
 * arrive later; that delay is never converted into a guessed winner.
 */
export function roundClosedAt(round: Round, authoritativeNowMs: number): boolean {
    return validRound(round) && Number.isFinite(authoritativeNowMs)
        && authoritativeNowMs >= round.left.closeTime;
}
/**
 * Once the following exchange candle is already open, an old confirmed result
 * remains authoritative history but must not start a delayed visual battle.
 */
export function roundSupersededAt(round: Round, authoritativeNowMs: number): boolean {
    return validRound(round) && Number.isFinite(authoritativeNowMs)
        && authoritativeNowMs >= round.left.closeTime + PERIOD;
}
export const TEAM = { left: 0xc1f20f, right: 0x185957 };
export const OUTLINE = { up: 0x54ff72, down: 0xff354f, neutral: 0xc3cddd };
export function validCandle(c: Candle): boolean {
    return !!c && !!c.symbol && [c.open, c.close, c.high, c.low, c.openTime, c.closeTime, c.updatedAt].every(Number.isFinite)
        && c.open > 0 && c.low > 0 && c.high >= Math.max(c.open, c.close)
        && c.low <= Math.min(c.open, c.close) && c.openTime % PERIOD === 0
        && c.closeTime === c.openTime + PERIOD && c.updatedAt >= c.openTime && (!c.confirmed || c.updatedAt >= c.closeTime)
        && (c.volume === null || (Number.isFinite(c.volume) && c.volume >= 0));
}
export function validRound(r: Round): boolean {
    return !!r && Number.isSafeInteger(r.matchId) && r.matchId >= 0 && !!r.id && !!r.ruleVersion && ["left", "right", "draw"].includes(r.winner)
        && validCandle(r.left) && validCandle(r.right) && r.left.confirmed && r.right.confirmed
        && r.left.openTime === r.right.openTime && r.left.closeTime === r.right.closeTime;
}
export interface Geometry { openY: number; closeY: number; highY: number; lowY: number; top: number; bottom: number; height: number }
export function project(c: Candle, rangePercent: number, height: number): Geometry {
    if (!validCandle(c) || !Number.isFinite(rangePercent) || rangePercent <= 0 || !Number.isFinite(height) || height <= 0)
        throw new Error("Invalid candle geometry");
    const y = (v: number) => height / 2 - ((v - c.open) / c.open * 100) / rangePercent * height / 2;
    const openY = y(c.open), closeY = y(c.close);
    return geometry(openY, closeY, y(c.high), y(c.low));
}
export function geometry(openY: number, closeY: number, highY: number, lowY: number): Geometry {
    return { openY, closeY, highY, lowY, top: Math.min(openY, closeY), bottom: Math.max(openY, closeY), height: Math.abs(closeY - openY) };
}
export function interpolate(a: Geometry, b: Geometry, progress: number): Geometry {
    const p = Math.max(0, Math.min(1, progress));
    const mix = (x: number, y: number) => p === 1 ? y : x + (y - x) * p;
    return geometry(mix(a.openY, b.openY), mix(a.closeY, b.closeY), mix(a.highY, b.highY), mix(a.lowY, b.lowY));
}
export function sharedRange(candles: Candle[]): number {
    return Math.max(0.1, ...candles.filter(validCandle).flatMap(c => [Math.abs((c.high - c.open) / c.open * 100), Math.abs((c.low - c.open) / c.open * 100)])) * 1.18;
}

export type CandleDirection = "up" | "down" | "neutral";

/** Direction is always derived from OHLC, never from a presentation color. */
export function candleDirection(candle: Candle): CandleDirection {
    if (candle.close > candle.open) return "up";
    if (candle.close < candle.open) return "down";
    return "neutral";
}

export function candleChangePercent(candle: Candle): number {
    return (candle.close - candle.open) / candle.open * 100;
}

export interface CombatAdvantage {
    leftPressure: number;
    rightPressure: number;
    leftDirection: CandleDirection;
    rightDirection: CandleDirection;
}

const clamp01 = (value: number): number => Math.max(0, Math.min(1, value));

/**
 * Converts market direction into visual pressure. Body size never enters this
 * calculation: the OHLC direction owns the green-versus-red advantage, while
 * the existing strength indicators only break ties between comparable candles.
 */
export function combatAdvantage(left: Candle, right: Candle, leftStrength = 50, rightStrength = 50, officialWinner: Winner = "draw"): CombatAdvantage {
    const leftDirection = candleDirection(left);
    const rightDirection = candleDirection(right);
    const leftScore = clamp01(Number.isFinite(leftStrength) ? leftStrength / 100 : 0.5);
    const rightScore = clamp01(Number.isFinite(rightStrength) ? rightStrength / 100 : 0.5);
    const strengthBias = leftScore - rightScore;

    const returnDifference = candleChangePercent(left) - candleChangePercent(right);
    // Match the backend tolerance. For equal percentage returns, use the
    // official resolver's strength tie-breaker instead of inventing a winner.
    let leftPressure = Math.abs(returnDifference) <= .000001
        ? officialWinner === "left" ? .68 : officialWinner === "right" ? .32 : .5 + strengthBias * .28
        : .5 + clamp01(Math.abs(returnDifference) / Math.max(1, Math.abs(candleChangePercent(left)), Math.abs(candleChangePercent(right)))) * .4 * Math.sign(returnDifference);

    leftPressure = clamp01(leftPressure);
    return { leftPressure, rightPressure: 1 - leftPressure, leftDirection, rightDirection };
}

export interface CombatMotion {
    attack: number;
    block: number;
    dodge: number;
    hit: number;
    counter: number;
    taunt: number;
}

export interface CombatFrame {
    centerOffset: number;
    separation: number;
    intensity: number;
    left: CombatMotion;
    right: CombatMotion;
}

const wave = (elapsed: number, period: number, phase: number): number => Math.max(0, Math.sin(elapsed / period + phase));

/**
 * Samples deterministic in-round cinematics. It is presentation-only: it
 * consumes a confirmed candle snapshot and never changes score or territory.
 */
export function combatFrame(
    left: Candle,
    right: Candle,
    leftStrength: number,
    rightStrength: number,
    elapsedMs: number,
    durationMs: number,
    seed = 0,
    officialWinner: Winner = "draw"
): CombatFrame {
    const advantage = combatAdvantage(left, right, leftStrength, rightStrength, officialWinner);
    const progress = clamp01(elapsedMs / Math.max(1, durationMs));
    const intensity = 0.38 + 0.62 * (progress * progress * (3 - 2 * progress));
    const leftPulse = 0.28 + 0.72 * wave(elapsedMs, 310, seed * 0.0007);
    const rightPulse = 0.28 + 0.72 * wave(elapsedMs, 337, seed * 0.0009 + 1.7);
    const leftAttack = clamp01(intensity * (0.18 + advantage.leftPressure * 0.82) * leftPulse);
    const rightAttack = clamp01(intensity * (0.18 + advantage.rightPressure * 0.82) * rightPulse);
    const leftBlock = clamp01(intensity * (0.24 + (1 - advantage.leftPressure) * 0.58) * (0.7 + 0.3 * wave(elapsedMs, 510, seed * 0.001 + 0.4)));
    const rightBlock = clamp01(intensity * (0.24 + (1 - advantage.rightPressure) * 0.58) * (0.7 + 0.3 * wave(elapsedMs, 470, seed * 0.001 + 2.1)));
    const leftDodge = clamp01(intensity * (0.12 + (1 - advantage.leftPressure) * 0.42) * (0.5 + 0.5 * wave(elapsedMs, 420, seed * 0.001 + 1.2)));
    const rightDodge = clamp01(intensity * (0.12 + (1 - advantage.rightPressure) * 0.42) * (0.5 + 0.5 * wave(elapsedMs, 390, seed * 0.001 + 2.7)));
    const leftHit = clamp01(rightAttack * (1 - leftBlock * 0.62 - leftDodge * 0.24));
    const rightHit = clamp01(leftAttack * (1 - rightBlock * 0.62 - rightDodge * 0.24));
    const leftCounter = clamp01(leftBlock * rightAttack * 0.72 + leftDodge * rightAttack * 0.35);
    const rightCounter = clamp01(rightBlock * leftAttack * 0.72 + rightDodge * leftAttack * 0.35);
    const leftTaunt = clamp01((1 - leftAttack) * (0.12 + 0.18 * wave(elapsedMs, 760, seed * 0.0004)));
    const rightTaunt = clamp01((1 - rightAttack) * (0.12 + 0.18 * wave(elapsedMs, 790, seed * 0.0005 + 1)));
    const leftMotion = { attack: leftAttack, block: leftBlock, dodge: leftDodge, hit: leftHit, counter: leftCounter, taunt: leftTaunt };
    const rightMotion = { attack: rightAttack, block: rightBlock, dodge: rightDodge, hit: rightHit, counter: rightCounter, taunt: rightTaunt };
    const bias = advantage.leftPressure - 0.5;
    // A small shift preserves a fighting stance without making the pair
    // oscillate across the arena while their market candles remain fixed.
    const footwork = Math.sin(elapsedMs / 650 + seed * 0.0017) * 3;
    const centerOffset = bias * 24 + footwork;
    const approach = Math.min(1, progress * 4.4);
    const easedApproach = approach * approach * (3 - 2 * approach);
    const exchangeSpace = Math.abs(Math.sin(elapsedMs / 700 + seed * 0.0012)) * 5;
    return { centerOffset, separation: 620 - 460 * easedApproach + exchangeSpace, intensity, left: leftMotion, right: rightMotion };
}

/** Owns market state only. A confirmed round is never mutated by a newer tick. */
export class MarketHeartbeat {
    private latest = new Map<Side, Readonly<Candle>>();
    accept(side: Side, candle: Candle): boolean {
        if (!validCandle(candle)) return false;
        const prev = this.latest.get(side);
        if (prev && (candle.openTime < prev.openTime || (candle.openTime === prev.openTime &&
            (candle.updatedAt <= prev.updatedAt || prev.confirmed)))) return false;
        this.latest.set(side, Object.freeze({ ...candle }));
        return true;
    }
    get(side: Side): Readonly<Candle> | undefined { return this.latest.get(side); }
    clear(): void { this.latest.clear(); }
}

export class BattleClock {
    private seen = new Set<string>();
    private intervals = new Set<string>();
    private pending: Readonly<Round>[] = [];
    enqueue(round: Round): boolean {
        const key = `${round.matchId}:5m:${round.left?.openTime}`;
        if (!validRound(round) || this.seen.has(round.id) || this.intervals.has(key)) return false;
        this.seen.add(round.id); this.intervals.add(key);
        this.pending.push(Object.freeze({ ...round, left: Object.freeze({ ...round.left }), right: Object.freeze({ ...round.right }) }));
        this.pending.sort((a, b) => a.left.openTime - b.left.openTime || a.id.localeCompare(b.id));
        return true;
    }
    next(): Readonly<Round> | undefined { return this.pending.shift(); }
    peek(): Readonly<Round> | undefined { return this.pending[0]; }
    /** Removes one already-queued official round when the presentation freeze owns it. */
    take(roundId: string): Readonly<Round> | undefined {
        const index = this.pending.findIndex(round => round.id === roundId);
        return index < 0 ? undefined : this.pending.splice(index, 1)[0];
    }
    get count(): number { return this.pending.length; }
    clear(): void { this.seen.clear(); this.intervals.clear(); this.pending = []; }
}

export interface Tile { id: string; side: Side; column: number; row: number; page: number }
export class TerritoryManager {
    readonly columns = 20;
    readonly rows = 6;
    readonly history: Tile[] = [];
    readonly score = { left: 0, right: 0 };
    private seen = new Set<string>();
    private intervals = new Set<string>();
    private trailing = new Set<Side>();
    lines = 0;
    streak = 0;
    lastWinner: Winner = "draw";
    special: "combo" | "domination" | "comeback" | "" = "";
    apply(r: Round): Tile | null {
        const interval = `${r.matchId}:5m:${r.left?.openTime}`;
        if (!validRound(r) || this.seen.has(r.id) || this.intervals.has(interval)) return null;
        this.seen.add(r.id); this.intervals.add(interval);
        this.special = "";
        if (r.winner === "draw") { this.streak = 0; this.lastWinner = "draw"; return null; }
        const side = r.winner, other = side === "left" ? "right" : "left";
        const wasBehind = this.trailing.has(side);
        this.score[side]++;
        if (this.score[side] > this.score[other]) { this.trailing.add(other); this.trailing.delete(side); }
        this.streak = this.lastWinner === side ? this.streak + 1 : 1;
        this.lastWinner = side;
        this.special = wasBehind && this.score[side] > this.score[other] ? "comeback" : this.streak === 5 ? "domination" : this.streak === 3 ? "combo" : "";
        const n = this.history.length, capacity = this.columns * this.rows;
        const tile = { id: r.id, side, column: n % this.columns, row: this.rows - 1 - Math.floor(n % capacity / this.columns), page: Math.floor(n / capacity) };
        this.history.push(tile);
        this.lines = Math.floor(this.history.length / this.columns);
        return tile;
    }
    get page(): number { return Math.max(0, Math.floor((this.history.length - 1) / (this.columns * this.rows))); }
    get percentLeft(): number { const n = this.history.length; return n ? this.score.left / n * 100 : 50; }
    reset(): void { this.history.length = 0; this.score.left = this.score.right = this.lines = this.streak = 0; this.lastWinner = "draw"; this.special = ""; this.seen.clear(); this.intervals.clear(); this.trailing.clear(); }
}

export const PHASES = ["SPAWNING", "APPROACHING", "ATTACKING", "COLLISION", "DESTROYING", "VICTORY", "BLOCK_FALLING", "BLOCK_LOCKING", "ROUND_COMPLETE"] as const;
export type Phase = typeof PHASES[number] | "WAITING_MARKET" | "FORMING_CANDLE";
export type FighterAnimation = "idle" | "run" | "punch" | "break" | "recover";

/**
 * Maps the authoritative battle phase to an available illustrated sequence.
 * The financial body and wick remain procedural; this function only selects
 * the presentation layer and is deterministic for replay/TV.
 */
export function fighterAnimationForPhase(phase: Phase): FighterAnimation {
    if (phase === "APPROACHING") return "run";
    if (phase === "ATTACKING" || phase === "COLLISION") return "punch";
    if (phase === "DESTROYING" || phase === "BLOCK_FALLING" || phase === "BLOCK_LOCKING") return "break";
    if (phase === "VICTORY" || phase === "ROUND_COMPLETE") return "recover";
    return "idle";
}

/** Outcome role of a fighter once the match is over. Presentation only. */
export type FinalRole = "winner" | "loser" | "draw";

/** Closing cinematic. Ordered; the last phase holds and keeps animating. */
export const FINALE_PHASES = ["MATCH_FINISHED", "FINISHER_CHARGE", "FINISHER_ATTACK", "KNOCKOUT", "VICTORY_CELEBRATION", "SOCIAL_FINAL_POSE"] as const;
export type FinalePhase = typeof FINALE_PHASES[number];

/** Optional candle-finishers.png sequences. Absent assets degrade to modular.png. */
export type FinisherAnimation = "charge" | "attack" | "hurt-stagger" | "knockout" | "defeated-idle" | "victory-loop" | "dizzy";

/** SOCIAL_FINAL_POSE holds, so it has no duration of its own. */
export const FINALE_DURATIONS = [600, 1700, 1100, 1600, 3000] as const;
export const FINALE_TOTAL_MS = FINALE_DURATIONS.reduce((total, value) => total + value, 0);

export interface ResolvedFinalePose {
    role: FinalRole;
    /** Sequence guaranteed to exist in modular.png. */
    animation: FighterAnimation;
    /** 1-based modular frame held while the pose is displayed; null lets the sequence play. */
    holdFrame: number | null;
    /** True when the sequence keeps repeating until the next phase. */
    loop: boolean;
    /** Preferred candle-finishers sequence, or null when the atlas is unavailable. */
    finisher: FinisherAnimation | null;
    /** Continuous winner celebration intensity in [0,1]. */
    celebration: number;
    /** Animated defeat intensity in [0,1]. */
    defeat: number;
}

/**
 * Selects the closing pose for one fighter. Every `animation` and `holdFrame`
 * combination resolves to frames that already exist in modular.png, so the
 * cinematic is fully visible before candle-finishers.png is produced.
 */
export function resolveFinalePose(phase: FinalePhase, role: FinalRole, finishers: boolean): ResolvedFinalePose {
    const pick = (finisher: FinisherAnimation): FinisherAnimation | null => finishers ? finisher : null;
    const winner = role === "winner", loser = role === "loser";
    switch (phase) {
        case "MATCH_FINISHED":
            return { role, animation: "idle", holdFrame: 1, loop: true, finisher: null,
                celebration: winner ? .15 : 0, defeat: loser ? .15 : 0 };
        case "FINISHER_CHARGE":
            return winner
                ? { role, animation: "run", holdFrame: null, loop: true, finisher: pick("charge"), celebration: .35, defeat: 0 }
                : loser
                    ? { role, animation: "break", holdFrame: 1, loop: false, finisher: pick("hurt-stagger"), celebration: 0, defeat: .4 }
                    : { role, animation: "run", holdFrame: null, loop: true, finisher: pick("charge"), celebration: .15, defeat: .15 };
        case "FINISHER_ATTACK":
            return winner
                ? { role, animation: "punch", holdFrame: null, loop: false, finisher: pick("attack"), celebration: .55, defeat: 0 }
                : loser
                    ? { role, animation: "break", holdFrame: 1, loop: false, finisher: pick("hurt-stagger"), celebration: 0, defeat: .6 }
                    : { role, animation: "punch", holdFrame: null, loop: false, finisher: pick("attack"), celebration: .2, defeat: .2 };
        case "KNOCKOUT":
            return winner
                ? { role, animation: "punch", holdFrame: 4, loop: false, finisher: pick("attack"), celebration: .75, defeat: 0 }
                : loser
                    ? { role, animation: "break", holdFrame: 1, loop: false, finisher: pick("knockout"), celebration: 0, defeat: 1 }
                    : { role, animation: "break", holdFrame: 1, loop: false, finisher: pick("knockout"), celebration: .15, defeat: .15 };
        case "VICTORY_CELEBRATION":
            return winner
                ? { role, animation: "recover", holdFrame: 2, loop: true, finisher: pick("victory-loop"), celebration: 1, defeat: 0 }
                : loser
                    ? { role, animation: "break", holdFrame: 1, loop: true, finisher: pick("defeated-idle"), celebration: 0, defeat: 1 }
                    : { role, animation: "idle", holdFrame: 1, loop: true, finisher: pick("dizzy"), celebration: .35, defeat: .35 };
        case "SOCIAL_FINAL_POSE":
        default:
            return winner
                ? { role, animation: "recover", holdFrame: 2, loop: true, finisher: pick("victory-loop"), celebration: 1, defeat: 0 }
                : loser
                    ? { role, animation: "break", holdFrame: 1, loop: true, finisher: pick("defeated-idle"), celebration: 0, defeat: 1 }
                    : { role, animation: "idle", holdFrame: 1, loop: true, finisher: pick("dizzy"), celebration: .35, defeat: .35 };
    }
}

/**
 * Per-round result beats: the round winner celebrates and the loser reels,
 * preferring the optional candle-finishers sequences. Returns null outside the
 * result window so the caller keeps the phase-driven combat pose. Every modular
 * fallback names frames that already exist in modular.png. Presentation only:
 * the beat never reads or writes the authoritative round result.
 *
 * The pose loops because the battle phases are short, but it must not hold for
 * the whole candle-forming wait: `ROUND_RESULT_RETURN_MS` bounds how long it
 * keeps holding once the fighters are back in their corners, after which they
 * return to a combat stance. Only the closing cinematic holds indefinitely.
 */
export const ROUND_RESULT_RETURN_MS = 1200;

export function resolveRoundResultPose(phase: Phase, role: FinalRole, finishers: boolean): ResolvedFinalePose | null {
    const pick = (finisher: FinisherAnimation): FinisherAnimation | null => finishers ? finisher : null;
    const winner = role === "winner", loser = role === "loser";
    if (phase === "DESTROYING") {
        return winner ? null
            : { role, animation: "break", holdFrame: 1, loop: false, finisher: pick("hurt-stagger"), celebration: 0, defeat: loser ? .5 : .35 };
    }
    if (phase === "BLOCK_FALLING" || phase === "BLOCK_LOCKING") {
        // The winner keeps today's neutral stance so the territory tile drop reads clearly.
        return winner ? null
            : loser
                ? { role, animation: "break", holdFrame: 1, loop: true, finisher: pick("dizzy"), celebration: 0, defeat: .65 }
                : { role, animation: "idle", holdFrame: 1, loop: true, finisher: pick("dizzy"), celebration: .25, defeat: .25 };
    }
    if (phase === "VICTORY" || phase === "ROUND_COMPLETE" || phase === "FORMING_CANDLE") {
        return winner
            ? { role, animation: "recover", holdFrame: 2, loop: true, finisher: pick("victory-loop"), celebration: .85, defeat: 0 }
            : loser
                ? { role, animation: "break", holdFrame: 1, loop: true, finisher: pick("dizzy"), celebration: 0, defeat: .65 }
                : { role, animation: "idle", holdFrame: 1, loop: true, finisher: pick("dizzy"), celebration: .25, defeat: .25 };
    }
    return null;
}

/**
 * Presentation-only closing timeline. It never reads or writes score, candles,
 * territory or rounds, so the authoritative result cannot drift.
 */
export class FinaleStateMachine {
    phase: FinalePhase = "MATCH_FINISHED";
    elapsed = 0;
    private index = 0;
    private active = false;
    readonly durationMs: number;
    constructor(durationMs = FINALE_TOTAL_MS) {
        this.durationMs = Number.isFinite(durationMs) ? Math.max(2000, Math.min(20000, durationMs)) : FINALE_TOTAL_MS;
    }
    get running(): boolean { return this.active; }
    /** True once SOCIAL_FINAL_POSE is reached; that phase holds and keeps animating. */
    get settled(): boolean { return this.active && this.index >= FINALE_PHASES.length - 1; }
    get progress(): number {
        if (!this.active) return 0;
        if (this.index >= FINALE_DURATIONS.length) return 1;
        return Math.min(1, this.elapsed / this.scaled(this.index));
    }
    /** Enters MATCH_FINISHED. The caller applies the first pose from `enter`. */
    start(enter?: (phase: FinalePhase) => void): void {
        this.active = true; this.index = 0; this.elapsed = 0; this.phase = FINALE_PHASES[0];
        enter?.(this.phase);
    }
    advance(delta: number, enter: (phase: FinalePhase) => void): void {
        if (!this.active || this.index >= FINALE_DURATIONS.length) return;
        this.elapsed += Math.max(0, delta);
        while (this.active && this.index < FINALE_DURATIONS.length && this.elapsed >= this.scaled(this.index)) {
            this.elapsed -= this.scaled(this.index);
            this.index++;
            this.phase = FINALE_PHASES[this.index];
            enter(this.phase);
        }
    }
    /**
     * Deterministically walks the remaining phases and stops on SOCIAL_FINAL_POSE.
     * Used by social capture and seeks so the final composition never depends on
     * wall-clock timing.
     */
    settle(enter: (phase: FinalePhase) => void): void {
        if (!this.active) return;
        this.elapsed = 0;
        while (this.index < FINALE_DURATIONS.length) {
            this.index++;
            this.phase = FINALE_PHASES[this.index];
            enter(this.phase);
        }
    }
    reset(): void { this.active = false; this.index = 0; this.elapsed = 0; this.phase = "MATCH_FINISHED"; }
    private scaled(index: number): number { return FINALE_DURATIONS[index] * this.durationMs / FINALE_TOTAL_MS; }
}

const DURATIONS = [350, 650, 350, 180, 600, 550, 800, 220, 100];
export class BattleStateMachine {
    phase: Phase = "WAITING_MARKET";
    elapsed = 0;
    private index = -1;
    readonly durationMs: number;
    constructor(durationMs = 3800) { this.durationMs = Number.isFinite(durationMs) ? Math.max(3000, Math.min(5000, durationMs)) : 3800; }
    start(): void { this.index = 0; this.elapsed = 0; this.phase = PHASES[0]; }
    /** Start the existing combat timeline at the authoritative closing hit. */
    startResolved(): void {
        this.index = PHASES.indexOf("COLLISION");
        this.elapsed = 0;
        this.phase = "COLLISION";
    }
    advance(delta: number, enter: (phase: Phase) => void): void {
        if (this.index < 0) return;
        this.elapsed += Math.max(0, delta);
        while (this.index >= 0 && this.elapsed >= DURATIONS[this.index] * this.durationMs / 3800) {
            this.elapsed -= DURATIONS[this.index] * this.durationMs / 3800; this.index++;
            if (this.index === PHASES.length) { this.index = -1; this.phase = "FORMING_CANDLE"; }
            else this.phase = PHASES[this.index];
            enter(this.phase);
        }
    }
    get progress(): number { return this.index < 0 ? 0 : Math.min(1, this.elapsed / (DURATIONS[this.index] * this.durationMs / 3800)); }
    reset(): void { this.index = -1; this.elapsed = 0; this.phase = "WAITING_MARKET"; }
}

/** A deterministic fixture only. LIVE never calls this resolver. */
export function demoRound(index: number): Round {
    const openTime = Date.UTC(2026, 0, 1) + index * PERIOD;
    const make = (symbol: string, base: number, phase: number): Candle => {
        const change = Math.sin(index * 1.71 + phase) * 0.014;
        const close = base * (1 + change);
        return { symbol, openTime, closeTime: openTime + PERIOD, updatedAt: openTime + PERIOD, open: base, close,
            high: Math.max(base, close) + base * 0.003, low: Math.min(base, close) - base * 0.002, volume: 100 + index % 17, confirmed: true };
    };
    const left = make("BTC", 67000, 1), right = make("ETH", 3100, 2);
    const a = 30 + (index * 13 + 37) % 60, b = index % 9 === 8 ? a : 30 + (index * 19 + 11) % 60;
    return { id: `demo:5m:${openTime}`, matchId: 0, left, right, winner: index % 9 === 8 ? "draw" : a > b ? "left" : "right", ruleVersion: "demo-fixture-v1", leftStrength:a, rightStrength:b };
}
