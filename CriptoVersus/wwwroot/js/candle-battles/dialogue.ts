// Dialogue facade for Candle Battles: the compatibility surface used by the
// engine host and the node tests. Selection itself lives in dialogue-engine.ts.
import { Side, Winner } from './model.js';
import { DialogueLine } from './dialogue-catalog.js';
import { CandleBattleDialogueEngine, DialogueMomentContext, lineDuration } from './dialogue-engine.js';

export type { DialogueLine };
export type Line = DialogueLine;
export { lineDuration };

const hash = (value: string): number => {
    let h = 2166136261;
    for (const ch of value) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
    return h >>> 0;
};

export interface DialogueContext {
    matchId: number; round: number; score: { left: number; right: number };
    left?: { symbol?: string; strength?: number; open: number; close: number; high: number; low: number };
    right?: { symbol?: string; strength?: number; open: number; close: number; high: number; low: number };
    lastWinner?: Winner;
}

function contextToMoment(context: DialogueContext, speaker: Side, culture: string): DialogueMomentContext {
    const speakerCandle = speaker === 'left' ? context.left : context.right;
    const opponentCandle = speaker === 'left' ? context.right : context.left;
    const changePercent = speakerCandle && speakerCandle.open > 0
        ? (speakerCandle.close / speakerCandle.open - 1) * 100
        : undefined;
    const leaderDelta = context.score.left - context.score.right;
    const fromSpeaker = speaker === 'left' ? leaderDelta : -leaderDelta;
    const moment = fromSpeaker === 0 ? 'draw'
        : context.lastWinner === speaker ? 'roundWin'
        : context.lastWinner === 'draw' ? 'draw'
        : context.lastWinner ? 'roundLoss'
        : 'banter';
    return {
        matchId: context.matchId,
        culture,
        speaker,
        speakerSymbol: speakerCandle?.symbol ?? (speaker === 'left' ? 'LEFT' : 'RIGHT'),
        opponentSymbol: opponentCandle?.symbol ?? (speaker === 'left' ? 'RIGHT' : 'LEFT'),
        round: context.round,
        expectedRounds: 18,
        score: context.score,
        moment,
        changePercent,
        hasVolume: false,
        streak: undefined
    };
}

/**
 * Compatibility wrapper: two coherent lines for one battle exchange. The
 * `slot` makes the choice reproducible for the same match and moment.
 */
export function dialogueLines(context: DialogueContext, culture: string, slot: number): [DialogueLine, DialogueLine] {
    const engine = new CandleBattleDialogueEngine(true);
    const speaker: Side = slot % 2 === 0 ? 'left' : 'right';
    const lines = engine.pickExchange(contextToMoment(context, speaker, culture), slot).slice(0, 2);
    return [
        { ...lines[0], side: speaker },
        { ...lines[1], side: speaker === 'left' ? 'right' : 'left' }
    ];
}

/** Closing exchange of a finished battle: victory line and defeat line. */
export function finalLines(matchId: number, score: { left: number; right: number }, culture: string): [DialogueLine, DialogueLine] {
    const engine = new CandleBattleDialogueEngine(true);
    const winner: Side | 'draw' = score.left === score.right ? 'draw' : score.left > score.right ? 'left' : 'right';
    return engine.captureExchange({
        matchId,
        culture,
        leftSymbol: 'LEFT',
        rightSymbol: 'RIGHT',
        scoreA: score.left,
        scoreB: score.right,
        round: 18,
        expectedRounds: 18,
        finished: true,
        winner
    });
}

// A syllable is a short rise and fall. The text determines the rhythm,
// so playback and seeking need no timers or random state.
export function speechBeats(text: string): number[] {
    const beats = [0];
    let elapsed = 0;
    for (const ch of text) {
        if (/\p{M}/u.test(ch)) continue;
        const pause = /[.!?,;:…。！？、，]/u.test(ch);
        if (pause && elapsed > beats[beats.length - 1]) beats.push(elapsed);
        elapsed += pause ? 320 : /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u.test(ch)
            ? 195 + ch.charCodeAt(0) % 41 : 55 + ch.charCodeAt(0) % 47;
        if (pause || elapsed - beats[beats.length - 1] >= 155) beats.push(elapsed);
    }
    if (elapsed > beats[beats.length - 1]) beats.push(elapsed);
    return beats;
}

export function mouthAt(beats: number[], age: number, duration: number): number {
    const t = age - 120;
    if (t < 0 || age >= duration - 280) return 0;
    const end = beats.length - 1;
    const cursor = t * beats[end] / Math.min(duration - 400, Math.max(1, end * 380));
    if (cursor >= beats[end]) return 0;
    let i = 0;
    while (beats[i + 1] <= cursor) i++;
    const width = beats[i + 1] - beats[i];
    if (width >= 320) return 0;
    const phase = (cursor - beats[i]) / width;
    if (phase > .85) return 0;
    return phase < .2 || phase > .64 ? 1 : 2 + (width + i) % 2;
}

type ClockPhase = 'wait' | 'first' | 'gap1' | 'second' | 'gap2' | 'third';

/** Schedules one two/three-turn exchange, then a cooldown before the next. */
export class DialogueClock {
    private slot = 0;
    private phase: ClockPhase = 'wait';
    private phaseTime = 0;
    private turns = 2;

    reset(): void {
        this.slot = 0;
        this.phase = 'wait';
        this.phaseTime = 0;
        this.turns = 2;
    }

    advance(delta: number, matchId: number, round: number, turns = 2, lineDurationMs = 1800):
        { slot: number; line: number } | null {
        this.turns = Math.max(2, Math.min(3, turns));
        const hold = lineDurationMs;
        this.phaseTime += Math.max(0, delta);
        if (this.phase === 'wait' && this.phaseTime >= (this.slot === 0 ? 400 : 8000 + hash(`${matchId}:${round}:${this.slot}`) % 7001)) {
            this.phase = 'first'; this.phaseTime = 0; return { slot: this.slot, line: 0 };
        }
        if (this.phase === 'first' && this.phaseTime >= hold) {
            this.phase = 'gap1'; this.phaseTime = 0; return null;
        }
        if (this.phase === 'gap1' && this.phaseTime >= 520) {
            this.phase = 'second'; this.phaseTime = 0; return { slot: this.slot, line: 1 };
        }
        if (this.phase === 'second' && this.phaseTime >= hold) {
            if (this.turns >= 3) { this.phase = 'gap2'; this.phaseTime = 0; return null; }
            this.phase = 'wait'; this.phaseTime = 0; this.slot++; return null;
        }
        if (this.phase === 'gap2' && this.phaseTime >= 520) {
            this.phase = 'third'; this.phaseTime = 0; return { slot: this.slot, line: 2 };
        }
        if (this.phase === 'third' && this.phaseTime >= hold) {
            this.phase = 'wait'; this.phaseTime = 0; this.slot++;
        }
        return null;
    }

    get elapsed(): number { return this.phaseTime; }
    get visible(): boolean { return this.phase === 'first' || this.phase === 'second' || this.phase === 'third'; }
}
