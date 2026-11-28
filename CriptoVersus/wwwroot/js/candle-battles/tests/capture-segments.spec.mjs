import { expect, test } from '@playwright/test';

const benchmarkPosition = process.env.CANDLE_BATTLE_BENCHMARK_POSITION;
const positions = benchmarkPosition == null
  ? Array.from({ length: 13 }, (_, index) => index * 10)
  : [Number(benchmarkPosition)];

async function mountFinishedCapture(page) {
  await page.goto('/js/candle-battles/tests/shell.html?autoplay=0');
  await page.waitForFunction(() => window.engine && window.ready);
  await page.evaluate(async () => {
    window.engine.dispose();
    const host = document.querySelector('#arena');
    host.replaceChildren();
    const { create } = await import('/js/dist/candle-battles/game.js');
    const { demoRound, MATCH_DURATION } = await import('/js/dist/candle-battles/model.js');
    const rounds = Array.from({ length: 18 }, (_, index) => {
      const round = demoRound(index);
      return { ...round, matchId: 46908, id: `46908:5m:${round.left.openTime}` };
    });
    const score = rounds.reduce((value, round) => {
      if (round.winner === 'left') value.left++;
      if (round.winner === 'right') value.right++;
      return value;
    }, { left: 0, right: 0 });
    const start = rounds[0].left.openTime;
    window.engine = await create(host, {
      mode: 'live', culture: 'en-US', reducedMotion: true, videoCapture: true, autoplay: false,
      labels: { forming: 'FORMING', waiting: 'WAITING', finished: 'FINISHED', draw: 'DRAW' }
    });
    window.engine.receive({
      matchId: 46908, leftSymbol: 'SOXLBUSDT', rightSymbol: 'LTCUSDT', left: null, right: null,
      rounds, status: 'finished', finished: true, matchStartTime: start,
      matchEndTime: start + MATCH_DURATION, expectedRounds: 18, scoreLeft: score.left, scoreRight: score.right
    }, true);
    window.expectedCaptureScore = score;
  });
}

const stateProjection = state => ({
  timelinePositionSeconds: state.timelinePositionSeconds,
  historicalPositionSeconds: state.historicalPositionSeconds,
  completedRounds: state.completedRounds,
  renderedScore: state.renderedScore,
  terminal: state.completed,
});

test('real GameEngine rebuilds every ten-second segment from paused/backgrounded state', async ({ page }) => {
  test.setTimeout(480_000);
  await mountFinishedCapture(page);

  const result = await page.evaluate(async requestedPositions => {
    const engine = window.engine;
    const settings = start => ({ videoStartSeconds: start, videoEndSeconds: Math.min(120, start + 10) });

    const continuous = [];
    if (requestedPositions.length > 1) {
      engine.prepareVideoCaptureSegment(settings(0));
      engine.capturePreparing = true;
      try {
        for (const position of requestedPositions) {
          while (engine.captureVideoElapsed < position * 1000)
            engine.simulate(Math.min(100, position * 1000 - engine.captureVideoElapsed), false);
          continuous.push({ position, state: engine.captureState() });
        }
      } finally {
        engine.capturePreparing = false;
      }
    }

    const segmented = [];
    for (const position of requestedPositions) {
      engine.paused = true;
      engine.backgrounded = position === 20 || position === 70;
      const prepared = engine.prepareVideoCaptureSegment(settings(position));
      const clockBefore = engine.captureClock.position();
      await new Promise(resolve => setTimeout(resolve, 15));
      const clockAfter = engine.captureClock.position();
      segmented.push({ position, prepared, inspect: engine.inspect(), clockBefore, clockAfter,
        paused: engine.paused, capturePrepared: engine.capturePrepared, capturePreparing: engine.capturePreparing });
      engine.backgrounded = false;
    }
    return { continuous, segmented, expectedScore: window.expectedCaptureScore };
  }, positions);

  expect(result.segmented).toHaveLength(positions.length);
  for (let index = 0; index < positions.length; index++) {
    const expectedHistory = Math.min(5400, positions[index] * 54);
    const segmented = result.segmented[index];
    expect(segmented.prepared.prepared).toBe(true);
    expect(segmented.prepared.timelinePositionSeconds).toBe(positions[index]);
    expect(segmented.prepared.historicalPositionSeconds).toBe(expectedHistory);
    expect(segmented.clockAfter).toBe(segmented.clockBefore);
    expect(segmented.paused).toBe(true);
    expect(segmented.capturePrepared).toBe(true);
    expect(segmented.capturePreparing).toBe(false);
    if (result.continuous[index])
      expect(stateProjection(segmented.prepared)).toEqual(stateProjection(result.continuous[index].state));
  }
  const final = result.segmented.at(-1).prepared;
  if (positions.at(-1) === 120) {
    expect(final.completedRounds).toBe(18);
    expect(final.completed).toBe(true);
    expect(final.renderedScore).toEqual(result.expectedScore);
    expect(final.finalScore).toEqual(result.expectedScore);
    expect(final.scoreMatchesOfficial).toBe(true);
  }
  console.log('CAPTURE_PREPARATION_BENCHMARK='+JSON.stringify(result.segmented.map(item => ({
    positionSeconds:item.position, preparationMs:item.prepared.preparationMs,
    substeps:item.prepared.preparationSubsteps, completedRounds:item.prepared.completedRounds,
    historicalPositionSeconds:item.prepared.historicalPositionSeconds,
    renderedScore:item.prepared.renderedScore, combatPhase:item.prepared.combatPhase,
    finalePhase:item.prepared.finalePhase, valid:true
  }))));
});

test('a stalled preparation fails immediately with diagnostics and rolls back frozen', async ({ page }) => {
  await mountFinishedCapture(page);
  const result = await page.evaluate(() => {
    const engine = window.engine;
    const original = engine.simulate;
    engine.simulate = () => {};
    let message = '';
    try { engine.prepareVideoCaptureSegment({ videoStartSeconds: 10, videoEndSeconds: 20 }); }
    catch (error) { message = String(error?.message ?? error); }
    engine.simulate = original;
    return { message, prepared: engine.capturePrepared, preparing: engine.capturePreparing,
      paused: engine.paused, position: engine.captureVideoElapsed, state: engine.captureState() };
  });
  expect(result.message).toContain('segment_preparation_no_progress:');
  for (const field of ['previousPositionMs','currentPositionMs','requestedPositionMs','paused','backgrounded','started','disposed','capturePreparing','captureSegmentEndMs'])
    expect(result.message).toContain(`"${field}"`);
  expect(result).toMatchObject({ prepared: false, preparing: false, paused: true, position: 0 });
  expect(result.state.completedRounds).toBe(0);
});

test('continuous deterministic playback reaches the same segment checkpoints', async ({ page }) => {
  await mountFinishedCapture(page);
  const checkpoints = await page.evaluate(requestedPositions => {
    const engine = window.engine;
    engine.prepareVideoCaptureSegment({ videoStartSeconds: 0, videoEndSeconds: 120 });
    const result = [];
    engine.capturePreparing = true;
    try {
      for (const position of requestedPositions) {
        while (engine.captureVideoElapsed < position * 1000)
          engine.simulate(Math.min(100, position * 1000 - engine.captureVideoElapsed), false);
        const state = engine.captureState();
        result.push({ position, completedRounds: state.completedRounds, historicalPositionSeconds: state.historicalPositionSeconds,
          renderedScore: state.renderedScore, combatPhase: state.combatPhase, finalePhase: state.finalePhase });
      }
    } finally { engine.capturePreparing = false; }
    return result;
  }, Array.from({ length: 13 }, (_, index) => index * 10));
  expect(checkpoints.map(value => value.completedRounds)).toEqual([0,1,3,5,7,9,10,12,14,16,18,18,18]);
  expect(checkpoints.map(value => value.historicalPositionSeconds)).toEqual([0,540,1080,1620,2160,2700,3240,3780,4320,4860,5400,5400,5400]);
  expect(checkpoints.map(value => value.renderedScore)).toEqual([
    {left:0,right:0},{left:1,right:0},{left:2,right:1},{left:4,right:1},{left:5,right:2},
    {left:5,right:3},{left:6,right:3},{left:7,right:4},{left:8,right:5},{left:9,right:6},
    {left:9,right:7},{left:9,right:7},{left:9,right:7}
  ]);
});
