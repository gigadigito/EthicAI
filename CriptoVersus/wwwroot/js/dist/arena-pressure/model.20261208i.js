/**
 * Arena Pressure visual state & animation model.
 * Pure logic and contracts for the tug-of-war experience.
 */
export const CAPTURE_MIN_SPEED = 0.1;
export const CAPTURE_MAX_SPEED = 10000;
/**
 * Validates and clamps a dynamic capture replay speed strictly within supported bounds.
 * Returns null if the supplied value is not a finite positive number.
 */
export function clampCaptureSpeed(value) {
    const numeric = Number(value);
    if (!Number.isFinite(numeric) || numeric <= 0) {
        return null;
    }
    return Math.max(CAPTURE_MIN_SPEED, Math.min(CAPTURE_MAX_SPEED, numeric));
}
/**
 * Resolves the historical position for deterministic video capture from a
 * monotonic clock. Rendering cadence must not slow the replay timeline.
 */
export function resolveCapturePlayhead(startPlayheadSeconds, startedAtMs, nowMs, speed, durationSeconds) {
    const elapsedSeconds = Math.max(0, nowMs - startedAtMs) / 1000;
    const position = startPlayheadSeconds + elapsedSeconds * speed;
    return Math.max(0, Math.min(durationSeconds, position));
}
export const ARENA_COLORS = {
    left: 0xff9100,
    leftHex: '#ff9100',
    leftDim: 0x553010,
    right: 0x18d8d2,
    rightHex: '#18d8d2',
    rightDim: 0x124749,
    background: 0x09111f,
    backgroundHex: '#09111f',
    gold: 0xfdc62e,
    white: 0xffffff,
    textMuted: 0x8a99ad
};
export const DEFAULT_LABELS = {
    title: 'ARENA PRESSURE',
    leftPressure: 'LEFT PRESSURE',
    rightPressure: 'RIGHT PRESSURE',
    leftDominance: 'LEFT DOMINANCE',
    rightDominance: 'RIGHT DOMINANCE',
    balanced: 'BALANCED',
    live: 'LIVE',
    finished: 'FINISHED',
    winner: '{symbol} WIN',
    draw: 'DRAW',
    resultPending: 'RESULT PENDING',
    cancelled: 'CANCELLED',
    pressureEngine: 'PRESSURE ENGINE'
};
/**
 * Normalizes any raw pressure pair to sum to exactly 100%.
 * If missing, falls back to 50/50 balance.
 */
export function normalizePressure(leftRaw, rightRaw) {
    const hasLeft = leftRaw !== undefined && leftRaw !== null && Number.isFinite(Number(leftRaw));
    const hasRight = rightRaw !== undefined && rightRaw !== null && Number.isFinite(Number(rightRaw));
    if (!hasLeft && !hasRight) {
        return { left: 50, right: 50 };
    }
    let left = hasLeft ? Number(leftRaw) : 100 - Number(rightRaw);
    let right = hasRight ? Number(rightRaw) : 100 - left;
    left = Math.max(0, Math.min(100, left));
    right = Math.max(0, Math.min(100, right));
    const total = left + right;
    if (total <= 0.001) {
        return { left: 50, right: 50 };
    }
    const normalizedLeft = Math.round((left / total) * 100);
    const clampedLeft = Math.max(0, Math.min(100, normalizedLeft));
    return { left: clampedLeft, right: 100 - clampedLeft };
}
/**
 * Determines dominance with a 4% deadband around 50% for stability.
 */
export function determineDominance(left, right) {
    const diff = left - right;
    if (Math.abs(diff) <= 4) {
        return 'balanced';
    }
    return diff > 0 ? 'left' : 'right';
}
/**
 * Determines visual pull state for a candle based on pressure, dominance, and match lifecycle.
 */
export function determineCandleState(pressure, isDominant, isFinished, hasWon, previousPressure) {
    if (isFinished) {
        if (Math.abs(pressure - 50) <= 5)
            return 'idle';
        return hasWon ? 'victory' : 'defeat';
    }
    // Detecting quick momentum shift / recovery
    if (previousPressure !== undefined && isDominant && previousPressure < 50 && pressure >= 52) {
        return 'recover';
    }
    if (isDominant) {
        if (pressure >= 72)
            return 'pull-heavy';
        if (pressure >= 58)
            return 'pull-medium';
        return 'pull-light';
    }
    else {
        // Submissive / defending side
        if (pressure <= 28)
            return 'exhausted';
        if (pressure <= 42)
            return 'resist';
        return 'idle';
    }
}
/**
 * Formats token symbol cleanly (extracts base symbol before '/' or strips trailing USDT).
 */
export function formatDisplaySymbol(symbol) {
    if (!symbol)
        return '--';
    const trimmed = symbol.trim().toUpperCase();
    if (!trimmed)
        return '--';
    const base = trimmed.includes('/')
        ? trimmed.slice(0, trimmed.indexOf('/')).trim()
        : trimmed.replace(/USDT$/i, '').trim();
    return base || '--';
}
/** Formats the official winner without coupling the HUD to placeholder teams. */
export function formatWinnerLabel(template, symbol, finishedFallback = DEFAULT_LABELS.finished) {
    const winner = formatDisplaySymbol(symbol);
    if (!winner || winner === '--') {
        return finishedFallback || DEFAULT_LABELS.finished;
    }
    const pattern = template?.includes('{symbol}') ? template : DEFAULT_LABELS.winner;
    return pattern.split('{symbol}').join(winner);
}
/** Resolves the center HUD plaque status text and color without altering visual rules. */
export function resolveHudStatus(dominance, leftSymbol, rightSymbol, isFinished, officialResult, labels = DEFAULT_LABELS) {
    if (isFinished) {
        const finishedFallback = labels.finished || DEFAULT_LABELS.finished;
        const text = officialResult === 'left'
            ? formatWinnerLabel(labels.winner, leftSymbol, finishedFallback)
            : officialResult === 'right'
                ? formatWinnerLabel(labels.winner, rightSymbol, finishedFallback)
                : officialResult === 'draw' ? (labels.draw || DEFAULT_LABELS.draw)
                    : officialResult === 'pending' ? (labels.resultPending || DEFAULT_LABELS.resultPending)
                        : officialResult === 'cancelled' ? (labels.cancelled || DEFAULT_LABELS.cancelled)
                            : finishedFallback;
        const color = officialResult === 'left' ? ARENA_COLORS.leftHex
            : officialResult === 'right' ? ARENA_COLORS.rightHex : '#ffffff';
        return { text, color };
    }
    if (dominance === 'left') {
        return { text: labels.leftDominance || DEFAULT_LABELS.leftDominance, color: ARENA_COLORS.leftHex };
    }
    if (dominance === 'right') {
        return { text: labels.rightDominance || DEFAULT_LABELS.rightDominance, color: ARENA_COLORS.rightHex };
    }
    return { text: labels.balanced || DEFAULT_LABELS.balanced, color: '#ffffff' };
}
/**
 * A completed backend match remains visually live while its historical replay is
 * before the final playhead. Live/no-history scenes keep their existing lifecycle.
 */
export function shouldRevealResult(officiallyFinished, hasReplayHistory, playheadSeconds, durationSeconds) {
    if (!officiallyFinished)
        return false;
    if (!hasReplayHistory)
        return true;
    return playheadSeconds >= durationSeconds;
}
/**
 * Reads the left pressure at an arbitrary point in the replay.
 *
 * Sampling is stateless: seeking or resuming recomputes the value from the timeline
 * instead of accumulating events, so a jump in time can never duplicate or skip state.
 */
export function sampleHistory(history, seconds) {
    if (!history || history.length === 0) {
        return null;
    }
    if (history.length === 1) {
        return clampPercent(history[0].l);
    }
    const t = Number.isFinite(seconds) ? seconds : 0;
    if (t <= history[0].t) {
        return clampPercent(history[0].l);
    }
    const last = history[history.length - 1];
    if (t >= last.t) {
        return clampPercent(last.l);
    }
    // History is expected to be sorted by time; binary search keeps sampling cheap
    // even for dense reconstructions.
    let low = 0;
    let high = history.length - 1;
    while (high - low > 1) {
        const mid = (low + high) >> 1;
        if (history[mid].t <= t) {
            low = mid;
        }
        else {
            high = mid;
        }
    }
    const a = history[low];
    const b = history[high];
    const span = b.t - a.t;
    const mix = span > 0.0001 ? (t - a.t) / span : 0;
    return clampPercent(a.l + (b.l - a.l) * mix);
}
/**
 * Replay length in seconds. Falls back to the last sample so a short timeline still
 * plays back at a readable pace.
 */
export function resolveHistoryDuration(history, requested) {
    const last = history && history.length > 0 ? history[history.length - 1].t : 0;
    const candidate = Number.isFinite(requested) && requested > 0 ? requested : last;
    return Math.max(candidate, 1);
}
export function hasValidReplayHistory(history) {
    if (!Array.isArray(history) || history.length < 2) {
        return false;
    }
    const last = history[history.length - 1];
    return Number.isFinite(last?.t) && last.t > 0;
}
export function resolveEngineMode(options) {
    if (options.mode === 'live') {
        return 'live';
    }
    if (options.mode === 'replay') {
        return options.isFinished && hasValidReplayHistory(options.history) ? 'replay' : 'live';
    }
    if (options.isLive || !options.isFinished) {
        return 'live';
    }
    return hasValidReplayHistory(options.history) ? 'replay' : 'live';
}
export function clampPercent(value) {
    const numeric = Number(value);
    if (!Number.isFinite(numeric)) {
        return 50;
    }
    return Math.max(0, Math.min(100, numeric));
}
