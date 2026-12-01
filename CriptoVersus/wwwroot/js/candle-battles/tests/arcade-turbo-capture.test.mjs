import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import {
  buildArcadeTurboPlan,
  evaluateHistoricalCoverage,
  evaluateOfficialMatchConsistency,
  packArcadeTurboFrameBundle,
  unpackArcadeTurboFrameBundle,
} from '../../../../tools/candle-battles/arcade-turbo-planner.mjs';
import { arcadeTurboBrowserlessFunction } from '../../../../tools/candle-battles/arcade-turbo-browserless-function.mjs';
import { buildArcadeTurboCaption } from '../../../../tools/candle-battles/publication-utils.mjs';
import {
  evaluatePublicationGates,
  validateCollectorCompletion,
} from '../../../../tools/candle-battles/capture-candle-battle-arcade-turbo.mjs';

const healthyCoverage = (rounds = 18, synthetic = false) => ({
  available: true,
  unavailableReason: null,
  isSyntheticFixture: synthetic,
  totalBatches: 140,
  batchesWithQuotes: 140,
  legacyBatchesWithoutQuotes: 0,
  leftBatches: 70,
  rightBatches: 70,
  buyBatches: 140,
  sellBatches: 140,
  totalTakerBuyQuoteLeft: 1_850_000,
  totalTakerSellQuoteLeft: 950_000,
  totalTakerBuyQuoteRight: 1_250_000,
  totalTakerSellQuoteRight: 1_450_000,
  coveredRoundCount: rounds,
  expectedRoundCount: rounds,
  coverageRatio: 1,
  earlyCoveredRoundCount: Math.ceil(rounds / 3),
  middleCoveredRoundCount: Math.floor(rounds / 3),
  lateCoveredRoundCount: rounds - Math.ceil(rounds / 3) - Math.floor(rounds / 3),
  timelineSpanRatio: 0.96,
  bucketMs: 1000,
});

test('buildArcadeTurboPlan supports both 18-round and 17-round finished matches and rejects missing/synthetic Money Flow', () => {
  const plan18 = buildArcadeTurboPlan({
    matchId: 46908,
    culture: 'pt-BR',
    isFinished: true,
    historyPoints: 18,
    expectedRounds: 18,
    durationSeconds: 5400,
    moneyFlowCoverage: healthyCoverage(18, false),
  });
  assert.equal(plan18.videoFormat, 'arcade_turbo');
  assert.equal(plan18.culture, 'pt');
  assert.equal(plan18.segments.length, 12);
  assert.equal(plan18.expectedOutputFrames, 3600);
  assert.equal(plan18.expectedRounds, 18);

  const plan17 = buildArcadeTurboPlan({
    matchId: 47010,
    culture: 'en',
    isFinished: true,
    historyPoints: 17,
    expectedRounds: 17,
    durationSeconds: 5100,
    moneyFlowCoverage: healthyCoverage(17, false),
  });
  assert.equal(plan17.expectedRounds, 17);
  assert.equal(plan17.historyPoints, 17);
  assert.equal(plan17.segments.length, 12);
  assert.equal(plan17.expectedOutputFrames, 3600);

  assert.throws(
    () => buildArcadeTurboPlan({
      matchId: 46908,
      isFinished: true,
      historyPoints: 18,
      moneyFlowCoverage: { available: false, unavailableReason: 'legacy_rows_without_quotes', isSyntheticFixture: false },
    }),
    /legacy_rows_without_quotes/,
  );

  assert.throws(
    () => buildArcadeTurboPlan({
      matchId: 990001,
      isFinished: true,
      historyPoints: 18,
      moneyFlowCoverage: healthyCoverage(18, true),
    }),
    /synthetic_fixture_not_publishable/,
  );
});

test('ATBF frame bundle pack/unpack roundtrips metadata, audio events, and frame buffers', () => {
  const meta = {
    version: 1,
    videoFormat: 'arcade_turbo',
    segmentIndex: 3,
    audioTimeline: { events: [{ id: 'a1', type: 'angel_enter', videoTimeSeconds: 31.2 }] },
  };
  const frames = [Buffer.from([1, 2, 3, 4]), Buffer.from([5, 6, 7])];
  const packed = packArcadeTurboFrameBundle(meta, frames);
  const unpacked = unpackArcadeTurboFrameBundle(packed);

  assert.deepEqual(unpacked.metadata, meta);
  assert.equal(unpacked.frames.length, 2);
  assert.equal(Buffer.compare(unpacked.frames[0], frames[0]), 0);
  assert.equal(Buffer.compare(unpacked.frames[1], frames[1]), 0);
});

test('arcadeTurboBrowserlessFunction targets arcadeTurboCapture cleanly without touching videoCapture', () => {
  assert.match(arcadeTurboBrowserlessFunction, /mode=arcadeTurboCapture/);
  assert.doesNotMatch(arcadeTurboBrowserlessFunction, /mode=videoCapture/);
  assert.match(arcadeTurboBrowserlessFunction, /X-Arena-Capture-Key/);
  assert.match(arcadeTurboBrowserlessFunction, /__candleBattleCapture/);
});

test('buildArcadeTurboCaption formats real Money Flow metrics and rejects synthetic fixtures', () => {
  const caption = buildArcadeTurboCaption({
    matchId: 46908,
    status: 'Completed',
    arcadeTurboAvailable: true,
    assetA: { symbol: 'SOXLBUSDT' },
    assetB: { symbol: 'LTCUSDT' },
    scoreA: 10,
    scoreB: 7,
    confrontationCount: 17,
    rounds: [
      { winner: 'right' },
      { winner: 'left' },
      { winner: 'left' },
    ],
    moneyFlowCoverage: healthyCoverage(17, false),
  }, '#Altcoins');

  assert.match(caption, /Arcade Turbo: \$SOXLB vs \$LTC/);
  assert.match(caption, /10 x 7 em 17 confrontos/);
  assert.match(caption, /#Altcoins #CriptoVersus/);

  assert.throws(
    () => buildArcadeTurboCaption({
      matchId: 990001,
      status: 'Completed',
      arcadeTurboAvailable: true,
      assetA: { symbol: 'BTCUSDT' },
      assetB: { symbol: 'ETHUSDT' },
      scoreA: 9,
      scoreB: 9,
      confrontationCount: 18,
      moneyFlowCoverage: healthyCoverage(18, true),
    }, '#Crypto'),
    /money_flow_unavailable/,
  );
});

test('validateCollectorCompletion requires finished Angels, Demons, and bags', () => {
  assert.equal(validateCollectorCompletion({
    moneyFlowMetrics: {
      angelCyclesCompleted: 3,
      demonCyclesCompleted: 2,
      positiveBagsEmitted: 12,
      negativeBagsEmitted: 9,
      moneyFlowCoverage: healthyCoverage(18, false),
    },
  }).valid, true);

  assert.throws(
    () => validateCollectorCompletion({
      moneyFlowMetrics: {
        angelCyclesCompleted: 0,
        demonCyclesCompleted: 2,
        positiveBagsEmitted: 5,
        negativeBagsEmitted: 5,
        moneyFlowCoverage: healthyCoverage(18, false),
      },
    }),
    /no_completed_angel_cycles/,
  );
});

test('candle-battle-arcade-turbo-publish.sh uses LF line endings and does not depend on CV_WEBM_PATH', async () => {
  const scriptPath = path.resolve(process.cwd(), 'tools/candle-battles/candle-battle-arcade-turbo-publish.sh');
  const script = await fs.readFile(scriptPath, 'utf8');
  assert.equal(script.includes('\r\n'), false, 'shell script must have Unix LF line endings');
  assert.equal(script.includes('CV_WEBM_PATH'), false, 'Arcade Turbo wrapper must not require legacy CV_WEBM_PATH');
  assert.match(script, /CV_CAPTURE_VALID/);
  assert.match(script, /CV_AUDIO_VALID/);
  assert.match(script, /CV_COLLECTORS_VALID/);
  assert.match(script, /CV_HISTORICAL_COVERAGE_VALID/);
  assert.match(script, /CV_OFFICIAL_MATCH_VALID/);
  assert.match(script, /CV_PUBLISH_READY/);
  assert.match(script, /candle-battle-arcade-turbo-publications/);
});

test('evaluateHistoricalCoverage and evaluatePublicationGates block 47274 partial coverage and 18-vs-17 official divergence', () => {
  // Exact 47274 coverage signature: 4/17 rounds (~23.53%), late third only -> MUST NOT be publish ready
  const partial47274 = evaluateHistoricalCoverage({
    available: true,
    isSyntheticFixture: false,
    batchesWithQuotes: 286,
    coveredRoundCount: 4,
    expectedRoundCount: 17,
    coverageRatio: 0.2353,
    earlyCoveredRoundCount: 0,
    middleCoveredRoundCount: 0,
    lateCoveredRoundCount: 4,
  });
  assert.equal(partial47274.valid, false);
  assert.ok(partial47274.reasons.includes('insufficient_covered_rounds'));
  assert.ok(partial47274.reasons.includes('insufficient_coverage_ratio'));
  assert.ok(partial47274.reasons.includes('insufficient_timeline_distribution'));

  // 47274 official 17-round 8x9 WLDUSDT vs erroneously rendered 18-round 9x9 draw
  const official47274 = {
    matchId: 47274,
    isFinished: true,
    assetA: { symbol: 'PARTIUSDT' },
    assetB: { symbol: 'WLDUSDT' },
    scoreA: 8,
    scoreB: 9,
    winnerSymbol: 'WLDUSDT',
    confrontationCount: 17,
    expectedConfrontations: 17,
  };
  const divergent = evaluateOfficialMatchConsistency({
    official: official47274,
    renderedState: {
      matchId: 47274,
      isFinished: true,
      completed: true,
      historyPoints: 18,
      completedRounds: 18,
      renderedScore: { left: 9, right: 9 },
      officialMatchValid: false,
    },
  });
  assert.equal(divergent.valid, false);
  assert.ok(divergent.reasons.some((r) => r.includes('18_vs_17')));
  assert.ok(divergent.reasons.some((r) => r.includes('9-9_vs_8-9')));

  const blockedGates = evaluatePublicationGates({
    captureValid: true,
    audioValid: true,
    collectorsValid: true,
    historicalCoverageCheck: partial47274,
    officialMatchCheck: divergent,
    isSyntheticFixture: false,
  });
  assert.equal(blockedGates.captureValid, true);
  assert.equal(blockedGates.audioValid, true);
  assert.equal(blockedGates.collectorsValid, true);
  assert.equal(blockedGates.historicalCoverageValid, false);
  assert.equal(blockedGates.officialMatchValid, false);
  assert.equal(blockedGates.publishReady, false);

  // Healthy 17/17 real match with 3-third distribution and official round/score match passes all 6 gates
  const healthy = evaluateHistoricalCoverage(healthyCoverage(17, false));
  assert.equal(healthy.valid, true);
  assert.equal(healthy.coveredThirds, 3);

  const official47295 = {
    matchId: 47295,
    isFinished: true,
    assetA: { symbol: 'DOGEUSDT' },
    assetB: { symbol: 'SOLUSDT' },
    scoreA: 9,
    scoreB: 8,
    winnerSymbol: 'DOGEUSDT',
    confrontationCount: 17,
    expectedConfrontations: 17,
    rounds: Array.from({ length: 17 }, (_, i) => ({
      id: `47295:${1700000000000 + i * 300000}`,
      openTime: 1700000000000 + i * 300000,
      winner: i < 9 ? 'left' : 'right',
    })),
  };
  const matched = evaluateOfficialMatchConsistency({
    official: official47295,
    renderedState: {
      matchId: 47295,
      isFinished: true,
      completed: true,
      historyPoints: 17,
      completedRounds: 17,
      renderedScore: { left: 9, right: 8 },
      officialMatchValid: true,
      logicalMatchState: {
        renderedRounds: official47295.rounds.map((r) => ({ id: r.id, openTime: r.openTime, winner: r.winner })),
      },
    },
  });
  assert.equal(matched.valid, true);

  const approvedGates = evaluatePublicationGates({
    captureValid: true,
    audioValid: true,
    collectorsValid: true,
    historicalCoverageCheck: healthy,
    officialMatchCheck: matched,
    isSyntheticFixture: false,
  });
  assert.equal(approvedGates.publishReady, true);
  assert.deepEqual(approvedGates.failedGates, []);

  // Synthetic fixtures are never publishable even when all technical gates pass
  const syntheticBlocked = evaluatePublicationGates({
    captureValid: true,
    audioValid: true,
    collectorsValid: true,
    historicalCoverageCheck: healthy,
    officialMatchCheck: matched,
    isSyntheticFixture: true,
  });
  assert.equal(syntheticBlocked.publishReady, false);

  // Strict 3-third collector gate rejects partial battle-third execution
  assert.throws(
    () => validateCollectorCompletion({
      strictThirds: true,
      moneyFlowMetrics: {
        angelCyclesCompleted: 2,
        demonCyclesCompleted: 2,
        positiveBagsEmitted: 6,
        negativeBagsEmitted: 6,
        coveredBattleThirds: 1,
        moneyFlowCoverage: healthyCoverage(17, false),
      },
    }),
    /incomplete_battle_thirds:1_of_3/,
  );
});
