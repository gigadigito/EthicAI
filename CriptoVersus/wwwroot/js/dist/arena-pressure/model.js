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
export const LOGICAL_STAGE_WIDTH = 960;
export const LOGICAL_STAGE_HEIGHT = 540;
export const MIN_RENDER_SCALE = 1;
export const MAX_RENDER_SCALE = 2.5;
/**
 * Computes the internal Phaser backbuffer size and camera zoom for a 16:9 stage
 * container while keeping all world coordinates in the 960x540 logical space.
 * In `videoCapture` mode, returns exact 1x (960x540) to preserve Browserless capture.
 */
export function computeStageResolution(stageCssWidth, stageCssHeight, devicePixelRatio = 1, videoCapture = false) {
    if (videoCapture) {
        return {
            width: LOGICAL_STAGE_WIDTH,
            height: LOGICAL_STAGE_HEIGHT,
            zoom: 1,
            textResolution: 1,
            wheelCanvasScale: 0.5
        };
    }
    const safeDpr = Number.isFinite(devicePixelRatio) && devicePixelRatio > 0
        ? Math.min(3, devicePixelRatio)
        : 1;
    const cssW = Number.isFinite(stageCssWidth) && stageCssWidth > 0
        ? stageCssWidth
        : LOGICAL_STAGE_WIDTH;
    const cssH = Number.isFinite(stageCssHeight) && stageCssHeight > 0
        ? stageCssHeight
        : LOGICAL_STAGE_HEIGHT;
    const effectiveCssW = Math.min(cssW, cssH * (LOGICAL_STAGE_WIDTH / LOGICAL_STAGE_HEIGHT));
    const physicalWidth = effectiveCssW * safeDpr;
    const rawZoom = physicalWidth / LOGICAL_STAGE_WIDTH;
    // Quantize zoom in 0.05 steps so subtle subpixel ResizeObserver jitter does not reallocate GPU buffers
    const quantizedZoom = Math.round(Math.max(MIN_RENDER_SCALE, Math.min(MAX_RENDER_SCALE, rawZoom)) * 20) / 20;
    // Even integer dimensions with exact 16:9 ratio (16k x 9k)
    const factor = Math.max(60, Math.round((LOGICAL_STAGE_WIDTH * quantizedZoom) / 16));
    const width = factor * 16;
    const height = factor * 9;
    const zoom = width / LOGICAL_STAGE_WIDTH;
    const textResolution = Math.max(2, Math.min(3, Math.ceil(zoom)));
    const wheelCanvasScale = zoom >= 1.35 ? 1.0 : 0.65;
    return {
        width,
        height,
        zoom,
        textResolution,
        wheelCanvasScale
    };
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
    leftPressure: 'LEFT PRESSURE',
    rightPressure: 'RIGHT PRESSURE',
    leftDominance: 'LEFT DOMINANCE',
    rightDominance: 'RIGHT DOMINANCE',
    balanced: 'BALANCED',
    live: 'LIVE',
    inProgress: 'IN PROGRESS',
    pending: 'WAITING',
    processing: 'PROCESSING RESULT',
    finished: 'FINISHED',
    winner: '{symbol} WIN',
    winnerBanner: '{symbol} WINS!',
    draw: 'DRAW',
    resultPending: 'RESULT PENDING',
    cancelled: 'CANCELLED',
    utcLabel: 'UTC',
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
function finiteOrNull(value) {
    if (value === null || value === undefined) {
        return null;
    }
    const numeric = Number(value);
    return Number.isFinite(numeric) ? numeric : null;
}
/**
 * Formats an elapsed or scheduled duration in seconds as HH:MM:SS.
 * Supports durations over 90 minutes and early completions deterministically.
 */
export function formatMatchDuration(seconds) {
    const total = Math.max(0, Math.floor(Number.isFinite(seconds) ? seconds : 0));
    const hours = Math.floor(total / 3600);
    const minutes = Math.floor((total % 3600) / 60);
    const secs = total % 60;
    return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}
/**
 * Formats a UTC epoch timestamp deterministically using UTC getters only,
 * independent of the viewer's local browser timezone.
 */
export function formatUtcDateTime(utcMs, culture = 'en-US', includeSeconds = false, utcLabel = 'UTC') {
    if (!Number.isFinite(utcMs)) {
        return '';
    }
    const d = new Date(utcMs);
    const yyyy = String(d.getUTCFullYear()).padStart(4, '0');
    const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
    const dd = String(d.getUTCDate()).padStart(2, '0');
    const hh = String(d.getUTCHours()).padStart(2, '0');
    const min = String(d.getUTCMinutes()).padStart(2, '0');
    const ss = String(d.getUTCSeconds()).padStart(2, '0');
    const lang = (culture || 'en').trim().toLowerCase().split(/[-_]/)[0];
    let datePart;
    if (lang === 'pt' || lang === 'es' || lang === 'fr' || lang === 'it' || lang === 'hi') {
        datePart = `${dd}/${mm}/${yyyy}`;
    }
    else if (lang === 'de') {
        datePart = `${dd}.${mm}.${yyyy}`;
    }
    else if (lang === 'zh' || lang === 'ja') {
        datePart = `${yyyy}/${mm}/${dd}`;
    }
    else {
        datePart = `${yyyy}-${mm}-${dd}`;
    }
    const timePart = includeSeconds ? `${hh}:${min}:${ss}` : `${hh}:${min}`;
    const sep = includeSeconds ? ' ' : ' · ';
    const suffix = (utcLabel || 'UTC').trim() || 'UTC';
    return `${datePart}${sep}${timePart} ${suffix}`;
}
/**
 * Resolves the top-center dynamic HUD state from the authoritative match timeline
 * and current playhead/live clock, without anticipating the winner during replay.
 */
export function resolveTopHudState(params) {
    const labels = { ...DEFAULT_LABELS, ...(params.labels ?? {}) };
    const timeline = params.timeline ?? null;
    const matchStartMs = finiteOrNull(timeline?.matchStartUtcMs);
    const scheduledEndMs = finiteOrNull(timeline?.scheduledEndUtcMs);
    const matchEndMs = finiteOrNull(timeline?.matchEndUtcMs);
    const matchSpan = finiteOrNull(timeline?.matchSpanSeconds);
    const utcLabel = labels.utcLabel || DEFAULT_LABELS.utcLabel;
    const scheduledDurationSeconds = matchStartMs !== null && scheduledEndMs !== null && scheduledEndMs >= matchStartMs
        ? (scheduledEndMs - matchStartMs) / 1000
        : null;
    const effectiveDurationSeconds = matchStartMs !== null && matchEndMs !== null && matchEndMs >= matchStartMs
        ? (matchEndMs - matchStartMs) / 1000
        : (matchSpan !== null && matchSpan >= 0
            ? matchSpan
            : (scheduledDurationSeconds !== null && scheduledDurationSeconds >= 0 ? scheduledDurationSeconds : 0));
    let elapsedSeconds = 0;
    let referenceUtcMs = null;
    if (params.mode === 'replay') {
        const dur = params.historyDurationSeconds > 0 ? params.historyDurationSeconds : 0;
        const progress = dur > 0 ? Math.max(0, Math.min(1, params.playheadSeconds / dur)) : 0;
        const replaySpan = matchSpan !== null && matchSpan > 0 ? matchSpan : effectiveDurationSeconds;
        elapsedSeconds = progress * replaySpan;
        referenceUtcMs = matchStartMs !== null ? matchStartMs + elapsedSeconds * 1000 : null;
    }
    else {
        referenceUtcMs = finiteOrNull(params.liveNowUtcMs) ?? finiteOrNull(timeline?.serverNowUtcMs);
        if (timeline?.lifecycleState === 'pending') {
            elapsedSeconds = 0;
        }
        else if (params.visualFinished) {
            elapsedSeconds = effectiveDurationSeconds;
        }
        else if (matchStartMs !== null && referenceUtcMs !== null) {
            elapsedSeconds = Math.max(0, (referenceUtcMs - matchStartMs) / 1000);
        }
    }
    if (params.visualFinished) {
        const finishedFallback = labels.finished || DEFAULT_LABELS.finished;
        let primaryText = finishedFallback;
        let primaryColor = '#f0f6fc';
        let accentSide = 'neutral';
        if (params.officialResult === 'left') {
            primaryText = formatWinnerLabel(labels.winnerBanner || labels.winner, params.leftSymbol, finishedFallback);
            primaryColor = ARENA_COLORS.leftHex;
            accentSide = 'left';
        }
        else if (params.officialResult === 'right') {
            primaryText = formatWinnerLabel(labels.winnerBanner || labels.winner, params.rightSymbol, finishedFallback);
            primaryColor = ARENA_COLORS.rightHex;
            accentSide = 'right';
        }
        else if (params.officialResult === 'draw') {
            primaryText = labels.draw || DEFAULT_LABELS.draw;
            primaryColor = '#f4c66b';
        }
        else if (params.officialResult === 'cancelled') {
            primaryText = labels.cancelled || DEFAULT_LABELS.cancelled;
            primaryColor = '#cbd5e1';
        }
        else if (params.officialResult === 'pending') {
            primaryText = labels.resultPending || DEFAULT_LABELS.resultPending;
            primaryColor = '#f4c66b';
        }
        const secondaryText = (matchStartMs !== null || effectiveDurationSeconds > 0)
            ? formatMatchDuration(effectiveDurationSeconds)
            : '';
        const tertiaryText = matchEndMs !== null
            ? `${labels[params.officialResult === 'cancelled' ? 'cancelled' : 'finished']} · ${formatUtcDateTime(matchEndMs, params.culture, true, utcLabel)}`
            : finishedFallback;
        return {
            primaryText,
            primaryColor,
            secondaryText,
            tertiaryText,
            tertiaryColor: '#a9bad0',
            isFinished: true,
            accentSide
        };
    }
    const countdownSeconds = params.mode === 'live' && timeline?.lifecycleState === 'pending'
        && matchStartMs !== null && referenceUtcMs !== null && matchStartMs > referenceUtcMs
        ? Math.ceil((matchStartMs - referenceUtcMs) / 1000)
        : null;
    const primaryText = countdownSeconds !== null
        ? `−${formatMatchDuration(countdownSeconds)}`
        : scheduledDurationSeconds !== null && scheduledDurationSeconds > 0
            ? `${formatMatchDuration(elapsedSeconds)} / ${formatMatchDuration(scheduledDurationSeconds)}`
            : formatMatchDuration(elapsedSeconds);
    const secondaryText = referenceUtcMs !== null
        ? formatUtcDateTime(referenceUtcMs, params.culture, false, utcLabel)
        : '';
    let tertiaryText = params.mode === 'replay' ? labels.inProgress : labels.live;
    let tertiaryColor = '#7cf7c5';
    if (params.mode !== 'replay') {
        if (timeline?.lifecycleState === 'pending') {
            tertiaryText = labels.pending || DEFAULT_LABELS.pending;
            tertiaryColor = '#a0aec0';
        }
        else if (timeline?.lifecycleState === 'processing') {
            tertiaryText = labels.processing || DEFAULT_LABELS.processing;
            tertiaryColor = '#f4c66b';
        }
    }
    return {
        primaryText,
        primaryColor: '#f0f6fc',
        secondaryText,
        tertiaryText,
        tertiaryColor,
        isFinished: false,
        accentSide: 'neutral'
    };
}
