import assert from 'node:assert/strict';
import test from 'node:test';
import {
  DEFAULT_ARCADE_TURBO_DENSITY,
  HistoricalMoneyFlowStream,
  historyBatchToMoneyFlowBatch,
  normalizeArcadeTurboDensity,
} from '../../dist/candle-battles/arcade-turbo-money-flow.js';
import {
  ArcadeTurboAudioTimeline,
} from '../../dist/candle-battles/arcade-turbo-audio.js';

function makeBatch(id, side, symbol, sourceId, sequence, isoTime, buyQuote, sellQuote) {
  return {
    id,
    matchId: 46908,
    side,
    symbol,
    sourceId,
    sequence,
    windowStartUtc: isoTime,
    windowEndUtc: isoTime,
    eventTimeUtc: isoTime,
    tradeCount: 14,
    takerBuyQuote: String(buyQuote),
    takerSellQuote: String(sellQuote),
    netQuote: String(buyQuote - sellQuote),
    totalBaseQuantity: '10',
    takerBuyBaseQuantity: '6',
    takerSellBaseQuantity: '4',
    firstPrice: '150',
    lastPrice: '151',
    highPrice: '152',
    lowPrice: '149',
    isPartial: false,
  };
}

test('HistoricalMoneyFlowStream sorts chronologically, deduplicates by key, and drains deterministically', () => {
  const stream = new HistoricalMoneyFlowStream();
  stream.load({
    matchId: 46908,
    leftSymbol: 'SOLUSDT',
    rightSymbol: 'LTCUSDT',
    bucketMs: 1000,
    coverage: {
      available: true,
      unavailableReason: null,
      isSyntheticFixture: false,
      totalBatches: 4,
      batchesWithQuotes: 4,
      legacyBatchesWithoutQuotes: 0,
      leftBatches: 2,
      rightBatches: 2,
      buyBatches: 4,
      sellBatches: 4,
      partialBatches: 0,
      totalTakerBuyQuoteLeft: 10000,
      totalTakerSellQuoteLeft: 4000,
      totalTakerBuyQuoteRight: 5000,
      totalTakerSellQuoteRight: 9000,
      coveredRoundCount: 2,
      expectedRoundCount: 18,
      coverageRatio: 0.1111,
      bucketMs: 1000,
    },
    batches: [
      makeBatch(3, 'right', 'ltcusdt', 'w1', 2, '2026-11-28T10:02:00.000Z', 4000, 9000),
      makeBatch(1, 'left', 'solusdt', 'w1', 1, '2026-11-28T10:01:00.000Z', 8000, 2000),
      // Duplicate key left:SOLUSDT:w1:1 must be dropped without inventing data
      makeBatch(2, 'left', 'SOLUSDT', 'w1', 1, '2026-11-28T10:01:00.000Z', 99999, 99999),
      makeBatch(4, 'right', 'LTCUSDT', 'w1', 1, '2026-11-28T10:00:30.000Z', 3000, 7000),
    ],
  });

  assert.equal(stream.eventsLoaded, 4);
  assert.equal(stream.eventsDeduplicated, 1);
  assert.equal(stream.uniqueCount, 3);

  const first = stream.drainUpTo(Date.parse('2026-11-28T10:01:00.000Z'));
  assert.equal(first.length, 2);
  assert.equal(first[0].symbol, 'LTCUSDT');
  assert.equal(first[1].symbol, 'SOLUSDT');
  assert.equal(first[1].takerBuyQuote, '8000');

  const second = stream.drainUpTo(Date.parse('2026-11-28T10:03:00.000Z'));
  assert.equal(second.length, 1);
  assert.equal(stream.eventsProcessed, 3);

  const mfBatch = historyBatchToMoneyFlowBatch(first[1]);
  assert.equal(mfBatch.takerBuyQuote, '8000');
  assert.equal(mfBatch.takerSellQuote, '2000');
  assert.equal(mfBatch.netQuote, '6000');

  stream.reset();
  assert.equal(stream.eventsProcessed, 0);
  assert.equal(stream.drainUpTo(Date.parse('2026-11-28T10:00:30.000Z')).length, 1);
});

test('normalizeArcadeTurboDensity clamps configuration bounds safely', () => {
  const clamped = normalizeArcadeTurboDensity({
    maxSimultaneousAngelsPerSide: 99,
    maxSimultaneousDemonsPerSide: 0,
    collectorSpawnCooldownMs: 10,
    stopNewSpawnsBeforeFinaleMs: -50,
  });
  assert.equal(clamped.maxSimultaneousAngelsPerSide, 3);
  assert.equal(clamped.maxSimultaneousDemonsPerSide, 1);
  assert.equal(clamped.collectorSpawnCooldownMs, 200);
  assert.equal(clamped.stopNewSpawnsBeforeFinaleMs, 0);
  assert.equal(clamped.maxWaitingBagsPerSide, DEFAULT_ARCADE_TURBO_DENSITY.maxWaitingBagsPerSide);
});

test('ArcadeTurboAudioTimeline deduplicates IDs, throttles dense bursts, and produces layer audits', () => {
  const timeline = new ArcadeTurboAudioTimeline();

  assert.equal(timeline.record({
    id: 'mf:bag:1:money_flow_positive',
    type: 'money_flow_positive',
    layer: 'money_flow',
    videoTimeSeconds: 12.345,
    volume: 0.7,
    priority: 5,
    pan: -0.4,
  }), true);

  // Exact duplicate across segment re-runs must be ignored.
  assert.equal(timeline.record({
    id: 'mf:bag:1:money_flow_positive',
    type: 'money_flow_positive',
    layer: 'money_flow',
    videoTimeSeconds: 12.345,
    volume: 0.7,
    priority: 5,
    pan: -0.4,
  }), false);

  // Rapid same-type burst within cooldown on same pan side must be throttled.
  assert.equal(timeline.record({
    id: 'mf:bag:2:money_flow_positive',
    type: 'money_flow_positive',
    layer: 'money_flow',
    videoTimeSeconds: 12.40,
    volume: 0.7,
    priority: 5,
    pan: -0.4,
  }), false);

  // Opposite pan side is allowed independently!
  assert.equal(timeline.record({
    id: 'mf:bag:3:money_flow_positive',
    type: 'money_flow_positive',
    layer: 'money_flow',
    videoTimeSeconds: 12.40,
    volume: 0.7,
    priority: 5,
    pan: 0.4,
  }), true);

  timeline.record({ id: 'mf:a1:angel_enter', type: 'angel_enter', layer: 'money_flow', videoTimeSeconds: 14.0, volume: 0.75, priority: 7, pan: -0.4 });
  timeline.record({ id: 'mf:d1:demon_emerge', type: 'demon_emerge', layer: 'money_flow', videoTimeSeconds: 16.0, volume: 0.75, priority: 7, pan: 0.4 });
  timeline.record({ id: 'finale:KNOCKOUT', type: 'combat_ko', layer: 'combat', videoTimeSeconds: 108.0, volume: 1.0, priority: 10, pan: 0.2 });

  const audit = timeline.audit();
  assert.equal(audit.totalEvents, 5);
  assert.equal(audit.duplicateIdsSuppressed, 1);
  assert.equal(audit.burstEventsThrottled, 1);
  assert.equal(audit.combatEvents, 1);
  assert.equal(audit.angelEvents, 1);
  assert.equal(audit.demonEvents, 1);
  assert.equal(audit.moneyFlowEvents, 2);
  assert.equal(audit.finaleEvents, 1);
});
