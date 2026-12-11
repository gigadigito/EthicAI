import test from 'node:test';
import assert from 'node:assert/strict';
import {
    normalizePressure,
    determineDominance,
    determineCandleState,
    formatDisplaySymbol,
    sampleHistory,
    resolveHistoryDuration,
    resolveCapturePlayhead,
    clampCaptureSpeed,
    CAPTURE_MIN_SPEED,
    CAPTURE_MAX_SPEED,
    clampPercent,
    formatWinnerLabel,
    resolveHudStatus,
    shouldRevealResult,
    hasValidReplayHistory,
    resolveEngineMode,
    formatMatchDuration,
    formatUtcDateTime,
    resolveTopHudState,
    computeStageResolution,
    LOGICAL_STAGE_WIDTH,
    LOGICAL_STAGE_HEIGHT
} from '../../dist/arena-pressure/model.js';

test('normalizePressure handles balanced defaults when empty or null', () => {
    assert.deepEqual(normalizePressure(null, null), { left: 50, right: 50 });
    assert.deepEqual(normalizePressure(undefined, undefined), { left: 50, right: 50 });
    assert.deepEqual(normalizePressure(NaN, NaN), { left: 50, right: 50 });
});

test('normalizePressure normalizes arbitrary pairs to sum to exactly 100%', () => {
    assert.deepEqual(normalizePressure(58, 42), { left: 58, right: 42 });
    assert.deepEqual(normalizePressure(70, 30), { left: 70, right: 30 });
    assert.deepEqual(normalizePressure(100, 0), { left: 100, right: 0 });
    assert.deepEqual(normalizePressure(0, 100), { left: 0, right: 100 });
});

test('normalizePressure computes counterpart when only one side is given', () => {
    assert.deepEqual(normalizePressure(65, null), { left: 65, right: 35 });
    assert.deepEqual(normalizePressure(null, 40), { left: 60, right: 40 });
});

test('determineDominance applies deadband correctly', () => {
    assert.equal(determineDominance(50, 50), 'balanced');
    assert.equal(determineDominance(52, 48), 'balanced'); // diff is 4 -> balanced
    assert.equal(determineDominance(48, 52), 'balanced');
    assert.equal(determineDominance(53, 47), 'left');     // diff is 6 -> left
    assert.equal(determineDominance(45, 55), 'right');    // diff is 10 -> right
    assert.equal(determineDominance(80, 20), 'left');
});

test('determineCandleState assigns appropriate pull and resistance states', () => {
    // Live: Balanced
    assert.equal(determineCandleState(50, false, false, false), 'idle');
    assert.equal(determineCandleState(50, true, false, false), 'pull-light');

    // Live: Moderate dominance
    assert.equal(determineCandleState(60, true, false, false), 'pull-medium');
    assert.equal(determineCandleState(40, false, false, false), 'resist');

    // Live: Heavy dominance
    assert.equal(determineCandleState(75, true, false, false), 'pull-heavy');
    assert.equal(determineCandleState(25, false, false, false), 'exhausted');

    // Live: Quick recovery from disadvantage
    assert.equal(determineCandleState(55, true, false, false, 45), 'recover');

    // Finished match
    assert.equal(determineCandleState(65, true, true, true), 'victory');
    assert.equal(determineCandleState(35, false, true, false), 'defeat');
    assert.equal(determineCandleState(50, false, true, false), 'idle');
});

test('formatDisplaySymbol formats and strips USDT or quote suffix', () => {
    assert.equal(formatDisplaySymbol('LSK/USDT'), 'LSK');
    assert.equal(formatDisplaySymbol('PAXG/USDT'), 'PAXG');
    assert.equal(formatDisplaySymbol('ANTB/USDT'), 'ANTB');
    assert.equal(formatDisplaySymbol('PAXG / USDT'), 'PAXG');
    assert.equal(formatDisplaySymbol('ANTBUSDT'), 'ANTB');
    assert.equal(formatDisplaySymbol('BMTUSDT'), 'BMT');
    assert.equal(formatDisplaySymbol('SOL'), 'SOL');
    assert.equal(formatDisplaySymbol('   '), '--');
    assert.equal(formatDisplaySymbol('--'), '--');
    assert.equal(formatDisplaySymbol(''), '--');
    assert.equal(formatDisplaySymbol(null), '--');
});

test('winner label uses the actual official-side symbol', () => {
    assert.equal(formatWinnerLabel('{symbol} WIN', 'ANTB/USDT'), 'ANTB WIN');
    assert.equal(formatWinnerLabel('{symbol} WIN', 'PAXG/USDT'), 'PAXG WIN');
    assert.equal(formatWinnerLabel('{symbol} WIN', 'LISTAUSDT'), 'LISTA WIN');
    assert.equal(formatWinnerLabel('GANA {symbol}', 'PROM/USDT'), 'GANA PROM');
    assert.equal(formatWinnerLabel(undefined, 'PAXGUSDT'), 'PAXG WIN');
    assert.equal(formatWinnerLabel('OIL WINS', 'ANTB/USDT'), 'ANTB WIN');
    assert.equal(formatWinnerLabel('{symbol} WIN', ''), 'FINISHED');
    assert.equal(formatWinnerLabel('{symbol} WIN', '--'), 'FINISHED');
});

test('resolveHudStatus renders dynamic competitor win, dominance, and draw states', () => {
    // Match 46156: PAXG/USDT (left) vs ANTB/USDT (right)
    assert.deepEqual(
        resolveHudStatus('right', 'PAXG/USDT', 'ANTB/USDT', true, 'right'),
        { text: 'ANTB WIN', color: '#18d8d2' }
    );
    assert.deepEqual(
        resolveHudStatus('left', 'PAXG/USDT', 'ANTB/USDT', true, 'left'),
        { text: 'PAXG WIN', color: '#ff9100' }
    );
    assert.deepEqual(
        resolveHudStatus('balanced', 'PAXG/USDT', 'ANTB/USDT', true, 'draw'),
        { text: 'DRAW', color: '#ffffff' }
    );
    assert.deepEqual(
        resolveHudStatus('right', 'PAXG/USDT', 'ANTB/USDT', true, 'pending'),
        { text: 'RESULT PENDING', color: '#ffffff' }
    );
    assert.deepEqual(
        resolveHudStatus('right', 'PAXG/USDT', 'ANTB/USDT', true, 'cancelled'),
        { text: 'CANCELLED', color: '#ffffff' }
    );
    assert.deepEqual(
        resolveHudStatus('right', 'PAXG/USDT', 'ANTB/USDT', true, null),
        { text: 'FINISHED', color: '#ffffff' }
    );

    // Live / in-progress historical replay never anticipates winner
    assert.deepEqual(
        resolveHudStatus('right', 'PAXG/USDT', 'ANTB/USDT', false, 'right'),
        { text: 'RIGHT DOMINANCE', color: '#18d8d2' }
    );
    assert.deepEqual(
        resolveHudStatus('left', 'PAXG/USDT', 'ANTB/USDT', false, 'right'),
        { text: 'LEFT DOMINANCE', color: '#ff9100' }
    );
    assert.deepEqual(
        resolveHudStatus('balanced', 'PAXG/USDT', 'ANTB/USDT', false, 'right'),
        { text: 'BALANCED', color: '#ffffff' }
    );

    // Different crypto pairs
    assert.deepEqual(
        resolveHudStatus('left', 'BTC/USDT', 'ETH/USDT', true, 'left'),
        { text: 'BTC WIN', color: '#ff9100' }
    );
    assert.deepEqual(
        resolveHudStatus('right', 'SOLUSDT', 'XRPUSDT', true, 'right'),
        { text: 'XRP WIN', color: '#18d8d2' }
    );
    assert.deepEqual(
        resolveHudStatus('right', '1000PEPE/USDT', 'WIF/USDT', true, 'right'),
        { text: 'WIF WIN', color: '#18d8d2' }
    );
});

test('completed historical matches reveal their result only at replay completion', () => {
    assert.equal(shouldRevealResult(true, true, 0, 120), false);
    for (const seconds of [10, 20, 30, 60, 90, 110, 119.999]) {
        assert.equal(shouldRevealResult(true, true, seconds, 120), false);
    }
    assert.equal(shouldRevealResult(true, true, 120, 120), true);
    assert.equal(shouldRevealResult(true, false, 0, 120), true);
    assert.equal(shouldRevealResult(false, true, 120, 120), false);
});

const history = [
    { t: 0, l: 50 },
    { t: 10, l: 58 },
    { t: 20, l: 42 },
    { t: 30, l: 55 }
];

test('sampleHistory is stateless and interpolates between real samples', () => {
    assert.equal(sampleHistory(history, 0), 50);
    assert.equal(sampleHistory(history, 10), 58);
    assert.equal(sampleHistory(history, 5), 54);
    assert.equal(sampleHistory(history, 15), 50);

    // Repeated and out of order reads must be identical: seeking cannot duplicate events.
    assert.equal(sampleHistory(history, 15), sampleHistory(history, 15));
    assert.equal(sampleHistory(history, 20), 42);
    assert.equal(sampleHistory(history, 15), 50);
});

test('sampleHistory clamps outside the timeline and tolerates empty input', () => {
    assert.equal(sampleHistory(history, -5), 50);
    assert.equal(sampleHistory(history, 999), 55);
    assert.equal(sampleHistory(undefined, 5), null);
    assert.equal(sampleHistory([], 5), null);
    assert.equal(sampleHistory([{ t: 4, l: 61 }], 99), 61);
});

test('sampleHistory keeps every reconstructed sample inside 0..100', () => {
    for (const point of history) {
        const value = sampleHistory(history, point.t);
        assert.ok(value >= 0 && value <= 100);
    }
});

test('resolveHistoryDuration prefers the explicit duration and never returns zero', () => {
    assert.equal(resolveHistoryDuration(history, 45), 45);
    assert.equal(resolveHistoryDuration(history, undefined), 30);
    assert.equal(resolveHistoryDuration([], undefined), 1);
    assert.equal(resolveHistoryDuration(history, 0), 30);
});

test('capture playhead advances at 4x from monotonic elapsed time', () => {
    assert.equal(resolveCapturePlayhead(0, 1_000, 11_000, 4, 100), 40);
    assert.equal(resolveCapturePlayhead(5, 1_000, 3_500, 4, 100), 15);
});

test('capture playhead is independent of delayed and irregular render frames', () => {
    const frames = [1_016, 1_081, 1_497, 3_003, 8_777, 11_000];
    const positions = frames.map(now => resolveCapturePlayhead(0, 1_000, now, 4, 100));
    assert.equal(positions.at(-1), 40);
    assert.deepEqual(positions, [0.064, 0.324, 1.988, 8.012, 31.108, 40]);
});

test('capture playhead clamps at the historical ending', () => {
    assert.equal(resolveCapturePlayhead(0, 1_000, 11_000, 4, 27.5), 27.5);
    assert.equal(resolveCapturePlayhead(12, 1_000, 11_000, 4, 30), 30);
});

test('clampPercent rejects non finite input and bounds the range', () => {
    assert.equal(clampPercent(Number.NaN), 50);
    assert.equal(clampPercent(-20), 0);
    assert.equal(clampPercent(140), 100);
    assert.equal(clampPercent(57.4), 57.4);
});

test('clampCaptureSpeed validates and bounds dynamic capture speeds', () => {
    assert.equal(clampCaptureSpeed(0), null);
    assert.equal(clampCaptureSpeed(-4), null);
    assert.equal(clampCaptureSpeed(Number.NaN), null);
    assert.equal(clampCaptureSpeed(Number.POSITIVE_INFINITY), null);
    assert.equal(clampCaptureSpeed(0.02), CAPTURE_MIN_SPEED);
    assert.equal(clampCaptureSpeed(45.1051), 45.1051);
    assert.equal(clampCaptureSpeed(25000), CAPTURE_MAX_SPEED);
});

test('capture playhead supports non-zero segment offsets and dynamic speeds across contiguous segments', () => {
    const historicalDuration = 5412.612;
    const speed = historicalDuration / 120; // 45.1051x
    const seg1Start = 0;
    const seg1End = resolveCapturePlayhead(seg1Start, 1_000, 11_000, speed, historicalDuration);
    assert.ok(Math.abs(seg1End - 451.051) < 1e-6);

    const seg2Start = 451.051;
    const seg2End = resolveCapturePlayhead(seg2Start, 2_000, 12_000, speed, historicalDuration);
    assert.ok(Math.abs(seg2End - 902.102) < 1e-6);

    const seg12Start = 4961.561;
    const seg12End = resolveCapturePlayhead(seg12Start, 3_000, 13_500, speed, historicalDuration);
    assert.equal(seg12End, historicalDuration);

    // Slow dynamic speed (0.5x) and high dynamic speed (120x)
    assert.equal(resolveCapturePlayhead(10, 1_000, 11_000, 0.5, 100), 15);
    assert.equal(resolveCapturePlayhead(100, 1_000, 6_000, 120, 1000), 700);
});

test('hasValidReplayHistory requires at least two points with a positive span', () => {
    assert.equal(hasValidReplayHistory(undefined), false);
    assert.equal(hasValidReplayHistory([]), false);
    assert.equal(hasValidReplayHistory([{ t: 0, l: 55 }]), false);
    assert.equal(hasValidReplayHistory([{ t: 0, l: 50 }, { t: 0, l: 60 }]), false);
    assert.equal(hasValidReplayHistory([{ t: 0, l: 50 }, { t: 10, l: 60 }]), true);
});

test('resolveEngineMode strictly separates Ongoing/Pending/Cancelled from finished Replay', () => {
    const validHistory = [{ t: 0, l: 42 }, { t: 120, l: 68 }];

    // Ongoing match stays live even if history points were passed.
    assert.equal(resolveEngineMode({ isLive: true, isFinished: false, history: validHistory }), 'live');
    assert.equal(resolveEngineMode({ mode: 'replay', isLive: true, isFinished: false, history: validHistory }), 'live');
    assert.equal(resolveEngineMode({ mode: 'live', isLive: false, isFinished: true, history: validHistory }), 'live');

    // Pending / processing match stays live.
    assert.equal(resolveEngineMode({ isLive: false, isFinished: false, history: validHistory }), 'live');

    // Finished match without valid history stays live (final state without replay timeline).
    assert.equal(resolveEngineMode({ isLive: false, isFinished: true, history: [{ t: 0, l: 68 }] }), 'live');
    assert.equal(resolveEngineMode({ isLive: false, isFinished: true, history: [] }), 'live');

    // Finished match with valid history enters replay.
    assert.equal(resolveEngineMode({ isLive: false, isFinished: true, history: validHistory }), 'replay');
    assert.equal(resolveEngineMode({ mode: 'replay', isLive: false, isFinished: true, history: validHistory }), 'replay');
});

test('formatMatchDuration formats standard, >90m, and early finishes as HH:MM:SS', () => {
    assert.equal(formatMatchDuration(0), '00:00:00');
    assert.equal(formatMatchDuration(5078), '01:24:38');
    assert.equal(formatMatchDuration(5400), '01:30:00');
    assert.equal(formatMatchDuration(5426), '01:30:26');
    assert.equal(formatMatchDuration(9005), '02:30:05');
    assert.equal(formatMatchDuration(-12), '00:00:00');
});

test('formatUtcDateTime formats strictly in UTC across PT, EN, and ZH', () => {
    const utcMs = Date.UTC(2026, 11, 9, 23, 42, 3);
    assert.equal(formatUtcDateTime(utcMs, 'pt-BR', false, 'UTC'), '09/12/2026 · 23:42 UTC');
    assert.equal(formatUtcDateTime(utcMs, 'pt-BR', true, 'UTC'), '09/12/2026 23:42:03 UTC');
    assert.equal(formatUtcDateTime(utcMs, 'en-US', true, 'UTC'), '2026-12-09 23:42:03 UTC');
    assert.equal(formatUtcDateTime(utcMs, 'zh-CN', true, 'UTC'), '2026/12/09 23:42:03 UTC');
});

test('resolveTopHudState reflects live progress, replay seek without anticipating winner, and official end', () => {
    const startMs = Date.UTC(2026, 11, 9, 22, 11, 37);
    const scheduledEndMs = startMs + 5400 * 1000; // 90m
    const endMs = startMs + 5426 * 1000;          // 01:30:26 -> 23:42:03 UTC
    const timeline = {
        matchStartUtcMs: startMs,
        scheduledEndUtcMs: scheduledEndMs,
        matchEndUtcMs: endMs,
        serverNowUtcMs: startMs + 5078 * 1000,
        matchSpanSeconds: 5426,
        lifecycleState: 'live'
    };
    const ptLabels = {
        inProgress: 'EM ANDAMENTO',
        winnerBanner: '{symbol} VENCEU!',
        draw: 'EMPATE',
        cancelled: 'CANCELADA',
        utcLabel: 'UTC'
    };

    // Live match at 01:24:38
    const liveState = resolveTopHudState({
        mode: 'live',
        visualFinished: false,
        officialResult: null,
        leftSymbol: 'NIL/USDT',
        rightSymbol: 'CRCLB/USDT',
        playheadSeconds: 0,
        historyDurationSeconds: 0,
        liveNowUtcMs: startMs + 5078 * 1000,
        timeline,
        culture: 'pt-BR',
        labels: ptLabels
    });
    assert.equal(liveState.primaryText, '01:24:38 / 01:30:00');
    assert.equal(liveState.secondaryText, '09/12/2026 · 23:36 UTC');
    assert.equal(liveState.tertiaryText, 'LIVE');
    assert.equal(liveState.isFinished, false);

    // Replay at 50% must not anticipate CRCLB winner
    const midReplay = resolveTopHudState({
        mode: 'replay',
        visualFinished: false,
        officialResult: 'right',
        leftSymbol: 'NIL/USDT',
        rightSymbol: 'CRCLB/USDT',
        playheadSeconds: 60,
        historyDurationSeconds: 120,
        timeline: { ...timeline, lifecycleState: 'finished' },
        culture: 'pt-BR',
        labels: ptLabels
    });
    assert.equal(midReplay.primaryText, '00:45:13 / 01:30:00');
    assert.equal(midReplay.secondaryText, '09/12/2026 · 22:56 UTC');
    assert.equal(midReplay.tertiaryText, 'EM ANDAMENTO');
    assert.equal(midReplay.isFinished, false);

    // Replay / finished at end reveals CRCLB VENCEU!, effective duration, and official UTC end
    const finishedState = resolveTopHudState({
        mode: 'replay',
        visualFinished: true,
        officialResult: 'right',
        leftSymbol: 'NIL/USDT',
        rightSymbol: 'CRCLB/USDT',
        playheadSeconds: 120,
        historyDurationSeconds: 120,
        timeline: { ...timeline, lifecycleState: 'finished' },
        culture: 'pt-BR',
        labels: ptLabels
    });
    assert.equal(finishedState.primaryText, 'CRCLB VENCEU!');
    assert.equal(finishedState.secondaryText, '01:30:26');
    assert.equal(finishedState.tertiaryText, `FINISHED · 09/12/2026 23:42:03 UTC`);
    assert.equal(finishedState.isFinished, true);
    assert.equal(finishedState.accentSide, 'right');

    // Draw / cancelled do not invent a winner
    const drawState = resolveTopHudState({
        mode: 'replay',
        visualFinished: true,
        officialResult: 'draw',
        leftSymbol: 'NIL/USDT',
        rightSymbol: 'CRCLB/USDT',
        playheadSeconds: 120,
        historyDurationSeconds: 120,
        timeline,
        culture: 'pt-BR',
        labels: ptLabels
    });
    assert.equal(drawState.primaryText, 'EMPATE');
    assert.equal(drawState.accentSide, 'neutral');
});

test('computeStageResolution keeps 960x540 in videoCapture and scales cleanly to native 1080p/2.5K with 16:9 aspect', () => {
    // Video capture must remain strictly untouched at 960x540 (zoom 1, wheelScale 0.5) regardless of viewport or DPR
    const capture = computeStageResolution(1920, 1080, 2, true);
    assert.deepEqual(capture, {
        width: LOGICAL_STAGE_WIDTH,
        height: LOGICAL_STAGE_HEIGHT,
        zoom: 1,
        textResolution: 1,
        wheelCanvasScale: 0.5
    });

    // Small card (e.g. 640x360 @ 1x DPR) never drops below 960x540 internal resolution
    const normal1x = computeStageResolution(640, 360, 1, false);
    assert.equal(normal1x.width, 960);
    assert.equal(normal1x.height, 540);
    assert.equal(normal1x.zoom, 1);
    assert.equal(normal1x.wheelCanvasScale, 0.65);

    // Expanded / Fullscreen on 1920x1080 @ 1x DPR -> exact 1920x1080 backbuffer (2.0x zoom, full 1.0 wheel scale)
    const fullHd = computeStageResolution(1920, 1080, 1, false);
    assert.equal(fullHd.width, 1920);
    assert.equal(fullHd.height, 1080);
    assert.equal(fullHd.zoom, 2);
    assert.equal(fullHd.textResolution, 2);
    assert.equal(fullHd.wheelCanvasScale, 1.0);

    // 4K or Retina fullscreen clamps cleanly at MAX_RENDER_SCALE (2400x1350, exact 16:9)
    const retina = computeStageResolution(1920, 1080, 2, false);
    assert.equal(retina.width, 2400);
    assert.equal(retina.height, 1350);
    assert.equal(retina.width / retina.height, 16 / 9);
    assert.equal(retina.zoom, 2.5);
    assert.equal(retina.textResolution, 3);
    assert.equal(retina.wheelCanvasScale, 1.0);

    // Non-16:9 container (e.g. portrait mobile 390x844 @ 2x DPR) constrains by fitted 16:9 width
    const mobilePortrait = computeStageResolution(390, 844, 2, false);
    assert.equal(mobilePortrait.width, 960);
    assert.equal(mobilePortrait.height, 540);
    assert.equal(mobilePortrait.width / mobilePortrait.height, 16 / 9);
});

test('waiting HUD counts down from the timeline and never reads the wall clock', () => {
    const matchStartUtcMs = Date.UTC(2026, 11, 9, 10);
    const state = resolveTopHudState({
        mode: 'live',
        visualFinished: false,
        officialResult: null,
        leftSymbol: 'NIL',
        rightSymbol: 'CRCLB',
        playheadSeconds: 0,
        historyDurationSeconds: 0,
        timeline: {
            lifecycleState: 'pending',
            matchStartUtcMs,
            serverNowUtcMs: matchStartUtcMs - 59100
        }
    });
    assert.equal(state.primaryText, '−00:01:00');
    assert.equal(state.secondaryText, '2026-12-09 · 09:59 UTC');
    assert.equal(state.tertiaryText, 'WAITING');
});
