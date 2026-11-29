import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import {
  buildArcadeTurboPlan,
  packArcadeTurboFrameBundle,
  unpackArcadeTurboFrameBundle,
} from '../../../../tools/candle-battles/arcade-turbo-planner.mjs';
import { arcadeTurboBrowserlessFunction } from '../../../../tools/candle-battles/arcade-turbo-browserless-function.mjs';
import { buildArcadeTurboCaption } from '../../../../tools/candle-battles/publication-utils.mjs';
import { validateCollectorCompletion } from '../../../../tools/candle-battles/capture-candle-battle-arcade-turbo.mjs';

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
  assert.match(script, /CV_AUDIO_VALID/);
  assert.match(script, /CV_COLLECTORS_VALID/);
  assert.match(script, /candle-battle-arcade-turbo-publications/);
});
